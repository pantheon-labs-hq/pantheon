// (2026-12-28) The first marks of what happens in the tiles (PantheonTileTags.cs) from missions played before Pantheon learned
// them: each kept map (trails\<mission>.map.png and .path.json) is cut into rooms again, the rooms the player walked in are
// looked up in the tile library, and the mission's events are placed on the path by their times. Started by a press on
// Daedalus' page Correct tiles, in development builds alone, on a thread of its own that gives way to everything else.
// The library is only read. A mission counts once: tiles\library\spots-read.txt names the ones done, by their start. (Until marks
// had exact places the list was tags-read.txt. Without the new one all kept missions are read again, and what was learned before is let go.)
// Which events mark a tile, and which missions there are, says Pantheon.Tiles.psm1.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

namespace Pantheon
{
    public class TagMissionKept { public long Id; public string Map = "", Way = "", Mission = ""; public List<TagEvent> Events = new List<TagEvent>(); }

    public static class TileTagFill
    {
        const double Same = 0.85;           // how alike a room and a tile must be: below it they are mostly two rooms (measured on some 40 real maps)
        const int Most = 1000;              // missions named in the list of those done
        static readonly object Gate = new object(); static bool running; static int of, done, marks, failed;
        static string Name(string lib) { return Path.Combine(Path.GetDirectoryName(lib), "spots-read.txt"); }
        public static bool First(string lib) { return !File.Exists(Name(lib)); }

        // The missions done, and { running, of, done, marks, failed } of this start of Pantheon.
        public static HashSet<long> Read(string lib) { var o = new HashSet<long>(); if (File.Exists(Name(lib))) foreach (string s in File.ReadAllLines(Name(lib))) { long v; if (long.TryParse(s, out v)) o.Add(v); } return o; }
        public static int[] State() { lock (Gate) return new[] { running ? 1 : 0, of, done, marks, failed }; }
        public static bool Begin(string lib, List<TagMissionKept> all)
        {
            lock (Gate) { if (running || all.Count == 0) return false; running = true; of = all.Count; done = marks = failed = 0; }
            var t = new Thread(delegate() { try { Go(lib, all); } catch (Exception) { lock (Gate) failed = of - done; } finally { lock (Gate) running = false; } }); t.IsBackground = true; t.Priority = ThreadPriority.Lowest; t.Name = "Pantheon tile tags"; t.Start(); return true;
        }
        static void Go(string lib, List<TagMissionKept> all)
        {
            var l = TileLib.From(File.ReadAllBytes(lib)); if (l == null) throw new InvalidDataException("the tile library could not be read");
            if (First(lib)) { TileTags.Forget(lib); File.WriteAllText(Name(lib), ""); string old = Path.Combine(Path.GetDirectoryName(lib), "tags-read.txt"); if (File.Exists(old)) File.Delete(old); }
            foreach (var m in all)
            {
                TileTaught got = null; try { got = One(l, m); } catch (Exception) { }
                if (got != null) { TileTags.Learn(lib, got, null); var ids = new List<string>(); foreach (long v in Read(lib)) ids.Add(v.ToString()); ids.Add(m.Id.ToString()); while (ids.Count > Most) ids.RemoveAt(0); File.WriteAllLines(Name(lib), ids.ToArray()); }
                lock (Gate) { done++; if (got == null) failed++; else marks += got.Tags.Count; }
            }
            TrailWide.ShareAgain(lib);   // (what they taught goes to other players too)
        }

