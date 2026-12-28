// (2026-12-25, the owner: "holy cow is it chopped", "We want high-fidelity tiles, so we need to iterate samples until it's
// crisp") The mission's whole map, from wide looks. The live reader (PantheonTrail.cs) matches a small square round the
// arrow, five times a second; the game's see-through map shows far more: every room found so far. A wide look takes that
// whole map every few seconds, as line strength only (never the picture), packed in memory. When the mission is over the
// looks are laid on each other: each one's turn and place found on the map made of the others, then settled to a
// fraction of a pixel, and what differs between them (enemies, loot, the scene behind) is voted out by the many.
// Pieces of path the reader held apart come together on that one map. Nothing here touches the game.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Threading.Tasks;

namespace Pantheon
{
    // One wide look: line strength in fine pixels (1 screen pixel at 1080 rows), N x N round the arrow. 0: masked; 1..13: strength.
    public class WideLook
    {
        public long At, Page;                 // ms; the reader's page (TrailMatcher.StartedMs) and its place there, when it knew it
        public bool Posed; public double Nx, Ny, Nyaw;
        public int Level;
        public byte[] Zip; public int Seen;   // cells not masked
        public float[] Green;                 // small green marks seen: x, y from the arrow (map px)
        public bool Sure; public int Map = -1; public double X, Y, Yaw, Z;   // found: which joined map, the arrow on it (map px, 2 fine), the turn (degrees)
        public const int N = 1014, R = 507;

        // Its cells, in this thread's one buffer: good until the thread asks for the next look's. (A megabyte made afresh
        // for each of the hundreds of readings after a mission would stay in the helper's memory for long.)
        public byte[] Fine()
        {
            var mine = MapRoom.Mine; var o = mine.Buf ?? (mine.Buf = new byte[N * N]); Array.Clear(o, 0, o.Length);
            using (var d = new DeflateStream(new MemoryStream(Zip), CompressionMode.Decompress)) { int n = 0, k; while (n < o.Length && (k = d.Read(o, n, o.Length - n)) > 0) n += k; }
            for (int i = 0; i < o.Length; i++) o[i] = Back[o[i] & 15]; return o;
        }
        // The strengths (1 none, to 13) are kept in 7 steps, for a quarter less memory; each comes back as its step's middle.
        public static readonly byte[] Step = { 0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6 }; static readonly byte[] Back = { 0, 1, 3, 4, 7, 8, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12 };
    }

    // (2026-12-26, memory) The large arrays the work after a mission goes through, kept while a map is made and let go when it is
    // done (Drop). Before, every search made its own (up to 4 MB each, two and four more for each processor), and what the pool's
    // threads held (some 18 MB a thread) stayed for as long as the helper ran. A thread holds its own set weakly: the list alone
    // keeps it alive, so a map being made while another ends keeps what it is using.
    static class MapRoom
    {
        public class Set { public byte[] Buf; public object Held, FatOf; public float[] Fat; }
        [ThreadStatic] static WeakReference mine;
        static readonly List<Set> sets = new List<Set>(); static readonly Dictionary<int, Stack<float[]>> free = new Dictionary<int, Stack<float[]>>();
        public static Set Mine
        {
            get
            {
                var s = mine == null ? null : mine.Target as Set; if (s != null) return s;
                s = new Set(); mine = new WeakReference(s); lock (sets) sets.Add(s); return s;
            }
        }
        // An array of n numbers, with whatever its last user left in it.
        public static float[] Take(int n) { lock (free) { Stack<float[]> q; if (free.TryGetValue(n, out q) && q.Count > 0) return q.Pop(); } return new float[n]; }
        public static void Give(float[] a) { lock (free) { Stack<float[]> q; if (!free.TryGetValue(a.Length, out q)) free[a.Length] = q = new Stack<float[]>(); q.Push(a); } }
        public static void Drop() { lock (sets) sets.Clear(); lock (free) free.Clear(); }
    }

    public class TrailWide
    {
        public const double Part = 0.94;      // the square taken: this part of the game's height across
        const int N = WideLook.N, R = WideLook.R, H = N / 2;   // H: the look in map pixels (2 fine)
        public int KeepLooks = 160;           // a mission's looks in memory (up to about 240 KB each)
        public readonly List<WideLook> Looks = new List<WideLook>();
        public readonly object Gate = new object();

