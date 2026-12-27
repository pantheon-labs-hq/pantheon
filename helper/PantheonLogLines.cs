// Pantheon EE.log line picker, compiled at run time by the helper (Add-Type, helper/Pantheon.EeLog.psm1).
// What it is for: a long evening's EE.log is tens of MB, and a reader that keeps it as text holds two bytes for each of
// its bytes and makes that text again at every reading. The readers look at few of its lines. This reads the log's bytes
// a piece at a time and gives the text of only the lines they can use, so the rest is never made into text or kept.
// Which lines are left out: a line that starts a log entry ("<time> <Word> [<Level>]:"), holds none of the readers'
// words, and is followed by another line that starts an entry (so it is an entry of one line). Every other line is given
// as it is, in its order: entries of several lines (a settings block, a trade's question), blank lines, anything not
// read as an entry's start. Also given, because a reader's search can go on past the line with its word:
//   - the two lines after a line with a word;
//   - after a line with a word whose last quote opens a text, every line up to the next quote, and two more;
//   - after a line with the "hold" word, everything for HoldBytes (a search there counts the characters between).
// It reads the stream it is given, from where it is told; it opens no file, writes nothing and sends nothing.
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;

namespace Pantheon
{
    public sealed class LogLines
    {
        // Where a reading stopped, for the next one: how many lines are still given for the line before, how many bytes
        // of the hold are left, and whether a quoted text is open.
        public sealed class State { public int Follow; public long Hold; public bool Quote; }

        // Text: the lines given, then the line still being written (no line feed). Bytes: how far whole lines were read
        // (a place in the stream). Lines, Given: whole lines read, and given. Used: how many of them can change what a
        // reader finds: a line with a word, one that a line before it asks for, one that starts no entry (and the line
        // still being written, when it holds a word). With none, the lines before say all there is to know. Maybe: lines
        // whose only word is one of the common ones (see the constructor), not counted in Used, nor are the two lines
        // given after them: the caller tries its patterns on each, and any match means they are used after all.
        public sealed class Result { public string Text; public long Bytes; public State Next; public long Lines; public long Given; public long Used; public List<string> Maybe = new List<string>(); }

        const int Piece = 262144;
        const int FollowLines = 2;
        readonly int[] next;      // the words' automaton: next[state * 256 + byte]
        readonly byte[] hit;      // 1: a word ends in this state, 2: the hold word does, 4: a common word does
        readonly long holdBytes;
        bool soft;                // the lines asked for now (State.Follow) are so by a line in Maybe only

        // common: words among them that many lines hold for nothing, and that no pattern reads past their line for.
        public LogLines(string[] words, string holdWord, long holdBytes) : this(words, holdWord, holdBytes, new string[0]) { }
        public LogLines(string[] words, string holdWord, long holdBytes, string[] common)
        {
            this.holdBytes = holdBytes;
            var to = new List<int[]>(); var mark = new List<byte>();
            to.Add(NewRow()); mark.Add(0);
            foreach (string w in words) AddWord(to, mark, w, (byte)(Array.IndexOf(common, w) >= 0 ? 4 : 1));
            if (!string.IsNullOrEmpty(holdWord)) AddWord(to, mark, holdWord, 3);
            // each state's missing steps go where its longest ending that starts a word goes
            var fail = new int[to.Count]; var queue = new Queue<int>();
            for (int c = 0; c < 256; c++) { int s = to[0][c]; if (s < 0) to[0][c] = 0; else { fail[s] = 0; queue.Enqueue(s); } }
            while (queue.Count > 0)
            {
                int s = queue.Dequeue(); mark[s] |= mark[fail[s]];
                for (int c = 0; c < 256; c++)
                {
                    int t = to[s][c];
                    if (t < 0) to[s][c] = to[fail[s]][c]; else { fail[t] = to[fail[s]][c]; queue.Enqueue(t); }
                }
            }
            next = new int[to.Count * 256]; hit = mark.ToArray();
            for (int s = 0; s < to.Count; s++) Array.Copy(to[s], 0, next, s * 256, 256);
        }

        static int[] NewRow() { var r = new int[256]; for (int i = 0; i < 256; i++) r[i] = -1; return r; }

        static void AddWord(List<int[]> to, List<byte> mark, string word, byte m)
        {
            if (string.IsNullOrEmpty(word)) throw new ArgumentException("an empty word");
            int s = 0;
            foreach (byte b in Encoding.UTF8.GetBytes(word))
            {
                if (b == 10) throw new ArgumentException("a word over two lines");
                if (to[s][b] < 0) { to.Add(NewRow()); mark.Add(0); to[s][b] = to.Count - 1; }
                s = to[s][b];
            }
            mark[s] |= m;
        }

