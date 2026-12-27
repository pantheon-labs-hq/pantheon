Set-StrictMode -Version Latest

# (2026-12-22, plan 56b: the tile atlas) Warframe's level tiles, learned from play: each level's stitched trail map
# (plan 55), cut into rooms, matched across levels and named from the tiles EE.log listed for them (PantheonTiles.cs).
# <DataRoot>\tiles\
#   maps\<id>.png   the level's stitched map at its own size (8-bit grey, older ones 24-bit; outlines bright, unknown black)
#   maps\<id>.json  { id, tileset, mission, startedAt, page, level, pageStartedMs, mapW, mapH, originX, originY,
#                     band: [[x, y, piece], ...], tiles: [...] }, and once paired with EE.log: rules, paired, generated,
#                     keptOut, levelCode, levelAt (see Set-PantheonTileLevelLists)
#   atlas.json      what was learned (TileLearner.ToJson), with when and from how many levels
# Learning is offline: it waits while Warframe runs (unless -Force, the tests), on a thread at the lowest priority.
# The atlas is knowledge about the game's levels, not about an account: one folder for this PC.

# (2026-12-25) All of that is at rest: nothing calls the learning, the pairing or the limits any more, so the kept maps and
# the atlas stay as they are until the owner decides about them. The page shows the tile library instead
# (<DataRoot>\tiles\library\tiles.bin, PantheonTileLib.cs), which learns from the whole map after each mission:
# Get-PantheonTileLibrary, Get-PantheonTilePictures. Invoke-PantheonTilesFeed reads the kept maps into it, once.

$script:TilesTypeReady = $false
$script:TilesKeep = 300          # levels kept in maps\ (the oldest go first)
$script:TilesMaxBytes = 100MB    # and at most this much of them
# (plan 56b) The rules the maps are paired and the atlas learned by. A map paired, or an atlas learned, under older rules
# is done again: 2 = levels that are not generated are boundaries, a far level is not trusted (1: neither, no number).
$script:TilesRules = 2
# The atlas's own rules (its head): 3 since rooms under TileOptions.MinRoom are passages and a level cut into far more
# rooms than it holds is kept whole (2026-12-23); an atlas learned by older rules is learned again.
$script:TilesAtlasRules = 3
# (2026-12-23) The cut rooms are held back from the tiles page (its two routes) until they are shown to be tiles: the
# five tiles shared by three real Fornax levels found as single rooms on each, scoring above every room of another
# tileset (plan 56b). The atlas is still learned; the routes give whole levels only. -WithRooms gives them (checks).
$script:TilesShowRooms = $false
$script:TilesMaxGapMs = 120000   # a map is a level's only when the level was set at most this long before its first page
# Levels set over the level being played (portraits, cut scenes, the Liset's flight, the star chart): not boundaries.
$script:TilesSceneLevel = '^/Lotus/Levels/(Lore|Episodes)/|^/Lotus/Levels/Hub/SolarMap'
# Levels known not to be tile levels, each seen in a real EE.log: a map begun in one has its tile copy deleted (Keep: kept out with its files). Any other
# level that is not generated is unknown: the map is kept out with its files and the level's path noted (levelPath), so
# this list can grow from real logs (the dojo and the open worlds belong here once their paths are seen).
$script:TilesNotTileLevels = @(
    [pscustomobject]@{ Match = '^/Lotus/Levels/Proc/PlayerShip/'; Why = 'the orbiter, set between missions (seen 2026-12-23)'; Keep = $false }
    [pscustomobject]@{ Match = '^/Lotus/Levels/Proc/Hub/'; Why = 'a relay, a hub and not a mission level (Proc/Hub/<relay>/<code>.lp, seen 2026-12-23): its maps are kept out, never deleted'; Keep = $true }
)
# A room's name in EE.log: /Lotus/Levels/<set>/<room>/..., past the folders that only group rooms (1999's Underground,
# UndergroundCaps), without kit and prop folders (Objects: Railjack's props, seen in the Entrati labs) and sets that are not rooms.
$script:TilesNameRx = '/Lotus/Levels/(?!Proc/)([A-Za-z0-9_]+)/(?:(?:Underground|UndergroundCaps)/)*([A-Za-z0-9_]+)/'
$script:TilesKit = '^(Prefabs|Skybox|LightingKit|Doors|Objects)$'
$script:TilesKitSet = '^(Proc|Backdrops|Lore|KahlMissions|Hub|Episodes)$'
$script:TilesAtlasCache = $null  # @{ Path; Stamp; Data }

function Import-PantheonTilesType {
    if ($script:TilesTypeReady) { return }
    if (-not ('Pantheon.TileLearner' -as [type])) {
        Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonTiles.cs'))) -Language CSharp -ReferencedAssemblies System.Core
    }
    Add-Type -AssemblyName System.Drawing
    $script:TilesTypeReady = $true
}

function Get-PantheonTilesFolder {
    param($Settings)
    return (Join-Path $Settings.DataRoot 'tiles')
}

function Test-PantheonGameRunning {
    # A check says itself whether the game runs, so that it gives the same result beside a real one (2026-12-26).
    if ($env:PANTHEON_TEST_GAME_RUNNING) { return ($env:PANTHEON_TEST_GAME_RUNNING -eq '1') }
    return [bool](Get-Process -Name 'Warframe.x64', 'Warframe' -ErrorAction SilentlyContinue)
}

