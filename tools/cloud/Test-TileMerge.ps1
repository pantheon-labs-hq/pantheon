# The merging of players' map tiles (tools/PantheonTileMerge.cs), on made-up rooms: honest versions with noise, turned any
# way, and junk that tries to spoil the library. The matcher here is a plain stand-in;
# -Real runs the same checks with the map reader's own (helper/PantheonTileLib.cs). Exit code 1 when a check fails.
param([switch]$Real, [string]$Helper = '', [double]$Bar = 0.8, [double]$Wobble = 0.15)
$ErrorActionPreference = 'Stop'
if (-not $Helper) { $Helper = Join-Path $PSScriptRoot '../../helper' }
$code = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '../PantheonTileMerge.cs'))
$test = @'
namespace PantheonTileShare {
    public static class MergeTest {
        static Random R = new Random(7);
        public static double Wobble = 1;
        static double Noise(double n) { return Wobble * (R.NextDouble() + R.NextDouble() - 1) * n; }
        static Pt[] Dense(Pt[] a, bool closed) {
            var o = new List<Pt>();
            for (int i = 0; i < (closed ? a.Length : a.Length - 1); i++) { var p = a[i]; var q = a[(i + 1) % a.Length]; int n = Math.Max(1, (int)(Math.Sqrt((p.X - q.X) * (p.X - q.X) + (p.Y - q.Y) * (p.Y - q.Y)) / 10));
                for (int k = 0; k < n; k++) o.Add(new Pt(p.X + (q.X - p.X) * k / n, p.Y + (q.Y - p.Y) * k / n)); }
            if (!closed) o.Add(a[a.Length - 1]);
            return o.ToArray();
        }
        static double Share(Pt[] a, Pt[] b, out double mean) {
            int n = 0; mean = 0;
            foreach (var p in a) { double d = Math.Sqrt(b.Min(q => (p.X - q.X) * (p.X - q.X) + (p.Y - q.Y) * (p.Y - q.Y))); mean += d / a.Length; if (d < 14) n++; }
            return (double)n / a.Length;
        }
        static Pt Mid(Pt[] a) { return new Pt(a.Average(p => p.X), a.Average(p => p.Y)); }
        static Fit At(Pt[] da, Pt[] db, Pt ca, Pt cb, double turn, out double mean) {
            var f = new Fit { Turn = turn }; var m = f.Move(cb); f.Dx = ca.X - m.X; f.Dy = ca.Y - m.Y;
            var moved = db.Select(f.Move).ToArray(); double m1, m2; f.Score = Math.Min(Share(da, moved, out m1), Share(moved, da, out m2)); mean = m1 + m2; return f;
        }
        // Every turn by 6 degrees, then finer round the best.
        public static Fit Match(Tile a, Tile b) {
            Pt[] da = Dense(a.Outline, true), db = Dense(b.Outline, true); Pt ca = Mid(da), cb = Mid(db); Fit best = null; double low = double.MaxValue, m;
            for (int t = 0; t < 360; t += 6) { var f = At(da, db, ca, cb, t, out m); if (m < low) { low = m; best = f; } }
            double from = best.Turn;
            for (double t = from - 5; t <= from + 5; t += 0.5) { var f = At(da, db, ca, cb, t, out m); if (m < low) { low = m; best = f; } }
            return best;
        }
        public static Func<Tile, Tile, Fit> M = Match; public static double Bar = 0.8;
        public static Tile Room(int kind) {
            var o = kind == 0 ? new[] { 0, 0, 400, 0, 400, 180, 220, 180, 220, 320, 0, 320 } : new[] { 0, 0, 300, 0, 380, 120, 300, 260, 120, 260, 120, 420, 0, 420 };
            var pts = Enumerable.Range(0, o.Length / 2).Select(i => new Pt(o[2 * i], o[2 * i + 1])).ToArray();
            return new Tile { Outline = Dense(pts, true), Quality = 90, Walls = new[] { Dense(new[] { new Pt(60, 60), new Pt(160, 60) }, false), Dense(new[] { new Pt(60, 120), new Pt(60, 240) }, false) },
                Doors = new[] { D(200, 0, 270), D(0, 150, 180), D(100, kind == 0 ? 320 : 420, 90) } };
        }
        static Door D(double x, double y, double a) { return new Door { X = x, Y = y, Angle = a, Width = 40, Missions = 3 }; }
        // A player's version: noise, turned and moved, with only some of the doors.
        public static Sample From(Tile room, int pc, double noise, double q, int[] doors) { return From(room, pc, pc, noise, q, doors); }
        public static Sample From(Tile room, int pc, int net, double noise, double q, int[] doors) {
            var f = new Fit { Turn = R.Next(360), Dx = R.Next(-300, 300), Dy = R.Next(-300, 300) };
            Func<Pt[], Pt[]> shake = l => l.Select(p => new Pt(p.X + Noise(noise), p.Y + Noise(noise))).ToArray();
            var t = new Tile { Outline = shake(room.Outline), Walls = room.Walls.Select(shake).ToArray(), Quality = q, Full = room.Full, Name = room.Name, Doors = doors.Select(i => room.Doors[i]).ToArray() };
            return new Sample { Pc = "pc" + pc, Net = "net" + net, Day = "2027-01-0" + (1 + pc % 3), Tile = f.Move(t) };
        }
        // How far the made tile's lines and doors lie from the true room's.
        public static double Off(Tile room, Tile made) { var f = Match(room, made); return made.Outline.Average(p => { double far = 0; Merge.Nearest(f.Move(p), room.Outline, true, ref far); return far; }); }
        public static double DoorsOff(Tile room, Tile made) { var f = Match(room, made).Move(made); return f.Doors.Max(d => room.Doors.Min(o => Math.Sqrt((d.X - o.X) * (d.X - o.X) + (d.Y - o.Y) * (d.Y - o.Y)))); }
        public static Result Run(Tile[] lib, List<Sample> s) { return Merge.Run(lib, s, M, new Rules { MinMatch = Bar }); }
    }
}
'@
if ($Real) {
    # One file: every file's own 'using' lines first, then their code.
    $all = @($code + $test) + @('PantheonTrailWide.cs', 'PantheonTileLib.cs' | ForEach-Object { [System.IO.File]::ReadAllText((Join-Path $Helper $_)) }) + [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '../PantheonTileMatcher.cs'))
    $use = [regex]'(?m)^using [A-Za-z.]+;\r?$'
    $src = ((@($all | ForEach-Object { $use.Matches($_) | ForEach-Object { $_.Value.Trim() } }) | Select-Object -Unique) -join "`n") + "`n" + (@($all | ForEach-Object { $use.Replace($_, '') }) -join "`n")
    $refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @(Get-ChildItem -LiteralPath (Join-Path $PSHOME 'ref') -Filter '*.dll' | ForEach-Object { $_.FullName }) + @('System.Drawing.Common.dll', 'System.Private.Windows.Core.dll' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ }) } else { 'System.Drawing', 'System.Core' })
    Add-Type -TypeDefinition $src -Language CSharp -ReferencedAssemblies $refs -IgnoreWarnings -WarningAction SilentlyContinue
    [PantheonTileShare.MergeTest]::M = [Delegate]::CreateDelegate([Func[PantheonTileShare.Tile, PantheonTileShare.Tile, PantheonTileShare.Fit]], [PantheonTileShare.RealMatcher].GetMethod('Match'))
    # Its lines must lie within 2 px of each other, as the reader's own sharp tiles do: less noise than the stand-in takes.
    [PantheonTileShare.MergeTest]::Bar = $Bar; [PantheonTileShare.MergeTest]::Wobble = $Wobble
} else { Add-Type -TypeDefinition ($code + $test) -Language CSharp }
$T = [PantheonTileShare.MergeTest]
$script:bad = 0; $script:n = 0
function Check([string]$what, [bool]$ok, $got = '') { $script:n++; if (-not $ok) { $script:bad++; "FAIL $what ($got)" } }
function New-List { , (New-Object 'System.Collections.Generic.List[PantheonTileShare.Sample]') }
$none = [PantheonTileShare.Tile[]]@()
$a = $T::Room(0); $b = $T::Room(1)

