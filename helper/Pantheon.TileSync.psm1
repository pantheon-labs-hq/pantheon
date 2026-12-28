# Pantheon helper: the common map tiles (2026-12-27; the owner: "I want the map tiles to be something that syncs independently
# from pantheon updates, but I want the latest map tiles to also be shipped with the pantheon download"). Rooms of the
# game's levels as many players' maps agree on them, shown on the tiles page beside the player's own.
#
# Where they are: every download carries a set (app\data\tiles), and a newer one goes to tiles\common. Both hold index.json,
#   { "v": 1, "number": 7, "at": <ms>, "sets": { "Lua_Orokin": { "sha256": "...", "bytes": 1234, "tiles": 5 } } }
# and a file for each set of it, <set>-<the first 16 of its sha256>.json (PantheonTileCommon.cs says its shape). The index
# with the higher number counts; its files may lie in either folder.
# What it fetches: once a day at most, with Warframe closed, the index from the branch "tiles" of Pantheon's public
# repository, over https, and then only the files this PC lacks. It sends nothing but those plain requests.
# What it refuses: a file whose checksum isn't the index's, one with anything out of shape in it, more than the limits below,
# and an index with a lower number. Then what was there stays in use. (A set is taken back by publishing the older rooms
# under a new number.) There is no signature: the files come from the same place as Pantheon itself, and hold only the
# lines of rooms, in whole numbers.
# What it keeps: tiles\common (the fetched set; look.json, when it looked and what went wrong; mine.txt, which of these rooms
# the player has mapped already; page.json, the others as the page shows them; tags.json, what is known of what happens in the
# mapped ones, by the player's own tiles). A new set replaces the old one.
Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')

$script:TileSyncSource = 'https://raw.githubusercontent.com/pantheon-labs-hq/pantheon/tiles/'
$script:TileSyncDay = [long]86400000
$script:TileSyncAgain = [long]21600000   # after a look that failed: 6 hours
$script:TileSyncIndexBytes = 65536
$script:TileSyncSetBytes = 2097152
$script:TileSyncAllBytes = 20971520
$script:TileSyncSets = 100
$script:TileSyncUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:TileSyncRead = $null   # @{ key; sets }: the files last read (Read-PantheonTileSyncSets)

