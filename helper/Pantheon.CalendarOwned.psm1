# Pantheon: how many you already have of what the 1999 calendar offers, over the game (2026-12-25; Windows PowerShell 5.1).
#
# The owner: "see or know when I'm at the 1999 computer. And then look for when I have the calendar open ... if it's
# showing me an arcane adapter, then I want it to say in an overlay right above that, I have X amount of arcane adapters
# already", and "Same thing for Archon shards".
#
# How it goes together:
#   the log says the ship's 1999 computer is open (Pantheon.Live.psm1: pomAt, from "RetroMessenger.lua: DBG: HudVis n");
#   while it is, the helper has the game's own window draw its picture twice a second (Update-PantheonCalendarOwned), and
#   PantheonCalendar.cs finds the calendar in it, the month and the day whose contents show;
#   the two prizes of that day come from DE's world state (the calendar's Days), never from reading the picture;
#   the counts come from the account copy Pantheon keeps (inventory.json);
#   the overlay draws a label above each prize (Pantheon.Overlay.psm1, Box.Prizes).
# What it sends: nothing. What it writes: nothing; each picture is let go at once.
# What it refuses: any key, click or memory read of the game (AGENTS.md C3); a guess: a day it is not sure of has no
# label, and a prize it cannot count says so.
# Tests: tools\Test-CalendarOwned.ps1 (made-up calendars drawn by the test, a made-up account).
Set-StrictMode -Version 2.0

$script:PrizeUtf8 = New-Object System.Text.UTF8Encoding($false)
# The months of each season (the engine's own table, app/js/engine/calendar.js SEASONS, holds the same).
$script:PrizeSeasons = @{ CST_WINTER = @(1, 2, 3); CST_SPRING = @(4, 5, 6); CST_SUMMER = @(7, 8, 9); CST_FALL = @(10, 11, 12); CST_AUTUMN = @(10, 11, 12) }
# What the calendar offers, by the last part of the prize's path. Pool: wiki.warframe.com/w/1999_Calendar, "Prizes" [S];
# paths and names: DE's Public Export by way of the npm package warframe-public-export-plus 0.6.15; both read 2026-12-25.
#   name: what the label calls it; id: the item counted; also: a second item worth telling, and its word;
#   field: a number of the account itself; random: nothing to count, the pack decides.
$script:PrizeMisc = '/Lotus/Types/Items/MiscItems/'
$script:PrizeRecipe = '/Lotus/Types/Recipes/Components/'
$script:PrizeShard = '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystal'
$script:PrizeKnown = @{
    WeaponPrimaryArcaneUnlocker = @{ name = 'Primary Arcane Adapter' }; WeaponSecondaryArcaneUnlocker = @{ name = 'Secondary Arcane Adapter' }
    WeaponMeleeArcaneUnlocker = @{ name = 'Melee Arcane Adapter' }
    CalendarKuvaBundleSmall = @{ name = 'Kuva'; id = $script:PrizeMisc + 'Kuva' }; CalendarKuvaBundleLarge = @{ name = 'Kuva'; id = $script:PrizeMisc + 'Kuva' }
    CalendarVosforPack = @{ name = 'Vosfor'; id = $script:PrizeMisc + 'DistillPoints' }
    CircuitSilverSteelPathFusionBundle = @{ name = 'Endo'; field = 'FusionPoints' }
    CalendarArtifactPack = @{ name = 'Random Arcane'; random = $true }; CalendarMajorArtifactPack = @{ name = 'Two random Arcanes'; random = $true }
    CalendarRivenPack = @{ name = 'Random Riven Mod'; random = $true }
}
# Items that come built or as a blueprint: each tells the other too.
foreach ($pair in @(@('UtilityUnlocker', 'Exilus Warframe Adapter'), @('WeaponUtilityUnlocker', 'Exilus Weapon Adapter'), @('Forma', 'Forma'), @('FormaOmega', 'Omni Forma'),
        @('OrokinCatalyst', 'Orokin Catalyst'), @('OrokinReactor', 'Orokin Reactor'))) {
    $script:PrizeKnown[$pair[0]] = @{ name = $pair[1]; id = $script:PrizeMisc + $pair[0]; also = $script:PrizeRecipe + $pair[0] + 'Blueprint'; word = 'as blueprints' }
    $script:PrizeKnown[$pair[0] + 'Blueprint'] = @{ name = $pair[1] + ' Blueprint'; id = $script:PrizeRecipe + $pair[0] + 'Blueprint'; also = $script:PrizeMisc + $pair[0]; word = 'built'; blueprint = $true }
}
# Archon shards by colour, a Tauforged one apart from a plain one.
foreach ($pair in @(@('Amar', 'Crimson'), @('Boreal', 'Azure'), @('Nira', 'Amber'), @('Green', 'Emerald'), @('Orange', 'Topaz'), @('Violet', 'Violet'))) {
    $script:PrizeKnown['ArchonCrystal' + $pair[0]] = @{ name = $pair[1] + ' Archon Shard'; also = $script:PrizeShard + $pair[0] + 'Mythic'; word = 'Tauforged' }
    $script:PrizeKnown['ArchonCrystal' + $pair[0] + 'Mythic'] = @{ name = 'Tauforged ' + $pair[1] + ' Archon Shard'; also = $script:PrizeShard + $pair[0]; word = 'plain' }
}

