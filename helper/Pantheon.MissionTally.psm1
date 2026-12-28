Set-StrictMode -Version Latest

# (2026-12-25, the owner: "an end-of-mission summary card with kills, downs, time and loot, and compare it with your
# personal bests") What the live reading knows of a mission and the mission ledger does not keep: the kills with how far
# they may be off, and who went down. Kept when the mission is over, so that later missions can be set against it.
# Everything here is taken from the live state (Pantheon.Live.psm1) as it stands; no line of the log is read here.
# Kept in accounts\<key>\mission-tallies.jsonl, one line a mission, the newest TallyKeep: counts and times only, never a
# player's name. Nothing is sent anywhere. With no account loaded nothing is kept (the ledger is the account's too).
#   { startedAt, endedAt, node, squad, seen, kills, margin, killsExact, crossfire, you, youKilled, mates, companion,
#     companions, unknown, secondChances, pausedMs (alone, the time the Esc menu held the game; since 2026-12-27) }
# A figure that is not known is null, never 0: kills on a client (only the host's log counts them), your own downs in a
# squad while the log has not said who you are.
# What it cannot do: when Pantheon starts in the middle of a game session it reads that session's log again, a megabyte
# at a look, and only the last mission of each look is met. A short one before it stays without a tally.

Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # the account playing, and its folder
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')         # Write-PantheonJsonFile

$script:TallyName = 'mission-tallies.jsonl'
$script:TallyKeep = 2000
$script:TallySeenMs = 300000   # read this soon after its end, a mission was followed as it was played
$script:TallyUtf8 = New-Object System.Text.UTF8Encoding($false)

function Get-PantheonMissionTally {
    # The tally of one of the live state's activities, $null when it is no mission that has begun and ended. -Kills: what
    # Get-PantheonLiveKillRate gives for it ($null: no count). -CaughtUp: the log was read to its end.
    param($Activity, [string]$Self = '', $Kills = $null, [long]$PausedMs = 0, [bool]$CaughtUp = $false, [long]$NowMs = 0)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'ended' -or -not $a.endedAt -or -not $a.startedAt -or [long]$a.endedAt -le [long]$a.startedAt) { return $null }
    $squad = $(if ($a.squad) { [int]$a.squad } else { [Math]::Max(1, @($a.players).Count) })
    $players = @($a.downs | Where-Object { $_.what -eq 'player' })
    $pets = @($a.downs | Where-Object { $_.what -eq 'companion' -and $_.how -eq 'downed' })
    # The game writes a platform's symbol (a private-use character) after a name in some lines and not in others.
    $bare = { param($Name) ([string]$Name -replace '[\uE000-\uF8FF]', '').Trim() }
    $me = & $bare $Self
    # Alone, every player who went down is you; in a squad only once the log has said your name.
    $known = $squad -le 1 -or [bool]$me
    $mine = @($players | Where-Object { $squad -le 1 -or ($me -and (& $bare $_.who) -ceq $me) })
    return [ordered]@{
        startedAt = [long]$a.startedAt; endedAt = [long]$a.endedAt; node = [string]$a.node; squad = $squad
        seen = [bool]($CaughtUp -and $NowMs -and ($NowMs - [long]$a.endedAt) -lt $script:TallySeenMs)
        kills = $(if ($Kills) { [int]$Kills.kills } else { $null }); margin = $(if ($Kills) { [int]$Kills.margin } else { $null }); killsExact = [bool]($Kills -and $Kills.exact)
        crossfire = [bool]$a.Contains('crossfire')
        you = $(if ($known) { @($mine | Where-Object { $_.how -eq 'downed' }).Count } else { $null })
        youKilled = $(if ($known) { @($mine | Where-Object { $_.how -eq 'killed' }).Count } else { $null })
        mates = $(if ($known) { @($players | Where-Object { $_.how -eq 'downed' }).Count - @($mine | Where-Object { $_.how -eq 'downed' }).Count } else { $null })
        companion = $(if ($known) { @($pets | Where-Object { $squad -le 1 -or (& $bare $_['owner']) -ceq $me }).Count } else { $null }); companions = $pets.Count
        unknown = @($a.downs | Where-Object { $_.what -eq 'unknown' }).Count
        secondChances = [int]$a.secondChances; pausedMs = $PausedMs
    }
}

