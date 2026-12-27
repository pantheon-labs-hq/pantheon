# Pantheon's shop table: from the builder's output to the table the page reads (plan 24 step 5). Windows PowerShell 5.1.
#
# helper\Pantheon.ShopBuilder.ps1 reads the wiki and writes the shops in its own "details" shape. This module:
#   - checks every ware's link to a game item a second way, against DE's own game data (the owner's rule: each
#     match checked twice; where the two disagree the ware is listed, not guessed);
#   - turns the details into the table the page reads (app\data\wiki\shops.json's shape), with the buy limits and
#     Varzia's bundles from the hand-kept files in helper\shops;
#   - refuses a table that lost most of a shop (the drop guard) and says what changed against the table before;
#   - runs the whole thing as a background job for the page's "Read the shops again" button, and gives the page the
#     newest table (the player's own, when one was built on this PC and passed its checks; else the shipped one).

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

$script:ShopUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:WareKeys = @('name', 'cost', 'currency', 'extra', 'rank', 'rankTitle', 'mr', 'vendor', 'group', 'blueprint', 'types', 'allTypes', 'product', 'rotation', 'rotIndex', 'rotMatch', 'lastSeen', 'alsoAt', 'file', 'trade', 'cat', 'terms')

# (Index plan step 4b) The same key as the page's PantheonCodex.nameKey (app/js/engine/codex.js): accents folded first.
function Get-PantheonShopKey { param([string]$Text) return ([string]$Text).Normalize([Text.NormalizationForm]::FormD).ToLowerInvariant() -replace '[^a-z0-9]', '' }

function Read-PantheonShopJson {
    param([string]$Path)
    Add-Type -AssemblyName System.Web.Extensions
    $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $serializer.MaxJsonLength = [int]::MaxValue
    return $serializer.DeserializeObject([System.IO.File]::ReadAllText($Path, $script:ShopUtf8).TrimStart([char]0xFEFF))
}

function Get-PantheonExportNames {
    # game id -> name from DE's export files in a folder (the game data Pantheon already keeps).
    param([string]$ExportFolder)
    $names = @{}
    foreach ($file in Get-ChildItem -LiteralPath $ExportFolder -Filter 'Export*.json') {
        try { $doc = Read-PantheonShopJson -Path $file.FullName } catch { continue }
        if ($doc -isnot [System.Collections.IDictionary]) { continue }
        foreach ($list in $doc.Values) {
            if ($list -isnot [System.Collections.IList]) { continue }
            foreach ($e in $list) {
                if ($e -is [System.Collections.IDictionary] -and $e.ContainsKey('uniqueName')) { $names[[string]$e['uniqueName']] = $(if ($e.ContainsKey('name')) { [string]$e['name'] } else { '' }) }
            }
        }
    }
    return $names
}

function Get-PantheonPictureIds {
    # The game ids DE's own picture list knows (the helper keeps it as <data>\pictures\list.tsv, one id a line with
    # its picture): it covers cosmetics, decorations and glyphs, which the export files Pantheon downloads do not.
    param([string]$ListFile)
    $set = New-Object 'System.Collections.Generic.HashSet[string]'
    if (-not $ListFile -or -not (Test-Path -LiteralPath $ListFile)) { return , $set }
    foreach ($line in [System.IO.File]::ReadLines($ListFile, $script:ShopUtf8)) { $tab = $line.IndexOf("`t"); [void]$set.Add($(if ($tab -gt 0) { $line.Substring(0, $tab) } else { $line })) }
    return , $set
}

