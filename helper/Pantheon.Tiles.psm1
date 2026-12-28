Set-StrictMode -Version Latest

# The tile library's page and its places: <DataRoot>\tiles\library\tiles.bin (PantheonTileLib.cs), which learns the rooms of
# Warframe's levels from the whole map after each mission. It is knowledge about the game's levels, not about an account:
# one folder for this PC. Here: the library as the page reads it, which planet or place a mission is on, and the one-time
# reading of the level maps older versions kept (tiles\maps\<id>.png, the stitched map as grey, and <id>.json beside it).
# (2026-12-27) The first learner of tiles (plan 56b), which cut those maps into rooms and wrote atlas.json, is gone: its
# rooms were never good enough to show, and nothing had called it since the library came (2026-12-25).

# The rules a kept map was paired with the log's level by, at least: 2 = levels that are not generated are boundaries, a
# far level is not trusted (1: neither, no number).
$script:TilesRules = 2

function Get-PantheonTilesFolder {
    param($Settings)
    return (Join-Path $Settings.DataRoot 'tiles')
}

function Test-PantheonGameRunning {
    # A check says itself whether the game runs, so that it gives the same result beside a real one (2026-12-26).
    if ($env:PANTHEON_TEST_GAME_RUNNING) { return ($env:PANTHEON_TEST_GAME_RUNNING -eq '1') }
    return [bool](Get-Process -Name 'Warframe.x64', 'Warframe' -ErrorAction SilentlyContinue)
}

function Get-PantheonTileInputFiles {
    # The kept levels' files (maps\*.json), oldest first.
    param([string]$Folder)
    $maps = Join-Path $Folder 'maps'
    if (-not (Test-Path -LiteralPath $maps)) { return @() }
    return @(Get-ChildItem -LiteralPath $maps -Filter '*.json' -File | Sort-Object LastWriteTimeUtc, Name)
}

function Test-PantheonTileMapUsable {
    # Whether a kept map may be read: paired by the current rules with a generated level, not kept out.
    param($Doc)
    $p = $Doc.PSObject.Properties
    return [bool]($p['rules'] -and [int]$Doc.rules -ge $script:TilesRules -and $p['generated'] -and $Doc.generated -eq $true -and -not ($p['keptOut'] -and $Doc.keptOut))
}

$script:TilesLibraryCache = $null   # @{ Path; Stamp; Text }
function Get-PantheonTileStamp {
    # The library file's time of writing as text, '0' while there is none: another one means there is something new to show.
    param($Settings)
    $path = Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\tiles.bin'
    if (Test-Path -LiteralPath $path) { return [string](Get-Item -LiteralPath $path).LastWriteTimeUtc.Ticks }
    return '0'
}
function Get-PantheonTileLibrary {
    # Every tile of the library as JSON text, a list of { ref, tileset, name, maybe, sharp, full, missions, w, h, doors }; '[]'
    # when there is none yet, $null when it cannot be read. Read again only when the file changes. (The caller has
    # PantheonTileLib.cs compiled: Import-PantheonTrail.)
    param($Settings)
    $path = Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\tiles.bin'
    if (-not (Test-Path -LiteralPath $path)) { return '[]' }
    $stamp = (Get-Item -LiteralPath $path).LastWriteTimeUtc.Ticks; $c = $script:TilesLibraryCache
    if ($c -and $c.Path -eq $path -and $c.Stamp -eq $stamp) { return $c.Text }
    $text = $null; try { $text = [Pantheon.TileLib]::Page($path) } catch { }
    if ($text) { $script:TilesLibraryCache = @{ Path = $path; Stamp = $stamp; Text = $text } }
    return $text
}
function Get-PantheonTilePictures {
    # The drawings of the tiles seen in one place ("Lua"), '' for those whose place is not known: { ref = a data: address }.
    param($Settings, [string]$Place)
    $out = [ordered]@{}; $path = Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\tiles.bin'
    if (Test-Path -LiteralPath $path) { foreach ($p in [Pantheon.TileLib]::Pictures($path, $Place).GetEnumerator()) { $out[$p.Key] = 'data:image/png;base64,' + [Convert]::ToBase64String($p.Value) } }
    return $out
}
# Which folder and place a level's rooms are of, by how its own name begins (the longer beginning first): only those that one
# place of the star chart has. An Icebind run borrows them ("KP" + the name).
$script:TileLevelPlaces = @(
    @('OrokinMoon', 'Orokin', 'Lua'), @('OrokinTowerDerelict', 'Orokin', 'Deimos'), @('OrokinTower', 'Orokin', 'Void'), @('CorpusGas', 'Corpus', 'Jupiter'),
    @('GrineerSettlement', 'Grineer', 'Mars'), @('GrineerForest', 'Grineer', 'Earth'), @('GrineerShipyard', 'Grineer', 'Ceres'), @('GrineerFortress', 'Grineer', 'Kuva Fortress'))
