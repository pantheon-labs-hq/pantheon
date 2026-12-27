# Read-MissionPictures.ps1: reads a mission recorder's kept pictures with the live screen readers and writes down what
# they show. A developer's tool for Windows PowerShell 5.1.
#
# What it is for (2026-12-25, the owner: "We take screenshots to get useful data, but then we use the data and get rid of
# the screenshots where we can", and no screen reading may get worse): the readings of two versions can be set against
# each other on the same pictures, and what a picture shows is kept as text when the picture itself goes.
#
#   tools\Read-MissionPictures.ps1 -Folder <missions-... folder> -Out <file.jsonl> [-Root <a checkout>] [-Text] [-Every n]
#   tools\Read-MissionPictures.ps1 -Compare <file.jsonl>,<file.jsonl>
#   tools\Read-MissionPictures.ps1 -Folder <missions-... folder> -HideNames <file.jsonl>
#
# -Root: the checkout whose readers are used (this one at first). -Every: only each n-th picture.
# -Text: Windows' text recognition too, each line with its place; not the squad list (top right) and not the chat
#   (bottom left), which hold other players' names. Names also stand over players in the game itself: each name in the
#   game logs beside the pictures (logs\*.log), the owner's too, is written as (player), also with a letter or two misread.
# -HideNames: does the same in a file written before; its other readings stay as they are.
# One line a picture: { file, w, h, boss, health, panel, squad, text }. One picture in memory at a time. Run again with the
# same -Out it goes on where it stopped. It stops by itself when Warframe starts.
# What it refuses: it deletes and changes no picture, looks at no window and sends nothing.
param([string]$Folder = '', [string]$Out = '', [string]$Root = (Split-Path -Parent $PSScriptRoot), [switch]$Text, [int]$Every = 1, [string[]]$Compare = @(), [string]$HideNames = '')
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)

