// Pantheon session reader, compiled at run time by the helper (Add-Type, helper/Pantheon.EeLog.psm1).
// Used only for the play sessions the helper keeps in memory (eelog\sessions\*.json, written by the helper itself).
// Takes a JSON text apart as .NET's own JSON reader does (JavaScriptSerializer, which PowerShell's ConvertFrom-Json
// uses too): the same numbers, texts, true/false/null and lists. Then each object becomes a dictionary whose names are
// compared without case (as PowerShell compares property names), in the same order, and each name and text met
// before is kept once. Such dictionaries take about a third of the memory of ConvertFrom-Json's objects, and none
// more when they are read or turned into JSON again. No file or network access: it is given the text. Refuses what
// JavaScriptSerializer refuses (it throws, and the helper falls back to ConvertFrom-Json).
using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Management.Automation;
using System.Web.Script.Serialization;

namespace Pantheon
{
    public static class SessionJson
    {
        static readonly object Gate = new object();
        static Dictionary<string, string> pool = new Dictionary<string, string>(StringComparer.Ordinal);
        const int PoolMax = 200000;   // texts kept once; past that a new pool is begun (what was shared stays shared)

        public static object Read(string json)
        {
            var js = new JavaScriptSerializer();
            js.MaxJsonLength = int.MaxValue;
            js.RecursionLimit = 1000;
            object o = js.DeserializeObject(json);
            lock (Gate)
            {
                if (pool.Count > PoolMax) pool = new Dictionary<string, string>(StringComparer.Ordinal);
                return Share(o);
            }
        }

        public static int Pooled { get { lock (Gate) { return pool.Count; } } }

        // (2026-12-19, the pauses) A file read as Read reads its text, in one pass: Read's reader made about thirty
        // times the file in memory (a 2.4 MB session: 70 MB, the text itself twice its size in one piece), each
        // object made twice (its own dictionary, then this one). Here the file is read in small pieces and each
        // object, list, name and text is made once, as Read makes it: numbers as JavaScriptSerializer makes them (the
        // same steps on the same text), names and texts kept once. What this reader is not sure to read as
        // JavaScriptSerializer does (anything but plain JSON, a "\/Date(" text, two names in one object that differ
        // only in case) is read by Read from the whole text.
        public static object ReadFile(string path, Encoding encoding)
        {
            try
            {
                // (Bug hunt 8) Shared for writing and deleting, as the EE.log reads are: read in pieces it is open about
                // four times as long as a whole read, and a session saved meanwhile (the old file deleted, the new one
                // moved in) failed with "being used by another process".
                using (var sr = new StreamReader(new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, 16384), encoding, true, 16384))
                {
                    var r = new Direct(sr);
                    object o;
                    lock (Gate)
                    {
                        if (pool.Count > PoolMax) pool = new Dictionary<string, string>(StringComparer.Ordinal);
                        o = r.Value(0);
                    }
                    r.Skip();
                    if (r.Peek() != -1) throw new NotPlain();
                    return o;
                }
            }
            catch (NotPlain) { }
            System.Threading.Interlocked.Increment(ref wholeReads);
            return Read(File.ReadAllText(path, encoding));
        }

        static int wholeReads;
        public static int WholeReads { get { return wholeReads; } }   // files ReadFile left to Read (the suite looks)

        class NotPlain : Exception { }

        class Direct
        {
            readonly TextReader tr;
            readonly StringBuilder sb = new StringBuilder();
            public Direct(TextReader t) { tr = t; }
            // the names and values met so far at each depth, used again for each object and list there
            readonly List<List<string>> keys = new List<List<string>>();
            readonly List<List<object>> vals = new List<List<object>>();
            List<string> Keys(int depth) { while (keys.Count <= depth) keys.Add(new List<string>()); return keys[depth]; }
            List<object> Vals(int depth) { while (vals.Count <= depth) vals.Add(new List<object>()); return vals[depth]; }
            public int Peek() { return tr.Peek(); }
            int Next() { int c = tr.Read(); if (c == -1) throw new NotPlain(); return c; }
            public void Skip() { int c; while ((c = tr.Peek()) == ' ' || c == '\t' || c == '\n' || c == '\r') tr.Read(); }

