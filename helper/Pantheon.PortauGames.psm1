Set-StrictMode -Version Latest

# (2026-12-25, the owner: "its own virtual copy of the table that can show each turn that was played, including shuffling
# cards or turning in a hand") Each game of Portau, kept when it is over, so that the page can set its table out again
# move by move (app/js/engine/portau-replay.js, app/js/portau-table.js).
# From the game's log (Add-PantheonLivePortauLine in Pantheon.Live.psm1): every card put down with its slot, every card
# traded (the log says that one was, not which) and every hand turned in, in order. From the table's reading, when Read
# the game's screen is on: both hands and the coach's advice, only when they change. A card not read is kept as '?'.
# Kept in accounts\<key>\portau-games.jsonl, one line a game, the newest GamesKeep: cards, scores, times and
# who it was against; no picture, no chat. Nothing is sent anywhere. With no account loaded nothing is kept.
# (2026-12-25, the owner: "Matches should save opponent's name as part of a record of who you played against and what the
# game's outcome was with them") And in accounts\<key>\portau-record.jsonl a short line for each game, the newest
# RecordKeep, so the record goes on after a game's moves have gone. Taking an opponent out of it (Remove-PantheonPortauRecord)
# takes the name out of the kept games too, and marks them so that the game's log, read again, does not bring it back.
#   record: { startedAt, name (null: not known), house, outcome, me, them }
#   { startedAt, forgot, opponent, house, endedAt, outcome, first, start, me, them, steps: [{ at, who, do, card, slot, suit }], looks: [{ at, who, cards, suits }],
#     tips: [{ at, lines, marks }] }
#   suits: one sign a card, 0 to 3 in the order of the log's card ids (moon, leaf, star, clover) or '?', as '0?31'.

Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # the account playing, and its folder
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')         # Write-PantheonJsonFile

$script:GamesName = 'portau-games.jsonl'
$script:GamesKeep = 200
$script:RecordName = 'portau-record.jsonl'
$script:RecordKeep = 5000   # about 120 bytes a game: at most about 1 MB with its .prev
$script:LooksMost = 400   # hands and pieces of advice kept of one game: a long one has about 60 of each
$script:GamesUtf8 = New-Object System.Text.UTF8Encoding($false)

function Add-PantheonPortauLook {
    # Notes both hands as they are settled now, and the advice on this side's turn, when they differ from the last noted.
    # Called after each reading of the table (Update-PantheonPortauAdvice); costs a comparison when nothing changed.
    param($Game, [long]$NowMs)
    $g = $Game
    if (-not $g -or $null -eq $g['looks'] -or $null -eq $g['tips']) { return }
    # A suit is read a little after its card: it is put into the look already noted. Another suit at a place that had one
    # is another card of the same rank, and so a look of its own.
    foreach ($side in @(@('me', 'mine', 'mineSuits'), @('them', 'theirs', 'theirSuits'))) {
        $cards = @($g[$side[1]] | Where-Object { $null -ne $_ } | ForEach-Object { [string]$_ })
        $key = $cards -join ','
        $read = @($g[$side[2]] | Where-Object { $null -ne $_ })
        $suits = $(if ($read.Count -eq $cards.Count) { @(for ($i = 0; $i -lt $cards.Count; $i++) { $n = [array]::IndexOf(@('moon', 'leaf', 'star', 'clover'), [string]$read[$i]); if ($n -ge 0 -and $cards[$i] -ne 'JK' -and $cards[$i] -ne '?') { "$n" } else { '?' } }) -join '' } else { '?' * $cards.Count })
        $last = $g["look-$($side[0])"]
        if ($last -and $cards.Count -and $key -ceq [string]$g["lookKey-$($side[0])"]) {
            $other = $false; $both = @(for ($i = 0; $i -lt $cards.Count; $i++) { $a = $last.suits.Substring($i, 1); $b = $suits.Substring($i, 1); if ($a -eq '?') { $b } else { if ($b -ne '?' -and $b -ne $a) { $other = $true }; $a } }) -join ''
            if (-not $other) { $last.suits = $both; continue }
            $key = ''   # (noted anew below)
        }
        if (-not $cards.Count -or $key -ceq [string]$g["lookKey-$($side[0])"] -or $g['looks'].Count -ge $script:LooksMost) { continue }
        $g["lookKey-$($side[0])"] = $cards -join ','
        $g["look-$($side[0])"] = @{ at = $NowMs; who = $side[0]; cards = $cards; suits = $suits }
        [void]$g['looks'].Add($g["look-$($side[0])"])
    }
    if (-not $g['screenTurn']) { return }
    $lines = @($g['advice'] | Where-Object { $_ } | ForEach-Object { [string]$_ })
    $said = $lines -join "`n"
    if (-not $lines.Count -or $said -ceq [string]$g['tipKey'] -or $g['tips'].Count -ge $script:LooksMost) { return }
    $g['tipKey'] = $said
    [void]$g['tips'].Add(@{ at = $NowMs; lines = $lines; marks = $g['marks'] })   # marks: which cards the advice is about, and the type of play (portau-replay.js marksOf); $null until the coach gives them
}

