# Pantheon: the movement trail's reader (plan 55). Windows PowerShell 5.1.
#
# Asked (2026-12-18): a trail of the last 10 seconds of movement drawn on the game's map, and the whole
# mission's ground covered. This module finds where the player is: on its own background thread (a runspace), a few
# times a second while the helper says a mission is on, it takes the small square around the map's player arrow from
# the game window's own picture (PrintWindow, 2026-12-23: also while other windows are over the game, never the
# screen, so never another program or Pantheon's own overlay) and
# hands it to the map matcher (PantheonTrail.cs), which turns it into a place on a map of the level it stitches from
# those copies. Nothing is saved, nothing is sent anywhere, no input goes to the game and the game's memory is never
# read. The copies are thrown away at once; the stitched map lives in memory until the level ends.
#
# It talks to the helper and the overlay only through a synchronized table (Box):
#   set by the helper:  On (a mission is being played and the setting is on), Out (the overlay's Box: the short
#                       trail is written there as Trail and TrailAt), Mission (the mission's key), Level (a number
#                       the helper changes at each level load: a new map), Seconds (the short trail's length), Colour
#                       (its line's), ReseedMs (lost this long: a fresh map), Stop. Get-PantheonTrailKeys makes Mission and the level's key from the activity.
#   set here:           Ready, Ended, Error, Trip (a Pantheon.TrailMission: the mission's maps, one per level, each
#                       with its band), Pose (@{ x; y; yaw; at; ok; score }), Recent (@(@(dx, dy, ageMs), ...):
#                       the last Seconds of the current piece as offsets from the arrow in screen pixels, newest last),
#                       RecentAt, Arrow (@(x, y) on the screen), BandLength (map pixels walked on this map),
#                       Fixes, Misses, Ms (the last look's time), Why (the last miss), Reseeds (fresh maps begun after a loss),
#                       Relocated (times a lost map was found again).
#   to the overlay:     Trail = @{ points (the short trail); band (the mission's trail in view: x, y pairs, NaN pairs
#                       where it breaks); arrow; seconds }, TrailAt.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # (2026-12-19, step 2c) one folder per account

