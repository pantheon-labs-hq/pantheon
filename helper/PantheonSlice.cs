// Pantheon JSON slicer, compiled at run time by the helper (Add-Type, helper/Pantheon.EeLog.psm1).
// Gives the text of each item of one list in a JSON object, exactly as it stands in the text, so that the helper can
// tell an item it met before by its text without taking it apart (the mission ledger's session digest: each mission
// of the running session's file, which the helper writes again at every reading of EE.log). No file or network
// access: it is given the text. Returns null whenever the text is not plainly such an object (the caller then does
// without): a top-level name met twice, a list not found, a text that ends early.
using System;
using System.Collections.Generic;

namespace Pantheon
{
    public static class JsonSlice
    {
        // The items of the list named `name` (compared letter for letter) at the top level of the object `json` is.
        public static string[] TopList(string json, string name)
        {
            if (json == null || name == null) return null;
            int i = SkipSpace(json, 0);
            if (i >= json.Length || json[i] != '{') return null;
            i++;
            string[] found = null;
            bool seen = false;
            while (true)
            {
                i = SkipSpace(json, i);
                if (i >= json.Length) return null;
                if (json[i] == '}') break;
                if (json[i] == ',') { i++; continue; }
                if (json[i] != '"') return null;
                int keyEnd = SkipString(json, i);
                if (keyEnd < 0) return null;
                string key = json.Substring(i + 1, keyEnd - i - 2);
                i = SkipSpace(json, keyEnd);
                if (i >= json.Length || json[i] != ':') return null;
                i = SkipSpace(json, i + 1);
                int valueEnd = SkipValue(json, i);
                if (valueEnd < 0) return null;
                if (string.Equals(key, name, StringComparison.OrdinalIgnoreCase))
                {
                    // a name PowerShell would take as this one, met twice: which one counts is not this reader's to say
                    if (seen) return null;
                    seen = true;
                    if (string.Equals(key, name, StringComparison.Ordinal) && json[i] == '[') found = Items(json, i);
                }
                i = valueEnd;
            }
            if (SkipSpace(json, i + 1) != json.Length) return null;
            return found;
        }

        static string[] Items(string json, int at)
        {
            var list = new List<string>();
            int i = at + 1;
            while (true)
            {
                i = SkipSpace(json, i);
                if (i >= json.Length) return null;
                if (json[i] == ']') return list.ToArray();
                if (json[i] == ',') { i++; continue; }
                int end = SkipValue(json, i);
                if (end < 0) return null;
                list.Add(json.Substring(i, end - i));
                i = end;
            }
        }

        static int SkipSpace(string s, int i)
        {
            while (i < s.Length && (s[i] == ' ' || s[i] == '\t' || s[i] == '\r' || s[i] == '\n')) i++;
            return i;
        }

        // The index just past the string that starts at i (a '"'), or -1.
        static int SkipString(string s, int i)
        {
            i++;
            while (i < s.Length)
            {
                char c = s[i];
                if (c == '\\') { i += 2; continue; }
                if (c == '"') return i + 1;
                i++;
            }
            return -1;
        }

        // The index just past the value that starts at i, or -1.
        static int SkipValue(string s, int i)
        {
            if (i >= s.Length) return -1;
            char c = s[i];
            if (c == '"') return SkipString(s, i);
            if (c == '{' || c == '[')
            {
                int depth = 0;
                while (i < s.Length)
                {
                    char d = s[i];
                    if (d == '"') { i = SkipString(s, i); if (i < 0) return -1; continue; }
                    if (d == '{' || d == '[') depth++;
                    else if (d == '}' || d == ']') { depth--; if (depth == 0) return i + 1; }
                    i++;
                }
                return -1;
            }
            // a number, true, false or null: up to the next comma, bracket or space
            int start = i;
            while (i < s.Length && s[i] != ',' && s[i] != '}' && s[i] != ']' && s[i] != ' ' && s[i] != '\t' && s[i] != '\r' && s[i] != '\n') i++;
            return i > start ? i : -1;
        }
    }
}
