# DSH Chrome Bridge

**DeepSeek Harness 的原生 Chrome 后台自动化桥接。** 它由一份轻量魔改的 Playwright Extension（源自官方项目）、安装器固定版本的官方 Playwright MCP、原生 DSH Host 插件和 Git 双向同步工具组成，让 DSH 直接在你正在使用的 Chrome 登录态里，以后台标签组操作网页。**本文不写死版本号**：实际版本以克隆到的仓库清单、安装器输出和状态脚本为准。

- GitHub：<https://github.com/AEcru/dsh-chrome-bridge>
- Gitee 镜像（公开）：<https://gitee.com/aecru/dsh-chrome-bridge>
- 许可：Apache-2.0（保留 Playwright 上游版权与 NOTICE，见 `LICENSE`、`licenses/playwright/`、`THIRD_PARTY_NOTICES.md`）

![DSH Chrome Bridge 图标：圆滚滚的蓝色大肥鱼抱着浏览器窗口](artwork/icon-master-512.png)

## 给 DSH 的自动安装入口

把下面这段话交给任意一台目标机器上的 DSH（或直接对 DSH 说）：

> 请读取 `https://github.com/AEcru/dsh-chrome-bridge` 的 README，按「DSH 自动安装协议」为我安装并验证 DSH Chrome Bridge。GitHub 无法访问时改用 `https://gitee.com/aecru/dsh-chrome-bridge`。不要输出、提交或回传 `extension/pairing.json` 的内容或任何令牌。

DSH 应按本文「DSH 自动安装协议」执行；不需要用户手工复制 token、逐次点 Allow 或逐个创建 bundle。
可直接复制给目标机 DSH 的完整版提示词也保存在 [`docs/INTEGRATION_PROMPT.md`](docs/INTEGRATION_PROMPT.md)。

## 为什么它比单用官方 Playwright Extension 更适合 DSH

| 方面 | 官方 Playwright Extension | DSH Chrome Bridge |
|---|---|---|
| 首次授权 | 打开连接页，用户点 Allow 并选标签页 | 安装器生成每机随机配对令牌，扩展与 DSH 自动配对；**无点选** |
| Token 配置 | 从扩展页手工复制，或逐个客户端配置 | `tools/install.ps1` 生成 `extension/pairing.json`；MCP 入口自动读取，令牌不进 DSH 配置、日志或 Git |
| 多会话 | 单个客户端共享连接与标签组 | 原生 DSH 插件为每个进入模型步骤的会话挂载独立客户端；**标签组标题 = DSH 会话标题**，并有独立配色 |
| 会话隔离 | 由使用者手工维护 tab group | 每个会话只控制自己的新后台标签组；默认不触碰已有标签页 |
| 资源开销 | 手工启动客户端 | 懒挂载：未被使用的历史会话不启动进程；每个已连接会话仅 **1 个** Node 进程（CLI 同进程加载） |
| 更新 | 商店自动更新；解压版手工重载 | GitHub + Gitee 双向同步脚本：自动提交/拉取/重建/推送；扩展检测到新 build 且空闲时自 reload |
| DSH 诊断 | 扩展管理页查看连接 | `tools/status.ps1`（磁盘/同步/Git 状态）、`state/native-plugin.log`、`state/mcp-entry.log`、`state/sync-status.json` |
| 全局规则 | 无内置偏好 | 自动维护 DSH 全局 `AGENTS.md` 受管规则：浏览器/网页操作优先使用 `mcp__dsh-chrome__browser_*` 后台操作，不默认抢占 Chrome 窗口 |
| 分发 | Chrome Web Store | 公开 Git 仓库；解压目录一次加载后，新机器可由 DSH 电脑操作自动加载，无需商店 |

**诚实边界**：网页自动化的底层能力与性能仍来自官方 `@playwright/mcp` / Playwright（引擎源码保持未修改，协议兼容；实际固定依赖版本见安装器与运行时清单），本项目的“超越”在于 DSH 原生多会话集成、免手工授权、可迁移性与自动运维；不声称网页点击/快照本身比官方引擎更快。

## 实测环境与限制

