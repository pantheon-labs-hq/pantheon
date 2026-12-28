# Pantheon trade prices: what players pay each other for one item (session s52; Windows PowerShell 5.1).
#
# What it does: gives Seshat the going platinum price of a tradeable item, from the community trading site
# warframe.market's public figures:
#   https://api.warframe.market/v1/items/<item>/statistics
#   { payload: { statistics_closed: { "48hours": [...], "90days": [{ datetime, volume, min_price, max_price, median, ... }] } } }
# When it asks: only when the player presses "Get prices" in Seshat, with the "trade prices" setting on, one item a
# request. An answer is kept for six hours (<data>\market\<item>.json), "no such item" for a day.
# What it sends: one plain request per item, client name "Pantheon", the item's public name in the address and
# nothing about the player. At least 0.4 seconds between requests; after a failure nothing is asked for ten minutes.
# Every outside request is logged (logs\requests.jsonl).
# What it refuses: an item name that is not plain words, an answer over 1 MB or not in the shape above. Only numbers
# are kept.
# Tests: PANTHEON_MARKET points at a folder of made-up <item>.json files; 'off' never asks.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends

# (normalise, 2026-12-19) The adapter's standard form. Each answer becomes, besides the shape Seshat reads today (price):
#   form = { id (DE's game id, or ''), slug, variant { rank (0-based mod/arcane rank, or null), set, refinement },
#            window ('7d' kept figures, '1d' WFCD's daily list), median<window>, low<window>, high<window>, volume<window>,
#            days, ranks [ { rank, median<window>, low<window>, high<window>, volume<window> } ], source, readAt (unix ms) }
# Prices are in platinum, as numbers. The id comes from one slug-to-id table made from the kept catalogue (DE's own
# export, helper\Pantheon.Catalogue.psm1); an item it cannot place is kept aside with the reason (unmatched), never
# guessed. Order types, platforms and player states, when an answer carries them, are the shared vocabulary's
# marketOrder, marketPlatform and marketStatus codes.
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Catalogue.psm1')
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Vocab.psm1')
$script:MarketFormVersion = 2
$script:MarketIds = @{ build = ''; table = $null }