function ConvertFrom-PantheonTileMapPicture {
    # A map picture as grey bytes (the brightest of R, G, B), its width and height.
    param([string]$Path)
    Import-PantheonTilesType
    $bmp = New-Object System.Drawing.Bitmap $Path
    try {
        $w = $bmp.Width; $h = $bmp.Height
        $rect = New-Object System.Drawing.Rectangle 0, 0, $w, $h
        # (2026-12-23, the tiles peak) Read a row at a time: an 8-bit map through its palette (the brightest of each
        # entry's R, G, B, as the 24-bit reading gave), other kinds as 24-bit rows. Before, the whole picture was copied
        # as 24-bit (3 bytes a pixel, twice) before it became grey.
        $fmt = $bmp.PixelFormat; $lut = $null
        # A palette with any see-through entry (a PNG's tRNS: GDI+ loads that kind as 32-bit, but any other) goes the
        # 24-bit way, as before, rather than guessing what the conversion makes of it.
        if ($fmt -eq [System.Drawing.Imaging.PixelFormat]::Format8bppIndexed) {
            $ent = $bmp.Palette.Entries
            if (@($ent | Where-Object { $_.A -ne 255 }).Count -eq 0) {
                $lut = New-Object byte[] 256
                for ($k = 0; $k -lt $ent.Length -and $k -lt 256; $k++) { $lut[$k] = [byte][Math]::Max([Math]::Max($ent[$k].R, $ent[$k].G), $ent[$k].B) }
            }
        }
        if (-not $lut) { $fmt = [System.Drawing.Imaging.PixelFormat]::Format24bppRgb }
        $data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, $fmt)
        try {
            $grey = [Pantheon.TileLearner]::GreyOfScan($data.Scan0, $data.Stride, $w, $h, $(if ($lut) { 1 } else { 3 }), $lut)
        } finally { $bmp.UnlockBits($data) }
        return @{ Grey = $grey; W = $w; H = $h }
    } finally { $bmp.Dispose() }
}

function Save-PantheonTileMapPicture {
    # Grey bytes (W x H) as an 8-bit grey PNG, as the trail saves them; -Rgb24 the older 24-bit kind (still read).
    param([byte[]]$Grey, [int]$W, [int]$H, [string]$Path, [switch]$Rgb24)
    Import-PantheonTilesType
    if (-not $Rgb24) {
        $bmp = New-Object System.Drawing.Bitmap $W, $H, ([System.Drawing.Imaging.PixelFormat]::Format8bppIndexed)
        try {
            $pal = $bmp.Palette; for ($k = 0; $k -lt 256; $k++) { $pal.Entries[$k] = [System.Drawing.Color]::FromArgb($k, $k, $k) }; $bmp.Palette = $pal
            $rect = New-Object System.Drawing.Rectangle 0, 0, $W, $H
            $data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format8bppIndexed)
            try { for ($y = 0; $y -lt $H; $y++) { [System.Runtime.InteropServices.Marshal]::Copy($Grey, $y * $W, [IntPtr]($data.Scan0.ToInt64() + $y * $data.Stride), $W) } } finally { $bmp.UnlockBits($data) }
            $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
        } finally { $bmp.Dispose() }
        return
    }
    $bmp = New-Object System.Drawing.Bitmap $W, $H, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    try {
        $rect = New-Object System.Drawing.Rectangle 0, 0, $W, $H
        $data = $bmp.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        try {
            $stride = $data.Stride; $raw = New-Object byte[] ($stride * $H)
            for ($y = 0; $y -lt $H; $y++) { for ($x = 0; $x -lt $W; $x++) { $v = $Grey[$y * $W + $x]; $i = $y * $stride + 3 * $x; $raw[$i] = $v; $raw[$i + 1] = $v; $raw[$i + 2] = $v } }
            [System.Runtime.InteropServices.Marshal]::Copy($raw, 0, $data.Scan0, $raw.Length)
        } finally { $bmp.UnlockBits($data) }
        $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $bmp.Dispose() }
}

function Get-PantheonTileInputFiles {
    # The kept levels' files (maps\*.json), oldest first.
    param([string]$Folder)
    $maps = Join-Path $Folder 'maps'
    if (-not (Test-Path -LiteralPath $maps)) { return @() }
    return @(Get-ChildItem -LiteralPath $maps -Filter '*.json' -File | Sort-Object LastWriteTimeUtc, Name)
}