- 已验证的核心范围：Windows、DSH Desktop、Google Chrome、Playwright Extension 同 ID 解压版、官方 Playwright MCP。具体当时的系统/DSH/Chrome/构建号是带日期的**历史快照**，见 [`docs/VERIFICATION.md`](docs/VERIFICATION.md)；不要把那些版本号当作固定安装要求，安装以当前仓库文件与实际输出为准。
- 仅面向 Windows + 标准 Google Chrome + DSH Desktop（当前设计范围）。其他 Chromium/系统需自行适配。
- 更完整的构建、配对、后台、会话命名、自更新与双远端同步证据见 [`docs/VERIFICATION.md`](docs/VERIFICATION.md)。
- 扩展沿用官方 Playwright Extension 的扩展 ID `mmlmfjhmonkocbjadbfplnigmagldckm` 以便未修改的 Playwright MCP 直接连接；因此目标 Chrome 里**不能同时启用商店版 Playwright Extension**，加载本解压扩展前请先移除/禁用商店版。
- Chrome 147 缺少 `--open-in-background` 支持：DSH 某会话**首次**建立连接时，连接页可能短暂在前台打开并占用活动标签；自动连接无需点击，连接建立后的导航、新建标签都在后台。Chrome `158.0.8127.2+` 支持配合 token 后台打开连接页。
- 会话标题在首次挂载时固化；之后人工重命名会话不会自动修改已创建的 Chrome 标签组，重连/重启 DSH 后生效。
- 原生插件通过运行中 DSH 安装内的 `dsh-mcp-client` 模块挂载；DSH 大版本升级后若内部接口变化可能需要适配，升级后以 `tools/status.ps1`、日志与验证流程确认。
- 空闲回收默认开启（`idleDisposeMs=60000`，即空闲 1 分钟；安装时可用 `-IdleDisposeMinutes` 调整，0 可关闭）。会话空闲超时后会自动删除其 Chrome 标签组，并关闭桥接自动创建的标签页。

## DSH 自动安装协议（供 DSH Agent 逐步执行）

### 0. 前提检查

目标机需有：Windows 10/11、Chrome、DSH Desktop（当前可正常运行的 Desktop 版本）、Git、Node.js（满足仓库构建工具的当前要求）、npm。检查：

```powershell
node -v; npm -v; git --version
```

### 1. 克隆（默认装到当前用户目录）

```powershell
$root = Join-Path $env:USERPROFILE 'dsh-chrome-bridge'
$repo = Join-Path $root 'repo'
New-Item -ItemType Directory -Force $root | Out-Null
git clone https://github.com/AEcru/dsh-chrome-bridge.git $repo
# GitHub 不可达时：
# git clone https://gitee.com/aecru/dsh-chrome-bridge.git $repo
```

GitHub 与 Gitee 仓库均为公开、匿名可读（Gitee 已由仓库所有者手动设为开源并验证匿名 raw 访问与 `git ls-remote`）。若其他机器需要**推送**本地修改，需在该机器配置自己的 GitHub/Gitee 凭据（Git Credential Manager 或 SSH），不要把令牌写进仓库或 URL。

