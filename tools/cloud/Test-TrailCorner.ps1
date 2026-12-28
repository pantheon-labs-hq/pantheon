# A mission followed on the small map in the corner alone (helper/PantheonTrailWide.cs), on made-up looks: little shows round
# the player, so the pieces close no room, and now and then two looks fit nowhere but each other. The whole path must still be
# on the map kept after the mission. Exit code 1 when a check fails.
# Runs in the cloud (tools/test-cloud.sh tiles) and from tools/Test-Pantheon.ps1.
param([string]$Helper = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
if (-not $Helper) { $Helper = Join-Path $root 'helper' }
$test = @'
using System.Linq;
using System.Reflection;
namespace Pantheon {
public static class CornerTest {
    const int S = WideLook.N;
    // Lines in map px: x, y, x, y. Walls that never close, and things that stand between them; elsewhere another place, all round things.
    static readonly double[][] Here = { new double[] { -80, -30, 60, -30 }, new double[] { 70, -30, 70, -70 }, new double[] { 90, -30, 330, -30 }, new double[] { -80, 34, 130, 34 }, new double[] { 150, 34, 330, 34 }, new double[] { -10, -14, 14, -14, 14, 6, -6, 6 }, new double[] { 40, 10, 52, 22, 64, 10 }, new double[] { 84, -20, 84, 8, 100, 8 }, new double[] { 118, 20, 136, 2, 150, 12 }, new double[] { 164, -30, 164, -8 }, new double[] { 178, 24, 200, 24, 200, 4 }, new double[] { 214, -18, 232, -6, 226, 14 }, new double[] { 246, 34, 246, 12, 262, 12 } };
    static readonly double[][] Else = new[] { Ring(0, 0, 26), Ring(-34, 20, 17), Ring(30, -36, 21), Ring(38, 30, 13), Ring(-28, -44, 11), Ring(-60, -14, 19), Ring(4, 58, 15), Ring(66, 0, 14) };
    static double[] Ring(double x, double y, double r) { var o = new double[50]; for (int i = 0; i < 25; i++) { o[2 * i] = x + r * Math.Cos(i * Math.PI / 12); o[2 * i + 1] = y + r * Math.Sin(i * Math.PI / 12); } return o; }
    static WideLook Look(double[][] lines, double x, double y, long at)
    {
        var g = new byte[S * S]; for (int i = 0; i < g.Length; i++) g[i] = 60; double c = WideLook.R;
        foreach (var l in lines) for (int i = 2; i < l.Length; i += 2)
        {
            double ax = 2 * (l[i - 2] - x) + c, ay = 2 * (l[i - 1] - y) + c, bx = 2 * (l[i] - x) + c, by = 2 * (l[i + 1] - y) + c; int n = 2 * (int)Math.Max(Math.Abs(bx - ax), Math.Abs(by - ay)) + 1;
            for (int k = 0; k <= n; k++) for (int q = 0; q < 4; q++) { int u = (int)(ax + (bx - ax) * k / n) + q % 2, v = (int)(ay + (by - ay) * k / n) + q / 2; if ((uint)u < S && (uint)v < S) g[v * S + u] = 170; }
        }
        // (white: not the map. The small map shows a circle of some 90 map px round the player)
        var row = new byte[3 * S]; Func<int, byte[]> of = delegate(int yy) { for (int xx = 0; xx < S; xx++) { byte b = (xx - c) * (xx - c) + (yy - c) * (yy - c) > 180 * 180 ? (byte)255 : g[yy * S + xx]; row[3 * xx] = row[3 * xx + 1] = row[3 * xx + 2] = b; } return row; };
        var take = typeof(TrailWide).GetMethods(BindingFlags.NonPublic | BindingFlags.Static).Single(m => m.Name == "Take" && m.GetParameters().Length == 5); return (WideLook)take.Invoke(null, new object[] { of, S, S, at, S * S / 25 });
    }
    // twice: two looks in the middle show another place. level: the small map's or the big one's.
    static string Walk(bool twice, int level, out double covered, out int maps)
    {
        var w = new TrailWide(); var p = new List<float>(); var t = new List<long>(); long start = 1700000000000;
        for (int i = 0; i < 12; i++) { double x = 20 * i; var k = Look(twice && (i == 5 || i == 6) ? Else : Here, twice && (i == 5 || i == 6) ? 10 * (i - 5) : x, 0, start + 2000 * i); k.Level = level; k.Page = -7; bool odd = twice && (i == 5 || i == 6); k.Posed = !odd; k.Nx = x; w.Add(k); }
        for (int i = 0; i <= 110; i++) { p.Add(2 * i); p.Add(0); t.Add(start + 200 * i); }
        w.AddPath(-7, level, p.ToArray(), t.ToArray(), t.ToArray()); bool made = w.Build(null); covered = w.Covered; maps = w.Looks.Where(k => k.Map >= 0).Select(k => k.Map).Distinct().Count(); return (made ? "made" : "none") + ", covered " + covered.ToString("0.00") + ", maps of the looks " + string.Join(" ", w.Looks.Select(k => k.Map.ToString()).ToArray());
    }
    public static int N; public static List<string> Out = new List<string>(); static void Ck(string what, bool ok, string got) { N++; if (!ok) Out.Add("FAIL " + what + " (" + got + ")"); }
    public static void Run()
    {
        double c; int m; string s = Walk(false, TrailWide.CornerLevel, out c, out m); Ck("the small map alone, no room closed: the whole path is kept", c > 0.99 && m == 1, s);
        s = Walk(true, TrailWide.CornerLevel, out c, out m); Ck("two looks that fit only each other leave no gap in the path", c > 0.99 && m == 2, s);
        s = Walk(false, 0, out c, out m); Ck("on the big map lines that close no room are still no map", c < 0.01 || s.StartsWith("none"), s);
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
[Pantheon.CornerTest]::Run()
$bad = @([Pantheon.CornerTest]::Out); $bad
"$([Pantheon.CornerTest]::N - $bad.Count) of $([Pantheon.CornerTest]::N) small map checks passed"
exit [int][bool]$bad.Count
