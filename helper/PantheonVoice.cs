// Pantheon: a dialogue line's sound, told by its shape (2026-12-27). The owner: "learn what each dialogue transmission is
// by watching the screen for the transmission box and listening to the transmission audio signature", "an iterative
// process that can withstand in-game music and mission SFX".
//
// What it does: a voice line is the same recording each time the game plays it. Its strongest tones (a time and a pitch
// each) stay where they are under music, shots and explosions, though some are drowned. So a line is kept as pairs of such
// tones ("marks"): two pitches and the time between them, and when in the line they come. A line is recognized when enough
// marks of what is heard fall on one line's marks with one and the same shift in time; music and noise do not line up.
//   VoiceEar     sound in (48,000 samples a second, stereo), marks out. The voice stands in the middle of the stereo
//                picture, most music and effects do not: what differs between left and right is taken off each tone.
//   VoiceBook    the lines known by their marks: finds one in what was heard, and learns from each hearing. A mark heard
//                again at the same place gains; one that came once and not again (music, a shot, a squad mate talking) goes.
// What it keeps: marks only. No sound is written to a file, ever: the last 45 seconds are held in memory. Speech can't be made
// from marks: a line holds at most MaxMarks of them, without loudness or voice.
// What it sends: nothing. No Windows part is used here, so all of it is tested on Linux (tools/Test-VoiceLines.ps1).
// The listening itself (Warframe's own sound only) is PantheonVoiceListen.cs.
using System;
using System.Collections.Generic;

namespace Pantheon
{
    // One mark: Key packs the two pitches and the time between them; At is its moment, in steps of 16 ms.
    public struct VoiceMark
    {
        public int Key; public int At;
        public VoiceMark(int key, int at) { Key = key; At = at; }
    }

    public class VoiceEar
    {
        public const int Rate = 48000;         // samples a second it takes
        public const double StepMs = 16;       // one step of time
        const int Down = 6;                    // to 8,000 a second
        const int Size = 512, Hop = 128;       // 64 ms looked at, every 16 ms
        const int Low = 16, High = 230;        // 250 to 3,600 Hz, where speech is
        const int Near = 9, Around = 4;        // a tone is the strongest within so many pitches and steps
        const int Fan = 6, Reach = 60;         // each tone is paired with the next few, at most about a second later

        static readonly float[] Taps = MakeTaps();
        static readonly double[] Window = MakeWindow(), Cos = MakeTurn(true), Sin = MakeTurn(false);

        // Each sample is written twice, a filter's length apart, so the newest ones always lie in one piece (no wrapping inside
        // the filter, which is most of the work).
        readonly float[] tailL = new float[Taps.Length * 2], tailR = new float[Taps.Length * 2];
        int tailAt, phase;
        readonly double[] mid = new double[Size], side = new double[Size];
        int filled;
        readonly double[] re = new double[Size], im = new double[Size];
        readonly float[][] frames = new float[2 * Around + 1][];
        readonly float[] means = new float[2 * Around + 1];
        int step;
        readonly List<int> toneAt = new List<int>(), toneOf = new List<int>();
        readonly List<VoiceMark> marks = new List<VoiceMark>();

        // (2026-12-27, the owner: "very lightweight, not create waste data, and keep a rolling recording of only the warframe
        // output") The last 45 seconds, the middle of the stereo picture at 8,000 samples a second: 0.7 MB, in memory only,
        // each piece written over by the next. From it a line that waits for its review can be played (Clip).
        const int RingSeconds = 45, Slow = Rate / Down;
        readonly short[] ring = new short[RingSeconds * Slow];
        long heard;                            // samples put in the ring so far

        public VoiceEar() { for (int i = 0; i < frames.Length; i++) frames[i] = new float[High + Near + 1]; }

        // Steps heard so far (the clock the marks' At runs on).
        public int Step { get { return step; } }
        // How many tones were found: 0 for silence.
        public int Tones { get; private set; }

