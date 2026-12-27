Set-StrictMode -Version Latest

# (2026-12-26, the owner said yes to "Pantheon checks its own figures": most of what a night of play showed to be wrong had
# caused no error at all) Pantheon's own results held against each other. Two readers that do not know of each other tell
# of the same mission: the live view as it is played (its tally, Pantheon.MissionTally.psm1) and the mission list made
# from the whole log (missions.jsonl); and the game's own count of kills comes from the public profile
# (Pantheon.KillCheck.psm1). Where they disagree, one of them is wrong. What the mission list doubts itself is told too.
# Runs after the mission list was worked out, on that background thread, and looks only at missions that ended since the
# last time, two minutes ago or more. The first time ever it only notes where it begins: old missions were made by older
# versions.
# It corrects nothing. Each finding is { step; problem; detail }: problem is one of the fixed sentences below, without a
# figure or a name, as it may be sent in an error report; detail has the figures and never leaves the PC.
# Kept in accounts\<key>\self-check.json: { v, upTo, kills: [ the stretches of the kill check already looked at ] }.
# What it cannot tell: which of the two is wrong, and anything both have wrong.

Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # the account playing, and its folder
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')         # Write-PantheonJsonFile
Import-Module (Join-Path $PSScriptRoot 'Pantheon.KillCheck.psm1')

$script:SelfSettleMs = 120000      # a mission that ended less than this ago may still change
$script:SelfEndMs = 60000          # the two readers' ends may be this far apart (30 s and less in nearly all real missions)
$script:SelfKillPart = 0.10        # the kill counter's fault, beside its own margin: a tenth of the game's count
$script:SelfTailBytes = 1MB        # of the mission list, its end only (a mission is 6 KB, 25 at most)
$script:SelfEveryMs = 300000       # not again within five minutes
$script:SelfUtf8 = New-Object System.Text.UTF8Encoding($false)
# What the mission list doubts itself (the rules of its checks). "credits" is not here: credits spent beside a mission
# raise it, which is no fault.
$script:SelfRules = @{
    'node' = 'A mission''s place is not on the star chart'
    'no-result' = 'A mission in the list has no result'
    'orphan' = 'A mission in the list is no longer found in its log'
}

function Get-PantheonSelfField { param($Object, [string]$Name) if ($null -ne $Object -and $Object.PSObject.Properties[$Name]) { return $Object.$Name } return $null }

function Read-PantheonSelfLines {
    # The JSON lines at the end of a file, oldest first; the first is left out when it was cut.
    param([string]$Path, [long]$MaxBytes = $script:SelfTailBytes)
    if (-not [IO.File]::Exists($Path)) { return , @() }
    $s = New-Object IO.FileStream($Path, 'Open', 'Read', 'ReadWrite, Delete')
    try {
        $cut = $s.Length -gt $MaxBytes
        if ($cut) { [void]$s.Seek(-$MaxBytes, 'End') }
        $lines = (New-Object IO.StreamReader($s, $script:SelfUtf8)).ReadToEnd() -split "`n"
    } finally { $s.Dispose() }
    if ($cut) { $lines = @($lines | Select-Object -Skip 1) }
    return , @(foreach ($l in $lines) { if ($l.Trim()) { try { $l | ConvertFrom-Json } catch { Write-Verbose 'a line that is not whole' } } })
}

function New-PantheonSelfFinding { param([string]$Step, [string]$Problem, [string]$Detail) return @{ step = "Own check: $Step"; problem = $Problem; detail = $Detail } }

function Test-PantheonSelfMissions {
    # The missions that ended in (FromMs, ToMs] held against the tallies, against each other and by themselves. -Missions:
    # the mission list's rows, oldest first, also earlier ones; -Tallies: the live view's.
    param([object[]]$Missions, [object[]]$Tallies, [long]$FromMs, [long]$ToMs)
    $end = { param($m) [long](Get-PantheonSelfField $m 'endedAt') }
    $in = { param([long]$At) $At -gt $FromMs -and $At -le $ToMs }
    $rows = @($Missions | Where-Object { $_ } | Sort-Object { [long]$_.startedAt })
    $prev = $null
    foreach ($m in $rows) {
        $e = & $end $m; $what = "$(Get-PantheonSelfField $m 'missionType') $(Get-PantheonSelfField $m 'node')"
        if (& $in $e) {
            $ran = [long](Get-PantheonSelfField $m 'durationMs'); $inside = [long](Get-PantheonSelfField $m 'inMissionMs'); $start = [long]$m.startedAt
            if ($e -lt $start -or [Math]::Abs($e - $start - $ran) -gt 2000 -or $inside -gt $ran + 2000) { New-PantheonSelfFinding 'missions' 'A mission''s times do not add up' "$what, from start to end $($e - $start) ms, said to have run $ran ms, $inside ms in the mission" }
            if ($prev -and (& $end $prev) - 2000 -gt $start) { New-PantheonSelfFinding 'missions' 'Two missions in the list overlap' "$what began $((& $end $prev) - $start) ms before the end of $(Get-PantheonSelfField $prev 'missionType') $(Get-PantheonSelfField $prev 'node')" }
            foreach ($c in @(Get-PantheonSelfField $m 'checks')) {
                if ($c -and $c.action -eq 'doubt' -and $script:SelfRules.ContainsKey([string]$c.rule)) { New-PantheonSelfFinding 'missions' $script:SelfRules[[string]$c.rule] "$what, $($c.text)" }
            }
            $own = Get-PantheonSelfField (Get-PantheonSelfField $m 'usage') 'checks'
            if ((Get-PantheonSelfField $own 'abilityNotNegative') -eq $false) { New-PantheonSelfFinding 'missions' 'The affinity of a mission''s weapons is more than its Warframe got' $what }
        }
        if (& $end $m) { $prev = $m }
    }
    foreach ($t in @($Tallies | Where-Object { $_ })) {
        $e = [long]$t.endedAt
        # Only a mission followed as it was played: one read again later may lack its end.
        if (-not (& $in $e) -or -not $t.seen) { continue }
        $m = $null; foreach ($r in $rows) { if ([Math]::Abs([long]$r.startedAt - [long]$t.startedAt) -le 5000) { $m = $r; break } }
        if (-not $m) {
            # The two may begin one mission at different levels of it: one that lies over it is it.
            $over = @($rows | Where-Object { [long]$_.startedAt -lt $e -and (& $end $_) -gt [long]$t.startedAt })
            if (-not $over.Count) { New-PantheonSelfFinding 'missions' 'A mission seen as it was played is missing from the list' "$($t.node), $($e - [long]$t.startedAt) ms" }
            continue
        }
        # (The lounge of a Tenno game table is entered and left at will: its two ends are of different things.)
        $off = (& $end $m) - $e
        if ((& $end $m) -and [Math]::Abs($off) -gt $script:SelfEndMs -and (Get-PantheonSelfField $m 'missionType') -ne 'MT_PVP') { New-PantheonSelfFinding 'missions' 'A mission''s end differs between the live view and the list' "$(Get-PantheonSelfField $m 'missionType') $($t.node), the list ends $off ms after the live view" }
    }
}

