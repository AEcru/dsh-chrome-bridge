#requires -Version 5.1
<#
.SYNOPSIS
    Shared definition and helpers for the DSH Chrome Bridge sync scheduled task.

.DESCRIPTION
    Dot-source this file from install.ps1, sync.ps1 and status.ps1.

    Automatic Git sync runs twice a day at local wall-clock times 08:00 and
    20:00. Update-DshSyncScheduleIfNeeded keeps an already-installed task
    aligned with this definition, so machines that pull a newer repository
    version adopt a changed cadence on their next sync run without rerunning
    the installer. It never creates, deletes or re-enables a task. Manual runs
    of tools/sync.ps1 are always allowed at any time.
#>

function Get-DshSyncScheduleTimes {
    # Daily local times in 24-hour HH:mm format. Single source of truth.
    return @('08:00', '20:00')
}

function New-DshSyncTaskTrigger {
    param([Parameter(Mandatory = $true)][string]$Time)

    $at = [datetime]::Today.Add([TimeSpan]::Parse($Time, [Globalization.CultureInfo]::InvariantCulture))
    return New-ScheduledTaskTrigger -Daily -At $at
}

function ConvertTo-DshSyncTriggerTime {
    param([string]$StartBoundary)

    if (-not $StartBoundary) { return $null }
    try {
        $dto = [DateTimeOffset]::Parse($StartBoundary, [Globalization.CultureInfo]::InvariantCulture)
        return $dto.ToLocalTime().ToString('HH:mm', [Globalization.CultureInfo]::InvariantCulture)
    } catch {
        return $null
    }
}

function Get-DshSyncScheduleState {
    [CmdletBinding()]
    param([string]$TaskName = 'DSH Chrome Bridge Sync')

    $expected = @(Get-DshSyncScheduleTimes)
    $state = [ordered]@{
        taskName = $TaskName
        registered = $false
        disabled = $false
        expectedTimes = $expected
        actual = @()
        matches = $false
        state = 'missing'
    }

    try {
        $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction Stop
    } catch {
        return [pscustomobject]$state
    }
    $state.registered = $true
    if ([string]$task.State -eq 'Disabled') { $state.disabled = $true }

    $actual = New-Object System.Collections.Generic.List[string]
    $qualifiedTimes = New-Object System.Collections.Generic.List[string]
    $triggerList = @($task.Triggers | Where-Object { $null -ne $_ })
    foreach ($trigger in $triggerList) {
        $class = [string]$trigger.CimClass.CimClassName
        $time = ConvertTo-DshSyncTriggerTime -StartBoundary ([string]$trigger.StartBoundary)

        $interval = ''
        $duration = ''
        if ($null -ne $trigger.Repetition) {
            $interval = [string]$trigger.Repetition.Interval
            $duration = [string]$trigger.Repetition.Duration
        }
        $hasRepetition = [bool]($interval -or $duration)
        $enabled = ($trigger.Enabled -ne $false)

        $kind = ($class -replace '^MSFT_Task', '' -replace 'Trigger$', '').ToLowerInvariant()
        $kindLabel = switch ($kind) {
            'daily' { '每日' }
            'weekly' { '每周' }
            'time' { '定时' }
            'logon' { '登录时' }
            default { $kind }
        }
        $descriptor = if ($time) { "$kindLabel $time" } else { $kindLabel }
        if ($interval) { $descriptor += " 重复间隔=$interval" }
        if (-not $enabled) { $descriptor += '（已禁用）' }
        $actual.Add($descriptor)

        $plainDaily = ($class -eq 'MSFT_TaskDailyTrigger') -and $enabled -and
            ([int]$trigger.DaysInterval -eq 1) -and $time -and
            (-not $hasRepetition) -and
            (-not ([string]$trigger.RandomDelay)) -and
            (-not ([string]$trigger.EndBoundary))
        if ($plainDaily -and ($expected -contains $time)) {
            $qualifiedTimes.Add($time)
        }
    }
    $state.actual = @($actual)

    $unique = @($qualifiedTimes | Sort-Object -Unique)
    $expectedSorted = @($expected | Sort-Object -Unique)
    $state.matches = (-not $state.disabled) -and
        ($triggerList.Count -eq $expected.Count) -and
        ($qualifiedTimes.Count -eq $expected.Count) -and
        (($unique -join '|') -ceq ($expectedSorted -join '|'))
    if ($state.disabled) { $state.state = 'disabled' }
    elseif ($state.matches) { $state.state = 'current' }
    else { $state.state = 'drifted' }
    return [pscustomobject]$state
}

function Update-DshSyncScheduleIfNeeded {
    [CmdletBinding()]
    param([string]$TaskName = 'DSH Chrome Bridge Sync')

    $before = Get-DshSyncScheduleState -TaskName $TaskName
    if (-not $before.registered) { return 'not-registered' }
    if ($before.disabled) { return 'disabled' }
    if ($before.matches) { return 'unchanged' }

    $triggers = @(Get-DshSyncScheduleTimes | ForEach-Object { New-DshSyncTaskTrigger -Time $_ })
    [void](Set-ScheduledTask -TaskName $TaskName -Trigger $triggers -ErrorAction Stop)
    $after = Get-DshSyncScheduleState -TaskName $TaskName
    if (-not $after.matches) {
        throw '更新后计划任务触发器仍与预期的每日计划不匹配'
    }
    return 'updated'
}

function Register-DshSyncTask {
    [CmdletBinding()]
    param(
        [string]$TaskName = 'DSH Chrome Bridge Sync',
        [Parameter(Mandatory = $true)][string]$SyncScript
    )

    $psExe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $SyncScript + '"'
    $action = New-ScheduledTaskAction -Execute $psExe -Argument $arguments
    $triggers = @(Get-DshSyncScheduleTimes | ForEach-Object { New-DshSyncTaskTrigger -Time $_ })
    [void](Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Force -ErrorAction Stop)
    $state = Get-DshSyncScheduleState -TaskName $TaskName
    if (-not $state.matches) {
        throw '计划任务已注册，但其触发器与预期的每日计划不匹配'
    }
    return $state
}
