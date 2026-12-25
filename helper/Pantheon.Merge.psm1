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
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Events.psm1')   # (data convergence, step 3) the event log the account record is replayed from (no -Force: a second -Force import elsewhere would take it out from under this module)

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

function Get-PantheonMergeSourceName {
    # (2026-12-23) A source in words, for a note on the page ("DE's profile").
    param([string]$Source)
    $names = @{ aleca = 'AlecaFrame'; json = 'the inventory file'; 'de-profile' = 'DE''s profile'; eelog = 'the game''s log'; screen = 'the screen'; manual = 'you' }
    if ($names.ContainsKey($Source)) { return $names[$Source] }
    return $Source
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

$script:MasteredCountKept = @{}   # (0.1.89) path -> @{ stamp; value }: Get-PantheonKeptMasteredCount

function Get-PantheonKeptMasteredCount {
    # (0.1.89) A mastered count kept while its file (size and time of writing) and the mastery rule (its version, the
    # game build and the rule's code: Get-PantheonMasteryRuleStamp) are the same: counting a large account's ~1,000
    # readings took ~0.3-0.4 s on each baseline made. -Make counts it. With no game data (no rule stamp) it is counted
    # each time. At most 32 files are kept (past that all are let go).
    # (0.1.89, the baseline at start) Also kept on disk beside the file, in the account's own folder
    # (Get-PantheonMasteredCountFile: numbers and stamps only), so a start with nothing changed neither counts nor loads
    # the rule table (~0.3 s and ~56 MB for a large build's). A damaged or unreadable file is simply counted again.
    # -RuleStamp: Get-PantheonMasteryRuleStamp made once for the request (Get-PantheonAccountBaseline passes it down).
    param($Settings, [string]$Path, [scriptblock]$Make, $RuleStamp = $null)
    # (2026-12-23, the mastered count not known) A count the rule could not make ($null: a thing the engine could not
    # judge), or one made with the empty table because the table's engine run failed or was held back (the table's
    # failures in Get-PantheonMasteryFailures rose), is not known: $null, kept neither here nor on disk, so the next
    # ask tries again (after the module's short wait).
    $mcRule = $(if ($null -ne $RuleStamp) { [string]$RuleStamp } else { Get-PantheonMasteryRuleStamp -Settings $Settings })
    if (-not $mcRule) { $f0 = (Get-PantheonMasteryFailures).table; $v = & $Make; if ((Get-PantheonMasteryFailures).table -ne $f0) { return $null }; return $v }
    $mcStamp = (Get-PantheonFileStamp -Path $Path) + '|' + $mcRule
    $k = $script:MasteredCountKept[$Path]
    if ($k -and $k.stamp -ceq $mcStamp) { return $k.value }
    $mcFile = Join-Path (Split-Path -Parent $Path) 'mastered-count.json'; $mcName = Split-Path -Leaf $Path
    $mcDoc = Read-PantheonMasteredCountFile -Path $mcFile
    $mcOld = $mcDoc[$mcName]
    if ($mcOld -and $mcOld.stamp -ceq $mcStamp) { $mcValue = $mcOld.value }
    else {
        $f0 = (Get-PantheonMasteryFailures).table
        $mcValue = & $Make
        if ((Get-PantheonMasteryFailures).table -ne $f0 -or $null -eq $mcValue) { return $null }   # not known: nothing kept
        if (Test-Path -LiteralPath (Split-Path -Parent $Path) -PathType Container) {
            $mcDoc[$mcName] = @{ stamp = $mcStamp; value = [long]$mcValue }
            try { Write-PantheonMasteredCountFile -Path $mcFile -Counts $mcDoc } catch { }   # (kept in memory still; counted again after a restart)
        }
    }
    if ($script:MasteredCountKept.Count -ge 32) { $script:MasteredCountKept = @{} }
    $script:MasteredCountKept[$Path] = @{ stamp = $mcStamp; value = $mcValue }
    return $mcValue
}

function Read-PantheonMasteredCountFile {
    # (0.1.89) An account's kept mastered counts, mastered-count.json: { v: 1, counts: { <file name>: { stamp; value } } }
    # as a hashtable file name -> @{ stamp; value }. Empty when the file is missing, damaged or of another version, and
    # an entry whose stamp is not text or whose value is not a whole number of 0 or more is left out: never an error.
    param([string]$Path)
    $out = @{}
    try {
        if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $out }
        $doc = (New-PantheonSerializer).DeserializeObject([IO.File]::ReadAllText($Path, [Text.Encoding]::UTF8))
        if (-not ($doc -is [System.Collections.IDictionary]) -or -not $doc.ContainsKey('v') -or $doc['v'] -ne 1 -or -not ($doc['counts'] -is [System.Collections.IDictionary])) { return $out }
        foreach ($n in @($doc['counts'].Keys)) {
            $e = $doc['counts'][$n]
            if (-not ($e -is [System.Collections.IDictionary]) -or -not ($e['stamp'] -is [string]) -or -not ($e['value'] -is [int] -or $e['value'] -is [long]) -or $e['value'] -lt 0) { continue }
            $out[[string]$n] = @{ stamp = [string]$e['stamp']; value = [long]$e['value'] }
        }
    } catch { return @{} }
    return $out
}

