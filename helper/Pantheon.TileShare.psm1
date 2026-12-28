# Pantheon helper: sending this PC's map tiles, so everyone's maps get better (2026-12-25; the owner: "pantheon should
# aggregate map data and refine it from users gameplay"; 2026-12-27: "pantheon should automatically sync the map tiles.
# that's not something that can be turned off"). So there is no switch. In the EU's, EEA's and other countries of
# TileShareAsked the player is asked first, as the law there wants a yes, and nothing goes without one.
#
# What it sends where: a tile's outline, inner walls and doors, its set (the planet and the game's
# folder of the level, "Lua_Orokin") and name, how good the reading is, and its tags (what happens there, in which type of
# mission and in how many of them), to the
# relay (POST /v1/tiles). Built here field by field (ConvertTo-PantheonTileShareText), so nothing else can go along. No
# identity, no session: a tag made from this PC's own random secret, different for each tileset, lets this PC replace or
# delete what it sent without saying which tilesets came from one PC.
# When: a day after the player saw the notice (or said yes, where they are asked), while Warframe is closed, and only when
# the relay takes tiles and its privacy notice says that there is no switch (TileShareText). One tileset at a time, hours apart, three a day at most:
# sent together they would show that they came from one PC.
# What it reads: tiles\share-ready.json, which the tile library writes (ConvertTo-PantheonTileShareText says its shape). What it
# keeps: tiles\share.json (the secret, when the notice was seen, the answer, which tiles went, with their scores, and which
# the player deleted: those never go again).
Set-StrictMode -Version 2.0
# The relay calls are the relay module's: Send-PantheonTileShare runs only in the helper's background runspace, which loads
# that module first (Update-PantheonTileShareWatch). The page's answers need no relay, so they don't load it.

$script:TileShareText = 20   # the version of the relay's privacy notice from which it says what is sent now (20: the tags)
# Where the player is asked first: the EU, Iceland, Liechtenstein, Norway, Switzerland and the United Kingdom, by Windows' region
# or its time zone. Either is enough, and so is not knowing.
$script:TileShareAsked = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB' -split ' '
$script:TileShareZones = 'GMT Standard Time', 'Greenwich Standard Time', 'W. Europe Standard Time', 'Central Europe Standard Time', 'Central European Standard Time', 'Romance Standard Time', 'E. Europe Standard Time', 'FLE Standard Time', 'GTB Standard Time', 'Azores Standard Time'
$script:TileShareHour = [long]3600000
$script:TileShareGapMs = 4 * $script:TileShareHour   # between two tilesets
$script:TileShareWaitMs = 24 * $script:TileShareHour   # after the notice, and after the relay turned one away
$script:TileShareBetter = 5     # a tile goes again once its score rose by this much
$script:TileShareMinQuality = 0   # a tile's score from which it goes (set once it is measured on real tiles)
$script:TileShareMaxBytes = 250000
$script:TileShareMinBox = 50   # map pixels, corner to corner: smaller rooms can't be told apart between two PCs (a first sieve; tools/PantheonTileMerge.cs, MinSize, decides)
$script:TileShareUtf8 = New-Object System.Text.UTF8Encoding($false)

function Test-PantheonTileShareAsk {
    # Whether this player is asked before anything goes. Read on this PC alone; neither is sent anywhere.
    param([string[]]$Region, [string]$Zone)
    if (-not $PSBoundParameters.ContainsKey('Region')) {
        if ($env:PANTHEON_TEST) { $Region = @([string]$env:PANTHEON_TILE_REGION); $Zone = 'none' } else {
            $geo = Get-ItemProperty -LiteralPath 'HKCU:\Control Panel\International\Geo' -ErrorAction SilentlyContinue
            $Region = @($(if ($geo -and $geo.PSObject.Properties['Name']) { [string]$geo.Name } else { '' }), [System.Globalization.RegionInfo]::CurrentRegion.TwoLetterISORegionName)
            $Zone = [System.TimeZoneInfo]::Local.Id
        }
    }
    $known = @($Region | Where-Object { $_ -cmatch '^[A-Z]{2}$' })
    return [bool](-not $known.Count -or @($known | Where-Object { $script:TileShareAsked -ccontains $_ }).Count -or $script:TileShareZones -contains $Zone)
}
function Get-PantheonTileShareFile { param($Settings, [string]$Name = 'share.json') return (Join-Path (Join-Path $Settings.DataRoot 'tiles') $Name) }

