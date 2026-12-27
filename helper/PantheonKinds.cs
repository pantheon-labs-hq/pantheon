// Pantheon EE.log line-kind counter, compiled at run time by the helper (Add-Type, helper/Pantheon.LineKinds.psm1).
// The counting step of Update-PantheonEeLineKinds, one line at a time: each line's key is made with the same patterns
// in the same order (none of them reads past a line's end, so a line alone gives what the line gave in a piece of the
// log), its count goes up, a key not met before becomes a new kind with its sample, and a known kind met for the
// first time in this count is marked as seen on this build. The same steps as the PowerShell loop beside it, on the
// same tables (so keys are compared as before). The PowerShell way made each pattern's whole new copy of every piece,
// and the interpreter's own few kilobytes for each line (a 54 MB log on a first count: about 3 GB made in 25 s); here a
// pattern with nothing to change on a line makes nothing. No file or network access: it is given the text and the
// tables. When it cannot be compiled the helper counts in PowerShell as before.
using System;
using System.Collections;
using System.Reflection;
using System.Text.RegularExpressions;

namespace Pantheon
{
    public static class LineKindCount
    {
        static readonly Regex LongNumber = new Regex(@"\d{6,}");
        static readonly PropertyInfo ComparerOf = typeof(Hashtable).GetProperty("EqualityComparer", BindingFlags.Instance | BindingFlags.NonPublic);

        public sealed class Patterns
        {
            public Regex NotEntry, Time, Names, Hex, Path, Quoted, Number, Head, Chat, Known;
            public int SampleMax;
        }

        // The lines of text from start to end (end: the last line feed to count; a line still being written after it is
        // left). Returns { lines counted, new kinds }.
        public static long[] Count(string text, int start, int end, Hashtable kinds, Hashtable seen, string build, long now, Patterns p)
        {
            long n = 0, added = 0;
            // A new kind's own table is made as PowerShell makes @{ } (its names compared as the counted kinds' tables were).
            IEqualityComparer cmp = ComparerOf == null ? null : ComparerOf.GetValue(seen, null) as IEqualityComparer;
            int i = start;
            while (i <= end)
            {
                int j = text.IndexOf('\n', i, end - i + 1);
                if (j < 0) j = end + 1;
                string raw = text.Substring(i, j - i);
                i = j + 1;
                if (raw.IndexOf('\r') >= 0) raw = raw.Replace("\r", "");
                // the key: ConvertTo-PantheonLineKindText -Key after the entry and time steps, in that order
                string k = p.NotEntry.Replace(raw, "");
                k = TakeTime(p, k);
                if (p.Names != null) k = p.Names.Replace(k, "<name>");
                k = p.Hex.Replace(k, "<id>");
                k = p.Path.Replace(k, "<path>");
                k = p.Quoted.Replace(k, "\"<text>\"");
                k = NumbersOut(p, k);
                k = HeadOf(p, k);
                if (k.Length == 0) continue;
                if (k.Length > 120) k = k.Substring(0, 120);
                n++;
                Hashtable e = kinds[k] as Hashtable;
                if (e == null)
                {
                    string line = TakeTime(p, raw);
                    string sample = SampleOf(p, line);
                    e = cmp == null ? new Hashtable() : new Hashtable(cmp);
                    e["n"] = 0;
                    e["firstBuild"] = build; e["lastBuild"] = build; e["firstAt"] = now; e["lastAt"] = now;
                    e["known"] = p.Known != null && p.Known.IsMatch(line);
                    e["sample"] = sample;
                    kinds[k] = e;
                    added++;
                }
                else if (!seen.ContainsKey(k))
                {
                    e["lastBuild"] = build; e["lastAt"] = now;
                    // A reader added since may know it now.
                    if (!True(e["known"]) && p.Known != null) e["known"] = p.Known.IsMatch(TakeTime(p, raw));
                    // (2026-12-25) A sample dropped from an older file (Read-PantheonLineKinds) is made again.
                    if ((e["sample"] as string ?? "").Length == 0) e["sample"] = SampleOf(p, TakeTime(p, raw));
                }
                seen[k] = true;
                object c = e["n"];
                if (c is int) e["n"] = (int)c + 1;
                else if (c is long) e["n"] = (long)c + 1;
                else e["n"] = Convert.ToDouble(c) + 1;
            }
            return new long[] { n, added };
        }