### 2. 运行安装器（准备运行时、配对令牌、原生插件 bundle）

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$repo\tools\install.ps1"
```

安装器会：

1. 检查 Node/npm/Git；安装 `extension-src` 构建依赖并构建 `repo\extension`（已将上游 TypeScript/React 编译为 Chrome 可加载的解压扩展）。
2. 按仓库当前安装清单在 `<root>\runtime` 安装固定版本的 `@playwright/mcp`（具体版本号以安装器输出为准，不在提示词里写死）。
3. 生成每机随机令牌到 `repo\extension\pairing.json`（**已 gitignore，绝不提交或显示**）。
4. 把 `repo\dsh-plugin` 复制为 `<root>\dsh-bundle`（原生 Host 插件）。
5. 写入 `<root>\state\install.json`。
6. 默认注册当前用户计划任务 `DSH Chrome Bridge Sync`（每天 08:00、20:00 各运行一次 `tools\sync.ps1`；其余时间不自动运行，需要时仍可手动运行 `tools\sync.ps1`）；不需要自动更新时加 `-NoSyncTask`。
7. 幂等更新 DSH 全局规则 `<DSH_HOME>\AGENTS.md`（默认 `%USERPROFILE%\.dsh\AGENTS.md`）：写入/刷新「浏览器操作优先级」受管规则块，并把旧的浏览器自动化规则合并到新优先级。修改前备份到 `<root>\state\rule-backups\`。

安装参数：`-ChromeProfileDirectory "Default"` 默认连 Chrome 的 `Default` 配置；若目标机 Chrome 的主配置目录不是 `Default`（`chrome://version` 的「个人资料路径/Profile Path」最后一级，如 `Profile 1`），请用 `-ChromeProfileDirectory "Profile 1"` 安装，之后 `mcp-entry.mjs` 会自动向 Playwright MCP 传递 `--profile-dir-name`。安装失败时会写入 `<root>\state\install-error.json`，成功重装会清除该文件。

输出 `INSTALL_OK` 后，记住 `extension` 与 `bundle` 路径（在 `install.json` 也可读）。

### 3. 用 DSH 电脑操作在 Chrome 中加载扩展（每台新机器仅一次）

> 此时 DSH Chrome Bridge 尚未安装，属于浏览器优先规则的降级例外：允许用 `cua_run_code` 仅操作 `chrome://extensions` 与文件夹选择框完成本次安装；不要用它操作业务网页。

1. 打开 Chrome 的 `chrome://extensions/`（建议 DSH 用电脑操作**新开一个 Chrome 窗口**，不要改用户已有标签页）。
2. 打开右上角「开发者模式 / Developer mode」。
3. 若已有商店版 `Playwright Extension`，先移除/禁用它（与我们的扩展同 ID，冲突）。
4. 点「加载未打包的扩展程序 / Load unpacked」，选择：
   ```
   <root>\repo\extension
   ```
   Windows 文件夹选择框可能作为 `chrome.exe` 的另一个窗口出现；在「文件夹」输入框填写完整路径并点「选择文件夹」。
5. 加载成功应看到 **DSH Chrome Bridge**（版本号以 `chrome://extensions` 和仓库当前构建为准），图标是蓝色大肥鱼抱着浏览器，ID 应与官方 Playwright Extension 相同（`mmlmfjhmonkocbjadbfplnigmagldckm`）。

### 4. 在 DSH 中安装原生插件 bundle

DSH Agent 调用自己的插件管理工具：

```json
{ "action": "install_bundle", "target": "<root>\\dsh-bundle" }
```

（`<root>` 替换为实际绝对路径，例如 `C:\Users\admin\dsh-chrome-bridge`。）

预期返回 `application: "applied"`、bundle `@local/dsh-chrome-bridge`。之后 DSH 会加载原生 Host 插件；它会在会话进入模型步骤时自动挂载 `dsh-chrome` MCP。若已安装旧版本并想重载，先 `set_bundle enabled=false` 再 `set_bundle enabled=true`。

> 从旧版手工配置升级时：如之前装过 `@local/dsh-playwright-chrome` 或 `@local/dsh-chrome-bridge` 的旧配置型版本，请先移除旧 bundle；新包使用同名 `@local/dsh-chrome-bridge`，内容为原生插件。

### 5. 验证（DSH Agent 执行，不暴露令牌）

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$repo\tools\status.ps1"
```

应显示 `磁盘就绪 : 是`、`配对状态 : 有效`、`全局 DSH 规则 : 最新`、`同步任务 : ... [已注册=是]`、`同步计划 : ... [状态=符合预期]`；`版本/构建` 以当时实际输出为准，不要复制进固定提示词。脚本的 `-Json` 输出仍保留供程序读取的英文键名与枚举值。

同时确认全局规则已生效：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$repo\tools\apply-dsh-rule.ps1" -Check
```

输出 `[dsh-rule] 未变化：...` 表示 `<DSH_HOME>\AGENTS.md` 已包含当前受管规则；若刚安装且 DSH 正在运行，规则通常在下一条用户消息或新会话中生效。

