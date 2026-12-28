# Pantheon: the Riven check (2026-12-26; Windows PowerShell 5.1). The owner chose it from the trainer's readers: "Shows how
# good each roll is from the card."
#
# What it does: once you start it (Muninn > Mods and Rivens), a thread of its own takes the Warframe window's own picture
# (PrintWindow, also behind other windows, never the screen) every second or few, reads the Riven card on it with Windows'
# own text recognition, and works out where each value stands between the least and the most it could have been
# (app/js/engine/screenread.js: rivens). It goes on while you cycle, so each new set of rolls is read by itself.
#   - The whole window is read until a card is found, and its lower middle enlarged, where the cycling screen has its
#     cards in small text; then only the card's own box, enlarged, from a fresh picture. A
#     reading is sure once two of the last six pictures gave the same words and numbers, and no other reading of that card
#     came as often (a number read wrong now and then is outvoted).
#   - It stops by itself: ten minutes without a card (two while EE.log reading is off), a mission starting, screen reading switched off (Pantheon.Helper.psm1,
#     Update-PantheonRivenScreen), or Pantheon ending.
# What it keeps: no picture (each is let go once read), and no reading on disk: the newest 60 sure ones are held in memory
# until the next start of the check, for the page to compare with the inventory. The tables it checks against are kept once
# per game build in <data>\readers\riven2-<build>.json.
# What it sends: nothing. What it refuses: any key, click or memory read of the game.
# Tests: tools\Test-RivenCheck.ps1 (made-up lines, both here and on Linux) and tools\Test-Pantheon.ps1 (drawn cards through
# Windows' text recognition). Three real pictures of cycling were read right
# in the cloud, by another text recognition than Windows' own (2026-12-26). Not proven yet: the cycling screen in the game itself.

Set-StrictMode -Version 2.0
# (Not -Force: the helper has them loaded already; this makes their commands known here.)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Watch.psm1')
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.RelicScreen.psm1')   # Read-PantheonRelicOcrLines

$script:RivenUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:RivenKeep = 60               # sure readings held in memory
$script:RivenIdleMs = 600000         # the check ends after so long without a card
$script:RivenShortMs = 120000        # ... when nothing would tell that a mission starts (EE.log reading off)
$script:RivenShowMs = 20000          # how long a result stays over the game after the card was last seen

