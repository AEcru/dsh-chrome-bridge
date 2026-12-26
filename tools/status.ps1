#requires -Version 5.1
<#
.SYNOPSIS
    Read-only status/diagnostics for DSH Chrome Bridge.
#>
[CmdletBinding()]
param(
    [string]$RepoRoot = '',
    [switch]$Json
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'sync-task.ps1')
if (-not $RepoRoot) { $RepoRoot = Split-Path -Parent $PSScriptRoot }
$RepoRoot = (Resolve-Path -LiteralPath $RepoRoot).Path
$root = Split-Path -Parent $RepoRoot
$stateDir = Join-Path $root 'state'
$installFile = Join-Path $stateDir 'install.json'
$syncStatusFile = Join-Path $stateDir 'sync-status.json'

function Read-JsonFile {
    param([string]$Path)
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    try { return Get-Content -Raw -Encoding UTF8 -LiteralPath $Path | ConvertFrom-Json } catch { return $null }
}

$install = Read-JsonFile $installFile
$buildInfo = Read-JsonFile (Join-Path $RepoRoot 'extension\build-info.json')
$syncStatus = Read-JsonFile $syncStatusFile

# --- Global DSH rule status -----------------------------------------------
$dshHome = $null
if ($env:DSH_HOME) { $dshHome = $env:DSH_HOME }
elseif ($env:DSH_PROFILE_DIR) { $dshHome = Split-Path -Parent (Split-Path -Parent $env:DSH_PROFILE_DIR) }
else { $dshHome = Join-Path $env:USERPROFILE '.dsh' }
$agentsRuleFile = Join-Path $dshHome 'AGENTS.md'
$ruleTemplateFile = Join-Path $RepoRoot 'rules\browser-preference.md'
$ruleStatus = 'unknown'
$ruleBegin = '<!-- BEGIN DSH Chrome Bridge managed rule -->'
$ruleEnd = '<!-- END DSH Chrome Bridge managed rule -->'
if ((Test-Path -LiteralPath $ruleTemplateFile) -and (Test-Path -LiteralPath $agentsRuleFile)) {
    $templateText = ([IO.File]::ReadAllText($ruleTemplateFile, [Text.Encoding]::UTF8)).TrimStart([char]0xFEFF).Replace("`r`n", "`n").Replace("`r", "`n").Trim()
    $agentsText = ([IO.File]::ReadAllText($agentsRuleFile, [Text.Encoding]::UTF8)).TrimStart([char]0xFEFF).Replace("`r`n", "`n").Replace("`r", "`n")
    $bi = $agentsText.IndexOf($ruleBegin, [StringComparison]::Ordinal)
    $ei = $agentsText.IndexOf($ruleEnd, [StringComparison]::Ordinal)
    if ($bi -ge 0 -and $ei -gt $bi) {
        $existingBlock = $agentsText.Substring($bi, $ei + $ruleEnd.Length - $bi).Trim()
        $ruleStatus = if ($existingBlock -ceq $templateText) { 'current' } else { 'outdated' }
    } elseif ($bi -ge 0 -or $ei -ge 0) {
        $ruleStatus = 'invalid-markers'
    } else {
        $ruleStatus = 'missing'
    }
} elseif (-not (Test-Path -LiteralPath $agentsRuleFile)) {
    $ruleStatus = 'no-global-agents'
}

$pairState = 'missing'
$pairFile = Join-Path $RepoRoot 'extension\pairing.json'
if (Test-Path -LiteralPath $pairFile) {
    try {
        $pair = Get-Content -Raw -Encoding UTF8 -LiteralPath $pairFile | ConvertFrom-Json
        if ($pair.token -match '^[A-Za-z0-9_-]{32,}$') { $pairState = 'valid' } else { $pairState = 'invalid' }
    } catch { $pairState = 'invalid' }
}

$gitInfo = [ordered]@{ available = $false; branch = $null; commit = $null; dirty = $false; remotes = @() }
if (Test-Path -LiteralPath (Join-Path $RepoRoot '.git')) {
    $gitCmd = Get-Command git.exe -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($gitCmd) {
        $gitInfo.available = $true
        $gitInfo.branch = ((& git -C $RepoRoot rev-parse --abbrev-ref HEAD 2>$null) -join '').Trim()
        $gitInfo.commit = ((& git -C $RepoRoot rev-parse HEAD 2>$null) -join '').Trim()
        $gitInfo.dirty = [bool]((& git -C $RepoRoot status --porcelain 2>$null) -join '')
        $gitInfo.remotes = @(& git -C $RepoRoot remote 2>$null)
    }
}

$taskName = 'DSH Chrome Bridge Sync'
if ($install -and $install.syncTaskName) { $taskName = [string]$install.syncTaskName }
$scheduleState = Get-DshSyncScheduleState -TaskName $taskName
$taskRegistered = [bool]$scheduleState.registered