function Read-PantheonTileInput {
    # One kept level (its maps\<id>.json and .png) as TileLevelInput, or $null when it is not learned (a trail's map not
    # paired by these rules with a generated level) or cannot be read.
    param($File)
    Import-PantheonTilesType
    try {
        $j = [System.IO.File]::ReadAllText($File.FullName) | ConvertFrom-Json
        # A trail's map (it has pageStartedMs) is learned only once paired, by these rules, with a generated level.
        if ($j.PSObject.Properties['pageStartedMs'] -and -not (Test-PantheonTileMapUsable -Doc $j)) { return $null }
        $png = [System.IO.Path]::ChangeExtension($File.FullName, '.png'); if (-not (Test-Path -LiteralPath $png)) { return $null }
        $pic = ConvertFrom-PantheonTileMapPicture -Path $png
        $lv = New-Object Pantheon.TileLevelInput
        $lv.Id = [string]$j.id; $lv.Tileset = [string]$j.tileset; $lv.W = $pic.W; $lv.H = $pic.H; $lv.Map = $pic.Grey
        $band = @($j.band); $bx = New-Object float[] $band.Count; $by = New-Object float[] $band.Count
        for ($k = 0; $k -lt $band.Count; $k++) { $bx[$k] = [float]$band[$k][0]; $by[$k] = [float]$band[$k][1] }
        $lv.BandX = $bx; $lv.BandY = $by
        $hasTiles = $null -ne $j.PSObject.Properties['tiles'] -and $null -ne $j.tiles
        $lv.Tiles = $(if ($hasTiles) { [string[]]@($j.tiles) } else { $null })
        return $lv
    } catch { return $null }
}

function Read-PantheonTileInputs {
    # Every kept level at once, oldest first, as TileLevelInput (the checks; learning reads one at a time, below).
    param([string]$Folder)
    Import-PantheonTilesType
    $list = New-Object 'System.Collections.Generic.List[Pantheon.TileLevelInput]'
    foreach ($f in (Get-PantheonTileInputFiles -Folder $Folder)) { $lv = Read-PantheonTileInput -File $f; if ($lv) { $list.Add($lv) } }
    return , $list
}
function Limit-PantheonTileInputs {
    # Keeps the newest -Keep levels in maps\ (a level is its .json and .png), and of those no more than -MaxBytes.
    param([string]$Folder, [int]$Keep = $script:TilesKeep, [long]$MaxBytes = $script:TilesMaxBytes)
    $maps = Join-Path $Folder 'maps'; if (-not (Test-Path -LiteralPath $maps)) { return 0 }
    # Newest by the mission's start and the page in the name (<startedAt>-<page>, as the trail saves them), so a copied
    # folder keeps the same ones; another name by its file's time.
    $when = { param($f) if ($f.BaseName -match '^(\d+)-(\d+)$') { [long]$Matches[1] } else { ([DateTimeOffset]$f.LastWriteTimeUtc).ToUnixTimeMilliseconds() } }
    $all = @(Get-ChildItem -LiteralPath $maps -Filter '*.json' -File | Sort-Object @{ Expression = { & $when $_ } }, @{ Expression = { if ($_.BaseName -match '^\d+-(\d+)$') { [int]$Matches[1] } else { 0 } } }, Name -Descending)
    $gone = 0; $used = [long]0; $n = 0; $drop = New-Object System.Collections.ArrayList
    foreach ($f in $all) {
        $png = [System.IO.Path]::ChangeExtension($f.FullName, '.png')
        $used += $f.Length + $(if (Test-Path -LiteralPath $png) { (Get-Item -LiteralPath $png).Length } else { 0 }); $n++
        if ($n -gt $Keep -or $used -gt $MaxBytes) { [void]$drop.Add($f) }
    }
    foreach ($f in @($drop)) {
        Remove-Item -LiteralPath $f.FullName -Force -ErrorAction SilentlyContinue
        Remove-Item -LiteralPath ([System.IO.Path]::ChangeExtension($f.FullName, '.png')) -Force -ErrorAction SilentlyContinue
        $gone++
    }
    return $gone
}

Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move (Move-PantheonTilesOneStep)
function Move-PantheonTilesOneStep {
    # (2026-12-23, one-step writers) -From put in -To's place in one step: Windows' replacing move (MoveFileEx with
    # replace-existing, through Microsoft.VisualBasic's FileSystem.MoveFile), also when there is no file yet. File.Replace
    # is two steps for anyone looking (the old file renamed away, then the new one in), and left no file for a moment at
    # nearly every write (see Move-PantheonFileIntoPlace, Pantheon.Account.psm1). With -Prev, the file it replaces is
    # copied there first. A copy or move refused while someone has the file open (5, 32) is tried again, 10 times
    # about 50 ms apart, unevenly (2026-12-27): five even waits were at times all met by whatever looks at the file.
    param([string]$From, [string]$To, [string]$Prev = '')
    for ($i = 1; ; $i++) {
        try {
            if ($Prev -and [System.IO.File]::Exists($To)) { [System.IO.File]::Copy($To, $Prev, $true) }
            [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($From, $To, $true); return
        }
        catch {
            # (one catch clause, the kind asked inside: see the code rule in Test-Pantheon.ps1)
            $ex = $_.Exception.GetBaseException()
            if ($i -ge 10 -or -not ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }
            Start-Sleep -Milliseconds (Get-Random -Minimum 10 -Maximum 91)
        }
    }
}
function Move-PantheonTileFile {
    # (2026-12-23, Forseti's second look at review 0.1.92) A finished .tmp put in a file's place in one step (Move-Item
    # -Force deletes it first, so a stop or a read in between found no atlas). (2026-12-23, one-step writers) File.Replace
    # was not one step either: no file for a moment at every write (1,000 of 1,000 on a made-up file); Windows' replacing
    # move is.
    param([string]$From, [string]$To)
    Move-PantheonTilesOneStep -From $From -To $To
}

function Update-PantheonTileAtlas {
    # Learns from the kept levels and writes atlas.json. Waits (returns ok false, waiting true) while Warframe runs,
    # unless -Force. The work runs on this thread at the lowest priority, put back after.
    # (2026-12-23, Forseti's second look at review 0.1.92) -Box: the background run's box; its stop (the helper's stop)
    # ends the run between two levels. The game is looked for again between levels too: learning never runs on beside
    # a game started again, it stops with waiting (nothing is written, the old atlas stays). -GameOn: the checks' stand-in
    # for that look.
    param($Settings, [switch]$Force, [long]$NowMs = 0, [string]$LogPath = '', $Box = $null, [scriptblock]$GameOn = $null)
    if (-not $NowMs) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    if (-not $GameOn) { $GameOn = { Test-PantheonGameRunning } }
    $wait = [ordered]@{ ok = $false; waiting = $true; problem = 'Warframe is running: learning waits until it is closed.' }
    if (-not $Force -and (& $GameOn)) { return $wait }
    # (review 0.1.92 #14, second look) The last session's EE.log is read first, before the C# is compiled (seconds on a
    # first run): the game started again in those seconds writes it anew.
    $text = $(if ($LogPath) { Read-PantheonTilesLogText -Path $LogPath } else { $null })
    Import-PantheonTilesType
    $folder = Get-PantheonTilesFolder -Settings $Settings
    [void](New-Item -ItemType Directory -Path $folder -Force)
    $trimmed = Limit-PantheonTileInputs -Folder $folder
    # (plan 56b) The maps of the last game session get their levels' tilesets and tile lists from its EE.log first.
    $paired = 0
    # Maps paired under older rules are paired again (or kept out, when the log that could check them is gone).
    $pair = Set-PantheonTileLevelLists -Folder $folder -LogText $text -Detail; $text = $null
    $paired = [int]$pair.paired
    $thread = [System.Threading.Thread]::CurrentThread; $was = $thread.Priority
    try {
        $thread.Priority = [System.Threading.ThreadPriority]::Lowest
        # (2026-12-23, review 0.1.92 #5) One level at a time: each is read, cut and let go of (its map and its per-pixel
        # labels) before the next is read; only the rooms' small masks stay for matching.
        $opt = New-Object Pantheon.TileOptions; $at = [Pantheon.TileLearner]::Begin()
        foreach ($f in (Get-PantheonTileInputFiles -Folder $folder)) {
            if ($Box -and $Box['stop']) { return [ordered]@{ ok = $false; stopped = $true; problem = 'the helper stopped' } }
            if (-not $Force -and (& $GameOn)) { return $wait }
            $lv = Read-PantheonTileInput -File $f
            if ($lv) { [Pantheon.TileLearner]::Add($at, $lv, $opt, $false) }
            $lv = $null
        }
        $at = [Pantheon.TileLearner]::Finish($at, $opt)
        $json = [Pantheon.TileLearner]::ToJson($at)
    } finally { $thread.Priority = $was }
    $named = @($at.Clusters | Where-Object { $_.Name }).Count
    $head = '{"rules":' + $script:TilesAtlasRules + ',"learnedAt":' + $NowMs + ',"levels":' + $at.Levels.Count + ',"named":' + $named + ',' + $json.Substring(1)
    $path = Join-Path $folder 'atlas.json'; $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $head, (New-Object System.Text.UTF8Encoding($false)))
    Move-PantheonTileFile -From $tmp -To $path
    $script:TilesAtlasCache = $null
    return [ordered]@{ ok = $true; levels = $at.Levels.Count; tiles = $at.Clusters.Count; named = $named; trimmed = $trimmed; paired = $paired; notGenerated = [int]$pair.notGenerated; keptOut = [int]$pair.keptOut; cutMs = [int]$at.CutMs; matchMs = [int]$at.MatchMs }
}

