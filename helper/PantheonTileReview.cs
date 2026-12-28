// What makes correcting the map tiles quick (2026-12-27; the owner chose these from a list). The other half of
// TileFixes (PantheonTileFix.cs, compiled in the same call): it changes nothing by itself.
//  - Queue: what is worth a person's look, the least sure and the most walked first.
//  - Suggest: the best other places for a border, each a short line from wall to wall with a tile's worth of room on both sides.
//  - Same: one tile as each kept mission drew it, laid over the library's drawing, and the missions that cut it otherwise.
//  - Score: how often the reader had a border right by itself, told by the borders a person has judged since.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;

namespace Pantheon
{
    public partial class TileFixes
    {
        // ---- the queue -----------------------------------------------------------------------------------------------
        public const int QueueMost = 60;
        class Ask { public string Kind = "", Map = "", Tile = "", Why = ""; public int N, Missions; public double Weight, X, Y; }
        // Each: kind border (n: a border the reader was not sure of), joined (n: a place where it took two rooms for one) or
        // tile; the map it is seen best on ("" none: the tile alone), why it is asked, and in how many missions the tile was.
        // Answered already: a tile that is reviewed with all its borders, a border or a joined place a person judged.
        string Queue(string lib, List<Card> maps)
        {
            var all = new List<Ask>(); var known = new HashSet<string>(); var by = Tiles(lib); if (by == null) return null;
            foreach (var g in Good) if (!by.ContainsKey(g.Ref)) by[g.Ref] = Tile(g);   // (as TileLib.Restore puts it back)
            foreach (var d in Odd) { Ask t; if (d.Long == 0 && by.TryGetValue(d.Ref, out t) && !Reviewed(d.Ref)) { t.Why = "several"; t.Weight += 120; } }   // (it looks like several known tiles: see TileLib.Settle)
            foreach (var s in maps)
            {
                var doubt = new Dictionary<int, double>(); var why = new Dictionary<int, string>();
                for (int i = 0; i < s.Borders.Count; i++)
                {
                    var d = s.Borders[i]; if (d.Hand || d.A <= 0 || d.B <= 0) continue;
                    if (d.End) { double q = Slim(d); foreach (int r in new[] { d.A, d.B }) { double had; doubt.TryGetValue(r, out had); if (q > had) { doubt[r] = q; if (q > 0.6) why[r] = "border"; } } continue; }
                    if (WasJudged(s.Id, d) || (Confirmed(s, d.A) && Confirmed(s, d.B))) continue; all.Add(new Ask { Kind = "border", Map = s.Id, N = i, X = d.X, Y = d.Y, Why = s.BorderWalked[i] ? "walked" : "", Missions = Math.Max(MissionsOf(s, d.A, by), MissionsOf(s, d.B, by)), Weight = 100 + (s.BorderWalked[i] ? 40 : 0) });
                }
                for (int i = 0; i < s.Joined.Count; i++)
                {
                    var d = s.Joined[i]; int r = s.JoinedIn[i]; if (d.Hand || r == 0 || WasJudged(s.Id, d) || Confirmed(s, r)) continue;
                    all.Add(new Ask { Kind = "joined", Map = s.Id, N = i, X = d.X, Y = d.Y, Why = s.JoinedWalked[i] ? "walked" : "", Missions = MissionsOf(s, r, by), Weight = 70 + (s.JoinedWalked[i] ? 40 : 0) });
                }
                foreach (var e in s.Refs)
                {
                    Ask t; if (!by.TryGetValue(e.Value, out t) || !known.Add(e.Value) || Reviewed(e.Value)) continue; double q, on; doubt.TryGetValue(e.Key, out q); s.Steps.TryGetValue(e.Key, out on); string w; if (!why.TryGetValue(e.Key, out w) || t.Why == "several") w = t.Why == "several" ? t.Why : "";
                    if (s.Way > 0 && on > 0.12 * s.Way && w == "") w = "walked"; all.Add(new Ask { Kind = "tile", Map = s.Id, Tile = t.Tile, Missions = t.Missions, Why = w == "" ? t.Why : w, Weight = t.Weight + 60 * q + (s.Way > 0 ? 40 * Math.Min(1, on / (0.25 * s.Way)) : 0) });
                }
            }
            foreach (var t in by.Values) if (!known.Contains(t.Tile) && !Reviewed(t.Tile)) all.Add(t);
            all.Sort(delegate(Ask a, Ask b) { int c = b.Weight.CompareTo(a.Weight); return c != 0 ? c : string.CompareOrdinal(a.Map + a.Tile + a.N, b.Map + b.Tile + b.N); });
            var o = new StringBuilder("\"waiting\":").Append(all.Count).Append(",\"queue\":["); for (int i = 0; i < all.Count && i < QueueMost; i++)
            {
                var a = all[i]; o.Append(i > 0 ? "," : "").Append("{\"kind\":\"").Append(a.Kind).Append("\",\"map\":").Append(TileLib.Str(a.Map)).Append(",\"n\":").Append(a.N).Append(",\"tile\":").Append(TileLib.Str(a.Tile)).Append(",\"why\":\"").Append(a.Why).Append("\",\"missions\":").Append(a.Missions).Append(",\"key\":").Append(TileLib.Str(a.Kind == "tile" ? a.Tile : a.Kind + " " + a.Map + " " + Num(a.X) + " " + Num(a.Y))).Append('}');
            }
            return o.Append(']').ToString();
        }
        // A tile's place in the queue: seen often is worth more, and a door only one of many missions showed is a doubt.
        static Ask Tile(TileSheet t)
        {
            bool odd = t.Missions >= 3 && t.Doors.Exists(delegate(TileDoor d) { return d.N <= 1; });
            return new Ask { Kind = "tile", Tile = t.Ref, Why = odd ? "door" : t.Missions <= 1 ? "once" : "", Missions = t.Missions, Weight = (odd ? 25 : 0) + Math.Min(40, 10 * Math.Log(1 + t.Missions, 2)) };
        }
        // What the list needs of a kept map, and of the library's tiles, held while their files stay the same: the page asks
        // for the list after every change, and reading ten maps for it would hold the helper up each time.
        class Card { public string Id, Place; public int Rooms; public long Stamp; public List<TrailWide.Door> Borders, Joined; public bool[] BorderWalked, JoinedWalked; public int[] JoinedIn; public Dictionary<int, string> Refs; public Dictionary<int, double> Steps = new Dictionary<int, double>(); public double Way; }   // Steps: how far the player walked in each room, map px; Way: in all
        static readonly Dictionary<string, Card> cards = new Dictionary<string, Card>(); static Dictionary<string, Ask> tilesHeld; static string tilesOf = "";
        static long StampOf(string f) { var i = new FileInfo(f); return i.LastWriteTimeUtc.Ticks ^ i.Length; }
        static List<Card> CardsOf(string cuts)
        {
            lock (cards)
            {
                var o = new List<Card>(); var live = new HashSet<string>(); foreach (string id in Cuts(cuts))
                {
                    string f = CutFile(cuts, id); live.Add(f); long at = StampOf(f); Card c; if (cards.TryGetValue(f, out c) && c.Stamp == at) { o.Add(c); continue; } var s = ReadCut(f); if (s == null) continue; var p = s.P;
                    c = new Card { Id = s.Id, Place = s.Place, Rooms = p.Rooms, Stamp = at, Borders = Both(p), Joined = p.Joined, Refs = s.Refs }; c.BorderWalked = c.Borders.ConvertAll(delegate(TrailWide.Door d) { return Walks(p, d); }).ToArray(); c.JoinedWalked = p.Joined.ConvertAll(delegate(TrailWide.Door d) { return Walks(p, d); }).ToArray();
                    c.JoinedIn = p.Joined.ConvertAll(delegate(TrailWide.Door d) { int r = Beside(p, d, 1); return r == Beside(p, d, -1) ? r : 0; }).ToArray();
                    foreach (var r in p.Way) for (int i = 2; i < r.Length; i += 2) { double dx = r[i] - r[i - 2], dy = r[i + 1] - r[i - 1], d = Math.Sqrt(dx * dx + dy * dy); c.Way += d; int x = (int)((r[i] - p.X0) * 2), y = (int)((r[i + 1] - p.Y0) * 2); if ((uint)x >= (uint)p.W || (uint)y >= (uint)p.H) continue; int q = p.Room[y * p.W + x]; double had; c.Steps.TryGetValue(q, out had); c.Steps[q] = had + d; }
                    cards[f] = c; o.Add(c);
                }
                foreach (string f in new List<string>(cards.Keys)) if (!live.Contains(f)) cards.Remove(f); return o;
            }
        }
        static Dictionary<string, Ask> Tiles(string lib)
        {
            lock (cards)
            {
                string at = File.Exists(lib) ? lib + StampOf(lib).ToString(CultureInfo.InvariantCulture) : lib; if (at != tilesOf || tilesHeld == null) { var l = File.Exists(lib) ? TileLib.From(File.ReadAllBytes(lib)) : new TileLib(); if (l == null) return null; metHeld = l.Met(); tilesHeld = new Dictionary<string, Ask>(); foreach (var t in l.Tiles) tilesHeld[t.Ref] = Tile(t); tilesOf = at; }
                return new Dictionary<string, Ask>(tilesHeld);
            }
        }
        // How close a border the reader put came to not being one (0 clear, 1 only just).
        static double Slim(TrailWide.Door d) { double line = (d.Line - TrailWide.EndLine) / (1 - TrailWide.EndLine), width = d.Long > TrailWide.EndUsual ? 0.2 : (TrailWide.EndUsual - d.Long) / (0.25 * TrailWide.EndUsual), open = (3.5 - d.Open) / 3.5; return Math.Max(0, Math.Min(1, 1 - Math.Min(line, Math.Min(width, open)))); }
        bool Confirmed(Card s, int room) { string r; return s.Refs.TryGetValue(room, out r) && Reviewed(r); }
        static int MissionsOf(Card s, int room, Dictionary<string, Ask> by) { string r; Ask t; return s.Refs.TryGetValue(room, out r) && by.TryGetValue(r, out t) ? t.Missions : 0; }
        bool WasJudged(string map, TrailWide.Door d) { return Judged.Exists(delegate(Seen j) { return At(j, map, d.X, d.Y); }); }
        static bool At(Seen j, string scene, double x, double y) { return j.Scene != "" && j.Scene == scene && Math.Abs(j.X - x) < 4 && Math.Abs(j.Y - y) < 4; }
        static bool Walks(TrailWide.Plan p, TrailWide.Door d) { double r = d.Long + 4; foreach (var q in p.Way) for (int i = 0; i < q.Length; i += 2) if ((q[i] - d.X) * (q[i] - d.X) + (q[i + 1] - d.Y) * (q[i + 1] - d.Y) < r * r) return true; return false; }

