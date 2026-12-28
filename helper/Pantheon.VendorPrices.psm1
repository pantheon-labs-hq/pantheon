# The vendor price reader (2026-12-22; the owner, 2026-12-21: "I want this to work for all vendors with items that have
# variable prices", automated and "very quick and responsive so I don't have to stare at something intentionally", and
# "it shouldn't be taking full screenshots and making waste data"). Design: Control-Center pantheon-notes/design/
# vendor-natahgasa.md, "Build plan".
#
# A vendor shows a ware's price only on its confirm panel. With the setting liveVendorPrices on (off by default), while
# Warframe runs (in front or behind other windows: the game window's own picture, PrintWindow, never the screen;
# 2026-12-23) and no mission is being played, a thread of its own looks at one crop of the window
# (PantheonVendor.cs: the crop and a 96 x 96 brightness signature): once a second, and three times a second while a read
# has seen a vendor screen (PanelPace; the log's shop line, up to 4 s late, only hints). (2026-12-26) A panel
# whose header is known by its pixels (HeaderMemo, kept in <DataRoot>\readers\vendor-headers.json) is read at the look that shows
# it, and while the log says a shop is open the left part is also read when the scene never holds still. Else, when the crop has
# changed and then held still, it is read once with Windows' own OCR on this PC and parsed
# (app/js/engine/vendor-read.js): the ware, and the cost in each currency, never the owned count. The crop is let go
# then: no picture is ever written. (2026-12-25) A panel that stays up is looked at two to four times, from fresh pictures
# at other sizes, and the looks are put together; the first look's answer is shown at once (Box.Latest). Readings are kept in <DataRoot>\vendors\prices.json (prices are the game's, not an
# account's: an assumption, see below), one row per vendor, week (Monday 00:00 UTC) and ware, capped.
#
# [?] The store assumes a ware's price is the same for every player in a week (the weekly reset). That is unproven:
# prices could differ by account or change in the week. So each row keeps the time of every read (times, the newest
# 50), and a second sure read with other costs is kept as a change, not merged away.
#
# (2026-12-25, the owner: "another data source to check purchases against to properly assign expenditures to items") What
# the panel showed when a ware was bought is kept with the purchase the log saw (the row's `buys`: New-PantheonVendorBuy),
# in the log's own time, so the page can lay it beside the other sources (app/js/engine/purchases.js, assign). A price
# read is never spending by itself: only a purchase in the log is.
#
# Pantheon only reads the screen: nothing here clicks, types or touches the game, and nothing tells the player to press
# Purchase (on the details panel it buys the ware).
Set-StrictMode -Off
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

$script:VendorUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:VendorKeepWeeks = 60
$script:VendorKeepRows = 3000
# How long the log's shop line keeps the reader looking fast (a hint only: the line comes up to 4 s late).
$script:VendorHintMs = 10000
$script:VendorNearMs = 900000   # a vendor is near for so long after a sign of one (Get-PantheonVendorSlowMs)
$script:VendorKeepTimes = 50
$script:VendorKnown = $null   # shops-seen.json's wares, read once (Get-PantheonVendorKnownPrices)
# The confirm panel's places in the window. left: the left panel the vendors of the newer hubs show (Natahgasa and the
# others measured on the owner's panels, 2026-12-23 [S]): its x as fractions of the window's HEIGHT (the panel keeps its
# size on a wide screen), its y of the height. centre: the older centred panel, fractions of the width and height [?].
# Each look copies both parts' signatures from one picture of the window (PantheonVision.cs LookParts); only a part to
# be read is copied out (CopyFromLook).
$script:VendorLayouts = @(
    [ordered]@{ id = 'left'; byHeight = $true; f = @(0.08, 0.12, 0.59, 0.93); tag = '[S] the owner''s left panels, 2026-12-23' }
    [ordered]@{ id = 'centre'; byHeight = $false; f = @(0.30, 0.12, 0.70, 0.88); tag = '[?] the middle column of the window' }
)
# Vendors whose shop code is not their name (the codes reuse older names). Source: the owner's visit, 2026-12-18
# (design note vendor-natahgasa.md: "the talk option that opens the shop is /Lotus/Language/Iceblade/PraghasaVendor",
# the shop's title "NATAHGASA") [S].
$script:VendorNames = @{ 'PraghasaVendor' = 'Natahgasa' }

function Get-PantheonVendorFolder {
    param($Settings)
    return (Join-Path $Settings.DataRoot 'vendors')
}

function Get-PantheonVendorWeek {
    # The week a time (Unix ms) belongs to: its Monday 00:00 UTC (the game's weekly reset), "YYYY-MM-DD".
    param([long]$AtMs)
    $d = [DateTimeOffset]::FromUnixTimeMilliseconds($AtMs).UtcDateTime
    $back = ([int]$d.DayOfWeek + 6) % 7
    return $d.Date.AddDays(-$back).ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
}

function Get-PantheonVendorLabel {
    # A vendor's name from its shop code ("PraghasaVendor" -> "Natahgasa"; "/Lotus/.../TeshinVendor" -> "Teshin").
    param([string]$Code)
    $last = ($Code -split '/')[-1]
    if (-not $last) { return '' }
    if ($script:VendorNames.ContainsKey($last)) { return $script:VendorNames[$last] }
    $words = ($last -replace '(Vendor|Manifest|Shop)$', '') -creplace '(?<=[a-z])(?=[A-Z])', ' '
    return ($words -replace '_', ' ').Trim()
}

function Get-PantheonVendorSignal {
    # The shop lines in a part of the log (the live reader keeps them in Live.tradeText): the last vendor named and
    # whether any shop line came. Returns @{ shop = [bool]; vendor = '<name>' or ''; named = @(@{ at = <log seconds>; vendor }) }.
    # (2026-12-26) also shops: the shop screen's own depth lines (GenericVendor.lua, HudVis: it opens at a number and closes at a
    # lower one), and lists: a syndicate's list of wares loading (its Manifest), which names the shop when it opens with it.
    param([string]$Text)
    $r = @{ shop = $false; vendor = ''; named = @(); shops = @(); lists = @() }
    if (-not $Text) { return $r }
    $note = { param($l, $v) if ($l -match '^!?(\d+\.\d+)') { @{ at = [double]::Parse($Matches[1], [Globalization.CultureInfo]::InvariantCulture); vendor = $v } } }
    foreach ($line in ($Text -split "`r?`n")) {
        if (-not $line) { continue }
        $m = [regex]::Match($line, 'Conversation option selected: (/Lotus/Language/[A-Za-z0-9_/]*Vendor[A-Za-z0-9_]*)')
        # (2026-12-26, High Moon's "HubVendorDesc") A talk option that is only a description names nobody.
        if ($m.Success -and $m.Groups[1].Value -match 'VendorDesc$') { $r.shop = $true; continue }
        if ($m.Success) { $r.shop = $true; $r.vendor = Get-PantheonVendorLabel -Code $m.Groups[1].Value; $r.named += @(& $note $line $r.vendor); continue }
        $m = [regex]::Match($line, '^!?(\d+\.\d+) [^\r\n]*GenericVendor\.lua: DBG: HudVis (\d+)')
        if ($m.Success) { $r.shop = $true; $r.shops += @{ at = [double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture); level = [int]$m.Groups[2].Value }; continue }
        # (a list also loads by itself, as Nightwave's does after every loading screen: no sign of a shop alone)
        $m = [regex]::Match($line, '\((/Lotus/Syndicates/[A-Za-z0-9_/]+Manifest)\) starting')
        if ($m.Success) { $r.lists += @(& $note $line (Get-PantheonVendorLabel -Code $m.Groups[1].Value)); continue }
        # The Market's own browser of wares.
        if ($line -match 'ItemBrowsing\.lua: DBG: HudVis [2-9]') { $r.named += @(& $note $line 'Market'); $r.vendor = 'Market'; continue }
        # (2026-12-23, the lead) Some vendors are named only by the dialogue they start ("Starting dialogue HelamekVendor").
        $m = [regex]::Match($line, 'Starting dialogue (\S*Vendor[A-Za-z0-9_]*)')
        if ($m.Success) { $r.shop = $true; $r.vendor = Get-PantheonVendorLabel -Code $m.Groups[1].Value; $r.named += @(& $note $line $r.vendor); continue }
        # (2026-12-25, two vendors seen: Kaya and Hunhow) A shop with neither line is named by who speaks as it opens: the
        # letters after the last digits ("EventVendor.lua: Queuing new transmission: DMadeupOpenStore0350Kaya"). A softer
        # sign than the two above (Add-PantheonVendorNamed).
        $m = [regex]::Match($line, 'EventVendor\.lua: Queuing new transmission: \S*\d([A-Za-z]{3,})\s*$')
        if ($m.Success) { $r.shop = $true; $r.vendor = Get-PantheonVendorLabel -Code $m.Groups[1].Value; $r.named += @(& $note $line $r.vendor | ForEach-Object { $_.soft = $true; $_ }); continue }
        # (2026-12-25, a real visit: Baro's wares were kept under the vendor before him) The Void Trader's own script.
        if ($line.Contains('VoidTrader.lua: Queuing new transmission: ')) { $r.shop = $true; $r.vendor = 'Baro Ki''Teer'; $r.named += @(& $note $line $r.vendor); continue }
        if ($line.Contains('Vendor.swf') -or $line.Contains('Vendor.lua') -or $line.Contains('PurchaseDialog.lua') -or $line.Contains('Vendor_StockUpdating')) { $r.shop = $true }
    }
    return $r
}

# (2026-12-23) The purchase dialog in the game's log, exact: "ThemedDetailedPurchaseDialog.lua: DBG: HudVis 2" (or 3) when it
# opens, "PopulateInfo-><store item>" (and "SHOWING: <item>") for what it shows, "DBG: HudVis 1" (or 2) when it closes. The
# store item is the export's uniqueName with "/StoreItems" in it, so the item's name comes from the game's own data.
function Get-PantheonVendorPathNames {
    # uniqueName -> name from the raw exports (one regex pass per file; no JSON parse of the big files).
    param([string]$RawDir)
    $map = @{}
    $recipes = @{}
    if (-not $RawDir -or -not (Test-Path -LiteralPath $RawDir)) { return $map }
    foreach ($n in 'ExportResources.json', 'ExportWeapons.json', 'ExportWarframes.json', 'ExportUpgrades.json', 'ExportSentinels.json', 'ExportGear.json', 'ExportCustoms.json', 'ExportFlavour.json', 'ExportKeys.json', 'ExportRelicArcane.json', 'ExportRecipes.json') {
        $p = Join-Path $RawDir $n
        if (-not (Test-Path -LiteralPath $p)) { continue }
        $t = [System.IO.File]::ReadAllText($p, $script:VendorUtf8)
        foreach ($m in [regex]::Matches($t, '"uniqueName":"(/Lotus/[^"]+)","name":"([^"]{1,80})"|"name":"([^"]{1,80})","uniqueName":"(/Lotus/[^"]+)"')) {
            if ($m.Groups[1].Success) { $map[$m.Groups[1].Value] = $m.Groups[2].Value -replace '<[^>]+>', '' } else { $map[$m.Groups[4].Value] = $m.Groups[3].Value -replace '<[^>]+>', '' }
        }
        # A blueprint has no name of its own: its result's name and " Blueprint" (filled in after every file is read).
        if ($n -eq 'ExportRecipes.json') { foreach ($m in [regex]::Matches($t, '"uniqueName":"(/Lotus/[^"]+)","resultType":"(/Lotus/[^"]+)"')) { $recipes[$m.Groups[1].Value] = $m.Groups[2].Value } }
    }
    foreach ($k in @($recipes.Keys)) { if (-not $map.ContainsKey($k) -and $map.ContainsKey($recipes[$k])) { $map[$k] = $map[$recipes[$k]] + ' Blueprint' } }
    # (2026-12-26) Packs and boxes the exports have no name for: Pantheon's own table (app\data\labels.json), by the path's last
    # part, kept in the map as '*/<last part>'.
    try {
        $labels = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\app\data\labels.json'), $script:VendorUtf8) | ConvertFrom-Json
        foreach ($p in $labels.plain.PSObject.Properties) { $map['*/' + $p.Name] = [string]$p.Value }
        foreach ($p in $labels.names.PSObject.Properties) { if ($p.Name -notmatch '/') { $map['*/' + $p.Name] = [string]$p.Value.name } }
    } catch { }
    return $map
}
function Get-PantheonVendorItemName {
    # A store item's or an item's path -> its name, or '' when the data does not have it.
    param([string]$Path, $Map)
    if (-not $Path -or -not $Map) { return '' }
    $u = $Path -replace '^/Lotus/StoreItems/', '/Lotus/'
    if ($Map.ContainsKey($u)) { return ([string]$Map[$u]).Trim() }
    if ($Map.ContainsKey($Path)) { return ([string]$Map[$Path]).Trim() }
    $last = '*/' + $Path.Substring($Path.LastIndexOf('/') + 1)
    if ($Map.ContainsKey($last)) { return ([string]$Map[$last]).Trim() }
    return ''
}
function Get-PantheonVendorDialogEvents {
    # The purchase dialog's lines in a part of the log, in order: @{ kind = 'vis' | 'item' | 'buying' | 'bought' | 'gift'; at = <log
    # seconds>; path = <item path or ''>; level (vis: its HudVis number) }. What a 'vis' line means: Update-PantheonVendorDialogs.
    param([string]$Text)
    $out = New-Object System.Collections.ArrayList
    if (-not $Text) { return @() }
    # (2026-12-23, the lead) A purchase going through: "PurchaseInProgress" ('buying'), then "PurchaseCelebration.swf"
    # ('bought'). The log does not say how many. (2026-12-25) A pack shows its cards instead (DialogWithCards.swf), Baro's sealed box its own screen (TreasureBoxReveal.swf).
    foreach ($m in [regex]::Matches($Text, '(?m)^!?(\d+\.\d+)[^\r\n]*?(?:PurchaseDialog\.lua: (?:DBG: HudVis (?<vis>\d+)|PopulateInfo->(?<pi>/Lotus/[A-Za-z0-9_/]+)|SHOWING: (?<sh>/Lotus/[A-Za-z0-9_/]+))|(?<buy>PurchaseInProgress)|(?<gift>Menu/Gift(?:EnterMessage|Success))|(?<cel>(?:PurchaseCelebration|DialogWithCards|TreasureBoxReveal)\.swf))')) {
        $at = [double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)
        if ($m.Groups['buy'].Success) { [void]$out.Add(@{ kind = 'buying'; at = $at; path = '' }) }
        elseif ($m.Groups['gift'].Success) { [void]$out.Add(@{ kind = 'gift'; at = $at; path = '' }) }
        elseif ($m.Groups['cel'].Success) { [void]$out.Add(@{ kind = 'bought'; at = $at; path = '' }) }
        elseif ($m.Groups['vis'].Success) { [void]$out.Add(@{ kind = 'vis'; at = $at; path = ''; level = [int]$m.Groups['vis'].Value }) }
        elseif ($m.Groups['sh'].Success) { [void]$out.Add(@{ kind = 'item'; at = $at; path = $m.Groups['sh'].Value; shown = $true }) }
        else { [void]$out.Add(@{ kind = 'item'; at = $at; path = $m.Groups['pi'].Value; shown = $false }) }
    }
    # By the log's own time (lines read together come in one piece; equal times keep the text's order).
    for ($i = 0; $i -lt $out.Count; $i++) { $out[$i].n = $i }
    return @($out | Sort-Object { [double]$_.at }, { [int]$_.n })
}

