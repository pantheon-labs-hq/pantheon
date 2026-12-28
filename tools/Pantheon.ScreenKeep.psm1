# Pantheon.ScreenKeep.psm1: keeps a few small pictures for three screen readers that were never measured on real play: the
# squad's reactant counts in a Void Fissure, the 1999 calendar on the ship's computer, and the Joker code in a Spy vault on
# Fornax. A development build only: the helper loads this from tools\, which is never packed for players.
#
# (2026-12-26, the owner, of every use of the screen reader: "get them to 10/10, 100%. For the used and the ones not
# properly measured.") No picture of the calendar or the code existed, and those of the counts were the ones they were taught from.
# What is kept, in <data folder>\dev-logwatch\screens\ (the time and what the reader made of it are in the name):
#   <ms>-reactant-<counts, top to bottom, x when not read>.png   the narrow strip of the counts (56 by 280 at 1080 rows),
#                                 not the names beside it
#   <ms>-calendar-<found or none>.png    the middle of the window, while the log says the calendar is open
#   <ms>-calmiss-<why>.png       the same, when a day with prizes got no counts (day<n>_tiles<0 or 1>) or the calendar was lost
#   <ms>-code-<score>_<numbers>.png      the code as it was found and cut out
#   <ms>-codemiss-<score>_<numbers>.png  the same when a symbol was not told (0): kinds of their own, so that codes read in
#                                 full never take their place
#   <ms>-vault-<consoles told, left to right>_<code>.png   the window in a vault whose code is known, without its
#                                 edges (the squad's names and the chat stand there)
#   <ms>-vaultmiss-0_<code>.png  the same while no console is told
#   <ms>-nocode-0.png             the middle of the window while the vault's chime rang and no code was found
# Each is cut from a picture the reader has taken already: nothing more is asked of the game, nothing is pressed.
# How many: the limits below, for each kind; with one full nothing more of it is kept, so the first ones stay as a fair
# test. Gone again: by age, once the kind's reader is proven (helper\Pantheon.PictureData.psm1); until then they stay.
# Clear-PantheonScreenKeep removes the lot. Nothing is sent anywhere.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking
# most: of one kind in all; each: of one kind in one mission (or one opening of the calendar); gap: ms between two.
$script:ScreenKeepKinds = @{
    'reactant' = @{ most = 24; each = 4; gap = 45000 }
    'calendar' = @{ most = 4; each = 2; gap = 10000 }
    'calmiss' = @{ most = 6; each = 3; gap = 4000 }
    'code' = @{ most = 20; each = 3; gap = 3000 }
    'codemiss' = @{ most = 20; each = 6; gap = 800 }
    'vault' = @{ most = 16; each = 4; gap = 5000 }
    'vaultmiss' = @{ most = 16; each = 4; gap = 7000 }
    'nocode' = @{ most = 10; each = 3; gap = 5000 }
}
$script:ScreenKeepDays = 3

function New-PantheonScreenKeep {
    # The keeper's state for one folder; pictures of a proven reader go at once.
    param([Parameter(Mandatory = $true)][string]$Root)
    foreach ($k in $script:ScreenKeepKinds.Keys) { [void](Clear-PantheonScreenKeep -Root $Root -Kind $k -OlderThanDays (Get-PantheonPictureDays -Kind $k -Days $script:ScreenKeepDays)) }
    return @{ root = $Root; at = @{}; count = @{}; full = @{} }
}

function Clear-PantheonScreenKeep {
    # Removes the kept pictures (of one kind, or of all) older than so many days (0: all) and gives how many went; with
    # none left the folder goes too. Only this keeper's own files.
    param([Parameter(Mandatory = $true)][string]$Root, [string]$Kind = '', [double]$OlderThanDays = 0)
    if (-not [IO.Directory]::Exists($Root)) { return 0 }
    $gone = 0; $limit = [DateTimeOffset]::UtcNow.AddDays(-$OlderThanDays).ToUnixTimeMilliseconds()
    foreach ($f in [IO.Directory]::GetFiles($Root, '*.png')) {
        $m = [regex]::Match([IO.Path]::GetFileName($f), '^(\d{13})-(reactant|calendar|calmiss|code|codemiss|nocode|vault|vaultmiss)-[\w.]+\.png$')
        if ($m.Success -and (-not $Kind -or $m.Groups[2].Value -eq $Kind) -and ($OlderThanDays -le 0 -or [long]$m.Groups[1].Value -lt $limit)) { [IO.File]::Delete($f); $gone++ }
    }
    if (-not [IO.Directory]::GetFileSystemEntries($Root).Length) { [IO.Directory]::Delete($Root) }
    return $gone
}

function Test-PantheonScreenKeepDue {
    # Whether a picture of this kind is wanted now. Mission: the mission's (or the calendar visit's) key.
    param($Keep, [string]$Kind, [string]$Mission, [long]$NowMs)
    if (-not $Keep -or -not $script:ScreenKeepKinds.ContainsKey($Kind) -or $Keep.full[$Kind]) { return $false }
    $k = $script:ScreenKeepKinds[$Kind]
    return [int]$Keep.count["$Kind|$Mission"] -lt $k.each -and $NowMs - [long]$Keep.at[$Kind] -ge $k.gap
}

function Get-PantheonScreenKeepArea {
    # What is cut out of a window's picture for a kind.
    param([string]$Kind, [int]$Width, [int]$Height)
    $s = $Height / 1080.0
    if ($Kind -eq 'reactant') { return (New-Object System.Drawing.Rectangle ([int]($Width - 268 * $s)), ([int](175 * $s)), ([int](56 * $s)), ([int](280 * $s))) }
    if ($Kind -like 'vault*') { return (New-Object System.Drawing.Rectangle ([int]($Width * 0.14)), ([int]($Height * 0.1)), ([int]($Width * 0.72)), ([int]($Height * 0.8))) }
    if ($Kind -eq 'nocode') { return (New-Object System.Drawing.Rectangle ([int]($Width * 0.2)), ([int]($Height * 0.2)), ([int]($Width * 0.6)), ([int]($Height * 0.6))) }
    return (New-Object System.Drawing.Rectangle 0, 0, $Width, $Height)
}

function Save-PantheonScreenLook {
    # Writes one picture. Area: the part of the bitmap (Get-PantheonScreenKeepArea). Said: what the reader made of it.
    # Gives its path, or nothing when enough of its kind are kept.
    param($Keep, [string]$Kind, [string]$Mission, $Bitmap, $Area, [string]$Said, [long]$NowMs)
    $Keep.at[$Kind] = $NowMs; $Keep.count["$Kind|$Mission"] = 1 + [int]$Keep.count["$Kind|$Mission"]
    if (-not [IO.Directory]::Exists($Keep.root)) { [void][IO.Directory]::CreateDirectory($Keep.root) }
    if ([IO.Directory]::GetFiles($Keep.root, "*-$Kind-*.png").Length -ge $script:ScreenKeepKinds[$Kind].most) { $Keep.full[$Kind] = $true; return }
    $name = '{0}-{1}-{2}.png' -f $NowMs, $Kind, ($Said -replace '[^0-9A-Za-z_.]', 'x')
    $path = Join-Path $Keep.root $name
    # (A picture made in memory is saved as PNG without being told.)
    $part = $Bitmap.Clone($Area, $Bitmap.PixelFormat)
    try { $part.Save($path) } finally { $part.Dispose() }
    return $path
}

Export-ModuleMember -Function New-PantheonScreenKeep, Clear-PantheonScreenKeep, Test-PantheonScreenKeepDue, Get-PantheonScreenKeepArea, Save-PantheonScreenLook
