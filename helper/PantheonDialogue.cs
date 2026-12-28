// Pantheon: what each of Warframe's dialogue lines is, learned hearing by hearing (2026-12-27). The owner: "a way for Pantheon
// to learn what each dialogue transmission is by watching the screen for the transmission box and listening to the
// transmission audio signature ... an iterative process ... correlated to in-game events", and "a page that can give what
// pantheon parses a human review".
//
// DialogueBox    finds the box of a line in the parts of the game's picture where the game draws it.
// DialogueBook   puts three witnesses together: the game's log (a code for each radio line, up to 10 s late), the box (who
//                speaks and the words) and the sound (VoiceBook, PantheonVoice.cs). A line is a hearing once its witnesses
//                have had time to come; those that agree make it surer, those that contradict less sure. What happens in the
//                mission around it is counted too, against how often that happens anyway.
// The player's word is final: a line they called right, corrected or refused is never changed by a later hearing.
// Pure: no window, file, sound device or network here (Pantheon.Dialogue.psm1 has those). Tests: tools/Test-VoiceLines.ps1.
using System;
using System.Collections.Generic;
using System.Text;

namespace Pantheon
{
    // A box found in a picture: where its name and words stand, in the part's pixels.
    public class DialogueBox
    {
        public string Place;                   // right, left, middle
        public int NameTop, NameBottom, NameLeft, NameRight;   // 0 when no name was seen
        public int WordsTop, WordsBottom;
        public bool Foe;                       // the name is red

        // Where the game draws a line, measured on kept pictures of an ultrawide window [S], for a window 1,080 high: x from the
        // left, or from the right (negative: the edge plus x), y from the top. The middle holds words alone.
        public static int[] Part(string place, int width, int height)
        {
            double k = height / 1080.0; int x0, x1, y0, y1;
            if (place == "right") { x0 = width - (int)(414 * k); x1 = width - (int)(64 * k); y0 = (int)(672 * k); y1 = (int)(764 * k); }
            else if (place == "left") { x0 = (int)(34 * k); x1 = (int)(400 * k); y0 = (int)(626 * k); y1 = (int)(722 * k); }
            else { x0 = width / 2 - (int)(560 * k); x1 = width / 2 + (int)(560 * k); y0 = (int)(928 * k); y1 = (int)(984 * k); }
            x0 = Math.Max(0, x0); x1 = Math.Min(width, x1);
            return new[] { x0, y0, Math.Max(0, x1 - x0), Math.Max(0, y1 - y0) };
        }

        static bool IsName(int r, int g, int b) { return b >= 130 && b - r >= 85 && g - r >= 45 && b - g >= 18 && b - g <= 95; }   // about 28,140,192
        static bool IsFoe(int r, int g, int b) { return r >= 125 && r - g >= 95 && r - b >= 90 && Math.Abs(g - b) <= 28; }        // about 176,16,20
        static bool IsWord(int r, int g, int b) { return r >= 188 && g >= 188 && b >= 180 && Math.Max(r, Math.Max(g, b)) - Math.Min(r, Math.Min(g, b)) <= 30; }