function Get-PantheonMissionTallyMark {
    # Changes when an ended activity has something new to keep; cheap, as it is asked at every look at the log.
    param($Activity)
    $a = $Activity
    if (-not $a -or $a.kind -ne 'mission' -or $a.state -ne 'ended') { return '' }
    $gone = $(if ($a.Contains('pop')) { $a.pop.gone } else { 0 })
    return "$($a.startedAt)|$($a.endedAt)|$($a.squad)|$($a.downs.Count)|$gone|$($a.secondChances)"
}

function Save-PantheonMissionTally {
    # Puts a tally in the file of the account playing, in the place of an earlier one of the same mission. One made as the
    # mission was played is never replaced by one made from reading the log again: that one lacks what only the screen
    # told (an Exterminate's own count). Gives $true when the file was written.
    param($Settings, $Tally, [int]$Keep = $script:TallyKeep)
    if (-not $Tally) { return $false }
    $key = Get-PantheonPlayAccountKey -Settings $Settings
    if (-not $key) { return $false }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:TallyName -Key $key
    # (a file that is there and cannot be read throws, and is left as it is)
    $lines = @(if ([IO.File]::Exists($path)) { [IO.File]::ReadAllLines($path, $script:TallyUtf8) | Where-Object { $_ } })
    $line = $Tally | ConvertTo-Json -Compress
    $head = '{"startedAt":' + $Tally.startedAt + ','
    $had = @($lines | Where-Object { $_.StartsWith($head, [StringComparison]::Ordinal) })
    if ($had.Count -and ($had[-1] -ceq $line -or (-not $Tally.seen -and $had[-1].Contains('"seen":true')))) { return $false }
    $lines = @($lines | Where-Object { -not $_.StartsWith($head, [StringComparison]::Ordinal) }) + $line
    if ($lines.Count -gt $Keep) { $lines = @($lines | Select-Object -Last $Keep) }
    Write-PantheonJsonFile -Path $path -Json (($lines -join "`n") + "`n")
    return $true
}

function Update-PantheonMissionTally {
    # At every look at the log (half a second): a mission that is over has its tally kept, once, and again only when late
    # lines add something. -Live: the live state. -KillsOf: gives an activity's kills at a time (Get-PantheonLiveKillRate).
    param($Settings, $Live, [scriptblock]$KillsOf, [scriptblock]$PausedOf)
    # -PausedOf: how long the Esc menu held the mission (Get-PantheonLivePausedMs).
    foreach ($slot in 'previous', 'activity') {
        $a = $Live[$slot]; $mark = Get-PantheonMissionTallyMark -Activity $a
        if (-not $mark -or [string]$Live["tally-$slot"] -ceq $mark) { continue }
        $Live["tally-$slot"] = $mark   # (first, so that a failure is told once, not at every look)
        $tally = Get-PantheonMissionTally -Activity $a -Self ([string]$Live.self) -Kills (& $KillsOf $a ([long]$a.endedAt)) -PausedMs $(if ($PausedOf) { & $PausedOf $a } else { 0 }) -CaughtUp ([long]$Live.offset -ge [long]$Live.fileLength) -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
        [void](Save-PantheonMissionTally -Settings $Settings -Tally $tally)
    }
}

function Get-PantheonMissionTalliesJson {
    # The kept tallies of an account as one JSON list, oldest first ('[]' when there are none). A line that is not whole
    # is left out.
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return '[]' }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:TallyName -Key $Key
    if (-not [IO.File]::Exists($path)) { return '[]' }
    return '[' + (@([IO.File]::ReadAllLines($path, $script:TallyUtf8) | Where-Object { $_ -match '^\{"startedAt":\d+,.*\}$' }) -join ',') + ']'
}

Export-ModuleMember -Function Get-PantheonMissionTally, Update-PantheonMissionTally, Save-PantheonMissionTally, Get-PantheonMissionTalliesJson
