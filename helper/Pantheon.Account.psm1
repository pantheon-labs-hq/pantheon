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
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # a written file put on the disk itself; how many damaged copies stay
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Faults.psm1')   # (2026-12-26) a failure that stops nothing is told, not swallowed

$script:AccUtf8 = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move (Move-PantheonFileIntoPlace)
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

function Read-PantheonImportLog {
    # (2026-12-27) A log the import adds to (infusions.json, feedings.json) as a list of its entries. One that is damaged is
    # kept aside (<name>.unreadable-<ms>) and the copy from before its last save put in its place, or none when that does not
    # read either. It used to throw here, so the import was undone, and so was every one after it: the account stood still.
    param([string]$Path, $Serializer)
    $out = New-Object System.Collections.ArrayList
    foreach ($try in 1, 2) {
        $text = Read-PantheonFileSteady -Path $Path
        if ($null -eq $text) { break }
        $list = $null; try { $list = $Serializer.DeserializeObject($text) } catch { }
        if ($list -is [array]) { foreach ($e in $list) { [void]$out.Add($e) }; break }
        [System.IO.File]::Copy($Path, $Path + '.unreadable-' + (Get-PantheonNowMsA), $true)
        Limit-PantheonAsideFiles -Path $Path
        if ($try -eq 1 -and [System.IO.File]::Exists($Path + '.prev')) { [System.IO.File]::Copy($Path + '.prev', $Path, $true) } else { [System.IO.File]::Delete($Path); break }
        Add-PantheonAccountNote ([System.IO.Path]::GetFileName($Path) + ' could not be read: it is kept aside, and Pantheon goes on from the copy before it')
    }
    return , $out
}

function Get-PantheonAccountsRoot { param($Settings) return (Join-Path $Settings.DataRoot 'accounts') }

function Get-PantheonBytesMark {
    # (2026-12-15) A mark of some bytes: the same mark, the same bytes (their SHA-256).
    param([byte[]]$Bytes)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return [Convert]::ToBase64String($sha.ComputeHash($Bytes)) } finally { $sha.Dispose() }
}

function Get-PantheonStreamMark {
    # (2026-12-25, memory) The mark Get-PantheonBytesMark gives the bytes from where -Stream stands to its end, read a
    # piece at a time: a file's mark without the whole file in memory (arrays over 85 KB stay until a full collection).
    param($Stream)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return [Convert]::ToBase64String($sha.ComputeHash([System.IO.Stream]$Stream)) } finally { $sha.Dispose() }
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
    # (2026-12-23, the file never missing) Read with Read-PantheonFileSteady: a file being put in place is waited for
    # a moment, never taken for one that is not there.
    # (2026-12-25, memory) -MarkOnly: told as with -TellOnly, but the mark is taken from the file a piece at a time and the
    # bytes are not kept in the entry: for a reader that only asks whether the file is the one it met before.
    param([string]$Path, $Told = $null, [switch]$TellOnly, [switch]$MarkOnly)
    if ($null -ne $Told) {
        $one = @{ path = $Path; mark = 'none'; bytes = $null; data = $null }
        [void]$Told.Add($one)
        if (Test-PantheonFileGone -Path $Path) { return $null }
        $one.mark = 'unread:' + [guid]::NewGuid().ToString('N')
        if ($MarkOnly) {
            $fileMark = $null
            try { $fileMark = Read-PantheonFileSteady -Path $Path -Mark } catch { return $null }
            $one.mark = $(if ($null -eq $fileMark) { 'none' } else { [string]$fileMark })
            return $null
        }
        $bytes = $null
        try { $bytes = Read-PantheonFileSteady -Path $Path -Bytes } catch { return $null }
        if ($null -eq $bytes) { $one.mark = 'none'; return $null }
        try { $one.mark = Get-PantheonBytesMark -Bytes $bytes } catch { }
        if ($TellOnly) { $one.bytes = $bytes; return $null }
        try { return ((Get-PantheonBytesText -Bytes $bytes) | ConvertFrom-Json) } catch { return $null }
    }
    $text = $null
    try { $text = Read-PantheonFileSteady -Path $Path } catch { return $null }
    if ($null -eq $text) { return $null }
    try { return ($text | ConvertFrom-Json) } catch { return $null }
}

# ---- (2026-12-23, the file never missing) A whole file put in place in one step, and read without taking a moment's
# refusal for no file ----
# File.Replace (Windows' ReplaceFile) is two steps for anyone looking: the old file is renamed to the backup name, then
# the new one to the file's name, and between the two there is no file. Tried on a made-up file with a separate
# process looking as fast as it could: missing during 995 to 998 of 1,000 writes (and with no backup name too, 1,000
# of 1,000); a reader through Read-PantheonJsonFile got "no file" during 980 of them. Windows' replacing move
# (MoveFileEx with MOVEFILE_REPLACE_EXISTING, which Microsoft.VisualBasic's FileSystem.MoveFile calls when told to
# overwrite, as the mission ledger has since 2026-12-15) is one step: missing during none of 1,000. It refuses an
# opener in the very moment of the move (32, a sharing violation, during ~700 of 1,000 writes for a reader looking
# without pause), and refuses the move while someone opens the file (5), so both sides try again for a moment.
$script:JsonReadTries = 10       # a file that refuses an opener (being put in place, held for a moment) is tried this many times...
$script:JsonReadTriesShort = 4   # ...on the helper's own thread (Test-PantheonShortWaits)...
$script:JsonReadWaitMs = 20      # ...this far apart; also how far apart a file not there is looked for again
$script:JsonLookAgain = 3        # a file not there while its .prev or a .part of it is beside it: looked for again this many times

function Test-PantheonFileBeingWritten {
    # $true when -Path's .prev or a .part of it (<name>.<hex>.part) is beside it: a writer may be putting it in place.
    param([string]$Path)
    if ([System.IO.File]::Exists($Path + '.prev')) { return $true }
    $dir = [System.IO.Path]::GetDirectoryName($Path)
    if (-not $dir -or -not [System.IO.Directory]::Exists($dir)) { return $false }
    foreach ($f in [System.IO.Directory]::EnumerateFiles($dir, [System.IO.Path]::GetFileName($Path) + '.*.part')) { return $true }
    return $false
}

function Test-PantheonFileGone {
    # $true when -Path is not there. Not there while it may be being put in place (Test-PantheonFileBeingWritten), it is
    # looked for again JsonLookAgain times, JsonReadWaitMs apart, before that is believed. Never throws.
    param([string]$Path)
    if ([System.IO.File]::Exists($Path)) { return $false }
    for ($i = 0; $i -lt $script:JsonLookAgain; $i++) {
        $maybe = $false
        try { $maybe = Test-PantheonFileBeingWritten -Path $Path } catch { $maybe = $false }
        if (-not $maybe) { return $true }
        Start-Sleep -Milliseconds $script:JsonReadWaitMs
        if ([System.IO.File]::Exists($Path)) { return $false }
    }
    return $true
}

