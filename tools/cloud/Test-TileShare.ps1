# Sending this PC's map tiles (helper/Pantheon.TileShare.psm1) against a stand-in relay, or against a private local copy of
# the real one (-Relay http://127.0.0.1:port). Made-up tiles only. Exit code 1 when a check fails.
param([string]$Relay = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('tile-share-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory (Join-Path $scratch 'tiles'))
$env:PANTHEON_TEST = '1'; $env:PANTHEON_TILE_REGION = 'US'; $env:PANTHEON_RELAY = $(if ($Relay) { $Relay } else { 'https://relay.example.test' })
$S = [pscustomobject]@{ DataRoot = $scratch; ConfigRoot = (Join-Path $scratch 'config') }
$script:bad = 0; $script:n = 0
function Check([string]$what, [bool]$ok, $got = '') { $script:n++; if (-not $ok) { $script:bad++; "FAIL $what ($got)" } }
$H = [long]3600000; $T = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
try {
    Import-Module (Join-Path $root 'helper/Pantheon.Relay.psm1') -Force -DisableNameChecking
    Import-Module (Join-Path $root 'helper/Pantheon.TileShare.psm1') -Force -DisableNameChecking
    $global:calls = New-Object System.Collections.ArrayList; $global:answer = @{ status = 200; text = '{"ok":true,"kept":1}' }; $global:open = 'true'; $global:text = 20
    if (-not $Relay) {
        & (Get-Module Pantheon.TileShare) {
            function script:Invoke-PantheonRelayRequest { param($Settings, $Url, $Method, $Path, $BodyText) [void]$global:calls.Add(@{ path = $Path; body = $BodyText }); return $global:answer }
            function script:Get-PantheonRelayInfo { param($Settings, $NowMs) [void]$global:calls.Add(@{ path = '/v1/info'; body = '' }); return @{ ok = $true; url = 'https://relay.example.test'; info = '{"tiles":' + $global:open + ',"privacy":"https://relay.example.test/privacy","termsVersion":' + $global:text + '}' } }
        }
    }
    function Ready([hashtable]$sets) { [IO.File]::WriteAllText((Join-Path $scratch 'tiles/share-ready.json'), (ConvertTo-Json -Depth 8 -Compress -InputObject @{ sets = $sets })) }
    # (No pipeline: Windows PowerShell writes a list that came through one as { value, Count }.)
    $twoDoors = @(@(400, 150, 0, 40, 2), @(0, 150, 180, 40, 1))
    function Tile([string]$ref, [int]$q, [int]$full = 0, [int]$doors = 1) { return @{ ref = $ref; name = ''; scale = 0; outline = @(0, 0, 400, 0, 0, 300, -400, 0); walls = @(, @(10, 10, 40, 0)); doors = $twoDoors[0..($doors - 1)]; q = $q; full = $full; looks = 9; missions = 2; squad = 'Bo'; at = 12345 } }
    function Go([long]$at) { return (Send-PantheonTileShare -Settings $S -NowMs $at) }
    function Posts { return , @($global:calls | Where-Object { $_.path -eq '/v1/tiles' }) }
    function State { return (Get-PantheonTileShareState -Settings $S) }

    Check 'no notice while there is nothing to send' (-not (State).notice)
    $tiny = Tile 'eeeeeeeeeeee' 99; $tiny.outline = @(0, 0, 30, 0, 0, 30, -30, 0); $odd = Tile 'not a ref' 99
    Ready @{ Tiny = @(, $tiny) }
    Check 'nor when the only room is too small to know again' (-not (State).notice)
    Ready @{ Tiny = @(, $tiny); Odd = @(, $odd); CorpusShip = @((Tile 'aaaaaaaaaaaa' 80), (Tile 'bbbbbbbbbbbb' 60)); Grineer_Galleon = @(, (Tile 'cccccccccccc' 70)) }
    Check 'then the notice is due' ((State).notice -and -not (State).ask)
    $asks = { param($r, $z) & (Get-Module Pantheon.TileShare) { param($r, $z) Test-PantheonTileShareAsk -Region $r -Zone $z } $r $z }
    Check 'asked first: by region, or by time zone, or when nothing is known' ((& $asks @('DE', 'US') 'x') -and (& $asks @('US', 'GB') 'x') -and (& $asks @('US') 'Romance Standard Time') -and (& $asks @('', '') 'x') -and -not (& $asks @('US', '') 'Mountain Standard Time') -and -not (& $asks @('JP') 'Tokyo Standard Time'))
    $env:PANTHEON_TILE_REGION = 'FR'
    Set-PantheonTileShareSeen -Settings $S -NowMs ($T - 100 * $H)
    Check 'there, a notice that was only seen is no yes' ((State).ask -and (State).notice -and (Go $T) -eq 'notice' -and $calls.Count -eq 0)
    Set-PantheonTileShareSeen -Settings $S -NowMs $T -Answer 'no'
    Check 'a no sends nothing and is not asked again' (-not (State).notice -and (Go ($T + 99 * $H)) -eq 'no' -and $calls.Count -eq 0)
    Set-PantheonTileShareSeen -Settings $S -NowMs $T -Answer 'yes'
    Check 'a yes waits a day' ((State).answer -eq 'yes' -and (Go ($T + 23 * $H)) -eq 'wait' -and $calls.Count -eq 0)
    Remove-Item -LiteralPath (Join-Path $scratch 'tiles/share.json'); $env:PANTHEON_TILE_REGION = 'US'
    Check 'nothing goes before the notice, not even a look at the relay' ((Go $T) -eq 'notice' -and $calls.Count -eq 0) $calls.Count
    Set-PantheonTileShareSeen -Settings $S -NowMs $T
    Check 'nor in the day after it' ((Go ($T + 23 * $H)) -eq 'wait' -and $calls.Count -eq 0 -and -not (State).notice)

    if ($Relay) {
        Check 'the real relay keeps a tileset' ((Go ($T + 25 * $H)) -eq 'sent')
        Check 'and the next one hours later' ((Go ($T + 26 * $H)) -eq 'wait' -and (Go ($T + 30 * $H)) -eq 'sent' -and (State).tiles -eq 3) (State).tiles
        Set-PantheonTileShareForget -Settings $S
        Check 'and deletes them' ((Go ($T + 40 * $H)) -eq 'deleted' -and (State).tiles -eq 0)
    } else {
        $global:open = 'false'
        Check 'nothing goes to a relay that takes no tiles' ((Go ($T + 25 * $H)) -eq 'closed' -and (Posts).Count -eq 0)
        $global:open = 'true'; $global:text = 19
        Check 'nor while its privacy notice is an older one' ((Go ($T + 50 * $H)) -eq 'closed' -and (Posts).Count -eq 0)
        $global:text = 20; $t0 = $T + 75 * $H
        Check 'one tileset goes' ((Go $t0) -eq 'sent' -and (Posts).Count -eq 1)
        Check 'the next one only hours later' ((Go ($t0 + $H)) -eq 'wait' -and (Go ($t0 + 5 * $H)) -eq 'sent' -and (Posts).Count -eq 2)
        $a = (Posts)[0].body | ConvertFrom-Json; $b = (Posts)[1].body | ConvertFrom-Json
        Check 'under two tags with nothing in common' ($a.set -ne $b.set -and $a.tag -match '^[A-Za-z0-9_-]{43}$' -and $a.tag -ne $b.tag)
        Check 'with the known fields alone' ((@($a.PSObject.Properties.Name) -join ',') -eq 'v,tag,set,tiles' -and (@($a.tiles[0].PSObject.Properties.Name) -join ',') -eq 'ref,name,scale,outline,walls,doors,q,full,looks,missions') (@($a.tiles[0].PSObject.Properties.Name) -join ',')
        Check 'nothing again while nothing is better' ((Go ($t0 + 60 * $H)) -eq 'nothing')
        Ready @{ CorpusShip = @((Tile 'aaaaaaaaaaaa' 83), (Tile 'bbbbbbbbbbbb' 60)) }
        Check 'a slightly better tile does not go' ((Go ($t0 + 61 * $H)) -eq 'nothing')
        Ready @{ CorpusShip = @((Tile 'aaaaaaaaaaaa' 90), (Tile 'bbbbbbbbbbbb' 60)) }
        $tag = $(if ($a.set -eq 'CorpusShip') { $a.tag } else { $b.tag })
        Check 'a clearly better one does, under the same tag' ((Go ($t0 + 62 * $H)) -eq 'sent' -and ((Posts)[2].body | ConvertFrom-Json).tag -eq $tag)
        Ready @{ CorpusShip = @((Tile 'aaaaaaaaaaaa' 90 1), (Tile 'bbbbbbbbbbbb' 60)) }
        Check 'a tile that became whole goes, at the same score' ((Go ($t0 + 87 * $H)) -eq 'sent')
        Ready @{ CorpusShip = @((Tile 'aaaaaaaaaaaa' 90 1 2), (Tile 'bbbbbbbbbbbb' 60)) }
        Check 'and a finished tile goes for a new door alone, once' ((Go ($t0 + 112 * $H)) -eq 'sent' -and ((Posts)[4].body | ConvertFrom-Json).tiles[0].doors.Count -eq 2 -and (Go ($t0 + 137 * $H)) -eq 'nothing')
        $vault = @{ kind = 'spy-vault'; mission = 'MT_INTEL'; label = 'A'; by = ''; n = 3; of = 4; at = @(5, -9); day = 'x'; gone = @(, @(9, 9)); spots = @(@(5, -9, 3), @(40, 2, 7), @(-60, 8, 0), @(1, 2)) }; $mine = Tile 'aaaaaaaaaaaa' 90 1 2; $low = Tile 'gggggggggggg' 99; $low.tagsOnly = 1; $low.tags = @(, $vault)
        $mine.tags = @($vault, @{ kind = 'extraction'; by = 'yes'; n = 0; of = 0 }, @{ kind = 'start'; by = 'no'; n = 2; of = 2 }, @{ kind = 'Come here'; n = 1; of = 1 }, @{ kind = 'start'; mission = 'MT_SURVIVAL'; label = ''; by = 'yes'; n = 1; of = 1 }); Ready @{ CorpusShip = @($mine, $low) }
        $did = Go ($t0 + 162 * $H); $last = (Posts)[5].body
        Check 'a tile goes again for a new tag: only those missions showed, with their known fields and the places missions showed, and no tile that is there for its tags alone' ($did -eq 'sent' -and $last -cmatch [regex]::Escape('"missions":2,"tags":[{"kind":"spy-vault","mission":"MT_INTEL","label":"A","n":3,"of":4,"at":[5,-9],"spots":[[5,-9,3],[40,2,3]]},{"kind":"start","mission":"MT_SURVIVAL","n":1,"of":1}]}]}') -and $last -notmatch 'gggg' -and (Go ($t0 + 187 * $H)) -eq 'nothing') "$did $last"
        $many = @{}; foreach ($i in 1..6) { $many["Set$i"] = @(, (Tile ('dddddddddd' + '0' + $i) 70)) }; Ready $many
        $day = [long]([Math]::Floor(($t0 + 200 * $H) / (24 * $H)) * 24 * $H); $sent = 0; foreach ($hr in 0..23) { if ((Go ($day + $hr * $H)) -eq 'sent') { $sent++ } }
        Check 'three tilesets a day at most' ($sent -eq 3) $sent
        $global:answer = @{ status = 429; text = '{"error":"limit"}' }; $t1 = $day + 24 * $H
        Check 'turned away, it waits a day' ((Go $t1) -eq 'failed' -and (Go ($t1 + 23 * $H)) -eq 'wait')
        $global:answer = @{ status = 0; text = '' }; Set-PantheonTileShareForget -Settings $S
        Check 'a deletion that fails stays asked for' ((Go ($t1 + 25 * $H)) -eq 'failed' -and (State).deleting)
        $global:answer = @{ status = 200; text = '{"ok":true}' }; $global:calls.Clear(); Set-PantheonTileShareSeen -Settings $S -NowMs $t1 -Answer 'no'
        Check 'and goes later, also after a no' ((Go ($t1 + 27 * $H)) -eq 'deleted' -and -not (State).deleting)
        Set-PantheonTileShareSeen -Settings $S -NowMs $t1 -Answer 'yes'
        $gone = ($calls[0].body | ConvertFrom-Json).list
        Check 'for every tileset sent or tried, by its own tag' ($gone.Count -eq 6 -and @($gone | Where-Object { $_.set -eq 'CorpusShip' })[0].tag -eq $tag) $gone.Count
        Ready @{ CorpusShip = @(, (Tile 'aaaaaaaaaaaa' 99)) }; $global:answer = @{ status = 200; text = '{"ok":true,"kept":1}' }
        Check 'a deleted tile never goes again, however good' ((Go ($t1 + 59 * $H)) -eq 'nothing')
        Ready @{ CorpusShip = @((Tile 'aaaaaaaaaaaa' 99), (Tile 'ffffffffffff' 90)) }
        Check 'what goes after a deletion has a new tag' ((Go ($t1 + 60 * $H)) -eq 'sent' -and ((Posts)[0].body | ConvertFrom-Json).tag -ne $tag -and @(((Posts)[0].body | ConvertFrom-Json).tiles).Count -eq 1)
        [IO.File]::WriteAllText((Join-Path $scratch 'tiles/share.json'), '{broken'); $threw = $false; try { [void](Go ($t1 + 90 * $H)) } catch { $threw = $true }
        Check 'a broken record sends nothing and is not replaced' ($threw -and (State).problem -and [IO.File]::ReadAllText((Join-Path $scratch 'tiles/share.json')) -eq '{broken')
    }
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force }
"$($script:n - $script:bad) of $script:n tile sending checks passed"
exit [int][bool]$script:bad
