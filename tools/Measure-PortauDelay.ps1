# Measures how long Portau's advice takes to follow the table, on made-up games. A developer's tool: runs on Windows
# PowerShell 5.1 or PowerShell 7 (Linux too), reads the helper modules under -Root, contacts nothing, and
# looks at no window: the helper's own step (Update-PantheonPortauAdvice) is given made-up readings against a made-up
# clock, and its panel and its JavaScript run are swapped for stand-ins that only note what was asked and when.
#
#   tools\Measure-PortauDelay.ps1 -Root <a checkout> [-Games 20] [-OldLoop] [-FrameMs 35]
#
# -OldLoop: looks as the loop gave them before 2026-12-25 (one every 500 ms and what the pass took); else when
# Get-PantheonPortauLookGap says, asked every 60 ms. -FrameMs: what one look is taken to cost (a picture of about 22 ms,
# measured on 2026-12-23, and the reading). NOT measured here: the picture and the reading themselves, the JavaScript
# run, and the overlay's own 200 ms timer. The readings' faults are guesses: 2% of looks misread one of the player's
# cards, a third misread one of the other side's, a card in motion covers a wrong slot in a third of the looks at it,
# and the log tells each move 6 seconds late.
param([Parameter(Mandatory = $true)][string]$Root, [int]$Games = 20, [int]$Seed = 1, [switch]$OldLoop, [int]$FrameMs = 35)
$ErrorActionPreference = 'Stop'
Import-Module (Join-Path (Join-Path $Root 'helper') 'Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue 3>$null 6>$null
$helper = @(Get-Module Pantheon.Helper)[0]
if ($env:OS -ne 'Windows_NT') {
    # System.Drawing's picture type cannot be used off Windows: the step is read again without it (no picture is given).
    $f = Join-Path ([IO.Path]::GetTempPath()) "portau-step-$PID.ps1"
    [IO.File]::WriteAllText($f, 'function script:Update-PantheonPortauAdvice {' + (& $helper { ${function:Update-PantheonPortauAdvice}.Ast.Body.Extent.Text }).Replace('[System.Drawing.Bitmap]', '').TrimStart().Substring(1))
    try { & $helper { param($p) . $p } $f } finally { Remove-Item -LiteralPath $f }
}
$ranks = @('A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K')
& $helper {
    ${function:script:Read-PantheonPortau} = { param($Bitmap, $Part, $Area) $script:mdFrame }
    ${function:script:Show-PantheonPortauPanel} = { param($State, $Lines, $Window) $script:mdPanel = @($Lines) }
    ${function:script:Invoke-PantheonEngine} = { param($AppRoot, $Files, $Globals, $Script, $MaxMegabytes)
        $q = $Globals.portauState | ConvertFrom-Json
        $b = @($q.board | ForEach-Object { if ($_) { 1 } else { 0 } }) -join ''
        $script:mdRuns++
        ConvertTo-Json -Compress @{ lines = @("ADVICE $($q.myTurn) $b " + (@($q.mine) -join ',')); notes = @() } }
}
$rng = New-Object System.Random $Seed
$delays = New-Object System.Collections.ArrayList
$missed = 0; $turnsSeen = 0; $looks = 0; $played = 0L; $wrongMs = 0L; $runs = 0
for ($n = 0; $n -lt $Games; $n++) {
    # One made-up game: cards dealt, a random card that fits placed at each turn (else all four traded).
    $deck = New-Object System.Collections.ArrayList; foreach ($i in 0..51) { [void]$deck.Add($ranks[$i % 13]) }
    $draw = { $i = $rng.Next($deck.Count); $c = $deck[$i]; $deck.RemoveAt($i); if (-not $deck.Count) { foreach ($k in 0..51) { [void]$deck.Add($ranks[$k % 13]) } }; $c }
    $filled = New-Object bool[] 13; $s0 = $rng.Next(13); $filled[$s0] = $true
    $hand = @{ me = @(1..4 | ForEach-Object { & $draw }); them = @(1..4 | ForEach-Object { & $draw }) }
    $t = 5000L; $events = New-Object System.Collections.ArrayList   # @{ at; who; slot; mine; theirs; board } : what is true from then on
    $snap = { param($at, $slot, $who) [void]$events.Add(@{ at = [long]$at; slot = $slot; who = $who; mine = @($hand.me); theirs = @($hand.them); board = @($filled) }) }
    & $snap 0 -1 ''
    $who = 'me'; $log = New-Object System.Collections.ArrayList
    for ($k = 0; $k -lt 14 -and ($filled -contains $false); $k++) {
        $fit = @($hand[$who] | Where-Object { -not $filled[[array]::IndexOf($ranks, $_)] })
        if (-not $fit.Count) { break }   # (a trade of all four is only in the log; not measured)
        $c = $fit[$rng.Next($fit.Count)]; $sl = [array]::IndexOf($ranks, $c)
        $t += 3500 + $rng.Next(4000)
        $left = [System.Collections.ArrayList]@($hand[$who]); $left.RemoveAt($left.IndexOf($c)); $hand[$who] = @($left)
        $filled[$sl] = $true
        & $snap $t $sl $who
        [void]$log.Add(@{ at = $t + 6000; who = $who; card = $c; slot = $sl; time = $t })
        $hand[$who] = @($hand[$who]) + @(& $draw)
        & $snap ($t + 700) -1 ''
        $who = $(if ($who -eq 'me') { 'them' } else { 'me' })
    }
    $end = $t + 3000
    $state = & $helper {
        $live = New-PantheonLiveState -Path 'none'
        Add-PantheonLiveLines -Live $live -Lines @('10.000 Script [Info]: TauBetting.lua: Message: Out: SETTINGS', '10.002 Script [Info]: TauPoker.lua: TauPoker: your turn is first')
        $live.portau.startedAt = [long]0
        $script:mdPanel = @(); $script:mdRuns = 0
        @{ Live = $live; Settings = @{ AppRoot = 'none' } } }
    $now = 0L; $e = 0; $want = $null; $wantAt = 0L; $lg = 0; $last = 0L
    while ($now -lt $end) {
        while ($e + 1 -lt $events.Count -and $events[$e + 1].at -le $now) {
            $e++; $ev = $events[$e]
            if ($ev.who -eq 'them') { if ($want) { $missed++ }; $turnsSeen++; $wantAt = $ev.at; $want = 'ADVICE True ' + (@($ev.board | ForEach-Object { [int]$_ }) -join '') + ' ' + ($ev.mine -join ',') }
            elseif ($ev.who -eq 'me') { if ($want) { $missed++ }; $want = $null }
        }
        while ($lg -lt $log.Count -and $log[$lg].at -le $now) { [void]$state.Live.portau.moves.Add(@{ who = $log[$lg].who; card = $log[$lg].card; slot = $log[$lg].slot; at = $log[$lg].time; points = 0 }); $lg++ }
        $ev = $events[$e]; $bd = @($ev.board | ForEach-Object { if ($_) { 'card' } else { '' } })
        $next = $(if ($e + 1 -lt $events.Count) { $events[$e + 1] } else { $null })
        if ($next -and $next.slot -ge 0 -and $next.at - $now -le 250 -and $rng.Next(3) -eq 0) { $x = $rng.Next(13); $bd[$x] = 'card' }
        $m = @($ev.mine); $o = @($ev.theirs)
        if ($rng.Next(50) -eq 0) { $m[$rng.Next($m.Count)] = '?' }
        if ($rng.Next(3) -eq 0) { $o[$rng.Next($o.Count)] = $ranks[$rng.Next(13)] }
        $shown = & $helper { param($s, $b, $m, $o, $at)
            $script:mdFrame = [pscustomobject]@{ Board = $b; Mine = @($m | ForEach-Object { [pscustomobject]@{ Rank = $_ } }); Theirs = @($o | ForEach-Object { [pscustomobject]@{ Rank = $_ } }) }
            Update-PantheonPortauAdvice -State $s -Bitmap $null -NowMs $at -Window ([IntPtr]::Zero)
            $script:mdPanel -join ' / ' } $state $bd $m $o $now
        $looks++; $done = $now + $FrameMs
        # Advice for the player's turn that is not for the table as it is.
        if ($ev.at -gt 0 -and $shown -match 'ADVICE True' -and $want -and $shown -notlike "*$want*") { $wrongMs += [Math]::Min(500, $now - $last) }
        if ($want -and $shown -like "*$want*") { [void]$delays.Add([double]($done - $wantAt)); $want = $null; $wantHeld = $true }
        $last = $now
        if ($OldLoop) { $now += 500 + $FrameMs + $rng.Next(60) }
        else { $gap = & $helper { param($g, $at) Get-PantheonPortauLookGap -Game $g -NowMs $at } $state.Live.portau $now; $now += [long]([Math]::Ceiling([Math]::Max($gap, $FrameMs) / 60.0) * 60) }
    }
    $played += $end; $runs += (& $helper { $script:mdRuns })
}
$d = @($delays | Sort-Object); $q = { param($p) [int]$d[[Math]::Min($d.Count - 1, [int][Math]::Floor($d.Count * $p))] }
"$($d.Count) of $turnsSeen of the player's turns got advice for the table as it was before the turn ended"
"From the other side's card down to the right advice: middle $(& $q 0.5) ms, 95% within $(& $q 0.95) ms, longest $($d[-1]) ms"
"Advice on show that was not for the table as it was: $([Math]::Round($wrongMs / 1000.0, 1)) s in $([Math]::Round($played / 1000.0)) s of play"
"Looks: $([Math]::Round($looks * 1000.0 / $played, 1)) a second; advice worked out $runs times"