function Update-PantheonVendorDialogs {
    # (2026-12-23, ported from the calibration watcher) The purchase dialogs by the log's clock. Track: @{ off; dialogs }
    # (New-PantheonVendorDialogTrack). off: the log's seconds to Unix ms, the least (seen - written) over every line seen
    # (a line is never seen before it is written; the log may come seconds late). Each dialog: @{ open; close; path;
    # judged; buying; bought (the purchases' log times); confirmed (when each of them was confirmed) } in log seconds; a dialog opened before the last one closed is
    # taken as closed when the next opens.
    param($Track, [string]$NewText, [long]$NowMs)
    if (-not $NewText) { return }
    foreach ($m in [regex]::Matches($NewText, '(?m)^!?(\d+\.\d+) ')) {
        $o = $NowMs - [long]([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)
        if ($null -eq $Track.off -or $o -lt [long]$Track.off) { $Track.off = $o }
    }
    $list = $Track.dialogs
    foreach ($ev in @(Get-PantheonVendorDialogEvents -Text $NewText)) {
        $last = $(if ($list.Count) { $list[$list.Count - 1] } else { $null })
        $isOpen = $last -and $null -eq $last.close
        # (2026-12-25, from 86 openings in the kept logs) The number is how deep the screens lie: 78 dialogs went 2 then 1,
        # 8 went 3 then 2 (their closing was taken for an opening). So a lower number than it opened with closes the open
        # dialog; any other opens one. A 1 with none open is the closing of a dialog opened before the watch.
        if ($ev.kind -eq 'vis' -and $isOpen -and $ev.level -lt $last.level) { $last.close = $ev.at }
        elseif ($ev.kind -eq 'vis') {
            # (2026-12-26, a ware opened outside a shop) A dialog with no screen under it opens at 1 and closes at 0: taken for
            # one when its ware follows at once.
            if ($ev.level -lt 2) { $Track.low = $(if (-not $isOpen -and $ev.level -eq 1) { $ev.at } else { $null }); continue }
            if ($isOpen) { $last.close = $ev.at }
            [void]$list.Add(@{ level = $ev.level; open = $ev.at; close = $null; path = ''; judged = $false; buying = $null; bought = @(); confirmed = @() })
        } elseif ($ev.kind -eq 'item' -and -not $isOpen -and -not $ev.shown -and $null -ne $Track['low'] -and $ev.at - $Track.low -le 2) {
            [void]$list.Add(@{ level = 1; open = $Track.low; close = $null; path = $ev.path; judged = $false; buying = $null; bought = @(); confirmed = @() }); $Track.low = $null
        } elseif ($ev.kind -eq 'item' -and $isOpen) {
            # (2026-12-27) The ware's own blueprint, named right after it, is not what the window shows (Pantheon.EeLog.psm1).
            $also = $last.path -and $ev.at - [double]$last['pathAt'] -le 0.1 -and $ev.path -match '/Recipes/\w+(?:/\w+)*Blueprint$'
            if (-not $also -and (-not $last.path -or -not $ev.shown)) { $last.path = $ev.path; $last.pathAt = $ev.at }
        }
        # (2026-12-23, the lead) A purchase counts only inside the dialog, its celebration after its "in progress".
        # (2026-12-25) The celebration, or a pack's cards, may come just after the dialog closed: confirmed inside it is enough.
        elseif ($ev.kind -eq 'gift' -and $isOpen) { $last.gift = $true }   # (2026-12-27) bought for somebody else, through windows of its own
        elseif ($ev.kind -eq 'buying' -and $isOpen) { $last.buying = $ev.at }
        elseif ($ev.kind -eq 'bought' -and $last -and $null -ne $last.buying) { $last.bought = @($last.bought) + $ev.at; $last.confirmed = @($last.confirmed) + $last.buying; $last.buying = $null }
    }
    while ($list.Count -gt 20) { $list.RemoveAt(0) }
}

function New-PantheonVendorDialogTrack { return @{ off = $null; low = $null; dialogs = (New-Object System.Collections.ArrayList) } }

function ConvertTo-PantheonVendorWall {
    # A log time (seconds) -> Unix ms by the track's offset; 0 when no line was seen yet.
    param($Track, $LogSeconds)
    if ($null -eq $Track.off -or $null -eq $LogSeconds) { return [long]0 }
    return [long]([double]$LogSeconds * 1000) + [long]$Track.off
}

function Get-PantheonVendorKnownPrices {
    # (2026-12-23, the lead) The prices the game showed on the vendors' screens, from app\data\shops-seen.json: a list
    # of @{ vendor; types (item paths); cost; currency; extra }. Read once.
    param([string]$AppRoot)
    if ($null -ne $script:VendorKnown) { return $script:VendorKnown }
    $script:VendorKnown = @()
    $p = Join-Path $AppRoot 'data\shops-seen.json'
    if (-not (Test-Path -LiteralPath $p)) { return $script:VendorKnown }
    try {
        $d = [System.IO.File]::ReadAllText($p, $script:VendorUtf8) | ConvertFrom-Json
        $script:VendorKnown = @(foreach ($s in $d.shops.PSObject.Properties) { foreach ($w in @($s.Value.wares)) { if ($w -and $w.vendor -and $w.cost -and @($w.types).Count) { $w } } })
    } catch { $script:VendorKnown = @() }
    return $script:VendorKnown
}

function Set-PantheonVendorKnownPrice {
    # (2026-12-23, the lead: "only when vendor and item both match and the amount equals the known price for the
    # quantity; mark it known price, not read") A cost whose currency was not read (an icon only) takes the currency of
    # the price the game showed for that ware at that vendor, when the vendor, the item's path and the amount (the known
    # cost times the quantity) all match and the ware has one cost. The cost says from = 'known price'; the reading's
    # certainty is left as it was. Returns the number of costs so filled.
    param($Reading, [string]$Vendor, [string]$Path, $Known)
    if (-not $Reading -or -not $Vendor -or -not $Path -or -not $Known) { return 0 }
    $u = $Path -replace '^/Lotus/StoreItems/', '/Lotus/'
    $w = @($Known | Where-Object { $_.vendor -eq $Vendor -and -not $_.extra -and (@($_.types) -contains $u -or @($_.types) -contains $Path) })
    if ($w.Count -ne 1) { return 0 }
    $qty = $(if ($Reading.item -and $Reading.item.qty) { [int]$Reading.item.qty } else { 1 })
    $n = 0
    foreach ($c in @($Reading.costs)) {
        if ($c.currency -or [long]$c.amount -ne [long]$w[0].cost * $qty) { continue }
        $c | Add-Member -NotePropertyName currency -NotePropertyValue $(if ($w[0].currency -eq 'standing') { 'Standing' } else { [string]$w[0].currency }) -Force
        $c | Add-Member -NotePropertyName from -NotePropertyValue 'known price' -Force
        $n++
    }
    return $n
}

# (2026-12-25, a real visit) Baro Ki'Teer's panel names no currency, only icons. What each of his wares costs on this
# visit is in the game's own world state, which Pantheon keeps a copy of (cache\worldstate.json): PrimePrice is Ducats,
# RegularPrice Credits. Read again only when that file changed; the text between his list's brackets only, no JSON parse.
$script:VendorTrader = @{ mark = ''; wares = @{} }
function Get-PantheonVendorTraderPrices {
    # -> @{ '<store item path>' = @{ Credits; Ducats } }; empty when he is not here or nothing is kept.
    param([string]$Path)
    $f = [System.IO.FileInfo]::new($Path)
    if (-not $f.Exists) { return @{} }
    $mark = "$Path|$($f.Length)|$($f.LastWriteTimeUtc.Ticks)"
    if ($script:VendorTrader.mark -eq $mark) { return $script:VendorTrader.wares }
    $wares = @{}
    $t = [System.IO.File]::ReadAllText($Path, $script:VendorUtf8)
    $m = [regex]::Match($t, '"VoidTraders"\s*:\s*\[')
    if ($m.Success) {
        $i = $m.Index + $m.Length; $depth = 1
        $sign = [regex]::new('[\[\]]')
        for ($b = $sign.Match($t, $i); $b.Success; $b = $b.NextMatch()) { if ($b.Value -eq '[') { $depth++ } else { $depth-- }; if (-not $depth) { break } }
        $part = $t.Substring($i, $(if ($b.Success) { $b.Index } else { $t.Length }) - $i)
        foreach ($o in [regex]::Matches($part, '\{[^{}]*"ItemType"\s*:\s*"(/Lotus/[A-Za-z0-9_/]{1,200})"[^{}]*\}')) {
            $n = @{}
            foreach ($k in 'PrimePrice', 'RegularPrice') { $v = [regex]::Match($o.Value, '"' + $k + '"\s*:\s*(\d{1,9})\b'); $n[$k] = $(if ($v.Success) { [long]$v.Groups[1].Value } else { [long]0 }) }
            $wares[$o.Groups[1].Value] = @{ Credits = $n.RegularPrice; Ducats = $n.PrimePrice }
        }
    }
    $script:VendorTrader = @{ mark = $mark; wares = $wares }
    return $wares
}

function Set-PantheonVendorTraderPrice {
    # A reading of Baro's panel whose amounts are exactly what the game's list says this ware (-Path, from the log)
    # costs: each amount takes its currency (from = 'known price') and the reading is sure, since two sources agree. The
    # question mark after the last amount may have been read as a digit: the list's amount with one digit more counts.
    # Any other amount leaves the reading as it was, unsure. Returns $true when they agree.
    param($Reading, [string]$Vendor, [string]$Path, $Wares)
    if (-not $Reading -or $Vendor -ne 'Baro Ki''Teer' -or -not $Path -or -not $Wares -or -not $Wares.ContainsKey($Path)) { return $false }
    $costs = @($Reading.costs); $qty = $(if ($Reading.item -and $Reading.item.qty) { [int]$Reading.item.qty } else { 1 })
    $want = @(foreach ($c in 'Credits', 'Ducats') { if ([long]$Wares[$Path][$c] -gt 0) { @{ currency = $c; amount = [long]$Wares[$Path][$c] } } })
    if (-not $want.Count -or $costs.Count -ne $want.Count) { return $false }
    $times = 0
    foreach ($q in @(1, $qty) | Select-Object -Unique) {
        $same = $true
        for ($i = 0; $i -lt $want.Count; $i++) {
            $n = $want[$i].amount * $q; $got = [long]$costs[$i].amount
            $open = $i -eq $want.Count - 1 -and -not ($costs[$i].PSObject.Properties['until'] -and $costs[$i].until)
            if ($costs[$i].currency -and $costs[$i].currency -ne $want[$i].currency) { $same = $false }
            elseif ($got -ne $n -and -not ($open -and [math]::Floor($got / 10) -eq $n)) { $same = $false }
        }
        if ($same) { $times = $q; break }
    }
    if (-not $times) { return $false }
    for ($i = 0; $i -lt $want.Count; $i++) {
        foreach ($p in @{ amount = $want[$i].amount * $times; currency = $want[$i].currency; uncertain = $false; why = @(); from = 'known price' }.GetEnumerator()) { $costs[$i] | Add-Member -NotePropertyName $p.Key -NotePropertyValue $p.Value -Force }
    }
    # The path and the price name the ware together, also one the game data has no name for (his sealed box).
    if ($Reading.item -and $Reading.item.name -and [double]$Reading.item.conf -lt 0.94 -and $Reading.item.from -eq 'shown text') { $Reading.item.conf = 1 }
    $Reading | Add-Member -NotePropertyName complete -NotePropertyValue $true -Force
    $Reading.flags = @(@($Reading.flags) | Where-Object { $_ -and $_ -ne 'no look saw every cost' -and $_ -notmatch '^quantity \d+: ' })
    if ($Reading.item -and [double]$Reading.item.conf -ge 0.94 -and -not @($Reading.flags | Where-Object { $_ -match 'differ|^quantity(?! \d+: the costs are for all)' }).Count) { $Reading.uncertain = $false }
    return $true
}

function Select-PantheonVendorDialogReading {
    # (2026-12-23, the lead: a partial price was called sure) A dialog's readings, judged: those taken between its
    # opening and closing by the log's clock (0.3 s before, 0.7 s after). The latest complete reading with nothing
    # unsure wins; else the most readings that agree (complete, the same ware and costs; two settle completeness, never
    # an unread currency or a ware not named); else the reading with the most costs. Returns @{ reading (a copy,
    # uncertain as judged) or $null; sure; count; agree } .
    param($Readings, [long]$OpenMs, [long]$CloseMs)
    $rs = @($Readings | Where-Object { [long]$_.at -ge $OpenMs - 300 -and [long]$_.at -le $CloseMs + 700 })
    $out = @{ reading = $null; sure = $false; count = $rs.Count; agree = 0 }
    $withCost = @($rs | Where-Object { @($_.reading.costs).Count })
    if (-not $withCost.Count) { return $out }
    $keyOf = { param($r) "$(if ($r.item) { $r.item.name })|$(if ($r.item) { $r.item.qty })|" + ((@($r.costs) | ForEach-Object { "$($_.amount) $($_.currency)" }) -join '+') }
    $full = @($withCost | Where-Object { $_.reading.complete })
    $clean = @($full | Where-Object { -not $_.reading.uncertain })
    $best = $null
    if ($clean.Count) { $best = $clean[$clean.Count - 1].reading; $out.sure = $true }
    elseif ($full.Count) {
        $g = @($full | Group-Object { & $keyOf $_.reading } | Sort-Object Count -Descending)[0]
        $best = $g.Group[$g.Count - 1].reading; $out.agree = $g.Count
        $out.sure = $g.Count -ge 2 -and $best.item -and $best.item.name -and -not @($best.costs | Where-Object { -not $_.currency }).Count
    } else { $best = @($withCost | Sort-Object { @($_.reading.costs).Count }, { [long]$_.at } -Descending)[0].reading }
    $copy = [pscustomobject]@{}
    foreach ($p in $best.PSObject.Properties) { $copy | Add-Member -NotePropertyName $p.Name -NotePropertyValue $p.Value -Force }
    $copy | Add-Member -NotePropertyName uncertain -NotePropertyValue (-not $out.sure) -Force
    if ($out.agree -ge 2) { $copy | Add-Member -NotePropertyName flags -NotePropertyValue (@(@($best.flags) | Where-Object { $_ }) + "$($out.agree) readings agree") -Force }
    $out.reading = $copy
    return $out
}

function Select-PantheonVendorBuyReading {
    # (2026-12-25) What the panel showed when a purchase was confirmed (-ConfirmMs), of the dialog's readings taken up to
    # then, never one taken after it (a quantity changed for the next purchase shows another price). The last one, when it
    # is clear by itself; else the dialog's as judged from all of them, unsure when the last one shows other costs. -Name:
    # the ware by the log, laid over the name read. $null with none.
    param($Readings, [long]$OpenMs, [long]$ConfirmMs, [string]$Name, [string]$Path = '')
    $before = @($Readings | Where-Object { $_ -and [long]$_.at -le $ConfirmMs -and @($_.reading.costs).Count } | Sort-Object { [long]$_.at })
    if (-not $before.Count) { return $null }
    $judge = { param($of) $x = (Select-PantheonVendorDialogReading -Readings $of -OpenMs $OpenMs -CloseMs $ConfirmMs).reading; if ($x) { [void](Set-PantheonVendorLogItem -Reading $x -Name $Name -Path $Path) }; $x }
    $last = $before[$before.Count - 1].reading
    $r = & $judge @($before[$before.Count - 1])
    if ($before.Count -eq 1 -or -not $r -or (New-PantheonVendorBuy -AtMs 0 -Reading $r).clear) { return $r }
    $r = & $judge $before
    $sig = { param($x) (@($x.costs) | ForEach-Object { "$($_.amount) $($_.currency)" }) -join '+' }
    if ($r -and (& $sig $last) -ne (& $sig $r)) { $r.uncertain = $true; $r.flags = @(@($r.flags | Where-Object { $_ }) + 'the price changed before the purchase') }
    return $r
}

function New-PantheonVendorBuy {
    # (2026-12-25) One purchase the log saw, with what its panel showed: { at (the log's own time of it, as the purchase
    # list has it), item (the store item's path), read (its panel was read), clear (nothing unsure but what the costs of
    # a quantity stand for), qty (the quantity chosen on the panel; 0: not read), costs }. Reading $null: not read.
    param([long]$AtMs, [string]$Path, $Reading)
    $o = [ordered]@{ at = $AtMs; item = $Path; read = $false; clear = $false; qty = 1; costs = @() }
    if (-not $Reading -or -not @($Reading.costs).Count) { return $o }
    $flags = @($Reading.flags | Where-Object { $_ }); $o.read = $true
    $o.costs = @(foreach ($c in @($Reading.costs)) { [ordered]@{ currency = $(if ($c.currency) { [string]$c.currency } else { $null }); amount = [long]$c.amount } })
    $many = $Reading.PSObject.Properties['header'] -and $Reading.header -eq 'confirm quantity'
    if ($many) { $o.qty = $(if ($flags -match '^quantity not read') { 0 } elseif ($Reading.item -and $Reading.item.qty) { [int]$Reading.item.qty } else { 0 }) }
    $o.clear = -not $Reading.uncertain
    if ($many -and -not $o.clear) {
        # A quantity alone makes the reader unsure (the costs may be for one or for all): the page settles that.
        $o.clear = [bool]($Reading.PSObject.Properties['complete'] -and $Reading.complete -and $Reading.item -and $Reading.item.name -and [double]$Reading.item.conf -ge 0.94 -and
            -not @($Reading.costs | Where-Object { $_.uncertain -or -not $_.currency }).Count -and -not @($flags | Where-Object { $_ -notmatch '^quantity |readings agree$' }).Count)
    }
    return $o
}

function Add-PantheonVendorBuys {
    # The purchases put on a kept row, newest first, each once (`buys`; the newest 50).
    param($Row, $Buys, $Before)
    $seen = @{}
    $all = @(foreach ($b in @(@($Buys) + @($Before) | Where-Object { $_ } | Sort-Object { [long]$_.at } -Descending)) { $k = "$($b.at)|$($b.item)"; if (-not $seen.ContainsKey($k)) { $seen[$k] = 1; $b } })
    if ($all.Count) { $Row | Add-Member -NotePropertyName buys -NotePropertyValue @($all | Select-Object -First $script:VendorKeepTimes) -Force }
}

function Get-PantheonVendorNames {
    # The names to match (vendor-read.js prepare): every named thing for wares, the resources for currencies, from the
    # current game data's raw files; made once per build and kept in CachePath (older builds' copies there deleted).
    # Returns the JSON text, or '' with no game data yet.
    param([string]$AppRoot, [string]$RawDir, [string]$CachePath)
    # (2026-12-23, Forseti's review 11) A kept copy that is not whole JSON (cut short when the process ended mid-write)
    # is deleted and made again, not read for that build for good; it is written to a tmp file and then moved.
    if ($CachePath -and (Test-Path -LiteralPath $CachePath)) {
        $kept = [System.IO.File]::ReadAllText($CachePath, $script:VendorUtf8); $tr = $kept.Trim()
        if ($tr.StartsWith('{') -and $tr.EndsWith('}')) { return $kept }
        Remove-Item -LiteralPath $CachePath -Force -ErrorAction SilentlyContinue
    }
    if (-not $RawDir -or -not (Test-Path -LiteralPath (Join-Path $RawDir 'ExportResources.json'))) { return '' }
    $read = { param($n) $p = Join-Path $RawDir $n; if (Test-Path -LiteralPath $p) { [System.IO.File]::ReadAllText($p, $script:VendorUtf8) } else { '{}' } }
    $others = foreach ($n in 'ExportWeapons.json', 'ExportWarframes.json', 'ExportUpgrades.json', 'ExportSentinels.json', 'ExportGear.json', 'ExportCustoms.json', 'ExportFlavour.json', 'ExportKeys.json', 'ExportRelicArcane.json') { & $read $n }
    $g = @{ RES = (& $read 'ExportResources.json'); OTHERS = (ConvertTo-Json -InputObject @($others) -Compress) }
    $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files @('screenread', 'vendor-read') -Globals $g -Script 'JSON.stringify(PantheonVendorRead.prepare({ resources: RES, others: JSON.parse(OTHERS) }))' -MaxMegabytes 512
    if ($CachePath) {
        $dir = Split-Path $CachePath
        if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
        foreach ($old in @(Get-ChildItem -LiteralPath $dir -Filter 'vendor-names-*.json' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -ne $CachePath })) { Remove-Item -LiteralPath $old.FullName -Force -ErrorAction SilentlyContinue }
        [System.IO.File]::WriteAllText("$CachePath.tmp", $json, $script:VendorUtf8); Move-PantheonFileOver -From "$CachePath.tmp" -To $CachePath
    }
    return $json
}

