# Pantheon: the relic reward screen, read by itself (2026-12-18, plan 15 H4; Windows PowerShell 5.1).
#
# The owner: relic rewards "as an OVERLAY beside the reward screen: each reward's ducats and platinum ... and a
# suggested pick, with a copy in that mission's row afterwards", read "by itself for both relic screen and rivens".
#
# What it does: when the game's log says a relic reward screen opened (Pantheon.Live.psm1:
# "OpenVoidProjectionRewardScreen"), the helper takes screenshots of the Warframe window, one at a time, until the
# rewards are read or the screen closes, and this module reads each in a background runspace: Windows' own text recognition, then
# the engine's reader (app/js/engine/screenread.js: relicRewards, checked against every relic reward name in DE's
# drop tables), then each reward's Ducats (DE's export) and platinum (Seshat's daily Prime price list, the one
# Pantheon.Market.psm1 keeps; asked for only with the "trade prices" setting on) and the pick (relicAdvice). The
# picture is never saved: it is read in memory and let go. The helper shows the result over the game
# (Pantheon.Overlay.psm1, Box.Relic) and keeps it in the mission's record (relicReads).
# (2026-12-26) Why it does not wait for "Got rewards": the game writes its log in pieces of 4,096 bytes and is quiet
# while the screen is up, so that line often reached the disk only as the screen closed. Of 18 reward screens 7 were
# never looked at, 2 were looked at too late, and 2 readings were of the next screen, the choice of a relic. Now the
# log is the judge afterwards: it tells when the rewards came, how many, and when the screen closed. A reading taken
# outside that time, or with more names than rewards, is taken off the screen and never kept.
# What it sends: nothing of its own. The price list, when it is due, is asked for by Pantheon.Market.psm1 as for Seshat.
# What it refuses: any key, click or memory read of the game (AGENTS.md C3: screenshots only); a picture of any other
# window; a reading while an old log is being read through.
# Tests: tools\Test-LogCues.ps1 runs made-up reward screens through the looks and the judging; tools\Test-Pantheon.ps1 reads made-up reward screens drawn by the test (never a capture of a game).

Set-StrictMode -Version 2.0
# (Not -Force: the helper has it loaded already; this makes Invoke-PantheonEngine known here.)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Watch.psm1')
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # (2026-12-19, step 2c) one folder per account
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')   # (after 0.1.92) Read-PantheonFileSteady, Write-PantheonJsonFile (not -Force)

$script:RelicUtf8 = New-Object System.Text.UTF8Encoding($false)
# The looks (2026-12-26). The first: this long after the screen opened (the rewards came 5.1 to 5.7 s after it in 15 of
# 18 rounds, later in the others), or after "Got rewards" when that line is there already (the cards slide in).
$script:RelicLookOpenMs = 5500
$script:RelicLookGotMs = 1200
# Then one every 1.5 s, and every 3 s once the screen has been open 15 s, 75 s at most.
$script:RelicLookEveryMs = 1500
$script:RelicLookSlowFromMs = 15000
$script:RelicLookSlowMs = 3000
$script:RelicLookUntilMs = 75000
# The game's own time to choose: 8 s with one reward, 15 s with more; and how long to wait for the log to tell the end.
$script:RelicChoiceOneMs = 8500
$script:RelicChoiceMs = 15500
$script:RelicLogWaitMs = 60000
# Looks that found some names but too few, before the best of them is enough; looks that failed before it stops.
$script:RelicShortLooks = 4
$script:RelicFailedLooks = 3
# How long the overlay shows a reading (the reward screen gives about 15 s to pick).
$script:RelicShowMs = 20000

