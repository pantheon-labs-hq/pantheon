# Pantheon account snapshot (Hermes + Muninn + Norns): imports a player's inventory, keeps only the
# fields Pantheon uses, and records what changed between imports.
#
# Reads: AlecaFrame's inventory cache (%LOCALAPPDATA%\AlecaFrame\lastData.dat, or PANTHEON_ALECA_FILE),
# read only and never changed; or an inventory JSON the player imports. Sends nothing anywhere.
# Writes: %LOCALAPPDATA%\Pantheon\accounts\<accountKey>\ (inventory.json trimmed to the allow-list,
# meta.json, summary.json, history\<unix ms>.json) and accounts.json. The account key is a SHA-256 of
# the account's creation time, so no account id or name is written in folder names.
# Refuses: files that don't decrypt or parse, inventories without the expected lists, and imports
# where most resources vanish at once (a bad read must never wipe the snapshot).
#
# AlecaFrame's cache is AES-128-CBC with a fixed key and IV; the values below are the ones published
# in the open-source WFHelper project (MIT), services/alecaFrameInventory.ts. Credit: AlecaFrame, WFHelper.

Set-StrictMode -Version 2.0

$script:AccUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:AlecaKey = [byte[]](76, 69, 79, 45, 65, 76, 69, 67, 9, 69, 79, 45, 65, 76, 69, 67)
$script:AlecaIv = [byte[]](49, 50, 70, 71, 66, 51, 54, 45, 76, 69, 51, 45, 113, 61, 57, 0)
$script:MaxInventoryBytes = 64MB

# Only these inventory fields are kept (everything else, e.g. clan, mailbox, settings, cosmetics, is dropped).
$script:KeptFields = @(
    'PlayerLevel', 'RegularCredits', 'PremiumCredits', 'PremiumCreditsFree', 'FusionPoints', 'PrimeTokens',
    'Suits', 'LongGuns', 'Pistols', 'Melee', 'SpaceSuits', 'SpaceGuns', 'SpaceMelee', 'MechSuits',
    'Sentinels', 'SentinelWeapons', 'KubrowPets', 'MoaPets', 'OperatorAmps', 'Motorcycles', 'Hoverboards', 'DrifterMelee',
    'Upgrades', 'RawUpgrades', 'MiscItems', 'Recipes', 'PendingRecipes', 'Consumables', 'LevelKeys', 'QuestKeys',
    'XPInfo', 'Missions', 'Affiliations', 'DailyFocus', 'FocusAbility', 'FocusXP', 'FocusUpgrades', 'PlayerSkills',
    'InfestedFoundry', 'EvolutionProgress', 'SpecialItems', 'LastInventorySync', 'CrewShipWeapons', 'Horses',
    'LoadOutPresets', 'CurrentLoadOutIds',   # P2: the saved loadouts and which one is active (Lachesis)
    'DataKnives',   # plan 28 step 2 (s52): the Parazon and its mod configs, for the loadout screen
    # (s54) The Tektolyst Artifacts with their mod configs, which config each Focus school uses, and whether the
    # Drifter's loadouts are the ones in use. The Operator's and Drifter's own loadouts are kept trimmed to their
    # arcanes (see Get-PantheonOperatorLoadouts): their looks and colours are left behind.
    'Antiques', 'FocusLoadouts', 'UseAdultOperatorLoadout',
    'FusionTreasures',   # (s57) Ayatan sculptures and stars, with the sockets filled: the Endo they sell for (Seshat)
    'SeasonChallengeHistory', 'ChallengeProgress',   # R147: Nightwave acts done and progress on them
    'RandomModBin',   # (s57) the Riven slots bought or given ({ Extra }): the Mods screen's RIVEN CAPACITY
    'ActiveAvatarImageType',   # (s57) the glyph the player shows (a game id): Pantheon's home page shows it
    'Boosters',   # (s57) the player's own boosters and Relay blessings: { ItemType, ExpiryDate (unix seconds) }, one per kind
    'CrewShips', 'CrewShipWeaponSkins',   # s31: the Railjack's fitted parts and the repaired ones' rolls (reactor battle stats)
    # s39 (plan 21): what the game shows done for the Kairos checklist. Sortie and Archon Hunt missions and rewards
    # (by the world state's ids), The Circuit and The Descendia (this week's progress), dated weekly and daily
    # missions (Steel Path incursions, Maroo, Clem), weekly shop purchases, the 1999 calendar, the daily limits
    # left (valid until NextRefill), Simaris' daily target, and whether the Archimedeas are unlocked.
    'CompletedSorties', 'LastSortieReward', 'LastLiteSortieReward', 'EndlessXP', 'DescentRewards',
    'PeriodicMissionCompletions', 'RecentVendorPurchases', 'CalendarProgress', 'NextRefill',
    'DailyAffiliation', 'DailyAffiliationPvp', 'DailyAffiliationLibrary', 'DailyAffiliationCetus', 'DailyAffiliationQuills',
    'DailyAffiliationSolaris', 'DailyAffiliationVentkids', 'DailyAffiliationVox', 'DailyAffiliationEntrati',
    'DailyAffiliationNecraloid', 'DailyAffiliationZariman', 'DailyAffiliationKahl', 'DailyAffiliationCavia', 'DailyAffiliationHex',
    'DailyAffiliationTaufornax', 'DailyAffiliationGlaive',   # (s59) Tau's Fornax Alliance and Cleaving Glaive, seen in AlecaFrame's copy 2026-12-10
    'LibraryAvailableDailyTaskInfo', 'EntratiLabConquestUnlocked', 'EchoesHexConquestUnlocked',
    # (s58, plan 39 B) Trades left today (Seshat, Ebisu), the pledged syndicate (Ebisu) and the slot bins: free
    # slots (Slots) and slots bought (Extra) per kind (Muninn; Ganesha warns when a goal needs a slot that is not free).
    'TradesRemaining', 'SupportedSyndicate',
    'SuitBin', 'WeaponBin', 'SentinelBin', 'SpaceSuitBin', 'SpaceWeaponBin', 'MechBin', 'OperatorAmpBin',
    'CrewShipSalvageBin', 'CrewMemberBin', 'PveBonusLoadoutBin',
    # (s58, plan 39 C) Adversaries for Lachesis' history (the Codex's Adversaries list): each Lich, Sister and Coda met
    # (progenitor, birthplace, rank, vanquished or converted, traded; previous owners and encounters are only counts,
    # no names), the Requiem relics held, the death marks on the player and the weapons left on abandoned adversaries.
    'NemesisHistory', 'KuvaKeys', 'DeathMarks', 'NemesisAbandonedRewards',
    # (s58, plan 39 C) Lugh's progress lines: collectible series scanned (CollectibleType, Count, ReqScans), Simaris'
    # research targets, the bounties done (CompletedJobs, CompletedJobChains), the faction scores and Handler points [?].
    'CollectibleSeries', 'LibraryPersonalProgress', 'CompletedJobs', 'CompletedJobChains', 'FactionScores', 'HandlerPoints',
    # (s58, plan 39 D) The market wishlist (store paths, offered as goals in Ganesha), the Railjack crew (role, skills
    # spent per kind), Duviri's run count, and the Specters' loadouts.
    'Wishlist', 'CrewMembers', 'DuviriInfo', 'SpectreLoadouts')

# Gear lists whose items carry XP; their per-item XP goes into the summary as xp|<item id> (P2).
$script:XpLists = @('Suits', 'LongGuns', 'Pistols', 'Melee', 'SpecialItems', 'SpaceSuits', 'SpaceGuns', 'SpaceMelee', 'MechSuits',
    'Sentinels', 'SentinelWeapons', 'KubrowPets', 'MoaPets', 'OperatorAmps', 'Motorcycles', 'Hoverboards', 'DrifterMelee', 'Horses')

# CurrentLoadOutIds is a list in the order of the LoadOutPresets categories (checked on the owner's file,
# 2026-11-23: [0] NORMAL = the active "14. NOVA" preset whose frame matched the last mission's, [1] SENTINEL,
# [2] ARCHWING, [7] DATAKNIFE). Preset slots: s frame, p secondary, l primary, m melee, h arch-gun, a exalted.
$script:LoadOutOrder = @('NORMAL', 'SENTINEL', 'ARCHWING', 'NORMAL_PVP', 'LUNARO', 'OPERATOR', 'GEAR', 'DATAKNIFE', 'KDRIVE', 'MECH', 'OPERATOR_ADULT')
# (2026-12-19, normalise Addition A) b and c: a second and third exalted weapon, as engine/account.js's PRESET_SLOTS reads them.
$script:PresetSlots = [ordered]@{ s = 'frame'; l = 'primary'; p = 'secondary'; m = 'melee'; h = 'archgun'; a = 'exalted'; b = 'exalted2'; c = 'exalted3' }