$script:TrailScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Drawing
        $m = $null; $level = $null
        $tr = New-Object Pantheon.TrailTracker     # each look's work (PantheonTrail.cs)
        $trip = $tr.Trip                           # the mission's maps, one per level (each with its band)
        $Box.Trip = $trip
        $missSince = 0L
        $bmp = $null; $bmpSize = 0
        # PANTHEON_TRAIL_FRAMES (tests and replays only): the looks take the PNG crops in this folder, in the order of their
        # names (each its Unix ms, the look's time), as if the screen showed them; then FramesDone. Never the screen.
        $frames = $null; $fi = 0
        if ($env:PANTHEON_TRAIL_FRAMES) { $frames = @(Get-ChildItem -LiteralPath $env:PANTHEON_TRAIL_FRAMES -Filter *.png | Sort-Object { [long]$_.BaseName }) }
        if ('Pantheon.Vision' -as [type]) { [Pantheon.Vision]::SetCaller('trail') }   # (2026-12-23) its pictures timed as the trail's
        $Box.Ready = $true
        while (-not $Box.Stop) {
            $t0 = [Environment]::TickCount
            $rate = [math]::Max(1, [int]$Box.Rate)
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            try {
                if (-not $Box.On) { $Box.Recent = @(); Start-Sleep -Milliseconds 250; continue }
                # A new level (or the first): a new map and a new set of pieces; the earlier levels of the same mission
                # keep their maps and bands (Trip), another mission drops them.
                if ($null -eq $m -or $level -ne $Box.Level) {
                    $tr.NewLevel([string]$Box.Mission); $m = $tr.M
                    $level = $Box.Level; $missSince = 0L
                }
                # PANTHEON_TRAIL_BLIND (tests only): never look, as if the game were never in front.
                $frame = $null
                if ($frames) {
                    if ($fi -ge $frames.Count) { $Box.FramesDone = $true; Start-Sleep -Milliseconds 50; continue }
                    $frame = New-Object System.Drawing.Bitmap($frames[$fi].FullName); $now = [long]$frames[$fi].BaseName; $fi++
                    $fh = [int][math]::Round($frame.Height / 0.40); $area = New-Object System.Drawing.Rectangle(0, 0, $fh, $fh)   # only the height counts
                } else {
                $win = $(if ($env:PANTHEON_TRAIL_BLIND) { [IntPtr]::Zero } else { [Pantheon.Vision]::WarframeWindow() })
                if ($win -eq [IntPtr]::Zero) { $Box.Recent = @(); Start-Sleep -Milliseconds 250; continue }
                $area = [Pantheon.Vision]::ClientArea($win)
                }
                if ($area.Width -lt 200 -or $area.Height -lt 200) { Start-Sleep -Milliseconds 250; continue }
                # The square around the arrow (65% across, 50% down of the game's picture), 0.40 of the height across;
                # the matcher works in map pixels of 2 crop pixels at 1080 rows, so the same sizes at any screen size.
                $side = [int]($area.Height * 0.40)
                $step = [math]::Max(1, [int][math]::Round(2.0 * $area.Height / 1080))
                $ax = $area.X + [int]($area.Width * 0.65); $ay = $area.Y + [int]($area.Height * 0.499)
                $Box.Arrow = @($ax, $ay)
                if ($side -ne $bmpSize) { if ($bmp) { $bmp.Dispose() }; $bmp = New-Object System.Drawing.Bitmap($side, $side, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb); $bmpSize = $side }
                $shot = $null
                if (-not $frame) {
                    # The square of the game window's own picture (its own pixels); no picture (minimised, hung, busy,
                    # black): no look this time, and not taken for a lost map.
                    $part = New-Object System.Drawing.Rectangle(([int]($area.Width * 0.65) - [int]($side / 2)), ([int]($area.Height * 0.499) - [int]($side / 2)), $side, $side)
                    $shot = [Pantheon.Vision]::CaptureWindow($win, $part)
                    if (-not $shot) { Start-Sleep -Milliseconds 250; continue }
                }
                $g = [System.Drawing.Graphics]::FromImage($bmp)
                try { if ($frame) { $g.DrawImage($frame, 0, 0, $side, $side); $frame.Dispose() } else { $g.DrawImageUnscaled($shot, 0, 0) } } finally { $g.Dispose(); if ($shot) { $shot.Dispose() } }
                # (2026-12-18, "The trail is showing, but it's not good. improve it") Each look's work is in the C#
                # TrailTracker (PantheonTrail.cs): the matcher's measured settings, the prediction, the pieces of the line,
                # a fresh map after a loss and finding the lost map again. A replay of recorded looks runs the same code.
                $tr.Step = $step; $tr.Seconds = [math]::Max(1, [int]$Box.Seconds); $tr.ReseedMs = [int]$Box.ReseedMs; $tr.JunkReseedMs = [math]::Min(1000, [int]$Box.ReseedMs)
                $f = $tr.Look($bmp, $now)
                $m = $tr.M
                $Box.Ms = [math]::Round($f.Ms, 1); $Box.Reseeds = $trip.Reseeds; $Box.Relocated = $tr.Relocated
                if ($f.Ok) {
                    $Box.Fixes = $m.Fixes; $Box.BandLength = $m.BandLength
                    $missSince = 0L
                    $Box.Pose = @{ x = $f.X; y = $f.Y; yaw = $f.Yaw; at = $now; ok = $true; score = [math]::Round($f.Score, 2) }
                    # The short trail as the map shows it now: the current piece's last seconds, turned and placed by this fix.
                    $Box.Recent = $tr.Recent($now).ToArray(); $Box.RecentAt = $now
                    # Straight to the overlay (its Box, when the helper has given it): the helper's own loop is slower.
                    $out = $Box.Out
                    # band: the mission's trail within the trail window (0.3 of the height around the arrow), x, y pairs.
                    if ($out -and @($Box.Recent).Count -ge 2) { $out.Trail = @{ points = $Box.Recent; band = $(if ($Box.Band) { $m.BandView($area.Height * 0.3) } else { $null }); arrow = @($ax, $ay); seconds = [int]$Box.Seconds; colour = [string]$Box.Colour }; $out.TrailAt = [DateTime]::UtcNow }
                } else {
                    $Box.Misses = $m.Misses; $Box.Why = $f.Why
                    if ($missSince -eq 0) { $missSince = $now }
                    # Lost for more than a moment: nothing drawn (the map may be hidden, or the place is unknown).
                    if ($now - $missSince -gt 600) { $Box.Recent = @() }
                }
            } catch { $Box.Error = $_.Exception.Message; Start-Sleep -Milliseconds 500 }
            $spent = [Environment]::TickCount - $t0
            # (2026-12-18, in-game cost) Fewer looks while the player stands still or the map is hidden (TrailTracker.GapMs).
            Start-Sleep -Milliseconds ([math]::Max(10, $tr.GapMs([int](1000 / $rate)) - $spent))
        }
        if ($bmp) { $bmp.Dispose() }
    } catch { $Box.Error = $_.Exception.Message }
    finally { $Box.Ended = $true }
}

