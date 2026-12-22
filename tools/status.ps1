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

Write-Host 'DSH Chrome Bridge status'
Write-Host ("  ready on disk : {0}" -f $status.readyOnDisk)
Write-Host ("  version/build : {0} / {1}" -f $status.version, $status.buildId)
Write-Host ("  pairing       : {0} (token not displayed)" -f $status.pairing)
Write-Host ("  extension     : {0} [built={1}]" -f $status.extensionPath, $status.extensionBuilt)
Write-Host ("  runtime       : {0} [present={1}]" -f $status.runtimeCli, $status.runtimePresent)
Write-Host ("  dsh bundle    : {0} [present={1}]" -f $status.bundlePath, $status.bundlePresent)
Write-Host ("  chrome profile: {0}" -f $status.chromeProfileDirectory)
Write-Host ("  global dsh rule: {0} ({1})" -f $ruleStatus, $agentsRuleFile)
Write-Host ("  git           : branch={0} commit={1} dirty={2}" -f $gitInfo.branch, $gitInfo.commit, $gitInfo.dirty)
Write-Host ("  remotes       : {0}" -f ($gitInfo.remotes -join ', '))
Write-Host ("  sync task     : {0} [registered={1}]" -f $taskName, $taskRegistered)
$expectedSchedule = @($scheduleState.expectedTimes) -join ', '
$actualSchedule = if (@($scheduleState.actual).Count -gt 0) { @($scheduleState.actual) -join '; ' } else { 'none' }
Write-Host ("  sync schedule : daily at {0} (local), actual: {1} [state={2}]" -f $expectedSchedule, $actualSchedule, $scheduleState.state)
if ($syncStatus) {
    Write-Host ("  last sync     : {0} ok={1} pushed={2} error={3}" -f $syncStatus.timestamp, $syncStatus.ok, ($syncStatus.pushed -join ','), $syncStatus.error)
} else {
    Write-Host '  last sync     : no sync-status.json yet'
}
Write-Host 'Note: Chrome extension load state and live DSH connections are verified by the agent through Chrome/DSH, not by this script.'
exit 0