$s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($a, $_, 6, 80, [int[]]@(($_ % 3), (($_ + 1) % 3)))); $s.Add($T::From($b, $_, 6, 80, [int[]]@(0, 1, 2))) }
$one = $T::Off($a, $s[0].Tile); $r = $T::Run($none, $s)
Check 'two rooms from six players are two tiles' ($r.Library.Count -eq 2) $r.Library.Count
$ma = $r.Library | Sort-Object { $T::Off($a, $_) } | Select-Object -First 1
Check 'the merged lines are closer to the room than one player''s' ($T::Off($a, $ma) -lt 0.7 * $one) "$($T::Off($a, $ma)) of $one"
Check 'doors no single player had together are all there, in place' ($ma.Doors.Length -eq 3 -and $T::DoorsOff($a, $ma) -lt 8) "$($ma.Doors.Length), $($T::DoorsOff($a, $ma))"
Check 'both inner walls stay' ($ma.Walls.Length -eq 2) $ma.Walls.Length

$s = New-List; 0..1 | ForEach-Object { $s.Add($T::From($a, $_, 4, 99, [int[]]@(0))) }
Check 'two players are not enough' ($T::Run($none, $s).Library.Count -eq 0)
$s = New-List; 0..9 | ForEach-Object { $s.Add($T::From($a, $_, 1, 4, 99, [int[]]@(0))) }
Check 'ten PCs on one network are not enough' ($T::Run($none, $s).Library.Count -eq 0)
$s = New-List; 0, 3, 6, 9 | ForEach-Object { $s.Add($T::From($a, $_, 4, 99, [int[]]@(0))) }
Check 'four players on one day are not enough' ($T::Run($none, $s).Library.Count -eq 0)

