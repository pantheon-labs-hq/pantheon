# The helper loop's own check (the lead, 2026-12-23): a fresh process, a made-up HOME, every live setting on, one log
# line of each kind, 3 quiet passes; nothing new in $Error and no failed step beyond the named deliberate catches.
# (2026-12-23, Forseti) Root and Scratch must be given; it sets a test run's environment and checks it (the same check as the
# child, Test-PantheonLoopGuard.ps1) before it writes, starts or deletes anything, and refuses a scratch folder in or
# around the player's own Pantheon folders.
param(
    [Parameter(Mandatory = $true)][string]$Root,
    [Parameter(Mandatory = $true)][string]$Scratch,
    [switch]$Cost   # also the old live step (32892501) and the new one in turns (needs git)
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Test-PantheonLoopGuard.ps1')
$home0 = Join-Path ([IO.Path]::GetFullPath($Scratch)) 'loopcheck'
$log = Join-Path $home0 'EE.log'
$extra = @(
    '1300.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Madeup Node (Madeup)',
    '1300.001 Script [Info]: ThemedSquadOverlay.lua: Host loading {"difficulty":0.5,"name":"SolNode177"} with MissionInfo:',
    'info={', '    missionType=MT_DEFENSE', '    location=SolNode177', '}', '',
    '1310.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/GrineerGalleonDefense/MadeUpTile.lp(4294967295) finished loading resources, connect mode=0',
    '1311.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location SolNode177',
    '1315.000 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED',
    '1320.000 Net [Info]: AddSquadMember: SquadMateName, mm=0123456789ABCDEF01234567, squadCount=2',
    '1330.000 Script [Info]: Starting dialogue MadeupKeeperVendor',
    '1330.500 Script [Info]: ThemedDetailedPurchaseDialog.lua: DBG: HudVis 2',
    '1330.600 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/Types/Madeup/Shard',
    '1331.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: DBG: HudVis 1',
    '1340.000 Sys [Info]: Subscribing for /Lotus/Interface/ProjectionRewardChoice.swf')
$pcFacts = Join-Path $home0 'pc-facts.json'
$pcFactsText = '{ "gpu": "Madeup GPU", "gpuGb": 8, "gpuFreeGb": 6, "ramGb": 16, "diskGb": 200 }'
$writeLog = { [IO.File]::WriteAllText($log, [IO.File]::ReadAllText((Join-Path $Root 'tests\fixtures\eelog\EE.log')).TrimEnd() + "`n" + ($extra -join "`n") + "`n"); [IO.File]::WriteAllText($pcFacts, $pcFactsText) }
# a port of its own: free now (a taken one would make the helper signal the helper on it to open)
$port = 0
$ErrorActionPreference = 'Continue'
foreach ($try in 1..40) { $c = 47950 + (Get-Random -Maximum 40); $l = $null; try { $l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $c); $l.Start(); $l.Stop(); $port = $c; break } catch { } }
$ErrorActionPreference = 'Stop'
if (-not $port) { throw 'no free port' }
$envs = @{ PANTHEON_TEST = '1'; PANTHEON_TEST_TICKS = '3'; PANTHEON_TEST_STEP_ERRORS = (Join-Path $home0 'steps.json')
    PANTHEON_HOME = (Join-Path $home0 'data'); PANTHEON_CONFIG = (Join-Path $home0 'config'); PANTHEON_EELOG = $log; PANTHEON_EELOG_EVERY_MS = '0'
    PANTHEON_PORT = [string]$port; PANTHEON_NO_BROWSER = '1'; PANTHEON_NO_TRAY = '1'; PANTHEON_WATCH = 'off'; PANTHEON_UPDATER = 'off'; PANTHEON_APPUPDATE = 'off'
    PANTHEON_NEWS_AUTO = '0'; PANTHEON_VIDEOS_AUTO = '0'; PANTHEON_NO_AUTODATA = '1'; PANTHEON_OLLAMA_EXE = 'none'; PANTHEON_OLLAMA = 'http://127.0.0.1:47993'
    PANTHEON_NTFY = (Join-Path $home0 'ntfy.txt'); PANTHEON_LINK_KEY = "HKCU:\Software\PantheonTest-$port\pantheon"
    PANTHEON_LOCALAPPDATA = (Join-Path $home0 'localappdata'); PANTHEON_WARFRAME_LOGS = (Join-Path $home0 'warframe-logs'); PANTHEON_ALECA_FILE = (Join-Path $home0 'aleca\lastData.dat')
    PANTHEON_PICK_FILE = (Join-Path $home0 'picked\lastData.dat'); PANTHEON_SHORTCUT_DESKTOP = $null; PANTHEON_SHORTCUT_STARTMENU = $null; PANTHEON_SHORTCUT_TASKBAR = $null; PANTHEON_DRYRUN = $null; PANTHEON_TRAY_HIDE = $null
    PANTHEON_DE_DROPS = (Join-Path $Root 'tests\fixtures\de-drops\droptables.html'); PANTHEON_APPUPDATE_SOURCE = $null; PANTHEON_DEBUG = $null
    PANTHEON_RELAY = 'http://127.0.0.1:1'; PANTHEON_WORLDSTATE = (Join-Path $Root 'tests\fixtures\worldstate.sample.json'); PANTHEON_NO_SCREEN = $null
    PANTHEON_PC_FACTS = $pcFacts }
