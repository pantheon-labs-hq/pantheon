// Keeps Windows Forms' "Unhandled exception" box from ever showing on a Pantheon window thread (2026-12-20).
// Each window thread (Pantheon's window, the site browser, the update window, the tray icon, the overlay) is a
// PowerShell runspace running a message loop, and its event handlers are script blocks. Once the runspace's pipeline
// is stopped (the helper quitting, or giving up on a slow thread), every handler that runs throws
// PipelineStoppedException, which no try/catch in the script can stop; with no handler of its own Windows Forms then
// showed its ".NET Framework" box on the player's screen, and the thread hung there. Install, called first on the
// thread (before any window is made), catches such errors instead: it notes them in the thread's table (ThreadErrors,
// ThreadError: the helper says so in its log) and, for a stopped pipeline or a thread asked to stop, ends the thread's
// message loop so it can finish. Compiled at run time (Add-Type) by each window's Start function. Shows nothing,
// sends nothing.
using System;
using System.Collections;
using System.Threading;
using System.Windows.Forms;

namespace Pantheon
{
    public static class FormThreadGuard
    {
        public static void Install(IDictionary box)
        {
            try { Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException, true); } catch (InvalidOperationException) { }
            Application.ThreadException += new Catcher(box).OnThreadException;
        }

        sealed class Catcher
        {
            readonly IDictionary box;
            public Catcher(IDictionary b) { box = b; }

            public void OnThreadException(object sender, ThreadExceptionEventArgs e)
            {
                try
                {
                    bool stopped = false;
                    string text = "";
                    for (Exception x = e.Exception; x != null; x = x.InnerException)
                    {
                        if (text.Length == 0) { text = x.GetType().Name + ": " + x.Message; }
                        if (x.GetType().Name == "PipelineStoppedException") { stopped = true; }
                    }
                    if (box != null)
                    {
                        object n = box["ThreadErrors"];
                        box["ThreadErrors"] = (n is int ? (int)n : 0) + 1;
                        box["ThreadError"] = text.Length > 300 ? text.Substring(0, 300) : text;
                        object stop = box["Stop"];
                        if (stop is bool && (bool)stop) { stopped = true; }
                    }
                    // No script can run on this thread any more (or it is asked to stop): end its message loop.
                    if (stopped) { Application.ExitThread(); }
                }
                catch { }
            }
        }
    }
}
