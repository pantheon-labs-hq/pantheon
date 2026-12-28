// (2026-12-27, the owner: "There needs to be a page I can directly edit the map tiles. sometimes it cuts a tile where it looks
// like it ends, or it adds another room because it things it's part of the same tile", "tiles get a special status when
// they're human reviewed for correct borders and doors", "After human review, a tile can continue to be improved by pantheon
// in resolution and definition") What a person said of the map tiles, beside the tile library (PantheonTileLib.cs, compiled
// before this; it asks through ITileFixes):
//  - Corrections. A piece the reader cut wrongly is kept as it was (Was) with the true tiles that lie over it (Parts). When a
//    later mission's map shows that piece again, its rooms are put right before the library learns from them.
//  - Reviewed tiles, with a copy. Missions may sharpen their lines; the edge and the doors change only by a person. What a
//    mission shows otherwise is noted (Odd) for the page to ask about.
//  - The steps, newest StepsMost, so that each can be undone and done again.
//  - What the reader had seen at each border a person judged (Judged): true examples to measure the reader on.
// All in tiles\library\corrections.bin. Beside it, in development builds, the newest missions' maps as they were cut
// (tiles\cuts\*.cut: lines, rooms and borders, no picture of the game), which the page shows and corrects.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Text;

namespace Pantheon
{
    // A map on the page: a mission's as it was cut, or one tile of the library, or two of them side by side.
    public class TileScene
    {
        public string Id = "", Place = "", Set = ""; public TrailWide.Plan P; public Dictionary<int, string> Refs = new Dictionary<int, string>();
        public bool OfMission { get { return !Id.StartsWith("tile:", StringComparison.Ordinal); } }
    }

    public partial class TileFixes : ITileFixes   // (the review queue, suggestions, comparisons and the score: PantheonTileReview.cs)
    {
        public class Part { public TileSheet T; public double X, Y; }                       // T's middle lies at X, Y of the wrong piece (map px)
        public class Fix { public string Set = ""; public TileSheet Was; public List<Part> Parts = new List<Part>(); public int Used; }
        public class Spot { public string Ref = ""; public double X, Y, Turn, Long; public int N; }   // a door of a tile, map px from its middle; Long 0: the edge
        public class Seen { public double Line, Long, X, Y; public int Ground, Open, Said; public bool Hand, Border; public string Scene = ""; }   // Hand: a person drew it, so the reader had put none; Said: see Word; Scene, X, Y: where, map px
        public class Step
        {
            public string What = "", Scene = ""; public byte[] Before = new byte[0], After = new byte[0]; public List<TileSheet> Gone = new List<TileSheet>(), Come = new List<TileSheet>(), GoodGone = new List<TileSheet>(), GoodCome = new List<TileSheet>();
            public List<Fix> Fixes = new List<Fix>(); public List<Spot> BarGone = new List<Spot>(), BarCome = new List<Spot>(), OddGone = new List<Spot>(), OddCome = new List<Spot>(); public List<Seen> Judged = new List<Seen>();
        }
        public List<Fix> All = new List<Fix>(); public List<TileSheet> Good = new List<TileSheet>(); public List<Spot> Bars = new List<Spot>(), Odd = new List<Spot>(); public List<Seen> Judged = new List<Seen>(); public List<Step> Steps = new List<Step>(); public int Done;   // Done: the steps before this one stand
        public const int StepsMost = 20, FixesMost = 2000, OddMost = 200, JudgedMost = 5000, CutsMost = 10; public static bool KeepCuts;
        string file = ""; bool dirty, tiles, good; public int Applied;   // tiles, good: whether a step changed the library's tiles, the reviewed ones