function Get-PantheonRivenTables {
    # The Riven stats and the weapons' Riven kinds (screenread.js prepareRivens) from the current game data's raw files; made
    # once per game build and kept in CachePath (older builds' copies there are deleted). '' when there is no game data yet.
    # (The 2 in the name: the tables since 2026-12-27, with Kitguns, Zaws and companion weapons. A copy without it is old.)
    param([string]$AppRoot, [string]$RawDir, [string]$CachePath)
    # (2026-12-27, a review) A kept copy that is not whole (cut short as the process or the PC went off) is made again: every
    # reading failed on it until the next game build. It is written beside its place and then moved there.
    if ($CachePath -and (Test-Path -LiteralPath $CachePath)) {
        $kept = [System.IO.File]::ReadAllText($CachePath, $script:RivenUtf8); $ends = $kept.Trim()
        if ($ends.StartsWith('{') -and $ends.EndsWith('}')) { return $kept }
    }
    if (-not $RawDir) { return '' }
    foreach ($n in 'ExportUpgrades.json', 'ExportWeapons.json') { if (-not (Test-Path -LiteralPath (Join-Path $RawDir $n))) { return '' } }
    $read = { param($p) if (Test-Path -LiteralPath $p) { [System.IO.File]::ReadAllText($p, $script:RivenUtf8) } else { '' } }
    $wiki = Join-Path (Join-Path $AppRoot 'data') 'wiki'
    $g = @{ UPS = (& $read (Join-Path $RawDir 'ExportUpgrades.json')); WPS = (& $read (Join-Path $RawDir 'ExportWeapons.json'))
        C1 = (& $read (Join-Path $wiki 'weapon-slots.json')); C2 = (& $read (Join-Path $wiki 'weapon-extras.json')) }
    $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files @('screenread') -Globals $g -Script 'JSON.stringify(PantheonScreenRead.prepareRivens(UPS, WPS, [C1, C2]))' -MaxMegabytes 512
    if ($CachePath) {
        $dir = Split-Path $CachePath
        if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
        foreach ($old in @(Get-ChildItem -LiteralPath $dir -Filter 'riven*-*.json' -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $old.FullName -Force -ErrorAction SilentlyContinue }
        $part = "$CachePath.tmp"
        [System.IO.File]::WriteAllText($part, $json, $script:RivenUtf8); Move-PantheonFileOver -From $part -To $CachePath
    }
    return $json
}

function New-PantheonRivenEngine {
    # The engine with the tables ready, for Read-PantheonRivenLines. Tables: Get-PantheonRivenTables' text.
    param([string]$AppRoot, [string]$Tables)
    $s = New-PantheonEngineSession -AppRoot $AppRoot -Files @('riven', 'screenread') -MaxMegabytes 128
    try { [void](Invoke-PantheonEngineSession -Session $s -Globals @{ TABLES = $Tables } -Script 'var T = JSON.parse(TABLES); TABLES = ""; "ok"') } catch { Close-PantheonEngineSession -Session $s; throw }
    return $s
}

function Read-PantheonRivenLines {
    # The Riven cards in one picture's OCR lines, left to right: @(@{ ok; box; lineH; read }) (screenread.js rivens).
    param($Engine, $Lines)
    $g = @{ LINES = (ConvertTo-Json -InputObject @($Lines) -Compress -Depth 3) }
    $r = Invoke-PantheonEngineSession -Session $Engine -Globals $g -Script 'JSON.stringify(PantheonScreenRead.rivens(JSON.parse(LINES), T))' | ConvertFrom-Json
    return @($r.cards)
}

# ---- what to look at next, and when a reading is sure (no picture and no window here, so it is tested on made-up lines) ----

function New-PantheonRivenTrack {
    # boxes: the cards' places in the window (none: the whole window is read); recent: the readings of the last
    # six looks (key, read, look); missed: looks in a row at the boxes that gave no Riven; close: looks at the boxes since the whole was read.
    param([long]$NowMs)
    return @{ boxes = @(); recent = @(); look = 0; missed = 0; close = 0; seenAt = [long]0; startedAt = $NowMs; seq = 0; latest = $null; kept = (New-Object System.Collections.ArrayList) }
}

function Get-PantheonRivenKey {
    # What a reading says, as one line: two looks that give the same line agree.
    param($Read)
    return ([string]$Read.weapon + '|' + ((@($Read.stats) | ForEach-Object { '{0}:{1}{2}' -f $_.tag, $_.number, $(if ($_.curse) { '-' } else { '' }) }) -join '|'))
}

function Test-PantheonRivenSameCard {
    # Two readings of one card, of which one has a number wrong: the same weapon and stats, and at least one number alike. New
    # rolls after a cycle have other stats, or other numbers throughout.
    param($A, $B)
    $x = @($A.stats); $y = @($B.stats)
    if ([string]$A.weapon -ne [string]$B.weapon -or $x.Count -ne $y.Count) { return $false }
    $alike = 0
    for ($i = 0; $i -lt $x.Count; $i++) { if ($x[$i].tag -ne $y[$i].tag) { return $false }; if ($x[$i].number -eq $y[$i].number) { $alike++ } }
    return ($alike -gt 0)
}

function Select-PantheonRivenReading {
    # The reading of a card most of the last looks agree on (the newest of equals): @{ key; read; sure }. sure: it came at
    # least twice and more often than any other.
    param($Recent, $Read)
    $count = @{}; $of = @{}; $at = @{}
    foreach ($r in @($Recent)) {
        if (-not (Test-PantheonRivenSameCard -A $r.read -B $Read)) { continue }
        $count[$r.key] = 1 + $(if ($count.ContainsKey($r.key)) { $count[$r.key] } else { 0 }); $of[$r.key] = $r.read; $at[$r.key] = $r.look
    }
    $best = ''; $next = 0
    foreach ($k in $count.Keys) { if (-not $best -or $count[$k] -gt $count[$best] -or ($count[$k] -eq $count[$best] -and $at[$k] -gt $at[$best])) { $best = $k } }
    foreach ($k in $count.Keys) { if ($k -ne $best -and $count[$k] -gt $next) { $next = $count[$k] } }
    return @{ key = $best; read = $of[$best]; sure = ($count[$best] -ge 2 -and $count[$best] -gt $next) }
}

function Update-PantheonRivenTrack {
    # One look taken in. Whole: the whole window was read (Cards: every card on it, with their boxes); else each box of the
    # track was read by itself (Cards: one entry a box, $null where nothing was found). Returns the time in ms to the next look.
    param($Track, $Cards, [switch]$Whole, [long]$NowMs)
    $list = @($Cards)
    if ($Whole) {
        $Track.close = 0; $Track.missed = 0
        $found = @($list | Where-Object { $_ })
        # Cards told as Rivens first; with none, places that may be one are worth the closer look.
        $good = @($found | Where-Object { $_.ok }); if (-not $good.Count) { $good = $found }
        $Track.boxes = @($good | Select-Object -First 2 | ForEach-Object { $_.box })
        if (@($Track.boxes).Count) { return 150 }
        # Nothing there: every 2 seconds, and after a minute without a card every 5.
        $since = $NowMs - [math]::Max([long]$Track.seenAt, [long]$Track.startedAt)
        return $(if ($since -gt 60000) { 5000 } else { 2000 })
    }
    $Track.close++
    $reads = @($list | Where-Object { $_ -and $_.ok } | ForEach-Object { $_.read })
    if (-not $reads.Count) {
        $Track.missed++
        # A card that is gone or was cycled away: one more look at its place, then the whole window again.
        if ($Track.missed -ge 2) { $Track.boxes = @(); $Track.missed = 0; return $(if ($NowMs - [long]$Track.seenAt -lt 10000) { 300 } else { 3000 }) }
        return 500
    }
    $Track.missed = 0; $Track.seenAt = $NowMs
    $Track.look++
    $Track.recent = @(@($Track.recent | Where-Object { $_.look -gt $Track.look - 6 }) + @($reads | ForEach-Object { @{ key = (Get-PantheonRivenKey -Read $_); read = $_; look = $Track.look } }))
    $cards = @(foreach ($r in $reads) { $x = Select-PantheonRivenReading -Recent $Track.recent -Read $r; [ordered]@{ sure = $x.sure; key = $x.key; read = $x.read } })
    $all = -not @($cards | Where-Object { -not $_.sure }).Count
    $now = ($cards | ForEach-Object { "$($_.key)$($_.sure)" }) -join '/'
    if (-not $Track.latest -or $Track.latest.mark -ne $now) {
        $Track.seq++
        $Track.latest = @{ seq = $Track.seq; at = $NowMs; mark = $now; sure = $all; cards = $cards }
        foreach ($c in $cards) {
            if (-not $c.sure -or @($Track.kept | Where-Object { $_.key -eq $c.key }).Count) { continue }
            # (one kept from the same card a moment ago has been outvoted)
            foreach ($o in @($Track.kept | Where-Object { $NowMs - [long]$_.at -lt 30000 -and (Test-PantheonRivenSameCard -A $_.read -B $c.read) })) { $Track.kept.Remove($o) }
            [void]$Track.kept.Add([ordered]@{ at = $NowMs; key = $c.key; read = $c.read })
            while ($Track.kept.Count -gt $script:RivenKeep) { $Track.kept.RemoveAt(0) }
        }
    }
    # A place that gave nothing is not looked at again. A second card may come up beside the first (a cycle's old and new
    # rolls): the whole window every fourth look.
    $boxes = @($Track.boxes); $Track.boxes = @(for ($i = 0; $i -lt $boxes.Count; $i++) { if ($i -lt $list.Count -and $list[$i] -and $list[$i].ok) { $boxes[$i] } })
    if ($Track.close -ge 4) { $Track.boxes = @() }
    return $(if ($all) { 1500 } else { 400 })
}

function Test-PantheonRivenIdle {
    # Ten minutes since the check was started or a card was last read (two with -Short).
    param($Track, [long]$NowMs, [switch]$Short)
    return ($NowMs - [math]::Max([long]$Track.seenAt, [long]$Track.startedAt) -gt $(if ($Short) { $script:RivenShortMs } else { $script:RivenIdleMs }))
}

function Get-PantheonRivenEnlarge {
    # How much a card's box is enlarged for its closer look: its lines to about 36 pixels, 1 to 3 times.
    param([double]$LineHeight)
    if ($LineHeight -le 0) { return 2.0 }
    return [math]::Round([math]::Min(3.0, [math]::Max(1.0, 36.0 / $LineHeight)), 2)
}

function Copy-PantheonRivenEnlarged {
    # A picture made larger, smoothly, with a dark rim (text at the very edge is read badly). The caller lets both go.
    param([System.Drawing.Bitmap]$Bitmap, [double]$By)
    $w = [int]($Bitmap.Width * $By); $h = [int]($Bitmap.Height * $By); $rim = 20
    $big = New-Object System.Drawing.Bitmap(($w + 2 * $rim), ($h + 2 * $rim), [System.Drawing.Imaging.PixelFormat]::Format32bppRgb)
    $g = [System.Drawing.Graphics]::FromImage($big)
    try {
        $g.Clear([System.Drawing.Color]::FromArgb(16, 14, 24)); $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.DrawImage($Bitmap, (New-Object System.Drawing.Rectangle $rim, $rim, $w, $h))
    } finally { $g.Dispose() }
    return $big
}

function Get-PantheonRivenMiddle {
    # (2026-12-26, the first real try: a card under the pointer was read, the one on the cycling screen was not) Where the
    # cycling screen has its card: the lower middle of the window. Its text is small there (about 14 pixels at 1080, from two
    # kept trainer pictures), so this part is read enlarged when the whole window gave no Riven, or one Riven in the middle: after
    # a cycle the other card stands beside it, smaller and faded. Wide enough for both.
    param([int]$Width, [int]$Height)
    $w = [int][math]::Min($Width, 1.1 * $Height)
    return [ordered]@{ x = [int](($Width - $w) / 2); y = [int](0.35 * $Height); w = $w; h = [int](0.55 * $Height); by = [math]::Round([math]::Min(3.0, [math]::Max(1.0, 2160.0 / $Height)), 2) }
}

function ConvertFrom-PantheonRivenPart {
    # Cards read on an enlarged part of the window, their boxes put back in the window's own pixels (20: the enlarged picture's rim).
    param($Cards, $Part)
    $rim = $(if ($Part.by -gt 1.01) { 20 } else { 0 })
    return @(foreach ($c in @($Cards)) {
        $b = $c.box
        $c.box = [pscustomobject]@{ x = [int][math]::Max(0, $Part.x + ($b.x - $rim) / $Part.by); y = [int][math]::Max(0, $Part.y + ($b.y - $rim) / $Part.by); w = [int]($b.w / $Part.by); h = [int]($b.h / $Part.by) }
        $c.lineH = [double]$c.lineH / $Part.by
        $c
    })
}

function Read-PantheonRivenPicture {
    # One picture read (Windows' own text recognition, then the reader) and let go. By: enlarged so many times first.
    # Returns the cards, their boxes in the picture's own pixels only when it was not enlarged.
    param([System.Drawing.Bitmap]$Bitmap, $Engine, [double]$By = 1.0)
    $big = $null
    try {
        if ($By -gt 1.01) { $big = Copy-PantheonRivenEnlarged -Bitmap $Bitmap -By $By }
        $lines = @(Read-PantheonRelicOcrLines -Bitmap $(if ($big) { $big } else { $Bitmap }))
    } finally { if ($big) { $big.Dispose() }; $Bitmap.Dispose() }
    return @(Read-PantheonRivenLines -Engine $Engine -Lines $lines)
}

# ---- the thread ----

$script:RivenScript = {
    param($Box)
    $engine = $null
    try {
        Add-Type -AssemblyName System.Drawing
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.Watch.psm1') -Force
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.RelicScreen.psm1') -Force
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.RivenScreen.psm1') -Force
        [Pantheon.Vision]::SetCaller('riven')
        $clock = { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
        $track = New-PantheonRivenTrack -NowMs (& $clock)
        $Box.Kept = $track.kept; $Box.Ready = $true
        $tables = Get-PantheonRivenTables -AppRoot $Box.AppRoot -RawDir $Box.RawDir -CachePath $Box.CachePath
        if (-not $tables) { $Box.Why = 'data'; return }
        $engine = New-PantheonRivenEngine -AppRoot $Box.AppRoot -Tables $tables; $tables = $null
        $lineH = 0.0; $wait = 0; $size = ''; $fails = 0
        while (-not $Box.Stop) {
            for ($slept = 0; $slept -lt $wait -and -not $Box.Stop; $slept += 100) { Start-Sleep -Milliseconds ([math]::Min(100, $wait - $slept)) }
            if ($Box.Stop) { break }
            $now = & $clock
            if (Test-PantheonRivenIdle -Track $track -NowMs $now -Short:([bool]$Box.Short)) { $Box.Why = 'idle'; break }
            $win = [Pantheon.Vision]::WarframeWindow()
            if ($win -eq [IntPtr]::Zero) { $Box.Game = $false; $wait = 2000; continue }
            $Box.Game = $true
            $t0 = [Environment]::TickCount
            try {
                # (a window of another size: the places found before mean nothing there)
                $area = [Pantheon.Vision]::ClientArea($win); $here = "$($area.Width)x$($area.Height)"
                if ($here -ne $size) { $size = $here; $track.boxes = @() }
                if (@($track.boxes).Count) {
                    $rects = [System.Drawing.Rectangle[]]@(foreach ($b in @($track.boxes)) { [System.Drawing.Rectangle]::Intersect((New-Object System.Drawing.Rectangle ([int]$b.x), ([int]$b.y), ([int]$b.w), ([int]$b.h)), (New-Object System.Drawing.Rectangle 0, 0, $area.Width, $area.Height)) })
                    $pics = [Pantheon.Vision]::CaptureParts($win, $rects)
                    if (-not $pics) { $wait = 500; continue }
                    $cards = @(foreach ($p in $pics) {
                        $got = $null
                        if ($p) { $got = @(Read-PantheonRivenPicture -Bitmap $p -Engine $engine -By (Get-PantheonRivenEnlarge -LineHeight $lineH) | Where-Object { $_.ok }) | Select-Object -First 1 }
                        , $got
                    })
                    $wait = Update-PantheonRivenTrack -Track $track -Cards $cards -NowMs (& $clock)
                } else {
                    $bmp = [Pantheon.Vision]::CaptureWindow($win)
                    if (-not $bmp) { $wait = 1000; continue }
                    $cards = @(Read-PantheonRivenPicture -Bitmap $bmp -Engine $engine)
                    $good = @($cards | Where-Object { $_.ok })
                    if (-not $good.Count -or ($good.Count -eq 1 -and [math]::Abs($good[0].box.x + $good[0].box.w / 2 - $area.Width / 2) -lt 0.05 * $area.Height)) {
                        $mid = Get-PantheonRivenMiddle -Width $area.Width -Height $area.Height
                        $pics = [Pantheon.Vision]::CaptureParts($win, [System.Drawing.Rectangle[]]@(New-Object System.Drawing.Rectangle $mid.x, $mid.y, $mid.w, $mid.h))
                        if ($pics -and $pics[0]) { $more = @(ConvertFrom-PantheonRivenPart -Cards @(Read-PantheonRivenPicture -Bitmap $pics[0] -Engine $engine -By $mid.by) -Part $mid); if ($more.Count -and @($more | Where-Object { $_.ok }).Count -ge $good.Count) { $cards = $more } }
                    }
                    # A card seen but not read yet, for the page: what is missing ('name' or 'numbers').
                    $Box.Near = $(if ($cards.Count -and -not @($cards | Where-Object { $_.ok }).Count) { if ($cards[0].read.weapon) { 'numbers' } else { 'name' } } else { '' })
                    if ($cards.Count) { $lineH = [double]$cards[0].lineH }
                    $wait = Update-PantheonRivenTrack -Track $track -Cards $cards -Whole -NowMs (& $clock)
                }
                $Box.Latest = $track.latest; $Box.SeenAt = [long]$track.seenAt; $Box.Looks = [int]$Box.Looks + 1; $Box.LookMs = [Environment]::TickCount - $t0; $fails = 0
            } catch {
                # One look that failed is tried again; five in a row end the check, and the page says why.
                $fails++; $Box.Error = $_.Exception.Message; $wait = 2000
                if ($fails -ge 5) { $Box.Why = 'error'; break }
            }
        }
    } catch { $Box.Error = $_.Exception.Message; $Box.Why = 'error' }
    finally { if ($engine) { try { Close-PantheonEngineSession -Session $engine } catch { } }; $Box.Ended = $true }
}

function Start-PantheonRivenCheck {
    # Starts the thread (the screen reader, PantheonVision.cs, loaded first). Build: the current game data's build ('' when
    # none). Short: end after two minutes without a card. Returns @{ Box; Shell; Runspace; Handle }. It never waits for the thread: the page asks how it is going.
    param($Settings, [string]$Build, [long]$NowMs, [switch]$Short)
    if (-not ('Pantheon.Vision' -as [type])) { throw 'The Riven check needs the screen reader loaded first.' }
    $b = $(if ($Build -match '^[A-Za-z0-9._-]{1,80}$') { $Build } else { '' })
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Stop = $false; Error = ''; Why = ''; Game = $true; Latest = $null; Kept = $null; SeenAt = [long]0; Looks = 0; LookMs = 0; Near = ''
        StartedAt = $NowMs; Short = [bool]$Short; ModuleDir = $PSScriptRoot; AppRoot = $Settings.AppRoot
        RawDir = $(if ($b) { Join-Path (Join-Path (Join-Path $Settings.DataRoot 'gamedata') $b) 'raw' } else { '' })
        CachePath = $(if ($b) { Join-Path (Join-Path $Settings.DataRoot 'readers') ('riven2-' + $b + '.json') } else { '' }) })
    $runspace = [runspacefactory]::CreateRunspace(); $runspace.Open()
    $shell = [powershell]::Create(); $shell.Runspace = $runspace
    [void]$shell.AddScript($script:RivenScript.ToString()).AddArgument($box)
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $shell.BeginInvoke(); Shown = 0; ShownUntil = [long]0; TickAt = [long]0 }
}