function Get-PantheonTileAtlas {
    # The learned atlas (parsed atlas.json), read again only when the file changes; $null when none has been learned.
    param($Settings)
    $path = Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'atlas.json'
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    $stamp = (Get-Item -LiteralPath $path).LastWriteTimeUtc.Ticks
    $c = $script:TilesAtlasCache
    if ($c -and $c.Path -eq $path -and $c.Stamp -eq $stamp) { return $c.Data }
    try { $data = [System.IO.File]::ReadAllText($path) | ConvertFrom-Json } catch { return $null }
    $script:TilesAtlasCache = @{ Path = $path; Stamp = $stamp; Data = $data }
    return $data
}

function Get-PantheonTileSummary {
    # For the tiles page: every tileset with its tiles (outline, doors, links, how often seen), no level outlines. While
    # the rooms are held back (TilesShowRooms), each tileset with its levels and no tiles, and roomsHeld.
    param($Settings, [switch]$WithRooms)
    $held = -not ($script:TilesShowRooms -or $WithRooms)
    $a = Get-PantheonTileAtlas -Settings $Settings
    if (-not $a) { return [ordered]@{ learned = $false; tilesets = @() } }
    $sets = [ordered]@{}
    foreach ($t in @($a.tiles)) {
        $s = [string]$t.tileset; if (-not $sets.Contains($s)) { $sets[$s] = New-Object System.Collections.ArrayList }
        [void]$sets[$s].Add($t)
    }
    $levelsOf = @{}; foreach ($l in @($a.levels)) { $s = [string]$l.tileset; $levelsOf[$s] = 1 + [int]$levelsOf[$s] }
    if ($held) { $out = foreach ($k in $levelsOf.Keys) { [ordered]@{ tileset = $k; levels = [int]$levelsOf[$k]; tiles = @() } }; return [ordered]@{ learned = $true; learnedAt = $a.learnedAt; levels = $a.levels; named = 0; roomsHeld = $true; tilesets = @($out) } }
    $out = foreach ($k in $sets.Keys) { [ordered]@{ tileset = $k; levels = [int]$levelsOf[$k]; tiles = @($sets[$k]) } }
    return [ordered]@{ learned = $true; learnedAt = $a.learnedAt; levels = $a.levels; named = $a.named; roomsHeld = $false; tilesets = @($out) }
}