function Write-PantheonMasteredCountFile {
    # (0.1.89) Writes the counts (Read-PantheonMasteredCountFile's shape) as the account's other files are written
    # (Write-PantheonJsonFile: a .part moved into place, the old one kept as .prev). Numbers and stamps only.
    param([string]$Path, $Counts)
    $c = [ordered]@{}
    foreach ($n in @($Counts.Keys | Sort-Object)) { $c[$n] = [ordered]@{ stamp = [string]$Counts[$n].stamp; value = [long]$Counts[$n].value } }
    Write-PantheonJsonFile -Path $Path -Json ((New-PantheonSerializer).Serialize([ordered]@{ v = 1; counts = $c }))
}

function Get-PantheonBaselineRuleStamp {
    # (0.1.89) The mastery rule's stamp (Get-PantheonMasteryRuleStamp), for the baseline route to make once per request
    # and pass to Get-PantheonAccountBaselineStamp and Get-PantheonAccountBaseline.
    param($Settings)
    return (Get-PantheonMasteryRuleStamp -Settings $Settings)
}

function Get-PantheonBaselineMasteryFailures {
    # (2026-12-23) The mastery rule's failed engine runs (Get-PantheonMasteryFailures: { count; table; last; at; waitMs;
    # streak }), for the baseline route's step error. Pantheon.Mastery is this module's own import, not the helper's: its
    # commands are not seen from Pantheon.Helper.psm1 (as Get-PantheonBaselineRuleStamp above).
    return (Get-PantheonMasteryFailures)
}

function Get-PantheonInventoryMasteredCount {
    # (step 1b) How many things an inventory copy has mastered: its XPInfo, each raised to the XP its own gear item
    # holds when that is higher (as PantheonAccount's arsenal does), counted by the one rule. $null when unreadable.
    # (0.1.89) Kept per file and rule (Get-PantheonKeptMasteredCount).
    param($Settings, [string]$Path, $RuleStamp = $null)
    return (Get-PantheonKeptMasteredCount -Settings $Settings -Path $Path -RuleStamp $RuleStamp -Make { Get-PantheonInventoryMasteredCountNow -Settings $Settings -Path $Path })
}

