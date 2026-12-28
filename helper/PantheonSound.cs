// Pantheon: Warframe's own sound, and what is listened for in it. Compiled at run time (Add-Type) the first time it is needed.
//   GameSound   the sound Warframe plays, and no other program's (2026-12-27, the owner: the Spy vault listener "needs to be
//               made to only listen to the warframe window"). Before, Chime heard everything the PC played: calls, music, a
//               browser. Windows gives the sound of one program and those it started ("process loopback", what a screen
//               recorder uses for "application audio"). One capture serves every listener here. Windows builds before 19041
//               can't do it: then nothing is listened to, and never the whole PC instead.
//   Chime       a Fornax Spy vault's Joker, by its bell chord.
// What it can't hear: the microphone, Discord, a browser. What it can: all that Warframe plays, squad mates in the game's own
// voice chat too.
// What it keeps and sends: nothing. The sound is held in memory for parts of a second and written over; no file, no network.
// What it refuses: it opens, reads and hooks no process. Windows does the mixing, and the game is not touched.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

namespace Pantheon
{
    public static class GameSound
    {
        [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IActivateOperation { void GetActivateResult(out int result, [MarshalAs(UnmanagedType.IUnknown)] out object made); }
        [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IActivateDone { void ActivateCompleted(IActivateOperation operation); }
        // Windows answers on a thread of its own and refuses an object that doesn't say it may be called from any.
        [ComImport, Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IAgile { }
        [ComImport, Guid("1CB9AD4C-DBFA-4C32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IAudioClient
        {
            [PreserveSig] int Initialize(int share, uint flags, long duration, long period, IntPtr format, IntPtr session);
            [PreserveSig] int GetBufferSize(out uint frames);
            [PreserveSig] int GetStreamLatency(out long latency);
            [PreserveSig] int GetCurrentPadding(out uint frames);
            [PreserveSig] int IsFormatSupported(int share, IntPtr format, out IntPtr closest);
            [PreserveSig] int GetMixFormat(out IntPtr format);
            [PreserveSig] int GetDevicePeriod(out long usual, out long least);
            [PreserveSig] int Start();
            [PreserveSig] int Stop();
            [PreserveSig] int Reset();
            [PreserveSig] int SetEventHandle(IntPtr handle);
            [PreserveSig] int GetService(ref Guid id, [MarshalAs(UnmanagedType.IUnknown)] out object service);
        }
        [ComImport, Guid("C8ADBD64-E71E-48A0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface ICaptureClient
        {
            [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out long position, out long clock);
            [PreserveSig] int ReleaseBuffer(uint frames);
            [PreserveSig] int GetNextPacketSize(out uint frames);
        }
        class ActivateDone : IActivateDone, IAgile
        {
            public readonly ManualResetEvent Ready = new ManualResetEvent(false);
            public void ActivateCompleted(IActivateOperation operation) { Ready.Set(); }
        }
        [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
        static extern void ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string device, ref Guid id, IntPtr wish, IActivateDone done, out IActivateOperation operation);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);

        // Handed to each listener: left and right in turn, -1 to 1, so many numbers of the array. The array is used again.
        public delegate void Heard(float[] samples, int count);
        public const int Rate = 48000;
        public const int NeedsBuild = 19041;       // Windows 10, version 2004

        static readonly object gate = new object();
        static readonly Dictionary<string, Heard> users = new Dictionary<string, Heard>();
        static int pid;
        static Thread thread;
        static int turn;                           // the capture that counts: an older one ends by itself
        static volatile bool on;
        static volatile string error = "";

        public static bool Listening { get { return on; } }     // Windows is giving the sound now
        public static string Error { get { return error; } }    // why not
        public static int ProcessId { get { return pid; } }

        // The program a window belongs to; 0 when there is none.
        public static int ProcessOf(IntPtr window) { uint p = 0; if (window != IntPtr.Zero) GetWindowThreadProcessId(window, out p); return (int)p; }

        // A listener by its name wants the sound of a program. Called again and again: nothing happens while all is as it was.
        public static void Use(string name, int program, Heard heard)
        {
            if (program <= 0) { Leave(name); return; }
            lock (gate)
            {
                users[name] = heard;
                if (thread != null && pid == program) return;
                pid = program; int mine = ++turn; error = ""; on = false;
                thread = new Thread(() => Run(mine, program)) { IsBackground = true, Name = "Pantheon game sound", Priority = ThreadPriority.BelowNormal };
                thread.SetApartmentState(ApartmentState.MTA);
                thread.Start();
            }
        }
        // A listener is done; with the last one the capture ends.
        public static void Leave(string name)
        {
            lock (gate) { if (users.Remove(name) && users.Count == 0) { turn++; thread = null; pid = 0; on = false; } }
        }
        static bool Wanted(int mine) { lock (gate) return mine == turn; }

        // Sound to every listener (the capture's, and a test's). One that fails is let go, the others go on.
        public static void Hand(float[] samples, int count)
        {
            KeyValuePair<string, Heard>[] all; lock (gate) all = users.ToArray();
            foreach (var u in all) try { u.Value(samples, count); } catch (Exception e) { error = u.Key + ": " + e.Message; lock (gate) users.Remove(u.Key); }
        }

        static void Run(int mine, int program)
        {
            while (Wanted(mine))
            {
                try { Capture(mine, program); }
                catch (Exception e) { if (Wanted(mine)) error = e.Message; }
                lock (gate) if (mine == turn) on = false;
                for (int i = 0; i < 50 && Wanted(mine); i++) Thread.Sleep(100);   // it failed: again in 5 s
            }
        }

        static void Capture(int mine, int program)
        {
            object client = null, reader = null; IntPtr format = IntPtr.Zero;
            using (var ready = new AutoResetEvent(false))
                try
                {
                    client = Open(program); var c = (IAudioClient)client;
                    format = Marshal.AllocHGlobal(18);         // WAVEFORMATEX: stereo, 48,000 a second, 32-bit fractions
                    Marshal.WriteInt16(format, 0, 3); Marshal.WriteInt16(format, 2, 2); Marshal.WriteInt32(format, 4, Rate);
                    Marshal.WriteInt32(format, 8, Rate * 8); Marshal.WriteInt16(format, 12, 8); Marshal.WriteInt16(format, 14, 32); Marshal.WriteInt16(format, 16, 0);
                    // Shared; loopback, told by an event, turned into this format by Windows.
                    Check(c.Initialize(0, 0x00020000u | 0x00040000u | 0x80000000u | 0x08000000u, 2000000, 0, format, IntPtr.Zero), "set up");
                    Check(c.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle()), "wait for");
                    Guid id = typeof(ICaptureClient).GUID; Check(c.GetService(ref id, out reader), "read");
                    var r = (ICaptureClient)reader; var piece = new float[Rate / 10 * 2];
                    Check(c.Start(), "start"); lock (gate) if (mine == turn) { on = true; error = ""; }
                    try
                    {
                        while (Wanted(mine))
                        {
                            ready.WaitOne(200);
                            uint next; Check(r.GetNextPacketSize(out next), "read");
                            while (next > 0)
                            {
                                IntPtr data; uint frames, flags; long position, clock;
                                Check(r.GetBuffer(out data, out frames, out flags, out position, out clock), "read");
                                for (int done = 0, all = (int)frames * 2; done < all;)
                                {
                                    int n = Math.Min(all - done, piece.Length);
                                    if ((flags & 2) != 0) Array.Clear(piece, 0, n); else Marshal.Copy(IntPtr.Add(data, done * 4), piece, 0, n);
                                    Hand(piece, n); done += n;
                                }
                                Check(r.ReleaseBuffer(frames), "read"); Check(r.GetNextPacketSize(out next), "read");
                            }
                        }
                    }
                    finally { Array.Clear(piece, 0, piece.Length); c.Stop(); }
                }
                finally
                {
                    if (reader != null) Marshal.ReleaseComObject(reader);
                    if (client != null) Marshal.ReleaseComObject(client);
                    if (format != IntPtr.Zero) Marshal.FreeHGlobal(format);
                }
        }

        static object Open(int program)
        {
            // AUDIOCLIENT_ACTIVATION_PARAMS (process loopback: this program and those it started) as a PROPVARIANT's blob.
            IntPtr wish = Marshal.AllocHGlobal(12), box = Marshal.AllocHGlobal(24);
            try
            {
                Marshal.WriteInt32(wish, 0, 1); Marshal.WriteInt32(wish, 4, program); Marshal.WriteInt32(wish, 8, 0);
                for (int i = 0; i < 24; i++) Marshal.WriteByte(box, i, 0);
                Marshal.WriteInt16(box, 0, 65); Marshal.WriteInt32(box, 8, 12); Marshal.WriteIntPtr(box, IntPtr.Size == 8 ? 16 : 12, wish);
                var done = new ActivateDone(); IActivateOperation operation; Guid id = typeof(IAudioClient).GUID;
                ActivateAudioInterfaceAsync("VAD\\Process_Loopback", ref id, box, done, out operation);
                if (!done.Ready.WaitOne(8000)) throw new TimeoutException("Windows did not answer when asked for the game's sound");
                int result; object made; operation.GetActivateResult(out result, out made); Marshal.ReleaseComObject(operation);
                Check(result, "open"); return made;
            }
            finally { Marshal.FreeHGlobal(box); Marshal.FreeHGlobal(wish); }
        }

        static void Check(int hr, string what) { if (hr < 0) throw new InvalidOperationException("Windows could not " + what + " the game's sound (0x" + hr.ToString("X8") + ")"); }
    }

    // (2026-12-13, the owner's ask: Heimdall listens for a Fornax vault Joker's chime, then looks for it and shows its
    // code) Heard in Warframe's own sound only (GameSound; until 2026-12-27 in all the PC played). Nothing is kept, only when
    // the chime was last heard. The chime is a
    // bell chord, G C E G (1578, 2106, 2652, 3156 Hz), in several variations behind the music; the owner's recordings
    // put it 18-36 dB above the sound beside it within a few metres, and away from a Joker never 3 notes over 15 dB.
    // Measured against the sound around it, so a quiet game hears it as well as a loud one.
    public static class Chime
    {
        public static readonly double[] Notes = { 1578, 2106, 2652, 3156 };
        static readonly double[] Beside = { 1400, 1850, 2380, 2900, 3400 };
        public static double NoteDb = 8, ChordDb = 15;   // each note over the sound beside it, and the chord's mean
        const int Win = GameSound.Rate / 10, Hop = GameSound.Rate / 20;   // 0.1 s looked at every 0.05 s
        static readonly object gate = new object();
        static readonly List<long> hits = new List<long>();
        static readonly float[] buf = new float[Win * 4];
        static int have;
        static long clock, lastHit;                      // in samples: the sound's own time, however late it is handed over
        public static double LastDb;
        public static double Best, Near;                 // the strongest chime, and the strongest look that was none (dB)
        // Each chime since they were last asked for, as numbers to improve the rule from: when (Unix ms), the chord and its four
        // notes in dB over the sound beside them; and the same of the strongest look that was none, its time first.
        static readonly List<double[]> rung = new List<double[]>(); static double[] nearest;
        public static double[][] Rung() { lock (gate) { var a = rung.ToArray(); rung.Clear(); return a; } }
        public static double[] Nearest() { lock (gate) { var a = nearest; nearest = null; return a; } }
        static double[] Row(double db, double[] notes) { return new[] { Math.Floor((DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds), Math.Round(db, 1), Math.Round(notes[0], 1), Math.Round(notes[1], 1), Math.Round(notes[2], 1), Math.Round(notes[3], 1) }; }
        // Set as a chime is heard, so that who waits for one looks at once and not at its next turn.
        public static readonly AutoResetEvent Rang = new AutoResetEvent(false);

        // Listens to the program with this number (Warframe's: GameSound.ProcessOf its window). Called at every look.
        public static void Start(int program) { GameSound.Use("chime", program, Hear); }
        public static void Stop() { GameSound.Leave("chime"); lock (gate) { have = 0; hits.Clear(); rung.Clear(); nearest = null; Best = Near = 0; } }

        // How many chimes were heard in the last ms milliseconds.
        public static int HitsWithin(long ms)
        {
            long now = Environment.TickCount;
            lock (gate) { hits.RemoveAll(t => now - t > 60000); return hits.Count(t => now - t <= ms); }
        }

        // How long ago the ringing that goes on now began, in ms: its first chime with none in the 5 s before it. -1: none rings.
        public static long Since()
        {
            long now = Environment.TickCount;
            lock (gate)
            {
                int i = hits.Count - 1; if (i < 0 || now - hits[i] > 5000) return -1;
                while (i > 0 && hits[i] - hits[i - 1] <= 5000) i--;
                return now - hits[i];
            }
        }

        // (2026-12-27) The window's curve is worked out once: worked out anew for each note it was most of what listening cost.
        static double[] curve = new double[0];
        static double[] Curve(int n)
        {
            var c = curve; if (c.Length == n) return c;
            c = new double[n]; for (int i = 0; i < n; i++) c[i] = 0.5 - 0.5 * Math.Cos(2 * Math.PI * i / n);
            return curve = c;
        }
        static double Power(float[] m, int start, int n, double f, int rate)
        {
            var c = Curve(n);
            double w = 2 * Math.Cos(2 * Math.PI * f / rate), s1 = 0, s2 = 0;
            for (int i = 0; i < n; i++) { double s = m[start + i] * c[i] + w * s1 - s2; s2 = s1; s1 = s; }
            return s1 * s1 + s2 * s2 - w * s1 * s2;
        }

        // One stretch of sound (mono, 0.1 s at least): whether the chord rings in it.
        static readonly double[] note = new double[4];   // the last look's notes, in the lock of Hear
        public static bool Rings(float[] m, int start, int n, int rate, out double db) { return Rings(m, start, n, rate, out db, new double[4]); }
        static bool Rings(float[] m, int start, int n, int rate, out double db, double[] each)
        {
            double bg = 1e-14; foreach (double f in Beside) bg += Power(m, start, n, f, rate) / Beside.Length;
            int on = 0; double sum = 0;
            for (int k = 0; k < Notes.Length; k++) { double d = 10 * Math.Log10(Power(m, start, n, Notes[k], rate) / bg + 1e-12); each[k] = d; sum += d; if (d >= NoteDb) on++; }
            db = sum / Notes.Length;
            return on >= 3 && db >= ChordDb;
        }

        // Sound as GameSound hands it over: both sides together, looked at every 0.05 s. Two chimes are 0.4 s apart at least.
        public static void Hear(float[] samples, int count)
        {
            lock (gate)
                for (int i = 0; i + 1 < count; i += 2)
                {
                    buf[have++] = (samples[i] + samples[i + 1]) / 2; clock++;
                    if (have < Win) continue;
                    double db; bool r = Rings(buf, 0, Win, GameSound.Rate, out db, note); LastDb = db; if (r) Best = Math.Max(Best, db); else if (db > Near) { Near = db; nearest = Row(db, note); }
                    if (r && (hits.Count == 0 || clock - lastHit > GameSound.Rate * 2 / 5)) { lastHit = clock; hits.Add(Environment.TickCount); if (rung.Count < 60) rung.Add(Row(db, note)); Rang.Set(); }
                    Array.Copy(buf, Hop, buf, 0, have - Hop); have -= Hop;
                }
        }
    }
}