function Get-PantheonPortauCardMarks {
    # Which cards on the screen to mark over the game, for Box.Cards of the overlay: { w, h (the window the boxes are in),
    # list: [{ who, x, y, w, h, sign }] }, or $null. The coach's marks ($g['marks'], the shape of portau-replay.js marksOf) say
    # which cards; the reading says where they lie. The same picking as markHand and markAbout there: one card a mark, and
    # a card not read gets none. A card whose looks have not agreed with the settled hand for 1.2 seconds gets none either:
    # it may be another card by now. Nor does a card whose place was not read, or any while the window's size is not known.
    # On this side's turn only. A look without the hands keeps the marks of the one before.
    param($Game, $Reading, [bool]$HandsRead, [int]$Width, [int]$Height, [long]$NowMs)
    $g = $Game; $m = $g['marks']
    if (-not $m -or -not $g['screenTurn'] -or $Width -le 0 -or $Height -le 0) { $g['cardMarks'] = $null; $g['cardAgreed'] = @{}; return $null }
    if (-not $HandsRead) { return $g['cardMarks'] }
    if ($null -eq $g['cardAgreed']) { $g['cardAgreed'] = @{} }
    $field = { param($From, [string]$Name) if ($null -eq $From) { $null } elseif ($From -is [System.Collections.IDictionary]) { $From[$Name] } elseif ($From.PSObject.Properties[$Name]) { $From.$Name } else { $null } }
    $placed = { param($Box) foreach ($p in 'X', 'Y', 'W', 'H') { if (-not $Box.PSObject.Properties[$p]) { return $false } }; $Box.W -gt 0 -and $Box.H -gt 0 }
    $sure = {   # the places of a hand that may be marked now
        param([string]$Who, [object[]]$Boxes, [object[]]$Hand, [object[]]$Raw)
        for ($i = 0; $i -lt $Hand.Count; $i++) {
            $at = "$Who$i"; $said = "$($Hand[$i])"
            if ($Boxes.Count -ne $Hand.Count -or $said -eq '?' -or -not (& $placed $Boxes[$i])) { $g['cardAgreed'].Remove($at); continue }
            $was = $g['cardAgreed'][$at]
            if ([string]$Boxes[$i].Rank -eq [string]$Raw[$i]) { $g['cardAgreed'][$at] = @{ card = $said; at = $NowMs }; $i }
            elseif ($was -and $was.card -eq $said -and $NowMs - [long]$was.at -lt 1200) { $i }
        }
    }
    $list = New-Object System.Collections.ArrayList
    $put = { param([string]$Who, [object[]]$Boxes, [object[]]$Hand, [System.Collections.ArrayList]$Free, [string]$Card, [string]$Sign)
        foreach ($i in @($Free)) { if ([string]$Hand[$i] -eq $Card) { $Free.Remove($i); $b = $Boxes[$i]; [void]$list.Add(@{ who = $Who; x = [int]$b.X; y = [int]$b.Y; w = [int]$b.W; h = [int]$b.H; sign = $Sign }); return } } }
    $type = [string](& $field $m 'type'); if (@('offensive', 'defensive', 'blocking', 'setup') -notcontains $type) { $type = '' }
    $mine = @($g['mine'] | Where-Object { $null -ne $_ }); $boxes = @($Reading.Mine); $raw = @($g['mineRaw'] | Where-Object { $null -ne $_ })
    if ($raw.Count -ne $mine.Count) { $raw = $mine }
    $free = [System.Collections.ArrayList]@(& $sure 'me' $boxes $mine $raw)
    $play = & $field $m 'play'
    if ($play) { & $put 'me' $boxes $mine $free ([string](& $field $play 'card')) $(if ($type) { $type } else { 'play' }) }
    foreach ($c in @(& $field $m 'trade')) { if ($c) { & $put 'me' $boxes $mine $free ([string]$c) 'trade' } }
    $about = @(@(& $field $m 'about') | Where-Object { $_ })
    if ($about.Count -and $type) {
        $theirs = @($g['theirs'] | Where-Object { $null -ne $_ }); $boxes = @($Reading.Theirs)
        $free = [System.Collections.ArrayList]@(& $sure 'them' $boxes $theirs $theirs)
        foreach ($c in $about) { & $put 'them' $boxes $theirs $free ([string](& $field $c 'card')) $type }
    }
    $g['cardMarks'] = $(if ($list.Count) { @{ w = $Width; h = $Height; list = @($list) } } else { $null })
    return $g['cardMarks']
}

