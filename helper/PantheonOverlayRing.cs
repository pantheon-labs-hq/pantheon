// Pantheon: draws the overlay's boss and Black Rain rings (2026-12-28, the helper's memory). Windows PowerShell 5.1
// compiles it at run time (Add-Type -Path) when the overlay starts, as the other helper .cs files.
//
// A ring is up to 150 short arcs, each its own colour, and it is drawn anew each second while a time is counted beside it
// ("up for 1:23"). Drawn by PowerShell, each arc cost two calls that made and threw away tens of thousands of bytes: up
// to 24 MB a second for the two rings through a whole mission. This draws the very same picture (compared pixel by pixel in
// 64 cases) and makes next to nothing.
//
// It draws on the graphics it is given and sends, reads and keeps nothing. A value that cannot be read is an error the
// overlay notes ("a ring (drawing)").
using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Globalization;

namespace Pantheon {
    public static class OverlayRing {
        static object Plain(object o) { var p = o as System.Management.Automation.PSObject; return p == null ? o : p.BaseObject; }
        static object Of(IDictionary d, string key) { return d.Contains(key) ? Plain(d[key]) : null; }
        static string Text(IDictionary d, string key) { return Convert.ToString(Of(d, key), CultureInfo.InvariantCulture) ?? ""; }
        static int Whole(object o) { o = Plain(o); return o == null ? 0 : (int)Math.Round(Convert.ToDouble(o, CultureInfo.InvariantCulture)); }   // to the nearest, halves to even, as PowerShell's [int]
        static int I(double v) { return (int)Math.Round(v); }
        static int[] Rgb(object o) {
            var list = (IList)Plain(o); return new[] { Whole(list[0]), Whole(list[1]), Whole(list[2]) };
        }
        static int Percent(IDictionary d) { return Math.Max(0, Math.Min(100, Whole(Of(d, "pct")))); }

        // Mixed into the dark ring and drawn solid, so that overlapping pieces show no seams.
        static Color Mixed(int r, int g, int b, int alpha) {
            if (alpha >= 255) return Color.FromArgb(255, r, g, b);
            double m = alpha / 255.0;
            return Color.FromArgb(255, I(56 + (r - 56) * m), I(60 + (g - 60) * m), I(70 + (b - 70) * m));
        }
        // The bar's colour at p percent, between its stops (percent, red, green, blue).
        static Color At(int[][] stops, double p, int alpha) {
            int q = 1; while (q < stops.Length - 1 && p > stops[q][0]) q++;
            int[] a = stops[q - 1], b = stops[q];
            double u = Math.Max(0.0, Math.Min(1.0, (p - a[0]) / (double)(b[0] - a[0])));
            return Mixed(I(a[1] + (b[1] - a[1]) * u), I(a[2] + (b[2] - a[2]) * u), I(a[3] + (b[3] - a[3]) * u), alpha);
        }
        static readonly int[][] Boss = { new[] { 0, 90, 200, 110 }, new[] { 30, 230, 200, 70 }, new[] { 65, 240, 140, 50 }, new[] { 100, 230, 60, 60 } };
        static readonly int[][] Rain = { new[] { 0, 80, 140, 240 }, new[] { 100, 150, 60, 200 } };

        static void Arc(Graphics g, Pen pen, Color colour, LineCap start, LineCap end, RectangleF box, double from, double sweep) {
            pen.Color = colour; pen.StartCap = start; pen.EndCap = end;
            g.DrawArc(pen, box.X, box.Y, box.Width, box.Height, (float)from, (float)sweep);
        }
        static void Segments(Graphics g, Pen pen, RectangleF box, int count, int full, double widest, Color on, Color off) {
            double span = 360.0 / count, gap = Math.Min(widest, span * 0.3);
            for (int q = 0; q < count; q++) Arc(g, pen, q < full ? on : off, LineCap.Flat, LineCap.Flat, box, -90 + q * span + gap / 2, span - gap);
        }

