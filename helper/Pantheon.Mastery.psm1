# Pantheon mastery rule, helper side (data convergence step 1b, 2026-12-19; the engine's own rule since 0.1.89).
# Windows PowerShell 5.1.
#
# One definition of "mastered" for the whole of Pantheon: Lugh's, in app/js/engine/progress.js (PantheonProgress:
# masterable, masteryKind, masteryRule, topRank, ampCounts, modularPart). The helper no longer keeps a copy of it: the
# rule table is made by that code itself, run in Windows' own JavaScript engine (Invoke-PantheonEngine) over the
# page's catalogue of the current game build (PantheonGameData.buildCatalogue over the build's raw Export*.json). So
# the helper counts what the page counts, modular gear included: Amps by their prism, Zaws by their strike, Kitguns by
# their chamber, MOAs and Hounds by their model, K-Drives by their deck, and the Plexus.
#   Mastered: XP >= per rank x top rank x top rank (PantheonProgress.isMastered).
# A thing the game data does not list (a newer game, or no game data yet) is judged by the engine's rule for a thing
# with no catalogue row (perRankOf and topRank of its id), after the engine's id rule (PantheonCodex.idOf) is tried.
#
# Reads: <data>\gamedata\current.json and that build's raw Export*.json; app\js\engine (the rule's code).
# Writes: <data>\gamedata\<build>\mastery-rule.json, the table made (atomically, the old one kept as .prev), so a
#         restart does not make it again. Sends nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # New-PantheonSerializer
# (Not -Force: the helper has it loaded already; this makes Invoke-PantheonEngine known here.)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Watch.psm1')