$script:MarketUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:MarketMaxBytes = 1MB
$script:MarketKeepMs = 21600000L
$script:MarketNoneMs = 86400000L
$script:MarketPauseMs = 600000L
$script:MarketGapMs = 400
$script:MarketFailedAt = 0L
$script:MarketLastAt = 0L
# (perf pass 3, 2026-12-18) The prices are asked on the helper's thread, one item a request. With the site not
# answering, the first item waited 20 s for the daily list and 20 s more for warframe.market, and every other answer
# to the page waited behind it. The wait for an answer to begin is now 10 s (each answer is a few KB to 70 KB). The
# pause after a failure (ten minutes, above) and the gap between requests are as they were. While paused, a price
# kept from before is given with kept = true and the reason, so the page can say it is an older one.
$script:MarketTimeoutSec = 10
$script:MarketName = "^[A-Za-z0-9][A-Za-z0-9 '&.\-]{1,79}$"

Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move (Move-PantheonMarketOneStep)
function Move-PantheonMarketOneStep {
    # (2026-12-23, one-step writers) -From put in -To's place in one step: Windows' replacing move (MoveFileEx with
    # replace-existing, through Microsoft.VisualBasic's FileSystem.MoveFile), also when there is no file yet. File.Replace
    # is two steps for anyone looking (the old file renamed away, then the new one in), and left no file for a moment at
    # nearly every write (see Move-PantheonFileIntoPlace, Pantheon.Account.psm1). With -Prev, the file it replaces is
    # copied there first. A copy or move refused while someone has the file open (5, 32) is tried again, 10 times
    # about 50 ms apart, unevenly (2026-12-27): five even waits were at times all met by whatever looks at the file.
    param([string]$From, [string]$To, [string]$Prev = '')
    for ($i = 1; ; $i++) {
        try {
            if ($Prev -and [System.IO.File]::Exists($To)) { [System.IO.File]::Copy($To, $Prev, $true) }
            [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($From, $To, $true); return
        }
        catch {
            # (one catch clause, the kind asked inside: see the code rule in Test-Pantheon.ps1)
            $ex = $_.Exception.GetBaseException()
            if ($i -ge 10 -or -not ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }
            Start-Sleep -Milliseconds (Get-Random -Minimum 10 -Maximum 91)
        }
    }
}
function Get-PantheonMarketSource {
    $base = $env:PANTHEON_MARKET
    if (-not $base) { $base = 'https://api.warframe.market/v1/items' }
    if ($base -eq 'off') { return $null }
    return $base
}

function Get-PantheonMarketUrlName {
    # "Rhino Prime Neuroptics Blueprint" -> "rhino_prime_neuroptics_blueprint". Returns '' for a name that is not plain words.
    param([string]$Name)
    $n = ([string]$Name).Trim()
    if ($n -notmatch $script:MarketName) { return '' }
    $u = $n.ToLowerInvariant().Replace('&', 'and').Replace("'", '').Replace('.', '')
    $u = [regex]::Replace($u, '[ \-]+', '_').Trim('_')
    if ($u -notmatch '^[a-z0-9_]{2,90}$') { return '' }
    return $u
}

function Write-PantheonMarketLog {
    param($Settings, [string]$Url, [bool]$Ok, [long]$Bytes, [string]$Problem)
    try {
        $logDir = Join-Path $Settings.DataRoot 'logs'
        if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        $entry = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); url = $Url; ok = $Ok; bytes = $Bytes; problem = $Problem }
        [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), (($entry | ConvertTo-Json -Compress) + "`n"), $script:MarketUtf8)
    } catch { }
}

