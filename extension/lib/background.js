//#region src/chromeListeners.ts
var ChromeListeners = class {
	_listeners = [];
	_enabled = false;
	add(event, listener) {
		this._listeners.push({
			event,
			listener
		});
		if (this._enabled) event.addListener(listener);
	}
	setEnabled(enabled) {
		if (this._enabled === enabled) return;
		this._enabled = enabled;
		for (const { event, listener } of this._listeners) if (enabled) event.addListener(listener);
		else event.removeListener(listener);
	}
};
//#endregion
//#region src/channel.ts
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
var OPEN_TIMEOUT_MS = 5e3;
var Channel = class Channel {
	_ws;
	_closed = false;
	onMessage;
	onClose;
	static async open(url) {
		const ws = new WebSocket(url);
		let timer;
		try {
			await new Promise((resolve, reject) => {
				ws.onopen = () => resolve();
				ws.onerror = () => reject(/* @__PURE__ */ new Error("WebSocket 错误"));
				timer = setTimeout(() => reject(/* @__PURE__ */ new Error("连接超时")), OPEN_TIMEOUT_MS);
			});
		} catch (error) {
			ws.close();
			throw new Error(`无法连接到 MCP 中继：${error.message}`);
		} finally {
			clearTimeout(timer);
		}
		return new Channel(ws);
	}
	constructor(ws) {
		this._ws = ws;
		this._ws.onmessage = (event) => this._onMessage(event.data);
		this._ws.onclose = () => this._didClose();
	}
	get closed() {
		return this._closed;
	}
	send(message) {
		if (this._ws.readyState === WebSocket.OPEN) this._ws.send(JSON.stringify(message));
	}
	close(reason) {
		this._ws.close(1e3, reason);
		this._didClose();
	}
	_onMessage(data) {
		let message;
		try {
			message = JSON.parse(data);
		} catch (error) {
			this.close(`解析消息出错：${error.message}`);
			return;
		}
		this.onMessage?.(message);
	}
	_didClose() {
		if (this._closed) return;
		this._closed = true;
		this.onClose?.();
	}
};
//#endregion
//#region src/cdpPolicy.ts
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
var BROWSER_STATE_METHODS = /* @__PURE__ */ new Set([
	"Storage.setCookies",
	"Storage.clearCookies",
	"Network.clearBrowserCookies",
	"Network.clearBrowserCache",
	"Browser.grantPermissions",
	"Browser.resetPermissions",
	"Browser.setPermission",
	"Target.attachToTarget",
	"Target.activateTarget"
]);
function checkCdpMethod(method) {
	if (BROWSER_STATE_METHODS.has(method)) throw new Error(`${method} 不被允许：它更改的是浏览器整体状态，而非标签页状态`);
}
//#endregion
//#region src/clientSession.ts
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
var ClientSession = class {
	options;
	_channel;
	_registry;
	_attachableTabIds = /* @__PURE__ */ new Set();
	_targets = /* @__PURE__ */ new Map();
	_autoAttach = false;
	_lastSessionId = 0;
	_didInitialize;
	_initialized = new Promise((resolve) => this._didInitialize = resolve);
	closesTabs = false;
	preserveTabsOnClose = false;
	onClose;
	constructor(channel, registry, options) {
		this.options = options;
		this._channel = channel;
		this._registry = registry;
		this._channel.onMessage = (message) => void this._handleMessage(message);
		this._channel.onClose = () => this.onClose?.();
	}
	close(reason) {
		this._channel.close(reason);
	}
	didInitialize() {
		this._didInitialize();
	}
	tabClaimed(tab) {
		this._attachableTabIds.add(tab.id);
		if (this._autoAttach) this._attach(tab.id).catch(() => {});
	}
	tabDetached(tabId) {
		this._attachableTabIds.delete(tabId);
		const target = this._targets.get(tabId);
		if (!target) return;
		this._targets.delete(tabId);
		this._channel.send({
			method: "Target.detachedFromTarget",
			params: {
				sessionId: target.sessionId,
				targetId: target.targetInfo.targetId
			}
		});
	}
	cdpEvent(source, method, params) {
		const target = this._targets.get(source.tabId);
		if (!target) return;
		if (method === "Target.attachedToTarget") target.childSessionIds.add(params.sessionId);
		else if (method === "Target.detachedFromTarget") target.childSessionIds.delete(params.sessionId);
		this._channel.send({
			sessionId: source.sessionId ?? target.sessionId,
			method,
			params
		});
	}
	async _handleMessage({ id, method, params, sessionId }) {
		try {
			await this._initialized;
			const result = await this._handleCommand(method, params, sessionId);
			this._channel.send({
				id,
				sessionId,
				result: result ?? {}
			});
		} catch (error) {
			this._channel.send({
				id,
				sessionId,
				error: cdpError(error)
			});
		}
	}
	async _handleCommand(method, params, sessionId) {
		switch (method) {
			case "Browser.getVersion": return {
				protocolVersion: "1.3",
				product: "Chrome/Extension-Bridge",
				userAgent: "CDP-Bridge-Server/1.0.0"
			};
			case "Browser.setDownloadBehavior": return {};
			case "Target.setAutoAttach":
				if (sessionId) break;
				this._autoAttach = true;
				await Promise.all([...this._attachableTabIds].map((tabId) => this._attach(tabId).catch(() => {})));
				return {};
			case "Target.getTargetInfo":
				if (sessionId) break;
				return {};
			case "Target.createTarget": return await this._createTarget(params?.url, params?.background);
			case "Target.closeTarget": return await this._closeTarget(params?.targetId);
			case "Page.bringToFront":
			case "Target.activateTarget":
				if (this.options.background) return {};
				break;
		}
		checkCdpMethod(method);
		const target = this._targetForSession(method, sessionId);
		return await target.tab.sendCommand(target.sessionId === sessionId ? void 0 : sessionId, method, params);
	}
	async _createTarget(url, background) {
		const properties = {
			url,
			active: !this.options.background && !background
		};
		const windowId = await this._windowOfLastTab();
		const tab = await chrome.tabs.create({
			...properties,
			windowId
		}).catch((error) => {
			if (windowId === void 0 || !error.message.includes("No window with id:")) throw error;
			return chrome.tabs.create(properties);
		});
		if (this._channel.closed) throw new Error("客户端已断开连接");
		this._registry.claim(tab, this, {
			announce: false,
			createdByClient: true
		});
		this._attachableTabIds.add(tab.id);
		return { targetId: (await this._attach(tab.id)).targetInfo.targetId };
	}
	async _windowOfLastTab() {
		const tabId = this._registry.tabIdsOf(this).at(-1);
		return (tabId === void 0 ? void 0 : await chrome.tabs.get(tabId).catch(() => void 0))?.windowId;
	}
	async _closeTarget(targetId) {
		const target = this._findTarget((target) => target.targetInfo.targetId === targetId);
		if (!target) return { success: false };
		await chrome.tabs.remove(target.tab.tabId);
		return { success: true };
	}
	_targetForSession(method, sessionId) {
		if (!sessionId) {
			const [target] = this._targets.values();
			if (!target) throw new Error(`没有可转发浏览器级命令的已附加标签页：${method}`);
			return target;
		}
		const target = this._findTarget((target) => target.sessionId === sessionId || target.childSessionIds.has(sessionId));
		if (!target) throw new Error(`未找到 sessionId 对应的标签页：${sessionId}`);
		return target;
	}
	async _attach(tabId) {
		const existing = this._targets.get(tabId);
		if (existing) return existing;
		const tab = this._registry.ownedTab(tabId);
		if (tab?.session !== this) throw new Error(`标签页 ${tabId} 不属于此客户端`);
		await tab.attach("1.3");
		const { targetInfo } = await tab.sendCommand(void 0, "Target.getTargetInfo");
		if (this._registry.ownedTab(tabId) !== tab) throw new Error(`标签页 ${tabId} 不属于此客户端`);
		const target = {
			tab,
			sessionId: `pw-tab-${++this._lastSessionId}`,
			targetInfo,
			childSessionIds: /* @__PURE__ */ new Set()
		};
		this._targets.set(tabId, target);
		this._channel.send({
			method: "Target.attachedToTarget",
			params: {
				sessionId: target.sessionId,
				targetInfo: {
					...targetInfo,
					attached: true,
					tabId
				},
				waitingForDebugger: false
			}
		});
		return target;
	}
	_findTarget(predicate) {
		return [...this._targets.values()].find(predicate);
	}
};
function cdpError(error) {
	try {
		const { code, message } = JSON.parse(error.message);
		if (typeof message === "string") return {
			code,
			message
		};
	} catch {}
	return { message: error.message };
}
//#endregion
//#region src/protocolV2.ts
var ProtocolV2Channel = class {
	onMessage;
	onClose;
	_channel;
	_tabs = /* @__PURE__ */ new Map();
	_tabIdBySessionId = /* @__PURE__ */ new Map();
	_callbacks = /* @__PURE__ */ new Map();
	_lastId = 0;
	_pendingCreates = 0;
	_unannouncedTabs = [];
	constructor(channel) {
		this._channel = channel;
		channel.onMessage = (message) => void this._handleCommand(message);
		channel.onClose = () => this.onClose?.();
		queueMicrotask(() => void this._announceFirstTabs());
	}
	get closed() {
		return this._channel.closed;
	}
	close(reason) {
		this._channel.close(reason);
	}
	send(message) {
		if (message.id === void 0) {
			this._handleCdpEvent(message.method, message.params, message.sessionId);
			return;
		}
		const callback = this._callbacks.get(message.id);
		this._callbacks.delete(message.id);
		if (message.error) callback.reject(message.error);
		else callback.resolve(message.result);
	}
	async _announceFirstTabs() {
		await this._sendCdp("Target.setAutoAttach", {
			autoAttach: true,
			waitForDebuggerOnStart: false,
			flatten: true
		}).catch(() => {});
		this._sendEvent("extension.initialized", []);
	}
	async _handleCommand(message) {
		try {
			const result = await this._runCommand(message.method, message.params ?? []);
			this._channel.send({
				id: message.id,
				result: result ?? {}
			});
		} catch (error) {
			this._channel.send({
				id: message.id,
				error: error.code === void 0 ? error.message : JSON.stringify({
					code: error.code,
					message: error.message
				})
			});
		}
	}
	async _runCommand(method, params) {
		switch (method) {
			case "chrome.debugger.attach":
				this._tab(params[0]);
				return;
			case "chrome.debugger.sendCommand": {
				const [target, cdpMethod, cdpParams] = params;
				const tab = this._tab(target);
				return await this._sendCdp(cdpMethod, cdpParams, target.sessionId ?? tab.sessionId);
			}
			case "chrome.tabs.create":
				this._pendingCreates++;
				try {
					const { targetId } = await this._sendCdp("Target.createTarget", { url: params[0].url });
					const tab = this._unannouncedTabs.find((tab) => tab.targetId === targetId);
					this._unannouncedTabs = this._unannouncedTabs.filter((other) => other !== tab);
					return chromeTab(tab);
				} finally {
					this._pendingCreates--;
					this._announceTabs();
				}
			case "chrome.tabs.remove": {
				const tabs = [params[0]].flat().map((tabId) => this._tab({ tabId }));
				await Promise.all(tabs.map((tab) => this._sendCdp("Target.closeTarget", { targetId: tab.targetId })));
				return;
			}
		}
		throw new Error(`未知方法：${method}`);
	}
	_handleCdpEvent(method, params, sessionId) {
		if (sessionId) {
			const tabId = this._tabIdBySessionId.get(sessionId);
			if (tabId === void 0) return;
			if (method === "Target.attachedToTarget") this._tabIdBySessionId.set(params.sessionId, tabId);
			else if (method === "Target.detachedFromTarget") this._tabIdBySessionId.delete(params.sessionId);
			const source = sessionId === this._tabs.get(tabId).sessionId ? { tabId } : {
				tabId,
				sessionId
			};
			this._sendEvent("chrome.debugger.onEvent", [
				source,
				method,
				params
			]);
			return;
		}
		if (method === "Target.attachedToTarget") {
			const { tabId, targetId, url, title } = params.targetInfo;
			const tab = {
				id: tabId,
				sessionId: params.sessionId,
				targetId,
				url,
				title
			};
			this._tabs.set(tabId, tab);
			this._tabIdBySessionId.set(tab.sessionId, tabId);
			this._unannouncedTabs.push(tab);
			this._announceTabs();
			return;
		}
		if (method === "Target.detachedFromTarget") {
			const tabId = this._tabIdBySessionId.get(params.sessionId);
			if (tabId === void 0) return;
			this._tabs.delete(tabId);
			for (const [sessionId, otherTabId] of this._tabIdBySessionId) if (otherTabId === tabId) this._tabIdBySessionId.delete(sessionId);
			this._unannouncedTabs = this._unannouncedTabs.filter((tab) => tab.id !== tabId);
			this._sendEvent("chrome.debugger.onDetach", [{ tabId }, "target_closed"]);
		}
	}
	_announceTabs() {
		if (this._pendingCreates) return;
		for (const tab of this._unannouncedTabs) this._sendEvent("chrome.tabs.onCreated", [chromeTab(tab)]);
		this._unannouncedTabs = [];
	}
	_tab(target) {
		const tab = target?.tabId !== void 0 && target.targetId === void 0 && target.extensionId === void 0 ? this._tabs.get(target.tabId) : void 0;
		if (!tab) throw new Error(`标签页 ${target?.tabId} 不属于此客户端`);
		return tab;
	}
	_sendEvent(method, params) {
		this._channel.send({
			method,
			params
		});
	}
	_sendCdp(method, params, sessionId) {
		const id = ++this._lastId;
		return new Promise((resolve, reject) => {
			this._callbacks.set(id, {
				resolve,
				reject
			});
			this.onMessage({
				id,
				method,
				params,
				sessionId
			});
		});
	}
};
function chromeTab(tab) {
	return {
		id: tab.id,
		url: tab.url,
		title: tab.title
	};
}
//#endregion
//#region src/connectionBroker.ts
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
var KEEPALIVE_INTERVAL_MS = 2e4;
var ConnectionBroker = class {
	_registry;
	_groups;
	_picker;
	_listeners;
	_relayUrls = /* @__PURE__ */ new Map();
	_sessions = /* @__PURE__ */ new Map();
	_lastSessionId = 0;
	_pendingCleanups = 0;
	_keepaliveTimer;
	/** Optional listener for DSH Chrome Bridge update staging. */
	onActivityChanged;
	constructor(registry, groups, picker, listeners) {
		this._registry = registry;
		this._groups = groups;
		this._picker = picker;
		this._listeners = listeners;
		listeners.add(chrome.tabs.onRemoved, (tabId) => {
			const relayUrl = this._relayUrls.get(tabId);
			this._relayUrls.delete(tabId);
			this._didChangeActivity();
			if (relayUrl) this._reject(relayUrl, "用户关闭了连接页面");
		});
	}
	async _reject(relayUrl, reason) {
		(await Channel.open(relayUrl).catch(() => void 0))?.close(reason);
	}
	async request(connectTabId, relayUrl) {
		this._relayUrls.set(connectTabId, relayUrl);
		this._didChangeActivity();
		await this._registry.reserve(connectTabId);
		await this._groups.ungroup(connectTabId);
	}
	async connect(connectTabId, options, selection) {
		const relayUrl = this._relayUrls.get(connectTabId);
		if (!relayUrl) throw new Error("待处理的客户端连接已关闭");
		this._relayUrls.delete(connectTabId);
		this._registry.unreserve(connectTabId);
		const channel = await Channel.open(relayUrl).catch((error) => {
			this._didChangeActivity();
			throw error;
		});
		const session = new ClientSession(options.protocolVersion === 2 ? new ProtocolV2Channel(channel) : channel, this._registry, options);
		session.closesTabs = options.closeTabsOnDisconnect;
		const sessionId = ++this._lastSessionId;
		this._sessions.set(sessionId, session);
		this._didChangeActivity();
		session.onClose = () => {
			this._sessions.delete(sessionId);
			this._pendingCleanups++;
			this._didChangeActivity();
			this._cleanupClosedSession(session).catch((error) => console.warn("DSH Chrome 桥接器：会话清理失败", error)).finally(() => {
				this._pendingCleanups--;
				this._didChangeActivity();
			});
		};
		try {
			this._groups.register(session);
			const tabs = await this._picker.apply(selection, session, connectTabId);
			if (channel.closed) throw new Error("客户端已断开连接");
			session.didInitialize();
			await this._show(tabs, connectTabId, options.background);
		} catch (error) {
			session.close(error.message);
			throw error;
		}
	}
	disconnect(sessionId) {
		const session = this._sessions.get(sessionId);
		if (!session) return;
		session.closesTabs = false;
		session.preserveTabsOnClose = true;
		session.close("用户已断开连接");
	}
	popupOwnership(tabId) {
		const session = tabId === void 0 ? void 0 : this._registry.ownerOf(tabId);
		return {
			controlled: Boolean(session),
			connectedClients: this._sessions.size,
			clientName: session?.options.clientName
		};
	}
	async excludeTab(tabId) {
		if (!this._registry.ownerOf(tabId)) return false;
		await this._registry.release(tabId);
		await this._groups.ungroup(tabId);
		return true;
	}
	status() {
		return [...this._sessions].map(([id, session]) => ({
			id,
			clientName: session.options.clientName,
			tabIds: this._registry.tabIdsOf(session)
		}));
	}
	/** Whether a client session or pending relay connection exists. */
	hasActiveActivity() {
		return this._sessions.size > 0 || this._relayUrls.size > 0 || this._pendingCleanups > 0;
	}
	_didChangeActivity() {
		this._listeners.setEnabled(this._sessions.size > 0 || this._relayUrls.size > 0);
		if (this._sessions.size && !this._keepaliveTimer) this._keepaliveTimer = setInterval(() => void chrome.runtime.getPlatformInfo(), KEEPALIVE_INTERVAL_MS);
		else if (!this._sessions.size) {
			clearInterval(this._keepaliveTimer);
			this._keepaliveTimer = void 0;
		}
		this.onActivityChanged?.();
	}
	async _show(tabs, connectTabId, background) {
		const [firstTab] = tabs;
		if (firstTab && !background) await Promise.all([chrome.tabs.update(firstTab.id, { active: true }), chrome.windows.update(firstTab.windowId, { focused: true })]).catch(() => {});
		if (!tabs.some((tab) => tab.id === connectTabId)) await chrome.tabs.remove(connectTabId).catch(() => {});
	}
	async _cleanupClosedSession(session) {
		const ownedTabs = this._registry.ownedTabsOf(session);
		const closeTabIds = session.closesTabs ? ownedTabs.map((tab) => tab.tabId) : session.preserveTabsOnClose ? [] : ownedTabs.filter((tab) => tab.createdByClient).map((tab) => tab.tabId);
		let groupRemoved = false;
		try {
			await this._groups.cleanup(session);
			groupRemoved = true;
		} catch (error) {
			console.warn("DSH Chrome 桥接器：清理标签组失败", error);
		}
		await this._registry.releaseAll(session);
		if (groupRemoved) await Promise.all(closeTabIds.map((tabId) => chrome.tabs.remove(tabId).catch(() => {})));
	}
};
//#endregion
//#region src/tabGroupManager.ts
var CLIENT_COLORS = [
	"green",
	"blue",
	"purple",
	"orange",
	"pink",
	"cyan",
	"yellow",
	"red"
];
var STORAGE_KEY = "clientGroups";
var ClientTabGroup = class {
	color;
	groupId;
	_title;
	_defaultTitle;
	constructor(title, defaultTitle, color) {
		this._title = title;
		this._defaultTitle = defaultTitle;
		this.color = color;
	}
	async add(tabId) {
		const isNewGroup = await changeGroups(async () => {
			const isNewGroup = this.groupId === void 0;
			const options = isNewGroup ? {
				tabIds: [tabId],
				createProperties: { windowId: (await chrome.tabs.get(tabId)).windowId }
			} : {
				groupId: this.groupId,
				tabIds: [tabId]
			};
			this.groupId = await chrome.tabs.group(options);
			return isNewGroup;
		});
		if (isNewGroup) await this._applyStyle(this._title ?? this._defaultTitle);
		return isNewGroup;
	}
	async adopt(groupId) {
		this.groupId = groupId;
		await this._applyStyle(this._title);
	}
	async _applyStyle(title) {
		const style = title === void 0 ? { color: this.color } : {
			color: this.color,
			title
		};
		await changeGroups(() => chrome.tabGroups.update(this.groupId, style));
	}
};
var TabGroupManager = class {
	ready;
	_registry;
	_groups = /* @__PURE__ */ new Map();
	constructor(registry, listeners) {
		this._registry = registry;
		this.ready = this._cleanupGroupsOfPreviousServiceWorker();
		this._registry.onTabClaimed = (tab, session) => void this._moveIntoGroup(tab, session);
		listeners.add(chrome.tabs.onUpdated, (tabId, changeInfo, tab) => {
			if (changeInfo.groupId !== void 0) this._onTabChangedGroup(tabId);
		});
		listeners.add(chrome.tabGroups.onRemoved, (removed) => void this._onGroupRemoved(removed.id));
	}
	register(session) {
		const options = session.options.tabGroup;
		if (!options) return;
		const color = options.color ?? this._firstFreeColor();
		if (!CLIENT_COLORS.includes(color)) throw new Error(`不支持的标签组颜色“${color}”。请使用以下值之一：${CLIENT_COLORS.join(", ")}。`);
		this._groups.set(session, new ClientTabGroup(options.title, `Playwright · ${session.options.clientName}`, color));
	}
	async adopt(groupId, session) {
		const group = this._groups.get(session);
		if (!group) return;
		await group.adopt(groupId);
		await this._recordClientGroups();
	}
	async cleanup(session) {
		const group = this._groups.get(session);
		this._groups.delete(session);
		if (!group || group.groupId === void 0) return;
		await ungroupTabsOfGroup(group.groupId);
		await this._recordClientGroups();
	}
	async unclaimedGroups() {
		return (await chrome.tabGroups.query({})).filter((group) => !this._sessionOfGroup(group.id));
	}
	async ungroup(tabId) {
		await changeGroups(() => chrome.tabs.ungroup(tabId)).catch(() => {});
	}
	async _moveIntoGroup(tab, session) {
		const group = this._groups.get(session);
		if (!group || tab.groupId === group.groupId) return;
		if (await group.add(tab.id).catch(() => false)) await this._recordClientGroups();
	}
	async _onTabChangedGroup(tabId) {
		await pendingGroupChanges;
		const tab = await chrome.tabs.get(tabId).catch(() => void 0);
		if (!tab) return;
		const groupOwner = this._sessionOfGroup(tab.groupId);
		const owner = this._registry.ownerOf(tabId);
		if (groupOwner === owner) return;
		if (groupOwner && this._registry.isReserved(tabId)) await this.ungroup(tabId);
		else if (groupOwner) await this._registry.transfer(tab, groupOwner);
		else if (this._groups.has(owner)) await this._registry.release(tabId);
	}
	async _onGroupRemoved(groupId) {
		if (await changeGroups(async () => {
			const session = this._sessionOfGroup(groupId);
			if (!session || await chrome.tabGroups.get(groupId).catch(() => void 0)) return false;
			this._groups.get(session).groupId = void 0;
			return true;
		})) await this._recordClientGroups();
	}
	_sessionOfGroup(groupId) {
		for (const [session, group] of this._groups) if (group.groupId === groupId) return session;
	}
	_firstFreeColor() {
		const used = new Set([...this._groups.values()].map((group) => group.color));
		return CLIENT_COLORS.find((color) => !used.has(color)) ?? CLIENT_COLORS[0];
	}
	async _recordClientGroups() {
		const groups = [];
		for (const [session, group] of this._groups) if (group.groupId !== void 0) groups.push({
			groupId: group.groupId,
			closeTabs: session.options.closeTabsOnDisconnect
		});
		await chrome.storage.session.set({ [STORAGE_KEY]: groups });
	}
	async _cleanupGroupsOfPreviousServiceWorker() {
		const { [STORAGE_KEY]: groups = [] } = await chrome.storage.session.get(STORAGE_KEY);
		await Promise.all(groups.map((group) => cleanupRecordedGroup(group)));
		await chrome.storage.session.remove(STORAGE_KEY);
	}
};
async function ungroupTabsOfGroup(groupId) {
	const tabIds = (await chrome.tabs.query({ groupId })).map((tab) => tab.id).filter((id) => typeof id === "number");
	if (tabIds.length) await changeGroups(() => chrome.tabs.ungroup(tabIds));
	return tabIds;
}
async function cleanupRecordedGroup(group) {
	try {
		const tabIds = await ungroupTabsOfGroup(group.groupId);
		if (group.closeTabs) await Promise.all(tabIds.map((tabId) => chrome.tabs.remove(tabId).catch(() => {})));
	} catch (error) {
		console.warn("DSH Chrome 桥接器：清理历史标签组失败", error);
	}
}
var pendingGroupChanges = Promise.resolve();
function changeGroups(change) {
	const result = pendingGroupChanges.then(() => retryOnDrag(change));
	pendingGroupChanges = result.catch(() => {});
	return result;
}
async function retryOnDrag(action) {
	for (const delay of [
		100,
		200,
		400,
		800
	]) try {
		return await action();
	} catch (error) {
		if (!error?.message?.includes("user may be dragging a tab")) throw error;
		await new Promise((resolve) => setTimeout(resolve, delay));
	}
	return await action();
}
//#endregion
//#region src/ownedTab.ts
var NON_DEBUGGABLE_SCHEMES = [
	"chrome:",
	"edge:",
	"devtools:"
];
var REANNOUNCE_DELAY_MS = 150;
var REANNOUNCE_COOLDOWN_MS = 3e3;
function isDebuggableUrl(url) {
	return !NON_DEBUGGABLE_SCHEMES.some((scheme) => url?.startsWith(scheme));
}
var OwnedTab = class {
	tabId;
	session;
	createdByClient;
	_announced;
	_attached = false;
	_disposed = false;
	_lastReannounceTime = 0;
	constructor(tab, session, announce, createdByClient) {
		this.tabId = tab.id;
		this.session = session;
		this.createdByClient = createdByClient;
		this._announced = !announce;
	}
	async attach(requiredVersion) {
		await chrome.debugger.attach({ tabId: this.tabId }, requiredVersion);
		if (this._disposed) {
			await this._detachDebugger();
			throw new Error(`标签页 ${this.tabId} 不属于此客户端`);
		}
		this._setAttached(true);
	}
	async sendCommand(cdpSessionId, method, params) {
		const target = cdpSessionId ? {
			tabId: this.tabId,
			sessionId: cdpSessionId
		} : { tabId: this.tabId };
		return await chrome.debugger.sendCommand(target, method, params);
	}
	async dispose() {
		this._disposed = true;
		if (!this._attached) return;
		this._setAttached(false);
		await this._detachDebugger();
	}
	didNavigate(tab) {
		if (this._attached) showBadge(this.tabId, true);
		this.announce(tab);
	}
	didReceiveDebuggerEvent(source, method, params) {
		if (this._attached) this.session.cdpEvent(source, method, params);
	}
	didDetachDebugger(reason) {
		this._setAttached(false);
		this.session.tabDetached(this.tabId);
		if (reason === "target_closed") this._reannounceLater();
	}
	_reannounceLater() {
		const now = Date.now();
		if (now - this._lastReannounceTime < REANNOUNCE_COOLDOWN_MS) return;
		this._lastReannounceTime = now;
		setTimeout(async () => {
			const tab = await chrome.tabs.get(this.tabId).catch(() => void 0);
			if (tab && !this._disposed) this.announce(tab);
		}, REANNOUNCE_DELAY_MS);
	}
	announce(tab) {
		if (this._announced || !isDebuggableUrl(tab.url)) return;
		this._announced = true;
		this.session.tabClaimed(tab);
	}
	_setAttached(attached) {
		this._attached = attached;
		if (!attached) this._announced = false;
		showBadge(this.tabId, attached);
	}
	async _detachDebugger() {
		await chrome.debugger.detach({ tabId: this.tabId }).catch(() => {});
	}
};
async function detachDebuggersOfPreviousServiceWorker() {
	const targets = await chrome.debugger.getTargets();
	await Promise.all(targets.map(async ({ tabId, attached }) => {
		if (tabId === void 0 || !attached) return;
		await chrome.debugger.detach({ tabId }).then(() => showBadge(tabId, false), () => {});
	}));
}
function showBadge(tabId, attached) {
	const updates = attached ? [
		chrome.action.setBadgeText({
			tabId,
			text: "✓"
		}),
		chrome.action.setBadgeBackgroundColor({
			tabId,
			color: "#4CAF50"
		}),
		chrome.action.setTitle({
			tabId,
			title: "已连接到 Playwright 客户端"
		})
	] : [chrome.action.setBadgeText({
		tabId,
		text: ""
	}), chrome.action.setTitle({
		tabId,
		title: ""
	})];
	Promise.all(updates).catch(() => {});
}
//#endregion
//#region src/tabPicker.ts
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
var BLANK_URL = "about:blank";
var TabPicker = class {
	_registry;
	_groups;
	constructor(registry, groups) {
		this._registry = registry;
		this._groups = groups;
	}
	async candidates() {
		const [allTabs, groups] = await Promise.all([chrome.tabs.query({}), this._groups.unclaimedGroups()]);
		const isFree = (tab) => this._registry.isFree(tab.id);
		return {
			groups: groups.map((group) => ({
				id: group.id,
				title: group.title ?? "",
				color: group.color,
				tabs: allTabs.filter((tab) => tab.groupId === group.id)
			})).filter((group) => group.tabs.every(isFree)),
			tabs: allTabs.filter((tab) => isFree(tab) && isDebuggableUrl(tab.url))
		};
	}
	async apply(selection, session, connectTabId) {
		const createdByClient = selection.groupId === void 0 && !selection.tabIds?.length;
		const tabs = await this._selectedTabs(selection, session, connectTabId);
		for (const tab of tabs) this._registry.claim(tab, session, { createdByClient });
		return tabs;
	}
	async _selectedTabs(selection, session, connectTabId) {
		if (selection.groupId !== void 0) {
			const { groups } = await this.candidates();
			const group = groups.find((group) => group.id === selection.groupId);
			if (!group) throw new Error("该标签组已连接到其他客户端");
			await this._groups.adopt(group.id, session);
			return group.tabs;
		}
		if (selection.tabIds?.length) return await Promise.all(selection.tabIds.map((tabId) => chrome.tabs.get(tabId)));
		return [await navigateToBlankPage(connectTabId)];
	}
};
async function navigateToBlankPage(tabId) {
	const listeners = new ChromeListeners();
	const navigated = new Promise((resolve, reject) => {
		listeners.add(chrome.tabs.onUpdated, (updatedTabId, changeInfo, tab) => {
			if (updatedTabId === tabId && tab.url === BLANK_URL && tab.status === "complete") resolve(tab);
		});
		listeners.add(chrome.tabs.onRemoved, (removedTabId) => {
			if (removedTabId === tabId) reject(/* @__PURE__ */ new Error("用户关闭了连接页面"));
		});
	});
	navigated.catch(() => {});
	listeners.setEnabled(true);
	try {
		await chrome.tabs.update(tabId, { url: BLANK_URL });
		return await navigated;
	} finally {
		listeners.setEnabled(false);
	}
}
//#endregion
//#region src/tabRegistry.ts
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
var TabRegistry = class {
	ready = detachDebuggersOfPreviousServiceWorker();
	_tabs = /* @__PURE__ */ new Map();
	_reservedTabIds = /* @__PURE__ */ new Set();
	onTabClaimed;
	constructor(listeners) {
		listeners.add(chrome.tabs.onCreated, (tab) => this._onTabCreated(tab));
		listeners.add(chrome.tabs.onRemoved, (tabId) => this._onTabRemoved(tabId));
		listeners.add(chrome.tabs.onUpdated, (tabId, changeInfo, tab) => {
			if (changeInfo.url !== void 0) this._tabs.get(tabId)?.didNavigate(tab);
		});
		listeners.add(chrome.debugger.onEvent, (source, method, params) => {
			this._tabs.get(source.tabId)?.didReceiveDebuggerEvent(source, method, params);
		});
		listeners.add(chrome.debugger.onDetach, (source, reason) => {
			this._tabs.get(source.tabId)?.didDetachDebugger(reason);
		});
	}
	async reserve(tabId) {
		this._reservedTabIds.add(tabId);
		await this.release(tabId);
	}
	unreserve(tabId) {
		this._reservedTabIds.delete(tabId);
	}
	isReserved(tabId) {
		return this._reservedTabIds.has(tabId);
	}
	isFree(tabId) {
		return !this._tabs.has(tabId) && !this._reservedTabIds.has(tabId);
	}
	ownedTab(tabId) {
		return this._tabs.get(tabId);
	}
	ownerOf(tabId) {
		return this._tabs.get(tabId)?.session;
	}
	tabIdsOf(session) {
		return [...this._tabs.values()].filter((tab) => tab.session === session).map((tab) => tab.tabId);
	}
	ownedTabsOf(session) {
		return [...this._tabs.values()].filter((tab) => tab.session === session);
	}
	claim(tab, session, options = {}) {
		const tabId = tab.id;
		const owner = this.ownerOf(tabId);
		if (owner === session) return;
		if (owner) throw new Error("该标签页已连接到其他客户端");
		if (this._reservedTabIds.has(tabId)) throw new Error("该标签页是连接页面");
		const ownedTab = new OwnedTab(tab, session, options.announce ?? true, options.createdByClient ?? false);
		this._tabs.set(tabId, ownedTab);
		ownedTab.announce(tab);
		this.onTabClaimed?.(tab, session);
	}
	async release(tabId) {
		const tab = this._tabs.get(tabId);
		if (!tab) return;
		this._tabs.delete(tabId);
		tab.session.tabDetached(tabId);
		await tab.dispose();
	}
	async transfer(tab, to) {
		await this.release(tab.id);
		this.claim(tab, to);
	}
	async releaseAll(session) {
		await Promise.all(this.tabIdsOf(session).map((tabId) => this.release(tabId)));
	}
	_onTabCreated(tab) {
		const opener = tab.openerTabId === void 0 ? void 0 : this.ownerOf(tab.openerTabId);
		if (opener) this.claim(tab, opener);
	}
	_onTabRemoved(tabId) {
		this._reservedTabIds.delete(tabId);
		const tab = this._tabs.get(tabId);
		if (!tab) return;
		this._tabs.delete(tabId);
		tab.session.tabDetached(tabId);
		tab.dispose();
	}
};
//#endregion
//#region src/settings.ts
/**
* Persistent settings for the DSH Chrome Bridge extension.
*
* Missing values keep the original behavior, so upgrading an existing
* installation does not change how updates are applied until the user
* explicitly turns an option off in the popup.
*/
var AUTO_RELOAD_SETTING_KEY = "dsh-chrome-bridge-auto-reload";
async function getBridgeSettings() {
	return { autoReloadOnUpdate: (await chrome.storage.local.get(AUTO_RELOAD_SETTING_KEY).catch(() => ({})))[AUTO_RELOAD_SETTING_KEY] !== false };
}
async function setAutoReloadOnUpdate(enabled) {
	await chrome.storage.local.set({ [AUTO_RELOAD_SETTING_KEY]: enabled });
	return { autoReloadOnUpdate: enabled };
}
//#endregion
//#region src/background.ts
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
var UPDATE_ALARM = "dsh-chrome-bridge-update-check";
var RELOAD_MARKER_KEY = "dsh-chrome-bridge-reload-marker";
var RELOAD_RETRY_MS = 600 * 1e3;
function validTabId(value) {
	return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : void 0;
}
function requireTabId(value) {
	const tabId = validTabId(value);
	if (tabId === void 0) throw new Error("无效的标签页标识。");
	return tabId;
}
function isReloadableUrl(url) {
	if (!url) return false;
	try {
		return [
			"http:",
			"https:",
			"file:"
		].includes(new URL(url).protocol);
	} catch {
		return false;
	}
}
var Extension = class {
	_broker;
	_picker;
	_ready;
	_checkingUpdate = false;
	_updateStaged = false;
	_pendingBuildId;
	_reloadScheduled = false;
	constructor() {
		const listeners = new ChromeListeners();
		const registry = new TabRegistry(listeners);
		const groups = new TabGroupManager(registry, listeners);
		this._ready = Promise.all([registry.ready, groups.ready]);
		this._picker = new TabPicker(registry, groups);
		this._broker = new ConnectionBroker(registry, groups, this._picker, listeners);
		this._broker.onActivityChanged = () => {
			this._maybeScheduleReload();
		};
		chrome.runtime.onMessage.addListener(this._onMessage.bind(this));
		chrome.runtime.onInstalled.addListener(() => {
			this._scheduleUpdateCheck();
			this._checkForUpdate();
		});
		chrome.runtime.onStartup.addListener(() => {
			this._scheduleUpdateCheck();
			this._checkForUpdate();
		});
		chrome.alarms.onAlarm.addListener((alarm) => {
			if (alarm.name === UPDATE_ALARM) this._checkForUpdate();
		});
		this._scheduleUpdateCheck();
		this._checkForUpdate();
	}
	_scheduleUpdateCheck() {
		chrome.alarms.get(UPDATE_ALARM, (alarm) => {
			if (!alarm) chrome.alarms.create(UPDATE_ALARM, { periodInMinutes: 1 });
		});
	}
	async _showManagePage() {
		const url = chrome.runtime.getURL("manage.html");
		const [tab] = await chrome.tabs.query({ url });
		if (!tab) {
			await chrome.tabs.create({ url });
			return;
		}
		await chrome.tabs.update(tab.id, { active: true });
		await chrome.windows.update(tab.windowId, { focused: true });
	}
	async _setBadge(text) {
		await chrome.action.setBadgeText({ text }).catch(() => {});
		if (text) {
			await chrome.action.setBadgeBackgroundColor({ color: "#2563eb" }).catch(() => {});
			const settings = await getBridgeSettings();
			const suffix = text === "!" ? "自动重载被安全保护暂时拦截，请打开扩展管理页重新加载" : settings.autoReloadOnUpdate ? "没有客户端连接时将自动重新加载" : "自动重载已关闭，可在弹窗中开启";
			await chrome.action.setTitle({ title: `DSH Chrome 桥接器 - 更新已暂存；${suffix}` }).catch(() => {});
		} else await chrome.action.setTitle({ title: "DSH Chrome 桥接器" }).catch(() => {});
	}
	async _popupState(tabId) {
		const ownership = this._broker.popupOwnership(tabId);
		if (tabId === void 0) return {
			...ownership,
			controlled: false,
			tabFound: false,
			tabTitle: "",
			reloadable: false
		};
		const tab = await chrome.tabs.get(tabId).catch(() => void 0);
		if (!tab) return {
			controlled: false,
			connectedClients: ownership.connectedClients,
			tabFound: false,
			tabTitle: "",
			reloadable: false
		};
		const group = ownership.controlled && tab.groupId !== void 0 && tab.groupId !== -1 ? await chrome.tabGroups.get(tab.groupId).catch(() => void 0) : void 0;
		return {
			...ownership,
			tabFound: true,
			tabTitle: tab.title ?? "",
			reloadable: isReloadableUrl(tab.url),
			groupTitle: group?.title || void 0
		};
	}
	async _hardReloadTab(tabId) {
		const tab = await chrome.tabs.get(tabId).catch(() => void 0);
		if (!tab) throw new Error("找不到当前标签页，无法强制刷新。");
		if (!isReloadableUrl(tab.url)) throw new Error("当前页面类型不支持强制刷新；该操作仅适用于普通网页和本地文件。");
		try {
			await chrome.tabs.reload(tabId, { bypassCache: true });
		} catch (error) {
			console.warn("DSH Chrome 桥接器：强制刷新失败", error);
			throw new Error("强制刷新失败，请稍后重试。");
		}
	}
	/**
	* Compare the embedded build id with the on-disk build published by Git sync.
	* A mismatching build is staged; it is applied only when no DSH client is connected.
	*/
	async _checkForUpdate() {
		if (this._checkingUpdate) return;
		this._checkingUpdate = true;
		try {
			const response = await fetch(`${chrome.runtime.getURL("build-info.json")}?t=${Date.now()}`, { cache: "no-store" });
			if (!response.ok) return;
			const info = await response.json();
			const buildId = typeof info.buildId === "string" ? info.buildId : void 0;
			if (!buildId || buildId === "0.8.0+09838aa888b1") {
				this._updateStaged = false;
				this._pendingBuildId = void 0;
				await chrome.storage.local.remove(RELOAD_MARKER_KEY).catch(() => {});
				if (!this._broker.hasActiveActivity()) await this._setBadge("");
				return;
			}
			this._updateStaged = true;
			this._pendingBuildId = buildId;
			const settings = await getBridgeSettings();
			if (this._broker.hasActiveActivity() || !settings.autoReloadOnUpdate) {
				await this._setBadge("更新");
				return;
			}
			await this._applyStagedUpdate();
		} catch (error) {
			console.warn("DSH Chrome 桥接器：更新检查失败", error);
		} finally {
			this._checkingUpdate = false;
		}
	}
	async _maybeScheduleReload() {
		if (!this._updateStaged || this._reloadScheduled || this._broker.hasActiveActivity()) return;
		if (!(await getBridgeSettings()).autoReloadOnUpdate) {
			if (this._updateStaged) await this._setBadge("更新");
			return;
		}
		this._reloadScheduled = true;
		setTimeout(() => {
			this._reloadScheduled = false;
			this._applyStagedUpdate();
		}, 250);
	}
	async _applyStagedUpdate() {
		const buildId = this._pendingBuildId;
		if (!buildId || !this._updateStaged || this._broker.hasActiveActivity()) return;
		if (!(await getBridgeSettings()).autoReloadOnUpdate) {
			await this._setBadge("更新");
			return;
		}
		const marker = (await chrome.storage.local.get(RELOAD_MARKER_KEY).catch(() => ({})))[RELOAD_MARKER_KEY];
		if (marker?.buildId === buildId && Date.now() - (marker.at ?? 0) < RELOAD_RETRY_MS) {
			await this._setBadge("!");
			return;
		}
		await chrome.storage.local.set({ [RELOAD_MARKER_KEY]: {
			buildId,
			at: Date.now()
		} }).catch(() => {});
		await this._setBadge("");
		chrome.runtime.reload();
	}
	_onMessage(message, sender, sendResponse) {
		this._handleMessage(message, sender.tab?.id).then((result) => sendResponse({
			success: true,
			...result
		}), (error) => sendResponse({
			success: false,
			error: error.message
		}));
		return true;
	}
	async _handleMessage(message, senderTabId) {
		await this._ready;
		switch (message.type) {
			case "connectionRequested": return await this._broker.request(senderTabId, message.mcpRelayUrl);
			case "getCandidates": return await this._picker.candidates();
			case "connect": return await this._broker.connect(senderTabId, message.options, message.selection);
			case "getStatus": return { sessions: this._broker.status() };
			case "disconnect": return this._broker.disconnect(message.sessionId);
			case "getPopupState": {
				const settings = await getBridgeSettings();
				return {
					popup: await this._popupState(validTabId(message.tabId)),
					autoReloadOnUpdate: settings.autoReloadOnUpdate,
					version: "0.8.0",
					buildId: "0.8.0+09838aa888b1"
				};
			}
			case "setAutoReload": {
				if (typeof message.enabled !== "boolean") throw new Error("自动重载设置无效。");
				const settings = await setAutoReloadOnUpdate(message.enabled);
				if (this._updateStaged) if (settings.autoReloadOnUpdate && !this._broker.hasActiveActivity()) setTimeout(() => {
					this._applyStagedUpdate();
				}, 50);
				else await this._setBadge("更新");
				return { autoReloadOnUpdate: settings.autoReloadOnUpdate };
			}
			case "excludeTab": return { excluded: await this._broker.excludeTab(requireTabId(message.tabId)) };
			case "hardReloadTab":
				await this._hardReloadTab(requireTabId(message.tabId));
				return { reloaded: true };
			case "openManage":
				await this._showManagePage();
				return;
			case "keepalive": return;
		}
	}
};
new Extension();
//#endregion