function Test-PantheonShopLinks {
    # The second check of every ware's link, against DE's game data. Returns a list of
    # @{ shop; ware; id; kind ('unknownId' | 'nameDiffers'); note } for the links that do not agree. A ware linked by
    # hand (the config's wareIds) or through a bundle is reported only when its id is unknown to the game data.
    # Names agree when one holds the other once amounts, "Blueprint" and punctuation are set aside.
    param($Details, [hashtable]$ExportNames, $Config, $PictureIds = $null)
    $byHand = @{}
    if ($Config -and $Config.ContainsKey('wareIds')) { foreach ($w in $Config['wareIds']) { if ($w) { $byHand[[string]$w['shop'] + '|' + [string]$w['name']] = $true } } }
    $out = New-Object System.Collections.ArrayList
    $plain = { param([string]$id) $id -replace '^/Lotus/StoreItems/', '/Lotus/' }
    foreach ($tag in @($Details.Keys)) {
        $shop = $Details[$tag]
        if ($shop -isnot [System.Collections.IDictionary] -or -not $shop.ContainsKey('wares')) { continue }
        foreach ($w in @($shop['wares'])) {
            if (-not $w -or -not $w.ContainsKey('types')) { continue }
            $wareName = [string]$w['name']
            $core = Get-PantheonShopKey ((($wareName -replace '^[\d,.]+\s*(x\s+)?', '') -replace '\s*\([^)]*\)\s*', ' ' -replace '\s+x\s*\d+', '' -replace '(?i)\bblueprint( set)?\b', '').Trim())
            $loose = [bool]($byHand.ContainsKey("$tag|$wareName") -or ($w.ContainsKey('allTypes') -and $w['allTypes']))
            foreach ($t in @($w['types'])) {
                if (-not $t) { continue }
                $id = & $plain ([string]$t)
                $known = $ExportNames.ContainsKey($id) -or $ExportNames.ContainsKey([string]$t)
                if (-not $known) {
                    # Not in the export files: DE's picture list is asked next (it knows cosmetics, which have no name there).
                    $pictured = $PictureIds -and ($PictureIds.Contains($id) -or $PictureIds.Contains([string]$t) -or $PictureIds.Contains(($id -replace '^/Lotus/', '/Lotus/StoreItems/')))
                    if (-not $pictured) { [void]$out.Add([ordered]@{ shop = $tag; ware = $wareName; id = $id; kind = 'unknownId'; note = "Neither DE's game data nor its picture list has such an item" }) }
                    continue
                }
                if ($loose) { continue }
                $de = $(if ($ExportNames.ContainsKey($id)) { $ExportNames[$id] } else { $ExportNames[[string]$t] })
                $deKey = Get-PantheonShopKey (($de -replace '<[^>]+>', '') -replace '(?i)\bblueprint\b', '')
                if (-not $deKey -or -not $core) { continue }   # the game data has the id with no name of its own (a recipe): nothing to compare
                if (-not ($deKey.Contains($core) -or $core.Contains($deKey))) { [void]$out.Add([ordered]@{ shop = $tag; ware = $wareName; id = $id; kind = 'nameDiffers'; note = "DE's game data calls it '$de'" }) }
            }
        }
    }
    return $out.ToArray()   # (callers wrap it in @(): an empty list comes back as nothing)
}