        // Looks for a box in a part's pixels (4 bytes each: blue, green, red, any). High: the window's height. Null: none.
        // Words have thin strokes: a row of them has many short runs, a lit wall one long run.
        public static DialogueBox Find(byte[] px, int stride, int w, int h, string place, int high)
        {
            double k = high / 1080.0; int longest = Math.Max(4, (int)(9 * k));
            var name = new int[h]; var foe = new int[h]; var words = new int[h];
            var from = new int[h]; var to = new int[h];
            for (int y = 0; y < h; y++)
            {
                int runN = 0, runF = 0, runW = 0; from[y] = w; to[y] = 0;
                for (int x = 0, o = y * stride; x <= w; x++, o += 4)
                {
                    int b = 0, g = 0, r = 0; if (x < w) { b = px[o]; g = px[o + 1]; r = px[o + 2]; }
                    if (x < w && IsName(r, g, b)) runN++; else { if (runN > 0 && runN <= longest) { name[y]++; from[y] = Math.Min(from[y], x - runN); to[y] = Math.Max(to[y], x); } runN = 0; }
                    if (x < w && IsFoe(r, g, b)) runF++; else { if (runF > 0 && runF <= longest) { foe[y]++; from[y] = Math.Min(from[y], x - runF); to[y] = Math.Max(to[y], x); } runF = 0; }
                    if (x < w && IsWord(r, g, b)) runW++; else { if (runW > 0 && runW <= longest) words[y]++; runW = 0; }
                }
            }
            var box = new DialogueBox { Place = place };
            if (place != "middle")
            {
                int nTop, nBottom, fTop, fBottom, nameTo = (int)(34 * k);
                Band(name, 0, Math.Min(h, nameTo), 3, out nTop, out nBottom); Band(foe, 0, Math.Min(h, nameTo), 3, out fTop, out fBottom);
                box.Foe = fBottom - fTop > nBottom - nTop; if (box.Foe) { nTop = fTop; nBottom = fBottom; }
                int tall = nBottom - nTop;
                if (tall < 7 * k || tall > 20 * k) return null;
                box.NameTop = nTop; box.NameBottom = nBottom; box.NameLeft = w;
                for (int y = nTop; y < nBottom; y++) { box.NameLeft = Math.Min(box.NameLeft, from[y]); box.NameRight = Math.Max(box.NameRight, to[y]); }
                // On the right the name ends at the box's right edge, on the left it begins at its left one.
                if (place == "right" ? box.NameRight < w - 14 * k : box.NameLeft > 22 * k) return null;
                if (box.NameRight - box.NameLeft < 16 * k) return null;
                Band(words, nBottom, h, 4, out box.WordsTop, out box.WordsBottom);
                return box;
            }
            Band(words, 0, h, 8, out box.WordsTop, out box.WordsBottom);
            return box.WordsBottom - box.WordsTop >= 8 * k ? box : null;
        }

        // The rows from the first to the last with at least Least strokes.
        static void Band(int[] rows, int from, int to, int least, out int top, out int bottom)
        {
            top = bottom = 0; bool any = false;
            for (int y = from; y < to; y++) if (rows[y] >= least) { if (!any) { top = y; any = true; } bottom = y + 1; }
        }
    }

    public class DialogueTie { public string Kind; public int Times; public List<int> Gaps = new List<int>(); }

    // One line as the player sees it.
    public class DialogueLine
    {
        public string Id; public bool Code;    // Code: the game's log names it; else a number of our own
        public string Speaker = "", Words = "", Meaning = "", Answer = "";   // Answer: "", right, fixed, no
        public int Heard, InLog, InBox, InSound, Agreed, Against, Missions;
        public int SoundRight, SoundWrong; public long LeadMs;   // the sound against the log, and how much sooner it told (all together)
        public long FirstAt, LastAt, AnsweredAt; public int Refused; public string Mission = "", Picture = "";
        public Dictionary<string, int> Said = new Dictionary<string, int>(), Modes = new Dictionary<string, int>();
        public Dictionary<string, DialogueTie> Ties = new Dictionary<string, DialogueTie>();
        public bool Doubt;                     // answered, but a later hearing says otherwise

        // From 0 to 100. Hearings where two witnesses agree raise it, contradictions weigh double; one hearing is at most half.
        public int Sure
        {
            get
            {
                if (Answer == "right" || Answer == "fixed") return Doubt ? 80 : 100;
                double lone = Math.Max(0, Heard - Agreed) * 0.25;
                double v = (Agreed + lone + 0.4) / (Agreed + lone + 2.0 * Against + 1.8);
                if (Words.Length == 0) v *= 0.8; if (Speaker.Length == 0) v *= 0.85;
                return (int)Math.Round(100 * v);
            }
        }
        // What waits for review comes in this order: much heard and unsure first.
        public double Wait { get { return Answer == "no" || (Answer.Length > 0 && !Doubt) ? 0 : (100 - Sure) * Math.Log(1 + Heard); } }
    }

