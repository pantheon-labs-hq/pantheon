// Pantheon mission rows, compiled at run time by the helper (Add-Type, helper/Pantheon.EeLog.psm1).
// What it is for: the answer to /api/missions is put together from each ledger line's JSON, made once and kept. Kept as
// text, with the whole line as its key, that was about 10 MB for 1,000 missions (two bytes a character, twice over, and
// an object for each row), and each answer was a text first and then its bytes. Here a line is known by its SHA-256 and
// length, its rows' JSON is kept as UTF-8, and the answer is written straight into its bytes.
// What it does not do: it makes no JSON. The helper reads a line and writes its rows as it always did (a line's rows
// are handed to Keep), so the answer's bytes stay the same. It opens no file, writes nothing and sends nothing.
using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;

namespace Pantheon
{
    public sealed class MissionRows
    {
        struct Key : IEquatable<Key>
        {
            public long A, B, C, D; public int Length;
            public bool Equals(Key o) { return A == o.A && B == o.B && C == o.C && D == o.D && Length == o.Length; }
            public override bool Equals(object o) { return o is Key && Equals((Key)o); }
            public override int GetHashCode() { return (int)A; }
        }
        struct Row { public long At; public byte[] Json; }

        static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);
        static readonly byte[] Head = Utf8.GetBytes("{\"missions\":[");
        static readonly byte[] End = Utf8.GetBytes("]}");
        readonly Dictionary<Key, Row[]> kept = new Dictionary<Key, Row[]>();
        Key[] keys = new Key[0];   // the ledger's lines, as Ask was last given them

        public int Count { get { return kept.Count; } }
        public void Clear() { kept.Clear(); keys = new Key[0]; }

        // The ledger's lines, in its order. Gives which of them (their places) have no rows kept: Keep is called for
        // each of these, then Answer. A line that is there twice is given once.
        public int[] Ask(string[] lines)
        {
            keys = new Key[lines.Length]; var missing = new List<int>(); var asked = new Dictionary<Key, bool>(); var buf = new byte[4096];
            using (var sha = SHA256.Create())
            {
                for (int i = 0; i < lines.Length; i++)
                {
                    int most = Utf8.GetMaxByteCount(lines[i].Length); if (buf.Length < most) buf = new byte[most];
                    byte[] h = sha.ComputeHash(buf, 0, Utf8.GetBytes(lines[i], 0, lines[i].Length, buf, 0));
                    var k = new Key(); k.Length = lines[i].Length;
                    k.A = BitConverter.ToInt64(h, 0); k.B = BitConverter.ToInt64(h, 8); k.C = BitConverter.ToInt64(h, 16); k.D = BitConverter.ToInt64(h, 24);
                    keys[i] = k;
                    if (!kept.ContainsKey(k) && !asked.ContainsKey(k)) { asked[k] = true; missing.Add(i); }
                }
            }
            return missing.ToArray();
        }

        // The rows of the line at this place: when each started and its JSON (none for a line that is no row).
        public void Keep(int line, long[] at, string[] json)
        {
            var rows = new Row[json.Length];
            for (int i = 0; i < rows.Length; i++) { rows[i].At = at[i]; rows[i].Json = Utf8.GetBytes(json[i]); }
            kept[keys[line]] = rows;
        }

        // {"missions":[...]}, newest first; rows that started at the same moment stay in the ledger's order. limit 0: all.
        public byte[] Answer(int limit)
        {
            var rows = new List<Row>(keys.Length);
            foreach (Key k in keys) rows.AddRange(kept[k]);
            var at = new long[rows.Count]; var order = new int[rows.Count];
            for (int i = 0; i < order.Length; i++) { at[i] = rows[i].At; order[i] = i; }
            Array.Sort(order, delegate(int x, int y) { int c = at[y].CompareTo(at[x]); return c != 0 ? c : x.CompareTo(y); });
            int n = limit > 0 && limit < order.Length ? limit : order.Length;
            long size = Head.Length + End.Length + Math.Max(0, n - 1);
            for (int i = 0; i < n; i++) size += rows[order[i]].Json.Length;
            var o = new byte[size]; int p = Head.Length; Buffer.BlockCopy(Head, 0, o, 0, p);
            for (int i = 0; i < n; i++)
            {
                if (i > 0) o[p++] = 44;
                byte[] j = rows[order[i]].Json; Buffer.BlockCopy(j, 0, o, p, j.Length); p += j.Length;
            }
            Buffer.BlockCopy(End, 0, o, p, End.Length);
            return o;
        }
    }
}
