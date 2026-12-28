// Players' versions of one tileset's tiles, merged into the library a release ships (2026-12-25; design "Shared map
// tiles"). Runs once a week on GitHub (tools/Publish-Tiles.ps1), never in Pantheon and never on the relay. C# 5: Windows
// PowerShell 5.1 compiles it.
// (2026-12-27, the owner) A tile a person reviewed for its borders and doors keeps them: later versions of players may only
// sharpen it, within Hold of the lines as they were reviewed (Refine), and pieces found wrong never come back (Retired).
// Whether two tiles are the same room is the map reader's matcher, handed in (Fit), so there is one matcher in Pantheon.
// What a player's Pantheon says about itself is not trusted: a version's own score decides nothing alone, one network has
// one vote, and every kept point is a median, which one made-up version among three can't pull away.
using System;
using System.Collections.Generic;
using System.Linq;

namespace PantheonTileShare {
    // A line of points; a wall is one, the outline is one that closes.
    public struct Pt { public double X, Y; public Pt(double x, double y) { X = x; Y = y; } }
    public class Door { public double X, Y, Angle, Width; public int Missions, Votes; }
    // What happens in a room (Pantheon.CommonTag). N of Of: a player's missions of that type that showed it there. By: a person's
    // word, "yes" or "no", or "gone": not in this spot (only in a review). Placed: X and Y say where. Loose: only about there.
    public class Tag {
        public string Kind = "", Mission = "", Label = "", By = ""; public int N, Of, Votes, Often; public bool Placed, Loose; public double X, Y;
        public string Key { get { return Kind + "/" + Mission + "/" + Label; } }
        public Tag Copy() { return (Tag)MemberwiseClone(); }
    }
    public class Tile {
        public string Name = "";
        public int Scale;            // hundredths of a pixel for each metre, 0: not known
        public double Quality;
        public bool Full;            // the whole room is drawn: its lines are done, its doors stay open
        public Pt[] Outline = new Pt[0];
        public Pt[][] Walls = new Pt[0][];
        public Door[] Doors = new Door[0];
        public Tag[] Tags = new Tag[0];
        public Tile With(Tag[] tags) { var t = (Tile)MemberwiseClone(); t.Tags = tags; return t; }
        public int Votes;            // networks that agreed; 0 = a first version, from one PC
        public string Ref = "";      // its name in the shared set, '' until it is in one
        public Tile Anchor;          // the tile as it was reviewed, when it was; in the same place and turn as this one
        // [x, y, dx, dy, ...] as the relay hands it over, to points.
        public static Pt[] Unpack(IList<double> v) {
            var a = new Pt[v.Count / 2]; double x = 0, y = 0;
            for (int i = 0; i < a.Length; i++) { x += v[2 * i]; y += v[2 * i + 1]; a[i] = new Pt(x, y); }
            return a;
        }
    }
    public class Sample { public string Pc, Net, Day; public Tile Tile; }
    // How to lay tile b on tile a: b's points scaled, turned (degrees) and moved. Score 0 to 1.
    public class Fit {
        public double Score, Turn, Dx, Dy, Scale = 1;
        public Pt Move(Pt p) {
            double r = Turn * Math.PI / 180, c = Math.Cos(r) * Scale, s = Math.Sin(r) * Scale;
            return new Pt(p.X * c - p.Y * s + Dx, p.X * s + p.Y * c + Dy);
        }
        public Tile Move(Tile t) {
            return new Tile { Name = t.Name, Scale = t.Scale == 0 ? 0 : Math.Max(1, (int)Math.Round(t.Scale * Scale)), Quality = t.Quality, Full = t.Full, Votes = t.Votes, Outline = t.Outline.Select(Move).ToArray(), Walls = t.Walls.Select(w => w.Select(Move).ToArray()).ToArray(),
                Doors = t.Doors.Select(d => { var p = Move(new Pt(d.X, d.Y)); return new Door { X = p.X, Y = p.Y, Angle = ((d.Angle + Turn) % 360 + 360) % 360, Width = d.Width * Scale, Missions = d.Missions, Votes = d.Votes }; }).ToArray(), Tags = Move(t.Tags) };
        }
        public Tag[] Move(Tag[] tags) { return tags.Select(g => { var o = g.Copy(); if (g.Placed) { var p = Move(new Pt(g.X, g.Y)); o.X = p.X; o.Y = p.Y; } return o; }).ToArray(); }
    }
    public class Rules {
        public double MinMatch = 0.8;    // the matcher's score from which two tiles are one room
        // How big a room must be, from one end to the other (pixels at 1080 rows). Smaller rounds and corridors look
        // alike: measured on 29 clips (2026-12-25), by their box, different ones matched up to 0.98 under 50, and up to 0.77 above it.
        public double MinSize = 50;
        public double MinQuality = 0;    // a version's own score from which it is looked at (set once it is measured on real tiles)
        public int MinNets = 3, MinDays = 2, MinDoorNets = 2;
        public int Middles = 7;          // how many versions the middle one is chosen from
        public double Near = 12;         // how far (pixels at 1080 rows) two versions' lines may lie apart and still be one line
        public double DoorNear = 24;     // the same for doors
        public double SpotNear = 12;     // the same for a tag's exact spots (a vault's consoles stand close together)
        public double TagNear = 48;      // and for one known only roughly: a player notes it from where they stood
        public int MostTags = 16, MostSpots = 32;
        public double PartNear = 5, PartShare = 0.72, PartFill = 0.88;   // how near a half's outline must lie to the joined tile's lines, how much of it, and how much of that tile both fill
        public int MostParts = 4000;     // how often one run looks for a tile in another (about 50 ms each); a half left over does no harm
        public double Better = 5;        // how much better than the library's an agreed tile must score to replace its lines
        public double Hold = 3;          // how far (the same pixels) a reviewed tile's lines may ever lie from where they were reviewed
        public double Sharper = 2;       // how much better an agreed version must score to sharpen a reviewed tile
        public IList<Tile> Retired = new Tile[0];   // pieces a person found wrong
    }
    public class Change { public string What; public Tile Before, After; public int Pcs, Nets, Days; }   // What: new, better, agreed, doors, reviewed, sharper, joined, gone, tags
    public class Result { public List<Tile> Library = new List<Tile>(); public List<Change> Changes = new List<Change>(); public int Groups, Waiting; internal HashSet<int> Seen = new HashSet<int>(); }   // Seen: the library's tiles that enough networks agree on now

