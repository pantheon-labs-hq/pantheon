// (2026-12-28, the owner: "Tiles should have certain tag attributes. Some tiles are for extraction, during some mission types
// it's where the defense objective spawns", "This needs to be learned by correlating EE.log data ... and map tile mission
// playback event correlation") What happens in a tile: marks such as "Spy vault" or "Start", each for one mission type. Compiled
// together with PantheonTrailWide.cs and PantheonTileLib.cs.
// (2026-12-28, the owner: "Pantheon needs to learn where exactly in a tile where certain things are to be found") A mark has
// its exact places in the tile (TileSpot), each with the missions that had it there: places within TileTag.Near map px are one.
// Learned: after a mission its map says which tile the player stood in at the time of an event the game's log told
// (TrailWide.TagRooms); Pantheon.Tiles.psm1 says which events mark a tile, by app\data\tile-tags.json. A person's word (By
// "yes" or "no": Daedalus' page Correct tiles) stays, whatever is learned.
// A place a person set or called right stays put; one called wrong is not shown and not learned again.
// Kept in tiles\library\tags.json, beside the library and on this PC only: counts, no date, mission or path. Whole numbers only
// and no empty values, as the shared sets' reader wants them.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;

namespace Pantheon
{
    public class TileTags
    {
        public const int MostOfTile = 16, Most = 6000, MostLearned = 16, MostSpots = 32;   // (places of one mark: learned ones, and with a person's)
        // One tile's: Met: the missions of each type that showed it.
        public class Of { public SortedDictionary<string, int> Met = new SortedDictionary<string, int>(StringComparer.Ordinal); public List<TileTag> Tags = new List<TileTag>(); }
        public SortedDictionary<string, Of> Tiles = new SortedDictionary<string, Of>(StringComparer.Ordinal);

        // TrailWide teaches through this, so that whoever compiles the library alone needs none of this file.
        public static void Use() { TileLib.Teach = Learn; TileLib.TagsOf = Share; }
        static readonly object Gate = new object();
        public static string PathOf(string lib) { return Path.Combine(Path.GetDirectoryName(lib), "tags.json"); }
        static bool Good(string s, string rule) { return s != null && Regex.IsMatch(s, rule); }
        static bool Kind(string s) { return Good(s, @"\A[a-z][a-z-]{0,31}\z"); }
        static bool Mission(string s) { return Good(s, @"\A(MT_[A-Z_]{1,36})?\z"); }
        static bool Label(string s) { return Good(s, @"\A[A-Za-z0-9]{0,8}\z"); }
        static bool Ref(string s) { return Good(s, @"\A[A-Za-z0-9_-]{12}\z"); }