function ConvertTo-PantheonShopTable {
    # The builder's details -> the table the page reads. $Details: the parsed details; $Limits: purchase-limits.json;
    # $Bundles: bundle-contents.json; returns an ordered table ready for ConvertTo-Json / the serializer.
    param($Details, $Limits, $Bundles, [long]$NowMs)
    $shops = [ordered]@{}; $wareTotal = 0; $linked = 0
    foreach ($tag in @($Details.Keys)) {
        $shop = $Details[$tag]
        if ($shop -isnot [System.Collections.IDictionary]) { continue }
        $wares = New-Object System.Collections.ArrayList
        foreach ($w in @($(if ($shop.ContainsKey('wares')) { $shop['wares'] } else { @() }))) {
            if (-not $w) { continue }
            $ware = [ordered]@{}
            foreach ($k in $script:WareKeys) {
                if (-not $w.ContainsKey($k)) { continue }
                $v = $w[$k]
                if ($null -eq $v -or ($v -is [bool] -and -not $v) -or ($v -is [string] -and $v -eq '')) { continue }
                if ($v -is [System.Collections.IList] -and $v -isnot [string]) { if (@($v).Count -eq 0) { continue }; $v = @($v) }
                if ($k -eq 'rotation' -and [string]$v -eq 'permanent') { continue }   # permanent is the rule; only the exceptions are written
                $ware[$k] = $v
            }
            [void]$wares.Add($ware); $wareTotal++
            if ($ware.Contains('types')) { $linked++ }
        }
        $entry = [ordered]@{}
        if ($shop.ContainsKey('name') -and $shop['name']) { $entry['name'] = [string]$shop['name'] }
        if ($shop.ContainsKey('wikiTitle') -and $shop['wikiTitle']) { $entry['wikiTitle'] = [string]$shop['wikiTitle'] }
        $ranks = @(@($(if ($shop.ContainsKey('ranks')) { $shop['ranks'] } else { @() })) | Where-Object { $_ } | ForEach-Object { $r = [ordered]@{ rank = $_['rank'] }; if ($_['title']) { $r['title'] = [string]$_['title'] }; if ($_['file']) { $r['file'] = [string]$_['file'] }; $r })
        if ($ranks.Count) { $entry['ranks'] = $ranks }
        $vendors = @(@($(if ($shop.ContainsKey('vendors')) { $shop['vendors'] } else { @() })) | Where-Object { $_ } | ForEach-Object { $v = [ordered]@{ name = [string]$_['name'] }; if ($_['activity']) { $v['activity'] = [string]$_['activity'] }; $v })
        if ($vendors.Count) { $entry['vendors'] = $vendors }
        $entry['wares'] = @($wares.ToArray())
        $shops[[string]$tag] = $entry
    }
    $source = $(if ($Details.ContainsKey('_source')) { [string]$Details['_source'] } else { '' })
    return [ordered]@{
        _licence = 'WARFRAME Wiki (wiki.warframe.com), CC BY-NC-SA 3.0. Shop and vendor pages, read and linked to game ids by Pantheon''s shop-table builder; see sources.json.'
        _source  = $source + '. Purchase limits: ' + $(if ($Limits -and $Limits.ContainsKey('_source')) { [string]$Limits['_source'] } else { '' })
        _keys    = 'shops[tag]: name, ranks (rank, title, file = the wiki picture of the insignia), vendors (name, activity), wares. A ware: name, cost + currency (the first price), extra ("+ N Currency" = also paid, "or N Currency" = either, "Random price..." / "Price not published..." / "Price varies..."), rank + rankTitle (syndicate rank needed), mr (Mastery Rank needed), vendor, group (a heading used in place of ranks), blueprint, types (game ids that count as having it), allTypes (owned only with every id), product (what a blueprint builds), rotation (absent = always sold; steelpath, acrithis, baro, event, unknown), rotIndex, rotMatch, lastSeen (Baro), alsoAt, file (wiki picture). limits[tag]: the first rule whose match (a pattern on the ware name) and vendor fit: limit per week, day, 8h, visit or once. loops[tag]: wares that take turns from an anchor date.'
        readAt   = $NowMs
        limits   = $(if ($Limits -and $Limits.ContainsKey('limits')) { $Limits['limits'] } else { @{} })
        loops    = $(if ($Limits -and $Limits.ContainsKey('loops')) { $Limits['loops'] } else { @{} })
        bundles  = [ordered]@{ storeIds = $(if ($Bundles -and $Bundles.ContainsKey('storeIds')) { $Bundles['storeIds'] } else { @{} }); bundles = $(if ($Bundles -and $Bundles.ContainsKey('bundles')) { $Bundles['bundles'] } else { @{} }) }
        shops    = $shops
        counts   = [ordered]@{ shops = $shops.Count; wares = $wareTotal; linked = $linked }
    }
}