    public static class Merge {
        // A person's review comes first: each reviewed tile takes the place of the one it matches (or is added), and what
        // matches a piece found wrong goes. A tile that is already a sharpened form of the reviewed one stays as it is.
        public static Result Review(IList<Tile> library, IList<Tile> reviewed, Func<Tile, Tile, Fit> match, Rules rules) {
            var res = new Result(); var left = library.ToList(); foreach (var t in left) t.Anchor = null;
            foreach (var a in reviewed) {
                // (By their lines alone: a review may have given the room another name.)
                var same = left.Where(t => t.Anchor == null && match(a, t).Score >= rules.MinMatch).ToList();
                var old = same.FirstOrDefault(t => Holds(a, t, rules)) ?? same.FirstOrDefault();
                if (old != null && Holds(a, old, rules) && Doors(a, old)) old.Anchor = a;
                else {
                    var made = new Tile { Name = a.Name, Scale = a.Scale, Quality = a.Quality, Full = a.Full, Outline = a.Outline, Walls = a.Walls, Doors = a.Doors, Votes = old == null ? 0 : old.Votes, Ref = old == null ? "" : old.Ref, Anchor = a, Tags = old == null || old.Tags.Length == 0 ? new Tag[0] : match(a, old).Move(old.Tags) };
                    if (old == null) left.Add(made); else left[left.IndexOf(old)] = made;
                    res.Changes.Add(new Change { What = "reviewed", Before = old, After = made });
                }
                foreach (var t in same) if (t != old) { left.Remove(t); res.Changes.Add(new Change { What = "gone", Before = t }); }
            }
            foreach (var t in left.Where(t => t.Anchor == null && Wrong(t, match, rules)).ToList()) { left.Remove(t); res.Changes.Add(new Change { What = "gone", Before = t }); }
            res.Library = left; return res;
        }
        static bool Wrong(Tile t, Func<Tile, Tile, Fit> match, Rules rules) { return rules.Retired.Any(w => match(w, t).Score >= rules.MinMatch); }
        // The same doors in the same places: a reviewed tile has the reviewed ones and no other.
        static bool Doors(Tile a, Tile t) { return a.Doors.Length == t.Doors.Length && a.Doors.All(d => t.Doors.Any(o => Far(d, o) <= 1 && Math.Abs(d.Width - o.Width) <= 1 && Turned(d.Angle, o.Angle) <= 1)); }

