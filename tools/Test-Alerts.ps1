<#
Checks the player's own alerts (helper/Pantheon.Alerts.psm1 and the helper's part of them, 2026-12-25): what is kept, what
is told, where and when. Runs in Windows PowerShell 5.1 (called by tools/Test-Pantheon.ps1) and on Linux with PowerShell 7
and ChakraCore (tools/test-cloud.sh alerts).
Made-up picks, schedules and world state in a temporary folder; no window, no notification, no phone and no web request:
what would be told is caught here. Refuses nothing. Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-alerts-' + [guid]::NewGuid().ToString('N'))
$kept = @{ PANTHEON_SCHEDULES = $env:PANTHEON_SCHEDULES; PANTHEON_HOME = $env:PANTHEON_HOME; PANTHEON_CONFIG = $env:PANTHEON_CONFIG }
$env:PANTHEON_SCHEDULES = 'off'; $env:PANTHEON_HOME = $scratch; $env:PANTHEON_CONFIG = Join-Path $scratch 'config'
$script:alRun = 0; $script:alBad = 0
function Test-Alert([string]$Name, [scriptblock]$Body) {
    $script:alRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:alBad++; Write-Output "FAIL $Name$said" }
}
$utf8 = New-Object System.Text.UTF8Encoding($false)
try {
    $data = Join-Path $scratch 'data'; $config = Join-Path $scratch 'config'; $raw = Join-Path $scratch 'raw'
    foreach ($d in $data, $config, $raw, (Join-Path $data 'schedules'), (Join-Path $data 'cache')) { [void](New-Item -ItemType Directory -Path $d -Force) }
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $helper = Get-Module Pantheon.Helper
    foreach ($n in 'Kairos', 'Schedules', 'Watch', 'Alerts') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -DisableNameChecking }
    $set = [pscustomobject]@{ DataRoot = $data; ConfigRoot = $config; AppRoot = (Join-Path $repo 'app') }

    # Thursday 14 January 2027, 12:20 UTC. This hour a place of no tier, the next hour a tier S place, then a tier A one.
    $hour = [DateTimeOffset]::new(2027, 1, 14, 12, 0, 0, [TimeSpan]::Zero).ToUnixTimeSeconds()
    $now = ($hour + 1200) * 1000L
    $day = $hour - ($hour % 86400)
    $nodes = @('SolNode5', 'SolNode106', 'ClanNode22') + @('SolNode5') * 40
    $arbLines = @(for ($i = 0; $i -lt $nodes.Count; $i++) { '{0},{1}' -f ($hour + 3600 * $i), $nodes[$i] })
    [IO.File]::WriteAllText((Join-Path $data 'schedules/arbys.txt'), (($arbLines -join "`n") + "`n"), $utf8)
    [IO.File]::WriteAllText((Join-Path $data 'schedules/sp-incursions.txt'), "$day;SolNode5,SolNode6`n$($day + 86400);SolNode6,SolNode106`n", $utf8)
    [IO.File]::WriteAllText((Join-Path $raw 'ExportRegions.json'), '{"ExportRegions":[{"uniqueName":"SolNode106","name":"Madeup Keep","systemName":"Mars","missionIndex":13},{"uniqueName":"SolNode5","name":"Madeup Ring","systemName":"Saturn","missionIndex":2}]}', $utf8)
    $worldPath = Join-Path $data 'cache/worldstate.json'
    $monday = $day - 3 * 86400
    [IO.File]::WriteAllText($worldPath, ('{"Time":' + ($hour + 1200) + ',"EndlessXpSchedule":[{"Activation":{"$date":{"$numberLong":"' + $monday + '000"}},"Expiry":{"$date":{"$numberLong":"' + ($monday + 604800) + '000"}},"CategoryChoices":[{"Category":"EXC_HARD","Choices":["Torid","CeramicDagger"]}]}]}'), $utf8)

    # --- What is kept ---
    $wild = '{"pc":true,"phone":true,"lead":7,"arb":{"tiers":["S","Z",4],"missions":["Defense","<b>"],"nodes":["SolNode106","../x"]},"incursions":[],"circuit":["Torid"],"items":[{"name":"Lamp","ids":["/Lotus/Types/Lamp","http://x"],"turns":[{"shop":"Teshin","kind":"steelpath","index":3},{"shop":"Teshin","kind":"steelpath","index":12},{"shop":"x","kind":"run"}]},{"name":"lamp"},5]}' | ConvertFrom-Json
    $picks = Set-PantheonAlertPicks -Settings $set -Value $wild
    Test-Alert 'only what is a pick is kept: unknown tiers, leads, codes, ids and turns are left out, and a second item of one name' {
        $picks.lead -eq 10 -and (@($picks.arb.tiers) -join ',') -ceq 'S' -and (@($picks.arb.missions) -join ',') -ceq 'Defense' -and (@($picks.arb.nodes) -join ',') -ceq 'SolNode106' -and
            @($picks.items).Count -eq 1 -and (@($picks.items[0].ids) -join ',') -ceq '/Lotus/Types/Lamp' -and @($picks.items[0].turns).Count -eq 1 -and $picks.items[0].turns[0].index -eq 3 }
    $path = Get-PantheonAlertsPath -Settings $set
    [void](Set-PantheonAlertPicks -Settings $set -Value ('{"arb":{"tiers":["A"]}}' | ConvertFrom-Json))
    [IO.File]::WriteAllText($path, '{ not json', $utf8)
    Test-Alert 'a damaged file: the copy before it is used' { (@((Get-PantheonAlerts -Settings $set).picks.arb.tiers) -join ',') -ceq 'S' }
    Remove-Item -LiteralPath $path, ($path + '.prev') -Force
    Test-Alert 'no file: nothing picked' { $p = (Get-PantheonAlerts -Settings $set).picks; @($p.arb.tiers).Count -eq 0 -and @($p.items).Count -eq 0 -and $p.pc -and -not $p.phone }

    # --- What is told, driven by hand ---
    $heard = @{ pc = New-Object Collections.ArrayList; phone = New-Object Collections.ArrayList; pcSays = '' }
    $tellPc = { param($text) if ($heard.pcSays) { return $heard.pcSays }; [void]$heard.pc.Add($text); return '' }
    $tellPhone = { param($text) [void]$heard.phone.Add($text); return '' }
    $watch = New-PantheonAlertsWatch
    $step = { param([long]$At, [bool]$Busy = $false, $Phone = $null) Step-PantheonAlerts -Watch $watch -Settings $set -Busy $Busy -WorldAt 1 -View $null -RawDir $raw -NowMs $At -TellPc $tellPc -TellPhone $Phone }
    # A look that starts the working-out, the wait for it, and the look that takes it in.
    $work = { param([long]$At, [bool]$Busy = $false, $Phone = $null)
        $told = & $step $At $Busy $Phone
        if ($watch.job) { [void]$watch.job.Handle.AsyncWaitHandle.WaitOne(60000); $told += & $step $At $Busy $Phone }
        $told }
    Test-Alert 'nothing picked: nothing is worked out and nothing told' { (& $step $now) -eq 0 -and -not $watch.job }

    [void](Set-PantheonAlertPicks -Settings $set -Value ('{"lead":10,"arb":{"tiers":["S"]}}' | ConvertFrom-Json))
    $first = & $work $now
    Test-Alert 'a tier S Arbitration in 40 minutes is on the list and not told yet; the ones of other tiers are not on it' {
        if ($watch.problem) { throw $watch.problem }
        $first -eq 0 -and @($watch.list).Count -eq 1 -and $watch.list[0].text -ceq 'Arbitration: Interception at Madeup Keep (Mars), tier S' }
    $soon = ($hour + 3600 - 540) * 1000L
    $busyTold = & $step $soon $true
    $waited = $watch.waiting
    $freeTold = & $step ($soon + 60000)
    Test-Alert 'ten minutes before, in a mission: it waits; out of the mission it is told, with the time left' {
        $busyTold -eq 0 -and $waited -eq 1 -and $freeTold -eq 1 -and $heard.pc.Count -eq 1 -and $heard.pc[0] -clike '*tier S. Starts in 8 min.' }
    $again = & $step ($soon + 120000)
    $fresh = New-PantheonAlertsWatch; $watch = $fresh
    $afterStart = & $work ($soon + 180000)
    Test-Alert 'it is told once, also after a new start of Pantheon' { $again -eq 0 -and $afterStart -eq 0 -and @($watch.list).Count -eq 1 -and $heard.pc.Count -eq 1 }
    $status = Get-PantheonAlertsStatus -Settings $set -Watch $watch -NowMs $soon
    Test-Alert 'the page is told the picks and what comes up' { @($status.next).Count -eq 1 -and (@($status.picks.arb.tiers) -join ',') -ceq 'S' -and -not $status.working -and $status.waiting -eq 0 }

    $heard.pc.Clear()
    [void](Set-PantheonAlertPicks -Settings $set -Value ('{"lead":0,"arb":{"tiers":["A"]}}' | ConvertFrom-Json))
    $othersTold = & $step ($hour * 1000L + 7300000L) $true
    $noWork = $null -eq $watch.job
    Test-Alert 'in a mission, with no phone alerts, nothing is worked out either' { $othersTold -eq 0 -and $noWork }
    [void](& $work ($hour * 1000L + 7300000L))
    $heard.pc.Clear()
    [void](Set-PantheonAlertPicks -Settings $set -Value ('{"lead":0,"arb":{"nodes":["ClanNode22"]}}' | ConvertFrom-Json))
    [void](& $work ($hour * 1000L + 7000000L))
    $gone = & $step ($hour * 1000L + 10620000L)
    Test-Alert 'an Arbitration with three minutes left after the mission is not worth telling' { $gone -eq 0 -and $heard.pc.Count -eq 0 }

    # The phone: its own list of what was told, not held by a mission.
    $heard.pc.Clear()
    [void](Set-PantheonAlertPicks -Settings $set -Value ('{"phone":true,"incursions":["Survival"],"circuit":["Torid","Braton"]}' | ConvertFrom-Json))
    $phoneTold = & $work $now $true $tellPhone
    Test-Alert 'in a mission the phone is told, several things in one message, and the PC waits' {
        if ($watch.problem) { throw $watch.problem }
        $heard.phone.Count -eq 1 -and $heard.pc.Count -eq 0 -and $watch.waiting -eq $phoneTold -and $heard.phone[0] -clike '*Steel Path Circuit: Torid this week*' -and $heard.phone[0] -cnotlike '*Braton*' }
    $heard.pcSays = 'another notice is on its way'
    $held = & $step ($now + 30000) $false $tellPhone
    $heard.pcSays = ''
    $then = & $step ($now + 60000) $false $tellPhone
    Test-Alert 'a notice that could not be shown is tried again; the phone is not told twice' { $held -eq 0 -and $then -ge 1 -and $heard.pc.Count -eq 1 -and $heard.phone.Count -eq 1 -and $heard.pc[0].Length -le 250 }

    # Teshin's week, as the page makes the item ready.
    $heard.pc.Clear()
    $week = [int](([Math]::Floor(($now - [DateTimeOffset]::new(2020, 11, 16, 0, 0, 0, [TimeSpan]::Zero).ToUnixTimeMilliseconds()) / 604800000)) % 8)
    [void](Set-PantheonAlertPicks -Settings $set -Value (('{"items":[{"name":"Made Lamp","turns":[{"shop":"Teshin","kind":"steelpath","index":' + $week + '}]},{"name":"Other Lamp","turns":[{"shop":"Teshin","kind":"steelpath","index":' + (($week + 3) % 8) + '}]}]}') | ConvertFrom-Json))
    [void](& $work $now)
    Test-Alert 'an item Teshin offers this week is told; one of another week is not' {
        if ($watch.problem) { throw $watch.problem }
        $heard.pc.Count -eq 1 -and $heard.pc[0] -clike 'Teshin offers Made Lamp for Steel Essence this week. On for another *' }
    # One event alone in the world state (none was there above): still a list for the engine.
    $heard.pc.Clear()
    $eventWorld = [IO.File]::ReadAllText($worldPath).Replace('{"Time":', ('{"Goals":[{"_id":{"$oid":"0123456789abcdef01234567"},"Tag":"MadeUpEvent","Activation":{"$date":{"$numberLong":"' + $monday + '000"}},"Expiry":{"$date":{"$numberLong":"' + ($monday + 604800) + '000"}}}],"Time":'))
    [IO.File]::WriteAllText($worldPath, $eventWorld, $utf8)
    [void](Set-PantheonAlertPicks -Settings $set -Value ('{"items":[{"name":"Event Lamp","turns":[{"shop":"Made Shop","kind":"event","match":"MadeUpEvent"}]}]}' | ConvertFrom-Json))
    [void](& $work $now)
    Test-Alert 'an item of an event shop is told while that event, the only one, is on' {
        if ($watch.problem) { throw $watch.problem }
        $heard.pc.Count -eq 1 -and $heard.pc[0] -clike 'Made Shop sells Event Lamp. On for another *' }

    # --- The helper's part ---
    $inMission = { param($activity, $runs = $true) & $helper { param($a, $r) Test-PantheonInMission -State ([pscustomobject]@{ Live = $a }) -GameRuns $r } $activity $runs }
    Test-Alert 'a mission is told from a hub, a finished mission and a closed game; a running game with nothing known counts as one' {
        (& $inMission @{ activity = @{ kind = 'mission'; state = 'running' } }) -and -not (& $inMission @{ activity = @{ kind = 'mission'; state = 'ended' } }) -and -not (& $inMission @{ activity = @{ kind = 'hub'; state = '' } }) -and
            (& $inMission $null) -and (& $inMission @{ activity = $null }) -and -not (& $inMission $null $false) }
    $box = @{ Balloon = ''; BalloonTitle = '' }
    $state = [pscustomobject]@{ Settings = $set; Live = $null; Alerts = $null; AlertsAt = 0L; WorldView = $null; Watch = @{ worldAt = 1L }; Tray = @{ Box = $box } }
    Remove-Item -LiteralPath $path, ($path + '.prev') -Force -ErrorAction SilentlyContinue
    $tick = { param([long]$At, $Runs = $false) & $helper { param($s, $n, $r) Update-PantheonAlerts -State $s -NowMs $n -GameRuns $r } $state $At $Runs }
    $none = & $tick $now
    Test-Alert 'the helper''s loop does nothing while nothing was ever picked' { $none -eq 0 -and $null -eq $state.Alerts }
    [void](Set-PantheonAlertPicks -Settings $set -Value ('{"circuit":["Torid"]}' | ConvertFrom-Json))
    [void](& $tick ($now + 31000))
    if ($state.Alerts -and $state.Alerts.job) { [void]$state.Alerts.job.Handle.AsyncWaitHandle.WaitOne(60000) }
    $during = & $tick ($now + 62000) $true
    $quiet = $box.Balloon
    $out = & $tick ($now + 93000) $false
    Test-Alert 'the helper''s loop: no Windows notice while the game may be in a mission, one afterwards' {
        $during -eq 0 -and -not $quiet -and $out -eq 1 -and $box.BalloonTitle -ceq 'Pantheon alert' -and $box.Balloon -clike 'Steel Path Circuit: Torid this week*' }

    # --- New update and hotfix notes (Huginn's checkbox) ---
    $newsDir = Join-Path $data 'news'; [void](New-Item -ItemType Directory -Path $newsDir -Force)
    $note = { param($Id, $Kind, $Title, $Versions, [long]$AgeH, $Via = 'site', $Relevant = $true) [ordered]@{ id = $Id; kind = $Kind; title = $Title; versions = @($Versions); via = $Via; relevant = $Relevant; publishedAt = ($now - $AgeH * 3600000L) } }
    $notes = { param($List) [IO.File]::WriteAllText((Join-Path $newsDir 'index.json'), (ConvertTo-Json -InputObject @{ posts = @($List) } -Depth 6), $utf8) }
    $first = @((& $note 'n1' 'hotfix' 'Made Up: Hotfix 99.1.2' @('99.1.2') 1), (& $note 'n2' 'hotfix' 'Hotfix 99.1.2' @('99.1.2') 2), (& $note 'n3' 'update' 'Update 98' @('98') 60),
        (& $note 'n4' 'hotfix' 'Hotfix 97.1' @('97.1') 1 'wayback'), (& $note 'n5' 'announcement' 'Made Up Stream' @() 1), (& $note 'n6' 'hotfix' 'Hotfix 96.1' @('96.1') 1 'site' $false))
    & $notes $first
    Remove-Item -LiteralPath $path, ($path + '.prev') -Force -ErrorAction SilentlyContinue
    $settingsPath = Join-Path $config 'settings.json'
    $state = [pscustomobject]@{ Settings = $set; Live = $null; Alerts = $null; AlertsAt = 0L; WorldView = $null; Watch = @{ worldAt = 1L }; Tray = @{ Box = $box } }
    $box.Balloon = ''
    $off = & $tick $now
    Test-Alert 'update notes: nothing is told while the checkbox is off, as it is at first' { $off -eq 0 -and -not $box.Balloon }
    [IO.File]::WriteAllText($settingsPath, '{"newsAlerts":"on"}', $utf8)
    $playing = & $tick ($now + 31000) $true; $quiet = $box.Balloon
    $told = & $tick ($now + 62000)
    Test-Alert 'update notes: a new hotfix is told after the mission, once though two boards carry it; old, archived, other and hidden notes are not' {
        $playing -eq 0 -and -not $quiet -and $told -eq 1 -and $box.Balloon -ceq 'New hotfix: Made Up: Hotfix 99.1.2.' }
    $box.Balloon = ''
    $twice = & $tick ($now + 93000)
    & $notes (@(& $note 'n1' 'hotfix' 'Made Up: Hotfix 99.1.2 + 99.1.2.1' @('99.1.2', '99.1.2.1') 1) + $first[1..5])
    $later = & $tick ($now + 124000)
    Test-Alert 'update notes: never told twice; a later hotfix added to the same note is told' { $twice -eq 0 -and $later -eq 1 -and $box.Balloon -clike '*99.1.2.1.' }
} catch {
    $script:alBad++; $script:alRun++
    Write-Output ('FAIL the checks stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    foreach ($k in $kept.Keys) { [Environment]::SetEnvironmentVariable($k, $kept[$k]) }
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:alRun) checks, $($script:alBad) failed"
exit [int][bool]$script:alBad
