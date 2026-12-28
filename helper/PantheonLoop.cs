// The helper's loop, compiled at run time (Add-Type, Import-PantheonLoopCode in helper/Pantheon.Helper.psm1). For what the
// loop does at every pass, twice a second for as long as Pantheon runs: a PowerShell function call makes 10 to 30 KB of
// throwaway memory, and some sixty of them a pass came to gigabytes an hour (measured 2026-12-27). It reads the time and
// size of two files and the names of the programs that run; it writes nothing, sends nothing and refuses nothing.
//  - LoopMeter: how long each of the loop's steps took and what memory was made in it, for /api/perf and the development
//    builds' memory line (Add-PantheonPerf says what the table holds).
//  - LoopLook: whether anything was asked for in a window's table, whether the two files the loop follows changed, and
//    whether a program runs.
// No "using" lines: it is compiled in one run with other sources (Start-PantheonHelper).
namespace Pantheon
{
    // A step that held the loop up long enough to be told as a failed step (Add-PantheonStall).
    public sealed class LoopStall
    {
        public string Step; public int Ms, Full; public long At;   // Full: the full clean-ups of memory in it; At: when it ended
    }

    public sealed class LoopMeter
    {
        public const int StallMs = 1000;
        const int MostSteps = 200, MostSlow = 60, MostLast = 80;
        // Not a stall of their own: Add-PantheonStall says why.
        static readonly System.Text.RegularExpressions.Regex NoStall = new System.Text.RegularExpressions.Regex("^(between the passes|live: gap since|a request |request /api/live: )", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        // What the calling thread has made since it started; null before .NET 4.8.
        static readonly System.Func<long> ThreadMade = FindThreadMade();
        static System.Func<long> FindThreadMade()
        {
            var m = typeof(System.GC).GetMethod("GetAllocatedBytesForCurrentThread", System.Type.EmptyTypes);
            return m == null ? null : (System.Func<long>)System.Delegate.CreateDelegate(typeof(System.Func<long>), m);
        }

        public System.Collections.Hashtable Table;   // State.Perf
        public readonly System.Collections.Generic.Queue<LoopStall> Stalls = new System.Collections.Generic.Queue<LoopStall>();

        public LoopMeter(System.Collections.Hashtable table) { Table = table; }

        // One step has ended: its time read off the watch, which starts again for the next.
        public void Step(string name, System.Diagnostics.Stopwatch watch) { Step(name, watch, 400); }
        public void Step(string name, System.Diagnostics.Stopwatch watch, int slowMs)
        {
            int ms = (int)watch.ElapsedMilliseconds; watch.Restart();
            int full = Count(Table, name, ms, slowMs, null);
            if (full >= 0 && Stalls.Count < 100) Stalls.Enqueue(new LoopStall { Step = name, Ms = ms, Full = full, At = Now() });
        }

        public static long Now() { return System.DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }

        static System.Collections.Hashtable New() { return new System.Collections.Hashtable(System.StringComparer.CurrentCultureIgnoreCase); }

        public static System.Collections.Hashtable NewTable()
        {
            var p = New();
            p["since"] = Now(); p["steps"] = New(); p["slow"] = new System.Collections.ArrayList(); p["gen2"] = System.GC.CollectionCount(2);
            p["pausesSeen"] = 0; p["stallAt"] = 0L; p["last"] = new System.Collections.Generic.Queue<object>();
            return p;
        }

        // Lowest, highest, sum and how many, since the memory line last took them.
        static double[] Held(double[] h, double mb)
        {
            if (h == null) return new[] { mb, mb, mb, 1 };
            return new[] { System.Math.Min(h[0], mb), System.Math.Max(h[1], mb), h[2] + mb, h[3] + 1 };
        }

        // Counts one step into the table. Returns how many full clean-ups of memory came in it when it was a stall, else -1.
        public static int Count(System.Collections.Hashtable p, string name, int ms, int slowMs, System.Collections.IDictionary extra)
        {
            int g2 = System.GC.CollectionCount(2), full = g2 - System.Convert.ToInt32(p["gen2"]); p["gen2"] = g2;
            // (2026-12-28) What was in use just after a full clean-up, .NET's own ones too: the lowest is near what is really held.
            if (full > 0) p["held"] = Held(p["held"] as double[], System.GC.GetTotalMemory(false) / 1048576.0);
            double made = 0, own = 0;
            if (System.AppDomain.MonitoringIsEnabled)
            {
                long all = System.AppDomain.CurrentDomain.MonitoringTotalAllocatedMemorySize;
                if (p["alloc"] != null) made = (all - (long)p["alloc"]) / 1048576.0;
                p["alloc"] = all;
            }
            if (ThreadMade != null)
            {
                long mine = ThreadMade();
                if (p["mine"] != null) own = (mine - (long)p["mine"]) / 1048576.0;
                p["mine"] = mine;
            }
            var steps = (System.Collections.Hashtable)p["steps"];
            string key = name;
            if (!steps.ContainsKey(key) && steps.Count >= MostSteps) key = "other";
            var s = (System.Collections.Hashtable)steps[key];
            if (s == null)
            {
                s = New();
                s["n"] = 0; s["total"] = 0L; s["max"] = 0; s["maxAt"] = 0L; s["slow"] = 0; s["gen2"] = 0; s["madeMb"] = 0.0; s["ownMb"] = 0.0;
                steps[key] = s;
            }
            s["n"] = (int)s["n"] + 1; s["total"] = (long)s["total"] + ms;
            if (full != 0) s["gen2"] = (int)s["gen2"] + full;
            if (made != 0) s["madeMb"] = (double)s["madeMb"] + made;
            if (own != 0) s["ownMb"] = (double)s["ownMb"] + own;
            if (ms > 0)
            {
                var last = (System.Collections.Generic.Queue<object>)p["last"];
                var l = New(); l["step"] = key; l["ms"] = ms; l["at"] = Now();
                last.Enqueue(l); while (last.Count > MostLast) last.Dequeue();
            }
            if (ms > (int)s["max"]) { s["max"] = ms; s["maxAt"] = Now(); }
            if (ms >= slowMs)
            {
                s["slow"] = (int)s["slow"] + 1;
                var e = New(); e["at"] = Now(); e["step"] = key; e["ms"] = ms; e["gen2"] = full;
                if (extra != null) foreach (System.Collections.DictionaryEntry x in extra) e[x.Key] = x.Value;
                var slow = (System.Collections.ArrayList)p["slow"];
                slow.Add(e); while (slow.Count > MostSlow) slow.RemoveAt(0);
            }
            if (ms < StallMs || slowMs > StallMs || NoStall.IsMatch(name)) return -1;
            p["stallAt"] = Now();
            return full;
        }
    }

