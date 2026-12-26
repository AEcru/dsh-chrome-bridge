#requires -Version 5.1
<#
.SYNOPSIS
    Bidirectional Git sync for DSH Chrome Bridge.

.DESCRIPTION
    - Commits local working-tree changes (after rebuilding the extension).
    - Fetches every configured sync remote (github, gitee).
    - Fast-forwards/rebase local main when a remote has newer commits.
    - Rebuilds generated extension files if source changed remotely.
    - Pushes fast-forward updates to each reachable remote.
    - Never force-pushes and never stores or logs pairing tokens.

    Intended to run from a per-user scheduled task twice a day (08:00 and 20:00
    local time), and to be run manually whenever an immediate sync is needed.
    Exit code 0 means fully in sync; non-zero records the error in
    <install-root>\state\sync-status.json.
#>
[CmdletBinding()]
param(
    [string]$RepoRoot = '',
    [switch]$NoBuild,
    [switch]$NoPush,
    [switch]$CommitNow
)

$ErrorActionPreference = 'Stop'
if (-not $RepoRoot) { $RepoRoot = Split-Path -Parent $PSScriptRoot }
$RepoRoot = (Resolve-Path -LiteralPath $RepoRoot).Path
$root = Split-Path -Parent $RepoRoot
$stateDir = Join-Path $root 'state'
$installFile = Join-Path $stateDir 'install.json'
$statusFile = Join-Path $stateDir 'sync-status.json'
$logFile = Join-Path $stateDir 'sync.log'
$lockFile = Join-Path $stateDir 'sync.lock'
$branch = 'main'
$syncTaskHelper = Join-Path $PSScriptRoot 'sync-task.ps1'
if (Test-Path -LiteralPath $syncTaskHelper) { . $syncTaskHelper }

if (-not (Test-Path -LiteralPath $stateDir)) { New-Item -ItemType Directory -Force -Path $stateDir | Out-Null }

function Write-Log {
    param([string]$Message)
    $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    try {
        if ((Test-Path -LiteralPath $logFile) -and ((Get-Item -LiteralPath $logFile).Length -gt 200KB)) {
            Move-Item -LiteralPath $logFile -Destination ($logFile + '.1') -Force
        }
        Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
    } catch { }
    Write-Host $line
}

function Write-Status {
    param($Status)
    $json = $Status | ConvertTo-Json -Depth 6
    [IO.File]::WriteAllText($statusFile, $json + "`n", (New-Object Text.UTF8Encoding($false)))
}

function Invoke-Git {
    param([string[]]$Arguments)
    # Git writes normal progress ("From ...", "To ...") to stderr. With the
    # script-wide Stop preference, PowerShell 5.1 would turn that into a
    # terminating NativeCommandError even when git exits 0. Capture stderr as
    # text and judge success only by git's exit code.
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $lines = @(& git -C $RepoRoot @Arguments 2>&1)
        $code = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    $out = (($lines | ForEach-Object { "$_" }) -join "`n").Trim()
    return @{ Code = $code; Output = $out }
}

$result = [ordered]@{
    schemaVersion = 1
    timestamp = (Get-Date).ToString('o')
    computer = $env:COMPUTERNAME
    ok = $false
    branch = $branch
    commit = $null
    buildId = $null
    changed = $false
    pulled = @()
    pushed = @()
    remotesReachable = @()
    remotesUnreachable = @()
    globalRule = $null
    schedule = $null
    skipped = $null
    error = $null
}
$exitCode = 1
$lockAcquired = $false

