# Pantheon.PortauKeep.psm1: keeps small pictures of the cards at a Portau table until the reader is proven, with what was read in
# them, so the card reader can be measured and improved on real cards. A development build only: the helper loads this
# from tools\, which is never packed for players (as it does the Duviri roll recorder).
#
# (2026-12-25, asked: "The portau coach needs to read the board and hands more accurately and more consistently.")
# What is kept, in <data folder>\dev-logwatch\portau\:
#   <ms>-mine.png, <ms>-theirs.png   the strip the cards of one hand lie in (nothing when no card is found there)
#   <ms>-board.png                   the row of 13 slots
#   looks.jsonl                      a line for each picture: its place in the game's window, what was read (read: this
#                                    look alone; shown: with the looks before it) and how surely, and what the coach had
#                                    settled on; and a line for each card the log names as played
# Never the whole window: the squad, the chat and the names at the table lie outside these strips.
# When: a hand or the board reads differently than at the look before (that is what a flicker is), a card is unread (every
# 3 seconds at most), and otherwise every 10 seconds. Each of these gets its line; a picture only when none was kept of the
# same reading in the last 20 seconds. (2026-12-25, the owner's first game with it: a hand whose reading flickered was
# pictured at every look, 120 pictures in 74 seconds, and with the 60 MB full nothing more was kept, lines included.)
# At most 30 MB of pictures a game and 60 MB in all: with that there no new picture is kept, the older ones stay (it was:
# the oldest go). The lines go on, until looks.jsonl is 10 MB.
# Gone again: on hold, never by age for now (it was 3 days; 2026-12-25, the owner: no screen reading may get worse): the
# pictures stay until they are packed into labelled cards and checked, or the reader is proven in play (the list of
# proven readers in helper\Pantheon.PictureData.psm1). Then: 3 again. Clear-PantheonPortauKeep
# (tools\Measure-PortauCards.ps1 -Delete) removes the lot. Nothing is sent anywhere.

$script:KeepUtf8 = New-Object System.Text.UTF8Encoding($false)
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking
$script:KeepDays = Get-PantheonPictureDays -Kind 'portau' -Days 3   # no end while its reader is not proven: see "Gone again" above
$script:KeepMaxBytes = 60MB
$script:KeepMaxGameBytes = 30MB
$script:KeepMaxLines = 10MB
$script:KeepSameMs = 20000

function New-PantheonPortauKeep {
    # The recorder's state for one folder; old pictures go at once.
    param([Parameter(Mandatory = $true)][string]$Root)
    $k = @{ root = $Root; game = [long]0; count = 0; moves = 0; last = @{}; at = @{}; unreadAt = @{}; seen = @{}; bytes = [long]0; total = [long]0 }
    [void](Clear-PantheonPortauKeep -Root $Root -OlderThanDays $script:KeepDays)
    return $k
}

function Clear-PantheonPortauKeep {
    # Removes the kept pictures older than so many days (0: all of them) and gives how many went. The list of looks keeps
    # the lines whose picture is still there; with none left the folder goes too. Only this recorder's own files.
    param([Parameter(Mandatory = $true)][string]$Root, [double]$OlderThanDays = 0)
    if (-not [IO.Directory]::Exists($Root)) { return 0 }
    $gone = 0; $limit = [DateTimeOffset]::UtcNow.AddDays(-$OlderThanDays).ToUnixTimeMilliseconds()
    foreach ($f in [IO.Directory]::GetFiles($Root, '*.png')) {
        $m = [regex]::Match([IO.Path]::GetFileName($f), '^(\d{13})-(?:mine|theirs|board)\.png$')
        if ($m.Success -and ($OlderThanDays -le 0 -or [long]$m.Groups[1].Value -lt $limit)) { [IO.File]::Delete($f); $gone++ }
    }
    $list = Join-Path $Root 'looks.jsonl'
    if ([IO.File]::Exists($list)) {
        $keep = @(if ($OlderThanDays -gt 0) { foreach ($l in [IO.File]::ReadAllLines($list)) { $m = [regex]::Match($l, '^\{"at":(\d+)'); if ($m.Success -and [long]$m.Groups[1].Value -ge $limit) { $l } } })
        if ($keep.Count) { [IO.File]::WriteAllLines($list, [string[]]$keep, $script:KeepUtf8) } else { [IO.File]::Delete($list) }
    }
    if (-not [IO.Directory]::GetFileSystemEntries($Root).Length) { [IO.Directory]::Delete($Root) }
    return $gone
}