        // ---- as learning asks ----------------------------------------------------------------------------------------
        public static void Use() { TileLib.FixesOf = delegate(string lib) { var x = Load(PathOf(lib)); if (x == null) throw new InvalidDataException("the file of tile corrections could not be read"); return x; }; }
        static string PathOf(string lib) { return Path.Combine(Path.GetDirectoryName(lib), "corrections.bin"); }
        static string CutsOf(string lib) { return Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(lib)), "cuts"); }
        public bool Reviewed(string tile) { return Good.Exists(delegate(TileSheet g) { return g.Ref == tile; }); }
        public IEnumerable<TileSheet> Checked() { return Good; }
        static bool Near(Spot b, string tile, double x, double y) { return b.Ref == tile && Math.Abs(b.X - x) < TileLib.Apart && Math.Abs(b.Y - y) < TileLib.Apart; }
        public bool Barred(string tile, double x, double y) { return Bars.Exists(delegate(Spot b) { return Near(b, tile, x, y); }); }
        public void Differs(TileSheet k, TileDoor d)
        {
            Spot had = d == null ? Odd.Find(delegate(Spot o) { return o.Ref == k.Ref && o.Long == 0; }) : Odd.Find(delegate(Spot o) { return o.Long > 0 && Near(o, k.Ref, d.X, d.Y); });
            if (had != null) had.N++; else { Odd.Add(d == null ? new Spot { Ref = k.Ref, N = 1 } : new Spot { Ref = k.Ref, X = d.X, Y = d.Y, Turn = d.Turn, Long = Math.Max(1, d.Long), N = 1 }); if (Odd.Count > OddMost) Odd.RemoveAt(0); } dirty = true;
        }
        public HashSet<int> Apply(TrailWide.Plan p, string set)
        {
            var skip = new HashSet<int>(); if (All.Count == 0) return skip; byte[] far = null; var been = new HashSet<int> { 0 };
            // (again for the rooms it made: a border can have been corrected twice)
            for (int pass = 0; pass < 4; pass++)
            {
            var rooms = new HashSet<int>(p.Room); rooms.ExceptWith(been); if (rooms.Count == 0) break; var fresh = new List<TrailWide.Door>(); bool any = false;
            foreach (int r in rooms)
            {
                been.Add(r);
                double mx, my; var t = TileLib.Sample(p, r, out mx, out my); if (t == null) continue; Fix by = null; TileFit fit = null;
                for (int i = All.Count - 1; i >= 0; i--) { var x = All[i]; if (x.Set != "" && set != "" && x.Set != set) continue; var f = TileMatch.Fit(t, x.Was, null); if (f.Score >= TileLib.Same && (fit == null || f.Score > fit.Score + 0.01)) { fit = f; by = x; } }
                if (by == null) continue; if (far == null) far = TrailWide.Away(p.Wall, p.W, p.H);
                // Which way round, where the piece looks alike from two sides: the one whose true tiles' lines are on this map.
                double top = 0; TileFit best = null; var ways = new List<TileFit> { fit }; ways.AddRange(fit.Also); foreach (var f in ways) { double s = 1; foreach (var q in by.Parts) s = Math.Min(s, OnMap(p, far, q, f, mx, my)); if (s > top + 0.02) { top = s; best = f; } }
                if (best == null || top < 0.8) { foreach (var q in by.Parts) if (by.Was.W * by.Was.H > 0.4 * q.T.W * q.T.H && by.Parts.Count == 1) skip.Add(r); continue; }   // (the rest of the tile is not on this map: nothing to learn from half of it)
                if (Stamp(p, r, by, best, mx, my, fresh)) { by.Used++; Applied++; dirty = true; any = true; }
            }
            foreach (var d in fresh) { p.Doors.Add(d); p.Maybe.Add(d); } if (!any) break;
            }
            Count(p); return skip;
        }
        // Where a true tile's cell lies on the map, in the map's cells: the piece found at mx, my lies as f says on the kept one.
        static void Lie(TrailWide.Plan p, Part q, TileFit f, double mx, double my, double cx, double cy, out double x, out double y)
        {
            double a = f.Turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), wx = (cx - q.T.W / 2.0) / 2 + q.X - f.X, wy = (cy - q.T.H / 2.0) / 2 + q.Y - f.Y;
            x = (c * wx + s * wy + mx - p.X0) * 2; y = (-s * wx + c * wy + my - p.Y0) * 2;
        }
        static double OnMap(TrailWide.Plan p, byte[] far, Part q, TileFit f, double mx, double my)
        {
            int n = 0, on = 0; double x, y; for (int i = 0; i < q.T.V.Length; i += 3) { if (q.T.C[i] == 0 || q.T.V[i] < 120) continue; n++; Lie(p, q, f, mx, my, i % q.T.W, i / q.T.W, out x, out y); int nx = (int)Math.Round(x), ny = (int)Math.Round(y); if ((uint)nx < (uint)p.W && (uint)ny < (uint)p.H && far[ny * p.W + nx] <= 3) on++; }
            return n == 0 ? 0 : on / (double)n;
        }
        static bool Stamp(TrailWide.Plan p, int room, Fix by, TileFit f, double mx, double my, List<TrailWide.Door> fresh)
        {
            int next = 1; foreach (int v in p.Room) next = Math.Max(next, v + 1); var all = new Dictionary<int, int>(); foreach (int v in p.Room) { int n; all.TryGetValue(v, out n); all[v] = n + 1; }
            var lab = new int[p.Room.Length]; var mine = new List<int>(); bool changed = false;
            foreach (var q in by.Parts)
            {
                int id = next++; var under = new Dictionary<int, int>(); var a = new List<int>(); double x, y;
                // (each cell of the map asked back, so no cell is missed by the turning)
                double x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (int k = 0; k < 4; k++) { Lie(p, q, f, mx, my, (k & 1) * q.T.W, (k >> 1) * q.T.H, out x, out y); x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); y0 = Math.Min(y0, y); y1 = Math.Max(y1, y); }
                double t = f.Turn * Math.PI / 180, c = Math.Cos(t), s = Math.Sin(t);
                for (int py = Math.Max(0, (int)y0); py <= Math.Min(p.H - 1, (int)y1 + 1); py++) for (int px = Math.Max(0, (int)x0); px <= Math.Min(p.W - 1, (int)x1 + 1); px++)
                {
                    int i = py * p.W + px; if (p.Room[i] == 0) continue; double dx = px / 2.0 + p.X0 - mx, dy = py / 2.0 + p.Y0 - my, wx = c * dx - s * dy + f.X, wy = s * dx + c * dy + f.Y; int tx = (int)Math.Round((wx - q.X) * 2 + q.T.W / 2.0), ty = (int)Math.Round((wy - q.Y) * 2 + q.T.H / 2.0);
                    if ((uint)tx >= (uint)q.T.W || (uint)ty >= (uint)q.T.H || q.T.C[ty * q.T.W + tx] == 0) continue; int n; under.TryGetValue(p.Room[i], out n); under[p.Room[i]] = n + 1; a.Add(i);
                }
                foreach (int i in a) if (lab[i] == 0 && (p.Room[i] == room || under[p.Room[i]] >= 0.8 * all[p.Room[i]])) lab[i] = id; mine.Add(id);
                foreach (var u in under) if (u.Key != room && u.Value >= 0.8 * all[u.Key]) changed = true;
            }
            if (mine.Count > 1) changed = true; if (!changed) return false;   // (the piece alone, already as it should be)
            // The rims the tile's drawing does not reach go to the nearest part.
            var whole = new HashSet<int> { room }; for (int i = 0; i < lab.Length; i++) if (lab[i] != 0) whole.Add(p.Room[i]); TrailWide.Spread(lab, p.W, p.H, 60, delegate(int i) { return whole.Contains(p.Room[i]); });
            for (int i = 0; i < lab.Length; i++) if (lab[i] != 0) p.Room[i] = lab[i]; Borders(p, mine, fresh);
            foreach (var d in Both(p)) if (!d.End && mine.Contains(d.A) && mine.Contains(d.B)) Sure(p, d);   // (a person said that a tile ends there)
            return true;
        }
        // The borders after rooms were joined or divided: one inside a tile goes, each other is given its new neighbours, and
        // where two of the new tiles meet with no border yet there is one now.
        static void Borders(TrailWide.Plan p, List<int> mine, List<TrailWide.Door> fresh)
        {
            var live = new HashSet<int>(p.Room); var lists = new[] { p.Doors, p.Maybe };
            foreach (var d in Both(p))
            {
                if (live.Contains(d.A) && live.Contains(d.B)) continue; int a = Beside(p, d, 1), b = Beside(p, d, -1); bool way = d.A == 0 || d.B == 0;   // (a door with no tile behind it)
                if (a != 0 && b != 0 && a != b) { d.A = a; d.B = b; continue; } if (!live.Contains(d.A)) d.A = a != 0 && a != d.B ? a : b; if (!live.Contains(d.B)) d.B = a != 0 && a != d.A ? a : b;
                if (d.A == d.B || (!way && (d.A == 0 || d.B == 0))) foreach (var l in lists) l.Remove(d);
            }
            if (mine.Count < 2) return; var on = new HashSet<int>(mine); var g = new int[p.Room.Length]; for (int i = 0; i < g.Length; i++) g[i] = on.Contains(p.Room[i]) ? p.Room[i] : 0; TrailWide.Spread(g, p.W, p.H, 5, delegate(int i) { return p.Room[i] == 0; });
            foreach (var m in TrailWide.Meet(g, p.W, p.H))
            {
                int a = (int)(m.Key >> 32), b = (int)m.Key; if (Both(p).Exists(delegate(TrailWide.Door d) { return (d.A == a && d.B == b) || (d.A == b && d.B == a); })) continue; List<int> c = null; foreach (var q in TrailWide.Parts(m.Value, p.W)) if (c == null || q.Count > c.Count) c = q;
                var o = TrailWide.DoorOf(p, c, a, b); o.End = o.Hand = true; o.Line = 1; o.Ground = 2; fresh.Add(o);
            }
        }
        static void Sure(TrailWide.Plan p, TrailWide.Door d) { d.End = d.Hand = true; if (!p.Doors.Contains(d)) p.Doors.Add(d); }
        static List<TrailWide.Door> Both(TrailWide.Plan p) { var o = new List<TrailWide.Door>(p.Doors); foreach (var d in p.Maybe) if (!o.Contains(d)) o.Add(d); return o; }
        static int Beside(TrailWide.Plan p, TrailWide.Door d, int side) { double t = d.Turn * Math.PI / 180, x = (d.X - p.X0) * 2, y = (d.Y - p.Y0) * 2; for (int n = 2; n <= 14; n++) { int nx = (int)Math.Round(x - Math.Sin(t) * n * side), ny = (int)Math.Round(y + Math.Cos(t) * n * side); if ((uint)nx < (uint)p.W && (uint)ny < (uint)p.H && p.Room[ny * p.W + nx] != 0) return p.Room[ny * p.W + nx]; } return 0; }
        static void Count(TrailWide.Plan p) { var ids = new HashSet<int>(p.Room); ids.Remove(0); p.Rooms = ids.Count; }
        public void Learned(TrailWide.Plan p, Dictionary<int, string> tiles, string place, string set, long at)
        {
            if (!KeepCuts || file == "") return; string dir = Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(file)), "cuts"); KeepCut(dir, new TileScene { Id = at.ToString(CultureInfo.InvariantCulture), Place = place, Set = set ?? "", P = p, Refs = tiles });
        }
        // The pieces that were wrong, for the shared sets: those with a shape of their own that no true tile has.
        public string Retired(int scale)
        {
            var o = new StringBuilder(); foreach (var x in All)
            {
                if (x.Parts.Count == 0) continue; string at = x.Parts[0].T.Shared(); if (at == "") continue; bool true1 = false; foreach (var q in All) foreach (var u in q.Parts) if (!true1 && TileMatch.Fit(x.Was, u.T, null).Score >= TileLib.Same) true1 = true; foreach (var g in Good) if (!true1 && TileMatch.Fit(x.Was, g, null).Score >= TileLib.Same) true1 = true;
                if (true1) continue; if (x.Was.Lines == null) x.Was.Lines = TileShape.Of(x.Was); var l = x.Was.Lines; if (l.Length == 0 || TileShape.Across(l[0]) < TileMatch.Least) continue;
                o.Append(o.Length > 0 ? "," : "").Append("{\"set\":").Append(TileLib.Str(at)).Append(",\"scale\":").Append(scale).Append(",\"outline\":").Append(TileLib.Ints(l[0])).Append(",\"walls\":["); for (int i = 1; i < l.Length; i++) o.Append(i > 1 ? "," : "").Append(TileLib.Ints(l[i])); o.Append("]}");
            }
            return o.Length == 0 ? "" : "[" + o + "]";
        }

        // ---- the page's changes --------------------------------------------------------------------------------------
        // What a change answers: Problem says in words why nothing was changed.
        public class Answer { public string Problem = "", Note = ""; public string Scene = ""; }
        static Answer No(string why) { return new Answer { Problem = why }; }
        // One change: opened, made, written. what: join (a, b), keep (a, b: the border the reader was not sure of is one), pass (a: the joined place is one tile indeed), split (a, points), move (a, b, points), door (tile, points of its
        // two ends, on), review (tile, on), odd (a: which, on: take it over), undo, redo. scene: the map it is made on. points: the
        // drawing's cells, x and y in turn.
        public static Answer Change(string lib, string what, string scene, int a, int b, double[] points, string tile, bool on)
        {
            bool got = false; try
            {
                System.Threading.Monitor.TryEnter(TrailWide.LibGate, 3000, ref got); if (!got) return No("Pantheon is learning from a mission right now. Try again in a minute.");
                var l = File.Exists(lib) ? TileLib.From(File.ReadAllBytes(lib)) : new TileLib(); if (l == null) return No("The tile library could not be read."); var x = Load(PathOf(lib)); if (x == null) return No("The file of your corrections could not be read, so nothing was changed."); l.Fixes = x; int had = l.Tiles.Count; l.Restore(); x.tiles = l.Tiles.Count != had;   // (a reviewed tile the library had lost)
                var o = x.Make(l, CutsOf(lib), what, scene, a, b, points, tile, on); if (o.Problem != "") return o;
                // (the corrections first: with them the library can be put right again, the other way round it can't)
                x.dirty = true; x.Save(); Directory.CreateDirectory(Path.GetDirectoryName(lib)); string to = Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(lib)), "share-ready.json"); if (x.good || x.tiles) try { l.WriteReady(to); } catch (IOException) { }   // (written again with the next mission)
                if (x.tiles) Put(lib, l.Bytes()); TrailWide.Edits++; return o;
            }
            finally { if (got) System.Threading.Monitor.Exit(TrailWide.LibGate); }
        }
        static void Put(string path, byte[] b) { File.WriteAllBytes(path + ".new", b); if (File.Exists(path)) File.Replace(path + ".new", path, null); else File.Move(path + ".new", path); }
        Answer Make(TileLib l, string cuts, string what, string scene, int a, int b, double[] pts, string tile, bool on)
        {
            if (what == "undo" || what == "redo") return Again(l, cuts, what == "redo"); scene = scene ?? ""; var st = new Step { Scene = scene }; var ans = new Answer { Scene = scene };
            if (what == "review" || what == "door" || what == "odd")
            {
                Spot odd = null; if (what == "odd") { if (a < 0 || a >= Odd.Count) return No("That was answered already."); odd = Odd[a]; tile = odd.Ref; st.OddGone.Add(odd); }
                var k = l.Tiles.Find(delegate(TileSheet t) { return t.Ref == tile; }); if (k == null) return No("This tile is not in the library any more."); var was = k.Copy(); var good = Good.Find(delegate(TileSheet g) { return g.Ref == tile; });
                if (what == "review") { if (on == (good != null)) return No(on ? "This tile is reviewed already." : "This tile is not marked as reviewed."); st.What = on ? "Marked as reviewed" : "Review taken back"; foreach (var o in Odd) if (o.Ref == tile) st.OddGone.Add(o); if (on) { st.GoodCome.Add(k.Copy()); st.Judged = Agreed(cuts, tile); } else st.GoodGone.Add(good); return Add(st, l, cuts, ans); }
                if (what == "odd")
                {
                    st.What = on ? "New door taken over" : "Reviewed version kept"; if (!on) { if (odd.Long > 0) st.BarCome.Add(new Spot { Ref = tile, X = odd.X, Y = odd.Y, Turn = odd.Turn, Long = odd.Long }); return Add(st, l, cuts, ans); }
                    if (odd.Long == 0) { st.What = "Review taken back"; st.GoodGone.Add(good); return Add(st, l, cuts, ans); }   // (the next mission may draw its edge again)
                    k.Doors.Add(new TileDoor { X = odd.X, Y = odd.Y, Turn = odd.Turn, Long = odd.Long, N = odd.N });
                }
                else
                {
                    if (pts == null || pts.Length < 2) return No("Say where the door is."); double x = (pts[0] - k.W / 2.0) / 2, y = (pts[1] - k.H / 2.0) / 2; if (pts.Length >= 4) { x = ((pts[0] + pts[2]) / 2 - k.W / 2.0) / 2; y = ((pts[1] + pts[3]) / 2 - k.H / 2.0) / 2; }
                    TileDoor d = null; foreach (var q in k.Doors) if (Math.Abs(q.X - x) < TileLib.Apart && Math.Abs(q.Y - y) < TileLib.Apart && (d == null || Math.Abs(q.X - x) + Math.Abs(q.Y - y) < Math.Abs(d.X - x) + Math.Abs(d.Y - y))) d = q;
                    if (on)
                    {
                        if (d != null) return No("There is a door here already."); if (Off(k, x, y) > 6) return No("Draw the door at the tile's edge."); if (pts.Length < 4) return No("Draw the door from one side of the opening to the other."); double dx = pts[2] - pts[0], dy = pts[3] - pts[1], len = Math.Sqrt(dx * dx + dy * dy) / 2; if (len < 2 || len > 200) return No("Draw the door from one side of the opening to the other.");
                        st.What = "Door added"; k.Doors.Add(new TileDoor { X = x, Y = y, Turn = Math.Atan2(dy, dx) * 180 / Math.PI, Long = len, N = 1 }); foreach (var q in Bars) if (Near(q, tile, x, y)) st.BarGone.Add(q);
                    }
                    else { if (d == null) return No("There is no door here."); st.What = "Door removed"; k.Doors.Remove(d); st.BarCome.Add(new Spot { Ref = tile, X = d.X, Y = d.Y, Turn = d.Turn, Long = d.Long }); }
                }
                st.Gone.Add(was); st.Come.Add(k.Copy()); if (good != null) { st.GoodGone.Add(good); st.GoodCome.Add(k.Copy()); } return Add(st, l, cuts, ans);
            }
            var s = Open(l, cuts, scene); if (s == null) return No("This map is no longer kept.");
            if (what == "pass")
            {
                if (a < 0 || a >= s.P.Joined.Count || s.P.Joined[a].Hand) return No("That was answered already."); st.Before = Labels(s); st.Judged.Add(Word(s.Id, s.P.Joined[a], 0, false)); s.P.Joined[a].Hand = true; st.After = Labels(s); st.What = "One tile confirmed"; return Add(st, l, cuts, ans);
            }
            return Edit(st, l, cuts, s, what, a, b, pts, ans);
        }
        class Piece { public int Room; public TileSheet T; public double X, Y; }
        Answer Edit(Step st, TileLib l, string cuts, TileScene s, string what, int a, int b, double[] pts, Answer ans)
        {
            var p = s.P; var rooms = new HashSet<int>(p.Room); if (a <= 0 || !rooms.Contains(a) || (what != "split" && (b <= 0 || a == b || !rooms.Contains(b)))) return No("Choose the tiles on the map first."); st.Before = Labels(s);
            var from = new List<Piece>(); foreach (int r in what == "split" ? new[] { a } : new[] { a, b }) { var q = new Piece { Room = r }; q.T = TileLib.Sample(p, r, out q.X, out q.Y); if (q.T == null) return No("This piece is too small to be a tile."); q.T.Set = s.Set; from.Add(q); }
            bool keep = what == "keep"; foreach (var d in Both(p)) if ((d.A == a && d.B == b) || (d.A == b && d.B == a)) { if (d.End && keep) return No("This is a border already."); st.Judged.Add(Word(s.Id, d, !s.OfMission || d.Hand ? -1 : d.End ? 2 : 1, keep)); }
            var gate = what == "split" ? null : Both(p).Find(delegate(TrailWide.Door d) { return (d.A == a && d.B == b) || (d.A == b && d.B == a); });
            if (keep && gate == null) return No("These two tiles have no border.");
            if (what != "split" && !keep) for (int i = 0; i < p.Room.Length; i++) if (p.Room[i] == b) p.Room[i] = a; var ids = new List<int> { a };
            if (keep) { ids.Add(b); st.What = "Border confirmed"; } else if (what != "join") { int two = Divide(p, a, pts); if (two == 0) return No("The line doesn't divide the tile. Draw it from one outer wall to the other."); ids.Add(two); st.What = what == "split" ? "Tile split in two" : "Border moved"; } else st.What = "Two pieces joined";
            // (the old borders of what was joined are inside it now)
            if (keep) { foreach (var d in Both(p)) if (!d.End && ((d.A == a && d.B == b) || (d.A == b && d.B == a))) Sure(p, d); }
            else {
            foreach (var d in Both(p)) if ((d.A == a && d.B == b) || (d.A == b && d.B == a)) { p.Doors.Remove(d); p.Maybe.Remove(d); }
            foreach (var d in Both(p)) { if (d.A == b && what != "split") d.A = -1; if (d.B == b && what != "split") d.B = -1; if (ids.Count > 1) { if (d.A == a) d.A = -1; if (d.B == a) d.B = -1; }   /* (-1: to be found again; 0 is no tile) */ }
            var fresh = new List<TrailWide.Door>(); Borders(p, ids, fresh); foreach (var d in fresh) { p.Doors.Add(d); p.Maybe.Add(d); st.Judged.Add(Word(s.Id, d, !s.OfMission || what == "move" ? -1 : 0, true)); }
            }
            Count(p); var unsure = new List<int>(); var closed = TrailWide.WholeRooms(p, unsure); closed.AddRange(unsure);
            var to = new List<Piece>(); foreach (int r in ids) { var q = new Piece { Room = r }; q.T = TileLib.Sample(p, r, out q.X, out q.Y); if (q.T == null) return No("One side would be too small to be a tile."); q.T.Set = s.Set; foreach (var d in p.Doors) if (d.A == r || d.B == r) q.T.Doors.Add(new TileDoor { X = d.X - q.X, Y = d.Y - q.Y, Turn = d.Turn, Long = d.Long, N = 1 }); to.Add(q); }
            if (s.OfMission) foreach (int r in ids) if (!closed.Contains(r)) { if (!keep) { foreach (int k in ids) s.Refs.Remove(k); s.Refs.Remove(b); } st.After = Labels(s); ans.Note = "Changed on this map only. The mission did not show the whole tile, so the library waits for one that does."; st.Judged.ForEach(delegate(Seen j) { j.Ground = Math.Max(0, j.Ground); }); return Add(st, l, cuts, ans); }
            // The library: the wrong pieces go, the true tiles come, with what was known of the pieces.
            var old = new List<TileSheet>(); if (!keep) foreach (var q in from) { string r; TileFit f; TileSheet k = s.Refs.TryGetValue(q.Room, out r) ? l.Tiles.Find(delegate(TileSheet t) { return t.Ref == r; }) : null; if (k == null) { l.Place = s.Place; k = l.Find(q.T, false, out f); } if (k == null || old.Contains(k)) continue; old.Add(k); st.Gone.Add(k.Copy()); }
            int missions = 1; var places = new SortedDictionary<string, int>(StringComparer.Ordinal); foreach (var k in old) { missions = Math.Max(missions, k.Missions); foreach (var q in k.Places) { int n; places.TryGetValue(q.Key, out n); places[q.Key] = Math.Max(n, q.Value); } } if (places.Count == 0 && s.Place != "") places[s.Place] = 1;
            foreach (var k in old) foreach (var q in from)
            {
                var f = TileMatch.Fit(q.T, k, null); if (f.Score < TileLib.Same || !TileLib.Turned(k, q.T, f, out f)) continue; double t = -f.Turn * Math.PI / 180, c = Math.Cos(t), sn = Math.Sin(t);
                foreach (var d in k.Doors)
                {
                    double x = c * (d.X - f.X) - sn * (d.Y - f.Y) + q.X, y = sn * (d.X - f.X) + c * (d.Y - f.Y) + q.Y; if (gate != null && Math.Abs(gate.X - x) < TileLib.Apart && Math.Abs(gate.Y - y) < TileLib.Apart) continue; Piece at = null; double least = 12; foreach (var u in to) { double e = Off(u.T, x - u.X, y - u.Y); if (e < least) { least = e; at = u; } }
                    if (at == null || at.T.Doors.Exists(delegate(TileDoor e) { return Math.Abs(e.X + at.X - x) < TileLib.Apart && Math.Abs(e.Y + at.Y - y) < TileLib.Apart; })) continue; at.T.Doors.Add(new TileDoor { X = x - at.X, Y = y - at.Y, Turn = d.Turn - f.Turn, Long = d.Long, N = d.N });
                }
                break;
            }
            foreach (var k in old) { l.Tiles.Remove(k); var g = Good.Find(delegate(TileSheet t) { return t.Ref == k.Ref; }); if (g != null) st.GoodGone.Add(g); foreach (var o in Odd) if (o.Ref == k.Ref) st.OddGone.Add(o); foreach (var o in Bars) if (o.Ref == k.Ref) st.BarGone.Add(o); } s.Refs.Remove(a); s.Refs.Remove(b); int next = 0;
            foreach (var q in to)
            {
                TileFit f; l.Place = s.Place; var k = l.Find(q.T, false, out f); if (k != null) { s.Refs[q.Room] = k.Ref; if (Reviewed(k.Ref) || !TileLib.Turned(k, q.T, f, out f)) continue; st.Gone.Add(k.Copy()); l.AddDoors(k, q.T, f, false); st.Come.Add(k.Copy()); continue; }   // (the library knew the true tile already)
                q.T.Missions = missions; q.T.Places = new SortedDictionary<string, int>(places, StringComparer.Ordinal); TileLib.Grade(q.T); q.T.Ref = TileLib.NewRef(); l.Tiles.Add(q.T); st.Come.Add(q.T.Copy()); s.Refs[q.Room] = q.T.Ref; next++;
            }
            foreach (var q in from)
            {
                var x = new Fix { Set = s.Set, Was = q.T.Copy() }; foreach (var u in to) { bool over = false; for (int i = 0; i < u.T.C.Length && !over; i += 5) if (u.T.C[i] != 0 && u.T.V[i] < 60 && Off(q.T, (i % u.T.W - u.T.W / 2.0) / 2 + u.X - q.X, (i / u.T.W - u.T.H / 2.0) / 2 + u.Y - q.Y) == 0) over = true; if (over) x.Parts.Add(new Part { T = u.T.Copy(), X = u.X - q.X, Y = u.Y - q.Y }); }
                foreach (var u in x.Parts) if (u.T.Places.Count == 0) foreach (var e in places) u.T.Places[e.Key] = e.Value; if (x.Parts.Count > 0) st.Fixes.Add(x);
            }
            st.After = Labels(s); if (!s.OfMission) ans.Scene = to.Count > 0 && s.Refs.ContainsKey(to[0].Room) ? "tile:" + s.Refs[to[0].Room] : ""; return Add(st, l, cuts, ans);
        }
        // How far a place (map px from a tile's middle) is from the tile's ground, map px; 0 on it, at most 13.
        static double Off(TileSheet t, double x, double y) { int cx = (int)Math.Round(2 * x + t.W / 2.0), cy = (int)Math.Round(2 * y + t.H / 2.0), best = 26 * 26; for (int dy = -26; dy <= 26; dy++) for (int dx = -26; dx <= 26; dx++) { int nx = cx + dx, ny = cy + dy, d = dx * dx + dy * dy; if (d < best && (uint)nx < (uint)t.W && (uint)ny < (uint)t.H && t.C[ny * t.W + nx] != 0) best = d; } return Math.Sqrt(best) / 2; }
        // The room divided along a line (cells), whose ends are led on to the room's edge. Returns the other side's new number.
        static int Divide(TrailWide.Plan p, int room, double[] pts)
        {
            if (pts == null || pts.Length < 4 || pts.Length > 400 || pts.Length % 2 != 0) return 0; int w = p.W, h = p.H, all = w * h; foreach (double v in pts) if (double.IsNaN(v) || Math.Abs(v) > 20000) return 0;
            // The room with its own lines, so that a wall inside it does not count as a border.
            var g = new int[all]; for (int i = 0; i < all; i++) g[i] = p.Room[i] == room ? 1 : 0; TrailWide.Spread(g, w, h, 5, delegate(int i) { return p.Room[i] == 0 && p.Wall[i] != 0; }); var on = new bool[all]; for (int i = 0; i < all; i++) on[i] = g[i] != 0;
            var line = new List<double[]>(); for (int i = 0; i < pts.Length; i += 2) line.Add(new[] { pts[i], pts[i + 1] }); int n = line.Count; line.Insert(0, Lead(on, w, h, line[1], line[0])); line.Add(Lead(on, w, h, line[n - 1], line[n]));
            for (int k = 1; k < line.Count; k++) { double dx = line[k][0] - line[k - 1][0], dy = line[k][1] - line[k - 1][1]; int m = (int)(2 * Math.Max(Math.Abs(dx), Math.Abs(dy))) + 1; for (int q = 0; q <= m; q++) { int cx = (int)Math.Round(line[k - 1][0] + dx * q / m), cy = (int)Math.Round(line[k - 1][1] + dy * q / m); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) if ((uint)(cx + x) < (uint)w && (uint)(cy + y) < (uint)h) on[(cy + y) * w + cx + x] = false; } }
            var lab = new int[all]; int parts = TrailWide.Label(on, lab, w, h); var size = new int[parts + 1]; for (int i = 0; i < all; i++) if (lab[i] != 0 && p.Room[i] == room) size[lab[i]]++; int one = 0, two = 0; for (int i = 1; i <= parts; i++) if (size[i] > size[one] || one == 0) { two = one; one = i; } else if (two == 0 || size[i] > size[two]) two = i;
            if (two == 0 || size[two] < TrailWide.TileLeast) return 0; for (int i = 0; i < all; i++) lab[i] = lab[i] == one ? 1 : lab[i] == two ? 2 : 0; TrailWide.Spread(lab, w, h, 4000, delegate(int i) { return g[i] != 0; });
            int next = 1; foreach (int v in p.Room) next = Math.Max(next, v + 1); for (int i = 0; i < all; i++) if (p.Room[i] == room && lab[i] == 2) p.Room[i] = next; return next;
        }
        static double[] Lead(bool[] on, int w, int h, double[] a, double[] b)
        {
            double dx = b[0] - a[0], dy = b[1] - a[1], d = Math.Sqrt(dx * dx + dy * dy); if (d < 0.5) return b; dx /= d; dy /= d; double x = b[0], y = b[1]; for (int i = 0; i < 40; i++) { int nx = (int)Math.Round(x), ny = (int)Math.Round(y); if ((uint)nx >= (uint)w || (uint)ny >= (uint)h || !on[ny * w + nx]) break; x += dx; y += dy; } return new[] { x, y };
        }
        Answer Add(Step st, TileLib l, string cuts, Answer ans)
        {
            if (Done < Steps.Count) Steps.RemoveRange(Done, Steps.Count - Done); Steps.Add(st); if (Steps.Count > StepsMost) Steps.RemoveAt(0); Done = Steps.Count; Run(st, l, cuts, true); return ans;
        }
        Answer Again(TileLib l, string cuts, bool redo)
        {
            if (redo ? Done >= Steps.Count : Done == 0) return No(redo ? "There is nothing to do again." : "There is nothing to undo."); var st = Steps[redo ? Done : Done - 1]; Done += redo ? 1 : -1; Run(st, l, cuts, redo); string at = st.Scene; if (at.StartsWith("tile:", StringComparison.Ordinal)) { var on = redo ? st.Come : st.Gone; if (on.Count > 0) at = "tile:" + on[0].Ref; } return new Answer { Scene = at, Note = (redo ? "Done again: " : "Undone: ") + st.What + "." };
        }
        // A step's sides exchanged: what it took goes and what it brought comes, or the other way round.
        void Run(Step st, TileLib l, string cuts, bool on)
        {
            tiles |= st.Gone.Count + st.Come.Count > 0; good |= st.GoodGone.Count + st.GoodCome.Count + st.Fixes.Count > 0; Swap(l.Tiles, on ? st.Gone : st.Come, on ? st.Come : st.Gone); Swap(Good, on ? st.GoodGone : st.GoodCome, on ? st.GoodCome : st.GoodGone);
            foreach (var x in st.Fixes) if (on) All.Add(x); else All.Remove(x); if (All.Count > FixesMost) All.RemoveAt(0); Swap(Bars, on ? st.BarGone : st.BarCome, on ? st.BarCome : st.BarGone); Swap(Odd, on ? st.OddGone : st.OddCome, on ? st.OddCome : st.OddGone);
            foreach (var j in st.Judged) if (on) Judged.Add(j); else Judged.Remove(j); if (Judged.Count > JudgedMost) Judged.RemoveAt(0);
            var lab = on ? st.After : st.Before; string at = CutFile(cuts, st.Scene); if (lab.Length > 0 && at != null && File.Exists(at)) { var s = ReadCut(at); if (s != null) { SetLabels(s, lab); Put(at, CutBytes(s)); } }
        }
        // (a tile that stays changes its doors alone: what missions made sharper since is not undone)
        static void Swap(List<TileSheet> all, List<TileSheet> gone, List<TileSheet> come) { foreach (var g in gone) if (!come.Exists(delegate(TileSheet t) { return t.Ref == g.Ref; })) all.RemoveAll(delegate(TileSheet t) { return t.Ref == g.Ref; }); foreach (var c in come) { var had = all.Find(delegate(TileSheet t) { return t.Ref == c.Ref; }); if (had != null && had.W == c.W && had.H == c.H) { had.Doors = c.Copy().Doors; continue; } all.RemoveAll(delegate(TileSheet t) { return t.Ref == c.Ref; }); all.Add(c.Copy()); } }
        static void Swap(List<Spot> all, List<Spot> gone, List<Spot> come) { foreach (var g in gone) all.RemoveAll(delegate(Spot t) { return t.Ref == g.Ref && t.X == g.X && t.Y == g.Y && (t.Long == 0) == (g.Long == 0); }); all.AddRange(come); }

        // ---- the same guess elsewhere --------------------------------------------------------------------------------
        // The kept maps' other places that look like this one: borders the reader put (of: a border's number) or, for a line
        // drawn by hand, places where it took two rooms for one (of: -1 - the joined place's number). Lines within Round cells are compared, both
        // ways round. Tiles a person reviewed are left out. "scene:number" each, the most alike first.
        const int Round = 34; public static double AlikeLeast = 0.85;
        public List<string> Alike(TileLib l, string cuts, string scene, int of)
        {
            var o = new List<KeyValuePair<double, string>>(); var s = Open(l, cuts, scene); bool joined = of < 0; if (joined) of = -1 - of; if (s == null) return new List<string>(); var here = joined ? s.P.Joined : Both(s.P); if (of >= here.Count) return new List<string>(); var me = Patch(s.P, here[of]); if (me.Count < 40) return new List<string>();
            foreach (string id in Cuts(cuts))
            {
                var t = id == scene ? s : ReadCut(CutFile(cuts, id)); if (t == null) continue; var all = joined ? t.P.Joined : Both(t.P); byte[] far = null;
                for (int i = 0; i < all.Count; i++)
                {
                    var d = all[i]; if ((id == scene && i == of) || d.Hand || (!joined && !d.End) || Math.Abs(d.Long - here[of].Long) > 3) continue; string r; if ((t.Refs.TryGetValue(d.A, out r) && Reviewed(r)) || (t.Refs.TryGetValue(d.B, out r) && Reviewed(r))) continue;
                    if (far == null) far = TrailWide.Away(t.P.Wall, t.P.W, t.P.H); double z = Math.Min(Like(me, t.P, far, d), Like(Patch(t.P, d), s.P, far == null || t == s ? far : TrailWide.Away(s.P.Wall, s.P.W, s.P.H), here[of])); if (z >= AlikeLeast) o.Add(new KeyValuePair<double, string>(z, id + ":" + i.ToString(CultureInfo.InvariantCulture)));
                }
            }
            o.Sort(delegate(KeyValuePair<double, string> x, KeyValuePair<double, string> y) { return y.Key.CompareTo(x.Key); }); if (o.Count > 24) o.RemoveRange(24, o.Count - 24); return o.ConvertAll(delegate(KeyValuePair<double, string> x) { return x.Value; });
        }
        // The lines round a border, along (x) and across it (y).
        static List<double[]> Patch(TrailWide.Plan p, TrailWide.Door d)
        {
            var o = new List<double[]>(); double t = -d.Turn * Math.PI / 180, c = Math.Cos(t), s = Math.Sin(t), mx = (d.X - p.X0) * 2, my = (d.Y - p.Y0) * 2; for (int y = -Round; y <= Round; y++) for (int x = -Round; x <= Round; x++) { int nx = (int)mx + x, ny = (int)my + y; if (x * x + y * y <= Round * Round && (uint)nx < (uint)p.W && (uint)ny < (uint)p.H && p.Wall[ny * p.W + nx] != 0) o.Add(new[] { c * x - s * y, s * x + c * y }); } return o;
        }
        static double Like(List<double[]> a, TrailWide.Plan p, byte[] far, TrailWide.Door d)
        {
            double best = 0, mx = (d.X - p.X0) * 2, my = (d.Y - p.Y0) * 2; if (a.Count == 0) return 0;
            for (int k = 0; k < 2; k++) for (int dy = -4; dy <= 4; dy += 2) for (int dx = -4; dx <= 4; dx += 2) { double t = (d.Turn + 180 * k) * Math.PI / 180, c = Math.Cos(t), s = Math.Sin(t); int on = 0; foreach (var q in a) { int nx = (int)Math.Round(c * q[0] - s * q[1] + mx + dx), ny = (int)Math.Round(s * q[0] + c * q[1] + my + dy); if ((uint)nx < (uint)p.W && (uint)ny < (uint)p.H && far[ny * p.W + nx] <= 2) on++; } best = Math.Max(best, on / (double)a.Count); } return best;
        }

        // ---- the maps ------------------------------------------------------------------------------------------------
        static string CutFile(string dir, string id) { return id != null && System.Text.RegularExpressions.Regex.IsMatch(id, "^[0-9]{1,20}$") ? Path.Combine(dir, id + ".cut") : null; }
        static List<string> Cuts(string dir) { var o = new List<string>(); if (Directory.Exists(dir)) foreach (string f in Directory.GetFiles(dir, "*.cut")) { string id = Path.GetFileNameWithoutExtension(f); if (CutFile(dir, id) != null) o.Add(id); } o.Sort(delegate(string a, string b) { return a.Length != b.Length ? b.Length.CompareTo(a.Length) : string.CompareOrdinal(b, a); }); return o; }
        static void KeepCut(string dir, TileScene s) { Directory.CreateDirectory(dir); Put(CutFile(dir, s.Id), CutBytes(s)); var all = Cuts(dir); for (int i = CutsMost; i < all.Count; i++) File.Delete(CutFile(dir, all[i])); }
        // A mission's map made once more from what a development build kept of it (tiles\dev-looks), for the page alone: the library learns nothing.
        public static bool Recut(string looks, string lib, Func<bool> stop)
        {
            TileLib l; lock (TrailWide.LibGate) l = File.Exists(lib) ? TileLib.From(File.ReadAllBytes(lib)) : new TileLib(); var w = TrailWide.FromKept(looks); if (w == null || l == null) return false; string set = w.Set, place = w.Place; int n = 0; var x = Load(PathOf(lib)); if (x == null) return false;
            w.OnCut = delegate(TrailWide.Plan p, long at) { x.Apply(p, set); var on = new Dictionary<int, string>(); var unsure = new List<int>(); var all = TrailWide.WholeRooms(p, unsure); all.AddRange(unsure); l.Place = place; foreach (int r in all) { double mx, my; var t = TileLib.Sample(p, r, out mx, out my); if (t == null) continue; t.Set = set; TileFit f; var k = l.Find(t, false, out f); if (k != null) on[r] = k.Ref; } KeepCut(CutsOf(lib), new TileScene { Id = at.ToString(CultureInfo.InvariantCulture), Place = place, Set = set, P = p, Refs = on }); n++; };
            return w.Build(stop) && n > 0;
        }
        public static TileScene Open(TileLib l, string cuts, string id)
        {
            if (id == null) return null; if (!id.StartsWith("tile:", StringComparison.Ordinal)) { string f = CutFile(cuts, id); return f != null && File.Exists(f) ? ReadCut(f) : null; }
            var q = id.Split(':'); int da = 0, db = 0; if (q.Length != 2 && (q.Length != 5 || !int.TryParse(q[2], out da) || !int.TryParse(q[4], out db))) return null; var a = l.Tiles.Find(delegate(TileSheet t) { return t.Ref == q[1]; }); if (a == null) return null; var s = new TileScene { Id = id, Set = a.Set }; int most = 0; foreach (var at in a.Places) if (at.Value > most) { most = at.Value; s.Place = at.Key; }
            if (q.Length == 2) { s.P = PlanOf(a, null, 0, 0, 0); s.Refs[1] = a.Ref; return s; }
            // Two tiles, the second turned so that its door meets the first one's from the other side.
            var b = l.Tiles.Find(delegate(TileSheet t) { return t.Ref == q[3]; }); if (b == null || a == b || da < 0 || db < 0 || da >= a.Doors.Count || db >= b.Doors.Count) return null; var d = a.Doors[da]; var e = b.Doors[db]; double best = double.MaxValue, turn = 0, bx = 0, by = 0;
            for (int k = 0; k < 2; k++) { double u = d.Turn - e.Turn + 180 * k, r = u * Math.PI / 180, c = Math.Cos(r), sn = Math.Sin(r), x = d.X - (c * e.X - sn * e.Y), y = d.Y - (sn * e.X + c * e.Y); int over = 0; for (int i = 0; i < b.C.Length; i += 7) { if (b.C[i] == 0) continue; double px = i % b.W - b.W / 2.0, py = i / b.W - b.H / 2.0; int nx = (int)(c * px - sn * py + 2 * x + a.W / 2.0), ny = (int)(sn * px + c * py + 2 * y + a.H / 2.0); if ((uint)nx < (uint)a.W && (uint)ny < (uint)a.H && a.C[ny * a.W + nx] != 0) over++; } if (over < best) { best = over; turn = u; bx = x; by = y; } }
            s.P = PlanOf(a, b, turn, bx, by); s.Refs[1] = a.Ref; s.Refs[2] = b.Ref; return s;
        }
        static TrailWide.Plan PlanOf(TileSheet a, TileSheet b, double turn, double bx, double by)
        {
            double r = turn * Math.PI / 180, c = Math.Cos(r), s = Math.Sin(r), half = b == null ? 0 : Math.Sqrt((double)b.W * b.W + (double)b.H * b.H) / 2; const int Pad = 10; double x0 = -a.W / 2.0, y0 = -a.H / 2.0, x1 = a.W / 2.0, y1 = a.H / 2.0; if (b != null) { x0 = Math.Min(x0, 2 * bx - half); x1 = Math.Max(x1, 2 * bx + half); y0 = Math.Min(y0, 2 * by - half); y1 = Math.Max(y1, 2 * by + half); }
            int ox = (int)Math.Ceiling(-x0) + Pad, oy = (int)Math.Ceiling(-y0) + Pad, w = ox + (int)Math.Ceiling(x1) + Pad, h = oy + (int)Math.Ceiling(y1) + Pad; var p = new TrailWide.Plan { W = w, H = h, X0 = -ox / 2.0, Y0 = -oy / 2.0, Wall = new byte[w * h], Room = new int[w * h], Rooms = b == null ? 1 : 2 }; p.S = new TrailWide.Sharp { W = w, H = h, X0 = p.X0, Y0 = p.Y0, V = new byte[w * h], Seen = new byte[w * h], Looks = a.Looks };
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int i = y * w + x, u = (int)Math.Floor(x - ox + a.W / 2.0), v = (int)Math.Floor(y - oy + a.H / 2.0); if ((uint)u < (uint)a.W && (uint)v < (uint)a.H && a.C[v * a.W + u] != 0) Cell(p, i, 1, a.V[v * a.W + u], a.C[v * a.W + u]); if (b == null || p.S.Seen[i] != 0) continue;
                double dx = x - ox - 2 * bx, dy = y - oy - 2 * by; u = (int)Math.Round(c * dx + s * dy + b.W / 2.0); v = (int)Math.Round(-s * dx + c * dy + b.H / 2.0); if ((uint)u < (uint)b.W && (uint)v < (uint)b.H && b.C[v * b.W + u] != 0) Cell(p, i, 2, b.V[v * b.W + u], b.C[v * b.W + u]);
            }
            foreach (var d in a.Doors) p.Doors.Add(new TrailWide.Door { X = d.X, Y = d.Y, Turn = d.Turn, Long = d.Long, A = 1, End = true, Line = 1, Ground = 2 });
            if (b != null) foreach (var d in b.Doors) { double x = c * d.X - s * d.Y + bx, y = s * d.X + c * d.Y + by; var had = p.Doors.Find(delegate(TrailWide.Door e) { return Math.Abs(e.X - x) < 2 && Math.Abs(e.Y - y) < 2; }); if (had != null) had.B = 2; else p.Doors.Add(new TrailWide.Door { X = x, Y = y, Turn = d.Turn + turn, Long = d.Long, A = 2, End = true, Line = 1, Ground = 2 }); }
            p.Maybe = new List<TrailWide.Door>(p.Doors); return p;
        }
        static void Cell(TrailWide.Plan p, int i, int room, byte v, byte c) { p.S.V[i] = v; p.S.Seen[i] = c; if (v >= TrailWide.LineLow + 30) p.Wall[i] = 1; else p.Room[i] = room; }

        // ---- beside the helper's loop --------------------------------------------------------------------------------
        // (2026-12-27) A change took up to 4 s on a PC, and the helper answers nothing else meanwhile. So what the page asks is
        // done on a thread of its own, one after another; the helper answers at once with its number, and the page asks for the
        // answer by it. Finished answers are kept until 8 newer ones are there. Each waits for the one before it (2026-12-28): on
        // a busy PC a list's thread could get its turn before that of the change asked for first, and showed the old list.
        class Work { public string Text; public bool Failed; public readonly System.Threading.ManualResetEvent Done = new System.Threading.ManualResetEvent(false); }
        static readonly SortedDictionary<int, Work> works = new SortedDictionary<int, Work>(); static readonly object one = new object(); static int number;
        static int Begin(Func<string> ask)
        {
            var w = new Work(); Work before; int n; lock (works)
            {
                works.TryGetValue(number, out before); works[n = ++number] = w; var old = new List<int>(); foreach (var e in works) if (e.Value.Done.WaitOne(0)) old.Add(e.Key);
                for (int i = 0; i < old.Count - 8; i++) { works[old[i]].Done.Close(); works.Remove(old[i]); }
            }
            var t = new System.Threading.Thread(delegate()
            {
                if (before != null) { try { before.Done.WaitOne(); } catch (ObjectDisposedException) { } before = null; }   // (closed: done long ago)
                try { lock (one) w.Text = ask(); } catch (Exception) { w.Failed = true; } w.Done.Set();
            });
            t.IsBackground = true; t.Name = "Tile corrections"; t.Priority = System.Threading.ThreadPriority.BelowNormal;
            try { t.Start(); } catch (Exception) { w.Failed = true; w.Done.Set(); } return n;   // (no thread to be had: the next one must not wait for ever)
        }
        // The answer to n, waited for so many ms: { "later", null } not ready, { "gone", null } no such number, { "failed", null }, { "done", text }.
        public static string[] Later(int n, int ms)
        {
            Work w; lock (works) if (!works.TryGetValue(n, out w)) return new[] { "gone", null };
            try { if (!w.Done.WaitOne(ms)) return new[] { "later", null }; } catch (ObjectDisposedException) { return new[] { "gone", null }; }
            return new[] { w.Failed ? "failed" : "done", w.Text };
        }
        public static int BeginList(string lib) { return Begin(delegate { return PageList(lib); }); }
        public static int BeginSame(string lib, string tile) { return Begin(delegate { return PageSame(lib, tile); }); }
        public static int BeginScene(string lib, string map) { return Begin(delegate { return PageScene(lib, map); }); }
        public static int BeginSuggest(string lib, string map, int a, int b) { return Begin(delegate { return PageSuggest(lib, map, a, b); }); }
        public static int BeginAlike(string lib, string map, int n) { return Begin(delegate { var o = new List<string>(); foreach (var s in PageAlike(lib, map, n)) o.Add(TileLib.Str(s)); return "{\"like\":[" + string.Join(",", o.ToArray()) + "]}"; }); }
        public static int BeginChange(string lib, string what, string scene, int a, int b, double[] points, string tile, bool on)
        {
            return Begin(delegate { var r = Change(lib, what, scene, a, b, points, tile, on); return "{\"problem\":" + TileLib.Str(r.Problem ?? "") + ",\"note\":" + TileLib.Str(r.Note ?? "") + ",\"map\":" + (r.Scene == null ? "null" : TileLib.Str(r.Scene)) + "}"; });
        }

        // ---- as the page reads it ------------------------------------------------------------------------------------
        // The kept maps, the corrections' steps, what waits for an answer, the review queue and the reader's score.
        public static string PageList(string lib)
        {
            var x = Load(PathOf(lib)); if (x == null) return null; var o = new StringBuilder("{\"maps\":["); int n = 0; var maps = CardsOf(CutsOf(lib));
            foreach (var s in maps) o.Append(n++ > 0 ? "," : "").Append("{\"id\":").Append(TileLib.Str(s.Id)).Append(",\"place\":").Append(TileLib.Str(s.Place)).Append(",\"rooms\":").Append(s.Rooms).Append(",\"unsure\":").Append(s.Borders.FindAll(delegate(TrailWide.Door d) { return !d.End; }).Count).Append('}');
            o.Append("],\"reviewed\":["); n = 0; foreach (var g in x.Good) o.Append(n++ > 0 ? "," : "").Append(TileLib.Str(g.Ref)); o.Append("],\"odd\":["); n = 0;
            // (a tile not reviewed that looks like several is in the queue instead; a: the question's place)
            for (int q = 0; q < x.Odd.Count; q++) { var d = x.Odd[q]; var g = x.Good.Find(delegate(TileSheet t) { return t.Ref == d.Ref; }); if (g == null) continue; o.Append(n++ > 0 ? "," : "").Append("{\"a\":").Append(q).Append(",\"ref\":").Append(TileLib.Str(d.Ref)).Append(",\"missions\":").Append(d.N).Append(",\"door\":"); if (d.Long > 0 && g != null) o.Append('[').Append(Num(2 * d.X + g.W / 2.0)).Append(',').Append(Num(2 * d.Y + g.H / 2.0)).Append(',').Append(Num(d.Turn)).Append(',').Append(Num(2 * d.Long)).Append(']'); else o.Append("null"); o.Append('}'); }
            o.Append("],\"undo\":").Append(x.Done > 0 ? TileLib.Str(x.Steps[x.Done - 1].What) : "null").Append(",\"redo\":").Append(x.Done < x.Steps.Count ? TileLib.Str(x.Steps[x.Done].What) : "null").Append(",\"corrections\":").Append(x.All.Count).Append(",\"judged\":").Append(x.Judged.Count);
            string ask = x.Queue(lib, maps); return ask == null ? null : o.Append(',').Append(ask).Append(',').Append(Met()).Append(',').Append(x.Score()).Append('}').ToString();
        }
        static string Num(double v) { return v.ToString("0.#", CultureInfo.InvariantCulture); }
        // One map: its lines (a PNG), its rooms (runs: number, cells, row after row), their tiles, the borders with what the
        // reader saw at each, the places where it took two rooms for one, and the player's way (runs of x, y). Places in the drawing's cells.
        public static string PageScene(string lib, string id)
        {
            var l = File.Exists(lib) ? TileLib.From(File.ReadAllBytes(lib)) : new TileLib(); if (l == null) return null; var x = Load(PathOf(lib)); if (x == null) return null; l.Fixes = x; l.Restore(); var s = Open(l, CutsOf(lib), id); if (s == null) return ""; var p = s.P; var t = new TileSheet { W = p.W, H = p.H, V = new byte[p.W * p.H], C = new byte[p.W * p.H] };
            int ox = (int)Math.Round((p.X0 - p.S.X0) * 2), oy = (int)Math.Round((p.Y0 - p.S.Y0) * 2); for (int y = 0; y < p.H; y++) for (int c = 0; c < p.W; c++) { int sx = c + ox, sy = y + oy, i = y * p.W + c; if ((uint)sx < (uint)p.S.W && (uint)sy < (uint)p.S.H) t.V[i] = p.S.V[sy * p.S.W + sx]; if (p.Room[i] != 0 || p.Wall[i] != 0) t.C[i] = 1; }
            var o = new StringBuilder("{\"id\":").Append(TileLib.Str(s.Id)).Append(",\"place\":").Append(TileLib.Str(s.Place)).Append(",\"w\":").Append(p.W).Append(",\"h\":").Append(p.H).Append(",\"picture\":\"data:image/png;base64,").Append(Convert.ToBase64String(t.Png())).Append("\",\"rooms\":["); int was = p.Room[0], run = 0; bool first = true;
            foreach (int r in p.Room) { if (r == was) { run++; continue; } o.Append(first ? "" : ",").Append(was).Append(',').Append(run); first = false; was = r; run = 1; } o.Append(first ? "" : ",").Append(was).Append(',').Append(run).Append("],\"tiles\":{"); int n = 0;
            foreach (var r in s.Refs) { if (l.Tiles.Exists(delegate(TileSheet k) { return k.Ref == r.Value; })) o.Append(n++ > 0 ? ",\"" : "\"").Append(r.Key).Append("\":").Append(TileLib.Str(r.Value)); } o.Append("},\"borders\":["); n = 0;
            foreach (var d in Both(p)) o.Append(n++ > 0 ? "," : "").Append(Border(p, d)).Append(",\"sure\":").Append(d.End ? "true" : "false").Append(",\"hand\":").Append(d.Hand ? "true" : "false").Append(",\"line\":").Append(d.Line.ToString("0.##", CultureInfo.InvariantCulture)).Append(",\"ground\":").Append(d.Ground).Append(",\"open\":").Append(d.Open).Append('}'); o.Append("],\"joined\":["); n = 0;
            foreach (var d in p.Joined) { int r = Beside(p, d, 1); o.Append(n++ > 0 ? "," : "").Append(Border(p, d)).Append(",\"room\":").Append(r != 0 && r == Beside(p, d, -1) ? r : 0).Append(",\"why\":\"").Append(d.Open == 1 ? "wide" : "ledge").Append("\",\"hand\":").Append(d.Hand ? "true" : "false").Append('}'); }
            o.Append("],\"way\":["); n = 0; foreach (var r in p.Way) { o.Append(n++ > 0 ? ",[" : "["); for (int i = 0; i < r.Length; i += 2) o.Append(i > 0 ? "," : "").Append(Num((r[i] - p.X0) * 2)).Append(',').Append(Num((r[i + 1] - p.Y0) * 2)); o.Append(']'); }
            return o.Append("],\"doorMost\":").Append(Num(TrailWide.EndMost)).Append('}').ToString();
        }
        static string Border(TrailWide.Plan p, TrailWide.Door d) { return "{\"a\":" + d.A + ",\"b\":" + d.B + ",\"at\":[" + Num((d.X - p.X0) * 2) + "," + Num((d.Y - p.Y0) * 2) + "," + Num(d.Turn) + "," + Num(2 * d.Long) + "]"; }
        public static string[] PageAlike(string lib, string scene, int of) { var l = File.Exists(lib) ? TileLib.From(File.ReadAllBytes(lib)) : new TileLib(); var x = Load(PathOf(lib)); return l == null || x == null ? new string[0] : x.Alike(l, CutsOf(lib), scene, of).ToArray(); }

        // ---- the files -----------------------------------------------------------------------------------------------
        const int Magic = 0x46544C50, CutMagic = 0x43544C50, Format = 2;   // "PLTF", "PLTC"; 1: without the judged borders' places and the maps' ways
        static byte[] Zip(Action<BinaryWriter> put) { var m = new MemoryStream(); using (var z = new GZipStream(m, CompressionMode.Compress, true)) using (var w = new BinaryWriter(z)) put(w); return m.ToArray(); }
        static void W(BinaryWriter w, TileSheet t)
        {
            w.Write(t.Ref); w.Write(t.Set); w.Write(t.Name); w.Write(t.Home); w.Write(t.Places.Count); foreach (var q in t.Places) { w.Write(q.Key); w.Write(q.Value); } w.Write(t.W); w.Write(t.H); w.Write(t.Looks); w.Write(t.Missions); w.Write(t.Q); w.Write(t.Full); w.Write(t.V); w.Write(t.C); w.Write(t.Doors.Count); foreach (var d in t.Doors) { w.Write(d.X); w.Write(d.Y); w.Write(d.Turn); w.Write(d.Long); w.Write(d.N); }
        }
        static int Many(BinaryReader r, int most) { int n = r.ReadInt32(); if (n < 0 || n > most) throw new InvalidDataException(); return n; }
        static byte[] Take(BinaryReader r, int n) { var b = r.ReadBytes(n); if (b.Length != n) throw new InvalidDataException(); return b; }
        static TileSheet T(BinaryReader r)
        {
            var t = new TileSheet { Ref = r.ReadString(), Set = r.ReadString(), Name = r.ReadString(), Home = r.ReadString() }; for (int n = Many(r, 500); n > 0; n--) { string k = r.ReadString(); t.Places[k] = r.ReadInt32(); } t.W = Many(r, 6000); t.H = Many(r, 6000); t.Looks = r.ReadInt32(); t.Missions = r.ReadInt32(); t.Q = r.ReadInt32(); t.Full = r.ReadBoolean(); t.V = Take(r, t.W * t.H); t.C = Take(r, t.W * t.H); for (int n = Many(r, 1000); n > 0; n--) t.Doors.Add(new TileDoor { X = r.ReadDouble(), Y = r.ReadDouble(), Turn = r.ReadDouble(), Long = r.ReadDouble(), N = r.ReadInt32() }); return t;
        }
        static void W(BinaryWriter w, List<TileSheet> l) { w.Write(l.Count); foreach (var t in l) W(w, t); }
        static void W(BinaryWriter w, List<Spot> l) { w.Write(l.Count); foreach (var s in l) { w.Write(s.Ref); w.Write(s.X); w.Write(s.Y); w.Write(s.Turn); w.Write(s.Long); w.Write(s.N); } }
        static void W(BinaryWriter w, List<Seen> l) { w.Write(l.Count); foreach (var s in l) { w.Write(s.Line); w.Write(s.Long); w.Write(s.Ground); w.Write(s.Open); w.Write(s.Hand); w.Write(s.Border); w.Write(s.Said); w.Write(s.Scene); w.Write(s.X); w.Write(s.Y); } }
        static void W(BinaryWriter w, Fix x) { w.Write(x.Set); W(w, x.Was); w.Write(x.Used); w.Write(x.Parts.Count); foreach (var q in x.Parts) { w.Write(q.X); w.Write(q.Y); W(w, q.T); } }
        static List<TileSheet> Sheets(BinaryReader r) { var o = new List<TileSheet>(); for (int n = Many(r, 100000); n > 0; n--) o.Add(T(r)); return o; }
        static List<Spot> Spots(BinaryReader r) { var o = new List<Spot>(); for (int n = Many(r, 100000); n > 0; n--) o.Add(new Spot { Ref = r.ReadString(), X = r.ReadDouble(), Y = r.ReadDouble(), Turn = r.ReadDouble(), Long = r.ReadDouble(), N = r.ReadInt32() }); return o; }
        static List<Seen> Seens(BinaryReader r, int format)
        {
            var o = new List<Seen>(); for (int n = Many(r, 100000); n > 0; n--)
            {
                var s = new Seen { Line = r.ReadDouble(), Long = r.ReadDouble(), Ground = r.ReadInt32(), Open = r.ReadInt32(), Hand = r.ReadBoolean(), Border = r.ReadBoolean() }; if (format < 2) s.Said = s.Hand ? 0 : s.Border ? 1 : 2;   // (then only corrections were kept: a border confirmed had been an unsure one)
                else { s.Said = r.ReadInt32(); s.Scene = r.ReadString(); s.X = r.ReadDouble(); s.Y = r.ReadDouble(); } o.Add(s);
            }
            return o;
        }
        static Fix F(BinaryReader r) { var x = new Fix { Set = r.ReadString(), Was = T(r), Used = r.ReadInt32() }; for (int n = Many(r, 100); n > 0; n--) x.Parts.Add(new Part { X = r.ReadDouble(), Y = r.ReadDouble(), T = T(r) }); return x; }
        public void Save()
        {
            if (!dirty || file == "") return; Directory.CreateDirectory(Path.GetDirectoryName(file)); Put(file, Zip(delegate(BinaryWriter w)
            {
                w.Write(Magic); w.Write(Format); w.Write(All.Count); foreach (var x in All) W(w, x); W(w, Good); W(w, Bars); W(w, Odd); W(w, Judged); w.Write(Done); w.Write(Steps.Count);
                foreach (var s in Steps) { w.Write(s.What); w.Write(s.Scene); w.Write(s.Before.Length); w.Write(s.Before); w.Write(s.After.Length); w.Write(s.After); W(w, s.Gone); W(w, s.Come); W(w, s.GoodGone); W(w, s.GoodCome); w.Write(s.Fixes.Count); foreach (var x in s.Fixes) { int at = All.IndexOf(x); w.Write(at); if (at < 0) W(w, x); } W(w, s.BarGone); W(w, s.BarCome); W(w, s.OddGone); W(w, s.OddCome); w.Write(s.Judged.Count); foreach (var j in s.Judged) { int at = Judged.IndexOf(j); w.Write(at); if (at < 0) W(w, new List<Seen> { j }); } }
            })); dirty = false;
        }
        // None yet: an empty one. One that cannot be read: null, and it stays where it is; nothing is learned or changed over it.
        public static TileFixes Load(string path)
        {
            var o = new TileFixes { file = path }; if (!File.Exists(path)) return o;
            try
            {
                using (var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var z = new GZipStream(f, CompressionMode.Decompress)) using (var r = new BinaryReader(z))
                {
                    int format; if (r.ReadInt32() != Magic || (format = r.ReadInt32()) < 1 || format > Format) return null; for (int n = Many(r, 100000); n > 0; n--) o.All.Add(F(r)); o.Good = Sheets(r); o.Bars = Spots(r); o.Odd = Spots(r); o.Judged = Seens(r, format); o.Done = r.ReadInt32();
                    for (int n = Many(r, 1000); n > 0; n--)
                    {
                        var s = new Step { What = r.ReadString(), Scene = r.ReadString() }; s.Before = Take(r, Many(r, 100000000)); s.After = Take(r, Many(r, 100000000)); s.Gone = Sheets(r); s.Come = Sheets(r); s.GoodGone = Sheets(r); s.GoodCome = Sheets(r); for (int k = Many(r, 100); k > 0; k--) { int at = r.ReadInt32(); s.Fixes.Add(at < 0 ? F(r) : o.All[at]); }
                        s.BarGone = Spots(r); s.BarCome = Spots(r); s.OddGone = Spots(r); s.OddCome = Spots(r); for (int k = Many(r, 1000); k > 0; k--) { int at = r.ReadInt32(); s.Judged.Add(at < 0 ? Seens(r, format)[0] : o.Judged[at]); } o.Steps.Add(s);
                    }
                    if (o.Done < 0 || o.Done > o.Steps.Count) return null; return o;
                }
            }
            catch (Exception) { return null; }
        }
        static void W(BinaryWriter w, List<TrailWide.Door> l) { w.Write(l.Count); foreach (var d in l) { w.Write(d.X); w.Write(d.Y); w.Write(d.Turn); w.Write(d.Long); w.Write(d.A); w.Write(d.B); w.Write(d.Line); w.Write(d.Ground); w.Write(d.Open); w.Write(d.End); w.Write(d.Hand); } }
        static List<TrailWide.Door> Doors(BinaryReader r) { var o = new List<TrailWide.Door>(); for (int n = Many(r, 100000); n > 0; n--) o.Add(new TrailWide.Door { X = r.ReadDouble(), Y = r.ReadDouble(), Turn = r.ReadDouble(), Long = r.ReadDouble(), A = r.ReadInt32(), B = r.ReadInt32(), Line = r.ReadDouble(), Ground = r.ReadInt32(), Open = r.ReadInt32(), End = r.ReadBoolean(), Hand = r.ReadBoolean() }); return o; }
        // What of a map a correction changes: its rooms, borders and tiles.
        static byte[] Labels(TileScene s) { return Zip(delegate(BinaryWriter w) { Labels(w, s); }); }
        static void Labels(BinaryWriter w, TileScene s) { foreach (int v in s.P.Room) w.Write((ushort)v); W(w, Both(s.P)); W(w, s.P.Joined); w.Write(s.Refs.Count); foreach (var q in s.Refs) { w.Write(q.Key); w.Write(q.Value); } }
        static void SetLabels(TileScene s, byte[] b) { using (var z = new GZipStream(new MemoryStream(b), CompressionMode.Decompress)) using (var r = new BinaryReader(z)) SetLabels(r, s); }
        static void SetLabels(BinaryReader r, TileScene s) { var p = s.P; for (int i = 0; i < p.Room.Length; i++) p.Room[i] = r.ReadUInt16(); p.Maybe = Doors(r); p.Doors = p.Maybe.FindAll(delegate(TrailWide.Door d) { return d.End; }); p.Joined = Doors(r); s.Refs = new Dictionary<int, string>(); for (int n = Many(r, 100000); n > 0; n--) { int k = r.ReadInt32(); s.Refs[k] = r.ReadString(); } Count(p); }
        static byte[] CutBytes(TileScene s)
        {
            var p = s.P; int ox = (int)Math.Round((p.X0 - p.S.X0) * 2), oy = (int)Math.Round((p.Y0 - p.S.Y0) * 2); return Zip(delegate(BinaryWriter w)
            {
                w.Write(CutMagic); w.Write(Format); w.Write(s.Place); w.Write(s.Set); w.Write(p.W); w.Write(p.H); w.Write(p.X0); w.Write(p.Y0); w.Write(p.Wall);
                foreach (var a in new[] { p.S.V, p.S.Seen }) for (int y = 0; y < p.H; y++) for (int x = 0; x < p.W; x++) { int sx = x + ox, sy = y + oy; w.Write((uint)sx < (uint)p.S.W && (uint)sy < (uint)p.S.H ? a[sy * p.S.W + sx] : (byte)0); }
                Labels(w, s); w.Write(p.Way.Count); foreach (var q in p.Way) { w.Write(q.Length); foreach (float v in q) w.Write(v); }
            });
        }
        static TileScene ReadCut(string path)
        {
            try
            {
                using (var f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var z = new GZipStream(f, CompressionMode.Decompress)) using (var r = new BinaryReader(z))
                {
                    int format; if (r.ReadInt32() != CutMagic || (format = r.ReadInt32()) < 1 || format > Format) return null; var s = new TileScene { Id = Path.GetFileNameWithoutExtension(path), Place = r.ReadString(), Set = r.ReadString() }; var p = s.P = new TrailWide.Plan { W = Many(r, 20000), H = Many(r, 20000), X0 = r.ReadDouble(), Y0 = r.ReadDouble() }; int n = p.W * p.H;
                    p.Wall = Take(r, n); p.S = new TrailWide.Sharp { W = p.W, H = p.H, X0 = p.X0, Y0 = p.Y0, V = Take(r, n), Seen = Take(r, n) }; p.Room = new int[n]; SetLabels(r, s);
                    if (format > 1) for (int k = Many(r, 100000); k > 0; k--) { var q = new float[Many(r, 2000000)]; for (int i = 0; i < q.Length; i++) q[i] = r.ReadSingle(); p.Way.Add(q); } return s;
                }
            }
            catch (Exception) { return null; }
        }
    }
}
