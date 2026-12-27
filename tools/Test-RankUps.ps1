<#
.SYNOPSIS
    The checks of the mods ranked up, told between two inventory copies, on made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'account' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'rankups' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It opens no window, sends nothing, and writes only in a scratch folder
    under the temp folder, which it removes.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
foreach ($n in 'Live', 'Timeline', 'AccountStores', 'Fusions', 'Account') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -Force -DisableNameChecking }
$script:ruRun = 0; $script:ruBad = 0
function Test-RankUp([string]$Name, [scriptblock]$Body) {
    $script:ruRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:ruBad++; Write-Output "FAIL $Name$said" }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-rankups-' + [guid]::NewGuid().ToString('N'))
try {
    $set = [pscustomobject]@{ DataRoot = $scratch }
    $T = [long]1800000000000; $H = [long]3600000; $mods = '/Lotus/Upgrades/Mods/Made/'
    # A card's id as the game makes it: the unix second in hex, then 16 more digits.
    $id = { param([long]$Ms, [string]$End) ([long]($Ms / 1000)).ToString('x8') + $End.PadLeft(16, '0') }
    $card = { param([string]$Id, [string]$Mod, $Rank) @{ ItemId = @{ '$oid' = $Id }; ItemType = $mods + $Mod; UpgradeFingerprint = $(if ($null -eq $Rank) { '{"challenge":{"Type":"x"}}' } else { '{"compat":"/Lotus/Made","lvl":' + $Rank + ',"lvlReq":12}' }) } }
    $stack = { param([string]$Mod, [int]$N) @{ ItemType = $mods + $Mod; ItemCount = $N } }
    $copy = { param($Cards, $Stacks) @{ Upgrades = @($Cards); RawUpgrades = @($Stacks) } }
    $folder = { param([string]$Key) $d = Join-Path $scratch "accounts/$Key"; [void](New-Item -ItemType Directory -Path (Join-Path $d 'history') -Force); $d }
    $log = { param([string]$Key) $p = Join-Path $scratch "accounts/$Key/rankups.json"; if ([IO.File]::Exists($p)) { @((Get-Content -LiteralPath $p -Raw | ConvertFrom-Json) | ForEach-Object { $_ }) } else { @() } }
    $say = { param($Rows) (@($Rows | ForEach-Object { ($_.item -split '/')[-1] + ':' + $_.from + '>' + $_.to }) | Sort-Object) -join ' ' }
    $old = & $id ($T - 900 * $H) 'a1'; $riven = & $id ($T - 800 * $H) 'a2'

    # --- A new account, then rank-ups ---
    $k1 = '1a' * 32; [void](& $folder $k1)
    $first = Update-PantheonRankUpsFromInventory -Settings $set -Key $k1 -Inventory (& $copy @((& $card $old 'Serr' 3), (& $card $riven 'Randomized/Riv' $null)) @((& $stack 'Vita' 4), (& $stack 'Flow' 1))) -SnapTime $T -NowMs $T
    Test-RankUp 'the first copy of an account is where it starts: nothing is told as ranked up' { $first -eq 0 -and @(& $log $k1).Count -eq 0 }
    $new = & $id ($T + $H / 2) 'b1'; $flow = & $id ($T + $H / 2) 'b2'; $traded = & $id ($T + $H / 2) 'b3'
    $second = & $copy @((& $card $old 'Serr' 5), (& $card $riven 'Randomized/Riv' 2), (& $card $new 'Vita' 4), (& $card $flow 'Flow' 1), (& $card $traded 'Trad' 10)) @((& $stack 'Vita' 3))
    $n2 = Update-PantheonRankUpsFromInventory -Settings $set -Key $k1 -Inventory $second -SnapTime ($T + $H) -NowMs ($T + $H + 5)
    $rows = @(& $log $k1)
    Test-RankUp 'a higher rank on the same card, a Riven''s first rank, an unranked copy ranked for the first time and the last copy of a stack are told; a ranked card traded for is not' {
        $n2 -eq 4 -and (& $say $rows) -eq 'Flow:0>1 Riv:0>2 Serr:3>5 Vita:0>4' }
    Test-RankUp 'a first rank-up has its moment from the card''s id; a later one the two copies it lies between' {
        $v = @($rows | Where-Object { $_.item -like '*Vita' })[0]; $s = @($rows | Where-Object { $_.item -like '*Serr' })[0]
        $v.when -eq $T + $H / 2 -and $s.when -eq 0 -and $s.since -eq $T -and $s.sourceTime -eq $T + $H -and $s.at -eq $T + $H + 5 }
    $again = Update-PantheonRankUpsFromInventory -Settings $set -Key $k1 -Inventory $second -SnapTime ($T + $H) -NowMs ($T + $H + 9)
    Test-RankUp 'the same copy read again adds nothing' { $again -eq 0 -and @(& $log $k1).Count -eq 4 }
    $older = Update-PantheonRankUpsFromInventory -Settings $set -Key $k1 -Inventory (& $copy @((& $card $old 'Serr' 3)) @()) -SnapTime $T -NowMs ($T + 2 * $H)
    $noMods = Update-PantheonRankUpsFromInventory -Settings $set -Key $k1 -Inventory @{ MiscItems = @() } -SnapTime ($T + 2 * $H) -NowMs ($T + 2 * $H)
    $third = & $copy @((& $card $old 'Serr' 6), (& $card $riven 'Randomized/Riv' 2), (& $card $new 'Vita' 4)) @((& $stack 'Vita' 2))
    $n3 = Update-PantheonRankUpsFromInventory -Settings $set -Key $k1 -Inventory $third -SnapTime ($T + 3 * $H) -NowMs ($T + 3 * $H)
    Test-RankUp 'an older copy and one without its mods change nothing: the next one is compared with the newest' {
        $older -eq 0 -and $noMods -eq 0 -and $n3 -eq 1 -and (& $say @((& $log $k1)[-1])) -eq 'Serr:5>6' }
    Test-RankUp 'a mod dissolved or traded away, and an unranked copy sold, are no rank-up' { @(& $log $k1).Count -eq 5 }
    [IO.File]::WriteAllText((Join-Path $scratch "accounts/$k1/mod-ranks.json"), '{ cut sho')
    [IO.File]::WriteAllText((Join-Path $scratch "accounts/$k1/rankups.json"), '[ cut sho')
    $n4 = Update-PantheonRankUpsFromInventory -Settings $set -Key $k1 -Inventory $third -SnapTime ($T + 4 * $H) -NowMs ($T + 4 * $H)
    $fourth = & $copy @((& $card $old 'Serr' 7), (& $card $riven 'Randomized/Riv' 2), (& $card $new 'Vita' 4)) @()
    $n5 = Update-PantheonRankUpsFromInventory -Settings $set -Key $k1 -Inventory $fourth -SnapTime ($T + 5 * $H) -NowMs ($T + 5 * $H)
    Test-RankUp 'cut-short files: the comparison starts again, and the rank-ups come back from the file before' {
        $n4 -eq 0 -and $n5 -eq 1 -and @(& $log $k1).Count -ge 5 -and (& $say @((& $log $k1)[-1])) -eq 'Serr:6>7' }

    # --- An account Pantheon already had: the copy being replaced, and what its history can still tell ---
    $k2 = '2b' * 32; $d2 = & $folder $k2
    $early = & $id ($T - $H / 2) 'c1'; $given = & $id ($T - $H / 2) 'c2'; $long = & $id ($T - 50 * $H) 'c3'
    $had = & $copy @((& $card $old 'Serr' 3), (& $card $early 'Vita' 5), (& $card $given 'Trad' 10), (& $card $long 'Vita' 9)) @((& $stack 'Vita' 3))
    [IO.File]::WriteAllText((Join-Path $d2 'inventory.json'), ($had | ConvertTo-Json -Depth 6))
    [IO.File]::WriteAllText((Join-Path $d2 'meta.json'), (@{ sourceTime = $T } | ConvertTo-Json))
    foreach ($rec in @{ at = $T - $H; ch = @{ 'cur:FusionPoints' = @(5, 9) } }, @{ at = $T; ch = @{ ('RawUpgrades|' + $mods + 'Vita') = @(4, 3); ('RawUpgrades|' + $mods + 'Trad') = @($null, 1) } }) {
        [IO.File]::WriteAllText((Join-Path $d2 "history/$($rec.at + 3).json"), ([ordered]@{ at = $rec.at + 3; sourceTime = $rec.at; source = 'aleca'; first = $false; changes = $rec.ch } | ConvertTo-Json -Depth 5))
    }
    [IO.File]::WriteAllText((Join-Path $d2 'history/5.json'), 'not json')
    $n6 = Update-PantheonRankUpsFromInventory -Settings $set -Key $k2 -Inventory (& $copy @((& $card $old 'Serr' 4), (& $card $early 'Vita' 5), (& $card $given 'Trad' 10), (& $card $long 'Vita' 9)) @((& $stack 'Vita' 3))) -SnapTime ($T + $H) -NowMs ($T + $H)
    $rows2 = @(& $log $k2)
    Test-RankUp 'the first time on a known account: compared with the copy it replaces, and an earlier first rank-up found in the history, marked early, at its moment' {
        $e = @($rows2 | Where-Object { $_.early })
        $n6 -eq 2 -and (& $say $rows2) -eq 'Serr:3>4 Vita:0>5' -and $e.Count -eq 1 -and $e[0].when -eq $T - $H / 2 -and $rows2[0].early }

    # --- Its size, and the timeline ---
    $k3 = '3c' * 32; $d3 = & $folder $k3
    $many = '[' + (@(foreach ($i in 1..3000) { '{"id":"' + $i.ToString('x24') + '","item":"/Lotus/M","from":0,"to":1,"at":1,"sourceTime":1,"since":0,"when":0,"early":false}' }) -join ',') + ']'
    [IO.File]::WriteAllText((Join-Path $d3 'rankups.json'), $many)
    [void](Update-PantheonRankUpsFromInventory -Settings $set -Key $k3 -Inventory (& $copy @((& $card $old 'Serr' 3)) @()) -SnapTime $T -NowMs $T)
    [void](Update-PantheonRankUpsFromInventory -Settings $set -Key $k3 -Inventory (& $copy @((& $card $old 'Serr' 4)) @()) -SnapTime ($T + 1) -NowMs $T)
    Test-RankUp 'the newest 3,000 rank-ups are kept' { $l = @(& $log $k3); $l.Count -eq 3000 -and $l[-1].to -eq 4 -and $l[0].id -eq (2).ToString('x24') }
    Test-RankUp 'the timeline''s words, with the mod''s path only in what the page names' {
        $a = ConvertTo-PantheonTimelineEntry -E @{ kind = 'mod-rank'; source = 'account'; at = 9; sourceTime = 8; data = @{ item = $mods + 'Vita'; from = 0; to = 4; early = $false } }
        $b = ConvertTo-PantheonTimelineEntry -E @{ kind = 'mod-rank'; source = 'account'; at = 9; sourceTime = 8; data = @{ item = $mods + 'Vita'; from = 0; to = 4; early = $true } }
        $a.summary -eq 'A mod was ranked up from 0 to 4' -and $a.refs.mod -eq $mods + 'Vita' -and $a.at -eq 8 -and $b.summary -eq 'A mod was ranked up for the first time (later seen at rank 4)' }

    # --- The game's log: what a rank-up cost, and when ---
    $k4 = '4d' * 32; [void](& $folder $k4); Set-PantheonPlayAccountKey -Key $k4
    $ask = { param([string]$At, [string]$Endo, [string]$Credits) "$At Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Applying this fusion will cost:"; ''; "Endo <FUSION_POINTS>$Endo"; "Credits <CREDITS>$Credits"; ''; 'Are you sure?, title= leftItem=/Menu/Confirm_Item_Yes, rightItem=/Menu/Confirm_Item_No)' }
    $result = { param([string]$At, [string]$R) "$At Script [Info]: Dialog.lua: Dialog::SendResult($R)" }
    $lines = @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]') + (& $ask '20.100' '210' '10,143') + @('20.500 Sys [Info]: Something else <CREDITS>5', (& $result '21.000' '4'), (& $result '22.000' '4')) +
        (& $ask '30.000' '40,920' '1,976,436') + @((& $result '31.000' '4')) + (& $ask '40.000' '30' '1,449') + @((& $result '41.000' '5')) + (& $ask '50.000' '60' '2,898') +
        @('51.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Quit?, title= leftItem=/Menu/Confirm_Item_Yes, rightItem=/Menu/Confirm_Item_No)', (& $result '52.000' '4'))
    $live = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $live -Lines $lines
    $zero = [long]$live.logStartMs; $met = @($live['fusions'])
    Test-RankUp 'the log''s own words: each rank-up confirmed gives its Endo, credits and time; a no, an answer to another question and one said twice give none' {
        $met.Count -eq 2 -and $met[0].endo -eq 210 -and $met[0].credits -eq 10143 -and $met[0].at -eq $zero + 21000 -and $met[1].endo -eq 40920 -and $met[1].credits -eq 1976436 -and
            @($live.events | Where-Object { $_.kind -eq 'fusion' })[0].text -eq 'Ranked up a mod: 210 Endo, 10,143 credits' }
    $s1 = Save-PantheonFusions -Settings $set -Live $live; $s2 = Save-PantheonFusions -Settings $set -Live $live
    $live2 = New-PantheonLiveState -Path 'none'; foreach ($one in $lines) { Add-PantheonLiveLines -Live $live2 -Lines @($one) }; $s3 = Save-PantheonFusions -Settings $set -Live $live2
    Test-RankUp 'they are kept for the account playing; the same log read again, a line at a time, adds none' {
        $f4 = @((Get-Content -LiteralPath (Join-Path $scratch "accounts/$k4/fusions.json") -Raw | ConvertFrom-Json) | ForEach-Object { $_ })
        $s1 -eq 2 -and $s2 -eq 0 -and $s3 -eq 0 -and $live2['fusions'].Count -eq 0 -and $f4.Count -eq 2 -and $f4[1].endo -eq 40920 -and $null -ne (Get-PantheonAccountFile -Settings $set -Key $k4 -Name 'fusions.json') }
} finally { Set-PantheonPlayAccountKey -Key ''; if (Test-Path -LiteralPath $scratch) { Remove-Item -LiteralPath $scratch -Recurse -Force } }
"$($script:ruRun) checks, $($script:ruBad) failed"
exit [int][bool]$script:ruBad
