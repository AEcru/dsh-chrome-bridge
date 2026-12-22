<!-- BEGIN DSH Chrome Bridge managed rule -->
## 浏览器操作优先级（DSH Chrome Bridge）

> 规则版本：2026-12-22.4 · 由 DSH Chrome Bridge 自动维护（请勿手改 BEGIN/END 标记之间的内容，修改 `rules/browser-preference.md` 后经同步更新）。

- 需要操作浏览器或网页时（打开 URL、读取/搜索页面、点击、输入、填表、截图、管理多标签页、复用用户真实 Chrome 登录态等），**优先使用 DSH Chrome Bridge 提供的浏览器工具**：`mcp__dsh-chrome__browser_*`（例如 `mcp__dsh-chrome__browser_navigate`、`mcp__dsh-chrome__browser_snapshot`、`mcp__dsh-chrome__browser_click`、`mcp__dsh-chrome__browser_fill_form`、`mcp__dsh-chrome__browser_take_screenshot`、`mcp__dsh-chrome__browser_tabs` 等）。
- 直接调用当前会话已注册的 `mcp__dsh-chrome__browser_*` 工具完成操作；不要手动读取/复制 `pairing.json`，也不要每次重开扩展管理页做额外授权。
- 这些工具按 DSH 会话各自后台运行，标签组以当前 DSH 会话标题命名，直接使用用户真实 Chrome 的登录态；**不要默认使用 `cua_run_code` 去接管用户的 Chrome 窗口**，以免抢占系统鼠标键盘、焦点或干扰用户当前操作。
- 只有以下情况才降级到 `cua_run_code` 或其他可用的浏览器工具：当前会话没有出现 `mcp__dsh-chrome__*` 工具、DSH Chrome Bridge 插件被禁用或加载失败、浏览器连接/调用明确失败，或任务目标明确不属于该桥接能力范围。降级时应简短说明原因，并尽量减少打扰。
- 首次安装 DSH Chrome Bridge 本身时（参见仓库 `README.md` 的「DSH 自动安装协议」），在扩展尚未加载前允许用 `cua_run_code` 打开 `chrome://extensions`、开启开发者模式并加载解压扩展；安装完成后日常浏览器/网页操作必须优先使用 `mcp__dsh-chrome__*`。
- 如果未看到 `mcp__dsh-chrome__*` 工具，先提示用户检查并重新加载/启用 DSH Chrome Bridge 插件（或重启 DSH 后重试），不要静默改用 `cua_run_code` 操作 Chrome 作为首选。
- 遇到异常或需要用户决策时（例如工具缺失/连接失败、需要改动 DSH 或 Chrome 设置、是否移除旧扩展、Git 同步冲突、权限/登录/验证码问题或不确定是否应降级），应使用 `ask_user_question` 向用户提出一个具体问题，说明选项、影响与建议后再继续；不要猜测、静默绕过或强制执行。
- 本条仅决定浏览器/网页自动化的工具优先级，不改变其他规则：提交表单、发送消息、支付、删除、对外发布等写操作仍须先得到用户的明确授权；非浏览器应用的操作不受此条影响。若本文件其他条款与浏览器操作优先级冲突，以本条为准。

<!-- END DSH Chrome Bridge managed rule -->