$script:MasteryRuleCache = @{ stamp = ''; rule = $null }
$script:MasteryLooseCache = @{}
$script:MasteryRuleVersion = 2
$script:MasteryEngineFiles = @('codex', 'vocab', 'time', 'format', 'damage', 'kinds', 'labels', 'gamedata', 'progress')
$script:MasteryUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:MasteryNotes = New-Object System.Collections.ArrayList

Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move (Move-PantheonMasteryOneStep)
function Move-PantheonMasteryOneStep {
    # (2026-12-23, one-step writers) -From put in -To's place in one step: Windows' replacing move (MoveFileEx with
    # replace-existing, through Microsoft.VisualBasic's FileSystem.MoveFile), also when there is no file yet. File.Replace
    # is two steps for anyone looking (the old file renamed away, then the new one in), and left no file for a moment at
    # nearly every write (see Move-PantheonFileIntoPlace, Pantheon.Account.psm1). With -Prev, the file it replaces is
    # copied there first. A copy or move refused while someone has the file open (5, 32) is tried again, 10 times
    # about 50 ms apart, unevenly (2026-12-27): five even waits were at times all met by whatever looks at the file.
    param([string]$From, [string]$To, [string]$Prev = '')
    for ($i = 1; ; $i++) {
        try {
            if ($Prev -and [System.IO.File]::Exists($To)) { [System.IO.File]::Copy($To, $Prev, $true) }
            [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($From, $To, $true); return
        }
        catch {
            # (one catch clause, the kind asked inside: see the code rule in Test-Pantheon.ps1)
            $ex = $_.Exception.GetBaseException()
            if ($i -ge 10 -or -not ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }
            Start-Sleep -Milliseconds (Get-Random -Minimum 10 -Maximum 91)
        }
    }
}
function Get-PantheonMasteryAppRoot {
    param($Settings)
    if ($Settings -and $null -ne $Settings.PSObject.Properties['AppRoot'] -and $Settings.AppRoot) { return [string]$Settings.AppRoot }
    return (Join-Path (Split-Path -Parent $PSScriptRoot) 'app')
}

function Get-PantheonMasteryEngineFiles {
    # The engine files the rule needs, those there are on this copy, in order.
    param([string]$AppRoot)
    return @($script:MasteryEngineFiles | Where-Object { Test-Path -LiteralPath (Join-Path $AppRoot "js\engine\$_.js") -PathType Leaf })
}

function Add-PantheonMasteryNote {
    # A problem making the rule: told on the helper's console once per text and kept for Get-PantheonMasteryNotes.
    param([string]$Text)
    if ($script:MasteryNotes -contains $Text) { return }
    [void]$script:MasteryNotes.Add($Text)
    while ($script:MasteryNotes.Count -gt 20) { $script:MasteryNotes.RemoveAt(0) }
    Write-Warning ('Mastery rule: ' + $Text)
}

function Get-PantheonMasteryNotes { return @($script:MasteryNotes) }

function Get-PantheonMasteryBuildFiles {
    # The current game build's raw export files, with a stamp of them and of the rule's code ($null with no game data).
    param($Settings)
    $root = $(if ($Settings -and $null -ne $Settings.PSObject.Properties['DataRoot'] -and $Settings.DataRoot) { [string]$Settings.DataRoot } else { $null })
    if (-not $root) { return $null }
    $pointer = Join-Path (Join-Path $root 'gamedata') 'current.json'
    if (-not (Test-Path -LiteralPath $pointer -PathType Leaf)) { return $null }
    try { $cur = [IO.File]::ReadAllText($pointer) | ConvertFrom-Json } catch { Add-PantheonMasteryNote ('the game data''s current.json could not be read: ' + $_.Exception.Message); return $null }
    if (-not $cur -or $null -eq $cur.PSObject.Properties['build'] -or [string]$cur.build -notmatch '^[A-Za-z0-9._-]{1,80}$' -or [string]$cur.build -match '^\.|\.\.') { return $null }
    $dir = Join-Path (Join-Path $root 'gamedata') ([string]$cur.build)
    # (0.1.89, the stamps at start) One listing of the folder and a FileInfo for each engine file, in plain loops: the
    # same files in the same order (Sort-Object's: the current culture, case not counted) and the same text as the
    # Get-ChildItem, Where-Object, Sort-Object and Get-Item pipelines it replaces, which took ~23 ms on each baseline
    # asked for (~75 ms the first time); now ~5 ms.
    $rawDir = New-Object IO.DirectoryInfo (Join-Path $dir 'raw')
    $listed = @(); if ($rawDir.Exists) { try { $listed = $rawDir.GetFiles('Export*.json') } catch { $listed = @() } }
    $kept = New-Object System.Collections.Generic.List[System.IO.FileInfo]
    foreach ($f in $listed) { if ([IO.Path]::GetFileNameWithoutExtension($f.Name) -match '^Export[A-Za-z]{1,40}$') { $kept.Add($f) } }
    if (-not $kept.Count) { return $null }
    $names = New-Object string[] $kept.Count; $fileArr = $kept.ToArray()
    for ($i = 0; $i -lt $fileArr.Length; $i++) { $names[$i] = $fileArr[$i].Name }
    [Array]::Sort($names, $fileArr, [StringComparer]::CurrentCultureIgnoreCase)
    $files = @($fileArr)
    $app = Get-PantheonMasteryAppRoot -Settings $Settings
    $code = New-Object System.Collections.Generic.List[string]
    foreach ($e in $script:MasteryEngineFiles) {
        $fi = New-Object IO.FileInfo (Join-Path $app "js\engine\$e.js")
        if ($fi.Exists) { $code.Add($e + ':' + $fi.Length + ':' + $fi.LastWriteTimeUtc.Ticks) }
    }
    $sb = [System.Text.StringBuilder]::new()
    foreach ($f in $files) { if ($sb.Length) { [void]$sb.Append('|') }; [void]$sb.Append([IO.Path]::GetFileNameWithoutExtension($f.Name)).Append(':').Append($f.Length).Append(':').Append($f.LastWriteTimeUtc.Ticks) }
    $stamp = 'v' + $script:MasteryRuleVersion + '|' + [string]$cur.build + '|' + $sb.ToString() + '|' + ($code -join '|')
    return [pscustomobject]@{ build = [string]$cur.build; dir = $dir; files = $files; stamp = $stamp; appRoot = $app }
}

function Get-PantheonMasteryRuleStamp {
    # What the rule is made from, for the baseline's stamp ('' with no game data).
    param($Settings)
    $b = Get-PantheonMasteryBuildFiles -Settings $Settings
    if (-not $b) { return '' }
    return $b.stamp
}

function ConvertFrom-PantheonMasteryRuleJson {
    # The engine's table { id: [per, top] | 0 } as a hashtable id -> @{ per; top } | $null.
    param([string]$Json)
    $doc = (New-PantheonSerializer).DeserializeObject($Json)
    if (-not ($doc -is [System.Collections.IDictionary])) { throw 'the rule table is not an object' }
    $rule = @{}
    foreach ($k in $doc.Keys) {
        $v = $doc[$k]
        if ($v -is [System.Array] -and $v.Count -eq 2) { $rule[[string]$k] = @{ per = [double]$v[0]; top = [int]$v[1] } } else { $rule[[string]$k] = $null }
    }
    return $rule
}

function Read-PantheonMasteryRuleFile {
    # The kept table when it was made from the same files and code; else $null.
    param([string]$Path, [string]$Stamp)
    foreach ($p in $Path, ($Path + '.prev')) {
        if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { continue }
        try {
            $doc = (New-PantheonSerializer).DeserializeObject([IO.File]::ReadAllText($p, $script:MasteryUtf8))
            if ($doc -is [System.Collections.IDictionary] -and [string]$doc['stamp'] -ceq $Stamp -and $null -ne $doc['rules']) { return (ConvertFrom-PantheonMasteryRuleJson -Json ((New-PantheonSerializer).Serialize($doc['rules']))) }
        } catch { Add-PantheonMasteryNote ("the kept rule table $([IO.Path]::GetFileName($p)) could not be read and is made again: " + $_.Exception.Message) }
    }
    return $null
}

function Get-PantheonMasteryRule {
    # A table game id -> @{ per; top } of every thing the current game data lists ($null: listed, nothing to master),
    # made by the engine's rule; an empty table with no game data. Kept in memory and on disk per build and code.
    param($Settings)
    $b = Get-PantheonMasteryBuildFiles -Settings $Settings
    if (-not $b) { return @{} }
    if ($script:MasteryRuleCache.stamp -ceq $b.stamp -and $null -ne $script:MasteryRuleCache.rule) { return $script:MasteryRuleCache.rule }
    $path = Join-Path $b.dir 'mastery-rule.json'
    $rule = Read-PantheonMasteryRuleFile -Path $path -Stamp $b.stamp
    # (2026-12-23) Within the wait after a failed run the table is not made: the empty table, and the count made with it
    # is not known (Get-PantheonMasteryFailures rose).
    if ($null -eq $rule -and (Test-PantheonMasteryHeld -Table)) { return @{} }
    if ($null -eq $rule) {
        $globals = @{}; $keys = @()
        foreach ($f in $b.files) { $globals['__file_' + $f.BaseName] = [IO.File]::ReadAllText($f.FullName, $script:MasteryUtf8); $keys += $f.BaseName }
        $globals.__keys = ConvertTo-Json -InputObject @($keys) -Compress
        $step = @'
(function (g) {
  var files = {}, bad = [];
  JSON.parse(g.__keys).forEach(function (k) { try { files[k] = JSON.parse(g['__file_' + k]); } catch (e) { bad.push(k); } g['__file_' + k] = null; });
  var rows = PantheonGameData.buildCatalogue(files), P = PantheonProgress, out = {};
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (!r || typeof r.id !== 'string' || !r.id) continue;
    var m = P.masteryRule(r);
    if (m) out[r.id] = [m.per, m.top]; else if (!(r.id in out)) out[r.id] = 0;
  }
  return JSON.stringify({ rules: out, bad: bad });
})(this);
'@
        try {
            if ($script:MasteryTableFailRuns -gt 0) { $script:MasteryTableFailRuns--; throw 'a run made to fail (the checks)' }
            $json = Invoke-PantheonEngine -AppRoot $b.appRoot -Files (Get-PantheonMasteryEngineFiles -AppRoot $b.appRoot) -Globals $globals -Script $step -MaxMegabytes 512
            Clear-PantheonMasteryWait   # (2026-12-23) a run that works ends the wait
        } catch {
            # (2026-12-23) Not "judged by their path": a count made without the table is not known (the failure rose).
            Add-PantheonMasteryFailure -Table -Message ('the engine could not make the rule table for build ' + $b.build + ': ' + $_.Exception.Message)
            Add-PantheonMasteryNote ('the engine could not make the rule table for build ' + $b.build + ' (a count made without it is not known until it can): ' + $_.Exception.Message)
            return @{}
        } finally { $globals = $null }
        $got = (New-PantheonSerializer).DeserializeObject($json)
        foreach ($k in @($got['bad'])) { if ($k) { Add-PantheonMasteryNote ("the game data's $k.json could not be read; what it lists is judged by its path") } }
        $rulesJson = (New-PantheonSerializer).Serialize($got['rules'])
        $rule = ConvertFrom-PantheonMasteryRuleJson -Json $rulesJson
        try {
            $text = '{"v":' + $script:MasteryRuleVersion + ',"stamp":' + (ConvertTo-Json -InputObject $b.stamp -Compress) + ',"rules":' + $rulesJson + '}'
            $part = $path + '.part'
            [IO.File]::WriteAllText($part, $text, $script:MasteryUtf8)
            Move-PantheonMasteryOneStep -From $part -To $path -Prev ($path + '.prev')   # (2026-12-23) in one step
        } catch { Add-PantheonMasteryNote ('the rule table could not be kept on disk (it is made again after a restart): ' + $_.Exception.Message) }
    }
    $script:MasteryRuleCache = @{ stamp = $b.stamp; rule = $rule }
    $script:MasteryLooseCache = @{}
    return $rule
}