function Get-PantheonCalendarPrize {
    # What is counted for a prize's path: @{ path; name; id; also; word; field; random; booster; blueprint }.
    param([string]$Path)
    $tail = ($Path -split '/')[-1]
    $out = @{ path = $Path; name = ''; id = ''; also = ''; word = ''; field = ''; random = $false; booster = ''; blueprint = $false }
    if ($script:PrizeKnown.ContainsKey($tail)) { $k = $script:PrizeKnown[$tail]; foreach ($n in $k.Keys) { $out[$n] = $k[$n] } }
    elseif ($tail -cmatch '^(?<b>[A-Za-z]+Booster)\d*(Day)?(StoreItem)?$') {
        $out.booster = '/Lotus/Types/Boosters/' + $Matches['b']
        $out.name = ($Matches['b'] -creplace '(?<=[a-z])(?=[A-Z])', ' ')
    }
    # A prize not in the table: its own code in words.
    if (-not $out.name) { $out.name = ($tail -creplace '(StoreItem|Blueprint)$', '' -creplace '(?<=[a-z0-9])(?=[A-Z])', ' ').Trim() }
    if (-not $out.id -and -not $out.field -and -not $out.random -and -not $out.booster) { $out.id = $Path -replace '/StoreItems/', '/' }
    if ($tail -cmatch 'Blueprint$') { $out.blueprint = $true }
    return $out
}

function Get-PantheonCalendarMonths {
    # The season's months as PantheonCalendar.cs wants them: the weekday each begins on (0 = Sunday) and its days, in
    # one list; empty for a season not known. The calendar's year is always 1999.
    param([string]$Season)
    $out = @()
    if ($script:PrizeSeasons.ContainsKey($Season)) { foreach ($m in $script:PrizeSeasons[$Season]) { $out += [int](New-Object DateTime 1999, $m, 1).DayOfWeek; $out += [DateTime]::DaysInMonth(1999, $m) } }
    return , [int[]]$out
}