# (2026-12-25) The OCR engine and the .NET pieces it is called through, found once for each runspace, not at every
# picture; Direct: pixels are handed over as they are (Copy-PantheonOcrPixels), until that once fails.
$script:RelicOcr = $null
function Get-PantheonRelicOcr {
    if ($script:RelicOcr) { return $script:RelicOcr }
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $eng) { throw 'no text reader for this language' }
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
    $max = 2600.0; try { $max = [double][Windows.Media.Ocr.OcrEngine]::MaxImageDimension } catch { }
    $script:RelicOcr = @{ Engine = $eng; AsTask = $asTask; Max = $max; Direct = $true; DirectProblem = '' }
    return $script:RelicOcr
}
function Get-PantheonRelicOcrState {
    # How pictures are handed to the reader here ('direct' or 'png', and why): for /api/vendors/prices (ocr) and the suite.
    if (-not $script:RelicOcr) { return @{ way = ''; problem = '' } }
    return @{ way = $(if ($script:RelicOcr.Direct) { 'direct' } else { 'png' }); problem = [string]$script:RelicOcr.DirectProblem }
}
function Copy-PantheonOcrPixels {
    # A picture's pixels as the SoftwareBitmap Windows' OCR takes (2026-12-25), without making and reading back a PNG.
    param([System.Drawing.Bitmap]$Bitmap)
    $w = $Bitmap.Width; $h = $Bitmap.Height
    $bytes = New-Object byte[] ($w * $h * 4)
    $d = $Bitmap.LockBits((New-Object System.Drawing.Rectangle 0, 0, $w, $h), [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppRgb)
    try {
        if ($d.Stride -ne $w * 4) { throw 'the picture''s rows are not in one piece' }
        [System.Runtime.InteropServices.Marshal]::Copy($d.Scan0, $bytes, 0, $bytes.Length)
    } finally { $Bitmap.UnlockBits($d) }
    $buffer = [System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions]::AsBuffer($bytes)
    return [Windows.Graphics.Imaging.SoftwareBitmap]::CreateCopyFromBuffer($buffer, [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, $w, $h, [Windows.Graphics.Imaging.BitmapAlphaMode]::Ignore)
}

function Read-PantheonRelicOcrLines {
    # Windows' text recognition of a whole picture, from memory. Returns @(@{ text; x; y; w; h }) in the picture's
    # pixels. The picture is not changed (the caller lets it go). WordsOf: a line whose text matches it also has words,
    # @(@{ text; x; y; w; h }) left to right (2026-12-26, the vendor reader: where a price stands in its line).
    param([System.Drawing.Bitmap]$Bitmap, [string]$WordsOf = '')
    $ocr = Get-PantheonRelicOcr
    $asTask = $ocr.AsTask; $eng = $ocr.Engine
    $await = { param($op, [Type]$t) $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); if (-not $task.Wait(20000)) { throw 'the text reader took too long' }; $task.Result }
    # Pictures wider than the reader takes are read smaller; the boxes are put back in the picture's pixels.
    $k = [Math]::Min(1.0, $ocr.Max / [Math]::Max($Bitmap.Width, $Bitmap.Height))
    $img = $Bitmap; $res = $null; $soft = $null
    if ($k -lt 1.0) { $img = New-Object System.Drawing.Bitmap($Bitmap, [int]($Bitmap.Width * $k), [int]($Bitmap.Height * $k)) }
    try {
        if ($ocr.Direct) {
            # (A PC where this does not work goes back to the PNG way for good, and says why.)
            try { $soft = Copy-PantheonOcrPixels -Bitmap $img } catch { $soft = $null; $ocr.Direct = $false; $ocr.DirectProblem = $_.Exception.Message }
        }
        if (-not $soft) {
            $ms = New-Object System.IO.MemoryStream
            $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
            $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
            try {
                $writer = New-Object Windows.Storage.Streams.DataWriter($ras.GetOutputStreamAt(0))
                $writer.WriteBytes($ms.ToArray()); $ms.Dispose()
                [void](& $await ($writer.StoreAsync()) ([uint32])); [void]$writer.DetachStream(); $ras.Seek(0)
                $dec = & $await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
                $soft = & $await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
            } finally { $ras.Dispose() }
        }
        $res = & $await ($eng.RecognizeAsync($soft)) ([Windows.Media.Ocr.OcrResult])
    } finally { if ($soft) { $soft.Dispose() }; if ($img -ne $Bitmap) { $img.Dispose() } }
    $out = New-Object System.Collections.ArrayList
    foreach ($l in $res.Lines) {
        $ws = @($l.Words); if (-not $ws.Count) { continue }
        $x0 = 1e9; $y0 = 1e9; $x1 = -1e9; $y1 = -1e9
        foreach ($w in $ws) { $b = $w.BoundingRect; $x0 = [Math]::Min($x0, $b.X); $y0 = [Math]::Min($y0, $b.Y); $x1 = [Math]::Max($x1, $b.X + $b.Width); $y1 = [Math]::Max($y1, $b.Y + $b.Height) }
        $line = [ordered]@{ text = [string]$l.Text; x = [Math]::Round($x0 / $k, 1); y = [Math]::Round($y0 / $k, 1); w = [Math]::Round(($x1 - $x0) / $k, 1); h = [Math]::Round(($y1 - $y0) / $k, 1) }
        if ($WordsOf -and $line.text -match $WordsOf) { $line.words = @(foreach ($w in $ws) { $b = $w.BoundingRect; @{ text = [string]$w.Text; x = $b.X / $k; y = $b.Y / $k; w = $b.Width / $k; h = $b.Height / $k } }) }
        [void]$out.Add($line)
    }
    return @($out)
}

function Get-PantheonRelicTables {
    # The reward names and their Ducats (screenread.js prepareRelics), from the current game data's raw files; made once
    # per game build and kept in CachePath (older builds' copies there are deleted). Returns the JSON text, or '' when
    # there is no game data yet.
    param([string]$AppRoot, [string]$RawDir, [string]$CachePath)
    # (2026-12-27, a review) A kept copy that is not whole (cut short as the process or the PC went off) is made again: every
    # reading failed on it until the next game build. It is written beside its place and then moved there.
    if ($CachePath -and (Test-Path -LiteralPath $CachePath)) {
        $kept = [System.IO.File]::ReadAllText($CachePath, $script:RelicUtf8); $ends = $kept.Trim()
        if ($ends.StartsWith('{') -and $ends.EndsWith('}')) { return $kept }
    }
    if (-not $RawDir -or -not (Test-Path -LiteralPath (Join-Path $RawDir 'Drops.json'))) { return '' }
    $read = { param($n) $p = Join-Path $RawDir $n; if (Test-Path -LiteralPath $p) { [System.IO.File]::ReadAllText($p, $script:RelicUtf8) } else { '{}' } }
    $g = @{ DROPS = (& $read 'Drops.json'); RES = (& $read 'ExportResources.json'); REC = (& $read 'ExportRecipes.json'); N1 = (& $read 'ExportWeapons.json'); N2 = (& $read 'ExportWarframes.json'); N3 = (& $read 'ExportSentinels.json') }
    $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files @('screenread') -Globals $g -Script 'JSON.stringify(PantheonScreenRead.prepareRelics(DROPS, RES, REC, [N1, N2, N3]))' -MaxMegabytes 512
    if ($CachePath) {
        $dir = Split-Path $CachePath
        if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
        foreach ($old in @(Get-ChildItem -LiteralPath $dir -Filter 'relic-*.json' -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $old.FullName -Force -ErrorAction SilentlyContinue }
        $part = "$CachePath.tmp"
        [System.IO.File]::WriteAllText($part, $json, $script:RelicUtf8); Move-PantheonFileOver -From $part -To $CachePath
    }
    return $json
}

function Read-PantheonRelicScreenLines {
    # The reader and the advice on OCR lines: { reader: { found, rewards, confidence, flags }, advice: { rows, pick, why } }.
    # Prices: @{ '<name in lower case>' = @{ median; volume } } (Seshat's daily list) or $null.
    param([string]$AppRoot, $Lines, [string]$Tables, $Prices)
    if (-not $Tables) { return [pscustomobject]@{ reader = [pscustomobject]@{ found = $false; rewards = @(); confidence = 0; flags = @('no game data yet') }; advice = [pscustomobject]@{ rows = @(); pick = -1; why = '' } } }
    $pj = '{}'
    if ($Prices) {
        $pm = @{}; foreach ($k in $Prices.Keys) { $v = $Prices[$k]; if ($v) { $pm[[string]$k] = @{ median = [double]$v.median; volume = [long]$v.volume } } }
        $pj = $pm | ConvertTo-Json -Compress -Depth 3
    }
    $g = @{ LINES = (ConvertTo-Json -InputObject @($Lines) -Compress -Depth 3); TABLES = $Tables; PRICES = $pj }
    $script = 'var t = JSON.parse(TABLES), r = PantheonScreenRead.relicRewards(JSON.parse(LINES), { names: t.names });' +
        ' JSON.stringify({ reader: { found: r.found, rewards: r.rewards, others: r.others, confidence: r.confidence, flags: r.flags }, advice: PantheonScreenRead.relicAdvice(r.rewards, { ducats: t.ducats, prices: JSON.parse(PRICES) }) })'
    return (Invoke-PantheonEngine -AppRoot $AppRoot -Files @('screenread') -Globals $g -Script $script -MaxMegabytes 128 | ConvertFrom-Json)
}

function Read-PantheonRelicPartLines {
    # (2026-12-27) The text of the part the reward names stand in alone, twice as large; the boxes are in the whole picture's pixels.
    # Windows' reader gave no text at all for one of five kept reward screens read whole, and a name of it read this way.
    param([System.Drawing.Bitmap]$Bitmap)
    $s = $Bitmap.Height / 1080.0; $half = [Math]::Min(640 * $s, $Bitmap.Width / 2.0)
    $x0 = [int]($Bitmap.Width / 2.0 - $half); $y0 = [int](108 * $s); $w = [int](2 * $half); $h = [int](392 * $s); $k = 2.0 / $s
    $part = New-Object System.Drawing.Bitmap ([int]($w * $k)), ([int]($h * $k)), ([System.Drawing.Imaging.PixelFormat]::Format32bppRgb)
    try {
        $g = [System.Drawing.Graphics]::FromImage($part)
        try { $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $g.DrawImage($Bitmap, (New-Object System.Drawing.Rectangle 0, 0, $part.Width, $part.Height), (New-Object System.Drawing.Rectangle $x0, $y0, $w, $h), [System.Drawing.GraphicsUnit]::Pixel) } finally { $g.Dispose() }
        return @(foreach ($l in @(Read-PantheonRelicOcrLines -Bitmap $part)) { @{ text = $l.text; x = [Math]::Round($x0 + $l.x / $k, 1); y = [Math]::Round($y0 + $l.y / $k, 1); w = [Math]::Round($l.w / $k, 1); h = [Math]::Round($l.h / $k, 1) } })
    } finally { $part.Dispose() }
}

function Read-PantheonRelicScreenPicture {
    # One picture of the reward screen, read whole: OCR, the reader, the advice. The picture is let go here.
    # Returns the result of Read-PantheonRelicScreenLines with width, height and ms (how long it took).
    param([System.Drawing.Bitmap]$Bitmap, [string]$AppRoot, [string]$RawDir, [string]$CachePath, $Prices)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $w = $Bitmap.Width; $h = $Bitmap.Height
    try {
        $lines = Read-PantheonRelicOcrLines -Bitmap $Bitmap
        $tables = Get-PantheonRelicTables -AppRoot $AppRoot -RawDir $RawDir -CachePath $CachePath
        $r = Read-PantheonRelicScreenLines -AppRoot $AppRoot -Lines $lines -Tables $tables -Prices $Prices
        # Nothing found: the names' own part once more, larger.
        if ($tables -and -not $r.reader.found) {
            $r2 = Read-PantheonRelicScreenLines -AppRoot $AppRoot -Lines (Read-PantheonRelicPartLines -Bitmap $Bitmap) -Tables $tables -Prices $Prices
            if ($r2.reader.found -and -not $r2.reader.others) { $r = $r2 }
        }
    } finally { $Bitmap.Dispose() }
    $r | Add-Member -NotePropertyName width -NotePropertyValue $w; $r | Add-Member -NotePropertyName height -NotePropertyValue $h
    $r | Add-Member -NotePropertyName ms -NotePropertyValue ([int]$sw.ElapsedMilliseconds)
    return $r
}

$script:RelicReadScript = {
    param($arg)
    try {
        Add-Type -AssemblyName System.Drawing
        Import-Module (Join-Path $arg.moduleDir 'Pantheon.Watch.psm1') -Force
        Import-Module (Join-Path $arg.moduleDir 'Pantheon.Market.psm1') -Force
        Import-Module (Join-Path $arg.moduleDir 'Pantheon.RelicScreen.psm1') -Force
        # The price list only with the "trade prices" setting on: kept a day by Pantheon.Market.psm1 (asked for at most
        # twice a day, as for Seshat). Its failure leaves the prices out, not the reading.
        $prices = $null
        if ($arg.pricesOn) { try { $prices = Get-PantheonPrimeList -Settings $arg.settings -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) } catch { $prices = $null } }
        $arg.result = Read-PantheonRelicScreenPicture -Bitmap $arg.bitmap -AppRoot $arg.appRoot -RawDir $arg.rawDir -CachePath $arg.cachePath -Prices $prices
        $arg.pricesKnown = [bool]$prices
    } catch {
        $arg.error = $_.Exception.Message
        try { if ($arg.bitmap) { $arg.bitmap.Dispose() } } catch { }
    }
    $arg.done = $true
}

function New-PantheonRelicLook {
    # The looks at one reward screen. Open: what the log says of it (activity.relicOpen, filled in by Pantheon.Live.psm1
    # as lines come: at, got, rewards, closed; Unix ms, 0 when not told yet). Squad: how many play the mission.
    param($Activity, $Open, [int]$Squad = 0)
    return @{ activity = $Activity; open = $Open; squad = $Squad; looks = 0; lastAt = 0L; failed = 0; problem = ''; reads = (New-Object System.Collections.ArrayList); shown = '' }
}

function Test-PantheonRelicLookDue {
    # Whether to look at the reward screen now: from the moment its rewards should be up until they are read, the log
    # tells the screen closed, or its time is over; and only on a log read up to now (CaughtUpAt: when it was).
    param($Look, [long]$NowMs, [long]$CaughtUpAt)
    $o = $Look.open
    if ($CaughtUpAt -le 0 -or $o.at -lt $CaughtUpAt - 12000 -or $o.closed -or $Look.failed -ge $script:RelicFailedLooks) { return $false }
    if ($o.got) {
        if ($NowMs -lt $o.got + $script:RelicLookGotMs -or $NowMs -gt $o.got + $(if ($o.rewards -eq 1) { $script:RelicChoiceOneMs } else { $script:RelicChoiceMs })) { return $false }
    } elseif ($NowMs -lt $o.at + $script:RelicLookOpenMs -or $NowMs -gt $o.at + $script:RelicLookUntilMs) { return $false }
    $every = $(if ($NowMs -gt $o.at + $script:RelicLookSlowFromMs) { $script:RelicLookSlowMs } else { $script:RelicLookEveryMs })
    if ($NowMs -lt $Look.lastAt + $every) { return $false }
    # Enough: every reward the log told of, or with no number told yet one name for each player; else a few looks more
    # (a card still sliding in, or behind a word of the game's).
    $best = Select-PantheonRelicRead -Look $Look
    if (-not $best) { return $true }
    $n = @($best.rewards).Count
    $want = $(if ($o.rewards) { [int]$o.rewards } elseif ($Look.squad) { [Math]::Min(4, [int]$Look.squad) } else { 4 })
    if ($n -ge $want) { return $false }
    return (@($Look.reads | Where-Object { @($_.rewards).Count }).Count -lt $script:RelicShortLooks)
}

function Select-PantheonRelicRead {
    # The best of the readings that can be right by what the log has told so far, or $null: the most names, then the
    # surest, then the first. Out: a picture from before the rewards came or after the screen closed; more names than
    # rewards; and, while the log has not told the number, a picture with other reward names beside the row (the choice
    # of the next relic lists what each relic can give).
    param($Look)
    $o = $Look.open; $best = $null
    foreach ($r in $Look.reads) {
        $n = @($r.rewards).Count
        if (-not $n) { continue }
        if ($o.got -and ($r.taken -lt $o.got -or $r.taken -gt $o.got + $(if ($o.rewards -eq 1) { $script:RelicChoiceOneMs } else { $script:RelicChoiceMs }))) { continue }
        if ($o.closed -and $r.taken -gt $o.closed) { continue }
        if ($o.rewards) { if ($n -gt $o.rewards) { continue } } elseif ($r.others) { continue }
        if (-not $best -or $n -gt @($best.rewards).Count -or ($n -eq @($best.rewards).Count -and [double]$r.confidence -gt [double]$best.confidence)) { $best = $r }
    }
    return $best
}

function Add-PantheonRelicLook {
    # A finished look (ConvertTo-PantheonRelicRecord). One that failed is counted: the third in a row ends the looks.
    # Returns whether they ended so.
    param($Look, $Record)
    if ($Record.problem) { $Look.failed++; $Look.problem = [string]$Record.problem; return ($Look.failed -ge $script:RelicFailedLooks) }
    $Look.failed = 0
    [void]$Look.reads.Add($Record)
    return $false
}

function Complete-PantheonRelicLook {
    # The record to keep, once the log has told all it will of this screen; $null while it may still tell more. -Now: the
    # mission is over or another screen opened. A screen whose rewards the log never told keeps nothing (it cannot be
    # judged). One that was not read is a record without rewards: `of` and `looks` say what was missed.
    param($Look, [long]$NowMs, [switch]$Now)
    $o = $Look.open
    $over = $Now -or $o.closed -or ($o.got -and $NowMs -gt $o.got + $script:RelicLogWaitMs) -or (-not $o.got -and $NowMs -gt $o.at + $script:RelicLookUntilMs + $script:RelicLogWaitMs)
    if (-not $over) { return $null }
    if (-not $o.got) { return @{ record = $null } }
    $best = Select-PantheonRelicRead -Look $Look
    $rec = [ordered]@{ round = $o.got; at = $NowMs; rewards = @(); pick = -1; why = ''; pricesKnown = $false; confidence = 0; flags = @(); problem = $Look.problem }
    if ($best) { foreach ($k in @($best.Keys)) { $rec[$k] = $best[$k] }; $rec.round = $o.got }
    $rec['of'] = [int]$o.rewards; $rec['looks'] = [int]$Look.looks
    return @{ record = $rec }
}

function Start-PantheonRelicRead {
    # Hands one screenshot (-Bitmap: disposed on the reading thread) to the background reader. Returns the job
    # (@{ Shell; Handle; Arg; Round }); Build: the current game data's build ('' when none); PricesOn: the "trade prices"
    # setting is on.
    param($Settings, $Bitmap, [string]$Build, [bool]$PricesOn, [long]$Round, [long]$NowMs)
    $settings = $Settings; $build = $(if ($Build -match '^[A-Za-z0-9._-]{1,80}$') { $Build } else { '' })
    $arg = [hashtable]::Synchronized(@{ bitmap = $Bitmap; appRoot = $settings.AppRoot; moduleDir = $PSScriptRoot; settings = $settings
        rawDir = $(if ($build) { Join-Path (Join-Path (Join-Path $settings.DataRoot 'gamedata') $build) 'raw' } else { '' })
        cachePath = $(if ($build) { Join-Path (Join-Path $settings.DataRoot 'readers') ('relic-' + $build + '.json') } else { '' })
        pricesOn = $PricesOn; result = $null; error = ''; done = $false; pricesKnown = $false })
    $shell = [powershell]::Create()
    [void]$shell.AddScript($script:RelicReadScript.ToString()).AddArgument($arg)
    return [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Arg = $arg; Round = $Round; StartedAt = $NowMs }
}

function ConvertTo-PantheonRelicRecord {
    # A reading as kept in the mission's record and sent to the overlay:
    #   { round (the log time of "Got rewards"), at, taken (when the picture was), rewards: [{ name, plat, ducats, conf }],
    #     pick, why, pricesKnown, confidence, flags, others (reward names beside the row), problem }
    param($Arg, [long]$Round, [long]$NowMs, [long]$TakenAt = 0)
    $rec = [ordered]@{ round = $Round; at = $NowMs; rewards = @(); pick = -1; why = ''; pricesKnown = [bool]$Arg.pricesKnown; confidence = 0; flags = @(); problem = ''; taken = $TakenAt; others = 0 }
    if ($Arg.error -or -not $Arg.result) { $rec.problem = $(if ($Arg.error) { [string]$Arg.error } else { 'nothing read' }); return $rec }
    $r = $Arg.result
    $rec.rewards = @(@($r.advice.rows) | ForEach-Object { [ordered]@{ name = [string]$_.name; plat = $_.plat; ducats = $_.ducats; conf = $_.conf } })
    $rec.pick = [int]$r.advice.pick; $rec.why = [string]$r.advice.why
    $rec.confidence = $r.reader.confidence; $rec.flags = @($r.reader.flags); $rec.others = [int]$r.reader.others
    return $rec
}

function Format-PantheonRelicOverlay {
    # The overlay's piece for a reading (Box.Relic): @{ title; rows: @(@{ name; value; pick; unsure }); foot; until }.
    # Of: how many rewards the log told of (0 when it has not yet): one that was not read is said, as the pick is only
    # among those read. (2026-12-26) Unsure under 0.9: the reader drops names under 0.8, so nothing was ever marked.
    param($Record, [long]$NowMs, [int]$Of = 0)
    $rows = @()
    $i = 0
    foreach ($w in @($Record.rewards)) {
        $v = @()
        if ($null -ne $w.plat) { $v += ('{0}p' -f $w.plat) }
        if ($null -ne $w.ducats) { $v += ('{0}d' -f $w.ducats) }
        $rows += @{ name = [string]$w.name; value = ($v -join '  '); pick = ($i -eq [int]$Record.pick); unsure = ($null -ne $w.conf -and [double]$w.conf -lt 0.9) }
        $i++
    }
    $foot = $(switch ([string]$Record.why) {
        'platinum' { 'Pick: the most platinum (trade average, yesterday)' }
        'ducats' { $(if ($Record.pricesKnown) { 'Pick: the most Ducats (no trade prices for these)' } else { 'Pick: the most Ducats (trade prices are off)' }) }
        default { $(if ($Record.problem) { 'Not read: ' + $Record.problem } elseif (-not $rows.Count) { 'No rewards read on this screen' } else { 'No prices or Ducats known' }) } })
    if ($rows.Count -and $Of -gt $rows.Count) { $foot = ('{0} of {1} not read. ' -f ($Of - $rows.Count), $Of) + $foot }
    return @{ title = 'Relic rewards'; rows = $rows; foot = $foot; until = ($NowMs + $script:RelicShowMs) }
}

function Add-PantheonRelicReadLine {
    # (2026-12-18) A reward screen's reading kept for the Missions table: one JSON line in
    # <data>\accounts\<key>\relic-reads.jsonl (the account playing, step 2c; <data>\relic-reads.jsonl with no account) (the
    # newest 500). Only names, prices, Ducats and times: nothing of the picture. (2026-12-26) `of`, how many rewards the
    # log told of, and `looks`: a screen that was not read is kept too, without rewards, so its misses can be counted.
    param($Settings, $Record)
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name 'relic-reads.jsonl' -Play
    $folder = Split-Path $path; if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder -Force | Out-Null }
    # (after 0.1.92, safe files) read through the moment of a move (one held past its tries throws: nothing written,
    # the caller tells it), and written in one step with a .prev: it was removed, then moved.
    $lines = New-Object System.Collections.Generic.List[string]
    $had = Read-PantheonFileSteady -Path $path
    if ($null -ne $had) { foreach ($l in ($had -split "`r?`n")) { if ($l) { $lines.Add($l) } } }
    $line = [ordered]@{ round = $Record.round; at = $Record.at; rewards = @($Record.rewards); pick = $Record.pick; why = $Record.why }
    foreach ($k in 'of', 'looks') { if ($Record.Contains($k)) { $line[$k] = $Record[$k] } }
    $lines.Add(($line | ConvertTo-Json -Compress -Depth 4))
    $keep = @($lines | Select-Object -Last 500)
    Write-PantheonJsonFile -Path $path -Json (($keep -join [Environment]::NewLine) + [Environment]::NewLine)
}

