# Ebisu's own small state (plan 24 step 3). Windows PowerShell 5.1.
#
# "New syndicate items": the page shows which trade-ins and shop currencies you gained since you last looked, and
# "mark as seen" sets the mark. The mark is kept per account in <data>\accounts\<account>\ebisu-seen.json:
# { at, seen: { "<kind>|<game id>": count } }. Counts and game ids only; nothing else about the account.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # a finished file put in place in one step; a list read and saved whole

$script:EbisuUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:EbisuMaxEntries = 3000

function Get-PantheonEbisuSeenPath {
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    $dir = Join-Path (Join-Path $Settings.DataRoot 'accounts') $Key
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return $null }
    return (Join-Path $dir 'ebisu-seen.json')
}

function ConvertTo-PantheonEbisuSeen {
    # A checked copy of a seen table, or $null: keys "<kind>|<game id>" (with an optional size word), whole counts.
    param($Value)
    if ($null -eq $Value -or $Value -is [string] -or $Value -is [array]) { return $null }
    $out = [ordered]@{}
    foreach ($p in $Value.PSObject.Properties) {
        if ($out.Count -ge $script:EbisuMaxEntries) { return $null }
        if ([string]$p.Name -notmatch '^(item|cur|new|fish)\|/Lotus/[A-Za-z0-9_/]{1,200}(\|[A-Za-z]{1,10})?$') { return $null }
        if ([string]$p.Value -notmatch '^\d{1,12}$') { return $null }
        $out[[string]$p.Name] = [long]$p.Value
    }
    return $out
}

function Get-PantheonEbisuSeen {
    # @{ known = $true/$false (whether a mark was ever kept); at; seen = @{...} }; an unknown account gives $null.
    param($Settings, [string]$Key)
    $path = Get-PantheonEbisuSeenPath -Settings $Settings -Key $Key
    if (-not $path) { return $null }
    if (-not (Test-Path -LiteralPath $path)) { return [ordered]@{ known = $false; at = 0L; seen = [ordered]@{} } }
    try {
        $doc = [System.IO.File]::ReadAllText($path, $script:EbisuUtf8) | ConvertFrom-Json
        $seen = ConvertTo-PantheonEbisuSeen -Value $doc.seen
        if ($null -eq $seen) { throw 'damaged' }
        return [ordered]@{ known = $true; at = [long]$doc.at; seen = $seen }
    } catch { return [ordered]@{ known = $false; at = 0L; seen = [ordered]@{} } }
}

function Save-PantheonEbisuSeen {
    # Keeps the mark; returns $true, or $false for an unknown account or a table that does not pass the check.
    param($Settings, [string]$Key, $Seen, [long]$NowMs)
    $path = Get-PantheonEbisuSeenPath -Settings $Settings -Key $Key
    $clean = ConvertTo-PantheonEbisuSeen -Value $Seen
    if (-not $path -or $null -eq $clean) { return $false }
    $json = ([ordered]@{ at = $NowMs; seen = $clean } | ConvertTo-Json -Compress -Depth 3)
    [System.IO.File]::WriteAllText($path + '.part', $json, $script:EbisuUtf8)
    Move-PantheonFileOver -From ($path + '.part') -To $path
    return $true
}

# ---- The shopping list (plan 24 step 4): wares you marked in the shops, kept per account in ebisu-list.json ----
$script:EbisuMaxList = 500

function ConvertTo-PantheonEbisuList {
    # A checked copy of a shopping list, or $null: at most 500 entries of shop tag, vendor, name, price, currency.
    param($Value)
    if ($null -eq $Value -or $Value -is [string]) { return $null }
    $plain = "^[^\x00-\x1f<>]{0,160}$"
    $out = New-Object System.Collections.ArrayList
    foreach ($e in @($Value)) {
        if ($null -eq $e -or $e -is [string] -or $out.Count -ge $script:EbisuMaxList) { return $null }
        $get = { param($n) if ($e.PSObject.Properties[$n] -and $null -ne $e.$n) { [string]$e.$n } else { '' } }
        $tag = & $get 'tag'; $name = & $get 'name'; $vendor = & $get 'vendor'; $currency = & $get 'currency'; $cost = & $get 'cost'; $added = & $get 'addedAt'
        if ($tag -notmatch '^[A-Za-z0-9]{1,60}$' -or -not $name -or $name -notmatch $plain -or $vendor -notmatch $plain -or $currency -notmatch $plain) { return $null }
        if ($cost -ne '' -and $cost -notmatch '^\d{1,12}$') { return $null }
        if ($added -ne '' -and $added -notmatch '^\d{1,15}$') { return $null }
        $costValue = $(if ($cost -eq '') { $null } else { [long]$cost })
        [void]$out.Add([ordered]@{ key = (@($tag, $vendor, $name, $cost, $currency) -join '|'); tag = $tag; vendor = $vendor; name = $name; cost = $costValue; currency = $currency
            addedAt = $(if ($added -eq '') { 0L } else { [long]$added }) })
    }
    return , @($out)
}

