// The map reader's matcher (Pantheon.TileMatch.Records, helper/PantheonTileLib.cs) in the form the merging takes
// (tools/PantheonTileMerge.cs): how to lay tile b on tile a. And the merging's tiles from and to the files players get
// (helper/PantheonTileCommon.cs). Compiled together with all three.
namespace PantheonTileShare {
    public static class RealMatcher {
        // [x, y, dx, dy, ...] in whole numbers, each step from the last whole point, so rounding never adds up.
        public static int[] Pack(Pt[] a) {
            var o = new int[2 * a.Length]; int x = 0, y = 0;
            for (int i = 0; i < a.Length; i++) { int nx = (int)System.Math.Round(a[i].X), ny = (int)System.Math.Round(a[i].Y); o[2 * i] = nx - x; o[2 * i + 1] = ny - y; x = nx; y = ny; }
            return o;
        }
        static int[][] Lines(Tile t) { var o = new int[t.Walls.Length + 1][]; o[0] = Pack(t.Outline); for (int i = 0; i < t.Walls.Length; i++) o[i + 1] = Pack(t.Walls[i]); return o; }
        static bool Same(int[][] a, int[][] b) { if (a.Length != b.Length) return false; for (int i = 0; i < a.Length; i++) if (!System.Linq.Enumerable.SequenceEqual(a[i], b[i])) return false; return true; }
        public static Fit Match(Tile a, Tile b) {
            // Rooms whose greatest widths differ this much can't match, and need no turning to see it (most pairs).
            double wa = Pantheon.TileShape.Across(Pack(a.Outline)), wb = Pantheon.TileShape.Across(Pack(b.Outline)); if (wa > 1.4 * wb || wb > 1.4 * wa) return new Fit();
            int[][] la = Lines(a), lb = Lines(b); if (a.Scale == b.Scale && Same(la, lb)) return new Fit { Score = 1 };   // (the very same lines: last week's room again)
            var f = Pantheon.TileMatch.Records(lb, b.Scale, la, a.Scale, Pantheon.TileMatch.Between);   // b first: it answers where its first lies on its second
            return new Fit { Score = f[0], Turn = f[1], Dx = f[2], Dy = f[3], Scale = f[4] };
        }
    }