        static float[] MakeTaps()
        {
            const int n = 72; var t = new float[n]; double sum = 0;
            for (int i = 0; i < n; i++)
            {
                double x = i - (n - 1) / 2.0, c = 3700.0 / Rate * 2;
                double s = Math.Sin(Math.PI * c * x) / (Math.PI * x);
                t[i] = (float)(s * (0.54 - 0.46 * Math.Cos(2 * Math.PI * i / (n - 1)))); sum += t[i];
            }
            for (int i = 0; i < n; i++) t[i] = (float)(t[i] / sum);
            return t;
        }
        static double[] MakeWindow() { var w = new double[Size]; for (int i = 0; i < Size; i++) w[i] = 0.5 - 0.5 * Math.Cos(2 * Math.PI * i / Size); return w; }
        static double[] MakeTurn(bool cos) { var w = new double[Size / 2]; for (int i = 0; i < Size / 2; i++) { double a = -2 * Math.PI * i / Size; w[i] = cos ? Math.Cos(a) : Math.Sin(a); } return w; }

        // Where each place goes before the transform.
        static readonly int[] Swap = MakeSwap();
        static int[] MakeSwap()
        {
            var w = new int[Size];
            for (int i = 1, j = 0; i < Size; i++) { int bit = Size >> 1; for (; (j & bit) != 0; bit >>= 1) j ^= bit; j ^= bit; w[i] = j; }
            return w;
        }

        // Sound in: left and right in turn, 16 bits each. The marks found since come from Take.
        public void Hear(short[] samples, int count)
        {
            int n = Taps.Length; float[] taps = Taps, left = tailL, right = tailR;
            for (int i = 0; i + 1 < count; i += 2)
            {
                left[tailAt] = left[tailAt + n] = samples[i]; right[tailAt] = right[tailAt + n] = samples[i + 1];
                if (++tailAt == n) tailAt = 0;
                if (++phase < Down) continue;
                phase = 0;
                float l = 0, r = 0; int j = tailAt;
                for (int k = 0; k < taps.Length; k++, j++) { float t = taps[k]; l += t * left[j]; r += t * right[j]; }
                float both = (l + r) * 0.5f;
                ring[(int)(heard++ % ring.Length)] = (short)Math.Max(-32768f, Math.Min(32767f, both));
                mid[filled] = both; side[filled] = (l - r) * 0.5;
                if (++filled == Size)
                {
                    Look();
                    Array.Copy(mid, Hop, mid, 0, Size - Hop); Array.Copy(side, Hop, side, 0, Size - Hop);
                    filled = Size - Hop;
                }
            }
        }

        // The sound between two steps as a WAV file's bytes, or null when it is no longer held.
        public byte[] Clip(int from, int to)
        {
            long a = Math.Max(0, (long)from * Hop), b = Math.Min(heard, (long)to * Hop);
            if (b - a < Slow / 2 || a < heard - ring.Length) return null;
            int n = (int)(b - a), o = 44; var w = new byte[44 + n * 2];
            Action<int, string> word = (at, t) => { for (int i = 0; i < 4; i++) w[at + i] = (byte)t[i]; };
            Action<int, int> number = (at, v) => { for (int i = 0; i < 4; i++) w[at + i] = (byte)(v >> (8 * i)); };
            word(0, "RIFF"); number(4, 36 + n * 2); word(8, "WAVE"); word(12, "fmt "); number(16, 16); w[20] = 1; w[22] = 1;
            number(24, Slow); number(28, Slow * 2); w[32] = 2; w[34] = 16; word(36, "data"); number(40, n * 2);
            for (long i = a; i < b; i++) { short v = ring[(int)(i % ring.Length)]; w[o++] = (byte)v; w[o++] = (byte)(v >> 8); }
            return w;
        }
        public void Forget() { Array.Clear(ring, 0, ring.Length); }

        // The marks found since the last call.
        public VoiceMark[] Take() { var a = marks.ToArray(); marks.Clear(); return a; }

        void Look()
        {
            // Middle and side go through one transform together (one real, one imaginary) and are taken apart after it.
            for (int i = 0; i < Size; i++) { re[i] = mid[i] * Window[i]; im[i] = side[i] * Window[i]; }
            Turn(re, im);
            int ring = step % frames.Length; var f = frames[ring]; double sum = 0;
            for (int k = Low - Near; k < f.Length; k++)
            {
                int m = Size - k;
                double mr = (re[k] + re[m]) / 2, mi = (im[k] - im[m]) / 2, sr = (im[k] + im[m]) / 2, si = (re[m] - re[k]) / 2;
                double a = Math.Sqrt(mr * mr + mi * mi) - Math.Sqrt(sr * sr + si * si);
                f[k] = a <= 1 ? 0f : (float)Math.Log(a);
                sum += f[k];
            }
            means[ring] = (float)(sum / (f.Length - (Low - Near)));
            step++;
            if (step >= frames.Length) Tone(step - 1 - Around);
        }

