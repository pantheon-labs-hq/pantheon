<#
.SYNOPSIS
    The checks of the radio lines: each mission's list of what was said, and the lines picked to be told. Made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'logwatch' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'radio' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It opens no window, sends nothing, and writes only in a scratch folder
    under the temp folder, which it removes.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
foreach ($n in 'Live', 'Account', 'AccountStores', 'Alerts', 'Radio') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -DisableNameChecking }
$script:radRun = 0; $script:radBad = 0
function Test-Radio([string]$Name, [scriptblock]$Body) {
    $script:radRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   Radio lines (2026-12-28): $Name" } else { $script:radBad++; Write-Output "FAIL Radio lines (2026-12-28): $Name$said" }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-radio-' + [guid]::NewGuid().ToString('N'))
try {
    $set = [pscustomobject]@{ DataRoot = $scratch; ConfigRoot = (Join-Path $scratch 'config') }; $key = 'ce' * 32
    $file = Join-Path $scratch "accounts/$key/mission-radio.jsonl"
    [void](New-Item -ItemType Directory -Path (Split-Path $file) -Force)
    Set-PantheonPlayAccountKey -Key $key
    $zero = [DateTimeOffset]::FromUnixTimeSeconds([DateTimeOffset]::UtcNow.ToUnixTimeSeconds() - 400); $zeroMs = $zero.ToUnixTimeMilliseconds()
    $stamp = $zero.UtcDateTime.ToString('ddd MMM d HH:mm:ss yyyy', [Globalization.CultureInfo]::InvariantCulture)
    $head = "0.000 Sys [Diag]: Current time: $stamp [UTC: $stamp]"
    $go = '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location SolNode901'
    $dir = '/Lotus/Sounds/Dialog/FornaxMissions/TauSurvival/'
    $got = { param($Sec, $Id) "$Sec.000 Net [Info]: TRANSMISSION: Received Transmission: $dir$Id" }
    $begun = { param($Sec, $Id) "$Sec.000 Script [Info]: Transmission.lua: Updated pulled nextQueued: $dir$Id" }
    $coming = 'DTauSurvivalLifeSuppIncoming1250Ikki'
    $script:told = @()
    $look = { param($Live, $Picks) Update-PantheonRadio -Settings $set -Live $Live -PicksOf { $Picks } -Tell { param($At, $Text) $script:told += "$(($At - $zeroMs) / 1000)|$Text" } }

    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, (& $got 10 $coming), $go, (& $got 60 $coming), (& $got 63 'BbSpawnHokraGef0190'), (& $begun 66 $coming), (& $begun 90 'DMadeUpThing0100Zzyx'), (& $got 91 'DMadeUpThing0100Zzyx'), (& $got 200 $coming))
    Test-Radio 'a line named twice, received and begun, is one line at the time and place its voice began; the same one later is another; the ship''s are left out' {
        (@($live.activity['radio'] | ForEach-Object { "$(($_.at - $zeroMs) / 1000) $($_.id) $($_.heard)" }) -join ',') -ceq "63 BbSpawnHokraGef0190 False,66 $coming True,90 DMadeUpThing0100Zzyx True,200 $coming False" }
    Test-Radio 'the list for learning dialogue is still made only where it is asked for' { $null -eq $live['voiceLines'] }
    . $look $live @('topic:life-support-coming')
    Test-Radio 'a code gets plain words and its speaker, and one that isn''t known never shows its code' {
        $live.activity['radio'][0].text -ceq 'Hokra Zef has arrived' -and $live.activity['radio'][1].text -ceq 'Ikki: life support is on its way' -and $live.activity['radio'][2].text -ceq 'A line Pantheon can''t name yet' -and $live.activity['radio'][2].who -eq '' }
    Test-Radio 'an Interception''s, a Rescue''s and an Archon Hunt''s lines have words' {
        (@('InterTowerCapturedLotusTransmission', 'InterTowersCapturedLotusTransmission', 'InterTowerLostLotusTransmission', 'HostageFreeTransmission', 'DVeilMThreeAssassinateN0550Lotus', 'DVeilMTwoInterception0340Pazuul' | ForEach-Object { (Get-PantheonRadioWords -Id $_).topic }) -join ',') -ceq 'tower-ours,towers-all,tower-lost,hostage-free,archon-beaten,round-won' }
    Test-Radio 'a picked line is told each time it comes, one not picked never' { ($script:told -join ',') -ceq '66|Ikki: life support is on its way,200|Ikki: life support is on its way' }
    . $look $live @('topic:life-support-coming')
    Test-Radio 'and not again at the next look' { $script:told.Count -eq 2 }
    $script:told = @(); Add-PantheonLiveLines -Live $live -Lines @((& $got 212 $coming), (& $got 300 'DTauSurvivalInterimCap1350Ikki')); . $look $live @('who:Ikki')
    Test-Radio 'the same one twice within 15 s is told once; picking a person tells all they say' { ($script:told -join ',') -ceq '300|Ikki: a life support capsule has landed' }
    $view = Get-PantheonLiveView -Live $live
    Test-Radio 'the page is given the lines in words, those told marked' { @($view.activity.radio).Count -eq 6 -and $view.activity.radio[1].told -and -not $view.activity.radio[2].told -and (ConvertTo-Json $view.activity.radio -Depth 4) -notmatch 'DTau' }
    Add-PantheonLiveLines -Live $live -Lines @((& $got 98 'BbSpawnHokraGef0190'), (& $got 310 'BbSpawnHokraGef0190')); $script:told = @(); . $look $live @('topic:hokra-here')
    Test-Radio 'a Hokra brother who speaks again within two minutes has not come again; later he has' {
        ($script:told -join ',') -ceq '310|Hokra Zef has arrived' -and @((Get-PantheonLiveView -Live $live).activity.radio | Where-Object { $_.text -ceq 'Hokra Zef has arrived' }).Count -eq 2 }
    $early = Test-Path -LiteralPath $file
    $live.activity['radio'].Insert(0, @{ id = 'DIntro0100Loid'; at = [long]$live.activity.startedAt - 30000; heard = $true }); $script:told = @(); . $look $live @('who:Loid')
    Test-Radio 'what was said before the mission began is neither told nor listed' { $script:told.Count -eq 0 -and @((Get-PantheonLiveView -Live $live).activity.radio).Count -eq 7 }
    $live.activity.state = 'ended'; $live.activity.endedAt = $zeroMs + 320000; . $look $live @()
    $start = [long]$live.activity.startedAt; $row = [IO.File]::ReadAllText($file)
    Test-Radio 'they are kept once the mission is over: codes and times, nothing else' {
        -not $early -and $row -cmatch '^\{"startedAt":\d+,"endedAt":\d+,"node":"[^"]*","lines":\[(\[\d+,"\w+"\],?){8}\]\}\n$' }
    $kept = Get-PantheonMissionRadio -Settings $set -Key $key -At ($start + 4000)
    Test-Radio 'a kept mission is found by when it began, and its lines come back in words' { $kept.Count -eq 7 -and $kept[1].text -ceq 'Ikki: life support is on its way' -and $kept[1].at -eq $zeroMs + 66000 }
    Test-Radio 'another time, another account and no account''s code have none' {
        (Get-PantheonMissionRadio -Settings $set -Key $key -At ($start + 900000)).Count -eq 0 -and (Get-PantheonMissionRadio -Settings $set -Key ('ab' * 32) -At $start).Count -eq 0 -and (Get-PantheonMissionRadio -Settings $set -Key '../x' -At $start).Count -eq 0 }
    $wrote = [IO.File]::GetLastWriteTimeUtc($file); Start-Sleep -Milliseconds 30; $live.previous = $live.activity; $live.activity = $null; . $look $live @(); . $look $live @()
    Test-Radio 'the file is not written again when nothing came' { [IO.File]::GetLastWriteTimeUtc($file) -eq $wrote }
    foreach ($i in 1..4) { [void](Save-PantheonMissionRadio -Settings $set -Activity @{ startedAt = 1000000 * $i; endedAt = 1000000 * $i + 5; node = 'SolNode1'; radio = @(@{ id = 'DX'; at = 1000000 * $i + 1 }) } -Keep 3) }
    Test-Radio 'only the newest are kept' { @([IO.File]::ReadAllLines($file)).Count -eq 3 }
    $picks = ConvertTo-PantheonAlertPicks -Value ('{"lines":["topic:life-support-coming","who:Baro Ki\u0027Teer","who:Ikki","who:Ikki","nonsense","topic:<b>",5]}' | ConvertFrom-Json)
    Test-Radio 'the picks keep only lines that are one, each once' { ($picks.lines -join ',') -ceq 'topic:life-support-coming,who:Baro Ki''Teer,who:Ikki' }
    $table = Get-Content -LiteralPath (Join-Path $repo 'app/data/radio-lines.json') -Raw -Encoding UTF8 | ConvertFrom-Json; $choices = Get-PantheonRadioChoices
    Test-Radio 'every topic and speaker of the table can be picked' {
        $all = @($choices.topics | ForEach-Object { 'topic:' + $_.id }) + @($choices.speakers | ForEach-Object { 'who:' + $_ })
        $all.Count -gt 2 -and @((ConvertTo-PantheonAlertPicks -Value ([pscustomobject]@{ lines = $all })).lines).Count -eq [Math]::Min(100, $all.Count) -and @($table.topics | Where-Object { -not $_.text -or -not $_.match -or $_.text -cmatch '[a-z][A-Z]|\d{3}' }).Count -eq 0 }
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "$script:radRun checks, $script:radBad failed"
if ($script:radBad) { exit 1 }