function Get-PantheonEbisuList {
    # @{ items = @(...) } for an account; $null for an unknown account. The page saves the list whole from this answer, so a
    # file held open just now is said (PantheonFileHeld), never an empty list.
    param($Settings, [string]$Key)
    $path = Get-PantheonEbisuSeenPath -Settings $Settings -Key $Key
    if (-not $path) { return $null }
    $path = Join-Path (Split-Path -Parent $path) 'ebisu-list.json'
    $items = @()
    $doc = Read-PantheonOwnFile -Path $path -Needs 'items'
    Assert-PantheonOwnFileRead -Path $path
    if ($doc) { $clean = ConvertTo-PantheonEbisuList -Value $doc.items; if ($null -ne $clean) { $items = @($clean) } }
    return [ordered]@{ items = @($items) }
}

function Save-PantheonEbisuList {
    param($Settings, [string]$Key, $Items, [long]$NowMs)
    $path = Get-PantheonEbisuSeenPath -Settings $Settings -Key $Key
    $clean = ConvertTo-PantheonEbisuList -Value $Items
    if (-not $path -or $null -eq $clean) { return $false }
    $path = Join-Path (Split-Path -Parent $path) 'ebisu-list.json'
    $json = ConvertTo-Json -InputObject ([ordered]@{ at = $NowMs; items = @($clean) }) -Compress -Depth 4
    [void](Read-PantheonOwnFile -Path $path -Needs 'items')   # as it is now: held (refused) or damaged (kept aside)
    Save-PantheonOwnFile -Path $path -Json $json
    return $true
}

# ---- Hidden items and categories (plan 33 step 4): what you hid from the shops, kept per account in ebisu-hidden.json ----
# items: [{ key (the name in lowercase letters and digits only), name }], hidden everywhere by name (S&V's rule);
# cats: the categories left out of "All" (each keeps its own tab). The owner, 2026-12-02: "by the helper, per account".
$script:EbisuMaxHidden = 2000
$script:EbisuCats = @('resources', 'consumables', 'mods', 'arcanes', 'frames', 'weapons', 'companions', 'weaponcos', 'framecos', 'othercos', 'sigils', 'scenes', 'keys', 'decor', 'misc')

function ConvertTo-PantheonEbisuHidden {
    # A checked copy, or $null: at most 2000 items (key a-z0-9, name plain text) and known category names.
    param($Items, $Cats)
    if ($Items -is [string] -or $Cats -is [string]) { return $null }
    $plain = "^[^\x00-\x1f<>]{1,160}$"
    $outItems = New-Object System.Collections.ArrayList; $seen = @{}   # (not $items: PowerShell names ignore case, and $Items is the parameter)
    foreach ($e in @($Items)) {
        if ($null -eq $e) { continue }
        if ($e -is [string] -or $outItems.Count -ge $script:EbisuMaxHidden) { return $null }
        $key = if ($e.PSObject.Properties['key']) { [string]$e.key } else { '' }
        $name = if ($e.PSObject.Properties['name']) { [string]$e.name } else { '' }
        if ($key -cnotmatch '^[a-z0-9]{1,160}$' -or $name -notmatch $plain) { return $null }
        if ($seen.ContainsKey($key)) { continue }
        $seen[$key] = 1
        [void]$outItems.Add([ordered]@{ key = $key; name = $name })
    }
    $outCats = New-Object System.Collections.ArrayList
    foreach ($c in @($Cats)) {
        if ($null -eq $c) { continue }
        if ($script:EbisuCats -cnotcontains [string]$c) { return $null }
        if (-not $outCats.Contains([string]$c)) { [void]$outCats.Add([string]$c) }
    }
    return [ordered]@{ items = @($outItems); cats = @($outCats) }
}

function Get-PantheonEbisuHidden {
    # @{ items = @(...); cats = @(...) } for an account; $null for an unknown account.
    param($Settings, [string]$Key)
    $path = Get-PantheonEbisuSeenPath -Settings $Settings -Key $Key
    if (-not $path) { return $null }
    $path = Join-Path (Split-Path -Parent $path) 'ebisu-hidden.json'
    $doc = Read-PantheonOwnFile -Path $path -Needs 'items'
    Assert-PantheonOwnFileRead -Path $path   # (as for the shopping list)
    if ($doc) {
        $clean = ConvertTo-PantheonEbisuHidden -Items $doc.items -Cats $(if ($doc.PSObject.Properties['cats']) { $doc.cats } else { $null })
        if ($null -ne $clean) { return $clean }
    }
    return [ordered]@{ items = @(); cats = @() }
}

function Save-PantheonEbisuHidden {
    param($Settings, [string]$Key, $Items, $Cats, [long]$NowMs)
    $path = Get-PantheonEbisuSeenPath -Settings $Settings -Key $Key
    $clean = ConvertTo-PantheonEbisuHidden -Items $Items -Cats $Cats
    if (-not $path -or $null -eq $clean) { return $false }
    $path = Join-Path (Split-Path -Parent $path) 'ebisu-hidden.json'
    $json = ConvertTo-Json -InputObject ([ordered]@{ at = $NowMs; items = @($clean.items); cats = @($clean.cats) }) -Compress -Depth 4
    [void](Read-PantheonOwnFile -Path $path -Needs 'items')
    Save-PantheonOwnFile -Path $path -Json $json
    return $true
}

Export-ModuleMember -Function Get-PantheonEbisuSeen, Save-PantheonEbisuSeen, ConvertTo-PantheonEbisuSeen, Get-PantheonEbisuList, Save-PantheonEbisuList, ConvertTo-PantheonEbisuList,
    Get-PantheonEbisuHidden, Save-PantheonEbisuHidden, ConvertTo-PantheonEbisuHidden