            public object Value(int depth)
            {
                if (depth > 900) throw new NotPlain();
                Skip();
                int c = tr.Peek();
                if (c == '{')
                {
                    tr.Read();
                    var ks = Keys(depth); var vs = Vals(depth); int at = ks.Count;
                    Skip();
                    if (tr.Peek() == '}') { tr.Read(); return new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase); }
                    while (true)
                    {
                        Skip();
                        if (tr.Peek() != '"') throw new NotPlain();
                        tr.Read();
                        ks.Add(One(Text()));
                        Skip();
                        if (Next() != ':') throw new NotPlain();
                        vs.Add(Value(depth + 1));
                        Skip();
                        c = Next();
                        if (c == '}') break;
                        if (c != ',') throw new NotPlain();
                    }
                    // made at its size, as Read's copy is
                    var d = new Dictionary<string, object>(ks.Count - at, StringComparer.OrdinalIgnoreCase);
                    for (int i = at; i < ks.Count; i++) { if (d.ContainsKey(ks[i])) throw new NotPlain(); d.Add(ks[i], vs[i]); }
                    ks.RemoveRange(at, ks.Count - at); vs.RemoveRange(at, vs.Count - at);
                    return d;
                }
                if (c == '[')
                {
                    tr.Read();
                    Skip();
                    if (tr.Peek() == ']') { tr.Read(); return new object[0]; }
                    var vs = Vals(depth); int at = vs.Count;
                    while (true)
                    {
                        vs.Add(Value(depth + 1));
                        Skip();
                        c = Next();
                        if (c == ']') break;
                        if (c != ',') throw new NotPlain();
                    }
                    var a = new object[vs.Count - at];
                    vs.CopyTo(at, a, 0, a.Length);
                    vs.RemoveRange(at, vs.Count - at);
                    return a;
                }
                if (c == '"') { tr.Read(); return One(Text()); }
                if (c == 't') { Word("true"); return true; }
                if (c == 'f') { Word("false"); return false; }
                if (c == 'n') { Word("null"); return null; }
                if (c == '-' || (c >= '0' && c <= '9')) return Number();
                throw new NotPlain();
            }

            void Word(string w) { for (int i = 0; i < w.Length; i++) if (Next() != w[i]) throw new NotPlain(); End(); }

            // what may stand after a value: what JavaScriptSerializer stops its token at
            void End() { int c = tr.Peek(); if (!(c == -1 || c == ',' || c == '}' || c == ']' || c == ' ' || c == '\t' || c == '\n' || c == '\r')) throw new NotPlain(); }

            string Text()
            {
                sb.Length = 0;
                bool first = true;
                while (true)
                {
                    int c = Next();
                    if (c == '"') return sb.ToString();
                    if (c == '\\')
                    {
                        int e = Next();
                        if (first && e == '/') throw new NotPlain();   // "\/Date(...)\/": JavaScriptSerializer may make a date
                        switch (e)
                        {
                            case '"': sb.Append('"'); break;
                            case '\\': sb.Append('\\'); break;
                            case '/': sb.Append('/'); break;
                            case 'b': sb.Append('\b'); break;
                            case 'f': sb.Append('\f'); break;
                            case 'n': sb.Append('\n'); break;
                            case 'r': sb.Append('\r'); break;
                            case 't': sb.Append('\t'); break;
                            case 'u':
                                int u = 0;
                                for (int i = 0; i < 4; i++)
                                {
                                    int h = Next();
                                    int x = h >= '0' && h <= '9' ? h - '0' : h >= 'a' && h <= 'f' ? h - 'a' + 10 : h >= 'A' && h <= 'F' ? h - 'A' + 10 : -1;
                                    if (x < 0) throw new NotPlain();
                                    u = u * 16 + x;
                                }
                                // (a surrogate written so: JavaScriptSerializer gives U+FFFD for one alone; left to it)
                                if (u >= 0xD800 && u <= 0xDFFF) throw new NotPlain();
                                sb.Append((char)u); break;
                            default: throw new NotPlain();
                        }
                    }
                    else if (c < 0x20) throw new NotPlain();
                    else sb.Append((char)c);
                    first = false;
                }
            }