        // width, height: the window's. px: the size of font. d: what the ring shows (the helper's Box.Gauge or Box.Rain with its
        // clocks counted). gold: the colour of the title. rain: Black Rain's colours instead of a boss's. title: the title when d
        // has none. notes: the note's lines, wrapped already.
        public static void Paint(Graphics g, int width, int height, double px, IDictionary d, Color gold, bool rain, string title, Font font, string[] notes) {
            g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
            int w = width - 1, h = height - 1; double k = px / 14.0;
            using (var plate = new GraphicsPath()) using (var ground = new SolidBrush(Color.FromArgb(255, 22, 24, 30))) {
                plate.AddArc(0, 0, 16, 16, 180, 90); plate.AddArc(w - 16, 0, 16, 16, 270, 90);
                plate.AddArc(w - 16, h - 16, 16, 16, 0, 90); plate.AddArc(0, h - 16, 16, 16, 90, 90); plate.CloseFigure();
                g.FillPath(ground, plate);
            }
            int pct = Percent(d);
            float r = (float)(24 * k), cx = (float)(10 * k + r), cy = (float)(h / 2.0), pw = Math.Max(3, I(5 * k));   // whole pixels, as the picture always had
            // The bar's colour slides with the chance: the boss from green (no spawn) through yellow and orange to red
            // (imminent), Black Rain from blue to its purple. The empty track carries the same colours, faint. An
            // Assassination boss's rings have one colour of their own, and its plates ring is cut into segments.
            int[][] stops = rain ? Rain : Boss; object own = Of(d, "colour");
            if (own is IList && ((IList)own).Count >= 3) { int[] c = Rgb(own); stops = new[] { new[] { 0, c[0], c[1], c[2] }, new[] { 100, c[0], c[1], c[2] } }; }
            // A number not yet agreed by the screen reads ("pending") is dimmed, one not read for a while ("stale") more.
            string state = Text(d, "state").ToLowerInvariant(); int dim = state == "pending" ? 150 : state == "stale" ? 95 : 255, faint = Math.Min(60, dim);
            var box = new RectangleF((float)((double)cx - r), (float)((double)cy - r), (float)(2.0 * r), (float)(2.0 * r));
            int count = Whole(Of(d, "segments"));
            using (var pen = new Pen(gold, pw)) {
                if (count > 1) Segments(g, pen, box, count, I(pct * count / 100.0), 8.0, At(stops, 50, dim), At(stops, 50, faint));
                else {
                    for (int p = 0; p < 100; p += 2) Arc(g, pen, At(stops, p + 1, faint), LineCap.Flat, LineCap.Flat, box, -90 + 3.6 * p, 3.6 * 2.3);
                    // The bar in short pieces, each its own colour (overlapping a little, so no seams show); round at both ends.
                    if (pct > 0) Arc(g, pen, At(stops, 0, dim), LineCap.Round, LineCap.Flat, box, -90, Math.Min(1.0, 3.6 * pct));
                    for (int p = 0; p < pct; p++) {
                        bool last = p + 1 >= pct;
                        Arc(g, pen, At(stops, p + 0.5, dim), LineCap.Flat, last ? LineCap.Round : LineCap.Flat, box, -90 + 3.6 * p, last ? 3.6 : 3.6 + 0.6);
                    }
                }
            }
            // The inner ring: a second phase's health as one arc on a faint track, or a health in segments.
            var inner = Of(d, "inner") as IDictionary;
            if (inner != null) {
                double ir = (float)(r - pw * 1.7); int[] c = Rgb(Of(inner, "colour")); int ic = Whole(Of(inner, "segments"));
                Color on = Mixed(c[0], c[1], c[2], dim), off = Color.FromArgb(255, 70, 74, 84);
                var ib = new RectangleF((float)(cx - ir), (float)(cy - ir), (float)(2 * ir), (float)(2 * ir));
                using (var pen = new Pen(off, Math.Max(2, I(pw * 0.8)))) {
                    if (ic > 1) Segments(g, pen, ib, ic, I(Whole(Of(inner, "pct")) * ic / 100.0), 10.0, on, off);
                    else {
                        g.DrawEllipse(pen, ib.X, ib.Y, ib.Width, ib.Height);
                        double sweep = 3.6 * Percent(inner);
                        if (sweep > 0) Arc(g, pen, on, LineCap.Flat, LineCap.Flat, ib, -90, sweep);
                    }
                }
            }
            using (var white = new SolidBrush(Color.FromArgb(255, 236, 236, 240))) using (var grey = new SolidBrush(Color.FromArgb(255, 200, 200, 208))) using (var ink = new SolidBrush(gold)) {
                string t = Text(d, "label"); if (t.Length == 0) t = pct.ToString(CultureInfo.InvariantCulture) + "%";
                SizeF size = g.MeasureString(t, font);
                g.DrawString(t, font, white, (float)(cx - size.Width / 2.0), (float)(cy - size.Height / 2.0));
                // Beside it the words the helper sends: the title, the line under it and the note (a boss's warning in orange, a
                // place or a reading in grey).
                float tx = (float)((double)cx + r + 10 * k);
                double lh = g.MeasureString("Ag", font).Height - 2 * k;
                string first = Text(d, "title"), second = Text(d, "sub"), note = Text(d, "note");
                var lines = new List<string>(); if (notes != null) foreach (string line in notes) if (!string.IsNullOrEmpty(line)) lines.Add(line);
                float ty = (float)(cy - lh * (1 + lines.Count / 2.0));
                g.DrawString(first.Length > 0 ? first : title, font, ink, tx, ty);
                g.DrawString(second.Length > 0 ? second : "in the next minute", font, grey, tx, (float)(ty + lh));
                bool quiet = Begins(note, "last seen") || Begins(note, "checking") || Begins(note, "reading");
                using (var tint = new SolidBrush(quiet ? Color.FromArgb(255, 160, 164, 176) : Begins(note, "Beware") ? Color.FromArgb(255, 240, 150, 70) : Color.FromArgb(255, 150, 200, 150)))
                    for (int i = 0; i < lines.Count; i++) g.DrawString(lines[i], font, tint, tx, (float)(ty + (2 + i) * lh));
            }
        }
        static bool Begins(string text, string start) { return text.StartsWith(start, StringComparison.OrdinalIgnoreCase); }
    }
}