function Get-PantheonPortauStrip {
    # The strip of a window this size to keep for one part of the table, as left, top, width, height in the window's own
    # pixels, cut to the part that was pictured; $null when there is nothing to keep. A hand: from a card's width left of
    # its first card to a card's width right of its last, a little above and below them. The player's own hand begins a
    # tenth of a card left of the first (2026-12-25: with the chat open to type, the names of who is in it stood right
    # beside the hand, and a whole card's width took them in).
    param([string]$Kind, [object[]]$Cards, [int]$Width, [int]$Height, [int]$Left, [int]$Top, [int]$Right, [int]$Bottom)
    if ($Kind -eq 'board') {
        $x0 = $Width / 2 - 0.83 * $Height; $x1 = $Width / 2 + 0.83 * $Height; $y0 = 0.385 * $Height; $y1 = 0.585 * $Height
    } else {
        if (-not @($Cards).Count) { return $null }
        $a = ($Cards | Measure-Object -Property X -Minimum -Maximum); $b = ($Cards | Measure-Object -Property Y -Minimum -Maximum)
        $w = [double]@($Cards)[0].W; $h = [double]($Cards | Measure-Object -Property H -Maximum).Maximum
        $x0 = $a.Minimum - $(if ($Kind -eq 'mine') { 0.1 } else { 1 }) * $w; $x1 = $a.Maximum + 2 * $w; $y0 = $b.Minimum - 0.12 * $h; $y1 = $b.Maximum + 1.12 * $h
    }
    $x0 = [Math]::Max($Left, [Math]::Floor($x0)); $y0 = [Math]::Max($Top, [Math]::Floor($y0))
    $x1 = [Math]::Min($Right, [Math]::Ceiling($x1)); $y1 = [Math]::Min($Bottom, [Math]::Ceiling($y1))
    if ($x1 - $x0 -lt 8 -or $y1 - $y0 -lt 8) { return $null }
    return [int[]]@($x0, $y0, ($x1 - $x0), ($y1 - $y0))
}

function Get-PantheonPortauKeepReason {
    # Why this look at one part of the table is worth keeping ('changed', 'unread', 'steady'), or '' when it is not.
    # Notes the look in the state.
    param($Keep, [string]$Kind, [string]$Read, [long]$NowMs)
    $why = ''
    if ($Keep.last[$Kind] -ne $Read) { $why = 'changed' }
    elseif ($Read -match '\?' -and $NowMs - [long]$Keep.unreadAt[$Kind] -ge 3000) { $why = 'unread' }
    elseif ($NowMs - [long]$Keep.at[$Kind] -ge 10000) { $why = 'steady' }
    $Keep.last[$Kind] = $Read
    if ($why) { $Keep.at[$Kind] = $NowMs; if ($Read -match '\?') { $Keep.unreadAt[$Kind] = $NowMs } }
    return $why
}

