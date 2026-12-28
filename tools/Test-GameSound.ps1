<#
.SYNOPSIS
    The checks of Warframe's own sound and the Joker's chime in it (helper\PantheonSound.cs), on made-up sound only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'vision' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'sound' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It records nothing, plays nothing, writes no file and sends nothing.
    -Isolation (Windows only, by hand): also proves that only one program's sound is heard. It plays a tone nobody can
    hear (19,000 Hz, 60 dB under full; the owner wants no sound from tests) for 7 seconds from this PowerShell, listens to this program and then to Windows' Explorer, and
    tells how loud the tone was in each. The sound is measured in memory and not kept. Needs no Warframe.
#>
param([switch]$Isolation)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$source = [IO.File]::ReadAllText((Join-Path $repo 'helper/PantheonSound.cs'))
# Made-up sound: noise with a Joker's bells in it now and then, handed over in pieces of any size as Windows does.
$maker = @'

namespace PantheonSoundTest
{
    public static class Maker
    {
        static readonly double[] Bell = { 1578, 2106, 2652, 3156 };
        // Seconds of stereo sound at a loudness, with a bell of 0.6 s that fades at each of the times.
        public static float[] Sound(double seconds, double gain, double[] bells, double bell, bool hum)
        {
            var rng = new System.Random(7); int n = (int)(seconds * 48000); var s = new float[n * 2];
            for (int i = 0; i < n; i++)
            {
                double t = i / 48000.0, v = 0;
                foreach (double at in bells) if (t >= at && t < at + 0.6) foreach (double f in Bell) v += bell * System.Math.Exp(-(t - at) * 4) * System.Math.Sin(2 * System.Math.PI * f * t);
                if (hum) for (int h = 1; h < 24; h++) v += 0.03 * System.Math.Sin(2 * System.Math.PI * 196 * h * t);   // a held note, as music has
                for (int c = 0; c < 2; c++) s[i * 2 + c] = (float)((v + (rng.NextDouble() - 0.5) * 0.2) * gain);
            }
            return s;
        }
        public static void Hand(float[] sound, int frames)
        {
            var piece = new float[frames * 2];
            for (int p = 0; p < sound.Length; p += piece.Length) { int n = System.Math.Min(piece.Length, sound.Length - p); System.Array.Copy(sound, p, piece, 0, n); Pantheon.Chime.Hear(piece, n); }
        }
        // For -Isolation: how strong 19,000 Hz was, in dB under full, in what a program played.
        static double re, im; static long at;
        public static void Listen(int program) { re = im = 0; at = 0; Pantheon.GameSound.Use("test", program, Tone); }
        public static long Frames { get { return at; } }
        public static double Level() { Pantheon.GameSound.Leave("test"); return at == 0 ? -999 : 20 * System.Math.Log10(2 * System.Math.Sqrt(re * re + im * im) / at + 1e-12); }
        static void Tone(float[] s, int count) { for (int i = 0; i < count; i += 2, at++) { double a = 2 * System.Math.PI * 19000 * at / 48000; re += s[i] * System.Math.Cos(a); im += s[i] * System.Math.Sin(a); } }
        public static byte[] Wave(int seconds)
        {
            int n = seconds * 48000; var m = new System.IO.MemoryStream(); var w = new System.IO.BinaryWriter(m);
            w.Write(0x46464952); w.Write(36 + n * 2); w.Write(0x45564157); w.Write(0x20746D66); w.Write(16); w.Write((short)1); w.Write((short)1);
            w.Write(48000); w.Write(96000); w.Write((short)2); w.Write((short)16); w.Write(0x61746164); w.Write(n * 2);
            for (int i = 0; i < n; i++) w.Write((short)(33 * System.Math.Sin(2 * System.Math.PI * 19000 * i / 48000.0)));
            w.Flush(); return m.ToArray();
        }
    }
}
'@
$add = @{ TypeDefinition = $source + $maker; Language = 'CSharp' }
if ($PSVersionTable.PSVersion.Major -le 5) { $add.ReferencedAssemblies = 'System.Core' }
Add-Type @add
$script:run = 0; $script:bad = 0
function Test-Sound([string]$Name, [scriptblock]$Body) {
    $script:run++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:bad++; Write-Output "FAIL $Name$said" }
}
# How many chimes the listener counts in a made-up sound.
function Measure-Chimes([float[]]$Sound, [int]$Piece = 480) {
    [Pantheon.Chime]::Stop(); [PantheonSoundTest.Maker]::Hand($Sound, $Piece); [Pantheon.Chime]::HitsWithin(60000)
}
$at = [double[]](1.0, 2.5, 4.0); $none = [double[]]@()
Test-Sound 'Chime: three bells behind noise are heard, however loud the game is set' {
    $loud = Measure-Chimes ([PantheonSoundTest.Maker]::Sound(5.5, 1, $at, 0.1, $false)); $quiet = Measure-Chimes ([PantheonSoundTest.Maker]::Sound(5.5, 0.005, $at, 0.1, $false))
    $loud -ge 3 -and $loud -le 6 -and $quiet -eq $loud }
