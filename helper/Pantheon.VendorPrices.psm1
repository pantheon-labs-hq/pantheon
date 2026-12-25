# The vendor price reader (2026-12-22; the owner, 2026-12-21: "I want this to work for all vendors with items that have
# variable prices", automated and "very quick and responsive so I don't have to stare at something intentionally", and
# "it shouldn't be taking full screenshots and making waste data"). Design: Control-Center pantheon-notes/design/
# vendor-natahgasa.md, "Build plan".
#
# A vendor shows a ware's price only on its confirm panel. With the setting liveVendorPrices on (off by default), while
# Warframe runs (in front or behind other windows: the game window's own picture, PrintWindow, never the screen;
# 2026-12-23) and no mission is being played, a thread of its own looks at one crop of the window
# (PantheonVendor.cs: the crop and a 96 x 96 brightness signature): once a second, and three times a second while a read
# has seen a vendor screen (PanelPace; the log's shop line, up to 4 s late, only hints). When the crop has changed and
# then held still, it is read once with Windows' own OCR on this PC and parsed
# (app/js/engine/vendor-read.js): the ware, and the cost in each currency, never the owned count. The crop is let go
# then: no picture is ever written. Readings are kept in <DataRoot>\vendors\prices.json (prices are the game's, not an
# account's: an assumption, see below), one row per vendor, week (Monday 00:00 UTC) and ware, capped.
#
# [?] The store assumes a ware's price is the same for every player in a week (the weekly reset). That is unproven:
# prices could differ by account or change in the week. So each row keeps the time of every read (times, the newest
# 50), and a second sure read with other costs is kept as a change, not merged away.
#
# Pantheon only reads the screen: nothing here clicks, types or touches the game, and nothing tells the player to press
# Purchase (on the details panel it buys the ware).
Set-StrictMode -Off

$script:VendorUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:VendorKeepWeeks = 60
$script:VendorKeepRows = 3000
# How long the log's shop line keeps the reader looking fast (a hint only: the line comes up to 4 s late).
$script:VendorHintMs = 10000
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
    # whether any shop line came. Returns @{ shop = [bool]; vendor = '<name>' or '' }.
    param([string]$Text)
    $r = @{ shop = $false; vendor = '' }
    if (-not $Text) { return $r }
    foreach ($line in ($Text -split "`r?`n")) {
        if (-not $line) { continue }
        $m = [regex]::Match($line, 'Conversation option selected: (/Lotus/Language/[A-Za-z0-9_/]*Vendor[A-Za-z0-9_]*)')
        if ($m.Success) { $r.shop = $true; $r.vendor = Get-PantheonVendorLabel -Code $m.Groups[1].Value; continue }
        # (2026-12-23, the lead) Some vendors are named only by the dialogue they start ("Starting dialogue HelamekVendor").
        $m = [regex]::Match($line, 'Starting dialogue (\S*Vendor[A-Za-z0-9_]*)')
        if ($m.Success) { $r.shop = $true; $r.vendor = Get-PantheonVendorLabel -Code $m.Groups[1].Value; continue }
        if ($line.Contains('Vendor.swf') -or $line.Contains('Vendor.lua') -or $line.Contains('PurchaseDialog.lua') -or $line.Contains('Vendor_StockUpdating')) { $r.shop = $true }
    }
    return $r
}

