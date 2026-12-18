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
}
