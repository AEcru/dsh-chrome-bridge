import { i as __toESM, r as require_react, t as require_jsx_runtime } from "./jsx-runtime.js";
//#region src/ui/icons.css
var import_react = /* @__PURE__ */ __toESM(require_react(), 1);
//#endregion
//#region src/ui/icons.tsx
var import_jsx_runtime = require_jsx_runtime();
var cross = () => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", {
		className: "octicon color-text-danger",
		viewBox: "0 0 16 16",
		version: "1.1",
		width: "16",
		height: "16",
		"aria-hidden": "true",
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", {
			fillRule: "evenodd",
			d: "M3.72 3.72a.75.75 0 011.06 0L8 6.94l3.22-3.22a.75.75 0 111.06 1.06L9.06 8l3.22 3.22a.75.75 0 11-1.06 1.06L8 9.06l-3.22 3.22a.75.75 0 01-1.06-1.06L6.94 8 3.72 4.78a.75.75 0 010-1.06z"
		})
	});
};
var check = () => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", {
		"aria-hidden": "true",
		height: "16",
		viewBox: "0 0 16 16",
		version: "1.1",
		width: "16",
		"data-view-component": "true",
		className: "octicon color-icon-success",
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", {
			fillRule: "evenodd",
			d: "M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z"
		})
	});
};
var alert = () => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", {
		className: "octicon",
		viewBox: "0 0 16 16",
		width: "16",
		height: "16",
		"aria-hidden": "true",
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z" })
	});
};
var page = () => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", {
		className: "tab-favicon",
		viewBox: "0 0 16 16",
		width: "16",
		height: "16",
		"aria-hidden": "true",
		fill: "none",
		stroke: "currentColor",
		strokeWidth: "1.5",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", {
			x: "1.75",
			y: "2.75",
			width: "12.5",
			height: "10.5",
			rx: "2"
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M2 6.25h12" })]
	});
};
var copy = () => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", {
		className: "octicon",
		viewBox: "0 0 16 16",
		width: "16",
		height: "16",
		"aria-hidden": "true",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M0 6.75C0 5.784.784 5 1.75 5h1.5a.75.75 0 0 1 0 1.5h-1.5a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-1.5a.75.75 0 0 1 1.5 0v1.5A1.75 1.75 0 0 1 9.25 16h-7.5A1.75 1.75 0 0 1 0 14.25Z" }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M5 1.75C5 .784 5.784 0 6.75 0h7.5C15.216 0 16 .784 16 1.75v7.5A1.75 1.75 0 0 1 14.25 11h-7.5A1.75 1.75 0 0 1 5 9.25Zm1.75-.25a.25.25 0 0 0-.25.25v7.5c0 .138.112.25.25.25h7.5a.25.25 0 0 0 .25-.25v-7.5a.25.25 0 0 0-.25-.25Z" })]
	});
};
//#endregion
//#region src/ui/tabItem.tsx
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
var Button = ({ variant, onClick, children }) => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
		className: `button ${variant}`,
		onClick,
		children
	});
};
var PageHeader = ({ children }) => {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
		className: "page-header",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", {
				className: "page-logo",
				src: "icons/icon-48.png",
				alt: ""
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
				className: "page-title",
				children: "DSH Chrome 桥接器"
			}),
			children
		]
	});
};
var ListItem = ({ icon, title, subtitle, checked, onClick }) => {
	const content = /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [icon, /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "tab-content",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "tab-title",
			title,
			children: title
		}), subtitle && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "tab-url",
			title: subtitle,
			children: subtitle
		})]
	})] });
	if (checked === void 0) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "tab-item" + (onClick ? " clickable" : ""),
		onClick,
		children: content
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
		className: "tab-item clickable" + (checked ? " selected" : ""),
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
			type: "checkbox",
			className: "tab-checkbox",
			checked,
			onChange: onClick
		}), content]
	});
};
var TabItem = ({ tab, checked, onClick }) => {
	const [iconFailed, setIconFailed] = import_react.useState(false);
	const icon = tab.favIconUrl && !iconFailed ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", {
		className: "tab-favicon",
		src: tab.favIconUrl,
		alt: "",
		onError: () => setIconFailed(true)
	}) : page();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ListItem, {
		icon,
		title: tab.title || "未命名标签页",
		subtitle: tab.url,
		checked,
		onClick
	});
};
//#endregion
//#region src/ui/copyToClipboard.tsx
/**
* Copyright (c) Microsoft Corporation.
*
* Licensed under the Apache License, Version 2.0 (the "License");
* you may not use this file except in compliance with the License.
* You may obtain a copy of the License at
*
*     http://www.apache.org/licenses/LICENSE-2.0
*
* Unless required by applicable law or agreed to in writing, software
* distributed under the License is distributed on an "AS IS" BASIS,
* WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
* See the License for the specific language governing permissions and
* limitations under the License.
*/
/**
* A copy to clipboard button.
*/
var CopyToClipboard = ({ value }) => {
	const [icon, setIcon] = import_react.useState("copy");
	import_react.useEffect(() => {
		setIcon("copy");
	}, [value]);
	import_react.useEffect(() => {
		if (icon === "check") {
			const timeout = setTimeout(() => {
				setIcon("copy");
			}, 3e3);
			return () => clearTimeout(timeout);
		}
	}, [icon]);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
		className: "icon-button",
		title: "复制到剪贴板",
		"aria-label": "复制到剪贴板",
		onClick: import_react.useCallback(() => {
			navigator.clipboard.writeText(value).then(() => {
				setIcon("check");
			}, () => {
				setIcon("cross");
			});
		}, [value]),
		children: icon === "check" ? check() : icon === "cross" ? cross() : copy()
	});
};
//#endregion
//#region src/ui/authToken.tsx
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
* Modified by the DSH Chrome Bridge project: a per-machine pairing.json token
* is preferred over the extension-local random token so a local DSH bridge can
* pair without a manually copied token or a connection confirmation click.
*/
var PAIRING_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,}$/;
async function getPairingToken() {
	try {
		const response = await fetch(chrome.runtime.getURL("pairing.json"), { cache: "no-store" });
		if (!response.ok) return void 0;
		const data = await response.json();
		if (typeof data.token === "string" && PAIRING_TOKEN_PATTERN.test(data.token)) return data.token;
		console.warn("DSH Chrome 桥接器：pairing.json 存在，但不包含有效令牌");
	} catch {}
}
/**
* Resolve the token used to authenticate local Playwright MCP/CLI clients.
* pairing.json is written by tools/install.ps1 and read by tools/mcp-entry.mjs.
*/
var getAuthToken = async () => {
	const pairingToken = await getPairingToken();
	if (pairingToken) return {
		token: pairingToken,
		source: "dsh-pairing"
	};
	return {
		token: getOrCreateAuthToken(),
		source: "local"
	};
};
var AuthTokenSection = ({}) => {
	const [auth, setAuth] = (0, import_react.useState)(null);
	(0, import_react.useEffect)(() => {
		let alive = true;
		getAuthToken().then((value) => {
			if (alive) setAuth(value);
		});
		return () => {
			alive = false;
		};
	}, []);
	const onRegenerateToken = (0, import_react.useCallback)(() => {
		const newToken = generateAuthToken();
		localStorage.setItem("auth-token", newToken);
		setAuth({
			token: newToken,
			source: "local"
		});
	}, []);
	if (auth?.source === "dsh-pairing") return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "card",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "card-header",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "card-title",
					children: "DSH 配对"
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "card-body",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "muted",
					children: [
						"此 Chrome 配置文件已通过 ",
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", { children: "pairing.json" }),
						" 中的每机随机令牌与 DSH Chrome 桥接器配对。"
					]
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "muted",
					children: "本地 DSH 桥接器读取同一个文件，因此会自动连接，无需连接确认对话框，也无需选择标签页。令牌绝不会保存到 Git。"
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "card-footer",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "muted",
					children: [
						"如需重新配对此机器，请再次运行 ",
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", { children: "tools/install.ps1" }),
						"，或删除 ",
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", { children: "pairing.json" }),
						" 后重新加载扩展程序。请勿共享令牌。"
					]
				})
			})
		]
	});
	if (!auth) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "card",
		children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "card-body",
			children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "muted",
				children: "正在加载配对状态…"
			})
		})
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "card",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "card-header",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "card-title",
					children: "令牌"
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "card-body",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "muted",
					children: "拥有此令牌的客户端无需连接确认对话框即可连接。请为客户端设置以下环境变量："
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "auth-token-container",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", {
						className: "auth-token-code",
						children: authTokenCode(auth.token)
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CopyToClipboard, { value: authTokenCode(auth.token) })]
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "card-footer",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "muted",
					children: "新令牌会使当前令牌失效。已连接的客户端会保持连接，直到你将其断开。"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Button, {
					variant: "default",
					onClick: onRegenerateToken,
					children: "轮换令牌"
				})]
			})
		]
	});
};
function authTokenCode(authToken) {
	return `PLAYWRIGHT_MCP_EXTENSION_TOKEN=${authToken}`;
}
function generateAuthToken() {
	const array = /* @__PURE__ */ new Uint8Array(32);
	crypto.getRandomValues(array);
	return btoa(String.fromCharCode.apply(null, Array.from(array))).replace(/[+/=]/g, (match) => {
		switch (match) {
			case "+": return "-";
			case "/": return "_";
			case "=": return "";
			default: return match;
		}
	});
}
var getOrCreateAuthToken = () => {
	let token = localStorage.getItem("auth-token");
	if (!token) {
		token = generateAuthToken();
		localStorage.setItem("auth-token", token);
	}
	return token;
};
//#endregion
export { PageHeader as a, check as c, ListItem as i, cross as l, getAuthToken as n, TabItem as o, Button as r, alert as s, AuthTokenSection as t };
