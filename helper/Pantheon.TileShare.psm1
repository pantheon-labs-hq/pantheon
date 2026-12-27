# Pantheon helper: sending this PC's map tiles, so everyone's maps get better (2026-12-25; the owner: "pantheon should
# aggregate map data and refine it from users gameplay", "Sharing is default on, can be switched off in settings").
#
# What it sends where: a tile's outline, inner walls and doors, its set (the planet and the game's
# folder of the level, "Lua_Orokin") and name, and how good the reading is, to the
# relay (POST /v1/tiles). Built here field by field (ConvertTo-PantheonTileShareText), so nothing else can go along. No
# identity, no session: a tag made from this PC's own random secret, different for each tileset, lets this PC replace or
# delete what it sent without saying which tilesets came from one PC.
# When: only with the switch on, a day after the player saw the notice, while Warframe is closed, and only when the relay
# says it takes tiles (it does once its privacy page is out). One tileset at a time, hours apart, three a day at most:
# sent together they would show that they came from one PC.
# What it reads: tiles\share-ready.json, which the tile library writes (ConvertTo-PantheonTileShareText says its shape). What it
# keeps: tiles\share.json (the secret, when the notice was answered, and which tiles went, with their scores).
Set-StrictMode -Version 2.0
# The relay calls are the relay module's: Send-PantheonTileShare runs only in the helper's background runspace, which loads
# that module first (Update-PantheonTileShareWatch). The page's answers need no relay, so they don't load it.

# The notice and the sending stay off until a release turns this on, together with the published privacy text
# (version 2 or later: it says that a tileset's planet is sent). The relay
# is not even asked before that.
$script:TileShareReady = $false
$script:TileShareHour = [long]3600000
$script:TileShareGapMs = 4 * $script:TileShareHour   # between two tilesets
$script:TileShareWaitMs = 24 * $script:TileShareHour   # after the notice, and after the relay turned one away
$script:TileShareBetter = 5     # a tile goes again once its score rose by this much
$script:TileShareMinQuality = 0   # a tile's score from which it goes (set once it is measured on real tiles)
$script:TileShareMaxBytes = 250000
$script:TileShareMinBox = 50   # map pixels, corner to corner: smaller rooms can't be told apart between two PCs (a first sieve; tools/PantheonTileMerge.cs, MinSize, decides)
$script:TileShareUtf8 = New-Object System.Text.UTF8Encoding($false)

function Test-PantheonTileShareReady { return [bool]($script:TileShareReady -or ($env:PANTHEON_TEST -and $env:PANTHEON_TILE_SHARE -eq '1')) }
function Get-PantheonTileShareFile { param($Settings, [string]$Name = 'share.json') return (Join-Path (Join-Path $Settings.DataRoot 'tiles') $Name) }

