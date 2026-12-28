# Pantheon's shop-table builder (plan 24 step 5; the owner, 2026-11-27: "S&V fully built in, the builder included").
# Windows PowerShell 5.1. Keep ASCII.
#
# Reads the WARFRAME Wiki's syndicate and vendor pages (about a hundred, as raw wiki text) and builds every shop's
# ranks and wares: name, price, rank needed, vendor, stock rule, the wiki picture's file name, and the game ids that
# say whether you already own a ware. The reading rules and every special case came with the builder from the
# Syndicates & Vendors tool, where they were worked out shop by shop (its BACKEND.md lists them); Pantheon needs
# nothing from that tool's folder.
#
# Wares are linked to game ids by name against AlecaFrame's own item lists on this PC (the same lists for every
# player who has AlecaFrame). Pantheon.Shops.psm1 then checks every link a second way, against DE's game data, and
# lists what does not agree instead of guessing.
#
# What goes online: one request a page to wiki.warframe.com (raw wiki text; client name "Pantheon"), never two
# within a quarter of a second. No pictures are fetched here (Pantheon fetches a picture when a page first shows
# it). Nothing about the player or the account is sent. With -WikiSource the pages come from a folder of saved
# pages instead (tests; a replay of an earlier run) and nothing goes online.
#
#   -ConfigFile   the hand-kept builder config (helper\shops\builder-config.json)
#   -BundleFile   Varzia's bundles and sets (helper\shops\bundle-contents.json)
#   -ItemLists    AlecaFrame's item lists (default: %LOCALAPPDATA%\AlecaFrame\cachedData\json)
#   -OutFile      where the built shops go (the "details" file; Pantheon.Shops.psm1 turns it into shops.json)
#   -WikiSource   a folder of saved pages to read in place of the wiki
#   -SavePagesTo  a folder to keep every page read in (so a run can be replayed and compared)
#   -ProgressFile a small JSON file rewritten as the run goes: done, total, phase, started, updated (unix ms)
#   -FactionsJson only these shops ([{tag,name,wikiTitle}]); -SkipNightwave leaves the Cred Offerings out
param([Parameter(Mandatory)][string]$ConfigFile, [string]$BundleFile, [string]$ItemLists, [Parameter(Mandatory)][string]$OutFile,
    [string]$WikiSource, [string]$SavePagesTo, [string]$ProgressFile, [string]$FactionsJson, [switch]$SkipNightwave)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends
Set-StrictMode -Off   # the reading rules below were written without strict mode (a page entry may have no 'page'); a caller's strict mode must not change them
$cfg = Get-Content -LiteralPath $ConfigFile -Raw -Encoding UTF8 | ConvertFrom-Json
$factionList = if ($FactionsJson) { @(Get-Content -LiteralPath $FactionsJson -Raw -Encoding UTF8 | ConvertFrom-Json) } else { @($cfg.factions) }
if (-not $ItemLists) { $ItemLists = Join-Path $env:LOCALAPPDATA 'AlecaFrame\cachedData\json' }
if (-not (Test-Path -LiteralPath $ItemLists -PathType Container)) { throw "AlecaFrame's item lists were not found ($ItemLists). The shop table is built with them: install AlecaFrame and start it once, then try again." }
$bundleContents = @{}
if ($BundleFile -and (Test-Path -LiteralPath $BundleFile)) { foreach ($p in (Get-Content -LiteralPath $BundleFile -Raw -Encoding UTF8 | ConvertFrom-Json).bundles.PSObject.Properties) { $bundleContents[$p.Name] = @($p.Value) } }
if ($SavePagesTo -and -not (Test-Path -LiteralPath $SavePagesTo)) { New-Item -ItemType Directory -Path $SavePagesTo -Force | Out-Null }
$ua = 'Pantheon/1.0'
$script:wikiRequests = 0
$script:progressStart = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
function Write-BuildProgress([int]$done, [int]$total, [string]$phase) {
    if (-not $ProgressFile) { return }
    try {
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $left = $null; if ($done -gt 0 -and $total -gt $done) { $left = [long](($now - $script:progressStart) / $done * ($total - $done)) }
        [IO.File]::WriteAllText($ProgressFile, (([ordered]@{ state = 'running'; done = $done; total = $total; phase = $phase; requests = $script:wikiRequests; startedAt = $script:progressStart; updatedAt = $now; leftMs = $left } | ConvertTo-Json -Compress)), (New-Object Text.UTF8Encoding $false))
    } catch { }
}
function Get-PageFileName([string]$title) { (($title -replace '[^A-Za-z0-9]+', '_').Trim('_')) + '.txt' }

# Factions whose wares live on their vendors' pages instead of the syndicate page.
$warePages = @{
    ZarimanSyndicate    = @('Cavalero', 'Archimedean Yonta', 'Hombask')
    EntratiLabSyndicate = @('Bird 3', 'Loid (Original)')
    HexSyndicate        = @('Eleanor', 'Aoi', 'Quincy', 'Amir', 'Arthur', 'Leticia', 'Beating Heartstrings', 'Velimir', 'Minerva', 'Live Heartcell')
    KoumeiShrine        = @("Koumei's Shrine")
    OrdisVendor         = @('Vestigial Motes')
    KayaVelasco         = @('Pix Chip')
    KahlSyndicate       = @('Chipper')
    SteelPath           = @('The Steel Path')
    Varzia              = @('Varzia')
    Acrithis            = @('Acrithis')
    EventSyndicate      = @('Operational Supply')
    Palladino           = @('Riven Sliver')
    CephalonMelica      = @('Cephalon Melica')
    Hunhow              = @('Hunhow')
    DevilsTriad         = @('Lyon', 'Marie', 'Roathe')
    ErgoGlastHolokey    = @('Corrupted Holokey')
    NaberusEvent        = @('Nights of Naberus')
    BellyOfTheBeastEvent = @('Operation: Belly of the Beast')
    EightClawEvent      = @('Operation: Eight Claw')
}
# Pages where only the ==Offerings== section lists wares (the rest of the page shows other items)
$offeringsOnlyPages = @('Lyon', 'Marie', 'Roathe')
# Vendors whose stock is a random pick from the listed wares: wares with no fixed price get this suffix
$randomStock = @{ 'Lyon' = 'daily offer'; 'Marie' = 'rotating offer' }
# Daily picks the wiki lists without a price because the game picks one each day (kept as the ware's "extra").
# Acrithis's Captura scenes: warplantool.com's scene pages ("Rotating resource price, Limit 1 per day"), matching
# what the owner sees in game (2026-11-23).
$randomDailyPrice = @{ 'Acrithis' = 'Random price: a different mix of common and uncommon Duviri materials each day (such as Kovnik, Yao Shrub, Silphsela, Dracroot or Rune Marrow), not Pathos Clamps' }
# Pages read in addition to the syndicate's own page (a vendor of theirs with a page of its own)
$alsoPages = @{
    EntratiSyndicate = @('Otak')
    VoxSyndicate     = @('Little Duck')
}
# Vendor shown for a page, when the page is not named after the vendor.
$vendorForPage = @{ 'The Steel Path' = 'Teshin'; 'Riven Sliver' = 'Palladino'; 'Operational Supply' = 'Nakak'; 'Hunhow' = "Hunhow's Keepsakes"
    'Live Heartcell' = 'Eleanor (Coda weapons)'; 'Beating Heartstrings' = 'Flare Varleon'; 'Loid (Original)' = 'Loid'; 'Vestigial Motes' = 'Ordis'
    'Pix Chip' = 'Kaya Velasco'; 'Corrupted Holokey' = 'Ergo Glast'; 'Nights of Naberus' = 'Naberus Treats'
    'Operation: Belly of the Beast' = 'Ordis (Volatile Motes)'; 'Operation: Eight Claw' = 'Eight Claw offerings' }