$script:TileFolderPlaces = @{ TauFornax = 'Fornax'; TauHighMoon = 'Perita'; EntratiLab = 'Deimos' }
function Get-PantheonTileLevelPlace {
    # What a level's path ("/Lotus/Levels/Proc/KuvaPath/KPOrokinMoonSurvival/<seed>.lp") says of its rooms: { set = "Orokin";
    # place = "Lua" }, the folder they are kept under and their place, each '' when it doesn't say. An Icebind run in the
    # infested Corpus ship counts as Eris: nearly all of the star chart's missions in that ship are there.
    param([string]$Level)
    if ($Level -notmatch '^/Lotus/Levels/Proc/(\w+)/(\w+)') { return @{ set = ''; place = '' } }
    $folder = $Matches[1]; $name = $Matches[2]; $icebind = $folder -ceq 'KuvaPath'
    if ($icebind) { $name = $name -creplace '^KP', ''; if ($name.StartsWith('InfestedCorpusShip', [StringComparison]::Ordinal)) { return @{ set = 'Infestation'; place = 'Eris' } } }
    $name = $name -creplace '^Narmer(?=Grineer)', ''
    foreach ($t in $script:TileLevelPlaces) { if ($name.StartsWith($t[0], [StringComparison]::Ordinal)) { return @{ set = $(if ($icebind) { $t[1] } else { $folder }); place = $t[2] } } }
    return @{ set = $folder; place = [string]$script:TileFolderPlaces[$folder] }
}
function Get-PantheonTilePlace {
    # Where on the star chart a mission is ("Lua"), which its tiles are kept under: its node's place in the game's data
    # (-Nodes: { SolNode1 = "Name (Place)" }). A mission whose node isn't known (an old map has only the mission's name): the
    # place that name says ("Plato (Lua) - ..."), if the star chart has one so called. '' when neither says.
    # -Level: the level's own path. It decides for an Icebind run, which has no node on the star chart and borrows the rooms
    # of a place, and for any other mission whose node and name say nothing (2026-12-26, the owner: "The EE.log says what
    # mission the player is in").
    param([string]$Node, [string]$Name, [hashtable]$Nodes, [string]$Level)
    $own = (Get-PantheonTileLevelPlace -Level $Level).place
    if ($own -and $Level -like '*/KuvaPath/*') { return $own }
    if (-not $Nodes) { return $own }
    foreach ($n in $Node, $Name) { if ($n -match '^[A-Za-z]+\d+' -and $Nodes.ContainsKey($Matches[0]) -and [string]$Nodes[$Matches[0]] -match '\(([^()]+)\)$') { return $Matches[1] } }
    if ($Name -match '\(([^()]+)\)') { $at = $Matches[1]; foreach ($v in $Nodes.Values) { if (([string]$v).EndsWith("($at)", [StringComparison]::Ordinal)) { return $at } } }
    return $own
}
function Test-PantheonTilesFeedDue {
    # Whether the kept maps are still to be read: never read, or read before the library kept places ("places" in the mark);
    # or the library is still to be looked through for Icebind tiles without a place ("icebind" in the mark).
    param($Settings)
    $mark = Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\maps-read.json'
    return (-not (Test-Path -LiteralPath $mark) -or [System.IO.File]::ReadAllText($mark) -notmatch '"places":true.*"icebind":true')
}
function Invoke-PantheonTilesFeed {
    # Reads the kept level maps into the tile library, once (library\maps-read.json says it is done). The maps are only read.
    # A PC that did this before the library kept places reads them once more, for the places of the tiles they show alone. The maps are only read.
    # Which: those of whole levels, paired with a generated level, drawn before the library began (it learned later missions
    # itself); older ones than 2026-12-24 have no "whole" and were too blurred to find a room in. Stops when Warframe
    # starts or -Box says so, with nothing written, and is tried again. -Rows: the game's height in pixels, which the maps
    # don't say (the screen's, as the game fills it): the reader's whole pixel steps make its maps smaller or larger with it.
    param($Settings, $Box = $null, [scriptblock]$GameOn = $null, [int]$Rows = 0, [hashtable]$Nodes = $null)
    if (-not $GameOn) { $GameOn = { Test-PantheonGameRunning } }
    $folder = Get-PantheonTilesFolder -Settings $Settings; $lib = Join-Path $folder 'library\tiles.bin'
    $mark = Join-Path (Split-Path $lib) 'maps-read.json'; $said = $(if (Test-Path -LiteralPath $mark) { [System.IO.File]::ReadAllText($mark) } else { '' })
    if ($said -match '"places":true') {
        # The maps were read; only the Icebind tiles are left (TileLib.Repair).
        if (($Box -and $Box['stop']) -or (& $GameOn)) { return [ordered]@{ done = $false; maps = 0; tiles = 0 } }
        $moved = [Pantheon.TrailWide]::RepairLib($lib)
        if ($said -notmatch '"icebind":true') { [System.IO.File]::WriteAllText($mark, ($said.TrimEnd() -replace '\}$', ',"icebind":true}'), (New-Object System.Text.UTF8Encoding($false))) }
        return [ordered]@{ done = $true; maps = 0; tiles = $moved }
    }
    $before = $(if (Test-Path -LiteralPath $lib) { ([DateTimeOffset](Get-Item -LiteralPath $lib).CreationTimeUtc).ToUnixTimeMilliseconds() } else { [long]::MaxValue })
    $pngs = New-Object 'System.Collections.Generic.List[string]'; $sets = New-Object 'System.Collections.Generic.List[string]'; $places = New-Object 'System.Collections.Generic.List[string]'
    $again = Test-Path -LiteralPath (Join-Path (Split-Path $lib) 'maps-read.json')
    foreach ($f in (Get-PantheonTileInputFiles -Folder $folder)) {
        try { $j = [System.IO.File]::ReadAllText($f.FullName) | ConvertFrom-Json } catch { continue }
        $p = $j.PSObject.Properties; $png = [System.IO.Path]::ChangeExtension($f.FullName, '.png')
        if (-not $p['whole'] -or $j.whole -ne $true -or -not (Test-PantheonTileMapUsable -Doc $j) -or -not [string]$j.tileset -or [long]$j.startedAt -ge $before -or -not (Test-Path -LiteralPath $png)) { continue }
        $pngs.Add($png); $sets.Add([string]$j.tileset); $places.Add([string](Get-PantheonTilePlace -Name ([string]$j.mission) -Nodes $Nodes))
    }
    $tiles = 0
    if ($pngs.Count) {
        $thread = [System.Threading.Thread]::CurrentThread; $was = $thread.Priority; $thread.Priority = [System.Threading.ThreadPriority]::Lowest
        $stop = [Func[bool]] { [bool](($Box -and $Box['stop']) -or (& $GameOn)) }.GetNewClosure()
        if ($Rows -le 0) { try { Add-Type -AssemblyName System.Windows.Forms; $Rows = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.Height } catch { $Rows = 1080 } }
        $unit = [math]::Max(1, [int][math]::Round(2.0 * $Rows / 1080)) / (2.0 * $Rows / 1080)   # as Pantheon.Trail.psm1's step
        try { $tiles = [Pantheon.TrailWide]::Feed($lib, $pngs.ToArray(), $sets.ToArray(), $places.ToArray(), $unit, $again, $stop) } finally { $thread.Priority = $was }
        if ($tiles -lt 0) { return [ordered]@{ done = $false; maps = $pngs.Count; tiles = 0 } }
    }
    [void](New-Item -ItemType Directory -Path (Split-Path $lib) -Force)
    [System.IO.File]::WriteAllText((Join-Path (Split-Path $lib) 'maps-read.json'), ('{"maps":' + $pngs.Count + ',"tiles":' + $tiles + ',"places":true,"icebind":true}'), (New-Object System.Text.UTF8Encoding($false)))
    return [ordered]@{ done = $true; maps = $pngs.Count; tiles = $tiles }
}

