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
    Write-Host "已移除计划任务：$taskName"
} else {
    Write-Host "计划任务未注册：$taskName"
}

if ($RemoveBundle) {
    $bundleDir = Join-Path $root 'dsh-bundle'
    if (Test-Path -LiteralPath $bundleDir) {
        Remove-Item -LiteralPath $bundleDir -Recurse -Force
        Write-Host "已移除生成的插件包目录：$bundleDir"
    }
}
if ($RemoveRuntime) {
    $runtimeDir = Join-Path $root 'runtime'
    if (Test-Path -LiteralPath $runtimeDir) {
        Remove-Item -LiteralPath $runtimeDir -Recurse -Force
        Write-Host "已移除运行时目录：$runtimeDir"
    }
}
if (-not $KeepRule) {
    $ruleScript = Join-Path $RepoRoot 'tools\apply-dsh-rule.ps1'
    if (Test-Path -LiteralPath $ruleScript) {
        & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $ruleScript -Remove
        if ($LASTEXITCODE -ne 0) { Write-Host '警告：全局 DSH 规则清理失败；请查看上方消息。' }
        else { Write-Host '已从全局 DSH 规则中移除 DSH Chrome 桥接器受管规则块。' }
    }
}

Write-Host ''
Write-Host '仍需手动完成以下步骤（本脚本不会修改 DSH 配置或 Chrome）：'
Write-Host '1. DSH：使用 plugin_manager 移除或禁用 @local/dsh-chrome-bridge 插件包，如有需要请重启或重新加载 DSH。'
Write-Host '2. Chrome：打开 chrome://extensions，移除或禁用「DSH Chrome 桥接器」（若回滚到官方商店扩展，可重新加载它）。'
Write-Host '3. 可选：手动删除仓库目录及其父级 state 目录；脚本未输出任何配对令牌。'
exit 0