function Get-PantheonTileLevel {
    # One kept level's rooms (outline in its map pixels, the tile's id, label and name), for the names on hover; none
    # while the rooms are held back (TilesShowRooms), with roomsHeld.
    param($Settings, [string]$Id, [switch]$WithRooms)
    $held = -not ($script:TilesShowRooms -or $WithRooms)
    $a = Get-PantheonTileAtlas -Settings $Settings
    if (-not $a) { return $null }
    $lv = @($a.levels | Where-Object { [string]$_.id -ceq $Id }) | Select-Object -First 1
    if (-not $lv) { return $null }
    $byId = @{}; foreach ($t in @($a.tiles)) { $byId[[int]$t.id] = $t }
    $rooms = foreach ($r in @($(if ($held) { @() } else { $lv.rooms }))) {
        $t = $(if ([int]$r.tile -ge 0) { $byId[[int]$r.tile] } else { $null })
        [ordered]@{ tile = [int]$r.tile; label = $(if ($t) { [string]$t.label } else { '' }); name = $(if ($t) { $t.name } else { $null }); doors = [int]$r.doors; outline = @($r.outline) }
    }
    # Where the level's picture sits in the level's map (the trail's frame), so a point of the map's big view finds its room.
    $ox = 0; $oy = 0
    try {
        $f = Join-Path (Join-Path (Get-PantheonTilesFolder -Settings $Settings) 'maps') ([string]$lv.id + '.json')
        if ([string]$lv.id -match '^[A-Za-z0-9_-]+$' -and (Test-Path -LiteralPath $f)) { $j = [System.IO.File]::ReadAllText($f) | ConvertFrom-Json; if ($j.PSObject.Properties['originX']) { $ox = [double]$j.originX; $oy = [double]$j.originY } }
    } catch { }
    return [ordered]@{ id = [string]$lv.id; tileset = [string]$lv.tileset; w = [int]$lv.w; h = [int]$lv.h; originX = $ox; originY = $oy; roomsHeld = $held; rooms = @($rooms) }
}

function Get-PantheonEeTileLists {
    # From EE.log text: each generated level (RegionMgrImpl::SetLevel /Lotus/Levels/Proc/<set>/<mission>/<code>.lp) with
    # the tiles named until the next level (/Lotus/Levels/<set>/<tile>/..., kit folders left out), in the order first
    # named. Its own small reader, so the EE.log module is not changed; the same rules as phase A's atlas.js.
    param([string]$Text)
    $kit = $script:TilesKit; $kitSet = $script:TilesKitSet
    $levels = New-Object System.Collections.ArrayList; $cur = $null
    foreach ($line in ($Text -split "`r?`n")) {
        if ($line.IndexOf('/Lotus/Levels/', [StringComparison]::Ordinal) -lt 0) { continue }
        $m = [regex]::Match($line, '^([\d.]+) Sys \[Info\]: RegionMgrImpl::SetLevel /Lotus/Levels/Proc/([^/]+)/([^/]+)/([^\s/]+)\.lp')
        if ($m.Success) {
            $cur = [ordered]@{ at = [double]$m.Groups[1].Value; tileset = $m.Groups[2].Value; mission = $m.Groups[3].Value; code = $m.Groups[4].Value; tiles = (New-Object System.Collections.ArrayList) }
            [void]$levels.Add($cur); continue
        }
        if ($line -match 'RegionMgrImpl::SetLevel ') { $cur = $null; continue }
        if (-not $cur) { continue }
        foreach ($p in [regex]::Matches($line, $script:TilesNameRx)) {
            $set = $p.Groups[1].Value; $tile = $p.Groups[2].Value
            if ($set -match $kitSet -or $tile -match $kit) { continue }
            $name = $set + '/' + $tile; if (-not $cur.tiles.Contains($name)) { [void]$cur.tiles.Add($name) }
        }
    }
    # The game loads a level twice (a client and a server copy): keep the one that named more tiles.
    $best = [ordered]@{}
    foreach ($l in $levels) { $k = $l.code; if (-not $best.Contains($k) -or $l.tiles.Count -gt $best[$k].tiles.Count) { $best[$k] = $l } }
    return @($best.Values | Where-Object { $_.tiles.Count -gt 0 } | ForEach-Object { [ordered]@{ at = $_.at; tileset = $_.tileset; mission = $_.mission; code = $_.code; tiles = @($_.tiles) } })
}