function Read-PantheonTileShare {
    # share.json as { secret, noticeAt, answer, nextAt, day, today, forget, gone = @{ ref = 1 }, sets = @{ <tileset> = @{ url; at; again; tiles = @{ ref = its mark, Get-PantheonTileShareMark } } } }.
    # A file that is there and cannot be read throws: without its secret nothing could be deleted, so it is never replaced.
    param($Settings)
    $doc = @{ secret = ''; noticeAt = [long]0; answer = ''; nextAt = [long]0; day = ''; today = 0; forget = $false; gone = @{}; sets = @{} }
    $file = Get-PantheonTileShareFile -Settings $Settings
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $doc }
    $o = [System.IO.File]::ReadAllText($file, $script:TileShareUtf8) | ConvertFrom-Json
    if ([string]$o.secret -notmatch '^[0-9a-f]{64}$') { throw 'tiles\share.json has no secret' }
    $doc.secret = [string]$o.secret; $doc.noticeAt = [long]$o.noticeAt; $doc.nextAt = [long]$o.nextAt; $doc.day = [string]$o.day; $doc.today = [int]$o.today; $doc.forget = [bool]$o.forget
    if ($o.PSObject.Properties['answer'] -and @('yes', 'no') -ccontains [string]$o.answer) { $doc.answer = [string]$o.answer }
    if ($o.PSObject.Properties['gone']) { foreach ($p in $o.gone.PSObject.Properties) { $doc.gone[$p.Name] = 1 } }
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

function Get-PantheonTileShareTags {
    # A tile's tags as the relay takes them, as texts: { kind, mission?, label?, n, of, at?, spots? }. Only those missions showed (n of the
    # "of" missions of that type); what a person said of one goes another way (tools/Send-ReviewedTiles.ps1). One out of shape is left out.
    # spots: each exact place of it, [x, y, in how many missions], 32 at most; one a person set by hand (0 missions) stays here.
    param($Tile)
    if (-not $Tile.PSObject.Properties['tags']) { return }
    $n = 0
    foreach ($g in @($Tile.tags)) {
        if (-not $g -or $n -ge 16) { continue }
        $v = @{ mission = ''; label = ''; by = ''; n = 0; of = 0; at = $null; spots = $null }; foreach ($k in @($v.Keys)) { if ($g.PSObject.Properties[$k]) { $v[$k] = $g.$k } }
        if ([string]$g.kind -cnotmatch '^[a-z][a-z-]{0,31}$' -or [string]$v.mission -cnotmatch '^(MT_[A-Z_]{1,40})?$' -or [string]$v.label -cnotmatch '^[A-Za-z0-9]{0,8}$') { continue }
        if ([string]$v.by -ceq 'no' -or [int]$v.n -lt 1 -or [int]$v.of -lt [int]$v.n -or [int]$v.of -gt 100000) { continue }
        $at = @($v.at | Where-Object { $_ -is [int] -or $_ -is [long] })
        $spots = @(foreach ($s in @($v.spots)) { $p = @($s | Where-Object { ($_ -is [int] -or $_ -is [long]) -and [Math]::Abs($_) -le 32767 }); if ($p.Count -eq 3 -and $p[2] -ge 1) { '[' + $p[0] + ',' + $p[1] + ',' + [Math]::Min($p[2], [int]$v.n) + ']' } }) | Select-Object -First 32
        $n++; '{"kind":"' + $g.kind + '"' + $(if ($v.mission) { ',"mission":"' + $v.mission + '"' }) + $(if ($v.label) { ',"label":"' + $v.label + '"' }) + ',"n":' + [int]$v.n + ',"of":' + [int]$v.of + $(if ($at.Count -eq 2) { ',"at":[' + $at[0] + ',' + $at[1] + ']' }) + $(if ($spots) { ',"spots":[' + (@($spots) -join ',') + ']' }) + '}'
    }
}
function Get-PantheonTileShareMark { param($Tile) return ([string][int]$Tile.q + '|' + [string][int]$Tile.full + '|' + [string]@($Tile.doors | Where-Object { $null -ne $_ }).Count + '|' + [string]@([regex]::Matches((@(Get-PantheonTileShareTags -Tile $Tile) -join ''), '"kind"|\[-?\d+,-?\d+,\d+\]')).Count) }
function Test-PantheonTileShareNews {
    # Whether a tile is worth sending again after the one sent with -Mark ("score|full|doors|tags with their places"): clearly better, now whole,
    # or with a door, a tag or a place of one it didn't have (a finished room still gets doors, when a mission uses one for the first time).
    param($Tile, [string]$Mark)
    if (-not $Mark) { return $true }
    $was = $Mark -split '\|'; $is = (Get-PantheonTileShareMark -Tile $Tile) -split '\|'
    return [bool]([int]$is[0] -ge [int]$was[0] + $script:TileShareBetter -or [int]$is[1] -gt [int]$was[1] -or [int]$is[2] -gt [int]$was[2] -or [int]$is[3] -gt $(if ($was.Count -gt 3) { [int]$was[3] } else { 0 }))
}