    // One line spoken, while its witnesses still come in.
    class DialogueHearing { public string Id; public long At, ToldAt; public bool Started, Done, Tied; public DialogueSeen Box; public string Line; public string Mode, Mission; }
    public class DialogueSeen { public long From, To; public string Place, Name = "", Words = ""; public string Picture = ""; public bool Used; }
    class DialogueSound { public string Id; public long At, ToldAt; public bool Used; }
    class DialogueEvent { public string Kind; public long At; }

    // Gives the marks and the sound between two moments (Unix ms), or null. The helper's listener; a test's stand-in.
    public interface IDialogueSound { List<VoiceMark> Between(double from, double to); int StepOf(double at); double TimeOf(int step); byte[] Clip(double from, double to); }

    public class DialogueBook
    {
        public const int MaxLines = 1000, MaxClips = 12;
        // (2026-12-27, the owner's first missions: of 37 lines with a code only 7 had words) The log is up to 10 s late, and a box comes
        // 1 to 10 s after its line is named and stays up some seconds more.
        const int SettleMs = 26000, BoxMs = 12000;
        const int BeforeMs = 20000, AfterMs = 45000;   // what happens so long before or after a line may belong to it

        readonly object gate = new object();
        public readonly VoiceBook Sounds = new VoiceBook { MaxLines = MaxLines };
        readonly Dictionary<string, DialogueLine> lines = new Dictionary<string, DialogueLine>();
        readonly List<DialogueHearing> hearings = new List<DialogueHearing>();
        readonly List<DialogueSeen> boxes = new List<DialogueSeen>();
        readonly List<DialogueSound> sounds = new List<DialogueSound>();
        readonly List<DialogueEvent> events = new List<DialogueEvent>();
        readonly Dictionary<string, int> eventCount = new Dictionary<string, int>();
        readonly Dictionary<string, byte[]> clips = new Dictionary<string, byte[]>(); readonly List<string> clipOrder = new List<string>();
        readonly List<string> goneOut = new List<string>();
        public double PlayedMs;                // mission time watched, for how often an event comes anyway
        public int Next = 1;                   // the number of the next line without a code
        string mode = "", mission = ""; long missionTick;
        public int Changes { get; private set; }
        public int Told { get; private set; }  // sounds recognized since the start

        public Dictionary<string, int> EventCounts { get { return eventCount; } }
        public DialogueLine[] Lines { get { lock (gate) { var a = new DialogueLine[lines.Count]; lines.Values.CopyTo(a, 0); return a; } } }
        public DialogueLine Get(string id) { lock (gate) { DialogueLine l; return lines.TryGetValue(id ?? "", out l) ? l : null; } }
        public void Put(DialogueLine l) { lock (gate) lines[l.Id] = l; }

        // Who speaks, by the end of a code ("DTauSurvivalLifeSuppIncoming1250Ikki": Ikki); "" when it isn't said there.
        public static string SpeakerOf(string code)
        {
            int i = code.Length; while (i > 0 && char.IsLetter(code[i - 1])) i--;
            if (i == 0 || i == code.Length || !char.IsDigit(code[i - 1]) || code.Length - i < 2) return "";
            var s = new StringBuilder();
            for (int k = i; k < code.Length; k++) { if (k > i && char.IsUpper(code[k]) && char.IsLower(code[k - 1])) s.Append(' '); s.Append(code[k]); }
            return s.ToString();
        }

        static string Plain(string t) { var s = new StringBuilder(); foreach (char c in t ?? "") if (char.IsLetterOrDigit(c)) s.Append(char.ToLowerInvariant(c)); return s.ToString(); }

