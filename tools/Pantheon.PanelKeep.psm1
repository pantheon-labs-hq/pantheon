# Pantheon.PanelKeep.psm1: keeps small pictures of the objective panel (top left) in missions with something to defend, with
# what was read in them, so the reader of the target's health can be measured and taught on real panels. A development
# build only: the helper loads this from tools\, which is never packed for players (as it does the Portau card pictures).
#
# (2026-12-25, asked: "I want defense of all types, defense health to be more accurate.") Until now Pantheon read a health
# in Defense, Mirror Defense and Armageddon only, and nothing told how often a look missed it.
# What is kept, in <data folder>\dev-logwatch\panels\:
#   <ms>.png      the panel's part of the window: from its left edge to 460, from row 60 to 520 (of 1080)
#   looks.jsonl   a line for each picture: the mission's type and mode, the numbers read in it, and the values settled on;
#                 "part" (2026-12-26): "test" for one mission in three, never to teach a reader on, only to measure it
#   <ms>b.png     (2026-12-25, an Archon's bar that was never read and no picture to tell why) the boss bar's place, 720 by 80
#                 (of 1080) at the top middle, while an Assassination's boss is up, whether a bar was found in it or not;
#                 its line in looks.jsonl has "bar": what was read, and the value settled on. One a second, 90 a mission.
# Never the whole window: the squad and the chat lie outside these parts.
# When: every 3 seconds while no health is read in the panel, every 10 seconds while one is, and every 10 seconds in what has
# no such health or was never seen (PanelKeepSlow; 2026-12-26: Survival, Netracells, Sabotage, Mirror Defense, Alchemy and
# Assassination, whose panels no kept picture showed). At most 150 pictures a mission
# and 90 MB in all (60 until 2026-12-28), 15 MB more only for the boss bar and for two excavators at once.
# Gone again: on hold, never by age for now (it was 3 days; 2026-12-25, the owner: no screen reading may get worse): the
# pictures stay until this reader gives the same results on them before and after, and is proven in play (the list of proven
# readers in helper\Pantheon.PictureData.psm1). Then: 3 again.
# (2026-12-26, the owner: "whenever pantheon gets what it needs from image data, the images should be gotten ridof") What was
# read surely doesn't wait for that: when a mission is over (at the next one's first picture, or at a start) only examples stay
# (Limit-PantheonPanelKeep): of each mode, on each shape of screen and apart for the panel under the small map (2026-12-28),
# one sure look for each fifth of its value, and the newest 20 doubtful; of each boss
# one for each third of its bar, and 10 doubtful. The readings stay in looks.jsonl. The pictures from before that rule, gone
# through by hand, are not touched.
# With 90 MB there nothing more is kept. Clear-PantheonPanelKeep removes the lot. Nothing is sent anywhere.

$script:PanelKeepUtf8 = New-Object System.Text.UTF8Encoding($false)
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking
$script:PanelKeepDays = Get-PantheonPictureDays -Kind 'panel' -Days 3   # no end while its reader is not proven: see "Gone again" above
$script:PanelKeepRuleFrom = [long]1798293600000   # 2026-12-26 14:00 UTC: Limit-PantheonPanelKeep looks at pictures taken from then on
$script:PanelKeepMaxBytes = 90MB   # (2026-12-28: 60 were full of the held pictures, and nothing new came in for screens never seen)
$script:PanelKeepMaxPerMission = 150
$script:PanelKeepMaxBars = 90
$script:PanelKeepSpareBytes = 15MB   # beyond the 90: only for the boss bar's place and for two excavators at once, neither ever seen
$script:PanelKeepTypes = @('MT_DEFENSE', 'MT_MOBILE_DEFENSE', 'MT_EXCAVATE', 'MT_TERRITORY', 'MT_INTERCEPTION', 'MT_RETRIEVAL', 'MT_EVACUATION', 'MT_ARTIFACT', 'MT_ARMAGEDDON', 'MT_VOID_CASCADE', 'MT_CORRUPTION', 'MT_CONVOY_DEFENSE', 'MT_SALVAGE', 'MT_EXTERMINATION')
$script:PanelKeepSlow = @('MT_ASSASSINATION', 'survival', 'netracell', 'sabotage', 'mirrordefense', 'alchemy')   # a mission type, or a mode as the log tells it