function Read-PantheonVendorLines {
    # The parser on OCR lines: { found, item, costs, uncertain, flags } (vendor-read.js parse). Names: the JSON text
    # Get-PantheonVendorNames gives ('' for none: every name then reads as not recognised, so uncertain).
    param([string]$AppRoot, $Lines, [string]$Names, [string]$LogItem, [string]$Panel)
    $g = @{ LINES = (ConvertTo-Json -InputObject @($Lines) -Compress -Depth 3); NAMES = $(if ($Names) { $Names } else { '{}' }); LOGITEM = [string]$LogItem; PANEL = [string]$Panel }
    $out = Invoke-PantheonEngine -AppRoot $AppRoot -Files @('screenread', 'vendor-read') -Globals $g -Script 'var C = JSON.parse(NAMES); if (LOGITEM) { C.logItem = LOGITEM; } if (PANEL) { C.panel = PANEL; } JSON.stringify(PantheonVendorRead.parse(JSON.parse(LINES), C))' -MaxMegabytes 128
    return ($out | ConvertFrom-Json)
}

# The sideways stretches tried on a cost whose number OCR dropped, in turn (1.5 read the made-up panel; the others are
# for the game's own font, not yet seen).
$script:VendorStretches = @(1.5, 1.3, 1.7, 2.0)
# (2026-12-27, a real panel's "5,000 Chips" read "51000 Chips" at one stretch) A price of four digits or more without its
# comma, which the game always writes: the comma was lost or taken for a digit, so the next stretches are tried for one with
# it. None has it: the first is kept, and the parser never calls it sure (vendor-read.js number, bare).
function Test-PantheonVendorNoComma { param([string]$Text) return ($Text -split '/')[-1] -match '^\W*[1-9][0-9OoIl|SB]{3,}(?![0-9,.])' }

# (2026-12-23) The cheap check before the parser: a panel's header or its "Purchase for:" / "Obtain the following
# items:" line, as a whole line, loosely (OCR garbles a letter now and then). Without one the parser (a chakra run with
# every name of the game) is not started: in a hub most reads find no panel, and the parser was most of their cost.
$script:VendorPanelLine = '(?i)^\W*purchase\s+f[o0]r[^\s0-9]{0,2}\s?.*\d\W*$|^\W*c[o0]nf\S{0,4}\s*[pq]\S{5,9}\W*$|^\W*obta\S*\s+the\s+follow|^\W*purchase\s*f[o0]r\s*:'
function Test-PantheonVendorPanelLines {
    param($Lines)
    foreach ($l in @($Lines)) { if ($l -and ([string]$l.text) -match $script:VendorPanelLine) { return $true } }
    return $false
}

function Read-PantheonVendorAfterSlash {
    # (2026-12-25, a real visit: "<owned>/5,000 Chips" was on the screen in full and left out by every look) A cost row's part
    # (one row) read from its slash on, without the owned count whose length makes OCR drop the row. Returns @{ text
    # ('0/5,000 Chips': the slash was seen, the owned count is not read); x (where it begins); looks }, text '' when no slash
    # or no number was found.
    param([System.Drawing.Bitmap]$Bitmap, [System.Drawing.Rectangle]$Part)
    $out = @{ text = ''; x = 0; looks = 0 }
    $from = [Pantheon.VendorScreen]::AfterSlash($Bitmap, $Part)
    if ($from -lt 0 -or $Part.Right - $from -lt 8) { return $out }
    $rest = New-Object System.Drawing.Rectangle $from, $Part.Y, ($Part.Right - $from), $Part.Height
    foreach ($sx in $script:VendorStretches) {
        $z = [Pantheon.VendorScreen]::StretchPart($Bitmap, $rest, $sx); if (-not $z) { break }
        $out.looks++
        try { $got = @(Read-PantheonRelicOcrLines -Bitmap $z | Sort-Object { [double]$_.x }) } finally { $z.Dispose() }
        $t = ((@($got) | ForEach-Object { $_.text }) -join ' ').Trim() -replace '^[^0-9A-Za-z]+', ''
        if ($t -match '^[0-9OoIl|SB]') {
            $bare = Test-PantheonVendorNoComma -Text $t
            if (-not $out.text -or -not $bare) { $out.text = '0/' + $t; $out.x = $from }
            if (-not $bare) { break }
        }
    }
    return $out
}

function Read-PantheonVendorMissing {
    # The numbers OCR left out beside a currency it read (the parser's "missing"): the part left of the currency's name,
    # stretched sideways and read again until a number comes. Returns @{ lines (to parse with the others); looks }.
    param([System.Drawing.Bitmap]$Bitmap, $Missing)
    $out = @{ lines = (New-Object System.Collections.ArrayList); looks = 0 }
    foreach ($m in @($Missing)) {
        $x1 = [int][math]::Floor([double]$m.x) - 2; $y0 = [int][math]::Floor([double]$m.y - [double]$m.h * 0.4); $hh = [int][math]::Ceiling([double]$m.h * 1.8)
        if ($x1 -lt 8) { continue }
        # (2026-12-25) Not the whole width left of it: a number is at most about 20 letters wide.
        $x0 = [int][math]::Max(0, $x1 - 16 * [double]$m.h)
        $part = New-Object System.Drawing.Rectangle $x0, ([math]::Max(0, $y0)), ($x1 - $x0), $hh
        $cost = Read-PantheonVendorAfterSlash -Bitmap $Bitmap -Part $part; $out.looks += $cost.looks
        if ($cost.text) { [void]$out.lines.Add([ordered]@{ text = $cost.text; x = [math]::Max(0.0, [double]$m.x - 1 - $cost.text.Length); y = [double]$m.y; w = 1; h = [double]$m.h }); continue }
        $text = ''
        foreach ($sx in $script:VendorStretches) {
            $z = [Pantheon.VendorScreen]::StretchPart($Bitmap, $part, $sx); if (-not $z) { break }
            $out.looks++
            try { $got = @(Read-PantheonRelicOcrLines -Bitmap $z) } finally { $z.Dispose() }
            $t = (($got | Sort-Object { [double]$_.x } | ForEach-Object { $_.text }) -join ' ').Trim()
            if ($t -match '\d') { $bare = Test-PantheonVendorNoComma -Text $t; if (-not $text -or -not $bare) { $text = $t }; if (-not $bare) { break } }
        }
        if ($text) { [void]$out.lines.Add([ordered]@{ text = $text; x = [math]::Max(0.0, [double]$m.x - 1 - $text.Length); y = [double]$m.y; w = 1; h = [double]$m.h }) }
    }
    return $out
}

# ---- one panel, looked at more than once (2026-12-25) ----------------------------------------------------------------
# The reader keeps one JavaScript engine open with the game's names loaded (New-PantheonVendorEngine); a panel's looks
# are kept in it (R) and put together there (vendor-read.js merge, more). The first look is the crop as it is; the next
# ones are the panel's own box from a fresh picture, stretched differently each time: OCR gives the same answer for the
# same picture, and 1.5 sideways brought back the numbers it drops.
$script:VendorLookScales = @(@(1.0, 1.0), @(1.5, 1.0), @(1.3, 1.3), @(1.7, 1.25))

