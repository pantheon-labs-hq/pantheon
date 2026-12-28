Set-StrictMode -Version Latest

# (2026-12-25, the owner: "The kill counter that's displayed during the mission needs to be checked against the data for
# the actual mission numbers. And that number, that margin for error, has to be reduced and accounted for.")
# The game's log has no line for a kill, so the live counter takes the enemies made less those alive: too many, as some
# die by themselves (an expired ghoul, a drill). The game's own count is in the player's public profile (Stats.Enemies:
# kills per enemy type), which Pantheon reads about every 2 hours of play anyway; nothing more is asked of DE here.
# Each reading is set against the one before (Add-PantheonKillCheckReading), and the growth against the missions the
# ledger has between the two (Resolve-PantheonKillCheck). That gives
#   - each mission's kills as the game counted them (games): exact, or shared out by the enemies made when several
#     missions in one stretch had the same types. In a squad the profile holds the player's own kills only;
#   - from solo stretches, how many of each type made were counted (shares), which the live counter then uses
#     (Get-PantheonKillShares: app\data\kill-shares.json, measured by hand, with what this PC learned added).
# Kept in accounts\<key>\kill-check.json: counts, times and enemy types only. A stretch is used only when the missions
# the game counts as completed in it are all in the ledger; otherwise nothing is learned and no number is given.
# (2026-12-27, a real mission, its count far too low) Enemies left alive are no lesson: two Spy missions, most of
# whose enemies were never fought, had taught that such enemies hardly ever count, and the next Survival's kills of them
# were taken off. A stretch teaches only when nearly all that should count did (KillTeachPart), few examples can't push a
# share far down (KillFew), and the live counter takes new shares at a mission's start only. What was learned before (v 1)
# can't be told right from wrong: it is kept as sharesV1 and not used.
#   { v, last: { at, missions, kills: { type: n } }, open: [{ from, to, missions, kills }],
#     shares: { type: [made, counted] }, sharesV1, games: { missionId: { kills, exact, own, at, to } } }   (to: the end of its stretch, 0 before 2026-12-26)

Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')   # the accounts' folders, files and lock
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Read-PantheonOwnFile: never saved from an older copy

$script:KillEdgeMs = 180000          # a mission that ends this near a reading may be on either side of it
$script:KillOpenKeepMs = 604800000   # a stretch still not matched after a week is let go
$script:KillGamesKeep = 1000         # missions whose number is kept, the newest
$script:KillTeachPart = 0.9          # a stretch teaches when this part of the kills expected from its enemies was counted
$script:KillFew = 300                # a type the table lacks, made fewer times than this: its share is held at KillFewLeast
$script:KillFewLeast = 0.8
$script:KillSeed = $null

