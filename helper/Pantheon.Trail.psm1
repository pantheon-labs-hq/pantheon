# Pantheon: the movement trail's reader (plan 55). Windows PowerShell 5.1.
#
# Asked (2026-12-18): a trail of the last 10 seconds of movement drawn on the game's map, and the whole
# mission's ground covered. This module finds where the player is: on its own background thread (a runspace), a few
# times a second while the helper says a mission is on, it copies the small square of the screen around the map's
# player arrow (only while Warframe is the window in front; Pantheon's own overlay windows are not in the copy) and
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
#                       RecentAt, Arrow (@(x, y) on the screen), Pieces (the latest pieces: lists of @(x, y, at) in
#                       the level's map pixels, the last seconds only), BandLength (map pixels walked on this map),
#                       Fixes, Misses, Ms (the last look's time), Why (the last miss), Reseeds (fresh maps begun after a loss).
#   to the overlay:     Trail = @{ points (the short trail); band (the mission's trail in view: x, y pairs, NaN pairs
#                       where it breaks); arrow; seconds }, TrailAt.

Set-StrictMode -Version 2.0

$script:TrailScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Drawing
        $m = $null; $level = $null
        $trip = New-Object Pantheon.TrailMission   # the mission's maps, one per level (each with its band)
        $Box.Trip = $trip
        $pieces = New-Object System.Collections.ArrayList
        $piece = $null
        $last = $null          # the last fix: @{ x; y; yaw; at }
        $prev = $null          # the one before (for the speed)
        $missSince = 0L
        $lastLook = 0L         # when the last look was (the mission's times count from it)
        $bmp = $null; $bmpSize = 0
        # PANTHEON_TRAIL_FRAMES (tests and replays only): the looks take the PNG crops in this folder, in the order of their
        # names (each its Unix ms, the look's time), as if the screen showed them; then FramesDone. Never the screen.
        $frames = $null; $fi = 0
        if ($env:PANTHEON_TRAIL_FRAMES) { $frames = @(Get-ChildItem -LiteralPath $env:PANTHEON_TRAIL_FRAMES -Filter *.png | Sort-Object { [long]$_.BaseName }) }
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
                    $m = $trip.Page([string]$Box.Mission)
                    $level = $Box.Level; $pieces = New-Object System.Collections.ArrayList; $piece = $null; $last = $null; $prev = $null
                    $Box.Pieces = $pieces
                }
                # PANTHEON_TRAIL_BLIND (tests only): never look, as if the game were never in front.
                $frame = $null
                if ($frames) {
                    if ($fi -ge $frames.Count) { $Box.FramesDone = $true; Start-Sleep -Milliseconds 50; continue }
                    $frame = New-Object System.Drawing.Bitmap($frames[$fi].FullName); $now = [long]$frames[$fi].BaseName; $fi++
                    $fh = [int][math]::Round($frame.Height / 0.40); $area = New-Object System.Drawing.Rectangle(0, 0, $fh, $fh)   # only the height counts
                } else {
                $win = $(if ($env:PANTHEON_TRAIL_BLIND) { [IntPtr]::Zero } else { [Pantheon.Vision]::WarframeInFront() })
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
                $g = [System.Drawing.Graphics]::FromImage($bmp)
                try { if ($frame) { $g.DrawImage($frame, 0, 0, $side, $side); $frame.Dispose() } else { $g.CopyFromScreen($ax - [int]($side / 2), $ay - [int]($side / 2), 0, 0, $bmp.Size) } } finally { $g.Dispose() }
                $m.Step = $step; $m.OuterRadius = 80; $m.InnerRadius = 9; $m.BlurRadius = 3; $m.Cell = 4
                $pts = $m.Prepare($bmp, $side / 2.0, $side / 2.0)
                # The prediction: the last speed carried on; a wide search after a miss or a gap.
                $pdx = 0.0; $pdy = 0.0; $wide = $true
                if ($last) {
                    $gap = $now - [long]$last.at
                    $wide = ($missSince -gt 0) -or $gap -gt 1000
                    if ($prev -and -not $wide) {
                        $dt = [math]::Max(1, [long]$last.at - [long]$prev.at)
                        $pdx = ($last.x - $prev.x) * $gap / $dt; $pdy = ($last.y - $prev.y) * $gap / $dt
                    }
                }
                $dtLook = $(if ($lastLook) { $now - $lastLook } else { 0 }); $lastLook = $now
                $f = $m.Locate($pts, $pdx, $pdy, 0, [bool]$wide)
                $Box.Ms = [math]::Round($f.Ms, 1)
                if ($f.Ok) {
                    $Box.Fixes = $m.Fixes
                    # A jump faster than anyone moves (a teleport, a fall-out, a false match) or a long loss starts a new piece.
                    # 300 map pixels a second: a recorded mission's fixes reached 260 (the fastest 1%) in bullet jumps.
                    $newPiece = -not $piece
                    if ($last) {
                        $dts = ($now - [long]$last.at) / 1000.0
                        $dd = [math]::Sqrt(($f.X - $last.x) * ($f.X - $last.x) + ($f.Y - $last.y) * ($f.Y - $last.y))
                        if ($dd -gt 15 + 300 * $dts -or $dts -gt 2.5) { $newPiece = $true }
                    }
                    if ($newPiece) { $piece = New-Object System.Collections.ArrayList; [void]$pieces.Add($piece) }
                    [void]$piece.Add(@([double]$f.X, [double]$f.Y, [long]$now))
                    # (phase 2) The mission's whole trail on this map: the ground covered, kept in the matcher. The pieces
                    # here keep only what the short trail needs (its seconds and a little more).
                    $m.AddBand($f.X, $f.Y, [bool]$newPiece); $Box.BandLength = $m.BandLength
                    $trip.Look($true, $f.X, $f.Y, $dtLook, [bool]$newPiece)   # (phase 3) the mission's times
                    $keepFrom = $now - 1000 * ([math]::Max(1, [int]$Box.Seconds) + 2)
                    while ($piece.Count -gt 2 -and [long]$piece[0][2] -lt $keepFrom) { $piece.RemoveAt(0) }
                    while ($pieces.Count -gt 3) { $pieces.RemoveAt(0) }
                    $prev = $(if ($newPiece) { $null } else { $last })
                    $last = @{ x = $f.X; y = $f.Y; yaw = $f.Yaw; at = $now }
                    $missSince = 0L
                    $Box.Pose = @{ x = $f.X; y = $f.Y; yaw = $f.Yaw; at = $now; ok = $true; score = [math]::Round($f.Score, 2) }
                    # The short trail as the map shows it now: each point of the current piece turned and placed by this fix.
                    $from = $now - 1000 * [math]::Max(1, [int]$Box.Seconds)
                    $rec = New-Object System.Collections.ArrayList
                    foreach ($q in $piece) {
                        if ([long]$q[2] -lt $from) { continue }
                        $c = $m.ToCrop([double]$q[0], [double]$q[1], 0, 0)
                        [void]$rec.Add(@([double]$c.X, [double]$c.Y, [long]($now - [long]$q[2])))
                    }
                    $Box.Recent = $rec.ToArray(); $Box.RecentAt = $now
                    # Straight to the overlay (its Box, when the helper has given it): the helper's own loop is slower.
                    $out = $Box.Out
                    # band: the mission's trail within the trail window (0.3 of the height around the arrow), x, y pairs.
                    if ($out -and $rec.Count -ge 2) { $out.Trail = @{ points = $Box.Recent; band = $m.BandView($area.Height * 0.3); arrow = @($ax, $ay); seconds = [int]$Box.Seconds; colour = [string]$Box.Colour }; $out.TrailAt = [DateTime]::UtcNow }
                } else {
                    $Box.Misses = $m.Misses; $Box.Why = $f.Why
                    $trip.Look($false, 0, 0, $dtLook, $false)
                    if ($missSince -eq 0) { $missSince = $now }
                    # Lost for more than a moment: nothing drawn (the map may be hidden, or the place is unknown).
                    if ($now - $missSince -gt 600) { $Box.Recent = @() }
                    # (2026-12-18) Lost for 3 s: a fresh map (TrailMission.Reseed; the map begun from a mission's arrival
                    # scene was never left, and the trail stayed lost for whole missions).
                    if ($now - $missSince -gt [int]$Box.ReseedMs) {
                        $m = $trip.Reseed(10); $Box.Reseeds = $trip.Reseeds
                        $pieces = New-Object System.Collections.ArrayList; $piece = $null; $last = $null; $prev = $null; $missSince = 0L
                        $Box.Pieces = $pieces
                    }
                }
            } catch { $Box.Error = $_.Exception.Message; Start-Sleep -Milliseconds 500 }
            $spent = [Environment]::TickCount - $t0
            Start-Sleep -Milliseconds ([math]::Max(10, [int](1000 / $rate) - $spent))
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
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; ReseedMs = 3000; Reseeds = 0; Error = ''; Stop = $false; On = $false; Out = $null; Level = 0; Mission = ''; MissionName = ''; MissionAt = 0; SavedLooks = 0; Trip = $null; Seconds = $Seconds; Colour = 'cyan'; Rate = $Rate
        Pose = $null; Recent = @(); RecentAt = 0; Arrow = $null; Pieces = $null; BandLength = 0; Fixes = 0; Misses = 0; Ms = 0; Why = '' })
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
# <DataRoot>\trails\index.json (rows, newest first) and <startedAt>.png beside it; the last TrailKeep missions only.
$script:TrailKeep = 300