function Test-PantheonKey {
    # Whether a dictionary (JavaScriptSerializer's Dictionary, a hashtable or an ordered one) has a key.
    # (0.1.89, the import's garbage) The same answer as @($Dict.Keys) -contains $Key (a key of any case), without
    # copying every key into a new array on each call: an import asked it three times for each of ~1,000 items.
    param($Dict, [string]$Key)
    if (-not ($Dict -is [System.Collections.IDictionary])) { return $false }
    if ($Dict -is [System.Collections.Specialized.OrderedDictionary]) { if ($Dict.Contains($Key)) { return $true } }
    elseif ($Dict -is [System.Collections.Hashtable] -or $Dict -is [System.Collections.Generic.Dictionary[string,object]]) { if ($Dict.ContainsKey($Key)) { return $true } }
    return ($Dict.Keys -contains $Key)
}

function Get-PantheonOid {
    # The 24-hex id of an inventory id ({ "$oid": ... }, { "$id": ... } or { ItemId: ... }), lower case.
    param($Value)
    if ($Value -is [System.Collections.IDictionary]) {
        foreach ($k in '$oid', '$id') { if ((Test-PantheonKey $Value $k)) { return ([string]$Value[$k]).ToLowerInvariant() } }
        if ((Test-PantheonKey $Value 'ItemId')) { return (Get-PantheonOid -Value $Value['ItemId']) }
    } elseif ($Value -and $Value.PSObject -and $Value.PSObject.Properties['$oid']) { return ([string]$Value.'$oid').ToLowerInvariant() }
    return $null
}

function Get-PantheonInventorySyncTime {
    # When the game last synced this inventory: LastInventorySync is an ObjectId, whose first 8 hex digits are
    # unix seconds (owner's file: 6b042cbb = the second the mission succeeded). 0 when unknown.
    param($Inventory)
    if (-not (Test-PantheonKey $Inventory 'LastInventorySync')) { return [long]0 }
    $id = Get-PantheonOid -Value $Inventory['LastInventorySync']
    if ($id -notmatch '^[0-9a-f]{24}$') { return [long]0 }
    return ([Convert]::ToInt64($id.Substring(0, 8), 16) * 1000)
}

function Get-PantheonActiveLoadout {
    # The active NORMAL preset (name, id, item per slot, mod config per slot) and the active companion and
    # archwing preset names. $null when the inventory has no presets.
    param($Inventory)
    if (-not ((Test-PantheonKey $Inventory 'LoadOutPresets') -and (Test-PantheonKey $Inventory 'CurrentLoadOutIds'))) { return $null }
    $presets = $Inventory['LoadOutPresets']; $cur = @($Inventory['CurrentLoadOutIds'])
    if (-not ($presets -is [System.Collections.IDictionary])) { return $null }
    $out = [ordered]@{}
    foreach ($pair in @(@('NORMAL', 'normal'), @('SENTINEL', 'companion'), @('ARCHWING', 'archwing'))) {
        $i = [array]::IndexOf($script:LoadOutOrder, $pair[0])
        if ($i -ge $cur.Count -or -not (Test-PantheonKey $presets $pair[0])) { continue }
        $want = Get-PantheonOid -Value $cur[$i]
        $hit = @(@($presets[$pair[0]]) | Where-Object { $_ -is [System.Collections.IDictionary] -and (Get-PantheonOid -Value $_) -eq $want }) | Select-Object -First 1
        if (-not $hit) { continue }
        $p = [ordered]@{ id = $want; name = $(if ((Test-PantheonKey $hit 'n')) { [string]$hit['n'] } else { '' }) }
        if ($pair[1] -eq 'normal') {
            $items = [ordered]@{}; $configs = [ordered]@{}
            foreach ($slot in $script:PresetSlots.Keys) {
                if (-not (Test-PantheonKey $hit $slot)) { continue }
                $iid = Get-PantheonOid -Value $hit[$slot]
                if ($iid -and $iid -ne '000000000000000000000000') { $items[$script:PresetSlots[$slot]] = $iid; if ($hit[$slot] -is [System.Collections.IDictionary] -and (Test-PantheonKey $hit[$slot] 'mod')) { $configs[$script:PresetSlots[$slot]] = [int]$hit[$slot]['mod'] } }
            }
            $p.items = $items; $p.configs = $configs
        }
        $out[$pair[1]] = $p
    }
    if ($out.Count -eq 0) { return $null }
    return $out
}

