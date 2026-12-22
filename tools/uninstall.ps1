#requires -Version 5.1
<#
.SYNOPSIS
    Roll back the per-user automation parts of DSH Chrome Bridge.
.DESCRIPTION
    Removes the sync scheduled task and, when requested, the generated DSH
    bundle and runtime. It never deletes the Git repository, extension source
    or pairing token, and never edits Chrome's extension list.
#>
[CmdletBinding()]
param(
    [string]$RepoRoot = '',
    [switch]$RemoveBundle,
    [switch]$RemoveRuntime,
    [switch]$KeepRule
)

$ErrorActionPreference = 'Stop'
if (-not $RepoRoot) { $RepoRoot = Split-Path -Parent $PSScriptRoot }
$RepoRoot = (Resolve-Path -LiteralPath $RepoRoot).Path
$root = Split-Path -Parent $RepoRoot
$taskName = 'DSH Chrome Bridge Sync'

& schtasks.exe /Query /TN $taskName 2>$null | Out-Null
if ($LASTEXITCODE -eq 0) {
    & schtasks.exe /Delete /F /TN $taskName | Out-Null
    Write-Host "Removed scheduled task: $taskName"
} else {
    Write-Host "Scheduled task not registered: $taskName"
}

if ($RemoveBundle) {
    $bundleDir = Join-Path $root 'dsh-bundle'
    if (Test-Path -LiteralPath $bundleDir) {
        Remove-Item -LiteralPath $bundleDir -Recurse -Force
        Write-Host "Removed generated bundle directory: $bundleDir"
    }
}
if ($RemoveRuntime) {
    $runtimeDir = Join-Path $root 'runtime'
    if (Test-Path -LiteralPath $runtimeDir) {
        Remove-Item -LiteralPath $runtimeDir -Recurse -Force
        Write-Host "Removed runtime directory: $runtimeDir"
    }
}
if (-not $KeepRule) {
    $ruleScript = Join-Path $RepoRoot 'tools\apply-dsh-rule.ps1'
    if (Test-Path -LiteralPath $ruleScript) {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $ruleScript -Remove
        if ($LASTEXITCODE -ne 0) { Write-Host 'WARN: global DSH rule cleanup failed; see messages above.' }
        else { Write-Host 'Removed the DSH Chrome Bridge managed block from global DSH rules.' }
    }
}

Write-Host ''
Write-Host 'Manual steps still required (this script does not mutate DSH profile or Chrome):'
Write-Host '1. DSH: remove or disable the @local/dsh-chrome-bridge bundle with plugin_manager, then restart/reload DSH if needed.'
Write-Host '2. Chrome: open chrome://extensions and remove or disable "DSH Chrome Bridge" (or reload the official store extension if you are rolling back to it).'
Write-Host '3. Optional: delete the repository directory and its parent state folder manually; no pairing token was printed.'
exit 0
