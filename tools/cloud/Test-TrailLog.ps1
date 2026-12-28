# The trail of a mission against the places the game's log gives in it (TrailWide.CheckLog in helper/PantheonTrailWide.cs), on
# made-up walks: metres with z up the map, a quarter turn, most places of things the player was never at. What agrees by
# chance alone, or only seen in a mirror, must not count. Exit code 1 when a check fails.
# Runs in the cloud (tools/test-cloud.sh tiles) and from tools/Test-Pantheon.ps1.
param([string]$Helper = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
if (-not $Helper) { $Helper = Join-Path $root 'helper' }
$test = @'
using System.Reflection;
namespace Pantheon {
public static class LogTest {
    const BindingFlags All = BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.Instance; const long Start = 1700000000000;
    // Ten minutes over a level, never the same way twice: map px at a time (ms).
    static double[] At(long t) { double s = t / 1000.0; return new[] { 400 + 330 * Math.Sin(s / 71) + 60 * Math.Sin(s / 9.7), 300 + 240 * Math.Cos(s / 47 + 1) + 40 * Math.Sin(s / 6.1) }; }
    // way: where the player was; n places the player was at (metres, z up; quarter turns, map px a metre), odd ones elsewhere.
    static TrailWide Made(Func<long, double[]> way, long most, int n, int odd, int turn, double size, bool down, long late, bool own, bool leaps = false)
    {
        var w = new TrailWide(); var pt = typeof(TrailWide).GetNestedType("Panel", BindingFlags.NonPublic | BindingFlags.Public); var p = Activator.CreateInstance(pt, true); var run = new List<TrailWide.Spot>();
        for (long t = 0; t <= most; t += 500) { var a = way(t); run.Add(new TrailWide.Spot { X = a[0], Y = a[1], At = Start + t, To = Start + t, Sure = true }); }
        pt.GetField("Path", All).SetValue(p, new List<List<TrailWide.Spot>> { run }); ((System.Collections.IList)typeof(TrailWide).GetField("panels", All).GetValue(w)).Add(p); var r = new Random(5);
        for (int i = 0; i < n + odd; i++)
        {
            long t = most * (i + 1) / (n + odd + 2); double[] a = i * n / (n + odd) != (i + 1) * n / (n + odd) ? way(t) : new[] { r.NextDouble() * 800, r.NextDouble() * 600 };
            double u = (a[0] - 90) / size, v = (a[1] - 40) / size, x = turn == 1 ? v : turn == 2 ? -u : turn == 3 ? -v : u, y = turn == 1 ? -u : turn == 2 ? -v : turn == 3 ? u : v, z = down ? y : -y;
            if (leaps) w.LogJumps.Add(Start + t - late); if (own) w.AddLog(Start + t - late, x + 500, z - 200); else w.AddThing(Start + t - late, x + 500, z - 200);
        }
        typeof(TrailWide).GetMethod("CheckLog", All).Invoke(w, null); return w;
    }
    static string Of(TrailWide w) { return "on " + w.LogOn + " used " + w.LogUsed + " bad " + w.LogBad + " off " + w.LogOff.ToString("0.0") + " size " + w.PerMetre.ToString("0.000") + " clock " + w.Clock; }
    public static int N; public static List<string> Out = new List<string>(); static void Ck(string what, bool ok, string got) { N++; if (!ok) Out.Add("FAIL " + what + " (" + got + ")"); }
    public static void Run()
    {
        TrailWide w; const long Ten = 600000;
        for (int turn = 0; turn < 4; turn++) { w = Made(At, Ten, 14, 26, turn, 1.17, false, 0, false); Ck("a third of the places are the player's, the map turned " + 90 * turn + " degrees: found", w.LogOn == 0 && w.LogUsed >= 14 && w.LogUsed <= 18 && w.LogOff < 3 && Math.Abs(w.PerMetre - 1.17) < 0.03, Of(w)); }
        w = Made(At, Ten, 14, 26, 1, 1.17, true, 0, false); Ck("the same with z down the map (a mirror): not taken", w.LogOn == -1 && w.LogUsed == 0, Of(w));
        w = Made(At, Ten, 0, 40, 0, 1.17, false, 0, false); Ck("places the player was never at: no agreement", w.LogOn == -1 && w.LogUsed == 0, Of(w));
        w = Made(At, Ten, 3, 0, 0, 1.17, false, 0, true); Ck("three places are too few", w.LogOn == -1, Of(w));
        w = Made(At, Ten, 24, 0, 2, 0.8, false, 0, true); Ck("another size of the map is found too", w.LogOn == 0 && Math.Abs(w.PerMetre - 0.8) < 0.02 && w.LogUsed == 24, Of(w));
        w = Made(At, Ten, 30, 0, 0, 1.17, false, 1500, true); Ck("a log that is a second and a half behind: its delay is found", w.LogOn == 0 && Math.Abs(w.Clock - 1500) <= 250, Of(w));
        w = Made(At, Ten, 24, 0, 0, 1.17, false, 0, true, true); Ck("a teleport's place is where the player lands: not compared with the trail", w.LogOn == -1, Of(w));
        w = Made(delegate(long t) { return new[] { 400 + 3 * Math.Sin(t / 900.0), 300 + 3 * Math.Cos(t / 700.0) }; }, Ten, 30, 0, 0, 1.17, false, 0, true); Ck("a player who stood in one place says nothing", w.LogOn == -1, Of(w));
        // Short, as in tools/Test-Pantheon.ps1: a walk of half a minute, nine places of the player's own.
        w = Made(delegate(long t) { double d = t / 500.0 * 3; return d < 63 ? new[] { 30 + d * 0.95, 20 + d * 0.32 } : d < 113 ? new[] { 90 + d - 63, 40 } : new[] { 140 + (d - 113) * 0.66, 40 + (d - 113) * 0.75 }; }, 31000, 9, 0, 0, 0.5, false, 0, true);
        Ck("a short walk, nine places", w.LogOn == 0 && w.LogUsed == 9 && w.LogOff < 1.5 && Math.Abs(w.PerMetre - 0.5) < 0.02, Of(w));
    }
}
}
'@
# One file: every file's own 'using' lines first, then their code.
$all = @('PantheonTrailWide.cs', 'PantheonTileLib.cs' | ForEach-Object { [System.IO.File]::ReadAllText((Join-Path $Helper $_)) }) + $test
$use = [regex]'(?m)^using [A-Za-z.]+;\r?$'
$src = ((@($all | ForEach-Object { $use.Matches($_) | ForEach-Object { $_.Value.Trim() } }) | Select-Object -Unique) -join "`n") + "`n" + (@($all | ForEach-Object { $use.Replace($_, '') }) -join "`n")
$refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @(Get-ChildItem -LiteralPath (Join-Path $PSHOME 'ref') -Filter '*.dll' | ForEach-Object { $_.FullName }) + @('System.Drawing.Common.dll', 'System.Private.Windows.Core.dll' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ }) } else { 'System.Drawing', 'System.Core' })
Add-Type -TypeDefinition $src -Language CSharp -ReferencedAssemblies $refs -IgnoreWarnings -WarningAction SilentlyContinue
[Pantheon.LogTest]::Run()
$bad = @([Pantheon.LogTest]::Out); $bad
"$([Pantheon.LogTest]::N - $bad.Count) of $([Pantheon.LogTest]::N) log place checks passed"
exit [int][bool]$bad.Count
