# DSH Chrome 桥接器原生适配插件

本目录是 DSH Chrome 桥接器的原生 DSH Host 插件（`@local/dsh-chrome-bridge`），随仓库的 `tools/install.ps1` 复制到安装根的 `dsh-bundle/` 后由 DSH 插件管理器安装。

## 工作方式

- 按需（`agent/pre-step`）为真正进入模型步骤的 DSH Agent/会话挂载一个官方 `@deepseek-ai/dsh-mcp-client` 实例，并把它放在该 Agent 的作用域内。
- 解析正在运行的 DSH 安装中的 `dsh-mcp-client`（保持模块与 scope 身份一致），不在插件内复制一份 DSH 私有实现。
- 读取 DSH `sessionTitle.get(agent.session)` 的会话标题，通过 `DSH_CHROME_SESSION_NAME` 传给 `tools/mcp-entry.mjs`，最终作为 Playwright MCP 的 `--session-name`，因此 Chrome 中该会话的标签组名称就是 DSH 会话名称。
- 同一会话的所有浏览器工具调用共享该会话独立的 MCP 连接和标签组；不同会话互不串组。
- 默认只给进入模型步骤的会话启动客户端，未使用的历史会话不占进程；每个已连接会话只运行一个内联 Playwright MCP Node 进程。
- 空闲回收默认开启：Agent 空闲满 `idleDisposeMs`（安装参数 `-IdleDisposeMinutes`，默认 1 分钟，0 可关闭）后释放旧客户端，并自动删除对应 Chrome 标签组；释放时先移出标签页再关闭桥接自动创建的页面，用户手动拖入的页面保留为普通标签页。手动「断开连接」保留所有页面，但同样删除标签组。
- 自动配对所需的每机随机令牌由 `tools/mcp-entry.mjs` 从 `extension/pairing.json` 读取，不写入 DSH 配置、日志或 Git。
- 浏览器工具由仓库安装器固定版本的官方 `@playwright/mcp` 提供（实际固定版本以当前仓库的安装器与运行时清单为准），工具名称为 `mcp__dsh-chrome__browser_*` 等。

## 依赖

- Windows 上的 DSH Desktop（通过 `DSH_INSTALL_DIR` 或可执行文件旁的 `resources/app.asar` 定位其内置 `dsh-mcp-client`；兼容性与实际验证环境以仓库当前说明和验证记录为准，不在操作文档里写死版本要求）。
- DSH Chrome 桥接器未打包扩展已在 Chrome 加载并启用（使用与原 Playwright Extension 相同的扩展 ID）。
- 安装根 `state/install.json`、`runtime/node_modules/@playwright/mcp` 与 `repo/extension/pairing.json` 已由 `tools/install.ps1` 准备。

## 日志与诊断

插件诊断写入安装根的 `state/native-plugin.log`（不包含配对令牌）。状态脚本 `tools/status.ps1` 会一并显示安装与同步状态。

## 局限

- DSH 大版本升级后若内部 `dsh-mcp-client` 的挂载接口发生变化，原生适配可能需要更新；升级后用 `tools/status.ps1` 与日志验证。
- 会话标题在首次挂载时确定；若之后人工重命名会话，已创建的标签组不会自动改名（重新连接或重启 DSH 后生效）。
- 空闲回收后下一轮会重新挂载客户端并创建新的同名后台标签组；旧组与桥接自动创建的页面会被清理，手动拖入的页面不会被关闭。若希望某个自动打开的页面不被回收，可先在快捷弹窗中点击「不控制此网页」。
- Chrome 147 上首次建立某会话连接时，连接页可能短暂在前台打开并占用活动标签；连接建立后的导航/新标签均在后台。Chrome 158+ 配合 token 才支持连连接页也在后台创建；在较旧 Chrome 上建议先升级或接受这一启动瞬间。
