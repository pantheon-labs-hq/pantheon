# From a Spy vault Joker's chime to its code on the screen, run on Linux over a made-up game (2026-12-27; tools/test-cloud.sh
# vault). What is real: the chime's rules (PantheonSound.cs) and the helper's part that looks, chooses and shows
# (Update-PantheonJoker, Wait-PantheonRequest). What is made up: the sound, the game's window, the code found in it and the
# overlay. Nothing is played. Exit code 1 when a check fails.
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot); $helper = Join-Path $root 'helper'
$fake = @'
namespace Pantheon {
    public class JokerPic : System.IDisposable { public int Width = 1920, Height = 1080; public bool Gone; public void Dispose() { Gone = true; } }
    public class JokerSym { public int Number, X; }
    public static class Vision {
        public static int Looks; public static System.IntPtr Window = new System.IntPtr(1);
        public static JokerPic CaptureWindow(System.IntPtr w) { Looks++; return new JokerPic(); }
        public static int[] ClientArea(System.IntPtr w) { return new[] { 0, 0, 1920, 1080 }; }
    }
    public static class Joker {
        public static double MinScore = 8; public static double Score; public static System.Collections.Generic.List<JokerPic> Cut = new System.Collections.Generic.List<JokerPic>();
        public static System.Drawing.Rectangle Find(JokerPic b, out double score) { score = Score; return Score > 0 ? new System.Drawing.Rectangle(500, 300, 200, 100) : System.Drawing.Rectangle.Empty; }
        public static JokerPic Crop(JokerPic b, System.Drawing.Rectangle r, int tall) { var p = new JokerPic(); Cut.Add(p); return p; }
    }
    public static class VaultCode {
        public static int[] Code = { 4, 5, 3 };
        public static JokerSym[] Read(JokerPic b, System.Drawing.Rectangle r) { return new[] { new JokerSym { Number = Code[0], X = 40 }, new JokerSym { Number = Code[1], X = 100 }, new JokerSym { Number = Code[2], X = 160 } }; }
        public static System.Drawing.Rectangle Shown(JokerSym[] s, System.Drawing.Rectangle r) { return r; }
    }
    public static class Bells {
        // So many ms of the chord behind a little noise, handed over 10 ms at a time.
        public static void Ring(int ms, bool bell) {
            var rng = new System.Random(3); var f = new[] { 1578.0, 2106, 2652, 3156 }; var s = new float[960]; long n = 0;
            for (int at = 0; at < ms; at += 10) { for (int i = 0; i < 480; i++, n++) { double v = (rng.NextDouble() - 0.5) * 0.05; if (bell) foreach (double x in f) v += 0.1 * System.Math.Sin(2 * System.Math.PI * x * n / 48000.0); s[i * 2] = s[i * 2 + 1] = (float)v; } Chime.Hear(s, 960); }
        }
    }
}
'@
# The window's process does not exist here: with 0 for it the listener is not started, only what it is handed counts.
$cs = [IO.File]::ReadAllText((Join-Path $helper 'PantheonSound.cs')); $cut = [regex]::Replace($cs, 'public static int ProcessOf\(IntPtr window\) \{[^\n]*', 'public static int ProcessOf(IntPtr window) { return 0; }')
if ($cut -eq $cs) { throw 'the finder of the window''s process was not found in PantheonSound.cs' }
Add-Type -TypeDefinition ($cut + $fake)
$failed = 0
$check = { param($what, $ok, $more) if ($ok) { Write-Output "ok   $what" } else { $script:failed++; Write-Output "FAIL $what  $more" } }
$env:PANTHEON_HOME = Join-Path ([IO.Path]::GetTempPath()) ('joker-loop-' + [guid]::NewGuid().ToString('N')); $env:PANTHEON_CONFIG = $env:PANTHEON_HOME
$env:PANTHEON_NO_SCREEN = $null; $env:PANTHEON_OVERLAY = $null
try {
    Import-Module (Join-Path $helper 'Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $mod = Get-Module Pantheon.Helper
    # The game's side of the helper, made up; the listener is fed by hand, so nothing is captured.
    & $mod {
        function script:Import-PantheonLiveVision { $true }
        function script:Import-PantheonGameSound { $true }
        function script:Import-PantheonVaultCode { $true }
        function script:Get-PantheonOverlayWindow { [IntPtr]::Zero + 1 }
        function script:Get-PantheonUserSettings { param([switch]$Shared, $Settings) [pscustomobject]@{ liveScreen = 'on'; liveOverlay = 'on' } }
        function script:Update-PantheonVaultMarks { param($State, $Code, [string]$Key = '') $script:jokerMarks = $(if ($Code) { "$($Code -join '')" } else { '' }); $script:jokerKey = $Key }
        function script:Write-Host { param($Object) [void]$script:jokerSaid.Add([string]$Object) }
        $script:jokerSaid = New-Object System.Collections.ArrayList
    }
    $over = [hashtable]::Synchronized(@{ Ended = $false; Stop = $false; Joker = $null; JokerAt = $null; JokerRect = $null; Area = $null; Retired = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)) })
    $act = @{ kind = 'mission'; state = 'playing'; missionType = 'MT_INTEL'; node = 'TauNode1'; name = 'Made up (FORNAX)'; startedAt = 1; spy = @{ cracked = 0; allDone = $false } }
    $st = [pscustomobject]@{ Live = @{ activity = $act; escMenuAt = 0; caughtUpAt = [long]0 }; Joker = $null; Overlay = [pscustomobject]@{ Box = $over }; Settings = [pscustomobject]@{ DataRoot = $env:PANTHEON_HOME }; StepErrors = $null; VaultMarks = $null; Outside = $null; LogWatch = @{} }
    $rows = Join-Path $env:PANTHEON_HOME 'dev-logwatch'; [void][IO.Directory]::CreateDirectory($rows); $rows = Join-Path $rows 'joker.jsonl'
    $go = { & $mod { param($s) Update-PantheonJoker -State $s } $st }
    $marks = { & $mod { $script:jokerMarks } }; $key = { & $mod { $script:jokerKey } }; $said = { & $mod { @($script:jokerSaid) } }
    $shown = { if ($over.Joker -and $over.Joker.img) { @($over.Joker.marks | ForEach-Object { $_.n }) -join '' } else { '' } }

    [Pantheon.Joker]::Score = 9
    # Lines of a Spy read again after a start: nothing is listened to, and no vault of it is written down.
    [Pantheon.Bells]::Ring(200, $true); & $go; $act.spy.cracked = 1; & $go; $act.state = 'ended'; & $go
    & $check 'a Spy in the log that is being caught up is none' ($null -eq $st.Joker -and [Pantheon.Vision]::Looks -eq 0 -and -not [IO.File]::Exists($rows)) ''
    $act.spy.cracked = 0; $act.state = 'playing'; $st.Live.caughtUpAt = [long]1; [Pantheon.Chime]::Stop()
    & $go
    & $check 'before a chime nothing is looked at' ([Pantheon.Vision]::Looks -eq 0 -and -not $over.Joker) "$([Pantheon.Vision]::Looks)"

    # One chime: the loop's wait ends at once, and the first good look is on the screen.
    $never = New-Object System.Threading.ManualResetEvent $false; $pend = [pscustomobject]@{ AsyncWaitHandle = $never }
    [void][Pantheon.Chime]::Rang.WaitOne(0)
    [Pantheon.Bells]::Ring(200, $true)
    $sw = [Diagnostics.Stopwatch]::StartNew(); $asked = & $mod { param($s, $p, $e) Wait-PantheonRequest -State $s -Pending $p -Ms 3000 -Also $e } $st $pend ([Pantheon.Chime]::Rang); $woke = $sw.ElapsedMilliseconds
    & $go; $ms = $sw.ElapsedMilliseconds
    & $check 'a chime ends the wait at once, and is no request of the page' (-not $asked -and $woke -lt 500) "$asked $woke ms"
    & $check 'after one chime the first good look is shown at once' ((& $shown) -eq '453' -and $ms -lt 1500) "$(& $shown) $ms ms"
    & $check 'the consoles are not marked from one look' ((& $marks) -eq '') (& $marks)
    # The second look, clearer and with the same code: a better picture, and the consoles are marked.
    $was = $over.Joker.img; $k = $over.Joker.key; [Pantheon.Joker]::Score = 12; $st.Joker.lookedAt = 0; & $go; $k1 = & $key; & $go
    & $check 'a clearer look of the same code takes its place, and two that agree mark the consoles' ((& $shown) -eq '453' -and $over.Joker.key -ne $k -and -not [object]::ReferenceEquals($was, $over.Joker.img) -and (& $marks) -eq '453' -and (& $key) -eq $k1) "$(& $shown) $(& $marks)"
    [Pantheon.Joker]::Score = 10; $st.Joker.lookedAt = 0; & $go; $looks = [Pantheon.Vision]::Looks; $st.Joker.lookedAt = 0; & $go
    & $check 'after three looks it is over: no more, and the two not shown are let go' ([Pantheon.Vision]::Looks -eq $looks -and $looks -eq 3 -and $over.Retired.Count -eq 2 -and -not $over.Retired.Contains($over.Joker.img)) "$looks looks, $($over.Retired.Count) let go"
    & $check 'its timing is told once' (@((& $said) | Where-Object { $_ -match '^Joker: code shown \d+ ms after the first chime; 1 looks' }).Count -eq 1 -and @((& $said) | Where-Object { $_ -like 'Joker:*' }).Count -eq 1) ((& $said) -join ' | ')

    # The next vault: its symbols not all told. One chime isn't enough, two are.
    $act.spy.cracked = 1; [Pantheon.Chime]::Stop(); [Pantheon.VaultCode]::Code = 4, 0, 3; & $go
    & $check 'a vault cracked takes its code away' ($over.Joker -eq $null -or -not $over.Joker.img -or $st.Joker.img -eq $null) ''
    [Pantheon.Bells]::Ring(200, $true); $st.Joker.lookedAt = 0; & $go
    & $check 'one chime and a symbol not told: nothing is shown yet' (-not $st.Joker.img) (& $shown)
    [Pantheon.Bells]::Ring(600, $true); $st.Joker.lookedAt = 0; & $go
    & $check 'two chimes and a symbol not told: shown, with that one unknown' ((& $shown) -eq '403') (& $shown)
    [Pantheon.VaultCode]::Code = 4, 5, 1; $st.Joker.lookedAt = 0; & $go
    & $check 'two looks that differ in a symbol: that symbol is not told' ((& $shown) -eq '450') (& $shown)
    $st.Joker.lookedAt = 0; [Pantheon.VaultCode]::Code = 4, 5, 3; & $go; & $go
    & $check 'and stays untold; more shots are taken for it' ((& $shown) -match '0$' -and $null -ne $st.Joker.shotsFrom -and $st.Joker.settled) (& $shown)
    [Pantheon.Joker]::Score = 0; foreach ($i in 1..3) { $st.Joker.lookedAt = 0; & $go }; [Pantheon.Joker]::Score = 12
    & $check 'until the Joker is out of sight three times running' ($null -eq $st.Joker.shotsFrom) "$($st.Joker.lost)"
    $act.spy.cracked = 6; [Pantheon.Chime]::Stop(); [Pantheon.VaultCode]::Code = 5, 2, 0; & $go; [Pantheon.Bells]::Ring(600, $true); foreach ($i in 1..5) { $st.Joker.lookedAt = 0; & $go }; $q = & $shown
    [Pantheon.VaultCode]::Code = 5, 2, 5; foreach ($i in 1..2) { $st.Joker.lookedAt = 0; & $go }
    & $check 'a symbol told only in the sixth shot is still taken, and the round is over' ($q -eq '520' -and (& $shown) -eq '525' -and $null -eq $st.Joker.shotsFrom -and (& $marks) -eq '525') "$q $(& $shown) $(& $marks)"
    [Pantheon.VaultCode]::Code = 4, 5, 3

    # A look that finds nothing: the next one comes at once, not half a second later, and the loop is told to wait shorter.
    $act.spy.cracked = 5; [Pantheon.Chime]::Stop(); [Pantheon.Joker]::Score = 0; & $go; [Pantheon.Bells]::Ring(200, $true); $n = [Pantheon.Vision]::Looks; $st.Joker.lookedAt = 0; & $go; $soon = $st.Joker.soon
    $st.Joker.lastMs = 60; $st.Joker.lookedAt = [Environment]::TickCount - 160; [Pantheon.Joker]::Score = 12; & $go
    & $check 'nothing found after a chime: looked again 0.15 s later, until the code is there' ($soon -and [Pantheon.Vision]::Looks -eq $n + 2 -and (& $shown) -eq '453' -and -not $st.Joker.soon) "$soon $([Pantheon.Vision]::Looks - $n) $(& $shown)"

    # Twenty seconds later the same Joker is still heard: another round, the consoles' thread goes on as it was.
    $act.spy.cracked = 2; [Pantheon.Chime]::Stop(); & $go; [Pantheon.Bells]::Ring(600, $true); foreach ($i in 1..4) { $st.Joker.lookedAt = 0; & $go }
    $k1 = & $key; $st.Joker.imgAt = [Environment]::TickCount - 21000; $n = [Pantheon.Vision]::Looks; foreach ($i in 1..2) { $st.Joker.lookedAt = 0; & $go }
    & $check 'the same code seen again later: looked at anew, its consoles'' marks go on' ([Pantheon.Vision]::Looks -gt $n -and (& $shown) -eq '453' -and (& $key) -eq $k1 -and (& $marks) -eq '453') "$(& $key) $k1"

    # Heard and nothing found; then the mission is over.
    $act.spy.cracked = 3; [Pantheon.Chime]::Stop(); [Pantheon.Joker]::Score = 0; & $go; [Pantheon.Bells]::Ring(600, $true); $st.Joker.lookedAt = 0; & $go
    & $check 'two chimes and no code: the box says one is looked for' ($over.Joker.mode -eq 'listening' -and -not $over.Joker.img) ''
    $act.state = 'ended'; & $go
    & $check 'the mission over: nothing is listened to, and what was missed is told' ($null -eq $st.Joker -and [Pantheon.Chime]::HitsWithin(60000) -eq 0 -and @((& $said) | Where-Object { $_ -like 'Joker: a chime was heard and no code found*' }).Count -eq 1) ((& $said) -join ' | ')
    $kept = @([IO.File]::ReadAllLines($rows) | ForEach-Object { ConvertFrom-Json $_ })
    & $check 'a development build keeps each vault''s numbers' ($kept.Count -ge 4 -and $kept[0].shown -and $kept[0].looks -eq 1 -and $kept[0].best -ge 15 -and -not $kept[-1].shown -and $kept[-1].looks -eq 1) ([IO.File]::ReadAllText($rows))
    & $check 'and each chime''s time and notes' (@($kept[0].rung).Count -eq 1 -and @($kept[0].rung[0]).Count -eq 6 -and $kept[0].rung[0][0] -gt 1700000000000 -and $kept[0].rung[0][2] -ge 8 -and @($kept[0].nearest).Count -in 0, 1, 6) (ConvertTo-Json $kept[0] -Compress -Depth 4)

    & $check 'what each look and each round read is kept too' (@($kept | Where-Object { $_.PSObject.Properties['code'] -and @($_.shots).Count -eq 3 }).Count -ge 1 -and @($kept | Where-Object { $_.PSObject.Properties['tried'] -and @($_.tried).Count -eq 2 -and $_.tried[1][2] -eq '453' }).Count -ge 1) ([IO.File]::ReadAllText($rows))

    # A console heard to be pressed: handed to the marks once, and with no marks to nobody.
    $cue = [pscustomobject]@{ List = @(1800000000123) }; $cue | Add-Member ScriptMethod Take { $l = $this.List; $this.List = @(); return $l }
    $st | Add-Member -NotePropertyName Dialogue -NotePropertyValue @{ d = @{ Cue = $cue } }; $box = @{ Stop = $false; Ended = $false; Heard = (New-Object 'System.Collections.Concurrent.ConcurrentQueue[long]') }
    $st.VaultMarks = @{ Run = [pscustomobject]@{ Box = $box } }; foreach ($i in 1..2) { & $mod { param($s) Send-PantheonVaultPresses -State $s } $st }
    & $check 'a press that was heard goes to the consoles'' marks once' ($box.Heard.Count -eq 1) "$($box.Heard.Count)"
    $all = @([Pantheon.Joker]::Cut); $lost = @($all | Where-Object { -not $_.Gone -and -not $over.Retired.Contains($_) }).Count
    & $check "every picture cut out was handed on to be freed ($($all.Count))" ($all.Count -gt 8 -and $lost -eq 0) "$lost left"
} catch { $failed++; Write-Output "FAIL the checks ran to their end  $($_.Exception.Message) $($_.InvocationInfo.PositionMessage)" }
finally { Remove-Item -LiteralPath $env:PANTHEON_HOME -Recurse -Force -ErrorAction SilentlyContinue }
exit [int][bool]$failed