function Get-PantheonCalendarPrizesShown {
    # The two prizes on the screen: their paths, left then right, or none when the reading is not sure. Calendar: the
    # world view's calendar (Get-PantheonWorldView); Reading: PantheonCalendar.cs's.
    # -Any: every day it could be that has prizes, whatever the tiles look like (for a development build's pictures of the
    # days that got no label).
    param($Calendar, $Reading, [long]$NowMs, [switch]$Any)
    if (-not $Reading -or -not $Reading.Found -or (-not $Reading.Tiles -and -not $Any) -or -not $Calendar) { return @() }
    if ([long]$Calendar.to -gt 0 -and [long]$Calendar.to -le $NowMs) { return @() }   # last season's days
    $season = [string]$Calendar.season
    if (-not $script:PrizeSeasons.ContainsKey($season)) { return @() }
    $month = 0
    foreach ($m in $script:PrizeSeasons[$season]) { if ([int](New-Object DateTime 1999, $m, 1).DayOfWeek -eq $Reading.Lead -and [DateTime]::DaysInMonth(1999, $m) -eq $Reading.Length) { $month = $m } }
    if (-not $month) { return @() }
    $days = @($(if ($Reading.Picked) { $Reading.Picked } else { $Reading.Maybe }) | Where-Object { $_ })
    # sure: the day is framed, or it is one of two and the other is a To Do or an override, which show no two tiles (a
    # birthday's two buttons stand where the prizes do).
    $found = @(); $sure = [bool]$Reading.Picked; $without = 0
    foreach ($day in $days) {
        $doy = (New-Object DateTime 1999, $month, ([int]$day)).DayOfYear
        foreach ($d in @($Calendar.list)) {
            if (-not $d -or [int]$d.day -ne $doy) { continue }
            $p = @(@($d.events) | Where-Object { $_ -and [string]$_.type -eq 'CET_REWARD' -and $_.item } | ForEach-Object { [string]$_.item })
            if ($p.Count -eq 2) { $found += , $p }
            elseif (@(@($d.events) | Where-Object { $_ }).Count) { $without++ }
        }
    }
    if ($Any) { return @($found | ForEach-Object { $_ }) }
    # Two days that could be the one picked and both have prizes: a blueprint's blue tile may tell them apart.
    $blue = "$([bool]$Reading.BlueLeft)$([bool]$Reading.BlueRight)"
    $fits = { param($a, $b) "$((Get-PantheonCalendarPrize -Path $a).blueprint)$((Get-PantheonCalendarPrize -Path $b).blueprint)" -eq $blue }
    if ($found.Count -gt 1) { $found = @(foreach ($f in $found) { if (& $fits $f[0] $f[1]) { , $f } }) }
    if ($found.Count -eq 1 -and $without -eq $days.Count - 1) { $sure = $true }
    if ($found.Count -ne 1) { return @() }
    $two = @($found[0])
    # [?] The world state's order has been the screen's, left to right (July 1999, seen 2026-12-04). When only the other
    # order fits the blue tile, it is the other order. When neither does, a day that is sure (framed) still counts: which
    # prizes have a blue ground is known from one day only (2026-12-26); a day that is not sure has no label.
    if (-not (& $fits $two[0] $two[1])) { if (& $fits $two[1] $two[0]) { return @($two[1], $two[0]) }; if (-not $sure) { return @() } }
    return $two
}

function Get-PantheonCalendarSection {
    # One list of the kept inventory's text ("MiscItems": [...]), without taking the whole file apart; '' when not there.
    param([string]$Text, [string]$Name)
    $m = [regex]::Match($Text, '"' + $Name + '"\s*:\s*\[')
    if (-not $m.Success) { return '' }
    $from = $m.Index + $m.Length; $to = $Text.IndexOf(']', $from)
    if ($to -lt 0) { return '' }
    return $Text.Substring($from, $to - $from)
}

function Read-PantheonCalendarHeld {
    # What the account holds of a season's prizes, from inventory.json: @{ count = @{ <id> = n }; field = @{ FusionPoints = n };
    # booster = @{ <type> = ends, Unix ms } }, or $null when the file cannot be read. An id that no list has is 0 only when
    # it is of a kind those lists hold; else it is left out ("not known").
    param([string]$Path, $Calendar)
    $text = $null
    try { $text = [IO.File]::ReadAllText($Path, $script:PrizeUtf8) } catch { return $null }
    $ids = @{}
    foreach ($d in @($Calendar.list)) { foreach ($e in @($d.events)) { if ($e -and [string]$e.type -eq 'CET_REWARD' -and $e.item) { $p = Get-PantheonCalendarPrize -Path ([string]$e.item); foreach ($i in $p.id, $p.also) { if ($i) { $ids[$i] = $true } } } } }
    $held = @{ count = @{}; field = @{}; booster = @{} }
    $lists = @{}
    foreach ($n in 'MiscItems', 'Recipes', 'Consumables') { $lists[$n] = Get-PantheonCalendarSection -Text $text -Name $n }
    foreach ($id in $ids.Keys) {
        $sum = [long]0; $seen = $false
        foreach ($l in $lists.Values) {
            foreach ($m in [regex]::Matches($l, '\{[^{}]*"ItemType"\s*:\s*"' + [regex]::Escape($id) + '"[^{}]*\}')) {
                $c = [regex]::Match($m.Value, '"ItemCount"\s*:\s*(-?\d+)'); $seen = $true
                $sum += $(if ($c.Success) { [long]$c.Groups[1].Value } else { 1 })
            }
        }
        $kind = $(if ($id -match '^/Lotus/Types/(Items/MiscItems|Gameplay/NarmerSorties)/') { 'MiscItems' } elseif ($id -match '^/Lotus/Types/Recipes/') { 'Recipes' } else { '' })
        if ($seen -or ($kind -and $lists[$kind])) { $held.count[$id] = [Math]::Max([long]0, $sum) }
    }
    $fp = [regex]::Match($text, '"FusionPoints"\s*:\s*(\d+)'); if ($fp.Success) { $held.field['FusionPoints'] = [long]$fp.Groups[1].Value }
    foreach ($m in [regex]::Matches((Get-PantheonCalendarSection -Text $text -Name 'Boosters'), '\{[^{}]*\}')) {
        $t = [regex]::Match($m.Value, '"ItemType"\s*:\s*"([^"]+)"'); $x = [regex]::Match($m.Value, '"ExpiryDate"\s*:\s*(\d{9,11})\b')
        if ($t.Success -and $x.Success) { $held.booster[$t.Groups[1].Value] = [long]$x.Groups[1].Value * 1000 }
    }
    return $held
}