function Get-PantheonMarketProp {
    param($Object, [string]$Name)
    if ($null -eq $Object -or $Object -is [string] -or $Object -is [ValueType]) { return $null }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function ConvertTo-PantheonMarketPrice {
    # The last seven days of finished trades (the last two days when the longer list is empty), as plain numbers:
    # @{ median (weighted by how many traded); low; high; volume; days }. $null when nothing was traded or the shape is wrong.
    # -Rank: the figures of that mod or arcane rank (0-based, as the site counts) instead of the unranked ones.
    param($Parsed, [int]$Rank = 0)
    $closed = Get-PantheonMarketProp (Get-PantheonMarketProp $Parsed 'payload') 'statistics_closed'
    if ($null -eq $closed) { throw 'The answer is not in the expected shape' }
    $rows = @(Get-PantheonMarketProp $closed '90days')
    if ($rows.Count -eq 0 -or $null -eq $rows[0]) { $rows = @(Get-PantheonMarketProp $closed '48hours') }
    $use = New-Object System.Collections.ArrayList
    foreach ($r in $rows) {
        if ($null -eq $r) { continue }
        # A mod's or arcane's figures come once per rank: only the unranked ones count here.
        $rowRank = Get-PantheonMarketProp $r 'mod_rank'
        if ($null -ne $rowRank -and ($rowRank -isnot [ValueType] -or [double]$rowRank -ne $Rank)) { continue }
        if ($null -eq $rowRank -and $Rank -ne 0) { continue }
        $m = Get-PantheonMarketProp $r 'median'; $v = Get-PantheonMarketProp $r 'volume'
        if ($m -isnot [ValueType] -or $v -isnot [ValueType]) { continue }
        if ([double]$m -le 0 -or [double]$m -gt 1000000 -or [double]$v -le 0 -or [double]$v -gt 10000000) { continue }
        $lo = Get-PantheonMarketProp $r 'min_price'; $hi = Get-PantheonMarketProp $r 'max_price'
        [void]$use.Add(@{ median = [double]$m; volume = [double]$v
            low = $(if ($lo -is [ValueType] -and [double]$lo -gt 0) { [double]$lo } else { [double]$m })
            high = $(if ($hi -is [ValueType] -and [double]$hi -gt 0) { [double]$hi } else { [double]$m }) })
    }
    if ($use.Count -eq 0) { return $null }
    $last = @($use | Select-Object -Last 7)
    $sum = 0.0; $vol = 0.0; $low = [double]::MaxValue; $high = 0.0
    foreach ($r in $last) { $sum += $r.median * $r.volume; $vol += $r.volume; if ($r.low -lt $low) { $low = $r.low }; if ($r.high -gt $high) { $high = $r.high } }
    return [ordered]@{ median = [Math]::Round($sum / $vol, 1); low = [Math]::Round($low, 1); high = [Math]::Round($high, 1); volume = [long]$vol; days = $last.Count }
}

function Get-PantheonMarketRanks {
    # The mod or arcane ranks an answer gives figures for (0-based, lowest first); @(0) for an item with no ranks.
    param($Parsed)
    $closed = Get-PantheonMarketProp (Get-PantheonMarketProp $Parsed 'payload') 'statistics_closed'
    $seen = @{}
    foreach ($list in @((Get-PantheonMarketProp $closed '90days'), (Get-PantheonMarketProp $closed '48hours'))) {
        foreach ($r in @($list)) { $k = Get-PantheonMarketProp $r 'mod_rank'; if ($k -is [ValueType] -and [double]$k -ge 0 -and [double]$k -le 30 -and [double]$k -eq [Math]::Floor([double]$k)) { $seen[[int]$k] = $true } }
    }
    if (-not $seen.Count) { return @(0) }
    return @($seen.Keys | Sort-Object)
}

function Get-PantheonMarketIdTable {
    # The one slug-to-id table, made from the kept catalogue of a game build (DE's export): slug -> @{ id; variant } for
    # each name only one item has; a slug two items share is kept aside as @{ id = ''; reason }. Made once a build.
    # Relics: the market lists a relic once; its id is the Intact one (refinement Bronze), the others are its variants.
    param([string]$DataRoot, [string]$Build)
    if ($script:MarketIds.table -and $script:MarketIds.build -ceq $Build) { return $script:MarketIds.table }
    $kept = $(if ($Build) { Read-PantheonCatalogueCache -DataRoot $DataRoot -Build $Build } else { $null })
    if (-not $kept) { return $null }
    $byslug = @{}
    foreach ($row in @($kept.catalogue.rows)) {
        if (-not $row -or -not $row.name -or -not $row.id) { continue }
        $slug = Get-PantheonMarketUrlName -Name ([string]$row.name)
        if (-not $slug) { continue }
        if (-not $byslug.ContainsKey($slug)) { $byslug[$slug] = New-Object System.Collections.ArrayList }
        [void]$byslug[$slug].Add([string]$row.id)
    }
    $table = @{}
    foreach ($slug in $byslug.Keys) {
        $ids = @($byslug[$slug] | Select-Object -Unique)
        if ($ids.Count -gt 1) {
            $intact = @($ids | Where-Object { $_ -match '/Projections/.*Bronze$' })
            if ($intact.Count -eq 1) { $table[$slug] = @{ id = $intact[0]; variant = @{ refinement = 'Bronze' } }; continue }
            $table[$slug] = @{ id = ''; reason = ('more than one item is called this (' + $ids.Count + ')') }; continue
        }
        $table[$slug] = @{ id = $ids[0]; variant = @{} }
    }
    $script:MarketIds = @{ build = $Build; table = $table }
    return $table
}

function Find-PantheonMarketId {
    # A market slug to the game's id: @{ id; variant @{ set; refinement }; reason } (id '' and the reason when it cannot
    # be placed). A set is a variant of the item it makes ("rhino_prime_set" is Rhino Prime's set); the site's own
    # "blueprint" ending is tried both ways, as the price route does.
    param($Table, [string]$Slug)
    if ($null -eq $Table) { return @{ id = ''; variant = @{}; reason = 'the game data has not been read yet' } }
    foreach ($s in @($Slug, $(if ($Slug -match '_blueprint$') { $Slug -replace '_blueprint$', '' } else { $Slug + '_blueprint' }))) {
        if ($Table.ContainsKey($s)) { $t = $Table[$s]; if ($t.id) { return @{ id = $t.id; variant = $t.variant; reason = '' } } else { return @{ id = ''; variant = @{}; reason = $t.reason } } }
    }
    if ($Slug -match '^(.+)_set$' -and $Table.ContainsKey($Matches[1]) -and $Table[$Matches[1]].id) { return @{ id = $Table[$Matches[1]].id; variant = @{ set = $true }; reason = '' } }
    return @{ id = ''; variant = @{}; reason = 'not in the game data' }
}

function ConvertTo-PantheonMarketForm {
    # The standard form of one answer (see the top of this file). Parsed: the site's statistics answer, or $null with
    # Daily (@{ median; volume } from WFCD's list). Rank: the rank the figures at the top level are for.
    param($Parsed, $Daily, [string]$Slug, $Place, [long]$ReadAt, [int]$Rank = 0)
    $w = $(if ($Daily) { '1d' } else { '7d' })
    $form = [ordered]@{ id = [string]$Place.id; slug = $Slug; variant = [ordered]@{ rank = $null; set = [bool]($Place.variant -and $Place.variant['set']); refinement = $(if ($Place.variant -and $Place.variant['refinement']) { [string]$Place.variant['refinement'] } else { '' }) }
        window = $w; days = 0; ranks = @(); source = $(if ($Daily) { 'warframe.market, daily list by WFCD' } else { 'warframe.market' }); readAt = $ReadAt; unmatched = [string]$Place.reason }
    $put = {
        param($to, $p)
        $to["median$w"] = $(if ($p) { [double]$p.median } else { $null }); $to["low$w"] = $(if ($p) { [double]$p.low } else { $null })
        $to["high$w"] = $(if ($p) { [double]$p.high } else { $null }); $to["volume$w"] = $(if ($p) { [long]$p.volume } else { 0 })
    }
    if ($Daily) {
        & $put $form @{ median = $Daily.median; low = $Daily.median; high = $Daily.median; volume = $Daily.volume }; $form.days = 1
        return $form
    }
    $ranks = @(Get-PantheonMarketRanks -Parsed $Parsed)
    if ($ranks.Count -gt 1 -or $ranks[0] -ne 0) { $form.variant.rank = $Rank }
    $top = $null
    foreach ($k in $ranks) {
        $p = $null; try { $p = ConvertTo-PantheonMarketPrice -Parsed $Parsed -Rank $k } catch { $p = $null }
        $one = [ordered]@{ rank = $k }; & $put $one $p
        if ($ranks.Count -gt 1 -or $k -ne 0) { $form.ranks += $one }
        if ($k -eq $Rank) { $top = $p }
    }
    & $put $form $top; $form.days = $(if ($top) { [int]$top.days } else { 0 })
    return $form
}

function Get-PantheonMarketAnswer {
    # One request for one item. Returns @{ state = 'ok' | 'none' | 'failed'; price; problem }.
    param($Settings, [string]$Base, [string]$Url, [long]$NowMs)
    $isWeb = ($Base -match '^https?://')
    $source = $(if ($isWeb) { $Base.TrimEnd('/') + '/' + $Url + '/statistics' } else { Join-Path $Base ($Url + '.json') })
    $problem = ''; $bytes = 0L; $price = $null; $none = $false; $parsed = $null
    try {
        if ($isWeb) {
            $since = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $script:MarketLastAt
            if ($since -ge 0 -and $since -lt $script:MarketGapMs) { Start-Sleep -Milliseconds ($script:MarketGapMs - [int]$since) }
            $script:MarketLastAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            try { $answer = Invoke-PantheonWebRead -Uri $source -TimeoutSec $script:MarketTimeoutSec -UserAgent 'Pantheon' -MaxBytes $script:MarketMaxBytes }
            catch [System.Net.WebException] {
                $resp = $_.Exception.Response
                if ($resp -and [int]$resp.StatusCode -eq 404) { $none = $true } else { throw }
            }
            if (-not $none) { $raw = $answer.RawContentStream.ToArray() }
        } else {
            if (-not (Test-Path -LiteralPath $source)) { $none = $true }
            else {
                if ((Get-Item -LiteralPath $source).Length -gt $script:MarketMaxBytes) { throw 'The answer is too large' }
                $raw = [System.IO.File]::ReadAllBytes($source)
            }
        }
        if (-not $none) {
            $bytes = $raw.Length
            if ($bytes -gt $script:MarketMaxBytes) { throw 'The answer is too large' }
            $parsed = $script:MarketUtf8.GetString($raw) | ConvertFrom-Json
            $price = ConvertTo-PantheonMarketPrice -Parsed $parsed
        }
    } catch { $problem = $_.Exception.Message }
    Write-PantheonMarketLog -Settings $Settings -Url $(if ($isWeb) { $source } else { 'file' }) -Ok (-not $problem) -Bytes $bytes -Problem $(if ($none) { 'no such item' } else { $problem })
    if ($problem) { return @{ state = 'failed'; price = $null; problem = $problem; parsed = $null } }
    if ($none) { return @{ state = 'none'; price = $null; problem = ''; parsed = $null } }
    return @{ state = 'ok'; price = $price; problem = ''; parsed = $parsed }
}

# s58 (planning note 38): the daily list of Prime prices. WFCD (the community group behind warframestat.us and
# WFInfo) publishes one list of every Prime part and set with yesterday's average price from warframe.market:
#   https://api.warframestat.us/wfinfo/prices   [{ name, yesterday_vol, today_vol, custom_avg }] (numbers as text)
# One request (about 70 KB) answers every Prime part, so "Get prices" asks warframe.market itself only for the rest
# (mods, arcanes, other items). The list is kept twelve hours (<data>\market\_prime-list.json); after a failure it
# is not asked for ten minutes and the item goes to warframe.market as before. Same setting, same request log.
# Tests: PANTHEON_PRIME_PRICES is a file of made-up rows or 'off'; when it is not set and PANTHEON_MARKET is a
# folder, the file is <PANTHEON_MARKET>\wfinfo-prices.json, so a test run never asks the internet.
$script:PrimeKeepMs = 43200000L
$script:PrimeMaxBytes = 2MB
$script:PrimeList = $null
$script:PrimeFailedAt = 0L
# (perf pass 3) Why the list in use is an older one ('' when it is the current one), for the page.
$script:PrimeListProblem = ''

function Get-PantheonPrimeListSource {
    $own = $env:PANTHEON_PRIME_PRICES
    if ($own) { if ($own -eq 'off') { return $null }; return $own }
    $market = $env:PANTHEON_MARKET
    if ($market) {
        if ($market -eq 'off') { return $null }
        if ($market -notmatch '^https?://') { return (Join-Path $market 'wfinfo-prices.json') }
    }
    return 'https://api.warframestat.us/wfinfo/prices'
}

function ConvertTo-PantheonPrimeList {
    # The list's rows -> @{ <name in lower case> = @{ median; volume } }. Rows that are not a plain name with a
    # sensible price are dropped; an answer that is not a list is a problem.
    param($Parsed)
    if ($Parsed -isnot [System.Array]) { throw 'The price list is not in the expected shape' }
    $map = @{}
    $num = { param($v) $d = 0.0; if ($v -is [ValueType]) { return [double]$v }; if ([double]::TryParse([string]$v, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$d)) { return $d }; return $null }
    foreach ($r in $Parsed) {
        $name = [string](Get-PantheonMarketProp $r 'name')
        if (-not $name -or $name -notmatch $script:MarketName) { continue }
        $avg = & $num (Get-PantheonMarketProp $r 'custom_avg'); $vol = & $num (Get-PantheonMarketProp $r 'yesterday_vol')
        if ($null -eq $avg -or $avg -le 0 -or $avg -gt 1000000) { continue }
        if ($null -eq $vol -or $vol -lt 0 -or $vol -gt 10000000) { $vol = 0 }
        $map[$name.Trim().ToLowerInvariant()] = @{ median = [Math]::Round($avg, 1); volume = [long]$vol }
    }
    return $map
}

function Get-PantheonPrimeList {
    # The daily list as a map (see ConvertTo-PantheonPrimeList), or $null when there is none to use.
    param($Settings, [long]$NowMs)
    $script:PrimeListProblem = ''
    $source = Get-PantheonPrimeListSource
    if (-not $source) { return $null }
    if ($script:PrimeList -and ($NowMs - $script:PrimeList.fetchedAt) -ge 0 -and ($NowMs - $script:PrimeList.fetchedAt) -lt $script:PrimeKeepMs -and $script:PrimeList.source -eq $source) { return $script:PrimeList.map }
    $path = Join-Path (Join-Path $Settings.DataRoot 'market') '_prime-list.json'
    $kept = $null
    if (Test-Path -LiteralPath $path) {
        try {
            $k = [System.IO.File]::ReadAllText($path, $script:MarketUtf8) | ConvertFrom-Json
            $kept = @{ fetchedAt = [long]$k.fetchedAt; source = [string]$k.source; map = (ConvertTo-PantheonPrimeList -Parsed @($k.rows)) }
        } catch { $kept = $null }
    }
    if ($kept -and $kept.source -eq $source -and ($NowMs - $kept.fetchedAt) -ge 0 -and ($NowMs - $kept.fetchedAt) -lt $script:PrimeKeepMs) { $script:PrimeList = $kept; return $kept.map }
    $stale = $(if ($kept -and $kept.source -eq $source) { $kept.map } else { $null })
    # (perf pass 3) An older list given in place of a new one is the one in use (its time is the answer's fetchedAt;
    # before, a price from it failed for want of a list in memory), and why is said.
    if ($stale) { $script:PrimeList = $kept }
    if ($script:PrimeFailedAt -gt 0 -and ($NowMs - $script:PrimeFailedAt) -lt $script:MarketPauseMs) {
        if ($stale) { $script:PrimeListProblem = 'The daily price list was not read just now; Pantheon asks again within ten minutes' }
        return $stale
    }
    $isWeb = ($source -match '^https?://')
    $problem = ''; $bytes = 0L; $rows = $null
    try {
        if ($isWeb) { $raw = (Invoke-PantheonWebRead -Uri $source -TimeoutSec $script:MarketTimeoutSec -UserAgent 'Pantheon' -MaxBytes $script:PrimeMaxBytes).RawContentStream.ToArray() }
        else {
            if (-not (Test-Path -LiteralPath $source)) { return $stale }
            if ((Get-Item -LiteralPath $source).Length -gt $script:PrimeMaxBytes) { throw 'The price list is too large' }
            $raw = [System.IO.File]::ReadAllBytes($source)
        }
        $bytes = $raw.Length
        if ($bytes -gt $script:PrimeMaxBytes) { throw 'The price list is too large' }
        $rows = $script:MarketUtf8.GetString($raw) | ConvertFrom-Json
        $map = ConvertTo-PantheonPrimeList -Parsed $rows
        if ($map.Count -eq 0) { throw 'The price list has no prices' }
    } catch { $problem = $_.Exception.Message }
    Write-PantheonMarketLog -Settings $Settings -Url $(if ($isWeb) { $source } else { 'file' }) -Ok (-not $problem) -Bytes $bytes -Problem $problem
    if ($problem) {
        $script:PrimeFailedAt = $NowMs
        if ($stale) { $script:PrimeListProblem = ('The daily price list was not read just now (' + $problem + '); Pantheon asks again within ten minutes') }
        return $stale
    }
    $script:PrimeFailedAt = 0L
    # Only the numbers are kept: name, average and how many sold, one row each.
    $keepRows = @($map.GetEnumerator() | ForEach-Object { [ordered]@{ name = $_.Key; custom_avg = $_.Value.median; yesterday_vol = $_.Value.volume } })
    $root = Split-Path $path
    if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
    [System.IO.File]::WriteAllText($path + '.part', ([ordered]@{ fetchedAt = $NowMs; source = $source; rows = $keepRows } | ConvertTo-Json -Depth 4 -Compress), $script:MarketUtf8)
    Move-PantheonFileOver -From ($path + '.part') -To $path
    $script:PrimeList = @{ fetchedAt = $NowMs; source = $source; map = $map }
    return $map
}

function Find-PantheonPrimePrice {
    # One name in the daily list, with or without " Blueprint" at the end (the per-item route tries both too).
    param($Map, [string]$Name)
    if (-not $Map) { return $null }
    $n = ([string]$Name).Trim().ToLowerInvariant()
    if ($Map.ContainsKey($n)) { return $Map[$n] }
    $other = $(if ($n -match ' blueprint$') { $n -replace ' blueprint$', '' } else { $n + ' blueprint' })
    if ($Map.ContainsKey($other)) { return $Map[$other] }
    return $null
}

function Get-PantheonMarketPrice {
    # What the page gets for one item name:
    #   @{ ok; setting; name; price (@{ median; low; high; volume; days } or $null = nobody traded it or no such item);
    #      known (the site has the item); fetchedAt; problem; credit; kept (perf pass 3: the price is one kept from before,
    #      given because the source could not be asked now; problem says why);
    #      (normalise) id and unmatched (the game's id, or '' with the reason), form (the standard form, top of file) }
    # Build: the game build whose kept catalogue places the item (the helper's current one).
    param($Settings, [string]$Name, [long]$NowMs, [string]$Setting, [string]$Build = '')
    $out = [ordered]@{ ok = $true; setting = 'on'; name = ([string]$Name).Trim(); price = $null; known = $false; fetchedAt = 0L; problem = ''; credit = 'warframe.market'; kept = $false; id = ''; unmatched = ''; form = $null }
    if ($Setting -ne 'on') { $out.setting = 'off'; return $out }
    $url = Get-PantheonMarketUrlName -Name $Name
    if (-not $url) { $out.ok = $false; $out.problem = 'Send the plain name of one item'; return $out }
    $root = Join-Path $Settings.DataRoot 'market'
    $path = Join-Path $root ($url + '.json')
    # Where the item is in the game data: one table a build, from DE's export; never a guess.
    $place = Find-PantheonMarketId -Table (Get-PantheonMarketIdTable -DataRoot $Settings.DataRoot -Build $Build) -Slug $url
    $out.id = [string]$place.id; $out.unmatched = [string]$place.reason
    # The kept answer (a file of any earlier shape is read too); a spoiled file is read from its .prev.
    $kept = $null
    foreach ($kp in @($path, ($path + '.prev'))) {
        if ($kept -or -not (Test-Path -LiteralPath $kp)) { continue }
        try { $kept = [System.IO.File]::ReadAllText($kp, $script:MarketUtf8) | ConvertFrom-Json } catch { $kept = $null }
        if ($kept -and -not $kept.PSObject.Properties['fetchedAt']) { $kept = $null }
    }
    $fill = {
        param($k)
        $out.fetchedAt = [long]$k.fetchedAt; $out.known = [bool]$k.known
        $p = Get-PantheonMarketProp $k 'price'
        if ($p) { $out.price = [ordered]@{ median = [double]$p.median; low = [double]$p.low; high = [double]$p.high; volume = [long]$p.volume; days = [int]$p.days } }
        $f = Get-PantheonMarketProp $k 'form'
        if ($f) { $out.form = $f; $out.form.id = $out.id; $out.form.unmatched = $out.unmatched }
    }
    if ($kept) {
        $age = $NowMs - [long]$kept.fetchedAt
        if ($age -ge 0 -and $age -lt $(if ($kept.known) { $script:MarketKeepMs } else { $script:MarketNoneMs })) { & $fill $kept; return $out }
    }
    # A Prime part or set: yesterday's average from the daily list, without asking warframe.market for it.
    $daily = Find-PantheonPrimePrice -Map (Get-PantheonPrimeList -Settings $Settings -NowMs $NowMs) -Name $Name
    if ($daily) {
        $out.known = $true; $out.fetchedAt = [long]$script:PrimeList.fetchedAt; $out.credit = 'warframe.market, daily list by WFCD'
        $out.price = [ordered]@{ median = [double]$daily.median; low = [double]$daily.median; high = [double]$daily.median; volume = [long]$daily.volume; days = 1; from = 'daily' }
        $out.form = ConvertTo-PantheonMarketForm -Daily @{ median = [double]$daily.median; volume = [long]$daily.volume } -Slug $url -Place $place -ReadAt $out.fetchedAt
        if ($script:PrimeListProblem) { $out.problem = $script:PrimeListProblem; $out.kept = $true }
        return $out
    }
    $base = Get-PantheonMarketSource
    if (-not $base) { if ($kept) { & $fill $kept }; return $out }
    if ($script:MarketFailedAt -gt 0 -and ($NowMs - $script:MarketFailedAt) -lt $script:MarketPauseMs) {
        if ($kept) { & $fill $kept; $out.kept = $true }
        $out.problem = 'The last try failed; trying again within ten minutes'; return $out
    }
    # A Warframe's part is listed with "blueprint" at the end and some things without: when the first name is not
    # there, the other is tried once.
    $other = $(if ($url -match '_blueprint$') { $url -replace '_blueprint$', '' } else { $url + '_blueprint' })
    $got = Get-PantheonMarketAnswer -Settings $Settings -Base $base -Url $url -NowMs $NowMs
    if ($got.state -eq 'none') { $got = Get-PantheonMarketAnswer -Settings $Settings -Base $base -Url $other -NowMs $NowMs }
    if ($got.state -eq 'failed') {
        $script:MarketFailedAt = $NowMs
        if ($kept) { & $fill $kept; $out.kept = $true }
        $out.problem = [string]$got.problem; return $out
    }
    $script:MarketFailedAt = 0L
    $form = $(if ($got.state -eq 'ok') { ConvertTo-PantheonMarketForm -Parsed $got.parsed -Slug $url -Place $place -ReadAt $NowMs } else { $null })
    $made = [ordered]@{ version = $script:MarketFormVersion; fetchedAt = $NowMs; known = ($got.state -eq 'ok'); price = $got.price; form = $form }
    if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
    # Atomically, the copy it replaces kept as .prev (normalise).
    [System.IO.File]::WriteAllText($path + '.part', ($made | ConvertTo-Json -Depth 6 -Compress), $script:MarketUtf8)
    Move-PantheonMarketOneStep -From ($path + '.part') -To $path -Prev ($path + '.prev')   # (2026-12-23) in one step
    & $fill ([System.IO.File]::ReadAllText($path, $script:MarketUtf8) | ConvertFrom-Json)
    return $out
}

Export-ModuleMember -Function Get-PantheonMarketPrice, Get-PantheonMarketUrlName, ConvertTo-PantheonMarketPrice, ConvertTo-PantheonMarketForm, Get-PantheonMarketIdTable, Find-PantheonMarketId, Get-PantheonMarketRanks, ConvertTo-PantheonPrimeList, Find-PantheonPrimePrice, Get-PantheonPrimeList