function New-PantheonVendorEngine {
    # The engine with the names ready: a session for Read-PantheonVendorLook. Names: Get-PantheonVendorNames' text.
    param([string]$AppRoot, [string]$Names)
    $s = New-PantheonEngineSession -AppRoot $AppRoot -Files @('screenread', 'vendor-read') -MaxMegabytes 256
    try { [void](Invoke-PantheonEngineSession -Session $s -Globals @{ NAMES = $(if ($Names) { $Names } else { '{}' }) } -Script 'var C = PantheonVendorRead.ready(JSON.parse(NAMES)), R = []; NAMES = ""; "ok"') } catch { Close-PantheonEngineSession -Session $s; throw }
    return $s
}

function Add-PantheonVendorLookLines {
    # One look's OCR lines given to the engine. -First: a new panel (the looks before are let go). -Replace: instead of
    # the last look (its missing numbers were found). Returns @{ look; merged; more }: this look's reading, every look
    # so far as one reading, and whether another look is wanted.
    param($Engine, $Lines, [string]$Panel, [switch]$First, [switch]$Replace)
    $g = @{ LINES = (ConvertTo-Json -InputObject @($Lines) -Compress -Depth 4); PANEL = [string]$Panel; HOW = $(if ($First) { 'first' } elseif ($Replace) { 'replace' } else { 'next' }) }
    $js = 'if (HOW === "first") { R = []; } if (HOW === "replace") { R.pop(); } C.panel = PANEL; R.push(JSON.stringify(PantheonVendorRead.parse(JSON.parse(LINES), C)));' +
        'var A = R.map(function (t) { return JSON.parse(t); }), L = A[A.length - 1]; JSON.stringify({ look: L, more: PantheonVendorRead.more(A), merged: PantheonVendorRead.merge(R.map(function (t) { return JSON.parse(t); })) })'
    return (Invoke-PantheonEngineSession -Session $Engine -Globals $g -Script $js | ConvertFrom-Json)
}

function ConvertFrom-PantheonVendorScale {
    # Lines read from a scaled part (PantheonVendor.cs ScalePart) put back in the whole crop's pixels.
    param($Lines, [int]$X, [int]$Y, [double]$Sx, [double]$Sy, [int]$Pad = 20)
    return @(foreach ($l in @($Lines)) {
        $o = [ordered]@{ text = $l.text; x = [math]::Round(([double]$l.x - $Pad) / $Sx + $X, 1); y = [math]::Round(([double]$l.y - $Pad) / $Sy + $Y, 1); w = [math]::Round([double]$l.w / $Sx, 1); h = [math]::Round([double]$l.h / $Sy, 1) }
        if ($l.icons) { $o.icons = $l.icons }   # (proportions: the same at every size)
        $o
    })
}

function Read-PantheonVendorGaps {
    # The rows a look left out whole (vendor-read.js gaps: where each should stand): that row across the panel, stretched
    # and read alone until it gives a cost, or at least a currency's name (its number is then looked for by
    # Read-PantheonVendorMissing). Returns @{ lines; looks }.
    # (2026-12-27) A row may be an icon and a number with no name ("<icon> 30,000", Standing): taken only when two stretches
    # give the same number and none a longer one that ends in it (a first digit lost by the others).
    param([System.Drawing.Bitmap]$Bitmap, $Gaps)
    $out = @{ lines = (New-Object System.Collections.ArrayList); looks = 0 }
    foreach ($m in @($Gaps | Select-Object -First 2)) {
        $h = [double]$m.h; $x0 = [int][math]::Max(0, [math]::Floor([double]$m.x)); $y0 = [int][math]::Max(0, [math]::Floor([double]$m.y - $h * 0.45))
        $w = [int][math]::Min($Bitmap.Width - $x0, 26 * $h); $hh = [int][math]::Min($Bitmap.Height - $y0, [math]::Ceiling($h * 1.9))
        if ($m.PSObject.Properties['top']) { $cut = [int][math]::Ceiling([double]$m.top) - $y0; if ($cut -gt 0) { $y0 += $cut; $hh -= $cut } }   # none of the line above
        if ($w -lt 40 -or $hh -lt 8) { continue }
        $part = New-Object System.Drawing.Rectangle $x0, $y0, $w, $hh
        $cost = Read-PantheonVendorAfterSlash -Bitmap $Bitmap -Part $part; $out.looks += $cost.looks
        if ($cost.text -match '[A-Za-z]{3}') { [void]$out.lines.Add([ordered]@{ text = $cost.text; x = [double]$cost.x; y = [double]$m.y; w = [double](11 * $cost.text.Length); h = $h }); continue }
        $name = $null; $numbers = @()
        foreach ($sx in $script:VendorStretches) {
            $z = [Pantheon.VendorScreen]::StretchPart($Bitmap, $part, $sx); if (-not $z) { break }
            $out.looks++
            try { $got = @(Read-PantheonRelicOcrLines -Bitmap $z | Sort-Object { [double]$_.x }) } finally { $z.Dispose() }
            if (-not $got.Count) { continue }
            $t = (($got | ForEach-Object { $_.text }) -join ' ').Trim()
            $x = $x0 + [math]::Max(0.0, ([double]$got[0].x - 20) / $sx); $last = $got[$got.Count - 1]
            $row = [ordered]@{ text = $t; x = [math]::Round($x, 1); y = [double]$m.y; w = [math]::Round([math]::Max(1.0, $x0 + ([double]$last.x + [double]$last.w - 20) / $sx - $x), 1); h = $h }
            if ($t -match '\d\D*[A-Za-z]{3}') { $name = $row; break }
            if (-not $name -and $t -match '[A-Za-z]{3}') { $name = $row }
            $n = Get-PantheonVendorLoneNumber -Text $t
            if ($n) { $row.text = $n.text; $numbers += @{ digits = $n.digits; whole = $n.whole; row = $row } }
        }
        if (-not $name) { $name = Select-PantheonVendorLoneNumber -Numbers $numbers }
        if ($name) { [void]$out.lines.Add($name) }
    }
    return $out
}

function Get-PantheonVendorLoneNumber {
    # What a row that is only an icon and a number says: @{ text; digits; whole }, or nothing for any other text. An icon read
    # as a sign or a letter is left out, unless it may be a digit (O, I, l, S, B). whole: written as the game writes it.
    param([string]$Text)
    $t = ($Text -replace '^[^0-9OoIl|SB]{1,3}\s+(?=\d)', '' -replace '^[^\s0-9OIl|S]\s+(?=[1-9]\d{0,2}(,\d{3})+\s*$)', '').Trim()   # (a B, too, before a number with its commas: Standing's icon)
    if ($t -notmatch '^[0-9OoIl|SB][0-9OoIl|SB ,.]*$') { return }
    $d = $t -replace '[^0-9OoIl|SB]', '' -creplace '[Oo]', '0' -creplace '[Il|]', '1' -creplace 'S', '5' -creplace 'B', '8'
    return @{ text = $t; digits = $d; whole = [bool]($t -match '^[1-9]\d{0,2}([,.]\d{3})*$') }
}

function Select-PantheonVendorLoneNumber {
    # The row whose number two looks read alike and whole, when no look saw a longer number that ends in it; else nothing.
    param($Numbers)
    foreach ($n in @($Numbers)) {
        if (-not $n.whole -or @($Numbers | Where-Object { $_.whole -and $_.digits -ceq $n.digits }).Count -lt 2) { continue }
        if (@($Numbers | Where-Object { $_.digits.Length -gt $n.digits.Length -and $_.digits.EndsWith($n.digits) }).Count) { continue }
        return $n.row
    }
}
# (2026-12-26) A price on the lead line ("Purchase for <icon> 220,000 + <icon> 300?"): the words' places tell where each
# icon stands, which names the currency (PantheonVendor.cs FindPriceIcon), and whether a first digit was lost before a number.
$script:VendorPriceLine = '(?i)^\W{0,3}\S{6,10}\s+f[o0]r.*\d'
function Get-PantheonVendorPriceParts {
    # The numbers of such a line by its words (@{ text; x; y; w; h }): @{ unit (from the P of "Purchase" to the f of "for");
    # mid (the letters' middle); parts = @(@{ from; to (where the icon must be); else (the next word's start, when the
    # first is one digit, which may be an icon read as one); apart (the widest space inside the number) }) } or $null.
    param($Words)
    $ws = @($Words); $for = -1
    for ($i = 1; $i -lt [math]::Min(4, $ws.Count); $i++) { if ([string]$ws[$i].text -match '(?i)^f[o0]r') { $for = $i; break } }
    if ($for -lt 1) { return $null }
    $first = $ws[$for - 1]; $unit = [double]$ws[$for].x - [double]$first.x
    if ($unit -lt 20) { return $null }
    $parts = New-Object System.Collections.ArrayList; $own = New-Object System.Collections.ArrayList
    $from = [double]$ws[$for].x + 0.31 * $unit   # past the r: "for" itself may have the icon's edge in it
    $done = {
        if ($own.Count) {
            $gap = 0.0; for ($k = 1; $k -lt $own.Count; $k++) { $gap = [math]::Max($gap, ([double]$own[$k].x - [double]$own[$k - 1].x - [double]$own[$k - 1].w) / $unit) }
            $one = $own.Count -gt 1 -and ([string]$own[0].text).Length -eq 1
            [void]$parts.Add(@{ from = $from; to = [double]$own[0].x; else = $(if ($one) { [double]$own[1].x } else { $null }); apart = [math]::Round($gap, 3) })
        }
    }
    for ($i = $for + 1; $i -lt $ws.Count; $i++) {
        $t = [string]$ws[$i].text
        if ($t -match '^\+.*\d') { . $done; $own.Clear(); [void]$own.Add($ws[$i]); $from = 1e9; continue }   # (the plus sign on the number: the icon between is not to be told)
        if ($t -match '\d') { [void]$own.Add($ws[$i]) }
        if ($t.Contains('+')) { . $done; $own.Clear(); $from = [double]$ws[$i].x + [double]$ws[$i].w }
    }
    . $done
    return @{ unit = $unit; mid = [double]$first.y + [double]$first.h / 2; parts = @($parts) }
}

function Get-PantheonVendorPriceIcons {
    # What stands before each number of the line: @(@{ kind ('' for none known); gap; extra; lone (the number begins with one
    # digit set apart); apart; w; h; r; g; b }), sizes as parts of the unit. Tall: how much more the picture is stretched
    # down than across.
    param([System.Drawing.Bitmap]$Bitmap, $Words, [double]$Tall = 1)
    $p = Get-PantheonVendorPriceParts -Words $Words
    if (-not $p -or -not $p.parts.Count -or $p.parts.Count -gt 4) { return @() }
    $uy = $p.unit * $Tall; $y = [int][math]::Floor($p.mid - 0.19 * $uy); $hh = [int][math]::Ceiling(0.38 * $uy)
    return @(foreach ($n in $p.parts) {
        $got = $null; $lone = $false
        foreach ($to in @($n.to, $n.else)) {
            if ($null -eq $to -or ($got -and $got.Kind) -or $to -le $n.from) { continue }
            $x = [int][math]::Floor($n.from); $got = [Pantheon.VendorScreen]::FindPriceIcon($Bitmap, (New-Object System.Drawing.Rectangle $x, $y, ([int][math]::Floor($to) - $x), $hh), $p.unit, $uy)
            $lone = $null -ne $n.else -and $to -eq $n.to
        }
        if (-not $got) { $got = New-Object Pantheon.VendorScreen+PriceIcon }
        [ordered]@{ kind = [string]$got.Kind; gap = $got.Gap; extra = [bool]$got.Extra; lone = $lone; apart = $n.apart; w = $got.W; h = $got.H; r = $got.R; g = $got.G; b = $got.B }
    })
}

function Read-PantheonVendorOcr {
    # The OCR lines of a picture, a price's line with its icons.
    param([System.Drawing.Bitmap]$Bitmap, [double]$Tall = 1)
    $lines = @(Read-PantheonRelicOcrLines -Bitmap $Bitmap -WordsOf $script:VendorPriceLine)
    foreach ($l in $lines) { if ($l.words) { $icons = @(Get-PantheonVendorPriceIcons -Bitmap $Bitmap -Words $l.words -Tall $Tall); $l.Remove('words'); if ($icons.Count) { $l.icons = $icons } } }
    return $lines
}

