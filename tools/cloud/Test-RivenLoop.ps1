# The Riven check's own thread, run on Linux over a made-up game (2026-12-26; tools/test-cloud.sh riven). What is real: the
# thread's code (helper/Pantheon.RivenScreen.psm1) and the engine files in ChakraCore. What is made up: the game's window
# (screens by time), and Windows' text recognition (the screen's own lines, with one small number in twelve read wrong, 60 ms
# for a card and 250 ms for the whole window). So the times are the thread's own waits plus those figures; they are not
# measured in the game. Exit code 1 when a check fails.
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot); $helper = Join-Path $root 'helper'
Add-Type -ReferencedAssemblies System.Drawing.Primitives, System.Runtime, System.Collections -TypeDefinition @'
using System; using System.Drawing;
namespace Pantheon {
    public class FakePic : IDisposable { public double By = 1; public Rectangle Part; public object Screen; public static int Made, LetGo; bool gone; public FakePic() { Made++; } public void Dispose() { if (!gone) { gone = true; LetGo++; } } }
    public static class Vision {
        public static object[] Lines = new object[0]; public static long[] From = new long[0]; public static long Start; public static int Whole, Parts;
        public static object Now() { long t = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - Start; object s = null; for (int i = 0; i < From.Length; i++) if (From[i] <= t) s = Lines[i]; return s; }
        public static void SetCaller(string n) { }
        public static IntPtr WarframeWindow() { return new IntPtr(1); }
        public static Rectangle ClientArea(IntPtr w) { return new Rectangle(0, 0, 2560, 1080); }
        public static FakePic CaptureWindow(IntPtr w) { Whole++; return new FakePic { Part = new Rectangle(0, 0, 2560, 1080), Screen = Now() }; }
        public static FakePic[] CaptureParts(IntPtr w, Rectangle[] p) { var o = new FakePic[p.Length]; for (int i = 0; i < p.Length; i++) { Parts++; o[i] = new FakePic { Part = p[i], Screen = Now() }; } return o; }
    }
}
'@
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('riven-loop-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory $tmp)
$failed = 0
$check = { param($what, $ok, $more) if ($ok) { Write-Output "ok   $what" } else { $script:failed++; Write-Output "FAIL $what  $more" } }
try {
    # The modules the thread loads, copied aside with the picture type left out and the enlarging played (nothing else changed).
    foreach ($f in 'Pantheon.Watch.psm1', 'Pantheon.Retry.psm1', 'Pantheon.WebRead.psm1', 'Pantheon.FilePlace.psm1', 'PantheonJs.cs') { Copy-Item (Join-Path $helper $f) $tmp }
    $m = [IO.File]::ReadAllText((Join-Path $helper 'Pantheon.RivenScreen.psm1')).Replace("`r`n", "`n").Replace('[System.Drawing.Bitmap]$', '$')
    $cut = [regex]::Replace($m, '(?s)function Copy-PantheonRivenEnlarged \{.*?\n\}\n', "function Copy-PantheonRivenEnlarged { param(`$Bitmap, `$By) return (New-Object Pantheon.FakePic -Property @{ Part = `$Bitmap.Part; Screen = `$Bitmap.Screen; By = `$By }) }`n")
    if ($cut -eq $m) { throw 'the enlarging was not found in the module' }
    [IO.File]::WriteAllText((Join-Path $tmp 'Pantheon.RivenScreen.psm1'), $cut)
    [IO.File]::WriteAllText((Join-Path $tmp 'Pantheon.RelicScreen.psm1'), @'
$script:r = New-Object System.Random 5
function Read-PantheonRelicOcrLines {
    param($Bitmap)
    $p = $Bitmap.Part; Start-Sleep -Milliseconds $(if ($p.Width -gt 2000) { 250 } else { 60 })
    return @(foreach ($l in @($Bitmap.Screen)) {
        if (-not $l -or $l.x -lt $p.X -or $l.y -lt $p.Y -or $l.x + $l.w -gt $p.Right -or $l.y + $l.h -gt $p.Bottom) { continue }
        $t = $l.text; if ($t -match '^[+-]\d' -and $script:r.Next(12) -eq 0) { $t = $t -replace '\.\d', '.8' }
        # The cycling screen's small text: lost unless the picture is enlarged.
        if ($l.small -and $Bitmap.By -le 1.01) { continue }
        $k = $Bitmap.By; $rim = $(if ($k -gt 1.01) { 20 } else { 0 })
        [ordered]@{ text = $t; x = ($l.x - $p.X) * $k + $rim; y = ($l.y - $p.Y) * $k + $rim; w = $l.w * $k; h = $l.h * $k }
    })
}
Export-ModuleMember -Function Read-PantheonRelicOcrLines
'@)
    $data = [IO.File]::ReadAllText((Join-Path $root 'tests/fixtures/screenread/data.js')); $data = $data.Substring($data.IndexOf('{')); $data = $data.Substring(0, $data.LastIndexOf('}') + 1)
    $tables = Join-Path $tmp 'riven-made.json'; [IO.File]::WriteAllText($tables, $data)
    # The evening: the ship, a card, the same card beside its new rolls, the new card alone in
    # text too small for the whole window's look, the ship.
    $line = { param($cx, $y, $t) $w = $t.Length * 8.0; [pscustomobject]@{ text = $t; x = $cx - $w / 2; y = [double]$y; w = $w; h = 15.0; small = $false } }
    $card = { param($cx, $stats) & $line $cx 640 'Braton Prime Saticron'; $y = 668; foreach ($s in $stats) { & $line $cx $y $s; $y += 20 } }
    $a = '+222.7% Critical Chance', '+147.0% Multishot', '-34.2% Zoom'; $b = '+201.1% Critical Chance', '+131.0% Multishot', '-36.0% Zoom'
    $rest = @((& $line 200 40 'INVENTORY / MODS'), (& $line 1280 900 'CYCLE FOR 3,500'), (& $line 1800 620 'BRATON PRIME'))
    $little = @(& $card 1280 $b); foreach ($l in $little) { $l.small = $true }
    $ship = @(& $line 300 60 'ARSENAL')
    [Pantheon.Vision]::Lines = [object[]]@($ship, ($rest + @(& $card 1280 $a)), ($rest + @(& $card 1080 $a) + @(& $card 1480 $b)), ($rest + $little), $ship)
    [Pantheon.Vision]::From = [long[]]@(0, 1500, 7000, 14000, 20000); $end = 22000
    Import-Module (Join-Path $tmp 'Pantheon.RivenScreen.psm1') -Force -DisableNameChecking
    [Pantheon.Vision]::Start = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $c = Start-PantheonRivenCheck -Settings ([pscustomobject]@{ AppRoot = (Join-Path $root 'app'); DataRoot = $tmp }) -Build '' -NowMs ([Pantheon.Vision]::Start)
    $c.Box.CachePath = $tables; $c.Box.ModuleDir = $tmp
    $seen = New-Object System.Collections.ArrayList; $last = 0
    while (([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [Pantheon.Vision]::Start) -lt $end -and -not $c.Box.Ended) {
        $l = $c.Box.Latest
        if ($l -and $l.seq -ne $last) { $last = $l.seq; [void]$seen.Add(@{ at = [long]$l.at - [Pantheon.Vision]::Start; sure = $l.sure; cards = @($l.cards | ForEach-Object { $_.read.stats[0].number }) }) }
        Start-Sleep -Milliseconds 20
    }
    $kept = @($c.Box.Kept.ToArray() | ForEach-Object { $_.key }); $err = [string]$c.Box.Error
    $sw = [Diagnostics.Stopwatch]::StartNew(); Stop-PantheonRivenCheck -Check $c -WaitMs 3000; $stopMs = $sw.ElapsedMilliseconds
    $tell = ($seen | ForEach-Object { "$($_.at):$($_.cards -join '/')$(if ($_.sure) { '!' })" }) -join ' '
    $sureAt = { param($from, $to, [string]$cards) $x = @($seen | Where-Object { $_.sure -and $_.at -ge $from -and $_.at -lt $to -and ($_.cards -join '/') -eq $cards }); if ($x.Count) { $x[0].at - $from } else { 99999 } }
    $t1 = & $sureAt 1500 7000 '222.7'; $t2 = & $sureAt 7000 14000 '222.7/201.1'; $t3 = & $sureAt 14000 20000 '201.1'
    & $check 'the thread ran without an error' (-not $err -and -not $c.Box.Why.Replace('you', '')) "$err $($c.Box.Why)"
    & $check "a card is read surely within 5 s of being opened ($t1 ms), beside the old one after a cycle ($t2 ms), and alone again in small text ($t3 ms)" ($t1 -lt 5000 -and $t2 -lt 7000 -and $t3 -lt 5000) $tell
    & $check 'only the two true sets of rolls were kept, although one number in twelve was read wrong' ($kept.Count -eq 2) ($kept -join ' ; ')
    & $check "every picture was let go ($([Pantheon.FakePic]::Made) taken, $([Pantheon.Vision]::Whole) of the whole window)" ([Pantheon.FakePic]::Made -eq [Pantheon.FakePic]::LetGo -and [Pantheon.FakePic]::Made -gt 10) "$([Pantheon.FakePic]::LetGo) let go"
    & $check "it stops within a second when told ($stopMs ms), and its thread is let go" ($c.Box.Ended -and $stopMs -lt 1000 -and (Complete-PantheonRivenCheck -Check $c)) "ended: $($c.Box.Ended)"

    # The helper's part (Update-PantheonRivenScreen, Get-PantheonRivenBlock) with a check played by hand: its reading over the
    # game, its end at a mission, and its box taken from the game with it, never the relic rewards' own.
    $env:PANTHEON_HOME = Join-Path $tmp 'home'; $env:PANTHEON_CONFIG = Join-Path $tmp 'config'; $env:PANTHEON_NO_SCREEN = $null; $env:PANTHEON_OVERLAY = $null
    Import-Module (Join-Path $helper 'Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $told = & (Get-Module Pantheon.Helper) {
        param($latest, $kept, $home0)
        $made = { [pscustomobject]@{ Box = [hashtable]::Synchronized(@{ Ended = $false; Stop = $false; Why = ''; Error = ''; Game = $true; Latest = $latest; Kept = $kept; SeenAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); Looks = 3; LookMs = 90; StartedAt = [long]1 })
            Shell = [powershell]::Create(); Runspace = $null; Handle = [pscustomobject]@{ IsCompleted = $true }; Shown = 0; ShownUntil = [long]0; TickAt = [long]0 } }
        $st = [pscustomobject]@{ Settings = (Get-PantheonSettings); Live = $null; RivenCheck = $null; Overlay = [pscustomobject]@{ Box = [hashtable]::Synchronized(@{ Ended = $false; Relic = $null; Area = $null; RelicAt = $null }) } }
        Update-PantheonRivenScreen -State $st; $idle = $null -eq $st.Overlay.Box.Relic
        $st.RivenCheck = & $made; Update-PantheonRivenScreen -State $st
        $r = $st.Overlay.Box.Relic; $shown = $r -and $r.riven -and $r.title -like 'Riven: *' -and $st.Overlay.Box.Area.Width -eq 2560
        $st.Live = [pscustomobject]@{ activity = @{ kind = 'mission'; state = 'playing' } }; $st.RivenCheck.TickAt = [long]0; Update-PantheonRivenScreen -State $st
        $ended = $st.RivenCheck.Box.Stop -and $st.RivenCheck.Box.Why -eq 'mission' -and $null -eq $st.Overlay.Box.Relic -and (Get-PantheonRivenBlock -State $st) -eq 'mission'
        # the relic rewards' own box, up while a check ends, stays
        $st.Live = $null; $st.RivenCheck = & $made; $st.RivenCheck.ShownUntil = [long]5; $st.RivenCheck.Box.Stop = $true; $st.RivenCheck.Box.Ended = $true; $st.Overlay.Box.Relic = @{ title = 'Relic rewards' }; Update-PantheonRivenScreen -State $st
        $left = $st.Overlay.Box.Relic.title -eq 'Relic rewards' -and $null -eq $st.RivenCheck.Shell
        $env:PANTHEON_NO_SCREEN = '1'; $off = Get-PantheonRivenBlock -State $st; $env:PANTHEON_NO_SCREEN = $null
        "$idle $shown $ended $left $off"
    } $c.Box.Latest $c.Box.Kept
    & $check 'the helper: nothing without a check; the reading over the game; ended by a mission, its box gone; the relic rewards left alone; off with screen reading' ($told -eq 'True True True True off') "$told"
} finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
exit [int][bool]$failed