function Start-PantheonTrailReader {
    # Starts the reader's thread. The map matcher and the screen reader must be loaded first (Import-PantheonTrail,
    # Import-PantheonLiveVision): their types are shared by every thread of the helper. Returns @{ Box; Shell; Runspace;
    # Handle } or throws.
    param([int]$Rate = 5, [int]$Seconds = 10)
    if (-not ('Pantheon.TrailMatcher' -as [type]) -or -not ('Pantheon.Vision' -as [type])) { throw 'The trail reader needs the map matcher and the screen reader loaded first.' }
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; ReseedMs = 3000; Reseeds = 0; Error = ''; Stop = $false; On = $false; Out = $null; Level = 0; Mission = ''; MissionName = ''; MissionAt = 0; SavedLooks = 0; Trip = $null; Seconds = $Seconds; Colour = 'cyan'; Band = $false; Rate = $Rate
        Pose = $null; Recent = @(); RecentAt = 0; Arrow = $null; Relocated = 0; BandLength = 0; Fixes = 0; Misses = 0; Ms = 0; Why = '' })
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    [void]$shell.AddScript($script:TrailScript.ToString()).AddArgument($box)
    $handle = $shell.BeginInvoke()
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while (-not $box.Ready -and -not $box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    if (-not $box.Ready) {
        $why = $(if ($box.Error) { $box.Error } else { 'it did not start in time' })
        try { $shell.Stop(); $shell.Dispose(); $runspace.Dispose() } catch { }
        throw "The trail reader could not start: $why"
    }
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle }
}