function Get-PantheonRelicReadLines {
    # The kept readings, newest first (Add-PantheonRelicReadLine). A line that does not read is left out.
    param($Settings)
    $path = Get-PantheonAccountStoreReadPath -Settings $Settings -Name 'relic-reads.jsonl'   # (step 2c) the chosen account's
    # (after 0.1.92) held past the read's tries: the page told in plain words (503), never an empty table
    $text = $null
    try { $text = Read-PantheonFileSteady -Path $path } catch { throw 'PantheonFileHeld: The relic rewards you read could not be shown just now: another program has their file open. Try again in a moment.' }
    if ($null -eq $text) { return @() }
    $out = @(foreach ($l in ($text -split "`r?`n")) { if ($l) { try { $l | ConvertFrom-Json } catch { } } })
    [array]::Reverse($out)
    return $out
}

Export-ModuleMember -Function Add-PantheonRelicReadLine, Get-PantheonRelicReadLines, Read-PantheonRelicOcrLines, Get-PantheonRelicOcrState, Get-PantheonRelicTables, Read-PantheonRelicScreenLines, Read-PantheonRelicScreenPicture, Read-PantheonRelicPartLines, New-PantheonRelicLook, Test-PantheonRelicLookDue, Select-PantheonRelicRead, Add-PantheonRelicLook, Complete-PantheonRelicLook, Start-PantheonRelicRead, ConvertTo-PantheonRelicRecord, Format-PantheonRelicOverlay