function Get-PantheonInventoryMasteredCountNow {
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
    # -RuleStamp: (0.1.89) the mastery rule's stamp, made once for the request (Get-PantheonBaselineRuleStamp).
    param($Settings, [string]$Key, $RuleStamp = $null)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    if ($null -eq $RuleStamp) { $RuleStamp = Get-PantheonMasteryRuleStamp -Settings $Settings }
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
    # (2026-12-23, the mastered count not known) The sources whose count could not be made (an engine run for the rule
    # failed or was held back): left out of the count, named in masteredCountNote, and the answer is not kept.
    $mcUnknown = New-Object System.Collections.ArrayList
    $mcF0 = Get-PantheonMasteryFailures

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
        $invMastered = $(if ($hasInventory) { Get-PantheonInventoryMasteredCount -Settings $Settings -Path (Join-Path $dir 'inventory.json') -RuleStamp $RuleStamp } else { $null })
        if ($null -ne $invMastered) {
            [void]$masteredCandidates.Add([pscustomobject]@{ value = [long]$invMastered; source = $metaSource; at = $metaAt })
            [void]$provides.Add('masteredCount')
        } elseif ($hasInventory -and (Get-PantheonMasteryFailures).count -ne $mcF0.count) { [void]$mcUnknown.Add($metaSource) }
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
            $pCount = Get-PantheonKeptMasteredCount -Settings $Settings -Path (Join-Path $dir 'source-de-profile.json') -RuleStamp $RuleStamp -Make { Get-PantheonMasteredCount -Rule (Get-PantheonMasteryRule -Settings $Settings) -Readings $pReadings }   # (0.1.89) kept per file and rule
            if ($null -ne $pCount) {   # (2026-12-23) not known (the engine failed): left out, never 0, and no conflict
                [void]$masteredCandidates.Add([pscustomobject]@{ value = [long]$pCount; source = 'de-profile'; at = $pAt })
                [void]$provides.Add('masteredCount')
            } else { [void]$mcUnknown.Add('de-profile') }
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
        masteredCountNote = $(if ($mcUnknown.Count) { 'The mastered count from ' + (@($mcUnknown | ForEach-Object { Get-PantheonMergeSourceName $_ }) -join ' and ') + ' could not be worked out (the rule could not be run).' } else { $null })   # (the page says when it asks again)
        masteredCountRetryMs = $(if ($mcUnknown.Count) { [long](Get-PantheonMasteryFailures).waitMs } else { [long]0 })   # (2026-12-23) how long until the helper runs the rule again (ms)
        notKept         = [bool]($mcUnknown.Count -or (Get-PantheonMasteryFailures).table -ne $mcF0.table)   # (2026-12-23) a count not known, or made without the table: never kept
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
    # -RuleStamp: (0.1.89) the mastery rule's stamp made once for the request.
    param($Settings, [string]$Key, $RuleStamp = $null)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return '' }
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key
    $parts = @(foreach ($n in 'meta.json', 'summary.json', 'source-de-profile.json', 'inventory.json') { Get-PantheonFileStamp -Path (Join-Path $dir $n) })
    return ($parts -join '|') + '|' + (Get-PantheonEeSessionsStamp -Settings $Settings -Key $Key) + '|' + $(if ($null -ne $RuleStamp) { [string]$RuleStamp } else { Get-PantheonMasteryRuleStamp -Settings $Settings })
}

# ---- (data convergence, step 3) The account record: one value per fact, made by replaying the account's event log ----
# Every fact (the names the event log uses: cur:PlayerLevel, xp|<item id>, mxp|<type>, node|<tag>, standing|<tag>,
# loadout|<slot>, descent|<mode>|<week end>, ...) gets one field { value; source; at; chain; sure; alternatives }, made
# by one rule set, the rules the page's DE check fill (de-check.js "behind"/"gap") and its EE.log overlay (account.js
# withEeLog, "never lower", "only after the copy") used apart:
#   - the inventory copy is the base; DE's profile and what EE.log saw after the copy are laid over it;
#   - 'up' facts (Mastery Rank, XP, star chart, Steel Path, syndicate rank, lifetime numbers, the weekly records): a
#     newer reading that is higher wins; a newer one that is lower never lowers the value (kept, kind 'lower'); an
#     older one that is higher is a disagreement (kept, kind 'disagree', never applied);
#   - 'free' facts (standing, currencies, loadout, counts, Helminth): the newer reading wins;
#   - a gap (a fact only one source has) is filled whatever its age;
#   - equally new: the shorter chain wins (Merge's tie rule);
#   - DE fill switched off (setting deFill): DE's readings stay alternatives (kind 'off').
# sure: 'read' (a source said it), 'worked-out' (the copy plus what EE.log saw since), 'estimate'.
$script:RecUpRx = [regex]'^(?:cur:PlayerLevel$|count:mastered$|xp\||mxp\||node\||tier\||title\||stat\||descent\||sortie\||periodic\|)'
$script:RecDay = [long]86400000
$script:RecWeek = [long]604800000
$script:RecSer = $null   # the serializer ConvertTo-PantheonRecordJson uses, made when first needed

