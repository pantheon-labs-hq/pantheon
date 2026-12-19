// Pantheon clock, compiled at run time by the helper (Add-Type, helper/Pantheon.Helper.psm1). Two measures for
// /api/perf, no file or network access:
//  - Arrival: when the listener got each request (the callback of BeginGetContext), so the helper can tell how long a
//    request waited before its route started (the helper answers one request at a time, between its own watches).
//    (2026-12-19, the look waits) And whether one is waiting now: the live look's long parts (the log read, the dev
//    log watcher) stop between slices while one is, so it is answered first.
//  - Pauses: a thread that sleeps 20 ms at a time and notes each wake that came late. A collection of memory that
//    stops every thread of the process (a full, blocking one) stops this thread too, so it wakes late; each late
//    wake is kept with how many collections of each generation happened while it slept, to tell such a stop from
//    a busy PC.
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