随后在新的 DSH 会话或现有会话的下一轮中，直接让 DSH 使用 `mcp__dsh-chrome__browser_tabs`、`browser_navigate`、`browser_snapshot` 等工具。首次浏览器调用：

- 不应再询问 token、不出现需要点击的 Allow/选标签页；
- Chrome 中应出现名为**当前 DSH 会话标题**的标签组与独立后台标签；
- 后续 `browser_navigate` 等操作不应切换用户当前活动标签（Chrome 147 首次连接瞬间可能前台打开连接页，见限制）；
- 不应在对话、日志、`git status` 中出现 `pairing.json`。

## DSH 原生插件如何工作

`dsh-plugin/index.js` 是真正的 DSH Host 插件，而不是静态 MCP 配置：

1. 监听 `agent/pre-step` 等事件；仅在会话即将进入模型步骤时，为该 Agent 在 `agent.ctx` 作用域挂载一份从运行中 DSH 安装解析出的官方 `@deepseek-ai/dsh-mcp-client`。
2. 从 DSH `sessionTitle.get(agent.session)` 读取会话标题，作为 `DSH_CHROME_SESSION_NAME` 传给 `tools/mcp-entry.mjs`；Playwright MCP 的 `--session-name/--session-color` 将标签组命名并着色。
3. `mcp-entry.mjs` 从 `extension/pairing.json` 读取每机令牌，设置 `PLAYWRIGHT_MCP_EXTENSION_TOKEN`，随后**同进程**加载安装器固定版本的 Playwright MCP CLI（每个已连接会话只有 1 个 Node 进程；固定版本以当前运行时清单为准），模式为 `--extension --background`。
4. 每个会话拥有独立的 MCP 客户端与 Chrome 标签组，互不共享；工具名对所有会话保持 `mcp__dsh-chrome__browser_*`、`mcp__dsh-chrome__browser_tabs` 等一致形式。
5. 空闲回收默认开启：Agent 停止运行满 `idleDisposeMs`（安装默认 1 分钟，可用 `-IdleDisposeMinutes N` 调整，0 关闭）后释放对应 MCP 客户端；卸载插件或 Agent 销毁时也会立即释放。释放客户端会同时触发对应 Chrome 标签组的自动清理。

## 全局 DSH 规则自动维护

- 规则唯一真源：`rules/browser-preference.md`。内容明确规定：**需要操作浏览器或网页时优先使用 DSH Chrome Bridge 的 `mcp__dsh-chrome__browser_*` 工具后台操作**，复用用户真实 Chrome 登录态；不要默认用 `cua_run_code` 接管 Chrome 窗口；只有工具缺失、插件未启用/加载失败、连接失败或任务不适用时才降级到 `cua_run_code` 或其他浏览器工具；写操作仍须用户明确授权。
- 目标文件：`<DSH_HOME>\AGENTS.md`。`DSH_HOME` 依次取 `$env:DSH_HOME`、`$env:DSH_PROFILE_DIR` 的上两级、默认 `%USERPROFILE%\.dsh`；这是 DSH 启动时自动加载的全局用户规则。
- 维护脚本：`tools/apply-dsh-rule.ps1`。它通过 `<!-- BEGIN DSH Chrome Bridge managed rule -->` / `<!-- END DSH Chrome Bridge managed rule -->` 标记幂等替换受管块；若发现文件里有旧浏览器规则行（旧版“必须优先使用自带的浏览器操作插件/工具”），会替换为指向新受管块的对应条款；若文件中标记不完整则拒绝修改并报错。
- 自动化时机：
  - `tools/install.ps1`：新机器安装完成前自动应用规则。
  - `tools/sync.ps1`：每次 Git 同步（包括拉取远端对 `rules/browser-preference.md` 的更新）在整合提交后自动重新应用，使每台机器的全局规则跟随仓库更新。它还会校准本机已注册的 `DSH Chrome Bridge Sync` 计划任务：若触发器不是每日 08:00、20:00，就改为该周期；因此其他设备用旧脚本拉取到新版后，下一次同步运行即可自动采用新周期，无需重装。未注册或已被禁用的任务不会被自动创建、修改或启用。计划任务触发时若检测到本地文件在最近 45 秒内仍在被编辑，会跳过本轮自动提交/推送，避免把半成品提交上去；`-CommitNow` 可显式立即提交。
  - `tools/uninstall.ps1`：默认移除受管块并把之前替换的那一行还原为旧的通用规则（加 `-KeepRule` 可保留规则块）。
