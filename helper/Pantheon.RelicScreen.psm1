# Pantheon: the relic reward screen, read by itself (2026-12-18, plan 15 H4; Windows PowerShell 5.1).
#
# The owner: relic rewards "as an OVERLAY beside the reward screen: each reward's ducats and platinum ... and a
# suggested pick, with a copy in that mission's row afterwards", read "by itself for both relic screen and rivens".
#
# What it does: when the game's log says a relic reward screen opened and its rewards came (Pantheon.Live.psm1:
# "OpenVoidProjectionRewardScreen", then "Got rewards"), the helper takes ONE screenshot of the Warframe window (only
# while Warframe is in front), and this module reads it in a background runspace: Windows' own text recognition, then
# the engine's reader (app/js/engine/screenread.js: relicRewards, checked against every relic reward name in DE's
# drop tables), then each reward's Ducats (DE's export) and platinum (Seshat's daily Prime price list, the one
# Pantheon.Market.psm1 keeps; asked for only with the "trade prices" setting on) and the pick (relicAdvice). The
# picture is never saved: it is read in memory and let go. The helper shows the result over the game
# (Pantheon.Overlay.psm1, Box.Relic) and keeps it in the mission's record (relicReads).
# What it sends: nothing of its own. The price list, when it is due, is asked for by Pantheon.Market.psm1 as for Seshat.
# What it refuses: any key, click or memory read of the game (AGENTS.md C3: screenshots only); a screenshot while
# another window is in front; a reading while an old log is being read through.
# Tests: tools\Test-Pantheon.ps1 reads made-up reward screens drawn by the test (never a capture of a game).

Set-StrictMode -Version 2.0
# (Not -Force: the helper has it loaded already; this makes Invoke-PantheonEngine known here.)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Watch.psm1')
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # (2026-12-19, step 2c) one folder per account

$script:RelicUtf8 = New-Object System.Text.UTF8Encoding($false)
# The shot: this long after the log's "Got rewards" (the cards slide in), and not after this (the screen's timer).
$script:RelicShotAfterMs = 1500
$script:RelicShotUntilMs = 12000
# How long the overlay shows a reading (the reward screen gives about 15 s to pick).
$script:RelicShowMs = 20000

function Read-PantheonRelicOcrLines {
    # Windows' text recognition of a whole picture, from memory. Returns @(@{ text; x; y; w; h }) in the picture's
    # pixels. The picture is not changed (the caller lets it go).
    param([System.Drawing.Bitmap]$Bitmap)
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
    $await = { param($op, [Type]$t) $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); if (-not $task.Wait(20000)) { throw 'the text reader took too long' }; $task.Result }
    $eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $eng) { throw 'no text reader for this language' }
    # Pictures wider than the reader takes are read smaller; the boxes are put back in the picture's pixels.
    $max = 2600.0; try { $max = [double][Windows.Media.Ocr.OcrEngine]::MaxImageDimension } catch { }
    $k = [Math]::Min(1.0, $max / [Math]::Max($Bitmap.Width, $Bitmap.Height))
    $img = $Bitmap
    if ($k -lt 1.0) { $img = New-Object System.Drawing.Bitmap($Bitmap, [int]($Bitmap.Width * $k), [int]($Bitmap.Height * $k)) }
    $ms = New-Object System.IO.MemoryStream
    try { $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png) } finally { if ($img -ne $Bitmap) { $img.Dispose() } }
    $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    try {
        $writer = New-Object Windows.Storage.Streams.DataWriter($ras.GetOutputStreamAt(0))
        $writer.WriteBytes($ms.ToArray()); $ms.Dispose()
        [void](& $await ($writer.StoreAsync()) ([uint32])); [void]$writer.DetachStream(); $ras.Seek(0)
        $dec = & $await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $soft = & $await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        try { $res = & $await ($eng.RecognizeAsync($soft)) ([Windows.Media.Ocr.OcrResult]) } finally { $soft.Dispose() }
    } finally { $ras.Dispose() }
    $out = New-Object System.Collections.ArrayList
    foreach ($l in $res.Lines) {
        $ws = @($l.Words); if (-not $ws.Count) { continue }
        $x0 = 1e9; $y0 = 1e9; $x1 = -1e9; $y1 = -1e9
        foreach ($w in $ws) { $b = $w.BoundingRect; $x0 = [Math]::Min($x0, $b.X); $y0 = [Math]::Min($y0, $b.Y); $x1 = [Math]::Max($x1, $b.X + $b.Width); $y1 = [Math]::Max($y1, $b.Y + $b.Height) }
        [void]$out.Add([ordered]@{ text = [string]$l.Text; x = [Math]::Round($x0 / $k, 1); y = [Math]::Round($y0 / $k, 1); w = [Math]::Round(($x1 - $x0) / $k, 1); h = [Math]::Round(($y1 - $y0) / $k, 1) })
    }
    return @($out)
}

