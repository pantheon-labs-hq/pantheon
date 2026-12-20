# Pantheon mastery rule, helper side (data convergence step 1b, 2026-12-19). Windows PowerShell 5.1.
#
# One definition of "mastered" for the whole of Pantheon: a thing is mastered once its mastery XP reaches the XP of
# the rank that gives its full mastery. The reference is Lugh's rule in app/js/engine/progress.js
# (PantheonProgress.masteryRule / isMastered); this module is the same rule for the helper, so the merge's mastered
# count (Pantheon.Merge.psm1) counts what the page counts:
#   XP per rank squared: 1,000 for Warframes, Archwings, Necramechs and companions; 500 for every weapon and amp.
#   Top rank: the game data's maxLevelCap when it gives one (40 for Kuva, Tenet, Coda weapons and Paracesis); 40 for
#   Necramechs; else 30.
#   Mastered: XP >= per rank x top rank x top rank.
# The game data names each thing's kind; a thing it lists that Lugh does not count (hidden from the codex, an arena
# copy, a modular part) is never mastered here either. A thing the game data does not list (a newer game, or no game data yet) is
# judged by its path: /Powersuits/, sentinels and pets 1,000 a rank, the rest 500; rank 40 for the Necramech, Kuva,
# Tenet and Coda folders and Paracesis; else 30.
#
# Reads: <data>\gamedata\current.json and that build's raw ExportWarframes, ExportWeapons, ExportSentinels (kept in
#        memory per build). Writes nothing, sends nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # New-PantheonSerializer

$script:MasteryRuleCache = @{ stamp = ''; rule = $null }
$script:MasteryPerByProduct = @{ Suits = 1000; SpaceSuits = 1000; MechSuits = 1000; Sentinels = 1000; KubrowPets = 1000
    LongGuns = 500; Pistols = 500; Melee = 500; SpaceGuns = 500; SpaceMelee = 500; OperatorAmps = 500; SentinelWeapons = 500 }

function Get-PantheonMasteryBuildFiles {
    # The current game data's three files that list masterable things, with a stamp of them ('' with no game data).
    param($Settings)
    $root = $(if ($Settings -and $null -ne $Settings.PSObject.Properties['DataRoot'] -and $Settings.DataRoot) { [string]$Settings.DataRoot } else { $null })
    if (-not $root) { return $null }
    $pointer = Join-Path (Join-Path $root 'gamedata') 'current.json'
    if (-not (Test-Path -LiteralPath $pointer -PathType Leaf)) { return $null }
    try { $cur = [IO.File]::ReadAllText($pointer) | ConvertFrom-Json } catch { return $null }
    if (-not $cur -or -not $cur.build -or [string]$cur.build -notmatch '^[A-Za-z0-9._-]+$') { return $null }
    $raw = Join-Path (Join-Path (Join-Path $root 'gamedata') ([string]$cur.build)) 'raw'
    $files = @(foreach ($n in 'ExportWarframes', 'ExportWeapons', 'ExportSentinels') { $p = Join-Path $raw ($n + '.json'); if (Test-Path -LiteralPath $p -PathType Leaf) { [pscustomobject]@{ name = $n; path = $p } } })
    $stamp = [string]$cur.build + '|' + (($files | ForEach-Object { $i = Get-Item -LiteralPath $_.path; $_.name + ':' + $i.Length + ':' + $i.LastWriteTimeUtc.Ticks }) -join '|')
    return [pscustomobject]@{ build = [string]$cur.build; files = $files; stamp = $stamp }
}

function Get-PantheonMasteryRuleStamp {
    # What the rule is made from, for the baseline's stamp ('' with no game data).
    param($Settings)
    $b = Get-PantheonMasteryBuildFiles -Settings $Settings
    if (-not $b) { return '' }
    return $b.stamp
}