if ($Compare.Count) {
    $two = @($Compare | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
    if ($two.Count -ne 2) { throw 'Two files are needed.' }
    $sets = @(foreach ($f in $two) { $m = @{}; foreach ($l in [IO.File]::ReadAllLines($f)) { try { $j = $l | ConvertFrom-Json; $m[[string]$j.file] = $j } catch { } }; , $m })
    $both = @($sets[0].Keys | Where-Object { $sets[1].ContainsKey($_) } | Sort-Object)
    Write-Output ('{0} pictures in both ({1} and {2})' -f $both.Count, $sets[0].Count, $sets[1].Count)
    $differ = 0
    foreach ($part in 'boss', 'health', 'panel', 'squad', 'text') {
        $read = 0; $other = New-Object System.Collections.Generic.List[string]
        foreach ($k in $both) {
            $a, $b = @(foreach ($s in $sets) { $p = $s[$k].PSObject.Properties[$part]; if ($p -and $null -ne $p.Value) { ConvertTo-Json -InputObject $p.Value -Compress -Depth 5 } else { '' } })
            if ($a -or $b) { $read++ }
            if ($a -cne $b) { $other.Add($k) }
        }
        $differ += $other.Count
        Write-Output ('{0,-7} read in {1,5}, otherwise in {2}{3}' -f $part, $read, $other.Count, $(if ($other.Count) { ': ' + (($other | Select-Object -First 5) -join ', ') } else { '' }))
    }
    exit $(if ($differ) { 1 } else { 0 })
}

function Get-MissionNames([string]$Dir) {
    # The players' names in the logs beside the pictures.
    $logs = Join-Path $Dir 'logs'
    if (-not (Test-Path -LiteralPath $logs)) { return @() }
    Import-Module (Join-Path $Root 'helper\Pantheon.LineKinds.psm1') -DisableNameChecking
    return @(foreach ($f in (New-Object IO.DirectoryInfo $logs).GetFiles('*.log')) { Get-PantheonEeLogNames -Text ([IO.File]::ReadAllText($f.FullName)) }) | Select-Object -Unique
}

$script:NameSeen = @{}   # a word: whether it is a name (most words come again and again)
function Test-NameWord([string]$Word, [string[]]$Names) {
    # Whether a word is one of the names, one letter wrong allowed from 5 letters on, two from 8 on.
    if ($Word.Length -lt 3) { return $false }
    $w = $Word.ToLowerInvariant()
    if ($script:NameSeen.ContainsKey($w)) { return $script:NameSeen[$w] }
    $is = $false
    foreach ($n in $Names) {
        $n = $n.ToLowerInvariant(); $may = $(if ($n.Length -ge 8) { 2 } elseif ($n.Length -ge 5) { 1 } else { 0 })
        if ($w -ceq $n -or ($may -and [Math]::Abs($w.Length - $n.Length) -le $may -and [Pantheon.Vision]::EditDistance($w, $n) -le $may)) { $is = $true; break }
    }
    $script:NameSeen[$w] = $is
    return $is
}

function Hide-MissionNames([string]$Line, [string[]]$Names) {
    # A written line with the names in its text taken out. Only the text's own entries ( ["words",x,y,w,h] ) are touched.
    if (-not $Names.Count) { return $Line }
    return [regex]::Replace($Line, '(?<=\[")((?:[^"\\]|\\.)*)(?=",-?\d+,-?\d+,-?\d+,-?\d+\])', {
        param($m)
        $t = $m.Value
        $new = [regex]::Replace($t, '[\p{L}\p{N}_\-\.]{3,}', { param($x) if (Test-NameWord $x.Value $Names) { '(player)' } else { $x.Value } })
        # (A name read with a gap in it: the whole entry goes.)
        if ($new -ceq $t) { $s = ($t -replace '\s', '').ToLowerInvariant(); if ($s -cne $t.ToLowerInvariant()) { foreach ($n in $Names) { if ($n.Length -ge 5 -and $s.Contains($n.ToLowerInvariant())) { return '(player)' } } } }
        return $new
    })
}

if ($HideNames) {
    if (-not $Folder) { throw '-Folder is needed: the names come from its logs.' }
    Import-Module (Join-Path $Root 'trainer\Pantheon.Trainer.psm1') -DisableNameChecking; Import-PantheonVision
    $names = @(Get-MissionNames $Folder); if (-not $names.Count) { throw 'No names were found in the logs: nothing changed.' }
    $was = [IO.File]::ReadAllLines($HideNames, $utf8); $changed = 0; $hidden = 0
    $now = New-Object string[] $was.Length
    for ($i = 0; $i -lt $was.Length; $i++) {
        $now[$i] = Hide-MissionNames $was[$i] $names
        if ($now[$i] -cne $was[$i]) { $changed++; $hidden += ($now[$i].Length - $now[$i].Replace('(player)', '').Length) / 8; [void]($now[$i] | ConvertFrom-Json) }
    }
    # The new file is whole on the disk before it takes the old one's place.
    $part = $HideNames + '.part'
    [IO.File]::WriteAllText($part, ($now -join "`r`n") + "`r`n", $utf8)
    if ([IO.File]::ReadAllLines($part, $utf8).Length -ne $was.Length) { throw 'The new file is not whole: the old one stays.' }
    [IO.File]::Replace($part, $HideNames, [NullString]::Value)
    Write-Output ('{0} names in the logs; {1} taken out in {2} of {3} lines' -f $names.Count, $hidden, $changed, $was.Length)
    exit 0
}

if (-not $Folder -or -not $Out) { throw '-Folder and -Out are needed.' }
$frames = $(if (Test-Path -LiteralPath (Join-Path $Folder 'frames')) { Join-Path $Folder 'frames' } else { $Folder })
Import-Module (Join-Path $Root 'helper\Pantheon.Helper.psm1') -DisableNameChecking -WarningAction SilentlyContinue 3>$null 6>$null
$helper = @(Get-Module Pantheon.Helper)[0]
if (-not (& $helper { Import-PantheonLiveVision })) { throw 'The screen reader could not be loaded.' }
if ($Text) { Import-Module (Join-Path $Root 'trainer\Pantheon.Trainer.psm1') -DisableNameChecking; $trainer = @(Get-Module Pantheon.Trainer)[0] }
$names = @(if ($Text) { Get-MissionNames $Folder })
if ($Text -and -not $names.Count) { Write-Output 'No logs beside the pictures: players'' names in the text are not taken out.' }
[System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = 'BelowNormal'

$had = @{}
if ([IO.File]::Exists($Out)) { foreach ($l in [IO.File]::ReadAllLines($Out)) { try { $had[[string]($l | ConvertFrom-Json).file] = $true } catch { } } }
$all = @((New-Object IO.DirectoryInfo $frames).GetFiles() | Where-Object { $_.Extension -in '.jpg', '.png' } | Sort-Object Name)
$did = 0; $failed = 0; $n = -1; $sw = [System.Diagnostics.Stopwatch]::StartNew(); $r3 = { param($v) [math]::Round([double]$v, 3) }
$writer = New-Object System.IO.StreamWriter($Out, $true, $utf8)
try {
    foreach ($f in $all) {
        $n++
        if (($Every -gt 1 -and $n % $Every) -or $had.ContainsKey($f.Name)) { continue }
        if ($did % 25 -eq 0) { $game = @([System.Diagnostics.Process]::GetProcessesByName('Warframe.x64')); if ($game.Count) { Write-Output 'Warframe has started: stopped here. Run again to go on.'; break } }
        $line = [ordered]@{ file = $f.Name }; $bmp = $null
        try {
            $bmp = New-Object System.Drawing.Bitmap $f.FullName
            $line.w = $bmp.Width; $line.h = $bmp.Height
            $b = [Pantheon.Vision]::ReadBossBar($bmp)
            if ($b.Found) { $line.boss = [ordered]@{ fill = (& $r3 $b.Fill); grey = [bool]$b.Invulnerable; shield = (& $r3 $b.Shield); colour = [string]$b.Colour } }
            $b = [Pantheon.Vision]::ReadHealthBar($bmp)
            if ($b.Found) { $line.health = [ordered]@{ y = $b.Y; left = $b.Left; right = $b.Right; fill = (& $r3 $b.Fill); damage = (& $r3 $b.Damage) } }
            $t = @(& $helper { param($p) Read-PantheonLivePanel -Bitmap $p -Tall } $bmp)
            if ($t.Count) { $line.panel = @($t | ForEach-Object { [ordered]@{ kind = $_.kind; value = $_.value; of = $_.of; x = $_.x; y = $_.y; hue = $_.hue } }) }
            $t = @(& $helper { param($p) Read-PantheonLiveSquad -Bitmap $p } $bmp)
            if ($t.Count) { $line.squad = @($t | ForEach-Object { [ordered]@{ y = $_.y; text = $_.text } }) }
            if ($Text) {
                $w = $bmp.Width; $h = $bmp.Height
                $t = @(@(& $trainer { param($p) Read-PantheonOcrLines -Bitmap $p } $bmp) | Where-Object { $_ -and -not ($_.X -gt 0.74 * $w -and $_.Y -lt 0.4 * $h) -and -not ($_.X -lt 0.35 * $w -and $_.Y -gt 0.62 * $h) })
                if ($t.Count) { $line.text = @($t | ForEach-Object { , @([string]$_.Text, [int]$_.X, [int]$_.Y, [int]$_.W, [int]$_.H) }) }
            }
        } catch { $line.error = $_.Exception.GetType().Name; $failed++ } finally { if ($bmp) { $bmp.Dispose() } }
        $writer.WriteLine((Hide-MissionNames (ConvertTo-Json -InputObject $line -Compress -Depth 5) $names)); $did++
        if ($did % 25 -eq 0) { $writer.Flush() }
    }
} finally { $writer.Dispose() }
$me = [System.Diagnostics.Process]::GetCurrentProcess()
Write-Output ('{0} read ({1} failed), {2} there before, of {3}; {4:N0} ms each, at most {5:N0} MB of memory; {6:N1} MB of pictures, {7:N2} MB written' -f $did, $failed, $had.Count, $all.Count, $(if ($did) { $sw.ElapsedMilliseconds / $did } else { 0 }), ($me.PeakWorkingSet64 / 1MB), ((($all | Measure-Object Length -Sum).Sum) / 1MB), ((New-Object IO.FileInfo $Out).Length / 1MB))