function Compare-PantheonShopTables {
    # What changed from $Old to $New (two tables in the page's shape, parsed): per shop the wares added, removed and
    # changed (price, rank, vendor, stock rule or link), by name and vendor. Returns
    # @{ shops = @(@{ tag; name; before; after; added; removed; changed }); dropped = @(tags that lost most of their wares) }.
    param($Old, $New)
    $rows = New-Object System.Collections.ArrayList; $dropped = New-Object System.Collections.ArrayList
    $oldShops = $(if ($Old -and $Old.ContainsKey('shops')) { $Old['shops'] } else { @{} })
    $newShops = $(if ($New -and $New.ContainsKey('shops')) { $New['shops'] } else { @{} })
    $sig = { param($w) (@('cost', 'currency', 'extra', 'rank', 'rotation', 'rotIndex', 'rotMatch', 'allTypes', 'product') | ForEach-Object { if ($w.ContainsKey($_)) { [string]$w[$_] } else { '' } }) -join '|' }
    $ids = { param($w) if ($w.ContainsKey('types')) { (@($w['types']) | ForEach-Object { ([string]$_) -replace '^/Lotus/StoreItems/', '/Lotus/' } | Sort-Object) -join ',' } else { '' } }
    foreach ($tag in @(@($oldShops.Keys) + @($newShops.Keys) | Sort-Object -Unique)) {
        $a = @{}; $b = @{}
        if ($oldShops.ContainsKey($tag)) { foreach ($w in @($oldShops[$tag]['wares'])) { $k = [string]$w['name'] + '|' + $(if ($w.ContainsKey('vendor')) { [string]$w['vendor'] } else { '' }) + '|' + $(if ($w.ContainsKey('cost')) { [string]$w['cost'] } else { '' }); $a[$k] = $w } }
        if ($newShops.ContainsKey($tag)) { foreach ($w in @($newShops[$tag]['wares'])) { $k = [string]$w['name'] + '|' + $(if ($w.ContainsKey('vendor')) { [string]$w['vendor'] } else { '' }) + '|' + $(if ($w.ContainsKey('cost')) { [string]$w['cost'] } else { '' }); $b[$k] = $w } }
        $added = @($b.Keys | Where-Object { -not $a.ContainsKey($_) } | Sort-Object)
        $removed = @($a.Keys | Where-Object { -not $b.ContainsKey($_) } | Sort-Object)
        $changed = @($b.Keys | Where-Object { $a.ContainsKey($_) -and ((& $sig $a[$_]) -ne (& $sig $b[$_]) -or (& $ids $a[$_]) -ne (& $ids $b[$_])) } | Sort-Object)
        if ($added.Count -or $removed.Count -or $changed.Count) {
            [void]$rows.Add([ordered]@{ tag = $tag; name = $(if ($newShops.ContainsKey($tag)) { [string]$newShops[$tag]['name'] } else { [string]$oldShops[$tag]['name'] }); before = $a.Count; after = $b.Count
                added = $added; removed = $removed; changed = @($changed | ForEach-Object { $_ + ': ' + (& $sig $a[$_]) + ' [' + (& $ids $a[$_]) + '] -> ' + (& $sig $b[$_]) + ' [' + (& $ids $b[$_]) + ']' }) })
        }
        # The drop guard: a shop that had five wares or more and now has fewer than half of them (or is gone).
        if ($a.Count -ge 5 -and $b.Count -lt ($a.Count / 2)) { [void]$dropped.Add($tag) }
    }
    return [ordered]@{ shops = @($rows.ToArray()); dropped = @($dropped.ToArray()) }
}

function Repair-PantheonShopDrops {
    # Puts the table-before's list back for every shop the guard names (a wiki page that failed to load must not
    # empty a shop). Returns the tags repaired.
    param($Old, $New, [string[]]$Dropped)
    $done = @()
    foreach ($tag in @($Dropped)) { if ($Old -and $Old['shops'].ContainsKey($tag)) { $New['shops'][$tag] = $Old['shops'][$tag]; $done += $tag } }
    return @($done)
}

function Write-PantheonShopJson {
    param([string]$Path, $Data)
    Add-Type -AssemblyName System.Web.Extensions
    $serializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $serializer.MaxJsonLength = [int]::MaxValue
    $dir = Split-Path -Parent $Path
    if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [System.IO.File]::WriteAllText($Path + '.part', $serializer.Serialize($Data), $script:ShopUtf8)
    Move-PantheonFileOver -From ($Path + '.part') -To $Path
}