Test-Sound 'Chime: noise alone, and a held note of music in it, are no chime' {
    (Measure-Chimes ([PantheonSoundTest.Maker]::Sound(8, 1, $none, 0, $false))) -eq 0 -and (Measure-Chimes ([PantheonSoundTest.Maker]::Sound(8, 1, $none, 0, $true))) -eq 0 }
Test-Sound 'Chime: the same count in whatever pieces Windows hands the sound over' {
    $s = [PantheonSoundTest.Maker]::Sound(5.5, 1, $at, 0.1, $true); $n = Measure-Chimes $s
    $n -ge 3 -and (Measure-Chimes $s 441) -eq $n -and (Measure-Chimes $s 7) -eq $n -and (Measure-Chimes $s 60000) -eq $n }
Test-Sound 'Chime: stopped, it has forgotten what it heard' {
    [void](Measure-Chimes ([PantheonSoundTest.Maker]::Sound(3, 1, $at, 0.1, $false))); $since = [Pantheon.Chime]::Since(); [Pantheon.Chime]::Stop(); $since -ge 0 -and $since -lt 5000 -and [Pantheon.Chime]::Since() -eq -1 -and [Pantheon.Chime]::HitsWithin(60000) -eq 0 }
Test-Sound 'Game sound: with no game there is no program to listen to, and nothing starts' {
    [Pantheon.Chime]::Start([Pantheon.GameSound]::ProcessOf([IntPtr]::Zero))
    [Pantheon.GameSound]::ProcessId -eq 0 -and -not [Pantheon.GameSound]::Listening -and [Pantheon.GameSound]::Error -eq '' }
Test-Sound 'Chime: a minute of sound is listened to in under 2 s of work (0.4 s measured; the limit is wide for a busy PC)' {
    $s = [PantheonSoundTest.Maker]::Sound(20, 1, $none, 0, $false); [void](Measure-Chimes $s); $sw = [Diagnostics.Stopwatch]::StartNew(); foreach ($i in 1..3) { [PantheonSoundTest.Maker]::Hand($s, 480) }; $ms = $sw.ElapsedMilliseconds; Write-Output "     ($ms ms)" | Out-Host; $ms -lt 2000 }
Test-Sound 'Game sound: no code of Pantheon listens to the whole PC or the microphone' {
    # Those need Windows' list of sound devices (and an old way in, waveIn); the sound of one program doesn't.
    $code = @(Get-ChildItem -LiteralPath (Join-Path $repo 'helper') -Recurse -File | Where-Object { $_.Extension -in '.cs', '.psm1', '.ps1' })
    $hits = @($code | Select-String -Pattern 'IMMDeviceEnumerator|GetDefaultAudioEndpoint|BCDE0395|waveInOpen|mciSendString')
    $hits.Count -eq 0 -and $source.Contains('VAD\\Process_Loopback') }
if ($Isolation) {
    $play = New-Object System.Media.SoundPlayer (New-Object IO.MemoryStream (, [PantheonSoundTest.Maker]::Wave(8)))
    $hear = { param([int]$Program)
        [PantheonSoundTest.Maker]::Listen($Program); Start-Sleep -Milliseconds 3000
        $on = [Pantheon.GameSound]::Listening; $why = [Pantheon.GameSound]::Error; $n = [PantheonSoundTest.Maker]::Frames; $db = [math]::Round([PantheonSoundTest.Maker]::Level(), 1)
        Start-Sleep -Milliseconds 300; [pscustomobject]@{ On = $on; Error = $why; Frames = $n; Db = $db } }
    $play.Play(); $own = & $hear $PID; $other = & $hear (Get-Process -Name explorer | Select-Object -First 1).Id; $play.Stop()
    Write-Output "This program: listening $($own.On), $($own.Frames) moments of sound, the tone at $($own.Db) dB $($own.Error)"
    Write-Output "Explorer:     listening $($other.On), $($other.Frames) moments of sound, the tone at $($other.Db) dB $($other.Error)"
    Test-Sound 'Isolation: the tone is heard in the program that plays it' { $own.On -and $own.Db -gt -90 }
    Test-Sound 'Isolation: and not in another program at the same time' { $other.On -and $other.Db -lt $own.Db - 40 }
}
Write-Output "$script:run checks, $script:bad failed"
if ($script:bad) { exit 1 }