        // How alike two texts are, 0 to 1: the screen reader gets a letter wrong now and then, and a marker may hide a word.
        public static double Alike(string a, string b)
        {
            a = Plain(a); b = Plain(b); if (a.Length == 0 || b.Length == 0) return 0; if (a == b) return 1;
            var row = new int[b.Length + 1]; for (int j = 0; j <= b.Length; j++) row[j] = j;
            for (int i = 1; i <= a.Length; i++)
            {
                int corner = row[0]; row[0] = i;
                for (int j = 1; j <= b.Length; j++) { int up = row[j]; row[j] = Math.Min(Math.Min(up, row[j - 1]) + 1, corner + (a[i - 1] == b[j - 1] ? 0 : 1)); corner = up; }
            }
            return 1 - (double)row[b.Length] / Math.Max(a.Length, b.Length);
        }
        // One name is the other, or a part of it ("Gambler" and "The Gambler").
        public static bool SameName(string a, string b)
        {
            string x = Plain(a), y = Plain(b); if (x.Length < 2 || y.Length < 2) return false;
            return x == y || (x.Length >= 4 && y.Length >= 4 && (x.EndsWith(y) || y.EndsWith(x) || Alike(x, y) >= 0.75));
        }

        // The mission now: its kind and something that is another for each one. Empty: none is played.
        public void SetMission(string kind, string which, long now)
        {
            lock (gate)
            {
                if (missionTick > 0 && mission.Length > 0) { long d = now - missionTick; if (d > 0 && d < 30000) PlayedMs += d; }
                missionTick = now; mode = kind ?? ""; mission = which ?? "";
            }
        }

        // The log names a line. Started: "Updated pulled nextQueued", which comes as it begins; without it the line may only
        // have been received. At: the log's time. ToldAt: when Pantheon read it.
        public void Log(string id, long at, long toldAt, bool started)
        {
            if (string.IsNullOrEmpty(id)) return;
            lock (gate)
            {
                for (int i = hearings.Count - 1; i >= 0; i--)
                {
                    var o = hearings[i];
                    if (o.Id != id || Math.Abs(at - o.At) > 12000) continue;
                    if (started && !o.Started && !o.Done) { o.At = at; o.Started = true; }
                    return;
                }
                hearings.Add(new DialogueHearing { Id = id, At = at, ToldAt = toldAt, Started = started, Mode = mode, Mission = mission });
            }
        }
        public void Box(DialogueSeen b) { if (b != null) lock (gate) { if (!IsNotice(b.Name, b.Words)) boxes.Add(b); else if (b.Picture.Length > 0) goneOut.Add(b.Picture); } }
        // The game's own notices ("CREDITS", "PRIMARY AMMO"): no name, and not one small letter.
        public static bool IsNotice(string name, string words)
        {
            if (!string.IsNullOrEmpty(name)) return false;
            bool any = false; foreach (char c in words ?? "") { if (char.IsLower(c)) return false; if (char.IsUpper(c)) any = true; }
            return any;
        }
        // Lines of our own that were such notices, learned before they were told apart; never one the player answered.
        public int DropNotices()
        {
            lock (gate)
            {
                var gone = new List<DialogueLine>(); foreach (var l in lines.Values) if (!l.Code && l.Answer.Length == 0 && IsNotice(l.Speaker, l.Words)) gone.Add(l);
                foreach (var l in gone) Remove(l); if (gone.Count > 0) Changes++;
                return gone.Count;
            }
        }
        void Remove(DialogueLine l)
        {
            if (l.Picture.Length > 0) goneOut.Add(l.Picture);
            lines.Remove(l.Id); Sounds.Remove(l.Id); clips.Remove(l.Id); clipOrder.Remove(l.Id);
        }
        public void Event(string kind, long at)
        {
            if (string.IsNullOrEmpty(kind)) return;
            lock (gate) { events.Add(new DialogueEvent { Kind = kind, At = at }); int n; eventCount.TryGetValue(kind, out n); eventCount[kind] = n + 1; }
        }

        // What the last seconds sound like, asked about once a second. Returns the line told now, or null.
        public string Listen(IDialogueSound sound, long now)
        {
            if (sound == null) return null;
            lock (gate)
            {
                var m = Sounds.Find(sound.Between(now - 7000, now));
                if (!Sounds.Sure(m)) return null;
                long at = (long)sound.TimeOf(m.Start);
                foreach (var s in sounds) if (s.Id == m.Id && Math.Abs(s.At - at) < 4000) return null;
                sounds.Add(new DialogueSound { Id = m.Id, At = at, ToldAt = now }); Told++;
                return m.Id;
            }
        }

        DialogueLine Line(string id, bool code)
        {
            DialogueLine l; if (!lines.TryGetValue(id, out l)) lines[id] = l = new DialogueLine { Id = id, Code = code, Speaker = code ? SpeakerOf(id) : "" };
            return l;
        }

        // What has had its time is settled. LogRead: the log is being read and is up to date, so a line that it should
        // have named and did not was not spoken.
        public void Tick(long now, IDialogueSound sound, bool logRead)
        {
            lock (gate)
            {
                hearings.Sort((a, b) => a.At.CompareTo(b.At));
                for (int i = 0; i < hearings.Count; i++)
                    if (!hearings[i].Done && now - hearings[i].At >= SettleMs) Settle(hearings[i], i + 1 < hearings.Count ? hearings[i + 1].At : long.MaxValue, NextNamed(i), sound);
                foreach (var b in boxes.ToArray()) if (!b.Used && now - b.To >= SettleMs) SettleBox(b, sound);
                foreach (var s in sounds) if (!s.Used && now - s.At >= SettleMs + 4000) SettleSound(s, sound, logRead);
                foreach (var h in hearings) if (h.Done && !h.Tied && now - h.At >= AfterMs + 12000) Tie(h);
                hearings.RemoveAll(h => h.Done && h.Tied); boxes.RemoveAll(b => b.Used); sounds.RemoveAll(s => s.Used && now - s.At > 60000);
                events.RemoveAll(e => now - e.At > 180000);
                Trim();
            }
        }

        // When the log next named another line that began: from then on a box is that one's.
        long NextNamed(int i)
        {
            for (int k = i + 1; k < hearings.Count; k++) if (hearings[k].Started && hearings[k].Id != hearings[i].Id && !hearings[k].Id.StartsWith("own:")) return hearings[k].At;
            return long.MaxValue;
        }

        void Settle(DialogueHearing h, long nextAt, long namedAt, IDialogueSound sound)
        {
            h.Done = true;
            DialogueLine l; lines.TryGetValue(h.Id, out l);
            if (l != null && l.Answer == "no") { h.Tied = true; Claim(h.Id, h.At, h, null); return; }
            string by = l != null && l.Speaker.Length > 0 ? l.Speaker : SpeakerOf(h.Id);
            // Its box: one that came up after the line was named and before the next one was. A name that is another's belongs to
            // another line; words without a name are taken when the line began, but one with its name comes first.
            DialogueSeen mine = null; double best = 1e9; bool other = false;
            foreach (var b in boxes)
            {
                double d = b.From - h.At; if (b.Used || d < -1500 || d > (h.Started ? BoxMs : 6000) || b.From >= namedAt) continue;
                bool named = b.Name.Length > 0 && by.Length > 0 && SameName(b.Name, by);
                bool known = l != null && l.Words.Length > 0 && Alike(b.Words, l.Words) >= 0.8;
                bool bare = b.Name.Length == 0 && h.Started && d >= -500 && (l == null || l.Words.Length == 0);
                if (!named && !known && !bare && !(b.Name.Length > 0 && by.Length == 0)) { if (b.Name.Length > 0 && b.Place != "middle" && Math.Abs(d) < 2500) other = true; continue; }
                double cost = Math.Abs(d - 500) - (known ? 3000 : 0) + (bare && !known ? 3000 : 0); if (cost < best) { best = cost; mine = b; }
            }
            bool wrongSound; bool heardIt = Claim(h.Id, h.At, h, out wrongSound);
            // Received, but nothing began, showed or sounded: no hearing.
            if (!h.Started && mine == null && !heardIt) { h.Tied = true; return; }
            if (l == null) l = Line(h.Id, true);
            h.Line = l.Id; Count(l, h.At, h); l.InLog++;
            int witnesses = 1 + (heardIt ? 1 : 0);
            if (mine != null) { mine.Used = true; h.Box = mine; l.InBox++; witnesses++; Read(l, mine); TakeOver(l); }
            else if (other) l.Against++;
            if (heardIt) l.InSound++;
            if (wrongSound) l.Against++;
            if (witnesses >= 2) l.Agreed++;
            Learn(l, sound, h.At, mine, nextAt); Changes++;
        }