function Get-PantheonMasteryRule {
    # A table game id -> @{ per; top } of every masterable thing the current game data lists (the same things Lugh
    # counts: not hidden from the codex, no arena copies, no modular parts), or an empty table with no game data.
    param($Settings)
    $b = Get-PantheonMasteryBuildFiles -Settings $Settings
    if (-not $b) { return @{} }
    if ($script:MasteryRuleCache.stamp -eq $b.stamp -and $null -ne $script:MasteryRuleCache.rule) { return $script:MasteryRuleCache.rule }
    $rule = @{}
    $ser = New-PantheonSerializer
    foreach ($f in $b.files) {
        try { $doc = $ser.DeserializeObject([IO.File]::ReadAllText($f.path, [Text.Encoding]::UTF8)) } catch { continue }
        if (-not ($doc -is [System.Collections.IDictionary]) -or -not $doc.ContainsKey($f.name)) { continue }
        foreach ($e in @($doc[$f.name])) {
            if (-not ($e -is [System.Collections.IDictionary]) -or -not $e.ContainsKey('uniqueName') -or -not $e.ContainsKey('name')) { continue }
            $id = [string]$e['uniqueName']; $cat = $(if ($e.ContainsKey('productCategory')) { [string]$e['productCategory'] } else { '' })
            if ($id -match '/OperatorAmplifiers/') { $cat = 'OperatorAmps' }
            elseif ($f.name -eq 'ExportSentinels' -and -not $script:MasteryPerByProduct.ContainsKey($cat)) { $cat = 'Sentinels' }
            # A thing the game data lists but Lugh does not count (hidden, an arena copy, a modular part, not gear) is
            # kept as not masterable ($null), so the path rule below never counts it.
            if (-not $script:MasteryPerByProduct.ContainsKey($cat)) { $rule[$id] = $null; continue }
            if ($e.ContainsKey('excludeFromCodex') -and $e['excludeFromCodex']) { $rule[$id] = $null; continue }
            if ($id -match '(?i)/PvP|PvPVariant|/Conclave/') { $rule[$id] = $null; continue }
            if ($f.name -eq 'ExportWeapons' -and @('LongGuns', 'Pistols', 'Melee') -contains $cat -and ((-not $e.ContainsKey('slot')) -or $null -eq $e['slot'])) { $rule[$id] = $null; continue }
            $name = [string]$e['name']
            $top = 30
            if ($e.ContainsKey('maxLevelCap') -and $e['maxLevelCap'] -and [int]$e['maxLevelCap'] -gt 30) { $top = [int]$e['maxLevelCap'] }
            elseif ($cat -eq 'MechSuits' -or $name -match '^(Kuva|Tenet|Coda|Dual Coda) ' -or $name -match 'Paracesis') { $top = 40 }
            $rule[$id] = @{ per = $script:MasteryPerByProduct[$cat]; top = $top }
        }
    }
    $script:MasteryRuleCache = @{ stamp = $b.stamp; rule = $rule }
    return $rule
}

function Get-PantheonMasteryRuleFor {
    # The rule for one game id: the game data's when it lists the thing ($null: listed, but nothing to master), else
    # the path rule.
    param($Rule, [string]$Id)
    if ($Rule -and $Rule.ContainsKey($Id)) { return $Rule[$Id] }
    $per = $(if ($Id -match '/Powersuits/|/Sentinels/|/Pets/|/Types/Friendly/') { 1000 } else { 500 })
    $top = $(if ($Id -match '/EntratiMech/|/KuvaLich/|/GrnKuvaLich|/BoardExec/|/InfestedLich/|/BallasSword/|Tenet') { 40 } else { 30 })
    return @{ per = $per; top = $top }
}

function Test-PantheonMastered {
    # Is this XP the full mastery of that thing?
    param($Rule, [string]$Id, [double]$Xp)
    $r = Get-PantheonMasteryRuleFor -Rule $Rule -Id $Id
    if ($null -eq $r) { return $false }
    return ($Xp -ge ([double]$r.per * $r.top * $r.top))
}

function Get-PantheonMasteredCount {
    # How many of these { id, xp } readings are mastered (each game id once, at its highest XP).
    param($Rule, $Readings)
    $best = @{}
    foreach ($x in @($Readings)) { if ($x -and $x.id) { $k = [string]$x.id; $v = [double]$x.xp; if (-not $best.ContainsKey($k) -or $v -gt $best[$k]) { $best[$k] = $v } } }
    $n = 0
    foreach ($k in $best.Keys) { if (Test-PantheonMastered -Rule $Rule -Id $k -Xp $best[$k]) { $n++ } }
    return $n
}

Export-ModuleMember -Function Get-PantheonMasteryRule, Get-PantheonMasteryRuleStamp, Get-PantheonMasteryRuleFor, Test-PantheonMastered, Get-PantheonMasteredCount
