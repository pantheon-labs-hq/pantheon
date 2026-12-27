# Mission recorder for building the live companion's screen readers (plan 46 section 8, s59).
# Follows EE.log (read-only) with the live module and keeps pictures of the Warframe window, its own picture also
# while it is behind other windows (PrintWindow, 2026-12-23; nothing is clicked, typed, hooked or read from the game):
#   - every EverySeconds during a mission (the HUD's objective panel);
#   - a burst at 1 a second when a mission starts, and every second for 3 minutes when it ends (the results screens, while the owner hovers them);
#   - a burst at each event the log flags (boss, Black Rain, a down, a migration) and at each new screen;
#   - once a second while a boss is coming or alive (to calibrate the boss bar);
#   - a short burst at each objective log line of a shape not seen before (the modes the parser cannot read yet),
#     kept in newlines.jsonl;
#   - a warning in warnings.jsonl when three pictures in a row come out black;
#   - a burst when the mark key (F8 by default) is pressed in the game, or when a file named mark.txt appears in the
#     recording folder (its text is the reason: the session writes it when the owner calls something out).
# Keeps a copy of EE.log per game session in logs\ (every 5 minutes and when a mission ends: the game starts a new
# EE.log at each launch, and the lines of the modes still to learn must not be lost). Writes frames\*.jpg, frames.jsonl (one line a picture: when, why, the mission, its objective, the boss bar finder's
# answer), events.jsonl (the log's events as they come) and marks.jsonl. Stops after Hours or when stop.txt appears.
# The pictures stay on this PC (under the trainer folder); they hold names and numbers: never commit them.
param(
    [string]$Out,
    [double]$Hours = 16,
    [int]$EverySeconds = 5,
    [int]$Quality = 85,
    [int]$MaxMB = 1000,      # (2026-12-26) at so many MB of pictures it stops taking them; the log is still followed
    [int]$MarkKey = 0x77,   # F8
    [string]$Log = (Join-Path $env:LOCALAPPDATA 'Warframe\EE.log')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Import-Module (Join-Path $root 'helper\Pantheon.Live.psm1') -Force
if (-not ('Pantheon.Vision' -as [type])) {
    Add-Type -AssemblyName System.Drawing
    Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $root 'helper\PantheonVision.cs'))) -Language CSharp -ReferencedAssemblies System.Drawing, System.Core
}
if (-not $Out) { $Out = Join-Path $env:LOCALAPPDATA ('Pantheon\trainer\missions-' + (Get-Date -Format 'yyyyMMdd-HHmmss')) }
$frames = Join-Path $Out 'frames'
New-Item -ItemType Directory -Force -Path $frames | Out-Null
$full = $false; $pictureBytes = [long]0; foreach ($f in (New-Object IO.DirectoryInfo $frames).GetFiles()) { $pictureBytes += $f.Length }
$utf8 = New-Object Text.UTF8Encoding($false)
function Write-Line([string]$file, $obj) { [IO.File]::AppendAllText((Join-Path $Out $file), ($obj | ConvertTo-Json -Compress -Depth 6) + "`n", $utf8) }
function Get-NowMs { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

$jpeg = [Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$encParams = New-Object Drawing.Imaging.EncoderParameters 1
$encParams.Param[0] = New-Object Drawing.Imaging.EncoderParameter ([Drawing.Imaging.Encoder]::Quality, [long]$Quality)

$live = New-PantheonLiveState -Path $Log
# Catch up with what the log already holds, so only new events start bursts.
for ($i = 0; $i -lt 400; $i++) { [void](Update-PantheonLiveFile -Live $live); if ($live.offset -ge $live.fileLength) { break } }
$lastEventId = $live.nextEventId - 1
$lastScreen = $live.screen
Write-Host "Recording to $Out (every $EverySeconds s in missions; mark key 0x$('{0:X2}' -f $MarkKey); stop: stop.txt)"

$burst = @{ until = [long]0; every = 1000; why = $null }
function Start-Burst([long]$now, [int]$seconds, [int]$everyMs, [string]$why) {
    $script:burst.until = [math]::Max($script:burst.until, $now + $seconds * 1000)
    $script:burst.every = $everyMs; $script:burst.why = $why
}
$logs = Join-Path $Out 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
function Save-LogCopy {
    try {
        $name = 'EE-' + $(if ($live.logStartMs) { [DateTimeOffset]::FromUnixTimeMilliseconds($live.logStartMs).ToLocalTime().ToString('yyyyMMdd-HHmmss') } else { 'unknown' }) + '.log'
        $src = [IO.File]::Open($Log, 'Open', 'Read', 'ReadWrite, Delete')
        try { $dst = [IO.File]::Create((Join-Path $logs $name)); try { $src.CopyTo($dst) } finally { $dst.Dispose() } } finally { $src.Dispose() }
    } catch { Write-Line 'errors.jsonl' @{ at = (Get-NowMs); error = "log copy: $_" } }
}
$lastCopy = [long]0; $lastLogStart = $live.logStartMs

# (s59) New objective lines: the recorder reads the log's new text itself too. During a mission, a Script line of a
# shape not seen before (numbers, ids and positions blanked) starts a short burst and goes to newlines.jsonl, so the
# modes the parser cannot read yet still get their moments pictured. Shapes already in the log at the start count
# as seen.
function Get-LineShape([string]$line) {
    $s = $line -replace '^\s*[\d.]+\s+', '' -replace 'Vector\([^)]*\)', 'V' -replace '0x[0-9A-Fa-f]+', 'H' -replace '/Layer\S+', 'L' -replace '\d+(\.\d+)?', 'N'
    return $s
}
$seenShapes = New-Object 'System.Collections.Generic.HashSet[string]'
$raw = @{ offset = [long]0; carry = '' }
function Read-NewLogLines {
    $fs = $null
    try {
        $fs = [IO.File]::Open($Log, 'Open', 'Read', 'ReadWrite, Delete')
        if ($fs.Length -lt $raw.offset) { $raw.offset = 0; $raw.carry = '' }
        $n = [int][math]::Min(4MB, $fs.Length - $raw.offset)
        if ($n -le 0) { return @() }
        $fs.Position = $raw.offset; $buf = New-Object byte[] $n; $got = $fs.Read($buf, 0, $n); $raw.offset += $got
        $text = $raw.carry + [Text.Encoding]::UTF8.GetString($buf, 0, $got)
        $cut = $text.LastIndexOf("`n")
        if ($cut -lt 0) { $raw.carry = $text; return @() }
        $raw.carry = $text.Substring($cut + 1)
        return $text.Substring(0, $cut).Split("`n")
    } catch { return @() } finally { if ($fs) { $fs.Dispose() } }
}
for ($i = 0; $i -lt 100; $i++) {
    $lines = @(Read-NewLogLines); if (-not $lines.Count) { break }
    foreach ($ln in $lines) { if ($ln -match 'Script \[Info\]: ') { [void]$seenShapes.Add((Get-LineShape $ln)) } }
}
$newShapes = 0
$lastBlackWarn = [long]0; $blackRun = 0
$lastShot = [long]0; $count = 0; $notInFront = $false; $keyWasDown = $false
$endAt = (Get-NowMs) + [long]($Hours * 3600000)

while ((Get-NowMs) -lt $endAt -and -not (Test-Path (Join-Path $Out 'stop.txt'))) {
    Start-Sleep -Milliseconds 500
    $now = Get-NowMs
    try { [void](Update-PantheonLiveFile -Live $live) } catch { Write-Line 'errors.jsonl' @{ at = $now; error = "$_" } }
    $a = $live.activity
    if ($live.logStartMs -ne $lastLogStart) { $lastLogStart = $live.logStartMs; $lastCopy = 0 }   # a new game session: a new copy
    if (($now - $lastCopy) -ge 300000) { Save-LogCopy; $lastCopy = $now }
    # New events from the log.
    foreach ($e in @($live.events | Where-Object { $_.id -gt $lastEventId })) {
        $lastEventId = $e.id
        Write-Line 'events.jsonl' $e
        if ($e.text -like 'Mission started*') { Start-Burst $now 20 1000 $e.text }
        elseif ($e.text -eq 'Mission over' -or $e.kind -eq 'result') { Start-Burst $now 180 1000 $e.text; $lastCopy = 0 }   # (s59) 3 minutes at 1 a second: the owner hovers the results screen's loadout and kills
        elseif ($e.notify) { Start-Burst $now 12 1000 $e.text }
        elseif ($e.kind -eq 'objective') { Start-Burst $now 4 1000 $e.text }
    }
    $inMission = [bool]($a -and $a.kind -eq 'mission' -and $a.state -eq 'playing')
    foreach ($ln in @(Read-NewLogLines)) {
        if ($ln -notmatch 'Script \[Info\]: ') { continue }
        # (s59, owner) A Void Flood condition added: always picture it, to match the log's name to the HUD's.
        if ($ln -match 'Debuff level increased to level (?<lvl>\d+), added debuff (?<id>\S+)') {
            $cid = ($Matches['id'] -split '/')[-1]
            Write-Line 'conditions.jsonl' ([ordered]@{ at = $now; level = [int]$Matches['lvl']; id = $cid; mission = $a.name })
            Start-Burst $now 8 1000 ('condition: ' + $cid)
        }
        $shape = Get-LineShape $ln
        if (-not $seenShapes.Add($shape) -or -not $inMission) { continue }
        $newShapes++
        Write-Line 'newlines.jsonl' ([ordered]@{ at = $now; mission = $a.name; missionType = $a.missionType; line = $ln.Trim() })
        if ($newShapes -le 400) { Start-Burst $now 4 1000 ('new line: ' + $shape.Substring(0, [math]::Min(80, $shape.Length))) }
    }
    if ($live.screen -and $live.screen -ne $lastScreen) { $lastScreen = $live.screen; Start-Burst $now 3 1000 ('screen ' + $live.screen) }

    # The owner's marks: the key in the game, or mark.txt written by the session.
    $markFile = Join-Path $Out 'mark.txt'
    if (Test-Path $markFile) {
        $why = ([IO.File]::ReadAllText($markFile)).Trim(); Remove-Item $markFile -Force
        Write-Line 'marks.jsonl' @{ at = $now; by = 'chat'; text = $why }; Start-Burst $now 12 1000 ('mark: ' + $why)
    }
    # (2026-12-23) The game's own window, in front or behind others (PrintWindow); the mark key counts only while
    # it is in front, since a key is seen in every program.
    $inFront = [Pantheon.Vision]::WarframeWindow()
    $down = [Pantheon.Vision]::GameInFront() -and [Pantheon.Vision]::KeyDown($MarkKey)
    if ($down -and -not $keyWasDown) { Write-Line 'marks.jsonl' @{ at = $now; by = 'key'; text = 'key' }; Start-Burst $now 12 1000 'mark: key' }
    $keyWasDown = $down

    # Is a picture due?
    $why = $null
    if ($now -lt $burst.until -and ($now - $lastShot) -ge $burst.every - 50) { $why = $burst.why }
    elseif ($inMission) {
        # (s59) Once a second while a boss is coming or alive (the boss bar's calibration), else every EverySeconds.
        $bossUp = [bool]($a.pendingBossLevel -or @($a.bosses | Where-Object { -not $_.killedAt }).Count)
        $every = $(if ($bossUp) { 1000 } else { $EverySeconds * 1000 })
        if (($now - $lastShot) -ge $every - 50) { $why = $(if ($bossUp) { 'boss' } else { 'interval' }) }
    }
    if (-not $why) { continue }
    if ($pictureBytes -ge $MaxMB * 1MB) {
        if (-not $full) { $full = $true; Write-Line 'warnings.jsonl' @{ at = $now; warning = "full: $MaxMB MB of pictures, no more are taken" }; Write-Host "$(Get-Date -Format HH:mm:ss) full: $MaxMB MB of pictures" }
        continue
    }
    if ($inFront -eq [IntPtr]::Zero) {
        if (-not $notInFront) { Write-Line 'frames.jsonl' @{ at = $now; why = $why; skipped = 'no game window (closed or minimised)' }; $notInFront = $true }
        continue
    }
    $notInFront = $false
    $bmp = $null
    try {
        $bmp = [Pantheon.Vision]::CaptureWindow($inFront)
        if (-not $bmp) { continue }
        $bar = [Pantheon.Vision]::ReadBossBar($bmp)
        # (s59) A black picture (the screen copy fails with some full-screen modes): three in a row write a warning.
        $sum = 0; $pts = 0
        for ($gy = 1; $gy -lt 12; $gy++) { for ($gx = 1; $gx -lt 20; $gx++) { $p = $bmp.GetPixel([int]($bmp.Width * $gx / 20), [int]($bmp.Height * $gy / 12)); $sum += $p.R + $p.G + $p.B; $pts++ } }
        $bright = $sum / (3 * $pts)
        if ($bright -lt 6) { $blackRun++ } else { $blackRun = 0 }
        if ($blackRun -ge 3 -and ($now - $lastBlackWarn) -gt 60000) {
            $lastBlackWarn = $now
            Write-Line 'warnings.jsonl' @{ at = $now; warning = 'black pictures: the screen copy may not work in this display mode (try borderless)' }
            Write-Host "$(Get-Date -Format HH:mm:ss) WARNING: pictures are black"
        }
        $count++
        $name = '{0:D5}-{1}.jpg' -f $count, (Get-Date -Format 'HHmmss')
        $bmp.Save((Join-Path $frames $name), $jpeg, $encParams)
        $pictureBytes += (New-Object IO.FileInfo (Join-Path $frames $name)).Length
        $lastShot = $now
        $o = $(if ($a) { $a.objective } else { $null })
        Write-Line 'frames.jsonl' ([ordered]@{
            at = $now; file = $name; why = $why; size = "$($bmp.Width)x$($bmp.Height)"; brightness = [math]::Round($bright)
            activity = $(if ($a) { [ordered]@{ kind = $a.kind; name = $a.name; missionType = $a.missionType; state = $a.state; steelPath = $a.steelPath } } else { $null })
            objective = $o; screen = $live.screen
            bossAlive = [bool]($a -and @($a.bosses | Where-Object { -not $_.killedAt }).Count)
            bossBar = $(if ($bar.Found) { [ordered]@{ fill = [math]::Round($bar.Fill, 3); damage = [math]::Round($bar.Damage, 3); shield = [math]::Round($bar.Shield, 3); grey = [bool]$bar.Invulnerable; colours = (@($bar.Runs).Colour -join ',') } } else { $null })
        })
    } catch { Write-Line 'errors.jsonl' @{ at = $now; error = "$_" } }
    finally { if ($bmp) { $bmp.Dispose() } }
}
Save-LogCopy
Write-Host "Stopped: $count pictures in $Out"
