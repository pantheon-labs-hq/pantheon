// (2026-12-22, plan 56b: the tile atlas) Learning Warframe's level tiles from the movement trail's stitched maps.
// EE.log names the tiles a level is made of but not where they are; the trail's map shows their outlines. Per level:
// - Cut: the ground the band reached (walls stop it) is split into rooms at the narrow door necks (a watershed on the
//   distance to the nearest wall, two basins kept apart only where they meet at a neck); a basin too small for a tile is a
//   passage, and a level cut into far more rooms than its list names is kept whole (no rooms rather than slivers);
// - Learn: rooms of every level are matched by shape (turned any way, overlap of their masks), and each group of
//   matching rooms is named from the tile lists of the levels it came from (the one name all of them share, the tile's
//   role from its doors breaking ties). A tileset whose levels have no lists is learned unnamed (Room 1, Room 2...).
// Offline only: run after a mission, at Idle, never while the game is running. TileSynth makes made-up levels for the
// tests (no real map is in the repository).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace Pantheon
{
    public class TileLevelInput
    {
        public string Id = "", Tileset = "";
        public int W, H;
        public byte[] Map;            // the stitched map's grey, W x H; outlines bright, unknown 0
        public float[] BandX, BandY;  // where the player went, in map pixels
        public string[] Tiles;        // EE.log's tile names for this level (null or empty: none known)
    }

    public class TileOptions
    {
        public int WallGrey = 96;     // a map pixel this bright or brighter is a wall
        public int Reach = 90;        // how far from the band the ground is taken (map px, through non-walls); to be tuned on real maps
        public double Neck = 0.6;     // two basins stay apart where they meet below this share of the smaller's peak
        public int MinPeak = 5;       // a basin whose peak is lower is never a room of its own
        public int MinArea = 150;     // a room smaller than this is not matched or named
        public int MinRoom = 5000;    // a basin smaller than this is not a room but a passage (2026-12-23, his first 13 maps: a real
                                      // tile is 5000 to 50000 map px, the slivers between gaps in the walls mostly under 1500)
        public double WholeOver = 2;  // a level cut into more than WholeOver x (and WholeAdd more than) the rooms its list names,
        public int WholeAdd = 4;      // or into more than WholeNoList with no list, is kept whole: no rooms, rather than slivers
        public int WholeNoList = 30;
        public double Same = 0.82;    // two rooms are one tile when their best overlap (IoU) is this or more (made-up maps: the same tile 0.86 and up, different tiles 0.75 at most)
        public int Turns = 72;        // turns tried when matching (every 5 degrees)
        public int MaxPoints = 1500;  // points of a room's mask used when matching
    }

    public class TileRoom
    {
        public int Level, Index, Area, Doors, Cluster = -1;
        public double Cx, Cy, Radius;
        public List<int> Next = new List<int>();   // rooms of the same level met at a door
        public List<int[]> DoorAt = new List<int[]>();
        public int[] Outline;                       // x, y pairs in the level's map pixels
        internal float[] Px, Py;                    // mask points, centred on the centroid
        internal bool[] Grid; internal int Gw, Gh; internal double Gx0, Gy0;   // mask, for lookups
    }

    public class TileCut
    {
        public int W, H;
        public int[] Label;   // room index per map pixel, -1 none
        public bool Whole;    // cut into far more rooms than the level holds: kept whole, without rooms
        public List<TileRoom> Rooms = new List<TileRoom>();
    }

    public class TileCluster
    {
        public int Id;
        public string Name;           // null: not named (yet)
        public List<string> Maybe = new List<string>();
        public List<TileRoom> Members = new List<TileRoom>();
        public Dictionary<int, int> Links = new Dictionary<int, int>();
        public int Doors;
    }

    public class TileAtlas
    {
        public List<TileLevelInput> Levels = new List<TileLevelInput>();
        public List<TileCut> Cuts = new List<TileCut>();
        public List<TileCluster> Clusters = new List<TileCluster>();
        public double CutMs, MatchMs;
        internal TileLearner.TileScratch Scratch;   // Cut's buffers, reused from one level to the next (Add), let go at Finish
    }

    public static class TileLearner
    {
        public static string RoleOf(string tile)
        {
            string t = tile ?? ""; int s = t.LastIndexOf('/'); if (s >= 0) t = t.Substring(s + 1);
            if (t.StartsWith("CapRoom") || (t.StartsWith("Cap") && t.Length > 3 && char.IsUpper(t[3]))) return "cap";
            if (t.StartsWith("ConStraight")) return "straight";
            if (t.StartsWith("ConJunction")) return "junction";
            return "";
        }

        static bool RoleFits(string role, int doors)
        {
            if (role == "cap") return doors == 1;
            if (role == "straight") return doors == 2;
            if (role == "junction") return doors >= 3;
            return true;
        }

        // ---------- cutting one level into rooms ----------
        // (2026-12-23) The cut as it was through 0.1.91, on whole-map int buffers (about 45 bytes a map pixel): kept as the
        // reference the checks compare Cut with, label for label, and used for a map too big for Cut's 2-byte buffers.
        public static TileCut CutReference(TileLevelInput lv, TileOptions o)
        {
            int w = lv.W, h = lv.H, n = w * h;
            var cut = new TileCut { W = w, H = h, Label = new int[n] };
            for (int i = 0; i < n; i++) cut.Label[i] = -1;
            if (lv.Map == null || lv.Map.Length < n || lv.BandX == null || lv.BandX.Length == 0) return cut;
            // The ground: pixels reached from the band through non-walls, at most Reach steps from it.
            var step = new int[n]; for (int i = 0; i < n; i++) step[i] = -1;
            var q = new Queue<int>();
            for (int k = 0; k < lv.BandX.Length; k++)
            {
                int x = (int)Math.Round(lv.BandX[k]), y = (int)Math.Round(lv.BandY[k]);
                if (x < 0 || y < 0 || x >= w || y >= h) continue;
                int i = y * w + x; if (step[i] >= 0 || lv.Map[i] >= o.WallGrey) continue;
                step[i] = 0; q.Enqueue(i);
            }
            while (q.Count > 0)
            {
                int i = q.Dequeue(), x = i % w, y = i / w, s = step[i] + 1; if (s > o.Reach) continue;
                if (x > 0) Visit(i - 1, s, lv.Map, o.WallGrey, step, q);
                if (x < w - 1) Visit(i + 1, s, lv.Map, o.WallGrey, step, q);
                if (y > 0) Visit(i - w, s, lv.Map, o.WallGrey, step, q);
                if (y < h - 1) Visit(i + w, s, lv.Map, o.WallGrey, step, q);
            }
            // Distance to the nearest pixel that is not ground (chamfer 3-4, in thirds of a pixel).
            var d = new int[n]; const int Big = 1 << 28;
            for (int i = 0; i < n; i++) d[i] = step[i] >= 0 ? Big : 0;
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
                {
                    int i = y * w + x; if (d[i] == 0) continue; int v = d[i];
                    v = Math.Min(v, x > 0 ? d[i - 1] + 3 : 3); v = Math.Min(v, y > 0 ? d[i - w] + 3 : 3);
                    v = Math.Min(v, x > 0 && y > 0 ? d[i - w - 1] + 4 : 4); v = Math.Min(v, x < w - 1 && y > 0 ? d[i - w + 1] + 4 : 4);
                    d[i] = v;
                }
            for (int y = h - 1; y >= 0; y--) for (int x = w - 1; x >= 0; x--)
                {
                    int i = y * w + x; if (d[i] == 0) continue; int v = d[i];
                    v = Math.Min(v, x < w - 1 ? d[i + 1] + 3 : 3); v = Math.Min(v, y < h - 1 ? d[i + w] + 3 : 3);
                    v = Math.Min(v, x < w - 1 && y < h - 1 ? d[i + w + 1] + 4 : 4); v = Math.Min(v, x > 0 && y < h - 1 ? d[i + w - 1] + 4 : 4);
                    d[i] = v;
                }
            // Watershed from the highest distance down: a pixel joins the basin beside it; where two basins meet, they
            // become one unless they meet at a neck (much narrower than the smaller one's widest part).
            var order = new List<int>(); for (int i = 0; i < n; i++) if (d[i] > 0) order.Add(i);
            order.Sort((a, b) => d[b].CompareTo(d[a]));
            var parent = new List<int>(); var peak = new List<int>(); var basinOf = new int[n];
            for (int i = 0; i < n; i++) basinOf[i] = -1;
            var necks = new Dictionary<long, int[]>();   // basin pair -> { x, y, level } of their highest meeting point
            var around = new int[4];
            foreach (int i in order)
            {
                int x = i % w, y = i / w, c = 0;
                if (x > 0 && basinOf[i - 1] >= 0) around[c++] = Find(parent, basinOf[i - 1]);
                if (x < w - 1 && basinOf[i + 1] >= 0) around[c++] = Find(parent, basinOf[i + 1]);
                if (y > 0 && basinOf[i - w] >= 0) around[c++] = Find(parent, basinOf[i - w]);
                if (y < h - 1 && basinOf[i + w] >= 0) around[c++] = Find(parent, basinOf[i + w]);
                if (c == 0) { basinOf[i] = parent.Count; parent.Add(parent.Count); peak.Add(d[i]); continue; }
                int best = around[0];
                for (int k = 1; k < c; k++) if (peak[around[k]] > peak[best]) best = around[k];
                basinOf[i] = best;
                for (int k = 0; k < c; k++)
                {
                    int a = Find(parent, around[k]), b = Find(parent, best); if (a == b) continue;
                    int low = Math.Min(peak[a], peak[b]);
                    // A narrow basin (a passage between tiles) is never merged: it stays a passage, and the rooms on
                    // its two sides become each other's neighbours below.
                    bool neck = low < o.MinPeak * 3 || d[i] < o.Neck * low;
                    if (!neck) { if (peak[a] > peak[b]) { parent[b] = a; } else { parent[a] = b; } best = Find(parent, best); }
                    else
                    {
                        long key = a < b ? ((long)a << 32) | (uint)b : ((long)b << 32) | (uint)a;
                        if (!necks.ContainsKey(key)) necks[key] = new int[] { x, y, d[i] };
                    }
                }
            }
            // Rooms: the roots of the basins wide and big enough; the others are passages (no room).
            var rootArea = new Dictionary<int, int>();
            for (int i = 0; i < n; i++) { if (basinOf[i] < 0) continue; int r = Find(parent, basinOf[i]); int v; rootArea.TryGetValue(r, out v); rootArea[r] = v + 1; }
            var roomOf = new Dictionary<int, int>(); var area = new List<int>();
            for (int i = 0; i < n; i++)
            {
                if (basinOf[i] < 0) continue; int r = Find(parent, basinOf[i]); if (peak[r] < o.MinPeak * 3 || rootArea[r] < o.MinRoom) continue; int ri;
                if (!roomOf.TryGetValue(r, out ri)) { ri = area.Count; roomOf[r] = ri; area.Add(0); }
                cut.Label[i] = ri; area[ri]++;
            }
            for (int ri = 0; ri < area.Count; ri++) cut.Rooms.Add(new TileRoom { Index = ri, Area = area[ri] });
            // Doors: two rooms that meet, or that meet the same passage (a chain of passages counts as one).
            var touch = new Dictionary<int, List<int[]>>();   // basin root -> { other root, x, y }
            foreach (var kv in necks)
            {
                int a = Find(parent, (int)(kv.Key >> 32)), b = Find(parent, (int)(kv.Key & 0xffffffff)); if (a == b) continue;
                if (!touch.ContainsKey(a)) touch[a] = new List<int[]>(); if (!touch.ContainsKey(b)) touch[b] = new List<int[]>();
                touch[a].Add(new[] { b, kv.Value[0], kv.Value[1] }); touch[b].Add(new[] { a, kv.Value[0], kv.Value[1] });
            }
            foreach (var kv in touch)
            {
                int ra; if (!roomOf.TryGetValue(kv.Key, out ra)) continue;
                var seen = new HashSet<int> { kv.Key }; var walk = new Stack<int[]>(); foreach (var e in kv.Value) walk.Push(e);
                while (walk.Count > 0)
                {
                    var e = walk.Pop(); if (!seen.Add(e[0])) continue; int rb;
                    if (roomOf.TryGetValue(e[0], out rb)) { if (rb != ra && !cut.Rooms[ra].Next.Contains(rb)) { cut.Rooms[ra].Next.Add(rb); cut.Rooms[ra].DoorAt.Add(new[] { e[1], e[2] }); } continue; }
                    List<int[]> more; if (touch.TryGetValue(e[0], out more)) foreach (var f in more) walk.Push(f);
                }
            }
            foreach (var r in cut.Rooms) { r.Doors = r.Next.Count; Describe(cut, r, o); }
            return cut;
        }

        // (2026-12-23, the tiles peak) The same cut, label for label, in far less memory (one 6144 px level took 1.7 GB):
        // - only the box the band can reach is cut (the band's bounds and Reach around them: the ground never leaves it);
        // - one int buffer holds the reach steps and then the basins, one 2-byte buffer the distances and then the room
        //   labels (each is dead before the other begins); the sorted ground is a list of exactly its size;
        // - the rooms' sums and bounds are gathered in one pass (each room's pixels in the same order as before);
        // - the per-pixel labels of the whole map (4 bytes a pixel) are made only when asked for (the checks);
        // - Add reuses the buffers from one level to the next, and Finish lets them go.
        // About 7 bytes a pixel of the box and 4 more a pixel of ground, against about 45 a pixel of the whole map.
        public static TileCut Cut(TileLevelInput lv, TileOptions o) { return CutIn(lv, o, true, null); }

        internal class TileScratch { internal int[] A; internal ushort[] B; internal List<int> Order; }

        static TileCut CutIn(TileLevelInput lv, TileOptions o, bool wantLabel, TileScratch sc)
        {
            int w = lv.W, h = lv.H;
            var cut = new TileCut { W = w, H = h };
            bool usable = lv.Map != null && lv.Map.Length >= (long)w * h && lv.BandX != null && lv.BandX.Length > 0;
            int x0 = int.MaxValue, y0 = int.MaxValue, x1 = -1, y1 = -1;
            if (usable)
                for (int k = 0; k < lv.BandX.Length; k++)
                {
                    int x = (int)Math.Round(lv.BandX[k]), y = (int)Math.Round(lv.BandY[k]);
                    if (x < 0 || y < 0 || x >= w || y >= h) continue;
                    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
                }
            if (!usable || x1 < 0) { if (wantLabel) { cut.Label = new int[w * h]; for (int i = 0; i < cut.Label.Length; i++) cut.Label[i] = -1; } return cut; }
            int reach = Math.Max(0, o.Reach);
            x0 = Math.Max(0, x0 - reach); y0 = Math.Max(0, y0 - reach); x1 = Math.Min(w - 1, x1 + reach); y1 = Math.Min(h - 1, y1 + reach);
            int cw = x1 - x0 + 1, ch = y1 - y0 + 1;
            // The 2-byte buffer holds a distance up to 3 x the box's shorter side, and a room's number: past those, the reference.
            if (Math.Min(cw, ch) > 21000 || (long)cw * ch / Math.Max(1, o.MinRoom) >= 65000)
            {
                var r0 = CutReference(lv, o); if (!wantLabel) r0.Label = null; return r0;
            }
            int cn = cw * ch;
            int[] a = sc != null && sc.A != null && sc.A.Length >= cn ? sc.A : new int[cn];
            ushort[] b = sc != null && sc.B != null && sc.B.Length >= cn ? sc.B : new ushort[cn];
            List<int> order = sc != null && sc.Order != null ? sc.Order : new List<int>();
            if (sc != null) { sc.A = a; sc.B = b; sc.Order = order; }
            byte[] map = lv.Map; int wall = o.WallGrey;
            // The ground: pixels reached from the band through non-walls, at most Reach steps from it (a: the steps).
            for (int i = 0; i < cn; i++) a[i] = -1;
            var q = new Queue<int>();
            for (int k = 0; k < lv.BandX.Length; k++)
            {
                int x = (int)Math.Round(lv.BandX[k]), y = (int)Math.Round(lv.BandY[k]);
                if (x < 0 || y < 0 || x >= w || y >= h) continue;
                int i = (y - y0) * cw + (x - x0); if (a[i] >= 0 || map[y * w + x] >= wall) continue;
                a[i] = 0; q.Enqueue(i);
            }
            while (q.Count > 0)
            {
                int i = q.Dequeue(), x = i % cw, y = i / cw, s = a[i] + 1; if (s > o.Reach) continue;
                int m = (y + y0) * w + (x + x0);
                if (x > 0 && a[i - 1] < 0 && map[m - 1] < wall) { a[i - 1] = s; q.Enqueue(i - 1); }
                if (x < cw - 1 && a[i + 1] < 0 && map[m + 1] < wall) { a[i + 1] = s; q.Enqueue(i + 1); }
                if (y > 0 && a[i - cw] < 0 && map[m - w] < wall) { a[i - cw] = s; q.Enqueue(i - cw); }
                if (y < ch - 1 && a[i + cw] < 0 && map[m + w] < wall) { a[i + cw] = s; q.Enqueue(i + cw); }
            }
            q = null;
            // (2026-12-23) Learning (no labels asked for) lets the map go here: nothing after the reach search reads it.
            if (!wantLabel) { lv.Map = null; map = null; }
            // Distance to the nearest pixel that is not ground (chamfer 3-4, in thirds of a pixel; b: the distances).
            const int Big = 65535; int ground = 0;
            for (int i = 0; i < cn; i++) { if (a[i] >= 0) { b[i] = Big; ground++; } else b[i] = 0; }
            for (int y = 0; y < ch; y++) for (int x = 0; x < cw; x++)
                {
                    int i = y * cw + x; if (b[i] == 0) continue; int v = b[i];
                    v = Math.Min(v, x > 0 ? b[i - 1] + 3 : 3); v = Math.Min(v, y > 0 ? b[i - cw] + 3 : 3);
                    v = Math.Min(v, x > 0 && y > 0 ? b[i - cw - 1] + 4 : 4); v = Math.Min(v, x < cw - 1 && y > 0 ? b[i - cw + 1] + 4 : 4);
                    b[i] = (ushort)v;
                }
            for (int y = ch - 1; y >= 0; y--) for (int x = cw - 1; x >= 0; x--)
                {
                    int i = y * cw + x; if (b[i] == 0) continue; int v = b[i];
                    v = Math.Min(v, x < cw - 1 ? b[i + 1] + 3 : 3); v = Math.Min(v, y < ch - 1 ? b[i + cw] + 3 : 3);
                    v = Math.Min(v, x < cw - 1 && y < ch - 1 ? b[i + cw + 1] + 4 : 4); v = Math.Min(v, x > 0 && y < ch - 1 ? b[i + cw - 1] + 4 : 4);
                    b[i] = (ushort)v;
                }
            // Watershed from the highest distance down (as CutReference; a: the basins). The ground in the same order and
            // sorted by the same comparison, so pixels of equal distance are taken in the same order as there.
            order.Clear(); if (order.Capacity < ground) order.Capacity = ground;
            for (int i = 0; i < cn; i++) if (b[i] > 0) order.Add(i);
            order.Sort((p1, p2) => b[p2].CompareTo(b[p1]));
            var parent = new List<int>(); var peak = new List<int>(); int[] basinOf = a;
            for (int i = 0; i < cn; i++) basinOf[i] = -1;
            var necks = new Dictionary<long, int[]>();
            var around = new int[4];
            foreach (int i in order)
            {
                int x = i % cw, y = i / cw, c = 0, di = b[i];
                if (x > 0 && basinOf[i - 1] >= 0) around[c++] = Find(parent, basinOf[i - 1]);
                if (x < cw - 1 && basinOf[i + 1] >= 0) around[c++] = Find(parent, basinOf[i + 1]);
                if (y > 0 && basinOf[i - cw] >= 0) around[c++] = Find(parent, basinOf[i - cw]);
                if (y < ch - 1 && basinOf[i + cw] >= 0) around[c++] = Find(parent, basinOf[i + cw]);
                if (c == 0) { basinOf[i] = parent.Count; parent.Add(parent.Count); peak.Add(di); continue; }
                int best = around[0];
                for (int k = 1; k < c; k++) if (peak[around[k]] > peak[best]) best = around[k];
                basinOf[i] = best;
                for (int k = 0; k < c; k++)
                {
                    int ra = Find(parent, around[k]), rb = Find(parent, best); if (ra == rb) continue;
                    int low = Math.Min(peak[ra], peak[rb]);
                    bool neck = low < o.MinPeak * 3 || di < o.Neck * low;
                    if (!neck) { if (peak[ra] > peak[rb]) { parent[rb] = ra; } else { parent[ra] = rb; } best = Find(parent, best); }
                    else
                    {
                        long key = ra < rb ? ((long)ra << 32) | (uint)rb : ((long)rb << 32) | (uint)ra;
                        if (!necks.ContainsKey(key)) necks[key] = new int[] { x + x0, y + y0, di };
                    }
                }
            }
            order.Clear();
            // Rooms (b: the room's number + 1, 0 none).
            var rootArea = new Dictionary<int, int>();
            for (int i = 0; i < cn; i++) { if (basinOf[i] < 0) continue; int r = Find(parent, basinOf[i]); int v; rootArea.TryGetValue(r, out v); rootArea[r] = v + 1; }
            var roomOf = new Dictionary<int, int>(); var area = new List<int>();
            for (int i = 0; i < cn; i++)
            {
                b[i] = 0;
                if (basinOf[i] < 0) continue; int r = Find(parent, basinOf[i]); if (peak[r] < o.MinPeak * 3 || rootArea[r] < o.MinRoom) continue; int ri;
                if (!roomOf.TryGetValue(r, out ri)) { ri = area.Count; roomOf[r] = ri; area.Add(0); }
                b[i] = (ushort)(ri + 1); area[ri]++;
            }
            for (int ri = 0; ri < area.Count; ri++) cut.Rooms.Add(new TileRoom { Index = ri, Area = area[ri] });
            // Doors: two rooms that meet, or that meet the same passage (a chain of passages counts as one).
            var touch = new Dictionary<int, List<int[]>>();
            foreach (var kv in necks)
            {
                int ra = Find(parent, (int)(kv.Key >> 32)), rb = Find(parent, (int)(kv.Key & 0xffffffff)); if (ra == rb) continue;
                if (!touch.ContainsKey(ra)) touch[ra] = new List<int[]>(); if (!touch.ContainsKey(rb)) touch[rb] = new List<int[]>();
                touch[ra].Add(new[] { rb, kv.Value[0], kv.Value[1] }); touch[rb].Add(new[] { ra, kv.Value[0], kv.Value[1] });
            }
            foreach (var kv in touch)
            {
                int ra; if (!roomOf.TryGetValue(kv.Key, out ra)) continue;
                var seen = new HashSet<int> { kv.Key }; var walk = new Stack<int[]>(); foreach (var e in kv.Value) walk.Push(e);
                while (walk.Count > 0)
                {
                    var e = walk.Pop(); if (!seen.Add(e[0])) continue; int rb;
                    if (roomOf.TryGetValue(e[0], out rb)) { if (rb != ra && !cut.Rooms[ra].Next.Contains(rb)) { cut.Rooms[ra].Next.Add(rb); cut.Rooms[ra].DoorAt.Add(new[] { e[1], e[2] }); } continue; }
                    List<int[]> more; if (touch.TryGetValue(e[0], out more)) foreach (var f in more) walk.Push(f);
                }
            }
            // Each room's centroid, radius, mask and outline: the sums and bounds of all rooms in one pass.
            int nr = cut.Rooms.Count;
            var sx = new double[nr]; var sy = new double[nr]; var mnX = new int[nr]; var mnY = new int[nr]; var mxX = new int[nr]; var mxY = new int[nr];
            for (int r = 0; r < nr; r++) { mnX[r] = w; mnY[r] = h; mxX[r] = -1; mxY[r] = -1; }
            for (int i = 0; i < cn; i++)
            {
                int r = b[i] - 1; if (r < 0) continue; int x = i % cw + x0, y = i / cw + y0; sx[r] += x; sy[r] += y;
                if (x < mnX[r]) mnX[r] = x; if (x > mxX[r]) mxX[r] = x; if (y < mnY[r]) mnY[r] = y; if (y > mxY[r]) mxY[r] = y;
            }
            foreach (var r in cut.Rooms)
            {
                r.Doors = r.Next.Count; if (r.Area == 0) continue; int id = r.Index + 1;
                int minX = mnX[r.Index], minY = mnY[r.Index], maxX = mxX[r.Index], maxY = mxY[r.Index];
                r.Cx = sx[r.Index] / r.Area; r.Cy = sy[r.Index] / r.Area;
                int every = Math.Max(1, (int)Math.Ceiling(Math.Sqrt((double)r.Area / o.MaxPoints)));
                var px = new List<float>(); var py = new List<float>(); double rad = 0;
                r.Gw = maxX - minX + 1; r.Gh = maxY - minY + 1; r.Gx0 = minX - r.Cx; r.Gy0 = minY - r.Cy; r.Grid = new bool[r.Gw * r.Gh];
                for (int y = minY; y <= maxY; y++) for (int x = minX; x <= maxX; x++)
                    {
                        if (b[(y - y0) * cw + (x - x0)] != id) continue;
                        r.Grid[(y - minY) * r.Gw + (x - minX)] = true;
                        double dx = x - r.Cx, dy = y - r.Cy; rad = Math.Max(rad, Math.Sqrt(dx * dx + dy * dy));
                        if ((x - minX) % every == 0 && (y - minY) % every == 0) { px.Add((float)dx); py.Add((float)dy); }
                    }
                r.Px = px.ToArray(); r.Py = py.ToArray(); r.Radius = rad;
                r.Outline = TraceBox(b, cw, ch, x0, y0, id, minX, minY, maxX, maxY);
            }
            if (wantLabel)
            {
                cut.Label = new int[w * h]; for (int i = 0; i < cut.Label.Length; i++) cut.Label[i] = -1;
                for (int y = 0; y < ch; y++) for (int x = 0; x < cw; x++) { int v = b[y * cw + x]; if (v > 0) cut.Label[(y + y0) * w + x + x0] = v - 1; }
            }
            return cut;
        }

        // Trace over the box's labels (room number + 1); the points in the map's pixels, as Trace gives them.
        static int[] TraceBox(ushort[] lab, int cw, int ch, int x0, int y0, int id, int minX, int minY, int maxX, int maxY)
        {
            int sx = -1, sy = -1;
            for (int y = minY; y <= maxY && sx < 0; y++) for (int x = minX; x <= maxX; x++) if (lab[(y - y0) * cw + (x - x0)] == id) { sx = x; sy = y; break; }
            if (sx < 0) return new int[0];
            int[] dx = { 1, 1, 0, -1, -1, -1, 0, 1 }, dy = { 0, 1, 1, 1, 0, -1, -1, -1 };
            var pts = new List<int[]>(); int cx = sx, cy = sy, dir = 7, guard = 4 * (maxX - minX + maxY - minY + 4) + 16;
            do
            {
                pts.Add(new[] { cx, cy }); bool moved = false;
                for (int k = 0; k < 8; k++)
                {
                    int nd = (dir + 6 + k) % 8, nx = cx + dx[nd], ny = cy + dy[nd];
                    if (nx >= x0 && ny >= y0 && nx < x0 + cw && ny < y0 + ch && lab[(ny - y0) * cw + (nx - x0)] == id) { cx = nx; cy = ny; dir = nd; moved = true; break; }
                }
                if (!moved) break;
            } while ((cx != sx || cy != sy) && pts.Count < guard);
            var keep = Simplify(pts, 1.5); var o = new int[keep.Count * 2];
            for (int i = 0; i < keep.Count; i++) { o[2 * i] = keep[i][0]; o[2 * i + 1] = keep[i][1]; }
            return o;
        }

        // (2026-12-23) A locked picture's rows as grey bytes, a row at a time (no copy of the whole picture): 1 byte a pixel
        // through lut (an 8-bit picture's palette, the brightest of its R, G, B), or 3 (24-bit, the brightest of the three).
        public static byte[] GreyOfScan(IntPtr scan0, int stride, int w, int h, int bytes, byte[] lut)
        {
            var g = new byte[w * h]; var row = new byte[Math.Abs(stride)];
            for (int y = 0; y < h; y++)
            {
                System.Runtime.InteropServices.Marshal.Copy(new IntPtr(scan0.ToInt64() + (long)y * stride), row, 0, row.Length);
                int o = y * w;
                if (bytes == 1) for (int x = 0; x < w; x++) g[o + x] = lut[row[x]];
                else for (int x = 0; x < w; x++) { int i = 3 * x; g[o + x] = Math.Max(Math.Max(row[i], row[i + 1]), row[i + 2]); }
            }
            return g;
        }
        // (2026-12-23, the checks) Where two cuts of one level differ ("" when they are the same): the labels pixel for pixel,
        // and each room's area, doors, neighbours, door points, centre, radius, outline, mask and mask points.
        public static string SameCut(TileCut a, TileCut b)
        {
            if (a.W != b.W || a.H != b.H) return "size";
            if ((a.Label == null) != (b.Label == null)) return "labels kept";
            if (a.Label != null) { if (a.Label.Length != b.Label.Length) return "labels"; for (int i = 0; i < a.Label.Length; i++) if (a.Label[i] != b.Label[i]) return "label at " + (i % a.W) + "," + (i / a.W); }
            if (a.Rooms.Count != b.Rooms.Count) return "rooms " + a.Rooms.Count + " and " + b.Rooms.Count;
            for (int k = 0; k < a.Rooms.Count; k++)
            {
                TileRoom p = a.Rooms[k], q = b.Rooms[k]; string at = "room " + k + ": ";
                if (p.Index != q.Index || p.Area != q.Area || p.Doors != q.Doors) return at + "area or doors";
                if (p.Cx != q.Cx || p.Cy != q.Cy || p.Radius != q.Radius) return at + "centre or radius";
                if (string.Join(",", p.Next) != string.Join(",", q.Next)) return at + "neighbours";
                if (p.DoorAt.Count != q.DoorAt.Count) return at + "door points"; for (int i = 0; i < p.DoorAt.Count; i++) if (p.DoorAt[i][0] != q.DoorAt[i][0] || p.DoorAt[i][1] != q.DoorAt[i][1]) return at + "door points";
                if (!SameInts(p.Outline, q.Outline)) return at + "outline";
                if (p.Gw != q.Gw || p.Gh != q.Gh || p.Gx0 != q.Gx0 || p.Gy0 != q.Gy0 || (p.Grid == null) != (q.Grid == null)) return at + "mask box";
                if (p.Grid != null) for (int i = 0; i < p.Grid.Length; i++) if (p.Grid[i] != q.Grid[i]) return at + "mask";
                if ((p.Px == null) != (q.Px == null) || (p.Px != null && p.Px.Length != q.Px.Length)) return at + "mask points";
                if (p.Px != null) for (int i = 0; i < p.Px.Length; i++) if (p.Px[i] != q.Px[i] || p.Py[i] != q.Py[i]) return at + "mask points";
            }
            return "";
        }
        static bool SameInts(int[] a, int[] b)
        {
            if (a == null || b == null) return a == b; if (a.Length != b.Length) return false;
            for (int i = 0; i < a.Length; i++) if (a[i] != b[i]) return false; return true;
        }
        static void Visit(int j, int s, byte[] map, int wall, int[] step, Queue<int> q)
        {
            if (step[j] >= 0 || map[j] >= wall) return; step[j] = s; q.Enqueue(j);
        }

        // Whether a level was cut into far more rooms than it holds (its list's count, or a fixed most without one).
        public static bool TooMany(int rooms, string[] tiles, TileOptions o)
        {
            int listed = tiles == null ? 0 : tiles.Length;
            return listed > 0 ? rooms > Math.Max(o.WholeOver * listed, listed + o.WholeAdd) : rooms > o.WholeNoList;
        }

        static int Find(List<int> p, int a) { while (p[a] != a) { p[a] = p[p[a]]; a = p[a]; } return a; }

        // A room's centroid, radius, mask points (centred) and outline.
        static void Describe(TileCut cut, TileRoom r, TileOptions o)
        {
            int w = cut.W, h = cut.H; double sx = 0, sy = 0; int minX = w, minY = h, maxX = -1, maxY = -1;
            for (int i = 0; i < cut.Label.Length; i++)
            {
                if (cut.Label[i] != r.Index) continue; int x = i % w, y = i / w; sx += x; sy += y;
                if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
            }
            if (r.Area == 0) return;
            r.Cx = sx / r.Area; r.Cy = sy / r.Area;
            int every = Math.Max(1, (int)Math.Ceiling(Math.Sqrt((double)r.Area / o.MaxPoints)));
            var px = new List<float>(); var py = new List<float>(); double rad = 0;
            r.Gw = maxX - minX + 1; r.Gh = maxY - minY + 1; r.Gx0 = minX - r.Cx; r.Gy0 = minY - r.Cy; r.Grid = new bool[r.Gw * r.Gh];
            for (int y = minY; y <= maxY; y++) for (int x = minX; x <= maxX; x++)
                {
                    if (cut.Label[y * w + x] != r.Index) continue;
                    r.Grid[(y - minY) * r.Gw + (x - minX)] = true;
                    double dx = x - r.Cx, dy = y - r.Cy; rad = Math.Max(rad, Math.Sqrt(dx * dx + dy * dy));
                    if ((x - minX) % every == 0 && (y - minY) % every == 0) { px.Add((float)dx); py.Add((float)dy); }
                }
            r.Px = px.ToArray(); r.Py = py.ToArray(); r.Radius = rad;
            r.Outline = Trace(cut.Label, w, h, r.Index, minX, minY, maxX, maxY);
        }

        // The room's outer boundary (Moore neighbour tracing), simplified (Douglas-Peucker, 1.5 px).
        static int[] Trace(int[] label, int w, int h, int id, int minX, int minY, int maxX, int maxY)
        {
            int sx = -1, sy = -1;
            for (int y = minY; y <= maxY && sx < 0; y++) for (int x = minX; x <= maxX; x++) if (label[y * w + x] == id) { sx = x; sy = y; break; }
            if (sx < 0) return new int[0];
            int[] dx = { 1, 1, 0, -1, -1, -1, 0, 1 }, dy = { 0, 1, 1, 1, 0, -1, -1, -1 };
            var pts = new List<int[]>(); int cx = sx, cy = sy, dir = 7, guard = 4 * (maxX - minX + maxY - minY + 4) + 16;
            do
            {
                pts.Add(new[] { cx, cy }); bool moved = false;
                for (int k = 0; k < 8; k++)
                {
                    int nd = (dir + 6 + k) % 8, nx = cx + dx[nd], ny = cy + dy[nd];
                    if (nx >= 0 && ny >= 0 && nx < w && ny < h && label[ny * w + nx] == id) { cx = nx; cy = ny; dir = nd; moved = true; break; }
                }
                if (!moved) break;
            } while ((cx != sx || cy != sy) && pts.Count < guard);
            var keep = Simplify(pts, 1.5); var o = new int[keep.Count * 2];
            for (int i = 0; i < keep.Count; i++) { o[2 * i] = keep[i][0]; o[2 * i + 1] = keep[i][1]; }
            return o;
        }

        static List<int[]> Simplify(List<int[]> p, double tol)
        {
            if (p.Count < 4) return p;
            var keep = new bool[p.Count]; keep[0] = keep[p.Count - 1] = true; var st = new Stack<int[]>(); st.Push(new[] { 0, p.Count - 1 });
            while (st.Count > 0)
            {
                var s = st.Pop(); int a = s[0], b = s[1]; double best = -1; int at = -1;
                double ax = p[a][0], ay = p[a][1], bx = p[b][0], by = p[b][1], len = Math.Sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
                for (int i = a + 1; i < b; i++)
                {
                    double dd = len < 1e-9 ? Math.Sqrt((p[i][0] - ax) * (p[i][0] - ax) + (p[i][1] - ay) * (p[i][1] - ay)) : Math.Abs((bx - ax) * (ay - p[i][1]) - (ax - p[i][0]) * (by - ay)) / len;
                    if (dd > best) { best = dd; at = i; }
                }
                if (best > tol && at > 0) { keep[at] = true; st.Push(new[] { a, at }); st.Push(new[] { at, b }); }
            }
            var o = new List<int[]>(); for (int i = 0; i < p.Count; i++) if (keep[i]) o.Add(p[i]); return o;
        }

        // ---------- matching rooms by shape ----------
        // The best overlap (IoU) of two rooms' masks, centroids together, b turned any of o.Turns ways; turn out (radians).
        public static double Overlap(TileRoom a, TileRoom b, TileOptions o, out double turn)
        {
            turn = 0; if (a.Px == null || b.Grid == null || a.Px.Length == 0) return 0;
            double ra = Math.Min(a.Area, b.Area), rb = Math.Max(a.Area, b.Area); if (ra < 0.75 * rb) return 0;
            if (Math.Abs(a.Radius - b.Radius) > 0.2 * Math.Max(a.Radius, b.Radius) + 3) return 0;
            double best = 0; double scale = (double)a.Area / a.Px.Length;
            for (int t = 0; t < o.Turns; t++)
            {
                double ang = 2 * Math.PI * t / o.Turns, c = Math.Cos(ang), s = Math.Sin(ang); int hit = 0;
                for (int k = 0; k < a.Px.Length; k++)
                {
                    double x = c * a.Px[k] - s * a.Py[k] - b.Gx0, y = s * a.Px[k] + c * a.Py[k] - b.Gy0;
                    int gx = (int)Math.Round(x), gy = (int)Math.Round(y);
                    if (gx >= 0 && gy >= 0 && gx < b.Gw && gy < b.Gh && b.Grid[gy * b.Gw + gx]) hit++;
                }
                double inter = hit * scale, iou = inter / (a.Area + b.Area - inter);
                if (iou > best) { best = iou; turn = ang; }
            }
            return best;
        }

        public static TileAtlas Learn(IList<TileLevelInput> levels, TileOptions o)
        {
            var at = new TileAtlas();
            for (int li = 0; li < levels.Count; li++) Add(at, levels[li], o, true);
            return Finish(at, o);
        }

        // (2026-12-23, review 0.1.92 #5) One level at a time: Add cuts a level into the atlas; with keep false it then lets go
        // of the level's map and of the cut's per-pixel labels (4 bytes a pixel; only GroupAt reads them, in tests), so the
        // helper holds one level's pictures at a time, not every kept level's. Finish groups and names the rooms.
        public static TileAtlas Begin() { return new TileAtlas(); }
        public static void Add(TileAtlas at, TileLevelInput lv, TileOptions o, bool keep)
        {
            var sw = System.Diagnostics.Stopwatch.StartNew(); int li = at.Levels.Count;
            if (at.Scratch == null) at.Scratch = new TileScratch();
            var c = CutIn(lv, o, keep, at.Scratch); foreach (var r in c.Rooms) r.Level = li;
            if (TooMany(c.Rooms.Count, lv.Tiles, o)) { c.Whole = true; c.Rooms.Clear(); if (c.Label != null) for (int i = 0; i < c.Label.Length; i++) c.Label[i] = -1; }
            if (!keep) { lv.Map = null; c.Label = null; }
            at.Levels.Add(lv); at.Cuts.Add(c);
            // (2026-12-23) After a large level (over 3000 px a side), one collection, so its picture and buffers' garbage is gone
            // before the next level is read (learning runs with the game closed; small levels do not pay for it).
            if (!keep && Math.Max(lv.W, lv.H) > 3000) GC.Collect();
            at.CutMs += sw.Elapsed.TotalMilliseconds;
        }
        public static TileAtlas Finish(TileAtlas at, TileOptions o)
        {
            var sw = System.Diagnostics.Stopwatch.StartNew(); at.Scratch = null;
            // Group rooms by tileset, biggest first; each joins the group whose first room it overlaps best (if enough).
            var bySet = new Dictionary<string, List<TileRoom>>();
            foreach (var c in at.Cuts) foreach (var r in c.Rooms)
                {
                    if (r.Area < o.MinArea) continue; string set = at.Levels[r.Level].Tileset ?? "";
                    if (!bySet.ContainsKey(set)) bySet[set] = new List<TileRoom>(); bySet[set].Add(r);
                }
            foreach (var kv in bySet)
            {
                var rooms = kv.Value; rooms.Sort((p, q) => q.Area.CompareTo(p.Area));
                var mine = new List<TileCluster>();
                foreach (var r in rooms)
                {
                    TileCluster join = null; double best = o.Same;
                    foreach (var cl in mine) { double turn; double v = Overlap(r, cl.Members[0], o, out turn); if (v >= best) { best = v; join = cl; } }
                    if (join == null) { join = new TileCluster { Id = at.Clusters.Count }; at.Clusters.Add(join); mine.Add(join); }
                    join.Members.Add(r); r.Cluster = join.Id;
                }
            }
            foreach (var cl in at.Clusters)
            {
                var dc = new Dictionary<int, int>(); foreach (var m in cl.Members) { int v; dc.TryGetValue(m.Doors, out v); dc[m.Doors] = v + 1; }
                int bestN = -1; foreach (var p in dc) if (p.Value > bestN) { bestN = p.Value; cl.Doors = p.Key; }
                foreach (var m in cl.Members)
                    foreach (int nb in m.Next)
                    {
                        int other = at.Cuts[m.Level].Rooms[nb].Cluster; if (other < 0) continue; int v; cl.Links.TryGetValue(other, out v); cl.Links[other] = v + 1;
                    }
            }
            Name(at);
            at.MatchMs = sw.Elapsed.TotalMilliseconds;
            return at;
        }

        // Names. A group's candidates are the tiles listed by at least Agree of its levels (EE.log can miss a tile, or a
        // level can hold a tile the walk never reached). Each candidate is scored by how well the levels that list it (in
        // that tileset) match the levels the group was seen in (Jaccard): a tile and its group come and go together.
        // The best pairs are given first, each tile and group once; a pair is given only when the group's next best
        // candidate scores clearly less (Margin), or, failing that, when the role from the doors leaves one candidate.
        // What stays unnamed keeps its candidates as Maybe.
        public static double Agree = 0.8;
        public static double Margin = 0.08;
        static void Name(TileAtlas at)
        {
            var levelsOfTile = new Dictionary<string, HashSet<int>>();   // tileset|tile -> levels listing it
            for (int li = 0; li < at.Levels.Count; li++)
            {
                var tl = at.Levels[li].Tiles; if (tl == null) continue;
                foreach (var t in tl) { string k = at.Levels[li].Tileset + "|" + t; HashSet<int> s; if (!levelsOfTile.TryGetValue(k, out s)) levelsOfTile[k] = s = new HashSet<int>(); s.Add(li); }
            }
            var score = new Dictionary<int, Dictionary<string, double>>();
            foreach (var cl in at.Clusters)
            {
                var seen = new HashSet<int>(); foreach (var m in cl.Members) seen.Add(m.Level);
                var listedLevels = new HashSet<int>(); var count = new Dictionary<string, int>(); string set = null;
                foreach (int li in seen)
                {
                    var tl = at.Levels[li].Tiles; if (tl == null || tl.Length == 0) continue; listedLevels.Add(li); set = at.Levels[li].Tileset;
                    foreach (var t in new HashSet<string>(tl)) { int v; count.TryGetValue(t, out v); count[t] = v + 1; }
                }
                if (listedLevels.Count == 0) continue;
                var sc = new Dictionary<string, double>();
                foreach (var kv in count)
                {
                    if (kv.Value < Math.Ceiling(Agree * listedLevels.Count - 1e-9)) continue;
                    var tileLv = levelsOfTile[set + "|" + kv.Key]; int both = 0; foreach (int li in tileLv) if (listedLevels.Contains(li)) both++;
                    // The tile's levels counted only among levels with lists; the group's only among those too.
                    int union = listedLevels.Count + tileLv.Count - both; sc[kv.Key] = union > 0 ? (double)both / union : 0;
                }
                score[cl.Id] = sc;
            }
            var taken = new HashSet<string>(); bool changed = true;
            while (changed)
            {
                changed = false; TileCluster bestCl = null; string bestT = null; double bestS = -1;
                foreach (var cl in at.Clusters)
                {
                    Dictionary<string, double> sc; if (cl.Name != null || !score.TryGetValue(cl.Id, out sc) || !SeenTwice(cl)) continue;
                    var left = new List<KeyValuePair<string, double>>(); foreach (var kv in sc) if (!taken.Contains(kv.Key)) left.Add(kv);
                    if (left.Count == 0) continue;
                    left.Sort((x, y) => y.Value != x.Value ? y.Value.CompareTo(x.Value) : string.CompareOrdinal(x.Key, y.Key));
                    string pick = null;
                    if (left.Count == 1 || left[0].Value - left[1].Value >= Margin) pick = left[0].Key;
                    else
                    {
                        var fit = new List<string>(); foreach (var kv in left) if (kv.Value > left[0].Value - Margin && RoleFits(RoleOf(kv.Key), cl.Doors)) fit.Add(kv.Key);
                        int close = 0; foreach (var kv in left) if (kv.Value > left[0].Value - Margin) close++;
                        if (fit.Count == 1 && fit.Count < close) pick = fit[0];
                    }
                    if (pick != null && sc[pick] > bestS) { bestS = sc[pick]; bestCl = cl; bestT = pick; }
                }
                if (bestCl != null) { bestCl.Name = bestT; taken.Add(bestT); changed = true; }
            }
            foreach (var cl in at.Clusters)
            {
                Dictionary<string, double> sc; if (cl.Name != null || !score.TryGetValue(cl.Id, out sc)) continue;
                foreach (var kv in sc) if (!taken.Contains(kv.Key)) cl.Maybe.Add(kv.Key);
                cl.Maybe.Sort(StringComparer.Ordinal);
            }
        }
        // (2026-12-23) A group seen in one level only is not named: in one level every tile its list names fits as well, so
        // the pick would be the doors' guess (on his first maps the same room took another name with another cut). It keeps
        // its candidates (Maybe) until a second level shows it.
        static bool SeenTwice(TileCluster cl) { var lv = new HashSet<int>(); foreach (var m in cl.Members) lv.Add(m.Level); return lv.Count >= 2; }

        // The room at a map pixel of a level: its group's id, or -1.
        public static int GroupAt(TileAtlas at, int level, int x, int y)
        {
            var c = at.Cuts[level]; if (c.Label == null || x < 0 || y < 0 || x >= c.W || y >= c.H) return -1;
            int r = c.Label[y * c.W + x]; return r < 0 ? -1 : c.Rooms[r].Cluster;
        }

        // ---------- the atlas as JSON ----------
        public static string ToJson(TileAtlas at)
        {
            var sb = new StringBuilder(); var inv = CultureInfo.InvariantCulture;
            sb.Append("{\"cutMs\":").Append(((int)at.CutMs).ToString(inv)).Append(",\"matchMs\":").Append(((int)at.MatchMs).ToString(inv)).Append(",\"tiles\":[");
            var label = new Dictionary<string, int>();
            for (int k = 0; k < at.Clusters.Count; k++)
            {
                var cl = at.Clusters[k]; var first = cl.Members[0]; string set = at.Levels[first.Level].Tileset ?? "";
                int nth; label.TryGetValue(set, out nth); label[set] = ++nth;
                if (k > 0) sb.Append(',');
                sb.Append("{\"id\":").Append(cl.Id).Append(",\"tileset\":").Append(Str(set)).Append(",\"name\":").Append(cl.Name == null ? "null" : Str(cl.Name))
                  .Append(",\"label\":").Append(Str(cl.Name != null ? Short(cl.Name) : "Room " + nth)).Append(",\"role\":").Append(Str(cl.Name != null ? RoleOf(cl.Name) : ""))
                  .Append(",\"maybe\":["); for (int i = 0; i < cl.Maybe.Count; i++) sb.Append(i > 0 ? "," : "").Append(Str(cl.Maybe[i]));
                sb.Append("],\"seen\":").Append(cl.Members.Count).Append(",\"doors\":").Append(cl.Doors).Append(",\"area\":").Append(first.Area)
                  .Append(",\"outline\":["); var ol = first.Outline ?? new int[0];
                for (int i = 0; i + 1 < ol.Length; i += 2) sb.Append(i > 0 ? ",[" : "[").Append(((int)Math.Round(ol[i] - first.Cx)).ToString(inv)).Append(',').Append(((int)Math.Round(ol[i + 1] - first.Cy)).ToString(inv)).Append(']');
                sb.Append("],\"links\":["); int j = 0; foreach (var l in cl.Links) { sb.Append(j++ > 0 ? "," : "").Append("{\"id\":").Append(l.Key).Append(",\"times\":").Append(l.Value).Append('}'); }
                sb.Append("]}");
            }
            sb.Append("],\"levels\":[");
            for (int li = 0; li < at.Levels.Count; li++)
            {
                var lv = at.Levels[li]; var c = at.Cuts[li]; if (li > 0) sb.Append(',');
                sb.Append("{\"id\":").Append(Str(lv.Id)).Append(",\"tileset\":").Append(Str(lv.Tileset ?? "")).Append(",\"w\":").Append(c.W).Append(",\"h\":").Append(c.H).Append(c.Whole ? ",\"whole\":true" : "").Append(",\"rooms\":[");
                for (int ri = 0; ri < c.Rooms.Count; ri++)
                {
                    var r = c.Rooms[ri]; if (ri > 0) sb.Append(',');
                    sb.Append("{\"tile\":").Append(r.Cluster).Append(",\"area\":").Append(r.Area).Append(",\"doors\":").Append(r.Doors).Append(",\"outline\":[");
                    var ol = r.Outline ?? new int[0]; for (int i = 0; i + 1 < ol.Length; i += 2) sb.Append(i > 0 ? ",[" : "[").Append(ol[i].ToString(inv)).Append(',').Append(ol[i + 1].ToString(inv)).Append(']');
                    sb.Append("]}");
                }
                sb.Append("]}");
            }
            sb.Append("]}"); return sb.ToString();
        }

        static string Short(string t) { int s = (t ?? "").LastIndexOf('/'); return s >= 0 ? t.Substring(s + 1) : t; }

        static string Str(string s)
        {
            var sb = new StringBuilder("\"");
            foreach (char ch in s ?? "") { if (ch == '"' || ch == '\\') sb.Append('\\').Append(ch); else if (ch < 32) sb.Append("\\u").Append(((int)ch).ToString("x4")); else sb.Append(ch); }
            return sb.Append('"').ToString();
        }
    }

    // ---------- made-up levels, for the tests ----------
    // A tile is a set of rectangles in its own frame (its centre at 0,0) and the doors on its edge. A level is tiles laid
    // out one after another, each turned and joined to the last by a short narrow neck; the map draws the outline of the
    // ground bright (200) and leaves the rest dark; the band walks through each tile's centre and the necks.
    public class SynthTile
    {
        public string Name = "";
        public List<double[]> Rects = new List<double[]>();   // x0, y0, x1, y1
        public SynthTile Rect(double x0, double y0, double x1, double y1) { Rects.Add(new[] { x0, y0, x1, y1 }); return this; }
    }

    public static class TileSynth
    {
        // For each room of a cut: the made-up tile most of it lies on (by its place in the level, -1 a passage) and how
        // well they agree (IoU). Returned as tile, iou pairs, in room order.
        public static double[] Score(TileCut cut, int[] truth)
        {
            var o = new double[cut.Rooms.Count * 2]; var area = new Dictionary<int, int>();
            foreach (int k in truth) { int v; area.TryGetValue(k, out v); area[k] = v + 1; }
            foreach (var r in cut.Rooms)
            {
                var votes = new Dictionary<int, int>();
                for (int i = 0; i < cut.Label.Length; i++) if (cut.Label[i] == r.Index) { int v; votes.TryGetValue(truth[i], out v); votes[truth[i]] = v + 1; }
                int best = -1, bn = 0; foreach (var kv in votes) if (kv.Value > bn) { bn = kv.Value; best = kv.Key; }
                o[2 * r.Index] = best; o[2 * r.Index + 1] = best < 0 ? 0 : (double)bn / (r.Area + area[best] - bn);
            }
            return o;
        }
        public static List<SynthTile> Library()
        {
            return new List<SynthTile> {
                new SynthTile { Name = "Synth/HallSquare" }.Rect(-40, -40, 40, 40),
                new SynthTile { Name = "Synth/HallEll" }.Rect(-45, -45, 15, 45).Rect(15, 5, 45, 45),
                new SynthTile { Name = "Synth/ConStraightLong" }.Rect(-15, -60, 15, 60),
                new SynthTile { Name = "Synth/ConJunctionCross" }.Rect(-50, -14, 50, 14).Rect(-14, -50, 14, 50),
                new SynthTile { Name = "Synth/CapRoomWide" }.Rect(-55, -25, 55, 25),
                new SynthTile { Name = "Synth/IntTee" }.Rect(-50, -40, 50, -10).Rect(-15, -10, 15, 45),
            };
        }

        // Tiles placed left to right with gaps, each turned by turns[i] (radians), joined by necks of width neckW.
        public static TileLevelInput Level(string id, string tileset, IList<SynthTile> tiles, IList<double> turns, bool withList, int neckW, out int[] truthOf)
        {
            const double S = 1.3;   // the tiles' frame to map px: the smallest made-up tile is a room by MinRoom
            int gap = 18; var cx = new List<double>(); double x = 91;
            foreach (var t in tiles) { cx.Add(x); x += 182 + gap; }
            int w = (int)x + 39, h = 260, n = w * h; double cy = 130;
            var ground = new int[n]; for (int i = 0; i < n; i++) ground[i] = -1;
            for (int k = 0; k < tiles.Count; k++)
            {
                double c = Math.Cos(turns[k]), s = Math.Sin(turns[k]);
                for (int py = 0; py < h; py++) for (int px = (int)(cx[k] - 98); px <= (int)(cx[k] + 98); px++)
                    {
                        if (px < 0 || px >= w) continue; double lx = px - cx[k], ly = py - cy;
                        double ux = (c * lx + s * ly) / S, uy = (-s * lx + c * ly) / S;
                        foreach (var r in tiles[k].Rects) if (ux >= r[0] && ux <= r[2] && uy >= r[1] && uy <= r[3]) { ground[py * w + px] = k; break; }
                    }
            }
            // Necks: a narrow strip along the centre line between neighbours, through whatever is not ground yet.
            for (int k = 0; k + 1 < tiles.Count; k++)
                for (int px = (int)cx[k]; px <= (int)cx[k + 1]; px++)
                    for (int py = (int)cy - neckW / 2; py < (int)cy - neckW / 2 + neckW; py++) { int i = py * w + px; if (ground[i] < 0) ground[i] = -2; }
            var map = new byte[n];
            for (int py = 1; py < h - 1; py++) for (int px = 1; px < w - 1; px++)
                {
                    int i = py * w + px; if (ground[i] != -1) continue;
                    if (ground[i - 1] != -1 || ground[i + 1] != -1 || ground[i - w] != -1 || ground[i + w] != -1) map[i] = 200;
                }
            var bx = new List<float>(); var by = new List<float>();
            for (double px = cx[0]; px <= cx[tiles.Count - 1]; px += 3) { bx.Add((float)px); by.Add((float)cy); }
            truthOf = ground;
            var names = new List<string>(); foreach (var t in tiles) if (!names.Contains(t.Name)) names.Add(t.Name);
            return new TileLevelInput { Id = id, Tileset = tileset, W = w, H = h, Map = map, BandX = bx.ToArray(), BandY = by.ToArray(), Tiles = withList ? names.ToArray() : null };
        }
    }
}
