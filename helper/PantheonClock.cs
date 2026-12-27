// Pantheon clock, compiled at run time by the helper (Add-Type, helper/Pantheon.Helper.psm1). Measures for
// /api/perf and the development builds' memory line, no file or network access:
//  - Arrival: when the listener got each request (the callback of BeginGetContext), so the helper can tell how long a
//    request waited before its route started (the helper answers one request at a time, between its own watches).
//    (2026-12-19, the look waits) And whether one is waiting now: the live look's long parts (the log read, the dev
//    log watcher) stop between slices while one is, so it is answered first.
//  - Pauses: a thread that sleeps 20 ms at a time and notes each wake that came late. A collection of memory that
//    stops every thread of the process (a full, blocking one) stops this thread too, so it wakes late; each late
//    wake is kept with how many collections of each generation happened while it slept, to tell such a stop from
//    a busy PC.
//  - ClrFigures: Windows' own counters of this process's .NET memory, read on a thread of its own. The first reading in
//    a process loads every counter library of the PC, which can take seconds (2026-12-25: a development build stood
//    still for 4.7 s ten minutes after its start, in the middle of a Portau game, when this was read in its loop).
using System;
using System.Diagnostics;
using System.Threading;

namespace Pantheon
{
    public static class Arrival
    {
        static long last;   // Stopwatch ticks of the last request the listener got
        static int waiting;  // 1 from the listener getting a request to the helper listening again
        public static readonly AsyncCallback Callback = Note;
        static void Note(IAsyncResult r) { Interlocked.Exchange(ref last, Stopwatch.GetTimestamp()); Interlocked.Exchange(ref waiting, 1); }
        public static long Last { get { return Interlocked.Read(ref last); } }
        public static bool Waiting { get { return Volatile.Read(ref waiting) == 1; } }
        // Called just before the helper listens again (BeginGetContext): the request it took is no longer waiting.
        public static void Listening() { Interlocked.Exchange(ref waiting, 0); }
        public static long Now { get { return Stopwatch.GetTimestamp(); } }
        public static double Ms(long from, long to) { return (to - from) * 1000.0 / Stopwatch.Frequency; }
    }

    public static class ClrFigures
    {
        const string Category = ".NET CLR Memory";
        static readonly string[] Names = { "# Bytes in all Heaps", "Large Object Heap size", "Gen 2 heap size", "# Total committed Bytes", "# GC Handles" };
        static double[] values;      // the last reading, in the order of Names; null: none
        static long readAt;          // unix ms
        static int busy;
        public static int LastMs;    // how long the last reading took

        // Starts a reading; false when one is still going on.
        public static bool Ask()
        {
            if (Interlocked.Exchange(ref busy, 1) == 1) return false;
            new Thread(Read) { IsBackground = true, Name = "Pantheon memory figures", Priority = ThreadPriority.BelowNormal }.Start();
            return true;
        }
        public static bool Busy { get { return Volatile.Read(ref busy) == 1; } }

        // One figure of a reading not older than maxAgeMs; null when there is none.
        public static double? Get(string name, long maxAgeMs)
        {
            var v = Volatile.Read(ref values); int i = Array.IndexOf(Names, name);
            if (v == null || i < 0 || DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() - Interlocked.Read(ref readAt) > maxAgeMs) return null;
            return v[i];
        }

        static double One(string counter, string instance)
        {
            using (var c = new PerformanceCounter(Category, counter, instance, true)) return c.NextValue();
        }
        static void Read()
        {
            var sw = Stopwatch.StartNew();
            try
            {
                int id; string name; using (var me = Process.GetCurrentProcess()) { id = me.Id; name = me.ProcessName; }
                foreach (var inst in new PerformanceCounterCategory(Category).GetInstanceNames())
                {
                    if (!inst.StartsWith(name, StringComparison.OrdinalIgnoreCase)) continue;
                    try { if ((int)One("Process ID", inst) != id) continue; } catch { continue; }
                    var v = new double[Names.Length];
                    for (int i = 0; i < v.Length; i++) v[i] = One(Names[i], inst);
                    Interlocked.Exchange(ref readAt, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()); Volatile.Write(ref values, v);
                    break;
                }
            }
            catch { }   // (no counters on this PC: the line has none)
            LastMs = (int)sw.ElapsedMilliseconds; Volatile.Write(ref busy, 0);
        }
    }

    public sealed class Pause
    {
        public long At;        // unix ms when the late wake came
        public int Ms;         // how long past the 20 ms the wake came
        public int Gen0, Gen1, Gen2;   // collections of each generation while it slept
    }

    public static class Pauses
    {
        const int Keep = 120;
        static readonly Pause[] ring = new Pause[Keep];
        static int count;   // all late wakes noted since the start
        static long totalMs;
        static long gen2Ms;  // of those, the time of the ones with a full collection in them
        static Thread thread;
        static readonly object gate = new object();
        public static int ThresholdMs = 50;

        public static void Start()
        {
            lock (gate)
            {
                if (thread != null) return;
                thread = new Thread(Run) { IsBackground = true, Name = "Pantheon pause clock", Priority = ThreadPriority.AboveNormal };
                thread.Start();
            }
        }

        static void Run()
        {
            var sw = Stopwatch.StartNew();
            while (true)
            {
                int g0 = GC.CollectionCount(0), g1 = GC.CollectionCount(1), g2 = GC.CollectionCount(2);
                long before = sw.ElapsedMilliseconds;
                Thread.Sleep(20);
                long late = sw.ElapsedMilliseconds - before - 20;
                if (late >= ThresholdMs)
                {
                    var p = new Pause
                    {
                        At = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), Ms = (int)late,
                        Gen0 = GC.CollectionCount(0) - g0, Gen1 = GC.CollectionCount(1) - g1, Gen2 = GC.CollectionCount(2) - g2
                    };
                    lock (gate)
                    {
                        ring[count % Keep] = p; count++; totalMs += late;
                        if (p.Gen2 > 0) gen2Ms += late;
                    }
                }
            }
        }

        // The late wakes kept (the last 120), oldest first.
        public static Pause[] Recent()
        {
            lock (gate)
            {
                int n = Math.Min(count, Keep);
                var outp = new Pause[n];
                for (int i = 0; i < n; i++) outp[i] = ring[(count - n + i) % Keep];
                return outp;
            }
        }
        public static int Count { get { lock (gate) return count; } }
        public static long TotalMs { get { lock (gate) return totalMs; } }
        public static long Gen2Ms { get { lock (gate) return gen2Ms; } }
    }
}