function Read-PantheonTileShare {
    # share.json as { secret, noticeAt, nextAt, day, today, forget, sets = @{ <tileset> = @{ url; at; again; tiles = @{ ref = its mark, Get-PantheonTileShareMark } } } }.
    # A file that is there and cannot be read throws: without its secret nothing could be deleted, so it is never replaced.
    param($Settings)
    $doc = @{ secret = ''; noticeAt = [long]0; nextAt = [long]0; day = ''; today = 0; forget = $false; sets = @{} }
    $file = Get-PantheonTileShareFile -Settings $Settings
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $doc }
    $o = [System.IO.File]::ReadAllText($file, $script:TileShareUtf8) | ConvertFrom-Json
    if ([string]$o.secret -notmatch '^[0-9a-f]{64}$') { throw 'tiles\share.json has no secret' }
    $doc.secret = [string]$o.secret; $doc.noticeAt = [long]$o.noticeAt; $doc.nextAt = [long]$o.nextAt; $doc.day = [string]$o.day; $doc.today = [int]$o.today; $doc.forget = [bool]$o.forget
    foreach ($p in $o.sets.PSObject.Properties) {
        $tiles = @{}; foreach ($t in $p.Value.tiles.PSObject.Properties) { $tiles[$t.Name] = [string]$t.Value }
        $doc.sets[$p.Name] = @{ url = [string]$p.Value.url; at = [long]$p.Value.at; again = [long]$p.Value.again; tiles = $tiles }
    }
    return $doc
}
function Edit-PantheonTileShare {
    # The one way share.json changes: read, changed by -Change (param $doc) and put in its place, with no other reader or
    # writer meanwhile: the page's answers and the background sending are in different threads, and a lost change could
    # lose the secret or a deletion the player asked for. Without -Change it is only read. Returns the document.
    param($Settings, [scriptblock]$Change)
    $lock = New-Object System.Threading.Mutex($false, 'Pantheon.TileShare'); $held = $false
    try {
        try { $held = $lock.WaitOne(5000) } catch [System.Threading.AbandonedMutexException] { $held = $true }
        if (-not $held) { throw 'tiles\share.json is in use' }
        $doc = Read-PantheonTileShare -Settings $Settings
        if (-not $Change) { return $doc }
        [void](& $Change $doc)
        if (-not $doc.secret) {
            $b = New-Object byte[] 32; $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); try { $rng.GetBytes($b) } finally { $rng.Dispose() }
            $doc.secret = ($b | ForEach-Object { $_.ToString('x2') }) -join ''
        }
        $file = Get-PantheonTileShareFile -Settings $Settings; $dir = Split-Path $file
        if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir) }
        [System.IO.File]::WriteAllText($file + '.new', (ConvertTo-Json -InputObject $doc -Depth 6 -Compress), $script:TileShareUtf8)
        if ([System.IO.File]::Exists($file)) { [System.IO.File]::Replace($file + '.new', $file, [NullString]::Value) } else { [System.IO.File]::Move($file + '.new', $file) }
        return $doc
    } finally { if ($held) { $lock.ReleaseMutex() }; $lock.Dispose() }
}