function Get-PantheonRecordRule {
    # 'up' or 'free' for a fact's name.
    param([string]$Name)
    if ($script:RecUpRx.IsMatch([string]$Name)) { return 'up' }
    return 'free'
}

function Test-PantheonRecordSame {
    param($A, $B)
    if ($null -eq $A -or $null -eq $B) { return ($null -eq $A -and $null -eq $B) }
    $da = 0.0; $db = 0.0
    if ([double]::TryParse([string]$A, [ref]$da) -and [double]::TryParse([string]$B, [ref]$db)) { return ($da -eq $db) }
    return ([string]$A -ceq [string]$B)
}

function New-PantheonRecordCandidate {
    param($Value, [string]$Source, [long]$At, [string]$Sure = 'read')
    return [ordered]@{ value = $Value; source = $Source; at = $At; chain = (Get-PantheonSourceChain $Source); sure = $Sure }
}

function Resolve-PantheonRecordField {
    # One fact's field from its candidates (each from New-PantheonRecordCandidate). -Base: the copy's ($null: none).
    # -Overlays: the others, in any order. -Rule up|free. -Off: sources whose readings stay alternatives.
    param([string]$Rule = 'free', $Base = $null, $Overlays = @(), [string[]]$Off = @())
    $alts = New-Object System.Collections.ArrayList
    $cur = $Base
    $list = New-Object System.Collections.ArrayList
    foreach ($o in @($Overlays)) { if ($o) { [void]$list.Add($o) } }
    if ($list.Count -gt 1) { $list = [System.Collections.ArrayList]@($list | Sort-Object @{ Expression = { [long]$_.at } }, @{ Expression = { [int]$_.chain }; Descending = $true }) }
    foreach ($o in $list) {
        if ($Off -contains [string]$o.source) { [void]$alts.Add((Get-PantheonRecordAlt $o 'off')); continue }
        if ($null -eq $cur) { $cur = $o; continue }
        if (Test-PantheonRecordSame $o.value $cur.value) {
            if ([long]$o.at -gt [long]$cur.at) { [void]$alts.Add((Get-PantheonRecordAlt $o 'agree')) }
            continue
        }
        $newer = ([long]$o.at -gt [long]$cur.at) -or ([long]$o.at -eq [long]$cur.at -and [int]$o.chain -lt [int]$cur.chain)
        $up = $false
        if ($Rule -eq 'up') {
            $dn = 0.0; $dc = 0.0
            if ([double]::TryParse([string]$o.value, [ref]$dn) -and [double]::TryParse([string]$cur.value, [ref]$dc)) { $up = $true; $higher = ($dn -gt $dc) }
        }
        if ($up) {
            if ($higher -and $newer) { [void]$alts.Add((Get-PantheonRecordAlt $cur 'replaced')); $cur = $o }
            elseif ($higher) { [void]$alts.Add((Get-PantheonRecordAlt $o 'disagree')) }
            else { [void]$alts.Add((Get-PantheonRecordAlt $o $(if ($newer) { 'lower' } else { 'older' }))) }
        } else {
            if ($newer) { [void]$alts.Add((Get-PantheonRecordAlt $cur 'replaced')); $cur = $o } else { [void]$alts.Add((Get-PantheonRecordAlt $o 'older')) }
        }
    }
    if ($null -eq $cur) { return $null }
    return [ordered]@{ value = $cur.value; source = $cur.source; at = [long]$cur.at; chain = [int]$cur.chain; sure = $cur.sure; alternatives = @($alts) }
}

function Get-PantheonRecordAlt {
    param($C, [string]$Kind)
    return [ordered]@{ value = $C.value; source = $C.source; at = [long]$C.at; chain = [int]$C.chain; sure = $C.sure; kind = $Kind }
}

