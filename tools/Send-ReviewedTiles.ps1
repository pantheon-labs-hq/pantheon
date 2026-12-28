# Sends the rooms the owner reviewed (2026-12-27) to the branch "tiles" of Pantheon's public repository, as reviewed.json.
# The next weekly run (tools/Publish-Tiles.ps1) puts them in the common set, for every player. Only for a development copy.
#
# What proves that a review is the owner's: only someone who may write to that repository can push there. This uses the
# sign-in Git keeps on this PC; without one it fails, and nothing here asks for, holds or prints a password. Git runs
# without a window (Invoke-PantheonDevGit). The button for it is on Daedalus > Correct tiles (/api/tiles/fix, "send").
# What it sends: from tiles\share-ready.json (-File), only the tiles marked "reviewed": 1 and the pieces found wrong
# ("retired"), each with its known fields alone: outline, walls, doors, set, name, scale and how good the reading is.
# (2026-12-28) And the owner's word on what happens in a room (its tags with "by": yes or no), of any tile: a tile not reviewed
# for its borders goes in "tagged", which lays those tags on the room and changes nothing else of it.
# What it refuses: a tile out of shape, and a list with less than half the reviewed rooms sent before (a new PC, a lost
# library), unless -Force. It changes nothing on this PC. Returns { sent; tagged; retired; same }, or throws with a plain reason.
# -Count: only says what it would send, { sent; tagged; retired }, and asks nobody.
param([string]$File = '', [string]$Repo = 'https://github.com/pantheon-labs-hq/pantheon.git', [switch]$Force, [switch]$Count)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
if (-not $File) { $File = Join-Path $(if ($env:PANTHEON_HOME) { $env:PANTHEON_HOME } else { Join-Path $env:LOCALAPPDATA 'Pantheon' }) 'tiles\share-ready.json' }
if ($Count -and -not (Test-Path -LiteralPath $File)) { return [pscustomobject]@{ sent = 0; tagged = 0; retired = 0 } }
if (-not (Test-Path -LiteralPath $File)) { throw 'There are no finished tiles on this PC yet.' }
$all = [IO.File]::ReadAllText($File, $utf8) | ConvertFrom-Json
$ints = { param($V) '[' + ((@($V) | ForEach-Object { if ($_ -isnot [int] -and $_ -isnot [long]) { throw 'A reviewed tile is out of shape, so nothing was sent.' }; [string]$_ }) -join ',') + ']' }
$lists = { param($V) '[' + ((@($V) | Where-Object { $null -ne $_ } | ForEach-Object { & $ints $_ }) -join ',') + ']' }
$setName = '^[A-Za-z][A-Za-z0-9]{0,19}_[A-Za-z][A-Za-z0-9]{0,39}$'
$sets = @(); $tagged = @(); $tags = 0; $sent = 0; $retired = @()
$words = {
    # What the owner said of a tile's tags, as ',"tags":[...]', or ''. No counts: how many missions they played is nobody's business.
    param($T)
    if (-not $T.PSObject.Properties['tags']) { return '' }
    $l = @(foreach ($g in @($T.tags)) {
        # gone: spots the owner called wrong, also on a tag they said nothing else of. Of the spots only those the owner set or
        # confirmed go (in 0 missions): a yes to a tag says nothing of a spot that missions alone found.
        if (-not $g) { continue }; $by = $(if ($g.PSObject.Properties['by'] -and @('yes', 'no') -ccontains [string]$g.by) { [string]$g.by } else { '' })
        $gone = $(if ($g.PSObject.Properties['gone']) { @($g.gone | Where-Object { $null -ne $_ } | ForEach-Object { '[' + [int]$_[0] + ',' + [int]$_[1] + ']' }) } else { @() }); if (-not $by -and -not @($gone).Count) { continue }
        $spots = $(if ($by -ceq 'yes' -and $g.PSObject.Properties['spots']) { @($g.spots | Where-Object { $null -ne $_ -and [int]$_[2] -eq 0 } | ForEach-Object { '[' + [int]$_[0] + ',' + [int]$_[1] + ',0]' }) } else { @() })
        $m = $(if ($g.PSObject.Properties['mission']) { [string]$g.mission } else { '' }); $b = $(if ($g.PSObject.Properties['label']) { [string]$g.label } else { '' })
        if ([string]$g.kind -cnotmatch '^[a-z][a-z-]{0,31}$' -or $m -cnotmatch '^(MT_[A-Z_]{1,40})?$' -or $b -cnotmatch '^[A-Za-z0-9]{0,8}$') { throw 'A tag of a tile is out of shape, so nothing was sent.' }
        '{"kind":"' + $g.kind + '"' + $(if ($m) { ',"mission":"' + $m + '"' }) + $(if ($b) { ',"label":"' + $b + '"' }) + $(if ($by -and -not $g.PSObject.Properties['spots'] -and $g.PSObject.Properties['at'] -and @($g.at).Count -eq 2) { ',"at":' + (& $ints $g.at) }) + $(if (@($spots).Count) { ',"spots":[' + ($spots -join ',') + ']' }) + $(if (@($gone).Count) { ',"gone":[' + ($gone -join ',') + ']' }) + $(if ($by) { ',"by":"' + $by + '"' }) + '}'
    })
    if ($l.Count) { return ',"tags":[' + ($l -join ',') + ']' }
    return ''
}
foreach ($p in $all.sets.PSObject.Properties) {
    if ($p.Name -cnotmatch $setName) { continue }
    $loose = @(); $tiles = @(foreach ($t in @($p.Value)) {
        if (-not $t) { continue }; $said = & $words $t; $right = [bool]($t.PSObject.Properties['reviewed'] -and [int]$t.reviewed -eq 1); if (-not $right -and -not $said) { continue }
        if ([string]$t.ref -notmatch '^[A-Za-z0-9_-]{12}$' -or [string]$t.name -notmatch '^([A-Za-z][A-Za-z0-9_]{0,79}(/[A-Za-z][A-Za-z0-9_]{0,79})?)?$') { throw 'A reviewed tile is out of shape, so nothing was sent.' }
        $text = '{"ref":"' + $t.ref + '","name":"' + $t.name + '"' + $(if ($right) { ',"reviewed":1' }) + ',"scale":' + [int]$t.scale + ',"q":' + [int]$t.q + ',"full":' + [int]$t.full + ',"outline":' + (& $ints $t.outline) + ',"walls":' + (& $lists $t.walls) + ',"doors":' + (& $lists $t.doors) + $said + '}'
        if ($right) { $text } else { $loose += $text }
    })
    if ($tiles.Count) { $sent += $tiles.Count; $sets += '"' + $p.Name + "`":[`n" + ($tiles -join ",`n") + ']' }
    if ($loose.Count) { $tags += $loose.Count; $tagged += '"' + $p.Name + "`":[`n" + ($loose -join ",`n") + ']' }
}
if ($all.PSObject.Properties['retired']) { $retired = @(foreach ($t in @($all.retired)) { if ($t -and [string]$t.set -cmatch $setName) { '{"set":"' + $t.set + '","scale":' + [int]$t.scale + ',"outline":' + (& $ints $t.outline) + ',"walls":' + (& $lists $t.walls) + '}' } }) }
if ($Count) { return [pscustomobject]@{ sent = $sent; tagged = $tags; retired = $retired.Count } }
if (-not $sent -and -not $tags -and -not $retired.Count) { throw 'No tile has been reviewed yet.' }
$text = "{`"sets`":{`n" + ($sets -join ",`n") + "},`n" + $(if ($tags) { "`"tagged`":{`n" + ($tagged -join ",`n") + "},`n" }) + "`"retired`":[" + ($retired -join ",`n") + "]}`n"

if ($Repo -match '["\s]') { throw 'The address of the repository is out of shape.' }
Import-Module (Join-Path $PSScriptRoot 'Pantheon.DevUpdate.psm1') -DisableNameChecking -Scope Local
$work = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-tiles-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory -Path $work)
$git = {
    param([string]$With, [string]$Reason)
    try { $code = (Invoke-PantheonDevGit -RepoRoot $work -Arguments $With -WaitMs 120000).code } catch { $code = -1 }
    if ($code -ne 0 -and $Reason) { throw $Reason }
    return ($code -eq 0)
}
try {
    [void](& $git 'init -q' 'Git is needed to send tiles, and it could not be started.')
    [void](& $git "remote add origin `"$Repo`"" 'Git could not be set up.')
    if (& $git 'ls-remote --exit-code origin refs/heads/tiles' '') {
        [void](& $git 'fetch -q --depth 1 origin tiles' 'GitHub could not be reached. Nothing was sent.'); [void](& $git 'checkout -q -B tiles FETCH_HEAD' 'The map tiles could not be fetched.')
    } else {
        [void](& $git 'ls-remote origin HEAD' 'GitHub could not be reached. Nothing was sent.'); [void](& $git 'checkout -q --orphan tiles' 'Git could not be set up.')
    }
    $to = Join-Path $work 'reviewed.json'; $before = 0
    if (Test-Path -LiteralPath $to) {
        $old = [IO.File]::ReadAllText($to, $utf8); if ($old.Replace("`r`n", "`n") -ceq $text) { return [pscustomobject]@{ sent = $sent; tagged = $tags; retired = $retired.Count; same = $true } }
        foreach ($p in ($old | ConvertFrom-Json).sets.PSObject.Properties) { $before += @($p.Value).Count }
    }
    if (-not $Force -and $sent -lt $before / 2) { throw "This PC has $sent reviewed rooms, and $before were sent before. Sending these would drop the others, so nothing was sent." }
    [IO.File]::WriteAllText($to, $text, $utf8)
    [void](& $git 'add reviewed.json' 'Git could not take the file.')
    [void](& $git "-c user.name=Pantheon -c user.email=pantheon@users.noreply.github.com -c commit.gpgsign=false commit -q -m `"Reviewed map tiles: $sent rooms`"" 'Git could not take the file.')
    [void](& $git 'push -q origin tiles' 'GitHub did not take the tiles. Git on this PC must be signed in to an account that may change the repository.')
    return [pscustomobject]@{ sent = $sent; tagged = $tags; retired = $retired.Count; same = $false }
} finally { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue }
