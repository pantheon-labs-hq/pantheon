// Pantheon screen reading for the trainer and live mode (workshop R133), compiled at run time (Add-Type).
// Owner's rules: capture the Warframe window only (2026-12-23: in front or behind other windows, its own picture by
// PrintWindow, never the screen, so never another program); no clicks, keys, hooks or reading the game's memory. Keys
// are only asked about (GetAsyncKeyState), and only while the game is in front. This file only finds the window, has
// it draw its own picture, and looks
// for the enemy's health bar in those pixels; and (Chime) hears what the PC plays, as any recorder may. It never
// sends anything anywhere.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public class BarRun
    {
        public string Colour;   // health (red), armour (gold), shield (cyan), overshield (purple: recharged shields, owner), damage (green)
        public int X0, X1;      // pixel range in the frame
    }

    public class BarReading
    {
        public bool Found;
        public int Y;            // row through the middle of the bar
        public int Left, Right;  // the bar's end caps (full length), or the coloured run's ends if no caps were seen
        public bool CapsSeen;
        public double Fill;      // coloured length (without the green part) / full length: health left once the DoTs are done
        public double Damage;    // the green part's length / full length: damage the damage-over-time statuses on the enemy
                                 // are still going to deal (owner, 2026-11-21). Health now = Fill + Damage.
        public int FillEnd;      // first pixel after the coloured part (without the green part)
        public double TrackRough, TrackApart, TrackSat, LevelInk, SideInk; public int LevelStripes, TrackLen;
        public double Shield = -1;     // boss bar: the shield bar's fill (-1: no shield)
        public string Colour;          // boss bar: the colour at the bar's left end
        public bool Invulnerable;      // boss bar: grey (the boss can't be hurt now)
        public double Overguard = -1;  // Eximus: share of the mint overguard stripe still bright (-1: no overguard stripe)  // how smooth the empty part is, and how far it stands apart (for learning)
        public List<BarRun> Runs = new List<BarRun>();
    }

    // A white shape on the enemy's plate (a letter, digit or status icon), as a 16x16 picture for matching.
    public class Glyph
    {
        public int X0, X1, Y0, Y1;
        public string Bits;      // 256 characters of 0/1, the shape scaled into 16x16
        public string Label;     // what it was matched to (a status, a digit), or null
        public int Distance;     // how many of the 256 cells differ from that template
        public char Hue;         // (2026-12-12) panel characters: 'r' red, 'c' cyan, '\0' neither (white, grey)
    }

    // (s59) One line of the objective panel: its characters left to right, and the usual character height.
    public class PanelLine
    {
        public int X0, X1, Y0, Y1, Height;
        public List<Glyph> Glyphs = new List<Glyph>();
        public string Text;      // the characters read (digits, %, /, :; '?' for letters and the unknown)
    }

    // (s59) A number read on the objective panel.
    public class PanelToken
    {
        public string Kind;      // percent, fraction, timer (Value in seconds), number
        public string Text;
        public long Value, Of;   // Of: a fraction's whole
        public int X0, X1, Y, Height;
        public bool AfterLetters; // on a line that starts with words (Overguard Exodamper 14583)
        public char Hue;          // (2026-12-12) its first character's colour: 'r' red, 'c' cyan, '\0' neither
    }

    // The text lines of a plate found around a bar: the name, the status icons with their stacks, the level.
    public class PlateText
    {
        public Rectangle Name, Icons, Level;   // empty when not seen
        public List<Glyph> IconGlyphs = new List<Glyph>();
    }

    // The armour integrity icon to the right of an armoured enemy's bar: a shield outline filled with gold from the
    // bottom; the gold drops as armour is stripped (owner's first recording, 2026-11-21).
    public class ArmourIcon
    {
        public bool Found;
        public int Top, Bottom, GoldTop, GoldRows, Left, Right;
        public bool RedLine;      // a red line on top of the gold (armour just stripped, to confirm)
        public double Integrity;  // gold height over a full icon's gold height, 0..1
    }

    // The large map overlay (owner's screenshots, 2026-11-21): a translucent blue-grey layout right of the middle with
    // cyan location icons, and a white triangle for the player that points where the character faces (the map turns
    // with the camera).
    public class MapReading
    {
        public bool Found;
        public Rectangle Area;          // the map, with a margin (kept as an area of interest)
        public int IconPixels;          // cyan icon pixels counted (every 2nd pixel)
        public bool ArrowFound;
        public int ArrowX, ArrowY;      // the player triangle's centre
        public double ArrowAngle;       // degrees, 0 = up (away from the camera), clockwise
        public double ArrowFit;         // how well the turned reference arrow overlaps it (0-1)
        public int EnemyMarks;          // red enemy markers on the map
        public List<string> Blobs = new List<string>();   // white shapes looked at (for learning)
    }

    // A damage number floating over an enemy (owner, 2026-11-21): its colour tells the kind of hit - white a normal hit,
    // yellow / orange / red crits of rising tier (exclamation marks after the number for higher tiers), cyan damage to
    // shields; a status icon after the number means the hit carried a status.
    public class DamageNumber
    {
        public int X0, Y0, X1, Y1;          // the number with its icon and marks
        public string Colour;               // white, yellow, orange, red, cyan, purple
        public int Glyphs;                  // digit-like shapes
        public bool Icon;                   // a status icon after the digits
        public Rectangle IconBox;
        public int Bangs;                   // exclamation marks after it
        public bool Clear;                  // not overlapping another number (worth reading)
        public string Text;                 // what OCR read (set by the trainer)
        public double Value = -1;           // the number, K and M expanded (set by the trainer)
    }

    // Smart recording (owner, 2026-11-21): frames are captured all the time into a short buffer; a key press the owner
    // chose (E, Q, Esc, mouse buttons) starts a burst: the last BufferMs of frames and the next BurstMs at a higher rate
    // are saved, skipping near-duplicates. Keys are read by asking Windows whether they are down (GetAsyncKeyState):
    // nothing is installed or hooked and nothing touches the game; only these keys, only while Warframe is in front
    // (frames also while it is behind other windows: its own picture, PrintWindow, 2026-12-23), and
    // only "a burst started, by which key" is kept. Its own thread; the trainer takes the newest frame to read it.
    public class SmartCapture : IDisposable
    {
        [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);
        public static readonly int[] KeyCodes = { 0x45, 0x51, 0x1B, 0x01, 0x02 };
        public static readonly string[] KeyNames = { "E", "Q", "Esc", "left click", "right click" };

        public string FramesDir;
        public int BufferMs = 2000, BurstMs = 5000, IdleEveryMs = 250, BurstEveryMs = 167, WholeEveryMs = 1000, BudgetMsPerMinute = 20000;
        public double DupDiff = 4.0;
        public volatile string Status = "waiting";
        public int Bursts, BurstSaved, BurstDuplicates, BurstOverBudget, Captures;
        public string LastTrigger = "";

        class Shot { public long T; public Bitmap B; public byte[] Th; }
        readonly object lk = new object();
        readonly LinkedList<Shot> ring = new LinkedList<Shot>();
        readonly List<long[]> spans = new List<long[]>();     // burst start/end, for the budget
        readonly List<string> events = new List<string>();    // lines for the trainer's log
        readonly bool[] down = new bool[5];
        System.Threading.Thread thread; volatile bool stop;
        long burstUntil, lastWhole; byte[] lastSaved;
        Bitmap newest; long newestT;

        static long Now() { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); }
        public bool InBurst(long now) { return now < burstUntil; }

        public void Start() { stop = false; thread = new System.Threading.Thread(Loop) { IsBackground = true, Name = "Pantheon smart capture" }; thread.Start(); }
        public void Stop()
        {
            stop = true;
            if (thread != null) thread.Join(5000);
            lock (lk) { foreach (var s in ring) s.B.Dispose(); ring.Clear(); if (newest != null) { newest.Dispose(); newest = null; } }
        }
        public void Dispose() { Stop(); }

        // The newest frame for the trainer to read (it owns it from then on), or null.
        public Bitmap TakeNewest(out long t) { lock (lk) { t = newestT; var b = newest; newest = null; return b; } }
        // Log lines since the last call: "burst|t|key|saved-before", "frame|t|whole/areas", "skip|t" ...
        public string[] DrainEvents() { lock (lk) { var a = events.ToArray(); events.Clear(); return a; } }

        void Loop()
        {
            while (!stop)
            {
                long now = Now();
                IntPtr w = Vision.WarframeWindow();
                if (w == IntPtr.Zero) { Status = "away"; for (int i = 0; i < down.Length; i++) down[i] = false; System.Threading.Thread.Sleep(150); continue; }
                string trig = null;
                // (2026-12-23) Frames go on with the game behind other windows, but keys count only while the game is in
                // front: GetAsyncKeyState sees every key pressed in any program, so with the game behind it would react
                // to what the player types elsewhere.
                bool front = Vision.GameInFront();
                for (int i = 0; i < KeyCodes.Length; i++)
                {
                    if (!front) { GetAsyncKeyState(KeyCodes[i]); down[i] = false; continue; }   // the "pressed since" bit read away, unused
                    short st = GetAsyncKeyState(KeyCodes[i]);
                    bool d = (st & 0x8000) != 0, since = (st & 1) != 0;   // down now, or pressed since the last look
                    if ((d && !down[i]) || (since && !d)) { if (trig == null) trig = KeyNames[i]; }
                    down[i] = d;
                }
                Bitmap b = null;
                try { b = Vision.CaptureWindow(w); } catch { }
                if (b == null) { System.Threading.Thread.Sleep(100); continue; }
                Feed(now, b, trig);
                int every = InBurst(now) ? BurstEveryMs : IdleEveryMs;
                int took = (int)(Now() - now);
                System.Threading.Thread.Sleep(Math.Max(10, every - took));
            }
        }

        // One captured frame (the capture thread calls it; tests call it directly). Takes over the bitmap.
        public void Feed(long now, Bitmap b, string trigger)
        {
            Captures++;
            byte[] th = Vision.Thumb(b);
            lock (lk) { if (newest != null) newest.Dispose(); newest = (Bitmap)b.Clone(); newestT = now; }
            if (!string.IsNullOrEmpty(trigger)) StartBurst(now, trigger);
            if (InBurst(now)) { SaveBurst(now, b, th); Status = "burst"; }
            else
            {
                lock (lk)
                {
                    ring.AddLast(new Shot { T = now, B = b, Th = th });
                    while (ring.Count > 0 && ring.First.Value.T < now - BufferMs) { ring.First.Value.B.Dispose(); ring.RemoveFirst(); }
                }
                Status = "recording";
            }
        }

        void StartBurst(long now, string key)
        {
            spans.RemoveAll(x => x[1] < now - 60000);
            long used = 0; foreach (var x in spans) used += Math.Min(x[1], now) - Math.Max(x[0], now - 60000);
            if (used >= BudgetMsPerMinute) { BurstOverBudget++; lock (lk) events.Add("over|" + now + "|" + key); return; }
            if (!InBurst(now))
            {
                Bursts++; LastTrigger = key;
                List<Shot> before;
                lock (lk) { before = ring.ToList(); ring.Clear(); }
                lock (lk) events.Add("burst|" + now + "|" + key + "|" + before.Count);
                foreach (var s in before) SaveBurst(s.T, s.B, s.Th);
                spans.Add(new long[] { now, now + BurstMs });
            }
            else { lock (lk) events.Add("extend|" + now + "|" + key); if (spans.Count > 0) spans[spans.Count - 1][1] = now + BurstMs; }
            burstUntil = now + BurstMs;
        }

        void SaveBurst(long t, Bitmap b, byte[] th)
        {
            if (lastSaved != null && Vision.ThumbDiff(th, lastSaved) < DupDiff) { BurstDuplicates++; lock (lk) events.Add("skip|" + t); b.Dispose(); return; }
            lastSaved = th;
            string kept = "whole";
            try
            {
                // In combat (the HUD on screen), keep the areas of interest, with a whole frame every WholeEveryMs.
                if (Vision.ScreenSignals(b)[0] >= 200 && t - lastWhole < WholeEveryMs)
                {
                    var bar = Vision.ReadHealthBar(b);
                    Vision.MaskOutside(b, Vision.InterestAreas(b, bar, Vision.ReadLargeMap(b)));
                    kept = "areas";
                }
                else lastWhole = t;
            }
            catch { }
            if (string.IsNullOrEmpty(FramesDir)) { b.Dispose(); return; }
            string path = System.IO.Path.Combine(FramesDir, t + ".png");
            while (System.IO.File.Exists(path)) { t++; path = System.IO.Path.Combine(FramesDir, t + ".png"); }
            BurstSaved++;
            lock (lk) events.Add("frame|" + t + "|" + kept);
            Vision.SavePngInBackground(b, path);
        }
    }

    public static class Vision
    {
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
        [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hWnd, out RECT rect);
        [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);

        // Whether a key is down right now (the snapshot key, plan 16). Windows is asked for the key's state: nothing is
        // installed or hooked, the key still reaches whatever window is in front, and nothing is sent anywhere.
        public static bool KeyDown(int virtualKey) { return (GetAsyncKeyState(virtualKey) & 0x8000) != 0; }
        [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hWnd, ref POINT point);

        // (2026-12-15) Whether the window in front is the game's is asked at every look, by five steps of the live
        // look, and a process's name costs about 45 ms to find each time (.NET lists every process and thread of
        // the PC for it): most of what the boss ring's step took. The answer is kept for the window it was found
        // for (the same handle, the same process id and the same window class) for FrontKeepMs at most; any other
        // window in front is looked up at once, so nothing but the game's window is ever taken for it. A lookup
        // that failed is not kept. No handle to the game's process is opened, now as before.
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hWnd, System.Text.StringBuilder name, int max);
        static readonly object frontLock = new object();
        static bool frontKept;
        static IntPtr frontWindow = IntPtr.Zero;
        static uint frontPid;
        static string frontClass = "";
        static bool frontIsGame;
        static long frontAt;
        public static int FrontKeepMs = 30000;   // how long an answer is kept for the same window; 0: not at all
        public static int FrontLookups;          // how often a process's name was looked up (for the checks)

        // Whether the window w of process pid, of window class cls, is the game's: by the process's name, which is
        // looked up when nothing is kept for exactly this window.
        public static bool FrontIsGame(IntPtr w, uint pid, string cls)
        {
            lock (frontLock)
            {
                if (frontKept && FrontKeepMs > 0 && w == frontWindow && pid == frontPid && cls == frontClass && (Stopwatch.GetTimestamp() - frontAt) * 1000 / Stopwatch.Frequency < FrontKeepMs)
                    return frontIsGame;
            }
            bool game;
            try
            {
                System.Threading.Interlocked.Increment(ref FrontLookups);
                using (Process p = Process.GetProcessById((int)pid)) game = p.ProcessName.StartsWith("Warframe", StringComparison.OrdinalIgnoreCase);
            }
            catch { return false; }
            lock (frontLock) { frontKept = true; frontWindow = w; frontPid = pid; frontClass = cls; frontIsGame = game; frontAt = Stopwatch.GetTimestamp(); }
            return game;
        }

        // (s59) The window's picture area on the screen (for the overlay's toasts); empty when it cannot be had.
        public static Rectangle ClientArea(IntPtr window)
        {
            RECT r;
            if (window == IntPtr.Zero || !GetClientRect(window, out r) || r.Right <= 0 || r.Bottom <= 0) return Rectangle.Empty;
            var p = new POINT { X = 0, Y = 0 };
            ClientToScreen(window, ref p);
            return new Rectangle(p.X, p.Y, r.Right, r.Bottom);
        }

        // (2026-12-23, the owner: "users tab out from warframe a lot and they want their companion app to keep
        // working") The game's own window is read, also when other windows are over it: found by its process and
        // window class, never by which window is in front, and pictured with PrintWindow (PW_CLIENTONLY |
        // PW_RENDERFULLCONTENT), which draws the game's window itself and nothing over it. The screen is never copied:
        // with another program over the game that would read that program. No window, a hidden or minimised one, a
        // hung one, a capture already running, or a black picture: no picture (null), counted in Skipped, and the look
        // is skipped, never taken for "nothing there".
        delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc f, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hWnd);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr hWnd);
        [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr hWnd, IntPtr dc, uint flags);
        [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        const uint PW_CLIENTONLY = 1, PW_RENDERFULLCONTENT = 2;
        static readonly IntPtr PerMonitorAwareV2 = new IntPtr(-4);
        public static string GameClassPrefix = "WarframePublicEvolutionGfx";
        // For the checks: a made-up window taken for the game's (it still goes through every check and PrintWindow).
        public static IntPtr TestWindow = IntPtr.Zero;
        static readonly object gameLock = new object();
        static IntPtr gameWindow = IntPtr.Zero;
        static long gameSearchedAt;
        public static int GameSearchMs = 2000;    // how often a missing game window is searched for
        public static int GameSearches;           // how often the windows were listed (for the checks)
        public static int BusyWaitMs = 100;       // how long a capture waits for another one to end before it skips
        static readonly object captureLock = new object();
        public static int Captured, Skipped, SkippedNoWindow, SkippedMinimised, SkippedHung, SkippedBusy, SkippedFailed, SkippedBlack;
        public static string LastSkip = "";

        static bool IsGameWindow(IntPtr w)
        {
            if (w == IntPtr.Zero || !IsWindow(w)) return false;
            if (TestWindow != IntPtr.Zero) return w == TestWindow;
            var name = new System.Text.StringBuilder(256);
            GetClassName(w, name, name.Capacity);
            if (!name.ToString().StartsWith(GameClassPrefix, StringComparison.Ordinal)) return false;
            uint pid; GetWindowThreadProcessId(w, out pid);
            return FrontIsGame(w, pid, name.ToString());   // the process's name, kept for this window as before
        }

        // The game's window when it exists, is visible and is not minimised, else IntPtr.Zero. The handle is kept and
        // checked again at each call (cheap: its class and process are asked, the name from the kept answer); when it is
        // gone the windows are listed again, at most every GameSearchMs.
        public static IntPtr WarframeWindow()
        {
            IntPtr w;
            lock (gameLock)
            {
                if (TestWindow != IntPtr.Zero) gameWindow = TestWindow;
                if (!IsGameWindow(gameWindow))
                {
                    gameWindow = IntPtr.Zero;
                    long now = Stopwatch.GetTimestamp();
                    if (gameSearchedAt != 0 && (now - gameSearchedAt) * 1000 / Stopwatch.Frequency < GameSearchMs) return IntPtr.Zero;
                    gameSearchedAt = now; GameSearches++;
                    IntPtr found = IntPtr.Zero;
                    EnumWindows((h, l) => { if (IsWindowVisible(h) && IsGameWindow(h)) { found = h; return false; } return true; }, IntPtr.Zero);
                    gameWindow = found;
                }
                w = gameWindow;
            }
            // No game window: the kept picture surface (CaptureWindow) is let go until the game is back.
            if (w == IntPtr.Zero && surfaceDc != IntPtr.Zero && System.Threading.Monitor.TryEnter(captureLock))
                try { FreeSurface(); } finally { System.Threading.Monitor.Exit(captureLock); }
            if (w == IntPtr.Zero || !IsWindowVisible(w) || IsIconic(w)) return IntPtr.Zero;
            return w;
        }

        // Whether the game's window is the one in front. Only for reading keys (GetAsyncKeyState sees every key the
        // player presses, in any program): keys count only while the game is in front. Frames do not need it.
        public static bool GameInFront()
        {
            IntPtr w = WarframeWindow();
            return w != IntPtr.Zero && GetForegroundWindow() == w;
        }

        [StructLayout(LayoutKind.Sequential)] struct BITMAPINFOHEADER { public int biSize, biWidth, biHeight; public short biPlanes, biBitCount; public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant; }
        [DllImport("gdi32.dll")] static extern IntPtr CreateCompatibleDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern bool DeleteDC(IntPtr dc);
        [DllImport("gdi32.dll")] static extern IntPtr CreateDIBSection(IntPtr dc, ref BITMAPINFOHEADER bi, uint usage, out IntPtr bits, IntPtr section, uint offset);
        [DllImport("gdi32.dll")] static extern IntPtr SelectObject(IntPtr dc, IntPtr obj);
        [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr obj);
        [DllImport("gdi32.dll")] static extern bool PatBlt(IntPtr dc, int x, int y, int w, int h, int rop);
        static IntPtr surfaceDc = IntPtr.Zero, surfaceBmp = IntPtr.Zero, surfaceOld = IntPtr.Zero, surfaceBits = IntPtr.Zero;
        static int surfaceW, surfaceH;
        static void MakeSurface(int w, int h)
        {
            var bi = new BITMAPINFOHEADER { biSize = Marshal.SizeOf(typeof(BITMAPINFOHEADER)), biWidth = w, biHeight = -h, biPlanes = 1, biBitCount = 32 };
            IntPtr dc = CreateCompatibleDC(IntPtr.Zero), bits;
            if (dc == IntPtr.Zero) return;
            IntPtr bmp = CreateDIBSection(dc, ref bi, 0, out bits, IntPtr.Zero, 0);
            if (bmp == IntPtr.Zero || bits == IntPtr.Zero) { DeleteDC(dc); return; }
            surfaceOld = SelectObject(dc, bmp); surfaceDc = dc; surfaceBmp = bmp; surfaceBits = bits; surfaceW = w; surfaceH = h;
        }
        static void FreeSurface()
        {
            if (surfaceDc != IntPtr.Zero) { SelectObject(surfaceDc, surfaceOld); DeleteDC(surfaceDc); }
            if (surfaceBmp != IntPtr.Zero) DeleteObject(surfaceBmp);
            surfaceDc = surfaceBmp = surfaceOld = surfaceBits = IntPtr.Zero; surfaceW = surfaceH = 0; surfaceOf = IntPtr.Zero;
        }
        // Lets the kept surface go (the game closed, or the helper stops).
        public static void ReleaseSurface() { lock (captureLock) FreeSurface(); }

        static Bitmap Skip(string why, ref int count) { System.Threading.Interlocked.Increment(ref count); System.Threading.Interlocked.Increment(ref Skipped); LastSkip = why; return null; }

        // A picture of the game window's inside (no title bar), drawn by the window itself (PrintWindow), or null.
        // part: the part wanted, in the window's own pixels. (2026-12-23, Forseti's review 16, the owner's rule "no full
        // pictures") An empty part is no part: nothing is copied or signed for it, anywhere. Only CaptureWindow(window),
        // asked for on purpose, takes the whole inside (WholeWindow).
        public static readonly Rectangle WholeWindow = new Rectangle(0, 0, int.MaxValue, int.MaxValue);
        public static Bitmap CaptureWindow(IntPtr window) { return CaptureWindow(window, WholeWindow); }
        public static Bitmap CaptureWindow(IntPtr window, Rectangle part)
        {
            var got = CaptureParts(window, new[] { part });
            return got == null ? null : got[0];
        }

        // (2026-12-23) Several parts of one picture of the game window (one PrintWindow for all: the vendor reader looks
        // at the left panel and the middle column at once). WholeWindow: the whole inside; an empty part gives null. null when there is no
        // picture (counted as for CaptureWindow); an entry is null when its part lies outside the window.
        public static Bitmap[] CaptureParts(IntPtr window, Rectangle[] parts)
        {
            if (parts == null || parts.Length == 0) return null;
            if (!EnterCapture(window)) return null;
            IntPtr was = IntPtr.Zero;
            var outs = new Bitmap[parts.Length];
            try
            {
                try { was = SetThreadDpiAwarenessContext(PerMonitorAwareV2); } catch (EntryPointNotFoundException) { }
                if (!Render(window)) return null;
                for (int k = 0; k < parts.Length; k++) outs[k] = CopyOut(parts[k]);
                System.Threading.Interlocked.Increment(ref Captured);
                return outs;
            }
            catch { foreach (var o in outs) if (o != null) o.Dispose(); Skip("failed", ref SkippedFailed); return null; }
            finally
            {
                if (was != IntPtr.Zero) try { SetThreadDpiAwarenessContext(was); } catch (EntryPointNotFoundException) { }
                System.Threading.Monitor.Exit(captureLock);
            }
        }

        // (2026-12-23, the vendor reader's cost at an ultrawide size) A look without copying: the window is pictured
        // once, and each part's signature (n x n cells of mean brightness, every second pixel of every second row, as
        // PantheonVendor.cs Signature) is taken straight from the kept surface; nothing is copied out. CopyFromLook
        // then copies a part of that same picture, only when it is to be read. null: no picture (counted as above).
        public static byte[][] LookParts(IntPtr window, Rectangle[] parts, int n)
        {
            if (parts == null || parts.Length == 0 || n < 2) return null;
            if (!EnterCapture(window)) return null;
            IntPtr was = IntPtr.Zero;
            try
            {
                try { was = SetThreadDpiAwarenessContext(PerMonitorAwareV2); } catch (EntryPointNotFoundException) { }
                if (!Render(window)) return null;
                var sigs = new byte[parts.Length][];
                for (int k = 0; k < parts.Length; k++) sigs[k] = SurfaceSignature(parts[k], n);
                System.Threading.Interlocked.Increment(ref Captured);
                return sigs;
            }
            catch { Skip("failed", ref SkippedFailed); return null; }
            finally
            {
                if (was != IntPtr.Zero) try { SetThreadDpiAwarenessContext(was); } catch (EntryPointNotFoundException) { }
                System.Threading.Monitor.Exit(captureLock);
            }
        }

        // A part of the picture the last look of this window took (LookParts or CaptureParts), or null when the
        // surface holds another window's picture or none.
        public static Bitmap CopyFromLook(IntPtr window, Rectangle part)
        {
            if (!System.Threading.Monitor.TryEnter(captureLock, BusyWaitMs)) return null;
            try { return window != IntPtr.Zero && window == surfaceOf && surfaceDc != IntPtr.Zero ? CopyOut(part) : null; }
            catch { return null; }
            finally { System.Threading.Monitor.Exit(captureLock); }
        }

        static IntPtr surfaceOf = IntPtr.Zero;   // the window whose picture the surface holds (Zero: none)

        // The checks before a picture; on true the caller holds captureLock.
        static bool EnterCapture(IntPtr window)
        {
            if (window == IntPtr.Zero || !IsWindow(window)) { Skip("no window", ref SkippedNoWindow); return false; }
            if (!IsWindowVisible(window) || IsIconic(window)) { Skip("minimised", ref SkippedMinimised); return false; }
            // A hung or loading game must not hang the helper: asked before each call, and never two captures at once.
            if (IsHungAppWindow(window)) { Skip("hung", ref SkippedHung); return false; }
            if (!System.Threading.Monitor.TryEnter(captureLock, BusyWaitMs)) { Skip("busy", ref SkippedBusy); return false; }   // another reader's capture: waited for a little
            return true;
        }

        // (2026-12-23, the lead) How long the game window took to draw itself (Render: PrintWindow and its surface), the
        // longest for each caller with its time of day: "vendor" and "trail" (their own threads name themselves with
        // SetCaller), "main" for every other. A new longest over LongestNoteMs is also left as a note for the helper's log
        // (TakeLongestNotes). Times only, never a picture.
        [ThreadStatic] static string caller;
        public static void SetCaller(string name) { caller = name; }
        public static string Caller { get { return caller ?? "main"; } }
        public static int LongestNoteMs = 250;
        public class RenderTime { public string Caller; public int Ms; public string At; public int Count; }
        static readonly object longestLock = new object();
        static readonly Dictionary<string, RenderTime> longest = new Dictionary<string, RenderTime>();
        static readonly Queue<string> longestNotes = new Queue<string>();
        public static void NoteRender(string who, int ms)
        {
            lock (longestLock)
            {
                RenderTime t;
                if (!longest.TryGetValue(who, out t)) { t = new RenderTime { Caller = who, Ms = -1 }; longest[who] = t; }
                t.Count++;
                if (ms <= t.Ms) return;
                t.Ms = ms; t.At = DateTime.Now.ToString("HH:mm:ss");
                if (ms > LongestNoteMs && longestNotes.Count < 50) longestNotes.Enqueue(string.Format("Game window picture: a new longest for {0}, {1} ms at {2}", who, ms, t.At));
            }
        }
        public static RenderTime[] LongestRenders()
        {
            lock (longestLock) { return longest.Values.OrderBy(t => t.Caller).Select(t => new RenderTime { Caller = t.Caller, Ms = t.Ms, At = t.At, Count = t.Count }).ToArray(); }
        }
        public static string[] TakeLongestNotes()
        {
            lock (longestLock) { var a = longestNotes.ToArray(); longestNotes.Clear(); return a; }
        }

        // The window draws itself into the kept surface (under captureLock), timed. false: skipped and counted.
        static bool Render(IntPtr window)
        {
            long t0 = Stopwatch.GetTimestamp();
            try { return RenderOnce(window); }
            finally { NoteRender(Caller, (int)((Stopwatch.GetTimestamp() - t0) * 1000 / Stopwatch.Frequency)); }
        }

        static bool RenderOnce(IntPtr window)
        {
            surfaceOf = IntPtr.Zero;
            RECT r;
            if (!GetClientRect(window, out r) || r.Right <= 0 || r.Bottom <= 0) { Skip("no inside", ref SkippedNoWindow); return false; }
            int W = r.Right, H = r.Bottom;
            // One surface kept for its size (a new 4 MB picture at each look cost twice the time); only the parts asked
            // for are copied out.
            if (surfaceDc == IntPtr.Zero || surfaceW != W || surfaceH != H) { FreeSurface(); MakeSurface(W, H); }
            if (surfaceDc == IntPtr.Zero) { Skip("failed", ref SkippedFailed); return false; }
            // Cleared first: a window that draws nothing leaves the surface all zero (skipped as "black"), never the last
            // look's picture.
            PatBlt(surfaceDc, 0, 0, W, H, 0x00000042);
            if (!PrintWindow(window, surfaceDc, PW_CLIENTONLY | PW_RENDERFULLCONTENT)) { Skip("failed", ref SkippedFailed); return false; }
            if (SurfaceBlank(W, H)) { Skip("black", ref SkippedBlack); return false; }
            surfaceOf = window;
            return true;
        }

        static Rectangle Clip(Rectangle part) { return part.IsEmpty ? Rectangle.Empty : Rectangle.Intersect(part, new Rectangle(0, 0, surfaceW, surfaceH)); }

        static Bitmap CopyOut(Rectangle part)
        {
            Rectangle p = Clip(part);
            if (p.Width < 1 || p.Height < 1) return null;
            int W = surfaceW;
            var result = new Bitmap(p.Width, p.Height, PixelFormat.Format24bppRgb);
            var d = result.LockBits(new Rectangle(0, 0, p.Width, p.Height), ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
            try
            {
                var src = new byte[p.Width * 4]; var dst = new byte[d.Stride];
                for (int y = 0; y < p.Height; y++)
                {
                    Marshal.Copy(surfaceBits + ((p.Y + y) * W + p.X) * 4, src, 0, src.Length);
                    for (int x = 0, s = 0, o = 0; x < p.Width; x++, s += 4, o += 3) { dst[o] = src[s]; dst[o + 1] = src[s + 1]; dst[o + 2] = src[s + 2]; }
                    Marshal.Copy(dst, 0, d.Scan0 + y * d.Stride, d.Stride);
                }
            }
            finally { result.UnlockBits(d); }
            return result;
        }

        static byte[] SurfaceSignature(Rectangle part, int n)
        {
            Rectangle p = Clip(part);
            int w = p.Width, h = p.Height, W = surfaceW;
            if (w < n || h < n) return null;
            var sum = new long[n * n]; var cnt = new int[n * n]; var row = new byte[w * 4];
            for (int y = 0; y < h; y += 2)
            {
                Marshal.Copy(surfaceBits + ((p.Y + y) * W + p.X) * 4, row, 0, row.Length);
                int cy = y * n / h;
                for (int x = 0; x < w; x += 2)
                {
                    int i = x * 4, cell = cy * n + x * n / w;
                    sum[cell] += (row[i] * 29 + row[i + 1] * 150 + row[i + 2] * 77) >> 8; cnt[cell]++;
                }
            }
            var s = new byte[n * n];
            for (int i = 0; i < s.Length; i++) s[i] = cnt[i] > 0 ? (byte)(sum[i] / cnt[i]) : (byte)0;
            return s;
        }

        // (2026-12-23, the lead: a dark scene must not count as no picture) The surface is cleared to all zero before the
        // window draws; a window that drew nothing leaves every pixel exactly 0,0,0. Every pixel is looked at until one is
        // not (a picture with anything on it stops at once; only a blank one is scanned whole, a few ms), so a dark scene
        // (the Void, a dim cave, a fade) with anything on it, even one thin HUD line, is never taken for no picture.
        static bool SurfaceBlank(int W, int H)
        {
            var row = new int[W];
            for (int y = 0; y < H; y++)
            {
                Marshal.Copy(surfaceBits + y * W * 4, row, 0, W);
                for (int x = 0; x < W; x++) if ((row[x] & 0x00FFFFFF) != 0) return false;
            }
            return true;
        }
        // Saving a full-size PNG takes ~0.2 s, so the trainer window hands it to a background thread. The bitmap
        // belongs to the save from then on (it is disposed when written).
        static int pendingSaves;
        public static int PendingSaves { get { return System.Threading.Volatile.Read(ref pendingSaves); } }
        public static void SavePngInBackground(Bitmap bmp, string path)
        {
            System.Threading.Interlocked.Increment(ref pendingSaves);
            System.Threading.Tasks.Task.Run(() =>
            {
                try { bmp.Save(path, ImageFormat.Png); }
                catch { }
                finally { bmp.Dispose(); System.Threading.Interlocked.Decrement(ref pendingSaves); }
            });
        }
        public static bool WaitForSaves(int timeoutMs)
        {
            var sw = Stopwatch.StartNew();
            while (PendingSaves > 0 && sw.ElapsedMilliseconds < timeoutMs) System.Threading.Thread.Sleep(20);
            return PendingSaves == 0;
        }

        // The boss bar (plan 46, s59; calibrated on the owner's gauntlet, 2026-12-10): a boss (Acolyte, Hokra
        // Brother, Void Angel, Doppelganger) gets a fixed box across the top middle: centred, 608 px long on a 1080-high
        // frame, two bars: health or armour on rows 87-94, shields on rows 106-114 (sizes scale
        // with the height). The fill runs from the left end: red health, gold armour, cyan shield, purple overshield,
        // then green for the damage the statuses will still deal; neutral grey while the boss can't be hurt (the Void
        // Angel between phases). Bosses with phases have a gap in the middle (1272-1288), skipped. The empty part is a
        // translucent blue-grey that shows the scene through it, so only the coloured fill is read: the bar counts as
        // there when a fill colour starts at the left end, filling the bar's rows and not the rows just above and below
        // (a red wall or a red tint over the screen fills those too). Fill: health/armour left (without the green),
        // Damage: the green part, Shield: the second bar's fill (-1: none), all as shares of the bar's length.
        public static BarReading ReadBossBar(Bitmap bmp)
        {
            BarReading r = new BarReading { Fill = -1 };
            if (bmp == null) return r;
            int w = bmp.Width, h = bmp.Height;
            double s = h / 1080.0;
            int half = (int)Math.Round(304 * s), cx = w / 2, left = cx - half, right = cx + half - 1;
            if (left < 0 || right >= w || h < 300) return r;
            int top = (int)Math.Round(80 * s), bottom = (int)Math.Round(122 * s);
            Rectangle area = new Rectangle(0, top, w, bottom - top);
            BitmapData data = bmp.LockBits(area, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride, ih = area.Height;
                byte[] px = new byte[stride * ih];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                Func<int, int, string> at = (x, y) => { int yy = (int)Math.Round(y * s) - top; if (yy < 0 || yy >= ih || x < 0 || x >= w) return null; int i = yy * stride + x * 3; return BossColour(px[i + 2], px[i + 1], px[i]); };
                double len = right - left + 1;
                // One bar: its rows (1080-high coordinates), the rows just outside it. Returns the colour at its left end
                // (null: not there) and fills runs, the coloured end and the green end.
                Func<int, int, int, int, List<BarRun>, int[], string> read = (y0, y1, above, belowRow, runs, ends) =>
                {
                    int probe = left + (int)Math.Round(6 * s);
                    string c = at(probe, (y0 + y1) / 2);
                    if (c == null || (c == "grey" && y0 > 100)) return null;   // the shield bar is never grey: grey there is its empty part
                    int inside = 0, total = 0;
                    for (int y = y0 + 1; y <= y1 - 1; y++) { total++; if (at(probe, y) == c && at(probe + (int)Math.Round(10 * s), y) == c) inside++; }
                    if (inside < total - 1) return null;
                    if (at(probe, above) == c || at(probe, belowRow) == c || at(probe + (int)Math.Round(10 * s), above) == c) return null;
                    int mid = (y0 + y1) / 2, gapMax = (int)Math.Round(40 * s), x = left, colEnd = left, greenEnd = left;
                    while (x <= right)
                    {
                        string k = at(x, mid);
                        if (k == null)
                        {
                            int ahead = 1;
                            while (ahead <= gapMax && x + ahead <= right && at(x + ahead, mid) == null) ahead++;
                            if (ahead > gapMax || x + ahead > right) break;
                            x += ahead; continue;
                        }
                        // A grey bar is grey only (its markers are skipped as gaps); a coloured one stops at grey (the empty
                        // part over a neutral scene).
                        if ((k == "grey") != (c == "grey")) break;
                        if (runs.Count == 0 || runs[runs.Count - 1].Colour != k) runs.Add(new BarRun { Colour = k, X0 = x, X1 = x });
                        runs[runs.Count - 1].X1 = x;
                        if (k == "damage") greenEnd = x + 1; else if (greenEnd == left) colEnd = x + 1; else break;
                        x++;
                    }
                    ends[0] = colEnd; ends[1] = Math.Max(greenEnd, colEnd);
                    // Long enough to be the bar: a few pixels of colour (a boss nearly dead), a grey bar most of its length.
                    if (ends[1] - left < (c == "grey" ? len * 0.3 : 8 * s)) return null;
                    return c;
                };
                var runs1 = new List<BarRun>(); int[] e1 = new int[2];
                var runs2 = new List<BarRun>(); int[] e2 = new int[2];
                string c1 = read(87, 94, 83, 99, runs1, e1);
                string c2 = read(106, 114, 102, 119, runs2, e2);
                if (c1 == null && c2 == null) return r;
                r.Found = true; r.CapsSeen = true; r.Left = left; r.Right = right; r.Y = (int)Math.Round(90 * s);
                r.Runs = runs1;
                if (c1 != null)
                {
                    r.Fill = (e1[0] - left) / len; r.Damage = (e1[1] - e1[0]) / len; r.FillEnd = e1[0];
                    r.Colour = c1; r.Invulnerable = c1 == "grey";
                }
                else { r.Fill = 0; r.Colour = c2; }
                if (c2 != null) { r.Shield = (e2[1] - left) / len; foreach (var q in runs2) r.Runs.Add(q); }
            }
            finally { bmp.UnlockBits(data); }
            return r;
        }

        // (2026-12-14, the owner: "the segment health bar isn't counting right") A boss bar cut into plates (Kigah's Thumper:
        // 9), each intact one carrying a white diamond in its middle, a broken one only the thin empty line. The diamonds'
        // middles sit evenly across the bar (608 of 1080-high rows wide, centred, row 92): intact ones show 13-37 near-white
        // pixels in a 19x15 box, broken ones none (the owner's frames). Returns the intact plates, or -1 while the bar is
        // a coloured fill (gold or red: phase 1) or no diamond shows at all.
        public static int ReadBossPlates(Bitmap bmp, int count)
        {
            if (bmp == null || count < 1) return -1;
            int w = bmp.Width, h = bmp.Height; double s = h / 1080.0;
            int half = (int)Math.Round(304 * s), left = w / 2 - half, len = 2 * half, y0 = (int)Math.Round(92 * s);
            int rx = (int)Math.Round(9 * s), ry = (int)Math.Round(7 * s), need = Math.Max(4, (int)Math.Round(6 * s * s));
            if (left - rx < 0 || left + len + rx >= w || y0 + ry >= h || h < 300) return -1;
            int intact = 0, coloured = 0;
            for (int i = 0; i < count; i++)
            {
                int cx = (int)(left + (i + 0.5) * len / count), white = 0;
                for (int dx = -rx; dx <= rx; dx++) for (int dy = -ry; dy <= ry; dy++)
                {
                    Color p = bmp.GetPixel(cx + dx, y0 + dy);
                    int mn = Math.Min(p.R, Math.Min(p.G, p.B)), mx = Math.Max(p.R, Math.Max(p.G, p.B));
                    if (mn > 185 && mx - mn < 30) white++;
                    else if (BarColour(p.R, p.G, p.B) == "armour" || BarColour(p.R, p.G, p.B) == "health") coloured++;
                }
                if (white >= need) intact++;
            }
            if (coloured > count * 40 * s * s || intact == 0) return -1;
            return intact;
        }

        // The boss bar's colours (owner's gauntlet frames): red CE2828, gold D9A336, cyan 00D6FF, green (status
        // damage), purple overshield, and the neutral grey of a boss that can't be hurt (5A5C59; the empty part is
        // blue-grey, e.g. 4C6162, and shows the scene).
        static string BossColour(byte r, byte g, byte b)
        {
            string c = BarColour(r, g, b);
            if (c != null) return c;
            if (r > 150 && g < 80 && b < 80) return "health";
            if (r > 180 && g > 130 && g < 205 && b < 135 && r > g + 18 && r > b + 70) return "armour";   // gold over a light scene, e.g. D4B16D
            int mn = Math.Min(r, Math.Min(g, b)), mx = Math.Max(r, Math.Max(g, b));
            if (mx - mn <= 12 && mx >= 80 && mx <= 150) return "grey";
            return null;
        }
        static string BarColour(byte r, byte g, byte b)
        {
            if (r > 180 && g > 120 && g < 200 && b < 100 && r > g + 25) return "armour";     // gold, e.g. D9A336
            if (r > 160 && g < 90 && b < 90) return "health";                                 // red
            if (r < 40 && g > 170 && b > 200) return "shield";                                // cyan, e.g. 00FFFF / 00D6FF (scenery cyan carries red)
            if (r > 120 && b > 150 && g < 100) return "overshield";                           // purple: overshields / recharged shields (owner)
            if (g > 170 && r < 170 && g > r + 50 && g > b + 20) return "damage";              // green, e.g. 8AE9A5: damage the DoTs will still deal
            return null;
        }
        // The bar's ends as recorded on a 1080-high frame: often light grey round dots, sometimes a dimmer grey (e.g. 7B8081).
        static bool IsLooseCap(byte r, byte g, byte b)
        {
            int mn = Math.Min(r, Math.Min(g, b)), mx = Math.Max(r, Math.Max(g, b));
            return mn > 95 && mx - mn < 30;
        }
        // The mint of an Eximus plate's overguard stripes and of the emblem in the middle of its bar (e.g. A4E6D4, A9EEDC,
        // 9DDBCC; owner's second recording, 2026-11-21).
        static bool IsMint(byte r, byte g, byte b)
        {
            // Green clearly above blue: a pale cyan wall (e.g. ACE6E7, C6EEEE) has them equal.
            return r > 110 && r < 210 && g > 170 && b > 150 && g > r + 35 && g >= b + 8 && g - b < 40;
        }
        static bool IsCap(byte r, byte g, byte b)
        {
            // The light grey round ends of the bar (e.g. BDB8BA).
            return r > 150 && g > 150 && b > 150 && Math.Abs(r - g) < 20 && Math.Abs(g - b) < 20;
        }

        // Looks for the enemy health bar near the middle of the frame: a 3-8 px tall horizontal run of bar
        // colour with grey end caps. Learned limits (lengths, colours) get refined from the trainer's frames.
        // Developer trace: when set, ReadHealthBar notes why each long enough run was not taken as the bar.
        public static List<string> Trace;
        public static double TrackRoughMax = 9999, TrackApartMin = -1;  // measured only, for learning
        public static int LevelStripesMin = 10;
        static void Note(int y, int x0, int x1, string why) { if (Trace != null) Trace.Add(y + " " + x0 + "-" + x1 + " " + why); }

        public static BarReading ReadHealthBar(Bitmap bmp) { return ReadHealthBar(bmp, 0, false); }

        // frameHeight: the game frame's height when bmp is a crop of it (sizes scale with it); whole: search the
        // whole picture instead of the middle of the screen (for crops).
        public static BarReading ReadHealthBar(Bitmap bmp, int frameHeight, bool whole)
        {
            BarReading best = new BarReading();
            if (bmp == null) return best;
            int w = bmp.Width, h = frameHeight > 0 ? frameHeight : bmp.Height, ih = bmp.Height;
            Rectangle area = new Rectangle(0, 0, w, ih);
            BitmapData data = bmp.LockBits(area, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * ih];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                Func<int, int, string> colourAt = (x, y) => { int i = y * stride + x * 3; return BarColour(px[i + 2], px[i + 1], px[i]); };
                Func<int, int, bool> capAt = (x, y) => { if (x < 0 || x >= w || y < 0 || y >= ih) return false; int i = y * stride + x * 3; return IsLooseCap(px[i + 2], px[i + 1], px[i]); };
                // The bar's full length is fixed on screen: 129-131 px cap to cap on a 1080-high frame in the owner's first
                // recording (433 readings), so it scales with the frame's height. Knowing it, a nearly empty bar
                // (a few coloured pixels) is still read: both caps are looked for where they must be.
                int barLen = (int)Math.Round(h * 130.0 / 1080);
                Func<double, int> S0 = v => (int)Math.Round(v * h / 1080.0);
                int minRun = Math.Max(3, h / 360);
                int x0 = whole ? 0 : w / 4, x1 = whole ? w : w * 3 / 4, y0 = whole ? 0 : ih / 6, y1 = whole ? ih : ih * 3 / 4;
                int bestLen = 0;
                for (int y = y0; y < y1; y++)
                {
                    int x = x0;
                    while (x < x1)
                    {
                        string c = colourAt(x, y);
                        if (c == null) { x++; continue; }
                        int start = x; string colour = c;
                        var runs = new List<BarRun>();
                        // A bar may hold several colours side by side (shields, armour, health). Small marks drawn
                        // over it (a few pixels) do not end it.
                        int gap = Math.Max(4, w / 400);
                        while (x < x1)
                        {
                            string cc = colourAt(x, y);
                            if (cc == null)
                            {
                                int ahead = 1;
                                while (ahead <= gap && x + ahead < x1 && colourAt(x + ahead, y) == null) ahead++;
                                if (ahead > gap || x + ahead >= x1)
                                {
                                    // The emblem in the middle of an Eximus bar (mint, with blended edges) is wider than
                                    // a mark: a gap of up to ~18 px with mint in it does not end the bar.
                                    int far = Math.Min(x1 - 1, x + S0(18)), resume = -1; bool mint = false;
                                    for (int xx = x; xx <= far; xx++)
                                    {
                                        int im = y * stride + xx * 3;
                                        if (IsMint(px[im + 2], px[im + 1], px[im])) mint = true;
                                        else if (mint && colourAt(xx, y) != null) { resume = xx; break; }
                                    }
                                    if (resume < 0) break;
                                    x = resume; continue;
                                }
                                x += ahead; continue;
                            }
                            if (runs.Count == 0 || runs[runs.Count - 1].Colour != cc) runs.Add(new BarRun { Colour = cc, X0 = x, X1 = x });
                            runs[runs.Count - 1].X1 = x;
                            x++;
                        }
                        // The green part (damage the DoTs will still deal) sits after the fill; the fill ends at the last other colour.
                        int fillEnd = -1;
                        for (int k = runs.Count - 1; k >= 0 && fillEnd < 0; k--) if (runs[k].Colour != "damage") fillEnd = runs[k].X1 + 1;
                        if (fillEnd < 0) continue;
                        int runEnd = x; x = Math.Max(x, start + 1);
                        int len = fillEnd - start;
                        if (len < minRun || len <= bestLen) continue;
                        x = fillEnd;
                        // A bar is thin: bar colour 2 rows below and not 9 rows below. Checked at four points along it and
                        // decided by majority, since marks stand on the bar (the gold armour marker is taller than it).
                        int mid = (start + x) / 2;
                        var probes = new List<int>();
                        foreach (int q in new[] { 20, 40, 60, 80 }) { int px0 = start + (x - start) * q / 100; if (!probes.Contains(px0)) probes.Add(px0); }
                        int thinOk = 0, tallBad = 0;
                        var thicks = new List<int>();
                        foreach (int pxx in probes)
                        {
                            if (y + 2 < ih && colourAt(pxx, y + 2) != null) thinOk++;
                            if (y + 9 < ih && colourAt(pxx, y + 9) != null) tallBad++;
                            int tk = 0; for (int dy = -2; dy <= 9; dy++) if (y + dy >= 0 && y + dy < ih && colourAt(pxx, y + dy) != null) tk++;
                            thicks.Add(tk);
                        }
                        if (thinOk * 2 <= probes.Count) { Note(y, start, x, "thin"); continue; }
                        if (tallBad * 2 > probes.Count) { Note(y, start, x, "tall"); continue; }
                        thicks.Sort();
                        BarReading r = new BarReading { Found = true, Y = y + 2, Runs = runs };
                        // End caps: grey dots within a few pixels of the bar's ends, a few rows around it.
                        // A bar is one flat colour per segment (e.g. D9A336 all along); textured scenery is not.
                        {
                            // Each colour part is compared with its own average (health and shields side by side are
                            // both flat, but not one colour).
                            int row = (y + 2) * stride, n = 0, flat = 0;
                            foreach (var run in runs)
                            {
                                long sr = 0, sg = 0, sb = 0; int rn = 0;
                                int ra = Math.Max(start, run.X0), rb = Math.Min(x - 1, run.X1);
                                for (int xx = ra; xx <= rb; xx++) { int i = row + xx * 3; if (BarColour(px[i + 2], px[i + 1], px[i]) == null) continue; sr += px[i + 2]; sg += px[i + 1]; sb += px[i]; rn++; }
                                if (rn == 0) continue;
                                n += rn;
                                int mr = (int)(sr / rn), mg = (int)(sg / rn), mb = (int)(sb / rn);
                                for (int xx = ra; xx <= rb; xx++) { int i = row + xx * 3; if (Math.Abs(px[i + 2] - mr) < 22 && Math.Abs(px[i + 1] - mg) < 22 && Math.Abs(px[i] - mb) < 22) flat++; }
                            }
                            if (n == 0) { Note(y, start, x, "no colour"); continue; }
                            if (flat < (x - start) * 0.6) { Note(y, start, x, "not flat"); continue; }
                        }
                        // The bar is level: both ends of the run line up on the next rows (a diagonal line does not).
                        {
                            // Numbers drawn over the bar may hide one row; two of the three must line up.
                            int levelRows = 0;
                            for (int dy = 1; dy <= 3; dy++)
                                if (y + dy < ih && colourAt(Math.Min(w - 1, start + 2), y + dy) != null && colourAt(Math.Max(0, x - 3), y + dy) != null) levelRows++;
                            bool level = levelRows >= 2;
                            if (!level) { Note(y, start, x, "not level"); continue; }
                        }
                        // The bar is 3-7 px thick at its middle.
                        int thick = thicks[thicks.Count / 2];
                        if (thick < 3 || thick > 7) { Note(y, start, x, "thick " + thick); continue; }
                        int left = -1, right = -1, leftDy = 0, rightDy = 0;
                        for (int dx = 1; dx <= gap + 2 && left < 0; dx++) for (int dy = -3; dy <= 7 && left < 0; dy++) if (capAt(start - dx, y + dy)) { left = start - dx; leftDy = dy; }
                        // The right cap must be one bar length from the left cap, at the same height.
                        if (left >= 0)
                            for (int d = 0; d <= 5 && right < 0; d++)
                                foreach (int cx in new[] { left + barLen + d, left + barLen - d })
                                {
                                    if (right >= 0 || cx <= fillEnd || cx >= w) continue;
                                    for (int dy = leftDy - 3; dy <= leftDy + 3 && right < 0; dy++) if (capAt(cx, y + dy)) { right = cx; rightDy = dy; }
                                }
                        r.CapsSeen = left >= 0 && right > left;
                        // A full bar reaches the right cap itself.
                        if (!r.CapsSeen && left >= 0 && Math.Abs(fillEnd - left - barLen) <= 6) { right = fillEnd; r.CapsSeen = true; }
                        // Numbers drawn over the plate can hide a cap: the bar's known length places it. (The level number
                        // checked below is what tells a plate from scenery.)
                        bool leftSeen = left >= 0;
                        if (left < 0) left = start - 1;
                        if (right <= left) right = left + barLen;
                        // A partly empty bar must show both grey ends one bar length apart (numbers piled on the
                        // screen can fake a short coloured run and a level number, not both ends).
                        if (!r.CapsSeen && (double)(fillEnd - left) / barLen < 0.9) { Note(y, start, x, "no bar ends"); x = Math.Max(runEnd, start + 1); continue; }
                        if (fillEnd > right + 6) { Note(y, start, x, "longer than a bar"); x = Math.Max(runEnd, start + 1); continue; }
                        // The empty part of the bar (the track) runs on from the fill to the right cap: a smooth band of
                        // the bar's height that stands apart from what is above and below it. Scenery rarely has one.
                        int trackFrom = Math.Max(fillEnd, runEnd) + 3, trackTo = right - 3;
                        if (trackTo - trackFrom >= 6)
                        {
                            int tr = y + 1, above = y - 4, below = y + thick + 3;
                            if (above < 0 || below >= ih) { Note(y, start, x, "track off frame"); x = Math.Max(runEnd, start + 1); continue; }
                            long rough = 0, offAbove = 0, offBelow = 0; int n2 = 0;
                            for (int xx = trackFrom; xx < trackTo; xx++)
                            {
                                int i = tr * stride + xx * 3, j = i + 3, ia = above * stride + xx * 3, ib = below * stride + xx * 3;
                                rough += Math.Abs(px[i] - px[j]) + Math.Abs(px[i + 1] - px[j + 1]) + Math.Abs(px[i + 2] - px[j + 2]);
                                offAbove += Math.Abs(px[i] - px[ia]) + Math.Abs(px[i + 1] - px[ia + 1]) + Math.Abs(px[i + 2] - px[ia + 2]);
                                offBelow += Math.Abs(px[i] - px[ib]) + Math.Abs(px[i + 1] - px[ib + 1]) + Math.Abs(px[i + 2] - px[ib + 2]);
                                n2++;
                            }
                            double rg = (double)rough / n2, oa = (double)offAbove / n2, ob = (double)offBelow / n2;
                            long sat = 0; for (int xx = trackFrom; xx < trackTo; xx++) { int i = tr * stride + xx * 3; sat += Math.Max(px[i], Math.Max(px[i + 1], px[i + 2])) - Math.Min(px[i], Math.Min(px[i + 1], px[i + 2])); }
                            r.TrackSat = (double)sat / n2; r.TrackLen = trackTo - trackFrom;
                            r.TrackRough = rg; r.TrackApart = Math.Min(oa, ob);
                            // A nearly empty bar is mostly track, so the track must be clear: smooth and standing apart
                            // (in the first recording real ones measured 8-51 rough and 54-155 apart; three low fakes in piles of numbers or
                            // on a Warframe measured 60/91, 27/50 and 28/29).
                            bool lowFill = (double)(fillEnd - start) / barLen < 0.2;
                            if (rg > TrackRoughMax || Math.Min(oa, ob) < TrackApartMin || (lowFill && (rg > 55 || Math.Min(oa, ob) < 52))) { Note(y, start, x, string.Format("track rough {0:F0} apart {1:F0}/{2:F0}", rg, oa, ob)); x = Math.Max(runEnd, start + 1); continue; }
                        }
                        r.Left = left; r.Right = right; r.FillEnd = fillEnd;
                        // The level number is printed in white under the bar's middle (e.g. "100"): share of white pixels there.
                        {
                            int lx0 = left + (right - left) * 27 / 100, lx1 = left + (right - left) * 73 / 100, ly0 = y + 8, ly1 = Math.Min(ih - 1, y + 8 + (int)Math.Round(h * 18.0 / 1080));
                            int ink = 0, all = 0;
                            for (int yy = ly0; yy <= ly1; yy++) for (int xx = lx0; xx <= lx1; xx++) { int i = yy * stride + xx * 3; int mn = Math.Min(px[i], Math.Min(px[i + 1], px[i + 2])), mx = Math.Max(px[i], Math.Max(px[i + 1], px[i + 2])); all++; if (mn > 185 && mx - mn < 40) ink++; }
                            r.LevelInk = all > 0 ? (double)ink / all : 0;
                            // Printed digits cross each row several times (white, dark, white...); a bright patch does not.
                            int rows = 0, striped = 0;
                            for (int yy = ly0; yy <= ly1; yy++)
                            {
                                int flips = 0; bool prev = false; bool any = false;
                                for (int xx = lx0; xx <= lx1; xx++) { int i = yy * stride + xx * 3; int mn = Math.Min(px[i], Math.Min(px[i + 1], px[i + 2])), mx = Math.Max(px[i], Math.Max(px[i + 1], px[i + 2])); bool on = mn > 185 && mx - mn < 40; if (on) any = true; if (xx > lx0 && on != prev) flips++; prev = on; }
                                if (any) { rows++; if (flips >= 4) striped++; }
                            }
                            r.LevelStripes = striped;
                            // The level stands alone under the middle: little white beside it (damage numbers are wider).
                            // (Damage numbers often land on one side; the cleaner side counts.)
                            int bl = right - left; double sideMin = 1;
                            foreach (var span in new[] { new[] { left + bl * 5 / 100, left + bl * 22 / 100 }, new[] { left + bl * 78 / 100, left + bl * 95 / 100 } })
                            {
                                int side = 0, sideAll = 0;
                                for (int yy = ly0; yy <= ly1; yy++) for (int xx = span[0]; xx <= span[1]; xx++) { int i = yy * stride + xx * 3; int mn = Math.Min(px[i], Math.Min(px[i + 1], px[i + 2])), mx = Math.Max(px[i], Math.Max(px[i + 1], px[i + 2])); sideAll++; if (mn > 185 && mx - mn < 40) side++; }
                                sideMin = Math.Min(sideMin, sideAll > 0 ? (double)side / sideAll : 0);
                            }
                            r.SideInk = sideMin;
                        }
                        // A plate always prints the level under its bar; scenery has no such number. In the owner's first
                        // recording real plates showed 12-13 striped rows (10+ in 199 of 207), scenery 0-8.
                        if (r.LevelStripes < LevelStripesMin * h / 1080 || r.LevelInk > 0.35 || r.SideInk > 0.04) { Note(y, start, x, "no level number (" + r.LevelStripes + " rows, ink " + r.LevelInk.ToString("F2") + ")"); x = Math.Max(runEnd, start + 1); continue; }
                        // Fill: from the left cap to the end of the coloured part, over the cap-to-cap length.
                        r.Fill = Math.Max(0, Math.Min(1.0, (double)(fillEnd - left) / (right - left)));
                        int green = 0;
                        foreach (var run in runs) if (run.Colour == "damage") green += run.X1 - run.X0 + 1;
                        r.Damage = Math.Min(1.0, (double)green / (right - left));
                        // Overguard (Eximus): a mint stripe a few rows above the bar, bright from the left as far as the
                        // overguard still goes (grey after). Columns count when any of those rows is mint; the stripe is
                        // followed from the left cap with gaps of up to 3 px.
                        {
                            int lastMint = -1, mintCols = 0, gapM = 0;
                            for (int xx = left + 2; xx <= right - 2; xx++)
                            {
                                bool m = false;
                                for (int dy = S0(5) + 2; dy >= 2 && !m; dy--) { int yy = y - dy; if (yy < 0) continue; int i = yy * stride + xx * 3; if (IsMint(px[i + 2], px[i + 1], px[i])) m = true; }
                                if (m) { lastMint = xx; mintCols++; gapM = 0; } else if (lastMint >= 0 && ++gapM > 3) break; else if (lastMint < 0 && xx > left + S0(10)) break;
                            }
                            if (lastMint >= 0 && mintCols >= S0(8)) r.Overguard = Math.Max(0, Math.Min(1.0, (double)(lastMint - left) / (right - left)));
                        }
                        best = r; bestLen = len;
                        x = Math.Max(runEnd, start + 1);
                    }
                }
            }
            finally { bmp.UnlockBits(data); }
            return best;
        }

        static bool IsWhite(byte r, byte g, byte b)
        {
            int mn = Math.Min(r, Math.Min(g, b)), mx = Math.Max(r, Math.Max(g, b));
            return mn > 170 && mx - mn < 45;
        }

        // The plate's lines above and below a bar: rows with white text near the bar. Above it the line next to the
        // bar holds the status icons when there are two lines, else the name; the level sits under the bar's middle.
        public static PlateText ReadPlateText(Bitmap bmp, BarReading bar) { return ReadPlateText(bmp, bar, 0); }
        public static PlateText ReadPlateText(Bitmap bmp, BarReading bar, int frameHeight)
        {
            var pt = new PlateText();
            if (bmp == null || bar == null || !bar.Found) return pt;
            int w = bmp.Width, ih = bmp.Height, h = frameHeight > 0 ? frameHeight : ih, len = bar.Right - bar.Left;
            int x0 = Math.Max(0, bar.Left - len * 6 / 10), x1 = Math.Min(w - 1, bar.Right + len * 6 / 10);
            int top = Math.Max(0, bar.Y - (int)Math.Round(h * 52.0 / 1080)), bottom = Math.Max(0, bar.Y - 3);
            BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, ih), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * ih];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                Func<int, int, bool> white = (x, y) => { int i = y * stride + x * 3; return IsWhite(px[i + 2], px[i + 1], px[i]); };
                // Rows with white text, grouped into lines (a gap of 2+ empty rows ends a line).
                var lines = new List<int[]>();
                int lineTop = -1, empty = 0, last = -1;
                for (int y = bottom; y >= top; y--)
                {
                    int n = 0; for (int x = x0; x <= x1; x++) if (white(x, y)) n++;
                    if (n >= 2) { if (lineTop < 0) last = y; lineTop = y; empty = 0; }
                    else if (lineTop >= 0 && ++empty >= 2) { if (last - lineTop >= 4) lines.Add(new[] { lineTop, last }); lineTop = -1; }
                }
                if (lineTop >= 0 && last - lineTop >= 4) lines.Add(new[] { lineTop, last });
                // The name and icon lines can touch: a block taller than one line is split at its emptiest row.
                int oneLine = (int)Math.Round(h * 18.0 / 1080);
                for (int k = 0; k < lines.Count; k++)
                {
                    int t0 = lines[k][0], t1 = lines[k][1];
                    if (t1 - t0 + 1 <= oneLine) continue;
                    int cut = -1, cutN = int.MaxValue;
                    for (int y = t0 + 5; y <= t1 - 5; y++) { int n = 0; for (int x = x0; x <= x1; x++) if (white(x, y)) n++; if (n < cutN) { cutN = n; cut = y; } }
                    if (cut < 0) continue;
                    lines[k] = new[] { cut + 1, t1 };
                    lines.Insert(k + 1, new[] { t0, cut });
                    k++;
                }
                // lines[0] is nearest the bar.
                Func<int[], Rectangle> span = ln =>
                {
                    int a0 = x1, a1 = x0;
                    for (int y = ln[0]; y <= ln[1]; y++) for (int x = x0; x <= x1; x++) if (white(x, y)) { if (x < a0) a0 = x; if (x > a1) a1 = x; }
                    return a1 >= a0 ? new Rectangle(a0, ln[0], a1 - a0 + 1, ln[1] - ln[0] + 1) : Rectangle.Empty;
                };
                if (lines.Count >= 2) { pt.Icons = span(lines[0]); pt.Name = span(lines[1]); }
                else if (lines.Count == 1) pt.Name = span(lines[0]);
                int ly0 = bar.Y + 6, ly1 = Math.Min(ih - 1, bar.Y + 6 + (int)Math.Round(h * 20.0 / 1080));
                pt.Level = new Rectangle(bar.Left + len * 25 / 100, ly0, len / 2, ly1 - ly0 + 1);
                if (!pt.Icons.IsEmpty) pt.IconGlyphs = GlyphsIn(px, stride, w, ih, pt.Icons);
            }
            finally { bmp.UnlockBits(data); }
            return pt;
        }

        // Full icon: the gold's height over the outline's height, measured on unhurt enemies (see ReadArmourIcon).
        public static double ArmourGoldFull = 0.61;   // 0.59-0.65 on unhurt Heavy Gunners, first recording

        public static ArmourIcon ReadArmourIcon(Bitmap bmp, BarReading bar) { return ReadArmourIcon(bmp, bar, 0); }
        public static ArmourIcon ReadArmourIcon(Bitmap bmp, BarReading bar, int frameHeight)
        {
            var ai = new ArmourIcon();
            if (bmp == null || bar == null || !bar.Found) return ai;
            int w = bmp.Width, ih = bmp.Height, h = frameHeight > 0 ? frameHeight : ih;
            double sc = h / 1080.0;
            int x0 = bar.Right + (int)Math.Round(4 * sc), x1 = Math.Min(w - 1, bar.Right + (int)Math.Round(30 * sc));
            int y0 = Math.Max(0, bar.Y - (int)Math.Round(20 * sc)), y1 = Math.Min(ih - 1, bar.Y + (int)Math.Round(8 * sc));
            if (x0 >= x1 || y0 >= y1) return ai;
            BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, ih), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * ih];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                int top = -1, bottom = -1, goldTop = -1, goldRows = 0, left = x1, right = x0; bool red = false;
                for (int y = y0; y <= y1; y++)
                {
                    int outline = 0, gold = 0, redN = 0;
                    for (int x = x0; x <= x1; x++)
                    {
                        int i = y * stride + x * 3; byte r = px[i + 2], g = px[i + 1], b = px[i];
                        int mn = Math.Min(r, Math.Min(g, b)), mx = Math.Max(r, Math.Max(g, b));
                        if (mn > 150 && mx - mn < 40) { outline++; if (x < left) left = x; if (x > right) right = x; }
                        string c = BarColour(r, g, b);
                        if (c == "armour") gold++;
                        else if (c == "health") redN++;
                    }
                    if (outline >= 1) { if (top < 0) top = y; bottom = y; }
                    if (gold >= Math.Max(2, (int)(3 * sc))) { if (goldTop < 0) goldTop = y; goldRows++; }
                    if (redN >= Math.Max(3, (int)(4 * sc)) && goldTop < 0) red = true;
                }
                // A whole icon is ~20-25 px tall at 1080p; less means something covers it.
                if (top < 0 || bottom - top < (int)(18 * sc)) return ai;
                ai.Found = true; ai.Top = top; ai.Bottom = bottom; ai.GoldTop = goldTop; ai.GoldRows = goldRows; ai.Left = left; ai.Right = right; ai.RedLine = red;
                double share = goldTop < 0 ? 0 : (double)(bottom - goldTop + 1) / (bottom - top + 1);
                ai.Integrity = Math.Max(0, Math.Min(1, share / ArmourGoldFull));
            }
            finally { bmp.UnlockBits(data); }
            return ai;
        }

        // Two whole-frame signals (owner's first recording, 1080 high):
        //  [0] the combat HUD: the player's slanted shield/health bar at the top right (cyan 00FFFF, red BE2C2C):
        //      ~1,300 pixels in gameplay, 0 in menus, the Simulacrum spawner and the Arsenal;
        //  [1] enemies outlined in red (r>190, g<60, b<60) around the middle, counted every 2nd pixel: 136-185 on
        //      frames with outlined enemies, 0 without (only meaningful in gameplay, menus use red too);
        //  [2] yellow damage numbers (r>200, g>180, b<110, r~g) around the middle, every 2nd pixel: 563-1,486 with
        //      numbers on screen, 0 on frames of walking around, 36 on a plate frame with a few small numbers.
        public static int[] ScreenSignals(Bitmap bmp)
        {
            int w = bmp.Width, h = bmp.Height; double sc = h / 1080.0;
            BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * h];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                int hud = 0, red = 0, yellow = 0;
                int hx0 = Math.Max(0, w - (int)Math.Round(260 * sc)), hx1 = Math.Max(0, w - (int)Math.Round(15 * sc));
                int hy0 = (int)Math.Round(60 * sc), hy1 = Math.Min(h, (int)Math.Round(96 * sc));
                for (int y = hy0; y < hy1; y++) for (int x = hx0; x < hx1; x++)
                {
                    int i = y * stride + x * 3; byte r = px[i + 2], g = px[i + 1], b = px[i];
                    if ((r < 40 && g > 150 && b > 200) || (r > 160 && g < 70 && b < 70)) hud++;
                }
                for (int y = (int)(200 * sc); y < (int)(900 * sc) && y < h; y += 2) for (int x = w * 5 / 32; x < w * 27 / 32; x += 2)
                {
                    int i = y * stride + x * 3; byte r = px[i + 2], g = px[i + 1], b = px[i];
                    if (r > 190 && g < 60 && b < 60) red++;
                    if (r > 200 && g > 180 && b < 110 && Math.Abs(r - g) < 50) yellow++;
                }
                return new[] { (int)(hud / (sc * sc)), (int)(red / (sc * sc)), (int)(yellow / (sc * sc)) };
            }
            finally { bmp.UnlockBits(data); }
        }

        // The top-right HUD's left edge: the player's health/shields sit at the right, and active effects (buff icons with
        // stacks and timers) are added to their left, so the area grows with the number of effects. Columns with bright
        // HUD pixels (white text, cyan icons) are followed leftwards from the right edge until a wide empty gap.
        public static int TopRightLeft(Bitmap bmp)
        {
            int w = bmp.Width, h = bmp.Height; double sc = h / 1080.0;
            int y0 = (int)Math.Round(8 * sc), y1 = Math.Min(h, (int)Math.Round(150 * sc)), gapMax = (int)Math.Round(90 * sc);
            BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * h];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                int left = w - 1, gap = 0;
                for (int x = w - 1; x >= w / 3; x--)
                {
                    int n = 0;
                    for (int y = y0; y < y1; y++)
                    {
                        int i = y * stride + x * 3; byte r = px[i + 2], g = px[i + 1], b = px[i];
                        int mn = Math.Min(r, Math.Min(g, b)), mx = Math.Max(r, Math.Max(g, b));
                        if ((mn > 200 && mx - mn < 40) || (r < 60 && g > 170 && b > 200)) n++;
                    }
                    if (n >= 2) { left = x; gap = 0; } else if (++gap > gapMax) break;
                }
                return left;
            }
            finally { bmp.UnlockBits(data); }
        }

        // The areas of interest of a gameplay frame (owner, 2026-11-21), in frame pixels:
        //  top right (player health/shields, companion, active effects - its left edge follows the effects),
        //  bottom right (weapon, ammo, abilities), the aim reticle in the middle, the minimap (top left, from the owner's
        //  screenshots: about x 25-340, y 50-220 on a 1080-high frame, markers can show below it), the enemy plate when one is
        //  found, and the large map when it is open.
        public static Rectangle[] InterestAreas(Bitmap bmp, BarReading bar) { return InterestAreas(bmp, bar, null); }
        public static Rectangle[] InterestAreas(Bitmap bmp, BarReading bar, MapReading map)
        {
            int w = bmp.Width, h = bmp.Height; double sc = h / 1080.0;
            Func<double, int> S = v => (int)Math.Round(v * sc);
            var list = new List<Rectangle>();
            int trLeft = Math.Max(0, Math.Min(TopRightLeft(bmp), w - S(420)) - S(40));
            list.Add(new Rectangle(trLeft, 0, w - trLeft, S(210)));
            list.Add(new Rectangle(w - S(620), h - S(270), S(620), S(270)));
            list.Add(new Rectangle(w / 2 - S(140), h / 2 - S(140), S(280), S(280)));
            list.Add(new Rectangle(0, 0, S(400), S(300)));
            if (bar != null && bar.Found)
                list.Add(new Rectangle(bar.Left - S(170), bar.Y - S(75), (bar.Right - bar.Left) + S(240), S(125)));
            if (map != null && map.Found) list.Add(map.Area);
            var full = new Rectangle(0, 0, w, h);
            for (int i = 0; i < list.Count; i++) { var r = list[i]; r.Intersect(full); list[i] = r; }
            return list.ToArray();
        }

        // Blacks out everything outside the given areas (in place). A frame keeps its size and coordinates, so the readers
        // work on it as before, and the black compresses to almost nothing in PNG.
        public static void MaskOutside(Bitmap bmp, Rectangle[] keep)
        {
            int w = bmp.Width, h = bmp.Height;
            var inside = new bool[w * h];
            foreach (var r0 in keep)
            {
                var r = r0; r.Intersect(new Rectangle(0, 0, w, h));
                for (int y = r.Top; y < r.Bottom; y++) for (int x = r.Left; x < r.Right; x++) inside[y * w + x] = true;
            }
            BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * h];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) if (!inside[y * w + x]) { int i = y * stride + x * 3; px[i] = 0; px[i + 1] = 0; px[i + 2] = 0; }
                Marshal.Copy(px, 0, data.Scan0, px.Length);
            }
            finally { bmp.UnlockBits(data); }
        }

        // The player's arrow pointing up, as a 24x24 shape (its white pixels around their centre, scaled by their
        // spread): learned from the owner's screenshot with the character facing away from the camera. Set by
        // ArrowReference or learned with ArrowShape.
        public static string ArrowReference = "";

        // A white shape as a 24x24 picture around its centre, scaled by how far its pixels spread (so size does not matter).
        public static bool[] ArrowShape(List<double[]> pts)
        {
            var m = new bool[24 * 24];
            if (pts.Count == 0) return m;
            double cx = pts.Average(p => p[0]), cy = pts.Average(p => p[1]);
            double r = Math.Sqrt(pts.Average(p => (p[0] - cx) * (p[0] - cx) + (p[1] - cy) * (p[1] - cy)));
            if (r <= 0) return m;
            foreach (var p in pts)
            {
                int gx = (int)Math.Floor(((p[0] - cx) / r + 2.2) / 4.4 * 24), gy = (int)Math.Floor(((p[1] - cy) / r + 2.2) / 4.4 * 24);
                // Each pixel marks its cell and the cells around it (an arrow is ~50 pixels, the grid 576 cells).
                for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                {
                    int ax = gx + dx, ay = gy + dy;
                    if (ax >= 0 && ay >= 0 && ax < 24 && ay < 24) m[ay * 24 + ax] = true;
                }
            }
            return m;
        }

        // Turns the reference arrow by each angle (5 degree steps, clockwise from up) and returns the angle whose shape
        // overlaps the given one best (intersection over union), and that overlap.
        public static double ArrowAngleOf(bool[] shape, out double overlap)
        {
            overlap = 0; double best = 0;
            if (ArrowReference.Length != 576) return 0;
            for (int deg = 0; deg < 360; deg += 5)
            {
                double a = deg * Math.PI / 180, ca = Math.Cos(a), sa = Math.Sin(a);
                int inter = 0, uni = 0;
                for (int gy = 0; gy < 24; gy++) for (int gx = 0; gx < 24; gx++)
                {
                    // Which reference cell lands here when the reference is turned by deg (clockwise on screen).
                    double x = gx + 0.5 - 12, y = gy + 0.5 - 12;
                    double rx = x * ca + y * sa, ry = -x * sa + y * ca;
                    int sx = (int)Math.Floor(rx + 12), sy = (int)Math.Floor(ry + 12);
                    bool refOn = sx >= 0 && sy >= 0 && sx < 24 && sy < 24 && ArrowReference[sy * 24 + sx] == '1';
                    bool on = shape[gy * 24 + gx];
                    if (refOn && on) inter++;
                    if (refOn || on) uni++;
                }
                double iou = uni > 0 ? (double)inter / uni : 0;
                if (iou > overlap) { overlap = iou; best = deg; }
            }
            return best;
        }

        // Finds the large map: a dense cluster of its cyan icons (away from the combat HUD's corners), then the player's
        // arrow among the white shapes inside it: a white triangle (~18 px at 1080p, about as wide as tall) with a dark
        // chevron inside, pointing where the character faces. Its direction: the turn of the reference arrow that fits
        // its shape best (the arrow is close to equilateral, so its corners alone do not tell the tip).
        public static MapReading ReadLargeMap(Bitmap bmp) { return ReadLargeMap(bmp, 0, false); }
        // frameHeight: the game frame's height when bmp is a crop of it; whole: look everywhere (no HUD corners skipped).
        public static MapReading ReadLargeMap(Bitmap bmp, int frameHeight, bool whole)
        {
            var mr = new MapReading();
            int w = bmp.Width, h = bmp.Height; double sc = (frameHeight > 0 ? frameHeight : h) / 1080.0;
            Func<double, int> S = v => (int)Math.Round(v * sc);
            BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * h];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                var xs = new List<int>(); var ys = new List<int>();
                int ytop = whole ? 0 : (int)(h * 0.08), ybot = whole ? h : (int)(h * 0.95), xl = whole ? 0 : (int)(w * 0.1), xr = whole ? w : (int)(w * 0.9);
                for (int y = ytop; y < ybot; y += 2) for (int x = xl; x < xr; x += 2)
                {
                    if (!whole && y < S(230) && x > w - S(700)) continue;            // top-right HUD
                    if (!whole && y > h - S(290) && x > w - S(640)) continue;        // bottom-right HUD
                    if (!whole && y < S(300) && x < S(400)) continue;                // the minimap (top left)
                    int i = y * stride + x * 3; byte r = px[i + 2], g = px[i + 1], b = px[i];
                    if (b > 180 && r < 90 && g > 110 && b > g + 20) { xs.Add(x); ys.Add(y); }
                }
                mr.IconPixels = xs.Count;
                bool cluster = xs.Count >= 30;
                int x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0;
                if (cluster)
                {
                var sx = xs.OrderBy(v => v).ToList(); var sy = ys.OrderBy(v => v).ToList();
                int mx = sx[sx.Count / 2], my = sy[sy.Count / 2], reach = S(330);
                for (int k = 0; k < xs.Count; k++)
                    if (Math.Abs(xs[k] - mx) <= reach && Math.Abs(ys[k] - my) <= reach)
                    { n++; if (xs[k] < x0) x0 = xs[k]; if (xs[k] > x1) x1 = xs[k]; if (ys[k] < y0) y0 = ys[k]; if (ys[k] > y1) y1 = ys[k]; }
                mr.IconPixels = n;
                // Map icons are small and spread out; a cyan glow or ability effect is one big patch.
                cluster = !(n < 30 || n > 450 * sc * sc || x1 - x0 < S(120) || y1 - y0 < S(120));
                }
                // A crop (whole) has no fixed arrow spot: it needs the icons to know where to look.
                if (whole && !cluster) return mr;
                // The arrow sits at a fixed spot on screen (owner: the map is drawn around the player), give or take a
                // little screen shake; a crop of a frame (whole) is searched across the icon cluster instead.
                Rectangle box;
                if (whole) box = new Rectangle(x0 - S(20), y0 - S(20), (x1 - x0) + S(40), (y1 - y0) + S(40));
                else box = new Rectangle((int)(w * LargeArrowAt[0]) - S(ArrowShake), (int)(h * LargeArrowAt[1]) - S(ArrowShake), S(2 * ArrowShake), S(2 * ArrowShake));
                FindArrow(px, stride, w, h, box, sc, 11, 32, mr);
                // The map's area: around the arrow (the map is drawn around the player; in the owner's Simulacrum
                // recording it is a room outline with no icons), widened to the icons when there are some.
                if (mr.ArrowFound)
                {
                    var area = new Rectangle(mr.ArrowX - S(520), mr.ArrowY - S(420), S(1040), S(940));
                    if (cluster) area = Rectangle.Union(area, new Rectangle(x0 - S(90), y0 - S(50), (x1 - x0) + S(180), (y1 - y0) + S(50) + S(330)));
                    area.Intersect(new Rectangle(0, 0, w, h));
                    mr.Area = area;
                    // Enemies on the map: deep red markers (e.g. B60709: r>150, g<40, b<40) in the area, counted as small separate
                    // shapes (to confirm: red-outlined enemies seen through a see-through map may count too).
                    var red = new bool[area.Width * area.Height];
                    for (int y = area.Top; y < area.Bottom; y++) for (int x = area.Left; x < area.Right; x++)
                    { int i = y * stride + x * 3; red[(y - area.Top) * area.Width + (x - area.Left)] = px[i + 2] > 150 && px[i + 1] < 40 && px[i] < 40; }
                    var seenR = new bool[red.Length]; var qr = new Queue<int>();
                    for (int st = 0; st < red.Length; st++)
                    {
                        if (!red[st] || seenR[st]) continue;
                        int cnt = 0; qr.Enqueue(st); seenR[st] = true;
                        while (qr.Count > 0)
                        {
                            int c = qr.Dequeue(); cnt++; int cx = c % area.Width, cy = c / area.Width;
                            for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                            {
                                int nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= area.Width || ny >= area.Height) continue;
                                int ni = ny * area.Width + nx; if (red[ni] && !seenR[ni]) { seenR[ni] = true; qr.Enqueue(ni); }
                            }
                        }
                        if (cnt >= S(12) && cnt <= S(400)) mr.EnemyMarks++;
                    }
                }
            }
            finally { bmp.UnlockBits(data); }
            // The map is open when the player's arrow is at its spot (or, in a crop, among the icons) and fits well.
            mr.Found = mr.ArrowFound && mr.ArrowFit >= ArrowFitMin;
            if (!mr.Found) mr.Area = Rectangle.Empty;
            return mr;
        }
        public static double ArrowFitMin = 0.76;
        // Where the players' arrows sit, as a share of the frame's width and height. Large map: from the owner's relay
        // screenshots (1300,421 of 2000x844). Minimap: estimated from his minimap screenshots as shown in chat (about
        // 145,90 of 2000x844), to confirm with a recording. ArrowShake: the search reaches this far (at 1080p) around it.
        public static double[] LargeArrowAt = { 0.650, 0.499 };
        public static double[] MiniArrowAt = { 0.0725, 0.107 };
        public static int ArrowShake = 35;

        // The best arrow-like white shape in a box: about as wide as tall, minSize-maxSize px at 1080p, partly hollow
        // (the dark chevron inside); its direction is the turn of the reference arrow that fits it best.
        static void FindArrow(byte[] px, int stride, int w, int h, Rectangle box, double sc, int minSize, int maxSize, MapReading mr)
        {
            Func<double, int> S = v => (int)Math.Round(v * sc);
            box.Intersect(new Rectangle(0, 0, w, h));
            if (box.Width <= 0 || box.Height <= 0) return;
            int bx0 = box.Left, by0 = box.Top, bw = box.Width, bh = box.Height;
            var white = new bool[bw * bh]; var seen = new bool[bw * bh];
            for (int y = by0; y < box.Bottom; y++) for (int x = bx0; x < box.Right; x++)
            {
                int i = y * stride + x * 3; byte r = px[i + 2], g = px[i + 1], b = px[i];
                int mn = Math.Min(r, Math.Min(g, b)), mxv = Math.Max(r, Math.Max(g, b));
                white[(y - by0) * bw + (x - bx0)] = mn > 190 && mxv - mn < 35;
            }
            double bestScore = 0;
            var q = new Queue<int>();
            for (int start = 0; start < white.Length; start++)
            {
                if (!white[start] || seen[start]) continue;
                var pts = new List<int>(); q.Enqueue(start); seen[start] = true;
                while (q.Count > 0)
                {
                    int c = q.Dequeue(); pts.Add(c); int cx = c % bw, cy = c / bw;
                    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
                        int ni = ny * bw + nx; if (white[ni] && !seen[ni]) { seen[ni] = true; q.Enqueue(ni); }
                    }
                }
                if (pts.Count < 6) continue;
                int px0 = bw, px1 = 0, py0 = bh, py1 = 0; double cxs = 0, cys = 0;
                foreach (int c in pts) { int cx = c % bw, cy = c / bw; cxs += cx; cys += cy; if (cx < px0) px0 = cx; if (cx > px1) px1 = cx; if (cy < py0) py0 = cy; if (cy > py1) py1 = cy; }
                int ww = px1 - px0 + 1, hh = py1 - py0 + 1;
                double aspect = (double)ww / hh;
                double ccx = cxs / pts.Count, ccy = cys / pts.Count;
                double fill = (double)pts.Count / (ww * hh);
                if (ww < S(minSize) || hh < S(minSize) || ww > S(maxSize) || hh > S(maxSize) || aspect < 0.65 || aspect > 1.55 || fill > 0.75)
                { mr.Blobs.Add(string.Format("{0},{1} {2}x{3} px {4} fill {5:F2} (not arrow-like)", bx0 + (int)ccx, by0 + (int)ccy, ww, hh, pts.Count, fill)); continue; }
                var shapePts = new List<double[]>();
                foreach (int c in pts) shapePts.Add(new double[] { c % bw, c / bw });
                var shape = ArrowShape(shapePts);
                double fit;
                double ang = ArrowAngleOf(shape, out fit);
                mr.Blobs.Add(string.Format("{0},{1} {2}x{3} px {4} fill {5:F2} angle {6:F0} fit {7:F2} shape {8}", bx0 + (int)ccx, by0 + (int)ccy, ww, hh, pts.Count, fill, ang, fit, new string(shape.Select(v => v ? '1' : '0').ToArray())));
                double score = fit * pts.Count;
                if (score > bestScore) { bestScore = score; mr.ArrowFound = true; mr.ArrowX = bx0 + (int)ccx; mr.ArrowY = by0 + (int)ccy; mr.ArrowAngle = ang; mr.ArrowFit = fit; }
            }
        }

        // The minimap's player arrow (top left), read the same way: which way the character faces in every gameplay
        // frame. Area: the minimap corner. The spot is estimated until a recording confirms it (MiniArrowAt).
        public static MapReading ReadMinimapArrow(Bitmap bmp)
        {
            var mr = new MapReading();
            int w = bmp.Width, h = bmp.Height; double sc = h / 1080.0;
            Func<double, int> S = v => (int)Math.Round(v * sc);
            BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * h];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                int shake = ArrowShake + 15;
                var box = new Rectangle((int)(w * MiniArrowAt[0]) - S(shake), (int)(h * MiniArrowAt[1]) - S(shake), S(2 * shake), S(2 * shake));
                FindArrow(px, stride, w, h, box, sc, 6, 26, mr);
            }
            finally { bmp.UnlockBits(data); }
            mr.Found = mr.ArrowFound && mr.ArrowFit >= ArrowFitMin;
            mr.Area = new Rectangle(0, 0, (int)Math.Round(400 * sc), (int)Math.Round(300 * sc));
            return mr;
        }
   // the owner's 4 map screenshots fit 0.80-1.00; Simulacrum glows up to 0.72

        static string NumberColour(byte r, byte g, byte b)
        {
            int mn = Math.Min(r, Math.Min(g, b)), mx = Math.Max(r, Math.Max(g, b));
            if (mn > 140 && mx - mn < 30) return "white";        // white numbers fade to grey from the left (e.g. the "1." of "1.3K")
            if (r > 200 && g > 175 && b < 120 && Math.Abs(r - g) < 55) return "yellow";
            if (r > 215 && g > 105 && g < 175 && b < 90) return "orange";
            if (r > 200 && g < 80 && b < 80) return "red";
            if (r < 100 && g > 170 && b > 200) return "cyan";
            if (r > 150 && b > 190 && g < 120) return "purple";
            return null;
        }

        // Finds damage numbers around the middle of the frame: shapes of one number colour, digit-sized (9-44 px tall at
        // 1080p), sitting side by side on a line. Plate (skip) and the HUD corners are left out.
        public static List<DamageNumber> FindDamageNumbers(Bitmap bmp, Rectangle skip)
        {
            var list = new List<DamageNumber>();
            int w = bmp.Width, h = bmp.Height; double sc = h / 1080.0;
            int ax0 = (int)(w * 0.12), ax1 = (int)(w * 0.88), ay0 = (int)(h * 0.08), ay1 = (int)(h * 0.86);
            int aw = ax1 - ax0, ah = ay1 - ay0;
            BitmapData data = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int stride = data.Stride;
                byte[] px = new byte[stride * h];
                Marshal.Copy(data.Scan0, px, 0, px.Length);
                var cls = new sbyte[aw * ah];
                string[] names = { "white", "yellow", "orange", "red", "cyan", "purple" };
                for (int y = 0; y < ah; y++) for (int x = 0; x < aw; x++)
                {
                    int fx = x + ax0, fy = y + ay0;
                    if (skip.Contains(fx, fy)) { cls[y * aw + x] = -1; continue; }
                    int i = fy * stride + fx * 3;
                    string c = NumberColour(px[i + 2], px[i + 1], px[i]);
                    cls[y * aw + x] = (sbyte)(c == null ? -1 : Array.IndexOf(names, c));
                }
                // Shapes: connected pixels of one colour.
                var seen = new bool[aw * ah]; var q = new Queue<int>();
                var shapes = new List<int[]>();   // x0, y0, x1, y1, colour, count
                int minH = (int)Math.Round(9 * sc), maxH = (int)Math.Round(70 * sc);   // big crits reach ~50 px
                for (int st = 0; st < cls.Length; st++)
                {
                    if (cls[st] < 0 || seen[st]) continue;
                    int c = cls[st], x0 = aw, y0 = ah, x1 = 0, y1 = 0, n = 0;
                    q.Enqueue(st); seen[st] = true;
                    while (q.Count > 0)
                    {
                        int k = q.Dequeue(); int kx = k % aw, ky = k / aw; n++;
                        if (kx < x0) x0 = kx; if (kx > x1) x1 = kx; if (ky < y0) y0 = ky; if (ky > y1) y1 = ky;
                        for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                        {
                            int nx = kx + dx, ny = ky + dy; if (nx < 0 || ny < 0 || nx >= aw || ny >= ah) continue;
                            int ni = ny * aw + nx; if (!seen[ni] && cls[ni] == c) { seen[ni] = true; q.Enqueue(ni); }
                        }
                    }
                    int sh = y1 - y0 + 1, sw = x1 - x0 + 1;
                    if (n < 6 || sh > maxH || sw > maxH * 2) continue;
                    // Digit-like: as wide as 30-85% of its height (a 1 is narrow, a K wide) and filled like a stroke.
                    double fillR = (double)n / (sw * sh);
                    // (A 1 is a narrow solid stroke.)
                    int digitLike = sh >= minH && ((sw >= sh * 0.25 && sw <= sh * 0.9 && fillR >= 0.18 && fillR <= 0.7) || (sw < sh * 0.25 && sw >= sh * 0.08 && fillR >= 0.5)) ? 1 : 0;
                    shapes.Add(new[] { x0 + ax0, y0 + ay0, x1 + ax0, y1 + ay0, c, n, digitLike });
                }
                // Lines of shapes: same colour, digit-height shapes side by side (gap under 0.6 height, middles level).
                shapes.Sort((a, b) => a[0].CompareTo(b[0]));
                var used = new bool[shapes.Count];
                for (int a = 0; a < shapes.Count; a++)
                {
                    if (used[a]) continue;
                    var s0 = shapes[a]; int hh = s0[3] - s0[1] + 1;
                    if (hh < minH || s0[6] == 0) continue;
                    var group = new List<int> { a }; used[a] = true;
                    int right = s0[2], mid = (s0[1] + s0[3]) / 2;
                    // Shapes just left of the first digit (a narrow 1, a decimal point) belong to the number too.
                    int leftEdge = s0[0];
                    for (int b = a - 1; b >= 0; b--)
                    {
                        if (used[b]) continue;
                        var t = shapes[b];
                        if (leftEdge - t[2] > hh * 0.6) continue;
                        if (t[4] != s0[4] || t[2] > leftEdge) continue;
                        int th = t[3] - t[1] + 1;
                        if (th > hh * 1.5 || (th >= hh * 0.5 && Math.Abs((t[1] + t[3]) / 2 - mid) > hh * 0.45)) continue;
                        if (th < hh * 0.5 && (t[3] < s0[1] + hh * 0.5 || t[1] > s0[3] + hh * 0.2)) continue;   // a point sits low
                        group.Insert(0, b); used[b] = true; leftEdge = t[0];
                    }
                    for (int b = a + 1; b < shapes.Count; b++)
                    {
                        if (used[b]) continue;
                        var t = shapes[b];
                        if (t[0] - right > hh * 0.6) break;
                        if (t[4] != s0[4] && t[4] != 0) continue;        // the same colour (a white icon may follow)
                        int th = t[3] - t[1] + 1, tm = (t[1] + t[3]) / 2;
                        bool small = th < hh * 0.45;                      // a decimal point, part of an icon
                        if (!small && (th > hh * 1.5 || th < hh * 0.5)) continue;
                        if (Math.Abs(tm - mid) > hh * 0.45 && !small) continue;
                        if (small && (t[3] < s0[1] || t[1] > s0[3] + hh * 0.2)) continue;
                        if (Math.Max(t[3], s0[3]) - Math.Min(t[1], s0[1]) > hh * 1.6) continue;   // a line, not a stack
                        group.Add(b); used[b] = true; right = Math.Max(right, t[2]);
                    }
                    // Digits: digit-like shapes, and full-height narrow strokes reaching the baseline (a 1).
                    int digits = 0;
                    foreach (int gi in group)
                    {
                        var t = shapes[gi]; int tw = t[2] - t[0] + 1, th = t[3] - t[1] + 1;
                        if (t[6] == 1 || (th >= hh * 0.75 && tw < th * 0.3 && t[3] >= s0[3] - hh * 0.15)) digits++;
                    }
                    if (digits < 2) continue;
                    var dn = new DamageNumber { Colour = names[s0[4]], X0 = int.MaxValue, Y0 = int.MaxValue };
                    foreach (int gi in group) { var t = shapes[gi]; dn.X0 = Math.Min(dn.X0, t[0]); dn.Y0 = Math.Min(dn.Y0, t[1]); dn.X1 = Math.Max(dn.X1, t[2]); dn.Y1 = Math.Max(dn.Y1, t[3]); }
                    // The last shapes: a status icon is wider than a digit; an exclamation mark is a thin tall stroke.
                    for (int gi = group.Count - 1; gi >= 1; gi--)
                    {
                        var t = shapes[group[gi]]; int tw = t[2] - t[0] + 1, th = t[3] - t[1] + 1;
                        // An exclamation mark: a thin stroke that stops short of the baseline (its dot sits below);
                        // a 1 reaches the baseline.
                        if (tw <= th * 0.3 && th >= hh * 0.5 && t[3] < s0[3] - hh * 0.15) { dn.Bangs++; continue; }
                        if (tw >= th * 0.95 && th >= hh * 0.6 && !dn.Icon) { dn.Icon = true; dn.IconBox = new Rectangle(t[0], t[1], tw, th); }
                        break;
                    }
                    dn.Glyphs = Math.Max(1, digits - (dn.Icon ? 1 : 0) - dn.Bangs);
                    // Numbers are at least two shapes (one-digit hits are rare and look like stray marks).
                    if (group.Count < 2) continue;
                    list.Add(dn);
                }
                // Clear numbers: no other number overlapping (with a little margin).
                for (int a = 0; a < list.Count; a++)
                {
                    var ra = new Rectangle(list[a].X0 - 3, list[a].Y0 - 3, list[a].X1 - list[a].X0 + 7, list[a].Y1 - list[a].Y0 + 7);
                    bool clear = true;
                    for (int b = 0; b < list.Count && clear; b++)
                    {
                        if (a == b) continue;
                        var rb = new Rectangle(list[b].X0, list[b].Y0, list[b].X1 - list[b].X0 + 1, list[b].Y1 - list[b].Y0 + 1);
                        if (ra.IntersectsWith(rb)) clear = false;
                    }
                    list[a].Clear = clear;
                }
            }
            finally { bmp.UnlockBits(data); }
            return list;
        }

        // The characters of a damage number, for reading it with shapes learned from the owner's answers: columns of the
        // number's colour, split where a column is empty (a status icon and trailing exclamation marks left out). Each
        // is scaled by its larger side into 16x16 (centred, so a 1 stays thin). A shape under half the number's height is
        // a decimal point or a thousands comma: Label "." and no bits.
        public static List<Glyph> NumberShapes(Bitmap src, DamageNumber n)
        {
            var list = new List<Glyph>();
            int right = n.Icon && n.IconBox.Width > 0 ? n.IconBox.Left - 1 : n.X1;
            var box = Rectangle.FromLTRB(Math.Max(0, n.X0 - 1), Math.Max(0, n.Y0 - 1), Math.Min(src.Width, right + 2), Math.Min(src.Height, n.Y1 + 2));
            if (box.Width <= 0 || box.Height <= 0) return list;
            int hh = n.Y1 - n.Y0 + 1;
            BitmapData d = src.LockBits(box, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                int bw = box.Width, bh = box.Height;
                byte[] px = new byte[d.Stride * bh]; Marshal.Copy(d.Scan0, px, 0, px.Length);
                var on = new bool[bw * bh];
                for (int y = 0; y < bh; y++) for (int x = 0; x < bw; x++) { int i = y * d.Stride + x * 3; on[y * bw + x] = NumberColour(px[i + 2], px[i + 1], px[i]) == n.Colour; }
                Func<int, bool> col = cx => { for (int y = 0; y < bh; y++) if (on[y * bw + cx]) return true; return false; };
                int xx0 = 0;
                while (xx0 < bw)
                {
                    if (!col(xx0)) { xx0++; continue; }
                    int g0 = xx0; while (xx0 < bw && col(xx0)) xx0++; int g1 = xx0 - 1;
                    int y0 = bh, y1 = -1;
                    for (int y = 0; y < bh; y++) for (int x = g0; x <= g1; x++) if (on[y * bw + x]) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
                    int gw = g1 - g0 + 1, gh = y1 - y0 + 1;
                    if (gh <= 0 || gw * gh < 4) continue;
                    var g = new Glyph { X0 = g0 + box.X, X1 = g1 + box.X, Y0 = y0 + box.Y, Y1 = y1 + box.Y };
                    if (gh < hh * 0.45) { g.Label = "."; g.Bits = new string('0', 256); list.Add(g); continue; }
                    var bits = new char[256]; for (int k = 0; k < 256; k++) bits[k] = '0';
                    int side = Math.Max(gw, gh), ox = (side - gw) / 2, oy = (side - gh) / 2;
                    for (int y = y0; y <= y1; y++) for (int x = g0; x <= g1; x++)
                        if (on[y * bw + x]) { int cx = (x - g0 + ox) * 16 / side, cy = (y - y0 + oy) * 16 / side; bits[cy * 16 + cx] = '1'; }
                    g.Bits = new string(bits);
                    list.Add(g);
                }
            }
            finally { src.UnlockBits(d); }
            for (int k = 0; k < n.Bangs && list.Count > 0; k++)
            {
                var t = list[list.Count - 1];
                if (t.Label != "." && (t.X1 - t.X0 + 1) <= (t.Y1 - t.Y0 + 1) * 0.35) list.RemoveAt(list.Count - 1); else break;
            }
            return list;
        }

        // (s59, plan 46) The characters of the objective panel (top left), for reading its numbers with shapes taught from
        // the owner's pictures: Windows OCR reads the panel's labels but not its small numbers (the life support %, 7/10,
        // red health numbers). A pixel is text when its brightest channel stands above the area's background (Otsu's
        // threshold on the brightest channel, so white, grey, red, blue and gold text all count). Pieces that share
        // columns are one character (the dots of % and :). Characters are grouped into lines by height, left to right.
        // (s59) The squad panel (top right): each teammate's reactant count is a white number in a grey box under a cyan
        // drop, in a column about 240 px (at 1080 high) from the right edge. Shown even at 0, up to 10. Each drop found
        // gives one row; its number's characters as 16x16 shapes, read with the taught squad digits.
        public class SquadRow { public int Y; public List<Glyph> Glyphs = new List<Glyph>(); public string Text; public int Distance; }
        static readonly List<Tuple<string, ulong[], double>> squadGlyphs = new List<Tuple<string, ulong[], double>>();
        public static void SetSquadGlyphs(string[] labels, string[] bits, double[] aspect)
        {
            squadGlyphs.Clear();
            squadNear.Clear();
            for (int k = 0; k < labels.Length; k++) { squadGlyphs.Add(Tuple.Create(labels[k], PackBits(bits[k]), aspect[k])); squadNear.Add(Grow(PackBits(bits[k]))); }
        }
        static readonly List<ulong[]> squadNear = new List<ulong[]>();

        // (s59) A shape grown by one cell each way (rows of 16 cells, 4 rows to a word). Two shapes compared through it
        // differ only where one has a cell with nothing of the other within a cell of it: the same character drawn at
        // another size, a cell thicker or a cell over, stays close, where counting the cells that differ did not.
        static ulong[] Grow(ulong[] a)
        {
            var on = new bool[256];
            for (int i = 0; i < 256; i++) on[i] = ((a[i >> 6] >> (i & 63)) & 1UL) != 0;
            var r = new ulong[4];
            for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++)
            {
                bool hit = false;
                for (int dy = -1; dy <= 1 && !hit; dy++) for (int dx = -1; dx <= 1 && !hit; dx++)
                { int yy = y + dy, xx = x + dx; if (yy >= 0 && yy < 16 && xx >= 0 && xx < 16 && on[yy * 16 + xx]) hit = true; }
                if (hit) { int i = y * 16 + x; r[i >> 6] |= 1UL << (i & 63); }
            }
            return r;
        }
        static int Apart(ulong[] a, ulong[] aNear, ulong[] b, ulong[] bNear)
        {
            int d = 0; for (int w = 0; w < 4; w++) d += PopCount(a[w] & ~bNear[w]) + PopCount(b[w] & ~aNear[w]);
            return d;
        }
        public static int SquadGlyphCount { get { return squadGlyphs.Count; } }
        public static double SquadMaxScore = 10;   // with cells apart (Grow): a 3 scaled up read as 8 scored 11

        // (s59) The player's own reactant: the ring around the drop icon on the objective panel fills clockwise from the
        // top, a tenth for each reactant (the "n/10" beside it is too small to read reliably). Centre and radius in
        // 1080-high pixels (Interception's panel: 70, 166, radius 26-32); the panel sways a little, so the centre is
        // looked for within 6 px. -1 when the white drop icon is not in the middle.
        public static int ReactantRing(Bitmap src, double cx, double cy)
        {
            double s = src.Height / 1080.0;
            Func<int, int, bool> white = (x, y) =>
            {
                if (x < 0 || y < 0 || x >= src.Width || y >= src.Height) return false;
                var c = src.GetPixel(x, y); int lo = Math.Min(c.R, Math.Min(c.G, c.B)), hi = Math.Max(c.R, Math.Max(c.G, c.B));
                return lo >= 170 && hi - lo <= 40;
            };
            int best = -1, bestIcon = 0;
            for (int dy = -6; dy <= 6; dy += 3) for (int dx = -6; dx <= 6; dx += 3)
            {
                double x0 = (cx + dx) * s, y0 = (cy + dy) * s;
                int icon = 0;
                for (int y = (int)(y0 - 12 * s); y <= (int)(y0 + 12 * s); y += Math.Max(1, (int)s)) for (int x = (int)(x0 - 8 * s); x <= (int)(x0 + 8 * s); x += Math.Max(1, (int)s)) if (white(x, y)) icon++;
                // Lit steps from the top, clockwise, until two unlit in a row.
                int lit = 0, miss = 0;
                for (int a = 0; a < 360; a += 6)
                {
                    bool hit = false;
                    for (int r = 26; r <= 32 && !hit; r++) hit = white((int)(x0 + r * s * Math.Sin(a * Math.PI / 180)), (int)(y0 - r * s * Math.Cos(a * Math.PI / 180)));
                    if (hit) { lit += 1 + miss; miss = 0; } else if (++miss >= 2) break;
                }
                if (icon > bestIcon || (icon == bestIcon && lit > best)) { bestIcon = icon; best = lit; }
            }
            if (bestIcon < 20) return -1;
            return (int)Math.Round(best / 6.0);
        }

        // (s59) A character's 16x16 shape, the same at any size: each cell is on when any pixel of the square it covers
        // is (the square is the character's larger side, centred). Drawing pixels forward into the cells left gaps in a
        // character under 16 px tall, so the shapes changed with the screen's height.
        static string CellShape(Func<int, int, bool> on, int x0, int y0, int gw, int gh)
        {
            var bits = new char[256];
            int side = Math.Max(gw, gh), ox = (side - gw) / 2, oy = (side - gh) / 2;
            for (int cy = 0; cy < 16; cy++)
            {
                int sy0 = cy * side / 16, sy1 = Math.Max(sy0, (cy + 1) * side / 16 - 1);
                for (int cx = 0; cx < 16; cx++)
                {
                    int sx0 = cx * side / 16, sx1 = Math.Max(sx0, (cx + 1) * side / 16 - 1);
                    bool hit = false;
                    for (int sy = sy0; sy <= sy1 && !hit; sy++)
                    {
                        int y = sy - oy; if (y < 0 || y >= gh) continue;
                        for (int sx = sx0; sx <= sx1 && !hit; sx++) { int x = sx - ox; if (x >= 0 && x < gw && on(x0 + x, y0 + y)) hit = true; }
                    }
                    bits[cy * 16 + cx] = hit ? '1' : '0';
                }
            }
            return new string(bits);
        }

        public static List<SquadRow> SquadRows(Bitmap src)
        {
            var rows = new List<SquadRow>();
            double s = src.Height / 1080.0;
            var area = new Rectangle((int)(src.Width - 268 * s), (int)(175 * s), (int)(56 * s), (int)(280 * s));   // below the buff icons' row
            area.Intersect(new Rectangle(0, 0, src.Width, src.Height));
            if (area.Width < 8 || area.Height < 8) return rows;
            int w = area.Width, h = area.Height;
            byte[] px; int stride;
            BitmapData d = src.LockBits(area, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try { stride = d.Stride; px = new byte[stride * h]; Marshal.Copy(d.Scan0, px, 0, px.Length); }
            finally { src.UnlockBits(d); }
            Func<int, int, bool> cyan = (x, y) => { int i = y * stride + x * 3; int b = px[i], g = px[i + 1], r = px[i + 2]; return b > 140 && g > 100 && r < 120 && b - r > 70; };
            Func<int, int, bool> white = (x, y) => { int i = y * stride + x * 3; int b = px[i], g = px[i + 1], r = px[i + 2]; int lo = Math.Min(r, Math.Min(g, b)), hi = Math.Max(r, Math.Max(g, b)); return lo >= 150 && hi - lo <= 50; };
            // Drops: runs of rows with cyan in them, at least 12 rows (scaled) long.
            int minRun = Math.Max(6, (int)(12 * s)), join = Math.Max(2, (int)(6 * s)), y0 = -1, last = -10;   // the drop has holes: rows 6 apart are one drop
            var drops = new List<int[]>();
            for (int y = 0; y <= h; y++)
            {
                int n = 0, sx = 0;
                if (y < h) for (int x = 0; x < w; x++) if (cyan(x, y)) { n++; sx += x; }
                if (n >= 2) { if (y0 < 0 || y - last > join) { if (y0 >= 0 && last - y0 + 1 >= minRun) drops.Add(new[] { y0, last }); y0 = y; } last = y; }
            }
            if (y0 >= 0 && last - y0 + 1 >= minRun) drops.Add(new[] { y0, last });
            foreach (var dr in drops)
            {
                // The drop's middle column, then its number's box right under it.
                long sx = 0, cnt = 0;
                for (int y = dr[0]; y <= dr[1]; y++) for (int x = 0; x < w; x++) if (cyan(x, y)) { sx += x; cnt++; }
                int cx = cnt > 0 ? (int)(sx / cnt) : w / 2;
                int bx0 = Math.Max(0, cx - (int)(18 * s)), bx1 = Math.Min(w - 1, cx + (int)(18 * s));
                int by0 = Math.Max(0, dr[1] - (int)(2 * s)), by1 = Math.Min(h - 1, dr[1] + (int)(18 * s));
                var colInk = new int[bx1 - bx0 + 1];
                for (int x = bx0; x <= bx1; x++) for (int y = by0; y <= by1; y++) if (white(x, y)) colInk[x - bx0]++;
                var row = new SquadRow { Y = (int)((area.Y + dr[0]) / s) };
                int gx = -1;
                for (int x = bx0; x <= bx1 + 1; x++)
                {
                    bool ink = x <= bx1 && colInk[x - bx0] > 0;
                    if (ink && gx < 0) gx = x;
                    if (!ink && gx >= 0)
                    {
                        int gx1 = x - 1, gy0 = int.MaxValue, gy1 = -1;
                        for (int y = by0; y <= by1; y++) for (int xx = gx; xx <= gx1; xx++) if (white(xx, y)) { if (y < gy0) gy0 = y; if (y > gy1) gy1 = y; }
                        int gw = gx1 - gx + 1, gh = gy1 - gy0 + 1;
                        if (gh >= Math.Max(4, (int)(6 * s)))
                        {
                            int cgx = gx, cgx1 = gx1;
                            row.Glyphs.Add(new Glyph { X0 = area.X + gx, X1 = area.X + gx1, Y0 = area.Y + gy0, Y1 = area.Y + gy1, Bits = CellShape((px2, py2) => px2 >= cgx && px2 <= cgx1 && white(px2, py2), gx, gy0, gw, gh) });
                        }
                        gx = -1;
                    }
                }
                // Read it: the nearest taught digit for each character (cells apart, see Grow, + 60 x the width/height difference).
                var sb = new System.Text.StringBuilder(); int worst = 0;
                foreach (var g in row.Glyphs)
                {
                    double asp = (g.X1 - g.X0 + 1) / (double)(g.Y1 - g.Y0 + 1), best = double.MaxValue; string lab = "?";
                    var gw2 = PackBits(g.Bits); var gn2 = Grow(gw2);
                    for (int ti = 0; ti < squadGlyphs.Count; ti++)
                    {
                        var t = squadGlyphs[ti];
                        double sc = Apart(gw2, gn2, t.Item2, squadNear[ti]) + 60 * Math.Abs(asp - t.Item3);
                        if (sc < best) { best = sc; lab = t.Item1; }
                    }
                    if (best > SquadMaxScore) lab = "?";
                    g.Label = lab; g.Distance = (int)Math.Round(best); worst = Math.Max(worst, g.Distance);
                    sb.Append(lab);
                }
                row.Text = sb.ToString(); row.Distance = worst;
                rows.Add(row);
            }
            return rows;
        }

        // (2026-12-12, the owner's defense on Belenus) The Defense cryopod's health bar: a thin red line under its numbers,
        // drawn tilted from about 89 to 203 (1080-high pixels, 12 to 18 rows under the numbers' middle), emptying from
        // the left. Its share full: from the left end of the red run that reaches the right end. -1 when it is not seen.
        public static double CryoBarFill(Bitmap src, int lineY)
        {
            double s = src.Height / 1080.0;
            int x0 = (int)(80 * s), x1 = (int)(215 * s), y0 = (int)((lineY + 11) * s), y1 = (int)((lineY + 21) * s);
            var area = Rectangle.Intersect(new Rectangle(x0, y0, x1 - x0 + 1, y1 - y0 + 1), new Rectangle(0, 0, src.Width, src.Height));
            if (area.Width < 20 || area.Height < 3) return -1;
            int w = area.Width, h = area.Height;
            var red = new bool[w];
            BitmapData d = src.LockBits(area, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                byte[] px = new byte[d.Stride * h]; Marshal.Copy(d.Scan0, px, 0, px.Length);
                for (int x = 0; x < w; x++) for (int y = 0; y < h && !red[x]; y++) { int i = y * d.Stride + x * 3; int b = px[i], g = px[i + 1], r = px[i + 2]; if (r > 150 && r > g + 70 && r > b + 70) red[x] = true; }
            }
            finally { src.UnlockBits(d); }
            int right = -1; for (int x = w - 1; x >= 0; x--) if (red[x]) { right = x; break; }
            if (right < 0 || area.X + right < (int)(196 * s)) return -1;
            int left = right, gap = 0;
            for (int x = right - 1; x >= 0; x--) { if (red[x]) { left = x; gap = 0; } else if (++gap > (int)Math.Max(2, 3 * s)) break; }
            double full = (area.X + right) - 89 * s + 1;
            if (full <= 0) return -1;
            return Math.Min(1.0, (right - left + 1) / full);
        }

        public static List<PanelLine> PanelShapes(Bitmap src, Rectangle area)
        {
            var lines = new List<PanelLine>();
            area.Intersect(new Rectangle(0, 0, src.Width, src.Height));
            if (area.Width <= 4 || area.Height <= 4) return lines;
            double s = src.Height / 1080.0;
            int w = area.Width, h = area.Height;
            var m = new byte[w * h];
            var col = new int[w * h];   // each pixel's colour (R << 16 | G << 8 | B), for the characters' hue
            BitmapData d = src.LockBits(area, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            try
            {
                byte[] px = new byte[d.Stride * h]; Marshal.Copy(d.Scan0, px, 0, px.Length);
                for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int i = y * d.Stride + x * 3; col[y * w + x] = (px[i + 2] << 16) | (px[i + 1] << 8) | px[i]; }
                for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { int i = y * d.Stride + x * 3; m[y * w + x] = PanelLuma == 3 ? (byte)Math.Min(255, 2 * Math.Max(0, Math.Max(px[i + 2] - px[i + 1], px[i] - px[i + 2]))) : PanelLuma == 1 ? Math.Min(px[i], Math.Min(px[i + 1], px[i + 2])) : PanelLuma == 2 ? (byte)((Math.Max(px[i], Math.Max(px[i + 1], px[i + 2])) + Math.Min(px[i], Math.Min(px[i + 1], px[i + 2]))) / 2) : Math.Max(px[i], Math.Max(px[i + 1], px[i + 2])); }
            }
            finally { src.UnlockBits(d); }
            // Text stands above its surroundings: brighter than the mean of a square around it by PanelContrast (the
            // mean from an integral image), and not dark itself.
            var on = new bool[w * h];
            var integ = new long[(w + 1) * (h + 1)];
            for (int y = 0; y < h; y++) { long row = 0; for (int x = 0; x < w; x++) { row += m[y * w + x]; integ[(y + 1) * (w + 1) + x + 1] = integ[y * (w + 1) + x + 1] + row; } }
            int r = Math.Max(4, (int)(PanelWindow * s));
            for (int y = 0; y < h; y++) for (int x = 0; x < w; x++)
            {
                int ax = Math.Max(0, x - r), ay = Math.Max(0, y - r), bx = Math.Min(w, x + r + 1), by = Math.Min(h, y + r + 1);
                long sum = integ[by * (w + 1) + bx] - integ[ay * (w + 1) + bx] - integ[by * (w + 1) + ax] + integ[ay * (w + 1) + ax];
                double mean = sum / (double)((bx - ax) * (by - ay));
                on[y * w + x] = m[y * w + x] > PanelThreshold && m[y * w + x] > mean + PanelContrast;
            }
            // The game's glow behind the text can light the gap between two lines and join a letter to the number below
            // it ("LIFE" over "47%", owner's Survival): in narrow strips (the panel is tilted), a row with little text
            // between two rows with much more is a gap, and nothing joins across it.
            int strip = Math.Max(8, (int)(40 * s)), reach = Math.Max(3, (int)(8 * s));
            for (int sx = 0; sx < w; sx += strip)
            {
                int ex = Math.Min(w, sx + strip); var ink = new int[h];
                for (int y = 0; y < h; y++) for (int x = sx; x < ex; x++) if (on[y * w + x]) ink[y]++;
                var gap = new bool[h];
                for (int y = 1; y < h - 1; y++)
                {
                    int up = 0, down = 0;
                    for (int k = Math.Max(0, y - reach); k < y; k++) up = Math.Max(up, ink[k]);
                    for (int k = y + 1; k <= Math.Min(h - 1, y + reach); k++) down = Math.Max(down, ink[k]);
                    if (ink[y] <= ink[y - 1] && ink[y] <= ink[y + 1] && ink[y] * 4 < Math.Min(up, down) && Math.Min(up, down) >= 3) gap[y] = true;
                }
                for (int y = 0; y < h; y++) if (gap[y]) for (int x = sx; x < ex; x++) on[y * w + x] = false;
            }
            // Connected pieces (8 neighbours).
            var label = new int[w * h]; var pieces = new List<int[]>();   // x0, y0, x1, y1, count
            var stack = new Stack<int>();
            for (int k = 0; k < on.Length; k++)
            {
                if (!on[k] || label[k] != 0) continue;
                int id = pieces.Count + 1; var b = new[] { w, h, -1, -1, 0 };
                label[k] = id; stack.Push(k);
                while (stack.Count > 0)
                {
                    int p = stack.Pop(), px0 = p % w, py0 = p / w;
                    if (px0 < b[0]) b[0] = px0; if (py0 < b[1]) b[1] = py0; if (px0 > b[2]) b[2] = px0; if (py0 > b[3]) b[3] = py0; b[4]++;
                    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = px0 + dx, ny = py0 + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
                        int q = ny * w + nx; if (on[q] && label[q] == 0) { label[q] = id; stack.Push(q); }
                    }
                }
                pieces.Add(b);
            }
            int minPx = Math.Max(2, (int)(3 * s * s)), maxH = (int)(40 * s), maxW = (int)(60 * s);
            // Pieces too big for text (icons, bars, the scene) and specks are left out.
            var keep = new List<int>();
            for (int k = 0; k < pieces.Count; k++)
            {
                var b = pieces[k]; int bw = b[2] - b[0] + 1, bh = b[3] - b[1] + 1;
                if (b[4] < minPx || bh > maxH || bw > maxW) continue;
                keep.Add(k);
            }
            // A piece much wider than high is two characters touching (blurred "7%"): split where the ink is thinnest
            // about one digit's width from its left (a digit is about 0.75 of its height wide). The right part is looked
            // at again, so three touching digits come apart too (the cryopod's "287", 2026-12-12).
            for (int qi = 0; qi < keep.Count; qi++)
            {
                int k = keep[qi];
                var pb = pieces[k]; int pw = pb[2] - pb[0] + 1, ph = pb[3] - pb[1] + 1;
                if (pw <= ph * 1.1) continue;
                int best = int.MaxValue, cut = -1;
                for (int x = pb[0] + (int)(ph * 0.5); x <= Math.Min(pb[2] - 2, pb[0] + (int)(ph * 1.0)); x++)
                { int inkc = 0; for (int y = pb[1]; y <= pb[3]; y++) if (label[y * w + x] == k + 1) inkc++; if (inkc < best) { best = inkc; cut = x; } }
                if (cut < 0) continue;
                int nid = pieces.Count + 1; var nb2 = new[] { w, h, -1, -1, 0 }; var lb = new[] { w, h, -1, -1, 0 };
                for (int y = pb[1]; y <= pb[3]; y++) for (int x = pb[0]; x <= pb[2]; x++)
                {
                    int q = y * w + x; if (label[q] != k + 1) continue;
                    if (x == cut) { label[q] = 0; continue; }
                    var bb = lb; if (x > cut) { label[q] = nid; bb = nb2; }
                    if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y; bb[4]++;
                }
                if (lb[4] == 0 || nb2[4] == 0) continue;
                pieces[k] = lb; pieces.Add(nb2); keep.Add(pieces.Count - 1);
            }
            LastPieces = keep.Select(k => (int[])pieces[k].Clone()).ToList(); LastArea = area;
            // One character from a small piece (a dot, the circles of %) and the piece it shares most columns with, close
            // above or below; two letters of stacked lines stay apart (both are tall).
            Func<int[], int[], bool> joins = (g, b) =>
            {
                int gx0 = g[0], gy0 = g[1], gx1 = g[2], gy1 = g[3];
                int ov = Math.Min(gx1, b[2]) - Math.Max(gx0, b[0]) + 1, nw = Math.Min(gx1 - gx0, b[2] - b[0]) + 1;
                int gap = Math.Max(b[1] - gy1, gy0 - b[3]);
                int gh = gy1 - gy0 + 1, bh = b[3] - b[1] + 1;
                bool small = Math.Min(gh, bh) < Math.Max(gh, bh) * 0.7 || (gh <= 7 * s && bh <= 7 * s);
                // Joined, it must stay about one character high (a % circle is not joined to an icon below it).
                int jh = Math.Max(gy1, b[3]) - Math.Min(gy0, b[1]) + 1;
                bool fits = jh <= Math.Max(gh, bh) * 1.45 || (gh <= 7 * s && bh <= 7 * s && jh <= 16 * s);
                // Or two pieces side by side on the same rows sharing most columns (the halves of a split %).
                int vov = Math.Min(gy1, b[3]) - Math.Max(gy0, b[1]) + 1;
                bool overlap = ov >= nw * 0.5 && vov >= Math.Min(gh, bh) * 0.5;
                // Or two thin pieces touching side by side on the same rows (a colon's dot in two halves).
                int hgap = Math.Max(b[0] - gx1, gx0 - b[2]);
                if (hgap <= 2 && gx1 - gx0 + 1 <= 4 * s && b[2] - b[0] + 1 <= 4 * s && vov >= Math.Min(gh, bh) * 0.8) overlap = true;
                bool dots = gh <= 7 * s && bh <= 7 * s && gap <= 9 * s;   // the two dots of a colon
                return (small && fits && ov >= nw * 0.5 && (gap <= Math.Max(gh, bh) * 0.5 || dots)) || overlap;
            };
            // Groups start as single pieces and merge two at a time until no two join (a colon's dots may each come in
            // halves, which must find each other before the dots do).
            var groups = keep.OrderBy(k => pieces[k][0]).Select(k => new List<int> { k }).ToList();
            var gbox = groups.Select(g => (int[])pieces[g[0]].Clone()).ToList();
            for (bool merged = true; merged; )
            {
                merged = false;
                for (int i = 0; i < groups.Count && !merged; i++)
                    for (int j = i + 1; j < groups.Count; j++)
                    {
                        if (!joins(gbox[i], gbox[j])) continue;
                        groups[i].AddRange(groups[j]);
                        gbox[i] = new[] { Math.Min(gbox[i][0], gbox[j][0]), Math.Min(gbox[i][1], gbox[j][1]), Math.Max(gbox[i][2], gbox[j][2]), Math.Max(gbox[i][3], gbox[j][3]), gbox[i][4] + gbox[j][4] };
                        groups.RemoveAt(j); gbox.RemoveAt(j); merged = true; break;
                    }
            }
            var glyphs = new List<Glyph>();
            var idsOf = new Dictionary<Glyph, HashSet<int>>();
            var boxes = new List<Tuple<List<int>, int, int>>();
            foreach (var g in groups) boxes.Add(Tuple.Create(g, g.Min(j => pieces[j][0]), g.Max(j => pieces[j][2])));
            foreach (var bx in boxes)
            {
                var g = bx.Item1; int x0 = bx.Item2, x1 = bx.Item3, y0 = int.MaxValue, y1 = -1;
                var idsB = new HashSet<int>(g.Select(j => j + 1));
                for (int y = g.Min(j => pieces[j][1]); y <= g.Max(j => pieces[j][3]); y++) for (int x = x0; x <= x1; x++) if (idsB.Contains(label[y * w + x])) { if (y < y0) y0 = y; if (y > y1) y1 = y; }
                if (y1 < 0) continue;
                int gw = x1 - x0 + 1, gh = y1 - y0 + 1;
                var ids = new HashSet<int>(g.Select(j => j + 1));
                // (2026-12-12) Its colour, from its pixels' mean: the Defense cryopod's shields (cyan) and health (red)
                // are drawn touching, "528736680", and are told apart by it.
                long sr = 0, sg = 0, sb = 0, sn = 0;
                for (int y = y0; y <= y1; y++) for (int x = x0; x <= x1; x++) if (ids.Contains(label[y * w + x])) { int c = col[y * w + x]; sr += c >> 16; sg += (c >> 8) & 255; sb += c & 255; sn++; }
                char hue = '\0';
                if (sn > 0) { double mr = sr / (double)sn, mg = sg / (double)sn, mb = sb / (double)sn; if (mr > mg + 40 && mr > mb + 40) hue = 'r'; else if (mb > mr + 40 && mg > mr + 20) hue = 'c'; }
                var gnew = new Glyph { X0 = x0 + area.X, X1 = x1 + area.X, Y0 = y0 + area.Y, Y1 = y1 + area.Y, Hue = hue, Bits = CellShape((px2, py2) => ids.Contains(label[py2 * w + px2]), x0, y0, gw, gh) };
                glyphs.Add(gnew); idsOf[gnew] = ids;
            }
            // Lines: a character joins the line whose middle row it covers (the panel is drawn a little tilted, so the
            // line's middle is followed from its last character).
            foreach (var gl in glyphs.OrderBy(g => g.X0))
            {
                int mid = (gl.Y0 + gl.Y1) / 2; PanelLine best = null;
                foreach (var ln in lines)
                {
                    var last = ln.Glyphs[ln.Glyphs.Count - 1]; int lm = (last.Y0 + last.Y1) / 2;
                    if (gl.X0 - last.X1 > 30 * s) continue;
                    if ((mid >= last.Y0 && mid <= last.Y1) || (lm >= gl.Y0 && lm <= gl.Y1)) { best = ln; break; }
                }
                if (best == null) { best = new PanelLine(); lines.Add(best); }
                best.Glyphs.Add(gl);
            }
            // Specks far smaller than the line's characters are left out (they would break a number in two).
            foreach (var ln in lines)
            {
                var hs0 = ln.Glyphs.Select(g => g.Y1 - g.Y0 + 1).OrderBy(v => v).ToList(); int med = hs0[hs0.Count / 2];
                if (ln.Glyphs.Count > 1) ln.Glyphs.RemoveAll(g => (g.Y1 - g.Y0 + 1) < med * 0.3 && (g.X1 - g.X0 + 1) < med * 0.3);
            }
            lines.RemoveAll(l => l.Glyphs.Count == 0);
            // (2026-12-12, the owner's defense on Belenus) A red or cyan character sticking out more than 2 rows above or
            // below both its coloured neighbours took in a mark of the same colour (the cryopod's health bar end made its
            // "1" a "5"): it is cut to their rows and its shape made again.
            foreach (var ln in lines)
            {
                var gs = ln.Glyphs;
                for (int k = 0; k < gs.Count; k++)
                {
                    var gl = gs[k]; if (gl.Hue == '\0' || !idsOf.ContainsKey(gl)) continue;
                    var nb = new List<Glyph>();
                    if (k > 0 && gs[k - 1].Hue != '\0') nb.Add(gs[k - 1]);
                    if (k + 1 < gs.Count && gs[k + 1].Hue != '\0') nb.Add(gs[k + 1]);
                    if (nb.Count == 0) continue;
                    int top = nb.Min(g => g.Y0), bot = nb.Max(g => g.Y1);
                    if (gl.Y0 >= top - 2 && gl.Y1 <= bot + 2) continue;
                    int ny0 = Math.Max(gl.Y0, top - 1), ny1 = Math.Min(gl.Y1, bot + 1);
                    if (ny1 - ny0 < 4) continue;
                    var gid = idsOf[gl]; int lx0 = gl.X0 - area.X, ly0 = ny0 - area.Y;
                    gl.Bits = CellShape((px2, py2) => gid.Contains(label[py2 * w + px2]), lx0, ly0, gl.X1 - gl.X0 + 1, ny1 - ny0 + 1);
                    gl.Y0 = ny0; gl.Y1 = ny1;
                }
            }
            foreach (var ln in lines)
            {
                ln.Y0 = ln.Glyphs.Min(g => g.Y0); ln.Y1 = ln.Glyphs.Max(g => g.Y1); ln.X0 = ln.Glyphs[0].X0; ln.X1 = ln.Glyphs[ln.Glyphs.Count - 1].X1;
                var hs = ln.Glyphs.Select(g => g.Y1 - g.Y0 + 1).OrderBy(v => v).ToList(); ln.Height = hs[hs.Count / 2];
            }
            lines.Sort((a, b) => a.Y0 != b.Y0 ? a.Y0.CompareTo(b.Y0) : a.X0.CompareTo(b.X0));
            return lines;
        }
        public static List<int[]> LastPieces; public static Rectangle LastArea;   // for looking at the cut
        public static int PanelThreshold = 60, PanelContrast = 30, PanelWindow = 12;
        // How a pixel's lightness is taken: 0 its brightest channel, 1 its dimmest (white text on a coloured background), 2 between.
        // 0: a pixel's brightest channel; 1: its dimmest; 2: their mean; 3 (2026-12-12, the owner's defense on Belenus): its
        // colour, how far red is above green or blue above red, doubled: red and cyan text stand out on white, grey and
        // gold backgrounds that hide them from the other three.
        public static int PanelLuma = 0;

        // The taught characters (helper\panel-glyphs.json), set once by the caller.
        static List<Tuple<string, ulong[], double, double>> panelGlyphs = new List<Tuple<string, ulong[], double, double>>();
        public static void SetPanelGlyphs(string[] labels, string[] bits, double[] aspect, double[] rise)
        {
            panelGlyphs.Clear();
            for (int k = 0; k < labels.Length; k++) panelGlyphs.Add(Tuple.Create(labels[k], PackBits(bits[k]), aspect[k], rise[k]));
        }
        // 256 cells of 0/1 as four 64-bit words, so two shapes compare with XOR and a bit count.
        static ulong[] PackBits(string bits)
        {
            var w = new ulong[4];
            for (int i = 0; i < 256; i++) if (bits[i] == '1') w[i >> 6] |= 1UL << (i & 63);
            return w;
        }
        static int PopCount(ulong v)
        {
            v = v - ((v >> 1) & 0x5555555555555555UL);
            v = (v & 0x3333333333333333UL) + ((v >> 2) & 0x3333333333333333UL);
            return (int)((((v + (v >> 4)) & 0x0F0F0F0F0F0F0F0FUL) * 0x0101010101010101UL) >> 56);
        }
        public static int PanelGlyphCount { get { return panelGlyphs.Count; } }
        public static double PanelMaxScore = 40, PanelShapeWeight = 60;

        // Each line's characters as text: the nearest taught shape (cells that differ, plus how far its width and
        // height over the line's character height are from the taught one's), '?' when nothing is near (letters,
        // icons); a space where the gap is wider than half the character height.
        public static void ReadPanelText(List<PanelLine> lines)
        {
            foreach (var ln in lines)
            {
                var sb = new System.Text.StringBuilder();
                double hgt = Math.Max(1, ln.Height);
                for (int k = 0; k < ln.Glyphs.Count; k++)
                {
                    var g = ln.Glyphs[k];
                    if (k > 0 && g.X0 - ln.Glyphs[k - 1].X1 > hgt * 0.5) sb.Append(' ');
                    // A red and a cyan character side by side are two numbers (the cryopod's shields and health).
                    else if (k > 0 && g.Hue != '\0' && ln.Glyphs[k - 1].Hue != '\0' && g.Hue != ln.Glyphs[k - 1].Hue) sb.Append(' ');
                    double asp = (g.X1 - g.X0 + 1) / hgt, rise = (g.Y1 - g.Y0 + 1) / hgt;
                    string best = "?"; double bestScore = double.MaxValue;
                    var gw = PackBits(g.Bits);
                    foreach (var t in panelGlyphs)
                    {
                        int diff = PopCount(gw[0] ^ t.Item2[0]) + PopCount(gw[1] ^ t.Item2[1]) + PopCount(gw[2] ^ t.Item2[2]) + PopCount(gw[3] ^ t.Item2[3]);
                        double score = diff + PanelShapeWeight * (Math.Abs(asp - t.Item3) + Math.Abs(rise - t.Item4));
                        if (score < bestScore) { bestScore = score; best = t.Item1; }
                    }
                    if (bestScore > PanelMaxScore) best = "?";
                    g.Label = best; g.Distance = (int)Math.Round(bestScore);
                    sb.Append(best);
                }
                ln.Text = sb.ToString();
            }
        }

        // The numbers on the panel's lines (after ReadPanelText): a percentage (80%), a fraction (47/50), a timer (14:42)
        // or a plain number (40577), each with where it is. Only whole tokens that fit one of these count, so a misread
        // character usually makes a token that is dropped rather than a wrong number.
        public static List<PanelToken> PanelTokens(List<PanelLine> lines)
        {
            var list = new List<PanelToken>();
            var rx = new System.Text.RegularExpressions.Regex(@"^(?:(\d{1,3})%|(\d{1,3})/(\d{1,3})|(\d{1,2}):(\d\d)|(\d{1,7}))$");
            foreach (var ln in lines)
            {
                if (string.IsNullOrEmpty(ln.Text)) continue;
                int k = 0;
                foreach (string part in ln.Text.Split(' '))
                {
                    int first = k; k += part.Length;
                    if (part.Length == 0) continue;
                    var m = rx.Match(part); if (!m.Success) continue;
                    var g0 = ln.Glyphs[first]; var g1 = ln.Glyphs[first + part.Length - 1];
                    var t = new PanelToken { Text = part, X0 = g0.X0, X1 = g1.X1, Y = (ln.Y0 + ln.Y1) / 2, Height = ln.Height, Hue = g0.Hue, AfterLetters = first > 0 && ln.Text.Substring(0, first).Contains("?") };
                    if (m.Groups[1].Success) { t.Kind = "percent"; t.Value = int.Parse(m.Groups[1].Value); }
                    else if (m.Groups[2].Success) { t.Kind = "fraction"; t.Value = int.Parse(m.Groups[2].Value); t.Of = int.Parse(m.Groups[3].Value); }
                    else if (m.Groups[4].Success) { t.Kind = "timer"; t.Value = int.Parse(m.Groups[4].Value) * 60 + int.Parse(m.Groups[5].Value); if (int.Parse(m.Groups[5].Value) > 59) continue; }
                    else { t.Kind = "number"; t.Value = long.Parse(m.Groups[6].Value); }
                    list.Add(t);
                }
            }
            return list;
        }

        public static int OtsuThreshold(byte[] v)
        {
            var hist = new int[256]; foreach (byte b in v) hist[b]++;
            double sum = 0; for (int i = 0; i < 256; i++) sum += i * (double)hist[i];
            double sumB = 0, best = -1; int wB = 0, t = 128;
            for (int i = 0; i < 256; i++)
            {
                wB += hist[i]; if (wB == 0) continue; int wF = v.Length - wB; if (wF == 0) break;
                sumB += i * (double)hist[i]; double mB = sumB / wB, mF = (sum - sumB) / wF, between = (double)wB * wF * (mB - mF) * (mB - mF);
                if (between > best) { best = between; t = i; }
            }
            return t;
        }

        // Several numbers in one picture for OCR: each number's own colour as black on white, one per line, scaled to a
        // common height (so one OCR call reads a frame's sample). Returns the picture and the line each number is on.
        public static Bitmap NumbersSheet(Bitmap src, List<DamageNumber> nums, int lineHeight)
        {
            int pad = 20, gap = lineHeight;
            int width = 0;
            foreach (var n in nums) width = Math.Max(width, (int)Math.Ceiling((n.X1 - n.X0 + 3) * (double)lineHeight / (n.Y1 - n.Y0 + 3)));
            var sheet = new Bitmap(width + pad * 2, pad * 2 + nums.Count * (lineHeight + gap), PixelFormat.Format24bppRgb);
            using (Graphics g = Graphics.FromImage(sheet))
            {
                g.Clear(Color.White);
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                for (int k = 0; k < nums.Count; k++)
                {
                    var n = nums[k];
                    var r = new Rectangle(n.X0 - 1, n.Y0 - 1, n.X1 - n.X0 + 3, n.Y1 - n.Y0 + 3);
                    if (n.Icon) r.Width = Math.Max(1, n.IconBox.Left - r.Left - 1);   // read the digits only
                    r.Intersect(new Rectangle(0, 0, src.Width, src.Height));
                    if (r.Width <= 0 || r.Height <= 0) continue;
                    using (var crop = src.Clone(r, PixelFormat.Format24bppRgb))
                    {
                        for (int y = 0; y < crop.Height; y++) for (int x = 0; x < crop.Width; x++)
                        { Color c = crop.GetPixel(x, y); crop.SetPixel(x, y, NumberColour(c.R, c.G, c.B) == n.Colour ? Color.Black : Color.White); }
                        int dw = (int)Math.Round(r.Width * (double)lineHeight / r.Height);
                        g.DrawImage(crop, new Rectangle(pad, pad + k * (lineHeight + gap), dw, lineHeight));
                    }
                }
            }
            return sheet;
        }

        // The context watcher's picture of a screen (plan 15): the whole frame squeezed to 48x27 grey, the same size for
        // every resolution and aspect, so screens can be matched against labelled examples.
        public const int ScreenW = 48, ScreenH = 27;
        public static byte[] ScreenThumb(Bitmap bmp)
        {
            using (var small = new Bitmap(ScreenW, ScreenH, PixelFormat.Format24bppRgb))
            {
                using (Graphics g = Graphics.FromImage(small)) { g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear; g.DrawImage(bmp, 0, 0, ScreenW, ScreenH); }
                var outp = new byte[ScreenW * ScreenH];
                BitmapData d = small.LockBits(new Rectangle(0, 0, ScreenW, ScreenH), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                try
                {
                    byte[] px = new byte[d.Stride * ScreenH]; Marshal.Copy(d.Scan0, px, 0, px.Length);
                    for (int y = 0; y < ScreenH; y++) for (int x = 0; x < ScreenW; x++) { int i = y * d.Stride + x * 3; outp[y * ScreenW + x] = (byte)((px[i] + px[i + 1] * 2 + px[i + 2]) / 4); }
                }
                finally { small.UnlockBits(d); }
                return outp;
            }
        }
        // A small copy of the frame (Width wide) for labelling screens.
        public static void SavePreview(Bitmap bmp, string path, int width)
        {
            int h = Math.Max(1, width * bmp.Height / Math.Max(1, bmp.Width));
            using (var small = new Bitmap(width, h, PixelFormat.Format24bppRgb))
            {
                using (Graphics g = Graphics.FromImage(small)) { g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic; g.DrawImage(bmp, 0, 0, width, h); }
                small.Save(path, ImageFormat.Png);
            }
        }
        // The nearest example: index and mean grey difference (0-255); -1 when there are none.
        // The k nearest labelled screens (indices, then distances), nearest first (context watcher vote).
        public static double[] NearestScreens(byte[] sig, List<byte[]> examples, int k)
        {
            var d = new double[examples.Count]; var idx = new int[examples.Count];
            for (int i = 0; i < examples.Count; i++) { d[i] = ThumbDiff(sig, examples[i]); idx[i] = i; }
            Array.Sort(d, idx);
            int n = Math.Min(k, examples.Count); var r = new double[n * 2];
            for (int i = 0; i < n; i++) { r[i] = idx[i]; r[n + i] = d[i]; }
            return r;
        }

        public static double[] NearestScreen(byte[] sig, List<byte[]> examples)
        {
            int best = -1; double bd = 255;
            for (int k = 0; k < examples.Count; k++) { double d = ThumbDiff(sig, examples[k]); if (d < bd) { bd = d; best = k; } }
            return new double[] { best, bd };
        }

        // A small grey picture of the whole frame (64 wide), to tell near-duplicate frames apart.
        public static byte[] Thumb(Bitmap bmp)
        {
            int tw = 64, th = Math.Max(1, 64 * bmp.Height / Math.Max(1, bmp.Width));
            using (var small = new Bitmap(tw, th, PixelFormat.Format24bppRgb))
            {
                using (Graphics g = Graphics.FromImage(small)) { g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear; g.DrawImage(bmp, 0, 0, tw, th); }
                var outp = new byte[tw * th];
                BitmapData d = small.LockBits(new Rectangle(0, 0, tw, th), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                try
                {
                    byte[] px = new byte[d.Stride * th]; Marshal.Copy(d.Scan0, px, 0, px.Length);
                    for (int y = 0; y < th; y++) for (int x = 0; x < tw; x++) { int i = y * d.Stride + x * 3; outp[y * tw + x] = (byte)((px[i] + px[i + 1] * 2 + px[i + 2]) / 4); }
                }
                finally { small.UnlockBits(d); }
                return outp;
            }
        }
        // Mean difference of two thumbs, 0-255 (0 = the same picture).
        public static double ThumbDiff(byte[] a, byte[] b)
        {
            if (a == null || b == null || a.Length != b.Length || a.Length == 0) return 255;
            long sum = 0; for (int i = 0; i < a.Length; i++) sum += Math.Abs(a[i] - b[i]);
            return (double)sum / a.Length;
        }

        // White shapes in a box: columns with white pixels, split where a column is empty. Each shape's box is
        // scaled into 16x16 cells (a cell is set when any white pixel falls in it).
        static List<Glyph> GlyphsIn(byte[] px, int stride, int w, int h, Rectangle box)
        {
            var list = new List<Glyph>();
            Func<int, int, bool> white = (cx, cy) => { int i = cy * stride + cx * 3; return IsWhite(px[i + 2], px[i + 1], px[i]); };
            int x = box.Left;
            while (x < box.Right)
            {
                bool any = false; for (int y = box.Top; y < box.Bottom && !any; y++) if (white(x, y)) any = true;
                if (!any) { x++; continue; }
                int g0 = x;
                while (x < box.Right) { bool a = false; for (int y = box.Top; y < box.Bottom && !a; y++) if (white(x, y)) a = true; if (!a) break; x++; }
                int g1 = x - 1, y0 = box.Bottom, y1 = box.Top - 1;
                for (int yy = box.Top; yy < box.Bottom; yy++) for (int xx = g0; xx <= g1; xx++) if (white(xx, yy)) { if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
                if (y1 < y0) continue;
                var bits = new char[256];
                for (int k = 0; k < 256; k++) bits[k] = '0';
                int gw = g1 - g0 + 1, gh = y1 - y0 + 1;
                for (int yy = y0; yy <= y1; yy++) for (int xx = g0; xx <= g1; xx++)
                    if (white(xx, yy)) { int cx = (xx - g0) * 16 / gw, cy = (yy - y0) * 16 / gh; bits[cy * 16 + cx] = '1'; }
                list.Add(new Glyph { X0 = g0, X1 = g1, Y0 = y0, Y1 = y1, Bits = new string(bits) });
            }
            return list;
        }

        // A crop of the frame turned into black text on white (only white text kept), scaled up for OCR.
        public static Bitmap WhiteTextImage(Bitmap src, Rectangle r, int scale) { return WhiteTextImage(src, r, scale, null); }
        // blank: boxes (frame pixels) left out, e.g. the status icons so only their stack numbers are read.
        public static Bitmap WhiteTextImage(Bitmap src, Rectangle r, int scale, Rectangle[] blank)
        {
            r.Intersect(new Rectangle(0, 0, src.Width, src.Height));
            if (r.Width <= 0 || r.Height <= 0) return null;
            var crop = src.Clone(r, PixelFormat.Format24bppRgb);
            for (int y = 0; y < crop.Height; y++)
                for (int x = 0; x < crop.Width; x++)
                {
                    bool skip = false;
                    if (blank != null) foreach (var bb in blank) if (bb.Contains(x + r.X, y + r.Y)) { skip = true; break; }
                    Color c = crop.GetPixel(x, y);
                    crop.SetPixel(x, y, !skip && IsWhite(c.R, c.G, c.B) ? Color.Black : Color.White);
                }
            int pad = 20;
            var big = new Bitmap(r.Width * scale + pad * 2, r.Height * scale + pad * 2, PixelFormat.Format24bppRgb);
            using (Graphics g = Graphics.FromImage(big))
            {
                g.Clear(Color.White);
                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                g.DrawImage(crop, new Rectangle(pad, pad, r.Width * scale, r.Height * scale));
            }
            crop.Dispose();
            return big;
        }

        // Saves a small piece of the frame (a status icon, for the trainer's review list) as PNG.
        public static void SaveCrop(Bitmap src, Rectangle r, string path)
        {
            r.Intersect(new Rectangle(0, 0, src.Width, src.Height));
            if (r.Width <= 0 || r.Height <= 0) return;
            using (var crop = src.Clone(r, PixelFormat.Format24bppRgb)) crop.Save(path, ImageFormat.Png);
        }

        // How busy the background around a box is (OCR audit, owner 2026-11-22): the spread of grey levels in a ring
        // a few pixels wide around it. Low on a plain menu panel, high over the 3D scene.
        public static double BoxBackground(Bitmap bmp, int x, int y, int w, int h, int ring)
        {
            double sum = 0, sum2 = 0; int n = 0;
            int x0 = Math.Max(0, x - ring), y0 = Math.Max(0, y - ring), x1 = Math.Min(bmp.Width - 1, x + w + ring), y1 = Math.Min(bmp.Height - 1, y + h + ring);
            for (int yy = y0; yy <= y1; yy += 2)
                for (int xx = x0; xx <= x1; xx += 2)
                {
                    if (xx >= x && xx < x + w && yy >= y && yy < y + h) continue;
                    Color c = bmp.GetPixel(xx, yy);
                    double g = 0.299 * c.R + 0.587 * c.G + 0.114 * c.B;
                    sum += g; sum2 += g * g; n++;
                }
            if (n < 2) return 0;
            double m = sum / n;
            return Math.Sqrt(Math.Max(0, sum2 / n - m * m));
        }

        // The box of bright pixels (text or an icon on a dark menu panel) inside an area, as {x, y, w, h, count}, or
        // null when fewer than 'min' are found (layout reader, plan 16). Bright = the strongest channel at or over 'level'.
        public static int[] BrightBox(Bitmap bmp, int x0, int y0, int x1, int y1, int level, int min)
        {
            x0 = Math.Max(0, x0); y0 = Math.Max(0, y0); x1 = Math.Min(bmp.Width - 1, x1); y1 = Math.Min(bmp.Height - 1, y1);
            int a = int.MaxValue, b = -1, c = int.MaxValue, d = -1, n = 0;
            for (int y = y0; y <= y1; y++)
                for (int x = x0; x <= x1; x++)
                {
                    Color p = bmp.GetPixel(x, y);
                    if (Math.Max(p.R, Math.Max(p.G, p.B)) < level) continue;
                    n++; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y;
                }
            if (n < Math.Max(1, min)) return null;
            return new int[] { a, c, b - a + 1, d - c + 1, n };
        }

        // Whether a column with no bright pixel lies between x0 and x1 in a band (an icon and the count beside it are
        // two shapes with a gap; one icon is a single shape).
        public static bool BrightGap(Bitmap bmp, int x0, int y0, int x1, int y1, int level)
        {
            x0 = Math.Max(0, x0); y0 = Math.Max(0, y0); x1 = Math.Min(bmp.Width - 1, x1); y1 = Math.Min(bmp.Height - 1, y1);
            for (int x = x0; x <= x1; x++)
            {
                bool any = false;
                for (int y = y0; y <= y1 && !any; y++) { Color p = bmp.GetPixel(x, y); any = Math.Max(p.R, Math.Max(p.G, p.B)) >= level; }
                if (!any) return true;
            }
            return false;
        }

        // Edit distance between two strings (letters added, removed or changed), ignoring case.
        public static int EditDistance(string a, string b)
        {
            a = (a ?? "").ToLowerInvariant(); b = (b ?? "").ToLowerInvariant();
            var d = new int[b.Length + 1];
            for (int j = 0; j <= b.Length; j++) d[j] = j;
            for (int i = 1; i <= a.Length; i++)
            {
                int prev = d[0]; d[0] = i;
                for (int j = 1; j <= b.Length; j++)
                {
                    int cur = d[j];
                    d[j] = Math.Min(Math.Min(d[j] + 1, d[j - 1] + 1), prev + (a[i - 1] == b[j - 1] ? 0 : 1));
                    prev = cur;
                }
            }
            return d[b.Length];
        }

        // The name in the list nearest to what OCR read, with a score from 0 to 1 (1 = the same letters). OCR on the
        // plate mixes up a few letters ("kleev; Gupner" for Heavy Gunner); spaces and marks are ignored.
        public static string BestName(string read, string[] names, out double score)
        {
            score = 0; string best = null;
            string clean = new string((read ?? "").Where(char.IsLetter).ToArray());
            if (clean.Length < 3) return null;
            foreach (var n in names)
            {
                string nc = new string(n.Where(char.IsLetter).ToArray());
                if (Math.Abs(nc.Length - clean.Length) > Math.Max(3, nc.Length / 2)) continue;
                double sc = 1.0 - (double)EditDistance(clean, nc) / Math.Max(clean.Length, nc.Length);
                if (sc > score) { score = sc; best = n; }
            }
            return best;
        }

        // Matches each glyph to the nearest template (label -> 16x16 bit strings). Wide/narrow shapes are told
        // apart by their width over height as well, since a 1 and an I scale to the same 16x16 picture.
        public static void MatchGlyphs(List<Glyph> glyphs, Dictionary<string, List<string>> templates, int maxDistance)
        {
            foreach (var g in glyphs)
            {
                string best = null; int bestD = int.MaxValue;
                foreach (var kv in templates)
                    foreach (var t in kv.Value)
                    {
                        if (t.Length != 256) continue;
                        // (stops counting once this template is already no closer than the best: same answer, less work)
                        int d = 0; for (int k = 0; k < 256 && d < bestD; k++) if (t[k] != g.Bits[k]) d++;
                        if (d < bestD) { bestD = d; best = kv.Key; }
                    }
                g.Distance = bestD;
                g.Label = bestD <= maxDistance ? best : null;
            }
        }
    }
    // (s59) Portau, the Fornax casino's card game: the board and both hands, read off one frame. Both hands are face
    // up in the game, so this only reads what the player can already see. Places are measured on the screen's height
    // from its middle, as the game draws the table; they were taken on a wide screen, and other shapes are unverified.
    public class PortauCard
    {
        public string Rank = "?";   // A, 2..10, J, Q, K, JK (a Joker), or ? when it could not be read
        public int X, Y, W, H;      // the card's box
        public int Distance;        // how far its shape was from the nearest taught one
    }

    public class PortauReading
    {
        public string[] Board = new string[13];   // per slot: "" empty, "card", "joker"
        public List<PortauCard> Mine = new List<PortauCard>();
        public List<PortauCard> Theirs = new List<PortauCard>();
    }

    public static class Portau
    {
        class Blob { public int X0, Y0, X1, Y1, N, Kind; public string Bits; }

        static readonly List<string> numLabels = new List<string>(), numBits = new List<string>();
        static readonly List<string> faceLabels = new List<string>(), faceBits = new List<string>();
        static readonly List<string> rankLabels = new List<string>(), rankBits = new List<string>();

        // The taught shapes (helper\portau-glyphs.json): the big number in a card's middle (A..9, 10, and its 0) and
        // the letter in a picture card's corner (J, Q, K), each 16x16 bits.
        public static void SetGlyphs(string[] labels, string[] bits, string[] kinds)
        {
            numLabels.Clear(); numBits.Clear(); faceLabels.Clear(); faceBits.Clear(); rankLabels.Clear(); rankBits.Clear();
            for (int i = 0; i < labels.Length && i < bits.Length && i < kinds.Length; i++)
            {
                if (bits[i] == null || bits[i].Length != 256) continue;
                if (kinds[i] == "face") { faceLabels.Add(labels[i]); faceBits.Add(bits[i]); }
                else if (kinds[i] == "rank") { rankLabels.Add(labels[i]); rankBits.Add(bits[i]); }
                else { numLabels.Add(labels[i]); numBits.Add(bits[i]); }
            }
        }
        public static int GlyphCount { get { return numBits.Count + faceBits.Count + rankBits.Count; } }

        static byte[] px; static int W, H, S;

        static bool White(int x, int y)
        {
            if (x < 0 || y < 0 || x >= W || y >= H) return false;
            int i = y * S + x * 3, b = px[i], g = px[i + 1], r = px[i + 2];
            int mn = Math.Min(r, Math.Min(g, b)), mx = Math.Max(r, Math.Max(g, b));
            return mn > 165 && mx - mn < 60;
        }
        // Ink on a card: 1 red, 2 cyan, 3 dark, 0 none.
        static int Ink(int x, int y)
        {
            int i = y * S + x * 3, b = px[i], g = px[i + 1], r = px[i + 2];
            if (r > 140 && r - g > 55 && r - b > 40) return 1;
            if (b > 120 && b - r > 45 && g > 90) return 2;
            if (Math.Max(r, Math.Max(g, b)) < 95) return 3;
            return 0;
        }
        static bool Gold(int x, int y)
        {
            int i = y * S + x * 3, b = px[i], g = px[i + 1], r = px[i + 2];
            return r > 150 && g > 120 && r - b > 70 && g - b > 45;
        }
        static int Dist(string a, string b) { int d = 0; for (int i = 0; i < 256; i++) if (a[i] != b[i]) d++; return d; }

        public static PortauReading Read(Bitmap bmp)
        {
            var d = bmp.LockBits(new Rectangle(0, 0, bmp.Width, bmp.Height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
            W = bmp.Width; H = bmp.Height; S = d.Stride;
            px = new byte[S * H]; Marshal.Copy(d.Scan0, px, 0, px.Length); bmp.UnlockBits(d);
            var rd = new PortauReading();
            double h = H; int cx = W / 2;
            // The board: 13 slots in a row, each filled when card face covers it; a Joker has no red or cyan on it.
            for (int i = 0; i < 13; i++)
            {
                int sx = (int)(cx + (i - 6) * 0.1254 * h), sy = (int)(0.485 * h);
                int x0 = sx - (int)(0.042 * h), x1 = sx + (int)(0.042 * h), y0 = sy - (int)(0.058 * h), y1 = sy + (int)(0.058 * h);
                int n = 0, w = 0, colour = 0;
                for (int y = y0; y < y1; y += 2) for (int x = x0; x < x1; x += 2)
                {
                    if (x < 6 || y < 0 || x >= W - 6 || y >= H) continue;
                    n++; if (White(x, y)) w++;
                    int k = Ink(x, y);
                    if ((k == 1 || k == 2) && White(x - 6, y) && White(x + 6, y)) colour++;
                }
                rd.Board[i] = n == 0 || (double)w / n < 0.30 ? "" : "card";
                if (rd.Board[i] == "") continue;
                // A Joker on A..10: only a Joker there has picture art, so its face is about half white against three quarters
                // and more for a number card (recorded games 11, 13 and 16: 0.40-0.60 against 0.70-0.90). The corner letters
                // missed a Joker just placed (game 15 of 2026-12-11). J, Q and K are picture cards too, so they keep them.
                if (i <= 9) { rd.Board[i] = (double)w / n < 0.64 ? "joker" : "card"; continue; }
                // (s59) A Joker: JOKER spelled down its corner, as in the hands (its colour was no guide: a Joker's art
                // has blue in it, and a real card's ink can look grey). Found from the card's top-left corner.
                int ctop = -1, cleft = -1;
                for (int y = sy - (int)(0.09 * h); y < sy && ctop < 0; y++)
                {
                    int nn = 0, ww = 0;
                    for (int x = sx - (int)(0.03 * h); x < sx + (int)(0.03 * h); x += 2) { nn++; if (White(x, y)) ww++; }
                    if (nn > 0 && ww >= nn * 0.6) ctop = y;
                }
                for (int x = sx - (int)(0.07 * h); x < sx && ctop >= 0 && cleft < 0; x++)
                {
                    int nn = 0, ww = 0;
                    for (int y = ctop + 4; y < ctop + (int)(0.1 * h); y += 2) { nn++; if (White(x, y)) ww++; }
                    if (nn > 0 && ww >= nn * 0.6) cleft = x;
                }
                if (cleft < 0) continue;
                var rb = RankBits(cleft, ctop, (int)(0.1 * h), (int)(0.14 * h));
                // (2026-12-20, the coach review) A Jack's J is cyan or red, a Joker's grey: by its colour first when the
                // corner is a J (a Jack on J counted JOKER's runs in its picture and read as a Joker at the casino's
                // orange table), the runs when the colour does not say. Only when the corner is a J: there the corner
                // search landed on the gold of the J, Q and K pictures (nearest a 4 or a 5 at 46-67), whose art counted
                // as JOKER's letters. The log names every Joker played, and the helper takes its word for the board.
                if (rb == null) continue;
                int bd; string bl = NearestRank(rb, out bd);
                if ((bl != "J" && bl != "JK") || bd > CornerMax) continue;
                int bInk = JackOrJoker();
                if (bInk > 0 || (bInk == 0 && rb[256] - '0' >= 2)) rd.Board[i] = "joker";
            }
            rd.Theirs = Hand(0.17 * h, 0.37 * h, 0.098 * h, 0.97, 2, false);
            rd.Mine = Hand(0.63 * h, 0.97 * h, 0.155 * h, 1.27, 3, true);
            px = null;
            return rd;
        }

        // A hand: runs of card face along the band, cut into cards of the known width (the player's own overlap).
        // (s59) Short runs are joined before any is dropped: a Joker's or a picture card's art breaks its face into
        // short runs, and dropping those first lost the card (the owner's game of 2026-12-11: The House's Jokers).
        static List<PortauCard> Hand(double y0, double y1, double cardW, double shape, int jokerRuns, bool own)
        {
            var list = new List<PortauCard>();
            int ya = (int)y0, yb = Math.Min(H - 1, (int)y1), xa = Math.Max(0, (int)(W / 2 - 0.55 * H)), xb = Math.Min(W, (int)(W / 2 + 0.55 * H));
            var cov = new int[W];
            for (int x = xa; x < xb; x++) { int c = 0; for (int y = ya; y < yb; y += 3) if (White(x, y)) c++; cov[x] = c; }
            int edge = Math.Max(2, (yb - ya) / 3 / 8), need = edge;
            // (2026-12-20, the coach review) Cards are told apart where a column has under 45% of what the band's
            // well-covered columns have (the 90th centile), not only under an eighth of the band: at the casino's own
            // table the bright metal between another player's spaced cards passed the eighth (9-16 against 29-43 on the
            // cards), so the four cards made one run, cut into five boxes that each straddled two cards. Each card's
            // edges are then found with the eighth as before (the corner rank sits right at the edge).
            var sorted = new List<int>();
            for (int x = xa; x < xb; x++) if (cov[x] > 0) sorted.Add(cov[x]);
            if (sorted.Count > 0) { sorted.Sort(); need = Math.Max(need, (int)(sorted[(int)(sorted.Count * 0.9)] * 0.45)); }
            var runs = new List<int[]>();
            int s = -1;
            for (int x = xa; x <= xb; x++)
            {
                bool on = x < xb && cov[x] >= need;
                if (on && s < 0) s = x;
                if (!on && s >= 0) { runs.Add(new[] { s, x }); s = -1; }
            }
            // A sliver under a tenth of a card is a glint on the table, not card face (one bridged two gaps and joined
            // three spaced cards).
            runs.RemoveAll(r => r[1] - r[0] < cardW * 0.1);
            var merged = new List<int[]>();
            foreach (var r in runs) { if (merged.Count > 0 && r[0] - merged[merged.Count - 1][1] < cardW * 0.35) merged[merged.Count - 1][1] = r[1]; else merged.Add(new[] { r[0], r[1] }); }
            merged.RemoveAll(r => r[1] - r[0] < cardW * 0.45);
            for (int i = 0; i < merged.Count; i++)
            {
                // At most a tenth of a card each way: further, two spaced cards grew over the metal between them until
                // they touched, and were joined again.
                int lo = Math.Max(i > 0 ? merged[i - 1][1] : xa, merged[i][0] - (int)(cardW * 0.1)), hi = Math.Min(i + 1 < merged.Count ? merged[i + 1][0] : xb, merged[i][1] + (int)(cardW * 0.1));
                while (merged[i][0] - 1 > lo && cov[merged[i][0] - 1] >= edge) merged[i][0]--;
                while (merged[i][1] < hi && cov[merged[i][1]] >= edge) merged[i][1]++;
            }
            foreach (var run in merged)
            {
                int len = run[1] - run[0];
                int n = Math.Max(1, (int)Math.Round((len - cardW) / (cardW * 0.98)) + 1);
                double step = n > 1 ? (len - cardW) / (n - 1) : 0;
                for (int i = 0; i < n; i++) { var c = Card((int)(run[0] + i * step), ya, yb, cardW, shape, jokerRuns, own); if (c != null) list.Add(c); }
            }
            return list;
        }

        static PortauCard Card(int left, int ya, int yb, double cardW, double shape, int jokerRuns, bool own)
        {
            // (s59) Its top: the first rows mostly card face across its width (its white border and corner); its height
            // from its width, the cards' shape. One column's first ink cut The House's cards to half their height.
            int xs = left + (int)(cardW * 0.08), xe = left + (int)(cardW * 0.92), top = -1, run = 0;
            for (int y = ya; y < yb && top < 0; y++)
            {
                int n = 0, w = 0;
                for (int x = xs; x < xe; x += 3) { n++; if (White(x, y)) w++; }
                if (n > 0 && w >= n * 0.4) { if (++run >= cardW * 0.08) top = y - run + 1; } else run = 0;
            }
            if (top < 0) return null;
            int ch = Math.Min(H - 1, top + (int)(cardW * shape)) - top;
            if (ch < cardW * 0.5) return null;
            var card = new PortauCard { X = left, Y = top, W = (int)cardW, H = ch };
            // The big number in its middle (a number card's; a picture card has none).
            var box = new Rectangle(left, top, (int)cardW, ch);
            int bd = 999; string bl = null;
            foreach (var k in Blobs(box, (int)(ch * 0.16), (int)(ch * 0.5), 0.45))
            {
                if (k.Kind == 3) continue;
                double kx = (k.X0 + k.X1) / 2.0 - left, ky = (k.Y0 + k.Y1) / 2.0 - top;
                if (kx < cardW * 0.2 || kx > cardW * 0.8 || ky < ch * 0.15 || ky > ch * 0.75) continue;
                for (int t = 0; t < numBits.Count; t++) { int dd = Dist(numBits[t], k.Bits); if (dd < bd) { bd = dd; bl = numLabels[t]; } }
            }
            string middle = bl != null && bd <= MiddleMax ? (bl == "0" ? "10" : bl) : null;
            // A clear middle number wins: only a number card has one, and it was never wrong within MiddleMax (the corner
            // was: a 10 whose corner read as a Q at 29).
            if (middle != null) { card.Rank = middle; card.Distance = bd; return card; }
            // (s59) The rank in its corner, matched with the taught ones (any card, either hand).
            var rb = RankBits(left, top, (int)cardW, ch);
            int ink = rb == null ? 0 : JackOrJoker();
            if (rb != null && rankBits.Count > 0)
            {
                int rd, next; string rl = NearestRank(rb, out rd, out next, !own);
                // (2026-12-20, the coach review) A corner is taken only when it is near a taught one and clearly nearer than
                // any other rank; else the middle number; else "?" (a wrong card misleads the advice, "?" does not).
                if (rl != null && rd <= CornerMax && next - rd >= CornerMargin)
                {
                    // A J-shaped corner: a Jack's J is cyan or red, a Joker's grey (JackOrJoker); when the colour does not
                    // say, (s60) a red J is a Jack whatever runs under it (JOKER is printed in navy, never red), and a
                    // J with JOKER's other letters running down under it is a Joker.
                    if (rl == "J" || rl == "JK") rl = ink > 0 ? "JK" : ink < 0 ? "J" : RedCorner(left, top, (int)cardW, ch) ? "J" : rb[256] - '0' >= jokerRuns ? "JK" : "J";
                    card.Rank = rl; card.Distance = rd; return card;
                }
            }
            if (middle != null) { card.Rank = middle; card.Distance = bd; }
            return card;
        }

        // (2026-12-20, the coach review) The cut-offs, from 92 cards in the owner's frames at the casino's own table (made
        // into made-up checks; no frame is kept). The corner match was taken up to 70 of 256 bits: right reads there were
        // 0-32 apart, but so were wrong ones whose next rank was 0-5 further (7 at 25 beside J at 25, K at 30 beside 6 at
        // 31), and every wrong read beyond 32 was wrong. So a corner within 32 whose next other rank is at least 8
        // further; a J and a Joker are one shape there (the colour tells them apart), and in the own hand a 10's corner is
        // not taken at all (it reads near a Joker's J; a 10 there always showed its middle number, which is read first).
        // The middle number was right at 10-36 every time and wrong from 39 (a 2 read as 7 at 47-52): taken up to 36.
        public static int CornerMax = 32, CornerMargin = 8, MiddleMax = 36;

        // The last corner rank's own ink (RankBits), and whether it is a Jack's or a Joker's: 1 a Joker (grey), -1 a Jack
        // (cyan or red), 0 when the colour does not say. Measured at the casino's orange table: a Jack's J green 54-61 over
        // red (cyan), a red Jack's red 86 over green; a Joker's J red 26-30 over green at a hue of 27-34 degrees (grey
        // letters warmed by the light). Elsewhere (the navy letters of the tables the shapes were taught at) it says
        // nothing, and the letter runs decide as before.
        static long glyphR, glyphG, glyphB, glyphN;
        static int JackOrJoker()
        {
            if (glyphN < 6) return 0;
            int r = (int)(glyphR / glyphN), g = (int)(glyphG / glyphN), b = (int)(glyphB / glyphN);
            if (g - r >= 25) return -1;
            if (r - g >= 55) return -1;
            if (r - g >= 12 && r > b && r - b > 0)
            {
                double hue = 60.0 * (g - b) / (r - b);
                if (hue >= 22) return 1;
            }
            return 0;
        }

        // (s60) Whether the ink in a card's corner (its rank) is red: the mean of its darker pixels has red at least 8
        // above green. A red Jack's J measured +10 to +80 (the opponent's hand is dimmer), a Joker's navy letters +2
        // or less, in the games of 2026-12-11.
        static bool RedCorner(int left, int top, int w, int h)
        {
            int x0 = left + (int)(0.04 * w), x1 = left + (int)(0.30 * w), y0 = top + (int)(0.02 * h), y1 = top + (int)(0.20 * h);
            long n = 0, r = 0, g = 0;
            for (int y = Math.Max(0, y0); y < Math.Min(H, y1); y++)
                for (int x = Math.Max(0, x0); x < Math.Min(W, x1); x++)
                {
                    int i = y * S + x * 3, bb = px[i], gg = px[i + 1], rr = px[i + 2];
                    if (rr + gg + bb < 450) { n++; r += rr; g += gg; }
                }
            return n > 0 && (r - g) >= 8 * n;
        }

        // The taught corner rank nearest these bits (null when none is taught), and how many bits differ.
        static string NearestRank(string rb, out int dist)
        {
            int next; return NearestRank(rb, out dist, out next, true);
        }
        // (2026-12-20) Also how far the nearest other rank is (a J and a Joker count as one: their corner is the same J).
        // tenOk false: a 10 is left out (the own hand, whose 10s are read by their middle number first).
        static string NearestRank(string rb, out int dist, out int next, bool tenOk)
        {
            var best = new Dictionary<string, int>();
            for (int t = 0; t < rankBits.Count; t++)
            {
                string l = rankLabels[t] == "JK" ? "J" : rankLabels[t];
                if (l == "10" && !tenOk) continue;
                int dd = Dist(rankBits[t], rb), was;
                if (!best.TryGetValue(l, out was) || dd < was) best[l] = dd;
            }
            dist = 999; next = 999; string label = null;
            foreach (var kv in best)
            {
                if (kv.Value < dist) { next = dist; dist = kv.Value; label = kv.Key; }
                else if (kv.Value < next) next = kv.Value;
            }
            return label;
        }

        // (s59) The rank in a card's corner ("4", "10", "K", or the J of JOKER): the top ink shapes there, side by side,
        // scaled by their larger side into 16x16 bits, so a small card's rank looks like a big card's; then, as a 257th
        // character, how many letter-sized runs of ink lie under it, down to half the card (JOKER's O, K, E, R; any
        // other card has one suit mark there, then white or art).
        static string RankBits(int left, int top, int w, int ch)
        {
            int ax = left + (int)(w * 0.03), ay = top + (int)(ch * 0.01), aw = (int)(w * 0.32), ah = (int)(ch * 0.30);
            if (ax < 0 || ay < 0 || ax + aw > W || ay + ah > H || aw < 4 || ah < 4) return null;
            var ink = new bool[aw * ah];
            for (int y = 0; y < ah; y++) for (int x = 0; x < aw; x++) ink[y * aw + x] = Inky(ax + x, ay + y);
            var lab = new int[aw * ah]; var boxes = new List<int[]>(); var st = new Stack<int>();
            for (int p = 0; p < aw * ah; p++)
            {
                if (!ink[p] || lab[p] != 0) continue;
                int id = boxes.Count + 1, x0 = aw, y0 = ah, x1 = -1, y1 = -1, n = 0; lab[p] = id; st.Push(p);
                while (st.Count > 0)
                {
                    int q = st.Pop(), qx = q % aw, qy = q / aw; n++;
                    if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
                    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = qx + dx, ny = qy + dy; if (nx < 0 || ny < 0 || nx >= aw || ny >= ah) continue;
                        int nn = ny * aw + nx; if (!ink[nn] || lab[nn] != 0) continue; lab[nn] = id; st.Push(nn);
                    }
                }
                boxes.Add(new[] { x0, y0, x1, y1, n, id });
            }
            int minH = Math.Max(3, (int)(ch * 0.045));
            int[] first = null;
            foreach (var bx in boxes)
            {
                int bh = bx[3] - bx[1] + 1, bw = bx[2] - bx[0] + 1;
                if (bh < minH || bh > ah * 0.8 || bw > aw * 0.8 || bx[4] < 6) continue;   // too small, or the card's edge
                if (bx[0] == 0 && bh > ah * 0.5) continue;
                if (first == null || bx[1] < first[1]) first = bx;
            }
            if (first == null) return null;
            int ux0 = first[0], uy0 = first[1], ux1 = first[2], uy1 = first[3]; var ids = new List<int> { first[5] };
            int mid = (first[1] + first[3]) / 2;
            foreach (var bx in boxes)
            {
                if (bx == first || bx[4] < 6) continue;
                int bh = bx[3] - bx[1] + 1;
                if (bh < minH || bh > ah * 0.8) continue;
                if (bx[1] <= mid && bx[3] >= mid && bx[0] - ux1 < (uy1 - uy0)) { ids.Add(bx[5]); ux0 = Math.Min(ux0, bx[0]); uy0 = Math.Min(uy0, bx[1]); ux1 = Math.Max(ux1, bx[2]); uy1 = Math.Max(uy1, bx[3]); }
            }
            int sw = ux1 - ux0 + 1, sh = uy1 - uy0 + 1, side = Math.Max(sw, sh);
            double ox = (side - sw) / 2.0, oy = (side - sh) / 2.0;
            var bits = new char[257]; for (int i = 0; i < 256; i++) bits[i] = '0';
            for (int y = uy0; y <= uy1; y++) for (int x = ux0; x <= ux1; x++)
            {
                int l = lab[y * aw + x]; if (l == 0 || !ids.Contains(l)) continue;
                int bx2 = (int)((x - ux0 + ox) * 16.0 / side), by2 = (int)((y - uy0 + oy) * 16.0 / side);
                bits[Math.Min(15, by2) * 16 + Math.Min(15, bx2)] = '1';
            }
            glyphR = glyphG = glyphB = glyphN = 0;
            for (int y = uy0; y <= uy1; y++) for (int x = ux0; x <= ux1; x++)
            {
                int l = lab[y * aw + x]; if (l == 0 || !ids.Contains(l)) continue;
                int pi = (ay + y) * S + (ax + x) * 3; glyphB += px[pi]; glyphG += px[pi + 1]; glyphR += px[pi + 2]; glyphN++;
            }
            int sx0 = ax + ux0, sx1 = ax + ux1, sy0 = ay + uy1 + 2, sy1 = Math.Min(H, top + ch / 2), segs = 0, segLen = 0, rh = uy1 - uy0 + 1;
            for (int y = sy0; y < sy1; y++)
            {
                bool any = false;
                for (int x = Math.Max(0, sx0); x <= sx1 && x < W && !any; x++) any = Inky(x, y);
                if (any) segLen++;
                if ((!any || y + 1 >= sy1) && segLen > 0) { if (segLen >= rh * 0.3 && segLen <= rh * 1.6) segs++; segLen = 0; }
            }
            bits[256] = (char)('0' + Math.Min(9, segs));
            return new string(bits);
        }

        // Ink on a card's face for the corner: darker or more coloured than the face, but not the black table.
        static bool Inky(int x, int y)
        {
            int i = y * S + x * 3, b = px[i], g = px[i + 1], r = px[i + 2];
            int mn = Math.Min(r, Math.Min(g, b)), mx = Math.Max(r, Math.Max(g, b));
            return (mn < 150 || mx - mn > 70) && mx >= 70;
        }
        // Ink shapes on card face in an area: joined pixels of one ink, kept when card face rings them (so the table
        // and the slots' art are left out), each as 16x16 bits scaled by its larger side.
        static List<Blob> Blobs(Rectangle area, int minH, int maxH, double ringWhite)
        {
            area.Intersect(new Rectangle(0, 0, W, H));
            var list = new List<Blob>();
            int aw = area.Width, ah = area.Height;
            if (aw <= 0 || ah <= 0) return list;
            var white = new bool[aw * ah]; var kind = new byte[aw * ah];
            for (int y = 0; y < ah; y++) for (int x = 0; x < aw; x++) { white[y * aw + x] = White(area.X + x, area.Y + y); kind[y * aw + x] = (byte)Ink(area.X + x, area.Y + y); }
            int reach = Math.Max(4, maxH / 2);
            var onCard = new bool[aw * ah];
            var leftOk = new bool[aw];
            for (int y = 0; y < ah; y++)
            {
                int last = -100000;
                for (int x = 0; x < aw; x++) { if (white[y * aw + x]) last = x; leftOk[x] = x - last <= reach; }
                last = 100000;
                for (int x = aw - 1; x >= 0; x--) { if (white[y * aw + x]) last = x; onCard[y * aw + x] = leftOk[x] && last - x <= reach; }
            }
            var seen = new bool[aw * ah];
            var stack = new Stack<int>(); var pixels = new List<int>();
            for (int p = 0; p < aw * ah; p++)
            {
                if (seen[p] || kind[p] == 0 || !onCard[p]) continue;
                int k = kind[p];
                pixels.Clear(); stack.Push(p); seen[p] = true;
                int x0 = int.MaxValue, y0 = int.MaxValue, x1 = -1, y1 = -1;
                while (stack.Count > 0)
                {
                    int q = stack.Pop(); pixels.Add(q);
                    int qx = q % aw, qy = q / aw;
                    if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy;
                    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++)
                    {
                        int nx = qx + dx, ny = qy + dy;
                        if (nx < 0 || ny < 0 || nx >= aw || ny >= ah) continue;
                        int nn = ny * aw + nx;
                        if (seen[nn] || kind[nn] != k || !onCard[nn]) continue;
                        seen[nn] = true; stack.Push(nn);
                    }
                }
                int bh = y1 - y0 + 1, bw = x1 - x0 + 1;
                if (bh < minH || bh > maxH || bw > maxH * 2 || pixels.Count < 6) continue;
                int m = Math.Max(2, bh / 4), ring = 0, rw = 0;
                for (int yy = y0 - m; yy <= y1 + m; yy++) for (int xx = x0 - m; xx <= x1 + m; xx++)
                {
                    if (yy >= y0 - 1 && yy <= y1 + 1 && xx >= x0 - 1 && xx <= x1 + 1) continue;
                    if (xx < 0 || yy < 0 || xx >= aw || yy >= ah) continue;
                    if (((yy - y0) + (xx - x0)) % 2 != 0) continue;
                    ring++; if (white[yy * aw + xx]) rw++;
                }
                if (ring == 0 || rw < ring * ringWhite) continue;
                int side = Math.Max(bw, bh);
                var bits = new char[256]; for (int i = 0; i < 256; i++) bits[i] = '0';
                double ox = (side - bw) / 2.0, oy = (side - bh) / 2.0;
                foreach (int q in pixels)
                {
                    int bx = (int)((q % aw - x0 + ox) * 16.0 / side), by = (int)((q / aw - y0 + oy) * 16.0 / side);
                    if (bx > 15) bx = 15; if (by > 15) by = 15;
                    bits[by * 16 + bx] = '1';
                }
                list.Add(new Blob { X0 = x0 + area.X, Y0 = y0 + area.Y, X1 = x1 + area.X, Y1 = y1 + area.Y, N = pixels.Count, Kind = k, Bits = new string(bits) });
            }
            return list;
        }
    }
    // (2026-12-13, the owner's ask: Heimdall listens for a Fornax vault Joker's chime, then looks for it and shows its
    // code) What the PC plays, heard as Windows shares it with any recorder (WASAPI loopback of the default output):
    // the game's own sound is never touched, and nothing is kept, only when the chime was last heard. The chime is a
    // bell chord, G C E G (1578, 2106, 2652, 3156 Hz), in several variations behind the music; the owner's recordings
    // put it 18-36 dB above the sound beside it within a few metres, and away from a Joker never 3 notes over 15 dB.
    // Measured against the sound around it, so a quiet game hears it as well as a loud one.
    public static class Chime
    {
        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorCo { }
        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IMMDeviceEnumerator { int EnumAudioEndpoints(int a, int b, out IntPtr c); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }
        [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IMMDevice { int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
        [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IAudioClient { int Initialize(int share, int flags, long dur, long per, IntPtr fmt, IntPtr guid); int GetBufferSize(out uint n); int GetStreamLatency(out long l); int GetCurrentPadding(out uint p); int IsFormatSupported(int s, IntPtr f, out IntPtr c); int GetMixFormat(out IntPtr f); int GetDevicePeriod(out long a, out long b); int Start(); int Stop(); int Reset(); int SetEventHandle(IntPtr h); int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
        [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        interface IAudioCaptureClient { int GetBuffer(out IntPtr d, out uint n, out uint flags, out ulong pos, out ulong qpc); int ReleaseBuffer(uint n); int GetNextPacketSize(out uint n); }

        public static readonly double[] Notes = { 1578, 2106, 2652, 3156 };
        static readonly double[] Beside = { 1400, 1850, 2380, 2900, 3400 };
        public static double NoteDb = 8, ChordDb = 15;   // each note over the sound beside it, and the chord's mean
        static volatile bool run;
        static System.Threading.Thread thread;
        static readonly object gate = new object();
        static readonly List<long> hits = new List<long>();
        public static string Error = "";
        public static double LastDb;
        public static bool Running { get { return run; } }

        public static void Start()
        {
            if (run) return;
            run = true; Error = "";
            thread = new System.Threading.Thread(Loop) { IsBackground = true, Name = "Pantheon chime" };
            thread.SetApartmentState(System.Threading.ApartmentState.MTA);
            thread.Start();
        }
        public static void Stop() { run = false; }
        // How many chimes were heard in the last ms milliseconds.
        public static int HitsWithin(long ms)
        {
            long now = Environment.TickCount;
            lock (gate) { hits.RemoveAll(t => now - t > 60000); return hits.Count(t => now - t <= ms); }
        }

        static double Power(float[] m, int start, int n, double f, int rate)
        {
            double w = 2 * Math.Cos(2 * Math.PI * f / rate), s1 = 0, s2 = 0;
            for (int i = 0; i < n; i++) { double x = m[start + i] * (0.5 - 0.5 * Math.Cos(2 * Math.PI * i / n)); double s = x + w * s1 - s2; s2 = s1; s1 = s; }
            return s1 * s1 + s2 * s2 - w * s1 * s2;
        }

        // One stretch of sound (mono, 0.1 s at least): whether the chord rings in it.
        public static bool Rings(float[] m, int start, int n, int rate, out double db)
        {
            double bg = 1e-14; foreach (double f in Beside) bg += Power(m, start, n, f, rate) / Beside.Length;
            int on = 0; double sum = 0;
            foreach (double f in Notes) { double d = 10 * Math.Log10(Power(m, start, n, f, rate) / bg + 1e-12); sum += d; if (d >= NoteDb) on++; }
            db = sum / Notes.Length;
            return on >= 3 && db >= ChordDb;
        }

        static void Loop()
        {
            while (run)
            {
                try { Listen(); }
                catch (Exception e) { Error = e.Message; }
                for (int i = 0; i < 50 && run; i++) System.Threading.Thread.Sleep(100);   // the output changed or failed: again in 5 s
            }
        }

        static void Listen()
        {
            var en = (IMMDeviceEnumerator)new MMDeviceEnumeratorCo(); IMMDevice dev;
            Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev));
            Guid iac = typeof(IAudioClient).GUID; object o; Marshal.ThrowExceptionForHR(dev.Activate(ref iac, 23, IntPtr.Zero, out o)); var ac = (IAudioClient)o;
            IntPtr fmt; Marshal.ThrowExceptionForHR(ac.GetMixFormat(out fmt));
            int ch = Marshal.ReadInt16(fmt, 2), rate = Marshal.ReadInt32(fmt, 4), block = Marshal.ReadInt16(fmt, 12), bits = Marshal.ReadInt16(fmt, 14);
            Marshal.ThrowExceptionForHR(ac.Initialize(0, 0x20000, 2000000, 0, fmt, IntPtr.Zero));   // shared, loopback, 0.2 s
            Guid icc = typeof(IAudioCaptureClient).GUID; Marshal.ThrowExceptionForHR(ac.GetService(ref icc, out o)); var cc = (IAudioCaptureClient)o;
            int win = rate / 10, hop = rate / 20;   // 0.1 s looked at every 0.05 s
            var buf = new float[win * 4]; int have = 0; long lastHit = 0;
            ac.Start();
            try
            {
                while (run)
                {
                    System.Threading.Thread.Sleep(20);
                    uint pk; cc.GetNextPacketSize(out pk);
                    while (pk > 0)
                    {
                        IntPtr d; uint n, fl; ulong a, b; Marshal.ThrowExceptionForHR(cc.GetBuffer(out d, out n, out fl, out a, out b));
                        var raw = new byte[n * block]; if ((fl & 2) == 0) Marshal.Copy(d, raw, 0, raw.Length);
                        cc.ReleaseBuffer(n);
                        for (int i = 0; i < n; i++)
                        {
                            double v = 0;
                            for (int c = 0; c < ch; c++) { int p = i * block + c * (bits / 8); v += bits == 32 ? BitConverter.ToSingle(raw, p) : bits == 16 ? BitConverter.ToInt16(raw, p) / 32768.0 : 0; }
                            if (have == buf.Length) { Array.Copy(buf, hop, buf, 0, buf.Length - hop); have -= hop; }
                            buf[have++] = (float)(v / ch);
                        }
                        cc.GetNextPacketSize(out pk);
                    }
                    while (have >= win)
                    {
                        double db; bool r = Rings(buf, 0, win, rate, out db); LastDb = db;
                        long now = Environment.TickCount;
                        if (r && now - lastHit > 400) { lastHit = now; lock (gate) hits.Add(now); }
                        Array.Copy(buf, hop, buf, 0, have - hop); have -= hop;
                    }
                }
            }
            finally { ac.Stop(); Marshal.FreeCoTaskMem(fmt); }
        }
    }

    // (2026-12-13, the owner: "It needs to be sure to just snap a proper picture of the code interface.") A vault
    // Joker's code: three reels side by side, the code symbol on each in a light-cyan frame (pink, blue or white inside)
    // on the reel's dark housing. Looked for only once its chime is heard. Found: a framed panel with a symbol, and a
    // framed panel with a symbol 1.3-1.8 widths to either side at the same height; the row of three, a margin round it,
    // wholly on screen. Anything less is no Joker (Rectangle.Empty). On a grid of about 400 cells across, so near and far
    // faces cost the same. In the owner's captures every code row scored 8.5 or more, the closest look-alike 7.8.
    public static class Joker
    {
        public static double MinScore = 8.0;
        public static Rectangle Find(Bitmap b, out double score)
        {
            score = 0;
            int K = Math.Max(2, b.Width / 400);
            int W = b.Width / K, H = b.Height / K;
            var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb); int st = d.Stride; var px = new byte[st * b.Height]; Marshal.Copy(d.Scan0, px, 0, px.Length); b.UnlockBits(d);
            var F = new int[(W + 1) * (H + 1)]; var S = new int[(W + 1) * (H + 1)];
            var fc = new byte[W * H]; var sc = new byte[W * H];
            for (int y = 0; y < H * K; y++) for (int x = 0; x < W * K; x++) {
                int p = y * st + x * 3; int bl = px[p], g = px[p + 1], r = px[p + 2];
                int ci = (y / K) * W + x / K;
                if (g > 165 && bl > 165 && r > 60 && r < g - 35 && Math.Abs(g - bl) < 45) fc[ci] = 1;
                else if ((r > 150 && bl > 120 && g < r - 35 && g < bl - 15) || (bl > 170 && r < 130 && bl > g + 35) || (r + g + bl > 540 && r > 150)) sc[ci] = 1;
            }
            for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { int i = (y + 1) * (W + 1) + x + 1; F[i] = fc[y * W + x] + F[i - 1] + F[i - W - 1] - F[i - W - 2]; S[i] = sc[y * W + x] + S[i - 1] + S[i - W - 1] - S[i - W - 2]; }
            Func<int[], int, int, int, int, int> sum = (A, x, y, w, h) => { if (w <= 0 || h <= 0) return 0; x = Math.Max(0, x); y = Math.Max(0, y); int x2 = Math.Min(W, x + w), y2 = Math.Min(H, y + h); if (x2 <= x || y2 <= y) return 0; return A[y2 * (W + 1) + x2] - A[y * (W + 1) + x2] - A[y2 * (W + 1) + x] + A[y * (W + 1) + x]; };
            // An edge line of a frame: the fraction of cells on it (or one cell either side) that are frame line.
            Func<int, int, int, bool, double> edge = (x, y, len, horiz) => {
                int bestc = 0; for (int o = -1; o <= 1; o++) { int c = horiz ? sum(F, x, y + o, len, 1) : sum(F, x + o, y, 1, len); if (c > bestc) bestc = c; }
                return bestc / (double)len; };
            Func<int, int, int, int, double> frameScore = (x, y, w, h) => {
                double t = edge(x + 1, y, w - 2, true), bo = edge(x + 1, y + h - 1, w - 2, true), l = edge(x, y + 1, h - 2, false), r = edge(x + w - 1, y + 1, h - 2, false);
                var es = new[] { t, bo, l, r }; Array.Sort(es); if (es[0] < 0.15 || es[1] < 0.3 || (t + bo + l + r) / 4 < 0.35) return 0;
                int iw = w - 4, ih = h - 4; if (iw < 1 || ih < 1) return 0;
                double inF = sum(F, x + 2, y + 2, iw, ih) / (double)(iw * ih), inS = sum(S, x + 2, y + 2, iw, ih) / (double)(iw * ih);
                if (inS < 0.10 || inF > 0.45) return 0;
                // Just outside the frame: the reel's dark housing, not more of the same light.
                int ox = x - 3, oy = y - 3, ow = w + 6, oh = h + 6; int ring = (sum(F, ox, oy, ow, oh) + sum(S, ox, oy, ow, oh)) - (sum(F, x - 1, y - 1, w + 2, h + 2) + sum(S, x - 1, y - 1, w + 2, h + 2)); double rd = ring / (double)(ow * oh - (w + 2) * (h + 2)); if (rd > 0.35) return 0;
                return (t + bo + l + r) / 4 * (0.5 + Math.Min(inS, 0.5)); };
            int xa = (int)(W * 0.08), xb = (int)(W * 0.92), ya = (int)(H * 0.10), yb = (int)(H * 0.90);
            double best = 0; Rectangle bm = Rectangle.Empty; int bpw = 0;
            for (int pw = 4; pw <= W / 12; pw++) {
                for (int hk = 0; hk < 3; hk++) {
                    int ph = (int)Math.Round(pw * (1.15 + 0.15 * hk));
                    for (int y = ya; y + ph <= yb; y++) for (int x = xa; x + pw <= xb; x++) {
                        double m = frameScore(x, y, pw, ph); if (m <= 0) continue;
                        // The panels either side: a framed panel with a symbol, at the same height, 1.25-2 widths away.
                        double side = 0;
                        foreach (int dir in new[] { -1, 1 }) {
                            double sb = 0;
                            for (int pitchQ = 0; pitchQ <= 5; pitchQ++) {
                                int pitch = (int)Math.Round(pw * (1.3 + 0.1 * pitchQ));
                                int sx = dir < 0 ? x - pitch : x + pitch;
                                for (int hq = 0; hq <= 3; hq++) {
                                    int sh = (int)Math.Round(ph * (0.85 + 0.2 * hq)); int sy = y + ph / 2 - sh / 2;
                                    int a2 = pw * sh; double fd = sum(F, sx, sy, pw, sh) / (double)a2, sd = sum(S, sx + pw / 6, sy + sh / 6, pw - pw / 3, sh - sh / 3) / (double)Math.Max(1, (pw - pw / 3) * (sh - sh / 3));
                                    // Its two upright frame lines.
                                    double le = 0, re = 0; for (int o = -1; o <= 2; o++) { le = Math.Max(le, sum(F, sx + o, sy + sh / 6, 1, sh - sh / 3) / (double)(sh - sh / 3)); re = Math.Max(re, sum(F, sx + pw - 1 - o, sy + sh / 6, 1, sh - sh / 3) / (double)(sh - sh / 3)); }
                                    if (fd >= 0.08 && fd <= 0.6 && sd >= 0.10 && Math.Max(le, re) >= 0.3) { double v = (le + re) / 2 + Math.Min(sd, 0.5); if (v > sb) sb = v; }
                                }
                            }
                            if (sb <= 0) { side = -1; break; }
                            side += sb;
                        }
                        if (side < 0) continue;
                        double s = (m + side) * Math.Sqrt(pw);
                        if (s > best) { best = s; bm = new Rectangle(x, y, pw, ph); bpw = pw; }
                    }
                }
            }
            score = best;
            if (best <= 0) { return Rectangle.Empty; }
            // The row: the middle panel and two widths either side, and well above and below (2026-12-13, the owner: a close or
            // tilted Joker's symbols were cut in half).
            int cx0 = bm.X - bpw * 3, cx1 = bm.Right + bpw * 3, cy0 = bm.Y - bm.Height * 3 / 5, cy1 = bm.Bottom + bm.Height * 3 / 5;
            if (cx0 < 0 || cy0 < 0 || cx1 > W || cy1 > H) { score = 0; return Rectangle.Empty; }
            return new Rectangle(cx0 * K, cy0 * K, (cx1 - cx0) * K, (cy1 - cy0) * K);
        }

        // The face cut out and enlarged to a given height, for the overlay.
        public static Bitmap Crop(Bitmap b, Rectangle r, int height)
        {
            int w = Math.Max(1, r.Width * height / Math.Max(1, r.Height));
            var o = new Bitmap(w, height, PixelFormat.Format24bppRgb);
            using (var g = Graphics.FromImage(o)) { g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic; g.DrawImage(b, new Rectangle(0, 0, w, height), r, GraphicsUnit.Pixel); }
            return o;
        }
    }

}