function Stop-PantheonTrailReader {
    param($Reader)
    if (-not $Reader) { return }
    $Reader.Box.Stop = $true
    $deadline = [DateTime]::UtcNow.AddSeconds(3)
    while (-not $Reader.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    try { if (-not $Reader.Box.Ended) { $Reader.Shell.Stop() }; $Reader.Shell.Dispose(); $Reader.Runspace.Dispose() } catch { }
}

function Get-PantheonTrailKeys {
    # The mission's key and its level's key, from the live reader's activity: a new mission starts the trail afresh, a
    # level load inside it (activity.levelLoads, a count the log reader keeps) starts a new map page of the same trail.
    param($Activity)
    if (-not $Activity) { return $null }
    $mission = "$($Activity['startedAt'])|$($Activity['name'])"
    $loads = 0
    if ($Activity -is [System.Collections.IDictionary] -and $Activity.Contains('levelLoads') -and $null -ne $Activity['levelLoads']) { $loads = [int]$Activity['levelLoads'] }
    @{ mission = $mission; level = "$mission|$loads" }
}

# ---- phase 3: each mission's picture and numbers, kept on this PC for Lachesis ------------------------------------------
# <DataRoot>\accounts\<key>\trails\index.json (rows, newest first) and <startedAt>.png beside it; the last TrailKeep
# missions only. (2026-12-19, step 2c) One folder per account: written for the account playing, read for the one chosen
# in Pantheon (Pantheon.AccountStores.psm1); <DataRoot>\trails with no account.
$script:TrailKeep = 300
# (2026-12-21, the owner: "I want a map printout available of the last mission with a toggle for traversal trail") The
# big view's layers: <startedAt>.map.png (the map alone, at most TrailLayerSide px) and <startedAt>.path.json (the path
# as points in that picture's pixels). Kept for the newest TrailLayerKeep missions only (the owner: "manage how much
# space you're using up"); older rows keep only their small picture. Rows saved before this have no layers.
$script:TrailLayerSide = 1600
$script:TrailLayerKeep = 30

function Get-PantheonTrailFolder {
    param($Settings, [switch]$Play)
    if ($Play) { return (Get-PantheonAccountStorePath -Settings $Settings -Name 'trails' -Play) }
    return (Get-PantheonAccountStoreReadPath -Settings $Settings -Name 'trails')
}

function Get-PantheonTrailRecords {
    # The kept missions' rows, newest first (an empty list when there are none or the index cannot be read). -Folder:
    # that trails folder (Save-PantheonTrailRecord's), else the chosen account's.
    param($Settings, [string]$Folder = '')
    if (-not $Folder) { $Folder = Get-PantheonTrailFolder -Settings $Settings }
    $path = Join-Path $Folder 'index.json'
    if (-not (Test-Path -LiteralPath $path)) { return @() }
    try { return @(([System.IO.File]::ReadAllText($path) | ConvertFrom-Json) | Where-Object { $_ }) } catch { return @() }
}

# (2026-12-23) The mission's lock (TrailMission.Gate), which the reader holds for each look: a save takes it only while it
# copies (one level at a time), and keeps the longest wait for it and the longest hold, for measuring (TrailGateTimes).
$script:TrailGateTimes = @{ WaitMs = 0.0; HoldMs = 0.0 }
function Enter-PantheonTrailGate {
    param($Gate)
    if (-not $Gate) { return $null }
    $t = [Diagnostics.Stopwatch]::StartNew(); [System.Threading.Monitor]::Enter($Gate)
    $w = $t.Elapsed.TotalMilliseconds; if ($w -gt $script:TrailGateTimes.WaitMs) { $script:TrailGateTimes.WaitMs = $w }
    $t.Restart(); return $t
}
function Exit-PantheonTrailGate {
    param($Gate, $Clock)
    if (-not $Gate) { return }
    $h = $Clock.Elapsed.TotalMilliseconds; if ($h -gt $script:TrailGateTimes.HoldMs) { $script:TrailGateTimes.HoldMs = $h }
    [System.Threading.Monitor]::Exit($Gate)
}

function Save-PantheonTrailRecord {
    # Saves a mission's trail (a Pantheon.TrailMission) as its picture and a row of numbers, replacing an earlier save
    # of the same mission (its start, ms). Returns the row, or $null when there was nothing to keep.
    param($Settings, $Trip, [string]$Name, [long]$StartedAt, [int]$MaxSide = 480, [int]$Keep = $script:TrailKeep, [int]$LayerSide = $script:TrailLayerSide, [int]$LayerKeep = $script:TrailLayerKeep)
    if (-not $Trip -or $Trip.Looks -le 0 -or $StartedAt -le 0) { return $null }
    $dir = Get-PantheonTrailFolder -Settings $Settings -Play
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $file = "$StartedAt.png"
    # (2026-12-23) The reader changes the maps while it looks: the pictures are made under the mission's lock (the reader
    # waits at most for this copy), and encoded and written after it.
    $pic = $null; $layer = $null; $pathJson = $null; $whole = $true; $levels = 0; $distance = 0
    $gate = $Trip.Gate; $clock = Enter-PantheonTrailGate -Gate $gate
    try {
        $pic = $Trip.Picture($MaxSide)
        if ($LayerKeep -gt 0 -and $Trip.PSObject.Methods['MapLayer']) { $layer = $Trip.MapLayer($LayerSide, [ref]$pathJson) }
        $levels = @($Trip.Pages | Where-Object { $_.BandCount -gt 0 }).Count
        $whole = (@($Trip.Pages | Where-Object { $_.BandCount -gt 0 -and $_.CutShort }).Count -eq 0)
        $distance = [math]::Round($Trip.Length)
    } finally { Exit-PantheonTrailGate -Gate $gate -Clock $clock }
    if ($pic) {
        $tmp = Join-Path $dir "$file.tmp"
        try { $pic.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $pic.Dispose() }
        Move-Item -LiteralPath $tmp -Destination (Join-Path $dir $file) -Force
    } else { $file = $null }
    # The big view's layers: the map alone and the path's points (MapLayer).
    $mapFile = $null; $pathFile = $null
    if ($layer) {
        if ($pathJson) {
            $mapFile = "$StartedAt.map.png"; $pathFile = "$StartedAt.path.json"
            $tmp = Join-Path $dir "$mapFile.tmp"
            try { $layer.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $layer.Dispose() }
            Move-Item -LiteralPath $tmp -Destination (Join-Path $dir $mapFile) -Force
            $tmp = Join-Path $dir "$pathFile.tmp"
            [System.IO.File]::WriteAllText($tmp, $pathJson, (New-Object System.Text.UTF8Encoding $false))
            Move-Item -LiteralPath $tmp -Destination (Join-Path $dir $pathFile) -Force
        } elseif ($layer) { $layer.Dispose() }
    }
    # (plan 56b) Each level's map with its band, for learning the level tiles (the tile atlas reads them).
    try { [void](Save-PantheonTrailLevels -Settings $Settings -Trip $Trip -Name $Name -StartedAt $StartedAt) } catch { }
    $row = [ordered]@{ startedAt = $StartedAt; name = $Name; savedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); levels = $levels
        distance = $distance; movingS = [math]::Round($Trip.MovingMs / 1000); stillS = [math]::Round($Trip.StillMs / 1000); lostS = [math]::Round($Trip.LostMs / 1000)
        looks = $Trip.Looks; fixed = $Trip.Fixed; picture = $file; mapLayer = $mapFile; pathLayer = $pathFile
        whole = $whole }
    $rows = @(@($row) + @(Get-PantheonTrailRecords -Settings $Settings -Folder $dir | Where-Object { [long]$_.startedAt -ne $StartedAt }) | Sort-Object { [long]$_.startedAt } -Descending)
    $kept = @($rows | Select-Object -First $Keep)
    foreach ($old in @($rows | Select-Object -Skip $Keep)) { if ($old.picture -and $old.picture -match '^\d+\.png$') { Remove-Item -LiteralPath (Join-Path $dir $old.picture) -Force -ErrorAction SilentlyContinue } }
    # Only the newest LayerKeep missions keep their big layers: the files of older (and dropped) rows go, and their rows say so.
    $n = 0
    foreach ($r in @($rows)) {
        $n++
        if ($n -le $LayerKeep -and $n -le $Keep) { continue }
        foreach ($k in @('mapLayer', 'pathLayer')) {
            $p = $r.PSObject.Properties[$k]; if (-not $p -and $r -is [System.Collections.IDictionary]) { if ($r.Contains($k)) { $v = $r[$k] } else { continue } } elseif ($p) { $v = $p.Value } else { continue }
            if ($v -and [string]$v -match '^\d+\.(map\.png|path\.json)$') { Remove-Item -LiteralPath (Join-Path $dir ([string]$v)) -Force -ErrorAction SilentlyContinue }
            if ($r -is [System.Collections.IDictionary]) { $r[$k] = $null } else { $r.$k = $null }
        }
    }
    $tmpI = Join-Path $dir 'index.json.tmp'
    [System.IO.File]::WriteAllText($tmpI, (ConvertTo-Json -InputObject @($kept) -Depth 4 -Compress), (New-Object System.Text.UTF8Encoding $false))
    Move-Item -LiteralPath $tmpI -Destination (Join-Path $dir 'index.json') -Force
    return $row
}