# (2026-12-23) The purchase dialog in the game's log, exact: "ThemedDetailedPurchaseDialog.lua: DBG: HudVis 2" when it
# opens, "PopulateInfo-><store item>" (and "SHOWING: <item>") for what it shows, "DBG: HudVis 1" when it closes. The
# store item is the export's uniqueName with "/StoreItems" in it, so the item's name comes from the game's own data.
function Get-PantheonVendorPathNames {
    # uniqueName -> name from the raw exports (one regex pass per file; no JSON parse of the big files).
    param([string]$RawDir)
    $map = @{}
    $recipes = @{}
    if (-not $RawDir -or -not (Test-Path -LiteralPath $RawDir)) { return $map }
    foreach ($n in 'ExportResources.json', 'ExportWeapons.json', 'ExportWarframes.json', 'ExportUpgrades.json', 'ExportSentinels.json', 'ExportGear.json', 'ExportCustoms.json', 'ExportKeys.json', 'ExportRelicArcane.json', 'ExportRecipes.json') {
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
    return $map
}
function Get-PantheonVendorItemName {
    # A store item's or an item's path -> its name, or '' when the data does not have it.
    param([string]$Path, $Map)
    if (-not $Path -or -not $Map) { return '' }
    $u = $Path -replace '^/Lotus/StoreItems/', '/Lotus/'
    if ($Map.ContainsKey($u)) { return ([string]$Map[$u]).Trim() }
    if ($Map.ContainsKey($Path)) { return ([string]$Map[$Path]).Trim() }
    return ''
}
function Get-PantheonVendorDialogEvents {
    # The purchase dialog's lines in a part of the log, in order: @{ kind = 'open' | 'item' | 'close' | 'buying' | 'bought'; at = <log
    # seconds>; path = <item path or ''> }.
    param([string]$Text)
    $out = New-Object System.Collections.ArrayList
    if (-not $Text) { return @() }
    # (2026-12-23, the lead) A purchase going through: "PurchaseInProgress" ('buying'), then "PurchaseCelebration.swf"
    # ('bought'). The log does not say how many.
    foreach ($m in [regex]::Matches($Text, '(?m)^(\d+\.\d+)[^\r\n]*?(?:PurchaseDialog\.lua: (?:DBG: HudVis (?<vis>[12])|PopulateInfo->(?<pi>/Lotus/[A-Za-z0-9_/]+)|SHOWING: (?<sh>/Lotus/[A-Za-z0-9_/]+))|(?<buy>PurchaseInProgress)|(?<cel>PurchaseCelebration\.swf))')) {
        $at = [double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture)
        if ($m.Groups['buy'].Success) { [void]$out.Add(@{ kind = 'buying'; at = $at; path = '' }) }
        elseif ($m.Groups['cel'].Success) { [void]$out.Add(@{ kind = 'bought'; at = $at; path = '' }) }
        elseif ($m.Groups['vis'].Success) { [void]$out.Add(@{ kind = $(if ($m.Groups['vis'].Value -eq '2') { 'open' } else { 'close' }); at = $at; path = '' }) }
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
    # judged; buying; bought (the purchases' log times) } in log seconds; a dialog opened before the last one closed is
    # taken as closed when the next opens.
    param($Track, [string]$NewText, [long]$NowMs)
    if (-not $NewText) { return }
    foreach ($m in [regex]::Matches($NewText, '(?m)^(\d+\.\d+) ')) {
        $o = $NowMs - [long]([double]::Parse($m.Groups[1].Value, [Globalization.CultureInfo]::InvariantCulture) * 1000)
        if ($null -eq $Track.off -or $o -lt [long]$Track.off) { $Track.off = $o }
    }
    $list = $Track.dialogs
    foreach ($ev in @(Get-PantheonVendorDialogEvents -Text $NewText)) {
        $last = $(if ($list.Count) { $list[$list.Count - 1] } else { $null })
        $isOpen = $last -and $null -eq $last.close
        if ($ev.kind -eq 'open') {
            if ($isOpen) { $last.close = $ev.at }
            [void]$list.Add(@{ open = $ev.at; close = $null; path = ''; judged = $false; buying = $null; bought = @() })
        } elseif ($ev.kind -eq 'item' -and $isOpen) { if (-not $last.path -or -not $ev.shown) { $last.path = $ev.path } }
        elseif ($ev.kind -eq 'close' -and $isOpen) { $last.close = $ev.at }
        # (2026-12-23, the lead) A purchase counts only inside the dialog, its celebration after its "in progress".
        elseif ($ev.kind -eq 'buying' -and $isOpen) { $last.buying = $ev.at }
        elseif ($ev.kind -eq 'bought' -and $isOpen -and $null -ne $last.buying) { $last.bought = @($last.bought) + $ev.at; $last.buying = $null }
    }
    while ($list.Count -gt 20) { $list.RemoveAt(0) }
}

function New-PantheonVendorDialogTrack { return @{ off = $null; dialogs = (New-Object System.Collections.ArrayList) } }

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
    $others = foreach ($n in 'ExportWeapons.json', 'ExportWarframes.json', 'ExportUpgrades.json', 'ExportSentinels.json', 'ExportGear.json', 'ExportCustoms.json', 'ExportKeys.json', 'ExportRelicArcane.json') { & $read $n }
    $g = @{ RES = (& $read 'ExportResources.json'); OTHERS = (ConvertTo-Json -InputObject @($others) -Compress) }
    $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files @('screenread', 'vendor-read') -Globals $g -Script 'JSON.stringify(PantheonVendorRead.prepare({ resources: RES, others: JSON.parse(OTHERS) }))' -MaxMegabytes 512
    if ($CachePath) {
        $dir = Split-Path $CachePath
        if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
        foreach ($old in @(Get-ChildItem -LiteralPath $dir -Filter 'vendor-names-*.json' -ErrorAction SilentlyContinue | Where-Object { $_.FullName -ne $CachePath })) { Remove-Item -LiteralPath $old.FullName -Force -ErrorAction SilentlyContinue }
        [System.IO.File]::WriteAllText("$CachePath.tmp", $json, $script:VendorUtf8); Move-Item -LiteralPath "$CachePath.tmp" -Destination $CachePath -Force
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

# (2026-12-23) The cheap check before the parser: a panel's header or its "Purchase for:" / "Obtain the following
# items:" line, as a whole line, loosely (OCR garbles a letter now and then). Without one the parser (a chakra run with
# every name of the game) is not started: in a hub most reads find no panel, and the parser was most of their cost.
$script:VendorPanelLine = '(?i)^\W*c[o0]nf\S{0,4}\s*[pq]\S{5,9}\W*$|^\W*obta\S*\s+the\s+follow|^\W*purchase\s*f[o0]r\s*:'
function Test-PantheonVendorPanelLines {
    param($Lines)
    foreach ($l in @($Lines)) { if ($l -and ([string]$l.text) -match $script:VendorPanelLine) { return $true } }
    return $false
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
            $more = New-Object System.Collections.ArrayList
            foreach ($m in @($r.missing)) {
                $x1 = [int][math]::Floor([double]$m.x) - 2; $y0 = [int][math]::Floor([double]$m.y - [double]$m.h * 0.4); $hh = [int][math]::Ceiling([double]$m.h * 1.8)
                if ($x1 -lt 8) { continue }
                $part = New-Object System.Drawing.Rectangle 0, ([math]::Max(0, $y0)), $x1, $hh
                foreach ($sx in $script:VendorStretches) {
                    $z = [Pantheon.VendorScreen]::StretchPart($Bitmap, $part, $sx); if (-not $z) { break }
                    $second++
                    try { $got = @(Read-PantheonRelicOcrLines -Bitmap $z) } finally { $z.Dispose() }
                    $t = (($got | Sort-Object { [double]$_.x } | ForEach-Object { $_.text }) -join ' ').Trim()
                    if ($t -match '\d') { [void]$more.Add([ordered]@{ text = $t; x = [math]::Max(0.0, [double]$m.x - 1 - $t.Length); y = [double]$m.y; w = 1; h = [double]$m.h }); break }
                }
            }
            if ($more.Count) { $r = Read-PantheonVendorLines -AppRoot $AppRoot -Lines (@($lines) + @($more)) -Names $Names -LogItem $LogItem -Panel $Panel }
        }
    } finally { $Bitmap.Dispose() }
    $r | Add-Member -NotePropertyName ms -NotePropertyValue ([int]$sw.ElapsedMilliseconds)
    $r | Add-Member -NotePropertyName second -NotePropertyValue $second
    return $r
}

function Get-PantheonVendorPrices {
    # The kept readings, newest week first: @{ v = 1; rows = @(...) }. -Week: that week's rows only.
    # (2026-12-23, Forseti's review 4) -Strict (for a write): a file that cannot be read throws (held by another
    # program for a moment: the caller says the reading was not kept, and the file is left as it is); a file that is
    # read but is no price file (cut short, damaged) is moved aside as prices.damaged-<ms>.json, never written over.
    param($Settings, [string]$Week, [switch]$Strict)
    $path = Join-Path (Get-PantheonVendorFolder -Settings $Settings) 'prices.json'
    $rows = @()
    if (Test-Path -LiteralPath $path) {
        if ($Strict) {
            $text = [System.IO.File]::ReadAllText($path, $script:VendorUtf8)   # throws when it cannot be read
            $doc = $null; try { $doc = $text | ConvertFrom-Json } catch { $doc = $null }
            if (-not $doc -or -not $doc.PSObject.Properties['rows']) {
                $aside = Join-Path (Split-Path $path) ('prices.damaged-' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + '.json')
                Move-Item -LiteralPath $path -Destination $aside -Force
            } else { $rows = @($doc.rows | Where-Object { $_ -and $_.vendor -and $_.week }) }
        } else {
            try { $doc = [System.IO.File]::ReadAllText($path, $script:VendorUtf8) | ConvertFrom-Json; $rows = @($doc.rows | Where-Object { $_ -and $_.vendor -and $_.week }) } catch { $rows = @() }
        }
    }
    if ($Week) { $rows = @($rows | Where-Object { $_.week -eq $Week }) }
    return @($rows | Sort-Object @{ e = { $_.week }; Descending = $true }, @{ e = { [long]$_.lastAt }; Descending = $true })
}

function Add-PantheonVendorPrice {
    # One reading kept: a row per vendor, week and ware (a ware not recognised is kept by its costs, marked uncertain). A
    # sure reading takes the place of an uncertain one; a second sure reading with other costs takes its place and the
    # row says the price changed in the week; otherwise the row counts one more read. Keeps the newest weeks and rows
    # only. Returns the row kept, or $null when the reading has no cost (nothing to keep). -BoughtAtMs: when the
    # log saw the ware bought in that dialog (kept as boughtAt).
    param($Settings, [string]$Vendor, $Reading, [long]$AtMs, [int]$KeepWeeks = $script:VendorKeepWeeks, [int]$KeepRows = $script:VendorKeepRows, [long[]]$BoughtAtMs = @())
    if (-not $Reading -or -not $Reading.found -or -not @($Reading.costs).Count) { return $null }
    $costs = @(foreach ($c in @($Reading.costs)) { $o = [ordered]@{ currency = $(if ($c.currency) { [string]$c.currency } else { $null }); amount = [long]$c.amount; uncertain = [bool]$c.uncertain }; if ($c.PSObject.Properties['shown'] -and $c.shown) { $o.shown = [string]$c.shown }; if ($c.PSObject.Properties['from'] -and $c.from) { $o.from = [string]$c.from }; $o })   # shown: Credits by a place's name (H\u00f6llars, Bits)
    $item = $(if ($Reading.item -and $Reading.item.name) { [string]$Reading.item.name } else { '' })
    $qty = $(if ($Reading.item -and $Reading.item.qty) { [int]$Reading.item.qty } else { 1 })
    $why = @(@($Reading.flags) + @(foreach ($c in @($Reading.costs)) { @($c.why) }) | Where-Object { $_ -and $_ -ne 'no confirm panel' } | Select-Object -Unique)
    $week = Get-PantheonVendorWeek -AtMs $AtMs
    $vendorName = $(if ($Vendor) { $Vendor } else { 'a vendor' })
    $sig = ($costs | ForEach-Object { "$($_.amount) $($_.currency)" }) -join ' + '
    $rows = New-Object System.Collections.ArrayList
    foreach ($r in @(Get-PantheonVendorPrices -Settings $Settings -Strict)) { [void]$rows.Add($r) }   # (review 4) never written over a file not read
    $key = { param($r) "$($r.vendor)|$($r.week)|$(if ($r.item) { $r.item } else { '?' + $r.costText })" }
    $new = [pscustomobject][ordered]@{ vendor = $vendorName; week = $week; item = $item; qty = $qty; costs = $costs; costText = $sig; uncertain = [bool]$Reading.uncertain
        why = $why; changed = $false; firstAt = $AtMs; lastAt = $AtMs; reads = 1; times = @($AtMs) }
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
    $weeks = @($rows | ForEach-Object { $_.week } | Sort-Object -Unique -Descending | Select-Object -First $KeepWeeks)
    $left = @($rows | Where-Object { $weeks -contains $_.week } | Sort-Object @{ e = { [long]$_.lastAt }; Descending = $true } | Select-Object -First $KeepRows)
    $dir = Get-PantheonVendorFolder -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    $path = Join-Path $dir 'prices.json'; $tmp = "$path.tmp"
    [System.IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject ([ordered]@{ v = 1; rows = @($left) }) -Depth 6 -Compress), $script:VendorUtf8)
    Move-Item -LiteralPath $tmp -Destination $path -Force
    return $kept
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

# ---- the reader's thread -------------------------------------------------------------------------------------------
$script:VendorScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Drawing
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.Watch.psm1') -Force
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.RelicScreen.psm1') -Force
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.VendorPrices.psm1') -Force
        $parts = @(foreach ($p in @($Box.Parts)) { @{ id = [string]$p.id; byHeight = [bool]$p.byHeight; f = @($p.f); watch = (New-Object Pantheon.PanelWatch -Property @{ ChangeCells = 460 }); fails = 0; retryAt = [long]0 } })
        [Pantheon.Vision]::SetCaller('vendor')   # its pictures timed as the vendor reader's
        $pace = New-Object Pantheon.PanelPace
        $Box.Watch = $parts[0].watch; $Box.Pace = $pace; $Box.Ready = $true
        $lastCentre = 0; $pathNames = $null
        while (-not $Box.Stop) {
            # The names to match, made once per game build on this thread (some seconds the first time; kept after).
            if ($null -eq $Box.Names) { $Box.Names = ''; try { $Box.Names = Get-PantheonVendorNames -AppRoot $Box.AppRoot -RawDir $Box.RawDir -CachePath $Box.CachePath } catch { $Box.Error = "names: $($_.Exception.Message)" } }
            $t0 = [Environment]::TickCount
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $pace.HintUntil = [long]$Box.HintUntil
            $win = $(if ($Box.On) { [Pantheon.Vision]::WarframeWindow() } else { [IntPtr]::Zero })
            if ($win -eq [IntPtr]::Zero) { foreach ($p in $parts) { $p.watch.Reset() }; $pace.Reset(); $Box.Fast = $false; Start-Sleep -Milliseconds 250; continue }
            # (2026-12-23) Both parts from one picture of the window; a part's signature is $null when it is off the window.
            $rects = [System.Drawing.Rectangle[]]@(foreach ($p in $parts) { if ($p.byHeight) { [Pantheon.VendorScreen]::PartByHeight($win, $p.f[0], $p.f[1], $p.f[2], $p.f[3]) } else { [Pantheon.VendorScreen]::PartOf($win, $p.f[0], $p.f[1], $p.f[2], $p.f[3]) } })
            $sigs = [Pantheon.Vision]::LookParts($win, $rects, [Pantheon.PanelWatch]::Size)
            $Box.LookMs = [Environment]::TickCount - $t0; $Box.Looks = [int]$Box.Looks + 1
            $moments = @(for ($k = 0; $k -lt $parts.Count; $k++) { $s = $(if ($sigs) { $sigs[$k] } else { $null }); $parts[$k].sig = $s; [bool]($s -and $parts[$k].watch.Look($s)) })
            $pace.Looked((@($parts | Where-Object { -not $_.watch.Still }).Count -eq 0), $now)
            foreach ($p in $parts) { if (-not $p.watch.Still -and [int]$p.fails) { Register-PantheonVendorPartRead -Part $p -Moved } }   # a part that moved: its count starts again
            # OCR at most once a second while fast, once in 3 s while slow; the left part first, the centre at most once
            # in 3 s (a hover over the vendor's list in the middle moves often).
            $pick = -1
            if ($pace.MayRead($now)) { for ($k = 0; $k -lt $parts.Count; $k++) { if ($moments[$k] -and (Test-PantheonVendorPartDue -Part $parts[$k] -NowMs $now) -and ($parts[$k].id -ne 'centre' -or $now - $lastCentre -ge 3000)) { $pick = $k; break } } }
            if ($pick -ge 0) {
                # (2026-12-23, Forseti's review 10) Marked read only once a reading came back: a part that could not be
                # copied, or whose OCR failed, is read again at the next look (it is still the moment), not lost.
                $p = $parts[$pick]; if ($p.id -eq 'centre') { $lastCentre = $now }
                $bmp = [Pantheon.Vision]::CopyFromLook($win, $rects[$pick])
                $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                try {
                    if (-not $bmp) { throw 'the part could not be copied' }
                    # The open dialog's item, named from the game data (the helper sets LogPath from the log).
                    $lp = [string]$Box.LogPath; $li = ''
                    if ($lp) { if ($null -eq $pathNames) { $pathNames = @{}; try { $pathNames = Get-PantheonVendorPathNames -RawDir $Box.RawDir } catch { } }; $li = Get-PantheonVendorItemName -Path $lp -Map $pathNames }
                    $r = Read-PantheonVendorPicture -Bitmap $bmp -AppRoot $Box.AppRoot -Names $Box.Names -LogItem $li -Panel $p.id
                    Register-PantheonVendorPartRead -Part $p
                    $bmp = $null
                    $Box.ReadMs = [int]$r.ms; $Box.Reads = [int]$Box.Reads + 1
                    $pace.Read([bool]$r.shop, $now)
                    if ($r.found) { [void]$Box.Readings.Add(@{ at = $at; reading = $r; panel = $p.id }) }
                } catch { $Box.Error = $_.Exception.Message; if (Register-PantheonVendorPartFail -Part $p -NowMs $now) { $Box.GaveUp = [int]$Box['GaveUp'] + 1 } }
                if ($bmp) { $bmp.Dispose() }
            }
            $Box.Fast = $pace.IsFast($now)
            Start-Sleep -Milliseconds ([math]::Max(20, $pace.IntervalMs($now) - ([Environment]::TickCount - $t0)))
        }
    } catch { $Box.Error = $_.Exception.Message }
    finally { $Box.Ended = $true }
}

