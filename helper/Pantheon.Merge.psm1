# Pantheon account merge (Mimir of the sources): composes one account picture from every source Pantheon
# has for an account, choosing each value on its own. Windows PowerShell 5.1.
#
# The rule (plan docs/planning/17-account-sources.md section 3): for each value, the newest reading wins (newest by
# when the data was made: an inventory copy's sourceTime, the DE profile's fetchedAt; never when it was imported),
# and when two readings are equally new the one from the shorter chain of custody wins. So a fresh reading
# from a short chain (a screen read, the DE public profile) beats a stale one from a long chain (an old
# AlecaFrame file), but a newer long-chain reading is never thrown away for an older short-chain one.
# Every chosen value keeps its source and time, and values two sources disagree on are listed as conflicts.
#
# Chain lengths (hops between the game and Pantheon): screen/manual 0, EE.log 1, DE public profile 1,
# JSON import 2, AlecaFrame file 3.
#
# Reads (never writes): accounts/<key>/meta.json and summary.json (the inventory snapshot's mastery rank,
# mastered-item count and time) and accounts/<key>/source-de-profile.json (the DE public profile).
# Values with two sources today: mastery rank and mastered-item count (mastered as Lugh counts it, Pantheon.Mastery.psm1). More sources slot in here later.
# Also reads the EE.log sessions (S3) for the account: whether the game has pulled a newer inventory than the
# snapshot (freshness) and platinum moved by trades finished after the snapshot.
#
# Imports the account module so this works whether loaded on its own or nested under the helper.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1') -Force   # S3 sessions: freshness, trade deltas
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Mastery.psm1') -Force   # (step 1b) what "mastered" means, as Lugh counts it

$script:ChainLength = @{ screen = 0; manual = 0; eelog = 1; 'de-profile' = 1; json = 2; aleca = 3 }

function Get-PantheonSourceChain {
    param([string]$Source)
    if ($Source -and $script:ChainLength.ContainsKey($Source)) { return $script:ChainLength[$Source] }
    return 9
}

function Get-PantheonMetaSourceTime {
    # When an account copy's data was made (unix ms): meta.sourceTime when kept, else meta.importedAt, else 0. The one
    # place the merge reads a copy's time, so every value it chooses compares the same kind of time.
    param($Meta)
    if (-not $Meta) { return [long]0 }
    if ($null -ne $Meta.PSObject.Properties['sourceTime'] -and $Meta.sourceTime -and [long]$Meta.sourceTime -gt 0) { return [long]$Meta.sourceTime }
    if ($null -ne $Meta.PSObject.Properties['importedAt'] -and $Meta.importedAt) { return [long]$Meta.importedAt }
    return [long]0
}

function Resolve-PantheonMergeField {
    # $Candidates: array of @{ value; source; at }. Returns @{ winner; conflict; candidates } or $null.
    param($Candidates)
    $list = @($Candidates)
    if ($list.Count -eq 0) { return $null }
    foreach ($c in $list) { $c | Add-Member -NotePropertyName chain -NotePropertyValue (Get-PantheonSourceChain $c.source) -Force }
    # Newest first; equally new, shorter chain first.
    $sorted = @($list | Sort-Object @{ Expression = { [long]$_.at }; Descending = $true }, @{ Expression = { [int]$_.chain }; Descending = $false })
    $winner = $sorted[0]
    $distinct = @($list | ForEach-Object { [string]$_.value } | Select-Object -Unique)
    return [pscustomobject]@{
        value    = $winner.value
        source   = $winner.source
        at       = [long]$winner.at
        chain    = [int]$winner.chain
        conflict = ($distinct.Count -gt 1)
        from     = @($sorted | ForEach-Object { [ordered]@{ value = $_.value; source = $_.source; at = [long]$_.at; chain = [int]$_.chain } })
    }
}

