import { i as __toESM, n as require_client, r as require_react, t as require_jsx_runtime } from "./jsx-runtime.js";
//#region src/ui/popup.css
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
var import_client = require_client();
//#endregion
//#region src/ui/popup.tsx
var import_jsx_runtime = require_jsx_runtime();
function errorText(error) {
	if (error instanceof Error && error.message) return error.message;
	return "操作失败，请稍后重试。";
}
async function sendMessage(message) {
	let response;
	try {
		response = await chrome.runtime.sendMessage(message);
	} catch (error) {
		console.warn("DSH Chrome 桥接器弹窗：无法连接扩展后台", error);
		throw new Error("无法连接到扩展后台，请重新打开弹窗后重试。");
	}
	if (!response) throw new Error("扩展后台没有返回结果，请重试。");
	if (!response.success) {
		const message = response.error || "";
		if (/[\u3400-\u9fff]/.test(message)) throw new Error(message);
		console.warn("DSH Chrome 桥接器弹窗：扩展后台返回错误", response.error);
		throw new Error("操作失败，请稍后重试。");
	}
	return response;
}
async function fetchPopupInfo(tabId) {
	const response = await sendMessage({
		type: "getPopupState",
		tabId
	});
	if (!response.popup || typeof response.autoReloadOnUpdate !== "boolean") throw new Error("扩展后台返回的状态不完整，请重试。");
	return {
		popup: response.popup,
		autoReloadOnUpdate: response.autoReloadOnUpdate,
		version: response.version || chrome.runtime.getManifest().version,
		buildId: response.buildId || ""
	};
}
var PopupApp = () => {
	const [tabId, setTabId] = (0, import_react.useState)();
	const [info, setInfo] = (0, import_react.useState)(null);
	const [loadError, setLoadError] = (0, import_react.useState)("");
	const [feedback, setFeedback] = (0, import_react.useState)(null);
	const [busy, setBusy] = (0, import_react.useState)(null);
	(0, import_react.useEffect)(() => {
		let alive = true;
		(async () => {
			try {
				const [tab] = await chrome.tabs.query({
					active: true,
					currentWindow: true
				});
				const activeTabId = typeof tab?.id === "number" ? tab.id : void 0;
				const next = await fetchPopupInfo(activeTabId);
				if (!alive) return;
				setTabId(activeTabId);
				setInfo(next);
			} catch (error) {
				if (alive) setLoadError(errorText(error));
			}
		})();
		return () => {
			alive = false;
		};
	}, []);
	const excludeCurrentTab = async () => {
		if (busy || tabId === void 0 || !info?.popup.controlled) return;
		setBusy("exclude");
		setFeedback(null);
		try {
			const response = await sendMessage({
				type: "excludeTab",
				tabId
			});
			setFeedback({
				kind: "success",
				text: response.excluded ? "已停止控制当前网页，并将该标签页移出 DSH 标签组。" : "当前网页本来就不受 DSH 控制。"
			});
			try {
				setInfo(await fetchPopupInfo(tabId));
			} catch (error) {
				console.warn("DSH Chrome 桥接器弹窗：刷新状态失败", error);
			}
		} catch (error) {
			setFeedback({
				kind: "error",
				text: errorText(error)
			});
		} finally {
			setBusy(null);
		}
	};
	const hardReloadCurrentTab = async () => {
		if (busy || tabId === void 0 || !info?.popup.reloadable) return;
		setBusy("reload");
		setFeedback(null);
		try {
			await sendMessage({
				type: "hardReloadTab",
				tabId
			});
			setFeedback({
				kind: "success",
				text: "已强制刷新当前网页，本次加载会忽略缓存。"
			});
		} catch (error) {
			setFeedback({
				kind: "error",
				text: errorText(error)
			});
		} finally {
			setBusy(null);
		}
	};
	const changeAutoReload = async (event) => {
		if (busy || !info) return;
		const enabled = event.target.checked;
		const previous = info.autoReloadOnUpdate;
		setBusy("setting");
		setFeedback(null);
		setInfo({
			...info,
			autoReloadOnUpdate: enabled
		});
		try {
			const actual = (await sendMessage({
				type: "setAutoReload",
				enabled
			})).autoReloadOnUpdate ?? enabled;
			setInfo((current) => current ? {
				...current,
				autoReloadOnUpdate: actual
			} : current);
			setFeedback({
				kind: "success",
				text: actual ? "已开启同步更新后的自动重载。" : "已关闭同步更新后的自动重载，可随时在这里重新开启。"
			});
		} catch (error) {
			setInfo((current) => current ? {
				...current,
				autoReloadOnUpdate: previous
			} : current);
			setFeedback({
				kind: "error",
				text: errorText(error)
			});
		} finally {
			setBusy(null);
		}
	};
	const openManagePage = async () => {
		if (busy) return;
		setBusy("manage");
		setFeedback(null);
		try {
			await sendMessage({ type: "openManage" });
			window.close();
		} catch (error) {
			setFeedback({
				kind: "error",
				text: errorText(error)
			});
			setBusy(null);
		}
	};
	const renderHeader = () => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
		className: "popup-header",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", {
			className: "popup-logo",
			src: "icons/icon-32.png",
			alt: ""
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "popup-heading",
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "popup-title",
				children: "DSH Chrome 桥接器"
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "popup-meta",
				children: info ? `版本 ${info.version}${info.buildId ? ` · 构建 ${info.buildId}` : ""}` : "快捷操作"
			})]
		})]
	});
	if (!info && !loadError) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "popup",
		children: [renderHeader(), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "popup-card popup-loading",
			role: "status",
			children: "正在读取当前网页状态…"
		})]
	});
	if (loadError) return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "popup",
		children: [renderHeader(), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "popup-card",
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "popup-feedback error",
				role: "alert",
				children: loadError
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				type: "button",
				className: "button default popup-action",
				onClick: () => window.location.reload(),
				children: "重新读取"
			})]
		})]
	});
	if (!info) return null;
	const { popup } = info;
	const controlled = popup.tabFound && popup.controlled;
	const reloadable = popup.tabFound && popup.reloadable;
	const controller = popup.groupTitle ? `标签组「${popup.groupTitle}」对应的 DSH 会话` : `DSH 会话「${popup.clientName || "未知客户端"}」`;
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "popup",
		children: [
			renderHeader(),
			feedback && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: `popup-feedback ${feedback.kind}`,
				role: feedback.kind === "error" ? "alert" : "status",
				children: feedback.text
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "popup-card",
				"aria-labelledby": "popup-current-page",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "popup-card-header",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
						id: "popup-current-page",
						className: "popup-card-title",
						children: "当前网页"
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: `popup-badge ${controlled ? "controlled" : "uncontrolled"}`,
						children: controlled ? "受 DSH 控制" : "不受控制"
					})]
				}), popup.tabFound ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "popup-tab-title",
						title: popup.tabTitle,
						children: popup.tabTitle || "未命名标签页"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "popup-description",
						children: controlled ? `此网页正由${controller}控制。停止控制只会解除当前标签页，不影响其他标签页。` : "此网页不会由 DSH 控制。只有位于 DSH 标签组中的标签页才会被自动化操作。"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "popup-actions",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "button default popup-action",
							disabled: !controlled || busy !== null,
							onClick: () => void excludeCurrentTab(),
							children: busy === "exclude" ? "正在解除…" : "不控制此网页"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "button primary popup-action",
							disabled: !reloadable || busy !== null,
							onClick: () => void hardReloadCurrentTab(),
							children: busy === "reload" ? "正在刷新…" : "强制刷新网页"
						})]
					}),
					!reloadable && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "popup-note",
						children: "当前标签页类型不支持强制刷新；该操作仅适用于普通网页和本地文件。"
					})
				] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "popup-description",
					children: "无法读取当前标签页，可能它刚刚被关闭。请重新打开弹窗。"
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "popup-card",
				"aria-labelledby": "popup-quick-settings",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					id: "popup-quick-settings",
					className: "popup-card-title",
					children: "快捷设置"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
					className: "popup-setting",
					htmlFor: "popup-auto-reload",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
						className: "popup-setting-text",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "popup-setting-title",
							children: "同步更新后自动重载扩展"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "popup-setting-description",
							children: "Git 同步发现新构建且没有客户端连接时自动重载；关闭后只显示「更新」提示。"
						})]
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
						id: "popup-auto-reload",
						className: "popup-checkbox",
						type: "checkbox",
						role: "switch",
						checked: info.autoReloadOnUpdate,
						disabled: busy !== null,
						onChange: (event) => void changeAutoReload(event)
					})]
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("footer", {
				className: "popup-footer",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					className: "popup-link-button",
					disabled: busy !== null,
					onClick: () => void openManagePage(),
					children: "打开管理页面"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "popup-clients",
					children: popup.connectedClients > 0 ? `已连接 ${popup.connectedClients} 个客户端` : "当前没有已连接的客户端"
				})]
			})
		]
	});
};
var container = document.getElementById("root");
if (container) (0, import_client.createRoot)(container).render(/* @__PURE__ */ (0, import_jsx_runtime.jsx)(PopupApp, {}));
//#endregion
