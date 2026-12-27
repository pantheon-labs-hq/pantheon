// The small "Pantheon is starting" window, and the message when Pantheon can't start (2026-12-27; the owner: "a console
// associated with pantheon should never be visible"). The console is put away as soon as Pantheon runs, so what it used to
// tell a player is told here. Compiled at run time by helper\Start-Pantheon.ps1 together with PantheonWindow.cs. The note
// never takes the focus, stands on a thread of its own and is gone once Pantheon's window is there. Sends nothing.
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace Pantheon
{
    public static class StartNote
    {
        // Whether this start may show windows of its own (Start-Pantheon.ps1 says so; never in a test or a stand-in).
        public static bool Talks;
        // Started by an update nobody pressed for: a message does not come to the front.
        public static bool Quiet;

        sealed class Note : Form
        {
            protected override bool ShowWithoutActivation { get { return true; } }
            protected override CreateParams CreateParams { get { CreateParams p = base.CreateParams; p.ExStyle |= 0x08000000 | 0x80; return p; } }   // no activation, no taskbar button
            protected override void OnPaint(PaintEventArgs e)
            {
                using (Pen gold = new Pen(Color.FromArgb(201, 162, 74))) e.Graphics.DrawRectangle(gold, 0, 0, Width - 1, Height - 1);
            }
        }

        static Note note; static Thread thread; static readonly object gate = new object(); static bool closed;

        public static void Show(string text, string iconPath)
        {
            lock (gate) { if (thread != null) return; closed = false; thread = new Thread(delegate() { Run(text, iconPath); }); }
            thread.SetApartmentState(ApartmentState.STA); thread.IsBackground = true; thread.Start();
        }

        static void Run(string text, string iconPath)
        {
            try
            {
                Note n = new Note();
                n.FormBorderStyle = FormBorderStyle.None; n.StartPosition = FormStartPosition.CenterScreen; n.ShowInTaskbar = false;
                n.ClientSize = new Size(320, 84); n.BackColor = Color.FromArgb(20, 28, 54); n.ForeColor = Color.FromArgb(236, 226, 200); n.Text = text;
                PictureBox picture = new PictureBox(); picture.Bounds = new Rectangle(20, 18, 48, 48); picture.SizeMode = PictureBoxSizeMode.Zoom;
                try { using (Icon icon = new Icon(iconPath, 48, 48)) picture.Image = icon.ToBitmap(); } catch (Exception) { }   // the words are enough
                Label words = new Label(); words.Bounds = new Rectangle(82, 2, 230, 80); words.TextAlign = ContentAlignment.MiddleLeft; words.Font = new Font("Segoe UI", 12F); words.Text = text;
                n.Controls.Add(picture); n.Controls.Add(words);
                n.HandleCreated += delegate { lock (gate) { note = n; if (closed) n.BeginInvoke(new MethodInvoker(n.Close)); } };
                Application.Run(n);
            }
            catch (Exception) { }   // Pantheon starts without the note
            finally { lock (gate) { note = null; } }
        }

        public static void Close()
        {
            lock (gate)
            {
                closed = true;
                if (note != null) try { note.BeginInvoke(new MethodInvoker(note.Close)); } catch (InvalidOperationException) { }
            }
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int MessageBoxW(IntPtr owner, string text, string title, uint type);
        // Says why Pantheon can't start, and waits until it was read. False when this start shows nothing: then the console says it.
        public static bool Tell(string text)
        {
            Close();
            if (!Talks) return false;
            return MessageBoxW(IntPtr.Zero, text, "Pantheon", 0x30u | (Quiet ? 0u : 0x10000u)) != 0;   // a warning sign; in front
        }
    }
}