function ConvertTo-PantheonPortauName {
    # A player's name as it is kept: no control or formatting characters, 40 at most; $null for none.
    param([string]$Name)
    $n = ($Name -replace '[\p{C}]', '').Trim()
    if ($n.Length -gt 40) { $n = $n.Substring(0, 40) }
    if ($n) { return $n }
    return $null
}

# The result screen (MatchResultTauPoker.swf) is the one place that names the opponent: both players' names under their
# pictures, each with its points below ("27 POINTS"). It stays until it is closed. Measured at a height of 1080: the names'
# middles lie 180 pixels to each side of the middle, at 63 % of the height, the points at 66 %.
$script:ResultGapMs = 900       # between two looks
$script:ResultLooksMost = 8     # looks before the log says the game is over, and as many after
$script:ResultUntilMs = 45000   # after the game's end by the log

function Get-PantheonPortauResultParts {
    # The two parts of the game's window to picture, left and right of its middle: @(@{ X; Y; Width; Height }, ...).
    param([int]$Width, [int]$Height)
    $mid = [int]($Width / 2); $wide = [Math]::Min($mid, [int](0.55 * $Height)); $top = [int](0.585 * $Height); $high = [int](0.115 * $Height)
    return @(@{ X = $mid - $wide; Y = $top; Width = $wide; Height = $high }, @{ X = $mid; Y = $top; Width = $wide; Height = $high })
}

function Test-PantheonPortauResultDue {
    # Whether to look at the result screen now: a game against a player whose name is not known, just over by the log and
    # its result not closed; or, as the log comes up to half a minute late here, a table with at most one slot free by the
    # screen, whose hand has not been seen for 1.5 seconds.
    param($Game, [long]$NowMs)
    $g = $Game
    if (-not $g -or $g['house'] -or $g['opponent'] -or $g['resultClosed'] -or $g['resultNames'] -or [int]$g['resultLooks'] -ge $script:ResultLooksMost * $(if ($g.on) { 1 } else { 2 })) { return $false }
    if ($NowMs - [long]$g['resultLookAt'] -lt $script:ResultGapMs) { return $false }
    if ($g.on) { return ([int]$g['screenFilled'] -ge 12 -and [long]$g['tableAt'] -gt 0 -and $NowMs - [long]$g['tableAt'] -gt 1500) }
    if ([string]$g['outcome'] -eq 'left') { return $false }
    return ($NowMs - [long]$g['endedAt'] -lt $script:ResultUntilMs)
}

