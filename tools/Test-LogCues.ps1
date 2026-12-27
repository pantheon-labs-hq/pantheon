<#
.SYNOPSIS
    The checks of the EE.log cues added from 2026-12-25 on (the live reader and the dev watcher), on made-up lines only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'logwatch' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'logcues' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It reads no log of the game's, sends nothing, and writes only in a
    scratch folder under the temp folder, which it removes.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Import-Module (Join-Path $repo 'helper/Pantheon.Live.psm1') -Force -DisableNameChecking
Import-Module (Join-Path $repo 'helper/Pantheon.LogWatch.psm1') -Force -DisableNameChecking
Import-Module (Join-Path $repo 'helper/Pantheon.EeLog.psm1') -Force -DisableNameChecking
$script:cueRun = 0; $script:cueBad = 0
function Test-Cue([string]$Name, [scriptblock]$Body) {
    $script:cueRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:cueBad++; Write-Output "FAIL $Name$said" }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-cues-' + [guid]::NewGuid().ToString('N'))
try {
    # --- The watcher's table of line types makes room when it is full ---
    $w = New-PantheonLogWatchState -Root (Join-Path $scratch 'full') -CatalogPath (Join-Path $repo 'helper/logwatch-catalog.json')
    $w.caughtUp = $true
    $mod = Get-Module Pantheon.LogWatch
    $max = & $mod { $script:LogWatchMaxTypes }; $room = & $mod { $script:LogWatchRoomTypes }
    # Half a table of old engine lines and just over half of others; the oldest of all is not an engine line.
    for ($i = 0; $i -lt $max; $i++) {
        $noise = $i % 2 -eq 1
        $w.types["Made-up type $i"] = @{ status = $(if ($noise) { 'noise' } else { 'unknown' }); rule = $null; count = [long]1; first = [long]$i; last = [long]$i; example = 'x'; known = $true }
    }
    $sw = [Diagnostics.Stopwatch]::StartNew()
    Add-PantheonLogWatchLines -Watch $w -NowMs 900000 -Names @() -Lines @('5.0 Sys [Info]: a made-up line of a new kind 7')
    $ms = $sw.ElapsedMilliseconds
    $feed = @(Get-Content -LiteralPath (Join-Path $scratch 'full/feed.jsonl') | ForEach-Object { $_ | ConvertFrom-Json })
    Test-Cue 'Log watcher (2026-12-25): a full table of line types makes room, and a new kind of line is still told' {
        $w.types.Count -eq $room + 1 -and $w.types.ContainsKey('Sys [Info]: a made-up line of a new kind #') -and
            @($feed | Where-Object { $_.kind -eq 'unknown' }).Count -eq 1 -and @($feed | Where-Object { $_.kind -eq 'state' }).Count -eq 1
    }
    Test-Cue 'Log watcher (2026-12-25): the engine lines longest unseen go first, every other kind stays' {
        -not $w.types.ContainsKey('Made-up type 1') -and $w.types.ContainsKey("Made-up type $($max - 1)") -and
            $w.types.ContainsKey('Made-up type 0') -and $w.overflow -eq $max - $room
    }
    Test-Cue 'Log watcher (2026-12-25): making room takes under three seconds, once in thousands of new kinds' { $ms -lt 3000 }

    # --- The words it learnt make room too (2026-12-26): they had no limit ---
    $lx = New-PantheonLogWatchState -Root (Join-Path $scratch 'words') -CatalogPath (Join-Path $repo 'helper/logwatch-catalog.json')
    $most = & $mod { $script:LogWatchMaxTerms }; $left = & $mod { $script:LogWatchRoomTerms }
    for ($i = 0; $i -le $most; $i++) { $lx.lexicon["node|Word$i"] = @{ term = "Word$i"; category = 'node'; meaning = $(if ($i -eq 0) { 'Made up' } else { '' }); meaningFrom = ''; count = [long]1; first = [long]$i; last = [long]$i; scripts = @{} } }
    Save-PantheonLogWatchTypes -Watch $lx -NowMs 1000
    Test-Cue 'Log watcher (2026-12-26): a full list of words lets the longest unseen go, those with a known meaning last' {
        $lx.lexicon.Count -eq $left -and $lx.lexicon.ContainsKey('node|Word0') -and -not $lx.lexicon.ContainsKey('node|Word1') -and $lx.lexicon.ContainsKey("node|Word$most") -and
            @(([IO.File]::ReadAllText((Join-Path $scratch 'words/lexicon.json')) | ConvertFrom-Json).terms).Count -eq $left
    }

    # --- The watcher's files are never lost when one is saved ---
    # A save before 2026-12-25 could delete types.json and then fail to put the new one in: only the .tmp was left.
    $keep = Join-Path $scratch 'keep'; $catalog = Join-Path $repo 'helper/logwatch-catalog.json'; $files = 'types.json', 'lexicon.json'
    $k = New-PantheonLogWatchState -Root $keep -CatalogPath $catalog
    $k.types['Made-up type'] = @{ status = 'unknown'; rule = $null; count = [long]7; first = [long]1; last = [long]2; example = 'x'; known = $true }
    $k.lexicon['places|Made Up'] = @{ term = 'Made Up'; category = 'places'; meaning = ''; meaningFrom = ''; count = [long]3; first = [long]1; last = [long]2; scripts = @{} }
    Save-PantheonLogWatchTypes -Watch $k -NowMs 1000
    $saved = @($files | ForEach-Object { [IO.File]::ReadAllText((Join-Path $keep $_)) })
    foreach ($n in $files) { [IO.File]::Move((Join-Path $keep $n), (Join-Path $keep "$n.tmp")) }
    $back = New-PantheonLogWatchState -Root $keep -CatalogPath $catalog
    Test-Cue 'Log watcher (2026-12-25): when only the finished copy of its files is left, a start puts it in place and knows every line and word again' {
        $back.types.Count -eq 1 -and $back.types['Made-up type'].count -eq 7 -and $back.lexicon.Count -eq 1 -and
            @(0, 1 | Where-Object { [IO.File]::ReadAllText((Join-Path $keep $files[$_])) -ceq $saved[$_] -and -not (Test-Path -LiteralPath (Join-Path $keep "$($files[$_]).tmp")) }).Count -eq 2
    }
    [IO.File]::Delete((Join-Path $keep 'types.json')); [IO.File]::WriteAllText((Join-Path $keep 'types.json.tmp'), $saved[0].Substring(0, $saved[0].Length - 9))
    $cut = New-PantheonLogWatchState -Root $keep -CatalogPath $catalog
    Test-Cue 'Log watcher (2026-12-25): a copy cut short is not taken for the file' { $cut.types.Count -eq 0 -and -not (Test-Path -LiteralPath (Join-Path $keep 'types.json')) }
    # A save that can't put its file in place: on Windows the new copy is held open by somebody (as a virus scan does); elsewhere,
    # where that stops no move, a folder stands in the file's place.
    [IO.File]::Delete((Join-Path $keep 'types.json.tmp')); $hold = $null; $block = Join-Path $keep 'types.json'
    if ($env:OS -eq 'Windows_NT') {
        [IO.File]::WriteAllText($block, $saved[0]); $hold = [IO.File]::Open("$block.tmp", [IO.FileMode]::Create, [IO.FileAccess]::ReadWrite, [IO.FileShare]::ReadWrite)
        $hold.Dispose(); $hold = [IO.File]::Open("$block.tmp", [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    } else { [void][IO.Directory]::CreateDirectory((Join-Path $block 'x')) }
    $k.dirty = $true
    try { Save-PantheonLogWatchTypes -Watch $k -NowMs 2000 -Background; $ended = Wait-PantheonLogWatchSave -Watch $k; $told = [string]$k['saveError']; $again = $k.dirty; $still = $(if ($hold) { [IO.File]::ReadAllText($block) -ceq $saved[0] } else { $true }) }
    finally { if ($hold) { $hold.Dispose() } else { [IO.Directory]::Delete($block, $true) } }
    $stop = Save-PantheonLogWatchAtStop -Watch $k -NowMs 3000
    Test-Cue 'Log watcher (2026-12-25): a save that cannot put its file in place keeps the old one, says so, and is made again' {
        $ended -and $told -and $again -and $still -and $stop -and [IO.File]::ReadAllText($block) -match '"savedAt":3000,' -and [IO.File]::ReadAllText($block) -match 'Made-up type'
    }

    # --- Any of Pantheon's files put in place (Pantheon.FilePlace.psm1) ---
    Import-Module (Join-Path $repo 'helper/Pantheon.FilePlace.psm1')
    $fp = Join-Path $scratch 'place.json'; $fpText = { param($p) if ([IO.File]::Exists($p)) { [IO.File]::ReadAllText($p) } else { '' } }
    [IO.File]::WriteAllText("$fp.tmp", 'one'); Move-PantheonFileOver -From "$fp.tmp" -To $fp -Prev "$fp.prev"; $fpFirst = "$(& $fpText $fp) $(& $fpText "$fp.prev")"
    [IO.File]::WriteAllText("$fp.tmp", 'two'); Move-PantheonFileOver -From "$fp.tmp" -To $fp -Prev "$fp.prev"; $fpSecond = "$(& $fpText $fp) $(& $fpText "$fp.prev") $(& $fpText "$fp.tmp")"
    foreach ($x in $fp, "$fp.prev") { [IO.File]::SetAttributes($x, [IO.FileAttributes]::ReadOnly) }; [IO.File]::WriteAllText("$fp.tmp", 'two')
    $fpLocked = $(try { Move-PantheonFileOver -From "$fp.tmp" -To $fp -Prev "$fp.prev"; "$(& $fpText $fp) $(& $fpText "$fp.prev")" } catch { $_.Exception.Message })
    Test-Cue 'Saving a file (2026-12-25): a write-protected file, and its write-protected .prev, are replaced too' { $fpLocked -eq 'two two' }
    $fpHeld = ''
    if ($env:OS -eq 'Windows_NT') {   # (elsewhere an open file stops no move)
        [IO.File]::WriteAllText("$fp.tmp", 'three'); $fpHold = [IO.File]::Open("$fp.tmp", [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
        try { Move-PantheonFileOver -From "$fp.tmp" -To $fp; $fpHeld = 'no error' } catch { $fpHeld = $(if ((& $fpText $fp) -eq 'two') { '' } else { 'the old file is gone' }) } finally { $fpHold.Dispose() }
    }
    Test-Cue 'Saving a file (2026-12-25): the new one takes the old one''s place, the old one is kept as .prev where asked, and a new one held open costs nothing' { $fpFirst -eq 'one ' -and $fpSecond -eq 'two one ' -and $fpHeld -eq '' }
    # Move-Item -Force deletes the old file first, as does a Remove-Item before it: no finished .tmp, .part or .new is put in place so
    # (a snapshot's folder, $part to $target, only where there is none).
    $fpBad = @(Get-ChildItem (Join-Path $repo 'helper') -Filter '*.psm1' | Select-String -Pattern 'Move-Item (-LiteralPath |-Path )?(\$(tmp|part)\w*\b|\(?["'']?[^ ]*( \+ )?["'']?\.(tmp|part|new)["'']).* -Destination|File\]::Delete\([^;]*\); *\[(System\.)?IO\.File\]::Move' | Where-Object { $_.Line -notmatch '-Destination \$target$' } | ForEach-Object { "$($_.Filename):$($_.LineNumber)" })
    Test-Cue "Saving a file (2026-12-25): no part of the helper deletes a file before the new one is in $($fpBad -join ' ')" { -not $fpBad.Count }

    # --- When the players are in the mission and when they extract (the map's spawn and extraction) ---
    $head = '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
    $zero = [DateTimeOffset]::new(2026, 12, 10, 18, 0, 0, [TimeSpan]::Zero).ToUnixTimeMilliseconds() - 500
    $go = '20.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_EXTERMINATION with location SolNode1'
    $in = '{0}.000 Net [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED'
    $out = '300.000 Script [Info]: ExtractionTimer.lua: EOM: All players extracting'
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, $go, ($in -f 24), ($in -f 90), $out, $out.Replace('300.', '310.'))
    $view = (Get-PantheonLiveView -Live $live -NowMs ($zero + 320000)).activity
    Test-Cue 'EE.log live (2026-12-25): the mission carries when the players were in it and when they extracted, the first of each' {
        $view.spawnedAt -eq $zero + 24000 -and $view.extractAt -eq $zero + 300000 -and $view.startedAt -eq $zero + 20000
    }
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, ($in -f 5), $go)
    $far = $live.activity['spawnedAt']
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, ($in -f 19), $go)
    Test-Cue 'EE.log live (2026-12-25): a game begun just before the mission''s own line is the mission''s; an older one (the ship''s) is not' {
        $null -eq $far -and $live.activity['spawnedAt'] -eq $zero + 19000 -and $null -eq $live.activity['extractAt']
    }
    $layer = '{0}.000 Script [Info]: EidolonMP.lua: EIDOLONMP: Start streaming to layer {1}, player position: Vector(-40, -1.25, 3)'
    $film = '{0}.000 Sys [Info]: Cinematic cleared'
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, $go, ($in -f 24), ($film -f 30), ($film -f 80), ($layer -f 200, 0), ($layer -f 210, 2))
    $back = $live.activity['extractAt']
    Add-PantheonLiveLines -Live $live -Lines @(($layer -f 250, 0))
    $view = (Get-PantheonLiveView -Live $live -NowMs ($zero + 260000)).activity
    Test-Cue 'EE.log live (2026-12-25): the start is the intro film''s end; a mission left on foot has its time and place, and going back in takes it back' {
        $view.spawnedAt -eq $zero + 30000 -and $null -eq $back -and $view.extractAt -eq $zero + 250000 -and ($view.extractPos -join ',') -eq '-40,-1.25,3'
    }
    # The same in the records, on a made-up road on Fornax, then one that fails after the way out was reached.
    $road = { param([string]$End) (@($head, '10.000 Net [Info]: Logged in MadeUpTenno',
        '19.900 Sys [Info]: /Lotus/Levels/Proc/TauFornax/DocksToCasinoSpy/MadeUp.lp(255) finished loading resources (client)', ($in -f 19), $go,
        ($film -f 22), ($film -f 80), ($layer -f 200, 0), ($layer -f 210, 2), ($layer -f 250, 0), "260.000 Script [Info]: EndOfMatch.lua: Mission $End") -join "`n") + "`n" }
    $rec = { param([string]$End) $r = ConvertFrom-PantheonEeLog -Text (& $road $End); $a = @($r.activities | Where-Object { [string]$_.level -match 'DocksToCasino' })[0]
        & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $r $a }
    $won = & $rec 'Succeeded'; $lost = & $rec 'Failed'
    Test-Cue 'EE.log records (2026-12-25): a road on Fornax left on foot keeps the time and place of the way out and the tiles at both ends; a failed one has no way out' {
        $won.extractAt -eq $won.sessionStartedAt + 250000 -and ($won.extractPos -join ',') -eq '-40,-1.25,3' -and $won.spawnTile -eq 'LandmarkDocks' -and $won.extractTile -eq 'LandmarkCasino' -and
            $null -eq $lost.extractAt -and $null -eq $lost.extractPos
    }
    Test-Cue 'EE.log records (2026-12-25): the start and the way out are the same when read again from the evidence' {
        $txt = & $road 'Succeeded'
        $pick = { param($s) @($s.activities | ForEach-Object { "$($_.spawnedAt)/$($_.extractAt)/$($_.extractPos -join ';')" }) -join ',' }
        $one = & $pick (ConvertFrom-PantheonEeLog -Text $txt)
        $one -match '-40;-1.25;3' -and $one -eq (& $pick (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $txt)))
    }
    $lv = { param([string]$Json) $l = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $l -Lines @($head, $go, ('21.000 Sys [Info]: Client loaded {"name":"SolNode1",' + $Json + '} with MissionInfo:'))
        $e = $l.activity['enemyLevels']; $(if ($e) { "$($e.min)-$($e.max)" } else { 'none' }) }
    Test-Cue 'EE.log live (2026-12-25): a client''s enemy levels are read with and without "job" in their names; a line without levels gives none' {
        (& $lv '"jobMinEnemyLevel":50,"jobMaxEnemyLevel":70,"x":1') -eq '50-70' -and (& $lv '"maxEnemyLevel":45,"y":2,"minEnemyLevel":40') -eq '40-45' -and (& $lv '"x":1') -eq 'none' -and
            (Get-PantheonLiveLineRule -Line '21.0 Sys [Info]: Client loaded {"name":"SolNode1"} with MissionInfo:') -eq 'clientJob'
    }
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, $go, '60.000 Sys [Info]: VoidProjections: local player gets reward NULL', '90.000 Sys [Info]: VoidProjections: local player gets reward /Lotus/StoreItems/Types/Recipes/MadeUpPrimeBlueprint')
    Test-Cue 'EE.log live (2026-12-25): a relic round without a reward of the player''s own is told, and is not counted as a reward' {
        @($live.events | Where-Object { $_.text -eq 'No reward from a relic of your own this round' }).Count -eq 1 -and $live.activity.relicRolls.Count -eq 1
    }
    $exo = '{0}.000 Script [Info]: ZarimanSurvivalWraithSpawner.lua: {1} at Vector({2})'
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, $go.Replace('EXTERMINATION', 'VOID_CASCADE'), ($exo -f 60, 'CLIENT: Past while for corrupt. Pillar', '1, 2, 3'), ($exo -f 90, 'HOST: Past while for corrupted pillar', '-4.04, 5, 6'),
        ($exo -f 95, 'Cleansed aura set for pillar', '9, 9, 9'), ($exo -f 120, 'CLIENT: Past while for cleanse. Pillar', '1, 2, 3'))
    $view = (Get-PantheonLiveView -Live $live -NowMs ($zero + 130000)).activity
    Test-Cue 'EE.log live (2026-12-25): Void Cascade''s exolizers are kept by place, each with its latest state' {
        (@($view.exolizers | ForEach-Object { "$($_.pos -join ',') $($_.state) $($_.at - $zero)" }) -join '; ') -eq '1,2,3 cleanse 120000; -4,5,6 corrupt 90000'
    }
    $op = '{0}.000 Script [Info]: OperatorTransference.lua: Creating OperatorAvatar /Lotus/Types/Operator/MadeUp at Vector(10.5, -2, 7) for {1}'
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go, ($op -f 40, 'OtherTenno'), ($op -f 50, ('MadeUpTenno' + [char]0xE000)), ($op -f 55, 'MadeUpTennoTwo'))
    $view = (Get-PantheonLiveView -Live $live -NowMs ($zero + 60000)).activity
    Test-Cue 'EE.log live (2026-12-25): the player''s own places are kept as their Operator comes out, never a squad member''s' {
        @($view.ownPositions).Count -eq 1 -and $view.ownPositions[0].at -eq $zero + 50000 -and ($view.ownPositions[0].pos -join ',') -eq '10.5,-2,7'
    }
    $log = [IO.File]::ReadAllText((Join-Path $repo 'tests/fixtures/eelog/EE.log'))
    $read = ConvertFrom-PantheonEeLog -Text $log
    $first = @($read.activities | Where-Object { $_.inMissionMs -gt 0 })[0]
    Test-Cue 'EE.log records (2026-12-25): a mission keeps when the players were in it, also when read again from its evidence' {
        $again = ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $log)
        $record = & (Get-Module Pantheon.EeLog) { param($s, $a) ConvertTo-PantheonMissionRecord -Session $s -Activity $a } $read $first
        $first.spawnedAt -eq $read.startedAt + 115000 -and $record.spawnedAt -eq $first.spawnedAt -and
            (@($again.activities | ForEach-Object { "$($_.spawnedAt)" }) -join ',') -eq (@($read.activities | ForEach-Object { "$($_.spawnedAt)" }) -join ',')
    }
    # A purchase question whose currency is an icon, another character in each log (once also as its bytes read one by one).
    $ask = '{0}.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=Purchase {1} for {2}{3}?, title= leftItem=/Menu/Confirm_Item_Yes, rightItem=/Menu/Confirm_Item_No)'
    $yes = "{0}.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)`n{0}.200 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf"
    $slot = 'additional appearance config slot for this item'
    $shop = (@($head, ($ask -f 30, $slot, [char]0xE07C, 20), ($yes -f 31), ($ask -f 40, 'Made-up Thing', [char]0xE062, '1,500'), ($yes -f 41), ($ask -f 50, $slot, ([string][char]0xEE + [char]0x81 + [char]0xBC), 20), ($yes -f 51),
        ($ask -f 60, 'Test Blade', 'Live Heartcell x ', 10), ($yes -f 61), ($ask -f 70, $slot, [char]0xE07C, 20)) -join "`n") + "`n"
    $told = { param($s) @($s.purchases | ForEach-Object { "$($_.name)=$($_.priceAmount) $($_.priceCurrency) $($_.outcome)" }) -join '; ' }
    $want = "$slot=20 Platinum done; Made-up Thing=1500  done; $slot=20 Platinum done; Test Blade=10 Live Heartcell done"
    Test-Cue 'EE.log records (2026-12-25): a purchase asked with an icon for its currency is kept, the same from the evidence and with every line tried' {
        (& $told (ConvertFrom-PantheonEeLog -Text $shop)) -eq $want -and (& $told (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $shop))) -eq $want -and
            (& $told @{ purchases = @(ConvertFrom-PantheonEePurchases -Text $shop -StartMs 0 -EveryLine) }) -eq $want
    }
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($shop -split "`n")
    $view = Get-PantheonLiveView -Live $live -NowMs ($zero + 80000)
    Test-Cue 'EE.log live (2026-12-25): such a purchase is told live; without a known currency no price is made up' {
        @($view.purchases).Count -eq 4 -and (@($live.events | Where-Object { $_.kind -eq 'purchase' } | ForEach-Object { $_.text }) -join '; ') -eq "Bought $slot for 20 Platinum; Bought Made-up Thing; Bought $slot for 20 Platinum; Bought Test Blade for 10 Live Heartcell"
    }
    $visit = (@($head, '20.000 Script [Info]: Conversation.lua: Conversation option selected: /Lotus/Language/MadeUp/MadeUpFavors',
        '21.000 Script [Info]: EventVendor.lua: Queuing new transmission: DMadeUpOpenStore0350Testa', '30.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/MadeUp/One',
        '31.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)', '32.000 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf',
        '40.000 Script [Info]: Conversation.lua: Conversation option selected: /Lotus/Language/MadeUp/OtherVendor', '41.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/MadeUp/Two',
        '42.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)', '43.000 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf') -join "`n") + "`n"
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($visit -split "`n")
    $by = { param($s) @($s.purchases | ForEach-Object { "$(($_.item -split '/')[-1])=$($_.vendor)" }) -join '; ' }
    Test-Cue 'EE.log (2026-12-25): a purchase knows the vendor who spoke as the shop opened, in the record, its evidence and live; the next vendor does not inherit it' {
        (& $by (ConvertFrom-PantheonEeLog -Text $visit)) -eq 'One=Testa; Two=' -and (& $by (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $visit))) -eq 'One=Testa; Two=' -and
            (& $by (Get-PantheonLiveView -Live $live -NowMs ($zero + 50000))) -eq 'One=Testa; Two='
    }
    # (2026-12-25, a real visit) Baro's sealed box, made up but for the lines' form: its own screen ends the purchase.
    $visit = (@($head, '20.000 Script [Info]: VoidTrader.lua: Queuing new transmission: DMadeUpGreetingBaro', '30.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/MadeUp/Box',
        '31.000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)', '31.200 Sys [Info]: Created /Lotus/Interface/TreasureBoxReveal.swf') -join "`n") + "`n"
    $live = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $live -Lines @($visit -split "`n")
    $by = { param($s) @($s.purchases | ForEach-Object { "$(($_.item -split '/')[-1])=$($_.vendor) $($_.outcome)" }) -join '; ' }
    Test-Cue 'EE.log (2026-12-25): a sealed box from Baro is a purchase done, from Baro, in the record, its evidence and live' {
        (& $by (ConvertFrom-PantheonEeLog -Text $visit)) -eq 'Box=Baro done' -and (& $by (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $visit))) -eq 'Box=Baro done' -and (& $by (Get-PantheonLiveView -Live $live -NowMs ($zero + 50000))) -eq 'Box=Baro done'
    }
    # (2026-12-26, a real purchase) The Market opens and Nightwave's list loads behind it; then Nightwave's own shop.
    $buy = { param([int]$S, [string]$What) "$S.000 Script [Info]: ThemedDetailedPurchaseDialog.lua: PopulateInfo->/Lotus/StoreItems/MadeUp/$What"
        "$($S + 1).000 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=/Lotus/Language/Menu/PurchaseInProgress, title= leftItem=nil, rightItem=nil)"; "$($S + 2).000 Sys [Info]: Created /Lotus/Interface/PurchaseCelebration.swf" }
    $nwList = '{0}.500 Sys [Info]: Resloader 0x1A (/Lotus/Syndicates/MadeUpWaveManifest) starting'
    $visit = ((@($head, '20.000 Script [Info]: ItemBrowsing.lua: DBG: HudVis 2', ($nwList -f 20)) + (& $buy 30 'Mark') + @('40.000 Script [Info]: ItemBrowsing.lua: DBG: HudVis 0', ($nwList -f 50), '51.000 Script [Info]: GenericVendor.lua: DBG: HudVis 2') + (& $buy 60 'Wave')) -join "`n") + "`n"
    $live = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $live -Lines @($visit -split "`n")
    $by = { param($s) @($s.purchases | ForEach-Object { "$(($_.item -split '/')[-1])=$(($_.via -split '/')[-1])" }) -join '; ' }
    $mkSaid = @((& $by (ConvertFrom-PantheonEeLog -Text $visit)), (& $by (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $visit))), (& $by (Get-PantheonLiveView -Live $live -NowMs ($zero + 90000)))) -join ' | '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "market: $mkSaid" }
    Test-Cue 'EE.log (2026-12-26): what is bought in the Market is not given to Nightwave, whose list loads behind it; what is bought in Nightwave''s own shop is' { $mkSaid -eq (@('Mark=; Wave=MadeUpWaveManifest') * 3 -join ' | ') }
    # (2026-12-27, a real purchase and two real alerts, made up but for the lines' form) An item without /StoreItems/; every item of a reward.
    $visit = ((@($head) + ((& $buy 30 'Mark') -replace '/StoreItems/MadeUp/Mark', '/Types/MadeUp/CircuitSteelPathBIGKuvaReward')) -join "`n") + "`n"
    $live = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $live -Lines @($visit -split "`n")
    $by = { param($s) @($s.purchases | ForEach-Object { "$(($_.item -split '/')[-1]) $($_.outcome)" }) -join '; ' }
    $kvSaid = @((& $by (ConvertFrom-PantheonEeLog -Text $visit)), (& $by (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $visit))), (@($live.events | Where-Object { $_.kind -eq 'purchase' } | ForEach-Object { $_.text }) -join '; '),
        ((@('/Lotus/Types/StoreItems/Boosters/AffinityBooster3DayStoreItem', '/Lotus/StoreItems/Types/Gameplay/NarmerSorties/ArchonCrystalViolet', '/Lotus/Types/StoreItems/Packages/SyndicateVosforPack') | ForEach-Object { & (Get-Module Pantheon.Live) { param($i) ConvertTo-PantheonLivePurchaseName -Item $i } $_ }) -join ', ')) -join ' | '
    $rwInfo = "x`ninfo={`n    missionReward={`n        credits=30000`n        countedItems={`n            {`n                ItemCount=1`n                ItemType=/Lotus/StoreItems/MadeUp/One`n            },`n            {`n                ItemCount=150`n                ItemType=/Lotus/StoreItems/MadeUp/Two`n            }`n        }`n    }`n    tier=2`n}`n"
    $rwGot = & (Get-Module Pantheon.EeLog) { param($t) $i = Get-PantheonEeInfoBlock -Text $t -From 0; (@($i['missionReward']['countedItems'] | ForEach-Object { "$($_['ItemCount']) $(($_['ItemType'] -split '/')[-1])" }) -join ', ') + "; tier $($i['tier'])" } $rwInfo
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "bought: $kvSaid | $rwGot" }
    Test-Cue 'EE.log (2026-12-27): Kuva bought without /StoreItems/ in its path is a purchase, bought things have their English names, and an alert''s reward keeps every item' {
        $kvSaid -eq 'CircuitSteelPathBIGKuvaReward done | CircuitSteelPathBIGKuvaReward done | Bought Kuva | Affinity Booster (3 days), Violet Archon Shard, Vosfor Pack' -and $rwGot -eq '1 One, 150 Two; tier 2' }
    # (2026-12-26) The next mission's settings leave the one that has just ended as it was; a running one still gets its own.
    $nodeOf = @(foreach ($st in 'playing', 'ended') {
        $live = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $live -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location SolNode901', '    minEnemyLevel=30', '    maxEnemyLevel=40')
        $live.activity.state = $st
        Add-PantheonLiveLines -Live $live -Lines @('90.000 Script [Info]: StreamMission.lua: Host streaming {"difficulty":1,"name":"SolNode902"} with MissionInfo:', '    minEnemyLevel=115', '    maxEnemyLevel=120')
        "$($live.activity.node) $($live.activity.enemyLevels.min)-$($live.activity.enemyLevels.max)"
    }) -join '; '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "next mission's settings: $nodeOf" }
    Test-Cue 'EE.log live (2026-12-26): the next mission''s node and levels are not given to the one that has ended' { $nodeOf -eq 'SolNode902 115-120; SolNode901 30-40' }
    # (2026-12-26, seen in real missions) What hurt you, in words: an Icebind event's hazard is an event, not a weapon.
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, ($go -f 24), '40.000 Game [Info]: Testa was downed by 900 / 400 damage from a level 60 Made Up Lancer using an AntiVoidSurgeEventScriptTrigger', '80.000 Game [Info]: Testb was downed by 900 / 400 damage from a level 60 Made Up Lancer using a LasBatonWeapon')
    $hurt = @($live.events | Where-Object { $_.text -match 'downed' } | ForEach-Object { $_.text }) -join '; '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "hazard: $hurt" }
    Test-Cue 'EE.log live (2026-12-26): an Icebind event''s hazard is told as an event, a weapon as a weapon' { $hurt -match '\(with the Entropy Orb event\)' -and $hurt -match '\(with a baton\)' }
    # (2026-12-26, the owner: "make sure mission/log derived labels are proper english, not weird code labels") The codes
    # found in real logs: a weapon is told by its kind or not at all, and no code, path or run of capitals is shown.
    $plainGot = & (Get-Module Pantheon.Live) {
        $w = @(foreach ($c in 'NecramechRangedWeapon', 'FireEximusBlastEntity', 'LasGooSickleWeapon', 'HMTauDaxHeavyArchgun', 'ORKxLabVialScriptTrigger', 'LasrianAPCStandingEmplacementTurret', 'HandBomberGrenadeLauncherProjectile', 'DoppelgangerLaserBeam', 'HeavyRifleAI', 'JS2MAshMadeUpThing', 'TauDaxGasCanisterPreThrowDecoration', 'AiExergisShotgun', 'EtherScytheWeapon', 'LasrianDroneMissileVariantWeapon') { ConvertTo-PantheonLiveWeaponText -With $c }) -join ','
        $n = @(foreach ($c in 'HMTauDaxSupportAvatar', 'PNWSentientAerolystAgent', 'PNWNarmerForestDrone', '\/Lotus\/Made\/Up\/HMMadeUpGuardAgent12', 'MT_MADE_UP', 'FC_TAU_SENTIENT') { ConvertTo-PantheonLiveCodeName -Code $c }) -join ','
        $b = @(foreach ($c in 'TauFastComplete', 'NarmerDynamicBaseSpy', 'TauMadeUpTask') { ConvertTo-PantheonLiveMissionName -Name "/Lotus/Language/TauMafiaBounties/Challenge_${c}Challenge_Name" }) -join ','
        $t = @(foreach ($c in 'Mission chosen: Coral  (Perita) - THE STEEL PATH', 'Mission started: SURVIVAL (FORNAX) - STEEL PATH INCURSION, level 100', 'Squad: ABCDEF: made up', 'A companion (X) - EMP') { Format-PantheonLiveTitle -Text $c }) -join '|'
        $w; $n; $b; $t; (ConvertTo-PantheonLivePurchaseName -Item '/Lotus/StoreItems/Made/Up/ArchonCrystalBorealMythic')
        (ConvertTo-PantheonLiveChallengeName -Key 'TauFastCompleteVeryHardChallenge') + ',' + (ConvertTo-PantheonLivePurchaseName -Item '/Lotus/StoreItems/Made/Up/SentBryskoShotgunReceiverBlueprint')
    }
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, ($go -f 24), '40.000 Game [Info]: Testa was downed by 900 / 400 damage from a ChemicalAFreeStandValveDestroyParent using a ORKxLabVialScriptTrigger', '80.000 Game [Info]: Testb was downed by 900 / 400 damage from a  using a HMTauDaxSupportAvatar')
    $plainGot = @($plainGot) + @($live.events | Where-Object { $_.text -match 'downed' } | ForEach-Object { $_.text })
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "plain: $($plainGot -join ' // ')" }
    Test-Cue 'EE.log live (2026-12-26): the codes real logs hold are told in plain English, a weapon of no known kind not at all' {
        $plainGot[0] -eq "a ranged weapon,an Eximus's fire blast,a sickle,an arch-gun,a shattered vial,a turret,a grenade launcher,a laser,a rifle,,a gas canister,an Exergis,an Ether Reaper,a missile" -and
        $plainGot[1] -eq 'Dax medic,Aerolyst,Narmer Regulator,Made Up Guard,Made Up,Tau Sentient' -and
        $plainGot[2] -eq 'Bounty: Finish quickly,Bounty: Spy on the Narmer base,Bounty: Made Up Task' -and
        $plainGot[3] -eq 'Mission chosen: Coral (Perita) - The Steel Path|Mission started: Survival (Fornax) - Steel Path Incursion, level 100|Squad: ABCDEF: made up|A companion (X) - EMP' -and
        $plainGot[4] -eq 'Tauforged Azure Archon Shard' -and $plainGot[5] -eq 'Finish quickly (very hard),Vondar Receiver Blueprint' -and $plainGot[6] -match 'by a gas canister$' -and $plainGot[7] -match 'by a Dax medic$' }
    $hubs = @(foreach ($h in @('Zariman/ZarimanHub', 'ZarimanHub'), @('TauPrequel/EntratiLabHubTauPrequel', 'DeimosHub'), @('MadeUp/MadeUpNecralisk', 'DeimosHub'), @('Hub/TennoProtoRelayHUBFall', '1999Hub'), @('MadeUp/JS2MHub', 'JadeShadows2HUB')) {
        $live = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $live -Lines @($head, "22.000 Sys [Info]: Client finished loading /Lotus/Levels/Proc/$($h[0])/MADEUP.lp. Sending CMSG_LOAD_COMPLETE to server.", "22.500 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location $($h[1])")
        [string]$live.activity.name })
    Test-Cue 'EE.log live (2026-12-25): the hubs come back to after a mission are named, the Sanctum by its level (it writes the code of the Necralisk)' { ($hubs -join '; ') -eq "Chrysalith; Sanctum Anatomica; Necralisk; H$([char]0xF6)llvania Central Mall; Pontis Tower" }
    # A Railjack mission from a hub, its lines in the order of a real one: the ship leaves while the hub is still the
    # place, the warp tunnel ("...Dojo") loads, then the settings; the results; the hub again.
    $hubSet = @('{0}.500 Sys [Info]: Init town game rules - hub level name: JadeShadows2HUB_HUB', '{0}.600 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location JadeShadows2HUB', '{0}.900 Sys [Info]: LotusHub HMSG_JOIN: channel=MADEUP, location=JadeShadows2HUB')
    $rail = (@('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
        '10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Pontis Tower (Uranus)', '14.000 Sys [Info]: /Lotus/Levels/JadeShadowsPart2Mission/JS2MHub/JS2MHub.level(255) finished loading resources') + @($hubSet | ForEach-Object { $_ -f 14 }) + @(
        '133.133 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=Made Up Run (Uranus Proxima) - THE STEEL PATH (CrewBattleNode999)', '138.033 Script [Info]: ThemedSquadOverlay.lua: Mission name: Made Up Run (Uranus Proxima) - THE STEEL PATH',
        '138.053 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_RAILJACK with location CrewShipGenericTunnel', '138.124 Sys [Info]: GameRulesImpl - changing state from SS_WAITING_FOR_PLAYERS to SS_STARTED',
        '138.130 Script [Info]: OnStateStarted, mission type=MT_RAILJACK', '141.671 Sys [Info]: /Lotus/Levels/Railjack/TC19Demo/VoidRMWarpTunnelDojo.level(367) finished loading resources (client)',
        '141.961 Script [Info]: StreamMission.lua: Host streaming {"difficulty":1,"name":"CrewBattleNode999_Hard"} with MissionInfo:', 'info={', '    missionType=MT_RAILJACK', '    faction=FC_CORPUS', '    location=CrewBattleNode999', '    minEnemyLevel=115', '    maxEnemyLevel=120', '}',
        '147.081 Sys [Info]: /Lotus/Levels/JadeShadowsPart2Mission/Proc/JS2MAshSpace/MADEUP.lp(4294967295) finished loading resources (client)', '150.000 AI [Info]: OnAgentCreated /Npc/JS2MIceCaveMawAgent45 Live 1 Spawned 1 Ticking 2 Paused 0 IgnoredTicking 0 MonitoredTicking 0 AllyLive 0 AllyActive 0 NeutralActive 0',
        '1165.108 Script [Info]: EndOfMatch.lua: Initialize', '1165.108 Script [Info]: EndOfMatch.lua: Mission Succeeded', '1166.343 Sys [Info]: GameRulesImpl - changing state from SS_STARTED to SS_ENDING', '1166.343 Sys [Info]: GameRulesImpl - changing state from SS_ENDING to SS_ENDED') + @($hubSet | ForEach-Object { $_ -f 1168 }) + @('1200.000 Sys [Info]: made up')) -join "`n"
    $told = { param($s) @($s.activities | ForEach-Object { "$($_.kind) $($_.name) [$($_.missionType) $($_.node) $($_.outcome) $($_.minEnemyLevel)-$($_.maxEnemyLevel) $(@(if ($_.Contains('enemies')) { $_.enemies.Keys }) -join ',')]" }) -join '; ' }
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @(($rail -split "`n") | Where-Object { $_ -notmatch '^11[0-9]{2}\.|^1200' })
    $lv = $live.activity
    $railTold = & $told (ConvertFrom-PantheonEeLog -Text $rail); $railKept = & $told (ConvertFrom-PantheonEeLog -Text (Get-PantheonEeEvidence -Text $rail))
    if ($env:PANTHEON_CUES_SHOW) { Write-Output $railTold $railKept "$($lv.kind) $($lv.name) $($lv.node) $($lv.missionType) $($lv.enemyLevels.min) $($lv.enemies.Keys)" }
    Test-Cue 'EE.log (2026-12-25): a Railjack mission from a hub is a Railjack mission with its own result, levels and enemies, not a dojo, and the hub stays a hub' {
        $railTold -eq 'hub Pontis Tower [ JadeShadows2HUB  - ]; railjack Made Up Run [MT_RAILJACK CrewBattleNode999 succeeded 115-120 JS2MIceCaveMaw]; hub Pontis Tower [ JadeShadows2HUB_HUB  - ]' -and $railKept -eq $railTold -and
            $lv.kind -eq 'mission' -and $lv.node -eq 'CrewBattleNode999' -and $lv.enemies['JS2MIceCaveMaw'] -eq 1
    }
    # Downs and revives: the player's, a squad mate's and a companion's told apart, and never one for the other.
    $who = '{0}.000 Game [Info]: TennoAvatar{1} with ID 5 [made-up] has new player: {2}'
    $fell = '{0}.000 Game [Info]: {1} was {2} by 900 / 400 damage'; $up = '{0}.000 Game [Info]: Revive completed on {1}'
    $petDied = '{0}.010 AI [Info]: NotifyDied: Sentinel with ID 77 owned by {1}/MADEUP'
    $owns = '{0}.000 Sys [Info]: LotusSentinelAvatar ZanukaPetAvatar{1} setting owner Avatar to TennoAvatar{2}'
    $falls = @(($fell -f 50, 'ZanukaPetAvatar12', 'downed'), ($fell -f 52, 'ZanukaPetAvatar13', 'downed'), ($up -f 55, 'ZanukaPetAvatar12'), ($fell -f 60, 'MadeUpTenno', 'downed'), ($up -f 65, 'TennoAvatar7'), ($fell -f 70, 'OtherTenno', 'downed'), ($up -f 75, 'TennoAvatar8'),
        ($fell -f 80, 'MadeUpTenno', 'killed'), ($petDied -f 80, 'MadeUpTenno'), ($petDied -f 90, 'OtherTenno').Replace('ID 77', 'ID 78'), ($fell -f 90, 'OtherTenno', 'killed'),
        '99.900 Sys [Info]: LotusSentinelAvatar with ID 14 died', ($petDied -f 99, 'OtherTenno').Replace('99.010', '99.990').Replace('ID 77', 'ID 14'), ($fell -f 100, 'Madeupname', 'killed'), ($fell -f 105, 'Madeupname', 'downed'),
        ($fell -f 110, 'MadeUpTenno', 'downed'), ($fell -f 120, 'TennoAvatar7', 'killed'), '122.000 Sys [Info]: Applying revive penalty to MadeUpTenno')
    $fallen = { param([string[]]$First)
        $live = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $live -Lines (@($head) + $First + $falls)
        $act = (Get-PantheonLiveView -Live $live -NowMs ($zero + 200000)).activity
        (@($act.events | ForEach-Object { "$(($_.at - $zero) / 1000) $($_.kind) $($_.who)$(if ($_.Contains('owner')) { ' of ' + $_.owner }) [$($_.text)]" }) -join '; ') + ' | ' + (@($act.downs | ForEach-Object { "$($_.what) $($_.how) $($_.owner)$(if ($_.revivedAt) { ' up' })" }) -join ', ')
    }
    $known = & $fallen @('10.000 Sys [Info]: Logged in MadeUpTenno', $go, ($in -f 24), ($who -f 25, 7, 'MadeUpTenno'), ($who -f 25, 8, 'OtherTenno'), ($owns -f 26, 12, 7), ($owns -f 26, 13, 8), '26.000 Sys [Info]: LotusSentinelAvatar with ID 14 got creator change. OldCreator: NULL, NewCreator: TennoAvatar8')
    $loose = & $fallen @('10.000 Sys [Info]: Logged in MadeUpTenno', $go, ($in -f 24), ($who -f 25, 7, 'MadeUpTenno'), ($who -f 25, 8, 'OtherTenno'))
    $blind = & $fallen @($go, ($in -f 24))
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "K $known" "L $loose" "B $blind" }
    Test-Cue 'EE.log live (2026-12-25): downs and revives say who: you, a squad mate, your companion or a squad mate''s; a companion''s death is never its owner''s; a respawn ends the down' {
        $known -eq "50 down companion of you [Your companion was downed]; 52 down companion of mate [A squad mate's companion was downed]; 55 revived companion of you [Your companion was revived]; 60 down you [You were downed]; 65 revived you [You were revived]; 70 down mate [A squad mate was downed]; 75 revived mate [A squad mate was revived]; 80.01 down companion of you [Your companion died]; 90.01 down companion of mate [A squad mate's companion died]; 100 down companion of mate [A squad mate's companion died]; 105 down companion [A squad companion was downed]; 110 down you [You were downed]; 120 down you [You were killed]; 122 revived you [You respawned] | companion downed MadeUpTenno up, companion downed OtherTenno, player downed  up, player downed  up, companion killed OtherTenno, companion downed , player downed  up, player killed  up"
    }
    Test-Cue 'EE.log live (2026-12-25): a companion no line ties to a player is told without an owner, and a name nobody can place is unknown; neither name goes on the map' {
        $loose -match '50 down companion \[A companion was downed\]' -and $loose -match '105 down companion \[A squad companion was downed\]' -and $loose -notmatch 'Madeupname' -and
            $blind -match '105 down unknown \[Someone was downed\]' -and $blind -notmatch 'Madeupname'
    }
    # Companions written by their type: whose, by the kind of body each player has out; settled later by a revive's body or
    # by a vulpaphyla's change of form; a client's respawn.
    $made = '{0}.000 Sys [Info]: LotusSentinelAvatar with ID {1} got creator change. OldCreator: NULL, NewCreator: TennoAvatar{2}'; $kindIs = '{0}.000 Sys [Info]: SentinelAvatar: registering {1}Avatar{2}'
    $falls = @(($made -f 26, 21, 7), ($kindIs -f 26, 'Sentinel', 21), ($made -f 26, 22, 8), ($kindIs -f 26, 'CatbrowPet', 22), ($kindIs -f 26, 'VoidCloneSentinel', 23), ($made -f 26, 23, 8),
        ($fell -f 30, 'Carrier Prime', 'downed'), ($up -f 35, 'SentinelAvatar21'), ($fell -f 40, 'Panzer Vulpaphyla', 'downed'), ($petDied -f 41, 'OtherTenno').Replace('ID 77', 'ID 22'), '41.500 Sys [Info]: LotusSentinelAvatar with ID 22 got creator change. OldCreator: TennoAvatar8, NewCreator: NULL', ($made -f 70, 24, 8), ($kindIs -f 70, 'CatbrowPet', 24),
        ($made -f 80, 25, 8), ($kindIs -f 80, 'Sentinel', 25), ($fell -f 90, 'Helios', 'downed'), ($up -f 100, 'SentinelAvatar25'), ($fell -f 110, 'Taxon', 'downed'), ($fell -f 112, 'Helios', 'downed'), ($up -f 120, 'SentinelAvatar21'),
        ($fell -f 130, 'OtherTenno', 'downed'), ($who -f 140, 9, 'OtherTenno'))
    $typed = & $fallen @('10.000 Sys [Info]: Logged in MadeUpTenno', $go, ($in -f 24), ($who -f 25, 7, 'MadeUpTenno'), ($who -f 25, 8, 'OtherTenno'))
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "T $typed" }
    Test-Cue 'EE.log live (2026-12-25): a companion written by its type has its owner when one player alone has that kind of body out, or when a revive or a vulpaphyla''s change shows it; else none; a new Warframe ends a down' {
        $typed -eq "30 down companion of you [Your companion (Carrier Prime) was downed]; 35 revived companion of you [Your companion (Carrier Prime) was revived]; 40 down companion of mate [A squad mate's companion (Panzer Vulpaphyla) was downed]; 70 revived companion of mate [A squad mate's companion (Panzer Vulpaphyla) came back]; 90 down companion of mate [A squad mate's companion (Helios) was downed]; 100 revived companion of mate [A squad mate's companion (Helios) was revived]; 110 down companion [A squad companion (Taxon) was downed]; 112 down companion [A squad companion (Helios) was downed]; 120 revived companion [A squad companion (Helios) was revived]; 130 down mate [A squad mate was downed]; 140 revived mate [A squad mate respawned] | companion downed MadeUpTenno up, companion downed OtherTenno up, companion downed OtherTenno up, companion downed , companion downed  up, player downed  up"
    }
    # What a mission guards, over time: the panel's readings as they change, and Mobile Defense's from the log.
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go.Replace('EXTERMINATION', 'DEFENSE'), ($in -f 24))
    $live.activity.state = 'playing'; $live.activity.objective.mode = 'defense'
    $look = { param([int]$Sec, [int]$Health) Add-PantheonLivePanelSample -Live $live -At ($zero + 1000 * $Sec) -Tokens @(@{ kind = 'number'; hue = 'red'; value = $Health; x = 120; y = 180 }) }
    foreach ($x in @(30, 5000), @(32, 5000), @(34, 5000), @(36, 4700), @(38, 470), @(40, 4400), @(42, 5000), @(44, 5000)) { & $look $x[0] $x[1] }
    $guard = @(Get-PantheonLiveTargetHealth -Activity $live.activity)
    $curve = { param($G) (@($G | ForEach-Object { "$($_.name) $($_.unit) $($_.max): " + (@($_.points | ForEach-Object { "$(($_.at - $zero) / 1000)-$(($_.until - $zero) / 1000) $($_.value)" }) -join ', ') }) -join '; ') }
    $one = & $curve $guard
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, $go.Replace('EXTERMINATION', 'MOBILE_DEFENSE'), ($in -f 24), '40.000 Script [Info]: MobileDefense.lua: Mobile Defense: Defense stage 1 of 2 started. Time: 80 Health: 12125.14453125',
        '120.000 Script [Info]: MobileDefense.lua: Mobile Defense: Defense stage 1 of 2 done.', '150.000 Script [Info]: MobileDefense.lua: Mobile Defense: Defense stage 2 of 2 started. Time: 80 Health: 9000.5')
    $two = & $curve @(Get-PantheonLiveTargetHealth -Activity $live.activity)
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "H $one" "H $two" }
    Test-Cue 'Live (2026-12-25): the guarded target''s health is kept as it changes, a misread left out; Mobile Defense''s full health at each terminal is no reading; the view does not carry it' {
        $one -eq 'Cryopod health 5000: 32-34 5000, 36-36 4700, 40-40 4400, 42-44 5000' -and $two -eq '' -and -not (ConvertTo-Json (Get-PantheonLiveView -Live $live -NowMs ($zero + 200000)) -Depth 8 -Compress).Contains('healthLog')
    }
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go.Replace('EXTERMINATION', 'DEFENSE'), ($in -f 24), ($who -f 25, 7, 'MadeUpTenno'), '30.000 Script [Info]: LoopDefend.lua: Defense avatar was spawned at position (187.75, -62.25, 430)',
        ($fell -f 40, 'Carrier', 'downed'), ($fell -f 50, 'Madeupcore', 'killed'))
    $act = (Get-PantheonLiveView -Live $live -NowMs ($zero + 60000)).activity
    Test-Cue 'EE.log live (2026-12-25): a Defense''s target has its place, and its end is told as the target''s, never a companion''s' {
        ($act.guarded[0].pos -join ',') -eq '187.75,-62.25,430' -and @($act.downs).Count -eq 1 -and $act.downs[0].who -eq 'Carrier' -and "$($act.events[-1].kind) $($act.events[-1].text)" -eq 'defence The defense target was lost'
    }
    # The development build's pictures of the objective panel: when one is due, what is kept, and that it goes again.
    Import-Module (Join-Path $repo 'tools/Pantheon.PanelKeep.psm1') -Force -DisableNameChecking
    $panelDir = Join-Path $scratch 'panels'; $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $keep = New-PantheonPanelKeep -Root $panelDir
    $guardAct = @{ kind = 'mission'; state = 'playing'; missionType = 'MT_MOBILE_DEFENSE'; startedAt = 5; objective = @{ mode = 'mobiledefense'; panel = @{} } }
    $due = @((Test-PantheonPanelKeepDue -Keep $keep -Activity $guardAct -NowMs $now)); $keep.at = $now
    $due += (Test-PantheonPanelKeepDue -Keep $keep -Activity $guardAct -NowMs ($now + 2000)); $due += (Test-PantheonPanelKeepDue -Keep $keep -Activity $guardAct -NowMs ($now + 3000)); $keep.read = $true
    $due += (Test-PantheonPanelKeepDue -Keep $keep -Activity $guardAct -NowMs ($now + 9000)); $keep.count = 150; $due += (Test-PantheonPanelKeepDue -Keep $keep -Activity $guardAct -NowMs ($now + 60000))
    $guardAct.startedAt = 6; $due += (Test-PantheonPanelKeepDue -Keep $keep -Activity $guardAct -NowMs ($now + 60000)); $guardAct.missionType = 'MT_CAPTURE'; $due += (Test-PantheonPanelKeepDue -Keep $keep -Activity $guardAct -NowMs ($now + 90000))
    $guardAct.missionType = 'MT_DEFENSE'; $kept = $true
    if ($PSVersionTable.PSEdition -ne 'Core') {   # (a real picture: Windows only)
        Add-Type -AssemblyName System.Drawing
        $pic = New-Object System.Drawing.Bitmap 2560, 1440; $guardAct.objective.panel = @{ cryopodHealth = @{ value = 900; at = $now } }
        $file = Save-PantheonPanelLook -Keep $keep -Bitmap $pic -Tokens @(@{ kind = 'number'; value = 900; x = 120; y = 180; hue = 'red' }) -Activity $guardAct -NowMs $now; $pic.Dispose()
        $cut = New-Object System.Drawing.Bitmap $file; $size = "$($cut.Width)x$($cut.Height)"; $cut.Dispose()
        $line = [IO.File]::ReadAllLines((Join-Path $panelDir 'looks.jsonl'))[0] | ConvertFrom-Json
        $kept = $size -eq '613x613' -and $line.type -eq 'MT_DEFENSE' -and $line.read[0].value -eq 900 -and $line.settled.cryopodHealth.value -eq 900 -and $keep.read
    } else { [void][IO.Directory]::CreateDirectory($panelDir); [IO.File]::WriteAllText((Join-Path $panelDir "$now.png"), 'x'); [IO.File]::WriteAllText((Join-Path $panelDir 'looks.jsonl'), "{""at"":$now}`n") }
    # (2026-12-26) A Netracell and an Assassination: every 10 seconds, however little was read.
    $more = @(foreach ($g in @('MT_MADEUP', 'netracell'), @('MT_ASSASSINATION', ''), @('MT_MADEUP', 'madeup')) {
        $act = @{ kind = 'mission'; state = 'playing'; missionType = $g[0]; startedAt = 9; objective = @{ mode = $g[1]; detail = @{} } }; $keep.mission = 9; $keep.count = 0; $keep.read = $false; $keep.at = $now
        (Test-PantheonPanelKeepDue -Keep $keep -Activity $act -NowMs ($now + 9000)); (Test-PantheonPanelKeepDue -Keep $keep -Activity $act -NowMs ($now + 10000)) })
    Test-Cue 'Panel pictures (2026-12-26): one mission in three is only for measuring, the whole of it' {
        (@(foreach ($s in 0..5) { Get-PantheonPanelKeepPart -Mission (1798000000000 + 1000 * $s) }) -join ' ') -match '^(test tune tune |tune test tune |tune tune test ){2}$|^((test tune tune|tune test tune|tune tune test) ?){2}$' }
    Test-Cue 'Panel pictures (2026-12-26): a Netracell and an Assassination are looked at every 10 seconds, an unknown mode never' { ($more -join ' ') -eq 'False True False True False False' }
    $young = Clear-PantheonPanelKeep -Root $panelDir -OlderThanDays 3; $all = Clear-PantheonPanelKeep -Root $panelDir
    Test-Cue 'Panel pictures (2026-12-25, development build): every 3 s until a health is read, then every 10 s, 150 a mission, only where something is defended; only the panel''s part; those older than asked go, or all' {
        ($due -join ',') -eq 'True,False,True,False,False,True,False' -and $kept -and $young -eq 0 -and $all -eq 1 -and -not (Test-Path -LiteralPath $panelDir)
    }
    # Pontis Tower's two Railjack missions: each its own stages and steps, by the lines of a real run of each.
    $jobLine = @{
        go = '{0}.273 AI [Info]: ENCMGR: Encounter /Lotus/Types/JadeShadowsPart2Mission/Encounters/{1} started at /Layer5/POIEncounterHint0 at pos[({2}, 0)], parent hint : /Layer1/MadeUp0'
        at = '{0}.462 Script [Info]: HudRedux.lua: Landscape - New State: {2} for /Lotus/Types/JadeShadowsPart2Mission/Encounters/{1} on /Layer5/POIEncounterHint0, was 1'
        say = '{0}.500 Game [Info]: TRANSMISSION: Sending /Lotus/Sounds/Dialog/JadeShadowsQuestPart2/JS2Railjack/{1} to MadeUpTenno'
        ship = '{0}.600 Script [Info]: HudRedux.lua: ModeState = {2} ({1})'
        node = '{0}.700 Script [Info]: GS1Space.lua: Security Node destroyed, total = {1} of 3'
    }
    $job = { param([string]$Name, [object[]]$Steps)
        $live = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $live -Lines (@($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go.Replace('EXTERMINATION', 'RAILJACK'), ($in -f 24)) + @($Steps | ForEach-Object { $jobLine[$_[1]] -f @(@($_[0]) + @($_ | Select-Object -Skip 2)) }))
        (Get-PantheonLiveView -Live $live -NowMs ($zero + 900000)).activity
    }
    $jobTold = { param($A) (@($A.events | ForEach-Object { "$($_.kind) $($_.text)$(if ($_.Contains('pos')) { ' @' + ($_.pos -join ',') })" }) -join '; ') + ' | ' + $A.objective.mode + ' ' + $A.objective.detail.rjWith + ' ' + $A.objective.detail.rjStep + ' | ' + (@($A.objective.detail.rjStages | ForEach-Object { "$($_.name) $(if ($_.doneAt) { [int](($_.doneAt - $_.at) / 1000) } elseif ($_.at) { 'now' } else { '-' })" }) -join ', ') }
    $wytch = & $jobTold (& $job 'W' @(@(50, 'go', 'AshMissionStageA', '-1198.5, 1313, 438'), @(51, 'at', 'AshMissionStageA', 2), @(60, 'say', 'DAAMineObjective1230Ryoku'), @(70, 'say', 'DAAMineObjective1230Ryoku'),
        @(100, 'at', 'AshMissionStageB', 2), @(101, 'say', 'DABUseArtillery1370Ryoku'), @(150, 'at', 'AshMissionStageC', 2), @(151, 'say', 'DACKillBoss1450Ryoku'), @(200, 'at', 'AshMissionStageE', 2),
        @(201, 'ship', 'JS2MGarudaShipGameMode', 1), @(202, 'say', 'DGEAshFightEntrance1580Ryoku'), @(210, 'ship', 'JS2MGarudaShipGameMode', 7), @(240, 'say', 'DAEGarudaDefeat1830Vena'), @(250, 'at', 'AshMissionStageE', 4)))
    $scoria = & $jobTold (& $job 'S' @(@(51, 'at', 'GarudaMissionStageA', 2), @(52, 'say', 'DRJOpeningStage0010Vena'), @(60, 'say', 'DGADestroySatellites0070Vena'), @(80, 'say', 'DGAIntruderEliminated0270Vena'), @(90, 'node', 1), @(95, 'node', 2),
        @(100, 'at', 'GarudaMissionStageB', 2), @(150, 'at', 'GarudaMissionStageC', 2), @(160, 'say', 'DGCHackThirty0490Vena')))
    if ($env:PANTHEON_CUES_SHOW) { Write-Output $wytch $scoria }
    Test-Cue 'EE.log live (2026-12-25): The Kuva Wytch and Scoria''s Angel each tell their own stages and steps, once each, a stage with its place, and how long each took' {
        $wytch -eq "wave Stage 1 of 4: The space battle @-1198.5,1313,438; objective Mine the asteroid; wave Stage 2 of 4: The minelayer; objective Use the artillery on the minelayer; wave Stage 3 of 4: The Ice Moon; boss Kill the boss; wave Stage 4 of 4: Garuda's ship; objective Find Garuda; boss Fight Garuda; boss Garuda is beaten | railjob Ash Garuda is beaten | The space battle 49, The minelayer 50, The Ice Moon 50, Garuda's ship 50" -and
            $scoria -eq "wave Stage 1 of 4: The satellites; objective Destroy the satellites; objective Destroy the security nodes; objective Security node destroyed (1 of 3); objective Security node destroyed (2 of 3); wave Stage 2 of 4: The cargo; wave Stage 3 of 4: The Comet Shredder; objective Hack at 30% | railjob Garuda Hack at 30% | The satellites 49, The cargo 50, The Comet Shredder now, Ash's ship -"
    }
    # Their last boss always comes: no ring for a boss's chance (a Steel Path mission of another kind keeps it), and the
    # fight's health from its bar, kept as it goes down.
    $duel = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $duel -Lines (@($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go.Replace('EXTERMINATION', 'RAILJACK'), ($in -f 24)))
    $da = $duel.activity; $da.steelPath = $true; $da.startedAt = $zero + 24000
    $ringOf = { param([int]$Sec) $r = Get-PantheonLiveBossRing -Activity $da -NowMs ($zero + 1000 * $Sec) -Chance $null; $x = Get-PantheonLiveAssassinRings -Activity $da -NowMs ($zero + 1000 * $Sec); if ($x) { $r = $x }; if ($r) { "$($r.title) $($r.pct) $($r.sub)" } else { 'none' } }
    $duelSaid = @((& $ringOf 40) -like 'Boss *')
    $wasNode = $da.node; $da.node = 'CrewBattleNode560_HardDaily'; $duelSaid += (& $ringOf 41) -eq 'none'; $da.node = $wasNode
    $wasName = $da.name; $da.name = 'The Kuva Wytch (Neptune Proxima)'; $duelSaid += (& $ringOf 42) -eq 'none'; $da.name = $wasName
    Add-PantheonLiveLines -Live $duel -Lines @(($jobLine.at -f 50, 'AshMissionStageA', 2)); $duelSaid += (& $ringOf 60) -eq 'none'
    Add-PantheonLiveLines -Live $duel -Lines @(($jobLine.at -f 200, 'AshMissionStageE', 2), ($jobLine.ship -f 210, 'JS2MGarudaShipGameMode', 7)); $duelSaid += (& $ringOf 211) -eq 'Garuda 100 its health' -and (Test-PantheonLiveBossWindow -Live $duel -NowMs ($zero + 211000))
    foreach ($i in 0..23) { [void](Update-PantheonLiveBossBar -Activity $da -Fill $(if ($i -lt 8) { 0.9 } elseif ($i -lt 16) { 0.8 } else { 0.4 }) -Colour 'health' -NowMs ($zero + 212000 + 500 * $i)) }
    $duelSaid += (& $ringOf 224) -eq 'Garuda 40 its health'
    Add-PantheonLiveLines -Live $duel -Lines @(($jobLine.say -f 240, 'DAEGarudaDefeat1830Vena')); $duelSaid += (& $ringOf 241) -eq 'Garuda 0 defeated'
    $duelHealth = @(Get-PantheonLiveTargetHealth -Activity $da)[0]; $duelSaid += "$($duelHealth.name) $($duelHealth.unit) $($duelHealth.max): $(($duelHealth.points | ForEach-Object { $_.value }) -join ',')" -eq 'Garuda percent 100: 90,80,40'
    $duelSaid += [bool]$da.bosses[0].killedAt -and -not (Get-PantheonLiveBossRing -Activity $da -NowMs ($zero + 260000) -Chance $null)
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ($duelSaid -join ',') }
    Test-Cue 'EE.log live (2026-12-25): The Kuva Wytch and Scoria''s Angel show no chance of a boss, their last boss always comes; its health is read from its bar and kept as it falls' { $duelSaid.Count -eq 9 -and $duelSaid -notcontains $false }
    $duel = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $duel -Lines (@($head, $go.Replace('EXTERMINATION', 'RAILJACK'), ($in -f 24), ($jobLine.at -f 50, 'GarudaMissionStageE', 2), ($jobLine.ship -f 60, 'JS2MAshShipGameMode', 6)))
    $da = $duel.activity; $ash = @(& $ringOf 61)
    foreach ($i in 0..7) { [void](Update-PantheonLiveBossBar -Activity $da -Fill 0.3 -Colour 'health' -NowMs ($zero + 62000 + 500 * $i)) }
    $ash += & $ringOf 66
    Add-PantheonLiveLines -Live $duel -Lines @(($jobLine.ship -f 100, 'JS2MAshShipGameMode', 11)); $ash += & $ringOf 101
    foreach ($i in 0..7) { [void](Update-PantheonLiveBossBar -Activity $da -Fill 0.7 -Colour 'health' -NowMs ($zero + 102000 + 500 * $i)) }
    $ash += (Get-PantheonLiveAssassinRings -Activity $da -NowMs ($zero + 106000)).label
    Add-PantheonLiveLines -Live $duel -Lines @(($jobLine.ship -f 140, 'JS2MAshShipGameMode', 15)); $ash += & $ringOf 141
    Test-Cue 'EE.log live (2026-12-25): Scoria''s Angel''s last boss has a second bar for his last stage' { ($ash -join '; ') -eq 'Ash 100 its health; Ash 30 its health; Ash 0 phase 2: its last stage; 70%; Ash 0 defeated' -and $da.bosses.Count -eq 1 -and $da.bosses[0].killedAt }

    # A crown given for a prisoner (the picker, then a checkpoint of kind 8), and the Hyena Pack's end.
    $crownLines = @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', '19.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Made Up (Neptune)', $go.Replace('EXTERMINATION', 'ASSASSINATION'), '23.000 Sys [Info]: /Lotus/Levels/Proc/Corpus/CorpusMadeUp/MadeUpTile.lp(4294967295) finished loading resources, connect mode=0', ($in -f 24),
        '40.000 Script [Info]: Cinematic /Layer1/LotusCinematic0 Start, 1 scene(s), first: /Lotus/Animations/Cinematics/BossIntro/HyenaIntro01_cin.fbx', '52.000 Script [Info]: DoubleFeatureBoss.lua: VIPs killed',
        '60.000 Script [Info]: GreedTokenSelect.lua: DBG: HudVis 1', '61.500 Sys [Info]: CommitInventoryCheckpointToDB(8, 1, 0)', '61.501 Script [Info]: GreedTokenSelect.lua: DBG: HudVis 0', '90.000 Script [Info]: EndOfMatch.lua: Mission Succeeded')
    $live = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $live -Lines $crownLines
    $crown = @($live.events | Where-Object { $_.text -match 'Hyena|crown' } | ForEach-Object { $_.text })
    foreach ($t in ($crownLines -join "`r`n"), (Get-PantheonEeEvidence -Text ($crownLines -join "`r`n"))) { $r = ConvertFrom-PantheonEeLog -Text $t; $crown += "$(@($r.activities | Where-Object { $_.kind -eq 'mission' })[0]['prisonersFreed']) $(@($r.checkpoints).Count)" }
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ($crown -join '; ') }
    Test-Cue 'EE.log (2026-12-25): a crown given for a prisoner is told and counted for its mission, and is no floor of the Descendia; the Hyena Pack is named and beaten' {
        ($crown -join '; ') -eq 'The Hyena Pack: the fight begins; The Hyena Pack: beaten; A crown was given, most likely for a prisoner: freed, with standing; 1 0; 1 0'
    }

    # (Parser 27) A made-up mission left after the menu's progress screen wrote a success the game never saved; the one before
    # it was saved. A Railjack mission's save of kind 6 is no floor. A dead target's call, and a mission won, end a boss.
    $leave = @($head, '10.000 Sys [Info]: Logged in MadeUpTenno')
    foreach ($q in @(20, 'EXTERMINATION'), @(200, 'RAILJACK')) {
        $leave += "$($q[0]).000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Made Up (Neptune)", $go.Replace('EXTERMINATION', $q[1]).Replace('20.', "$($q[0])."), "$($q[0] + 3).000 Sys [Info]: /Lotus/Levels/Proc/Corpus/CorpusMadeUp/MadeUpTile.lp(4294967295) finished loading resources, connect mode=0", ($in -f ($q[0] + 4)), "$($q[0] + 50).000 Script [Info]: EndOfMatch.lua: Mission Succeeded"
        if ($q[0] -eq 20) { $leave += '71.000 Script [Info]: EndOfMatch.lua: DbUpdateComplete', '90.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip.lp(4294967295) finished loading resources, connect mode=0' }
        else { $leave += '255.000 Sys [Info]: CommitInventoryCheckpointToDB(6, 0, 0)', '300.000 Script [Info]: TopMenu.lua: Abort: (1)' }
    }
    $left = @(foreach ($t in ($leave -join "`r`n"), (Get-PantheonEeEvidence -Text ($leave -join "`r`n"))) { $r = ConvertFrom-PantheonEeLog -Text $t; "$(@($r.missions | ForEach-Object { $_.outcome }) -join ',') $(@($r.checkpoints).Count)" })
    foreach ($end in '80.000 Script [Info]: MadeUp.lua: ObjectiveCompleteAssassinateTransmission', "80.000 Script [Info]: EndOfMatch.lua: Mission Succeeded`n80.500 Sys [Info]: CommitInventoryChangesToDB") {
        $live = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $live -Lines (@($crownLines[0..6]) + ($end -split "`n"))
        $left += "$($live.activity['assassinBoss']['done'])"
    }
    # Void Armageddon by the read by colour (no words seen before its numbers), and with the relic's line missing.
    $red = { param([int]$V, [int]$X, [int]$Y) @{ kind = 'number'; value = $V; x = $X; y = $Y; after = $false; hue = 'red' } }
    foreach ($tk in @((& $red 25000 235 152), (& $red 16580 294 192), (& $red 29041 278 230)), @((& $red 16580 294 192), (& $red 29041 278 230)), @((& $red 25000 235 152), (& $red 29041 278 230))) {
        $v = ConvertTo-PantheonPanelValues -Mode 'armageddon' -Tokens $tk; $left += (@($v.Keys | ForEach-Object { "$_ $($v[$_].value)" }) -join ' ')
    }
    # Percentages by their place and colour: Alchemy's elements and conversion, an opponent's share alone, a speck above life
    # support, and one before the Netracell's alert line is there.
    $pc = { param([int]$V, [int]$X, [int]$Y, [string]$Hue = '') @{ kind = 'percent'; value = $V; x = $X; y = $Y; after = $false; hue = $Hue } }
    foreach ($c in @('alchemy', @((& $pc 39 59 211), (& $pc 59 260 220))), @('alchemy', @(, (& $pc 84 114 207))), @('interception', @((& $pc 52 280 215), (& $pc 3 290 262 'red'))), @('interception', @(, (& $pc 3 290 262 'red'))), @('survival', @((& $pc 4 90 70), (& $pc 47 114 145))), @('netracell', @(, (& $pc 4 299 76))), @('netracell', @(, (& $pc 40 196 252)))) {
        $v = ConvertTo-PantheonPanelValues -Mode $c[0] -Tokens $c[1]; $left += (@($v.Keys | ForEach-Object { "$_ $($v[$_].value)" }) -join ' ')
    }
    # In a row: a digit misread again and again does not take the place of a number seen as often, a health under fire is
    # followed, and a number accepted wrongly goes back.
    $follow = { param([int[]]$Seen)
        $l = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $l -Lines @($head, $go, ($in -f 24)); $l.activity.objective.mode = 'armageddon'; $i = 0
        $said = foreach ($s in $Seen) { Add-PantheonLivePanelSample -Live $l -At ($zero + 40000 + 2000 * $i++) -Tokens @((& $red 25000 235 152), (& $red $s 278 230)); $pv = $l.activity.objective.panel['exodamperB']; $(if ($pv) { $pv.value } else { '-' }) }
        $said -join ',' }
    $left += (& $follow 29400, 29400, 29400, 23400, 23400, 23400, 29400, 28112, 27050, 25933), (& $follow 23400, 23400, 29400, 29400, 29400, 29400), (& $follow 20000, 20000, 12345, 12345, 12345, 19950, 19800)
    $live = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $live -Lines @($head, $go, ($in -f 24), '70.000 Script [Info]: TauTwinsAssassination.lua: ModeState = 4 (ModeState)'); $left += [string]$live.activity['assassinBoss']['done']
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ($left -join '; ') }
    Test-Cue 'EE.log (2026-12-25): a mission left after an unsaved success is aborted, a Railjack save is no Descendia floor, a dead target or a won Assassination ends its boss, and Void Armageddon is read by its colours' {
        ($left -join '; ') -eq 'succeeded,aborted 0; succeeded,aborted 0; True; True; relic 25000 exodamperA 16580 exodamperB 29041; ; relic 25000 exodamperB 29041; elementLeft 39 elementRight 59; conversion 84; tenno 52 opponent 3; opponent 3; lifeSupport 47; ; alert 40; -,29400,29400,29400,29400,29400,29400,28112,27050,25933; -,23400,23400,23400,29400,29400; -,20000,20000,20000,12345,12345,19800; True'
    }

    # A Nightwave act finished: kept in the session with its time, from the log and from its kept lines alike; another
    # challenge is none. (The line itself has been seen for a faction's challenge; an act's is taken to read the same.)
    $actLines = @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', '40.000 Sys [Info]: LotusProfileData::NotifyWorldStateChallengeCompleted for challenge /Lotus/Types/Challenges/Seasons/Daily/SeasonDailyMadeUp',
        '41.000 Sys [Info]: LotusProfileData::NotifyWorldStateChallengeCompleted for faction upgrade challenge /Lotus/Types/Challenges/FactionUpgrades/MadeUpChallenge') -join "`r`n"
    $acts = @(foreach ($t in $actLines, (Get-PantheonEeEvidence -Text $actLines)) { $r = ConvertFrom-PantheonEeLog -Text $t; "$(@($r.acts).Count) $(@($r.acts)[0].key) $(@($r.acts)[0].at - $r.startedAt)" })
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ($acts -join '; ') }
    Test-Cue 'EE.log (2026-12-25): a finished Nightwave act is kept with its time; another challenge is not one' { ($acts -join '; ') -eq '1 SeasonDailyMadeUp 40000; 1 SeasonDailyMadeUp 40000' }

    # Railjack's count says it may be 30% off.
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines (@($head, $go.Replace('EXTERMINATION', 'RAILJACK'), ($in -f 24)) + @(1..100 | ForEach-Object { "$(30 + $_).000 AI [Info]: OnAgentCreated /Npc/MadeUpSteadyAgent$_ Live 0 Spawned $_ Ticking 2 Paused 0 IgnoredTicking 0 MonitoredTicking 0 AllyLive 0 AllyActive 0 NeutralActive 0" }))
    $rail = Get-PantheonLiveKillRate -Activity $live.activity -NowMs ($zero + 131000)
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "rail $($rail.kills) $($rail.margin)" }
    Test-Cue 'EE.log live (2026-12-25): a Railjack mission''s kill count says it may be 30% off' { $rail.kills -eq 100 -and $rail.margin -eq 30 }

    # Crossfire: the settings name two kinds of enemy, one Grineer and one Corpus, in either order.
    $spec = '    enemySpec=/Lotus/Types/Game/EnemySpecs/{0}'; $spec2 = '    extraEnemySpec=/Lotus/Types/Game/EnemySpecs/{0}'
    $cross = @(foreach ($pair in @('GrineerMadeUp', 'CorpusMadeUp'), @('CorpusMadeUp', 'GrineerMadeUp'), @('GrineerMadeUp', 'GrineerHeavyMadeUp'), @('GrineerMadeUp', $null)) {
        $live = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $live -Lines (@($head, $go, ($spec -f $pair[0])) + @(if ($pair[1]) { $spec2 -f $pair[1] }) + @($in -f 24))
        $v = (Get-PantheonLiveView -Live $live -NowMs ($zero + 90000)).activity
        "$($v.faction) $($v.crossfire) $(@($v.events | Where-Object { $_.text -like 'Crossfire*' }).Count)"
    })
    $crossLog = { param([string]$A, [string]$B) (ConvertFrom-PantheonEeLog -Text (@($head, '10.000 Sys [Info]: Logged in MadeUpTenno', '19.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Made Up (Mars)',
        '19.500 Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode1"} with MissionInfo:', 'info={', '    missionType=MT_EXTERMINATION', "    enemySpec=/Lotus/Types/Game/EnemySpecs/$A", "    extraEnemySpec=/Lotus/Types/Game/EnemySpecs/$B", '}', '', $go, '23.000 Sys [Info]: /Lotus/Levels/Proc/Grineer/GrineerGalleonDisruption/MadeUpTile.lp(4294967295) finished loading resources, connect mode=0', ($in -f 24), '300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded') -join "`r`n")).activities | Where-Object { $_.kind -eq 'mission' } | ForEach-Object { $_.faction } }
    $crossKept = @((& $crossLog 'GrineerMadeUp' 'CorpusMadeUp'), (& $crossLog 'GrineerMadeUp' 'GrineerHeavyMadeUp')) -join '; '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ($ash -join '; ') ($cross -join '; ') $crossKept }
    Test-Cue 'EE.log (2026-12-25): a Crossfire is told by its two kinds of enemy, live and in the kept record; two kinds of one faction are none' {
        ($cross -join '; ') -eq 'Grineer and Corpus True 1; Grineer and Corpus True 1; Grineer False 0; Grineer False 0' -and $crossKept -eq 'Grineer and Corpus; Grineer'
    }

    # An Exterminate's own count off the screen: taken only with the log's target (it can grow a little), never lower, and what the log's
    # count rises after it is added (lines written before the look, read after it, are not).
    $agentAt = '{0}.000 AI [Info]: OnAgentCreated /Npc/MadeUpSteadyAgent{1} Live {2} Spawned {1} Ticking 2 Paused 0 IgnoredTicking 0 MonitoredTicking 0 AllyLive 0 AllyActive 0 NeutralActive 0'
    $live = New-PantheonLiveState -Path 'none'; $sees = { param([int]$Sec, [int]$N, [int]$Of) Add-PantheonLivePanelSample -Live $live -At ($zero + 1000 * $Sec) -Tokens @(@{ kind = 'fraction'; value = $N; of = $Of; x = 120; y = 130; after = $false; hue = '' }) }
    $says = { param([int]$Sec) (Get-PantheonLiveKillRate -Activity $live.activity -NowMs ($zero + 1000 * $Sec)).text -replace ' \|.*', '' }
    Add-PantheonLiveLines -Live $live -Lines (@($head, $go, ($in -f 24), '25.000 Script [Info]: TriggerAlarm.lua: Exterminate: 60 enemies over 900m') + @(1..30 | ForEach-Object { $agentAt -f (30 + $_), $_, 5 }))
    $seen = @(($says.Invoke(61)[0] -replace '[^\x20-\x7e]\d+', ''))
    & $sees 62 21 50; & $sees 64 21 50; $seen += $live.activity.objective.Contains('killsSeen')
    & $sees 66 20 60; & $sees 68 22 60; $seen += & $says 69
    & $sees 70 2 60; & $sees 72 2 60; $seen += & $says 73
    Add-PantheonLiveLines -Live $live -Lines @(($agentAt -f 71, 40, 5)); & $sees 74 31 60; $seen += & $says 75
    & $sees 76 45 60; & $sees 78 62 62; Add-PantheonLiveLines -Live $live -Lines @(($agentAt -f 77, 63, 5)); $seen += & $says 79
    Add-PantheonLiveLines -Live $live -Lines @(($agentAt -f 90, 73, 5)); $seen += (& $says 91) -replace '[^\x20-\x7e]\d+', ''
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ($seen -join '; ') }
    Test-Cue 'EE.log live (2026-12-25): an Exterminate counts by the game''s own number on the screen, and only what is killed after its target by the log' {
        ($seen -join '; ') -eq 'Kills ~25  of 60; False; Kills 22 of 60; Kills 22 of 60; Kills 31 of 60; Kills 62, the 62 asked for done; Kills ~72 , the 62 asked for done'
    }

    # Mobile Defense's terminal: shields and health off its line, against the log's full health; the next terminal afresh.
    $live = New-PantheonLiveState -Path 'none'; $stage = "{0}.000 Script [Info]: MobileDefense.lua: Mobile Defense: Defense stage {1} of 2 started. Time: 60 Health: 13264.0"
    # (2026-12-26) Mirror Defense's glyph counter, whose total was read a digit off in two of 15 kept pictures: the total
    # known stands, also when the first look was the wrong one; a new total is taken once seen often enough.
    $live = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $live -Lines @($head, ($go -f 24))
    $live.activity.objective.mode = 'mirrordefense'
    $gSec = 100; $gGot = @(foreach ($f in @(10, 60), @(10, 50), @(10, 50), @(11, 50), @(11, 60), @(11, 60), @(11, 50), @(11, 80), @(11, 80), @(11, 80), @(11, 80), @(11, 80), @(11, 80)) {
        $gSec += 2; Add-PantheonLivePanelSample -Live $live -At ($zero + 1000 * $gSec) -Tokens @(@{ kind = 'fraction'; value = $f[0]; of = $f[1]; x = 120; y = 130; after = $false; hue = '' })
        $gv = $live.activity.objective.panel['glyphs']; $(if ($gv) { "$($gv.value)/$($gv.of)" } else { '-' })
    }) -join ' '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "glyph total: $gGot" }
    Test-Cue 'Panel reader (2026-12-26): a counter''s total read a digit off is not taken, a new total is' { $gGot -eq '- 10/60 10/50 10/50 11/50 11/50 11/50 11/50 11/50 11/50 11/80 11/80 11/80' }
    $line = { param([int]$Sec, [int]$S, [int]$H) Add-PantheonLivePanelSample -Live $live -At ($zero + 1000 * $Sec) -Tokens @(@{ kind = 'number'; value = $S; x = 78; y = 122; after = $false; hue = 'cyan' }, @{ kind = 'number'; value = $H; x = $(if ($S) { 140 } else { 95 }); y = 122; after = $false; hue = 'red' }) }
    Add-PantheonLiveLines -Live $live -Lines @($head, $go.Replace('EXTERMINATION', 'MOBILE_DEFENSE'), ($in -f 24), ($stage -f 40, 1))
    & $line 42 17736 13264; & $line 44 15100 13264; & $line 46 0 11000; & $line 48 0 10500; & $line 50 0 6400; & $line 52 0 6300; & $line 54 0 6300
    $guard = @(Get-PantheonLiveTargetHealth -Activity $live.activity | ForEach-Object { "$($_.name) $($_.unit) $($_.max): $(($_.points | ForEach-Object { $_.value }) -join ',')" })
    $guard += @($live.events | Where-Object { $_.kind -eq 'alert' } | ForEach-Object { $_.text })
    Add-PantheonLiveLines -Live $live -Lines @(($stage -f 120, 2)); & $line 122 17736 13264; & $line 124 17736 13264; $guard += "$($live.activity.objective.panel.target.value) of $($live.activity.objective.panelMax['target'])"
    $mirror = ConvertTo-PantheonPanelValues -Mode 'mirrordefense' -Tokens @(@{ kind = 'number'; value = 122643919; x = 78; y = 186; after = $false; hue = 'red' }, @{ kind = 'number'; value = 1226; x = 78; y = 186; after = $false; hue = '' }, @{ kind = 'number'; value = 43919; x = 130; y = 187; after = $false; hue = 'red' })
    $guard += [string]$mirror.target.value
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ($guard -join '; ') }
    Test-Cue 'EE.log live (2026-12-25): a Mobile Defense terminal''s shields and health are read and kept as they change, each terminal afresh; Mirror Defense takes the red number' {
        ($guard -join '; ') -eq 'Defense target health 13264: 13264,10500,6300; Defense target shields shield 15100: 15100,0; The defense target at 47%; 13264 of 13264; 43919'
    }
    # The kill counter: 60 of a type that nearly always counts, 20 of one that mostly dies by itself, 4 the host's
    # count leaves out; all but 4 gone.
    $agent = '{0}.000 AI [Info]: OnAgentCreated /Npc/{1}Agent{2} Live {3} Spawned {4}{5} Ticking 2 Paused 0 IgnoredTicking 0 MonitoredTicking 0 AllyLive 0 AllyActive 0 NeutralActive 0'
    $crowd = @(1..60 | ForEach-Object { $agent -f (30 + $_), 'MadeUpSteady', $_, 4, $_, '' }) + @(1..20 | ForEach-Object { $agent -f (100 + $_), 'MadeUpGhost', $_, 4, (60 + $_), '' }) + @(1..4 | ForEach-Object { $agent -f (130 + $_), 'MadeUpCrawler', $_, 4, 80, ' Ignored' })
    $count = { param($Shares)
        Set-PantheonLiveKillShares -Shares $Shares
        $l = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $l -Lines (@($head, $go, ($in -f 24)) + $crowd)
        $k = (Get-PantheonLiveView -Live $l -NowMs ($zero + 140000)).activity.kills; "$($k.kills) $($k.margin) $($k.exact)" }
    $none = @{ types = @{}; never = @{}; alias = @{} }
    $plain = & $count $none
    $known = & $count @{ types = @{ MadeUpSteady = @(400, 399); MadeUpRealGhost = @(100, 20); MadeUpCrawler = @(50, 50) }; never = @{}; alias = @{ MadeUpGhost = 'MadeUpRealGhost' } }
    $pet = & $count @{ types = @{}; never = @{ MadeUpCrawler = $true }; alias = @{} }
    Set-PantheonLiveKillShares -Shares $none
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "plain $plain | known $known | pet $pet" }
    Test-Cue 'EE.log live (2026-12-25): the kill count leaves out what dies by itself and holds what "Spawned" misses, by what the game counted before, and says how far it may be off' {
        $plain -eq '78 9 False' -and $known -eq '65 5 False' -and $pet -eq '76 9 False'
    }
    Import-Module (Join-Path (Split-Path $PSScriptRoot) 'helper/Pantheon.KillCheck.psm1') -Force
    $set = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'kills') }; $key = '0' * 64
    $dir = Join-Path (Join-Path $set.DataRoot 'accounts') $key
    [void](New-Item -ItemType Directory -Path $dir -Force)
    $row = { param($id, $end, $squad, $outcome, $made) [ordered]@{ id = $id; startedAt = $end - 300000; endedAt = $end; outcome = $outcome; squadMax = $squad; enemies = $made } | ConvertTo-Json -Compress -Depth 4 }
    $prof = { param($at, $done, $kills) $rows = @(foreach ($k in $kills.Keys) { [ordered]@{ type = "/Lotus/Types/Enemies/MadeUp/$k"; kills = $kills[$k] } }); Add-PantheonKillCheckReading -Settings $set -Key $key -NowMs $at -Lists ([ordered]@{ enemies = $rows }) -Stats ([ordered]@{ MissionsCompleted = $done }) }
    $h = 3600000
    & $prof (1 * $h) 10 @{ SteadyAvatar = 100; SteadyAvatarLeader = 5; GhostAvatar = 7 }
    & $prof (3 * $h) 12 @{ SteadyAvatar = 148; SteadyAvatarLeader = 7; GhostAvatar = 11 }
    & $prof (5 * $h) 13 @{ SteadyAvatar = 160; SteadyAvatarLeader = 7; GhostAvatar = 11; OtherAvatar = 3 }
    & $prof (7 * $h) 14 @{ SteadyAvatar = 170; SteadyAvatarLeader = 7; GhostAvatar = 11; OtherAvatar = 3 }
    $early = @((Resolve-PantheonKillCheck -Settings $set -Key $key).games.Keys).Count
    [IO.File]::WriteAllLines((Join-Path $dir 'missions.jsonl'), [string[]]@((& $row 'a' (2 * $h) 1 'succeeded' @{ Steady = 30; Ghost = 20 }), (& $row 'b' (2.5 * $h) 1 'succeeded' @{ SteadyAgentNoCover = 20 }),
        (& $row 'c' (4 * $h) 4 'succeeded' @{ Steady = 40; Ghost = 4 }), (& $row 'd' (5 * $h + 60000) 1 'succeeded' @{ Steady = 10 })))
    $check = Resolve-PantheonKillCheck -Settings $set -Key $key
    $matched = (@($check.games.Keys | Sort-Object | ForEach-Object { $g = $check.games[$_]; "$_ $($g.kills) $($g.exact) $($g.own)" }) -join '; ') + ' | ' + (@($check.shares.Keys | Sort-Object | ForEach-Object { "$_ $($check.shares[$_] -join '/')" }) -join '; ') + " | $(@($check.open).Count) open"
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "$early $matched" }
    Test-Cue 'Kill check (2026-12-25): the profile''s growth is matched to its missions, exact for one alone, shared out for more, your own in a squad; only solo ones teach; one that ends as the profile is read goes where the game''s count of missions has it' {
        $early -eq 0 -and $matched -eq 'a 34 False False; b 20 False False; c 15 True True; d 10 True False | Ghost 20/4; Steady 60/60 | 0 open' -and (Get-PantheonKillShares -Settings $set).types['Ghost'][1] -eq 4 -and (Get-PantheonKillShares -Settings $set).types['GhoulExpired'][0] -eq 23
    }
    Test-Cue 'Kill check (2026-12-25): the log''s and the profile''s names for an enemy come to one' {
        (@('RifleLancerAgentNoCover', '/Lotus/Types/Enemies/A/RifleLancerAvatarLeader', '/L/E/HeavyFemaleGrineerAvatarDesert', 'MinigunBombard', 'FortressGrineerFemale' | ForEach-Object { ConvertTo-PantheonKillType -Name $_ }) -join ' ') -eq 'RifleLancer RifleLancer HeavyFemaleGrineer HeavyFemaleGrineer FortressFemaleGrineer'
    }
    $load = '{0}.000 Sys [Info]: Client finished loading /Lotus/Levels/Proc/{1}/MADEUP.lp. Sending CMSG_LOAD_COMPLETE to server.'
    $live = New-PantheonLiveState -Path 'none'
    $seen = @(foreach ($part in @(@($head, $go), @(($load -f 22, 'MadeUpSet/MadeUpSpy')), @(($load -f 90, 'OtherSet_2/MadeUpBoss')), @(($load -f 200, 'PlayerShip/MadeUpShip')))) {
        Add-PantheonLiveLines -Live $live -Lines $part; '[' + (Get-PantheonLiveView -Live $live -NowMs ($zero + 210000)).activity.tileset + ']' })
    Test-Cue 'EE.log live (2026-12-25): a mission carries the tileset of its newest level, none before one is loaded, and never the ship''s' { ($seen -join '') -eq '[][MadeUpSet][OtherSet_2][OtherSet_2]' }
    $jump = '{0}.000 Script [Info]: TeleportAndFade.lua: TeleportAndFade: 16 {1} -> Vector({2})'
    $gone = '{0}.000 Sys [Info]: Removing streamed layer: /Lotus/Levels/{1}'
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go, ($in -f 24), ($who -f 25, 7, 'MadeUpTenno'), ($who -f 25, 8, 'OtherTenno'),
        '60.000 Phys [Warning]: made-up objects made while playing:', '    TeleportToElevatorScriptTrigger', ($jump -f 70, 'TennoAvatar8', '1, 1, 1'), ($jump -f 71, 'HealthIncrease', '2, 2, 2'), ($jump -f 72, 'TennoAvatar7', '-40, -0.96876, -21.75'),
        ($gone -f 80, 'MadeUpSet/HubElevatorSpawn/Scope'), ($gone -f 80, 'MadeUpSet/HubElevatorSpawn/Scope'), ($gone -f 80, 'MadeUpSet/TileTwo/Scope'))
    $view = (Get-PantheonLiveView -Live $live -NowMs ($zero + 90000)).activity
    Test-Cue 'EE.log live (2026-12-25): a teleport beacon is told by when it came, and the player''s own jump by time and place, never a squad mate''s or a pickup''s' {
        $view.beaconAt -eq $zero + 60000 -and @($view.jumps).Count -eq 1 -and $view.jumps[0].at -eq $zero + 72000 -and ($view.jumps[0].pos -join ',') -eq '-40,-0.97,-21.75'
    }
    Test-Cue 'EE.log live (2026-12-25): the tiles a level lets go of are kept by name, each once' { ($view.tileNames -join ',') -eq 'HubElevatorSpawn,TileTwo' }
    $down = '{0}.000 Game [Info]: {1} was downed by 900 / 400 damage from a level 60 Made Up Lancer'
    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go.Replace('EXTERMINATION', 'ARTIFACT'), ($load -f 22, 'ZarimanMade/MadeUp'), ($in -f 24), ($who -f 25, 7, 'MadeUpTenno'), ($who -f 25, 8, 'OtherTenno'),
        '50.000 Script [Info]: Disruption: Demolyst reached conduit B', '51.000 Script [Info]: Disruption: Demolyst reached conduit B', ($down -f 60, 'OtherTenno'), ($down -f 61, 'MadeUpTenno'), ($jump -f 72, 'TennoAvatar7', '-40, 1, 2'), ($exo -f 80, 'CLIENT: Past while for corrupt. Pillar', '1, 2, 3'))
    $act = (Get-PantheonLiveView -Live $live -NowMs ($zero + 90000)).activity
    $txt = (@($act.events | ForEach-Object { "$(($_.at - $zero) / 1000) $($_.kind) $($_.text)$(if ($_.Contains('pos')) { ' @' + ($_.pos -join ',') })" }) -join '; ')
    if ($env:PANTHEON_CUES_SHOW) { Write-Output $txt }
    Test-Cue 'EE.log live (2026-12-25): a mission''s events for the map: by time, repeats joined, with a place when the log has one, and no squad member named' {
        $txt -eq '50 boss A Demolyst reached conduit B; 60 down A squad mate was downed by level 60 Made Up Lancer; 61 down You were downed by level 60 Made Up Lancer; 72 beacon You took the teleport beacon @-40,1,2; 80 objective An exolizer turned corrupt @1,2,3'
    }
    Add-PantheonLiveLines -Live $live -Lines @('95.000 Script [Info]: SurvivalMission.lua: Survival: Spawned SecurityCredentialsPickup at pos: Vector(4, 5.5, -6) Created by Capsule ID3')
    $cap = @((Get-PantheonLiveView -Live $live -NowMs ($zero + 96000)).activity.events)[-1]
    Test-Cue 'EE.log live (2026-12-25): a bypass key dropped at a life support capsule is on the map''s list once, with its place' { $cap.kind -eq 'pickup' -and ($cap.pos -join ',') -eq '4,5.5,-6' -and $cap.text -eq 'Bypass key dropped (1)' }
    & (Get-Module Pantheon.Live) { param($l, $z) 1..150 | ForEach-Object { Add-PantheonLiveMapEvent -Live $l -At ($z + 100000 + 1000 * $_) -Kind 'wave' -Text "Round $_" }; 1..100 | ForEach-Object { Add-PantheonLiveMapEvent -Live $l -At ($z + 300000 + $_) -Kind 'other' -Text "Made up $_" } } $live $zero
    Test-Cue 'EE.log live (2026-12-25): a full list of map events keeps 200, and lets the lesser kinds go first' {
        $e = @((Get-PantheonLiveView -Live $live -NowMs ($zero + 400000)).activity.events)
        $e.Count -eq 200 -and @($e | Where-Object { $_.kind -eq 'wave' }).Count -eq 150 -and $e[0].text -eq 'A Demolyst reached conduit B' -and $e[199].text -eq 'Made up 100'
    }
    $clock = @(& (Get-Module Pantheon.Live) {
        param($l, $z)
        $line = { param($t) [string[]]@("$t.000 Sys [Info]: Made up", '    a line that goes on') }
        "$(Get-PantheonLiveClockOff -Live $l)"
        foreach ($x in @(100, 9000), @(110, 2400), @(120, 640), @(130, 5000), @(140, 910)) { Update-PantheonLiveClock -Live $l -Lines (& $line $x[0]) -ReadMs ($z + 1000 * $x[0] + $x[1]); "$(Get-PantheonLiveClockOff -Live $l)" }
    } $live $zero)
    Test-Cue 'EE.log live (2026-12-25): how early the log''s clock runs is the least time seen between a line and its reading' { ($clock -join ',') -eq ',,,640,640,640' }
    # --- Second Chance, Defense's waves, Disruption's effects, the Void Angel, alarms and boarders (made-up lines) ---
    $cue = {
        param([string]$Type, [string[]]$More, [int]$Now)
        $l = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $l -Lines (@($head, '10.000 Sys [Info]: Logged in MadeUpTenno', $go.Replace('EXTERMINATION', $Type), ($in -f 24), ($who -f 25, 7, 'MadeUpTenno'), ($who -f 25, 8, 'OtherTenno')) + $More)
        $v = Get-PantheonLiveView -Live $l -NowMs ($zero + 1000 * $Now)
        # (Windows PowerShell 5.1 doesn't sort dictionaries by a key's name, PowerShell 7 does: the key is read in a block)
        return @{ a = $v.activity; text = (@($v.events | Where-Object { $_.at -ge $zero + 40000 } | Sort-Object { [long]$_.id } | ForEach-Object { "$(($_.at - $zero) / 1000) $($_.text)" }) -join '; ') }
    }
    $meter = '{0}.000 Script [Info]: FocusSecondChanceMeter.lua: {1}'
    $r = & $cue 'EXTERMINATION' @(($down -f 60, 'OtherTenno'), ($meter -f 61, 'time until drain: 13'), ($down -f 62, 'MadeUpTenno'), ($meter -f 63, 'time until drain: 11'), '70.000 Sys [Info]: Revive completed on TennoAvatar8', ($meter -f 74, 'Player went back into bleedout after failing Second Chance!')) 80
    if ($env:PANTHEON_CUES_SHOW) { Write-Output $r.text }
    Test-Cue 'EE.log live (2026-12-25): a Second Chance clock is the player''s who went down just before, and running out is told of the one still down' {
        $r.text -cmatch '61 OtherTenno has about 13 s of Second Chance' -and $r.text -cmatch '63 You have about 11 s of Second Chance' -and $r.text -cmatch '74 Your Second Chance ran out: bleeding out' -and
            ($r.a.downs | ForEach-Object { "$($_.chance.seconds) $(if ($_.chance.failedAt) { 'out' } else { 'in' })" }) -join ',' -eq '13 in,11 out' -and -not @($r.a.events | Where-Object { $_.text -match 'OtherTenno' }).Count
    }
    $r = & $cue 'EXTERMINATION' @(($meter -f 61, 'time until drain: 13'), ($meter -f 74, 'Player went back into bleedout after failing Second Chance!')) 80
    Test-Cue 'EE.log live (2026-12-25): a Second Chance clock with nobody down is told of nobody' { $r.text -eq '' }
    $wave = '{0}.000 Script [Info]: WaveDefend.lua: {1}'
    $waves = @(($wave -f 60, 'Starting wave 1, spawning a total of 20 tier-1 enemies (9 simultaneous, 7% chance of eximus)'), ($wave -f 60, '99defense - Scripted boss spawn requested in wave 1'), ($wave -f 80, 'SpawnLoopDone (2)'), ($wave -f 85, 'WaveDefend: num enemies left 4'))
    $during = & $cue 'DEFENSE' $waves 86; $rest = & $cue 'DEFENSE' ($waves + ($wave -f 90, '_SleepBetweenWaves(6)')) 91
    $next = & $cue 'DEFENSE' ($waves + ($wave -f 90, '_SleepBetweenWaves(6)') + ($wave -f 96, 'Starting wave 2, spawning a total of 30 tier-1 enemies (9 simultaneous, 7% chance of eximus)')) 97
    if ($env:PANTHEON_CUES_SHOW) { Write-Output $next.text }
    Test-Cue 'EE.log live (2026-12-25): Defense tells when all of a wave are out, when it is over and when the next starts, and counts its every enemy killed' {
        $during.a.objective.waveAllOut -and $during.a.objective.waveLeft -eq 4 -and $null -eq $during.a.objective.nextWaveAt -and
            $rest.a.objective.waveLeft -eq 0 -and $rest.a.objective.nextWaveAt -eq $zero + 96000 -and $rest.a.kills.kills -eq 20 -and
            -not $next.a.objective.waveAllOut -and $null -eq $next.a.objective.nextWaveAt -and $next.a.kills.kills -eq 20 -and
            $next.text -cmatch '60 A boss drops in with wave 1; 90 Wave 1 done: the next in 6 s; 96 Wave 2:'
    }
    # A wave still arriving: the enemies made less those alive (allies left out, the one just made put in). The announced
    # 20 is not reached: 18 are made, so 18 are the wave's.
    $made = '{0}.000 AI [Info]: OnAgentCreated /Npc/MadeUpLancer{1} Live {2} Spawned {3} Ticking 2 Paused 0 IgnoredTicking 0 MonitoredTicking 0 AllyLive 1 AllyActive 1 NeutralActive 0'
    $spawn = '{0}.001 Script [Info]: WaveDefend.lua: Spawned a /Npc/MadeUpLancer1 @ Vector(1, 2, 3), spawn point: /Layer1/MadeUp @ Vector(1, 2, 3), total spawned in current wave: {1}'
    $flow = @(($wave -f 60, 'Starting wave 1, spawning a total of 20 tier-1 enemies (9 simultaneous, 0% chance of eximus)'), ($made -f 61, 1, 1, 0), ($spawn -f 61, 1), ($made -f 70, 2, 9, 15), ($spawn -f 70, 16), ($made -f 75, 3, 8, 17), ($spawn -f 75, 18), ($wave -f 76, 'SpawnLoopDone (2)'),
        ($wave -f 80, 'WaveDefend: num enemies left 6'), ($wave -f 90, '_SleepBetweenWaves(6)'), ($wave -f 96, 'Starting wave 2, spawning a total of 30 tier-1 enemies (9 simultaneous, 0% chance of eximus)'), ($made -f 97, 4, 1, 18), ($spawn -f 97, 1), ($made -f 110, 5, 9, 33), ($spawn -f 110, 16))
    $steps = @(foreach ($k in 3, 5, 8, 9, 10, 13, 15) {
        $l = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $l -Lines (@($head, $go.Replace('EXTERMINATION', 'DEFENSE'), ($in -f 24)) + $flow[0..($k - 1)])
        ((Get-PantheonLiveKillOverlay -Activity $l.activity -NowMs ($zero + 200000)).text -split "`n" | Select-Object -First 2 | ForEach-Object { $_ -replace ' enemies.*' -replace ' killed' }) -join '/' })
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ('waves: ' + ($steps -join '; ') + ' all ' + (& (Get-Module Pantheon.Live) { param($x) (Get-PantheonLiveKillCount -Activity $x).kills } $l.activity)) }
    Test-Cue 'EE.log live (2026-12-25): Defense''s kills rise while a wave is still arriving, marked as about, until the game''s own count comes; a wave has the enemies made, not the more it announced' {
        ($steps -join '; ') -eq '20/0; 20/~7; 18/~10; 18/12; 18/18; 30/0; 30/~7' -and (& (Get-Module Pantheon.Live) { param($x) (Get-PantheonLiveKillCount -Activity $x).kills } $l.activity) -eq 25
    }
    $ds = '{0}.000 Script [Info]: SentientArtifactMission.lua: Disruption: {1}'
    $round = @(($ds -f 60, 'State change: ARTIFACT_ROUND'), ($ds -f 60, 'Randomized debuff for area 1: 4'), ($ds -f 60, 'Randomized buff for area 2: 33'), ($ds -f 60, 'Randomized debuff for area 3: 9'), ($ds -f 60, 'Randomized debuff for area 4: 15'),
        ($ds -f 90, 'Starting defense for artifact 1'), ($ds -f 99, 'Completed defense for artifact 1'), ($ds -f 110, 'Starting defense for artifact 2'))
    $first = & $cue 'ARTIFACT' $round[0..6] 100; $r = & $cue 'ARTIFACT' $round 111; $again = & $cue 'ARTIFACT' ($round + ($ds -f 120, 'State change: ARTIFACT_ROUND')) 121
    Test-Cue 'EE.log live (2026-12-25): a Disruption conduit''s effect is told good or bad as it opens, each round anew, never by a number the player can''t see' {
        -not $first.a.objective.detail.goodOpened -and $r.a.objective.detail.goodOpened -and $r.a.objective.detail.effect -eq 'good' -and $null -eq $again.a.objective.detail.good -and
            $r.text -eq '60 Round 1 started; 90 Conduit started with a bad effect: a Demolyst is coming; 99 Conduit done (1 this round); 110 Conduit started with a good effect: a Demolyst is coming'
    }
    $angel = '{0}.000 Script [Info]: ZarimanHandleVoidAngelSpawns.lua: ANGL {1}'
    $r = & $cue 'EXTERMINATION' @(($angel -f 60, 'Enabling Angel Avatar'), ($angel -f 70, 'CheckDarkKuvaEximusSpawn Phase change Start'), ($angel -f 70, 'CheckDarkKuvaEximusSpawn Phase change PreDeath complete'), ($angel -f 77, 'CheckDarkKuvaEximusSpawn Phase change Recovered'), ($angel -f 90, 'Opt-In Void Angel Killed!')) 91
    Test-Cue 'EE.log live (2026-12-25): the Void Angel''s change of phase is told with its end' { $r.text -eq '60 Void Angel spawned; 70 Void Angel changes phase; 77 Void Angel is back; 90 Void Angel killed' -and $null -eq $r.a.bosses[0].phaseAt }
    $panic = '{0}.000 Script [Info]: PanicButton.lua: Alarm System: {1}'
    $r = & $cue 'EXTERMINATION' @(($panic -f 60, 'Panic button activated'), ($panic -f 60, 'Mirage trap triggered'), ($panic -f 70, 'Triggering panic events, current status = 0, new status = 1'), ($panic -f 75, 'Triggering panic events, current status = 1, new status = 2'),
        ($panic -f 80, 'Triggering panic events, current status = 2, new status = 0'), '90.000 Script [Info]: RailjackBordingParty.lua: Boarding Party Squad Spawned @MadeUp0', '91.000 Script [Info]: RailjackBordingParty.lua: Boarding Party Squad Spawned @MadeUp0') 92
    Test-Cue 'EE.log live (2026-12-25): alarm, lockdown and their end are told, a trapped panel is not, and boarders once a boarding' { $r.text -eq '70 Alarm raised; 75 Lockdown; 80 Alarm switched off; 90 Boarders are on your ship' }
    # --- The boss bar in a short fight, and the pictures a development build keeps of its place ---
    $archon = {
        param([string]$Name, $Reads)
        $l = New-PantheonLiveState -Path 'none'; $arch = '{0}.000 Script [Info]: NarmerSortieArchonMission.lua: {1}'
        Add-PantheonLiveLines -Live $l -Lines @($head, $go.Replace('EXTERMINATION', 'ASSASSINATION'), ($in -f 24), ($arch -f 40, 'Beginning Boss Fight Phase 1'), ('40.000 AI [Info]: OnAgentCreated /Npc/Archon' + $Name + 'Agent1 Live 1'),
            ($arch -f 46, 'Playing Archon Struggle Cinematic'), ($arch -f 90, 'Beginning Boss Fight Phase 2'))
        $n = 0; $out = @(foreach ($x in $Reads) { [void](Update-PantheonLiveBossBar -Activity $l.activity -Fill $x -Colour 'health' -NowMs ($zero + 91000 + 570 * $n++)); if ($l.activity['bossBar']) { [int](100 * $l.activity['bossBar'].fill) } else { '-' } })
        return @{ a = $l.activity; said = ($out -join ',') }
    }
    $fast = & $archon 'Boreal' @(0.98, 0.9, 0.81, 0.7, 0.62, 0.5, 0.38, 0.3); $odd = & $archon 'Boreal' @(0.9, 0.9, 0.9, 0.9, 0.3, 0.6, 0.3, 0.9, 0.9); $up = & $archon 'Boreal' @(0.5, 0.5, 0.5, 0.5, 0.8, 0.8, 0.8, 0.8, 0.8)
    $amar = & $archon 'Amar' @(0.5, 0.5, 0.5, 0.5, 0.8, 0.8, 0.8, 0.8, 0.8)
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ($fast.said, $odd.said, $up.said, $amar.said -join '; ') }
    Test-Cue 'Boss bar (2026-12-25): a bar that never stands still is followed as it falls and kept for the mission''s record; stray reads don''t move it; only Archon Amar''s goes up again' {
        $fast.said -eq '-,-,98,90,81,70,62,50' -and @(Get-PantheonLiveTargetHealth -Activity $fast.a)[0].points.Count -eq 6 -and $odd.said -eq '-,-,90,90,90,90,90,90,90' -and $up.said -eq '-,-,50,50,50,50,50,50,50' -and $amar.said -eq '-,-,50,50,50,50,50,80,80'
    }
    $cine = $fast.a; $cine['cinemaOn'] = $true; [void](Update-PantheonLiveBossBar -Activity $cine -Fill 0.9 -Colour 'health' -NowMs ($zero + 200000)); $cine['cinemaOn'] = $false
    [void](Update-PantheonLiveBossBar -Activity $cine -Fill 0.2 -Colour 'health' -NowMs ($zero + 201000)); $held = $cine['bossBarReads'].list.Count
    [void](Update-PantheonLiveBossBar -Activity $cine -Fill 0.2 -Colour 'health' -NowMs ($zero + 260000))
    Test-Cue 'Boss bar (2026-12-25): reads are skipped just after a cutscene, not in a fight a minute later' { $held -eq 0 -and $cine['bossBarReads'].list.Count -eq 1 }
    $keep = New-PantheonPanelKeep -Root $panelDir; $bossAct = @{ kind = 'mission'; state = 'playing'; missionType = 'MT_ASSASSINATION'; startedAt = 7; assassinBoss = @{ name = 'Archon Amar'; stage = 1; away = $false } }
    $due = @((Test-PantheonBossKeepDue -Keep $keep -Activity $bossAct -NowMs $now)); $keep.barAt = $now; $due += (Test-PantheonBossKeepDue -Keep $keep -Activity $bossAct -NowMs ($now + 500)); $due += (Test-PantheonBossKeepDue -Keep $keep -Activity $bossAct -NowMs ($now + 1000))
    $bossAct.assassinBoss.away = $true; $due += (Test-PantheonBossKeepDue -Keep $keep -Activity $bossAct -NowMs ($now + 5000)); $bossAct.assassinBoss.away = $false; $keep.bars = 90; $due += (Test-PantheonBossKeepDue -Keep $keep -Activity $bossAct -NowMs ($now + 9000)); $kept = $true
    if ($PSVersionTable.PSEdition -ne 'Core') {   # (a real picture: Windows only)
        $pic = New-Object System.Drawing.Bitmap 2560, 1080
        $file = Save-PantheonBossLook -Keep $keep -Bitmap $pic -Bar @{ Found = $false; Fill = -1; Colour = $null; Shield = -1 } -Activity $bossAct -NowMs $now; $pic.Dispose()
        $cut = New-Object System.Drawing.Bitmap $file; $size = "$($cut.Width)x$($cut.Height)"; $cut.Dispose()
        $bossLine = [IO.File]::ReadAllLines((Join-Path $panelDir 'looks.jsonl'))[0] | ConvertFrom-Json
        $kept = $size -eq '720x80' -and $bossLine.left -eq 920 -and $bossLine.mode -eq 'boss' -and -not $bossLine.bar.found -and $bossLine.bar.name -eq 'Archon Amar'
    } else { [void][IO.Directory]::CreateDirectory($panelDir); [IO.File]::WriteAllText((Join-Path $panelDir "$($now)b.png"), 'x') }
    $all = Clear-PantheonPanelKeep -Root $panelDir
    Test-Cue 'Panel pictures (2026-12-25, development build): the boss bar''s place is kept once a second while the boss is up, found or not, 90 a mission' { ($due -join ',') -eq 'True,False,True,False,False' -and $kept -and $all -eq 1 }
    # --- A Hollvania Exterminate's supply crate, its steps as written on the owner's run of 2026-12-25 ---
    $esc = '{0}.000 Script [Info]: EscalationExtermination.lua: {1}'
    $crl = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $crl -Lines @($head, $go, ($in -f 24), ($esc -f 25, 'ModeState = 1 (EscalationState)'), ($esc -f 130, 'ModeState = 2 (EscalationState)'), ($esc -f 130, 'Escalation: Attempt to Spawn Crate'),
        ($esc -f 176, 'Picked up: SupplyCrateKeyPickup'), ($esc -f 196, 'Picked up: SupplyCrateKeyPickup'), ($esc -f 201, 'ModeState = 3 (EscalationState)'), ($esc -f 201, 'Sabotage Cache: Gave cache reward tier 0'),
        '567.000 Script [Info]: ActivateAPCEncounter.lua: Activating Encounter', '630.000 Script [Info]: TRANSMISSION: Sending /Lotus/Sounds/Dialog/1999/ScaldraExterminate/DExtermComplete0310Aoi to Tenno', '630.000 Script [Info]: TRANSMISSION: Sending /Lotus/Sounds/Dialog/1999/ScaldraExterminate/DExtermComplete0310Aoi to Tenno')
    $v = Get-PantheonLiveView -Live $crl -NowMs ($zero + 631000); $crSaid = (@($v.events | Where-Object { $_.text -match '^(Supply crate|A Scaldra vehicle|All enemies)' } | Sort-Object { $_.id } | ForEach-Object { $_.text }) -join '; ')
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "crate: $crSaid" }
    Test-Cue 'EE.log live (2026-12-25): an Exterminate''s supply crate is told step by step: its keys, and when it is opened; a Scaldra vehicle and the last kill are told too' {
        $crSaid -eq 'Supply crate: 2 minutes to collect its keys and open it; Supply crate: key 1 picked up; Supply crate: key 2 picked up; Supply crate opened; A Scaldra vehicle brings troops; All enemies killed: go to extraction' -and ($v.activity.objective.detail.crateDoneAt - $v.activity.objective.detail.crateAt) -eq 71000
    }
    # (2026-12-27) A mission's end: those still alive are half counted, but not in a Survival, which the player leaves.
    $keSaid = @(foreach ($mode in 'extermination', 'survival') { & (Get-Module Pantheon.Live) { param($md, $t) $a = New-PantheonLiveActivity -Kind 'mission' -Name 'Made Up' -At $t; $a.objective.mode = $md
        Add-PantheonLivePopulation -Activity $a -At ($t + 1000) -LiveCount 60 -Spawned 160 -Allies 0; $a.endedAt = $t + 60000; $r = Get-PantheonLiveKillRate -Activity $a -NowMs ($t + 60000); "$($r.kills)" } $mode $zero }) -join ' '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "kills at the end: $keSaid" }
    Test-Cue 'EE.log live (2026-12-27): at a mission''s end half of those alive are counted as killed, none of them in a Survival' { $keSaid -eq '130 100' }
    # --- (2026-12-27) An elite squad, a dropship, a safe and the last kill in another faction's Exterminate, made up but for the lines' form ---
    $crl = New-PantheonLiveState -Path 'none'; $exm = '{0}.000 Script [Info]: ExterminateMissionFlowManager.lua: SpawnEliteEnemy {1}: /Npc/{2}Agent7 Spawned!'
    Add-PantheonLiveLines -Live $crl -Lines @($head, $go, ($in -f 24), '25.000 Script [Info]: LockedSafe.lua: Key spawn: /Layer1/Layer2/SafeDepositKeyWaypoint3', ($exm -f 80, 'Leader', 'HMTauDaxMountedKnockbackCommander'), ($exm -f 80, 'Squad Memember', 'HMTauDaxMountedRanged'),
        '90.000 Script [Info]: DropshipReinforcement.lua: Dropship Spanwed: 1', '300.000 Script [Info]: HudRedux.lua: Queuing new transmission: DExtermComp0140Catulast', '301.000 Script [Info]: HudRedux.lua: Queuing new transmission: DExtermObjCompRetreatLotus')
    $crSaid = (@($crl.events | Where-Object { $_.text -match 'elite|dropship|safe|All enemies' } | ForEach-Object { $_.text }) -join '; ')
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "elite: $crSaid" }
    Test-Cue 'EE.log live (2026-12-27): an elite squad, a dropship, a locked safe and the last kill of any faction''s Exterminate are told, each once and in English' {
        $crSaid -eq 'There is a locked safe here, and its key is somewhere in the level; Elite squad 1 spawned: Mounted Dax commander (knockback), Mounted Dax (ranged); A dropship brought enemies; All enemies killed: go to extraction' }
    $crl = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $crl -Lines @($head, $go, ($in -f 24), ($esc -f 25, 'ModeState = 1 (EscalationState)'), ($esc -f 224, 'ModeState = 2 (EscalationState)'), ($esc -f 344, 'ModeState = 4 (EscalationState)'))
    $v = Get-PantheonLiveView -Live $crl -NowMs ($zero + 345000); $crSaid = (@($v.events | Where-Object { $_.text -like 'Supply crate*' } | Sort-Object { $_.id } | ForEach-Object { $_.text }) -join '; ')
    Test-Cue 'EE.log live (2026-12-25): a supply crate left alone is lost after its 2 minutes, and never told as opened' {
        $d = $v.activity.objective.detail
        $crSaid -eq 'Supply crate: 2 minutes to collect its keys and open it; Supply crate lost: time ran out' -and $d.crateState -eq 4 -and $d.crateUntil - $d.crateAt -eq 120000 -and @($d.PSObject.Properties.Name) -notcontains 'crateDoneAt' -and -not ($d -is [Collections.IDictionary] -and $d.Contains('crateDoneAt'))
    }
    # --- A Coda that comes for one player: whose it is, its members, its end (lines of the owner's run of 2026-12-25, names made up) ---
    $nem = New-PantheonLiveState -Path 'none'; $nem.self = 'MeMadeUp'
    $nl = '{0}.000 Script [Info]: {1}'
    Add-PantheonLiveLines -Live $nem -Lines @($head, $go, ($in -f 24), ($nl -f 105, 'NemesisMission.lua: Nemesis: spawn (Encounter Type: 0)'), ($nl -f 106, 'NemesisMission.lua: target player: MadeUpMate'), ($nl -f 118, 'NemesisMission.lua: Queuing nemesis encounter'),
        ($nl -f 164, 'SetupNemesis.lua: setting up nemesis InfestedLichHardDriveAvatar501'), ($nl -f 164, 'SetupNemesis.lua: setting up nemesis InfestedLichDJRomAvatar502'), ($nl -f 164, 'SetupNemesis.lua: InfestedLichHardDriveAvatar501 is the primary lich'),
        ($nl -f 189, 'KuvaLichFinisher.lua: lich finisher success. passcodenumber: 1 final stab: true flees: false'), ($nl -f 189, 'Ending nemesis encounter for good stab'), ($nl -f 220, 'NemesisMission.lua: target player: MeMadeUp'), ($nl -f 221, 'SetupNemesis.lua: setting up nemesis InfestedLichPacketAvatar601'),
        ($nl -f 221, 'SetupNemesis.lua: InfestedLichPacketAvatar601 is the primary lich'), ($nl -f 260, 'KuvaLichFinisher ending encounter for wrong stab'))
    $v = Get-PantheonLiveView -Live $nem -NowMs ($zero + 261000); $neSaid = (@($v.events | Where-Object { $_.kind -eq 'boss' } | Sort-Object { $_.id } | ForEach-Object { $_.text }) -join '; ')
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "nemesis: $neSaid" }
    Test-Cue 'EE.log live (2026-12-25): a Coda is told with the player it hunts, its members and its end; the bosses'' forecast is left alone' {
        $neSaid -eq "A Lich, Sister or Coda is hunting MadeUpMate; Another Lich, Sister or Coda is waiting its turn; MadeUpMate's Coda is here: Harddrive and DJ RoM; MadeUpMate's Coda was beaten for good; A Lich, Sister or Coda is hunting you; Your Coda is here: Packet; Your Coda got away: wrong stab" -and
            @($v.activity.nemeses).Count -eq 2 -and $v.activity.nemeses[1].mine -and @($v.activity.bosses | Where-Object { $_ }).Count -eq 0
    }
    # --- What the owner's evening of 2026-12-25 showed read wrong or not at all ---
    $say2 = { param($L, [long]$Ms) [void](Get-PantheonLiveView -Live $L -NowMs ($zero + $Ms)); @($L.events | ForEach-Object { $_.text }) }
    $spyL = New-PantheonLiveState -Path 'none'; $il = '{0}.000 Script [Info]: Intel.lua: Spy: {1}'
    Add-PantheonLiveLines -Live $spyL -Lines @($head, $go.Replace('EXTERMINATION', 'INTEL'), ($in -f 24), ($il -f 40, 'Vault 3 alarm triggered.'), ($il -f 40, 'Vault 3 countdown starting.'), ($il -f 70, 'Vault 3 alarm timer ran out.'), ($il -f 71, 'Vault Status: 3 total, 0 cracked, 1 failed'))
    $spSaid = @(& $say2 $spyL 72000 | Where-Object { $_ -like 'Vault*' }) -join '; '
    $kpL = New-PantheonLiveState -Path 'none'; $kvLine = '{0}.000 Script [Info]: KuvaPath.lua: ModeState = {1} (KuvaPath)'
    Add-PantheonLiveLines -Live $kpL -Lines @($head, $go.Replace('EXTERMINATION', 'SURVIVAL'), ($in -f 24), ($kvLine -f 30, 'MISSION'), ($kvLine -f 300, 'FINALE'), ($kvLine -f 300, 'FINALE'), ($kvLine -f 400, 'GET_TREASURE'), ($kvLine -f 420, 'COMPLETED'))
    $kpSaid = @(& $say2 $kpL 421000 | Where-Object { $_ -like 'Icebind*' }) -join '; '
    $alL = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $alL -Lines @($head, $go.Replace('EXTERMINATION', 'ASSASSINATION'), ($in -f 24), '60.000 AI [Info]: OnAgentCreated /Npc/AladBossAgent12 Live 9 Spawned 20 Ticking 9 IgnoreTicking 0 Paused 0 AllyLive 0')
    $alSaid = @(& $say2 $alL 61000 | Where-Object { $_ -like 'Alad V*' }) -join '; '
    $keyL = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $keyL -Lines (@($head, $go, ($in -f 24)) + @(40, 50, 60, 70, 141 | ForEach-Object { "$_.000 Script [Info]: EntratiBurdenAuras.lua: Activating key" }))
    $keySaid = @(& $say2 $keyL 142000 | Where-Object { $_ -like 'Keyglyph*' })
    $hoL = New-PantheonLiveState -Path 'none'; $hoL.self = 'MeMadeUp'
    Add-PantheonLiveLines -Live $hoL -Lines @($head, $go.Replace('EXTERMINATION', 'DEFENSE'), ($in -f 24), '26.000 Script [Info]: Defense avatar was spawned at position (1.0, 2.0, 3.0)', '90.000 Game [Info]: Hound was killed by 98 / 100 damage from a level 60 Grineer Lancer using a Grakata')
    $hoSaid = @(& $say2 $hoL 91000)
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "evening: $spSaid | $kpSaid | $alSaid | $($keySaid -join ',') | $($hoSaid -join ',')" }
    Test-Cue 'EE.log live (2026-12-26): a Spy vault lost to its timer is told once, Icebind''s finale and treasure too, Alad V as he comes, and never a fifth keyglyph' {
        $spSaid -like 'Vault C alarm!*; Vault C lost: the alarm timer ran out' -and $kpSaid -eq 'Icebind: the finale; Icebind: get the treasure; Icebind: completed' -and $alSaid -eq 'Alad V: the fight begins' -and $keySaid.Count -eq 4
    }
    Test-Cue 'EE.log live (2026-12-26): a companion named Hound that dies beside a guarded target is not the target' { @($hoSaid | Where-Object { $_ -like '*defense target*' }).Count -eq 0 -and @($hoSaid | Where-Object { $_ -like '*Hound*' -and $_ -match 'died|was killed' }).Count -eq 1 }
    # A Defense whose last reward round is its end.
    $enL = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $enL -Lines @($head, $go.Replace('EXTERMINATION', 'DEFENSE'), ($in -f 24)); $enL.activity.objective.mode = 'defense'; $enL.activity.objective.wave = 3
    Add-PantheonLiveLines -Live $enL -Lines @('300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '300.100 Sys [Info]: CommitInventoryChangesToDB', '315.000 Sys [Info]: MISSION_SCORE SolNode1 100')
    $enSaid = @(& $say2 $enL 316000 | Where-Object { $_ -match '^(Rewards given|Mission (succeeded|failed|over))' }) -join '; '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "end: $enSaid" }
    Test-Cue 'EE.log live (2026-12-26): a reward round that was the end is told as the mission''s success once it is over' { $enSaid -eq 'Rewards given; Mission succeeded' }
    # Tau's engineer: its health stands far higher while it walks, and that is not its full health.
    $liveWas = $live; $live = New-PantheonLiveState -Path 'none'; $eng = '{0}.000 Script [Info]: EngineerDefense.lua: Mode State Changed: {1}'
    Add-PantheonLiveLines -Live $live -Lines @($head, $go.Replace('EXTERMINATION', 'MOBILE_DEFENSE'), ($in -f 24), ($eng -f 26, 'GO_TO_NEXT'))
    $live.activity.objective.mode = 'mobiledefense'
    & $line 30 47446 8332; & $line 32 47446 8332; & $line 34 47446 8332; Add-PantheonLiveLines -Live $live -Lines @(($eng -f 40, 'DEFEND')); & $line 42 47446 8332; & $line 46 47446 8332; & $line 48 47446 8332
    Add-PantheonLiveLines -Live $live -Lines @(($eng -f 100, 'DEFEND_COMPLETED'), ($eng -f 104, 'GO_TO_NEXT')); foreach ($s in 106, 108, 110, 112, 114, 116) { & $line $s 47446 53699 }
    Add-PantheonLiveLines -Live $live -Lines @(($eng -f 120, 'DEFEND')); foreach ($s in 122, 124, 126, 128, 130) { & $line $s 47446 8332 }
    $engFull = @("$($live.activity.objective.panel.target.value) of $($live.activity.objective.panelMax['target'])") + @($live.events | Where-Object { $_.kind -eq 'alert' } | ForEach-Object { $_.text })
    foreach ($s in 140, 142, 144, 146, 148) { & $line $s 0 4000 }
    $engLow = @($live.events | Where-Object { $_.kind -eq 'alert' } | ForEach-Object { $_.text })
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "engineer: $($engFull -join '; ') | $($engLow -join '; ')" }
    Test-Cue 'EE.log live (2026-12-26): the Tau engineer''s higher health on its way is not its full health: no false warning at the next point, and a true one still comes' { ($engFull -join '; ') -eq '8332 of 8332' -and ($engLow -join '; ') -eq 'The defense target at 48%' }
    $live = $liveWas
    # Records: a host that leaves (one mission, no success before its end), three Icebind runs from their relay, and the end
    # of missions with no extraction line. The kept extract reads the same.
    $mvLoad = '{0}.000 Sys [Info]: /Lotus/Levels/Proc/{1}.lp(0) finished loading resources, connect mode=0'
    $mvLog = @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', ($mvLoad -f 12, 'PlayerShip/AeAy'), '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Made Up (Perita)', ($mvLoad -f 25, 'TauHighMoon/HMMadeUp/FcwA'),
        '26.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location TauNode99', ($in -f 27), '200.000 Script [Info]: EndOfMatch.lua: Mission Succeeded',
        '260.000 Net [Info]: Cached mission name=Made Up (Perita) - THE STEEL PATH (TauNode99)', '261.000 AI [Info]: NpcManager::InitializeHostMigration', ($mvLoad -f 262, 'TauHighMoon/HMMadeUp/FcwA'),
        '262.500 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location TauNode99', ($in -f 263), '600.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '!600.300 Script [Info]: EndOfMatch.lua: DbUpdateComplete',
        ($mvLoad -f 620, 'PlayerShip/AeAy'), '630.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Made Up Relay (Saturn)', ($mvLoad -f 640, 'Hubs/MadeUpRelayHub'), '640.500 Net [Info]: Init town game rules - hub level name: MadeUpHub_HUB', '641.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location MadeUpHub', ($in -f 641))
    foreach ($s in 700, 1700) {
        $mvLog += ($mvLoad -f $s, 'KuvaPath/KPMadeUpSurvival/AbCd'), "$($s + 1).000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location KuvaPathMission", ($in -f ($s + 2)), "$($s + 600).000 Script [Info]: EndOfMatch.lua: Mission Succeeded", "$($s + 600).300 Script [Info]: EndOfMatch.lua: DbUpdateComplete",
            ($mvLoad -f ($s + 620), 'Hubs/MadeUpRelayHub'), "$($s + 621).000 Net [Info]: Init town game rules - hub level name: MadeUpHub_HUB", "$($s + 622).000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_PVP with location MadeUpHub"
    }
    $mvLog = $mvLog -join "`r`n"
    $mvSaid = @(foreach ($t in $mvLog, (Get-PantheonEeEvidence -Text $mvLog)) { $r = ConvertFrom-PantheonEeLog -Text $t
        @($r.activities | ForEach-Object { "$($_.kind) $($_.missionType) $([math]::Round($_.durationMs / 1000)) $($_.outcome) $(if ($_.extractAt) { [math]::Round(($_.extractAt - $_.startedAt) / 1000) })$(if ($_.steelPath) { ' SP' })".Trim() }) -join '; ' })
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "moved: $($mvSaid -join ' || ')" }
    Test-Cue 'EE.log records (2026-12-26): a mission whose host left stays one, each Icebind run is one of its own, and a mission with no extraction line has its end' {
        @([regex]::Matches($mvSaid[0], 'MT_DEFENSE 595 succeeded 575 SP')).Count -eq 1 -and @([regex]::Matches($mvSaid[0], 'MT_DEFENSE')).Count -eq 1 -and @([regex]::Matches($mvSaid[0], 'MT_SURVIVAL 62\d succeeded 600')).Count -eq 2 -and $mvSaid[0] -eq $mvSaid[1]
    }
    # Lines kept by an older version don't have the change of host: a squad member's mission is joined there too. The same
    # level again stays a mission of its own after one that was saved, was lost or was the player's own.
    $mkRun = { param($told, $mid, $save) @($head, '10.000 Sys [Info]: Logged in MadeUpTenno', ($mvLoad -f 12, 'PlayerShip/AeAy'), '13.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location TauNode98', ($mvLoad -f 14, 'TauHighMoon/HMMadeUp/AbCd'), '15.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '15.300 Script [Info]: EndOfMatch.lua: DbUpdateComplete', ($mvLoad -f 18, 'PlayerShip/AeAy'),
        '20.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Made Up (Perita)', "21.000 Script [Info]: ThemedSquadOverlay.lua: $told {`"name`":`"TauNode99`"} with MissionInfo:", ($mvLoad -f 25, 'TauHighMoon/HMMadeUp/FcwA'), '26.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location TauNode99', ($in -f 27),
        "200.000 Script [Info]: EndOfMatch.lua: Mission $mid") + @(if ($save) { '200.300 Script [Info]: EndOfMatch.lua: DbUpdateComplete' }) + @('260.000 Net [Info]: Cached mission name=Made Up (Perita) (TauNode99)', ($mvLoad -f 262, 'TauHighMoon/HMMadeUp/FcwA'), '262.500 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location TauNode99', ($in -f 263),
        '600.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '600.300 Script [Info]: EndOfMatch.lua: DbUpdateComplete', ($mvLoad -f 620, 'PlayerShip/AeAy')) -join "`r`n" }
    $mkSaid = @(foreach ($t in (& $mkRun 'Client loaded' 'Succeeded'), (& $mkRun 'Client loaded' 'Succeeded' $true), (& $mkRun 'Client loaded' 'Failed'), (& $mkRun 'Host loading' 'Succeeded')) { @((ConvertFrom-PantheonEeLog -Text $t).activities | Where-Object { $_.node -eq 'TauNode99' }).Count }) -join ' '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "kept lines: $mkSaid" }
    Test-Cue 'EE.log records (2026-12-26): a squad member''s mission whose host left is one from an older version''s kept lines too, and a mission played again is not joined' { $mkSaid -eq '1 2 2 2' }
    # The same with no score line: a success held back, then saved; and one round's success is never the end.
    $enL2 = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $enL2 -Lines @($head, $go.Replace('EXTERMINATION', 'DEFENSE'), ($in -f 24)); $enL2.activity.objective.mode = 'defense'; $enL2.activity.objective.wave = 3
    Add-PantheonLiveLines -Live $enL2 -Lines @('300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '300.100 Sys [Info]: CommitInventoryChangesToDB', '400.000 Sys [Info]: squadCount=1'); $enMid = @($enL2.events | ForEach-Object { $_.text }) -join '; '
    Add-PantheonLiveLines -Live $enL2 -Lines @('500.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '!500.300 Script [Info]: EndOfMatch.lua: DbUpdateComplete', '500.301 Script [Info]: EndOfMatch.lua: DbUpdateComplete')
    $enSaid2 = @(& $say2 $enL2 501000 | Where-Object { $_ -match '^(Rewards given|Mission (succeeded|failed|over))' }) -join '; '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "saved: $enSaid2" }
    Test-Cue 'EE.log live (2026-12-26): an endless mission that writes no score is told as succeeded when the game saves it, once, not at a reward round' { $enSaid2 -eq 'Rewards given; Mission succeeded' -and $enMid -notlike '*Mission succeeded*' }
    # Perita's pollen Defense: its wave by the count, and the kill box with the kills and their rate.
    $flL = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $flL -Lines @($head, $go.Replace('EXTERMINATION', 'DEFENSE'), ($in -f 24), '30.000 Script [Info]: HMFloraWaveDefend.lua: Defense wave: 15', '30.010 Script [Info]: HMFloraWaveDefend.lua: Starting wave 8.5, spawning a total of 57 tier-1 enemies (40 simultaneous, 3% chance of eximus)',
        '40.000 AI [Info]: OnAgentCreated /Npc/MadeUpAgent10 Live 9 Spawned 10 Ticking 9 IgnoreTicking 0 Paused 0 AllyLive 0', '80.000 AI [Info]: OnAgentCreated /Npc/MadeUpAgent40 Live 9 Spawned 40 Ticking 9 IgnoreTicking 0 Paused 0 AllyLive 0')
    $flBox = Get-PantheonLiveKillOverlay -Activity $flL.activity -NowMs ($zero + 81000)
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "flora: $($flL.activity.objective.wave) $($flBox.text)" }
    Test-Cue 'EE.log live (2026-12-26): Perita''s pollen Defense shows its fifteenth wave as 15, not 8.5, and has a kill box' { [string]$flL.activity.objective.wave -eq '15' -and [string]$flBox.text -match '31' }
    # A client's rain state is no rain; a Survival's step is told again only after a minute and 15 points.
    $rnL = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $rnL -Lines @($head, $go.Replace('EXTERMINATION', 'SURVIVAL'), ($in -f 24), '27.000 Game [Warning]: SetNetPersistentVar called on the client: BlackRainState=2')
    $rnA = @($rnL.events | ForEach-Object { $_.text }) -join '; '
    Add-PantheonLiveLines -Live $rnL -Lines @('90.000 Game [Warning]: /Lotus/Types/Enemies/MadeUp/TscVulchie/TscVulchieAnimTreeController has a made-up fault')
    $rnB = @($rnL.events | Where-Object { $_.text -eq 'Black Rain is falling' }).Count
    $lsT = & (Get-Module Pantheon.Live) { param($l) $a = @{ name = 'Made Up'; objective = @{ panelMax = @{}; panelAlerted = @{} } }
        foreach ($x in @(0, 50), @(10, 58), @(20, 50), @(30, 70), @(40, 49), @(70, 80), @(90, 50)) { Test-PantheonLivePanelAlert -Live $l -A $a -Name 'lifeSupport' -Value $x[1] -At (1000000 + 1000 * $x[0]) }
        @($l.events | Where-Object { $_.text -like 'Life support*' } | ForEach-Object { $_.text }) -join '; ' } $rnL
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "rain: $rnA | $rnB | $lsT" }
    Test-Cue 'EE.log live (2026-12-26): joining a mission where it can rain is no rain, the Vulchies are; life support''s step is not told again within the minute' { $rnA -notlike '*is falling*' -and $rnB -eq 1 -and $lsT -eq 'Life support at 50%; Life support at 50%' }
    # Life support by what it can do: a digit misread look after look is not taken for a fall; a capsule and a fast real fall are, at once.
    $lnRun = { param([int[]]$Values, [string]$Line) $l = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $l -Lines @($head, $go.Replace('EXTERMINATION', 'SURVIVAL'), ($in -f 24)); $l.activity.objective.mode = 'survival'; $t = $zero + 60000
        if ($Line) { Add-PantheonLiveLines -Live $l -Lines @($Line) }
        @(foreach ($v in $Values) { $t += 1000; Add-PantheonLivePanelSample -Live $l -At $t -Tokens @(@{ kind = 'percent'; value = $v; of = 0; x = 115; y = 145; after = $false; hue = '' }); $p = $l.activity.objective.panel['lifeSupport']; $(if ($p) { $p.value } else { '-' }) }) -join ' ' }
    $lnSaid = @((& $lnRun 79, 79, 18, 18, 18, 18, 17, 77), (& $lnRun 40, 40, 70, 70, 70), (& $lnRun 90, 88, 86, 84, 82, 80, 78, 76, 74, 72, 70, 68), (& $lnRun 18, 18, 77, 77, 77), (& $lnRun (@(60, 60) + @(25) * 9)), (& $lnRun 65, 65, 85, 85, 85, 85, 85), (& $lnRun 65, 65, 85, 85, 85, 85, 64),
        (& $lnRun 65, 65, 85, 85, 85 '62.000 Script [Info]: SurvivalMission.lua: Survival: Capsule activated at 38 seconds')) -join ' | '
    $lnSure = { param([int[]]$Values, [int]$Doubt = -1) $l = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $l -Lines @($head, $go.Replace('EXTERMINATION', 'SURVIVAL'), ($in -f 24)); $l.activity.objective.mode = 'survival'; $t = $zero + 60000; $i = 0
        @(foreach ($v in $Values) { $t += 1000; Add-PantheonLivePanelSample -Live $l -At $t -Tokens @(@{ kind = 'percent'; value = $v; of = 0; x = 115; y = 145; after = $false; hue = ''; sure = ($i -ne $Doubt) }); $i++; $p = $l.activity.objective.panel['lifeSupport']; $(if ($p) { $p.value } else { '-' }) }) -join ' ' }
    $lnFast = @((& $lnSure 40, 40, 15, 15, 14, 14), (& $lnSure 40, 40, 15, 15, 15, 15, 15 3), (& $lnSure 65, 65, 85, 85, 85)) -join ' | '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "life support: $lnSaid"; Write-Output "life support, sure: $lnFast" }
    Test-Cue 'EE.log live (2026-12-26): a fast fall of life support that its own reader is sure of three looks running is taken at the third, a rise at the second; one doubtful look among them starts the count again' { $lnFast -eq '- 40 40 40 14 14 | - 40 40 40 40 40 15 | - 65 65 85 85' }
    Test-Cue 'EE.log live (2026-12-26): life support''s percentage does not fall to a misread seen several looks running; a capsule''s rise and a fall of 2 points a second are followed as before, a wrong or a much lower value is still left behind, and a rise that a misread would show waits for five looks or the log''s capsule' {
        $lnSaid -eq '- 79 79 79 79 79 79 79 | - 40 40 40 70 | - 88 86 84 82 80 78 76 74 72 70 68 | - 18 18 18 77 | - 60 60 60 60 60 60 60 60 25 25 | - 65 65 65 65 65 85 | - 65 65 65 65 65 65 | - 65 65 85 85' }
    # The rules' keys looked for in one pass: the same key as one after the other, on lines made of the keys themselves.
    $fdBad = & (Get-Module Pantheon.Live) { $keys = $script:LiveKeys; $bad = 0; $rnd = New-Object Random 7; $t = [Pantheon.LiveKeys]
        $own = [string[]]@('bcd', 'abcde', 'cd', 'x', 'bc'); [void]$t::First('zz', $own)
        foreach ($l in 'abcd', 'abcde', 'zcdz', 'bcx', 'aabc', '', ('ab' + [char]0xE9 + 'cde')) { if ($t::First($l, $own) -ne $t::Each($l, $own)) { $bad++ } }
        foreach ($i in 0..3999) { $a = $keys[$rnd.Next($keys.Length)]; $b = $keys[$rnd.Next($keys.Length)]; $x = $rnd.Next($a.Length + 1); $y = $rnd.Next($b.Length)
            $l = '12.000 Sys [Info]: ' + $a.Substring(0, $x) + $(if ($i % 3) { '' } else { ' ' + [char]0x20AC }) + $b.Substring($y) + $(if ($i % 2) { $a } else { '' })
            if ($t::First($l, $keys) -ne $t::Each($l, $keys)) { $bad++ } }
        $bad }
    Test-Cue 'EE.log live (2026-12-26): the rules'' keys are found in one pass, the same as one after the other (4,000 made-up lines)' { $fdBad -eq 0 }
    # A mission's end is told once: the score just after a held success, and the ship after a told one. A Sabotage's target.
    $onL = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $onL -Lines @($head, $go, ($in -f 24), '300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '300.006 Sys [Info]: MISSION_SCORE SolNode1 100', '312.000 Game [Info]: FrameworkCmd::OpenLevel - /Lotus/Levels/Proc/PlayerShip', '312.200 Game [Info]: ServerFramework:OpenLevel - /Lotus/Levels/Proc/PlayerShip/MadeUpShip')
    $twL = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $twL -Lines @($head, $go, ($in -f 24), '300.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '300.300 Sys [Info]: CommitInventoryChangesToDB', '312.200 Game [Info]: ServerFramework:OpenLevel - /Lotus/Levels/Proc/PlayerShip/MadeUpShip')
    $onSaid = @(foreach ($l in $onL, $twL) { @($l.events | ForEach-Object { $_.text } | Where-Object { $_ -match '^(Rewards given|Mission (succeeded|failed|over)|On your ship)' }) -join '; ' }) -join ' | '
    $sab = ConvertTo-PantheonPanelValues -Mode 'sabotage' -Tokens @(@{ kind = 'number'; value = 2062; x = 76; y = 195; after = $false; hue = 'cyan' }, @{ kind = 'number'; value = 3904; x = 112; y = 195; after = $false; hue = 'red' })
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "once: $onSaid | $($sab.targetShields.value) $($sab.target.value)" }
    Test-Cue 'EE.log live (2026-12-26): a mission''s end is told once, with the score at its heels or the ship after it' { $onSaid -eq 'Mission succeeded; On your ship | Mission succeeded; On your ship' }
    Test-Cue 'Panel (2026-12-26): what a Sabotage has the squad guard gives its shields and health' { $sab.targetShields.value -eq 2062 -and $sab.target.value -eq 3904 }
    # --- Excavation: the excavators' numbers off the panel, as read on the owner's run of 2026-12-25 ---
    $dig = '{0}.000 Script [Info]: ExcavationMission.lua: {1}'
    $exl = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $exl -Lines @($head, $go.Replace('EXTERMINATION', 'EXCAVATE'), ($in -f 24), ($dig -f 30, 'SetObjective ExcavatorAvatar995'), ($dig -f 30, 'SetObjective ExcavatorAvatar995'))
    $tok = { param([string]$Kind, $Value, [int]$X, [int]$Y, $Hue) @{ kind = $Kind; value = $Value; of = $null; x = $X; y = $Y; after = $true; lead = 9; hue = $Hue } }
    $block = { param($Sh, $He, $Pw, [int]$Y) & $tok 'number' $Sh 180 $Y 'cyan'; & $tok 'number' $He 234 $Y 'red'; & $tok 'percent' $Pw 269 ($Y + 28) $null }
    $k = 0; $ringSaid = @(foreach ($look in @(@(3867, 15469, 98, 190), @(3867, 15469, 96, 190), @(3000, 5469, 94, 190), @(2400, 15469, 92, 190), @(0, 16469, 90, 190), @(0, 14873, 88, 237), @(0, 14126, 86, 237), @(0, 13500, 84, 237))) {
        Add-PantheonLivePanelSample -Live $exl -At ($zero + 32000 + 2000 * $k++) -Tokens @(& $block $look[0] $look[1] $look[2] $look[3])
        @(Get-PantheonLiveExcavatorRings -Activity $exl.activity -NowMs ($zero + 32000 + 2000 * $k) | ForEach-Object { "$($_.pct)@$($_.y)" }) -join '+' })
    $pan = $exl.activity.objective.panel
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ('dig: ' + ($ringSaid -join ',') + " | $($pan.excavatorShields.value) $($pan.excavatorPower.value)") }
    Test-Cue 'Panel (2026-12-25): an excavator''s health, shields and power are read, a lost or wrong digit is not taken, and its ring follows the block down' {
        ($ringSaid -join ',') -eq ',100@190,100@190,100@190,100@190,100@190,91@237,87@237' -and $pan.excavatorShields.value -eq 0 -and $pan.excavatorPower.value -eq 84 -and @(Get-PantheonLiveTargetHealth -Activity $exl.activity | ForEach-Object { $_.name }) -contains 'Excavator'
    }
    # A new dig on the same run, as today's looks ran: shields hit at once, a cell put in, FULL read as a 1, power out.
    $dl = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $dl -Lines @($head, $go.Replace('EXTERMINATION', 'EXCAVATE'), ($in -f 24), ($dig -f 30, 'SetObjective ExcavatorAvatar995'))
    $say = '{0}.000 Script [Info]: TRANSMISSION: Sending /Lotus/Sounds/Dialog/Excavation/{1} to Tenno'
    $k = 0; $digSaid = @(foreach ($look in @(@(3867, 15469, 22), @(3867, 15469, 20), @(0, 15469, 37), @(867, 15469, 64), @(2100, 15469, 62))) {
        Add-PantheonLivePanelSample -Live $dl -At ($zero + 32000 + 2000 * $k++) -Tokens @(& $block $look[0] $look[1] $look[2] 190)
        $p = $dl.activity.objective.panel; @(foreach ($w in 'excavatorShields', 'excavatorPower') { if ($p.Contains($w)) { $p[$w].value } else { '' } }) -join '/' })
    Add-PantheonLivePanelSample -Live $dl -At ($zero + 42000) -Tokens @((& $tok 'number' 2100 180 190 'cyan'), (& $tok 'number' 15469 234 190 'red'), (& $tok 'number' 1 269 218 $null))
    Add-PantheonLivePanelSample -Live $dl -At ($zero + 44000) -Tokens @((& $tok 'number' 2100 180 190 'cyan'), (& $tok 'number' 15469 234 190 'red'), (& $tok 'number' 1 269 218 $null))
    $fullAt = $dl.activity.objective.panel.excavatorPower.value
    Add-PantheonLiveLines -Live $dl -Lines @(($say -f 60, 'DExcavUnpower150Lotus'), ($say -f 60, 'DExcavUnpower150Lotus'))
    $outAt = $dl.activity.objective.detail.exPower
    # Shields beside a health one digit off are taken; the timer stands still without power, then runs again.
    $outs2 = @(foreach ($look in @(@(1500, 16469, 20), @(1500, 5469, 20), @(1700, 15469, 18))) {
        Add-PantheonLivePanelSample -Live $dl -At ($zero + 62000 + 2000 * $k++ - 10000) -Tokens @((& $tok 'number' $look[0] 180 190 'cyan'), (& $tok 'number' $look[1] 234 190 'red'), (& $tok 'timer' $look[2] 136 218 $null))
        "$($dl.activity.objective.panel.excavatorShields.value)$($dl.activity.objective.detail.exPower)" }) -join ','
    Add-PantheonLiveLines -Live $dl -Lines @(($dig -f 130, 'Survival: Gave reward tier 1'))
    $outs = @((Get-PantheonLiveView -Live $dl -NowMs ($zero + 131000)).events | Where-Object { $_.text -like 'Excavator out of power*' }).Count
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "dig2: $($digSaid -join ',') $fullAt $outAt $outs2 $outs $($dl.activity.objective.panel.Count)" }
    Test-Cue 'Panel (2026-12-25): an excavator''s shields follow at once, a power cell in two looks, FULL is no 1; power out is told once, and its numbers go when the dig is paid' {
        ($digSaid -join ',') -eq '/,3867/20,0/20,0/64,2100/62' -and $fullAt -eq 62 -and $outAt -eq 'out' -and $outs2 -eq '1500out,1500out,1700' -and $outs -eq 1 -and $dl.activity.objective.panel.Count -eq 0
    }
    foreach ($s in 0, 2) { Add-PantheonLivePanelSample -Live $exl -At ($zero + 100000 + 1000 * $s) -Tokens @(@(& $block 3867 15469 60 237) + @(& $block 3867 9000 40 310) + @(& $tok 'number' 4821 240 120 'red')) }
    $two = "$($pan.excavator2Health.value)/$($pan.excavator2Power.value)"
    Add-PantheonLiveLines -Live $exl -Lines @(($dig -f 130, 'Survival: Gave reward tier 1'), ($dig -f 140, 'SetObjective ExcavatorAvatar1200'))
    $v = Get-PantheonLiveView -Live $exl -NowMs ($zero + 141000); $exSaid = (@($v.events | Where-Object { $_.kind -eq 'objective' } | Sort-Object { $_.id } | ForEach-Object { $_.text }) -join '; ')
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "dig: $exSaid | $two" }
    Test-Cue 'Panel (2026-12-25): two excavators at once are told apart by their rows, a lone red number is neither; each excavator set down and each dig is told once' {
        $two -eq '9000/40' -and $exSaid -eq 'Excavator 1 set down; Dig done (1 so far); Excavator 2 set down' -and $v.activity.objective.mode -eq 'excavation'
    }
    # The way from the live reading to the map saved after the mission (the two were written apart).
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $box = @{}; & (Get-Module Pantheon.Helper) { param($b, $l) Set-PantheonTrailLog -Box $b -Live $l } $box $live
    Test-Cue 'Movement trail (2026-12-25): the map saved after a mission gets its events, the player''s jumps and the log''s clock from the live reading' {
        @($box['Events']).Count -eq 200 -and $box.Events[0].text -eq 'A Demolyst reached conduit B' -and $box['ClockOff'] -eq 640 -and @($box['Jumps']).Count -eq 1 -and $box.Jumps[0] -eq $zero + 72000 + 640 -and $box['TileSet'] -like 'Zariman*'
    }
    # (2026-12-26) The records' reader (Pantheon.EeLog.psm1): an Archimedea's three missions, each a record of its own that
    # names its run. Made-up lines, shaped as the owner's logs have them (2026-12-25): the first one's settings
    # come once its level has loaded ("Host entering plains"), the later two are loaded by the chain script.
    $aqGo = { param([int]$S, [string]$Script, [string]$Name, [string]$Type, [string]$Dev, $N)
        $load = "$($S + 5).000 Sys [Info]: /Lotus/Levels/Proc/EntratiLab/MadeUp$S.lp(0) finished loading resources, connect mode=0"
        if (-not $Name) { $load; "$($S + 5).500 Script [Info]: EidolonMP.lua: Host entering plains with MissionInfo:" }
        else { "$S.000 Script [Info]: $($Script): Host loading {`"hubMission`":`"TestNode9_LabConquest`",`"name`":`"$Name`",`"quest`":`"`"} with MissionInfo: " }
        'info={'; "    missionType=$Type"; '    faction=FC_MITW'; '    location=TestNode9'; '    minEnemyLevel=375'; '    maxEnemyLevel=400'; "    goalTag=LabConquest_$Dev"; '}'; ''
        if ($Name) { $load }
        if ($null -ne $N) { "$($S + 6).000 Script [Info]: LabConquest.lua: Host - Setting Netvar CurrentMissionCount: $N" }
        "$($S + 7).000 Net [Info]: GameRulesImpl - changing state from SS_WAITING to SS_STARTED"; "$($S + 200).000 Script [Info]: EndOfMatch.lua: Mission Succeeded"; "$($S + 201).000 Script [Info]: EndOfMatch.lua: DbUpdateComplete" }
    $aqText = (@('0.400 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '5.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(0) finished loading resources, connect mode=0',
        '9.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Deep Archimedea (Deimos)') + (& $aqGo 10 '' '' 'MT_ARTIFACT' 'MadeUpA' 0) +
        (& $aqGo 300 'LabConquest.lua' 'MadeUpHub_HUB' 'MT_DEFENSE' 'MadeUpB' 1) + (& $aqGo 600 'LabConquest.lua' 'MadeUpHub_HUB' 'MT_EXTERMINATION' 'MadeUpC' $null) +
        @('900.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(0) finished loading resources, connect mode=0', '901.000 Script [Info]: LabConquest.lua: Host - Setting Netvar CurrentMissionCount: 0', '')) -join "`n"
    $aqSay = { param([string]$Text)
        $ses = ConvertFrom-PantheonEeLog -Text $Text
        @($ses.activities | ForEach-Object { $rec = & (Get-Module Pantheon.EeLog) { param($x, $y) ConvertTo-PantheonMissionRecord -Session $x -Activity $y } $ses $_; $ar = $rec.archimedea
            $(if ($ar) { "$($rec.node)/$($rec.missionType)/$($rec.outcome)/$($ar.kind)/$($ar.deviation)/$($ar.n)" } else { '-' }) }) -join ' ' }
    $aqWas = & $aqSay $aqText; $aqKept = & $aqSay (Get-PantheonEeEvidence -Text $aqText)
    $stOf = { param($Info) & (Get-Module Pantheon.EeLog) { param($i) Get-PantheonMissionPeriodic -Activity @{ info = $i } } $Info }
    $stSaid = @(foreach ($x in 'Mission1', 'Mission2', 'Final', 'MadeUp', $null) { $p = & $stOf @{ sortieId = ('SolNode901_Lite_' + 'ab' * 12); sortieTag = $x }; "[$($p.step)]" }) -join ''
    Test-Cue 'Mission records (2026-12-26): an Archon Hunt''s mission says which of the three it is; an unknown word says nothing' { $stSaid -eq '[1][2][3][][]' -and $null -eq (& $stOf @{ sortieTag = 'Mission1' }) }
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "archimedea: $aqWas | $aqKept" }
    Test-Cue 'Mission records (2026-12-26): an Archimedea''s three missions are three records that name their run, deviation and place (none when the log has none); the kept extract reads the same' {
        $aqWas -eq '- TestNode9/MT_ARTIFACT/succeeded/CT_LAB/MadeUpA/1 TestNode9/MT_DEFENSE/succeeded/CT_LAB/MadeUpB/2 TestNode9/MT_EXTERMINATION/succeeded/CT_LAB/MadeUpC/ -' -and $aqKept -eq $aqWas
    }
    # (2026-12-26, a night's logs checked) A Deep Archimedea is picked under one node and first played at another.
    $aqOther = $aqText.Replace('Mission name: Deep Archimedea (Deimos)', 'Cached mission name=Deep Archimedea (Deimos) (TestNode8)')
    $aqElse = & $aqSay $aqOther.Replace('goalTag=LabConquest_MadeUpA', 'goalTag=MadeUpTag')
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "picked elsewhere: $(& $aqSay $aqOther) | $aqElse" }
    Test-Cue 'Mission records (2026-12-26): a Deep Archimedea picked under another node has the place, type and run its settings name; other settings for another place are still not taken' {
        (& $aqSay $aqOther) -eq $aqWas -and $aqElse -like '- TestNode8/*' -and $aqElse -notlike '- TestNode8/*/CT_LAB/MadeUpA*'
    }
    # A Defense announces more enemies than it sends; the number each one has as it is sent tells how many came.
    $dfText = { param([switch]$Bare, [switch]$Whole)
        (@('0.400 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]', '5.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(0) finished loading resources, connect mode=0') +
            @((& $aqGo 300 'LabConquest.lua' 'MadeUpHub_HUB' 'MT_DEFENSE' 'MadeUpB' 1) | Where-Object { $_ -notmatch 'EndOfMatch' }) +
            @('310.000 Script [Info]: WaveDefend.lua: Starting wave 1, spawning a total of 20 tier-0 enemies (9 simultaneous, 2% chance of eximus)') +
            $(if ($Bare) { @() } else { @('311.000 Script [Info]: WaveDefend.lua: Next spawn (enemy #1, attempt #1, spawnTable[1]): L30 Made Lancer', '312.000 Script [Info]: WaveDefend.lua: Next spawn (enemy #17, attempt #1, spawnTable[17]): L30 Made Lancer',
                '313.000 Script [Info]: WaveDefend.lua: Next spawn (enemy #17, attempt #2, spawnTable[17]): L30 Made Lancer') }) +
            @('350.000 Script [Info]: WaveDefend.lua: Starting wave 2, spawning a total of 30 tier-0 enemies (9 simultaneous, 2% chance of eximus)') +
            $(if ($Whole) { @('351.000 Script [Info]: WaveDefend.lua: Next spawn (enemy #3, attempt #1, spawnTable[3]): L30 Made Lancer') } else { @() }) +
            @('500.000 Script [Info]: EndOfMatch.lua: Mission Succeeded', '501.000 Script [Info]: EndOfMatch.lua: DbUpdateComplete', '900.000 Sys [Info]: /Lotus/Levels/Proc/PlayerShip/AeAy.lp(0) finished loading resources, connect mode=0', '')) -join "`n" }
    $dfOf = { param([string]$Text) $o = @((ConvertFrom-PantheonEeLog -Text $Text).missions)[0].objective; "$($o.waves)/$($o.enemies)/$(@($o.Keys) -join ',')" }
    $dfSaid = @((& $dfOf (& $dfText)), (& $dfOf (Get-PantheonEeEvidence -Text (& $dfText))), (& $dfOf (& $dfText -Bare)), (& $dfOf (& $dfText -Whole))) -join ' '
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "defense: $dfSaid" }
    Test-Cue 'Mission records (2026-12-26): a Defense''s enemies are those sent in, one tried again counted once, and a wave''s announced number only where none was named, which marks the sum; the kept extract reads the same' {
        $dfSaid -eq '2/47/kind,waves,enemies,eximusPct,enemiesAnnounced 2/47/kind,waves,enemies,eximusPct,enemiesAnnounced 2/50/kind,waves,enemies,eximusPct,enemiesAnnounced 2/20/kind,waves,enemies,eximusPct'
    }
    # What a mission gave, by the inventory copies around it. The game's inventory time is cut to the whole second: the
    # copy taken after a mission is often dated just before its result line, and is still that mission's own.
    $wiKey = 'cd' * 32; $wiSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'windows') }; $wiHist = Join-Path $wiSet.DataRoot "accounts/$wiKey/history"
    [void](New-Item -ItemType Directory -Path $wiHist -Force); $wi0 = [long]1798200000000
    $wiCopy = { param([int]$Sec, [int]$From, [int]$To) $t = $wi0 + $Sec * 1000; [IO.File]::WriteAllText((Join-Path $wiHist "$($t + 6000).json"), "{`"at`":$($t + 6000),`"sourceTime`":$t,`"source`":`"made up`",`"first`":false,`"changes`":{`"MiscItems|/Test/Kuva`":[$From,$To]}}") }
    & $wiCopy 0 0 1; & $wiCopy 600 1 6; & $wiCopy 1200 6 11; & $wiCopy 2400 11 31
    # missions one and two end 0.4 s after the second their copy is dated; three and four have one copy between them
    $wiOne = { param([string]$Id, [int]$Began, [int]$EndMs) [pscustomobject]@{ id = $Id; startedAt = $wi0 + $Began * 1000; endedAt = $wi0 + $EndMs + 9000; outcomeAt = $wi0 + $EndMs; used = @() } }
    $wiAll = { @((& $wiOne 'one' 60 600400), (& $wiOne 'two' 700 1200400), (& $wiOne 'three' 1300 1700000), (& $wiOne 'four' 1800 2400400)) }
    $wiRun = { param($Rows, [long]$Now) & (Get-Module Pantheon.EeLog) { param($s, $k, $m, $n) Set-PantheonMissionAttribution -Settings $s -Key $k -Missions $m -NowMs $n } $wiSet $wiKey $Rows $Now }
    $wiSay = { param($Rows) @($Rows | ForEach-Object { "$($_.id)=$($_.confidence)/$($_.windowMissions)" }) -join ' ' }
    $wiNew = & $wiAll; & $wiRun $wiNew ($wi0 + 3000000); $wiSaid = & $wiSay $wiNew; $wiGain = @($wiNew | ForEach-Object { $p = $_.changes['MiscItems|/Test/Kuva']; $p[1] - $p[0] }) -join ','
    # the same missions as an older Pantheon kept them, too old to be judged again; read back from their stored lines
    foreach ($m in $wiNew) { if ($m.confidence -eq 'full') { $m.confidence = 'shared-window'; $m.windowMissions = 2 } }
    $wiOld = @($wiNew | ForEach-Object { ($_ | ConvertTo-Json -Depth 8 -Compress) | ConvertFrom-Json })
    & $wiRun $wiOld ($wi0 + 30 * 86400000); $wiHealed = & $wiSay $wiOld; $wiOnce = $wiOld | ConvertTo-Json -Depth 8 -Compress
    & $wiRun $wiOld ($wi0 + 30 * 86400000); $wiTwice = $wiOld | ConvertTo-Json -Depth 8 -Compress
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "windows: $wiSaid $wiGain | $wiHealed" }
    Test-Cue 'Mission records (2026-12-26): a mission whose inventory copy is dated just before its result has its rewards to itself, and so has the next one; two missions with one copy between them share it' {
        $wiSaid -eq 'one=full/1 two=full/1 three=shared-window/2 four=shared-window/2' -and $wiGain -eq '5,5,20,20'
    }
    Test-Cue 'Mission records (2026-12-26): older missions said to share their rewards by that mistake are put right without being judged again, once; those that do share stay so' {
        $wiHealed -eq $wiSaid -and $wiTwice -ceq $wiOnce -and $wiOld[1].changes.'MiscItems|/Test/Kuva'[1] -eq 11
    }
    # A session read again may tell its missions apart another way: a stored row whose time another mission's record has
    # is kept, marked, and counted no more. The made-up log has Hydron from 110 to 730 s and Mantle from 1110 s on.
    $rpKey = 'ef' * 32; $rpSet = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'replaced'); ConfigRoot = (Join-Path $scratch 'replaced') }; $rpDir = Join-Path $rpSet.DataRoot "accounts/$rpKey"
    [void](New-Item -ItemType Directory -Path (Join-Path $rpDir 'history') -Force)
    [IO.File]::WriteAllText((Join-Path $rpSet.DataRoot 'accounts/accounts.json'), "{`"accounts`":[{`"key`":`"$rpKey`"}]}")
    $rpS = ConvertFrom-PantheonEeLog -Text ([IO.File]::ReadAllText((Join-Path $repo 'tests/fixtures/eelog/EE.log'))); $rp0 = [long]$rpS.startedAt
    & (Get-Module Pantheon.EeLog) { param($s, $x, $k) Save-PantheonEeSession -Settings $s -Session $x -ReadAt ([long]$x.startedAt + 2000000) -AccountKey $k } $rpSet $rpS $rpKey
    $rpLedger = Join-Path $rpDir 'missions.jsonl'; $rpRun = { [void](Update-PantheonMissionLedger -Settings $rpSet); @([IO.File]::ReadAllLines($rpLedger) | Where-Object { $_ }) }
    $rpOwn = @(& $rpRun)
    $rpAdd = { param([int]$From, [int]$To, [long]$Session) $o = $rpOwn[0] | ConvertFrom-Json; $o.id = "$Session-$($rp0 + $From * 1000)"; $o.sessionStartedAt = $Session; $o.startedAt = $rp0 + $From * 1000; $o.outcomeAt = $null; $o.endedAt = $rp0 + $To * 1000; $o.durationMs = ($To - $From) * 1000; $o | ConvertTo-Json -Depth 8 -Compress }
    # the second half of Hydron, a stay over both missions, one beside them, and one whose session is no longer kept
    [IO.File]::AppendAllText($rpLedger, ((@((& $rpAdd 400 735 $rp0), (& $rpAdd 100 1300 $rp0), (& $rpAdd 800 900 $rp0), (& $rpAdd 401 730 ($rp0 - 5000))) -join "`n") + "`n"))
    $rpGot = @(& $rpRun); $rpText = [IO.File]::ReadAllText($rpLedger); [void](& $rpRun); [void](Update-PantheonMissionLedger -Settings $rpSet -Whole); $rpSame = [IO.File]::ReadAllText($rpLedger) -ceq $rpText
    $rpSay = @($rpGot | ForEach-Object { $o = $_ | ConvertFrom-Json; "$(([long]$o.startedAt - $rp0) / 1000)=$(@(@($o.checks) | Where-Object { $_.rule -eq 'orphan' } | ForEach-Object { $_.action }) -join '+')" } | Sort-Object) -join ' '
    # its session gone, the mark stays
    foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $rpSet.DataRoot 'eelog/sessions') -Filter "$rp0.json")) { [IO.File]::WriteAllText($f.FullName, [IO.File]::ReadAllText($f.FullName).Replace([string]$rp0, [string]($rp0 - 90000000))); Move-Item -LiteralPath $f.FullName -Destination (Join-Path $f.DirectoryName "$($rp0 - 90000000).json") }
    $rpGone = @(& $rpRun | Where-Object { $_ -match '"action":"replaced"' }).Count
    $rpKills = @(& (@(Import-Module (Join-Path $repo 'helper/Pantheon.KillCheck.psm1') -Force -PassThru)[0]) { param($p, $f) Get-PantheonKillMissions -Path $p -FromMs $f } $rpLedger ($rp0 - 86400000 * 3))
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "replaced: own $($rpOwn.Count) | $rpSay | kept text $($rpText.Length) gone $rpGone kills $($rpKills.Count) of $(@([IO.File]::ReadAllLines($rpLedger)).Count)" }
    Test-Cue 'Mission records (2026-12-26): a stored mission whose time another record of its session has is kept and marked replaced, one beside them stays a doubt; the kept answer and the whole way write the same; the mark outlives the session, and the kill check leaves such a row out' {
        $rpOwn.Count -eq 2 -and $rpSame -and $rpSay -eq '100=replaced 110= 1110= 400=replaced 401= 800=doubt' -and $rpGone -eq 2 -and $rpKills.Count -eq (@([IO.File]::ReadAllLines($rpLedger)).Count - 2)
    }
    # --- The relic reward screen: when it is looked at, and which reading is kept (2026-12-26) ---
    # Made-up screens, played second by second as the helper does: the log's lines come late (-LogLag: ms after the screen
    # closed, as the game writes its log in pieces), each look sees what the screen shows then.
    foreach ($n in 'Live', 'RelicScreen') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -Force -DisableNameChecking }
    $rlT0 = [DateTimeOffset]::Parse('2026-12-10T18:00:00Z').ToUnixTimeMilliseconds()
    $rlNames = 'Made Up Barrel', 'Made Up Stock', 'Made Up Blade', 'Made Up Hilt'
    $rlPlay = {
        param([int]$Got = 5400, [int]$Rewards = 4, [int]$Closed = 21000, [int]$LogLag = 200, [scriptblock]$See, [switch]$Prompt)
        # At: the log's second 60 is the screen's opening. Got, Closed: ms after it.
        $live = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $live -Lines @('0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]',
            '31.000 Sys [Info]: SyncAutoPopulatedConsumables for mission MT_CAPTURE with location SolNode999')
        $live.activity.squad = 4; $live.caughtUpAt = $rlT0 + 1000; $z = $rlT0 - 500
        $sec = { param($ms) (60 + $ms / 1000.0).ToString('0.000', [Globalization.CultureInfo]::InvariantCulture) }
        $open = @("$(& $sec 0) Sys [Info]: VoidProjections: OpenVoidProjectionRewardScreen - PostMigration: 0")
        $gotL = @("$(& $sec $Got) Script [Info]: ProjectionRewardChoice.lua: Got rewards") + @(for ($i = 0; $i -lt $Rewards; $i++) { "$(& $sec ($Got + 1)) Script [Info]: ProjectionRewardChoice.lua: Missing icon data!" })
        $endL = @("$(& $sec $Closed) Script [Info]: ProjectionRewardChoice.lua: Selection countdown done", "$(& $sec ($Closed + 90000)) Script [Info]: ProjectionRewardChoice.lua: Relic reward screen shut down")
        Add-PantheonLiveLines -Live $live -Lines $open
        $look = New-PantheonRelicLook -Activity $live.activity -Open $live.activity['relicOpen'] -Squad 4
        $times = @(); $shown = @(); $end = $null; $told = 0
        for ($t = 0; $t -lt 220000 -and -not $end; $t += 500) {
            if ($told -lt 1 -and $t -ge $(if ($Prompt) { $Got + 100 } else { $Closed + $LogLag })) { Add-PantheonLiveLines -Live $live -Lines $gotL; $told = 1 }
            if ($told -eq 1 -and $t -ge $Closed + $LogLag) { Add-PantheonLiveLines -Live $live -Lines $endL; $told = 2 }
            $now = $z + 60000 + $t
            if (Test-PantheonRelicLookDue -Look $look -NowMs $now -CaughtUpAt $live.caughtUpAt) {
                $look.looks++; $look.lastAt = $now; $times += $t
                $s = & $See $t
                $rec = [ordered]@{ round = 0L; at = $now; rewards = @(@($s['names']) | Where-Object { $_ } | ForEach-Object { @{ name = $_; plat = $null; ducats = $null; conf = 1 } }); pick = 0; why = ''; pricesKnown = $false; confidence = 1; flags = @(); problem = [string]$s['problem']; taken = $now; others = [int]$s['others'] }
                [void](Add-PantheonRelicLook -Look $look -Record $rec)
            }
            $b = Select-PantheonRelicRead -Look $look
            $shown += $(if ($b) { @($b.rewards).Count } else { 0 })
            $end = Complete-PantheonRelicLook -Look $look -NowMs $now
        }
        $k = $(if ($end) { $end.record } else { $null })
        if (-not $end) { return 'never done' }
        return 'looks {0}; first {1}; shown {2}; kept {3}' -f $times.Count, $(if ($times.Count) { $times[0] } else { '-' }), (($shown | Where-Object { $_ } | Select-Object -Unique) -join ','), $(if ($k) { '{0} of {1} at {2}' -f @($k.rewards).Count, $k.of, ($k.round - $z - 60000) } else { 'nothing' })
    }
    # 1. the usual round: the log says nothing until the screen closes. 2. the log is prompt.
    $rlFull = { param($t) if ($t -ge 5400 -and $t -lt 21000) { @{ names = $rlNames } } else { @{} } }
    $rl1 = & $rlPlay -See $rlFull; $rl2 = & $rlPlay -Prompt -See $rlFull
    Test-Cue 'Relic screen (2026-12-26): the rewards are read while the screen is up, though the log''s line of them comes only as it closes; one look is enough' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "$rl1`
$rl2" }
        $rl1 -eq 'looks 1; first 5500; shown 4; kept 4 of 4 at 5400' -and $rl2 -eq 'looks 1; first 7000; shown 4; kept 4 of 4 at 5400' }
    # 3. rewards 42 s after the opening: looked for all the while, a little less often.
    $rl3 = & $rlPlay -Got 41500 -Closed 57000 -See { param($t) if ($t -ge 41500 -and $t -lt 57000) { @{ names = $rlNames } } else { @{} } }
    # 4. never read on the screen, and the next screen (the choice of a relic) read just after it closed: shown for a
    #    moment without the log at most, never kept. 5. the same with names beside the row: not even shown.
    $rl4 = & $rlPlay -Closed 12000 -LogLag 4000 -See { param($t) if ($t -ge 12000) { @{ names = $rlNames[0..2] } } else { @{} } }
    $rl5 = & $rlPlay -Closed 12000 -LogLag 4000 -See { param($t) if ($t -ge 12000) { @{ names = $rlNames; others = 2 } } else { @{} } }
    Test-Cue 'Relic screen (2026-12-26): rewards that come late are read; names read after the screen closed are never kept, and the screen counts as missed' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "$rl3`
$rl4`
$rl5" }
        $rl3 -like 'looks *; shown 4; kept 4 of 4 at 41500' -and $rl4 -like '*kept 0 of 4 at 5400' -and $rl5 -like '*; shown ; kept 0 of 4 at 5400' }
    # 6. one reward too many for what the log tells: never kept. 7. a card slides in late: the fuller reading is kept.
    # 8. two rewards for a squad of four: a few looks, then enough. 9. a reader that fails stops after three.
    $rl6 = & $rlPlay -Rewards 2 -See { param($t) if ($t -ge 5400 -and $t -lt 21000) { @{ names = $rlNames[0..2] } } else { @{} } }
    $rl7 = & $rlPlay -See { param($t) if ($t -ge 8000) { @{ names = $rlNames } } elseif ($t -ge 5400) { @{ names = $rlNames[0..2] } } else { @{} } }
    $rl8 = & $rlPlay -Rewards 2 -See { param($t) if ($t -ge 5400) { @{ names = $rlNames[0..1] } } else { @{} } }
    $rl9 = & $rlPlay -See { param($t) @{ problem = 'made up' } }
    Test-Cue 'Relic screen (2026-12-26): more names than rewards are never kept, the fullest reading is, and the looks stop when more would not help' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "$rl6`
$rl7`
$rl8`
$rl9" }
        $rl6 -like '*kept 0 of 2 at 5400' -and $rl7 -eq 'looks 3; first 5500; shown 3,4; kept 4 of 4 at 5400' -and $rl8 -eq 'looks 4; first 5500; shown 2; kept 2 of 2 at 5400' -and $rl9 -like 'looks 3; *kept 0 of 4 at 5400' }
    # An old log read through is never looked at; rewards the log never tells of are not kept.
    $rlOld = New-PantheonRelicLook -Activity @{} -Open @{ at = 100000L; got = 0L; rewards = 0; iconAt = 0L; closed = 0L } -Squad 4
    Test-Cue 'Relic screen (2026-12-26): no look at a screen from before the log was caught up, and nothing kept of one whose rewards the log never told' {
        -not (Test-PantheonRelicLookDue -Look $rlOld -NowMs 106000 -CaughtUpAt 0) -and -not (Test-PantheonRelicLookDue -Look $rlOld -NowMs 106000 -CaughtUpAt 200000) -and
            (Test-PantheonRelicLookDue -Look $rlOld -NowMs 106000 -CaughtUpAt 50000) -and $null -eq (Complete-PantheonRelicLook -Look $rlOld -NowMs 200000) -and $null -eq (Complete-PantheonRelicLook -Look $rlOld -NowMs 240000).record }
    # The helper's own step, with a job already done and no pictures taken: shown at once, taken away and written as
    # missed when the log says the screen had closed; a right one is kept in the mission and in the file.
    $rlSet = [pscustomobject]@{ AppRoot = (Join-Path $repo 'app'); DataRoot = (Join-Path $scratch 'relic'); ConfigRoot = (Join-Path $scratch 'relic') }; [void](New-Item -ItemType Directory -Path $rlSet.DataRoot -Force)
    $rlStep = {
        param([long]$ClosedAfter)
        $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $o = @{ at = $now - 9000; got = 0L; rewards = 0; iconAt = 0L; closed = 0L }; $act = @{ kind = 'mission'; squad = 2; relicOpen = $o }
        $box = @{ Ended = $false; Relic = $null; RelicAt = $null; Area = $null }
        $sh = [powershell]::Create(); [void]$sh.AddScript('1'); $h = $sh.BeginInvoke(); [void]$h.AsyncWaitHandle.WaitOne(20000)
        $row = @{ name = 'Made Up Barrel'; plat = 5; ducats = 15; conf = 1 }, @{ name = 'Made Up Stock'; plat = 2; ducats = 45; conf = 1 }
        $st = [pscustomobject]@{ Settings = $rlSet; Overlay = [pscustomobject]@{ Box = $box }; RelicLook = $null; RelicLookDone = $null; StepErrors = @{}
            Live = [pscustomobject]@{ activity = $act; offset = 0L; fileLength = 0L; caughtUpAt = $now - 60000 }
            RelicRead = [pscustomobject]@{ Shell = $sh; Handle = $h; Round = $o.at; StartedAt = $now - 1000
                Arg = @{ error = ''; pricesKnown = $true; result = [pscustomobject]@{ advice = [pscustomobject]@{ rows = $row; pick = 0; why = 'platinum' }; reader = [pscustomobject]@{ confidence = 1; flags = @(); others = 0 } } } } }
        $st.RelicLook = New-PantheonRelicLook -Activity $act -Open $o -Squad 2; $st.RelicLook.looks = 1
        Update-PantheonRelicScreen -State $st
        $said = "shown $(if ($box.Relic) { @($box.Relic.rows).Count } else { 0 })"
        $o.got = $now - 4000; $o.rewards = 2; $o.closed = $now - 4000 + $ClosedAfter
        Update-PantheonRelicScreen -State $st
        "$said then $(if ($box.Relic) { @($box.Relic.rows).Count } else { 0 }); kept $(@($act['relicReads'] | ForEach-Object { @($_.rewards).Count }) -join ','); done $($null -eq $st.RelicLook)"
    }
    $rlHelp = Get-Module Pantheon.Helper; if (-not $rlHelp) { Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -DisableNameChecking; $rlHelp = Get-Module Pantheon.Helper }
    $rlWas = $env:PANTHEON_NO_SCREEN; $env:PANTHEON_NO_SCREEN = '1'
    try { $rlS1 = & $rlHelp $rlStep 3500; $rlS2 = & $rlHelp $rlStep 1500 } finally { $env:PANTHEON_NO_SCREEN = $rlWas }
    $rlFile = @(Get-PantheonRelicReadLines -Settings $rlSet)
    Test-Cue 'Relic screen (2026-12-26): the helper shows a reading at once, keeps it when the log bears it out, and takes it away and counts a miss when it was read after the screen closed' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "$rlS1`
$rlS2`
$($rlFile | ConvertTo-Json -Compress -Depth 4)" }
        $rlS1 -eq 'shown 2 then 2; kept 2; done True' -and $rlS2 -eq 'shown 2 then 0; kept 0; done True' -and
            (@($rlFile | ForEach-Object { "$(@($_.rewards).Count) of $($_.of), $($_.looks) look" }) -join '; ') -eq '0 of 2, 1 look; 2 of 2, 1 look' }
    # (2026-12-26) After a start in the menu each old mission of the log was "being played" for a moment, and the menu looked at for it.
    $cuLooks = & $rlHelp {
        param($Act)
        $script:cuLooked = 0
        function Import-PantheonLiveVision { $script:cuLooked++; return $false }
        function Get-PantheonUserSettings { return @{ liveScreen = 'on' } }
        $was = $env:PANTHEON_NO_SCREEN; $env:PANTHEON_NO_SCREEN = ''
        try {
            foreach ($caught in 0L, 1L) {
                $st = [pscustomobject]@{ Settings = $null; LogWatch = $null; Live = [pscustomobject]@{ activity = $Act; caughtUpAt = $caught; panelLookAt = 0L; squadLookAt = 0L } }
                Read-PantheonLiveGamePicture -State $st -Watch ([Diagnostics.Stopwatch]::StartNew()); $script:cuLooked
            }
        } finally { $env:PANTHEON_NO_SCREEN = $was }
    } @{ kind = 'mission'; state = 'playing'; squad = 1; bosses = @(); barSpans = @(); objective = @{ mode = 'survival' } }
    Test-Cue 'Panel (2026-12-26): while the log so far is still being read, the screen is not looked at for a mission in it; once it is read, it is' { ($cuLooks -join ' ') -eq '0 1' }
    # --- Life support by a reader of its own (2026-12-26): the class alone, so that it also runs where there are no pictures ---
    $naSource = [IO.File]::ReadAllText((Join-Path $repo 'helper/PantheonVision.cs')).Replace("`r`n", "`n"); $naSource = $naSource.Substring($naSource.IndexOf('public class NumberRead'))
    $naFrom = $naSource.IndexOf('public static NumberRead Read(Bitmap'); $naSource = $naSource.Remove($naFrom, $naSource.IndexOf("// The same from the field's window") - $naFrom)
    # Made-up scenes: taught shapes drawn over uneven light, a glow of the number's own colour, and words close above.
    $naDraw = @'
    public class MadeUpNumbers {
        readonly Random rnd = new Random(5); public Dictionary<string, List<string>> Shapes = new Dictionary<string, List<string>>(); public Dictionary<string, List<double>> Wide = new Dictionary<string, List<double>>();
        double U(double a, double b) { return a + (b - a) * rnd.NextDouble(); }
        public void Add(string ch, string bits, double wide) { if (!Shapes.ContainsKey(ch)) { Shapes[ch] = new List<string>(); Wide[ch] = new List<double>(); } Shapes[ch].Add(bits); Wide[ch].Add(wide); }
        public byte[][] Draw(string text, int[] colour, NumberField f) { return Draw(text, colour, f, "", colour); }
        // then: a second number right after the first, in a colour of its own.
        public byte[][] Draw(string text, int[] colour, NumberField f, string then, int[] thenColour) {
            int W = f.WindowW, H = f.WindowH; var ink = new double[W * H]; double x = U(5, 9), y = U(3.5, 8.5);
            foreach (char ch in text) { x += One(ink, W, H, ch.ToString(), x, y, 13.5) + U(1, 2.2); }
            double turn = then.Length > 0 ? x - 0.5 : W; foreach (char ch in then) { x += One(ink, W, H, ch.ToString(), x, y, 13.5) + U(1, 2.2); }
            double lx = U(-3, 3), ly = U(-11, -8); for (int i = 0; i < 6; i++) lx += One(ink, W, H, "?", lx, ly, 11) + 2;
            double a = U(0, 6), b = U(0, 6), dim = U(20, 110), wave = U(5, 45), glow = U(0, 80), gx = U(5, 45), gy = U(4, 20), show = U(0.6, 1);
            var o = new byte[3][]; for (int c = 0; c < 3; c++) { o[c] = new byte[W * H]; for (int py = 0; py < H; py++) for (int px = 0; px < W; px++) {
                double back = dim + wave * Math.Sin(a + px / 9.0) * Math.Cos(b + py / 6.0) + glow * colour[c] / 255.0 * Math.Exp(-((px - gx) * (px - gx) + (py - gy) * (py - gy)) / 300.0), k = ink[py * W + px] * show;
                o[c][py * W + px] = (byte)Math.Max(0, Math.Min(255, back * (1 - k) + (px < turn ? colour : thenColour)[c] * k + U(-5, 5))); } }
            return o;
        }
        double One(double[] ink, int W, int H, string ch, double x0, double y0, double h) {
            int n = rnd.Next(Shapes[ch].Count); string bits = Shapes[ch][n]; double w = Math.Max(3, Math.Min(18, Wide[ch][n] * h)), side = Math.Max(w, h);
            for (int y = Math.Max(0, (int)y0); y < Math.Min(H, y0 + h + 1); y++) for (int x = Math.Max(0, (int)x0); x < Math.Min(W, x0 + w + 1); x++) { double v = 0;
                for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) { double u = x + (i + 0.5) / 3 - x0, q = y + (j + 0.5) / 3 - y0; if (u < 0 || q < 0 || u >= w || q >= h) continue;
                    int cx = (int)((16 - 16 * w / side) / 2 + u * 16 / side), cy = (int)((16 - 16 * h / side) / 2 + q * 16 / side); if (cx >= 0 && cy >= 0 && cx < 16 && cy < 16 && bits[cy * 16 + cx] == '1') v += 1 / 9.0; }
                ink[y * W + x] = Math.Max(ink[y * W + x], v); }
            return w;
        }
    }
'@
    Add-Type -Language CSharp -TypeDefinition ("using System; using System.Collections.Generic; using System.Linq; namespace PantheonCues {`n" + $naSource.TrimEnd().TrimEnd('}') + "`n$naDraw`n}")
    $naG = ([IO.File]::ReadAllText((Join-Path $repo 'helper/panel-glyphs.json')) | ConvertFrom-Json).glyphs
    [PantheonCues.NumberAt]::Teach([string[]]@($naG.label), [string[]]@($naG.bits), [double[]]@($naG.aspect), [double[]]@($naG.rise))
    $naPen = New-Object PantheonCues.MadeUpNumbers
    foreach ($g in $naG) { if ($g.rise -ge 0.9 -and $g.rise -le 1.15) { $naPen.Add([string]$g.label, [string]$g.bits, [double]$g.aspect / [double]$g.rise) } }
    $naField = [PantheonCues.NumberAt]::LifeSupport; $naRight = 0; $naWrong = @(); $naMissed = 0; $naAt = @()
    foreach ($n in @(1..20 | ForEach-Object { , @($_, 215, 50, 45) }) + @(24..99 | Where-Object { $_ % 3 -eq 0 } | ForEach-Object { , @($_, 225, 225, 225) }) + @(31..95 | Where-Object { $_ % 7 -eq 0 } | ForEach-Object { , @($_, 95, 205, 235) }) + , @(100, 225, 225, 225)) {
        $p = $naPen.Draw("$($n[0])%", [int[]]$n[1..3], $naField); $r = [PantheonCues.NumberAt]::Read($p[0], $p[1], $p[2], $naField)
        $t = @(Merge-PantheonLiveLifeSupport -Tokens @() -Seen $r -Low $null)
        if (-not $t.Count) { $naMissed++ } elseif ($t[0].value -eq $n[0]) { $naRight++; $naAt += $t[0].x } else { $naWrong += "$($n[0]) as $($t[0].value) ($([math]::Round($r.Score, 3)), $([math]::Round($r.Lead, 3)), $([math]::Round($r.Sign, 3)))" }
    }
    $naP = $naPen.Draw('49/50', [int[]](225, 225, 225), (New-Object PantheonCues.NumberField 111, 136, 7, 7, ([string[]]('#/50', '##/50')), ([int[]](13, 14))))
    $naF = [PantheonCues.NumberAt]::Read($naP[0], $naP[1], $naP[2], (New-Object PantheonCues.NumberField 111, 136, 7, 7, ([string[]]('#/50', '##/50')), ([int[]](13, 14))))
    # Shields in cyan and the health in red right after them: by shape alone 413 before 9000 is 4139.
    $naTwo = New-Object PantheonCues.NumberField 111, 136, 6, 7, ([string[]]('###', '####')), ([int[]](13, 14)); $naTwoRight = 0; $naTwoWrong = @(); $naTwoPlain = 0
    foreach ($n in @(413, 9000), @(250, 43919), @(1734, 15469), @(867, 5120), @(3867, 14300), @(118, 7725), @(620, 9391), @(945, 3300), @(2210, 8800), @(377, 6142)) {
        $p = $naPen.Draw("$($n[0])", [int[]](95, 205, 235), $naTwo, "$($n[1])", [int[]](215, 50, 45))
        $naTwo.Hue = ''; $r = [PantheonCues.NumberAt]::Read($p[0], $p[1], $p[2], $naTwo); if ($r.Value -eq $n[0] -and $r.Lead -ge 0.01) { $naTwoPlain++ }
        $naTwo.Hue = 'cyan'; $r = [PantheonCues.NumberAt]::Read($p[0], $p[1], $p[2], $naTwo)
        if ($r.Score -ge 0.6 -and $r.Lead -ge 0.01) { if ($r.Value -eq $n[0]) { $naTwoRight++ } else { $naTwoWrong += "$($n[0]) as $($r.Value)" } }
    }
    Test-Cue 'Panel (2026-12-26): shields end where the colour turns to the health right after them' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "two colours: $naTwoRight right (by shape alone $naTwoPlain); $($naTwoWrong -join ', ')" }
        $naTwoRight -ge 7 -and $naTwoWrong.Count -eq 0 }
    # Plain numbers of three lengths in one place: never the first digits of a longer one.
    $naLong = New-Object PantheonCues.NumberField 111, 136, 6, 7, ([string[]]('###', '####', '#####')), ([int[]](13, 14)); $naLongRight = 0; $naLongWrong = @()
    foreach ($n in 25000, 29400, 13378, 2500, 6303, 250, 717, 40577, 3867, 955, 65536, 5600) {
        $p = $naPen.Draw("$n", [int[]](215, 50, 45), $naLong); $r = [PantheonCues.NumberAt]::Read($p[0], $p[1], $p[2], $naLong)
        if ($r.Score -ge 0.6 -and $r.Lead -ge 0.01) { if ($r.Value -eq $n) { $naLongRight++ } else { $naLongWrong += "$n as $($r.Value)" } }
    }
    Test-Cue 'Panel (2026-12-26): a health of three, four or five digits in one place is read whole, or left open when its length is' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "lengths: $naLongRight right; $($naLongWrong -join ', ')" }
        $naLongRight -ge 8 -and $naLongWrong.Count -eq 0 }
    Test-Cue 'Panel (2026-12-26): a number is read at its own place over uneven light, a glow of its colour and words close above: nearly all right, one wrong at most; a count of a known total too' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "numbers: $naRight right, $($naWrong -join '; ') wrong, $naMissed missed; $($naF.Text) $($naF.Score)" }
        $naWrong.Count -le 1 -and $naRight -ge 48 -and $naF.Text -eq '49/50' -and $naF.Value -eq 49 }
    $lsR = { param($v, $score, $lead, $sign) [pscustomobject]@{ Value = $v; Score = $score; Lead = $lead; Sign = $sign; X = 114; Y = 139 } }
    $lsT = { param($v, $lead) @{ kind = 'percent'; value = $v; x = 114; y = 147; lead = $lead }, @{ kind = 'number'; value = 5; x = 300; y = 147; lead = 9 } }
    $lsSay = { param($t, $s, $l) $m = @(Merge-PantheonLiveLifeSupport -Tokens $t -Seen $s -Low $l); "$(@($m | Where-Object { $_.kind -eq 'percent' } | ForEach-Object { $_.value }) -join ',')/$(@($m | Where-Object { $_.kind -eq 'number' }).Count)" }
    $lsAll = @((& $lsSay (& $lsT 41 22.3) (& $lsR 47 0.709 0.038 0.674)), (& $lsSay (& $lsT 55 8) (& $lsR 65 0.726 0.019 0.732)), (& $lsSay (& $lsT 5 0) (& $lsR 15 0.678 0.016 0.605)), (& $lsSay (& $lsT 72 19) (& $lsR 31 0.5 0.05 0.3)),
        (& $lsSay @() (& $lsR 20 0.653 0.013 0.555)), (& $lsSay @() (& $lsR 36 0.565 0.02 0.449)), (& $lsSay @() (& $lsR 12 0.8 0.001 0.7)), (& $lsSay @() (& $lsR 12 0.4 0.001 0.2) (& $lsR 93 0.75 0.03 0.7)), (& $lsSay @() $null $null),
        (& $lsSay @(@{ kind = 'percent'; value = 98; x = 114; y = 187; lead = 9 }) (& $lsR 12 0.4 0.001 0.2) (& $lsR 93 0.744 0.04 0.69)), (& $lsSay @(@{ kind = 'percent'; value = 98; x = 114; y = 187; lead = 9 }) $null (& $lsR 93 0.744 0.02 0.69))) -join ' '
    Test-Cue 'Panel (2026-12-26): life support''s own reading goes over the panel''s when it is surer, both are left when they differ and neither is, and the panel''s other numbers stay' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "life support: $lsAll" }
        $lsAll -eq '47/1 /1 15/1 72/1 20/0 /0 /0 93/0 /0 93/0 /0' }
    # (2026-12-26) The other numbers read at their own place: asked for when the panel's reader missed them or has a digit off.
    $nwA = @{ objective = @{ mode = 'armageddon'; panel = @{}; panelOf = @{} } }
    $nwT = { param($v, $x, $y) @{ kind = 'number'; value = $v; of = $null; x = $x; y = $y; after = $true; lead = 9; hue = 'red' } }
    $nwR = { param($v, $score, $lead, $x, $y) [pscustomobject]@{ Value = $v; Score = $score; Lead = $lead; Sign = 1.0; X = $x; Y = $y } }
    $nwSay = { param($t) (@(Get-PantheonLiveNumberWants -Activity $nwA -Tokens $t) | ForEach-Object { "$($_.name)@$($_.left),$($_.top)" }) -join ' ' }
    $nw = @((& $nwSay @()), (& $nwSay @((& $nwT 15718 293 236))), (& $nwSay @((& $nwT 25000 236 196), (& $nwT 15718 293 236), (& $nwT 29400 277 274))))
    $nwA.objective.panel = @{ relic = @{ value = 25000 }; exodamperA = @{ value = 15800 }; exodamperB = @{ value = 29400 } }
    $nw += & $nwSay @((& $nwT 25000 236 196), (& $nwT 15718 293 236), (& $nwT 29400 277 274))
    $nwA.objective.panel = @{ relic = @{ value = 25000 }; exodamperA = @{ value = 9000 }; exodamperB = @{ value = 29400 } }
    $nw += & $nwSay @((& $nwT 26000 236 196))
    $nwA.objective.mode = 'mirrordefense'; $nwA.objective.panel = @{}; $nwH = @{ kind = 'number'; value = 43919; of = $null; x = 77; y = 187; after = $false; lead = 9; hue = 'red' }
    $nw += & $nwSay @($nwH)
    $nwW = @(Get-PantheonLiveNumberWants -Activity $nwA -Tokens @())
    $nwM = @(Merge-PantheonLiveNumbers -Tokens @(@{ kind = 'fraction'; value = 49; of = 60; x = 113; y = 142; after = $false; lead = 9; hue = '' }, (& $nwT 426711 77 187)) -Reads @(
        @{ want = $nwW[0]; read = (& $nwR 49 0.8 0.02 113 135) }, @{ want = $nwW[1]; read = (& $nwR 43579 0.8 0.02 124 182) }, @{ want = $nwW[2]; read = (& $nwR 12264 0.85 0.02 77 180) }))
    $nwV = ConvertTo-PantheonPanelValues -Mode 'mirrordefense' -Tokens $nwM
    $nwK = @(Merge-PantheonLiveNumbers -Tokens @($nwH) -Reads @(@{ want = $nwW[1]; read = (& $nwR 40671 0.632 0.001 124 182) }))
    $nw += "$($nwV.glyphs.value)/$($nwV.glyphs.of) $($nwV.target.value) $($nwM.Count) $($nwK[0].value)"
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "numbers wanted: $($nw -join ' | ')" }
    Test-Cue 'Panel (2026-12-26): Armageddon''s and Mirror Defense''s missed or doubtful numbers are read at their own place, by the row of the others, and a sure one replaces the panel''s' {
        ($nw -join ' | ') -eq 'relic@234,150 relic@234,187 relic@234,206 | relic@234,188 exodamperA@287,227 exodamperB@253,265 | relic@234,188 exodamperA@287,227 exodamperB@253,265 |  | relic@234,188 exodamperB@253,265 | glyphs@112,133 target@123,181 target@76,178 | 49/50 43579 2 43919' }
    # Each mode through both stages, with a stand-in reader that knows what the panel shows: [text, x, top].
    $nwRun = { param([string]$Mode, $Panel, $Shown, $Had)
        $act = @{ objective = @{ mode = $Mode; panel = $Panel; panelOf = @{} } }; $reads = @()
        foreach ($stage in 1, 2) { $reads += @(foreach ($w in @(Get-PantheonLiveNumberWants -Activity $act -Tokens $Had -Stage $stage -Reads $reads)) {
            $hit = @($Shown | Where-Object { $sh = $_; $_[1] -ge $w.left -and $_[1] -le $w.left + $w.slack -and $_[2] -ge $w.top -and $_[2] -lt $w.top + $w.rows -and @($w.forms | Where-Object { $sh[0] -match ('^' + ($_ -replace '#', '\d') + '$') }).Count }) | Select-Object -First 1
            @{ want = $w; read = $(if ($hit) { [pscustomobject]@{ Text = $hit[0]; Value = [int]($hit[0] -replace '\D.*$', ''); Score = 0.8; Lead = 0.02; Sign = 0.8; X = $hit[1]; Y = $hit[2] } } else { [pscustomobject]@{ Text = '7'; Value = 7; Score = 0.4; Lead = 0.0; Sign = 0.2; X = $w.left; Y = $w.top } }) }
        }) }
        $vals = ConvertTo-PantheonPanelValues -Mode $Mode -Tokens @(Merge-PantheonLiveNumbers -Tokens $Had -Reads $reads)
        "$Mode $(@($vals.Keys | Sort-Object | ForEach-Object { "$_=$($vals[$_].value)" }) -join ',')" }
    # (5% inside 75%, and 98193 begins where 4460 ends.)
    $nwAll = @((& $nwRun 'interception' @{} @(@('75%', 276, 144), @('5%', 290, 144), @('0%', 290, 192)) @(@{ kind = 'percent'; value = 5; of = $null; x = 288; y = 152; after = $true; lead = 9; hue = '' })),
        (& $nwRun 'alchemy' @{} @(@('0%', 59, 202), @('59%', 251, 211)) @()), (& $nwRun 'alchemy' @{} @(, @('3%', 114, 201)) @()), (& $nwRun 'netracell' @{} @(, @('66%', 194, 243)) @()), (& $nwRun 'disruption' @{} @(, @('01:56', 250, 278)) @()),
        (& $nwRun 'excavation' @{ excavatorHealth = @{ value = 15469 }; excavatorShields = @{ value = 3867 } } @(@('3867', 179, 186), @('15469', 234, 187), @('01:39', 135, 209), @('19%', 269, 215)) @()),
        (& $nwRun 'excavation' @{} @(@('0', 179, 233), @('00:35', 135, 257), @('54%', 269, 262)) @()), (& $nwRun 'defense' @{ cryopodHealth = @{ value = 98193 }; cryopodShields = @{ value = 4460 } } @(@('4460', 77, 136), @('98193', 124, 137)) @())) -join ' | '
    # A sure 7% inside a doubtful 97% is not taken; a health read without its first digit goes when the whole is read; scenery that fits a relic badly is none.
    $nwP = @(Get-PantheonLiveNumberWants -Activity @{ objective = @{ mode = 'interception'; panel = @{}; panelOf = @{} } } -Tokens @()); $nwP2 = @($nwP | Where-Object { $_.name -eq 'tenno' -and $_.forms[0] -eq '##%' })[0]; $nwP1 = @($nwP | Where-Object { $_.name -eq 'tenno' -and $_.forms[0] -eq '#%' })[0]
    $nwQ = @{ name = 'excavatorHealth'; left = 197; slack = 3; score = 0.8; lead = 0.005; kind = 'number'; of = $null; hue = 'red'; after = $false; pick = 'long'; heights = @(13) }
    $nwRel = @(Get-PantheonLiveNumberWants -Activity @{ objective = @{ mode = 'armageddon'; panel = @{}; panelOf = @{} } } -Tokens @())[0]
    $nwOdd = @((@(Merge-PantheonLiveNumbers -Tokens @() -Reads @(@{ want = $nwP2; read = (& $nwR 97 0.655 0.006 276 207) }, @{ want = $nwP1; read = (& $nwR 7 0.668 0.106 289 207) })).ForEach({ $_.value }) -join ','), (@(Merge-PantheonLiveNumbers -Tokens @() -Reads @(@{ want = $nwP2; read = (& $nwR 97 0.655 0.002 276 207) }, @{ want = $nwP1; read = (& $nwR 7 0.668 0.106 289 207) })).Count),
        (@(Merge-PantheonLiveNumbers -Tokens @((& $nwT 5469 209 194)) -Reads @(, @{ want = $nwQ; read = (& $nwR 15469 0.885 0.006 199 187) })).ForEach({ $_.value }) -join ','), (@(Merge-PantheonLiveNumbers -Tokens @() -Reads @(, @{ want = $nwRel; read = (& $nwR 11141 0.725 0.045 235 151) })).Count)) -join ' | '
    # (2026-12-27) An Exterminate's count with its known total: the panel's 194 for 163 goes; a total that has grown is tried too.
    $nwX = @{ objective = @{ mode = 'extermination'; exTarget = 163; exLog = 163; panel = @{}; panelOf = @{} } }; $nwXt = @{ kind = 'fraction'; value = 158; of = 194; x = 152; y = 152; after = $false; lead = 9; hue = '' }
    $nwXw = @(Get-PantheonLiveNumberWants -Activity $nwX -Tokens @($nwXt)); $nwXt2 = $nwXt.Clone(); $nwXt2.of = 165
    $nwXr = [pscustomobject]@{ Text = '158/163'; Value = 158; Score = 0.85; Lead = 0.02; Sign = 0.9; X = 152; Y = 145 }
    $nwXm = @(Merge-PantheonLiveNumbers -Tokens @($nwXt) -Reads @(, @{ want = $nwXw[0]; read = $nwXr }))
    $nwOdd += " | $($nwXw.Count) $($nwXw[0].forms -join ' ') $($nwXm.Count) $($nwXm[0].value)/$($nwXm[0].of) $(@(Get-PantheonLiveNumberWants -Activity $nwX -Tokens @($nwXt2))[0].forms.Count)"
    # A Defense's shields read twice, once above their line: the ones beside the health count.
    $nwDd = ConvertTo-PantheonPanelValues -Mode 'defense' -Tokens @(@{ kind = 'number'; value = 2221; of = $null; x = 77; y = 107; after = $false; lead = 9; hue = 'cyan' }, @{ kind = 'number'; value = 2220; of = $null; x = 77; y = 143; after = $false; lead = 9; hue = 'cyan' }, @{ kind = 'number'; value = 12830; of = $null; x = 125; y = 146; after = $false; lead = 9; hue = 'red' })
    $nwOdd += " | $($nwDd.cryopodShields.value) $($nwDd.cryopodHealth.value)"
    # What the panel's reader has is doubted when it is a digit off the value taken, or a part of it; a new value is not.
    $nwOdd += ' | ' + (@(25009, 5000, 24000, 21730).ForEach({ @(Get-PantheonLiveNumberWants -Activity @{ objective = @{ mode = 'armageddon'; panel = @{ relic = @{ value = 25000 } }; panelOf = @{} } } -Tokens @((& $nwT $_ 236 196)) | Where-Object { $_.name -eq 'relic' }).Count }) -join ',')
    # Defense's shields: a sure 1 at the start of a doubtful 1706 leaves the panel's own 1106.
    $nwD = @(Get-PantheonLiveNumberWants -Activity @{ objective = @{ mode = 'defense'; panel = @{ cryopodHealth = @{ value = 98193 } }; panelOf = @{} } } -Tokens @())
    $nwOdd += ' | ' + (@(Merge-PantheonLiveNumbers -Tokens @(@{ kind = 'number'; value = 1106; of = $null; x = 78; y = 143; after = $false; lead = 9; hue = 'cyan' }) -Reads @(@{ want = $nwD[0]; read = (& $nwR 1706 0.869 0.0008 79 136) }, @{ want = $nwD[3]; read = (& $nwR 1 0.901 0.067 78 137) })).ForEach({ $_.value }) -join ',')
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "numbers judged: $nwOdd" }
    Test-Cue 'Panel (2026-12-26): a short form inside a longer doubtful one is not taken, a number''s own end goes with it, and scenery that fits badly is no relic' { $nwOdd -eq '97 | 0 | 15469 | 0 | 2 #/163 ##/163 ###/163 1 158/163 6 | 2220 12830 | 1,1,1,0 | 1106' }
    if ($env:PANTHEON_CUES_SHOW) { Write-Output "numbers read: $nwAll" }
    Test-Cue 'Panel (2026-12-26): each mode''s numbers at their own places: the whole number, not its end, a time in seconds, the health where the shields end' {
        $nwAll -eq 'interception opponent=0,tenno=75 | alchemy elementLeft=0,elementRight=59 | alchemy conversion=3 | netracell alert=66 | disruption conduitTime=116 | excavation excavatorHealth=15469,excavatorPower=19,excavatorShields=3867,excavatorTime=99 | excavation excavatorPower=54,excavatorShields=0,excavatorTime=35 | defense cryopodHealth=98193,cryopodShields=4460' }
    # --- The keeper of pictures for the readers still to be measured (2026-12-26; the pictures are stand-ins here) ---
    $skKeep = Import-Module (Join-Path $repo 'tools/Pantheon.ScreenKeep.psm1') -PassThru -Force -DisableNameChecking
    $skSaid = & $skKeep { param($root)
        $k = New-PantheonScreenKeep -Root $root; $t = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        $pic = New-Object psobject -Property @{ PixelFormat = 0 }
        $pic | Add-Member ScriptMethod Clone { $o = New-Object psobject; $o | Add-Member ScriptMethod Save { param($p) [IO.File]::WriteAllText($p, 'x') }; $o | Add-Member ScriptMethod Dispose { }; $o }
        $n = 0; foreach ($m in 1..9) { foreach ($i in 0..5) { $at = $t + ($m * 10 + $i) * 45000; if (Test-PantheonScreenKeepDue -Keep $k -Kind 'reactant' -Mission "m$m" -NowMs $at) { if (Save-PantheonScreenLook -Keep $k -Kind 'reactant' -Mission "m$m" -Bitmap $pic -Area $null -Said '4_?_10' -NowMs $at) { $n++ } } } }
        $soon = Test-PantheonScreenKeepDue -Keep $k -Kind 'calendar' -Mission 'a' -NowMs $t; [void](Save-PantheonScreenLook -Keep $k -Kind 'calendar' -Mission 'a' -Bitmap $pic -Area $null -Said 'found' -NowMs $t)
        $soon2 = Test-PantheonScreenKeepDue -Keep $k -Kind 'calendar' -Mission 'a' -NowMs ($t + 5000)
        $name = [IO.Path]::GetFileName(@([IO.Directory]::GetFiles($root, '*-reactant-*'))[0]) -replace '^\d{13}'
        [IO.File]::WriteAllText((Join-Path $root 'mine.png'), 'x'); $again = @((New-PantheonScreenKeep -Root $root) | Where-Object { $_ }).Count
        "$n $soon $soon2 $name $again $(Clear-PantheonScreenKeep -Root $root) $([IO.Directory]::GetFiles($root).Length)"
    } (Join-Path $scratch 'screens')
    Test-Cue 'Pictures for the readers still to be measured (2026-12-26): so many a mission and in all, the reading in the name, kept while the reader is not proven, and only its own files removed' {
        if ($env:PANTHEON_CUES_SHOW) { Write-Host "screen keeper: $skSaid" }
        $skSaid -eq '24 True False -reactant-4_x_10.png 1 25 1' }
    # A mission the log has not placed yet has no node: under the helper's strict mode that must not stop the reading.
    $bare = @{}; $bareSaid = ''; try { & (Get-Module Pantheon.Helper) { param($b, $l) Set-PantheonTrailLog -Box $b -Live $l } $bare @{ activity = @{ name = 'Made up' } } } catch { $bareSaid = $_.Exception.Message }
    Test-Cue 'Movement trail (2026-12-25): a mission without a node is read on, and its map keeps no place' { $bareSaid -eq '' -and -not $bare['TilePlace'] }
}
finally { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "$script:cueRun checks, $script:cueBad failed"
if ($script:cueBad) { exit 1 }
