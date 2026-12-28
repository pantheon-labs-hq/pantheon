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
#                       Relocated (times a lost map was found again), Corner (the corner minimap is the one followed now), Other (the
#                       mission's maps of the other of the game's two maps: the big one and the minimap never share one).
#   to the overlay:     Trail = @{ points (the short trail); band (the mission's trail in view: x, y pairs, NaN pairs
#                       where it breaks); arrow; seconds }, TrailAt.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # a finished file put in place in one step; the list of missions read and saved whole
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
        # (2026-12-25) The wide looks for the mission's whole map (PantheonTrailWide.cs), a set per mission; $null when it
        # did not compile: then the reader's own maps are the mission's map, as before.
        $wide = $null; $wideOn = [bool]('Pantheon.TrailWide' -as [type])
        # (2026-12-25, the owner: "the map reader needs to be able to read the map from the mini map at the top left") The game
        # shows its big map or the corner minimap, never both. The minimap has a tracker and a mission of its own ($trS), as
        # its scale is not the big map's; MapChoice says which of the two is on the screen (PantheonTrailMini.cs). Box.Trip is
        # the one followed for more looks, Box.Other the other.
        $trB = $tr; $trS = $null; $pick = $null
        if ('Pantheon.MapChoice' -as [type]) { $trS = New-Object Pantheon.TrailTracker; $trS.Trip.Corner = $true; $pick = New-Object Pantheon.MapChoice; $Box.Other = $trS.Trip }
        $bmp = $null; $bmpSize = 0
        # PANTHEON_TRAIL_FRAMES (tests and replays only): the looks take the PNG crops in this folder, in the order of their
        # names (each its Unix ms, the look's time), as if the screen showed them; then FramesDone. Never the screen.
        $frames = $null; $fi = 0
        # With PANTHEON_TRAIL_WHOLE as well they are whole pictures of the game.
        $wholeFrames = [bool]$env:PANTHEON_TRAIL_WHOLE
        if ($env:PANTHEON_TRAIL_FRAMES) { $frames = @(Get-ChildItem -LiteralPath $env:PANTHEON_TRAIL_FRAMES -Filter *.png | Sort-Object { [long]$_.BaseName }) }
        if ('Pantheon.Vision' -as [type]) { [Pantheon.Vision]::SetCaller('trail') }   # (2026-12-23) its pictures timed as the trail's
        $far = $null
        # (2026-12-25) Development builds only (Box.CornerKeep: @{ module; root }): now and then the window's left top corner is
        # kept while the big map is hidden, out of the look's own picture (tools\Pantheon.CornerKeep.psm1).
        $ck = $null; $mapAt = 0L   # when the big map was last followed on this level: what the pictures wait for
        $keepCorner = {
            param($Picture, $Window, [int]$Rows, $Spot, [long]$At)
            try {
                if (-not $ck.state) { Import-Module $ck.module -DisableNameChecking; $ck.state = New-PantheonCornerKeep -Root $ck.root }
                if (-not (Test-PantheonCornerKeepDue -Keep $ck.state -Mission ([string]$Box.Mission) -Found ([bool]$Spot) -NowMs $At -Near ([bool]$pick.Close) -MapAt $mapAt)) { return }
                $r = Get-PantheonCornerKeepArea -Height $Rows
                $c = $(if ($Picture) { $Picture.Clone($r, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb) } else { [Pantheon.Vision]::CopyFromLook($Window, $r) })
                if ($c) { try { if (-not $Spot -and -not $pick.Close) { Set-PantheonHeldCorner -Keep $ck.state -Bitmap $c -NowMs $At } elseif (Save-PantheonCornerLook -Keep $ck.state -Bitmap $c -Spot $Spot -NowMs $At) { $Box.CornerKept = [int]$Box.CornerKept + 1 } } finally { $c.Dispose() } }
            } catch { $Box.Error = "Corner pictures: $($_.Exception.Message)"; $ck.off = $true }
        }
        $cost = New-Object Pantheon.LookCost; $steady = [Diagnostics.Stopwatch]::StartNew(); $Box.Cost = $cost   # what the looks cost, for /api/perf
        $meter = [bool][GC].GetMethod('GetAllocatedBytesForCurrentThread')   # what this thread has made, for a development build's memory line
        $Box.Ready = $true
        while (-not $Box.Stop) {
            $t0 = $steady.Elapsed.TotalMilliseconds; if ($meter) { $Box.Made = [GC]::GetAllocatedBytesForCurrentThread() }
            $rate = [math]::Max(1, [int]$Box.Rate)
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            if (-not $ck -and $Box.CornerKeep) { $ck = @{ module = $Box.CornerKeep.module; root = $Box.CornerKeep.root; state = $null; off = $false } }
            try {
                if (-not $Box.On) { $Box.Recent = @(); Start-Sleep -Milliseconds 250; continue }
                # A new level (or the first): a new map and a new set of pieces; the earlier levels of the same mission
                # keep their maps and bands (Trip), another mission drops them.
                if ($null -eq $m -or $level -ne $Box.Level) {
                    foreach ($t in @($trB, $trS)) { if ($t) { $t.NewLevel([string]$Box.Mission) } }; $m = $tr.M
                    $level = $Box.Level; $missSince = 0L; $mapAt = 0L; if ($ck -and $ck.state) { Clear-PantheonHeldCorner -Keep $ck.state }
                    if ($wideOn) {
                        if (-not $wide -or $wide.Mission -ne [string]$Box.Mission) { $wide = New-Object Pantheon.TrailWide; $wide.Mission = [string]$Box.Mission; $Box.Wide = $wide }
                        $wide.Level = [int]$Box.Level
                    }
                }
                # PANTHEON_TRAIL_BLIND (tests only): never look, as if the game were never in front.
                $frame = $null
                if ($frames) {
                    if ($fi -ge $frames.Count) { $Box.FramesDone = $true; Start-Sleep -Milliseconds 50; continue }
                    $frame = New-Object System.Drawing.Bitmap($frames[$fi].FullName); $now = [long]$frames[$fi].BaseName; $fi++
                    if ($wholeFrames) { $area = New-Object System.Drawing.Rectangle(0, 0, $frame.Width, $frame.Height) }
                    else { $fh = [int][math]::Round($frame.Height / 0.40); $area = New-Object System.Drawing.Rectangle(0, 0, $fh, $fh) }   # only the height counts
                } else {
                $win = $(if ($env:PANTHEON_TRAIL_BLIND) { [IntPtr]::Zero } else { [Pantheon.Vision]::WarframeWindow() })
                if ($win -eq [IntPtr]::Zero) { $Box.Recent = @(); Start-Sleep -Milliseconds 250; continue }
                $area = [Pantheon.Vision]::ClientArea($win)
                }
                if ($area.Width -lt 200 -or $area.Height -lt 200) { Start-Sleep -Milliseconds 250; continue }
                # The square around the arrow (Vision.LargeArrow: its place follows the picture's shape), 0.40 of the height
                # across; the matcher works in map pixels of 2 crop pixels at 1080 rows, so the same sizes at any screen size.
                $side = [int]($area.Height * 0.40)
                $step = [math]::Max(1, [int][math]::Round(2.0 * $area.Height / 1080))
                $spot = [Pantheon.Vision]::LargeArrow($area.Width, $area.Height); $ax = $area.X + $spot.X; $ay = $area.Y + $spot.Y
                $corner = $pick -and $pick.Corner
                if ($corner) { $ax = $area.X + [int][math]::Round($pick.Spot.X); $ay = $area.Y + [int][math]::Round($pick.Spot.Y); $side = 432; $step = 2 }
                $tr = $(if ($corner) { $trS } else { $trB }); $m = $tr.M; $trip = $tr.Trip; $Box.Corner = [bool]$corner
                $Box.Arrow = @($ax, $ay)
                if ($side -ne $bmpSize) { if ($bmp) { $bmp.Dispose() }; $bmp = New-Object System.Drawing.Bitmap($side, $side, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb); $bmpSize = $side }
                $shot = $null; $far = $null
                if ($corner) {
                    # The minimap's box, laid straight at twice its size: from there on it is read as the big map is.
                    $cb = $pick.Spot.Box
                    $shot = $(if ($frame) { $frame.Clone($cb, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb) } else { [Pantheon.Vision]::CaptureWindow($win, $cb) })
                    if ($shot -and $ck -and -not $ck.off) { & $keepCorner $frame $win $area.Height $pick.Spot $now }
                    if ($frame) { $frame.Dispose(); $frame = $null }
                    if (-not $shot) { Start-Sleep -Milliseconds 250; continue }
                    try {
                        if ($wide -and $wide.Due($now)) { $far = [Pantheon.MiniMap]::StraightPicture($shot, $cb.X, $cb.Y, $pick.Spot, [Pantheon.WideLook]::N) }
                        $flat = [Pantheon.MiniMap]::StraightPicture($shot, $cb.X, $cb.Y, $pick.Spot, $side)
                    } finally { $shot.Dispose() }
                    $shot = $flat
                }
                elseif (-not $frame) {
                    # The square of the game window's own picture (its own pixels); no picture (minimised, hung, busy,
                    # black): no look this time, and not taken for a lost map.
                    $part = New-Object System.Drawing.Rectangle(($spot.X - [int]($side / 2)), ($spot.Y - [int]($side / 2)), $side, $side)
                    # Every few seconds the whole see-through map as well, out of the same picture (nothing more is asked of
                    # the game). Only where the whole square lies in the window.
                    $ws = 0
                    if ($wide -and $wide.Due($now)) {
                        $ws = [int]($area.Height * [Pantheon.TrailWide]::Part); $wr = New-Object System.Drawing.Rectangle(($spot.X - [int]($ws / 2)), ($spot.Y - [int]($ws / 2)), $ws, $ws)
                        if ($wr.X -lt 0 -or $wr.Y -lt 0 -or $wr.Right -gt $area.Width -or $wr.Bottom -gt $area.Height) { $ws = 0 }
                    }
                    if ($ws -gt 0) { $two = [Pantheon.Vision]::CaptureParts($win, [System.Drawing.Rectangle[]]@($part, $wr)); if ($two) { $shot = $two[0]; $far = $two[1] } }
                    else { $shot = [Pantheon.Vision]::CaptureWindow($win, $part) }
                    if (-not $shot -and $far) { $far.Dispose(); $far = $null }
                    if (-not $shot) { Start-Sleep -Milliseconds 250; continue }
                }
                $g = [System.Drawing.Graphics]::FromImage($bmp)
                try { if ($frame -and $wholeFrames) { $g.DrawImage($frame, (New-Object System.Drawing.Rectangle(0, 0, $side, $side)), ($ax - [int]($side / 2)), ($ay - [int]($side / 2)), $side, $side, [System.Drawing.GraphicsUnit]::Pixel) } elseif ($frame) { $g.DrawImage($frame, 0, 0, $side, $side); $frame.Dispose(); $frame = $null } else { $g.DrawImageUnscaled($shot, 0, 0) } } finally { $g.Dispose(); if ($shot) { $shot.Dispose() } }
                # (2026-12-18, "The trail is showing, but it's not good. improve it") Each look's work is in the C#
                # TrailTracker (PantheonTrail.cs): the matcher's measured settings, the prediction, the pieces of the line,
                # a fresh map after a loss and finding the lost map again. A replay of recorded looks runs the same code.
                $tr.Step = $step; $tr.Seconds = [math]::Max(1, [int]$Box.Seconds); $tr.ReseedMs = [int]$Box.ReseedMs; $tr.JunkReseedMs = [math]::Min(1000, [int]$Box.ReseedMs)
                $f = $tr.Look($bmp, $now)
                $m = $tr.M
                # Whether this map was on the screen at all; the big one hidden, the corner of the same picture is looked at.
                if ($pick) {
                    $pick.Looked($f.Ok -or [string]$f.Why -notlike '*hidden*')
                    if ($pick.SearchCorner) {
                        if ($ck -and -not $ck.off -and (-not $frame -or $wholeFrames)) { & $keepCorner $frame $win $area.Height $null $now }
                        $sr = [Pantheon.MiniMap]::SearchArea($area.Height); $hud = [Pantheon.HudPlace]::Of($area.Width, $area.Height)
                        $nook = $(if ($frame) { $frame.Clone($sr, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb) } else { [Pantheon.Vision]::CopyFromLook($win, $sr) })
                        if ($nook) { try { $pick.Found([Pantheon.MiniMap]::Find($nook, $sr.X, $sr.Y, $area.Height, $hud.Scale, $hud.Shift)) } finally { $nook.Dispose() } }
                    }
                    if ($frame) { $frame.Dispose(); $frame = $null }
                    if ($trS.Trip.Fixed -gt $trB.Trip.Fixed) { $Box.Trip = $trS.Trip; $Box.Other = $trB.Trip } else { $Box.Trip = $trB.Trip; $Box.Other = $trS.Trip }
                }
                if ($far) {
                    # Not while the map is hidden (it would show the scene alone). Unit: the reader's map pixels in the wide map's.
                    if ($f.Ok -or [string]$f.Why -notlike '*hidden*') { if (-not $corner) { $wide.Unit = $step / (2.0 * $area.Height / 1080) }; [void]$wide.Offer($far, $now, $m.StartedMs, $f.Ok, $f.X, $f.Y, $f.Yaw, [bool]$corner) } else { $far.Dispose() }
                    $far = $null
                }
                $Box.Ms = [math]::Round($f.Ms, 1); $Box.Reseeds = $trip.Reseeds; $Box.Relocated = $tr.Relocated; $Box.Coloured = $tr.Coloured; $Box.ColouredFixed = $tr.ColouredFixed
                if ($f.Ok) {
                    $Box.Fixes = $m.Fixes; $Box.BandLength = $m.BandLength
                    if ($wide) { $wide.Here($m.StartedMs, $f.X, $f.Y, [bool]$corner) }
                    $missSince = 0L
                    # The big map is back: the corner's picture from while it was gone is worth keeping.
                    if (-not $corner) { $mapAt = $now; if ($ck -and $ck.state -and $ck.state.held -and -not $ck.off) { try { if (Save-PantheonHeldCorner -Keep $ck.state) { $Box.CornerKept = [int]$Box.CornerKept + 1 } } catch { $Box.Error = "Corner pictures: $($_.Exception.Message)"; $ck.off = $true } } }
                    $Box.Pose = @{ x = $f.X; y = $f.Y; yaw = $f.Yaw; at = $now; ok = $true; score = [math]::Round($f.Score, 2) }
                    # The short trail as the map shows it now: the current piece's last seconds, turned and placed by this fix.
                    # (2026-12-26) Set in the branches, not through $( ): that turned a line of one point into its three numbers, taken for three points, and the overlay failed on them.
                    if ($corner) { $Box.Recent = [Pantheon.MiniMap]::Line($tr.Recent($now), $pick.Spot).ToArray() } else { $Box.Recent = $tr.Recent($now).ToArray() }
                    $Box.RecentAt = $now
                    # Straight to the overlay (its Box, when the helper has given it): the helper's own loop is slower.
                    $out = $Box.Out
                    # band: the mission's trail within the trail window (0.3 of the height around the arrow), x, y pairs.
                    if ($out -and @($Box.Recent).Count -ge 2) { $out.Trail = @{ at = $now; points = $Box.Recent; band = $(if (-not $Box.Band) { $null } elseif ($corner) { , [Pantheon.MiniMap]::Band($m.BandView(260), $pick.Spot) } else { , $m.BandView($area.Height * 0.3) }); thin = $(if ($corner) { 0.5 } else { 1.0 }); edge = $(if ($corner) { , $pick.Spot.Edge } else { $null }); arrow = @($ax, $ay); seconds = [int]$Box.Seconds; colour = [string]$Box.Colour }; $out.TrailAt = [DateTime]::UtcNow }
                } else {
                    $Box.Misses = $m.Misses; $Box.Why = $f.Why
                    if ($missSince -eq 0) { $missSince = $now }
                    # The map closed (two looks in a row without it), or the place not known for more than a moment: the line
                    # goes at once, never left lying where the map was.
                    if ($tr.HiddenLooks -ge 2 -or $now - $missSince -gt 400) { $Box.Recent = @(); if ($Box.Out -and $Box.Out['Trail']) { $Box.Out.Trail = $null; $Box.Out.TrailAt = [DateTime]::UtcNow } }
                }
                if ($pick -and $pick.Close) { $spent = $steady.Elapsed.TotalMilliseconds - $t0; $cost.Add($steady.Elapsed.TotalMilliseconds, $spent); Start-Sleep -Milliseconds ($tr.WaitMs([int](1000 / $rate), $spent, $true)); continue }
            } catch { $Box.Error = $_.Exception.Message; if ($far) { $far.Dispose(); $far = $null }; Start-Sleep -Milliseconds 500 }
            $spent = $steady.Elapsed.TotalMilliseconds - $t0; $cost.Add($steady.Elapsed.TotalMilliseconds, $spent)
            # (2026-12-18, in-game cost) Fewer looks while the player stands still or the map is hidden, and when looks are dear (TrailTracker.WaitMs).
            Start-Sleep -Milliseconds ($tr.WaitMs([int](1000 / $rate), $spent))
        }
        if ($bmp) { $bmp.Dispose() }
        if ($ck -and $ck.state) { Clear-PantheonHeldCorner -Keep $ck.state }
    } catch { $Box.Error = $_.Exception.Message }
    finally { $Box.Ended = $true }
}