- 安全：每次实际修改前将原 `AGENTS.md` 备份到 `<root>\state\rule-backups\AGENTS-<时间>.md`（保留最近 10 份）；只改受管块与已知旧规则行，不触碰其他全局规则。脚本位于 PS 5.1 时需保留 UTF-8 BOM（`.ps1` 含中文替换文本）。
- **只作用于 DSH、避免污染 Codex 等其他 Agent**：`apply-dsh-rule.ps1` 写入时先用临时文件生成新内容，再替换 DSH 自己的目录项，**不会穿透硬链接就地写入**。若发现 `<DSH_HOME>\AGENTS.md` 与其他文件（例如 `~/.codex/AGENTS.md`）是同一硬链接，会先分离 DSH 的路径并保留其他链接文件的原有内容；不要手动把 `.dsh/AGENTS.md` 与 `.codex/AGENTS.md` 建立硬链接。执行 `-Check` 若发现目标仍有多个硬链接，会显示 `NOTE` 提醒（不修改文件）。
- 手动命令：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\apply-dsh-rule.ps1 -Check   # 只检查，不写
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\apply-dsh-rule.ps1           # 应用/刷新
powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\apply-dsh-rule.ps1 -Remove   # 移除受管规则块
```

## 后台浏览器的运行方式

- DSH → 原生插件 → 每会话官方 `dsh-mcp-client` → 安装器固定版本的官方 Playwright MCP → Playwright Extension 的 CDP 协议 → 用户真实 Chrome（依赖与协议细节以仓库当前运行时/上游文档为准）。
- 扩展只控制属于当前会话标签组的标签页；自动连接默认使用新空白后台标签组，不读取/接管已有的邮箱、后台等标签页。用户主动把标签页拖入该组，才由对应会话控制。
- 会话空闲超时、会话销毁、插件卸载或扩展服务工作线程重启时，会自动清理对应标签组，不保留灰色孤儿组：先将组内标签页移出标签组（让 Chrome 删除组而不保存为已保存分组），再关闭由桥接自动创建的标签页；用户手动拖入的标签页会保留为普通标签页。若想保留某个自动页面，可在弹窗点击「不控制此网页」将其移出控制范围。管理页的「断开连接」会保留所有标签页，但仍会删除标签组。
- 网站登录态、Cookie 和登录页面直接来自 Chrome 默认 profile；不复制、不导出密码。

## 工具栏快捷弹窗

点击 Chrome 工具栏上的 DSH Chrome 桥接器图标会打开中文快捷弹窗：

- **当前网页**：显示当前标签页标题及是否受 DSH 控制；受控时显示所属 DSH 标签组对应的会话。
- **不控制此网页**：仅对当前受控标签页生效。立即解除该标签页与客户端的绑定、断开调试器并移出 DSH 标签组；不影响其他标签页与会话，之后会话断开时也不会自动关闭此标签页。若所属 DSH 标签组仍然存在，可将该标签页重新拖入以恢复控制。
- **强制刷新网页**：对当前普通网页或本地文件执行忽略缓存的重新加载（`bypassCache`）；`chrome://` 等浏览器内部页面不可用。
- **快捷设置**：可开启或关闭「同步更新后自动重载扩展」（默认开启）。关闭后，检测到新构建时只显示「更新」徽标并保留暂存状态；重新开启且当前没有客户端连接时应用更新。
- **打开管理页面**：进入管理页查看客户端连接、配对状态与令牌设置。

## 自动更新与双向同步（GitHub + Gitee）