function Format-PantheonCalendarSpan {
    # "2d 5h", "5h", "12 min".
    param([long]$Ms)
    if ($Ms -ge 86400000) { return ('{0}d {1}h' -f [Math]::Floor($Ms / 86400000), [Math]::Floor(($Ms % 86400000) / 3600000)) }
    if ($Ms -ge 3600000) { return ('{0}h' -f [Math]::Floor($Ms / 3600000)) }
    return ('{0} min' -f [Math]::Max(1, [Math]::Floor($Ms / 60000)))
}

function Get-PantheonCalendarLabel {
    # The label over a prize: @{ main; sub; note }. Held: Read-PantheonCalendarHeld's ($null: no account copy); At: when
    # that copy is from (Unix ms).
    param([string]$Path, $Held, [long]$At, [long]$NowMs)
    $p = Get-PantheonCalendarPrize -Path $Path
    $num = { param($n) ([long]$n).ToString('N0', [Globalization.CultureInfo]::InvariantCulture) }
    $label = @{ main = ''; sub = $p.name; note = '' }
    if ($p.random) { $label.main = 'Not known until opened'; return $label }
    if (-not $Held) { $label.main = 'No account copy yet'; return $label }
    if ($p.booster) {
        $to = $(if ($Held.booster.ContainsKey($p.booster)) { [long]$Held.booster[$p.booster] } else { [long]0 })
        $label.main = $(if ($to -gt $NowMs) { 'Runs ' + (Format-PantheonCalendarSpan -Ms ($to - $NowMs)) + ' more' } else { 'None running' })
    } else {
        $n = $(if ($p.field) { $Held.field[$p.field] } else { $Held.count[$p.id] })
        $label.main = $(if ($null -eq $n) { 'Count not known' } else { 'You have ' + (& $num $n) })
        if ($p.also -and $null -ne $Held.count[$p.also]) { $label.note = '+ ' + (& $num $Held.count[$p.also]) + ' ' + $p.word }
    }
    # The account copy lags (a prize just claimed is not in it): one older than half an hour says so.
    if ($At -gt 0 -and $NowMs - $At -gt 1800000) { $label.note = (@($label.note, ('as of ' + (Format-PantheonCalendarSpan -Ms ($NowMs - $At)) + ' ago')) | Where-Object { $_ }) -join ', ' }
    return $label
}

function Get-PantheonCalendarLabels {
    # What the overlay draws (Box.Prizes): @{ list = @(@{ x (the prize's middle), y (its top), in the window's pixels;
    # k (pixels for each of the calendar's own); main; sub; note }) }, or $null. OffX: where the picture read begins in
    # the window.
    param($Calendar, $Reading, $Held, [long]$At, [long]$NowMs, [double]$OffX = 0)
    $two = @(Get-PantheonCalendarPrizesShown -Calendar $Calendar -Reading $Reading -NowMs $NowMs)
    if ($two.Count -ne 2) { return $null }
    $list = @(for ($i = 0; $i -lt 2; $i++) {
        $l = Get-PantheonCalendarLabel -Path $two[$i] -Held $Held -At $At -NowMs $NowMs
        $l.x = $OffX + $Reading.X + $Reading.Scale * ([Pantheon.CalendarScreen]::TileX[$i] + [Pantheon.CalendarScreen]::TileW / 2)
        $l.y = $Reading.Y + $Reading.Scale * [Pantheon.CalendarScreen]::TileY; $l.k = [double]$Reading.Scale
        $l
    })
    return @{ list = $list }
}

Export-ModuleMember -Function Get-PantheonCalendarPrize, Get-PantheonCalendarMonths, Get-PantheonCalendarPrizesShown, Read-PantheonCalendarHeld, Get-PantheonCalendarLabel, Get-PantheonCalendarLabels