        // The same words were learned before as a line of our own, their code having been missed: the two become one, with the
        // player's answer. What was learned of the other's sound goes; the code's own hearings teach it again.
        void TakeOver(DialogueLine l)
        {
            if (Plain(l.Words).Length < 12) return;
            foreach (var o in new List<DialogueLine>(lines.Values))
            {
                if (o.Code || o == l || o.Answer == "no" || Alike(o.Words, l.Words) < 0.85) continue;
                if (o.Speaker.Length > 0 && l.Speaker.Length > 0 && !SameName(o.Speaker, l.Speaker)) continue;
                if (o.Answer.Length > 0 && l.Answer.Length == 0) { l.Answer = o.Answer; l.AnsweredAt = o.AnsweredAt; l.Speaker = o.Speaker; l.Words = o.Words; l.Meaning = o.Meaning; if (l.Picture.Length > 0) { goneOut.Add(l.Picture); l.Picture = ""; } }
                foreach (var kv in o.Said) { int n; if (l.Said.TryGetValue(kv.Key, out n) || l.Said.Count < 8) l.Said[kv.Key] = n + kv.Value; }
                Remove(o);
            }
        }

        // The sound's own answer near a line, judged by the log.
        bool Claim(string id, long at, DialogueHearing h, out bool wrong)
        {
            wrong = false; bool right = false;
            foreach (var s in sounds)
            {
                if (s.Used || s.At < at - 2500 || s.At > at + 4000) continue;
                DialogueLine o;
                if (s.Id == id) { s.Used = true; right = true; if (lines.TryGetValue(id, out o)) { o.SoundRight++; o.LeadMs += Math.Max(-15000, Math.Min(15000, h.ToldAt - s.ToldAt)); } }
                else if (Math.Abs(s.At - at) < 1500 && lines.TryGetValue(s.Id, out o) && o.Code && h.Started) { s.Used = true; wrong = true; o.SoundWrong++; }
            }
            return right;
        }
        void Claim(string id, long at, DialogueHearing h, object none) { bool w; Claim(id, at, h, out w); }

        // A box no code belongs to: known by its words, else a line of its own.
        void SettleBox(DialogueSeen b, IDialogueSound sound)
        {
            b.Used = true; if (Plain(b.Words).Length < 6) return;
            DialogueLine l = null; double best = 0.84;
            foreach (var o in lines.Values)
            {
                if (o.Words.Length == 0 || (b.Name.Length > 0 && o.Speaker.Length > 0 && !SameName(b.Name, o.Speaker))) continue;
                double a = Alike(b.Words, o.Words); if (a > best) { best = a; l = o; }
            }
            if (l != null && l.Answer == "no") return;
            bool again = l != null;
            if (l == null) l = Line("own:" + Next++, false);
            var h = new DialogueHearing { Id = l.Id, Line = l.Id, At = b.From, ToldAt = b.To, Done = true, Box = b, Mode = mode, Mission = mission };
            Count(l, b.From, h); l.InBox++; Read(l, b);
            bool wrong, heardIt = Claim(l.Id, b.From, h, out wrong); if (heardIt) l.InSound++;
            if (heardIt || (again && !wrong)) l.Agreed++; if (wrong) l.Against++;
            Learn(l, sound, b.From, b, long.MaxValue); hearings.Add(h); Changes++;
        }

        // A sound told that nobody else saw. A line the log always names was not spoken then: what matched was music or an
        // effect, and is forgotten. A line of our own (hubs, words alone) was heard.
        void SettleSound(DialogueSound s, IDialogueSound sound, bool logRead)
        {
            s.Used = true; DialogueLine l; if (!lines.TryGetValue(s.Id, out l)) return;
            if (l.Code)
            {
                if (!logRead) return;
                l.SoundWrong++; Changes++;
                if (sound != null) Sounds.Unlearn(l.Id, sound.Between(s.At - 1000, s.At + 14000));
                return;
            }
            var h = new DialogueHearing { Id = l.Id, Line = l.Id, At = s.At, ToldAt = s.ToldAt, Done = true, Mode = mode, Mission = mission };
            Count(l, s.At, h); l.InSound++; hearings.Add(h); Changes++;
        }