function ConvertFrom-PantheonPortauResultLines {
    # One side of the result screen from its lines of text (@(@{ text; x; y; w; h })): @{ name; points }, or $null when it is
    # not that screen. The points are the line with a number beside a word (in any language); the name is the nearest line
    # above it. A player's name has no spaces, so one read in it is taken out.
    param([object[]]$Lines)
    $sorted = @($Lines | Where-Object { $_ } | Sort-Object { [double]$_.y })
    for ($i = 1; $i -lt $sorted.Count; $i++) {
        $said = ([string]$sorted[$i].text).Trim()
        $m = [regex]::Match($said, '^(?<n>-?\d{1,3}|[Oo])\s+\p{L}[\p{L}.]+$|^\p{L}[\p{L}.]+:?\s+(?<n>-?\d{1,3})$')
        if (-not $m.Success) { continue }
        $name = ([string]$sorted[$i - 1].text) -replace '[\s\p{C}]', ''
        if ($name -notmatch '^[\p{L}\p{N}._-]{3,24}$') { return $null }
        return @{ name = $name; points = $(if ($m.Groups['n'].Value -match '^[Oo]$') { 0 } else { [int]$m.Groups['n'].Value }) }
    }
    return $null
}

function Resolve-PantheonPortauOpponent {
    # Which of the two names on the result screen is the opponent's, or $null when that is not sure. The own side is the one
    # with the account's own name (Self), else the one with this side's points. The two must not speak against each other.
    # Known: names the game's log wrote of players near by; one that differs only in letters that look alike (I and l, O
    # and 0) gives the spelling.
    param($Left, $Right, [string]$Self, [int]$Me, [int]$Them, [bool]$ScoreKnown, [string[]]$Known = @())
    if (-not $Left -or -not $Right) { return $null }
    $plain = { param([string]$N) ($N -replace '[^\p{L}\p{N}]', '').ToUpperInvariant().Replace('O', '0').Replace('I', '1').Replace('L', '1').Replace('S', '5').Replace('B', '8') }
    $own = & $plain $Self; $isL = $own -and (& $plain $Left.name) -ceq $own; $isR = $own -and (& $plain $Right.name) -ceq $own
    if ($isL -and $isR) { return $null }
    $byName = $(if ($isL) { 'left' } elseif ($isR) { 'right' } else { '' })
    $byScore = ''
    if ($ScoreKnown -and $Me -ne $Them) {
        if ($Left.points -eq $Me -and $Right.points -eq $Them) { $byScore = 'left' } elseif ($Right.points -eq $Me -and $Left.points -eq $Them) { $byScore = 'right' }
    }
    if ($byName -and $byScore -and $byName -ne $byScore) { return $null }
    $side = $(if ($byName) { $byName } else { $byScore })
    if (-not $side) { return $null }
    $name = $(if ($side -eq 'left') { $Right.name } else { $Left.name })
    $like = @($Known | ForEach-Object { ConvertTo-PantheonPortauName $_ } | Where-Object { $_ -and (& $plain $_) -ceq (& $plain $name) } | Select-Object -Unique)
    if ($like.Count -eq 1) { $name = $like[0] }
    return (ConvertTo-PantheonPortauName $name)
}

$script:ResultReadScript = {
    param($arg)
    try {
        Add-Type -AssemblyName System.Drawing
        Import-Module (Join-Path $arg.moduleDir 'Pantheon.RelicScreen.psm1') -Force
        $arg.sides = @(foreach ($b in $arg.bitmaps) {
                # (small letters are read better at twice their size)
                $big = New-Object System.Drawing.Bitmap($b, ($b.Width * 2), ($b.Height * 2))
                try { , @(Read-PantheonRelicOcrLines -Bitmap $big) } finally { $big.Dispose() }
            })
    } catch { $arg.error = $_.Exception.Message }
    finally { foreach ($b in $arg.bitmaps) { try { $b.Dispose() } catch { } }; $arg.bitmaps = @() }
}

function Start-PantheonPortauResultRead {
    # Hands the two small pictures to a background reader, which lets them go. Game: the game they are of.
    param($Game, [object[]]$Bitmaps)
    $arg = [hashtable]::Synchronized(@{ bitmaps = $Bitmaps; moduleDir = $PSScriptRoot; sides = @(); error = '' })
    $shell = [powershell]::Create()
    [void]$shell.AddScript($script:ResultReadScript.ToString()).AddArgument($arg)
    return [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Arg = $arg; Game = $Game }
}