function Read-PantheonVendorLook {
    # One look at a crop: OCR, the cheap check, the engine. Look: 0 for a new panel, else how many looks it has had; Box:
    # the panel's place from the look before. Returns @{ found; answer (Add-PantheonVendorLookLines); header (a Rectangle
    # or $null); ms; strips }. The picture is not let go here (the caller learns the header from it).
    param([System.Drawing.Bitmap]$Bitmap, $Engine, [string]$Panel, [int]$Look, $Box)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $out = @{ found = $false; answer = $null; header = $null; ms = 0; strips = 0 }
    $scale = $script:VendorLookScales[[math]::Min($Look, $script:VendorLookScales.Count - 1)]
    $lines = $null
    if ($Look -gt 0 -and $Box) {
        $u = [double]$Box.h
        $x = [int][math]::Max(0, [double]$Box.x - 3 * $u); $y = [int][math]::Max(0, [double]$Box.y - $u)
        $rect = New-Object System.Drawing.Rectangle $x, $y, ([int][math]::Min($Bitmap.Width - $x, [double]$Box.x2 - $x + 3 * $u)), ([int][math]::Min($Bitmap.Height - $y, [double]$Box.y2 - $y + $u))
        $z = [Pantheon.VendorScreen]::ScalePart($Bitmap, $rect, $scale[0], $scale[1])
        if ($z) { try { $lines = ConvertFrom-PantheonVendorScale -Lines (Read-PantheonVendorOcr -Bitmap $z -Tall ($scale[1] / $scale[0])) -X $x -Y $y -Sx $scale[0] -Sy $scale[1] } finally { $z.Dispose() } }
    }
    if ($null -eq $lines) { $lines = @(Read-PantheonVendorOcr -Bitmap $Bitmap) }
    if (Test-PantheonVendorPanelLines -Lines $lines) {
        $a = Add-PantheonVendorLookLines -Engine $Engine -Lines $lines -Panel $Panel -First:($Look -eq 0)
        # (2026-12-25, a real visit: the Chips row of two panels in five was left out by every look) A place where a cost row
        # should stand and none was read: that row alone, stretched, before the numbers below.
        if ($Look -gt 0 -and $a.look.PSObject.Properties['gaps'] -and @($a.look.gaps).Count -and -not $a.merged.complete) {
            $rows = Read-PantheonVendorGaps -Bitmap $Bitmap -Gaps @($a.look.gaps); $out.strips += $rows.looks
            # (what OCR made of such a row at first goes, else the two would be read as one row)
            if ($rows.lines.Count) { $lines = @($lines | Where-Object { $o = $_; -not @($rows.lines | Where-Object { [math]::Abs([double]$_.y - [double]$o.y) -lt 0.6 * [double]$_.h -and [double]$o.x -lt [double]$_.x + [double]$_.w }).Count }) + @($rows.lines); $a = Add-PantheonVendorLookLines -Engine $Engine -Lines $lines -Panel $Panel -Replace }
        }
        # A number still missing after the second look at the panel: its own strip, stretched (as Read-PantheonVendorPicture).
        if ($Look -gt 0 -and @($a.look.missing).Count -and @($a.merged.missing).Count) {
            $strips = Read-PantheonVendorMissing -Bitmap $Bitmap -Missing @($a.look.missing); $out.strips += $strips.looks
            if ($strips.lines.Count) { $a = Add-PantheonVendorLookLines -Engine $Engine -Lines (@($lines) + @($strips.lines)) -Panel $Panel -Replace }
        }
        # (2026-12-26) A quantity of 1, which OCR leaves out: found by its shape under the header.
        if ($a.look.found -and $a.look.PSObject.Properties['headerAt'] -and @($a.look.flags) -match '^quantity not read') {
            $h = $a.look.headerAt; $one = [Pantheon.VendorScreen]::FindLoneOne($Bitmap, (New-Object System.Drawing.Rectangle ([int]$h.x), ([int]$h.y), ([int]([double]$h.x2 - [double]$h.x)), ([int]$h.h)))
            if (-not $one.IsEmpty) { $lines = @($lines) + @([ordered]@{ text = '1'; x = $one.X; y = $one.Y; w = $one.Width; h = $one.Height }); $a = Add-PantheonVendorLookLines -Engine $Engine -Lines $lines -Panel $Panel -Replace }
        }
        $out.found = [bool]$a.look.found; $out.answer = $a
        if ($out.found -and $Look -eq 0 -and $a.look.PSObject.Properties['headerAt']) {
            $h = $a.look.headerAt
            $out.header = New-Object System.Drawing.Rectangle ([int]$h.x), ([int]$h.y), ([int]([double]$h.x2 - [double]$h.x)), ([int]$h.h)
        }
    }
    $out.ms = [int]$sw.ElapsedMilliseconds
    return $out
}

