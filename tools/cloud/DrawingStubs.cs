// For the tests on Linux only (tools/cloud/Test-VendorLoop.ps1): just enough of System.Drawing, and of the game's window
// (Pantheon.Vision), for the vendor reader's own thread and helper/PantheonVendor.cs to run without Windows. The
// "game" is a list of made-up screens by time: each a flat backdrop, lines of text drawn as blocks (every letter its own
// pattern, so two texts differ), and a scene moving at the edges. Taking a picture takes the time it was measured to
// take on the owner's PC. Never shipped.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace System.Drawing.Imaging
{
    public enum ImageLockMode { ReadOnly = 1 }
    public enum PixelFormat { Format24bppRgb, Format32bppRgb }
    public class BitmapData { public IntPtr Scan0; public int Stride; }
}
namespace System.Drawing.Drawing2D
{
    public enum InterpolationMode { HighQualityBicubic }
    public enum PixelOffsetMode { HighQuality }
}
namespace System.Drawing
{
    public enum GraphicsUnit { Pixel }
    public class Bitmap : IDisposable
    {
        public int Width { get; private set; } public int Height { get; private set; }
        public byte[] Pixels; GCHandle held; public bool Gone;
        public double ScaleX = 1, ScaleY = 1; public int PartX, PartY; public object Screen; public bool Scaled;
        public static int Made, LetGo;
        public Bitmap(int w, int h) : this(w, h, Imaging.PixelFormat.Format24bppRgb) { }
        public Bitmap(int w, int h, Imaging.PixelFormat f) { Width = w; Height = h; Pixels = new byte[w * 3 * h]; Made++; }
        public Imaging.BitmapData LockBits(Rectangle r, Imaging.ImageLockMode m, Imaging.PixelFormat f)
        {
            held = GCHandle.Alloc(Pixels, GCHandleType.Pinned);
            return new Imaging.BitmapData { Scan0 = held.AddrOfPinnedObject() + r.Y * Width * 3 + r.X * 3, Stride = Width * 3 };
        }
        public void UnlockBits(Imaging.BitmapData d) { held.Free(); }
        public Color GetPixel(int x, int y) { return Color.Black; }
        public void Dispose() { if (!Gone) { Gone = true; LetGo++; } }
    }
    public class Graphics : IDisposable
    {
        Bitmap b; public static Graphics FromImage(Bitmap b) { return new Graphics { b = b }; }
        public Drawing2D.InterpolationMode InterpolationMode; public Drawing2D.PixelOffsetMode PixelOffsetMode;
        public void Clear(Color c) { }
        // The pixels are not needed (the test's text reader knows the screen): only what part of it this is.
        public void DrawImage(Bitmap src, Rectangle to, Rectangle part, GraphicsUnit u) { b.Screen = src.Screen; b.PartX = part.X; b.PartY = part.Y; b.ScaleX = (double)to.Width / part.Width; b.ScaleY = (double)to.Height / part.Height; b.Scaled = true; }
        public void Dispose() { }
    }
}
namespace Pantheon
{
    public class FakeLine { public string Text; public int X, Y, H; }
    public class FakeScreen { public long From; public string Name = ""; public bool Moving, Flicker; public FakeLine[] Lines = new FakeLine[0]; }
    public static class Vision
    {
        public static List<FakeScreen> Screens = new List<FakeScreen>();
        public static long Start; public static int PictureMs = 20, Pictures;
        public static int W = 550, H = 875;   // the left part at 1920 x 1080
        static byte[] last; static FakeScreen lastScreen; static readonly Random chance = new Random(7);
        public static int BitmapsLeft { get { return Bitmap.Made - Bitmap.LetGo; } }
        public static void SetCaller(string n) { }
        public static IntPtr WarframeWindow() { return new IntPtr(1); }
        public static long Now { get { return DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); } }
        public static FakeScreen At(long ms) { FakeScreen s = Screens[0]; foreach (var x in Screens) if (x.From <= ms - Start) s = x; return s; }
        static void Draw()
        {
            var s = At(Now); var p = new byte[W * H]; int shade = s.Name.Length == 0 ? 40 : 18;
            for (int i = 0; i < p.Length; i++) p[i] = (byte)shade;
            if (s.Moving && !(s.Flicker && Pictures % 3 == 0)) for (int k = 0; k < 400; k++) { int x = chance.Next(W - 30), y = chance.Next(H - 30), v = chance.Next(40, 220); for (int a = 0; a < 30; a++) for (int b = 0; b < 30; b++) p[(y + a) * W + x + b] = (byte)v; }
            else for (int k = 0; k < 6; k++) { int y = chance.Next(H - 12), v = chance.Next(30, 90); for (int a = 0; a < 12; a++) for (int b = 0; b < 12; b++) p[(y + a) * W + W - 14 + b] = (byte)v; }   // the scene moving at the edge
            foreach (var l in s.Lines)
                for (int c = 0; c < l.Text.Length; c++)
                {
                    if (l.Text[c] == ' ') continue;
                    uint bits = (uint)(l.Text[c] * 2654435761u);
                    for (int cy = 0; cy < 5; cy++) for (int cx = 0; cx < 4; cx++)
                        if (((bits >> (cy * 4 + cx)) & 1) != 0)
                            for (int y = l.Y + cy * l.H / 5; y < l.Y + (cy + 1) * l.H / 5; y++) for (int x = l.X + c * 11 + cx * 2; x < l.X + c * 11 + cx * 2 + 2; x++)
                                if (x < W && y < H) p[y * W + x] = 230;
                }
            last = p; lastScreen = s;
        }
        public static byte[][] LookParts(IntPtr w, Rectangle[] parts, int n)
        {
            System.Threading.Thread.Sleep(PictureMs); Pictures++; Draw();
            var o = new byte[parts.Length][];
            for (int k = 0; k < parts.Length; k++)
            {
                if (k > 0) { o[k] = null; continue; }   // the centre part is outside this made-up window
                var sum = new long[n * n]; var cnt = new int[n * n];
                for (int y = 0; y < H; y += 2) for (int x = 0; x < W; x += 2) { int c = y * n / H * n + x * n / W; sum[c] += last[y * W + x]; cnt[c]++; }
                o[k] = new byte[n * n]; for (int i = 0; i < sum.Length; i++) o[k][i] = (byte)(cnt[i] > 0 ? sum[i] / cnt[i] : 0);
            }
            return o;
        }
        public static Bitmap CopyFromLook(IntPtr w, Rectangle part)
        {
            var b = new Bitmap(W, H); b.Screen = lastScreen;
            for (int i = 0; i < last.Length; i++) { b.Pixels[i * 3] = last[i]; b.Pixels[i * 3 + 1] = last[i]; b.Pixels[i * 3 + 2] = last[i]; }
            return b;
        }
    }
}