function Stop-PantheonRivenCheck {
    # Tells the check to stop, with the reason the page shows ('you', 'mission', 'off', 'end'). It ends within a look; nothing
    # waits for it here (Complete-PantheonRivenCheck lets it go), but for at most -WaitMs at Pantheon's own end.
    param($Check, [string]$Why = 'you', [int]$WaitMs = 0)
    if (-not $Check) { return }
    if (-not $Check.Box.Why) { $Check.Box.Why = $Why }
    $Check.Box.Stop = $true
    $deadline = [DateTime]::UtcNow.AddMilliseconds($WaitMs)
    while (-not $Check.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
}

function Complete-PantheonRivenCheck {
    # A check that has ended: its shell and runspace let go. $true when done (its Box, with the readings, can still be read).
    param($Check)
    if (-not $Check -or -not $Check.Shell) { return $true }
    if (-not ($Check.Box.Ended -and $Check.Handle.IsCompleted)) { return $false }
    try { $Check.Shell.Dispose() } catch { }
    try { $Check.Runspace.Dispose() } catch { }
    $Check.Shell = $null
    return $true
}

function Get-PantheonRivenState {
    # What the page shows: { on, starting, game, why, error, seenAt, looks, lookMs, near, latest: { seq, at, sure, cards }, kept }.
    # Since: the page has that reading already; with nothing newer the kept readings are left out.
    param($Check, [int]$Since = -1)
    $o = [ordered]@{ on = $false; starting = $false; game = $false; why = ''; error = ''; startedAt = 0; seenAt = 0; looks = 0; lookMs = 0; near = ''; latest = $null; kept = $null }
    if (-not $Check) { return $o }
    $b = $Check.Box
    $o.on = -not $b.Ended -and -not $b.Stop; $o.starting = $o.on -and -not $b.Looks; $o.game = [bool]$b.Game; $o.why = [string]$b.Why
    $o.error = $(if ($b.Why -eq 'error') { [string]$b.Error } else { '' }); $o.startedAt = [long]$b.StartedAt; $o.seenAt = [long]$b.SeenAt; $o.looks = [int]$b.Looks; $o.lookMs = [int]$b.LookMs; $o.near = [string]$b['Near']
    $l = $b.Latest
    if ($l) {
        $o.latest = [ordered]@{ seq = [int]$l.seq; at = [long]$l.at; sure = [bool]$l.sure; cards = @($l.cards) }
        if ([int]$l.seq -ne $Since -and $b.Kept) { $o.kept = @($b.Kept.ToArray()) }
    }
    return $o
}

# ---- over the game ----

function Format-PantheonRivenNumber {
    # A value as the card writes it: "+120.5%", "-34.2%", "x1.45", "+2.7".
    param([string]$Kind, $Number)
    $inv = [Globalization.CultureInfo]::InvariantCulture; $n = [double]$Number
    if ($Kind -eq 'faction') { return 'x' + $n.ToString('0.00', $inv) }
    return $(if ($n -ge 0) { '+' } else { '' }) + $n.ToString('0.#', $inv) + $(if ($Kind -eq 'percent') { '%' } else { '' })
}

function Format-PantheonRivenOverlay {
    # The overlay's piece for a reading (Box.Relic, drawn by Pantheon.Overlay.psm1 like the relic rewards): one row a stat with
    # its value and its roll from 0 to 100 (the best it could have been: the most, for a curse the mildest). Two cards: both, left
    # first; of one weapon they are a cycle's, and the game has the old rolls at the left whichever is picked.
    param($Latest, [long]$NowMs)
    $rows = @(); $cards = @($Latest.cards); $ranks = @()
    for ($i = 0; $i -lt $cards.Count; $i++) {
        $r = $cards[$i].read; $good = @($r.stats | Where-Object { -not $_.curse -and $null -ne $_.roll })
        $mean = $(if ($good.Count) { [int][math]::Round(100 * ($good | Measure-Object -Property roll -Average).Average) } else { $null })
        if ($cards.Count -gt 1) { $rows += @{ name = $(if ([string]$cards[0].read.weapon -eq [string]$cards[1].read.weapon) { if ($i) { 'New rolls' } else { 'Old rolls' } } elseif ($i) { 'Right card' } else { 'Left card' }); value = $(if ($null -ne $mean) { "average $mean" } else { '' }); pick = $true; unsure = $false } }
        foreach ($s in @($r.stats)) {
            $v = Format-PantheonRivenNumber -Kind $s.kind -Number $s.number
            if ($null -ne $s.roll) { $v += '   ' + [int][math]::Round(100 * $(if ($s.curse) { 1 - [double]$s.roll } else { [double]$s.roll })) }
            $rows += @{ name = [string]$s.label + $(if ($s.curse) { ' (curse)' } else { '' }); value = $v; pick = $false; unsure = (-not $cards[$i].sure -or $null -eq $s.roll) }
        }
        if ($cards.Count -eq 1 -and $null -ne $mean) { $rows += @{ name = 'Average of the good stats'; value = "$mean"; pick = $true; unsure = $false } }
        if (@($r.ranks).Count -gt 1 -and $ranks -notcontains $r.rank) { $ranks += $r.rank }
    }
    $foot = $(if (-not $Latest.sure) { 'Reading it once more to be sure.' } else { 'Rolls from 0 to 100 (best).' + $(if (@($cards | Where-Object { @($_.read.stats | Where-Object { $_.curse }).Count }).Count) { ' For a curse, 100 is the mildest.' } else { '' }) + $(if ($ranks.Count) { " Worked out for rank $($ranks -join ' and ')." } else { '' }) })
    $first = $cards[0].read
    return @{ title = 'Riven: ' + (([string]$first.weapon + ' ' + $(if ($cards.Count -eq 1) { [string]$first.word } else { '' })).Trim()); rows = $rows; foot = $foot; until = ($NowMs + $script:RivenShowMs); riven = $true }
}

Export-ModuleMember -Function Get-PantheonRivenTables, New-PantheonRivenEngine, Read-PantheonRivenLines, New-PantheonRivenTrack, Get-PantheonRivenKey, Update-PantheonRivenTrack, Test-PantheonRivenIdle,
    Get-PantheonRivenEnlarge, Get-PantheonRivenMiddle, ConvertFrom-PantheonRivenPart, Copy-PantheonRivenEnlarged, Read-PantheonRivenPicture, Start-PantheonRivenCheck, Stop-PantheonRivenCheck, Complete-PantheonRivenCheck, Get-PantheonRivenState, Format-PantheonRivenOverlay