function Save-PantheonPortauLook {
    # One look at the table: what is worth keeping of it is written. Bitmap: the part of the window at Part (a rectangle),
    # Area: the window's size, Reading: what was read in it, HandsRead: whether the hands were read at this look.
    # Gives how many pictures were written.
    param($Keep, $Bitmap, $Part, $Area, $Reading, [bool]$HandsRead, $Game, [long]$NowMs)
    if ([long]$Game.startedAt -ne [long]$Keep.game) {
        $Keep.game = [long]$Game.startedAt; $Keep.count = 0; $Keep.moves = 0; $Keep.last = @{}; $Keep.at = @{}; $Keep.unreadAt = @{}
        [void](Clear-PantheonPortauKeep -Root $Keep.root -OlderThanDays $script:KeepDays)
        $Keep.seen = @{}; $Keep.bytes = [long]0; $Keep.total = [long]0
        if ([IO.Directory]::Exists($Keep.root)) {
            foreach ($f in [IO.Directory]::GetFiles($Keep.root, '*.png')) { $Keep.total += (New-Object IO.FileInfo $f).Length }
        }
    }
    $lines = New-Object System.Collections.ArrayList; $written = 0
    foreach ($kind in 'mine', 'theirs', 'board') {
        if ($kind -ne 'board' -and -not $HandsRead) { continue }
        $cards = @(if ($kind -eq 'mine') { $Reading.Mine } elseif ($kind -eq 'theirs') { $Reading.Theirs })
        $read = $(if ($kind -eq 'board') { @($Reading.Board | ForEach-Object { if ($_ -eq 'joker') { 'JK' } elseif ($_) { 'x' } else { '-' } }) -join ',' } else { @($cards | ForEach-Object { $_.Raw }) -join ',' })
        $why = Get-PantheonPortauKeepReason -Keep $Keep -Kind $kind -Read $read -NowMs $NowMs
        if (-not $why) { continue }
        $line = [ordered]@{ at = $NowMs; game = [long]$Keep.game; kind = $kind; why = $why; read = $read; turn = [int]$Reading.Turn; coachTurn = $Game['screenTurn'] }
        if ($kind -ne 'board') {
            $line.near = @($cards | ForEach-Object { [int]$_.Distance }); $line.margin = @($cards | ForEach-Object { [Math]::Round([double]$_.Margin, 1) })
            $line.shown = @($cards | ForEach-Object { $_.Rank }) -join ','
            $line.settled = @($(if ($kind -eq 'mine') { $Game.mine } else { $Game.theirs }) | Where-Object { $null -ne $_ }) -join ','
        } else { $line.settled = @($Game['screenBoard'] | ForEach-Object { if ($_ -eq 'joker') { 'JK' } elseif ($_) { 'x' } else { '-' } }) -join ',' }
        $r = Get-PantheonPortauStrip -Kind $kind -Cards $cards -Width $Area.Width -Height $Area.Height -Left $Part.X -Top $Part.Y -Right ($Part.X + $Bitmap.Width) -Bottom ($Part.Y + $Bitmap.Height)
        $same = $kind + ' ' + $read
        if ($r -and $Keep.bytes -lt $script:KeepMaxGameBytes -and $Keep.total -lt $script:KeepMaxBytes -and (-not $Keep.seen.ContainsKey($same) -or $NowMs - [long]$Keep.seen[$same] -ge $script:KeepSameMs)) {
            $Keep.seen[$same] = $NowMs
            if (-not [IO.Directory]::Exists($Keep.root)) { [void][IO.Directory]::CreateDirectory($Keep.root) }
            $path = Join-Path $Keep.root ('{0}-{1}.png' -f $NowMs, $kind)
            $cut = $Bitmap.Clone((New-Object System.Drawing.Rectangle ($r[0] - $Part.X), ($r[1] - $Part.Y), $r[2], $r[3]), $Bitmap.PixelFormat)
            try { $cut.Save($path, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $cut.Dispose() }
            $line.left = $r[0]; $line.top = $r[1]; $line.width = [int]$Area.Width; $line.height = [int]$Area.Height
            $n = (New-Object IO.FileInfo $path).Length
            $Keep.bytes += $n; $Keep.total += $n; $Keep.count++; $written++
        }
        [void]$lines.Add((ConvertTo-Json -InputObject $line -Compress))
    }
    while ([int]$Keep.moves -lt @($Game.moves).Count) {
        $mv = @($Game.moves)[[int]$Keep.moves]; $Keep.moves++
        [void]$lines.Add((ConvertTo-Json -InputObject ([ordered]@{ at = $NowMs; game = [long]$Keep.game; kind = 'played'; who = [string]$mv.who; card = [string]$mv.card; slot = [int]$mv.slot; playedAt = [long]$mv.at }) -Compress))
    }
    if ($lines.Count) {
        if (-not [IO.Directory]::Exists($Keep.root)) { [void][IO.Directory]::CreateDirectory($Keep.root) }
        $list = New-Object IO.FileInfo (Join-Path $Keep.root 'looks.jsonl')
        # (A picture's own line is always written: without it the picture teaches nothing.)
        if ($written -or -not $list.Exists -or $list.Length -lt $script:KeepMaxLines) { [IO.File]::AppendAllText($list.FullName, (@($lines) -join "`n") + "`n", $script:KeepUtf8) }
    }
    return $written
}

Export-ModuleMember -Function New-PantheonPortauKeep, Clear-PantheonPortauKeep, Get-PantheonPortauStrip, Get-PantheonPortauKeepReason, Save-PantheonPortauLook
