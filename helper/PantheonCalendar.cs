// Pantheon: the game's 1999 calendar found in a picture of the game's window (2026-12-25), compiled at run time (Add-Type).
// The owner: "look for when I have the calendar open ... say how much of any item I have that it's offering as a reward".
//
// What it reads: one picture (a Bitmap the caller took of the game's own window and lets go). It looks only at how light
// and which colour a few hundred places are; no text is read. It sends nothing, keeps nothing and never touches the game.
//
// The Pom-2's screen is 1440 x 1080 and grows with the window's height. Its places below are measured on
// full-resolution pictures of the running game (2026-12-04; [S] the owner's screen, seasons Summer and Autumn):
//   the day cells: 7 x 6 of 108 x 108, the first at (57, 222), one every 113; light lines 5 wide between them;
//   a day of another month is blank (light grey); a day before today is dark grey; any other day has the season's colour;
//   the day picked has a dark frame 2 wide in its own colour; the day pointed at a dark frame and a lighter colour;
//   a prize day's two tiles: 158 x 156 at (964, 622) and (1168, 622).
// How a month is told: which cells are blank. The weekday it starts on and its length differ for the three months of
// every season (the caller gives them), so no word has to be read.
// [?] That the screen stands in the middle of a wide window: it is looked for there first, then across the window.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public class CalendarReading
    {
        public bool Found;          // the calendar is up, with nothing over its days
        public double X, Y, Scale;  // where the 1440 x 1080 screen begins in the picture, and its pixels for each of its own
        public int Lead, Length;    // blank cells before the 1st, and the month's days
        public int Picked;          // the day of the month whose contents the right side shows; 0: none, or not sure
        public int[] Maybe = new int[0];   // not sure: the days it could be (what they hold tells them apart)
        public int Today;           // the day of the month in today's colour; 0: not in this month
        public bool Tiles;          // the two prize tiles are up
        public bool BlueLeft, BlueRight;   // a tile with a blueprint's blue ground
    }

    public static class CalendarScreen
    {
        public const int CellX = 57, CellY = 222, Pitch = 113, Cell = 108;
        public static readonly int[] TileX = { 964, 1168 };
        public const int TileY = 622, TileW = 158, TileH = 156;

        sealed class Look
        {
            public IntPtr At; public int Stride, W, H;
            public double X, Y, S;
            // The mean colour of a small part (in the screen's own places), looked at in nx x ny points; false off the picture.
            public bool Mean(double x, double y, double w, double h, int nx, int ny, out double r, out double g, out double b)
            {
                r = g = b = 0;
                for (int j = 0; j < ny; j++)
                    for (int i = 0; i < nx; i++)
                    {
                        int px = (int)(X + (x + (i + 0.5) * w / nx) * S), py = (int)(Y + (y + (j + 0.5) * h / ny) * S);
                        if (px < 0 || py < 0 || px >= W || py >= H) return false;
                        int v = Marshal.ReadInt32(At, py * Stride + px * 4);
                        b += v & 255; g += (v >> 8) & 255; r += (v >> 16) & 255;
                    }
                int n = nx * ny; r /= n; g /= n; b /= n;
                return true;
            }
            public double Light(double x, double y, double w, double h, int nx, int ny)
            {
                double r, g, b;
                return Mean(x, y, w, h, nx, ny, out r, out g, out b) ? 0.299 * r + 0.587 * g + 0.114 * b : -1;
            }
        }

        // Which of the season's months the blank cells make (months: lead, length, lead, length ...): the one that fits best,
        // with up to three cells that disagree, and none when two fit alike. (Any two months of a season differ in three
        // cells or more. 2026-12-26: only one could disagree, and in Spring the blank cell in the bottom left corner, 172,
        // always did: with the pointer on a day gone by, light like a blank one, the calendar was lost.) -1: none.
        static int Month(bool[] blank, int[] months)
        {
            int best = -1, least = 4; bool tie = false;
            for (int m = 0; m + 1 < months.Length; m += 2)
            {
                int miss = 0;
                for (int i = 0; i < 42; i++) if (blank[i] != (i < months[m] || i >= months[m] + months[m + 1])) miss++;
                if (miss < least) { least = miss; best = m; tie = false; }
                else if (miss == least) tie = true;
            }
            return tie ? -1 : best;
        }

        // The cells' colours (three each), and which are blank. false: off the picture.
        static bool Cells(Look k, double[] rgb, bool[] blank)
        {
            for (int i = 0; i < 42; i++)
            {
                double r, g, b;
                // The strip above an event's picture and left of the day's number.
                if (!k.Mean(CellX + Pitch * (i % 7) + 8, CellY + Pitch * (i / 7) + 7, 48, 14, 6, 2, out r, out g, out b)) return false;
                rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b;
                double hi = Math.Max(r, Math.Max(g, b)), lo = Math.Min(r, Math.Min(g, b));
                // (Measured: blank 176 to 215 and grey; a past day pointed at 173; the picture is darker toward its left edge.)
                blank[i] = hi - lo < 14 && (hi + lo) / 2 > 175;
            }
            return true;
        }

        // How much lighter the lines between two days are than the days beside them, the mean; and the share that are.
        static double Lines(Look k, int lead, int length, out double share)
        {
            double sum = 0; int n = 0, good = 0;
            for (int i = lead; i < lead + length; i++)
            {
                double x = CellX + Pitch * (i % 7), y = CellY + Pitch * (i / 7);
                if (i % 7 < 6 && i + 1 < lead + length)
                {
                    double line = k.Light(x + Cell + 1.5, y + 8, 2, 16, 1, 4), side = Math.Max(k.Light(x + 96, y + 30, 4, 60, 1, 4), k.Light(x + Pitch + 60, y + 8, 6, 14, 2, 2));
                    n++; sum += line - side; if (line - side > 8) good++;
                }
                if (i + 7 < lead + length)
                {
                    double line = k.Light(x + 90, y + Cell + 1.5, 16, 2, 4, 1), side = Math.Max(k.Light(x + 90, y + 96, 14, 4, 3, 1), k.Light(x + 60, y + Pitch + 8, 10, 10, 2, 2));
                    n++; sum += line - side; if (line - side > 8) good++;
                }
            }
            share = n == 0 ? 0 : (double)good / n;
            return n == 0 ? 0 : sum / n;
        }

        static bool Here(Look k, int[] months, double[] rgb, bool[] blank, out int lead, out int length, out double contrast)
        {
            contrast = 0; lead = length = 0;
            double share;
            if (!Cells(k, rgb, blank)) return false;
            int m = Month(blank, months);
            if (m < 0) return false;
            lead = months[m]; length = months[m + 1];
            contrast = Lines(k, lead, length, out share);
            return share >= 0.8 && contrast >= 12;
        }

        // The darkest line near each side of a cell, the lightest of the four (a frame is dark on every side).
        static double Frame(Look k, double x, double y)
        {
            double worst = 0;
            for (int side = 0; side < 4; side++)
            {
                double dark = 999;
                for (double d = -3; d <= 4; d += 0.5)
                {
                    double v = side == 0 ? k.Light(x + 6, y + d, 60, 0, 12, 1) : side == 1 ? k.Light(x + 6, y + Cell - 1 - d, 96, 0, 16, 1)
                        : side == 2 ? k.Light(x + d, y + 6, 0, 96, 1, 16) : k.Light(x + Cell - 1 - d, y + 36, 0, 66, 1, 12);
                    if (v >= 0 && v < dark) dark = v;
                }
                if (dark > worst) worst = dark;
            }
            return worst;
        }

        // A raised tile: a line darker than the panel around it on all four sides.
        static bool Tile(Look k, double x)
        {
            for (int side = 0; side < 4; side++)
            {
                double dark = 999, outside = side == 0 ? k.Light(x + 20, TileY - 14, 118, 0, 16, 1) : side == 1 ? k.Light(x + 20, TileY + TileH + 12, 118, 0, 16, 1)
                    : side == 2 ? k.Light(x - 14, TileY + 20, 0, 116, 1, 16) : k.Light(x + TileW + 12, TileY + 20, 0, 116, 1, 16);
                for (double d = -5; d <= 5; d += 0.5)
                {
                    double v = side == 0 ? k.Light(x + 20, TileY + d, 118, 0, 16, 1) : side == 1 ? k.Light(x + 20, TileY + TileH + d, 118, 0, 16, 1)
                        : side == 2 ? k.Light(x + d, TileY + 20, 0, 116, 1, 16) : k.Light(x + TileW + d, TileY + 20, 0, 116, 1, 16);
                    if (v >= 0 && v < dark) dark = v;
                }
                if (outside < 150 || outside - dark < 30) return false;
            }
            return true;
        }
        static bool Blue(Look k, double x)
        {
            double r, g, b;
            return k.Mean(x + 14, TileY + 14, 130, 6, 13, 2, out r, out g, out b) && b > 120 && b - r > 60;
        }

        // Read: the calendar in a picture. months: the season's, lead and length of each. hint: where the screen began at the last look (X), or a negative number.
        public static CalendarReading Read(Bitmap bmp, int[] months, double hint)
        {
            var got = new CalendarReading();
            if (bmp == null || bmp.Width < 480 || bmp.Height < 360) return got;
            BitmapData d = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppRgb);
            try { ReadPixels(d.Scan0, d.Stride, bmp.Width, bmp.Height, months, hint, got); }
            finally { bmp.UnlockBits(d); }
            return got;
        }

        // The same on pixels in memory (blue, green, red, unused), so that the checks run where there are no Bitmaps.
        public static CalendarReading ReadBytes(byte[] px, int w, int h, int[] months, double hint)
        {
            var got = new CalendarReading();
            GCHandle pin = GCHandle.Alloc(px, GCHandleType.Pinned);
            try { ReadPixels(pin.AddrOfPinnedObject(), w * 4, w, h, months, hint, got); }
            finally { pin.Free(); }
            return got;
        }

        static void ReadPixels(IntPtr at, int stride, int w, int h, int[] months, double hint, CalendarReading got)
        {
            double s = Math.Min(h / 1080.0, w / 1440.0);
            var k = new Look { At = at, Stride = stride, W = w, H = h, S = s, Y = (h - 1080 * s) / 2 };
            var rgb = new double[126]; var blank = new bool[42];
            int lead = 0, length = 0; double contrast = 0, room = w - 1440 * s;
            bool here = false;
            foreach (double x in new[] { hint, room / 2 })
            {
                if (x < 0 || x > room + 1) continue;
                k.X = x;
                if (Here(k, months, rgb, blank, out lead, out length, out contrast)) { here = true; break; }
            }
            if (!here)
            {
                double bestX = -1, best = 0;
                for (double x = 0; x <= room; x += Math.Max(1, 2 * s))
                {
                    k.X = x;
                    if (Here(k, months, rgb, blank, out lead, out length, out contrast) && contrast > best) { best = contrast; bestX = x; }
                }
                if (bestX < 0) return;
                k.X = bestX; here = Here(k, months, rgb, blank, out lead, out length, out contrast);
                if (!here) return;
            }
            got.Found = true; got.X = k.X; got.Y = k.Y; got.Scale = s; got.Lead = lead; got.Length = length;
            got.Tiles = Tile(k, TileX[0]) && Tile(k, TileX[1]);
            got.BlueLeft = got.Tiles && Blue(k, TileX[0]); got.BlueRight = got.Tiles && Blue(k, TileX[1]);

            // Today: the one day whose green is over its red and not under its blue. (A season whose own colour were like
            // that would give many: none is told then.)
            int greens = 0;
            for (int i = lead; i < lead + length; i++)
                if (rgb[i * 3 + 1] - rgb[i * 3] > 12 && rgb[i * 3 + 1] >= rgb[i * 3 + 2]) { greens++; got.Today = i - lead + 1; }
            if (greens != 1) got.Today = 0;

            // The framed days: the one picked and the one pointed at. The one pointed at is lighter than its neighbours of
            // the same kind.
            int picked = 0, other = 0, pointedPick = 0; double darkest = 999, second = 999;
            for (int i = lead; i < lead + length; i++)
            {
                double x = CellX + Pitch * (i % 7), y = CellY + Pitch * (i / 7);
                double own = 0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2], frame = Frame(k, x, y);
                if (own - frame < 30) continue;
                bool pointed = Pointed(rgb, i, lead, length);
                if (pointed) pointedPick = i - lead + 1;
                else if (frame < darkest) { second = darkest; other = picked; darkest = frame; picked = i - lead + 1; }
                else if (frame < second) { second = frame; other = i - lead + 1; }
            }
            if (picked > 0) { if (second - darkest < 15) got.Maybe = new[] { picked, other }; else got.Picked = picked; }
            else if (pointedPick > 0)
            {
                // One day with a frame, under the pointer: picked too, unless today's contents may be what is shown.
                if (got.Today == 0 || got.Today == pointedPick) got.Picked = pointedPick; else got.Maybe = new[] { pointedPick, got.Today };
            }
            else got.Picked = got.Today;
        }

        static bool Pointed(double[] rgb, int i, int lead, int length)
        {
            // Its colour against the nearest days': lighter and greyer than all of them that are of its kind.
            double own = rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2], chroma = rgb[i * 3] - rgb[i * 3 + 2];
            int like = 0, lighter = 0;
            for (int j = lead; j < lead + length; j++)
            {
                if (j == i) continue;
                double their = rgb[j * 3] + rgb[j * 3 + 1] + rgb[j * 3 + 2], c = rgb[j * 3] - rgb[j * 3 + 2];
                if (Math.Abs(j % 7 - i % 7) > 1 || Math.Abs(j / 7 - i / 7) > 1) continue;
                like++;
                // (A day pointed at has about half its season's colour left: Summer 39 of 82, Spring 18 of 37.)
                if ((Math.Abs(c) >= 20 && Math.Abs(chroma) < 0.7 * Math.Abs(c)) || (Math.Abs(c) < 14 && own - their > 100 && Math.Abs(chroma) < 14)) lighter++;
            }
            return like > 0 && lighter * 2 > like;
        }
    }
}
