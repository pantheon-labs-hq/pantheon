// Pantheon: the hum of a syndicate medallion that is near (2026-12-28). The owner: "Listen for the audio cue of picking them
// up", "some of them even make an ambient sound when you get close, in fornax and albrecht's lab tilesets", "They have their
// own sounds between the two tilesets", "Make sure you're listening for the wavering variations that play with the sound."
//
// What it is for: where a medallion was picked up teaches the map's tiles its exact spot. The game's log opens its reward popup
// at each pickup, but for many other rewards too, and names the medallion's picture only the first time one of its kind is
// taken (Pantheon.Live.psm1). So a named one teaches the sound, and the sound tells the others.
// The sound (a nightwalk on Fornax, 2026-12-28, seven popups): one recording that begins anew every 17.8 seconds, its wavering in
// it, and that ends with the pickup. It is loud only in the last two or three seconds of the way there, so pickups alone don't
// teach it: it is learned when the player stands beside a medallion for two rounds of it and then takes it. After that, three
// seconds up to a pickup are laid over the loop at every place: how many of the numbers in the upper seven bands lie within 3 dB
// of it, at one loudness for all? Other sounds only add to the hum, so a shot spoils its own moment and no more. (Agreement of
// the courses, tried first, could not tell popups from other moments.) On that nightwalk 0.88 to 1.00 at the seven popups, at
// most 0.82 at 160 other moments; much of that is the hum's colour and loudness, less its wavering.
// What it keeps: one round of each tileset's hum as those numbers, and what was decided about popups. No recording: no speech can
// be made from it. In memory: the last two minutes of the same numbers. It sends nothing.
// Tests: tools/Test-VoiceLines.ps1, on a made-up hum.
using System;
using System.Collections.Generic;

namespace Pantheon
{
    // One round of a tileset's hum: Steps times eleven bands, as Base64. Tiles: the tileset, as the medallion's picture is named
    // (TauFornax, EntratiLab).
    public class PickupLoop { public long At; public string What = "", Tiles = "", Bands = ""; public int Steps; }
    // Hum: the share of numbers that fit a known hum, 0 to 1 (-1: none known). Heard: a popup without a name was a medallion.
    public class PickupNote { public long At; public string What = "", Tiles = ""; public double Hum = -1; public bool Heard, Learned; }

    public class PickupCue
    {
        public const double Near = 0.86;       // so well fits a medallion's hum
        const int B = BandSound.Bands, Low = 4, Long = 24, Back = 8;   // the lower four bands don't count; steps of 128 ms: 3 s, ending up to 1 s before the popup
        const double Within = 3, Louder = 4;   // dB: from the loop, and all together louder or softer than it was learned
        const int Short = 40, Most = 320;      // steps: how short and long a round can be (5 to 41 s)

        readonly object gate = new object(); readonly BandSound bands = new BandSound();
        readonly List<PickupLoop> loops = new List<PickupLoop>();
        public PickupLoop[] Loops { get { lock (gate) return loops.ToArray(); } }
        public void Put(PickupLoop[] kept) { lock (gate) { loops.Clear(); loops.AddRange(kept); } }

        // Left and right in turn, from the listener on the sound's own thread.
        public void Hear(float[] sound, int count, double now) { lock (gate) bands.Hear(sound, count, now); }

        // A popup, a second or more after it: what is a medallion's picture's name (then it can teach), "other" for another reward, or
        // "" when the log does not say. Null: that time was not listened to.
        public PickupNote Judge(long at, string what)
        {
            byte[] d; lock (gate) d = bands.Before(at);
            return Judge(at, what, d);
        }
        // d: the steps up to the popup, eleven numbers each.
        public PickupNote Judge(long at, string what, byte[] d)
        {
            if (d.Length < (Long + Back) * B) return null;
            what = what ?? ""; int cut = what.IndexOf("DogTag", StringComparison.Ordinal);
            var note = new PickupNote { At = at, What = what, Tiles = cut > 0 ? what.Substring(0, cut) : "" };
            foreach (var l in Loops)
            {
                if (cut > 0 && l.Tiles != note.Tiles) continue;
                byte[] k; try { k = Convert.FromBase64String(l.Bands); } catch (FormatException) { continue; }
                if (l.Steps < Short || k.Length != l.Steps * B) continue;
                double hum = Hum(d, k); if (hum <= note.Hum) continue;
                note.Hum = hum; if (cut <= 0) note.Tiles = l.Tiles;
            }
            note.Heard = what.Length == 0 && note.Hum >= Near;
            if (cut > 0 && note.Hum < 0)
            {
                var one = Round(d);
                if (one != null) lock (gate) { loops.Add(new PickupLoop { At = at, What = what, Tiles = note.Tiles, Steps = one.Length / B, Bands = Convert.ToBase64String(one) }); note.Learned = true; }
            }
            return note;
        }

