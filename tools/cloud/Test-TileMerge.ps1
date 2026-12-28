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
    $all = @($code + $test) + @('PantheonTrailWide.cs', 'PantheonTileLib.cs', 'PantheonTileCommon.cs' | ForEach-Object { [System.IO.File]::ReadAllText((Join-Path $Helper $_)) }) + [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '../PantheonTileMatcher.cs'))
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
# (2026-12-27) A tile a person reviewed: its borders and doors stay, whatever players send.
$rv = $T::Room(0); $rv.Quality = 88; $rv.Doors = [PantheonTileShare.Door[]]@($rv.Doors[0], $rv.Doors[1]); $Rule = New-Object PantheonTileShare.Rules -Property @{ MinMatch = $T::Bar }
$theirs = $T::Room(0); $theirs.Quality = 95; $theirs.Votes = 5; $theirs.Ref = 'theirs'; $twin = $T::Room(0); $twin.Votes = 3
$r = [PantheonTileShare.Merge]::Review([PantheonTileShare.Tile[]]@($theirs, $twin, $b), [PantheonTileShare.Tile[]]@($rv), $T::M, $Rule)
Check 'a reviewed tile takes the place and name of the one it matches; a second copy goes' ($r.Library.Count -eq 2 -and $r.Library[0].Ref -eq 'theirs' -and $r.Library[0].Anchor -eq $rv -and $r.Library[0].Doors.Length -eq 2) $r.Library.Count
$lib = $r.Library; $go = { param($s) [PantheonTileShare.Merge]::Run($lib, $s, $T::M, $Rule) }
$s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($a, $_, 4, 60, [int[]]@(0, 1, 2))) }; $r = & $go $s
Check 'an agreed door the review left out is not added' ($r.Changes.Count -eq 0 -and $r.Library[0].Doors.Length -eq 2) $r.Changes.Count
$bent = $T::Room(0); $o = $bent.Outline; for ($i = 0; $i -lt $o.Length; $i++) { if ($o[$i].X -gt 390) { $o[$i] = New-Object PantheonTileShare.Pt ($o[$i].X + 11), $o[$i].Y } }
$s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($bent, $_, 1, 99, [int[]]@(0))) }; $r = & $go $s
Check 'versions with a moved border change nothing, however many and good' ($r.Changes.Count -eq 0 -and $T::Off($a, $r.Library[0]) -lt 0.01) $T::Off($a, $r.Library[0])
$more = $T::Room(0); $more.Walls += , [PantheonTileShare.Pt[]]@((New-Object PantheonTileShare.Pt 250, 60), (New-Object PantheonTileShare.Pt 330, 60)); $s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($more, $_, 1, 97, [int[]]@(0))) }; $r = & $go $s
Check 'sharper ones with the same borders do sharpen it, and add a wall inside' ($r.Changes.Count -eq 1 -and $r.Changes[0].What -eq 'sharper' -and $r.Library[0].Quality -eq 97 -and $r.Library[0].Walls.Length -eq 3 -and $r.Library[0].Doors.Length -eq 2 -and $r.Library[0].Anchor -eq $rv) $r.Changes.Count
$less = $T::Room(0); $less.Walls = @(); $s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($less, $_, 1, 97, [int[]]@(0))) }; $r = & $go $s
Check 'a reviewed wall never vanishes' ($r.Changes.Count -eq 0) $r.Changes.Count
$shut = $T::Room(0); $shut.Walls += , [PantheonTileShare.Pt[]]@((New-Object PantheonTileShare.Pt 170, 8), (New-Object PantheonTileShare.Pt 230, 8)); $s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($shut, $_, 0, 97, [int[]]@(0))) }; $r = & $go $s
Check 'and no wall is drawn across a reviewed door' ($r.Changes.Count -eq 0) $r.Changes.Count
$Rule.Retired = [PantheonTileShare.Tile[]]@($T::Room(1)); $r = [PantheonTileShare.Merge]::Review($lib, [PantheonTileShare.Tile[]]@($rv), $T::M, $Rule); $s = New-List; 0..5 | ForEach-Object { $s.Add($T::From($b, $_, 2, 97, [int[]]@(0))) }; $q = [PantheonTileShare.Merge]::Run($r.Library, $s, $T::M, $Rule)
Check 'a piece found wrong goes, and does not come back' ($r.Library.Count -eq 1 -and $q.Library.Count -eq 1) "$($r.Library.Count) $($q.Library.Count)"
# (2026-12-28) Tags: what happens in a room, as three networks saw it; a person's word counts over theirs.
$Rule = New-Object PantheonTileShare.Rules -Property @{ MinMatch = $T::Bar }
function Tag([string]$kind, $x = $null, $y = 0, [string]$by = '', [int]$n = 1, [int]$of = 2) { $g = New-Object PantheonTileShare.Tag -Property @{ Kind = $kind; Mission = 'MT_INTEL'; By = $by; N = $n; Of = $of }; if ($null -ne $x) { $g.Placed = $true; $g.X = $x; $g.Y = $y }; $g }
function With($t, $tags) { return $t.With([PantheonTileShare.Tag[]]@($tags)) }
function Seen([int]$from, [int]$to, $tags) { $s = New-List; foreach ($i in $from..$to) { $v = $T::From($a, $i, 0, 80, [int[]]@(0)); $f = $T::M.Invoke($v.Tile, $a); $v.Tile = $v.Tile.With($f.Move([PantheonTileShare.Tag[]]@(& $tags $i))); $s.Add($v) }; return , $s }
function Says($tile) { return (@($tile.Tags | ForEach-Object { $_.Kind + ':' + $_.Votes + ':' + $_.Often + $(if ($_.Placed) { '@' + [Math]::Round($_.X / 10) + ',' + [Math]::Round($_.Y / 10) }) }) -join ' ') }
$lib = [PantheonTileShare.Tile[]]@($T::Room(0)); $lib[0].Quality = 95; $lib[0].Votes = 5
$s = Seen 0 5 { param($i) Tag 'spy-vault' (306 + $i) 100 '' (1 + $i % 2) 2; if ($i -lt 2) { Tag 'start' 50 50 }; if ($i -eq 3) { Tag 'spy-vault' 60 280 }; Tag 'extraction' }
$r = [PantheonTileShare.Merge]::Run($lib, $s, $T::M, $Rule); $m = $r.Library[0]
Check 'a tag that enough networks saw in one spot is on the room, there; others are not' ((Says $m) -eq 'extraction:6:50 spy-vault:6:75@31,10' -and @($r.Changes | Where-Object { $_.What -ne 'tags' }).Count -eq 0) (Says $m)
$q = [PantheonTileShare.Merge]::Run($r.Library, $s, $T::M, $Rule); Check 'the same again changes nothing, and none goes for being missing' ($q.Changes.Count -eq 0 -and ([PantheonTileShare.Merge]::Run($r.Library, (Seen 0 5 { }), $T::M, $Rule)).Changes.Count -eq 0) $q.Changes.Count
$new = [PantheonTileShare.Merge]::Run($none, $s, $T::M, $Rule); Check 'a new room comes with its tags' ($new.Library.Count -eq 1 -and $new.Library[0].Tags.Length -eq 2)
$turn = New-Object PantheonTileShare.Fit -Property @{ Turn = 90; Dx = 70; Dy = -20 }
$word = $turn.Move((With $T::Room(0) @((Tag 'spy-vault' 330 110 'no'), (Tag 'boss-arena' 200 100 'yes'), (Tag 'extraction' $null 0 'yes'))))
$w = [PantheonTileShare.Merge]::Say($r.Library, [PantheonTileShare.Tile[]]@($word), $T::M, $Rule)
Check 'a person''s yes and no count over the players'', wherever their tile lies' ((Says $w.Library[0]) -eq 'boss-arena:0:0@20,10 extraction:0:50') (Says $w.Library[0])
$x = [PantheonTileShare.Merge]::Run($w.Library, $s, $T::M, $Rule); $y = [PantheonTileShare.Merge]::Say($x.Library, [PantheonTileShare.Tile[]]@($word), $T::M, $Rule)
Check 'and the next week too' ((Says $y.Library[0]) -eq (Says $w.Library[0])) (Says $y.Library[0])
$z = [PantheonTileShare.Merge]::Say($y.Library, $none, $T::M, $Rule); Check 'a yes taken back goes' ((Says $z.Library[0]) -eq '') (Says $z.Library[0])
$two = [PantheonTileShare.Merge]::Say($lib, [PantheonTileShare.Tile[]]@((With $T::Room(0) @(, (Tag 'hallway' $null 0 'yes'))), (With $T::Room(0) @(, (Tag 'big-room' $null 0 'yes')))), $T::M, $Rule); $lib2 = With $T::Room(0) @(, (New-Object PantheonTileShare.Tag -Property @{ Kind = 'little-room'; Votes = 4 }))
$one = [PantheonTileShare.Merge]::Say([PantheonTileShare.Tile[]]@($lib2), [PantheonTileShare.Tile[]]@(, (With $T::Room(0) @(, (Tag 'big-room' $null 0 'yes')))), $T::M, $Rule)
Check 'a room is of one sort: the first word on it, and the owner''s before the players''' ((Says $two.Library[0]) -eq 'hallway:0:0' -and (Says $one.Library[0]) -eq 'big-room:0:0') "$(Says $two.Library[0]) / $(Says $one.Library[0])"
$rv = With $T::Room(0) @(, (Tag 'start' 10 10 'yes')); $o1 = [PantheonTileShare.Merge]::Review($r.Library, [PantheonTileShare.Tile[]]@($rv), $T::M, $Rule); $o2 = [PantheonTileShare.Merge]::Say($o1.Library, [PantheonTileShare.Tile[]]@($rv, $word), $T::M, $Rule)
Check 'a room reviewed for its borders keeps the players'' tags, and gets the word on them' ((Says $o1.Library[0]) -eq (Says $m) -and $o2.Library[0].Tags.Length -eq 3) "$(Says $o1.Library[0]) / $(Says $o2.Library[0])"
# Several exact spots of one tag (a vault's consoles): players who know different ones agree on the tag, and on each spot by itself.
function Exact($tile) { return (@($tile.Tags | ForEach-Object { $_.Kind + ':' + $_.Votes + $(if ($_.Placed) { $(if ($_.Loose) { '~' } else { '@' }) + [Math]::Round($_.X / 10) + ',' + [Math]::Round($_.Y / 10) }) }) -join ' ') }
function At([string]$kind, $x, $y, [string]$by = '') { Tag $kind $x $y $by 1 2 }
$s = Seen 0 5 { param($i) if ($i -lt 4) { At 'spy-console' 100 100 }; if ($i -gt 1) { At 'spy-console' (130 + $i) 100 }; if ($i -eq 5) { At 'spy-console' 300 40 }; At 'terminal' (60 + 50 * $i) 200 }
$sp = [PantheonTileShare.Merge]::Run($lib, $s, $T::M, $Rule); $m = $sp.Library[0]
Check 'each spot that enough networks saw is there; one alone is not; and a tag they agree on without a common spot has none' ((Exact $m) -eq 'spy-console:4@10,10 spy-console:4@13,10 terminal:6') (Exact $m)
Check 'the same again changes nothing for spots' ([PantheonTileShare.Merge]::Run($sp.Library, $s, $T::M, $Rule).Changes.Count -eq 0)
$rough = Seen 0 3 { param($i) Tag 'extraction' (200 + 14 * $i) 100 }; $e = [PantheonTileShare.Merge]::Run($lib, $rough, $T::M, $Rule).Library; $e2 = [PantheonTileShare.Merge]::Run($e, (Seen 0 2 { param($i) At 'extraction' (230 + $i) 100 }), $T::M, $Rule).Library
Check 'places that lie further apart give about where it is, until enough agree on the spot' ((Exact $e[0]) -match '^extraction:4~22,10$' -and (Exact $e2[0]) -match '^extraction:4@23,10$') "$(Exact $e[0]) / $(Exact $e2[0])"
$word = $turn.Move((With $T::Room(0) @((At 'spy-console' 134 101 'gone'), (At 'spy-console' 250 50 'yes'), (At 'spy-console' 102 99 'yes'), (At 'terminal' $null 0 'yes'))))
$w = [PantheonTileShare.Merge]::Say($sp.Library, [PantheonTileShare.Tile[]]@($word), $T::M, $Rule); $y = [PantheonTileShare.Merge]::Say([PantheonTileShare.Merge]::Run($w.Library, $s, $T::M, $Rule).Library, [PantheonTileShare.Tile[]]@($word), $T::M, $Rule)
Check 'a person''s spots count over the players'', and one they called wrong stays away the next week too' ((Exact $w.Library[0]) -eq 'spy-console:0@10,10 spy-console:0@25,5 terminal:0' -and (Exact $y.Library[0]) -eq (Exact $w.Library[0])) "$(Exact $w.Library[0]) / $(Exact $y.Library[0])"
$tag = [PantheonTileShare.Tile[]]@(, (With $T::Room(0) @(, (At 'spy-console' $null 0 'yes')))); $c = [PantheonTileShare.Merge]::Say($sp.Library, $tag, $T::M, $Rule); $c2 = [PantheonTileShare.Merge]::Say([PantheonTileShare.Merge]::Run($c.Library, $s, $T::M, $Rule).Library, $tag, $T::M, $Rule); $back = [PantheonTileShare.Merge]::Say($c.Library, $none, $T::M, $Rule)
Check 'a yes to the tag alone confirms none of its spots' ((Exact $c.Library[0]) -eq 'spy-console:0 spy-console:4@10,10 spy-console:4@13,10 terminal:6' -and (Exact $c2.Library[0]) -eq (Exact $c.Library[0]) -and $c2.Changes.Count -eq 0 -and (Exact $back.Library[0]) -eq (Exact $m)) "$(Exact $c.Library[0]) / $(Exact $c2.Library[0]) / $(Exact $back.Library[0])"
$both = With $T::Room(0) @((At 'spy-console' 100 100 'gone'), (At 'spy-console' 134 100 'gone')); $g = [PantheonTileShare.Merge]::Say($sp.Library, [PantheonTileShare.Tile[]]@(, $both), $T::M, $Rule)
$no = With $T::Room(0) @(, (At 'spy-console' 100 100 'no')); $h = [PantheonTileShare.Merge]::Say($sp.Library, [PantheonTileShare.Tile[]]@($both, $no), $T::M, $Rule)
Check 'with every spot wrong the tag stays without one, and a no takes all of it' ((Exact $g.Library[0]) -eq 'spy-console:4 terminal:6' -and (Exact $h.Library[0]) -eq 'terminal:6') "$(Exact $g.Library[0]) / $(Exact $h.Library[0])"
# Two tiles that players' maps join into one: the halves go once the joined one is agreed on and they are not.
function Shape([int[]]$p, [int]$q = 90) { $l = New-Object 'System.Collections.Generic.List[PantheonTileShare.Pt]'; for ($i = 0; $i -lt $p.Count; $i += 2) { $l.Add((New-Object PantheonTileShare.Pt $p[$i], $p[$i + 1])) }; New-Object PantheonTileShare.Tile -Property @{ Outline = $l.ToArray(); Quality = $q; Votes = 4; Doors = $T::Room(0).Doors } }
function Names($r) { return (@($r.Library | ForEach-Object { [string][Math]::Round((($_.Outline | Measure-Object X -Maximum).Maximum - ($_.Outline | Measure-Object X -Minimum).Minimum) / 10) }) -join ' ') }
$one = $T::Room(0); $one.Votes = 4; $left = Shape 0, 0, 220, 0, 220, 320, 0, 320; $right = Shape 220, 0, 400, 0, 400, 180, 220, 180; $other = Shape 0, 0, 150, 0, 150, 90, 260, 90, 260, 200, 0, 200; $strip = Shape 0, 0, 200, 0, 200, 40, 0, 40
$left.Tags = [PantheonTileShare.Tag[]]@((New-Object PantheonTileShare.Tag -Property @{ Kind = 'spy-vault'; Votes = 3; Often = 50; Placed = $true; X = 100; Y = 200 }), (New-Object PantheonTileShare.Tag -Property @{ Kind = 'little-room'; Votes = 3 }))
$turned = $turn.Move($left); $have = [PantheonTileShare.Tile[]]@($turned, $right, $other, $strip); $s = New-List; 0..3 | ForEach-Object { $s.Add($T::From($one, $_, 2, 90, [int[]]@(0, 1))) }
$r = [PantheonTileShare.Merge]::Run($have, $s, $T::M, $Rule); $in = @($r.Library | Where-Object { $_.Tags.Length }); $f = $(if ($in.Count) { $T::M.Invoke($one, $in[0]).Move($in[0].Tags)[0] })
Check 'the halves of an agreed joined tile go; other rooms, also ones that would fit into it, stay' ($r.Library.Count -eq 3 -and $r.Library.Contains($other) -and $r.Library.Contains($strip) -and @($r.Changes | Where-Object { $_.What -eq 'joined' }).Count -eq 2) "$(Names $r) / $(@($r.Changes | ForEach-Object { $_.What }) -join ' ')"
Check 'and what happens in a half is said of the joined tile, there' ($in.Count -eq 1 -and $in[0].Tags.Length -eq 1 -and $f -and [Math]::Abs($f.X - 100) -lt 8 -and [Math]::Abs($f.Y - 200) -lt 8) "$(Says $in[0]) $($f.X) $($f.Y)"
$q = [PantheonTileShare.Merge]::Run($r.Library, $s, $T::M, $Rule); Check 'the next week changes nothing' ($q.Changes.Count -eq 0) $q.Changes.Count
0..2 | ForEach-Object { $s.Add($T::From($right, 10 + $_, 2, 90, [int[]]@(0))) }; $r = [PantheonTileShare.Merge]::Run($have, $s, $T::M, $Rule); Check 'when enough networks still have a half as a room of its own, both stay' ($r.Library.Count -eq 5 -and @($r.Changes | Where-Object { $_.What -eq 'joined' }).Count -eq 0) (Names $r)
$left.Anchor = $left; $s.RemoveRange(4, 3); $r = [PantheonTileShare.Merge]::Run([PantheonTileShare.Tile[]]@($left, $right), $s, $T::M, $Rule); $one2 = [PantheonTileShare.Merge]::Run([PantheonTileShare.Tile[]]@($turned, $other), $s, $T::M, $Rule); Check 'and so do they when one was reviewed, or is alone' ($r.Library.Count -eq 3 -and $one2.Library.Count -eq 3) (Names $r)
"$($script:n - $script:bad) of $script:n tile merging checks passed"
exit [int][bool]$script:bad
