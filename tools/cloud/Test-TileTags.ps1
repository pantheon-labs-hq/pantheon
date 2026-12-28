# What happens in a map tile (helper/PantheonTileTags.cs, app/data/tile-tags.json): which mission events mark a tile, which
# tile an event falls in, what several missions add up to, and that a person's word stays. Made-up missions and tiles only.
# Exit code 1 when a check fails. Runs in the cloud (tools/test-cloud.sh tiles) and from tools/Test-Pantheon.ps1.
param([string]$Helper = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
if (-not $Helper) { $Helper = Join-Path $root 'helper' }
$test = @'
using System.Linq;
using System.Reflection;
namespace Pantheon {
public static class TagTest {
    const BindingFlags Any = BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.Instance;
    // A map of two rooms side by side, 60 x 40 cells each: the left one is the tile "aaaaaaaaaaaa" turned by a quarter, the right one no known tile. The
    // player walks from the left into the right, a place a second. Returns what TagRooms made of the events.
    public static TileTaught Rooms(TagEvent[] events, bool became, bool drawn, bool told, bool log)
    {
        var p = new TrailWide.Plan { W = 130, H = 50, X0 = 10, Y0 = 20, Wall = new byte[130 * 50], Room = new int[130 * 50], Rooms = 2 };
        for (int y = 5; y < 45; y++) for (int x = 2; x < 128; x++) if (x < 62) p.Room[y * 130 + x] = 1; else if (x > 67) p.Room[y * 130 + x] = 2;
        var w = new TrailWide { Lib = new TileLib(), TagMission = "MT_INTEL" }; w.TagEvents.AddRange(events); if (became) w.Lib.Moves.Add(new TileMove { From = "aaaaaaaaaaaa", To = "bbbbbbbbbbbb", Turn = 90, X = 3, Y = 5, Told = told });
        // drawn: a finished tile, whose drawing went into the map and is let go before the events are placed (TileDraw.Put).
        var lies = new TileLaid { K = new TileSheet { Ref = "aaaaaaaaaaaa", W = 40, H = 60, V = new byte[2400], C = Enumerable.Repeat((byte)1, 2400).ToArray() }, Room = 1, X = 26, Y = 32, Turn = 90 }; if (drawn) { p.Laid.Add(lies); TileDraw.Put(p); }
        var pt = typeof(TrailWide).GetNestedType("Panel", BindingFlags.NonPublic); var panel = Activator.CreateInstance(pt); var run = new List<TrailWide.Spot>(); for (int i = 0; i <= 50; i++) run.Add(new TrailWide.Spot { X = 14 + i, Y = 32, At = 1000000 + 1000 * i, To = 1000400 + 1000 * i });
        pt.GetField("P", Any).SetValue(panel, p); pt.GetField("Path", Any).SetValue(panel, new List<List<TrailWide.Spot>> { run }); pt.GetField("On", Any).SetValue(panel, new List<TileLaid> { lies });
        ((System.Collections.IList)typeof(TrailWide).GetField("panels", Any).GetValue(w)).Add(panel); // (log: the log's places hold on this map, a metre is a map px, z runs up)
        if (log) { w.LogOn = 0; typeof(TrailWide).GetField("logFit", Any).SetValue(w, new double[] { 9, 1, 0, 0, 0 }); } typeof(TrailWide).GetMethod("TagRooms", Any).Invoke(w, null); return (TileTaught)typeof(TrailWide).GetField("taught", Any).GetValue(w);
    }
    // A room of w x h map px with some doors, as the library keeps it (two cells to a px); cross: a second one across it.
    public static string Shape(int w, int h, int doors, bool cross)
    {
        int n = 2 * Math.Max(w, h); var t = new TileSheet { W = n, H = n, V = new byte[n * n], C = new byte[n * n] }; for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) { int a = Math.Abs(2 * x + 1 - n), b = Math.Abs(2 * y + 1 - n); if ((a < 2 * w && b < 2 * h) || (cross && a < 2 * h && b < 2 * w)) t.C[y * n + x] = 1; }
        for (int i = 0; i < doors; i++) t.Doors.Add(new TileDoor()); return TileLib.Shape(t);
    }
    // A kept map as its picture: an L-shaped room (floor, and walls round it) on the ground behind, shift px to the right.
    public static TileTagFill.Picture Drawn(int shift)
    {
        var p = new TileTagFill.Picture { W = 420, H = 260 }; p.Px = new byte[4 * p.W * p.H]; Func<int, int, bool> on = delegate(int x, int y) { x -= shift; return (x >= 40 && x < 240 && y >= 40 && y < 120) || (x >= 40 && x < 110 && y >= 40 && y < 210); };
        for (int y = 0; y < p.H; y++) for (int x = 0; x < p.W; x++) { bool edge = false; if (on(x, y)) for (int d = -4; d <= 4 && !edge; d++) edge = !on(x + d, y) || !on(x, y + d); var c = edge ? TrailWide.Wall : on(x, y) ? TrailWide.Floor : TrailWide.Ground; int i = 4 * (y * p.W + x); p.Px[i] = c.B; p.Px[i + 1] = c.G; p.Px[i + 2] = c.R; p.Px[i + 3] = 255; }
        return p;
    }
    public static void Pictures() { TileTagFill.Load = delegate(string file) { return Drawn(file.Contains("2000000000000") ? 60 : 0); }; }
    // A library that knows that room, by the ref "aaaaaaaaaaaa".
    public static void Library(string file)
    {
        var cut = TrailWide.Cut((TrailWide.Sharp)typeof(TileTagFill).GetMethod("Lines", BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, new object[] { Drawn(0), 0, 0, 420, 260, 2.0 })); double x, y; int room = cut.Room[(int)((80 / 2.0 - cut.Y0) * 2) * cut.W + (int)((80 / 2.0 - cut.X0) * 2)]; var t = TileLib.Sample(cut, room, out x, out y); t.Ref = "aaaaaaaaaaaa"; t.Missions = 1; var l = new TileLib(); l.Tiles.Add(t);
        Directory.CreateDirectory(Path.GetDirectoryName(file)); File.WriteAllBytes(file, l.Bytes());
    }
    // The tile of that library drawn dimly, and a clear drawing of it that lies turned: the clear one takes its place (TileLib.Merge). How far
    // the move that is told puts a place from where the tile's door went, map px; -1 when nothing was told.
    public static double Redrawn(string file)
    {
        var l = TileLib.From(File.ReadAllBytes(file)); var k = l.Tiles[0]; var t = k.Copy(); for (int i = 0; i < k.V.Length; i++) { k.V[i] = (byte)(k.V[i] / 3 + 40); if (k.C[i] > 0) k.C[i] = 60; } k.Q = 0; k.Lines = null; k.Pts = null; k.Near = null; k.Doors.Clear(); k.Doors.Add(new TileDoor { X = 17, Y = -9, Long = 8, N = 1 }); t.Doors.Clear();
        typeof(TileLib).GetMethod("Merge", Any).Invoke(l, new object[] { k, t, new TileFit { Score = 1, Turn = 90, X = 6, Y = -4 } }); if (l.Moves.Count != 1 || l.Moves[0].From != k.Ref || l.Moves[0].To != k.Ref) return -1; double x = 17, y = -9; l.Moves[0].Point(ref x, ref y); return Math.Abs(x - k.Doors[0].X) + Math.Abs(y - k.Doors[0].Y) + (Math.Abs(x - 17) < 1 ? 1000 : 0);
    }
    // The library's one tile, not finished, with a tileset and a planet.
    public static void Placed(string file) { var l = TileLib.From(File.ReadAllBytes(file)); var t = l.Tiles[0]; t.Set = "MadeUpShip"; t.Seen("Lua"); t.Full = false; File.WriteAllBytes(file, l.Bytes()); }
    public static TileTaught Mission(string type, string[] seen, params string[] tags)
    {
        var t = new TileTaught { Mission = type }; foreach (string s in seen) t.Seen.Add(s); foreach (string s in tags) { var q = s.Split(' '); if (q.Length < 4) continue; t.Tags.Add(new KeyValuePair<string, TileTag>(q[0], new TileTag { Kind = q[1], Mission = type })); for (int i = 2; i + 1 < q.Length; i += 2) t.Tags[t.Tags.Count - 1].Value.Spots.Add(new TileSpot { X = int.Parse(q[i].TrimEnd('!')), Y = int.Parse(q[i + 1]), N = 1, Own = q[i].EndsWith("!") }); } return t;
    }
    public static void Learn(string lib, TileTaught now, TileTaught before, string from, string to) { now.Moves.Clear(); if (!string.IsNullOrEmpty(from)) now.Moves.Add(new TileMove { From = from, To = to, Turn = 90, X = 100, Y = 0 }); TileTags.Use(); TileLib.Teach(lib, now, before); }
}
}
'@
# One file: every file's own 'using' lines first, then their code.
$all = @('PantheonTrailWide.cs', 'PantheonTileLib.cs', 'PantheonTileCommon.cs', 'PantheonTileTags.cs', 'PantheonTileTagFill.cs' | ForEach-Object { [System.IO.File]::ReadAllText((Join-Path $Helper $_)) }) + $test
$use = [regex]'(?m)^using [A-Za-z.]+;\r?$'
$src = ((@($all | ForEach-Object { $use.Matches($_) | ForEach-Object { $_.Value.Trim() } }) | Select-Object -Unique) -join "`n") + "`n" + (@($all | ForEach-Object { $use.Replace($_, '') }) -join "`n")
$refs = $(if ($PSVersionTable.PSVersion.Major -ge 6) { @(Get-ChildItem -LiteralPath (Join-Path $PSHOME 'ref') -Filter '*.dll' | ForEach-Object { $_.FullName }) + @('System.Drawing.Common.dll', 'System.Private.Windows.Core.dll' | ForEach-Object { Join-Path $PSHOME $_ } | Where-Object { Test-Path -LiteralPath $_ }) } else { @('System.Drawing', 'System.Core') })
Add-Type -TypeDefinition $src -Language CSharp -ReferencedAssemblies $refs -IgnoreWarnings -WarningAction SilentlyContinue
Import-Module (Join-Path $Helper 'Pantheon.Tiles.psm1') -Force -DisableNameChecking; Import-Module (Join-Path $Helper 'Pantheon.Trail.psm1') -DisableNameChecking
$script:n = 0; $script:bad = 0
function Check { param([string]$What, [bool]$Ok, $More = '') $script:n++; if (-not $Ok) { $script:bad++; "FAIL $What $More" } }
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('tile-tags-' + [guid]::NewGuid().ToString('N')); $lib = Join-Path $scratch 'tiles/library/tiles.bin'; $file = Join-Path $scratch 'tiles/library/tags.json'
$A = 'aaaaaaaaaaaa'; $B = 'bbbbbbbbbbbb'
$tags = { param($Tile) $d = [Pantheon.TileTags]::Page($lib) | ConvertFrom-Json; if ($d.PSObject.Properties[$Tile]) { @($d.$Tile) } else { @() } }
$say = { param($List) (@($List) | ForEach-Object { "$($_.kind)/$($_.mission)/$($_.by)/$($_.n) of $($_.of)$(if ($_.PSObject.Properties['spots']) { '@' + ((@($_.spots) | ForEach-Object { "$($_[0]),$($_[1])x$($_[2])$(if ($_[3]) { '!' })$(@('', '+', '-')[$_[4]])" }) -join '@') })" }) -join ' ' }
try {
    # ---- the list of kinds
    $kinds = @(Get-PantheonTileTagKinds); $ids = @($kinds | ForEach-Object { $_.id })
    Check 'the kinds: each id once, in shape, with a name and a line on it' (@($ids | Select-Object -Unique).Count -eq $ids.Count -and -not @($kinds | Where-Object { $_.id -cnotmatch '^[a-z][a-z-]{0,31}$' -or -not $_.name -or -not $_.about -or @($_.missions | Where-Object { $_ -cnotmatch '^MT_[A-Z_]{1,36}$' }).Count }).Count)
    Check 'the kinds that are learned without a rule of their own are there' ($ids -ccontains 'start' -and $ids -ccontains 'extraction')

    # ---- which events mark a tile
    $ev = @(@{ at = 5000; kind = 'objective'; text = 'Vault A cracked undetected (1 of 3)' }, @{ at = 6000; kind = 'boss'; text = 'Violence killed after 12 s' }, @{ at = 7000; kind = 'boss'; text = 'Made Up Boss: beaten' }, @{ at = 8000; kind = 'objective'; text = 'Excavator 1 set down' }, @{ at = 9000; kind = 'defence'; text = 'The engineer stopped: defend it (point 1)' })
    $of = { param($Type, $Squad, $Client, $Off) (@(Get-PantheonTileTagEvents -Mission @{ type = $Type; squad = $Squad; client = $Client; spawnedAt = 1000; extractAt = 9500 } -Events $ev -ClockOff $Off) | ForEach-Object { "$($_.kind) $($_.at)" }) -join ', ' }
    $r = & $of 'MT_INTEL' 1 $false 200; Check 'alone in a Spy: the start, the extraction, the vault, by the PC''s clock' ($r -ceq 'start 1200, extraction 9700, dig-site 8200, spy-vault 5200, spy-console 5200, engineer-stop 9200') $r
    $r = & $of 'MT_INTEL' 3 $false $null; Check 'with others: who did a step is not known, so only the start and the extraction' ($r -ceq 'start 1000, extraction 9500') $r
    $r = & $of 'MT_INTEL' 3 $true $null; Check 'a client may have joined late: no start' ($r -ceq 'extraction 9500') $r
    $r = & $of 'MT_INTEL' 0 $false $null; Check 'a squad that is not known counts as one with others, and gives no start' ($r -ceq 'extraction 9500') $r
    $r = & $of 'MT_ASSASSINATION' 1 $false $null; Check 'a boss arena by the mission''s own boss, never by one that roams' ($r -match 'boss-arena 7000' -and $r -notmatch '6000') $r
    $named = @(@{ at = 5000; kind = 'objective'; text = 'Odd words'; mark = 'prison-cell'; step = 'once'; who = 'you' }, @{ at = 5500; kind = 'objective'; text = 'Odd words'; mark = 'prison-cell'; step = 'once'; who = 'mate' }, @{ at = 5600; kind = 'objective'; text = 'Odd words'; mark = 'prison-cell'; step = 'lost'; who = 'you' })
    $r = @(foreach ($squad in 1, 3) { (@(Get-PantheonTileTagEvents -Mission @{ type = 'MT_RESCUE'; squad = $squad; client = $true; spawnedAt = 0; extractAt = 0 } -Events $named) | ForEach-Object { "$($_.kind) $($_.at)" }) -join ',' }) -join ' / '
    Check 'an event the log''s reader names teaches by its mark and step; in a squad only what the player did' ($r -ceq 'prison 5000,prison 5500 / prison 5000') $r
    $r = @(foreach ($who in 'you', 'mate') { @(Get-PantheonTileTagEvents -Mission @{ type = 'MT_INTEL'; squad = 2; client = $true; spawnedAt = 0; extractAt = 0 } -Events @(@{ at = 8000; kind = 'objective'; text = 'x'; mark = 'extraction-open'; step = 'end'; who = $who }, @{ at = 7000; kind = 'objective'; text = 'Extraction is open'; mark = 'extraction-open'; step = 'start' })).Count }) -join ' '
    Check 'reaching the way out marks the extraction, when it was the player' ($r -ceq '1 0') $r
    Check 'no mission type: nothing is learned' (@(Get-PantheonTileTagEvents -Mission @{ type = ''; squad = 1; client = $false; spawnedAt = 1000; extractAt = 9500 } -Events $ev).Count -eq 0)

    # ---- which tile an event falls in
    $e = { param($At, $Kind, $Within = 3000) New-Object Pantheon.TagEvent -Property @{ At = $At; Kind = $Kind; Within = $Within } }
    $t = [Pantheon.TagTest]::Rooms(@((& $e 1002000 'spy-vault'), (& $e 1040000 'alarm-panel'), (& $e 990000 'start' 20000), (& $e 1090000 'extraction')), $false, $false, $true, $false)
    $places = { param($T) (@($T.Tags) | ForEach-Object { "$($_.Key) $($_.Value.Kind) " + ((@($_.Value.Spots) | ForEach-Object { "$($_.X),$($_.Y)$(if ($_.Own) { '!' })" }) -join ' ') }) -join '; ' }; $r = & $places $t
    # (16 - 26, 0) on the map; the tile lies turned by 90, so in its own drawing that is (0, 10)
    Check 'an event marks the known tile the player was in, its place turned as the tile is kept; none in an unknown room or too far off in time' ($r -ceq "$A spy-vault 0,10; $A start ") $r
    $why = ''; try { $t = [Pantheon.TagTest]::Rooms(@((& $e 1002000 'spy-vault'), (& $e 1000000 'start')), $false, $true, $true, $false); $r = (@($t.Tags) | ForEach-Object { "$($_.Key) $($_.Value.Kind)" }) -join '; ' } catch { $r = "threw: $($_.Exception.InnerException.Message)" }
    Check 'a finished tile, drawn into the map already, learns as well (its map failed here once)' ($r -ceq "$A spy-vault; $A start") $r
    $t = [Pantheon.TagTest]::Rooms(@((& $e 1002000 'spy-vault'), (& $e 1012000 'spy-vault'), (& $e 1003000 'spy-vault')), $true, $false, $true, $false); $r = & $places $t
    # (0, 10) and (0, 0) on the tile it was; turned by 90 and moved by (3, 5) on the one it is. The third lies within a step of the first.
    Check 'a tile that turned out to be another one: the mark goes there with all its places of the mission, each once' ($r -ceq "$B spy-vault -7,5 3,5") $r
    $t = [Pantheon.TagTest]::Rooms(@((& $e 1002000 'spy-vault')), $true, $false, $false, $false); $r = & $places $t; Check 'the same, when it is not known which way round it lies: no place' ($r -ceq "$B spy-vault ") $r
    $own = { param($Kind, $X, $Z, $Far = $false, $Area = $false) [Pantheon.TagEvent]::Of(@{ at = 1002000; kind = $Kind; within = 3000; pos = [double[]]@($X, 7, $Z); far = $Far; area = $Area }) }
    $list = @((& $own 'conduit' 30 -36), (& $own 'life-support-tower' 30 -30 $true), (& $own 'console' 60 -32), [Pantheon.TagEvent]::Of(@{ at = 1002000; kind = 'boss-arena'; within = 3000; area = $true }))
    $r = & $places ([Pantheon.TagTest]::Rooms($list, $false, $false, $true, $true)); Check 'a place out of the log is the thing''s own; one in no known tile falls back on the player''s tile, without a place' ($r -ceq "$A conduit 4,-4!; $A life-support-tower -2,-4!; $A console ; $A boss-arena ") $r
    $r = & $places ([Pantheon.TagTest]::Rooms($list, $false, $false, $true, $false)); Check 'where the log''s places do not hold on the map: the tile alone, and nothing for a thing away from the player' ($r -ceq "$A conduit ; $A console ; $A boss-arena ") $r

    # ---- a tile's general kind, by its shape
    $r = @([Pantheon.TagTest]::Shape(60, 12, 2, $false), [Pantheon.TagTest]::Shape(80, 14, 3, $true), [Pantheon.TagTest]::Shape(60, 50, 1, $false), [Pantheon.TagTest]::Shape(22, 18, 2, $false), [Pantheon.TagTest]::Shape(22, 18, 1, $false), [Pantheon.TagTest]::Shape(120, 60, 4, $false)) -join ' '
    Check 'long and narrow, crossing hallways, a big room, a connector, a little room with one way in' ($r -ceq 'hallway hallway big-room small-connector little-room big-room') $r
    Check 'the four are in the list of kinds' (-not @('hallway', 'big-room', 'small-connector', 'little-room' | Where-Object { $ids -cnotcontains $_ }).Count)

    # ---- over several missions
    $one = [Pantheon.TagTest]::Mission('MT_INTEL', @($A), @("$A spy-vault 10 0")); [Pantheon.TagTest]::Learn($lib, $one, $null, '', '')
    [Pantheon.TagTest]::Learn($lib, $one, $one, '', ''); $r = & $say (& $tags $A); Check 'a mission whose map is made twice teaches once' ($r -ceq 'spy-vault/MT_INTEL//1 of 1@10,0x1') $r
    [Pantheon.TagTest]::Learn($lib, [Pantheon.TagTest]::Mission('MT_INTEL', @($A), @("$A spy-vault 14 2 60 -30")), $null, '', ''); [Pantheon.TagTest]::Learn($lib, [Pantheon.TagTest]::Mission('MT_INTEL', @($A), @()), $null, '', ''); [Pantheon.TagTest]::Learn($lib, [Pantheon.TagTest]::Mission('MT_SURVIVAL', @($A, $B), @("$A start 1 1")), $null, '', '')
    $r = & $say (& $tags $A); Check 'counted by mission type; places close together are one, in the middle of them, others stay apart, the most seen first' ($r -ceq 'spy-vault/MT_INTEL//2 of 3@12,1x2@60,-30x1 start/MT_SURVIVAL//1 of 1@1,1x1') $r
    # a tile of its own for the rules of places
    $C = 'cccccccccccc'; $teach = { param($Tag, $Before = $null) $m = [Pantheon.TagTest]::Mission('MT_INTEL', @($C), @("$C $Tag")); [Pantheon.TagTest]::Learn($lib, $m, $Before, '', ''); $m }; $first = & $teach 'conduit 0 0 40 40'
    [void](& $teach 'conduit 3! 1'); $r = & $say (& $tags $C); Check 'the thing''s own place counts over where a player stood' ($r -ceq 'conduit/MT_INTEL//2 of 2@3,1x2!@40,40x1') $r
    [void](& $teach 'conduit -1 0'); $r = & $say (& $tags $C); Check 'and a player''s later place does not move it' ($r -ceq 'conduit/MT_INTEL//3 of 3@3,1x3!@40,40x1') $r
    $again = [Pantheon.TagTest]::Mission('MT_INTEL', @($C), @("$C conduit 0 0 80 0")); [Pantheon.TagTest]::Learn($lib, $again, $first, '', ''); $r = & $say (& $tags $C); Check 'a mission whose map comes out otherwise the second time: its first places go' ($r -ceq 'conduit/MT_INTEL//3 of 3@3,1x3!@80,0x1') $r
    # its drawing turns by 90 and shifts by (100, 0): so do the places; made again, the library starts from the old drawing
    $turn = [Pantheon.TagTest]::Mission('MT_INTEL', @($C), @("$C conduit 99 3")); [Pantheon.TagTest]::Learn($lib, $turn, $null, $C, $C); $r = & $say (& $tags $C); Check 'a better drawing of the tile that lies otherwise: its places go along' ($r -ceq 'conduit/MT_INTEL//4 of 4@99,3x4!@100,80x1') $r
    $made = [Pantheon.TagTest]::Mission('MT_INTEL', @($C), @("$C conduit 99 3")); [Pantheon.TagTest]::Learn($lib, $made, $turn, $C, $C); $r = & $say (& $tags $C); Check 'and only once when that map is made twice' ($r -ceq 'conduit/MT_INTEL//4 of 4@99,3x4!@100,80x1') $r
    $many = [Pantheon.TagTest]::Mission('MT_INTEL', @($C), @("$C console " + ((0..39 | ForEach-Object { "$(20 * $_) 0" }) -join ' '))); [Pantheon.TagTest]::Learn($lib, $many, $null, '', ''); Check 'at most 16 learned places of one mark' (@((& $tags $C) | Where-Object { $_.kind -ceq 'console' } | ForEach-Object { $_.spots }).Count -eq 16)
    Check 'no date, mission time or path in the file' ([IO.File]::ReadAllText($file) -notmatch '\d{6,}|name|squad')

    # ---- the missions kept from before
    $home1 = Join-Path $scratch 'made-up-account'; $trails = Join-Path $home1 'trails'; [void](New-Item -ItemType Directory -Force -Path $trails); $old = Join-Path $scratch 'before/library/tiles.bin'; [Pantheon.TagTest]::Library($old)
    $r = [Pantheon.TagTest]::Redrawn($old); Check 'a clearer drawing that lies otherwise takes a tile''s place: the move told puts a place where the doors go' ($r -ge 0 -and $r -lt 0.01) $r
    [Pantheon.TagTest]::Pictures()
    $rows = @(foreach ($id in 1000000000000, 2000000000000, 3000000000000, 4000000000000) {
        $shift = $(if ($id -eq 2000000000000) { 60 } else { 0 }); [IO.File]::WriteAllText((Join-Path $trails "$id.map.png"), 'x')
        [IO.File]::WriteAllText((Join-Path $trails "$id.path.json"), $(if ($id -eq 3000000000000) { '{"k":2,' } else { '{"w":420,"h":260,"k":2,"whole":true,"panels":[{"x":0,"y":0,"w":420,"h":260,"pageMs":' + $id + ',"pieces":[[' + (80 + $shift) + ',80,' + (200 + $shift) + '.5,80,' + (80 + $shift) + ',180]],"times":[[0,10,20.5]],"left":[[1,11,21]],"start":[1,2]}]}' }))
        [pscustomobject]@{ startedAt = $id; mapLayer = "$id.map.png"; pathLayer = "$id.path.json"; clockOffMs = 100; events = @([pscustomobject]@{ at = $id + 20000; kind = 'objective'; text = 'Vault B cracked undetected (1 of 3)' }) } })
    $rows += [pscustomobject]@{ startedAt = 5000000000000; mapLayer = '5000000000000.map.png'; pathLayer = '5000000000000.path.json'; taught = $true }; $rows += [pscustomobject]@{ startedAt = 6000000000000; mapLayer = $null; pathLayer = $null }
    # One Pantheon followed only from its 100th second on, as after a restart in the mission: it says so in its row or, kept before, in its path.
    $late = 7000000000000; [IO.File]::WriteAllText((Join-Path $trails "$late.map.png"), 'x'); [IO.File]::WriteAllText((Join-Path $trails "$late.path.json"), '{"k":2,"panels":[{"pageMs":' + ($late + 200000) + '},{"pageMs":' + ($late + 100000) + '}]}')
    $rows += [pscustomobject]@{ startedAt = $late; mapLayer = "$late.map.png"; pathLayer = "$late.path.json" }
    Check 'a trail that began over 90 s into its mission is late, one a minute in is not' ((Get-PantheonTrailLate -StartedAt $late -Path (Join-Path $trails "$late.path.json")) -eq 100 -and (Get-PantheonTrailLate -StartedAt $late -Pages @(($late + 300000), ($late + 60000))) -eq 0 -and (Get-PantheonTrailLate -StartedAt $late) -eq 0)
    [IO.File]::WriteAllLines((Join-Path $home1 'missions.jsonl'), [string[]]@(foreach ($id in 1000000000000, 2000000000000, 3000000000000, 5000000000000, 7000000000000) { '{"id":"m","sessionStartedAt":1,"startedAt":' + ($id + 900) + ',"missionType":"MT_INTEL","joinedInProgress":false,"spawnedAt":' + $id + ',"extractAt":null,"squadMax":1}' }))
    $left = @(Get-PantheonTileTagMissions -Folder $trails -Rows $rows); Check 'kept missions that can still teach: with a map and a line in the ledger, not one that taught by itself' ($left.Count -eq 3 -and $left[0].Mission -ceq 'MT_INTEL' -and ((@($left[0].Events) | ForEach-Object { "$($_.Kind) $($_.At - 1000000000000)" }) -join ', ') -ceq 'start 100, spy-vault 20100, spy-console 20100') (@($left | ForEach-Object { $_.Id }) -join ' ')
    [Pantheon.TileTags]::Use(); [void][Pantheon.TileTagFill]::Begin($old, [Collections.Generic.List[Pantheon.TagMissionKept]]$left); for ($i = 0; $i -lt 600 -and [Pantheon.TileTagFill]::State()[0]; $i++) { Start-Sleep -Milliseconds 100 }
    $r = ([Pantheon.TileTagFill]::State() -join ' ') + ' ' + (@(([Pantheon.TileTags]::Page($old) | ConvertFrom-Json).$A | ForEach-Object { "$($_.kind) $($_.n)/$($_.of) $(if ($_.PSObject.Properties['spots']) { @($_.spots | ForEach-Object { $_ -join ',' }) -join ' ' })" }) -join '; ')
    Check 'they are read once each: the room is known again, also elsewhere on the map, and its marks lie where the events were; a damaged one is only counted' ($r -match '^0 3 3 6 1 start 2/2 -?\d+,-?\d+,2,0,0; spy-vault 2/2 ; spy-console 2/2 -?\d+,-?\d+,2,0,0$') $r
    $m = @(([Pantheon.TileTags]::Page($old) | ConvertFrom-Json).$A); Check 'the vault''s console lies 50 px from the start, as on the map' ($m.Count -eq 3 -and [math]::Abs([math]::Sqrt([math]::Pow($m[0].spots[0][0] - $m[2].spots[0][0], 2) + [math]::Pow($m[0].spots[0][1] - $m[2].spots[0][1], 2)) - 50) -lt 3) $r
    Check 'what was read is not read again; what failed is tried again' ((@(Get-PantheonTileTagMissions -Folder $trails -Rows $rows -Done @([Pantheon.TileTagFill]::Read($old)) | ForEach-Object { $_.Id }) -join ' ') -ceq '3000000000000')

    # ---- a person's word
    $ask = { param($Do, $Kind, $Mission = 'MT_INTEL', $Label = '', $At = $null, $To = $null) [Pantheon.TileTags]::Change($lib, $A, $Do, $Kind, $Mission, $Label, $At, $To) }
    Check 'wrong, said by a person' ((& $ask 'no' 'spy-vault') -ceq ''); [Pantheon.TagTest]::Learn($lib, [Pantheon.TagTest]::Mission('MT_INTEL', @($A), @("$A spy-vault 20 4")), $null, '', '')
    Check 'it stays wrong after a mission that shows it again' ((& $say (& $tags $A)) -cmatch 'spy-vault/MT_INTEL/no/3 of 4')
    Check 'taken back: what was learned is there again' ((& $ask 'back' 'spy-vault') -ceq '' -and (& $say (& $tags $A)) -cmatch 'spy-vault/MT_INTEL//3 of 4')
    Check 'one added by a person, any mission, with a letter and a place' ((& $ask 'yes' 'side-room' '' 'B' ([int[]](5, -7))) -ceq '' -and (& $say (& $tags $A)) -cmatch 'side-room//yes/0 of 0@5,-7x0\+')
    Check 'taken back: gone, as nothing was learned of it' ((& $ask 'back' 'side-room' '' 'B') -ceq '' -and (& $say (& $tags $A)) -cnotmatch 'side-room')
    $was = [IO.File]::ReadAllText($file)
    $no = @((& $ask 'yes' 'Bad Kind'), (& $ask 'yes' 'start' 'nonsense'), (& $ask 'yes' 'start' 'MT_INTEL' 'a "b"'), (& $ask 'yes' 'start' 'MT_INTEL' '' ([int[]](5, 9999))), (& $ask 'no' 'prison'), [Pantheon.TileTags]::Change($lib, '../../x', 'yes', 'start', '', '', $null, $null), (& $ask 'spot' 'start'), (& $ask 'spot-move' 'spy-vault' 'MT_INTEL' '' ([int[]](12, 1))), (& $ask 'spot-no' 'spy-vault' 'MT_INTEL' '' ([int[]](500, 1))))
    Check 'what is out of shape is refused and changes nothing' (-not @($no | Where-Object { -not $_ }).Count -and [IO.File]::ReadAllText($file) -ceq $was)
    # one place of a mark
    $now = { $t = @((& $tags $A) | Where-Object { $_.kind -ceq 'spy-vault' }); & $say $t }; [void](& $ask 'spot-no' 'spy-vault' 'MT_INTEL' '' ([int[]](60, -30))); [Pantheon.TagTest]::Learn($lib, [Pantheon.TagTest]::Mission('MT_INTEL', @($A), @("$A spy-vault 59 -30")), $null, '', ''); $r = & $now
    Check 'a place called wrong stays wrong when it is seen again' ($r -cmatch '^spy-vault/MT_INTEL//4 of 5@.*@60,-30x2-$') $r
    [void](& $ask 'spot-back' 'spy-vault' 'MT_INTEL' '' ([int[]](60, -30))); $r = & $now; Check 'the word taken back: a learned place again' ($r -cmatch '@60,-30x2(@|$)') $r
    [void](& $ask 'spot' 'spy-vault' 'MT_INTEL' '' ([int[]](-40, 9))); $r = & $now; Check 'one put in by hand, first of all: that says yes to the mark' ($r -cmatch '^spy-vault/MT_INTEL/yes/4 of 5@-40,9x0\+@') $r
    [void](& $ask 'spot-move' 'spy-vault' 'MT_INTEL' '' ([int[]](-40, 9)) ([int[]](-50, 9))); [void](& $ask 'spot-move' 'spy-vault' 'MT_INTEL' '' ([int[]](60, -30)) ([int[]](90, -30))); $r = & $now
    Check 'moved: one by hand is only there, a learned one is called wrong at its old place' ($r -cmatch '^spy-vault/MT_INTEL/yes/4 of 5@-50,9x0\+@90,-30x0\+@' -and $r -cmatch '@60,-30x2-$' -and $r -cnotmatch '-40,9') $r
    [void](& $ask 'spot-no' 'spy-vault' 'MT_INTEL' '' ([int[]](-50, 9))); [void](& $ask 'spot-no' 'spy-vault' 'MT_INTEL' '' ([int[]](90, -30))); [void](& $ask 'spot-back' 'spy-vault' 'MT_INTEL' '' ([int[]](60, -30))); [void](& $ask 'back' 'spy-vault'); $r = & $now; Check 'one put in by hand is simply gone when it is taken out' ($r -cmatch '^spy-vault/MT_INTEL//4 of 5@' -and $r -cnotmatch '[-+](@|$)|90,') $r
    [void](& $ask 'yes' 'start' 'MT_SURVIVAL'); [Pantheon.TagTest]::Learn($lib, [Pantheon.TagTest]::Mission('MT_CAPTURE', @($B), @()), $null, $A, $B)
    Check 'two tiles that are one: the marks with their places and the person''s word move' (-not @(& $tags $A).Count -and (& $say (& $tags $B)) -cmatch '^spy-vault/MT_INTEL//4 of 5@.*@130,60x2.* start/MT_SURVIVAL/yes/1 of 2@99,1x1$') (& $say (& $tags $B))
    foreach ($i in 1..20) { [Pantheon.TagTest]::Learn($lib, [Pantheon.TagTest]::Mission('MT_INTEL', @($A), @("$A made-up-$('abcdefghijklmnopqrst'[$i - 1]) 0 0")), $null, '', '') }
    Check 'at most 16 on a tile' (@(& $tags $A).Count -eq 16)
    # ---- into the list for other players
    $shareLib = Join-Path $scratch 'share/library/tiles.bin'; [Pantheon.TagTest]::Library($shareLib); $ready = Join-Path $scratch 'share/share-ready.json'; [Pantheon.TileTags]::Use(); [Pantheon.TagTest]::Placed($shareLib)
    [Pantheon.TagTest]::Learn($shareLib, [Pantheon.TagTest]::Mission('MT_INTEL', @($A), [string[]]@("$A spy-vault 10 -4", "$A conduit 5 5 70 0")), $null, '', ''); [Pantheon.TrailWide]::ShareAgain($shareLib)
    Check 'a tile that is not finished stays out for what missions alone taught' (-not (Test-Path -LiteralPath $ready))
    [void][Pantheon.TileTags]::Change($shareLib, $A, 'no', 'spy-vault', 'MT_INTEL', '', $null, $null); foreach ($s in (1, 2), (50, 2)) { [void][Pantheon.TileTags]::Change($shareLib, $A, 'spot', 'side-room', '', 'B', [int[]]$s, $null) }
    [void][Pantheon.TileTags]::Change($shareLib, $A, 'spot-no', 'conduit', 'MT_INTEL', '', [int[]](70, 0), $null)
    for ($i = 0; $i -lt 100 -and -not (Test-Path -LiteralPath $ready); $i++) { Start-Sleep -Milliseconds 100 }; $text = [IO.File]::ReadAllText($ready); $t = @(($text | ConvertFrom-Json).sets.Lua_MadeUpShip)[0]
    Check 'with a person''s word it goes along for its tags alone, by itself after the change' ($t.ref -ceq $A -and $t.tagsOnly -eq 1 -and $t.full -eq 0 -and @($t.outline).Count -gt 6) $text
    Check 'its tags: nothing empty in them, a wrong one too' ($text.Contains('"tags":[{"kind":"spy-vault","mission":"MT_INTEL","n":1,"of":1,"by":"no"},{"kind":"conduit","mission":"MT_INTEL","n":1,"of":1,"at":[5,5],"spots":[[5,5,1]],"gone":[[70,0]]},{"kind":"side-room","label":"B","at":[1,2],"spots":[[1,2,0],[50,2,0]],"by":"yes"}],"tagsOnly":1}')) $text
    [IO.File]::WriteAllText($file, '{"v":1,"tiles":{"x"'); $threw = $false; try { [Pantheon.TagTest]::Learn($lib, $one, $null, '', '') } catch { $threw = $true }
    Check 'a damaged file is not written over' ($threw -and (& $ask 'yes' 'start') -and $null -eq [Pantheon.TileTags]::Page($lib) -and [IO.File]::ReadAllText($file) -ceq '{"v":1,"tiles":{"x"')
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
"$($script:n - $script:bad) of $($script:n) tile tag checks passed"
exit [int][bool]$script:bad
