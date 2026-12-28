// The common map tiles (2026-12-27, the owner: "I want the map tiles to be something that syncs independently from pantheon
// updates, but I want the latest map tiles to also be shipped with the pantheon download"): rooms of the game's levels as
// many players' maps agree on them, one file for each planet and kind of level. Compiled together with PantheonTileLib.cs,
// whose drawing and matching it uses and whose library (the player's own tiles) it only reads.
// Here: such a file read and written, which of its rooms this player has mapped already (those are not shown twice), and
// the others as the tiles page shows them. No network access; Pantheon.TileSync.psm1 fetches the files.
// What it refuses: a file with anything out of shape or out of bounds in it, as a whole. The files come from the internet,
// so nothing in them is trusted: only whole numbers, and names in the game's own pattern, ever get past Read.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Pantheon
{
    // A tile in the record players' tiles are sent in (Pantheon.TileShare.psm1 says each field). Votes: how many networks
    // agreed on it; 0: a first version, from one PC. Reviewed: Pantheon's maker checked its borders and doors.
    public class CommonTile { public string Ref = "", Name = ""; public int Scale, Q, Looks, Missions, Votes; public bool Full, Reviewed; public int[][] Lines = new int[0][], Doors = new int[0][]; public List<CommonTag> Tags = new List<CommonTag>(); }
    // What happens in the room (2026-12-28): Kind, a word of app/data/tile-tags.json; Mission, the game's code of the type of mission
    // ("": any); Label, a letter or number (vault A). Votes: how many networks agreed on it, 0: Pantheon's maker said so. Often: in how
    // many of a hundred such missions players saw it there, 0: not known. At: where, as a door is given; null when not known.
    // Spots: each exact place of it (a vault's consoles), strongest first, as x, y, votes, x, y, votes, ...; none when only At is known.
    public class CommonTag { public string Kind = "", Mission = "", Label = ""; public int Votes, Often; public int[] At, Spots = new int[0]; public bool Like(CommonTag g) { return Kind == g.Kind && Mission == g.Mission && Label == g.Label; } }
    // Retired: pieces the maker found wrong (two rooms joined, a room cut short): only their lines, so that the merging leaves
    // them out for good.
    // Name: "KuvaFortress_Grineer"; Place: the star chart's words for the first half; Folder: the game's own for the second.
    public class CommonSet { public string Name = "", Place = "", Folder = ""; public List<CommonTile> Tiles = new List<CommonTile>(), Retired = new List<CommonTile>(); }

    public static class TileCommon
    {
        const int MostTiles = 1200, MostOutline = 128, MostWallPoints = 1024, MostDoors = 32, MostTags = 16, MostSpots = 32, Span = 32767, Wide = 2000;

        // ---- a file --------------------------------------------------------------------------------------------------
        public static CommonSet Read(string text)
        {
            try
            {
                var d = (Dictionary<string, object>)new Json(text).Whole(); var o = new CommonSet { Name = (string)d["set"], Place = (string)d["place"], Folder = (string)d["folder"] };
                if ((int)d["v"] != 1 || !Regex.IsMatch(o.Name, @"\A[A-Za-z][A-Za-z0-9_]{0,59}\z") || !Regex.IsMatch(o.Folder, @"\A[A-Za-z][A-Za-z0-9]{0,39}\z") || !Regex.IsMatch(o.Place, @"\A\p{L}[\p{L}0-9 '-]{0,39}\z") || !o.Name.EndsWith("_" + o.Folder, StringComparison.Ordinal)) return null;
                var refs = new HashSet<string>(); var all = (List<object>)d["tiles"]; if (all.Count > MostTiles) return null;
                foreach (var x in all) { var t = Tile((Dictionary<string, object>)x); if (t == null || !refs.Add(t.Ref)) return null; o.Tiles.Add(t); }
                if (d.ContainsKey("retired")) { all = (List<object>)d["retired"]; if (all.Count > MostTiles) return null; foreach (var x in all) { var e = (Dictionary<string, object>)x; var t = new CommonTile { Scale = In(e["scale"], 0, 100000), Lines = Walls(e) }; if (t.Lines == null) return null; o.Retired.Add(t); } }
                return o;
            }
            catch (Exception) { return null; }   // (a missing field, a text where a number belongs, no JSON at all)
        }
        static CommonTile Tile(Dictionary<string, object> d)
        {
            var t = new CommonTile { Ref = (string)d["ref"], Name = (string)d["name"], Scale = In(d["scale"], 0, 100000), Q = In(d["q"], 0, 100), Full = In(d["full"], 0, 1) == 1, Looks = In(d["looks"], 1, 1000000), Missions = In(d["missions"], 1, 100000), Votes = In(d["votes"], 0, 100000), Reviewed = d.ContainsKey("reviewed") && In(d["reviewed"], 0, 1) == 1 };
            if (!Regex.IsMatch(t.Ref, @"\A[A-Za-z0-9_-]{12}\z") || !Regex.IsMatch(t.Name, @"\A([A-Za-z][A-Za-z0-9_]{0,79}(/[A-Za-z][A-Za-z0-9_]{0,79})?)?\z")) return null;
            t.Lines = Walls(d); if (t.Lines == null) return null;
            var doors = (List<object>)d["doors"]; if (doors.Count > MostDoors) return null; t.Doors = new int[doors.Count][];
            for (int i = 0; i < doors.Count; i++) { var q = (List<object>)doors[i]; if (q.Count != 5) return null; t.Doors[i] = new[] { In(q[0], -Span, Span), In(q[1], -Span, Span), In(q[2], 0, 359), In(q[3], 1, Wide), In(q[4], 1, int.MaxValue) }; }
            if (d.ContainsKey("tags")) { var all = (List<object>)d["tags"]; if (all.Count > MostTags) return null; foreach (var x in all) { var g = Tag((Dictionary<string, object>)x); if (g == null) return null; t.Tags.Add(g); } }
            return t;
        }
        static CommonTag Tag(Dictionary<string, object> d)
        {
            var g = new CommonTag { Kind = (string)d["kind"], Mission = d.ContainsKey("mission") ? (string)d["mission"] : "", Label = d.ContainsKey("label") ? (string)d["label"] : "", Votes = In(d["votes"], 0, 100000), Often = d.ContainsKey("often") ? In(d["often"], 0, 100) : 0 };
            if (!Regex.IsMatch(g.Kind, @"\A[a-z][a-z-]{0,31}\z") || !Regex.IsMatch(g.Mission, @"\A(MT_[A-Z_]{1,40})?\z") || !Regex.IsMatch(g.Label, @"\A[A-Za-z0-9]{0,8}\z")) return null;
            if (d.ContainsKey("at")) { var q = (List<object>)d["at"]; if (q.Count != 2) return null; g.At = new[] { In(q[0], -Span, Span), In(q[1], -Span, Span) }; }
            if (d.ContainsKey("spots")) { var q = (List<object>)d["spots"]; if (q.Count % 3 != 0 || q.Count > 3 * MostSpots) return null; g.Spots = new int[q.Count]; for (int i = 0; i < q.Count; i++) g.Spots[i] = i % 3 == 2 ? In(q[i], 0, 100000) : In(q[i], -Span, Span); }
            return g;
        }
        // The outline, then the inner walls; null when it is wider than a drawing may be (TileMatch.Draw).
        static int[][] Walls(Dictionary<string, object> d)
        {
            var lines = new List<int[]> { Line(d["outline"], 3, MostOutline) }; int left = MostWallPoints; foreach (var w in (List<object>)d["walls"]) { var l = Line(w, 2, left); left -= l.Length / 2; lines.Add(l); }
            int[] box = Box(lines.ToArray()); return box[2] - box[0] > Wide || box[3] - box[1] > Wide ? null : lines.ToArray();
        }
        static int In(object v, int low, int high) { int i = (int)v; if (i < low || i > high) throw new InvalidDataException(); return i; }
        static int[] Line(object v, int least, int most)
        {
            var l = (List<object>)v; if (l.Count % 2 != 0 || l.Count < 2 * least || l.Count > 2 * most) throw new InvalidDataException(); var o = new int[l.Count]; long x = 0, y = 0;
            for (int i = 0; i < l.Count; i += 2) { o[i] = In(l[i], -2 * Span, 2 * Span); o[i + 1] = In(l[i + 1], -2 * Span, 2 * Span); x += o[i]; y += o[i + 1]; if (Math.Abs(x) > Span || Math.Abs(y) > Span) throw new InvalidDataException(); } return o;
        }
        static int[] Box(int[][] lines)
        {
            var b = new[] { int.MaxValue, int.MaxValue, int.MinValue, int.MinValue }; foreach (var l in lines) { int x = 0, y = 0; for (int i = 0; i + 1 < l.Length; i += 2) { x += l[i]; y += l[i + 1]; b[0] = Math.Min(b[0], x); b[1] = Math.Min(b[1], y); b[2] = Math.Max(b[2], x); b[3] = Math.Max(b[3], y); } } return b;
        }
        // The same tiles always give the same text, so a set nobody changed keeps its file.
        public static string Write(CommonSet s)
        {
            var o = new StringBuilder("{\"v\":1,\"set\":\"" + s.Name + "\",\"place\":\"" + s.Place + "\",\"folder\":\"" + s.Folder + "\",\"tiles\":["); int n = 0;
            foreach (var t in s.Tiles)
            {
                o.Append(n++ > 0 ? ",\n" : "\n").Append("{\"ref\":\"" + t.Ref + "\",\"name\":\"" + t.Name + "\",\"scale\":" + N(t.Scale) + ",\"q\":" + N(t.Q) + ",\"full\":" + (t.Full ? "1" : "0") + ",\"looks\":" + N(t.Looks) + ",\"missions\":" + N(t.Missions) + ",\"votes\":" + N(t.Votes) + (t.Reviewed ? ",\"reviewed\":1" : "")); Shape(o, t.Lines); o.Append(",\"doors\":["); for (int i = 0; i < t.Doors.Length; i++) o.Append(i > 0 ? "," : "").Append(Ints(t.Doors[i])); o.Append(']'); if (t.Tags.Count > 0) o.Append(",\"tags\":" + Tags(t.Tags, null)); o.Append('}');
            }
            o.Append("\n]"); if (s.Retired.Count > 0) { n = 0; o.Append(",\"retired\":["); foreach (var t in s.Retired) { o.Append(n++ > 0 ? ",\n" : "\n").Append("{\"scale\":" + N(t.Scale)); Shape(o, t.Lines); o.Append('}'); } o.Append("\n]"); }
            return o.Append("}\n").ToString();
        }
        static void Shape(StringBuilder o, int[][] lines) { o.Append(",\"outline\":" + Ints(lines[0]) + ",\"walls\":["); for (int i = 1; i < lines.Length; i++) o.Append(i > 1 ? "," : "").Append(Ints(lines[i])); o.Append(']'); }
        // A list of tags. at: a place as whoever reads it has it, for the page, which also gets each spot as a list of its own;
        // null: the set's file, whose reader takes no deeper lists.
        static string Tags(IList<CommonTag> l, Func<int, int, int[]> at)
        {
            var o = new StringBuilder("["); int n = 0;
            foreach (var g in l) { var p = g.At == null || at == null ? g.At : at(g.At[0], g.At[1]); o.Append(n++ > 0 ? "," : "").Append("{\"kind\":\"" + g.Kind + "\"" + (g.Mission == "" ? "" : ",\"mission\":\"" + g.Mission + "\"") + (g.Label == "" ? "" : ",\"label\":\"" + g.Label + "\"") + ",\"votes\":" + N(g.Votes) + (g.Often > 0 ? ",\"often\":" + N(g.Often) : "") + (p == null ? "" : ",\"at\":" + Ints(p)) + Spots(g.Spots, at) + "}"); }
            return o.Append(']').ToString();
        }
        static string Spots(int[] v, Func<int, int, int[]> at)
        {
            if (v.Length == 0) return ""; if (at == null) return ",\"spots\":" + Ints(v); var o = new List<string>();
            for (int i = 0; i < v.Length; i += 3) { var p = at(v[i], v[i + 1]); o.Add(Ints(new[] { p[0], p[1], v[i + 2] })); } return ",\"spots\":[" + string.Join(",", o.ToArray()) + "]";
        }
        static string N(int v) { return v.ToString(CultureInfo.InvariantCulture); }
        static string Ints(int[] v) { return "[" + string.Join(",", Array.ConvertAll(v, N)) + "]"; }

        // ---- the player's own ----------------------------------------------------------------------------------------
        // Which common tiles the player has mapped. First a line of the common tiles looked at ("* <ref>:<sum of its lines> ..."),
        // then one for each own tile, "<its ref> <its mark> <common ref>@<how it lies on that one: turn, dx, dy, scale> ...". was: the lines from the last time, so only what
        // changed on either side is compared again (a comparison tries every turn). null when stop said so. As when players'
        // tiles are merged: by their lines, a wider reach than on one PC, and only within the game's own folder, over every
        // place (rooms repeat across planets).
        public const double Same = 0.8; const double Alike = 1.4;   // Alike: rooms whose greatest widths differ more can't match
        public static string[] Mine(string library, IList<CommonSet> sets, IList<string> was, Func<bool> stop)
        {
            var o = new List<string>(); if (!File.Exists(library)) return o.ToArray(); byte[] b; using (var f = new FileStream(library, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) { b = new byte[f.Length]; int n = 0, k; while (n < b.Length && (k = f.Read(b, n, b.Length - n)) > 0) n += k; }
            var lib = TileLib.From(b); if (lib == null) return o.ToArray(); int scale = (int)Math.Round(100 * lib.Scale);
            var old = new Dictionary<string, string[]>(); var seen = new HashSet<string>();
            foreach (var l in was ?? new string[0]) { var p = l.Split(' '); if (p[0] == "*") seen.UnionWith(p); else if (p.Length > 1) old[p[0] + " " + p[1]] = p; }
            var head = new StringBuilder("*"); var known = new HashSet<string>(); var drawn = new Dictionary<CommonTile, TileSheet>(); var wide = new Dictionary<CommonTile, double>(); var mid = new Dictionary<CommonTile, double[]>();
            foreach (var s in sets) foreach (var t in s.Tiles) { string mark = t.Ref + ":" + Sum(t.Lines).ToString("x8", CultureInfo.InvariantCulture); head.Append(' ').Append(mark); if (seen.Contains(mark)) known.Add(t.Ref); wide[t] = TileShape.Across(t.Lines[0]); }
            o.Add(head.ToString());
            foreach (var t in lib.Tiles)
            {
                if (stop != null && stop()) return null; string key = t.Ref + " " + t.W + "x" + t.H + "/" + t.Q + "/" + t.Looks; string[] had; old.TryGetValue(key, out had);
                TileSheet a = null; double across = 0, ax = 0, ay = 0, bx, by; bool asked = false; var line = new StringBuilder(key);
                foreach (var s in sets)
                {
                    if (s.Folder != t.Set) continue;
                    foreach (var c in s.Tiles)
                    {
                        if (had != null && known.Contains(c.Ref)) { string same = Array.Find(had, p => p == c.Ref || p.StartsWith(c.Ref + "@", StringComparison.Ordinal)); if (same != null) line.Append(' ').Append(same); continue; }
                        if (!asked) { asked = true; var l = t.Lines ?? TileShape.Of(t); if (l.Length > 0) { a = TileMatch.Draw(l, out ax, out ay); across = TileShape.Across(l[0]); } }
                        if (a == null) break; if (across > Alike * wide[c] || wide[c] > Alike * across) continue; if (stop != null && stop()) return null;
                        TileSheet d; if (!drawn.TryGetValue(c, out d)) { drawn[c] = d = TileMatch.Draw(c.Lines, out bx, out by); mid[c] = new[] { bx, by }; } if (d == null) continue;
                        var f = TileMatch.Fit(a, d, scale > 0 && c.Scale > 0 ? new[] { c.Scale / (double)scale } : new[] { 1, 0.98, 1.02, 0.96, 1.04, 0.94, 1.06 }, TileMatch.Between); if (f.Score < Same) continue;
                        // (as TileMatch.Records says it: from the own tile's lines to the common one's)
                        double r = f.Turn * Math.PI / 180, cos = Math.Cos(r) * f.Scale, sin = Math.Sin(r) * f.Scale; bx = mid[c][0]; by = mid[c][1];
                        line.Append(' ').Append(c.Ref).Append('@').Append(string.Join(",", Array.ConvertAll(new[] { f.Turn, f.X + bx - (cos * ax - sin * ay), f.Y + by - (sin * ax + cos * ay), f.Scale }, v => v.ToString("0.###", CultureInfo.InvariantCulture))));
                    }
                }
                o.Add(line.ToString());
            }
            return o.ToArray();
        }
        // The common tags of the rooms the player has mapped, laid on the player's own tiles: { "<own ref>": [tag, ...] }, "at" in map
        // px from the middle of the own tile's drawing, "spots" too. mine: Mine's lines. A room that two common tiles match gets each tag
        // once, with the spots of both.
        public static string OwnTags(IList<CommonSet> sets, IList<string> mine)
        {
            var by = new Dictionary<string, CommonTile>(); foreach (var s in sets) foreach (var t in s.Tiles) if (t.Tags.Count > 0) by[t.Ref] = t;
            var o = new StringBuilder("{"); int n = 0;
            foreach (var l in mine)
            {
                var p = l.Split(' '); if (p[0] == "*" || p[0] == "#") continue; var got = new List<CommonTag>();
                for (int i = 2; i < p.Length && by.Count > 0; i++)
                {
                    int k = p[i].IndexOf('@'); CommonTile t; if (k < 0 || !by.TryGetValue(p[i].Substring(0, k), out t)) continue;
                    var f = Array.ConvertAll(p[i].Substring(k + 1).Split(','), v => double.Parse(v, CultureInfo.InvariantCulture)); double r = f[0] * Math.PI / 180, c = Math.Cos(r), s = Math.Sin(r);
                    Func<int, int, int[]> lay = (px, py) => { double x = (px - f[1]) / f[3], y = (py - f[2]) / f[3]; return new[] { (int)Math.Round(c * x + s * y), (int)Math.Round(c * y - s * x) }; };
                    foreach (var g in t.Tags)
                    {
                        var q = got.Find(g.Like); if (q == null) got.Add(q = new CommonTag { Kind = g.Kind, Mission = g.Mission, Label = g.Label, Votes = g.Votes, Often = g.Often }); var spots = new List<int>(q.Spots);
                        for (int j = 0; j < g.Spots.Length && spots.Count < 3 * MostSpots; j += 3) { var at = lay(g.Spots[j], g.Spots[j + 1]); bool near = false; for (int m = 0; m < q.Spots.Length; m += 3) near |= Math.Abs(at[0] - q.Spots[m]) + Math.Abs(at[1] - q.Spots[m + 1]) < 12; if (!near) spots.AddRange(new[] { at[0], at[1], g.Spots[j + 2] }); }
                        q.Spots = spots.ToArray(); if (q.At == null && g.At != null) q.At = lay(g.At[0], g.At[1]);
                    }
                }
                if (got.Count > 0) o.Append(n++ > 0 ? ",\"" : "\"").Append(p[0]).Append("\":").Append(Tags(got, (x, y) => new[] { x, y }));
            }
            return o.Append('}').ToString();
        }
        static uint Sum(int[][] lines) { uint h = 2166136261; unchecked { foreach (var l in lines) { h = (h ^ (uint)l.Length) * 16777619; foreach (int v in l) h = (h ^ (uint)v) * 16777619; } } return h; }

        // ---- for the tiles page --------------------------------------------------------------------------------------
        // The common tiles but those in mine, as TileLib.Page gives the player's own, with "common": how many
        // networks agreed, "reviewed", and "tags" with their places in map px from the drawing's middle.
        public static string Page(IList<CommonSet> sets, IList<string> mine)
        {
            var have = new HashSet<string>(); foreach (var l in mine) { var p = l.Split(' '); for (int i = 2; i < p.Length; i++) have.Add(p[i].Split('@')[0]); }
            var o = new StringBuilder("["); var inv = CultureInfo.InvariantCulture; int n = 0;
            foreach (var s in sets) foreach (var t in s.Tiles)
            {
                double mx, my; if (have.Contains(t.Ref)) continue; var d = TileMatch.Draw(t.Lines, out mx, out my); if (d == null) continue;
                while (d.Doors.Count < t.Doors.Length) d.Doors.Add(new TileDoor());   // (their number tells a little room from a connector)
                o.Append(n++ > 0 ? "," : "").Append("{\"ref\":\"" + t.Ref + "\",\"tileset\":\"" + s.Name + "\",\"places\":[\"" + s.Place + "\"],\"name\":" + (t.Name == "" ? "null" : "\"" + t.Name + "\"") + ",\"maybe\":[],\"sharp\":" + N(t.Q) + ",\"full\":" + (t.Full ? "true" : "false") + ",\"shape\":\"" + TileLib.Shape(d) + "\",\"missions\":" + N(t.Missions) + ",\"common\":" + N(t.Votes) + ",\"reviewed\":" + (t.Reviewed ? "true" : "false") + ",\"w\":" + N(d.W) + ",\"h\":" + N(d.H) + ",\"doors\":[");
                for (int i = 0; i < t.Doors.Length; i++) { var q = t.Doors[i]; o.Append(i > 0 ? ",[" : "[").Append((2 * (q[0] - mx) + d.W / 2.0).ToString("0.#", inv)).Append(',').Append((2 * (q[1] - my) + d.H / 2.0).ToString("0.#", inv)).Append(',').Append(N(q[2])).Append(',').Append(N(2 * q[3])).Append(']'); } o.Append(']');
                if (t.Tags.Count > 0) o.Append(",\"tags\":" + Tags(t.Tags, (x, y) => new[] { (int)Math.Round(x - mx), (int)Math.Round(y - my) }));
                o.Append('}');
            }
            return o.Append(']').ToString();
        }
        // The drawings of one place's common tiles that page (Page's text) shows.
        public static Dictionary<string, byte[]> Pictures(IList<CommonSet> sets, string place, string page)
        {
            var o = new Dictionary<string, byte[]>(); double x, y; foreach (var s in sets) if (s.Place == place) foreach (var t in s.Tiles) if (page.IndexOf("{\"ref\":\"" + t.Ref + "\"", StringComparison.Ordinal) >= 0) { var d = TileMatch.Draw(t.Lines, out x, out y); if (d != null) o[t.Ref] = d.Png(); } return o;
        }

        // Just enough JSON for these files: objects, lists, whole numbers and plain texts (none has a backslash). Anything else throws.
        internal class Json
        {
            readonly string s; int i; public bool Loose;   // Loose: for Pantheon's own files, all numbers as double, and true and false
            public Json(string text) { s = text ?? ""; }
            public object Whole() { var v = Value(0); Skip(); if (i != s.Length) throw new InvalidDataException(); return v; }
            void Skip() { while (i < s.Length && (s[i] == ' ' || s[i] == '\n' || s[i] == '\r' || s[i] == '\t')) i++; }
            char Next() { Skip(); if (i >= s.Length) throw new InvalidDataException(); return s[i]; }
            bool More(char end) { char c = Next(); i++; if (c == end) return false; if (c != ',') throw new InvalidDataException(); return true; }
            string Text() { int from = ++i; while (i < s.Length && s[i] != '"') { if (s[i] == '\\' || s[i] < ' ' || i - from > 200) throw new InvalidDataException(); i++; } if (i >= s.Length) throw new InvalidDataException(); return s.Substring(from, i++ - from); }
            object Value(int deep)
            {
                if (deep > 6) throw new InvalidDataException(); char c = Next();
                if (c == '"') return Text();
                if (c == '[') { var o = new List<object>(); i++; if (Next() == ']') { i++; return o; } do o.Add(Value(deep + 1)); while (More(']')); return o; }
                if (c == '{') { var o = new Dictionary<string, object>(StringComparer.Ordinal); i++; if (Next() == '}') { i++; return o; } do { if (Next() != '"') throw new InvalidDataException(); string k = Text(); if (Next() != ':') throw new InvalidDataException(); i++; o.Add(k, Value(deep + 1)); } while (More('}')); return o; }
                if (Loose && (c == 't' || c == 'f')) { bool yes = c == 't'; string word = yes ? "true" : "false"; if (string.CompareOrdinal(s, i, word, 0, word.Length) != 0) throw new InvalidDataException(); i += word.Length; return yes; }
                if (Loose) { int start = i; while (i < s.Length && (s[i] == '-' || s[i] == '+' || s[i] == '.' || s[i] == 'e' || s[i] == 'E' || (s[i] >= '0' && s[i] <= '9'))) i++; return double.Parse(s.Substring(start, i - start), NumberStyles.Float, CultureInfo.InvariantCulture); }
                int at = i; if (c == '-') i++; while (i < s.Length && s[i] >= '0' && s[i] <= '9') i++; return int.Parse(s.Substring(at, i - at), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture);
            }
        }
    }
}