# Pages whose ===sections=== split the wares (used as filters)
$sectionPages = @('Varzia', 'Acrithis')
# What each vendor deals in; the icon comes from that activity's wiki page.
$vendorActivity = @{
    'Hok' = 'Zaw'; 'Old Man Suumbaat' = 'Mining'; 'Fisher Hai-Luk' = 'Fishing'; 'Master Teasonai' = 'Conservation'
    'Rude Zuud' = 'Kitguns'; 'Legs' = 'MOAs'; 'The Business' = 'Fishing'; 'Smokefinger' = 'Mining'
    'Daughter' = 'Fishing'; 'Son' = 'Conservation'; 'Otak' = 'Mining'; 'Father' = 'Resources'
    'Arbitration Honors' = 'Vitus Essence'
}
$vendorIconPage = @{
    'Hok' = 'Zaw'; 'Old Man Suumbaat' = 'Mining'; 'Fisher Hai-Luk' = 'Fishing'; 'Master Teasonai' = 'Conservation'
    'Rude Zuud' = 'Kitgun'; 'Legs' = 'MOA'; 'The Business' = 'Fishing'; 'Smokefinger' = 'Mining'
    'Daughter' = 'Fishing'; 'Son' = 'Conservation'; 'Otak' = 'Mining'
    'Arbitration Honors' = 'Vitus Essence'
}
$vendorIconFile = @{
    'Hok' = 'ZawGeneric.png'; 'Old Man Suumbaat' = 'AdvancedNosamCutter.png'; 'Fisher Hai-Luk' = 'LanzoFishingSpear.png'; 'Master Teasonai' = 'TranqRifle.png'
    'Rude Zuud' = 'KitgunGeneric.png'; 'Legs' = 'MoaIcon.png'; 'The Business' = 'ShockprodFishingSpear.png'; 'Smokefinger' = 'SunpointPlasmaDrill.png'
    'Father' = 'FatherToken.png'; 'Daughter' = 'DaughterToken.png'; 'Son' = 'SonToken.png'; 'Otak' = 'OtakToken.png'
    'Arbitration Honors' = 'VitusEssence.png'; 'Loid' = 'Loid.png'; 'Cavalero' = 'Cavalero.png'; 'Bird 3' = 'Bird3Sigil(SxWhite).png'; 'Chipper' = 'Chipper.png'
}
$pageImg = @{}
function Resolve-PageImages([string[]]$titles) {
    $todo = @($titles | Where-Object { $_ -and -not $pageImg.ContainsKey($_) } | Select-Object -Unique)
    if (-not $todo.Count) { return }
    $q = 'action=query&format=json&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=96&titles=' + [uri]::EscapeDataString(($todo -join '|'))
    $res = (Invoke-PantheonWebRead -Uri ("https://wiki.warframe.com/api.php?" + $q) -UserAgent $ua -TimeoutSec 30).Content | ConvertFrom-Json
    $map = @{}; foreach ($t in $todo) { $map[$t] = $t }
    foreach ($n in @($res.query.normalized)) { if ($n) { foreach ($k in @($map.Keys)) { if ($map[$k] -eq $n.from) { $map[$k] = $n.to } } } }
    foreach ($r in @($res.query.redirects)) { if ($r) { foreach ($k in @($map.Keys)) { if ($map[$k] -eq $r.from) { $map[$k] = $r.to } } } }
    $by = @{}; foreach ($p in $res.query.pages.PSObject.Properties.Value) { if ($p.PSObject.Properties['thumbnail']) { $by[$p.title] = $p.thumbnail.source } }
    foreach ($t in $todo) { $pageImg[$t] = $by[$map[$t]] }
    Start-Sleep -Milliseconds 250
}
$currencyByTemplate = @{ '' = 'standing'; 'F' = 'Fergolyte'; 'VC' = 'Vitus Essence'; 'CC' = 'credits' }

function Get-WikiRaw([string]$title) {
    for ($hop = 0; $hop -lt 3; $hop++) {
        if ($WikiSource) {
            # Saved pages (tests, or a replay of an earlier run): nothing goes online.
            $saved = Join-Path $WikiSource (Get-PageFileName $title)
            if (-not (Test-Path -LiteralPath $saved)) { return '' }
            $t = [IO.File]::ReadAllText($saved, [Text.Encoding]::UTF8)
        } else {
            $url = 'https://wiki.warframe.com/w/' + [uri]::EscapeDataString($title.Replace(' ', '_')) + '?action=raw'
            # raw pages come without a charset, so .Content would read them as Latin-1 (accented names came out garbled)
            try { $t = [Text.Encoding]::UTF8.GetString((Invoke-PantheonWebRead -Uri $url -UserAgent $ua -TimeoutSec 30).RawContentStream.ToArray()) } catch { return '' }
            $script:wikiRequests++
            Start-Sleep -Milliseconds 250
            # A web page where wiki text was asked for (a bot check) is not a page of wares.
            if ($t -match '(?is)^\s*<!doctype html|^\s*<html') { return '' }
            if ($SavePagesTo) { try { [IO.File]::WriteAllText((Join-Path $SavePagesTo (Get-PageFileName $title)), $t, (New-Object Text.UTF8Encoding $false)) } catch { } }
        }
        if ($t -match '^#REDIRECT \[\[([^\]#|]+)') { $title = $Matches[1]; continue }
        return $t
    }
    ''
}
function Clean([string]$t) {
    $t = $t -replace '<br\s*/?>', ' ' -replace "'''?", '' -replace '<[^>]+>', ''
    $t = [regex]::Replace($t, '\[\[[^\]|]*\|([^\]]*)\]\]', { param($m) $m.Groups[1].Value })
    $t = [regex]::Replace($t, '\[\[([^\]]*)\]\]', { param($m) $m.Groups[1].Value })
    ($t -replace '\s+', ' ').Trim()
}
function Remove-Templates([string]$t) {
    # {{Weapon|Burston Prime}} -> Burston Prime; other templates dropped
    for ($i = 0; $i -lt 4; $i++) {
        $t = [regex]::Replace($t, '\{\{([^{}|]+)\|([^{}|]*)(\|[^{}]*)?\}\}', { param($m) $m.Groups[2].Value })
        $t = [regex]::Replace($t, '\{\{[^{}]*\}\}', '')
    }
    $t
}
function Get-Key([string]$s) { ($s.Normalize([Text.NormalizationForm]::FormD).ToLowerInvariant() -replace '[^a-z0-9]', '') }   # (as PantheonCodex.nameKey)

