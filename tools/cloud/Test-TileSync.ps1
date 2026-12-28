# The common map tiles from end to end, on made-up rooms: a set made (tools/Publish-Tiles.ps1), taken by a player's copy
# (helper/Pantheon.TileSync.psm1) from a folder that stands in for the internet, and the reviewed rooms sent
# (tools/Send-ReviewedTiles.ps1) to a repository in the temporary folder. Exit code 1 when a check fails.
$ErrorActionPreference = 'Stop'
# (Windows PowerShell writes a list that came out of a function as { value, Count } otherwise)
if ($PSVersionTable.PSVersion.Major -lt 6) { Remove-TypeData -TypeName System.Array -ErrorAction SilentlyContinue }
$root = Split-Path (Split-Path $PSScriptRoot)
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('tile-sync-' + [guid]::NewGuid().ToString('N')); $web = Join-Path $scratch 'web'; $data = Join-Path $scratch 'data'; $sent = Join-Path $scratch 'sent'
foreach ($d in $web, $data, $sent, (Join-Path $scratch 'shipped')) { [void](New-Item -ItemType Directory $d) }
$env:PANTHEON_TEST = '1'; $env:PANTHEON_TILES_SOURCE = $web; $env:PANTHEON_TILES_SHIPPED = Join-Path $scratch 'shipped'; $env:PANTHEON_TEST_GAME_RUNNING = '0'
$S = [pscustomobject]@{ DataRoot = $data }; $utf8 = New-Object System.Text.UTF8Encoding($false)
$script:bad = 0; $script:n = 0; $clock = [Diagnostics.Stopwatch]::StartNew()
function Check([string]$what, [bool]$ok, $got = '') { $script:n++; if ($env:TILE_TEST_TIMES) { "$([int]$clock.Elapsed.TotalSeconds) s $what" }; if (-not $ok) { $script:bad++; "FAIL $what ($got)" } }
$H = [long]3600000; $T = [long]1800000000000
function Save($to, $what) { [IO.File]::WriteAllText($to, (ConvertTo-Json -Depth 9 -Compress -InputObject $what), $utf8) }
# Two rooms: an L with a side room's wall, and a long hall. A player's version is turned by quarters and moved a little.
$rooms = @{ L = @{ o = @(0, 0, 100, 0, 100, 45, 55, 45, 55, 80, 0, 80); w = @(, @(15, 20, 40, 20)); d = @(@(50, 0, 0, 12, 2), @(0, 40, 90, 12, 2)) }; Hall = @{ o = @(0, 0, 150, 0, 150, 30, 90, 30, 90, 45, 0, 45); w = @(, @(20, 22, 70, 22)); d = @(, @(150, 15, 90, 12, 3)) } }
function Steps([int[]]$p) { $o = @($p[0], $p[1]); for ($i = 2; $i -lt $p.Count; $i += 2) { $o += $p[$i] - $p[$i - 2]; $o += $p[$i + 1] - $p[$i - 1] }; return , $o }
function Room([string]$which, [int]$turn = 0, [int]$move = 0, [int]$q = 90, [int]$bend = 0) {
    $r = $rooms[$which]
    $at = { param($p) $o = @(); for ($i = 0; $i -lt $p.Count; $i += 2) { $x = $p[$i]; $y = $p[$i + 1]; if ($bend -and $x -ge 95) { $x += $bend }; for ($k = 0; $k -lt $turn; $k++) { $x, $y = (-$y), $x }; $o += $x + $move; $o += $y - $move }; , $o }
    $doors = @(foreach ($d in $r.d) { $p = & $at @($d[0], $d[1]); , @($p[0], $p[1], (($d[2] + 90 * $turn) % 360), $d[3], $d[4]) })
    $walls = @(foreach ($w in $r.w) { , (Steps (& $at $w)) })
    return @{ ref = ([guid]::NewGuid().ToString('N')).Substring(0, 12); name = ''; scale = 250; outline = (Steps (& $at $r.o)); walls = $walls; doors = $doors; q = $q; full = 1; looks = 9; missions = 3 }
}
function Players([string]$set, [scriptblock]$make, [int]$count = 4) { Save (Join-Path $sent "$set.json") @{ samples = @(0..($count - 1) | ForEach-Object { @{ pc = "pc$_"; net = "net$_"; day = "2027-01-0$(1 + $_ % 3)"; tiles = @(& $make $_) } }) } }
function Publish([hashtable]$more = @{}) { return @(& (Join-Path $root 'tools/Publish-Tiles.ps1') -Set $web -Samples $sent -NowMs $T @more) }
function Index { return ([IO.File]::ReadAllText((Join-Path $web 'index.json')) | ConvertFrom-Json) }
function SetOf([string]$name) { $e = (Index).sets.$name; return [Pantheon.TileCommon]::Read([IO.File]::ReadAllText((Join-Path $web ($name + '-' + $e.sha256.Substring(0, 16) + '.json')))) }
function Go([long]$at) { return (Invoke-PantheonTileSync -Settings $S -NowMs $at) }
function State { return (Get-PantheonTileSyncState -Settings $S) }
function Page { return , @((Get-PantheonTileSyncText -Settings $S) | ConvertFrom-Json | ForEach-Object { $_ }) }
$common = Join-Path $data 'tiles/common'
try {
    Import-Module (Join-Path $root 'helper/Pantheon.TileSync.psm1') -Force -DisableNameChecking
    Copy-Item (Join-Path $root 'app/data/tiles/*') (Join-Path $scratch 'shipped')
    # ---- a copy before anything is published ----
    Check 'a new copy is due for a look' (Test-PantheonTileSyncDue -Settings $S -NowMs $T)
    Check 'nothing published yet is no problem' ((Go $T).look -eq 'none' -and (State).problem -eq '' -and (State).number -eq 0) (State).problem
    Check 'and it looks once a day' (-not (Test-PantheonTileSyncDue -Settings $S -NowMs ($T + 23 * $H)) -and (Test-PantheonTileSyncDue -Settings $S -NowMs ($T + 24 * $H)))
    Check 'also after the clock was set back' (Test-PantheonTileSyncDue -Settings $S -NowMs ($T - 48 * $H))

    # ---- a set is made ----
    Players 'Hollvania_Vania' { param($i) Room 'L' $i ($i * 3) }; Players 'Lua_Orokin' { param($i) Room 'Hall' $i ($i * 5) } 2
    $said = Publish
    Check 'four players'' room goes out, two players'' waits' ((Index).number -eq 1 -and (Index).sets.Hollvania_Vania.tiles -eq 1 -and -not (Index).sets.PSObject.Properties['Lua_Orokin']) ($said -join ' / ')
    $v = SetOf 'Hollvania_Vania'; Check 'with the star chart''s name and both doors' ($v.Place -cmatch '^H[^o]llvania$' -and $v.Folder -ceq 'Vania' -and $v.Tiles[0].Doors.Length -eq 2 -and $v.Tiles[0].Votes -eq 4) $v.Place
    Check 'nothing new, no new number' (((Publish) -join ' ') -match 'Nothing new' -and (Index).number -eq 1)
    Check 'a picture and a list of the rooms are there' ((Test-Path (Join-Path $web 'pictures/Hollvania_Vania.svg')) -and [IO.File]::ReadAllText((Join-Path $web 'README.md')) -match 'Hollvania_Vania\.svg')

    # ---- a copy takes it ----
    $env:PANTHEON_TEST_GAME_RUNNING = '1'
    Check 'not while Warframe runs' ((Go ($T + 25 * $H)).look -eq 'stopped' -and (State).number -eq 0)
    $env:PANTHEON_TEST_GAME_RUNNING = '0'
    $r = Go ($T + 25 * $H); $p = Page
    Check 'a day later the copy takes it and shows it' ($r.look -eq 'new' -and $r.page -eq 'made' -and (State).number -eq 1 -and (State).tiles -eq 1 -and $p.Count -eq 1 -and $p[0].common -eq 4 -and -not $p[0].reviewed -and $p[0].places[0] -eq $v.Place) "$($r.look) $($r.page) $((State).problem)"
    $stamp = Get-PantheonTileSyncStamp -Settings $S
    Check 'and then rests' ($stamp -ne '' -and -not (Test-PantheonTileSyncDue -Settings $S -NowMs ($T + 26 * $H)) -and (Go ($T + 26 * $H)).page -eq 'same' -and (Get-PantheonTileSyncStamp -Settings $S) -eq $stamp)

    # ---- only what changed ----
    Players 'Lua_Orokin' { param($i) Room 'Hall' $i ($i * 5) }; [void](Publish); $kept = Get-ChildItem $common -Filter 'Hollvania*'; $was = $kept.LastWriteTimeUtc
    Remove-Item (Join-Path $web $kept.Name)
    $r = Go ($T + 50 * $H)
    Check 'the next set: only the new file is fetched' ($r.look -eq 'new' -and (State).number -eq 2 -and (Page).Count -eq 2 -and (Get-ChildItem $common -Filter 'Hollvania*').LastWriteTimeUtc -eq $was) "$($r.look) $((State).problem)"
    Copy-Item $kept.FullName $web

    # ---- damage ----
    Players 'Mars_Grineer' { param($i) Room 'L' $i }; [void](Publish); $f = Get-ChildItem $web -Filter 'Mars_Grineer-*.json'; $good = [IO.File]::ReadAllBytes($f.FullName); $b = $good.Clone(); $b[60] = $b[60] -bxor 1; [IO.File]::WriteAllBytes($f.FullName, $b)
    $r = Go ($T + 75 * $H)
    Check 'a file that is not the one it should be is refused, the old set stays' ($r.look -eq 'failed' -and (State).number -eq 2 -and (State).problem -match 'not the one' -and (Page).Count -eq 2) (State).problem
    Check 'and it tries again after six hours' (-not (Test-PantheonTileSyncDue -Settings $S -NowMs ($T + 80 * $H)) -and (Test-PantheonTileSyncDue -Settings $S -NowMs ($T + 81 * $H)))
    [IO.File]::WriteAllBytes($f.FullName, $good); [void](Go ($T + 81 * $H))
    Check 'then it is taken' ((State).number -eq 3 -and (State).problem -eq '' -and (Page).Count -eq 3) (State).problem
    $x = [IO.File]::ReadAllText((Join-Path $web 'index.json'))
    foreach ($odd in ($x -replace '"number":3', '"number":2'), ($x -replace '"number":3', '"number":900000'), ($x -replace '"Lua_Orokin"', '"../../Lua"'), 'no json', ($x -replace '"bytes":\d+', '"bytes":99999999')) {
        [IO.File]::WriteAllText((Join-Path $web 'index.json'), $odd); [void](Go ($T + 110 * $H)); Check 'a list with a lower number or out of shape changes nothing' ((State).number -eq 3 -and (Page).Count -eq 3) $odd
        Remove-Item (Join-Path $common 'look.json')
    }
    [IO.File]::WriteAllText((Join-Path $web 'index.json'), $x)
    $mine = (Get-ChildItem $common -Filter 'Lua_Orokin-*')[0].FullName; [IO.File]::WriteAllText($mine, 'x'); Import-Module (Join-Path $root 'helper/Pantheon.TileSync.psm1') -Force -DisableNameChecking
    [void](Go ($T + 140 * $H)); Check 'a file damaged on this PC is fetched again' ([IO.File]::ReadAllText($mine).Length -gt 50 -and (State).number -eq 3)

    # ---- the download's own set ----
    Get-ChildItem (Join-Path $scratch 'shipped') | Remove-Item; foreach ($q in (Get-ChildItem $web -Filter '*.json')) { if ($q.Name -match '^(index|.*-[0-9a-f]{16})\.json$') { Copy-Item $q.FullName (Join-Path $scratch 'shipped') } }
    $i = [IO.File]::ReadAllText((Join-Path $scratch 'shipped/index.json')) -replace '"number":3', '"number":4'; [IO.File]::WriteAllText((Join-Path $scratch 'shipped/index.json'), $i)
    Check 'a newer set that came with a download is used at once' ((State).number -eq 4 -and (State).shipped)
    [void](Go ($T + 170 * $H)); Check 'and the fetched one goes from the disk' (-not (Test-Path (Join-Path $common 'index.json')) -and @(Get-ChildItem $common -Filter '*-????????????????.json').Count -eq 0 -and (Page).Count -eq 3)
    Get-ChildItem (Join-Path $scratch 'shipped') | Remove-Item; [void](Go ($T + 200 * $H))

    # ---- the player's own tiles ----
    $sets = New-Object 'System.Collections.Generic.List[Pantheon.CommonSet]'; $sets.Add((SetOf 'Lua_Orokin'))
    $lib = New-Object Pantheon.TileLib; $dx = 0.0; $dy = 0.0; $rm = Room 'Hall' 1 7; $ls = [int[][]]@([int[]]$rm.outline, [int[]]$rm.walls[0]); $own = [Pantheon.TileMatch]::Draw($ls, [ref]$dx, [ref]$dy); $own.Lines = $ls; $own.Ref = 'ownhallownha'; $own.Set = 'Orokin'; $lib.Tiles.Add($own)
    [void](New-Item -ItemType Directory (Join-Path $data 'tiles/library')); [IO.File]::WriteAllBytes((Join-Path $data 'tiles/library/tiles.bin'), $lib.Bytes())
    Check 'a changed library asks for a new page' (Test-PantheonTileSyncDue -Settings $S -NowMs ($T + 201 * $H))
    [void](Go ($T + 201 * $H)); Check 'a room the player has mapped is not shown twice' ((Page).Count -eq 2 -and @((Page) | Where-Object { $_.tileset -eq 'Lua_Orokin' }).Count -eq 0) (Page).Count
    Check 'which is kept, to compare only what changes' ([IO.File]::ReadAllText((Join-Path $common 'mine.txt')) -match "ownhallownha \S+ $($sets[0].Tiles[0].Ref)")

    # ---- reviewed ----
    $repo = Join-Path $scratch 'repo.git'; [void](& git -c init.defaultBranch=master init -q --bare $repo); $ready = Join-Path $scratch 'ready.json'
    $rv = Room 'L' 0 0 89; $rv.reviewed = 1; $rv.doors = @(, $rv.doors[0]); $no = Room 'Hall'
    Save $ready @{ sets = @{ Hollvania_Vania = @($rv, $no) }; retired = @(@{ set = 'Lua_Orokin'; scale = 250; outline = $no.outline; walls = $no.walls }) }
    $would = & (Join-Path $root 'tools/Send-ReviewedTiles.ps1') -File $ready -Repo 'nowhere' -Count; Check 'what would go is said without sending' ($would.sent -eq 1 -and $would.retired -eq 1)
    $a = & (Join-Path $root 'tools/Send-ReviewedTiles.ps1') -File $ready -Repo $repo; $again = & (Join-Path $root 'tools/Send-ReviewedTiles.ps1') -File $ready -Repo $repo
    [IO.File]::WriteAllText((Join-Path $web 'reviewed.json'), ((& git -C $repo show tiles:reviewed.json) -join "`n"))
    $j = [IO.File]::ReadAllText((Join-Path $web 'reviewed.json')) | ConvertFrom-Json
    Check 'only reviewed rooms and wrong pieces are sent, once' ($a.sent -eq 1 -and -not $a.same -and $again.same -and @($j.sets.Hollvania_Vania).Count -eq 1 -and @($j.retired).Count -eq 1) "$($a.sent)"
    Save $ready @{ sets = @{}; retired = @(@{ set = 'Lua_Orokin'; scale = 250; outline = $no.outline; walls = $no.walls }) }
    $why = ''; try { [void](& (Join-Path $root 'tools/Send-ReviewedTiles.ps1') -File $ready -Repo $repo) } catch { $why = $_.Exception.Message }; Check 'a list that lost most reviewed rooms is not sent' ($why -match 'would drop') $why
    $ref = (SetOf 'Hollvania_Vania').Tiles[0].Ref; $said = Publish; $v = SetOf 'Hollvania_Vania'
    Check 'the reviewed room takes the place of the players'', with its own doors alone' ($v.Tiles.Count -eq 1 -and $v.Tiles[0].Reviewed -and $v.Tiles[0].Ref -ceq $ref -and $v.Tiles[0].Doors.Length -eq 1 -and $v.Tiles[0].Q -eq 89) ($said -join ' / ')
    $l = SetOf 'Lua_Orokin'; Check 'a piece found wrong goes, although four players send it' ($l.Tiles.Count -eq 0 -and $l.Retired.Count -eq 1)
    Players 'Hollvania_Vania' { param($i) Room 'L' $i ($i * 3) 97 6 }; [void](Publish); $v = SetOf 'Hollvania_Vania'
    Check 'players can''t move a reviewed border' ($v.Tiles.Count -eq 1 -and $v.Tiles[0].Q -eq 89)
    Players 'Hollvania_Vania' { param($i) Room 'L' $i ($i * 3) 97 1 }; $said = Publish; $v = SetOf 'Hollvania_Vania'
    Check 'but they sharpen it, and its doors stay' ($v.Tiles.Count -eq 1 -and $v.Tiles[0].Q -eq 97 -and $v.Tiles[0].Reviewed -and $v.Tiles[0].Doors.Length -eq 1) ($said -join ' / ')
    $num = (Index).number; Check 'the review does not undo that the next week' (((Publish) -join ' ') -match 'Nothing new' -and (Index).number -eq $num)
    [void](Go ($T + 230 * $H)); Check 'a copy says that it was reviewed' (@((Page) | Where-Object { $_.reviewed }).Count -eq 1)

    # ---- tags (2026-12-28) ----
    # Of a room the owner reviewed, of one they didn't, and of one a player's copy has mapped itself.
    $keep = Join-Path $scratch 'tagcopy'; Copy-Item $web $keep -Recurse; $had = @{}; foreach ($f in Get-ChildItem $sent -Filter '*.json') { $had[$f.Name] = [IO.File]::ReadAllBytes($f.FullName) }; Remove-Item (Join-Path $sent '*.json')
    function Spot([string]$kind, [int]$turn, [int]$move, [int]$x, [int]$y, [hashtable]$more) { for ($k = 0; $k -lt $turn; $k++) { $x, $y = (-$y), $x }; $g = @{ kind = $kind; mission = 'MT_INTEL'; label = 'A'; at = @(($x + $move), ($y - $move)) }; foreach ($k in $more.Keys) { $g[$k] = $more[$k] }; return $g }
    function Places([int]$turn, [int]$move, $list) { $l = @(foreach ($p in $list) { $q = (Spot 'x' $turn $move $p[0] $p[1] @{}).at; , @(@($q) + @($p | Select-Object -Skip 2)) }); return , $l }
    $rv.tags = @(, (Spot 'spy-vault' 0 0 20 60 @{ by = 'yes'; n = 7; of = 9; spots = (Places 0 0 @(@(20, 60, 0), @(45, 60, 0), @(90, 30, 7))) })); $loose = Room 'Hall' 1 7; $loose.tagsOnly = 1; $loose.tags = @((Spot 'boss-arena' 1 7 120 15 @{ by = 'yes'; n = 0; of = 0 }), (Spot 'start' 1 7 10 10 @{ by = 'no'; n = 1; of = 5 }), (Spot 'extraction' 1 7 10 30 @{ by = ''; n = 1; of = 5; gone = (Places 1 7 @(, @(95, 38))) }))
    Save $ready @{ sets = @{ Hollvania_Vania = @(, $rv); Lua_Orokin = @(, $loose) }; retired = @() }
    $would = & (Join-Path $root 'tools/Send-ReviewedTiles.ps1') -File $ready -Repo 'nowhere' -Count; $a = & (Join-Path $root 'tools/Send-ReviewedTiles.ps1') -File $ready -Repo $repo
    $text = (& git -C $repo show tiles:reviewed.json) -join "`n"; [IO.File]::WriteAllText((Join-Path $web 'reviewed.json'), $text); $j = $text | ConvertFrom-Json
    Check 'the owner''s word on tags is sent, without their counts, also of a room not reviewed for its borders' ($would.tagged -eq 1 -and $a.sent -eq 1 -and $a.tagged -eq 1 -and @($j.tagged.Lua_Orokin)[0].tags.Count -eq 3 -and @(@(@($j.sets.Hollvania_Vania)[0].tags[0].spots)[0])[2] -eq 0 -and $text -notmatch ',7\]' -and @($j.sets.Hollvania_Vania)[0].tags[0].by -eq 'yes' -and $text -notmatch '"(n|of|tagsOnly)"') $text
    Players 'Lua_Orokin' { param($i) $r = Room 'Hall' $i ($i * 5); $r.tags = @((Spot 'start' $i ($i * 5) 10 10 @{ n = 2; of = 4 }), (Spot 'extraction' $i ($i * 5) 70 38 @{ n = 3; of = 4; spots = (Places $i ($i * 5) @(@(70, 38, 3), @(40, 20, 1), @(95, 38, 1))) })); $r }
    $said = Publish; $l = (SetOf 'Lua_Orokin').Tiles[0]; $v = (SetOf 'Hollvania_Vania').Tiles[0]; $is = { param($t) (@($t.Tags | ForEach-Object { $_.Kind + $_.Label + $_.Votes + '/' + $_.Often }) -join ' ') }
    Check 'the set has both: what the owner said, and what four players saw, but not what the owner said no to' ((& $is $l) -eq 'boss-arenaA0/0 extractionA4/75' -and (& $is $v) -eq 'spy-vaultA0/0' -and -not $l.Reviewed) "$(& $is $l) | $(& $is $v) | $($said -join ' / ')"
    $x = $l.Tags[1].Spots; Check 'with each spot they agree on, but not one the owner called wrong' ($x.Length -eq 6 -and $x[2] -eq 4 -and $l.Tags[0].Spots.Length -eq 0 -and ($v.Tags[0].Spots -join ',') -match '^(20,60,0,45,60,0)$') "$x | $($v.Tags[0].Spots)"
    Check 'and the next run changes nothing' (((Publish) -join ' ') -match 'Nothing new')
    $first = $S; Copy-Item $data (Join-Path $scratch 'data3') -Recurse; $S = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'data3') }   # (another copy: this set is not the next one of the first)
    [void](Go ($T + 256 * $H)); $shown = @((Page) | Where-Object { $_.PSObject.Properties['tags'] }); $own = (Get-PantheonTileSyncTags -Settings $S) | ConvertFrom-Json
    Check 'a copy shows the tags of a room it hasn''t mapped, from the drawing''s middle' ($shown.Count -eq 1 -and $shown[0].tags[0].kind -eq 'spy-vault' -and [Math]::Abs($shown[0].tags[0].at[0]) + [Math]::Abs($shown[0].tags[0].at[1]) -in 45..55 -and @($shown[0].tags[0].spots).Count -eq 2 -and @($shown[0].tags[0].spots)[1][0] - $shown[0].tags[0].at[0] -in 24..26) (ConvertTo-Json $shown -Depth 5 -Compress)
    # (the player's own hall lies as Room 'Hall' 1 7: a quarter turned, and moved)
    $t1 = @($own.ownhallownha | Where-Object { $_.kind -eq 'boss-arena' })[0]; $t2 = @($own.ownhallownha | Where-Object { $_.kind -eq 'extraction' })[0]; $w1 = (Spot 'x' 1 7 120 15 @{}).at; $w2 = (Spot 'x' 1 7 70 38 @{}).at
    Check 'and lays those of a room it has mapped on the player''s own' ($t1 -and $t2 -and [Math]::Abs($t1.at[0] - $w1[0]) + [Math]::Abs($t1.at[1] - $w1[1]) -le 4 -and (($t2.at -join ',') -eq (@($t2.spots)[0][0..1] -join ',')) -and $t2.often -eq 75) ((Get-PantheonTileSyncTags -Settings $S) + " want $w1 / $w2")
    $near = { param($p, $x, $y) $w = (Spot 'x' 1 7 $x $y @{}).at; [bool]@($p | Where-Object { [Math]::Abs($_[0] - $w[0]) + [Math]::Abs($_[1] - $w[1]) -le 4 -and $_[2] -eq 4 }) }
    Check 'and each spot of them' ($t2 -and @($t2.spots).Count -eq 2 -and (& $near $t2.spots 70 38) -and (& $near $t2.spots 40 20)) (ConvertTo-Json $t2 -Depth 4 -Compress)
    $S = $first
    $f = [IO.File]::ReadAllText((Get-ChildItem $web -Filter 'Hollvania_Vania-*.json' | Sort-Object LastWriteTime | Select-Object -Last 1).FullName); $odd = 0
    foreach ($x in '"kind":"Come here"', '"kind":"a<b"', '"kind":"x","votes":0,"mission":"INTEL"', '"kind":"x","votes":0,"label":"a b"', '"kind":"x","votes":0,"at":[1]', '"kind":"x","votes":-1', '"kind":"x","votes":0,"spots":[1,2]', '"kind":"x","votes":0,"spots":[1,2,-1]', '"kind":"x","votes":0,"spots":[[1,2,3]]') { if ([Pantheon.TileCommon]::Read(($f -replace '"kind":"spy-vault","mission":"MT_INTEL","label":"A","votes":0,"at":\[[-\d,]+\],"spots":\[[-\d,]+\]', $x))) { $odd++ } }
    Check 'a set with a tag out of shape is refused' ($odd -eq 0 -and [Pantheon.TileCommon]::Read($f)) $odd
    Remove-Item (Join-Path $web '*') -Recurse -Force; Copy-Item (Join-Path $keep '*') $web -Recurse; Remove-Item (Join-Path $sent '*.json'); foreach ($k in $had.Keys) { [IO.File]::WriteAllBytes((Join-Path $sent $k), $had[$k]) }

    # ---- reviewed on the web page ----
    $had = @{}; foreach ($f in Get-ChildItem $sent -Filter '*.json') { $had[$f.Name] = [IO.File]::ReadAllBytes($f.FullName) }; $copy = Join-Path $scratch 'webcopy'; Copy-Item $web $copy -Recurse
    Remove-Item (Join-Path $sent '*.json'); $pc = [IO.File]::ReadAllText((Join-Path $web 'reviewed.json'))
    function Web([string]$set, [object[]]$list, [object[]]$players = @()) { Save (Join-Path $sent "$set.json") @{ samples = $players; rooms = $list } }
    Web 'Venus_Corpus' @(@{ tiles = @(, (Room 'L' 1 0 80)); was = $null }); $said = Publish; $v = SetOf 'Venus_Corpus'
    Check 'a room reviewed on the page goes out, although nobody else sent it' ($v.Tiles.Count -eq 1 -and $v.Tiles[0].Reviewed -and $v.Tiles[0].Q -eq 80) ($said -join ' / ')
    # (the same room in both reviews, on the page with one door less)
    $two = Room 'L' 0 0 85; $two.reviewed = 1; Save (Join-Path $web 'reviewed.json') @{ sets = @{ Venus_Corpus = @(, $two) }; retired = @() }
    $one = Room 'L' 1 5 80; $one.doors = @(, $one.doors[0]); Web 'Venus_Corpus' @(@{ tiles = @(, $one); was = $null }); $said = Publish; $v = SetOf 'Venus_Corpus'
    Check 'the review made on the PC counts where both name the room, and it is there once' ($v.Tiles.Count -eq 1 -and $v.Tiles[0].Doors.Length -eq 2 -and $v.Tiles[0].Q -eq 85) ($said -join ' / ')
    [IO.File]::WriteAllText((Join-Path $web 'reviewed.json'), $pc, $utf8)
    Web 'Venus_Corpus' @(@{ tiles = @(, (Room 'L' 1 0 80)); was = $null }, @{ tiles = @(); was = (Room 'Hall') }, @{ tiles = @(); was = (Room 'L' 2 4) }) @(0..3 | ForEach-Object { @{ pc = "pc$_"; net = "net$_"; day = "2027-01-0$(1 + $_ % 3)"; tiles = @((Room 'Hall' $_ $_), (Room 'L' $_ $_ 97 1)) } })
    Web 'Ceres_Corpus' @() @(0..3 | ForEach-Object { @{ pc = "pc$_"; net = "net$_"; day = "2027-01-0$(1 + $_ % 3)"; tiles = @(, (Room 'Hall' $_ $_)) } })
    $said = Publish; $v = SetOf 'Venus_Corpus'
    Check 'a piece found wrong there stays out, but one that is a reviewed room doesn''t hold that room back' ($v.Tiles.Count -eq 1 -and $v.Tiles[0].Reviewed -and $v.Tiles[0].Q -eq 97 -and $v.Retired.Count -eq 1) "$($v.Tiles.Count) $($v.Tiles[0].Q) $($v.Retired.Count) $($said -join ' / ')"
    Check 'and stays out on every planet with that kind of level' (-not (Index).sets.PSObject.Properties['Ceres_Corpus'])
    # The relay itself, stood in for: what it answers to "reviewed" is a status.
    $ask = {
        param([int]$Status)
        $port = 20000 + (Get-Random -Maximum 20000); $l = New-Object Net.HttpListener; $l.Prefixes.Add("http://127.0.0.1:$port/"); $l.Start(); $job = [PowerShell]::Create()
        [void]$job.AddScript({ param($l, $Status) while ($l.IsListening) { try { $c = $l.GetContext() } catch { return }; $p = $c.Request.Url.AbsolutePath; $t = '{}'
            if ($p -eq '/token') { $t = '{"value":"x"}' } elseif ($p -eq '/v1/tiles/reviewed') { $c.Response.StatusCode = $Status; $t = '{"sets":[]}' } elseif ($p -eq '/v1/tiles/samples') { $t = $(if ($c.Request.QueryString['set']) { '{"samples":[],"next":null}' } else { '{"sets":["Mars_Grineer"]}' }) }
            $b = [Text.Encoding]::UTF8.GetBytes($t); $c.Response.ContentType = 'application/json'; $c.Response.OutputStream.Write($b, 0, $b.Length); $c.Response.Close() } }).AddArgument($l).AddArgument($Status); [void]$job.BeginInvoke()
        $env:ACTIONS_ID_TOKEN_REQUEST_URL = "http://127.0.0.1:$port/token?x=1"; $env:ACTIONS_ID_TOKEN_REQUEST_TOKEN = 'x'
        try { (& (Join-Path $root 'tools/Publish-Tiles.ps1') -Set $web -Relay "http://127.0.0.1:$port" -NowMs $T) -join ' ' } catch { 'STOPPED ' + $_.Exception.Message } finally { $l.Stop(); $l.Close(); $job.Dispose(); $env:ACTIONS_ID_TOKEN_REQUEST_URL = $null; $env:ACTIONS_ID_TOKEN_REQUEST_TOKEN = $null }
    }
    $was = (Index).number; $said = & $ask 500; Check 'a relay that fails to give the review stops the run' ($said -like 'STOPPED*' -and (Index).number -eq $was) $said
    $said = & $ask 404; Check 'an older relay without one does not, and its tiles are still read' ($said -notlike 'STOPPED*' -and $said -notmatch 'hands out no tiles') $said
    Remove-Item (Join-Path $web '*') -Recurse -Force; Copy-Item (Join-Path $copy '*') $web -Recurse; Remove-Item (Join-Path $sent '*.json'); foreach ($k in $had.Keys) { [IO.File]::WriteAllBytes((Join-Path $sent $k), $had[$k]) }

    # ---- a release takes the newest set along ----
    $rel = Join-Path $scratch 'release'; [void](New-Item -ItemType Directory $rel); Copy-Item (Join-Path $root 'app/data/tiles/*') $rel; [IO.File]::WriteAllText((Join-Path $rel 'index.json'), '{"v":1,"number":0,"at":0,"sets":{}}')
    $take = Join-Path $root 'tools/Get-ReleaseTiles.ps1'; $why = ''; try { [void](& $take -To $rel -Check -NowMs ($T + 72 * $H)) } catch { $why = $_.Exception.Message }
    Check 'a release with old map tiles is refused, but not for a set that is two days old' ($why -match 'Get-ReleaseTiles' -and (& $take -To $rel -Check -NowMs ($T + 24 * $H)) -match 'by themselves') $why
    [void](& $take -To $rel); Check 'and takes the newest in, whole' ((& $take -To $rel -Check -NowMs ($T + 72 * $H)) -match 'is the newest' -and @(Get-ChildItem $rel).Count -eq 1 + @((Index).sets.PSObject.Properties).Count)
    Import-Module (Join-Path $root 'helper/Pantheon.TileSync.psm1') -Force -DisableNameChecking; $env:PANTHEON_TILES_SHIPPED = Join-Path $root 'app/data/tiles'; $clean = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'clean') }
    $use = & (Get-Module Pantheon.TileSync) { param($s) Read-PantheonTileSyncSets -Settings $s } $clean; $says = ([IO.File]::ReadAllText((Join-Path $root 'app/data/tiles/index.json')) | ConvertFrom-Json)
    Check 'the set in this copy of Pantheon is whole' ($use.number -eq $says.number -and @($use.sets).Count -eq @($says.sets.PSObject.Properties).Count); $env:PANTHEON_TILES_SHIPPED = Join-Path $scratch 'shipped'

    # ---- taken back ----
    $said = Publish @{ Back = 3 }; $n3 = (Index).number
    Check 'a set is taken back under a new number' ($n3 -eq $num + 1 -and (Index).sets.Lua_Orokin.tiles -eq 1) ($said -join ' / ')
    Check 'and the weekly run rests' (((Publish) -join ' ') -match 'rests' -and (Index).number -eq $n3)
    [void](Go ($T + 260 * $H)); Check 'copies follow' ((State).number -eq $n3)
    Check 'until it is told to go on' (((Publish @{ Resume = $true }) -join ' ') -match "Set $($n3 + 1) is ready")
    # ---- the helper's own step ----
    Import-Module (Join-Path $root 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking; $env:PANTHEON_TILE_SYNC = '1'; $env:PANTHEON_CONFIG = Join-Path $scratch 'config'
    $S2 = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'data2'); ConfigRoot = (Join-Path $scratch 'config') }
    $st = [pscustomobject]@{ Settings = $S2; TileSyncJob = $null; TileSyncAt = [long]0 }
    $step = { param($st) Update-PantheonTileSyncWatch -State $st }; $mod = @(Get-Module Pantheon.Helper)[0]
    & $mod $step $st; $began = $null -ne $st.TileSyncJob; $until = [DateTime]::UtcNow.AddSeconds(40); while ($st.TileSyncJob -and -not $st.TileSyncJob.Handle.IsCompleted -and [DateTime]::UtcNow -lt $until) { Start-Sleep -Milliseconds 50 }
    $wrong = [string]$st.TileSyncJob.Box.problem; & $mod $step $st; $rests = $null -eq $st.TileSyncJob; $st.TileSyncAt = 0; & $mod $step $st
    $s3 = & $mod { param($s) Get-PantheonTileSyncState -Settings $s } $S2
    Check 'the helper takes the set in the background, once' ($began -and $rests -and $null -eq $st.TileSyncJob -and $s3.number -eq (Index).number -and $s3.checkedAt -gt 0) "$began $rests $wrong $($s3.number)"
    # ---- too much at once ----
    $lots = 0..10 | ForEach-Object { @{ o = @(0, 0, (50 + 2 * $_), 0, (50 + 2 * $_), 20, 24, 20, 24, 40, 0, 40) } }
    $many = { param($q, $doors) for ($k = 0; $k -lt 11; $k++) { $rooms['x'] = @{ o = $lots[$k].o; w = @(, @(6, 8, 20, 8)); d = $doors }; $t = Room 'x' 0 0 $q; $t.name = "Room$k"; $t } }
    Players 'Void_Orokin' { param($i) & $many 85 @(, @(20, 0, 0, 12, 2)) } 3; [void](Publish); $num = (Index).number
    Players 'Void_Orokin' { param($i) & $many 99 @(@(20, 0, 0, 12, 2), @(0, 38, 90, 6, 2)) } 3
    $why = ''; try { [void](Publish) } catch { $why = $_.Exception.Message }
    Check 'an unusually large change stops with nothing written' ($why -match 'Nothing is published' -and (Index).number -eq $num) $why
    Check 'and goes through when a person says so' (((Publish @{ Force = $true }) -join ' ') -match 'is ready' -and (Index).number -eq $num + 1)
    Check 'eight sets are kept, and no file nobody names' (@(Get-ChildItem (Join-Path $web 'kept')).Count -le 8)
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
"$($script:n - $script:bad) of $script:n common tile checks passed"
exit [int][bool]$script:bad