function New-PantheonPanelKeep {
    # The keeper's state for one folder; old pictures go at once.
    param([Parameter(Mandatory = $true)][string]$Root)
    [void](Clear-PantheonPanelKeep -Root $Root -OlderThanDays $script:PanelKeepDays)
    [void](Limit-PantheonPanelKeep -Root $Root)
    return @{ root = $Root; mission = [long]0; count = 0; bars = 0; barAt = [long]0; at = [long]0; read = $false; bytes = [long]0 }
}

function Clear-PantheonPanelKeep {
    # Removes the kept pictures older than so many days (0: all of them) and gives how many went. The list keeps the lines
    # whose picture is still there; with none left the folder goes too. Only this keeper's own files.
    param([Parameter(Mandatory = $true)][string]$Root, [double]$OlderThanDays = 0)
    if (-not [IO.Directory]::Exists($Root)) { return 0 }
    $gone = 0; $limit = [DateTimeOffset]::UtcNow.AddDays(-$OlderThanDays).ToUnixTimeMilliseconds()
    foreach ($f in [IO.Directory]::GetFiles($Root, '*.png')) {
        $m = [regex]::Match([IO.Path]::GetFileName($f), '^(\d{13})b?\.png$')
        if ($m.Success -and ($OlderThanDays -le 0 -or [long]$m.Groups[1].Value -lt $limit)) { [IO.File]::Delete($f); $gone++ }
    }
    $list = Join-Path $Root 'looks.jsonl'
    if ([IO.File]::Exists($list)) {
        $keep = @(if ($OlderThanDays -gt 0) { foreach ($l in [IO.File]::ReadAllLines($list)) { $m = [regex]::Match($l, '^\{"at":(\d+)'); if ($m.Success -and [long]$m.Groups[1].Value -ge $limit) { $l } } })
        if ($keep.Count) { [IO.File]::WriteAllLines($list, [string[]]$keep, $script:PanelKeepUtf8) } else { [IO.File]::Delete($list) }
    }
    if (-not [IO.Directory]::GetFileSystemEntries($Root).Length) { [IO.Directory]::Delete($Root) }
    return $gone
}