            object Number()
            {
                sb.Length = 0;
                int c;
                while ((c = tr.Peek()) == '-' || c == '+' || c == '.' || c == 'e' || c == 'E' || (c >= '0' && c <= '9')) { sb.Append((char)c); tr.Read(); }
                End();
                string s = sb.ToString();
                // JavaScriptSerializer's steps (JavaScriptObjectDeserializer.DeserializePrimitiveObject), on the same text
                bool point = s.IndexOf('.') >= 0;
                bool exp = s.LastIndexOf("e", StringComparison.OrdinalIgnoreCase) >= 0;
                if (!exp)
                {
                    if (!point)
                    {
                        int n; if (Int32.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out n)) return n;
                        long l; if (Int64.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out l)) return l;
                    }
                    decimal m; if (Decimal.TryParse(s, NumberStyles.Number, CultureInfo.InvariantCulture, out m)) return m;
                }
                double dv;
                if (!Double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out dv)) throw new NotPlain();
                return dv;
            }
        }

        static string One(string s)
        {
            string kept;
            if (pool.TryGetValue(s, out kept)) return kept;
            pool[s] = s;
            return s;
        }

        static object Share(object o)
        {
            var d = o as IDictionary<string, object>;
            if (d != null)
            {
                var n = new Dictionary<string, object>(d.Count, StringComparer.OrdinalIgnoreCase);
                foreach (var kv in d) n[One(kv.Key)] = Share(kv.Value);
                return n;
            }
            var a = o as object[];
            if (a != null)
            {
                for (int i = 0; i < a.Length; i++) a[i] = Share(a[i]);
                return a;
            }
            var s = o as string;
            if (s != null) return One(s);
            return o;
        }
    }

    // (2026-12-19, the pauses) The JSON `$Value | ConvertTo-Json -Compress -Depth N` gives (Windows PowerShell 5.1), for
    // a session record, written straight into one text kept for the next time: ConvertTo-Json first makes each value a
    // dictionary, a list or itself (ConvertToJsonCommand), then JavaScriptSerializer writes those, and the two made
    // about ten times the JSON in memory at each reading. Written here as they write it (texts as
    // JavaScriptSerializer escapes them, numbers as it formats them: the suite compares every character and many
    // numbers). Only what is sure to come out the same is taken: texts, true/false, whole and other numbers,
    // dictionaries with names that are texts, lists, PowerShell's own objects with note properties only, and any of
    // these in PowerShell's wrapper when it adds nothing (5.1 writes a wrapped value's added members too: a list read
    // through a pipeline comes out as {"value":[...],"Count":2}). Anything else gives null, and the caller uses
    // ConvertTo-Json.
    public static class SaveJson
    {
        sealed class NotSure : Exception { }
        static int fallbacks;
        public static int Fallbacks { get { return fallbacks; } }   // values left to ConvertTo-Json (the suite looks)
        const PSMemberTypes Added = PSMemberTypes.AliasProperty | PSMemberTypes.CodeProperty | PSMemberTypes.NoteProperty | PSMemberTypes.ScriptProperty | PSMemberTypes.PropertySet;
        [ThreadStatic] static StringBuilder kept;
        const int KeepChars = 8 * 1024 * 1024;   // a text this long or shorter is kept for the next record

        public static string Write(object value, int depth)
        {
            var sb = kept ?? new StringBuilder(1 << 16);
            kept = null;
            sb.Length = 0;
            try
            {
                Value(sb, value, 0, depth);
                return sb.ToString();
            }
            catch (NotSure) { System.Threading.Interlocked.Increment(ref fallbacks); return null; }
            finally { sb.Length = 0; if (sb.Capacity <= KeepChars) kept = sb; }
        }

        static bool AddsMembers(PSObject pso) { return pso != null && pso.Properties.Match("*", Added).Count > 0; }

        static void Value(StringBuilder sb, object obj, int depth, int max)
        {
            var pso = obj as PSObject;
            if (pso != null) obj = pso.BaseObject;
            if (obj == null || obj is DBNull) { sb.Append("null"); return; }
            var s = obj as string;
            if (s != null) { if (AddsMembers(pso)) throw new NotSure(); Text(sb, s); return; }
            if (obj is bool) { if (AddsMembers(pso)) throw new NotSure(); sb.Append((bool)obj ? "true" : "false"); return; }
            if (obj is int) { if (AddsMembers(pso)) throw new NotSure(); sb.Append(((int)obj).ToString(CultureInfo.InvariantCulture)); return; }
            if (obj is long) { if (AddsMembers(pso)) throw new NotSure(); sb.Append(((long)obj).ToString(CultureInfo.InvariantCulture)); return; }
            if (obj is double)
            {
                double d = (double)obj;
                if (AddsMembers(pso) || Double.IsNaN(d) || Double.IsInfinity(d)) throw new NotSure();
                sb.Append(d.ToString("r", CultureInfo.InvariantCulture)); return;
            }
            if (obj is decimal) { if (AddsMembers(pso)) throw new NotSure(); sb.Append(((decimal)obj).ToString(CultureInfo.InvariantCulture)); return; }
            if (depth > max) throw new NotSure();
            if (obj is PSCustomObject)
            {
                if (pso == null) throw new NotSure();
                sb.Append('{');
                bool first = true;
                HashSet<string> seen = null;
                foreach (var p in pso.Properties)
                {
                    var n = p as PSNoteProperty;
                    if (n == null) throw new NotSure();
                    if (seen == null) seen = new HashSet<string>(StringComparer.Ordinal);
                    if (!seen.Add(n.Name)) continue;
                    if (!first) sb.Append(',');
                    first = false;
                    Text(sb, n.Name); sb.Append(':');
                    Value(sb, n.Value, depth + 1, max);
                }
                sb.Append('}');
                return;
            }
            if (AddsMembers(pso)) throw new NotSure();
            var dict = obj as System.Collections.IDictionary;
            if (dict != null)
            {
                sb.Append('{');
                bool first = true;
                var en = dict.GetEnumerator();   // (its Key and Value: no entry made for each)
                while (en.MoveNext())
                {
                    var k = en.Key as string;
                    if (k == null) throw new NotSure();
                    if (!first) sb.Append(',');
                    first = false;
                    Text(sb, k); sb.Append(':');
                    Value(sb, en.Value, depth + 1, max);
                }
                sb.Append('}');
                return;
            }
            if (obj is object[] || obj is System.Collections.ArrayList || obj is List<object>)
            {
                sb.Append('[');
                bool first = true;
                foreach (object o in (System.Collections.IEnumerable)obj)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    Value(sb, o, depth + 1, max);
                }
                sb.Append(']');
                return;
            }
            throw new NotSure();
        }

        // a text as JavaScriptSerializer writes it (HttpUtility.JavaScriptStringEncode's rules, quotes around)
        public static void Text(StringBuilder sb, string s)
        {
            sb.Append('"');
            int from = 0;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                string e = null;
                switch (c)
                {
                    case '\b': e = "\\b"; break;
                    case '\t': e = "\\t"; break;
                    case '\n': e = "\\n"; break;
                    case '\f': e = "\\f"; break;
                    case '\r': e = "\\r"; break;
                    case '"': e = "\\\""; break;
                    case '\\': e = "\\\\"; break;
                    default:
                        if (c < ' ' || c == '<' || c == '>' || c == '\'' || c == '&' || c == '\u0085' || c == '\u2028' || c == '\u2029')
                            e = "\\u" + ((int)c).ToString("x4", CultureInfo.InvariantCulture);
                        break;
                }
                if (e == null) continue;
                if (i > from) sb.Append(s, from, i - from);
                sb.Append(e);
                from = i + 1;
            }
            if (s.Length > from) sb.Append(s, from, s.Length - from);
            sb.Append('"');
        }

        // one text alone, so (the suite) every character can be compared with JavaScriptSerializer's
        public static string TextAlone(string s) { var sb = new StringBuilder(); Text(sb, s); return sb.ToString(); }
    }
}
