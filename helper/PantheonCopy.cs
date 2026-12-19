// Pantheon deep copy, compiled at run time by the helper (Add-Type, helper/Pantheon.EeLog.psm1).
// A copy of the session-records parser's state where a reading stopped (ConvertFrom-PantheonEeLog keeps it, and the
// next reading of the same log goes on from it), so that the passes after the loop, which change the places in place,
// leave the kept state as it was. The copy is of the same kinds as the original, so that it reads and writes as JSON
// the same:
//  - an ordered dictionary, a hashtable, a list or an array is copied, with its comparer; a hashtable with its buckets
//    as they were (Clone() would put its keys in again), so its keys come out in the same order as the original's,
//    then and after more are added;
//  - a string, a number, true or false, and $null are shared (nothing changes them); so is PowerShell's wrapper
//    around one, as a list made by a pipeline holds them (2026-12-18: such a list, a hub's levels say, had every copy
//    refused, and on the owner's log every reading parsed it all);
//  - an object met twice is copied once, and both places hold the copy (a place that is the current one and is in
//    the list of places stays one place);
//  - anything else (a PowerShell object, a match, a script block) is not copied: Copy throws, and the parser reads
//    the whole log as before.
// It does no file or network access and runs nothing it is given.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Collections.Specialized;
using System.Management.Automation;
using System.Reflection;
using System.Runtime.CompilerServices;

namespace Pantheon
{
    public static class StateCopy
    {
        static readonly FieldInfo OrderedComparer = typeof(OrderedDictionary).GetField("_comparer", BindingFlags.Instance | BindingFlags.NonPublic);
        const BindingFlags Inside = BindingFlags.Instance | BindingFlags.NonPublic;
        static readonly PropertyInfo HashComparer = typeof(Hashtable).GetProperty("EqualityComparer", Inside);
        static readonly FieldInfo HashBuckets = typeof(Hashtable).GetField("buckets", Inside);
        static readonly FieldInfo HashCount = typeof(Hashtable).GetField("count", Inside);
        static readonly FieldInfo HashOccupancy = typeof(Hashtable).GetField("occupancy", Inside);
        static readonly FieldInfo HashLoadSize = typeof(Hashtable).GetField("loadsize", Inside);
        static readonly FieldInfo HashLoadFactor = typeof(Hashtable).GetField("loadFactor", Inside);

        sealed class Same : IEqualityComparer<object>
        {
            public new bool Equals(object a, object b) { return ReferenceEquals(a, b); }
            public int GetHashCode(object o) { return RuntimeHelpers.GetHashCode(o); }
        }

        // How many containers the last Copy made (for the test suite and /api/perf).
        public static int LastCount;

        public static object Copy(object root)
        {
            var map = new Dictionary<object, object>(new Same());
            object result = One(root, map);
            LastCount = map.Count;
            return result;
        }

        static bool Shared(object o)
        {
            var w = o as PSObject;
            if (w != null && !(w.ImmediateBaseObject is PSCustomObject) && Plain(w.ImmediateBaseObject)) return true;
            return Plain(o);
        }

        static bool Plain(object o)
        {
            return o == null || o is string || o is bool || o is int || o is long || o is double || o is decimal ||
                o is float || o is short || o is byte || o is sbyte || o is ushort || o is uint || o is ulong || o is char || o is DateTime;
        }

        static object One(object o, Dictionary<object, object> map)
        {
            if (Shared(o)) return o;
            object done;
            if (map.TryGetValue(o, out done)) return done;
            var od = o as OrderedDictionary;
            if (od != null && od.GetType() == typeof(OrderedDictionary))
            {
                if (od.IsReadOnly) throw new NotSupportedException("a read-only ordered dictionary");
                var cmp = OrderedComparer == null ? null : (IEqualityComparer)OrderedComparer.GetValue(od);
                var c = cmp == null ? new OrderedDictionary() : new OrderedDictionary(cmp);
                map[o] = c;
                foreach (DictionaryEntry e in od) c.Add(One(e.Key, map), One(e.Value, map));
                return c;
            }
            var ht = o as Hashtable;
            if (ht != null && ht.GetType() == typeof(Hashtable))
            {
                // Clone() puts the keys in again (another order of buckets); the buckets themselves are copied here, so
                // that the copy gives its keys in the original's order, then and after the same keys are added to both.
                var c = new Hashtable((IEqualityComparer)HashComparer.GetValue(ht, null));
                if (HashBuckets == null || HashCount == null || HashOccupancy == null || HashLoadSize == null || HashLoadFactor == null)
                    throw new NotSupportedException("a hashtable of another make");
                HashBuckets.SetValue(c, ((Array)HashBuckets.GetValue(ht)).Clone());
                HashCount.SetValue(c, HashCount.GetValue(ht));
                HashOccupancy.SetValue(c, HashOccupancy.GetValue(ht));
                HashLoadSize.SetValue(c, HashLoadSize.GetValue(ht));
                HashLoadFactor.SetValue(c, HashLoadFactor.GetValue(ht));
                map[o] = c;
                var keys = new ArrayList(ht.Keys);
                foreach (object k in keys)
                {
                    if (!Shared(k)) throw new NotSupportedException("a hashtable key of " + k.GetType().FullName);
                    c[k] = One(ht[k], map);
                }
                return c;
            }
            var al = o as ArrayList;
            if (al != null && al.GetType() == typeof(ArrayList))
            {
                var c = new ArrayList(al.Capacity);
                map[o] = c;
                foreach (object v in al) c.Add(One(v, map));
                return c;
            }
            var arr = o as object[];
            if (arr != null && arr.GetType() == typeof(object[]))
            {
                var c = new object[arr.Length];
                map[o] = c;
                for (int i = 0; i < arr.Length; i++) c[i] = One(arr[i], map);
                return c;
            }
            var sa = o as string[];
            if (sa != null) { var c = (string[])sa.Clone(); map[o] = c; return c; }
            throw new NotSupportedException("a " + o.GetType().FullName);
        }
    }
}