# AlecaFrame items: name -> uniqueName, and "<item> <part>" -> part, so wares can be matched to ids.
$byName = @{}; $bpOf = @{}
$allByName = @{}   # every id with that name (some refined resources have an A and a B version)
$itemList = [System.Collections.Generic.List[object]]::new()   # (id, name) of every item, for the looser matches below
# (s57, plan 33) Items players can trade with each other: AlecaFrame's lists mark them ("tradable"); DE's game data
# does not. A ware whose item is in here gets "trade": true, the tile's Tradeable mark.
$tradable = New-Object 'System.Collections.Generic.HashSet[string]'
foreach ($x in @('/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem')) { [void]$tradable.Add($x) }   # Abyssal Beacon (the wiki: tradeable; AlecaFrame's lists lack it)
# (s57, plan 33 step 2) For the ware categories (Pantheon.WareCategory.ps1, S&V's rule): each item's list and type
# ("Skins|Syandana"), and the Warframe and weapon names, as S&V's tools\Update-SearchTerms.ps1 gathers them.
. (Join-Path $PSScriptRoot 'Pantheon.WareCategory.ps1')
$itemKinds = @{}
$frameNames = New-Object 'System.Collections.Generic.HashSet[string]'; $weaponNames = New-Object 'System.Collections.Generic.HashSet[string]'
$weaponLists = 'Primary', 'Secondary', 'Melee', 'Arch-Gun', 'Arch-Melee', 'SentinelWeapons'
# (s57, plan 33 step 3) Extra search words for a mod, as S&V's tools\Update-SearchTerms.ps1 writes them: the Warframe or
# weapon it is for, "augment" and the ability an augment changes (its first stat line reads "Spores Augment: ..."),
# and its type ("Warframe Mod"). So "saryn" finds Venom Dose.
$searchTerms = @{}
function Get-PantheonModTerms($m) {
    $words = @()
    $compat = if ($m.PSObject.Properties['compatName']) { [string]$m.compatName } else { '' }
    if ($compat -and $compat -notmatch '^(ANY|Any|WARFRAME|Warframe|AURA|Aura|STANCE|Stance)$') { $words += $compat }
    if ($m.PSObject.Properties['isAugment'] -and $m.isAugment -eq $true) {
        $words += 'augment'
        $ls = @(if ($m.PSObject.Properties['levelStats']) { $m.levelStats })   # (@() outside: a one-item list stays a list)
        if ($ls.Count -and $ls[0] -and $ls[0].PSObject.Properties['stats'] -and @($ls[0].stats).Count) {
            if ([string]@($ls[0].stats)[0] -match '^\s*([^:<]{2,40}?)\s+Augment\s*:') { $words += $Matches[1] }
        }
    }
    if ($m.PSObject.Properties['type'] -and $m.type) { $words += [string]$m.type }
    (@($words | Select-Object -Unique) -join ' ')
}
foreach ($f in Get-ChildItem -LiteralPath $ItemLists -Filter *.json | Where-Object Name -ne 'lang.json') {
    try { $items = Get-Content $f.FullName -Raw -Encoding UTF8 | ConvertFrom-Json } catch { continue }
    foreach ($it in @($items)) {
        if ($it -and $it.PSObject.Properties['uniqueName'] -and [string]$it.uniqueName -notlike '/Lotus/StoreItems/*') {
            $itType = if ($it.PSObject.Properties['type']) { [string]$it.type } else { '' }
            $itemKinds[[string]$it.uniqueName] = "$($f.BaseName)|$itType"
            $kn = if ($it.PSObject.Properties['name']) { ([string]$it.name).ToLowerInvariant() -replace ' prime$', '' -replace ' (wraith|vandal|prisma|kuva|tenet|coda|dex|mara|rakta|sancti|secura|telos|vaykor|synoid)\b', '' } else { '' }
            if ($kn.Length -ge 3) {
                if ($f.BaseName -eq 'Warframes' -and $itType -eq 'Warframe') { [void]$frameNames.Add($kn) }
                if ($weaponLists -contains $f.BaseName) { [void]$weaponNames.Add($kn) }
            }
            if ($f.BaseName -eq 'Mods') { $mt = Get-PantheonModTerms $it; if ($mt) { $searchTerms[[string]$it.uniqueName] = $mt } }
        }
        if (-not ($it.PSObject.Properties['name'] -and $it.PSObject.Properties['uniqueName'])) { continue }
        if ($it.PSObject.Properties['tradable'] -and $it.tradable -eq $true) { [void]$tradable.Add((([string]$it.uniqueName) -replace '^/Lotus/StoreItems/', '/Lotus/')) }
        if ($it.PSObject.Properties['components']) { foreach ($c in @($it.components)) { if ($c -and $c.PSObject.Properties['tradable'] -and $c.tradable -eq $true -and $c.uniqueName) { [void]$tradable.Add((([string]$c.uniqueName) -replace '^/Lotus/StoreItems/', '/Lotus/')) } } }
        $k = Get-Key $it.name
        if (-not $byName.ContainsKey($k)) { $byName[$k] = $it.uniqueName }
        if (-not $allByName.ContainsKey($k)) { $allByName[$k] = [System.Collections.Generic.List[string]]::new() }
        if (-not $allByName[$k].Contains([string]$it.uniqueName)) { $allByName[$k].Add([string]$it.uniqueName); if ([string]$it.uniqueName -notlike '/Lotus/StoreItems/*') { $itemList.Add(@([string]$it.uniqueName, [string]$it.name)) } }
        if ($it.PSObject.Properties['components']) {
            foreach ($c in @($it.components)) {
                if ($c.name -eq 'Blueprint') { $bpOf[$it.uniqueName] = $c.uniqueName }
                elseif ($c.uniqueName -like '*/Recipes/*') {
                    $ck = Get-Key ($it.name + ' ' + $c.name)
                    if (-not $byName.ContainsKey($ck)) { $byName[$ck] = $c.uniqueName }
                }
            }
        }
    }
}
# Blueprints AlecaFrame has no id for, and what they build (so built / mastery still show)
$knownProducts = @{ (Get-Key 'Mote Amp') = '/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon' }
# Blueprints whose id is known but whose item AlecaFrame names differently (no item is "Nightwave Landing Craft")
$knownBlueprints = @{ (Get-Key 'Nightwave Landing Craft') = '/Lotus/Types/Recipes/LandingCraftRecipes/NightwaveShip/NoraShipBlueprint' }
function Resolve-Ware([string]$name, [bool]$isBlueprint) {
    # Returns @{ types = ids that mean "owned"; product = what the blueprint makes }
    # (an amount in brackets can sit mid-name: "Fosfor Blau (x20) Blueprint")
    $n = $name -replace '\s*\(\s*(?:[xX]\s*\d+|\d+\s*[xX])\s*\)', '' -replace '^\d+\s*x\s+', '' -replace '\s+x\s*\d+$', '' -replace '\s*\([^)]*\)\s*$', '' -replace '\s+Blueprint Set$', ' Blueprint'
    if ($isBlueprint -or $n -match ' Blueprint$') {
        # (an amount can sit before " Blueprint": "Coprite Alloy x20 Blueprint" builds Coprite Alloy)
        $base = $n -replace ' Blueprint$', '' -replace '\s+[xX]\s*\d+$', ''
        $k = Get-Key $base
        # the wiki and AlecaFrame word some names differently: "Keratinos Blade" / "Blades",
        # "Voidrig Necramech" / "Voidrig", "Ventikid" / "Ventkid"
        if (-not $byName.ContainsKey($k)) {
            foreach ($alt in @("${base}s", ($base -replace 's$', ''), ($base -replace '\s+(Necramech|Warframe|Archwing)$', ''), ($base -replace 'Ventikid', 'Ventkid'), ($base -replace '\bHelmet$', 'Helm'))) {
                $ak = Get-Key $alt
                if ($ak -and $ak -ne $k -and $byName.ContainsKey($ak)) { $k = $ak; break }
            }
        }
        # ...or leave out the first word ("Bishamo Pauldrons" is "Hawk Bishamo Pauldrons"): the one
        # item whose name ends that way and has a blueprint
        if (-not $byName.ContainsKey($k) -and $k.Length -ge 8) {
            $ends = @($allByName.Keys | Where-Object { $_.EndsWith($k) -and $_ -ne $k -and @($allByName[$_] | Where-Object { $bpOf.ContainsKey($_) }).Count })
            if ($ends.Count -eq 1) { $k = $ends[0] }
        }
        # items whose blueprint AlecaFrame has no id for: at least what they build
        if (-not $byName.ContainsKey($k) -and $knownProducts.ContainsKey($k)) { return @{ types = @(); product = $knownProducts[$k] } }
        if (-not $byName.ContainsKey($k) -and $knownBlueprints.ContainsKey($k)) { return @{ types = @($knownBlueprints[$k]); product = $null } }
        if ($byName.ContainsKey($k)) {
            $u = $byName[$k]
            if ($u -like '*Component') { return @{ types = @($u -replace 'Component$', 'Blueprint'); product = $u } }
            # a weapon part (WeaponParts/TnYareliPistolBarrel): its blueprint is the same id plus "Blueprint"
            if ($u -like '*/WeaponParts/*' -and $u -notlike '*Blueprint') { return @{ types = @("${u}Blueprint"); product = $u } }
            # every same-named item's blueprint (refined resources come in A and B versions; either is yours)
            # ("<item> <part>" names are only in $byName)
            $same = @($(if ($allByName.ContainsKey($k)) { $allByName[$k] } else { $u }) | Where-Object { $_ -and $bpOf.ContainsKey($_) })
            $bps = @($same | ForEach-Object { $bpOf[$_] } | Select-Object -Unique)
            if ($bps.Count) { return @{ types = $bps; product = $same[0] } }
            return @{ types = @(); product = $u }
        }
        return @{ types = @(); product = $null }
    }
    $id = Find-ItemId $name
    if ($id) { return @{ types = @($id); product = $null } }
    @{ types = @(); product = $null }
}

