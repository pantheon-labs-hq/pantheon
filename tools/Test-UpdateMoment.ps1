<#
Checks when Pantheon may install its own update and start again while Warframe runs (2026-12-26): only between missions, and
without taking the focus (helper/Pantheon.Helper.psm1: Test-PantheonUpdateMoment, Get-PantheonQuietStart,
Start-PantheonLauncherAgain). Runs in Windows PowerShell 5.1 (called by tools/Test-Pantheon.ps1) and on Linux with
PowerShell 7 (tools/test-cloud.sh updates).
Made-up states only: no game is looked for, nothing is installed and no launcher is started (what would be is caught here).
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-moment-' + [guid]::NewGuid().ToString('N'))
$kept = @{ PANTHEON_HOME = $env:PANTHEON_HOME; PANTHEON_CONFIG = $env:PANTHEON_CONFIG; PANTHEON_QUIET_START = $env:PANTHEON_QUIET_START }
$env:PANTHEON_HOME = $scratch; $env:PANTHEON_CONFIG = Join-Path $scratch 'config'
$script:umRun = 0; $script:umBad = 0
function Test-Moment([string]$Name, [scriptblock]$Body) {
    $script:umRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:umBad++; Write-Output "FAIL $Name$said" }
}
try {
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $helper = Get-Module Pantheon.Helper
    $now = [long]1800000000000
    # A state on the ship for five minutes, ten minutes after a mission; $Set changes it.
    $state = {
        param([scriptblock]$Set = {})
        $live = @{ offset = 100L; fileLength = 100L; tradeOpen = $false; portau = $null
            activity = @{ kind = 'hub'; name = 'Your ship'; state = 'playing'; startedAt = $now - 300000; endedAt = 0L }
            previous = @{ kind = 'mission'; state = 'ended'; endedAt = $now - 600000 } }
        $s = [pscustomobject]@{ Live = $live; AccountJob = $null; SiteBrowser = $null; Window = $null }
        . $Set
        $s
    }
    $may = { param([scriptblock]$Set = {}, $Runs = $true, $Idle = 0) $s = & $state $Set; & $helper { param($s, $r, $n, $i) Test-PantheonUpdateMoment -State $s -GameRuns $r -NowMs $n -IdleMs $i } $s $Runs $now $Idle }

    Test-Moment 'an update goes in on the ship or in a hub, and with Warframe closed when Pantheon''s window is not the one in use' {
        (& $may) -and (& $may { $live.activity.name = 'Cetus' }) -and (& $may { $live.previous = $null }) -and (& $may { $s.Live = $null; $s.Window = @{ Box = @{ Front = $false } } } $false) -and
            (& $may { $live.activity.kind = 'mission'; $s.Window = @{ Box = @{ Front = $false; Hidden = $true } } } $false) }
    # (2026-12-27, a real update closed the window its player was working in, with Warframe closed)
    Test-Moment 'with Warframe closed, not while Pantheon is used: its window in front, its site browser open, or in the browser, until nobody has touched the PC for 5 minutes; and never during an import' {
        $front = { $s.Window = @{ Box = @{ Front = $true } } }; $sites = { $s.Window = @{ Box = @{ Front = $false } }; $s.SiteBrowser = @{ Box = @{} } }
        @($front, $sites, {} | Where-Object { (& $may $_ $false 0) -or (& $may $_ $false 299000) -or -not (& $may $_ $false 300000) }).Count -eq 0 -and
            -not (& $may $front $false -1) -and -not (& $may $sites $false -1) -and (& $may {} $false -1) -and
            -not (& $may { $s.Window = @{ Box = @{ Front = $false } }; $s.AccountJob = @{ Handle = @{ IsCompleted = $false } } } $false 900000) }
    Test-Moment 'never during a mission: loading, played, or over with its results still up' {
        @('loading', 'playing', 'ended' | Where-Object { $mode = $_; & $may { $live.activity.kind = 'mission'; $live.activity.state = $mode } }).Count -eq 0 }
    Test-Moment 'never where the log does not say: live reading off, no place known yet, or the log not read to its end' {
        -not (& $may { $s.Live = $null }) -and -not (& $may { $live.activity = $null }) -and -not (& $may { $live.fileLength = 101L }) }
    Test-Moment 'not in the first 45 s on the ship, nor in the 2 minutes after a mission' {
        -not (& $may { $live.activity.startedAt = $now - 44000 }) -and (& $may { $live.activity.startedAt = $now - 46000 }) -and
            -not (& $may { $live.previous.endedAt = $now - 119000 }) -and (& $may { $live.previous.endedAt = $now - 121000 }) }
    Test-Moment 'not on the way to a hub, in the Simulacrum, in a trade, in a game of Portau, or during an import' {
        -not (& $may { $live.activity.state = 'loading' }) -and -not (& $may { $live.activity.name = 'Simulacrum' }) -and -not (& $may { $live.tradeOpen = $true }) -and
            -not (& $may { $live.portau = [pscustomobject]@{ on = $true } }) -and -not (& $may { $s.AccountJob = @{ Handle = @{ IsCompleted = $false } } }) }
    Test-Moment 'not while Pantheon''s own window or its site browser is in use' {
        -not (& $may { $s.Window = @{ Box = @{ Front = $true } } }) -and (& $may { $s.Window = @{ Box = @{ Front = $false } } }) -and -not (& $may { $s.SiteBrowser = @{ Box = @{} } }) }

    $how = { param($Hidden, $Runs, $Front) $w = $(if ($null -ne $Hidden) { @{ Box = @{ Hidden = $Hidden; Front = [bool]$Front } } }); & $helper { param($w, $r) Get-PantheonQuietStart -State ([pscustomobject]@{ Window = $w }) -GameRuns $r } $w $Runs }
    Test-Moment 'beside the game an open window comes back quietly and one put away stays so; the same with no game, except when Pantheon''s window is the one in use or it runs in the browser' {
        (& $how $false $true) -ceq 'shown' -and (& $how $true $true) -ceq 'hidden' -and (& $how $null $true) -ceq 'hidden' -and (& $how $false $false) -ceq 'shown' -and (& $how $true $false) -ceq 'hidden' -and (& $how $false $false $true) -ceq '' -and (& $how $null $false) -ceq '' }
    # Both ways to start are caught inside the module: what each was given, and the word it would pass on.
    & $helper {
        $script:umSaw = $null
        function script:Start-Process { param($FilePath, $WorkingDirectory, $WindowStyle) $script:umSaw = "$FilePath|$WindowStyle|$env:PANTHEON_QUIET_START" }
        function script:New-Object { param($ComObject) [pscustomobject]@{} | Add-Member -MemberType ScriptMethod -Name Run -Value { param($what, $how, $wait) $script:umSaw = "$what|$how|$wait|$env:PANTHEON_QUIET_START"; 0 } -PassThru }
    }
    $start = { param($q) & $helper { param($q) Start-PantheonLauncherAgain -Launcher 'made-up.cmd' -Folder 'x' -Quiet $q; $script:umSaw } $q }
    Test-Moment 'every start after an update is minimized, never hidden; a quiet one without the focus, and it passes its word on to that start alone' {
        (& $start 'shown') -ceq '"made-up.cmd"|7|False|shown' -and -not $env:PANTHEON_QUIET_START -and (& $start '') -ceq 'made-up.cmd|Minimized|' }
} catch {
    $script:umBad++; $script:umRun++
    Write-Output ('FAIL the checks stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    foreach ($k in $kept.Keys) { [Environment]::SetEnvironmentVariable($k, $kept[$k]) }
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:umRun) checks, $($script:umBad) failed"
exit [int][bool]$script:umBad