function Get-PantheonRecordWeekEnd {
    # The end (unix ms) of the game's week (Monday 00:00 UTC to Monday) holding -At.
    param([long]$At)
    $d = $script:RecDay; $w = $script:RecWeek
    return [long]([math]::Floor(($At - 4 * $d) / $w) * $w + 4 * $d + $w)
}

function Get-PantheonEeOverlayCandidates {
    # What EE.log saw after the copy was taken (-After, unix ms), as record candidates by fact name: item XP gained
    # (the copy's XP plus the gain: worked out), sortie and Archon Hunt runs won, periodic missions won, the
    # Descendia's highest floor per mode and week, and platinum moved by trades. A mission is one event however many
    # sessions saw it (its id).
    # (Step 4, 2026-12-19) Also: each won mission on a node adds one completion to it (the copy's count plus the wins
    # since: worked out; a node the copy has never had: an estimate), a won Steel Path mission marks the node's Steel
    # Path; a bounty's standing total goes to the syndicate of the open world it was played in (an estimate: the game's
    # daily cap and rank limits are not known here; only a syndicate the copy already has).
    param($Events, [long]$After, $CopyFacts)
    $out = @{}
    $xpGain = @{}; $xpAt = @{}; $platDelta = [long]0; $platAt = [long]0
    $wins = @{}; $winAt = @{}; $stand = @{}; $standAt = @{}
    $copyHasNodes = $false; foreach ($ck in $CopyFacts.Keys) { if ([string]$ck -like 'node|*') { $copyHasNodes = $true; break } }
    foreach ($e in @($Events)) {
        if (-not ($e -is [Collections.IDictionary])) { continue }
        # Each kind's event time (its 'at') is the mission's end, the checkpoint's or the trade's time: what is from
        # before the copy (most of the log) is passed over here, before anything else is read.
        $a0 = $e['at']; if (($a0 -is [long] -or $a0 -is [int]) -and [long]$a0 -le $After) { continue }
        $k = [string]$e['kind']; $d = $e['data']
        if (-not ($d -is [Collections.IDictionary])) { continue }
        if ($k -eq 'ee-mission') {
            $end = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'endedAt')
            if ($null -eq $end -or $end -le $After) { continue }
            foreach ($u in @(Get-PantheonEventField $d 'used')) {
                if (-not ($u -is [Collections.IDictionary])) { continue }
                $iid = [string](Get-PantheonEventField $u 'itemId'); $x = ConvertTo-PantheonEventLong (Get-PantheonEventField $u 'xp')
                if ($iid -match '^[0-9a-f]{24}$' -and $null -ne $x -and $x -gt 0) { $xpGain[$iid] = [long]$xpGain[$iid] + $x; if ($end -gt [long]$xpAt[$iid]) { $xpAt[$iid] = $end } }
            }
            if ([string](Get-PantheonEventField $d 'outcome') -ne 'succeeded') { continue }
            $node = [string](Get-PantheonEventField $d 'node')
            if ($node -match '^[A-Za-z0-9_]{1,60}$') {
                if ((Get-PantheonEventField $d 'steelPath') -eq $true) { Set-PantheonRecordUpCandidate $out ('tier|' + $node) 1 'eelog' $end 'read' }
                else { $wins[$node] = [int]$wins[$node] + 1; if ($end -gt [long]$winAt[$node]) { $winAt[$node] = $end } }
            }
            foreach ($j in @(Get-PantheonEventField $d 'jobs')) {
                if (-not ($j -is [Collections.IDictionary])) { continue }
                $tag = Get-PantheonHubSyndicate ([string](Get-PantheonEventField $j 'hub')); $sv = ConvertTo-PantheonEventLong (Get-PantheonEventField $j 'standing')
                if (-not $tag -or $null -eq $sv -or $sv -le 0 -or -not $CopyFacts.ContainsKey('standing|' + $tag)) { continue }
                $stand[$tag] = [long]$stand[$tag] + $sv; if ($end -gt [long]$standAt[$tag]) { $standAt[$tag] = $end }
            }
            $p = Get-PantheonEventField $d 'periodic'
            if ($p -is [Collections.IDictionary]) {
                $sid = [string](Get-PantheonEventField $p 'sortieId'); $tag = [string](Get-PantheonEventField $p 'tag')
                if ($sid -match '^[A-Za-z0-9_]+_[0-9a-f]{24}$') { Set-PantheonRecordUpCandidate $out ('sortie|' + $sid) 1 'eelog' $end 'read' }
                if ($tag -match '^[A-Za-z0-9_]{1,40}$') { Set-PantheonRecordUpCandidate $out ('periodic|' + $tag) $end 'eelog' $end 'read' }
            }
        } elseif ($k -eq 'ee-checkpoint') {
            $at = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'at'); $fl = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'floor')
            if ($null -eq $at -or $at -le $After -or $null -eq $fl -or $fl -le 0) { continue }
            $mode = $(if ([bool](Get-PantheonEventField $d 'steelPath')) { 'DM_COH_HARD' } else { 'DM_COH_NORMAL' })
            Set-PantheonRecordUpCandidate $out ('descent|' + $mode + '|' + (Get-PantheonRecordWeekEnd $at)) $fl 'eelog' $at 'read'
        } elseif ($k -eq 'ee-trade') {
            $at = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'doneAt')
            if ($null -eq $at -or $at -le $After) { continue }
            $g = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'platinumGot'); $v = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'platinumGave')
            $platDelta += $(if ($null -ne $g) { $g } else { 0 }) - $(if ($null -ne $v) { $v } else { 0 })
            if ($at -gt $platAt) { $platAt = $at }
        }
    }
    foreach ($iid in @($xpGain.Keys)) {
        $name = 'xp|' + $iid
        $base = $(if ($CopyFacts.ContainsKey($name)) { ConvertTo-PantheonEventLong $CopyFacts[$name] } else { $null })
        # An item the copy does not have (made or bought since): what EE.log saw is all that is known, a floor.
        $out[$name] = New-PantheonRecordCandidate -Value ($(if ($null -ne $base) { $base } else { 0 }) + [long]$xpGain[$iid]) -Source 'eelog' -At ([long]$xpAt[$iid]) -Sure $(if ($null -ne $base) { 'worked-out' } else { 'estimate' })
    }
    foreach ($node in @($wins.Keys)) {
        $name = 'node|' + $node
        $base = $(if ($CopyFacts.ContainsKey($name)) { ConvertTo-PantheonEventLong $CopyFacts[$name] } else { $null })
        if ($null -eq $base -and -not $copyHasNodes) { continue }
        $out[$name] = New-PantheonRecordCandidate -Value ($(if ($null -ne $base) { $base } else { 0 }) + [long]$wins[$node]) -Source 'eelog' -At ([long]$winAt[$node]) -Sure $(if ($null -ne $base) { 'worked-out' } else { 'estimate' })
    }
    foreach ($tag in @($stand.Keys)) {
        $b = ConvertTo-PantheonEventLong $CopyFacts['standing|' + $tag]
        if ($null -ne $b) { $out['standing|' + $tag] = New-PantheonRecordCandidate -Value ($b + [long]$stand[$tag]) -Source 'eelog' -At ([long]$standAt[$tag]) -Sure 'estimate' }
    }
    if ($platAt -gt 0 -and $CopyFacts.ContainsKey('cur:PremiumCredits')) {
        $b = ConvertTo-PantheonEventLong $CopyFacts['cur:PremiumCredits']
        if ($null -ne $b) { $out['cur:PremiumCredits'] = New-PantheonRecordCandidate -Value ($b + $platDelta) -Source 'eelog' -At $platAt -Sure 'worked-out' }
    }
    return $out
}