function Add-PantheonPortauResultRead {
    # One reading of the result screen (Sides: the left and the right side's lines). A name counts when two readings agree;
    # it is worked out once the game is over by the log, when the points are known. Gives $true once the name is set.
    param($Game, [object[]]$Sides = @(), [string]$Self, [string[]]$Known = @(), [scriptblock]$StateOf)
    $g = $Game
    if ($Sides.Count -eq 2) {
        $l = ConvertFrom-PantheonPortauResultLines -Lines @($Sides[0]); $r = ConvertFrom-PantheonPortauResultLines -Lines @($Sides[1])
        if ($l -and $r) {
            $key = "$($l.name)|$($l.points)|$($r.name)|$($r.points)"
            if ($key -ceq [string]$g['resultKey']) { $g['resultNames'] = @{ left = $l; right = $r } }
            $g['resultKey'] = $key
        }
    }
    if ($g.on -or $g['house'] -or $g['opponent'] -or -not $g['resultNames']) { return $false }
    $s = & $StateOf $g
    $g['opponent'] = Resolve-PantheonPortauOpponent -Left $g['resultNames'].left -Right $g['resultNames'].right -Self $Self -Me ([int]$s.me) -Them ([int]$s.them) -ScoreKnown ([int]$g.start -ge 0) -Known $Known
    $g['resultNames'] = $null; $g['resultKey'] = $null; $g['resultLooks'] = 2 * $script:ResultLooksMost   # no more looks; both names go, whichever it was
    return [bool]$g['opponent']
}

function Get-PantheonPortauGameRecord {
    # A game that is over, as it is kept; $null while it is played, and for one left before a card moved. -StateOf: gives a
    # game's scores (Get-PantheonPortauState of the live reading, which this module does not load).
    param($Game, [scriptblock]$StateOf)
    $g = $Game
    if (-not $g -or $g.on -or $null -eq $g['steps'] -or -not $g['steps'].Count) { return $null }
    $s = & $StateOf $g
    # A game is played out when all 13 slots are filled. One that ended before that (someone left) was neither won nor lost,
    # whatever the points stood at. (12: the first card's slot may not be known.)
    $slots = @(@($g['steps'] | Where-Object { $_.do -eq 'play' -and $_.slot -ge 0 } | ForEach-Object { [int]$_.slot }) + @([int]$g.start | Where-Object { $_ -ge 0 }) | Select-Object -Unique)
    $filled = $slots.Count + @($g['steps'] | Where-Object { $_.do -eq 'play' -and $_.slot -lt 0 }).Count
    return [ordered]@{
        startedAt = [long]$g.startedAt; opponent = $(if ($g['house']) { $null } else { ConvertTo-PantheonPortauName ([string]$g['opponent']) }); house = [bool]$g['house']
        endedAt = [long]$g.endedAt; outcome = $(if ($filled -lt 12) { 'left' } else { [string]$g.outcome }); first = $g.first; start = [int]$g.start
        me = [int]$s.me; them = [int]$s.them
        steps = @($g['steps'] | ForEach-Object {
                if ($_.do -eq 'play') { [ordered]@{ at = [long]$_.at; who = $_.who; do = 'play'; card = $_.card; slot = [int]$_.slot; suit = [int]$_.suit } } else { [ordered]@{ at = [long]$_.at; who = $_.who; do = $_.do } } })
        looks = @($g['looks'] | ForEach-Object { [ordered]@{ at = [long]$_.at; who = $_.who; cards = @($_.cards); suits = [string]$_['suits'] } })
        tips = @($g['tips'] | ForEach-Object { [ordered]@{ at = [long]$_.at; lines = @($_.lines); marks = $_.marks } })
    }
}