function Get-PantheonTileShareTag {
    # This PC's tag for one tileset: HMAC-SHA256 of its name with the secret, as base64url.
    param([string]$Secret, [string]$Set)
    $key = New-Object byte[] 32; for ($i = 0; $i -lt 32; $i++) { $key[$i] = [Convert]::ToByte($Secret.Substring(2 * $i, 2), 16) }
    $h = New-Object System.Security.Cryptography.HMACSHA256 (, $key)
    try { $sum = $h.ComputeHash($script:TileShareUtf8.GetBytes('PNTILE|' + $Set)) } finally { $h.Dispose() }
    return [Convert]::ToBase64String($sum).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Get-PantheonTileShareMark { param($Tile) return ([string][int]$Tile.q + '|' + [string][int]$Tile.full + '|' + [string]@($Tile.doors | Where-Object { $null -ne $_ }).Count) }
function Test-PantheonTileShareNews {
    # Whether a tile is worth sending again after the one sent with -Mark ("score|full|doors"): clearly better, now whole,
    # or with a door it didn't have (a finished room still gets doors, when a mission uses one for the first time).
    param($Tile, [string]$Mark)
    if (-not $Mark) { return $true }
    $was = $Mark -split '\|'; $is = (Get-PantheonTileShareMark -Tile $Tile) -split '\|'
    return [bool]([int]$is[0] -ge [int]$was[0] + $script:TileShareBetter -or [int]$is[1] -gt [int]$was[1] -or [int]$is[2] -gt [int]$was[2])
}

function ConvertTo-PantheonTileShareText {
    # One tile as the relay takes it, made from its known fields alone; '' when one is out of shape (it is not sent).
    # { ref, name, scale, outline: [x, y, dx, dy, ...], walls: [[x, y, dx, dy, ...]], doors: [[x, y, angle, width, missions]], q, full, looks, missions }
    param($Tile)
    try {
        $ints = { param($v) '[' + ((@($v) | ForEach-Object { if ($_ -isnot [int] -and $_ -isnot [long]) { throw 'not a whole number' }; [string]$_ }) -join ',') + ']' }
        $ref = [string]$Tile.ref; $name = [string]$Tile.name
        if ($ref -notmatch '^[A-Za-z0-9_-]{12}$' -or $name -notmatch '^([A-Za-z][A-Za-z0-9_]{0,79}(/[A-Za-z][A-Za-z0-9_]{0,79})?)?$') { return '' }
        $walls = @($Tile.walls | Where-Object { $null -ne $_ } | ForEach-Object { & $ints $_ }) -join ','
        $doors = @($Tile.doors | Where-Object { $null -ne $_ } | ForEach-Object { & $ints $_ }) -join ','
        return '{"ref":"' + $ref + '","name":"' + $name + '","scale":' + [int]$Tile.scale + ',"outline":' + (& $ints $Tile.outline) + ',"walls":[' + $walls + '],"doors":[' + $doors + '],"q":' + [int]$Tile.q + ',"full":' + [int]$Tile.full + ',"looks":' + [int]$Tile.looks + ',"missions":' + [int]$Tile.missions + '}'
    } catch { return '' }
}

function Test-PantheonTileShareSize {
    # Whether a tile's outline ([x, y, dx, dy, ...]) is big enough to be known again among other players' tiles.
    param($Tile)
    $o = @($Tile.outline); $x = 0; $y = 0; $x0 = $x1 = $y0 = $y1 = $null
    for ($i = 0; $i + 1 -lt $o.Count; $i += 2) {
        $x += [int]$o[$i]; $y += [int]$o[$i + 1]
        if ($null -eq $x0) { $x0 = $x1 = $x; $y0 = $y1 = $y }
        $x0 = [Math]::Min($x0, $x); $x1 = [Math]::Max($x1, $x); $y0 = [Math]::Min($y0, $y); $y1 = [Math]::Max($y1, $y)
    }
    return ($null -ne $x0 -and [Math]::Sqrt(($x1 - $x0) * ($x1 - $x0) + ($y1 - $y0) * ($y1 - $y0)) -ge $script:TileShareMinBox)
}

function Read-PantheonTileShareTiles {
    # What the tile library has ready: @{ <tileset> = @(tiles) } from tiles\share-ready.json { "sets": { "<tileset>": [tile, ...] } }.
    # It lists only tiles worth sending: ones the shipped library lacks, or has worse.
    # (Its writer must give plain lists: Windows PowerShell writes one that came through a pipeline as { value, Count },
    # and such a tile is out of shape, so it would never go.)
    param($Settings)
    $out = @{}; $file = Get-PantheonTileShareFile -Settings $Settings -Name 'share-ready.json'
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $out }
    $o = [System.IO.File]::ReadAllText($file, $script:TileShareUtf8) | ConvertFrom-Json
    foreach ($p in $o.sets.PSObject.Properties) { if ($p.Name -match '^[A-Za-z][A-Za-z0-9_]{0,59}$') { $out[$p.Name] = @($p.Value | Where-Object { $_ -and [int]$_.q -ge $script:TileShareMinQuality -and (Test-PantheonTileShareSize -Tile $_) }) } }
    return $out
}