        void Tone(int at)
        {
            var f = frames[at % frames.Length]; float floor = means[at % frames.Length] + 0.9f;
            if (floor < 3f) floor = 3f;   // near silence
            for (int k = Low; k <= High; k++)
            {
                float v = f[k];
                if (v < floor || v < f[k - 1] || v <= f[k + 1]) continue;
                bool top = true;
                for (int d = 2; d <= Near && top; d++) if (f[k - d] > v || f[k + d] > v) top = false;
                for (int t = at - Around; t <= at + Around && top; t++)
                {
                    if (t == at) continue;
                    var g = frames[t % frames.Length];
                    for (int d = -Near; d <= Near; d++) if (g[k + d] > v || (g[k + d] == v && t < at)) { top = false; break; }
                }
                if (!top) continue;
                Tones++;
                Pair(at, k);
            }
        }

        // The new tone with those shortly before it: at most Fan pairs begin at each earlier tone.
        readonly List<int> used = new List<int>();
        void Pair(int at, int k)
        {
            int gone = 0; while (gone < toneAt.Count && at - toneAt[gone] > Reach) gone++;
            if (gone > 0) { toneAt.RemoveRange(0, gone); toneOf.RemoveRange(0, gone); used.RemoveRange(0, gone); }
            for (int i = 0; i < toneAt.Count; i++)
            {
                int dt = at - toneAt[i];
                if (dt < 2 || used[i] >= Fan) continue;
                used[i]++;
                marks.Add(new VoiceMark(Key(toneOf[i], k, dt), toneAt[i]));
            }
            toneAt.Add(at); toneOf.Add(k); used.Add(0);
        }

        public static int Key(int first, int second, int dt) { return (first << 14) | (second << 6) | dt; }

        static void Turn(double[] re, double[] im)
        {
            double[] Cos = VoiceEar.Cos, Sin = VoiceEar.Sin; int[] swap = Swap;
            for (int i = 0; i < Size; i++)
            {
                int j = swap[i];
                if (i < j) { double t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
            }
            for (int len = 2; len <= Size; len <<= 1)
            {
                int half = len / 2, stride = Size / len;
                for (int i = 0; i < Size; i += len)
                    for (int k = 0, w = 0; k < half; k++, w += stride)
                    {
                        int a = i + k, b = a + half;
                        double c = Cos[w], s = Sin[w], br = re[b], bi = im[b], ar = re[a], ai = im[a];
                        double xr = br * c - bi * s, xi = br * s + bi * c;
                        re[b] = ar - xr; im[b] = ai - xi; re[a] = ar + xr; im[a] = ai + xi;
                    }
            }
        }
    }

    // One line as the book knows it.
    public class VoiceLine
    {
        public string Id;                                   // the log's code, or "heard:<n>" for one without a code
        public int Heard;                                   // how many hearings taught it
        public int[] Keys = new int[0];                     // its marks...
        public short[] Ats = new short[0];                  // ...when they come in the line (steps)...
        public byte[] Seen = new byte[0];                   // ...and in how many hearings each was there
        // A line is settled when two hearings or more share marks: before that its marks may be the music of that moment.
        public int Solid { get { int n = 0; for (int i = 0; i < Seen.Length; i++) if (Seen[i] >= 2) n++; return n; } }
    }

    // What was recognized: Hits marks fell together where Chance were to be expected; Start is the step the line began at.
    public class VoiceMatch
    {
        public string Id; public int Hits; public double Share; public int Start; public int Next; public string NextId;
        public int Spread;                      // in how many of the line's eight equal parts marks were met
        public bool Solid;                      // looked for by marks that two hearings share
    }

    public class VoiceBook
    {
        public const int MaxMarks = 700;       // marks kept for each line
        public int MaxLines = 1500;            // lines kept; the least heard go first
        public int MinHits = 9;                // fewer marks together are no recognition
        public int MinSpread = 4;              // of eight parts of the line
        public double MinShare = 0.06;         // of the marks looked for
        readonly Dictionary<string, VoiceLine> lines = new Dictionary<string, VoiceLine>();
        // Coarse key -> where it is found (line number, place in the line), so a pitch one step off still meets it.
        readonly Dictionary<int, List<long>> index = new Dictionary<int, List<long>>();
        readonly List<VoiceLine> order = new List<VoiceLine>();
        bool stale = true;