        // ---- taking a look ------------------------------------------------------------------------------------------
        // crop: the square round the arrow (Part of the game's height, any screen size). null when too little shows.
        public static WideLook Take(Bitmap crop, long at) { return Take(crop, at, N * N / 5); }
        // least: this many fine pixels must show. The corner minimap (PantheonTrailMini.cs) shows only an eighth of the square.
        static WideLook Take(Bitmap crop, long at, int least)
        {
            int w = crop.Width, h = crop.Height; var d = crop.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb); var row = new byte[w * 3];
            try { return Take(delegate(int y) { Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), row, 0, row.Length); return row; }, w, h, at, least); } finally { crop.UnlockBits(d); }
        }
        // The arrays a look is worked out in, made once and used again for each (a look every few seconds would leave some 20 MB
        // behind each time). One look at a time (TakeGate).
        static readonly object TakeGate = new object(); static short[] tg, tl; static byte[] tf, to;
        const byte Bad = 1, Masked = 2, IsGreen = 4, Side = 8;
        // row(y): the picture's row y, blue green red; asked for from the top down.
        public static WideLook Take(Func<int, byte[]> row, int w, int h, long at) { return Take(row, w, h, at, N * N / 5); }
        static WideLook Take(Func<int, byte[]> row, int w, int h, long at, int least)
        {
            lock (TakeGate)
            {
            if (tg == null) { tg = new short[N * N]; tl = new short[N * N]; tf = new byte[N * N]; to = new byte[N * N]; }
            short[] g = tg, l = tl; byte[] f = tf, o = to; Array.Clear(l, 0, l.Length); Array.Clear(f, 0, f.Length); Array.Clear(o, 0, o.Length);   // g: grey x 4; f: coloured or white (icons, numbers), and the rest of the marks
            int[] rs = new int[N], gs = new int[N], bs = new int[N], ns = new int[N], own = new int[N], from = new int[N + 1], to1 = new int[N]; for (int x = 0; x < N; x++) { from[x] = (int)((long)x * w / N); to1[x] = Math.Max(from[x] + 1, (int)((long)(x + 1) * w / N)); }
            // (2026-12-25, the owner: "make sure that the trail doesn't actually accidentally get confused for tile boundaries")
            // The pictures are the game window's own (PrintWindow), so the overlay's trail is not in them. Should it ever be, it
            // is left out all the same: its line by its colour, like the game's icons, and the mission's band by the exact colour
            // of its dots (own; TrailMatcher.IsOwn), which on a larger screen would run into the grey of a map line.
            int have = -1; byte[] px = null;
            for (int y = 0; y < N; y++)
            {
                // Another screen size: the mean of the screen pixels under the fine one (or the nearest).
                int ya = (int)((long)y * h / N), yb = Math.Max(ya + 1, (int)((long)(y + 1) * h / N)); Array.Clear(rs, 0, N); Array.Clear(gs, 0, N); Array.Clear(bs, 0, N); Array.Clear(ns, 0, N); Array.Clear(own, 0, N);
                for (int yy = ya; yy < yb; yy++) { if (yy != have) { px = row(yy); have = yy; } for (int x = 0; x < N; x++) for (int xx = from[x]; xx < to1[x]; xx++) { int i = xx * 3; bs[x] += px[i]; gs[x] += px[i + 1]; rs[x] += px[i + 2]; ns[x]++; if (px[i] == 245 && px[i + 1] == 240 && px[i + 2] == 235) own[x]++; } }
                for (int x = 0; x < N; x++)
                {
                    int r = rs[x] / ns[x], gr = gs[x] / ns[x], b = bs[x] / ns[x], k = y * N + x, mx = Math.Max(r, Math.Max(gr, b)), mn = Math.Min(r, Math.Min(gr, b)), v = (r + gr + b) * 4 / 3; g[k] = (short)v;
                    if (gr > 110 && gr - r > 45 && gr - b > 20) f[k] |= IsGreen; if ((mx > 110 && mx - mn > 70) || v > 820 || own[x] > 0) f[k] |= Bad;
                }
            }
            // The mask grown by 3 (icon edges): across, then down.
            for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) if ((f[y * N + x] & Bad) != 0) for (int q = Math.Max(0, x - 3); q <= Math.Min(N - 1, x + 3); q++) f[y * N + q] |= Side;
            for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) if ((f[y * N + x] & Side) != 0) for (int q = Math.Max(0, y - 3); q <= Math.Min(N - 1, y + 3); q++) f[q * N + x] |= Masked;
            // Thin bright lines: brighter than both sides, 2 away, some way across.
            for (int y = 2; y < N - 2; y++) for (int x = 2; x < N - 2; x++)
            {
                int i = y * N + x; if ((f[i] & Masked) != 0) continue; int v = g[i];
                int a = v - Math.Max(g[i - 2], g[i + 2]), t = v - Math.Max(g[i - 2 * N], g[i + 2 * N]); if (t > a) a = t;
                t = v - Math.Max(g[i - 2 * N - 2], g[i + 2 * N + 2]); if (t > a) a = t; t = v - Math.Max(g[i - 2 * N + 2], g[i + 2 * N - 2]); if (t > a) a = t;
                if (a > 0) l[i] = (short)a;
            }
            // Against the mean strength round it (25 x 25, kept as running sums of its columns), so a busy scene does not
            // outweigh a calm one.
            const int B = 12; var cs = new int[N]; var cn = new int[N]; int seen = 0; Action<int, int> line = delegate(int y, int by) { if (y < 0 || y >= N) return; for (int x = 0; x < N; x++) { int i = y * N + x; if ((f[i] & Masked) == 0) { cs[x] += by * l[i]; cn[x] += by; } } };
            for (int y = 0; y < B; y++) line(y, 1);
            for (int y = 0; y < N; y++)
            {
                line(y + B, 1); line(y - B - 1, -1); int s = 0, c = 0; for (int x = 0; x < B; x++) { s += cs[x]; c += cn[x]; }
                for (int x = 0; x < N; x++)
                {
                    if (x + B < N) { s += cs[x + B]; c += cn[x + B]; } if (x - B - 1 >= 0) { s -= cs[x - B - 1]; c -= cn[x - B - 1]; }
                    int i = y * N + x; double dx = x - R, dy = y - R, rr = dx * dx + dy * dy; if ((f[i] & Masked) != 0 || rr > (R - 3.0) * (R - 3) || rr < 18 * 18) continue;
                    double mean = s / Math.Max(30.0, c); o[i] = WideLook.Step[1 + Math.Min(12, (int)(l[i] / (mean + 6) * 4 + 0.5))]; seen++;
                }
            }
            if (seen < least) return null;
            var ms = new MemoryStream(256 * 1024); using (var z = new DeflateStream(ms, CompressionMode.Compress, true)) z.Write(o, 0, o.Length);
            return new WideLook { At = at, Zip = ms.ToArray(), Seen = seen, Green = MarksOf(f) };
            }
        }

        // (the owner: the Zariman's teleport beacon "can be identified by the green flashing objective marker on the map")
        // Green spots of a marker's size. The scene behind has some too; only one that keeps its place on the map counts (Beacons).
        static float[] MarksOf(byte[] f)
        {
            var o = new List<float>(); var q = new List<int>();
            for (int s = 0; s < f.Length && o.Count < 24; s++)
            {
                if ((f[s] & IsGreen) == 0) continue; q.Clear(); q.Add(s); f[s] &= 251; int x0 = N, y0 = N, x1 = 0, y1 = 0;
                for (int n = 0; n < q.Count; n++) { int x = q[n] % N, y = q[n] / N; x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); y0 = Math.Min(y0, y); y1 = Math.Max(y1, y); for (int d = 0; d < 9; d++) { int nx = x + d % 3 - 1, ny = y + d / 3 - 1; if ((uint)nx >= N || (uint)ny >= N) continue; int j = ny * N + nx; if ((f[j] & IsGreen) != 0) { f[j] &= 251; q.Add(j); } } }
                int w = x1 - x0 + 1, h = y1 - y0 + 1; if (q.Count < 24 || w < 5 || h < 5 || w > 34 || h > 34 || w > 2 * h || h > 2 * w) continue;
                o.Add(((x0 + x1) / 2f - R) / 2); o.Add(((y0 + y1) / 2f - R) / 2);
            }
            return o.ToArray();
        }

        // ---- when to take one (the reader's thread) -----------------------------------------------------------------
        // Every few seconds, and only from another place or turn than the last: a look from the same spot has the same scene
        // behind it and adds nothing. The work on a look (some 90 ms) is done on a pool thread, one at a time.
        public int EveryMs = 3000, StillMs = 12000, LostMs = 5000; public double MinMove = 5, MinTurn = 8; public int Level;
        public int Taken, TakeMs, TooLittle; public string Error = "";
        long lastAt; double lastX, lastY, lastYaw; long lastPage = -1; int busy;
        public bool Due(long now) { return !Gone && busy == 0 && now - lastAt >= (fresh ? NewMs : EveryMs); }
        // (2026-12-25, a run to the extraction: five looks for four rooms, their walls half drawn) A line is drawn when a few
        // looks agree on it, so where few were taken yet the next is due sooner, while the player goes on. Here: the reader's
        // place, told after each look that has one.
        public int NewMs = 1000, NewLooks = 6; public double NewReach = 60, NewStep = 10; bool fresh;
        public void Here(long page, double x, double y, bool corner)
        {
            if (corner) page = -page; fresh = false; if (page != lastPage || Math.Abs(x - lastX) + Math.Abs(y - lastY) < NewStep) return;
            double u = corner ? 1 : Unit; lock (Gate) fresh = Crowd(page, x * u, y * u, NewReach) < NewLooks;
        }
        int Crowd(long page, double x, double y, double reach) { int n = 0; foreach (var k in Looks) if (k.Posed && k.Page == page && (k.Nx - x) * (k.Nx - x) + (k.Ny - y) * (k.Ny - y) < reach * reach) n++; return n; }
        // crop: the square of Part; the look takes it over. posed: x, y, yaw are the reader's place on its page (its map px).
        public bool Offer(Bitmap crop, long now, long page, bool posed, double x, double y, double yaw) { return Offer(crop, now, page, posed, x, y, yaw, false); }
        // corner: the crop is the corner minimap laid straight (MiniMap.StraightPicture, at least N across). Its scale is not the
        // big map's, so its looks go on maps of their own: their level counts from CornerLevel and their page's name is
        // negative, here and in AddPath.
        public const int CornerLevel = 1000;
        public bool Offer(Bitmap crop, long now, long page, bool posed, double x, double y, double yaw, bool corner)
        {
            if (corner) page = -page;
            bool same = posed && page == lastPage && Math.Abs(x - lastX) + Math.Abs(y - lastY) < MinMove && Math.Abs(((yaw - lastYaw) % 360 + 540) % 360 - 180) < MinTurn;
            if (crop == null || busy != 0 || (same && now - lastAt < StillMs) || (!posed && now - lastAt < LostMs)) { if (crop != null) crop.Dispose(); return false; }
            lastAt = now; lastPage = posed ? page : -1; lastX = x; lastY = y; lastYaw = yaw; fresh = false; busy = 1; int level = Level + (corner ? CornerLevel : 0); double u = corner ? 1 : Unit;
            System.Threading.ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    var t = System.Diagnostics.Stopwatch.StartNew(); var k = Take(crop, now, corner ? N * N / 25 : N * N / 5); TakeMs = (int)t.ElapsedMilliseconds;
                    if (k == null) TooLittle++; else { k.Level = level; k.Page = page; k.Posed = posed; k.Nx = x * u; k.Ny = y * u; k.Nyaw = -yaw; Add(k); Taken++; }
                }
                catch (Exception e) { Error = e.Message; }
                finally { crop.Dispose(); busy = 0; }
            });
            return true;
        }
        public long Bytes { get { long n = 0; lock (Gate) foreach (var k in Looks) n += k.Zip.Length; return n; } }

        // Keeps a look; past KeepLooks one goes: of those with others soon before and after (the way must stay unbroken) the one
        // where most looks were taken, and of these the closest in time to its neighbours. Rooms gone through once keep theirs.
        public void Add(WideLook k)
        {
            if (k == null) return;
            lock (Gate)
            {
                Looks.Add(k); if (Looks.Count <= KeepLooks) return;
                int best = 1, most = -1; long gap = long.MaxValue; for (int i = 1; i + 1 < Looks.Count; i++) { var o = Looks[i]; long d = Looks[i + 1].At - Looks[i - 1].At; int n = d > 12000 ? 0 : o.Posed ? Crowd(o.Page, o.Nx, o.Ny, 40) : 3; if (n > most || (n == most && d < gap)) { most = n; gap = d; best = i; } }
                Looks.RemoveAt(best);
            }
        }

        // ---- joining the looks --------------------------------------------------------------------------------------
        // A joined map in map pixels: the looks' strength less its mean, summed, and how many looks saw each cell.
        class Sheet
        {
            public int W, X0, Y0; public float[] S, C; public int Count;
            public Sheet(int w, int x0, int y0) { W = w; X0 = x0; Y0 = y0; S = new float[w * w]; C = new float[w * w]; }
            public void Grow(double x, double y)
            {
                int nx0 = Math.Min(X0, (int)x - H / 2 - 8), ny0 = Math.Min(Y0, (int)y - H / 2 - 8), nx1 = Math.Max(X0 + W, (int)x + H / 2 + 8), ny1 = Math.Max(Y0 + W, (int)y + H / 2 + 8), nw = Math.Max(nx1 - nx0, ny1 - ny0);
                if (nw <= W && nx0 >= X0 && ny0 >= Y0) return;
                nw += 128; if (nx0 < X0) nx0 -= 64; if (ny0 < Y0) ny0 -= 64;
                var s = new float[nw * nw]; var c = new float[nw * nw];
                for (int yy = 0; yy < W; yy++) { Array.Copy(S, yy * W, s, (yy + Y0 - ny0) * nw + X0 - nx0, W); Array.Copy(C, yy * W, c, (yy + Y0 - ny0) * nw + X0 - nx0, W); }
                S = s; C = c; W = nw; X0 = nx0; Y0 = ny0;
            }
            public float At(int i) { return C[i] < 1 ? 0 : S[i] / (float)Math.Sqrt(C[i] + 1); }
        }

        // A look in map pixels: the strongest of its 2 x 2 fine cells less the look's mean; masked cells NaN.
        class Half
        {
            public int Searched;   // searches without a guess that came to nothing before the map was whole
            public float Sd; public WideLook K; public Dictionary<object, int> Tried = new Dictionary<object, int>(); float[] v;
            // Its cells: only the last few looks' are held (a megabyte each), the others are read again from the packed look.
            public float[] V { get { var o = v; if (o != null) return o; Fill(this); return v; } set { v = value; } }
            public bool Held { get { return v != null; } }
            public float[] Give() { var o = v; v = null; return o; }
        }
        const int Hold = 16;
        static float[] Cells(Half h)
        {
            var mine = MapRoom.Mine; var held = mine.Held as List<Half>; if (held == null) mine.Held = held = new List<Half>(); float[] o = null; if (held.Count >= Hold) { o = held[0].Give(); held.RemoveAt(0); } held.Add(h); return o ?? new float[H * H];
        }
        static Half HalfOf(WideLook k)
        {
            var o = new Half { K = k }; Fill(o); return o;
        }
        static void Fill(Half o)
        {
            var f = o.K.Fine(); var v1 = Cells(o); double s = 0, q = 0; int n = 0;
            for (int y = 0; y < H; y++) for (int x = 0; x < H; x++)
            {
                int i = 2 * y * N + 2 * x; int a = f[i], b = f[i + 1], c = f[i + N], d = f[i + N + 1];
                if (a == 0 || b == 0 || c == 0 || d == 0) { v1[y * H + x] = float.NaN; continue; }
                float v = Math.Min(8, Math.Max(Math.Max(a, b), Math.Max(c, d)) - 1); v1[y * H + x] = v; s += v; q += v * v; n++;
            }
            float m = (float)(s / Math.Max(1, n)); o.Sd = (float)Math.Sqrt(Math.Max(0.01, q / Math.Max(1, n) - m * m));
            for (int i = 0; i < v1.Length; i++) v1[i] -= m; o.V = v1;
        }

        // A map point q shows in the look at c + R(yaw)(q - arrow) (map px).
        static void Lay(Sheet t, Half h, double x, double y, double yaw) { Lay(t, h, x, y, yaw, 1); }
        // by -1: taken off again.
        static void Lay(Sheet t, Half h, double x, double y, double yaw, int by)
        {
            var hv = h.V;
            t.Grow(x, y); double a = yaw * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a); const double c = H / 2.0; int r = H / 2;
            for (int wy = (int)y - r; wy <= (int)y + r; wy++) for (int wx = (int)x - r; wx <= (int)x + r; wx++)
            {
                double dx = wx - x, dy = wy - y; int lx = (int)(cs * dx - sn * dy + c + 0.5), ly = (int)(sn * dx + cs * dy + c + 0.5); if ((uint)lx >= H || (uint)ly >= H) continue;
                float v = hv[ly * H + lx]; if (float.IsNaN(v)) continue; int i = (wy - t.Y0) * t.W + wx - t.X0;
                if (by < 0) { if (t.C[i] < 2) t.S[i] = t.C[i] = 0; else { t.S[i] -= v / h.Sd; t.C[i]--; } continue; }
                if (t.C[i] >= MaxSum) { t.S[i] *= (MaxSum - 1) / MaxSum; t.C[i] = MaxSum - 1; }
                t.S[i] += v / h.Sd; t.C[i]++;
            }
            t.Count += by;
        }
        const float MaxSum = 24;

        // The map's surest cells a look at (x, y) could show.
        static List<float[]> Marks(Sheet t, double x, double y, int most)
        {
            var hist = new int[400]; double r2 = (H / 2 + 6.0) * (H / 2 + 6); int xa = Math.Max(0, (int)(x - t.X0) - H / 2 - 6), xb = Math.Min(t.W, (int)(x - t.X0) + H / 2 + 7), ya = Math.Max(0, (int)(y - t.Y0) - H / 2 - 6), yb = Math.Min(t.W, (int)(y - t.Y0) + H / 2 + 7);
            for (int yy = ya; yy < yb; yy++) for (int xx = xa; xx < xb; xx++) { float v = t.At(yy * t.W + xx); if (v > 0) hist[Math.Min(399, (int)(v * 20))]++; }
            int cut = 399, sum = 0; while (cut > 8 && (sum < most / 3 || sum + hist[cut] <= most)) sum += hist[cut--];
            float min = (cut + 1) / 20f; var o = new List<float[]>();
            for (int yy = ya; yy < yb; yy++) for (int xx = xa; xx < xb; xx++) { float v = t.At(yy * t.W + xx); if (v < min) continue; double dx = xx + t.X0 - x, dy = yy + t.Y0 - y; if (dx * dx + dy * dy <= r2) o.Add(new[] { xx + t.X0, yy + t.Y0, v }); }
            if (o.Count > most) { var q = new List<float[]>(most); for (int i = 0; i < most; i++) q.Add(o[(int)((long)i * o.Count / most)]); o = q; }   // many equal cells: every so many-th
            return o;
        }

        // A look with each cell at its and its four neighbours' strongest, for the near score: worked out once for the look in hand.
        static float[] Fat(Half h)
        {
            var mine = MapRoom.Mine; if (mine.FatOf == h) return mine.Fat; if (mine.Fat == null) mine.Fat = new float[H * H]; var v = h.V; var o = mine.Fat;
            for (int y = 1; y < H - 1; y++) for (int i = y * H + 1; i < y * H + H - 1; i++)
            {
                float b = v[i], e; if (!float.IsNaN(b)) { if ((e = v[i - 1]) > b) b = e; if ((e = v[i + 1]) > b) b = e; if ((e = v[i - H]) > b) b = e; if ((e = v[i + H]) > b) b = e; } o[i] = b;
            }
            mine.FatOf = h; return o;
        }
        // The look's mean strength under the map's marks at a pose, as a Z score (how sure it is no chance).
        static double Score(Half h, List<float[]> marks, double x, double y, double yaw, bool near)
        {
            double a = yaw * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a), s = 0, c = H / 2.0; int n = 0; var v = near ? Fat(h) : h.V;
            foreach (var q in marks)
            {
                double dx = q[0] - x, dy = q[1] - y; int lx = (int)(cs * dx - sn * dy + c + 0.5), ly = (int)(sn * dx + cs * dy + c + 0.5); if (lx < 1 || ly < 1 || lx >= H - 1 || ly >= H - 1) continue;
                int i = ly * H + lx; float b = v[i]; if (float.IsNaN(b)) continue;
                s += b; n++;
            }
            if (n < Math.Min(150, marks.Count * 3 / 4) || n < marks.Count / 5) return 0;
            return s / n / h.Sd * Math.Sqrt(n);
        }

        // (2026-12-25, the owner: "careful of ... when a tile is reused in a different spot in the same mission") How widely a
        // look agrees with the map at a pose: the map's marks in squares of Block px, { squares that agree, squares there are }.
        // A tile met again elsewhere agrees by itself, its neighbours do not.
        const int Block = 48;
        static int[] Wide(Sheet t, Half h, double x, double y, double yaw) { return Wide(t, h, x, y, yaw, null, null, 0); }
        // own: only squares in which the look has lines of its own too (their number by the square). A room the one had not come
        // to yet is empty there; that speaks for nothing. said: for each of these, the looks that agreed less those that did not.
        // least: how far over the look's mean a square's marks must lie, in its spreads, on top of being no chance: in a full
        // square a little is no chance either, and says nothing.
        static int SquareOf(Sheet t, double x, double y) { return (int)Math.Floor((x - t.X0) / Block) * 1000 + (int)Math.Floor((y - t.Y0) / Block); }
        static int[] Wide(Sheet t, Half h, double x, double y, double yaw, Dictionary<int, int> own, Dictionary<int, int> said, double least)
        {
            var by = new Dictionary<int, double[]>(); double a = yaw * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a), c = H / 2.0; var v = h.V;
            foreach (var q in Marks(t, x, y, 2500))
            {
                double dx = q[0] - x, dy = q[1] - y; int lx = (int)(cs * dx - sn * dy + c + 0.5), ly = (int)(sn * dx + cs * dy + c + 0.5); if (lx < 1 || ly < 1 || lx >= H - 1 || ly >= H - 1) continue;
                int i = ly * H + lx; float b = v[i]; if (float.IsNaN(b)) continue;
                int k = SquareOf(t, q[0], q[1]); double[] o; if (!by.TryGetValue(k, out o)) by[k] = o = new double[2]; o[0] += b; o[1]++;
            }
            int yes = 0, all = 0; foreach (var e in by) { var o = e.Value; int mine; if (o[1] < 25 || (own != null && (!own.TryGetValue(e.Key, out mine) || mine < 25))) continue; all++; double lies = o[0] / o[1] / h.Sd; bool same = lies * Math.Sqrt(o[1]) > 2 && lies > least; if (same) yes++; if (said != null) { int had; said.TryGetValue(e.Key, out had); said[e.Key] = had + (same ? 1 : -1); } } return new[] { yes, all };
        }

        // Settles a pose near a guess: turn +-yr degrees, shift +-sr map px. Returns { z, x, y, yaw }.
        static double[] Settle(Sheet t, Half h, double x, double y, double yaw, double yr, int sr)
        {
            var m = Marks(t, x, y, 2500); double bz = -1, bx = x, by = y, ba = yaw; if (m.Count < 200) return new[] { 0, x, y, yaw };
            var few = new List<float[]>(m.Count / 2 + 1); for (int i = 0; i < m.Count; i += 2) few.Add(m[i]);   // half of them say which way; all of them the rest
            var tops = new double[(int)(2 * yr + 1 + 1e-6)][]; Share(tops.Length, delegate(int i)
            {
                double a = i - yr; var o = new[] { -1.0, x, y, yaw }; for (int dy = -sr; dy <= sr; dy += 2) for (int dx = -sr; dx <= sr; dx += 2) { double z = Score(h, few, x + dx, y + dy, yaw + a, true); if (z > o[0]) { o[0] = z; o[1] = x + dx; o[2] = y + dy; o[3] = yaw + a; } }
                tops[i] = o;
            });
            foreach (var o in tops) if (o[0] > bz) { bz = o[0]; bx = o[1]; by = o[2]; ba = o[3]; }
            double st = 1, sa = 0.5; bz = Score(h, m, bx, by, ba, false);
            while (st >= 0.24)
            {
                double z0 = bz, cx = bx, cy = by, ca = ba;
                for (int k = 0; k < 27; k++) { if (k == 13) continue; double x1 = cx + (k % 3 - 1) * st, y1 = cy + (k / 3 % 3 - 1) * st, a1 = ca + (k / 9 - 1) * sa, z = Score(h, m, x1, y1, a1, false); if (z > bz) { bz = z; bx = x1; by = y1; ba = a1; } }
                if (!(bz > z0)) { st /= 2; sa /= 2; }   // so written that a score that is no number ends it too
            }
            return new[] { bz, bx, by, ba };
        }

        // ---- finding a look with no guess: every turn, every place (by Fourier transform on cells of Cell map px) -----
        // (2026-12-25, a ten-minute mission's map took many minutes: cells of 2 took 3 s a search on a small map, 11 s on a
        // large one.) Cells of 4 need a quarter of the work; they only name the places, Settle then tells them apart.
        const int Cell = 4;
        class Fft
        {
            public readonly int M; readonly float[][] tc, ts, ti; readonly int[] rev;   // each stage's turns: cos, -sin, and sin for the way back
            public Fft(int m)
            {
                M = m; tc = new float[m][]; ts = new float[m][]; ti = new float[m][]; rev = new int[m];
                for (int h = 1; h < m; h *= 2) { tc[h] = new float[h]; ts[h] = new float[h]; ti[h] = new float[h]; for (int k = 0; k < h; k++) { tc[h][k] = (float)Math.Cos(Math.PI * k / h); ts[h][k] = (float)-Math.Sin(Math.PI * k / h); ti[h][k] = -ts[h][k]; } }
                for (int i = 1; i < m; i++) rev[i] = rev[i >> 1] >> 1 | ((i & 1) != 0 ? m >> 1 : 0);
            }
            void Row(float[] re, float[] im, int o, bool inv)
            {
                for (int i = 0; i < M; i++) { int j = rev[i]; if (j > i) { float t = re[o + i]; re[o + i] = re[o + j]; re[o + j] = t; t = im[o + i]; im[o + i] = im[o + j]; im[o + j] = t; } }
                for (int i = o; i < o + M; i += 2) { float r = re[i + 1], q = im[i + 1]; re[i + 1] = re[i] - r; im[i + 1] = im[i] - q; re[i] += r; im[i] += q; }
                for (int len = 4; len <= M; len <<= 1)
                {
                    int half = len >> 1; var wc = tc[half]; var ws = inv ? ti[half] : ts[half];
                    for (int i = o; i < o + M; i += len)
                        for (int k = 0; k < wc.Length; k++)
                        {
                            int a = i + k, j = a + half; float wr = wc[k], wi = ws[k], br = re[j], bi = im[j], xr = br * wr - bi * wi, xi = br * wi + bi * wr, ar = re[a], ai = im[a];
                            re[j] = ar - xr; im[j] = ai - xi; re[a] = ar + xr; im[a] = ai + xi;
                        }
                }
            }
            static void Turn(float[] a, int m) { const int B = 32; for (int y0 = 0; y0 < m; y0 += B) for (int x0 = y0; x0 < m; x0 += B) for (int y = y0; y < y0 + B; y++) for (int x = x0 == y0 ? y + 1 : x0; x < x0 + B; x++) { float t = a[y * m + x]; a[y * m + x] = a[x * m + y]; a[x * m + y] = t; } }
            // Both ways without turning the picture back: forward leaves it turned, the way back begins from that.
            public void Go(float[] re, float[] im, bool inv, int rows) { for (int y = 0; y < rows; y++) Row(re, im, y * M, inv); Turn(re, M); Turn(im, M); for (int y = 0; y < M; y++) Row(re, im, y * M, inv); }
        }
        public static double TurnStep = 3;
        // How many processors the work after a mission may use (Work sets it: a quarter of them, four at most). What is shared
        // out is independent, so the map is the same whatever their number. The pool's threads take the map thread's low
        // priority meanwhile: the game goes first.
        public static int Threads = 1; static System.Threading.ThreadPriority calm = System.Threading.ThreadPriority.BelowNormal; [ThreadStatic] static bool own;
        static void Quiet(bool on) { if (!own) System.Threading.Thread.CurrentThread.Priority = on ? calm : System.Threading.ThreadPriority.Normal; }
        static void Share(int n, Action<int> one)
        {
            if (Threads < 2 || n < 2) { for (int i = 0; i < n; i++) one(i); return; }
            bool was = own; own = true; try { Parallel.For(0, n, new ParallelOptions { MaxDegreeOfParallelism = Threads }, delegate { Quiet(true); return 0; }, delegate(int i, ParallelLoopState st, int x) { one(i); return x; }, delegate(int x) { Quiet(false); }); } finally { own = was; }
        }
        // The best few places: { peak over the spread, x, y, yaw } in map px.
        static List<double[]> Search(Sheet t, Half h, int most, double[] by)
        {
            // by: { x, y, r }: the arrow lies within r of x, y (null: anywhere on the map).
            
            // The part of the map that is known, plus a look's width.
            float least = t.Count > 3 ? 2f : 0f; int bx0 = t.W, by0 = t.W, bx1 = 0, by1 = 0; for (int y = 0; y < t.W; y += 2) for (int x = 0; x < t.W; x += 2) if (t.At(y * t.W + x) > least) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
            if (by != null) { int e = (int)by[2] + H / 2; bx0 = Math.Max(bx0, (int)by[0] - t.X0 - e); bx1 = Math.Min(bx1, (int)by[0] - t.X0 + e); by0 = Math.Max(by0, (int)by[1] - t.Y0 - e); by1 = Math.Min(by1, (int)by[1] - t.Y0 + e); }
            var o = new List<double[]>(); if (bx1 <= bx0 || by1 <= by0) return o;
            int q = H / Cell, need = (Math.Max(bx1 - bx0, by1 - by0) + H / 2) / Cell, m = 128;   // (the ends may wrap round: only places with under a quarter of the look on the map)
            while (m < need && m < 1024) m *= 2;
            var fft = new Fft(m); var ar = MapRoom.Take(m * m); var ai = MapRoom.Take(m * m); Array.Clear(ar, 0, ar.Length); Array.Clear(ai, 0, ai.Length);
            for (int y = 0; y < m; y++) for (int x = 0; x < m; x++) { int sx = bx0 + Cell * x, sy = by0 + Cell * y; if (sx + Cell > t.W || sy + Cell > t.W || sx > bx1 || sy > by1) continue; float v = float.MinValue; for (int k = 0; k < Cell * Cell; k++) v = Math.Max(v, t.At((sy + k / Cell) * t.W + sx + k % Cell)); ar[y * m + x] = Math.Min(4, v); }
            Balance(ar); fft.Go(ar, ai, false, m);
            var hv = h.V; var v0 = new float[q * q]; for (int y = 0; y < q; y++) for (int x = 0; x < q; x++) { float b = float.MinValue; int no = 0; for (int k = 0; k < Cell * Cell; k++) { float e = hv[(Cell * y + k / Cell) * H + Cell * x + k % Cell]; if (float.IsNaN(e)) no++; else if (e > b) b = e; } v0[y * q + x] = no > Cell * Cell / 4 ? float.NaN : b; }
            double mean = 0; int cn = 0; foreach (var v in v0) if (!float.IsNaN(v)) { mean += v; cn++; } mean /= Math.Max(1, cn); for (int i = 0; i < v0.Length; i++) v0[i] = float.IsNaN(v0[i]) ? 0 : v0[i] - (float)mean;
            int turns = (int)(360 / TurnStep);
            Func<float[][]> room = delegate { return new[] { MapRoom.Take(m * m), MapRoom.Take(m * m), MapRoom.Take(m * m), MapRoom.Take(m * m) }; };
            Action<float[][]> back = delegate(float[][] b4) { foreach (var a in b4) MapRoom.Give(a); };
            Func<int, ParallelLoopState, float[][], float[][]> one = delegate(int pair, ParallelLoopState st, float[][] b4)
            {
                int k = 2 * pair; var re = b4[0]; var im = b4[1]; var r2 = b4[2]; var i2 = b4[3];
                // Two turns in one transform (one in the real part, one in the imaginary): the answer comes back the same way.
                Array.Clear(re, 0, re.Length); Array.Clear(im, 0, im.Length);
                for (int e = 0; e < 2; e++)
                {
                    double a = (k + e) * TurnStep * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a), c = q / 2.0; var to = e == 0 ? re : im;
                    for (int y = 0; y < q; y++) for (int x = 0; x < q; x++) { double dx = x - c, dy = y - c; int lx = (int)(cs * dx - sn * dy + c + 0.5), ly = (int)(sn * dx + cs * dy + c + 0.5); if ((uint)lx < (uint)q && (uint)ly < (uint)q) to[y * m + x] = v0[ly * q + lx]; }
                }
                fft.Go(re, im, false, q);
                // z = a + ib (two real pictures); wanted: A conj(Fa) + i A conj(Fb) = A conj(Fa - i Fb) = A Fz(-k) ... since conj(Fa)(k) = Fa(-k).
                                for (int y = 0; y < m; y++) { int my = (m - y) % m; for (int x = 0; x < m; x++) { int i = y * m + x, j = my * m + (m - x) % m; float pr = re[j], pi = im[j]; r2[i] = ar[i] * pr - ai[i] * pi; i2[i] = ar[i] * pi + ai[i] * pr; } }
                fft.Go(r2, i2, true, m);
                for (int e = 0; e < 2; e++)
                {
                    var r = e == 0 ? r2 : i2; double sq = 0; int bi = -1;
                    // (2026-12-26) Asked for near a place, the best of what lies near it: the turn's best of all was mostly somewhere
                    // else, and the right place never came to be looked at.
                    for (int i = 0; i < r.Length; i++)
                    {
                        sq += (double)r[i] * r[i]; if (bi >= 0 && !(r[i] > r[bi])) continue;
                        if (by != null) { int cx = i % m, cy = i / m; if (cx > m - q) cx -= m; if (cy > m - q) cy -= m; double fx = t.X0 + bx0 + Cell * (cx + q / 2.0) - by[0], fy = t.Y0 + by0 + Cell * (cy + q / 2.0) - by[1]; if (fx * fx + fy * fy > (by[2] + 2 * Cell) * (by[2] + 2 * Cell)) continue; }
                        bi = i;
                    }
                    if (bi < 0) continue;
                    double z = r[bi] / Math.Sqrt(sq / r.Length); int px = bi % m, py = bi / m; if (px > m - q) px -= m; if (py > m - q) py -= m;
                    lock (o) o.Add(new[] { z, t.X0 + bx0 + Cell * (px + q / 2.0), t.Y0 + by0 + Cell * (py + q / 2.0), (k + e) * TurnStep });
                }
                return b4;
            };
            if (Threads < 2) { var b4 = room(); for (int i = 0; i < turns / 2; i++) one(i, null, b4); back(b4); }
            else Parallel.For(0, turns / 2, new ParallelOptions { MaxDegreeOfParallelism = m > 512 ? Math.Min(2, Threads) : Threads }, delegate { Quiet(true); return room(); }, one, delegate(float[][] b4) { back(b4); Quiet(false); });
            MapRoom.Give(ar); MapRoom.Give(ai);
            o.Sort(delegate(double[] a, double[] b) { return b[0].CompareTo(a[0]); });
            var keep = new List<double[]>(); foreach (var c in o) { bool near = false; foreach (var d in keep) if (Math.Abs(((c[3] - d[3]) % 360 + 540) % 360 - 180) < 7 && Math.Abs(c[1] - d[1]) < 12 && Math.Abs(c[2] - d[2]) < 12) near = true; if (!near) keep.Add(c); if (keep.Count >= most) break; }
            return keep;
        }
        static void Balance(float[] a) { double s = 0; int n = 0; foreach (var v in a) if (v != 0) { s += v; n++; } float m = (float)(s / Math.Max(1, n)); for (int i = 0; i < a.Length; i++) if (a[i] != 0) a[i] -= m; }

        // ---- the joined maps ----------------------------------------------------------------------------------------
        // A look belongs when its Z on the map is MinJoin or more and well over the next place's (MinLead times). Measured on
        // full pictures 20 s apart: right places 30 to 80, wrong ones up to 18; the first pair of a map, which is a
        // single look's worth, 13 and up against 8. A guess from the reader's own page needs less (MinGuess).
        public static double MinJoin = 22, MinPair = 11, MinGuess = 14, MinLead = 1.35;
        public Action<string> Log;            // for measuring
        class Joined { public Sheet T; public int Level; public List<Half> In = new List<Half>(); }
        readonly List<Joined> maps = new List<Joined>();

        // (2026-12-25) Searches with no guess take a second or more each, and looks that fit nowhere ask for them again and
        // again: what is left of them for this stage of the join (1: a map up to some 700 map px, 4: a large one). Looks
        // the reader followed need none, so when they are used up only the odd look stays out.
        // (2026-12-26, a mission that came four times to the same rooms: they were drawn three times, because looks that fit
        // nowhere had used up the searches before the maps were laid on each other) A look the reader placed is not looked for
        // while others are still being laid: with its neighbours it begins a map of its own, and two maps are far clearer than
        // one look. The maps' joining has searches of its own, some for every pair.
        double left; public static double Searches = 40, PairSearches = 12; public int Searched; bool late;
        double[] Find(Sheet t, Half h, double[] by)
        {
            if (left <= 0) return new double[5]; double cost = Math.Max(1, by != null ? (2 * by[2] + H) / 700 : t.W / 700.0); left -= Math.Min(4, cost); Searched++;
            // { z, x, y, yaw, the next place's z }
            var all = new List<double[]>(); foreach (var c in Search(t, h, 6, by)) all.Add(Settle(t, h, c[1], c[2], c[3], 3, 6));
            all.Sort(delegate(double[] a, double[] b) { return b[0].CompareTo(a[0]); }); if (all.Count == 0) return new double[5];
            double next = 0; foreach (var c in all) if (Far(c, all[0])) { next = c[0]; break; }
            return new[] { all[0][0], all[0][1], all[0][2], all[0][3], next };
        }
        static bool Far(double[] a, double[] b) { return Math.Abs(a[1] - b[1]) > 8 || Math.Abs(a[2] - b[2]) > 8 || Math.Abs(((a[3] - b[3]) % 360 + 540) % 360 - 180) > 6; }

        // The pose a look should have on a joined map, from the nearest look in time of the same reader page there.
        static double[] Guess(Joined m, WideLook k)
        {
            if (!k.Posed) return null; WideLook n = null; foreach (var h in m.In) if (h.K.Posed && h.K.Page == k.Page && (n == null || Math.Abs(h.K.At - k.At) < Math.Abs(n.At - k.At))) n = h.K;
            if (n == null) return null;
            double[] p = Carry(n, k.Nx, k.Ny); return new[] { p[0], p[1], n.Yaw + k.Nyaw - n.Nyaw };
        }
        // A point of the reader's page in the joined map's frame, by a look that has both. Both frames show a point q at
        // R(yaw)(q - arrow) in the look, so q' = arrow' + R(yaw - yaw')(q - arrow) with y down and the turn as in Lay.
        public static double[] Carry(WideLook n, double x, double y)
        {
            double a = (n.Nyaw - n.Yaw) * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), dx = x - n.Nx, dy = y - n.Ny;
            return new[] { n.X + c * dx - s * dy, n.Y + s * dx + c * dy };
        }

        void Put(Joined m, Half h, double[] p) { h.K.Map = maps.IndexOf(m); h.K.X = p[1]; h.K.Y = p[2]; h.K.Yaw = p[3]; h.K.Z = p[0]; Lay(m.T, h, p[1], p[2], p[3]); m.In.Add(h); if (Log != null) Log(string.Format("{0} map {1} z {2:0.0} at {3:0} {4:0} turn {5:0.0}", h.K.At, h.K.Map, p[0], p[1], p[2], p[3])); }
        public static double Pace = 30;       // map px a second
        // The reader followed the way from a look already on the map to this one without a break: seconds apart, no jump.
        // Its word is then nearly enough by itself, and the map has only to agree (chance alone reaches about 4).
        public static double MinNext = 5;
        static bool Follows(WideLook a, WideLook b)
        {
            double dt = Math.Abs(a.At - b.At) / 1000.0; if (!a.Posed || !b.Posed || a.Page != b.Page || a.Level != b.Level || dt > 15) return false;
            double dx = a.Nx - b.Nx, dy = a.Ny - b.Ny; return Math.Sqrt(dx * dx + dy * dy) < 10 + Pace * dt;
        }
        static bool Next(Joined m, WideLook k) { foreach (var h in m.In) if (Follows(h.K, k)) return true; return false; }
        static bool Fits(double[] b) { return b[0] >= MinJoin && b[0] >= MinLead * b[4]; }
        // A look placed by its looks alone, on a map that has some already: the tiles around must agree too, not one tile only.
        static bool Around(Joined m, Half h, double[] p) { if (m.In.Count < 8) return true; var q = Wide(m.T, h, p[1], p[2], p[3]); return q[0] * 2 >= q[1]; }
        public static int EarlyTries = 3;
        bool Try(Joined m, Half h)
        {
            var g = Guess(m, h.K);
            if (g != null) { var s = Settle(m.T, h, g[0], g[1], g[2], 4, 8); if (Next(m, h.K) ? s[0] >= MinNext : s[0] >= MinGuess && Around(m, h, s)) { Put(m, h, s); return true; } }
            // Near the look before it first (nobody walks faster than Pace), then the whole map; a look that did not fit is
            // tried again only once the map has grown by half.
            // (2026-12-26, two real missions: 25 of 39 searches went to two pictures of the loading, asked for again at every
            // growth) After EarlyTries it waits until the map is whole, when each gets its searches afresh.
            int was; if (h.Tried.TryGetValue(m, out was) && m.In.Count < was * 1.5 + 1) return false; if (!late && h.Searched >= EarlyTries) return false; h.Tried[m] = m.In.Count; h.Searched++;
            WideLook n = null; foreach (var q in m.In) if (n == null || Math.Abs(q.K.At - h.K.At) < Math.Abs(n.At - h.K.At)) n = q.K;
            double far = 60 + Pace * Math.Abs(n.At - h.K.At) / 1000.0; double[] b = null;
            if (far < 250 && far + H / 2 < m.T.W / 2) { b = Find(m.T, h, new[] { n.X, n.Y, far }); if (Fits(b) && Around(m, h, b)) { Put(m, h, b); return true; } }   // (else nearly the whole map anyway)
            if (h.K.Posed && !late) return false;
            b = Find(m.T, h, null); if (!Fits(b) || !Around(m, h, b)) return false;
            Put(m, h, b); return true;
        }

        // Lays every look. Quick enough for the time after a mission (about a second a look without a guess), never in one.
        public void Join() { Join(null); }
        public void Join(Func<bool> stop)
        {
            List<WideLook> looks; lock (Gate) looks = new List<WideLook>(Looks);
            maps.Clear(); var wait = new List<Half>(); int since = 0, seen = 0; left = Searches; Searched = 0; late = false;
            foreach (var k in looks)
            {
                if (stop != null && stop()) return;
                if (++seen % 40 == 0) Clean(); k.Map = -1; var h = HalfOf(k); bool done = false;
                for (int i = maps.Count - 1; i >= 0 && !done; i--) if (maps[i].Level == k.Level) done = Try(maps[i], h);
                if (!done && k.Posed) { done = Begin(wait, h); if (done) since = 3; }
                if (!done)
                {
                    // Two looks that fit each other, seen from another place or turn (else the scene behind fits too), begin a map.
                    for (int i = wait.Count - 1; i >= 0 && i >= wait.Count - 5 && !done; i--)
                    {
                        if (wait[i].K.Level != k.Level) continue;
                        var m = new Joined { T = new Sheet(H + 160, -H / 2 - 80, -H / 2 - 80), Level = k.Level }; Lay(m.T, wait[i], 0, 0, 0);
                        // Both on one page of the reader's: it says how they lie; else every turn and place is tried.
                        double[] b = null; var wk = wait[i].K; if (k.Posed && wk.Posed && wk.Page == k.Page) { wk.X = wk.Y = wk.Yaw = 0; var c = Carry(wk, k.Nx, k.Ny); b = Settle(m.T, h, c[0], c[1], k.Nyaw - wk.Nyaw, 3, 6); if (b[0] < MinPair) { if (Follows(wk, k)) continue; b = null; } }
                        if (b == null) { b = Find(m.T, h, null); if (b[0] < MinPair || b[0] < MinLead * b[4]) continue; }
                        if (!Far(b, new double[] { 0, 0, 0, 0 })) continue;
                        maps.Add(m); var first = wait[i]; wait.RemoveAt(i); m.T = new Sheet(H + 160, -H / 2 - 80, -H / 2 - 80); Put(m, first, new double[] { 0, 0, 0, 0 }); Put(m, h, b); done = true; since = 3;
                    }
                }
                if (!done) { wait.Add(h); continue; }
                if (++since >= 4) { since = 0; Again(wait, 8, stop); }
            }
            // Two maps of one level that met later, the ones with most looks first. Pass 0: the reader's word, or a clear piece of
            // the one on the other; 1: more pieces, and where the walk went on; 2: the smaller one's surest looks. A pair is
            // asked again once the two have grown by a third.
            double most = 5 * Searches; var asked = new Dictionary<string, int>();
            for (int pass = 0; pass < 3; )
            {
                var pairs = new List<Joined[]>(); bool met = false;
                foreach (var a in maps) foreach (var b in maps) if (a != b && a.Level == b.Level && b.In.Count > 0 && (a.In.Count > b.In.Count || (a.In.Count == b.In.Count && maps.IndexOf(a) < maps.IndexOf(b)))) pairs.Add(new[] { a, b });
                pairs.Sort(delegate(Joined[] p, Joined[] q) { int c = q[1].In.Count.CompareTo(p[1].In.Count); if (c == 0) c = q[0].In.Count.CompareTo(p[0].In.Count); if (c == 0) c = maps.IndexOf(p[0]).CompareTo(maps.IndexOf(q[0])); return c != 0 ? c : maps.IndexOf(p[1]).CompareTo(maps.IndexOf(q[1])); });
                foreach (var p in pairs)
                {
                    if (stop != null && stop()) return;
                    string pair = pass + " " + maps.IndexOf(p[0]) + " " + maps.IndexOf(p[1]); int was, now = p[0].In.Count + p[1].In.Count; if (asked.TryGetValue(pair, out was) && now * 3 < was * 4) continue; asked[pair] = now;
                    left = Math.Min(PairSearches, most); most -= left; met = Merge(p[0], p[1], pass); most += Math.Max(0, left); if (met) break;
                }
                pass = met ? 0 : pass + 1;
            }
            left = Searches; late = true; foreach (var h in wait) h.Tried.Clear(); for (int n = 0; n < 3 && Again(wait, int.MaxValue, stop) > 0; n++) { }
        }
        // A map begun by the reader's word: three to six looks it followed without a break, laid as it says; begun when most
        // of them agree with the others' lines. (One look alone is too thin to be sure of; the scene behind drowns it.)
        bool Begin(List<Half> wait, Half h)
        {
            var c = new List<Half> { h }; for (int i = wait.Count - 1; i >= 0 && c.Count < 6; i--) if (Follows(wait[i].K, c[c.Count - 1].K)) c.Add(wait[i]);
            if (c.Count < 3) return false; c.Reverse();
            var o = c[0].K; o.X = o.Y = o.Yaw = 0; var at = new List<double[]>(); foreach (var q in c) { var p = Carry(o, q.K.Nx, q.K.Ny); at.Add(new[] { 0, p[0], p[1], q.K.Nyaw - o.Nyaw }); }
            if (!Far(at[0], at[at.Count - 1])) return false;   // all from one spot: the scene behind would agree too
            int good = 0; for (int i = 0; i < c.Count; i++)
            {
                var t = new Sheet(H + 160, -H / 2 - 80, -H / 2 - 80); for (int j = 0; j < c.Count; j++) if (j != i) Lay(t, c[j], at[j][1], at[j][2], at[j][3]);
                var s = Settle(t, c[i], at[i][1], at[i][2], at[i][3], 2, 4); at[i][0] = s[0]; if (s[0] >= MinNext) good++;
            }
            if (good * 3 < c.Count * 2) return false;
            var m = new Joined { T = new Sheet(H + 160, -H / 2 - 80, -H / 2 - 80), Level = h.K.Level }; maps.Add(m);
            for (int i = 0; i < c.Count; i++) { Put(m, c[i], at[i]); wait.Remove(c[i]); }
            return true;
        }
        // (2026-12-25, the owner: "It shows two like separate images. But you can clearly see one of the tiles between the two is
        // the same") The piece of a joined map a look would show from a place, as a look: all its looks together, so far clearer
        // than any one of them.
        static Half Window(Sheet t, double x, double y)
        {
            var o = new Half { K = new WideLook { X = x, Y = y }, V = new float[H * H] }; double s = 0, q = 0; int n = 0; int bx = (int)Math.Round(x) - H / 2 - t.X0, by = (int)Math.Round(y) - H / 2 - t.Y0;
            for (int yy = 0; yy < H; yy++) for (int xx = 0; xx < H; xx++)
            {
                int i = yy * H + xx, sx = bx + xx, sy = by + yy; o.V[i] = float.NaN; if ((uint)sx >= (uint)t.W || (uint)sy >= (uint)t.W) continue; int j = sy * t.W + sx; if (t.C[j] < 1) continue;
                float v = Math.Max(-1, Math.Min(6, t.At(j))); o.V[i] = v; s += v; q += v * v; n++;
            }
            float m = (float)(s / Math.Max(1, n)); o.Sd = (float)Math.Sqrt(Math.Max(0.01, q / Math.Max(1, n) - m * m)); for (int i = 0; i < o.V.Length; i++) o.V[i] -= m; return o;
        }
        // The two maps' clear pieces laid on each other, from up to four places far apart: two of them must say the same, or
        // one be far surer than chance.
        bool MergeWhole(Joined a, Joined b, int most)
        {
            var from = new List<Half>(); foreach (var h in b.In) { bool near = false; foreach (var q in from) if (Math.Abs(q.K.X - h.K.X) + Math.Abs(q.K.Y - h.K.Y) < 80) near = true; if (!near && from.Count < most) from.Add(Window(b.T, h.K.X, h.K.Y)); }
            var said = new List<WideLook>(); WideLook sure = null;
            foreach (var h in from)
            {
                var f = Find(a.T, h, null); if (Log != null) Log("whole piece z " + f[0].ToString("0.0") + " next " + f[4].ToString("0.0") + " turn " + f[3].ToString("0")); if (f[0] < MinJoin || f[0] < 1.15 * f[4]) continue;
                var n = new WideLook { X = f[1], Y = f[2], Yaw = f[3], Nx = h.K.X, Ny = h.K.Y, Z = f[0] };
                foreach (var o in said) { var p = Carry(o, n.Nx, n.Ny); if (Math.Abs(p[0] - n.X) + Math.Abs(p[1] - n.Y) < 10 && Math.Abs(((o.Yaw - n.Yaw) % 360 + 540) % 360 - 180) < 4) sure = n; }
                if (f[0] >= 2 * MinJoin && f[0] >= 1.6 * f[4]) sure = n; said.Add(n); if (sure != null) break;
            }
            return sure != null && Alike(a, b, sure, false) && Move(a, b, sure);
        }
        // (2026-12-26, a real mission replayed three times over: two parts of the level that both had one kind of room were laid
        // on each other by it) Two maps that are one place agree wherever both know something, not in one room only: all of the
        // smaller one, looked at from every place it was taken from, in squares (Wide).
        // (The same day, the first Windows run) near: the walk itself led from the one to the other, so it needs less: a piece of a
        // few looks lies a px or two off, and its squares agree only a little (8 of 12 in a real mission, rightly). Found by the
        // lines alone, the squares must agree clearly: the same rooms did in all of them, also in two real missions;
        // two parts sharing a hall in 54 % at most (Windows, six made-up scenes).
        public static double MinAlike = 0.75, MinAlikeNear = 0.55, MinLies = 0.7;
        bool Alike(Joined a, Joined b, WideLook n, bool near)
        {
            int yes = 0; var said = new Dictionary<int, int>(); var from = new List<WideLook>(); foreach (var h in b.In) { bool by = false; foreach (var q in from) if (Math.Abs(q.X - h.K.X) + Math.Abs(q.Y - h.K.Y) < 60) by = true; if (!by) from.Add(h.K); }
            foreach (var k in from)
            {
                var c = Carry(n, k.X, k.Y); var v = Window(b.T, k.X, k.Y); var e = Settle(a.T, v, c[0], c[1], n.Yaw - n.Nyaw, 2, 6); var on = new WideLook { X = e[1], Y = e[2], Yaw = e[3], Nx = k.X, Ny = k.Y };
                var own = new Dictionary<int, int>(); foreach (var q in Marks(b.T, k.X, k.Y, 2500)) { var at = Carry(on, q[0], q[1]); int i = SquareOf(a.T, at[0], at[1]), had; own.TryGetValue(i, out had); own[i] = had + 1; }
                Wide(a.T, v, e[1], e[2], e[3], own, said, near ? 0 : MinLies);
            }
            int all = said.Count; foreach (int vote in said.Values) if (vote > 0) yes++;
            if (Log != null) { var k = b.In[0].K; var o = a.In[0].K; var c = Carry(n, k.X, k.Y); Log("alike " + yes + " of " + all + " | " + o.At + " " + o.X + " " + o.Y + " " + o.Yaw + " | " + k.At + " " + c[0] + " " + c[1] + " " + (n.Yaw + k.Yaw - n.Nyaw)); }
            return yes >= (near ? MinAlikeNear : MinAlike) * all;
        }
        bool Move(Joined a, Joined b, WideLook n)
        {
            var all = b.In; b.In = new List<Half>();
            foreach (var q in all) { var c = Carry(n, q.K.X, q.K.Y); var s = Settle(a.T, q, c[0], c[1], n.Yaw + q.K.Yaw - n.Nyaw, 3, 6); Put(a, q, s[0] >= MinGuess ? s : new[] { s[0], c[0], c[1], n.Yaw + q.K.Yaw - n.Nyaw }); }
            return true;
        }
        // (2026-12-26, a real mission drawn as two halves, one hall on both) The reader lost the way for two seconds and began
        // anew. The first looks after that still showed the rooms behind clearly, but the piece they began soon showed rooms
        // that nobody had found while the other was looked at: there the two maps rightly differ, and all that weighs whole
        // pieces said no. So single looks from either side of the break are laid on the other map, near where the player was:
        // two of them, each sure by itself and agreeing with what lies round it, must say the same.
        public static int SeamLooks = 6; public int Seams;
        bool MergeSeam(Joined a, Joined b)
        {
            WideLook p = null, q = null; long gap = (long)(NearS * 1000);
            foreach (var x in b.In) foreach (var y in a.In) { long d = Math.Abs(x.K.At - y.K.At); if (d < gap) { gap = d; p = x.K; q = y.K; } }
            if (p == null || a.Level >= CornerLevel) return false; for (long t = Math.Min(p.At, q.At); t <= Math.Max(p.At, q.At); t += 50) if (Blinked(t, t)) return false;   // (a teleport: anywhere)
            double had = left; left = 8 * SeamLooks;   // (searches of its own: they are few, and near)
            for (int way = 0; way < 2; way++)
            {
                var on = way == 0 ? a : b; var was = way == 0 ? q : p; var said = new List<WideLook>();
                var near = new List<Half>(way == 0 ? b.In : a.In); near.Sort(delegate(Half x, Half y) { int c = Math.Abs(x.K.At - was.At).CompareTo(Math.Abs(y.K.At - was.At)); return c != 0 ? c : x.K.At.CompareTo(y.K.At); });
                for (int i = 0; i < near.Count && i < SeamLooks && left > 0; i++)
                {
                    var k = near[i].K; double r = Math.Min(400, 60 + Pace * Math.Abs(k.At - was.At) / 1000.0);
                    var f = Find(on.T, near[i], new[] { was.X, was.Y, r }); if (Log != null) Log("seam look " + k.At + " z " + f[0].ToString("0.0") + " next " + f[4].ToString("0.0") + " at " + f[1].ToString("0") + " " + f[2].ToString("0") + " turn " + (f[3] - k.Yaw).ToString("0")); if (!Fits(f) || !Around(on, near[i], f)) continue;
                    // (how b lies on a, whichever of the two the look was laid on)
                    var n = way == 0 ? new WideLook { X = f[1], Y = f[2], Yaw = f[3], Nx = k.X, Ny = k.Y, Nyaw = k.Yaw, Z = f[0] } : new WideLook { X = k.X, Y = k.Y, Yaw = k.Yaw, Nx = f[1], Ny = f[2], Nyaw = f[3], Z = f[0] };
                    foreach (var o in said) { var c = Carry(o, n.Nx, n.Ny); if (Math.Abs(c[0] - n.X) + Math.Abs(c[1] - n.Y) < 10 && Math.Abs(((o.Yaw - o.Nyaw - n.Yaw + n.Nyaw) % 360 + 540) % 360 - 180) < 4) { Seams++; left = had; return Move(a, b, n); } }
                    said.Add(n);
                }
            }
            left = had; return false;
        }
        bool Merge(Joined a, Joined b, int pass)
        {
            if (pass == 0) return MergeRead(a, b) || MergeSeam(a, b) || MergeWhole(a, b, 2);
            if (pass == 1) return MergeWhole(a, b, 4) || MergeNear(a, b);
            var sure = new List<Half>(b.In); sure.Sort(delegate(Half p, Half q) { return q.K.Z.CompareTo(p.K.Z); });
            for (int i = 0; i < Math.Min(3, sure.Count); i++)
            {
                var h = sure[i]; int was; if (h.Tried.TryGetValue(a, out was) && was == a.In.Count) continue; h.Tried[a] = a.In.Count;
                var f = Find(a.T, h, null); if (!Fits(f)) continue;
                var n = new WideLook { X = f[1], Y = f[2], Yaw = f[3], Nx = h.K.X, Ny = h.K.Y, Nyaw = h.K.Yaw };
                if (Log != null) Log(h.K.At + " joins two maps, z " + f[0].ToString("0.0"));
                if (Alike(a, b, n, false)) return Move(a, b, n);
            }
            return false;
        }
        // (2026-12-25, a run to the extraction) New rooms, the old ones out of sight and few looks: a map of its own was begun
        // there, and nothing the two maps share could join them. But the reader had followed the way from the one to the other
        // without a break. Then its word says how they lie, the lines only by how many px it had drifted.
        public int Reads;
        bool MergeRead(Joined a, Joined b)
        {
            // Of the looks on both sides the two that lie surest: one hardly placed itself (the last before the lines ran out) would
            // turn the whole piece with it.
            WideLook p = null, q = null; double sure = -1; foreach (var x in b.In) foreach (var y in a.In) { double z = Math.Min(x.K.Z, y.K.Z); if (z > sure && Follows(y.K, x.K)) { sure = z; p = x.K; q = y.K; } }
            if (p == null) return false; long gap = Math.Abs(p.At - q.At); for (long t = Math.Min(p.At, q.At); t <= Math.Max(p.At, q.At); t += 50) if (Blinked(t, t)) return false;
            var at = Carry(q, p.Nx, p.Ny); double turn = q.Yaw + p.Nyaw - q.Nyaw - p.Yaw; var s = Settle(a.T, Window(b.T, p.X, p.Y), at[0], at[1], turn, 3, 8);
            if (s[0] < MinNext) s = new[] { s[0], at[0], at[1], turn }; if (Log != null) Log("read piece z " + s[0].ToString("0.0") + " moved " + (Math.Abs(s[1] - at[0]) + Math.Abs(s[2] - at[1])).ToString("0") + " turn " + (s[3] - turn).ToString("0.0") + " after " + gap + " ms");
            Reads++; return Move(a, b, new WideLook { X = s[1], Y = s[2], Yaw = s[3], Nx = p.X, Ny = p.Y, Z = s[0] });
        }
        // (2026-12-25, the owner, of a finished map: "It looks really rough") A mission's first room was drawn twice, on a map of
        // its own and on the big one: too little of it showed on both for the bars of MergeWhole, which know nothing of where
        // to look. The player walked from one map to the other, though: where they left the first is a few steps from where the
        // other goes on. Every way of laying the one on the other that keeps to that is weighed by all the two maps have in
        // common, not by one look's circle, and against the same ways laid at random: right ones stand far out of those.
        public static double NearS = 20, NearMin = 8, NearLead = 1.25; public int Nears;
        bool MergeNear(Joined a, Joined b)
        {
            WideLook p = null, q = null; long gap = (long)(NearS * 1000);
            foreach (var x in b.In) foreach (var y in a.In) { long d = Math.Abs(x.K.At - y.K.At); if (d < gap) { gap = d; p = x.K; q = y.K; } }
            if (p == null || a.Level >= CornerLevel) return false; for (long t = Math.Min(p.At, q.At); t <= Math.Max(p.At, q.At); t += 50) if (Blinked(t, t)) return false;   // (a teleport: anywhere)
            double reach = 60 + Pace * gap / 1000.0; var c = Cells(b.T); if (c.Count < 900) return false; var from = new List<WideLook> { p };
            foreach (var h in b.In) { bool near = false; foreach (var o in from) if (Math.Abs(o.X - h.K.X) + Math.Abs(o.Y - h.K.Y) < 60) near = true; if (!near && from.Count < 4) from.Add(h.K); }
            var ways = new List<double[]>();   // { score, where k comes to lie (x, y), the turn, which k }
            for (int f = 0; f < from.Count && left > 0; f++)
            {
                var k = from[f]; double r = reach + Math.Sqrt((k.X - p.X) * (k.X - p.X) + (k.Y - p.Y) * (k.Y - p.Y)); left -= Math.Min(4, Math.Max(1, (2 * r + H) / 700)); Searched++;
                foreach (var w in Search(a.T, Window(b.T, k.X, k.Y), 10, new[] { q.X, q.Y, r }))
                {
                    var at = Carry(new WideLook { X = w[1], Y = w[2], Yaw = w[3], Nx = k.X, Ny = k.Y }, p.X, p.Y); if (Math.Abs(at[0] - q.X) + Math.Abs(at[1] - q.Y) <= 1.5 * reach) ways.Add(new[] { 0, w[1], w[2], w[3], f });
                }
            }
            // The eight best settled, each round the place it was found by: turned round a far one the lines would only slide off
            // each other. A few px and degrees off thin lines miss each other: all of them first on the map with its lines made wide.
            var sharp = Known(a.T, 0); var soft = Known(a.T, 2);
            Action<double[], double, float[]> step = delegate(double[] e, double st, float[] on)
            {
                e[0] = -1;
                for (int go = 0; go < 6; go++)
                {
                    double wx = e[1], wy = e[2], wt = e[3], z0 = e[0]; for (int i = 0; i < 27; i++) { double x = wx + (i % 3 - 1) * st, y = wy + (i / 3 % 3 - 1) * st, turn = wt + (i / 9 - 1) * st / 2, z = Common(a.T, on, c, from[(int)e[4]], x, y, turn); if (z > e[0]) { e[0] = z; e[1] = x; e[2] = y; e[3] = turn; } }
                    if (!(e[0] > z0)) break;
                }
            };
            Comparison<double[]> first = delegate(double[] x, double[] y) { return y[0].CompareTo(x[0]); };
            Share(ways.Count, delegate(int i) { step(ways[i], 4, soft); step(ways[i], 2, soft); }); ways.Sort(first); if (ways.Count > 8) ways.RemoveRange(8, ways.Count - 8);
            Share(ways.Count, delegate(int i) { step(ways[i], 2, sharp); step(ways[i], 1, sharp); });
            var found = new List<double[]>(); foreach (var e in ways) { var k = from[(int)e[4]]; var at = Carry(new WideLook { X = e[1], Y = e[2], Yaw = e[3], Nx = k.X, Ny = k.Y }, p.X, p.Y); found.Add(new[] { e[0], at[0], at[1], e[3] }); }   // (where p comes to lie)
            if (found.Count == 0) return false; found.Sort(delegate(double[] x, double[] y) { return y[0].CompareTo(x[0]); }); var best = found[0]; double next = 0; foreach (var e in found) if (Far(e, best)) { next = e[0]; break; }
            // By chance: the same maps, as near, at any turn.
            var rnd = new Random(1); double m = 0, v = 0; const int Tries = 150; for (int i = 0; i < Tries; i++) { double z = Common(a.T, sharp, c, p, q.X + (rnd.NextDouble() * 2 - 1) * reach, q.Y + (rnd.NextDouble() * 2 - 1) * reach, rnd.NextDouble() * 360); m += z; v += z * z; }
            m /= Tries; double sd = Math.Sqrt(Math.Max(1e-9, v / Tries - m * m)), over = (best[0] - m) / sd, second = (next - m) / sd;
            if (Log != null) Log("near piece " + over.ToString("0.0") + " next " + second.ToString("0.0") + " turn " + best[3].ToString("0") + " after " + gap + " ms, tried " + found.Count);
            if (over < NearMin || over < NearLead * second) return false;
            var laid = new WideLook { X = best[1], Y = best[2], Yaw = best[3], Nx = p.X, Ny = p.Y, Z = best[0] }; if (!Alike(a, b, laid, true)) return false; Nears++; return Move(a, b, laid);
        }
        // The cells of a map that enough looks saw, every second one: { x, y, strength less the mean }. What is under 1 is the
        // scene behind, and all alike.
        static List<float[]> Cells(Sheet t)
        {
            var o = new List<float[]>(); double s = 0; for (int y = 0; y < t.W; y += 2) for (int x = 0; x < t.W; x += 2) { int i = y * t.W + x; if (t.C[i] < 2) continue; float v = Math.Max(1, Math.Min(6, t.At(i))); s += v; o.Add(new[] { x + t.X0, y + t.Y0, v }); }
            float m = (float)(s / Math.Max(1, o.Count)); foreach (var c in o) c[2] -= m; return o;
        }
        // The same of the other map, as a picture: -1 where too few looks saw it; wide: the lines made so many cells wider.
        static float[] Known(Sheet t, int wide)
        {
            var o = new float[t.W * t.W]; for (int i = 0; i < o.Length; i++) o[i] = t.C[i] < 2 ? -1 : Math.Max(1, Math.Min(6, t.At(i)));
            if (wide == 0) return o; var b = new float[o.Length];
            for (int way = 0; way < 2; way++)
            {
                int d = way == 0 ? 1 : t.W; for (int y = 0; y < t.W; y++) for (int x = 0; x < t.W; x++) { int i = y * t.W + x, at = way == 0 ? x : y; if (o[i] < 0) { b[i] = -1; continue; } float m = 0; int n = 0; for (int k = -wide; k <= wide; k++) { if (at + k < 0 || at + k >= t.W || o[i + k * d] < 0) continue; m += o[i + k * d]; n++; } b[i] = m / n; }
                var z = o; o = b; b = z;
            }
            return o;
        }
        // How alike they are where both know something: the correlation, times the root of how much that is.
        static double Common(Sheet t, float[] on, List<float[]> c, WideLook p, double x, double y, double turn)
        {
            double a = -turn * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a), ab = 0, aa = 0, bb = 0, sa = 0, sb = 0; int n = 0;
            foreach (var q in c)
            {
                double dx = q[0] - p.X, dy = q[1] - p.Y; int ix = (int)Math.Floor(x + cs * dx - sn * dy + 0.5) - t.X0, iy = (int)Math.Floor(y + sn * dx + cs * dy + 0.5) - t.Y0; if ((uint)ix >= (uint)t.W || (uint)iy >= (uint)t.W) continue; double v = on[iy * t.W + ix], u = q[2]; if (v < 0) continue; ab += u * v; aa += u * u; bb += v * v; sa += u; sb += v; n++;
            }
            if (n < 900) return 0; double va = aa - sa * sa / n, vb = bb - sb * sb / n; return va < 1e-6 || vb < 1e-6 ? 0 : (ab - sa * sb / n) / Math.Sqrt(va * vb) * Math.Sqrt(n);
        }
        int Again(List<Half> wait, int most, Func<bool> stop)
        {
            int got = 0;
            for (int i = wait.Count - 1; i >= 0 && i >= wait.Count - (long)most; i--)
            {
                if (stop != null && stop()) return got;
                foreach (var m in maps) if (m.In.Count > 0 && m.Level == wait[i].K.Level && Try(m, wait[i])) { wait.RemoveAt(i); got++; break; }
            }
            return got;
        }
        // (2026-12-25, the owner: "I want redundancy and accuracy for the map trail ... a backup source or calculation")
        // The second word on every place: a look taken off the map, and looked for again on what all the others show, in a
        // wider circle and without the reader. Found at the same place it is Sure; found clearly elsewhere it moves there.
        public static double MinCheck = 8, Same = 2.5; public int Moved, Unsure;
        void Check(Func<bool> stop)
        {
            Moved = Unsure = 0;
            int done = 0; foreach (var m in maps) foreach (var h in m.In)
            {
                if (++done % 40 == 0) Clean(); if (stop != null && stop()) return; var k = h.K; k.Sure = false; Lay(m.T, h, k.X, k.Y, k.Yaw, -1); var s = Settle(m.T, h, k.X, k.Y, k.Yaw, 4, 12);
                double dx = s[1] - k.X, dy = s[2] - k.Y, turn = Math.Abs(s[3] - k.Yaw), off = Math.Sqrt(dx * dx + dy * dy);
                if (s[0] >= MinCheck && off <= Same && turn <= 2.5) k.Sure = true;
                else if (s[0] >= MinGuess) { k.X = s[1]; k.Y = s[2]; k.Yaw = s[3]; k.Z = s[0]; k.Sure = true; Moved++; }
                else Unsure++;
                Lay(m.T, h, k.X, k.Y, k.Yaw);
            }
        }
        // (2026-12-25, the owner: "careful of ... when a tile is reused in a different spot in the same mission") A tile looks
        // the same wherever it is laid, so after a break the look of it alone can put a player in its twin. The log's own
        // positions do not depend on looks: a leg of the walk (no break, no jump) that lies more than TwinMin off where they
        // say is taken from there, to where they say (two or more of them, apart), else to a map of its own. Two maps the
        // looks could not join are joined by them too.
        public static double TwinMin = 60; public int Twins, LogJoined;
        class Leg { public Joined M; public List<Half> In = new List<Half>(); public List<double[]> P = new List<double[]>(); public double[] F; }
        // The big map's and the corner minimap's each by themselves: a metre is not as long on both.
        void ByLog() { Twins = LogJoined = 0; ByLog(false); ByLog(true); }
        void ByLog(bool corner)
        {
            var log = Stood(); if (log.Count < 4) return; var legs = new List<Leg>();
            foreach (var m in maps)
            {
                if (m.Level >= CornerLevel != corner) continue; var by = new List<Half>(m.In); by.Sort(delegate(Half a, Half b) { return a.K.At.CompareTo(b.K.At); }); Leg leg = null; WideLook was = null;
                foreach (var h in by)
                {
                    double dt = was == null ? 0 : (h.K.At - was.At) / 1000.0, d = was == null ? 0 : Math.Sqrt((h.K.X - was.X) * (h.K.X - was.X) + (h.K.Y - was.Y) * (h.K.Y - was.Y));
                    if (leg == null || dt > 15 || d > LeapLeast + Run * dt) legs.Add(leg = new Leg { M = m }); leg.In.Add(h); was = h.K;
                }
            }
            // The log's places on each leg, and the size of a metre by pairs of them on one leg.
            var size = new List<double>();
            foreach (var g in legs)
            {
                foreach (var q in log) for (int i = 0; i + 1 < g.In.Count; i++)
                {
                    WideLook a = g.In[i].K, b = g.In[i + 1].K; if (q.At < a.At || q.At > b.At) continue; double f = (q.At - a.At) / (double)Math.Max(1, b.At - a.At); g.P.Add(new[] { q.X, q.Z, a.X + (b.X - a.X) * f, a.Y + (b.Y - a.Y) * f }); break;
                }
                for (int i = 0; i < g.P.Count; i++) for (int j = 0; j < i; j++) { double[] a = g.P[i], b = g.P[j]; double u = Math.Sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])); if (u >= 25) size.Add(Math.Sqrt((a[2] - b[2]) * (a[2] - b[2]) + (a[3] - b[3]) * (a[3] - b[3])) / u); }
            }
            if (size.Count < 3) return; size.Sort(); double k = size[size.Count / 2]; if (k < 0.1) return;
            foreach (var g in legs) g.F = Rigid(g.P, k); Leg main = null; foreach (var g in legs) if (g.F != null && (main == null || g.P.Count > main.P.Count)) main = g; if (main == null) return;
            var redo = new HashSet<Joined>();
            foreach (var g in legs)
            {
                if (g == main || g.P.Count == 0 || g.M.Level != main.M.Level) continue; bool here = g.M == main.M; var off = new List<double>();
                foreach (var q in g.P) { var w = OnMap(main.F, q[0], q[1]); off.Add(Math.Sqrt((w[0] - q[2]) * (w[0] - q[2]) + (w[1] - q[3]) * (w[1] - q[3]))); }
                off.Sort(); double mid = off[off.Count / 2]; if (here ? mid <= TwinMin * (g.P.Count == 1 ? 2 : 1) : g.F == null) continue;
                var to = main.M; if (here) { Twins++; if (g.F == null) { to = new Joined { Level = g.M.Level }; maps.Add(to); } } else LogJoined++;
                foreach (var h in g.In)
                {
                    g.M.In.Remove(h); to.In.Add(h); if (g.F == null) continue;
                    // From its place back into the log's metres, and from there to where the main leg has them.
                    double[] o; double t = main.F[0] - g.F[0], c = Math.Cos(t), s = Math.Sin(t), x = h.K.X - g.F[4], y = h.K.Y - g.F[5]; o = OnMap(main.F, g.F[2], g.F[3]); h.K.X = o[0] + c * x - s * y; h.K.Y = o[1] + s * x + c * y; h.K.Yaw -= t * 180 / Math.PI;
                }
                redo.Add(g.M); redo.Add(to); if (Log != null) Log("by the log: " + g.In.Count + " looks were " + mid.ToString("0") + " px off" + (g.F == null ? ", put apart" : ""));
            }
            foreach (var m in redo) { m.T = new Sheet(H + 160, -H / 2 - 80, -H / 2 - 80); foreach (var h in m.In) { h.K.Map = maps.IndexOf(m); Lay(m.T, h, h.K.X, h.K.Y, h.K.Yaw); } }
        }
        // { turn, size, the log places' middle (x, z), where that shows (x, y) }; null: under two of them, or all from one spot.
        static double[] Rigid(List<double[]> p, double size)
        {
            if (p.Count < 2) return null; double mx = 0, mz = 0, ux = 0, uy = 0; foreach (var q in p) { mx += q[0] / p.Count; mz += q[1] / p.Count; ux += q[2] / p.Count; uy += q[3] / p.Count; }
            double sa = 0, sb = 0, ss = 0; foreach (var q in p) { double x = q[0] - mx, z = q[1] - mz, u = q[2] - ux, v = q[3] - uy; sa += x * u + z * v; sb += x * v - z * u; ss += x * x + z * z; }
            if (ss * size * size < p.Count * 400) return null; var f = new[] { Math.Atan2(sb, sa), size, mx, mz, ux, uy }; var d = new List<double>(); foreach (var q in p) { var w = OnMap(f, q[0], q[1]); d.Add(Math.Abs(w[0] - q[2]) + Math.Abs(w[1] - q[3])); }
            d.Sort(); return d[d.Count / 2] > 20 ? null : f;
        }
        static double[] OnMap(double[] f, double x, double z) { double c = Math.Cos(f[0]) * f[1], s = Math.Sin(f[0]) * f[1]; x -= f[2]; z -= f[3]; return new[] { c * x - s * z + f[4], s * x + c * z + f[5] }; }
        // ---- sharpening ---------------------------------------------------------------------------------------------
        // A joined map at a look's full sharpness (2 cells to a map px, as the look has them). Value: how strong a line is
        // for sure, x 20: the mean of the looks that saw the cell less Doubt over the root of their number. The looks are
        // taken newest first and each cell keeps its best mean on the way, so a room found late is not thinned by the
        // looks from before it showed; and what only a few looks had (an enemy, the scene behind) stays low.
        public class Sharp { public int W, H; public double X0, Y0; public byte[] V, Seen; public int Looks; }   // X0, Y0: the map px of cell 0, 0
        const double Doubt = 5;

        static float Read(byte[] f, double x, double y)
        {
            int ix = (int)x, iy = (int)y; if (x < 0 || y < 0 || ix >= N - 1 || iy >= N - 1) return -1;
            int i = iy * N + ix, a = f[i], b = f[i + 1], c = f[i + N], d = f[i + N + 1]; if (a == 0 || b == 0 || c == 0 || d == 0) return -1;
            float tx = (float)(x - ix), ty = (float)(y - iy); return (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty - 1;
        }
        // Adds (or takes away) a look's cells; best: the newest-first keeping (null: not wanted).
        static void Stack(Sharp o, ushort[] sum, byte[] cnt, byte[] f, WideLook k, int sign, byte[] best) { Stack(o, sum, cnt, f, k, sign, best, 3); }
        static void Stack(Sharp o, ushort[] sum, byte[] cnt, byte[] f, WideLook k, int sign, byte[] best, int least)
        {
            double a = k.Yaw * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a), cx = (k.X - o.X0) * 2, cy = (k.Y - o.Y0) * 2;
            int top = Math.Max(0, (int)cy - R), end = (int)Math.Ceiling(Math.Min(o.H, cy + R)), parts = Threads < 2 ? 1 : 4 * Threads;
            Share(parts, delegate(int part)
            {
                for (int y = top + (end - top) * part / parts; y < top + (end - top) * (part + 1) / parts; y++)
                {
                    double dy = y - cy, half = Math.Sqrt(Math.Max(0, (double)R * R - dy * dy));
                    for (int x = Math.Max(0, (int)(cx - half)); x < Math.Min(o.W, cx + half); x++)
                    {
                        double dx = x - cx; float v = Read(f, cs * dx - sn * dy + R, sn * dx + cs * dy + R); if (v < 0) continue;
                        int i = y * o.W + x; if (sign > 0 && cnt[i] == 255) continue;
                        sum[i] = (ushort)(sum[i] + sign * (int)(v * 16 + 0.5f)); cnt[i] = (byte)(cnt[i] + sign);
                        if (best == null || cnt[i] < least) continue;
                        double b = (sum[i] / 16.0 / cnt[i] - Doubt / Math.Sqrt(cnt[i])) * 20; if (b > best[i]) best[i] = (byte)Math.Min(255, b);
                    }
                }
            });
        }
        public Sharp Sharpen(int map, int rounds) { return Sharpen(map, rounds, int.MaxValue); }
        public Sharp Sharpen(int map, int rounds, int most)
        {
            var ks = new List<WideLook>(); lock (Gate) foreach (var k in Looks) if (k.Map == map && ks.Count < most) ks.Add(k); if (ks.Count == 0) return null;
            var o = Blank(ks); var sum = new ushort[o.W * o.H]; var cnt = new byte[o.W * o.H];
            if (rounds > 0 && ks.Count > 2)
            {
                foreach (var k in ks) Stack(o, sum, cnt, k.Fine(), k, 1, null);
                // (2026-12-26) A look that hardly moved in one round moves by less than a tenth of a cell in the next (two real
                // missions, 243 looks): only the others are settled again, which saves a third of the sharpening.
                var again = new List<WideLook>(ks);
                for (int n = 0; n < rounds && again.Count > 0; n++)
                {
                    var next = new List<WideLook>();
                    foreach (var k in again) { var f = k.Fine(); Stack(o, sum, cnt, f, k, -1, null); if (Refine(o, sum, cnt, f, k) > Settled) next.Add(k); Stack(o, sum, cnt, f, k, 1, null); }
                    again = next;
                }
                Array.Clear(sum, 0, sum.Length); Array.Clear(cnt, 0, cnt.Length);
            }
            o.V = new byte[o.W * o.H]; for (int i = ks.Count - 1; i >= 0; i--) Stack(o, sum, cnt, ks[i].Fine(), ks[i], 1, o.V);
            o.Seen = cnt; return o;
        }
        // An empty map that holds these looks. Its corner is a whole map px, so two of them lie cell on cell.
        static Sharp Blank(List<WideLook> ks)
        {
            double x0 = double.MaxValue, y0 = x0, x1 = double.MinValue, y1 = x1; foreach (var k in ks) { x0 = Math.Min(x0, k.X); x1 = Math.Max(x1, k.X); y0 = Math.Min(y0, k.Y); y1 = Math.Max(y1, k.Y); }
            var o = new Sharp { X0 = Math.Floor(x0) - H / 2 - 2, Y0 = Math.Floor(y0) - H / 2 - 2, Looks = ks.Count }; o.W = 2 * (int)(Math.Ceiling(x1) + H / 2 + 2 - o.X0); o.H = 2 * (int)(Math.Ceiling(y1) + H / 2 + 2 - o.Y0); return o;
        }
        // (2026-12-28, the owner: "figure out why the map readout is so bad": a Zariman Exterminate) The game can take a room off
        // its map again seconds after the player ran through it. The later looks of the empty place then outvote the few that
        // show it, and the path runs over nothing. So where the path lies in no room, the looks of that very time are laid
        // together by themselves, a few at a time, and the rooms they close round the path are put into the whole map (s).
        // Only where that has nothing: a wall both know stays the whole map's. Its answer: the stretches that gave a room.
        const long GoneGap = 4000, GoneBefore = 10000, GoneAfter = 1500; const int GoneSpots = 4, GoneLooks = 10, GoneStep = 3, GonePut = 100;
        int Back(int map, Sharp s, Plan p, List<List<Spot>> path, Func<bool> stop)
        {
            var bare = new List<List<Spot>>(); List<Spot> now = null;
            foreach (var run in path) foreach (var e in run) { if (Roomed(p, e)) continue; if (now == null || e.At - Math.Max(now[now.Count - 1].At, now[now.Count - 1].To) > GoneGap) bare.Add(now = new List<Spot>()); now.Add(e); }
            var ks = new List<WideLook>(); lock (Gate) foreach (var k in Looks) if (k.Map == map) ks.Add(k); ks.Sort(delegate(WideLook a, WideLook b) { return a.At.CompareTo(b.At); });
            int got = 0; byte[] near = null;
            foreach (var g in bare)
            {
                if (g.Count < GoneSpots) continue; if (stop != null && stop()) return got; long from = g[0].At, to = Math.Max(g[g.Count - 1].At, g[g.Count - 1].To);
                var on = ks.FindAll(delegate(WideLook k) { return k.At >= from - GoneBefore && k.At <= to + GoneAfter; }); if (on.Count < 3) continue;
                // Three looks that agree, as everywhere; only two where that closes more of the way (a room crossed in seconds).
                Sharp o = null; Plan q = null; HashSet<int> rooms = null; int most = 0; Clean();
                for (int least = 3; least >= 2; least--)
                {
                    var t = Few(on, least); var c = Cut(t); if (c == null) continue; var hit = new HashSet<int>(); int n = 0; foreach (var e in g) { int r = RoomAt(c, e); if (r != 0) { hit.Add(r); n++; } }
                    if (n > most) { o = t; q = c; rooms = hit; most = n; } if (most == g.Count) break;
                }
                if (q == null) continue;
                // The rooms and their own walls, put where the whole map has neither a room nor a line close by.
                var lab = new int[q.W * q.H]; for (int i = 0; i < lab.Length; i++) lab[i] = rooms.Contains(q.Room[i]) ? 1 : 0; var walls = q.Wall; Spread(lab, q.W, q.H, 6, delegate(int j) { return walls[j] != 0; });
                if (near == null) near = Away(p.Wall, p.W, p.H); int ox = (int)Math.Round((q.X0 - s.X0) * 2), oy = (int)Math.Round((q.Y0 - s.Y0) * 2), px = (int)Math.Round((q.X0 - p.X0) * 2), py = (int)Math.Round((q.Y0 - p.Y0) * 2), qx = (int)Math.Round((q.X0 - o.X0) * 2), qy = (int)Math.Round((q.Y0 - o.Y0) * 2), put = 0;
                for (int y = 0; y < q.H; y++) for (int x = 0; x < q.W; x++)
                {
                    if (lab[y * q.W + x] == 0) continue; int u = x + px, v = y + py; if ((uint)u < (uint)p.W && (uint)v < (uint)p.H && (p.Room[v * p.W + u] != 0 || near[v * p.W + u] <= 3)) continue;
                    int a = x + ox, b = y + oy; if ((uint)a >= (uint)s.W || (uint)b >= (uint)s.H) continue; int i = b * s.W + a, j = (y + qy) * o.W + x + qx; if (o.V[j] <= s.V[i]) continue; s.V[i] = o.V[j]; s.Seen[i] = o.Seen[j]; put++;
                }
                if (Log != null) Log("room gone: " + (from - ks[0].At) / 1000 + "-" + (to - ks[0].At) / 1000 + " s, " + on.Count + " looks, " + rooms.Count + " rooms, " + put + " cells"); if (put >= GonePut) got++;
            }
            return got;
        }
        // These looks laid together a few at a time, in order of time: a cell's best over all of the times.
        static Sharp Few(List<WideLook> on, int least)
        {
            var o = Blank(on); o.V = new byte[o.W * o.H]; o.Seen = new byte[o.W * o.H]; var sum = new ushort[o.W * o.H]; var cnt = new byte[o.W * o.H];
            for (int last = on.Count - 1; last >= least - 1; last -= on.Count > GoneLooks ? GoneStep : 1)
            {
                Array.Clear(sum, 0, sum.Length); Array.Clear(cnt, 0, cnt.Length); for (int i = last; i >= 0 && i > last - GoneLooks; i--) Stack(o, sum, cnt, on[i].Fine(), on[i], 1, o.V, least);
                for (int i = 0; i < cnt.Length; i++) if (cnt[i] > o.Seen[i]) o.Seen[i] = cnt[i];
            }
            return o;
        }
        [ThreadStatic] static List<double> rqx, rqy;
        // A look's pose settled to a fraction of a cell on the map of the others. Its answer: how far it moved (cells and degrees).
        const double Settled = 1;
        static double Refine(Sharp o, ushort[] sum, byte[] cnt, byte[] f, WideLook k)
        {
            const int Most = 5000; double cx = (k.X - o.X0) * 2, cy = (k.Y - o.Y0) * 2; var hist = new int[256];
            int xa = Math.Max(0, (int)cx - R), xb = Math.Min(o.W, (int)cx + R), ya = Math.Max(0, (int)cy - R), yb = Math.Min(o.H, (int)cy + R);
            Func<int, int> val = delegate(int i) { return cnt[i] < 2 ? 0 : (int)Math.Max(0, Math.Min(255, (sum[i] / 16.0 / cnt[i] - Doubt / Math.Sqrt(cnt[i])) * 20)); };
            for (int y = ya; y < yb; y++) for (int x = xa; x < xb; x++) hist[val(y * o.W + x)]++;
            int cut = 255, n = 0; while (cut > 40 && n + hist[cut] <= 2 * Most) n += hist[cut--]; cut++; if (n < 400) return 0;
            if (rqx == null) { rqx = new List<double>(2 * Most); rqy = new List<double>(2 * Most); } var qx = rqx; var qy = rqy; qx.Clear(); qy.Clear(); int skip = 0; for (int y = ya; y < yb; y++) for (int x = xa; x < xb; x++) if (val(y * o.W + x) >= cut && (skip++ & 1) == 0) { qx.Add(x - cx); qy.Add(y - cy); }
            Func<double, double, double, double> score = delegate(double sx, double sy, double sa)
            {
                double a = (k.Yaw + sa) * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a), s = 0; int c = 0;
                for (int i = 0; i < qx.Count; i++) { double dx = qx[i] - sx, dy = qy[i] - sy; float v = Read(f, cs * dx - sn * dy + R, sn * dx + cs * dy + R); if (v >= 0) { s += v; c++; } }
                return c < qx.Count / 6 ? 0 : s / c;
            };
            double bx = 0, by = 0, ba = 0, best = score(0, 0, 0), st = 0.8, at = 0.16;
            while (st > 0.08)
            {
                double z = best, mx = bx, my = by, ma = ba;
                foreach (var d in Steps) { double v = score(bx + d[0] * st, by + d[1] * st, ba + d[2] * at); if (v > z) { z = v; mx = bx + d[0] * st; my = by + d[1] * st; ma = ba + d[2] * at; } }
                if (z <= best) { st /= 2; at /= 2; } else { best = z; bx = mx; by = my; ba = ma; if (Math.Abs(bx) > 6 || Math.Abs(by) > 6) return 0; }
            }
            k.X += bx / 2; k.Y += by / 2; k.Yaw += ba; return Math.Sqrt(bx * bx + by * by) + Math.Abs(ba);
        }
        static readonly int[][] Steps = { new[] { 1, 0, 0 }, new[] { -1, 0, 0 }, new[] { 0, 1, 0 }, new[] { 0, -1, 0 }, new[] { 0, 0, 1 }, new[] { 0, 0, -1 } };

        public int Maps { get { return maps.Count; } }

        // ---- the path on the joined maps ----------------------------------------------------------------------------
        // The reader's pages, each with its own frame and band; a page's points come over by the looks that have a place on
        // both. Unit: map px here for one of the reader's (its Step screen pixels against 2 at 1080 rows).
        public double Unit = 1;
        class Band { public long Page; public int Level; public float[] P; public long[] At, To; }
        List<Band> bands = new List<Band>(), given = new List<Band>();   // the build's own, and the ones for the next
        public void ClearPaths() { lock (Gate) given = new List<Band>(); }
        public void AddPath(long page, int level, float[] pts, long[] at, long[] to) { lock (Gate) given.Add(new Band { Page = page, Level = level, P = pts, At = at, To = to }); }
        // Sure: two sources agree on it. The reader followed the way between two looks that found their own places on the map
        // (Check), and its way from the one to the other ends where the other is.
        public class Spot { public double X, Y; public long At, To; public bool Sure; }
        const int PieceLeast = 3;             // looks a map must have to be shown
        const int ScrapWay = 10;              // places on the path: a map with fewer (a few seconds) is not shown beside one with ten times as many: mostly the scene while the mission begins
        const int ScrapMost = 12;             // a map of no more looks than this, none of them sure, is not shown beside a real one
        const long AloneLeast = 1000, AloneMost = 12000; const double AloneOff = 25;   // ms; map px
        public static double Agree = 4; const long Near = 5000, Apart = 30000;   // map px; ms
        static bool Agrees(WideLook a, WideLook c)
        {
            if (!a.Sure || !c.Sure || c.At - a.At > Apart) return false;
            double[] p = Carry(a, c.Nx, c.Ny); return Math.Abs(p[0] - c.X) + Math.Abs(p[1] - c.Y) <= Agree;
        }
        // A map's path: pieces of places seen one after another, in order of time. (2026-12-27) Looks on a map too small to be
        // shown don't count: the reader's own way over them is carried by the looks before and after.
        List<List<Spot>> PathOn(int map, List<WideLook> looks)
        {
            var o = new List<List<Spot>>();
            foreach (var b in bands)
            {
                var by = new List<WideLook>(); foreach (var k in looks) if (k.Posed && k.Page == b.Page && k.Map >= 0 && maps[k.Map].In.Count >= PieceLeast) by.Add(k); if (by.Count == 0) continue;
                by.Sort(delegate(WideLook p, WideLook q) { return p.At.CompareTo(q.At); }); int n = 0; List<Spot> run = null;
                for (int i = 0; i + 1 < b.P.Length; i += 2)
                {
                    if (float.IsNaN(b.P[i])) { run = null; continue; }
                    long t = b.At[i / 2]; double un = b.Level >= CornerLevel ? 1 : Unit, x = b.P[i] * un, y = b.P[i + 1] * un; while (n + 1 < by.Count && by[n + 1].At <= t) n++;
                    // Between two looks the place goes over from the one's word to the other's, so a slow drift does not show as a step.
                    WideLook a = by[n], c = n + 1 < by.Count && a.At <= t ? by[n + 1] : null; if (a.Map != map || (c != null && c.Map != map)) { run = null; continue; }
                    double[] p = Carry(a, x, y); if (c != null) { double[] q = Carry(c, x, y); double f = (t - a.At) / (double)Math.Max(1, c.At - a.At); if (Math.Abs(p[0] - q[0]) + Math.Abs(p[1] - q[1]) < 12) { p[0] += (q[0] - p[0]) * f; p[1] += (q[1] - p[1]) * f; } }
                    // Moved further than anyone runs: a jump (a beacon, a fall), never a walked line.
                    if (run != null) { var e = run[run.Count - 1]; if (Leap(e, p[0], p[1], t)) run = null; }
                    if (run == null) { run = new List<Spot>(); o.Add(run); }
                    run.Add(new Spot { X = p[0], Y = p[1], At = t, To = b.To[i / 2], Sure = c != null ? Agrees(a, c) : a.Sure && Math.Abs(t - a.At) <= Near });
                }
            }
            // A look placed while the reader itself was lost: a place of its own.
            foreach (var k in looks) if (!k.Posed && k.Map == map) o.Add(new List<Spot> { new Spot { X = k.X, Y = k.Y, At = k.At, To = k.At, Sure = k.Sure } });
            o.Sort(delegate(List<Spot> p, List<Spot> q) { return p[0].At.CompareTo(q[0].At); });
            // (2026-12-28) One place far off by itself, a moment without any other before and after it, and the player back at the
            // same spot: a look put wrong (the map hardly to be seen behind something dark), never a way walked.
            for (int r = 0; r < o.Count; r++) for (int i = 0; i < o[r].Count; i++)
            {
                var a = i > 0 ? o[r][i - 1] : r > 0 ? o[r - 1][o[r - 1].Count - 1] : null; var c = i + 1 < o[r].Count ? o[r][i + 1] : r + 1 < o.Count ? o[r + 1][0] : null; var e = o[r][i]; if (a == null || c == null) continue;
                long was = Math.Max(a.At, a.To), left = Math.Max(e.At, e.To); if (e.At - was < AloneLeast || c.At - left < AloneLeast || c.At - was > AloneMost) continue;
                double back = Math.Sqrt((a.X - c.X) * (a.X - c.X) + (a.Y - c.Y) * (a.Y - c.Y)), off = Math.Min(Math.Sqrt((a.X - e.X) * (a.X - e.X) + (a.Y - e.Y) * (a.Y - e.Y)), Math.Sqrt((c.X - e.X) * (c.X - e.X) + (c.Y - e.Y) * (c.Y - e.Y)));
                if (off > AloneOff && off > 2 * back) o[r].RemoveAt(i--);
            }
            o.RemoveAll(delegate(List<Spot> q) { return q.Count == 0; });
            return o;
        }

        // (2026-12-25, the owner: the Zariman's beacon: "when the player walks into it and then goes to an entirely different
        // spot, that's a notification for movement through a beacon"; "that really only applies to the Zariman tile set")
        // From one known place to the next faster than anyone moves, over a gap of seconds: a jump, two marks and no line.
        public class Jump { public double X0, Y0, X1, Y1; public long At, To; public bool Beacon, Blink; }
        public static double Run = 60, LeapLeast = 40; const long LeapMs = 20000;   // map px a second; map px; ms
        // The game's log names a beacon's use with its time: the certain word, when it is there.
        public List<long> LogJumps = new List<long>();
        // (2026-12-25, the owner: "there's some warframes that can teleport around, like with portals or directly to enemies")
        // The moments the reader itself saw the player suddenly elsewhere (TrailTracker.Blinked): a jump however short.
        public List<long> Blinks = new List<long>();
        bool Blinked(long from, long to) { List<long> l; lock (Gate) l = Blinks; foreach (long t in l) if (t >= from - 50 && t <= to + 50) return true; return false; }
        bool Told(long from, long to) { List<long> l; lock (Gate) l = LogJumps; foreach (long t in l) if (t >= from - 1500 && t <= to + 1500) return true; return false; }
        bool Leap(Spot a, double x, double y, long at)
        {
            if (Math.Abs(x - a.X) + Math.Abs(y - a.Y) > 6 && at - Math.Max(a.At, a.To) <= 5000 && Blinked(Math.Max(a.At, a.To), at)) return true;
            if (Math.Abs(x - a.X) + Math.Abs(y - a.Y) > 15 && at - Math.Max(a.At, a.To) <= 2 * LeapMs && Told(Math.Max(a.At, a.To), at)) return true;
            double dt = Math.Max(0, at - Math.Max(a.At, a.To)) / 1000.0, d = Math.Sqrt((x - a.X) * (x - a.X) + (y - a.Y) * (y - a.Y)); return dt <= LeapMs / 1000.0 && d > LeapLeast + Run * dt;
        }
        // The green marks that kept their place on the map over two looks or more.
        static List<double[]> Beacons(int map, List<WideLook> looks)
        {
            var all = new List<double[]>();   // x, y, looks
            foreach (var k in looks)
            {
                if (k.Map != map || k.Green == null) continue; double a = -k.Yaw * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
                for (int i = 0; i < k.Green.Length; i += 2)
                {
                    double x = k.X + c * k.Green[i] - s * k.Green[i + 1], y = k.Y + s * k.Green[i] + c * k.Green[i + 1]; double[] by = null; foreach (var q in all) if (Math.Abs(q[0] - x) + Math.Abs(q[1] - y) < 6) by = q;
                    if (by == null) all.Add(new[] { x, y, 1 }); else { by[0] += (x - by[0]) / (by[2] + 1); by[1] += (y - by[1]) / (by[2] + 1); by[2]++; }
                }
            }
            all.RemoveAll(delegate(double[] q) { return q[2] < 2; }); return all;
        }
        List<Jump> JumpsOn(int map, List<List<Spot>> path, List<WideLook> looks)
        {
            var o = new List<Jump>(); bool there = Set.IndexOf("Zariman", StringComparison.OrdinalIgnoreCase) >= 0; var marks = there ? Beacons(map, looks) : new List<double[]>();
            for (int i = 1; i < path.Count; i++)
            {
                var a = path[i - 1][path[i - 1].Count - 1]; var b = path[i][0]; double d = Math.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y)); bool by = false;
                foreach (var q in marks) if (Math.Abs(q[0] - a.X) + Math.Abs(q[1] - a.Y) < 20) by = true;
                // Into the marker and out far away: a beacon, also when the place was lost for a while in between.
                bool beacon = by && d > LeapLeast + 10 && b.At - a.To <= 2 * LeapMs && d > 1.2 * Pace * (b.At - Math.Max(a.At, a.To)) / 1000.0;
                if (!beacon && !Leap(a, b.X, b.Y, b.At)) continue; long left = Math.Max(a.At, a.To); bool told = Told(left, b.At); beacon = beacon || (there && told);
                o.Add(new Jump { X0 = a.X, Y0 = a.Y, X1 = b.X, Y1 = b.Y, At = left, To = b.At, Beacon = beacon, Blink = !beacon && !told && Blinked(left, b.At) });
            }
            return o;
        }
        // ---- the third word: the game's log ---------------------------------------------------------------------------
        // Now and then the log writes the player's own position, and more often that of a thing the player was at (a scanner, a
        // drop), with its time. Metres: x to the map's right, z UP it (2026-12-28: one real mission shows it by 23 places
        // against 6 by chance, three more lean to it, none to z down). The map stands square to the game's axes, so the log lies on
        // it at a quarter turn, about MetrePx map px a metre: only the place and one of four turns are to be found, by the
        // most places that agree within NearM metres. Many places are of things the player was not at, so the most only counts
        // when it beats what the same places reach by chance: with their times wrong by a minute or more, or seen in a mirror.
        // For a few shifts of the clock (the owner: "accounting for proper delays in EE log reading"): Clock is what the
        // log's times lack to be the map's, taken over only when it makes the two agree clearly better. LogUsed places,
        // LogOff map px apart in the middle, PerMetre map px for a metre, LogOn which panel (-1: they did not agree).
        class Told3 { public long At; public double X, Z; public bool Own; }   // Z: down the map, as Y is
        List<Told3> told = new List<Told3>(), things = new List<Told3>(); public int LogUsed, LogBad, Clock, LogOn = -1; public double LogOff, PerMetre; double[] logFit;
        public static double MetrePx = 1.17, NearM = 12; const int LogMost = 120, LogLeast = 4, LogOver = 2;
        public void ClearLog() { lock (Gate) { told = new List<Told3>(); things = new List<Told3>(); LogJumps = new List<long>(); Blinks = new List<long>(); } }
        public void AddLog(long at, double x, double z) { lock (Gate) told.Add(new Told3 { At = at, X = x, Z = -z, Own = true }); }
        // A thing's own place, at the time the log told of it: the player may have been there, or not.
        public void AddThing(long at, double x, double z) { lock (Gate) if (things.Count < 400) things.Add(new Told3 { At = at, X = x, Z = -z }); }
        static Spot PlaceAt(List<List<Spot>> path, long at)
        {
            foreach (var r in path) for (int i = 0; i < r.Count; i++)
            {
                if (at >= r[i].At && at <= Math.Max(r[i].At, r[i].To)) return r[i];
                if (i + 1 >= r.Count || at < r[i].To || at > r[i + 1].At || r[i + 1].At - r[i].To > 3000) continue;
                double f = (at - r[i].To) / (double)Math.Max(1, r[i + 1].At - r[i].To); return new Spot { X = r[i].X + (r[i + 1].X - r[i].X) * f, Y = r[i].Y + (r[i + 1].Y - r[i].Y) * f, At = at, To = at };
            }
            return null;
        }
        static readonly int[] Cos4 = { 1, 0, -1, 0 }, Sin4 = { 0, 1, 0, -1 };
        // { places that agree, size, quarter turns, tx, ty }: a log place (x, z) shows at size * (c x - s z) + tx, size * (s x + c z) + ty.
        static double[] FitLog(List<Told3> log, List<List<Spot>> path, long shift, bool mirror, double[] sizes)
        {
            var p = new List<double[]>(); foreach (var q in log) { var s = PlaceAt(path, q.At + shift); if (s != null) p.Add(new[] { q.X, mirror ? -q.Z : q.Z, s.X, s.Y }); }
            double[] best = null; int n = p.Count; if (n < LogLeast) return null; var dx = new double[n]; var dy = new double[n];
            foreach (double k in sizes) for (int t = 0; t < 4; t++)
            {
                for (int i = 0; i < n; i++) { dx[i] = p[i][2] - k * (Cos4[t] * p[i][0] - Sin4[t] * p[i][1]); dy[i] = p[i][3] - k * (Sin4[t] * p[i][0] + Cos4[t] * p[i][1]); }
                double r = NearM * k * NearM * k; for (int i = 0; i < n; i++) { int c = 0; for (int j = 0; j < n; j++) if ((dx[j] - dx[i]) * (dx[j] - dx[i]) + (dy[j] - dy[i]) * (dy[j] - dy[i]) <= r) c++; if (best == null || c > best[0]) best = new[] { c, k, t, dx[i], dy[i] }; }
            }
            // The size and the place again from those that agree.
            for (int round = 0; round < 3; round++)
            {
                double c = Cos4[(int)best[2]], s = Sin4[(int)best[2]], mu = 0, mv = 0, mx = 0, my = 0; var on = new List<double[]>();
                foreach (var q in p) { double u = c * q[0] - s * q[1], v = s * q[0] + c * q[1], e = best[1] * u + best[3] - q[2], f = best[1] * v + best[4] - q[3]; if (e * e + f * f <= NearM * best[1] * NearM * best[1]) { on.Add(new[] { u, v, q[2], q[3] }); mu += u; mv += v; mx += q[2]; my += q[3]; } }
                int m = on.Count; if (m < LogLeast) break; mu /= m; mv /= m; mx /= m; my /= m; double a = 0, b = 0; foreach (var q in on) { a += (q[0] - mu) * (q[2] - mx) + (q[1] - mv) * (q[3] - my); b += (q[0] - mu) * (q[0] - mu) + (q[1] - mv) * (q[1] - mv); }
                double k = b < m * 400 ? best[1] : Math.Max(sizes[0], Math.Min(sizes[sizes.Length - 1], a / b)); if (round > 0 && m < best[0]) break; best = new[] { m, k, best[2], mx - k * mu, my - k * mv };
            }
            return best;
        }
        static double[] OnFit(double[] f, double x, double z) { double c = f[1] * Cos4[(int)f[2]], s = f[1] * Sin4[(int)f[2]]; return new[] { c * x - s * z + f[3], s * x + c * z + f[4] }; }
        // Whether a fit says more than chance, by as many places over the best of the wrong ones as LogOver. It must also reach over some of the map.
        static bool Holds(double[] f, List<Told3> log, List<List<Spot>> path, double[] sizes)
        {
            if (f == null || f[0] < LogLeast) return false; double l = double.MaxValue, t = double.MaxValue, r = double.MinValue, b = double.MinValue;
            foreach (var q in log) { var s = PlaceAt(path, q.At); if (s == null) continue; var w = OnFit(f, q.X, q.Z); if ((w[0] - s.X) * (w[0] - s.X) + (w[1] - s.Y) * (w[1] - s.Y) > NearM * f[1] * NearM * f[1]) continue; l = Math.Min(l, s.X); r = Math.Max(r, s.X); t = Math.Min(t, s.Y); b = Math.Max(b, s.Y); }
            if (r - l + b - t < 40 * f[1]) return false;   // all from one spot: says nothing
            var m = FitLog(log, path, 0, true, sizes); if (m != null && f[0] < m[0] + LogOver) return false;
            for (int i = 0; i < 12; i++) { var w = FitLog(log, path, (i % 2 == 0 ? 1 : -1) * (45000 + 30000 * (i / 2)), false, sizes); if (w != null && f[0] < w[0] + LogOver) return false; }
            return true;
        }
        // The player's own places, without those of a teleport: that one is where the player lands, and the trail is still where they left.
        List<Told3> Stood() { lock (Gate) return told.FindAll(delegate(Told3 q) { return !LogJumps.Exists(delegate(long t) { return Math.Abs(t - q.At) <= 1000; }); }); }
        // The same place told over and over in one stay counts once; the player's own first.
        List<Told3> LogOnce()
        {
            var o = new List<Told3>(); var all = new List<Told3>(); all.AddRange(Stood()); lock (Gate) all.AddRange(things);
            foreach (var q in all) if (o.Count < LogMost && !o.Exists(delegate(Told3 u) { return Math.Abs(u.At - q.At) < 20000 && Math.Abs(u.X - q.X) + Math.Abs(u.Z - q.Z) < 10; })) o.Add(q);
            return o;
        }
        // How far apart the places that agree are, in the middle (map px).
        static double OffBy(double[] f, List<Told3> log, List<List<Spot>> path, long shift)
        {
            var d = new List<double>(); foreach (var q in log) { var s = PlaceAt(path, q.At + shift); if (s == null) continue; var w = OnFit(f, q.X, q.Z); double e = Math.Sqrt((w[0] - s.X) * (w[0] - s.X) + (w[1] - s.Y) * (w[1] - s.Y)); if (e <= NearM * f[1]) d.Add(e); }
            d.Sort(); return d.Count == 0 ? NearM * f[1] : d[d.Count / 2];
        }
        void CheckLog()
        {
            var log = LogOnce(); List<long> jl; lock (Gate) jl = new List<long>(LogJumps); LogUsed = LogBad = Clock = 0; LogOff = PerMetre = 0; LogOn = -1; logFit = null;
            // The size known first (this PC's own when it has one); any size only when that finds nothing.
            double px = Lib != null && Lib.Scale > 0 ? Lib.Scale : MetrePx; var known = new[] { 0.96 * px, 0.98 * px, px, 1.02 * px, 1.04 * px }; var any = new double[36]; for (int i = 0; i < any.Length; i++) any[i] = 0.4 * Math.Pow(1.05, i);
            foreach (var sizes in new[] { known, any })
            {
                double[] best = null; for (int i = 0; i < panels.Count; i++) { var f = FitLog(log, panels[i].Path, 0, false, sizes); if (f != null && (best == null || f[0] > best[0])) { best = f; LogOn = i; } }
                if (LogOn >= 0 && Holds(best, log, panels[LogOn].Path, sizes)) { logFit = best; known = sizes; break; } LogOn = -1;
            }
            if (logFit != null)
            {
                var path = panels[LogOn].Path; double off = OffBy(logFit, log, path, 0); double[] by = logFit; var one = new[] { logFit[1] };
                for (int t = -3000; t <= 3000; t += 250) { var f = FitLog(log, path, t, false, one); if (f == null || f[0] < logFit[0]) continue; double fo = OffBy(f, log, path, t); if (fo < 0.7 * OffBy(logFit, log, path, 0) - 0.5 && (f[0] > by[0] || fo < off - 0.01)) { by = f; off = fo; Clock = t; } }
                logFit = by; LogOff = off; LogUsed = (int)by[0]; PerMetre = by[1];
                // Where the log puts the player themselves elsewhere, the way round that moment is not sure.
                foreach (var q in log)
                {
                    if (!q.Own) continue; var s = PlaceAt(path, q.At + Clock); if (s == null) continue; var w = OnFit(by, q.X, q.Z); if (Math.Sqrt((w[0] - s.X) * (w[0] - s.X) + (w[1] - s.Y) * (w[1] - s.Y)) <= Math.Max(NearM * by[1], 4 * off)) continue;
                    LogBad++; foreach (var r in path) foreach (var e in r) if (Math.Abs(e.At - q.At - Clock) < Near) e.Sure = false;
                }
                return;
            }
            // Too few positions: a jump's time in the log against the gap it left in the path.
            var d = new List<int>(); foreach (long j in jl) { long near = long.MaxValue; foreach (var q in panels) foreach (var u in q.Jumps) { long e = j < u.At ? u.At - j : j > u.To ? u.To - j : 0; if (Math.Abs(e) < Math.Abs(near)) near = e; } if (Math.Abs(near) <= 3000) d.Add((int)near); }
            d.Sort(); if (d.Count > 0) Clock = d[d.Count / 2];
        }
        // ---- rooms and doors ----------------------------------------------------------------------------------------
        // (the owner: "Doors aren't naturally marked on the map, I want pantheon to add them") The game draws each tile's
        // outline whole, so two tiles meet at a short line across the way, or at a sliver between two such lines. The map is
        // cut into the rooms its lines close (small gaps in a wall taken for wall); two rooms that meet along no more than a
        // door's width have a door there, and longer meetings (a ledge, stairs) make them one room.
        public class Door { public double X, Y, Turn, Long; public int A, B, State; public double Line; public int Ground, Open; public bool End, Hand; }   // map px; Turn: the door line's direction (degrees); State 0 not passed, 1 came close, 2 passed; Hand: a person put this border here
        public class Plan { public Sharp S; public int W, H; public double X0, Y0; public byte[] Wall; public int[] Room; public List<Door> Doors = new List<Door>(), Maybe = new List<Door>(), Joined = new List<Door>(); public int Rooms; public List<float[]> Way = new List<float[]>(); public List<TileLaid> Laid = new List<TileLaid>(); }   // Joined: where two rooms met and were taken for one all the same (a wide way, a ledge); Open there: 1 too wide, 2 met in several places. Way: the player's path, for the page that corrects tiles: runs of x, y (map px)
        public static int Clear = 1, LineLow = 60, LineHigh = 120, DoorMost = 32, DoorLeast = 5, RoomLeast = 500;   // fine px
        // (2026-12-26, a mission whose map had a dozen torn scraps beside it) The scene behind a map that shows next to nothing
        // makes lines too. A piece that neither the path nor a look's own place is in, nor within a few px of, is that, not a
        // room: it is neither drawn nor learned from, unless there is nothing else.
        static bool Walked(Plan p, List<List<Spot>> path, List<Half> looks)
        {
            var at = new List<Spot>(); foreach (var h in looks) at.Add(new Spot { X = h.K.X, Y = h.K.Y }); foreach (var run in path) at.AddRange(run);
            return at.Exists(delegate(Spot q) { return Roomed(p, q); });
        }
        // (2026-12-28, the owner: "The amount of broken tile fragments I'm seeing from map replays in areas I've been in needs to be
        // fixed") What lies loose beside the map: scraps of the scene that looked like lines, and rooms seen from afar in tatters. A
        // room stays when the player was in it, when it is a tile of the library, when it hangs on one that stays and is mostly closed,
        // or when it is closed and has a door. A line stays when it touches such a room or runs along the path. Only what is shown:
        // called when the tiles are learned. Returns how many rooms went. Nothing is taken off a map on which no room was entered.
        const double TornMost = 0.2, TornAlone = 0.1; const int TidyReach = 6, TidyLine = 3, TidyWay = 60, TidyRoom = 3000;   // shares of a room's edge without a line; cells
        internal static int Tidy(Plan p)
        {
            int w = p.W, h = p.H, v, last = 0; foreach (int r in p.Room) last = Math.Max(last, r); var area = new int[last + 1]; var edge = new int[last + 1]; var open = new int[last + 1]; var doors = new int[last + 1]; var stay = new bool[last + 1]; var way = new byte[w * h]; bool any = false;
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int i = y * w + x, r = p.Room[i]; if (r == 0) continue; area[r]++; bool e = false, o = false;
                for (int d = 0; d < 4; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) { e = true; continue; } int j = ny * w + nx; if (p.Room[j] == r) continue; e = true; if (p.Room[j] == 0 && p.Wall[j] == 0) o = true; }
                if (e) edge[r]++; if (o) open[r]++;
            }
            foreach (var run in p.Way) for (int i = 0; i + 3 < run.Length; i += 2)
            {
                double dx = run[i + 2] - run[i], dy = run[i + 3] - run[i + 1]; int n = 1 + (int)(2 * Math.Sqrt(dx * dx + dy * dy));
                for (int t = 0; t <= n; t++) { int x = (int)((run[i] + dx * t / n - p.X0) * 2), y = (int)((run[i + 1] + dy * t / n - p.Y0) * 2); if ((uint)x >= (uint)w || (uint)y >= (uint)h) continue; way[y * w + x] = 1; int r = p.Room[y * w + x]; if (r > 0) { stay[r] = true; any = true; } }
            }
            if (!any) return 0; foreach (var l in p.Laid) if (l.Room > 0 && l.Room <= last) stay[l.Room] = true;
            var meet = new List<int[]>(); foreach (var d in p.Doors) { if (d.A > 0 && d.A <= last) doors[d.A]++; if (d.B > 0 && d.B <= last) doors[d.B]++; if (d.A > 0 && d.B > 0 && d.A <= last && d.B <= last) meet.Add(new[] { d.A, d.B }); }
            for (int r = 1; r <= last; r++) if (!stay[r] && doors[r] > 0 && area[r] >= TidyRoom && open[r] <= TornAlone * edge[r]) stay[r] = true;
            var had = new HashSet<long>(); for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int a = p.Room[y * w + x]; if (a == 0) continue;
                for (int d = 0; d < 2; d++) for (int s = 1; s <= TidyReach; s++) { int nx = x + (d == 0 ? s : 0), ny = y + (d == 0 ? 0 : s); if (nx >= w || ny >= h) break; int b = p.Room[ny * w + nx]; if (b == a) break; if (b == 0) continue; if (had.Add(Key(a, b))) meet.Add(new[] { a, b }); break; }
            }
            for (bool more = true; more; ) { more = false; foreach (var m in meet) for (int s = 0; s < 2; s++) { int a = m[s], b = m[1 - s]; if (stay[a] && !stay[b] && open[b] <= (doors[b] > 0 ? TornMost : TornAlone) * edge[b]) stay[b] = more = true; } }
            int gone = 0; for (int r = 1; r <= last; r++) if (area[r] > 0 && !stay[r]) gone++;
            var on = new byte[w * h]; for (int i = 0; i < on.Length; i++) { v = p.Room[i]; if (v == 0) continue; if (stay[v]) on[i] = 1; else p.Room[i] = 0; }
            var far = Away(on, w, h); var off = Away(way, w, h); var seen = new bool[w * h]; var q = new List<int>();
            for (int st = 0; st < seen.Length; st++)
            {
                if (seen[st] || p.Wall[st] == 0) continue; q.Clear(); q.Add(st); seen[st] = true; bool keep = false;
                for (int n = 0; n < q.Count; n++) { int i = q[n], x = i % w, y = i / w; if (far[i] <= TidyLine || off[i] <= TidyWay) keep = true; for (int d = 0; d < 8; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (!seen[j] && p.Wall[j] != 0) { seen[j] = true; q.Add(j); } } }
                if (!keep) foreach (int i in q) p.Wall[i] = 0;
            }
            Predicate<Door> lost = delegate(Door d) { return !(d.A > 0 && d.A <= last && stay[d.A]) && !(d.B > 0 && d.B <= last && stay[d.B]) && (d.A > 0 || d.B > 0); }; p.Doors.RemoveAll(lost); return gone;
        }
        // In a room, or within a few px of one.
        static bool Roomed(Plan p, Spot q) { for (int i = 0; i < 9; i++) if (RoomAt(p, new Spot { X = q.X + (i % 3 - 1) * Close, Y = q.Y + (i / 3 - 1) * Close }) > 0) return true; return false; }
        public static double Close = 6;       // map px: "very close" to a door (about a door's own width)

        static readonly int[] Ox = { 1, -1, 0, 0, 1, 1, -1, -1 }, Oy = { 0, 0, 1, -1, 1, -1, 1, -1 };
        // Lines strong enough to be walls: cells over LineLow that touch, with enough of them over LineHigh.
        internal static byte[] WallsOf(Sharp s, out int bx, out int by, out int bw, out int bh)
        {
            int w = s.W, h = s.H; var keep = new byte[w * h]; var seen = new bool[w * h]; var q = new int[1 << 14]; int x0 = w, y0 = h, x1 = -1, y1 = -1;
            for (int st = 0; st < seen.Length; st++)
            {
                if (seen[st] || s.V[st] < LineLow) continue; int n = 0, head = 0, high = 0, ax = w, bx1 = 0, ay = h, by1 = 0; q[n++] = st; seen[st] = true;
                while (head < n)
                {
                    int i = q[head++], x = i % w, y = i / w; if (s.V[i] >= LineHigh) high++; if (x < ax) ax = x; if (x > bx1) bx1 = x; if (y < ay) ay = y; if (y > by1) by1 = y;
                    for (int d = 0; d < 8; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (!seen[j] && s.V[j] >= LineLow) { seen[j] = true; if (n == q.Length) Array.Resize(ref q, 2 * n); q[n++] = j; } }
                }
                if (high < Math.Max(4, n / 5) || Math.Max(bx1 - ax, by1 - ay) < 7) continue;
                for (int i = 0; i < n; i++) keep[q[i]] = 1; x0 = Math.Min(x0, ax); x1 = Math.Max(x1, bx1); y0 = Math.Min(y0, ay); y1 = Math.Max(y1, by1);
            }
            const int Pad = 20; bx = x0 - Pad; by = y0 - Pad; bw = x1 - x0 + 1 + 2 * Pad; bh = y1 - y0 + 1 + 2 * Pad; if (x1 < 0) { bw = bh = 0; return new byte[0]; }
            var o = new byte[bw * bh]; for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) o[(y - by) * bw + x - bx] = keep[y * w + x];
            return o;
        }
        // Each cell's distance to the nearest set one (chessboard), at most 250.
        internal static byte[] Away(byte[] a, int w, int h)
        {
            var d = new byte[a.Length];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int i = y * w + x, v = 250; if (a[i] != 0) { d[i] = 0; continue; } if (x > 0) v = Math.Min(v, d[i - 1]); if (y > 0) { v = Math.Min(v, d[i - w]); if (x > 0) v = Math.Min(v, d[i - w - 1]); if (x + 1 < w) v = Math.Min(v, d[i - w + 1]); } d[i] = (byte)Math.Min(250, v + 1); }
            for (int y = h - 1; y >= 0; y--) for (int x = w - 1; x >= 0; x--) { int i = y * w + x, v = d[i]; if (v == 0) continue; if (x + 1 < w) v = Math.Min(v, d[i + 1] + 1); if (y + 1 < h) { v = Math.Min(v, d[i + w] + 1); if (x > 0) v = Math.Min(v, d[i + w - 1] + 1); if (x + 1 < w) v = Math.Min(v, d[i + w + 1] + 1); } d[i] = (byte)v; }
            return d;
        }
        // Grows labels over cells that may be taken, one ring a step.
        internal static void Spread(int[] lab, int w, int h, int steps, Func<int, bool> may) { Spread(lab, w, h, steps, may, null); }
        static void Spread(int[] lab, int w, int h, int steps, Func<int, bool> may, byte[] ring)
        {
            // (Only the labels' rims grow: the cells deep inside are left out.)
            var edge = new List<int>(); var next = new List<int>();
            for (int i = 0; i < lab.Length; i++) { if (lab[i] <= 0) continue; int x = i % w; if ((x > 0 && lab[i - 1] == 0) || (x + 1 < w && lab[i + 1] == 0) || (i >= w && lab[i - w] == 0) || (i + w < lab.Length && lab[i + w] == 0)) edge.Add(i); }
            for (int n = 0; n < steps && edge.Count > 0; n++)
            {
                next.Clear();
                foreach (int i in edge) { int x = i % w, y = i / w; for (int d = 0; d < 4; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (lab[j] == 0 && may(j)) { lab[j] = lab[i]; next.Add(j); if (ring != null) ring[j] = (byte)(n + 1); } } }
                var t = edge; edge = next; next = t;
            }
        }
        internal static int Label(bool[] on, int[] lab, int w, int h)
        {
            int n = 0; var q = new Stack<int>(1 << 16);
            for (int s = 0; s < on.Length; s++)
            {
                if (!on[s] || lab[s] != 0) continue; lab[s] = ++n; q.Push(s);
                while (q.Count > 0) { int i = q.Pop(), x = i % w, y = i / w; for (int d = 0; d < 4; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (on[j] && lab[j] == 0) { lab[j] = n; q.Push(j); } } }
            }
            return n;
        }
        // Where labels meet: for each two rooms the cells of their meeting.
        internal static Dictionary<long, List<int>> Meet(int[] g, int w, int h)
        {
            var o = new Dictionary<long, List<int>>();
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int i = y * w + x, a = g[i]; if (a == 0) continue;
                for (int d = 0; d < 2; d++) { if (d == 0 ? x + 1 >= w : y + 1 >= h) continue; int b = g[d == 0 ? i + 1 : i + w]; if (b == 0 || b == a) continue; long k = Key(a, b); List<int> l; if (!o.TryGetValue(k, out l)) o[k] = l = new List<int>(); l.Add(i); }
            }
            return o;
        }
        static long Key(int a, int b) { return ((long)Math.Min(a, b) << 32) | (uint)Math.Max(a, b); }
        // A meeting's separate stretches (cells within 4 of each other), each with its length.
        internal static List<List<int>> Parts(List<int> cells, int w)
        {
            var o = new List<List<int>>(); var left = new HashSet<int>(cells);
            foreach (int s in cells)
            {
                if (!left.Remove(s)) continue; var run = new List<int> { s };
                for (int n = 0; n < run.Count; n++) for (int dy = -4; dy <= 4; dy++) for (int dx = -4; dx <= 4; dx++) { int j = run[n] + dy * w + dx; if (left.Remove(j)) run.Add(j); }
                o.Add(run);
            }
            return o;
        }
        internal static int LongOf(List<int> c, int w) { int x0 = int.MaxValue, y0 = x0, x1 = -1, y1 = -1; foreach (int i in c) { x0 = Math.Min(x0, i % w); x1 = Math.Max(x1, i % w); y0 = Math.Min(y0, i / w); y1 = Math.Max(y1, i / w); } return Math.Max(x1 - x0, y1 - y0); }

        public static Plan Cut(Sharp s)
        {
            int bx, by, w, h; var wall = WallsOf(s, out bx, out by, out w, out h); if (w == 0) return null;
            var o = new Plan { S = s, W = w, H = h, X0 = s.X0 + bx / 2.0, Y0 = s.Y0 + by / 2.0, Wall = wall }; var away = Away(wall, w, h); int all = w * h; Clean();
            // Inside: what the outside cannot reach when gaps up to twice the clearance count as closed, for growing clearances.
            var inside = new bool[all]; var outer = new int[all]; var pile = new int[all];   // pile: a working list first, then one array of labels after another
            foreach (int g in new[] { 1, 2, 3, 4, 5, 6, 8 })
            {
                var lab = outer; Array.Clear(lab, 0, all); int n = 0; lab[0] = 1; pile[n++] = 0;
                while (n > 0) { int i = pile[--n], x = i % w, y = i / w; for (int d = 0; d < 4; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (lab[j] == 0 && away[j] > g) { lab[j] = 1; pile[n++] = j; } } }
                Spread(lab, w, h, g + 1, delegate(int j) { return wall[j] == 0; });
                for (int i = 0; i < all; i++) if (wall[i] == 0 && lab[i] == 0) inside[i] = true;
            }
            // A niche of the outside is not a room: some of it must be over 4 from the outside and the walls.
            var not = new byte[all]; for (int i = 0; i < all; i++) not[i] = (byte)(inside[i] ? 0 : 1); var deep = Away(not, w, h);
            var part = pile; Array.Clear(part, 0, all); int parts = Label(inside, part, w, h); var real = new bool[parts + 1]; for (int i = 0; i < all; i++) if (deep[i] > 4) real[part[i]] = true; real[0] = false; not = deep = null;
            var on = new bool[all]; for (int i = 0; i < all; i++) { inside[i] = real[part[i]]; on[i] = inside[i] && away[i] > Clear; }
            var room = new int[all]; int rooms = Label(on, room, w, h); Spread(room, w, h, 8, delegate(int j) { return inside[j]; });
            var area = new int[rooms + 1]; foreach (int r in room) area[r]++;
            on = null; var g2 = pile; Array.Copy(room, g2, all); Spread(g2, w, h, 4, delegate(int j) { return wall[j] != 0; });
            var meet = Meet(g2, w, h); g2 = part = null; Clean(); var up = new int[rooms + 1]; for (int i = 0; i <= rooms; i++) up[i] = i;
            var rim = new bool[rooms + 1]; { var e = pile; for (int i = 0; i < all; i++) e[i] = outer[i] != 0 ? 1 : 0; outer = null; Spread(e, w, h, 5, delegate(int j) { return wall[j] != 0; }); for (int i = 0; i < all; i++) if (room[i] != 0) { int x = i % w, y = i / w; for (int d = 0; d < 4; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx < (uint)w && (uint)ny < (uint)h && e[ny * w + nx] != 0) rim[room[i]] = true; } } }
            // Where one tile ends and the next begins two rooms stay two, however small the one is.
            // (looked for once the scraps between two crossing outlines have gone to one of them)
            var ground = GroundOf(o, inside); var end = new HashSet<long>(); bool ready = false;
            while (true)
            {
                long best = -1; double top = 0; var nb = new Dictionary<int, int>();
                foreach (var m in meet)
                {
                    if (end.Contains(m.Key)) continue; int a = (int)(m.Key >> 32), b = (int)m.Key, small = Math.Min(area[a], area[b]); if (!ready && small >= TileLeast) continue; var ps = Parts(m.Value, w); int len = 0; foreach (var c in ps) len = Math.Max(len, LongOf(c, w));
                    // Two rooms that meet in several places close together are one room with a ledge between.
                    bool ledge = ps.Count > 1 && LongOf(m.Value, w) < 120 && len >= DoorLeast;
                    double v = (len > DoorMost ? len : 0) + (small < RoomLeast ? 1000 - small : 0) + (ledge ? 50 : 0); if (v > 0) v += m.Value.Count * 0.01;
                    if (v > top) { top = v; best = m.Key; }
                    nb[a] = nb.ContainsKey(a) ? -1 : b; nb[b] = nb.ContainsKey(b) ? -1 : a;
                }
                if (best < 0 && !ready)
                {
                    ready = true; var now = pile; for (int i = 0; i < all; i++) { int q = room[i]; while (up[q] != q) q = up[q]; now[i] = q; }
                    foreach (var m in meet)
                    {
                        int a = (int)(m.Key >> 32), b = (int)m.Key; var ps = Parts(m.Value, w); if (ps.Count != 1 || LongOf(ps[0], w) > 2 * EndMost) continue;
                        var d = DoorOf(o, ps[0], a, b); EndOf(o, d, ground, now); if (d.End && Long(d, Math.Min(area[a], area[b]))) end.Add(m.Key);
                    }
                    continue;
                }
                if (best < 0) foreach (var e in nb) if (e.Value > 0 && !rim[e.Key]) { best = Key(e.Key, e.Value); break; }   // an island in a room: a table, a pit
                if (best < 0) break;
                {
                    List<int> on2; int a = (int)(best >> 32), b = (int)best; if (meet.TryGetValue(best, out on2) && Math.Min(area[a], area[b]) >= RoomLeast && rim[a] && rim[b])   // (one with no outer edge is a table or a pit)
                    {
                        List<int> c = null; var ps = Parts(on2, w); foreach (var q in ps) if (c == null || q.Count > c.Count) c = q;
                        var d = DoorOf(o, c, a, b); if (d.Long * 2 >= DoorLeast) { d.Open = LongOf(c, w) > DoorMost ? 1 : ps.Count > 1 ? 2 : 0; if (d.Open > 0) o.Joined.Add(d); }
                    }
                }
                int to = (int)(best >> 32), from = (int)best; if (area[to] < area[from]) { int t = to; to = from; from = t; }
                up[from] = to; area[to] += area[from]; rim[to] |= rim[from]; var next = new Dictionary<long, List<int>>(); var still = new HashSet<long>();
                foreach (var m in meet) { int a = (int)(m.Key >> 32), b = (int)m.Key; if (a == from) a = to; if (b == from) b = to; if (a == b) continue; List<int> l; if (next.TryGetValue(Key(a, b), out l)) { l.AddRange(m.Value); still.Remove(Key(a, b)); } else { next[Key(a, b)] = m.Value; if (end.Contains(m.Key)) still.Add(Key(a, b)); } }
                meet = next; end = still;
            }
            for (int i = 0; i < all; i++) { int r = room[i]; while (up[r] != r) r = up[r]; room[i] = r; }
            Clean(); foreach (var m in meet) foreach (var c in Parts(m.Value, w)) o.Doors.Add(DoorOf(o, c, (int)(m.Key >> 32), (int)m.Key));
            // Side by side with a sliver of nothing between their walls: the way through is where they come closest.
            var g3 = pile; Array.Copy(room, g3, all); var ring = new byte[all]; Spread(g3, w, h, 9, delegate(int j) { return true; }, ring);
            foreach (var m in Meet(g3, w, h))
            {
                if (meet.ContainsKey(m.Key)) continue; int least = 99; foreach (int i in m.Value) least = Math.Min(least, ring[i]);
                var near = new List<int>(); foreach (int i in m.Value) if (ring[i] <= least + 1) near.Add(i);
                List<int> c = null; foreach (var q in Parts(near, w)) if (c == null || q.Count > c.Count) c = q;
                if (LongOf(c, w) <= DoorMost) o.Doors.Add(DoorOf(o, c, (int)(m.Key >> 32), (int)m.Key));
            }
            var size = new Dictionary<int, int>(); foreach (int i in room) { int v; size.TryGetValue(i, out v); size[i] = v + 1; }
            foreach (var d in o.Doors) { EndOf(o, d, ground, room); int sa, sb; size.TryGetValue(d.A, out sa); size.TryGetValue(d.B, out sb); if (!Long(d, Math.Min(sa, sb))) d.End = false; }
            o.Maybe = new List<Door>(o.Doors); o.Doors.RemoveAll(delegate(Door d) { return !d.End; });   // not sure: no mark
            o.Room = room; var ids = new HashSet<int>(); int was = 0; foreach (int i in room) if (i != was) { ids.Add(i); was = i; } ids.Remove(0); o.Rooms = ids.Count;
            // Scraps: lines that belong to no room and are short.
            Scraps(o); return o;
        }
        // (the owner: "only where a defined tile ends") The game closes every tile's outline, so where one tile joins the next
        // a line crosses the way, and at both of its ends the two outlines part and leave empty ground between them. A
        // narrow place inside one outline has no line across; a ledge or a platform has rooms at its ends, not ground.
        // (2026-12-27) Fornax and Tau have ways up to 18 map px wide, others 13. Until then the reader took two rooms for one there:
        // on real tiles 20 instead of 13 cuts just those that hold two rooms. A piece at such a wide way that is no
        // longer than the way is wide is a doorway or a table, not a tile.
        public static double EndLine = 0.75, TileLeast = 150, EndMost = 20, EndUsual = 13;
        static bool Long(Door d, int area) { return d.Long <= EndUsual || area >= 1.1 * 4 * d.Long * d.Long; }
        static bool[] GroundOf(Plan o, bool[] inside)
        {
            int w = o.W, h = o.H; var free = new bool[w * h]; for (int i = 0; i < free.Length; i++) free[i] = o.Wall[i] == 0 && !inside[i];
            var ground = new bool[w * h]; var q = new Stack<int>(); q.Push(0); ground[0] = true;
            while (q.Count > 0) { int i = q.Pop(), x = i % w, y = i / w; for (int d = 0; d < 4; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (free[j] && !ground[j]) { ground[j] = true; q.Push(j); } } }
            return ground;
        }
        static void EndOf(Plan o, Door d, bool[] ground, int[] room)
        {
            int w = o.W, h = o.H;
            double mx = (d.X - o.X0) * 2, my = (d.Y - o.Y0) * 2; int on = 0, n = 0;
            // The way through goes from the one room's middle nearby to the other's; the door lies across it.
            double ax = 0, ay = 0, bx = 0, by = 0; int an = 0, bn = 0; int rr = (int)Math.Max(9, d.Long + 4);
            for (int y = -rr; y <= rr; y++) for (int x = -rr; x <= rr; x++) { int nx = (int)mx + x, ny = (int)my + y; if (x * x + y * y > rr * rr || (uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int q0 = room[ny * w + nx]; if (q0 == d.A) { ax += x; ay += y; an++; } else if (q0 == d.B) { bx += x; by += y; bn++; } }
            if (an > 0 && bn > 0) d.Turn = Math.Atan2(by / bn - ay / an, bx / bn - ax / an) * 180 / Math.PI + 90;
            double t = d.Turn * Math.PI / 180, ux = Math.Cos(t), uy = Math.Sin(t);
            // Side by side ways through: each must cross a line.
            for (double e = -0.7 * d.Long; e <= 0.7 * d.Long + 0.01; e += Math.Max(1, 0.35 * d.Long))
            {
                bool hit = false; for (double f = -7; f <= 7 && !hit; f += 0.5) { int nx = (int)Math.Round(mx + ux * e - uy * f), ny = (int)Math.Round(my + uy * e + ux * f); hit = (uint)nx < (uint)w && (uint)ny < (uint)h && o.Wall[ny * w + nx] != 0; }
                n++; if (hit) on++;
            }
            d.Line = on / (double)n; d.Ground = 0;
            for (int side = -1; side <= 1; side += 2)
            {
                double cx = mx + ux * side * (d.Long + 3), cy = my + uy * side * (d.Long + 3); bool hit = false;
                for (int y = -7; y <= 7 && !hit; y++) for (int x = -7; x <= 7 && !hit; x++) { if (x * x + y * y > 49 || (x * ux + y * uy) * side < -3) continue; int nx = (int)cx + x, ny = (int)cy + y; hit = (uint)nx < (uint)w && (uint)ny < (uint)h && ground[ny * w + nx]; }
                if (hit) d.Ground++;
            }
            // A room here open to the ground with no wall between was only partly seen: its outline can't be trusted yet.
            int open = 0; for (int y = -14; y <= 14; y++) for (int x = -14; x <= 14; x++)
            {
                int nx = (int)mx + x, ny = (int)my + y; if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue; int i = ny * w + nx;
                if (ground[i] && ((room[i - 1] != 0 && o.Wall[i - 1] == 0) || (room[i + 1] != 0 && o.Wall[i + 1] == 0) || (room[i - w] != 0 && o.Wall[i - w] == 0) || (room[i + w] != 0 && o.Wall[i + w] == 0))) open++;
            }
            d.Open = open; d.End = open <= 3 && d.Line >= EndLine && d.Ground == 2 && d.Long <= EndMost;
        }
        // The rooms that are one whole tile for sure: closed all round but for the marked doors, no uncertain way to another
        // room, and seen in several looks. unsure: rooms closed as well but for an uncertain way.
        public static List<int> WholeRooms(Plan p, List<int> unsure)
        {
            var edge = new Dictionary<int, int>(); var open = new Dictionary<int, int>(); var not = new HashSet<int> { 0 }; int w = p.W, h = p.H, v;
            for (int y = 1; y < h - 1; y++) for (int x = 1; x < w - 1; x++)
            {
                int i = y * w + x, r = p.Room[i]; if (r == 0) continue; bool e = false, o = false;
                for (int d = 0; d < 4; d++) { int j = (y + Oy[d]) * w + x + Ox[d]; if (p.Room[j] == r) continue; e = true; if (p.Room[j] == 0 && p.Wall[j] == 0) o = true; }
                if (e) { edge.TryGetValue(r, out v); edge[r] = v + 1; } if (o) { open.TryGetValue(r, out v); open[r] = v + 1; }
            }
            foreach (var d in p.Maybe) if (!d.End) { not.Add(d.A); not.Add(d.B); }
            var ids = new List<int>(); foreach (var e in edge) { open.TryGetValue(e.Key, out v); if (v > 0.02 * e.Value || e.Key == 0) continue; if (!not.Contains(e.Key)) ids.Add(e.Key); else if (unsure != null) unsure.Add(e.Key); }
            return ids;
        }
        // (2026-12-25, the owner: "it only starts showing a new map tile when you ... start going into that ... So you can see
        // the boundaries of a tile that you're in before you go into any other") When each room came onto the map: { the last
        // look that had its place in view without its lines, the first with them }, ms; 0 for the former when no look had.
        // Lines near another room are left out: they may be the neighbour's.
        public static Dictionary<int, long[]> Shown(Plan p, List<WideLook> looks)
        {
            int w = p.W, h = p.H; var near = (int[])p.Room.Clone(); Spread(near, w, h, 5, delegate(int j) { return true; });
            var at = new Dictionary<int, List<int>>(); List<int> l;
            for (int y = 8; y < h - 8; y++) for (int x = 8; x < w - 8; x++)
            {
                int i = y * w + x, r = near[i]; if (p.Wall[i] == 0 || r == 0) continue; bool other = false;
                for (int dy = -7; dy <= 7 && !other; dy += 7) for (int dx = -7; dx <= 7; dx += 7) { int q = near[i + dy * w + dx]; if (q != 0 && q != r) other = true; }
                if (other) continue; if (!at.TryGetValue(r, out l)) at[r] = l = new List<int>(); l.Add(i);
            }
            var ks = new List<WideLook>(looks); ks.Sort(delegate(WideLook a, WideLook b) { return a.At.CompareTo(b.At); }); var level = new Dictionary<int, List<double[]>>();
            foreach (var k in ks)
            {
                var f = k.Fine(); double a = k.Yaw * Math.PI / 180, cs = Math.Cos(a), sn = Math.Sin(a);
                foreach (var e in at)
                {
                    int step = Math.Max(1, e.Value.Count / 400), n = 0, all = 0; double s = 0;
                    for (int i = 0; i < e.Value.Count; i += step)
                    {
                        double dx = (p.X0 + (e.Value[i] % w) / 2.0 - k.X) * 2, dy = (p.Y0 + (e.Value[i] / w) / 2.0 - k.Y) * 2; int lx = (int)(cs * dx - sn * dy + R + 0.5), ly = (int)(sn * dx + cs * dy + R + 0.5); all++; if (lx < 1 || ly < 1 || lx >= N - 1 || ly >= N - 1) continue;
                        int j = ly * N + lx; if (f[j] == 0) continue; n++; s += Math.Max(f[j], Math.Max(Math.Max(f[j - 1], f[j + 1]), Math.Max(f[j - N], f[j + N]))) - 1;
                    }
                    if (n < 25 || n < 0.35 * all) continue; List<double[]> v; if (!level.TryGetValue(e.Key, out v)) level[e.Key] = v = new List<double[]>(); v.Add(new[] { k.At, s / n });
                }
            }
            var o = new Dictionary<int, long[]>();
            foreach (var e in level)
            {
                var v = new List<double>(); foreach (var q in e.Value) v.Add(q[1]); v.Sort(); double full = v[(int)(v.Count * 0.8)], bar = Math.Max(ShownLeast, 0.6 * full); int first = -1;
                for (int i = 0; i < e.Value.Count && first < 0; i++) { if (e.Value[i][1] < bar) continue; int on = 0, n = 0; for (int j = i; j < Math.Min(e.Value.Count, i + 5); j++) { n++; if (e.Value[j][1] >= bar) on++; } if (on * 2 > n) first = i; }
                if (first >= 0) o[e.Key] = new[] { first == 0 ? 0 : (long)e.Value[first - 1][0], (long)e.Value[first][0] };
            }
            return o;
        }
        public static double ShownLeast = 3.5;
        // The second word on where a tile ends: two rooms of which one was on the map while the other's place was in view and
        // still empty are two tiles, also where the outline alone left it open (partly seen). A ledge in one tile never is.
        public int Timed;                     // ways it settled
        void ByTime(Plan p, List<WideLook> looks)
        {
            var at = Shown(p, looks); long[] a, b;
            foreach (var d in p.Maybe)
            {
                if (d.End || d.Line < EndLine || d.Ground < 1 || d.Long > EndUsual || !at.TryGetValue(d.A, out a) || !at.TryGetValue(d.B, out b)) continue;
                if (a[1] <= b[0] || b[1] <= a[0]) { d.End = true; p.Doors.Add(d); Timed++; }
            }
        }
        internal static Door DoorOf(Plan o, List<int> c, int a, int b)
        {
            double mx = 0, my = 0, xx = 0, yy = 0, xy = 0; foreach (int i in c) { mx += i % o.W; my += i / o.W; } mx /= c.Count; my /= c.Count;
            foreach (int i in c) { double dx = i % o.W - mx, dy = i / o.W - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
            return new Door { X = o.X0 + mx / 2, Y = o.Y0 + my / 2, Turn = 0.5 * Math.Atan2(2 * xy, xx - yy) * 180 / Math.PI, Long = Math.Max(4, LongOf(c, o.W) / 2.0), A = a, B = b };
        }
        static void Scraps(Plan o)
        {
            int w = o.W, h = o.H; var near = new int[w * h]; for (int i = 0; i < near.Length; i++) near[i] = o.Room[i] != 0 ? 1 : 0; Spread(near, w, h, 6, delegate(int j) { return true; });
            var seen = new bool[w * h]; var q = new List<int>();
            for (int s = 0; s < seen.Length; s++)
            {
                if (seen[s] || o.Wall[s] == 0) continue; q.Clear(); q.Add(s); seen[s] = true; bool by = false;
                for (int n = 0; n < q.Count; n++) { int i = q[n], x = i % w, y = i / w; if (near[i] != 0) by = true; for (int d = 0; d < 8; d++) { int nx = x + Ox[d], ny = y + Oy[d]; if ((uint)nx >= (uint)w || (uint)ny >= (uint)h) continue; int j = ny * w + nx; if (!seen[j] && o.Wall[j] != 0) { seen[j] = true; q.Add(j); } } }
                if (!by && LongOf(q, w) < 60) foreach (int i in q) o.Wall[i] = 0;
            }
        }

        // The owner's rule: passed through, blue; came very close and never went through, red; else yellow. Only places
        // seen one right after the other count; a stretch where the place was not known says nothing.
        static int RoomAt(Plan p, Spot s) { int x = (int)((s.X - p.X0) * 2), y = (int)((s.Y - p.Y0) * 2); return (uint)x < (uint)p.W && (uint)y < (uint)p.H ? p.Room[y * p.W + x] : 0; }
        static void Mark(Plan p, List<List<Spot>> path)
        {
            // Where the path goes from one tile into the next, the mark between the two that lies nearest was passed.
            foreach (var run in path)
            {
                int was = 0, last = 0, same = 0, now = 0;   // the room left and its last place; the room come into and for how many places
                for (int i = 0; i < run.Count; i++)
                {
                    int r = RoomAt(p, run[i]); if (r == 0) continue; if (r == was) { last = i; same = 0; continue; }
                    if (was == 0) { was = r; last = i; continue; }
                    if (r != now) { now = r; same = 0; } if (++same < 3) continue;
                    int j = last + 1; while (j < i && RoomAt(p, run[j]) != r) j++;
                    double dx = run[j].X - run[last].X, dy = run[j].Y - run[last].Y, x = (run[j].X + run[last].X) / 2, y = (run[j].Y + run[last].Y) / 2, best = 20; Door by = null;
                    foreach (var d in p.Doors) if ((d.A == was && d.B == r) || (d.A == r && d.B == was)) { double e = Math.Sqrt((d.X - x) * (d.X - x) + (d.Y - y) * (d.Y - y)); if (e < best) { best = e; by = d; } }
                    if (by != null && dx * dx + dy * dy < 900) by.State = 2;
                    was = r; last = i; same = 0;
                }
            }
            foreach (var d in p.Doors)
            {
                double a = d.Turn * Math.PI / 180, ux = Math.Cos(a), uy = Math.Sin(a), half = d.Long / 2 + 2, near = double.MaxValue;
                foreach (var run in path) for (int i = 0; i < run.Count && d.State != 2; i++)
                {
                    double x = run[i].X - d.X, y = run[i].Y - d.Y, along = x * ux + y * uy, off = y * ux - x * uy, over = Math.Max(0, Math.Abs(along) - d.Long / 2); near = Math.Min(near, Math.Sqrt(over * over + off * off));
                    if (i == 0) continue;
                    double x0 = run[i - 1].X - d.X, y0 = run[i - 1].Y - d.Y, al0 = x0 * ux + y0 * uy, of0 = y0 * ux - x0 * uy; if ((of0 < 0) == (off < 0)) continue;
                    double f = of0 / (of0 - off); if (Math.Abs(al0 + (along - al0) * f) > half) continue;
                    // Through it, not along its line: a step to each side before or after.
                    double lo = 0, hi = 0; for (int j = Math.Max(0, i - 12); j < Math.Min(run.Count, i + 12); j++) { double o = (run[j].Y - d.Y) * ux - (run[j].X - d.X) * uy; lo = Math.Min(lo, o); hi = Math.Max(hi, o); }
                    if (lo < -1.5 && hi > 1.5) d.State = 2;
                }
                if (d.State != 2) d.State = near <= Close ? 1 : 0;
            }
        }

        // ---- the picture --------------------------------------------------------------------------------------------
        public static readonly Color Ground = Color.FromArgb(18, 20, 24), Floor = Color.FromArgb(33, 44, 58), Wall = Color.FromArgb(165, 205, 230), PathLine = Color.FromArgb(255, 190, 60);
        public static readonly Color[] DoorColour = { Color.FromArgb(250, 215, 70), Color.FromArgb(240, 80, 80), Color.FromArgb(80, 150, 255) };
        class Panel { public List<TileLaid> On = new List<TileLaid>(); public List<Jump> Jumps = new List<Jump>(); public Plan P; public List<List<Spot>> Path; public long From; public double Fixed; }
        List<Panel> panels = new List<Panel>();
        public int Placed { get { int n = 0; lock (Gate) foreach (var k in Looks) if (k.Map >= 0) n++; return n; } }
        public double Checked { get { int n = 0, s = 0; foreach (var p in panels) foreach (var r in p.Path) foreach (var q in r) { n++; if (q.Sure) s++; } return n == 0 ? 0 : s / (double)n; } }   // the part of the way two sources agree on
        public double Covered;                // the part of the reader's places that came onto the joined maps

        // (2026-12-25, the owner: "the direction they start going should be oriented north") Turns a joined map so that the
        // first steady way on it goes up: from the first place to the first one Head map px off (a turn or a step on the spot
        // says nothing); nowhere that far, the way the player faced in the first look, which the game's map shows upward. Only
        // the looks' places are turned, before anything is drawn from them, so nothing loses sharpness.
        public static double Head = 30;
        void North(int m, List<WideLook> looks)
        {
            var path = PathOn(m, looks); double dx = 0, dy = 0; if (path.Count == 0) return; var a = path[0][0];
            foreach (var r in path) { foreach (var q in r) { dx = q.X - a.X; dy = q.Y - a.Y; if (dx * dx + dy * dy >= Head * Head) break; } if (dx * dx + dy * dy >= Head * Head) break; }
            if (dx * dx + dy * dy < Head * Head) { WideLook f = null; foreach (var k in looks) if (k.Map == m && (f == null || k.At < f.At)) f = k; if (f == null) return; double y = f.Yaw * Math.PI / 180; dx = -Math.Sin(y); dy = -Math.Cos(y); }
            Spin(m, (-Math.PI / 2 - Math.Atan2(dy, dx)) * 180 / Math.PI);
        }
        void Spin(int m, double turn)
        {
            double t = turn * Math.PI / 180, c = Math.Cos(t), s = Math.Sin(t);
            foreach (var h in maps[m].In) { var k = h.K; double x = k.X, y = k.Y; k.X = c * x - s * y; k.Y = s * x + c * y; k.Yaw -= turn; }
        }
        // (2026-12-25, the owner: "all the tiles should orient at 90 degrees because that's how most of them are set to
        // connect") The way a map's tiles are squared: 0 to 90 degrees, where its long straight lines (their shadow is the
        // sharpest along them) and the doors' bars agree best. sure: times better than any way more than 8 degrees off.
        public static double SquareMin = 1.5;
        public static double Square(Plan p, out double sure)
        {
            var xs = new List<float>(); var ys = new List<float>(); var rnd = new Random(1); int n = 0; for (int i = 0; i < p.Wall.Length; i++) if (p.Wall[i] != 0) n++; double part = 30000.0 / Math.Max(1, n);
            for (int i = 0; i < p.Wall.Length; i++) if (p.Wall[i] != 0 && rnd.NextDouble() < part) { xs.Add(i % p.W + (float)rnd.NextDouble()); ys.Add(i / p.W + (float)rnd.NextDouble()); }
            int r = p.W + p.H + 4; var h = new int[2 * r]; var z = new double[180]; double w = 0; foreach (var d in p.Doors) if (d.End) w += d.Long;
            for (int k = 0; k < 180; k++) for (int q = 0; q < 2; q++)
            {
                double a = (k / 2.0 + 90 * q) * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); Array.Clear(h, 0, h.Length); for (int i = 0; i < xs.Count; i++) h[(int)(c * xs[i] + s * ys[i] + r)]++;
                for (int i = 3; i < h.Length; i++) { double e = h[i] + h[i - 1] - h[i - 2] - h[i - 3]; z[k] += e * e; }
            }
            var by = (double[])z.Clone(); Array.Sort(by); double mid = by[90], top = Math.Max(1e-9, by[179] - mid); int at = 0; double other = 0;
            for (int k = 0; k < 180; k++) { double v = 0; foreach (var d in p.Doors) if (d.End) { double e = Off(d.Turn, k / 2.0) / 4; v += d.Long * Math.Exp(-e * e / 2); } z[k] = Math.Max(0, z[k] - mid) / top + (w > 0 ? v / w : 0); if (z[k] > z[at]) at = k; }
            for (int k = 0; k < 180; k++) if (Math.Abs(Off(k / 2.0, at / 2.0)) > 8) other = Math.Max(other, z[k]);
            sure = xs.Count < 2000 ? 0 : z[at] / Math.Max(0.1, other); return at / 2.0;
        }
        public double Squared;                // the last map's sure: 0, too little to tell
        static double Off(double a, double b) { return ((a - b) % 90 + 135) % 90 - 45; }   // a from b, quarter turns aside
        // The big arrays a step has done with go now, not at some later full collection. In the background: the helper's other
        // threads go on. (2026-12-26) Also between a map's two cuts, where a collection that halts every thread was made up to
        // thirteen times a map: with the helper's 650 MB in play each such halt is 0.3 to 0.5 s, and the next mission has often
        // begun. The most held meanwhile measured the same (108 MB for 60 looks).
        static void Clean() { GC.Collect(2, GCCollectionMode.Forced, false); }
        // The whole work after a mission: joined, sharpened, cut into rooms, the doors judged by the path. False: nothing
        // worth showing (the reader's own maps are drawn instead).
        public bool Build(Func<bool> stop) { try { return Make(stop); } finally { MapRoom.Drop(); } }
        bool Make(Func<bool> stop)
        {
            lock (Gate) if (given.Count > 0) { bands = given; given = new List<Band>(); }
            var seen = new HashSet<TileSheet>(); panels.Clear(); Timed = 0; Join(stop); ByLog(); Check(stop); if (stop != null && stop()) return false;
            List<WideLook> looks; lock (Gate) looks = new List<WideLook>(Looks);
            for (int m = 0; m < maps.Count; m++) maps[m].T = null;   // (their memory: the sharpening makes its own)
            MapRoom.Drop(); Clean();
            int all = 0, got = 0; Panel odd = null; bool bigMap = true; foreach (var b in bands) for (int i = 0; i < b.P.Length; i += 2) if (!float.IsNaN(b.P[i])) all++;
            // (2026-12-28, the ride out after a Zariman mission: a black screen and the scene, read as a piece of map) A handful of
            // looks none of which found its own place on what the others show is no map, when the mission has a real one.
            var real = new bool[maps.Count]; for (int m = 0; m < maps.Count; m++) real[m] = maps[m].In.Exists(delegate(Half h) { return h.K.Sure; }); bool any = Array.IndexOf(real, true) >= 0;
            for (int m = 0; m < maps.Count; m++)
            {
                if (any && !real[m] && maps[m].Level < CornerLevel && maps[m].In.Count <= ScrapMost) continue;
                // (2026-12-27, a mission followed on the small map alone: two minutes of its path were gone) The small map shows little
                // round the player, so a piece of it often closes no room. Its lines and the path on it are shown all the same.
                bool corner = maps[m].Level >= CornerLevel;
                if (maps[m].In.Count < PieceLeast) continue; North(m, looks); var s = Sharpen(m, 2); if (stop != null && stop()) return false; var p = Cut(s); if (p == null || (p.Rooms == 0 && !corner)) continue;
                // Squared: turned by the little that puts its tiles upright (the start's direction stays the nearest to up), drawn
                // again from the looks, so nothing blurs, and the doors' bars laid along.
                double sure, off = Off(Square(p, out sure), 0); if (sure >= SquareMin)
                {
                    if (Math.Abs(off) > 0.4) { Spin(m, -off); s = null; p = null; Clean(); s = Sharpen(m, 0); if (stop != null && stop()) return false; p = Cut(s); if (p == null || (p.Rooms == 0 && !corner)) continue; Square(p, out sure); }
                }
                Squared = sure; Clean(); var path = PathOn(m, looks);
                if (!corner && Back(m, s, p, path, stop) > 0) { Clean(); var more = Cut(s); if (more != null && more.Rooms > 0) p = more; }
                if (stop != null && stop()) return false; s = p.S;
                if (sure >= SquareMin) foreach (var l in new[] { p.Doors, p.Maybe }) foreach (var d in l) { double t = Off(d.Turn, 0); if (Math.Abs(t) < 12) d.Turn -= t; }
                long from = long.MaxValue; foreach (var h in maps[m].In) from = Math.Min(from, h.K.At);
                if (!(corner && path.Exists(delegate(List<Spot> r) { return r.Count > 1; })) && !Walked(p, path, maps[m].In)) { if (odd == null || path.Count > odd.Path.Count) odd = new Panel { P = p, Path = path, From = from, Jumps = JumpsOn(m, path, looks) }; s.V = null; continue; }
                { var on = new List<WideLook>(); foreach (var h in maps[m].In) on.Add(h.K); ByTime(p, on); } bool learn = maps[m].Level < CornerLevel; bigMap = bigMap && learn;   // (the library's tiles are the big map's size)
                foreach (var r in path) { var q = new List<float>(); foreach (var e in r) if (q.Count == 0 || Math.Abs(q[q.Count - 2] - e.X) + Math.Abs(q[q.Count - 1] - e.Y) >= 1) { q.Add((float)e.X); q.Add((float)e.Y); } if (q.Count >= 4) p.Way.Add(q.ToArray()); }
                if (OnCut != null && learn) OnCut(p, from);
                if (Lib != null && learn) try { Lib.Place = Place; Lib.At = from; Lib.Learn(p, Set, seen); } catch (Exception e) { LibError = e.Message; Lib = null; } s.V = null; double fix = Lib != null && learn ? Lib.Fixed : 0; if (Math.Abs(Off(fix, 0)) < 2) fix -= Off(fix, 0);
                Mark(p, path); try { TileDraw.Put(p); } catch (Exception e) { LibError = e.Message; } if (!corner) Tidy(p); foreach (var r in path) if (r.Count > 1 || r[0].At != r[0].To) got += r.Count;
                panels.Add(new Panel { P = p, Path = path, From = from, Fixed = fix, Jumps = JumpsOn(m, path, looks), On = Lib != null && learn ? Lib.On : new List<TileLaid>() });
            }
            if (panels.Count == 0 && odd != null) panels.Add(odd);
            Func<Panel, int> way = delegate(Panel q) { int n = 0; foreach (var r in q.Path) n += r.Count; return n; }; if (panels.Exists(delegate(Panel q) { return way(q) >= 10 * ScrapWay; })) panels.RemoveAll(delegate(Panel q) { return way(q) < ScrapWay; });
            Refs.Clear(); foreach (var t in seen) Refs.Add(t.Ref); maps.Clear(); Clean(); panels.Sort(delegate(Panel a, Panel b) { return a.From.CompareTo(b.From); });
            CheckLog(); if (Lib != null && bigMap && LogUsed >= 8 && LogOff < 6) Lib.AddScale(PerMetre); try { TagRooms(); } catch (Exception e) { taught = null; LibError = e.Message; }   // (a mark not placed must never cost the map)
             Covered = all == 0 ? 1 : got / (double)all; return panels.Count > 0;
        }
        // ---- after the mission, by itself ---------------------------------------------------------------------------
        // Builds the map on a thread of the lowest priority and puts it in the place of the pictures the reader's own maps
        // made (map, path, small: the files, which are there already). Those stay when too little came together (Covered
        // under CoverMin). Asked again while it works (the mission went on), it starts over once it is done.
        public static double CoverMin = 0.6;
        public Action<Plan, long> OnCut;      // a map cut, before anything is learned from it (its start, ms)
        public string Mission = "", State = ""; public int BuildMs; public bool Building { get { return worker != null; } }
        // The tile library (PantheonTileLib.cs), a file: read once at this mission's first build and learned from afresh at
        // each later one, so a mission saved twice teaches once. One mission at a time (LibGate).
        public TileLib Lib; public void OpenLib() { LibRead(); } public string Set = "", Place = "", LibPath = "", LibError = ""; byte[] libWas; int libEdit; internal static int Edits; internal static readonly object LibGate = new object();
        static ITileFixes FixesFor(string lib) { return TileLib.FixesOf == null ? null : TileLib.FixesOf(lib); }
        // The map is made without it when the file cannot be read or written (LibError).
        void LibRead() { try { LibLoad(); } catch (Exception e) { LibError = e.Message; Lib = null; } }
        void LibWrite() { try { LibSave(); } catch (Exception e) { LibError = e.Message; } }
        void LibLoad()
        {
            Lib = null; if (LibPath == "") return; if (libEdit != Edits) libWas = null; libEdit = Edits;   // (a person corrected tiles since: that must not be written over)
            if (libWas == null) libWas = File.Exists(LibPath) ? File.ReadAllBytes(LibPath) : new byte[0];
            Lib = TileLib.From(libWas); if (Lib != null) { Lib.Fixes = FixesFor(LibPath); Lib.Restore(); Lib.Repair(); return; }
            string aside = LibPath + ".bad"; if (File.Exists(aside)) File.Delete(aside); File.Move(LibPath, aside); libWas = new byte[0]; Lib = new TileLib { Fixes = FixesFor(LibPath) }; Lib.Restore();
        }
        static string ReadyOf(string lib) { return Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(lib)), "share-ready.json"); }
        // The list for other players written again, as when a person changed a tag (PantheonTileTags.cs). The library stays as it is.
        public static void ShareAgain(string lib)
        {
            lock (LibGate) { if (!File.Exists(lib)) return; var l = TileLib.From(File.ReadAllBytes(lib)); if (l == null) return; l.Fixes = FixesFor(lib); l.Restore(); l.WriteReady(ReadyOf(lib)); }
        }
        void LibSave()
        {
            if (Lib == null || Lib.New + Lib.Known == 0) return; try { Lib.WriteReady(ReadyOf(LibPath)); } catch (Exception e) { LibError = e.Message; }   // (first: it makes the lines the library keeps)
            Directory.CreateDirectory(Path.GetDirectoryName(LibPath)); File.WriteAllBytes(LibPath + ".new", Lib.Bytes());
            if (File.Exists(LibPath)) File.Replace(LibPath + ".new", LibPath, null); else File.Move(LibPath + ".new", LibPath);
            if (Lib.Fixes != null) Lib.Fixes.Save();
        }
        // What happened in which tile (PantheonTileTags.cs). TagEvents: the events that mark a tile, TagMission: the mission's type,
        // both told by Pantheon.Trail.psm1 before the map is made. An event marks the known tile the player was in at its time,
        // by the nearest place on the path; none when that is too far off in time or the room is no known tile.
        // (2026-12-28) And where in the tile: the thing's own place where the log gives one and its places hold on this map
        // (CheckLog), else where the player stood. All the places of a mission are taught, not the first alone.
        public List<TagEvent> TagEvents = new List<TagEvent>(); public string TagMission = ""; TileTaught taught, taughtWas;
        // The known tile at a place of a map, looking a little round it (a console stands at a wall); null for none.
        static TileLaid Under(Panel on, double x, double y)
        {
            int room = 0; for (int ring = 0; ring <= 2 * Close && room == 0; ring++) for (int i = 0; i < 8 && room == 0; i++) room = RoomAt(on.P, new Spot { X = x + Ox[i] * ring / 2.0, Y = y + Oy[i] * ring / 2.0 });
            return room == 0 ? null : on.On.Find(delegate(TileLaid l) { return l.Room == room; }) ?? on.P.Laid.Find(delegate(TileLaid l) { return l.Room == room; });
        }
        void TagRooms()
        {
            taught = null; if (Lib == null) return; taught = new TileTaught { Mission = TagMission, Moves = Lib.Moves }; if (TagMission == "") return; foreach (string r in Refs) taught.Seen.Add(r);
            foreach (var e in TagEvents)
            {
                TileLaid lies = null; TileSpot spot; string tile;
                if (e.Has && logFit != null && LogOn >= 0)
                {
                    var w = OnFit(logFit, e.X, -e.Z); lies = Under(panels[LogOn], w[0], w[1]); if (lies != null) { spot = lies.Mark(w[0], w[1], true, Lib.Moves, out tile); taught.Add(tile, e.Kind, spot); continue; }
                }
                if (e.Far) continue; long when = e.At + Clock; Panel on = null; Spot at = null; long least = e.Within + 1;
                foreach (var p in panels) foreach (var run in p.Path) foreach (var q in run) { long gap = when < q.At ? q.At - when : when > q.To ? when - q.To : 0; if (gap < least) { least = gap; at = q; on = p; } }
                if (at == null) continue; at = PlaceAt(on.Path, when) ?? at; lies = Under(on, at.X, at.Y); if (lies == null) continue;
                // (a thing with a place of its own that could not be laid on this map marks the tile alone)
                spot = lies.Mark(at.X, at.Y, false, Lib.Moves, out tile); taught.Add(tile, e.Kind, e.Has || e.Area || least > SpotMs ? null : spot);
            }
        }
        internal const long SpotMs = 1000;   // the path must know where the player was this close to the event for an exact place
        void TeachTags()
        {
            if (TileLib.Teach == null || taught == null || LibError != "" || LibPath == "") return; try { TileLib.Teach(LibPath, taught, taughtWas); taughtWas = taught; if (Lib != null) Lib.WriteReady(ReadyOf(LibPath)); } catch (Exception e) { LibError = e.Message; }
        }
        // The rooms the log named when the player left the level (some seconds after the mission, so not with Finish): they go
        // into the library beside the tiles this mission showed, once its map is made.
        List<string> Refs = new List<string>(); string[] names;
        public void NameTiles(string[] named)
        {
            lock (Gate) { names = named; if (worker != null) return; worker = new System.Threading.Thread(Work) { IsBackground = true, Priority = System.Threading.ThreadPriority.Lowest, Name = "Pantheon map" }; worker.Start(); }
        }
        void AddNames(string[] named)
        {
            if (Refs.Count == 0) return; lock (LibGate) { libWas = null; LibRead(); if (Lib != null) { Lib.AddList(Set, named, Refs); Lib.Known++; LibWrite(); if (TileLib.Teach != null && Lib.Moves.Count > 0 && LibError == "") TileLib.Teach(LibPath, new TileTaught { Moves = Lib.Moves }, null); } libWas = null; Lib = null; }
        }
        // The level maps Pantheon kept before it had the library (tiles\maps), read into it once and never changed. pngs: grey
        // pictures, a cell to a map pixel, 0 unknown, else line strength + 1; sets: each one's tileset;
        // places: its place, "" when not known. again: they were read before, and only the places of their tiles are taken.
        // They were drawn from more looks but coarser than the library's samples, so they count as few: a later mission's
        // drawing takes their place. Returns the tiles then in the library, -1 when stopped (nothing is written). unit: map px
        // here for one of theirs (see Unit).
        const int MapLooks = 3, MapFloor = 40;
        public static int Feed(string lib, string[] pngs, string[] sets, string[] places, double unit, bool again, Func<bool> stop)
        {
            lock (LibGate)
            {
                var o = new TrailWide { LibPath = lib }; o.LibLoad();
                for (int i = 0; i < pngs.Length; i++)
                {
                    if (stop != null && stop()) return -1; int w, h; var m = GreyOf(pngs[i], out w, out h); double sure; var p = Cut(SharpOf(m, w, h, unit, 0)); if (p == null || p.Rooms == 0) continue;
                    double off = Off(Square(p, out sure), 0); if (sure >= SquareMin && Math.Abs(off) > 0.4) { p = Cut(SharpOf(m, w, h, unit, -off)); if (p == null || p.Rooms == 0) continue; Square(p, out sure); }
                    if (sure >= SquareMin) foreach (var l in new[] { p.Doors, p.Maybe }) foreach (var d in l) { double t = Off(d.Turn, 0); if (Math.Abs(t) < 12) d.Turn -= t; }
                    o.Lib.Place = places[i]; if (again) o.Lib.LearnPlaces(p, sets[i]); else o.Lib.Learn(p, sets[i], new HashSet<TileSheet>(), true); p = null; Clean();
                }
                if (stop != null && stop()) return -1; o.LibSave(); return o.Lib.Tiles.Count;
            }
        }
        // The library as it is, its Icebind tiles put where they belong (TileLib.Repair): done at once, not at the next mission.
        // Returns how many were moved; the file is written only then.
        public static int RepairLib(string lib)
        {
            lock (LibGate) { if (!File.Exists(lib)) return 0; var l = TileLib.From(File.ReadAllBytes(lib)); if (l != null) l.Fixes = FixesFor(lib); int n = l == null ? 0 : l.Repair(); if (n == 0) return 0; var o = new TrailWide { LibPath = lib, Lib = l }; l.Known++; o.LibSave(); return n; }
        }
        static byte[] GreyOf(string png, out int w, out int h)
        {
            using (var b = new Bitmap(png))
            {
                w = b.Width; h = b.Height; var o = new byte[w * h]; var row = new int[w]; var d = b.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
                try { for (int y = 0; y < h; y++) { System.Runtime.InteropServices.Marshal.Copy(new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), row, 0, w); for (int x = 0; x < w; x++) o[y * w + x] = (byte)row[x]; } } finally { b.UnlockBits(d); }
                return o;
            }
        }
        // A kept map at the library's size (two cells to a map pixel), turned by turn degrees about its middle.
        static Sharp SharpOf(byte[] m, int w, int h, double unit, double turn)
        {
            double a = turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); int hw = (int)Math.Ceiling((Math.Abs(c) * w + Math.Abs(s) * h) * unit / 2) + 4, hh = (int)Math.Ceiling((Math.Abs(s) * w + Math.Abs(c) * h) * unit / 2) + 4;
            var o = new Sharp { W = 4 * hw, H = 4 * hh, X0 = -hw, Y0 = -hh, Looks = MapLooks }; o.V = new byte[o.W * o.H]; o.Seen = new byte[o.W * o.H];
            for (int y = 0; y < o.H; y++) for (int x = 0; x < o.W; x++)
            {
                double dx = (x + 0.5) / 2 - hw, dy = (y + 0.5) / 2 - hh, fx = (c * dx + s * dy) / unit + w / 2.0 - 0.5, fy = (-s * dx + c * dy) / unit + h / 2.0 - 0.5; int ix = (int)Math.Floor(fx), iy = (int)Math.Floor(fy); if (ix < 0 || iy < 0 || ix + 1 >= w || iy + 1 >= h) continue;
                int j = iy * w + ix; if (m[j] == 0 || m[j + 1] == 0 || m[j + w] == 0 || m[j + w + 1] == 0) continue; double tx = fx - ix, ty = fy - iy, v = (m[j] * (1 - tx) + m[j + 1] * tx) * (1 - ty) + (m[j + w] * (1 - tx) + m[j + w + 1] * tx) * ty;
                o.Seen[y * o.W + x] = MapLooks; o.V[y * o.W + x] = (byte)Math.Max(0, Math.Round(v - 1 - MapFloor));
            }
            return o;
        }
        class Job { public string Map, Path, Small; public int Side, SmallSide; }
        Job next; System.Threading.Thread worker;
        public void Finish(string map, string path, string small, int side, int smallSide)
        {
            lock (Gate)
            {
                next = new Job { Map = map, Path = path, Small = small, Side = side, SmallSide = smallSide }; if (worker != null) return;
                // Below normal, not lowest: beside the game a lowest thread hardly runs, and the player waits for the tiles.
                worker = new System.Threading.Thread(Work) { IsBackground = true, Priority = System.Threading.ThreadPriority.BelowNormal, Name = "Pantheon map" }; worker.Start();
            }
        }
        // (2026-12-25, a mission whose tiles came 14 minutes late left nothing to tell why) How the last map went, for finding faults: numbers
        // and a state, one small file beside the library, written over by the next. No mission, no place, no path.
        int samples;   // the looks there were when the map was begun (they are let go afterwards)
        public void Note(string state)
        {
            if (LibPath == "") return;
            try
            {
                int placed = 0; lock (Gate) { if (Looks.Count > 0) samples = Looks.Count; foreach (var k in Looks) if (k.Map >= 0) placed++; }
                var iv = System.Globalization.CultureInfo.InvariantCulture; var lib = Lib; Func<string, string> text = delegate(string t) { return "\"" + (t ?? "").Replace("\\", "/").Replace("\"", "'").Replace("\r", " ").Replace("\n", " ") + "\""; };
                string js = "{\"at\":" + (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds + ",\"state\":" + text(state) + ",\"seconds\":" + (BuildMs / 1000.0).ToString("0.#", iv)
                    + ",\"taken\":" + Taken + ",\"tooLittle\":" + TooLittle + ",\"samples\":" + samples + ",\"placed\":" + placed + ",\"searches\":" + Searched + ",\"levels\":" + panels.Count + ",\"covered\":" + Covered.ToString("0.##", iv)
                    + ",\"tilesNew\":" + (lib == null ? 0 : lib.New) + ",\"tilesAgain\":" + (lib == null ? 0 : lib.Known) + ",\"error\":" + text(Error) + ",\"libraryError\":" + text(LibError) + "}";
                string to = Path.Combine(Path.GetDirectoryName(Path.GetDirectoryName(LibPath)), "last-map.json"); Directory.CreateDirectory(Path.GetDirectoryName(to)); File.WriteAllText(to, js, new System.Text.UTF8Encoding(false));
            }
            catch (Exception) { }   // (a note only: the map is made without it)
        }
        void Work()
        {
            while (true)
            {
                Job j; string[] named = null; lock (Gate) { j = next; next = null; if (j == null) { named = names; names = null; if (named == null) { worker = null; return; } } }
                if (j == null) { try { AddNames(named); } catch (Exception e) { LibError = e.Message; } continue; }
                try
                {
                    own = true; calm = System.Threading.Thread.CurrentThread.Priority; Threads = Math.Max(1, Math.Min(4, Environment.ProcessorCount / 4)); State = "building"; BuildMs = 0; Note(State); Keep(); var t = System.Diagnostics.Stopwatch.StartNew(); bool ok; lock (LibGate) { LibRead(); ok = Build(delegate { return next != null; }); if (ok && next == null) { LibWrite(); TeachTags(); } } BuildMs = (int)t.ElapsedMilliseconds;
                    if (!ok || Covered < CoverMin) { State = ok ? "too little of the path came onto it" : "nothing joined"; continue; }
                    string js, none; var big = Picture(j.Side, false, out js); var little = Picture(j.SmallSide, true, out none);
                    try
                    {
                        // (gone meanwhile: the mission is no longer among those that keep their pictures)
                        if (big != null && File.Exists(j.Map) && File.Exists(j.Path))
                        {
                            big.Save(j.Map + ".new", ImageFormat.Png); File.WriteAllText(j.Path + ".new", js, new System.Text.UTF8Encoding(false));
                            File.Replace(j.Map + ".new", j.Map, null); File.Replace(j.Path + ".new", j.Path, null);
                            if (little != null && !string.IsNullOrEmpty(j.Small) && File.Exists(j.Small)) { little.Save(j.Small + ".new", ImageFormat.Png); File.Replace(j.Small + ".new", j.Small, null); }
                            State = "saved";
                        }
                        else State = "no longer kept";
                    }
                    finally { if (big != null) big.Dispose(); if (little != null) little.Dispose(); }
                }
                catch (Exception e) { State = "failed"; Error = e.Message; }
                finally { if (next == null) Note(State); }
            }
        }
        // Development builds: what the map is made of, kept as it was taken (KeepTo; "" keeps nothing), so that a map that came out
        // badly can be made again and looked into without the mission being played again. Lines and places only, no picture.
        public string KeepTo = "";
        public void Keep()
        {
            if (string.IsNullOrEmpty(KeepTo)) return;
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(KeepTo));
                using (var w = new BinaryWriter(File.Create(KeepTo + ".new"))) lock (Gate)
                {
                    w.Write(1); w.Write(Set ?? ""); w.Write(Place ?? ""); w.Write(Unit); w.Write(Taken); w.Write(TooLittle);
                    w.Write(Looks.Count); foreach (var k in Looks) { w.Write(k.At); w.Write(k.Page); w.Write(k.Posed); w.Write(k.Nx); w.Write(k.Ny); w.Write(k.Nyaw); w.Write(k.Level); w.Write(k.Seen); int g = k.Green == null ? 0 : k.Green.Length; w.Write(g); for (int i = 0; i < g; i++) w.Write(k.Green[i]); w.Write(k.Zip.Length); w.Write(k.Zip); }
                    w.Write(given.Count); foreach (var b in given) { w.Write(b.Page); w.Write(b.Level); w.Write(b.P.Length); foreach (var v in b.P) w.Write(v); w.Write(b.At.Length); foreach (var v in b.At) w.Write(v); foreach (var v in b.To) w.Write(v); }
                    w.Write(told.Count); foreach (var t in told) { w.Write(t.At); w.Write(t.X); w.Write(-t.Z); }
                    foreach (var l in new[] { LogJumps, Blinks }) { w.Write(l.Count); foreach (var v in l) w.Write(v); }
                }
                if (File.Exists(KeepTo)) File.Replace(KeepTo + ".new", KeepTo, null); else File.Move(KeepTo + ".new", KeepTo);
            }
            catch (Exception e) { Error = e.Message; }   // (the map is made without it)
        }
        // A kept one again, as it was before its map was made; null when the file is of another version.
        public static TrailWide FromKept(string path)
        {
            using (var r = new BinaryReader(File.OpenRead(path)))
            {
                if (r.ReadInt32() != 1) return null; var o = new TrailWide { Set = r.ReadString(), Place = r.ReadString(), Unit = r.ReadDouble(), Taken = r.ReadInt32(), TooLittle = r.ReadInt32() };
                for (int n = r.ReadInt32(); n > 0; n--) { var k = new WideLook { At = r.ReadInt64(), Page = r.ReadInt64(), Posed = r.ReadBoolean(), Nx = r.ReadDouble(), Ny = r.ReadDouble(), Nyaw = r.ReadDouble(), Level = r.ReadInt32(), Seen = r.ReadInt32() }; k.Green = new float[r.ReadInt32()]; for (int i = 0; i < k.Green.Length; i++) k.Green[i] = r.ReadSingle(); k.Zip = r.ReadBytes(r.ReadInt32()); o.Looks.Add(k); }
                for (int n = r.ReadInt32(); n > 0; n--) { long page = r.ReadInt64(); int level = r.ReadInt32(); var p = new float[r.ReadInt32()]; for (int i = 0; i < p.Length; i++) p[i] = r.ReadSingle(); var at = new long[r.ReadInt32()]; for (int i = 0; i < at.Length; i++) at[i] = r.ReadInt64(); var to = new long[at.Length]; for (int i = 0; i < to.Length; i++) to[i] = r.ReadInt64(); o.AddPath(page, level, p, at, to); }
                for (int n = r.ReadInt32(); n > 0; n--) { long at = r.ReadInt64(); double x = r.ReadDouble(), z = r.ReadDouble(); o.AddLog(at, x, z); }
                foreach (var l in new[] { o.LogJumps, o.Blinks }) for (int n = r.ReadInt32(); n > 0; n--) l.Add(r.ReadInt64());
                return o;
            }
        }
        // For measuring only (tools\Measure-PantheonMap.ps1): is each look's place on the finished map right? The map is made again
        // from the looks of other times alone (Apart ms away or more), ten parts of the mission in turn, and the look searched
        // for on it anew, everywhere. Right: its lines fit there where it was shown, by a bar chance doesn't reach. Wrong: they fit clearly
        // better somewhere else. Open: neither, mostly rooms seen once, so nothing else can speak for them. Returns { right, wrong, open }
        // and the times of the wrong ones. A room that is there twice can look wrong and be right: look at those before believing it.
        public int[] Prove(long apart, List<long> wrongAt)
        {
            int right = 0, wrong = 0, open = 0; var by = new Dictionary<int, List<WideLook>>(); foreach (var k in Looks) { if (k.Map < 0) continue; if (!by.ContainsKey(k.Map)) by[k.Map] = new List<WideLook>(); by[k.Map].Add(k); }
            foreach (var all in by.Values)
            {
                all.Sort(delegate(WideLook x, WideLook y) { return x.At.CompareTo(y.At); }); int per = (all.Count + 9) / 10;
                for (int f = 0; f < all.Count; f += per)
                {
                    int e = Math.Min(all.Count, f + per) - 1, n = 0; var t = new Sheet(H + 160, -H / 2 - 80, -H / 2 - 80); foreach (var k in all) if (k.At < all[f].At - apart || k.At > all[e].At + apart) { Lay(t, HalfOf(k), k.X, k.Y, k.Yaw); n++; }
                    for (int i = f; i <= e; i++)
                    {
                        if (n < 8) { open++; continue; } var k = all[i]; var h = HalfOf(k); left = Searches; var r = Find(t, h, null); var s = Settle(t, h, k.X, k.Y, k.Yaw, 4, 8); bool near = Math.Abs(r[1] - k.X) + Math.Abs(r[2] - k.Y) < 12;
                        if (s[0] >= MinGuess && (near || r[0] < s[0])) right++; else if (!near && Fits(r)) { wrong++; if (wrongAt != null) wrongAt.Add(k.At); } else open++;
                    }
                }
            }
            return new[] { right, wrong, open };
        }
        // The mission is over and its map is made: the looks and the maps go, the numbers stay. No look is taken after that.
        public bool Gone;
        public bool LetGo()
        {
            lock (Gate) { if (Gone || worker != null) return false; Gone = true; Looks.Clear(); told.Clear(); things.Clear(); maps.Clear(); foreach (var p in panels) { p.P.S = null; p.P.Wall = null; p.P.Room = null; p.Path = null; } libWas = null; Lib = null; return true; }
        }
        public int Doors(int state) { int n = 0; foreach (var p in panels) foreach (var d in p.P.Doors) if (d.State == state) n++; return n; }
        // The rooms drawn with a finished tile of the library; part: those among them that the mission showed only in part.
        public int Finished(bool part) { int n = 0; foreach (var p in panels) foreach (var q in p.P.Laid) if (!part || q.Part) n++; return n; }
        public int Jumps { get { int n = 0; foreach (var p in panels) n += p.Jumps.Count; return n; } }
        public int Rooms { get { int n = 0; foreach (var p in panels) n += p.P.Rooms; return n; } }

        static string Num(double v) { return Math.Round(v, 1).ToString(System.Globalization.CultureInfo.InvariantCulture); }
        static string List(List<double> v) { var s = new System.Text.StringBuilder("["); for (int i = 0; i < v.Count; i++) s.Append(i == 0 ? "" : ",").Append(double.IsNaN(v[i]) ? "null" : Num(v[i])); return s.Append(']').ToString(); }
        static string Lists(List<string> v) { return "[" + string.Join(",", v.ToArray()) + "]"; }
        public static double GapMost = 150;   // map px: ends further apart than this are not joined

        // As TrailSheet.MapLayer: the map alone, and the path (and the doors) as points in its pixels. withPath: drawn in.
        // The part of the map px one panel's picture shows: the drawn map and, where the path or a doorway lies beside it, that
        // too (2026-12-26: in 7 of 11 missions the path ran out of the picture on the way to extraction, through a last
        // corridor the game had shown too briefly to draw). At most Beyond px past the map, so one wrong place can't shrink it all.
        class View { public double X0, Y0, W, H; }
        const double Beyond = 300, Edge = 8;
        static View ViewOf(Panel q)
        {
            var p = q.P; double w = p.W / 2.0, h = p.H / 2.0, l = 0, t = 0, r = w, b = h;
            Action<double, double> take = delegate(double x, double y) { x -= p.X0; y -= p.Y0; if (x < 0) l = Math.Min(l, x - Edge); if (y < 0) t = Math.Min(t, y - Edge); if (x > w) r = Math.Max(r, x + Edge); if (y > h) b = Math.Max(b, y + Edge); };
            foreach (var s in q.Path) foreach (var e in s) take(e.X, e.Y);
            foreach (var u in q.Jumps) { take(u.X0, u.Y0); take(u.X1, u.Y1); }
            foreach (var o in p.Doors) take(o.X, o.Y);
            l = Math.Floor(Math.Max(l, -Beyond)); t = Math.Floor(Math.Max(t, -Beyond)); r = Math.Min(r, w + Beyond); b = Math.Min(b, h + Beyond);
            return new View { X0 = p.X0 + l, Y0 = p.Y0 + t, W = r - l, H = b - t };
        }
        public Bitmap Picture(int maxSide, bool withPath, out string json)
        {
            json = null; if (panels.Count == 0) return null; const double Gap = 12; double tw = -Gap, th = 0; var views = new List<View>(); foreach (var p in panels) { var v = ViewOf(p); views.Add(v); tw += v.W + Gap; th = Math.Max(th, v.H); }
            double k = Math.Min(2, maxSide / Math.Max(tw, th)); int w = Math.Max(1, (int)(tw * k)), h = Math.Max(1, (int)(th * k)); var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb);
            var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb); var px = new byte[d.Stride * h];
            for (int y = 0; y < h; y++) for (int x = 0, i = y * d.Stride; x < w; x++, i += 3) { px[i] = Ground.B; px[i + 1] = Ground.G; px[i + 2] = Ground.R; }
            double left = 0; double c = 2 / k;   // fine cells a picture pixel
            for (int pn = 0; pn < panels.Count; pn++)
            {
                var p = panels[pn].P; var v = views[pn]; int ox = (int)(left * k), cx = (int)Math.Round((p.X0 - v.X0) * 2), cy = (int)Math.Round((p.Y0 - v.Y0) * 2); left += v.W + Gap;   // cx, cy: where the map begins in the view (fine cells)
                for (int y = 0; y < h; y++) for (int x = 0; ox + x < w; x++)
                {
                    int xa = (int)(x * c) - cx, ya = (int)(y * c) - cy; if (xa >= p.W || ya >= p.H || ya < 0) break; if (xa < 0) continue; int xb = Math.Min(p.W, Math.Max(xa + 1, (int)((x + 1) * c) - cx)), yb = Math.Min(p.H, Math.Max(ya + 1, (int)((y + 1) * c) - cy)), n = 0, wl = 0, fl = 0;
                    for (int yy = ya; yy < yb; yy++) for (int xx = xa; xx < xb; xx++) { n++; int e = yy * p.W + xx; if (p.Wall[e] != 0) wl++; else if (p.Room[e] != 0) fl++; }
                    if (wl + fl == 0) continue; double a = wl == 0 ? 0 : Math.Min(1, 0.55 + 0.45 * wl * 1.6 / n), f = fl + wl > 0 ? Math.Min(1.0, (fl + wl) / (double)n) : 0; int i = y * d.Stride + (ox + x) * 3;
                    px[i] = Mix(Ground.B, Floor.B, Wall.B, f, a); px[i + 1] = Mix(Ground.G, Floor.G, Wall.G, f, a); px[i + 2] = Mix(Ground.R, Floor.R, Wall.R, f, a);
                }
            }
            Marshal.Copy(px, 0, d.Scan0, px.Length); bmp.UnlockBits(d);
            float line = (float)Math.Max(1.5, 1.5 * k), dot = (float)Math.Max(3, 3 * k); var outs = new List<string>(); left = 0;
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
                for (int pn = 0; pn < panels.Count; pn++)
                {
                    var q = panels[pn]; var p = q.P; var v = views[pn]; double l0 = (int)(left * k); left += v.W + Gap; Func<double, double, PointF> at = delegate(double x, double y) { return new PointF((float)(l0 + (x - v.X0) * k), (float)((y - v.Y0) * k)); };
                    var pieces = new List<string>(); var joins = new List<string>(); var times = new List<string>(); var lefts = new List<string>(); var sures = new List<string>(); var jumps = new List<string>(); var doors = new List<string>(); Spot last = null, first = null;
                    long ms = q.From; foreach (var r in q.Path) ms = Math.Min(ms, r[0].At);
                    foreach (var raw in q.Path)
                    {
                        var r = Smooth(raw); var pt = new PointF[r.Count]; for (int i = 0; i < pt.Length; i++) pt[i] = at(r[i].X, r[i].Y); if (first == null) first = r[0];
                        Jump leap = null; foreach (var u in q.Jumps) if (last != null && u.To == raw[0].At && u.At == Math.Max(last.At, last.To)) leap = u;
                        if (leap != null) { var a = at(leap.X0, leap.Y0); var z = at(leap.X1, leap.Y1); jumps.Add(List(new List<double> { a.X, a.Y, z.X, z.Y, leap.Beacon ? 1 : leap.Blink ? 2 : 0, (leap.At - ms) / 1000.0, (leap.To - ms) / 1000.0 })); }
                        else if (last != null) { double dx = r[0].X - last.X, dy = r[0].Y - last.Y, e = Math.Sqrt(dx * dx + dy * dy); if (e > 0.5 && e <= GapMost) { var a = at(last.X, last.Y); joins.Add(List(new List<double> { a.X, a.Y, pt[0].X, pt[0].Y })); if (withPath) using (var dash = new Pen(PathLine, Math.Max(1, line * 0.6f)) { DashPattern = new[] { 3f, 3f } }) g.DrawLine(dash, a, pt[0]); } }
                        last = r[r.Count - 1]; if (r.Count < 2) continue; var xy = new List<double>(); var t1 = new List<double>(); var t2 = new List<double>(); for (int i = 0; i < pt.Length; i++) { xy.Add(pt[i].X); xy.Add(pt[i].Y); t1.Add((r[i].At - ms) / 1000.0); t2.Add((r[i].To - ms) / 1000.0); }
                        pieces.Add(List(xy)); times.Add(List(t1)); lefts.Add(List(t2)); var su = new List<double>(); foreach (var e in r) su.Add(e.Sure ? 1 : 0); sures.Add(List(su)); if (withPath) using (var pen = new Pen(PathLine, line)) g.DrawLines(pen, pt);
                    }
                    foreach (var o in p.Doors)
                    {
                        var a = at(o.X, o.Y); doors.Add(List(new List<double> { a.X, a.Y, o.Turn, Math.Max(o.Long, 6) * k, o.State })); if (!withPath) continue;
                        double t = o.Turn * Math.PI / 180; float hl = (float)(Math.Max(o.Long, 6) * k / 2), hx = (float)Math.Cos(t) * hl, hy = (float)Math.Sin(t) * hl; using (var pen = new Pen(DoorColour[o.State], Math.Max(2, line * 1.4f))) g.DrawLine(pen, a.X - hx, a.Y - hy, a.X + hx, a.Y + hy);
                    }
                    PointF s0 = first == null ? new PointF() : at(first.X, first.Y), s1 = last == null ? s0 : at(last.X, last.Y);
                    if (withPath && first != null) { using (var br = new SolidBrush(Color.FromArgb(70, 210, 110))) g.FillEllipse(br, s0.X - dot, s0.Y - dot, 2 * dot, 2 * dot); using (var br = new SolidBrush(Color.FromArgb(235, 70, 70))) g.FillEllipse(br, s1.X - dot, s1.Y - dot, 2 * dot, 2 * dot); }
                    // (2026-12-28) Where a place of the log (x, z in metres) shows in the picture: a x + b z + c, d x + e z + f.
                    string log = ""; if (pn == LogOn && logFit != null) { var o0 = OnFit(logFit, 0, 0); var o1 = OnFit(logFit, 1000, 0); var o2 = OnFit(logFit, 0, -1000); var a0 = at(o0[0], o0[1]); double u = k / 1000; log = ",\"at\":[" + string.Join(",", Array.ConvertAll(new[] { (o1[0] - o0[0]) * u, (o2[0] - o0[0]) * u, a0.X, (o1[1] - o0[1]) * u, (o2[1] - o0[1]) * u, a0.Y }, delegate(double v6) { return Math.Round(v6, 4).ToString(System.Globalization.CultureInfo.InvariantCulture); })) + "]"; }
                    outs.Add("{\"x\":" + Num(l0) + ",\"y\":0,\"w\":" + Math.Min((int)(v.W * k), w - (int)l0) + ",\"h\":" + Math.Min((int)(v.H * k), h) + ",\"pageMs\":" + ms + ",\"fixed\":" + Num(((q.Fixed % 360) + 540) % 360 - 180) + ",\"pieces\":" + Lists(pieces) + ",\"joins\":" + Lists(joins) + ",\"times\":" + Lists(times) + ",\"left\":" + Lists(lefts) + ",\"checked\":" + Lists(sures) + ",\"jumps\":" + Lists(jumps) + ",\"doors\":" + Lists(doors)
                        + (first == null ? "" : ",\"start\":" + List(new List<double> { s0.X, s0.Y }) + ",\"end\":" + List(new List<double> { s1.X, s1.Y })) + log + "}");
                }
            }
            json = "{\"w\":" + w + ",\"h\":" + h + ",\"line\":" + Num(line) + ",\"dot\":" + Num(dot) + ",\"k\":" + Math.Round(k, 6).ToString(System.Globalization.CultureInfo.InvariantCulture) + ",\"whole\":true,\"north\":true,\"clock\":" + Clock + ",\"log\":" + List(new List<double> { LogUsed, LogBad, LogOff }) + ",\"finished\":" + Finished(false) + ",\"parts\":" + Finished(true) + ",\"panels\":" + Lists(outs) + "}";
            return bmp;
        }
        static byte Mix(int g, int f, int w, double floor, double wall) { double v = g + (f - g) * floor; return (byte)(v + (w - v) * wall); }
        static List<Spot> Smooth(List<Spot> r)
        {
            for (int n = 0; n < 2; n++) { var q = new List<Spot>(r); for (int j = 1; j + 1 < r.Count; j++) q[j] = new Spot { X = (r[j - 1].X + 2 * r[j].X + r[j + 1].X) / 4, Y = (r[j - 1].Y + 2 * r[j].Y + r[j + 1].Y) / 4, At = r[j].At, To = r[j].To, Sure = r[j].Sure }; r = q; }
            return r;
        }
    }
}
