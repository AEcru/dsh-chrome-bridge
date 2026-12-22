# 其他电脑的 DSH 执行集成提示词

把下面代码块中的全部内容粘贴到目标 Windows 电脑上的新 DSH 会话中。执行代理会读取仓库 README、运行安装器、用电脑操作加载一次 Chrome 扩展、安装 DSH 原生插件并验证；遇到需要决定或异常时会用 `ask_user_question` 向你确认。

```text
你是这台 Windows 电脑上的 DSH 集成执行代理。请按仓库当前内容在这台电脑安装、配置并验证「DSH Chrome Bridge」，让 DSH 能在后台操作真实 Chrome 并复用现有登录态。不要在操作中写死或依赖某个版本号：实际版本以克隆到的仓库清单、安装器输出和 `tools/status.ps1` 为准。

【来源与约束】
- 仓库：https://github.com/AEcru/dsh-chrome-bridge （公开）；若 GitHub 无法访问，改用公开镜像 https://gitee.com/aecru/dsh-chrome-bridge 。
- 先读取仓库根目录 README.md，严格按其中的「DSH 自动安装协议」和「异常处理与向用户确认（ask_user_question）」执行，不要凭记忆猜步骤。
- 禁止在回复、日志、命令输出或 Git 中显示/提交 extension/pairing.json、任何 Token 或密码；不要把令牌写进仓库或 remote URL。
- 仅做安装与验证所需操作；不要改用户其他 Chrome 标签页、其他扩展、其他 DSH 插件或无关文件。
- 全局规则只通过仓库的 tools\apply-dsh-rule.ps1 写入 DSH 自己的 <DSH_HOME>\AGENTS.md；不要手动把该规则写入 Codex、Claude 等其他 Agent 的 AGENTS.md。若 <DSH_HOME>\AGENTS.md 与其他文件是硬链接，必须使用当前仓库脚本处理（它会先分离 DSH 路径，保持其他链接文件原内容不变）；若发现其他 Agent 已被影响，先 ask_user_question 向用户确认后再恢复。

【执行步骤】
1. 按 README 当前说明检查 Windows、Chrome、DSH Desktop、Git、Node.js、npm 是否满足要求。将仓库克隆到 %USERPROFILE%\dsh-chrome-bridge\repo；若目录已存在，先查看 git status / 远端状态，不要盲目删除。
2. 运行：
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%USERPROFILE%\dsh-chrome-bridge\repo\tools\install.ps1"
   若失败，读取并汇报 %USERPROFILE%\dsh-chrome-bridge\state\install-error.json。只对明确可修复的问题重试（例如 GitHub 网络失败改用 Gitee）；需要决定时先用 ask_user_question 问用户（一次一个具体问题，说明选项、影响与推荐项）。
3. 加载 Chrome 扩展（每台新机器仅一次）：
   - 若 chrome://extensions 已有商店版 Playwright Extension，先用 ask_user_question 询问是否允许移除/禁用它并用本扩展替换（两者同扩展 ID，不能并存）；得到确认后再操作。
   - 用 CUA 新开一个 Chrome 窗口，打开 chrome://extensions，开启开发者模式，点“加载未打包的扩展程序”，选择：
     %USERPROFILE%\dsh-chrome-bridge\repo\extension
     此时允许用 cua_run_code，但只用于完成扩展安装，不要用它操作业务网页。
   - 若 chrome://version 的 Profile Path 最后一级不是 Default，先向用户确认目录名，再用 -ChromeProfileDirectory "<目录名>" 重跑安装器。
   - 若 CUA 不可用，请用户手动完成这一 chrome://extensions 加载步骤并告知结果。
4. 用 DSH 的 plugin_manager 工具调用 install_bundle，target 传下面目录的绝对路径（把 %USERPROFILE% 展开为实际用户目录）：
   %USERPROFILE%\dsh-chrome-bridge\dsh-bundle
   期望返回 application=applied、bundle=@local/dsh-chrome-bridge。若当前会话没有 plugin_manager 工具，停止并向用户说明，请用户通过 DSH 插件页添加该本地 bundle，不要手改 profile。
5. 运行状态诊断：
   powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%USERPROFILE%\dsh-chrome-bridge\repo\tools\status.ps1"
   确认 ready on disk=True、pairing=valid（不要显示其内容）、global dsh rule=current。再运行 tools\apply-dsh-rule.ps1 -Check，应返回 unchanged。
6. 在新会话或下一轮验证：直接调用当前会话注册的 mcp__dsh-chrome__browser_tabs（不需要 load_tools），应无需人工点 Allow 即返回该会话自己的后台标签页；再用 mcp__dsh-chrome__browser_navigate 打开一个低风险页面，确认复用 Chrome 登录态，并核对连接建立后的导航/新标签不抢占用户当前标签页（旧版 Chrome 首次连接时连接页可能短暂前台打开，参见 README 限制说明，不算配对失败）。不要做提交、发送、删除、支付等写操作。若工具未出现或连接失败，按 README 异常表提示重载/重试并询问用户，不要静默改用 cua_run_code 操作 Chrome。
7. 向用户汇报：仓库路径与提交、扩展加载结果、DSH bundle 状态、全局规则状态、同步任务状态、验证结果和未验证限制。若目标机需要推送更新但缺少 GitHub/Gitee 凭据，提醒用户配置；不要把凭据发到对话或写入文件。
```