# ---- (2026-12-22, plan 56b: the tile atlas) each level's map, kept for learning its tiles -------------------------------
# <DataRoot>\tiles\maps\<startedAt>-<page>.png (grey: the map's bytes, mean x 4 + 1, 0 unknown) and .json beside it:
# { id, tileset, mission, startedAt, page, level, pageStartedMs, mapW, mapH, originX, originY, whole, band: [[x, y, piece]],
# tiles }; band points in the picture's pixels. (2026-12-23) <page> is the page's start (ms), which stays the same when
# an earlier page is dropped (it was the page's place in the mission, which moved; files named so are still read).
# whole: false when the map is cut short (the spill's limit, the left pages' limit, or the picture cut to MaxLevelSide);
# maps saved before it have none and may have lost their beginning. A save writes only the levels that changed since the
# last one (TrailMatcher.Version), and removes the files of pages it dropped as never got going. One folder for this PC (the
# tiles are the game's, not an account's); the newest TrailLevelKeep levels only. tileset and tiles stay empty until
# the level is paired with the log's level.
$script:TrailLevelKeep = 300
$script:TrailLevelMaxBytes = 100MB   # and at most this much of them (the tile atlas trims the same way)

function Save-PantheonTrailLevels {
    param($Settings, $Trip, [string]$Name, [long]$StartedAt, [int]$Keep = $script:TrailLevelKeep, [long]$MaxBytes = $script:TrailLevelMaxBytes)
    if (-not $Trip -or $StartedAt -le 0 -or $Keep -le 0) { return 0 }
    $dir = Join-Path $Settings.DataRoot 'tiles\maps'
    $have = @{}
    if (Test-Path -LiteralPath $dir) { foreach ($f in @(Get-ChildItem -LiteralPath $dir -File -Filter "$StartedAt-*")) { $have[$f.Name] = $true } }
    # One level at a time: its copy under the mission's lock (the reader waits only for it), then encoded and written with
    # the lock let go; one level's picture held at a time.
    $gate = $Trip.Gate; $clock = Enter-PantheonTrailGate -Gate $gate
    try { $pages = @($Trip.Pages); $dropped = @($(if ($Trip.PSObject.Properties['Dropped']) { $Trip.Dropped | Where-Object { $Trip.Written.Contains([long]$_) } })) } finally { Exit-PantheonTrailGate -Gate $gate -Clock $clock }
    $saved = 0; $i = -1
    foreach ($p in $pages) {
        $i++; $c = $null
        $clock = Enter-PantheonTrailGate -Gate $gate
        try {
            if (-not $p.PSObject.Methods['LevelPicture'] -or $p.BandCount -le 0 -or -not $Trip.Pages.Contains($p)) { continue }
            $id = "$StartedAt-$($p.StartedMs)"
            if ($p.Version -eq $p.SavedVersion -and $have["$id.json"] -and $have["$id.png"]) { continue }
            $x0 = 0; $y0 = 0
            $pic = $p.LevelPicture([ref]$x0, [ref]$y0); if (-not $pic) { continue }
            $c = @{ Page = $p; Id = $id; Index = $i; Pic = $pic; X0 = $x0; Y0 = $y0; Pts = $p.BandPoints(); Version = $p.Version; Whole = -not ($p.CutShort -or $p.LevelCut); Level = $p.LevelNo; Ms = $p.StartedMs }
        } finally { Exit-PantheonTrailGate -Gate $gate -Clock $clock }
        try {
            if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            $id = $c.Id; $w = $c.Pic.Width; $h = $c.Pic.Height
            $tmp = Join-Path $dir "$id.png.tmp"
            $c.Pic.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
            Move-Item -LiteralPath $tmp -Destination (Join-Path $dir "$id.png") -Force
            $band = New-Object System.Collections.ArrayList; $piece = 0; $pts = $c.Pts
            for ($k = 0; $k + 1 -lt $pts.Length; $k += 2) {
                if ([float]::IsNaN($pts[$k])) { $piece++; continue }
                [void]$band.Add(@([math]::Round($pts[$k] - $c.X0, 1), [math]::Round($pts[$k + 1] - $c.Y0, 1), $piece))
            }
            $doc = [ordered]@{ id = $id; tileset = ''; mission = $Name; startedAt = $StartedAt; page = $c.Index; level = $c.Level; pageStartedMs = $c.Ms
                mapW = $w; mapH = $h; originX = $c.X0; originY = $c.Y0; whole = $c.Whole; band = @($band); tiles = $null }
            $tmp = Join-Path $dir "$id.json.tmp"
            [System.IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject $doc -Depth 5 -Compress), (New-Object System.Text.UTF8Encoding $false))
            Move-Item -LiteralPath $tmp -Destination (Join-Path $dir "$id.json") -Force
            $c.Page.SavedVersion = $c.Version
            if ($Trip.PSObject.Properties['Written']) { $gate2 = Enter-PantheonTrailGate -Gate $gate; try { [void]$Trip.Written.Add([long]$c.Ms) } finally { Exit-PantheonTrailGate -Gate $gate -Clock $gate2 } }
            $saved++
        } finally { $c.Pic.Dispose() }
    }
    # The saved maps of pages this mission dropped as never got going (Reseed), and only those this mission object wrote.
    # Other files of the mission stay (when in doubt a map stays; the size cap tidies up): a reader
    # started again in the same mission (the setting turned off and on, a helper restart) has pages of its own, and the
    # pages left after a lost map was found again (Rejoin lays only their band onto the old page, not their map).
    foreach ($ms in $dropped) { foreach ($ext in '.json', '.png') { $n = "$StartedAt-$ms$ext"; if ($have[$n]) { Remove-Item -LiteralPath (Join-Path $dir $n) -Force -ErrorAction SilentlyContinue } } }
    if ($saved -gt 0) {
        # Newest by the mission's start and the page in the name (not the file's time: a copied folder keeps its order).
        $order = @(Get-ChildItem -LiteralPath $dir -Filter '*.json' -File | Where-Object { $_.Name -match '^\d+-\d+\.json$' } | Sort-Object @{ Expression = { [long]($_.BaseName -split '-')[0] } }, @{ Expression = { [long]($_.BaseName -split '-')[1] } } -Descending)
        $used = [long]0; $n = 0; $drop = New-Object System.Collections.ArrayList
        foreach ($f in $order) {
            $png = [System.IO.Path]::ChangeExtension($f.FullName, '.png')
            $used += $f.Length + $(if (Test-Path -LiteralPath $png) { (Get-Item -LiteralPath $png).Length } else { 0 }); $n++
            if ($n -gt $Keep -or $used -gt $MaxBytes) { [void]$drop.Add($f) }
        }
        foreach ($old in @($drop)) {
            Remove-Item -LiteralPath $old.FullName -Force -ErrorAction SilentlyContinue
            Remove-Item -LiteralPath ([System.IO.Path]::ChangeExtension($old.FullName, '.png')) -Force -ErrorAction SilentlyContinue
        }
    }
    return $saved
}

