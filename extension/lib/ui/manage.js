import { i as __toESM, n as require_client, r as require_react, t as require_jsx_runtime } from "./jsx-runtime.js";
import { a as PageHeader, o as TabItem, r as Button, t as AuthTokenSection } from "./authToken.js";
//#region src/ui/manage.tsx
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_client = require_client();
var import_jsx_runtime = require_jsx_runtime();
function upstreamLabel(upstream) {
	if (!upstream) return "Playwright 扩展 0.7.0";
	const match = /^playwright-extension@(.+)$/.exec(upstream);
	return match ? `Playwright 扩展 ${match[1]}` : upstream;
}
var ManageApp = () => {
	const [connections, setConnections] = (0, import_react.useState)([]);
	const [bridge, setBridge] = (0, import_react.useState)(null);
	const loadStatus = async () => {
		const sessions = (await chrome.runtime.sendMessage({ type: "getStatus" })).sessions;
		const loaded = await Promise.all(sessions.map(async ({ id, clientName, tabIds }) => {
			return {
				id,
				clientName,
				tabs: (await Promise.all(tabIds.map((tabId) => chrome.tabs.get(tabId).catch(() => void 0)))).filter((tab) => !!tab)
			};
		}));
		setConnections(loaded);
	};
	(0, import_react.useEffect)(() => {
		loadStatus();
		const reload = () => void loadStatus();
		const events = [
			chrome.tabs.onCreated,
			chrome.tabs.onUpdated,
			chrome.tabs.onRemoved
		];
		for (const event of events) event.addListener(reload);
		return () => {
			for (const event of events) event.removeListener(reload);
		};
	}, []);
	(0, import_react.useEffect)(() => {
		let alive = true;
		fetch(chrome.runtime.getURL("build-info.json"), { cache: "no-store" }).then((response) => response.ok ? response.json() : void 0).then((info) => {
			if (alive && info) setBridge(info);
		}).catch(() => {});
		return () => {
			alive = false;
		};
	}, []);
	const openTab = async (tab) => {
		await chrome.tabs.update(tab.id, { active: true });
		await chrome.windows.update(tab.windowId, { focused: true });
	};
	const disconnect = async (sessionId) => {
		await chrome.runtime.sendMessage({
			type: "disconnect",
			sessionId
		});
		await loadStatus();
	};
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "page",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PageHeader, {}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "card",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "card-header",
					children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
						className: "card-title",
						children: "DSH Chrome 桥接器"
					})
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "card-body",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "muted",
						children: [
							"DSH 适配版本，基于 ",
							upstreamLabel(bridge?.upstream),
							"：版本 ",
							bridge?.version ?? chrome.runtime.getManifest().version,
							bridge?.buildId ? ` · 构建 ${bridge.buildId}` : "",
							"。"
						]
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "muted",
						children: "DSH Chrome 桥接器通过每台机器独立的令牌自动配对，并在独立的后台标签组中工作。当 Git 同步拉取到更新的构建后，本扩展会在没有客户端连接时自动重新加载。"
					})]
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
				className: "section-title",
				children: "已连接的客户端"
			}),
			connections.map((connection) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "card connection",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "card-header",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
						className: "card-title",
						children: connection.clientName
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "muted",
						children: connection.tabs.length === 1 ? "1 个标签页" : `${connection.tabs.length} 个标签页`
					})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, {
						variant: "default",
						onClick: () => disconnect(connection.id),
						children: "断开连接"
					})]
				}), connection.tabs.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "list",
					children: connection.tabs.map((tab) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabItem, {
						tab,
						onClick: () => openTab(tab)
					}, tab.id))
				})]
			}, connection.id)),
			!connections.length && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "card",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "status-banner empty",
					children: "当前没有已连接的客户端。当 DSH 会话开始使用浏览器工具时，DSH Chrome 桥接器会自动连接。"
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(AuthTokenSection, {})
		]
	});
};
var container = document.getElementById("root");
if (container) (0, import_client.createRoot)(container).render(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ManageApp, {}));
//#endregion
