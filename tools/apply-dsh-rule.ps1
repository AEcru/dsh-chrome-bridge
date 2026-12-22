#requires -Version 5.1
<#
.SYNOPSIS
    Idempotently install, update, check or remove the DSH Chrome Bridge rule
    block in the global DSH AGENTS.md.

.DESCRIPTION
    Source of truth: <repo>\rules\browser-preference.md (managed block between
    the BEGIN/END markers). Called automatically by tools/install.ps1 and
    tools/sync.ps1, so installing or pulling a repository update refreshes the
    global rule on each machine. The file is backed up under
    <install-root>\state\rule-backups before every change.
#>
[CmdletBinding()]
param(
    [string]$RepoRoot = '',
    [string]$DshHome = '',
    [switch]$Remove,
    [switch]$Check,
    [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
if (-not $RepoRoot) { $RepoRoot = Split-Path -Parent $PSScriptRoot }
$RepoRoot = (Resolve-Path -LiteralPath $RepoRoot).Path
$root = Split-Path -Parent $RepoRoot
$ruleFile = Join-Path $RepoRoot 'rules\browser-preference.md'
$beginMarker = '<!-- BEGIN DSH Chrome Bridge managed rule -->'
$endMarker = '<!-- END DSH Chrome Bridge managed rule -->'
$legacyOriginal = '- 涉及网页自动化操作时，必须优先使用自带的浏览器操作插件或者工具，用不了了再降级使用 Playwright MCP（browser_navigate / browser_snapshot / browser_click 等）。'
$legacyReplacement = '- 涉及网页自动化操作时，优先使用 DSH Chrome Bridge 的后台浏览器工具（`mcp__dsh-chrome__browser_*`，规则见下方受管块）；仅在其不可用或调用失败时再降级到 `cua_run_code` 或 Playwright MCP 等其他浏览器工具。'

function Say {
    param([string]$Message)
    if (-not $Quiet) { Write-Host $Message }
}

try {
    if (-not $DshHome) {
        if ($env:DSH_HOME) {
            $DshHome = $env:DSH_HOME
        } elseif ($env:DSH_PROFILE_DIR) {
            $DshHome = Split-Path -Parent (Split-Path -Parent $env:DSH_PROFILE_DIR)
        } else {
            $DshHome = Join-Path $env:USERPROFILE '.dsh'
        }
    }
    $target = Join-Path $DshHome 'AGENTS.md'

    $exists = Test-Path -LiteralPath $target
    $rawBytes = $null
    $originalText = ''
    $hasBom = $false
    if ($exists) {
        $rawBytes = [IO.File]::ReadAllBytes($target)
        if ($rawBytes.Length -ge 3 -and $rawBytes[0] -eq 0xEF -and $rawBytes[1] -eq 0xBB -and $rawBytes[2] -eq 0xBF) { $hasBom = $true }
        $originalText = [IO.File]::ReadAllText($target, [Text.Encoding]::UTF8)
    }
    $newline = if ($originalText.Contains("`r`n")) { "`r`n" } else { "`n" }

    $block = ''
    if (-not $Remove) {
        if (-not (Test-Path -LiteralPath $ruleFile)) { throw "Rule template not found: $ruleFile" }
        $block = [IO.File]::ReadAllText($ruleFile, [Text.Encoding]::UTF8)
        $block = $block.TrimStart([char]0xFEFF).Replace("`r`n", "`n").Replace("`r", "`n")
        if ($newline -eq "`r`n") { $block = $block.Replace("`n", "`r`n") }
        $block = $block.TrimEnd("`r", "`n")
        if (-not $block.StartsWith($beginMarker) -or -not $block.EndsWith($endMarker)) {
            throw "Rule template must start with the BEGIN marker and end with the END marker: $ruleFile"
        }
    }

    $text = $originalText
    $beginIndex = $text.IndexOf($beginMarker, [StringComparison]::Ordinal)
    $endIndex = $text.IndexOf($endMarker, [StringComparison]::Ordinal)
    if (($beginIndex -ge 0) -ne ($endIndex -ge 0)) {
        throw "AGENTS.md contains only one DSH Chrome Bridge rule marker; refusing to edit automatically ($target)"
    }
    if ($beginIndex -ge 0 -and $endIndex -lt $beginIndex) {
        throw "AGENTS.md has DSH Chrome Bridge rule markers in the wrong order; refusing to edit automatically ($target)"
    }

    if ($Remove) {
        $text = $text.Replace($legacyReplacement, $legacyOriginal)
        $bi = $text.IndexOf($beginMarker, [StringComparison]::Ordinal)
        $ei = $text.IndexOf($endMarker, [StringComparison]::Ordinal)
        if ($bi -ge 0 -and $ei -ge $bi) {
            $before = $text.Substring(0, $bi).TrimEnd("`r", "`n")
            $after = $text.Substring($ei + $endMarker.Length).TrimStart("`r", "`n")
            if ($before -and $after) { $text = $before + $newline + $newline + $after }
            elseif ($before) { $text = $before + $newline }
            else { $text = $after }
        }
        $action = 'removed'
    } else {
        $text = $text.Replace($legacyOriginal, $legacyReplacement)
        $bi = $text.IndexOf($beginMarker, [StringComparison]::Ordinal)
        $ei = $text.IndexOf($endMarker, [StringComparison]::Ordinal)
        if ($bi -ge 0 -and $ei -gt $bi) {
            $text = $text.Substring(0, $bi) + $block + $text.Substring($ei + $endMarker.Length)
        } else {
            $base = $text.TrimEnd("`r", "`n")
            if ($base) { $text = $base + $newline + $newline + $block + $newline }
            else { $text = $block + $newline }
        }
        $action = if ($exists -and $originalText.Contains($beginMarker)) { 'updated-or-verified' } else { 'installed' }
    }

    if ($text -ceq $originalText) {
        try {
            $linked = @(& fsutil.exe hardlink list $target 2>$null | Where-Object { $_ -and $_.Trim() })
            if ($linked.Count -gt 1) { Say ("[dsh-rule] NOTE: $target currently has $($linked.Count) hard links; a future change will detach DSH's path and leave the other linked files untouched") }
        } catch { }
        Say "[dsh-rule] unchanged: $target"
        exit 0
    }
    if ($Check) {
        Say "[dsh-rule] would update: $target"
        exit 0
    }

    $backupPath = $null
    if ($exists) {
        $backupDir = Join-Path $root 'state\rule-backups'
        New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
        $backupPath = Join-Path $backupDir ('AGENTS-{0}.md' -f (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
        [IO.File]::WriteAllBytes($backupPath, $rawBytes)
        # Keep the most recent 10 backups only.
        Get-ChildItem -LiteralPath $backupDir -Filter 'AGENTS-*.md' | Sort-Object Name -Descending | Select-Object -Skip 10 | Remove-Item -Force -ErrorAction SilentlyContinue
    }
    # Never write through a hard link. On some machines ~/.dsh/AGENTS.md and
    # ~/.codex/AGENTS.md share one inode; writing in place would push DSH-only
    # rules into Codex. Replace only DSH's directory entry with an independent
    # file; every other hard-linked path keeps its original content.
    try {
        $links = @(& fsutil.exe hardlink list $target 2>$null | Where-Object { $_ -and $_.Trim() })
        if ($links.Count -gt 1) {
            Say ("[dsh-rule] target has {0} hard links; detaching DSH's path so other linked files (for example Codex rules) stay unchanged" -f $links.Count)
        }
    } catch { }
    $dir = Split-Path -Parent $target
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $enc = New-Object System.Text.UTF8Encoding($hasBom)
    $tempPath = "$target.dsh-tmp-$([guid]::NewGuid().ToString('N'))"
    try {
        [IO.File]::WriteAllText($tempPath, $text, $enc)
        if ($exists) { Remove-Item -LiteralPath $target -Force }
        Move-Item -LiteralPath $tempPath -Destination $target -Force
    } catch {
        if (Test-Path -LiteralPath $tempPath) { Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue }
        throw
    }
    Say ("[dsh-rule] {0}: {1}" -f $action, $target)
    if ($backupPath) { Say "[dsh-rule] backup: $backupPath" }
    exit 0
} catch {
    Write-Host ("[dsh-rule] ERROR: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