# ---- matching a ware that isn't a blueprint to its item (tried in order; the first that fits wins) ----
$tokenIndex = $null
function Get-Tokens([string]$s) {
    # words, lower case, a plural "s" dropped ("Arbiters" = "Arbiter"); brackets and dashes are just spacing
    @(($s.ToLowerInvariant() -split '[^a-z0-9]+') | Where-Object { $_ } | ForEach-Object { if ($_.Length -gt 3 -and $_.EndsWith('s')) { $_.Substring(0, $_.Length - 1) } else { $_ } })
}
function Find-ItemId([string]$name) {
    $byKey = { param([string]$s) $k = Get-Key $s; if ($k -and $byName.ContainsKey($k)) { [string]$byName[$k] } else { $null } }
    $plain = ($name -replace '\s*\(\s*(?:[xX]\s*[\d,]+|[\d,]+\s*[xX])\s*\)', '').Trim()
    # 1. the whole name, brackets and all: AlecaFrame names variants the way the wiki does
    #    ("Zariman Bench (Curved Inward)", "Croton Plant (Green, Single)")
    $id = & $byKey $plain; if ($id) { return $id }
    # 2. without an amount: "10,000 Kuva", "35,000 x Kuva", "5 Nitain Extract", "Forma x3"
    $noAmt = ($plain -replace '^[\d,]+\s*[xX]?\s+(?=\D)', '' -replace '\s+[xX]\s*[\d,]+$', '').Trim()
    $id = & $byKey $noAmt; if ($id) { return $id }
    # 3. without a trailing bracket ("Repelling Bastille (Vauban)": the augment's Warframe)
    $noBr = ($noAmt -replace '\s*\([^)]*\)\s*$', '').Trim()
    $id = & $byKey $noBr; if ($id) { return $id }
    # 3b. the wiki's typos ("Dragonlilly", "Compantion"), and a kind word AlecaFrame leaves off
    #     ("Hallow's Eve Color Palette" is the item "Hallow's Eve")
    foreach ($alt in @(($noBr -replace '(?i)lilly', 'lily' -replace '(?i)compantion', 'companion'), ($noBr -replace '(?i)\s+Colou?r Palette$', ''))) {
        if ($alt -ne $noBr) { $id = & $byKey $alt; if ($id) { return $id } }
    }
    # 4. a relic: vendors sell it unrefined ("Axi A2 Relic" is the item "Axi A2 Intact")
    if ($noBr -match '^(.+?)\s+Relic$') { $id = & $byKey "$($Matches[1]) Intact"; if ($id) { return $id } }
    # 5. the kind of item as a last word: "Seeker of Truth" is "Seeker Of Truth Honoria", "Hood Display Grey"
    #    is "Hood Display Grey Decoration", "Gauss In Action" is "Gauss In Action Glyph"
    foreach ($suf in 'Honoria', 'Decoration', 'Glyph') { $id = & $byKey "$noAmt $suf"; if ($id) { return $id } }
    # 6. the same words plus at most a filler word on either side ("Senate Seat" / "Duviri Senate Seat",
    #    "Ember Vermillion Noggle" / "Noggle Statue - Ember Vermillion", "Musical Equipment (Cabinet)" /
    #    "Musical Equipment Case (Cabinet)"), and only when exactly one item fits
    if ($null -eq $script:tokenIndex) {
        $script:tokenIndex = @{}
        foreach ($it in $itemList) { foreach ($t in @(Get-Tokens $it[1] | Select-Object -Unique)) { if (-not $script:tokenIndex.ContainsKey($t)) { $script:tokenIndex[$t] = [System.Collections.Generic.List[object]]::new() }; $script:tokenIndex[$t].Add($it) } }
    }
    $filler = @('decoration', 'case', 'the', 'replica', 'duviri', 'statue', 'glyph', 'honoria', 'of')
    $wt = @(Get-Tokens $noAmt | Select-Object -Unique)
    if ($wt.Count -ge 2) {
        $rare = @($wt | Where-Object { $script:tokenIndex.ContainsKey($_) } | Sort-Object { $script:tokenIndex[$_].Count } | Select-Object -First 1)
        if ($rare.Count -and @($wt | Where-Object { -not $script:tokenIndex.ContainsKey($_) -and $_ -notin $filler }).Count -eq 0) {
            $fits = @(foreach ($it in $script:tokenIndex[$rare[0]]) {
                $it2 = @(Get-Tokens $it[1] | Select-Object -Unique)
                $extraA = @($it2 | Where-Object { $_ -notin $wt }); $extraW = @($wt | Where-Object { $_ -notin $it2 })
                # (the ware may only leave out "the"/"of": a word it has, like "Decoration", must be in the item's name -
                # "Techrot Motherboard Decoration" isn't the resource "Techrot Motherboard")
                if (@($extraA | Where-Object { $_ -notin $filler }).Count -eq 0 -and @($extraW | Where-Object { $_ -notin 'the', 'of' }).Count -eq 0 -and ($extraA.Count + $extraW.Count) -le 2) { $it[0] }
            })
            $fits = @($fits | Select-Object -Unique)
            if ($fits.Count -eq 1) { return $fits[0] }
        }
    }
    # 7. a one-word name that starts exactly one item's name ("Lorak" is "Lorak Tauron Strike")
    if ($noBr -notmatch '\s' -and $noBr.Length -ge 4) {
        $pre = @($itemList | Where-Object { $_[1] -like "$noBr *" } | ForEach-Object { $_[0] } | Select-Object -Unique)
        if ($pre.Count -eq 1) { return $pre[0] }
    }
    $null
}

# Wiki file -> 64 px thumbnail URL, 50 files per request
$thumb = @{}
function Resolve-Files([string[]]$files) {
    $todo = @($files | Where-Object { $_ -and -not $thumb.ContainsKey($_) } | Select-Object -Unique)
    for ($i = 0; $i -lt $todo.Count; $i += 50) {
        $batch = $todo[$i..([Math]::Min($i + 49, $todo.Count - 1))]
        $q = 'action=query&format=json&prop=imageinfo&iiprop=url&iiurlwidth=96&titles=' + [uri]::EscapeDataString((($batch | ForEach-Object { "File:$_" }) -join '|'))
        $res = (Invoke-PantheonWebRead -Uri ("https://wiki.warframe.com/api.php?" + $q) -UserAgent $ua -TimeoutSec 30).Content | ConvertFrom-Json
        $norm = @{}
        foreach ($n in @($res.query.normalized)) { if ($n) { $norm[$n.from] = $n.to } }
        $urls = @{}
        foreach ($p in $res.query.pages.PSObject.Properties.Value) { if ($p.PSObject.Properties['imageinfo']) { $urls[$p.title] = $p.imageinfo[0].thumburl } }
        foreach ($b in $batch) { $t = "File:$b"; if ($norm.ContainsKey($t)) { $t = $norm[$t] }; $thumb[$b] = $urls[$t] }
        Start-Sleep -Milliseconds 300
    }
}
function Save-Thumb([string]$file, [string]$folder) {
    $url = $thumb[$file]
    if (-not $url) { return $null }
    $ext = if ($url -match '\.(png|jpg|jpeg|gif)(\?|$)') { $Matches[1] } else { 'png' }
    $hash = ([BitConverter]::ToString((New-Object Security.Cryptography.SHA1Managed).ComputeHash([Text.Encoding]::UTF8.GetBytes($file))) -replace '-', '').Substring(0, 12).ToLower()
    $rel = "$folder/$hash.$ext"
    $path = Join-Path $iconDir $rel
    if (-not (Test-Path $path)) {
        try { [void](Invoke-PantheonWebRead -Uri $url -UserAgent $ua -TimeoutSec 30 -OutFile $path); Start-Sleep -Milliseconds 100 } catch { return $null }
    }
    $rel
}

# Pantheon keeps only the wiki file names (a picture is fetched when a page first shows it), so the three picture
# steps above do nothing here: no request is made for pictures while the table is built.
function Resolve-PageImages([string[]]$titles) { }
function Resolve-Files([string[]]$files) { }
function Save-Thumb([string]$file, [string]$folder) { $null }