# One liar among honest players: the room's shape bent a little, a door that isn't there, and full marks for itself.
$bent = $T::Room(0); $o = $bent.Outline; for ($i = 0; $i -lt $o.Length; $i++) { if ($o[$i].X -gt 390) { $o[$i] = New-Object PantheonTileShare.Pt ($o[$i].X + 11), $o[$i].Y } }
$bent.Doors = [PantheonTileShare.Door[]]@($bent.Doors[0], (New-Object PantheonTileShare.Door -Property @{ X = 400; Y = 90; Angle = 0; Width = 40; Missions = 1000000 }))
$s = New-List; 0..3 | ForEach-Object { $s.Add($T::From($a, $_, 4, 80, [int[]]@(0, 1, 2))) }; $s.Add($T::From($bent, 4, 0, 100, [int[]]@(0, 1)))
$r = $T::Run($none, $s); $m = $r.Library[0]
Check 'a bent version with full marks does not bend the tile' ($r.Library.Count -eq 1 -and $T::Off($a, $m) -lt 3) $T::Off($a, $m)
Check 'a door one player made up is not kept, nor its mission count' ($m.Doors.Length -eq 3 -and ($m.Doors | Measure-Object Missions -Maximum).Maximum -lt 100) $m.Doors.Length

# The liar's outline is the room's own exactly, so the others are laid on it; only its extra wall gives it away.
$extra = $T::Room(0); $extra.Walls += , [PantheonTileShare.Pt[]]@((New-Object PantheonTileShare.Pt 250, 40), (New-Object PantheonTileShare.Pt 330, 40), (New-Object PantheonTileShare.Pt 330, 100))
$s = New-List; $s.Add($T::From($extra, 9, 0, 100, [int[]]@(0))); 0..3 | ForEach-Object { $s.Add($T::From($a, $_, 6, 80, [int[]]@(0))) }
$r = $T::Run($none, $s)
Check 'a wall one player made up is not kept' ($r.Library.Count -eq 1 -and $r.Library[0].Walls.Length -eq 2) $r.Library[0].Walls.Length