function Add-PantheonVendorPanelLook {
    # A look at a part's panel, kept in the part (open) and shown at once (Box.Latest, which /api/vendors/prices gives to
    # the page; before 2026-12-25 a price waited for its panel to close). New: the panel was not up before. SeenAt: when
    # the screen changed to it. Once no more looks are wanted the reading is handed over (Complete-PantheonVendorPanel).
    param($Part, $Box, $Look, [long]$AtMs, [long]$SeenAt, [switch]$New)
    if ($New) { Complete-PantheonVendorPanel -Part $Part -Box $Box; $Part.open = @{ at = $AtMs; seen = $SeenAt; looks = 0; more = $true; box = $null; merged = $null; handed = $false } }
    $o = $Part.open
    $o.looks = [int]$o.looks + 1
    if ($Look.found) { $o.merged = $Look.answer.merged; $o.more = [bool]$Look.answer.more; if ($Look.answer.look.PSObject.Properties['box']) { $o.box = $Look.answer.look.box } }
    elseif ([int]$o.looks -ge $script:VendorLookScales.Count) { $o.more = $false }
    if ($Look.found -and @($o.merged.costs).Count) {
        $seq = $(if ($Box['Latest']) { [int]$Box.Latest.seq } else { 0 }) + $(if ($New -or -not $o['shown']) { 1 } else { 0 })
        if (-not $o['shown']) { $o.shown = $true; $o.ms = $Box.FirstMs = [int][math]::Max(0, [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [long]$o.seen) }
        $Box.Latest = @{ seq = $seq; at = [long]$o.at; ms = [int]$Box.FirstMs; panel = [string]$Part.id; looks = [int]$o.looks; done = (-not $o.more); reading = $o.merged }
    }
    if (-not $o.more) { Complete-PantheonVendorPanel -Part $Part -Box $Box -KeepOpen }
}

function Complete-PantheonVendorPanel {
    # A panel read as often as wanted, or gone from the screen: its reading handed over once (Box.Readings, kept by the
    # helper with the log's dialog). -KeepOpen: it is still up (it is not read again until the screen changes).
    param($Part, $Box, [switch]$KeepOpen)
    $o = $Part['open']
    if (-not $o) { return }
    if (-not $o.handed -and $o.merged) {
        $o.handed = $true
        # (2026-12-25) How long the first price took from the screen's change, and the looks: kept with the row, to tell
        # after a real visit how fast it was.
        if ($o['shown']) { $o.merged | Add-Member -NotePropertyName firstMs -NotePropertyValue ([int]$o.ms) -Force }
        [void]$Box.Readings.Add(@{ at = [long]$o.at; reading = $o.merged; panel = [string]$Part.id })
        if ($Box['Latest'] -and [long]$Box.Latest.at -eq [long]$o.at) { $l = @{} + $Box.Latest; $l.done = $true; $Box.Latest = $l }
    }
    $o.more = $false
    if (-not $KeepOpen) { $Part.open = $null }
}

function Set-PantheonVendorLogItem {
    # (2026-12-25) The ware the log names for a dialog (its PopulateInfo line, seconds late) laid over what the screen
    # showed, once the two are tied by time: a name not read, or read loosely, becomes the log's; one read clearly and
    # different makes the reading unsure. Before, the reader took the open dialog's name as it read, and with the log
    # behind that could be the ware before. Returns $true when the reading changed.
    # (2026-12-26) -Path with no name (the game data has none for packs and boxes): the ware is certain by its path, and a title
    # two looks read alike is its name.
    param($Reading, [string]$Name, [string]$Path = '')
    if (-not $Reading) { return $false }
    if (-not $Name) {
        $t = $Reading.item
        if (-not $Path -or -not $t -or $t.from -ne 'shown text' -or -not $t.PSObject.Properties['same'] -or -not $t.same) { return $false }
        $Name = [string]$t.name
    }
    $plain = { param($t) ([string]$t).ToLowerInvariant() -replace '[^a-z0-9]', '' }
    $item = $Reading.item
    $clear = $item -and [double]$item.conf -ge 0.94
    if ($clear -and (& $plain $item.name) -eq (& $plain $Name)) { $item | Add-Member -NotePropertyName from -NotePropertyValue 'log and screen' -Force; return $true }
    # ("Kuva" for the log's "5 x Kuva", a blueprint's name shortened: one within the other is the same ware)
    if ($clear) {
        $a = & $plain $item.name; $b = & $plain $Name
        if (-not ($a.Contains($b) -or $b.Contains($a))) { $Reading.flags = @(@($Reading.flags) + 'the log and the screen name differ' | Where-Object { $_ } | Select-Object -Unique); $Reading.uncertain = $true; return $true }
        return $false
    }
    $qty = $(if ($item -and $item.qty) { [int]$item.qty } else { 1 })
    $Reading.item = [pscustomobject]@{ name = $Name; qty = $qty; conf = 1; from = 'log' }
    $Reading.flags = @(@($Reading.flags) | Where-Object { $_ -and $_ -notmatch '^item (not recognised|read loosely)|^another ware' })
    $whole = $Reading.PSObject.Properties['complete'] -and $Reading.complete
    if ($whole -and @($Reading.costs).Count -and -not @($Reading.costs | Where-Object { $_.uncertain }).Count -and -not @($Reading.flags | Where-Object { $_ -match 'differ|^quantity(?! \d+: the costs are for all)' }).Count) { $Reading.uncertain = $false }
    return $true
}

function Read-PantheonVendorPicture {
    # One crop of the confirm panel, read: Windows OCR (Pantheon.RelicScreen.psm1, from memory), then the parser. A cost
    # row whose currency was read without its number (the parser's "missing") gets a second look: the part left of the
    # currency's name, stretched sideways (PantheonVendor.cs StretchPart), read again until a number comes, and parsed
    # anew with it. The picture is let go here, whatever happens. Returns the parse with ms and second (looks taken).
    # -LogItem: the item's name from the game's log (its PopulateInfo line), when known. -Panel: 'left' for the left-anchored panel's area (its button gap is checked). cheap = $true in the result: the
    # cheap check found no panel line and the parser was not run.
    param([System.Drawing.Bitmap]$Bitmap, [string]$AppRoot, [string]$Names, [string]$LogItem, [string]$Panel)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $second = 0
    try {
        $lines = @(Read-PantheonRelicOcrLines -Bitmap $Bitmap)
        if (-not (Test-PantheonVendorPanelLines -Lines $lines)) {
            return [pscustomobject]@{ found = $false; item = $null; costs = @(); uncertain = $false; flags = @('no confirm panel'); missing = @(); shop = $false
                header = ''; lead = ''; limit = $null; noPrice = $false; cheap = $true; ms = [int]$sw.ElapsedMilliseconds; second = 0 }
        }
        $r = Read-PantheonVendorLines -AppRoot $AppRoot -Lines $lines -Names $Names -LogItem $LogItem -Panel $Panel
        if (@($r.missing).Count) {
            $strips = Read-PantheonVendorMissing -Bitmap $Bitmap -Missing @($r.missing)
            $more = $strips.lines; $second += $strips.looks
            if ($more.Count) { $r = Read-PantheonVendorLines -AppRoot $AppRoot -Lines (@($lines) + @($more)) -Names $Names -LogItem $LogItem -Panel $Panel }
        }
    } finally { $Bitmap.Dispose() }
    $r | Add-Member -NotePropertyName ms -NotePropertyValue ([int]$sw.ElapsedMilliseconds)
    $r | Add-Member -NotePropertyName second -NotePropertyValue $second
    return $r
}

function Get-PantheonVendorPrices {
    # The kept readings, newest week first: @{ v = 1; rows = @(...) }. -Week: that week's rows only.
    # (2026-12-27, a review) A damaged file gives the copy before it (prices.json.prev). A file that cannot be opened is
    # waited for; still held, a reader gets that copy too, and a write is refused (Save-PantheonOwnFile), so nothing is lost.
    # Before, one damaged file was every kept price gone.
    param($Settings, [string]$Week)
    $doc = Read-PantheonOwnFile -Path (Join-Path (Get-PantheonVendorFolder -Settings $Settings) 'prices.json') -Needs 'rows'
    $rows = @(if ($doc) { $doc.rows | Where-Object { $_ -and $_.vendor -and $_.week } })
    if ($Week) { $rows = @($rows | Where-Object { $_.week -eq $Week }) }
    return @($rows | Sort-Object @{ e = { $_.week }; Descending = $true }, @{ e = { [long]$_.lastAt }; Descending = $true })
}

function Add-PantheonVendorPrice {
    # One reading kept: a row per vendor, week and ware (a ware not recognised is kept by its costs, marked uncertain). A
    # sure reading takes the place of an uncertain one; a second sure reading with other costs takes its place and the
    # row says the price changed in the week; otherwise the row counts one more read. Keeps the newest weeks and rows
    # only. Returns the row kept, or $null when the reading has no cost (nothing to keep). -BoughtAtMs: when the
    # log saw the ware bought in that dialog (kept as boughtAt). -Buys: those purchases with what the panel showed at
    # each (New-PantheonVendorBuy); they stay on the row also when its price changes, each with its own costs.
    param($Settings, [string]$Vendor, $Reading, [long]$AtMs, [int]$KeepWeeks = $script:VendorKeepWeeks, [int]$KeepRows = $script:VendorKeepRows, [long[]]$BoughtAtMs = @(), $Buys = @())
    if (-not $Reading -or -not $Reading.found -or -not @($Reading.costs).Count) { return $null }
    $costs = @(foreach ($c in @($Reading.costs)) { $o = [ordered]@{ currency = $(if ($c.currency) { [string]$c.currency } else { $null }); amount = [long]$c.amount; uncertain = [bool]$c.uncertain }; if ($c.PSObject.Properties['shown'] -and $c.shown) { $o.shown = [string]$c.shown }; if ($c.PSObject.Properties['from'] -and $c.from) { $o.from = [string]$c.from }; $o })   # shown: Credits by a place's name (H\u00f6llars, Bits)
    $item = $(if ($Reading.item -and $Reading.item.name) { [string]$Reading.item.name } else { '' })
    $qty = $(if ($Reading.item -and $Reading.item.qty) { [int]$Reading.item.qty } else { 1 })
    $why = @(@($Reading.flags) + @(foreach ($c in @($Reading.costs)) { @($c.why) }) | Where-Object { $_ -and $_ -ne 'no confirm panel' } | Select-Object -Unique)
    $week = Get-PantheonVendorWeek -AtMs $AtMs
    $vendorName = $(if ($Vendor) { $Vendor } else { 'a vendor' })
    $sig = ($costs | ForEach-Object { "$($_.amount) $($_.currency)" }) -join ' + '
    $rows = New-Object System.Collections.ArrayList
    foreach ($r in @(Get-PantheonVendorPrices -Settings $Settings)) { [void]$rows.Add($r) }   # (review 4) never written over a file not read
    $key = { param($r) "$($r.vendor)|$($r.week)|$(if ($r.item) { $r.item } else { '?' + $r.costText })" }
    $new = [pscustomobject][ordered]@{ vendor = $vendorName; week = $week; item = $item; qty = $qty; costs = $costs; costText = $sig; uncertain = [bool]$Reading.uncertain
        why = $why; changed = $false; firstAt = $AtMs; lastAt = $AtMs; reads = 1; times = @($AtMs) }
    foreach ($n in 'firstMs', 'looks') { if ($Reading.PSObject.Properties[$n]) { $new | Add-Member -NotePropertyName $n -NotePropertyValue ([int]$Reading.$n) } }
    $timesOf = { param($r, [long]$at) @(@($at) + @(if ($r.PSObject.Properties['times']) { @($r.times) } else { @([long]$r.lastAt) }) | Select-Object -First $script:VendorKeepTimes) }
    $k = & $key $new
    $had = $null; foreach ($r in $rows) { if ((& $key $r) -eq $k) { $had = $r; break } }
    $kept = $new
    if ($had) {
        if ($had.uncertain -and -not $new.uncertain) { $new.firstAt = [long]$had.firstAt; $new.reads = [int]$had.reads + 1; $new.times = & $timesOf $had $AtMs; [void]$rows.Remove($had); [void]$rows.Add($new) }
        elseif (-not $had.uncertain -and -not $new.uncertain -and $had.costText -ne $sig) { $new.firstAt = [long]$had.firstAt; $new.reads = [int]$had.reads + 1; $new.changed = $true; $new.times = & $timesOf $had $AtMs; [void]$rows.Remove($had); [void]$rows.Add($new) }
        else { $t = & $timesOf $had $AtMs; $had.lastAt = $AtMs; $had.reads = [int]$had.reads + 1; if ($had.PSObject.Properties['times']) { $had.times = $t } else { $had | Add-Member -NotePropertyName times -NotePropertyValue $t }; $kept = $had }
    } else { [void]$rows.Add($new) }
    # (2026-12-23, the lead: "bought at this price") The purchases the log saw in the dialog this reading came from,
    # newest first: kept on the row, and carried to a row that takes its place at the same price (not to a new price).
    # How many were bought the log does not say: boughtAt is when, never a count of items.
    $boughtBefore = @(if ($kept.PSObject.Properties['boughtAt']) { @($kept.boughtAt) } elseif ($had -and $had -ne $kept -and $had.costText -eq $kept.costText -and $had.PSObject.Properties['boughtAt']) { @($had.boughtAt) })
    $boughtNow = @(@($BoughtAtMs) | Where-Object { [long]$_ -gt 0 } | ForEach-Object { [long]$_ } | Sort-Object -Descending)
    if ($boughtNow.Count -or $boughtBefore.Count) { $kept | Add-Member -NotePropertyName boughtAt -NotePropertyValue @(@($boughtNow) + @($boughtBefore) | Select-Object -Unique | Select-Object -First $script:VendorKeepTimes) -Force }
    Add-PantheonVendorBuys -Row $kept -Buys $Buys -Before $(if ($had -and $had.PSObject.Properties['buys']) { @($had.buys) } else { @() })
    $weeks = @($rows | ForEach-Object { $_.week } | Sort-Object -Unique -Descending | Select-Object -First $KeepWeeks)
    $left = @($rows | Where-Object { $weeks -contains $_.week } | Sort-Object @{ e = { [long]$_.lastAt }; Descending = $true } | Select-Object -First $KeepRows)
    Save-PantheonVendorRows -Settings $Settings -Rows $left
    return $kept
}

function Add-PantheonVendorBought {
    # (2026-12-25, a real visit: a card bought from a panel up for 1.1 s, which no look had read, was not marked bought)
    # A purchase the log saw in a dialog that gave no reading: noted on this week's row of that ware, its price and reads
    # left as they are. The row of the same vendor, else one kept while the vendor was not known; not one whose price
    # changed in the week (which price was paid is not known). Returns the row, or $null with none (the log's own
    # purchases list has it anyway).
    param($Settings, [string]$Vendor, [string]$Item, [long[]]$BoughtAtMs, $Buys = @())
    $at = @(@($BoughtAtMs) | Where-Object { [long]$_ -gt 0 } | Sort-Object -Descending)
    if (-not $Item -or -not $at.Count) { return $null }
    $week = Get-PantheonVendorWeek -AtMs $at[0]
    $rows = @(Get-PantheonVendorPrices -Settings $Settings)
    $of = @($rows | Where-Object { $_.week -eq $week -and $_.item -eq $Item })
    $row = @(@($of | Where-Object { $Vendor -and $_.vendor -eq $Vendor }) + @($of | Where-Object { $_.vendor -eq 'a vendor' }))[0]
    if (-not $row -and -not $Vendor -and $of.Count -eq 1) { $row = $of[0] }
    if (-not $row -or $row.changed) { return $null }
    $before = @(if ($row.PSObject.Properties['boughtAt']) { @($row.boughtAt) })
    $row | Add-Member -NotePropertyName boughtAt -NotePropertyValue @(@($at) + $before | Select-Object -Unique | Select-Object -First $script:VendorKeepTimes) -Force
    Add-PantheonVendorBuys -Row $row -Buys $Buys -Before $(if ($row.PSObject.Properties['buys']) { @($row.buys) } else { @() })
    Save-PantheonVendorRows -Settings $Settings -Rows $rows
    return $row
}

# (2026-12-25) What the player says a purchase cost, where the sources could not settle it or settled it wrongly
# (Seshat, Bought from vendors): vendors\corrections.json, { v = 1; rows = @(@{ at; item; count; costs = @(@{ currency;
# amount }); savedAt }) }. at and item (the log's time and the store item, or the name in the game's question) are the
# purchase's own mark. The newest 2,000.
$script:VendorKeepCorrections = 2000
function Get-PantheonPurchaseCorrections {
    # (2026-12-27, a review) Damaged or held open: as Get-PantheonVendorPrices. These are the player's own words, and one
    # damaged file was all of them gone.
    param($Settings)
    $doc = Read-PantheonOwnFile -Path (Join-Path (Get-PantheonVendorFolder -Settings $Settings) 'corrections.json') -Needs 'rows'
    if (-not $doc) { return @() }
    return @($doc.rows | Where-Object { $_ -and $_.at -and $_.item })
}
function Set-PantheonPurchaseCorrection {
    # One purchase's correction from the page: { at, item, count, costs }, or { at, item, clear = true } to take it back.
    # Returns @{ ok; error; corrections }.
    param($Settings, $Value)
    $no = { param($t) @{ ok = $false; error = $t; corrections = @() } }
    $field = { param($o, $n) if ($o -and $o.PSObject.Properties[$n]) { $o.PSObject.Properties[$n].Value } else { $null } }
    $whole = { param($x, [long]$most) if (($x -is [int] -or $x -is [long]) -and $x -ge 1 -and $x -le $most) { [long]$x } else { [long]0 } }
    $at = & $whole (& $field $Value 'at') 9007199254740991; $item = & $field $Value 'item'
    if (-not $at -or $item -isnot [string] -or $item -notmatch '^[^\x00-\x1f]{1,300}$') { return (& $no 'Say which purchase') }
    $new = $null
    if ((& $field $Value 'clear') -ne $true) {
        $count = & $whole (& $field $Value 'count') 9999
        if (-not $count) { return (& $no 'How many: a whole number from 1 to 9999') }
        # (2026-12-26) Not returned from inside the @(): what such a return gives is lost, and the page heard of an internal error.
        $costs = @(); $odd = $false
        foreach ($c in @(& $field $Value 'costs')) {
            $cur = & $field $c 'currency'; $n = & $whole (& $field $c 'amount') 2000000000
            if (-not $n -or $cur -isnot [string] -or $cur.Trim() -notmatch '^[^\x00-\x1f<>]{1,60}$') { $odd = $true; break }
            $costs += [ordered]@{ currency = $cur.Trim(); amount = $n }
        }
        if ($odd) { return (& $no 'Each price: a whole number and its currency') }
        if ($costs.Count -lt 1 -or $costs.Count -gt 6) { return (& $no 'Give one to six prices') }
        $new = [pscustomobject][ordered]@{ at = $at; item = $item; count = $count; costs = $costs; savedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    }
    $rows = @(@(if ($new) { $new }) + @(Get-PantheonPurchaseCorrections -Settings $Settings | Where-Object { [long]$_.at -ne $at -or $_.item -cne $item }) | Select-Object -First $script:VendorKeepCorrections)
    Save-PantheonVendorRows -Settings $Settings -Rows $rows -Name 'corrections.json'
    return @{ ok = $true; error = ''; corrections = $rows }
}

function Save-PantheonVendorRows {
    # The kept prices (or, by -Name, the corrections) written whole, the ones before kept as .prev; refused in plain words while their file is held open.
    param($Settings, $Rows, [string]$Name = 'prices.json')
    $dir = Get-PantheonVendorFolder -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    Save-PantheonOwnFile -Path (Join-Path $dir $Name) -Json (ConvertTo-Json -InputObject ([ordered]@{ v = 1; rows = @($Rows) }) -Depth 6 -Compress)
}

# (2026-12-23, the lead, on Forseti's review 10) A part whose reading fails (no copy, an OCR error) is tried again at
# most $script:VendorReadTries times in all, after a pause that grows (1 s, then 2 s); then it counts as read until the
# screen changes (the part moves), so a failing read is never made at every look. A reading that comes back, or the
# part moving, starts the count again. Part: the reader's hashtable for a part (@{ watch; sig; fails; retryAt }).
$script:VendorReadTries = 3
function Test-PantheonVendorPartDue {
    param($Part, [long]$NowMs)
    return ($NowMs -ge [long]$Part['retryAt'])
}
function Register-PantheonVendorPartRead {
    # The part's reading came back (or it moved): marked read when it did, and the count starts again.
    param($Part, [switch]$Moved)
    if (-not $Moved) { $Part.watch.Read($Part.sig) }
    $Part.fails = 0; $Part.retryAt = [long]0
}
function Register-PantheonVendorPartFail {
    # A failed reading: $true when the part is given up (marked read until the screen changes), else the pause set.
    param($Part, [long]$NowMs)
    $Part.fails = [int]$Part['fails'] + 1
    if ($Part.fails -ge $script:VendorReadTries) { $Part.watch.Read($Part.sig); $Part.fails = 0; $Part.retryAt = [long]0; return $true }
    $Part.retryAt = $NowMs + 1000 * [long][math]::Pow(2, $Part.fails - 1)
    return $false
}

# (2026-12-26, a real visit: 1 price panel in 11 was read) The panels' headers the reader knows by their pixels, one text for each
# part of the window, kept between runs: before, every start of Pantheon had to learn them anew from a panel that held still.
function Read-PantheonVendorHeaders {
    param([string]$Path, $Parts)
    if (-not $Path -or -not [IO.File]::Exists($Path)) { return }
    try {
        if ((New-Object IO.FileInfo $Path).Length -gt 300000) { return }
        $doc = [IO.File]::ReadAllText($Path) | ConvertFrom-Json
        foreach ($p in $Parts) { if ($doc.PSObject.Properties[$p.id]) { [void]$p.memo.Load([string]$doc.($p.id)) } }
    } catch { }   # learnt again from the next panels
}
function Save-PantheonVendorHeaders {
    param([string]$Path, $Parts)
    if (-not $Path) { return }
    $doc = [ordered]@{}; foreach ($p in $Parts) { if ($p.memo.Count) { $doc[$p.id] = $p.memo.ToText() } }
    try {
        [void][IO.Directory]::CreateDirectory((Split-Path $Path))
        [IO.File]::WriteAllText("$Path.tmp", (ConvertTo-Json -InputObject $doc -Compress), $script:VendorUtf8)
        Move-PantheonFileOver -From "$Path.tmp" -To $Path
    } catch { }   # only a help
}

# How far apart whole readings are while a shop is open and no header is known in sight: at least 0.7 s (1.5 s once a header was
# seen in this shop), and never more than an eighth of the time.
function Get-PantheonVendorProbeMs {
    param([bool]$KnownHere, [int]$ReadMs)
    return [int][math]::Min(3000, [math]::Max($(if ($KnownHere) { 1500 } else { 700 }), 8 * $ReadMs))
}

# ---- the reader's thread -------------------------------------------------------------------------------------------
$script:VendorScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Drawing
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.Watch.psm1') -Force
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.RelicScreen.psm1') -Force
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.VendorPrices.psm1') -Force
        $parts = @(foreach ($p in @($Box.Parts)) { @{ id = [string]$p.id; byHeight = [bool]$p.byHeight; f = @($p.f); watch = (New-Object Pantheon.PanelWatch -Property @{ ChangeCells = 460 }); fails = 0; retryAt = [long]0; memo = (New-Object Pantheon.HeaderMemo); open = $null; unknown = $false; brokeAt = [long]0; probedAt = [long]0; stirred = $true; retryKnown = [long]0; knownAt = [long]0 } })
        Read-PantheonVendorHeaders -Path ([string]$Box['HeaderPath']) -Parts $parts
        [Pantheon.Vision]::SetCaller('vendor')   # its pictures timed as the vendor reader's
        $pace = New-Object Pantheon.PanelPace
        $Box.Watch = $parts[0].watch; $Box.Pace = $pace; $Box.Ready = $true
        # A part's picture when a header remembered there stands in it, else nothing (the picture let go).
        $headerAt = {
            param($p, $k)
            $b = [Pantheon.Vision]::CopyFromLook($win, $rects[$k])
            if (-not $b) { return }
            $band = $p.memo.Band()
            if ($p.memo.Seen([Pantheon.VendorScreen]::Luma($b, $band.X, $band.Right), $band.X)) { return $b }
            $b.Dispose()
        }
        $lastCentre = 0; $shopFrom = [long]0; $pathNames = $null; $engine = $null; $engineUsed = 0
        # (2026-12-25) Development builds only: the pictures of panels left unsure, kept on this PC. Its trouble
        # never stops the reading.
        $keep = $null
        if ($Box.KeepModule) { try { Import-Module $Box.KeepModule -Force -DisableNameChecking; $keep = New-PantheonVendorKeep -Root $Box.KeepRoot } catch { $keep = $null; $Box['KeepError'] = $_.Exception.Message } }
        $meter = [bool][GC].GetMethod('GetAllocatedBytesForCurrentThread')   # (2026-12-28) what this thread has made, for a development build's memory line
        while (-not $Box.Stop) {
            if ($meter) { $Box.Made = [GC]::GetAllocatedBytesForCurrentThread() }
            # The names to match, made once per game build on this thread (some seconds the first time; kept after).
            if ($null -eq $Box.Names) { $Box.Names = ''; try { $Box.Names = Get-PantheonVendorNames -AppRoot $Box.AppRoot -RawDir $Box.RawDir -CachePath $Box.CachePath } catch { $Box.Error = "names: $($_.Exception.Message)" } }
            if ($keep -and $null -ne $Box['Missed']) { while ($Box.Missed.Count) { $gone = $Box.Missed[0]; $Box.Missed.RemoveAt(0); try { [void](Save-PantheonVendorKeepBlank -Keep $keep -OpenMs $gone.open -CloseMs $gone.close) } catch { $Box['KeepError'] = $_.Exception.Message } } }
            if ($keep -and $keep.up.Count) { try { [void](Save-PantheonVendorKeep -Keep $keep) } catch { $Box['KeepError'] = $_.Exception.Message } }   # panels done with since the last look
            $t0 = [Environment]::TickCount
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            # The wares the helper wants named from the log's paths (from the game data, read once).
            while ($Box.WantPaths.Count) {
                $lp = [string]$Box.WantPaths[0]; $Box.WantPaths.RemoveAt(0)
                if ($null -eq $pathNames) { $pathNames = @{}; try { $pathNames = Get-PantheonVendorPathNames -RawDir $Box.RawDir } catch { } }
                $Box.PathNames[$lp] = Get-PantheonVendorItemName -Path $lp -Map $pathNames
            }
            $pace.HintUntil = [long]$Box.HintUntil
            $shop = $now -lt [long]$Box['ShopUntil']; if (-not $shop) { $shopFrom = [long]0 } elseif (-not $shopFrom) { $shopFrom = $now }
            if ([int]$Box.SlowMs -ge 200) { $pace.SlowMs = [int]$Box.SlowMs }
            $win = $(if ($Box.On) { [Pantheon.Vision]::WarframeWindow() } else { [IntPtr]::Zero })
            if ($win -eq [IntPtr]::Zero) {
                foreach ($p in $parts) { Complete-PantheonVendorPanel -Part $p -Box $Box; $p.watch.Reset(); $p.unknown = $false }
                $pace.Reset(); $Box.Fast = $false
                # The names' few megabytes are let go when no vendor was read for 5 minutes and none can be now.
                if ($engine -and $now - $engineUsed -gt 300000) { Close-PantheonEngineSession -Session $engine; $engine = $null }
                Start-Sleep -Milliseconds 250; continue
            }
            # (2026-12-23) Both parts from one picture of the window; a part's signature is $null when it is off the window.
            $rects = [System.Drawing.Rectangle[]]@(foreach ($p in $parts) { if ($p.byHeight) { [Pantheon.VendorScreen]::PartByHeight($win, $p.f[0], $p.f[1], $p.f[2], $p.f[3]) } else { [Pantheon.VendorScreen]::PartOf($win, $p.f[0], $p.f[1], $p.f[2], $p.f[3]) } })
            $sigs = [Pantheon.Vision]::LookParts($win, $rects, [Pantheon.PanelWatch]::Size)
            $Box.LookMs = [Environment]::TickCount - $t0; $Box.Looks = [int]$Box.Looks + 1
            $moments = @(for ($k = 0; $k -lt $parts.Count; $k++) {
                $p = $parts[$k]; $s = $(if ($sigs) { $sigs[$k] } else { $null }); $p.sig = $s
                [bool]($s -and $p.watch.Look($s))
                if ($s -and $p.watch.Broke) { $p.brokeAt = $now }
                if ($p.unknown -and ($p.watch.Broke -or -not $p.watch.Still)) { $p.unknown = $false }
                if ($s -and ($p.watch.Broke -or -not $p.watch.Still)) { $p.stirred = $true }   # it changed since it was read last
                # A panel no longer up: what its looks gave is handed over.
                # (2026-12-26) Over a moving scene the figure alone looks like a change, and a panel read at its first look has
                # nothing steady to compare: one whose header is known by its pixels is up until that header is missing twice in
                # a row. (Another ware's panel over a still scene is read at its own moment all the same.)
                if ($p.open -and $s -and $p.open['byHeader']) {
                    $up = & $headerAt $p $k
                    if ($up) { $up.Dispose(); $p.open.byHeader = 1 } elseif ([int]$p.open.byHeader -ge 2) { Complete-PantheonVendorPanel -Part $p -Box $Box } else { $p.open.byHeader = 2; $pace.Soon() }
                } elseif ($p.open -and $s -and $p.watch.Gone($s)) { Complete-PantheonVendorPanel -Part $p -Box $Box }
            })
            # (a part with no picture, off a narrow window, says nothing: it used to count as moving, and the pace fell back)
            $pace.Looked((@($parts | Where-Object { $_.sig -and -not $_.watch.Still }).Count -eq 0), (@($parts | Where-Object { $_.watch.Broke }).Count -gt 0), $now)
            foreach ($p in $parts) { if (-not $p.watch.Still -and [int]$p.fails) { Register-PantheonVendorPartRead -Part $p -Moved } }   # a part that moved: its count starts again
            # What to read now, one part a look: first a panel that is up and wants another look; then a part whose screen
            # changed and held still: at once when a known header stands in it (HeaderMemo), else when the pace allows
            # (the centre at most once in 3 s: a hover over the vendor's list in the middle moves often).
            $pick = -1; $again = $false; $bmp = $null; $known = $false; $how = ''
            for ($k = 0; $k -lt $parts.Count; $k++) { if ($parts[$k].open -and $parts[$k].open.more -and $parts[$k].sig -and (Test-PantheonVendorPartDue -Part $parts[$k] -NowMs $now)) { $pick = $k; $again = $true; break } }
            for ($k = 0; $pick -lt 0 -and $k -lt $parts.Count; $k++) {
                $p = $parts[$k]
                if (-not (Test-PantheonVendorPartDue -Part $p -NowMs $now)) { continue }
                # (2026-12-26, a real visit: 10 of 11 panels, up for 0.7 to 3.3 s, were not read) The scene behind a panel seldom
                # holds still, so neither of the first two waits for it. A header known by its pixels is read at the very look
                # that shows it, in any shop or none. With a shop open, a left part that changed since it was read is read
                # whole every so often (Get-PantheonVendorProbeMs), for a header not known yet.
                if ($p.memo.Count -and -not $p.unknown -and $now -ge [long]$p.retryKnown -and ($moments[$k] -or -not $p.open) -and $p.sig) {
                    $bmp = & $headerAt $p $k
                    if ($bmp) { $pick = $k; $known = $true; $how = 'k'; break }
                    $p.unknown = $true
                }
                $here = $shopFrom -and [long]$p.knownAt -ge $shopFrom   # its header was seen in this very shop: others are rare
                if (-not $moments[$k]) {
                    if ($p.id -ne 'left' -or $p.open -or -not $shop -or -not $p.stirred -or -not $p.sig) { continue }
                    if ($now - $p.probedAt -lt (Get-PantheonVendorProbeMs -KnownHere ([bool]$here) -ReadMs ([int]$Box.ReadMs))) { continue }
                    $pick = $k; $how = 's'; break
                }
                if ($pace.MayRead($now, [bool]$here) -and ($p.id -ne 'centre' -or $now - $lastCentre -ge 3000)) { $pick = $k; break }
            }
            if ($pick -ge 0) {
                # (2026-12-23, Forseti's review 10) Marked read only once a reading came back: a part that could not be
                # copied, or whose OCR failed, is read again at the next look (it is still the moment), not lost.
                $p = $parts[$pick]; if ($p.id -eq 'centre' -and -not $again -and -not $known) { $lastCentre = $now }
                $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                try {
                    if (-not $bmp) { $bmp = [Pantheon.Vision]::CopyFromLook($win, $rects[$pick]) }
                    if (-not $bmp) { throw 'the part could not be copied' }
                    if (-not $engine) { $engine = New-PantheonVendorEngine -AppRoot $Box.AppRoot -Names $Box.Names }
                    $engineUsed = $now
                    $look = Read-PantheonVendorLook -Bitmap $bmp -Engine $engine -Panel $p.id -Look $(if ($again) { [int]$p.open.looks } else { 0 }) -Box $(if ($again) { $p.open.box } else { $null })
                    if ($again) { $p.fails = 0; $p.retryAt = [long]0 } else { Register-PantheonVendorPartRead -Part $p; $p.probedAt = $now; $p.stirred = -not $p.watch.Still }
                    $how = $(if ($p.id -eq 'centre') { 'c' } else { '' }) + $how + $(if ($look.found) { '+' } else { '-' })
                    $Box.ReadMs = [int]$look.ms; $Box.Reads = [int]$Box.Reads + 1
                    if (-not $Box['Ocr']) { $os = Get-PantheonRelicOcrState; $Box['Ocr'] = ($os.way + ' ' + $os.problem).Trim() }   # how pictures reach Windows' OCR here
                    if ($known) { $Box.KnownReads = [int]$Box.KnownReads + 1; $p.retryKnown = $(if ($look.found) { [long]0 } else { $now + 400 }); if ($look.found) { $p.knownAt = $now }; if ($p.memo.Told([bool]$look.found)) { Save-PantheonVendorHeaders -Path ([string]$Box['HeaderPath']) -Parts $parts } }   # a header OCR doesn't find there, three times: learnt wrongly
                    if (-not $again -or $look.found) { $pace.Read([bool]$look.found, $now) }
                    if ($again -or $look.found) {
                        Add-PantheonVendorPanelLook -Part $p -Box $Box -Look $look -AtMs $at -SeenAt $(if ($p.watch.Still -and [long]$p.brokeAt -gt 0 -and $at - [long]$p.brokeAt -lt 10000) { [long]$p.brokeAt } else { $now }) -New:(-not $again)
                        if ($known -and -not $again -and $p.open) { $p.open['byHeader'] = 1 }
                        if ($look.header) {
                            $p.knownAt = $now; $had = $p.memo.ToText()
                            if ($p.memo.Learn([Pantheon.VendorScreen]::Luma($bmp, 0, $bmp.Width), $bmp.Width, $bmp.Height, $look.header)) { if ($p.open) { $p.open['byHeader'] = 1 } }
                            if ($p.memo.ToText() -cne $had) { Save-PantheonVendorHeaders -Path ([string]$Box['HeaderPath']) -Parts $parts }
                        }
                        if ($p.open -and $p.open.more) { $pace.Soon() }
                        if ($keep) { try { Add-PantheonVendorKeepLook -Keep $keep -Panel $p.id -Open $p.open -Bitmap $bmp } catch { $Box['KeepError'] = $_.Exception.Message } }
                    } elseif ($keep -and $shop) { try { Add-PantheonVendorKeepBlank -Keep $keep -Bitmap $bmp -AtMs $at } catch { $Box['KeepError'] = $_.Exception.Message } }
                } catch {
                    $Box.Error = $_.Exception.Message
                    if ($engine) { Close-PantheonEngineSession -Session $engine; $engine = $null; if ($p.open) { $p.open.more = $false; Complete-PantheonVendorPanel -Part $p -Box $Box -KeepOpen } }   # its looks went with it
                    if (Register-PantheonVendorPartFail -Part $p -NowMs $now) { $Box.GaveUp = [int]$Box['GaveUp'] + 1 }
                }
            }
            if ($bmp) { $bmp.Dispose(); $bmp = $null }
            # (2026-12-25) Development builds only: when each look was and what it did, in memory, to tell why a panel was
            # missed (Add-PantheonVendorKeepMiss): m the screen moved, r a part was read (c the centre, k a known header stood
            # there, s only because a shop is open, + a panel found, - none), p a panel is up.
            if ($null -ne $Box['Notes']) { [void]$Box.Notes.Add([pscustomobject]@{ at = $now; did = $(if (@($parts | Where-Object { $_.sig -and -not $_.watch.Still }).Count) { 'm' } else { '' }) + $(if ($pick -ge 0) { 'r' + $how } else { '' }) + $(if (@($parts | Where-Object { $_.open }).Count) { 'p' } else { '' }) }); if ($Box.Notes.Count -gt 400) { $Box.Notes.RemoveRange(0, 100) } }
            $Box.Fast = $pace.IsFast($now)
            Start-Sleep -Milliseconds ([math]::Max(20, $(if ($shop) { [math]::Min($pace.FastMs, $pace.IntervalMs($now)) } else { $pace.IntervalMs($now) }) - ([Environment]::TickCount - $t0)))
        }
    } catch { $Box.Error = $_.Exception.Message }
    finally { try { Close-PantheonEngineSession -Session $engine } catch { }; $Box.Ended = $true }
}