$was = @{}; foreach ($k in $envs.Keys) { $was[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $envs[$k]) }
try {
    $problems = @(Get-PantheonLoopGuardProblems -Out $home0)
    if ($problems.Count) { throw ('Not started: ' + ($problems -join '; ')) }
    Remove-Item $home0 -Recurse -Force -ErrorAction SilentlyContinue; [void](New-Item -ItemType Directory $home0); & $writeLog
    $out = Join-Path $home0 'run'
    $old = Join-Path $home0 'old-livewatch.ps1'
    if ($Cost) {
    $oldSrc = @(git -C $Root show 32892501:helper/Pantheon.Helper.psm1)
    $i0 = [array]::IndexOf($oldSrc, 'function Update-PantheonLiveWatch {'); $i1 = $i0 + 1; while ($i1 -lt $oldSrc.Count -and $oldSrc[$i1] -notmatch '^function ') { $i1++ }
    [IO.File]::WriteAllLines($old, $oldSrc[$i0..($i1 - 1)])
    }
    $p = Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'Invoke-PantheonLoopTicks.ps1'), '-Root', $Root, '-Out', $out, '-OldLiveWatch', $(if ($Cost) { $old } else { 'none' }), '-ParentPid', $PID, '-ParentStartTicks', (Get-Process -Id $PID).StartTime.ToUniversalTime().Ticks, '-MaxSeconds', $(if ($Cost) { 400 } else { 200 })) -WindowStyle Hidden -PassThru
    try { $p.PriorityClass = 'BelowNormal' } catch { }
    # the child ends itself after its MaxSeconds (200, or 400 with -Cost); this waits 20 s longer and ends it by its id
    if (-not $p.WaitForExit($(if ($Cost) { 420000 } else { 220000 }))) { try { $p.Kill() } catch { }; throw ('the loop did not stop in ' + $(if ($Cost) { '7 minutes' } else { '3 minutes 40 s' })) }
    if ($p.ExitCode -eq 2) { throw 'the loop check''s child refused to start' }
} finally { foreach ($k in $was.Keys) { [Environment]::SetEnvironmentVariable($k, $was[$k]) } }
$errs = @(); if (Test-Path "$out.errors.json") { $errs = @([IO.File]::ReadAllText("$out.errors.json") | ConvertFrom-Json | ForEach-Object { $_ } | Where-Object { $_ }) }   # (5.1 gives "[]" as one empty list)
$chk = $null; if (Test-Path "$out.check.json") { $chk = [IO.File]::ReadAllText("$out.check.json") | ConvertFrom-Json }; $steps = @(if ($chk) { $chk.steps | ForEach-Object { $_ } | Where-Object { $_ } })
"errors: $($errs.Count)"; foreach ($e in $errs) { "  [$($e.type)] $($e.text) @ $($e.at)`n    stack: $($e.stack -replace "`r?`n", ' < ')" }
"steps: $($steps.Count)"; foreach ($s in $steps) { "  $($s.step): $($s.message) x$($s.count)" }
"output tail:"; if (Test-Path "$out.check.out.txt") { Get-Content "$out.check.out.txt" -Tail 15 | ForEach-Object { "  $_" } }
try { Remove-Item -LiteralPath "HKCU:\Software\PantheonTest-$port" -Recurse -Force -ErrorAction Stop } catch { }
# the cost of the live step, old and new in turns (ms per pass, over the passes each made)
"cost:"
foreach ($r in @('check', 'old1', 'new1', 'old2', 'new2')) {
    if (-not (Test-Path "$out.$r.json")) { "  ${r}: no data"; continue }
    $j = [IO.File]::ReadAllText("$out.$r.json") | ConvertFrom-Json
    $w = @($j.perf | Where-Object { $_.step -eq 'live (the whole look)' })[0]
    $g = @($j.perf | Where-Object { $_.step -eq 'live: gap since the last look' })[0]
    "  ${r}: whole look n $($w.n), avg $([math]::Round($w.totalMs / [math]::Max(1, $w.n), 1)) ms, max $($w.maxMs) ms"
}
if (Test-Path "$out.tries.json") { "  tries: " + [IO.File]::ReadAllText("$out.tries.json") -replace '\s+', ' ' }
# for the suite: the result as JSON beside the run
[IO.File]::WriteAllText((Join-Path $home0 'result.json'), (ConvertTo-Json -Depth 5 -InputObject ([ordered]@{ ran = (Test-Path "$out.check.json"); errors = @($errs); steps = @($steps) })))
