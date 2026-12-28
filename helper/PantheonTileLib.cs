// (2026-12-25, the owner: "We want high-fidelity tiles, so we need to iterate samples until it's crisp", "Doors/connectors
// are consistent for every tile. They just aren't always used in every configuration", "pantheon should aggregate map data
// and refine it from users gameplay") The tile library: each tile of the game's levels once, made sharper every time a
// mission shows it. After a mission the whole map (PantheonTrailWide.cs, compiled together with this) hands over each tile
// it saw closed all round. A tile known already (matched by its lines, turned any way) is laid on its kept drawing, a
// fraction of a pixel exact, and the two are averaged by how many looks each is made of; a sample that would blur it is
// left out, and past a point more samples change nothing. Its doors add up over the missions, so the doors this mission
// did not use are known too. Kept on this PC only: lines and doors, never a picture, no date, mission or path; and which
// rooms the game's log named for a mission's level beside the tiles seen in it, which in time tells a tile's name (Names).
// The finished tiles, as lines, are also written to tiles\share-ready.json (Ready), where Pantheon.TileShare.psm1 finds what
// may be sent; this file sends nothing.
// (2026-12-27) The other way round, TileDraw puts the library's finished tiles on the map kept after a mission, also for rooms
// the mission showed only in part; the library learns only what the mission itself showed.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;

namespace Pantheon
{
    public class TileDoor { public double X, Y, Turn, Long; public int N; }   // map px from the tile's middle; Turn: degrees; N: the missions that showed it

    // A tile's drawing: line strength (as TrailWide.Sharp has it) and the looks behind it, a cell to a fine pixel, its
    // middle at cell W / 2, H / 2. Looks 0: outside the tile.
    public class TileSheet
    {
        public string Ref = "", Set = "", Name = ""; public string[] Maybe = new string[0]; public int W, H; public byte[] V, C; public List<TileDoor> Doors = new List<TileDoor>(); public int Looks, Missions, Q, Skipped; public bool Full;
        // Where it was seen: the star chart's places ("Mars", "Lua") and in how many missions. Set is only the game's own folder
        // for the level ("Orokin" holds the Void's rooms and Lua's), so the page and the shared sets go by place (the owner, 2026-12-25:
        // "organized by planet, not faction"). Home: the place it is shared under, once it was.
        public SortedDictionary<string, int> Places = new SortedDictionary<string, int>(StringComparer.Ordinal); public string Home = "";
        public void Seen(string place) { if (string.IsNullOrEmpty(place)) return; int n; Places.TryGetValue(place, out n); Places[place] = n + 1; }
        // Its shared set: place and folder ("Lua_Orokin"), "" while either is not known.
        public string Shared()
        {
            string at = Home; int most = 0; if (at == "") foreach (var p in Places) if (p.Value > most) { most = p.Value; at = p.Key; }
            var k = new System.Text.StringBuilder(); foreach (char c in at.Normalize(System.Text.NormalizationForm.FormD)) if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')) k.Append(c);
            string s = k + "_" + Set; return k.Length > 0 && Set != "" && System.Text.RegularExpressions.Regex.IsMatch(s, "^[A-Za-z][A-Za-z0-9_]{0,59}$") ? s : "";
        }
        public int[][] Lines;                                                  // its record (TileShape): the outline, then the walls; empty: they don't tell it well enough; null: not made yet
        internal double Area, Gyr; internal float[] Pts; internal byte[] Near;   // what matching needs, made once (Ready)
        internal const int Far = 12;