function Test-PantheonSelfKills {
    # The kill counter against the game's own count, over each stretch between two readings of the profile whose missions
    # were all played alone and all have a tally. Whole stretches only: how the game's number is shared out among several
    # missions is an estimate itself. -Games: the kill check's (missionId -> { kills; own; to }). Gives @{ findings; done }.
    param($Games, [object[]]$Tallies, [object[]]$Done = @())
    $byTo = @{}
    foreach ($id in @($Games.Keys)) { $g = $Games[$id]; $to = [string]$g.to; if ($to -and $to -ne '0' -and $Done -notcontains $to) { if (-not $byTo.ContainsKey($to)) { $byTo[$to] = @() }; $byTo[$to] += , @{ start = [long](([string]$id -split '-')[-1]); game = $g } } }
    $found = @()
    foreach ($to in @($byTo.Keys)) {
        $game = 0; $live = 0; $margin = 0; $whole = $true
        foreach ($m in $byTo[$to]) {
            $t = $null; foreach ($x in $Tallies) { if ($x -and [Math]::Abs([long]$x.startedAt - $m.start) -le 5000) { $t = $x; break } }
            # A Crossfire is left out: there the other faction's kills raise the count too.
            if ($m.game.own -or -not $t -or $null -eq $t.kills -or $t.crossfire -or [int]$t.squad -gt 1) { $whole = $false; break }
            $game += [int]$m.game.kills; $live += [int]$t.kills; $margin += [int]$t.margin
        }
        if (-not $whole) { continue }
        if ([Math]::Abs($live - $game) -gt [Math]::Max([Math]::Max($margin, 5), $script:SelfKillPart * $game)) { $found += New-PantheonSelfFinding 'kills' 'The kill count differs from the game''s' "$(@($byTo[$to]).Count) missions, Pantheon $live give or take $margin, the game $game" }
    }
    return @{ findings = $found; done = @($byTo.Keys) }
}

function Get-PantheonSelfCheck {
    # Everything new held against each other, for the account playing. The findings, none when there is no account.
    param($Settings, [long]$NowMs)
    $key = Get-PantheonPlayAccountKey -Settings $Settings
    if (-not $key) { return @() }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name 'self-check.json' -Key $key
    if ([IO.File]::Exists($path) -and [Math]::Abs($NowMs - ([DateTimeOffset][IO.File]::GetLastWriteTimeUtc($path)).ToUnixTimeMilliseconds()) -lt $script:SelfEveryMs) { return @() }
    $dir = Split-Path $path
    $games = [ordered]@{}; $check = Resolve-PantheonKillCheck -Settings $Settings -Key $key; if ($check) { $games = $check.games }
    $to = $NowMs - $script:SelfSettleMs
    $was = $null; if ([IO.File]::Exists($path)) { try { $was = [IO.File]::ReadAllText($path, $script:SelfUtf8) | ConvertFrom-Json } catch { $was = $null } }
    $upTo = [long](Get-PantheonSelfField $was 'upTo')
    $found = @()
    if ($upTo -gt 0 -and $upTo -le $NowMs) {
        $tallies = Read-PantheonSelfLines -Path (Join-Path $dir 'mission-tallies.jsonl')
        $found += @(Test-PantheonSelfMissions -Missions (Read-PantheonSelfLines -Path (Join-Path $dir 'missions.jsonl')) -Tallies $tallies -FromMs $upTo -ToMs $to)
        $k = Test-PantheonSelfKills -Games $games -Tallies $tallies -Done @(Get-PantheonSelfField $was 'kills')
        $found += @($k.findings)
    } else { $to = $NowMs }
    # The stretches the kill check still knows are all looked at now; those it let go of need no mark.
    $marks = @($games.Values | ForEach-Object { [string]$_.to } | Where-Object { $_ -and $_ -ne '0' } | Select-Object -Unique)
    Write-PantheonJsonFile -Path $path -Json (([ordered]@{ v = 1; upTo = [Math]::Max($to, $(if ($upTo -le $NowMs) { $upTo } else { 0 })); kills = $marks }) | ConvertTo-Json -Compress)
    return $found
}

Export-ModuleMember -Function Get-PantheonSelfCheck, Test-PantheonSelfMissions, Test-PantheonSelfKills, Read-PantheonSelfLines