        void Count(DialogueLine l, long at, DialogueHearing h)
        {
            l.Heard++; if (l.FirstAt == 0) l.FirstAt = at; l.LastAt = at;
            if (h.Mission.Length > 0 && h.Mission != l.Mission) { l.Missions++; l.Mission = h.Mission; }
            if (h.Mode.Length > 0) { int n; l.Modes.TryGetValue(h.Mode, out n); l.Modes[h.Mode] = n + 1; }
        }

        // The words read in a box, against those read before: the text read most often counts, the longer of equals (words
        // appear letter by letter, and a cut one is shorter).
        void Read(DialogueLine l, DialogueSeen b)
        {
            bool done = l.Answer == "right" || l.Answer == "fixed";
            if (b.Name.Length > 0 && !done && l.Speaker.Length == 0) l.Speaker = b.Name;
            if (Plain(b.Words).Length < 3) return;
            if (l.Words.Length > 0 && Alike(l.Words, b.Words) < 0.6 && !Plain(l.Words).StartsWith(Plain(b.Words)) && !Plain(b.Words).StartsWith(Plain(l.Words))) { l.Against++; if (done) l.Doubt = true; }
            int n; l.Said.TryGetValue(b.Words, out n); l.Said[b.Words] = n + 1;
            if (l.Said.Count > 8) { string least = null; foreach (var kv in l.Said) if (kv.Key != b.Words && (least == null || kv.Value < l.Said[least])) least = kv.Key; l.Said.Remove(least); }
            if (!done)
            {
                string top = ""; int most = 0;
                foreach (var kv in l.Said) if (kv.Value > most || (kv.Value == most && kv.Key.Length > top.Length)) { top = kv.Key; most = kv.Value; }
                l.Words = top;
                if (b.Picture.Length > 0) { if (l.Picture.Length > 0) goneOut.Add(l.Picture); l.Picture = b.Picture; b.Picture = ""; }
            }
            if (b.Picture.Length > 0) goneOut.Add(b.Picture);
        }

        void Learn(DialogueLine l, IDialogueSound sound, long at, DialogueSeen box, long nextAt)
        {
            if (sound == null) return;
            // The log's times are whole seconds, up to one early. The box's end is the line's, else the next line's start.
            long from = (box != null ? Math.Min(at, box.From) : at) - 700, to = box != null ? box.To + 400 : at + 9000;
            to = Math.Min(Math.Min(to, nextAt == long.MaxValue ? nextAt : nextAt + 300), from + 20000); if (to - from < 1200) return;
            var marks = sound.Between(from, to); if (marks.Count < 40) return;
            int got = Sounds.Learn(l.Id, marks, sound.StepOf(from), (int)((to - from) / VoiceEar.StepMs));
            // Twice in a row nothing alike: the first hearing was a wrong one, and learning begins anew.
            if (got < 0) { if (++l.Refused >= 2) { Sounds.Remove(l.Id); Sounds.Learn(l.Id, marks, sound.StepOf(from), (int)((to - from) / VoiceEar.StepMs)); l.Refused = 0; } } else l.Refused = 0;
            if (l.Wait > 0) Clip(l.Id, sound.Clip(from, to));
        }

        // The newest sound of a line that waits for its review: in memory only, MaxClips at most, gone with the answer.
        void Clip(string id, byte[] wav)
        {
            if (wav == null) return;
            if (clips.ContainsKey(id)) clipOrder.Remove(id);
            clips[id] = wav; clipOrder.Add(id);
            while (clipOrder.Count > MaxClips) { clips.Remove(clipOrder[0]); clipOrder.RemoveAt(0); }
        }
        public byte[] ClipOf(string id) { lock (gate) { byte[] b; return clips.TryGetValue(id ?? "", out b) ? b : null; } }
        public void DropClips() { lock (gate) { clips.Clear(); clipOrder.Clear(); } }

