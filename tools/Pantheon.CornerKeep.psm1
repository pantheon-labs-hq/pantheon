# Pantheon.CornerKeep.psm1: keeps a few small pictures of the game's top left corner while the big map is not on the
# screen, so the corner minimap's size and place can be measured on the game as it is today. A development build only:
# the helper loads this from tools\, which is never packed for players (as tools\Pantheon.PanelKeep.psm1).
#
# (2026-12-25, the owner, asked to press F6 for one: "Can't you do that?") The minimap's figures (PantheonTrailMini.cs) come
# from one picture of 2022, and no later one shows it.
# What is kept, in <data folder>\dev-logwatch\corner\:
#   <ms>-<away, near or x_y_size>.png   the window's left top corner, 480 by 300 (at 1080 rows). In the name: nothing found
#                                 there (away) or something like the arrow (near), or the followed arrow's place in the
#                                 window and the size the reader took it for (in hundredths)
# Never the whole window. The trail's reader calls this with a picture it has taken already: nothing more is asked of the
# game, nothing is pressed.
# When: only while the trail reads a mission. With a minimap followed or without, one every 15 seconds at most and 4 a mission.
# (2026-12-26) The first 40 showed no minimap: they were taken as soon as the big map was gone, which is mostly the landing,
# the way out and the end screen. A picture with nothing followed is now kept in two cases only: something like the arrow
# was just seen in the corner; or the big map was followed on this level, is gone for 8 seconds, and comes back on the same
# level. Until it is back the picture is held in memory (one, the first), and dropped when the level or the mission ends.
# How many (2026-12-26, the owner: "whenever pantheon gets what it needs from image data, the images should be gotten ridof"):
# 3 of each size of the minimap, 12 in all. Those without a followed minimap are only there to show whether the reader
# misses one: 6 at most, and once two pictures with one are kept they all go at once and no more are taken. So 18 in all.
# Pictures named <ms>-none.png, taken at the old moments, go when the helper starts.
# Gone again: by age on hold, never for now (it was 3 days; 2026-12-25, the owner: no screen reading may get worse): the
# pictures stay until this reader gives the same results on them before and after, and is proven in play (the list of proven
# readers in helper\Pantheon.PictureData.psm1). Then: 3 again.
# With the folder full nothing more is kept. Clear-PantheonCornerKeep removes the lot. Nothing is sent anywhere.

Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking
$script:CornerKeepDays = Get-PantheonPictureDays -Kind 'corner' -Days 3   # no end while its reader is not proven: see "Gone again" above
$script:CornerKeepMax = 12          # with a minimap followed
$script:CornerKeepPerSize = 3       # of them of one size
$script:CornerKeepMaxWithout = 6    # without one
$script:CornerKeepEnough = 2        # so many with one: those without are not needed any more
$script:CornerKeepPerKind = 4
$script:CornerKeepGoneMs = 8000   # the big map gone for so long: longer than a flash or a short cutscene
$script:CornerKeepGapMs = 15000

function New-PantheonCornerKeep {
    # The keeper's state for one folder; old pictures go at once.
    param([Parameter(Mandatory = $true)][string]$Root)
    [void](Clear-PantheonCornerKeep -Root $Root -OlderThanDays $script:CornerKeepDays)
    if ([IO.Directory]::Exists($Root)) { foreach ($f in [IO.Directory]::GetFiles($Root, '*-none.png')) { if ([IO.Path]::GetFileName($f) -match '^\d{13}-none\.png$') { [IO.File]::Delete($f) } } }
    return @{ root = $Root; mission = ''; count = @{}; at = @{}; held = $null; heldAt = 0L }
}

function Clear-PantheonCornerKeep {
    # Removes the kept pictures older than so many days (0: all of them) and gives how many went; with none left the
    # folder goes too. Only this keeper's own files.
    param([Parameter(Mandatory = $true)][string]$Root, [double]$OlderThanDays = 0)
    if (-not [IO.Directory]::Exists($Root)) { return 0 }
    $gone = 0; $limit = [DateTimeOffset]::UtcNow.AddDays(-$OlderThanDays).ToUnixTimeMilliseconds()
    foreach ($f in [IO.Directory]::GetFiles($Root, '*.png')) {
        $m = [regex]::Match([IO.Path]::GetFileName($f), '^(\d{13})-(?:none|away|near|\d+_\d+_\d+)\.png$')
        if ($m.Success -and ($OlderThanDays -le 0 -or [long]$m.Groups[1].Value -lt $limit)) { [IO.File]::Delete($f); $gone++ }
    }
    if (-not [IO.Directory]::GetFileSystemEntries($Root).Length) { [IO.Directory]::Delete($Root) }
    return $gone
}

