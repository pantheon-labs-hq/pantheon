// Puts the helper's own console window away (as soon as Pantheon runs: Start-Pantheon.ps1), keeps a click in that window from holding Pantheon up, and says how long nobody has
// touched the PC. Compiled at run time by the helper (Add-Type). Touches no other window.
using System;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public static class HelperWindow
    {
        [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);

        [DllImport("shell32.dll")] static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string id);

        // Plan 25: Pantheon's own window gets its own taskbar button (not grouped under Windows PowerShell).
        public static bool SetAppId(string id) { return SetCurrentProcessExplicitAppUserModelID(id) == 0; }

        [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr GetStdHandle(int which);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetConsoleMode(IntPtr console, out uint mode);
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetConsoleMode(IntPtr console, uint mode);
        [StructLayout(LayoutKind.Sequential)] struct Selection { public uint Flags; public short AnchorX, AnchorY, Left, Top, Right, Bottom; }
        [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetConsoleSelectionInfo(out Selection info);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
        [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint Size, Time; }
        [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput info);
        [DllImport("kernel32.dll")] static extern uint GetTickCount();

        // (2026-12-27, a real update: the new Pantheon stood still at its first line of text) A click in a console window
        // starts selecting text there (QuickEdit), and until that ends Windows holds the program at the next line it
        // writes. NoClickToSelect turns that off for this window and ends a selection already begun, as Esc does. Text can
        // still be marked through the window's own menu. Returns the mode it had, for GiveBack; -1 without a console.
        public static long NoClickToSelect()
        {
            IntPtr input = GetStdHandle(-10); uint was;
            if (!GetConsoleMode(input, out was)) return -1;
            SetConsoleMode(input, (was & ~0x40u) | 0x80u);   // without ENABLE_QUICK_EDIT_MODE; 0x80 makes that bit count
            for (int i = 0; i < 10 && Selecting(); i++)
            {
                PostMessage(GetConsoleWindow(), 0x100, (IntPtr)0x1B, IntPtr.Zero);   // WM_KEYDOWN, Esc
                System.Threading.Thread.Sleep(50);
            }
            return was;
        }
        public static bool Selecting() { Selection s; return GetConsoleSelectionInfo(out s) && (s.Flags & 1) != 0; }
        // A console Pantheon was started in by hand goes on afterwards: it gets its own mode back.
        public static void GiveBack(long mode) { if (mode >= 0) SetConsoleMode(GetStdHandle(-10), (uint)mode | 0x80u); }

        // How long no key or mouse was used on this PC, in ms; -1 when Windows doesn't say.
        public static long IdleMs()
        {
            LastInput i = new LastInput(); i.Size = 8;
            return GetLastInputInfo(ref i) ? (long)unchecked(GetTickCount() - i.Time) : -1;
        }

        public static bool Has() { return GetConsoleWindow() != IntPtr.Zero; }

        // shown: true = show it (restored, in front), false = put it away.
        public static bool Set(bool shown) { return Set(shown, true); }
        // (2026-12-19, the owner's rule: Pantheon never takes the foreground on its own) front: false shows it without
        // making it the active window (SW_SHOWNOACTIVATE), for a window brought back by Pantheon itself rather than asked
        // for: the game in front stays in front.
        public static bool Set(bool shown, bool front)
        {
            IntPtr w = GetConsoleWindow();
            if (w == IntPtr.Zero) return false;
            ShowWindow(w, !shown ? 0 : front ? 9 : 4);
            if (shown && front) SetForegroundWindow(w);
            return true;
        }
    }
}