# (2026-12-27) What a person corrects of the tiles on Daedalus' page (PantheonTileFix.cs, compiled with the library):
# library\corrections.bin, and in development builds the newest missions' maps as they were cut (tiles\cuts).
function Test-PantheonTileEditor {
    # (2026-12-27, the owner: "the editor should only be on the dev build. I don't want others to edit tiles.") Whether this
    # copy may correct tiles: only the maintainer's development folder, a git checkout with the remote named "dev"
    # (tools\Pantheon.DevUpdate.psm1). Not the installed Pantheon, a download, or a clone of the public repository. When it
    # cannot be told: no.
    param($Settings)
    Import-Module (Join-Path $PSScriptRoot 'Pantheon.Shortcuts.psm1') -DisableNameChecking
    return (Test-PantheonOwnerBuild -Settings $Settings)
}
function Get-PantheonTileFixes {
    # The number of an answer being made on another thread (Get-PantheonTileFixLater): the page's list as JSON text; -Map: one kept map or tile; -Like: the borders like its n-th, { "like": ["map:n", ...] }.
    # -Suggest 'a,b': better places for the border of the map's rooms a and b, { "suggest": [[x, y, x, y, line], ...] };
    # -Same: a tile as each kept map drew it. The text is '' when the map or tile is no longer kept, $null when a file cannot be read.
    param($Settings, [string]$Map = '', [string]$Like = '', [string]$Suggest = '', [string]$Same = '')
    $lib = Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\tiles.bin'
    if ($Same) { return [Pantheon.TileFixes]::BeginSame($lib, $Same) }
    if (-not $Map) { return [Pantheon.TileFixes]::BeginList($lib) }
    if ($Suggest -match '^([0-9]{1,6}),([0-9]{1,6})$') { return [Pantheon.TileFixes]::BeginSuggest($lib, $Map, [int]$Matches[1], [int]$Matches[2]) }
    $n = 0
    if ($Like -and [int]::TryParse($Like, [ref]$n)) { return [Pantheon.TileFixes]::BeginAlike($lib, $Map, $n) }
    return [Pantheon.TileFixes]::BeginScene($lib, $Map)
}
function Invoke-PantheonTileFix {
    # One change: -Ask { do, map, a, b, points, tile, on }. The number of its answer, { problem, note, map }; $null when it does not say which.
    param($Settings, $Ask)
    $get = { param($Name, $Else) if ($Ask -and $Ask.PSObject.Properties[$Name] -and $null -ne $Ask.$Name) { $Ask.$Name } else { $Else } }
    $do = [string](& $get 'do' '')
    if (@('join', 'keep', 'pass', 'split', 'move', 'door', 'review', 'odd', 'undo', 'redo') -cnotcontains $do) { return $null }
    $points = $null
    try { if ($Ask.PSObject.Properties['points'] -and $Ask.points) { $points = [double[]]@($Ask.points) }; $a = [int](& $get 'a' 0); $b = [int](& $get 'b' 0) } catch { return $null }
    $lib = Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\tiles.bin'
    return [Pantheon.TileFixes]::BeginChange($lib, $do, [string](& $get 'map' ''), $a, $b, $points, [string](& $get 'tile' ''), [bool](& $get 'on' $true))
}
function Get-PantheonTileFixLater {
    # The answer with that number: { how: done, later, gone or failed; text }. It waits a moment, so a quick one comes at once.
    param([int]$Number, [int]$WaitMs = 40)
    $r = [Pantheon.TileFixes]::Later($Number, $WaitMs)
    return [pscustomobject]@{ how = $r[0]; text = $r[1] }
}

