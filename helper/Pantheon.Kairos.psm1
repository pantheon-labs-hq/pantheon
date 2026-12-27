# Pantheon timing (Kairos). Windows PowerShell 5.1.
#
# Two things:
# 1. The world view: a small, checked copy of the parts of the cached world state that Kairos shows (Sortie, Archon
#    Hunt, The Circuit, Baro, Prime Resurgence, Darvo, boosters, Nightwave, invasions, alerts, the Cetus clock).
#    Nothing is passed through as it came: every text is matched against a pattern and every list is capped.
# 2. The checklist: %APPDATA%\Pantheon\kairos.json (or PANTHEON_CONFIG), written atomically with a .prev copy. It
#    holds when each task was last ticked, the user's own tasks and which tasks are hidden. Which tasks exist and
#    when they reset is worked out in the page (app/js/engine/kairos.js).
# 3. Phone alerts (opt-in, off until switched on): whether they are on, the ntfy topic to send to, and which
#    alerts were already sent (so each goes out once). The sending itself is in Pantheon.Helper.psm1.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:MaxCustomTasks = 60
$script:ItemPattern = '^/Lotus/[A-Za-z0-9_/]{1,200}$'
$script:IdPattern = '^[a-z0-9]{2,32}$'
$script:TopicPattern = '^[A-Za-z0-9_-]{8,64}$'
$script:KeyPattern = '^[A-Za-z0-9:_/.-]{3,300}$'
$script:SentKeepMs = 30L * 86400000

function Get-PantheonKairosProp {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [System.Collections.IDictionary]) { return $Object[$Name] }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function Get-PantheonKairosMs {
    # A world-state date ({ "$date": { "$numberLong": "..." } }) as unix milliseconds; 0 when it is not one.
    param($Date)
    $v = 0L
    $inner = Get-PantheonKairosProp $Date '$date'
    $long = Get-PantheonKairosProp $inner '$numberLong'
    if ($null -ne $long) { [void][long]::TryParse([string]$long, [ref]$v) }
    if ($v -lt 0 -or $v -gt 99999999999999) { return 0L }
    return $v
}

function Get-PantheonKairosOid {
    # The world-state entry's id ({ _id: { $oid: "24 hex" } }) in lower case; '' when it has none.
    param($Entry)
    $oid = Get-PantheonKairosProp (Get-PantheonKairosProp $Entry '_id') '$oid'
    if ($oid -is [string] -and $oid -match '^[0-9a-fA-F]{24}$') { return $oid.ToLowerInvariant() }
    return ''
}

function Get-PantheonKairosCode {
    # A code such as SORTIE_BOSS_ALAD, SolNode53 or CeramicDagger; '' when it is anything else.
    param($Value)
    if ($Value -is [string] -and $Value -match '^[A-Za-z0-9_]{1,60}$') { return $Value }
    return ''
}

function Get-PantheonKairosRewards {
    # The items of a reward ({ items: [ids], countedItems: [{ ItemType, ItemCount }] }) as @{ item; count } rows.
    param($Reward)
    $rows = @()
    foreach ($id in @(Get-PantheonKairosProp $Reward 'items')) {
        if ($id -is [string] -and $id -match $script:ItemPattern) { $rows += [ordered]@{ item = $id; count = 1 } }
    }
    foreach ($c in @(Get-PantheonKairosProp $Reward 'countedItems')) {
        $id = Get-PantheonKairosProp $c 'ItemType'
        if ($id -is [string] -and $id -match $script:ItemPattern) {
            $n = 1; [void][int]::TryParse([string](Get-PantheonKairosProp $c 'ItemCount'), [ref]$n)
            if ($n -lt 1 -or $n -gt 1000000) { $n = 1 }
            $rows += [ordered]@{ item = $id; count = $n }
        }
    }
    return @($rows | Select-Object -First 20)
}