        public ICollection<VoiceLine> Lines { get { return lines.Values; } }
        public VoiceLine Get(string id) { VoiceLine l; return lines.TryGetValue(id, out l) ? l : null; }
        public void Put(VoiceLine l) { lines[l.Id] = l; stale = true; }
        public bool Remove(string id) { stale = true; return lines.Remove(id); }

        static int Coarse(int key) { return ((key >> 15) << 12) | (((key >> 7) & 127) << 5) | ((key & 63) >> 1); }
        static bool Alike(int a, int b)
        {
            return Math.Abs((a >> 14) - (b >> 14)) <= 1 && Math.Abs(((a >> 6) & 255) - ((b >> 6) & 255)) <= 1 && Math.Abs((a & 63) - (b & 63)) <= 1;
        }

        void Index()
        {
            index.Clear(); order.Clear();
            foreach (var l in lines.Values)
            {
                int n = order.Count; order.Add(l);
                // Once hearings share marks, only those shared are looked for; the others wait for their second time.
                bool settled = l.Solid >= 24;
                for (int i = 0; i < l.Keys.Length; i++)
                {
                    if (settled && l.Seen[i] < 2) continue;
                    int c = Coarse(l.Keys[i]); List<long> at;
                    if (!index.TryGetValue(c, out at)) index[c] = at = new List<long>(2);
                    at.Add(((long)n << 32) | (uint)i);
                }
            }
            stale = false;
        }

        static readonly int[] Off = { -1, 0, 1 };

        // The best line in the marks of a stretch, or null. Only: look for this one alone.
        public VoiceMatch Find(IList<VoiceMark> heard, string only = null)
        {
            if (stale) Index();
            var votes = new Dictionary<long, int>(); int lone = -2;
            if (only != null) { lone = -1; for (int i = 0; i < order.Count; i++) if (order[i].Id == only) lone = i; if (lone < 0) return null; }
            var seenHere = new HashSet<int>();
            for (int q = 0; q < heard.Count; q++)
            {
                int key = heard[q].Key, f1 = key >> 14, f2 = (key >> 6) & 255, dt = key & 63;
                seenHere.Clear();
                foreach (int a in Off) foreach (int b in Off) foreach (int d in Off)
                {
                    if (dt + d < 0 || dt + d > 63) continue;
                    int c = Coarse(VoiceEar.Key(f1 + a, f2 + b, dt + d));
                    if (!seenHere.Add(c)) continue;
                    List<long> at; if (!index.TryGetValue(c, out at)) continue;
                    foreach (long p in at)
                    {
                        int n = (int)(p >> 32), i = (int)(p & 0xffffffff);
                        if (lone >= 0 && n != lone) continue;
                        var l = order[n];
                        if (!Alike(key, l.Keys[i])) continue;
                        long slot = ((long)n << 32) | (uint)(heard[q].At - l.Ats[i] + (1 << 30));
                        int v; votes.TryGetValue(slot, out v); votes[slot] = v + 1;
                    }
                }
            }
            // A line's count is that of a shift and its two neighbors; the runner-up is the best of the other lines.
            var best = new Dictionary<int, long>();   // line -> count, shift
            foreach (var kv in votes)
            {
                int v = kv.Value, x; if (votes.TryGetValue(kv.Key - 1, out x)) v += x; if (votes.TryGetValue(kv.Key + 1, out x)) v += x;
                int n = (int)(kv.Key >> 32); long was;
                if (!best.TryGetValue(n, out was) || (int)(was >> 32) < v) best[n] = ((long)v << 32) | (kv.Key & 0xffffffff);
            }
            int bestN = -1, bestV = 0, nextN = -1, nextV = 0, shift = 0;
            foreach (var kv in best)
            {
                int v = (int)(kv.Value >> 32);
                if (v > bestV) { nextV = bestV; nextN = bestN; bestV = v; bestN = kv.Key; shift = (int)(kv.Value & 0xffffffff) - (1 << 30); }
                else if (v > nextV) { nextV = v; nextN = kv.Key; }
            }
            if (bestN < 0) return null;
            var L = order[bestN]; int looked = L.Solid >= 24 ? L.Solid : L.Keys.Length;
            var met = Met(L, heard, shift, 1); int hits = 0, first = int.MaxValue, last = int.MinValue; bool settled = L.Solid >= 24;
            for (int i = 0; i < L.Ats.Length; i++) if (!settled || L.Seen[i] >= 2) { first = Math.Min(first, L.Ats[i]); last = Math.Max(last, L.Ats[i]); }
            int parts = 0;
            for (int i = 0; i < met.Length; i++) if (met[i] && (!settled || L.Seen[i] >= 2)) { hits++; parts |= 1 << Math.Min(7, (L.Ats[i] - first) * 8 / Math.Max(1, last - first + 1)); }
            int spread = 0; for (; parts != 0; parts &= parts - 1) spread++;
            return new VoiceMatch { Id = L.Id, Hits = hits, Share = looked == 0 ? 0 : (double)hits / looked, Start = shift, Next = nextV, NextId = nextN < 0 ? null : order[nextN].Id, Spread = spread, Solid = settled };
        }