function Get-PantheonInventoryMasteredCount {
    # (step 1b) How many things an inventory copy has mastered: its XPInfo, each raised to the XP its own gear item
    # holds when that is higher (as PantheonAccount's arsenal does), counted by the one rule. $null when unreadable.
    param($Settings, [string]$Path)
    try { $inv = (New-PantheonSerializer).DeserializeObject([IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8)) } catch { return $null }
    if (-not ($inv -is [System.Collections.IDictionary]) -or -not $inv.ContainsKey('XPInfo')) { return $null }
    $xp = @{}
    foreach ($x in @($inv['XPInfo'])) { if ($x -is [System.Collections.IDictionary] -and $x.ContainsKey('ItemType')) { $k = [string]$x['ItemType']; $v = $(if ($x.ContainsKey('XP')) { [double]$x['XP'] } else { 0 }); if (-not $xp.ContainsKey($k) -or $v -gt $xp[$k]) { $xp[$k] = $v } } }
    foreach ($list in 'Suits', 'LongGuns', 'Pistols', 'Melee', 'SpaceSuits', 'SpaceGuns', 'SpaceMelee', 'MechSuits', 'Sentinels', 'SentinelWeapons', 'KubrowPets', 'MoaPets', 'OperatorAmps') {
        if (-not $inv.ContainsKey($list)) { continue }
        foreach ($it in @($inv[$list])) { if ($it -is [System.Collections.IDictionary] -and $it.ContainsKey('ItemType') -and $it.ContainsKey('XP')) { $k = [string]$it['ItemType']; if ($xp.ContainsKey($k) -and [double]$it['XP'] -gt $xp[$k]) { $xp[$k] = [double]$it['XP'] } } }
    }
    $readings = @(foreach ($k in $xp.Keys) { [pscustomobject]@{ id = $k; xp = $xp[$k] } })
    return (Get-PantheonMasteredCount -Rule (Get-PantheonMasteryRule -Settings $Settings) -Readings $readings)
}