function Get-PantheonNowMsA { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

function Get-PantheonAlecaPath {
    # (2026-12-18, plan 62) The test switch, then the file the helper found or the player chose (Pantheon.GameFiles.psm1
    # keeps it for every runspace), then the usual place.
    if ($env:PANTHEON_ALECA_FILE) { return $env:PANTHEON_ALECA_FILE }
    $inUse = [string][AppDomain]::CurrentDomain.GetData('Pantheon.GameFile.aleca')
    if ($inUse) { return $inUse }
    return (Join-Path $env:LOCALAPPDATA 'AlecaFrame\lastData.dat')
}

function Unprotect-PantheonAlecaBytes {
    param([byte[]]$Bytes)
    $aes = [System.Security.Cryptography.Aes]::Create()
    try {
        $aes.Mode = 'CBC'; $aes.Padding = 'PKCS7'; $aes.Key = $script:AlecaKey; $aes.IV = $script:AlecaIv
        $plain = $aes.CreateDecryptor().TransformFinalBlock($Bytes, 0, $Bytes.Length)
        return $script:AccUtf8.GetString($plain)
    } finally { $aes.Dispose() }
}

function New-PantheonSerializer {
    Add-Type -AssemblyName System.Web.Extensions
    $s = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $s.MaxJsonLength = [int]::MaxValue
    $s.RecursionLimit = 100
    return $s
}

function ConvertFrom-PantheonInventoryText {
    # Returns the inventory as a dictionary, unwrapping AlecaFrame's {InventoryJson: "..."} wrapper.
    param([string]$Text)
    $serializer = New-PantheonSerializer
    # (BH2-008) The serializer's own error ("Invalid JSON primitive: ...") means nothing to a player.
    try { $value = $serializer.DeserializeObject($Text.TrimStart([char]0xFEFF)) }
    catch { throw 'That file is not an inventory (it is not JSON).' }
    for ($depth = 0; $depth -lt 6; $depth++) {
        if (-not ($value -is [System.Collections.IDictionary])) { break }
        if ($value.ContainsKey('Suits') -or $value.ContainsKey('MiscItems')) { return $value }
        $next = $null
        foreach ($k in 'InventoryJson', 'inventoryJson', 'inventory_json', 'payload', 'data') { if ($value.ContainsKey($k)) { $next = $value[$k]; break } }
        if ($next -is [string]) { $value = $serializer.DeserializeObject($next) } elseif ($null -ne $next) { $value = $next } else { break }
    }
    throw 'This is not a Warframe inventory (no Suits or MiscItems list found)'
}

function Test-PantheonInventory {
    # Throws when the inventory is clearly unusable.
    param($Inventory)
    foreach ($k in 'Suits', 'MiscItems', 'XPInfo') {
        if (-not $Inventory.ContainsKey($k) -or -not ($Inventory[$k] -is [System.Collections.ICollection]) -or $Inventory[$k].Count -lt 1) {
            throw "The inventory's '$k' list is missing or empty"
        }
    }
    if (-not $Inventory.ContainsKey('Created')) { throw 'The inventory has no account creation date' }
}

function Get-PantheonAccountKey {
    param($Inventory)
    $created = $Inventory['Created']
    $raw = ''
    if ($created -is [System.Collections.IDictionary] -and $created.ContainsKey('$date')) {
        $d = $created['$date']
        if ($d -is [System.Collections.IDictionary] -and $d.ContainsKey('$numberLong')) { $raw = [string]$d['$numberLong'] } else { $raw = [string]$d }
    } else { $raw = [string]$created }
    if (-not $raw) { throw 'The account creation date could not be read' }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return (($sha.ComputeHash($script:AccUtf8.GetBytes('pantheon-account|' + $raw)) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
}

function Get-PantheonInventorySummary {
    # A flat map of counts used for history: resources, currencies, mastery, standing.
    param($Inventory)
    $sum = @{}
    foreach ($k in 'RegularCredits', 'FusionPoints', 'PremiumCredits', 'PremiumCreditsFree', 'PlayerLevel') {
        if ($Inventory.ContainsKey($k)) { $sum["cur:$k"] = [long]$Inventory[$k] }
    }
    foreach ($list in 'MiscItems', 'RawUpgrades', 'Recipes', 'Consumables') {
        if ($Inventory.ContainsKey($list) -and $Inventory[$list] -is [System.Collections.ICollection]) {
            foreach ($e in $Inventory[$list]) {
                if ($e -is [System.Collections.IDictionary] -and $e.ContainsKey('ItemType') -and $e.ContainsKey('ItemCount')) { $sum["$list|$($e['ItemType'])"] = [long]$e['ItemCount'] }
            }
        }
    }
    if ($Inventory.ContainsKey('Affiliations')) {
        foreach ($a in $Inventory['Affiliations']) { if ($a -is [System.Collections.IDictionary] -and $a.ContainsKey('Tag') -and $a.ContainsKey('Standing')) { $sum["standing|$($a['Tag'])"] = [long]$a['Standing'] } }
    }
    if ($Inventory.ContainsKey('XPInfo')) { $sum['count:mastered'] = [long]$Inventory['XPInfo'].Count }
    # Helminth (session s32): each secretion's count (tenths of a percent of the tank) and the invigorations-applied
    # counter, so an infusion and its cost show up between two imports.
    if ($Inventory.ContainsKey('InfestedFoundry') -and $Inventory['InfestedFoundry'] -is [System.Collections.IDictionary]) {
        $foundry = $Inventory['InfestedFoundry']
        if ($foundry.ContainsKey('Resources') -and $foundry['Resources'] -is [System.Collections.ICollection]) {
            foreach ($r in $foundry['Resources']) {
                if ($r -is [System.Collections.IDictionary] -and $r.ContainsKey('ItemType') -and $r.ContainsKey('Count')) { $sum["helminth|$($r['ItemType'])"] = [long]$r['Count'] }
            }
        }
        if ($foundry.ContainsKey('InvigorationsApplied') -and $null -ne $foundry['InvigorationsApplied']) { $sum['helminth|InvigorationsApplied'] = [long]$foundry['InvigorationsApplied'] }
    }
    # (s57) For the Helminth's feeding log (Import-PantheonInventory writes feedings.json): what else can use up
    # resources or secretions between two imports. These keys stay out of the history records' `changes`:
    #   pending|<blueprint>       foundry builds running of that blueprint (a new one used up its ingredients);
    #   hability|<Warframe type>  a number standing for the Helminth abilities infused in its configs (a change: an
    #                             ability infused or taken out; infusing uses secretions);
    #   shard|<Warframe type>|<Color>  Archon Shards embedded of that colour ("_MYTHIC": Tauforged; one fewer: taken
    #                             out, which uses 15% of a secretion, 30% for a Tauforged one);
    #   feedlog-v1                marks a summary that holds them (before it, a missing key is not known to be 0).
    $sum['feedlog-v1'] = [long]1
    if ($Inventory.ContainsKey('PendingRecipes') -and $Inventory['PendingRecipes'] -is [System.Collections.ICollection]) {
        foreach ($p in $Inventory['PendingRecipes']) {
            if ($p -is [System.Collections.IDictionary] -and $p.ContainsKey('ItemType')) { $k = "pending|$($p['ItemType'])"; $sum[$k] = $(if ($sum.ContainsKey($k)) { $sum[$k] } else { [long]0 }) + 1 }
        }
    }
    if ($Inventory.ContainsKey('Suits') -and $Inventory['Suits'] -is [System.Collections.ICollection]) {
        foreach ($s in $Inventory['Suits']) {
            if (-not ($s -is [System.Collections.IDictionary] -and $s.ContainsKey('ItemType'))) { continue }
            $type = [string]$s['ItemType']
            if ($s.ContainsKey('Configs') -and $s['Configs'] -is [System.Collections.ICollection]) {
                $h = [long]0; $i = 0; $any = $false
                foreach ($c in $s['Configs']) {
                    if ($c -is [System.Collections.IDictionary] -and $c.ContainsKey('AbilityOverride') -and $c['AbilityOverride'] -is [System.Collections.IDictionary]) {
                        $o = $c['AbilityOverride']; $any = $true
                        foreach ($ch in ("$i|$($o['Ability'])|$($o['Index'])").ToCharArray()) { $h = ($h * 31 + [int]$ch) % 2147483647 }
                    }
                    $i++
                }
                if ($any) { $k = "hability|$type"; $sum[$k] = $(if ($sum.ContainsKey($k)) { ($sum[$k] * 7 + $h) % 2147483647 } else { $h }) }
            }
            if ($s.ContainsKey('ArchonCrystalUpgrades') -and $s['ArchonCrystalUpgrades'] -is [System.Collections.ICollection]) {
                foreach ($a in $s['ArchonCrystalUpgrades']) {
                    if ($a -is [System.Collections.IDictionary] -and $a.ContainsKey('Color') -and ([string]$a['Color']) -match '^[A-Z_]{1,40}$') {
                        $k = "shard|$type|$($a['Color'])"; $sum[$k] = $(if ($sum.ContainsKey($k)) { $sum[$k] } else { [long]0 }) + 1
                    }
                }
            }
        }
    }
    # Each invigorated Warframe's invigoration end (unix ms) by its game type, so the history says which frames an
    # infusion went to and the cost can be learned per frame (two copies of one frame: the later end).
    if ($Inventory.ContainsKey('Suits') -and $Inventory['Suits'] -is [System.Collections.ICollection]) {
        foreach ($s in $Inventory['Suits']) {
            if (-not ($s -is [System.Collections.IDictionary] -and $s.ContainsKey('ItemType') -and $s.ContainsKey('UpgradesExpiry'))) { continue }
            $e = $s['UpgradesExpiry']; $ms = [long]0
            if ($e -is [System.Collections.IDictionary] -and $e.ContainsKey('$date')) {
                $d = $e['$date']
                if ($d -is [System.Collections.IDictionary] -and $d.ContainsKey('$numberLong')) { [void][long]::TryParse([string]$d['$numberLong'], [ref]$ms) } else { [void][long]::TryParse([string]$d, [ref]$ms) }
            }
            $k = "invig|$($s['ItemType'])"
            if ($ms -gt 0 -and (-not $sum.ContainsKey($k) -or $sum[$k] -lt $ms)) { $sum[$k] = $ms }
        }
    }
    # Nightwave acts (R147), one key per act ("nwact|<short name>#<world state id>"), so a mission's window
    # shows which acts its standing came from. The value is the act's progress (ChallengeProgress), not 1: the game
    # adds an act to SeasonChallengeHistory when it hands the act out, not when it is done (session 15.5). The page
    # (describeChanges) calls an act done when its progress crosses the target in DE's export. "nwact-v2" marks
    # snapshots that hold progress: the first import after the change is a baseline, not a run of false "done"s.
    if ($Inventory.ContainsKey('SeasonChallengeHistory') -and $Inventory['SeasonChallengeHistory'] -is [System.Collections.ICollection]) {
        $nwProgress = @{}
        if ($Inventory.ContainsKey('ChallengeProgress') -and $Inventory['ChallengeProgress'] -is [System.Collections.ICollection]) {
            foreach ($p in $Inventory['ChallengeProgress']) {
                if ($p -is [System.Collections.IDictionary] -and $p.ContainsKey('Name') -and ([string]$p['Name']) -like 'Season*') {
                    $pv = [long]0; [void][long]::TryParse([string]$p['Progress'], [ref]$pv); $nwProgress[[string]$p['Name']] = $pv
                }
            }
        }
        foreach ($h in $Inventory['SeasonChallengeHistory']) {
            if (-not ($h -is [System.Collections.IDictionary] -and $h.ContainsKey('challenge'))) { continue }
            $c = [string]$h['challenge']; $hid = $(if ($h.ContainsKey('id')) { Get-PantheonOid -Value $h['id'] } else { $null })
            if (-not $hid -and $h.ContainsKey('id')) { $hid = ([string]$h['id']).ToLowerInvariant() }
            # Only acts with some progress: one handed out and not started is no change worth a key.
            if ($c -match '^[A-Za-z0-9_]{1,120}$' -and $nwProgress.ContainsKey($c) -and $nwProgress[$c] -gt 0) { $sum["nwact|$c#$hid"] = [long]$nwProgress[$c] }
        }
        $sum['nwact-v2'] = [long]1
    }
    # Per-item XP (P2): lets a mission's window show the XP each piece of gear gained, companions included.
    foreach ($list in $script:XpLists) {
        if (-not ($Inventory.ContainsKey($list) -and $Inventory[$list] -is [System.Collections.ICollection])) { continue }
        foreach ($e in $Inventory[$list]) {
            if (-not ($e -is [System.Collections.IDictionary] -and $e.ContainsKey('XP'))) { continue }
            # (0.1.89, the import's garbage) The usual item (the JSON's dictionary, ItemId: { $oid }, no $oid or $id
            # key of its own in any case) read here: Get-PantheonOid's calls cost ~0.2 MB an item. Anything else asks it.
            $iid = $null
            if ($e -is [System.Collections.Generic.Dictionary[string,object]] -and -not ($e.Keys -contains '$oid') -and -not ($e.Keys -contains '$id') -and
                $e.ContainsKey('ItemId') -and $e['ItemId'] -is [System.Collections.Generic.Dictionary[string,object]] -and $e['ItemId'].ContainsKey('$oid')) {
                $iid = ([string]$e['ItemId']['$oid']).ToLowerInvariant()
            } else { $iid = Get-PantheonOid -Value $e }
            if ($iid) { $sum["xp|$iid"] = [long]$e['XP'] }
        }
    }
    return $sum
}

function Get-PantheonAccountsRoot { param($Settings) return (Join-Path $Settings.DataRoot 'accounts') }

function Get-PantheonBytesMark {
    # (2026-12-15) A mark of some bytes: the same mark, the same bytes (their SHA-256).
    param([byte[]]$Bytes)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return [Convert]::ToBase64String($sha.ComputeHash($Bytes)) } finally { $sha.Dispose() }
}

function Get-PantheonBytesText {
    # (2026-12-15) The text [IO.File]::ReadAllText gives for a file that holds these bytes (a byte order mark is
    # honoured and left out, as there).
    param([byte[]]$Bytes)
    $reader = New-Object System.IO.StreamReader((New-Object System.IO.MemoryStream(, $Bytes)), $script:AccUtf8, $true)
    try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function ConvertFrom-PantheonJsonBytes {
    # (2026-12-15) What Read-PantheonJsonFile gives for a file that holds these bytes.
    param([byte[]]$Bytes)
    try { return ((Get-PantheonBytesText -Bytes $Bytes) | ConvertFrom-Json) } catch { return $null }
}

function Read-PantheonJsonFile {
    # (2026-12-15) -Told: a list that is told what was read, for the mission ledger's kept answer (Pantheon.EeLog): it
    # gets one entry for the file, @{ path; mark; bytes; data }, the mark being that of the file's bytes ('none' when
    # the file is not there, a mark no other reading has when it could not be read). What is given back is made from
    # those very bytes, so whoever keeps the mark knows what it stands for. With -TellOnly the file is read and told
    # but not taken apart: nothing is given back, the bytes stay in the entry (ConvertFrom-PantheonJsonBytes takes
    # them apart later). Without -Told nothing is different.
    param([string]$Path, $Told = $null, [switch]$TellOnly)
    if ($null -ne $Told) {
        $one = @{ path = $Path; mark = 'none'; bytes = $null; data = $null }
        [void]$Told.Add($one)
        if (-not (Test-Path -LiteralPath $Path)) { return $null }
        $one.mark = 'unread:' + [guid]::NewGuid().ToString('N')
        try { $bytes = [System.IO.File]::ReadAllBytes($Path) } catch { return $null }
        try { $one.mark = Get-PantheonBytesMark -Bytes $bytes } catch { }
        if ($TellOnly) { $one.bytes = $bytes; return $null }
        try { return ((Get-PantheonBytesText -Bytes $bytes) | ConvertFrom-Json) } catch { return $null }
    }
    if (-not (Test-Path -LiteralPath $Path)) { return $null }
    try { return ([System.IO.File]::ReadAllText($Path, $script:AccUtf8) | ConvertFrom-Json) } catch { return $null }
}

function Read-PantheonOldSummary {
    # (0.1.89, the import's garbage) The previous summary: @{ values = a hashtable of key -> [long] (empty when there is
    # none or it cannot be read); had = whether there was one, as the import's first-import test always took it (a
    # ConvertFrom-Json result that is true) }. Read with the serializer into a dictionary when it is the usual summary, a flat object whose
    # keys are all printable ASCII and whose values are whole numbers (~3 MB and ~10 ms instead of ~8 MB and ~30 ms
    # for ConvertFrom-Json and a walk of its properties). Anything else is read as before, so every summary gives
    # what it gave: two keys differing only in case made ConvertFrom-Json fail, which reads as no previous summary
    # (a first import), and so it still does here.
    param([string]$Path, $Serializer)
    $old = @{}
    if (-not (Test-Path -LiteralPath $Path)) { return @{ values = $old; had = $false } }
    $text = $null; try { $text = [System.IO.File]::ReadAllText($Path, $script:AccUtf8) } catch { return @{ values = $old; had = $false } }
    $read = $null; try { $read = $Serializer.DeserializeObject($text) } catch { $read = $null }
    if ($read -is [System.Collections.Generic.Dictionary[string, object]]) {
        $usual = $true
        $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
        $caseTwin = $false
        foreach ($kv in $read.GetEnumerator()) {
            $v = $kv.Value
            if (-not ($v -is [int] -or $v -is [long]) -or $kv.Key -cnotmatch '^[\x20-\x7E]+$') { $usual = $false; break }
            if (-not $seen.Add($kv.Key)) { $caseTwin = $true }
        }
        if ($usual) {
            if ($caseTwin) { return @{ values = $old; had = $false } }
            foreach ($kv in $read.GetEnumerator()) { $old[$kv.Key] = [long]$kv.Value }
            return @{ values = $old; had = $true }
        }
    }
    $oldSummary = $null; try { $oldSummary = $text | ConvertFrom-Json } catch { $oldSummary = $null }
    if ($oldSummary) { foreach ($p in $oldSummary.PSObject.Properties) { $old[$p.Name] = [long]$p.Value } }
    return @{ values = $old; had = [bool]$oldSummary }
}

function Write-PantheonJsonFile {
    # Writes via .part then moves into place, keeping a .prev copy.
    param([string]$Path, [string]$Json)
    $part = $Path + '.part'
    [System.IO.File]::WriteAllText($part, $Json, $script:AccUtf8)
    if (Test-Path -LiteralPath $Path) { Copy-Item -LiteralPath $Path -Destination ($Path + '.prev') -Force; Remove-Item -LiteralPath $Path -Force }
    Move-Item -LiteralPath $part -Destination $Path
}

function Get-PantheonAccounts {
    # (2026-12-15) -Told: a list that is told what was read (see Read-PantheonJsonFile).
    param($Settings, $Told = $null)
    $list = Read-PantheonJsonFile -Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) 'accounts.json') -Told $Told
    if ($list -and $null -ne $list.PSObject.Properties['accounts']) { return @($list.accounts) }
    return @()
}

function Save-PantheonAccountList {
    param($Settings, $Accounts)
    $root = Get-PantheonAccountsRoot -Settings $Settings
    if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
    Write-PantheonJsonFile -Path (Join-Path $root 'accounts.json') -Json (([ordered]@{ accounts = @($Accounts) }) | ConvertTo-Json -Depth 4)
}

$script:OperatorLoadoutFields = @('OperatorLoadOuts', 'AdultOperatorLoadOuts')
function Get-PantheonOperatorLoadouts {
    # (s54) The Operator's or the Drifter's loadouts with only what a build needs: each one's fitted arcanes (the ids
    # in Upgrades), in the game's order so a loadout's number still finds it. Skins, colours and the rest are dropped.
    # $null when the inventory has no such list.
    param($Inventory, [string]$Field)
    if (-not $Inventory.ContainsKey($Field)) { return $null }
    $list = $Inventory[$Field]
    if ($null -eq $list -or $list -is [string] -or $list -isnot [System.Collections.IList]) { return $null }
    $out = New-Object System.Collections.ArrayList
    foreach ($e in $list) {
        $ups = New-Object System.Collections.ArrayList
        if ($e -is [System.Collections.IDictionary] -and $e.ContainsKey('Upgrades') -and $e['Upgrades'] -is [System.Collections.IList]) {
            foreach ($u in $e['Upgrades']) { if ($u -is [string] -and $u -match '^[A-Za-z0-9_/]{0,200}$') { [void]$ups.Add($u) } else { [void]$ups.Add('') } }
        }
        [void]$out.Add([ordered]@{ Upgrades = $ups.ToArray() })
    }
    return ,$out.ToArray()
}

function Get-PantheonPlexusConfigs {
    # (2026-12-19, the owner: "the railjack screen not loading my configs or stats") The Plexus, CrewShipHarnesses:
    # each one's game id and its configs' fitted mods (the ids in Upgrades, in the game's slot order), nothing else
    # (the configs' names are the player's own words and are left behind). $null when the inventory has no such list.
    # Kept here, the list is left out of OtherHeld (its game ids are read from it, as from any kept list).
    param($Inventory)
    if (-not $Inventory.ContainsKey('CrewShipHarnesses')) { return $null }
    $list = $Inventory['CrewShipHarnesses']
    if ($null -eq $list -or $list -is [string] -or $list -isnot [System.Collections.IList]) { return $null }
    $out = New-Object System.Collections.ArrayList
    foreach ($e in $list) {
        if ($e -isnot [System.Collections.IDictionary] -or $e['ItemType'] -isnot [string] -or $e['ItemType'] -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { continue }
        $configs = New-Object System.Collections.ArrayList
        if ($e.ContainsKey('Configs') -and $e['Configs'] -is [System.Collections.IList]) {
            foreach ($c in $e['Configs']) {
                $ups = New-Object System.Collections.ArrayList
                if ($c -is [System.Collections.IDictionary] -and $c.ContainsKey('Upgrades') -and $c['Upgrades'] -is [System.Collections.IList]) {
                    foreach ($u in $c['Upgrades']) { if ($u -is [string] -and $u -match '^[A-Za-z0-9_/]{0,200}$') { [void]$ups.Add($u) } else { [void]$ups.Add('') } }
                }
                [void]$configs.Add([ordered]@{ Upgrades = $ups.ToArray() })
            }
        }
        [void]$out.Add([ordered]@{ ItemType = $e['ItemType']; Configs = $configs.ToArray() })
    }
    return ,$out.ToArray()
}

# Problems a step of an import skipped (no silent catch): the last 50, one line each, for the helper's log and the checks.
$script:AccountNotes = New-Object System.Collections.ArrayList
function Add-PantheonAccountNote {
    param([string]$Text)
    [void]$script:AccountNotes.Add([ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); text = $Text })
    while ($script:AccountNotes.Count -gt 50) { $script:AccountNotes.RemoveAt(0) }
}

function Get-PantheonWeaponSkinIds {
    # (Looks, step 1; the lead, 2026-12-19) A config's Skins entry may be the ItemId of an owned skin copy rather than a
    # game path. The raw WeaponSkins list says which game path each copy is; OtherHeld keeps only ids and counts, so
    # this keeps that one link: { <24-hex ItemId>: <game path> }. Nothing else: an id that is not 24 hex digits, or a
    # game path that is not a plain /Lotus/ path, is dropped. ItemIds are this account's own identifiers: they stay in
    # the local kept copy, never in a share (account-share.js writes the game path in their place).
    param($Inventory)
    $out = [ordered]@{}
    if ($Inventory -isnot [System.Collections.IDictionary] -or -not ($Inventory.Keys -contains 'WeaponSkins')) { return $out }
    $list = $Inventory['WeaponSkins']
    if ($null -eq $list -or $list -is [string] -or $list -isnot [System.Collections.IList]) { return $out }
    foreach ($e in $list) {
        if ($e -isnot [System.Collections.IDictionary] -or $e['ItemType'] -isnot [string] -or $e['ItemType'] -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { continue }
        $iid = $e['ItemId']; $id = $null
        # (The lead, 2026-12-19) .Keys -contains: the JSON reader's Dictionary, a Hashtable and an [ordered] dictionary
        # alike (Contains and ContainsKey each fail on one of them).
        if ($iid -is [System.Collections.IDictionary]) { foreach ($n in @('$oid', '$id')) { if (($iid.Keys -contains $n) -and $iid[$n] -is [string]) { $id = $iid[$n]; break } } }
        elseif ($iid -is [string]) { $id = $iid }
        if ($id -isnot [string] -or $id -cnotmatch '^[0-9a-f]{24}$') { continue }
        $out[$id] = $e['ItemType']
    }
    return $out
}

function Get-PantheonOtherHeld {
    # For every inventory list that is not kept: { <list name>: { <game id>: count } }. Only entries with a plain game
    # id count (an ItemCount where the game gives one, else 1 an entry). Names, colours, positions, dates and
    # everything else in those lists are left behind.
    param($Inventory)
    $out = [ordered]@{}
    foreach ($k in @($Inventory.Keys)) {
        if ($script:KeptFields -contains $k -or $script:OperatorLoadoutFields -contains $k -or $k -eq 'CrewShipHarnesses' -or [string]$k -notmatch '^[A-Za-z0-9]{1,60}$') { continue }
        $list = $Inventory[$k]
        if ($null -eq $list -or $list -is [string] -or $list -isnot [System.Collections.IList]) { continue }
        $ids = [ordered]@{}
        foreach ($e in $list) {
            if ($e -isnot [System.Collections.IDictionary] -or -not $e.ContainsKey('ItemType')) { continue }
            $id = $e['ItemType']
            if ($id -isnot [string] -or $id -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { continue }
            $n = [long]1
            if ($e.ContainsKey('ItemCount')) { try { $n = [long]$e['ItemCount'] } catch { $n = [long]1 } }
            if ($ids.Contains($id)) { $ids[$id] = [long]$ids[$id] + $n } else { $ids[$id] = $n }
        }
        if ($ids.Count) { $out[[string]$k] = $ids }
    }
    return $out
}

# ---------------------------------------------------------------------------------------------------------------
# (s57, the owner: "whenever a mission is logged with its spoils, it should indicate if that haul was boosted and with
# what kind of boosters") The booster log, accounts/<key>/boosters.json: { startedAt, spans: [{ source, type, value,
# since, to }] }, every time in unix ms. A span is a booster known to be running from `since` to `to`:
#   source 'account': the inventory's Boosters list (one entry per kind, its ExpiryDate). The game gives no start, so
#     `since` is the first snapshot that showed this end; a new end seen while the last one was still running is the
#     same run (the booster was extended or the blessing given again), so it keeps the earlier `since`.
#   source 'event': the world state's GlobalUpgrades (Activation to ExpiryDate, `value` the multiplier).
#   source 'own': a booster the player entered by hand (Pantheon's settings).
# `startedAt` is when the log began: a mission before it cannot be judged (Pantheon did not look then).

$script:BoosterLogMax = 3000

function Get-PantheonBoosterLogPath { param($Settings, [string]$Key) return (Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'boosters.json') }

function Get-PantheonBoosterLog {
    # @{ startedAt; spans } (spans as objects); startedAt 0 and no spans when there is no log yet.
    # (2026-12-15) -Told, -TellOnly: a list that is told what was read, and reading without taking apart (see
    # Read-PantheonJsonFile).
    # (0.1.89) read: 'ok', 'none' (no log yet), 'prev' (the log could not be read: the copy kept before its last save,
    # its .prev, was read in its place) or 'bad' (neither could: what is given is no log, and must not be taken for
    # one); problem: what went wrong then. Until that day a log that could not be read was given as no log at all: the
    # ledger then judged every mission it went through as covered by no booster, and the next booster added saved the
    # log again with only itself in it (the old one gone with its .prev at the save after).
    param($Settings, [string]$Key, $Told = $null, [switch]$TellOnly)
    $out = @{ startedAt = 0L; spans = @(); read = 'none'; problem = '' }
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $out }
    $path = Get-PantheonBoosterLogPath -Settings $Settings -Key $Key
    $doc = $null
    try { $doc = Read-PantheonJsonFile -Path $path -Told $Told -TellOnly:$TellOnly } catch { $out.problem = $_.Exception.Message }
    if ($TellOnly) { return $out }
    $fill = { param($d) if ($d.PSObject.Properties['startedAt']) { $out.startedAt = [long]$d.startedAt }; if ($d.PSObject.Properties['spans']) { $out.spans = @(@($d.spans) | Where-Object { $_ -and $_.PSObject.Properties['type'] -and $_.PSObject.Properties['to'] }) } }
    if ($doc -and $doc.PSObject.Properties['startedAt']) { & $fill $doc; $out.read = 'ok'; return $out }
    if (-not $out.problem -and -not [IO.File]::Exists($path)) { return $out }
    if (-not $out.problem) { $out.problem = 'the file could not be read, or is not a booster log' }
    $prev = $null
    try { $prev = Read-PantheonJsonFile -Path ($path + '.prev') } catch { }
    if ($prev -and $prev.PSObject.Properties['startedAt']) { & $fill $prev; $out.read = 'prev' } else { $out.read = 'bad' }
    return $out
}

function Save-PantheonBoosterLog {
    param($Settings, [string]$Key, [long]$StartedAt, $Spans)
    $list = @(@($Spans) | Where-Object { $_ } | Sort-Object { [long]$_.since } | Select-Object -Last $script:BoosterLogMax |
        ForEach-Object { [ordered]@{ source = [string]$_.source; type = [string]$_.type; value = $(if ($_.PSObject.Properties['value']) { [double]$_.value } else { 0 }); since = [long]$_.since; to = [long]$_.to } })
    $dir = Split-Path (Get-PantheonBoosterLogPath -Settings $Settings -Key $Key)
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $json = ([ordered]@{ startedAt = $StartedAt; spans = @($list) } | ConvertTo-Json -Depth 4 -Compress)
    Write-PantheonJsonFile -Path (Get-PantheonBoosterLogPath -Settings $Settings -Key $Key) -Json $json
}

function ConvertTo-PantheonBoosterMs {
    # An ExpiryDate as the game writes it (unix seconds; a $date or ms read too) -> unix ms; 0 when unreadable.
    param($Value)
    if ($null -eq $Value) { return 0L }
    if ($Value -is [System.Collections.IDictionary] -and $Value.Contains('$date')) {
        $d = $Value['$date']; $raw = $(if ($d -is [System.Collections.IDictionary] -and $d.Contains('$numberLong')) { $d['$numberLong'] } else { $d })
        $n = 0L; if ([long]::TryParse([string]$raw, [ref]$n) -and $n -gt 0) { return $n }; return 0L
    }
    $n = 0.0
    if (-not [double]::TryParse([string]$Value, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$n) -or $n -le 0) { return 0L }
    if ($n -lt 1e11) { $n = $n * 1000 }
    return [long]$n
}

function Add-PantheonBoosterSpans {
    # Adds spans not yet in the log (same source, type, start and end); for 'account' spans the rules above. Returns
    # whether the log changed. $New: @(@{ source; type; value; since; to }).
    param($Settings, [string]$Key, $New, [long]$NowMs = 0)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $false }
    if (-not $NowMs) { $NowMs = Get-PantheonNowMsA }
    $log = Get-PantheonBoosterLog -Settings $Settings -Key $Key
    # (0.1.89) a log that cannot be read is not saved over (it would be lost with what it held); one read from its .prev
    # is saved with the new spans, good again
    if ($log.read -eq 'bad') { Write-Host "Boosters: the booster log could not be read ($($log.problem)); nothing added, the file is left as it is."; return $false }
    $spans = New-Object System.Collections.ArrayList
    foreach ($s in $log.spans) { [void]$spans.Add([pscustomobject]@{ source = [string]$s.source; type = [string]$s.type; value = $(if ($s.PSObject.Properties['value']) { [double]$s.value } else { 0 }); since = [long]$s.since; to = [long]$s.to }) }
    $changed = $false
    foreach ($n in @($New | Where-Object { $_ })) {
        $source = [string]$n.source; $type = [string]$n.type; $to = [long]$n.to; $since = [long]$n.since
        if ($to -le 0 -or $since -le 0 -or $to -le $since) { continue }
        if ($source -eq 'account') {
            $last = @($spans | Where-Object { $_.source -eq 'account' -and $_.type -eq $type } | Sort-Object { [long]$_.to } | Select-Object -Last 1)
            if ($last.Count -and $last[0].to -eq $to) { if ($since -lt $last[0].since) { $last[0].since = $since; $changed = $true }; continue }
            if ($last.Count -and $last[0].to -gt $since -and $last[0].since -le $since) { $since = $last[0].since }
        } elseif (@($spans | Where-Object { $_.source -eq $source -and $_.type -eq $type -and $_.since -eq $since -and $_.to -eq $to }).Count) { continue }
        [void]$spans.Add([pscustomobject]@{ source = $source; type = $type; value = $(if ($n.value) { [double]$n.value } else { 0 }); since = $since; to = $to })
        $changed = $true
    }
    $startedAt = $(if ($log.startedAt -gt 0) { $log.startedAt } else { $NowMs })
    if ($changed -or $log.startedAt -le 0) { Save-PantheonBoosterLog -Settings $Settings -Key $Key -StartedAt $startedAt -Spans $spans.ToArray() }
    return $changed
}

function Update-PantheonBoosterLogFromInventory {
    # The inventory's running boosters and blessings at the snapshot's time, into the log. One that ran out before
    # the snapshot is left out: when it began is not known.
    param($Settings, [string]$Key, $Inventory, [long]$SnapTime)
    if (-not ($Inventory -is [System.Collections.IDictionary]) -or -not $Inventory.ContainsKey('Boosters')) { return $false }
    $new = @()
    foreach ($b in @($Inventory['Boosters'])) {
        if (-not ($b -is [System.Collections.IDictionary])) { continue }
        $type = [string]$b['ItemType']
        if ($type -notmatch '^/Lotus/Types/Boosters/[A-Za-z0-9_]{1,80}$') { continue }
        $to = ConvertTo-PantheonBoosterMs $b['ExpiryDate']
        if ($to -le $SnapTime) { continue }
        $new += @{ source = 'account'; type = $type; value = 0; since = $SnapTime; to = $to }
    }
    return (Add-PantheonBoosterSpans -Settings $Settings -Key $Key -New $new)
}

function Import-PantheonInventory {
    # Imports inventory text from a source ('aleca' or 'json'). Returns a result object; never throws for
    # bad input (the result says why it was refused) so callers can show the reason.
    param($Settings, [string]$Text, [string]$Source, [long]$SourceTime = 0)
    $now = Get-PantheonNowMsA
    try {
        $inventory = ConvertFrom-PantheonInventoryText -Text $Text
        Test-PantheonInventory -Inventory $inventory
    } catch { return [pscustomobject]@{ ok = $false; problem = $_.Exception.Message; key = $null; changed = 0 } }

    $key = Get-PantheonAccountKey -Inventory $inventory
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $key
    $historyDir = Join-Path $dir 'history'
    if (-not (Test-Path -LiteralPath $historyDir)) { New-Item -ItemType Directory -Path $historyDir -Force | Out-Null }

    $summary = Get-PantheonInventorySummary -Inventory $inventory
    $serializer = New-PantheonSerializer
    $oldRead = Read-PantheonOldSummary -Path (Join-Path $dir 'summary.json') -Serializer $serializer
    $old = $oldRead.values; $hadOldSummary = $oldRead.had

    # Shrink guard: if most resource stacks vanished at once, this read is wrong; keep the old snapshot.
    # (0.1.89, the import's garbage) Counted in plain loops, and each test below written out where it was a script
    # block called for each of ~3,000 keys, the feeding keys' list made unique in a set (Select-Object -Unique: 1.6 s
    # and ~280 MB): the same results, an import ~0.8 GB less garbage.
    $oldStacks = 0; foreach ($k in $old.Keys) { if ($k -like 'MiscItems|*') { $oldStacks++ } }
    $newStacks = 0; foreach ($k in $summary.Keys) { if ($k -like 'MiscItems|*') { $newStacks++ } }
    if ($oldStacks -ge 20 -and $newStacks -lt ($oldStacks / 2)) {
        return [pscustomobject]@{ ok = $false; problem = "Only $newStacks resource stacks, less than half of the last import's $oldStacks; kept the previous snapshot"; key = $key; changed = 0 }
    }

    # Trimmed inventory: only the allow-listed fields.
    $trimmed = [ordered]@{}
    foreach ($k in $script:KeptFields) { if ($inventory.ContainsKey($k)) { $trimmed[$k] = $inventory[$k] } }
    # Plan 24 (Ebisu): of the lists dropped above (cosmetics, decorations, glyphs and the like) only "which game
    # ids, and how many of each" is kept, so a shop can say whether you already have a ware. Nothing else of them.
    foreach ($k in $script:OperatorLoadoutFields) { $ops = Get-PantheonOperatorLoadouts -Inventory $inventory -Field $k; if ($null -ne $ops) { $trimmed[$k] = $ops } }
    $plexus = Get-PantheonPlexusConfigs -Inventory $inventory
    if ($null -ne $plexus) { $trimmed['CrewShipHarnesses'] = $plexus }
    $other = Get-PantheonOtherHeld -Inventory $inventory
    if ($other.Count) { $trimmed['OtherHeld'] = $other }
    # (The lead, 2026-12-19, the resilience standard) A fault in the skin-copy map costs only the map, never the import:
    # one line kept in AccountNotes, and the inventory saved without WeaponSkinIds.
    try {
        $skinIds = Get-PantheonWeaponSkinIds -Inventory $inventory
        if ($skinIds.Count) { $trimmed['WeaponSkinIds'] = $skinIds }
    } catch { Add-PantheonAccountNote ('WeaponSkinIds skipped for this import: ' + $_.Exception.Message) }
    Write-PantheonJsonFile -Path (Join-Path $dir 'inventory.json') -Json ($serializer.Serialize($trimmed))

    # When the snapshot is from (P2): the game's own sync time when the inventory carries it, else the file's
    # time, else now. Missions are matched to snapshots by this time, not by when Pantheon imported.
    $syncTime = Get-PantheonInventorySyncTime -Inventory $inventory
    $snapTime = $(if ($syncTime -gt 0) { $syncTime } elseif ($SourceTime -gt 0) { $SourceTime } else { $now })
    # (s57) The boosters and blessings running at this snapshot, for the missions' "boosted" (never stops an import).
    try { [void](Update-PantheonBoosterLogFromInventory -Settings $Settings -Key $key -Inventory $inventory -SnapTime $snapTime) } catch { }

    # The active loadout; written into history only when it changed (P2).
    $loadout = Get-PantheonActiveLoadout -Inventory $inventory
    $loadoutJson = $(if ($loadout) { $serializer.Serialize($loadout) } else { '' })
    $loadoutPath = Join-Path $dir 'loadout.json'
    $oldLoadoutJson = $(if (Test-Path -LiteralPath $loadoutPath) { [System.IO.File]::ReadAllText($loadoutPath, $script:AccUtf8) } else { '' })
    $loadoutChanged = ($loadoutJson -and $loadoutJson -ne $oldLoadoutJson)

    # History: only what changed (both up and down), as one small file per import.
    $delta = [ordered]@{}
    # Nightwave acts (R147) count only once a previous snapshot already listed acts: the first import that reads
    # them would otherwise show every act ever done as done now. Acts leaving the list (a new season) are no change.
    # Snapshots from before session 15.5 held 1 per act, not its progress: those count as not knowing the acts.
    $actsKnown = $old.ContainsKey('nwact-v2')
    # (0.1.89, the import's garbage) Each key's kind found once, from the text before its first '|' (pending, hability
    # and shard: the feeding log's; nwact; helminth; invig), for the tests below that asked -like up to nine times a key
    # (~3,000 keys: ~35 MB and ~0.1 s an import). A text before the '|' that is not plain ASCII is told by those -like
    # tests themselves, so every key is told exactly as before.
    $kindOfPrefix = New-Object 'System.Collections.Generic.Dictionary[string,string]' ([StringComparer]::Ordinal)
    foreach ($p in 'pending', 'hability', 'shard') { $kindOfPrefix[$p] = 'feed' }
    foreach ($p in 'nwact', 'helminth', 'invig') { $kindOfPrefix[$p] = $p }
    $notAscii = [regex]'[^\x00-\x7F]'
    $keyKind = New-Object 'System.Collections.Generic.Dictionary[string,string]' ([StringComparer]::Ordinal)
    foreach ($keys in @($summary.Keys), @($old.Keys)) {
        foreach ($k in $keys) {
            $ks = [string]$k
            if ($keyKind.ContainsKey($ks)) { continue }
            $kind = ''; $bar = $ks.IndexOf('|')
            if ($bar -gt 0) {
                $pre = $ks.Substring(0, $bar)
                if ($notAscii.IsMatch($pre)) {
                    $kind = $(if ($ks -like 'pending|*' -or $ks -like 'hability|*' -or $ks -like 'shard|*') { 'feed' } elseif ($ks -like 'nwact|*') { 'nwact' } elseif ($ks -like 'helminth|*') { 'helminth' } elseif ($ks -like 'invig|*') { 'invig' } else { '' })
                } else { $found = $null; if ($kindOfPrefix.TryGetValue($pre.ToLowerInvariant(), [ref]$found)) { $kind = $found } }
            }
            $keyKind[$ks] = $kind
        }
    }
    # Helminth keys (session s32) likewise: the first import that records them is no change in secretions.
    $helminthKnown = $false
    foreach ($k in $old.Keys) { if ($keyKind[[string]$k] -ceq 'helminth') { $helminthKnown = $true; break } }
    # Invigoration ends ("invig|<frame type>", unix ms) are kept in the summary for the next comparison but never go
    # into `changes` (mission windows and the timeline add those up): a frame whose end is new or later than before
    # was infused, and goes into the record's own `invigorated` list (frame type -> end).
    $invigorated = [ordered]@{}
    # (s57) The feeding log's own keys (Get-PantheonInventorySummary: pending|, hability|, shard|): compared only once
    # the previous summary held them too (a key missing then is 0), and kept out of `changes`.
    $feedKnown = $old.ContainsKey('feedlog-v1')
    $feedExtra = [ordered]@{}
    if ($feedKnown) {
        $feedSeen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)   # (Select-Object -Unique: case counts)
        foreach ($k in @($summary.Keys) + @($old.Keys)) {
            if (-not $feedSeen.Add([string]$k)) { continue }
            if ($k -eq 'feedlog-v1' -or $keyKind[[string]$k] -cne 'feed') { continue }
            $o = $(if ($old.ContainsKey($k)) { [long]$old[$k] } else { [long]0 }); $n = $(if ($summary.ContainsKey($k)) { [long]$summary[$k] } else { [long]0 })
            if ($o -ne $n) { $feedExtra[$k] = @($o, $n) }
        }
    }
    foreach ($k in $summary.Keys) {
        $kind = $keyKind[[string]$k]
        if ($k -eq 'feedlog-v1' -or $kind -ceq 'feed') { continue }
        if ($k -eq 'nwact-v2' -or ($kind -ceq 'nwact' -and -not $actsKnown)) { continue }
        if (($kind -ceq 'helminth' -or $kind -ceq 'invig') -and -not $helminthKnown) { continue }
        if ($kind -ceq 'invig') {
            if (-not $old.ContainsKey($k) -or [long]$summary[$k] -gt [long]$old[$k]) { $invigorated[$k.Substring(6)] = [long]$summary[$k] }
            continue
        }
        if (-not $old.ContainsKey($k) -or $old[$k] -ne $summary[$k]) { $delta[$k] = @($(if ($old.ContainsKey($k)) { $old[$k] } else { $null }), $summary[$k]) }
    }
    foreach ($k in $old.Keys) { $kind = $keyKind[[string]$k]; if ($k -notlike 'nwact*' -and $kind -cne 'invig' -and -not ($k -eq 'feedlog-v1' -or $kind -ceq 'feed') -and -not $summary.ContainsKey($k)) { $delta[$k] = @($old[$k], 0) } }
    # The infusion log (session s32): every import where the Helminth's counter changed or a frame was invigorated,
    # kept whole (history files are read 50 at a time), so the infusion costs per Warframe build up over months.
    # Same shape as a history record: the Helminth changes and the frames invigorated (always present, may be empty).
    $hmChanges = [ordered]@{}
    foreach ($k in @($delta.Keys)) { if ($k -like 'helminth|*') { $hmChanges[$k] = $delta[$k] } }
    if ($hmChanges.Contains('helminth|InvigorationsApplied') -or $invigorated.Count -gt 0) {
        $logPath = Join-Path $dir 'infusions.json'
        $log = New-Object System.Collections.ArrayList
        if (Test-Path -LiteralPath $logPath) {
            $prev = $serializer.DeserializeObject([System.IO.File]::ReadAllText($logPath, $script:AccUtf8))
            if ($prev -is [System.Collections.IEnumerable] -and -not ($prev -is [string]) -and -not ($prev -is [System.Collections.IDictionary])) { foreach ($e in $prev) { [void]$log.Add($e) } }
        }
        [void]$log.Add([ordered]@{ at = $now; sourceTime = $snapTime; changes = $hmChanges; invigorated = $invigorated })
        Write-PantheonJsonFile -Path $logPath -Json ($serializer.Serialize($log.ToArray()))
    }
    # (s57) The feeding log: every import where a secretion changed, kept whole (the last 500), so the page can tell
    # which resources were fed to the Helminth and how much each feed gave. It holds the secretions, the resources and
    # what else can use them up in the same window: blueprints, mods and consumables (bought from a vendor), foundry
    # builds started, Helminth abilities infused, Archon Shards taken out, invigorations.
    $secretionChanged = @($hmChanges.Keys | Where-Object { $_ -ne 'helminth|InvigorationsApplied' }).Count -gt 0
    if ($secretionChanged) {
        $feedChanges = [ordered]@{}
        foreach ($k in @($delta.Keys)) { if ($k -like 'helminth|*' -or $k -like 'MiscItems|*' -or $k -like 'Recipes|*' -or $k -like 'RawUpgrades|*' -or $k -like 'Consumables|*' -or $k -like 'cur:*') { $feedChanges[$k] = $delta[$k] } }
        foreach ($k in @($feedExtra.Keys)) { $feedChanges[$k] = $feedExtra[$k] }
        $feedPath = Join-Path $dir 'feedings.json'
        $feedLog = New-Object System.Collections.ArrayList
        if (Test-Path -LiteralPath $feedPath) {
            $prev = $serializer.DeserializeObject([System.IO.File]::ReadAllText($feedPath, $script:AccUtf8))
            if ($prev -is [System.Collections.IEnumerable] -and -not ($prev -is [string]) -and -not ($prev -is [System.Collections.IDictionary])) { foreach ($e in $prev) { [void]$feedLog.Add($e) } }
        }
        [void]$feedLog.Add([ordered]@{ at = $now; sourceTime = $snapTime; known = $feedKnown; changes = $feedChanges; invigorated = $invigorated })
        while ($feedLog.Count -gt 500) { $feedLog.RemoveAt(0) }
        Write-PantheonJsonFile -Path $feedPath -Json ($serializer.Serialize($feedLog.ToArray()))
    }
    if ($delta.Count -gt 0 -or $invigorated.Count -gt 0 -or -not $hadOldSummary -or $loadoutChanged) {
        $record = [ordered]@{ at = $now; sourceTime = $snapTime; source = $Source; first = (-not $hadOldSummary); changes = $delta }
        if ($invigorated.Count -gt 0) { $record.invigorated = $invigorated }
        if ($loadoutChanged) { $record.loadout = $loadout }
        [System.IO.File]::WriteAllText((Join-Path $historyDir ("$now.json")), ($serializer.Serialize($record)), $script:AccUtf8)
    }
    if ($loadoutChanged) { Write-PantheonJsonFile -Path $loadoutPath -Json $loadoutJson }
    Write-PantheonJsonFile -Path (Join-Path $dir 'summary.json') -Json ($serializer.Serialize($summary))

    # Account list and meta.
    $accounts = @(Get-PantheonAccounts -Settings $Settings)
    $existing = @($accounts | Where-Object { $_.key -eq $key })
    $name = 'Account (MR ' + $(if ($inventory.ContainsKey('PlayerLevel')) { $inventory['PlayerLevel'] } else { '?' }) + ')'
    # (BH2-012) A name the player chose is kept; the default one follows the mastery rank. A list from before
    # 'named' was kept: a name that is not of the default's form was chosen.
    $chosen = $false
    if ($existing.Count -gt 0 -and $existing[0].name) {
        $wasNamed = $null -ne $existing[0].PSObject.Properties['named']
        $chosen = $(if ($wasNamed) { [bool]$existing[0].named } else { [string]$existing[0].name -notmatch '^Account \(MR [0-9?]+\)$' })
        if ($chosen) { $name = $existing[0].name }
    }
    # (2026-12-19, data convergence step 1a) The times, the same in meta.json and in history (see "Which time means what"
    # in docs/reference/data-sources.md section 7): sourceTime is when the data was made (the game's sync time, else the
    # file's time, else now: the snapshot's time, as each history record has it); fileTime is the file's own time (0 for
    # a pasted import); importedAt is when Pantheon read it. Merge chooses values by sourceTime, never by importedAt.
    $meta = [ordered]@{ key = $key; name = $name; source = $Source; importedAt = $now; sourceTime = $snapTime; fileTime = $SourceTime; mr = $(if ($inventory.ContainsKey('PlayerLevel')) { [int]$inventory['PlayerLevel'] } else { $null }) }
    if ($chosen) { $meta.named = $true }
    # (2026-12-18) When DE's public profile was last read (Pantheon.Profile.psm1) is kept: each import used to drop it,
    # so the page never saw a new reading and the daily check went on comparing an old one (asked: "Correct these issues").
    if ($existing.Count -gt 0 -and $null -ne $existing[0].PSObject.Properties['profileAt'] -and $existing[0].profileAt) { $meta.profileAt = $existing[0].profileAt }
    $accounts = @($accounts | Where-Object { $_.key -ne $key }) + @([pscustomobject]$meta)
    Save-PantheonAccountList -Settings $Settings -Accounts $accounts
    Write-PantheonJsonFile -Path (Join-Path $dir 'meta.json') -Json ($meta | ConvertTo-Json)
    return [pscustomobject]@{ ok = $true; problem = ''; key = $key; changed = $delta.Count; importedAt = $now }
}