$script:MasteryLooseFailRuns = 0   # (0.1.89) the checks set it: that many engine runs here fail, as an engine that could not judge would
# (2026-12-23, the mastered count not known) Engine runs that failed, or were not made because one failed just before.
# A count whose things could not all be judged is $null (not known), never one too few; one made with the empty table
# while the table's failures rose is not known either and is not kept (Get-PantheonMasteryFailures, Pantheon.Merge). After a
# failed run, none is made for a wait that grows while the runs keep failing (MasteryWaitSteps: 5 s, 30 s, 2 min, then
# 10 min each time), so a page asking again and again does not run the engine each time; a run that works ends the
# wait and starts the steps again.
$script:MasteryFailures = 0
$script:MasteryTableFailures = 0   # of them, the rule table's: a count made with the empty table while this rose is not known
$script:MasteryFailLast = ''
$script:MasteryFailAt = [long]0
$script:MasteryWaitUntil = [DateTime]::MinValue
$script:MasteryWaitSteps = @(5000, 30000, 120000, 600000)   # ms; the last is used for every failure past the others
$script:MasteryFailStreak = 0   # runs failed one after another (a run that works sets it to 0)
$script:MasteryTableFailRuns = 0   # (the checks set it: that many engine runs for the rule table fail)
$script:MasteryLooseHeld = $false   # the last ask for loose rules was held back by the wait (no run made)

