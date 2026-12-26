#requires -Version 5.1
<#
.SYNOPSIS
    Prepare the per-user runtime for DSH Chrome Bridge.

.DESCRIPTION
    This script does everything that does not require the Chrome UI or the DSH
    plugin-manager tool. It never touches the user's Chrome profile itself.

    Steps:
      1. Verify Windows, Node.js >= 20, npm, Git.
      2. Install build dependencies (if missing) and build the unpacked extension.
      3. Install the pinned Playwright MCP runtime under <root>\runtime.
      4. Generate a random per-machine pairing token into extension\pairing.json
         (git-ignored, never printed, never written into DSH config).
      5. Generate the DSH config-only bundle under <root>\dsh-bundle.
      6. Write <root>\state\install.json for DSH/status scripts.
      7. Register a per-user scheduled task for Git sync (unless -NoSyncTask).

    Chrome "Load unpacked" and DSH plugin_manager install_bundle are intentionally
    left to the DSH agent or user; see README.md "DSH 自动安装协议".
#>
[CmdletBinding()]
param(
    [string]$RepoRoot = '',
    [switch]$SkipBuild,
    [switch]$NoSyncTask,
    [switch]$Quiet,
    [ValidateRange(0, 1440)]
    [int]$IdleDisposeMinutes = 0,
    [string]$ChromeProfileDirectory = 'Default'
)

$ErrorActionPreference = 'Stop'
if (-not $RepoRoot) { $RepoRoot = Split-Path -Parent $PSScriptRoot }
$script:logs = New-Object System.Collections.Generic.List[string]

function Say {
    param([string]$Message)
    $script:logs.Add($Message)
    if (-not $Quiet) { Write-Host $Message }
}

function Write-Utf8NoBom {
    param([string]$Path, [string]$Text)
    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    [IO.File]::WriteAllText($Path, $Text, (New-Object Text.UTF8Encoding($false)))
}

function Invoke-Native {
    param([string]$FilePath, [string[]]$Arguments, [string]$Activity)
    $lines = @(& $FilePath @Arguments 2>&1)
    $code = $LASTEXITCODE
    foreach ($line in $lines) {
        $text = "$line"
        if ($text.Trim()) { Say ("  " + $text) }
    }
    if ($code -ne 0) { throw "$Activity 失败（退出码 $code）" }
}

function New-PairingToken {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_'))
}