    public static class SetFile {
        public static Tile Tile(int[] outline, int[][] walls, int[][] doors, int scale) {
            var t = new Tile { Scale = scale, Outline = Points(outline), Walls = System.Array.ConvertAll(walls, Points) };
            t.Doors = System.Array.ConvertAll(doors, d => new Door { X = d[0], Y = d[1], Angle = d[2], Width = d[3], Missions = d[4], Votes = 1 }); return t;
        }
        static Pt[] Points(int[] v) { return PantheonTileShare.Tile.Unpack(System.Array.ConvertAll(v, n => (double)n)); }
        public static Tile From(Pantheon.CommonTile c) {
            var walls = new int[c.Lines.Length - 1][]; System.Array.Copy(c.Lines, 1, walls, 0, walls.Length);
            var t = Tile(c.Lines[0], walls, c.Doors, c.Scale); t.Ref = c.Ref; t.Name = c.Name; t.Quality = c.Q; t.Full = c.Full; t.Votes = c.Votes;
            // (one Tag for each spot, as the merging takes them, and one without for a yes to the tag alone)
            var tags = new System.Collections.Generic.List<Tag>();
            foreach (var g in c.Tags) {
                var one = new Tag { Kind = g.Kind, Mission = g.Mission, Label = g.Label, Votes = g.Votes, Often = g.Often }; if (g.Spots.Length == 0) { if (g.At != null) { one.Placed = one.Loose = true; one.X = g.At[0]; one.Y = g.At[1]; } tags.Add(one); } else if (g.Votes == 0 && !System.Array.Exists(Ends(g.Spots), v => v == 0)) tags.Add(one);
                for (int i = 0; i < g.Spots.Length; i += 3) { var s = one.Copy(); s.Placed = true; s.X = g.Spots[i]; s.Y = g.Spots[i + 1]; s.Votes = g.Spots[i + 2]; tags.Add(s); }
            }
            t.Tags = tags.ToArray(); return t;
        }
        static int[] Ends(int[] spots) { var o = new int[spots.Length / 3]; for (int i = 0; i < o.Length; i++) o[i] = spots[3 * i + 2]; return o; }
        // A tile as the files hold it; null when it doesn't fit one (it is left out). A new tile's ref comes from its lines.
        public static Pantheon.CommonTile To(Tile t) {
            var lines = Lines(t); if (lines == null) return null;
            var c = new Pantheon.CommonTile { Name = t.Name, Scale = t.Scale, Q = (int)System.Math.Round(t.Quality), Full = t.Full, Reviewed = t.Anchor != null, Votes = t.Votes, Looks = 1, Missions = 1, Lines = lines, Ref = t.Ref };
            c.Doors = System.Array.ConvertAll(t.Doors, d => new[] { (int)System.Math.Round(d.X), (int)System.Math.Round(d.Y), ((int)System.Math.Round(d.Angle) % 360 + 360) % 360, System.Math.Max(1, (int)System.Math.Round(d.Width)), System.Math.Max(1, d.Missions) });
            foreach (var d in c.Doors) c.Missions = System.Math.Min(100000, System.Math.Max(c.Missions, d[4]));
            // The Tags of one key, strongest first, are one tag with its spots; one known only roughly has "at" alone.
            foreach (var g in t.Tags) {
                if (c.Tags.Exists(x => x.Kind == g.Kind && x.Mission == g.Mission && x.Label == g.Label)) continue; var spots = new System.Collections.Generic.List<int>(); var all = System.Array.FindAll(t.Tags, x => x.Key == g.Key && x.Placed);
                if (all.Length > 1 || (all.Length == 1 && !all[0].Loose)) foreach (var x in all) spots.AddRange(new[] { (int)System.Math.Round(x.X), (int)System.Math.Round(x.Y), x.Votes });
                c.Tags.Add(new Pantheon.CommonTag { Kind = g.Kind, Mission = g.Mission, Label = g.Label, Votes = g.Votes, Often = g.Often, Spots = spots.ToArray(), At = all.Length > 0 ? new[] { (int)System.Math.Round(all[0].X), (int)System.Math.Round(all[0].Y) } : null });
            }
            if (c.Ref == "") using (var h = System.Security.Cryptography.SHA256.Create()) {
                var text = new System.Text.StringBuilder(t.Name); foreach (var l in lines) text.Append('|').Append(string.Join(",", l));
                var nine = new byte[9]; System.Array.Copy(h.ComputeHash(System.Text.Encoding.UTF8.GetBytes(text.ToString())), nine, 9); c.Ref = System.Convert.ToBase64String(nine).Replace('+', '-').Replace('/', '_');
            }
            var one = new Pantheon.CommonSet { Name = "A_B", Place = "A", Folder = "B" }; one.Tiles.Add(c); return Pantheon.TileCommon.Read(Pantheon.TileCommon.Write(one)) == null ? null : c;
        }
        public static int[][] Lines(Tile t) {
            var o = new System.Collections.Generic.List<int[]> { RealMatcher.Pack(t.Outline) }; foreach (var w in t.Walls) o.Add(RealMatcher.Pack(w)); return o.ToArray();
        }
        // The star chart's words for a set's first half ("KuvaFortress_Grineer").
        public static string Place(string set) { string p = set.Split('_')[0]; return p == "Hollvania" ? "H\u00f6llvania" : System.Text.RegularExpressions.Regex.Replace(p, "([a-z])(?=[A-Z])", "$1 "); }
        // One set's rooms as a picture, for the people who look after them: green edge = reviewed, bars = doors.
        public static string Svg(Pantheon.CommonSet s) {
            const int cell = 220, row = 5; var inv = System.Globalization.CultureInfo.InvariantCulture; int n = s.Tiles.Count, rows = (n + row - 1) / row; var o = new System.Text.StringBuilder();
            o.Append("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 " + cell * row + " " + (cell + 20) * System.Math.Max(1, rows) + "\" font-family=\"sans-serif\" font-size=\"11\"><rect width=\"100%\" height=\"100%\" fill=\"#10151c\"/>");
            for (int i = 0; i < n; i++) {
                var t = From(s.Tiles[i]); double x0 = double.MaxValue, y0 = x0, x1 = -x0, y1 = -x0; foreach (var p in t.Outline) { x0 = System.Math.Min(x0, p.X); y0 = System.Math.Min(y0, p.Y); x1 = System.Math.Max(x1, p.X); y1 = System.Math.Max(y1, p.Y); }
                double k = (cell - 30) / System.Math.Max(1, System.Math.Max(x1 - x0, y1 - y0)), ox = (i % row) * cell + cell / 2.0 - k * (x0 + x1) / 2, oy = (i / row) * (cell + 20) + cell / 2.0 - k * (y0 + y1) / 2;
                System.Func<Pt[], string> path = l => string.Join(" ", System.Array.ConvertAll(l, p => (ox + k * p.X).ToString("0.#", inv) + "," + (oy + k * p.Y).ToString("0.#", inv)));
                o.Append("<polygon points=\"" + path(t.Outline) + "\" fill=\"#1b2631\" stroke=\"" + (s.Tiles[i].Reviewed ? "#5fd38d" : "#c9d6e2") + "\" stroke-width=\"1.5\"/>");
                foreach (var w in t.Walls) o.Append("<polyline points=\"" + path(w) + "\" fill=\"none\" stroke=\"#8fa3b5\"/>");
                foreach (var d in t.Doors) { double a = d.Angle * System.Math.PI / 180, dx = System.Math.Cos(a) * d.Width / 2, dy = System.Math.Sin(a) * d.Width / 2; o.Append("<polyline points=\"" + path(new[] { new Pt(d.X - dx, d.Y - dy), new Pt(d.X + dx, d.Y + dy) }) + "\" stroke=\"#4aa3ff\" stroke-width=\"4\"/>"); }
                o.Append("<text x=\"" + ((i % row) * cell + 8) + "\" y=\"" + ((i / row) * (cell + 20) + cell + 8) + "\" fill=\"#8fa3b5\">" + s.Tiles[i].Ref + (s.Tiles[i].Reviewed ? " reviewed" : " " + s.Tiles[i].Votes + " networks") + "</text>");
            }
            return o.Append("</svg>\n").ToString();
        }
    }
}