        // Which events came around a hearing: the nearest of each kind, with its gap in seconds.
        void Tie(DialogueHearing h)
        {
            h.Tied = true; DialogueLine l; if (h.Line == null || !lines.TryGetValue(h.Line, out l)) return;
            var near = new Dictionary<string, long>();
            foreach (var e in events)
            {
                long d = e.At - h.At; if (d < -BeforeMs || d > AfterMs) continue;
                long was; if (!near.TryGetValue(e.Kind, out was) || Math.Abs(d) < Math.Abs(was)) near[e.Kind] = d;
            }
            foreach (var kv in near)
            {
                DialogueTie t; if (!l.Ties.TryGetValue(kv.Key, out t)) l.Ties[kv.Key] = t = new DialogueTie { Kind = kv.Key };
                t.Times++; t.Gaps.Add((int)Math.Round(kv.Value / 1000.0)); if (t.Gaps.Count > 12) t.Gaps.RemoveAt(0);
            }
            if (near.Count > 0) Changes++;
        }

        // The event a line goes with: in 3 hearings and 3 of 5 at least, always about as many seconds before or after it, and
        // at least five times as often as it would come in so short a stretch by chance. Null when none does. Low, High: the
        // middle half of the gaps, in seconds (below 0: before the line).
        public object[] TieOf(DialogueLine l)
        {
            lock (gate)
            {
                DialogueTie best = null; int low = 0, high = 0; double top = 0, minutes = Math.Max(1, PlayedMs / 60000);
                foreach (var t in l.Ties.Values)
                {
                    if (t.Times < 3 || (double)t.Times / Math.Max(1, l.Heard) < 0.6) continue;
                    var g = new List<int>(t.Gaps); g.Sort(); int a = g[g.Count / 4], b = g[(g.Count * 3) / 4], close = 0;
                    if (b - a > 20) continue;
                    foreach (int x in g) if (x >= a - 3 && x <= b + 3) close++;
                    double share = (double)t.Times / Math.Max(1, l.Heard) * close / g.Count; if (share < 0.6) continue;
                    int all; eventCount.TryGetValue(t.Kind, out all);
                    double chance = 1 - Math.Exp(-all / minutes * (b - a + 7) / 60.0);
                    if (share < 5 * chance) continue;
                    double worth = share / Math.Max(0.05, chance); if (worth > top) { top = worth; best = t; low = a; high = b; }
                }
                return best == null ? null : new object[] { best.Kind, best.Times, low, high };
            }
        }

        // The player's answer. Returns false when there is no such line.
        public bool Say(string id, string answer, string speaker, string words, string meaning, long now)
        {
            lock (gate)
            {
                DialogueLine l; if (!lines.TryGetValue(id ?? "", out l)) return false;
                l.Answer = answer; l.AnsweredAt = answer.Length > 0 ? now : 0; l.Doubt = false;
                if (answer == "fixed") { l.Speaker = speaker ?? ""; l.Words = words ?? ""; l.Meaning = meaning ?? ""; }
                if (answer == "no") Sounds.Remove(l.Id);
                if (answer.Length > 0)
                {
                    if (l.Picture.Length > 0) { goneOut.Add(l.Picture); l.Picture = ""; }
                    clips.Remove(id); clipOrder.Remove(id);
                }
                Changes++; return true;
            }
        }

        // Pictures no line needs any more, for the caller to delete.
        public string[] TakeGone() { lock (gate) { var a = goneOut.ToArray(); goneOut.Clear(); return a; } }

        void Trim()
        {
            while (lines.Count > MaxLines)
            {
                DialogueLine least = null;
                foreach (var l in lines.Values) if (l.Answer.Length == 0 && (least == null || l.Heard < least.Heard || (l.Heard == least.Heard && l.LastAt < least.LastAt))) least = l;
                if (least == null) return;
                Remove(least);
            }
        }
    }
}