function Get-PantheonTileShareState {
    # For the page: whether sharing can run at all in this version, the notice is due, and how much went.
    # The notice is due only once there is a tile to send.
    param($Settings, [string]$Setting)
    $view = [ordered]@{ ready = (Test-PantheonTileShareReady); on = ($Setting -ne 'off'); notice = $false; sets = 0; tiles = 0; lastAt = [long]0; deleting = $false; problem = '' }
    if (-not $view.ready) { return $view }
    try {
        $doc = Edit-PantheonTileShare -Settings $Settings
        foreach ($s in $doc.sets.Values) { if ($s.at) { $view.sets++; $view.tiles += $s.tiles.Count; $view.lastAt = [Math]::Max($view.lastAt, $s.at) } }
        $view.deleting = $doc.forget
        $view.notice = [bool]($view.on -and -not $doc.noticeAt -and @((Read-PantheonTileShareTiles -Settings $Settings).Values | Where-Object { @($_).Count }).Count)
    } catch { $view.problem = 'What was sent could not be read, so nothing is sent.' }
    return $view
}
function Set-PantheonTileShareSeen {
    # The notice was answered (either way): the first tile may go a day from now, if the switch is on then.
    param($Settings, [long]$NowMs)
    [void](Edit-PantheonTileShare -Settings $Settings -Change { param($d) if (-not $d.noticeAt) { $d.noticeAt = $NowMs } })
}
function Set-PantheonTileShareForget {
    # "Delete the tiles I sent": kept as asked, and done by the next Send-PantheonTileShare, again until the relay says so.
    param($Settings)
    [void](Edit-PantheonTileShare -Settings $Settings -Change { param($d) if ($d.sets.Count) { $d.forget = $true; $d.nextAt = [long]0 } })
}