function Start-PantheonVendorReader {
    # Starts the reader's thread (the screen reader, PantheonVision.cs, and PantheonVendor.cs loaded first). Returns
    # @{ Box; Shell; Runspace; Handle } or throws.
    # Keep: a development build's keeper of unsure panels' pictures, @{ module; root } (tools\Pantheon.VendorKeep.psm1).
    param($Settings, [string]$Build, $Keep)
    if (-not ('Pantheon.Vision' -as [type]) -or -not ('Pantheon.VendorScreen' -as [type])) { throw 'The vendor price reader needs the screen reader loaded first.' }
    # (2026-12-26) Made outside the table below: PowerShell takes an empty list that comes out of $( ) apart, to $null, so
    # no look was ever noted and no missed panel could be explained.
    $notes = $null; if ($Keep) { $notes = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)) }
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Stop = $false; On = $false; Error = ''; Watch = $null
        Parts = $script:VendorLayouts; ModuleDir = $PSScriptRoot; AppRoot = $Settings.AppRoot; Names = $null; Build = [string]$Build
        RawDir = $(if ($Build -match '^[A-Za-z0-9._-]{1,80}$') { Join-Path (Join-Path (Join-Path $Settings.DataRoot 'gamedata') $Build) 'raw' } else { '' })
        CachePath = $(if ($Build -match '^[A-Za-z0-9._-]{1,80}$') { Join-Path (Join-Path $Settings.DataRoot 'readers') ('vendor-names-' + $Build + '-2.json') } else { '' })
        # ("-2": the lists made since 2026-12-27 hold glyphs and other cosmetics too; an older list of the same build is made again.)
        HeaderPath = (Join-Path (Join-Path $Settings.DataRoot 'readers') 'vendor-headers.json'); Missed = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList))
        KeepModule = $(if ($Keep) { [string]$Keep.module } else { '' }); KeepRoot = $(if ($Keep) { [string]$Keep.root } else { '' }); Notes = $notes; LogPath = ''; Readings = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)); Looks = 0; Skips = 0; LookMs = 0; ReadMs = 0; Reads = 0; Fast = $false; HintUntil = [long]0; ShopUntil = [long]0; Pace = $null
        Latest = $null; FirstMs = 0; KnownReads = 0; GaveUp = 0; SlowMs = 1000; WantPaths = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)); PathNames = [hashtable]::Synchronized(@{}) })
    $runspace = [runspacefactory]::CreateRunspace(); $runspace.Open()
    $shell = [powershell]::Create(); $shell.Runspace = $runspace
    [void]$shell.AddScript($script:VendorScript.ToString()).AddArgument($box)
    $handle = $shell.BeginInvoke()
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $box.Ready -and -not $box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    if (-not $box.Ready) {
        $why = $(if ($box.Error) { $box.Error } else { 'it did not start in time' })
        try { $shell.Stop(); $shell.Dispose(); $runspace.Dispose() } catch { }
        throw "The vendor price reader could not start: $why"
    }
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle }
}

