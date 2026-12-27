<#
Checks that a step of Pantheon that failed is kept in a file (2026-12-26): problems\problems.jsonl in the data folder, and
what happens when the page of Pantheon's own window fails (helper/Pantheon.Helper.psm1: Write-PantheonStepError,
Write-PantheonProblemLine, Write-PantheonProblemsAtStop; helper/Pantheon.Window.psm1: Get-PantheonPageRescue); and what
is no failed step by itself: results that cannot be right (helper/Pantheon.SelfCheck.psm1), stalls of a second or more
(Add-PantheonPerf), and failures that stop nothing (helper/Pantheon.Faults.psm1, Update-PantheonProblemWatch). Runs in
Windows PowerShell 5.1 (called by tools/Test-Pantheon.ps1) and on Linux with PowerShell 7 (tools/test-cloud.sh problems).
Made-up messages only, in a scratch folder: no window is opened and no browser is started.
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-problems-' + [guid]::NewGuid().ToString('N'))
$kept = @{ PANTHEON_HOME = $env:PANTHEON_HOME; PANTHEON_CONFIG = $env:PANTHEON_CONFIG }
$env:PANTHEON_HOME = $scratch; $env:PANTHEON_CONFIG = Join-Path $scratch 'config'
$script:pbRun = 0; $script:pbBad = 0
function Test-Problem([string]$Name, [scriptblock]$Body) {
    $script:pbRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:pbBad++; Write-Output "FAIL $Name$said" }
}
try {
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    Import-Module (Join-Path $repo 'helper/Pantheon.Window.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $helper = Get-Module Pantheon.Helper
    $file = Join-Path (Join-Path $scratch 'problems') 'problems.jsonl'
    $lines = { @(if ([IO.File]::Exists($file)) { [IO.File]::ReadAllLines($file) | ForEach-Object { $_ | ConvertFrom-Json } }) }
    $state = [pscustomobject]@{ Settings = [pscustomobject]@{ DataRoot = $scratch }; Window = $null; Tray = $null; ShowEvent = $null }
    $fail = { param($step, $text, [switch]$Quiet) & $helper { param($s, $a, $b, $q) Write-PantheonStepError -State $s -Step $a -Err $b -Quiet:$q } $state $step $text ([bool]$Quiet) 6>&1 }

    Test-Problem 'a failed step is one line in the file, however often it comes, and one line in the log' {
        $said = @(1..40 | ForEach-Object { & $fail 'Madeup step' "took $_ ms" })
        $l = @(& $lines)
        $said.Count -eq 1 -and $l.Count -eq 1 -and $l[0].step -ceq 'Madeup step' -and $l[0].problem -ceq 'took 1 ms' -and $l[0].count -eq 1 -and $l[0].at -gt 1700000000000 }
    Test-Problem 'ten minutes on it is written again with its count' {
        @($state.StepErrors.Values)[0].writtenAt -= 700000
        [void](& $fail 'Madeup step' 'took 99 ms')
        $l = @(& $lines); $l.Count -eq 2 -and $l[1].count -eq 41 }
    Test-Problem 'a step its caller tells of itself goes to the file only' {
        $said = @(& $fail 'Request /api/madeup' 'Madeup fault' -Quiet)
        $said.Count -eq 0 -and @(& $lines)[-1].step -ceq 'Request /api/madeup' }
    Test-Problem 'the player''s folder name and account codes are not kept, and a long message is cut' {
        [void](& $fail 'Madeup path' ("Access to 'C:\Users\Madeup Tenno\AppData\Local\Pantheon\accounts\" + ('0a1b2c3d' * 8) + "\meta.json' is denied. " + ('x ' * 600)))
        $l = @(& $lines)[-1].problem
        $l -notmatch 'Madeup Tenno|0a1b2c3d' -and $l.StartsWith("Access to 'C:\Users\...\AppData\Local\Pantheon\accounts\<code>\meta.json' is denied.") -and $l.Length -eq 500 }
    Test-Problem 'a line says the version, the side, the error''s type and the file and line, without folders' {
        try { & $helper { [void][int]::Parse('madeup') } } catch { $rec = $_ }
        [void](& $fail 'Madeup parse' $rec)
        $l = @(& $lines)[-1]
        $l.version -match '^\d+\.\d+' -and $l.from -ceq 'helper' -and $l.type -ceq 'System.FormatException' -and $l.where -match '^Test-Problems\.ps1:\d+$' -and $l.stack -match 'Test-Problems\.ps1:\d+' -and $l.stack -notmatch '[\\/]' }
    Test-Problem 'the stop writes the counts still open, then itself' {
        1..5 | ForEach-Object { [void](& $fail 'Madeup step' 'took 7 ms') }
        $before = @(& $lines).Count
        & $helper { param($s) Write-PantheonProblemsAtStop -State $s } $state
        $l = @(& $lines); $l.Count -eq $before + 2 -and $l[-2].step -ceq 'Madeup step' -and $l[-2].count -eq 46 -and $l[-1].step -ceq 'Pantheon stopped' }
    Test-Problem 'a file held by another program loses the line, never the step' {
        $hold = [IO.File]::Open($file, 'Open', 'ReadWrite', 'None')
        try { [void](& $fail 'Madeup other step' 'held') } finally { $hold.Dispose() }
        $state.StepErrors.Count -eq 5 }

    Test-Problem 'a page whose process ended is loaded again three times in ten minutes, not a fourth; later again' {
        $now = [long]1800000000000; $past = @(); $acts = @()
        foreach ($i in 0, 1, 2, 3, 20) { $r = Get-PantheonPageRescue -Kind 'RenderProcessExited' -PastMs $past -NowMs ($now + $i * 60000); $past = @($r.past); $acts += $(if ($r.act) { $r.act } else { 'left' }) }
        ($acts -join ',') -ceq 'reload,reload,reload,left,reload' }
    Test-Problem 'the browser''s own end ends the window; a page that hangs and a helper process are left alone' {
        (Get-PantheonPageRescue -Kind 'BrowserProcessExited' -NowMs 1).act -ceq 'end' -and @('RenderProcessUnresponsive', 'GpuProcessExited', 'UtilityProcessExited' | Where-Object { (Get-PantheonPageRescue -Kind $_ -NowMs 1).act }).Count -eq 0 }
    Test-Problem 'what the window noted of its page is kept with the failed steps, each once' {
        $faults = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)); [void]$faults.Add('RenderProcessExited (Crashed, 5): the page is loaded again')
        $state.Window = @{ Box = @{ PageFaults = $faults; PlaceChanged = $false; ZoomUser = 0; Closed = $false; Ended = $false } }
        [void](& $helper { param($s) Update-PantheonWindowState -State $s } $state 6>&1)
        $faults.Count -eq 0 -and @(& $lines)[-1].step -ceq 'Pantheon''s page' -and @(& $lines)[-1].problem -like 'RenderProcessExited*' -and @(& $lines)[-1].from -ceq 'page' }
    Test-Problem 'a file past 2 MB loses its older half, whole lines only' {
        [IO.File]::WriteAllText($file, (('{"step":"' + ('m' * 990) + '"}' + "`n") * 2200))
        & $helper { param($s) Write-PantheonProblemLine -Settings $s -Step 'Madeup last' } $state.Settings
        $l = @(& $lines); $l.Count -gt 1000 -and $l.Count -lt 1200 -and $l[-1].step -ceq 'Madeup last' }

    Test-Problem 'a trail of one point stays one point, and the trail code sets it without unrolling' {
        $one = New-Object 'System.Collections.Generic.List[double[]]'; $one.Add([double[]](1, 2, 3)); $box = @{}
        if ($true) { $box.Recent = $one.ToArray() }
        @($box.Recent).Count -eq 1 -and [IO.File]::ReadAllText((Join-Path $repo 'helper/Pantheon.Trail.psm1')) -notmatch '\.Recent = \$\(' }
    Test-Problem 'a live service that never answers holds nobody: kept or empty at once, then the reason' {
        Import-Module (Join-Path $repo 'helper/Pantheon.Oracle.psm1') -Force
        & (Get-Module Pantheon.Oracle) { $script:OracleTimeoutSec = 2 }
        $hung = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback, 0); $hung.Start()
        $was = $env:PANTHEON_ORACLE; $env:PANTHEON_ORACLE = 'http://127.0.0.1:' + $hung.LocalEndpoint.Port
        try {
            $set = $state.Settings; $t0 = [long]1800000000000
            $w = [Diagnostics.Stopwatch]::StartNew(); $a = Get-PantheonOracle -Settings $set -NowMs $t0 -Setting 'on' -Background; $first = $w.ElapsedMilliseconds
            $b = $a; while ($b.asking -and $w.ElapsedMilliseconds -lt 30000) { Start-Sleep -Milliseconds 200; $b = Get-PantheonOracle -Settings $set -NowMs ($t0 + 1) -Setting 'on' -Background }
            $script:pbSaid = "first $first ms, $($b.problem)"
            $a.asking -and $first -lt 1500 -and -not $b.asking -and $b.problem -like 'browse.wf did not answer*'
        } finally { $env:PANTHEON_ORACLE = $was; $hung.Stop() } }
    Test-Problem 'an answer that comes later is taken by the next ask, and kept' {
        $l = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback, 0); $l.Start(); $port = $l.LocalEndpoint.Port
        $srv = [powershell]::Create(); [void]$srv.AddScript({ param($L)
            foreach ($n in 1, 2) { $c = $L.AcceptTcpClient(); $s = $c.GetStream(); $buf = New-Object byte[] 4096; $got = $s.Read($buf, 0, 4096); $ask = [Text.Encoding]::ASCII.GetString($buf, 0, $got)
                $body = $(if ($ask -match 'invasions') { '{"activation":1,"expiry":1795778100,"invasions":[{"id":"6b07580a63b1d37e06142ec9","node":"SolNode68","ally":"FC_CORPUS","allyPay":[],"missions":["Spy","Rescue"]}]}' } else { '{"expiry":0,"rot":"A","vaultRot":"B","zarimanFaction":"FC_CORPUS","bounties":{}}' })
                $out = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: application/json`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n$body"); $s.Write($out, 0, $out.Length); $s.Flush(); $c.Close() } }).AddArgument($l); $h = $srv.BeginInvoke()
        $was = $env:PANTHEON_ORACLE; $env:PANTHEON_ORACLE = "http://127.0.0.1:$port"
        try {
            $set = $state.Settings; $t1 = [long]1800009000000; $w = [Diagnostics.Stopwatch]::StartNew()
            $b = Get-PantheonOracle -Settings $set -NowMs $t1 -Setting 'on' -Background; $asked = $b.asking
            while ($b.asking -and $w.ElapsedMilliseconds -lt 30000) { Start-Sleep -Milliseconds 100; $b = Get-PantheonOracle -Settings $set -NowMs ($t1 + 1) -Setting 'on' -Background }
            $asked -and -not $b.asking -and $b.problem -ceq '' -and @($b.invasions).Count -eq 1 -and $b.invasions[0].node -ceq 'SolNode68' -and $b.fetchedAt.bounties -gt 0
        } finally { $env:PANTHEON_ORACLE = $was; $l.Stop(); $srv.Dispose() } }
    # (2026-12-26) Stalls: a step of a second or more, with the step it was in.
    $state = [pscustomobject]@{ Settings = $state.Settings; Window = $null; Perf = $null; StepErrors = $null; NewsJob = $null; VideosJob = $null; DataJob = $null; ShopJob = $null; LedgerJob = $null; EeJob = $null }
    Remove-Item -LiteralPath $file
    $perf = { param($name, $ms, $slow = 250) [void](& $helper { param($s, $n, $m, $l) Add-PantheonPerf -State $s -Name $n -Ms $m -SlowMs $l } $state $name $ms $slow 6>&1) }
    Test-Problem 'a step that takes a second or more is kept as a stall: the step, a fixed sentence, its time under detail' {
        & $perf 'madeup step' 999; $none = @(& $lines).Count; & $perf 'madeup step' 1400; & $perf 'madeup step' 2500
        $l = @(& $lines)
        $none -eq 0 -and $l.Count -eq 1 -and $l[0].type -ceq 'Pantheon.Stall' -and $l[0].step -ceq 'madeup step' -and $l[0].problem -ceq 'Pantheon stalled for over a second' -and $l[0].detail -like '1400 ms*' -and @($state.StepErrors.Values)[0].about.detail -like '2500 ms*' }
    Test-Problem 'waiting, a figure that is no time, a request''s wait, a part counted twice and a PC that slept are no stalls' {
        & $perf 'between the passes' 5000; & $perf 'request /api/live: kilobytes sent' 4000 2000; & $perf 'a request queued behind another' 3000; & $perf 'live: gap since the last look' 3000 700; & $perf 'request /api/live: the view' 1500; & $perf 'madeup sleep' 900000
        @(& $lines).Count -eq 1 }

    Test-Problem 'a stall''s detail says whether a request read or changed something, and how long all of Pantheon stood still' {
        if (-not ('Pantheon.Pauses' -as [type])) { $cs = [IO.File]::ReadAllText((Join-Path $repo 'helper/PantheonClock.cs')); Add-Type -TypeDefinition ("using System; using System.Diagnostics; using System.Threading;`nnamespace Pantheon {`n" + $cs.Substring($cs.IndexOf('public sealed class Pause'))) -Language CSharp }   # (the pause clock's part of it: the rest needs Windows)
        $gate = [Reflection.BindingFlags]'NonPublic, Static'; $p = New-Object Pantheon.Pause; $p.At = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - 200; $p.Ms = 700
        $ring = [Pantheon.Pauses].GetField('ring', $gate).GetValue($null); $ring[0] = $p; [Pantheon.Pauses].GetField('count', $gate).SetValue($null, 1)
        try {
            [void](& $helper { param($s) Add-PantheonPerf -State $s -Name 'request /api/madeup' -Ms 1500 -Extra @{ waitMs = 0; method = 'POST' } } $state 6>&1)
            [void](& $helper { param($s) Update-PantheonProblemWatch -State $s } $state 6>&1)
        } finally { [Pantheon.Pauses].GetField('count', $gate).SetValue($null, 0); $state.Perf.pausesSeen = 0 }
        $l = @(& $lines); $l.Count -eq 2 -and $l[1].step -ceq 'request /api/madeup' -and $l[1].detail -like '1500 ms (POST)*' -and $l[1].detail -match 'stood still for (\d+) ms' -and [int]$Matches[1] -ge 600 -and [int]$Matches[1] -le 700 }

    # Failures that stop nothing: handed over from any runspace, and the background jobs' own.
    $watch = { & $helper { param($s) Update-PantheonProblemWatch -State $s } $state 6>&1 }
    Test-Problem 'a fault handed over in another runspace is kept with the error''s type; with nobody listening it is let go' {
        Import-Module (Join-Path $repo 'helper/Pantheon.Faults.psm1') -Force
        [AppDomain]::CurrentDomain.SetData('Pantheon.Faults', $null); Add-PantheonFault -Step 'Madeup lost' -Err 'nobody listens'
        Start-PantheonFaults
        $ps = [powershell]::Create()
        try { [void]$ps.AddScript({ param($m) Import-Module $m; try { [void][int]::Parse('madeup') } catch { Add-PantheonFault -Step 'Madeup silent step' -Err $_ } }).AddArgument((Join-Path $repo 'helper/Pantheon.Faults.psm1')).Invoke() } finally { $ps.Dispose() }
        [void](& $watch); [void](& $watch)
        $l = @(& $lines); $l.Count -eq 3 -and $l[2].step -ceq 'Madeup silent step' -and $l[2].type -ceq 'System.FormatException' }
    $job = { param($box, [switch]$Throws, [switch]$Running)
        $ps = [powershell]::Create(); [void]$ps.AddScript($(if ($Throws) { 'throw "madeup end"' } else { '1' })); $h = $ps.BeginInvoke(); [void]$h.AsyncWaitHandle.WaitOne(20000); while (-not $h.IsCompleted) { Start-Sleep -Milliseconds 20 }
        [pscustomobject]@{ Shell = $ps; Handle = $(if ($Running) { [pscustomobject]@{ IsCompleted = $false } } else { $h }); Box = $box } }
    Test-Problem 'a background job''s failures are kept once each when it has ended: its own, a feed''s, a channel''s, one nothing caught' {
        $online = [System.Net.NetworkInformation.NetworkInterface]::GetIsNetworkAvailable()
        $state.NewsJob = & $job @{ problem = ''; result = [pscustomobject]@{ feeds = @([pscustomobject]@{ key = 'madeup'; problem = 'HTTP 500' }, [pscustomobject]@{ key = 'fine'; problem = '' }); browser = $null; backfill = $null } }
        $state.VideosJob = & $job @{ problem = ''; result = [pscustomobject]@{ results = @([pscustomobject]@{ ok = $false; problem = 'madeup channel fault' }, [pscustomobject]@{ ok = $false; problem = 'No YouTube key yet.' }) } }
        $state.LedgerJob = & $job @{ ledgerProblem = 'madeup ledger fault' }
        $state.DataJob = [pscustomobject]@{ Shell = [powershell]::Create(); Handle = [pscustomobject]@{ IsCompleted = $false }; Progress = @{ state = 'failed'; step = 'madeup download fault'; result = $null } }
        [void](& $watch); $early = @(& $lines | Where-Object { $_.step -ceq 'Game data' }).Count
        $state.DataJob.Handle.IsCompleted = $true; $state.EeJob = $null
        [void](& $watch); [void](& $watch)
        $new = @(& $lines | Select-Object -Skip 3 | ForEach-Object { "$($_.step)=$($_.problem)" } | Sort-Object)
        $want = @('Game data=madeup download fault', 'Mission ledger after an import=madeup ledger fault') + $(if ($online) { 'News: madeup=HTTP 500', 'Videos: a channel=madeup channel fault' })
        if (($new -join '|') -cne (($want | Sort-Object) -join '|')) { throw ($new -join ' | ') }
        $early -eq 0 }
    Test-Problem 'an error nothing in a job caught is told' {
        $state.LedgerJob = & $job @{ ledgerProblem = $null } -Throws
        [void](& $watch); @(& $lines)[-1].step -ceq 'Mission ledger after an import' -and @(& $lines)[-1].problem -match 'madeup end' }
    Test-Problem 'what a job found wrong in Pantheon''s results is kept: a fixed sentence, the figures under detail' {
        $state.EeJob = & $job @{ selfCheck = @(@{ step = 'Own check: kills'; problem = 'The kill count differs from the game''s'; detail = '2 missions, 90 against 120' }) }
        [void](& $watch); [void](& $watch); $l = @(& $lines | Where-Object { $_.type -ceq 'Pantheon.WrongResult' })
        $l.Count -eq 1 -and $l[0].count -eq 1 -and $l[0].step -ceq 'Own check: kills' -and $l[0].detail -ceq '2 missions, 90 against 120' -and $l[0].problem -notmatch '\d' }

    Test-Problem 'a page that went away while its answer was written is no failure; the same error elsewhere, and another one there, are' {
        $gone = { param($throw) $out = New-Object psobject; $out | Add-Member ScriptMethod Write $throw; $r = [pscustomobject]@{ StatusCode = 0; ContentType = ''; Headers = @{}; ContentLength64 = 0; OutputStream = $out }
            try { & $helper { param($x) Send-PantheonResponse -Response $x -Status 200 -ContentType 'text/plain' -Body ([byte[]](1, 2)) } $r; throw 'nothing was thrown' } catch { & $helper { param($e) Test-PantheonPageGone -Err $e } $_ } }
        $here = $(try { throw (New-Object System.Net.HttpListenerException 64) } catch { & $helper { param($e) Test-PantheonPageGone -Err $e } $_ })
        (& $gone { throw (New-Object System.Net.HttpListenerException 64) }) -and -not (& $gone { throw 'madeup other fault' }) -and -not $here }

    # Pantheon's own results held against each other (Pantheon.SelfCheck.psm1). Made-up missions.
    Import-Module (Join-Path $repo 'helper/Pantheon.SelfCheck.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $t0 = [long]1800000000000; $min = [long]60000
    $mission = { param($at, $mins, $more = @{}) $o = [ordered]@{ startedAt = $t0 + $at * $min; endedAt = $t0 + ($at + $mins) * $min; durationMs = $mins * $min; inMissionMs = ($mins - 1) * $min; missionType = 'MT_MADEUP'; node = 'Madeup'; checks = @() }; foreach ($k in $more.Keys) { $o[$k] = $more[$k] }; [pscustomobject]$o }
    $tally = { param($at, $mins, $more = @{}) $o = [ordered]@{ startedAt = $t0 + $at * $min; endedAt = $t0 + ($at + $mins) * $min; node = 'Madeup'; seen = 1; kills = 100; margin = 2; squad = 1; crossfire = $false }; foreach ($k in $more.Keys) { $o[$k] = $more[$k] }; [pscustomobject]$o }
    $check = { param($m, $t) @(Test-PantheonSelfMissions -Missions $m -Tallies $t -FromMs $t0 -ToMs ($t0 + 1000 * $min)) }
    Test-Problem 'missions both readers agree on give no finding, nor do those that ended before the last check' {
        @(& $check @((& $mission 1 10), (& $mission 20 10)) @((& $tally 1 10), (& $tally 20 10))).Count -eq 0 -and @(& $check @((& $mission ([long]-90) 200 @{ endedAt = $t0 - 5 })) @()).Count -eq 0 }
    Test-Problem 'a mission missing from the list, an end that differs, an overlap, times that do not add up and the list''s own doubt are each told' {
        $f = @(& $check @((& $mission 1 10), (& $mission 20 10 @{ durationMs = 1 }), (& $mission 25 9 @{ checks = @([pscustomobject]@{ rule = 'no-result'; action = 'doubt'; text = 'madeup' }) })) @((& $tally 1 15), (& $tally 60 5)))
        $p = @($f | ForEach-Object { $_.problem })
        $f.Count -eq 5 -and @($p | Select-Object -Unique).Count -eq 5 -and -not @($p | Where-Object { $_ -match '\d|Madeup' }).Count -and -not @($f | Where-Object { -not $_.detail }).Count }
    Test-Problem 'the kill counter is held against the game''s count over whole stretches played alone, each once' {
        $t = @((& $tally 1 10), (& $tally 20 10), (& $tally 40 10), (& $tally 60 10 @{ squad = 2 }))
        $games = [ordered]@{}; foreach ($g in @(1, 104, 5), @(20, 60, 6), @(40, 60, 6), @(60, 10, 7)) { $games["m-$($t0 + $g[0] * $min)"] = [pscustomobject]@{ kills = $g[1]; own = $false; to = [long]$g[2] } }
        $k = Test-PantheonSelfKills -Games $games -Tallies $t; $again = Test-PantheonSelfKills -Games $games -Tallies $t -Done @('5', '6', '7')
        @($k.findings).Count -eq 1 -and $k.findings[0].detail -match '2 missions.*200.*120' -and @($again.findings).Count -eq 0 }

    # A price panel read in part: only what is a fault of the reading.
    Test-Problem 'an unsure price is told when a cost was missed or the looks differ, not for a currency shown as an icon or a quantity' {
        $doubt = { param($r) @(& $helper { param($x) Get-PantheonVendorDoubt -Reading $x } ([pscustomobject]$r)) }
        $cost = { param($why, $unsure = $true) [pscustomobject]@{ amount = 5; currency = $null; uncertain = $unsure; why = $why } }
        @(& $doubt @{ uncertain = $true; flags = @('quantity 3: the costs may be for 3'); costs = @(& $cost @('the currency is shown as an icon')) }).Count -eq 0 -and
            @(& $doubt @{ uncertain = $true; flags = @('no look saw every cost'); costs = @(& $cost @('the slash was not read: the owned count and the cost may be mixed up')) }).Count -eq 2 -and
            @(& $doubt @{ uncertain = $false; flags = @('no look saw every cost'); costs = @() }).Count -eq 0 }
} catch {
    $script:pbBad++; $script:pbRun++
    Write-Output ('FAIL the checks stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    foreach ($k in $kept.Keys) { [Environment]::SetEnvironmentVariable($k, $kept[$k]) }
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:pbRun) checks, $($script:pbBad) failed"
exit [int][bool]$script:pbBad