function Save-PantheonPortauGame {
    # Puts a game in the file of the account playing, in the place of an earlier record of the same game. A session's log
    # read again (Pantheon started anew) has the moves but not the hands: it never replaces a record with more readings.
    # Gives $true when the file was written.
    param($Settings, $Record, [int]$Keep = $script:GamesKeep)
    if (-not $Record) { return $false }
    $key = Get-PantheonPlayAccountKey -Settings $Settings
    if (-not $key) { return $false }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:GamesName -Key $key
    # (a file that is there and cannot be read throws, and is left as it is)
    $lines = @(if ([IO.File]::Exists($path)) { [IO.File]::ReadAllLines($path, $script:GamesUtf8) | Where-Object { $_ } })
    $line = $Record | ConvertTo-Json -Compress -Depth 7
    $head = '{"startedAt":' + $Record.startedAt + ','
    $had = @($lines | Where-Object { $_.StartsWith($head, [StringComparison]::Ordinal) })
    if ($had.Count) {
        if ($had[-1] -ceq $line) { return $false }
        $old = $null; try { $old = $had[-1] | ConvertFrom-Json } catch { }   # (a line cut short is replaced)
        if ($old -and $old.PSObject.Properties['forgot'] -and $old.forgot) { return $false }   # its opponent was taken out of the record
        # (a name once known is not lost to a reading of the log, which never has it)
        if ($old -and $old.PSObject.Properties['opponent'] -and $old.opponent -and $Record.Contains('opponent') -and -not $Record['opponent'] -and -not $Record['house']) { $Record['opponent'] = [string]$old.opponent; $line = $Record | ConvertTo-Json -Compress -Depth 7; if ($had[-1] -ceq $line) { return $false } }
        if ($old -and $old.PSObject.Properties['looks'] -and @($old.looks).Count -gt @($Record.looks).Count) { return $false }
    }
    $lines = @($lines | Where-Object { -not $_.StartsWith($head, [StringComparison]::Ordinal) }) + $line
    if ($lines.Count -gt $Keep) { $lines = @($lines | Select-Object -Last $Keep) }
    Write-PantheonJsonFile -Path $path -Json (($lines -join "`n") + "`n")
    Add-PantheonPortauRecord -Settings $Settings -Key $key -Record $Record
    return $true
}

function Add-PantheonPortauRecord {
    # A kept game's line in the record of who was played. One line a game: the same game again replaces its line, but a name
    # once known is not lost to a reading of the log that lacks it.
    param($Settings, [string]$Key, $Record, [int]$Keep = $script:RecordKeep)
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:RecordName -Key $Key
    $lines = @(if ([IO.File]::Exists($path)) { [IO.File]::ReadAllLines($path, $script:GamesUtf8) | Where-Object { $_ } })
    $head = '{"startedAt":' + $Record.startedAt + ','
    $row = [ordered]@{ startedAt = [long]$Record.startedAt; name = $Record['opponent']; house = [bool]$Record['house']; outcome = [string]$Record['outcome']; me = [int]$Record['me']; them = [int]$Record['them'] }
    $had = @($lines | Where-Object { $_.StartsWith($head, [StringComparison]::Ordinal) })
    if ($had.Count -and -not $row.name -and -not $row.house) { try { $old = $had[-1] | ConvertFrom-Json; $row.name = $old.name; $row.house = [bool]$old.house } catch { } }
    $line = $row | ConvertTo-Json -Compress
    if ($had.Count -and $had[-1] -ceq $line) { return }
    $lines = @($lines | Where-Object { -not $_.StartsWith($head, [StringComparison]::Ordinal) }) + $line
    if ($lines.Count -gt $Keep) { $lines = @($lines | Select-Object -Last $Keep) }
    Write-PantheonJsonFile -Path $path -Json (($lines -join "`n") + "`n")
}

