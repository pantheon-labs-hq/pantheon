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
        byte[] prev, lastRead;
        bool[] cellStill, readStill;
        int held;

        // One look's signature; true when this is the moment to read the crop it came from.
        public bool Look(byte[] sig)
        {
            Looks++;
            Moved = 0; MaxMove = 0; Changed = 0;
            if (sig == null) { prev = null; held = 0; return false; }
            bool comparable = prev != null && prev.Length == sig.Length;
            var nowStill = new bool[sig.Length];
            for (int i = 0; i < sig.Length; i++)
            {
                int d = comparable ? Math.Abs(sig[i] - prev[i]) : 255;
                if (comparable && d > MaxMove) MaxMove = d;
                if (comparable && d > CellMove) Moved++;
                nowStill[i] = d <= SteadyMax;
            }
            cellStill = nowStill;
            bool still = comparable && Moved <= StillFrac * sig.Length;
            bool fresh = lastRead == null || lastRead.Length != sig.Length;
            if (!fresh)
                for (int i = 0; i < sig.Length; i++)
                    if (Math.Abs(sig[i] - lastRead[i]) >= ChangeMin && nowStill[i] && (readStill == null || readStill[i])) Changed++;
            prev = sig;
            held = still ? held + 1 : 0;
            bool changed = fresh || Changed >= ChangeCells;
            return changed && held >= HoldLooks - 1 && held > 0;
        }

        // The crop was read (whatever it showed): not read again until the screen changes.
        public void Read(byte[] sig) { lastRead = sig; readStill = cellStill; Reads++; }

        // Away from the vendor (the game not in front, the shop closed): the next screen is read afresh.
        public void Reset() { prev = null; lastRead = null; cellStill = null; readStill = null; held = 0; }

        // The last look held still.
        public bool Still { get { return held > 0; } }

        // The rule before 2026-12-22 (no cell more than 6 from the look before), kept to show it never holds over a
        // moving scene (the tests) and for the calibration look's record.
        public static bool OldStill(byte[] a, byte[] b) { return VendorScreen.MaxDiff(a, b) <= 6; }
    }

    // How often to look (the lead, 2026-12-22: arm by place, not by the log's shop line, which comes up to 4 s late).
    // Outside a mission the reader looks slowly (SlowMs); a read that sees a vendor's confirm panel makes it look fast
    // (FastMs, 3 a second: the lead, 2026-12-22, to keep under a tenth of a core) until a read sees none, or the crop has kept moving for BusyMs (a vendor screen
    // holds still; walking about does not); the log's shop line only hints (fast until its time). OCR reads are kept
    // apart by ReadGapMs: 1 s (3 s while slow missed a panel held 2 s in the dry run, 2026-12-23). Times are Unix ms. [?] Set on made-up panels.
    public class PanelPace
    {
        public int SlowMs = 1000, FastMs = 333, BusyMs = 5000, SlowReadGapMs = 1000, FastReadGapMs = 1000;
        public bool Fast;
        public long HintUntil;
        long movingSince, lastRead = long.MinValue / 2;

        public bool IsFast(long now) { return Fast || now < HintUntil; }
        public int IntervalMs(long now) { return IsFast(now) ? FastMs : SlowMs; }

        // After each look: whether it held still. A fast pace that has only seen movement for BusyMs drops back.
        public void Looked(bool still, long now)
        {
            if (still) { movingSince = 0; return; }
            if (movingSince == 0) movingSince = now;
            if (Fast && now - movingSince >= BusyMs) Fast = false;
        }

        // Whether an OCR read may be done now (the watch says the moment has come).
        public bool MayRead(long now) { return now - lastRead >= (IsFast(now) ? FastReadGapMs : SlowReadGapMs); }

        // A read was done: did it see a vendor screen?
        public void Read(bool shop, long now) { lastRead = now; Fast = shop; }

        // Off (the game not in front, a mission, the setting off): slow again.
        public void Reset() { Fast = false; HintUntil = 0; movingSince = 0; }
    }
}