function Invoke-PantheonShopBuild {
    # The whole refresh: build the details (from the wiki, or from saved pages), check the links a second way, make
    # the table, guard against dropped shops, and write the table with a report beside it. Returns the report:
    # @{ ok; problem; builtAt; counts; requests; disagreements = @(...); changes = @{ shops; dropped }; repaired }.
    # -HelperRoot: the helper folder (the builder and helper\shops); -ExportFolder: DE's export files;
    # -BeforeTable: the table in use now (for the guard and the change list); -OutTable / -OutReport: where to write.
    param([string]$HelperRoot, [string]$ExportFolder, [string]$BeforeTable, [string]$OutTable, [string]$OutReport, [string]$WorkFolder,
        [string]$ItemLists, [string]$WikiSource, [string]$SavePagesTo, [string]$ProgressFile, [string]$PictureList, [long]$NowMs)
    $report = [ordered]@{ ok = $false; problem = ''; builtAt = $NowMs; counts = $null; requests = 0; disagreements = @(); changes = $null; repaired = @() }
    try {
        if (-not (Test-Path -LiteralPath $WorkFolder)) { New-Item -ItemType Directory -Path $WorkFolder -Force | Out-Null }
        $details = Join-Path $WorkFolder 'details.json'
        $shopsDir = Join-Path $HelperRoot 'shops'
        $builderArgs = @{ ConfigFile = (Join-Path $shopsDir 'builder-config.json'); BundleFile = (Join-Path $shopsDir 'bundle-contents.json'); OutFile = $details }
        if ($ItemLists) { $builderArgs['ItemLists'] = $ItemLists }
        if ($WikiSource) { $builderArgs['WikiSource'] = $WikiSource }
        if ($SavePagesTo) { $builderArgs['SavePagesTo'] = $SavePagesTo }
        if ($ProgressFile) { $builderArgs['ProgressFile'] = $ProgressFile }
        $lines = & (Join-Path $HelperRoot 'Pantheon.ShopBuilder.ps1') @builderArgs
        $last = [string](@($lines) | Select-Object -Last 1)
        if ($last -match '\((\d+) requests') { $report.requests = [int]$Matches[1] }
        $parsed = Read-PantheonShopJson -Path $details
        $limits = Read-PantheonShopJson -Path (Join-Path $shopsDir 'purchase-limits.json')
        $bundles = Read-PantheonShopJson -Path (Join-Path $shopsDir 'bundle-contents.json')
        $config = Read-PantheonShopJson -Path (Join-Path $shopsDir 'builder-config.json')
        $table = ConvertTo-PantheonShopTable -Details $parsed -Limits $limits -Bundles $bundles -NowMs $NowMs
        $report.counts = $table.counts
        if ($table.counts.wares -lt 100) { throw "Only $($table.counts.wares) wares were read: the wiki could not be reached, or it answered with something else. The table in use stays." }
        if ($ExportFolder -and (Test-Path -LiteralPath $ExportFolder)) { $report.disagreements = @(Test-PantheonShopLinks -Details $parsed -ExportNames (Get-PantheonExportNames -ExportFolder $ExportFolder) -Config $config -PictureIds (Get-PantheonPictureIds -ListFile $PictureList)) }
        if ($BeforeTable -and (Test-Path -LiteralPath $BeforeTable)) {
            $before = Read-PantheonShopJson -Path $BeforeTable
            $asNew = Read-PantheonShopJson -Path (& { $tmp = Join-Path $WorkFolder 'table-new.json'; Write-PantheonShopJson -Path $tmp -Data $table; $tmp })
            $changes = Compare-PantheonShopTables -Old $before -New $asNew
            $report.repaired = @(Repair-PantheonShopDrops -Old $before -New $asNew -Dropped $changes.dropped)
            $report.changes = [ordered]@{ dropped = @($changes.dropped); shops = @($changes.shops | ForEach-Object { [ordered]@{ tag = $_.tag; name = $_.name; before = $_.before; after = $_.after; added = @($_.added).Count; removed = @($_.removed).Count; changed = @($_.changed).Count
                        examples = @(@($_.added | Select-Object -First 3 | ForEach-Object { '+ ' + $_ }) + @($_.removed | Select-Object -First 3 | ForEach-Object { '- ' + $_ }) + @($_.changed | Select-Object -First 2 | ForEach-Object { '~ ' + $_ })) } }) }
            $table = $asNew
        }
        Write-PantheonShopJson -Path $OutTable -Data $table
        $report.ok = $true
    } catch { $report.problem = $_.Exception.Message }
    if ($OutReport) { try { Write-PantheonShopJson -Path $OutReport -Data $report } catch { $report['reportProblem'] = 'The report could not be written: ' + $_.Exception.Message } }
    return $report
}

Export-ModuleMember -Function Get-PantheonPictureIds, Get-PantheonShopKey, Read-PantheonShopJson, Write-PantheonShopJson, Get-PantheonExportNames, Test-PantheonShopLinks, ConvertTo-PantheonShopTable, Compare-PantheonShopTables, Repair-PantheonShopDrops, Invoke-PantheonShopBuild