function Get-PantheonEeLevelRun {
    # From EE.log text: the session's wall-clock start (the "Current time: ... [UTC: ...]" line), the time of its last
    # line, and every level set, in load order: { at (Unix ms), tileset, mission, code, generated, tiles }. A generated
    # level is /Lotus/Levels/Proc/<set>/<mission>/<code>.lp (not the orbiter's or a relay's); any other is a boundary (generated
    # false; kind notTiles when known not to be a tile level, else unknown), except the scenes set over a level that goes on (portraits,
    # cut scenes, the Liset's flight, the star chart), which are left out. The game sets a level twice in a row (client
    # and server): one entry, its tiles together. Kit folders left out, as above.
    param([string]$Text)
    $out = [ordered]@{ startMs = 0; endMs = 0; levels = @() }
    if (-not $Text) { return $out }
    $s = [regex]::Match($Text, 'Current time: [^\[\r\n]*\[UTC: ([A-Za-z]{3} [A-Za-z]{3} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4})\]')
    if (-not $s.Success) { return $out }
    $utc = [DateTime]::ParseExact(($s.Groups[1].Value -replace '\s+', ' '), 'ddd MMM d HH:mm:ss yyyy', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]'AssumeUniversal, AdjustToUniversal')
    $start = ([DateTimeOffset]$utc).ToUnixTimeMilliseconds(); $out.startMs = $start
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $kit = $script:TilesKit; $kitSet = $script:TilesKitSet
    $levels = New-Object System.Collections.ArrayList; $cur = $null; $last = 0.0
    foreach ($line in ($Text -split "`r?`n")) {
        $tm = [regex]::Match($line, '^!?(\d+\.\d+) '); if ($tm.Success) { $last = [double]::Parse($tm.Groups[1].Value, $inv) }
        if ($line.IndexOf('/Lotus/Levels/', [StringComparison]::Ordinal) -lt 0) { continue }
        $m = [regex]::Match($line, '^([\d.]+) .*?RegionMgrImpl::SetLevel (/Lotus/Levels/\S+)')
        if ($m.Success) {
            $path = $m.Groups[2].Value
            if ($path -match $script:TilesSceneLevel) { continue }   # set over the level: that level goes on
            $g = [regex]::Match($path, '^/Lotus/Levels/Proc/([^/]+)/([^/]+)/([^\s/]+)\.lp$')
            $nt = @($script:TilesNotTileLevels | Where-Object { $path -match $_.Match } | Select-Object -First 1)   # the orbiter, relays: never generated
            $gen = $g.Success -and -not $nt
            $kind = $(if ($gen) { 'generated' } elseif (-not $nt) { 'unknown' } elseif ($nt[0].Keep) { 'notTilesKept' } else { 'notTiles' })
            $code = $(if ($gen) { $g.Groups[3].Value } else { $path })
            if ($cur -and $cur.code -ceq $code) { continue }   # the second setting of the same level
            $cur = [ordered]@{ at = $start + [long][Math]::Round([double]::Parse($m.Groups[1].Value, $inv) * 1000); tileset = $(if ($gen) { $g.Groups[1].Value } else { '' }); mission = $(if ($gen) { $g.Groups[2].Value } else { '' }); code = $code; path = $path; generated = $gen; kind = $kind; tiles = (New-Object System.Collections.ArrayList) }
            [void]$levels.Add($cur); continue
        }
        if (-not $cur -or -not $cur.generated) { continue }
        foreach ($q in [regex]::Matches($line, $script:TilesNameRx)) {
            $set = $q.Groups[1].Value; $tile = $q.Groups[2].Value
            if ($set -match $kitSet -or $tile -match $kit) { continue }
            $name = $set + '/' + $tile; if (-not $cur.tiles.Contains($name)) { [void]$cur.tiles.Add($name) }
        }
    }
    $out.endMs = $start + [long][Math]::Round($last * 1000)
    $out.levels = @($levels | ForEach-Object { [ordered]@{ at = $_.at; tileset = $_.tileset; mission = $_.mission; code = $_.code; path = $_.path; generated = $_.generated; kind = $_.kind; tiles = @($_.tiles) } })
    return $out
}

function Test-PantheonTileMapUsable {
    # Whether a trail's kept map is learned: paired by the current rules with a generated level, not kept out.
    param($Doc)
    $p = $Doc.PSObject.Properties
    return [bool]($p['rules'] -and [int]$Doc.rules -ge $script:TilesRules -and $p['generated'] -and $Doc.generated -eq $true -and -not ($p['keptOut'] -and $Doc.keptOut))
}