        // Whether the line at a..b starts a log entry: "<digits>.<digits> <letters> [<letters>]:".
        static bool Starts(byte[] d, int a, int b)
        {
            int i = a, n = i;
            while (i < b && d[i] >= 48 && d[i] <= 57) i++;
            if (i == n || i >= b || d[i] != 46) return false;
            n = ++i; while (i < b && d[i] >= 48 && d[i] <= 57) i++;
            if (i == n || i >= b || d[i] != 32) return false;
            n = ++i; while (i < b && Letter(d[i])) i++;
            if (i == n || i + 1 >= b || d[i] != 32 || d[i + 1] != 91) return false;
            i += 2; n = i; while (i < b && Letter(d[i])) i++;
            return i > n && i + 1 < b && d[i] == 93 && d[i + 1] == 58;
        }
        static bool Letter(byte c) { return (c >= 65 && c <= 90) || (c >= 97 && c <= 122); }

        // The stream from -from (a line's start) up to -to. was: Next of the reading before, or null at the log's start.
        public Result Read(Stream s, long from, long to, State was)
        {
            var st = new State(); if (was != null) { st.Follow = was.Follow; st.Hold = was.Hold; st.Quote = was.Quote; }
            var res = new Result(); res.Next = st; res.Bytes = from;
            var o = new MemoryStream(); var pend = new MemoryStream();   // pend: a line left out if the next starts an entry
            var buf = new byte[Piece]; int have = 0; long at = from; soft = false;
            s.Seek(from, SeekOrigin.Begin);
            while (true)
            {
                if (have == buf.Length) Array.Resize(ref buf, buf.Length * 2);   // a line longer than the piece
                int want = (int)Math.Min(buf.Length - have, to - at);
                int got = want > 0 ? s.Read(buf, have, want) : 0;
                if (want > 0 && got <= 0) throw new IOException("the file ended early");
                int searched = have; have += got; at += got;
                int a = 0;
                while (true)
                {
                    int nl = Array.IndexOf(buf, (byte)10, Math.Max(a, searched), have - Math.Max(a, searched));
                    if (nl < 0) break;
                    int b = nl + 1;
                    Line(buf, a, b, st, res, o, pend);
                    a = b;
                }
                if (a > 0) { Buffer.BlockCopy(buf, a, buf, 0, have - a); have -= a; res.Bytes += a; }
                if (at >= to) break;
            }
            if (pend.Length > 0) { pend.WriteTo(o); res.Given++; }   // the last whole line: what follows it is not known yet
            string tail = "";
            if (have > 0)
            {
                // the line still being written: a character not whole yet is left out
                var dec = new UTF8Encoding(false).GetDecoder(); var ch = new char[have];
                int n = dec.GetChars(buf, 0, have, ch, 0, false); tail = new string(ch, 0, n);
                byte f = 0; int w = 0; for (int i = 0; i < have; i++) { w = next[w * 256 + buf[i]]; f |= hit[w]; }
                if (f != 0) res.Used++;
            }
            res.Text = new UTF8Encoding(false).GetString(o.GetBuffer(), 0, (int)o.Length) + tail;
            return res;
        }

        void Line(byte[] d, int a, int b, State st, Result res, MemoryStream o, MemoryStream pend)
        {
            res.Lines++;
            bool starts = Starts(d, a, b);
            if (pend.Length > 0)
            {
                if (!starts) { pend.WriteTo(o); res.Given++; }
                pend.SetLength(0);
            }
            byte found = 0; int q = 0;
            for (int i = a; i < b; i++) { q = next[q * 256 + d[i]]; found |= hit[q]; }
            bool only = found == 4;   // nothing but common words on it
            bool held = st.Follow > 0 || st.Hold > 0 || st.Quote;
            bool hard = st.Hold > 0 || st.Quote || (st.Follow > 0 && !soft);   // asked for by a line that is used
            if (st.Hold > 0) st.Hold -= b - a;
            if (st.Quote) { if (Array.IndexOf(d, (byte)34, a, b - a) >= 0) { st.Quote = false; st.Follow = FollowLines; } }
            else if (st.Follow > 0) st.Follow--;
            if (found != 0)
            {
                st.Follow = FollowLines; soft = only && !hard;
                if ((found & 2) != 0) st.Hold = holdBytes;
                int quotes = 0, last = -1;
                for (int i = a; i < b; i++) if (d[i] == 34) { quotes++; last = i; }
                if (quotes > 0 && ((quotes & 1) == 1 || (last > a && d[last - 1] == 58))) st.Quote = true;
            }
            if (!starts || found != 0 || held) { o.Write(d, a, b - a); res.Given++; }

            else pend.Write(d, a, b - a);
            if (!starts || hard || (found != 0 && !only) || st.Quote) res.Used++;
            else if (only) res.Maybe.Add(new UTF8Encoding(false).GetString(d, a, b - a));
        }
    }
}