function Get-PantheonMasteryFailures {
    # (2026-12-23) { count; table; last; at; waitMs; streak }: how many engine runs for the rule failed or were held
    # back since the helper started (table: those for the rule table), the last one's message and when (unix ms), how
    # long the wait after it still lasts (ms, 0 when none) and how many runs failed one after another. A caller compares
    # the counts before and after its count.
    $left = [long][Math]::Max([double]0, [Math]::Ceiling(($script:MasteryWaitUntil - [DateTime]::UtcNow).TotalMilliseconds))
    return [pscustomobject]@{ count = $script:MasteryFailures; table = $script:MasteryTableFailures; last = $script:MasteryFailLast; at = $script:MasteryFailAt; waitMs = $left; streak = $script:MasteryFailStreak }
}

function Add-PantheonMasteryFailure {
    # (2026-12-23) An engine run that failed ($Message), or one held back by the wait after a failure (-Held). -Again:
    # the count's one ask again, right after its first failed: the same try, so the wait does not grow for it.
    param([string]$Message, [switch]$Held, [switch]$Table, [switch]$Again)
    $script:MasteryFailures++
    if ($Table) { $script:MasteryTableFailures++ }
    if ($Held) { return }
    $script:MasteryFailLast = $Message
    $script:MasteryFailAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if (-not $Again -or $script:MasteryFailStreak -lt 1) { $script:MasteryFailStreak++ }
    $steps = @($script:MasteryWaitSteps)
    $ms = $(if ($steps.Count) { [double]$steps[[Math]::Min($script:MasteryFailStreak, $steps.Count) - 1] } else { 0 })
    $script:MasteryWaitUntil = [DateTime]::UtcNow.AddMilliseconds($ms)
}

function Clear-PantheonMasteryWait {
    # (2026-12-23) An engine run for the rule that worked: the wait after a failure ends, and the next failure waits the
    # first step again. -Reset (the checks): the failed runs made to fail are let go too.
    param([switch]$Reset)
    $script:MasteryFailStreak = 0
    $script:MasteryWaitUntil = [DateTime]::MinValue
    if ($Reset) { $script:MasteryLooseFailRuns = 0; $script:MasteryTableFailRuns = 0; $script:MasteryWaitSteps = @(5000, 30000, 120000, 600000) }
}

