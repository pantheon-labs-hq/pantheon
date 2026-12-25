// Pantheon movement trail (plan 55): where the player is on the game's own map, from pictures of the map only.
// Compiled at run time (Add-Type), like PantheonVision.cs. It reads pixels it is given (a crop of the game's map that
// the caller copied from the screen while Warframe was in front) and keeps, in memory only, a picture of this level's
// map stitched from those crops. It never reads or hooks the game, never sends input, never writes files, never sends
// anything anywhere. (TrailLookFile, below, reads and writes looks kept for tuning: developer tools only.)
//
// How: the game's map (the overlay or the corner minimap) turns with the camera and slides under the player's arrow,
// which stays put. Each crop is turned into "map outline" points (local contrast: the picture minus its blur, with
// enemy red, icons and the arrow left out), and the turn and shift that lay those points best onto the stitched map
// is searched near the last pose (coarse first, then fine). The arrow's place on the stitched map is the position;
// the turn is the camera's yaw. A good fix adds the crop to the stitched map, so returning to known ground pulls the
// position back (no drift built up from crop to crop).
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public class TrailFix
    {
        public bool Ok;            // a fix that cleared the thresholds (and was added to the stitched map)
        public bool First;         // the level's first crop: it starts the map, the pose is the origin
        public double X, Y;        // the arrow on the stitched map (map pixels: crop pixels / Step)
        public double Yaw;         // degrees: how far the map is turned from the level's first crop
        public double Score;       // correlation of the crop's points with the map there (-1..1)
        public double Coverage;    // share of the crop's points that fell on known map
        public double Lead;        // best score minus the best one clearly elsewhere
        public double Strength;    // mode 2: the mean line strength under the map's features at the fix (grey levels)
        public int Points;
        public double Ms;
        public bool Wide;          // found by a whole-circle search (after a miss or a gap)
        public string Why = "";    // why not Ok
        public bool Hidden;        // the map was not on the screen (no arrow)
    }

    public class TrailMatcher
    {
        // Settings (public for the checks and the phase 0 measurements).
        public int Step = 2;                 // crop pixels per map pixel (the crop is averaged down by this)
        public int Size = 2048;              // the stitched map's side, in map pixels; recentred when the pose nears an edge
        public double BlurRadius = 5;        // local contrast: picture minus a box blur this wide (map pixels)
        public double PointMin = 3.0;        // a point's contrast at least this (grey levels)
        public int Cell = 5;                 // at most one point per Cell x Cell map pixels (the strongest)
        public double InnerRadius = 9;       // map pixels around the arrow left out (the arrow itself)
        public double OuterRadius = 0;       // 0: the crop's inscribed circle
        public double YawRange = 12, YawStep = 2;          // coarse search around the predicted yaw (degrees)
        public double ShiftRange = 26, ShiftStep = 2;      // coarse search around the predicted place (map pixels)
        public double WideYawRange = 180, WideShiftRange = 14;
        public double MinScore = 0.30, MinCoverage = 0.30, MinLead = 0.02;
        public int CoarsePoints = 250, FinePoints = 800;
        public int Mode = 2;                 // 1: the crop's points laid on the map; 2: the map's outline points looked up in the crop (the lounge method)
        public float HpCap = 60;             // mode 2: the high-pass is kept positive and capped
        public double FeatMin = 14;          // mode 2: a map cell is an outline feature when its mean high-pass is at least this
        public double MinRatio = 1.8;        // mode 2: mean high-pass under the features over the crop's mean, at least this
        public int Channel = 0;              // 0: brightness; 1: blueness x3 (the overlay: a navy fill and tan outlines over a warm scene)
        public int KeepCount = 16;          // the stitched map keeps about this many crops' worth per cell (older fade)
        public bool[] IgnoreMask;            // optional: crop pixels (row-major, crop size) to leave out (Pantheon's own trail)
        // Mode 2: a match from a whole-circle search (after a miss) must clear a higher bar. Measured on a recorded
        // mission (two 2-minute stretches): fewer jumps out and back and a sharper stitched map, for a few fixes less.
        public bool Gate = true;
        public double WideRatio = 2.0, WideLead = 0.05;

        float[] sum, cnt, mean;
        public double OriginX, OriginY;      // map pixel (0,0) in the level's frame (changes when the map is recentred)
        public bool HasMap { get; private set; }
        public double X, Y, Yaw;             // last accepted pose, in the level's frame
        public int Fixes, Misses;
        public double PicX0, PicY0;               // MapPicture: its top left in the level's frame
        public double[] PhaseMs = new double[2];   // for measuring: ms at the end of the coarse and the fine search

        public void Reset()
        {
            Give(sum); Give(cnt); Give(mean); sum = null; cnt = null; mean = null; spill = null; spillKey = long.MinValue; spillTile = null; CutShort = false; LevelCut = false;
            HasMap = false; OriginX = OriginY = 0; X = Y = Yaw = 0; Fixes = Misses = 0;
            bandX.Clear(); bandY.Clear(); bandPiece.Clear(); pieceNo = 0; BandLength = 0;
        }

        // ---- the crop's points ------------------------------------------------------------------------------------
        public class Points { public int ArrowPx; public float[] Dx, Dy, V; public int Count; public float[] Lc, Hp, HpD; public bool[] Ok; internal float[] Z, ZD; internal byte[] K, KD; internal bool ZOk, ZDOk; public int W, H; public double Ax, Ay, R; internal float[] DBuf; }

        // (2026-12-18) Each look's pictures are large (at 1080 rows a 432 px crop: about 1.5 MB of arrays over 85 KB, on the
        // large object heap), 5 looks a second: a full collection every 10-20 s in the helper. With ReuseBuffers (the
        // tracker sets it) a matcher keeps them and fills them again while the size stays the same: the Points a Prepare
        // gives are then good until the next Prepare on the same matcher. Outputs are the same either way.
        public bool ReuseBuffers = false;
        // The search's candidates: one list kept (a whole-circle search makes over 16,000; its array would be a large object).
        readonly List<double[]> candBuf = new List<double[]>(), candPool = new List<double[]>(); int candN;
        double[] NewCand(double a, double b, double c, double d, double e)
        {
            if (candN == candPool.Count) candPool.Add(new double[5]);
            var o = candPool[candN++]; o[0] = a; o[1] = b; o[2] = c; o[3] = d; o[4] = e; return o;
        }
        float[] bGrey, bLc, bHp, bRidge, bL, bDil, bZ, bZD; byte[] bK, bKD; bool[] bOk, bOk2; double[] bInteg; byte[] bPx;
        T[] Buf<T>(ref T[] slot, int n) { if (!ReuseBuffers) return new T[n]; if (slot == null || slot.Length != n) slot = new T[n]; return slot; }

        // Grey picture at map scale, with a mask of what is not map (saturated colour: enemy red, yellow and blue icons;
        // the IgnoreMask), from 24-bit pixels.
        public Points Prepare(byte[] px, int stride, int cw, int ch, double arrowX, double arrowY)
        {
            int s = Step, w = cw / s, h = ch / s;
            var grey = Buf(ref bGrey, w * h); var ok = Buf(ref bOk, w * h);
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                float g = 0; bool good = true;
                for (int yy = 0; yy < s; yy++) for (int xx = 0; xx < s; xx++)
                {
                    int sx = x * s + xx, sy = y * s + yy, i = sy * stride + sx * 3;
                    byte b = px[i], gg = px[i + 1], r = px[i + 2];
                    int mn = Math.Min(r, Math.Min(gg, b)), mx = Math.Max(r, Math.Max(gg, b));
                    if (mx - mn > 70) good = false;
                    if (MaskOwn && IsOwn(r, gg, b)) good = false;
                    if (IgnoreMask != null && IgnoreMask[sy * cw + sx]) good = false;
                    g += Channel == 1 ? 3f * (b - 0.5f * (r + gg)) : 0.299f * r + 0.587f * gg + 0.114f * b;
                }
                grey[y * w + x] = g / (s * s); ok[y * w + x] = good;
            }
            // Grow the mask by 2 map pixels (icon edges, anti-aliasing).
            var ok2 = Buf(ref bOk2, w * h); Array.Copy(ok, ok2, ok.Length);
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                if (ok[y * w + x]) continue;
                for (int dy = -2; dy <= 2; dy++) for (int dx = -2; dx <= 2; dx++)
                {
                    int nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h) ok2[ny * w + nx] = false;
                }
            }
            // Local contrast: grey minus its box blur (integral picture).
            var integ = Buf(ref bInteg, (w + 1) * (h + 1));   // row 0 and column 0 are never written: zero
            for (int y = 0; y < h; y++) { double row = 0; for (int x = 0; x < w; x++) { row += grey[y * w + x]; integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + row; } }
            int br = (int)Math.Round(BlurRadius);
            var lc = Buf(ref bLc, w * h);
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int x0 = Math.Max(0, x - br), x1 = Math.Min(w, x + br + 1), y0 = Math.Max(0, y - br), y1 = Math.Min(h, y + br + 1);
                double a = integ[y1 * (w + 1) + x1] - integ[y0 * (w + 1) + x1] - integ[y1 * (w + 1) + x0] + integ[y0 * (w + 1) + x0];
                lc[y * w + x] = (float)(grey[y * w + x] - a / ((x1 - x0) * (y1 - y0)));
            }
            double ax = arrowX / s, ay = arrowY / s;
            double rOut = OuterRadius > 0 ? OuterRadius : Math.Min(Math.Min(ax, w - 1 - ax), Math.Min(ay, h - 1 - ay)) - 1;
            var p = new Points { Lc = lc, Ok = ok2, W = w, H = h, Ax = ax, Ay = ay, R = rOut, ArrowPx = ArrowPixels(px, stride, cw, ch, arrowX, arrowY, ArrowRadius) };
            var dxs = new List<float>(); var dys = new List<float>(); var vs = new List<float>();
            for (int cy = 0; cy < h; cy += Cell) for (int cx = 0; cx < w; cx += Cell)
            {
                int bi = -1; float bv = 0;
                for (int y = cy; y < Math.Min(h, cy + Cell); y++) for (int x = cx; x < Math.Min(w, cx + Cell); x++)
                {
                    int i = y * w + x; if (!ok2[i]) continue;
                    double dx = x - ax, dy = y - ay, d2 = dx * dx + dy * dy;
                    if (d2 < InnerRadius * InnerRadius || d2 > rOut * rOut) continue;
                    float v = Math.Abs(lc[i]); if (v > bv) { bv = v; bi = i; }
                }
                if (bi < 0 || bv < PointMin) continue;
                dxs.Add((float)(bi % w - ax)); dys.Add((float)(bi / w - ay)); vs.Add(lc[bi]);
            }
            p.Dx = dxs.ToArray(); p.Dy = dys.ToArray(); p.V = vs.ToArray(); p.Count = p.V.Length;
            // Mode 2: the positive high-pass, capped (the lounge method), and -1 where masked.
            var hp = Buf(ref bHp, w * h);
            if (Ridge > 0) { var rg = RidgeMap(px, stride, cw, ch, s, w, h, ok2, arrowX, arrowY, (rOut + 2) * s); for (int i = 0; i < hp.Length; i++) hp[i] = ok2[i] ? Math.Min(HpCap, rg[i]) : -1f; }
            else for (int i = 0; i < hp.Length; i++) hp[i] = ok2[i] ? Math.Min(HpCap, Math.Max(0f, lc[i])) : -1f;
            p.Hp = hp;
            if (ReuseBuffers) { p.DBuf = Buf(ref bDil, w * h); p.Z = Buf(ref bZ, w * h); p.K = Buf(ref bK, w * h); p.ZD = Buf(ref bZD, w * h); p.KD = Buf(ref bKD, w * h); }
            return p;
        }

        // The player's arrow: white pixels (every channel over 200) within r crop pixels of where it is drawn. The map is
        // hidden when it is not there (a menu, a cutscene, a flash of light).
        public static int ArrowPixels(byte[] px, int stride, int cw, int ch, double ax, double ay, int r)
        {
            int n = 0;
            for (int y = Math.Max(0, (int)ay - r); y <= Math.Min(ch - 1, (int)ay + r); y++) for (int x = Math.Max(0, (int)ax - r); x <= Math.Min(cw - 1, (int)ax + r); x++)
            {
                double dx = x - ax, dy = y - ay; if (dx * dx + dy * dy > r * r) continue;
                int i = y * stride + x * 3; if (px[i] > 200 && px[i + 1] > 200 && px[i + 2] > 200 && !IsOwn(px[i + 2], px[i + 1], px[i])) n++;
            }
            return n;
        }
        // (2026-12-18) Pantheon's own trail on the screen: the overlay draws it over the map without smoothing, so its pixels
        // are exact colours: the band's hatch dots, the line's dark edge, and the line's colour (a preset, faded to no less
        // than half). The reader sees it in its looks (it grows with the walk and moves with the map), and the hatch's
        // white dots are thin bright points, the very thing the line features look for: a recorded mission with the band
        // on fixed a third of its looks. MaskOwn leaves those pixels out as it does the game's coloured icons.
        public bool MaskOwn = false;
        public static readonly int[][] OwnLine = { new[] { 80, 230, 255 }, new[] { 90, 240, 110 }, new[] { 250, 225, 70 }, new[] { 240, 90, 235 } };
        public static bool IsOwn(int r, int g, int b)
        {
            if (r == 235 && g == 240 && b == 245) return true;      // the band's hatch
            if (r == 12 && g == 20 && b == 28) return true;         // the line's edge
            foreach (var c in OwnLine)
            {
                int k = c[0] >= c[1] && c[0] >= c[2] ? 0 : c[1] >= c[2] ? 1 : 2;
                double f = (k == 0 ? r : k == 1 ? g : b) / (double)c[k];
                if (f < 0.5 || f > 1.01) continue;
                if (Math.Abs(r - c[0] * f) <= 1.5 && Math.Abs(g - c[1] * f) <= 1.5 && Math.Abs(b - c[2] * f) <= 1.5) return true;
            }
            return false;
        }
        public double MinStrength = 0;       // mode 2: the lines under the features at least this strong (a ratio over a crop with almost no lines means little)
        // (2026-12-19, new tilesets) Two narrow exceptions, each a match that is clearly right in every other way (0: off).
        // Faint: lines down to FaintStrength when the ratio, coverage and lead are all high (stretches where the map shows
        // faintly, as in a Zariman clip: its matches there agreed with the fixes either side). Thin: coverage down to
        // ThinCoverage when ratio, lead and strength are high (a crop mostly masked by coloured scene, Zariman and Perita).
        public double FaintStrength = 0, FaintRatio = 2.4, FaintCoverage = 0.7, FaintLead = 0.12;
        public double ThinCoverage = 0, ThinRatio = 4.5, ThinLead = 0.25, ThinStrength = 19;
        public int ArrowRadius = 14;         // crop pixels around the arrow's place counted for ArrowPx
        // (2026-12-19) Nor from a look without map lines (mean line strength in the ring under this: a white-out, the sky);
        // every real start in the tuning set had 1.9 or more, the white-outs under 0.5 (0: any).
        public double SeedLineMin = 0;
        public int SeedArrowMin = 0;         // a map is only started from a crop with at least this many arrow pixels (0: any)
        // (2026-12-18) The features: 0 local contrast (any edge); 1 thin bright lines only (the map's outlines: the scene's
        // step edges drop out); 2 those lines also grey (the map adds grey light; the scene's lights are coloured).
        public int Ridge = 0;
        public int RidgeK = 2;               // how far either side a line's darker sides are looked for (crop pixels)

        // Thin bright lines at full crop resolution: brighter than both sides across some direction (a step edge of the
        // scene is not: one of its sides is brighter). Kept as the largest per map pixel.
        float[] RidgeMap(byte[] px, int stride, int cw, int ch, int s, int w, int h, bool[] ok, double ax, double ay, double rad)
        {
            int k = RidgeK; var o = Buf(ref bRidge, w * h); Array.Clear(o, 0, o.Length);
            // Only the square around the ring (crop pixels), and k more for the sides.
            int x0 = Math.Max(k, (int)(ax - rad)), x1 = Math.Min(cw - k, (int)(ax + rad) + 1), y0 = Math.Max(k, (int)(ay - rad)), y1 = Math.Min(ch - k, (int)(ay + rad) + 1);
            var L = Buf(ref bL, cw * ch);   // only the square read below is written and read
            for (int y = y0 - k; y < y1 + k; y++) for (int x = x0 - k; x < x1 + k; x++) { int i = y * stride + x * 3; L[y * cw + x] = 0.299f * px[i + 2] + 0.587f * px[i + 1] + 0.114f * px[i]; }
            int[] ddx = { k, 0, k, k }, ddy = { 0, k, k, -k };
            for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++)
            {
                int c = y * cw + x; float v = L[c], best = 0; int bd = -1;
                for (int d = 0; d < 4; d++)
                {
                    float a = L[c + ddy[d] * cw + ddx[d]], b = L[c - ddy[d] * cw - ddx[d]];
                    float r = v - Math.Max(a, b); if (r > best) { best = r; bd = d; }
                }
                if (best <= 0) continue;
                if (Ridge >= 2)
                {
                    // The added light of a map outline is grey: its colour step against the sides is about equal in r, g, b.
                    int i0 = y * stride + x * 3, i1 = (y + ddy[bd]) * stride + (x + ddx[bd]) * 3, i2 = (y - ddy[bd]) * stride + (x - ddx[bd]) * 3;
                    float db = px[i0] - 0.5f * (px[i1] + px[i2]), dg = px[i0 + 1] - 0.5f * (px[i1 + 1] + px[i2 + 1]), dr = px[i0 + 2] - 0.5f * (px[i1 + 2] + px[i2 + 2]);
                    float chroma = Math.Max(dr, Math.Max(dg, db)) - Math.Min(dr, Math.Min(dg, db));
                    best -= chroma;
                    if (best <= 0) continue;
                }
                int mx = x / s, my = y / s; if (mx >= w || my >= h) continue;
                int j = my * w + mx; if (best > o[j]) o[j] = best;
            }
            return o;
        }

        public Points Prepare(Bitmap crop, double arrowX, double arrowY)
        {
            int w = crop.Width, h = crop.Height;
            BitmapData d = crop.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                var px = Buf(ref bPx, d.Stride * h);
                Marshal.Copy(d.Scan0, px, 0, px.Length);
                return Prepare(px, d.Stride, w, h, arrowX, arrowY);
            }
            finally { crop.UnlockBits(d); }
        }

        // ---- the overlay's tilt ------------------------------------------------------------------------------------
        // The map overlay is drawn as a plane in 3D, tilted back with the camera's pitch: what lies ahead of the arrow
        // is squashed and shrinks, what lies behind it grows. A plane point (u right, v ahead; crop pixels at the
        // arrow's scale) shows at x = ax + u / (1 + t v), y = ay - c v / (1 + t v), c = cos(tilt), t = sin(tilt) / dist
        // (dist: the camera's distance to the arrow in crop pixels). Unwarp makes the flat map back: an outSize square
        // with the arrow in its middle; what the crop does not show is magenta (left out like icons).
        public static byte[] Unwarp(byte[] px, int stride, int w, int h, double ax, double ay, double tiltDeg, double dist, int outSize, out int outStride)
        {
            double a = tiltDeg * Math.PI / 180, c = Math.Cos(a), t = dist > 0 ? Math.Sin(a) / dist : 0;
            outStride = outSize * 3;
            var o = new byte[outStride * outSize];
            double half = outSize / 2.0;
            for (int j = 0; j < outSize; j++)
            {
                double v = half - j;
                double den = 1 + t * v;
                for (int i = 0; i < outSize; i++)
                {
                    int k = j * outStride + i * 3;
                    int sx = -1, sy = -1;
                    if (den > 0.25)
                    {
                        double u = i - half;
                        sx = (int)Math.Floor(ax + u / den + 0.5); sy = (int)Math.Floor(ay - c * v / den + 0.5);
                    }
                    if (sx < 0 || sy < 0 || sx >= w || sy >= h) { o[k] = 255; o[k + 1] = 0; o[k + 2] = 255; continue; }
                    int s = sy * stride + sx * 3;
                    o[k] = px[s]; o[k + 1] = px[s + 1]; o[k + 2] = px[s + 2];
                }
            }
            return o;
        }

        // ---- the stitched map -------------------------------------------------------------------------------------
        void StartMap()
        {
            sum = Take(0); cnt = Take(0); mean = Take(float.NaN); spill = null; spillKey = long.MinValue; spillTile = null; CutShort = false; LevelCut = false;
            OriginX = -Size / 2.0; OriginY = -Size / 2.0; HasMap = true;
        }

        // Moves the map's window so the pose sits in the middle again. (2026-12-23) What falls out goes to the spill (below)
        // as bytes, so the level's picture and the mission's map keep it; before, it was forgotten and a long level lost its
        // beginning (13 real maps: 6 held only 25 to 66% of their path). Only the leaving strip is copied.
        void Recentre()
        {
            int lx = (int)Math.Round(X - OriginX), ly = (int)Math.Round(Y - OriginY);
            int margin = Size / 6;
            if (lx > margin && ly > margin && lx < Size - margin && ly < Size - margin) return;
            long t0 = System.Diagnostics.Stopwatch.GetTimestamp();
            int sx = lx - Size / 2, sy = ly - Size / 2;
            if (KeepSpill && !CutShort)
                for (int y = 0; y < Size && !CutShort; y++)
                {
                    if (y < sy || y >= sy + Size) { SpillRow(y, 0, Size); continue; }
                    if (sx > 0) SpillRow(y, 0, Math.Min(sx, Size));
                    if (sx < 0) SpillRow(y, Math.Max(0, sx + Size), Size);
                }
            var ns = Take(0); var nc = Take(0); var nm = Take(float.NaN);
            for (int y = 0; y < Size; y++)
            {
                int oy = y + sy; if (oy < 0 || oy >= Size) continue;
                for (int x = 0; x < Size; x++)
                {
                    int ox = x + sx; if (ox < 0 || ox >= Size) continue;
                    int a = y * Size + x, b = oy * Size + ox; ns[a] = sum[b]; nc[a] = cnt[b]; nm[a] = mean[b];
                }
            }
            Give(sum); Give(cnt); Give(mean);
            sum = ns; cnt = nc; mean = nm; OriginX += sx; OriginY += sy;
            LastRecentreMs = (System.Diagnostics.Stopwatch.GetTimestamp() - t0) * 1000.0 / System.Diagnostics.Stopwatch.Frequency;
        }

        // ---- (2026-12-23) the spill: the map outside the window, as bytes (mean x 4 + 1; 0 unknown) in 256 px tiles of the
        // level's frame. Where the window knows a pixel, the window wins (a part walked again is merged, not doubled). At most
        // SpillMaxTiles tiles a page (192 tiles of 64 KB, 12 MB, past the window's 64): past that nothing more is kept and the page
        // is CutShort (its saved map says whole: false). A page that is left puts its window in too (up to SpillMaxTiles +
        // WindowTiles, the 9 x 9 tiles a 2048 px window can touch), and the spill is then the left page's map (the mission's picture and the level's picture read it); it goes
        // with the page (Reset, a new mission) and is never written to disk itself.
        public bool KeepSpill = true;
        public int SpillMaxTiles = 192;
        int WindowTiles { get { int n = (Size + 255) / 256 + 1; return n * n; } }   // 81 at Size 2048: a window off the tile grid
        public bool CutShort { get; private set; }
        // (2026-12-23) Version: up by one each time the map or the band changes, so a save writes only the levels that
        // changed (SavedVersion: the one last written). MissionGate: the mission's lock (TrailMission.Gate), held for each look
        // and by a save while it copies.
        public int Version, SavedVersion = -1;
        internal object MissionGate;
        public double LastRecentreMs;
        public int SpillTiles { get { return spill == null ? 0 : spill.Count; } }
        Dictionary<long, byte[]> spill; long spillKey = long.MinValue; byte[] spillTile;
        static long TileKey(int lx, int ly) { return ((long)(lx >> 8) << 32) | (uint)(ly >> 8); }
        static byte Enc(float m) { return (byte)Math.Max(1, Math.Min(255, Math.Round(m * 4) + 1)); }
        byte SpillAt(int lx, int ly)
        {
            if (spill == null) return 0;
            long k = TileKey(lx, ly);
            if (k != spillKey) { spillKey = k; if (!spill.TryGetValue(k, out spillTile)) spillTile = null; }
            return spillTile == null ? (byte)0 : spillTile[((ly & 255) << 8) | (lx & 255)];
        }
        void SpillPut(int lx, int ly, byte v, int maxTiles)
        {
            if (spill == null) spill = new Dictionary<long, byte[]>();
            long k = TileKey(lx, ly); byte[] t;
            if (!spill.TryGetValue(k, out t))
            {
                if (spill.Count >= maxTiles) { CutShort = true; return; }
                t = new byte[65536]; spill.Add(k, t);
            }
            if (k == spillKey) spillTile = t;
            t[((ly & 255) << 8) | (lx & 255)] = v;
        }
        void SpillRow(int y, int xa, int xb)
        {
            int ox = (int)OriginX, oy = (int)OriginY, row = y * Size;
            for (int x = xa; x < xb; x++) { float m = mean[row + x]; if (!float.IsNaN(m)) { SpillPut(x + ox, y + oy, Enc(m), SpillMaxTiles); if (CutShort) return; } }
        }
        // For the checks (made-up walks, no crops): the pose moved to a place of the level's frame (the window recentred as
        // in a walk) and a disc of one value laid there as a look would add it.
        public void LayAt(double x, double y, float value, int radius)
        {
            lock (MissionGate ?? this) LayAtLocked(x, y, value, radius);
        }
        void LayAtLocked(double x, double y, float value, int radius)
        {
            Version++;
            if (!HasMap) StartMap();
            X = x; Y = y; Recentre();
            int cx = (int)Math.Floor(x - OriginX), cy = (int)Math.Floor(y - OriginY);
            for (int dy = -radius; dy <= radius; dy++) for (int dx = -radius; dx <= radius; dx++)
            {
                if (dx * dx + dy * dy > radius * radius) continue;
                int px = cx + dx, py = cy + dy; if ((uint)px >= (uint)Size || (uint)py >= (uint)Size) continue;
                int j = py * Size + px; sum[j] += value; cnt[j] += 1; mean[j] = sum[j] / cnt[j];
            }
        }
        // The map's bytes over a box of the level's frame: the window where it knows, else the spill.
        byte[] Compose(int lx0, int ly0, int w, int h)
        {
            var o = new byte[w * h]; int ox = (int)OriginX, oy = (int)OriginY;
            for (int y = 0; y < h; y++)
            {
                int ly = ly0 + y, wy = ly - oy; bool rowIn = HasMap && (uint)wy < (uint)Size;
                for (int x = 0; x < w; x++)
                {
                    int lx = lx0 + x; byte v = 0;
                    if (rowIn) { int wx = lx - ox; if ((uint)wx < (uint)Size) { float m = mean[wy * Size + wx]; if (!float.IsNaN(m)) v = Enc(m); } }
                    if (v == 0) v = SpillAt(lx, ly);
                    o[y * w + x] = v;
                }
            }
            return o;
        }

        // (2026-12-18) Memory: the three arrays are 16 MB each at Size 2048, on the large object heap. A page that is left
        // (another level, a fresh map) keeps only its band and a byte copy of its map around the band (the mission's
        // picture draws it), and gives its arrays to a small pool that the next map and Recentre take from: with pages
        // kept for a whole mission and Recentre making new ones, a mission grew to hundreds of MB and the helper paused
        // seconds at a time for full collections.
        static readonly Stack<float[]> pool = new Stack<float[]>();
        public static int PoolMax = 3;
        public static int PoolCount { get { lock (pool) return pool.Count; } }
        float[] Take(float fill)
        {
            float[] a = null;
            lock (pool) { while (pool.Count > 0 && a == null) { var b = pool.Pop(); if (b.Length == Size * Size) a = b; } }
            if (a == null) a = new float[Size * Size];
            if (fill == 0) Array.Clear(a, 0, a.Length); else for (int i = 0; i < a.Length; i++) a[i] = fill;
            return a;
        }
        static void Give(float[] a)
        {
            if (a == null) return;
            lock (pool) { if (pool.Count < PoolMax) pool.Push(a); }
        }



        // (2026-12-18) The page as it stands, for the tuning set (a hard look kept with the map it was matched against):
        // the pose, the counts, the band, and the known cells of the stitched map (where something was laid) exactly.
        // Not a left page's byte copy (only the mission's picture uses it).
        public void SaveState(System.IO.BinaryWriter w)
        {
            w.Write(Size); w.Write(HasMap); w.Write(OriginX); w.Write(OriginY); w.Write(X); w.Write(Y); w.Write(Yaw); w.Write(Fixes); w.Write(Misses);
            w.Write(PicX0); w.Write(PicY0); w.Write(pieceNo); w.Write(BandLength);
            w.Write(bandX.Count); for (int i = 0; i < bandX.Count; i++) { w.Write(bandX[i]); w.Write(bandY[i]); w.Write(bandPiece[i]); }
            int n = 0; if (HasMap) for (int i = 0; i < cnt.Length; i++) if (cnt[i] != 0) n++;
            w.Write(n);
            if (HasMap) for (int i = 0; i < cnt.Length; i++) if (cnt[i] != 0) { w.Write(i); w.Write(sum[i]); w.Write(cnt[i]); w.Write(mean[i]); }
        }
        public void LoadState(System.IO.BinaryReader r)
        {
            Reset();
            Size = r.ReadInt32(); bool has = r.ReadBoolean(); OriginX = r.ReadDouble(); OriginY = r.ReadDouble(); X = r.ReadDouble(); Y = r.ReadDouble(); Yaw = r.ReadDouble(); Fixes = r.ReadInt32(); Misses = r.ReadInt32();
            PicX0 = r.ReadDouble(); PicY0 = r.ReadDouble(); pieceNo = r.ReadInt32(); BandLength = r.ReadDouble();
            int nb = r.ReadInt32(); for (int i = 0; i < nb; i++) { bandX.Add(r.ReadSingle()); bandY.Add(r.ReadSingle()); bandPiece.Add(r.ReadInt32()); }
            int n = r.ReadInt32();
            if (has) { sum = Take(0); cnt = Take(0); mean = Take(float.NaN); HasMap = true; }
            for (int k = 0; k < n; k++) { int i = r.ReadInt32(); sum[i] = r.ReadSingle(); cnt[i] = r.ReadSingle(); mean[i] = r.ReadSingle(); }
            // (2026-12-23) The spill is not in the state: a page that had moved its window may have lost its beginning.
            CutShort = has && (OriginX != -Size / 2.0 || OriginY != -Size / 2.0);
        }

        // (2026-12-23) A left page's map dropped (TrailMission.LeftSpillMaxTiles): the band stays, the page is cut short.
        internal void DropMap() { if (HasMap || spill == null) return; spill = null; spillKey = long.MinValue; spillTile = null; CutShort = true; Version++; }

        // Leaves the page: its arrays go back to the pool; the band stays, and the map (the window's known pixels put into
        // the spill, which then holds the whole level as bytes; see the spill above).
        public void Release()
        {
            if (!HasMap) return;
            int ox = (int)OriginX, oy = (int)OriginY;
            for (int y = 0; y < Size; y++) for (int x = 0; x < Size; x++) { float m = mean[y * Size + x]; if (!float.IsNaN(m)) SpillPut(x + ox, y + oy, Enc(m), SpillMaxTiles + WindowTiles); }
            Give(sum); Give(cnt); Give(mean); sum = null; cnt = null; mean = null; HasMap = false;
        }

        // (2026-12-22, plan 56b: the tile atlas) The level's map for learning its tiles: the band's box plus LevelMargin map
        // px, as bytes (mean x 4 + 1; 0 unknown), in the level's frame. (2026-12-23) From the window and the spill, so the
        // whole level, not only the window's 2048 px; at most MaxLevelSide a side (the band's start kept; past that the
        // picture is LevelCut, and the spill goes on).
        public int LevelMargin = 120;
        public int MaxLevelSide = 6144;
        public bool LevelCut { get; private set; }   // the level's picture was cut to MaxLevelSide (the map itself is whole)
        public long StartedMs;               // when the page began (Unix ms), to pair it with the level the log names
        public int LevelNo;                  // the mission's level (a fresh page after a long loss keeps its level's number)

        byte[] LevelBytes(out int x0, out int y0, out int w, out int h)
        {
            x0 = y0 = w = h = 0;
            if (!HasMap && spill == null) return null;
            var pts = BandPoints(); double bx0 = double.MaxValue, by0 = double.MaxValue, bx1 = double.MinValue, by1 = double.MinValue;
            for (int i = 0; i + 1 < pts.Length; i += 2) { if (float.IsNaN(pts[i])) continue; bx0 = Math.Min(bx0, pts[i]); bx1 = Math.Max(bx1, pts[i]); by0 = Math.Min(by0, pts[i + 1]); by1 = Math.Max(by1, pts[i + 1]); }
            if (bx1 < bx0) return null;
            int ax = (int)Math.Floor(bx0 - LevelMargin), ay = (int)Math.Floor(by0 - LevelMargin);
            int cx = (int)Math.Ceiling(bx1 + LevelMargin), cy = (int)Math.Ceiling(by1 + LevelMargin);
            if (cx - ax + 1 > MaxLevelSide || cy - ay + 1 > MaxLevelSide)
            {
                LevelCut = true;   // the picture only: the spill goes on (CutShort is the spill's own limit)
                int sx = (int)Math.Round((double)bandX[0]), sy = (int)Math.Round((double)bandY[0]);
                if (cx - ax + 1 > MaxLevelSide) { ax = Math.Max(ax, Math.Min(sx - MaxLevelSide / 2, cx - MaxLevelSide + 1)); cx = ax + MaxLevelSide - 1; }
                if (cy - ay + 1 > MaxLevelSide) { ay = Math.Max(ay, Math.Min(sy - MaxLevelSide / 2, cy - MaxLevelSide + 1)); cy = ay + MaxLevelSide - 1; }
            }
            w = cx - ax + 1; h = cy - ay + 1; x0 = ax; y0 = ay;
            return Compose(ax, ay, w, h);
        }

        // The level's map for learning (grey: the bytes above), its top left in the level's frame; null when nothing is kept.
        public Bitmap LevelPicture(out int x0, out int y0)
        {
            int w, h; var b = LevelBytes(out x0, out y0, out w, out h); if (b == null) return null;
            // 8-bit grey (a palette of the 256 greys): a third of 24-bit RGB with the same three bytes, nothing lost.
            var bmp = new Bitmap(w, h, PixelFormat.Format8bppIndexed);
            var pal = bmp.Palette; for (int i = 0; i < 256; i++) pal.Entries[i] = Color.FromArgb(i, i, i); bmp.Palette = pal;
            var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format8bppIndexed);
            var px = new byte[d.Stride * h];
            for (int y = 0; y < h; y++) Buffer.BlockCopy(b, y * w, px, y * d.Stride, w);
            Marshal.Copy(px, 0, d.Scan0, px.Length); bmp.UnlockBits(d);
            return bmp;
        }

        // Adds the crop's local contrast (every unmasked pixel in the ring) at a pose.
        void Splat(Points p, double px0, double py0, double yawDeg)
        {
            Version++;
            double a = yawDeg * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
            float keep = (float)((KeepCount - 1.0) / KeepCount);
            double r2o = p.R * p.R, r2i = InnerRadius * InnerRadius;
            double bx = px0 - OriginX + 0.5, by = py0 - OriginY + 0.5;
            for (int y = 0; y < p.H; y++) for (int x = 0; x < p.W; x++)
            {
                int i = y * p.W + x; if (!p.Ok[i]) continue;
                double dx = x - p.Ax, dy = y - p.Ay, d2 = dx * dx + dy * dy; if (d2 < r2i || d2 > r2o) continue;
                double fx = bx + c * dx - s * dy, fy = by + s * dx + c * dy;
                if (fx < 0 || fy < 0) continue;
                int mx = (int)fx, my = (int)fy;
                if (mx >= Size || my >= Size) continue;
                int j = my * Size + mx;
                if (cnt[j] >= KeepCount) { sum[j] *= keep; cnt[j] *= keep; }
                sum[j] += Mode == 2 ? p.Hp[i] : p.Lc[i]; cnt[j] += 1; mean[j] = sum[j] / cnt[j];
            }
        }

        // Correlation of the points (every every-th) with the map, the arrow at map pixel (bx, by) of the window and
        // the points' offsets already turned and rounded (ox, oy); coverage out.
        double ScoreAt(float[] v, int count, int[] ox, int[] oy, int bx, int by, int every, out double coverage)
        {
            double sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0; int n = 0, tried = 0;
            int size = Size; float[] mm = mean;
            for (int k = 0; k < count; k += every)
            {
                tried++;
                int x = bx + ox[k], y = by + oy[k];
                if ((uint)x >= (uint)size || (uint)y >= (uint)size) continue;
                float m = mm[y * size + x];
                if (float.IsNaN(m)) continue;   // nothing known there
                double va = v[k];
                sa += va; sb += m; saa += va * va; sbb += m * m; sab += va * m; n++;
            }
            coverage = tried > 0 ? (double)n / tried : 0;
            if (n < 12) return -1;
            double cov = sab - sa * sb / n, da = saa - sa * sa / n, db = sbb - sb * sb / n;
            if (da <= 1e-6 || db <= 1e-6) return -1;
            return cov / Math.Sqrt(da * db);
        }

        void Rotate(Points p, double yawDeg, int[] ox, int[] oy)
        {
            double a = yawDeg * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
            for (int k = 0; k < p.Count; k++)
            {
                ox[k] = (int)Math.Floor(c * p.Dx[k] - s * p.Dy[k] + 0.5); oy[k] = (int)Math.Floor(s * p.Dx[k] + c * p.Dy[k] + 0.5);
            }
        }

        // ---- one crop ----------------------------------------------------------------------------------------------
        // predDx/predDy/predYaw: how far the pose is expected to have moved since the last fix (0 when unknown).
        // wide: search a wider range (after a gap, a big turn, or a run of misses).
        public TrailFix Locate(Points p, double predDx, double predDy, double predYaw, bool wide)
        {
            return Locate(p, predDx, predDy, predYaw, wide ? WideYawRange : YawRange, wide ? WideShiftRange : ShiftRange);
        }

        // yawRange 180 or more: the whole circle (a camera flick can turn the map any amount between two crops).
        // Positions are whole map pixels (1 map pixel = Step crop pixels); yaw is found to a quarter of YawStep.
        public TrailFix Locate(Points p, double predDx, double predDy, double predYaw, double yawRange, double shiftRange)
        {
            if (Mode == 2) return Locate2(p, predDx, predDy, predYaw, yawRange, shiftRange);
            var sw = System.Diagnostics.Stopwatch.StartNew();
            var f = new TrailFix { Points = p.Count };
            if (p.Count < 30) { f.Why = "too few map points (map hidden?)"; Misses++; f.Ms = sw.Elapsed.TotalMilliseconds; return f; }
            if (!HasMap)
            {
                StartMap(); X = 0; Y = 0; Yaw = 0;
                Splat(p, X, Y, Yaw);
                f.Ok = true; f.First = true; f.Score = 1; f.Coverage = 1; f.Lead = 1; Fixes++;
                f.Ms = sw.Elapsed.TotalMilliseconds; return f;
            }
            double yr = Math.Min(180 - YawStep / 2, yawRange);
            int sr = (int)Math.Round(shiftRange);
            double cyaw = Yaw + predYaw;
            int bx0 = (int)Math.Round(X + predDx - OriginX), by0 = (int)Math.Round(Y + predDy - OriginY);
            var ox = new int[p.Count]; var oy = new int[p.Count];
            int everyC = Math.Max(1, p.Count / CoarsePoints), everyF = Math.Max(1, p.Count / FinePoints);
            int sstep = (int)Math.Max(ShiftStep, Math.Round(sr / 13.0));
            // Coarse: about CoarsePoints of the points over the whole range.
            var cand = candBuf; cand.Clear(); candN = 0;   // score, yaw, bx, by, coverage
            for (double dyaw = -yr; dyaw <= yr + 1e-9; dyaw += YawStep)
            {
                Rotate(p, cyaw + dyaw, ox, oy);
                for (int ty = -sr; ty <= sr; ty += sstep) for (int tx = -sr; tx <= sr; tx += sstep)
                {
                    double cov; double sc = ScoreAt(p.V, p.Count, ox, oy, bx0 + tx, by0 + ty, everyC, out cov);
                    if (cov < MinCoverage * 0.8) continue;
                    cand.Add(NewCand(sc, cyaw + dyaw, bx0 + tx, by0 + ty, cov));
                }
            }
            PhaseMs[0] = sw.Elapsed.TotalMilliseconds;
            if (cand.Count == 0) { f.Why = "no known map near the prediction"; Misses++; f.Ms = sw.Elapsed.TotalMilliseconds; return f; }
            cand.Sort((a, b) => b[0].CompareTo(a[0]));
            // The best one clearly elsewhere (for the lead).
            var top = cand[0]; double second = -1;
            foreach (var c in cand)
            {
                double dd = Math.Sqrt((c[2] - top[2]) * (c[2] - top[2]) + (c[3] - top[3]) * (c[3] - top[3]));
                if (dd > 3 * sstep || Math.Abs(c[1] - top[1]) > 3 * YawStep) { second = c[0]; break; }
            }
            // Fine: the best three coarse poses, about FinePoints of the points, one map pixel and a quarter step of yaw.
            double best = -2, bYaw = 0, bCov = 0; int bX = 0, bY = 0;
            for (int ci = 0; ci < Math.Min(3, cand.Count); ci++)
            {
                var c = cand[ci];
                for (double dyaw = -YawStep; dyaw <= YawStep + 1e-9; dyaw += YawStep / 4)
                {
                    Rotate(p, c[1] + dyaw, ox, oy);
                    for (int ty = -sstep; ty <= sstep; ty++) for (int tx = -sstep; tx <= sstep; tx++)
                    {
                        int px = (int)c[2] + tx, py = (int)c[3] + ty;
                        double cov; double sc = ScoreAt(p.V, p.Count, ox, oy, px, py, everyF, out cov);
                        if (cov < MinCoverage * 0.8) continue;
                        if (sc > best) { best = sc; bYaw = c[1] + dyaw; bX = px; bY = py; bCov = cov; }
                    }
                }
            }
            PhaseMs[1] = sw.Elapsed.TotalMilliseconds;
            f.Score = best; f.Coverage = bCov; f.Lead = second < -0.5 ? top[0] : top[0] - second;   // both coarse scores (same points)
            f.X = bX + OriginX; f.Y = bY + OriginY; f.Yaw = bYaw;
            if (best < MinScore) f.Why = string.Format("weak match ({0:F2})", best);
            else if (bCov < MinCoverage) f.Why = string.Format("little known map ({0:F2})", bCov);
            else if (f.Lead < MinLead) f.Why = string.Format("two places match alike (lead {0:F3})", f.Lead);
            else
            {
                f.Ok = true; X = f.X; Y = f.Y; Yaw = ((bYaw % 360) + 540) % 360 - 180; Fixes++;
                Recentre();
                Splat(p, X, Y, Yaw);
            }
            if (!f.Ok) Misses++;
            f.Ms = sw.Elapsed.TotalMilliseconds;
            return f;
        }


        // ---- mode 2: the map's outline features looked up in the crop (the method that worked live in the lounge) ----
        // Features: stitched-map cells near the predicted place whose mean high-pass is at least FeatMin (the strongest per
        // Cell x Cell block). A pose (place, yaw) puts each feature at a crop pixel; its score is the mean high-pass of the
        // crop there, over the crop's own mean high-pass in the ring (Ratio). The scene behind the overlay changes from
        // crop to crop, so it averages out of the stitched map and only the map's outlines stay features.
        int[] fx, fy;
        int GatherFeatures(int cx, int cy, int radius, int minCount)
        {
            var lx = new List<int>(); var ly = new List<int>();
            int c = Math.Max(1, Cell);
            for (int by = cy - radius; by <= cy + radius; by += c) for (int bx = cx - radius; bx <= cx + radius; bx += c)
            {
                int bi = -1; float bv = (float)FeatMin;
                for (int y = by; y < by + c; y++) for (int x = bx; x < bx + c; x++)
                {
                    if ((uint)x >= (uint)Size || (uint)y >= (uint)Size) continue;
                    int j = y * Size + x; if (cnt[j] < minCount) continue;
                    double ddx = x - cx, ddy = y - cy; if (ddx * ddx + ddy * ddy > (double)radius * radius) continue;
                    if (mean[j] > bv) { bv = mean[j]; bi = j; }
                }
                if (bi >= 0) { lx.Add(bi % Size - cx); ly.Add(bi / Size - cy); }
            }
            fx = lx.ToArray(); fy = ly.ToArray();
            return fx.Length;
        }

        // Mean crop high-pass under the features turned by yaw (offsets gx, gy from the arrow) shifted by (sx, sy).
        static double ScoreHp(float[] hp, Points p, int[] gx, int[] gy, int n, int sx, int sy, int every, out double coverage)
        {
            double s = 0; int m = 0, tried = 0; int ax = (int)Math.Round(p.Ax) + sx, ay = (int)Math.Round(p.Ay) + sy;
            int w = p.W, h = p.H;
            for (int k = 0; k < n; k += every)
            {
                tried++;
                int x = ax + gx[k], y = ay + gy[k];
                if ((uint)x >= (uint)w || (uint)y >= (uint)h) continue;
                float v = hp[y * w + x]; if (v < 0) continue;
                s += v; m++;
            }
            coverage = tried > 0 ? (double)m / tried : 0;
            return m >= 12 ? s / m : 0;
        }

        // (2026-12-19, in-game cost) ScoreHp for a whole grid of shifts at once (sx0 + i * st, sy0 + j * st; i, j < ns): the
        // points outer and the shifts inner, so the crop is read along its rows. Each shift adds the same values in the same
        // order as ScoreHp, so every score and coverage is the very same number (the tuning set replays byte for byte).
        double[] gridS = new double[0]; int[] gridM = new int[0];
        // The line strength with masked pixels as 0, and 1 for an unmasked pixel, 0 for a masked one: the scan then adds
        // without a test (adding 0 leaves a sum the very same number).
        static void Split(float[] hp, ref float[] z, ref byte[] kk)
        {
            if (z == null || z.Length != hp.Length) z = new float[hp.Length];
            if (kk == null || kk.Length != hp.Length) kk = new byte[hp.Length];
            for (int i = 0; i < hp.Length; i++) { float v = hp[i]; bool ok = v >= 0; z[i] = ok ? v : 0f; kk[i] = ok ? (byte)1 : (byte)0; }
        }
        int ScoreGrid(float[] hp, Points p, int[] gx, int[] gy, int n, int sx0, int sy0, int st, int ns, int every)
        {
            float[] z; byte[] kk;
            if (hp == p.HpD) { if (!p.ZDOk) { Split(hp, ref p.ZD, ref p.KD); p.ZDOk = true; } z = p.ZD; kk = p.KD; }
            else { if (!p.ZOk) { Split(hp, ref p.Z, ref p.K); p.ZOk = true; } z = p.Z; kk = p.K; }
            int cells = ns * ns; if (gridS.Length < cells) { gridS = new double[cells]; gridM = new int[cells]; }
            var S = gridS; var Mc = gridM; Array.Clear(S, 0, cells); Array.Clear(Mc, 0, cells);
            int w = p.W, h = p.H, ax = (int)Math.Round(p.Ax) + sx0, ay = (int)Math.Round(p.Ay) + sy0, tried = 0;
            for (int k = 0; k < n; k += every)
            {
                tried++;
                int x0 = ax + gx[k], y0 = ay + gy[k];
                // the shifts i whose x falls in the crop: 0 <= x0 + i * st < w
                int i0 = x0 >= 0 ? 0 : (-x0 + st - 1) / st, i1 = x0 >= w ? -1 : Math.Min(ns - 1, (w - 1 - x0) / st);
                if (i0 > i1) continue;
                for (int j = 0; j < ns; j++)
                {
                    int y = y0 + j * st; if ((uint)y >= (uint)h) continue;
                    int row = y * w + x0, c = j * ns;
                    for (int i = i0, q = row + i0 * st; i <= i1; i++, q += st) { S[c + i] += z[q]; Mc[c + i] += kk[q]; }
                }
            }
            return tried;
        }
        static double GridScore(double s, int m, int tried, out double coverage) { coverage = tried > 0 ? (double)m / tried : 0; return m >= 12 ? s / m : 0; }

        TrailFix Locate2(Points p, double predDx, double predDy, double predYaw, double yawRange, double shiftRange)
        {
            var sw = System.Diagnostics.Stopwatch.StartNew();
            var f = new TrailFix { Points = p.Count };
            // The crop's own mean high-pass in the ring (what a pose that lays the features on nothing would score).
            double base0 = 0; int bn = 0;
            {
                double r2o = p.R * p.R, r2i = InnerRadius * InnerRadius;
                for (int y = 0; y < p.H; y += 2) for (int x = 0; x < p.W; x += 2)
                {
                    float v = p.Hp[y * p.W + x]; if (v < 0) continue;
                    double dx = x - p.Ax, dy = y - p.Ay, d2 = dx * dx + dy * dy; if (d2 < r2i || d2 > r2o) continue;
                    base0 += v; bn++;
                }
                base0 = bn > 0 ? base0 / bn : 0;
            }
            if (bn < 200) { f.Why = "the crop is mostly covered (map hidden?)"; Misses++; f.Ms = sw.Elapsed.TotalMilliseconds; return f; }
            if (p.Count < 30) { f.Why = "too few map points (map hidden?)"; Misses++; f.Ms = sw.Elapsed.TotalMilliseconds; return f; }
            if (!HasMap)
            {
                if (base0 < SeedLineMin) { f.Why = "no map lines to start the map from (map hidden?)"; f.Hidden = true; Misses++; f.Ms = sw.Elapsed.TotalMilliseconds; return f; }
                if (p.ArrowPx < SeedArrowMin) { f.Why = "no arrow to start the map from (map hidden?)"; f.Hidden = true; Misses++; f.Ms = sw.Elapsed.TotalMilliseconds; return f; }
                StartMap(); X = 0; Y = 0; Yaw = 0;
                Splat(p, X, Y, Yaw);
                f.Ok = true; f.First = true; f.Score = 1; f.Coverage = 1; f.Lead = 1; Fixes++;
                f.Ms = sw.Elapsed.TotalMilliseconds; return f;
            }
            double yr = Math.Min(180 - YawStep / 2, yawRange);
            int sr = (int)Math.Round(shiftRange);
            double cyaw = Yaw + predYaw;
            int cx = (int)Math.Round(X + predDx - OriginX), cy = (int)Math.Round(Y + predDy - OriginY);
            int nf = GatherFeatures(cx, cy, (int)Math.Round(p.R), Math.Min(3, Fixes));
            if (nf < 25) { f.Why = "too few map outlines known here"; Misses++; f.Ms = sw.Elapsed.TotalMilliseconds; return f; }
            int everyC = Math.Max(1, nf / CoarsePoints), everyF = Math.Max(1, nf / FinePoints);
            int sstep = (int)Math.Max(ShiftStep, Math.Round(sr / 13.0));
            var gx = new int[nf]; var gy = new int[nf];
            // A feature at map offset q from the predicted place shows at crop offset R(-yaw)(q - t) from the arrow, t the
            // place's shift; searched as a crop shift s = R(-yaw) t, then turned back.
            // Coarse: every YawStep and sstep over the whole range; with CoarseDilate, twice those steps on the crop's
            // high-pass spread to its 3 x 3 neighbours (a pose a little off still scores), then a middle stage.
            bool dil = CoarseDilate;
            float[] hpC = p.Hp;
            if (dil) { if (p.HpD == null) p.HpD = Dilate(p.Hp, p.W, p.H, p.DBuf); hpC = p.HpD; }
            double ystC = dil ? 2 * YawStep : YawStep; int sstC = dil ? 2 * sstep : sstep;
            var cand = candBuf; cand.Clear(); candN = 0;   // score, yaw, sx, sy, coverage
            int ns = 0; for (int t = -sr; t <= sr; t += sstC) ns++;   // shifts -sr, -sr + sstC, ... up to sr
            for (double dyaw = -yr; dyaw <= yr + 1e-9; dyaw += ystC)
            {
                TurnFeatures(-(cyaw + dyaw), gx, gy, everyC);
                int tr0 = ScoreGrid(hpC, p, gx, gy, nf, -sr, -sr, sstC, ns, everyC);
                for (int j = 0; j < ns; j++) for (int i = 0; i < ns; i++)
                {
                    int tx = -sr + i * sstC, ty = -sr + j * sstC;
                    double cov; double sc = GridScore(gridS[j * ns + i], gridM[j * ns + i], tr0, out cov);
                    if (cov < MinCoverage * 0.8) continue;
                    cand.Add(NewCand(sc, cyaw + dyaw, tx, ty, cov));
                }
            }
            PhaseMs[0] = sw.Elapsed.TotalMilliseconds;
            if (cand.Count == 0) { f.Why = "no known map near the prediction"; Misses++; f.Ms = sw.Elapsed.TotalMilliseconds; return f; }
            // (2026-12-19, in-game cost) Only the best three candidates and the best score clearly away from the best are
            // used. When the best four scores all differ, those three come first in that order however the list is sorted,
            // and the first candidate clearly away in score order has the highest score of those away: both are found in one
            // pass. A tie among the best four keeps the full sort (its order of equal scores is the sort's own).
            List<double[]> seeds; double[] top; double second = 0;
            double[] t1 = null, t2 = null, t3 = null, t4 = null;
            foreach (var c in cand)
            {
                double v = c[0];
                if (t1 == null || v > t1[0]) { t4 = t3; t3 = t2; t2 = t1; t1 = c; }
                else if (t2 == null || v > t2[0]) { t4 = t3; t3 = t2; t2 = c; }
                else if (t3 == null || v > t3[0]) { t4 = t3; t3 = c; }
                else if (t4 == null || v > t4[0]) t4 = c;
            }
            bool distinct = (t2 == null || t1[0] > t2[0]) && (t3 == null || t2[0] > t3[0]) && (t4 == null || t3[0] > t4[0]);
            if (distinct)
            {
                top = t1; bool any = false; double far = 0;
                foreach (var c in cand)
                {
                    double dd = Math.Sqrt((c[2] - top[2]) * (c[2] - top[2]) + (c[3] - top[3]) * (c[3] - top[3]));
                    if ((dd > 3 * sstC || Math.Abs(c[1] - top[1]) > 3 * ystC) && (!any || c[0] > far)) { far = c[0]; any = true; }
                }
                if (any) second = far;
                seeds = new List<double[]>(3); seeds.Add(t1); if (t2 != null) seeds.Add(t2); if (t3 != null) seeds.Add(t3);
            }
            else
            {
                cand.Sort((a, b) => b[0].CompareTo(a[0]));
                top = cand[0];
                foreach (var c in cand)
                {
                    double dd = Math.Sqrt((c[2] - top[2]) * (c[2] - top[2]) + (c[3] - top[3]) * (c[3] - top[3]));
                    if (dd > 3 * sstC || Math.Abs(c[1] - top[1]) > 3 * ystC) { second = c[0]; break; }
                }
                seeds = cand.GetRange(0, Math.Min(3, cand.Count));
            }
            if (dil)
            {
                // Middle: each of the best three, a step of yaw either way by half steps and sstep either way by 1, on the
                // plain high-pass with the coarse points; the best of them goes on to the fine stage.
                var mids = new List<double[]>();
                foreach (var c in seeds)
                {
                    double mb = -1; double[] mc = null;
                    for (double dyaw = -YawStep; dyaw <= YawStep + 1e-9; dyaw += YawStep / 2)
                    {
                        TurnFeatures(-(c[1] + dyaw), gx, gy, everyC);
                        int nm = 2 * sstep + 1, trm = ScoreGrid(p.Hp, p, gx, gy, nf, (int)c[2] - sstep, (int)c[3] - sstep, 1, nm, everyC);
                        for (int ty = -sstep; ty <= sstep; ty++) for (int tx = -sstep; tx <= sstep; tx++)
                        {
                            double cov; double sc = GridScore(gridS[(ty + sstep) * nm + tx + sstep], gridM[(ty + sstep) * nm + tx + sstep], trm, out cov);
                            if (cov < MinCoverage * 0.8) continue;
                            if (sc > mb) { mb = sc; mc = new double[] { sc, c[1] + dyaw, c[2] + tx, c[3] + ty, cov }; }
                        }
                    }
                    if (mc != null) mids.Add(mc);
                }
                if (mids.Count > 0) { mids.Sort((a, b) => b[0].CompareTo(a[0])); seeds = mids.GetRange(0, 1); }
            }
            double best = -1, bYaw = 0, bCov = 0; int bsx = 0, bsy = 0;
            double fy = dil ? YawStep / 2 : YawStep; int fs = dil ? 1 : sstep;
            foreach (var c in seeds)
            {
                for (double dyaw = -fy; dyaw <= fy + 1e-9; dyaw += YawStep / 4)
                {
                    TurnFeatures(-(c[1] + dyaw), gx, gy);
                    for (int ty = -fs; ty <= fs; ty++) for (int tx = -fs; tx <= fs; tx++)
                    {
                        int sx = (int)c[2] + tx, sy = (int)c[3] + ty;
                        double cov; double sc = ScoreHp(p.Hp, p, gx, gy, nf, sx, sy, everyF, out cov);
                        if (cov < MinCoverage * 0.8) continue;
                        if (sc > best) { best = sc; bYaw = c[1] + dyaw; bsx = sx; bsy = sy; bCov = cov; }
                    }
                }
            }
            PhaseMs[1] = sw.Elapsed.TotalMilliseconds;
            // The place: the crop shift turned back into the map's frame (the arrow moved by -t on the map).
            double ang = bYaw * Math.PI / 180, ca = Math.Cos(ang), sa = Math.Sin(ang);
            double tX = ca * bsx - sa * bsy, tY = sa * bsx + ca * bsy;
            f.X = cx + OriginX - tX; f.Y = cy + OriginY - tY; f.Yaw = bYaw;
            f.Score = base0 > 0 ? best / base0 : 0; f.Strength = best; f.Coverage = bCov; f.Lead = top[0] > 0 ? (top[0] - second) / top[0] : 0;
            f.Wide = yawRange >= 90;
            f.Why = Refuse(f.Score, best, bCov, f.Lead, f.Wide) ?? "";
            if (f.Why == "" && Probe) f.Ok = true;     // Relocate: only looking, nothing kept
            else if (f.Why == "")
            {
                f.Ok = true; X = f.X; Y = f.Y; Yaw = ((bYaw % 360) + 540) % 360 - 180; Fixes++;
                Recentre();
                Splat(p, X, Y, Yaw);
            }
            if (!f.Ok && !Probe) Misses++;
            f.Ms = sw.Elapsed.TotalMilliseconds;
            return f;
        }

        // The bars a mode 2 match must clear: why it is refused, or null when it is a fix. Ratio: the line strength under
        // the features over the crop's mean; strength: that line strength; coverage: the share of features on the crop's
        // unmasked pixels; lead: how far the best pose beats the best one clearly elsewhere; wide: a whole-circle search.
        public string Refuse(double ratio, double strength, double coverage, double lead, bool wide)
        {
            if (ratio < MinRatio) return string.Format("weak match (ratio {0:F2})", ratio);
            if (strength < MinStrength && !(FaintStrength > 0 && strength >= FaintStrength && ratio >= FaintRatio && coverage >= FaintCoverage && lead >= FaintLead)) return string.Format("faint map (line strength {0:F1})", strength);
            if (coverage < MinCoverage && !(ThinCoverage > 0 && coverage >= ThinCoverage && ratio >= ThinRatio && lead >= ThinLead && strength >= ThinStrength)) return string.Format("little known map ({0:F2})", coverage);
            if (lead < MinLead) return string.Format("two places match alike (lead {0:F3})", lead);
            if (Gate && wide && (ratio < WideRatio || lead < WideLead)) return string.Format("a far match, not sure enough (ratio {0:F2}, lead {1:F3})", ratio, lead);
            return null;
        }

        bool Probe;
        public int RelocPoints = 100;

        // Finding this map again after a loss: whole-circle searches centred on a grid of places within radius map
        // pixels of the last pose (each covering WideShiftRange around its centre). The best is taken when its ratio and
        // lead clear minRatio and minLead; then it is a fix like any other. A miss keeps the pose.
        public TrailFix Relocate(Points p, double radius, double minRatio, double minLead)
        {
            var sw = System.Diagnostics.Stopwatch.StartNew();
            if (!HasMap) return new TrailFix { Why = "no map to find" };
            double x0 = X, y0 = Y, yaw0 = Yaw, step = 2 * WideShiftRange; TrailFix best = null; int cp = CoarsePoints;
            Probe = true; CoarsePoints = Math.Min(cp, RelocPoints);   // many places to try: fewer points each
            try
            {
                int n = (int)Math.Ceiling(radius / step);
                for (int j = -n; j <= n; j++) for (int i = -n; i <= n; i++)
                {
                    double ox = i * step, oy = j * step; if (ox * ox + oy * oy > (radius + step / 2) * (radius + step / 2)) continue;
                    X = x0 + ox; Y = y0 + oy; Yaw = yaw0;
                    var f = Locate2(p, 0, 0, 0, 180, WideShiftRange);
                    if (f.Coverage >= MinCoverage && (best == null || f.Score > best.Score)) best = f;
                }
            }
            finally { Probe = false; X = x0; Y = y0; Yaw = yaw0; CoarsePoints = cp; }
            if (best == null) return new TrailFix { Why = "no known map near the last place", Ms = sw.Elapsed.TotalMilliseconds };
            best.Ok = false; best.Wide = true; best.Ms = sw.Elapsed.TotalMilliseconds;
            if (best.Score < minRatio || best.Lead < minLead) { best.Why = string.Format("not found again (ratio {0:F2}, lead {1:F3})", best.Score, best.Lead); return best; }
            best.Ok = true; best.Why = "";
            X = best.X; Y = best.Y; Yaw = ((best.Yaw % 360) + 540) % 360 - 180; Fixes++;
            Recentre();
            Splat(p, X, Y, Yaw);
            return best;
        }

        public bool CoarseDilate = false;   // the coarse search on a 3 x 3-spread picture with double steps (a wide turn search at the same cost)

        // The high-pass spread to each pixel's 3 x 3 neighbours (the largest), masked pixels staying -1.
        [ThreadStatic] static float[] dilRow;
        static float[] Dilate(float[] hp, int w, int h, float[] buf)
        {
            var o = buf != null && buf.Length == hp.Length ? buf : new float[hp.Length];
            // (2026-12-19, in-game cost) The largest of the 3 x 3 as the largest across of the largest along each row: the
            // same values (a largest is a largest in any order), a third of the reads.
            var r = dilRow; if (r == null || r.Length < hp.Length) dilRow = r = new float[hp.Length];
            for (int y = 0; y < h; y++)
            {
                int b = y * w;
                for (int x = 0; x < w; x++) { float m = hp[b + x]; if (x > 0 && hp[b + x - 1] > m) m = hp[b + x - 1]; if (x + 1 < w && hp[b + x + 1] > m) m = hp[b + x + 1]; r[b + x] = m; }
            }
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int i = y * w + x; if (hp[i] < 0) { o[i] = -1; continue; }
                float m = r[i]; if (y > 0 && r[i - w] > m) m = r[i - w]; if (y + 1 < h && r[i + w] > m) m = r[i + w];
                o[i] = m;
            }
            return o;
        }

        void TurnFeatures(double yawDeg, int[] gx, int[] gy) { TurnFeatures(yawDeg, gx, gy, 1); }
        // Only every every-th feature (the ones a search with that step reads): the same numbers for those.
        void TurnFeatures(double yawDeg, int[] gx, int[] gy, int every)
        {
            if (every > 1)
            {
                double a1 = yawDeg * Math.PI / 180, c1 = Math.Cos(a1), s1 = Math.Sin(a1);
                for (int k = 0; k < fx.Length; k += every) { gx[k] = (int)Math.Floor(c1 * fx[k] - s1 * fy[k] + 0.5); gy[k] = (int)Math.Floor(s1 * fx[k] + c1 * fy[k] + 0.5); }
                return;
            }
            double a = yawDeg * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
            for (int k = 0; k < fx.Length; k++) { gx[k] = (int)Math.Floor(c * fx[k] - s * fy[k] + 0.5); gy[k] = (int)Math.Floor(s * fx[k] + c * fy[k] + 0.5); }
        }

        // Where a point of the level's frame shows in the crop now (crop pixels), for drawing the trail on the map.
        public PointF ToCrop(double lx, double ly, double arrowX, double arrowY)
        {
            double a = -Yaw * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
            double dx = lx - X, dy = ly - Y;
            return new PointF((float)(arrowX + Step * (c * dx - s * dy)), (float)(arrowY + Step * (s * dx + c * dy)));
        }

        // ---- the whole mission's trail on this map (plan 55, phase 2): the ground covered, as pieces of points -----------
        // Points in the map's frame, one each BandStep map pixels (standing still adds nothing); a new piece after a jump
        // or a long loss. Kept in memory only, with the map.
        public double BandStep = 3;
        readonly List<float> bandX = new List<float>(), bandY = new List<float>();
        readonly List<int> bandPiece = new List<int>();
        int pieceNo;
        public int BandCount { get { return bandX.Count; } }
        public double BandLength;            // map pixels walked (the sum of the steps kept)

        public void AddBand(double x, double y, bool newPiece)
        {
            Version++;
            if (newPiece) pieceNo++;
            int n = bandX.Count;
            if (n > 0 && bandPiece[n - 1] == pieceNo)
            {
                double d = Dist(x, y, bandX[n - 1], bandY[n - 1]);
                if (d < BandStep) return;
                BandLength += d;
            }
            bandX.Add((float)x); bandY.Add((float)y); bandPiece.Add(pieceNo);
        }

        // The band as the map shows it now: offsets from the arrow in crop (screen) pixels, as x, y pairs; a pair of NaN
        // where the line breaks (a new piece, or points out of view left out). Only points within radius (crop pixels).
        public float[] BandView(double radius)
        {
            var o = new List<float>();
            double a = -Yaw * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), r = radius / Step, r2 = r * r;
            int lastPiece = -1; bool open = false;
            for (int i = 0; i < bandX.Count; i++)
            {
                double dx = bandX[i] - X, dy = bandY[i] - Y;
                bool inView = dx * dx + dy * dy <= r2;
                if (!inView || bandPiece[i] != lastPiece) { if (open) { o.Add(float.NaN); o.Add(float.NaN); } open = false; }
                lastPiece = bandPiece[i];
                if (!inView) continue;
                o.Add((float)(Step * (c * dx - s * dy))); o.Add((float)(Step * (s * dx + c * dy))); open = true;
            }
            return o.ToArray();
        }

        // The stitched map's mean high-pass at a point of the level's frame (NaN where nothing is known).
        public float MeanAt(double lx, double ly)
        {
            if (HasMap)
            {
                int x = (int)Math.Floor(lx - OriginX), y = (int)Math.Floor(ly - OriginY);
                if ((uint)x < (uint)Size && (uint)y < (uint)Size) { float m = mean[y * Size + x]; if (!float.IsNaN(m)) return m; }
            }
            byte b = SpillAt((int)Math.Floor(lx), (int)Math.Floor(ly)); return b == 0 ? float.NaN : (b - 1) / 4f;
        }

        // The whole band in the map's frame: x, y pairs, a NaN pair between pieces (for the saved picture, phase 3).
        public float[] BandPoints()
        {
            var o = new List<float>(bandX.Count * 2 + 8);
            for (int i = 0; i < bandX.Count; i++)
            {
                if (i > 0 && bandPiece[i] != bandPiece[i - 1]) { o.Add(float.NaN); o.Add(float.NaN); }
                o.Add(bandX[i]); o.Add(bandY[i]);
            }
            return o.ToArray();
        }

        static double Dist(double ax, double ay, double bx, double by) { return Math.Sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by)); }

        // The stitched map as a picture (grey: contrast; black: unknown), for looking at it and for the checks.
        public Bitmap MapPicture(double gain)
        {
            if (!HasMap) return null;
            int x0 = Size, y0 = Size, x1 = -1, y1 = -1;
            for (int y = 0; y < Size; y++) for (int x = 0; x < Size; x++) if (cnt[y * Size + x] > 0) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            if (x1 < 0) return null;
            PicX0 = x0 + OriginX; PicY0 = y0 + OriginY;
            int w = x1 - x0 + 1, h = y1 - y0 + 1;
            var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb);
            var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
            var px = new byte[d.Stride * h];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int j = (y + y0) * Size + x + x0; if (cnt[j] <= 0) continue;
                int v = (int)Math.Max(0, Math.Min(255, 128 + gain * sum[j] / cnt[j]));
                int i = y * d.Stride + x * 3; px[i] = px[i + 1] = px[i + 2] = (byte)v;
            }
            Marshal.Copy(px, 0, d.Scan0, px.Length); bmp.UnlockBits(d);
            return bmp;
        }
    }

    // A mission's trail across its levels (plan 55, phase 2): one map (a TrailMatcher) per level, each with its own band.
    // Page(mission) at each level load: a new map for the new level; the earlier levels' maps stay while the mission is
    // the same, and all go when another mission starts. In memory only.
    public class TrailMission
    {
        public string Mission { get; private set; }
        public readonly List<TrailMatcher> Pages = new List<TrailMatcher>();
        public TrailMatcher Current { get { return Pages.Count > 0 ? Pages[Pages.Count - 1] : null; } }

        // (2026-12-23) Gate: held by the reader for each look (TrailTracker) and by a save while it copies the maps, so a save
        // never reads a map the reader is changing. A save copies under it and encodes its pictures after.
        public readonly object Gate = new object();
        // Left pages keep their maps (the spill) for the mission's picture: at most LeftSpillMaxTiles 64 KB tiles (24 MB) for
        // all of them; past that the oldest left pages lose their maps (their bands stay; they are cut short).
        public int LeftSpillMaxTiles = 384;
        // Pages dropped as never got going (Reseed), by their start (ms): a save removes their saved maps, and only theirs
        // (a reader started again in the same mission has other pages; their files stay).
        public readonly List<long> Dropped = new List<long>();
        // The pages (start, ms) whose maps a save of this mission object wrote: only those of them that were dropped are removed.
        public readonly HashSet<long> Written = new HashSet<long>();

        TrailMatcher NewPage(int levelNo)
        {
            // StartedMs: the page's name in its saved files, so it must stay the same and differ from the others.
            long at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var q in Pages) if (q.StartedMs >= at) at = q.StartedMs + 1;
            foreach (var d in Dropped) if (d >= at) at = d + 1;   // also past dropped pages (a clock set back must not reuse one's name)
            var m = new TrailMatcher { LevelNo = levelNo, StartedMs = at, MissionGate = Gate };
            Pages.Add(m);
            hasLast = false;
            return m;
        }

        void LimitLeft()
        {
            int total = 0; foreach (var q in Pages) if (!q.HasMap) total += q.SpillTiles;
            for (int i = 0; i < Pages.Count && total > LeftSpillMaxTiles; i++)
                if (!Pages[i].HasMap && Pages[i].SpillTiles > 0) { total -= Pages[i].SpillTiles; Pages[i].DropMap(); }
        }

        public TrailMatcher Page(string mission)
        {
            lock (Gate)
            {
                foreach (var p in Pages) p.Release();
                if (mission != Mission) { Pages.Clear(); Dropped.Clear(); Written.Clear(); Mission = mission; MovingMs = StillMs = LostMs = 0; Looks = Fixed = 0; Reseeds = 0; levelNo = 0; }
                LimitLeft();
                return NewPage(++levelNo);
            }
        }

        // (2026-12-18, the owner: "The map trail isn't working.") Lost for long on this map: a fresh map. A mission's
        // first look comes while its arrival scene still shows (no map on the screen); a map begun from that never
        // matches the real one, and every look after it missed for the whole mission (one fix in each of his missions).
        // A page that never got going (fewer than junkFixes fixes) is replaced; a real one is kept (its band) and a new
        // page follows it, as at a level load.
        public TrailMatcher Reseed(int junkFixes)
        {
            lock (Gate)
            {
                if (Pages.Count > 0 && Current.Fixes < junkFixes) { Dropped.Add(Current.StartedMs); Current.Release(); Pages.RemoveAt(Pages.Count - 1); }
                // Only the page just left keeps its map (the tracker looks for it again for a while); older ones are released.
                for (int i = 0; i < Pages.Count - 1; i++) Pages[i].Release();
                LimitLeft();
                Reseeds++;
                return NewPage(Math.Max(1, levelNo));
            }
        }
        public int Reseeds;
        int levelNo;   // (plan 56b) the mission's levels so far

        public double Length { get { double s = 0; foreach (var p in Pages) s += p.BandLength; return s; } }

        // ---- the mission's numbers (phase 3): each look counted with the time since the one before (at most 1 s) ----
        public double MovingSpeed = 3;       // map pixels a second: slower is standing still
        public double MovingMs, StillMs, LostMs;
        public int Looks, Fixed;
        double lastX, lastY; bool hasLast;
        internal void SaveCounts(System.IO.BinaryWriter w) { w.Write(Mission ?? ""); w.Write(Reseeds); w.Write(MovingMs); w.Write(StillMs); w.Write(LostMs); w.Write(Looks); w.Write(Fixed); w.Write(lastX); w.Write(lastY); w.Write(hasLast); }
        internal void LoadCounts(System.IO.BinaryReader r)
        {
            foreach (var p in Pages) p.Release();
            Pages.Clear(); Mission = r.ReadString(); Reseeds = r.ReadInt32(); MovingMs = r.ReadDouble(); StillMs = r.ReadDouble(); LostMs = r.ReadDouble(); Looks = r.ReadInt32(); Fixed = r.ReadInt32(); lastX = r.ReadDouble(); lastY = r.ReadDouble(); hasLast = r.ReadBoolean();
        }

        public void Look(bool ok, double x, double y, double dtMs, bool newPiece)
        {
            Looks++;
            dtMs = Math.Max(0, Math.Min(1000, dtMs));
            if (!ok) { LostMs += dtMs; return; }
            Fixed++;
            if (hasLast && !newPiece && dtMs > 0)
            {
                double v = Math.Sqrt((x - lastX) * (x - lastX) + (y - lastY) * (y - lastY)) * 1000.0 / dtMs;
                if (v >= MovingSpeed) MovingMs += dtMs; else StillMs += dtMs;
            }
            else LostMs += dtMs;
            lastX = x; lastY = y; hasLast = true;
        }

        // ---- the mission's picture (phase 3): each level a panel, side by side: its stitched map as dim outlines, the
        // path over it in white, a green dot where it starts and a red one where it ends. At most maxSide pixels. ----
        public Bitmap Picture(int maxSide) { return Draw(maxSide, true, false, null); }

        // (2026-12-21, the owner: "I want a map printout available of the last mission with a toggle for traversal trail")
        // The same picture as two layers, for the big view: the map alone (smoothed, no path), and the path as points in
        // that picture's pixels, so the page draws the trail over the map or leaves it off. pathJson: { w, h, line, dot,
        // panels: [{ x, y, w, h, pieces: [[x, y, x, y, ...], ...], start: [x, y], end: [x, y] }] } (pixels, 1 decimal).
        // null (and pathJson null) when no level has a path.
        public Bitmap MapLayer(int maxSide, out string pathJson)
        {
            var sb = new System.Text.StringBuilder();
            var bmp = Draw(maxSide, false, true, sb);
            pathJson = bmp == null ? null : sb.ToString();
            return bmp;
        }

        static string Num(double v) { return Math.Round(v, 1).ToString(System.Globalization.CultureInfo.InvariantCulture); }

        // The map's grey at a point: the nearest map pixel, or (smooth) the four round it weighted by distance, the unknown
        // ones left out. NaN where nothing is known.
        static float Sample(TrailMatcher p, double lx, double ly, bool smooth)
        {
            if (!smooth) return p.MeanAt(lx, ly);
            double fx = lx - 0.5, fy = ly - 0.5; int ix = (int)Math.Floor(fx), iy = (int)Math.Floor(fy);
            double tx = fx - ix, ty = fy - iy, s = 0, wsum = 0;
            for (int dy = 0; dy < 2; dy++) for (int dx = 0; dx < 2; dx++)
            {
                float m = p.MeanAt(ix + dx + 0.5, iy + dy + 0.5); if (float.IsNaN(m)) continue;
                double wgt = (dx == 0 ? 1 - tx : tx) * (dy == 0 ? 1 - ty : ty); s += wgt * m; wsum += wgt;
            }
            return wsum > 1e-6 ? (float)(s / wsum) : float.NaN;
        }

        Bitmap Draw(int maxSide, bool drawPath, bool smooth, System.Text.StringBuilder json)
        {
            var used = new List<TrailMatcher>(); var boxes = new List<double[]>();
            const double margin = 30;
            foreach (var p in Pages)
            {
                var pts = p.BandPoints(); double x0 = double.MaxValue, y0 = double.MaxValue, x1 = double.MinValue, y1 = double.MinValue;
                for (int i = 0; i + 1 < pts.Length; i += 2) { if (float.IsNaN(pts[i])) continue; x0 = Math.Min(x0, pts[i]); x1 = Math.Max(x1, pts[i]); y0 = Math.Min(y0, pts[i + 1]); y1 = Math.Max(y1, pts[i + 1]); }
                if (x1 < x0) continue;
                used.Add(p); boxes.Add(new[] { x0 - margin, y0 - margin, x1 + margin, y1 + margin });
            }
            if (used.Count == 0) return null;
            const double gap = 8;
            double totalW = -gap, maxH = 0;
            foreach (var b in boxes) { totalW += (b[2] - b[0]) + gap; maxH = Math.Max(maxH, b[3] - b[1]); }
            double k = Math.Min(2.0, Math.Max(1, maxSide) / Math.Max(totalW, maxH));
            int w = Math.Max(1, (int)Math.Ceiling(totalW * k)), h = Math.Max(1, (int)Math.Ceiling(maxH * k));
            var bmp = new Bitmap(w, h, PixelFormat.Format24bppRgb);
            var d = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
            var px = new byte[d.Stride * h];
            for (int i = 0; i < px.Length; i += 3) { px[i] = 24; px[i + 1] = 20; px[i + 2] = 18; }
            double left = 0;
            for (int j = 0; j < used.Count; j++)
            {
                var b = boxes[j]; int pw = (int)Math.Ceiling((b[2] - b[0]) * k), ph = (int)Math.Ceiling((b[3] - b[1]) * k), ox = (int)(left * k);
                for (int y = 0; y < Math.Min(h, ph); y++) for (int x = 0; x < pw && ox + x < w; x++)
                {
                    double sx = smooth ? x + 0.5 : x, sy = smooth ? y + 0.5 : y;   // the small picture samples as it always has
                    float m = Sample(used[j], b[0] + sx / k, b[1] + sy / k, smooth); if (float.IsNaN(m)) continue;
                    int v = (int)Math.Max(30, Math.Min(150, 34 + 3.5 * m));
                    int i = y * d.Stride + (ox + x) * 3; px[i] = (byte)v; px[i + 1] = (byte)v; px[i + 2] = (byte)v;
                }
                left += (b[2] - b[0]) + gap;
            }
            Marshal.Copy(px, 0, d.Scan0, px.Length); bmp.UnlockBits(d);
            float lineW = (float)Math.Max(2, 3 * k), r = (float)Math.Max(3, 4 * k);
            if (json != null) json.Append("{\"w\":").Append(w).Append(",\"h\":").Append(h).Append(",\"line\":").Append(Num(lineW)).Append(",\"dot\":").Append(Num(r)).Append(",\"k\":").Append(Math.Round(k, 6).ToString(System.Globalization.CultureInfo.InvariantCulture)).Append(",\"panels\":[");
            using (var g = Graphics.FromImage(bmp))
            using (var pen = new Pen(Color.FromArgb(240, 244, 248), lineW) { LineJoin = LineJoin.Round, StartCap = LineCap.Round, EndCap = LineCap.Round })
            using (var start = new SolidBrush(Color.FromArgb(70, 210, 110)))
            using (var end = new SolidBrush(Color.FromArgb(235, 70, 70)))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                left = 0;
                for (int j = 0; j < used.Count; j++)
                {
                    var b = boxes[j]; var pts = used[j].BandPoints(); var run = new List<PointF>();
                    PointF? first = null, lastP = null;
                    if (json != null)
                    {
                        if (j > 0) json.Append(',');
                        json.Append("{\"x\":").Append((int)(left * k)).Append(",\"y\":0,\"w\":").Append((int)Math.Ceiling((b[2] - b[0]) * k)).Append(",\"h\":").Append((int)Math.Ceiling((b[3] - b[1]) * k))
                            // (plan 56b) For the names on hover: a picture point (px, py) of this panel is the level's map point
                            // mx + (px - x) / k, my + (py - y) / k; page: the level's place in the mission's pages.
                            .Append(",\"mx\":").Append(Num(b[0])).Append(",\"my\":").Append(Num(b[1])).Append(",\"page\":").Append(Pages.IndexOf(used[j])).Append(",\"pageMs\":").Append(used[j].StartedMs).Append(",\"pieces\":[");
                    }
                    bool firstPiece = true;
                    for (int i = 0; i <= pts.Length; i += 2)
                    {
                        bool brk = i >= pts.Length || float.IsNaN(pts[i]);
                        if (!brk)
                        {
                            var q = new PointF((float)((left + pts[i] - b[0]) * k), (float)((pts[i + 1] - b[1]) * k));
                            run.Add(q); if (first == null) first = q; lastP = q; continue;
                        }
                        if (run.Count >= 2)
                        {
                            if (drawPath) g.DrawLines(pen, run.ToArray());
                            if (json != null)
                            {
                                json.Append(firstPiece ? "[" : ",[");
                                for (int q = 0; q < run.Count; q++) json.Append(q == 0 ? "" : ",").Append(Num(run[q].X)).Append(',').Append(Num(run[q].Y));
                                json.Append(']'); firstPiece = false;
                            }
                        }
                        run.Clear();
                    }
                    if (drawPath && first != null) g.FillEllipse(start, first.Value.X - r, first.Value.Y - r, 2 * r, 2 * r);
                    if (drawPath && lastP != null) g.FillEllipse(end, lastP.Value.X - r, lastP.Value.Y - r, 2 * r, 2 * r);
                    if (json != null)
                    {
                        json.Append("],\"start\":").Append(first == null ? "null" : "[" + Num(first.Value.X) + "," + Num(first.Value.Y) + "]");
                        json.Append(",\"end\":").Append(lastP == null ? "null" : "[" + Num(lastP.Value.X) + "," + Num(lastP.Value.Y) + "]").Append('}');
                    }
                    left += (b[2] - b[0]) + gap;
                }
            }
            if (json != null) json.Append("]}");
            return bmp;
        }
    }

    // (2026-12-18, the owner: "I want you to use a process or system that doesn't depend on hoarding data, but takes
    // what's needed to improve the tracking") A look as the matcher works from it, for tuning: not the picture, only its
    // line strength per map pixel exactly as the matcher has it (-1 where masked; rounded even to 1/128, a replay drifts
    // a few points of fixes: one look near a bar goes the other way, and the map differs from there on), the
    // number of its points, the arrow's pixels and the ring. Most of the crop has no line, so it packs to about a tenth of
    // the crop picture. The search, the map, the fresh maps and the finding again replay from it exactly as from the
    // picture; the settings that make the features (Step, Ridge, RidgeK, MaskOwn, the radii) are those of TrailTracker
    // when it was kept.
    public class TrailLook
    {
        public long At; public int W, H, Count, ArrowPx; public double Ax, Ay, R;
        public float[] Hp;
        // What the look did when it was kept (the tracker's answer on the whole mission): for tuning, the look's label.
        public bool WasOk, WasNew; public double WasX, WasY, WasYaw; public int WasPage; public string WasWhy = "";

        public static TrailLook Of(TrailMatcher.Points p, long at)
        {
            var k = new TrailLook { At = at, W = p.W, H = p.H, Count = p.Count, ArrowPx = p.ArrowPx, Ax = p.Ax, Ay = p.Ay, R = p.R, Hp = (float[])p.Hp.Clone() };
            return k;
        }

        // The tracker's answer on it, as its label.
        public void Label(TrailFix f, TrailTracker t) { WasOk = f.Ok; WasX = f.X; WasY = f.Y; WasYaw = f.Yaw; WasPage = t.Trip.Reseeds; WasNew = t.NewPiece; WasWhy = f.Ok ? (f.Wide ? "wide" : "") : (f.Why ?? ""); }

        // The matcher's view of it again (mode 2: the line strength and its mask; the points themselves are not used there).
        public TrailMatcher.Points ToPoints()
        {
            int n = W * H; var hp = new float[n]; var ok = new bool[n];
            for (int i = 0; i < n; i++) { hp[i] = Hp[i]; ok[i] = Hp[i] >= 0; }
            return new TrailMatcher.Points { W = W, H = H, Ax = Ax, Ay = Ay, R = R, Count = Count, ArrowPx = ArrowPx, Hp = hp, Ok = ok, Dx = new float[0], Dy = new float[0], V = new float[0] };
        }

        public void Write(System.IO.BinaryWriter w)
        {
            w.Write(At); w.Write((short)W); w.Write((short)H); w.Write(Count); w.Write(ArrowPx); w.Write(Ax); w.Write(Ay); w.Write(R);
            w.Write(WasOk); w.Write(WasNew); w.Write(WasX); w.Write(WasY); w.Write((float)WasYaw); w.Write(WasPage); w.Write(WasWhy ?? "");
            var raw = new byte[Hp.Length * 4]; Buffer.BlockCopy(Hp, 0, raw, 0, raw.Length);
            var planes = new byte[raw.Length]; int n = Hp.Length; for (int i = 0; i < n; i++) for (int b = 0; b < 4; b++) planes[b * n + i] = raw[i * 4 + b];
            w.Write(planes);
        }
        public static TrailLook Read(System.IO.BinaryReader r)
        {
            var k = new TrailLook { At = r.ReadInt64(), W = r.ReadInt16(), H = r.ReadInt16(), Count = r.ReadInt32(), ArrowPx = r.ReadInt32(), Ax = r.ReadDouble(), Ay = r.ReadDouble(), R = r.ReadDouble() };
            k.WasOk = r.ReadBoolean(); k.WasNew = r.ReadBoolean(); k.WasX = r.ReadDouble(); k.WasY = r.ReadDouble(); k.WasYaw = r.ReadSingle(); k.WasPage = r.ReadInt32(); k.WasWhy = r.ReadString();
            int n = k.W * k.H; var planes = r.ReadBytes(n * 4); var raw = new byte[n * 4];
            for (int i = 0; i < n; i++) for (int b = 0; b < 4; b++) raw[i * 4 + b] = planes[b * n + i];
            k.Hp = new float[n]; Buffer.BlockCopy(raw, 0, k.Hp, 0, raw.Length);
            return k;
        }
    }

    // Kept looks in a file (developer tools only: the tuning set and its recorder; the reader never writes one). A clip is
    // a run of a mission's looks in order: a hard moment with the looks before it that the map is drawn from, or a
    // sample of good walking. Deflate-packed; a name and a kind (why it was kept) in the header.
    public static class TrailLookFile
    {
        const int Magic = 0x324B4C54;   // "TLK2"
        public static void Save(string path, string name, string kind, IList<TrailLook> looks) { Save(path, name, kind, looks, null); }
        // state: the tracker as it stood before the clip's first look (TrailTracker.SaveState), or null (a fresh tracker).
        public static void Save(string path, string name, string kind, IList<TrailLook> looks, byte[] state)
        {
            using (var fs = System.IO.File.Create(path))
            using (var z = new System.IO.Compression.DeflateStream(fs, System.IO.Compression.CompressionLevel.Optimal))
            using (var w = new System.IO.BinaryWriter(z))
            {
                w.Write(Magic); w.Write(name ?? ""); w.Write(kind ?? ""); w.Write(state != null ? state.Length : 0); if (state != null) w.Write(state); w.Write(looks.Count);
                foreach (var k in looks) k.Write(w);
            }
        }
        public static List<TrailLook> Load(string path, out string name, out string kind) { byte[] state; return Load(path, out name, out kind, out state); }
        public static List<TrailLook> Load(string path, out string name, out string kind, out byte[] state)
        {
            using (var fs = System.IO.File.OpenRead(path))
            using (var z = new System.IO.Compression.DeflateStream(fs, System.IO.Compression.CompressionMode.Decompress))
            using (var r = new System.IO.BinaryReader(z))
            {
                if (r.ReadInt32() != Magic) throw new System.IO.InvalidDataException("not a kept-looks file");
                name = r.ReadString(); kind = r.ReadString(); int sn = r.ReadInt32(); state = sn > 0 ? r.ReadBytes(sn) : null; int n = r.ReadInt32();
                var o = new List<TrailLook>(n); for (int i = 0; i < n; i++) o.Add(TrailLook.Read(r));
                return o;
            }
        }
    }

    // What the tuning set keeps of a mission, look by look (the recorder, and the set first made from whole recordings):
    // not the mission, only what tuning needs. Its arrival (the first ArrivalLooks: a clip from the mission's start
    // replays exactly as it went); of each Block of looks after it, the hardest few (misses, finding the map after one,
    // fresh maps, whole-circle searches), each with the tracker as it stood at the block's start (the map it was matched
    // against: it replays exactly as it went), or without the tracker the Lead looks before it to draw a map from; and now
    // and then a block of good walking, at random. The folder is kept to CapBytes and MaxAgeDays, oldest clip first,
    // so new hard looks take the place of old ones and the set stays small and current.
    public class TrailLookKeeper
    {
        public string Dir, Name = "mission";
        public int ArrivalLooks = 100, Block = 100, Lead = 40, HardPerMission = 2, GoodPerMission = 1;
        public int HardMin = 20;                 // a block this hard at least counts as hard
        public double GoodChance = 0.3, GoodMinFixed = 0.8;
        public long CapBytes = 200L << 20; public double MaxAgeDays = 14;
        public Random Rnd = new Random();
        public int Saved, Dropped;

        readonly List<TrailLook> ring = new List<TrailLook>(); readonly List<int> hard = new List<int>();
        readonly List<KeyValuePair<int, string>> hardKept = new List<KeyValuePair<int, string>>();   // hardness, file
        int seen, good; TrailLook prev;

        // How hard the tracker found a look (its label against the look before).
        public static int Hardness(TrailLook k, TrailLook prev)
        {
            int h = 0;
            if (!k.WasOk && !(k.WasWhy ?? "").StartsWith("no arrow") && !(k.WasWhy ?? "").StartsWith("the crop is mostly covered")) h += 1;
            if (prev != null && k.WasOk && !prev.WasOk) h += 2;
            if (prev != null && k.WasPage != prev.WasPage) h += 8;
            if (k.WasOk && k.WasWhy == "wide") h += 2;
            return h;
        }

        byte[] blockState;   // the tracker as it stood when the current block began

        public void Add(TrailLook k) { Add(k, null); }
        // With the tracker (after its answer on k): a kept block starts from the tracker as it stood (no lead-in), and
        // replays exactly as it went; without, from a fresh tracker after Lead looks.
        public void Add(TrailLook k, TrailTracker t)
        {
            ring.Add(k); hard.Add(Hardness(k, prev)); prev = k; seen++;
            bool blockEnd = seen >= ArrivalLooks && (seen - ArrivalLooks) % Block == 0;
            if (seen == ArrivalLooks) Save(ring.GetRange(ring.Count - ArrivalLooks, ArrivalLooks), "arrival:0", null);
            else if (seen > ArrivalLooks && (seen - ArrivalLooks) % Block == 0 && ring.Count >= Block)
            {
                int h = 0, ok = 0; for (int i = ring.Count - Block; i < ring.Count; i++) { h += hard[i]; if (ring[i].WasOk) ok++; }
                int lead = blockState != null ? 0 : Math.Min(Lead, ring.Count - Block); var clip = ring.GetRange(ring.Count - Block - lead, Block + lead);
                bool walking = ok >= GoodMinFixed * Block;   // good walking (its few misses make it no hard stretch)
                if (walking) { if (good < GoodPerMission && Rnd.NextDouble() < GoodChance) { Save(clip, "good:" + lead, blockState); good++; } }
                else if (h >= HardMin)
                {
                    int least = -1; for (int i = 0; i < hardKept.Count; i++) if (least < 0 || hardKept[i].Key < hardKept[least].Key) least = i;
                    if (hardKept.Count < HardPerMission) hardKept.Add(new KeyValuePair<int, string>(h, Save(clip, "hard:" + lead + ":" + h, blockState)));
                    else if (h > hardKept[least].Key) { Delete(hardKept[least].Value); hardKept[least] = new KeyValuePair<int, string>(h, Save(clip, "hard:" + lead + ":" + h, blockState)); }
                }
            }
            if (blockEnd) blockState = t != null ? t.SaveState() : null;
            int keep = Lead + Block; if (seen < ArrivalLooks) keep = Math.Max(keep, ArrivalLooks);
            if (ring.Count > keep) { int cut = ring.Count - keep; ring.RemoveRange(0, cut); hard.RemoveRange(0, cut); }
        }

        string Save(List<TrailLook> clip, string kind, byte[] state)
        {
            if (Dir == null) return null;
            if (!System.IO.Directory.Exists(Dir)) System.IO.Directory.CreateDirectory(Dir);
            string f = System.IO.Path.Combine(Dir, string.Format("{0}-{1}-{2}.tlk", Name, clip[0].At, kind.Split(':')[0]));
            string tmp = f + ".part"; TrailLookFile.Save(tmp, Name, kind, clip, state);
            if (System.IO.File.Exists(f)) System.IO.File.Delete(f); System.IO.File.Move(tmp, f);
            Saved++; Prune(Dir, CapBytes, MaxAgeDays);
            return f;
        }
        void Delete(string f) { try { if (f != null && System.IO.File.Exists(f)) { System.IO.File.Delete(f); Saved--; } } catch { } }

        // The folder kept small: clips older than maxAgeDays gone, then the oldest until it is under capBytes. Returns
        // how many were dropped.
        public static int Prune(string dir, long capBytes, double maxAgeDays)
        {
            if (!System.IO.Directory.Exists(dir)) return 0;
            var files = new List<System.IO.FileInfo>(new System.IO.DirectoryInfo(dir).GetFiles("*.tlk"));
            files.Sort((a, b) => a.LastWriteTimeUtc.CompareTo(b.LastWriteTimeUtc));
            long total = 0; foreach (var f in files) total += f.Length;
            int n = 0; var old = DateTime.UtcNow.AddDays(-maxAgeDays);
            foreach (var f in files)
            {
                if (f.LastWriteTimeUtc >= old && total <= capBytes) break;
                try { f.Delete(); total -= f.Length; n++; } catch { }
            }
            return n;
        }
    }

    // The tuning set replayed (developer tools): each clip from the tracker as it stood when the clip began (or a fresh
    // one, whose lead-in draws the map again and is not scored), its answers set against its labels. Px error: the past fixes of the last 10 s as the trail shows them
    // from the newest fix (screen frame), the replay's against the label's, as the overlay would draw them.
    public class TrailSetScore
    {
        public int Skipped, Clips, Looks, Scored, Fixed, LabelFixed, Same, Pairs, Within2, Within4, Over8;
        public double Ms;
        public double FixedPct { get { return 100.0 * Fixed / Math.Max(1, Scored); } }
        public double LabelPct { get { return 100.0 * LabelFixed / Math.Max(1, Scored); } }
        public double SamePct { get { return 100.0 * Same / Math.Max(1, Scored); } }
        public override string ToString()
        {
            return string.Format(System.Globalization.CultureInfo.InvariantCulture, "{0} clips, {1} looks scored: fixed {2:F1}% (labels {3:F1}%), same answer {4:F1}%; trail points vs labels <=2px {5:F0}% <=4px {6:F0}% >8px {7:F1}% (n {8}); {9:F1} ms a look{10}",
                Clips, Scored, FixedPct, LabelPct, SamePct, 100.0 * Within2 / Math.Max(1, Pairs), 100.0 * Within4 / Math.Max(1, Pairs), 100.0 * Over8 / Math.Max(1, Pairs), Pairs, Ms / Math.Max(1, Looks), Skipped > 0 ? "; " + Skipped + " looks skipped" : "");
        }
    }
    public static class TrailSetReplay
    {
        // The lead-in is the kind's second field ("hard:50").
        public static int LeadIn(string kind) { var a = (kind ?? "").Split(':'); int w; return a.Length > 1 && int.TryParse(a[1], out w) ? w : 0; }

        public static TrailSetScore Run(IEnumerable<string> files, Action<TrailTracker> setup) { return Run(files, setup, false); }
        // adaptive: looks are taken as the reader takes them (TrailTracker.GapMs from 200 ms); the others are skipped.
        public static TrailSetScore Run(IEnumerable<string> files, Action<TrailTracker> setup, bool adaptive)
        {
            var sc = new TrailSetScore();
            foreach (var f in files)
            {
                string name, kind; byte[] state; var looks = TrailLookFile.Load(f, out name, out kind, out state);
                Score(looks, LeadIn(kind), setup, sc, state, adaptive);
            }
            return sc;
        }

        public static void Score(IList<TrailLook> looks, int lead, Action<TrailTracker> setup, TrailSetScore sc, byte[] state) { Score(looks, lead, setup, sc, state, false); }
        public static void Score(IList<TrailLook> looks, int lead, Action<TrailTracker> setup, TrailSetScore sc, byte[] state, bool adaptive)
        {
            var t = new TrailTracker(); if (setup != null) setup(t);
            if (state != null) t.LoadState(state); else t.NewLevel("replay");
            sc.Clips++;
            var fx = new List<double[]>();   // replay fix: x, y, yaw, page, at, label index, new piece
            var sw = System.Diagnostics.Stopwatch.StartNew(); long due = 0;
            for (int k = 0; k < looks.Count; k++)
            {
                var lk = looks[k];
                if (adaptive && k > 0 && lk.At < due) { sc.Skipped++; continue; }
                var o = t.Look(lk); sc.Looks++;
                int extra = t.GapMs(200) - 200; due = extra > 0 ? lk.At + 200 + extra - 20 : 0;   // only a slowed gap skips looks (the set's own gaps vary)
                if (k < lead) continue;
                sc.Scored++; if (o.Ok) sc.Fixed++; if (lk.WasOk) sc.LabelFixed++; if (o.Ok == lk.WasOk) sc.Same++;
                if (!o.Ok) continue;
                var q = new double[] { o.X, o.Y, o.Yaw, t.Trip.Reseeds, lk.At, k, t.NewPiece ? 1 : 0 };
                if (lk.WasOk)
                {
                    var past = new List<double[]>();
                    for (int j = fx.Count - 1; j >= 0 && lk.At - fx[j][4] <= 10000; j--) { if (fx[j][3] != q[3] || (j + 1 < fx.Count ? fx[j + 1][6] : q[6]) > 0) break; past.Add(fx[j]); }
                    int step = Math.Max(1, past.Count / 8);
                    for (int u = 0; u < past.Count; u += step)
                    {
                        var p = past[u]; var lp = looks[(int)p[5]];
                        if (!lp.WasOk || lp.WasPage != lk.WasPage) continue;
                        double ax, ay, bx, by; Screen(p[0], p[1], q[0], q[1], q[2], out ax, out ay); Screen(lp.WasX, lp.WasY, lk.WasX, lk.WasY, lk.WasYaw, out bx, out by);
                        double e = Math.Sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by));
                        sc.Pairs++; if (e <= 2) sc.Within2++; if (e <= 4) sc.Within4++; if (e > 8) sc.Over8++;
                    }
                }
                fx.Add(q);
            }
            sc.Ms += sw.Elapsed.TotalMilliseconds;
        }
        static void Screen(double px, double py, double qx, double qy, double qyaw, out double sx, out double sy)
        {
            double a = -qyaw * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), dx = px - qx, dy = py - qy;
            sx = c * dx - s * dy; sy = s * dx + c * dy;
        }
    }

    // (2026-12-18, in-game cost) The overlay's trail drawn in one call: the mission's band (a white Percent20 hatch, wide,
    // round), then the short trail's segments, each over a dark edge, fading by age in colour and width. Exactly what the
    // overlay's PowerShell paint drew (its colours are the exact ones TrailMatcher.IsOwn leaves out of the looks), at a
    // small part of its cost: that made two pens a segment and a point object a band point on the overlay's UI thread.
    public static class TrailDraw
    {
        static double D(object o) { return Convert.ToDouble(o, System.Globalization.CultureInfo.InvariantCulture); }
        static int I(double v) { return (int)Math.Round(v); }   // PowerShell's [int]: to the nearest, halves to even

        public static void Paint(Graphics g, int width, Color back, System.Collections.IList points, float[] band, string colour, double seconds, double k)
        {
            if (points == null || points.Count < 2) return;
            g.SmoothingMode = SmoothingMode.None;
            double half = width / 2.0, span = 1000.0 * Math.Max(1, seconds);
            if (band != null && band.Length >= 4)
            {
                using (var hatch = new HatchBrush(HatchStyle.Percent20, Color.FromArgb(255, 235, 240, 245), back))
                {
                    float bw = Math.Max(8, I(26 * k));   // the old paint's [Math]::Max(8, 26 * $k) took the whole-number Max: rounded
                    using (var bpen = new Pen(Color.White, bw))
                    {
                        bpen.Brush = hatch; bpen.StartCap = LineCap.Round; bpen.EndCap = LineCap.Round; bpen.LineJoin = LineJoin.Round;
                        var run = new List<PointF>();
                        for (int i = 0; i <= band.Length; i += 2)
                        {
                            bool brk = i >= band.Length || float.IsNaN(band[i]);
                            if (!brk) { run.Add(new PointF((float)(half + band[i]), (float)(half + band[i + 1]))); continue; }
                            if (run.Count >= 2) g.DrawLines(bpen, run.ToArray());
                            else if (run.Count == 1) g.FillEllipse(hatch, (float)(run[0].X - bw / 2.0), (float)(run[0].Y - bw / 2.0), bw, bw);
                            run.Clear();
                        }
                    }
                }
            }
            double gapMax = width * 0.35;
            int[] tc = colour == "green" ? new[] { 90, 240, 110 } : colour == "yellow" ? new[] { 250, 225, 70 } : colour == "magenta" ? new[] { 240, 90, 235 } : new[] { 80, 230, 255 };
            var segs = new List<double[]>();
            for (int i = 1; i < points.Count; i++)
            {
                var a = (System.Collections.IList)points[i - 1]; var b = (System.Collections.IList)points[i];
                double ax = D(a[0]), ay = D(a[1]), bx = D(b[0]), by = D(b[1]);
                if (Math.Sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by)) > gapMax) continue;
                double fr = Math.Max(0.0, Math.Min(1.0, 1.0 - D(b[2]) / span));
                segs.Add(new[] { (double)(float)(half + ax), (double)(float)(half + ay), (double)(float)(half + bx), (double)(float)(half + by), fr });
            }
            float edgeExtra = Math.Max(2, I(2.5 * k));   // likewise: 2 at 1080 rows, as the old paint drew it
            using (var edge = new Pen(Color.FromArgb(255, 12, 20, 28), 1f))
            {
                edge.StartCap = LineCap.Round; edge.EndCap = LineCap.Round;
                foreach (var sg in segs) { edge.Width = (float)((double)Width(sg[4], k) + edgeExtra); g.DrawLine(edge, (float)sg[0], (float)sg[1], (float)sg[2], (float)sg[3]); }
            }
            using (var pen = new Pen(Color.White, 1f))
            {
                pen.StartCap = LineCap.Round; pen.EndCap = LineCap.Round;
                foreach (var sg in segs)
                {
                    double fr = sg[4], f = 0.55 + 0.45 * fr;
                    pen.Color = Color.FromArgb(255, I(tc[0] * f), I(tc[1] * f), I(tc[2] * f)); pen.Width = Width(fr, k);
                    g.DrawLine(pen, (float)sg[0], (float)sg[1], (float)sg[2], (float)sg[3]);
                }
            }
        }
        static float Width(double fr, double k) { return (float)Math.Max(2.5, (2.5 + 2.0 * fr) * k); }

        // (2026-12-19, in-game cost) The part of the window Paint can draw on for these points and band: every segment Paint
        // draws (the same gap rule) and every band point, widened by the widest pen there (half its width and 2 pixels more),
        // then out to whole 8-pixel blocks (the band's hatch repeats every 8 pixels, so a repaint of just this part lines it
        // up as a whole one does). The overlay repaints the old part and the new one together, not the whole window: the
        // pixels outside both are the see-through colour before and after. Empty when nothing is drawn.
        public static Rectangle Extent(int width, System.Collections.IList points, float[] band, double k)
        {
            if (points == null || points.Count < 2) return Rectangle.Empty;
            double half = width / 2.0, gapMax = width * 0.35;
            double x0 = double.MaxValue, y0 = double.MaxValue, x1 = double.MinValue, y1 = double.MinValue;
            double lw = (double)Width(1, k) + Math.Max(2, I(2.5 * k)), r = lw / 2 + 2;
            for (int i = 1; i < points.Count; i++)
            {
                var a = (System.Collections.IList)points[i - 1]; var b = (System.Collections.IList)points[i];
                double ax = D(a[0]), ay = D(a[1]), bx = D(b[0]), by = D(b[1]);
                if (Math.Sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by)) > gapMax) continue;
                x0 = Math.Min(x0, Math.Min(ax, bx) - r); x1 = Math.Max(x1, Math.Max(ax, bx) + r);
                y0 = Math.Min(y0, Math.Min(ay, by) - r); y1 = Math.Max(y1, Math.Max(ay, by) + r);
            }
            if (band != null && band.Length >= 4)
            {
                double rb = Math.Max(8, I(26 * k)) / 2.0 + 2;
                for (int i = 0; i + 1 < band.Length; i += 2)
                {
                    if (float.IsNaN(band[i])) continue;
                    x0 = Math.Min(x0, band[i] - rb); x1 = Math.Max(x1, band[i] + rb); y0 = Math.Min(y0, band[i + 1] - rb); y1 = Math.Max(y1, band[i + 1] + rb);
                }
            }
            if (x1 < x0) return Rectangle.Empty;
            int ix0 = Math.Max(0, (int)Math.Floor((half + x0) / 8) * 8), iy0 = Math.Max(0, (int)Math.Floor((half + y0) / 8) * 8);
            int ix1 = Math.Min(width, (int)Math.Ceiling((half + x1) / 8) * 8), iy1 = Math.Min(width, (int)Math.Ceiling((half + y1) / 8) * 8);
            if (ix1 <= ix0 || iy1 <= iy0) return Rectangle.Empty;
            return new Rectangle(ix0, iy0, ix1 - ix0, iy1 - iy0);
        }

    }

    // The reader's work for each look (2026-12-18, the owner: "The trail is showing, but it's not good. improve it"),
    // here rather than in Pantheon.Trail.psm1 so that a replay of recorded looks runs the very same steps: the matcher's
    // settings, the prediction, the pieces of the line, a fresh map after a loss, finding the lost map again, and the
    // short trail as the overlay draws it. In memory only, like the rest.
    public class TrailTracker
    {
        public readonly TrailMission Trip = new TrailMission();
        public TrailMatcher M;                   // the map being matched now (Trip.Current)
        public int Step = 2;                     // crop pixels per map pixel (2 at 1080 rows)
        public int Seconds = 10;                 // the short trail's length
        public int ReseedMs = 3000;              // lost this long on a map that got going: a fresh map
        public int JunkReseedMs = 1000;          // lost this long on a map that never got going (fewer than JunkFixes)
        public int JunkFixes = 10;
        public Action<TrailMatcher> AfterConfigure;   // for measuring: other settings on each new map
        // Finding a lost map again: every RelocEvery-th look while lost, a search around the last place that grows with
        // the time lost (RelocBase + RelocSpeed a second, at most RelocMax map pixels), for RelocForMs after the loss.
        // (2026-12-19, measured on the tuning set with its new Zariman, Perita and Infested-ship clips: every mission fixed
        // more, none of the fixes checked against the forward and backward reference passes wrong) every 3rd look after
        // 400 ms; was every 4th after 600 ms.
        public int RelocEvery = 3, RelocAfterMs = 400, RelocForMs = 90000;
        public double RelocBase = 30, RelocSpeed = 60, RelocMax = 120, RelocRatio = 2.6, RelocLead = 0.05;
        public double JumpBase = 15, JumpSpeed = 300, GapS = 2.5;   // a new piece of line: a jump faster than anyone moves, or a long gap
        // (2026-12-19) The lost map found again within JoinBase + JoinSpeed map px a second of the last fix (and within GapS):
        // the line goes on instead of a new piece (each find had begun one: the Fornax bounty broke its line 19 times a
        // minute). 40 px/s on the tuning set: breaks 12.1 -> 7.7 a minute, no wrong fix; 60 joined across wrong ones.
        public double JoinBase = 6, JoinSpeed = 40;
        // (2026-12-19) A map begun from one look is a fix only once a later look matches it: the Zariman arrival began a map
        // each second from looks with the arrow and lines but no map behind them, and each start counted as a fix.
        public bool ConfirmSeed = true;

        // State.
        readonly List<List<double[]>> pieces = new List<List<double[]>>();   // the current page's latest pieces: x, y, at
        List<double[]> piece;
        double[] last, prev;                     // the last fixes: x, y, yaw, at
        long missSince, lastLook;
        TrailMatcher lostPage; long lostAt; int lostLooks;
        public int Relocated, Looks;
        public TrailFix LastFix;
        public bool NewPiece;

        public TrailTracker() { }

        // A new level (or the first): a new map page of the mission (another mission drops the earlier ones).
        public void NewLevel(string mission)
        {
            lock (Trip.Gate) NewLevelLocked(mission);
        }
        void NewLevelLocked(string mission)
        {
            M = Trip.Page(mission); Configure(M);
            pieces.Clear(); piece = null; last = prev = null; missSince = 0; lostPage = null;
        }

        // The measured settings for the game's see-through map (recorded Fornax missions, 2026-12-18): thin bright grey
        // lines only (the map's outlines, not the scene's edges), a wide turn search (the camera turns fast), and a map
        // begun only from a look that shows the player's arrow.
        public void Configure(TrailMatcher m)
        {
            m.Step = Step; m.OuterRadius = 80; m.InnerRadius = 9; m.BlurRadius = 3; m.Cell = 4;
            m.Ridge = 2; m.RidgeK = Math.Max(2, Step); m.FeatMin = 8; m.MinRatio = 2.2; m.MinStrength = 14; m.FaintStrength = 11; m.ThinCoverage = 0.22; m.MaskOwn = true; m.ReuseBuffers = true;
            m.YawRange = 60; m.ShiftRange = 36; m.CoarseDilate = true;
            m.SeedLineMin = 1.0; m.SeedArrowMin = 20 * Step * Step / 4; m.ArrowRadius = 7 * Step;
            if (AfterConfigure != null) AfterConfigure(m);
        }

        byte[] pxBuf;   // the look's pixels, filled again each look (see TrailMatcher.ReuseBuffers)
        public TrailFix Look(Bitmap crop, long now)
        {
            int w = crop.Width, h = crop.Height;
            BitmapData d = crop.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            byte[] px; int stride = d.Stride;
            try { if (pxBuf == null || pxBuf.Length != d.Stride * h) pxBuf = new byte[d.Stride * h]; px = pxBuf; Marshal.Copy(d.Scan0, px, 0, px.Length); }
            finally { crop.UnlockBits(d); }
            return Look(px, stride, w, h, now);
        }

        public TrailFix Look(byte[] px, int stride, int w, int h, long now)
        {
            if (M == null) NewLevel(Trip.Mission ?? "");
            if (M.Step != Step) Configure(M);
            var pts = M.Prepare(px, stride, w, h, w / 2.0, h / 2.0);
            if (KeepLooks) Kept = TrailLook.Of(pts, now);
            return Look(pts, now);
        }

        // A kept look again (TrailLook: a replay of the tuning set), or one just prepared.
        public TrailFix Look(TrailLook k) { if (M == null) NewLevel(Trip.Mission ?? ""); return Look(k.ToPoints(), k.At); }

        // KeepLooks (the recorder): each look also as a TrailLook, in Kept, until the next.
        public bool KeepLooks; public TrailLook Kept;

        TrailFix Look(TrailMatcher.Points pts, long now)
        {
            lock (Trip.Gate) return LookLocked(pts, now);
        }
        TrailFix LookLocked(TrailMatcher.Points pts, long now)
        {
            Looks++;
            double pdx = 0, pdy = 0; bool wide = true;
            if (last != null)
            {
                double gap = now - last[3];
                wide = missSince > 0 || gap > 1000;
                if (prev != null && !wide) { double dt = Math.Max(1, last[3] - prev[3]); pdx = (last[0] - prev[0]) * gap / dt; pdy = (last[1] - prev[1]) * gap / dt; }
            }
            var f = M.Locate(pts, pdx, pdy, 0, wide);
            if (f.First && ConfirmSeed) { f.Ok = false; f.Why = "a map begun: a later look confirms it"; }
            // Lost: this map looked for around its last place now and then; after a fresh map, the lost one too (also
            // while the fresh one is found, so both places are of the same look when it is found again).
            if (!f.Hidden)
            {
                TrailMatcher target = null; long since = 0;
                if (lostPage != null) { target = lostPage; since = lostAt; }
                else if (!f.Ok && missSince > 0 && M.Fixes >= JunkFixes) { target = M; since = missSince; }
                // (Less often while the fresh map is found: the search costs up to a few hundred ms.)
                if (target != null && now - since >= RelocAfterMs && now - since <= RelocForMs && (++lostLooks % (f.Ok ? 3 * RelocEvery : RelocEvery)) == 0)
                {
                    double rad = Math.Min(RelocMax, RelocBase + RelocSpeed * (now - since) / 1000.0);
                    var young = f.Ok ? M : null; double yx = M.X, yy = M.Y, yyaw = M.Yaw;
                    var r = target.Relocate(pts, rad, RelocRatio, RelocLead);
                    if (r.Ok)
                    {
                        bool join = false;
                        if (JoinSpeed > 0 && target == M && last != null) { double dts = (now - last[3]) / 1000.0; join = dts <= GapS && Dist(r.X, r.Y, last[0], last[1]) <= JoinBase + JoinSpeed * dts; }
                        if (target != M) Rejoin(target, young, yx, yy, yyaw);
                        f = r; Relocated++;
                        if (join) prev = null; else { last = prev = null; piece = null; }   // a new piece from here, unless it joins on
                    }
                }
            }
            double dtLook = lastLook > 0 ? now - lastLook : 0; lastLook = now;
            NewPiece = false;
            if (f.Ok)
            {
                NewPiece = piece == null;
                if (last != null)
                {
                    double dts = (now - last[3]) / 1000.0, dd = Dist(f.X, f.Y, last[0], last[1]);
                    if (dd > JumpBase + JumpSpeed * dts || dts > GapS) NewPiece = true;
                }
                if (NewPiece) { piece = new List<double[]>(); pieces.Add(piece); }
                piece.Add(new double[] { f.X, f.Y, now });
                M.AddBand(f.X, f.Y, NewPiece);
                Trip.Look(true, f.X, f.Y, dtLook, NewPiece);
                long keepFrom = now - 1000L * (Math.Max(1, Seconds) + 2);
                while (piece.Count > 2 && piece[0][2] < keepFrom) piece.RemoveAt(0);
                while (pieces.Count > 3) pieces.RemoveAt(0);
                prev = NewPiece ? null : last;
                last = new double[] { f.X, f.Y, f.Yaw, now };
                missSince = 0; if (lostPage == null) lostLooks = 0;
                if (lostPage != null && now - lostAt > RelocForMs) { lostPage.Release(); lostPage = null; }
            }
            else
            {
                Trip.Look(false, 0, 0, dtLook, false);
                if (missSince == 0) missSince = now;
                int wait = M.Fixes < JunkFixes ? JunkReseedMs : ReseedMs;
                if (now - missSince > wait)
                {
                    // A fresh map. A map that got going is kept (its band), and looked for again for a while.
                    if (M.Fixes >= JunkFixes) { lostPage = M; lostAt = missSince; }
                    M = Trip.Reseed(JunkFixes); Configure(M);
                    pieces.Clear(); piece = null; last = prev = null; missSince = 0;
                }
            }
            // (2026-12-18, in-game cost) Standing still, or the map hidden, for a second: half as many looks (GapMs).
            if (f.Ok && last != null && prevAt.Length == 3 && Math.Abs(f.X - prevAt[0]) < StillPx && Math.Abs(f.Y - prevAt[1]) < StillPx && Math.Abs(f.Yaw - prevAt[2]) < StillYaw) { if (stillSince == 0) stillSince = now; }
            else stillSince = 0;
            if (f.Ok) prevAt = new[] { f.X, f.Y, f.Yaw };
            bool hidden = !f.Ok && (f.Hidden || (f.Why ?? "").Contains("map hidden"));
            if (hidden) { if (hiddenSince == 0) hiddenSince = now; } else hiddenSince = 0;
            lastAt = now;
            LastFix = f;
            return f;
        }

        // The lost map was found again while a fresh one was being drawn: back to it. When the fresh one also knew where the
        // player is on this same look, what it drew is laid onto the old one (the band goes on), else left out.
        void Rejoin(TrailMatcher old, TrailMatcher young, double yx, double yy, double yyaw)
        {
            int i = Trip.Pages.IndexOf(old);
            if (i < 0) return;
            float[] pts = young != null ? young.BandPoints() : null;
            while (Trip.Pages.Count > i + 1) { Trip.Pages[Trip.Pages.Count - 1].Release(); Trip.Pages.RemoveAt(Trip.Pages.Count - 1); }
            M = old; lostPage = null; pieces.Clear();
            if (pts == null) return;
            // A point q of the fresh map shows at R(-yyaw)(q - y) from the arrow; on the old map the arrow is at its pose
            // now, so q lies at old + R(oldYaw - yyaw)(q - y).
            double a = (M.Yaw - yyaw) * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a);
            bool first = true;
            for (int k = 0; k + 1 < pts.Length; k += 2)
            {
                if (float.IsNaN(pts[k])) { first = true; continue; }
                double dx = pts[k] - yx, dy = pts[k + 1] - yy;
                M.AddBand(M.X + c * dx - s * dy, M.Y + s * dx + c * dy, first); first = false;
            }
        }

        // The short trail as the map shows it now: the current piece's last Seconds, as offsets from the arrow in crop
        // (screen) pixels and their age in ms, oldest first. Smoothed a little (each inner point with its neighbours,
        // 1:2:1), the newest point kept on the arrow.
        public List<double[]> Recent(long now)
        {
            var o = new List<double[]>();
            if (piece == null || last == null || last[3] != now) return o;
            long from = now - 1000L * Math.Max(1, Seconds);
            var q = new List<double[]>();
            foreach (var p in piece) if (p[2] >= from) q.Add(p);
            for (int i = 0; i < q.Count; i++)
            {
                double x = q[i][0], y = q[i][1];
                if (i > 0 && i < q.Count - 1) { x = (q[i - 1][0] + 2 * x + q[i + 1][0]) / 4; y = (q[i - 1][1] + 2 * y + q[i + 1][1]) / 4; }
                var c = M.ToCrop(x, y, 0, 0);
                o.Add(new double[] { c.X, c.Y, now - q[i][2] });
            }
            return o;
        }

        public int PieceCount { get { return pieces.Count; } }

        // (2026-12-18, in-game cost) The wait before the next look: the base gap (1000 / rate), twice it once the player
        // has stood still (within StillPx map pixels and StillYaw degrees of turn) or the map has been hidden (a menu,
        // the map closed) for SlowAfterMs; four times it once the map has been hidden five times that long. Measured on the tuning set: the fix rate holds (trail-handover.md).
        public double StillPx = 1.0, StillYaw = 1.5; public int SlowAfterMs = 1000; public bool SlowWhenStill = true, SlowWhenHidden = true;
        long stillSince, hiddenSince, lastAt; double[] prevAt = new double[0];
        public int GapMs(int baseMs)
        {
            bool still = SlowWhenStill && stillSince > 0 && lastAt - stillSince >= SlowAfterMs, hid = SlowWhenHidden && hiddenSince > 0 && lastAt - hiddenSince >= SlowAfterMs;
            if (hid && lastAt - hiddenSince >= 5 * SlowAfterMs) return 4 * baseMs;   // the map closed for a while: a quarter
            return still || hid ? 2 * baseMs : baseMs;
        }

        // (2026-12-18) The tracker as it stands (the tuning set: a hard stretch kept with what the tracker knew at its
        // start, so it replays exactly as it went): the mission's counters, the map being matched and the lost one being
        // looked for (older pages only feed the mission's picture: left out), and the tracker's own steps. Restored, the
        // pages take this tracker's settings (Configure), so a setting tried on the set applies to them.
        public byte[] SaveState()
        {
            using (var ms = new System.IO.MemoryStream())
            {
                using (var w = new System.IO.BinaryWriter(ms))
                {
                    Trip.SaveCounts(w);
                    w.Write(lostPage != null); if (lostPage != null) lostPage.SaveState(w);
                    w.Write(M != null); if (M != null) M.SaveState(w);
                    w.Write(missSince); w.Write(lastLook); w.Write(lostAt); w.Write(lostLooks); w.Write(Relocated); w.Write(Looks); w.Write(NewPiece);
                    WriteFix(w, last); WriteFix(w, prev);
                    w.Write(pieces.Count); foreach (var pc in pieces) { w.Write(pc.Count); foreach (var q in pc) { w.Write(q[0]); w.Write(q[1]); w.Write(q[2]); } }
                    w.Write(piece != null);
                }
                return ms.ToArray();
            }
        }
        public void LoadState(byte[] state)
        {
            using (var r = new System.IO.BinaryReader(new System.IO.MemoryStream(state)))
            {
                Trip.LoadCounts(r);
                lostPage = null; M = null;
                if (r.ReadBoolean()) { lostPage = new TrailMatcher(); Configure(lostPage); lostPage.LoadState(r); Trip.Pages.Add(lostPage); }
                if (r.ReadBoolean()) { M = new TrailMatcher(); Configure(M); M.LoadState(r); Trip.Pages.Add(M); }
                missSince = r.ReadInt64(); lastLook = r.ReadInt64(); lostAt = r.ReadInt64(); lostLooks = r.ReadInt32(); Relocated = r.ReadInt32(); Looks = r.ReadInt32(); NewPiece = r.ReadBoolean();
                last = ReadFix(r); prev = ReadFix(r);
                pieces.Clear(); int np = r.ReadInt32();
                for (int i = 0; i < np; i++) { int n = r.ReadInt32(); var pc = new List<double[]>(n); for (int k = 0; k < n; k++) pc.Add(new[] { r.ReadDouble(), r.ReadDouble(), r.ReadDouble() }); pieces.Add(pc); }
                piece = r.ReadBoolean() && pieces.Count > 0 ? pieces[pieces.Count - 1] : null;
            }
        }
        static void WriteFix(System.IO.BinaryWriter w, double[] f) { w.Write(f != null); if (f != null) foreach (var v in f) w.Write(v); }
        static double[] ReadFix(System.IO.BinaryReader r) { return r.ReadBoolean() ? new[] { r.ReadDouble(), r.ReadDouble(), r.ReadDouble(), r.ReadDouble() } : null; }
        static double Dist(double ax, double ay, double bx, double by) { return Math.Sqrt((ax - bx) * (ax - bx) + (ay - by) * (ay - by)); }
    }
}