function Get-PantheonPanelLookItems {
    # The looks of looks.jsonl for Limit-PantheonExamples: which were read surely, and what each is an example of.
    # A panel is sure when a value was settled in this very look, the look read the same number, and it fits those settled in
    # the looks just before and after (same mission, at most 30 s away; a tenth of the way, at least 2, more or less). A value
    # often misread the same way twice (an excavator's power, life support) never makes a look sure.
    # A boss bar is sure when it was found and within 3 points of the value settled on.
    param([string[]]$Lines, [string]$Root, [long]$From = 0)
    # (2026-12-28) Of each shape of screen and of the panel under the small map examples of their own: the game places it otherwise.
    $looks = @(foreach ($l in $Lines) { $o = $null; try { $o = ConvertFrom-Json -InputObject $l } catch { continue }; if ($o -and $null -ne $o.PSObject.Properties['at'] -and [long]$o.at -ge $From) { $o } })
    $near = { param([int]$I, [int]$Step, [string]$Key)
        for ($n = $I + $Step; $n -ge 0 -and $n -lt $looks.Count; $n += $Step) {
            $x = $looks[$n]
            if ([math]::Abs([long]$x.at - [long]$looks[$I].at) -gt 30000 -or [long]$x.mission -ne [long]$looks[$I].mission) { return $null }
            if ($null -ne $x.PSObject.Properties['settled'] -and $null -ne $x.settled.PSObject.Properties[$Key]) { return [double]$x.settled.$Key.value }
        }
        return $null
    }
    for ($i = 0; $i -lt $looks.Count; $i++) {
        $o = $looks[$i]; $done = $false; $part = ''; $place = ''
        if ($null -ne $o.PSObject.Properties['width'] -and [double]$o.height -gt 0) { $place = ' ' + [string][int][math]::Round(10 * [double]$o.width / [double]$o.height) }
        if ($null -ne $o.PSObject.Properties['down'] -and $o.down) { $place += ' under the map' }
        if ($null -ne $o.PSObject.Properties['bar']) {
            $group = 'boss ' + [string]$o.bar.name + $place; $end = 'b.png'
            if ($o.bar.found -and $null -ne $o.bar.settled) { $done = [math]::Abs([double]$o.bar.fill - [double]$o.bar.settled) -le 3; $part = [string][int][math]::Min(2, [math]::Floor([double]$o.bar.fill / 34)) }
        } else {
            $group = [string]$o.type + ' ' + [string]$o.mode + $place; $end = '.png'
            if ($null -ne $o.PSObject.Properties['settled']) {
                $fresh = @($o.settled.PSObject.Properties | Where-Object { [math]::Abs([long]$_.Value.at - [long]$o.at) -le 1000 })
                $done = $fresh.Count -gt 0
                foreach ($p in $fresh) {
                    $v = [double]$p.Value.value; $before = & $near $i -1 $p.Name; $after = & $near $i 1 $p.Name
                    if ($p.Name -match 'Power$|^lifeSupport' -or $null -eq $before -or $null -eq $after -or -not @($o.read | Where-Object { $_ -and $null -ne $_.value -and [double]$_.value -eq $v }).Count) { $done = $false; break }
                    $room = [math]::Max(2.0, 0.1 * [math]::Max($before, $after))
                    if ($v -lt [math]::Min($before, $after) - $room -or $v -gt [math]::Max($before, $after) + $room) { $done = $false; break }
                    if (-not $part) { $part = $p.Name + ' ' + [int][math]::Min(4, [math]::Floor($v / 20)) }
                }
            }
        }
        @{ at = [long]$o.at; kind = "$group $part"; group = $group; done = $done; files = @((Join-Path $Root ([string]$o.at + $end))); mark = '{"at":' + [string]$o.at + ',' }
    }
}

function Limit-PantheonPanelKeep {
    # Only examples stay of the pictures taken since -From. Gives how many files went. A list past 5 MB keeps the lines whose
    # picture is still there and the newest half of the others.
    param([Parameter(Mandatory = $true)][string]$Root, [long]$From = $script:PanelKeepRuleFrom)
    $list = Join-Path $Root 'looks.jsonl'
    if (-not [IO.File]::Exists($list)) { return 0 }
    $items = @(Get-PantheonPanelLookItems -Lines ([IO.File]::ReadAllLines($list)) -Root $Root -From $From)
    $gone = 0
    foreach ($boss in $true, $false) {
        $some = @($items | Where-Object { $_.group.StartsWith('boss ') -eq $boss })
        if ($some.Count) { $gone += (Limit-PantheonExamples -Root $Root -Items $some -Data $list -PerKind 1 -Doubtful $(if ($boss) { 10 } else { 20 })).files }
    }
    if ((New-Object IO.FileInfo $list).Length -gt 5MB) {
        $lines = [IO.File]::ReadAllLines($list); $half = [int]($lines.Count / 2)
        $keep = @(for ($n = 0; $n -lt $lines.Count; $n++) { $m = [regex]::Match($lines[$n], '^\{"at":(\d+)'); if ($n -ge $half -or ($m.Success -and ([IO.File]::Exists((Join-Path $Root ($m.Groups[1].Value + '.png'))) -or [IO.File]::Exists((Join-Path $Root ($m.Groups[1].Value + 'b.png')))))) { $lines[$n] } })
        [void](Save-PantheonPictureData -Path $list -Text (($keep -join "`n") + "`n"))
    }
    return $gone
}

