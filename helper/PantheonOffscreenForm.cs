// A window that never takes the focus and has no taskbar button (2026-12-20). Used only by the test suite's
// off-screen switch (PANTHEON_TEST_OFFSCREEN=1, read in helper/Pantheon.SiteBrowser.psm1, Get-PantheonSiteTestSwitch),
// so a window a test starts never pulls the focus from the game and is never seen. Compiled at run time (Add-Type)
// only when that switch is on: a normal start never compiles or uses it. Sends nothing; touches no other window.
// (Its own name: the updater panel has a Pantheon.QuietForm of its own, on top and not no-activate, and whichever
// was compiled first in a process was used by both; a full test run made the test windows the updater's kind.)
using System.Windows.Forms;

namespace Pantheon
{
    public class OffscreenForm : Form
    {
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams
        {
            // WS_EX_NOACTIVATE (never the active window) and WS_EX_TOOLWINDOW (no taskbar button, not in Alt+Tab).
            get { CreateParams p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x00000080; return p; }
        }
    }
}