        // Which of a line's marks are in what was heard, the line beginning at step Start (give or take Slack steps).
        static bool[] Met(VoiceLine l, IList<VoiceMark> heard, int start, int slack)
        {
            var got = new bool[l.Keys.Length]; var at = new Dictionary<int, List<int>>();
            for (int i = 0; i < l.Keys.Length; i++) { int t = l.Ats[i]; List<int> a; if (!at.TryGetValue(t, out a)) at[t] = a = new List<int>(4); a.Add(i); }
            foreach (var h in heard)
                for (int d = -slack; d <= slack; d++)
                {
                    List<int> a; if (!at.TryGetValue(h.At - start + d, out a)) continue;
                    foreach (int i in a) if (!got[i] && Alike(h.Key, l.Keys[i])) got[i] = true;
                }
            return got;
        }

        // Whether a match may be told as sure: enough marks, clearly more than any other line, and from the whole line, not one
        // word or tone that two lines share. A line heard once is never sure: its marks may be that moment's music.
        public bool Sure(VoiceMatch m) { return m != null && m.Solid && m.Hits >= MinHits && m.Hits >= 2 * m.Next && m.Share >= MinShare && (m.Spread >= MinSpread || (m.Spread == MinSpread - 1 && m.Share >= 2 * MinShare)); }

        // A line was "recognized" while none was spoken: what matched is music or an effect it was learned with. Those marks
        // are forgotten. Returns how many.
        public int Unlearn(string id, IList<VoiceMark> heard)
        {
            var l = Get(id); if (l == null) return 0;
            var m = Find(heard, id); if (m == null || m.Hits < MinHits) return 0;
            var met = Met(l, heard, m.Start, 2); int n = 0; foreach (bool b in met) if (b) n++;
            var k = new int[l.Keys.Length - n]; var a = new short[k.Length]; var s = new byte[k.Length];
            for (int i = 0, o = 0; i < met.Length; i++) if (!met[i]) { k[o] = l.Keys[i]; a[o] = l.Ats[i]; s[o++] = l.Seen[i]; }
            l.Keys = k; l.Ats = a; l.Seen = s; stale = true; return n;
        }

        // A hearing of a line taken in: its marks from step From on, for Steps steps (from the box's opening to its closing,
        // or the seconds after the log's time). The first hearing is kept as it is; each later one is laid over what is
        // known where the two agree best, so a start that is a second off does no harm. Returns the marks that agreed: 0 for
        // a first hearing, -1 when the two do not agree at all (nothing is changed then: the label may be wrong).
        public int Learn(string id, IList<VoiceMark> heard, int from, int steps)
        {
            var mine = new List<VoiceMark>();
            foreach (var h in heard) if (h.At >= from && h.At < from + steps) mine.Add(h);
            VoiceLine l = Get(id);
            if (l == null || l.Keys.Length == 0)
            {
                l = new VoiceLine { Id = id, Heard = 1 };
                Fill(l, mine, from, null, null, 0); Put(l); Trim(); return 0;
            }
            var m = Find(mine, id);
            if (m == null || m.Hits < MinHits) return -1;
            var byKey = new Dictionary<int, List<int>>();
            for (int i = 0; i < l.Keys.Length; i++) { int c = Coarse(l.Keys[i]); List<int> at; if (!byKey.TryGetValue(c, out at)) byKey[c] = at = new List<int>(2); at.Add(i); }
            var got = new bool[l.Keys.Length]; var fresh = new List<VoiceMark>(); int agreed = 0;
            foreach (var h in mine)
            {
                int key = h.Key, f1 = key >> 14, f2 = (key >> 6) & 255, dt = key & 63; bool known = false;
                foreach (int a in Off) foreach (int b in Off) foreach (int d in Off)
                {
                    if (dt + d < 0 || dt + d > 63) continue;
                    List<int> at; if (!byKey.TryGetValue(Coarse(VoiceEar.Key(f1 + a, f2 + b, dt + d)), out at)) continue;
                    foreach (int i in at) if (Alike(key, l.Keys[i]) && Math.Abs(h.At - m.Start - l.Ats[i]) <= 2) { known = true; if (!got[i]) { got[i] = true; agreed++; } }
                }
                if (!known) fresh.Add(h);
            }
            l.Heard++;
            Fill(l, fresh, m.Start, got, l, l.Heard); stale = true;
            return agreed;
        }