try {
    if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot '.git'))) { throw "这不是 Git 仓库：$RepoRoot" }

    if (Test-Path -LiteralPath $lockFile) {
        $age = (Get-Date) - (Get-Item -LiteralPath $lockFile).LastWriteTime
        if ($age.TotalMinutes -lt 10) {
            Write-Host '同步已在运行；跳过本次触发'
            exit 0
        }
        Remove-Item -LiteralPath $lockFile -Force -ErrorAction SilentlyContinue
    }
    [IO.File]::WriteAllText($lockFile, "$PID`n$(Get-Date -Format o)`n", (New-Object Text.UTF8Encoding($false)))
    $lockAcquired = $true

    # Keep git non-interactive so a scheduled task never hangs on credentials.
    $env:GIT_TERMINAL_PROMPT = '0'
    $env:GCM_INTERACTIVE = 'never'
    $env:GIT_HTTP_LOW_SPEED_LIMIT = '1000'
    $env:GIT_HTTP_LOW_SPEED_TIME = '20'

    $install = $null
    if (Test-Path -LiteralPath $installFile) {
        try { $install = Get-Content -Raw -Encoding UTF8 -LiteralPath $installFile | ConvertFrom-Json } catch { $install = $null }
    }
    $nodePath = $null
    if ($install -and $install.nodePath -and (Test-Path -LiteralPath $install.nodePath)) { $nodePath = $install.nodePath }
    if (-not $nodePath) {
        $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($nodeCmd) { $nodePath = $nodeCmd.Source }
    }

    # Keep the installed auto-sync task aligned with this repository version.
    # Machines that pull a newer script adopt the current cadence on their next
    # run without reinstalling. Missing or disabled tasks are left alone.
    if (Get-Command Update-DshSyncScheduleIfNeeded -ErrorAction SilentlyContinue) {
        try {
            $taskName = 'DSH Chrome Bridge Sync'
            if ($install -and $install.syncTaskName) { $taskName = [string]$install.syncTaskName }
            $scheduleState = Update-DshSyncScheduleIfNeeded -TaskName $taskName
            $result.schedule = $scheduleState
            $scheduleLabel = switch ([string]$scheduleState) {
                'not-registered' { '未注册' }
                'disabled' { '已禁用' }
                'unchanged' { '无需调整' }
                'updated' { '已更新' }
                default { [string]$scheduleState }
            }
            Write-Log ("同步计划：每日 {0} [{1}]" -f ((Get-DshSyncScheduleTimes) -join '、'), $scheduleLabel)
        } catch {
            Write-Log ("警告：无法更新同步任务计划：" + $_.Exception.Message)
        }
    }

    function Invoke-BuildIfPossible {
        if ($NoBuild) { return }
        if (-not $nodePath) { throw '未找到 Node.js；请先运行 tools/install.ps1' }
        $buildScript = Join-Path $RepoRoot 'tools\build-extension.mjs'
        $buildOutput = @(& $nodePath $buildScript 2>&1)
        if ($LASTEXITCODE -ne 0) {
            throw ('扩展构建失败：' + (($buildOutput | ForEach-Object { "$_" }) -join ' '))
        }
    }

    $currentBranch = (Invoke-Git @('rev-parse', '--abbrev-ref', 'HEAD')).Output
    if ($currentBranch -ne $branch) { throw "预期分支为「$branch」，实际为「$currentBranch」" }

    $remotes = @(& git -C $RepoRoot remote 2>$null)
    $syncRemotes = @()
    foreach ($name in @('github', 'gitee')) {
        if ($remotes -contains $name) { $syncRemotes += $name }
    }
    if ($syncRemotes.Count -eq 0 -and ($remotes -contains 'origin')) { $syncRemotes = @('origin') }
    if ($syncRemotes.Count -eq 0) { throw '未配置同步远端（需要 github 和/或 gitee）' }
    if ($syncRemotes.Count -lt 2) { Write-Log ("警告：只配置了一个同步远端：" + ($syncRemotes -join '、')) }

    # 1. Capture local changes and rebuild before committing so generated extension/ is always current.
    $dirty = (Invoke-Git @('status', '--porcelain')).Output
    if ($dirty) {
        # A scheduled sync can fire while a human or agent is still writing files.
        # Wait for a 45-second quiet period before auto-committing partial work;
        # explicit/manual runs can use -CommitNow to bypass this guard.
        if (-not $CommitNow) {
            $recentEdit = $false
            $now = Get-Date
            foreach ($line in @(& git -C $RepoRoot status --porcelain 2>$null)) {
                $text = "$line"
                if ($text.Length -lt 4) { continue }
                $pathPart = $text.Substring(3).Trim()
                if ($pathPart -match ' -> ') { $pathPart = ($pathPart -split ' -> ')[-1] }
                $pathPart = $pathPart.Trim('"')
                $full = Join-Path $RepoRoot $pathPart
                if (-not (Test-Path -LiteralPath $full)) { continue }
                $item = Get-Item -LiteralPath $full
                if ($item.PSIsContainer) {
                    $latest = Get-ChildItem -LiteralPath $full -Recurse -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
                    if ($latest) { $item = $latest }
                }
                if (($now - $item.LastWriteTime).TotalSeconds -lt 45) {
                    $recentEdit = $true
                    break
                }
            }
            if ($recentEdit) { throw 'DSH_SYNC_SKIP::recent-local-edits' }
        }
        Write-Log '检测到本地改动；提交前先重新构建扩展'
        Invoke-BuildIfPossible
        $add = Invoke-Git @('add', '-A')
        if ($add.Code -ne 0) { throw "git add 失败：$($add.Output)" }
        $cached = Invoke-Git @('diff', '--cached', '--quiet')
        if ($cached.Code -ne 0) {
            $msg = "dsh-sync: 自动提交自 $env:COMPUTERNAME $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
            $commit = Invoke-Git @('commit', '-m', $msg)
            if ($commit.Code -ne 0) { throw "git commit 失败：$($commit.Output)" }
            $result.changed = $true
            Write-Log "已提交本地改动：$msg"
        }
    }

    # 2. Fetch all remotes.
    foreach ($remote in $syncRemotes) {
        $fetch = Invoke-Git @('fetch', $remote, '--prune')
        if ($fetch.Code -eq 0) {
            $result.remotesReachable += $remote
        } else {
            $result.remotesUnreachable += $remote
            Write-Log "警告：拉取 $remote 失败：$($fetch.Output)"
        }
    }
    if ($result.remotesReachable.Count -eq 0) { throw '没有可达的同步远端' }

    # 3. Integrate reachable remote tips (fast-forward, or rebase local commits when diverged).
    foreach ($remote in $result.remotesReachable) {
        $remoteRef = "$remote/$branch"
        $verify = Invoke-Git @('rev-parse', '--verify', '--quiet', $remoteRef)
        if ($verify.Code -ne 0) { continue }
        $head = (Invoke-Git @('rev-parse', 'HEAD')).Output
        $remoteSha = (Invoke-Git @('rev-parse', $remoteRef)).Output
        if ($head -eq $remoteSha) { continue }
        $headAncestor = Invoke-Git @('merge-base', '--is-ancestor', 'HEAD', $remoteRef)
        if ($headAncestor.Code -eq 0) {
            $merge = Invoke-Git @('merge', '--ff-only', $remoteRef)
            if ($merge.Code -ne 0) { throw "快进到 $remoteRef 失败：$($merge.Output)" }
            $result.pulled += "$remote@$remoteSha"
            $result.changed = $true
            Write-Log "已从 $remoteRef（$remoteSha）快进"
            continue
        }
        $remoteAncestor = Invoke-Git @('merge-base', '--is-ancestor', $remoteRef, 'HEAD')
        if ($remoteAncestor.Code -ne 0) {
            $rebase = Invoke-Git @('rebase', $remoteRef)
            if ($rebase.Code -ne 0) {
                [void](Invoke-Git @('rebase', '--abort'))
                throw "与 $remoteRef 已分叉且变基发生冲突；已保持工作区不变"
            }
            $result.pulled += "rebase:$remote@$remoteSha"
            $result.changed = $true
            Write-Log "已将本地提交变基到 $remoteRef（$remoteSha）"
        }
    }

    # 4. Regenerate extension/ if the source changed remotely; deterministic build keeps unchanged trees clean.
    if ($result.changed) {
        Invoke-BuildIfPossible
        $post = (Invoke-Git @('status', '--porcelain')).Output
        if ($post) {
            [void](Invoke-Git @('add', '-A'))
            $cached = Invoke-Git @('diff', '--cached', '--quiet')
            if ($cached.Code -ne 0) {
                $msg = "dsh-sync: 重新构建生成的扩展 $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
                $commit = Invoke-Git @('commit', '-m', $msg)
                if ($commit.Code -ne 0) { throw "git commit（重新构建）失败：$($commit.Output)" }
                Write-Log "已提交重新生成的构建：$msg"
            }
        }
    }

    # 4b. Keep the global DSH browser preference in sync with the repository template.
    $ruleScript = Join-Path $RepoRoot 'tools\apply-dsh-rule.ps1'
    if (Test-Path -LiteralPath $ruleScript) {
        $psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
        $previousPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            $ruleOutput = @(& $psExe -NoProfile -ExecutionPolicy Bypass -File $ruleScript 2>&1)
            $ruleCode = $LASTEXITCODE
        } finally {
            $ErrorActionPreference = $previousPreference
        }
        $ruleText = (($ruleOutput | ForEach-Object { "$_" }) -join ' ').Trim()
        if ($ruleCode -ne 0) { throw "全局 DSH 规则更新失败：$ruleText" }
        $result.globalRule = $ruleText
        Write-Log "全局 DSH 规则：$ruleText"
    } else {
        $result.globalRule = '未找到规则脚本'
        Write-Log '警告：未找到 tools/apply-dsh-rule.ps1；未刷新全局 DSH 规则'
    }

    # 5. Push updates to each reachable remote; never force.
    if (-not $NoPush) {
        foreach ($remote in $result.remotesReachable) {
            $remoteRef = "$remote/$branch"
            $head = (Invoke-Git @('rev-parse', 'HEAD')).Output
            $remoteVerify = Invoke-Git @('rev-parse', '--verify', '--quiet', $remoteRef)
            if ($remoteVerify.Code -eq 0) {
                $remoteSha = $remoteVerify.Output
                if ($remoteSha -eq $head) { continue }
                $remoteAncestor = Invoke-Git @('merge-base', '--is-ancestor', $remoteRef, 'HEAD')
                if ($remoteAncestor.Code -ne 0) {
                    throw "拒绝向 $remote 进行非快进推送；远端存在尚未整合到本地的提交"
                }
            }
            $push = Invoke-Git @('push', $remote, "HEAD:refs/heads/$branch")
            if ($push.Code -ne 0) { throw "推送到 $remote 失败：$($push.Output)" }
            $result.pushed += $remote
            Write-Log "已推送到 $remote $($head.Substring(0, [Math]::Min(12, $head.Length)))"
        }
    }

    $result.commit = (Invoke-Git @('rev-parse', 'HEAD')).Output
    $infoPath = Join-Path $RepoRoot 'extension\build-info.json'
    if (Test-Path -LiteralPath $infoPath) {
        try { $result.buildId = (Get-Content -Raw -Encoding UTF8 -LiteralPath $infoPath | ConvertFrom-Json).buildId } catch { }
    }
    $result.ok = $true
    $exitCode = 0
    Write-Log "同步完成：提交=$($result.commit.Substring(0, [Math]::Min(12, $result.commit.Length))) 已推送=$($result.pushed -join '、')"
} catch {
    if ($_.Exception.Message -like 'DSH_SYNC_SKIP::*') {
        $result.skipped = $_.Exception.Message.Replace('DSH_SYNC_SKIP::', '')
        $result.ok = $true
        $exitCode = 0
        Write-Log '本次已跳过同步：本地改动仍在稳定中（需静默 45 秒）；请稍后重试或使用 -CommitNow。'
    } else {
        $result.error = $_.Exception.Message
        Write-Log "错误：$($result.error)"
        $exitCode = 1
    }
} finally {
    if ($lockAcquired) { Remove-Item -LiteralPath $lockFile -Force -ErrorAction SilentlyContinue }
    $result.timestamp = (Get-Date).ToString('o')
    Write-Status $result
}
exit $exitCode