    public static class LoopLook
    {
        // Whether one of these fields of a window's table is set: true, a number other than 0, a text or a list with
        // something in it. The table is the one the window's own thread writes to.
        public static bool Asked(System.Collections.IDictionary box, string[] fields)
        {
            foreach (var f in fields)
            {
                var v = box[f];
                var o = v as System.Management.Automation.PSObject; if (o != null) v = o.BaseObject;
                if (v == null) continue;
                if (v is bool) { if ((bool)v) return true; continue; }
                var t = v as string; if (t != null) { if (t.Length > 0) return true; continue; }
                var c = v as System.Collections.ICollection; if (c != null) { if (c.Count > 0) return true; continue; }
                var n = v as System.IConvertible; if (n == null || n.ToDouble(null) != 0) return true;
            }
            return false;
        }

        [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        struct Entry
        {
            public uint Size, Usage, Id; public System.IntPtr Heap; public uint Module, Threads, Parent; public int Priority; public uint Flags;
            [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.ByValTStr, SizeConst = 260)] public string File;
        }
        [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)] static extern System.IntPtr CreateToolhelp32Snapshot(uint what, uint id);
        [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, EntryPoint = "Process32FirstW")] static extern bool First(System.IntPtr list, ref Entry entry);
        [System.Runtime.InteropServices.DllImport("kernel32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode, EntryPoint = "Process32NextW")] static extern bool Next(System.IntPtr list, ref Entry entry);
        [System.Runtime.InteropServices.DllImport("kernel32.dll")] static extern bool CloseHandle(System.IntPtr handle);

        // Whether a program of this name (without ".exe") runs. .NET's own way (Process.GetProcessesByName) lists every program
        // with each of its threads to answer it, megabytes a time; this walks Windows' list of names and opens no program.
        public static bool Runs(string name)
        {
            if (string.IsNullOrEmpty(name)) return false;
            if (System.Environment.OSVersion.Platform == System.PlatformID.Win32NT)
            {
                var list = CreateToolhelp32Snapshot(2, 0);
                if (list != System.IntPtr.Zero && list != new System.IntPtr(-1))
                {
                    try
                    {
                        var e = new Entry(); e.Size = (uint)System.Runtime.InteropServices.Marshal.SizeOf(typeof(Entry));
                        bool more = First(list, ref e), any = more;
                        for (; more; more = Next(list, ref e)) if (string.Equals(e.File, name + ".exe", System.StringComparison.OrdinalIgnoreCase)) return true;
                        if (any) return false;
                    }
                    finally { CloseHandle(list); }
                }
            }
            var found = System.Diagnostics.Process.GetProcessesByName(name);
            foreach (var p in found) p.Dispose();
            return found.Length > 0;
        }

        // The log as one word that is another one after anything was written to it or it was made anew; "" when it cannot be
        // opened. Opened for it as below.
        public static string Log(string path)
        {
            try
            {
                using (var f = new System.IO.FileStream(path, System.IO.FileMode.Open, System.IO.FileAccess.Read, System.IO.FileShare.ReadWrite | System.IO.FileShare.Delete, 1))
                {
                    var i = new System.IO.FileInfo(path);
                    return f.Length + "|" + i.LastWriteTimeUtc.Ticks + "|" + i.CreationTimeUtc.Ticks;
                }
            }
            catch (System.IO.IOException) { return ""; } catch (System.UnauthorizedAccessException) { return ""; } catch (System.ArgumentException) { return ""; }
        }

        // The two files as one word that changes with them: the game's log by its size and AlecaFrame's file by its size and
        // time. The log is opened for it (sharing everything): while a program writes, its folder's listing can be behind.
        public static string Files(string log, string other)
        {
            string a = "-", b = "-";
            try { if (!string.IsNullOrEmpty(log)) using (var f = new System.IO.FileStream(log, System.IO.FileMode.Open, System.IO.FileAccess.Read, System.IO.FileShare.ReadWrite | System.IO.FileShare.Delete, 1)) a = f.Length.ToString(); }
            catch (System.IO.IOException) { } catch (System.UnauthorizedAccessException) { }
            try { if (!string.IsNullOrEmpty(other)) { var i = new System.IO.FileInfo(other); if (i.Exists) b = i.Length + "|" + i.LastWriteTimeUtc.Ticks; } }
            catch (System.IO.IOException) { } catch (System.UnauthorizedAccessException) { }
            return a + "|" + b;
        }
    }
}