$good = $T::Room(0); $good.Quality = 95; $good.Votes = 5
$s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($a, $_, 12, 60, [int[]]@(0, 1, 2))) }
$r = $T::Run([PantheonTileShare.Tile[]]@($good), $s)
Check 'worse versions never replace a good tile' ($r.Library.Count -eq 1 -and $r.Changes.Count -eq 0 -and $T::Off($a, $r.Library[0]) -lt 0.01) $r.Changes.Count
$few = $T::Room(0); $few.Quality = 95; $few.Votes = 5; $few.Doors = [PantheonTileShare.Door[]]@($few.Doors[0])
$r = $T::Run([PantheonTileShare.Tile[]]@($few), $s)
Check 'but their agreed doors are added to it' ($r.Changes[0].What -eq 'doors' -and $r.Library[0].Doors.Length -eq 3 -and $T::Off($a, $r.Library[0]) -lt 0.01) $r.Library[0].Doors.Length
$whole = $T::Room(0); $whole.Quality = 80; $whole.Votes = 5; $whole.Full = $true; $whole.Doors = [PantheonTileShare.Door[]]@($whole.Doors[0])
$p = New-List; 0..5 | ForEach-Object { $p.Add($T::From($a, $_, 4, 95, [int[]]@(0, 1))) }
$r = $T::Run([PantheonTileShare.Tile[]]@($whole), $p)
Check 'a finished tile keeps its lines against better versions that aren''t whole, and gets their new door' ($r.Changes[0].What -eq 'doors' -and $r.Library[0].Full -and $r.Library[0].Quality -eq 80 -and $r.Library[0].Doors.Length -eq 2) $r.Changes[0].What
$fa = $T::Room(0); $fa.Full = $true; $p = New-List; 0..5 | ForEach-Object { $p.Add($T::From($fa, $_, 4, 95, [int[]]@(0, 1))) }
$r = $T::Run([PantheonTileShare.Tile[]]@($whole), $p)
Check 'clearly better whole ones do replace them' ($r.Changes[0].What -eq 'better' -and $r.Library[0].Full -and $r.Library[0].Doors.Length -eq 2) $r.Changes[0].What
$first = $s[0].Tile; $first.Quality = 40; $first.Votes = 0
$s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($a, $_, 4, 85, [int[]]@(1, 2))) }
$r = $T::Run([PantheonTileShare.Tile[]]@($first, $b), $s)
Check 'better versions replace a first version, which keeps its door; other tiles stay' ($r.Library.Count -eq 2 -and $r.Changes[0].What -eq 'better' -and $r.Library[0].Votes -eq 6 -and $r.Library[0].Doors.Length -eq 3) "$($r.Changes[0].What), $($r.Library[0].Doors.Length)"

$small = $T::Room(0); $small.Doors = @(); $small.Walls = @(); $o = $small.Outline; for ($i = 0; $i -lt $o.Length; $i++) { $o[$i] = New-Object PantheonTileShare.Pt ($o[$i].X / 12), ($o[$i].Y / 12) }
$s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($small, $_, 0, 99, [int[]]@())) }
Check 'a room too small to tell from others is left out' ($T::Run($none, $s).Library.Count -eq 0)

$x = $T::Room(0); $x.Name = 'RoomA'; $y = $T::Room(0); $y.Name = 'RoomB'
$s = New-List; 0..3 | ForEach-Object { $s.Add($T::From($x, $_, 4, 80, [int[]]@(0))); $s.Add($T::From($y, $_, 4, 80, [int[]]@(1))) }
Check 'rooms of one shape with two names stay two' ($T::Run($none, $s).Library.Count -eq 2)
"$($script:n - $script:bad) of $script:n tile merging checks passed"
exit [int][bool]$script:bad
