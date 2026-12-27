// Pantheon's own window when an update nobody pressed for starts Pantheon again (2026-12-26): it is shown without the
// focus and behind the other windows, so a borderless game is neither covered nor left. Only the showing is changed: once
// it is up it is a window like any other (a click brings it forward). Compiled at run time (Add-Type) by
// helper/Pantheon.Window.psm1, only for such a start. Sends nothing; touches no other window.
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Pantheon
{
    public class BehindForm : Form
    {
        const int WM_WINDOWPOSCHANGING = 0x0046;
        const uint SWP_NOZORDER = 0x0004, SWP_NOACTIVATE = 0x0010, SWP_SHOWWINDOW = 0x0040;
        static readonly IntPtr HWND_BOTTOM = new IntPtr(1);

        [StructLayout(LayoutKind.Sequential)]
        struct WINDOWPOS { public IntPtr hwnd, hwndInsertAfter; public int x, y, cx, cy; public uint flags; }

        bool shownOnce;   // the first showing is over

        protected override bool ShowWithoutActivation { get { return !shownOnce; } }

        protected override void WndProc(ref Message m)
        {
            if (!shownOnce && m.Msg == WM_WINDOWPOSCHANGING)
            {
                WINDOWPOS p = (WINDOWPOS)Marshal.PtrToStructure(m.LParam, typeof(WINDOWPOS));
                if ((p.flags & SWP_SHOWWINDOW) != 0)
                {
                    p.hwndInsertAfter = HWND_BOTTOM;
                    p.flags = (p.flags & ~SWP_NOZORDER) | SWP_NOACTIVATE;
                    Marshal.StructureToPtr(p, m.LParam, false);
                }
            }
            base.WndProc(ref m);
        }

        protected override void OnShown(EventArgs e) { shownOnce = true; base.OnShown(e); }
    }
}