function Get-PantheonKillSeed {
    # The shares measured by hand, the names that differ between the log and the profile, and what is never a kill.
    if ($null -eq $script:KillSeed) {
        $seed = @{ alias = @{}; never = @{}; types = @{} }
        try {
            $j = [IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\app\data\kill-shares.json'), [Text.UTF8Encoding]::new($false)) | ConvertFrom-Json
            foreach ($p in $j.alias.PSObject.Properties) { $seed.alias[$p.Name] = [string]$p.Value }
            foreach ($n in $j.never) { $seed.never[[string]$n] = $true }
            foreach ($p in $j.types.PSObject.Properties) { $seed.types[$p.Name] = @([int]$p.Value[0], [int]$p.Value[1]) }
        } catch { Write-Host ('Kill shares: the table could not be read: ' + $_.Exception.Message) }
        $script:KillSeed = $seed
    }
    return $script:KillSeed
}

function ConvertTo-PantheonKillType {
    # One name for an enemy type in the log ("GhoulExpired", "RifleLancerAgentNoCover") and in the profile
    # ("/Lotus/Types/Enemies/.../RifleLancerAvatarLeader", an Eximus): "RifleLancer".
    param([string]$Name)
    $n = ($Name -replace '^.*/', '') -creplace '(?<=.)(Avatar|Agent(?=NoCover|\d*$)).*$', ''
    $alias = (Get-PantheonKillSeed).alias
    if ($alias.ContainsKey($n)) { return $alias[$n] }
    return $n
}

function Get-PantheonKillField { param($Object, [string]$Name) if ($null -ne $Object -and $Object.PSObject.Properties[$Name]) { return $Object.$Name } return $null }

function ConvertTo-PantheonKillTable {
    # A JSON object of numbers as a hashtable.
    param($Object)
    $out = @{}
    if ($null -ne $Object) { foreach ($p in $Object.PSObject.Properties) { $out[$p.Name] = [long]$p.Value } }
    return $out
}

function Get-PantheonKillCheckPath { param($Settings, [string]$Key) return (Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'kill-check.json') }

function Read-PantheonKillCheck {
    param([string]$Path)
    $doc = @{ last = $null; open = @(); shares = @{}; sharesV1 = $null; games = [ordered]@{} }
    $j = Read-PantheonOwnFile -Path $Path -Needs 'games'
    if ($null -eq $j) { return $doc }
    $one = { param($o) @{ from = [long](Get-PantheonKillField $o 'from'); to = [long](Get-PantheonKillField $o 'to'); missions = [long]$o.missions; kills = (ConvertTo-PantheonKillTable $o.kills) } }
    $last = Get-PantheonKillField $j 'last'
    if ($last) { $doc.last = @{ at = [long]$last.at; missions = [long]$last.missions; kills = (ConvertTo-PantheonKillTable $last.kills) } }
    $doc.open = @(foreach ($o in @(Get-PantheonKillField $j 'open')) { if ($o) { & $one $o } })
    $shares = Get-PantheonKillField $j 'shares'
    if ([int](Get-PantheonKillField $j 'v') -lt 2) { $doc.sharesV1 = $shares }
    else {
        $doc.sharesV1 = Get-PantheonKillField $j 'sharesV1'
        if ($shares) { foreach ($p in $shares.PSObject.Properties) { $doc.shares[$p.Name] = @([int]$p.Value[0], [int]$p.Value[1]) } }
    }
    $games = Get-PantheonKillField $j 'games'
    if ($games) { foreach ($p in $games.PSObject.Properties) { $doc.games[$p.Name] = [ordered]@{ kills = [int]$p.Value.kills; exact = [bool]$p.Value.exact; own = [bool]$p.Value.own; at = [long]$p.Value.at; to = [long](Get-PantheonKillField $p.Value 'to') } } }
    return $doc
}

function Save-PantheonKillCheck {
    param([string]$Path, $Doc)
    $ids = @($Doc.games.Keys)
    if ($ids.Count -gt $script:KillGamesKeep) { foreach ($id in @($ids | Sort-Object { [long]$Doc.games[$_].at } | Select-Object -First ($ids.Count - $script:KillGamesKeep))) { $Doc.games.Remove($id) } }
    Save-PantheonOwnFile -Path $Path -Json (([ordered]@{ v = 2; last = $Doc.last; open = @($Doc.open); shares = $Doc.shares; sharesV1 = $Doc.sharesV1; games = $Doc.games }) | ConvertTo-Json -Depth 6 -Compress)
}

function Add-PantheonKillCheckReading {
    # One reading of the profile: its kills per type set against the last reading's, the growth kept to be matched. $Lists
    # and $Stats are ConvertFrom-PantheonProfile's. Called with the accounts' lock held (Import-PantheonProfile).
    param($Settings, [string]$Key, [long]$NowMs, $Lists, $Stats)
    if (-not $Lists -or -not $Stats -or -not $Stats.Contains('MissionsCompleted')) { return }
    $kills = @{}
    foreach ($e in $Lists.enemies) {
        if (-not $e.Contains('kills') -or [long]$e.kills -le 0) { continue }
        $t = ConvertTo-PantheonKillType -Name $e.type
        $kills[$t] = [long]$kills[$t] + [long]$e.kills
    }
    if (-not $kills.Count) { return }
    $path = Get-PantheonKillCheckPath -Settings $Settings -Key $Key
    $doc = Read-PantheonKillCheck -Path $path
    $done = [long]$Stats.MissionsCompleted
    if ($doc.last -and $NowMs -gt $doc.last.at) {
        $grown = @{}; $fell = $false
        foreach ($t in $kills.Keys) { $d = $kills[$t] - [long]$doc.last.kills[$t]; if ($d -gt 0) { $grown[$t] = $d } elseif ($d -lt 0) { $fell = $true } }
        # A total that fell is not the same count going on (another account's copy, a reset): nothing is made of it.
        if (-not $fell -and $done -ge $doc.last.missions -and ($grown.Count -or $done -gt $doc.last.missions)) {
            $doc.open = @($doc.open) + @(@{ from = $doc.last.at; to = $NowMs; missions = $done - $doc.last.missions; kills = $grown })
        }
    }
    $doc.last = @{ at = $NowMs; missions = $done; kills = $kills }
    $doc.open = @($doc.open | Where-Object { $NowMs - $_.to -lt $script:KillOpenKeepMs })
    Save-PantheonKillCheck -Path $path -Doc $doc
}

function Resolve-PantheonKillStretch {
    # One stretch between two readings against its missions (@{ id; endedAt; ok; squad; made: @{ type: n } }): the game's
    # kills per mission, and the shares when all were solo. $null when it cannot be told (yet).
    param($Stretch, [object[]]$Missions)
    $near = { param($m) [Math]::Abs($m.endedAt - $Stretch.from) -lt $script:KillEdgeMs -or [Math]::Abs($m.endedAt - $Stretch.to) -lt $script:KillEdgeMs }
    $edge = @($Missions | Where-Object { & $near $_ })
    $in = @($Missions | Where-Object { $_.endedAt -gt $Stretch.from -and $_.endedAt -lt $Stretch.to -and -not (& $near $_) })
    if ($edge.Count) {
        # A mission that ended about when the profile was read may be in it or not: the game's count of missions tells,
        # when it was completed (one left or failed raises nothing).
        if (@($edge | Where-Object { -not $_.ok }).Count) { return $null }
        if (@($in | Where-Object { $_.ok }).Count + $edge.Count -eq $Stretch.missions) { $in = @($in) + $edge }
    }
    if (-not $in.Count -or @($in | Where-Object { $_.ok }).Count -ne $Stretch.missions) { return $null }
    $made = @{}; $all = 0
    foreach ($m in $in) { foreach ($t in $m.made.Keys) { $made[$t] = [int]$made[$t] + $m.made[$t]; $all += $m.made[$t] } }
    $sum = [long]0; $loose = [long]0
    foreach ($t in $Stretch.kills.Keys) { $sum += $Stretch.kills[$t]; if (-not $made.ContainsKey($t)) { $loose += $Stretch.kills[$t] } }
    $games = @{}
    if ($in.Count -eq 1) { $games[$in[0].id] = @{ kills = $sum; exact = $true } }
    elseif ($all -gt 0) {
        # Several missions: a type made in one of them is that one's; one made in more is shared out by the number made,
        # and so are kills of a type no mission's log names (a squad member's log has only part of them).
        foreach ($m in $in) {
            $k = 0.0; $exact = ($loose -eq 0); $own = 0
            foreach ($t in $m.made.Keys) {
                $own += $m.made[$t]
                if (-not $Stretch.kills.ContainsKey($t)) { continue }
                $k += $Stretch.kills[$t] * $m.made[$t] / $made[$t]
                if ($made[$t] -ne $m.made[$t]) { $exact = $false }
            }
            $games[$m.id] = @{ kills = [int][Math]::Round($k + $loose * $own / $all); exact = $exact }
        }
    }
    $shares = @{}
    # (2026-12-25) Nor from a Crossfire: there the other faction kills some of them.
    # (2026-12-27) Nor when many more were left than die by themselves: they were alive (a Spy, a run to the exit).
    # Kills under a name no mission's log has are among those that counted.
    $types = (Get-PantheonKillSeed).types; $due = 0.0; $got = $loose
    foreach ($t in $made.Keys) {
        $due += $made[$t] * $(if ($types.ContainsKey($t)) { $types[$t][1] / [double]$types[$t][0] } else { 1.0 })
        if ($Stretch.kills.ContainsKey($t)) { $got += [Math]::Min([long]$made[$t], [long]$Stretch.kills[$t]) }
    }
    if ($got -ge $script:KillTeachPart * $due -and @($in | Where-Object { $_.squad -ne 1 -or $_['crossfire'] }).Count -eq 0) {
        foreach ($t in $made.Keys) {
            $g = $(if ($Stretch.kills.ContainsKey($t)) { [int]$Stretch.kills[$t] } else { 0 })
            # More kills than made: not one count of the same thing. None at all while kills of an unknown name are left
            # over: the two may be one type under two names.
            if ($g -gt $made[$t] -or ($g -eq 0 -and $loose -gt 0)) { continue }
            $shares[$t] = @($made[$t], $g)
        }
    }
    return @{ missions = $in; games = $games; shares = $shares }
}

function Get-PantheonKillMissions {
    # The ledger's missions that ended in the stretches' time, as Resolve-PantheonKillStretch wants them.
    param([string]$Path, [long]$FromMs)
    if (-not (Test-Path -LiteralPath $Path)) { return @() }
    $rows = New-Object System.Collections.ArrayList
    $lines = [IO.File]::ReadAllLines($Path, [Text.UTF8Encoding]::new($false))
    # The ledger is oldest first: read from its end, and stop at the first mission that ended before the time asked.
    for ($i = $lines.Length - 1; $i -ge 0; $i--) {
        if (-not $lines[$i]) { continue }
        try { $m = $lines[$i] | ConvertFrom-Json } catch { continue }
        $end = [long](Get-PantheonKillField $m 'endedAt')
        if (-not $end) { continue }
        # (2026-12-26) a row whose time another mission's record has (Pantheon.EeLog.psm1, 'replaced') would count twice
        if (@(foreach ($c in @(Get-PantheonKillField $m 'checks')) { if ($c -and $c.rule -eq 'orphan' -and $c.action -eq 'replaced') { $c } }).Count) { continue }
        if ($end -lt $FromMs - $script:KillEdgeMs) { break }
        $made = @{}; $list = Get-PantheonKillField $m 'enemies'; $never = (Get-PantheonKillSeed).never
        if ($list) { foreach ($p in $list.PSObject.Properties) { $t = ConvertTo-PantheonKillType -Name $p.Name; if (-not $never.ContainsKey($t)) { $made[$t] = [int]$made[$t] + [int]$p.Value } } }
        [void]$rows.Add(@{ id = [string]$m.id; endedAt = $end; ok = ([string](Get-PantheonKillField $m 'outcome') -eq 'succeeded'); squad = [int](Get-PantheonKillField $m 'squadMax'); made = $made; crossfire = ([string](Get-PantheonKillField $m 'faction') -eq 'Grineer and Corpus') })
    }
    return $rows.ToArray()
}

function Resolve-PantheonKillCheck {
    # Every stretch still open tried against the ledger; what was matched is saved. Gives the check as it stands.
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return $null }
    $path = Get-PantheonKillCheckPath -Settings $Settings -Key $Key
    $doc = Read-PantheonKillCheck -Path $path
    if (-not @($doc.open).Count) { return $doc }
    $from = [long](@($doc.open | ForEach-Object { $_.from }) | Measure-Object -Minimum).Minimum
    $missions = @(Get-PantheonKillMissions -Path (Join-Path (Split-Path $path) 'missions.jsonl') -FromMs $from)
    $still = @(); $any = $false
    foreach ($s in $doc.open) {
        $r = Resolve-PantheonKillStretch -Stretch $s -Missions $missions
        if ($null -eq $r) { $still += $s; continue }
        $any = $true
        foreach ($m in $r.missions) { if ($r.games.ContainsKey($m.id)) { $doc.games[$m.id] = [ordered]@{ kills = [int]$r.games[$m.id].kills; exact = [bool]$r.games[$m.id].exact; own = ($m.squad -ne 1); at = $m.endedAt; to = $s.to } } }
        foreach ($t in $r.shares.Keys) { $had = $(if ($doc.shares.ContainsKey($t)) { $doc.shares[$t] } else { @(0, 0) }); $doc.shares[$t] = @(($had[0] + $r.shares[$t][0]), ($had[1] + $r.shares[$t][1])) }
    }
    if ($any) { $doc.open = $still; Invoke-PantheonAccountLocked -Settings $Settings -Do { Save-PantheonKillCheck -Path $path -Doc $doc } | Out-Null }
    return $doc
}