function Start-PantheonTrailReader {
    # Starts the reader's thread. The map matcher and the screen reader must be loaded first (Import-PantheonTrail,
    # Import-PantheonLiveVision): their types are shared by every thread of the helper. Returns @{ Box; Shell; Runspace;
    # Handle } or throws. CornerKeep: @{ module; root } to keep a few pictures of the corner (development builds).
    param([int]$Rate = 10, [int]$Seconds = 10, $CornerKeep = $null)
    if (-not ('Pantheon.TrailMatcher' -as [type]) -or -not ('Pantheon.Vision' -as [type])) { throw 'The trail reader needs the map matcher and the screen reader loaded first.' }
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; ReseedMs = 3000; Reseeds = 0; Error = ''; Stop = $false; On = $false; Out = $null; Level = 0; Mission = ''; MissionName = ''; MissionAt = 0; SavedLooks = 0; Trip = $null; Cost = $null; Other = $null; Corner = $false; CornerKeep = $CornerKeep; CornerKept = 0; Wide = $null; Seconds = $Seconds; Colour = 'cyan'; Band = $false; Rate = $Rate
        Pose = $null; Recent = @(); RecentAt = 0; Arrow = $null; Relocated = 0; Coloured = 0; ColouredFixed = 0; BandLength = 0; Fixes = 0; Misses = 0; Ms = 0; Why = '' })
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
# (2026-12-27, the owner: "the players need a place to see the last week's worth of map replays") Beyond that number every
# mission of the last seven days stays, up to TrailKeepWeek in all (the limit in bytes below holds for them too).
$script:TrailKeepWeek = 500
# (2026-12-21, the owner: "I want a map printout available of the last mission with a toggle for traversal trail") The
# big view's layers: <startedAt>.map.png (the map alone, at most TrailLayerSide px) and <startedAt>.path.json (the path
# as points in that picture's pixels). Kept for the newest TrailLayerKeep missions, TrailLayerMaxBytes of files at most
# (the owner: "manage how much space you're using up"); older rows keep only their small picture. Rows saved before this
# have no layers. (2026-12-26) 300, as many as the small pictures: with 30, a day of play took the day's first maps away.
# 30 real missions took 2.3 MB.
$script:TrailLayerSide = 1600
$script:TrailLayerKeep = 300
$script:TrailLayerMaxBytes = 60MB
# (2026-12-28) A trail that began more than this into its mission (ms) misses part of it: Pantheon was started or updated
# during the mission, or the map was not open. Of the first missions kept, the latest that was followed from its start began at 73 s.
$script:TrailLateMs = 90000
function Get-PantheonTrailLate {
    # How late (whole s) a trail began that misses the beginning of its mission, else 0. -Pages: when its levels began (Unix ms), or
    # -Path: the file of a kept mission's path, which says so.
    param([long]$StartedAt, $Pages = @(), [string]$Path = '')
    if ($Path) { $Pages = @(foreach ($m in [regex]::Matches([System.IO.File]::ReadAllText($Path), '"pageMs":(\d{12,14})')) { [long]$m.Groups[1].Value }) }
    $first = @($Pages | Sort-Object)[0]; if (-not $first -or $StartedAt -le 0) { return 0 }
    $late = [long]$first - $StartedAt; return $(if ($late -gt $script:TrailLateMs) { [int][math]::Round($late / 1000) } else { 0 })
}
$script:TrailWideSide = 3200   # the whole map's longer side at most (the viewer takes 4096)

