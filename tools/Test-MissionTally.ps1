<#
.SYNOPSIS
    The checks of a mission's tally (kills and downs, kept at its end for the summary card), on made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'logwatch' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'tally' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It opens no window, sends nothing, and writes only in a scratch folder
    under the temp folder, which it removes. PANTHEON_CUES_SHOW=1 also writes the kept lines.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
foreach ($n in 'Live', 'Account', 'AccountStores', 'MissionTally') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -DisableNameChecking }
$script:talRun = 0; $script:talBad = 0
function Test-Tally([string]$Name, [scriptblock]$Body) {
    $script:talRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   Mission tally (2026-12-25): $Name" } else { $script:talBad++; Write-Output "FAIL Mission tally (2026-12-25): $Name$said" }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-tally-' + [guid]::NewGuid().ToString('N'))
try {
    $set = [pscustomobject]@{ DataRoot = $scratch }; $key = 'cd' * 32
    $file = Join-Path $scratch "accounts/$key/mission-tallies.jsonl"
    [void](New-Item -ItemType Directory -Path (Split-Path $file) -Force)
    Set-PantheonPlayAccountKey -Key $key   # the account playing, as the live reading of an account's session sets it
    $kills = { param($A, $At) Get-PantheonLiveKillRate -Activity $A -NowMs $At }
    $rows = { @((Get-PantheonMissionTalliesJson -Settings $set -Key $key) | ConvertFrom-Json | ForEach-Object { $_ }) }
    # A mission of the log's own lines, as they are written. The log's clock starts four minutes ago, so it has just ended.
    $zero = [DateTimeOffset]::FromUnixTimeSeconds([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - 240); $zeroMs = $zero.ToUnixTimeMilliseconds()
    $stamp = $zero.UtcDateTime.ToString('ddd MMM d HH:mm:ss yyyy', [Globalization.CultureInfo]::InvariantCulture)
    $head = "0.000 Sys [Diag]: Current time: $stamp [UTC: $stamp]"
    $go = '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_EXTERMINATION with location SolNode901'
    $down = '{0}.000 Game [Info]: {1} was downed by 900 / 400 damage from a level 60 Made Up Lancer'
    $agent = '{0}.000 AI [Info]: OnAgentCreated /Npc/MadeUpAgent{1} Live {2} Spawned {1} Ticking 2 Paused 0 IgnoredTicking 0 MonitoredTicking 0 AllyLive 0 AllyActive 0 NeutralActive 0'
    $who = '{0}.000 Game [Info]: TennoAvatar{1} with ID 5 [made-up] has new player: {2}'
    $feed = { param([string[]]$Lines)
        $l = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $l -Lines $Lines
        $l }
    $close = { param($Live, [int]$Sec) $Live.activity.state = 'ended'; $Live.activity.endedAt = $zeroMs + 1000 * $Sec }

    $live = & $feed (@($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go, ($who -f 25, 7, ('"MadeUpTenno\uE000"' | ConvertFrom-Json)), ($who -f 25, 8, 'OtherTenno')) + @(1..20 | ForEach-Object { $agent -f (30 + $_), $_, 2 }) + @(($down -f 60, 'MadeUpTenno'), ($down -f 70, 'OtherTenno'), ($down -f 80, 'MadeUpTenno')))
    Update-PantheonMissionTally -Settings $set -Live $live -KillsOf $kills
    $during = Test-Path -LiteralPath $file
    & $close $live 200
    Update-PantheonMissionTally -Settings $set -Live $live -KillsOf $kills
    $first = @(& $rows)
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ([IO.File]::ReadAllText($file)) }
    Test-Tally 'nothing is kept while a mission is played; at its end its kills with their margin, your downs and your squad mates'' apart, and no name' {
        -not $during -and $first.Count -eq 1 -and $first[0].node -eq 'SolNode901' -and $first[0].kills -ge 17 -and $first[0].kills -le 20 -and $first[0].margin -ge 1 -and
            $first[0].you -eq 2 -and $first[0].mates -eq 1 -and $first[0].squad -eq 2 -and $first[0].seen -and [IO.File]::ReadAllText($file) -notmatch 'Tenno'
    }
    $wrote = [IO.File]::GetLastWriteTimeUtc($file)
    Start-Sleep -Milliseconds 30
    foreach ($i in 1..3) { Update-PantheonMissionTally -Settings $set -Live $live -KillsOf { throw 'asked again' } }
    $live.previous = $live.activity; $live.activity = $null
    foreach ($i in 1..3) { Update-PantheonMissionTally -Settings $set -Live $live -KillsOf $kills }
    Test-Tally 'the file is written once a mission, however often it is looked at, also when the next place has loaded' { [IO.File]::GetLastWriteTimeUtc($file) -eq $wrote -and @(& $rows).Count -eq 1 }

    $a = $live.previous
    $late = Get-PantheonMissionTally -Activity $a -Self 'MadeUpTenno' -Kills @{ kills = 3; margin = 1; exact = $false } -CaughtUp $true -NowMs ([long]$a.endedAt + 3600000)
    $kept = Save-PantheonMissionTally -Settings $set -Tally $late
    $lateRow = @(& $rows)[0]
    $better = Get-PantheonMissionTally -Activity $a -Self 'MadeUpTenno' -Kills @{ kills = 21; margin = 0; exact = $true } -CaughtUp $true -NowMs ([long]$a.endedAt + 2000)
    [void](Save-PantheonMissionTally -Settings $set -Tally $better)
    Test-Tally 'a session read again later does not take the place of what was seen as it was played; more seen then does' {
        -not $late.seen -and -not $kept -and $lateRow.kills -eq $first[0].kills -and @(& $rows).Count -eq 1 -and @(& $rows)[0].kills -eq 21 -and @(& $rows)[0].killsExact
    }

    $noName = Get-PantheonMissionTally -Activity $a -Self '' -CaughtUp $true -NowMs ([long]$a.endedAt)
    $alone = & $feed @($head, $go, ($who -f 25, 7, 'MadeUpTenno'), ($down -f 60, 'MadeUpTenno')); & $close $alone 100
    $solo = Get-PantheonMissionTally -Activity $alone.activity
    Test-Tally 'what is not known is null, never 0: no count of kills, and in a squad whose downs they were before the log has said your name; alone they are yours' {
        $null -eq $noName.kills -and $null -eq $noName.you -and $null -eq $noName.mates -and $null -eq $noName.companion -and $solo.you -eq 1 -and $solo.mates -eq 0 -and $null -eq $solo.kills
    }
    $open = & $feed @($head, $go)
    $hub = New-PantheonLiveState -Path 'none'
    Test-Tally 'a mission still played, a hub and nothing at all have no tally' {
        $null -eq (Get-PantheonMissionTally -Activity $open.activity) -and $null -eq (Get-PantheonMissionTally -Activity $null) -and $(Update-PantheonMissionTally -Settings $set -Live $hub -KillsOf $kills; @(& $rows).Count -eq 1)
    }

    foreach ($i in 1..5) { $t = [ordered]@{ startedAt = $zeroMs + 1000000 * $i; endedAt = $zeroMs + 1000000 * $i + 5; seen = $true; you = $i }; [void](Save-PantheonMissionTally -Settings $set -Tally $t -Keep 3) }
    $trimmed = @(& $rows)
    [IO.File]::AppendAllText($file, '{"startedAt":12,"half')
    Test-Tally 'only the newest are kept, and a line cut short is left out of the answer' { ($trimmed.you -join ',') -eq '3,4,5' -and @(& $rows).Count -eq 3 }
    $none = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'empty') }
    Test-Tally 'with no account nothing is kept, and an account with none, or no account''s code, answers an empty list' {
        -not (Save-PantheonMissionTally -Settings $none -Tally $better) -and -not (Test-Path -LiteralPath $none.DataRoot) -and
            (Get-PantheonMissionTalliesJson -Settings $set -Key ('ef' * 32)) -eq '[]' -and (Get-PantheonMissionTalliesJson -Settings $set -Key '..\x') -eq '[]'
    }
} finally { Set-PantheonPlayAccountKey -Key ''; Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "$($script:talRun) checks, $($script:talBad) failed"
exit [int][bool]$script:talBad