function ConvertTo-PantheonTileShareText {
    # One tile as the relay takes it, made from its known fields alone; '' when one is out of shape (it is not sent).
    # { ref, name, scale, outline: [x, y, dx, dy, ...], walls: [[x, y, dx, dy, ...]], doors: [[x, y, angle, width, missions]], q, full, looks, missions, tags? (Get-PantheonTileShareTags) }
    param($Tile)
    try {
        $ints = { param($v) '[' + ((@($v) | ForEach-Object { if ($_ -isnot [int] -and $_ -isnot [long]) { throw 'not a whole number' }; [string]$_ }) -join ',') + ']' }
        $ref = [string]$Tile.ref; $name = [string]$Tile.name
        if ($ref -notmatch '^[A-Za-z0-9_-]{12}$' -or $name -notmatch '^([A-Za-z][A-Za-z0-9_]{0,79}(/[A-Za-z][A-Za-z0-9_]{0,79})?)?$') { return '' }
        $walls = @($Tile.walls | Where-Object { $null -ne $_ } | ForEach-Object { & $ints $_ }) -join ','
        $doors = @($Tile.doors | Where-Object { $null -ne $_ } | ForEach-Object { & $ints $_ }) -join ','
        $tags = @(Get-PantheonTileShareTags -Tile $Tile) -join ','
        return '{"ref":"' + $ref + '","name":"' + $name + '","scale":' + [int]$Tile.scale + ',"outline":' + (& $ints $Tile.outline) + ',"walls":[' + $walls + '],"doors":[' + $doors + '],"q":' + [int]$Tile.q + ',"full":' + [int]$Tile.full + ',"looks":' + [int]$Tile.looks + ',"missions":' + [int]$Tile.missions + $(if ($tags) { ',"tags":[' + $tags + ']' }) + '}'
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
    # It lists only tiles worth sending: ones the shipped library lacks, or has worse. (One marked "tagsOnly" is there for the
    # owner's word on its tags, and isn't sharp enough to go.)
    # (Its writer must give plain lists: Windows PowerShell writes one that came through a pipeline as { value, Count },
    # and such a tile is out of shape, so it would never go.)
    param($Settings)
    $out = @{}; $file = Get-PantheonTileShareFile -Settings $Settings -Name 'share-ready.json'
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $out }
    $o = [System.IO.File]::ReadAllText($file, $script:TileShareUtf8) | ConvertFrom-Json
    foreach ($p in $o.sets.PSObject.Properties) { if ($p.Name -match '^[A-Za-z][A-Za-z0-9_]{0,59}$') { $out[$p.Name] = @($p.Value | Where-Object { $_ -and -not ($_.PSObject.Properties['tagsOnly'] -and $_.tagsOnly) -and [int]$_.q -ge $script:TileShareMinQuality -and (Test-PantheonTileShareSize -Tile $_) }) } }
    return $out
}