function Set-PantheonTileLevelLists {
    # Pairs the kept level maps with the log's levels. A map not paired by the current rules (none yet, or older ones)
    # that began while this log was written: a mission's first page with the last level set before the page began
    # (SlackMs after, at most), its later levels with the levels the log set after that one, in order; a page whose
    # level the order does not fit takes the last level set before it. Then:
    #   a generated level set at most MaxGapMs before the level's first page: the map gets its tileset, the level's
    #     code and its tile list (none for a tileset whose tiles the log does not name: it is learned unnamed);
    #   a level known not to be a tile level (TilesNotTileLevels): its tile copy is deleted (the trail's own pictures
    #     are elsewhere), or kept out with its files when the list says Keep (relays); another level that is not generated: kept out with its files, its path noted (levelPath);
    #   no level before it, or a generated one set longer ago: kept out (keptOut), its files kept.
    # A map from before this log that the current rules have not paired: a pairing by older rules is kept when the map
    # proves it (a generated level, set within MaxGapMs before the level's first page); otherwise it is kept out. With
    # no log text only that older-pairing check runs. Returns how many maps were paired (with -Detail: paired,
    # notGenerated, keptOut).
    param([string]$Folder, [string]$LogText, [long]$SlackMs = 5000, [long]$MaxGapMs = $script:TilesMaxGapMs, [switch]$Detail)
    $res = [ordered]@{ paired = 0; notGenerated = 0; keptOut = 0 }
    $run = Get-PantheonEeLevelRun -Text $LogText
    $maps = Join-Path $Folder 'maps'
    if (-not (Test-Path -LiteralPath $maps)) { if ($Detail) { return $res }; return 0 }
    $levels = @($run.levels)
    $u8 = New-Object System.Text.UTF8Encoding($false)
    $put = { param($file, $doc) $tmp = $file + '.tmp'; [System.IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject $doc -Depth 6 -Compress), $u8); Move-PantheonTileFile -From $tmp -To $file }
    $set = { param($doc, [string]$name, $value) $doc | Add-Member -NotePropertyName $name -NotePropertyValue $value -Force }
    $docs = New-Object System.Collections.ArrayList; $old = New-Object System.Collections.ArrayList
    foreach ($f in @(Get-ChildItem -LiteralPath $maps -Filter '*.json' -File)) {
        try { $j = [System.IO.File]::ReadAllText($f.FullName) | ConvertFrom-Json } catch { continue }
        if (-not $j.PSObject.Properties['pageStartedMs']) { continue }
        if ($j.PSObject.Properties['rules'] -and [int]$j.rules -ge $script:TilesRules) { continue }   # done by these rules
        $ps = [long]$j.pageStartedMs
        $row = [pscustomobject]@{ File = $f.FullName; Doc = $j; Start = $ps; Mission = [long]$j.startedAt; Level = [int]$j.level }
        if ($run.startMs -and $ps -ge $run.startMs -and $ps -le $run.endMs + 60000) { [void]$docs.Add($row) }
        elseif ($j.PSObject.Properties['paired'] -or ($run.startMs -and $ps -lt $run.startMs)) { [void]$old.Add($row) }
        # else: not paired yet, and newer than this log (or no log): it waits for its own session's log
    }
    # From before this log: an older pairing that proves itself is kept; anything else is kept out.
    foreach ($g in @($old | Group-Object Mission, Level)) {
        $first = [long](@($g.Group | Sort-Object Start)[0].Start)
        foreach ($pg in $g.Group) {
            $d = $pg.Doc; $q = $d.PSObject.Properties
            $ok = $q['paired'] -and $d.paired -eq $true -and $q['levelAt'] -and [string]$d.tileset -and [string]$d.tileset -cne 'PlayerShip' -and [string]$d.tileset -cne 'Hub' -and
                ($first - [long]$d.levelAt) -le $MaxGapMs -and ($first - [long]$d.levelAt) -ge -$SlackMs
            & $set $d 'rules' $script:TilesRules; & $set $d 'generated' ([bool]$ok)
            if ($ok) { & $set $d 'keptOut' $false; $res.paired++ } else { & $set $d 'keptOut' $true; $res.keptOut++ }
            & $put $pg.File $d
        }
    }
    $before = { param([long]$at) $b = -1; for ($i = 0; $i -lt $levels.Count; $i++) { if ($levels[$i].at -le $at + $SlackMs) { $b = $i } else { break } }; $b }
    foreach ($g in @($docs | Group-Object Mission)) {
        $pages = @($g.Group | Sort-Object Level, Start)
        $nos = @($pages | ForEach-Object { $_.Level } | Sort-Object -Unique)
        $first = & $before ($pages[0].Start)
        foreach ($no in $nos) {
            $earliest = [long](@($pages | Where-Object { $_.Level -eq $no } | Sort-Object Start)[0].Start)
            $k = $first + [array]::IndexOf($nos, $no)
            if ($first -lt 0 -or $k -ge $levels.Count -or $levels[$k].at -gt $earliest + $SlackMs -or -not $levels[$k].generated) { $k = & $before $earliest }
            $lv = $(if ($k -ge 0) { $levels[$k] } else { $null })
            $what = $(if (-not $lv) { 'none' } elseif ($lv.kind -eq 'notTiles') { 'not generated' } elseif ($lv.kind -eq 'notTilesKept') { 'kept' } elseif (-not $lv.generated) { 'unknown' } elseif (($earliest - $lv.at) -gt $MaxGapMs) { 'far' } else { 'level' })
            foreach ($pg in @($pages | Where-Object { $_.Level -eq $no })) {
                $d = $pg.Doc
                if ($what -eq 'not generated') {
                    Remove-Item -LiteralPath $pg.File, ([System.IO.Path]::ChangeExtension($pg.File, '.png')) -Force -ErrorAction SilentlyContinue
                    $res.notGenerated++; continue
                }
                foreach ($n in 'levelCode', 'levelAt', 'levelPath') { if ($d.PSObject.Properties[$n]) { $d.PSObject.Properties.Remove($n) } }
                & $set $d 'rules' $script:TilesRules; & $set $d 'paired' ($what -eq 'level'); & $set $d 'generated' ($what -eq 'level' -or $what -eq 'far'); & $set $d 'keptOut' ($what -ne 'level')
                if ($lv) { $d.tileset = $lv.tileset; & $set $d 'levelCode' $lv.code; & $set $d 'levelAt' $lv.at } else { $d.tileset = '' }
                if ($what -eq 'unknown') { & $set $d 'levelPath' $lv.path }   # for the list of levels that are not tile levels
                $d.tiles = $(if ($what -eq 'level' -and @($lv.tiles).Count) { @($lv.tiles) } else { $null })
                if ($what -eq 'level') { $res.paired++ } else { $res.keptOut++ }
                & $put $pg.File $d
            }
        }
    }
    if ($Detail) { return $res }
    return [int]$res.paired
}
function Read-PantheonTilesLogText {
    # The lines of the log the pairing reads, read with shared access (the game may hold it open); $null when missing or
    # unreadable. (2026-12-23, review 0.1.92 #15) Read a line at a time, keeping only the session's start (Current
    # time:), the lines that name a level or a tile (/Lotus/Levels/) and the last line with a time (the session's end),
    # not the whole log as one string split into millions of lines.
    param([string]$Path)
    if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
    try {
        $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]'ReadWrite, Delete')
        try {
            $sr = New-Object System.IO.StreamReader($fs)
            $sb = New-Object System.Text.StringBuilder; $last = $null; $lastKept = $false
            while ($null -ne ($line = $sr.ReadLine())) {
                $keep = $line.IndexOf('/Lotus/Levels/', [StringComparison]::Ordinal) -ge 0 -or $line.IndexOf('Current time:', [StringComparison]::Ordinal) -ge 0
                if ($keep) { [void]$sb.Append($line).Append("`n") }
                if ($line.Length -gt 2 -and [char]::IsDigit($line[0])) { $last = $line; $lastKept = $keep }
            }
            if ($null -ne $last -and -not $lastKept) { [void]$sb.Append($last).Append("`n") }
            return $sb.ToString()
        } finally { $fs.Dispose() }
    } catch { return $null }
}
function Test-PantheonTilesDue {
    # Whether there is something to learn: a kept level map newer than the atlas (or no atlas yet). Cheap: file times only.
    param($Settings)
    $folder = Get-PantheonTilesFolder -Settings $Settings; $maps = Join-Path $folder 'maps'
    if (-not (Test-Path -LiteralPath $maps)) { return $false }
    $atlas = Join-Path $folder 'atlas.json'
    $since = $(if (Test-Path -LiteralPath $atlas) { (Get-Item -LiteralPath $atlas).LastWriteTimeUtc } else { [datetime]::MinValue })
    if (Test-Path -LiteralPath $atlas) {
        # Learned by older rules: due again (it reads only the head: the rules come first).
        $head = ''; try { $fs = [System.IO.File]::OpenRead($atlas); try { $buf = New-Object byte[] 64; $len = $fs.Read($buf, 0, 64); $head = [System.Text.Encoding]::ASCII.GetString($buf, 0, $len) } finally { $fs.Dispose() } } catch { }
        $rm = [regex]::Match($head, '^\{"rules":(\d+)'); if (-not $rm.Success -or [int]$rm.Groups[1].Value -lt $script:TilesAtlasRules) { return $true }
    }
    return [bool](@(Get-ChildItem -LiteralPath $maps -Filter '*.json' -File | Where-Object { $_.LastWriteTimeUtc -gt $since } | Select-Object -First 1).Count)
}
function Get-PantheonTilesCacheCounts {
    # (2026-12-23) Whether the tile atlas is kept (TilesAtlasCache), for the development builds' memory line.
    return [ordered]@{ atlasKept = [bool]$script:TilesAtlasCache }
}

# ---- (2026-12-25) the tile library, for the tiles page -------------------------------------------------------------------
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

Export-ModuleMember -Function Get-PantheonTileLibrary, Get-PantheonTileStamp, Get-PantheonTilePlace, Get-PantheonTileLevelPlace, Test-PantheonTilesFeedDue, Get-PantheonTilePictures, Invoke-PantheonTilesFeed
Export-ModuleMember -Function Get-PantheonTilesCacheCounts, Import-PantheonTilesType, Get-PantheonTilesFolder, Test-PantheonGameRunning, ConvertFrom-PantheonTileMapPicture, Save-PantheonTileMapPicture
Export-ModuleMember -Function Get-PantheonEeLevelRun, Test-PantheonTileMapUsable, Set-PantheonTileLevelLists, Read-PantheonTilesLogText, Test-PantheonTilesDue, Read-PantheonTileInputs, Get-PantheonTileInputFiles, Read-PantheonTileInput, Limit-PantheonTileInputs, Update-PantheonTileAtlas, Get-PantheonTileAtlas, Get-PantheonTileSummary, Get-PantheonTileLevel, Get-PantheonEeTileLists
