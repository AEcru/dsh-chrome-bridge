import { a as PageHeader, c as check, d as require_client, f as require_react, i as ListItem, l as cross, n as getAuthToken, o as TabItem, p as __toESM, r as Button, s as alert, u as require_jsx_runtime } from "./authToken.js";
//#region src/ui/connect.tsx
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_client = require_client();
var import_jsx_runtime = require_jsx_runtime();
var SUPPORTED_PROTOCOL_VERSIONS = [2, 3];
var params = new URLSearchParams(window.location.search);
var options = sessionOptions();
function sessionOptions() {
	let clientName = "unknown";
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
	if (!relayUrl) return "Missing mcpRelayUrl parameter in URL.";
	try {
		const host = new URL(relayUrl).hostname;
		if (host !== "127.0.0.1" && host !== "[::1]") return `Playwright extension only allows loopback connections (127.0.0.1 or [::1]). Received host: ${host}`;
	} catch (e) {
		return `Invalid mcpRelayUrl parameter in URL: ${relayUrl}. ${e}`;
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
		message: "The client uses an unsupported protocol version. Update Playwright MCP or CLI to the latest version."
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
			message: `"${options.clientName}" connected.`
		});
		else setStatus({
			type: "error",
			message: response?.error || `"${options.clientName}" failed to connect.`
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
				message: `"${options.clientName}" is trying to connect to the Playwright Extension.`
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
					message: auth.source === "dsh-pairing" ? "DSH pairing token mismatch. Run tools/install.ps1 again or reload the unpacked extension." : "Invalid token provided."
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
			children: "Manage clients"
		}) }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "card",
			children: [
				status && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StatusBanner, { status }),
				status?.type === "connecting" && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "card-body",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "warning-banner",
						children: [alert(), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
							"Allowing this connection exposes the entire browser to the client, including any signed-in sessions, cookies, and content in other tabs and windows. Once approved, the client may also be able to reconnect later without showing this dialog again, unless you rotate the token on the ",
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("a", {
								href: "manage.html",
								target: "_blank",
								rel: "noreferrer",
								children: "Manage clients"
							}),
							" page and then restart the browser."
						] })]
					}), candidates && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "muted",
							children: ["Select one tab group or some tabs for the client.", options.tabGroup && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_jsx_runtime.Fragment, { children: " You can drag more tabs into the tab group of the client later." })]
						}),
						candidates.groups.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
							className: "list-title",
							children: "Tab groups"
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
							children: "Tabs"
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
						children: "Allow"
					})]
				})
			]
		})]
	});
};
function selectionSummary(selection) {
	if (selection.groupId !== void 0) return "1 tab group selected.";
	const count = selection.tabIds?.length ?? 0;
	if (count) return count === 1 ? "1 tab selected." : `${count} tabs selected.`;
	return "Nothing selected. The client gets a new blank tab.";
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
		title: group.title || "Unnamed group",
		subtitle: `Tab group, ${group.tabs.length === 1 ? "1 tab" : `${group.tabs.length} tabs`}`,
		checked,
		onClick
	});
};
var VersionMismatchError = ({ extensionVersion }) => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
		"The DSH client requires a newer extension build (loaded version: ",
		extensionVersion,
		").",
		" ",
		"Run ",
		/* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", { children: "tools/sync.ps1" }),
		" from the DSH Chrome Bridge repository, or reload the unpacked extension after pulling the latest build."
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