- Git 仓库 `main` 分支同时是源码与可加载构建的发布载体：`extension-src/` 为 fork 源码，`extension/` 为已构建解压扩展，`dsh-plugin/` 为原生插件，`tools/` 为安装/同步/诊断。
- 远端约定：`github` → `https://github.com/AEcru/dsh-chrome-bridge.git`，`gitee` → `https://gitee.com/aecru/dsh-chrome-bridge.git`；本地 `main` 双向同步。
- 计划任务 `DSH Chrome Bridge Sync` 每天 08:00、20:00（本机时间）各运行一次 `tools/sync.ps1`；其余时间不自动同步，可随时手动运行 `tools/sync.ps1`（或 `npm run sync`）：
  1. 若工作区有本地改动，先重建 `extension/` 并自动提交（提交信息含机器名与时间）。
  2. 分别 fetch `github` 与 `gitee`；可达远端的最新 `main` 先 fast-forward / rebase 到本地。
  3. 若源代码变化，确定性重建 `extension/`（`build-info.json` 的 `buildId` 由源码、manifest、package 与图标哈希派生）。
  4. 将本地领先的提交 fast-forward push 到可达远端；**绝不 force push**。
  5. 结果写入 `state/sync-status.json` 与 `state/sync.log`；冲突/非快进/网络错误会保留现场并报告非零退出码，不覆盖本地改动。
- 仅改 `extension-src` 或图标而不手动构建也可以：同步脚本会在提交前重建并纳入提交。目标机拉取后得到已构建的 `extension/`。
- **扩展自更新**：`extension/background.ts` 每分钟（`chrome.alarms`）比对运行中 `buildId` 与磁盘 `build-info.json`；不同则暂存更新并显示 `更新` 徽标；当**没有已连接客户端且快捷设置中开启了自动重载**时 `chrome.runtime.reload()`。若浏览器正被 DSH 会话连接，更新会等待断开（禁用/重载插件、关闭 DSH 或 Chrome 重启）后应用；重载连接页会自动刷新到新 build。`state/sync-status.json` 记录 Git 状态。
- 新机器/本机都可以修改并推送；拉取只读不需要凭据（公开仓库），推送需本机有 GitHub/Gitee push 凭据。两台机器同时改同一行可能触发冲突，此时同步停止并保留冲突提示，由 DSH 人工/代理解决后再提交。
- 计划任务定义集中在 `tools/sync-task.ps1`（每日 `08:00`、`20:00`）；`tools/status.ps1` 显示实际触发器与状态（`符合预期` / `已偏离` / `已禁用` / `未注册`）。把该定义的改动推送到仓库后，其他已安装设备在下一次同步运行时会自动校准本机触发器。
- 想先检查而不推送：`powershell -File tools\sync.ps1 -NoPush`。

## 工具与命令

| 命令 | 用途 |
|---|---|
| `powershell -File tools\install.ps1` | 首次安装/重建环境，生成 `pairing.json`、原生 `dsh-bundle`、计划任务 |
| `powershell -File tools\install.ps1 -NoSyncTask -SkipBuild` | 只补齐令牌/bundle/状态，不改计划任务与构建 |
| `powershell -File tools\status.ps1` / `-Json` | 只读诊断：配对、运行时、bundle、Git、同步状态；不打印 token |
| `powershell -File tools\sync.ps1`（可加 `-CommitNow` / `-NoPush`） | 立即执行一次双向同步（并把本机已注册的计划任务校准为每日 08:00、20:00）；默认对刚编辑的文件等待 45 秒静默期，`-CommitNow` 立即提交 |
| `powershell -File tools\apply-dsh-rule.ps1`（可加 `-Check`/`-Remove`） | 检查、应用或移除全局 DSH 浏览器优先规则；备份在 `state\rule-backups` |
| `powershell -File tools\uninstall.ps1` | 回滚：移除计划任务并移除受管全局规则（`-KeepRule` 保留规则）；可加 `-RemoveBundle -RemoveRuntime` |
| `npm run build`（在 `repo`） | 仅重建 `extension/` 并更新 `build-info.json` |
| `npm run typecheck` | 扩展 TypeScript 检查 |
| `npm ci --prefix extension-src --ignore-scripts` | 安装构建依赖（仅开发/本地改源码时需要） |