$out = [ordered]@{ _source = "Warframe wiki syndicate and vendor pages, fetched $(Get-Date -Format 'yyyy-MM-dd')" }
$script:factionNumber = 0
foreach ($f in $factionList) {
    Write-BuildProgress $script:factionNumber (@($factionList).Count + 1) ([string]$f.name)
    $script:factionNumber++
    $main = (Get-WikiRaw $f.wikiTitle) -replace '</?nowiki>', ''
    # Ranks: "[[File:X.png|...]]<br />5 - '''General'''" or "'''5 - Home'''" (no picture)
    $ranks = @()
    foreach ($m in [regex]::Matches($main, "(?:\[\[File:([^|\]]+)[^\]]*\]\]\s*<br\s*/?>\s*)?(?:''')?(-?\d+)\s*-\s*(?:''')?([^'\r\n|<]+?)(?:''')?\s*(?:\r?\n|\|)")) {
        $title = Clean ($m.Groups[3].Value -replace '</?nowiki>', '')
        $line = $m.Value
        if (-not ($line -match '\[\[File:' -or $line -match "^'''")) { continue }
        $ranks += [ordered]@{ rank = [int]$m.Groups[2].Value; title = $title; file = $(if ($m.Groups[1].Success) { $m.Groups[1].Value.Trim() } else { $null }); icon = $null }
    }
    $ranks = @($ranks | Group-Object { $_.rank } | ForEach-Object { $_.Group[0] } | Sort-Object { -$_.rank })
    if ($f.PSObject.Properties['maxRank'] -and [int]$f.maxRank -gt 0) { $ranks = @($ranks | Where-Object { $_.rank -le [int]$f.maxRank -and $_.rank -ge -2 }) }
    if ($f.PSObject.Properties['shopOnly'] -and $f.shopOnly) { $ranks = @() }

    # Wares
    $pages = @()
    if ($warePages.ContainsKey($f.tag)) { foreach ($p in $warePages[$f.tag]) { $pages += @{ page = $p; vendor = $(if ($vendorForPage.ContainsKey($p)) { $vendorForPage[$p] } else { $p }); text = (Get-WikiRaw $p) } } }
    else { $pages += @{ vendor = $null; text = $main } }
    if ($alsoPages.ContainsKey($f.tag)) { foreach ($p in $alsoPages[$f.tag]) { $pages += @{ page = $p; vendor = $(if ($vendorForPage.ContainsKey($p)) { $vendorForPage[$p] } else { $p }); text = (Get-WikiRaw $p) } } }
    $wares = @(); $seen = @{}; $weeklyIdx = 0
    foreach ($pg in $pages) {
        # The vendor is the ===Name=== heading the ware sits under (in "Notable Members");
        # otherwise the ==Section== it is in ("Offerings" = the syndicate's general wares).
        $l2 = $null; $l3 = $null; $l4 = $null; $inGallery = $false; $dterm = ''; $dsub = $null
        foreach ($line in ($pg.text -split "`n")) {
        if ($line -match '^(={2,4})\s*(.*?)\s*\1\s*$') {
            $hn = Clean $Matches[2]
            if ($Matches[1].Length -eq 2) { $l2 = $hn; $l3 = $null; $l4 = $null } elseif ($Matches[1].Length -eq 3) { $l3 = $hn; $l4 = $null } else { $l4 = $hn }
            $dterm = ''; $dsub = $null
            continue
        }
        if ($pg.page -in $offeringsOnlyPages -and $l2 -ne 'Offerings') { continue }
        # past events' offers aren't for sale (Nights of Naberus keeps every year's gallery, at old prices)
        if ($l2 -match '(?i)^(previous dates|patch history)$') { continue }
        # Price tables: "| 15 X {{Resource|Ren Hypercore}} || 600-750 {{Resource|Agnovidisc}}<br>240-300 {{Resource|Laudavi}} || 2x"
        # (Marie's rotating stock: each item costs two of the listed resources, picked at random)
        if ($randomStock.ContainsKey([string]$pg.page) -and $line -match '^\|\s*([^|].*?)\s*\|\|\s*(.+?)\s*(\|\||$)') {
            $itemCell = $Matches[1]; $costCell = $Matches[2]
            $prices = @([regex]::Matches($costCell, '([\d,]+(?:\s*-\s*[\d,]+)?)\s*\{\{Resource\|([^}|]+)\}\}'))
            if ($prices.Count) {
                $qty = if ($itemCell -match '^\s*([\d,]+)\s*[xX]\s*') { $Matches[1] } else { $null }
                $base = Clean (Remove-Templates ($itemCell -replace '^\s*[\d,]+\s*[xX]\s*', ''))
                $tName = if ($qty) { "$qty $base" } else { $base }
                $key = "$tName|table"
                if ($tName -and -not $seen.ContainsKey($key)) {
                    $seen[$key] = 1
                    $res = Resolve-Ware $base $false
                    $wares += [ordered]@{
                        name = $tName; cost = $null; currency = $null; rank = $null; rankTitle = $null; blueprint = $false
                        vendor = "$($pg.vendor) ($($randomStock[[string]$pg.page]))"
                        file = $null; icon = $null; types = @($res.types); product = $res.product
                        extra = 'Random price, two of: ' + (@($prices | ForEach-Object { "$($_.Groups[1].Value -replace '\s+', '') $($_.Groups[2].Value.Trim())" }) -join ', ')
                        rotation = 'unknown'; rotIndex = $null; rotMatch = $null
                    }
                }
            }
            continue
        }
        if ($line -match '^\s*;(?!;)\s*(.*)$') { $dterm = Clean (Remove-Templates $Matches[1]); $dsub = $null }   # ";Daily Rotation" style sub-headings
        # ";;Arcanes (1 of below)" keeps a daily pick going; ";;Other" / ";;Decorations" under it are always sold
        if ($line -match '^\s*;;\s*(.*)$') { $dsub = Clean (Remove-Templates $Matches[1]) }
        if ($line -match '<gallery') { $inGallery = $true }
        if ($line -match '</gallery>') { $inGallery = $false }
        $vendor = if ($pg.vendor -and $l4 -match '(?i)weekly') { "$($pg.vendor) (weekly offer)" }
                  elseif ($pg.page -in $sectionPages -and $l2 -match '(?i)offerings' -and $l3) { $l3 }
                  elseif ($pg.vendor) { $pg.vendor }
                  elseif ($l2 -match '(?i)members|necraloids' -and $l3) { $l3 }
                  elseif ($l2 -match '(?i)necraloids') { 'Loid' }
                  elseif ($l2 -and $l2 -notmatch '(?i)^offerings$') { $l2 }
                  else { $null }
        $line = $line -replace '\|\s*styleoverride\s*=.*\}\}\}\}\s*$', '}}'   # weekly-rotation highlight markup
        if ($pg.page -eq 'Varzia' -and $line -match '^([^|\[{]+\.(?:png|jpg|jpeg))\|(?:link=[^|]*\|)?(.+?)<br\s*/?>\s*([\d,]+)\s*\{\{Resource\|([^}|]+)\}\}') {
            $gFile = $Matches[1].Trim(); $gName = Clean (Remove-Templates $Matches[2]); $gCost = [int]($Matches[3] -replace ',', ''); $gCur = $Matches[4].Trim()
            $key = "$gName|$gCost|"
            if (-not $seen.ContainsKey($key)) {
                $seen[$key] = 1
                $res = Resolve-Ware $gName $false
                $wares += [ordered]@{ name = $gName; cost = $gCost; currency = $gCur; rank = $null; rankTitle = $null; blueprint = $false; vendor = $vendor
                                      file = $gFile; icon = $null; types = @($res.types); product = $res.product }
            }
            continue
        }
        # Gallery wares: "File.png|link=X|Name<br />10 {{Resource|Daughter Token}}<br />5 {{Resource|Grandmother Token}}"
        # (Grandmother, Archimedean Yonta, Acrithis's daily arcanes...); a second price goes in "extra".
        if ($inGallery -and $pg.page -ne 'Varzia' -and $line -match '^\s*([^|\[{]+\.(?:png|jpg|jpeg))\s*\|(.*)$') {
            $gFile = $Matches[1].Trim(); $cap = $Matches[2] -replace '^\s*link=[^|]*\|', ''
            $prices = @([regex]::Matches($cap, '(\d[\d,]*)\s*(?:x\s*)?\{\{Resource\|([^}|]+)'))
            if ($prices.Count) {
                $gName = Clean (Remove-Templates (($cap -split '<br')[0]))
                if ($gName -match '^Permanent upgrade[^:]*:\s*(.+)$') { $gName = $Matches[1] }
                $gCost = [int]($prices[0].Groups[1].Value -replace ',', ''); $gCur = $prices[0].Groups[2].Value.Trim()
                $key = "$gName|$gCost|$gCur"
                if ($gName -and -not $seen.ContainsKey($key)) {
                    $seen[$key] = 1
                    $res = Resolve-Ware $gName ($gName -match 'Blueprint$')
                    $daily = ($dterm -match '(?i)daily') -and (-not $dsub -or $dsub -match '(?i)\bof below\b')
                    $wares += [ordered]@{
                        name = $gName; cost = $gCost; currency = $gCur; rank = $null; rankTitle = $null; blueprint = ($gName -match 'Blueprint$')
                        vendor = $(if ($daily) { "$(if ($pg.vendor) { $pg.vendor } elseif ($vendor) { $vendor } else { 'Daily' }) (daily offer)" } else { $vendor })
                        file = $gFile; icon = $null; types = @($res.types); product = $res.product
                        extra = $(if ($prices.Count -gt 1) { (@($prices | Select-Object -Skip 1 | ForEach-Object { "+ $($_.Groups[1].Value) $($_.Groups[2].Value.Trim())" }) -join ' ') } else { $null })
                        rotation = $(if ($daily) { 'unknown' } else { 'permanent' }); rotIndex = $null; rotMatch = $null
                    }
                }
                continue
            }
            # A daily pick listed without a price (Acrithis's Captura scenes): the game sets a random price
            $daily = ($dterm -match '(?i)daily') -and $dsub -match '(?i)\bof below\b'
            if ($daily -and $randomDailyPrice.ContainsKey($pg.page)) {
                $gName = Clean (Remove-Templates (($cap -split '<br')[0]))
                $key = "$gName||"
                if ($gName -and -not $seen.ContainsKey($key)) {
                    $seen[$key] = 1
                    $res = Resolve-Ware $gName $false
                    $wares += [ordered]@{
                        name = $gName; cost = $null; currency = $null; rank = $null; rankTitle = $null; blueprint = $false
                        vendor = "$(if ($pg.vendor) { $pg.vendor } elseif ($vendor) { $vendor } else { 'Daily' }) (daily offer)"
                        file = $gFile; icon = $null; types = @($res.types); product = $res.product
                        extra = $randomDailyPrice[$pg.page]; rotation = 'unknown'; rotIndex = $null; rotMatch = $null
                    }
                }
                continue
            }
        }
        foreach ($m in [regex]::Matches($line, '\{\{(SynOfferBox\w*|OfferingsBox|AcrithisOffering)\|((?:[^{}]|\{\{[^{}]*\}\})*)\}\}')) {
            $isOfferings = ($m.Groups[1].Value -eq 'OfferingsBox')
            $parts = $m.Groups[2].Value -split '\|'
            $pos = @($parts | Where-Object { $_ -notmatch '^\s*\w+\s*=' })
            $named = @{}; foreach ($p in $parts) { if ($p -match '^\s*(\w+)\s*=\s*(.*)$') { $named[$Matches[1]] = $Matches[2].Trim() } }
            if ($m.Groups[1].Value -eq 'AcrithisOffering') {
                # named form: image= display= currency= cost= blueprint=
                $pos = @($named['image'], $named['link'], $named['display'], $named['currency'], $named['cost'])
                $isOfferings = $true
            }
            # SynOfferBoxM: pic|link|name|currency|cost|currency2|cost2|... (every listed price is paid);
            # no price at all = a random pick with a random price (Lyon's daily decorations)
            $isM = ($m.Groups[1].Value -eq 'SynOfferBoxM')
            if ($isM -and $pos.Count -ge 3) {
                $name = Clean $pos[2]
                $mCur = if ($pos.Count -ge 5) { Clean $pos[3] } else { $null }
                $mCost = if ($pos.Count -ge 5) { $pos[4] -replace '[^\d]', '' } else { '' }
                $more = @(); for ($q = 5; $q + 1 -lt $pos.Count; $q += 2) { if ($pos[$q].Trim()) { $more += "+ $($pos[$q + 1].Trim()) $(Clean $pos[$q])" } }
                $random = (-not $mCost) -and $randomStock.ContainsKey([string]$pg.page)
                $key = "$name|$mCost|M"
                if ($seen.ContainsKey($key)) { continue }; $seen[$key] = 1
                $isBp = $named.ContainsKey('blueprint') -and $named['blueprint']
                $res = Resolve-Ware $name $isBp
                $wares += [ordered]@{
                    name = $name; cost = $(if ($mCost) { [int]$mCost } else { $null }); currency = $mCur
                    rank = $(if ($named['rank'] -match '(\d+)') { [int]$Matches[1] } else { $null }); rankTitle = $null; blueprint = [bool]$isBp
                    vendor = $(if ($random) { "$vendor ($($randomStock[[string]$pg.page]))" } else { $vendor })
                    file = $pos[0].Trim(); icon = $null; types = @($res.types); product = $res.product
                    extra = $(if ($more.Count) { $more -join ' ' } elseif ($random) { 'Random price' } else { $null })
                    rotation = $(if ($random) { 'unknown' } else { 'permanent' }); rotIndex = $null; rotMatch = $null
                }
                continue
            }
            if ($pos.Count -lt 4) { continue }
            $name = Clean $pos[2]
            $cost = if ($isOfferings) { ($pos[4] -replace '[^\d]', '') } else { ($pos[3] -replace '[^\d]', '') }
            $rankReq = $null; $rankTitle = $null
            if (-not $isOfferings) { foreach ($q in @($pos | Select-Object -Skip 4)) { if ($q -match 'Rank\s*(-?\d+)\s*:?\s*(.*)$') { $rankReq = [int]$Matches[1]; $rankTitle = Clean $Matches[2]; break } } }
            $isBp = $named.ContainsKey('blueprint') -and $named['blueprint']
            $key = "$name|$cost|$rankReq|$(if ($isOfferings) { $pos[3] })"   # same ware sold for two currencies = two tiles
            if ($seen.ContainsKey($key)) { continue }; $seen[$key] = 1
            $res = Resolve-Ware $name $isBp
            $currency = if ($isOfferings) { (Clean $pos[3]) } elseif ($m.Groups[1].Value -eq 'SynOfferBox2') { 'standing' } elseif ($f.tag -eq 'KahlSyndicate') { 'Stock' } elseif ($currencyByTemplate.ContainsKey(($m.Groups[1].Value -replace '^SynOfferBox', ''))) { $currencyByTemplate[($m.Groups[1].Value -replace '^SynOfferBox', '')] } else { 'standing' }
            $wares += [ordered]@{
                name = $name; cost = $(if ($cost) { [int]$cost } else { $null }); currency = $currency
                rank = $rankReq; rankTitle = $rankTitle; blueprint = [bool]$isBp; vendor = $vendor
                file = $pos[0].Trim(); icon = $null; types = @($res.types); product = $res.product
                # A second price in another currency (Hunhow: "or 50 Crimson Talent"), shown in the tooltip
                extra = $(if ($named['currency2'] -and $named['cost2']) { "or $($named['cost2']) $(Clean $named['currency2'])" } else { $null })
                # How the window tells whether this ware is in this week's stock
                rotation = $(if ($vendor -like '*(weekly offer)') { 'steelpath' } elseif ($m.Groups[1].Value -eq 'AcrithisOffering') { 'acrithis' } else { 'permanent' })
                rotIndex = $(if ($vendor -like '*(weekly offer)') { $weeklyIdx } else { $null })
                rotMatch = $(if ($m.Groups[1].Value -eq 'AcrithisOffering') { $named['match'] } else { $null })
            }
            if ($vendor -like '*(weekly offer)') { $weeklyIdx++ }
        }
        }
    }

    if ($f.tag -eq 'BaroKiTeer') {
        $lua = Get-WikiRaw 'Module:Baro/data'
        $blocks = [regex]::Matches($lua, '(?s)\n\t\t\["([^"]+)"\] = \{(.*?)\n\t\t\},')
        $items = @()
        foreach ($b in $blocks) {
            $body = $b.Groups[2].Value
            $get = { param($k) if ($body -match "\n\t\t\t$k = ""?([^""\r\n,]*)""?,?") { $Matches[1] } else { $null } }
            $dates = @()
            if ($body -match '(?s)\n\t\t\tOfferingDates = \{(.*?)\}') { $dates = @([regex]::Matches($Matches[1], '"(\d{4}-\d\d-\d\d)"') | ForEach-Object { $_.Groups[1].Value }) }
            $items += [pscustomobject]@{ Name = $b.Groups[1].Value; Ducats = (& $get 'DucatCost'); Credits = (& $get 'CreditCost'); Image = (& $get 'Image'); Type = (& $get 'Type'); Always = ((& $get 'IsAlways') -eq 'true'); Dates = $dates }
        }
        $last = ($items | ForEach-Object { $_.Dates } | Sort-Object | Select-Object -Last 1)
        foreach ($it in $items) {
            if (-not $it.Ducats -and -not $it.Credits) { continue }
            $res = Resolve-Ware $it.Name $false
            $vend = if ($it.Always) { 'Always stocked' } elseif ($it.Dates -contains $last) { "Last visit ($last)" } else { 'Earlier visits' }
            $wares += [ordered]@{
                # (some cost only credits: Pedestal Prime, Void Surplus - credits are then the price, not a second one)
                name = $it.Name; cost = $(if ($it.Ducats) { [int]$it.Ducats } else { [int]$it.Credits }); currency = $(if ($it.Ducats) { 'Orokin Ducats' } else { 'credits' })
                extra = $(if ($it.Ducats -and $it.Credits) { "+ $('{0:N0}' -f [int]$it.Credits) credits" } else { $null })
                lastSeen = $(if ($it.Dates.Count) { ($it.Dates | Sort-Object | Select-Object -Last 1) } else { $null })
                rank = $null; rankTitle = $null; group = $it.Type; blueprint = ($it.Name -match 'Blueprint$'); vendor = $vend
                rotation = $(if ($it.Always) { 'permanent' } else { 'baro' })
                file = $it.Image; icon = $null; types = @($res.types); product = $res.product
            }
        }
    }

    # Wares every relay syndicate sells that their own pages don't list (the wiki keeps them on the item's page):
    # the Abyssal Beacon, rank 2, 5,000 standing ("Abyssal Beacon" page, checked 2026-11-20)
    $relaySix = 'SteelMeridianSyndicate', 'ArbitersSyndicate', 'CephalonSudaSyndicate', 'PerrinSyndicate', 'RedVeilSyndicate', 'NewLokaSyndicate'
    if ($f.tag -in $relaySix -and -not ($wares | Where-Object { $_.name -eq 'Abyssal Beacon' })) {
        $r2 = @($ranks | Where-Object { $_.rank -eq 2 }) | Select-Object -First 1
        $wares += [ordered]@{
            name = 'Abyssal Beacon'; cost = 5000; currency = 'standing'; rank = 2; rankTitle = $(if ($r2) { $r2.title } else { $null }); blueprint = $false
            vendor = $null   # (filed under "General offerings" below, like the syndicate's other general wares)
            # (id from the wiki's Module:Resources/data; DagathAbyssItem is Vainthorn, not the beacon)
            file = 'AbyssalBeacon.png'; icon = $null; types = @('/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem'); product = $null
            rotation = 'permanent'; rotIndex = $null; rotMatch = $null
        }
    }

    # Ergo Glast's Tenet weapons have their own shop (ErgoGlastHolokey); Perrin's page repeats them, which
    # made every Tenet weapon show twice in search
    if ($f.tag -eq 'PerrinSyndicate') { $wares = @($wares | Where-Object { $_.vendor -ne "Ergo Glast's Merchandise" }) }
    # "Coda Hema (MR 17)" -> name "Coda Hema", mr 17 (the MR shows in the tooltip, the name matches other lists)
    foreach ($w in $wares) {
        if ($w.name -match '^(.*?)\s*\(MR (\d+)\)$') { $w.name = $Matches[1]; $w['mr'] = [int]$Matches[2] }
    }

    # Drop exact repeats: some pages list a ware both in a box and in a gallery (Nights of Naberus)
    $seenWare = @{}
    $wares = @($wares | Where-Object { $k = "$($_.name)|$($_.cost)|$($_.currency)|$($_.vendor)|$($_.rank)"; if ($seenWare.ContainsKey($k)) { $false } else { $seenWare[$k] = 1; $true } })

    # Event shops: every ware is "event" stock, in stock only while DE's event list matches the shop's eventMatch
    if ($f.PSObject.Properties['event'] -and $f.event) {
        foreach ($w in $wares) { $w.rotation = 'event'; $w.rotMatch = [string]$f.eventMatch }
    }

    # A leading "*" is a footnote marker, not part of the name: on Nights of Naberus it means "can be acquired
    # from [[Nightwave/Offerings|Nightwave Offerings]]" - kept as alsoAt for the tooltip
    $alsoAt = $null
    foreach ($pg in $pages) { if ([string]$pg.text -match "(?i)asterisk[^\n]*?(?:acquired|available|bought|sold)\s+(?:from|at|by)\s+\[\[([^\]|]+)(?:\|([^\]]+))?\]\]") { $alsoAt = $(if ($Matches[2]) { $Matches[2] } else { $Matches[1] }); break } }
    foreach ($w in $wares) {
        if ([string]$w.name -match '^\*+\s*(.+)$') { $w.name = $Matches[1]; if ($alsoAt) { $w['alsoAt'] = $alsoAt } }
    }
    # "General offerings" copies of a vendor's ware: the Ostrons' page lists every vendor's stock again as
    # "Balla Blueprint (Hok)". A copy whose twin is on that vendor's list goes; one without a twin moves to
    # the vendor under its plain name. (Only a bracket naming one of this shop's vendors counts: the
    # Arbiters' "(Loki)" is an augment's Warframe.) Where the two disagree on price, the vendor's own page is
    # the current one: Old Man Suumbaat's notes Update 30.9 halving refined ore/gem blueprints (1,000 -> 500),
    # which the Ostrons' list still had at the old prices (checked 2026-11-23).
    $vendNames = @($wares | ForEach-Object { [string]$_.vendor } | Where-Object { $_ -and $_ -ne 'General offerings' } | Select-Object -Unique)
    $kept = [System.Collections.Generic.List[object]]::new(); $merged = 0
    foreach ($w in $wares) {
        # (A general ware has no vendor yet at this point, or carries the heading "General offerings" when the page
        # has such a section. Pantheon, 2026-11-27: the Ostrons' page renamed that section to "Offerings", after which
        # the rule no longer fired and 101 wares came out twice; it now covers both.)
        if ((-not $w.vendor -or [string]$w.vendor -eq 'General offerings') -and [string]$w.name -match '^(.*?)\s*\(([^)]+)\)\s*$') {
            $base = $Matches[1]; $tagV = $Matches[2]
            $v = @($vendNames | Where-Object { $_ -eq $tagV -or $_ -like "*$tagV*" }) | Select-Object -First 1
            if ($v) {
                $merged++
                if (@($wares | Where-Object { [string]$_.vendor -eq $v -and [string]$_.name -eq $base }).Count) { continue }
                $w.name = $base; $w.vendor = $v
            }
        }
        $kept.Add($w)
    }
    $wares = @($kept.ToArray())
    # (2026-12-19) Standing and credits are written one way, lowercase, whatever the page wrote ("Standing" at Bird 3,
    # "Credits" at Roathe): the readers (purchases.js, goals.js, Ebisu) compare 'standing' and 'credits'.
    # (normalise) The rule is the shared vocabulary's (spelledAsCode in app\data\vocab.json).
    if (-not (Get-Command ConvertTo-PantheonCurrencyWord -ErrorAction SilentlyContinue)) { Import-Module (Join-Path $PSScriptRoot 'Pantheon.Vocab.psm1') }
    foreach ($w in $wares) { if ($null -ne $w.currency) { $w.currency = ConvertTo-PantheonCurrencyWord $w.currency } }
    # The same ware sold for one currency or another (Hunhow's Sirius & Orion blueprints: 275 Emerald or
    # 275 Crimson Talent) is one ware with an "or" price, not two wares
    $kept = [System.Collections.Generic.List[object]]::new(); $firstOf = @{}
    foreach ($w in $wares) {
        $k = "$($w.vendor)|$($w.name)|$(@($w.types) -join ',')"
        $prev = $firstOf[$k]
        if ($prev -and $prev.cost -ne $null -and $w.cost -ne $null -and [string]$prev.currency -ne [string]$w.currency -and -not $prev.extra -and -not $w.extra) {
            $prev.extra = "or $('{0:N0}' -f [int]$w.cost) $($w.currency)"; continue
        }
        if (-not $prev) { $firstOf[$k] = $w }
        $kept.Add($w)
    }
    $wares = @($kept.ToArray())
    # Currencies the wiki names vaguely (config "currencyIds": Roathe's "Chassis" is Harrow Chassis Blueprints)
    foreach ($ci in @($cfg.currencyIds | Where-Object { $_ -and $_.shop -eq $f.tag })) {
        foreach ($w in $wares) {
            if ([string]$w.currency -eq [string]$ci.wiki) { $w.currency = [string]$ci.name }
            if ($w.extra) { $w.extra = [regex]::Replace([string]$w.extra, '(\+\s*[\d,]+\s+)' + [regex]::Escape([string]$ci.wiki) + '(?=\s*(\+|$))', '${1}' + [string]$ci.name) }
        }
    }
    # Bundles and sets (data\bundle-contents.json): the ware is its parts, owned when all are
    foreach ($w in $wares) {
        $parts = $bundleContents[[string]$w.name]
        # an armour set ("Lokan Armor Set") is its pieces: every armour item in the folder of the first piece
        # named after it (NLokaArmor/: Lokan Arm Plates, Chest Piece, Knee Spurs)
        if (-not $parts -and -not @($w.types | Where-Object { $_ }).Count -and [string]$w.name -match '^(.+?)\s+Armor Set$') {
            $pfx = $Matches[1]
            $first = @($itemList | Where-Object { $_[0] -like '/Lotus/Upgrades/Skins/Armor/*' -and $_[1] -like "$pfx *" }) | Select-Object -First 1
            if ($first) {
                $dir = ($first[0] -replace '/[^/]+$', '/')
                $parts = @($itemList | Where-Object { $_[0].StartsWith($dir) -and ($_[0].Substring($dir.Length) -notmatch '/') } | ForEach-Object { $_[0] } | Select-Object -Unique)
            }
        }
        if ($parts) { $w.types = @($parts); $w.product = $null; if (@($parts).Count -gt 1) { $w['allTypes'] = $true } }
    }

    # Vendors, each with an activity icon (Zaw, Mining, Fishing...) or the vendor's own picture
    $vendors = @()
    foreach ($vn in @($wares | ForEach-Object { $_.vendor } | Where-Object { $_ } | Select-Object -Unique)) {
        $base = $vn -replace '\s*\((weekly|daily|rotating) offer\)$', ''
        $title = if ($vendorIconPage.ContainsKey($base)) { $vendorIconPage[$base] } else { $base }
        $vendors += [ordered]@{ name = $vn; activity = $(if ($vendorActivity.ContainsKey($vn)) { $vendorActivity[$vn] } else { $null }); iconPage = $title; icon = $null }
    }
    if (@($wares | Where-Object { -not $_.vendor }).Count -and $vendors.Count) {
        $vendors = @([ordered]@{ name = 'General offerings'; activity = $null; iconPage = $null; icon = 'syndicate' }) + $vendors
        foreach ($w in $wares) { if (-not $w.vendor) { $w.vendor = 'General offerings' } }
    }
    # Prefer a tool/token picture (fishing spear, mining cutter, family token...); else the page's picture.
    Resolve-Files @($vendors | ForEach-Object { if ($vendorIconFile.ContainsKey($_.name)) { $vendorIconFile[$_.name] } })
    Resolve-PageImages @($vendors | Where-Object { -not $vendorIconFile.ContainsKey($_.name) } | ForEach-Object { $_.iconPage })
    foreach ($v in $vendors) {
        if ($vendorIconFile.ContainsKey($v.name) -and $thumb[$vendorIconFile[$v.name]]) { $v.icon = Save-Thumb $vendorIconFile[$v.name] 'vendors' }
        elseif ($v.iconPage -and $pageImg[$v.iconPage]) { $thumb["page:" + $v.iconPage] = $pageImg[$v.iconPage]; $v.icon = Save-Thumb ("page:" + $v.iconPage) 'vendors' }
    }
    # Pictures fixed by hand (config "wareFiles": the shop page shows the wrong file, checked against the item's own page)
    foreach ($wf in @($cfg.wareFiles | Where-Object { $_ -and [string]$_.shop -eq [string]$f.tag -and $_.name -and $_.file })) {
        foreach ($w in $wares) { if ([string]$w.name -eq [string]$wf.name) { $w.file = [string]$wf.file } }
    }
    Resolve-Files (@($ranks | ForEach-Object { $_.file }) + @($wares | ForEach-Object { $_.file }))
    foreach ($r in $ranks) { if ($r.file) { $r.icon = Save-Thumb $r.file 'ranks' } }
    foreach ($w in $wares) { $w.icon = Save-Thumb $w.file 'wares' }
    # Wares listed by name only (Marie's price table) with no picture and no AlecaFrame id to borrow one
    # from (new arcanes AlecaFrame doesn't know yet): the picture of the item's own wiki page
    $bare = @($wares | Where-Object { -not $_.icon -and @($_.types).Count -eq 0 })
    if ($bare.Count) {
        Resolve-PageImages @($bare | ForEach-Object { $_.name -replace '^[\d,]+\s+', '' })
        foreach ($w in $bare) {
            $pt = $w.name -replace '^[\d,]+\s+', ''
            if ($pageImg[$pt]) { $thumb["page:$pt"] = $pageImg[$pt]; $w.icon = Save-Thumb "page:$pt" 'wares' }
        }
    }
    $matched = @($wares | Where-Object { $_.types.Count -gt 0 }).Count
    "{0,-22} ranks {1}  wares {2,3}  pictures {3,3}  matched to items {4,3}" -f $f.name, $ranks.Count, $wares.Count, @($wares | Where-Object icon).Count, $matched
    if ($vendors.Count) { "    vendors: " + (($vendors | ForEach-Object { "$($_.name)$(if ($_.icon) { '' } else { ' (no icon)' })" }) -join ', ') }
    $out[$f.tag] = [ordered]@{ name = $f.name; ranks = $ranks; vendors = $vendors; wares = $wares; wikiTitle = $f.wikiTitle }
}
if (-not $SkipNightwave) {
# Nightwave Cred Offerings (category headings give the price; bold names are always in stock)
$nwText = Get-WikiRaw 'Nightwave/Offerings'
$nwWares = @(); $cat = $null; $catCost = $null; $catAlways = $false
foreach ($line in ($nwText -split "`n")) {
    if ($line -match '^===\s*(.*?)\s*===\s*$') {
        $h = $Matches[1]
        $catCost = if ($h -match '\{\{Nc\|(\d+)') { [int]$Matches[1] } else { $null }
        # a heading like "Recovered Artifacts (Always Available)" covers every item under it
        $catAlways = $h -match '(?i)\(\s*always available\s*\)'
        $cat = Clean (Remove-Templates ($h -replace '\(\s*\{\{Nc\|\d+\}\}\s*each\s*\)', '' -replace '(?i)\s*\(\s*always available\s*\)', ''))
        if (-not $cat) { $cat = 'Other' }
        continue
    }
    if ($line -match '^\s*([^|\[{]+\.(?:png|jpg|jpeg))\s*\|\s*link=[^|]*\|(.*)$') {
        $file = $Matches[1].Trim(); $cap = $Matches[2]
        # bold names are always available; so is everything in an "(Always Available)" section
        $always = ($cap -match "'''") -or $catAlways
        $cost = if ($cap -match '\{\{Nc\|(\d+)') { [int]$Matches[1] } else { $catCost }
        $nm = Clean (Remove-Templates (($cap -replace '<br\s*/?>.*$', '')))
        if (-not $nm) { continue }
        $res = Resolve-Ware $nm ($nm -match 'Blueprint$')
        $nwWares += [ordered]@{
            name = $nm; cost = $cost; currency = 'Nightwave Creds'; rank = $null; rankTitle = $null; group = $cat
            blueprint = ($nm -match 'Blueprint$'); vendor = $(if ($always) { 'Always available' } else { 'Rotating weekly' })
            rotation = $(if ($always) { 'permanent' } else { 'unknown' })
            file = $file; icon = $null; types = @($res.types); product = $res.product
        }
    }
}
Resolve-Files @($nwWares | ForEach-Object { $_.file })
foreach ($w in $nwWares) { $w.icon = Save-Thumb $w.file 'wares' }
$out['NightwaveShop'] = [ordered]@{ name = 'Nightwave Cred Offerings'; ranks = @(); wares = $nwWares
    vendors = @([ordered]@{ name = 'Always available'; activity = $null; iconPage = $null; icon = $null }, [ordered]@{ name = 'Rotating weekly'; activity = $null; iconPage = $null; icon = $null }) }
"Nightwave Cred Offerings  wares {0,3}  pictures {1,3}  matched to items {2,3}" -f $nwWares.Count, @($nwWares | Where-Object icon).Count, @($nwWares | Where-Object { $_.types.Count -gt 0 }).Count
}