        // ---- the file ------------------------------------------------------------------------------------------------
        // Null when it cannot be read: nothing is written over it then.
        public static TileTags Read(string file)
        {
            var o = new TileTags(); if (!File.Exists(file)) return o;
            try
            {
                var d = (Dictionary<string, object>)new TileCommon.Json(File.ReadAllText(file)).Whole(); if ((int)d["v"] != 1) return null;
                foreach (var t in (Dictionary<string, object>)d["tiles"])
                {
                    if (!Ref(t.Key)) return null; var q = (Dictionary<string, object>)t.Value; var of = new Of(); foreach (var m in (Dictionary<string, object>)q["met"]) of.Met[m.Key == "ANY" ? "" : m.Key] = (int)m.Value;
                    foreach (var x in (List<object>)q["tags"])
                    {
                        var e = (Dictionary<string, object>)x; object v; var g = new TileTag { Kind = (string)e["kind"], Mission = (string)e["mission"], Label = (string)e["label"], By = (string)e["by"], N = (int)e["n"] };
                        if (e.TryGetValue("spots", out v)) { var s = (List<object>)v; for (int i = 0; i + 4 < s.Count; i += 5) g.Spots.Add(new TileSpot { X = (int)s[i], Y = (int)s[i + 1], N = (int)s[i + 2], Own = (int)s[i + 3] == 1, By = (int)s[i + 4] == 1 ? "yes" : (int)s[i + 4] == 2 ? "no" : "" }); }
                        // (before there were spots a mark had one place, the mean of all: worth keeping only where a person gave it)
                        else if (g.By == "yes" && g.N == 0 && e.TryGetValue("at", out v)) g.Spots.Add(new TileSpot { X = (int)((List<object>)v)[0], Y = (int)((List<object>)v)[1], By = "yes" });
                        if (!Kind(g.Kind) || !Mission(g.Mission) || !Label(g.Label)) return null; of.Tags.Add(g);
                    }
                    o.Tiles[t.Key] = of;
                }
                return o;
            }
            catch (Exception) { return null; }
        }
        static string Str(string s) { return "\"" + s + "\""; }   // (only words that passed the rules above come here)
        static string Num(int n) { return n.ToString(CultureInfo.InvariantCulture); }
        static void Write(StringBuilder o, TileTag g, int of, bool page)
        {
            o.Append("{\"kind\":").Append(Str(g.Kind)).Append(",\"mission\":").Append(Str(g.Mission)).Append(",\"label\":").Append(Str(g.Label)).Append(",\"by\":").Append(Str(g.By)).Append(",\"n\":").Append(Num(g.N));
            if (page) o.Append(",\"of\":").Append(Num(Math.Max(g.N, of))); if (g.Spots.Count > 0) o.Append(",\"spots\":["); int n = 0;
            // (one flat list in the kept file: its reader goes no deeper)
            foreach (var s in Strongest(g)) o.Append(n++ > 0 ? "," : "").Append(page ? "[" : "").Append(Num(s.X)).Append(',').Append(Num(s.Y)).Append(',').Append(Num(s.N)).Append(',').Append(s.Own ? "1," : "0,").Append(s.By == "yes" ? "1" : s.By == "no" ? "2" : "0").Append(page ? "]" : "");
            o.Append(n > 0 ? "]}" : "}");
        }
        // A person's first, then the most seen; the ones called wrong last.
        static List<TileSpot> Strongest(TileTag g)
        {
            var o = new List<TileSpot>(g.Spots); Func<TileSpot, int> rank = delegate(TileSpot s) { return s.By == "yes" ? 0 : s.By == "no" ? 2 : 1; };
            o.Sort(delegate(TileSpot a, TileSpot b) { int c = rank(a).CompareTo(rank(b)); if (c == 0) c = b.N.CompareTo(a.N); if (c == 0) c = a.X.CompareTo(b.X); return c != 0 ? c : a.Y.CompareTo(b.Y); }); return o;
        }
        void Save(string file)
        {
            Trim(); var o = new StringBuilder("{\"v\":1,\"tiles\":{"); int n = 0;
            foreach (var t in Tiles)
            {
                if (n++ > 0) o.Append(','); o.Append(Str(t.Key)).Append(":{\"met\":{"); int k = 0; foreach (var m in t.Value.Met) { if (k++ > 0) o.Append(','); o.Append(Str(m.Key == "" ? "ANY" : m.Key)).Append(':').Append(Num(m.Value)); }
                o.Append("},\"tags\":["); k = 0; foreach (var g in t.Value.Tags) { if (k++ > 0) o.Append(','); Write(o, g, 0, false); } o.Append("]}");
            }
            string s = o.Append("}}").ToString(); Directory.CreateDirectory(Path.GetDirectoryName(file)); File.WriteAllText(file + ".new", s, new UTF8Encoding(false)); if (File.Exists(file)) File.Replace(file + ".new", file, null); else File.Move(file + ".new", file);
        }
        // Bounds: a tile's least seen learned marks go first, then the tiles that say the least. A person's word stays.
        void Trim()
        {
            foreach (var t in Tiles.Values) foreach (var g in t.Tags) while (true)
            {
                int learned = 0; TileSpot few = null; foreach (var s in g.Spots) if (s.By == "") { learned++; if (few == null || s.N < few.N) few = s; } if (few == null || (learned <= MostLearned && g.Spots.Count <= MostSpots)) break; g.Spots.Remove(few);
            }
            foreach (var t in Tiles.Values) while (t.Tags.Count > MostOfTile) { var out1 = t.Tags.Find(delegate(TileTag g) { return Free(g) && !t.Tags.Exists(delegate(TileTag h) { return Free(h) && h.N < g.N; }); }); if (out1 == null) break; t.Tags.Remove(out1); }
            if (Tiles.Count <= Most) return; var least = new List<string>(Tiles.Keys); least.RemoveAll(delegate(string r) { return Tiles[r].Tags.Exists(delegate(TileTag g) { return !Free(g); }); });
            least.Sort(delegate(string a, string b) { int c = Tiles[a].Tags.Count.CompareTo(Tiles[b].Tags.Count); return c != 0 ? c : string.CompareOrdinal(a, b); }); foreach (string r in least) { if (Tiles.Count <= Most) break; Tiles.Remove(r); }
        }
        static bool Free(TileTag g) { return g.By == "" && !g.Spots.Exists(delegate(TileSpot s) { return s.By != ""; }); }   // no person said a word on it
        TileTag Find(string tile, string kind, string mission, string label) { Of t; return Tiles.TryGetValue(tile, out t) ? t.Tags.Find(delegate(TileTag g) { return g.Kind == kind && g.Mission == mission && g.Label == label; }) : null; }
        Of At(string tile) { Of t; if (!Tiles.TryGetValue(tile, out t)) Tiles[tile] = t = new Of(); return t; }

