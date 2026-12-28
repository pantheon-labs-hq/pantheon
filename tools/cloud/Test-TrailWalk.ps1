# The movement trail's reader (helper/PantheonTrail.cs) on made-up walks where three directions differ: where the player goes,
# where the character faces (the arrow) and where the camera looks (which turns the game's map). The place must come from the
# map's lines alone (2026-12-27, the owner: "account for strafing while facing a direction and camera direction independent
# of the direction character is facing"). Each walk is drawn look by look as the game's map would show it, over a scene that
# changes with the camera. Exit code 1 when a check fails. -Table: every walk's figures.
# Runs in the cloud (tools/test-cloud.sh tiles) and from tools/Test-Pantheon.ps1.
param([string]$Helper = '', [switch]$Table)
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
if (-not $Helper) { $Helper = Join-Path $root 'helper' }
$test = @'
namespace Pantheon {
public static class WalkTest {
    // The level, in screen pixels at 1080 rows (2 a map pixel): rooms and what stands in them.
    static readonly double[][] Rooms = { new double[] { 0, 0, 420, 300 }, new double[] { 420, 120, 120, 40 }, new double[] { 540, -60, 380, 420 }, new double[] { 700, 360, 44, 130 }, new double[] { 560, 490, 340, 260 },
        new double[] { 60, 50, 90, 60 }, new double[] { 250, 180, 70, 80 }, new double[] { 200, 40, 30, 30 }, new double[] { 600, 20, 60, 130 }, new double[] { 780, 200, 80, 50 }, new double[] { 640, 570, 60, 90 }, new double[] { 790, 540, 50, 50 }, new double[] { 330, 60, 26, 70 }, new double[] { 744, 385, 16, 22 }, new double[] { 470, 104, 24, 16 } };
    const int N = 432; static readonly byte[] px = new byte[N * N * 3]; static readonly float[] v = new float[N * N];
    static void Dot(double x, double y, float f) { int a = (int)Math.Floor(x), b = (int)Math.Floor(y); for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) { int q = a + i, w = b + j; if (q < 0 || w < 0 || q >= N || w >= N) continue; float g = (float)((1 - Math.Abs(x - q)) * (1 - Math.Abs(y - w))) * f; v[w * N + q] = Math.Max(v[w * N + q], 60 + g); } }
    // One look: the player at x, y; cam: the map's turn on the screen; face: the arrow's own turn on the screen; away: the
    // map is closed.
    static byte[] Draw(double x, double y, double cam, double face, bool away, Random rnd)
    {
        for (int i = 0; i < v.Length; i++) v[i] = 60;
        for (int k = 0; k < 14; k++) { int bx = rnd.Next(N), by = rnd.Next(N), r = rnd.Next(15, 80); float g = rnd.Next(35, 100); for (int j = Math.Max(0, by - r); j < Math.Min(N, by + r); j++) for (int i = Math.Max(0, bx - r); i < Math.Min(N, bx + r); i++) if ((i - bx) * (i - bx) + (j - by) * (j - by) < r * r) v[j * N + i] = g; }
        double a = cam * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a), m = N / 2.0;
        if (!away) foreach (var r in Rooms) for (int side = 0; side < 4; side++) { double len = side < 2 ? r[2] : r[3]; for (double q = 0; q <= len; q += 0.5) { double qx = r[0] + (side < 2 ? q : side == 2 ? 0 : r[2]) - x, qy = r[1] + (side < 2 ? (side == 0 ? 0 : r[3]) : q) - y; Dot(m + c * qx - s * qy, m + s * qx + c * qy, 110); } }
        a = face * Math.PI / 180; c = Math.Cos(a); s = Math.Sin(a);
        if (!away) for (double t = -9; t <= 9; t += 0.5) for (double u = -(t + 9) / 3; u <= (t + 9) / 3; u += 0.5) { int q = (int)Math.Round(m + c * u - s * t), w = (int)Math.Round(m + s * u + c * t); if (q >= 0 && w >= 0 && q < N && w < N) v[w * N + q] = 245; }
        for (int i = 0; i < v.Length; i++) px[3 * i] = px[3 * i + 1] = px[3 * i + 2] = (byte)v[i];
        return px;
    }
    public class Walk { public double[][] Way; public double Speed; public Func<double, double> Cam, Face; public double Seconds; public double AwayEvery, AwayFor; public int EveryMs = 100; }
    public class Told { public int Looks, Placed, Pieces, Blinks, Fresh; public double Worst, Mean, Went, Line; }
    // Speed: map pixels a second along Way (screen pixels at 1080 rows), there and back.
    public static Told Go(Walk w, int seed)
    {
        var rnd = new Random(seed); var t = new TrailTracker { Step = 2 }; t.NewLevel("made-up"); var o = new Told(); double x0 = 0, y0 = 0, c0 = 1, s0 = 0; var frames = new Dictionary<TrailMatcher, double[]>(); double lx = 0, ly = 0, px0 = 0, py0 = 0, sum = 0; bool had = false;
        double all = 0; for (int i = 0; i + 1 < w.Way.Length; i++) all += Len(w.Way[i], w.Way[i + 1]);
        for (int k = 0; k * w.EveryMs <= w.Seconds * 1000; k++)
        {
            double s = k * w.EveryMs / 1000.0, d = 2 * w.Speed * s, x = w.Way[0][0], y = w.Way[0][1];
            if (all > 0) { d %= 2 * all; if (d > all) d = 2 * all - d; for (int i = 0; i + 1 < w.Way.Length; i++) { double l = Len(w.Way[i], w.Way[i + 1]); if (d <= l || i + 2 == w.Way.Length) { double f = Math.Min(1, d / l); x = w.Way[i][0] + f * (w.Way[i + 1][0] - w.Way[i][0]); y = w.Way[i][1] + f * (w.Way[i + 1][1] - w.Way[i][1]); break; } d -= l; } }
            double cam = w.Cam(s); var f0 = t.Look(Draw(x, y, cam, w.Face(s), w.AwayEvery > 0 && s > 3 && s % w.AwayEvery < w.AwayFor, rnd), N * 3, N, N, 1000000 + k * w.EveryMs);
            // (each of the reader's maps has its own frame: that of the look it was begun from)
            if (f0.First || !frames.ContainsKey(t.M)) frames[t.M] = new[] { x, y, Math.Cos(cam * Math.PI / 180), Math.Sin(cam * Math.PI / 180) }; var fr = frames[t.M]; if (fr[0] != x0 || fr[1] != y0 || k == 0) { x0 = fr[0]; y0 = fr[1]; c0 = fr[2]; s0 = fr[3]; had = false; px0 = double.NaN; }
            double tx = (c0 * (x - x0) - s0 * (y - y0)) / 2, ty = (s0 * (x - x0) + c0 * (y - y0)) / 2; if (!double.IsNaN(px0)) o.Went += Math.Sqrt((tx - px0) * (tx - px0) + (ty - py0) * (ty - py0)); px0 = tx; py0 = ty;
            o.Looks++; if (!f0.Ok) continue; o.Placed++; if (t.NewPiece) o.Pieces++; double e = Math.Sqrt((f0.X - tx) * (f0.X - tx) + (f0.Y - ty) * (f0.Y - ty)); o.Worst = Math.Max(o.Worst, e); sum += e;
            if (had) o.Line += Math.Sqrt((f0.X - lx) * (f0.X - lx) + (f0.Y - ly) * (f0.Y - ly)); lx = f0.X; ly = f0.Y; had = true;
        }
        o.Mean = o.Placed > 0 ? sum / o.Placed : 0; o.Blinks = t.Blinks; o.Fresh = t.Trip.Reseeds; return o;
    }
    static double Len(double[] a, double[] b) { return Math.Sqrt((a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1])); }
    static readonly double[][] Long = { new double[] { 180, 150 }, new double[] { 400, 140 }, new double[] { 560, 140 }, new double[] { 720, 200 }, new double[] { 722, 480 }, new double[] { 740, 640 } }, Side = { new double[] { 660, 170 }, new double[] { 760, 170 } }, Stand = { new double[] { 700, 180 } };
    public static System.Collections.Generic.List<KeyValuePair<string, Walk>> All()
    {
        var o = new System.Collections.Generic.List<KeyValuePair<string, Walk>>(); Action<string, Walk> add = delegate(string n, Walk w) { if (w.Seconds == 0) w.Seconds = 24; o.Add(new KeyValuePair<string, Walk>(n, w)); };
        Func<double, double> flick = delegate(double s) { double q = s % 3; return 130 * Math.Floor(s / 3) + (q < 0.2 ? 130 * q / 0.2 - 130 : 0); };
        add("running ahead, the camera behind", new Walk { Way = Long, Speed = 30, Cam = s => 20, Face = s => 0 });
        add("strafing: the camera and the character look aside", new Walk { Way = Long, Speed = 30, Cam = s => 110, Face = s => 0 });
        add("walking backwards", new Walk { Way = Long, Speed = 18, Cam = s => 200, Face = s => 0 });
        add("standing, the camera turning", new Walk { Way = Stand, Speed = 0, Cam = s => 120 * s, Face = s => -120 * s });
        add("standing, the camera flicked round", new Walk { Way = Stand, Speed = 0, Cam = flick, Face = s => 0 });
        add("standing, only the character turning", new Walk { Way = Stand, Speed = 0, Cam = s => 40, Face = s => 200 * s });
        add("running straight, the camera going round", new Walk { Way = Long, Speed = 30, Cam = s => 90 * s, Face = s => -90 * s });
        add("running, the camera flicked round", new Walk { Way = Long, Speed = 30, Cam = flick, Face = s => 45 });
        add("strafing left and right while aiming", new Walk { Way = Side, Speed = 45, Cam = s => 30 + 12 * Math.Sin(5 * s), Face = s => 0 });
        add("strafing left and right, the camera sweeping", new Walk { Way = Side, Speed = 45, Cam = s => 90 * Math.Sin(2.5 * s), Face = s => 0 });
        add("aim-gliding sideways, fast", new Walk { Way = Long, Speed = 60, Cam = s => 80 + 40 * Math.Sin(3 * s), Face = s => 0 });
        add("the map away for half a second, turned round meanwhile", new Walk { Way = Long, Speed = 30, Cam = s => 150 * Math.Floor(s / 4), Face = s => 0, AwayEvery = 4, AwayFor = 0.5 });
        add("the map away for half a second, the camera as before", new Walk { Way = Long, Speed = 30, Cam = s => 25, Face = s => 0, AwayEvery = 4, AwayFor = 0.5 });
        add("the map away for two seconds, the camera as before", new Walk { Way = Long, Speed = 30, Cam = s => 25, Face = s => 0, AwayEvery = 6, AwayFor = 2 });
        add("the map away for two seconds, turned round and strafing", new Walk { Way = Long, Speed = 30, Cam = s => 150 * Math.Floor(s / 6) + 25, Face = s => 0, AwayEvery = 6, AwayFor = 2 });
        return o;
    }
} }
'@
$all = @('PantheonTrail.cs' | ForEach-Object { [System.IO.File]::ReadAllText((Join-Path $Helper $_)) }) + $test
$use = [regex]'(?m)^using [A-Za-z.]+;\r?$'
$src = ((@($all | ForEach-Object { $use.Matches($_) | ForEach-Object { $_.Value.Trim() } }) | Select-Object -Unique) -join "`n") + "`n" + (@($all | ForEach-Object { $use.Replace($_, '') }) -join "`n")
$refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @(Get-ChildItem -LiteralPath (Join-Path $PSHOME 'ref') -Filter '*.dll' | ForEach-Object { $_.FullName }) + @('System.Drawing.Common.dll', 'System.Private.Windows.Core.dll' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ }) } else { 'System.Drawing', 'System.Core' })
Add-Type -TypeDefinition $src -Language CSharp -ReferencedAssemblies $refs -IgnoreWarnings -WarningAction SilentlyContinue
$bad = 0; $n = 0
foreach ($w in [Pantheon.WalkTest]::All()) {
    # The place within 8 map pixels, all but a few looks placed. With the map away now and then: a gap while it can't be told,
    # and at most one look wrong by a passage's length (the level's passage looks nearly alike from both ends).
    $away = $w.Value.AwayEvery -gt 0; $r = [Pantheon.WalkTest]::Go($w.Value, 3); $n++
    $ok = $(if ($away) { $r.Placed -ge 0.55 * $r.Looks -and $r.Worst -le 32 -and $r.Mean -le 1.5 } else { $r.Placed -ge 0.95 * $r.Looks -and $r.Worst -le 8 -and $r.Mean -le 2 -and [math]::Abs($r.Line - $r.Went) -le 75 })
    if (-not $ok) { $bad++ }
    if ($Table -or -not $ok) { '{0}{1}: placed {2} of {3}, off by {4:F1} at most, {5:F1} in the mean, went {6:F0}, the line {7:F0}, fresh maps {8}' -f $(if ($ok) { '' } else { 'FAIL ' }), $w.Key, $r.Placed, $r.Looks, $r.Worst, $r.Mean, $r.Went, $r.Line, $r.Fresh }
}
"$($n - $bad) of $n made-up walks followed"
exit [int][bool]$bad
