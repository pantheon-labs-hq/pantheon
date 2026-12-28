<#
Checks what the helper's loop does at every pass (2026-12-27; helper/PantheonLoop.cs and Start-PantheonHelper in
helper/Pantheon.Helper.psm1): its stopwatch, the look whether a window's table asks for something, the look whether the
game's log or AlecaFrame's file changed, when the two rest (Test-PantheonQuiet), and that no step is called later than its
own check of the time would let it run.
Runs in Windows PowerShell 5.1 (called by tools/Test-Pantheon.ps1) and on Linux with PowerShell 7 (tools/test-cloud.sh loop).
Made-up files in a folder of its own; it starts no helper, sends nothing and removes what it wrote.
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-loop-' + [guid]::NewGuid().ToString('N'))
$keptAleca = $env:PANTHEON_ALECA_FILE; $keptLocal = $env:LOCALAPPDATA; $keptRoaming = $env:APPDATA
if (-not $env:LOCALAPPDATA) { $env:LOCALAPPDATA = $scratch }; if (-not $env:APPDATA) { $env:APPDATA = $scratch }   # (Linux has neither)
$script:lpRun = 0; $script:lpBad = 0
function Test-Loop([string]$Name, [scriptblock]$Body) {
    $script:lpRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:lpBad++; Write-Output "FAIL $Name$said" }
}
try {
    New-Item -ItemType Directory -Path $scratch -Force | Out-Null
    $log = Join-Path $scratch 'made-up.log'; $other = Join-Path $scratch 'made-up.dat'; $env:PANTHEON_ALECA_FILE = $other
    [IO.File]::WriteAllText($log, "one`n"); [IO.File]::WriteAllText($other, 'x')
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $helper = Get-Module Pantheon.Helper

    Test-Loop 'the loop''s compiled part compiles' { (& $helper { Import-PantheonLoopCode }) -and [bool]('Pantheon.LoopMeter' -as [type]) }

    # ---- the stopwatch ----
    $state = [pscustomobject]@{ Perf = $null; Settings = $null }
    $meter = & $helper { param($s) Get-PantheonLoopMeter -State $s } $state
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $meter.Step('quick', $sw); $junk = New-Object byte[] 3145728; $meter.Step('quick', $sw)
    Start-Sleep -Milliseconds 60; $meter.Step('slower', $sw, 40)
    & $helper { param($s) Add-PantheonPerf -State $s -Name 'slower' -Ms 7; Add-PantheonPerf -State $s -Name 'a request' -Ms 90 -SlowMs 50 -Extra @{ waitMs = 5 } } $state
    Test-Loop 'steps counted by the loop and by Add-PantheonPerf stand in one table: how often, the time, the longest' {
        $s = $state.Perf.steps
        $s.Count -eq 3 -and $s['quick'].n -eq 2 -and $s['slower'].n -eq 2 -and $s['slower'].max -ge 40 -and $s['slower'].total -eq $s['slower'].max + 7 -and $s.slower.maxAt -gt 0 }
    Test-Loop 'the memory a step made is counted as its own, where .NET can say' {
        -not [GC].GetMethod('GetAllocatedBytesForCurrentThread') -or ($state.Perf.steps['quick'].ownMb -ge 3 -and $state.Perf.steps['quick'].ownMb -lt 6) }
    Test-Loop 'a slow step is listed with what the caller noted of it, and the last steps with when they ended' {
        # (2026-12-28: the quick steps are left out of both, for on a busy machine they too can take 7 ms or be slow)
        $slow = @($state.Perf.slow | Where-Object { $_.step -ne 'quick' })
        $slow.Count -eq 2 -and $slow[0].step -eq 'slower' -and $slow[1].waitMs -eq 5 -and @($state.Perf.last | Where-Object { $_.step -eq 'slower' -and $_.ms -eq 7 -and $_.at -gt 0 }).Count -eq 1 }
    Test-Loop 'a count started again goes into a new table, the loop''s too' {
        $state.Perf = $null; $again = & $helper { param($s) Get-PantheonLoopMeter -State $s } $state; $again.Step('after', $sw)
        [object]::ReferenceEquals($again, $meter) -and $state.Perf.steps.Count -eq 1 -and $state.Perf.steps['after'].n -eq 1 }
    Test-Loop 'a step of a second or more is a stall; waiting, a sum and a shorter one are none' {
        $t = [Pantheon.LoopMeter]::NewTable(); $of = { param($n, $ms, $slow) [Pantheon.LoopMeter]::Count($t, $n, $ms, $slow, $null) }
        ((& $of 'step' 1000 400) -ge 0) -and $t.stallAt -gt 0 -and (& $of 'step' 999 400) -eq -1 -and (& $of 'between the passes' 5000 400) -eq -1 -and (& $of 'live (the whole look)' 5000 100000) -eq -1 }
    Test-Loop 'two hundred kinds of steps at most, the rest under one name; sixty slow ones and the last 80' {
        $t = [Pantheon.LoopMeter]::NewTable(); foreach ($i in 1..230) { [void][Pantheon.LoopMeter]::Count($t, "step $i", 50, 40, $null) }
        $t.steps.Count -eq 201 -and $t.steps['other'].n -eq 30 -and $t.slow.Count -eq 60 -and $t.last.Count -eq 80 }

    Test-Loop 'a long time between two looks is told by the steps in it, each once with its time in all, the longest first' {
        $s = [pscustomobject]@{ Perf = $null }
        & $helper { param($s) foreach ($x in @('a', 300), @('b', 500), @('a', 400), @('c', 20), @('live: gap since the last look', 900), @('live (the whole look)', 800)) { Add-PantheonPerf -State $s -Name $x[0] -Ms $x[1] } } $s
        foreach ($l in $s.Perf.last) { if ($l.step -eq 'c') { $l.at -= 60000 } }   # (long before)
        $all = & $helper { param($s) Get-PantheonPerfDuring -State $s -Ms 30000 } $s; $one = & $helper { param($s) Get-PantheonPerfDuring -State $s -Ms 30000 -Most 1 } $s
        $none = & $helper { Get-PantheonPerfDuring -State ([pscustomobject]@{ Perf = $null }) -Ms 30000 }
        if (($all -split '; all of Pantheon')[0] -cne 'a 700; b 500' -or ($one -split '; all of Pantheon')[0] -cne 'a 700' -or $none -cne '') { throw "$all | $one | $none" }
        $true }

    # ---- a window's table ----
    Test-Loop 'a table asks when a field is true, a number, a text or a list with something in it; not for a field it lacks' {
        $f = [string[]]@('A', 'B', 'C', 'D'); $box = [hashtable]::Synchronized(@{ A = $false; B = 0; C = ''; D = [Collections.ArrayList]::Synchronized((New-Object Collections.ArrayList)); E = $true })
        $said = @([Pantheon.LoopLook]::Asked($box, $f))
        $box.A = $true; $said += [Pantheon.LoopLook]::Asked($box, $f); $box.A = $false; $box.B = 125; $said += [Pantheon.LoopLook]::Asked($box, $f); $box.B = 0
        $box.C = 'x'; $said += [Pantheon.LoopLook]::Asked($box, $f); $box.C = ''; [void]$box.D.Add('x'); $said += [Pantheon.LoopLook]::Asked($box, $f); $box.D.Clear(); $said += [Pantheon.LoopLook]::Asked($box, $f)
        ($said -join ',') -eq 'False,True,True,True,True,False' }

    # ---- the two files ----
    Test-Loop 'a log changes the word while the program writing it holds it open; the same log gives the same word' {
        $w = New-Object IO.FileStream $log, ([IO.FileMode]::Append), ([IO.FileAccess]::Write), ([IO.FileShare]::ReadWrite)
        try {
            $a = [Pantheon.LoopLook]::Files($log, $other); $al = [Pantheon.LoopLook]::Log($log); $b = [Pantheon.LoopLook]::Files($log, $other); $bl = [Pantheon.LoopLook]::Log($log)
            $w.Write([byte[]](50, 10), 0, 2); $w.Flush(); $c = [Pantheon.LoopLook]::Files($log, $other); $cl = [Pantheon.LoopLook]::Log($log)
        } finally { $w.Dispose() }
        $a -ceq $b -and $al -ceq $bl -and $a -cne $c -and $al -cne $cl -and $al }
    Test-Loop 'a file that is not there, or no path, throws nothing' {
        [Pantheon.LoopLook]::Files((Join-Path $scratch 'none.log'), '') -ceq '-|-' -and [Pantheon.LoopLook]::Log((Join-Path $scratch 'none.log')) -ceq '' -and [Pantheon.LoopLook]::Log('') -ceq '' }

    # ---- the programs that run ----
    Test-Loop 'a program that runs is found by its name in any case, one that does not run is not' {
        $me = [Diagnostics.Process]::GetCurrentProcess().ProcessName
        [Pantheon.LoopLook]::Runs($me) -and [Pantheon.LoopLook]::Runs($me.ToUpperInvariant()) -eq [bool][Diagnostics.Process]::GetProcessesByName($me.ToUpperInvariant()).Count -and -not [Pantheon.LoopLook]::Runs('made-up-program') -and -not [Pantheon.LoopLook]::Runs('') }

    # ---- when the files rest ----
    Test-Loop 'the files rest 20 s after the last change, job or ask, each of which ends it at once' {
        $q = [pscustomobject]@{ Live = @{ path = $log }; Calm = @{ files = ''; busyAt = [long]0 }; AccountJob = $null; LedgerJob = $null; EeJob = $null; EeKindsJob = $null; DataJob = $null; CatalogueJob = $null }
        $ask = { param($at) & $helper { param($s, $n) Test-PantheonQuiet -State $s -NowMs $n } $q ([long]$at) }
        $said = @((& $ask 100000), (& $ask 119000), (& $ask 120000))   # (the first look sees them for the first time)
        [IO.File]::AppendAllText($log, "more`n"); $said += (& $ask 122000); $said += (& $ask 142000)
        [IO.File]::WriteAllText($other, 'another'); $said += (& $ask 144000); $said += (& $ask 164000)
        $q.EeJob = [pscustomobject]@{ Handle = [pscustomobject]@{ IsCompleted = $false } }; $said += (& $ask 166000)
        $q.EeJob.Handle.IsCompleted = $true; $said += (& $ask 168000); $said += (& $ask 186000)
        $q.Calm['busyAt'] = [long]187000; $said += (& $ask 188000); $said += (& $ask 207000)
        $said = $said -join ','
        if ($said -cne 'False,False,True,False,True,False,True,False,False,True,False,True') { throw $said }
        $true }

    # ---- the loop's own times against each step's ----
    $src = [IO.File]::ReadAllText((Join-Path $repo 'helper/Pantheon.Helper.psm1')).Replace("`r", '')
    $start = $src.IndexOf('$meter = Get-PantheonLoopMeter -State $state   #'); $loop = $src.Substring($start, $src.IndexOf('if (-not $pending.IsCompleted) { break }', $start) - $start)
    Test-Loop 'each step the loop calls by the time is called as soon as its own check lets it run' {
        $bad = @(); $n = 0
        foreach ($m in [regex]::Matches($loop, '(?m)^ *if \([^\n]*?\(\$now - \$state\.(?:\w+\.)?(\w+)\) -ge (\d+)\)[^\n]*? try \{ (?:\[void\]\()?((?:Update|Clear)-Pantheon\w+) -State')) {
            $field = $m.Groups[1].Value; $ms = $m.Groups[2].Value; $name = $m.Groups[3].Value; $n++
            $at = $src.IndexOf("`nfunction $name {"); $body = $src.Substring($at, $src.IndexOf("`n}`n", $at) - $at)
            if ($body -notmatch ('\((?:\$now|\$at) - (?:\[long\])?\$\w+(?:\.\w+)*\.' + $field + '\) -lt ' + $ms + '\b')) { $bad += "$name $field $ms" }
        }
        if ($bad.Count -or $n -lt 11) { throw "$n found; $($bad -join '; ')" }
        $true }
    Test-Loop 'every time the loop goes by is moved when the PC''s clock is set back, and the loop asks for it before its first check' {
        $moved = & $helper { $script:LoopTimes }
        $used = @([regex]::Matches($loop, '\$now - \$state\.(\w+(?:\.\w+)?)\)') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
        $left = @($used | Where-Object { $moved -cnotcontains $_ })
        if ($left.Count -or $used.Count -lt 18) { throw "$($used.Count) found; not moved: $($left -join ', ')" }
        $at = $loop.IndexOf('Move-PantheonLoopTimes -State $state -By ($now - $before)')
        $at -gt 0 -and $at -lt $loop.IndexOf('$now - $state.') -and $loop.IndexOf('$quietAt = [long]0; $lookAt = [long]0; $slowAt = [long]0', $at) -gt $at }
    Test-Loop 'the clock set back seven hours: what was due in some seconds still is, and a time at zero stays there' {
        $was = [long]1800000000000; $by = [long]-25200000
        $s = [pscustomobject]@{ DoneJobsAt = $was - 5000; AlertsAt = [long]0; EeWatch = [pscustomobject]@{ checkedAt = $was - 1500 }; Calm = @{ since = $was - 400000; gameAt = $was - 9000; busyAt = $was; on = $true }
            GcLast = [ordered]@{ at = $was - 60000; ms = 5 }; NewsWatch = [pscustomobject]@{ checkedAt = 0 }; StartedAt = $was }
        & $helper { param($s, $by) Move-PantheonLoopTimes -State $s -By $by } $s $by
        $now = $was + $by
        ($now - $s.DoneJobsAt) -eq 5000 -and $s.AlertsAt -eq 0 -and ($now - $s.EeWatch.checkedAt) -eq 1500 -and ($now - $s.Calm.since) -eq 400000 -and ($now - $s.Calm.gameAt) -eq 9000 -and $now -eq $s.Calm.busyAt -and
            $s.Calm.on -and ($now - $s.GcLast.at) -eq 60000 -and $s.GcLast.ms -eq 5 -and $s.NewsWatch.checkedAt -eq 0 -and $s.StartedAt -eq $was }
    Test-Loop 'the game updater takes a step a minute while nothing is under way, and every 15 seconds while something is' {
        $said = @(foreach ($r in @{ phase = 'idle' }, @{ phase = '' }, @{ phase = 'asking' }, @{ phase = 'updating' }, @{ phase = 'idle'; awakeFor = [long]5 }, @{ phase = 'idle'; sleepAt = [long]5 }) {
            $rec = @{ phase = ''; awakeFor = [long]0; sleepAt = [long]0 }; foreach ($k in $r.Keys) { $rec[$k] = $r[$k] }; & $helper { param($r) Get-PantheonUpdaterEvery -Record $r } $rec }) -join ','
        if ($said -cne '60000,60000,15000,15000,15000,15000') { throw $said }
        $start = $src.IndexOf('function Update-PantheonUpdaterWatch {'); $body = $src.Substring($start, $src.IndexOf("`n}`n", $start) - $start)
        $body.Contains('[long]$State.UpdaterClock.every } else { 15000 }') -and $loop.Contains('$state.UpdaterClock.at) -ge $state.UpdaterClock.every)') }
    Test-Loop 'every step is timed under its own name, and none is timed by a function call' {
        $names = @([regex]::Matches($loop, "\`$meter\.Step\('((?:[^']|'')+)'") | ForEach-Object { $_.Groups[1].Value })
        $names.Count -ge 18 -and @($names | Select-Object -Unique).Count -eq $names.Count -and $loop -notmatch 'Add-PantheonPerf -State' }
    # ---- the code for missions, compiled ahead ----
    $code = Join-Path $scratch 'code'; New-Item -ItemType Directory -Path $code -Force | Out-Null
    [IO.File]::WriteAllText((Join-Path $code 'One.cs'), 'namespace Pantheon { public class MadeUpOne { public static int Uses; public static void Use() { Uses++; } } }')
    [IO.File]::WriteAllText((Join-Path $code 'Two.cs'), 'namespace Pantheon { public class MadeUpTwo { } }'); [IO.File]::WriteAllText((Join-Path $code 'Bad.cs'), 'namespace Pantheon { public class MadeUpBad { ')
    $ahead = { param($Root, $Parts, $Wait)
        $box = [hashtable]::Synchronized(@{ done = @{}; said = (New-Object System.Collections.ArrayList) }); foreach ($k in $Parts.Keys) { $box.done[$k] = $false }
        $shell = [powershell]::Create(); [void]$shell.AddScript($script:AddPlayCode.ToString()).AddArgument($Root).AddArgument($Parts).AddArgument($box)
        $script:CodeAhead = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
        @{ box = $box; ready = @(foreach ($k in $Wait) { Wait-PantheonCodeAhead -Part $k }) } }
    Test-Loop 'code compiled ahead is known to the loop''s thread, a part that does not compile is told and stops no other, and a wait ends when its part has' {
        $parts = [ordered]@{ bad = @(@{ files = @('Bad.cs'); refs = @() }); one = @(@{ files = @('One.cs'); refs = @(); use = @('Pantheon.MadeUpOne') }, @{ files = @('Bad.cs'); refs = @(); without = 'the extra part' }); two = @(@{ files = @('Two.cs'); refs = @() }) }
        foreach ($p in $parts.Values) { foreach ($q in $p) { $q.refs = [string[]]@([object].Assembly.Location) } }
        $r = & $helper $ahead $code $parts @('bad', 'one', 'two', 'not one of them')
        $said = @($r.box.said) -join ' '
        if (@($r.ready | Where-Object { $_ -ne $true }).Count -or -not ('Pantheon.MadeUpOne' -as [type]) -or -not ('Pantheon.MadeUpTwo' -as [type]) -or $r.box.said.Count -ne 2 -or -not $said.Contains('the extra part did not load')) { throw "ready: $($r.ready -join ','); said: $said" }
        ('Pantheon.MadeUpOne' -as [type])::Uses -eq 1 }
    Test-Loop 'a part still being compiled is asked for again later, and never compiled twice at once' {
        $was = & $helper { $script:CodeAheadWaitMs; $script:CodeAheadWaitMs = 60 }
        try {
            $r = & $helper { $h = New-Object System.Threading.ManualResetEvent $false
                $script:CodeAhead = [pscustomobject]@{ Shell = (New-Object IO.MemoryStream); Handle = [pscustomobject]@{ IsCompleted = $false }; Box = @{ done = @{ trail = $false; vision = $true }; said = @() } }
                $a = Wait-PantheonCodeAhead -Part 'trail'; $b = Import-PantheonTrail; $c = Wait-PantheonCodeAhead -Part 'vision'; $d = Wait-PantheonCodeAhead -Part 'vendor'
                $script:CodeAhead.Handle.IsCompleted = $true; $e = Wait-PantheonCodeAhead -Part 'trail'; "$a $b $c $d $e $($null -eq $script:CodeAhead) $script:TrailFailed" }
        } finally { & $helper { param($w) $script:CodeAheadWaitMs = $w; $script:CodeAhead = $null } $was }
        if ($r -cne 'False False True True True True False') { throw $r }
        $true }
    Test-Loop 'the code is asked for once, only while Warframe runs, and each file of it is there' {
        $keptGame = $env:PANTHEON_TEST_GAME_RUNNING; $keptAhead = $env:PANTHEON_CODE_AHEAD; $env:PANTHEON_CODE_AHEAD = '1'
        try {
            $st = [pscustomobject]@{ Live = @{ path = 'x' }; Settings = $null }
            $env:PANTHEON_TEST_GAME_RUNNING = '0'; $off = & $helper { param($s) Start-PantheonCodeAhead -State $s; $script:CodeAheadAsked } $st
            $env:PANTHEON_TEST_GAME_RUNNING = '1'; $st.Live = $null; $none = & $helper { param($s) Start-PantheonCodeAhead -State $s; $script:CodeAheadAsked } $st
        } finally { $env:PANTHEON_TEST_GAME_RUNNING = $keptGame; $env:PANTHEON_CODE_AHEAD = $keptAhead }
        $gone = @(& $helper { param($Root) foreach ($p in $script:PlayCode.Values) { foreach ($q in $p) { foreach ($f in $q.files) { if ($f -and -not (Test-Path -LiteralPath (Join-Path $Root $f))) { $f } } } } } (Join-Path $repo 'helper'))
        if ($gone.Count) { throw "not there: $gone" }
        "$off $none" -ceq 'False False False False' }
    Test-Loop 'what a mission starts is started ahead once, taken once, and one that has ended is not taken' {
        [IO.File]::WriteAllText((Join-Path $code 'Pantheon.Overlay.psm1'), 'function Start-PantheonOverlay { [pscustomobject]@{ Box = @{ Ended = $false; name = "ahead" } } }')
        [IO.File]::WriteAllText((Join-Path $code 'Pantheon.Trail.psm1'), 'function Start-PantheonTrailReader { param($CornerKeep) [pscustomobject]@{ Box = @{ Ended = $false; name = $CornerKeep.root } } }')
        $r = & $helper { param($Root)
            $parts = [ordered]@{ overlay = $script:PlayCode.overlay; trailReader = $script:PlayCode.trailReader }; $script:MadeAhead = [hashtable]::Synchronized(@{})
            $box = [hashtable]::Synchronized(@{ done = @{ overlay = $false; trailReader = $false }; said = (New-Object System.Collections.ArrayList); made = $script:MadeAhead; cornerKeep = @{ root = 'made up' } })
            $shell = [powershell]::Create(); [void]$shell.AddScript($script:AddPlayCode.ToString()).AddArgument($Root).AddArgument($parts).AddArgument($box)
            $script:CodeAhead = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
            try {
                $o = Open-PantheonOverlay; $o2 = Receive-PantheonMadeAhead -Part 'overlay'
                [void](Wait-PantheonCodeAhead -Part 'trailReader'); $script:MadeAhead.trailReader.Box.Ended = $script:MadeAhead.trailReader.Box.name -eq 'made up'
                $t = Receive-PantheonMadeAhead -Part 'trailReader'
                "$($o.Box.name) $($null -eq $o2) $($null -eq $t) $($script:MadeAhead.Count) $($box.said -join ',')"
            } finally { $script:CodeAhead = $null; $script:MadeAhead = $null } } $code
        if ($r -cne 'ahead True True 0 ') { throw $r }
        $true }
    # ---- a long piece of log, as a level's loading writes ----
    $live = $helper.NestedModules + @(Get-Module Pantheon.Live) | Where-Object { $_ -and $_.Name -eq 'Pantheon.Live' } | Select-Object -First 1
    Test-Loop 'a long piece of log read in short looks leaves the same as in one go, and each look ends in time' {
        $big = Join-Path $scratch 'long.log'; $real = [IO.File]::ReadAllText((Join-Path $repo 'tests/fixtures/eelog/EE.log')).TrimEnd("`r", "`n")
        $load = @(foreach ($i in 1..9000) { "$(600 + [math]::Floor($i / 100)).$('{0:000}' -f ($i % 1000)) Sys [Info]: Spot-loading /Lotus/Levels/MadeUp/Room$i/Part, a line of a level's loading" })
        [IO.File]::WriteAllText($big, $real + "`r`n" + ($load -join "`r`n") + "`r`n")
        $read = { param($Path, $MaxBytes, $MaxMs)
            $l = New-PantheonLiveState -Path $Path; $l.watchBuffer = New-Object System.Collections.Generic.List[string]; $n = 0; $long = 0; $most = 0
            do { $from = $l.offset; $w = [Diagnostics.Stopwatch]::StartNew(); $more = Update-PantheonLiveFile -Live $l -MaxBytes $MaxBytes -MaxMs $MaxMs; $n++; $long = [math]::Max($long, $w.ElapsedMilliseconds); $most = [math]::Max($most, $l.offset - $from) } while ($n -lt 5000 -and ($more -or $l.tradeDirty))
            [pscustomobject]@{ n = $n; long = $long; most = $most; end = $l.offset -eq (Get-Item -LiteralPath $Path).Length; stops = $l.stoppedForRequest
                all = (@($l.watchBuffer) -join "`n") + '|' + (@($l.events | ForEach-Object { "$($_.at) $($_.kind) $($_.text)" }) -join "`n") + '|' + $l.tradeText + '|' + (ConvertTo-Json -Depth 6 -Compress -InputObject @($l.trades)) } }
        $one = & $live $read $big 0 0; $bits = & $live $read $big 262144 1; $some = & $live $read $big 262144 250
        # (a look goes on for one slice of lines past its time; the limit here leaves room for a busy machine)
        $good = $one.end -and $bits.end -and $some.end -and $one.all -ceq $bits.all -and $one.all -ceq $some.all -and $bits.n -gt $some.n -and $some.n -gt $one.n -and $some.most -le 262144 -and $some.long -lt 1500 -and -not $bits.stops
        if (-not $good) { throw "looks $($one.n), $($some.n), $($bits.n); longest $($one.long), $($some.long), $($bits.long) ms; to the end $($one.end) $($some.end) $($bits.end); same $($one.all -ceq $some.all) $($one.all -ceq $bits.all)" }
        $true }
    Test-Loop 'while lines of the log are left, the loop looks again after 50 ms, and only while it gets on' {
        $src = [IO.File]::ReadAllText((Join-Path $repo 'helper/Pantheon.Helper.psm1'))
        $src.Contains('elseif ($behind) { 50 } else { 500 }') -and $src.Contains('$look = -not $calm -or $behind -or ') -and
        $src.Contains("`$State.Live['behind'] = ([long]`$State.Live.offset -lt [long]`$State.Live.fileLength -or `$sortLeft -gt 0) -and ([long]`$State.Live.offset -ne `$fromByte -or `$sortLeft -ne `$toSort)") }
    Test-Loop 'what can be asked for again is not waited for' {
        $r = & $helper { $script:CodeAhead = [pscustomobject]@{ Shell = $null; Handle = [pscustomobject]@{ IsCompleted = $false }; Box = @{ done = @{ sound = $false; dialogue = $false }; said = @() } }
            try { $w = [Diagnostics.Stopwatch]::StartNew(); $a = Import-PantheonGameSound; $b = Import-PantheonDialogue; "$a $b $($w.ElapsedMilliseconds -lt 5000) $script:GameSoundFailed $script:DialogueFailed" } finally { $script:CodeAhead = $null } }
        if ($r -cne 'False False True False False') { throw $r }
        $true }
} catch {
    $script:lpBad++; $script:lpRun++
    Write-Output ('FAIL the checks stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    $env:PANTHEON_ALECA_FILE = $keptAleca; $env:LOCALAPPDATA = $keptLocal; $env:APPDATA = $keptRoaming
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:lpRun) checks, $($script:lpBad) failed"
exit [int][bool]$script:lpBad
