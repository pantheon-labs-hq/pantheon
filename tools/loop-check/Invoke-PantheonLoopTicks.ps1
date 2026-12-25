# The helper's loop in this fresh process (started by Test-PantheonLoop.ps1 with a made-up HOME): round 1 is the check (3
# quiet passes, every live setting on); then, for the cost, the old live step (32892501) and the new one in turns, 6
# passes each, and the bare cost of the tries.
# (2026-12-23, Forseti) Never run by hand: it refuses to start, before it reads or writes anything, unless the
# environment is a test run's on made-up folders, its own port and a made-up log (Test-PantheonLoopGuard.ps1); it ends
# by itself after -MaxSeconds and as soon as the process that started it is gone. -GuardOnly: the guard alone (its check).
param(
    [Parameter(Mandatory = $true)][string]$Root,
    [Parameter(Mandatory = $true)][string]$Out,
    [string]$OldLiveWatch = 'none',
    [int]$ParentPid = 0,
    [long]$ParentStartTicks = 0,
    [int]$MaxSeconds = 300,
    [switch]$GuardOnly
)
Set-StrictMode -Version 2.0   # (the lead) the check's own code under StrictMode too (each helper module sets its own)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Test-PantheonLoopGuard.ps1')
$problems = @(Get-PantheonLoopGuardProblems -Out $Out)
if ($problems.Count) { [Console]::Error.WriteLine('Not started: ' + ($problems -join '; ')); exit 2 }
if ($GuardOnly) { exit 0 }
$ErrorActionPreference = 'Continue'

# The watchdog: this process ends after MaxSeconds, and as soon as its parent is gone (checked by its id and start time,
# so a new process given the same id does not count).
$dog = [powershell]::Create()
[void]$dog.AddScript({
    param([int]$ParentPid, [long]$ParentStartTicks, [int]$MaxSeconds)
    $until = [DateTime]::UtcNow.AddSeconds($MaxSeconds)
    while ([DateTime]::UtcNow -lt $until) {
        if ($ParentPid -gt 0) {
            $alive = $false
            try { $pp = [Diagnostics.Process]::GetProcessById($ParentPid); $alive = (-not $pp.HasExited) -and ($ParentStartTicks -eq 0 -or $pp.StartTime.ToUniversalTime().Ticks -eq $ParentStartTicks) } catch { }
            if (-not $alive) { [Environment]::Exit(4) }
        }
        Start-Sleep -Milliseconds 1000
    }
    [Environment]::Exit(3)
}).AddArgument($ParentPid).AddArgument($ParentStartTicks).AddArgument($MaxSeconds)
[void]$dog.BeginInvoke()

Import-Module (Join-Path $Root 'helper\Pantheon.Helper.psm1') -Force -WarningAction SilentlyContinue 6>$null 3>$null
$h = @(Get-Module Pantheon.Helper -All)[0]
# (2026-12-23) No overlay form can be shown: every step that starts the overlay returns first without a game window
# (and none is ever found, below), the relic screen's needs a picture of it and the Portau panel a table read off one.
# Still, here the overlay's start is a stand-in that refuses, so an ask for a form is a failed step, never a form.
& $h { param($p) . $p } (Join-Path $PSScriptRoot 'Stop-PantheonLoopOverlay.ps1')
$st = Get-PantheonSettings
foreach ($d in @($st.DataRoot, $st.ConfigRoot)) { [void](New-Item -ItemType Directory $d -Force) }
# every live setting on; the watches that ask other sites off (they are not the live steps)
Save-PantheonUserSettings -Settings $st -Changes @{ eelog = 'on'; liveScreen = 'on'; liveExtras = 'on'; liveOverlay = 'on'; liveTrail = 'on'; liveTrailBand = 'on'; liveVendorPrices = 'on'
    ownWindow = 'off'; news = 'off'; videos = 'off'; deCheck = 'off'; deFill = 'off'; alecaframe = 'off'; newsBrowser = 'off'; keepRunning = 'off' }
# No game window is ever found: the screen steps run up to "no window", nothing is pictured, and the owner's game,
# if it runs, is never looked at.
[void](& $h { Import-PantheonLiveVision })
[Pantheon.Vision]::GameClassPrefix = 'NoSuchGameWindow-MadeUp-'
$run = { param([string]$tag, [int]$ticks)
    $env:PANTHEON_TEST_TICKS = [string]$ticks; $env:PANTHEON_TEST_STEP_ERRORS = "$Out.$tag.json"
    [void](Start-PantheonHelper 6>&1 | ForEach-Object { [IO.File]::AppendAllText("$Out.$tag.out.txt", [string]$_ + "`r`n") }) }
# round 1: the check
$e0 = $global:Error.Count
& $run 'check' 3
$new = @($global:Error | Select-Object -First ($global:Error.Count - $e0) | ForEach-Object {
    [ordered]@{ type = $_.GetType().FullName; text = ([string]$_).Substring(0, [math]::Min(300, ([string]$_).Length)); stack = $(if ($_ -is [Management.Automation.ErrorRecord]) { [string]$_.ScriptStackTrace } elseif ($_ -is [Exception]) { [string]$_.StackTrace } else { '' }); message = $(if ($_ -is [Management.Automation.ErrorRecord]) { [string]$_.Exception.Message } else { '' }); at = $(if ($_.InvocationInfo) { [string]$_.InvocationInfo.ScriptName + ':' + $_.InvocationInfo.ScriptLineNumber } else { '' }) } })
[IO.File]::WriteAllText("$Out.errors.json", (ConvertTo-Json -Depth 4 -InputObject @($new)))
# the cost: old and new live step in turns, in this process
if ($OldLiveWatch -ne 'none' -and (Test-Path -LiteralPath $OldLiveWatch)) {
    $oldText = [IO.File]::ReadAllText($OldLiveWatch) -replace '^function Update-PantheonLiveWatch', 'function script:Update-PantheonLiveWatch'
    $newText = (& $h { ${function:Update-PantheonLiveWatch}.ToString() })
    $newText = "function script:Update-PantheonLiveWatch {`n$newText`n}"
    foreach ($r in @('old1', 'new1', 'old2', 'new2')) {
        # each kept in a file of its own and read in the module's scope (no text made into code: the 2026-12-15 rule)
        $fnFile = "$Out.$r.ps1"; [IO.File]::WriteAllText($fnFile, $(if ($r -like 'old*') { $oldText } else { $newText }))
        & $h { param($p) . $p } $fnFile
        & $run $r 6
    }
}
# the bare cost of a try around a step that does not fail: 20 steps, 5000 times
$f = { param($x) $x }
$sw = [Diagnostics.Stopwatch]::StartNew(); for ($i = 0; $i -lt 5000; $i++) { for ($k = 0; $k -lt 20; $k++) { [void](& $f $k) } }; $bare = $sw.Elapsed.TotalMilliseconds
$sw.Restart(); for ($i = 0; $i -lt 5000; $i++) { for ($k = 0; $k -lt 20; $k++) { try { [void](& $f $k) } catch { } } }; $tried = $sw.Elapsed.TotalMilliseconds
[IO.File]::WriteAllText("$Out.tries.json", (ConvertTo-Json -InputObject ([ordered]@{ bareMsPer20 = [math]::Round($bare / 5000, 4); triedMsPer20 = [math]::Round($tried / 5000, 4) })))
exit 0
