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
 *
 * Modified by the DSH Chrome Bridge project: Git-synced unpacked builds are
 * detected through build-info.json and reload themselves while no client is
 * connected. A per-machine pairing token replaces manual approval upstream.
 */

import { ChromeListeners } from './chromeListeners';
import { ConnectionBroker } from './connectionBroker';
import { TabGroupManager } from './tabGroupManager';
import { TabPicker } from './tabPicker';
import { TabRegistry } from './tabRegistry';
import { getBridgeSettings, setAutoReloadOnUpdate } from './settings';

import type { PageMessage, PopupState } from './types';

const UPDATE_ALARM = 'dsh-chrome-bridge-update-check';
const RELOAD_MARKER_KEY = 'dsh-chrome-bridge-reload-marker';
const RELOAD_RETRY_MS = 10 * 60 * 1000;

function validTabId(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

function requireTabId(value: unknown): number {
  const tabId = validTabId(value);
  if (tabId === undefined)
    throw new Error('无效的标签页标识。');
  return tabId;
}

function isReloadableUrl(url: string | undefined): boolean {
  if (!url)
    return false;
  try {
    return ['http:', 'https:', 'file:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

class Extension {
  private _broker: ConnectionBroker;
  private _picker: TabPicker;
  private _ready: Promise<unknown>;
  private _checkingUpdate = false;
  private _updateStaged = false;
  private _pendingBuildId: string | undefined;
  private _reloadScheduled = false;

  constructor() {
    const listeners = new ChromeListeners();
    const registry = new TabRegistry(listeners);
    const groups = new TabGroupManager(registry, listeners);
    this._ready = Promise.all([registry.ready, groups.ready]);
    this._picker = new TabPicker(registry, groups);
    this._broker = new ConnectionBroker(registry, groups, this._picker, listeners);
    this._broker.onActivityChanged = () => { void this._maybeScheduleReload(); };
    chrome.runtime.onMessage.addListener(this._onMessage.bind(this));
    chrome.runtime.onInstalled.addListener(() => {
      this._scheduleUpdateCheck();
      void this._checkForUpdate();
    });
    chrome.runtime.onStartup.addListener(() => {
      this._scheduleUpdateCheck();
      void this._checkForUpdate();
    });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === UPDATE_ALARM)
        void this._checkForUpdate();
    });
    this._scheduleUpdateCheck();
    void this._checkForUpdate();
  }

  private _scheduleUpdateCheck(): void {
    chrome.alarms.get(UPDATE_ALARM, (alarm) => {
      if (!alarm)
        void chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: 1 });
    });
  }

  private async _showManagePage(): Promise<void> {
    const url = chrome.runtime.getURL('manage.html');
    const [tab] = await chrome.tabs.query({ url });
    if (!tab) {
      await chrome.tabs.create({ url });
      return;
    }
    await chrome.tabs.update(tab.id!, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  }

  private async _setBadge(text: string): Promise<void> {
    await chrome.action.setBadgeText({ text }).catch(() => {});
    if (text) {
      await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' }).catch(() => {});
      const settings = await getBridgeSettings();
      const suffix = text === '!'
        ? '自动重载被安全保护暂时拦截，请打开扩展管理页重新加载'
        : settings.autoReloadOnUpdate
          ? '没有客户端连接时将自动重新加载'
          : '自动重载已关闭，可在弹窗中开启';
      await chrome.action.setTitle({ title: `DSH Chrome 桥接器 - 更新已暂存；${suffix}` }).catch(() => {});
    } else {
      await chrome.action.setTitle({ title: 'DSH Chrome 桥接器' }).catch(() => {});
    }
  }

  private async _popupState(tabId: number | undefined): Promise<PopupState> {
    const ownership = this._broker.popupOwnership(tabId);
    if (tabId === undefined)
      return { ...ownership, controlled: false, tabFound: false, tabTitle: '', reloadable: false };
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (!tab) {
      return {
        controlled: false,
        connectedClients: ownership.connectedClients,
        tabFound: false,
        tabTitle: '',
        reloadable: false,
      };
    }
    const group = ownership.controlled && tab.groupId !== undefined && tab.groupId !== -1
      ? await chrome.tabGroups.get(tab.groupId).catch(() => undefined)
      : undefined;
    return {
      ...ownership,
      tabFound: true,
      tabTitle: tab.title ?? '',
      reloadable: isReloadableUrl(tab.url),
      groupTitle: group?.title || undefined,
    };
  }

  private async _hardReloadTab(tabId: number): Promise<void> {
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (!tab)
      throw new Error('找不到当前标签页，无法强制刷新。');
    if (!isReloadableUrl(tab.url))
      throw new Error('当前页面类型不支持强制刷新；该操作仅适用于普通网页和本地文件。');
    try {
      await chrome.tabs.reload(tabId, { bypassCache: true });
    } catch (error) {
      console.warn('DSH Chrome 桥接器：强制刷新失败', error);
      throw new Error('强制刷新失败，请稍后重试。');
    }
  }

  /**
   * Compare the embedded build id with the on-disk build published by Git sync.
   * A mismatching build is staged; it is applied only when no DSH client is connected.
   */
  private async _checkForUpdate(): Promise<void> {
    if (this._checkingUpdate)
      return;
    this._checkingUpdate = true;
    try {
      const response = await fetch(`${chrome.runtime.getURL('build-info.json')}?t=${Date.now()}`, { cache: 'no-store' });
      if (!response.ok)
        return;
      const info = await response.json() as { buildId?: unknown };
      const buildId = typeof info.buildId === 'string' ? info.buildId : undefined;
      if (!buildId || buildId === __DSH_BRIDGE_BUILD_ID__) {
        this._updateStaged = false;
        this._pendingBuildId = undefined;
        await chrome.storage.local.remove(RELOAD_MARKER_KEY).catch(() => {});
        if (!this._broker.hasActiveActivity())
          await this._setBadge('');
        return;
      }
      this._updateStaged = true;
      this._pendingBuildId = buildId;
      const settings = await getBridgeSettings();
      if (this._broker.hasActiveActivity() || !settings.autoReloadOnUpdate) {
        await this._setBadge('更新');
        return;
      }
      await this._applyStagedUpdate();
    } catch (error) {
      console.warn('DSH Chrome 桥接器：更新检查失败', error);
    } finally {
      this._checkingUpdate = false;
    }
  }

  private async _maybeScheduleReload(): Promise<void> {
    if (!this._updateStaged || this._reloadScheduled || this._broker.hasActiveActivity())
      return;
    if (!(await getBridgeSettings()).autoReloadOnUpdate) {
      if (this._updateStaged)
        await this._setBadge('更新');
      return;
    }
    this._reloadScheduled = true;
    setTimeout(() => {
      this._reloadScheduled = false;
      void this._applyStagedUpdate();
    }, 250);
  }

  private async _applyStagedUpdate(): Promise<void> {
    const buildId = this._pendingBuildId;
    if (!buildId || !this._updateStaged || this._broker.hasActiveActivity())
      return;
    if (!(await getBridgeSettings()).autoReloadOnUpdate) {
      await this._setBadge('更新');
      return;
    }
    const stored = await chrome.storage.local.get(RELOAD_MARKER_KEY).catch(() => ({} as Record<string, unknown>));
    const marker = stored[RELOAD_MARKER_KEY] as { buildId?: string; at?: number } | undefined;
    // Guard against a reload loop if Chrome kept serving the old worker.
    if (marker?.buildId === buildId && Date.now() - (marker.at ?? 0) < RELOAD_RETRY_MS) {
      await this._setBadge('!');
      return;
    }
    await chrome.storage.local.set({ [RELOAD_MARKER_KEY]: { buildId, at: Date.now() } }).catch(() => {});
    await this._setBadge('');
    chrome.runtime.reload();
  }

  // Chrome does not support promise-based message handlers: https://issues.chromium.org/issues/40753031
  private _onMessage(message: PageMessage, sender: chrome.runtime.MessageSender, sendResponse: (response: object) => void): boolean {
    this._handleMessage(message, sender.tab?.id).then(
        result => sendResponse({ success: true, ...result }),
        error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  private async _handleMessage(message: PageMessage, senderTabId: number | undefined): Promise<object | void> {
    await this._ready;
    switch (message.type) {
      case 'connectionRequested':
        return await this._broker.request(senderTabId!, message.mcpRelayUrl);
      case 'getCandidates':
        return await this._picker.candidates();
      case 'connect':
        return await this._broker.connect(senderTabId!, message.options, message.selection);
      case 'getStatus':
        return { sessions: this._broker.status() };
      case 'disconnect':
        return this._broker.disconnect(message.sessionId);
      case 'getPopupState': {
        const settings = await getBridgeSettings();
        return {
          popup: await this._popupState(validTabId(message.tabId)),
          autoReloadOnUpdate: settings.autoReloadOnUpdate,
          version: __DSH_BRIDGE_VERSION__,
          buildId: __DSH_BRIDGE_BUILD_ID__,
        };
      }
      case 'setAutoReload': {
        if (typeof message.enabled !== 'boolean')
          throw new Error('自动重载设置无效。');
        const settings = await setAutoReloadOnUpdate(message.enabled);
        if (this._updateStaged) {
          if (settings.autoReloadOnUpdate && !this._broker.hasActiveActivity())
            setTimeout(() => { void this._applyStagedUpdate(); }, 50);
          else
            await this._setBadge('更新');
        }
        return { autoReloadOnUpdate: settings.autoReloadOnUpdate };
      }
      case 'excludeTab':
        return { excluded: await this._broker.excludeTab(requireTabId(message.tabId)) };
      case 'hardReloadTab':
        await this._hardReloadTab(requireTabId(message.tabId));
        return { reloaded: true };
      case 'openManage':
        await this._showManagePage();
        return;
      case 'keepalive':
        // The message itself resets the idle timer of the service worker.
        return;
    }
  }
}

new Extension();