function Get-PantheonTileSyncFolder { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'tiles') 'common') }
function Get-PantheonTileSyncShipped { if ($env:PANTHEON_TEST -and $env:PANTHEON_TILES_SHIPPED) { return $env:PANTHEON_TILES_SHIPPED }; return (Join-Path (Split-Path $PSScriptRoot) 'app/data/tiles') }
function Get-PantheonTileSyncSum {
    param([byte[]]$Bytes)
    $h = [System.Security.Cryptography.SHA256]::Create(); try { return (($h.ComputeHash($Bytes) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $h.Dispose() }
}
function Get-PantheonTileSyncName { param([string]$Set, [string]$Sum) return ($Set + '-' + $Sum.Substring(0, 16) + '.json') }

function ConvertFrom-PantheonTileIndex {
    # An index's text as @{ number; at; text; sets = [ordered]@{ <set> = @{ sha256; bytes; tiles } } }, or $null when
    # anything in it is out of shape or over the limits.
    param([string]$Text)
    try {
        if ($Text.Length -gt $script:TileSyncIndexBytes) { return $null }
        $o = $Text | ConvertFrom-Json
        foreach ($n in 'v', 'number', 'at') { if ($o.$n -isnot [int] -and $o.$n -isnot [long]) { return $null } }
        if ($o.v -ne 1 -or $o.number -lt 0 -or $o.number -gt 100000 -or $o.at -lt 0) { return $null }
        $sets = [ordered]@{}; $all = [long]0
        foreach ($p in $o.sets.PSObject.Properties) {
            if ($p.Name -cnotmatch '^[A-Za-z][A-Za-z0-9_]{0,59}$' -or [string]$p.Value.sha256 -cnotmatch '^[0-9a-f]{64}$') { return $null }
            foreach ($n in 'bytes', 'tiles') { if ($p.Value.$n -isnot [int] -and $p.Value.$n -isnot [long]) { return $null } }
            if ($p.Value.bytes -lt 1 -or $p.Value.bytes -gt $script:TileSyncSetBytes -or $p.Value.tiles -lt 0) { return $null }
            $sets[$p.Name] = @{ sha256 = [string]$p.Value.sha256; bytes = [long]$p.Value.bytes; tiles = [int]$p.Value.tiles }; $all += $p.Value.bytes
        }
        if ($sets.Count -gt $script:TileSyncSets -or $all -gt $script:TileSyncAllBytes) { return $null }
        return @{ number = [int]$o.number; at = [long]$o.at; text = $Text; sets = $sets }
    } catch { return $null }
}
function Get-PantheonTileSyncIndexes {
    # The usable indexes on this PC, the higher number first. (Its files are checked when they are read.)
    param($Settings)
    $found = @(foreach ($d in (Get-PantheonTileSyncFolder -Settings $Settings), (Get-PantheonTileSyncShipped)) {
        $f = Join-Path $d 'index.json'; if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { continue }
        try { $i = ConvertFrom-PantheonTileIndex -Text ([System.IO.File]::ReadAllText($f, $script:TileSyncUtf8)) } catch { $i = $null }
        if ($i) { $i.folder = $d; $i }
    })
    if ($found.Count -eq 2 -and $found[1].number -gt $found[0].number) { return @($found[1], $found[0]) }
    return $found
}
function Read-PantheonTileSyncFile {
    # One set's file from either folder, as [Pantheon.CommonSet]; $null when neither has it whole.
    param($Settings, [string]$Set, $Entry)
    $name = Get-PantheonTileSyncName -Set $Set -Sum $Entry.sha256
    foreach ($d in (Get-PantheonTileSyncFolder -Settings $Settings), (Get-PantheonTileSyncShipped)) {
        $f = Join-Path $d $name; if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { continue }
        try {
            $b = [System.IO.File]::ReadAllBytes($f); if ($b.Length -ne $Entry.bytes -or (Get-PantheonTileSyncSum -Bytes $b) -cne $Entry.sha256) { continue }
            $s = [Pantheon.TileCommon]::Read($script:TileSyncUtf8.GetString($b)); if ($s -and $s.Name -ceq $Set) { return $s }
        } catch { }
    }
    return $null
}
function Read-PantheonTileSyncSets {
    # The common tiles in use: @{ number; at; sets (a list of [Pantheon.CommonSet]) } of the newest index all of whose files
    # are whole; number 0 and no sets when there is none. (The caller has the tile classes compiled.)
    param($Settings)
    foreach ($i in @(Get-PantheonTileSyncIndexes -Settings $Settings)) {
        if ($script:TileSyncRead -and $script:TileSyncRead.key -ceq $i.text) { return $script:TileSyncRead }
        $sets = @(); $whole = $true; if ($i.sets.Count) { $sets = New-Object 'System.Collections.Generic.List[Pantheon.CommonSet]' }
        foreach ($n in $i.sets.Keys) { $s = Read-PantheonTileSyncFile -Settings $Settings -Set $n -Entry $i.sets[$n]; if (-not $s) { $whole = $false; break }; $sets.Add($s) }
        if ($whole) { $script:TileSyncRead = @{ key = $i.text; number = $i.number; at = $i.at; sets = $sets }; return $script:TileSyncRead }
    }
    return @{ key = ''; number = 0; at = [long]0; sets = @() }
}

function Write-PantheonTileSyncFile {
    # A file of tiles\common, whole or not at all: written beside its place, then put there.
    param($Settings, [string]$Name, [byte[]]$Bytes)
    $d = Get-PantheonTileSyncFolder -Settings $Settings; if (-not (Test-Path -LiteralPath $d)) { [void](New-Item -ItemType Directory -Path $d) }
    $f = Join-Path $d $Name; [System.IO.File]::WriteAllBytes($f + '.new', $Bytes)
    if ([System.IO.File]::Exists($f)) { [System.IO.File]::Replace($f + '.new', $f, [NullString]::Value) } else { [System.IO.File]::Move($f + '.new', $f) }
}
function Read-PantheonTileSyncLook {
    # look.json as @{ checkedAt; nextAt; problem }.
    param($Settings)
    $o = @{ checkedAt = [long]0; nextAt = [long]0; problem = '' }; $f = Join-Path (Get-PantheonTileSyncFolder -Settings $Settings) 'look.json'
    if (Test-Path -LiteralPath $f) { try { $r = [System.IO.File]::ReadAllText($f, $script:TileSyncUtf8) | ConvertFrom-Json; $o.checkedAt = [long]$r.checkedAt; $o.nextAt = [long]$r.nextAt; $o.problem = [string]$r.problem } catch { } }
    return $o
}

function Get-PantheonTileSyncBytes {
    # A file of the published set. $null when it isn't there (404). From a folder in tests.
    param([string]$Name, [int]$MaxBytes)
    $from = $(if ($env:PANTHEON_TEST) { [string]$env:PANTHEON_TILES_SOURCE } else { $script:TileSyncSource })
    if ($from -notmatch '^https?://') { $f = Join-Path $from $Name; if (-not (Test-Path -LiteralPath $f)) { return $null }; $b = [System.IO.File]::ReadAllBytes($f); if ($b.Length -gt $MaxBytes) { throw 'The answer is too large' }; return , $b }
    try { return , (Invoke-PantheonWebRead -Uri ($from + $Name) -UserAgent 'Pantheon' -TimeoutSec 20 -MaxBytes $MaxBytes).RawContentStream.ToArray() }
    catch { $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch { }; if ($code -eq 404) { return $null }; throw }
}
function Update-PantheonTileSyncSet {
    # Looks for a newer set and takes it: the files this PC lacks first, the index last, so a look cut short changes nothing.
    # Returns 'new', 'same', 'none' (nothing is published yet), 'stopped' or 'classes' (Invoke-PantheonTileSync). Throws when it failed.
    param($Settings, [scriptblock]$Stop)
    $raw = Get-PantheonTileSyncBytes -Name 'index.json' -MaxBytes $script:TileSyncIndexBytes
    if ($null -eq $raw) { return 'none' }
    $index = ConvertFrom-PantheonTileIndex -Text ($script:TileSyncUtf8.GetString($raw)); if (-not $index) { throw 'the list of map tiles could not be read' }
    if ($index.sets.Count -and -not ('Pantheon.TileCommon' -as [type])) { return 'classes' }
    # (against what is in use, not what an index file claims: a set with a damaged file is fetched again)
    $now = Read-PantheonTileSyncSets -Settings $Settings
    if ($index.number -le $now.number) { return 'same' }
    foreach ($n in $index.sets.Keys) {
        if (& $Stop) { return 'stopped' }
        $e = $index.sets[$n]; if (Read-PantheonTileSyncFile -Settings $Settings -Set $n -Entry $e) { continue }
        $name = Get-PantheonTileSyncName -Set $n -Sum $e.sha256; $b = Get-PantheonTileSyncBytes -Name $name -MaxBytes ([int]$e.bytes)
        if ($null -eq $b) { throw "a file of the new set is not there yet ($n)" }
        if ($b.Length -ne $e.bytes -or (Get-PantheonTileSyncSum -Bytes $b) -cne $e.sha256) { throw "a file of the new set is not the one it should be ($n)" }
        $s = [Pantheon.TileCommon]::Read($script:TileSyncUtf8.GetString($b)); if (-not $s -or $s.Name -cne $n) { throw "a file of the new set could not be read ($n)" }
        Write-PantheonTileSyncFile -Settings $Settings -Name $name -Bytes $b
    }
    Write-PantheonTileSyncFile -Settings $Settings -Name 'index.json' -Bytes $raw
    return 'new'
}
function Clear-PantheonTileSyncFolder {
    # Removes the files no index here names, and a fetched set that the download has overtaken.
    param($Settings)
    $d = Get-PantheonTileSyncFolder -Settings $Settings; if (-not (Test-Path -LiteralPath $d)) { return }
    $use = @(Get-PantheonTileSyncIndexes -Settings $Settings); $keep = @{}
    if ($use.Count -and $use[0].folder -ceq $d) { $keep['index.json'] = 1; foreach ($n in $use[0].sets.Keys) { $keep[(Get-PantheonTileSyncName -Set $n -Sum $use[0].sets[$n].sha256)] = 1 } }
    foreach ($f in @(Get-ChildItem -LiteralPath $d -File)) { if (-not $keep.ContainsKey($f.Name) -and $f.Name -cnotmatch '^(look\.json|mine\.txt|page\.json|tags\.json)$') { [System.IO.File]::Delete($f.FullName) } }
}

function Get-PantheonTileSyncKey {
    # What page.json was made from: the set in use and the player's own library.
    param($Settings, [string]$Text)
    $lib = Join-Path (Join-Path (Join-Path $Settings.DataRoot 'tiles') 'library') 'tiles.bin'
    return ('# ' + (Get-PantheonTileSyncSum -Bytes $script:TileSyncUtf8.GetBytes($Text)).Substring(0, 16) + ' ' + $(if (Test-Path -LiteralPath $lib) { [string](Get-Item -LiteralPath $lib).LastWriteTimeUtc.Ticks } else { '0' }))
}
function Update-PantheonTileSyncPage {
    # Makes page.json again when the set or the player's own tiles changed. Returns 'made', 'same' or 'stopped'.
    param($Settings, [scriptblock]$Stop)
    $d = Get-PantheonTileSyncFolder -Settings $Settings; $mine = Join-Path $d 'mine.txt'; $page = Join-Path $d 'page.json'; $tags = Join-Path $d 'tags.json'
    $now = Read-PantheonTileSyncSets -Settings $Settings
    if (-not @($now.sets).Count) { foreach ($f in $mine, $page, $tags) { if (Test-Path -LiteralPath $f) { [System.IO.File]::Delete($f) } }; return 'same' }
    $key = Get-PantheonTileSyncKey -Settings $Settings -Text $now.key; $was = [string[]]@(); if (Test-Path -LiteralPath $mine) { $was = [System.IO.File]::ReadAllLines($mine) }
    if ($was.Count -and $was[0] -ceq $key -and (Test-Path -LiteralPath $page) -and (Test-Path -LiteralPath $tags)) { return 'same' }
    $lib = Join-Path (Join-Path (Join-Path $Settings.DataRoot 'tiles') 'library') 'tiles.bin'
    $lines = [Pantheon.TileCommon]::Mine($lib, $now.sets, $was, [Func[bool]]$Stop)
    if ($null -eq $lines) { return 'stopped' }
    # (page.json after it: its time tells an open page that both are new)
    Write-PantheonTileSyncFile -Settings $Settings -Name 'tags.json' -Bytes $script:TileSyncUtf8.GetBytes([Pantheon.TileCommon]::OwnTags($now.sets, $lines))
    Write-PantheonTileSyncFile -Settings $Settings -Name 'page.json' -Bytes $script:TileSyncUtf8.GetBytes([Pantheon.TileCommon]::Page($now.sets, $lines))
    Write-PantheonTileSyncFile -Settings $Settings -Name 'mine.txt' -Bytes $script:TileSyncUtf8.GetBytes((@($key) + $lines) -join "`n")
    return 'made'
}

function Test-PantheonTileSyncDue {
    # Whether Invoke-PantheonTileSync has anything to do, without the tile classes: a look, or a page older than the
    # player's tiles or the set.
    param($Settings, [long]$NowMs)
    # (a clock that was set back must not stop the looks)
    $look = Read-PantheonTileSyncLook -Settings $Settings; if ($NowMs -ge $look.nextAt -or $look.nextAt -gt $NowMs + $script:TileSyncDay) { return $true }
    $use = @(Get-PantheonTileSyncIndexes -Settings $Settings); $mine = Join-Path (Get-PantheonTileSyncFolder -Settings $Settings) 'mine.txt'
    if (-not $use.Count -or -not $use[0].sets.Count) { return (Test-Path -LiteralPath $mine) }
    if (-not (Test-Path -LiteralPath $mine)) { return $true }
    $first = [string](Get-Content -LiteralPath $mine -TotalCount 1)
    foreach ($i in $use) { if ($first -ceq (Get-PantheonTileSyncKey -Settings $Settings -Text $i.text)) { return $false } }
    return $true
}
function Invoke-PantheonTileSync {
    # The background's one step: the daily look when it is due, then the page. -Box['stop'] or Warframe's
    # start ends it early, and it is tried again. Returns [ordered]@{ look; page }; look is 'classes' when there are rooms to
    # read and the tile classes aren't compiled (the caller does that, on its own thread, and calls again).
    param($Settings, [long]$NowMs, $Box = $null)
    $stop = { [bool](($Box -and $Box['stop']) -or $(if ($env:PANTHEON_TEST) { $env:PANTHEON_TEST_GAME_RUNNING -eq '1' } else { Get-Process -Name 'Warframe.x64', 'Warframe' -ErrorAction SilentlyContinue })) }.GetNewClosure()
    $did = [ordered]@{ look = ''; page = '' }
    $look = Read-PantheonTileSyncLook -Settings $Settings
    if (-not ('Pantheon.TileCommon' -as [type]) -and @(Get-PantheonTileSyncIndexes -Settings $Settings | Where-Object { $_.sets.Count }).Count) { $did.look = 'classes'; return $did }
    if ($NowMs -ge $look.nextAt -or $look.nextAt -gt $NowMs + $script:TileSyncDay) {
        try { $did.look = Update-PantheonTileSyncSet -Settings $Settings -Stop $stop; $look.problem = '' } catch { $did.look = 'failed'; $look.problem = $_.Exception.Message }
        if ($did.look -eq 'classes') { return $did }
        if ($did.look -ne 'stopped') {
            $look.checkedAt = $NowMs; $look.nextAt = $NowMs + $(if ($did.look -eq 'failed') { $script:TileSyncAgain } else { $script:TileSyncDay })
            Write-PantheonTileSyncFile -Settings $Settings -Name 'look.json' -Bytes $script:TileSyncUtf8.GetBytes((ConvertTo-Json -InputObject $look -Compress))
        }
        if ($did.look -ne 'failed' -and $did.look -ne 'stopped') { Clear-PantheonTileSyncFolder -Settings $Settings }
    }
    $did.page = Update-PantheonTileSyncPage -Settings $Settings -Stop $stop
    return $did
}

# ---- for the page ----
function Get-PantheonTileSyncStamp {
    # page.json's time of writing as text, '' while there is none.
    param($Settings)
    $f = Join-Path (Get-PantheonTileSyncFolder -Settings $Settings) 'page.json'
    if (Test-Path -LiteralPath $f) { return [string](Get-Item -LiteralPath $f).LastWriteTimeUtc.Ticks }
    return ''
}
function Get-PantheonTileSyncText {
    # The common tiles the player hasn't mapped, as JSON text (a list); '[]' when there are none.
    param($Settings)
    $f = Join-Path (Get-PantheonTileSyncFolder -Settings $Settings) 'page.json'
    if (Test-Path -LiteralPath $f) { try { return [System.IO.File]::ReadAllText($f, $script:TileSyncUtf8) } catch { } }
    return '[]'
}
function Get-PantheonTileSyncTags {
    # The common tags of the rooms the player has mapped, as JSON text: { "<ref of the player's own tile>": [tag, ...] }
    # (PantheonTileCommon.cs, OwnTags); '{}' when there are none.
    param($Settings)
    $f = Join-Path (Get-PantheonTileSyncFolder -Settings $Settings) 'tags.json'
    if (Test-Path -LiteralPath $f) { try { return [System.IO.File]::ReadAllText($f, $script:TileSyncUtf8) } catch { } }
    return '{}'
}
function Get-PantheonTileSyncPictures {
    # Their drawings of one place: { ref = a data: address }. (The caller has the tile classes compiled.)
    param($Settings, [string]$Place)
    $out = [ordered]@{}; $text = Get-PantheonTileSyncText -Settings $Settings; if ($text -ceq '[]') { return $out }
    foreach ($p in [Pantheon.TileCommon]::Pictures((Read-PantheonTileSyncSets -Settings $Settings).sets, $Place, $text).GetEnumerator()) { $out[$p.Key] = 'data:image/png;base64,' + [Convert]::ToBase64String($p.Value) }
    return $out
}
function Get-PantheonTileSyncState {
    # For Settings: the set in use (its number, day and rooms), whether it came with the download, and how the last look went.
    param($Settings)
    $use = @(Get-PantheonTileSyncIndexes -Settings $Settings); $look = Read-PantheonTileSyncLook -Settings $Settings; $tiles = 0
    if ($use.Count) { foreach ($e in $use[0].sets.Values) { $tiles += $e.tiles } }
    return [ordered]@{ number = $(if ($use.Count) { $use[0].number } else { 0 }); at = $(if ($use.Count) { $use[0].at } else { [long]0 }); tiles = $tiles
        shipped = [bool]($use.Count -and $use[0].folder -ceq (Get-PantheonTileSyncShipped)); checkedAt = $look.checkedAt; problem = $look.problem }
}

Export-ModuleMember -Function Test-PantheonTileSyncDue, Invoke-PantheonTileSync, Get-PantheonTileSyncStamp, Get-PantheonTileSyncText, Get-PantheonTileSyncTags, Get-PantheonTileSyncPictures, Get-PantheonTileSyncState
