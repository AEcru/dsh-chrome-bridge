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
    if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot '.git'))) { throw "Not a git repository: $RepoRoot" }

    if (Test-Path -LiteralPath $lockFile) {
        $age = (Get-Date) - (Get-Item -LiteralPath $lockFile).LastWriteTime
        if ($age.TotalMinutes -lt 10) {
            Write-Host 'sync already running; skipping this trigger'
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
            Write-Log ("Sync schedule: daily at {0} [{1}]" -f ((Get-DshSyncScheduleTimes) -join ', '), $scheduleState)
        } catch {
            Write-Log ("WARN: could not update sync task schedule: " + $_.Exception.Message)
        }
    }

    function Invoke-BuildIfPossible {
        if ($NoBuild) { return }
        if (-not $nodePath) { throw 'Node.js was not found; run tools/install.ps1 first' }
        $buildScript = Join-Path $RepoRoot 'tools\build-extension.mjs'
        $buildOutput = @(& $nodePath $buildScript 2>&1)
        if ($LASTEXITCODE -ne 0) {
            throw ('Extension build failed: ' + (($buildOutput | ForEach-Object { "$_" }) -join ' '))
        }
    }

    $currentBranch = (Invoke-Git @('rev-parse', '--abbrev-ref', 'HEAD')).Output
    if ($currentBranch -ne $branch) { throw "Expected branch '$branch', found '$currentBranch'" }

    $remotes = @(& git -C $RepoRoot remote 2>$null)
    $syncRemotes = @()
    foreach ($name in @('github', 'gitee')) {
        if ($remotes -contains $name) { $syncRemotes += $name }
    }
    if ($syncRemotes.Count -eq 0 -and ($remotes -contains 'origin')) { $syncRemotes = @('origin') }
    if ($syncRemotes.Count -eq 0) { throw 'No sync remotes configured (expected github and/or gitee)' }
    if ($syncRemotes.Count -lt 2) { Write-Log ("WARN: only one sync remote configured: " + ($syncRemotes -join ', ')) }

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
        Write-Log 'Local changes detected; rebuilding extension before commit'
        Invoke-BuildIfPossible
        $add = Invoke-Git @('add', '-A')
        if ($add.Code -ne 0) { throw "git add failed: $($add.Output)" }
        $cached = Invoke-Git @('diff', '--cached', '--quiet')
        if ($cached.Code -ne 0) {
            $msg = "dsh-sync: auto-commit from $env:COMPUTERNAME $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
            $commit = Invoke-Git @('commit', '-m', $msg)
            if ($commit.Code -ne 0) { throw "git commit failed: $($commit.Output)" }
            $result.changed = $true
            Write-Log "Committed local changes: $msg"
        }
    }

    # 2. Fetch all remotes.
    foreach ($remote in $syncRemotes) {
        $fetch = Invoke-Git @('fetch', $remote, '--prune')
        if ($fetch.Code -eq 0) {
            $result.remotesReachable += $remote
        } else {
            $result.remotesUnreachable += $remote
            Write-Log "WARN: fetch $remote failed: $($fetch.Output)"
        }
    }
    if ($result.remotesReachable.Count -eq 0) { throw 'No sync remote is reachable' }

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
            if ($merge.Code -ne 0) { throw "fast-forward to $remoteRef failed: $($merge.Output)" }
            $result.pulled += "$remote@$remoteSha"
            $result.changed = $true
            Write-Log "Fast-forwarded from $remoteRef ($remoteSha)"
            continue
        }
        $remoteAncestor = Invoke-Git @('merge-base', '--is-ancestor', $remoteRef, 'HEAD')
        if ($remoteAncestor.Code -ne 0) {
            $rebase = Invoke-Git @('rebase', $remoteRef)
            if ($rebase.Code -ne 0) {
                [void](Invoke-Git @('rebase', '--abort'))
                throw "Diverged from $remoteRef and rebase conflicted; left working tree unchanged"
            }
            $result.pulled += "rebase:$remote@$remoteSha"
            $result.changed = $true
            Write-Log "Rebased local commits onto $remoteRef ($remoteSha)"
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
                $msg = "dsh-sync: rebuild generated extension $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
                $commit = Invoke-Git @('commit', '-m', $msg)
                if ($commit.Code -ne 0) { throw "git commit (rebuild) failed: $($commit.Output)" }
                Write-Log "Committed regenerated build: $msg"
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
        if ($ruleCode -ne 0) { throw "Global DSH rule update failed: $ruleText" }
        $result.globalRule = $ruleText
        Write-Log "Global DSH rule: $ruleText"
    } else {
        $result.globalRule = 'rule script not found'
        Write-Log 'WARN: tools/apply-dsh-rule.ps1 not found; global DSH rule was not refreshed'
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
                    throw "Refusing non-fast-forward push to $remote; remote has commits not integrated locally"
                }
            }
            $push = Invoke-Git @('push', $remote, "HEAD:refs/heads/$branch")
            if ($push.Code -ne 0) { throw "Push to $remote failed: $($push.Output)" }
            $result.pushed += $remote
            Write-Log "Pushed $remote $($head.Substring(0, [Math]::Min(12, $head.Length)))"
        }
    }

    $result.commit = (Invoke-Git @('rev-parse', 'HEAD')).Output
    $infoPath = Join-Path $RepoRoot 'extension\build-info.json'
    if (Test-Path -LiteralPath $infoPath) {
        try { $result.buildId = (Get-Content -Raw -Encoding UTF8 -LiteralPath $infoPath | ConvertFrom-Json).buildId } catch { }
    }
    $result.ok = $true
    $exitCode = 0
    Write-Log "Sync complete: commit=$($result.commit.Substring(0, [Math]::Min(12, $result.commit.Length))) pushed=$($result.pushed -join ',')"
} catch {
    if ($_.Exception.Message -like 'DSH_SYNC_SKIP::*') {
        $result.skipped = $_.Exception.Message.Replace('DSH_SYNC_SKIP::', '')
        $result.ok = $true
        $exitCode = 0
        Write-Log 'Sync skipped this run: local edits are still settling (45s quiet period); retry later or run with -CommitNow.'
    } else {
        $result.error = $_.Exception.Message
        Write-Log "ERROR: $($result.error)"
        $exitCode = 1
    }
} finally {
    if ($lockAcquired) { Remove-Item -LiteralPath $lockFile -Force -ErrorAction SilentlyContinue }
    $result.timestamp = (Get-Date).ToString('o')
    Write-Status $result
}
exit $exitCode