function Get-PantheonTrailRecordNear {
    # The kept trail of the mission that started at At (ms): the one whose start is nearest, within WithinMs (the log
    # reader and the mission records may time a start a little apart), or $null.
    param($Settings, [long]$At, [long]$WithinMs = 300000)
    $best = $null; $bestD = [long]::MaxValue
    foreach ($r in @(Get-PantheonTrailRecords -Settings $Settings)) {
        $d = [math]::Abs([long]$r.startedAt - $At)
        if ($d -le $WithinMs -and $d -lt $bestD) { $best = $r; $bestD = $d }
    }
    return $best
}

function Get-PantheonTrailLayers {
    # (2026-12-21) A kept mission's big view: @{ map = its map alone as a data: address; path = the path's points (the
    # JSON text MapLayer wrote) }, or $null when the mission has no layers (saved before they were kept, or older than
    # the newest missions that keep them).
    param($Settings, [long]$StartedAt)
    $row = @(Get-PantheonTrailRecords -Settings $Settings | Where-Object { [long]$_.startedAt -eq $StartedAt })[0]
    if (-not $row -or -not $row.PSObject.Properties['mapLayer'] -or -not $row.PSObject.Properties['pathLayer']) { return $null }
    $mapName = [string]$row.mapLayer; $pathName = [string]$row.pathLayer
    if ($mapName -notmatch '^\d+\.map\.png$' -or $pathName -notmatch '^\d+\.path\.json$') { return $null }
    $dir = Get-PantheonTrailFolder -Settings $Settings
    $mapPath = Join-Path $dir $mapName; $pathPath = Join-Path $dir $pathName
    if (-not (Test-Path -LiteralPath $mapPath) -or -not (Test-Path -LiteralPath $pathPath)) { return $null }
    [ordered]@{ map = 'data:image/png;base64,' + [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($mapPath)); path = [System.IO.File]::ReadAllText($pathPath) }
}

function Get-PantheonTrailPicture {
    # A kept mission's picture as a data: address (the page shows it as an image), or $null.
    param($Settings, [long]$StartedAt)
    $row = @(Get-PantheonTrailRecords -Settings $Settings | Where-Object { [long]$_.startedAt -eq $StartedAt })[0]
    if (-not $row -or -not $row.picture -or $row.picture -notmatch '^\d+\.png$') { return $null }
    $path = Join-Path (Get-PantheonTrailFolder -Settings $Settings) $row.picture
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    'data:image/png;base64,' + [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($path))
}

Export-ModuleMember -Function Save-PantheonTrailLevels, Get-PantheonTrailFolder, Start-PantheonTrailReader, Stop-PantheonTrailReader, Get-PantheonTrailKeys, Get-PantheonTrailRecords, Get-PantheonTrailRecordNear, Save-PantheonTrailRecord, Get-PantheonTrailPicture, Get-PantheonTrailLayers