function Read-PantheonFileSteady {
    # The file's text (as File.ReadAllText with the module's UTF-8), or with -Bytes its bytes, or with -Mark the mark of
    # its bytes (Get-PantheonBytesMark's, read a piece at a time: Get-PantheonStreamMark); $null when it is not
    # there (Test-PantheonFileGone). One that refuses the opener (32, 33; 5) is tried again JsonReadTries times,
    # JsonReadWaitMs apart, then the last error is thrown: a file that is there is never given as no file.
    param([string]$Path, [switch]$Bytes, [switch]$Mark)
    $tries = $(if (Test-PantheonShortWaits) { $script:JsonReadTriesShort } else { $script:JsonReadTries })
    for ($i = 1; ; $i++) {
        if (Test-PantheonFileGone -Path $Path) { return $null }
        try {
            if ($Bytes) { return , ([System.IO.File]::ReadAllBytes($Path)) }
            if ($Mark) {
                # opened as ReadAllBytes opens it: others may read it meanwhile, nobody may write it
                $fs = [System.IO.FileStream]::new($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::Read, 16384)
                try { return (Get-PantheonStreamMark -Stream $fs) } finally { $fs.Dispose() }
            }
            return ([System.IO.File]::ReadAllText($Path, $script:AccUtf8))
        } catch {
            # (one catch clause, the kind asked inside: see the code rule in Test-Pantheon.ps1) Gone between the look
            # and the open: looked for again; refused: tried again; anything else is thrown.
            $ex = $_.Exception.GetBaseException()
            $gone = ($ex -is [System.IO.FileNotFoundException] -or $ex -is [System.IO.DirectoryNotFoundException])
            if ($i -ge $tries -or -not ($gone -or $ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }
            if (-not $gone) { Start-Sleep -Milliseconds $script:JsonReadWaitMs }
        }
    }
}

function Move-PantheonFileIntoPlace {
    # -Part put in -Path's place in one step (Windows' replacing move, also when there is no file yet). With -Prev, the
    # file it replaces is copied to -Prev first (to a .part of its own, itself moved into place in one step), so the
    # .prev is whole too. Throws what Windows gives: 32 or 5 while another program has the file open or opens it just
    # then (the caller tries again), 1, 50 or 87 on a drive that cannot (the caller writes the old way).
    param([string]$Part, [string]$Path, [string]$Prev = '')
    if ($Prev -and [System.IO.File]::Exists($Path)) {
        $pp = $Prev + '.' + [Guid]::NewGuid().ToString('N').Substring(0, 12) + '.part'
        try {
            [System.IO.File]::Copy($Path, $pp, $true)
            [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($pp, $Prev, $true)
        } finally {
            if ([System.IO.File]::Exists($pp)) { try { [System.IO.File]::Delete($pp) } catch { } }
        }
    }
    [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($Part, $Path, $true)
}

function Read-PantheonOldSummary {
    # (0.1.89, the import's garbage) The previous summary: @{ values = a hashtable of key -> [long] (empty when there is
    # none or it cannot be read); had = whether there was one, as the import's first-import test always took it (a
    # ConvertFrom-Json result that is true) }. Read with the serializer into a dictionary when it is the usual summary, a flat object whose
    # keys are all printable ASCII and whose values are whole numbers (~3 MB and ~10 ms instead of ~8 MB and ~30 ms
    # for ConvertFrom-Json and a walk of its properties). Anything else is read as before, so every summary gives
    # what it gave: two keys differing only in case made ConvertFrom-Json fail, which reads as no previous summary
    # (a first import), and so it still does here.
    # (2026-12-27) A summary that is damaged (cut short, or zeros after a power cut) gives its .prev; one held open by another
    # program makes the import wait for its next try. Both were taken for no summary: a first import, its history record
    # listing the whole account as gained.
    param([string]$Path, $Serializer, [switch]$NoPrev)
    $old = @{}
    $text = $null
    try { $text = Read-PantheonFileSteady -Path $Path }
    catch { if ($NoPrev) { return @{ values = $old; had = $false } }; throw 'PantheonAccountsBusy: the account''s summary.json is open in another program' }
    if ($null -eq $text) { return @{ values = $old; had = $false } }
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
    if (-not $oldSummary -and $null -eq $read -and -not $NoPrev) { return (Read-PantheonOldSummary -Path ($Path + '.prev') -Serializer $Serializer -NoPrev) }
    if ($oldSummary) { foreach ($p in $oldSummary.PSObject.Properties) { $old[$p.Name] = [long]$p.Value } }
    return @{ values = $old; had = [bool]$oldSummary }
}

$script:JsonWriteTries = 20     # (2026-12-23) a file a reader holds open is tried again this many times...
$script:JsonWriteWaitMs = 50    # ...this far apart on average (a second in all), then the write fails with the reader's error
$script:JsonWriteTriesShort = 4  # on the helper's own thread: 150 ms in all (Test-PantheonShortWaits), then it fails and the step tries again
$script:ImportWritten = $null   # (2026-12-23) during an import, the files it wrote (Undo-PantheonImportWrites)

function Test-PantheonShortWaits {
    # (2026-12-23) $true on the helper's own runspace (Start-PantheonHelper sets $global:PantheonHelperShortWaits): there a
    # held file or a held accounts lock is waited for only briefly, since the helper answers one ask at a time; the
    # background runspaces (AlecaFrame's import, the EE.log readings, the profile checks) have their own globals and wait
    # longer. Each runspace's modules read their own runspace's global.
    # Read without an error where it is not set: even a silenced one would be listed in $Error, and the EE.log ledger
    # believes no record made while any error was listed (Test-PantheonEeErrorMark).
    $v = $ExecutionContext.SessionState.PSVariable.Get('global:PantheonHelperShortWaits')
    return ($null -ne $v -and $true -eq $v.Value)
}

function Move-PantheonJsonByCopy {
    # The old way, for a drive with no replacing move (1, 50, 87): copied to .prev, removed, the .part moved in (for a
    # moment there is no file, on such a drive only). A move that fails after the remove puts the .prev back, so the
    # file is not left missing.
    param([string]$Part, [string]$Path)
    [System.IO.File]::Copy($Path, $Path + '.prev', $true)
    [System.IO.File]::Delete($Path)
    try { [System.IO.File]::Move($Part, $Path) }
    catch {
        try { if (-not [System.IO.File]::Exists($Path)) { [System.IO.File]::Copy($Path + '.prev', $Path, $false) } } catch { }
        throw
    }
}
# (.part files a stopped run left go at a later start: Remove-PantheonLeftovers in Pantheon.Storage.)

function Write-PantheonJsonFile {
    # Writes via a .part file then puts it in place, keeping the file it replaces as .prev.
    # (2026-12-23, the account import race) Replaced whole (File.Replace, or a move when there is none yet): the file was
    # copied to .prev, removed and the .part moved in its place, so a reader between the two found no file, and a reader
    # holding it open, or a second writer of the same file at the same moment, made the write throw half way (an import
    # then stopped with no meta.json and no list entry). The .part file has a name of its own per write, a file held
    # open is tried again for a moment, and a .part left by a failed write is deleted.
    # (2026-12-23, the file never missing) File.Replace itself left no file for a moment at nearly every write: put in
    # place by Move-PantheonFileIntoPlace instead (see the note above Test-PantheonFileBeingWritten).
    param([string]$Path, [string]$Json)
    $part = $Path + '.' + [Guid]::NewGuid().ToString('N').Substring(0, 12) + '.part'
    $had = [System.IO.File]::Exists($Path)
    try {
        [System.IO.File]::WriteAllText($part, $Json, $script:AccUtf8)
        Write-PantheonFileThrough -Path $part   # on the disk itself before the old file is given up (Pantheon.FilePlace)
        # (2026-12-23) A read-only file or .prev is made writable first (the old Remove-Item -Force coped with it).
        foreach ($ro in $Path, ($Path + '.prev')) { try { if ([System.IO.File]::Exists($ro) -and ([System.IO.File]::GetAttributes($ro) -band [IO.FileAttributes]::ReadOnly)) { [System.IO.File]::SetAttributes($ro, ([System.IO.File]::GetAttributes($ro) -band (-bnot [IO.FileAttributes]::ReadOnly))) } } catch { } }
        $tries = $(if (Test-PantheonShortWaits) { $script:JsonWriteTriesShort } else { $script:JsonWriteTries })
        for ($i = 1; ; $i++) {
            try {
                # (2026-12-23, the file never missing) Put in place in one step, the old file copied to .prev first
                # (Move-PantheonFileIntoPlace): File.Replace left no file for a moment at nearly every write.
                # (one catch clause for each try, the type asked inside: see the code rule in Test-Pantheon.ps1)
                try { Move-PantheonFileIntoPlace -Part $part -Path $Path -Prev ($Path + '.prev') }
                catch {
                    # Only "not supported" (1, 50, 87: a drive that cannot, some network and cloud drives) falls back to
                    # the old way; anything else (32, 33, a file held open or opened just then; 5) is tried again, so a
                    # reader never finds the file missing on an ordinary drive.
                    $ex = $_.Exception
                    while ($ex -is [System.Management.Automation.MethodInvocationException] -and $ex.InnerException) { $ex = $ex.InnerException }
                    $notSupported = ($ex -is [System.PlatformNotSupportedException]) -or (($ex -is [System.IO.IOException]) -and (($ex.HResult -band 0xFFFF) -in 1, 50, 87))
                    if (-not $notSupported) { throw }
                    if ([System.IO.File]::Exists($Path)) { Move-PantheonJsonByCopy -Part $part -Path $Path } else { [System.IO.File]::Move($part, $Path) }
                }
                if ($null -ne $script:ImportWritten) { [void]$script:ImportWritten.Add(@{ path = $Path; had = $had; history = $false }) }
                return
            } catch {
                $ex = $_.Exception
                while ($ex -is [System.Management.Automation.MethodInvocationException] -and $ex.InnerException) { $ex = $ex.InnerException }
                if ($i -ge $tries -or -not ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }
                # (2026-12-25) Never the same wait twice: Windows' sleeps end on one shared tick (about 15.6 ms), so a
                # reader that opens the file at a steady pace could be met at the same moment by every one of the tries.
                Start-Sleep -Milliseconds (Get-Random -Minimum ([int]($script:JsonWriteWaitMs / 5)) -Maximum ([int]($script:JsonWriteWaitMs * 9 / 5) + 1))
            }
        }
    } finally {
        if ([System.IO.File]::Exists($part)) { try { [System.IO.File]::Delete($part) } catch { } }
    }
}

# ---- (2026-12-23, the account import race) One writer at a time of accounts.json and of an account's own files ----
# A named mutex per accounts folder (as the event log's, Pantheon.Events.psm1): an import (by file, from AlecaFrame's
# file in its background runspace), a profile lookup's save, a rename and the repair at start each hold it over their
# whole read-change-write, never over a network call or a page's wait. One that cannot have it within AccountLockWaitMs
# is refused as busy (the result says so, and AlecaFrame's import is tried again), never lost and never skipped
# quietly. A mutex its holder left without letting go (a run stopped) counts as free.
$script:AccountLockWaitMs = 1500   # a background runspace's writer; AlecaFrame's import waits 10 s
$script:AccountLockWaitMsShort = 200   # on the helper's own thread (Test-PantheonShortWaits): busy then, and tried again
# Gaps left, written down (2026-12-23): the mutex is Local\ (one Windows session), so two Windows users sharing one data
# folder are not kept apart; one folder reached by two paths (a junction, subst, a UNC path and a mapped drive, an 8.3
# name) gets two names and two locks; a copy run elevated may make a mutex a plain copy cannot open (access denied, which
# fails the write rather than reading as busy). A lock file held with FileShare.None in the accounts folder would cover
# all three.

function Get-PantheonAccountLockName {
    param($Settings)
    $root = Get-PantheonAccountsRoot -Settings $Settings
    try { $root = [IO.Path]::GetFullPath($root) } catch { }
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $id = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($root.TrimEnd('\').ToLowerInvariant())) | Select-Object -First 16 | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
    return ('Local\PantheonAccounts-' + $id)
}

function Invoke-PantheonAccountLocked {
    # Runs -Do holding the accounts folder's lock, and returns what it gives. Throws 'PantheonAccountsBusy: ...' when the
    # lock is not had within -WaitMs (another writer holds it). Held again by the same thread (a save inside an import)
    # it is simply had: the mutex counts each.
    param($Settings, [scriptblock]$Do, [int]$WaitMs = 0)
    if ($WaitMs -le 0) { $WaitMs = $(if (Test-PantheonShortWaits) { $script:AccountLockWaitMsShort } else { $script:AccountLockWaitMs }) }
    $m = New-Object System.Threading.Mutex($false, (Get-PantheonAccountLockName -Settings $Settings))
    $got = $false
    try {
        try { $got = $m.WaitOne($WaitMs) } catch [System.Threading.AbandonedMutexException] { $got = $true }
        if (-not $got) { throw ('PantheonAccountsBusy: another import or save of the accounts held them for more than ' + $WaitMs + ' ms') }
        return (& $Do)
    } finally {
        if ($got) { try { $m.ReleaseMutex() } catch { } }
        $m.Dispose()
    }
}

function Test-PantheonAccountBusyError {
    param($Err)
    $msg = $(if ($Err -is [System.Management.Automation.ErrorRecord]) { [string]$Err.Exception.Message } else { [string]$Err })
    return ($msg -like 'PantheonAccountsBusy:*')
}

# (2026-12-23) accounts.json open in another program (a backup program, an editor): a busy of its own kind, told as such
$script:AccountListHeldText = 'PantheonAccountsBusy: accounts.json is open in another program'
function Test-PantheonAccountHeldError {
    param($Err)
    $msg = $(if ($Err -is [System.Management.Automation.ErrorRecord]) { [string]$Err.Exception.Message } else { [string]$Err })
    return ($msg -like ($script:AccountListHeldText + '*'))
}

function Get-PantheonAccounts {
    # (2026-12-15) -Told: a list that is told what was read (see Read-PantheonJsonFile).
    # (2026-12-23, the account import race) accounts.json there but not readable (or gone while its .prev is there): the
    # .prev copy is read instead, and $script:AccountListRead says so (Get-PantheonAccountListRead; the helper's start
    # tells it once as a step error). A writer then writes the .prev's accounts with its change, never a list of one.
    # (2026-12-23) A list only held open by another program (a backup, an editor, a reader without share) is not
    # unreadable: it is tried again for a moment (Test-PantheonShortWaits decides how long), and while it stays held the
    # last good reading of it in this runspace is given (else its .prev), with $script:AccountListRead 'held'. Nothing
    # is moved aside or rebuilt for it, and a writer refuses as busy (Save-PantheonAccountList), so the list it would
    # write is never made from an older one.
    param($Settings, $Told = $null)
    $path = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) 'accounts.json'
    $tries = $(if (Test-PantheonShortWaits) { $script:JsonWriteTriesShort } else { $script:JsonWriteTries })
    for ($i = 1; (Test-PantheonFileHeld -Path $path) -and $i -lt $tries; $i++) { Start-Sleep -Milliseconds $script:JsonWriteWaitMs }
    if (Test-PantheonFileHeld -Path $path) {
        $script:AccountListRead = 'held: accounts.json is held open by another program'
        if ($script:AccountListLast -and $script:AccountListLast.path -eq $path) { return @($script:AccountListLast.accounts) }
        $hp = Read-PantheonJsonFile -Path ($path + '.prev')
        if ($hp -and $null -ne $hp.PSObject.Properties['accounts']) { return @($hp.accounts) }
        return @(Get-PantheonFolderAccountEntries -Settings $Settings)
    }
    $list = Read-PantheonJsonFile -Path $path -Told $Told
    if ($list -and $null -ne $list.PSObject.Properties['accounts']) {
        $script:AccountListRead = 'list'
        $script:AccountListLast = @{ path = $path; accounts = @($list.accounts) }
        return @($list.accounts)
    }
    $there = [IO.File]::Exists($path)
    $prev = Read-PantheonJsonFile -Path ($path + '.prev')
    if ($prev -and $null -ne $prev.PSObject.Properties['accounts']) {
        $script:AccountListRead = $(if ($there) { 'prev: accounts.json could not be read' } else { 'prev: accounts.json was not there' })
        # Accounts added since the .prev was written come from their folders.
        $had = @{}; foreach ($p in @($prev.accounts)) { if ($p -and $null -ne $p.PSObject.Properties['key']) { $had[[string]$p.key] = $true } }
        # (Iris's reading of cb4596c6) only the folders the .prev lacks are read
        return @(@($prev.accounts) + @(Get-PantheonFolderAccountEntries -Settings $Settings -Skip $had | Where-Object { -not $had.ContainsKey([string]$_.key) }))
    }
    $script:AccountListRead = $(if ($there) { 'unreadable: accounts.json and its .prev could not be read' } else { 'none' })
    # The account folders on disk are the second source: with no list to read, each folder's meta.json (or the profile's
    # source-de-profile.json) gives its entry, so a writer never writes a list of one over the others.
    return @(Get-PantheonFolderAccountEntries -Settings $Settings)
}

# (2026-12-23, Iris's reading of cb4596c6) An account folder's own file read for the list: @{ state = 'good' | 'none' |
# 'bad' | 'held'; value; why }. Held is only a moment's hold, Windows' 32 or 33 (another program has it open) past the
# read's tries: the list is then busy, never written without that account. Anything else that refuses the read for good
# (an access denial, a fault) is 'bad', like a damaged file: the folder's entry is left out and told
# ($script:AccountFolderSkipped), and the list is not made to fail for every reader.
$script:AccountFolderSkipped = New-Object System.Collections.ArrayList
function Read-PantheonAccountFolderFile {
    param([string]$Path)
    $text = $null
    try { $text = Read-PantheonFileSteady -Path $Path }
    catch {
        $ex = $_.Exception.GetBaseException()
        if ($ex -is [System.IO.IOException] -and (($ex.HResult -band 0xFFFF) -in 32, 33)) { return @{ state = 'held'; value = $null; why = 'open in another program' } }
        return @{ state = 'bad'; value = $null; why = [string]$ex.Message }
    }
    if ($null -eq $text) { return @{ state = 'none'; value = $null; why = '' } }
    try { return @{ state = 'good'; value = ($text | ConvertFrom-Json); why = '' } } catch { return @{ state = 'bad'; value = $null; why = 'not readable as JSON' } }
}

function Get-PantheonFolderAccountEntry {
    # One account folder's list entry from its own files: meta.json, else source-de-profile.json; $null when neither.
    param($Settings, [string]$Key)
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key
    # (2026-12-23, Iris's reading of 582072d3) A file another program holds past the read's tries is not "not there": the
    # entries feed a list that is saved, so busy is thrown (Test-PantheonAccountBusyError) instead of a wrong or missing entry.
    # (Iris's reading of cb4596c6) Only for a moment's hold (Read-PantheonAccountFolderFile); a file that cannot be read
    # for good is left out and told, as a damaged one always was.
    $m = Read-PantheonAccountFolderFile -Path (Join-Path $dir 'meta.json')
    if ($m.state -eq 'held') { throw 'PantheonAccountsBusy: an account''s meta.json is open in another program' }
    if ($m.state -eq 'bad') { [void]$script:AccountFolderSkipped.Add(('meta.json of the account ' + $Key.Substring(0, 6) + '...: ' + $m.why)) }
    $meta = $m.value
    if ($meta -and $null -ne $meta.PSObject.Properties['key'] -and $meta.key -eq $Key) { return $meta }
    $d = Read-PantheonAccountFolderFile -Path (Join-Path $dir 'source-de-profile.json')
    if ($d.state -eq 'held') { throw 'PantheonAccountsBusy: an account''s source-de-profile.json is open in another program' }
    $de = $d.value
    if ($de -and $null -ne $de.PSObject.Properties['fetchedAt']) {
        $mr = $(if ($null -ne $de.PSObject.Properties['masteryRank']) { $de.masteryRank } else { $null })
        return [pscustomobject][ordered]@{ key = $Key; name = 'Account (MR ' + $(if ($null -ne $mr) { $mr } else { '?' }) + ')'; source = 'de-profile'; importedAt = [long]$de.fetchedAt; profileAt = [long]$de.fetchedAt; mr = $mr }
    }
    # (after 0.1.92, Iris's reading of dd304461) A folder whose own files are there but cannot be read is kept in the list
    # as a stand-in entry (source 'unreadable', the profile's shape, never the newest), so a writer in a fallback (an
    # import, a rename, a profile save with accounts.json unreadable) never saves the list without it. Its next import,
    # or the start's repair once its meta.json reads, puts its own entry in its place.
    if ($m.state -eq 'bad' -or $d.state -eq 'bad') {
        return [pscustomobject][ordered]@{ key = $Key; name = 'Account (its files could not be read)'; source = 'unreadable'; importedAt = 0L; profileAt = 0L; mr = $null }
    }
    return $null
}

function Get-PantheonFolderAccountEntries {
    # -Skip: keys whose folders are not read (the .prev already has them).
    param($Settings, $Skip = $null)
    $root = Get-PantheonAccountsRoot -Settings $Settings
    $out = New-Object System.Collections.ArrayList
    $script:AccountFolderSkipped.Clear()
    # (2026-12-23) no folder yet: nothing, and no entry in $Error (the ledger believes no record made while one is listed)
    if (-not [IO.Directory]::Exists($root)) { return @($out) }
    foreach ($d in @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^[0-9a-f]{64}$' })) {
        if ($null -ne $Skip -and $Skip.ContainsKey([string]$d.Name)) { continue }
        $e = Get-PantheonFolderAccountEntry -Settings $Settings -Key $d.Name
        if ($e) { [void]$out.Add($e) }
    }
    return @($out)
}

$script:AccountListRead = ''
$script:AccountListLast = $null   # (2026-12-23) the last good reading of accounts.json in this runspace: @{ path; accounts }

function Test-PantheonFileHeld {
    # $true when the file is there but another program holds it so that it cannot be read (a sharing violation, 32/33).
    param([string]$Path)
    if (-not [IO.File]::Exists($Path)) { return $false }
    try { $fs = [IO.File]::Open($Path, [IO.FileMode]::Open, [IO.FileAccess]::Read, ([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)); $fs.Dispose(); return $false }
    catch {
        $ex = $_.Exception
        while ($ex -is [System.Management.Automation.MethodInvocationException] -and $ex.InnerException) { $ex = $ex.InnerException }
        if ($ex -is [System.IO.FileNotFoundException] -or -not ($ex -is [System.IO.IOException])) { return $false }
        $hr = $ex.HResult -band 0xFFFF
        return ($hr -eq 32 -or $hr -eq 33)
    }
}

function Get-PantheonAccountListRead {
    # How the last Get-PantheonAccounts in this runspace read the list: 'list', 'none', 'prev: <why>' or 'unreadable: <why>'.
    return $script:AccountListRead
}

function Test-PantheonAccountListReadable {
    param([string]$Path)
    if (-not [IO.File]::Exists($Path)) { return $true }
    # (a list only held open by a reader is not unreadable: it is not moved aside)
    $text = $null
    # a file that cannot be read now (held, refused) is not moved aside for it; anything else (out of memory on a huge
    # broken file, not supported) is not taken for "readable" either: it goes on up, and nothing is replaced
    try { $text = [IO.File]::ReadAllText($Path, $script:AccUtf8) }
    catch {
        $ex = $_.Exception
        while ($ex -is [System.Management.Automation.MethodInvocationException] -and $ex.InnerException) { $ex = $ex.InnerException }
        if ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException]) { return $true }
        throw
    }
    $l = $null; try { $l = $text | ConvertFrom-Json } catch { }
    return [bool]($l -and $null -ne $l.PSObject.Properties['accounts'])
}

function Save-PantheonAccountList {
    # (2026-12-23) Under the accounts' lock; a caller that read the list to change it holds the lock over both,
    # so two writers never lose each other's entry.
    param($Settings, $Accounts)
    $root = Get-PantheonAccountsRoot -Settings $Settings
    Invoke-PantheonAccountLocked -Settings $Settings -Do {
        if (-not (Test-Path -LiteralPath $root)) { New-Item -ItemType Directory -Path $root -Force | Out-Null }
        $listPath = Join-Path $root 'accounts.json'
        # (2026-12-23) A list read while it was held open came from an older reading: not written over the real one.
        if ($script:AccountListRead -like 'held:*' -or (Test-PantheonFileHeld -Path $listPath)) { throw $script:AccountListHeldText }
        # (2026-12-23) A list that could not be read is kept aside (accounts.json.unreadable-<ms>), not made the .prev
        # over a good one: the .prev stays what it was.
        if (-not (Test-PantheonAccountListReadable -Path $listPath)) {
            try { [IO.File]::Move($listPath, $listPath + '.unreadable-' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()); Limit-PantheonAsideFiles -Path $listPath } catch { }
        }
        Write-PantheonJsonFile -Path $listPath -Json (([ordered]@{ accounts = @($Accounts) }) | ConvertTo-Json -Depth 4)
    }
}

function Copy-PantheonChosenName {
    # A name the player chose (a rename writes it in accounts.json only, never in meta.json) carried from the list entry
    # being replaced to the one taking its place, as an import and a profile save carry it.
    param($From, $To)
    if ($null -eq $From.PSObject.Properties['named'] -or -not $From.named -or $null -eq $From.PSObject.Properties['name'] -or -not $From.name) { return }
    $To | Add-Member -NotePropertyName name -NotePropertyValue ([string]$From.name) -Force
    $To | Add-Member -NotePropertyName named -NotePropertyValue $true -Force
}

function Repair-PantheonAccountEntry {
    # (2026-12-23, the account import race) An account left half imported (its inventory.json there, but no meta.json,
    # or no entry in accounts.json, or only a profile's entry): before this, such an account stayed out of the list (the
    # page never showed it) until its next import, and a profile lookup in between listed it as a profile-only
    # account, so the baseline saw one source. Put right here, under the accounts' lock: meta.json made again from the
    # newest history record and the inventory (the name the player chose, and the profile's time, kept from the list),
    # and the list entry made from meta.json. Nothing is deleted, history and every file are kept. Returns what it
    # did ('' for nothing).
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return '' }
    return (Invoke-PantheonAccountLocked -Settings $Settings -Do {
        $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key
        $invPath = Join-Path $dir 'inventory.json'
        $accounts = @(Get-PantheonAccounts -Settings $Settings)
        $entry = @($accounts | Where-Object { $_.key -eq $Key }) | Select-Object -First 1
        if (-not [IO.File]::Exists($invPath)) {
            # No inventory (a profile-only account): only a missing list entry is put right, from its own files; (after
            # 0.1.92) and a stand-in entry, once its own files read again.
            $standIn = $entry -and $null -ne $entry.PSObject.Properties['source'] -and [string]$entry.source -eq 'unreadable'
            if ($entry -and -not $standIn) { return '' }
            $fe = Get-PantheonFolderAccountEntry -Settings $Settings -Key $Key
            if (-not $fe -or ($null -ne $fe.PSObject.Properties['source'] -and [string]$fe.source -eq 'unreadable')) { return '' }
            if ($standIn) { Copy-PantheonChosenName -From $entry -To $fe }
            Save-PantheonAccountList -Settings $Settings -Accounts (@($accounts | Where-Object { $_.key -ne $Key }) + @($fe))
            return $(if ($standIn) { 'list entry made from its own files (it was a stand-in)' } else { 'list entry made again from its own files' })
        }
        $did = New-Object System.Collections.ArrayList
        $metaPath = Join-Path $dir 'meta.json'
        # (2026-12-23, Iris's reading of 582072d3) held past the read's tries: busy, never put back from the .prev or made
        # again over a good meta.json that was only held
        # (Iris's reading of cb4596c6) busy only for a moment's hold; a file that cannot be read for good is put right
        # as a damaged one (its write then fails on its own, told by the start)
        $metaRead = Read-PantheonAccountFolderFile -Path $metaPath
        if ($metaRead.state -eq 'held') { throw 'PantheonAccountsBusy: an account''s meta.json is open in another program' }
        $meta = $metaRead.value
        # (2026-12-23) meta.json missing or unreadable: its .prev (a whole earlier meta, with the chosen name, fileTime and
        # mr) is put back first when it reads and is this account's.
        if (-not $meta) {
            $mp = Read-PantheonJsonFile -Path ($metaPath + '.prev')
            if ($mp -and $null -ne $mp.PSObject.Properties['key'] -and $mp.key -eq $Key) {
                Write-PantheonJsonFile -Path $metaPath -Json ($mp | ConvertTo-Json)
                [void]$did.Add('meta.json put back from its .prev')
                $meta = Read-PantheonJsonFile -Path $metaPath
            }
        }
        if (-not $meta) {
            $rec = $null
            $histDir = Join-Path $dir 'history'
            if (Test-Path -LiteralPath $histDir) {
                $newest = @(Get-ChildItem -LiteralPath $histDir -Filter '*.json' -File | Where-Object { $_.BaseName -match '^\d{1,15}$' } | Sort-Object { [long]$_.BaseName } -Descending | Select-Object -First 1)
                if ($newest.Count) { $rec = Read-PantheonJsonFile -Path $newest[0].FullName }
            }
            $inv = Read-PantheonJsonFile -Path $invPath
            $mr = $(if ($inv -and $null -ne $inv.PSObject.Properties['PlayerLevel']) { [int]$inv.PlayerLevel } else { $null })
            $at = $(if ($rec -and $null -ne $rec.PSObject.Properties['at'] -and $rec.at) { [long]$rec.at } else { [DateTimeOffset]::new([IO.File]::GetLastWriteTimeUtc($invPath)).ToUnixTimeMilliseconds() })
            $src = $(if ($rec -and $null -ne $rec.PSObject.Properties['source'] -and $rec.source -in 'aleca', 'json') { [string]$rec.source } else { 'json' })
            $st = $(if ($rec -and $null -ne $rec.PSObject.Properties['sourceTime'] -and $rec.sourceTime) { [long]$rec.sourceTime } else { $at })
            $meta = [ordered]@{ key = $Key; name = 'Account (MR ' + $(if ($null -ne $mr) { $mr } else { '?' }) + ')'; source = $src; importedAt = $at; sourceTime = $st; fileTime = 0; mr = $mr }
            if ($entry -and $null -ne $entry.PSObject.Properties['named'] -and $entry.named -and $entry.name) { $meta.name = [string]$entry.name; $meta.named = $true }
            if ($entry -and $null -ne $entry.PSObject.Properties['profileAt'] -and $entry.profileAt) { $meta.profileAt = [long]$entry.profileAt }
            $meta.repairedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            Write-PantheonJsonFile -Path $metaPath -Json ($meta | ConvertTo-Json)
            [void]$did.Add('meta.json made again')
            $meta = Read-PantheonJsonFile -Path $metaPath
        }
        $entrySource = $(if ($entry -and $null -ne $entry.PSObject.Properties['source']) { [string]$entry.source } else { '' })
        if (-not $entry -or $entrySource -eq 'unreadable' -or ($entrySource -eq 'de-profile' -and [string]$meta.source -ne 'de-profile')) {
            $new = $meta.PSObject.Copy()
            if ($entry -and $null -ne $entry.PSObject.Properties['profileAt'] -and $entry.profileAt) { $new | Add-Member -NotePropertyName profileAt -NotePropertyValue ([long]$entry.profileAt) -Force }
            if ($entry) { Copy-PantheonChosenName -From $entry -To $new }
            Save-PantheonAccountList -Settings $Settings -Accounts (@($accounts | Where-Object { $_.key -ne $Key }) + @($new))
            [void]$did.Add($(if ($entry) { 'list entry made from meta.json (it was a profile''s)' } else { 'list entry made again' }))
        }
        return ($did -join ', ')
    })
}

function Repair-PantheonHalfImports {
    # (2026-12-23) At start: every account folder with an inventory put right (Repair-PantheonAccountEntry). Returns
    # @{ repaired = @(@{ key; did }); problem } (a busy lock or a fault is told, never thrown).
    param($Settings)
    $out = [ordered]@{ repaired = @(); problem = '' }
    $root = Get-PantheonAccountsRoot -Settings $Settings
    if (-not (Test-Path -LiteralPath $root)) { return $out }
    # The list read as the start found it; not read from accounts.json itself, it is written again now (from the .prev and
    # the folders, Get-PantheonAccounts), under the lock, so every reader after the start finds it whole.
    # (2026-12-23, Iris's reading of cb4596c6) This first step fails softly: a busy folder or any fault is told and the
    # start goes on (the repair is tried again at the next start), never thrown before the folders' own tries.
    $script:AccountFolderSkipped.Clear()
    $how = ''
    try {
        $how = Invoke-PantheonAccountLocked -Settings $Settings -Do {
            $now = @(Get-PantheonAccounts -Settings $Settings)
            $h = Get-PantheonAccountListRead
            if ($h -ne 'list' -and $h -notlike 'held:*' -and $now.Count) { Save-PantheonAccountList -Settings $Settings -Accounts $now }
            $h
        }
    } catch { $out.problem = 'The account list could not be checked at start: ' + $_.Exception.Message; return $out }
    $skippedAtStart = @($script:AccountFolderSkipped)
    if ($how -eq 'none' -and [IO.File]::Exists((Join-Path $root 'accounts.json'))) { $how = 'made: accounts.json was not there' }
    # (a list held open by another program is left as it is: not rebuilt, and the folder repairs below wait for the next start)
    if ($how -like 'held:*') { $out.problem = 'The account list was held open by another program at start; it was left as it was'; return $out }
    if ($how -like 'prev:*' -or $how -like 'unreadable:*') { $out.problem = 'The account list ' + $(if ($how -like 'prev:*') { 'was read from its previous copy (' + $how.Substring(6) + ')' } else { 'could not be read; it was made from the account folders (' + $how.Substring(12) + ')' }) }
    elseif ($how -like 'made:*') { $out.problem = 'The account list was not there; it was made from the account folders' }
    $list = New-Object System.Collections.ArrayList
    foreach ($d in @(Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^[0-9a-f]{64}$' })) {
        try { $did = Repair-PantheonAccountEntry -Settings $Settings -Key $d.Name; if ($did) { [void]$list.Add([ordered]@{ key = $d.Name; did = $did }) } }
        catch { $out.problem = (@($out.problem, ('An account could not be checked at start: ' + $_.Exception.Message)) | Where-Object { $_ }) -join '; ' }
    }
    $out.repaired = @($list)
    if ($skippedAtStart.Count) { $out.problem = (@($out.problem, ('An account folder could not be read; it is listed as a stand-in until it reads: ' + ($skippedAtStart -join '; '))) | Where-Object { $_ }) -join '; ' }
    return $out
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

# (2026-12-25, asked: "show the active hex overrides ... when you're doing missions in 1999 missions") The Hex Overrides
# taken this calendar year, accounts/<key>/calendar.json: { year, at, upgrades: [paths] }. A small file of its own, so the
# overlay never has to take the whole inventory apart during a mission. year is the calendar year the game counts
# (CalendarProgress.Iteration, the world state's YearIteration): the overrides end with it. at is the snapshot's time.
function Get-PantheonCalendarTakenPath { param($Settings, [string]$Key) return (Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'calendar.json') }

function Update-PantheonCalendarTakenFromInventory {
    # Written at each import that carries the calendar; one without it leaves what was known. An override taken twice is
    # listed twice (its effect stacks). Returns whether it was written.
    param($Settings, [string]$Key, $Inventory, [long]$SnapTime)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $false }
    if (-not ($Inventory -is [System.Collections.IDictionary]) -or -not $Inventory.ContainsKey('CalendarProgress')) { return $false }
    $cal = $Inventory['CalendarProgress']
    if (-not ($cal -is [System.Collections.IDictionary])) { return $false }
    $year = 0
    if (-not $cal.ContainsKey('Iteration') -or -not [int]::TryParse([string]$cal['Iteration'], [ref]$year)) { return $false }
    $list = @()
    $yp = $(if ($cal.ContainsKey('YearProgress')) { $cal['YearProgress'] } else { $null })
    if ($yp -is [System.Collections.IDictionary] -and $yp.ContainsKey('Upgrades')) {
        foreach ($u in @($yp['Upgrades'])) {
            # A path, or a record holding it (as app/js/engine/account.js reads them).
            $p = ''
            if ($u -is [string]) { $p = $u }
            elseif ($u -is [System.Collections.IDictionary]) { foreach ($n in 'ItemType', 'Upgrade', 'Name') { if ($u.ContainsKey($n) -and $u[$n] -is [string]) { $p = $u[$n]; break } } }
            if ($p -match '^[A-Za-z0-9_/]{1,200}$' -and $list.Count -lt 60) { $list += $p }
        }
    }
    Write-PantheonJsonFile -Path (Get-PantheonCalendarTakenPath -Settings $Settings -Key $Key) -Json (([ordered]@{ year = $year; at = $SnapTime; upgrades = @($list) }) | ConvertTo-Json -Depth 3 -Compress)
    return $true
}

function Get-PantheonCalendarTaken {
    # @{ year; at; upgrades }, or $null when no import has said yet (or the file cannot be read).
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    $doc = $null
    try { $doc = Read-PantheonJsonFile -Path (Get-PantheonCalendarTakenPath -Settings $Settings -Key $Key) } catch { }
    if (-not $doc -or -not $doc.PSObject.Properties['year'] -or -not $doc.PSObject.Properties['upgrades']) { return $null }
    return @{ year = [int]$doc.year; at = [long]$doc.at; upgrades = @(@($doc.upgrades) | Where-Object { $_ } | ForEach-Object { [string]$_ }) }
}

# (2026-12-25, asked: "I also want Pantheon to track when I rank up mods") Mod and arcane rank-ups, told from two
# inventory copies one after the other. Two small files in accounts/<key>:
#   mod-ranks.json   what the newest copy held: { v, at, held: ["<card id> <rank>"], raw: ["<mod path> <unranked copies>"] };
#                    replaced at each import, so it never grows past the player's own cards.
#   rankups.json     the rank-ups, oldest first, the newest 3,000 of them: { id, item, from, to, at, sourceTime, since, when,
#                    early }. item: the mod's game path; at: when it was read; the rank-up lies between since (the copy
#                    before, 0 when not known) and sourceTime (the copy that showed it); when: the very moment, else 0.
# How a rank-up is told: a card keeps its id as it is ranked, so a higher rank on the same id is one. An unranked card has
# no id: the game gives it one at its first rank, and one copy leaves the unranked stack. A new ranked card with no copy
# gone from the stack was traded for or given, and is not a rank-up. The new id's first 8 hex digits are the unix second
# the game made it: the moment of that first rank-up. Steps between two copies are one line (rank 0 to 5).
$script:RankUpsKept = 3000
function Get-PantheonRankField {
    # A field of a dictionary or of an object read with ConvertFrom-Json; $null when it has none.
    param($Value, [string]$Name)
    if ($Value -is [System.Collections.IDictionary]) { if (Test-PantheonKey $Value $Name) { return $Value[$Name] }; return $null }
    if ($null -ne $Value -and $null -ne $Value.PSObject.Properties[$Name]) { return $Value.$Name }
    return $null
}

function Get-PantheonModRanks {
    # An inventory's ranked cards and unranked stacks: @{ held = id -> @{ item; rank }; raw = path -> copies }; $null for
    # one without its Upgrades list (a copy shared without the mods), which says nothing about ranks.
    param($Inventory)
    $ups = Get-PantheonRankField $Inventory 'Upgrades'
    if ($null -eq $ups) { return $null }
    $held = New-Object 'System.Collections.Generic.Dictionary[string,object]' ([StringComparer]::Ordinal)
    $raw = New-Object 'System.Collections.Generic.Dictionary[string,int]' ([StringComparer]::Ordinal)
    foreach ($u in @($ups)) {
        $item = [string](Get-PantheonRankField $u 'ItemType')
        if ($item -notmatch '^/[A-Za-z0-9_/]{1,200}$') { continue }
        $id = [string](Get-PantheonOid -Value (Get-PantheonRankField $u 'ItemId'))
        if ($id -notmatch '^[0-9a-f]{24}$') { continue }
        # A card with no "lvl" (a Riven still veiled) is at rank 0.
        $m = [regex]::Match([string](Get-PantheonRankField $u 'UpgradeFingerprint'), '"lvl"\s*:\s*(\d{1,2})\b')
        $held[$id] = @{ item = $item; rank = $(if ($m.Success) { [int]$m.Groups[1].Value } else { 0 }) }
    }
    foreach ($r in @(Get-PantheonRankField $Inventory 'RawUpgrades')) {
        $item = [string](Get-PantheonRankField $r 'ItemType'); $n = 0
        if ($item -notmatch '^/[A-Za-z0-9_/]{1,200}$' -or -not [int]::TryParse([string](Get-PantheonRankField $r 'ItemCount'), [ref]$n) -or $n -lt 1) { continue }
        $raw[$item] = $(if ($raw.ContainsKey($item)) { $raw[$item] } else { 0 }) + $n
    }
    return @{ held = $held; raw = $raw }
}

function Compare-PantheonModRanks {
    # The rank-ups from one copy (-OldRanks: id -> rank, -OldRaw: path -> copies) to the next (-New, Get-PantheonModRanks).
    param($OldRanks, $OldRaw, $New, [long]$Since, [long]$SnapTime, [long]$At)
    $out = New-Object System.Collections.ArrayList
    $fresh = @{}
    foreach ($id in $New.held.Keys) {
        $c = $New.held[$id]
        if (-not $OldRanks.ContainsKey($id)) {
            if ($c.rank -gt 0) { if (-not $fresh.ContainsKey($c.item)) { $fresh[$c.item] = New-Object System.Collections.ArrayList }; [void]$fresh[$c.item].Add($id) }
            continue
        }
        if ($c.rank -gt $OldRanks[$id]) { [void]$out.Add([ordered]@{ id = $id; item = $c.item; from = [int]$OldRanks[$id]; to = $c.rank; at = $At; sourceTime = $SnapTime; since = $Since; when = [long]0; early = $false }) }
    }
    foreach ($item in $fresh.Keys) {
        # As many as left the unranked stack, the newest ids first (an older id came from another player's hands).
        $gone = $(if ($OldRaw.ContainsKey($item)) { $OldRaw[$item] } else { 0 }) - $(if ($New.raw.ContainsKey($item)) { $New.raw[$item] } else { 0 })
        foreach ($id in @($fresh[$item] | Sort-Object -Descending)) {
            if ($gone -lt 1) { break }
            $gone--
            $made = [Convert]::ToInt64($id.Substring(0, 8), 16) * 1000
            $when = $(if ($made -ge ($Since - 60000) -and $made -le ($SnapTime + 60000)) { $made } else { [long]0 })
            [void]$out.Add([ordered]@{ id = $id; item = $item; from = 0; to = $New.held[$id].rank; at = $At; sourceTime = $SnapTime; since = $Since; when = $when; early = $false })
        }
    }
    return @($out)
}

function Get-PantheonEarlierRankUps {
    # The first rank-ups before Pantheon kept them, as far as they can be told: a card in -Ranks whose id was made between
    # two of the newest 60 history records, the later one with a copy gone from that mod's unranked stack. Its rank is the
    # one it has now (early = $true: it may have got there in several steps).
    param([string]$HistoryDir, $Ranks, [long]$At)
    $out = New-Object System.Collections.ArrayList
    if (-not [System.IO.Directory]::Exists($HistoryDir)) { return @() }
    $names = @(Get-ChildItem -LiteralPath $HistoryDir -Filter '*.json' -File | Where-Object { $_.BaseName -match '^\d{1,15}$' } | Sort-Object { [long]$_.BaseName } -Descending | Select-Object -First 60)
    [array]::Reverse($names)
    $before = [long]0
    foreach ($f in $names) {
        $r = Read-PantheonJsonFile -Path $f.FullName
        $t = [long]0
        if ($null -eq $r -or -not [long]::TryParse([string](Get-PantheonRankField $r 'sourceTime'), [ref]$t) -or $t -le 0) { continue }
        $since = $before; if ($t -gt $before) { $before = $t }
        if ($since -le 0 -or $t -le $since) { continue }
        $gone = @{}
        $changes = Get-PantheonRankField $r 'changes'
        if ($null -eq $changes) { continue }
        foreach ($p in $changes.PSObject.Properties) {
            if ($p.Name -notlike 'RawUpgrades|*') { continue }
            $pair = @($p.Value); if ($pair.Count -lt 2) { continue }
            $n = [long]$(if ($null -eq $pair[0]) { 0 } else { $pair[0] }) - [long]$pair[1]
            if ($n -gt 0) { $gone[$p.Name.Substring(12)] = $n }
        }
        if ($gone.Count -eq 0) { continue }
        foreach ($id in @($Ranks.held.Keys | Sort-Object -Descending)) {
            $c = $Ranks.held[$id]
            if ($c.rank -lt 1 -or -not $gone.ContainsKey($c.item) -or $gone[$c.item] -lt 1) { continue }
            $made = [Convert]::ToInt64($id.Substring(0, 8), 16) * 1000
            if ($made -le $since -or $made -gt $t) { continue }
            $gone[$c.item]--
            [void]$out.Add([ordered]@{ id = $id; item = $c.item; from = 0; to = $c.rank; at = $At; sourceTime = $t; since = $since; when = $made; early = $true })
        }
    }
    return @($out)
}

function Update-PantheonRankUpsFromInventory {
    # At each import, before the new copy is written over the old one: the rank-ups since the last copy into rankups.json,
    # then the new copy's ranks into mod-ranks.json. Returns how many were added. A copy older than the last one compared
    # changes nothing. The same copy read again adds nothing (a rank-up is one card reaching one rank).
    param($Settings, [string]$Key, $Inventory, [long]$SnapTime, [long]$NowMs = 0)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return 0 }
    $new = Get-PantheonModRanks -Inventory $Inventory
    if ($null -eq $new) { return 0 }
    if ($NowMs -le 0) { $NowMs = Get-PantheonNowMsA }
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key
    $ranksPath = Join-Path $dir 'mod-ranks.json'; $logPath = Join-Path $dir 'rankups.json'
    $oldRanks = New-Object 'System.Collections.Generic.Dictionary[string,int]' ([StringComparer]::Ordinal)
    $oldRaw = New-Object 'System.Collections.Generic.Dictionary[string,int]' ([StringComparer]::Ordinal)
    $since = [long]0; $known = $false; $found = @()
    $kept = Read-PantheonJsonFile -Path $ranksPath
    if ($null -ne $kept -and $null -ne (Get-PantheonRankField $kept 'held')) {
        $known = $true
        [void][long]::TryParse([string](Get-PantheonRankField $kept 'at'), [ref]$since)
        foreach ($s in @(Get-PantheonRankField $kept 'held')) { if ([string]$s -match '^([0-9a-f]{24}) (\d{1,2})$') { $oldRanks[$Matches[1]] = [int]$Matches[2] } }
        foreach ($s in @(Get-PantheonRankField $kept 'raw')) { if ([string]$s -match '^(/[A-Za-z0-9_/]{1,200}) (\d{1,9})$') { $oldRaw[$Matches[1]] = [int]$Matches[2] } }
    } else {
        # The first time: against the copy this import replaces, and what the history can still tell of before it.
        $was = Get-PantheonModRanks -Inventory (Read-PantheonJsonFile -Path (Join-Path $dir 'inventory.json'))
        if ($null -ne $was) {
            $known = $true
            foreach ($id in $was.held.Keys) { $oldRanks[$id] = $was.held[$id].rank }
            foreach ($p in $was.raw.Keys) { $oldRaw[$p] = $was.raw[$p] }
            [void][long]::TryParse([string](Get-PantheonRankField (Read-PantheonJsonFile -Path (Join-Path $dir 'meta.json')) 'sourceTime'), [ref]$since)
            if ($since -le $SnapTime) { $found = @(Get-PantheonEarlierRankUps -HistoryDir (Join-Path $dir 'history') -Ranks $was -At $NowMs) }
        }
    }
    if ($since -gt $SnapTime) { return 0 }
    if ($known) { $found = @($found) + @(Compare-PantheonModRanks -OldRanks $oldRanks -OldRaw $oldRaw -New $new -Since $since -SnapTime $SnapTime -At $NowMs) }
    $added = 0
    if ($found.Count) {
        $log = New-Object System.Collections.ArrayList; $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
        $prev = Read-PantheonJsonFile -Path $logPath
        if ($null -eq $prev -and [System.IO.File]::Exists($logPath)) { $prev = Read-PantheonJsonFile -Path ($logPath + '.prev') }
        foreach ($e in @($prev)) { if ($null -ne $e -and (Get-PantheonRankField $e 'id')) { [void]$log.Add($e); [void]$seen.Add("$($e.id)|$($e.to)") } }
        foreach ($e in @($found | Sort-Object { $(if ($_.when) { $_.when } else { $_.sourceTime }) })) { if ($seen.Add("$($e.id)|$($e.to)")) { [void]$log.Add([pscustomobject]$e); $added++ } }
        while ($log.Count -gt $script:RankUpsKept) { $log.RemoveAt(0) }
        if ($added) { Write-PantheonJsonFile -Path $logPath -Json (ConvertTo-Json -InputObject ([object[]]$log.ToArray()) -Depth 3 -Compress) }
    }
    $heldList = @(foreach ($id in $new.held.Keys) { "$id $($new.held[$id].rank)" }); $rawList = @(foreach ($p in $new.raw.Keys) { "$p $($new.raw[$p])" })
    Write-PantheonJsonFile -Path $ranksPath -Json (ConvertTo-Json -InputObject ([ordered]@{ v = 1; at = $SnapTime; held = [string[]]$heldList; raw = [string[]]$rawList }) -Depth 3 -Compress)
    return $added
}

function Import-PantheonInventory {
    # Imports inventory text from a source ('aleca' or 'json'). Returns a result object; never throws for
    # bad input (the result says why it was refused) so callers can show the reason.
    # (2026-12-23, the account import race) The text is read outside the lock; the account's files and the list are
    # written under the accounts' lock (Invoke-PantheonAccountLocked), the list entry last. Busy: { ok = $false; busy =
    # $true } and nothing written. A write that fails: { ok = $false; problem } with the reason, never a throw.
    param($Settings, [string]$Text, [string]$Source, [long]$SourceTime = 0, [int]$LockWaitMs = 0)
    try {
        $inventory = ConvertFrom-PantheonInventoryText -Text $Text
        Test-PantheonInventory -Inventory $inventory
    } catch { return [pscustomobject]@{ ok = $false; problem = $_.Exception.Message; key = $null; changed = 0 } }
    $Text = $null
    try {
        return (Invoke-PantheonAccountLocked -Settings $Settings -WaitMs $LockWaitMs -Do {
            # (2026-12-23) All or nothing: a write that fails part way puts back every file this import wrote (its .prev, or
            # removed when it was new, the history record removed), still under the lock, so the next import's delta is not
            # doubled and no reader finds half of it.
            # (2026-12-23) accounts.json open in another program: refused before any write (the list entry, written last,
            # could not be written, and every file before it would be written and put back again)
            if (Test-PantheonFileHeld -Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) 'accounts.json')) { throw $script:AccountListHeldText }
            $script:ImportWritten = New-Object System.Collections.ArrayList
            # (a pipeline stop, the job stopped or the helper ending, runs only finally: the undo is there)
            $done = $false
            try { Import-PantheonInventoryNow -Settings $Settings -Inventory $inventory -Source $Source -SourceTime $SourceTime; $done = $true }
            finally { if (-not $done) { Undo-PantheonImportWrites }; $script:ImportWritten = $null }
        })
    } catch {
        if (Test-PantheonAccountHeldError $_) { return [pscustomobject]@{ ok = $false; busy = $false; held = $true; problem = 'Your account list is open in another program, so nothing was imported. Close that program or try again in a moment.'; key = $null; changed = 0 } }
        if (Test-PantheonAccountBusyError $_) { return [pscustomobject]@{ ok = $false; busy = $true; problem = 'Another import was being saved at the same moment; nothing was written, so it can be sent again.'; key = $null; changed = 0 } }
        return [pscustomobject]@{ ok = $false; problem = 'The import could not be saved: ' + $_.Exception.Message; key = $null; changed = 0 }
    }
}

