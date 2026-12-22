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
    if ($code -ne 0) { throw "$Activity failed (exit $code)" }
}

function New-PairingToken {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return ([Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_'))
}

try {
    if ($env:OS -ne 'Windows_NT') { throw 'DSH Chrome Bridge installer supports Windows only.' }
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
        throw 'Invalid -ChromeProfileDirectory. Use the last path component shown at chrome://version (for example Default or Profile 1), without slashes.'
    }

    Say "DSH Chrome Bridge installer (extension $($manifest.version))"
    Say "repo=$RepoRoot"
    Say "root=$root"

    New-Item -ItemType Directory -Force -Path $stateDir | Out-Null

    # --- Toolchain checks -------------------------------------------------
    $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $nodeCmd) { throw 'Node.js >= 20 is required but node.exe was not found on PATH.' }
    $nodePath = $nodeCmd.Source
    $nodeVerRaw = (& $nodePath -p "process.versions.node" 2>$null | Select-Object -First 1)
    $nodeVer = [version]$nodeVerRaw
    if ($nodeVer -lt [version]'20.0.0') { throw "Node.js >= 20 is required; found $nodeVerRaw at $nodePath" }
    Say "node=$nodePath ($nodeVerRaw)"

    $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $npmCmd) { throw 'npm.cmd was not found on PATH.' }
    $npmPath = $npmCmd.Source
    Say "npm=$npmPath"

    $gitCmd = Get-Command git.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    $gitPath = if ($gitCmd) { $gitCmd.Source } else { $null }
    if ($gitPath) { Say "git=$gitPath" } else { Say 'WARN: git.exe not found; automatic updates will not work until Git is installed.' }

    # --- Build toolchain + extension -------------------------------------
    if (-not (Test-Path -LiteralPath (Join-Path $srcDir 'node_modules\vite\package.json'))) {
        Say 'Installing extension build dependencies (npm ci)...'
        Invoke-Native -FilePath $npmPath -Arguments @('ci', '--prefix', $srcDir, '--ignore-scripts', '--no-audit', '--no-fund') -Activity 'npm ci (extension-src)'
    }
    if (-not $SkipBuild) {
        Say 'Building unpacked extension...'
        Invoke-Native -FilePath $nodePath -Arguments @((Join-Path $RepoRoot 'tools\build-extension.mjs')) -Activity 'extension build'
    }
    $infoPath = Join-Path $extDir 'build-info.json'
    if (-not (Test-Path -LiteralPath $infoPath)) { throw "Missing $infoPath; build the extension first or run without -SkipBuild." }
    $buildInfo = Get-Content -Raw -Encoding UTF8 -LiteralPath $infoPath | ConvertFrom-Json
    Say "extension=$extDir build=$($buildInfo.buildId)"

    # --- Pinned runtime ---------------------------------------------------
    $runtimeCli = Join-Path $runtimeDir 'node_modules\@playwright\mcp\cli.js'
    $runtimePkg = Join-Path $runtimeDir 'package.json'
    if (-not (Test-Path -LiteralPath $runtimePkg)) {
        $runtimeManifest = [ordered]@{
            name = 'dsh-chrome-bridge-runtime'
            version = $buildInfo.version
            private = $true
            description = 'Pinned MCP stdio runtime for DSH Chrome Bridge (upstream @playwright/mcp).'
            dependencies = [ordered]@{ '@playwright/mcp' = '0.0.88' }
        }
        Write-Utf8NoBom $runtimePkg (($runtimeManifest | ConvertTo-Json -Depth 5) + "`n")
    }
    if (-not (Test-Path -LiteralPath $runtimeCli)) {
        Say 'Installing pinned @playwright/mcp@0.0.88 runtime...'
        Invoke-Native -FilePath $npmPath -Arguments @('install', '--prefix', $runtimeDir, '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', '@playwright/mcp@0.0.88') -Activity 'npm install (runtime)'
    }
    if (-not (Test-Path -LiteralPath $runtimeCli)) { throw "Playwright MCP runtime is missing at $runtimeCli" }
    Say "runtime=$runtimeCli"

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
        Say 'Generated new per-machine pairing token (stored only in extension\pairing.json).'
    } else {
        Say 'Reusing existing per-machine pairing token.'
    }

    # --- Native DSH plugin bundle ----------------------------------------
    $bundleSrc = Join-Path $RepoRoot 'dsh-plugin'
    if (-not (Test-Path -LiteralPath (Join-Path $bundleSrc 'index.js'))) {
        throw "Missing native plugin source at $bundleSrc"
    }
    if (Test-Path -LiteralPath $bundleDir) { Remove-Item -LiteralPath $bundleDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $bundleDir | Out-Null
    Copy-Item -Path (Join-Path $bundleSrc '*') -Destination $bundleDir -Recurse -Force
    $bundlePkgPath = Join-Path $bundleDir 'package.json'
    $bundlePkg = Get-Content -Raw -Encoding UTF8 -LiteralPath $bundlePkgPath | ConvertFrom-Json
    $bundlePkg.version = [string]$buildInfo.version
    Write-Utf8NoBom $bundlePkgPath (($bundlePkg | ConvertTo-Json -Depth 8) + "`n")
    Say "bundle=$bundleDir (native per-Session plugin)"

    # --- Global DSH rule (managed block in <DSH_HOME>/AGENTS.md) -----------
    $ruleScript = Join-Path $RepoRoot 'tools\apply-dsh-rule.ps1'
    if (-not (Test-Path -LiteralPath $ruleScript)) { throw "Missing rule installer: $ruleScript" }
    Say 'Applying global DSH browser-automation rule...'
    Invoke-Native -FilePath 'powershell.exe' -Arguments @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $ruleScript) -Activity 'global DSH rule update'

    # --- Sync scheduled task ---------------------------------------------
    $taskName = 'DSH Chrome Bridge Sync'
    $taskRegistered = $false
    if (-not $NoSyncTask) {
        $syncScript = Join-Path $RepoRoot 'tools\sync.ps1'
        if ($gitPath -and (Test-Path -LiteralPath $syncScript)) {
            $psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
            $tr = '"' + $psExe + '" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $syncScript + '"'
            $taskOut = @(& schtasks.exe /Create /F /SC MINUTE /MO 5 /TN $taskName /TR $tr 2>&1)
            if ($LASTEXITCODE -eq 0) {
                $taskRegistered = $true
                Say "sync task registered: $taskName (every 5 minutes)"
            } else {
                Say ("WARN: could not register scheduled task: " + (($taskOut | ForEach-Object { "$_" }) -join ' '))
            }
        } else {
            Say 'WARN: git or sync script missing; scheduled sync task was not registered.'
        }
    } else {
        Say 'Scheduled sync task registration skipped (-NoSyncTask).'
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
            Say "Set repository-local git identity to $candidateName <$candidateEmail> (change it before pushing if desired)."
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
        syncScript = (Join-Path $RepoRoot 'tools\sync.ps1')
        statusScript = (Join-Path $RepoRoot 'tools\status.ps1')
        ruleScript = $ruleScript
        idleDisposeMs = ([int]$IdleDisposeMinutes * 60000)
        chromeProfileDirectory = $ChromeProfileDirectory
    }
    Write-Utf8NoBom $stateFile (($install | ConvertTo-Json -Depth 6) + "`n")
    Remove-Item -LiteralPath (Join-Path $stateDir 'install-error.json') -ErrorAction SilentlyContinue

    Say ''
    Say 'NEXT STEPS (Chrome UI + DSH tool are intentionally not automated by this script):'
    Say "1. Chrome: chrome://extensions -> enable Developer mode -> Load unpacked -> $extDir"
    Say "   If the store Playwright Extension is installed, remove/disable it first (same extension ID)."
    Say '2. DSH: call plugin_manager action=install_bundle with target:'
    Say "   $bundleDir"
    Say '3. Start a new DSH session (or the next turn of an existing one); tools appear automatically as mcp__dsh-chrome__browser_*.'
    Say "4. Verify: powershell -File `"$(Join-Path $RepoRoot 'tools\status.ps1')`""
    Say ''
    Say 'INSTALL_OK'
    exit 0
} catch {
    $message = $_.Exception.Message
    Write-Host ("[install] ERROR: " + $message) -ForegroundColor Red
    try {
        if (-not $stateDir) {
            $resolvedRepo = (Resolve-Path -LiteralPath $RepoRoot).Path
            $stateDir = Join-Path (Split-Path -Parent $resolvedRepo) 'state'
        }
        $err = [ordered]@{
            timestamp = (Get-Date).ToString('o')
            message = $message
            hint = 'Fix the condition above, or ask the user with ask_user_question before retrying. Details: README section "异常处理与向用户确认".'
        }
        Write-Utf8NoBom (Join-Path $stateDir 'install-error.json') (($err | ConvertTo-Json -Depth 4) + "`n")
    } catch { }
    exit 1
}