function Get-PantheonTileShareState {
    # For the page: whether this player is asked first and what they said, whether the notice is due, and how much went.
    # The notice is due only once there is a tile to send.
    param($Settings)
    $view = [ordered]@{ ask = (Test-PantheonTileShareAsk); answer = ''; notice = $false; sets = 0; tiles = 0; lastAt = [long]0; deleting = $false; problem = '' }
    try {
        $doc = Edit-PantheonTileShare -Settings $Settings
        foreach ($s in $doc.sets.Values) { if ($s.at) { $view.sets++; $view.tiles += $s.tiles.Count; $view.lastAt = [Math]::Max($view.lastAt, $s.at) } }
        $view.deleting = $doc.forget; $view.answer = $doc.answer
        $view.notice = [bool]($(if ($view.ask) { -not $doc.answer } else { -not $doc.noticeAt }) -and @((Read-PantheonTileShareTiles -Settings $Settings).Values | ForEach-Object { $_ } | Where-Object { $_ -and -not $doc.gone.ContainsKey([string]$_.ref) }).Count)
    } catch { $view.problem = 'What was sent could not be read, so nothing is sent.' }
    return $view
}
function Set-PantheonTileShareSeen {
    # The notice was seen: the first tile may go a day from now. -Answer: what a player who is asked said ('yes' or 'no');
    # they can change it at any time, and a new yes waits a day again.
    param($Settings, [long]$NowMs, [ValidateSet('', 'yes', 'no')][string]$Answer = '')
    [void](Edit-PantheonTileShare -Settings $Settings -Change { param($d) if (-not $d.noticeAt -or ($Answer -ceq 'yes' -and $d.answer -cne 'yes')) { $d.noticeAt = $NowMs }; if ($Answer) { $d.answer = $Answer } })
}
function Set-PantheonTileShareForget {
    # "Delete the tiles I sent": kept as asked, and done by the next Send-PantheonTileShare, again until the relay says so.
    # Those tiles don't go again, nor any other this PC has now of the same tilesets (an upload whose answer was lost).
    param($Settings)
    $ready = Read-PantheonTileShareTiles -Settings $Settings
    [void](Edit-PantheonTileShare -Settings $Settings -Change {
        param($d)
        if (-not $d.sets.Count) { return }
        $d.forget = $true; $d.nextAt = [long]0
        foreach ($n in @($d.sets.Keys)) { foreach ($r in @($d.sets[$n].tiles.Keys) + @($ready[$n] | Where-Object { $_ } | ForEach-Object { [string]$_.ref })) { $d.gone[$r] = 1 } }
    })
}

function Send-PantheonTileShare {
    # One step, when one is due: the deletion asked for, else one tileset. Returns what it did: 'no', 'notice', 'wait',
    # 'nothing', 'closed', 'sent', 'deleted' or 'failed'. The caller runs it in the background, with Warframe closed.
    param($Settings, [long]$NowMs)
    $doc = Edit-PantheonTileShare -Settings $Settings
    # A deletion goes also after a no.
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
    if ($doc.answer -ceq 'no') { return 'no' }
    if (-not $doc.noticeAt -or ($doc.answer -cne 'yes' -and (Test-PantheonTileShareAsk))) { return 'notice' }
    if ($NowMs -lt $doc.noticeAt + $script:TileShareWaitMs -or $NowMs -lt $doc.nextAt) { return 'wait' }
    $day = [DateTimeOffset]::FromUnixTimeMilliseconds($NowMs).ToString('yyyy-MM-dd')
    if ($doc.day -eq $day -and $doc.today -ge 3) { return 'wait' }

    # The tileset with news (a new tile, or Test-PantheonTileShareNews) that waited longest.
    $ready = Read-PantheonTileShareTiles -Settings $Settings; foreach ($n in @($ready.Keys)) { $ready[$n] = @($ready[$n] | Where-Object { -not $doc.gone.ContainsKey([string]$_.ref) }) }; $pick = ''; $pickAt = [long]::MaxValue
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
    if ($info.ok) { try { $o = $info.info | ConvertFrom-Json; $open = [bool]($o.PSObject.Properties['tiles'] -and $o.tiles -eq $true -and $o.PSObject.Properties['privacy'] -and $o.privacy -and $o.PSObject.Properties['termsVersion'] -and [int]$o.termsVersion -ge $script:TileShareText) } catch { $open = $false } }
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
