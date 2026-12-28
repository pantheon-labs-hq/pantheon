// Pantheon: the last seconds of Warframe's sound, kept ready for its dialogue lines (2026-12-27; the owner chose "Yes, on my
// PC only", and: "very lightweight, not create waste data, and keep a rolling recording of only the warframe output").
//
// What it does: takes the game's sound as GameSound (PantheonSound.cs) hands it over and gives it to VoiceEar
// (PantheonVoice.cs). In memory only: the last 45 seconds of sound, thinned to 8,000 numbers a second (0.7 MB), and the
// marks of the last 90 seconds. Each piece is written over by later ones, never to a file, and Forget wipes it.
// What is in it: all that Warframe plays, so also squad mates in the game's own voice chat. Their speech becomes marks like
// any other sound, and marks that do not come again with a line are dropped (VoiceBook).
// It opens nothing and sends nothing.
using System;
using System.Collections.Generic;

namespace Pantheon
{
    public class VoiceListener : IDialogueSound
    {
        const int KeepSteps = 90000 / 16;      // 90 seconds of marks
        readonly object gate = new object();
        readonly List<VoiceMark> marks = new List<VoiceMark>();
        readonly VoiceEar ear = new VoiceEar();
        readonly short[] piece = new short[VoiceEar.Rate / 10 * 2];
        readonly System.Diagnostics.Stopwatch watch = new System.Diagnostics.Stopwatch();
        double stepZero = -1;                  // the wall clock (Unix ms) at step 0

        public long LoudAt;                    // when a tone was last heard: 0 for never (a muted game, or nothing given)
        public double WorkMs;                  // time spent on the sound so far
        public PressCue Cue;                   // in a Fornax Spy: what listens for a pressed console (PantheonPressCue.cs)
        public PickupCue Pickup;               // what listens for a medallion's hum (PantheonPickupCue.cs)
        public Func<double> Clock = () => (DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;   // a test's own

        // Left and right in turn, -1 to 1 (GameSound.Heard).
        public void Hear(float[] samples, int count)
        {
            lock (gate)
            {
                watch.Restart(); double now = Clock(), took = count / 2 * 1000.0 / VoiceEar.Rate;
                if (stepZero < 0) stepZero = now - took;
                // A program that plays nothing may give no sound at all: what is missing is taken as silence.
                double behind = now - took - (stepZero + ear.Step * VoiceEar.StepMs);
                if (behind > 60000) { stepZero += behind; marks.Clear(); ear.Forget(); }      // the PC slept
                else if (behind > 600) { Array.Clear(piece, 0, piece.Length); for (; behind > 100; behind -= 100) ear.Hear(piece, piece.Length); }
                for (int done = 0; done < count;)
                {
                    int n = Math.Min(count - done, piece.Length);
                    for (int i = 0; i < n; i++) { float v = samples[done + i] * 32767f; piece[i] = v > 32767f ? short.MaxValue : v < -32768f ? short.MinValue : (short)v; }
                    ear.Hear(piece, n); done += n;
                }
                var fresh = ear.Take();
                if (fresh.Length > 0) { LoudAt = (long)now; marks.AddRange(fresh); }
                int old = ear.Step - KeepSteps, gone = 0;
                while (gone < marks.Count && marks[gone].At < old) gone++;
                if (gone > 2000) marks.RemoveRange(0, gone);
                var cue = Cue; if (cue != null) cue.Hear(samples, count, now);
                var near = Pickup; if (near != null) near.Hear(samples, count, now);
                WorkMs += watch.Elapsed.TotalMilliseconds;
            }
        }

        // The marks between two moments (Unix ms), and the step a moment falls on.
        public List<VoiceMark> Between(double from, double to)
        {
            lock (gate)
            {
                int a = (int)((from - stepZero) / VoiceEar.StepMs), b = (int)((to - stepZero) / VoiceEar.StepMs);
                var got = new List<VoiceMark>();
                for (int i = marks.Count - 1; i >= 0 && marks[i].At >= a - 200; i--) if (marks[i].At >= a && marks[i].At <= b) got.Add(marks[i]);
                got.Reverse(); return got;
            }
        }
        public int StepOf(double at) { lock (gate) return (int)((at - stepZero) / VoiceEar.StepMs); }
        public double TimeOf(int step) { lock (gate) return stepZero + step * VoiceEar.StepMs; }
        // The sound between two moments as a WAV file's bytes, or null when it is gone.
        public byte[] Clip(double from, double to) { lock (gate) return stepZero < 0 ? null : ear.Clip((int)((from - stepZero) / VoiceEar.StepMs), (int)((to - stepZero) / VoiceEar.StepMs)); }
        public void Forget() { lock (gate) { ear.Forget(); ear.Take(); marks.Clear(); Array.Clear(piece, 0, piece.Length); } }
    }
}
