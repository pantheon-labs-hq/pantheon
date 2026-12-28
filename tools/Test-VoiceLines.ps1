<#
.SYNOPSIS
    The checks of learning Warframe's dialogue lines: log, box, sound, review and what is kept. On made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'vision' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'dialogue' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". Voices, music and shots are worked out here from numbers: nothing of the game is in
    it. It plays, records and sends nothing, and writes only in a scratch folder under the temp folder, which it removes.
#>
param([switch]$Figures)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$maker = @'
// Made-up voices, music, shots and pictures for Test-VoiceLines.ps1.
using System; using System.Collections.Generic;
namespace PantheonVoiceTest
{
    public class Mission
    {
        const int Rate = 48000;
        public readonly Pantheon.VoiceListener Ear = new Pantheon.VoiceListener(); public readonly Pantheon.DialogueBook Book;
        public double Now = 1800000000000; double heard = 1800000000000; readonly Random rng; readonly double[] chord = new double[10]; double noise; long n;
        class Speech { public float[] S; public double At; } readonly List<Speech> speeches = new List<Speech>();
        public readonly List<string> Told = new List<string>(); public double ListenMs;
        // Noise: how loud music and shots are beside a voice (1: as loud).
        public Mission(Pantheon.DialogueBook book, int seed, double noise) { Book = book; rng = new Random(seed); this.noise = noise; Ear.Clock = () => heard; }
        // A voice: syllables, each a pitch with its harmonics under three humps, as a mouth makes them. Another seed, another line.
        public static float[] Voice(int seed)
        {
            var r = new Random(seed * 7919 + 13); int len = Rate * 4; var s = new float[len]; double f0 = 95 + r.NextDouble() * 120, ph = 0; int at = 0;
            while (at < len - Rate / 3)
            {
                int dur = (int)(Rate * (0.12 + r.NextDouble() * 0.16)); double p = f0 * (0.85 + r.NextDouble() * 0.4), q = p * (0.85 + r.NextDouble() * 0.3);
                double a = 300 + r.NextDouble() * 500, b = 900 + r.NextDouble() * 1300, c = 2300 + r.NextDouble() * 900;
                for (int i = 0; i < dur; i++)
                {
                    double t = (double)i / dur, f = p + (q - p) * t, v = 0; ph += 2 * Math.PI * f / Rate;
                    for (int h = 1; h * f < 3600; h++) { double x = h * f; v += Math.Sin(ph * h) * (Math.Exp(-Math.Pow((x - a) / 110, 2)) + 0.7 * Math.Exp(-Math.Pow((x - b) / 140, 2)) + 0.45 * Math.Exp(-Math.Pow((x - c) / 180, 2))); }
                    s[at + i] = (float)(0.12 * v * Math.Sin(Math.PI * t));
                }
                at += dur + (int)(Rate * r.NextDouble() * 0.06);
            }
            return s;
        }
        // A console's sound: half a second of hiss above 3,000 Hz that swells and sinks the same way each time.
        public static float[] Beep()
        {
            var s = new float[Rate / 2]; var r = new Random(77); double[] f = { 0.10, 0.35, 0.22, 0.30, 0.12, 0.25, 0.16, 0.08 }; double last = 0, was = 0;
            for (int i = 0; i < s.Length; i++) { double u = (double)i * f.Length / s.Length; int k = (int)u; double e = f[k] + (f[Math.Min(f.Length - 1, k + 1)] - f[k]) * (u - k), v = r.NextDouble() - 0.5, d = v - last; last = v; s[i] = (float)(e * (d - was * 0.5)); was = d; }
            return s;
        }
        public void Press(double inMs) { speeches.Add(new Speech { S = Beep(), At = Now + inMs }); }
        // A medallion's hum: a loop of 9 s of four tones that swell and sink, each in its own way; it begins at any place of the loop.
        public static float[] Hum(int kind, double seconds, double from)
        {
            var s = new float[(int)(Rate * seconds)]; var r = new Random(500 + kind); double[] f = new double[4], a = new double[4], b = new double[4], p = new double[4];
            for (int k = 0; k < 4; k++) { f[k] = 700 * Math.Pow(1.9, k) * (1 + 0.2 * r.NextDouble()); a[k] = r.Next(2, 9); b[k] = r.Next(9, 14); p[k] = 6.28 * r.NextDouble(); }
            for (int i = 0; i < s.Length; i++) { double t = (double)i / Rate + from, u = 2 * Math.PI * t / 9, v = 0; for (int k = 0; k < 4; k++) v += Math.Pow(10, (0.5 * Math.Sin(a[k] * u + p[k]) + 0.3 * Math.Sin(b[k] * u))) * Math.Sin(2 * Math.PI * f[k] * t); s[i] = (float)(0.02 * v); }
            return s;
        }
        public void Near(int kind, double seconds, double from) { speeches.Add(new Speech { S = Hum(kind, seconds, from), At = Now }); }
        public void Say(int line, double inMs) { speeches.Add(new Speech { S = Voice(line), At = Now + inMs }); }
        // Time goes by: the sound of it is made and heard, a tenth of a second at a time, and the book has its turns.
        public void Run(double ms, bool logRead)
        {
            var buf = new float[Rate / 10 * 2]; double shot = 0;
            for (double end = Now + ms; Now < end; Now += 100)
            {
                if (n % (Rate * 2) == 0) for (int k = 0; k < chord.Length; k++) chord[k] = 110 * Math.Pow(2, rng.Next(0, 48) / 12.0);
                if (rng.NextDouble() < 0.12) shot = 1;
                for (int i = 0; i < Rate / 10; i++, n++)
                {
                    double t = (double)n / Rate, l = 0, r = 0;
                    for (int k = 0; k < chord.Length; k++) { double v = Math.Sin(2 * Math.PI * chord[k] * t + k); if ((k & 1) == 0) { l += v; r += v * 0.35; } else { r += v; l += v * 0.35; } }
                    double w = (rng.NextDouble() - 0.5) * (0.6 + 6 * shot); shot *= 0.9997;
                    l = noise * 0.03 * (l + w); r = noise * 0.03 * (r + w * 0.8);
                    foreach (var s in speeches) { double at = Now + i * 1000.0 / Rate - s.At; int j = (int)(at * Rate / 1000); if (j >= 0 && j < s.S.Length) { l += s.S[j]; r += s.S[j]; } }
                    buf[i * 2] = (float)l; buf[i * 2 + 1] = (float)r;
                }
                heard = Now + 100; Ear.Hear(buf, buf.Length);
                if ((long)(Now / 100) % 10 == 0) { var c = System.Diagnostics.Stopwatch.StartNew(); string id = Book.Listen(Ear, (long)Now); ListenMs += c.Elapsed.TotalMilliseconds; if (id != null) Told.Add(id); Book.Tick((long)Now, Ear, logRead); }
            }
            speeches.RemoveAll(s => Now - s.At > 6000 + s.S.Length * 1000.0 / Rate);
        }
        public Pantheon.DialogueSeen Seen(double fromMs, double toMs, string name, string words, string place) { return new Pantheon.DialogueSeen { From = (long)(Now + fromMs), To = (long)(Now + toMs), Name = name, Words = words, Place = place }; }
        // A part of the screen with scenery, and with a name and words in it drawn as thin strokes.
        public static byte[] Picture(int w, int h, bool box, bool wall, bool left)
        {
            var r = new Random(5); var p = new byte[w * h * 4];
            for (int i = 0; i < p.Length; i += 4) { int v = 20 + r.Next(50); p[i] = (byte)(v + 20); p[i + 1] = (byte)v; p[i + 2] = (byte)v; }
            if (wall) for (int y = 40; y < 60; y++) for (int x = 0; x < w; x++) { int o = (y * w + x) * 4; p[o] = p[o + 1] = p[o + 2] = 235; }
            Action<int, int, int, int, byte, byte, byte> strokes = (x0, x1, y0, y1, b, g, rr) => { for (int x = x0; x < x1; x += 6) for (int y = y0; y < y1; y++) for (int k = 0; k < 2; k++) { int o = (y * w + x + k) * 4; p[o] = b; p[o + 1] = g; p[o + 2] = rr; } };
            if (box) { strokes(left ? 4 : w - 70, left ? 70 : w - 4, 8, 20, 192, 140, 28); strokes(10, w - 10, 34, 46, 240, 240, 240); strokes(10, w - 60, 52, 64, 240, 240, 240); }
            return p;
        }
    }
}
'@
$cs = @(foreach ($f in 'PantheonVoice.cs', 'PantheonVoiceListen.cs', 'PantheonPressCue.cs', 'PantheonPickupCue.cs', 'PantheonDialogue.cs') { [IO.File]::ReadAllText((Join-Path $repo "helper/$f")) })
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-voice-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory -Path $scratch)
$script:run = 0; $script:bad = 0
function Test-Voice([string]$Name, [scriptblock]$Body) {
    $script:run++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:bad++; Write-Output "FAIL $Name$said" }
}
$utf8 = New-Object System.Text.UTF8Encoding($false)
$write = { param($p, $j) if ([IO.File]::Exists($p)) { [IO.File]::Copy($p, "$p.prev", $true) }; [IO.File]::WriteAllText($p, $j, $utf8) }
try {
    [IO.File]::WriteAllText((Join-Path $scratch 'made.cs'), $maker); $files = @(Join-Path $scratch 'made.cs') + @('PantheonVoice.cs', 'PantheonVoiceListen.cs', 'PantheonPressCue.cs', 'PantheonPickupCue.cs', 'PantheonDialogue.cs' | ForEach-Object { Join-Path $repo "helper/$_" })
    if ($PSVersionTable.PSVersion.Major -le 5) { Add-Type -Path $files -ReferencedAssemblies System.Core } else { Add-Type -Path $files }
    foreach ($n in 'Dialogue', 'Live') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -Force -DisableNameChecking }

    # --- The box on a picture ---
    Test-Voice 'Box: name and words are found right and left; scenery and a lit wall are none' {
        $f = { param($b, $wall, $left, $place) [Pantheon.DialogueBox]::Find([PantheonVoiceTest.Mission]::Picture(350, 92, $b, $wall, $left), 1400, 350, 92, $place, 1080) }
        $r = & $f $true $false $false 'right'; $l = & $f $true $false $true 'left'
        $r -and $l -and $r.NameTop -eq 8 -and $r.NameBottom -eq 20 -and $r.WordsBottom -ge 60 -and -not $r.Foe -and $null -eq (& $f $false $false $false 'right') -and $null -eq (& $f $false $true $false 'right') -and $null -eq (& $f $false $true $false 'middle') }
    Test-Voice 'Box: its places stay inside the window, whatever its shape' {
        $out = @(foreach ($s in @(1280, 720), @(1920, 1080), @(2560, 1080), @(3840, 2160), @(640, 480)) { foreach ($p in 'right', 'left', 'middle') { $r = [Pantheon.DialogueBox]::Part($p, $s[0], $s[1]); if ($r[0] -lt 0 -or $r[1] -lt 0 -or $r[2] -lt 50 -or $r[3] -lt 20 -or $r[0] + $r[2] -gt $s[0] -or $r[1] + $r[3] -gt $s[1]) { "$p $s" } } })
        $out.Count -eq 0 }

    # --- The log's lines ---
    Test-Voice 'Log: a line received and one that begins are read, each with its code and time; other lines aren''t, and without learning nothing is kept' {
        $live = New-PantheonLiveState; $live['logStartMs'] = [long]1800000000000
        $two = '12.500 Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/FornaxMissions/TauSurvival/DMadeUpLine0010Ikki', '14.250 Script [Info]: Transmission.lua: Updated pulled nextQueued: /Lotus/Sounds/Lotus/MadeUpOutpost/Defense/DMadeUpLine0010Ikki', '15.000 Script [Info]: Transmission.lua: something else'
        Add-PantheonLiveLines -Live $live -Lines $two; $none = $null -eq $live['voiceLines']
        $live['voiceLines'] = New-Object System.Collections.ArrayList; Add-PantheonLiveLines -Live $live -Lines $two; $v = $live['voiceLines']
        $none -and $v.Count -eq 2 -and $v[0].id -eq 'DMadeUpLine0010Ikki' -and -not $v[0].started -and $v[0].at -eq 1800000012500 -and $v[1].id -eq 'DMadeUpLine0010Ikki' -and $v[1].started -and $v[1].at -eq 1800000014250 }
    Test-Voice 'Events: known by their words without numbers; one with a squad mate''s name, or of a kind about people, is never used' {
        $e = { param($k, $t) Get-PantheonDialogueEventName -Event @{ kind = $k; text = $t } -Players 'MadeUpTenno' }
        (& $e 'objective' 'Life support capsule landed (3 of 5)') -eq 'Life support capsule landed' -and (& $e 'boss' 'Madeupbeast 120 is coming, 40 m away') -eq 'Madeupbeast is coming' -and (& $e 'objective' 'MadeUpTenno opened the crate') -eq '' -and (& $e 'squad' 'Somebody joined') -eq '' -and (& $e 'down' 'You were downed') -eq '' }

    # --- Learning by ear under music and shots ---
    $book = New-Object Pantheon.DialogueBook; $m = New-Object PantheonVoiceTest.Mission $book, 11, 1.0
    $codes = @{}; 1..8 | ForEach-Object { $codes[$_] = "DMadeUp$('{0:0000}' -f ($_ * 10))Ikki" }
    $words = 'A capsule is on its way to you, Tenno.', 'They have found the vault, be quick.', 'Something big is moving under the ice.', 'Extraction stands open, whenever you like.', 'That was the last of them, well done.', 'I can hold this door a little longer.', 'The rain has come early this evening.', 'Leave the machine, it is beyond saving.'
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $orders = @(1, 2, 3, 4, 5, 6, 7, 8), @(5, 3, 8, 1, 7, 2, 6, 4), @(6, 7, 1, 4, 2, 8, 3, 5)
    foreach ($round in 1..3) {
        $book.SetMission('MT_SURVIVAL', "m$round", [long]$m.Now)
        foreach ($k in $orders[$round - 1]) {
            $book.SetMission('MT_SURVIVAL', "m$round", [long]$m.Now); $m.Say($k, 500); $at = [long]$m.Now + 100; $m.Run(3000, $true)
            $book.Log($codes[$k], $at, [long]$m.Now, $true); if ($k -ne 8) { $book.Box($m.Seen(-2400, 1200, 'Ikki', $words[$k - 1], 'right')) }
            if ($k -eq 1) { $book.Event('Life support capsule landed', $at + 9000 + 500 * $round) }; if ($k -eq 5 -and $round -eq 2) { $book.Event('Something else', $at + 2000) }
            $m.Run(3500, $true)
        }
        $m.Run(70000, $true)
    }
    $script:heardMs = $sw.Elapsed.TotalMilliseconds
    Test-Voice 'Learning: each line has its speaker, words, three hearings and at least two witnesses' {
        $l = @(1..7 | ForEach-Object { $book.Get($codes[$_]) }); $w8 = $book.Get($codes[8])
        @($l | Where-Object { $_.Heard -ne 3 -or $_.Speaker -ne 'Ikki' -or $_.InBox -ne 3 -or $_.Agreed -ne 3 -or $_.Sure -lt 60 }).Count -eq 0 -and $l[2].Words -eq $words[2] -and $w8.Words -eq '' -and $w8.Sure -lt $l[0].Sure -and $book.Lines.Count -eq 8 }
    Test-Voice 'Learning: what comes after a line each time is told with its seconds; a single coincidence isn''t' {
        $t = $book.TieOf($book.Get($codes[1])); $t -and $t[0] -eq 'Life support capsule landed' -and $t[1] -eq 3 -and $t[2] -ge 9 -and $t[3] -le 11 -and @(2..8 | Where-Object { $book.TieOf($book.Get($codes[$_])) }).Count -eq 0 }
    $m.Told.Clear(); $right = 0
    foreach ($k in 8, 3, 6, 1, 5, 2, 7, 4) { $was = $m.Told.Count; $m.Say($k, 500); $m.Run(7000, $false); if ($m.Told.Count -gt $was -and $m.Told[$m.Told.Count - 1] -eq $codes[$k]) { $right++ } }
    $wrong = $m.Told.Count - $right
    Test-Voice "Ear: after three hearings lines are told by sound alone under music and shots as loud as the voice (now $right of 8, $wrong wrong)" { $right -ge 7 -and $wrong -eq 0 }
    $m.Told.Clear(); foreach ($k in 101..104) { $m.Say($k, 500); $m.Run(7000, $false) }; $m.Run(20000, $false)
    Test-Voice 'Ear: lines never learned, and music and shots alone, are told as none' { $m.Told.Count -eq 0 }
    Test-Voice 'Ear: a line whose words never showed waits for review with its sound; an answered one keeps none' {
        $was = $null -ne $book.ClipOf($codes[8]); $said = $book.Say($codes[8], 'fixed', 'Ikki', $words[7], 'Go now', [long]$m.Now); $l = $book.Get($codes[8])
        $was -and $said -and $null -eq $book.ClipOf($codes[8]) -and $l.Sure -eq 100 -and $l.Wait -eq 0 -and $l.Words -eq $words[7] }
    Test-Voice 'Review: an answer stays when the line is later read another way, and the line is put up for a second look; not a line is not learned again' {
        $l = $book.Get($codes[2]); [void]$book.Say($l.Id, 'right', '', '', '', [long]$m.Now); [void]$book.Say($codes[4], 'no', '', '', '', [long]$m.Now); $n4 = $book.Get($codes[4]).Heard
        $book.Log($l.Id, [long]$m.Now, [long]$m.Now, $true); $book.Box($m.Seen(200, 2500, 'Ikki', 'Quite another sentence stands here now', 'right')); $book.Log($codes[4], [long]$m.Now + 9000, [long]$m.Now + 9000, $true); $m.Run(40000, $true)
        $l.Words -eq $words[1] -and $l.Doubt -and $l.Wait -gt 0 -and $book.Get($codes[4]).Heard -eq $n4 -and $null -eq $book.Sounds.Get($codes[4]) }
    Test-Voice 'Hubs: a box the log doesn''t name becomes a line of its own, and is the same line the next time, a letter misread' {
        $n = $book.Lines.Count; $book.Box($m.Seen(0, 2500, 'Made Up Vendor', 'Come closer, I have wares for you.', 'left')); $m.Run(32000, $true); $book.Box($m.Seen(0, 2500, 'Made Up Vendor', 'Come closer, I have wares f0r you.', 'left')); $m.Run(32000, $true)
        $own = @($book.Lines | Where-Object { -not $_.Code }); $book.Lines.Count -eq $n + 1 -and $own[0].Heard -eq 2 -and $own[0].Speaker -eq 'Made Up Vendor' }

    # --- What is kept ---
    $set = [pscustomobject]@{ DataRoot = $scratch }; $d = New-PantheonDialogue -Settings $set; $d.Book = $book; $dir = Join-Path $scratch 'dialogue'
    Test-Voice 'Words: a box up to 12 s after its code goes to that code, not past the next one; words without a name too, and a line learned without a code joins it with its answer' {
        $b = New-Object Pantheon.DialogueBook; $b.SetMission('MT_SPY', 'x', 1000); $t = [long]1800000000000
        $see = { param($from, $name, $words) $s = New-Object Pantheon.DialogueSeen; $s.From = $t + $from; $s.To = $t + $from + 4000; $s.Name = $name; $s.Words = $words; $s.Place = $(if ($name) { 'right' } else { 'middle' }); $b.Box($s) }
        & $see 0 '' 'We have been waiting for you here'; $b.Tick($t + 40000, $null, $true); $own = @($b.Lines)[0]; [void]$b.Say($own.Id, 'right', '', '', '', 5)
        $t += 100000; $b.Log('DMadeUpA0010Ikki', $t, $t, $true); $b.Log('DMadeUpB0020', $t + 13000, $t, $true); $b.Log('DMadeUpC0030Ikki', $t + 20000, $t, $true)
        & $see 9500 'Ikki' 'This one came rather late'; & $see 14500 '' 'We have been waiting for you here'; & $see 21000 'Ikki' 'And this belongs to the third'
        $b.Tick($t + 60000, $null, $true)
        $b.Lines.Count -eq 3 -and $b.Get('DMadeUpA0010Ikki').Words -eq 'This one came rather late' -and $b.Get('DMadeUpB0020').Words -like 'We have been*' -and $b.Get('DMadeUpB0020').Answer -eq 'right' -and $b.Get('DMadeUpC0030Ikki').Words -like 'And this*' }
    Test-Voice 'Words: the game''s own notices are no lines, and those learned before go, but never an answered one' {
        $b = New-Object Pantheon.DialogueBook; $s = New-Object Pantheon.DialogueSeen; $s.From = 1000; $s.To = 3000; $s.Words = 'PRIMARY AMMO 25'; $b.Box($s); $b.Tick(90000, $null, $true); $none = $b.Lines.Count -eq 0
        foreach ($i in 1..3) { $l = New-Object Pantheon.DialogueLine; $l.Id = "own:$i"; $l.Words = @('CREDITS', 'ENERGY', 'Energy is low')[$i - 1]; if ($i -eq 2) { $l.Answer = 'right' }; $b.Put($l) }
        $none -and $b.DropNotices() -eq 1 -and $b.Lines.Count -eq 2 -and -not $b.Get('own:1') }
    Test-Voice 'Kept: lines, answers, events and marks come back the same from their files; no sound and no code of ours is in a file' {
        [void](Save-PantheonDialogue -D $d -Write $write); $again = (New-PantheonDialogue -Settings $set).Book; $a = $book.Get($codes[1]); $b = $again.Get($codes[1])
        $files = @([IO.Directory]::GetFiles($dir) | ForEach-Object { [IO.Path]::GetFileName($_) } | Sort-Object); $x = $again.Sounds.Get($codes[1])
        $b.Words -eq $a.Words -and $b.Heard -eq $a.Heard -and $b.Sure -eq $a.Sure -and $b.LastAt -eq $a.LastAt -and $again.Get($codes[4]).Answer -eq 'no' -and $again.TieOf($b)[1] -eq 3 -and $x -and [Pantheon.VoiceBook]::Pack($x) -eq [Pantheon.VoiceBook]::Pack($book.Sounds.Get($codes[1])) -and ($files -join ',') -eq 'lines.json,sounds.json' }
    Test-Voice 'Kept: nothing is written when nothing changed; a damaged file gives way to the one before it, and with both damaged nothing is written over them' {
        $same = -not (Save-PantheonDialogue -D $d -Write $write); $p = Join-Path $dir 'lines.json'
        [IO.File]::Copy($p, "$p.prev", $true); [IO.File]::WriteAllText($p, '{"v":1,"lines":[{'); $n = (New-PantheonDialogue -Settings $set).Book.Lines.Count
        [IO.File]::WriteAllText("$p.prev", 'x'); $e = New-PantheonDialogue -Settings $set; $e.Book.Log('DMadeUp', 1, 1, $true); $e.Book.SetMission('', '', 1); $e.Book.Tick(99999, $null, $true); $wrote = Save-PantheonDialogue -D $e -Write $write
        $no = Set-PantheonDialogueAnswer -D $e -Value ([pscustomobject]@{ id = 'DMadeUp'; answer = 'right' }) -Write $write
        $same -and $n -eq $book.Lines.Count -and $e.Problem -and -not $wrote -and -not $no.ok -and [IO.File]::ReadAllText("$p.prev") -eq 'x' }
    [IO.Directory]::Delete($dir, $true)
    Test-Voice 'Kept: pictures: at most 200, only of lines that wait, each gone with its answer; a file that is not ours stays' {
        $e = New-PantheonDialogue -Settings $set; $pics = Join-Path $dir 'pictures'; [void][IO.Directory]::CreateDirectory($pics); $old = [DateTime]::UtcNow.AddHours(-1)
        1..230 | ForEach-Object { $l = New-Object Pantheon.DialogueLine; $l.Id = "own:$_"; $l.Heard = 1; $l.Words = "Made up words $_"; $l.Picture = "$_.jpg"; $e.Book.Put($l); $f = Join-Path $pics "$_.jpg"; [IO.File]::WriteAllText($f, 'x'); [IO.File]::SetLastWriteTimeUtc($f, $old) }
        [IO.File]::WriteAllText((Join-Path $pics 'mine.jpg'), 'x'); [IO.File]::SetLastWriteTimeUtc((Join-Path $pics 'mine.jpg'), $old)
        $first = @($e.Book.Lines | Where-Object { $_.Picture })[0]; $r = Set-PantheonDialogueAnswer -D $e -Value ([pscustomobject]@{ id = $first.Id; answer = 'right' }) -Write $write
        $left = [IO.Directory]::GetFiles($pics).Count; $null = Get-PantheonDialoguePicture -D $e -Id 'own:2'
        $r.ok -and $left -eq 201 -and $first.Picture -eq '' -and [IO.File]::Exists((Join-Path $pics 'mine.jpg')) }
    Test-Voice 'Kept: a full store (1,000 lines, each with all its marks) stays under 10 MB, and past it the least heard go, never an answered one' {
        $e = New-PantheonDialogue -Settings $set; $b = $e.Book; $r = New-Object Random 3
        for ($i = 0; $i -lt 1010; $i++) {
            $l = New-Object Pantheon.DialogueLine; $l.Id = "DMadeUpLongLineName$i"; $l.Heard = 1 + $i; $l.Words = 'Made up words that are about as long as a line in the game is.'; $l.Speaker = 'Somebody'; if ($i -lt 5) { $l.Answer = 'right' }; $b.Put($l)
            if ($i -ge 10) { $v = New-Object Pantheon.VoiceLine; $v.Id = $l.Id; $v.Heard = 5; $v.Keys = [int[]]@(0) * 700; $v.Ats = [int16[]]@(0) * 700; $v.Seen = [byte[]]@(2) * 700; $v.Keys[0] = $r.Next(); $b.Sounds.Put($v) }
        }
        [void]$b.Say('DMadeUpLongLineName0', 'right', '', '', '', 5); $b.Tick(5, $null, $true); [void](Save-PantheonDialogue -D $e -Write $write)
        $mb = (@([IO.Directory]::GetFiles($dir) | ForEach-Object { ([IO.FileInfo]$_).Length }) | Measure-Object -Sum).Sum / 1MB; $script:fullMb = [math]::Round($mb, 1)
        $mb -lt 9 -and $b.Lines.Count -eq 1000 -and $b.Get('DMadeUpLongLineName0') -and -not $b.Get('DMadeUpLongLineName7') }

    # --- The sound of a pressed console ---
    Test-Voice 'Log: a pressed console is read with its time; a name that is no path of the game''s is not kept, and without learning nothing is' {
        $live = New-PantheonLiveState; $live['logStartMs'] = [long]1800000000000
        $two = '12.500 Sys [Info]: CipherAction::DoPostAction for /Lotus/MadeUp/Vault/ConsoleA', '13.250 Sys [Info]: CipherAction::DoPostAction for MadeUpTenno'
        Add-PantheonLiveLines -Live $live -Lines $two; $none = $null -eq $live['pressLines']
        $live['pressLines'] = New-Object System.Collections.ArrayList; Add-PantheonLiveLines -Live $live -Lines $two; $v = $live['pressLines']
        $none -and $v.Count -eq 2 -and $v[0].at -eq 1800000012500 -and $v[0].what -eq 'ConsoleA' -and $v[1].at -eq 1800000013250 -and $v[1].what -eq '' }
    # Vaults of four presses under music and shots; the log tells of each 9 s late. -Heard $false: the log names presses without any sound.
    $spy = {
        param($d, $q, [int]$vaults, [bool]$alone = $true, [bool]$inLog = $true)
        $said = @(Update-PantheonPressCue -D $d -Spy $true -Alone $alone -NowMs ([long]$q.Now) -Write $write); $told = @(); $real = @()
        foreach ($v in 1..$vaults) {
            $late = @()
            foreach ($k in 1..4) {
                $at = [long]$q.Now + 700; $q.Press(700); $real += $at; if ($inLog) { $late += @{ at = $at + 150; what = 'ConsoleA' } }
                foreach ($i in 1..6) { $q.Run(1000, $true); $said += @(Update-PantheonPressCue -D $d -Spy $true -Alone $alone -NowMs ([long]$q.Now) -Write $write); foreach ($t in $d.Cue.Take()) { $told += $t } }
            }
            $q.Run(4000, $true); $said += @(Update-PantheonPressCue -D $d -Spy $true -Lines $late -Alone $alone -NowMs ([long]$q.Now) -Write $write)
            foreach ($i in 1..34) { $q.Run(1000, $true); $said += @(Update-PantheonPressCue -D $d -Spy $true -Alone $alone -NowMs ([long]$q.Now) -Write $write); foreach ($t in $d.Cue.Take()) { $told += $t } }
        }
        return @{ notes = @($said | Where-Object { $_ }); told = $told; real = $real; off = @($told | Where-Object { $t = $_; -not @($real | Where-Object { [math]::Abs($_ - $t) -lt 400 }).Count }).Count }
    }
    $pq = New-Object PantheonVoiceTest.Mission (New-Object Pantheon.DialogueBook), 5, 0.7; $pd = New-PantheonDialogue -Settings $set; $pd.Ear = $pq.Ear
    $one = & $spy $pd $pq 3
    Test-Voice "Press: learned from what the log names late, and told only after six right ones ($($one.told.Count) of 12 told, $($one.off) of them wrong)" {
        $pd.Cue.Known -ge 8 -and $pd.Cue.Wrong -eq 0 -and $one.off -eq 0 -and $one.told.Count -le 2 -and @($one.notes | Where-Object { $_.Kind -eq 'log' }).Count -eq 12 }
    $two = & $spy $pd $pq 2
    Test-Voice "Press: once proven, told by its sound alone at the time it began ($($two.told.Count) of 8, $($two.off) wrong)" { $two.told.Count -ge 7 -and $two.off -eq 0 }
    $mate = & $spy $pd $pq 1 $false
    Test-Voice 'Press: in a squad none is told: another player''s sounds the same' { $mate.told.Count -eq 0 }
    Test-Voice 'Press: kept as numbers, never sound, and the same when read again; a damaged file begins anew' {
        Save-PantheonPressCue -D $pd -Write $write; $f = Join-Path $pd.Dir 'presses.json'; $e = New-PantheonDialogue -Settings $set; $c = Read-PantheonPressCue -D $e
        $same = $c.Known -eq $pd.Cue.Known -and $c.Row -eq $pd.Cue.Row -and $c.Samples.Count -eq 16 -and $c.Proven; $size = ([IO.FileInfo]$f).Length
        [IO.File]::WriteAllText($f, [regex]::Replace([IO.File]::ReadAllText($f).Replace('"v":2', '"v":1'), '"falses":\[[^\]]*\]', '"falses":[0.2]')); $old = Read-PantheonPressCue -D $e   # a file of the rule before: its presses teach, its counts don't
        [IO.File]::WriteAllText($f, '{ "v": 1, "presses": [ {'); $n = Read-PantheonPressCue -D $e; [IO.File]::Delete($f)
        $same -and $size -lt 12KB -and $old.Known -eq $c.Known -and $old.Row -eq 0 -and -not $old.Falses.Count -and $n.Known -eq 0 -and -not $n.Proven }
    $lone = & $spy $pd $pq 1 $true $false
    Test-Voice 'Press: heard without the log naming any, it is trusted no more until it has proven itself again' { $pd.Cue.Wrong -ge 1 -and -not $pd.Cue.Proven }

    # --- The hum of a medallion ---
    $hq = New-Object PantheonVoiceTest.Mission (New-Object Pantheon.DialogueBook), 9, 0.25; $hd = New-PantheonDialogue -Settings $set; $hd.Ear = $hq.Ear
    # Walks to a thing that hums (kind; 0: nothing does), so long, and takes it: the log's popup comes at once here, called $what.
    $take = {
        param([int]$kind, [double]$seconds, [double]$from, [string]$what)
        [void]@(Update-PantheonPickupCue -D $hd -On $true -NowMs ([long]$hq.Now) -Write $write); $hq.Run(24000, $true)
        if ($kind) { $hq.Near($kind, $seconds, $from) }; $hq.Run($seconds * 1000, $true); $at = [long]$hq.Now; $hq.Run(5000, $true)
        return @(Update-PantheonPickupCue -D $hd -On $true -Lines @(, @{ at = $at; what = $what }) -NowMs ([long]$hq.Now) -Write $write | Where-Object { $_ })
    }
    Test-Voice 'Medallion: standing beside one for two rounds of its hum teaches it; the next is known by it, wherever its loop stands, and a popup without a hum is none' {
        $none = @(& $take 1 6 0 ''); $brief = @(& $take 1 6 0 'TauFornaxDogTagQueen'); $few = $hd['Medal'].Cue.Loops.Count; $named = @(& $take 1 25 0 'TauFornaxDogTagJack')
        $loop = @($hd['Medal'].Cue.Loops); $next = @(& $take 1 4 3.2 '') + @(& $take 1 4 7.5 ''); $bare = @(& $take 0 5 0 ''); $other = @(& $take 1 5 1 'other')
        if ($env:PANTHEON_VOICE_SHOW) { Write-Host "hum: $(@($hd['Medal'].Notes | ForEach-Object { $_.hum }) -join ' '); rounds: $(@($loop | ForEach-Object { $_.Steps }) -join ' ')" }
        $none.Count + $brief.Count + $few + $named.Count -eq 0 -and $loop.Count -eq 1 -and [math]::Abs($loop[0].Steps * 0.128 - 9) -lt 0.2 -and $next.Count -eq 2 -and $next[0].Tiles -eq 'TauFornax' -and $bare.Count -eq 0 -and $other.Count -eq 0 }
    Test-Voice 'Medallion: another tileset''s hum is its own: unknown until learned; standing where nothing hums teaches nothing' {
        $new = @(& $take 2 6 0 ''); [void]@(& $take 0 25 0 'HexDogTagQuincy'); $still = $hd['Medal'].Cue.Loops.Count; [void]@(& $take 2 25 0 'EntratiLabDogTagRare'); $now = @(& $take 2 4 5 '')
        $new.Count -eq 0 -and $still -eq 1 -and $now.Count -eq 1 -and $now[0].Tiles -eq 'EntratiLab' }
    Test-Voice 'Medallion: kept as numbers, never sound, once the mission is over, and the same when read again; a damaged file begins anew' {
        $many = $hd['Medal'].Cue.Loops.Count; [void]@(Update-PantheonPickupCue -D $hd -On $false -NowMs ([long]$hq.Now) -Write $write); $f = Join-Path $hd.Dir 'medallions.json'
        $e = New-PantheonDialogue -Settings $set; $c = Read-PantheonPickupCue -D $e; $size = ([IO.FileInfo]$f).Length; [IO.File]::WriteAllText($f, '{"v":1,"loops":[{'); $n = Read-PantheonPickupCue -D $e; [IO.File]::Delete($f)
        $null -eq $hd['Medal'] -and $many -eq 2 -and $c.Cue.Loops.Count -eq 2 -and $c.Cue.Loops[0].Steps -gt 60 -and $c.Notes.Count -ge 8 -and $size -lt 8KB -and $n.Cue.Loops.Count -eq 0 }

    # --- The page's data, and one turn of the loop ---
    Test-Voice 'Page: the least sure and most heard come first; its data hold no path; a wrong answer is refused in words' {
        $e = New-PantheonDialogue -Settings $set; $e.Book = $book; $p = Get-PantheonDialoguePage -D $e; $w = @($p.lines | ForEach-Object { [double]$_.wait }); $sorted = @($w | Sort-Object -Descending); $j = ConvertTo-Json $p -Depth 6 -Compress
        $x = Set-PantheonDialogueAnswer -D $e -Value ([pscustomobject]@{ id = $codes[1]; answer = 'maybe' }) -Write $write; $y = Set-PantheonDialogueAnswer -D $e -Value ([pscustomobject]@{ id = $codes[1]; answer = 'fixed' }) -Write $write; $z = Set-PantheonDialogueAnswer -D $e -Value ([pscustomobject]@{ id = 'nothing'; answer = 'right' }) -Write $write
        ($w -join ' ') -eq ($sorted -join ' ') -and -not $j.Contains('Lotus') -and -not $j.Contains($scratch) -and -not $x.ok -and -not $y.ok -and -not $z.ok -and $z.error }
    Test-Voice 'Loop: outside a mission nothing starts, and an event from before is not counted later' {
        $e = New-PantheonDialogue -Settings $set; $ev = @([ordered]@{ id = 4; at = 1; kind = 'boss'; text = 'A made-up boss is here' })
        Update-PantheonDialogue -D $e -On $false -Events $ev -Sound $true -Screen $true -Program 5 -Write $write; Update-PantheonDialogue -D $e -On $true -Kind 'MT_SURVIVAL' -Which 'a' -Events $ev -Sound $false -Screen $false -Write $write
        $null -eq $e.Ear -and $null -eq $e.Reader -and -not $e.Book.EventCounts.ContainsKey('A made-up boss is here') }
    if ($Figures) { Write-Output "Figures: a minute of sound took $([math]::Round($m.Ear.WorkMs / (($m.Now - 1800000000000) / 60000))) ms to hear and $([math]::Round($m.ListenMs / (($m.Now - 1800000000000) / 60000))) ms to compare; a full store $script:fullMb MB." }
} finally { [IO.Directory]::Delete($scratch, $true) }
Write-Output "$script:run checks, $script:bad failed"
if ($script:bad) { exit 1 }
