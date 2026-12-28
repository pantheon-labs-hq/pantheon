# Rooms the game takes off its own map again (helper/PantheonTrailWide.cs), on made-up looks: a room shown for a few seconds
# only, while the player ran through it, must be on the map kept after the mission. And a place put
# far off for one moment is no way walked. And what lies loose beside the map is not shown (TrailWide.Tidy): scraps of the scene,
# rooms in tatters that nobody was in. Exit code 1 when a check fails.
# Runs in the cloud (tools/test-cloud.sh tiles) and from tools/Test-Pantheon.ps1.
param([string]$Helper = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
if (-not $Helper) { $Helper = Join-Path $root 'helper' }
$test = @'
using System.Linq;
using System.Reflection;
namespace Pantheon {
public static class GoneTest {
    const int S = WideLook.N;
    // Lines in map px: x, y, x, y. Three rooms in a row with open ways between them, and things that stand in them.
    static readonly double[][] First = { new double[] { 0, -4, 0, -60, -120, -60, -120, 50, 0, 50, 0, 4 }, new double[] { -90, -40, -60, -40, -60, -20, -90, -20, -90, -40 }, new double[] { -50, 20, -30, 34, -44, 40, -50, 20 }, new double[] { -100, 10, -80, 10, -80, 30 } };
    static readonly double[][] Mid = { new double[] { 0, -4, 14, -4, 14, -40, 110, -40, 110, -4, 124, -4 }, new double[] { 0, 4, 14, 4, 14, 66, 110, 66, 110, 4, 124, 4 }, new double[] { 40, 24, 64, 24, 64, 48, 40, 48, 40, 24 }, new double[] { 80, -30, 96, -20, 84, -14, 80, -30 } };
    static readonly double[][] Last = { new double[] { 124, -4, 124, -80, 260, -80, 260, 60, 124, 60, 124, 4 }, new double[] { 150, -60, 180, -60, 180, -34, 150, -60 }, new double[] { 200, 20, 236, 20, 236, 44, 200, 44, 200, 20 }, new double[] { 220, -50, 240, -30 } };
    static WideLook Look(IEnumerable<double[]> lines, double x, double y, long at)
    {
        var g = new byte[S * S]; for (int i = 0; i < g.Length; i++) g[i] = 60; double c = WideLook.R;
        foreach (var l in lines) for (int i = 2; i < l.Length; i += 2)
        {
            double ax = 2 * (l[i - 2] - x) + c, ay = 2 * (l[i - 1] - y) + c, bx = 2 * (l[i] - x) + c, by = 2 * (l[i + 1] - y) + c; int n = 2 * (int)Math.Max(Math.Abs(bx - ax), Math.Abs(by - ay)) + 1;
            for (int k = 0; k <= n; k++) for (int q = 0; q < 4; q++) { int u = (int)(ax + (bx - ax) * k / n) + q % 2, v = (int)(ay + (by - ay) * k / n) + q / 2; if ((uint)u < S && (uint)v < S) g[v * S + u] = 170; }
        }
        var row = new byte[3 * S]; Func<int, byte[]> of = delegate(int yy) { for (int xx = 0; xx < S; xx++) row[3 * xx] = row[3 * xx + 1] = row[3 * xx + 2] = g[yy * S + xx]; return row; };
        var take = typeof(TrailWide).GetMethods(BindingFlags.NonPublic | BindingFlags.Static).Single(m => m.Name == "Take" && m.GetParameters().Length == 5); return (WideLook)take.Invoke(null, new object[] { of, S, S, at, S * S / 25 });
    }
    const long Start = 1700000000000;
    // From the first room (30 s) through the middle one (6 s) into the last (60 s). gone: the middle one is on the map only while
    // the player is in it. far: one place far off for a moment, in the last room.
    static System.Collections.IList Go(bool gone, bool far)
    {
        var w = new TrailWide(); var p = new List<float>(); var t = new List<long>();
        Func<double, double> X = delegate(double s) { return s < 30 ? -100 + 3 * s : s < 36 ? -10 + 24 * (s - 30) : 134 + 1.6 * (s - 36); };
        for (int s = 0; s < 96; s += 2)
        {
            var l = new List<double[]>(First); if (s >= 28) l.AddRange(Last); if (s >= 28 && (!gone || s <= 36)) l.AddRange(Mid);
            var k = Look(l, X(s), 0, Start + 1000 * s); k.Page = -7; k.Posed = true; k.Nx = X(s); w.Add(k);
        }
        for (int i = 0; i <= 470; i++) { double s = i / 5.0; if (far && s > 70 && s < 74) { if (i == 360) { p.Add((float)X(s) + 10); p.Add(-70); t.Add(Start + 200 * i); } continue; } p.Add((float)X(s)); p.Add(0); t.Add(Start + 200 * i); }
        w.AddPath(-7, 0, p.ToArray(), t.ToArray(), t.ToArray());
        w.Build(null); return (System.Collections.IList)Field(w, "panels");
    }
    static object Field(object o, string name) { return o.GetType().GetField(name, BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.Instance).GetValue(o); }
    // The part of the way in the middle room that has a floor under it, and how far off the way goes at most.
    static double Floor(object panel, out double off)
    {
        var plan = (TrailWide.Plan)Field(panel, "P"); int all = 0, on = 0; off = 0; var ys = new List<double>(); var spots = ((List<List<TrailWide.Spot>>)Field(panel, "Path")).SelectMany(r => r).ToList();
        // (the map is turned so that the first way goes up: a place is told by its time)
        TrailWide.Spot a = spots.First(), b = spots.Last(); double dx = b.X - a.X, dy = b.Y - a.Y, d = Math.Sqrt(dx * dx + dy * dy);
        foreach (var e in spots)
        {
            off = Math.Max(off, Math.Abs((e.X - a.X) * dy - (e.Y - a.Y) * dx) / d); double s = (e.At - Start) / 1000.0; if (s < 31.5 || s > 34) continue; all++;
            int x = (int)((e.X - plan.X0) * 2), y = (int)((e.Y - plan.Y0) * 2); if ((uint)x < (uint)plan.W && (uint)y < (uint)plan.H && plan.Room[y * plan.W + x] > 0) on++;
        }
        return on / (double)Math.Max(1, all);
    }
    // Rooms by hand, in cells: 1 walked in; 2 beside it, closed; 3 beside it, in tatters; 4 far off, closed, with a door; 5 far off, closed, no
    // door; 6 far off, in tatters. Lines: one at room 1's edge, one far off, one along the path beyond the room. walk: the player was in room 1.
    static TrailWide.Plan Loose(bool walk)
    {
        var p = new TrailWide.Plan { W = 600, H = 300, X0 = -50, Y0 = -20, Wall = new byte[180000], Room = new int[180000], Rooms = 6 }; int W = p.W;
        Action<int, int, int, bool> room = delegate(int id, int x0, int y0, bool closed) { for (int y = y0; y < y0 + 60; y++) for (int x = x0; x < x0 + 80; x++) { bool e = x == x0 || y == y0 || x == x0 + 79 || y == y0 + 59; if (!e) p.Room[y * W + x] = id; else if (closed || (x + y) % 40 < 20) p.Wall[y * W + x] = 1; } };
        room(1, 100, 100, true); room(2, 181, 100, true); room(3, 100, 38, false); room(4, 400, 20, true); room(5, 400, 120, true); room(6, 400, 220, false);
        for (int i = 0; i < 40; i++) { p.Wall[165 * W + 110 + i] = p.Wall[161 * W + 110 + i] = 1; p.Wall[280 * W + 30 + i] = 1; p.Wall[130 * W + 40 + i] = 1; } p.Doors.Add(new TrailWide.Door { X = 170, Y = 0, A = 4, End = true }); p.Doors.Add(new TrailWide.Door { X = 170, Y = 100, A = 6, End = true });
        p.Way.Add(walk ? new float[] { -30, 47, 10, 47, 30, 50 } : new float[] { -45, -15, -40, -15 }); return p;
    }
    static void Tidied()
    {
        var p = Loose(true); int gone = TrailWide.Tidy(p); Predicate<int> has = delegate(int id) { return Array.IndexOf(p.Room, id) >= 0; }; Func<int, int, bool> line = delegate(int x, int y) { return p.Wall[y * p.W + x] != 0; };
        Ck("the room walked in and the closed one beside it stay", has(1) && has(2), ""); Ck("a room in tatters that nobody was in goes, beside the map and far off", !has(3) && !has(6), ""); Ck("a closed room far off stays with a door and goes without", has(4) && !has(5), ""); Ck("it says how many went", gone == 3, gone + "");
        Ck("a line at a room and one along the path stay, a loose one goes", line(120, 161) && line(50, 130) && !line(50, 280), ""); Ck("the lines of what went go too, those of what stays do not", !line(400, 150) && line(100, 130) && line(400, 50), ""); Ck("so does its door", p.Doors.Count == 1, p.Doors.Count + "");
        p = Loose(false); gone = TrailWide.Tidy(p); Ck("a map with no room walked in stays as it is", gone == 0 && has(3) && has(6) && line(50, 280), "");
    }
    public static int N; public static List<string> Out = new List<string>(); static void Ck(string what, bool ok, string got) { N++; if (!ok) Out.Add("FAIL " + what + " (" + got + ")"); }
    public static void Run()
    {
        double off; var ps = Go(false, false); double f = Floor(ps[0], out off); Ck("a room that stays on the game's map has its floor", ps.Count == 1 && f > 0.8, ps.Count + " maps, floor " + f.ToString("0.00"));
        ps = Go(true, false); f = Floor(ps[0], out off); Ck("a room the game took away again has its floor all the same", ps.Count == 1 && f > 0.8, ps.Count + " maps, floor " + f.ToString("0.00")); Ck("the way through it is straight", off < 6, "off by " + off.ToString("0.0"));
        ps = Go(true, true); Floor(ps[0], out off); Ck("one place far off for a moment is no way walked", off < 6, "off by " + off.ToString("0.0")); Tidied();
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
[Pantheon.GoneTest]::Run()
$bad = @([Pantheon.GoneTest]::Out); $bad
"$([Pantheon.GoneTest]::N - $bad.Count) of $([Pantheon.GoneTest]::N) checks of rooms the game took away passed"
exit [int][bool]$bad.Count