function Start-PantheonVendorReader {
    # Starts the reader's thread (the screen reader, PantheonVision.cs, and PantheonVendor.cs loaded first). Returns
    # @{ Box; Shell; Runspace; Handle } or throws.
    param($Settings, [string]$Build)
    if (-not ('Pantheon.Vision' -as [type]) -or -not ('Pantheon.VendorScreen' -as [type])) { throw 'The vendor price reader needs the screen reader loaded first.' }
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Stop = $false; On = $false; Error = ''; Watch = $null
        Parts = $script:VendorLayouts; ModuleDir = $PSScriptRoot; AppRoot = $Settings.AppRoot; Names = $null; Build = [string]$Build
        RawDir = $(if ($Build -match '^[A-Za-z0-9._-]{1,80}$') { Join-Path (Join-Path (Join-Path $Settings.DataRoot 'gamedata') $Build) 'raw' } else { '' })
        CachePath = $(if ($Build -match '^[A-Za-z0-9._-]{1,80}$') { Join-Path (Join-Path $Settings.DataRoot 'readers') ('vendor-names-' + $Build + '.json') } else { '' })
        LogPath = ''; Readings = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)); Looks = 0; Skips = 0; LookMs = 0; ReadMs = 0; Reads = 0; Fast = $false; HintUntil = [long]0; Pace = $null })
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

