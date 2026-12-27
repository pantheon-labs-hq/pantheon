// Pantheon account event log helper, compiled at run time by the helper (Add-Type, helper/Pantheon.Events.psm1).
// EventPlain turns a value made in PowerShell into plain data JavaScriptSerializer writes as it is: a value a PowerShell function
// gave back comes wrapped (PSObject) and an object read with ConvertFrom-Json is a PSCustomObject; both become what they
// hold (a dictionary for an object), lists become arrays, a number that is not finite becomes null, and anything else
// its text. Done in PowerShell it took about a millisecond an event (3,000 missions: 3 s). Depth held to 12.
// (2026-12-25, memory) EventLog puts events in order, replays a source's change sets, and makes the account record's
// fields: the same steps in PowerShell made about 170 MB of throwaway memory each time, after every mission. EventFile
// reads only what was added to a month's file, once the part read before is seen to be the same, and adds lines to a copy.
// It opens only the files it is given (a month of the event log and its copy); no network access.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.IO;
using System.Management.Automation;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Pantheon
{
    public static class EventPlain
    {
        public static object Of(object value) { return Of(value, 0); }

        static object Of(object value, int depth)
        {
            if (value == null) return null;
            PSObject ps = value as PSObject;
            if (ps != null)
            {
                object b = ps.BaseObject;
                if (b is PSCustomObject)
                {
                    if (depth >= 12) return null;
                    var o = new Dictionary<string, object>();
                    foreach (PSPropertyInfo p in ps.Properties) { object pv = null; try { pv = p.Value; } catch (Exception) { pv = null; } o[p.Name] = Of(pv, depth + 1); }
                    return o;
                }
                value = b;
            }
            if (value is string || value is bool || value is int || value is long || value is short || value is byte || value is decimal) return value;
            if (value is double) { double d = (double)value; return (double.IsNaN(d) || double.IsInfinity(d)) ? null : (object)d; }
            if (value is float) { float f = (float)value; return (float.IsNaN(f) || float.IsInfinity(f)) ? null : (object)(double)f; }
            if (value is ValueType) return value.ToString();
            if (depth >= 12) return null;
            IDictionary dict = value as IDictionary;
            if (dict != null)
            {
                var o = new Dictionary<string, object>();
                foreach (DictionaryEntry e in dict) o[Convert.ToString(e.Key)] = Of(e.Value, depth + 1);
                return o;
            }
            IEnumerable list = value as IEnumerable;
            if (list != null)
            {
                var a = new List<object>();
                foreach (object x in list) a.Add(Of(x, depth + 1));
                return a.ToArray();
            }
            return value.ToString();
        }
    }

    public static class EventLog
    {
        // A replayed view: the facts, when the last change set's data was made, and how many were laid.
        public sealed class View { public Hashtable Facts; public long At; public int Count; }

        static object Bare(object v) { PSObject p = v as PSObject; return p == null || p.BaseObject is PSCustomObject ? v : p.BaseObject; }
        static string Text(object v) { v = Bare(v); if (v == null) return ""; string s = v as string; return s ?? (string)LanguagePrimitives.ConvertTo(v, typeof(string)); }
        static long Whole(object v) { v = Bare(v); if (v is long) return (long)v; if (v is int) return (int)v; return v == null ? 0 : (long)LanguagePrimitives.ConvertTo(v, typeof(long)); }
        static object Of(IDictionary d, string name) { return d.Contains(name) ? Bare(d[name]) : null; }

        // When an event's data was made, else when it was observed.
        static long Made(IDictionary e) { long t = Whole(Of(e, "sourceTime")); return t > 0 ? t : Whole(Of(e, "at")); }

        sealed class Placed { public IDictionary E; public long Made, At; public int Full, N; }

        static List<Placed> Sorted(IEnumerable events, string kind, bool fullFirst)
        {
            var list = new List<Placed>();
            foreach (object o in events)
            {
                IDictionary e = Bare(o) as IDictionary; if (e == null) continue;
                if (kind != null && !string.Equals(Text(Of(e, "kind")), kind, StringComparison.OrdinalIgnoreCase)) continue;
                var p = new Placed { E = e, Made = Made(e), At = Whole(Of(e, "at")), N = list.Count, Full = 1 };
                if (fullFirst) { IDictionary d = Of(e, "data") as IDictionary; if (d != null && LanguagePrimitives.IsTrue(Of(d, "full"))) p.Full = 0; }
                list.Add(p);
            }
            list.Sort(delegate(Placed a, Placed b)
            {
                int c = a.Made.CompareTo(b.Made); if (c == 0) c = a.At.CompareTo(b.At); if (c == 0) c = a.Full.CompareTo(b.Full);
                return c != 0 ? c : a.N.CompareTo(b.N);
            });
            return list;
        }

        // Events by when their data was made, then when observed, then as given.
        public static object[] Order(IEnumerable events)
        {
            var list = Sorted(events, null, false); var o = new object[list.Count];
            for (int i = 0; i < o.Length; i++) o[i] = list[i].E;
            return o;
        }

        // One source's change sets laid over each other in order (Get-PantheonEventView). facts: an empty table to fill (the
        // caller's, so that its names compare as the caller's do). upto > 0: only what was made by then.
        public static View Replay(IEnumerable events, string kind, long upto, Hashtable facts)
        {
            var v = new View { Facts = facts };
            foreach (Placed p in Sorted(events, kind, true))
            {
                if (upto > 0 && p.Made > upto) continue;
                IDictionary d = Of(p.E, "data") as IDictionary; if (d == null) continue;
                if (LanguagePrimitives.IsTrue(Of(d, "full"))) facts.Clear();
                IDictionary set = Of(d, "set") as IDictionary;
                if (set != null) foreach (DictionaryEntry e in set) facts[Text(e.Key)] = Bare(e.Value);
                object un = Of(d, "unset"); IEnumerable names = un is string ? null : un as IEnumerable;
                if (names != null) { foreach (object k in names) if (k != null) facts.Remove(Text(k)); }
                else if (un != null) facts.Remove(Text(un));
                if (p.Made > v.At) v.At = p.Made;
                v.Count++;
            }
            return v;
        }

        public static OrderedDictionary Candidate(object value, string source, long at, int chain, string sure)
        {
            var o = new OrderedDictionary(5, StringComparer.OrdinalIgnoreCase);
            o.Add("value", value); o.Add("source", source); o.Add("at", at); o.Add("chain", chain); o.Add("sure", sure);
            return o;
        }

        static OrderedDictionary Alt(IDictionary c, string kind)
        {
            var o = new OrderedDictionary(6, StringComparer.OrdinalIgnoreCase);
            o.Add("value", Of(c, "value")); o.Add("source", Of(c, "source")); o.Add("at", Whole(Of(c, "at"))); o.Add("chain", (int)Whole(Of(c, "chain"))); o.Add("sure", Of(c, "sure")); o.Add("kind", kind);
            return o;
        }

        static OrderedDictionary Field(object value, object source, object at, int chain, object sure, object[] alternatives)
        {
            var o = new OrderedDictionary(6, StringComparer.OrdinalIgnoreCase);
            o.Add("value", value); o.Add("source", source); o.Add("at", at); o.Add("chain", chain); o.Add("sure", sure); o.Add("alternatives", alternatives);
            return o;
        }

        static bool Number(object v, out double d)
        {
            if (v is long) { d = (long)v; return true; }
            if (v is int) { d = (int)v; return true; }
            return double.TryParse(Text(v), out d);
        }

        static bool Same(object a, object b)
        {
            if (a == null || b == null) return a == null && b == null;
            double x, y; if (Number(a, out x) && Number(b, out y)) return x == y;
            return string.Equals(Text(a), Text(b), StringComparison.Ordinal);
        }

        // One fact's field from its candidates (Resolve-PantheonRecordField, where the rules are told). null: no candidate counts.
        public static OrderedDictionary Resolve(bool up, IDictionary from, IEnumerable overlays, string[] off)
        {
            var alts = new List<object>(); IDictionary cur = from; var list = new List<IDictionary>();
            if (overlays != null) foreach (object o in overlays) { IDictionary c = Bare(o) as IDictionary; if (c != null) list.Add(c); }
            // oldest first, equally old the longest chain first, then as given
            for (int i = 1; i < list.Count; i++)
                for (int j = i; j > 0; j--)
                {
                    long a = Whole(Of(list[j - 1], "at")), b = Whole(Of(list[j], "at"));
                    if (a < b || a == b && Whole(Of(list[j - 1], "chain")) >= Whole(Of(list[j], "chain"))) break;
                    IDictionary t = list[j]; list[j] = list[j - 1]; list[j - 1] = t;
                }
            foreach (IDictionary o in list)
            {
                string source = Text(Of(o, "source")); bool isOff = false;
                if (off != null) foreach (string x in off) if (string.Equals(x, source, StringComparison.OrdinalIgnoreCase)) isOff = true;
                if (isOff) { alts.Add(Alt(o, "off")); continue; }
                if (cur == null) { cur = o; continue; }
                object ov = Of(o, "value"), cv = Of(cur, "value"); long oa = Whole(Of(o, "at")), ca = Whole(Of(cur, "at"));
                if (Same(ov, cv)) { if (oa > ca) alts.Add(Alt(o, "agree")); continue; }
                bool newer = oa > ca || oa == ca && Whole(Of(o, "chain")) < Whole(Of(cur, "chain"));
                double dn = 0, dc = 0;
                if (up && Number(ov, out dn) && Number(cv, out dc))
                {
                    if (dn > dc && newer) { alts.Add(Alt(cur, "replaced")); cur = o; }
                    else if (dn > dc) alts.Add(Alt(o, "disagree"));
                    else alts.Add(Alt(o, newer ? "lower" : "older"));
                }
                else if (newer) { alts.Add(Alt(cur, "replaced")); cur = o; }
                else alts.Add(Alt(o, "older"));
            }
            if (cur == null) return null;
            return Field(Of(cur, "value"), Of(cur, "source"), Whole(Of(cur, "at")), (int)Whole(Of(cur, "chain")), Of(cur, "sure"), alts.ToArray());
        }

        // Every fact's field, into fields (empty): the copy as the base, DE's reading and what EE.log saw (over, by name) laid on it.
        // upNames: the names of the facts that only go up. off: the sources whose readings stay alternatives.
        public static void Fields(Hashtable fields, View copy, string copySource, int copyChain, View de, int deChain, IDictionary over, Regex upNames, string[] off)
        {
            foreach (DictionaryEntry f in copy.Facts)
            {
                string name = (string)f.Key; bool hasDe = de.Facts.ContainsKey(name), hasOver = over.Contains(name);
                // The copy alone (most facts): no rule to run.
                if (!hasDe && !hasOver) { fields[name] = Field(f.Value, copySource, copy.At, copyChain, "read", new object[0]); continue; }
                var lay = new List<object>(2);
                if (hasDe) lay.Add(Candidate(de.Facts[name], "de-profile", de.At, deChain, "read"));
                if (hasOver) lay.Add(over[name]);
                fields[name] = Resolve(upNames.IsMatch(name), Candidate(f.Value, copySource, copy.At, copyChain, "read"), lay, off);
            }
            foreach (DictionaryEntry f in de.Facts)
            {
                string name = (string)f.Key; if (fields.ContainsKey(name)) continue;
                var first = Candidate(f.Value, "de-profile", de.At, deChain, "read"); var lay = new List<object>(2) { first };
                if (over.Contains(name)) lay.Add(over[name]);
                fields[name] = Resolve(upNames.IsMatch(name), null, lay, off) ?? Field(null, null, 0, 9, "none", new object[] { Alt(first, "off") });
            }
            foreach (DictionaryEntry f in over)
            {
                string name = Text(f.Key); if (fields.ContainsKey(name)) continue;
                IDictionary c = (IDictionary)Bare(f.Value);
                fields[name] = Field(Of(c, "value"), Of(c, "source"), Whole(Of(c, "at")), (int)Whole(Of(c, "chain")), Of(c, "sure"), new object[0]);
            }
        }
    }

    public static class EventFile
    {
        // What a month's file holds after its first bytes. Same: those were the ones asked about. Length and Hash: the whole file's.
        public sealed class Grown { public bool Same; public string Tail; public long Length; public string Hash; }

        static string Hex(byte[] h) { return BitConverter.ToString(h).Replace("-", ""); }

        static FileStream Open(string path) { return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read); }

        // A file's size and SHA-256, "<size>:<hash>", read piece by piece (a file read whole took its size in memory each time).
        public static string Hash(string path)
        {
            using (var f = Open(path)) using (var sha = SHA256.Create()) { byte[] h = sha.ComputeHash(f); return f.Position + ":" + Hex(h); }
        }

        // Reads a file whose first bytes (length of them) had this hash the last time: when they still have it, Tail is the
        // text after them; when not, Tail is the whole text. length 0: the whole text.
        public static Grown Read(string path, long length, string hash)
        {
            var o = new Grown(); var buf = new byte[65536];
            using (var f = Open(path)) using (var all = SHA256.Create())
            {
                long left = length; int n;
                if (length > 0 && f.Length >= length)
                {
                    using (var start = SHA256.Create())
                    {
                        while (left > 0 && (n = f.Read(buf, 0, (int)Math.Min(left, buf.Length))) > 0) { start.TransformBlock(buf, 0, n, null, 0); all.TransformBlock(buf, 0, n, null, 0); left -= n; }
                        start.TransformFinalBlock(buf, 0, 0); o.Same = left == 0 && Hex(start.Hash) == hash;
                    }
                }
                long keep = o.Same ? length : 0;
                if (!o.Same) f.Position = 0;
                using (var ms = new MemoryStream((int)Math.Min(int.MaxValue, Math.Max(0, f.Length - keep))))
                {
                    if (!o.Same) all.Initialize();
                    while ((n = f.Read(buf, 0, buf.Length)) > 0) { all.TransformBlock(buf, 0, n, null, 0); ms.Write(buf, 0, n); }
                    all.TransformFinalBlock(buf, 0, 0); o.Hash = Hex(all.Hash); o.Length = keep + ms.Length;
                    // (a byte order mark at the file's start is no part of its text)
                    byte[] b = ms.GetBuffer(); int len = (int)ms.Length, skip = keep == 0 && len >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF ? 3 : 0;
                    o.Tail = new UTF8Encoding(false).GetString(b, skip, len - skip);
                }
            }
            return o;
        }

        // Makes part a copy of path with lines added at its end, on the disk before it returns. Only for a file that ends
        // with one line end of its own (false: it does not, and nothing was made).
        public static bool CopyAndAdd(string path, string part, string lines)
        {
            using (var f = Open(path))
            {
                if (f.Length < 2) return false;
                f.Position = f.Length - 2; int a = f.ReadByte(), b = f.ReadByte();
                if (b != 10 || a == 10 || a == 13) return false;
                f.Position = 0;
                using (var o = new FileStream(part, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                {
                    f.CopyTo(o, 65536); byte[] add = new UTF8Encoding(false).GetBytes(lines); o.Write(add, 0, add.Length); o.Flush(true);
                }
            }
            return true;
        }
    }
}