        // ---- for other players ---------------------------------------------------------------------------------------
        // Each tile's marks for tiles\share-ready.json (TileLib.Ready): the list as text, with nothing in it that is empty or not
        // known, and whether a person judged one of them. spots: [x, y, missions], strongest first, no missions for one a person set
        // or called right; at: the first of them; gone: [x, y] of those a person called wrong. Null when the file cannot be read.
        public static Dictionary<string, KeyValuePair<string, bool>> Share(string lib)
        {
            TileTags o; lock (Gate) o = Read(PathOf(lib)); if (o == null) return null; var all = new Dictionary<string, KeyValuePair<string, bool>>();
            foreach (var t in o.Tiles)
            {
                if (t.Value.Tags.Count == 0) continue; var s = new StringBuilder("["); bool said = false;
                foreach (var g in t.Value.Tags)
                {
                    int of; t.Value.Met.TryGetValue(g.Mission, out of); said |= !Free(g); if (s.Length > 1) s.Append(','); s.Append("{\"kind\":").Append(Str(g.Kind));
                    if (g.Mission != "") s.Append(",\"mission\":").Append(Str(g.Mission)); if (g.Label != "") s.Append(",\"label\":").Append(Str(g.Label)); if (g.N > 0) s.Append(",\"n\":").Append(Num(g.N)).Append(",\"of\":").Append(Num(Math.Max(g.N, of)));
                    var on = Strongest(g); var off = on.FindAll(delegate(TileSpot q) { return q.By == "no"; }); on.RemoveAll(off.Contains); if (g.By == "no") { on.Clear(); off.Clear(); }
                    if (on.Count > 0) { s.Append(",\"at\":[").Append(Num(on[0].X)).Append(',').Append(Num(on[0].Y)).Append("],\"spots\":["); int k = 0; foreach (var q in on) s.Append(k++ > 0 ? ",[" : "[").Append(Num(q.X)).Append(',').Append(Num(q.Y)).Append(',').Append(Num(q.By == "yes" ? 0 : q.N)).Append(']'); s.Append(']'); }
                    if (off.Count > 0) { s.Append(",\"gone\":["); int k = 0; foreach (var q in off) s.Append(k++ > 0 ? ",[" : "[").Append(Num(q.X)).Append(',').Append(Num(q.Y)).Append(']'); s.Append(']'); }
                    if (g.By != "") s.Append(",\"by\":").Append(Str(g.By)); s.Append('}');
                }
                all[t.Key] = new KeyValuePair<string, bool>(s.Append(']').ToString(), said);
            }
            return all;
        }
        // The list for other players after a change here, beside everything else; several changes in a row are written once.
        static readonly HashSet<string> Waits = new HashSet<string>();
        static void ShareLater(string lib)
        {
            lock (Waits) if (!Waits.Add(lib)) return;
            System.Threading.ThreadPool.QueueUserWorkItem(delegate(object none) { System.Threading.Thread.Sleep(500); lock (Waits) Waits.Remove(lib); try { TrailWide.ShareAgain(lib); } catch (Exception) { } });   // (else written with the next mission)
        }

