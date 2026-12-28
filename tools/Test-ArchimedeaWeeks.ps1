<#
.SYNOPSIS
    The checks of the kept Archimedea weeks: a session's setups are put away when the session is let go. Made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'logwatch' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'archimedea' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It opens no window, sends nothing, and writes only in a scratch folder
    under the temp folder, which it removes.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
foreach ($n in 'EeLog', 'Account', 'AccountStores', 'ArchimedeaWeeks') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -DisableNameChecking }
$script:awRun = 0; $script:awBad = 0
function Test-Weeks([string]$Name, [scriptblock]$Body) {
    $script:awRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   Archimedea weeks (2026-12-28): $Name" } else { $script:awBad++; Write-Output "FAIL Archimedea weeks (2026-12-28): $Name$said" }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-archimedea-' + [guid]::NewGuid().ToString('N'))
try {
    $set = [pscustomobject]@{ DataRoot = $scratch; ConfigRoot = (Join-Path $scratch 'config') }; $key = 'ce' * 32
    $file = Join-Path $scratch "accounts/$key/archimedea-weeks.jsonl"
    [void](New-Item -ItemType Directory -Path (Split-Path $file) -Force)
    $week = 604800000L; $monday = 1798416000000L   # Monday, 28 December 2026, 00:00 UTC
    $setup = { param([long]$At, [string]$Kind, [string]$Bonus = 'WarframeRange')
        [ordered]@{ at = $At; kind = $Kind; buffs = @($Bonus, 'WeaponDamage'); suits = @('/Lotus/Powersuits/MadeUp/A', '/Lotus/Powersuits/MadeUp/B'); pistols = @('/Lotus/Weapons/MadeUp/P'); longGuns = @(); melee = @('/Lotus/Weapons/MadeUp/M')
            missions = @([ordered]@{ type = 'Defense'; faction = 'X'; deviation = 'Y' }); variables = @('Knifestep') } }
    $rows = { @((Get-PantheonArchimedeaWeeksJson -Settings $set -Key $key | ConvertFrom-Json) | ForEach-Object { $_ }) }

    Test-Weeks 'an account with none has an empty list, and so has no account' { (Get-PantheonArchimedeaWeeksJson -Settings $set -Key $key) -ceq '[]' -and (Get-PantheonArchimedeaWeeksJson -Settings $set -Key '..') -ceq '[]' }
    Test-Weeks 'both kinds of a week are kept, one each: the same week again adds nothing and doesn''t write the file' {
        $n = Save-PantheonArchimedeaWeeks -Settings $set -Key $key -Setups @((& $setup ($monday + 1000) 'CT_LAB'), (& $setup ($monday + 2000) 'CT_HEX'))
        $was = [IO.File]::GetLastWriteTimeUtc($file).Ticks
        $again = Save-PantheonArchimedeaWeeks -Settings $set -Key $key -Setups @(& $setup ($monday + $week - 1) 'CT_LAB' 'WarframeArmor')
        $n -eq 2 -and $again -eq 0 -and [IO.File]::GetLastWriteTimeUtc($file).Ticks -eq $was -and (& $rows).Count -eq 2 }
    Test-Weeks 'a week turns on Monday, 00:00 UTC, and an older one is put before the newer' {
        $n = Save-PantheonArchimedeaWeeks -Settings $set -Key $key -Setups @(& $setup ($monday - 1) 'CT_LAB')
        $r = & $rows; $n -eq 1 -and $r.Count -eq 3 -and $r[0].at -eq ($monday - 1) -and $r[1].week -eq ($r[0].week + 1) }
    Test-Weeks 'a line holds the gear and the bonuses only; lists of one and of none stay lists' {
        $t = [IO.File]::ReadAllText($file); $t -notmatch 'missions|variables|Knifestep' -and $t.Contains('"pistols":["/Lotus/Weapons/MadeUp/P"]') -and $t.Contains('"longGuns":[]') }
    Test-Weeks 'what is no setup is left out: no time, another kind, an odd id' {
        $odd = & $setup ($monday + 9 * $week) 'CT_LAB'; $odd.melee = @('/Lotus/Weapons/Made"Up', '/Lotus/Weapons/MadeUp/M')
        $n = Save-PantheonArchimedeaWeeks -Settings $set -Key $key -Setups @((& $setup 0 'CT_LAB'), (& $setup $monday 'CT_NOPE'), $null, $odd)
        $r = & $rows; $n -eq 1 -and @($r[-1].melee).Count -eq 1 }
    Test-Weeks 'only the newest stay' {
        [void](Save-PantheonArchimedeaWeeks -Settings $set -Key $key -Setups @(10..14 | ForEach-Object { & $setup ($monday + $_ * $week) 'CT_HEX' }) -Keep 4)
        $r = & $rows; $r.Count -eq 4 -and $r[0].at -eq ($monday + 11 * $week) -and $r[3].at -eq ($monday + 14 * $week) }
    Test-Weeks 'a session let go leaves its setups, and those of a session still kept are not kept twice' {
        [IO.File]::Delete($file); if ([IO.File]::Exists("$file.prev")) { [IO.File]::Delete("$file.prev") }
        & (Get-Module Pantheon.EeLog) { param($S, $K, $Setup, $Monday, $Week)
            $script:EeKeepSessions = 2
            try {
                foreach ($i in 0..3) {
                    $ses = [pscustomobject]@{ startedAt = $Monday + $i * $Week; endedAt = $Monday + $i * $Week + 9; build = 'x'; displayName = 'MadeUp'; inventoryRefreshes = @(); activities = @(); missions = @(); trades = @()
                        conquests = @(& $Setup ($Monday + $i * $Week + 5) 'CT_LAB') }
                    Save-PantheonEeSession -Settings $S -Session $ses -ReadAt $Monday -AccountKey $K
                }
            } finally { $script:EeKeepSessions = 50 }
        } $set $key $setup $monday $week
        $r = & $rows; $r.Count -eq 2 -and $r[0].at -eq ($monday + 5) -and $r[1].at -eq ($monday + $week + 5) -and @($r[0].suits).Count -eq 2 -and
            @(Get-ChildItem -LiteralPath (Join-Path $scratch 'eelog/sessions') -Filter '*.json').Count -eq 2 }
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "$script:awRun checks, $script:awBad failed"
if ($script:awBad) { exit 1 }
