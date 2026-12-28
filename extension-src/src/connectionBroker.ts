/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */


import { Channel } from './channel';
import { ClientSession } from './clientSession';
import { ProtocolV2Channel } from './protocolV2';

import type { ChromeListeners } from './chromeListeners';
import type { TabGroupManager } from './tabGroupManager';
import type { TabPicker } from './tabPicker';
import type { TabRegistry } from './tabRegistry';
import type { Selection, SessionOptions, SessionStatus } from './types';

const KEEPALIVE_INTERVAL_MS = 20_000;

export class ConnectionBroker {
  private _registry: TabRegistry;
  private _groups: TabGroupManager;
  private _picker: TabPicker;
  private _listeners: ChromeListeners;
  private _relayUrls = new Map<number, string>();
  private _sessions = new Map<number, ClientSession>();
  private _lastSessionId = 0;
  private _pendingCleanups = 0;
  private _keepaliveTimer: ReturnType<typeof setInterval> | undefined;
  /** Optional listener for DSH Chrome Bridge update staging. */
  onActivityChanged?: () => void;

  constructor(registry: TabRegistry, groups: TabGroupManager, picker: TabPicker, listeners: ChromeListeners) {
    this._registry = registry;
    this._groups = groups;
    this._picker = picker;
    this._listeners = listeners;
    listeners.add(chrome.tabs.onRemoved, tabId => {
      const relayUrl = this._relayUrls.get(tabId);
      this._relayUrls.delete(tabId);
      this._didChangeActivity();
      if (relayUrl)
        void this._reject(relayUrl, '用户关闭了连接页面');
    });
  }

  // The relay waits for the extension, and a connection that closes at once tells it to stop.
  private async _reject(relayUrl: string, reason: string): Promise<void> {
    const channel = await Channel.open(relayUrl).catch(() => undefined);
    channel?.close(reason);
  }

  async request(connectTabId: number, relayUrl: string): Promise<void> {
    this._relayUrls.set(connectTabId, relayUrl);
    this._didChangeActivity();
    // Chrome can open the connect page inside the group of a client.
    await this._registry.reserve(connectTabId);
    await this._groups.ungroup(connectTabId);
  }

  async connect(connectTabId: number, options: SessionOptions, selection: Selection): Promise<void> {
    const relayUrl = this._relayUrls.get(connectTabId);
    if (!relayUrl)
      throw new Error('待处理的客户端连接已关闭');
    this._relayUrls.delete(connectTabId);
    this._registry.unreserve(connectTabId);

    const channel = await Channel.open(relayUrl).catch(error => {
      this._didChangeActivity();
      throw error;
    });
    // A version 3 client speaks CDP. For a version 2 client, a layer changes its chrome.* protocol into CDP.
    const session = new ClientSession(options.protocolVersion === 2 ? new ProtocolV2Channel(channel) : channel, this._registry, options);
    session.closesTabs = options.closeTabsOnDisconnect;
    const sessionId = ++this._lastSessionId;
    this._sessions.set(sessionId, session);
    this._didChangeActivity();
    session.onClose = () => {
      this._sessions.delete(sessionId);
      this._pendingCleanups++;
      this._didChangeActivity();
      void this._cleanupClosedSession(session)
        .catch(error => console.warn('DSH Chrome 桥接器：会话清理失败', error))
        .finally(() => {
          this._pendingCleanups--;
          this._didChangeActivity();
        });
    };

    try {
      this._groups.register(session);
      const tabs = await this._picker.apply(selection, session, connectTabId);
      // The client can disconnect before it gets its tabs. The close handler then found no tabs to release.
      if (channel.closed)
        throw new Error('客户端已断开连接');
      session.didInitialize();
      // A connection that fails leaves the tabs that the user picked.
      await this._show(tabs, connectTabId, options.background);
    } catch (error: any) {
      session.close(error.message);
      throw error;
    }
  }

  disconnect(sessionId: number): void {
    const session = this._sessions.get(sessionId);
    if (!session)
      return;
    // The user ends the session explicitly: tabs stay open, but the group is removed.
    session.closesTabs = false;
    session.preserveTabsOnClose = true;
    session.close('用户已断开连接');
  }

  popupOwnership(tabId: number | undefined): { controlled: boolean, connectedClients: number, clientName?: string } {
    const session = tabId === undefined ? undefined : this._registry.ownerOf(tabId);
    return {
      controlled: Boolean(session),
      connectedClients: this._sessions.size,
      clientName: session?.options.clientName,
    };
  }

  async excludeTab(tabId: number): Promise<boolean> {
    if (!this._registry.ownerOf(tabId))
      return false;
    // Release first so Chrome's group-change event sees an unowned tab and
    // does not claim it again after it leaves the DSH tab group.
    await this._registry.release(tabId);
    await this._groups.ungroup(tabId);
    return true;
  }

  status(): SessionStatus[] {
    return [...this._sessions].map(([id, session]) => ({
      id,
      clientName: session.options.clientName,
      tabIds: this._registry.tabIdsOf(session),
    }));
  }

  /** Whether a client session or pending relay connection exists. */
  hasActiveActivity(): boolean {
    return this._sessions.size > 0 || this._relayUrls.size > 0 || this._pendingCleanups > 0;
  }

  private _didChangeActivity(): void {
    this._listeners.setEnabled(this._sessions.size > 0 || this._relayUrls.size > 0);
    // Chrome stops an idle service worker, and the sessions with it. A call of an extension API resets the idle timer.
    if (this._sessions.size && !this._keepaliveTimer) {
      this._keepaliveTimer = setInterval(() => void chrome.runtime.getPlatformInfo(), KEEPALIVE_INTERVAL_MS);
    } else if (!this._sessions.size) {
      clearInterval(this._keepaliveTimer);
      this._keepaliveTimer = undefined;
    }
    this.onActivityChanged?.();
  }

  private async _show(tabs: chrome.tabs.Tab[], connectTabId: number, background: boolean): Promise<void> {
    const [firstTab] = tabs;
    if (firstTab && !background) {
      await Promise.all([
        chrome.tabs.update(firstTab.id!, { active: true }),
        chrome.windows.update(firstTab.windowId, { focused: true }),
      ]).catch(() => {});
    }
    if (!tabs.some(tab => tab.id === connectTabId))
      await chrome.tabs.remove(connectTabId).catch(() => {});
  }

  private async _cleanupClosedSession(session: ClientSession): Promise<void> {
    const ownedTabs = this._registry.ownedTabsOf(session);
    const closeTabIds = session.closesTabs
      ? ownedTabs.map(tab => tab.tabId)
      : session.preserveTabsOnClose
        ? []
        : ownedTabs.filter(tab => tab.createdByClient).map(tab => tab.tabId);

    let groupRemoved = false;
    try {
      await this._groups.cleanup(session);
      groupRemoved = true;
    } catch (error) {
      console.warn('DSH Chrome 桥接器：清理标签组失败', error);
    }
    await this._registry.releaseAll(session);
    // Close bridge-created tabs only after they have left the group, so Chrome
    // does not keep the removed group as a saved tab group.
    if (groupRemoved) {
      await Promise.all(closeTabIds.map(tabId => chrome.tabs.remove(tabId).catch(() => {})));
    }
  }
}