function Get-PantheonHubSyndicate {
    # A bounty's hub (EE.log's job id: SolarisUnitedHub1, CetusHub4 ...) -> the syndicate whose standing it gives, by
    # the open world (the hubs as engine/play.js names them); $null for one not known.
    param([string]$Hub)
    if ($Hub -match 'Solaris') { return 'SolarisSyndicate' }
    if ($Hub -match 'Cetus') { return 'CetusSyndicate' }
    if ($Hub -match 'Deimos|Necralisk|InfestedMicroplanet') { return 'EntratiSyndicate' }
    if ($Hub -match 'EntratiLab') { return 'EntratiLabSyndicate' }
    if ($Hub -match 'Zariman') { return 'ZarimanSyndicate' }
    if ($Hub -match 'Hollvania|1999') { return 'HexSyndicate' }
    return $null
}

function Set-PantheonRecordUpCandidate {
    # Keeps the highest of several readings of one fact from the same source.
    param($Map, [string]$Name, $Value, [string]$Source, [long]$At, [string]$Sure)
    if ($Map.ContainsKey($Name) -and [double]$Map[$Name].value -ge [double]$Value) { return }
    $Map[$Name] = New-PantheonRecordCandidate -Value $Value -Source $Source -At $At -Sure $Sure
}

function Get-PantheonAccountRecord {
    # (data convergence, step 3) The account record, made by replaying the account's event log (accounts/<key>/events):
    # @{ v; key; copy {source; at; count}; de {at; count}; eelog {after; lastAt}; fields { name -> field }; notes }.
    # $null for a key that is none or an account with no event at all. -DeFill 'off': DE's readings stay alternatives.
    # -Events: the events to replay (default: the account's own; for tests and the timeline).
    param($Settings, [string]$Key, [string]$DeFill = 'on', $Events = $null)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    $notes = New-Object System.Collections.ArrayList
    if ($null -eq $Events) {
        $r = Read-PantheonAccountEvents -Settings $Settings -Key $Key
        $Events = @($r.events); foreach ($n in @($r.notes)) { if ($n) { [void]$notes.Add([string]$n) } }
    }
    # Only whole events (as New-PantheonAccountEvent and the log's reader give them): anything else is passed over, counted.
    # (A plain loop with no function call per event: through Where-Object and the field helpers 3,400 events took 7 s.)
    $all = @($Events); $whole = New-Object System.Collections.ArrayList
    foreach ($e in $all) {
        if (-not ($e -is [Collections.IDictionary])) { continue }
        # (A key that is not there reads as $null in every dictionary these come in: the reader's and the ordered ones.)
        if ($null -eq $e['kind'] -or $null -eq $e['data']) { continue }
        $a = $e['at']; $s0 = $e['sourceTime']
        if (-not ($a -is [long] -or $a -is [int])) { continue }
        if ($null -ne $s0 -and -not ($s0 -is [long] -or $s0 -is [int])) { continue }
        [void]$whole.Add($e)
    }
    $Events = @($whole)
    if ($Events.Count -lt $all.Count) { [void]$notes.Add("$($all.Count - $Events.Count) of the events given were not whole events and were passed over.") }
    if ($Events.Count -eq 0) { return $null }
    $imports = New-Object System.Collections.ArrayList; $deReads = New-Object System.Collections.ArrayList; $ee = New-Object System.Collections.ArrayList
    $copySource = 'json'; $copyLast = [long]-1
    foreach ($e in $Events) {
        $k = [string]$e['kind']
        if ($k -eq 'import') {
            [void]$imports.Add($e)
            $st = ConvertTo-PantheonEventLong $e['sourceTime']; $t = $(if ($null -ne $st -and $st -gt 0) { $st } else { [long](ConvertTo-PantheonEventLong $e['at']) })
            $src = $(if (Test-PantheonEventHas $e 'source') { [string]$e['source'] } else { '' })
            if ($t -ge $copyLast -and $src) { $copyLast = $t; $copySource = $src }
        }
        elseif ($k -eq 'de-read') { [void]$deReads.Add($e) }
        elseif ($k -like 'ee-*') { [void]$ee.Add($e) }
    }
    $copy = Get-PantheonEventView -Kind 'import' -Events @($imports)
    $de = Get-PantheonEventView -Kind 'de-read' -Events @($deReads)
    $over = Get-PantheonEeOverlayCandidates -Events @($ee) -After ([long]$copy.at) -CopyFacts $copy.facts
    $off = @(); if ($DeFill -eq 'off') { $off = @('de-profile') }
    $fields = @{}
    $copyAt = [long]$copy.at; $deAt = [long]$de.at; $copyChain = Get-PantheonSourceChain $copySource
    foreach ($name in @($copy.facts.Keys)) {
        $hasDe = $de.facts.ContainsKey($name); $hasEe = $over.ContainsKey($name)
        if (-not $hasDe -and -not $hasEe) {
            # The copy alone (most facts): no rule to run.
            $fields[$name] = [ordered]@{ value = $copy.facts[$name]; source = $copySource; at = $copyAt; chain = $copyChain; sure = 'read'; alternatives = @() }
            continue
        }
        $ov = @(); if ($hasDe) { $ov += , (New-PantheonRecordCandidate -Value $de.facts[$name] -Source 'de-profile' -At $deAt) }; if ($hasEe) { $ov += , $over[$name] }
        $fields[$name] = Resolve-PantheonRecordField -Rule (Get-PantheonRecordRule $name) -Base (New-PantheonRecordCandidate -Value $copy.facts[$name] -Source $copySource -At $copyAt) -Overlays $ov -Off $off
    }
    foreach ($name in @($de.facts.Keys)) {
        if ($fields.ContainsKey($name)) { continue }
        $ov = @(New-PantheonRecordCandidate -Value $de.facts[$name] -Source 'de-profile' -At $deAt); if ($over.ContainsKey($name)) { $ov += , $over[$name] }
        $f = Resolve-PantheonRecordField -Rule (Get-PantheonRecordRule $name) -Overlays $ov -Off $off
        if ($f) { $fields[$name] = $f } else { $fields[$name] = [ordered]@{ value = $null; source = $null; at = 0; chain = 9; sure = 'none'; alternatives = @(Get-PantheonRecordAlt $ov[0] 'off') } }
    }
    foreach ($name in @($over.Keys)) {
        if ($fields.ContainsKey($name)) { continue }
        $c = $over[$name]
        $fields[$name] = [ordered]@{ value = $c.value; source = $c.source; at = [long]$c.at; chain = [int]$c.chain; sure = $c.sure; alternatives = @() }
    }
    $lastEe = [long]0; foreach ($c in $over.Values) { if ([long]$c.at -gt $lastEe) { $lastEe = [long]$c.at } }
    return [ordered]@{
        v = 1; key = $Key
        copy = [ordered]@{ source = $(if ($copy.count -gt 0) { $copySource } else { $null }); at = $copyAt; count = $copy.count }
        de = [ordered]@{ at = $deAt; count = $de.count; fill = ($DeFill -ne 'off') }
        eelog = [ordered]@{ after = $copyAt; lastAt = $lastEe; facts = $over.Count }
        fields = $fields
        notes = @($notes)
    }
}

function ConvertTo-PantheonRecordJson {
    # The record (or an answer holding it) as JSON, quickly: through ConvertTo-Json the 3,000 facts of a large account
    # took seconds. '' for nothing.
    param($Value)
    if ($null -eq $Value) { return '' }
    if ($null -eq $script:RecSer) { $script:RecSer = New-PantheonSerializer }
    return $script:RecSer.Serialize((Get-PantheonEventPlain $Value))
}

Export-ModuleMember -Function Get-PantheonHubSyndicate, Get-PantheonKeptMasteredCount, Read-PantheonMasteredCountFile, Write-PantheonMasteredCountFile, Get-PantheonBaselineRuleStamp, Get-PantheonBaselineMasteryFailures, Get-PantheonInventoryMasteredCount, Get-PantheonMetaSourceTime, Get-PantheonAccountBaseline, Get-PantheonAccountBaselineStamp, Resolve-PantheonMergeField, Get-PantheonSourceChain, Get-PantheonRecordRule, Resolve-PantheonRecordField, New-PantheonRecordCandidate, Get-PantheonRecordWeekEnd, Get-PantheonEeOverlayCandidates, Get-PantheonAccountRecord, ConvertTo-PantheonRecordJson