        // The line kept with a kind: names, ids and long numbers out, cut to its length; none of a chat line.
        static string SampleOf(Patterns p, string line)
        {
            if (p.Chat.IsMatch(line)) return "(a chat line: no sample is kept)";
            string sample = p.Names != null ? p.Names.Replace(line, "<name>") : line;
            sample = LongNumber.Replace(p.Hex.Replace(sample, "<id>"), "N");
            return sample.Length > p.SampleMax ? sample.Substring(0, p.SampleMax - 3) + "..." : sample;
        }

        static bool True(object o) { return o is bool ? (bool)o : o != null; }

        // Three of the patterns, the ones that change nearly every line, read by hand on one line (no line feed in it):
        // a match made by the pattern is a Match object and a new text each time (about 2 KB a line in all). Each gives
        // what its pattern gives there, and is used only when the helper's pattern is that one (otherwise the pattern).
        // In .NET's patterns \d is a character char.IsDigit takes, and \s one char.IsWhiteSpace takes (\S: any other).
        // In all three, the classes that follow each other do not overlap, so no going back could make another match.
        const string TimeRx = @"^[ \t]*\d+\.\d+[ \t]+";
        const string NumberRx = @"[-+]?\d+(?:[.,:]\d+)*";
        const string HeadRx = @"^[ \t]*(\S+(?:[ \t]+\S+){0,4})[^\n]*";
        const RegexOptions Opt = RegexOptions.Multiline | RegexOptions.CultureInvariant;
        static bool Is(Regex r, string rx) { return r != null && r.ToString() == rx && r.Options == Opt; }
        static bool Blank(char c) { return c == ' ' || c == '\t'; }

        // ^[ \t]*\d+\.\d+[ \t]+ taken out: only at the line's start (the line has no line feed for ^ to follow).
        static string TakeTime(Patterns p, string s)
        {
            if (!Is(p.Time, TimeRx)) return p.Time.Replace(s, "");
            int i = 0, n = s.Length;
            while (i < n && Blank(s[i])) i++;
            int d = i; while (i < n && char.IsDigit(s[i])) i++;
            if (i == d || i >= n || s[i] != '.') return s;
            i++; d = i; while (i < n && char.IsDigit(s[i])) i++;
            if (i == d) return s;
            d = i; while (i < n && Blank(s[i])) i++;
            if (i == d) return s;
            return s.Substring(i);
        }

        // Each [-+]?\d+(?:[.,:]\d+)* as "N", left to right as the pattern finds them.
        static string NumbersOut(Patterns p, string s)
        {
            if (!Is(p.Number, NumberRx)) return p.Number.Replace(s, "N");
            System.Text.StringBuilder b = null;
            int n = s.Length, last = 0, i = 0;
            while (i < n)
            {
                int at = i, j = i;
                if ((s[j] == '-' || s[j] == '+') && j + 1 < n && char.IsDigit(s[j + 1])) j++;
                if (!char.IsDigit(s[j])) { i++; continue; }
                while (j < n && char.IsDigit(s[j])) j++;
                while (j + 1 < n && (s[j] == '.' || s[j] == ',' || s[j] == ':') && char.IsDigit(s[j + 1])) { j++; while (j < n && char.IsDigit(s[j])) j++; }
                if (b == null) b = new System.Text.StringBuilder(n);
                b.Append(s, last, at - last).Append('N');
                last = j; i = j;
            }
            if (b == null) return s;
            b.Append(s, last, n - last);
            return b.ToString();
        }

        // ^[ \t]*(\S+(?:[ \t]+\S+){0,4})[^\n]* as its group: the line's first five words, or the line as it is when it
        // does not start (after spaces and tabs) with a word.
        static string HeadOf(Patterns p, string s)
        {
            if (!Is(p.Head, HeadRx)) return p.Head.Replace(s, "$1");
            int i = 0, n = s.Length;
            while (i < n && Blank(s[i])) i++;
            int from = i;
            while (i < n && !char.IsWhiteSpace(s[i])) i++;
            if (i == from) return s;
            int to = i;
            for (int w = 0; w < 4; w++)
            {
                int j = i; while (j < n && Blank(s[j])) j++;
                if (j == i) break;
                int k = j; while (k < n && !char.IsWhiteSpace(s[k])) k++;
                if (k == j) break;
                i = k; to = k;
            }
            if (from == 0 && to == n) return s;
            return s.Substring(from, to - from);
        }
    }
}
