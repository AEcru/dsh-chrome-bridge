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

import type { PageMessage } from './types';

const UPDATE_ALARM = 'dsh-chrome-bridge-update-check';
const RELOAD_MARKER_KEY = 'dsh-chrome-bridge-reload-marker';
const RELOAD_RETRY_MS = 10 * 60 * 1000;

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
    this._broker.onActivityChanged = () => { this._maybeScheduleReload(); };
    chrome.runtime.onMessage.addListener(this._onMessage.bind(this));
    chrome.action.onClicked.addListener(() => void this._showManagePage());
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
      await chrome.action.setTitle({ title: 'DSH Chrome Bridge - update staged; reloads automatically when no client is connected' }).catch(() => {});
    } else {
      await chrome.action.setTitle({ title: 'DSH Chrome Bridge' }).catch(() => {});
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
      if (this._broker.hasActiveActivity()) {
        await this._setBadge('UPD');
        return;
      }
      await this._applyStagedUpdate();
    } catch (error) {
      console.warn('DSH Chrome Bridge: update check failed', error);
    } finally {
      this._checkingUpdate = false;
    }
  }

  private _maybeScheduleReload(): void {
    if (!this._updateStaged || this._reloadScheduled || this._broker.hasActiveActivity())
      return;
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
      case 'keepalive':
        // The message itself resets the idle timer of the service worker.
        return;
    }
  }
}

new Extension();