function Test-PantheonSameLogEntry {
    # (2026-12-23) $true when -Log's last entry is -Entry again (the same snapshot time, all but "at" the same): an import
    # of the same snapshot after a run that stopped once it had appended it. Only for a real snapshot time.
    param($Log, $Entry, $Serializer)
    if (-not $Entry['sourceTime'] -or $Log.Count -eq 0) { return $false }
    $last = $Log[$Log.Count - 1]
    if (-not ($last -is [System.Collections.IDictionary])) { return $false }
    $a = [ordered]@{}; $b = [ordered]@{}
    foreach ($k in $Entry.Keys) { if ($k -ne 'at') { $a[$k] = $Entry[$k]; if (@($last.Keys) -contains $k) { $b[$k] = $last[$k] } } }
    if (@($last.Keys | Where-Object { $_ -ne 'at' }).Count -ne $a.Count) { return $false }
    return ($Serializer.Serialize($a) -ceq $Serializer.Serialize($b))
}

function Test-PantheonSameHistoryRecord {
    # (2026-12-23) $true when the newest history record is the same import as -Record: the same source, the same snapshot
    # time and the same changes (only its own "at" differs).
    param([string]$Dir, $Record, $Serializer)
    if (-not $Record.sourceTime) { return $false }
    $newest = @(Get-ChildItem -LiteralPath $Dir -Filter '*.json' -File -ErrorAction SilentlyContinue | Where-Object { $_.BaseName -match '^\d{1,15}$' } | Sort-Object { [long]$_.BaseName } -Descending | Select-Object -First 1)
    if (-not $newest.Count) { return $false }
    $old = $null; try { $old = $Serializer.DeserializeObject([IO.File]::ReadAllText($newest[0].FullName, $script:AccUtf8)) } catch { return $false }
    if (-not ($old -is [System.Collections.IDictionary])) { return $false }
    if ([string]$old['source'] -ne [string]$Record.source -or [string]$old['sourceTime'] -ne [string]$Record.sourceTime) { return $false }
    $a = [ordered]@{}; $b = [ordered]@{}
    foreach ($k in $Record.Keys) { if ($k -ne 'at') { $a[$k] = $Record[$k] } }
    foreach ($k in $Record.Keys) { if ($k -ne 'at' -and $old.ContainsKey($k)) { $b[$k] = $old[$k] } }
    if (@($old.Keys | Where-Object { $_ -ne 'at' }).Count -ne $a.Count) { return $false }
    return ($Serializer.Serialize($a) -ceq $Serializer.Serialize($b))
}