function Stop-PantheonVendorReader {
    # (2026-12-23, Forseti's review 12) Tells the reader to stop and waits up to -WaitMs for it to end; then its shell
    # and runspace are let go and $true is returned. One still busy then (in a long .NET call, as the first names
    # build) is asked to stop without waiting (BeginStop) and $false is returned: the caller keeps it and lets it go
    # later (Complete-PantheonVendorReaderStop), so the helper's loop is never held by it.
    param($Reader, [int]$WaitMs = 3000)
    if (-not $Reader) { return $true }
    $Reader.Box.Stop = $true
    $deadline = [DateTime]::UtcNow.AddMilliseconds($WaitMs)
    while (-not $Reader.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    if ($Reader.Box.Ended -or $Reader.Handle.IsCompleted) { return (Complete-PantheonVendorReaderStop -Reader $Reader) }
    try { if (-not $Reader.PSObject.Properties['Stopping']) { $Reader | Add-Member -NotePropertyName Stopping -NotePropertyValue $Reader.Shell.BeginStop($null, $null) } } catch { }
    return $false
}

function Complete-PantheonVendorReaderStop {
    # A reader that has ended (or was asked to stop and now has): its shell and runspace let go. $true when done.
    param($Reader)
    if (-not $Reader) { return $true }
    if (-not ($Reader.Box.Ended -or $Reader.Handle.IsCompleted)) { return $false }
    try { $Reader.Shell.Dispose() } catch { }
    try { $Reader.Runspace.Dispose() } catch { }
    return $true
}

function Test-PantheonVendorReaderStale {
    # (2026-12-23, Forseti's review 11) The reader's names are made once in its life: it is started again when the game
    # data's build changed since it started, or when it started with no names and the build's raw data is there now.
    param($Reader, [string]$Build, [string]$DataRoot)
    if (-not $Reader -or -not $Build) { return $false }
    if ([string]$Reader.Box.Build -ne $Build) { return $true }
    if ([string]$Reader.Box.Names -eq '' -and $null -ne $Reader.Box.Names -and $Build -match '^[A-Za-z0-9._-]{1,80}$') {
        return [bool](Test-Path -LiteralPath (Join-Path (Join-Path (Join-Path (Join-Path $DataRoot 'gamedata') $Build) 'raw') 'ExportResources.json'))
    }
    return $false
}

function Add-PantheonVendorHistory {
    # (2026-12-25, a real visit: the setting was turned on with the shop already open, and its prices were kept under "a
    # vendor") The vendors named in log lines from before the watch: only who was talked to and when, nothing is looked
    # for or read because of them. Text: a string or a StringBuilder.
    param($Watch, $Text)
    $s = Get-PantheonVendorSignal -Text ([string]$Text)
    Add-PantheonVendorNamed -Watch $Watch -Signal $s
}
function Get-PantheonVendorNewText {
    # (2026-12-23, Forseti's review 1 and 9) The shop lines the live reader kept since the last tick. Its text can get
    # shorter two ways: a new game session (cleared, the lines begin again) or a cut past its limit (the older half let
    # go, Live.psm1). The watch keeps the last 200 characters it read: still in the text, it was a cut and the reading
    # goes on after them (nothing read twice); gone, it was a new session: the purchase dialogs' track starts again
    # (the new log's clock starts near 0, so the old offset would date every new dialog to the old session).
    # -Caught: the log is read up to now (only then do new lines count). Returns the new text ('' when none).
    # (2026-12-27) The last piece of a log being read from its start comes with the log caught up: still history. After a
    # restart five panels of a shop left 12 minutes before were noted as just missed.
    param($Watch, $Text, [bool]$Caught)
    $len = $Text.Length
    if ([int]$Watch.seen -gt $len) {
        $tail = $(if ($Watch.ContainsKey('tail')) { [string]$Watch.tail } else { '' })
        $at = $(if ($tail) { $Text.ToString().LastIndexOf($tail, [StringComparison]::Ordinal) } else { -1 })
        if ($at -ge 0) { $Watch.seen = $at + $tail.Length }
        else { $Watch.seen = 0; $Watch.track = $null; $Watch['vendors'] = @(); $Watch['shopLevel'] = 0; $Watch.sessions = [int]$Watch['sessions'] + 1 }
    }
    $behind = [bool]$Watch['behind']; $Watch['behind'] = -not $Caught
    if ($behind) { $Caught = $false }
    $new = $(if ($Caught -and $len -gt [int]$Watch.seen) { $Text.ToString([int]$Watch.seen, $len - [int]$Watch.seen) } else { '' })
    if (-not $Caught -and $len -gt [int]$Watch.seen) { Add-PantheonVendorHistory -Watch $Watch -Text $Text.ToString([int]$Watch.seen, $len - [int]$Watch.seen) }
    $Watch.seen = $len
    $n = [math]::Min(200, $len)
    $Watch.tail = $(if ($n -gt 0) { $Text.ToString($len - $n, $n) } else { '' })
    return $new
}

function Update-PantheonVendorWatch {
    # One helper tick: the vendor watch from the place and the log's new shop lines. Watch: a hashtable kept by the
    # caller (@{ hintUntil; vendor }); NewText: the shop lines the live reader kept since the last tick; Mission: a
    # mission is being played. Returns whether the reader should look at all: everywhere but a mission (relays, hubs,
    # the ship), so nothing waits on the log; a shop line only sets hintUntil (look fast for a while) and names the
    # vendor. No time limit: the reader keeps looking while a vendor screen is up.
    param($Watch, [string]$NewText, [long]$NowMs, [bool]$Mission)
    $s = Get-PantheonVendorSignal -Text $NewText
    if ($s.shop) { $Watch['hintUntil'] = $NowMs + $script:VendorHintMs }
    if ($s.shop -or $s.vendor) { $Watch['nearUntil'] = $NowMs + $script:VendorNearMs }
    # (2026-12-25) Who was talked to when, by the log's clock: a reading kept seconds later goes to its own vendor.
    $was = [int]$Watch['shopLevel']
    Add-PantheonVendorNamed -Watch $Watch -Signal $s
    # (2026-12-26) A shop is open: a panel over a moving scene is read there too (the reader's thread, ShopUntil). Ten
    # minutes at most, in case the closing line never comes.
    if (-not $was -and [int]$Watch['shopLevel']) { $Watch['shopSince'] = $NowMs }
    $Watch['shopUntil'] = $(if ([int]$Watch['shopLevel'] -and $NowMs - [long]$Watch['shopSince'] -lt 600000) { $NowMs + 5000 } else { [long]0 })
    if ($Mission) { $Watch['shopLevel'] = 0; $Watch['shopUntil'] = [long]0; $Watch['hintUntil'] = 0; $Watch['nearUntil'] = [long]0 }
    return (-not $Mission)
}

function Get-PantheonVendorSlowMs {
    # How far apart the slow looks are: vendors stand in relays and hubs, so elsewhere (the ship) they are half as many.
    # (2026-12-25, a real visit: the first panel after four minutes at the vendor was up for 1.1 s and was not read; one
    # look a second can come too late for that) In a hub, for 15 minutes after a vendor was talked to or a panel read,
    # twice as many: a panel is seen within half a second.
    param($Watch, [bool]$Hub, [long]$NowMs)
    # (2026-12-25, another: of five syndicate wares opened on the ship three were not seen) Near a vendor counts there too.
    if ([long]$Watch['nearUntil'] -gt $NowMs) { return 500 }
    if (-not $Hub) { return 2000 }
    return 1000
}

function Add-PantheonVendorNamed {
    # The vendors a part of the log named, added to the watch's list (the last 40). One named only by who spoke (soft) is
    # left out when a vendor was named outright in the 10 s before: the same visit.
    # (2026-12-26, a real evening: Red Veil's ware was kept under the vendor of 70 minutes earlier) A shop that opens with
    # nobody named in the 2 minutes before is nobody's ('') until its list of wares names it; a shop that closed takes its
    # vendor's name with it, for what is opened outside a shop.
    param($Watch, $Signal)
    $list = New-Object System.Collections.ArrayList
    foreach ($v in @($Watch['vendors'] | Where-Object { $_ })) { [void]$list.Add($v) }
    $k = 0
    $all = @(@($Signal.named | Where-Object { $_ }) + @($Signal['shops'] | Where-Object { $_ }) + @($Signal['lists'] | Where-Object { $_ } | ForEach-Object { $_.list = $true; $_ }) | ForEach-Object { $k++; @{ at = [double]$_.at; n = $k; v = $_ } } | Sort-Object { $_.at }, { $_.n } | ForEach-Object { $_.v })
    foreach ($v in $all) {
        if ($v.ContainsKey('level')) {
            $open = [int]$Watch['shopLevel']
            if (-not $open -and $v.level -gt 0) {
                $Watch['shopLevel'] = [int]$v.level; $Watch['shopAt'] = $v.at
                $who = ''; foreach ($o in $list) { if ($o.vendor -and $o.vendor -ne 'Market' -and $v.at -ge $o.at -and $v.at - $o.at -le 120) { $who = [string]$o.vendor } }
                [void]$list.Add(@{ at = $v.at; vendor = $who; soft = $true }); $Watch['vendor'] = $who
            } elseif ($open -and $v.level -lt $open) {
                $Watch['shopLevel'] = 0
                [void]$list.Add(@{ at = $v.at; vendor = ''; soft = $true }); $Watch['vendor'] = ''
            }
            continue
        }
        if ($v['list']) {
            if (-not [int]$Watch['shopLevel'] -or [math]::Abs($v.at - [double]$Watch['shopAt']) -gt 2) { continue }
            $v.soft = $true
        }
        if ($v['soft'] -and @($list | Where-Object { -not $_['soft'] -and $v.at -ge $_.at -and $v.at - $_.at -le 10 }).Count) { continue }
        [void]$list.Add($v); $Watch['vendor'] = [string]$v.vendor
    }
    if ($list.Count) { $Watch['vendors'] = @($list | Select-Object -Last 40) }
}

function Get-PantheonVendorAt {
    # The vendor talked to last at a time (Unix ms), from the watch's list and the log's clock (Track); the last one named
    # when the list or the clock says nothing. A name up to 1.5 s after the time still counts (the clock is an estimate).
    # -WithinMs: a name older than that says nothing (a ware opened outside a shop, 2026-12-26).
    param($Watch, $Track, [long]$AtMs, [long]$WithinMs = 0)
    $list = @($Watch['vendors'] | Where-Object { $_ })
    if (-not $list.Count -or -not $Track -or $null -eq $Track.off) { return [string]$Watch['vendor'] }
    $got = ''
    foreach ($v in $list) { if ((ConvertTo-PantheonVendorWall -Track $Track -LogSeconds $v.at) -le $AtMs + 1500) { $got = $(if ($WithinMs -and $AtMs - (ConvertTo-PantheonVendorWall -Track $Track -LogSeconds $v.at) -gt $WithinMs) { '' } else { [string]$v.vendor }) } }
    return $got
}

function Update-PantheonVendorPlace {
    # (2026-12-22, the owner: "set up a watcher to pay attention to vendor activity in a relay") Where the player is, from
    # the game log's new lines, read-only: 'hub' (a relay or any other hub: every hub writes "SyncAutoPopulatedConsumables
    # for mission MT_PVP with location <hub>", Pantheon.Live.psm1's 'sync' rule), 'mission' (any other mission type
    # with a location), 'simulacrum' (that line with no location: a place to fight, no vendors), 'ship' (the
    # Orbiter's level opening). Place: the place before; Text: the new lines. Returns the place after them.
    param([string]$Place, [string]$Text)
    if (-not $Text) { return $Place }
    foreach ($m in [regex]::Matches($Text, 'SyncAutoPopulatedConsumables for mission (?<mt>MT_\w+) with location ?(?<loc>\S*)|OpenLevel - /Lotus/Levels/Proc/PlayerShip')) {
        if (-not $m.Groups['mt'].Success) { $Place = 'ship' }
        elseif (-not $m.Groups['loc'].Value) { $Place = 'simulacrum' }
        elseif ($m.Groups['mt'].Value -eq 'MT_PVP') { $Place = 'hub' }
        else { $Place = 'mission' }
    }
    return $Place
}

Export-ModuleMember -Function Read-PantheonVendorHeaders, Save-PantheonVendorHeaders, Get-PantheonVendorProbeMs, Get-PantheonPurchaseCorrections, Set-PantheonPurchaseCorrection, Get-PantheonVendorTraderPrices, Set-PantheonVendorTraderPrice, Select-PantheonVendorBuyReading, New-PantheonVendorBuy, Add-PantheonVendorBought, Get-PantheonVendorSlowMs, Add-PantheonVendorHistory, Update-PantheonVendorPlace, Test-PantheonVendorPartDue, Register-PantheonVendorPartRead, Register-PantheonVendorPartFail, Complete-PantheonVendorReaderStop, Test-PantheonVendorReaderStale, Get-PantheonVendorNewText, Get-PantheonVendorKnownPrices, Set-PantheonVendorKnownPrice, Update-PantheonVendorDialogs, New-PantheonVendorDialogTrack, ConvertTo-PantheonVendorWall, Select-PantheonVendorDialogReading, Get-PantheonVendorFolder, Get-PantheonVendorWeek, Get-PantheonVendorLabel, Get-PantheonVendorSignal, Get-PantheonVendorNames, New-PantheonVendorEngine, Add-PantheonVendorLookLines, ConvertFrom-PantheonVendorScale, Read-PantheonVendorLook, Add-PantheonVendorPanelLook, Complete-PantheonVendorPanel, Set-PantheonVendorLogItem, Get-PantheonVendorAt, Read-PantheonVendorLines, Read-PantheonVendorPicture, Test-PantheonVendorPanelLines, Get-PantheonVendorPathNames, Get-PantheonVendorItemName, Get-PantheonVendorDialogEvents, Get-PantheonVendorPrices, Add-PantheonVendorPrice, Start-PantheonVendorReader, Stop-PantheonVendorReader, Update-PantheonVendorWatch