try {
    . (Join-Path $PSScriptRoot 'sync-task.ps1')
    if ($env:OS -ne 'Windows_NT') { throw 'DSH Chrome 桥接器安装程序仅支持 Windows。' }
    $RepoRoot = (Resolve-Path -LiteralPath $RepoRoot).Path
    $root = Split-Path -Parent $RepoRoot
    $stateDir = Join-Path $root 'state'
    $runtimeDir = Join-Path $root 'runtime'
    $bundleDir = Join-Path $root 'dsh-bundle'
    $srcDir = Join-Path $RepoRoot 'extension-src'
    $extDir = Join-Path $RepoRoot 'extension'
    $pairFile = Join-Path $extDir 'pairing.json'
    $stateFile = Join-Path $stateDir 'install.json'
    $manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $srcDir 'manifest.json') | ConvertFrom-Json
    $ChromeProfileDirectory = $ChromeProfileDirectory.Trim()
    if (-not $ChromeProfileDirectory -or $ChromeProfileDirectory -in @('.', '..') -or $ChromeProfileDirectory -match '[\\/\r\n]') {
        throw '无效的 -ChromeProfileDirectory。请填写 chrome://version 中显示的路径最后一段（例如 Default 或 Profile 1），不要包含斜杠。'
    }

    Say "DSH Chrome 桥接器安装程序（扩展版本 $($manifest.version)）"
    Say "仓库=$RepoRoot"
    Say "安装根目录=$root"

    New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

    # --- Toolchain checks -------------------------------------------------
    $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $nodeCmd) { throw '需要 Node.js >= 20，但在 PATH 中未找到 node.exe。' }
    $nodePath = $nodeCmd.Source
    $nodeVerRaw = (& $nodePath -p "process.versions.node" 2>$null | Select-Object -First 1)
    $nodeVer = [version]$nodeVerRaw
    if ($nodeVer -lt [version]'20.0.0') { throw "需要 Node.js >= 20；在 $nodePath 找到的版本为 $nodeVerRaw" }
    Say "Node 路径=$nodePath（$nodeVerRaw）"

    $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $npmCmd) { throw '在 PATH 中未找到 npm.cmd。' }
    $npmPath = $npmCmd.Source
    Say "npm 路径=$npmPath"

    $gitCmd = Get-Command git.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    $gitPath = if ($gitCmd) { $gitCmd.Source } else { $null }
    if ($gitPath) { Say "Git 路径=$gitPath" } else { Say '警告：未找到 git.exe；安装 Git 前自动更新将无法工作。' }

    # --- Build toolchain + extension -------------------------------------
    if (-not (Test-Path -LiteralPath (Join-Path $srcDir 'node_modules\vite\package.json'))) {
        Say '正在安装扩展构建依赖（npm ci）…'
        Invoke-Native -FilePath $npmPath -Arguments @('ci', '--prefix', $srcDir, '--ignore-scripts', '--no-audit', '--no-fund') -Activity 'npm ci（extension-src）'
    }
    if (-not $SkipBuild) {
        Say '正在构建未打包扩展…'
        Invoke-Native -FilePath $nodePath -Arguments @((Join-Path $RepoRoot 'tools\build-extension.mjs')) -Activity '扩展构建'
    }
    $infoPath = Join-Path $extDir 'build-info.json'
    if (-not (Test-Path -LiteralPath $infoPath)) { throw "缺少 $infoPath；请先构建扩展，或不要传入 -SkipBuild。" }
    $buildInfo = Get-Content -Raw -Encoding UTF8 -LiteralPath $infoPath | ConvertFrom-Json
    Say "扩展=$extDir 构建=$($buildInfo.buildId)"

    # --- Pinned runtime ---------------------------------------------------
    $runtimeCli = Join-Path $runtimeDir 'node_modules\@playwright\mcp\cli.js'
    $runtimePkg = Join-Path $runtimeDir 'package.json'
    if (-not (Test-Path -LiteralPath $runtimePkg)) {
        $runtimeManifest = [ordered]@{
            name = 'dsh-chrome-bridge-runtime'
            version = $buildInfo.version
            private = $true
            description = 'DSH Chrome 桥接器固定版本的 MCP stdio 运行时（上游 @playwright/mcp）。'
            dependencies = [ordered]@{ '@playwright/mcp' = '0.0.88' }
        }
        Write-Utf8NoBom $runtimePkg (($runtimeManifest | ConvertTo-Json -Depth 5) + "`n")
    }
    if (-not (Test-Path -LiteralPath $runtimeCli)) {
        Say '正在安装固定版本的 @playwright/mcp@0.0.88 运行时…'
        Invoke-Native -FilePath $npmPath -Arguments @('install', '--prefix', $runtimeDir, '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', '@playwright/mcp@0.0.88') -Activity 'npm install（运行时）'
    }
    if (-not (Test-Path -LiteralPath $runtimeCli)) { throw "缺少 Playwright MCP 运行时：$runtimeCli" }
    Say "运行时=$runtimeCli"

    # --- Per-machine pairing token ---------------------------------------
    $needToken = $true
    if (Test-Path -LiteralPath $pairFile) {
        try {
            $existing = Get-Content -Raw -Encoding UTF8 -LiteralPath $pairFile | ConvertFrom-Json
            if ($existing.token -match '^[A-Za-z0-9_-]{32,}$') { $needToken = $false }
        } catch { $needToken = $true }
    }
    if ($needToken) {
        $pairing = [ordered]@{
            schemaVersion = 1
            token = (New-PairingToken)
            createdAt = (Get-Date).ToString('o')
        }
        Write-Utf8NoBom $pairFile (($pairing | ConvertTo-Json) + "`n")
        Say '已生成本机专用的随机配对令牌（仅保存在 extension\pairing.json）。'
    } else {
        Say '正在复用现有的本机配对令牌。'
    }

    # --- Native DSH plugin bundle ----------------------------------------
    $bundleSrc = Join-Path $RepoRoot 'dsh-plugin'
    if (-not (Test-Path -LiteralPath (Join-Path $bundleSrc 'index.js'))) {
        throw "缺少原生插件源文件：$bundleSrc"
    }
    if (Test-Path -LiteralPath $bundleDir) { Remove-Item -LiteralPath $bundleDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $bundleDir | Out-Null
    Copy-Item -Path (Join-Path $bundleSrc '*') -Destination $bundleDir -Recurse -Force
    $bundlePkgPath = Join-Path $bundleDir 'package.json'
    $bundlePkg = Get-Content -Raw -Encoding UTF8 -LiteralPath $bundlePkgPath | ConvertFrom-Json
    $bundlePkg.version = [string]$buildInfo.version
    Write-Utf8NoBom $bundlePkgPath (($bundlePkg | ConvertTo-Json -Depth 8) + "`n")
    Say "插件包=$bundleDir（原生逐会话插件）"

    # --- Global DSH rule (managed block in <DSH_HOME>/AGENTS.md) -----------
    $ruleScript = Join-Path $RepoRoot 'tools\apply-dsh-rule.ps1'
    if (-not (Test-Path -LiteralPath $ruleScript)) { throw "缺少规则安装脚本：$ruleScript" }
    Say '正在应用全局 DSH 浏览器自动化规则…'
    Invoke-Native -FilePath 'powershell.exe' -Arguments @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $ruleScript) -Activity '全局 DSH 规则更新'

    # --- Sync scheduled task ---------------------------------------------
    $taskName = 'DSH Chrome Bridge Sync'
    $taskRegistered = $false
    if (-not $NoSyncTask) {
        $syncScript = Join-Path $RepoRoot 'tools\sync.ps1'
        if ($gitPath -and (Test-Path -LiteralPath $syncScript)) {
            try {
                $taskState = Register-DshSyncTask -TaskName $taskName -SyncScript $syncScript
                $taskRegistered = $true
                Say ("已注册同步任务：{0}（每日 {1}）" -f $taskName, (@($taskState.expectedTimes) -join '、'))
            } catch {
                Say ("警告：无法注册计划任务：" + $_.Exception.Message)
            }
        } else {
            Say '警告：缺少 Git 或同步脚本；未注册自动同步任务。'
        }
    } else {
        Say '已跳过计划同步任务注册（-NoSyncTask）。'
    }

    # Make sure unconfigured git identity does not block auto-commits.
    if ($gitPath -and (Test-Path -LiteralPath (Join-Path $RepoRoot '.git'))) {
        $name = (& git -C $RepoRoot config user.name 2>$null | Select-Object -First 1)
        $email = (& git -C $RepoRoot config user.email 2>$null | Select-Object -First 1)
        if (-not $name -or -not $email) {
            $candidateName = $env:USERNAME
            $candidateEmail = "$env:USERNAME@$env:COMPUTERNAME"
            if (-not $name) { & git -C $RepoRoot config user.name $candidateName | Out-Null }
            if (-not $email) { & git -C $RepoRoot config user.email $candidateEmail | Out-Null }
            Say "已将仓库本地 Git 身份设置为 $candidateName <$candidateEmail>（如需推送，可先按需修改）。"
        }
    }

    # --- Installation manifest -------------------------------------------
    $install = [ordered]@{
        schemaVersion = 1
        name = 'dsh-chrome-bridge'
        installedAt = (Get-Date).ToString('o')
        root = $root
        repo = $RepoRoot
        extensionPath = $extDir
        pairingFile = $pairFile
        bundlePath = $bundleDir
        bundleName = '@local/dsh-chrome-bridge'
        serverName = 'dsh-chrome'
        nodePath = $nodePath
        npmPath = $npmPath
        gitPath = $gitPath
        runtimeCli = $runtimeCli
        version = [string]$buildInfo.version
        buildId = [string]$buildInfo.buildId
        syncTaskName = $taskName
        syncTaskRegistered = $taskRegistered
        syncScheduleTimes = @(Get-DshSyncScheduleTimes)
        syncScript = (Join-Path $RepoRoot 'tools\sync.ps1')
        statusScript = (Join-Path $RepoRoot 'tools\status.ps1')
        ruleScript = $ruleScript
        idleDisposeMs = ([int]$IdleDisposeMinutes * 60000)
        chromeProfileDirectory = $ChromeProfileDirectory
    }
    Write-Utf8NoBom $stateFile (($install | ConvertTo-Json -Depth 6) + "`n")
    Remove-Item -LiteralPath (Join-Path $stateDir 'install-error.json') -ErrorAction SilentlyContinue

    Say ''
    Say '后续步骤（Chrome 界面与 DSH 工具不会由此脚本自动操作）：'
    Say "1. Chrome：打开 chrome://extensions -> 开启「开发者模式」 -> 点击「加载未打包的扩展程序」 -> 选择 $extDir"
    Say "   若已安装商店版 Playwright 扩展，请先移除或禁用它（两者使用同一扩展 ID）。"
    Say '2. DSH：调用 plugin_manager 的 install_bundle 动作，目标为：'
    Say "   $bundleDir"
    Say '3. 新开一个 DSH 会话（或在现有会话的下一轮继续）；工具会自动以 mcp__dsh-chrome__browser_* 的形式出现。'
    Say "4. 验证：powershell -File `"$(Join-Path $RepoRoot 'tools\status.ps1')`""
    Say ''
    Say 'INSTALL_OK'
    exit 0
} catch {
    $message = $_.Exception.Message
    Write-Host ("[install] 错误：" + $message) -ForegroundColor Red
    try {
        if (-not $stateDir) {
            $resolvedRepo = (Resolve-Path -LiteralPath $RepoRoot).Path
            $stateDir = Join-Path (Split-Path -Parent $resolvedRepo) 'state'
        }
        $err = [ordered]@{
            timestamp = (Get-Date).ToString('o')
            message = $message
            hint = '请修复上述问题；重试前如需决策，请使用 ask_user_question 询问用户。详情见 README「异常处理与向用户确认」一节。'
        }
        Write-Utf8NoBom (Join-Path $stateDir 'install-error.json') (($err | ConvertTo-Json -Depth 4) + "`n")
    } catch { }
    exit 1
}