function Get-PantheonPanelKeepPart {
    # Whether a mission's looks are for teaching the readers ("tune") or only for measuring them ("test"; every third one):
    # a whole mission, as looks a few seconds apart are nearly the same picture. By its start, so it is the same every time.
    param([long]$Mission)
    if ([long][math]::Floor($Mission / 1000) % 3 -eq 0) { return 'test' } else { return 'tune' }
}

function Set-PantheonPanelKeepMission {
    # A new mission starts the counts again, and the folder's size is taken anew.
    param($Keep, $Activity)
    if ([long]$Activity.startedAt -eq [long]$Keep.mission) { return }
    $Keep.mission = [long]$Activity.startedAt; $Keep.count = 0; $Keep.bars = 0; $Keep.barAt = [long]0; $Keep.at = [long]0; $Keep.read = $false; $Keep.bytes = [long]0
    [void](Clear-PantheonPanelKeep -Root $Keep.root -OlderThanDays $script:PanelKeepDays)
    [void](Limit-PantheonPanelKeep -Root $Keep.root)
    if ([IO.Directory]::Exists($Keep.root)) { foreach ($f in [IO.Directory]::GetFiles($Keep.root)) { $Keep.bytes += (New-Object IO.FileInfo $f).Length } }
}

function Test-PantheonBossKeepDue {
    # Whether a picture of the boss bar's place is wanted now: an Assassination's boss is up and not away, a second is over.
    param($Keep, $Activity, [long]$NowMs)
    if (-not $Keep -or -not $Activity -or $Activity.kind -ne 'mission' -or $Activity.state -ne 'playing' -or -not $Activity['assassinBoss']) { return $false }
    if ($Activity['assassinBoss']['done'] -or $Activity['assassinBoss']['away']) { return $false }
    Set-PantheonPanelKeepMission -Keep $Keep -Activity $Activity
    return [bool]($Keep.bars -lt $script:PanelKeepMaxBars -and $Keep.bytes -lt ($script:PanelKeepMaxBytes + $script:PanelKeepSpareBytes) -and ($NowMs - [long]$Keep.barAt) -ge 1000)
}

