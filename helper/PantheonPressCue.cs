// Pantheon: the sound of a pressed console in a Fornax Spy vault (2026-12-27). The owner: "There is a specific sound cue for
// successfully interacting with the spy consoles", and of the listener: "more and more accurate for faster and faster
// registering".
//
// What it does: the game's log names each press with its exact time, but writes it many seconds late. So the log teaches and
// the ear is quick. (2026-12-28, from the first real Spy) The sound is a rush of high tones, not a melody: pairs of tones
// (PantheonVoice.cs) found nothing that all presses share, but the loudness of three bands above 3,600 Hz, every 32 ms, took the
// same course to within about 1 dB each time, from 0.26 to 0.36 s after the log's time. So a course that two presses share is
// the press's sound, and every sudden rise is compared with it: known a quarter of a second after it begins.
//   Every time it seems to be heard, the log later says whether there was a press. What came near it without one sets how
//   near a press must come, and it is told (Told) only once Proof in a row were right. One wrong one begins the count anew.
// What it keeps: for the newest MaxSamples presses their time, what the log calls the console, and those three numbers every
// 32 ms for 4.5 seconds. No recording: no speech can be made from it. What it sends: nothing. It presses nothing.
// Tests: tools/Test-VoiceLines.ps1, on made-up sounds.
using System;
using System.Collections.Generic;

namespace Pantheon
{
    public class PressSample { public long At; public string What = ""; public string Highs = ""; }

    // A press in the log, or a time the sound seemed to be heard, once the two were compared. Off: how far the sound was from
    // the one learned, in dB (the mean over its course). Need: how near it had to come.
    public class PressNote { public string Kind; public long At; public string What = ""; public double Off; public double Need; public bool Told; public int LateMs; }

    public class PressCue
    {
        public const int MaxSamples = 16, Before = 1500, After = 3000, Proof = 6;
        const int Early = 8, Long = 12;        // steps of 32 ms: heard before it is told, and compared in learning
        const double Rise = 8, Twins = 1.8;    // dB: a rise within two steps that may begin it; how alike two presses' sounds are
        const double Nearest = 1.8, Far = 6;   // dB: never told when further off than this; past Far nothing is noted at all
        const int Slack = 1500;                // the log's clock and the sound's
        const int JudgeMs = 30000;             // the log has written its press by then

        class Heard { public long At, ToldAt; public double Off, Need; public bool Told, Alone; }
        class Press { public long At; public string What; public bool Done, Known; }

        readonly object gate = new object();
        readonly List<PressSample> samples = new List<PressSample>();
        readonly List<Heard> heard = new List<Heard>(); readonly List<Press> presses = new List<Press>();
        readonly List<double> falses = new List<double>(); readonly List<long> told = new List<long>();
        readonly List<byte[]> known = new List<byte[]>();   // the sound's course in each press that another one is like
        readonly HighSound highs = new HighSound();
        int lag;                               // ms from the log's time to the sound, in the middle

        public bool Alone;                     // nobody else in the squad: another player's press sounds the same
        public System.Threading.EventWaitHandle Wake;   // set as a press is told
        public int Right, Wrong, Missed, Row;  // Row: right ones running
        public int Changes { get; private set; }
        public int Known { get { return known.Count; } }
        public int Lag { get { return lag; } }
        public PressSample[] Samples { get { lock (gate) return samples.ToArray(); } }
        public double[] Falses { get { lock (gate) return falses.ToArray(); } }
        // How near it must come: well nearer than the nearest that was none.
        public double Need { get { double top = 99; lock (gate) foreach (double f in falses) top = Math.Min(top, f); return Math.Min(Nearest, top * 0.7); } }
        public bool Proven { get { return Row >= Proof && Need >= 1; } }

        public void Put(PressSample[] kept, double[] wasFalse) { lock (gate) { samples.Clear(); samples.AddRange(kept); falses.Clear(); falses.AddRange(wasFalse); Learn(); } }

        // Left and right in turn, from the listener on the sound's own thread.
        public void Hear(float[] sound, int count, double now)
        {
            bool wake = false;
            lock (gate)
            {
                int fresh = highs.Hear(sound, count, now);
                if (known.Count > 0) for (int back = fresh - 1; back >= 0; back--) if (Look(highs.Last - back - Early + 1, (long)now)) wake = true;
            }
            var w = Wake; if (wake && w != null) w.Set();
        }