        // ---- learning ------------------------------------------------------------------------------------------------
        // now: what the mission taught; before: what it taught when its map was made last time (null: it was not). The library was
        // set back to what it was before that time, so the drawings' moves are taken back too.
        public static void Learn(string lib, TileTaught now, TileTaught before)
        {
            if (before == null && now.Seen.Count == 0 && now.Moves.Count == 0) return;
            lock (Gate)
            {
                string file = PathOf(lib); var o = Read(file); if (o == null) throw new InvalidDataException("the file of tile tags could not be read");
                if (before != null) { o.Count(before, -1); for (int i = before.Moves.Count - 1; i >= 0; i--) if (before.Moves[i].From == before.Moves[i].To) o.Move(before.Moves[i].Back()); }
                foreach (var m in now.Moves) o.Move(m); o.Count(now, 1); o.Save(file);
            }
        }
        void Count(TileTaught t, int by)
        {
            if (t.Mission != "") foreach (string r in t.Seen) { var o = At(r); int n; o.Met.TryGetValue(t.Mission, out n); if (n + by > 0) o.Met[t.Mission] = n + by; else o.Met.Remove(t.Mission); }
            foreach (var q in t.Tags)
            {
                var g = Find(q.Key, q.Value.Kind, q.Value.Mission, q.Value.Label); if (g == null) { if (by < 0) continue; g = new TileTag { Kind = q.Value.Kind, Mission = q.Value.Mission, Label = q.Value.Label }; At(q.Key).Tags.Add(g); }
                g.N = Math.Max(0, g.N + by); foreach (var s in q.Value.Spots) if (by > 0) Seen(g, s); else Unseen(g, s);
                if (g.N == 0 && g.By == "" && !g.Spots.Exists(delegate(TileSpot s) { return s.By != ""; })) At(q.Key).Tags.Remove(g);
            }
            foreach (string r in t.Seen) if (Tiles.ContainsKey(r) && Tiles[r].Met.Count == 0 && Tiles[r].Tags.Count == 0) Tiles.Remove(r);
        }
        // One mission more had a thing at s: its known place there, or a new one. Where the player stood, the mean of the missions
        // is the best guess; a place out of the log is the thing's own and counts over that; one a person set stays as it is.
        const int Weight = 10;
        static void Seen(TileTag g, TileSpot s)
        {
            var had = g.At(s.X, s.Y, TileTag.Near); if (had == null) { g.Spots.Add(s.Copy()); return; }
            if (had.By == "")
            {
                if (s.Own && !had.Own) { had.X = s.X; had.Y = s.Y; had.Own = true; }
                else if (s.Own == had.Own) { double w = Math.Min(had.N, Weight); had.X = (int)Math.Round((had.X * w + s.X) / (w + 1)); had.Y = (int)Math.Round((had.Y * w + s.Y) / (w + 1)); }
            }
            had.N += s.N;
        }
        static void Unseen(TileTag g, TileSpot s)
        {
            var had = g.At(s.X, s.Y, TileTag.Near); if (had == null || had.N == 0) return; had.N = Math.Max(0, had.N - s.N); if (had.By != "") return; if (had.N == 0) { g.Spots.Remove(had); return; }
            if (s.Own == had.Own && had.N < Weight) { had.X = (int)Math.Round((had.X * (had.N + 1.0) - s.X) / had.N); had.Y = (int)Math.Round((had.Y * (had.N + 1.0) - s.Y) / had.N); }
        }
        // A tile's drawing turned or shifted: its places go along. A tile that turned out to be another: its marks go there, with
        // their places when it is known how the one lies on the other.
        void Move(TileMove m)
        {
            Of a; if (!Tiles.TryGetValue(m.From, out a)) return;
            foreach (var g in a.Tags) { if (!m.Told) { g.Spots.Clear(); continue; } foreach (var s in g.Spots) { double x = s.X, y = s.Y; m.Point(ref x, ref y); s.X = (int)Math.Round(x); s.Y = (int)Math.Round(y); } }
            if (m.From == m.To) return; Tiles.Remove(m.From); var b = At(m.To); foreach (var q in a.Met) { int n; b.Met.TryGetValue(q.Key, out n); b.Met[q.Key] = n + q.Value; }
            foreach (var g in a.Tags)
            {
                var h = Find(m.To, g.Kind, g.Mission, g.Label); if (h == null) { b.Tags.Add(g); continue; } h.N += g.N; if (h.By == "") h.By = g.By;
                foreach (var s in g.Spots) { var had = h.At(s.X, s.Y, TileTag.Near); if (had == null || s.By == "") { Seen(h, s); continue; } if (had.By == "") { had.X = s.X; had.Y = s.Y; had.By = s.By; } had.N += s.N; }
            }
        }
        // What was learned is let go, as before the kept missions are all read again; a person's words stay.
        public static void Forget(string lib)
        {
            lock (Gate)
            {
                string file = PathOf(lib); var o = Read(file); if (o == null) throw new InvalidDataException("the file of tile tags could not be read"); var refs = new List<string>(o.Tiles.Keys);
                foreach (string r in refs) { var t = o.Tiles[r]; t.Met.Clear(); foreach (var g in t.Tags) { g.N = 0; g.Spots.RemoveAll(delegate(TileSpot s) { return s.By == ""; }); foreach (var s in g.Spots) s.N = 0; } t.Tags.RemoveAll(delegate(TileTag g) { return g.By == "" && g.Spots.Count == 0; }); if (t.Tags.Count == 0) o.Tiles.Remove(r); }
                o.Save(file);
            }
        }

