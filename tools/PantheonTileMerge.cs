// Players' versions of one tileset's tiles, merged into the library a release ships (2026-12-25; design "Shared map
// tiles"). Runs on the maintainer's PC when a release is built, never in Pantheon and never on the relay. C# 5: Windows
// PowerShell 5.1 compiles it.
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
    public class Tile {
        public string Name = "";
        public int Scale;            // hundredths of a pixel for each metre, 0: not known
        public double Quality;
        public bool Full;            // the whole room is drawn: its lines are done, its doors stay open
        public Pt[] Outline = new Pt[0];
        public Pt[][] Walls = new Pt[0][];
        public Door[] Doors = new Door[0];
        public int Votes;            // networks that agreed; 0 = a first version, from one PC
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
                Doors = t.Doors.Select(d => { var p = Move(new Pt(d.X, d.Y)); return new Door { X = p.X, Y = p.Y, Angle = ((d.Angle + Turn) % 360 + 360) % 360, Width = d.Width * Scale, Missions = d.Missions, Votes = d.Votes }; }).ToArray() };
        }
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
        public double Better = 5;        // how much better than the library's an agreed tile must score to replace its lines
    }
    public class Change { public string What; public Tile Before, After; public int Pcs, Nets, Days; }   // What: new, better, agreed, doors
    public class Result { public List<Tile> Library = new List<Tile>(); public List<Change> Changes = new List<Change>(); public int Groups, Waiting; }

    public static class Merge {
        // library: what the last release shipped for this tileset. The result holds every tile of it: none is ever dropped.
        public static Result Run(IList<Tile> library, IList<Sample> samples, Func<Tile, Tile, Fit> match, Rules rules) {
            var res = new Result(); res.Library.AddRange(library);
            foreach (var g in Groups(samples.Where(s => s.Tile.Quality >= rules.MinQuality && Size(s.Tile) >= rules.MinSize).ToList(), match, rules)) {
                res.Groups++;
                int nets = g.Count, days = g.Select(v => v.Sample.Day).Distinct().Count(), pcs = g.Select(v => v.Sample.Pc).Distinct().Count();
                if (nets < rules.MinNets || pcs < rules.MinNets || days < rules.MinDays) { res.Waiting++; continue; }
                var made = Combine(g, rules);
                if (made == null) { res.Waiting++; continue; }
                Place(res, made, match, rules, new Change { After = made, Pcs = pcs, Nets = nets, Days = days });
            }
            return res;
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
                Outline = outline.Where(p => p != null).Select(p => p.Value).ToArray(), Doors = Doors(all, rules) };
        }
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
                if (Differ(res.Library[i], made)) continue;
                var f = match(res.Library[i], made);
                if (f.Score >= rules.MinMatch && (fit == null || f.Score > fit.Score)) { fit = f; at = i; }
            }
            if (at < 0) { res.Library.Add(made); c.What = "new"; res.Changes.Add(c); return; }
            // Laid as the library's own, so that players' maps that name its places stay right.
            Tile old = res.Library[at], laid = fit.Move(made);
            // A whole room is never replaced by part of one, however good the part is.
            bool better = made.Quality >= old.Quality + rules.Better && (made.Full || !old.Full), first = old.Votes == 0;
            var doors = old.Doors.ToList(); int added = 0;
            foreach (var d in laid.Doors) {
                int k = doors.FindIndex(o => Far(o, d) <= rules.DoorNear);
                if (k < 0) { doors.Add(d); added++; continue; }
                // The higher count, not both added: the relay keeps a player's version for months, so the next release
                // would count the same missions again.
                doors[k] = new Door { X = doors[k].X, Y = doors[k].Y, Angle = doors[k].Angle, Width = doors[k].Width, Missions = Math.Max(doors[k].Missions, d.Missions), Votes = Math.Max(doors[k].Votes, d.Votes) };
            }
            if (!better && !first && added == 0) return;
            var lines = better ? laid : old;
            res.Library[at] = c.After = new Tile { Name = old.Name.Length > 0 ? old.Name : laid.Name, Scale = old.Scale, Quality = lines.Quality, Full = lines.Full, Votes = Math.Max(old.Votes, made.Votes), Outline = lines.Outline, Walls = lines.Walls, Doors = doors.ToArray() };
            c.Before = old; c.What = better ? "better" : first ? "agreed" : "doors";
            res.Changes.Add(c);
        }
    }
}