$status = [ordered]@{
    schemaVersion = 1
    timestamp = (Get-Date).ToString('o')
    readyOnDisk = $false
    root = $root
    repo = $RepoRoot
    extensionPath = (Join-Path $RepoRoot 'extension')
    bundlePath = (Join-Path $root 'dsh-bundle')
    runtimeCli = (Join-Path $root 'runtime\node_modules\@playwright\mcp\cli.js')
    version = if ($buildInfo) { [string]$buildInfo.version } else { $null }
    buildId = if ($buildInfo) { [string]$buildInfo.buildId } else { $null }
    pairing = $pairState
    runtimePresent = (Test-Path -LiteralPath (Join-Path $root 'runtime\node_modules\@playwright\mcp\cli.js'))
    bundlePresent = (Test-Path -LiteralPath (Join-Path $root 'dsh-bundle\cordis.patch.yml'))
    extensionBuilt = (Test-Path -LiteralPath (Join-Path $RepoRoot 'extension\lib\background.js'))
    chromeProfileDirectory = if ($install -and $install.chromeProfileDirectory) { [string]$install.chromeProfileDirectory } else { 'Default' }
    dshRule = [ordered]@{ path = $agentsRuleFile; status = $ruleStatus }
    syncTaskName = $taskName
    syncTaskRegistered = $taskRegistered
    syncSchedule = [ordered]@{
        expectedDailyTimes = @($scheduleState.expectedTimes)
        actual = @($scheduleState.actual)
        matches = [bool]$scheduleState.matches
        state = [string]$scheduleState.state
    }
    git = $gitInfo
    lastSync = $syncStatus
}
$status.readyOnDisk = ($status.pairing -eq 'valid' -and $status.runtimePresent -and $status.bundlePresent -and $status.extensionBuilt)

if ($Json) {
    $status | ConvertTo-Json -Depth 8
    exit 0
}

function Format-YesNo {
    param($Value)
    if ($Value) { return '是' }
    return '否'
}

function Format-StateLabel {
    param([string]$Value, [hashtable]$Labels)
    if ($Labels.ContainsKey($Value)) { return $Labels[$Value] }
    return $Value
}

$pairingLabels = @{
    valid = '有效'
    invalid = '无效'
    missing = '缺失'
}
$ruleLabels = @{
    current = '最新'
    outdated = '已过期'
    missing = '缺失'
    'invalid-markers' = '标记不完整'
    'no-global-agents' = '未找到全局规则文件'
    unknown = '未知'
}
$scheduleLabels = @{
    current = '符合预期'
    drifted = '已偏离'
    disabled = '已禁用'
    missing = '未注册'
}

$pairingText = Format-StateLabel -Value $status.pairing -Labels $pairingLabels
$ruleText = Format-StateLabel -Value $ruleStatus -Labels $ruleLabels
$scheduleStateText = Format-StateLabel -Value ([string]$scheduleState.state) -Labels $scheduleLabels
$expectedSchedule = @($scheduleState.expectedTimes) -join '、'
$actualSchedule = if (@($scheduleState.actual).Count -gt 0) { @($scheduleState.actual) -join '；' } else { '无' }
$remoteText = if (@($gitInfo.remotes).Count -gt 0) { @($gitInfo.remotes) -join '、' } else { '无' }

Write-Host 'DSH Chrome 桥接器状态'
Write-Host ("  磁盘就绪        : {0}" -f (Format-YesNo $status.readyOnDisk))
Write-Host ("  版本/构建       : {0} / {1}" -f $status.version, $status.buildId)
Write-Host ("  配对状态        : {0}（不显示令牌）" -f $pairingText)
Write-Host ("  扩展程序        : {0} [已构建={1}]" -f $status.extensionPath, (Format-YesNo $status.extensionBuilt))
Write-Host ("  运行时          : {0} [存在={1}]" -f $status.runtimeCli, (Format-YesNo $status.runtimePresent))
Write-Host ("  DSH 插件包      : {0} [存在={1}]" -f $status.bundlePath, (Format-YesNo $status.bundlePresent))
Write-Host ("  Chrome 配置目录 : {0}" -f $status.chromeProfileDirectory)
Write-Host ("  全局 DSH 规则   : {0}（{1}）" -f $ruleText, $agentsRuleFile)
Write-Host ("  Git             : 分支={0}，提交={1}，工作区有改动={2}" -f $gitInfo.branch, $gitInfo.commit, (Format-YesNo $gitInfo.dirty))
Write-Host ("  远端            : {0}" -f $remoteText)
Write-Host ("  同步任务        : {0} [已注册={1}]" -f $taskName, (Format-YesNo $taskRegistered))
Write-Host ("  同步计划        : 每日 {0}（本地时间），实际：{1} [状态={2}]" -f $expectedSchedule, $actualSchedule, $scheduleStateText)
if ($syncStatus) {
    $pushedText = if (@($syncStatus.pushed).Count -gt 0) { @($syncStatus.pushed) -join '、' } else { '无' }
    $errorText = if ($syncStatus.error) { [string]$syncStatus.error } else { '无' }
    Write-Host ("  上次同步        : {0}，结果={1}，已推送={2}，错误={3}" -f $syncStatus.timestamp, (Format-YesNo $syncStatus.ok), $pushedText, $errorText)
} else {
    Write-Host '  上次同步        : 尚无 sync-status.json'
}
Write-Host '说明：Chrome 扩展程序加载状态与实时 DSH 连接由代理通过 Chrome/DSH 验证，本脚本不检查这些状态。'
exit 0