function Get-PantheonTrailFolder { param($Settings) Join-Path $Settings.DataRoot 'trails' }

function Get-PantheonTrailRecords {
    # The kept missions' rows, newest first (an empty list when there are none or the index cannot be read).
    param($Settings)
    $path = Join-Path (Get-PantheonTrailFolder -Settings $Settings) 'index.json'
    if (-not (Test-Path -LiteralPath $path)) { return @() }
    try { return @(([System.IO.File]::ReadAllText($path) | ConvertFrom-Json) | Where-Object { $_ }) } catch { return @() }
}

function Save-PantheonTrailRecord {
    # Saves a mission's trail (a Pantheon.TrailMission) as its picture and a row of numbers, replacing an earlier save
    # of the same mission (its start, ms). Returns the row, or $null when there was nothing to keep.
    param($Settings, $Trip, [string]$Name, [long]$StartedAt, [int]$MaxSide = 480, [int]$Keep = $script:TrailKeep)
    if (-not $Trip -or $Trip.Looks -le 0 -or $StartedAt -le 0) { return $null }
    $dir = Get-PantheonTrailFolder -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $file = "$StartedAt.png"
    $pic = $Trip.Picture($MaxSide)
    if ($pic) {
        $tmp = Join-Path $dir "$file.tmp"
        try { $pic.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $pic.Dispose() }
        Move-Item -LiteralPath $tmp -Destination (Join-Path $dir $file) -Force
    } else { $file = $null }
    $row = [ordered]@{ startedAt = $StartedAt; name = $Name; savedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); levels = @($Trip.Pages | Where-Object { $_.BandCount -gt 0 }).Count
        distance = [math]::Round($Trip.Length); movingS = [math]::Round($Trip.MovingMs / 1000); stillS = [math]::Round($Trip.StillMs / 1000); lostS = [math]::Round($Trip.LostMs / 1000)
        looks = $Trip.Looks; fixed = $Trip.Fixed; picture = $file }
    $rows = @(@($row) + @(Get-PantheonTrailRecords -Settings $Settings | Where-Object { [long]$_.startedAt -ne $StartedAt }) | Sort-Object { [long]$_.startedAt } -Descending)
    $kept = @($rows | Select-Object -First $Keep)
    foreach ($old in @($rows | Select-Object -Skip $Keep)) { if ($old.picture -and $old.picture -match '^\d+\.png$') { Remove-Item -LiteralPath (Join-Path $dir $old.picture) -Force -ErrorAction SilentlyContinue } }
    $tmpI = Join-Path $dir 'index.json.tmp'
    [System.IO.File]::WriteAllText($tmpI, (ConvertTo-Json -InputObject @($kept) -Depth 4 -Compress), (New-Object System.Text.UTF8Encoding $false))
    Move-Item -LiteralPath $tmpI -Destination (Join-Path $dir 'index.json') -Force
    return $row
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

function Get-PantheonTrailPicture {
    # A kept mission's picture as a data: address (the page shows it as an image), or $null.
    param($Settings, [long]$StartedAt)
    $row = @(Get-PantheonTrailRecords -Settings $Settings | Where-Object { [long]$_.startedAt -eq $StartedAt })[0]
    if (-not $row -or -not $row.picture -or $row.picture -notmatch '^\d+\.png$') { return $null }
    $path = Join-Path (Get-PantheonTrailFolder -Settings $Settings) $row.picture
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    'data:image/png;base64,' + [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($path))
}

Export-ModuleMember -Function Start-PantheonTrailReader, Stop-PantheonTrailReader, Get-PantheonTrailKeys, Get-PantheonTrailRecords, Get-PantheonTrailRecordNear, Save-PantheonTrailRecord, Get-PantheonTrailPicture
