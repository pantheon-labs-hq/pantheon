// Whether a window of Pantheon's can be seen (2026-12-19, Iris check: covering Pantheon never paused its site pages).
// Compiled at run time by the helper (Add-Type, helper/Pantheon.SiteBrowser.psm1), like the helper's other .cs files.
//
// WindowCover.Look(window) asks Windows three things about one of Pantheon's own windows and answers them as flags:
//   1  the window in front (the foreground window) is Pantheon's own: one of this process's windows, or a dialog owned
//      by one (a web view's own dialogs belong to its browser process but are owned by Pantheon's window);
//   2  no window is in front at all (the lock screen, a switch of desktops);
//   4  the window is wholly covered by visible windows above it (a click-through or see-through window, such as
//      Pantheon's own overlay, a tooltip or a shadow, never counts as covering);
//   8  the window is not on screen: hidden, minimised, or cloaked (on another virtual desktop).
// The decision made from these is Test-PantheonWindowCovered's (Pantheon.SiteBrowser.psm1), which the tests check.
// Reads other windows' places and styles only: never moves, shows, hides or sends anything to another window.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace Pantheon
{
    public static class WindowCover
    {
        [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
        [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
        [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr window, uint command);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
        [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] static extern int GetWindowLong(IntPtr window, int index);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out RECT value, int size);

        static readonly uint Own = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;

        public static int Look(IntPtr window)
        {
            int flags = 0;
            try
            {
                IntPtr front = GetForegroundWindow();
                if (front == IntPtr.Zero) flags |= 2;
                else if (Ours(front)) flags |= 1;
                if (window == IntPtr.Zero || !IsWindowVisible(window) || IsIconic(window) || Cloaked(window)) flags |= 8;
                else if (HiddenBehind(window)) flags |= 4;
            }
            catch { return -1; }
            return flags;
        }

        static bool Ours(IntPtr w)
        {
            uint pid;
            GetWindowThreadProcessId(w, out pid);
            if (pid == Own) return true;
            IntPtr root = GetAncestor(w, 3);   // GA_ROOTOWNER: the window that owns a dialog
            if (root != IntPtr.Zero && root != w) { GetWindowThreadProcessId(root, out pid); if (pid == Own) return true; }
            return false;
        }

        static bool Cloaked(IntPtr w)
        {
            int c;
            try { return DwmGetWindowAttribute(w, 14, out c, 4) == 0 && c != 0; } catch { return false; }   // DWMWA_CLOAKED
        }

        static bool Bounds(IntPtr w, out RECT r)
        {
            // The visible frame (DWMWA_EXTENDED_FRAME_BOUNDS), not counting the invisible resize border; else the rectangle.
            try { if (DwmGetWindowAttribute(w, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0) return true; } catch { }
            return GetWindowRect(w, out r);
        }

        static bool HiddenBehind(IntPtr window)
        {
            RECT me;
            if (!Bounds(window, out me)) return false;
            var above = new List<int>();
            IntPtr w = window;
            for (int i = 0; i < 1000; i++)
            {
                w = GetWindow(w, 3);   // GW_HWNDPREV: the next window above
                if (w == IntPtr.Zero) break;
                if (!IsWindowVisible(w) || IsIconic(w) || Cloaked(w)) continue;
                int ex = GetWindowLong(w, -20);   // GWL_EXSTYLE
                if ((ex & 0x20) != 0 || (ex & 0x80000) != 0) continue;   // click-through or layered (see-through): never counted
                RECT r;
                if (!Bounds(w, out r) || r.Right <= r.Left || r.Bottom <= r.Top) continue;
                above.Add(r.Left); above.Add(r.Top); above.Add(r.Right); above.Add(r.Bottom);
            }
            return Covered(new int[] { me.Left, me.Top, me.Right, me.Bottom }, above.ToArray());
        }

        // Whether the rectangle target (left, top, right, bottom) is wholly inside the union of the rectangles (four
        // numbers each). What is left of the target is kept as pieces; past 400 pieces it says no (never hidden by doubt).
        public static bool Covered(int[] target, int[] rects)
        {
            if (target == null || target.Length < 4 || target[2] <= target[0] || target[3] <= target[1]) return false;
            var left = new List<int[]> { new int[] { target[0], target[1], target[2], target[3] } };
            for (int i = 0; rects != null && i + 3 < rects.Length && left.Count > 0; i += 4)
            {
                int cl = rects[i], ct = rects[i + 1], cr = rects[i + 2], cb = rects[i + 3];
                if (cr <= cl || cb <= ct) continue;
                var next = new List<int[]>();
                foreach (var p in left)
                {
                    if (cr <= p[0] || cl >= p[2] || cb <= p[1] || ct >= p[3]) { next.Add(p); continue; }
                    if (ct > p[1]) next.Add(new int[] { p[0], p[1], p[2], ct });
                    if (cb < p[3]) next.Add(new int[] { p[0], cb, p[2], p[3] });
                    int mt = Math.Max(ct, p[1]), mb = Math.Min(cb, p[3]);
                    if (cl > p[0]) next.Add(new int[] { p[0], mt, cl, mb });
                    if (cr < p[2]) next.Add(new int[] { cr, mt, p[2], mb });
                }
                if (next.Count > 400) return false;
                left = next;
            }
            return left.Count == 0;
        }
    }
}