function Get-PantheonVendorNewText {
    # (2026-12-23, Forseti's review 1 and 9) The shop lines the live reader kept since the last tick. Its text can get
    # shorter two ways: a new game session (cleared, the lines begin again) or a cut past its limit (the older half let
    # go, Live.psm1). The watch keeps the last 200 characters it read: still in the text, it was a cut and the reading
    # goes on after them (nothing read twice); gone, it was a new session: the purchase dialogs' track starts again
    # (the new log's clock starts near 0, so the old offset would date every new dialog to the old session).
    # -Caught: the log is read up to now (only then do new lines count). Returns the new text ('' when none).
    param($Watch, $Text, [bool]$Caught)
    $len = $Text.Length
    if ([int]$Watch.seen -gt $len) {
        $tail = $(if ($Watch.ContainsKey('tail')) { [string]$Watch.tail } else { '' })
        $at = $(if ($tail) { $Text.ToString().LastIndexOf($tail, [StringComparison]::Ordinal) } else { -1 })
        if ($at -ge 0) { $Watch.seen = $at + $tail.Length }
        else { $Watch.seen = 0; $Watch.track = $null; $Watch.sessions = [int]$Watch['sessions'] + 1 }
    }
    $new = $(if ($Caught -and $len -gt [int]$Watch.seen) { $Text.ToString([int]$Watch.seen, $len - [int]$Watch.seen) } else { '' })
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
    if ($s.vendor) { $Watch['vendor'] = $s.vendor }
    if ($Mission) { $Watch['hintUntil'] = 0 }
    return (-not $Mission)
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

Export-ModuleMember -Function Update-PantheonVendorPlace, Test-PantheonVendorPartDue, Register-PantheonVendorPartRead, Register-PantheonVendorPartFail, Complete-PantheonVendorReaderStop, Test-PantheonVendorReaderStale, Get-PantheonVendorNewText, Get-PantheonVendorKnownPrices, Set-PantheonVendorKnownPrice, Update-PantheonVendorDialogs, New-PantheonVendorDialogTrack, ConvertTo-PantheonVendorWall, Select-PantheonVendorDialogReading, Get-PantheonVendorFolder, Get-PantheonVendorWeek, Get-PantheonVendorLabel, Get-PantheonVendorSignal, Get-PantheonVendorNames, Read-PantheonVendorLines, Read-PantheonVendorPicture, Test-PantheonVendorPanelLines, Get-PantheonVendorPathNames, Get-PantheonVendorItemName, Get-PantheonVendorDialogEvents, Get-PantheonVendorPrices, Add-PantheonVendorPrice, Start-PantheonVendorReader, Stop-PantheonVendorReader, Update-PantheonVendorWatch