        // ---- the score -----------------------------------------------------------------------------------------------
        // Rooms known again, mission by mission: [known, new], the newest 12, oldest first (after Queue, which reads the library).
        static List<int[]> metHeld = new List<int[]>();
        static string Met() { lock (cards) { var m = metHeld.FindAll(delegate(int[] q) { return q[0] + q[1] > 0; }); if (m.Count > 12) m = m.GetRange(m.Count - 12, 12); return "\"met\":[" + string.Join(",", m.ConvertAll(delegate(int[] q) { return "[" + q[0] + "," + q[1] + "]"; }).ToArray()) + "]"; } }
        // What a person's word on a border says of the reader: Said 2, it had put a border there; 1, it was not sure; 0, it had
        // none; -1, not the reader's doing (a border corrected before, or the second half of a moved one).
        static Seen Word(string map, TrailWide.Door d, int said, bool border) { return new Seen { Line = d.Line, Long = d.Long, Ground = d.Ground, Open = d.Open, Hand = d.Hand, Border = border, Said = said, Scene = map.StartsWith("tile:", StringComparison.Ordinal) ? "" : map, X = d.X, Y = d.Y }; }
        // A tile found right as a whole: each border the reader put round it, and each place inside it that it did not take for
        // one, was right, on every kept map that shows the tile.
        List<Seen> Agreed(string cuts, string tile)
        {
            var o = new List<Seen>(); foreach (var s in CardsOf(cuts)) foreach (var e in s.Refs)
            {
                if (e.Value != tile) continue; foreach (var d in s.Borders) if (d.End && !d.Hand && d.A > 0 && d.B > 0 && (d.A == e.Key || d.B == e.Key) && !WasJudged(s.Id, d)) o.Add(Word(s.Id, d, 2, true));
                for (int i = 0; i < s.Joined.Count; i++) if (!s.Joined[i].Hand && s.JoinedIn[i] == e.Key && !WasJudged(s.Id, s.Joined[i])) o.Add(Word(s.Id, s.Joined[i], 0, false));
            }
            return o;
        }
        // Right, not sure, wrong: of all borders judged, each place by the last word on it; and for each mission, oldest first.
        string Score()
        {
            var last = new List<Seen>(); foreach (var j in Judged) { if (j.Said < 0) continue; if (j.Scene != "") last.RemoveAll(delegate(Seen q) { return At(q, j.Scene, j.X, j.Y); }); last.Add(j); }
            var sum = new int[3]; var by = new SortedDictionary<long, int[]>(); foreach (var j in last) { int k = j.Said == 1 ? 1 : (j.Said == 2) == j.Border ? 0 : 2; sum[k]++; long at; if (!long.TryParse(j.Scene, NumberStyles.None, CultureInfo.InvariantCulture, out at)) continue; int[] n; if (!by.TryGetValue(at, out n)) by[at] = n = new int[3]; n[k]++; }
            var o = new StringBuilder("\"score\":{\"right\":").Append(sum[0]).Append(",\"unsure\":").Append(sum[1]).Append(",\"wrong\":").Append(sum[2]).Append(",\"again\":"); int used = 0; foreach (var x in All) used += x.Used; o.Append(used).Append(",\"missions\":["); int i = 0;
            foreach (var e in by) if (++i > by.Count - 12) o.Append(o[o.Length - 1] == '[' ? "" : ",").Append('[').Append(e.Key).Append(',').Append(e.Value[0]).Append(',').Append(e.Value[1]).Append(',').Append(e.Value[2]).Append(']'); return o.Append("]}").ToString();
        }