        // ---- a person's word -----------------------------------------------------------------------------------------
        // what: "yes" (right, or a new one), "no" (wrong), "back" (the word taken back: only what was learned is left). at: where
        // it is, map px from the tile's middle, or null. Of one place of it: "spot" (it is here, which also says yes to the mark),
        // "spot-no" (not here: not shown and not learned again), "spot-back" (the word on it taken back), "spot-move" (it is at
        // `to` instead). Returns what is wrong with it, "" when it was done.
        static bool Place(int[] at) { return at != null && at.Length == 2 && Math.Abs(at[0]) <= 2000 && Math.Abs(at[1]) <= 2000; }
        public static string Change(string lib, string tile, string what, string kind, string mission, string label, int[] at, int[] to)
        {
            bool one = what.StartsWith("spot", StringComparison.Ordinal);
            if (!Ref(tile) || !Kind(kind) || !Mission(mission) || !Label(label) || (at != null && !Place(at)) || (one && at == null) || (what == "spot-move" && !Place(to))) return "This tag could not be read.";
            lock (Gate)
            {
                string file = PathOf(lib); var o = Read(file); if (o == null) return "The file of tile tags could not be read, so nothing was changed."; var g = o.Find(tile, kind, mission, label);
                if (g == null) { if (what != "yes" && what != "spot") return "This tag is no longer there."; if (o.At(tile).Tags.Count >= MostOfTile) return "A tile can have " + MostOfTile + " tags at most."; g = new TileTag { Kind = kind, Mission = mission, Label = label }; o.At(tile).Tags.Add(g); }
                if (one)
                {
                    var s = g.At(at[0], at[1], TileTag.Near); if (s == null && what != "spot") return "This spot is no longer there."; bool more = s == null || what == "spot-move"; if (more && g.Spots.FindAll(delegate(TileSpot q) { return q.By != ""; }).Count >= MostSpots) return "A tag can have " + MostSpots + " spots at most.";
                    if (what == "spot") { if (s == null) g.Spots.Add(s = new TileSpot { X = at[0], Y = at[1] }); s.By = "yes"; g.By = "yes"; }
                    else if (what == "spot-move")
                    {
                        // (missions that had it at the old place would bring it back, so that place is called wrong)
                        bool far = (to[0] - s.X) * (to[0] - s.X) + (to[1] - s.Y) * (to[1] - s.Y) > TileTag.Near * TileTag.Near; if (far && s.N > 0) { s.By = "no"; g.Spots.Add(s = new TileSpot()); } s.X = to[0]; s.Y = to[1]; s.By = "yes"; g.By = "yes";
                    }
                    else if (s.N == 0) g.Spots.Remove(s); else s.By = what == "spot-no" ? "no" : "";
                }
                else { g.By = what == "back" ? "" : what == "no" ? "no" : "yes"; if (what == "yes" && at != null && g.Spots.Count == 0) g.Spots.Add(new TileSpot { X = at[0], Y = at[1], By = "yes" }); }
                if (g.N == 0 && (what == "back" || Free(g))) o.At(tile).Tags.Remove(g);   // (a mark no mission taught goes with its places when the word is taken back)
                o.Save(file); ShareLater(lib); return "";
            }
        }
        // For the page: { "<tile>": [{ kind, mission, label, by, n, of, spots: [[x, y, missions, 1 the thing's own place or 0 the player's, 1 right 2 wrong 0 learned]] }] }; null when the file cannot be read.
        public static string Page(string lib)
        {
            TileTags o; lock (Gate) o = Read(PathOf(lib)); if (o == null) return null; var s = new StringBuilder("{"); int n = 0;
            foreach (var t in o.Tiles) { if (t.Value.Tags.Count == 0) continue; if (n++ > 0) s.Append(','); s.Append(Str(t.Key)).Append(":["); int k = 0; foreach (var g in t.Value.Tags) { int of; t.Value.Met.TryGetValue(g.Mission, out of); if (k++ > 0) s.Append(','); Write(s, g, of, true); } s.Append(']'); }
            return s.Append('}').ToString();
        }
    }
}
