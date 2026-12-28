// Pantheon: other programs' overlay windows over the game, for the boss and Black Rain rings to keep clear of
// (2026-12-22, the owner: "I want the boss/rain overlay to move below voice participants when there's a discord
// overlay active"). Windows PowerShell 5.1 compiles it at run time (Add-Type -Path), as the other helper .cs files.
//
// Discord's overlay (the voice list) is a window of its own: owned by Discord.exe (or DiscordPTB, DiscordCanary),
// visible, and styled as an overlay is: layered, clicked through and on top. Only user32 and dwmapi are asked, and only
// for each top-level window's process id, styles, visibility, cloaking and rectangle; the class name is read only to
// put Discord's overlay class first when there are several. No window title, no picture of the screen, nothing read
// inside Discord or the game, and nothing is kept but the rectangles of the last look.
// Older Discord overlays draw inside the game itself (a library loaded into the game): they have no window, and are not
// seen here. The game is never touched.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;

namespace Pantheon {
    public static class OverlayNeighbours {
        delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc proc, IntPtr lParam);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr hwnd, int index);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attribute, out int value, int size);

        const int GWL_EXSTYLE = -20;
        const int WS_EX_TOPMOST = 0x8, WS_EX_TRANSPARENT = 0x20, WS_EX_LAYERED = 0x80000;
        const int OVERLAY = WS_EX_TOPMOST | WS_EX_TRANSPARENT | WS_EX_LAYERED;
        const int DWMWA_CLOAKED = 14;
        static readonly string[] Names = { "discord", "discordptb", "discordcanary" };

        // Process id: whether it is Discord's. Let go every minute, so an id Windows gives to another program later is
        // asked again.
        static readonly Dictionary<uint, bool> isDiscord = new Dictionary<uint, bool>();
        static DateTime knownSince = DateTime.UtcNow;

        static readonly uint Self = OwnId();
        static uint OwnId() { using (Process p = Process.GetCurrentProcess()) return (uint)p.Id; }

        static bool IsDiscord(uint pid) {
            if ((DateTime.UtcNow - knownSince).TotalSeconds > 60 || isDiscord.Count > 512) { isDiscord.Clear(); knownSince = DateTime.UtcNow; }
            bool yes;
            if (isDiscord.TryGetValue(pid, out yes)) return yes;
            yes = false;
            try {
                using (Process p = Process.GetProcessById((int)pid)) {
                    string n = p.ProcessName.ToLowerInvariant();
                    foreach (string d in Names) if (n == d) { yes = true; break; }
                }
            } catch { yes = false; }
            isDiscord[pid] = yes;
            return yes;
        }

        // Discord's overlay windows over -game (the game's picture on the screen): their rectangles on the screen, the
        // overlay class first, then in Windows' order from the top. Empty when there is none.
        public static Rectangle[] Discord(Rectangle game) {
            List<Rectangle> first = new List<Rectangle>(), rest = new List<Rectangle>();
            EnumWindows(delegate (IntPtr h, IntPtr l) {
                int ex = GetWindowLong(h, GWL_EXSTYLE);
                if ((ex & OVERLAY) != OVERLAY) return true;
                if (!IsWindowVisible(h)) return true;
                uint pid; GetWindowThreadProcessId(h, out pid);
                if (pid == 0 || pid == Self || !IsDiscord(pid)) return true;   // our own windows are styled alike: no name asked for them
                int cloaked = 0;
                if (DwmGetWindowAttribute(h, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0) return true;
                RECT r;
                if (!GetWindowRect(h, out r)) return true;
                Rectangle rect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                if (rect.Width <= 0 || rect.Height <= 0 || !rect.IntersectsWith(game)) return true;
                StringBuilder cls = new StringBuilder(32);
                GetClassName(h, cls, cls.Capacity);
                if (cls.ToString() == "Zed::Window") first.Add(rect); else rest.Add(rect);
                return true;
            }, IntPtr.Zero);
            first.AddRange(rest);
            return first.ToArray();
        }
    }
}
