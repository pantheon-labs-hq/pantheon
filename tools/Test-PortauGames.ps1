<#
.SYNOPSIS
    The checks of the kept games of Portau (move by move, for their replay), on made-up games only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'logwatch' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'portau' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It opens no window, sends nothing, and writes only in a scratch folder
    under the temp folder, which it removes. PANTHEON_CUES_SHOW=1 also writes the kept lines.
#>
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
# The helper first: it loads its parts afresh, which would take them away from a script that had them already.
if ($env:OS -eq 'Windows_NT') { Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -DisableNameChecking }
foreach ($n in 'Live', 'Account', 'AccountStores', 'PortauGames', 'Overlay') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -DisableNameChecking }
$script:pgRun = 0; $script:pgBad = 0
function Test-Games([string]$Name, [scriptblock]$Body) {
    $script:pgRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   Portau games (2026-12-25): $Name" } else { $script:pgBad++; Write-Output "FAIL Portau games (2026-12-25): $Name$said" }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-portau-' + [guid]::NewGuid().ToString('N'))
try {
    $set = [pscustomobject]@{ DataRoot = $scratch }; $key = 'ab' * 32
    $file = Join-Path $scratch "accounts/$key/portau-games.jsonl"
    [void](New-Item -ItemType Directory -Path (Split-Path $file) -Force)
    Set-PantheonPlayAccountKey -Key $key
    $stateOf = { param($G) Get-PantheonPortauState -Game $G }
    $rows = { @((Get-PantheonPortauGamesJson -Settings $set -Key $key) | ConvertFrom-Json | ForEach-Object { $_ }) }
    $keep = { param($Live) Update-PantheonPortauGames -Settings $set -Live $Live -StateOf $stateOf }
    $head = '0.500 Sys [Diag]: Current time: Thu Dec 10 11:00:00 2026 [UTC: Thu Dec 10 18:00:00 2026]'
    $begin = { param([int]$At) "$At.000 Script [Info]: TauBetting.lua: Message: Out: SETTINGS"; "$At.002 Script [Info]: TauPoker.lua: TauPoker: your turn is first" }
    $put = { param([int]$At, [string]$Dir, [int]$Card, [int]$Slot) "$At.000 Script [Info]: TauPoker.lua: Message: ${Dir}: OPPONENT_CARD_HOVER card: $Card slot: $Slot"; "$At.500 Script [Info]: TauPoker.lua: Message: ${Dir}: PLAY_CARD" }
    $say = { param([int]$At, [string]$Dir, [string]$What) "$At.000 Script [Info]: TauPoker.lua: Message: ${Dir}: $What" }
    $end = '90.000 Sys [Info]: Created /Lotus/Interface/MatchResultTauPoker.swf'

    $live = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $live -Lines (@($head) + @(& $begin 10) + @(& $put 15 'Out' 5 5) + @(& $say 20 'In' 'DISCARD_CARD') + @(& $say 25 'Out' 'EXCHANGE_CARD'))
    $g = $live.portau; $g.start = 0; $t0 = [long]$g.startedAt
    # The table's readings: the same hands again say nothing new; the advice is kept on this side's turn only.
    $g.mine = @('7', '?', 'JK', '2'); $g.theirs = @('3'); $g.screenTurn = $true; $g.advice = @('Play 7 on 7: +7 (made up).'); $g['marks'] = @{ play = @{ card = '7'; slot = 6 }; trade = @(); turnin = $false; type = 'offensive'; about = @() }
    foreach ($i in 1..3) { Add-PantheonPortauLook -Game $g -NowMs ($t0 + 500 * $i) }
    $g.mine = @('7', '4', 'JK', '2'); $g.screenTurn = $false; $g.advice = @('Your opponent to play.')
    Add-PantheonPortauLook -Game $g -NowMs ($t0 + 9000)
    & $keep $live
    $during = Test-Path -LiteralPath $file
    Add-PantheonLiveLines -Live $live -Lines (@(& $put 30 'Out' 55 7) + @(& $put 40 'In' 20 7) + @($end))
    & $keep $live
    $seen = (Get-PantheonLiveView -Live $live -NowMs 1).portau
    if ($env:PANTHEON_CUES_SHOW) { Write-Output ([IO.File]::ReadAllText($file)) }
    $r = @(& $rows)
    Test-Games 'nothing is kept while a game is played; at its end every move in order: cards put down, one shuffled, a hand turned in, with the scores' {
        -not $during -and $r.Count -eq 1 -and (@($r[0].steps | ForEach-Object { "$($_.who) $($_.do)" }) -join ',') -eq 'me play,them turnin,me trade,me play,them play' -and
            $r[0].steps[0].card -eq '5' -and $r[0].steps[0].slot -eq 4 -and $r[0].steps[3].card -eq 'JK' -and (@($r[0].steps | Where-Object { $_.do -eq 'play' } | ForEach-Object { $_.suit }) -join ',') -eq '0,-1,1' -and $r[0].start -eq 0 -and $r[0].first -eq 'me' -and $r[0].me -eq $live.portau.moves[0].points + $live.portau.moves[1].points - 1 -and $r[0].outcome -eq 'left' -and $r[0].house
    }
    Test-Games 'a hand is kept when it reads differently, one card alone as a list too, a card not read as "?", and the advice with its marks on your own turn' {
        $l = @($r[0].looks)
        $l.Count -eq 3 -and (@($l[0].cards) -join ',') -eq '7,?,JK,2' -and $l[1].who -eq 'them' -and [IO.File]::ReadAllText($file) -match '"cards":\["3"\]' -and (@($l[2].cards) -join ',') -eq '7,4,JK,2' -and
            @($r[0].tips).Count -eq 1 -and $r[0].tips[0].marks.play.card -eq '7' -and $r[0].tips[0].marks.type -eq 'offensive'
    }
    $wrote = [IO.File]::GetLastWriteTimeUtc($file); Start-Sleep -Milliseconds 30
    foreach ($i in 1..3) { & $keep $live }
    $again = New-PantheonLiveState -Path 'none'
    $whole = @($head) + @(& $begin 10) + @(& $put 15 'Out' 5 5) + @(& $say 20 'In' 'DISCARD_CARD') + @(& $say 25 'Out' 'EXCHANGE_CARD') + @(& $put 30 'Out' 55 7) + @(& $put 40 'In' 20 7) + @($end)
    Add-PantheonLiveLines -Live $again -Lines $whole
    & $keep $again
    Test-Games 'the file is written once a game, and a log read again without its hands does not take the place of the record that has them' {
        [IO.File]::GetLastWriteTimeUtc($file) -eq $wrote -and @(& $rows).Count -eq 1 -and @(@(& $rows)[0].looks).Count -eq 3
    }

    # Two games in one burst of the log, the first one left; a third with no move at all.
    $two = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $two -Lines (@($head) + @(& $begin 100) + @(& $put 105 'Out' 5 5) + @(& $begin 200) + @(& $put 205 'Out' 6 6) + @('290.000 Sys [Info]: Created /Lotus/Interface/MatchResultTauPoker.swf') + @(& $begin 300))
    & $keep $two
    $r2 = @(& $rows)
    Test-Games 'games that begin and end in one burst of the log are all kept, one broken off as left; one with no move is not' {
        $r2.Count -eq 3 -and $r2[1].outcome -eq 'left' -and $r2[2].steps[0].card -eq '6' -and $null -eq (Get-PantheonPortauGameRecord -Game $two.portau -StateOf $stateOf)
    }

    # Played out with the first card (on K) never seen: the one slot no card was put on.
    $full = New-PantheonLiveState -Path 'none'
    Add-PantheonLiveLines -Live $full -Lines (@($head) + @(& $begin 400) + @(foreach ($s in 1..12) { & $put (400 + 5 * $s) $(if ($s % 2) { 'Out' } else { 'In' }) $s $s }) + @('490.000 Sys [Info]: Created /Lotus/Interface/MatchResultTauPoker.swf'))
    Test-Games 'a game played out whose first card was not seen: it lies on the one slot no card was put on, and counts in the scores' { $full.portau.start -eq 12 -and $full.portau.moves[0].points -eq 2 -and (Get-PantheonPortauGameRecord -Game $full.portau -StateOf $stateOf).outcome -eq $full.portau.outcome -and $full.portau.outcome -ne 'left' }

    foreach ($i in 1..5) { [void](Save-PantheonPortauGame -Settings $set -Record ([ordered]@{ startedAt = 9000000000000 + $i; me = $i; looks = @(); tips = @() }) -Keep 3) }
    $trimmed = @(& $rows)
    [IO.File]::AppendAllText($file, '{"startedAt":12,"half')
    Test-Games 'only the newest are kept, and a line cut short is left out of the answer' { ($trimmed.me -join ',') -eq '3,4,5' -and @(& $rows).Count -eq 3 }
    $none = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'empty') }
    Test-Games 'an account with no games, or no account''s code, answers an empty list; a made-up state without the new lists is let be' {
        Add-PantheonPortauLook -Game @{ mine = @('7'); theirs = @() } -NowMs 5
        Set-PantheonPlayAccountKey -Key ''
        -not (Save-PantheonPortauGame -Settings $none -Record ([ordered]@{ startedAt = 5; looks = @() })) -and -not (Test-Path -LiteralPath $none.DataRoot) -and
            (Get-PantheonPortauGamesJson -Settings $set -Key ('ef' * 32)) -eq '[]' -and (Get-PantheonPortauGamesJson -Settings $set -Key '..\x') -eq '[]'
    }
    Test-Games 'the live view tells the suit of each card on the board by the log, none for a Joker, the first card or an open slot' { $seen.boardSuits.Count -eq 13 -and ($seen.boardSuits -join ',') -eq '-1,-1,-1,-1,0,-1,1,-1,-1,-1,-1,-1,-1' }
    Test-Games 'a suit read later goes into the hand already noted; another suit at a place is another card; a Joker has none, nor a hand whose suits do not fit it' {
        $sg = @{ looks = (New-Object System.Collections.ArrayList); tips = (New-Object System.Collections.ArrayList); mine = @('7', 'JK', '9'); mineSuits = @('?', 'moon', 'leaf'); theirs = @('4', '5'); theirSuits = @('star'); screenTurn = $false }
        Add-PantheonPortauLook -Game $sg -NowMs 1; $first = $sg['looks'][0].suits; $their = $sg['looks'][1].suits
        $sg.mineSuits = @('clover', '?', '?'); Add-PantheonPortauLook -Game $sg -NowMs 2; $later = $sg['looks'][0].suits; $n = $sg['looks'].Count
        $sg.mineSuits = @('star', '?', 'leaf'); Add-PantheonPortauLook -Game $sg -NowMs 3; Add-PantheonPortauLook -Game $sg -NowMs 4
        $first -eq '??1' -and $their -eq '??' -and $later -eq '3?1' -and $n -eq 2 -and $sg['looks'].Count -eq 3 -and $sg['looks'][2].suits -eq '2?1' -and $sg['looks'][0].suits -eq '3?1'
    }
    # The marks over the game: made-up boxes, one card 100 wide every 120.
    $hand = { param([string]$Ranks, [int]$Y) $n = 0; @($Ranks -split ' ' | ForEach-Object { [pscustomobject]@{ Rank = $_; X = 500 + 120 * $n++; Y = $Y; W = 100; H = 140 } }) }
    $table = { param([string]$Mine, [string]$Theirs, $Marks) @{ mine = @($Mine -split ' '); mineRaw = @($Mine -split ' '); theirs = @($Theirs -split ' '); screenTurn = $true; marks = $Marks } }
    $marked = { param($Game, [string]$Mine, [string]$Theirs, [long]$At, [bool]$Hands = $true)
        $c = Get-PantheonPortauCardMarks -Game $Game -Reading ([pscustomobject]@{ Mine = @(& $hand $Mine 800); Theirs = @(& $hand $Theirs 100) }) -HandsRead $Hands -Width 1920 -Height 1080 -NowMs $At
        $(if ($c) { @($c.list | ForEach-Object { "$($_.who)$(($_.x - 500) / 120):$($_.sign)" }) -join ',' } else { '' }) }
    $block = @{ play = @{ card = 'Q'; slot = 11 }; trade = @('5', '5'); turnin = $false; type = 'blocking'; about = @(@{ card = 'Q'; slot = 11 }) }
    Test-Games 'over the game: the card to play, those to shuffle and the other side''s card are marked where they lie, each once, the same from the engine''s own JSON' {
        $a = & $marked (& $table '5 Q 5 5' '9 Q Q 2' $block) '5 Q 5 5' '9 Q Q 2' 1000
        $b = & $marked (& $table '5 Q 5 5' '9 Q Q 2' ($block | ConvertTo-Json -Depth 4 | ConvertFrom-Json)) '5 Q 5 5' '9 Q Q 2' 1000
        $c = & $marked (& $table '5 Q 5 5' '9 Q Q 2' @{ play = $null; trade = '5'; turnin = $false; type = $null; about = @() }) '5 Q 5 5' '9 Q Q 2' 1000
        $a -eq 'me1:blocking,me0:trade,me2:trade,them1:blocking' -and $b -eq $a -and $c -eq 'me0:trade'
    }
    Test-Games 'over the game: no mark on a card not read, on one whose looks stopped agreeing for over a second, with a card in the air, on the other side''s turn, or without the coach''s marks' {
        $g1 = & $table '? Q 5 9' '?' $block
        $one = & $marked $g1 '3 Q 5 9' '?' 1000; $soon = & $marked $g1 '3 J 5 9' '?' 1800; $kept = & $marked $g1 '' '' 1900 $false; $late = & $marked $g1 '3 J 5 9' '?' 2300; $air = & $marked $g1 '3 5 9' '?' 2400
        $g1.screenTurn = $false; $theirs = & $marked $g1 '3 Q 5 9' '?' 2500; $held = & $marked $g1 '' '' 2600 $false
        $one -eq 'me1:blocking,me2:trade' -and $soon -eq $one -and $kept -eq $one -and $late -eq 'me2:trade' -and $air -eq '' -and $theirs -eq '' -and $held -eq '' -and (& $marked (& $table '5' '2' $null) '5' '2' 1) -eq ''
    }
    Test-Games 'over the game: each hand''s marks are set out in one window at their place on the screen, also when the game''s picture has another size; the signs are the page''s own' {
        $data = @{ w = 1920; h = 1080; list = @(@{ who = 'me'; x = 620; y = 800; w = 100; h = 140; sign = 'setup' }, @{ who = 'me'; x = 500; y = 800; w = 100; h = 140; sign = 'trade' }) }
        $row = Get-PantheonOverlayPortauRow -Data $data -Who 'me' -Area ([pscustomobject]@{ X = 100; Y = 50; Width = 3840; Height = 2160 })
        $js = [IO.File]::ReadAllText((Join-Path $repo 'app/js/portau-table.js'))
        $row.size -eq 84 -and $row.x + $row.cards[0].x -eq 100 + 1240 -and $row.y + $row.cards[0].y -eq 50 + 1600 -and $row.cards[1].w -eq 200 -and $row.cards[1].h -eq 280 -and $row.cards[1].sy -ge 0 -and $row.w -ge $row.cards[0].x + 200 -and
            $null -eq (Get-PantheonOverlayPortauRow -Data $data -Who 'them' -Area ([pscustomobject]@{ X = 0; Y = 0; Width = 1920; Height = 1080 })) -and
            @('offensive', 'defensive', 'blocking', 'setup', 'play', 'trade' | Where-Object { -not $js.Contains($_ + ": '" + (Get-PantheonOverlayPortauSign -Name $_).shape + "'") }).Count -eq 0
    }
    Test-Games 'over the game: every frame is drawn before every sign, and a sign stands clear of its own card''s number and the next card''s' {
        # Six cards edge to edge, 160 wide and 224 high: a number lies in a card's left third, and in its middle from a seventh down.
        $data = @{ w = 1920; h = 1080; list = @(foreach ($i in 0..5) { @{ who = 'me'; x = 400 + 160 * $i; y = 800; w = 160; h = 224; sign = @('setup', 'trade')[$i % 2] } }) }
        $row = Get-PantheonOverlayPortauRow -Data $data -Who 'me' -Area ([pscustomobject]@{ X = 0; Y = 0; Width = 1920; Height = 1080 })
        $order = @(Get-PantheonOverlayPortauSteps -Row $row | ForEach-Object { $_.what }) -join ','
        $clear = @($row.cards | Where-Object { $_.sx - $_.x -ge 0.28 * $_.w -and $_.sx + $row.size -le $_.x + $_.w -and $_.sy + $row.size - $_.y -le $_.h / 7 -and $_.sy -ge 0 }).Count
        $order -eq ((@('frame') * 6 + @('sign') * 6) -join ',') -and $clear -eq 6
    }
    Test-Games 'over the game: no mark without the window''s size, nor on a card whose place was not read' {
        $bare = [pscustomobject]@{ Mine = @('5', 'Q' | ForEach-Object { [pscustomobject]@{ Rank = $_ } }); Theirs = @([pscustomobject]@{ Rank = 'Q' }) }
        $part = [pscustomobject]@{ Mine = @([pscustomobject]@{ Rank = '5' }, [pscustomobject]@{ Rank = 'Q'; X = 9; Y = 9; W = 100; H = 140 }); Theirs = @([pscustomobject]@{ Rank = 'Q'; X = 9; Y = 9; W = 0; H = 0 }) }
        $some = Get-PantheonPortauCardMarks -Game (& $table '5 Q' 'Q' $block) -Reading $part -HandsRead $true -Width 1920 -Height 1080 -NowMs 1000
        $null -eq (Get-PantheonPortauCardMarks -Game (& $table '5 Q' 'Q' $block) -Reading $bare -HandsRead $true -Width 1920 -Height 1080 -NowMs 1000) -and
            $null -eq (Get-PantheonPortauCardMarks -Game (& $table '5 Q' 'Q' $block) -Reading $part -HandsRead $true -Width 0 -Height 0 -NowMs 1000) -and @($some.list).Count -eq 1 -and $some.list[0].x -eq 9
    }
    Test-Games 'the advice runs with no picture and with cards without a place, as the coach''s own checks do: the lines come, with no marks' {
        # The helper itself, with four of its functions put in place by made-up ones: this file runs in a process of its own,
        # so nothing else sees them. On Linux, where a function that takes a picture cannot be called, a module file with
        # only the helper's functions for the table, without that type's name (no picture is given here).
        $mod = $(if ($env:OS -eq 'Windows_NT') { @(Get-Module Pantheon.Helper)[0] } else {
            $tree = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $repo 'helper/Pantheon.Helper.psm1'), [ref]$null, [ref]$null)
            $own = @($tree.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -match 'Portau' }, $false) | ForEach-Object { $_.Extent.Text }) -join "`n"
            $part = Join-Path $scratch 'PortauPart.psm1'; [IO.File]::WriteAllText($part, "Set-StrictMode -Version Latest`n" + $own.Replace('[System.Drawing.Bitmap]', ''))
            Import-Module $part -DisableNameChecking -PassThru })
        & $mod {
            $script:shown = @(); $script:frame = $null
            function script:Read-PantheonPortau { param($Bitmap) $script:frame }
            function script:Show-PantheonPortauPanel { param($State, $Lines, $Window, $Cards) $script:shown += @{ lines = $Lines; cards = $Cards } }
            function script:Invoke-PantheonEngine { '{"lines":["Play K on K (made up)."],"notes":[]}' }
            function script:Write-PantheonStepError { param($State, $Step, $Err) throw $Err }
        }
        $tl = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $tl -Lines (@($head) + @(& $begin 10))
        $tl.portau['marks'] = @{ play = @{ card = 'K'; slot = 12 }; trade = @(); turnin = $false; type = 'offensive'; about = @() }
        $last = & $mod {
            param($Live)
            $script:frame = [pscustomobject]@{ Board = @(0..12 | ForEach-Object { if ($_ -eq 8) { 'card' } else { '' } }); Mine = @('6', '2', 'Q', 'K' | ForEach-Object { [pscustomobject]@{ Rank = $_ } }); Theirs = @('4', '5' | ForEach-Object { [pscustomobject]@{ Rank = $_ } }) }
            foreach ($ms in 1000, 1500, 2000) { Update-PantheonPortauAdvice -State @{ Live = $Live; Settings = @{ AppRoot = '' } } -Bitmap $null -NowMs $ms -Window ([IntPtr]::Zero) }
            $script:shown[-1]
        } $tl
        if ($last.lines -notcontains 'Play K on K (made up).') { throw ($last.lines -join ' / ') }
        $null -eq $last.cards
    }
    # The record of who was played, in an account of its own.
    $key2 = 'cd' * 32; Set-PantheonPlayAccountKey -Key $key2
    $dir = Join-Path $scratch "accounts/$key2"; [void](New-Item -ItemType Directory -Path $dir -Force)
    $gameOf = { param([long]$At, $Name, [bool]$House, [string]$Outcome) [ordered]@{ startedAt = $At; opponent = $Name; house = $House; endedAt = $At + 9; outcome = $Outcome; first = 'me'; start = 0; me = 5; them = 3; steps = @([ordered]@{ at = 1; who = 'me'; do = 'trade' }); looks = @(); tips = @() } }
    $list = { @((Get-PantheonPortauRecordJson -Settings $set -Key $key2) | ConvertFrom-Json | ForEach-Object { $_ }) }
    $quoted = 'Made "Up" \ One'
    foreach ($x in @(1, $quoted, $false, 'won'), @(2, $null, $true, 'lost'), @(3, 'MadeUpTwo', $false, 'left'), @(4, $null, $false, 'tie')) { [void](Save-PantheonPortauGame -Settings $set -Record (& $gameOf $x[0] $x[1] $x[2] $x[3])) }
    Test-Games 'each game goes on the record with its opponent and its end; the same game again does not count twice, nor loses a known name' {
        [void](Save-PantheonPortauGame -Settings $set -Record (& $gameOf 3 $null $false 'left'))
        $l = @(& $list)
        (@($l | Sort-Object startedAt | ForEach-Object { "$($_.name)/$($_.house)/$($_.outcome)" }) -join '|') -eq ($quoted + '/False/won|/True/lost|MadeUpTwo/False/left|/False/tie') -and $l[0].me -eq 5
    }
    Test-Games 'one opponent, or everyone, can be taken out: the name is in no file of the account any more, the games stay, and the log read again brings nothing back' {
        $n = Remove-PantheonPortauRecord -Settings $set -Key $key2 -Who 'name' -Name $quoted.ToUpperInvariant()
        $files = { @(Get-ChildItem -LiteralPath $dir -File | ForEach-Object { [IO.File]::ReadAllText($_.FullName) }) -join '' }
        $clean = -not (& $files).Contains('Made \"Up') -and (& $files).Contains('MadeUpTwo')
        $again = Save-PantheonPortauGame -Settings $set -Record (& $gameOf 1 $quoted $false 'won')
        $kept = @((Get-PantheonPortauGamesJson -Settings $set -Key $key2) | ConvertFrom-Json | ForEach-Object { $_ })
        $bad = Remove-PantheonPortauRecord -Settings $set -Key $key2 -Who 'name'
        $rest = @(& $list).Count
        $all = Remove-PantheonPortauRecord -Settings $set -Key $key2 -Who 'all'
        $n -eq 1 -and $clean -and -not $again -and $kept.Count -eq 4 -and $bad -eq 0 -and $rest -eq 3 -and $all -eq 3 -and @(& $list).Count -eq 0 -and -not (& $files).Contains('MadeUp') -and
            @((Get-PantheonPortauGamesJson -Settings $set -Key $key2) | ConvertFrom-Json | ForEach-Object { $_ }).Count -eq 4
    }
    Test-Games 'the record keeps only its newest games, and a name comes in without control characters and no longer than 40' {
        foreach ($i in 1..4) { Add-PantheonPortauRecord -Settings $set -Key $key2 -Record (& $gameOf (100 + $i) 'MadeUpTwo' $false 'won') -Keep 3 }
        $g3 = $live.portau; $g3.house = $false; $g3['opponent'] = ('Made' + [char]7 + 'Up') + ('x' * 60)
        ((@(& $list) | ForEach-Object { $_.startedAt }) -join ',') -eq '102,103,104' -and (Get-PantheonPortauGameRecord -Game $g3 -StateOf $stateOf).opponent -match '^MadeUpx{34}$'
    }
    # The result screen: made-up names, as lines of text in the two parts of the window.
    $side = { param([string]$Name, [string]$Points) , @(@{ text = $Points; x = 90; y = 70; w = 80; h = 20 }, @{ text = $Name; x = 60; y = 30; w = 140; h = 26 }) }
    $person = @('700.000 Script [Info]: TauPoker.lua: Message: In: SETTINGS') + @(foreach ($s in 1..12) { & $put (700 + 5 * $s) $(if ($s % 2) { 'Out' } else { 'In' }) $s $s }) + @('790.000 Sys [Info]: Created /Lotus/Interface/MatchResultTauPoker.swf')
    $met = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $met -Lines (@($head) + $person)
    $mg = $met.portau; $sc = & $stateOf $mg; $ended = [long]$mg.endedAt
    Test-Games 'a game that starts from the stake''s screen is one against The House, one that starts at the table is against a player' { $full.portau.house -and -not $mg.house -and $null -eq $mg.opponent }
    Test-Games 'the result screen is looked at after a game against a player only, a few times, until it is closed or its names are known; before the log''s end only once the table is full and gone' {
        $due = { param($Game, [long]$At) Test-PantheonPortauResultDue -Game $Game -NowMs $At }
        $on = @{ on = $true; house = $false; screenFilled = 12; tableAt = 1000; endedAt = 0; outcome = $null }
        (& $due $mg ($ended + 500)) -and -not (& $due $mg ($ended + 60000)) -and -not (& $due $full.portau ([long]$full.portau.endedAt + 500)) -and
            (& $due $on 3000) -and -not (& $due $on 2000) -and -not (& $due (@{} + $on + @{ resultLookAt = 2500 }) 3000) -and -not (& $due (@{} + $on + @{ resultLooks = 8 }) 3000) -and
            -not (& $due @{ on = $true; house = $false; screenFilled = 11; tableAt = 1000 } 3000) -and -not (& $due @{ on = $false; house = $false; endedAt = 1000; outcome = 'left' } 3000)
    }
    Test-Games 'the parts pictured are the two places of the names, never the whole window, at a wide and at a usual size' {
        $w = @(Get-PantheonPortauResultParts -Width 2560 -Height 1080); $n = @(Get-PantheonPortauResultParts -Width 1000 -Height 1080)
        $w.Count -eq 2 -and $w[0].X -lt 1000 -and $w[0].X + $w[0].Width -eq 1280 -and $w[1].X -eq 1280 -and $w[0].Y -lt 670 -and $w[0].Y + $w[0].Height -gt 725 -and $w[0].Height -lt 130 -and $n[0].X -ge 0 -and $n[1].X + $n[1].Width -le 1000
    }
    Test-Games 'a side of the result screen is its name and its points, in any language; anything else is not that screen' {
        $a = ConvertFrom-PantheonPortauResultLines -Lines (& $side 'Made Up.Two' '27 POINTS'); $b = ConvertFrom-PantheonPortauResultLines -Lines (& $side 'MadeUpTwo' 'Punkte: -3')
        $a.name -eq 'MadeUp.Two' -and $a.points -eq 27 -and $b.points -eq -3 -and $null -eq (ConvertFrom-PantheonPortauResultLines -Lines (& $side 'MadeUpTwo' 'READY')) -and
            $null -eq (ConvertFrom-PantheonPortauResultLines -Lines (& $side '?!' '27 POINTS')) -and $null -eq (ConvertFrom-PantheonPortauResultLines -Lines @())
    }
    Test-Games 'the opponent is the name that is not the account''s own, else the one whose points are not this side''s; no name when the two disagree or neither tells' {
        $o = { param([string]$L, [int]$Lp, [string]$R, [int]$Rp, [string]$Self, [bool]$Sure = $true, $Known = @()) Resolve-PantheonPortauOpponent -Left @{ name = $L; points = $Lp } -Right @{ name = $R; points = $Rp } -Self $Self -Me 20 -Them 15 -ScoreKnown $Sure -Known $Known }
        (& $o 'OwnName' 20 'MadeUpTwo' 15 'OwnName') -eq 'MadeUpTwo' -and (& $o 'MadeUpTwo' 15 '0wnName' 20 'OwnName') -eq 'MadeUpTwo' -and (& $o 'MadeUpTwo' 15 'Misread' 20 'OwnName') -eq 'MadeUpTwo' -and
            $null -eq (& $o 'OwnName' 15 'MadeUpTwo' 20 'OwnName') -and $null -eq (& $o 'Misread' 9 'MadeUpTwo' 8 'OwnName') -and $null -eq (& $o 'Misread' 20 'MadeUpTwo' 15 'OwnName' $false) -and
            (& $o 'OwnName' 20 'MadeUpI' 15 'OwnName' $true @('MadeUpl', 'Someone')) -ceq 'MadeUpl'
    }
    Test-Games 'the name counts once two readings agree, goes into the game kept before it was known, and is not lost when the log is read again' {
        & $keep $met
        $names = { @((Get-PantheonPortauRecordJson -Settings $set -Key $key2) | ConvertFrom-Json | ForEach-Object { $_ } | Where-Object { $_.startedAt -eq $mg.startedAt } | ForEach-Object { "$($_.name)" }) -join ',' }
        $before = & $names; $say2 = @((& $side 'OwnName' "$($sc.me) POINTS"), (& $side 'MadeUpThree' "$($sc.them) POINTS"))
        $one = Add-PantheonPortauResultRead -Game $mg -Sides $say2 -Self 'OwnName' -StateOf $stateOf
        $two = Add-PantheonPortauResultRead -Game $mg -Sides $say2 -Self 'OwnName' -StateOf $stateOf
        & $keep $met; $after = & $names
        $re = New-PantheonLiveState -Path 'none'; Add-PantheonLiveLines -Live $re -Lines (@($head) + $person); & $keep $re
        $games = @((Get-PantheonPortauGamesJson -Settings $set -Key $key2) | ConvertFrom-Json | ForEach-Object { $_ } | Where-Object { $_.startedAt -eq $mg.startedAt })
        $before -eq '' -and -not $one -and $two -and $after -eq 'MadeUpThree' -and (& $names) -eq 'MadeUpThree' -and $games.Count -eq 1 -and $games[0].opponent -eq 'MadeUpThree' -and $null -eq $mg['resultNames'] -and -not (Test-PantheonPortauResultDue -Game $mg -NowMs ($ended + 9000))
    }
    # (Windows only: its own text reader, on two drawn pictures with made-up names, in the background as in the app)
    if ($env:OS -eq 'Windows_NT') {
        Test-Games 'over the game, drawn: no frame shows inside a sign, and no smoothed dark line lies round a mark' {
            Add-Type -AssemblyName System.Drawing
            $data = @{ w = 1920; h = 1080; list = @(foreach ($i in 0..3) { @{ who = 'me'; x = 400 + 160 * $i; y = 800; w = 160; h = 224; sign = @('setup', 'trade')[$i % 2] } }) }
            $row = Get-PantheonOverlayPortauRow -Data $data -Who 'me' -Area ([pscustomobject]@{ X = 0; Y = 0; Width = 1920; Height = 1080 })
            $pic = New-Object System.Drawing.Bitmap $row.w, $row.h; $gr = [System.Drawing.Graphics]::FromImage($pic); $bag = New-Object System.Collections.ArrayList
            try {
                $ground = [System.Drawing.Color]::FromArgb(255, 1, 2, 3); $gr.Clear($ground); Write-PantheonOverlayPortauRow -Graphics $gr -Bag $bag -Row $row
                $bad = 0; $drawn = 0
                foreach ($c in $row.cards) {
                    $ink = (Get-PantheonOverlayPortauSign -Name $c.sign).ink; $r = $row.size / 2; $cx = $c.sx + $r; $cy = $c.sy + $r
                    # just outside the ring, above the card: the ground itself; just inside it: the disc's dark
                    foreach ($deg in 200..340) {
                        $a = $deg * [Math]::PI / 180
                        foreach ($d in -3..3) {
                            $p = $pic.GetPixel([int]($cx + ($r + $d) * [Math]::Cos($a)), [Math]::Max(0, [int]($cy + ($r + $d) * [Math]::Sin($a))))
                            if ($p.R -eq $ink[0] -and $p.G -eq $ink[1] -and $p.B -eq $ink[2]) { $drawn++ } elseif ($p.ToArgb() -ne $ground.ToArgb()) { $bad++ }
                        }
                    }
                    # where the card's own frame passes under the sign, beside the figure: dark, not the frame's colour
                    $p = $pic.GetPixel([int]($c.sx + $row.line + 6), [int]$c.y); if ($p.R -ne 20 -or $p.G -ne 24 -or $p.B -ne 28) { $bad++ }
                }
                if ($bad -or -not $drawn) { throw "$bad pixels wrong, $drawn drawn" }
                $true
            } finally { Clear-PantheonOverlayBag -Bag $bag; $gr.Dispose(); $pic.Dispose() }
        }
        Test-Games 'the result screen''s two parts are read in the background and the pictures let go' {
            Add-Type -AssemblyName System.Drawing
            $pics = @(foreach ($t in @('OwnName', '27 POINTS'), @('MadeUpTwo', '15 POINTS')) {
                    $p = New-Object System.Drawing.Bitmap 594, 124; $gr = [System.Drawing.Graphics]::FromImage($p); $f = New-Object System.Drawing.Font 'Segoe UI', 18
                    try { $gr.Clear([System.Drawing.Color]::FromArgb(20, 24, 32)); $gr.DrawString($t[0], $f, [System.Drawing.Brushes]::White, 200, 20); $gr.DrawString($t[1], $f, [System.Drawing.Brushes]::White, 200, 70) } finally { $f.Dispose(); $gr.Dispose() }
                    $p })
            $job = Start-PantheonPortauResultRead -Game @{} -Bitmaps $pics
            $whole = $job.Handle.AsyncWaitHandle.WaitOne(60000); [void]$job.Shell.EndInvoke($job.Handle); $job.Shell.Dispose()
            if ($job.Arg.error -match 'no text reader') { return $true }
            if ($job.Arg.error) { throw $job.Arg.error }
            $l = ConvertFrom-PantheonPortauResultLines -Lines @($job.Arg.sides[0]); $r = ConvertFrom-PantheonPortauResultLines -Lines @($job.Arg.sides[1])
            $whole -and $l.points -eq 27 -and $r.points -eq 15 -and $r.name -eq 'MadeUpTwo' -and @($job.Arg.bitmaps).Count -eq 0
        }
    }
} finally { Set-PantheonPlayAccountKey -Key ''; Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue }
Write-Output "$($script:pgRun) checks, $($script:pgBad) failed"
exit [int][bool]$script:pgBad