# Wares linked by hand (config "wareIds": checked against the wiki; the name matcher can't link them safely)
foreach ($wi in @($cfg.wareIds | Where-Object { $_ -and $_.shop -and $_.name })) {
    if (-not $out.Contains([string]$wi.shop)) { continue }
    foreach ($w in @($out[[string]$wi.shop].wares)) { if ($w -and [string]$w.name -eq [string]$wi.name) { $w.types = @($wi.types); $w.product = $null } }
}
# Notes set by hand (config "wareExtras": e.g. a price no public source gives -> 'Price not published')
foreach ($we in @($cfg.wareExtras | Where-Object { $_ -and $_.shop -and $_.name -and $_.extra })) {
    if (-not $out.Contains([string]$we.shop)) { continue }
    foreach ($w in @($out[[string]$we.shop].wares)) { if ($w -and [string]$w.name -eq [string]$we.name) { if ($w -is [System.Collections.IDictionary]) { $w['extra'] = [string]$we.extra } else { $w | Add-Member -NotePropertyName extra -NotePropertyValue ([string]$we.extra) -Force } } }
}

# Wares added by hand (config "extraWares"): trades a page describes in prose without a ware box (Yonta's
# Voidplumes, Loid's Voca). Each is added once, with its vendor in the shop's vendor list.
foreach ($xw in @($cfg.extraWares | Where-Object { $_ -and $_.shop -and $_.name -and $_.vendor })) {
    if (-not $out.Contains([string]$xw.shop)) { continue }
    $s = $out[[string]$xw.shop]
    if (@($s.wares | Where-Object { $_ -and [string]$_.name -eq [string]$xw.name -and [string]$_.vendor -eq [string]$xw.vendor }).Count) { continue }
    $s.wares = @($s.wares) + @([ordered]@{
        name = [string]$xw.name; cost = $null; currency = $null; rank = $null; rankTitle = $null; blueprint = $false; vendor = [string]$xw.vendor
        file = $null; icon = $null; types = @($xw.types); product = $null; extra = [string]$xw.extra
        rotation = 'permanent'; rotIndex = $null; rotMatch = $null
    })
    if (-not @($s.vendors | Where-Object { $_ -and [string]$_.name -eq [string]$xw.vendor }).Count) {
        $s.vendors = @($s.vendors) + @([ordered]@{ name = [string]$xw.vendor; activity = $null; iconPage = $null; icon = $null })
    }
}