        // Whether the sound began at this step of the last seconds.
        bool Look(long from, long now)
        {
            if (from < 2 || highs.Mean(from) - highs.Mean(from - 2) < Rise - 1) return false;
            double off = 99; foreach (var k in known) off = Math.Min(off, highs.Off(from, k, Early));
            if (off > Far) return false;
            long at = highs.TimeOf(from);
            Heard h = heard.Count > 0 && Math.Abs(heard[heard.Count - 1].At - at) < 1000 ? heard[heard.Count - 1] : null;
            if (h == null) { h = new Heard { At = at, Off = 99, Alone = Alone }; heard.Add(h); }
            if (off < h.Off) { h.Off = off; h.At = at; }
            h.Need = Need;
            if (h.ToldAt > 0 || h.Off > h.Need) return false;
            h.ToldAt = now; if (!Proven || !Alone) return false;
            h.Told = true; told.Add(h.At); return true;
        }

        // The presses told since the last call: when each sound began (Unix ms).
        public long[] Take() { lock (gate) { var a = told.ToArray(); told.Clear(); return a; } }

        // A press the log named.
        public void Log(long at, string what)
        {
            lock (gate)
            {
                foreach (var p in presses) if (Math.Abs(p.At - at) < 300) return;
                presses.Add(new Press { At = at, What = what ?? "", Known = known.Count > 0 });
            }
        }

        // A turn, about once a second: presses are learned from, and what was heard is compared with the log.
        public List<PressNote> Tick(long now)
        {
            var notes = new List<PressNote>();
            lock (gate)
            {
                bool more = false;
                foreach (var p in presses)
                {
                    if (p.Done || now - p.At <= After + 1200) continue;
                    p.Done = true; notes.Add(new PressNote { Kind = "log", At = p.At, What = p.What });
                    string got = highs.Between(p.At - Before, p.At + After);
                    if (got.Length < 4 * Long) continue;      // nothing was listened to, or it is too long ago
                    samples.Add(new PressSample { At = p.At, What = p.What, Highs = got }); while (samples.Count > MaxSamples) samples.RemoveAt(0);
                    more = true; Changes++;
                }
                if (more) Learn();
                for (int i = 0; i < heard.Count; i++)
                {
                    var h = heard[i]; if (now - h.At < JudgeMs) continue;
                    heard.RemoveAt(i--);
                    // The nearest press of the log, and each press once: they can be a second and a half apart.
                    Press p = null; foreach (var q in presses) if (Math.Abs(q.At + lag - h.At) <= Slack && (p == null || Math.Abs(q.At + lag - h.At) < Math.Abs(p.At + lag - h.At))) p = q;
                    bool near = h.Off <= h.Need;
                    if (p != null) { if (near) { p.Known = false; Right++; Row++; Changes++; } }
                    else if (h.Alone) { falses.Add(Math.Round(h.Off, 2)); if (falses.Count > 60) falses.RemoveAt(0); Changes++; if (near) { Wrong++; Row = 0; } }
                    if (near || p != null) notes.Add(new PressNote { Kind = p == null ? h.Alone ? "wrong" : "unknown" : near ? "right" : "unsure", At = h.At, What = p != null ? p.What : "", Off = Math.Round(h.Off, 1), Need = Math.Round(h.Need, 1), Told = h.Told, LateMs = h.ToldAt > 0 ? (int)(h.ToldAt - h.At) : -1 });
                }
                foreach (var p in presses) if (p.Known && now - p.At > JudgeMs + 5000) { p.Known = false; Missed++; notes.Add(new PressNote { Kind = "missed", At = p.At, What = p.What }); }
                presses.RemoveAll(p => now - p.At > JudgeMs + 10000);
            }
            return notes;
        }
        public bool Waiting { get { lock (gate) return heard.Count > 0 || presses.Count > 0; } }

        // The press's sound from all samples: in each, the sudden rises near the log's time are laid beside those of the others that
        // came as long after it, and where two take the same course, both are kept. (In one vault the presses come two seconds
        // apart, so the samples overlap: the same rise is never compared with itself, because it lies elsewhere in the other.) In lock.
        void Learn()
        {
            int n = samples.Count; var d = new byte[n][]; var rises = new List<int>[n]; known.Clear();
            int zero = (int)(Before / HighSound.StepMs);
            for (int i = 0; i < n; i++)
            {
                try { d[i] = Convert.FromBase64String(samples[i].Highs); } catch (FormatException) { d[i] = new byte[0]; }
                rises[i] = new List<int>();
                for (int k = Math.Max(2, zero - 16); k <= zero + 32 && (k + Long) * 3 <= d[i].Length; k++) if (HighSound.Mean(d[i], k) - HighSound.Mean(d[i], k - 2) >= Rise) rises[i].Add(k);
            }
            var lags = new List<int>();
            for (int i = 0; i < n; i++)
            {
                double best = Twins; int at = -1;
                foreach (int a in rises[i])
                {
                    double mine = best;
                    for (int j = 0; j < n; j++) if (j != i) foreach (int b in rises[j]) if (Math.Abs(a - b) <= 6) mine = Math.Min(mine, HighSound.Off(d[i], a, d[j], b, Long));
                    if (mine < best && !Elsewhere(d, i, a, zero)) { best = mine; at = a; }
                }
                if (at < 0) continue;
                var c = new byte[Long * 3]; Array.Copy(d[i], at * 3, c, 0, c.Length); known.Add(c); lags.Add((int)((at - zero) * HighSound.StepMs));
            }
            lags.Sort(); lag = lags.Count > 0 ? lags[lags.Count / 2] : 0;
        }