function Get-PantheonTrailFolder {
    param($Settings, [switch]$Play)
    if ($Play) { return (Get-PantheonAccountStorePath -Settings $Settings -Name 'trails' -Play) }
    return (Get-PantheonAccountStoreReadPath -Settings $Settings -Name 'trails')
}

function Get-PantheonTrailRecords {
    # The kept missions' rows, newest first (an empty list when there are none or the index cannot be read). -Folder:
    # that trails folder (Save-PantheonTrailRecord's), else the chosen account's. -ToSave: the list is saved whole from
    # these rows, so a list held open just now is said (PantheonFileHeld), never taken for an empty or an older one.
    param($Settings, [string]$Folder = '', [switch]$ToSave)
    if (-not $Folder) { $Folder = Get-PantheonTrailFolder -Settings $Settings }
    $path = Join-Path $Folder 'index.json'
    $doc = Read-PantheonOwnFile -Path $path -List
    if ($ToSave) { Assert-PantheonOwnFileRead -Path $path }
    return @($(if ($doc) { $doc.items }))
}

function Save-PantheonTrailRows {
    # The rows (newest first) written as the folder's list, the one before kept as index.json.prev.
    param([string]$Folder, $Rows)
    Save-PantheonOwnFile -Path (Join-Path $Folder 'index.json') -Json (ConvertTo-Json -InputObject @($Rows) -Depth 4 -Compress)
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

function Get-PantheonTrailKeepCount {
    # How many of the rows (newest first) stay: TrailKeep, or all of the last seven days when they are more, up to TrailKeepWeek.
    param($Rows, [DateTimeOffset]$Now = [DateTimeOffset]::UtcNow)
    $week = $Now.AddDays(-7).ToUnixTimeMilliseconds(); $young = 0
    foreach ($r in @($Rows)) { if ([long]$r.startedAt -ge $week) { $young++ } }
    return [math]::Max($script:TrailKeep, [math]::Min($script:TrailKeepWeek, $young))
}

# ---- (2026-12-28) the open worlds, whose maps never change --------------------------------------------------------------------
# The Plains of Eidolon, the Orb Vallis, the Cambion Drift and Duviri (app/data/world-maps.json). The trail reader sees only scraps of
# them; a mission there is shown on the whole map instead (app/js/engine/world-map.js), with the places the game's log gave.
$script:WorldMapNames = $null
function Get-PantheonWorldPlace {
    # Which of them a mission is on: its id ("plains"), or ''. By the levels it loaded (-Levels: their paths), else by its name.
    param([string[]]$Levels = @(), [string]$Name = '')
    if ($null -eq $script:WorldMapNames) {
        # Read once; only the names stay in memory.
        $data = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\app\data\world-maps.json')) | ConvertFrom-Json
        $script:WorldMapNames = @($data.maps | ForEach-Object { @{ id = [string]$_.id; levels = @($_.levels); nodes = [string]$_.nodes } })
    }
    foreach ($l in @($Levels)) {
        if (-not $l) { continue }
        $parts = @(($l -replace '\.\w+$', '') -split '/' | Where-Object { $_ })
        foreach ($w in $script:WorldMapNames) { if (@($w.levels | Where-Object { $parts -ccontains $_ }).Count) { return $w.id } }
    }
    # Duviri's own level isn't known yet: a mission there is told by its name (The Circuit, played in its Undercroft, is none).
    foreach ($w in $script:WorldMapNames) { if ($Name -and $Name -cmatch $w.nodes) { return $w.id } }
    return ''
}
$script:WorldPlacesMax = 400
function ConvertTo-PantheonWorldPlaces {
    # A mission's places in the log as one text, "ms-from-its-start x z kind;...": kind 1 the player's own, 0 near the squad.
    # At most 400: all of the player's own there is room for, and every so-manieth of the others.
    param([long]$StartedAt, $Own = @(), $Near = @())
    $own = @(@($Own) | Where-Object { $_ -and @($_.pos).Count -eq 3 } | Select-Object -Last $script:WorldPlacesMax)
    $rest = @(@($Near) | Where-Object { $_ -and @($_.pos).Count -eq 3 }); $room = $script:WorldPlacesMax - $own.Count
    if ($room -le 0) { $rest = @() } elseif ($rest.Count -gt $room) { $every = [int][math]::Ceiling($rest.Count / $room); $rest = @(for ($i = 0; $i -lt $rest.Count; $i += $every) { $rest[$i] }) }
    $all = @(@($own | ForEach-Object { @{ at = [long]$_.at - $StartedAt; pos = $_.pos; kind = 1 } }) + @($rest | ForEach-Object { @{ at = [long]$_.at - $StartedAt; pos = $_.pos; kind = 0 } }) | Where-Object { $_ -and $_.at -ge 0 } | Sort-Object { $_.at })
    return (@($all | ForEach-Object { '{0} {1} {2} {3}' -f $_.at, [int][math]::Round([double]$_.pos[0]), [int][math]::Round([double]$_.pos[2]), $_.kind }) -join ';')
}

function Save-PantheonTrailRecord {
    # Saves a mission's trail (a Pantheon.TrailMission) as its picture and a row of numbers, replacing an earlier save
    # of the same mission (its start, ms). Returns the row, or $null when there was nothing to keep.
    param($Settings, $Trip, [string]$Name, [long]$StartedAt, [int]$MaxSide = 480, [int]$Keep = $script:TrailKeep, [int]$LayerSide = $script:TrailLayerSide, [int]$LayerKeep = $script:TrailLayerKeep, [long]$LayerMaxBytes = $script:TrailLayerMaxBytes, $Wide = $null, [string]$TileSet = '', [string]$Place = '', $Jumps = @(), $Places = @(), $Near = @(), $Events = @(), $Health = @(), $ClockOff = $null, $Other = $null, $TagMission = '', $TagEvents = @(), [switch]$KeepLooks, [string]$World = '', $Woke = @())
    # -World: the open world it was on (Get-PantheonWorldPlace): no picture and no layers are made, nothing is learned from its scraps,
    # and the row says which map it is (place) and where the log had the player (places; -Woke: about where).
    if (-not $Trip -or $Trip.Looks -le 0 -or $StartedAt -le 0) { return $null }
    $dir = Get-PantheonTrailFolder -Settings $Settings -Play
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    # Read before anything is drawn: when the list can't be read, nothing is done yet, and the caller tries again.
    $before = @(Get-PantheonTrailRecords -Settings $Settings -Folder $dir -ToSave | Where-Object { [long]$_.startedAt -ne $StartedAt })
    $file = "$StartedAt.png"
    # (2026-12-23) The reader changes the maps while it looks: the pictures are made under the mission's lock (the reader
    # waits at most for this copy), and encoded and written after it.
    $pic = $null; $layer = $null; $pathJson = $null; $whole = $true; $levels = 0; $distance = 0
    # (2026-12-25) Under the lock only the levels are copied (TrailMission.Shot); they are drawn from the copy after it.
    $sheet = $null; $gate = $Trip.Gate; $clock = Enter-PantheonTrailGate -Gate $gate
    try {
        $sheet = $Trip.Shot()
        $levels = @($Trip.Pages | Where-Object { $_.BandCount -gt 0 }).Count
        $whole = (@($Trip.Pages | Where-Object { $_.BandCount -gt 0 -and $_.CutShort }).Count -eq 0)
        $distance = [math]::Round($Trip.Length)
        $began = @($Trip.Pages | Where-Object { $_.BandCount -gt 0 } | ForEach-Object { [long]$_.StartedMs })
    } finally { Exit-PantheonTrailGate -Gate $gate -Clock $clock }
    # The paths on the other of the game's two maps count too. What is late teaches no tile tags: how often something is seen in a
    # tile would be counted wrong by a mission that shows only its end.
    if ($Other -and $Other.Mission -eq $Trip.Mission) { $clock = Enter-PantheonTrailGate -Gate $Other.Gate; try { $began += @($Other.Pages | Where-Object { $_.BandCount -gt 0 } | ForEach-Object { [long]$_.StartedMs }) } finally { Exit-PantheonTrailGate -Gate $Other.Gate -Clock $clock } }
    $late = Get-PantheonTrailLate -StartedAt $StartedAt -Pages $began; if ($late) { $TagMission = ''; $TagEvents = @() }
    if ($World) { $TagMission = ''; $TagEvents = @() } else { $pic = $sheet.Picture($MaxSide) }
    if ($LayerKeep -gt 0 -and -not $World) { $layer = $sheet.MapLayer($LayerSide, [ref]$pathJson) }
    if ($pic) {
        $tmp = Join-Path $dir "$file.tmp"
        try { $pic.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $pic.Dispose() }
        Move-PantheonFileOver -From $tmp -To (Join-Path $dir $file)
    } else { $file = $null }
    # The big view's layers: the map alone and the path's points (MapLayer).
    $mapFile = $null; $pathFile = $null
    if ($layer) {
        if ($pathJson) {
            $mapFile = "$StartedAt.map.png"; $pathFile = "$StartedAt.path.json"
            $tmp = Join-Path $dir "$mapFile.tmp"
            try { $layer.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $layer.Dispose() }
            Move-PantheonFileOver -From $tmp -To (Join-Path $dir $mapFile)
            $tmp = Join-Path $dir "$pathFile.tmp"
            [System.IO.File]::WriteAllText($tmp, $pathJson, (New-Object System.Text.UTF8Encoding $false))
            Move-PantheonFileOver -From $tmp -To (Join-Path $dir $pathFile)
        } elseif ($layer) { $layer.Dispose() }
    }
    # (2026-12-25, the owner: "holy cow is it chopped") The whole map made of the wide looks takes the place of these
    # pictures when it is done, some seconds later on a thread of its own (TrailWide.Finish).
    if ($Wide -and $mapFile -and $Wide.Taken -ge 3) {
        $paths = New-Object System.Collections.ArrayList
        $clock = Enter-PantheonTrailGate -Gate $gate
        try { foreach ($p in @($Trip.Pages)) { if ($p.BandCount -gt 0) { [void]$paths.Add(@($p.StartedMs, $p.LevelNo, $p.BandPoints(), $p.BandTimes($false), $p.BandTimes($true), $Trip.Corner)) } } } finally { Exit-PantheonTrailGate -Gate $gate -Clock $clock }
        # The paths walked on the other of the game's two maps (its own maps in the picture: TrailWide.CornerLevel).
        if ($Other -and $Other.Mission -eq $Trip.Mission) {
            $clock = Enter-PantheonTrailGate -Gate $Other.Gate
            try { foreach ($p in @($Other.Pages)) { if ($p.BandCount -gt 0) { [void]$paths.Add(@($p.StartedMs, $p.LevelNo, $p.BandPoints(), $p.BandTimes($false), $p.BandTimes($true), $Other.Corner)) } } } finally { Exit-PantheonTrailGate -Gate $Other.Gate -Clock $clock }
        }
        $blinks = New-Object 'System.Collections.Generic.List[long]'; foreach ($t in @($Trip, $Other)) { if ($t -and $t.Mission -eq $Trip.Mission) { $clock = Enter-PantheonTrailGate -Gate $t.Gate; try { $blinks.AddRange($t.Blinks) } finally { Exit-PantheonTrailGate -Gate $t.Gate -Clock $clock } } }
        $Wide.ClearPaths(); foreach ($q in $paths) { if ($q[5]) { $Wide.AddPath(-$q[0], ($q[1] + [Pantheon.TrailWide]::CornerLevel), $q[2], $q[3], $q[4]) } else { $Wide.AddPath($q[0], $q[1], $q[2], $q[3], $q[4]) } }
        # The tile library is one for this PC, as the tiles are the game's: lines and doors, nothing of the mission.
        $Wide.Set = $TileSet; $Wide.Place = $Place; $Wide.ClearLog(); $Wide.Blinks = $blinks; foreach ($j in @($Jumps)) { if ($j) { $Wide.LogJumps.Add([long]$j) } }; foreach ($o in @($Places)) { if ($o -and @($o.pos).Count -eq 3) { $Wide.AddLog([long]$o.at, [double]$o.pos[0], [double]$o.pos[2]) } }
        # Things the log gives a place for: the player was at some of them, which is all CheckLog needs. Not a squad mate's.
        foreach ($o in @($Near)) { if ($o -and @($o.pos).Count -eq 3) { $Wide.AddThing([long]$o.at, [double]$o.pos[0], [double]$o.pos[2]) } }
        $lack = $(if ($null -ne $ClockOff) { [long]$ClockOff } else { 0L })
        foreach ($o in @($Events)) {
            if ($o -isnot [System.Collections.IDictionary] -or @($o['pos']).Count -ne 3 -or [string]$o['who'] -eq 'mate') { continue }
            $Wide.AddThing(([long]$o['at'] + $lack), [double]$o['pos'][0], [double]$o['pos'][2])
        }
        $Wide.LibPath = Join-Path $Settings.DataRoot 'tiles\library\tiles.bin'
        # What marks a tile (Get-PantheonTileTagEvents, given by the helper): the map says afterwards which tile it was in.
        $Wide.TagEvents.Clear(); $Wide.TagMission = [string]$TagMission
        foreach ($e in @($TagEvents)) { if ($e) { $Wide.TagEvents.Add([Pantheon.TagEvent]::Of($e)) } }
        # Development builds keep what the map is made of (lines and places, no picture) for the newest two missions, so that a
        # map that came out badly can be made again elsewhere: TrailWide.FromKept.
        if ('Pantheon.TileFixes' -as [type]) { [Pantheon.TileFixes]::KeepCuts = [bool]$KeepLooks }   # (and the map as it was cut, for Daedalus' page Correct tiles)
        if ($KeepLooks) {
            $keepDir = Join-Path $Settings.DataRoot 'tiles\dev-looks'; $Wide.KeepTo = Join-Path $keepDir "$StartedAt.looks"
            foreach ($old in @(Get-ChildItem -LiteralPath $keepDir -Filter '*.looks' -File -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -ne "$StartedAt" } | Sort-Object Name -Descending | Select-Object -Skip 1)) { Remove-Item -LiteralPath $old.FullName -Force -ErrorAction SilentlyContinue }
        }
        $Wide.Finish((Join-Path $dir $mapFile), (Join-Path $dir $pathFile), $(if ($file) { Join-Path $dir $file } else { '' }), $script:TrailWideSide, $MaxSide)
    } elseif ($Wide) {
        $Wide.LibPath = Join-Path $Settings.DataRoot 'tiles\library\tiles.bin'; $Wide.Note($(if ($World) { 'fixed map' } elseif ($mapFile) { 'too few pictures of the map' } else { 'no map from the trail' }))
    }
    $row = [ordered]@{ startedAt = $StartedAt; name = $Name; savedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); levels = $levels
        distance = $distance; movingS = [math]::Round($Trip.MovingMs / 1000); stillS = [math]::Round($Trip.StillMs / 1000); lostS = [math]::Round($Trip.LostMs / 1000); hiddenS = [math]::Round($Trip.HiddenMs / 1000)
        looks = $Trip.Looks; fixed = $Trip.Fixed; picture = $file; mapLayer = $mapFile; pathLayer = $pathFile
        whole = $whole }
    if ($World) { $row.place = $World; $where = ConvertTo-PantheonWorldPlaces -StartedAt $StartedAt -Own $Places -Near (@($Near) + @($Woke)); if ($where) { $row.places = $where } }
    if ($late -and -not $World) { $row.lateS = $late }   # the trail misses the mission's first so many seconds
    # (2026-12-25) What the log told of the mission as it went (the live view's events: chosen by the mission's type, no
    # names), and what its times lack to the PC's clock, for the big view.
    $told = @(@($Events) | Where-Object { $_ -and $_.at -and $_.text } | Select-Object -First 200 | ForEach-Object {
        $from = $_; $e = [ordered]@{ at = [long]$_.at; kind = [string]$_.kind; text = [string]$_.text }
        # who: whom a down or a revive was about (you, mate, companion, unknown); owner: whose companion (you, mate).
        # (2026-12-28) mark: which mission event it is (trail-map.js draws each), step: its start, end or loss, or once; n: which
        # of several; boss: the mission's own or one that roams; pos: the thing's own place in the level, in metres.
        foreach ($k in 'who', 'owner', 'mark', 'step', 'n', 'boss') {
            $v = $(if ($from -is [System.Collections.IDictionary]) { $from[$k] } elseif ($from.PSObject.Properties[$k]) { $from.$k } else { $null })
            if ($null -ne $v -and "$v") { $e[$k] = [string]$v }
        }
        $v = $(if ($from -is [System.Collections.IDictionary]) { $from['pos'] } elseif ($from.PSObject.Properties['pos']) { $from.pos } else { $null })
        if (@($v).Count -eq 3) { $e['pos'] = @($v | ForEach-Object { [math]::Round([double]$_, 1) }) }
        $e })
    if ($told.Count) { $row.events = $told }
    if ($Wide -and $mapFile -and $Wide.Taken -ge 3 -and $TagMission) { $row.taught = 2 }   # its map teaches what happens in the tiles by itself (Get-PantheonTileTagMissions)
    # (2026-12-25, the owner: "I want the replay data from the mission to also include like defense targets health", "As it
    # changes") points: "at until value;..." (ms since startedAt by the PC's clock), at most some 300 of each, as one text:
    # it stays small in the index. Kept as long as the big map is.
    $inv = [Globalization.CultureInfo]::InvariantCulture
    $guard = @(@($Health) | Where-Object { $_ -and $_.points } | Select-Object -First 8 | ForEach-Object {
        $pt = @($_.points); $every = [math]::Max(1, [int][math]::Ceiling($pt.Count / 300.0)); $texts = New-Object System.Collections.ArrayList
        for ($i = 0; $i -lt $pt.Count; $i += $every) {
            $low = $pt[$i]; $end = [math]::Min($pt.Count, $i + $every) - 1   # of points left out, the lowest is what counts
            for ($j = $i + 1; $j -le $end; $j++) { if ([double]$pt[$j].value -lt [double]$low.value) { $low = $pt[$j] } }
            [void]$texts.Add(('{0} {1} {2}' -f ([long]$pt[$i].at - $StartedAt), ([math]::Max([long]$pt[$end].at, [long]$pt[$end].until) - $StartedAt), ([double]$low.value).ToString('0.##', $inv)))
        }
        [ordered]@{ key = [string]$_.key; name = [string]$_.name; unit = [string]$_.unit; max = [double]$_.max; points = ($texts -join ';') } })
    if ($guard.Count) { $row.health = $guard }
    if ($null -ne $ClockOff) { $row.clockOffMs = [int]$ClockOff }
    $rows = @(@($row) + $before | Sort-Object { [long]$_.startedAt } -Descending)
    if ($Keep -eq $script:TrailKeep -and $rows.Count -gt $Keep) {
        $Keep = Get-PantheonTrailKeepCount -Rows $rows; if ($LayerKeep -eq $script:TrailLayerKeep) { $LayerKeep = $Keep }
    }
    $kept = @($rows | Select-Object -First $Keep)
    foreach ($old in @($rows | Select-Object -Skip $Keep)) { if ($old.picture -and $old.picture -match '^\d+\.png$') { Remove-Item -LiteralPath (Join-Path $dir $old.picture) -Force -ErrorAction SilentlyContinue } }
    # Only the newest LayerKeep missions keep their big layers, and only while they fit in LayerMaxBytes (the newest always
    # stays): the files of older (and dropped) rows go, and their rows say so.
    $sizes = @{}; foreach ($f in @(Get-ChildItem -LiteralPath $dir -File | Where-Object { $_.Name -match '^\d+\.(map\.png|path\.json)$' })) { $sizes[$f.Name] = $f.Length }
    $n = 0; $bytes = [long]0
    foreach ($r in @($rows)) {
        $n++
        foreach ($ext in 'map.png', 'path.json') { $f = "$($r.startedAt).$ext"; if ($sizes.ContainsKey($f)) { $bytes += $sizes[$f] } }   # by name: the oldest rows have no layer fields
        if ($n -le $LayerKeep -and $n -le $Keep -and ($n -eq 1 -or $bytes -le $LayerMaxBytes)) { continue }
        foreach ($k in 'health', 'places') { if ($r -is [System.Collections.IDictionary]) { if ($r.Contains($k)) { $r.Remove($k) } } elseif ($r.PSObject.Properties[$k]) { $r.PSObject.Properties.Remove($k) } }
        foreach ($k in @('mapLayer', 'pathLayer')) {
            $p = $r.PSObject.Properties[$k]; if (-not $p -and $r -is [System.Collections.IDictionary]) { if ($r.Contains($k)) { $v = $r[$k] } else { continue } } elseif ($p) { $v = $p.Value } else { continue }
            if ($v -and [string]$v -match '^\d+\.(map\.png|path\.json)$') { Remove-Item -LiteralPath (Join-Path $dir ([string]$v)) -Force -ErrorAction SilentlyContinue }
            if ($r -is [System.Collections.IDictionary]) { $r[$k] = $null } else { $r.$k = $null }
        }
    }
    Save-PantheonTrailRows -Folder $dir -Rows $kept
    return $row
}