        class Step { public double X, Y; public long At, To; }
        // What one kept mission teaches; null when its map cannot be read or shows no room.
        public static TileTaught One(TileLib lib, TagMissionKept m)
        {
            var d = (Dictionary<string, object>)new TileCommon.Json(File.ReadAllText(m.Way)) { Loose = true }.Whole(); double k = (double)d["k"]; var o = new TileTaught { Mission = m.Mission }; bool any = false;
            var way = new List<List<Step>>(); var panels = (List<object>)d["panels"];
            foreach (Dictionary<string, object> q in panels)
            {
                var run = new List<Step>(); way.Add(run); double x0 = (double)q["x"], y0 = (double)q["y"]; long page = (long)(double)q["pageMs"]; var pieces = (List<object>)q["pieces"]; var times = (List<object>)q["times"]; var left = (List<object>)q["left"];
                for (int i = 0; i < pieces.Count && i < times.Count && i < left.Count; i++)
                {
                    var p = (List<object>)pieces[i]; var a = (List<object>)times[i]; var b = (List<object>)left[i];
                    for (int j = 0; j < a.Count && j < b.Count && 2 * j + 1 < p.Count; j++) run.Add(new Step { X = ((double)p[2 * j] - x0) / k, Y = ((double)p[2 * j + 1] - y0) / k, At = page + (long)(1000 * (double)a[j]), To = page + (long)(1000 * (double)b[j]) });
                }
            }
            // The place nearest in time of all the maps' paths, one for each event; or the thing's own, on the map the log's places
            // hold on ("at": a x + b z + c, d x + e z + f in the picture, see TrailWide.Picture).
            var at = new Step[m.Events.Count]; var on = new int[m.Events.Count]; var own = new bool[m.Events.Count]; var near = new bool[m.Events.Count]; object v0; long clock = d.TryGetValue("clock", out v0) ? (long)(double)v0 : 0;
            for (int i = 0; i < at.Length; i++)
            {
                var e = m.Events[i]; if (e.Has) for (int n = 0; n < way.Count && !own[i]; n++) { var q = (Dictionary<string, object>)panels[n]; if (!q.TryGetValue("at", out v0)) continue; var f = ((List<object>)v0).ConvertAll(delegate(object o1) { return (double)o1; }); own[i] = true; on[i] = n; at[i] = new Step { X = (f[0] * e.X + f[1] * e.Z + f[2] - (double)q["x"]) / k, Y = (f[3] * e.X + f[4] * e.Z + f[5] - (double)q["y"]) / k }; }
                if (own[i] || e.Far) continue; long when = e.At + clock, least = e.Within + 1; for (int n = 0; n < way.Count; n++) foreach (var s in way[n]) { long gap = when < s.At ? s.At - when : when > s.To ? when - s.To : 0; if (gap < least) { least = gap; at[i] = s; on[i] = n; near[i] = gap <= TrailWide.SpotMs; } }
            }
            var whole = Load(m.Map); for (int n = 0; n < way.Count; n++)
            {
                var q = (Dictionary<string, object>)panels[n]; if (way[n].Count == 0) continue; var cut = TrailWide.Cut(Lines(whole, (int)(double)q["x"], (int)(double)q["y"], (int)(double)q["w"], (int)(double)q["h"], k)); if (cut == null) continue; any = true;
                var known = new Dictionary<int, TileLaid>(); foreach (var s in way[n]) { int room = Room(cut, s, 0); if (room > 0 && !known.ContainsKey(room)) known[room] = Known(lib, cut, room); }
                foreach (var lies in known.Values) if (lies != null) o.Seen.Add(lies.K.Ref);
                for (int i = 0; i < at.Length; i++)
                {
                    if (at[i] == null || on[i] != n) continue; int room = Room(cut, at[i], 12); TileLaid lies; if (room == 0) continue; if (!known.TryGetValue(room, out lies)) known[room] = lies = Known(lib, cut, room); if (lies == null) continue;
                    string tile; var spot = lies.Mark(at[i].X, at[i].Y, own[i], null, out tile); o.Add(tile, m.Events[i].Kind, own[i] || (near[i] && !m.Events[i].Has && !m.Events[i].Area) ? spot : null);
                }
            }
            return any ? o : null;
        }
        // The library's tile a room is, as it lies on the map; null for one it does not know.
        static TileLaid Known(TileLib lib, TrailWide.Plan p, int room)
        {
            double x, y; var t = TileLib.Sample(p, room, out x, out y); if (t == null) return null; foreach (var d in p.Doors) if (d.A == room || d.B == room) t.Doors.Add(new TileDoor { X = d.X - x, Y = d.Y - y, Turn = d.Turn, Long = d.Long, N = 1 });
            TileSheet best = null; TileFit fit = null; foreach (var k in lib.Tiles) { var f = TileMatch.Fit(t, k, null); if (f.Score >= Same && (fit == null || f.Score > fit.Score)) { fit = f; best = k; } } if (best == null) return null;
            bool told = TileLib.Turned(best, t, fit, out fit); var lies = TileDraw.Lay(best, fit, x, y, room); lies.Told = told; return lies;
        }
        // The room at a place of the path, or the nearest within so many cells.
        static int Room(TrailWide.Plan p, Step s, int most)
        {
            int cx = (int)((s.X - p.X0) * 2), cy = (int)((s.Y - p.Y0) * 2);
            for (int r = 0; r <= most; r++) for (int dy = -r; dy <= r; dy++) for (int dx = -r; dx <= r; dx += Math.Abs(dy) == r ? 1 : Math.Max(1, 2 * r)) { int u = cx + dx, v = cy + dy; if ((uint)u < (uint)p.W && (uint)v < (uint)p.H && p.Room[v * p.W + u] > 0) return p.Room[v * p.W + u]; } return 0;
        }
        // A kept map's picture, four bytes a pixel (blue, green, red, opacity).
        public class Picture { public int W, H; public byte[] Px; }
        public static Func<string, Picture> Load = delegate(string file)
        {
            using (var b = new Bitmap(file)) { var o = new Picture { W = b.Width, H = b.Height, Px = new byte[4 * b.Width * b.Height] }; var all = b.LockBits(new Rectangle(0, 0, o.W, o.H), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb); try { Marshal.Copy(all.Scan0, o.Px, 0, o.Px.Length); } finally { b.UnlockBits(all); } return o; }
        };
        // One map of the picture as the cutter wants it: two cells to a map pixel, a line's strength between the floor's colour and
        // the wall's (as TrailWide draws them), and what was seen: all but the ground behind.
        static TrailWide.Sharp Lines(Picture p, int x0, int y0, int w, int h, double k)
        {
            w = Math.Min(w, p.W - x0); h = Math.Min(h, p.H - y0); int W = Math.Max(1, (int)Math.Round(w * 2 / k)), H = Math.Max(1, (int)Math.Round(h * 2 / k)); var o = new TrailWide.Sharp { W = W, H = H, Looks = 20, V = new byte[W * H], Seen = new byte[W * H] };
            Color ground = TrailWide.Ground, floor = TrailWide.Floor, wall = TrailWide.Wall; double wr = wall.R - floor.R, wg = wall.G - floor.G, wb = wall.B - floor.B, all = wr * wr + wg * wg + wb * wb;
            for (int y = 0; y < H; y++) for (int x = 0; x < W; x++)
            {
                // (between the four pixels round it, where the picture was made smaller)
                double fx = Math.Max(0, Math.Min(w - 1, (x + 0.5) * k / 2 - 0.5)), fy = Math.Max(0, Math.Min(h - 1, (y + 0.5) * k / 2 - 0.5)); int ax = (int)fx, ay = (int)fy, bx = Math.Min(w - 1, ax + 1), by = Math.Min(h - 1, ay + 1); fx -= ax; fy -= ay;
                int a = 4 * ((ay + y0) * p.W + ax + x0), b = 4 * ((ay + y0) * p.W + bx + x0), c = 4 * ((by + y0) * p.W + ax + x0), d = 4 * ((by + y0) * p.W + bx + x0); double na = (1 - fx) * (1 - fy), nb = fx * (1 - fy), nc = (1 - fx) * fy, nd = fx * fy; var px = p.Px;
                double u = px[a] * na + px[b] * nb + px[c] * nc + px[d] * nd, g = px[a + 1] * na + px[b + 1] * nb + px[c + 1] * nc + px[d + 1] * nd, r = px[a + 2] * na + px[b + 2] * nb + px[c + 2] * nc + px[d + 2] * nd; int i = y * W + x;
                o.V[i] = (byte)(220 * Math.Max(0, Math.Min(1, ((r - floor.R) * wr + (g - floor.G) * wg + (u - floor.B) * wb) / all))); o.Seen[i] = (byte)(Math.Abs(r - ground.R) + Math.Abs(g - ground.G) + Math.Abs(u - ground.B) > 25 ? 10 : 0);
            }
            return o;
        }
    }
}