        // Whether the course that begins here comes at a time without a press too, as a weapon's shots do: then it isn't the press's.
        bool Elsewhere(byte[][] d, int mine, int from, int zero)
        {
            for (int j = 0; j < d.Length; j++)
                for (int k = 2; (k + Long) * 3 <= d[j].Length; k++)
                {
                    if (HighSound.Mean(d[j], k) - HighSound.Mean(d[j], k - 2) < Rise || HighSound.Off(d[mine], from, d[j], k, Long) >= Twins) continue;
                    long at = samples[j].At + (long)((k - from) * HighSound.StepMs);   // when its press would have been
                    if (at < samples[0].At - 400) continue;                            // (the presses before the oldest one kept are not known)
                    if (!samples.Exists(s => Math.Abs(s.At - at) < 400) && !presses.Exists(p => Math.Abs(p.At - at) < 400)) return true;
                }
            return false;
        }
    }

    // How loud three bands above the marks' reach are, a number each every 32 ms, for the last 90 seconds. In memory only.
    public class HighSound
    {
        const int Every = 1536, Keep = 2816;
        public const double StepMs = Every * 1000.0 / VoiceEar.Rate;
        static readonly double[] Middle = { 4600, 7700, 12500 };
        readonly double[] b0 = new double[3], a1 = new double[3], a2 = new double[3], x1 = new double[3], x2 = new double[3], y1 = new double[3], y2 = new double[3], sum = new double[3];
        readonly byte[] ring = new byte[Keep * 3]; readonly long[] at = new long[Keep]; int have;
        public long Last { get; private set; }  // the newest step's number, from 0; -1: none yet
        public HighSound() { Last = -1; for (int b = 0; b < 3; b++) { double w = 2 * Math.PI * Middle[b] / VoiceEar.Rate, al = Math.Sin(w) / 4; b0[b] = al / (1 + al); a1[b] = -2 * Math.Cos(w) / (1 + al); a2[b] = (1 - al) / (1 + al); } }
        // How many steps were added.
        public int Hear(float[] s, int count, double now)
        {
            int fresh = 0;
            for (int i = 0; i + 1 < count; i += 2)
            {
                double x = (s[i] + s[i + 1]) / 2 + 1e-12;
                for (int b = 0; b < 3; b++) { double y = b0[b] * (x - x2[b]) - a1[b] * y1[b] - a2[b] * y2[b]; x2[b] = x1[b]; x1[b] = x; y2[b] = y1[b]; y1[b] = y; sum[b] += y * y; }
                if (++have < Every) continue;
                int next = (int)(++Last % Keep); have = 0; fresh++;
                for (int b = 0; b < 3; b++) { ring[next * 3 + b] = (byte)Math.Max(0, Math.Min(120, 120 + 10 * Math.Log10(sum[b] / Every + 1e-12))); sum[b] = 0; }   // dB over -120
                at[next] = (long)(now - (count - i) / 2 * 1000.0 / VoiceEar.Rate);
            }
            return fresh;
        }
        public long TimeOf(long step) { return at[step % Keep] - (long)StepMs; }   // when the step began
        public double Mean(long step) { return Mean(ring, (int)(step % Keep)); }
        public static double Mean(byte[] d, int k) { return (d[k * 3] + d[k * 3 + 1] + d[k * 3 + 2]) / 3.0; }
        // How far two courses are from each other, in dB, over so many steps.
        public static double Off(byte[] a, int from, byte[] b, int at, int steps) { double sum = 0; for (int k = 0; k < steps * 3; k++) sum += Math.Abs(a[from * 3 + k] - b[at * 3 + k]); return sum / (steps * 3); }
        public double Off(long from, byte[] b, int steps) { double sum = 0; for (int k = 0; k < steps; k++) { int i = (int)((from + k) % Keep); for (int c = 0; c < 3; c++) sum += Math.Abs(ring[i * 3 + c] - b[k * 3 + c]); } return sum / (steps * 3); }
        // Base64 of low, middle, high in turn.
        public string Between(long from, long to)
        {
            var got = new List<byte>();
            for (long s = Math.Max(0, Last - Keep + 1); s <= Last; s++) { int i = (int)(s % Keep); if (at[i] >= from && at[i] <= to) for (int b = 0; b < 3; b++) got.Add(ring[i * 3 + b]); }
            return Convert.ToBase64String(got.ToArray());
        }
    }
}