function Undo-PantheonImportWrites {
    # The files a failed import wrote, put back newest first (Import-PantheonInventory). Never throws.
    $w = $script:ImportWritten
    $script:ImportWritten = $null
    if ($null -eq $w) { return }
    for ($i = $w.Count - 1; $i -ge 0; $i--) {
        $e = $w[$i]
        try {
            if ($e.history -or -not $e.had) { [System.IO.File]::Delete($e.path) }
            elseif ([System.IO.File]::Exists($e.path + '.prev')) { [System.IO.File]::Copy($e.path + '.prev', $e.path, $true) }
        } catch { Add-PantheonFault -Step 'Account import: a failed import undone' -Err $_ }
    }
}

function Import-PantheonInventoryNow {
    # The import's writes, under the accounts' lock (Import-PantheonInventory).
    param($Settings, $Inventory, [string]$Source, [long]$SourceTime = 0)
    $now = Get-PantheonNowMsA
    $inventory = $Inventory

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
    # When the snapshot is from (P2): the game's own sync time when the inventory carries it, else the file's
    # time, else now. Missions are matched to snapshots by this time, not by when Pantheon imported.
    $syncTime = Get-PantheonInventorySyncTime -Inventory $inventory
    $snapTime = $(if ($syncTime -gt 0) { $syncTime } elseif ($SourceTime -gt 0) { $SourceTime } else { $now })
    # (2026-12-25) The mods ranked up since the last copy; before inventory.json is replaced, which the first comparison reads
    # (never stops an import).
    try { [void](Update-PantheonRankUpsFromInventory -Settings $Settings -Key $key -Inventory $inventory -SnapTime $snapTime -NowMs $now) } catch { Add-PantheonAccountNote ('Mod rank-ups were not compared for this import: ' + $_.Exception.Message) }
    Write-PantheonJsonFile -Path (Join-Path $dir 'inventory.json') -Json ($serializer.Serialize($trimmed))

    # (s57) The boosters and blessings running at this snapshot, for the missions' "boosted" (never stops an import).
    try { [void](Update-PantheonBoosterLogFromInventory -Settings $Settings -Key $key -Inventory $inventory -SnapTime $snapTime) } catch { Add-PantheonFault -Step 'Account import: the boosters' -Err $_ }

    # (2026-12-25) The Hex Overrides taken this calendar year, for the list over the game (never stops an import).
    try { [void](Update-PantheonCalendarTakenFromInventory -Settings $Settings -Key $key -Inventory $inventory -SnapTime $snapTime) } catch { Add-PantheonFault -Step 'Account import: the Hex Overrides' -Err $_ }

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
        $log = Read-PantheonImportLog -Path $logPath -Serializer $serializer
        # (2026-12-23) not appended twice for the same snapshot (a run stopped after writing it, before summary.json)
        $logEntry = [ordered]@{ at = $now; sourceTime = $snapTime; changes = $hmChanges; invigorated = $invigorated }
        if (-not (Test-PantheonSameLogEntry -Log $log -Entry $logEntry -Serializer $serializer)) {
            [void]$log.Add($logEntry)
            Write-PantheonJsonFile -Path $logPath -Json ($serializer.Serialize($log.ToArray()))
        }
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
        $feedLog = Read-PantheonImportLog -Path $feedPath -Serializer $serializer
        $feedEntry = [ordered]@{ at = $now; sourceTime = $snapTime; known = $feedKnown; changes = $feedChanges; invigorated = $invigorated }
        if (-not (Test-PantheonSameLogEntry -Log $feedLog -Entry $feedEntry -Serializer $serializer)) {   # (2026-12-23) as the infusion log
            [void]$feedLog.Add($feedEntry)
            while ($feedLog.Count -gt 500) { $feedLog.RemoveAt(0) }
            Write-PantheonJsonFile -Path $feedPath -Json ($serializer.Serialize($feedLog.ToArray()))
        }
    }
    if ($delta.Count -gt 0 -or $invigorated.Count -gt 0 -or -not $hadOldSummary -or $loadoutChanged) {
        $record = [ordered]@{ at = $now; sourceTime = $snapTime; source = $Source; first = (-not $hadOldSummary); changes = $delta }
        if ($invigorated.Count -gt 0) { $record.invigorated = $invigorated }
        if ($loadoutChanged) { $record.loadout = $loadout }
        # (2026-12-23) Not written twice: when the newest record is this same import (the same snapshot time and source,
        # the same changes), left by a run stopped after writing it and before summary.json, it is not written again.
        if (-not (Test-PantheonSameHistoryRecord -Dir $historyDir -Record $record -Serializer $serializer)) {
            [System.IO.File]::WriteAllText((Join-Path $historyDir ("$now.json")), ($serializer.Serialize($record)), $script:AccUtf8)
            if ($null -ne $script:ImportWritten) { [void]$script:ImportWritten.Add(@{ path = (Join-Path $historyDir ("$now.json")); had = $false; history = $true }) }
        }
    }
    if ($loadoutChanged) { Write-PantheonJsonFile -Path $loadoutPath -Json $loadoutJson }
    Write-PantheonJsonFile -Path (Join-Path $dir 'summary.json') -Json ($serializer.Serialize($summary))

    # Account list and meta.
    $accounts = @(Get-PantheonAccounts -Settings $Settings)
    # (after 0.1.92) a stand-in entry (its files could not be read) gives no name, unless the player named it (a rename
    # while it was a stand-in): its own entry is made now
    $existing = @($accounts | Where-Object { $_.key -eq $key -and -not ($null -ne $_.PSObject.Properties['source'] -and [string]$_.source -eq 'unreadable' -and -not ($null -ne $_.PSObject.Properties['named'] -and $_.named)) })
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
    # (2026-12-23) meta.json first, the list entry last: a reader that finds the account in the list finds it whole.
    Write-PantheonJsonFile -Path (Join-Path $dir 'meta.json') -Json ($meta | ConvertTo-Json)
    Save-PantheonAccountList -Settings $Settings -Accounts $accounts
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
    return (Import-PantheonInventory -Settings $Settings -Text $text -Source 'aleca' -SourceTime ([DateTimeOffset]$info.LastWriteTimeUtc).ToUnixTimeMilliseconds() -LockWaitMs 10000)
}

