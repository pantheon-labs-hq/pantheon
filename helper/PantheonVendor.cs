// The vendor price reader's look at the screen (2026-12-22; design: Control-Center pantheon-notes/design/
// vendor-natahgasa.md, "Build plan"). Pantheon only reads the screen: nothing here clicks, types or touches the game.
// The helper's reader thread (Pantheon.VendorPrices.psm1) asks, a few times a second while the game runs (in front or
// not) and a vendor screen is up, for one small crop of the game window's own picture (PartOf, then Vision.CaptureWindow:
// PrintWindow, never the screen; 2026-12-23) and its brightness signature
// (Signature); PanelWatch says when the crop has changed and then held still, the moment to read it once with OCR.
// The crop lives in memory only and is let go by the caller once read; nothing is ever written to disk here.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public static class VendorScreen
    {
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        static readonly IntPtr PerMonitorAwareV2 = new IntPtr(-4);

        // The largest crop asked for, on its longer side (a panel column at 2160 rows is about 1,300 px; the left panel's area at 2160 rows about 1,750).
        public static int MaxSide = 2000;

        // (2026-12-23) The area of the window's inside at these fractions of its width and height, in the window's own
        // pixels (0,0 its inside's top left; physical: this thread is made DPI aware for the call), for a part of the
        // game window's own picture (Pantheon.Vision.CaptureWindow(window, part), PrintWindow). Empty when it has no inside.
        public static Rectangle PartOf(IntPtr window, double fx0, double fy0, double fx1, double fy1)
        {
            if (window == IntPtr.Zero) return Rectangle.Empty;
            IntPtr was = IntPtr.Zero;
            try { was = SetThreadDpiAwarenessContext(PerMonitorAwareV2); } catch (EntryPointNotFoundException) { }
            try
            {
                RECT r;
                if (!GetClientRect(window, out r) || r.Right <= 0 || r.Bottom <= 0) return Rectangle.Empty;
                return Fraction(new Rectangle(0, 0, r.Right, r.Bottom), fx0, fy0, fx1, fy1);
            }
            finally { if (was != IntPtr.Zero) try { SetThreadDpiAwarenessContext(was); } catch (EntryPointNotFoundException) { } }
        }

        // (2026-12-23) A left-anchored area, as the left panel's (the owner's screenshots, relayed by the lead: it keeps
        // its place and size with the window's height, at any width): x from the left edge and y from the top, BOTH as
        // fractions of the window's height; in the window's own pixels, cut to the window.
        public static Rectangle PartByHeight(IntPtr window, double hx0, double fy0, double hx1, double fy1)
        {
            if (window == IntPtr.Zero) return Rectangle.Empty;
            IntPtr was = IntPtr.Zero;
            try { was = SetThreadDpiAwarenessContext(PerMonitorAwareV2); } catch (EntryPointNotFoundException) { }
            try
            {
                RECT r;
                if (!GetClientRect(window, out r) || r.Right <= 0 || r.Bottom <= 0) return Rectangle.Empty;
                return ByHeight(r.Right, r.Bottom, hx0, fy0, hx1, fy1);
            }
            finally { if (was != IntPtr.Zero) try { SetThreadDpiAwarenessContext(was); } catch (EntryPointNotFoundException) { } }
        }
        public static Rectangle ByHeight(int w, int h, double hx0, double fy0, double hx1, double fy1)
        {
            int x0 = (int)Math.Round(h * Math.Max(0, hx0)), x1 = Math.Min(w, (int)Math.Round(h * hx1));
            int y0 = (int)Math.Round(h * Math.Max(0, fy0)), y1 = Math.Min(h, (int)Math.Round(h * fy1));
            int ww = Math.Min(MaxSide, x1 - x0), hh = Math.Min(MaxSide, y1 - y0);
            return ww < 16 || hh < 16 ? Rectangle.Empty : new Rectangle(x0, y0, ww, hh);
        }

        // A part of a rectangle by fractions (0-1, clamped), no larger than MaxSide on either side; empty when too small.
        public static Rectangle Fraction(Rectangle whole, double fx0, double fy0, double fx1, double fy1)
        {
            Func<double, double> c = v => Math.Max(0, Math.Min(1, v));
            int x0 = whole.X + (int)Math.Round(whole.Width * c(Math.Min(fx0, fx1))), x1 = whole.X + (int)Math.Round(whole.Width * c(Math.Max(fx0, fx1)));
            int y0 = whole.Y + (int)Math.Round(whole.Height * c(Math.Min(fy0, fy1))), y1 = whole.Y + (int)Math.Round(whole.Height * c(Math.Max(fy0, fy1)));
            int w = Math.Min(MaxSide, x1 - x0), h = Math.Min(MaxSide, y1 - y0);
            return w < 16 || h < 16 ? Rectangle.Empty : new Rectangle(x0, y0, w, h);
        }

        // The picture's brightness on an n x n grid (each cell the mean of every second pixel in it, 0-255).
        public static byte[] Signature(Bitmap bmp, int n)
        {
            if (bmp == null || n < 2) return null;
            int w = bmp.Width, h = bmp.Height;
            if (w < n || h < n) return null;
            var sum = new long[n * n]; var cnt = new int[n * n];
            var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                var row = new byte[d.Stride];
                for (int y = 0; y < h; y += 2)
                {
                    Marshal.Copy(d.Scan0 + y * d.Stride, row, 0, d.Stride);
                    int cy = y * n / h;
                    for (int x = 0; x < w; x += 2)
                    {
                        int i = x * 3, cell = cy * n + x * n / w;
                        sum[cell] += (row[i] * 29 + row[i + 1] * 150 + row[i + 2] * 77) >> 8; cnt[cell]++;
                    }
                }
            }
            finally { bmp.UnlockBits(d); }
            var s = new byte[n * n];
            for (int i = 0; i < s.Length; i++) s[i] = cnt[i] > 0 ? (byte)(sum[i] / cnt[i]) : (byte)0;
            return s;
        }

        // (2026-12-22) A part of a picture stretched sideways (sx) on a margin of its own background (the part's top-left
        // pixel), for a second OCR look: Windows' OCR drops a token like "987,654/38,706" whole, and reads it once the
        // glyphs are spread (1.5 on a made-up panel; the helper tries a few). The caller lets the new picture go.
        public static Bitmap StretchPart(Bitmap src, Rectangle part, double sx)
        {
            if (src == null) return null;
            part.Intersect(new Rectangle(0, 0, src.Width, src.Height));
            if (part.Width < 4 || part.Height < 4 || sx <= 0 || sx > 4) return null;
            const int pad = 20;
            int w = (int)Math.Round(part.Width * sx);
            var z = new Bitmap(w + 2 * pad, part.Height + 2 * pad, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(z))
            {
                g.Clear(src.GetPixel(part.X, part.Y));
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                g.DrawImage(src, new Rectangle(pad, pad, w, part.Height), part, GraphicsUnit.Pixel);
            }
            return z;
        }

        // (2026-12-25) A part of a picture at another size (sx, sy), for the second look at a whole panel: the same margin
        // and background as StretchPart. The caller puts the lines back with (x - ScalePad) / sx + part.X.
        public const int ScalePad = 20;
        public static Bitmap ScalePart(Bitmap src, Rectangle part, double sx, double sy)
        {
            if (src == null) return null;
            part.Intersect(new Rectangle(0, 0, src.Width, src.Height));
            if (part.Width < 16 || part.Height < 16 || sx <= 0 || sy <= 0 || sx > 4 || sy > 4) return null;
            int w = (int)Math.Round(part.Width * sx), h = (int)Math.Round(part.Height * sy);
            if (w > 2500 || h > 2500) return null;
            var z = new Bitmap(w + 2 * ScalePad, h + 2 * ScalePad, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(z))
            {
                g.Clear(src.GetPixel(part.X, part.Y));
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.PixelOffsetMode = System.Drawing.Drawing2D.PixelOffsetMode.HighQuality;
                g.DrawImage(src, new Rectangle(ScalePad, ScalePad, w, h), part, GraphicsUnit.Pixel);
            }
            return z;
        }

        // (2026-12-25) The brightness of every pixel in a band of columns (x0 to x1, the whole height), row by row.
        public static byte[] Luma(Bitmap bmp, int x0, int x1)
        {
            if (bmp == null) return null;
            x0 = Math.Max(0, x0); x1 = Math.Min(bmp.Width, x1);
            int w = x1 - x0, h = bmp.Height;
            if (w < 1 || h < 1) return null;
            var all = new byte[w * h];
            var d = bmp.LockBits(new Rectangle(x0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                var row = new byte[w * 3];
                for (int y = 0; y < h; y++)
                {
                    Marshal.Copy(d.Scan0 + y * d.Stride, row, 0, row.Length);
                    for (int x = 0, i = 0; x < w; x++, i += 3) all[y * w + x] = (byte)((row[i] * 29 + row[i + 1] * 150 + row[i + 2] * 77) >> 8);
                }
            }
            finally { bmp.UnlockBits(d); }
            return all;
        }

        // (2026-12-26) The currency's icon before a number on the line "Purchase for <icon> 7,500?", where it is the only sign of the
        // currency. Measured on 14 kept panels; sizes as parts of the way from the P of "Purchase" to the f of "for"
        // (100 pixels there), so they hold at every size of the game's window:
        //   Standing, a white banner 0.12 x 0.26; Credits, blue cards 0.23 x 0.26; Ducats, gold 0.22 x 0.22; Platinum, a grey
        //   ball 0.14 to 0.18 x 0.19 (its shaded side drops out at some sizes).
        // Any other icon has no Kind. Gap: from the icon to the number, where a digit OCR lost would stand; Extra: something
        // as tall as a digit is there.
        public class PriceIcon { public string Kind = ""; public double Gap = -1, W, H; public bool Extra; public int R, G, B; }
        // part: from the end of what stands before the icon to the number's first digit. ux, uy: that way in pixels, across and down.
        public static PriceIcon FindPriceIcon(Bitmap bmp, Rectangle part, double ux, double uy)
        {
            if (bmp == null) return new PriceIcon();
            part.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height));
            if (part.Width < 4 || part.Height < 4) return new PriceIcon();
            return FindPriceIcon(ColoursOf(bmp, part), part.Width, part.Height, ux, uy);
        }
        // The colours of a part that lies in the picture, a row after the other, as 0xRRGGBB.
        static int[] ColoursOf(Bitmap bmp, Rectangle part)
        {
            var rgb = new int[part.Width * part.Height];
            var d = bmp.LockBits(part, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                var row = new byte[part.Width * 3];
                for (int y = 0; y < part.Height; y++)
                {
                    Marshal.Copy(d.Scan0 + y * d.Stride, row, 0, row.Length);
                    for (int x = 0, i = 0; x < part.Width; x++, i += 3) rgb[y * part.Width + x] = row[i + 2] << 16 | row[i + 1] << 8 | row[i];
                }
            }
            finally { bmp.UnlockBits(d); }
            return rgb;
        }

        // (2026-12-26) The quantity "1" under CONFIRM QUANTITY, which Windows' OCR leaves out when it stands alone (five of seven
        // kept panels). Measured there, as parts of the header's width (272 pixels): its left side at 0.92, its top 0.16 under
        // the header's, 0.018 x 0.059; a 2 or a 6 is twice as wide (0.035), an arrow lower (0.033). It is orange, red under the
        // pointer; the pointer itself is grey. Returns its place, or an empty rectangle: also when anything else as tall, or
        // the pointer, stands close beside it, since a second digit could then be there.
        public static Rectangle FindLoneOne(Bitmap bmp, Rectangle header)
        {
            if (bmp == null || header.Width < 80) return Rectangle.Empty;
            double u = header.Width;
            var part = new Rectangle((int)(header.X + 0.7 * u), (int)(header.Y + 0.12 * u), (int)(0.5 * u), (int)(0.125 * u));
            if (!new Rectangle(0, 0, bmp.Width, bmp.Height).Contains(part)) return Rectangle.Empty;
            var r = FindLoneOne(ColoursOf(bmp, part), part.Width, part.Height, u);
            if (!r.IsEmpty) r.Offset(part.X, part.Y);
            return r;
        }
        public static Rectangle FindLoneOne(int[] rgb, int w, int h, double u)
        {
            var seen = new bool[w * h]; var todo = new System.Collections.Generic.Stack<int>(); var one = Rectangle.Empty;
            Func<int, bool> ink = p => (rgb[p] >> 16 & 255) >= 130 && (rgb[p] >> 16 & 255) - (rgb[p] & 255) >= 80;
            for (int s = 0; s < w * h; s++)
            {
                if (seen[s] || !ink(s)) continue;
                int x0 = w, x1 = 0, y0 = h, y1 = 0; seen[s] = true; todo.Push(s);
                while (todo.Count > 0)
                {
                    int p = todo.Pop(), x = p % w, y = p / w;
                    x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); y0 = Math.Min(y0, y); y1 = Math.Max(y1, y);
                    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                        int q = ny * w + nx; if (!seen[q] && ink(q)) { seen[q] = true; todo.Push(q); }
                    }
                }
                double tall = (y1 - y0 + 1) / u, wide = (x1 - x0 + 1) / u;
                if (tall < 0.04) continue;   // sparks, the field's lines
                if (!one.IsEmpty || tall > 0.07 || tall < 0.05 || wide > 0.026 || wide < 0.007 || y0 == 0 || y1 == h - 1) return Rectangle.Empty;
                one = new Rectangle(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
            }
            if (one.IsEmpty) return one;
            // Nothing else bright within three digits to either side.
            int near = (int)(0.11 * u), other = 0;
            for (int y = one.Top; y < one.Bottom; y++) for (int x = Math.Max(0, one.Left - near); x < Math.Min(w, one.Right + near); x++)
            {
                if (x >= one.Left - 1 && x <= one.Right) continue;
                int p = rgb[y * w + x]; if (Math.Max(p >> 16 & 255, Math.Max(p >> 8 & 255, p & 255)) >= 130) other++;
            }
            return other > 4 ? Rectangle.Empty : one;
        }
        public static PriceIcon FindPriceIcon(int[] rgb, int w, int h, double ux, double uy)
        {
            var none = new PriceIcon();
            if (rgb == null || w < 4 || h < 4 || rgb.Length < w * h || ux < 20 || uy < 20) return none;
            var bright = new int[w * h]; var count = new int[256];
            for (int i = 0; i < w * h; i++) { int p = rgb[i]; bright[i] = Math.Max(p >> 16 & 255, Math.Max(p >> 8 & 255, p & 255)); count[bright[i]]++; }
            // The ground is the middle brightness, the icon's light the brightest hundredth.
            int back = 0, top = 255, sum = 0;
            for (int v = 0; v < 256; v++) { sum += count[v]; if (sum * 2 >= w * h) { back = v; break; } }
            sum = 0; for (int v = 255; v >= 0; v--) { sum += count[v]; if (sum * 100 >= w * h) { top = v; break; } }
            if (top - back < 50) return none;
            double least = back + (top - back) * 0.4;
            // Signs, joined at sides and corners: { left, right, top, foot }; specks go (sparks drift over the panel).
            var seen = new bool[w * h]; var todo = new System.Collections.Generic.Stack<int>(); var signs = new System.Collections.Generic.List<int[]>();
            for (int s = 0; s < w * h; s++)
            {
                if (seen[s] || bright[s] < least) continue;
                int x0 = w, x1 = 0, y0 = h, y1 = 0; seen[s] = true; todo.Push(s);
                while (todo.Count > 0)
                {
                    int p = todo.Pop(), x = p % w, y = p / w;
                    x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); y0 = Math.Min(y0, y); y1 = Math.Max(y1, y);
                    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                        int q = ny * w + nx; if (!seen[q] && bright[q] >= least) { seen[q] = true; todo.Push(q); }
                    }
                }
                if (y1 - y0 + 1 >= uy * 0.05) signs.Add(new int[] { x0, x1, y0, y1 });
            }
            signs.Sort((a, b) => a[0].CompareTo(b[0]));
            // The parts of one icon stand over or close beside each other.
            var whole = new System.Collections.Generic.List<int[]>();
            foreach (var g in signs)
            {
                var last = whole.Count > 0 ? whole[whole.Count - 1] : null;
                if (last != null && g[0] - last[1] <= ux * 0.03) { last[1] = Math.Max(last[1], g[1]); last[2] = Math.Min(last[2], g[2]); last[3] = Math.Max(last[3], g[3]); }
                else whole.Add((int[])g.Clone());
            }
            // A plus sign, or what is left of a letter, is lower than any icon.
            whole.RemoveAll(g => (g[3] - g[2] + 1) / uy < 0.14);
            if (whole.Count == 0) return none;
            var icon = whole[0]; long r = 0, gr = 0, b2 = 0; int n = 0;
            for (int y = icon[2]; y <= icon[3]; y++) for (int x = icon[0]; x <= icon[1]; x++)
            {
                int p = rgb[y * w + x]; if (bright[y * w + x] < least) continue;
                r += p >> 16 & 255; gr += p >> 8 & 255; b2 += p & 255; n++;
            }
            var o = new PriceIcon { W = Math.Round((icon[1] - icon[0] + 1) / ux, 3), H = Math.Round((icon[3] - icon[2] + 1) / uy, 3), Gap = Math.Round((w - 1 - icon[1]) / ux, 3), Extra = whole.Count > 1, R = (int)(r / n), G = (int)(gr / n), B = (int)(b2 / n) };
            // Cut off at the part's edge: not seen whole.
            if (icon[0] == 0 || icon[2] == 0 || icon[3] == h - 1) return o;
            double rb = (double)o.R / Math.Max(1, o.B), gRed = (double)o.G / Math.Max(1, o.R);
            if (o.W >= 0.09 && o.W <= 0.155 && o.H >= 0.22 && o.H <= 0.3 && rb > 0.9 && rb < 1.1) o.Kind = "Standing";
            else if (o.W >= 0.13 && o.W <= 0.215 && o.H >= 0.155 && o.H <= 0.215 && rb > 0.86 && rb < 1.03) o.Kind = "Platinum";
            else if (o.W >= 0.195 && o.W <= 0.265 && o.H >= 0.225 && o.H <= 0.3 && rb > 0.5 && rb < 0.78) o.Kind = "Credits";
            else if (o.W >= 0.185 && o.W <= 0.255 && o.H >= 0.19 && o.H <= 0.26 && rb > 1.4 && rb < 2.2 && gRed > 0.78 && gRed < 0.98) o.Kind = "Ducats";
            return o;
        }

        // (2026-12-25, a real visit: "1,234,567/5,000 Chips", in full on the screen, was left out by OCR at every size) Where
        // the cost begins in a cost row: just right of its "/" , so that the cost can be read without the owned count. px:
        // the brightness of a w x h strip that holds the one row. The slash is the one sign that is a single straight
        // stroke leaning right: in each of its rows one short run of ink, whose middle moves left on the way down, evenly, from the
        // sign's right edge to its left. Returns the first column after the slash, or -1 when there is none or more than one.
        // (the picture's own part; the column given is the picture's)
        public static int AfterSlash(Bitmap bmp, Rectangle part)
        {
            if (bmp == null) return -1;
            part.Intersect(new Rectangle(0, 0, bmp.Width, bmp.Height));
            if (part.Width < 8 || part.Height < 8) return -1;
            byte[] all = Luma(bmp, part.X, part.Right); if (all == null) return -1;
            var px = new byte[part.Width * part.Height]; Array.Copy(all, part.Y * part.Width, px, 0, px.Length);
            int x = AfterSlash(px, part.Width, part.Height);
            return x < 0 ? -1 : part.X + x;
        }
        // Signs that touch at a faint edge are parted by asking for stronger ink.
        public static int AfterSlash(byte[] px, int w, int h)
        {
            foreach (double part in new double[] { 0.34, 0.5, 0.66 }) { int x = AfterSlash(px, w, h, part); if (x != -1) return x < 0 ? -1 : x; }
            return -1;
        }
        static int AfterSlash(byte[] px, int w, int h, double part)
        {
            if (px == null || w < 8 || h < 8 || px.Length < w * h) return -1;
            // The background is the commonest brightness; ink differs from it by at least this part of the largest difference.
            var count = new int[256]; for (int i = 0; i < w * h; i++) count[px[i]]++;
            int back = 0; for (int v = 1; v < 256; v++) if (count[v] > count[back]) back = v;
            int most = 0; for (int i = 0; i < w * h; i++) most = Math.Max(most, Math.Abs(px[i] - back));
            if (most < 40) return -1;
            var ink = new bool[w * h]; for (int i = 0; i < w * h; i++) ink[i] = Math.Abs(px[i] - back) >= most * part;
            // Signs: ink joined at its sides or corners (a slash may lean over its neighbour's columns).
            var seen = new bool[w * h]; var todo = new System.Collections.Generic.Stack<int>();
            int found = -1, tallest = 0; var slashes = new System.Collections.Generic.List<int[]>();
            for (int s = 0; s < w * h; s++)
            {
                if (!ink[s] || seen[s]) continue;
                int x0 = w, x1 = 0, y0 = h, y1 = 0; var own = new System.Collections.Generic.List<int>();
                seen[s] = true; todo.Push(s);
                while (todo.Count > 0)
                {
                    int p = todo.Pop(), x = p % w, y = p / w; own.Add(p);
                    x0 = Math.Min(x0, x); x1 = Math.Max(x1, x); y0 = Math.Min(y0, y); y1 = Math.Max(y1, y);
                    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                        int q = ny * w + nx; if (ink[q] && !seen[q]) { seen[q] = true; todo.Push(q); }
                    }
                }
                int hh = y1 - y0 + 1, ww = x1 - x0 + 1; tallest = Math.Max(tallest, hh);
                if (hh < 8 || ww < hh / 5 || ww > hh) continue;
                var left = new int[hh]; var right = new int[hh]; var n = new int[hh];
                for (int y = 0; y < hh; y++) { left[y] = w; right[y] = -1; }
                foreach (int p in own) { int y = p / w - y0, x = p % w; left[y] = Math.Min(left[y], x); right[y] = Math.Max(right[y], x); n[y]++; }
                bool straight = true; int wide = Math.Max(3, (int)Math.Round(ww * 0.62));
                double top = (left[0] + right[0]) / 2.0, foot = (left[hh - 1] + right[hh - 1]) / 2.0;
                if (top - foot < ww * 0.35) continue;
                // A 7 leans too, under a bar: its first rows are wider than the rest.
                var runs = (int[])n.Clone(); Array.Sort(runs); int usual = runs[hh / 2];
                if (Math.Max(n[0], Math.Max(n[1], n[2])) > usual * 1.5 + 1) continue;
                for (int y = 0; y < hh && straight; y++)
                {
                    double mid = (left[y] + right[y]) / 2.0, line = top + (foot - top) * y / (hh - 1);
                    if (n[y] != right[y] - left[y] + 1 || n[y] > wide || Math.Abs(mid - line) > Math.Max(1.3, ww * 0.16)) straight = false;
                }
                if (straight) slashes.Add(new int[] { x1 + 1, hh });
            }
            foreach (var c in slashes) if (c[1] >= tallest * 0.6) { if (found >= 0) return -2; found = c[0]; }
            return found;
        }

        // The largest difference of one cell between two signatures (0-255; 255 when they can't be compared): a new line of
        // text changes a few cells a lot, where the mean hardly moves (two wares' confirm panels differ only in words).
        public static int MaxDiff(byte[] a, byte[] b)
        {
            if (a == null || b == null || a.Length != b.Length || a.Length == 0) return 255;
            int m = 0;
            for (int i = 0; i < a.Length; i++) m = Math.Max(m, Math.Abs(a[i] - b[i]));
            return m;
        }

        // How far apart two signatures are: the mean difference per cell (0-255); 255 when they can't be compared.
        public static double Distance(byte[] a, byte[] b)
        {
            if (a == null || b == null || a.Length != b.Length || a.Length == 0) return 255;
            long t = 0;
            for (int i = 0; i < a.Length; i++) t += Math.Abs(a[i] - b[i]);
            return (double)t / a.Length;
        }
    }

    // When to read the crop. The live game moves somewhere in the crop on every look (the calibration look of
    // 2026-12-22: 298 looks, not one held "no cell more than 6 from the last"), so a look is judged by how many of its
    // cells moved, not by the largest change:
    // - still: at most StillFrac of the cells moved more than CellMove since the look before;
    // - changed since the last read: at least ChangeCells cells differ from it by ChangeMin or more, counting only
    //   cells that were steady (within SteadyMax of the look before) both in this look and in the look that was read:
    //   a cell the scene behind moves through, even a little, says nothing of the panel, while a panel's text holds
    //   exactly still. Size: the signature's side, 96: a mean of brightness hardly tells one ware's name from the next
    //   (the same ink, other letters); at 24 and 48 cells the name changing moved no cell at all, at 96 about five.
    //   [?] A thin margin: the calibration look logs Changed on the game's own panels.
    // The moment to read: changed, and still for HoldLooks looks in a row. One read per new screen: the same panel held
    // open is not read again; a panel that comes back after another screen is, and so is the next ware's.
    // Moved, MaxMove and Changed are this look's numbers (logged by the calibration look).
    // [?] Thresholds set on made-up panels over a moving scene; the calibration look gives the game's own numbers.
    public class PanelWatch
    {
        public const int Size = 96;
        public int CellMove = 12, SteadyMax = 3, ChangeMin = 10, ChangeCells = 3, HoldLooks = 2;
        public double StillFrac = 0.10;
        public int Looks, Reads, Moved, MaxMove, Changed;
        // (2026-12-25) This look broke a screen that had held still: something opened over it, or closed. The pace then
        // looks again at once instead of a whole interval later.
        public bool Broke;
        byte[] prev, lastRead;
        bool[] cellStill, readStill;
        int held;

        // One look's signature; true when this is the moment to read the crop it came from.
        public bool Look(byte[] sig)
        {
            Looks++;
            Moved = 0; MaxMove = 0; Changed = 0; Broke = false;
            if (sig == null) { prev = null; held = 0; return false; }
            int jumped = 0;
            bool comparable = prev != null && prev.Length == sig.Length;
            var nowStill = new bool[sig.Length];
            for (int i = 0; i < sig.Length; i++)
            {
                int d = comparable ? Math.Abs(sig[i] - prev[i]) : 255;
                if (comparable && d > MaxMove) MaxMove = d;
                if (comparable && d > CellMove) Moved++;
                if (comparable && d >= ChangeMin) jumped++;
                nowStill[i] = d <= SteadyMax;
            }
            cellStill = nowStill;
            bool still = comparable && Moved <= StillFrac * sig.Length;
            bool fresh = lastRead == null || lastRead.Length != sig.Length;
            if (!fresh)
                for (int i = 0; i < sig.Length; i++)
                    if (Math.Abs(sig[i] - lastRead[i]) >= ChangeMin && nowStill[i] && (readStill == null || readStill[i])) Changed++;
            prev = sig;
            Broke = held > 0 && jumped >= ChangeCells;
            held = still ? held + 1 : 0;
            bool changed = fresh || Changed >= ChangeCells;
            return changed && held >= HoldLooks - 1 && held > 0;
        }

        // The crop was read (whatever it showed): not read again until the screen changes.
        public void Read(byte[] sig) { lastRead = sig; readStill = cellStill; Reads++; }

        // (2026-12-25) Whether the screen that was read is no longer up: enough of the cells that were steady when it was
        // read differ now (judged at once, without waiting for them to hold still). The scene moving behind says nothing.
        public bool Gone(byte[] sig)
        {
            if (sig == null || lastRead == null || lastRead.Length != sig.Length) return true;
            int n = 0;
            for (int i = 0; i < sig.Length; i++) if ((readStill == null || readStill[i]) && Math.Abs(sig[i] - lastRead[i]) >= ChangeMin) n++;
            return n >= ChangeCells;
        }

        // Away from the vendor (the game not in front, the shop closed): the next screen is read afresh.
        public void Reset() { prev = null; lastRead = null; cellStill = null; readStill = null; held = 0; }

        // The last look held still.
        public bool Still { get { return held > 0; } }

        // The rule before 2026-12-22 (no cell more than 6 from the look before), kept to show it never holds over a
        // moving scene (the tests) and for the calibration look's record.
        public static bool OldStill(byte[] a, byte[] b) { return VendorScreen.MaxDiff(a, b) <= 6; }
    }

    // Where a panel's header ("CONFIRM PURCHASE") was once read, remembered as a few hundred of its points, letter and
    // ground (2026-12-25). With it, the next panel is known from its picture in a millisecond or two: it is read at once,
    // and a changed screen without a header (another ware picked in the list) is not given to OCR each time. Only a help: a
    // screen it does not know is still read, only less often. (2026-12-26) Kept between runs (ToText, Load; the points say
    // nothing of the ware or the price), so the first panel of a visit is known too.
    // The header keeps its place sideways; up and down it moves with the ware's text, so every height is tried.
    public class HeaderMemo
    {
        class Mark { public int X0, W, H, Wrong; public int[] Ink, Ground; public double Contrast; }
        readonly System.Collections.Generic.List<Mark> marks = new System.Collections.Generic.List<Mark>();
        int width, height;
        const int Points = 160, Keep = 6, WrongMost = 3;
        int hit = -1;   // the header Seen found last
        public int Count { get { return marks.Count; } }
        public void Clear() { marks.Clear(); hit = -1; }

        // (2026-12-26) What OCR said of the header Seen found last. One it did not confirm three times in a row is forgotten; the
        // others stay (before, one reading that failed forgot them all). True when one was forgotten.
        public bool Told(bool right)
        {
            if (hit < 0 || hit >= marks.Count) return false;
            if (right) { marks[hit].Wrong = 0; return false; }
            if (++marks[hit].Wrong < WrongMost) return false;
            marks.RemoveAt(hit); hit = -1; return true;
        }

        // The headers as text, for a file, and back: "2 <width> <height>", then a line for each. Text that is not such headers
        // gives none; every point is checked to lie in its header, since the file could hold anything.
        public string ToText()
        {
            var o = new System.Text.StringBuilder("2 " + width + " " + height);
            foreach (var m in marks) o.Append('\n').Append(m.X0).Append(' ').Append(m.W).Append(' ').Append(m.H).Append(' ').Append((int)m.Contrast).Append(' ').Append(string.Join(",", m.Ink)).Append(' ').Append(string.Join(",", m.Ground));
            return o.ToString();
        }
        public bool Load(string text)
        {
            Clear(); if (string.IsNullOrEmpty(text) || text.Length > 100000) return false;
            var lines = text.Split('\n'); var head = lines[0].Trim().Split(' '); int w, h;
            if (head.Length != 3 || head[0] != "2" || !int.TryParse(head[1], out w) || !int.TryParse(head[2], out h) || w < 1 || h < 1 || w > 4000 || h > 4000) return false;
            for (int i = 1; i < lines.Length && marks.Count < Keep; i++)
            {
                var f = lines[i].Trim().Split(' '); int x0, mw, mh, c;
                if (f.Length != 6 || !int.TryParse(f[0], out x0) || !int.TryParse(f[1], out mw) || !int.TryParse(f[2], out mh) || !int.TryParse(f[3], out c)) continue;
                if (x0 < 0 || mw < 40 || mh < 8 || x0 + mw > w || mh > h || c < 60 || c > 255) continue;
                int[] ink = PointsOf(f[4], mw, mh), ground = PointsOf(f[5], mw, mh);
                if (ink != null && ground != null) marks.Add(new Mark { X0 = x0, W = mw, H = mh, Contrast = c, Ink = ink, Ground = ground });
            }
            width = w; height = h; return marks.Count > 0;
        }
        static int[] PointsOf(string text, int w, int h)
        {
            var f = text.Split(','); if (f.Length < 40 || f.Length > Points) return null;
            var o = new int[f.Length];
            for (int i = 0; i < f.Length; i++) if (!int.TryParse(f[i], out o[i]) || o[i] < 0 || (o[i] & 0xffff) >= w || (o[i] >> 16) >= h) return null;
            return o;
        }

        // luma: the brightness of the whole part (w x h); box: the header line's place in it. A header it knows is not kept twice.
        public bool Learn(byte[] luma, int w, int h, Rectangle box)
        {
            if (luma == null || luma.Length != w * h) return false;
            box.Intersect(new Rectangle(0, 0, w, h));
            if (box.Width < 40 || box.Height < 8) return false;
            if (w != width || h != height) { Clear(); width = w; height = h; }
            if (Seen(luma, 0)) return true;
            int lo = 255, hi = 0;
            for (int y = box.Top; y < box.Bottom; y++) for (int x = box.Left; x < box.Right; x++) { int v = luma[y * w + x]; if (v < lo) lo = v; if (v > hi) hi = v; }
            if (hi - lo < 60) return false;   // no clear letters there
            int inkMin = lo + (hi - lo) * 7 / 10, groundMax = lo + (hi - lo) * 3 / 10;
            var ink = new System.Collections.Generic.List<int>(); var ground = new System.Collections.Generic.List<int>();
            for (int y = 0; y < box.Height; y++) for (int x = 0; x < box.Width; x++)
            {
                int v = luma[(box.Top + y) * w + box.Left + x], at = (y << 16) | x;
                if (v >= inkMin) ink.Add(at); else if (v <= groundMax) ground.Add(at);
            }
            if (ink.Count < 40 || ground.Count < 40) return false;
            marks.Add(new Mark { X0 = box.Left, W = box.Width, H = box.Height, Ink = Spread(ink), Ground = Spread(ground), Contrast = hi - lo });
            if (marks.Count > Keep) marks.RemoveAt(0);
            return true;
        }
        // Points spread over the whole word, in an order that gives a wrong place away early (a fixed step, no chance in it).
        static int[] Spread(System.Collections.Generic.List<int> all)
        {
            int n = Math.Min(Points, all.Count); var o = new int[n];
            for (int i = 0; i < n; i++) o[(int)((long)i * 67 % n)] = all[(int)((long)i * all.Count / n)];
            if (n % 67 == 0) for (int i = 0; i < n; i++) o[i] = all[(int)((long)i * all.Count / n)];
            return o;
        }

        // The columns a look needs: from the leftmost header to the end of the widest (x0 to x1).
        public Rectangle Band()
        {
            if (marks.Count == 0) return Rectangle.Empty;
            int a = int.MaxValue, b = 0;
            foreach (var m in marks) { a = Math.Min(a, m.X0 - 2); b = Math.Max(b, m.X0 + m.W + 2); }
            return new Rectangle(Math.Max(0, a), 0, Math.Min(width, b) - Math.Max(0, a), height);
        }

        // Whether a known header stands somewhere in this picture. luma: the brightness of columns bandX.. of it (its
        // width is luma.Length / height).
        public bool Seen(byte[] luma, int bandX)
        {
            if (luma == null || height < 1 || luma.Length % height != 0) return false;
            int bw = luma.Length / height;
            hit = -1;
            for (int k = 0; k < marks.Count; k++)
            {
                var m = marks[k];
                for (int dx = -1; dx <= 1; dx++)
                {
                    int x0 = m.X0 - bandX + dx;
                    if (x0 < 0 || x0 + m.W > bw) continue;
                    for (int y0 = 0; y0 + m.H <= height; y0++) if (Fits(luma, bw, m, x0, y0)) { hit = k; return true; }
                }
            }
            return false;
        }
        static bool Fits(byte[] luma, int bw, Mark m, int x0, int y0)
        {
            int n = Math.Min(m.Ink.Length, m.Ground.Length), right = 0; long inkSum = 0, groundSum = 0;
            for (int i = 0; i < n; i++)
            {
                int a = m.Ink[i], b = m.Ground[i];
                int v = luma[(y0 + (a >> 16)) * bw + x0 + (a & 0xffff)], u = luma[(y0 + (b >> 16)) * bw + x0 + (b & 0xffff)];
                inkSum += v; groundSum += u;
                if (v - u > m.Contrast * 0.35) right++;
                if (i == 11 && right < 9) return false;
                if (i == 39 && right < 32) return false;
            }
            return right >= n * 0.85 && (inkSum - groundSum) >= n * m.Contrast * 0.5;
        }
    }

    // How often to look (the lead, 2026-12-22: arm by place, not by the log's shop line, which comes up to 4 s late).
    // Outside a mission the reader looks slowly (SlowMs). At a vendor it looks fast (FastMs, 3 a second: the lead,
    // 2026-12-22, to keep under a tenth of a core). Changed 2026-12-25 (the owner: "Instant results"):
    // - at a vendor means from a panel read or the log's shop line until KeepMs without either, or until the crop has kept
    //   moving for BusyMs (walking away; a vendor screen holds still). Before, one read of the vendor's list made it slow
    //   again, so every next ware waited a second or two more;
    // - a crop that comes to rest after moving (standing still, or a vendor's list just opened) is looked at fast for
    //   SettleMs: the log names a shop up to 4 s late, and the first panel must not wait for it;
    // - a still screen that breaks (a panel opens) is looked at again after SoonMs, not a whole interval later, at most
    //   SoonLooks times in a row; away from a vendor at most once in SlowMs. A panel being read again asks for the same.
    // OCR reads of a screen not known to hold a panel stay apart (SlowReadGapMs, FastReadGapMs; UnknownGapMs once a
    // header is known, as a panel is then seen without OCR). Times are Unix ms. [?] Set on made-up panels.
    public class PanelPace
    {
        public int SlowMs = 1000, FastMs = 333, SoonMs = 110, SoonLooks = 3, BusyMs = 5000, KeepMs = 90000, SettleMs = 6000;
        public int SlowReadGapMs = 1000, FastReadGapMs = 500, UnknownGapMs = 3000;
        public bool Fast;
        public long HintUntil;
        long movingSince, signAt = long.MinValue / 2, lastRead = long.MinValue / 2, lastBurst = long.MinValue / 2;
        int soon; long settledUntil;

        public bool IsFast(long now) { return AtVendor(now) || now < settledUntil; }
        bool AtVendor(long now) { return now < HintUntil || (Fast && now - signAt < KeepMs); }
        public int IntervalMs(long now) { return soon > 0 ? SoonMs : IsFast(now) ? FastMs : SlowMs; }

        // After each look: whether it held still, and whether it broke a still screen (PanelWatch.Broke). A fast pace that
        // has only seen movement for BusyMs drops back.
        public void Looked(bool still, long now) { Looked(still, false, now); }
        public void Looked(bool still, bool broke, long now)
        {
            if (now < HintUntil && !Fast) { Fast = true; signAt = now; }
            if (broke && soon == 0 && (IsFast(now) || now - lastBurst >= SlowMs)) { soon = SoonLooks; lastBurst = now; }
            else if (soon > 0) soon = still && !broke ? 0 : soon - 1;
            if (still) { if (movingSince != 0) settledUntil = now + SettleMs; movingSince = 0; return; }
            settledUntil = 0;
            if (movingSince == 0) movingSince = now;
            if (Fast && now - movingSince >= BusyMs) Fast = false;
        }
        // The next look soon: a panel is up and is to be read once more.
        public void Soon() { soon = Math.Max(soon, 1); }

        // Whether an OCR read may be done now of a screen not known to hold a panel. known: a header is remembered.
        public bool MayRead(long now) { return MayRead(now, false); }
        public bool MayRead(long now, bool known) { return now - lastRead >= (known ? UnknownGapMs : AtVendor(now) ? FastReadGapMs : SlowReadGapMs); }

        // A read was done: did it see a vendor screen?
        public void Read(bool shop, long now) { lastRead = now; if (shop) { Fast = true; signAt = now; } }

        // Off (the game not in front, a mission, the setting off): slow again.
        public void Reset() { Fast = false; HintUntil = 0; movingSince = 0; soon = 0; settledUntil = 0; }
    }
}