function Send-PantheonTileShare {
    # One step, when one is due: the deletion asked for, else one tileset. Returns what it did: 'off', 'notice', 'wait',
    # 'nothing', 'closed', 'sent', 'deleted' or 'failed'. The caller runs it in the background, with Warframe closed.
    param($Settings, [string]$Setting, [long]$NowMs)
    if (-not (Test-PantheonTileShareReady)) { return 'off' }
    $doc = Edit-PantheonTileShare -Settings $Settings
    # A deletion goes also with the switch off.
    if ($doc.forget) {
        if ($NowMs -lt $doc.nextAt) { return 'wait' }
        foreach ($url in @($doc.sets.Values | ForEach-Object { $_.url } | Select-Object -Unique)) {
            $names = @($doc.sets.Keys | Where-Object { $doc.sets[$_].url -eq $url })
            for ($i = 0; $i -lt $names.Count; $i += 90) {
                $part = @($names[$i..([Math]::Min($i + 89, $names.Count - 1))])
                $list = @($part | ForEach-Object { '{"set":"' + $_ + '","tag":"' + (Get-PantheonTileShareTag -Secret $doc.secret -Set $_) + '"}' }) -join ','
                $r = Invoke-PantheonRelayRequest -Settings $Settings -Url $url -Method 'POST' -Path '/v1/tiles/forget' -BodyText ('{"list":[' + $list + ']}')
                if ($r.status -ne 200) { [void](Edit-PantheonTileShare -Settings $Settings -Change { param($d) $d.nextAt = $NowMs + $script:TileShareHour }); return 'failed' }
            }
        }
        # A new secret: what is sent later can't be tied to what was deleted.
        [void](Edit-PantheonTileShare -Settings $Settings -Change { param($d) $d.forget = $false; $d.secret = ''; $d.sets = @{} })
        return 'deleted'
    }
    if ($Setting -eq 'off') { return 'off' }
    if (-not $doc.noticeAt) { return 'notice' }
    if ($NowMs -lt $doc.noticeAt + $script:TileShareWaitMs -or $NowMs -lt $doc.nextAt) { return 'wait' }
    $day = [DateTimeOffset]::FromUnixTimeMilliseconds($NowMs).ToString('yyyy-MM-dd')
    if ($doc.day -eq $day -and $doc.today -ge 3) { return 'wait' }

    # The tileset with news (a new tile, or Test-PantheonTileShareNews) that waited longest.
    $ready = Read-PantheonTileShareTiles -Settings $Settings; $pick = ''; $pickAt = [long]::MaxValue
    foreach ($n in $ready.Keys) {
        $had = $doc.sets[$n]; if ($had -and $NowMs -lt $had.again) { continue }
        # (A tile out of shape is no news: it could never go, and would keep the other tilesets waiting.)
        $new = @($ready[$n] | Where-Object { (-not $had -or (Test-PantheonTileShareNews -Tile $_ -Mark ([string]$had.tiles[[string]$_.ref]))) -and (ConvertTo-PantheonTileShareText -Tile $_) })
        $at = $(if ($had) { $had.at } else { [long]0 })
        if ($new.Count -and $at -lt $pickAt) { $pick = $n; $pickAt = $at }
    }
    if (-not $pick) { return 'nothing' }
    $texts = New-Object System.Collections.ArrayList; $scores = @{}; $size = 200
    foreach ($t in @($ready[$pick] | Sort-Object -Property @{ Expression = { [int]$_.q }; Descending = $true })) {
        if ($texts.Count -ge 64 -or $scores.ContainsKey([string]$t.ref)) { continue }
        $text = ConvertTo-PantheonTileShareText -Tile $t
        if (-not $text -or $size + $text.Length + 1 -gt $script:TileShareMaxBytes) { continue }
        [void]$texts.Add($text); $size += $text.Length + 1; $scores[[string]$t.ref] = Get-PantheonTileShareMark -Tile $t
    }
    if (-not $texts.Count) { return 'nothing' }

    $info = Get-PantheonRelayInfo -Settings $Settings -NowMs $NowMs; $open = $false
    if ($info.ok) { try { $o = $info.info | ConvertFrom-Json; $open = [bool]($o.PSObject.Properties['tiles'] -and $o.tiles -eq $true -and $o.PSObject.Properties['privacy'] -and $o.privacy) } catch { $open = $false } }
    if (-not $open) {
        $wait = $(if ($info.ok) { $script:TileShareWaitMs } else { $script:TileShareGapMs })
        [void](Edit-PantheonTileShare -Settings $Settings -Change { param($d) $d.nextAt = $NowMs + $wait })
        return $(if ($info.ok) { 'closed' } else { 'failed' })
    }

    # Written down before it goes: if the answer is lost, a deletion still reaches it.
    $doc = Edit-PantheonTileShare -Settings $Settings -Change {
        param($d)
        if ($d.forget) { return }   # asked for while the relay was looked at: the deletion goes first
        $was = $d.sets[$pick]
        $d.sets[$pick] = @{ url = $info.url; at = $(if ($was) { $was.at } else { [long]0 }); again = $NowMs + $script:TileShareWaitMs; tiles = $(if ($was) { $was.tiles } else { @{} }) }
        if ($d.day -ne $day) { $d.day = $day; $d.today = 0 }
        $d.today++; $d.nextAt = $NowMs + $script:TileShareGapMs
    }
    if ($doc.forget) { return 'wait' }
    $r = Invoke-PantheonRelayRequest -Settings $Settings -Url $info.url -Method 'POST' -Path '/v1/tiles' -BodyText ('{"v":1,"tag":"' + (Get-PantheonTileShareTag -Secret $doc.secret -Set $pick) + '","set":"' + $pick + '","tiles":[' + ($texts -join ',') + ']}')
    $kept = $false; $full = $false
    if ($r.status -eq 200) { try { $a = $r.text | ConvertFrom-Json; $kept = [int]$a.kept -gt 0; $full = [bool]($a.PSObject.Properties['full'] -and $a.full) } catch { $kept = $false } }
    [void](Edit-PantheonTileShare -Settings $Settings -Change {
        param($d)
        $mine = $d.sets[$pick]
        if ($kept) { $mine.at = $NowMs; $mine.tiles = $scores }
        # The relay has enough of this tileset, or doesn't take it: not asked again for a month, or a week.
        elseif ($full) { $mine.again = $NowMs + 30 * $script:TileShareWaitMs }
        elseif ($r.status -eq 404 -or $r.status -eq 400) { $mine.again = $NowMs + 7 * $script:TileShareWaitMs }
        elseif ((403, 429, 503) -contains $r.status -and -not $d.forget) { $d.nextAt = $NowMs + $script:TileShareWaitMs }
    })
    return $(if ($kept) { 'sent' } elseif ($full) { 'nothing' } else { 'failed' })
}

Export-ModuleMember -Function Get-PantheonTileShareState, Set-PantheonTileShareSeen, Set-PantheonTileShareForget, Send-PantheonTileShare