# (2026-12-28) What happens in a tile: marks such as "Spy vault" or "Start" (PantheonTileTags.cs says how they are kept). The
# kinds, their names and the events that teach them: app\data\tile-tags.json.
$script:TileTagKinds = $null
function Get-PantheonTileTagKinds {
    if ($null -eq $script:TileTagKinds) { $script:TileTagKinds = @((ConvertFrom-Json ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\app\data\tile-tags.json')))).kinds) }
    return $script:TileTagKinds
}
function Get-PantheonTileTagEvents {
    # What of a mission marks the tile it happened in: { at (the PC's clock, ms), kind, within (ms), pos (the thing's own place, where
    # the log gives one), far (the player need not be near that place), area (the player need not stand at the thing) }. -Mission: { type, squad (the
    # most players it had), client, spawnedAt, extractAt }; -Events: the live view's list { at, kind, text }. The log says when
    # something happened and seldom who did it (who: you), so with others in the squad only what the player did, the start (not for a client, who may join late)
    # and the extraction count: the whole squad is there.
    param($Mission, $Events = @(), $ClockOff = $null)
    $out = New-Object System.Collections.ArrayList; $off = $(if ($null -ne $ClockOff) { [long]$ClockOff } else { 0L }); $type = [string]$Mission.type
    if ($type -cnotmatch '^MT_[A-Z_]{1,36}$') { return @() }
    $alone = ([int]$Mission.squad -eq 1); $of = { param($From, $Name) if ($From -is [System.Collections.IDictionary]) { [string]$From[$Name] } elseif ($From.PSObject.Properties[$Name]) { [string]$From.$Name } else { '' } }
    if ($Mission.spawnedAt -and ($alone -or ([int]$Mission.squad -gt 1 -and -not $Mission.client))) { [void]$out.Add(@{ at = [long]$Mission.spawnedAt + $off; kind = 'start'; within = 20000 }) }
    if ($Mission.extractAt) { [void]$out.Add(@{ at = [long]$Mission.extractAt + $off; kind = 'extraction'; within = 3000 }) }
    foreach ($k in @(Get-PantheonTileTagKinds)) {
        if (-not $k.PSObject.Properties['learn']) { continue }
        $l = $k.learn; if ((@($l.missions).Count -and @($l.missions) -cnotcontains $type)) { continue }
        foreach ($e in @($Events)) {
            if (-not $e -or -not $e.at) { continue }
            # A thing with a place of its own is there whoever did it; else, in a squad, only what the player did counts.
            $pos = $(if ($e -is [System.Collections.IDictionary]) { $e['pos'] } elseif ($e.PSObject.Properties['pos']) { $e.pos } else { $null }); $has = @($pos).Count -eq 3; $own = -not $l.alone -or $alone -or (& $of $e 'who') -ceq 'you'
            if (-not $has -and -not $own) { continue }
            $away = $l.PSObject.Properties['far'] -and [string]$e.text -cmatch $l.far; if ($away -and -not $has) { continue }
            # By the event's mark where the log's reader names it, else by its words.
            $mark = & $of $e 'mark'; $steps = $(if ($l.PSObject.Properties['steps']) { @($l.steps) } else { @('start', 'once') })
            if ($(if ($mark -and $l.PSObject.Properties['mark']) { $mark -ceq $l.mark -and $steps -ccontains (& $of $e 'step') } else { $l.PSObject.Properties['text'] -and @($l.kinds) -ccontains [string]$e.kind -and [string]$e.text -cmatch $l.text })) {
                $t = @{ at = [long]$e.at + $off; kind = [string]$k.id; within = 3000; area = [bool]$l.PSObject.Properties['area'] }; if ($has) { $t.pos = [double[]]@($pos); $t.far = [bool]($away -or -not $own) }
                [void]$out.Add($t)
            }
        }
    }
    return @($out)
}
function Get-PantheonTileTags {
    # Every tile's marks as JSON text (TileTags.Page), '{}' while there are none, $null when their file cannot be read. (The
    # caller has the classes compiled: Import-PantheonTrail.)
    param($Settings)
    return [Pantheon.TileTags]::Page((Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\tiles.bin'))
}
function Set-PantheonTileTag {
    # A person's word on one mark: -Ask { tile, do: yes, no or back, kind, mission, label, at }, or on one place of it, at: do: spot,
    # spot-no, spot-back, spot-move (then with `to`; TileTags.Change). Returns what is wrong with it, '' when it was done.
    param($Settings, $Ask)
    $get = { param($Name) if ($Ask -and $Ask.PSObject.Properties[$Name] -and $null -ne $Ask.$Name) { $Ask.$Name } else { '' } }
    $do = [string](& $get 'do'); if (@('yes', 'no', 'back', 'spot', 'spot-no', 'spot-back', 'spot-move') -cnotcontains $do) { return 'This tag could not be read.' }
    $at = $null; $to = $null; try { if (& $get 'at') { $at = [int[]]@($Ask.at) }; if (& $get 'to') { $to = [int[]]@($Ask.to) } } catch { return 'This tag could not be read.' }
    return [Pantheon.TileTags]::Change((Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\tiles.bin'), [string](& $get 'tile'), $do, [string](& $get 'kind'), [string](& $get 'mission'), [string](& $get 'label'), $at, $to)
}
function Get-PantheonTileTagMissions {
    # The kept missions whose map can still teach marks, as Pantheon.TagMissionKept: those saved before a new mission taught by
    # itself (their row says `taught`: 2; 1 is from before marks had exact places), not read before (-Done), and followed from their start (Get-PantheonTrailLate). What the mission was says its line of the mission ledger,
    # which starts within some seconds of the map's. -Folder, -Rows: the account's trails folder and its rows (Pantheon.Trail.psm1).
    # -First: none was read since marks have exact places, so all of them count, also those that taught by themselves.
    param([string]$Folder, $Rows, $Done = @(), [switch]$First)
    Import-Module (Join-Path $PSScriptRoot 'Pantheon.Trail.psm1') -DisableNameChecking   # (Get-PantheonTrailLate)
    $kept = @($Rows | Where-Object { $_ -and $_.PSObject.Properties['mapLayer'] -and [string]$_.mapLayer -match '^\d+\.map\.png$' -and $_.PSObject.Properties['pathLayer'] -and [string]$_.pathLayer -match '^\d+\.path\.json$' -and ($First -or -not $_.PSObject.Properties['taught'] -or [int]$_.taught -lt 2) -and $Done -notcontains [long]$_.startedAt })
    $ledger = Join-Path (Split-Path $Folder) 'missions.jsonl'; if (-not $kept.Count -or -not (Test-Path -LiteralPath $ledger)) { return @() }
    $lines = @(foreach ($l in [System.IO.File]::ReadLines($ledger)) { if ($l -match ',"startedAt":(\d{12,14})[,}]') { , @([long]$Matches[1], $l) } })
    $out = @(foreach ($r in $kept) {
        $best = $null; $near = 5000; foreach ($l in $lines) { $gap = [math]::Abs($l[0] - [long]$r.startedAt); if ($gap -lt $near) { $near = $gap; $best = $l[1] } }
        if (-not $best) { continue }
        try { $m = $best | ConvertFrom-Json } catch { continue }
        $get = { param($From, $Name) if ($From.PSObject.Properties[$Name]) { $From.$Name } else { $null } }
        $was = @{ type = [string](& $get $m 'missionType'); squad = [int](& $get $m 'squadMax'); client = [bool](& $get $m 'joinedInProgress'); spawnedAt = (& $get $m 'spawnedAt'); extractAt = (& $get $m 'extractAt') }
        $marks = @(Get-PantheonTileTagEvents -Mission $was -Events @(& $get $r 'events') -ClockOff (& $get $r 'clockOffMs')); if ($was.type -cnotmatch '^MT_[A-Z_]{1,36}$') { continue }
        $k = New-Object Pantheon.TagMissionKept -Property @{ Id = [long]$r.startedAt; Map = (Join-Path $Folder $r.mapLayer); Way = (Join-Path $Folder $r.pathLayer); Mission = $was.type }
        if (-not (Test-Path -LiteralPath $k.Map) -or -not (Test-Path -LiteralPath $k.Way)) { continue }
        if ((& $get $r 'lateS') -or (Get-PantheonTrailLate -StartedAt $k.Id -Path $k.Way)) { continue }
        foreach ($e in $marks) { $k.Events.Add([Pantheon.TagEvent]::Of($e)) }
        $k })
    return $out
}
function Get-PantheonTileTagFill {
    # The kept missions read for marks: { left, running, of, done, marks, failed }. -Start: read those left, on a thread of its own.
    param($Settings, [string]$Folder, $Rows, [switch]$Start)
    $lib = Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'library\tiles.bin'; $s = [Pantheon.TileTagFill]::State(); $left = 0
    if (-not $s[0] -and (Test-Path -LiteralPath $lib)) {
        $all = @(Get-PantheonTileTagMissions -Folder $Folder -Rows $Rows -Done @([Pantheon.TileTagFill]::Read($lib)) -First:([Pantheon.TileTagFill]::First($lib))); $left = $all.Count
        if ($Start -and $left) { $list = New-Object 'System.Collections.Generic.List[Pantheon.TagMissionKept]'; foreach ($m in $all) { $list.Add($m) }; [void][Pantheon.TileTagFill]::Begin($lib, $list); $s = [Pantheon.TileTagFill]::State(); $left = 0 }
    }
    return [ordered]@{ left = $left; running = [bool]$s[0]; of = $s[1]; done = $s[2]; marks = $s[3]; failed = $s[4] }
}
function Test-PantheonTileCutsDue {
    # Whether the maps of the missions played before the page Correct tiles was there are still to be made for it: from what a
    # development build kept of the newest two (tiles\dev-looks), once.
    param($Settings)
    $dir = Get-PantheonTilesFolder -Settings $Settings
    return ((Test-Path -LiteralPath (Join-Path $dir 'dev-looks')) -and -not (Test-Path -LiteralPath (Join-Path $dir 'cuts')))
}
function Invoke-PantheonTileCuts {
    param($Settings, $Box = $null, [scriptblock]$GameOn = $null)
    if (-not $GameOn) { $GameOn = { Test-PantheonGameRunning } }
    $dir = Get-PantheonTilesFolder -Settings $Settings; $lib = Join-Path $dir 'library\tiles.bin'
    $thread = [System.Threading.Thread]::CurrentThread; $was = $thread.Priority; $thread.Priority = [System.Threading.ThreadPriority]::Lowest
    $stop = [Func[bool]] { [bool](($Box -and $Box['stop']) -or (& $GameOn)) }.GetNewClosure()
    try {
        foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $dir 'dev-looks') -Filter '*.looks' -File | Sort-Object Name)) {
            if ($stop.Invoke()) { return }
            [void][Pantheon.TileFixes]::Recut($f.FullName, $lib, $stop)
        }
        if (-not $stop.Invoke()) { [void](New-Item -ItemType Directory -Path (Join-Path $dir 'cuts') -Force) }
    } finally { $thread.Priority = $was }
}

Export-ModuleMember -Function Get-PantheonTileTagKinds, Get-PantheonTileTagEvents, Get-PantheonTileTags, Set-PantheonTileTag, Get-PantheonTileTagMissions, Get-PantheonTileTagFill, Test-PantheonTileEditor, Get-PantheonTileFixes, Get-PantheonTileFixLater, Invoke-PantheonTileFix, Test-PantheonTileCutsDue, Invoke-PantheonTileCuts, Get-PantheonTileLibrary, Get-PantheonTileStamp, Get-PantheonTilePlace, Get-PantheonTileLevelPlace, Test-PantheonTilesFeedDue, Get-PantheonTilePictures, Invoke-PantheonTilesFeed