        // The line's marks made anew: known ones with one more seen where got, then the fresh ones. Past the limit the
        // least seen go; from the fourth hearing on, those seen once and not in this hearing go too.
        static void Fill(VoiceLine l, List<VoiceMark> fresh, int start, bool[] got, VoiceLine old, int heard)
        {
            var rows = new List<int[]>();
            if (old != null)
                for (int i = 0; i < old.Keys.Length; i++)
                {
                    int s = Math.Min(250, old.Seen[i] + (got[i] ? 1 : 0));
                    if (heard >= 4 && s < 2) continue;
                    rows.Add(new[] { old.Keys[i], old.Ats[i], s });
                }
            foreach (var f in fresh) { int at = f.At - start; if (at > -200 && at < 4000) rows.Add(new[] { f.Key, at, 1 }); }
            if (rows.Count > MaxMarks)
            {
                // Those seen most stay; among equals an even share over the whole line, so its end isn't lost.
                var ranked = new List<int[]>(rows.Count);
                for (int i = 0; i < rows.Count; i++) ranked.Add(new[] { rows[i][2], (int)((uint)(i * 2654435761L) >> 1), i });
                ranked.Sort((a, b) => a[0] != b[0] ? b[0].CompareTo(a[0]) : a[1].CompareTo(b[1]));
                var keep = new List<int>(); for (int i = 0; i < MaxMarks; i++) keep.Add(ranked[i][2]);
                keep.Sort(); var cut = new List<int[]>(MaxMarks); foreach (int i in keep) cut.Add(rows[i]); rows = cut;
            }
            l.Keys = new int[rows.Count]; l.Ats = new short[rows.Count]; l.Seen = new byte[rows.Count];
            for (int i = 0; i < rows.Count; i++) { l.Keys[i] = rows[i][0]; l.Ats[i] = (short)rows[i][1]; l.Seen[i] = (byte)rows[i][2]; }
        }

        void Trim()
        {
            while (lines.Count > MaxLines)
            {
                VoiceLine least = null;
                foreach (var l in lines.Values) if (least == null || l.Heard < least.Heard) least = l;
                lines.Remove(least.Id); stale = true;
            }
        }

        // A line's marks as text and back: 7 bytes each (key 22 bits, moment 16, seen 8), in base64.
        public static string Pack(VoiceLine l)
        {
            var b = new byte[l.Keys.Length * 7];
            for (int i = 0, o = 0; i < l.Keys.Length; i++, o += 7)
            {
                int k = l.Keys[i]; b[o] = (byte)k; b[o + 1] = (byte)(k >> 8); b[o + 2] = (byte)(k >> 16); b[o + 3] = (byte)(k >> 24);
                b[o + 4] = (byte)l.Ats[i]; b[o + 5] = (byte)(l.Ats[i] >> 8); b[o + 6] = l.Seen[i];
            }
            return Convert.ToBase64String(b);
        }
        public static VoiceLine Unpack(string id, int heard, string text)
        {
            var b = Convert.FromBase64String(text); int n = b.Length / 7;
            var l = new VoiceLine { Id = id, Heard = heard, Keys = new int[n], Ats = new short[n], Seen = new byte[n] };
            for (int i = 0, o = 0; i < n; i++, o += 7)
            {
                l.Keys[i] = b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24);
                l.Ats[i] = (short)(b[o + 4] | (b[o + 5] << 8)); l.Seen[i] = b[o + 6];
            }
            return l;
        }
    }
}
