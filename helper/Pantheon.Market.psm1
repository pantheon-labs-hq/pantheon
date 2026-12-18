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
    param($Parsed)
    $closed = Get-PantheonMarketProp (Get-PantheonMarketProp $Parsed 'payload') 'statistics_closed'
    if ($null -eq $closed) { throw 'The answer is not in the expected shape' }
    $rows = @(Get-PantheonMarketProp $closed '90days')
    if ($rows.Count -eq 0 -or $null -eq $rows[0]) { $rows = @(Get-PantheonMarketProp $closed '48hours') }
    $use = New-Object System.Collections.ArrayList
    foreach ($r in $rows) {
        if ($null -eq $r) { continue }
        # A mod's or arcane's figures come once per rank: only the unranked ones count here.
        $rank = Get-PantheonMarketProp $r 'mod_rank'
        if ($null -ne $rank -and [double]$rank -ne 0) { continue }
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

function Get-PantheonMarketAnswer {
    # One request for one item. Returns @{ state = 'ok' | 'none' | 'failed'; price; problem }.
    param($Settings, [string]$Base, [string]$Url, [long]$NowMs)
    $isWeb = ($Base -match '^https?://')
    $source = $(if ($isWeb) { $Base.TrimEnd('/') + '/' + $Url + '/statistics' } else { Join-Path $Base ($Url + '.json') })
    $problem = ''; $bytes = 0L; $price = $null; $none = $false
    try {
        if ($isWeb) {
            $since = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $script:MarketLastAt
            if ($since -ge 0 -and $since -lt $script:MarketGapMs) { Start-Sleep -Milliseconds ($script:MarketGapMs - [int]$since) }
            $script:MarketLastAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            try { $answer = Invoke-WebRequest -Uri $source -UseBasicParsing -TimeoutSec $script:MarketTimeoutSec -UserAgent 'Pantheon' }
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
            $price = ConvertTo-PantheonMarketPrice -Parsed ($script:MarketUtf8.GetString($raw) | ConvertFrom-Json)
        }
    } catch { $problem = $_.Exception.Message }
    Write-PantheonMarketLog -Settings $Settings -Url $(if ($isWeb) { $source } else { 'file' }) -Ok (-not $problem) -Bytes $bytes -Problem $(if ($none) { 'no such item' } else { $problem })
    if ($problem) { return @{ state = 'failed'; price = $null; problem = $problem } }
    if ($none) { return @{ state = 'none'; price = $null; problem = '' } }
    return @{ state = 'ok'; price = $price; problem = '' }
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
        if ($isWeb) { $raw = (Invoke-WebRequest -Uri $source -UseBasicParsing -TimeoutSec $script:MarketTimeoutSec -UserAgent 'Pantheon').RawContentStream.ToArray() }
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
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    Move-Item -LiteralPath ($path + '.part') -Destination $path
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
    #      given because the source could not be asked now; problem says why) }
    param($Settings, [string]$Name, [long]$NowMs, [string]$Setting)
    $out = [ordered]@{ ok = $true; setting = 'on'; name = ([string]$Name).Trim(); price = $null; known = $false; fetchedAt = 0L; problem = ''; credit = 'warframe.market'; kept = $false }
    if ($Setting -ne 'on') { $out.setting = 'off'; return $out }
    $url = Get-PantheonMarketUrlName -Name $Name
    if (-not $url) { $out.ok = $false; $out.problem = 'Send the plain name of one item'; return $out }
    $root = Join-Path $Settings.DataRoot 'market'
    $path = Join-Path $root ($url + '.json')
    $kept = $null
    if (Test-Path -LiteralPath $path) { try { $kept = [System.IO.File]::ReadAllText($path, $script:MarketUtf8) | ConvertFrom-Json } catch { $kept = $null } }
    $fill = {
        param($k)
        $out.fetchedAt = [long]$k.fetchedAt; $out.known = [bool]$k.known
        $p = Get-PantheonMarketProp $k 'price'
        if ($p) { $out.price = [ordered]@{ median = [double]$p.median; low = [double]$p.low; high = [double]$p.high; volume = [long]$p.volume; days = [int]$p.days } }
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
    $made = [ordered]@{ fetchedAt = $NowMs; known = ($got.state -eq 'ok'); price = $got.price }
    if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
    [System.IO.File]::WriteAllText($path + '.part', ($made | ConvertTo-Json -Depth 4 -Compress), $script:MarketUtf8)
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    Move-Item -LiteralPath ($path + '.part') -Destination $path
    & $fill ([System.IO.File]::ReadAllText($path, $script:MarketUtf8) | ConvertFrom-Json)
    return $out
}

Export-ModuleMember -Function Get-PantheonMarketPrice, Get-PantheonMarketUrlName, ConvertTo-PantheonMarketPrice, ConvertTo-PantheonPrimeList, Find-PantheonPrimePrice, Get-PantheonPrimeList