# ---- (2026-12-22, plan 56b) each level's map, as older versions kept them for learning its tiles -------------------------------
# (2026-12-25) No longer called after a mission: the tile library learns from the whole map itself (TrailWide.Finish), so no
# new maps are kept, and with them went the limits that deleted old ones. Those on disk stay as they are; the checks still
# make some with this.
# <DataRoot>\tiles\maps\<startedAt>-<page>.png (grey: the map's bytes, mean x 4 + 1, 0 unknown) and .json beside it:
# { id, tileset, mission, startedAt, page, level, pageStartedMs, mapW, mapH, originX, originY, whole, band: [[x, y, piece]],
# bandMs, tiles }; band points in the picture's pixels, bandMs when each was reached (ms since the page's start; none in older files). (2026-12-23) <page> is the page's start (ms), which stays the same when
# an earlier page is dropped (it was the page's place in the mission, which moved; files named so are still read).
# whole: false when the map is cut short (the spill's limit, the left pages' limit, or the picture cut to MaxLevelSide);
# maps saved before it have none and may have lost their beginning. A save writes only the levels that changed since the
# last one (TrailMatcher.Version), and removes the files of pages it dropped as never got going. One folder for this PC (the
# tiles are the game's, not an account's); the newest TrailLevelKeep levels only. tileset and tiles stay empty until
# the level is paired with the log's level.
$script:TrailLevelKeep = 300
$script:TrailLevelMaxBytes = 100MB   # and at most this much of them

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
            $c = @{ Page = $p; Id = $id; Index = $i; Pic = $pic; X0 = $x0; Y0 = $y0; Pts = $p.BandPoints(); At = $p.BandTimes($false); Version = $p.Version; Whole = -not ($p.CutShort -or $p.LevelCut); Level = $p.LevelNo; Ms = $p.StartedMs }
        } finally { Exit-PantheonTrailGate -Gate $gate -Clock $clock }
        try {
            if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            $id = $c.Id; $w = $c.Pic.Width; $h = $c.Pic.Height
            $tmp = Join-Path $dir "$id.png.tmp"
            $c.Pic.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
            Move-PantheonFileOver -From $tmp -To (Join-Path $dir "$id.png")
            $band = New-Object System.Collections.ArrayList; $bandMs = New-Object System.Collections.ArrayList; $piece = 0; $pts = $c.Pts
            for ($k = 0; $k + 1 -lt $pts.Length; $k += 2) {
                if ([float]::IsNaN($pts[$k])) { $piece++; continue }
                [void]$band.Add(@([math]::Round($pts[$k] - $c.X0, 1), [math]::Round($pts[$k + 1] - $c.Y0, 1), $piece))
                $t = [long]$c.At[$k / 2]; [void]$bandMs.Add($(if ($t -gt 0) { $t - $c.Ms } else { $null }))   # when it was reached, ms since the page's start
            }
            $doc = [ordered]@{ id = $id; tileset = ''; mission = $Name; startedAt = $StartedAt; page = $c.Index; level = $c.Level; pageStartedMs = $c.Ms
                mapW = $w; mapH = $h; originX = $c.X0; originY = $c.Y0; whole = $c.Whole; band = @($band); bandMs = @($bandMs); tiles = $null }
            $tmp = Join-Path $dir "$id.json.tmp"
            [System.IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject $doc -Depth 5 -Compress), (New-Object System.Text.UTF8Encoding $false))
            Move-PantheonFileOver -From $tmp -To (Join-Path $dir "$id.json")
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
    # reader and the mission records may time a start a little apart), or $null. (2026-12-26) With Until (ms, the mission's
    # end) and none that near: the last one that began while the mission ran. Three rounds of one Icebind visit are one
    # mission record and three trails, the first of them six minutes after its start.
    param($Settings, [long]$At, [long]$WithinMs = 300000, [long]$Until = 0)
    $best = $null; $bestD = [long]::MaxValue; $last = $null
    foreach ($r in @(Get-PantheonTrailRecords -Settings $Settings)) {
        $d = [math]::Abs([long]$r.startedAt - $At)
        if ($d -le $WithinMs -and $d -lt $bestD) { $best = $r; $bestD = $d }
        if ([long]$r.startedAt -ge $At -and [long]$r.startedAt -lt $Until -and (-not $last -or [long]$r.startedAt -gt [long]$last.startedAt)) { $last = $r }
    }
    if (-not $best) { $best = $last }
    return $best
}

