# Finished tiles on the map kept after a mission (TileDraw in helper/PantheonTileLib.cs), on a made-up level: a first mission
# shows every room whole, so the library has them; later missions show the level again, turned, blurred, in part, with a room
# used twice or with one the library does not know. The kept map must then hold the library's rooms where they belong, and
# nothing that isn't there. Exit code 1 when a check fails. -Pictures: a folder for the maps before and after (.pgm).
# Runs in the cloud (tools/test-cloud.sh tiles) and from tools/Test-Pantheon.ps1.
param([string]$Helper = '', [string]$Pictures = '', [switch]$Log)
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
if (-not $Helper) { $Helper = Join-Path $root 'helper' }
$test = @'
using System.Linq;
namespace Pantheon {
public static class DrawTest {
    // Rooms round their own middle, fine cells: the outline with its door niches, then what stands inside. Each door is a place
    // on the outline and the way out of it (0 right, 1 down, 2 left, 3 up).
    class Room { public double[] Edge; public double[][] In; public double[][] Doors; }
    static readonly Dictionary<string, Room> Rooms = new Dictionary<string, Room> {
        { "hall", new Room { Edge = new double[] { -110, -70, 40, -70, 70, -40, 110, -40, 110, 70, -60, 70, -60, 40, -110, 40 }, In = new[] { new double[] { -70, -40, -20, -40, -20, 0, -70, 0, -70, -40 }, new double[] { 30, 20, 80, 20 }, new double[] { 10, -70, 10, -30 } }, Doors = new[] { new double[] { 110, 10, 0 }, new double[] { -110, -10, 2 }, new double[] { 20, 70, 1 } } } },
        // (the hall with a little more ground beside its last wall)
        { "hallmore", new Room { Edge = new double[] { -110, -70, 40, -70, 70, -40, 110, -40, 110, 70, -60, 70, -60, 40, -80, 40, -80, 126, -104, 126, -104, 40, -110, 40 }, In = new[] { new double[] { -70, -40, -20, -40, -20, 0, -70, 0, -70, -40 }, new double[] { 30, 20, 80, 20 }, new double[] { 10, -70, 10, -30 } }, Doors = new[] { new double[] { 110, 10, 0 }, new double[] { -110, -10, 2 }, new double[] { 20, 70, 1 } } } },
        { "round", new Room { Edge = Enumerable.Range(0, 12).SelectMany(i => new[] { 80 * Math.Cos((i + 0.5) * Math.PI / 6), 80 * Math.Sin((i + 0.5) * Math.PI / 6) }).ToArray(), In = new[] { new double[] { -30, -30, 20, -30, 20, 10 }, new double[] { -40, 20, -10, 45 } }, Doors = new[] { new double[] { -77, 0, 2 }, new double[] { 77, 0, 0 }, new double[] { 0, 77, 1 } } } },
        { "store", new Room { Edge = new double[] { -90, -50, 90, -50, 90, 20, 50, 60, -90, 60 }, In = new[] { new double[] { -60, -20, -20, -20, -20, 25, -60, 25, -60, -20 }, new double[] { 20, -50, 20, -10, 60, -10 }, new double[] { 0, 30, 30, 30 } }, Doors = new[] { new double[] { -90, 5, 2 }, new double[] { 0, -50, 3 }, new double[] { 90, -15, 0 } } } },
        // (as the store on its way in, another room further on)
        { "shed", new Room { Edge = new double[] { -90, -50, 30, -50, 30, -90, 120, -90, 120, 60, -90, 60 }, In = new[] { new double[] { -60, -20, -20, -20, -20, 25, -60, 25, -60, -20 }, new double[] { 60, -40, 60, 30 } }, Doors = new[] { new double[] { -90, 5, 2 }, new double[] { 120, -10, 0 } } } },
        { "bend", new Room { Edge = new double[] { -50, -20, 30, -20, 30, 60, -10, 60, -10, 20, -50, 20 }, In = new double[0][], Doors = new[] { new double[] { -50, 0, 2 }, new double[] { 10, 60, 1 } } } } };
    class Put { public string Name; public double X, Y; public int Quarter; }
    static TrailWide.Sharp s; static Func<double, double, bool> shown; static double turn, ox, oy; static int strong; static double half = 13; static Random rnd = new Random(5);
    static double[] At(double x, double y) { double a = turn * Math.PI / 180, c = Math.Cos(a), n = Math.Sin(a); return new[] { c * x - n * y + ox, n * x + c * y + oy }; }
    static void Dot(double lx, double ly, int v) { if (!shown(lx, ly)) return; var q = At(lx, ly); double x = q[0], y = q[1]; int cx = (int)Math.Round(x), cy = (int)Math.Round(y); for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { double d = Math.Sqrt((cx + i - x) * (cx + i - x) + (cy + j - y) * (cy + j - y)); int k = (cy + j) * s.W + cx + i, z = (int)Math.Min(v, v * Math.Max(0, 1.4 - d / 1.4)); if (z > s.V[k]) s.V[k] = (byte)z; } }
    static double[] Of(Put p, double x, double y) { for (int i = 0; i < p.Quarter; i++) { double t = x; x = -y; y = t; } return new[] { p.X + x, p.Y + y }; }
    static void Line(Put p, params double[] l) { for (int i = 2; i < l.Length; i += 2) { var a = Of(p, l[i - 2], l[i - 1]); var b = Of(p, l[i], l[i + 1]); double dx = b[0] - a[0], dy = b[1] - a[1]; int n = 2 * (int)Math.Max(Math.Abs(dx), Math.Abs(dy)) + 1; for (int k = 0; k <= n; k++) Dot(a[0] + dx * k / n, a[1] + dy * k / n, strong); } }
    // A room's door niche: 30 wide, 12 out; its end is where the next room's begins.
    static void Draw(Put p)
    {
        var r = Rooms[p.Name]; var e = new List<double>(r.Edge); int n = e.Count / 2; var gaps = r.Doors;
        for (int i = 0; i < n; i++)
        {
            double x0 = e[2 * i], y0 = e[2 * i + 1], x1 = e[(2 * i + 2) % (2 * n)], y1 = e[(2 * i + 3) % (2 * n)], dx = x1 - x0, dy = y1 - y0, l = Math.Sqrt(dx * dx + dy * dy); bool cut = false;
            foreach (var d in gaps)
            {
                double at = ((d[0] - x0) * dx + (d[1] - y0) * dy) / l, off = Math.Abs((d[0] - x0) * dy - (d[1] - y0) * dx) / l; if (off > 3 || at < 12 || at > l - 12) continue; cut = true; double ux = dx / l, uy = dy / l, a = d[2] * Math.PI / 2, vx = 12 * Math.Cos(a), vy = 12 * Math.Sin(a), gx = d[0] - half * ux, gy = d[1] - half * uy, hx = d[0] + half * ux, hy = d[1] + half * uy;
                Line(p, x0, y0, gx, gy, gx + vx, gy + vy, hx + vx, hy + vy, hx, hy, x1, y1);
            }
            if (!cut) Line(p, x0, y0, x1, y1);
        }
        foreach (var q in r.In) Line(p, q);
    }
    // b's door bd set to a's door ad.
    static Put Next(Put a, int ad, string b, int bd)
    {
        var d = Rooms[a.Name].Doors[ad]; var q = Rooms[b].Doors[bd]; int way = ((int)d[2] + a.Quarter) % 4, turned = ((way + 2 - (int)q[2]) % 4 + 4) % 4; var at = Of(a, d[0], d[1]); double wx = Math.Round(Math.Cos(way * Math.PI / 2)), wy = Math.Round(Math.Sin(way * Math.PI / 2)); const double Between = 12 + 12 + 3;
        var p = new Put { Name = b, Quarter = turned }; var o = Of(p, q[0], q[1]); p.X = at[0] + wx * Between - o[0]; p.Y = at[1] + wy * Between - o[1]; return p;
    }
    static TrailWide.Plan Map(List<Put> level, double t, int v, Func<double, double, bool> see)
    {
        turn = t; ox = 900 + rnd.NextDouble(); oy = 900 + rnd.NextDouble(); strong = v; shown = see; s = new TrailWide.Sharp { W = 1800, H = 1800, Looks = 40 }; s.V = new byte[s.W * s.H]; s.Seen = new byte[s.V.Length]; double a = -t * Math.PI / 180, c = Math.Cos(a), n = Math.Sin(a);
        for (int y = 0; y < s.H; y++) for (int x = 0; x < s.W; x++) { double dx = x - ox, dy = y - oy; if (see(c * dx - n * dy, n * dx + c * dy)) s.Seen[y * s.W + x] = 40; } foreach (var p in level) Draw(p); var o = TrailWide.Cut(s);
        // (the player goes from room to room, as far as was seen)
        var w = new List<float>(); foreach (var p in level) for (int i = -1; i <= 1; i++) { var q = At(p.X + 4 * i, p.Y + 4 * i); if (see(p.X, p.Y)) { w.Add((float)(q[0] / 2 + s.X0)); w.Add((float)(q[1] / 2 + s.Y0)); } } o.Way.Add(w.ToArray()); return o;
    }
    static byte[] Whole(List<Put> level, TrailWide.Plan p)   // the level as it truly is, in the plan's cells
    {
        var was = s; s = new TrailWide.Sharp { W = 1800, H = 1800 }; s.V = new byte[s.W * s.H]; shown = delegate(double x, double y) { return true; }; strong = 230; foreach (var q in level) Draw(q); var o = new byte[p.W * p.H]; int l = (int)Math.Round(p.X0 * 2), t = (int)Math.Round(p.Y0 * 2);
        for (int y = 0; y < p.H; y++) for (int x = 0; x < p.W; x++) if (s.V[(y + t) * 1800 + x + l] >= 110) o[y * p.W + x] = 1; s = was; return o;
    }
    // How the drawn lines and the level's agree: { drawn lines that are none, the level's lines that are not drawn }, shares, 3 cells apart at most.
    static double[] Against(TrailWide.Plan p, List<Put> level) { var w = Whole(level, p); var a = TrailWide.Away(w, p.W, p.H); var b = TrailWide.Away(p.Wall, p.W, p.H); int n = 0, bad = 0, m = 0, not = 0; for (int i = 0; i < w.Length; i++) { if (p.Wall[i] != 0) { n++; if (a[i] > 3) bad++; } if (w[i] != 0) { m++; if (b[i] > 3) not++; } } return new[] { bad / (double)Math.Max(1, n), not / (double)Math.Max(1, m) }; }
    static void Save(string dir, string name, TrailWide.Plan p) { if (dir == "") return; using (var f = File.Create(Path.Combine(dir, name + ".pgm"))) { var h = System.Text.Encoding.ASCII.GetBytes("P5 " + p.W + " " + p.H + " 255\n"); f.Write(h, 0, h.Length); var b = new byte[p.W * p.H]; for (int i = 0; i < b.Length; i++) b[i] = (byte)(p.Wall[i] != 0 ? 240 : p.Room[i] != 0 ? 80 : 20); foreach (var d in p.Doors) for (int k = -3; k <= 3; k++) for (int j = -3; j <= 3; j++) { int x = (int)((d.X - p.X0) * 2) + k, y = (int)((d.Y - p.Y0) * 2) + j; if ((uint)x < (uint)p.W && (uint)y < (uint)p.H) b[y * p.W + x] = 160; } f.Write(b, 0, b.Length); } }
    public static int N; public static List<string> Out = new List<string>(); static void Ck(string what, bool ok, object got) { N++; if (!ok) Out.Add("FAIL " + what + " (" + got + ")"); }
    static string Say(double[] a) { return "not there " + a[0].ToString("0.000") + ", missing " + a[1].ToString("0.000"); }
    static byte[] lib; static TileLib Lib() { var l = lib == null ? new TileLib() : TileLib.From(lib); l.Place = "Lua"; return l; }