        // ---- suggested borders ---------------------------------------------------------------------------------------
        // Lines across the ground of room a (and b, joined with it) where a tile could end: { x, y, x, y (the ends, cells of the
        // map), the share of it that a line runs along, 0 to 1 }, the best first, at most three. Each goes from the outline to
        // the outline by a short way between two places that are far apart along it, and leaves a room on both sides.
        const int LongMost = 64, SamePlace = 24;
        internal static List<double[]> Suggest(TrailWide.Plan p, int a, int b)
        {
            var o = new List<double[]>(); int w = p.W, h = p.H, x0 = w, y0 = h, x1 = -1, y1 = -1; if (a <= 0) return o; for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int r = p.Room[y * w + x]; if (r != a && (r != b || b <= 0)) continue; x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); y0 = Math.Min(y0, y); y1 = Math.Max(y1, y); }
            if (x1 < 0) return o; const int Pad = 8; x0 = Math.Max(0, x0 - Pad); y0 = Math.Max(0, y0 - Pad); x1 = Math.Min(w - 1, x1 + Pad); y1 = Math.Min(h - 1, y1 + Pad);
            // (the piece alone, with a rim, so that a big map costs no more than its room)
            var c = new TrailWide.Plan { W = x1 - x0 + 3, H = y1 - y0 + 3 }; int cw = c.W, all = c.W * c.H; c.Room = new int[all]; c.Wall = new byte[all]; for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) { int i = (y - y0 + 1) * cw + x - x0 + 1, r = p.Room[y * w + x]; c.Room[i] = r == a || (r == b && b > 0) ? 1 : 0; c.Wall[i] = p.Wall[y * w + x]; }
            var g = (int[])c.Room.Clone(); TrailWide.Spread(g, c.W, c.H, 5, delegate(int i) { return c.Room[i] == 0 && c.Wall[i] != 0; }); var line = Outline(g, c.W, c.H); int n = line.Count; if (n < 40) return o;
            var near = new Dictionary<int, List<int>>(); for (int i = 0; i < n; i += 2) { int k = line[i] % cw / 16 + 1000 * (line[i] / cw / 16); List<int> q; if (!near.TryGetValue(k, out q)) near[k] = q = new List<int>(); q.Add(i); }
            var found = new List<double[]>();
            for (int i = 0; i < n; i += 2)
            {
                int ax = line[i] % cw, ay = line[i] / cw; for (int gy = Math.Max(0, ay / 16 - 4); gy <= ay / 16 + 4; gy++) for (int gx = Math.Max(0, ax / 16 - 4); gx <= ax / 16 + 4; gx++)
                {
                    List<int> q; if (!near.TryGetValue(gx + 1000 * gy, out q)) continue; foreach (int j in q)
                    {
                        if (j <= i) continue; int bx = line[j] % cw, by = line[j] / cw; double dx = bx - ax, dy = by - ay, d = Math.Sqrt(dx * dx + dy * dy); int arc = Math.Min(j - i, n - j + i); if (d < TrailWide.DoorLeast || d > LongMost || arc < 60 || arc < 3 * d) continue;
                        int m = (int)d, on = 0, of = 0; bool free = true; for (int k = 2; k < m - 1 && free; k++) { int cx = (int)(ax + dx * k / d + 0.5), cy = (int)(ay + dy * k / d + 0.5), at = cy * cw + cx; free = g[at] != 0; if (k < 5 || k > m - 5) continue; of++; if (c.Wall[at] != 0 || c.Wall[at - 1] != 0 || c.Wall[at + 1] != 0 || c.Wall[at - cw] != 0 || c.Wall[at + cw] != 0) on++; }
                        if (!free) continue; double cross = of == 0 ? 0 : on / (double)of; if (cross < 0.6 && (d > 1.1 * 2 * TrailWide.EndUsual || arc < 6 * d)) continue;   // (with no line along it, only a way as narrow as a door)
                        found.Add(new[] { 0.5 * cross + 0.35 * (1 - d / LongMost) + 0.15 * Math.Min(1, arc / (10 * d)), ax, ay, bx, by, cross });
                    }
                }
            }
            found.Sort(delegate(double[] q, double[] r) { return r[0].CompareTo(q[0]); }); var had = new List<double[]>(); foreach (var d in Both(p)) if (d.A == a && d.B == b || d.A == b && d.B == a) had.Add(new[] { (d.X - p.X0) * 2 - x0 + 1, (d.Y - p.Y0) * 2 - y0 + 1 });
            foreach (var d in p.Joined) had.Add(new[] { (d.X - p.X0) * 2 - x0 + 1, (d.Y - p.Y0) * 2 - y0 + 1 });   // (shown already, as places where it took two rooms for one)
            int tried = 0; foreach (var f in found)
            {
                double mx = (f[1] + f[3]) / 2, my = (f[2] + f[4]) / 2; if (had.Exists(delegate(double[] q) { return Math.Abs(q[0] - mx) < SamePlace && Math.Abs(q[1] - my) < SamePlace; })) continue; had.Add(new[] { mx, my }); if (f[0] < 0.35 || ++tried > 12) break;
                var one = new TrailWide.Plan { W = c.W, H = c.H, Wall = c.Wall, Room = (int[])c.Room.Clone() }; int two = Divide(one, 1, new[] { f[1], f[2], f[3], f[4] }); if (two == 0) continue; int sa = 0, sb = 0; foreach (int r in one.Room) if (r == 1) sa++; else if (r == two) sb++; if (Math.Min(sa, sb) < TrailWide.RoomLeast) continue;
                o.Add(new[] { f[1] + x0 - 1, f[2] + y0 - 1, f[3] + x0 - 1, f[4] + y0 - 1, f[5] }); if (o.Count == 3) break;
            }
            return o;
        }
        // The outer edge of the ground (its largest piece), cell after cell round it.
        static List<int> Outline(int[] g, int w, int h)
        {
            var on = new bool[g.Length]; for (int i = 0; i < g.Length; i++) on[i] = g[i] != 0; var lab = new int[g.Length]; int parts = TrailWide.Label(on, lab, w, h), best = 0; var size = new int[parts + 1]; foreach (int v in lab) if (v != 0 && ++size[v] > size[best]) best = v;
            var o = new List<int>(); int st = Array.IndexOf(lab, best); if (best == 0 || st < 0) return o; int[] dx = { 1, 1, 0, -1, -1, -1, 0, 1 }, dy = { 0, 1, 1, 1, 0, -1, -1, -1 }; int at = st, dir = 0;
            do { o.Add(at); int k = 0; for (; k < 8; k++) { int d = (dir + 6 + k) % 8, x = at % w + dx[d], y = at / w + dy[d]; if ((uint)x < (uint)w && (uint)y < (uint)h && lab[y * w + x] == best) { at = y * w + x; dir = d; break; } } if (k == 8) break; } while (at != st && o.Count < 4 * (w + h) + 40000); return o;
        }
        public static string PageSuggest(string lib, string id, int a, int b)
        {
            var l = File.Exists(lib) ? TileLib.From(File.ReadAllBytes(lib)) : new TileLib(); if (l == null) return null; var s = Open(l, CutsOf(lib), id); if (s == null) return ""; var o = new StringBuilder("{\"suggest\":["); int n = 0;
            foreach (var q in Suggest(s.P, a, b)) { o.Append(n++ > 0 ? "," : "").Append('['); for (int i = 0; i < 4; i++) o.Append(Num(q[i])).Append(','); o.Append(q[4].ToString("0.##", CultureInfo.InvariantCulture)).Append(']'); } return o.Append("]}").ToString();
        }

        // ---- the same tile from other missions -----------------------------------------------------------------------
        // One tile as each kept mission drew it, turned onto the library's drawing: the lines within a few cells of the tile,
        // and the share of the library's lines that are there. cut "same": the mission's map has this very tile; "other": its
        // lines are there, found by a door they share, but the reader ended the tile somewhere else. pad: the pictures' rim, cells.
        const int Rim = 24, SameMost = 8; public static double Lies = 0.8;
        public static string PageSame(string lib, string tile) { return Same(lib, tile, true); }
        internal static string Same(string lib, string tile, bool pictures)
        {
            var l = File.Exists(lib) ? TileLib.From(File.ReadAllBytes(lib)) : new TileLib(); if (l == null) return null; var k = l.Tiles.Find(delegate(TileSheet t) { return t.Ref == tile; }); if (k == null) return ""; string cuts = CutsOf(lib);
            int w = k.W + 2 * Rim, h = k.H + 2 * Rim; var ground = new byte[w * h]; for (int y = 0; y < k.H; y++) for (int x = 0; x < k.W; x++) if (k.C[y * k.W + x] != 0) ground[(y + Rim) * w + x + Rim] = 1; var off = TrailWide.Away(ground, w, h);
            var o = new StringBuilder("{\"w\":").Append(w).Append(",\"h\":").Append(h).Append(",\"pad\":").Append(Rim).Append(",\"layers\":["); int n = 0;
            foreach (string id in Cuts(cuts))
            {
                if (n >= SameMost) break; var s = ReadCut(CutFile(cuts, id)); if (s == null) continue; var p = s.P; var far = TrailWide.Away(p.Wall, p.W, p.H); var at = new List<double[]>();   // { turn, x, y: map px of the tile's middle, 1: cut the same way, the room }
                foreach (var e in s.Refs)
                {
                    if (e.Value != tile) continue; double mx, my; var t = TileLib.Sample(p, e.Key, out mx, out my); if (t == null) continue; var f = TileMatch.Fit(k, t, null); if (f.Score < 0.5) continue;
                    double best = 0; double[] way = null; var ways = new List<TileFit> { f }; ways.AddRange(f.Also); foreach (var q in ways) { var v = new[] { q.Turn, mx + q.X, my + q.Y, 1, e.Key }; double z = Lie(k, p, far, v, 3); if (z > best + 0.01) { best = z; way = v; } } if (way != null) at.Add(way);
                }
                foreach (var d in Both(p)) foreach (var q in k.Doors) for (int half = 0; half < 2; half++)
                {
                    double u = d.Turn - q.Turn + 180 * half, r = u * Math.PI / 180, c = Math.Cos(r), sn = Math.Sin(r); var v = new[] { u, d.X - (c * q.X - sn * q.Y), d.Y - (sn * q.X + c * q.Y), 0, 0.0 }; if (at.Exists(delegate(double[] e) { return Math.Abs(e[1] - v[1]) < 12 && Math.Abs(e[2] - v[2]) < 12; }) || Lie(k, p, far, v, 41) < 0.5) continue;
                    double top = Lie(k, p, far, v, 5); for (double st = 3, tu = 2; st > 0.4; ) { double[] best = v; for (int m = 0; m < 27; m++) { var g = new[] { v[0] + (m / 9 - 1) * tu, v[1] + (m % 3 - 1) * st, v[2] + (m / 3 % 3 - 1) * st, 0, 0 }; double z = Lie(k, p, far, g, 5); if (z > top) { top = z; best = g; } } if (best == v) { st /= 2; tu /= 2; } else v = best; }
                    if (top >= Lies) { int x = (int)((v[1] - p.X0) * 2), y = (int)((v[2] - p.Y0) * 2); v[4] = (uint)x < (uint)p.W && (uint)y < (uint)p.H ? p.Room[y * p.W + x] : 0; at.Add(v); }
                }
                foreach (var v in at)
                {
                    if (n >= SameMost) break; var t = new TileSheet { W = w, H = h, V = new byte[w * h], C = new byte[w * h] }; double r = v[0] * Math.PI / 180, c = Math.Cos(r), sn = Math.Sin(r); int ox = (int)Math.Round((p.X0 - p.S.X0) * 2), oy = (int)Math.Round((p.Y0 - p.S.Y0) * 2);
                    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int i = y * w + x; if (off[i] > 12) continue; double dx = (x - w / 2.0) / 2, dy = (y - h / 2.0) / 2; int px = (int)Math.Round((c * dx - sn * dy + v[1] - p.S.X0) * 2), py = (int)Math.Round((sn * dx + c * dy + v[2] - p.S.Y0) * 2); if ((uint)px >= (uint)p.S.W || (uint)py >= (uint)p.S.H) continue; byte q = p.S.V[py * p.S.W + px]; if (q >= TrailWide.LineLow) { t.V[i] = q; t.C[i] = 1; } }
                    o.Append(n++ > 0 ? "," : "").Append("{\"map\":").Append(TileLib.Str(id)).Append(",\"place\":").Append(TileLib.Str(s.Place)).Append(",\"room\":").Append((int)v[4]).Append(",\"cut\":\"").Append(v[3] > 0 ? "same" : "other").Append("\",\"agree\":").Append(Lie(k, p, far, v, 3).ToString("0.##", CultureInfo.InvariantCulture)).Append(",\"picture\":\"data:image/png;base64,").Append(pictures ? Convert.ToBase64String(t.Png()) : "").Append("\"}");
                }
            }
            return o.Append("]}").ToString();
        }
        // The share of the tile's strong lines that a map has, the tile laid there by at (see PageSame).
        static double Lie(TileSheet k, TrailWide.Plan p, byte[] far, double[] at, int step)
        {
            double r = at[0] * Math.PI / 180, c = Math.Cos(r), s = Math.Sin(r); int n = 0, on = 0; for (int i = 0; i < k.V.Length; i += step) { if (k.C[i] == 0 || k.V[i] < 120) continue; n++; double dx = (i % k.W - k.W / 2.0) / 2, dy = (i / k.W - k.H / 2.0) / 2; int x = (int)Math.Round((c * dx - s * dy + at[1] - p.X0) * 2), y = (int)Math.Round((s * dx + c * dy + at[2] - p.Y0) * 2); if ((uint)x < (uint)p.W && (uint)y < (uint)p.H && far[y * p.W + x] <= 3) on++; } return n < 20 ? 0 : on / (double)n;
        }
    }
}