function Remove-PantheonPortauRecord {
    # Takes one opponent (-Who 'name' with -Name, 'house', or 'unknown': the games whose opponent was not known) or 'all' out
    # of the record. The kept games stay to be replayed, without the name. The .prev copies go too: they hold the name.
    # Gives how many games left the record.
    param($Settings, [string]$Key, [string]$Who, [string]$Name = '')
    if ($Key -notmatch '^[0-9a-f]{64}$' -or @('name', 'house', 'unknown', 'all') -notcontains $Who -or ($Who -eq 'name' -and -not $Name)) { return 0 }
    $match = { param($N, $H) $Who -eq 'all' -or ($Who -eq 'house' -and $H) -or ($Who -eq 'unknown' -and -not $H -and -not $N) -or ($Who -eq 'name' -and -not $H -and $N -and [string]::Equals([string]$N, $Name, [StringComparison]::OrdinalIgnoreCase)) }
    $gone = 0
    foreach ($file in @(@($script:GamesName, 'opponent'), @($script:RecordName, 'name'))) {
        $path = Get-PantheonAccountStorePath -Settings $Settings -Name $file[0] -Key $Key
        if (-not [IO.File]::Exists($path)) { continue }
        $out = New-Object System.Collections.ArrayList; $changed = $false
        foreach ($line in [IO.File]::ReadAllLines($path, $script:GamesUtf8)) {
            if (-not $line) { continue }
            $o = $null; try { $o = $line | ConvertFrom-Json } catch { }
            $has = $o -and $o.PSObject.Properties[$file[1]] -and $o.PSObject.Properties['house']
            if (-not $has -or ($o.PSObject.Properties['forgot'] -and $o.forgot) -or -not (& $match $o.($file[1]) ([bool]$o.house))) { [void]$out.Add($line); continue }
            $changed = $true
            if ($file[1] -eq 'name') { $gone++; continue }
            # (as text, so that the rest of the line stays as it was written)
            [void]$out.Add([regex]::new('^(\{"startedAt":\d+,)"opponent":(?:null|"(?:[^"\\]|\\.)*"),').Replace($line, '$1"forgot":true,"opponent":null,', 1))
        }
        if ($changed) { Write-PantheonJsonFile -Path $path -Json $(if ($out.Count) { (@($out) -join "`n") + "`n" } else { '' }) }
        if ($changed -and [IO.File]::Exists($path + '.prev')) { [IO.File]::Delete($path + '.prev') }
    }
    return $gone
}

function Get-PantheonPortauRecordJson {
    # The record of an account as one JSON list, oldest first; a line that is not whole is left out.
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return '[]' }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:RecordName -Key $Key
    if (-not [IO.File]::Exists($path)) { return '[]' }
    return '[' + (@([IO.File]::ReadAllLines($path, $script:GamesUtf8) | Where-Object { $_ -match '^\{"startedAt":\d+,"name":.*"them":-?\d+\}$' }) -join ',') + ']'
}

function Update-PantheonPortauGames {
    # At every look at the log (half a second): the games that are over are kept, each once, and once more when the
    # opponent's name comes from the result screen after that.
    param($Settings, $Live, [scriptblock]$StateOf)
    if (-not $Live) { return }
    $over = @()
    if ($Live['portauOver'] -and $Live['portauOver'].Count) { $over = @($Live['portauOver']); $Live['portauOver'].Clear() }
    if ($Live['portau'] -and -not $Live['portau'].on) { $over += $Live['portau'] }
    foreach ($g in $over) {
        $as = 'as:' + [string]$g['opponent']
        if ([string]$g['kept'] -ceq $as) { continue }
        $g['kept'] = $as   # (first, so that a failure is told once, not at every look)
        [void](Save-PantheonPortauGame -Settings $Settings -Record (Get-PantheonPortauGameRecord -Game $g -StateOf $StateOf))
    }
}

function Get-PantheonPortauGamesJson {
    # The kept games of an account as one JSON list, oldest first ('[]' when there are none). A line that is not whole is
    # left out.
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return '[]' }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:GamesName -Key $Key
    if (-not [IO.File]::Exists($path)) { return '[]' }
    return '[' + (@([IO.File]::ReadAllLines($path, $script:GamesUtf8) | Where-Object { $_ -match '^\{"startedAt":\d+,.*\]\}$' }) -join ',') + ']'
}

Export-ModuleMember -Function Get-PantheonPortauResultParts, Test-PantheonPortauResultDue, ConvertFrom-PantheonPortauResultLines, Resolve-PantheonPortauOpponent, Start-PantheonPortauResultRead, Add-PantheonPortauResultRead, Add-PantheonPortauLook, Get-PantheonPortauCardMarks, Get-PantheonPortauGameRecord, Save-PantheonPortauGame, Add-PantheonPortauRecord, Update-PantheonPortauGames, Get-PantheonPortauGamesJson, Get-PantheonPortauRecordJson, Remove-PantheonPortauRecord