function Test-PantheonMasteryHeld {
    # (2026-12-23) Within the wait after a failed engine run: the run is not made, and counted as held.
    param([switch]$Table)
    if ([DateTime]::UtcNow -lt $script:MasteryWaitUntil) { Add-PantheonMasteryFailure -Held -Table:$Table; return $true }
    return $false
}

function Get-PantheonMasteryLooseRules {
    # The engine's rule for ids the table does not hold: the id the engine's id rule (PantheonCodex.idOf) gives when the
    # table holds that, else the rule for a thing with no catalogue row (perRankOf, topRank). id -> @{ key; per; top }.
    # -Again: (2026-12-23) the one asking again within a count, made even within the wait after a failure.
    param($Rule, [string[]]$Ids, [string]$AppRoot, [switch]$Again)
    $want = @($Ids | Where-Object { $_ -and -not $script:MasteryLooseCache.ContainsKey($_) } | Select-Object -Unique)
    $script:MasteryLooseHeld = $false
    if ($want.Count -and -not $Again -and (Test-PantheonMasteryHeld)) { $want = @(); $script:MasteryLooseHeld = $true }
    if ($want.Count) {
        $step = @'
(function (g) {
  var ids = JSON.parse(g.__ids), P = PantheonProgress, C = typeof PantheonCodex !== 'undefined' ? PantheonCodex : null, out = {};
  for (var i = 0; i < ids.length; i++) {
    var id = ids[i], key = C && C.idOf ? C.idOf(id) : id;
    out[id] = { key: key, per: P.perRankOf({ id: id }), top: P.topRank({ id: id, name: '' }) };
  }
  return JSON.stringify(out);
})(this);
'@
        try {
            if ($script:MasteryLooseFailRuns -gt 0) { $script:MasteryLooseFailRuns--; throw 'a run made to fail (the checks)' }
            $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files @(@('codex', 'vocab', 'time', 'format', 'damage', 'kinds', 'progress') | Where-Object { Test-Path -LiteralPath (Join-Path $AppRoot "js\engine\$_.js") -PathType Leaf }) -Globals @{ __ids = (ConvertTo-Json -InputObject @($want) -Compress) } -Script $step -MaxMegabytes 64
            Clear-PantheonMasteryWait   # (2026-12-23) a run that works ends the wait
            $doc = (New-PantheonSerializer).DeserializeObject($json)
            foreach ($id in $want) { $e = $doc[$id]; if ($e) { $script:MasteryLooseCache[$id] = @{ key = [string]$e['key']; per = [double]$e['per']; top = [int]$e['top'] } } }
        } catch {
            Add-PantheonMasteryFailure -Again:$Again -Message ('the engine could not judge ' + $want.Count + ' things the game data does not list: ' + $_.Exception.Message)
            Add-PantheonMasteryNote ('the engine could not judge ' + $want.Count + ' things the game data does not list; a count that needs them is not known until it can: ' + $_.Exception.Message)
        }
    }
    $out = @{}
    foreach ($id in $Ids) { if ($id -and $script:MasteryLooseCache.ContainsKey($id)) { $out[$id] = $script:MasteryLooseCache[$id] } }
    return $out
}

function Get-PantheonMasteryRuleFor {
    # The rule for one game id: the table's when it lists the thing ($null: listed, nothing to master), else the
    # engine's for a thing it does not list ($null when the engine could not say).
    param($Rule, [string]$Id, [string]$AppRoot = '')
    if ($Rule -and $Rule.ContainsKey($Id)) { return $Rule[$Id] }
    if (-not $AppRoot) { $AppRoot = Get-PantheonMasteryAppRoot -Settings $null }
    $l = (Get-PantheonMasteryLooseRules -Rule $Rule -Ids @($Id) -AppRoot $AppRoot)[$Id]
    if (-not $l) { return $null }
    if ($Rule -and $l.key -cne $Id -and $Rule.ContainsKey($l.key)) { return $Rule[$l.key] }
    return @{ per = $l.per; top = $l.top }
}

function Test-PantheonMastered {
    # Is this XP the full mastery of that thing?
    param($Rule, [string]$Id, [double]$Xp, [string]$AppRoot = '')
    $r = Get-PantheonMasteryRuleFor -Rule $Rule -Id $Id -AppRoot $AppRoot
    if ($null -eq $r) { return $false }
    return ($Xp -ge ([double]$r.per * $r.top * $r.top))
}