function Get-PantheonAccountBaseline {
    # Composes the cross-source baseline for one account. Returns $null for a bad key or an unknown account.
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key
    if (-not (Test-Path -LiteralPath $dir)) { return $null }

    $meta = Read-PantheonJsonFile -Path (Join-Path $dir 'meta.json')
    $summary = Read-PantheonJsonFile -Path (Join-Path $dir 'summary.json')
    $profile = Read-PantheonJsonFile -Path (Join-Path $dir 'source-de-profile.json')
    $hasInventory = Test-Path -LiteralPath (Join-Path $dir 'inventory.json') -PathType Leaf
    if (-not $meta -and -not $profile) { return $null }

    $sources = New-Object System.Collections.ArrayList
    $mrCandidates = New-Object System.Collections.ArrayList
    $masteredCandidates = New-Object System.Collections.ArrayList

    if ($meta) {
        $metaSource = $(if ($null -ne $meta.PSObject.Properties['source'] -and $meta.source) { [string]$meta.source } else { 'json' })
        # (2026-12-19, step 1a) A reading counts from when its data was made (sourceTime: the game's sync time or the
        # file's time), not from when Pantheon imported it: an old AlecaFrame file imported today must not beat a newer
        # reading of DE's profile. A meta from before sourceTime was kept (or a pasted import then, 0) uses importedAt.
        $metaAt = Get-PantheonMetaSourceTime -Meta $meta
        $provides = New-Object System.Collections.ArrayList
        if ($hasInventory) { [void]$provides.Add('inventory') }
        if (($null -ne $meta.PSObject.Properties['mr']) -and ($null -ne $meta.mr)) {
            [void]$mrCandidates.Add([pscustomobject]@{ value = [int]$meta.mr; source = $metaSource; at = $metaAt })
            [void]$provides.Add('masteryRank')
        }
        # (2026-12-19, step 1b) Mastered as Lugh counts it (Pantheon.Mastery.psm1): XP at the rank that gives full
        # mastery. Before, this was summary.json's count:mastered, every thing that ever gained XP ("Items levelled").
        $invMastered = $(if ($hasInventory) { Get-PantheonInventoryMasteredCount -Settings $Settings -Path (Join-Path $dir 'inventory.json') } else { $null })
        if ($null -ne $invMastered) {
            [void]$masteredCandidates.Add([pscustomobject]@{ value = [long]$invMastered; source = $metaSource; at = $metaAt })
            [void]$provides.Add('masteredCount')
        }
        if ($provides.Count -gt 0) { [void]$sources.Add([ordered]@{ source = $metaSource; at = $metaAt; chain = (Get-PantheonSourceChain $metaSource); provides = @($provides) }) }
    }

    $equipped = $null
    $stats = $null
    if ($profile) {
        $pAt = $(if ($null -ne $profile.PSObject.Properties['fetchedAt'] -and $profile.fetchedAt) { [long]$profile.fetchedAt } else { 0 })
        $provides = New-Object System.Collections.ArrayList
        if (($null -ne $profile.PSObject.Properties['masteryRank']) -and ($null -ne $profile.masteryRank)) {
            [void]$mrCandidates.Add([pscustomobject]@{ value = [int]$profile.masteryRank; source = 'de-profile'; at = $pAt })
            [void]$provides.Add('masteryRank')
        }
        if ($null -ne $profile.PSObject.Properties['loadout'] -and $profile.loadout) {
            $equipped = [pscustomobject]@{ value = $profile.loadout; source = 'de-profile'; at = $pAt; chain = 1 }
            [void]$provides.Add('equippedLoadout')
        }
        if ($null -ne $profile.PSObject.Properties['mastered'] -and $null -ne $profile.mastered) {
            # (step 1b) DE's list is every thing with XP; counted by the same rule as the inventory's.
            $pReadings = @(foreach ($x in @($profile.mastered)) { if ($x -and $null -ne $x.PSObject.Properties['item']) { [pscustomobject]@{ id = [string]$x.item; xp = $(if ($null -ne $x.PSObject.Properties['xp']) { [double]$x.xp } else { 0 }) } } })
            [void]$masteredCandidates.Add([pscustomobject]@{ value = [long](Get-PantheonMasteredCount -Rule (Get-PantheonMasteryRule -Settings $Settings) -Readings $pReadings); source = 'de-profile'; at = $pAt })
            [void]$provides.Add('masteredCount')
        }
        if ($null -ne $profile.PSObject.Properties['stats'] -and $profile.stats) {
            $stats = [pscustomobject]@{ value = $profile.stats; source = 'de-profile'; at = $pAt; chain = 1 }
            [void]$provides.Add('lifetimeStats')
        }
        if ($provides.Count -gt 0) { [void]$sources.Add([ordered]@{ source = 'de-profile'; at = $pAt; chain = 1; provides = @($provides) }) }
    }

    # S3 (EE.log): when the snapshot was taken, when the game last pulled the inventory from DE, and the
    # platinum moved by trades finished after the snapshot (EE.log never logs reward amounts, so platinum
    # from trades is the only count it can move).
    $inventoryAt = [long]0
    if ($meta -and $hasInventory) {
        $inventoryAt = $metaAt
    }
    $platCandidates = New-Object System.Collections.ArrayList
    $invPlat = $null
    if ($hasInventory -and $summary) {
        $sumNames = @($summary.PSObject.Properties | ForEach-Object { $_.Name })
        if ($sumNames -contains 'cur:PremiumCredits' -or $sumNames -contains 'cur:PremiumCreditsFree') {
            $invPlat = [long]0
            if ($sumNames -contains 'cur:PremiumCredits') { $invPlat += [long]$summary.'cur:PremiumCredits' }
            if ($sumNames -contains 'cur:PremiumCreditsFree') { $invPlat += [long]$summary.'cur:PremiumCreditsFree' }
            [void]$platCandidates.Add([pscustomobject]@{ value = $invPlat; source = $metaSource; at = $inventoryAt })
        }
    }
    $freshness = $null
    $tradesSince = @()
    $eelogSince = $null
    $eeSessions = @(Get-PantheonEeSessionsForAccount -Settings $Settings -Key $Key -Limit 50)
    if ($eeSessions.Count -gt 0) {
        $gameAt = [long]0
        foreach ($s in $eeSessions) { foreach ($r in @($s.inventoryRefreshes)) { if ([long]$r -gt $gameAt) { $gameAt = [long]$r } } }
        if ($hasInventory -and $gameAt -gt 0) { $freshness = [ordered]@{ inventoryAt = $inventoryAt; gameRefreshedAt = $gameAt; stale = ($gameAt -gt ($inventoryAt + 120000)) } }
        # (2026-12-15, the owner: "more resilient to freezing") Only a session read after the copy was taken can hold
        # anything later than the copy: a session's file is written when its log is read, so nothing in it is later than
        # its readAt (on 50 real sessions the last thing was 9 s before it at the nearest). With a day's margin for a
        # clock set wrong. The others, most of the fifty kept, are not gone through: going through all of them took
        # the helper a third of a second after each reading of the log, and it does one thing at a time.
        $eeLater = @($eeSessions | Where-Object { ([long]$_.readAt + 86400000) -gt $inventoryAt })
        foreach ($s in $eeLater) { foreach ($t in @($s.trades)) { if ($t.outcome -eq 'done' -and $null -ne $t.doneAt -and [long]$t.doneAt -gt $inventoryAt) { $tradesSince += $t } } }
        if ($null -ne $invPlat -and $tradesSince.Count -gt 0) {
            $delta = [long]0; $lastAt = [long]0
            foreach ($t in $tradesSince) { $delta += [long]$t.platinumGot - [long]$t.platinumGave; if ([long]$t.doneAt -gt $lastAt) { $lastAt = [long]$t.doneAt } }
            [void]$platCandidates.Add([pscustomobject]@{ value = $invPlat + $delta; source = 'eelog'; at = $lastAt })
        }
        # (s59, plan 43) What the log saw after the copy was taken, for the page to lay over the copy: item XP gained,
        # sortie and Archon Hunt missions won, periodic missions won (with their cooldown), and the Descendia's highest
        # checkpoint per mode this week. Only events after the copy's time: earlier ones are in the copy already. A
        # mission saved in two sessions counts once (its start and node).
        if ($hasInventory -and $inventoryAt -gt 0) {
            $seen = @{}; $xp = @{}; $sorties = @{}; $periodic = New-Object System.Collections.ArrayList; $won = 0; $last = [long]0
            # Get-PantheonEeField: sessions saved before a field existed do not have it. (2026-12-18, wave C [69]) Called
            # directly: through a script block (& $F) each read took twice as long.
            foreach ($s in $eeLater) {
                foreach ($a in @(Get-PantheonEeField $s 'activities' | Where-Object { $_ })) {
                    $end = Get-PantheonEeField $a 'endedAt'
                    if ($null -eq $end -or [long]$end -le $inventoryAt) { continue }
                    $id = [string](Get-PantheonEeField $a 'startedAt') + '|' + [string](Get-PantheonEeField $a 'node')
                    if ($seen.ContainsKey($id)) { continue }
                    $seen[$id] = 1
                    if ([long]$end -gt $last) { $last = [long]$end }
                    foreach ($u in @(Get-PantheonEeField $a 'used' | Where-Object { $_ })) {
                        $uid = [string](Get-PantheonEeField $u 'itemId'); $ux = Get-PantheonEeField $u 'xp'
                        if ($uid -match '^[0-9a-f]{24}$' -and $null -ne $ux -and [long]$ux -gt 0) { $xp[$uid] = [long]$xp[$uid] + [long]$ux }
                    }
                    if ((Get-PantheonEeField $a 'outcome') -ne 'succeeded') { continue }
                    $won++
                    $info = Get-PantheonEeField $a 'info'
                    $sid = [string](Get-PantheonEeField $info 'sortieId')
                    if ($sid -match '^[A-Za-z0-9_]+_[0-9a-f]{24}$') { $sorties[$sid] = [long]$end }
                    $tag = [string](Get-PantheonEeField $info 'periodicMissionTag')
                    if ($tag -match '^[A-Za-z0-9_]{1,40}$') {
                        $cd = [long]0; $c0 = Get-PantheonEeField $info 'periodicMissionCooldown'; if ($null -ne $c0) { $cd = [long]$c0 }
                        [void]$periodic.Add([ordered]@{ tag = $tag; at = [long]$end; cooldown = $cd })
                    }
                }
            }
            $floors = @{}
            foreach ($s in $eeLater) {
                foreach ($c in @(Get-PantheonEeField $s 'checkpoints' | Where-Object { $_ })) {
                    $cpAt = Get-PantheonEeField $c 'at'; $sp = Get-PantheonEeField $c 'steelPath'; $fl = Get-PantheonEeField $c 'floor'
                    if ($null -eq $cpAt -or [long]$cpAt -le $inventoryAt -or $null -eq $sp -or $null -eq $fl) { continue }
                    $mode = $(if ([bool]$sp) { 'DM_COH_HARD' } else { 'DM_COH_NORMAL' })
                    if (-not $floors.ContainsKey($mode) -or [int]$fl -gt $floors[$mode].floor) { $floors[$mode] = [ordered]@{ category = $mode; floor = [int]$fl; at = [long]$cpAt } }
                    if ([long]$cpAt -gt $last) { $last = [long]$cpAt }
                }
            }
            # (s59) purchases from vendors after the copy, each once (the same item at the same time in two sessions).
            $bought = [ordered]@{}
            foreach ($s in $eeLater) {
                foreach ($p in @(Get-PantheonEeField $s 'purchases' | Where-Object { $_ })) {
                    $pAt = Get-PantheonEeField $p 'at'; $pItem = [string](Get-PantheonEeField $p 'item'); $pName = [string](Get-PantheonEeField $p 'name')
                    if ($null -eq $pAt -or [long]$pAt -le $inventoryAt) { continue }
                    if ($pItem -notmatch '^/Lotus/StoreItems/[A-Za-z0-9_/]+$') { $pItem = $null }
                    if (-not $pItem -and -not $pName) { continue }
                    $k = [string]$pAt + '|' + $(if ($pItem) { $pItem } else { $pName })
                    $pCount = Get-PantheonEeField $p 'count'; $pAmt = Get-PantheonEeField $p 'priceAmount'
                    if (-not $bought.Contains($k)) { $bought[$k] = [ordered]@{ at = [long]$pAt; item = $pItem; name = $(if ($pName) { $pName } else { $null })
                        priceCurrency = (Get-PantheonEeField $p 'priceCurrency'); priceAmount = $(if ($null -ne $pAmt) { [long]$pAmt } else { $null })
                        count = $(if ($pCount) { [int]$pCount } else { 1 }); via = (Get-PantheonEeField $p 'via'); outcome = (Get-PantheonEeField $p 'outcome') } }
                    if ([long]$pAt -gt $last) { $last = [long]$pAt }
                }
            }
            $eelogSince = [ordered]@{ since = $inventoryAt; lastAt = $last; missions = $seen.Count; won = $won; xp = $xp
                sorties = @($sorties.Keys | ForEach-Object { [ordered]@{ id = $_; at = $sorties[$_] } }); periodic = @($periodic); descent = @($floors.Values)
                purchases = @($bought.Values) }
        }
        $eeAt = [long](($eeSessions | ForEach-Object { [long]$_.readAt } | Measure-Object -Maximum).Maximum)
        $eeProvides = @('sessions')
        if ($freshness) { $eeProvides += 'freshness' }
        if ($tradesSince.Count -gt 0) { $eeProvides += 'platinum' }
        [void]$sources.Add([ordered]@{ source = 'eelog'; at = $eeAt; chain = 1; provides = $eeProvides })
    }

    $mr = Resolve-PantheonMergeField -Candidates $mrCandidates
    $mc = Resolve-PantheonMergeField -Candidates $masteredCandidates
    $plat = Resolve-PantheonMergeField -Candidates $platCandidates
    $conflicts = New-Object System.Collections.ArrayList
    if ($mr -and $mr.conflict) { [void]$conflicts.Add([ordered]@{ field = 'masteryRank'; from = $mr.from }) }
    if ($mc -and $mc.conflict) { [void]$conflicts.Add([ordered]@{ field = 'masteredCount'; from = $mc.from }) }

    return [ordered]@{
        key             = $Key
        hasInventory    = [bool]$hasInventory
        masteryRank     = $(if ($mr) { [ordered]@{ value = $mr.value; source = $mr.source; at = $mr.at; chain = $mr.chain } } else { $null })
        masteredCount   = $(if ($mc) { [ordered]@{ value = $mc.value; source = $mc.source; at = $mc.at; chain = $mc.chain } } else { $null })
        equippedLoadout = $(if ($equipped) { [ordered]@{ value = $equipped.value; source = $equipped.source; at = $equipped.at; chain = $equipped.chain } } else { $null })
        lifetimeStats   = $(if ($stats) { [ordered]@{ value = $stats.value; source = $stats.source; at = $stats.at; chain = $stats.chain } } else { $null })
        platinum        = $(if ($plat) { [ordered]@{ value = $plat.value; source = $plat.source; at = $plat.at; chain = $plat.chain } } else { $null })   # a trade update, never a conflict
        freshness       = $freshness
        tradesSinceSnapshot = $tradesSince.Count
        eelogSince      = $eelogSince   # (s59, plan 43) the log since the copy, laid over it by the page (PantheonAccount.withEeLog)
        sources         = @($sources)
        conflicts       = @($conflicts)
    }
}

function Get-PantheonAccountBaselineStamp {
    # (2026-12-15) What Get-PantheonAccountBaseline is made from, without reading it: the size and time of writing of
    # the account's files it takes its values from, and the kept sessions. The same text: the same baseline ('' for a
    # key that is none).
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return '' }
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key
    $parts = @(foreach ($n in 'meta.json', 'summary.json', 'source-de-profile.json', 'inventory.json') { Get-PantheonFileStamp -Path (Join-Path $dir $n) })
    return ($parts -join '|') + '|' + (Get-PantheonEeSessionsStamp -Settings $Settings -Key $Key) + '|' + (Get-PantheonMasteryRuleStamp -Settings $Settings)
}

Export-ModuleMember -Function Get-PantheonInventoryMasteredCount, Get-PantheonMetaSourceTime, Get-PantheonAccountBaseline, Get-PantheonAccountBaselineStamp, Resolve-PantheonMergeField, Get-PantheonSourceChain
