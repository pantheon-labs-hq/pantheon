// What holds the helper's .NET memory: a count of the objects each part of Pantheon keeps alive, with their sizes. For
// development builds only (Start-PantheonDevHeapCount, Pantheon.Helper.psm1), once a run, after the game has closed: the
// process's figures say how much memory is in use, not whose it is. It walks from the roots it is given, in order; an
// object is counted once, for the first root that reaches it. It keeps and gives out numbers, root names and type names
// only: never a value, a text, a file name or anything of the player's. It reads its own process only, changes nothing
// and sends nothing. Other threads go on working while it walks, so the sizes are close, not exact.
using System;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public class HeapCount
    {
        public class Part { public string Name; public long Bytes, Objects, Large; }
        public readonly List<Part> Parts = new List<Part>();
        public readonly Dictionary<Type, long[]> Types = new Dictionary<Type, long[]>();
        public long Bytes, Objects, Large, MaxObjects = 12000000;   // Large: in objects of 85,000 bytes and more, which .NET keeps apart and only a full collection frees
        public bool CutShort; public volatile bool Stop;

        // The objects already counted: an open table of references (8 bytes an object, against 40 in a HashSet).
        object[] seen = new object[1 << 16]; int seenCount;
        bool Add(object o)
        {
            if (seenCount * 10L >= seen.Length * 6L) Grow();
            return Put(seen, o);
        }
        bool Put(object[] t, object o)
        {
            int m = t.Length - 1, i = (int)((uint)(RuntimeHelpers.GetHashCode(o) * 0x9E3779B1u) >> 3) & m;
            while (t[i] != null) { if (ReferenceEquals(t[i], o)) return false; i = (i + 1) & m; }
            t[i] = o; seenCount++; return true;
        }
        void Grow()
        {
            var old = seen; var t = new object[old.Length * 2]; seenCount = 0;
            foreach (var o in old) if (o != null) Put(t, o);
            seen = t;
        }

        // What is known of a type once: its size, and the fields that can lead to other objects.
        class Shape { public int Size, Item; public FieldInfo[] Fields; public bool Leaf, ItemLeaf; }
        readonly Dictionary<Type, Shape> shapes = new Dictionary<Type, Shape>();
        static bool Plain(Type t) { return t.IsPrimitive || t.IsEnum || t.IsPointer || t == typeof(IntPtr) || t == typeof(UIntPtr) || t == typeof(decimal) || t == typeof(DateTime) || t == typeof(TimeSpan) || t == typeof(Guid); }
        // Not walked into: the framework's own books on types and code, threads, and objects that live outside .NET.
        static bool Closed(Type t)
        {
            if (typeof(MemberInfo).IsAssignableFrom(t) || typeof(Assembly).IsAssignableFrom(t) || typeof(Module).IsAssignableFrom(t) || typeof(Pointer).IsAssignableFrom(t)) return true;
            if (t == typeof(AppDomain) || t == typeof(System.Threading.Thread) || typeof(WeakReference).IsAssignableFrom(t) || t.IsCOMObject) return true;
            return typeof(HeapCount).IsAssignableFrom(t) || t.DeclaringType == typeof(HeapCount);
        }
        static int SizeOf(Type t, int depth)
        {
            if (!t.IsValueType) return IntPtr.Size;
            if (t.IsEnum) t = Enum.GetUnderlyingType(t);
            if (t == typeof(bool) || t == typeof(byte) || t == typeof(sbyte)) return 1;
            if (t == typeof(char) || t == typeof(short) || t == typeof(ushort)) return 2;
            if (t == typeof(int) || t == typeof(uint) || t == typeof(float)) return 4;
            if (t.IsPrimitive || t.IsPointer) return 8;
            if (depth > 8) return 8;
            int s = 0; foreach (var f in t.GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)) s += SizeOf(f.FieldType, depth + 1);
            return Math.Max(1, s);
        }
        static bool Leads(Type t, int depth)
        {
            if (t.IsPointer || Plain(t)) return false;
            if (!t.IsValueType) return true;
            if (depth > 8) return false;
            foreach (var f in t.GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)) if (f.FieldType != t && Leads(f.FieldType, depth + 1)) return true;
            return false;
        }
        Shape Of(Type t)
        {
            Shape s; if (shapes.TryGetValue(t, out s)) return s;
            s = new Shape();
            if (t.IsArray) { var e = t.GetElementType(); s.Item = SizeOf(e, 0); s.ItemLeaf = !Leads(e, 0); s.Size = 24; }
            else
            {
                var fields = new List<FieldInfo>(); int size = 16;
                bool closed = Closed(t);
                for (var b = t; b != null && b != typeof(object); b = b.BaseType)
                    foreach (var f in b.GetFields(BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly))
                    {
                        size += SizeOf(f.FieldType, 0);
                        if (!closed && Leads(f.FieldType, 0)) fields.Add(f);
                    }
                s.Size = Math.Max(24, (size + 7) & ~7); s.Fields = fields.ToArray(); s.Leaf = fields.Count == 0;
            }
            shapes[t] = s; return s;
        }

        readonly Stack<object> todo = new Stack<object>();
        // Everything root reaches that no earlier root did, under name.
        public void Walk(string name, object root)
        {
            var part = new Part { Name = name }; Parts.Add(part);
            Push(root);
            while (todo.Count > 0 && !Stop)
            {
                if (Objects >= MaxObjects) { CutShort = true; todo.Clear(); break; }
                var o = todo.Pop(); var t = o.GetType(); var s = Of(t); long size = s.Size;
                var text = o as string; var a = o as Array;
                if (text != null) size = (26 + 2L * text.Length + 7) & ~7L;
                else if (a != null) size = (24 + (long)s.Item * a.LongLength + 7) & ~7L;
                part.Bytes += size; part.Objects++; Bytes += size; Objects++;
                long[] c; if (!Types.TryGetValue(t, out c)) Types[t] = c = new long[3]; c[0] += size; c[1]++;
                if (size >= 85000) { part.Large += size; Large += size; c[2] += size; }
                if (text != null) continue;
                try
                {
                    if (a != null)
                    {
                        if (s.ItemLeaf) continue;
                        var plain = o as object[];
                        if (plain != null) { foreach (var x in plain) Push(x); continue; }
                        foreach (var x in a) Inside(x);
                    }
                    else if (!s.Leaf) foreach (var f in s.Fields) Inside(f, o);
                }
                catch (Exception) { }   // a field that cannot be read, a list changed meanwhile: left out
            }
            todo.Clear();
        }
        void Inside(FieldInfo f, object o) { object v; try { v = f.GetValue(o); } catch (Exception) { return; } Inside(v); }
        // A struct is part of what holds it: only what it leads to is counted. A boxed value reached as an object is counted by Walk.
        void Inside(object v)
        {
            if (v == null) return;
            if (!v.GetType().IsValueType) { Push(v); return; }
            var s = Of(v.GetType()); if (s.Leaf) return;
            foreach (var f in s.Fields) { object x; try { x = f.GetValue(v); } catch (Exception) { continue; } if (x == null) continue; if (f.FieldType.IsValueType) Inside(x); else Push(x); }
        }
        void Push(object o)
        {
            if (o == null) return;
            if (!opening && PowerShells(o.GetType())) { later.Add(o); return; }
            if (Add(o)) todo.Push(o);
        }
        // A script block, a module or a runspace leads to all of its session, so everything would be counted for the first
        // root that holds one. They are kept for WalkLater: PowerShell's own memory, under one name, after the named roots.
        bool opening; readonly List<object> later = new List<object>();
        static readonly HashSet<string> PowerShellNames = new HashSet<string> { "ScriptBlock", "CompiledScriptBlockData", "SessionState", "SessionStateInternal", "SessionStateScope", "ExecutionContext", "PSModuleInfo", "PowerShell", "EngineIntrinsics", "PSCmdlet", "InvocationInfo", "ErrorRecord" };
        readonly Dictionary<Type, bool> powerShells = new Dictionary<Type, bool>();
        bool PowerShells(Type t)
        {
            bool y; if (powerShells.TryGetValue(t, out y)) return y;
            for (var b = t; b != null && !y; b = b.BaseType) y = b.Namespace == "System.Management.Automation.Runspaces" || (b.Namespace == "System.Management.Automation" && (PowerShellNames.Contains(b.Name) || b.Name.EndsWith("Info", StringComparison.Ordinal) && b.Name != "PSMemberInfo" && b.Name != "PSPropertyInfo"));
            powerShells[t] = y; return y;
        }
        public void WalkLater(string name) { opening = true; var all = later.ToArray(); later.Clear(); Walk(name, all); }

        // The whole count on a thread of its own, below normal priority: names[i] is what roots[i] is called.
        public volatile bool Done; public string Error = ""; public long Ms;
        public void Start(string[] names, object[] roots, object[] sessions)
        {
            var th = new System.Threading.Thread(delegate()
            {
                var sw = System.Diagnostics.Stopwatch.StartNew();
                try
                {
                    for (int i = 0; i < names.Length && !Stop; i++) Walk(names[i], roots[i]);
                    WalkStatics();
                    if (sessions != null) foreach (var x in sessions) if (x != null) later.Add(x);
                    WalkLater("PowerShell (scripts, modules, runspaces)");
                }
                catch (Exception e) { Error = e.GetType().Name; }
                seen = null; later.Clear(); todo.Clear(); Ms = sw.ElapsedMilliseconds; Done = true;
            });
            th.IsBackground = true; th.Priority = System.Threading.ThreadPriority.BelowNormal; th.Start();
        }

        // The static fields of Pantheon's own compiled types (the screen readers' kept shapes, the map's, the overlay's).
        public void WalkStatics()
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                Type[] types; try { types = asm.GetTypes(); } catch (Exception) { continue; }
                foreach (var t in types)
                {
                    if (Stop) return;
                    if (t.Namespace != "Pantheon" || t.ContainsGenericParameters || t == typeof(HeapCount)) continue;
                    foreach (var f in t.GetFields(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.DeclaredOnly))
                    {
                        if (f.IsLiteral || !Leads(f.FieldType, 0)) continue;
                        object v; try { v = f.GetValue(null); } catch (Exception) { continue; }
                        if (v != null && !v.GetType().IsValueType) Walk("static " + t.Name + "." + f.Name, v);
                    }
                }
            }
        }

        // The parts that hold most, then the types: "name", MB, objects, MB in large objects.
        public List<object[]> Largest(int n)
        {
            var o = new List<object[]>(); var l = new List<Part>(Parts); l.Sort(delegate(Part x, Part y) { return y.Bytes.CompareTo(x.Bytes); });
            for (int i = 0; i < l.Count && i < n; i++) o.Add(new object[] { l[i].Name, Math.Round(l[i].Bytes / 1048576.0, 1), l[i].Objects, Math.Round(l[i].Large / 1048576.0, 1) });
            return o;
        }
        public List<object[]> LargestTypes(int n)
        {
            var o = new List<object[]>(); var l = new List<KeyValuePair<Type, long[]>>(Types); l.Sort(delegate(KeyValuePair<Type, long[]> x, KeyValuePair<Type, long[]> y) { return y.Value[0].CompareTo(x.Value[0]); });
            for (int i = 0; i < l.Count && i < n; i++) o.Add(new object[] { l[i].Key.Name, Math.Round(l[i].Value[0] / 1048576.0, 1), l[i].Value[1], Math.Round(l[i].Value[2] / 1048576.0, 1) });
            return o;
        }
    }
}
