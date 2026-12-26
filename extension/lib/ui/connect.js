import { i as __toESM, n as require_client, r as require_react, t as require_jsx_runtime } from "./jsx-runtime.js";
import { a as PageHeader, c as check, i as ListItem, l as cross, n as getAuthToken, o as TabItem, r as Button, s as alert } from "./authToken.js";
//#region src/ui/connect.tsx
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_client = require_client();
var import_jsx_runtime = require_jsx_runtime();
var SUPPORTED_PROTOCOL_VERSIONS = [2, 3];
var params = new URLSearchParams(window.location.search);
var options = sessionOptions();
function sessionOptions() {
	let clientName = "未知客户端";
	try {
		clientName = JSON.parse(params.get("client") || "{}").name || clientName;
	} catch {}
	const tabGroup = params.get("tabGroup") === "false" ? void 0 : {
		title: params.get("tabGroupTitle") ?? void 0,
		color: params.get("tabGroupColor") ?? void 0
	};
	return {
		protocolVersion: requestedProtocolVersion(),
		clientName,
		tabGroup,
		background: params.get("background") === "true",
		closeTabsOnDisconnect: params.get("closeTabsOnDisconnect") === "true"
	};
}
function relayUrlError(relayUrl) {
	if (!relayUrl) return "URL 中缺少 mcpRelayUrl 参数。";
	try {
		const host = new URL(relayUrl).hostname;
		if (host !== "127.0.0.1" && host !== "[::1]") return `Playwright 扩展仅允许回环地址连接（127.0.0.1 或 [::1]）。收到的主机地址：${host}`;
	} catch (e) {
		return `URL 中的 mcpRelayUrl 参数无效：${relayUrl}。${e}`;
	}
}
function requestedProtocolVersion() {
	const version = parseInt(params.get("protocolVersion") ?? "", 10);
	return isNaN(version) ? 1 : version;
}
function protocolVersionError() {
	if (options.protocolVersion > Math.max(...SUPPORTED_PROTOCOL_VERSIONS)) return {
		type: "error",
		versionMismatch: { extensionVersion: chrome.runtime.getManifest().version }
	};
	if (options.protocolVersion < Math.min(...SUPPORTED_PROTOCOL_VERSIONS)) return {
		type: "error",
		message: "客户端使用的协议版本不受支持。请将 Playwright MCP 或 CLI 更新到最新版本。"
	};
}
var ConnectApp = () => {
	const [status, setStatus] = (0, import_react.useState)(null);
	const [candidates, setCandidates] = (0, import_react.useState)(null);
	const [selection, setSelection] = (0, import_react.useState)({});
	const connect = (0, import_react.useCallback)(async (selection) => {
		setCandidates(null);
		const response = await chrome.runtime.sendMessage({
			type: "connect",
			options,
			selection
		}).catch((e) => ({ error: String(e) }));
		if (response?.success) setStatus({
			type: "connected",
			message: `“${options.clientName}”已连接。`
		});
		else setStatus({
			type: "error",
			message: response?.error || `“${options.clientName}”连接失败。`
		});
	}, []);
	(0, import_react.useEffect)(() => {
		const start = async () => {
			const relayUrl = params.get("mcpRelayUrl");
			const urlError = relayUrlError(relayUrl);
			if (urlError) {
				setStatus({
					type: "error",
					message: urlError
				});
				return;
			}
			const versionError = protocolVersionError();
			if (versionError) {
				setStatus(versionError);
				return;
			}
			setStatus({
				type: "connecting",
				message: `“${options.clientName}”正在尝试连接到 Playwright 扩展。`
			});
			await chrome.runtime.sendMessage({
				type: "connectionRequested",
				mcpRelayUrl: relayUrl
			});
			const token = params.get("token");
			if (!token) {
				setCandidates(await chrome.runtime.sendMessage({ type: "getCandidates" }));
				return;
			}
			const url = new URL(window.location.href);
			url.searchParams.delete("token");
			window.history.replaceState(null, "", url);
			const auth = await getAuthToken();
			if (token !== auth.token) {
				setStatus({
					type: "error",
					message: auth.source === "dsh-pairing" ? "DSH 配对令牌不匹配。请重新运行 tools/install.ps1，或重新加载未打包的扩展程序。" : "提供的令牌无效。"
				});
				return;
			}
			let selection = {};
			const title = options.tabGroup?.title;
			if (params.get("resumeSession") === "true" && title) {
				const { groups } = await chrome.runtime.sendMessage({ type: "getCandidates" });
				const matches = groups.filter((group) => group.color === "grey" && group.title === title);
				if (matches.length === 1) selection = { groupId: matches[0].id };
			}
			await connect(selection);
		};
		start();
		const keepalive = setInterval(() => void chrome.runtime.sendMessage({ type: "keepalive" }).catch(() => {}), 2e4);
		return () => clearInterval(keepalive);
	}, [connect]);
	const toggleGroup = (groupId) => setSelection(selection.groupId === groupId ? {} : { groupId });
	const toggleTab = (tabId) => {
		const tabIds = selection.tabIds ?? [];
		setSelection({ tabIds: tabIds.includes(tabId) ? tabIds.filter((id) => id !== tabId) : [...tabIds, tabId] });
	};
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "page",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PageHeader, { children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("a", {
			className: "page-header-link",
			href: "manage.html",
			target: "_blank",
			rel: "noreferrer",
			children: "管理客户端"
		}) }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "card",
			children: [
				status && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StatusBanner, { status }),
				status?.type === "connecting" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "card-body",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "warning-banner",
						children: [alert(), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
							"允许此连接会将整个浏览器暴露给客户端，包括任何已登录的会话、Cookie，以及其他标签页和窗口中的内容。 批准后，除非你在",
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("a", {
								href: "manage.html",
								target: "_blank",
								rel: "noreferrer",
								children: "管理客户端"
							}),
							"页面轮换令牌并重启浏览器， 否则客户端之后可能无需再次显示此对话框即可重新连接。"
						] })]
					}), candidates && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "muted",
							children: ["为此客户端选择一个标签组或若干标签页。", options.tabGroup && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_jsx_runtime.Fragment, { children: " 稍后你可以将更多标签页拖入该客户端的标签组。" })]
						}),
						candidates.groups.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
							className: "list-title",
							children: "标签组"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
							className: "list",
							children: candidates.groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(GroupItem, {
								group,
								checked: selection.groupId === group.id,
								onClick: () => toggleGroup(group.id)
							}, group.id))
						})] }),
						candidates.tabs.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
							className: "list-title",
							children: "标签页"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
							className: "list",
							children: candidates.tabs.map((tab) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TabItem, {
								tab,
								checked: !!selection.tabIds?.includes(tab.id),
								onClick: () => toggleTab(tab.id)
							}, tab.id))
						})] })
					] })]
				}),
				candidates && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "card-footer",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "muted",
						children: selectionSummary(selection)
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, {
						variant: "primary",
						onClick: () => connect(selection),
						children: "允许"
					})]
				})
			]
		})]
	});
};
function selectionSummary(selection) {
	if (selection.groupId !== void 0) return "已选择 1 个标签组。";
	const count = selection.tabIds?.length ?? 0;
	if (count) return count === 1 ? "已选择 1 个标签页。" : `已选择 ${count} 个标签页。`;
	return "未选择任何内容。客户端将获得一个新的空白标签页。";
}
var GROUP_COLORS = {
	grey: "#5f6368",
	blue: "#1a73e8",
	red: "#d93025",
	yellow: "#f9ab00",
	green: "#188038",
	pink: "#d01884",
	purple: "#a142f4",
	cyan: "#007b83",
	orange: "#fa903e"
};
var GroupItem = ({ group, checked, onClick }) => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ListItem, {
		icon: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
			className: "tab-favicon group-dot",
			style: { backgroundColor: GROUP_COLORS[group.color] }
		}),
		title: group.title || "未命名标签组",
		subtitle: `标签组，${group.tabs.length === 1 ? "1 个标签页" : `${group.tabs.length} 个标签页`}`,
		checked,
		onClick
	});
};
var VersionMismatchError = ({ extensionVersion }) => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
		"DSH 客户端需要更新版本的扩展构建（当前已加载版本：",
		extensionVersion,
		"）。",
		" ",
		"请从 DSH Chrome 桥接器仓库运行 ",
		/* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", { children: "tools/sync.ps1" }),
		"，或在拉取最新构建后重新加载未打包的扩展程序。"
	] });
};
var StatusBanner = ({ status }) => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: `status-banner ${status.type}`,
		children: [
			status.type === "connected" && check(),
			status.type === "error" && cross(),
			"versionMismatch" in status ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(VersionMismatchError, { extensionVersion: status.versionMismatch.extensionVersion }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { children: status.message })
		]
	});
};
var container = document.getElementById("root");
if (container) (0, import_client.createRoot)(container).render(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ConnectApp, {}));
//#endregion