function Get-PantheonMasteredCount {
    # How many of these { id, xp } readings are mastered (each game id once, at its highest XP). The ids the table does
    # not hold are judged by the engine in one go.
    # (0.1.89, the baseline at start) One loop, each rule looked up here as Get-PantheonMasteryRuleFor does it (the
    # table's; else the engine's for an unlisted id, by the id it maps to when the table holds that): a function call
    # per reading took ~0.4 ms and ~88 KB each, 0.25-0.4 s for a large account. The same counts as
    # Get-PantheonMasteredCountOneByOne, the way it was counted before (a check compares them).
    param($Rule, $Readings, [string]$AppRoot = '')
    if (-not $AppRoot) { $AppRoot = Get-PantheonMasteryAppRoot -Settings $null }
    $hasRule = ($null -ne $Rule)
    $best = @{}
    foreach ($x in @($Readings)) { if ($x -and $x.id) { $k = [string]$x.id; $v = [double]$x.xp; if (-not $best.ContainsKey($k) -or $v -gt $best[$k]) { $best[$k] = $v } } }
    $loose = New-Object System.Collections.ArrayList
    foreach ($k in $best.Keys) { if (-not ($hasRule -and $Rule.ContainsKey($k))) { [void]$loose.Add($k) } }
    $looseRules = $(if ($loose.Count) { Get-PantheonMasteryLooseRules -Rule $Rule -Ids @($loose) -AppRoot $AppRoot } else { @{} })
    # The ids the engine could not judge are asked once more, together (the count one at a time asked again for each).
    $again = @(foreach ($k in $loose) { if (-not $looseRules.ContainsKey($k)) { $k } })
    # (2026-12-23) Not when the first ask was held back by the wait after a failure: then no run is made at all.
    if ($again.Count -and -not $script:MasteryLooseHeld) { $more = Get-PantheonMasteryLooseRules -Rule $Rule -Ids $again -AppRoot $AppRoot -Again; foreach ($k in @($more.Keys)) { $looseRules[$k] = $more[$k] } }
    # (2026-12-23) A thing the engine still could not judge makes the count not known ($null), never one too few.
    foreach ($k in $loose) { if (-not $looseRules.ContainsKey($k)) { return $null } }
    $n = 0
    foreach ($k in $best.Keys) {
        if ($hasRule -and $Rule.ContainsKey($k)) { $r = $Rule[$k] }
        else {
            $l = $looseRules[$k]
            if (-not $l) { continue }
            if ($hasRule -and $l.key -cne $k -and $Rule.ContainsKey($l.key)) { $r = $Rule[$l.key] } else { $r = @{ per = $l.per; top = $l.top } }
        }
        if ($null -eq $r) { continue }   # listed, nothing to master
        if ($best[$k] -ge ([double]$r.per * $r.top * $r.top)) { $n++ }
    }
    return $n
}

function Get-PantheonMasteredCountOneByOne {
    # The count as it was made before 0.1.89's single loop (Test-PantheonMastered for each reading), kept for the check
    # that the two give the same counts.
    param($Rule, $Readings, [string]$AppRoot = '')
    if (-not $AppRoot) { $AppRoot = Get-PantheonMasteryAppRoot -Settings $null }
    $best = @{}
    foreach ($x in @($Readings)) { if ($x -and $x.id) { $k = [string]$x.id; $v = [double]$x.xp; if (-not $best.ContainsKey($k) -or $v -gt $best[$k]) { $best[$k] = $v } } }
    $loose = @($best.Keys | Where-Object { -not ($Rule -and $Rule.ContainsKey($_)) })
    if ($loose.Count) { [void](Get-PantheonMasteryLooseRules -Rule $Rule -Ids $loose -AppRoot $AppRoot) }
    $n = 0
    foreach ($k in $best.Keys) { if (Test-PantheonMastered -Rule $Rule -Id $k -Xp $best[$k] -AppRoot $AppRoot) { $n++ } }
    return $n
}

Export-ModuleMember -Function Get-PantheonMasteryRule, Get-PantheonMasteryRuleStamp, Get-PantheonMasteryRuleFor, Test-PantheonMastered, Get-PantheonMasteredCount, Get-PantheonMasteredCountOneByOne, Get-PantheonMasteryNotes, Get-PantheonMasteryFailures, Clear-PantheonMasteryWait