# (s57, plan 33) The Tradeable mark: a ware is tradeable when one of its items is (a bundle: when every part is).
foreach ($s in @($out.Values)) {
    if (-not ($s -is [System.Collections.IDictionary])) { continue }   # (_source)
    foreach ($w in @($s.wares)) {
        if (-not $w) { continue }
        $ids = @(@($w.types) | Where-Object { $_ } | ForEach-Object { ([string]$_) -replace '^/Lotus/StoreItems/', '/Lotus/' })
        if (-not $ids.Count) { continue }
        $hits = @($ids | Where-Object { $tradable.Contains($_) }).Count
        if (-not (($w.allTypes -and $hits -eq $ids.Count) -or (-not $w.allTypes -and $hits -gt 0))) { continue }
        if ($w -is [System.Collections.IDictionary]) { $w['trade'] = $true } else { $w | Add-Member -NotePropertyName trade -NotePropertyValue $true -Force }
    }
}
# (s57, plan 33 step 2) Every ware's category, S&V's rule: by its first item's id and kind, what a blueprint
# builds, its name and its picture's file name.
foreach ($s in @($out.Values)) {
    if (-not ($s -is [System.Collections.IDictionary])) { continue }
    foreach ($w in @($s.wares)) {
        if (-not $w) { continue }
        $cid = [string](@(@($w.types) | Where-Object { $_ }) | Select-Object -First 1)
        $prod = ([string]$w.product) -replace '^/Lotus/StoreItems/', '/Lotus/'
        $cat = Get-PantheonWareCategory -Name ([string]$w.name) -Id $cid -Kind $(if ($cid -and $itemKinds.ContainsKey($cid)) { $itemKinds[$cid] } else { '' }) `
            -ProductKind $(if ($prod -and $itemKinds.ContainsKey($prod)) { $itemKinds[$prod] } else { '' }) -ProductId $prod -Hint ([string]$w.file) -Frames $frameNames -Weapons $weaponNames
        if ($w -is [System.Collections.IDictionary]) { $w['cat'] = $cat } else { $w | Add-Member -NotePropertyName cat -NotePropertyValue $cat -Force }
        # (plan 33 step 3) a mod's extra search words
        $terms = (@(@($w.types) | Where-Object { $_ } | ForEach-Object { $searchTerms[(([string]$_) -replace '^/Lotus/StoreItems/', '/Lotus/')] } | Where-Object { $_ } | Select-Object -Unique) -join ' ')
        if ($terms) { if ($w -is [System.Collections.IDictionary]) { $w['terms'] = $terms } else { $w | Add-Member -NotePropertyName terms -NotePropertyValue $terms -Force } }
    }
}
[IO.File]::WriteAllText($OutFile, ($out | ConvertTo-Json -Depth 8), (New-Object Text.UTF8Encoding $false))
Write-BuildProgress (@($factionList).Count + 1) (@($factionList).Count + 1) 'written'
"wrote $OutFile ($($script:wikiRequests) requests to the wiki)"