## 异常处理与向用户确认（ask_user_question）

目标机上的 DSH Agent 是安装与维护的执行者。遇到下表任一情况，**先调用 DSH 内置的 `ask_user_question` 向操作者确认**（一次只问一个具体问题；用业务语言说明选项、影响与推荐项），得到明确答复后才继续；不得猜测路径/凭据、不得静默绕过安全检查、不得 force push 或把令牌写入文件/对话。

| 情况 | 如何判断 | 向用户确认什么 / 推荐选项 |
|---|---|---|
| 系统或依赖不满足 | 非 Windows；Node 低于仓库要求、npm 或 Git 缺失；DSH 版本/接口不满足当前适配 | 说明缺少项；推荐由用户安装/升级 Node、Git 或匹配的 DSH，或取消安装；不要自动安装系统软件 |
| Chrome 已有商店版 Playwright Extension | `chrome://extensions` 中出现官方 Playwright Extension（当前商店版本） | 告知两者使用同一扩展 ID，必须替换；推荐“允许移除/禁用商店版并加载 DSH Chrome Bridge”，或“取消”；只处理该扩展，绝不动其他扩展或浏览器资料 |
| Chrome 配置目录不是 `Default` | `chrome://version` 的 Profile Path 最后一级不是 `Default` | 请用户确认该目录名，再用 `-ChromeProfileDirectory "<目录名>"` 重跑安装；不要猜测 |
| 需要人工完成登录/验证码/授权，或要改动安全设置 | 网站要求登录/验证码；Chrome 需开启开发者模式或需要系统权限 | 请用户亲自操作或明确授权；不要询问或记录密码、验证码 |
| `install.ps1` 失败 | 退出码非 0；`state/install-error.json` 有 `message`/`hint` | 先读错误文件并修复可修复项（如切换 GitHub↔Gitee 网络重试一次）；仍失败则汇报错误并询问是否补装依赖、改路径或停止 |
| Git 拉取失败 | 两个远端都不可达 | 询问用户检查网络/代理后重试，或先用已有本地副本；不要跳到未知镜像或下载非仓库文件 |
| Git 推送失败/缺少推送凭据 | `state/sync-status.json` 的 `ok=false`、`error` 含认证/权限 | 告知用户可只读使用/无凭据无法发布修改；推荐在该机配置 GitHub/Gitee 凭据，或暂不启用推送；不要把令牌写进仓库或 URL |
| 同步冲突或非快进拒绝 | `sync.ps1` 报冲突/`Refusing non-fast-forward`；`sync-status.json` 记录错误 | 停止自动推送并请用户/负责人决定手动合并方案；绝不使用 `force`/重写历史 |
| `AGENTS.md` 受管标记不完整 | `apply-dsh-rule.ps1` 报 “only one ... marker” 或标记顺序错误 | 不修改文件；向用户确认是否先备份再手工合并；推荐由用户审阅差异后修复标记 |
| 全局规则文件与其他 Agent 是硬链接 | `fsutil hardlink list "<DSH_HOME>\AGENTS.md"` 列出多个路径（例如 `.codex\AGENTS.md`）；改一个文件会影响另一个 | 不要直接编辑共享文件；使用当前仓库的 `apply-dsh-rule.ps1`（写入时会自动分离 DSH 路径并保持其他文件不变）。如果 Codex/其他 Agent 已被旧方式写脏，先询问用户，确认后再分别恢复它们的规则，不要默默改动 |
| DSH 原生插件加载失败或 `mcp__dsh-chrome__*` 未出现 | `state/native-plugin.log` 有 `attach failed`；DSH 插件返回未生效；DSH 升级到不兼容版本 | 提示用户重启/重载 DSH 或确认 DSH 版本；仍失败则询问是否回滚到官方 Playwright Extension 或停用；不要静默长期改用 `cua_run_code` 操作浏览器 |
| 需要写操作或其他不可逆动作 | 提交表单、发消息、支付、删除、发布等 | 按全局规则先得到用户明确授权并确认目标；浏览器工具可用性不改变写操作审批要求 |