function Import-PantheonAlecaFile {
    # Reads, decrypts and imports AlecaFrame's cache. Read only.
    param($Settings)
    $path = Get-PantheonAlecaPath
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return [pscustomobject]@{ ok = $false; problem = 'AlecaFrame inventory file not found'; key = $null; changed = 0 } }
    $info = Get-Item -LiteralPath $path
    if ($info.Length -gt $script:MaxInventoryBytes) { return [pscustomobject]@{ ok = $false; problem = 'AlecaFrame inventory file is unexpectedly large'; key = $null; changed = 0 } }
    try {
        $bytes = [System.IO.File]::ReadAllBytes($path)
        $text = Unprotect-PantheonAlecaBytes -Bytes $bytes
    } catch { return [pscustomobject]@{ ok = $false; problem = 'Could not read AlecaFrame''s file: ' + $_.Exception.Message; key = $null; changed = 0 } }
    return (Import-PantheonInventory -Settings $Settings -Text $text -Source 'aleca' -SourceTime ([DateTimeOffset]$info.LastWriteTimeUtc).ToUnixTimeMilliseconds())
}

function Get-PantheonAccountFile {
    # Path of an account's stored file; refuses anything but a 64-hex key and known names.
    param($Settings, [string]$Key, [string]$Name)
    if ($Key -notmatch '^[0-9a-f]{64}$' -or @('inventory.json', 'summary.json', 'meta.json', 'source-de-profile.json', 'infusions.json', 'feedings.json', 'profile-lists.json') -notcontains $Name) { return $null }
    $path = Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) $Name
    if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
    return $null
}

