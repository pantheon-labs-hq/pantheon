// Pantheon movement trail: the corner minimap, made ready for the map reader (PantheonTrail.cs) and the whole map
// (PantheonTrailWide.cs). Compiled at run time (Add-Type), Windows PowerShell 5.1 (C# 5). It works on pixels it is given and
// never reads or hooks the game, never sends input, never writes files.
//
// (2026-12-25, the owner: "the map reader needs to be able to read the map from the mini map at the top left")
// How the minimap lies, measured on a game picture 1080 pixels high: a darkened box of 241 x 127 pixels with
// the player's white arrow in its middle, 154 from the left and 95.5 from the top. The game draws it on a slightly turned
// plane: its rows fall by 5.5 pixels in 100, its sides stay upright. An older estimate of the arrow's place from another
// picture is both 1.2 times further right and down, which is what the game's own size setting for its display
// does, so the arrow's place also says how large the box is (Find). The map in it is drawn about half as large as the
// see-through map in the middle of the screen, with lines a pixel wide, so it is laid straight at twice its size: then its
// lines are as wide as that map's and the same reader follows them. How many metres a pixel is differs from the big map and
// has not been measured, so the two never share a map.
// (2026-12-27) All that was on a 21:9 picture. On a narrower one the game draws its display nearer to the edge and closer together
// (HudPlace in PantheonVision.cs): wide and shift say how, a place x then being x * wide + shift.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Pantheon
{
    // Where the minimap's arrow is: screen pixels in the game's picture, K, screen pixels per pixel of the measured box, and Wide, how much narrower than high it is drawn.
    public class MiniSpot
    {
        public double X, Y, K, Wide = 1;
        public Rectangle Box { get { double w = MiniMap.HalfW * K * Wide, h = (MiniMap.HalfH + MiniMap.HalfW * MiniMap.Fall) * K; return Rectangle.FromLTRB((int)(X - w) - 2, (int)(Y - h) - 2, (int)(X + w) + 3, (int)(Y + h) + 3); } }
        // (2026-12-27, the owner: the trail must "never exceed the boundaries of the small map") The box's four corners, as x, y from
        // the arrow's pixel. Not measured from the arrow: the middle of its white swings some 3 pixels round the point it turns
        // on, while the box stays where it is. So from the corner of the picture by the size alone (Left: how far the display is moved
        // at this shape), and that much inside. TrailDraw.Paint cuts off there whatever it draws; Line and Band keep only the middle of a stroke in.
        public double Left;
        public float[] Edge
        {
            get
            {
                var o = new float[8]; double x = Math.Round(X), y = Math.Round(Y), near = 1 + MiniMap.Unsure, far = 1 - MiniMap.Unsure;
                for (int i = 0; i < 4; i++)
                {
                    bool right = i == 1 || i == 2, low = i >= 2;
                    o[2 * i] = (float)(MiniMap.Corners[2 * i] * K * Wide * (right ? far : near) + Left + (right ? -1 : 1) - x);
                    o[2 * i + 1] = (float)(MiniMap.Corners[2 * i + 1] * K * (low ? far : near) + (low ? -1 : 1) - y);
                }
                return o;
            }
        }
    }

    public static class MiniMap
    {
        public const double HalfW = 119, HalfH = 62, Fall = 0.055;            // the box less its edge, from the arrow; the fall of its rows
        // The box's corners at 1080 rows and the measured size, from the picture's: left top, right top, right bottom, left bottom. Of
        // two pictures (21:9 and 16:9) always the one further in; they differ by up to 5. Unsure: how far the size may be off.
        public static readonly double[] Corners = { 33.5, 25.4, 269.7, 40.6, 267.9, 163.4, 33.5, 152.4 };
        public const double Unsure = 0.015;
        public const double ArrowX = 154, ArrowY = 95.5;                      // the arrow at 1080 rows and the measured size
        public const double Smallest = 0.75, Largest = 1.6, OffRay = 0.05;    // sizes looked for; how far the two places' sizes may differ

        // The part of the game's picture to look for the arrow in.
        public static Rectangle SearchArea(int height)
        {
            double s = height / 1080.0; return Rectangle.FromLTRB((int)(ArrowX * Smallest * s) - 16, (int)(ArrowY * Smallest * s) - 16, (int)(ArrowX * Largest * s) + 16, (int)(ArrowY * Largest * s) + 16);
        }

        // The arrow in a part of the game's picture (its left top corner at cropX, cropY there; height: the whole picture's
        // rows), or null. A white shape of the arrow's size that is a triangle: the largest triangle between its corners fills
        // most of its outline (0.66 on the measured one; a square's half, a disc's two fifths; nothing else in 97 real pictures came near). The large map's arrow test
        // (PantheonVision.cs) needs more pixels than the 11 this one is across.
        public static double TriangleMin = 0.58;
        public static MiniSpot Find(Bitmap crop, int cropX, int cropY, int height) { return Find(crop, cropX, cropY, height, 1, 0); }
        public static MiniSpot Find(Bitmap crop, int cropX, int cropY, int height, double wide, double shift)
        {
            int w = crop.Width, h = crop.Height; var d = crop.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb); byte[] px; int st = d.Stride;
            try { px = Room(ref pixels, st * h); Marshal.Copy(d.Scan0, px, 0, st * h); } finally { crop.UnlockBits(d); }
            int cells = w * h; var on = Room(ref onKept, cells); var core = Room(ref coreKept, cells); var thick = Room(ref thickKept, cells); Array.Clear(core, 0, cells); Array.Clear(thick, 0, cells);
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int i = y * st + x * 3, mn = Math.Min(px[i], Math.Min(px[i + 1], px[i + 2])), mx = Math.Max(px[i], Math.Max(px[i + 1], px[i + 2])); on[y * w + x] = mn > 120 && mx - mn < 60; }
            // The map's lines are a pixel or two wide and often touch the arrow: only what is three wide counts (core), with the
            // white pixels round it.
            for (int y = 1; y + 1 < h; y++) for (int x = 1; x + 1 < w; x++) { bool all3 = true; for (int k = 0; k < 9 && all3; k++) all3 = on[(y + k / 3 - 1) * w + x + k % 3 - 1]; core[y * w + x] = all3; }
            for (int y = 1; y + 1 < h; y++) for (int x = 1; x + 1 < w; x++) if (core[y * w + x]) for (int k = 0; k < 9; k++) thick[(y + k / 3 - 1) * w + x + k % 3 - 1] = true;
            var all = Shapes(on, w, h); var fits = new List<double>(); var spots = new List<MiniSpot>(); var good = new List<int[]>();
            foreach (var q in Shapes(thick, w, h))
            {
                double sx = 0, sy = 0; for (int i = q.From; i < q.From + q.Count; i++) { int c = found[i]; sx += c % w; sy += c / w; }
                var at = At(cropX + sx / q.Count, cropY + sy / q.Count, height, wide, shift); if (at == null) continue;
                int ww = q.B[2] - q.B[0] + 1, hh = q.B[3] - q.B[1] + 1; double big = Math.Max(ww, hh); if (big < 8 * at.K || big > 17 * at.K || Math.Min(ww, hh) < 7 * at.K || q.Count < 30 * at.K * at.K) continue;
                double hull, tri; Triangle(q, w, out hull, out tri); if (hull <= 0 || q.Count < 0.6 * hull) continue;
                good.Add(q.B); fits.Add(tri / hull); spots.Add(at);
            }
            // Not a letter: an A is a triangle too, but another white shape of about its height stands close beside it (the
            // names of the mission's objectives are written where the minimap would be, while the big map is shown). The map's own
            // lines round the arrow are longer than letters.
            MiniSpot best = null; LastFit = 0;
            for (int i = 0; i < good.Count; i++)
            {
                var a = good[i]; int size = a[3] - a[1] + 1; bool word = false;
                foreach (var o in all) { var b = o.B; if ((b[0] <= a[2] && b[2] >= a[0]) || b[3] - b[1] + 1 > 1.7 * size || b[2] - b[0] + 1 > 2 * size) continue; int by = Math.Min(a[3], b[3]) - Math.Max(a[1], b[1]) + 1, gap = Math.Max(b[0] - a[2], a[0] - b[2]); if (by * 10 >= size * 6 && gap <= 1.2 * size) word = true; }
                if (!word && fits[i] > LastFit) { LastFit = fits[i]; best = spots[i]; }
            }
            return LastFit >= TriangleMin ? best : null;
        }
        public static double LastFit;
        // The shapes of touching pixels (also at a corner): their box (left, top, right, bottom) and their pixels, Count of them
        // from From in found, which holds them until this thread asks for the next shapes. on is used up.
        class Shape { public int From, Count; public int[] B; }
        // (2026-12-26, memory) Kept for each thread as pixels is: the marks and a list for every shape came to 200 to 800 KB a look.
        [ThreadStatic] static bool[] onKept, coreKept, thickKept; [ThreadStatic] static int[] found;
        static bool[] Room(ref bool[] kept, int need) { if (kept == null || kept.Length < need) kept = new bool[need]; return kept; }
        static List<Shape> Shapes(bool[] on, int w, int h)
        {
            var o = new List<Shape>(); int size = w * h, end = 0; if (found == null || found.Length < size) found = new int[size]; var p = found;
            for (int s = 0; s < size; s++)
            {
                if (!on[s]) continue; var q = new Shape { From = end, B = new[] { w, h, 0, 0 } }; on[s] = false; p[end++] = s; o.Add(q);
                for (int n = q.From; n < end; n++)
                {
                    int x = p[n] % w, y = p[n] / w; q.B[0] = Math.Min(q.B[0], x); q.B[2] = Math.Max(q.B[2], x); q.B[1] = Math.Min(q.B[1], y); q.B[3] = Math.Max(q.B[3], y);
                    for (int k = 0; k < 9; k++) { int nx = x + k % 3 - 1, ny = y + k / 3 - 1; if (nx >= 0 && ny >= 0 && nx < w && ny < h && on[ny * w + nx]) { on[ny * w + nx] = false; p[end++] = ny * w + nx; } }
                }
                q.Count = end - q.From;
            }
            return o;
        }
        // The area of the outline round these pixels (their middles) and of the largest triangle between its corners.
        static void Triangle(Shape s, int w, out double hull, out double tri)
        {
            var p = new List<int[]>(); for (int i = s.From; i < s.From + s.Count; i++) p.Add(new[] { found[i] % w, found[i] / w }); p.Sort(delegate(int[] a, int[] b) { return a[0] != b[0] ? a[0] - b[0] : a[1] - b[1]; });
            var o = new List<int[]>();
            for (int pass = 0; pass < 2; pass++) { int from = o.Count; foreach (var c in p) { while (o.Count >= from + 2 && Cross(o[o.Count - 2], o[o.Count - 1], c) <= 0) o.RemoveAt(o.Count - 1); o.Add(c); } o.RemoveAt(o.Count - 1); p.Reverse(); }
            hull = tri = 0; for (int i = 1; i + 1 < o.Count; i++) hull += Cross(o[0], o[i], o[i + 1]) / 2.0;
            for (int i = 0; i < o.Count; i++) for (int j = i + 1; j < o.Count; j++) for (int k = j + 1; k < o.Count; k++) tri = Math.Max(tri, Math.Abs(Cross(o[i], o[j], o[k])) / 2.0);
        }
        static int Cross(int[] a, int[] b, int[] c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }

        // An arrow found at x, y of the game's picture (height rows): the spot, or null where the minimap's cannot be.
        public static MiniSpot At(double x, double y, int height) { return At(x, y, height, 1, 0); }
        public static MiniSpot At(double x, double y, int height, double wide, double shift)
        {
            double s = height / 1080.0, kx = (x / s - shift) / wide / ArrowX, ky = y / (ArrowY * s), k = (kx + ky) / 2;
            if (k < Smallest || k > Largest || Math.Abs(kx - ky) > OffRay * k) return null;
            return new MiniSpot { X = x, Y = y, K = k * s, Wide = wide, Left = shift * s };
        }

        // (2026-12-25, memory) The arrays a look is worked out in, one set for each thread, used again at the next look: the
        // two came to some 0.7 MB for every look at the corner. They can be longer than asked for and hold the last look's.
        [ThreadStatic] static byte[] pixels, straight;
        static byte[] Room(ref byte[] kept, int need) { if (kept == null || kept.Length < need) kept = new byte[need]; return kept; }

        // The box laid straight, twice its measured size, in the middle of a size x size picture (24 bits, blue green red); all
        // round it magenta, which the readers leave out as they do icons. crop: a part of the game's picture whose left top
        // corner is at cropX, cropY there. The answer is good until this thread asks for the next.
        public static byte[] Straight(Bitmap crop, int cropX, int cropY, MiniSpot at, int size, out int stride)
        {
            int w = crop.Width, h = crop.Height; var d = crop.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb); byte[] px; int st = d.Stride;
            try { px = Room(ref pixels, st * h); Marshal.Copy(d.Scan0, px, 0, st * h); } finally { crop.UnlockBits(d); }
            stride = (size * 3 + 3) / 4 * 4; var o = Room(ref straight, stride * size);
            for (int j = 0; j < size; j++)
            {
                double v = (j - size / 2) / 2.0;
                for (int i = 0; i < size; i++)
                {
                    int q = j * stride + i * 3; double u = (i - size / 2) / 2.0; o[q] = 255; o[q + 1] = 0; o[q + 2] = 255;
                    if (Math.Abs(u) > HalfW || Math.Abs(v) > HalfH) continue;
                    double x = at.X + at.K * at.Wide * u - cropX, y = at.Y + at.K * (v + Fall * u) - cropY; int x0 = (int)Math.Floor(x), y0 = (int)Math.Floor(y);
                    if (x0 < 0 || y0 < 0 || x0 + 1 >= w || y0 + 1 >= h) continue;
                    double fx = x - x0, fy = y - y0; int a = y0 * st + x0 * 3, b = a + st;
                    for (int c = 0; c < 3; c++) o[q + c] = (byte)((px[a + c] * (1 - fx) + px[a + 3 + c] * fx) * (1 - fy) + (px[b + c] * (1 - fx) + px[b + 3 + c] * fx) * fy + 0.5);
                }
            }
            return o;
        }
        public static Bitmap StraightPicture(Bitmap crop, int cropX, int cropY, MiniSpot at, int size)
        {
            int st; var o = Straight(crop, cropX, cropY, at, size, out st); var b = new Bitmap(size, size, PixelFormat.Format24bppRgb);
            var d = b.LockBits(new Rectangle(0, 0, size, size), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
            try { for (int y = 0; y < size; y++) Marshal.Copy(o, y * st, new IntPtr(d.Scan0.ToInt64() + (long)y * d.Stride), size * 3); } finally { b.UnlockBits(d); }
            return b;
        }

        static bool ToScreen(double x, double y, MiniSpot at, out double sx, out double sy)
        {
            double u = x / 2, v = y / 2; sx = at.K * at.Wide * u; sy = at.K * (v + Fall * u); return Math.Abs(u) <= HalfW && Math.Abs(v) <= HalfH;
        }
        // The line as the reader gives it (offsets from the arrow in the straight picture and ages, oldest first), as offsets on
        // the screen: only its newest part, from where it last came into the box.
        public static List<double[]> Line(IList<double[]> points, MiniSpot at)
        {
            var o = new List<double[]>();
            for (int i = points.Count - 1; i >= 0; i--) { double x, y; if (!ToScreen(points[i][0], points[i][1], at, out x, out y)) break; o.Insert(0, new[] { x, y, points[i][2] }); }
            return o;
        }
        // The same for the mission's band (x, y pairs, NaN pairs where it breaks); it breaks where it leaves the box.
        public static float[] Band(float[] band, MiniSpot at)
        {
            if (band == null) return null; var o = new List<float>();
            for (int i = 0; i + 1 < band.Length; i += 2) { double x = 0, y = 0; bool ok = !float.IsNaN(band[i]) && ToScreen(band[i], band[i + 1], at, out x, out y); if (ok) { o.Add((float)x); o.Add((float)y); } else if (o.Count > 0 && !float.IsNaN(o[o.Count - 1])) { o.Add(float.NaN); o.Add(float.NaN); } }
            return o.ToArray();
        }
    }

    // Which of the game's two maps is on the screen. The big one is asked first; when it is hidden (no arrow in the middle) for
    // two looks, the corner is searched, and the minimap is taken once its arrow stood at one place five times, with few looks between them that did not show it. The
    // other way round it is the same: the minimap hidden for two looks gives the big map its turn again.
    public class MapChoice
    {
        public bool Corner; public MiniSpot Spot; public int Changes;
        public int Wanted = 5; public double Still = 1.6;
        int missed, none; readonly List<MiniSpot> seen = new List<MiniSpot>();
        // After a look at the map now followed: whether it showed (its arrow was there).
        public void Looked(bool shown) { if (shown) missed = 0; else missed++; if (Corner && missed >= 2) { Corner = false; missed = 0; seen.Clear(); Changes++; } }
        public bool SearchCorner { get { return !Corner && missed >= 2; } }
        public bool Close { get { return seen.Count > 0; } }          // an arrow was just seen there: look again soon
        // An arrow found in the corner (null: none).
        public void Found(MiniSpot s)
        {
            if (s == null) { if (++none > 5) seen.Clear(); return; } none = 0;
            if (seen.Count > 0 && (Math.Abs(s.X - seen[0].X) > Still || Math.Abs(s.Y - seen[0].Y) > Still)) seen.Clear();
            seen.Add(s); if (seen.Count < Wanted) return;
            // The middle one across and down: the scene behind moves an arrow's edge by a pixel now and then.
            var xs = new List<double>(); var ys = new List<double>(); var ks = new List<double>(); foreach (var q in seen) { xs.Add(q.X); ys.Add(q.Y); ks.Add(q.K); } xs.Sort(); ys.Sort(); ks.Sort();
            int m = seen.Count / 2; Spot = new MiniSpot { X = xs[m], Y = ys[m], K = ks[m], Wide = s.Wide, Left = s.Left }; Corner = true; missed = 0; seen.Clear(); Changes++;
        }
    }
}