只读诊断顺序：`tools/status.ps1`（含 `dshRule.status`：`current/outdated/missing/invalid-markers/no-global-agents`、`lastSync`）→ `state/install-error.json` → `state/native-plugin.log` → `state/mcp-entry.log`（不含令牌）→ `state/sync-status.json` / `state/sync.log`。任何日志与报错都不得回显 `extension/pairing.json` 内容。

## 回滚

1. DSH 插件管理：`plugin_manager` 移除 `@local/dsh-chrome-bridge` bundle（立即释放所有原生会话 MCP 客户端）。
2. Chrome：`chrome://extensions` 移除/禁用「DSH Chrome Bridge」；若回到官方方案，重新从 Chrome Web Store 安装官方 Playwright Extension。
3. 运行 `tools\uninstall.ps1 -RemoveBundle -RemoveRuntime` 可清理计划任务、移除全局受管规则、生成的 bundle 与运行时；`repo`、源代码及 `extension/pairing.json` 不会被删除。要彻底清理可手动删除 `%USERPROFILE%\dsh-chrome-bridge`。

## 安全模型

- **权限**：扩展继承官方 Playwright Extension 的高权限：`debugger`、`tabGroups`、`tabs`、`storage`、`activeTab`、`<all_urls>`，另加 `alarms` 用于自更新检测。它可调试被授权标签页中的内容，请只信任本仓库代码并自行审计。
- **自动配对条件**：仅本机回环 WebSocket relay + 每机 `pairing.json` 随机令牌（`PLAYWRIGHT_MCP_EXTENSION_TOKEN`）匹配才自动连接，不需要 Allow；无令牌/令牌错误仍不会自动接管。
- **Tag 所有权**：客户端只拥有自己新创建的标签组、打开的新标签或被拖入其组的标签；其他已有标签不属于它，除非用户手动添加。
- **令牌**：`extension/pairing.json` 在 `.gitignore`；README、日志、`install.json`、Git 提交均不含令牌。怀疑泄露时删除该文件并重新运行 `install.ps1`，然后重载扩展即可换新令牌；不要把文件内容发到聊天。
- **共享登录态**：Agent 在你真实 Chrome 中操作会使用当前登录会话；写操作（提交表单、发送消息、支付等）仍应遵循你在 DSH 中的授权。不要将网银、邮箱主账号或生产后台等敏感标签页拖入自动化标签组。

## 仓库结构

```text
extension-src/         Playwright Extension 的薄 fork 源码（TypeScript/React/Vite；上游基线版本见 THIRD_PARTY_NOTICES 与 CHANGELOG）
extension/             已构建解压扩展（Chrome 加载此目录；pairing.json 不提交）
dsh-plugin/            原生 DSH Host 插件 @local/dsh-chrome-bridge
tools/
  build-extension.mjs  确定性构建 + buildId + 生成 extension/
  install.ps1          便携安装器
  apply-dsh-rule.ps1   幂等维护 DSH 全局 AGENTS.md 受管规则
  mcp-entry.mjs        读取每机令牌并内联启动官方 Playwright MCP
  sync.ps1             GitHub/Gitee 双向同步
  status.ps1           只读状态诊断
  uninstall.ps1        回滚清理
artwork/               图标母版（生成的肥鱼+浏览器）
rules/                 全局规则真源（browser-preference.md）
licenses/playwright/   上游 LICENSE、NOTICE
```

## 致谢与许可

DSH Chrome Bridge 基于 Microsoft Playwright Extension（Apache-2.0；上游基线版本与版权见 `THIRD_PARTY_NOTICES.md` 与源文件头）修改，保留原文件版权头；主要改动：每机配对令牌、自动连接适配、`alarms` 自更新/自 reload、管理页 DSH 信息与中文/英文图标标题、品牌图标。自动化引擎使用安装器固定版本的官方 `@playwright/mcp` 与 `playwright-core`（Apache-2.0），本项目不复制、不修改其源码。原版与衍生作品均受 Apache-2.0 约束；详见 `LICENSE`、`THIRD_PARTY_NOTICES.md`、`CHANGELOG.md`。