        // Whether t (laid on the reviewed tile a) is a with the same borders: its outline within Hold of a's all along, both
        // ways; every wall of a still there; and what walls it has more inside, clear of the doors.
        static bool Holds(Tile a, Tile t, Rules rules) {
            if (t.Outline.Length < 3 || !All(t.Outline, true, p => On(p, a.Outline, true) <= rules.Hold) || !All(a.Outline, true, p => On(p, t.Outline, true) <= rules.Hold)) return false;
            Func<Pt, Pt[][], double> near = (p, walls) => walls.Length == 0 ? double.MaxValue : walls.Min(w => On(p, w, false));
            if (!a.Walls.All(w => All(w, false, p => near(p, t.Walls) <= rules.Hold || On(p, t.Outline, true) <= rules.Hold))) return false;
            return t.Walls.All(w => All(w, false, p => near(p, a.Walls) <= rules.Hold
                || (Inside(p, a.Outline) || On(p, a.Outline, true) <= rules.Hold) && a.Doors.All(d => (d.X - p.X) * (d.X - p.X) + (d.Y - p.Y) * (d.Y - p.Y) > d.Width * d.Width / 4)));
        }
        static double On(Pt p, Pt[] line, bool closed) { double far = 0; Nearest(p, line, closed, ref far); return far; }
        // Whether ok says so of every point along a line, a pixel apart: its corners alone would miss a bulge between them.
        static bool All(Pt[] line, bool closed, Func<Pt, bool> ok) {
            for (int i = 0; i < (closed ? line.Length : line.Length - 1); i++) {
                Pt a = line[i], b = line[(i + 1) % line.Length]; int n = Math.Max(1, (int)Math.Ceiling(Math.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y))));
                for (int k = 0; k <= n; k++) if (!ok(new Pt(a.X + (b.X - a.X) * k / n, a.Y + (b.Y - a.Y) * k / n))) return false;
            }
            return true;
        }
        static bool Inside(Pt p, Pt[] o) {
            bool yes = false; for (int i = 0, k = o.Length - 1; i < o.Length; k = i++) if ((o[i].Y > p.Y) != (o[k].Y > p.Y) && p.X < (o[k].X - o[i].X) * (p.Y - o[i].Y) / (o[k].Y - o[i].Y) + o[i].X) yes = !yes;
            return yes;
        }
        // Players' agreed version of a reviewed tile: its finer lines are taken when they hold the reviewed borders. Measured
        // against the tile as reviewed each time, never against its last sharpened form, so small steps can't add up. The
        // doors stay the reviewed ones, and so does the name.
        static void Refine(Result res, int at, Tile made, Func<Tile, Tile, Fit> match, Rules rules, Change c) {
            Tile old = res.Library[at], a = old.Anchor;
            if (made.Quality < old.Quality + rules.Sharper || (old.Full && !made.Full)) return;
            var laid = match(a, made).Move(made); if (!Holds(a, laid, rules)) return;
            res.Library[at] = c.After = new Tile { Name = old.Name, Scale = old.Scale, Quality = made.Quality, Full = made.Full, Votes = Math.Max(old.Votes, made.Votes), Ref = old.Ref, Anchor = a, Outline = laid.Outline, Walls = laid.Walls, Doors = old.Doors, Tags = old.Tags };
            c.Before = old; c.What = "sharper"; res.Changes.Add(c);
        }

        // library: the shared set's tiles for this tileset as they are now. The result holds every tile of it, but
        // for one that turned out to be a part of another (Joined).
        public static Result Run(IList<Tile> library, IList<Sample> samples, Func<Tile, Tile, Fit> match, Rules rules) {
            var res = new Result(); res.Library.AddRange(library); match = Once(match);
            foreach (var g in Groups(samples.Where(s => s.Tile.Quality >= rules.MinQuality && Size(s.Tile) >= rules.MinSize).ToList(), match, rules)) {
                res.Groups++;
                int nets = g.Count, days = g.Select(v => v.Sample.Day).Distinct().Count(), pcs = g.Select(v => v.Sample.Pc).Distinct().Count();
                if (nets < rules.MinNets || pcs < rules.MinNets || days < rules.MinDays) { res.Waiting++; continue; }
                var made = Combine(g, rules);
                if (made == null || Wrong(made, match, rules)) { res.Waiting++; continue; }
                Place(res, made, match, rules, new Change { After = made, Pcs = pcs, Nets = nets, Days = days });
            }
            Joined(res, rules); return res;
        }

        // Players' maps join two tiles that are always seen together; the shared set then has the joined one beside its halves. The
        // halves go when enough networks agree on the joined tile now and no longer on either half as a room of its own. Both must
        // be there and fill the joined tile together: one alone proves nothing (tried on real tiles, small rooms often fit into
        // big ones by chance). Their tags move to the joined one. Never one a person reviewed.
        static void Joined(Result res, Rules rules) {
            int left = rules.MostParts; var gone = new HashSet<int>(); var free = Enumerable.Range(0, res.Library.Count).Where(i => res.Library[i].Anchor == null && !res.Seen.Contains(i)).ToList();
            foreach (int k in res.Seen.OrderBy(x => x)) {
                Tile a = res.Library[k]; double all = Ground(a.Outline); var parts = new Dictionary<int, List<Fit>>(); double best = 0; var ways = new List<KeyValuePair<double, KeyValuePair<int, Fit>[]>>();
                Func<int, List<Fit>> of = i => { List<Fit> l; if (!parts.TryGetValue(i, out l)) parts[i] = l = left-- > 0 ? Part(a, res.Library[i], rules) : new List<Fit>(); return l; };
                Func<int, double> size = i => { double c = a.Scale > 0 && res.Library[i].Scale > 0 ? a.Scale / (double)res.Library[i].Scale : 1; return Ground(res.Library[i].Outline) * c * c; };
                foreach (int i in free) foreach (int n in free) {
                    if (n <= i || gone.Contains(i) || gone.Contains(n) || Math.Abs(size(i) + size(n) - all) > 0.12 * all) continue;
                    foreach (var f in of(i)) foreach (var g in of(n)) { double v = Fill(a, f.Move(res.Library[i]).Outline, g.Move(res.Library[n]).Outline); if (v >= rules.PartFill) { best = Math.Max(best, v); ways.Add(new KeyValuePair<double, KeyValuePair<int, Fit>[]>(v, new[] { new KeyValuePair<int, Fit>(i, f), new KeyValuePair<int, Fit>(n, g) })); } }
                }
                if (ways.Count == 0) continue;
                // A plain room fits more than one way round: the doors tell which, and when they don't, nobody knows where in it its tags are.
                Func<KeyValuePair<int, Fit>, int> doors = x => x.Value.Move(res.Library[x.Key]).Doors.Count(d => a.Doors.Any(e => Far(d, e) <= rules.DoorNear));
                var close = ways.Where(x => x.Key >= best - 0.03).Select(x => new { Parts = x.Value, Fill = x.Key, Doors = x.Value.Sum(doors) }).OrderByDescending(x => x.Doors).ThenByDescending(x => x.Fill).ToList(); var way = close[0];
                foreach (var x in way.Parts) {
                    bool sure = !close.Any(o => o.Doors == way.Doors && o.Parts.Any(y => y.Key == x.Key && Turned(y.Value.Turn, x.Value.Turn) > 20)); var half = res.Library[x.Key];
                    var tags = Add(res.Library[k].Tags, x.Value.Move(half.Tags).Where(g => g.Votes > 0 && !Shapes.Contains(g.Kind)).Select(g => { if (!sure) g.Placed = g.Loose = false; return g; }).ToArray(), rules); if (tags != null) res.Library[k] = res.Library[k].With(tags);
                    gone.Add(x.Key); res.Changes.Add(new Change { What = "joined", Before = half, After = res.Library[k] });
                }
            }
            res.Library = res.Library.Where((t, i) => !gone.Contains(i)).ToList();
        }
        // How much of a's ground lies in exactly one of two outlines.
        static double Fill(Tile a, Pt[] b, Pt[] c) {
            double x0 = a.Outline.Min(p => p.X), y0 = a.Outline.Min(p => p.Y), w = a.Outline.Max(p => p.X) - x0, h = a.Outline.Max(p => p.Y) - y0; int n = 0, one = 0;
            for (int y = 0; y < 40; y++) for (int x = 0; x < 40; x++) { var p = new Pt(x0 + (x + 0.5) * w / 40, y0 + (y + 0.5) * h / 40); if (!Inside(p, a.Outline)) continue; n++; if (Inside(p, b) != Inside(p, c)) one++; }
            return n == 0 ? 0 : one / (double)n;
        }
        // How tile b lies in the bigger tile a when it is a part of it: nearly all of its outline on a's lines (the rest is where the
        // two halves met) and none of it outside: each way it fits, the best first. Every turn and place is tried on a coarse picture of how
        // far a's lines are, then finer round the best.
        public static List<Fit> Part(Tile a, Tile b, Rules rules) {
            if (a.Outline.Length < 3 || b.Outline.Length < 3) return new List<Fit>(); double scale = a.Scale > 0 && b.Scale > 0 ? a.Scale / (double)b.Scale : 1;
            double big = Ground(a.Outline), small = Ground(b.Outline) * scale * scale; if (small > 0.85 * big || small < 0.1 * big) return new List<Fit>();
            double x0 = a.Outline.Min(p => p.X) - 12, y0 = a.Outline.Min(p => p.Y) - 12, cell = Math.Max(1, Math.Max(a.Outline.Max(p => p.X) - x0, a.Outline.Max(p => p.Y) - y0) / 200); int w = (int)((a.Outline.Max(p => p.X) + 12 - x0) / cell) + 1, h = (int)((a.Outline.Max(p => p.Y) + 12 - y0) / cell) + 1;
            var far = new float[w * h]; var inside = new bool[w * h];
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { var p = new Pt(x0 + (x + 0.5) * cell, y0 + (y + 0.5) * cell); double d = On(p, a.Outline, true); foreach (var l in a.Walls) d = Math.Min(d, On(p, l, false)); far[y * w + x] = (float)d; inside[y * w + x] = Inside(p, a.Outline) || On(p, a.Outline, true) <= rules.PartNear; }
            var fine = Even(b.Outline, scale, 200); var few = Even(b.Outline, scale, 50);
            // The share of its points on a's lines, and how close they lie; 0 as soon as more than a few are outside.
            Func<Pt[], double, double, double, double, double[]> on = (pts, turn, dx, dy, near) => {
                double c = Math.Cos(turn * Math.PI / 180), s = Math.Sin(turn * Math.PI / 180); int yes = 0, outside = 0, most = pts.Length / 25; double sum = 0;
                foreach (var p in pts) { int x = (int)Math.Floor((p.X * c - p.Y * s + dx - x0) / cell), y = (int)Math.Floor((p.X * s + p.Y * c + dy - y0) / cell); if (x < 0 || y < 0 || x >= w || y >= h || !inside[y * w + x]) { if (++outside > most) return new double[2]; } else if (far[y * w + x] <= near) { yes++; sum += 1 - far[y * w + x] / near; } }
                return new[] { yes / (double)pts.Length, sum / pts.Length };
            };
            var top = new List<double[]>();
            for (int t = 0; t < 360; t += 4) {
                double c = Math.Cos(t * Math.PI / 180), s = Math.Sin(t * Math.PI / 180), bx0 = few.Min(p => p.X * c - p.Y * s), bx1 = few.Max(p => p.X * c - p.Y * s), by0 = few.Min(p => p.X * s + p.Y * c), by1 = few.Max(p => p.X * s + p.Y * c); double[] best = null;
                for (double dx = x0 - bx0; dx + bx1 <= x0 + w * cell; dx += 6) for (double dy = y0 - by0; dy + by1 <= y0 + h * cell; dy += 6) { var v = on(few, t, dx, dy, 2 * rules.PartNear); if (v[0] > 0.5 && (best == null || v[1] > best[1])) best = new[] { v[0], v[1], t, dx, dy }; }
                if (best != null) top.Add(best);
            }
            var all = new List<double[]>();
            foreach (var g0 in top.OrderByDescending(g => g[1]).Take(8)) {
                var v0 = on(fine, g0[2], g0[3], g0[4], 2 * rules.PartNear); var g = new[] { v0[0], v0[1], g0[2], g0[3], g0[4] };
                for (double st = 4; st > 0.4; ) {
                    double[] next = null; foreach (double t in new[] { -st / 2, 0, st / 2 }) foreach (double x in new[] { -st, 0, st }) foreach (double y in new[] { -st, 0, st }) { var v = on(fine, g[2] + t, g[3] + x, g[4] + y, 2 * rules.PartNear); if (v[1] > (next ?? g)[1] + 1e-9) next = new[] { v[0], v[1], g[2] + t, g[3] + x, g[4] + y }; }
                    if (next == null) st /= 2; else g = next;
                }
                g[0] = on(fine, g[2], g[3], g[4], rules.PartNear)[0]; if (g[0] >= rules.PartShare) all.Add(g);
            }
            return all.OrderByDescending(g => g[1]).Select(g => new Fit { Score = g[0], Turn = g[2], Dx = g[3], Dy = g[4], Scale = scale }).ToList();
        }
        static double Ground(Pt[] o) { double s = 0; for (int i = 0, k = o.Length - 1; i < o.Length; k = i++) s += o[k].X * o[i].Y - o[i].X * o[k].Y; return Math.Abs(s) / 2; }
        // n points along an outline, evenly.
        static Pt[] Even(Pt[] o, double scale, int n) {
            Func<int, double> len = i => { Pt a = o[i], b = o[(i + 1) % o.Length]; return Math.Sqrt((b.X - a.X) * (b.X - a.X) + (b.Y - a.Y) * (b.Y - a.Y)); };
            double all = 0, past = 0; for (int i = 0; i < o.Length; i++) all += len(i); var r = new List<Pt>(); if (all <= 0) return new[] { o[0] };
            for (int i = 0; i < o.Length; i++) { double l = len(i); Pt a = o[i], b = o[(i + 1) % o.Length]; while (r.Count < n && r.Count * all / n < past + l) { double k = (r.Count * all / n - past) / l; r.Add(new Pt(scale * (a.X + (b.X - a.X) * k), scale * (a.Y + (b.Y - a.Y) * k))); } past += l; }
            return r.ToArray();
        }

        // The same comparison is asked for more than once, and takes up to half a second.
        static Func<Tile, Tile, Fit> Once(Func<Tile, Tile, Fit> match) {
            var had = new Dictionary<Tile, Dictionary<Tile, Fit>>();
            return (a, b) => {
                Dictionary<Tile, Fit> row; Fit f; if (!had.TryGetValue(a, out row)) had[a] = row = new Dictionary<Tile, Fit>();
                if (!row.TryGetValue(b, out f)) row[b] = f = match(a, b); return f;
            };
        }
        class Vote { public Sample Sample; public Tile Tile; }   // Tile: laid on the group's middle version

        // Versions of one room together, one vote for each network.
        static List<List<Vote>> Groups(List<Sample> all, Func<Tile, Tile, Fit> match, Rules rules) {
            var groups = new List<List<Sample>>();
            // The order must not depend on what a version says of itself alone: ties and all else by the relay's own mark.
            foreach (var s in all.OrderByDescending(x => x.Tile.Quality).ThenBy(x => x.Pc, StringComparer.Ordinal)) {
                List<Sample> best = null; double top = 0;
                foreach (var g in groups) {
                    if (Differ(g[0].Tile, s.Tile)) continue;
                    double m = match(g[0].Tile, s.Tile).Score;
                    if (m >= rules.MinMatch && m > top) { top = m; best = g; }
                }
                if (best == null) groups.Add(new List<Sample> { s }); else best.Add(s);
            }
            var outp = new List<List<Vote>>();
            foreach (var g in groups) {
                // One network, one vote: its best-scored version. (A home with two PCs counts once; so does one person's ten.)
                var votes = g.GroupBy(s => s.Net).Select(n => n.First()).ToList();
                // The version most like all the others is the one the rest are laid on, not the first or the best-scored.
                // Too few networks: it waits, and nothing more is worked out. (A comparison takes up to half a second.)
                if (votes.Count < rules.MinNets) { outp.Add(votes.Select(v => new Vote { Sample = v, Tile = v.Tile }).ToList()); continue; }
                // Looked for among Middles of them, taken by the relay's mark (as good as by lot): all pairs of 200 would take hours.
                int mid = 0; double most = -1;
                var some = Enumerable.Range(0, votes.Count).OrderBy(i => votes[i].Pc, StringComparer.Ordinal).Take(rules.Middles).ToList();
                foreach (int i in some) {
                    double sum = 0;
                    foreach (int k in some) if (k != i) sum += match(votes[i].Tile, votes[k].Tile).Score;
                    if (sum > most) { most = sum; mid = i; }
                }
                var laid = new List<Vote>();
                for (int k = 0; k < votes.Count; k++) {
                    if (k == mid) { laid.Insert(0, new Vote { Sample = votes[k], Tile = votes[k].Tile }); continue; }
                    var f = match(votes[mid].Tile, votes[k].Tile);
                    if (f.Score >= rules.MinMatch) laid.Add(new Vote { Sample = votes[k], Tile = f.Move(votes[k].Tile) });
                }
                outp.Add(laid);
            }
            return outp;
        }
        // The greatest distance between two points of the outline: the same however the room is turned (its box is not).
        static double Size(Tile t) {
            double d = 0;
            for (int i = 0; i < t.Outline.Length; i++) for (int k = i + 1; k < t.Outline.Length; k++) {
                double x = t.Outline[i].X - t.Outline[k].X, y = t.Outline[i].Y - t.Outline[k].Y; d = Math.Max(d, x * x + y * y);
            }
            return Math.Sqrt(d);
        }
        static bool Differ(Tile a, Tile b) { return a.Name.Length > 0 && b.Name.Length > 0 && a.Name != b.Name; }

        static double Median(IEnumerable<double> v) {
            var a = v.OrderBy(x => x).ToArray(); int n = a.Length;
            return n % 2 == 1 ? a[n / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
        }
        // The nearest point on a line (closed for an outline), and how far it is.
        internal static Pt Nearest(Pt p, Pt[] line, bool closed, ref double far) {
            Pt best = p; double d2 = double.MaxValue; int n = line.Length;
            for (int i = 0; i < (closed ? n : n - 1); i++) {
                Pt a = line[i], b = line[(i + 1) % n];
                double ux = b.X - a.X, uy = b.Y - a.Y, len = ux * ux + uy * uy;
                double t = len == 0 ? 0 : Math.Max(0, Math.Min(1, ((p.X - a.X) * ux + (p.Y - a.Y) * uy) / len));
                double x = a.X + t * ux, y = a.Y + t * uy, d = (p.X - x) * (p.X - x) + (p.Y - y) * (p.Y - y);
                if (d < d2) { d2 = d; best = new Pt(x, y); }
            }
            far = Math.Sqrt(d2);
            return best;
        }
        // Each point of the middle version moved to the median of where the versions have it; null where fewer than half of
        // them (or fewer than the networks a tile needs) have a line there.
        static Pt?[] Agree(Pt[] line, List<Tile> all, Func<Tile, IEnumerable<Pt[]>> lines, bool closed, Rules rules) {
            int need = Math.Max(rules.MinNets, all.Count / 2 + 1);
            return line.Select(p => {
                var at = new List<Pt>();
                foreach (var t in all) {
                    double near = rules.Near; Pt? got = null;
                    foreach (var l in lines(t)) { double far = 0; var q = Nearest(p, l, closed, ref far); if (l.Length > 1 && far <= near) { near = far; got = q; } }
                    if (got != null) at.Add(got.Value);
                }
                return at.Count < need ? (Pt?)null : new Pt(Median(at.Select(q => q.X)), Median(at.Select(q => q.Y)));
            }).ToArray();
        }

        static Tile Combine(List<Vote> g, Rules rules) {
            var all = g.Select(v => v.Tile).ToList(); var mid = all[0];
            var outline = Agree(mid.Outline, all, t => new[] { t.Outline }, true, rules);
            // An outline is a room's whole shape: with a quarter of it in doubt the room waits for more players.
            if (outline.Count(p => p == null) > outline.Length / 4) return null;
            var walls = new List<Pt[]>();
            foreach (var w in mid.Walls) {
                var run = new List<Pt>();
                foreach (var p in Agree(w, all, t => t.Walls, false, rules).Concat(new Pt?[] { null })) {
                    if (p != null) { run.Add(p.Value); continue; }
                    if (run.Count > 1) walls.Add(run.ToArray());   // a wall is cut where the versions don't agree
                    run.Clear();
                }
            }
            // The name most versions give, if two or more networks do.
            var name = all.Where(t => t.Name.Length > 0).GroupBy(t => t.Name).Where(n => n.Count() > 1).OrderByDescending(n => n.Count()).Select(n => n.Key).FirstOrDefault();
            return new Tile { Name = name ?? "", Scale = mid.Scale, Quality = Median(all.Select(t => t.Quality)), Full = all.Count(t => t.Full) * 2 > all.Count, Votes = all.Count, Walls = walls.ToArray(),
                Outline = outline.Where(p => p != null).Select(p => p.Value).ToArray(), Doors = Doors(all, rules), Tags = Tags(all, rules) };
        }

        // ---- tags (2026-12-28, the owner: "This data also needs to be synced by pantheon clients") ----
        // A tag with several places is one Tag for each here, with the same Key (SetFile puts them together again). One without a
        // place beside them, Votes 0: the owner said yes to the tag, and nothing of the spots players agree on.
        // The same thing in the same spot. One without a place is the same as any of its kind.
        static bool Same(Tag a, Tag b, Rules rules) { return a.Key == b.Key && (!a.Placed || !b.Placed || Far(a, b) <= (a.Loose || b.Loose ? rules.TagNear : rules.SpotNear)); }
        static double Far(Tag a, Tag b) { return Math.Sqrt((a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y)); }
        // The tags as many networks agree on as a tile needs (all: one version for each network, laid on one another): first that
        // it happens there, then each spot by itself, so that players who know different consoles of a vault still agree on it.
        static Tag[] Tags(List<Tile> all, Rules rules) {
            var o = new List<Tag>();
            foreach (var key in all.SelectMany((t, i) => t.Tags.Where(g => g.By == "" && g.N > 0 && g.Of >= g.N).Select(g => new KeyValuePair<int, Tag>(i, g))).GroupBy(x => x.Value.Key)) {
                var nets = key.GroupBy(x => x.Key).ToList(); if (nets.Count < rules.MinNets) continue;
                var tag = new Tag { Kind = key.First().Value.Kind, Mission = key.First().Value.Mission, Label = key.First().Value.Label, Votes = nets.Count, Often = Often(nets.Select(n => 100.0 * n.First().Value.N / n.First().Value.Of)) };
                var spots = Spots(key.Where(x => x.Value.Placed), rules.SpotNear, rules); bool loose = spots.Count == 0;
                // No exact spot: about where it is, by the place each network has first.
                if (loose) spots = Spots(nets.Select(n => n.FirstOrDefault(x => x.Value.Placed)).Where(x => x.Value != null), rules.TagNear, rules);
                if (spots.Count == 0) { o.Add(tag); continue; }
                foreach (var s in spots) { var g = tag.Copy(); g.Placed = true; g.Loose = loose; g.Votes = s.Select(x => x.Key).Distinct().Count(); g.X = Median(s.Select(x => x.Value.X)); g.Y = Median(s.Select(x => x.Value.Y)); o.Add(g); }
            }
            return o.ToArray();
        }
        static List<List<KeyValuePair<int, Tag>>> Spots(IEnumerable<KeyValuePair<int, Tag>> all, double near, Rules rules) {
            var sets = new List<List<KeyValuePair<int, Tag>>>();
            foreach (var x in all) {
                Func<List<KeyValuePair<int, Tag>>, double> far = s => Far(x.Value, new Tag { X = s.Average(y => y.Value.X), Y = s.Average(y => y.Value.Y) });
                var home = sets.Where(s => far(s) <= near).OrderBy(far).FirstOrDefault(); if (home == null) sets.Add(home = new List<KeyValuePair<int, Tag>>()); home.Add(x);
            }
            return sets.Where(s => s.Select(x => x.Key).Distinct().Count() >= rules.MinNets).ToList();
        }
        static int Often(IEnumerable<double> v) { return Math.Max(1, Math.Min(100, (int)Math.Round(Median(v)))); }
        // Agreed ones into a room's own: none is lost for being missing, as with doors. null when nothing changes.
        static Tag[] Add(Tag[] had, Tag[] made, Rules rules) {
            var o = had.ToList(); bool did = false;
            foreach (var g in made) {
                int k = o.FindIndex(x => x.Placed == g.Placed && Same(x, g, rules)); if (k < 0) k = o.FindIndex(x => Same(x, g, rules) && (!g.Placed || x.Votes > 0));
                if (k < 0) { var a = g.Copy(); a.Often = o.Where(x => x.Key == g.Key).Select(x => x.Often).DefaultIfEmpty(g.Often).First(); o.Add(a); did = true; continue; }
                bool place = g.Placed && (!o[k].Placed || (o[k].Loose && !g.Loose && o[k].Votes > 0));   // (now known where, or exactly where)
                // (how many agree that it happens there, or about where, says nothing of an exact spot)
                bool votes = o[k].Votes > 0 && (g.Votes > o[k].Votes || !o[k].Placed && place) && (place || (g.Placed == o[k].Placed && g.Loose == o[k].Loose));
                if (place || votes) { var n = o[k].Copy(); if (place) { n.Placed = true; n.Loose = g.Loose; n.X = g.X; n.Y = g.Y; } if (votes) n.Votes = g.Votes; o[k] = n; did = true; }
                if (Math.Abs(o[k].Often - g.Often) >= 5) { for (int i = 0; i < o.Count; i++) if (o[i].Key == g.Key) { o[i] = o[i].Copy(); o[i].Often = g.Often; } did = true; }   // (small changes aren't worth a new file)
            }
            return did ? Order(o, rules) : null;
        }
        // What sort of room it is: tags of which a room has one, the owner's or else the one most networks give.
        static readonly string[] Shapes = { "big-room", "little-room", "hallway", "small-connector" };
        static Tag[] Order(IEnumerable<Tag> l, Rules rules) {
            bool shaped = false;
            return l.OrderBy(g => g.Votes == 0 ? 0 : 1).ThenByDescending(g => g.Votes).ThenBy(g => g.X).ThenBy(g => g.Y).GroupBy(g => g.Key).Where(s => { if (!Shapes.Contains(s.First().Kind)) return true; bool first = !shaped; shaped = true; return first; })
                .Take(rules.MostTags).OrderBy(s => s.Key, StringComparer.Ordinal).SelectMany(s => s.Take(rules.MostSpots)).ToArray();
        }
        // Whether one word on a tag (x) leaves nothing to say for a later one (g).
        static bool Said(Tag x, Tag g, Rules rules) {
            if (x.Key != g.Key) return false; if (x.By == "no" || g.By == "no") return x.By != "gone";
            return x.Placed == g.Placed && Same(x, g, rules);
        }
        // What the owner said of tags, last of all, so that it counts over whatever players' maps agree on: "yes" puts a tag with
        // its spots on the room (Votes 0), "no" takes the tag off and "gone" one spot of it, for as long as the review says so.
        // said: rooms with such tags, reviewed for their borders or not; where two speak of the same tag and spot the first
        // counts. A yes that is no longer there goes, unless players agree on it.
        public static Result Say(IList<Tile> library, IList<Tile> said, Func<Tile, Tile, Fit> match, Rules rules) {
            var res = new Result(); res.Library.AddRange(library); var words = library.Select(t => new List<Tag>()).ToArray();
            foreach (var a in said) {
                if (!a.Tags.Any(g => g.By != "")) continue; Fit fit = null;
                int at = library.ToList().FindIndex(t => t.Anchor == a); if (at >= 0) fit = new Fit { Score = 1 };   // (it lies as reviewed)
                else for (int i = 0; i < library.Count; i++) { var f = match(library[i], a); if (f.Score >= rules.MinMatch && (fit == null || f.Score > fit.Score)) { fit = f; at = i; } }
                if (fit == null) continue;
                foreach (var w in fit.Move(a.Tags)) {
                    if (w.By == "") continue; var g = w;
                    // (a no is for the whole tag, but beside a yes for the same tag it can only mean its spot)
                    if (g.By == "no") { if (g.Placed && a.Tags.Any(x => x.By == "yes" && x.Key == g.Key)) g.By = "gone"; else g.Placed = false; }
                    if (words[at].Any(x => Said(x, g, rules) || (g.By == "yes" && x.By == "yes" && Shapes.Contains(g.Kind) && Shapes.Contains(x.Kind)))) continue;
                    words[at].Add(g);
                }
            }
            for (int i = 0; i < library.Count; i++) {
                var had = library[i].Tags; var o = had.Where(g => g.Votes > 0).ToList();
                foreach (var g in words[i].OrderBy(x => x.By == "gone" ? 1 : 0)) {
                    if (g.By == "gone") {
                        // (the last spot gone: it still happens in the room, nobody knows where)
                        var off = o.Where(x => x.Placed && Same(x, g, rules)).ToList(); if (off.Count == 0) continue; o.RemoveAll(off.Contains);
                        if (!o.Any(x => x.Key == g.Key)) { var c = off[0].Copy(); c.Placed = c.Loose = false; c.X = c.Y = 0; o.Add(c); } continue;
                    }
                    // (a yes to the tag alone confirms none of the spots players found: those keep their votes)
                    o.RemoveAll(x => g.By == "no" || (!g.Placed && !x.Placed) || (g.Placed && x.Placed) ? Same(x, g, rules) : g.Placed && x.Key == g.Key && x.Votes > 0); if (g.By != "yes") continue;
                    o.Add(new Tag { Kind = g.Kind, Mission = g.Mission, Label = g.Label, Placed = g.Placed, Loose = g.Loose, X = g.X, Y = g.Y, Often = had.Where(x => x.Key == g.Key).Select(x => x.Often).DefaultIfEmpty(0).Max() });
                }
                var now = Order(o, rules); if (Text(now) == Text(had)) continue;
                res.Library[i] = library[i].With(now); res.Changes.Add(new Change { What = "tags", Before = library[i], After = res.Library[i] });
            }
            return res;
        }
        static string Text(Tag[] l) { return string.Join(";", l.Select(g => g.Key + "," + g.Votes + "," + g.Often + (g.Placed ? (g.Loose ? ",~" : ",") + Math.Round(g.X) + "," + Math.Round(g.Y) : ""))); }
        // Every door two or more networks show: a player sees only the doors their missions used, so none is lost for being
        // missing from the others.
        static Door[] Doors(List<Tile> all, Rules rules) {
            var sets = new List<List<KeyValuePair<int, Door>>>();
            for (int i = 0; i < all.Count; i++) foreach (var d in all[i].Doors) {
                var home = sets.Where(s => Far(s[0].Value, d) <= rules.DoorNear).OrderBy(s => Far(s[0].Value, d)).FirstOrDefault();
                if (home == null) sets.Add(home = new List<KeyValuePair<int, Door>>());
                home.Add(new KeyValuePair<int, Door>(i, d));
            }
            return sets.Where(s => s.Select(x => x.Key).Distinct().Count() >= rules.MinDoorNets).Select(s => new Door {
                X = Median(s.Select(x => x.Value.X)), Y = Median(s.Select(x => x.Value.Y)), Width = Median(s.Select(x => x.Value.Width)), Angle = MiddleAngle(s.Select(x => x.Value.Angle).ToArray()),
                // One PC's claim of a million missions counts as no more than the middle one's, for each.
                Missions = (int)Math.Min(int.MaxValue, Median(s.Select(x => (double)x.Value.Missions)) * s.Count), Votes = s.Select(x => x.Key).Distinct().Count() }).ToArray();
        }
        static double Far(Door a, Door b) { return Math.Sqrt((a.X - b.X) * (a.X - b.X) + (a.Y - b.Y) * (a.Y - b.Y)); }
        static double Turned(double a, double b) { double d = Math.Abs(a - b) % 360; return d > 180 ? 360 - d : d; }
        // The angle with the least turn to all the others (a plain median breaks at 359 and 1).
        static double MiddleAngle(double[] a) { return a.OrderBy(x => a.Sum(y => Turned(x, y))).First(); }

        // An agreed tile into the library: new, or in place of the one it matches when that is worse. A tile never loses a door.
        static void Place(Result res, Tile made, Func<Tile, Tile, Fit> match, Rules rules, Change c) {
            int at = -1; Fit fit = null;
            for (int i = 0; i < res.Library.Count; i++) {
                if (res.Library[i].Anchor == null && Differ(res.Library[i], made)) continue;
                var f = match(res.Library[i], made);
                if (f.Score >= rules.MinMatch && (fit == null || f.Score > fit.Score)) { fit = f; at = i; }
            }
            res.Seen.Add(at < 0 ? res.Library.Count : at); if (at < 0) { res.Library.Add(made); c.What = "new"; res.Changes.Add(c); return; }
            var tags = made.Tags.Length == 0 ? null : Add(res.Library[at].Tags, fit.Move(made.Tags), rules);
            if (tags != null) { var was = res.Library[at]; res.Library[at] = was.With(tags); res.Changes.Add(new Change { What = "tags", Before = was, After = res.Library[at], Pcs = c.Pcs, Nets = c.Nets, Days = c.Days }); }
            if (res.Library[at].Anchor != null) { Refine(res, at, made, match, rules, c); return; }
            // Laid as the library's own, so that players' maps that name its places stay right.
            Tile old = res.Library[at], laid = fit.Move(made);
            // A whole room is never replaced by part of one, however good the part is.
            bool better = made.Quality >= old.Quality + rules.Better && (made.Full || !old.Full), first = old.Votes == 0;
            var doors = old.Doors.ToList(); int added = 0;
            foreach (var d in laid.Doors) {
                int k = doors.FindIndex(o => Far(o, d) <= rules.DoorNear);
                if (k < 0) { doors.Add(d); added++; continue; }
                // The higher count, not both added: the relay keeps a player's version for months, so the next set
                // would count the same missions again.
                doors[k] = new Door { X = doors[k].X, Y = doors[k].Y, Angle = doors[k].Angle, Width = doors[k].Width, Missions = Math.Max(doors[k].Missions, d.Missions), Votes = Math.Max(doors[k].Votes, d.Votes) };
            }
            if (!better && !first && added == 0) return;
            var lines = better ? laid : old;
            res.Library[at] = c.After = new Tile { Name = old.Name.Length > 0 ? old.Name : laid.Name, Scale = old.Scale, Quality = lines.Quality, Full = lines.Full, Votes = Math.Max(old.Votes, made.Votes), Ref = old.Ref, Outline = lines.Outline, Walls = lines.Walls, Doors = doors.ToArray(), Tags = old.Tags };
            c.Before = old; c.What = better ? "better" : first ? "agreed" : "doors";
            res.Changes.Add(c);
        }
    }
}