function Get-PantheonRelicTables {
    # The reward names and their Ducats (screenread.js prepareRelics), from the current game data's raw files; made once
    # per game build and kept in CachePath (older builds' copies there are deleted). Returns the JSON text, or '' when
    # there is no game data yet.
    param([string]$AppRoot, [string]$RawDir, [string]$CachePath)
    if ($CachePath -and (Test-Path -LiteralPath $CachePath)) { return [System.IO.File]::ReadAllText($CachePath, $script:RelicUtf8) }
    if (-not $RawDir -or -not (Test-Path -LiteralPath (Join-Path $RawDir 'Drops.json'))) { return '' }
    $read = { param($n) $p = Join-Path $RawDir $n; if (Test-Path -LiteralPath $p) { [System.IO.File]::ReadAllText($p, $script:RelicUtf8) } else { '{}' } }
    $g = @{ DROPS = (& $read 'Drops.json'); RES = (& $read 'ExportResources.json'); REC = (& $read 'ExportRecipes.json'); N1 = (& $read 'ExportWeapons.json'); N2 = (& $read 'ExportWarframes.json'); N3 = (& $read 'ExportSentinels.json') }
    $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files @('screenread') -Globals $g -Script 'JSON.stringify(PantheonScreenRead.prepareRelics(DROPS, RES, REC, [N1, N2, N3]))' -MaxMegabytes 512
    if ($CachePath) {
        $dir = Split-Path $CachePath
        if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
        foreach ($old in @(Get-ChildItem -LiteralPath $dir -Filter 'relic-*.json' -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $old.FullName -Force -ErrorAction SilentlyContinue }
        [System.IO.File]::WriteAllText($CachePath, $json, $script:RelicUtf8)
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
        ' JSON.stringify({ reader: { found: r.found, rewards: r.rewards, confidence: r.confidence, flags: r.flags }, advice: PantheonScreenRead.relicAdvice(r.rewards, { ducats: t.ducats, prices: JSON.parse(PRICES) }) })'
    return (Invoke-PantheonEngine -AppRoot $AppRoot -Files @('screenread') -Globals $g -Script $script -MaxMegabytes 128 | ConvertFrom-Json)
}

function Read-PantheonRelicScreenPicture {
    # One picture of the reward screen, read whole: OCR, the reader, the advice. The picture is let go here.
    # Returns the result of Read-PantheonRelicScreenLines with width, height and ms (how long it took).
    param([System.Drawing.Bitmap]$Bitmap, [string]$AppRoot, [string]$RawDir, [string]$CachePath, $Prices)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $w = $Bitmap.Width; $h = $Bitmap.Height
    try { $lines = Read-PantheonRelicOcrLines -Bitmap $Bitmap } finally { $Bitmap.Dispose() }
    $tables = Get-PantheonRelicTables -AppRoot $AppRoot -RawDir $RawDir -CachePath $CachePath
    $r = Read-PantheonRelicScreenLines -AppRoot $AppRoot -Lines $lines -Tables $tables -Prices $Prices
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

function Test-PantheonRelicShotDue {
    # The reward round to take the screenshot for now, or 0: the log's "Got rewards" (relicShotDue, Unix ms) of a
    # screen not yet shot (relicShotFor), 1.5 to 12 s ago, and only from a log read up to now (CaughtUpAt: when it was).
    param($Activity, [long]$NowMs, [long]$CaughtUpAt)
    $a = $Activity
    if (-not $a -or -not ($a -is [System.Collections.IDictionary]) -or -not $a.Contains('relicShotDue') -or -not $a['relicShotDue']) { return 0L }
    $due = [long]$a['relicShotDue']
    if ($a.Contains('relicShotFor') -and [long]$a['relicShotFor'] -eq $due) { return 0L }
    if ($CaughtUpAt -le 0 -or $due -lt $CaughtUpAt - $script:RelicShotUntilMs) { return 0L }
    $age = $NowMs - $due
    if ($age -lt $script:RelicShotAfterMs -or $age -gt $script:RelicShotUntilMs) { return 0L }
    return $due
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
    #   { round (the log time of "Got rewards"), at, rewards: [{ name, plat, ducats, conf }], pick, why, pricesKnown,
    #     confidence, flags, problem }
    param($Arg, [long]$Round, [long]$NowMs)
    $rec = [ordered]@{ round = $Round; at = $NowMs; rewards = @(); pick = -1; why = ''; pricesKnown = [bool]$Arg.pricesKnown; confidence = 0; flags = @(); problem = '' }
    if ($Arg.error -or -not $Arg.result) { $rec.problem = $(if ($Arg.error) { [string]$Arg.error } else { 'nothing read' }); return $rec }
    $r = $Arg.result
    $rec.rewards = @(@($r.advice.rows) | ForEach-Object { [ordered]@{ name = [string]$_.name; plat = $_.plat; ducats = $_.ducats; conf = $_.conf } })
    $rec.pick = [int]$r.advice.pick; $rec.why = [string]$r.advice.why
    $rec.confidence = $r.reader.confidence; $rec.flags = @($r.reader.flags)
    return $rec
}

function Format-PantheonRelicOverlay {
    # The overlay's piece for a reading (Box.Relic): @{ title; rows: @(@{ name; value; pick; unsure }); foot; until }.
    param($Record, [long]$NowMs)
    $rows = @()
    $i = 0
    foreach ($w in @($Record.rewards)) {
        $v = @()
        if ($null -ne $w.plat) { $v += ('{0}p' -f $w.plat) }
        if ($null -ne $w.ducats) { $v += ('{0}d' -f $w.ducats) }
        $rows += @{ name = [string]$w.name; value = ($v -join '  '); pick = ($i -eq [int]$Record.pick); unsure = ($null -ne $w.conf -and [double]$w.conf -lt 0.8) }
        $i++
    }
    $foot = $(switch ([string]$Record.why) {
        'platinum' { 'Pick: the most platinum (trade average, yesterday)' }
        'ducats' { $(if ($Record.pricesKnown) { 'Pick: the most Ducats (no trade prices for these)' } else { 'Pick: the most Ducats (trade prices are off)' }) }
        default { $(if ($Record.problem) { 'Not read: ' + $Record.problem } elseif (-not $rows.Count) { 'No rewards read on this screen' } else { 'No prices or Ducats known' }) } })
    return @{ title = 'Relic rewards'; rows = $rows; foot = $foot; until = ($NowMs + $script:RelicShowMs) }
}

function Add-PantheonRelicReadLine {
    # (2026-12-18) A reward screen's reading kept for the Missions table: one JSON line in
    # <data>\accounts\<key>\relic-reads.jsonl (the account playing, step 2c; <data>\relic-reads.jsonl with no account) (the
    # newest 500). Only names, prices, Ducats and times: nothing of the picture.
    param($Settings, $Record)
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name 'relic-reads.jsonl' -Play
    $folder = Split-Path $path; if (-not (Test-Path -LiteralPath $folder)) { New-Item -ItemType Directory -Path $folder -Force | Out-Null }
    $lines = New-Object System.Collections.Generic.List[string]
    if (Test-Path -LiteralPath $path) { foreach ($l in [System.IO.File]::ReadAllLines($path)) { if ($l) { $lines.Add($l) } } }
    $lines.Add(([ordered]@{ round = $Record.round; at = $Record.at; rewards = @($Record.rewards); pick = $Record.pick; why = $Record.why } | ConvertTo-Json -Compress -Depth 4))
    $keep = @($lines | Select-Object -Last 500)
    [System.IO.File]::WriteAllText($path + '.part', (($keep -join [Environment]::NewLine) + [Environment]::NewLine), (New-Object System.Text.UTF8Encoding($false)))
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    Move-Item -LiteralPath ($path + '.part') -Destination $path
}

function Get-PantheonRelicReadLines {
    # The kept readings, newest first (Add-PantheonRelicReadLine). A line that does not read is left out.
    param($Settings)
    $path = Get-PantheonAccountStoreReadPath -Settings $Settings -Name 'relic-reads.jsonl'   # (step 2c) the chosen account's
    if (-not (Test-Path -LiteralPath $path)) { return @() }
    $out = @(foreach ($l in [System.IO.File]::ReadAllLines($path)) { if ($l) { try { $l | ConvertFrom-Json } catch { } } })
    [array]::Reverse($out)
    return $out
}

Export-ModuleMember -Function Add-PantheonRelicReadLine, Get-PantheonRelicReadLines, Read-PantheonRelicOcrLines, Get-PantheonRelicTables, Read-PantheonRelicScreenLines, Read-PantheonRelicScreenPicture, Test-PantheonRelicShotDue, Start-PantheonRelicRead, ConvertTo-PantheonRelicRecord, Format-PantheonRelicOverlay