function Get-PantheonAccountFile {
    # Path of an account's stored file; refuses anything but a 64-hex key and known names.
    param($Settings, [string]$Key, [string]$Name)
    if ($Key -notmatch '^[0-9a-f]{64}$' -or @('inventory.json', 'summary.json', 'meta.json', 'source-de-profile.json', 'infusions.json', 'feedings.json', 'rankups.json', 'fusions.json', 'profile-lists.json') -notcontains $Name) { return $null }
    $path = Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) $Name
    # (2026-12-23, the file never missing) looked for again for a moment while it may be being put in place; read it with
    # Read-PantheonFileSteady, which waits out the moment of the move
    if (-not (Test-PantheonFileGone -Path $path)) { return $path }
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
    # (2026-12-23) Read, changed and written under the accounts' lock (a busy lock throws; the route says so).
    param($Settings, [string]$Key, [string]$Name)
    return (Invoke-PantheonAccountLocked -Settings $Settings -Do { Set-PantheonAccountNameNow -Settings $Settings -Key $Key -Name $Name })
}

function Set-PantheonAccountNameNow {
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
Export-ModuleMember -Function Test-PantheonFileHeld, Test-PantheonFileGone, Read-PantheonFileSteady, Move-PantheonFileIntoPlace, Test-PantheonAccountHeldError, Get-PantheonBoosterLog, Add-PantheonBoosterSpans, Update-PantheonBoosterLogFromInventory, Update-PantheonCalendarTakenFromInventory, Get-PantheonCalendarTaken, Update-PantheonRankUpsFromInventory, ConvertTo-PantheonBoosterMs, Import-PantheonInventory,Import-PantheonAlecaFile, Get-PantheonAlecaPath, Get-PantheonAccounts, Get-PantheonAccountFile, Get-PantheonAccountHistory, Set-PantheonAccountName, Unprotect-PantheonAlecaBytes, Get-PantheonAccountKey, New-PantheonSerializer, Get-PantheonAccountsRoot, Save-PantheonAccountList, Write-PantheonJsonFile, Read-PantheonJsonFile, Get-PantheonStreamMark, Get-PantheonBytesMark, ConvertFrom-PantheonJsonBytes, Get-PantheonNowMsA, Get-PantheonActiveLoadout, Get-PantheonInventorySyncTime, Get-PantheonOid, Get-PantheonInventorySummary, Invoke-PantheonAccountLocked, Test-PantheonAccountBusyError, Repair-PantheonAccountEntry, Repair-PantheonHalfImports, Get-PantheonAccountListRead, Get-PantheonFolderAccountEntries