        static double Hum(byte[] d, byte[] loop)
        {
            int n = d.Length / B, round = loop.Length / B; double best = 0; var r = new double[Long * (B - Low)]; var sorted = new double[r.Length];
            for (int e = 0; e <= Back; e++)
                for (int p = 0; p < round; p++)
                {
                    int c = 0; for (int t = 0; t < Long; t++) for (int b = Low; b < B; b++) r[c++] = d[(n - e - Long + t) * B + b] - loop[(p + t) % round * B + b];
                    Array.Copy(r, sorted, c); Array.Sort(sorted); double g = Math.Max(-Louder, Math.Min(Louder, sorted[c / 2]));
                    int fit = 0; foreach (var x in r) if (Math.Abs(x - g) <= Within) fit++;
                    best = Math.Max(best, (double)fit / c);
                }
            return Math.Round(best, 3);
        }

        // The round of a sound that repeats itself up to the end of d, two rounds of it or more: the middle of what each place had.
        // Null: nothing repeats, or it only stays the same.
        static byte[] Round(byte[] d)
        {
            int n = d.Length / B; const int Look = 60; var fits = new List<double>();
            for (int lag = Short; lag <= Most && n >= lag + Look; lag++) fits.Add(Same(d, n - Look, n, lag));
            if (fits.Count < Short) return null;
            var order = new List<double>(fits); order.Sort(); double top = order[order.Count - 1];
            if (top < 0.8 || top - order[order.Count / 2] < 0.15) return null;
            // Twice the round fits as well: the shortest that does, at its own best place.
            int at = fits.FindIndex(x => x >= top - 0.05); while (at + 1 < fits.Count && fits[at + 1] > fits[at]) at++;
            int round = Short + at, from = n - Look; while (from - 12 - round >= 0 && Same(d, from - 12, from, round) >= 0.7) from -= 12;
            from -= round; if (n - from < 2 * round) return null;
            var one = new byte[round * B]; var v = new List<byte>();
            for (int p = 0; p < round; p++) for (int b = 0; b < B; b++) { v.Clear(); for (int i = from + p; i < n; i += round) v.Add(d[i * B + b]); v.Sort(); one[p * B + b] = v[v.Count / 2]; }
            return one;
        }
        // How many numbers of these steps are within 3 dB of those a round earlier.
        static double Same(byte[] d, int from, int to, int lag)
        {
            int fit = 0; for (int t = from; t < to; t++) for (int b = Low; b < B; b++) if (Math.Abs(d[t * B + b] - d[(t - lag) * B + b]) <= Within) fit++;
            return (double)fit / ((to - from) * (B - Low));
        }
    }

    // How loud eleven bands from 530 to 15,000 Hz are, a number each every 128 ms, for the last two minutes. In memory only.
    public class BandSound
    {
        public const int Bands = 11; const int Every = 6144, Keep = 940;
        public const double StepMs = Every * 1000.0 / VoiceEar.Rate;
        readonly double[] b0 = new double[Bands], a1 = new double[Bands], a2 = new double[Bands], y1 = new double[Bands], y2 = new double[Bands], sum = new double[Bands];
        readonly byte[] ring = new byte[Keep * Bands]; readonly long[] at = new long[Keep]; double x1, x2; int have, next;
        public BandSound() { for (int b = 0; b < Bands; b++) { double w = 2 * Math.PI * 100 * Math.Pow(150, (b + 5) / 15.0) / VoiceEar.Rate, al = Math.Sin(w) / 6; b0[b] = al / (1 + al); a1[b] = -2 * Math.Cos(w) / (1 + al); a2[b] = (1 - al) / (1 + al); } }
        public void Hear(float[] s, int count, double now)
        {
            for (int i = 0; i + 1 < count; i += 2)
            {
                double x = (s[i] + s[i + 1]) / 2 + 1e-12, dx = x - x2; x2 = x1; x1 = x;
                for (int b = 0; b < Bands; b++) { double y = b0[b] * dx - a1[b] * y1[b] - a2[b] * y2[b]; y2[b] = y1[b]; y1[b] = y; sum[b] += y * y; }
                if (++have < Every) continue;
                for (int b = 0; b < Bands; b++) { ring[next * Bands + b] = (byte)Math.Max(0, Math.Min(120, 120 + 10 * Math.Log10(sum[b] / Every + 1e-12))); sum[b] = 0; }   // dB over -120
                at[next] = (long)(now - (count - i) / 2 * 1000.0 / VoiceEar.Rate); next = (next + 1) % Keep; have = 0;
            }
        }
        // The steps up to a moment (Unix ms), as far back as they follow each other; none when that moment itself was not heard.
        public byte[] Before(long to)
        {
            int k = 0; while (k < Keep && at[(next + Keep - 1 - k) % Keep] > to) k++;
            int from = k; long last = to; while (k < Keep && at[(next + Keep - 1 - k) % Keep] > 0 && last - at[(next + Keep - 1 - k) % Keep] <= 400) { last = at[(next + Keep - 1 - k) % Keep]; k++; }
            var got = new byte[(k - from) * Bands];
            for (int i = 0; i < k - from; i++) Array.Copy(ring, (next + Keep - k + i) % Keep * Bands, got, i * Bands, Bands);
            return got;
        }
    }
}