function Save-PantheonBossLook {
    # One look at the boss bar's place, with what the reader made of it (Bar) and the value settled on. Gives the path.
    param($Keep, $Bitmap, $Bar, $Activity, [long]$NowMs)
    $Keep.barAt = $NowMs; $Keep.bars++
    if (-not [IO.Directory]::Exists($Keep.root)) { [void][IO.Directory]::CreateDirectory($Keep.root) }
    $s = $Bitmap.Height / 1080.0; $path = Join-Path $Keep.root "$($NowMs)b.png"
    $left = [Math]::Max(0, [int]($Bitmap.Width / 2 - 360 * $s)); $top = [int](60 * $s)
    $cut = $Bitmap.Clone((New-Object System.Drawing.Rectangle $left, $top, ([Math]::Min($Bitmap.Width - $left, [int](720 * $s))), ([Math]::Min($Bitmap.Height - $top, [int](80 * $s)))), $Bitmap.PixelFormat)
    try { $cut.Save($path, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $cut.Dispose() }
    $b = $Activity['assassinBoss']; $on = $Activity['bossBar']
    $line = [ordered]@{ at = $NowMs; mission = [long]$Keep.mission; part = (Get-PantheonPanelKeepPart -Mission $Keep.mission); type = [string]$Activity['missionType']; mode = 'boss'; width = $Bitmap.Width; height = $Bitmap.Height; left = $left; top = $top
        bar = [ordered]@{ found = [bool]$Bar.Found; fill = $Bar.Fill; colour = [string]$Bar.Colour; shield = $Bar.Shield; name = [string]$b['name']; stage = $b['stage']; cutscene = [bool]$Activity['cinemaOn']; settled = $(if ($on) { $on.fill } else { $null }) } }
    [IO.File]::AppendAllText((Join-Path $Keep.root 'looks.jsonl'), (ConvertTo-Json -InputObject $line -Compress -Depth 5) + "`n", $script:PanelKeepUtf8)
    $Keep.bytes += (New-Object IO.FileInfo $path).Length
    return $path
}

function Test-PantheonPanelKeepDue {
    # Whether a picture of the panel is wanted now: a mission of these types is being played, and the time is up.
    param($Keep, $Activity, [long]$NowMs)
    if (-not $Keep -or -not $Activity -or $Activity.kind -ne 'mission' -or $Activity.state -ne 'playing') { return $false }
    $often = [string]$Activity['missionType'] -in $script:PanelKeepTypes
    if (-not $often -and [string]$Activity['missionType'] -notin $script:PanelKeepSlow -and -not ($Activity['objective'] -and [string]$Activity['objective']['mode'] -in $script:PanelKeepSlow)) { return $false }
    Set-PantheonPanelKeepMission -Keep $Keep -Activity $Activity
    $d = $Activity['objective']['detail']; $two = $d -and [int]$d['deployed'] - [int]$d['digs'] -ge 2
    return [bool]($Keep.count -lt $script:PanelKeepMaxPerMission -and $Keep.bytes -lt ($script:PanelKeepMaxBytes + $(if ($two) { $script:PanelKeepSpareBytes } else { 0 })) -and ($NowMs - [long]$Keep.at) -ge $(if ($Keep.read -or -not $often) { 10000 } else { 3000 }))
}

function Save-PantheonPanelLook {
    # One look: the panel's part of the picture is written, with what was read in it (Tokens) and the values settled on.
    # Gives the picture's path.
    param($Keep, $Bitmap, $Tokens, $Activity, [long]$NowMs)
    $o = $Activity['objective']; $s = $Bitmap.Height / 1080.0; $settled = [ordered]@{}
    if ($o['panel']) { foreach ($k in @($o['panel'].Keys | Sort-Object)) { $settled[$k] = [ordered]@{ value = $o['panel'][$k].value; at = [long]$o['panel'][$k].at } } }
    $Keep.at = $NowMs; $Keep.count++
    $Keep.read = [bool]@($settled.Keys | Where-Object { $_ -in 'cryopodHealth', 'target', 'exodamperA', 'exodamperB', 'excavatorHealth' -and ($NowMs - $settled[$_].at) -le 5000 }).Count
    if (-not [IO.Directory]::Exists($Keep.root)) { [void][IO.Directory]::CreateDirectory($Keep.root) }
    $path = Join-Path $Keep.root "$NowMs.png"; $top = [int](60 * $s)
    $cut = $Bitmap.Clone((New-Object System.Drawing.Rectangle 0, $top, ([Math]::Min($Bitmap.Width, [int](460 * $s))), ([Math]::Min($Bitmap.Height - $top, [int](460 * $s)))), $Bitmap.PixelFormat)
    try { $cut.Save($path, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $cut.Dispose() }
    $line = [ordered]@{ at = $NowMs; mission = [long]$Keep.mission; part = (Get-PantheonPanelKeepPart -Mission $Keep.mission); type = [string]$Activity['missionType']; mode = [string]$o['mode']; width = $Bitmap.Width; height = $Bitmap.Height; top = $top; down = [int]$o['panelDown']
        read = @($Tokens | Where-Object { $_ } | ForEach-Object { [ordered]@{ kind = $_.kind; value = $_.value; of = $_.of; x = $_.x; y = $_.y; hue = $_.hue } }); settled = $settled }
    [IO.File]::AppendAllText((Join-Path $Keep.root 'looks.jsonl'), (ConvertTo-Json -InputObject $line -Compress -Depth 5) + "`n", $script:PanelKeepUtf8)
    $Keep.bytes += (New-Object IO.FileInfo $path).Length
    return $path
}

Export-ModuleMember -Function Get-PantheonPanelKeepPart, New-PantheonPanelKeep, Clear-PantheonPanelKeep, Limit-PantheonPanelKeep, Test-PantheonPanelKeepDue, Save-PantheonPanelLook, Test-PantheonBossKeepDue, Save-PantheonBossLook
