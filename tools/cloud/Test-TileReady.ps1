# The finished tiles the tile library writes for sharing (tiles\share-ready.json; helper/PantheonTileLib.cs, TileShape and
# TileLib.Ready), on made-up rooms drawn as the library draws its own, turned any way and with noise: which tiles go in,
# the shape the relay takes, and whether two PCs' records of one room are known as one. Exit code 1 when a check fails.
# Runs in the cloud (tools/test-cloud.sh tiles) and from tools/Test-Pantheon.ps1. It sends nothing.
param([string]$Helper = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
if (-not $Helper) { $Helper = Join-Path $root 'helper' }
$test = @'
namespace Pantheon {
    public static class ReadyTest {
        // A made-up room: its corners and inner walls in map px, drawn turned and moved, its lines a little off (wobble, px).
        static readonly double[][] Rooms = {
            new double[] { 0,0, 90,0, 90,30, 130,30, 130,60, 90,60, 90,110, 40,110, 40,80, 0,80 },
            new double[] { 0,0, 60,0, 80,20, 150,20, 150,50, 80,50, 60,70, 60,140, 20,140, 20,70, 0,60 },
            new double[] { 0,0, 34,0, 34,20, 0,20 } };
        static readonly double[][][] Walls = {
            new[] { new double[] { 20,20, 50,20, 50,50, 20,50, 20,20 }, new double[] { 70,85, 70,100 }, new double[] { 100,45, 120,45 } },
            new[] { new double[] { 30,30, 40,55 }, new double[] { 95,30, 95,40, 120,40, 120,30, 95,30 }, new double[] { 30,90, 50,90 } }, new double[0][] };
        static double[] Turn(double[] p, double turn, double cx, double cy, Random r, double wobble) {
            double a = turn * Math.PI / 180, c = Math.Cos(a), s = Math.Sin(a); var o = new double[p.Length];
            for (int i = 0; i < p.Length; i += 2) { double x = p[i] - cx, y = p[i + 1] - cy; o[i] = c * x - s * y + wobble * (r.NextDouble() - 0.5); o[i + 1] = s * x + c * y + wobble * (r.NextDouble() - 0.5); }
            return o;
        }
        static double Far(double x, double y, double[] p, bool closed) {
            double best = 1e9; int n = p.Length / 2; for (int i = 0; i < (closed ? n : n - 1); i++) { int k = (i + 1) % n; double ux = p[2 * k] - p[2 * i], uy = p[2 * k + 1] - p[2 * i + 1], t = Math.Max(0, Math.Min(1, ((x - p[2 * i]) * ux + (y - p[2 * i + 1]) * uy) / (ux * ux + uy * uy))), dx = p[2 * i] + t * ux - x, dy = p[2 * i + 1] + t * uy - y; best = Math.Min(best, Math.Sqrt(dx * dx + dy * dy)); } return best;
        }
        static bool In(double x, double y, double[] p) { bool o = false; int n = p.Length / 2; for (int i = 0, k = n - 1; i < n; k = i++) if ((p[2 * i + 1] > y) != (p[2 * k + 1] > y) && x < (p[2 * k] - p[2 * i]) * (y - p[2 * i + 1]) / (p[2 * k + 1] - p[2 * i + 1]) + p[2 * i]) o = !o; return o; }
        public static TileSheet Room(int kind, double turn, double wobble, int seed) {
            var r = new Random(seed); var room = Turn(Rooms[kind], turn, 65, 55, r, wobble); var walls = new List<double[]>(); foreach (var q in Walls[kind]) walls.Add(Turn(q, turn, 65, 55, r, wobble));
            int half = 230; var t = new TileSheet { W = 2 * half, H = 2 * half, Ref = "made-up_" + (1000 + seed), Set = "MadeUpShip", Looks = 40, Missions = 3, Q = 90, Full = true }; t.V = new byte[t.W * t.H]; t.C = new byte[t.W * t.H];
            for (int y = 0; y < t.H; y++) for (int x = 0; x < t.W; x++) {
                double px = (x - half) / 2.0, py = (y - half) / 2.0, d = Far(px, py, room, true); if (!In(px, py, room) && d > 2) continue; foreach (var q in walls) d = Math.Min(d, Far(px, py, q, false));
                t.C[y * t.W + x] = 40; t.V[y * t.W + x] = (byte)Math.Min(255, 200 * Math.Exp(-d * d / 0.9) + r.Next(12)); }
            double mx, my; var o = TileMatch.Middle(t, -half / 2.0, -half / 2.0, out mx, out my); o.Ref = t.Ref; o.Looks = 40; o.Missions = 3; o.Q = 90; o.Full = true;
            var e = Turn(new double[] { 130, 45 }, turn, 65, 55, r, 0); o.Doors.Add(new TileDoor { X = e[0] - mx, Y = e[1] - my, Turn = turn - 360, Long = 30, N = 2 }); return o;
        }
        public static double[] Same(TileSheet a, TileSheet b, int scaleA, int scaleB) { return TileMatch.Records(TileShape.Of(a), scaleA, TileShape.Of(b), scaleB, TileMatch.Between); }
        public static double Own(TileSheet a) { double x, y; return TileMatch.Fit(TileMatch.Draw(TileShape.Of(a), out x, out y), a, null).Score; }
    }
}
'@
# One file: every file's own 'using' lines first, then their code.
$all = @('PantheonTrailWide.cs', 'PantheonTileLib.cs', 'PantheonTileCommon.cs' | ForEach-Object { [System.IO.File]::ReadAllText((Join-Path $Helper $_)) }) + $test
$use = [regex]'(?m)^using [A-Za-z.]+;\r?$'
$src = ((@($all | ForEach-Object { $use.Matches($_) | ForEach-Object { $_.Value.Trim() } }) | Select-Object -Unique) -join "`n") + "`n" + (@($all | ForEach-Object { $use.Replace($_, '') }) -join "`n")
$refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @(Get-ChildItem -LiteralPath (Join-Path $PSHOME 'ref') -Filter '*.dll' | ForEach-Object { $_.FullName }) + @('System.Drawing.Common.dll', 'System.Private.Windows.Core.dll' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ }) } else { 'System.Drawing', 'System.Core' })
Add-Type -TypeDefinition $src -Language CSharp -ReferencedAssemblies $refs -IgnoreWarnings -WarningAction SilentlyContinue
$made = [Pantheon.ReadyTest]; $script:bad = 0; $script:n = 0
function Check([string]$what, [bool]$ok, $got = '') { $script:n++; if (-not $ok) { $script:bad++; "FAIL $what ($got)" } }
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('tile-ready-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory (Join-Path $scratch 'tiles'))
try {
    $file = Join-Path $scratch 'tiles/share-ready.json'; $a = $made::Room(0, 0, 0.4, 1); $b = $made::Room(1, 0, 0.4, 2)
    $lib = New-Object Pantheon.TileLib
    $lib.WriteReady($file)
    Check 'nothing ready: no file is made' (-not (Test-Path -LiteralPath $file))
    foreach ($t in $a, $b) { $lib.Tiles.Add($t) }
    $not = @{ blurred = { param($t) $t.Full = $false; $t.Q = 60 }; once = { param($t) $t.Missions = 1 }; closed = { param($t) $t.Doors.Clear() }; noset = { param($t) $t.Set = '' }; noplace = { param($t) $t.Places.Clear() }; torn = { param($t) for ($i = 0; $i -lt $t.V.Length; $i++) { if ($i % $t.W -gt $t.W / 2) { $t.V[$i] = 0 } } } }
    $i = 10; foreach ($k in @($not.Keys)) { $t = $made::Room(0, 0, 0.4, $i); $i++; if ($t.Set -eq '') { $t.Set = 'MadeUpShip' }; $t.Seen('Lua'); & $not[$k] $t; $lib.Tiles.Add($t) }
    $tiny = $made::Room(2, 0, 0, 30); $tiny.Set = 'MadeUpShip'; $tiny.Seen('Lua'); $lib.Tiles.Add($tiny); $a.Set = 'MadeUpShip'; $b.Set = 'MadeUpBase'; $a.Name = 'MadeUpShip/MadeUpRoom'
    foreach ($p in 'Mars', 'Lua', 'Lua') { $a.Seen($p) }; $b.Seen('Kuva Fortress')   # (a was seen on two planets: it goes under the one it was seen on most)
    $lib.WriteReady($file); $text = [IO.File]::ReadAllText($file); $doc = $text | ConvertFrom-Json
    Check 'only the finished tiles are in: not a blurred one, one seen once, one with no door, tileset or planet, a torn or a tiny one' (@($doc.sets.PSObject.Properties | ForEach-Object { $_.Name + ':' + (@($_.Value | ForEach-Object { $_.ref }) -join '+') }) -join ' ' -ceq 'KuvaFortress_MadeUpBase:made-up_1002 Lua_MadeUpShip:made-up_1001') ($text -replace '(.{300}).*', '$1')
    $r = @($doc.sets.Lua_MadeUpShip)[0]; $lines = @(, $r.outline) + @($r.walls)
    Check 'the record has the known fields alone' ((@($r.PSObject.Properties | ForEach-Object { $_.Name }) -join ',') -ceq 'ref,name,scale,outline,walls,doors,q,full,looks,missions' -and $r.name -ceq 'MadeUpShip/MadeUpRoom' -and $r.scale -eq 0 -and $r.q -eq 90 -and $r.full -eq 1 -and $r.missions -eq 3)
    Check 'the outline and the walls are few points, whole numbers, within what the relay takes' ($r.outline.Count -ge 20 -and $r.outline.Count -le 60 -and @($r.walls).Count -ge 3 -and @($r.walls).Count -le 6 -and @($lines | ForEach-Object { $_ } | Where-Object { $_ -isnot [int] -and $_ -isnot [long] }).Count -eq 0) "outline $($r.outline.Count) walls $(@($r.walls | ForEach-Object { $_.Count }) -join ',')"
    Check 'a door: in whole px from the middle, its way as 0 to 359 degrees, its width and missions' (@($r.doors).Count -eq 1 -and @($r.doors)[0].Count -eq 5 -and @($r.doors)[0][2] -eq 0 -and @($r.doors)[0][3] -eq 30 -and @($r.doors)[0][4] -eq 2) ($r.doors | ConvertTo-Json -Compress)
    # The door stands on the outline's right end.
    $x = 0; $right = -999; for ($i = 0; $i -lt $r.outline.Count; $i += 2) { $x += $r.outline[$i]; $right = [math]::Max($right, $x) }
    Check 'the outline runs along the wall, where the door is' ([math]::Abs($right - @($r.doors)[0][0]) -le 1) "$right, door $(@($r.doors)[0][0])"
    Import-Module (Join-Path $root 'helper/Pantheon.TileShare.psm1') -Force -DisableNameChecking
    $sent = & (Get-Module Pantheon.TileShare) { param($s) $o = Read-PantheonTileShareTiles -Settings $s; @(foreach ($k in $o.Keys) { foreach ($t in $o[$k]) { (ConvertTo-PantheonTileShareText -Tile $t).Length -gt 100 } }) -join ',' } ([pscustomobject]@{ DataRoot = $scratch })
    Check 'the sending side takes them as they are' ($sent -eq 'True,True') $sent
    # Two PCs: the same room turned another way and drawn from other looks; and another room.
    $score = @(foreach ($k in 0..5) { $kind = $k % 2; [math]::Round($made::Same($(if ($kind) { $b } else { $a }), $made::Room($kind, 37 + 50 * $k, 1, 40 + $k), 0, 0)[0], 2) })
    Check 'another PC''s record of the room, turned any way, is known as the same (0.8 and up)' (@($score | Where-Object { $_ -lt 0.8 }).Count -eq 0) ($score -join ' ')
    $other = [math]::Round($made::Same($a, $b, 0, 0)[0], 2); Check 'another room is not' ($other -lt 0.7) $other
    # (Counted within 4 cells; a drawn line is 3 or 4 wide, so 1 cannot be reached.)
    $own = @($a, $b | ForEach-Object { [math]::Round($made::Own($_), 2) }); Check 'the lines lie on the drawing they were made of' (@($own | Where-Object { $_ -lt 0.7 }).Count -eq 0) ($own -join ' ')
    # Written again only for news; kept in the library's file; the scale once three missions agree.
    $was = (Get-Item -LiteralPath $file).LastWriteTimeUtc; Start-Sleep -Milliseconds 30; $back = [Pantheon.TileLib]::From($lib.Bytes()); $kept = @($back.Tiles[0].Lines).Count; $back.WriteReady($file)
    Check 'the library keeps the lines, and the same tiles are not written again' ($kept -ge 4 -and (Get-Item -LiteralPath $file).LastWriteTimeUtc -eq $was) $kept
    $back.AddScale(0.51); $back.AddScale(0.505); $two = $back.Scale; $back.AddScale(0.9); $three = $back.Scale; $back.AddScale(0.5); $back.AddScale(0.503); $back = [Pantheon.TileLib]::From($back.Bytes()); $back.WriteReady($file)
    Check 'the size of a metre goes along once three missions agree on it, whatever one of them says' ($two -eq 0 -and $three -eq 0 -and [math]::Abs($back.Scale - 0.505) -lt 0.001 -and @((([IO.File]::ReadAllText($file)) | ConvertFrom-Json).sets.Lua_MadeUpShip)[0].scale -in 50, 51) "$two $three $($back.Scale)"
    # The planet a tile is listed under stays, also when another one overtakes it: in two sets it would show that one PC sent both.
    foreach ($k in 1..5) { $back.Tiles[0].Seen('Mars') }; $back.WriteReady($file); $libFile = Join-Path $scratch 'page.bin'; [IO.File]::WriteAllBytes($libFile, $back.Bytes()); $sets = @((([IO.File]::ReadAllText($file)) | ConvertFrom-Json).sets.PSObject.Properties | ForEach-Object { $_.Name })
    $page = ('[' + ([regex]::Match([Pantheon.TileLib]::Page($libFile), '\{"ref":"made-up_1001".*?"places":\[.*?\]').Value) + '}]' | ConvertFrom-Json)[0]
    Check 'a tile seen on two planets shows both and stays listed under the first' (($sets -join ',') -ceq 'KuvaFortress_MadeUpBase,Lua_MadeUpShip' -and ($page.places -join ',') -ceq 'Lua,Mars' -and $page.tileset -ceq 'Lua_MadeUpShip') "$($sets -join ',') $($page.places -join ',') $($page.tileset)"
    # The way it goes after a mission: the library's file read, saved with news, and the list written beside its folder.
    Remove-Item -LiteralPath $file; $path = Join-Path $scratch 'tiles/library/tiles.bin'; [void](New-Item -ItemType Directory (Split-Path $path)); [IO.File]::WriteAllBytes($path, $lib.Bytes())
    $wide = New-Object Pantheon.TrailWide; $wide.LibPath = $path; $wide.OpenLib(); $wide.Lib.Known = 1; $wide.GetType().GetMethod('LibSave', [Reflection.BindingFlags]'NonPublic,Instance').Invoke($wide, $null)
    Check 'saving the library after a mission writes the list' ((Test-Path -LiteralPath $file) -and [IO.File]::ReadAllText($file) -ceq $text -and $wide.LibError -eq '') $wide.LibError
    $back.Tiles.Clear(); $back.WriteReady($file); Check 'none ready any more: the list is empty' ([IO.File]::ReadAllText($file) -ceq '{"sets":{}}')
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force }
"$($script:n - $script:bad) of $script:n finished tile checks passed"
exit [int][bool]$script:bad