    class Word : ITileFixes { public string Right = ""; public List<string> Asked = new List<string>(); public HashSet<int> Apply(TrailWide.Plan p, string set) { return new HashSet<int>(); } public bool Reviewed(string t) { return t == Right; } public bool Barred(string t, double x, double y) { return false; } public void Differs(TileSheet k, TileDoor d) { Asked.Add(k.Ref); } public IEnumerable<TileSheet> Checked() { return new TileSheet[0]; } public void Learned(TrailWide.Plan p, Dictionary<int, string> tiles, string place, string set, long at) { } public string Retired(int scale) { return ""; } public void Save() { } }

    public static void Run(string dir, bool log)
    {
        if (log) TileDraw.Log = delegate(string m) { Console.WriteLine("  " + m); }; Func<double, double, bool> all = delegate(double x, double y) { return true; };
        var hall = new Put { Name = "hall" }; var round = Next(hall, 0, "round", 0); var store = Next(round, 1, "store", 0); var bend = Next(hall, 2, "bend", 0); var level = new List<Put> { hall, round, store, bend };
        for (int m = 0; m < 3; m++) { var l = Lib(); var p = Map(level, 90 * m, 230, all); l.Learn(p, "Orokin", new HashSet<TileSheet>()); if (m == 0) Save(dir, "0-learned", p); lib = l.Bytes(); }
        var L = Lib(); Ck("the library has the four rooms, finished", L.Tiles.Count == 4 && L.Tiles.All(t => t.Full), string.Join(" ", L.Tiles.Select(t => t.W + "x" + t.H + " q" + t.Q + " d" + t.Doors.Count)));

        Action<string, List<Put>, double, int, Func<double, double, bool>, int, int, double, double> go = delegate(string name, List<Put> lv, double t, int v, Func<double, double, bool> see, int laid, int parts, double wrong, double missing)
        {
            var l = Lib(); int had = l.Tiles.Count; var p = Map(lv, t, v, see); var was = Against(p, lv); Save(dir, name + "-mission", p); var sw = System.Diagnostics.Stopwatch.StartNew(); l.Learn(p, "Orokin", new HashSet<TileSheet>()); double ms = sw.ElapsedMilliseconds; int n = p.Laid.Count, q = p.Laid.Count(e => e.Part); int doors = p.Doors.Count; TileDraw.Put(p); var a = Against(p, lv); Save(dir, name + "-kept", p);
            string say = name + ": " + n + " finished, " + q + " of them seen in part, " + Say(a) + " (as seen: " + Say(was) + "), " + doors + " doors, " + ms + " ms"; if (log) Console.WriteLine(say + (l.DrawError == "" ? "" : " " + l.DrawError)); Ck(name, n == laid && q == parts && a[0] <= wrong && a[1] <= missing && l.DrawError == "", say);
        };
        go("the level again, turned", level, 90, 230, all, 4, 0, 0.01, 0.01);
        go("the level again, faint", level, 180, 130, all, 4, 0, 0.01, 0.01);
        go("half of the store in view", level, 0, 230, delegate(double x, double y) { return x < store.X + 5; }, 4, 1, 0.01, 0.01);
        go("half of the store in view, turned", level, 270, 200, delegate(double x, double y) { return x < store.X + 5; }, 4, 1, 0.01, 0.01);
        go("only the store's way in", level, 0, 230, delegate(double x, double y) { return x < store.X - 75; }, 3, 0, 0.01, 0.3);
        go("half of the round room, the store not seen", level, 0, 230, delegate(double x, double y) { return x < round.X + 10; }, 3, 1, 0.01, 0.07);
        var shed = Next(round, 1, "shed", 0); var other = new List<Put> { hall, round, shed, bend };
        go("a room the library lacks, half seen", other, 0, 230, delegate(double x, double y) { return x < shed.X + 5; }, 3, 0, 0.01, 0.4);
        go("a room the library lacks, all but its end seen", other, 0, 230, delegate(double x, double y) { return x < shed.X + 90; }, 3, 0, 0.01, 0.2);
        var twice = Next(store, 2, "round", 0); var again = new List<Put> { hall, round, store, bend, twice };
        go("the round room twice, the second half seen", again, 0, 230, delegate(double x, double y) { return x < twice.X + 10; }, 5, 1, 0.01, 0.01);
        go("two rooms in part, one behind the other", level, 90, 230, delegate(double x, double y) { return x < round.X + 20 || (x < store.X + 30 && y > round.Y - 25); }, 4, 2, 0.01, 0.01);
        // ---- cutting and knowing again ----
        // Ways wider than a door with the tiles' line across: they still end there.
        { half = 18; var p = Map(level, 90, 230, all); half = 13; Save(dir, "wide", p); Ck("four rooms with wide ways between them are cut apart", p.Rooms == 4 && p.Doors.Count >= 3, p.Rooms + " rooms, " + p.Doors.Count + " doors"); }
        { var l = Lib(); var p = Map(new List<Put> { new Put { Name = "hallmore" } }, 90, 230, all); l.Learn(p, "Orokin", new HashSet<TileSheet>()); Save(dir, "more", p); Ck("a known room with a little more ground is known again", l.New == 0 && l.Differently == 1 && l.Tiles.Count == 4, l.New + " new, " + l.Differently + " otherwise, " + l.Tiles.Count); }
        { var l = Lib(); l.Learn(Map(new List<Put> { new Put { Name = "shed" } }, 90, 230, all), "Orokin", new HashSet<TileSheet>()); Ck("a room that is like another at one end only is new", l.New == 1 && l.Differently == 0 && l.Doubted == 0 && l.Tiles.Count == 5, l.New + " new, " + l.Differently + " otherwise"); }
        Func<TrailWide.Plan> one = delegate
        {
            // (the round room and the store taken for one)
            var p = Map(new List<Put> { round, store }, 180, 230, all); var d = p.Doors.Find(delegate(TrailWide.Door e) { return e.A > 0 && e.B > 0; }); if (d == null) return p; for (int i = 0; i < p.Room.Length; i++) if (p.Room[i] == d.B) p.Room[i] = d.A;
            p.Doors.Remove(d); p.Maybe.Clear(); foreach (var e in p.Doors) { if (e.A == d.B) e.A = d.A; if (e.B == d.B) e.B = d.A; } p.Rooms = 1; return p;
        };
        { var l = Lib(); int seen = l.Tiles.Sum(t => t.Missions); l.Learn(one(), "Orokin", new HashSet<TileSheet>()); Ck("two known rooms taken for one are known as the two", l.New == 0 && l.Double == 1 && l.Tiles.Count == 4 && l.Tiles.Sum(t => t.Missions) == seen + 2, l.New + " new, " + l.Double + " double, " + l.Tiles.Count); }
        {
            // The two as one tile first, then each by itself: the page is told, and nothing goes.
            var l = new TileLib { Place = "Lua" }; l.Learn(one(), "Orokin", new HashSet<TileSheet>()); string both = l.Tiles[0].Ref; var f = new Word(); l.Fixes = f; for (int m = 0; m < 2; m++) l.Learn(Map(level, 90 * m, 230, all), "Orokin", new HashSet<TileSheet>());
            Ck("a tile that is two known ones is asked about and stays", f.Asked.Contains(both) && l.Tiles.Exists(delegate(TileSheet t) { return t.Ref == both; }) && l.Tiles.Count == 5, f.Asked.Count + " asked, " + l.Tiles.Count + " tiles");
        }
        {
            // A person said the store and the round room are right: a map that takes them for one teaches nothing, also when each was seen once.
            var l = new TileLib { Place = "Lua" }; l.Learn(Map(level, 0, 230, all), "Orokin", new HashSet<TileSheet>()); var big = l.Tiles.OrderBy(t => Math.Abs(t.W - 226) + Math.Abs(t.H - 144)).First(); var was = (byte[])big.C.Clone(); l.Fixes = new Word { Right = big.Ref }; l.Learn(one(), "Orokin", new HashSet<TileSheet>());
            Ck("a cut against a person's word is not learned", l.New == 4 && l.Doubted == 1 && l.Tiles.Count == 4 && was.SequenceEqual(big.C), l.New + " new, " + l.Doubted + " doubted, " + l.Tiles.Count);
        }
        { var l = Lib(); l.AddList("Orokin", new[] { "a", "b" }, l.Tiles.Take(2).Select(t => t.Ref).ToList()); l.Tiles[2].Missions = 1; l.AddList("Orokin", new[] { "a", "c" }, l.Tiles.Take(3).Select(t => t.Ref).ToList()); var m = l.Met(); Ck("rooms known again are counted by mission", m.Count == 2 && m[1][0] == 2 && m[1][1] == 1, m.Count == 2 ? m[1][0] + " known, " + m[1][1] + " new" : m.Count + " lists"); }
        // A library without any of it changes nothing.
        { var l = new TileLib { Place = "Lua" }; var p = Map(level, 0, 230, delegate(double x, double y) { return x < store.X + 5; }); var w = (byte[])p.Wall.Clone(); l.Learn(p, "Orokin", new HashSet<TileSheet>()); TileDraw.Put(p); Ck("nothing finished in the library: the map as the mission showed it", p.Laid.All(e => !e.Part) && w.Length == p.Wall.Length, p.Laid.Count); }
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
[Pantheon.DrawTest]::Run($Pictures, [bool]$Log)
$bad = @([Pantheon.DrawTest]::Out); $bad
"$([Pantheon.DrawTest]::N - $bad.Count) of $([Pantheon.DrawTest]::N) kept map checks passed"
exit [int][bool]$bad.Count