function Get-PantheonAccountHistory {
    param($Settings, [string]$Key, [int]$Limit = 50)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return @() }
    $dir = Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'history'
    if (-not (Test-Path -LiteralPath $dir)) { return @() }
    $files = @(Get-ChildItem -LiteralPath $dir -Filter '*.json' | Sort-Object { [long]$_.BaseName } -Descending | Select-Object -First $Limit)
    return @($files | ForEach-Object { Read-PantheonJsonFile -Path $_.FullName } | Where-Object { $_ })
}

function Set-PantheonAccountName {
    param($Settings, [string]$Key, [string]$Name)
    $accounts = @(Get-PantheonAccounts -Settings $Settings)
    $hit = @($accounts | Where-Object { $_.key -eq $Key })
    if ($hit.Count -eq 0) { return $false }
    $hit[0].name = $Name
    # (BH2-012) Marked as the player's own, so a later import keeps it rather than the "Account (MR n)" default.
    $hit[0] | Add-Member -NotePropertyName named -NotePropertyValue $true -Force
    Save-PantheonAccountList -Settings $Settings -Accounts $accounts
    return $true
}

# Shared helpers reused by other sources (e.g. Pantheon.Profile.psm1) so every source derives the same
# account key and writes files the same safe way.
Export-ModuleMember -Function Get-PantheonBoosterLog, Add-PantheonBoosterSpans, Update-PantheonBoosterLogFromInventory, ConvertTo-PantheonBoosterMs, Import-PantheonInventory,Import-PantheonAlecaFile, Get-PantheonAlecaPath, Get-PantheonAccounts, Get-PantheonAccountFile, Get-PantheonAccountHistory, Set-PantheonAccountName, Unprotect-PantheonAlecaBytes, Get-PantheonAccountKey, New-PantheonSerializer, Get-PantheonAccountsRoot, Save-PantheonAccountList, Write-PantheonJsonFile, Read-PantheonJsonFile, Get-PantheonBytesMark, ConvertFrom-PantheonJsonBytes, Get-PantheonNowMsA, Get-PantheonActiveLoadout, Get-PantheonInventorySyncTime, Get-PantheonOid, Get-PantheonInventorySummary