function Test-PantheonCornerKeepDue {
    # Whether a picture of the corner is wanted now, in this mission (its key). Found: the reader
    # follows a minimap there. Near: something like its arrow was just seen there. MapAt: when the big map was last followed
    # on this level (0: not yet).
    param($Keep, [string]$Mission, [bool]$Found, [long]$NowMs, [bool]$Near, [long]$MapAt)
    if (-not $Keep) { return $false }
    if ($Keep.mission -ne $Mission) { $Keep.mission = $Mission; $Keep.count = @{}; $Keep.at = @{}; Clear-PantheonHeldCorner -Keep $Keep }
    if (-not $Found -and -not $Near -and ($Keep.held -or $MapAt -le 0 -or $NowMs - $MapAt -lt $script:CornerKeepGoneMs)) { return $false }
    return [bool]([int]$Keep.count[$Found] -lt $script:CornerKeepPerKind -and $NowMs - [long]$Keep.at[$Found] -ge $script:CornerKeepGapMs)
}

function Set-PantheonHeldCorner {
    # Holds a copy of this picture until the big map is back (Save-PantheonHeldCorner) or the level ends.
    param($Keep, $Bitmap, [long]$NowMs)
    Clear-PantheonHeldCorner -Keep $Keep
    $Keep.held = New-Object System.Drawing.Bitmap($Bitmap); $Keep.heldAt = $NowMs
}

function Clear-PantheonHeldCorner {
    # Drops the held picture, if there is one.
    param($Keep)
    if ($Keep -and $Keep.held) { $Keep.held.Dispose(); $Keep.held = $null; $Keep.heldAt = 0L }
}

function Save-PantheonHeldCorner {
    # The big map is back on the same level: writes the held picture. Gives its path, or nothing.
    param($Keep)
    if (-not $Keep -or -not $Keep.held) { return }
    try { Save-PantheonCornerLook -Keep $Keep -Bitmap $Keep.held -NowMs $Keep.heldAt -Away } finally { Clear-PantheonHeldCorner -Keep $Keep }
}

function Get-PantheonCornerKeepArea {
    # The corner that is kept, for a window of so many rows.
    param([int]$Height)
    $s = $Height / 1080.0
    return (New-Object System.Drawing.Rectangle 0, 0, ([int](480 * $s)), ([int](300 * $s)))
}

function Save-PantheonCornerLook {
    # Writes one picture of the corner. Spot: the minimap's arrow as the reader follows it (X, Y, K), or $null: something
    # like it was seen, or with -Away nothing was. Gives its path, or nothing when enough like it are kept.
    param($Keep, $Bitmap, $Spot, [long]$NowMs, [switch]$Away)
    $found = [bool]$Spot; $Keep.at[$found] = $NowMs; $Keep.count[$found] = 1 + [int]$Keep.count[$found]
    [void](Clear-PantheonCornerKeep -Root $Keep.root -OlderThanDays $script:CornerKeepDays)
    if (-not [IO.Directory]::Exists($Keep.root)) { [void][IO.Directory]::CreateDirectory($Keep.root) }
    $with = New-Object System.Collections.Generic.List[int]; $without = New-Object System.Collections.Generic.List[string]
    foreach ($f in [IO.Directory]::GetFiles($Keep.root, '*.png')) {
        $n = [IO.Path]::GetFileName($f)
        if ($n -match '^\d{13}-\d+_\d+_(\d+)\.png$') { $with.Add([int]$Matches[1]) } elseif ($n -match '^\d{13}-(?:none|away|near)\.png$') { $without.Add($f) }
    }
    if ($Spot) {
        # The same size: within 0.05, about what the reader's own reading of it wavers by.
        $size = [int](100 * $Spot.K); $same = 0; foreach ($w in $with) { if ([math]::Abs($w - $size) -le 5) { $same++ } }
        if ($with.Count -ge $script:CornerKeepMax -or $same -ge $script:CornerKeepPerSize) { return }
        $what = '{0}_{1}_{2}' -f [int]$Spot.X, [int]$Spot.Y, $size
    } else {
        if ($with.Count -ge $script:CornerKeepEnough -or $without.Count -ge $script:CornerKeepMaxWithout) { return }
        $what = $(if ($Away) { 'away' } else { 'near' })
    }
    $path = Join-Path $Keep.root "$NowMs-$what.png"
    $Bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    if ($Spot -and $with.Count + 1 -ge $script:CornerKeepEnough) { foreach ($f in $without) { [IO.File]::Delete($f) } }
    return $path
}

Export-ModuleMember -Function New-PantheonCornerKeep, Clear-PantheonCornerKeep, Test-PantheonCornerKeepDue, Get-PantheonCornerKeepArea, Save-PantheonCornerLook, Set-PantheonHeldCorner, Clear-PantheonHeldCorner, Save-PantheonHeldCorner