        // The ground's size and spread, the line's points and each cell's distance to the nearest line.
        internal void Ready()
        {
            if (Pts != null) return; double n = 0, rr = 0; var p = new List<float>(); var on = new byte[W * H];
            for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { int i = y * W + x; if (C[i] == 0) continue; double dx = x - W / 2.0, dy = y - H / 2.0; n++; rr += dx * dx + dy * dy; if (V[i] >= 90) { p.Add((float)dx); p.Add((float)dy); on[i] = 1; } }
            Area = n; Gyr = n > 0 ? Math.Sqrt(rr / n) : 0; Near = TrailWide.Away(on, W, H); for (int i = 0; i < Near.Length; i++) if (Near[i] > Far) Near[i] = Far; Pts = p.ToArray();
        }
        // 0 to 100: the share of the line that is sure, how thin it is drawn, and how many looks it is made of.
        public int Quality()
        {
            int low = 0, high = 0, thin = 0; for (int y = 1; y < H - 1; y++) for (int x = 1; x < W - 1; x++) { int i = y * W + x, v = V[i]; if (C[i] == 0 || v < 60) continue; low++; if (v < 120) continue; high++; if ((v >= V[i - 1] && v > V[i + 1]) || (v >= V[i - W] && v > V[i + W])) thin++; }
            if (low < 40) return 0; double sure = Math.Min(1, high / (0.6 * low)), slim = Math.Min(1, thin / (0.45 * Math.Max(1, high)));
            return (int)Math.Round(100 * sure * slim * (1 - Math.Exp(-Looks / 5.0)));
        }
        // The drawing as a PNG: its ground a faint white, its lines as strong as they are.
        public byte[] Png()
        {
            using (var b = new Bitmap(W, H, PixelFormat.Format32bppArgb))
            {
                var d = b.LockBits(new Rectangle(0, 0, W, H), ImageLockMode.WriteOnly, PixelFormat.Format32bppArgb); var row = new int[W];
                for (int y = 0; y < H; y++) { for (int x = 0; x < W; x++) { int i = y * W + x; row[x] = C[i] == 0 ? 0 : (Math.Max(26, Math.Min(255, V[i] * 5 / 4)) << 24) | 0xFFFFFF; } System.Runtime.InteropServices.Marshal.Copy(row, 0, new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), W); }
                b.UnlockBits(d); using (var m = new MemoryStream()) { b.Save(m, ImageFormat.Png); return m.ToArray(); }
            }
        }
        public TileSheet Copy() { var o = (TileSheet)MemberwiseClone(); o.Places = new SortedDictionary<string, int>(Places, StringComparer.Ordinal); o.V = (byte[])V.Clone(); o.C = (byte[])C.Clone(); o.Doors = new List<TileDoor>(); foreach (var d in Doors) o.Doors.Add(new TileDoor { X = d.X, Y = d.Y, Turn = d.Turn, Long = d.Long, N = d.N }); o.Pts = null; o.Near = null; return o; }
    }

    // Full: fully scanned (the owner: "identify tiles that are like fully scanned"): its outline closed all round, as every
    // tile's here is, and drawn as sharp as FullFrom asks. From then on a way to another tile at a place with no door is a door.

    // How a tile lies on another: a point p of a shows at Scale x R(Turn) p + (X, Y) of b (map px from the middles).
    public class TileFit { public double Score, Turn, X, Y, Scale = 1; public List<TileFit> Also = new List<TileFit>(); }   // Also: other turns that fit nearly as well (a tile alike from two sides)

    public static class TileMatch
    {
        // The share of a's line that lies on b's (1: every point on it; a point reach cells off, 12 at
        // most, counts nothing).
        static double On(float[] p, int step, TileSheet b, double turn, double x, double y, double scale, double reach)
        {
            double a = turn * Math.PI / 180, c = Math.Cos(a) * scale, s = Math.Sin(a) * scale, sum = 0; int n = 0; double ox = b.W / 2.0 + x + 0.5, oy = b.H / 2.0 + y + 0.5;
            for (int i = 0; i + 1 < p.Length; i += 2 * step) { int bx = (int)Math.Floor(c * p[i] - s * p[i + 1] + ox), by = (int)Math.Floor(s * p[i] + c * p[i + 1] + oy); n++; if ((uint)bx < (uint)b.W && (uint)by < (uint)b.H) { int d = b.Near[by * b.W + bx]; if (d < reach) sum += 1 - d / reach; } }
            return n == 0 ? 0 : sum / n;
        }
        // Both ways: a small tile inside a big one is no match.
        static double Both(TileSheet a, TileSheet b, int sa, int sb, double turn, double x, double y, double scale, double reach)
        {
            double one = On(a.Pts, sa, b, turn, x, y, scale, reach); if (one < 0.2) return one * 0.5;
            double r = -turn * Math.PI / 180, c = Math.Cos(r) / scale, s = Math.Sin(r) / scale; return Math.Min(one, On(b.Pts, sb, a, -turn, -(c * x - s * y), -(s * x + c * y), 1 / scale, reach));
        }
        // The best way a lies on b, every turn tried; Score under about 0.6 is another tile. (Cells are fine pixels; the
        // answer is in map px.) scales: the sizes tried (null: the same size, as all of one PC's maps are).
        // reach: how far apart two lines may lie and still count, in cells: Near for one PC's own maps, Between for two PCs'.
        // Between asks more of the tile: on the maps of 29 recorded clips different tiles at least Least map px from corner to
        // corner of their box scored 0.77 at most with it, and the same tile from two missions 0.94 and more. Smaller ones
        // are plain rounds and corridors alike to 0.98, so two PCs' versions of them cannot be told apart by their lines.
        public const int Near = 4, Between = 8, Least = 50;
        public static TileFit Fit(TileSheet a, TileSheet b, double[] scales) { return Fit(a, b, scales, Near); }
        public static TileFit Fit(TileSheet a, TileSheet b, double[] scales, int reach)
        {
            a.Ready(); b.Ready(); var f = new TileFit(); var all = new List<TileFit>(); if (a.Pts.Length < 80 || b.Pts.Length < 80) return f;
            foreach (double sc in scales ?? new[] { 1.0 })
            {
                double gy = a.Gyr * sc / Math.Max(1, b.Gyr), ar = a.Area * sc * sc / Math.Max(1, b.Area); if (gy < 0.92 || gy > 1.09 || ar < 0.85 || ar > 1.18) continue;
                int sa = Math.Max(1, a.Pts.Length / 2 / 260), sb = Math.Max(1, b.Pts.Length / 2 / 260); var top = new List<TileFit>();
                for (int t = 0; t < 360; t += 3) { var g = new TileFit { Turn = t, Scale = sc }; for (int y = -6; y <= 6; y += 3) for (int x = -6; x <= 6; x += 3) { double z = Both(a, b, sa, sb, t, x, y, sc, reach); if (z > g.Score) { g.Score = z; g.X = x; g.Y = y; } } top.Add(g); }
                top.Sort(delegate(TileFit p, TileFit q) { return q.Score.CompareTo(p.Score); }); sa = Math.Max(1, a.Pts.Length / 2 / 1500); sb = Math.Max(1, b.Pts.Length / 2 / 1500);
                var from = new List<TileFit>(); foreach (var g0 in top) { bool near = false; foreach (var e in from) if (Apart(e.Turn, g0.Turn) < 9) near = true; if (!near) from.Add(g0); if (from.Count == 5) break; }
                foreach (var g1 in from)
                {
                    var g = g1; g.Score = Both(a, b, sa, sb, g.Turn, g.X, g.Y, sc, reach);
                    for (double st = 1.5, tu = 1.5; st > 0.15; )
                    {
                        TileFit best = g; for (int m = 0; m < 27; m++) { if (m == 13) continue; double x = g.X + (m % 3 - 1) * st, y = g.Y + (m / 3 % 3 - 1) * st, u = g.Turn + (m / 9 - 1) * tu, z = Both(a, b, sa, sb, u, x, y, sc, reach); if (z > best.Score) best = new TileFit { Score = z, X = x, Y = y, Turn = u, Scale = sc }; }
                        if (best == g) { st /= 2; tu /= 2; } else g = best;
                    }
                    all.Add(g); if (g.Score > f.Score) f = g;
                }
            }
            var o = Px(f); foreach (var g in all) if (g != f && g.Score >= f.Score - 0.06 && Apart(g.Turn, f.Turn) > 12) o.Also.Add(Px(g)); return o;
        }
        // (2026-12-27, the owner: "It needs to get better at reading tiles and matching previous reads to new reads") The same room
        // cut differently: how a lies on b where only a part of one is in the other. Score: how well the lines agree on the
        // ground both have; InA, InB: the share of each one's lines there. Same: one room, whichever drawing stays; Near: a read of it, a little more or less. Whole maps are turned upright, so only the four turns
        // by a right angle are tried, a little to each side. On real tiles the same rooms scored 0.87 and more, others of a
        // room's size 0.82 at most.
        public class Shared { public TileFit Fit = new TileFit(); public double InA, InB; public bool Same { get { return Fit.Score >= Alike && InA >= Most && InB >= Most; } } public bool Near { get { return Same || (Fit.Score >= Alike && InA >= 0.95 && InB >= 0.75); } } }
        public static double Alike = 0.86, Most = 0.85, Inside = 0.9; const int Coarse = 12;
        static double Part(TileSheet a, TileSheet b, int step, double c, double s, double x, double y, double reach, int most, out double inside)
        {
            inside = 0; int n = 0, all = 0, off = 0; double on = 0, ox = x + b.W / 2.0, oy = y + b.H / 2.0; for (int i = 0; i + 1 < a.Pts.Length; i += 2 * step)
            {
                all++; if (off > most) return 0; int u = (int)Math.Floor(c * a.Pts[i] - s * a.Pts[i + 1] + ox), v = (int)Math.Floor(s * a.Pts[i] + c * a.Pts[i + 1] + oy); if ((uint)u >= (uint)b.W || (uint)v >= (uint)b.H) { off++; continue; } int j = v * b.W + u;
                if (b.C[j] == 0) { off++; continue; } n++; if (b.Near[j] < reach) on += 1 - b.Near[j] / reach;
            }
            inside = n / (double)Math.Max(1, all); return n == 0 ? 0 : on / n;
        }
        static double Parts(TileSheet a, TileSheet b, int sa, int sb, double turn, double x, double y, double reach, out double ia, out double ib)
        {
            double r = turn * Math.PI / 180, c = Math.Cos(r), s = Math.Sin(r), one = Part(a, b, sa, c, s, x, y, reach, (int)(0.3 * a.Pts.Length / 2 / sa), out ia); ib = 0; if (one < 0.4) return 0;
            return Math.Min(one, Part(b, a, sb, c, -s, -(c * x + s * y), s * x - c * y, reach, int.MaxValue, out ib));
        }
        // a: the one with the smaller ground.
        public static Shared Share(TileSheet a, TileSheet b)
        {
            a.Ready(); b.Ready(); var o = new Shared(); if (a.Pts.Length < 160 || b.Pts.Length < 160) return o; int sa = Math.Max(1, a.Pts.Length / 2 / 70), sb = Math.Max(1, b.Pts.Length / 2 / 90); double ia, ib, st = Math.Max(5, Math.Max(b.W, b.H) / 70.0); var top = new List<double[]>();
            for (int t = 0; t < 360; t += 90) for (double y = -b.H / 2.0; y <= b.H / 2.0; y += st) for (double x = -b.W / 2.0; x <= b.W / 2.0; x += st) { double z = Parts(a, b, sa, sb, t, x, y, Coarse, out ia, out ib); if (z > 0.42) top.Add(new[] { z * (0.6 + 0.4 * ia), t, x, y }); }
            top.Sort(delegate(double[] p, double[] q) { return q[0].CompareTo(p[0]); }); sa = Math.Max(1, a.Pts.Length / 2 / 500); sb = Math.Max(1, b.Pts.Length / 2 / 500);
            if (top.Count == 0 || top[0][0] < 0.68) return o;   // (the same rooms: 0.78 and more already here)
            var from = new List<double[]>(); foreach (var g in top) { if (!from.Exists(delegate(double[] h) { return h[1] == g[1] && Math.Abs(h[2] - g[2]) < 2 * st && Math.Abs(h[3] - g[3]) < 2 * st; })) from.Add(g); if (from.Count == 4) break; }
            foreach (var g in from)
            {
                if (g[0] < 0.55 || o.Fit.Score > 0.9) break; double t = g[1], x = g[2], y = g[3], z8 = 1; foreach (double reach in new[] { 8.0, 4.0 })
                {
                    if (z8 < 0.6) break; sa = Math.Max(1, a.Pts.Length / 2 / (reach > 5 ? 160 : 500)); sb = Math.Max(1, b.Pts.Length / 2 / (reach > 5 ? 160 : 500)); double z = Parts(a, b, sa, sb, t, x, y, reach, out ia, out ib);
                    for (double e = reach / 1.3, tu = 2; e > 0.3; )
                    {
                        double bz = z, bx = x, by = y, bt = t; for (int m = 0; m < 27; m++) { if (m == 13) continue; double nx = x + (m % 3 - 1) * e, ny = y + (m / 3 % 3 - 1) * e, nt = t + (m / 9 - 1) * tu, q = Parts(a, b, sa, sb, nt, nx, ny, reach, out ia, out ib); if (q > bz) { bz = q; bx = nx; by = ny; bt = nt; } }
                        if (bz == z) { e /= 2; tu /= 2; } else { z = bz; x = bx; y = by; t = bt; }
                    }
                    z8 = z;
                }
                if (z8 < 0.6) continue; double f = Parts(a, b, sa, sb, t, x, y, 4, out ia, out ib); if (f > o.Fit.Score) { o.Fit = new TileFit { Score = f, Turn = t, X = x / 2, Y = y / 2 }; o.InA = ia; o.InB = ib; }
            }
            return o;
        }
        static TileFit Px(TileFit f) { return new TileFit { Score = f.Score, Turn = f.Turn, X = f.X / 2, Y = f.Y / 2, Scale = f.Scale }; }
        static double Apart(double a, double b) { return Math.Abs(((a - b) % 360 + 540) % 360 - 180); }

        // For the shared records (tile-sharing): two tiles as outline and walls, each a list of [x, y, dx, dy, ...] in map
        // px of 1080 rows, scale: hundredths of a pixel for a metre (0: not known). Answers { score 0..1, turn (degrees),
        // move x, move y (map px of b, between the drawings' own zero points), scale }: a's point p is b's Scale x R(turn) p + move.
        public static double[] Records(int[][] linesA, int scaleA, int[][] linesB, int scaleB) { return Records(linesA, scaleA, linesB, scaleB, Near); }
        public static double[] Records(int[][] linesA, int scaleA, int[][] linesB, int scaleB, int reach)
        {
            double ax, ay, bx, by; var a = Draw(linesA, out ax, out ay); var b = Draw(linesB, out bx, out by); if (a == null || b == null) return new double[] { 0, 0, 0, 0, 1 };
            var f = Fit(a, b, scaleA > 0 && scaleB > 0 ? new[] { scaleB / (double)scaleA } : new[] { 1, 0.98, 1.02, 0.96, 1.04, 0.94, 1.06 }, reach);
            double r = f.Turn * Math.PI / 180, c = Math.Cos(r) * f.Scale, s = Math.Sin(r) * f.Scale; return new[] { f.Score, f.Turn, f.X + bx - (c * ax - s * ay), f.Y + by - (s * ax + c * ay), f.Scale };
        }
        // Lines (the first closed: the outline) drawn as a sheet; mx, my: the map px of its middle.
        public static TileSheet Draw(int[][] lines, out double mx, out double my)
        {
            mx = my = 0; double x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; var pts = new List<List<double[]>>();
            foreach (var l in lines ?? new int[0][]) { if (l == null || l.Length < 4) continue; var q = new List<double[]>(); double x = 0, y = 0; for (int i = 0; i + 1 < l.Length; i += 2) { x += l[i]; y += l[i + 1]; q.Add(new[] { x, y }); x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); y0 = Math.Min(y0, y); y1 = Math.Max(y1, y); } pts.Add(q); }
            if (pts.Count == 0 || x1 - x0 > 2000 || y1 - y0 > 2000 || pts[0].Count < 3) return null; pts[0].Add(pts[0][0]);
            int w = (int)(2 * (x1 - x0)) + 17, h = (int)(2 * (y1 - y0)) + 17; var v = new byte[w * h]; var c = new byte[w * h];
            foreach (var q in pts) for (int i = 1; i < q.Count; i++) { double dx = (q[i][0] - q[i - 1][0]) * 2, dy = (q[i][1] - q[i - 1][1]) * 2; int n = (int)Math.Max(1, Math.Max(Math.Abs(dx), Math.Abs(dy))); for (int k = 0; k <= n; k++) { int x = (int)((q[i - 1][0] - x0) * 2 + dx * k / n) + 8, y = (int)((q[i - 1][1] - y0) * 2 + dy * k / n) + 8; v[y * w + x] = 200; c[y * w + x] = 1; } }
            // Inside: what the edge cannot reach without crossing a line.
            var s = new Stack<int>(); var seen = new bool[w * h]; s.Push(0); seen[0] = true; while (s.Count > 0) { int i = s.Pop(), x = i % w, y = i / w; for (int d = 0; d < 4; d++) { int nx = x + (d == 0 ? 1 : d == 1 ? -1 : 0), ny = y + (d == 2 ? 1 : d == 3 ? -1 : 0); if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (!seen[j] && v[j] == 0) { seen[j] = true; s.Push(j); } } }
            for (int i = 0; i < c.Length; i++) if (!seen[i]) c[i] = 1;
            return Middle(new TileSheet { W = w, H = h, V = v, C = c }, x0 - 4, y0 - 4, out mx, out my);
        }
        // The sheet moved so the ground's middle is the drawing's middle.
        public static TileSheet Middle(TileSheet t, double x0, double y0, out double mx, out double my)
        {
            double sx = 0, sy = 0, n = 0; int ax = t.W, ay = t.H, bx = -1, by = -1; for (int y = 0; y < t.H; y++) for (int x = 0; x < t.W; x++) if (t.C[y * t.W + x] != 0) { sx += x; sy += y; n++; ax = Math.Min(ax, x); bx = Math.Max(bx, x); ay = Math.Min(ay, y); by = Math.Max(by, y); }
            mx = my = 0; if (n == 0) return null; int cx = (int)Math.Round(sx / n), cy = (int)Math.Round(sy / n), rx = Math.Max(cx - ax, bx - cx) + 6, ry = Math.Max(cy - ay, by - cy) + 6;
            var o = new TileSheet { W = 2 * rx, H = 2 * ry, Looks = t.Looks, Set = t.Set, Name = t.Name }; o.V = new byte[o.W * o.H]; o.C = new byte[o.W * o.H];
            for (int y = ay; y <= by; y++) for (int x = ax; x <= bx; x++) { int i = y * t.W + x, j = (y - cy + ry) * o.W + x - cx + rx; o.V[j] = t.V[i]; o.C[j] = t.C[i]; }
            mx = x0 + cx / 2.0; my = y0 + cy / 2.0; return o;
        }
    }

    // A tile's drawing as the lines two PCs compare (docs: the design "Shared map tiles"): [x, y, dx, dy, ...] in whole map px
    // from the tile's middle, the outline first (closed, 128 points at most), then its inner walls (1,024 points in all).
    public static class TileShape
    {
        const int Rim = 4, Strong = 90, MostOutline = 128, MostWalls = 1024, Beside = 5; public static double Told = 0.7;
        // Empty when the lines do not lie on the drawing they were made of (Told), so nobody gets a tile that is not it.
        public static int[][] Of(TileSheet t)
        {
            int w = t.W, h = t.H; var none = new int[0][];
            // The ground reaches a little past the wall (TileLib.Sample): its rim is taken off down to the line's middle.
            var on = new bool[w * h]; for (int i = 0; i < on.Length; i++) on[i] = t.C[i] != 0;
            for (int n = 0; n < Rim; n++) Peel(on, w, h, delegate(int i) { return t.V[i] < Strong; }); Peel(on, w, h, delegate(int i) { return true; });
            Biggest(on, w, h); var edge = Edge(on, w, h); if (edge == null) return none;
            double tol = 1; var line = Fewer(edge, tol, true); while (line.Count > MostOutline) { tol *= 1.25; line = Fewer(edge, tol, true); } if (line.Count < 3) return none;
            var o = new List<int[]>(); o.Add(Pack(line, w, h));
            // Inner walls: the strong lines away from the outline, thinned to one cell.
            var off = new byte[w * h]; for (int i = 0; i < off.Length; i++) if (!on[i]) off[i] = 1; var deep = TrailWide.Away(off, w, h);
            var thin = new bool[w * h]; for (int i = 0; i < thin.Length; i++) thin[i] = on[i] && deep[i] > Beside && t.V[i] >= Strong; Thin(thin, w, h);
            var walls = Runs(thin, w, h); walls.Sort(delegate(List<int[]> a, List<int[]> b) { return b.Count.CompareTo(a.Count); }); int left = MostWalls;
            foreach (var r in walls) { if (r.Count < 8) break; var f = Fewer(r, 1, false); if (f.Count < 2 || f.Count > left || o.Count > MostWalls / 2) continue; left -= f.Count; o.Add(Pack(f, w, h)); }
            var a1 = o.ToArray(); double mx, my; var back = TileMatch.Draw(a1, out mx, out my); if (back == null) return none; var bare = t.Copy(); for (int i = 0; i < on.Length; i++) if (!on[i]) bare.C[i] = 0;   // (without the rim, which weighs much on a narrow tile)
            return TileMatch.Fit(back, bare, null, TileMatch.Between).Score >= Told ? a1 : none;
        }
        // The greatest distance between two of a line's points, map px: the same however the tile is turned.
        public static double Across(int[] v)
        {
            var p = new List<int[]>(); int x = 0, y = 0; for (int i = 0; i + 1 < v.Length; i += 2) { x += v[i]; y += v[i + 1]; p.Add(new[] { x, y }); }
            double d = 0; for (int i = 0; i < p.Count; i++) for (int k = i + 1; k < p.Count; k++) { double a = p[i][0] - p[k][0], b = p[i][1] - p[k][1]; d = Math.Max(d, a * a + b * b); } return Math.Sqrt(d);
        }
        static bool At(bool[] on, int w, int h, int x, int y) { return (uint)x < (uint)w && (uint)y < (uint)h && on[y * w + x]; }
        static void Peel(bool[] on, int w, int h, Func<int, bool> may)
        {
            var go = new List<int>(); for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int i = y * w + x; if (on[i] && (!At(on, w, h, x - 1, y) || !At(on, w, h, x + 1, y) || !At(on, w, h, x, y - 1) || !At(on, w, h, x, y + 1)) && may(i)) go.Add(i); } foreach (int i in go) on[i] = false;
        }
        static void Biggest(bool[] on, int w, int h)
        {
            var lab = new int[w * h]; int n = 0, best = 0, most = 0; var s = new Stack<int>();
            for (int i0 = 0; i0 < on.Length; i0++) { if (!on[i0] || lab[i0] != 0) continue; lab[i0] = ++n; s.Push(i0); int c = 0; while (s.Count > 0) { int i = s.Pop(), x = i % w; c++; for (int d = 0; d < 4; d++) { int j = d == 0 ? i - 1 : d == 1 ? i + 1 : d == 2 ? i - w : i + w; if ((d == 0 && x == 0) || (d == 1 && x == w - 1) || j < 0 || j >= on.Length || !on[j] || lab[j] != 0) continue; lab[j] = n; s.Push(j); } } if (c > most) { most = c; best = n; } }
            for (int i = 0; i < on.Length; i++) on[i] = lab[i] == best && best > 0;
        }
        // Round the outside of the ground along the cells' sides, the ground on the right hand.
        static List<int[]> Edge(bool[] on, int w, int h)
        {
            int s = Array.IndexOf(on, true); if (s < 0) return null; int x = s % w, y = s / w, x0 = x, y0 = y, d = 0; var o = new List<int[]>(); int[] dx = { 1, 0, -1, 0 }, dy = { 0, 1, 0, -1 };
            do
            {
                o.Add(new[] { x, y }); x += dx[d]; y += dy[d];
                // The two cells ahead of this corner: right and left of the way.
                int rx = x + (d == 0 ? 0 : d == 1 ? -1 : d == 2 ? -1 : 0), ry = y + (d == 0 ? 0 : d == 1 ? 0 : d == 2 ? -1 : -1), lx = x + (d == 0 ? 0 : d == 1 ? 0 : d == 2 ? -1 : -1), ly = y + (d == 0 ? -1 : d == 1 ? 0 : d == 2 ? 0 : -1);
                if (!At(on, w, h, rx, ry)) d = (d + 1) % 4; else if (At(on, w, h, lx, ly)) d = (d + 3) % 4;
            } while ((x != x0 || y != y0 || d != 0) && o.Count < 4 * on.Length);
            return o;
        }
        // Douglas and Peucker: points dropped that lie within tol cells of the line without them.
        static List<int[]> Fewer(List<int[]> p, double tol, bool closed)
        {
            var q = p; if (closed) { int far = 0; double m = -1; for (int i = 0; i < p.Count; i++) { double a = p[i][0] - p[0][0], b = p[i][1] - p[0][1]; if (a * a + b * b > m) { m = a * a + b * b; far = i; } } q = new List<int[]>(p); q.Add(p[0]); var k1 = Keep(q, 0, far, tol); var k2 = Keep(q, far, q.Count - 1, tol); k1.AddRange(k2.GetRange(1, k2.Count - 1)); k1.RemoveAt(k1.Count - 1); return k1; }
            return Keep(q, 0, q.Count - 1, tol);
        }
        static List<int[]> Keep(List<int[]> p, int from, int to, double tol)
        {
            var on = new bool[p.Count]; on[from] = on[to] = true; var s = new Stack<int[]>(); s.Push(new[] { from, to });
            while (s.Count > 0)
            {
                var e = s.Pop(); double ax = p[e[0]][0], ay = p[e[0]][1], ux = p[e[1]][0] - ax, uy = p[e[1]][1] - ay, len = ux * ux + uy * uy, top = tol * tol; int at = -1;
                for (int i = e[0] + 1; i < e[1]; i++) { double x = p[i][0] - ax, y = p[i][1] - ay, k = len == 0 ? 0 : Math.Max(0, Math.Min(1, (x * ux + y * uy) / len)); x -= k * ux; y -= k * uy; double d = x * x + y * y; if (d > top) { top = d; at = i; } }
                if (at < 0) continue; on[at] = true; s.Push(new[] { e[0], at }); s.Push(new[] { at, e[1] });
            }
            var o = new List<int[]>(); for (int i = from; i <= to; i++) if (on[i]) o.Add(p[i]); return o;
        }
        // Cells to whole map px from the middle, each step from the last whole point, so rounding never adds up.
        static int[] Pack(List<int[]> p, int w, int h)
        {
            var o = new List<int>(); int x = 0, y = 0; for (int i = 0; i < p.Count; i++) { int nx = (int)Math.Round((p[i][0] - w / 2.0) / 2), ny = (int)Math.Round((p[i][1] - h / 2.0) / 2); if (i > 0 && nx == x && ny == y) continue; o.Add(nx - x); o.Add(ny - y); x = nx; y = ny; } if (o.Count == 2) { o.Add(0); o.Add(0); } return o.ToArray();
        }
        // Zhang and Suen: a line's cells taken off from both sides till one is left.
        static void Thin(bool[] on, int w, int h)
        {
            var all = new List<int>(); for (int i = 0; i < on.Length; i++) { int x = i % w, y = i / w; if (x == 0 || y == 0 || x == w - 1 || y == h - 1) on[i] = false; else if (on[i]) all.Add(i); }
            int[] r = { -w, 1 - w, 1, w + 1, w, w - 1, -1, -w - 1 }; var go = new List<int>(); bool more = true;
            while (more) { more = false; for (int pass = 0; pass < 2; pass++) { go.Clear(); foreach (int i in all) { if (!on[i]) continue; int n = 0, turns = 0; for (int k = 0; k < 8; k++) { bool a = on[i + r[k]]; if (a) n++; else if (on[i + r[(k + 1) % 8]]) turns++; } if (n < 2 || n > 6 || turns != 1) continue; bool u = on[i + r[0]], e = on[i + r[2]], s = on[i + r[4]], v = on[i + r[6]]; if (pass == 0 ? (u && e && s) || (e && s && v) : (u && e && v) || (u && s && v)) continue; go.Add(i); } foreach (int i in go) on[i] = false; if (go.Count > 0) more = true; } }
        }
        // The thinned cells as runs from end or crossing to end or crossing; what is left then are rings.
        static List<List<int[]>> Runs(bool[] on, int w, int h)
        {
            int[] r = { 1, w, -1, -w, 1 + w, w - 1, -w - 1, 1 - w }; var used = new bool[on.Length]; var o = new List<List<int[]>>(); var knots = new List<int>();
            for (int i = 0; i < on.Length; i++) if (on[i]) { int n = 0; for (int k = 0; k < 8; k++) if (on[i + r[k]]) n++; if (n != 2) knots.Add(i); }
            var knot = new HashSet<int>(knots); foreach (int i in knots) used[i] = true;
            Func<int, int, List<int[]>> walk = delegate(int i, int j)
            {
                var a = new List<int[]>(); a.Add(new[] { i % w, i / w }); int was = i; while (true) { a.Add(new[] { j % w, j / w }); if (knot.Contains(j)) break; used[j] = true; int next = -1; for (int k = 0; k < 8 && next < 0; k++) { int q = j + r[k]; if (q != was && on[q] && (!used[q] || (knot.Contains(q) && a.Count > 2))) next = q; } if (next < 0) break; was = j; j = next; } return a;
            };
            foreach (int i in knots) for (int k = 0; k < 8; k++) { int j = i + r[k]; if (on[j] && !used[j]) o.Add(walk(i, j)); }
            for (int i = 0; i < on.Length; i++) if (on[i] && !used[i]) { used[i] = true; for (int k = 0; k < 8; k++) { int j = i + r[k]; if (on[j] && !used[j]) { var a = walk(i, j); a.Add(new[] { i % w, i / w }); o.Add(a); break; } } }
            return o;
        }
    }

    // What a person said of the tiles (PantheonTileFix.cs), as learning asks it. Null in TileLib.Fixes: nobody said anything.
    public interface ITileFixes
    {
        // A map just cut: the borders a person corrected before are put right on it. Returns the rooms not to learn from.
        HashSet<int> Apply(TrailWide.Plan p, string set);
        // Checked by a person: its outline and doors stay, whatever a mission shows.
        bool Reviewed(string tile);
        // A person took this door off the tile.
        bool Barred(string tile, double x, double y);
        // A mission showed a door that a reviewed tile does not have, or (null) another edge; for a tile that is not reviewed: it
        // looks like several known tiles taken for one.
        void Differs(TileSheet k, TileDoor d);
        // The reviewed tiles as they were last, for a library that lost one.
        IEnumerable<TileSheet> Checked();
        // The map as it was learned from. tiles: each room's tile.
        void Learned(TrailWide.Plan p, Dictionary<int, string> tiles, string place, string set, long at);
        // The pieces that were wrong, as the shared sets take them: [{ set, outline, walls, scale }], "" for none.
        string Retired(int scale);
        void Save();
    }

    // The marks of tiles (PantheonTileTags.cs keeps them). An event that marks the tile it happened in. At: ms by the PC's clock; Within: how far the nearest known place may be in time.
    // Has: the log gave the thing's own place (X, Z in metres, as the log writes them). Far: then the player need not be near it.
    // Area: the player need not stand at the thing, so without a place of its own only the tile is marked.
    public class TagEvent
    {
        public long At, Within = 3000; public string Kind = ""; public bool Has, Far, Area; public double X, Z;
        // As Get-PantheonTileTagEvents (Pantheon.Tiles.psm1) tells it.
        public static TagEvent Of(System.Collections.IDictionary e)
        {
            var o = new TagEvent { At = Convert.ToInt64(e["at"]), Kind = Convert.ToString(e["kind"]), Within = Convert.ToInt64(e["within"]), Far = Convert.ToBoolean(e["far"] ?? false), Area = Convert.ToBoolean(e["area"] ?? false) }; var pos = e["pos"] as double[];
            if (pos != null && pos.Length == 3) { o.Has = true; o.X = pos[0]; o.Z = pos[2]; } return o;
        }
    }
    // (the owner, 2026-12-28: "Pantheon needs to learn where exactly in a tile where certain things are to be found, like spy
    // consoles, vault jokers, medallions") One exact place of a mark. X, Y: map px from the middle of the tile's drawing; N: the
    // missions that had it there; Own: the place is the thing's own, by the log, else it is where the player stood at it; By: a person's word, as on the mark.
    public class TileSpot { public int X, Y, N; public bool Own; public string By = ""; public TileSpot Copy() { return (TileSpot)MemberwiseClone(); } }
    public class TileTag
    {
        public const int Near = 8;   // map px (some 7 m; a person at the same console in two missions stood up to 5 apart): places closer than this are one
        public string Kind = "", Mission = "", Label = "", By = ""; public int N; public List<TileSpot> Spots = new List<TileSpot>();
        public TileSpot At(double x, double y, double within) { TileSpot o = null; double least = within; foreach (var s in Spots) { double e = Math.Sqrt((s.X - x) * (s.X - x) + (s.Y - y) * (s.Y - y)); if (e <= least && (o == null || e < least)) { least = e; o = s; } } return o; }
    }
    // A tile's drawing changed its middle or its turn (From is To), or the tile turned out to be another one: a point p of
    // From's drawing is at (X, Y) + R(Turn) p on To's. Told: false when it is not known which way round.
    public class TileMove
    {
        public string From = "", To = ""; public double Turn, X, Y; public bool Told = true;
        public void Point(ref double x, ref double y) { double a = Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), u = X + c * x - s * y; y = Y + s * x + c * y; x = u; }
        public TileMove Back() { double a = -Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); return new TileMove { From = To, To = From, Turn = -Turn, X = -(c * X - s * Y), Y = -(s * X + c * Y), Told = Told }; }
    }
    // What one mission taught of marks, so that a mission whose map is made twice teaches once. Seen: the known tiles it showed.
    // Moves: what became of tiles before these marks were placed. A mark counts once a mission, with all its places in it.
    public class TileTaught
    {
        public string Mission = ""; public HashSet<string> Seen = new HashSet<string>(); public List<KeyValuePair<string, TileTag>> Tags = new List<KeyValuePair<string, TileTag>>(); public List<TileMove> Moves = new List<TileMove>();
        // at: null when only the tile is known.
        public void Add(string tile, string kind, TileSpot at)
        {
            Seen.Add(tile); int i = Tags.FindIndex(delegate(KeyValuePair<string, TileTag> g) { return g.Key == tile && g.Value.Kind == kind; }); if (i < 0) { i = Tags.Count; Tags.Add(new KeyValuePair<string, TileTag>(tile, new TileTag { Kind = kind, Mission = Mission })); } if (at == null) return;
            var t = Tags[i].Value; var had = t.At(at.X, at.Y, TileTag.Near); if (had == null) t.Spots.Add(at); else if (at.Own && !had.Own) { had.X = at.X; had.Y = at.Y; had.Own = true; }
        }
    }

    // A finished tile of the library where it lies on a mission's map: a point q of it (map px from its middle) is at
    // (X, Y) + R(Turn) q. Room: the map's room it stands for. Part: the mission showed only a part of it.
    public class TileLaid
    {
        public TileSheet K; public double Turn, X, Y; public int Room; public bool Part, Told = true;   // Told: which way round it lies is known too
        // Which tile it is stays known when its drawing is let go (TileDraw.Put, before TrailWide.TagRooms asks).
        string kept = ""; public string Ref { get { return K == null ? kept : K.Ref; } } internal void Free() { if (K != null) kept = K.Ref; K = null; }
        internal int Step;   // how many moves (TileLib.Moves) there had been when it was laid
        // A place on the map as a place on the tile: map px from its middle, turned as it is kept. moves: what became of the tile
        // since. tile: which one it is now. Null when it is not known which way round the tile lies.
        internal TileSpot Mark(double x, double y, bool own, List<TileMove> moves, out string tile)
        {
            double a = -Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), dx = x - X, dy = y - Y, u = c * dx - s * dy, v = s * dx + c * dy; bool told = Told; tile = Ref;
            if (moves != null) for (int i = Step; i < moves.Count; i++) if (moves[i].From == tile) { told &= moves[i].Told; moves[i].Point(ref u, ref v); tile = moves[i].To; }
            return told ? new TileSpot { X = (int)Math.Round(u), Y = (int)Math.Round(v), N = 1, Own = own } : null;
        }
    }

    // (the owner, 2026-12-27: "The map and the mission replay that's shown at the end of the mission should use completed
    // tiles, not just what it saw from that mission") The finished tiles on the kept map: in place of the rooms they were
    // recognised as, and in place of a room the mission showed only in part, when the part leaves no doubt which tile it is.
    public static class TileDraw
    {
        internal static TileLaid Lay(TileSheet k, TileFit f, double x, double y, int room) { double a = -f.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); return new TileLaid { K = k, Turn = -f.Turn, X = x - c * f.X + s * f.Y, Y = y - s * f.X - c * f.Y, Room = room }; }
        const int Margin = 400;                      // cells round the map that a tile may reach over its edge
        // How sure a room seen in part must be. Doubt: the most of the map's lines there that lie on none of the tile's, and of the
        // tile's that the map had in view and did not show, together; Shown, ShownCells: the least of the tile's lines that the map
        // showed (half as many cells do once it is Most of the tile); Lead: how much worse any other tile, or the same one laid
        // otherwise, must fit, unless its drawing is the same or only a piece of it (the library has a few rooms cut in pieces).
        // Tried on 180 pairs of the owner's finished tiles, the second seen in part: of those seen by half or more 70 of 93 were
        // completed, all rightly. With the right tile taken out of the library, 2 of 180 got lines that were not true.
        public static double Doubt = 0.08, Shown = 0.4, Lead = 0.08, Over = 0.03, Most = 0.5; public static int ShownCells = 600, MostParts = 12;
        public static Action<string> Log;            // for measuring

        class Scene { public TrailWide.Plan P; public int W, H; public byte[] Own, Wall, FromOwn; public List<float> Free = new List<float>(); public List<TrailWide.Door> Doors = new List<TrailWide.Door>(); }   // cells, the map with Margin round it
        class Try { public TileLaid L; public double Score, Fit, Miss, Shown; }

        // Rooms seen in part. A tile meets its neighbour at a door of both, so only that way of laying it is tried: a door of a
        // tile that lies there already against each door of each finished tile. own: the rooms seen whole, known or not.
        public static void Complete(TrailWide.Plan p, List<TileSheet> pool, HashSet<int> own)
        {
            if (pool.Count == 0 || p.S == null || p.S.V == null) return; foreach (var k in pool) k.Ready();
            for (int n = 0; n < MostParts; n++)
            {
                var c = SceneOf(p, own); if (c.Free.Count < 200) return; var all = new List<Try>();
                foreach (var d in c.Doors) for (int side = -1; side <= 1; side += 2)
                {
                    double a = d.Turn * Math.PI / 180, nx = -Math.Sin(a) * side, ny = Math.Cos(a) * side; if (Taken(c, d.X + 5 * nx, d.Y + 5 * ny) || Taken(c, d.X + 8 * nx, d.Y + 8 * ny)) continue;
                    foreach (var k in pool) foreach (var q in k.Doors)
                    {
                        if (Math.Abs(q.Long - d.Long) > 6) continue; int to = Inward(k, q); if (to == 0) continue; double turn = d.Turn + (side == to ? 0 : 180) - q.Turn;
                        var t = Best(c, k, d, q, turn); if (t != null) all.Add(t);
                    }
                }
                if (all.Count == 0) return; all.Sort(delegate(Try x, Try y) { return y.Score.CompareTo(x.Score); }); Try top = null;
                foreach (var t in all)
                {
                    if (1 - t.Fit + t.Miss > Doubt || t.Shown < Shown || Had(t) < (t.Shown >= Most ? ShownCells / 2 : ShownCells) || Overlaps(c, t.L) > Over) continue; bool sure = !Lacks(c, t.L); if (!sure) { if (Log != null) Log("another room: " + Say(t)); continue; }
                    foreach (var o in all) if (o != t && o.Score > t.Score - Lead && !Alike(o.L, t.L) && Near(o.L, t.L) && Overlaps(c, o.L) <= Over && !(On(o.L, t.L) >= 0.95 && (Had(t) > 1.1 * Had(o) || On(t.L, o.L) >= 0.95))) { sure = false; if (Log != null) Log("two fit: " + Say(t) + " and " + Say(o)); break; }
                    if (sure) { top = t; break; }
                }
                if (top == null) { if (Log != null) Log("none: " + Say(all[0])); return; } if (Log != null) Log("laid: " + Say(top));
                top.L.Part = true; p.Laid.Add(top.L); double b = top.L.Turn * Math.PI / 180, cs = Math.Cos(b), sn = Math.Sin(b);
                foreach (var q in top.L.K.Doors)
                {
                    double x = top.L.X + cs * q.X - sn * q.Y, y = top.L.Y + sn * q.X + cs * q.Y; bool have = false; foreach (var e in p.Doors) if (Math.Abs(e.X - x) < TileLib.Apart && Math.Abs(e.Y - y) < TileLib.Apart) have = true;
                    if (!have) p.Doors.Add(new TrailWide.Door { X = x, Y = y, Turn = q.Turn + top.L.Turn, Long = q.Long, End = true });
                }
            }
        }
        static double Had(Try t) { return t.Shown * t.L.K.Pts.Length / 2; }
        static string Say(Try t) { return t.L.K.Ref + " at " + t.L.X.ToString("0") + "," + t.L.Y.ToString("0") + " turn " + t.L.Turn.ToString("0") + " fit " + t.Fit.ToString("0.00") + " miss " + t.Miss.ToString("0.00") + " shown " + t.Shown.ToString("0.00"); }
        static bool Alike(TileLaid a, TileLaid b) { return a.K == b.K && Math.Abs(a.X - b.X) < 4 && Math.Abs(a.Y - b.Y) < 4 && Math.Abs(((a.Turn - b.Turn) % 360 + 540) % 360 - 180) < 6; }
        // The share of one's lines that lie on the other's.
        static double On(TileLaid a, TileLaid b)
        {
            double p = a.Turn * Math.PI / 180, pc = Math.Cos(p), ps = Math.Sin(p), q = b.Turn * Math.PI / 180, qc = Math.Cos(q), qs = Math.Sin(q); var k = b.K; int n = 0, on = 0;
            for (int i = 0; i + 1 < a.K.Pts.Length; i += 6)
            {
                double x = (a.X - b.X) * 2 + pc * a.K.Pts[i] - ps * a.K.Pts[i + 1], y = (a.Y - b.Y) * 2 + ps * a.K.Pts[i] + pc * a.K.Pts[i + 1]; int u = (int)Math.Floor(qc * x + qs * y + k.W / 2.0), v = (int)Math.Floor(-qs * x + qc * y + k.H / 2.0); n++; if ((uint)u < (uint)k.W && (uint)v < (uint)k.H && k.Near[v * k.W + u] <= 4) on++;
            }
            return n == 0 ? 0 : on / (double)n;
        }
        // Whether two lie in the same place, so that only one of them can be true.
        static bool Near(TileLaid a, TileLaid b) { double x = a.X - b.X, y = a.Y - b.Y, r = (Math.Max(a.K.W, a.K.H) + Math.Max(b.K.W, b.K.H)) / 4.0; return x * x + y * y < r * r; }
        // The side of a tile's door its ground is on: 1 along the door's normal, -1 against it, 0 when that can't be told.
        static int Inward(TileSheet k, TileDoor q)
        {
            double a = q.Turn * Math.PI / 180, nx = -Math.Sin(a), ny = Math.Cos(a); int s = 0;
            for (int e = 4; e <= 8; e += 2) { if (Ground(k, q.X + e * nx, q.Y + e * ny)) s++; if (Ground(k, q.X - e * nx, q.Y - e * ny)) s--; } return s >= 2 ? 1 : s <= -2 ? -1 : 0;
        }
        static bool Ground(TileSheet k, double x, double y) { int i = (int)Math.Floor(2 * x + k.W / 2.0), j = (int)Math.Floor(2 * y + k.H / 2.0); return (uint)i < (uint)k.W && (uint)j < (uint)k.H && k.C[j * k.W + i] != 0; }
        static bool Taken(Scene c, double x, double y) { int i = (int)((x - c.P.X0) * 2) + Margin, j = (int)((y - c.P.Y0) * 2) + Margin; return (uint)i >= (uint)c.W || (uint)j >= (uint)c.H || c.Own[j * c.W + i] != 0; }

        // The map as it stands: whose ground is known, and the lines that no tile accounts for yet.
        static Scene SceneOf(TrailWide.Plan p, HashSet<int> own)
        {
            var c = new Scene { P = p, W = p.W + 2 * Margin, H = p.H + 2 * Margin }; c.Own = new byte[c.W * c.H]; var wall = new byte[c.W * c.H];
            for (int y = 0; y < p.H; y++) for (int x = 0; x < p.W; x++) { int i = y * p.W + x, j = (y + Margin) * c.W + x + Margin; if (p.Room[i] != 0 && own.Contains(p.Room[i])) c.Own[j] = 1; if (p.Wall[i] != 0) wall[j] = 1; }
            foreach (var l in p.Laid) Cells(l, c.P.X0 - Margin / 2.0, c.P.Y0 - Margin / 2.0, c.W, c.H, delegate(int j, double v) { c.Own[j] = 1; });
            c.FromOwn = TrailWide.Away(c.Own, c.W, c.H); 
            for (int j = 0; j < wall.Length; j++) if (wall[j] != 0 && c.FromOwn[j] > 6) { c.Free.Add(j % c.W); c.Free.Add(j / c.W); }
            // What a tile must not lack is told by every line the looks held, also the loose ones the map leaves out where no room closed.
            var all = p.S; int sx = (int)Math.Round((p.X0 - all.X0) * 2) - Margin, sy = (int)Math.Round((p.Y0 - all.Y0) * 2) - Margin; for (int y = Math.Max(0, -sy); y < c.H && y + sy < all.H; y++) for (int x = Math.Max(0, -sx); x < c.W && x + sx < all.W; x++) if (all.V[(y + sy) * all.W + x + sx] >= TrailWide.LineLow) wall[y * c.W + x] = 1;
            c.Wall = TrailWide.Away(wall, c.W, c.H); c.Doors.AddRange(p.Doors); Ways(c);
            return c;
        }
        // Places where something not known yet begins at a known tile's edge, though no door is known there: two ends of line a
        // door's width apart. They go with the doors.
        static void Ways(Scene c)
        {
            var at = new List<int>(); for (int i = 0; i < c.Free.Count; i += 2) { int j = (int)c.Free[i + 1] * c.W + (int)c.Free[i]; if (c.FromOwn[j] <= 12) at.Add(j); } var mid = new List<double[]>();
            foreach (var l in TrailWide.Parts(at, c.W)) { if (l.Count < 8) continue; double x = 0, y = 0; foreach (int j in l) { x += j % c.W; y += j / c.W; } mid.Add(new[] { x / l.Count, y / l.Count }); }
            for (int i = 0; i < mid.Count; i++) for (int k = i + 1; k < mid.Count && c.Doors.Count < 200; k++)
            {
                double dx = mid[k][0] - mid[i][0], dy = mid[k][1] - mid[i][1], l = Math.Sqrt(dx * dx + dy * dy); if (l < 2 * TrailWide.DoorLeast || l > TrailWide.DoorMost + 12) continue;
                double x = (mid[i][0] + mid[k][0]) / 2, y = (mid[i][1] + mid[k][1]) / 2, nx = -dy / l, ny = dx / l; bool one = Taken(c, c.P.X0 + (x + 14 * nx - Margin) / 2, c.P.Y0 + (y + 14 * ny - Margin) / 2), two = Taken(c, c.P.X0 + (x - 14 * nx - Margin) / 2, c.P.Y0 + (y - 14 * ny - Margin) / 2); if (one == two) continue;
                double back = one ? 8 : -8; x += back * nx; y += back * ny; double px = c.P.X0 + (x - Margin) / 2, py = c.P.Y0 + (y - Margin) / 2; if (c.Doors.Exists(delegate(TrailWide.Door d) { return Math.Abs(d.X - px) < TileLib.Apart && Math.Abs(d.Y - py) < TileLib.Apart; })) continue;
                c.Doors.Add(new TrailWide.Door { X = px, Y = py, Turn = Math.Atan2(dy, dx) * 180 / Math.PI, Long = l / 2 });
            }
        }
        // The cells of a w x h map (its corner at map px x0, y0) that a laid tile's ground covers, with its line's strength there.
        static void Cells(TileLaid l, double x0, double y0, int w, int h, Action<int, double> each)
        {
            var k = l.K; double a = l.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), mx = (l.X - x0) * 2, my = (l.Y - y0) * 2, rx = (Math.Abs(c) * k.W + Math.Abs(s) * k.H) / 2 + 1, ry = (Math.Abs(s) * k.W + Math.Abs(c) * k.H) / 2 + 1;
            for (int y = Math.Max(0, (int)(my - ry)); y <= Math.Min(h - 1, (int)(my + ry)); y++) for (int x = Math.Max(0, (int)(mx - rx)); x <= Math.Min(w - 1, (int)(mx + rx)); x++)
            {
                double dx = x - mx, dy = y - my, tx = c * dx + s * dy + k.W / 2.0, ty = -s * dx + c * dy + k.H / 2.0; int ix = (int)Math.Floor(tx), iy = (int)Math.Floor(ty); if (ix < 0 || iy < 0 || ix + 1 >= k.W || iy + 1 >= k.H) continue;
                int j = iy * k.W + ix; double fx = tx - ix, fy = ty - iy; if (k.C[(fy < 0.5 ? j : j + k.W) + (fx < 0.5 ? 0 : 1)] == 0) continue;
                each(y * w + x, (k.V[j] * (1 - fx) + k.V[j + 1] * fx) * (1 - fy) + (k.V[j + k.W] * (1 - fx) + k.V[j + k.W + 1] * fx) * fy);
            }
        }
        // The share of a laid tile's ground that is another's (its edge apart: outlines lie close to each other).
        static double Overlaps(Scene c, TileLaid l) { int n = 0, over = 0; Cells(l, c.P.X0 - Margin / 2.0, c.P.Y0 - Margin / 2.0, c.W, c.H, delegate(int j, double v) { n++; if (c.Own[j] != 0) over++; }); return n == 0 ? 1 : Math.Max(0, over - 0.02 * n) / n; }

        // The tile laid door to door, moved and turned a little until its lines and the map's agree best.
        static Try Best(Scene c, TileSheet k, TrailWide.Door d, TileDoor q, double turn)
        {
            Func<double, double, double, TileLaid> lay = delegate(double u, double mx, double my) { double a = u * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a); return new TileLaid { K = k, Turn = u, X = d.X + mx - cs * q.X + sn * q.Y, Y = d.Y + my - sn * q.X - cs * q.Y }; };
            Try best = null; for (int u = -4; u <= 4; u += 4) for (int y = -4; y <= 4; y += 4) for (int x = -4; x <= 4; x += 4) { var t = Score(c, lay(turn + u, x, y), 150, 8); if (best == null || t.Score > best.Score) best = t; }
            if (best.Score < 0.35) return null; best = Score(c, best.L, 500, 4);
            for (double st = 2, tu = 2; st > 0.2; )
            {
                var was = best; for (int m = 0; m < 27; m++) { if (m == 13) continue; var l = was.L; double a = (m / 9 - 1) * tu; var t = Score(c, new TileLaid { K = k, Turn = l.Turn + a, X = l.X + (m % 3 - 1) * st, Y = l.Y + (m / 3 % 3 - 1) * st }, 500, 4); if (t.Score > best.Score) best = t; }
                if (best == was) { st /= 2; tu /= 2; }
            }
            // (doors lie within a door's width of each other, however well the lines fit elsewhere)
            double b = best.L.Turn * Math.PI / 180, ex = best.L.X + Math.Cos(b) * q.X - Math.Sin(b) * q.Y - d.X, ey = best.L.Y + Math.Sin(b) * q.X + Math.Cos(b) * q.Y - d.Y; return best.Score < 0.5 || ex * ex + ey * ey > 100 ? null : best;
        }
        // points: about how many of each are compared; reach: cells apart that still count.
        static Try Score(Scene c, TileLaid l, int points, double reach)
        {
            var k = l.K; double a = l.Turn * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a), ox = (l.X - c.P.X0) * 2 + Margin, oy = (l.Y - c.P.Y0) * 2 + Margin; int n = 0, i; double on = 0, sum = 0, near = 0, r2 = ((double)k.W * k.W + (double)k.H * k.H) / 4;
            int step = 2 * Math.Max(1, c.Free.Count / 2 / (4 * points));
            for (i = 0; i + 1 < c.Free.Count; i += step)
            {
                double dx = c.Free[i] - ox, dy = c.Free[i + 1] - oy; if (dx * dx + dy * dy > r2) continue; int x = (int)Math.Floor(cs * dx + sn * dy + k.W / 2.0), y = (int)Math.Floor(-sn * dx + cs * dy + k.H / 2.0);
                if ((uint)x >= (uint)k.W || (uint)y >= (uint)k.H || k.C[y * k.W + x] == 0) continue; n++; int e = k.Near[y * k.W + x]; if (e < reach) { on++; sum += 1 - e / reach; }
            }
            double fit = n < 20 ? 0 : on / n; int had = 0, miss = 0, all = 0; var v = c.P.S; int sx = (int)Math.Round((c.P.X0 - v.X0) * 2) - Margin, sy = (int)Math.Round((c.P.Y0 - v.Y0) * 2) - Margin; step = 2 * Math.Max(1, k.Pts.Length / 2 / points);
            for (i = 0; i + 1 < k.Pts.Length; i += step)
            {
                all++; int x = (int)Math.Floor(cs * k.Pts[i] - sn * k.Pts[i + 1] + ox), y = (int)Math.Floor(sn * k.Pts[i] + cs * k.Pts[i + 1] + oy); if ((uint)x >= (uint)c.W || (uint)y >= (uint)c.H) continue;
                int j = y * c.W + x; if (c.Wall[j] < reach && c.FromOwn[j] > 6) { had++; near += 1 - c.Wall[j] / reach; continue; } if (c.FromOwn[j] <= 6) continue;
                int q = x + sx, w = y + sy; if ((uint)q >= (uint)v.W || (uint)w >= (uint)v.H || v.Seen[w * v.W + q] < 4) continue; miss++;
            }
            var o = new Try { L = l, Fit = fit, Miss = had + miss == 0 ? 1 : miss / (double)(had + miss), Shown = all == 0 ? 0 : had / (double)all }; o.Score = n < 20 || had == 0 ? 0 : sum / n * near / (had + miss); return o;
        }

        // Whether a whole stretch of line speaks against it: of the tile's, in view and not there, or of the map's, on its ground and
        // not the tile's. Small shares hide it: a room built like another up to one niche.
        public static int Stretch = 14;              // cells
        static bool Lacks(Scene c, TileLaid l)
        {
            var k = l.K; double a = l.Turn * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a), ox = (l.X - c.P.X0) * 2 + Margin, oy = (l.Y - c.P.Y0) * 2 + Margin; var v = c.P.S; int sx = (int)Math.Round((c.P.X0 - v.X0) * 2) - Margin, sy = (int)Math.Round((c.P.Y0 - v.Y0) * 2) - Margin; var odd = new List<int>();
            Func<int, int, bool> seen = delegate(int x, int y) { x += sx; y += sy; return (uint)x < (uint)v.W && (uint)y < (uint)v.H && v.Seen[y * v.W + x] >= 4; };
            for (int i = 0; i + 1 < k.Pts.Length; i += 2)
            {
                int x = (int)Math.Floor(cs * k.Pts[i] - sn * k.Pts[i + 1] + ox), y = (int)Math.Floor(sn * k.Pts[i] + cs * k.Pts[i + 1] + oy); if ((uint)x >= (uint)c.W || (uint)y >= (uint)c.H) continue;
                if (c.Wall[y * c.W + x] > 4 && c.FromOwn[y * c.W + x] > 8 && seen(x - 6, y) && seen(x + 6, y) && seen(x, y - 6) && seen(x, y + 6)) odd.Add(y * c.W + x);
            }
            if (Long(odd, c.W)) return true; odd.Clear();
            for (int i = 0; i + 1 < c.Free.Count; i += 2)
            {
                double dx = c.Free[i] - ox, dy = c.Free[i + 1] - oy; int x = (int)Math.Floor(cs * dx + sn * dy + k.W / 2.0), y = (int)Math.Floor(-sn * dx + cs * dy + k.H / 2.0); if ((uint)x >= (uint)k.W || (uint)y >= (uint)k.H || k.C[y * k.W + x] == 0) continue;
                if (k.Near[y * k.W + x] > 4) odd.Add((int)c.Free[i + 1] * c.W + (int)c.Free[i]);
            }
            return Long(odd, c.W);
        }
        static bool Long(List<int> cells, int w) { foreach (var p in TrailWide.Parts(cells, w)) if (TrailWide.LongOf(p, w) >= Stretch) return true; return false; }

        // The map with its finished tiles: their lines and ground in place of the mission's own there. Everything else stays.
        public static void Put(TrailWide.Plan p)
        {
            if (p.Laid.Count == 0) return; double l = p.X0, t = p.Y0, r = p.X0 + p.W / 2.0, b = p.Y0 + p.H / 2.0; const double Edge = 10;
            foreach (var q in p.Laid) { double a = q.Turn * Math.PI / 180, rx = (Math.Abs(Math.Cos(a)) * q.K.W + Math.Abs(Math.Sin(a)) * q.K.H) / 4, ry = (Math.Abs(Math.Sin(a)) * q.K.W + Math.Abs(Math.Cos(a)) * q.K.H) / 4; if (!q.Part) continue; l = Math.Min(l, q.X - rx - Edge); r = Math.Max(r, q.X + rx + Edge); t = Math.Min(t, q.Y - ry - Edge); b = Math.Max(b, q.Y + ry + Edge); }
            int left = (int)Math.Ceiling((p.X0 - l) * 2), top = (int)Math.Ceiling((p.Y0 - t) * 2), w = left + Math.Max(p.W, (int)Math.Ceiling((r - p.X0) * 2)), h = top + Math.Max(p.H, (int)Math.Ceiling((b - p.Y0) * 2)); double x0 = p.X0 - left / 2.0, y0 = p.Y0 - top / 2.0;
            var wall = new byte[w * h]; var room = new int[w * h]; int last = 0; for (int y = 0; y < p.H; y++) for (int x = 0; x < p.W; x++) { int i = y * p.W + x, j = (y + top) * w + x + left; wall[j] = p.Wall[i]; room[j] = p.Room[i]; last = Math.Max(last, p.Room[i]); }
            // Its own room's ground goes with the lines: what the mission drew blurred beside the tile's edge would stay as specks.
            var mine = new byte[w * h]; foreach (var q in p.Laid) Cells(q, x0, y0, w, h, delegate(int j, double v) { mine[j] = 1; }); var off = TrailWide.Away(mine, w, h); var gone = new HashSet<int>(); foreach (var q in p.Laid) if (q.Room > 0) gone.Add(q.Room);
            for (int j = 0; j < off.Length; j++) { if (off[j] <= 2) wall[j] = 0; if (off[j] == 0 || (off[j] <= 8 && gone.Contains(room[j]))) room[j] = 0; }
            var line = new TrailWide.Sharp { W = w, H = h, V = new byte[w * h] };
            foreach (var q in p.Laid) { int id = q.Room; if (id == 0) { id = q.Room = ++last; p.Rooms++; } Cells(q, x0, y0, w, h, delegate(int j, double v) { if (v > line.V[j]) line.V[j] = (byte)v; if (room[j] == 0) room[j] = id; }); }
            // (the same rule as for the mission's own lines, so loose specks are left out)
            int bx, by, bw, bh; var walls = TrailWide.WallsOf(line, out bx, out by, out bw, out bh); for (int y = 0; y < bh; y++) for (int x = 0; x < bw; x++) if (walls[y * bw + x] != 0) wall[(y + by) * w + x + bx] = 1;
            p.Wall = wall; p.Room = room; p.W = w; p.H = h; p.X0 = x0; p.Y0 = y0; foreach (var q in p.Laid) q.Free();   // (the library's drawings go with it)
        }
    }

    public class TileLib
    {
        public List<TileSheet> Tiles = new List<TileSheet>(); public List<TileList> Lists = new List<TileList>();
        public int Known, New, Blurred, Swapped, Later;    // Later: doors found on tiles that were fully scanned already
        // The person's corrections: found by whoever opens the library, from its path (null while PantheonTileFix.cs is not loaded).
        public static Func<string, ITileFixes> FixesOf; public ITileFixes Fixes; public long At;   // At: the start of the map being learned, ms
        public void Restore() { if (Fixes != null) foreach (var c in Fixes.Checked()) if (!Tiles.Exists(delegate(TileSheet t) { return t.Ref == c.Ref; })) Tiles.Add(c.Copy()); }
        // The lines of a reviewed tile as the person saw them, not as missions sharpened them since: the shared sets measure others against these.
        int[][] AsChecked(TileSheet t) { foreach (var c in Fixes.Checked()) if (c.Ref == t.Ref) { if (c.Lines == null) c.Lines = TileShape.Of(c); return c.Lines; } return null; }
        bool Kept(TileSheet t) { return Fixes != null && Fixes.Reviewed(t.Ref); }
        public string Place = "";         // the place of the mission being learned (its planet), "": not known
        public string DrawError = "";     // why the finished tiles could not be laid on the map
        public double Fixed; public static int FullFrom = 85;
        public double MsPerTile;        // the last mission's
        public static double Same = 0.85; public static int Keep = 1200, MaxLooks = 240, Enough = 6;

        // ---- a mission's tiles ---------------------------------------------------------------------------------------
        // The tiles of a cut map that were seen whole go into the library. Then what the library knows comes back to the map:
        // the doors a known tile has beyond this map's own (not used in this mission's layout), and an uncertain way at a
        // fully scanned tile's edge, which is a door for sure. set: the level's tileset, "" when not known.
        class Seen { public int Room; public TileSheet T, K; public double X, Y; public bool Open, Doors; }
        public void Learn(TrailWide.Plan p, string set, HashSet<TileSheet> seen) { Learn(p, set, seen, false); }
        // joined: only tiles with a door (a map made the old way also has closed shapes that are no tile).
        public static Action<string, TileTaught, TileTaught> Teach;   // (the library's path, what this mission taught, what it taught before)
        // The rooms of the map learned last, each with the tile it is; and what became of tiles, in order (their marks go along: PantheonTileTags.cs).
        public List<TileLaid> On = new List<TileLaid>(); public List<TileMove> Moves = new List<TileMove>();
        // The drawing of k is now the one that lies on the old by f.
        void Redrawn(TileSheet k, TileFit f) { Moves.Add(new TileMove { From = k.Ref, To = k.Ref, Turn = f.Turn, X = f.X, Y = f.Y }.Back()); }
        public void Learn(TrailWide.Plan p, string set, HashSet<TileSheet> seen, bool joined)
        {
            var sw = System.Diagnostics.Stopwatch.StartNew(); var skip = Fixes == null ? null : Fixes.Apply(p, set); var all = new List<Seen>(); var unsure = new List<int>(); var whole = TrailWide.WholeRooms(p, unsure);
            if (skip != null) { whole.RemoveAll(skip.Contains); unsure.RemoveAll(skip.Contains); }
            // (2026-12-27) A closed shape with no door that the player was never in is no room: a table or a pillar in a room that was
            // seen only in part.
            if (p.Way.Count > 0) { Predicate<int> thing = delegate(int q) { return !p.Doors.Exists(delegate(TrailWide.Door d) { return d.A == q || d.B == q; }) && !Entered(p, q); }; whole.RemoveAll(thing); unsure.RemoveAll(thing); }
            foreach (int r in whole) Look(p, r, set, false, all); foreach (int r in unsure) Look(p, r, set, true, all); if (joined) all.RemoveAll(delegate(Seen e) { return e.T.Doors.Count == 0; });
            // Tiles alike but for a door found on one of them only: the surest first, so the others meet its drawing.
            var fresh1 = new List<TileSheet>();
            foreach (var e in all)
            {
                if (e.Open)
                {
                    // Its lines alone say which tile it is: only a fully scanned one can tell that the way there is a door.
                    TileFit f; var k = Find(e.T, true, out f); if (k == null || !Turned(k, e.T, f, out f)) continue;
                    foreach (var d in p.Maybe) if (!d.End && (d.A == e.Room || d.B == e.Room) && d.Long <= TrailWide.EndUsual && d.Open <= 3) { d.End = true; if (!p.Doors.Contains(d)) p.Doors.Add(d); e.T.Doors.Add(Of(d, e)); }
                    bool fresh = seen.Add(k); if (fresh) { k.Missions++; k.Seen(Place); } e.K = k;   // (2026-12-26: a visit too, though its edge was not whole; one room of 8 missions counted once)
                    e.Doors = true; Known++; AddDoors(k, e.T, f, fresh); continue;
                }
                TileFit g; e.K = Find(e.T, false, out g);
                if (e.K == null && Otherwise(e.T, seen, out e.K)) continue;
                if (e.K == null) { fresh1.Add(e.T); e.T.Missions = 1; Grade(e.T); e.T.Ref = NewRef(); Tiles.Add(e.T); seen.Add(e.T); e.T.Seen(Place); e.K = e.T; e.Doors = true; New++; continue; }
                Known++; e.Doors = Turned(e.K, e.T, g, out g); bool first = seen.Add(e.K); if (first) { e.K.Missions++; e.K.Seen(Place); } if (e.K.Set == "") e.K.Set = e.T.Set;
                if (e.Doors) AddDoors(e.K, e.T, g, first); Merge(e.K, e.T, g); Grade(e.K);
            }
            Settle(fresh1, seen);
            // Fixed: turning the map this far (degrees) stands its biggest tile as the library keeps it, the same in every mission.
            Fixed = 0; On = new List<TileLaid>(); double big = 0; var more = new List<TrailWide.Door>();
            foreach (var e in all)
            {
                if (e.K == null) continue; TileFit f = TileMatch.Fit(e.T, e.K, null); if (f.Score < Same) continue; bool told = Turned(e.K, e.T, f, out f);
                var lies = TileDraw.Lay(e.K, f, e.X, e.Y, e.Room); lies.Told = told; lies.Step = Moves.Count; On.Add(lies); if (Finished(e.K)) p.Laid.Add(lies); if (!e.Doors || !told) continue; e.K.Ready(); if (e.K.Area > big && f.Also.Count == 0) { big = e.K.Area; Fixed = f.Turn; } double a = -f.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
                foreach (var d in e.K.Doors)
                {
                    double x = d.X - f.X, y = d.Y - f.Y, wx = e.X + c * x - s * y, wy = e.Y + s * x + c * y; bool have = false;
                    foreach (var q in p.Doors) if (Math.Abs(q.X - wx) < Apart && Math.Abs(q.Y - wy) < Apart) have = true; foreach (var q in more) if (Math.Abs(q.X - wx) < Apart && Math.Abs(q.Y - wy) < Apart) have = true;
                    if (!have) more.Add(new TrailWide.Door { X = wx, Y = wy, Turn = d.Turn - f.Turn, Long = d.Long, A = e.Room, End = true });
                }
            }
            p.Doors.AddRange(more); Fold(seen); if (Fixes != null) { var on = new Dictionary<int, string>(); foreach (var e in all) if (e.K != null) on[e.Room] = e.K.Ref; Fixes.Learned(p, on, Place, set, At); } MsPerTile = all.Count == 0 ? 0 : sw.ElapsedMilliseconds / (double)all.Count; Trim();
            // (last: what the mission showed is learned and kept as it was; only the kept picture gets the finished tiles)
            var pool = Tiles.FindAll(delegate(TileSheet k) { return Finished(k) && k.Doors.Count > 0 && (k.Set == (set ?? "") || k.Set == "" || (Place != "" && k.Places.ContainsKey(Place))); }); var own = new HashSet<int>(); foreach (var e in all) own.Add(e.Room);
            DrawError = ""; try { TileDraw.Complete(p, pool, own); } catch (Exception x) { DrawError = x.Message; } foreach (var q in p.Laid) if (q.Part) q.Step = Moves.Count;   // (what was learned stays)
        }
        // ---- a room cut differently from last time ------------------------------------------------------------------
        // (2026-12-27, the owner: "It needs to get better at reading tiles and matching previous reads to new reads") A tile that
        // matches none as a whole may still be a known room: a little more or less of it, or two known rooms the reader took for one.
        public int Differently, Double, Several, Doubted; public static int PairsMost = 40;   // so matched; rooms taken apart so; tiles that look like several known ones; not learned
        static bool Room(TileSheet t) { return Math.Sqrt((double)t.W * t.W + (double)t.H * t.H) >= 100; }   // (smaller ones are too plain, cells)
        bool Alike(TileSheet a, TileSheet b) { return a != b && !Differ(a, b) && Room(a) && Room(b); }
        static TileMatch.Shared Share(TileSheet a, TileSheet b, out bool turned) { a.Ready(); b.Ready(); turned = a.Area > b.Area; return turned ? TileMatch.Share(b, a) : TileMatch.Share(a, b); }
        // How t lies on k, out of how k lies on t.
        static TileFit Back(TileFit f) { double a = -f.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); return new TileFit { Score = f.Score, Turn = -f.Turn, X = -(c * f.X - s * f.Y), Y = -(s * f.X + c * f.Y) }; }
        // True: t is dealt with. k: the tile it is, null when it is several or was not learned.
        bool Otherwise(TileSheet t, HashSet<TileSheet> seen, out TileSheet k)
        {
            k = null; if (!Room(t)) return false; t.Ready(); TileFit fit = null; double least = 0, inT = 0; bool part = false, over = false;
            foreach (var q in Tiles)
            {
                if (!Alike(q, t)) continue; q.Ready(); if (!Kept(q) && (q.Area < 0.7 * t.Area || q.Area > 1.4 * t.Area)) continue; bool turned; var m = Share(t, q, out turned); double of = turned ? m.InB : m.InA, on = turned ? m.InA : m.InB; if (m.Fit.Score < TileMatch.Alike) continue;   // of: t's share, on: q's
                if (m.Near) { if (k == null || m.Fit.Score > fit.Score) { k = q; fit = turned ? Back(m.Fit) : m.Fit; least = on; inT = of; } }
                else if (Kept(q)) { if (of >= TileMatch.Inside) part = true; else if (on >= TileMatch.Inside) over = true; }
            }
            if (k != null)
            {
                Known++; Differently++; bool first = seen.Add(k); if (first) { k.Missions++; k.Seen(Place); } var on = t.Copy(); double a = fit.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
                // (one seen once only, and now more of it: the fuller drawing stays)
                if (first && k.Missions == 2 && !Kept(k) && least > 0.97 && inT < 0.97 && inT >= TileMatch.Most && t.Quality() >= k.Quality() - 2)
                {
                    foreach (var d in k.Doors) { double dx = d.X - fit.X, dy = d.Y - fit.Y; d.X = c * dx + s * dy; d.Y = -s * dx + c * dy; d.Turn -= fit.Turn; }
                    k.Lines = null; k.W = t.W; k.H = t.H; k.V = t.V; k.C = t.C; k.Looks = Math.Max(k.Looks, t.Looks); k.Q = 0; k.Full = false; k.Pts = null; k.Near = null; Swapped++; Redrawn(k, fit); Grade(k); AddDoors(k, t, new TileFit { Score = 1 }, false); return true;
                }
                var own = k; on.Doors.RemoveAll(delegate(TileDoor d) { return !AtEdge(own, c * d.X - s * d.Y + fit.X, s * d.X + c * d.Y + fit.Y); }); AddDoors(k, on, fit, first); return true;
            }
            var ps = Pieces(t, null, delegate(TileSheet q) { return q.Missions >= 2 || Kept(q); }); if (ps != null) { Double++; foreach (var q in ps) { Known++; if (seen.Add(q)) { q.Missions++; q.Seen(Place); } } return true; }
            // Part of a room a person checked, or such a room and more: the person's borders are right, so this cut is not.
            if (part || over) { Doubted++; return true; }
            return false;
        }
        // For tools/Measure-PantheonTiles.ps1: pairs that are one room, and pairs where one is a part of the other.
        public int[] Twice() { var o = new int[2]; for (int i = 0; i < Tiles.Count; i++) for (int j = 0; j < i; j++) { if (!Alike(Tiles[i], Tiles[j])) continue; bool turned; var m = Share(Tiles[i], Tiles[j], out turned); if (m.Same) o[0]++; else if (m.Fit.Score >= TileMatch.Alike && m.InA >= TileMatch.Inside) o[1]++; } return o; }
        static bool AtEdge(TileSheet k, double x, double y) { for (int j = -4; j <= 4; j += 2) for (int i = -4; i <= 4; i += 2) { int u = (int)(2 * (x + i) + k.W / 2.0), v = (int)(2 * (y + j) + k.H / 2.0); if ((uint)u < (uint)k.W && (uint)v < (uint)k.H && k.C[v * k.W + u] != 0) return true; } return false; }
        // The known rooms that t is made of, two or more that fill it; null: it is not. from: only of these; the first of them must be in it.
        List<TileSheet> Pieces(TileSheet t, TileSheet must, Predicate<TileSheet> may)
        {
            t.Ready(); var left = t.Copy(); double all = t.Area, had = 0; var o = new List<TileSheet>();
            for (int n = 0; n < 4 && had < Filled * all; n++)
            {
                TileSheet best = null; TileFit by = null; left.Pts = null; left.Near = null; left.Ready(); if (left.Pts.Length < 160) break;
                foreach (var q in n == 0 && must != null ? new List<TileSheet> { must } : Tiles)
                {
                    if (!Alike(q, t) || (may != null && !may(q))) continue; q.Ready(); if (q.Area > 1.05 * left.Area) continue; bool turned; var m = Share(q, left, out turned); double of = turned ? m.InB : m.InA; if (m.Fit.Score < TileMatch.Alike || of < TileMatch.Most) continue;
                    if (best == null || q.Area > best.Area) { best = q; by = turned ? Back(m.Fit) : m.Fit; }
                }
                if (best == null) break; o.Add(best); double a = by.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); var off = Off(best);
                for (int i = 0; i < left.C.Length; i++)
                {
                    if (left.C[i] == 0) continue; double dx = i % left.W - left.W / 2.0 - 2 * by.X, dy = i / left.W - left.H / 2.0 - 2 * by.Y; int u = (int)Math.Floor(c * dx + s * dy + best.W / 2.0), v = (int)Math.Floor(-s * dx + c * dy + best.H / 2.0);
                    if ((uint)u >= (uint)best.W || (uint)v >= (uint)best.H || off[v * best.W + u] > Loose) continue; had++; left.C[i] = 0; left.V[i] = 0;
                }
            }
            return o.Count >= 2 && had >= Filled * all ? o : null;
        }
        const double Filled = 0.85;
        // The library itself: two drawings of one room become one; a tile that looks like several others is noted for the page to ask
        // about, and stays. First what this mission brought, then a few pairs of its other tiles, others each time.
        void Settle(List<TileSheet> fresh, HashSet<TileSheet> seen)
        {
            int left = PairsMost; var rnd = new Random((int)(At & 0x7fffffff)); var ask = new List<TileSheet>(fresh); var rest = new List<TileSheet>(seen); while (rest.Count > 0) { int i = rnd.Next(rest.Count); if (!ask.Contains(rest[i])) ask.Add(rest[i]); rest.RemoveAt(i); }
            foreach (var t in ask)
            {
                if (!Tiles.Contains(t) || !Room(t)) continue; var others = Tiles.FindAll(delegate(TileSheet q) { return Alike(q, t); }); int from = others.Count == 0 ? 0 : rnd.Next(others.Count);
                for (int n = 0; n < others.Count && left > 0; n++)
                {
                    var b = others[(from + n) % others.Count]; if (!Tiles.Contains(b) || (Kept(b) && Kept(t))) continue; left--; bool turned; var m = Share(t, b, out turned); if (m.Fit.Score < TileMatch.Alike) continue;
                    if (m.Same)
                    {
                        TileSheet k = Kept(b) || (!Kept(t) && (b.Missions > t.Missions || (b.Missions == t.Missions && b.Area >= t.Area))) ? b : t, g = k == b ? t : b; bool toK = (g == t) != turned; var f = toK ? m.Fit : Back(m.Fit); double a = f.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
                        g.Doors.RemoveAll(delegate(TileDoor d) { return !AtEdge(k, c * d.X - s * d.Y + f.X, s * d.X + c * d.Y + f.Y); }); Join(k, g, f); if (seen.Remove(g)) seen.Add(k); if (g == t) break; continue;
                    }
                    TileSheet small = turned ? b : t, big = turned ? t : b; if (Kept(big) || m.InA < TileMatch.Inside) continue; var ps = Pieces(big, small, null); if (ps == null) continue;
                    Several++; if (Fixes != null) Fixes.Differs(big, null);
                }
            }
        }
        static bool Entered(TrailWide.Plan p, int room)
        {
            foreach (var w in p.Way) for (int i = 0; i + 1 < w.Length; i += 2) { int x = (int)((w[i] - p.X0) * 2), y = (int)((w[i + 1] - p.Y0) * 2); if ((uint)x < (uint)p.W && (uint)y < (uint)p.H && p.Room[y * p.W + x] == room) return true; }
            return false;
        }
        // A finished tile: fully scanned, or reviewed by the person.
        bool Finished(TileSheet k) { return k.Full || Kept(k); }
        // Only the places of the tiles a map shows, for one that was learned from before places were kept.
        public void LearnPlaces(TrailWide.Plan p, string set)
        {
            var all = new List<Seen>(); var seen = new HashSet<TileSheet>(); foreach (int r in TrailWide.WholeRooms(p, new List<int>())) Look(p, r, set, false, all);
            foreach (var e in all) { TileFit f; if (e.T.Doors.Count == 0) continue; var k = Find(e.T, false, out f); if (k != null && seen.Add(k)) { k.Seen(Place); Known++; } }
        }
        // (2026-12-25, the owner: "so it doesn't make up tiles") A place's rooms come under more than one of the game's folders:
        // the Narmer missions on Mars use Grineer rooms. Such a room is one tile when its lines agree nearly wholly (Twin;
        // rooms under Large map px from corner to corner are too plain to tell. On the owner's first 59 tiles the four rooms there
        // twice scored 0.92 to 0.94, all others 0.89 at most).
        public static double Twin = 0.9; const double Large = 40; public int Folded;
        static bool Big(TileSheet t) { return Math.Sqrt((double)t.W * t.W + (double)t.H * t.H) / 2 >= Large; }
        static bool Differ(TileSheet a, TileSheet b) { return a.Set != "" && b.Set != "" && a.Set != b.Set; }
        // Tiles the library holds twice for that reason, from before it knew: the sharper drawing stays and gets the other's
        // doors, missions and places. All pairs while the library is small, later those of this mission's tiles.
        public void Fold(HashSet<TileSheet> seen)
        {
            for (int i = 0; i < Tiles.Count; i++) for (int j = i + 1; j < Tiles.Count; j++)
            {
                TileSheet k = Tiles[i], t = Tiles[j]; if (!Differ(k, t) || !Big(k) || !Big(t) || (Tiles.Count > 200 && !seen.Contains(k) && !seen.Contains(t))) continue;
                bool same = false; foreach (var p in t.Places.Keys) if (k.Places.ContainsKey(p)) same = true; if (!same) continue;
                if (Kept(k) && Kept(t)) continue; if (Kept(t) || (t.Q > k.Q && !Kept(k))) { var x = k; k = t; t = x; } var f = TileMatch.Fit(t, k, null); if (f.Score < Twin) continue;
                Join(k, t, f); if (seen.Remove(t)) seen.Add(k); i = -1; break;
            }
        }
        // t is k: k gets its doors, missions and places, and t goes.
        void Join(TileSheet k, TileSheet t, TileFit f)
        {
            bool told = Turned(k, t, f, out f); if (told) AddDoors(k, t, f, false); Moves.Add(new TileMove { From = t.Ref, To = k.Ref, Turn = f.Turn, X = f.X, Y = f.Y, Told = told }); k.Missions += t.Missions; k.Looks = Math.Min(MaxLooks, k.Looks + t.Looks); if (k.Home == "") k.Home = t.Home;
            foreach (var p in t.Places) { int n; k.Places.TryGetValue(p.Key, out n); k.Places[p.Key] = n + p.Value; }
            foreach (var l in Lists) for (int q = 0; q < l.Refs.Length; q++) if (l.Refs[q] == t.Ref) l.Refs[q] = k.Ref;
            Tiles.Remove(t); Folded++;
        }
        internal const double Apart = 10;              // map px: doors closer than this are one
        static TileDoor Of(TrailWide.Door d, Seen e) { return new TileDoor { X = d.X - e.X, Y = d.Y - e.Y, Turn = d.Turn, Long = d.Long, N = 1 }; }
        static void Look(TrailWide.Plan p, int room, string set, bool open, List<Seen> all)
        {
            var e = new Seen { Room = room, Open = open }; e.T = Sample(p, room, out e.X, out e.Y); if (e.T == null) return; e.T.Set = set ?? "";
            foreach (var d in p.Doors) if (d.A == room || d.B == room) e.T.Doors.Add(Of(d, e)); all.Add(e);
        }
        internal static void Grade(TileSheet t) { t.Q = Math.Max(t.Q, t.Quality()); if (t.Q >= FullFrom) t.Full = true; }
        // A tile alike from two sides (a plain passage) fits more than one way round: the way its doors agree with the known
        // ones is taken. False: they do not tell, so no door may be carried over.
        internal static bool Turned(TileSheet k, TileSheet t, TileFit f, out TileFit best)
        {
            best = f; if (f.Also.Count == 0) return true; var all = new List<TileFit> { f }; all.AddRange(f.Also); int most = -1;
            foreach (var g in all)
            {
                double a = g.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); int n = 0;
                foreach (var d in t.Doors) foreach (var q in k.Doors) if (Math.Abs(c * d.X - s * d.Y + g.X - q.X) < Apart && Math.Abs(s * d.X + c * d.Y + g.Y - q.Y) < Apart) { n++; break; }
                if (n > most) { most = n; best = g; }
            }
            return most >= 1 && most >= Math.Min(t.Doors.Count, k.Doors.Count);
        }
        // t's doors onto k. first: k's first time in this mission (a door counts once a mission).
        internal void AddDoors(TileSheet k, TileSheet t, TileFit f, bool first)
        {
            double a = f.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
            foreach (var d in t.Doors)
            {
                double x = c * d.X - s * d.Y + f.X, y = s * d.X + c * d.Y + f.Y; TileDoor o = null; foreach (var q in k.Doors) if (Math.Abs(q.X - x) < Apart && Math.Abs(q.Y - y) < Apart) o = q;
                if (o == null && Fixes != null && Fixes.Barred(k.Ref, x, y)) continue;
                if (o == null && Kept(k)) { Fixes.Differs(k, new TileDoor { X = x, Y = y, Turn = d.Turn + f.Turn, Long = d.Long, N = 1 }); continue; }
                if (o != null && Kept(k)) { if (first) o.N++; continue; }
                if (o == null) { k.Doors.Add(new TileDoor { X = x, Y = y, Turn = d.Turn + f.Turn, Long = d.Long, N = 1 }); if (k.Full) Later++; } else { double g = 1.0 / (o.N + 1); o.X += (x - o.X) * g; o.Y += (y - o.Y) * g; o.Long += (d.Long - o.Long) * g; if (first) o.N++; }
            }
        }
        internal static TileSheet Sample(TrailWide.Plan p, int room, out double mx, out double my)
        {
            int w = p.W, h = p.H, x0 = w, y0 = h, x1 = -1, y1 = -1; mx = my = 0; for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if (p.Room[y * w + x] == room) { x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); y0 = Math.Min(y0, y); y1 = Math.Max(y1, y); }
            if (x1 < 0) return null; const int E = 4; x0 = Math.Max(0, x0 - E); y0 = Math.Max(0, y0 - E); x1 = Math.Min(w - 1, x1 + E); y1 = Math.Min(h - 1, y1 + E);
            var t = new TileSheet { W = x1 - x0 + 1, H = y1 - y0 + 1 }; t.V = new byte[t.W * t.H]; t.C = new byte[t.W * t.H]; var lab = new int[t.W * t.H];
            for (int y = 0; y < t.H; y++) for (int x = 0; x < t.W; x++) if (p.Room[(y + y0) * w + x + x0] == room) lab[y * t.W + x] = 1;
            // The room, what is closed in by it (a table, a pit) and its own lines round it.
            TrailWide.Spread(lab, t.W, t.H, E, delegate(int i) { int x = i % t.W + x0, y = i / t.W + y0, r = p.Room[y * w + x]; return r == 0 || r == room; });
            Holes(lab, t.W, t.H); int looks = 0, n = 0; int ox = (int)Math.Round((p.X0 - p.S.X0) * 2), oy = (int)Math.Round((p.Y0 - p.S.Y0) * 2);
            for (int y = 0; y < t.H; y++) for (int x = 0; x < t.W; x++)
            {
                int i = y * t.W + x; if (lab[i] == 0) continue; int sx = x + x0 + ox, sy = y + y0 + oy; if ((uint)sx >= (uint)p.S.W || (uint)sy >= (uint)p.S.H) continue; int j = sy * p.S.W + sx;
                t.C[i] = (byte)Math.Max(1, Math.Min(MaxLooks, (int)p.S.Seen[j])); t.V[i] = p.S.V[j]; looks += t.C[i]; n++;
            }
            if (n < 400) return null; t.Looks = looks / n; return TileMatch.Middle(t, p.X0 + x0 / 2.0, p.Y0 + y0 / 2.0, out mx, out my);
        }
        static void Holes(int[] lab, int w, int h)
        {
            var s = new Stack<int>(); var seen = new bool[w * h]; for (int i = 0; i < w * h; i++) { int x = i % w, y = i / w; if ((x == 0 || y == 0 || x == w - 1 || y == h - 1) && lab[i] == 0 && !seen[i]) { seen[i] = true; s.Push(i); } }
            while (s.Count > 0) { int i = s.Pop(), x = i % w, y = i / w; for (int d = 0; d < 4; d++) { int nx = x + (d == 0 ? 1 : d == 1 ? -1 : 0), ny = y + (d == 2 ? 1 : d == 3 ? -1 : 0); if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (lab[j] == 0 && !seen[j]) { seen[j] = true; s.Push(j); } } }
            for (int i = 0; i < w * h; i++) if (!seen[i]) lab[i] = 1;
        }
        internal TileSheet Find(TileSheet t, bool full, out TileFit fit)
        {
            TileSheet best = null; fit = null; foreach (var k in Tiles) { bool other = Differ(k, t); if ((full && !k.Full) || (other && (Place == "" || !k.Places.ContainsKey(Place) || !Big(k)))) continue; var f = TileMatch.Fit(t, k, null); if (f.Score >= (other ? Twin : Same) && (fit == null || f.Score > fit.Score)) { fit = f; best = k; } }
            return best;
        }
        // t's lines onto k's drawing (averaged by the looks behind each). Left out when it would make
        // the drawing worse; past Enough missions a drawing that no longer gains is only counted.
        void Merge(TileSheet k, TileSheet t, TileFit f)
        {
            double a, c, s;
            if (k.Skipped >= Enough) return; Tune(k, t, f); if (Kept(k) && OtherEdge(k, t, f)) { Fixes.Differs(k, null); return; } a = f.Turn * Math.PI / 180; c = Math.Cos(a); s = Math.Sin(a); var was = k.V; var wc = k.C; int q0 = k.Quality(), l0 = k.Looks; var v = (byte[])k.V.Clone(); var n = (byte[])k.C.Clone();
            // A cell of k is cell R(-turn)(cell - move) of t.
            for (int y = 0; y < k.H; y++) for (int x = 0; x < k.W; x++)
            {
                double dx = x - k.W / 2.0 - 2 * f.X, dy = y - k.H / 2.0 - 2 * f.Y, tx = c * dx + s * dy + t.W / 2.0, ty = -s * dx + c * dy + t.H / 2.0; int ix = (int)Math.Floor(tx), iy = (int)Math.Floor(ty); if (ix < 0 || iy < 0 || ix + 1 >= t.W || iy + 1 >= t.H) continue;
                int j = iy * t.W + ix, m = Math.Min(Math.Min(t.C[j], t.C[j + 1]), Math.Min(t.C[j + t.W], t.C[j + t.W + 1])); if (m == 0) continue; int i = y * k.W + x; if (wc[i] == 0) continue;
                double fx = tx - ix, fy = ty - iy, z = (t.V[j] * (1 - fx) + t.V[j + 1] * fx) * (1 - fy) + (t.V[j + t.W] * (1 - fx) + t.V[j + t.W + 1] * fx) * fy;
                v[i] = (byte)Math.Round((was[i] * (double)wc[i] + z * m) / (wc[i] + m)); n[i] = (byte)Math.Min(MaxLooks, wc[i] + m);
            }
            k.V = v; k.C = n; k.Looks = Math.Min(MaxLooks, k.Looks + t.Looks); int q1 = k.Quality();
            if (Log != null) Log(k.W + "x" + k.H + " fit " + f.Score.ToString("0.00") + " turn " + f.Turn.ToString("0.0") + " q " + q0 + " to " + q1 + " sample q " + t.Quality());
            if (Kept(k) && t.Quality() > Math.Max(q0, q1) + 5)
            {
                // (the owner, 2026-12-27: "After human review, a tile can continue to be improved by pantheon in resolution and
                // definition") The clearer lines, inside the edge a person confirmed: its ground and doors stay as they are.
                var one = k.Copy(); for (int y = 0; y < k.H; y++) for (int x = 0; x < k.W; x++)
                {
                    int i = y * k.W + x; double dx = x - k.W / 2.0 - 2 * f.X, dy = y - k.H / 2.0 - 2 * f.Y, tx = c * dx + s * dy + t.W / 2.0, ty = -s * dx + c * dy + t.H / 2.0; int ix = (int)Math.Floor(tx), iy = (int)Math.Floor(ty); if (wc[i] == 0) continue; one.V[i] = was[i]; one.C[i] = wc[i]; if (ix < 0 || iy < 0 || ix + 1 >= t.W || iy + 1 >= t.H) continue;
                    int j = iy * t.W + ix, m = Math.Min(Math.Min(t.C[j], t.C[j + 1]), Math.Min(t.C[j + t.W], t.C[j + t.W + 1])); if (m == 0) continue;
                    double fx = tx - ix, fy = ty - iy; one.V[i] = (byte)Math.Round((t.V[j] * (1 - fx) + t.V[j + 1] * fx) * (1 - fy) + (t.V[j + t.W] * (1 - fx) + t.V[j + t.W + 1] * fx) * fy); one.C[i] = (byte)m;
                }
                one.Looks = Math.Max(l0, t.Looks); int q3 = one.Quality(); if (q3 > Math.Max(q0, q1)) { k.V = one.V; k.C = one.C; k.Looks = one.Looks; q1 = q3; }
            }
            int q2 = t.Quality(); if (q2 > Math.Max(q0, q1) + 5 && !Kept(k))
            {
                // The sample alone is clearer than the two together: it becomes the drawing, the doors moved onto it.
                foreach (var d in k.Doors) { double dx = d.X - f.X, dy = d.Y - f.Y; d.X = c * dx + s * dy; d.Y = -s * dx + c * dy; d.Turn -= f.Turn; }
                k.Lines = null; k.W = t.W; k.H = t.H; k.V = t.V; k.C = t.C; k.Looks = Math.Max(k.Looks, t.Looks); k.Q = q2; k.Skipped = 0; k.Pts = null; k.Near = null; Swapped++; Redrawn(k, f); return;
            }
            if (q1 < q0) { k.V = was; k.C = wc; k.Looks = l0; Blurred++; if (q0 >= 85) k.Skipped++; q1 = q0; } else if (q1 == q0 && q0 >= 95) k.Skipped++; else k.Skipped = 0;
            k.Q = Math.Max(k.Q, q1); k.Pts = null; k.Near = null; if (k.V != was) k.Lines = null;
        }
        // Whether t, laid on k, has ground more than drawing accuracy (Loose cells) outside k's, or lacks as much of k's.
        const int Loose = 6, LooseMost = 80;
        internal static bool OtherEdge(TileSheet k, TileSheet t, TileFit f)
        {
            double a = f.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); var kg = Off(k); var tg = Off(t); int n = 0;
            for (int i = 0; i < t.C.Length && n <= LooseMost; i++) { if (t.C[i] == 0) continue; double x = i % t.W - t.W / 2.0, y = i / t.W - t.H / 2.0; int nx = (int)Math.Round(c * x - s * y + 2 * f.X + k.W / 2.0), ny = (int)Math.Round(s * x + c * y + 2 * f.Y + k.H / 2.0); if ((uint)nx >= (uint)k.W || (uint)ny >= (uint)k.H ? Beyond(nx, ny, k) : kg[ny * k.W + nx] > Loose) n++; }
            if (n > LooseMost) return true; n = 0;
            for (int i = 0; i < k.C.Length && n <= LooseMost; i++) { if (k.C[i] == 0) continue; double x = i % k.W - k.W / 2.0 - 2 * f.X, y = i / k.W - k.H / 2.0 - 2 * f.Y; int nx = (int)Math.Round(c * x + s * y + t.W / 2.0), ny = (int)Math.Round(-s * x + c * y + t.H / 2.0); if ((uint)nx >= (uint)t.W || (uint)ny >= (uint)t.H ? Beyond(nx, ny, t) : tg[ny * t.W + nx] > Loose) n++; }
            return n > LooseMost;
        }
        static byte[] Off(TileSheet t) { var on = new byte[t.C.Length]; for (int i = 0; i < on.Length; i++) on[i] = (byte)(t.C[i] == 0 ? 0 : 1); return TrailWide.Away(on, t.W, t.H); }
        static bool Beyond(int x, int y, TileSheet t) { return x < -Loose || y < -Loose || x >= t.W + Loose || y >= t.H + Loose; }
        // The last fraction of a pixel: the lie at which t's own strengths under k's line are highest.
        static void Tune(TileSheet k, TileSheet t, TileFit f)
        {
            var at = new List<int>(); for (int i = 0; i < k.V.Length; i++) if (k.C[i] != 0 && k.V[i] >= 90) at.Add(i); int step = Math.Max(1, at.Count / 1500);
            Func<double, double, double, double> sum = delegate(double mx, double my, double turn)
            {
                double a = turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), z = 0;
                for (int q = 0; q < at.Count; q += step)
                {
                    int i = at[q]; double dx = i % k.W - k.W / 2.0 - mx, dy = i / k.W - k.H / 2.0 - my, tx = c * dx + s * dy + t.W / 2.0, ty = -s * dx + c * dy + t.H / 2.0; int ix = (int)Math.Floor(tx), iy = (int)Math.Floor(ty); if (ix < 0 || iy < 0 || ix + 1 >= t.W || iy + 1 >= t.H) continue;
                    int j = iy * t.W + ix; double fx = tx - ix, fy = ty - iy; z += k.V[i] * ((t.V[j] * (1 - fx) + t.V[j + 1] * fx) * (1 - fy) + (t.V[j + t.W] * (1 - fx) + t.V[j + t.W + 1] * fx) * fy);
                }
                return z;
            };
            double x0 = 2 * f.X, y0 = 2 * f.Y, u0 = f.Turn, top = sum(x0, y0, u0);
            for (double st = 1, tu = 1; st > 0.05; )
            {
                double bx = x0, by = y0, bu = u0; bool up = false;
                for (int m = 0; m < 27; m++) { if (m == 13) continue; double x = x0 + (m % 3 - 1) * st, y = y0 + (m / 3 % 3 - 1) * st, u = u0 + (m / 9 - 1) * tu, z = sum(x, y, u); if (z > top) { top = z; bx = x; by = y; bu = u; up = true; } }
                x0 = bx; y0 = by; u0 = bu; if (!up) { st /= 2; tu /= 2; }
            }
            f.X = x0 / 2; f.Y = y0 / 2; f.Turn = u0;
        }
        public Action<string> Log;            // for measuring
        internal static string NewRef() { var b = new byte[9]; using (var r = new System.Security.Cryptography.RNGCryptoServiceProvider()) r.GetBytes(b); return Convert.ToBase64String(b).Replace('+', '-').Replace('/', '_'); }
        void Trim() { if (Tiles.Count <= Keep) return; Tiles.Sort(delegate(TileSheet a, TileSheet b) { int c = Kept(b).CompareTo(Kept(a)); if (c == 0) c = b.Missions.CompareTo(a.Missions); return c != 0 ? c : b.Q.CompareTo(a.Q); }); Tiles.RemoveRange(Keep, Tiles.Count - Keep); }

        // ---- ready to share ------------------------------------------------------------------------------------------
        // How many map px the game's map has for a metre, from the missions whose log gave places enough (TrailWide.CheckLog):
        // the middle of the last ones, once three missions and most of them agree; 0 till then.
        public List<double> Scales = new List<double>();
        public void AddScale(double perMetre) { if (!(perMetre > 0.01 && perMetre < 100)) return; Scales.Add(perMetre); if (Scales.Count > 15) Scales.RemoveAt(0); }
        public double Scale { get { var s = new List<double>(Scales); s.Sort(); if (s.Count < 3) return 0; double m = s[s.Count / 2]; int n = 0; foreach (double v in s) if (Math.Abs(v - m) <= 0.02 * m) n++; return n >= 3 && 2 * n > s.Count ? m : 0; } }
        // The tiles fit for other players, as tiles\share-ready.json: { "sets": { "<place>_<folder>": [{ ref, name, scale, outline,
        // walls, doors, q, full, looks, missions, reviewed?, tags?, tagsOnly? }] } } (Pantheon.TileShare.psm1 says each field). Fit: fully scanned, seen in
        // ReadyMissions missions or more (a wrong cut doesn't come twice), with a door, of a known place, not one of the
        // small ones that two PCs cannot tell apart, and drawn by its lines well enough to be known again.
        // tags: what happens in it (TagsOf: from the library's path, each tile's list as text, and whether a person judged one of
        // them). A tile a person tagged that is not fit to go goes along as "tagsOnly", for the tags' sake.
        public static Func<string, Dictionary<string, KeyValuePair<string, bool>>> TagsOf;
        public static int ReadyMissions = 2; const int ReadyDoors = 16;
        public string Ready(Dictionary<string, KeyValuePair<string, bool>> tags)
        {
            var loose = new HashSet<string>(); KeyValuePair<string, bool> said; if (tags == null) tags = new Dictionary<string, KeyValuePair<string, bool>>(); var sets = new SortedDictionary<string, List<TileSheet>>(StringComparer.Ordinal); int scale = (int)Math.Round(100 * Scale);
            foreach (var t in Tiles)
            {
                if (t.Shared() == "") continue;
                if ((!Kept(t) && (!t.Full || t.Q < FullFrom || t.Missions < ReadyMissions)) || t.Doors.Count == 0) { if (!tags.TryGetValue(t.Ref, out said) || !said.Value) continue; loose.Add(t.Ref); }   // (one a person checked needs no second mission)
                if (Kept(t)) t.Lines = AsChecked(t); if (t.Lines == null) t.Lines = TileShape.Of(t); if (t.Lines.Length == 0 || TileShape.Across(t.Lines[0]) < TileMatch.Least) continue;
                // In one set only, and always the same: two sets with the same drawing in them would show that one PC sent both.
                if (t.Home == "") { int most = 0; foreach (var q in t.Places) if (q.Value > most) { most = q.Value; t.Home = q.Key; } } string at = t.Shared();
                List<TileSheet> l; if (!sets.TryGetValue(at, out l)) sets[at] = l = new List<TileSheet>(); l.Add(t);
            }
            var o = new System.Text.StringBuilder("{\"sets\":{"); int n = 0;
            foreach (var s in sets)
            {
                s.Value.Sort(delegate(TileSheet a, TileSheet b) { return string.CompareOrdinal(a.Ref, b.Ref); }); if (n++ > 0) o.Append(','); o.Append(Str(s.Key)).Append(":["); int m = 0;
                foreach (var t in s.Value)
                {
                    if (m++ > 0) o.Append(','); o.Append("{\"ref\":").Append(Str(t.Ref)).Append(",\"name\":").Append(Str(t.Name)).Append(",\"scale\":").Append(scale).Append(",\"outline\":").Append(Ints(t.Lines[0])).Append(",\"walls\":[");
                    for (int i = 1; i < t.Lines.Length; i++) o.Append(i > 1 ? "," : "").Append(Ints(t.Lines[i])); o.Append("],\"doors\":[");
                    var ds = new List<TileDoor>(t.Doors); ds.Sort(delegate(TileDoor a, TileDoor b) { return b.N.CompareTo(a.N); }); if (ds.Count > ReadyDoors) ds.RemoveRange(ReadyDoors, ds.Count - ReadyDoors);
                    for (int i = 0; i < ds.Count; i++) { var d = ds[i]; int u = (int)Math.Round(d.Turn) % 360; if (u < 0) u += 360; o.Append(i > 0 ? "," : "").Append(Ints(new[] { (int)Math.Round(d.X), (int)Math.Round(d.Y), u, Math.Max(1, (int)Math.Round(d.Long)), Math.Max(1, d.N) })); }
                    o.Append("],\"q\":").Append(Math.Min(100, t.Q)).Append(t.Full || !loose.Contains(t.Ref) ? ",\"full\":1,\"looks\":" : ",\"full\":0,\"looks\":").Append(Math.Max(1, t.Looks)).Append(",\"missions\":").Append(t.Missions).Append(Kept(t) ? ",\"reviewed\":1" : "");
                    if (tags.TryGetValue(t.Ref, out said)) o.Append(",\"tags\":").Append(said.Key); o.Append(loose.Contains(t.Ref) ? ",\"tagsOnly\":1}" : "}");
                }
                o.Append(']');
            }
            string gone = Fixes == null ? "" : Fixes.Retired(scale); return o.Append(gone == "" ? "}}" : "},\"retired\":" + gone + "}").ToString();
        }
        internal static string Ints(int[] v) { var o = new System.Text.StringBuilder("["); for (int i = 0; i < v.Length; i++) { if (i > 0) o.Append(','); o.Append(v[i].ToString(System.Globalization.CultureInfo.InvariantCulture)); } return o.Append(']').ToString(); }
        // Written only when it says something else than before; with nothing ready and no file yet, none is made.
        public void WriteReady(string file)
        {
            string s = Ready(TagsOf == null ? null : TagsOf(Path.Combine(Path.GetDirectoryName(file), "library", "tiles.bin"))); bool has = File.Exists(file); if (has ? File.ReadAllText(file) == s : s == "{\"sets\":{}}") return;
            File.WriteAllText(file + ".new", s, new System.Text.UTF8Encoding(false)); if (has) File.Replace(file + ".new", file, null); else File.Move(file + ".new", file);
        }

        // ---- names ---------------------------------------------------------------------------------------------------
        // The log names the rooms of the level a player leaves, all together and with no place. A tile is one of them, so over
        // some missions only its own name is left. Each name is weighed: a list without it speaks against it (Missed: a line can
        // go unread), and so does each list that has it where the tile was not seen (Shown: how often a named room is seen
        // whole in that tileset). Named: seen in Least lists or more, a name as good as alone (Sure) and no other tile's.
        // For each mission whose rooms were listed, oldest first: how many of its tiles the library knew already, and how many were
        // new then. Tiles are kept in the order they came, so a tile is new in the first list that has it, unless a list before
        // has a later one or it was seen in more missions than lists have it.
        public List<int[]> Met()
        {
            var o = new List<int[]>(); var at = new Dictionary<string, int>(); var times = new Dictionary<string, int>(); var had = new HashSet<string>(); int top = -1; for (int i = 0; i < Tiles.Count; i++) at[Tiles[i].Ref] = i;
            foreach (var l in Lists) foreach (var r in new HashSet<string>(l.Refs)) { int n; times.TryGetValue(r, out n); times[r] = n + 1; }
            foreach (var l in Lists)
            {
                int known = 0, fresh = 0, high = top; foreach (var r in new HashSet<string>(l.Refs)) { int i; if (!at.TryGetValue(r, out i)) continue; high = Math.Max(high, i); if (!had.Add(r) || i < top || Tiles[i].Missions > times[r]) known++; else fresh++; }
                top = high; o.Add(new[] { known, fresh });
            }
            return o;
        }
        public class TileList { public string Set = ""; public string[] Names = new string[0], Refs = new string[0]; }
        const double Missed = 0.05, Sure = 0.95; const int LeastLists = 3, KeepLists = 400;
        // (2026-12-26) Not rooms, though the log lists them with the rooms: a level's region, its script and its light, the scenery
        // outside it, the Railjack and a relay.
        static bool IsRoom(string s) { return !System.Text.RegularExpressions.Regex.IsMatch(s, "(Region|Global|Gameplay|LevelInfo|Backdrop)$|^RailjackInterior|RelayHUB"); }
        public void AddList(string set, IList<string> names, IList<string> refs)
        {
            var n = new List<string>(); foreach (var s in names) if (s != null && System.Text.RegularExpressions.Regex.IsMatch(s, "^[A-Za-z][A-Za-z0-9_]{0,79}$") && IsRoom(s) && !n.Contains(s)) n.Add(s);
            if (string.IsNullOrEmpty(set) || n.Count == 0 || refs.Count == 0) return; Lists.Add(new TileList { Set = set, Names = n.ToArray(), Refs = new List<string>(refs).ToArray() }); if (Lists.Count > KeepLists) Lists.RemoveRange(0, Lists.Count - KeepLists); Names();
        }
        public void Names()
        {
            var sure = new Dictionary<string, List<TileSheet>>(); foreach (var t in Tiles) { t.Name = ""; t.Maybe = new string[0]; }
            var sets = new HashSet<string>(); foreach (var l in Lists) sets.Add(l.Set);
            foreach (string set in sets)
            {
                var ls = Lists.FindAll(delegate(TileList l) { return l.Set == set; }); double had = 0, seen = 0; var names = new HashSet<string>(); foreach (var l in ls) { had += l.Names.Length; seen += l.Refs.Length; foreach (string s in l.Names) if (IsRoom(s)) names.Add(s); }
                double shown = Math.Max(0.05, Math.Min(0.5, seen / had)), miss = Math.Log(1 - shown), gone = Math.Log(Missed);
                foreach (var t in Tiles)
                {
                    if (t.Set != set) continue; int k = 0; foreach (var l in ls) if (Array.IndexOf(l.Refs, t.Ref) >= 0) k++; if (k == 0) continue;
                    var w = new List<KeyValuePair<string, double>>(); double sum = Math.Exp(k * gone);   // (none of them: every list lacks it)
                    foreach (string n in names) { double g = 0; foreach (var l in ls) { bool here = Array.IndexOf(l.Refs, t.Ref) >= 0, named = Array.IndexOf(l.Names, n) >= 0; if (here && !named) g += gone; else if (named && !here) g += miss; } double z = Math.Exp(g); sum += z; w.Add(new KeyValuePair<string, double>(n, z)); }
                    w.Sort(delegate(KeyValuePair<string, double> a, KeyValuePair<string, double> b) { int c = b.Value.CompareTo(a.Value); return c != 0 ? c : string.CompareOrdinal(a.Key, b.Key); });
                    if (k >= LeastLists && w[0].Value / sum >= Sure) { List<TileSheet> s; string key = set + "/" + w[0].Key; if (!sure.TryGetValue(key, out s)) sure[key] = s = new List<TileSheet>(); s.Add(t); continue; }
                    double part = 0; var few = new List<string>(); for (int i = 0; i < w.Count && i < 3; i++) { part += w[i].Value; few.Add(set + "/" + w[i].Key); if (part / sum >= 0.9) break; } if (k >= 2 && part / sum >= 0.9) t.Maybe = few.ToArray();
                }
            }
            foreach (var s in sure) if (s.Value.Count == 1) s.Value[0].Name = s.Key; else foreach (var t in s.Value) t.Maybe = new[] { s.Key };
        }

        // ---- for the tiles page (Daedalus) ---------------------------------------------------------------------------
        // The file is read a tile at a time, so the page never holds the whole library: Page, every tile's facts; Pictures, one
        // place's drawings, "" for the tiles whose place is not known (PNG: white lines on see-through ground, two cells to a map pixel, as the library has them).
        // A tile's general kind by its shape, an id of app/data/tile-tags.json (the owner, 2026-12-28: "general categories most tiles
        // fall into ... big room tiles, small connector, hallway connector tiles, and 'little rooms'"): hallway, longer than wide
        // and narrow; big-room; little-room, with one way in; small-connector, with more. Limits tried on some 270 real tiles.
        // Its width is that of the widest place, in map px (the drawing has two cells to one); pillars and holes count as ground.
        internal static string Shape(TileSheet t)
        {
            int w = t.W + 2, h = t.H + 2, n = 0, wide = 0; var off = new byte[w * h]; var todo = new Stack<int>(); todo.Push(0); off[0] = 1;
            while (todo.Count > 0) { int i = todo.Pop(), x = i % w, y = i / w; for (int k = 0; k < 4; k++) { int u = x + (k == 0 ? 1 : k == 1 ? -1 : 0), v = y + (k == 2 ? 1 : k == 3 ? -1 : 0); if (u < 0 || v < 0 || u >= w || v >= h || off[v * w + u] != 0 || (u > 0 && v > 0 && u < w - 1 && v < h - 1 && t.C[(v - 1) * t.W + u - 1] != 0)) continue; off[v * w + u] = 1; todo.Push(v * w + u); } }
            // How far each cell is from the edge, slantwise too (5 a step, 7 across a corner): there and back once.
            var far = new int[w * h]; for (int i = 0; i < far.Length; i++) far[i] = off[i] != 0 ? 0 : 1000000;
            for (int y = 1; y < h - 1; y++) for (int x = 1; x < w - 1; x++) { int i = y * w + x; if (far[i] > 0) far[i] = Math.Min(Math.Min(far[i], Math.Min(far[i - 1], far[i - w]) + 5), Math.Min(far[i - w - 1], far[i - w + 1]) + 7); }
            for (int y = h - 2; y > 0; y--) for (int x = w - 2; x > 0; x--) { int i = y * w + x; if (far[i] == 0) continue; far[i] = Math.Min(Math.Min(far[i], Math.Min(far[i + 1], far[i + w]) + 5), Math.Min(far[i + w + 1], far[i + w - 1]) + 7); n++; if (far[i] > wide) wide = far[i]; }
            wide /= 5; double size = n / 4.0; return wide == 0 ? "" : wide <= 28 && size >= 2.3 * wide * wide ? "hallway" : size >= 1400 ? "big-room" : t.Doors.Count > 1 ? "small-connector" : "little-room";
        }
        public static string Page(string path)
        {
            var o = new System.Text.StringBuilder(); var inv = System.Globalization.CultureInfo.InvariantCulture; int n = 0;
            var all = new TileLib(); if (!Read(path, delegate(TileSheet t)
            {
                if (n++ > 0) o.Append(','); o.Append("{\"ref\":").Append(Str(t.Ref)).Append(",\"tileset\":").Append(Str(t.Shared())).Append(",\"places\":[").Append(string.Join(",", new List<string>(t.Places.Keys).ConvertAll(Str).ToArray())).Append("]").Append(",\"name\":").Append(t.Name == "" ? "null" : Str(t.Name)).Append(",\"maybe\":[");
                for (int i = 0; i < t.Maybe.Length; i++) o.Append(i > 0 ? "," : "").Append(Str(t.Maybe[i])); o.Append("],\"sharp\":").Append(t.Q).Append(",\"full\":").Append(t.Full ? "true" : "false").Append(",\"shape\":\"").Append(Shape(t)).Append("\",\"missions\":").Append(t.Missions).Append(",\"w\":").Append(t.W).Append(",\"h\":").Append(t.H).Append(",\"doors\":[");
                // (a door: x, y, direction in degrees and length, in the drawing's cells)
                for (int i = 0; i < t.Doors.Count; i++) { var d = t.Doors[i]; o.Append(i > 0 ? ",[" : "[").Append((2 * d.X + t.W / 2.0).ToString("0.#", inv)).Append(',').Append((2 * d.Y + t.H / 2.0).ToString("0.#", inv)).Append(',').Append(d.Turn.ToString("0.#", inv)).Append(',').Append((2 * d.Long).ToString("0.#", inv)).Append(']'); } o.Append("]}");
            }, all)) return null;
            return "[" + o + "]";
        }
        public static Dictionary<string, byte[]> Pictures(string path, string place)
        {
            var o = new Dictionary<string, byte[]>(); Read(path, delegate(TileSheet t) { if (place == "" ? t.Places.Count == 0 : t.Places.ContainsKey(place)) o[t.Ref] = t.Png(); }, new TileLib()); return o;
        }
        internal static string Str(string s) { var o = new System.Text.StringBuilder("\""); foreach (char c in s ?? "") if (c == '"' || c == '\\') o.Append('\\').Append(c); else if (c < ' ') o.Append(' '); else o.Append(c); return o.Append('"').ToString(); }

        // ---- the file ------------------------------------------------------------------------------------------------
        const int Magic = 0x314C5450, Format = 4;   // "PTL1"; format 1 had no lists and no Maybe, 2 no Lines and no Scales, 3 no Places
        public byte[] Bytes()
        {
            var ms = new MemoryStream(); using (var z = new GZipStream(ms, CompressionMode.Compress, true)) using (var w = new BinaryWriter(z))
            {
                w.Write(Magic); w.Write(Format); w.Write(Tiles.Count);
                foreach (var t in Tiles) { w.Write(t.Ref); w.Write(t.Set); w.Write(t.Name); w.Write(t.Maybe.Length); foreach (var m in t.Maybe) w.Write(m); w.Write(t.Home); w.Write(t.Places.Count); foreach (var q in t.Places) { w.Write(q.Key); w.Write(q.Value); } w.Write(t.W); w.Write(t.H); w.Write(t.Looks); w.Write(t.Missions); w.Write(t.Q); w.Write(t.Skipped); w.Write(t.Full); w.Write(t.V); w.Write(t.C); w.Write(t.Doors.Count); foreach (var d in t.Doors) { w.Write(d.X); w.Write(d.Y); w.Write(d.Turn); w.Write(d.Long); w.Write(d.N); } }
                foreach (var t in Tiles) { w.Write(t.Lines == null ? -1 : t.Lines.Length); if (t.Lines != null) foreach (var a in t.Lines) { w.Write(a.Length); foreach (int i in a) w.Write((short)i); } }
                w.Write(Scales.Count); foreach (double v in Scales) w.Write(v);
                w.Write(Lists.Count); foreach (var l in Lists) { w.Write(l.Set); foreach (var a in new[] { l.Names, l.Refs }) { w.Write(a.Length); foreach (var s in a) w.Write(s); } }
            }
            return ms.ToArray();
        }
        // A file that cannot be read whole is no library (null): the caller keeps it aside and begins a new one.
        public static TileLib From(byte[] b)
        {
            var o = new TileLib(); if (b == null || b.Length == 0) return o;
            if (!Read(new MemoryStream(b), delegate(TileSheet t) { o.Tiles.Add(t); }, o)) return null; o.Homes(); return o;
        }
        // (2026-12-26) A tile learned in a mission whose place was not known, in a folder that itself names the place its other
        // tiles were seen at (TauFornax: Fornax), is from there too.
        void Homes()
        {
            foreach (var t in Tiles) if (t.Places.Count == 0 && t.Set != "") foreach (var o in Tiles)
            {
                string at = null; if (o.Set == t.Set) foreach (var p in o.Places.Keys) if (p.Length >= 4 && t.Set.IndexOf(p, StringComparison.Ordinal) >= 0) at = p;
                if (at != null) { t.Places[at] = Math.Max(1, t.Missions); break; }
            }
        }
        // (2026-12-26, the owner: "100% correlated to the right tileset every time") An Icebind run plays in the rooms of another
        // place, in a folder of its own (KuvaPath); until this date its tiles were kept under that folder, without a place. They
        // go to the folder and place whose rooms they are: by the place where one was written already, else by what the log and
        // the kept maps of the three runs learned from until then say of each (by its size). One the library also knows from that place is one tile
        // with it. Returns how many it moved.
        const string Borrowed = "310x272 184x162 56x48 36x48:Orokin:Lua;70x114 52x42 70x38 56x44:Infestation:Eris;354x364 374x494 58x56 102x54 56x52 54x104:Corpus:Jupiter";
        public int Repair()
        {
            int n = 0;
            foreach (var t in new List<TileSheet>(Tiles))
            {
                if (t.Set != "KuvaPath") continue; string size = t.W + "x" + t.H, set = "", at = "";
                foreach (var g in Borrowed.Split(';')) { var q = g.Split(':'); if (t.Places.Count > 0 ? t.Places.ContainsKey(q[2]) : Array.IndexOf(q[0].Split(' '), size) >= 0) { set = q[1]; at = q[2]; } }
                if (set == "") continue; n++; t.Set = set; t.Name = ""; t.Maybe = new string[0]; if (t.Places.Count == 0) t.Places[at] = Math.Max(1, t.Missions);
                TileSheet k = null; TileFit f = null; foreach (var o in Tiles) { if (o == t || o.Set != set || !o.Places.ContainsKey(at)) continue; var x = TileMatch.Fit(t, o, null); if (x.Score >= Same && (f == null || x.Score > f.Score)) { f = x; k = o; } }
                if (k == null || (Kept(t) && Kept(k))) continue; if (Kept(t) || (t.Q > k.Q && !Kept(k))) Join(t, k, TileMatch.Fit(k, t, null)); else Join(k, t, f);
            }
            return n;
        }
        // (shared with whoever puts a new file in its place meanwhile)
        static bool Read(string path, Action<TileSheet> each, TileLib to) { using (var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) return Read(f, each, to); }
        // (what follows the tiles goes into to: its tiles' lines, when they are kept there, the scales and the lists)
        static bool Read(Stream f, Action<TileSheet> each, TileLib to)
        {
            try
            {
                using (var z = new GZipStream(f, CompressionMode.Decompress)) using (var r = new BinaryReader(z))
                {
                    if (r.ReadInt32() != Magic) return false; int v = r.ReadInt32(), n = r.ReadInt32(); if (v < 1 || v > Format || n < 0 || n > 100000) return false;
                    for (int i = 0; i < n; i++)
                    {
                        var t = new TileSheet { Ref = r.ReadString(), Set = r.ReadString(), Name = r.ReadString() }; if (v > 1) t.Maybe = Words(r); if (v > 3) { t.Home = r.ReadString(); for (int k = r.ReadInt32(); k > 0; k--) { string q = r.ReadString(); t.Places[q] = r.ReadInt32(); } }
                        t.W = r.ReadInt32(); t.H = r.ReadInt32(); t.Looks = r.ReadInt32(); t.Missions = r.ReadInt32(); t.Q = r.ReadInt32(); t.Skipped = r.ReadInt32(); t.Full = r.ReadBoolean(); if (t.W < 1 || t.H < 1 || t.W > 6000 || t.H > 6000) return false;
                        t.V = r.ReadBytes(t.W * t.H); t.C = r.ReadBytes(t.W * t.H); if (t.C.Length != t.W * t.H) return false; int d = r.ReadInt32(); if (d < 0 || d > 1000) return false;
                        for (int k = 0; k < d; k++) t.Doors.Add(new TileDoor { X = r.ReadDouble(), Y = r.ReadDouble(), Turn = r.ReadDouble(), Long = r.ReadDouble(), N = r.ReadInt32() });
                        int been = 0; foreach (var at in t.Places) been += at.Value; t.Missions = Math.Max(t.Missions, been); each(t);   // (files from before those visits counted)
                    }
                    if (v > 2)
                    {
                        for (int i = 0; i < n; i++) { int m = r.ReadInt32(); if (m < -1 || m > 1000) return false; int[][] a = m < 0 ? null : new int[m][]; for (int k = 0; k < m; k++) { int c = r.ReadInt32(); if (c < 0 || c > 4096) return false; a[k] = new int[c]; for (int q = 0; q < c; q++) a[k][q] = r.ReadInt16(); } if (i < to.Tiles.Count) to.Tiles[i].Lines = a; }
                        for (int i = r.ReadInt32(); i > 0; i--) to.Scales.Add(r.ReadDouble());
                    }
                    if (v > 1) for (int i = r.ReadInt32(); i > 0; i--) to.Lists.Add(new TileList { Set = r.ReadString(), Names = Words(r), Refs = Words(r) });
                }
                return true;
            }
            catch (Exception) { return false; }
        }
        static string[] Words(BinaryReader r) { int n = r.ReadInt32(); if (n < 0 || n > 100000) throw new InvalidDataException(); var o = new string[n]; for (int i = 0; i < n; i++) o[i] = r.ReadString(); return o; }
    }
}