function Get-PantheonKillShares {
    # What the live counter goes by: @{ types: @{ type: @(made, counted) }; never; alias }, the table's and every
    # account's own learning added up (an enemy dies by itself whoever plays).
    param($Settings)
    $seed = Get-PantheonKillSeed
    $types = @{}
    foreach ($t in $seed.types.Keys) { $types[$t] = $seed.types[$t] }
    $root = Get-PantheonAccountsRoot -Settings $Settings
    if (Test-Path -LiteralPath $root) {
        foreach ($d in Get-ChildItem -LiteralPath $root -Directory) {
            $file = Join-Path $d.FullName 'kill-check.json'
            if (-not (Test-Path -LiteralPath $file)) { continue }
            $doc = Read-PantheonKillCheck -Path $file
            foreach ($t in $doc.shares.Keys) { $had = $(if ($types.ContainsKey($t)) { $types[$t] } else { @(0, 0) }); $types[$t] = @(($had[0] + $doc.shares[$t][0]), ($had[1] + $doc.shares[$t][1])) }
        }
    }
    foreach ($t in @($types.Keys)) {
        $n = $types[$t][0]
        if (-not $seed.types.ContainsKey($t) -and $n -lt $script:KillFew) { $types[$t] = @($n, [Math]::Max([int]$types[$t][1], [int][Math]::Ceiling($script:KillFewLeast * $n))) }
    }
    return @{ types = $types; never = $seed.never; alias = $seed.alias }
}

Export-ModuleMember -Function ConvertTo-PantheonKillType, Add-PantheonKillCheckReading, Resolve-PantheonKillStretch, Resolve-PantheonKillCheck, Get-PantheonKillShares