function Get-PantheonTrailDrawn {
    # (2026-12-25, the owner, of a map four minutes after its mission: "It looks really rough") How far a kept mission's
    # map is: 'whole' (the joined map took the first pictures' place, so they are newer than the row), 'drawing' (still
    # the live trail's quick sketch, the joined map in the making) or 'sketch' (it stayed that way); '' without a big map.
    param($Settings, $Row)
    if (-not $Row -or -not $Row.PSObject.Properties['mapLayer'] -or [string]$Row.mapLayer -notmatch '^\d+\.map\.png$') { return '' }
    $file = Join-Path (Get-PantheonTrailFolder -Settings $Settings) ([string]$Row.mapLayer)
    if (-not (Test-Path -LiteralPath $file)) { return '' }
    $wrote = [DateTimeOffset]::new([System.IO.File]::GetLastWriteTimeUtc($file)).ToUnixTimeMilliseconds()
    if ($wrote -gt [long]$Row.savedAt) { return 'whole' }
    # The note the joining leaves (TrailWide.Note); one from before this map, or left by a Pantheon closed meanwhile, says nothing.
    try {
        $note = [System.IO.File]::ReadAllText((Join-Path $Settings.DataRoot 'tiles\last-map.json')) | ConvertFrom-Json
        $age = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [long]$note.at
        if ([string]$note.state -eq 'building' -and $age -lt 1800000 -and [math]::Abs([long]$note.at - [long]$Row.savedAt) -lt 60000) { return 'drawing' }
    } catch { Write-Verbose "No note of the last map: $_" }
    return 'sketch'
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

Export-ModuleMember -Function Save-PantheonTrailLevels, Get-PantheonTrailFolder, Start-PantheonTrailReader, Stop-PantheonTrailReader, Get-PantheonTrailKeys, Get-PantheonTrailRecords, Get-PantheonTrailLate, Get-PantheonWorldPlace, ConvertTo-PantheonWorldPlaces, Get-PantheonTrailRecordNear, Save-PantheonTrailRecord, Get-PantheonTrailPicture, Get-PantheonTrailDrawn, Get-PantheonTrailLayers