function Get-PantheonWorldView {
    # Reads the cached world state at $Path and returns the view, or $null when there is no readable file.
    # -Text (2026-12-15): the world state's own text in place of a file. The background round works a fetched
    # world state out before the helper has kept it (Start-PantheonWorldJob in Pantheon.Helper). The text is read
    # as the kept file will be: the helper keeps it as UTF-8 and File.ReadAllText reads it back through a reader
    # that takes a byte order mark off and mends half a surrogate pair. A text with such a mark at its head cannot
    # be taken apart as it is and can once it was kept, so the text goes through the same bytes and the same kind
    # of reader here: the view of a fetched text is the view of the file kept from it, whatever the text is.
    param([string]$Path, [string]$Text)
    if ($Text) {
        try {
            $reader = New-Object System.IO.StreamReader((New-Object System.IO.MemoryStream(, $script:Utf8NoBom.GetBytes($Text))), $script:Utf8NoBom, $true)
            try { $ws = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
        } catch { return $null }
    } else {
        if (-not $Path -or -not (Test-Path -LiteralPath $Path)) { return $null }
        try { $ws = [System.IO.File]::ReadAllText($Path, $script:Utf8NoBom) | ConvertFrom-Json } catch { return $null }
    }
    if ($null -eq $ws) { return $null }
    $view = [ordered]@{}
    $time = 0L; [void][long]::TryParse([string](Get-PantheonKairosProp $ws 'Time'), [ref]$time)
    $view.time = $(if ($time -gt 0 -and $time -lt 99999999999) { $time * 1000 } else { 0L })

    $first = { param($name) $list = @(Get-PantheonKairosProp $ws $name | Where-Object { $_ }); if ($list.Count) { $list[0] } else { $null } }

    $s = & $first 'Sorties'
    if ($s) {
        $missions = @(@(Get-PantheonKairosProp $s 'Variants') | Where-Object { $_ } | Select-Object -First 6 | ForEach-Object {
            [ordered]@{ type = (Get-PantheonKairosCode (Get-PantheonKairosProp $_ 'missionType')); node = (Get-PantheonKairosCode (Get-PantheonKairosProp $_ 'node')); modifier = (Get-PantheonKairosCode (Get-PantheonKairosProp $_ 'modifierType')) } })
        $view.sortie = [ordered]@{ id = (Get-PantheonKairosOid $s); boss =(Get-PantheonKairosCode (Get-PantheonKairosProp $s 'Boss')); from = (Get-PantheonKairosMs (Get-PantheonKairosProp $s 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $s 'Expiry')); missions = @($missions) }
    }
    $a = & $first 'LiteSorties'
    if ($a) {
        $missions = @(@(Get-PantheonKairosProp $a 'Missions') | Where-Object { $_ } | Select-Object -First 6 | ForEach-Object {
            [ordered]@{ type = (Get-PantheonKairosCode (Get-PantheonKairosProp $_ 'missionType')); node = (Get-PantheonKairosCode (Get-PantheonKairosProp $_ 'node')) } })
        $view.archon = [ordered]@{ id = (Get-PantheonKairosOid $a); boss =(Get-PantheonKairosCode (Get-PantheonKairosProp $a 'Boss')); from = (Get-PantheonKairosMs (Get-PantheonKairosProp $a 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $a 'Expiry')); missions = @($missions) }
    }
    $c = & $first 'EndlessXpSchedule'
    if ($c) {
        $normal = @(); $hard = @()
        foreach ($cat in @(Get-PantheonKairosProp $c 'CategoryChoices')) {
            $names = @(@(Get-PantheonKairosProp $cat 'Choices') | ForEach-Object { Get-PantheonKairosCode $_ } | Where-Object { $_ } | Select-Object -First 12)
            $kind = [string](Get-PantheonKairosProp $cat 'Category')
            if ($kind -eq 'EXC_NORMAL') { $normal = $names } elseif ($kind -eq 'EXC_HARD') { $hard = $names }
        }
        $view.circuit = [ordered]@{ from = (Get-PantheonKairosMs (Get-PantheonKairosProp $c 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $c 'Expiry')); normal = @($normal); hard = @($hard) }
    }
    # (s58) The Descendia's week (Descents): each Infernum's mode (DT_*), its challenge and the arena's level name
    # (its file name only), for Kairos's Dark Refractory screen.
    $dc = & $first 'Descents'
    if ($dc) {
        $floors = @()
        foreach ($f in @(@(Get-PantheonKairosProp $dc 'Challenges') | Where-Object { $_ } | Select-Object -First 40)) {
            $n = 0; if (-not [int]::TryParse([string](Get-PantheonKairosProp $f 'Index'), [ref]$n) -or $n -lt 1 -or $n -gt 40) { continue }
            $level = [string](Get-PantheonKairosProp $f 'Level')
            $level = $(if ($level -match '/([A-Za-z0-9_]{1,60})\.level$') { $Matches[1] } else { '' })
            $floors += [ordered]@{ floor = $n; type = (Get-PantheonKairosCode (Get-PantheonKairosProp $f 'Type')); challenge = (Get-PantheonKairosCode (Get-PantheonKairosProp $f 'Challenge')); level = $level }
        }
        $view.descendia = [ordered]@{ from = (Get-PantheonKairosMs (Get-PantheonKairosProp $dc 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $dc 'Expiry')); floors = @($floors) }
    }
    # (s58) This week's Deep Archimedea (CT_LAB) and Temporal Archimedea (CT_HEX) from Conquests: each mission's
    # faction and mode, its deviation and risk variables at normal and elite, and the personal modifiers offered.
    $arch = @()
    foreach ($q in @(@(Get-PantheonKairosProp $ws 'Conquests') | Where-Object { $_ } | Select-Object -First 4)) {
        $ms = @()
        foreach ($m in @(@(Get-PantheonKairosProp $q 'Missions') | Where-Object { $_ } | Select-Object -First 6)) {
            $lv = [ordered]@{}
            foreach ($d in @(@(Get-PantheonKairosProp $m 'difficulties') | Where-Object { $_ } | Select-Object -First 4)) {
                $k = $(switch ([string](Get-PantheonKairosProp $d 'type')) { 'CD_NORMAL' { 'normal' } 'CD_HARD' { 'elite' } default { '' } })
                if (-not $k) { continue }
                $lv[$k] = [ordered]@{ deviation = (Get-PantheonKairosCode (Get-PantheonKairosProp $d 'deviation')); risks = @(@(Get-PantheonKairosProp $d 'risks') | ForEach-Object { Get-PantheonKairosCode $_ } | Where-Object { $_ } | Select-Object -First 6) }
            }
            $ms += [ordered]@{ faction = (Get-PantheonKairosCode (Get-PantheonKairosProp $m 'faction')); type = (Get-PantheonKairosCode (Get-PantheonKairosProp $m 'missionType')); normal = $lv['normal']; elite = $lv['elite'] }
        }
        $arch += [ordered]@{ kind = (Get-PantheonKairosCode (Get-PantheonKairosProp $q 'Type')); from = (Get-PantheonKairosMs (Get-PantheonKairosProp $q 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $q 'Expiry'))
            missions = @($ms); variables = @(@(Get-PantheonKairosProp $q 'Variables') | ForEach-Object { Get-PantheonKairosCode $_ } | Where-Object { $_ } | Select-Object -First 8) }
    }
    if ($arch.Count) { $view.archimedea = @($arch) }
    $t = & $first 'VoidTraders'
    if ($t) {
        $items = @(@(Get-PantheonKairosProp $t 'Manifest') | Where-Object { $_ } | ForEach-Object { Get-PantheonKairosProp $_ 'ItemType' } | Where-Object { $_ -is [string] -and $_ -match $script:ItemPattern } | Select-Object -First 400)
        $view.trader = [ordered]@{ node = ([string](Get-PantheonKairosProp $t 'Node') -replace '[^A-Za-z0-9_ ]', ''); from = (Get-PantheonKairosMs (Get-PantheonKairosProp $t 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $t 'Expiry')); items = @($items) }
    }
    $v = & $first 'PrimeVaultTraders'
    if ($v) {
        $items = @(@(Get-PantheonKairosProp $v 'Manifest') | Where-Object { $_ } | ForEach-Object { Get-PantheonKairosProp $_ 'ItemType' } | Where-Object { $_ -is [string] -and $_ -match $script:ItemPattern } | Select-Object -First 400)
        $view.vault = [ordered]@{ from = (Get-PantheonKairosMs (Get-PantheonKairosProp $v 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $v 'Expiry')); items = @($items) }
        # Plan 24 (Ebisu): Varzia's wares with their prices: what she always has (EvergreenManifest) and this
        # rotation's (Manifest). regal = paid in Regal Aya (PrimePrice), else in Aya (RegularPrice).
        $vaultWares = { param($list, [bool]$always)
            foreach ($m in @($list | Where-Object { $_ } | Select-Object -First 400)) {
                $item = Get-PantheonKairosProp $m 'ItemType'
                if ($item -isnot [string] -or $item -notmatch $script:ItemPattern) { continue }
                $prime = [string](Get-PantheonKairosProp $m 'PrimePrice'); $regular = [string](Get-PantheonKairosProp $m 'RegularPrice')
                $regal = ($prime -match '^\d{1,6}$')
                $price = $(if ($regal) { [int]$prime } elseif ($regular -match '^\d{1,6}$') { [int]$regular } else { 0 })
                [ordered]@{ item = $item; price = $price; regal = $regal; always = $always }
            } }
        $view.vault['wares'] = @(@(& $vaultWares (Get-PantheonKairosProp $v 'EvergreenManifest') $true) + @(& $vaultWares (Get-PantheonKairosProp $v 'Manifest') $false))
    }
    $d = & $first 'DailyDeals'
    if ($d) {
        $item = Get-PantheonKairosProp $d 'StoreItem'
        if ($item -is [string] -and $item -match $script:ItemPattern) {
            $num = { param($name, $max) $n = 0; [void][int]::TryParse([string](Get-PantheonKairosProp $d $name), [ref]$n); if ($n -lt 0 -or $n -gt $max) { 0 } else { $n } }
            $view.deal = [ordered]@{ item = $item; to = (Get-PantheonKairosMs (Get-PantheonKairosProp $d 'Expiry')); discount = (& $num 'Discount' 100); price = (& $num 'SalePrice' 1000000); total = (& $num 'AmountTotal' 1000000); sold = (& $num 'AmountSold' 1000000) }
        }
    }
    $boosters = @()
    foreach ($g in @(Get-PantheonKairosProp $ws 'GlobalUpgrades' | Where-Object { $_ } | Select-Object -First 10)) {
        $type = Get-PantheonKairosCode (Get-PantheonKairosProp $g 'UpgradeType')
        if (-not $type) { continue }
        $value = 0.0; [void][double]::TryParse([string](Get-PantheonKairosProp $g 'Value'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$value)
        if ($value -lt 0 -or $value -gt 1000) { $value = 0.0 }
        $boosters += [ordered]@{ type = $type; value = $value; from = (Get-PantheonKairosMs (Get-PantheonKairosProp $g 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $g 'ExpiryDate')) }
    }
    $view.boosters = @($boosters)
    $season = Get-PantheonKairosProp $ws 'SeasonInfo'
    if ($season) {
        $n = 0; [void][int]::TryParse([string](Get-PantheonKairosProp $season 'Season'), [ref]$n); if ($n -lt 0 -or $n -gt 10000) { $n = 0 }
        # The season's standing tag and its running acts (R147): Pantheon ticks Nightwave in the checklist from the
        # acts the inventory lists as done, matched by these ids.
        $tag = [string](Get-PantheonKairosProp $season 'AffiliationTag'); if ($tag -notmatch '^[A-Za-z0-9_]{1,80}$') { $tag = '' }
        $acts = @()
        foreach ($c in @(Get-PantheonKairosProp $season 'ActiveChallenges' | Where-Object { $_ } | Select-Object -First 40)) {
            $path = [string](Get-PantheonKairosProp $c 'Challenge')
            if ($path -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { continue }
            $cid = Get-PantheonKairosProp $c '_id'; $cid = $(if ($cid) { [string](Get-PantheonKairosProp $cid '$oid') } else { '' })
            $acts += [ordered]@{ id = $(if ($cid -match '^[0-9a-fA-F]{24}$') { $cid.ToLowerInvariant() } else { '' }); path = $path
                daily = ((Get-PantheonKairosProp $c 'Daily') -eq $true)
                from = (Get-PantheonKairosMs (Get-PantheonKairosProp $c 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $c 'Expiry')) }
        }
        $view.nightwave = [ordered]@{ season = $n; tag = $tag; to = (Get-PantheonKairosMs (Get-PantheonKairosProp $season 'Expiry')); acts = @($acts) }
    }
    $cal = & $first 'KnownCalendarSeasons'
    if ($cal) {
        # s39: the season's start, its kind (CST_WINTER...) and how many days it has, for the checklist's season row.
        $days = @(@(Get-PantheonKairosProp $cal 'Days') | Where-Object { $_ }).Count
        # (s57) Each day's events for the calendar page: { day: the day of the year 1999 (185 = July 4), events:
        # [{ type: CET_CHALLENGE | CET_REWARD | CET_UPGRADE, item: the challenge, reward or Hex Override's path }] };
        # a day with no events is a Hex member's birthday.
        $list = @()
        foreach ($d in @(@(Get-PantheonKairosProp $cal 'Days') | Where-Object { $_ } | Select-Object -First 60)) {
            $n = 0; if (-not [int]::TryParse([string](Get-PantheonKairosProp $d 'day'), [ref]$n) -or $n -lt 1 -or $n -gt 366) { continue }
            $events = @()
            foreach ($e in @(@(Get-PantheonKairosProp $d 'events') | Where-Object { $_ } | Select-Object -First 6)) {
                $type = Get-PantheonKairosCode (Get-PantheonKairosProp $e 'type')
                if ($type -notmatch '^CET_[A-Z_]{2,30}$') { continue }
                $item = ''
                foreach ($k in 'challenge', 'reward', 'upgrade', 'dialogueName') { $v = Get-PantheonKairosProp $e $k; if ($v -is [string] -and $v -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') { $item = $v; break } }
                $events += [ordered]@{ type = $type; item = $item }
            }
            $list += [ordered]@{ day = $n; events = @($events) }
        }
        $year = 0; [void][int]::TryParse([string](Get-PantheonKairosProp $cal 'YearIteration'), [ref]$year)
        $view.calendar = [ordered]@{ from = (Get-PantheonKairosMs (Get-PantheonKairosProp $cal 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $cal 'Expiry'))
            season = (Get-PantheonKairosCode (Get-PantheonKairosProp $cal 'Season')); days = $(if ($days -le 400) { $days } else { 0 }); year = $year; list = @($list) }
    }

    # Invasions still running (rewards for the alerts), with their progress: Count runs from -Goal (the defenders
    # have won) to +Goal (the attackers have won). Ended ones only by id and node, so the page can tell that an
    # invasion fought in was decided (its reward then comes by inbox).
    $invasions = @()
    $ended = @()
    foreach ($inv in @(Get-PantheonKairosProp $ws 'Invasions' | Where-Object { $_ } | Select-Object -First 200)) {
        $oid = Get-PantheonKairosProp (Get-PantheonKairosProp $inv '_id') '$oid'
        $iid = $(if ($oid -is [string] -and $oid -match '^[0-9a-fA-F]{24}$') { $oid.ToLowerInvariant() } else { '' })
        if ((Get-PantheonKairosProp $inv 'Completed') -eq $true) {
            if ($iid -and $ended.Count -lt 60) { $ended += [ordered]@{ id = $iid; node = (Get-PantheonKairosCode (Get-PantheonKairosProp $inv 'Node')) } }
            continue
        }
        if ($invasions.Count -ge 40) { continue }
        $att = @(Get-PantheonKairosRewards (Get-PantheonKairosProp $inv 'AttackerReward'))
        $def = @(Get-PantheonKairosRewards (Get-PantheonKairosProp $inv 'DefenderReward'))
        $count = 0L; [void][long]::TryParse([string](Get-PantheonKairosProp $inv 'Count'), [ref]$count)
        $goal = 0L; [void][long]::TryParse([string](Get-PantheonKairosProp $inv 'Goal'), [ref]$goal)
        if ($goal -lt 0 -or $goal -gt 100000000) { $goal = 0L }
        if ([Math]::Abs($count) -gt 100000000) { $count = 0L }
        $invasions += [ordered]@{ id = $iid; node = (Get-PantheonKairosCode (Get-PantheonKairosProp $inv 'Node')); rewards = @($att + $def)
            attacker = (Get-PantheonKairosCode (Get-PantheonKairosProp $inv 'Faction')); defender = (Get-PantheonKairosCode (Get-PantheonKairosProp $inv 'DefenderFaction'))
            attackerRewards = @($att); defenderRewards = @($def); count = $count; goal = $goal
            from = (Get-PantheonKairosMs (Get-PantheonKairosProp $inv 'Activation')) }
    }
    $view.invasions = @($invasions)
    $view.invasionsEnded = @($ended)
    # Events and operations (the world state's Goals): community progress (Count of Goal, or HealthPct), the
    # milestones (InterimGoals with their rewards), the final reward, the dates. Codes only; names come from the
    # page (the tag) since the description is a language key.
    $goals = @()
    foreach ($g in @(Get-PantheonKairosProp $ws 'Goals' | Where-Object { $_ } | Select-Object -First 20)) {
        $oid = Get-PantheonKairosProp (Get-PantheonKairosProp $g '_id') '$oid'
        $num = { param($v, [double]$max) $d = 0.0; if ($null -ne $v -and [double]::TryParse([string]$v, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$d) -and $d -ge 0 -and $d -le $max) { $d } else { $null } }
        $desc = Get-PantheonKairosProp $g 'Desc'
        $interim = @(@(Get-PantheonKairosProp $g 'InterimGoals') | ForEach-Object { & $num $_ 1000000000 } | Where-Object { $null -ne $_ } | Select-Object -First 20)
        $interimRewards = @(@(Get-PantheonKairosProp $g 'InterimRewards') | Select-Object -First 20 | ForEach-Object { ,@(Get-PantheonKairosRewards $_) })
        $goals += [ordered]@{ id = $(if ($oid -is [string] -and $oid -match '^[0-9a-fA-F]{24}$') { $oid.ToLowerInvariant() } else { '' })
            tag = (Get-PantheonKairosCode (Get-PantheonKairosProp $g 'Tag'))
            desc = $(if ($desc -is [string] -and $desc -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') { ($desc -split '/')[-1] } else { '' })
            node = (Get-PantheonKairosCode (Get-PantheonKairosProp $g 'Node')); faction = (Get-PantheonKairosCode (Get-PantheonKairosProp $g 'Faction'))
            from = (Get-PantheonKairosMs (Get-PantheonKairosProp $g 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $g 'Expiry'))
            count = (& $num (Get-PantheonKairosProp $g 'Count') 1000000000); goal = (& $num (Get-PantheonKairosProp $g 'Goal') 1000000000)
            healthPct = (& $num (Get-PantheonKairosProp $g 'HealthPct') 1)
            personal = ((Get-PantheonKairosProp $g 'Personal') -eq $true); clan = ((Get-PantheonKairosProp $g 'ClanGoal') -ne $null)
            interimGoals = @($interim); interimRewards = @($interimRewards)
            rewards = @(Get-PantheonKairosRewards (Get-PantheonKairosProp $g 'Reward')) }
    }
    $view.goals = @($goals)
    # Construction (Fomorian, Razorback): percent built, in DE's order.
    $view.projects = @(@(Get-PantheonKairosProp $ws 'ProjectPct') | Select-Object -First 3 | ForEach-Object { $d = 0.0; if ([double]::TryParse([string]$_, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$d) -and $d -ge 0 -and $d -le 1000) { $d } else { 0.0 } })
    $alerts = @()
    foreach ($al in @(Get-PantheonKairosProp $ws 'Alerts' | Where-Object { $_ } | Select-Object -First 40)) {
        $info = Get-PantheonKairosProp $al 'MissionInfo'
        $alerts += [ordered]@{ node = (Get-PantheonKairosCode (Get-PantheonKairosProp $info 'location')); type = (Get-PantheonKairosCode (Get-PantheonKairosProp $info 'missionType'))
            from = (Get-PantheonKairosMs (Get-PantheonKairosProp $al 'Activation'))
            to = (Get-PantheonKairosMs (Get-PantheonKairosProp $al 'Expiry')); rewards = @(Get-PantheonKairosRewards (Get-PantheonKairosProp $info 'missionReward')) }
        # (wave F [31]) The alert's own enemy levels (MissionInfo minEnemyLevel / maxEnemyLevel, seen in DE's world state
        # 2026-12-18) and a Nightmare alert's mark (MissionInfo nightmare: true; not seen live, the wiki says such alerts
        # still occur). Only small whole numbers and a true flag are kept.
        $lo = 0; $hi = 0
        [void][int]::TryParse([string](Get-PantheonKairosProp $info 'minEnemyLevel'), [ref]$lo); [void][int]::TryParse([string](Get-PantheonKairosProp $info 'maxEnemyLevel'), [ref]$hi)
        if ($lo -gt 0 -and $hi -ge $lo -and $hi -le 9999) { $alerts[-1].levels = @($lo, $hi) }
        if ((Get-PantheonKairosProp $info 'nightmare') -eq $true) { $alerts[-1].nightmare = $true }
    }
    $view.alerts = @($alerts)
    # The Cetus bounties expire where a night ends: the anchor of the Plains and Cambion Drift clocks.
    # The Zariman bounties expire where the side holding the Zariman changes.
    $view.cetusTo = 0L
    $view.zarimanTo = 0L
    foreach ($m in @(Get-PantheonKairosProp $ws 'SyndicateMissions' | Where-Object { $_ })) {
        $tag = [string](Get-PantheonKairosProp $m 'Tag')
        if ($tag -eq 'CetusSyndicate') { $view.cetusTo = (Get-PantheonKairosMs (Get-PantheonKairosProp $m 'Expiry')) }
        elseif ($tag -eq 'ZarimanSyndicate') { $view.zarimanTo = (Get-PantheonKairosMs (Get-PantheonKairosProp $m 'Expiry')) }
    }
    # s47: the syndicates' own missions (the header's Syndicate tab): each syndicate's tag, when its set ends and
    # the nodes it names. Entries with no nodes (the open-world bounty boards) are left out.
    $syndicates = @()
    foreach ($m in @(Get-PantheonKairosProp $ws 'SyndicateMissions' | Where-Object { $_ } | Select-Object -First 60)) {
        $tag = [string](Get-PantheonKairosProp $m 'Tag'); if ($tag -notmatch '^[A-Za-z0-9_]{1,80}$') { continue }
        $nodes = @(@(Get-PantheonKairosProp $m 'Nodes') | ForEach-Object { Get-PantheonKairosCode $_ } | Where-Object { $_ } | Select-Object -First 12)
        if (-not $nodes.Count -or $syndicates.Count -ge 20) { continue }
        $syndicates += [ordered]@{ tag = $tag; from = (Get-PantheonKairosMs (Get-PantheonKairosProp $m 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $m 'Expiry')); nodes = @($nodes) }
    }
    $view.syndicates = @($syndicates)
    # Void fissures by tier (how many are open), for the page's summary line; and each one (s47, the header's
    # Fissures tab): its tier, whether it is a Steel Path one, its node, its mission type and when it closes.
    $fissures = [ordered]@{}
    $fissureList = @()
    foreach ($f in @(Get-PantheonKairosProp $ws 'ActiveMissions' | Where-Object { $_ } | Select-Object -First 200)) {
        $tier = Get-PantheonKairosCode (Get-PantheonKairosProp $f 'Modifier')
        if ($tier -notmatch '^VoidT[0-9]{1,2}$') { continue }
        $hard = ((Get-PantheonKairosProp $f 'Hard') -eq $true)
        $key = $tier + $(if ($hard) { 'Hard' } else { '' })
        if ($fissures.Contains($key)) { $fissures[$key] = [int]$fissures[$key] + 1 } else { $fissures[$key] = 1 }
        $fissureList += [ordered]@{ tier = $tier; hard = $hard; node = (Get-PantheonKairosCode (Get-PantheonKairosProp $f 'Node')); type = (Get-PantheonKairosCode (Get-PantheonKairosProp $f 'MissionType'))
            from = (Get-PantheonKairosMs (Get-PantheonKairosProp $f 'Activation')); to = (Get-PantheonKairosMs (Get-PantheonKairosProp $f 'Expiry')) }
    }
    $view.fissures = $fissures
    $view.fissureList = @($fissureList)
    return $view
}

# ---------- The checklist ----------

function Get-PantheonKairosPath {
    param($Settings)
    return (Join-Path $Settings.ConfigRoot 'kairos.json')
}

function ConvertTo-PantheonKairosTask {
    # One of the user's own tasks, checked: @{ id; name; period }, or $null.
    param($Value)
    $id = [string](Get-PantheonKairosProp $Value 'id')
    $name = Get-PantheonKairosProp $Value 'name'
    $period = [string](Get-PantheonKairosProp $Value 'period')
    if ($id -notmatch '^own[a-z0-9]{6,28}$') { return $null }
    if ($name -isnot [string]) { return $null }
    $name = ($name -replace '[\x00-\x1f]', ' ').Trim()
    if ($name.Length -lt 1 -or $name.Length -gt 80) { return $null }
    if ($period -ne 'day' -and $period -ne 'week') { return $null }
    return [ordered]@{ id = $id; name = $name; period = $period }
}

function Get-PantheonKairos {
    # The checklist's stored part: @{ done = @{ id = ms }; custom = @(tasks); hidden = @(ids) }.
    # A damaged file falls back to its .prev copy, then to an empty checklist.
    param($Settings)
    $path = Get-PantheonKairosPath -Settings $Settings
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        try {
            $data = [System.IO.File]::ReadAllText($candidate, $script:Utf8NoBom) | ConvertFrom-Json
            $done = [ordered]@{}
            $stored = Get-PantheonKairosProp $data 'done'
            if ($stored) {
                foreach ($p in @($stored.PSObject.Properties | Select-Object -First 200)) {
                    $ms = 0L
                    if ($p.Name -match $script:IdPattern -and [long]::TryParse([string]$p.Value, [ref]$ms) -and $ms -gt 0 -and $ms -lt 99999999999999) { $done[$p.Name] = $ms }
                }
            }
            $custom = @()
            foreach ($t in @(Get-PantheonKairosProp $data 'custom')) { $clean = ConvertTo-PantheonKairosTask -Value $t; if ($clean) { $custom += $clean } }
            $hidden = @(@(Get-PantheonKairosProp $data 'hidden') | Where-Object { $_ -is [string] -and $_ -match $script:IdPattern } | Select-Object -Unique -First 200)
            $phone = [ordered]@{ on = $false; topic = ''; shops = $false; foundry = $false }
            $storedPhone = Get-PantheonKairosProp $data 'phone'
            $topic = Get-PantheonKairosProp $storedPhone 'topic'
            if ($topic -is [string] -and $topic -match $script:TopicPattern) { $phone.topic = $topic; $phone.on = ((Get-PantheonKairosProp $storedPhone 'on') -eq $true) }
            # (s57) rotating shops' stock as phone alerts too: opt-in, off unless switched on
            $phone.shops = ((Get-PantheonKairosProp $storedPhone 'shops') -eq $true)
            # (s57) Foundry items ready to claim as phone alerts too: opt-in, off unless switched on
            $phone.foundry = ((Get-PantheonKairosProp $storedPhone 'foundry') -eq $true)
            $sent = [ordered]@{}
            $storedSent = Get-PantheonKairosProp $data 'sent'
            if ($storedSent) {
                foreach ($p in @($storedSent.PSObject.Properties | Select-Object -First 500)) {
                    $ms = 0L
                    if ($p.Name -match $script:KeyPattern -and [long]::TryParse([string]$p.Value, [ref]$ms) -and $ms -gt 0 -and $ms -lt 99999999999999) { $sent[$p.Name] = $ms }
                }
            }
            return [ordered]@{ done = $done; custom = @($custom | Select-Object -First $script:MaxCustomTasks); hidden = @($hidden); phone = $phone; sent = $sent }
        } catch { continue }
    }
    return [ordered]@{ done = [ordered]@{}; custom = @(); hidden = @(); phone = [ordered]@{ on = $false; topic = ''; shops = $false; foundry = $false }; sent = [ordered]@{} }
}

function Save-PantheonKairos {
    param($Settings, $State)
    $path = Get-PantheonKairosPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; done = $State.done; custom = @($State.custom); hidden = @($State.hidden); phone = $State.phone; sent = $State.sent }) -Depth 4
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $json, $script:Utf8NoBom)
    Move-PantheonFileOver -From $tmp -To $path -Prev ($path + '.prev')
}

function Set-PantheonKairosTick {
    # Ticks a task (done at $NowMs) or clears its tick. Returns @{ ok; state | error }.
    param($Settings, [string]$Id, $Done, [long]$NowMs)
    if ($Id -notmatch $script:IdPattern) { return [ordered]@{ ok = $false; error = 'Bad task id' } }
    if ($Done -isnot [bool]) { return [ordered]@{ ok = $false; error = 'Done is true or false' } }
    $state = Get-PantheonKairos -Settings $Settings
    if ($Done) { $state.done[$Id] = $NowMs } elseif ($state.done.Contains($Id)) { $state.done.Remove($Id) }
    Save-PantheonKairos -Settings $Settings -State $state
    return [ordered]@{ ok = $true; state = $state }
}

function Save-PantheonKairosTask {
    # Adds one of the user's own tasks, or renames it. Returns @{ ok; state | error }.
    param($Settings, $Value)
    $clean = ConvertTo-PantheonKairosTask -Value $Value
    if (-not $clean) { return [ordered]@{ ok = $false; error = 'A task needs an id, a name of 1 to 80 characters and a period of day or week' } }
    $state = Get-PantheonKairos -Settings $Settings
    $rest = @($state.custom | Where-Object { $_.id -ne $clean.id })
    if ($rest.Count -ge $script:MaxCustomTasks) { return [ordered]@{ ok = $false; error = "At most $($script:MaxCustomTasks) tasks of your own" } }
    $state.custom = @($rest) + @($clean)
    Save-PantheonKairos -Settings $Settings -State $state
    return [ordered]@{ ok = $true; state = $state }
}

function Remove-PantheonKairosTask {
    # Removes one of the user's own tasks, with its tick. Returns the new state, or $null when there is none such.
    param($Settings, [string]$Id)
    $state = Get-PantheonKairos -Settings $Settings
    $rest = @($state.custom | Where-Object { $_.id -ne $Id })
    if ($rest.Count -eq @($state.custom).Count) { return $null }
    $state.custom = @($rest)
    if ($state.done.Contains($Id)) { $state.done.Remove($Id) }
    $state.hidden = @($state.hidden | Where-Object { $_ -ne $Id })
    Save-PantheonKairos -Settings $Settings -State $state
    return $state
}

function Set-PantheonKairosHidden {
    # Hides a task from the checklist or shows it again. Returns @{ ok; state | error }.
    param($Settings, [string]$Id, $Hidden)
    if ($Id -notmatch $script:IdPattern) { return [ordered]@{ ok = $false; error = 'Bad task id' } }
    if ($Hidden -isnot [bool]) { return [ordered]@{ ok = $false; error = 'Hidden is true or false' } }
    $state = Get-PantheonKairos -Settings $Settings
    $rest = @($state.hidden | Where-Object { $_ -ne $Id })
    if ($Hidden) { if ($rest.Count -ge 200) { return [ordered]@{ ok = $false; error = 'Too many hidden tasks' } }; $rest = @($rest) + @($Id) }
    $state.hidden = @($rest)
    Save-PantheonKairos -Settings $Settings -State $state
    return [ordered]@{ ok = $true; state = $state }
}

function Set-PantheonKairosPhone {
    # Switches phone alerts on or off and sets the ntfy topic; Shops (true, false, or $null to keep it): the rotating
    # shops' alerts too (s57, opt-in); Foundry the same way: items ready to claim in the Foundry (s57, opt-in).
    # Returns @{ ok; state | error }.
    param($Settings, $On, $Topic, $Shops = $null, $Foundry = $null)
    if ($On -isnot [bool]) { return [ordered]@{ ok = $false; error = 'On is true or false' } }
    if ($null -ne $Shops -and $Shops -isnot [bool]) { return [ordered]@{ ok = $false; error = 'Shops is true or false' } }
    if ($null -ne $Foundry -and $Foundry -isnot [bool]) { return [ordered]@{ ok = $false; error = 'Foundry is true or false' } }
    if ($null -eq $Topic) { $Topic = '' }
    if ($Topic -isnot [string]) { return [ordered]@{ ok = $false; error = 'The topic is text' } }
    $Topic = $Topic.Trim()
    if ($Topic -ne '' -and $Topic -notmatch $script:TopicPattern) { return [ordered]@{ ok = $false; error = 'A topic is 8 to 64 letters, digits, - or _' } }
    if ($On -and $Topic -eq '') { return [ordered]@{ ok = $false; error = 'Give a topic before switching phone alerts on' } }
    $state = Get-PantheonKairos -Settings $Settings
    $keepShops = $(if ($null -eq $Shops) { [bool]$state.phone.shops } else { [bool]$Shops })
    $keepFoundry = $(if ($null -eq $Foundry) { [bool]$state.phone.foundry } else { [bool]$Foundry })
    $state.phone = [ordered]@{ on = [bool]$On; topic = $Topic; shops = $keepShops; foundry = $keepFoundry }
    Save-PantheonKairos -Settings $Settings -State $state
    return [ordered]@{ ok = $true; state = $state }
}

function Test-PantheonKairosAlertKey {
    param($Key)
    return ($Key -is [string] -and $Key -match $script:KeyPattern)
}

function Test-PantheonKairosSent {
    # Whether an alert with this key went out already (within the last 30 days).
    param($Settings, [string]$Key, [long]$NowMs)
    $state = Get-PantheonKairos -Settings $Settings
    return ($state.sent.Contains($Key) -and ($NowMs - [long]$state.sent[$Key]) -lt $script:SentKeepMs)
}

function Add-PantheonKairosSent {
    # Remembers that an alert went out; forgets those older than 30 days and all but the newest 300.
    param($Settings, [string]$Key, [long]$NowMs)
    $state = Get-PantheonKairos -Settings $Settings
    $state.sent[$Key] = $NowMs
    $keep = [ordered]@{}
    foreach ($e in @($state.sent.GetEnumerator() | Where-Object { ($NowMs - [long]$_.Value) -lt $script:SentKeepMs } | Sort-Object -Property Value -Descending | Select-Object -First 300)) { $keep[$e.Key] = [long]$e.Value }
    $state.sent = $keep
    Save-PantheonKairos -Settings $Settings -State $state
}

Export-ModuleMember -Function Get-PantheonWorldView, Get-PantheonKairos, Set-PantheonKairosTick, Save-PantheonKairosTask, Remove-PantheonKairosTask, Set-PantheonKairosHidden, Set-PantheonKairosPhone, Test-PantheonKairosAlertKey, Test-PantheonKairosSent, Add-PantheonKairosSent
