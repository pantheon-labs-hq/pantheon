# Pantheon: toasts over the game (plan 46 C6, session s59). Windows PowerShell 5.1.
#
# The owner's rule: the overlay is only for mission notifications (a teammate downed, a mini-boss spawned, Black Rain,
# and the health and reactant alerts). Each one is a short line in a dark box near the top middle of the Warframe
# window, for a few seconds, at most three at a time. The window cannot be clicked (clicks go through to the game),
# never takes the keyboard, has no taskbar button, and draws nothing else. It does not touch the game: it is an
# ordinary window of Pantheon's own above it (a game in exclusive full screen hides it; borderless windowed shows it).
# Like the update window it runs on its own thread and talks to the helper only through a synchronized table: the
# helper adds toasts to Box.Queue (@{ text; kind }) and sets Box.Area (the game's picture area on the screen).
# (s59) The one other thing it draws: while the player is at a Portau table, the advice for the turn (Box.Panel, a
# few lines the helper refreshes; Box.PanelAt when it last did) in a box at the top middle, above the other side's
# cards. It goes when the helper stops refreshing it.
# (2026-12-11, the owner's ask) And in a mission with bosses, a small gauge at the left edge: the chance of a boss in the
# next 10 seconds (Box.Gauge: @{ pct; at; curve }, Box.GaugeAt): since 2026-12-12 a ring with the percentage inside (the
# owner's ask; the bar and the strip of how the chance rises are gone, the curve is still sent). It goes when the helper stops refreshing it.
# (2026-12-12, the owner's ask) And in a Kuva survival, a ring beside each running Kuva siphon's block in the objective
# panel with its health left (Box.Siphons: @(@{ pct; y }), y the block's number in 1080-high rows; Box.SiphonsAt). They
# go when the helper stops refreshing them.
# (2026-12-12, the owner's ask) And in a survival, "Time Left: N:NN" beside life support's percentage (Box.LifeLeft:
# @{ text; x; y }, the percentage's place in 1080-high rows; Box.LifeLeftAt).
# (2026-12-12, the owner's ask) Boss notifications are not toasts at the top: each slides out to the right of the boss
# chance ring, stays 6 s and slides back in (the ring shows at 100% meanwhile if the helper has stopped sending it).
# Black Rain the same (Box.Rain, Box.RainAt): its ring under the boss one, its notifications sliding out from it.
# (2026-12-14/15, the owner: "more resilient to freezing") Times are counted on this thread: a piece's data can carry
# clocks (Resolve-PantheonOverlayClocks), and Box.Beat (set by the helper each time it looks at the log) tells a busy
# helper from one that has stopped sending: while the beat is old the pieces are kept instead of taken away.

Set-StrictMode -Version 2.0

# The overlay's parts that need no window: plain functions. This one block makes them known twice: on the overlay's
# own thread before its script starts (Start-PantheonOverlay), and here in the module, where the suite's checks call
# them as they are. (2026-12-15: two checks used to take such code out of this file's text and run the text. No
# script of the project runs text as code: security software takes that for a loader. The suite has a rule for it.)
$script:OverlayParts = {
    # (2026-12-15, the owner: "more resilient to freezing") A piece's clocks, counted on the overlay's own thread so
    # its times keep going while the helper is busy. Data.clocks: @(@{ field; text ('up for {t}'); from or to (Unix ms);
    # after (the text once "to" has passed); up ($true: the seconds rounded up); span (ms: the field is then the share of
    # the span still to go, 0 to 1, not a text) }). Returns the data with those fields filled (a copy), or the data as
    # it is when it has no clocks.
    function Resolve-PantheonOverlayClocks {
        param($Data, [long]$NowMs)
        if (-not $Data -or -not $Data['clocks']) { return $Data }
        $out = @{}; foreach ($k in @($Data.Keys)) { $out[$k] = $Data[$k] }
        foreach ($ck in @($Data['clocks'])) {
            if (-not $ck -or -not $ck['field']) { continue }
            $secs = $(if ($ck['to']) { ([long]$ck['to'] - $NowMs) / 1000.0 } else { ($NowMs - [long]$ck['from']) / 1000.0 })
            if ($ck['span']) { $out[[string]$ck['field']] = [Math]::Max(0.0, [Math]::Min(1.0, $secs * 1000.0 / [double]$ck['span'])); continue }
            if ($ck['to'] -and $secs -le 0 -and $ck['after']) { $out[[string]$ck['field']] = [string]$ck['after']; continue }
            $secs = [Math]::Max(0, $(if ($ck['up']) { [Math]::Ceiling($secs) } else { [Math]::Round($secs) }))
            $out[[string]$ck['field']] = ([string]$ck['text']).Replace('{t}', ('{0}:{1:00}' -f [int][Math]::Floor($secs / 60), [int]($secs % 60)))
        }
        return $out
    }
    # A ring's repaint key: the ring is drawn anew only when this changes, so everything that changes the picture is
    # in it. BoxHeight: for the ring under the boss's, the height of the box above it (it moves down under a long
    # warning); '' for the boss's own. (2026-12-14: with the + outside its brackets, -f took its values before the
    # +, the key threw at every tick and the rings drew nothing.)
    function Get-PantheonOverlayGaugeKey {
        param($Data, $AreaHeight, $X0, $BoxHeight)
        return ('{0}|{1}|{2}|{3}|{4}|{5}|{7}|{8}|{9}|{6}' -f $Data['pct'], $Data['title'], $Data['sub'], $Data['note'], $AreaHeight, $X0, $BoxHeight, $Data['label'], ((@($Data['colour']) -join ',') + [string]$Data['state']), $(if ($Data['inner']) { $Data['inner']['pct'] } else { '' }))
    }
    # (2026-12-22, the owner: "I want the boss/rain overlay to move below voice participants when there's a discord
    # overlay active") Where the boss ring goes (the Black Rain ring under it as before), on the screen, in pixels.
    # -Area: the game's picture @(x, y, w, h). -Discord: Discord's overlay windows over it, each @(x, y, w, h), or none.
    # -Left: the rings' usual left edge (1.2% in, or a Racket's GaugeX). -Width, -Height: the box the two rings take
    # together. -Others: our own windows already at the left that a moved ring must keep clear of (the siphon rings, life
    # support's time), each @(x, y, w, h). -State: a table kept between calls (the place shown and since when another
    # was wanted). Returns @{ left; top; why }.
    # - No Discord window over the rings' usual place (none, beside it, above or below it, on another screen): the usual
    #   place, 40% down, exactly. A window that covers most of the game (more than 40% of it) is not a voice list: left out.
    # - Over it: the boss ring's top a small gap under the window's bottom, below our other windows there too.
    # - No room under it (the two rings would leave the game's picture): beside it, right of the window at the usual
    #   height; no room there either: the usual place ("no room": the rings then sit over the list, as before).
    # - Moving away from a window that covers the rings is at once (the list grew, or came). Any other move (the list
    #   shrank or went) waits until that other place has been wanted for 20 s, so a list that hides for a few seconds (seen:
    #   6 to 18 s) does not move them up and down again (2026-12-23, the lead: 20 s, from a watch of the real window).
    # - (2026-12-23) -Hidden: no ring is shown (the overlay tells this each tick it shows none). The place kept goes with
    #   them, so the next ring takes its place at once from what covers it then, not the old moved place for 20 s.
    function Get-PantheonOverlayRingPlace {
        param($Area, $Discord, [double]$Left, [double]$Width, [double]$Height, $Others = @(), $State, [long]$NowMs, [switch]$Hidden)
        if ($Hidden) { if ($null -ne $State) { $State['left'] = $null; $State['top'] = $null; $State['why'] = $null; $State['since'] = $null }; return $null }
        $ax = [double]$Area[0]; $ay = [double]$Area[1]; $aw = [double]$Area[2]; $ah = [double]$Area[3]
        # One rectangle given alone (four numbers) is a list of one.
        if ($null -ne $Discord -and @($Discord).Count -eq 4 -and -not (@($Discord)[0] -is [array])) { $Discord = @(, @($Discord)) }
        if ($null -ne $Others -and @($Others).Count -eq 4 -and -not (@($Others)[0] -is [array])) { $Others = @(, @($Others)) }
        $gap = [Math]::Round(8 * $ah / 1080.0)
        $baseTop = [Math]::Round($ay + $ah * 0.40); $baseLeft = [Math]::Round($Left)
        $hits = { param($r, [double]$x, [double]$y)
            ([double]$r[0] -lt $x + $Width) -and ([double]$r[0] + [double]$r[2] -gt $x) -and ([double]$r[1] -lt $y + $Height) -and ([double]$r[1] + [double]$r[3] -gt $y) }
        $lists = @(foreach ($d in @($Discord)) {
            if ($null -eq $d -or @($d).Count -ne 4 -or [double]$d[2] -le 0 -or [double]$d[3] -le 0) { continue }
            if ([double]$d[2] * [double]$d[3] -gt 0.4 * $aw * $ah) { continue }
            ,@([double]$d[0], [double]$d[1], [double]$d[2], [double]$d[3])
        })
        $want = @{ left = $baseLeft; top = $baseTop; why = 'usual' }
        $over = @($lists | Where-Object { & $hits $_ $baseLeft $baseTop })
        if ($over.Count) {
            $block = @($lists) + @(foreach ($o in @($Others)) { if ($null -ne $o -and @($o).Count -eq 4) { ,@([double]$o[0], [double]$o[1], [double]$o[2], [double]$o[3]) } })
            $top = $baseTop
            for ($i = 0; $i -lt 8; $i++) {
                $moved = $false
                foreach ($b in $block) { if (& $hits $b $baseLeft $top) { $top = [Math]::Max($top, [double]$b[1] + [double]$b[3] + $gap); $moved = $true } }
                if (-not $moved) { break }
            }
            if ($top + $Height -le $ay + $ah - $gap -and -not @($block | Where-Object { & $hits $_ $baseLeft $top }).Count) { $want = @{ left = $baseLeft; top = $top; why = 'under Discord' } }
            else {
                $side = $baseLeft
                foreach ($d in $over) { $side = [Math]::Max($side, [double]$d[0] + [double]$d[2] + $gap) }
                if ($side + $Width -le $ax + $aw - $gap -and -not @($block | Where-Object { & $hits $_ $side $baseTop }).Count) { $want = @{ left = $side; top = $baseTop; why = 'beside Discord' } }
                else { $want = @{ left = $baseLeft; top = $baseTop; why = 'no room' } }
            }
        }
        if ($null -eq $State) { return $want }
        if ($null -eq $State['top']) { $State['left'] = $want.left; $State['top'] = $want.top; $State['why'] = $want.why; $State['since'] = $null; return $want }
        if ($State['left'] -eq $want.left -and $State['top'] -eq $want.top) { $State['why'] = $want.why; $State['since'] = $null; return $want }
        $covered = @($lists | Where-Object { & $hits $_ ([double]$State['left']) ([double]$State['top']) }).Count -gt 0
        if (-not $covered) {
            if ($null -eq $State['since']) { $State['since'] = $NowMs }
            if ($NowMs - [long]$State['since'] -lt 20000) { return @{ left = $State['left']; top = $State['top']; why = [string]$State['why'] } }
        }
        $State['left'] = $want.left; $State['top'] = $want.top; $State['why'] = $want.why; $State['since'] = $null
        return $want
    }
    # (2026-12-15, asked) A booster's time left under its circle, counted on the overlay's thread: "2d 5h", "5h 07m",
    # "12:34"; "mission" for one that lasts the rest of the mission (To 0), "ended" once it has run out.
    function Format-PantheonOverlayBoostTime {
        param([long]$To, [long]$NowMs)
        if ($To -le 0) { return 'mission' }
        $secs = [long][Math]::Ceiling(($To - $NowMs) / 1000.0)
        if ($secs -le 0) { return 'ended' }
        $d = [long][Math]::Floor($secs / 86400); $h = [long][Math]::Floor(($secs % 86400) / 3600); $m = [long][Math]::Floor(($secs % 3600) / 60); $sx = $secs % 60
        if ($d -gt 0) { return ('{0}d {1}h' -f $d, $h) }
        if ($h -gt 0) { return ('{0}h {1:00}m' -f $h, $m) }
        return ('{0}:{1:00}' -f $m, $sx)
    }
    # (2026-12-17, review of 2026-12-15) The brushes, pens and string formats a window's drawing makes are kept in a
    # bag (an ArrayList) and let go together when the drawing ends, also when it fails: made inline, each paint left
    # them for the garbage collector, and the overlay's GDI handles climbed through a long mission. The look is the same.
    function New-PantheonOverlayBrush {
        param($Bag, $Color)
        $o = New-Object System.Drawing.SolidBrush $Color; [void]$Bag.Add($o); return $o
    }
    function New-PantheonOverlayPen {
        param($Bag, $Color, [single]$Width = 1)
        $o = New-Object System.Drawing.Pen $Color, $Width; [void]$Bag.Add($o); return $o
    }
    function New-PantheonOverlayFormat {
        param($Bag)
        $o = New-Object System.Drawing.StringFormat; [void]$Bag.Add($o); return $o
    }
    function Clear-PantheonOverlayBag {
        param($Bag)
        if (-not $Bag) { return }
        foreach ($o in @($Bag)) { try { $o.Dispose() } catch { } }
        $Bag.Clear()
    }
    # (2026-12-17) The booster column's size in 1080-high rows. It keeps to its band (Top, below the kill box when that
    # shows, to Bottom 790): every circle, text and gap at 0.82 of their first size, smaller together when more rows
    # are wanted, to no less than 0.5. Past that the column is cut: as many rows as fit at 0.5, the last of them saying
    # "+N more" for the circles left out. Returns @{ fit (the size), rows (the rows drawn, the "+N more" one included),
    # cut; height (in 1080-high rows) }.
    function Get-PantheonOverlayBoostFit {
        param([int]$Rows, [double]$Top, [double]$Bottom = 790)
        $want = [Math]::Max(1, $Rows); $room = [Math]::Max(1.0, $Bottom - $Top)
        $fit = [Math]::Min(0.82, $room / (76.0 * $want + 8))
        if ($fit -ge 0.5) { return @{ fit = $fit; rows = $want; cut = $false; height = (76.0 * $want + 8) * $fit } }
        # Two rows at least (one circle and the "+N more"), smaller than 0.5 only when even those do not fit.
        $fitRows = [Math]::Max(2, [int][Math]::Floor(($room / 0.5 - 8) / 76.0))
        $fit = [Math]::Min(0.5, $room / (76.0 * $fitRows + 8))
        return @{ fit = $fit; rows = $fitRows; cut = $true; height = (76.0 * $fitRows + 8) * $fit }
    }
}
. $script:OverlayParts

$script:OverlayScript = {
    param($Box)
    # The time-left box's place in 1080-high rows (x, y, width, height) from the percentage's place.
    function Get-PantheonOverlayLifeRect { param([int]$X, [int]$Y) return @(($X + 46), ($Y - 3), 118, 21) }
    # (2026-12-15) A piece that cannot be drawn must not take the others with it, nor fail unseen: an error in a tick or
    # in a window's drawing ends it there and shows nowhere (the rings drew nothing for 44 minutes on 2026-12-14). Each
    # piece runs in its own try; what went wrong is left in Box.Faults, each different error once, for the helper to
    # tell (Read-PantheonOverlayErrors). Hide: the piece's window, taken away (left up, it would go on showing what was
    # true before: a clock standing still); it comes back by itself once it can be worked out again.
    function Add-PantheonOverlayFault {
        param($Box, [string]$Piece, $Err, $Hide = $null)
        try {
            if ($Hide -and $Hide.Visible) { $Hide.Hide() }
            $text = $Piece + ': ' + [string]$Err.Exception.Message
            $ii = $Err.InvocationInfo
            if ($ii) { $ln = ([string]$ii.Line).Trim(); if ($ln.Length -gt 120) { $ln = $ln.Substring(0, 120) + '...' }; $text += " (line $($ii.ScriptLineNumber): $ln)" }
            if ($Box.FaultSeen.ContainsKey($text) -or $Box.FaultSeen.Count -ge 50) { return }
            $Box.FaultSeen[$text] = 1; [void]$Box.Faults.Add($text)
        } catch { }
    }
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        # (2026-12-20) First, before any window: an error in a handler (above all once this thread's pipeline is stopped)
        # is noted in Box and never shows Windows Forms' "Unhandled exception" box (helper\PantheonFormThreadGuard.cs).
        if ('Pantheon.FormThreadGuard' -as [type]) { [Pantheon.FormThreadGuard]::Install($Box) }
        if (-not ('Pantheon.ToastForm' -as [type])) {
            # On top, never active, no taskbar button, and clicked through: WS_EX_TOPMOST | TOOLWINDOW | LAYERED |
            # TRANSPARENT | NOACTIVATE.
            Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
namespace Pantheon {
    public class ToastForm : System.Windows.Forms.Form {
        public ToastForm() { this.SetStyle(System.Windows.Forms.ControlStyles.OptimizedDoubleBuffer | System.Windows.Forms.ControlStyles.AllPaintingInWmPaint, true); }
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override System.Windows.Forms.CreateParams CreateParams {
            get { System.Windows.Forms.CreateParams p = base.CreateParams; p.ExStyle |= 0x08 | 0x80 | 0x80000 | 0x20 | 0x08000000; return p; }
        }
    }
}
'@
        }
        $form = New-Object Pantheon.ToastForm
        $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $form.ShowInTaskbar = $false
        $form.TopMost = $true
        $form.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $form.TransparencyKey = $form.BackColor
        $form.Size = New-Object System.Drawing.Size 10, 10
        $shown = New-Object System.Collections.ArrayList   # @{ text; kind; until }
        $panel = New-Object Pantheon.ToastForm
        $panel.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $panel.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $panel.ShowInTaskbar = $false
        $panel.TopMost = $true
        $panel.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $panel.TransparencyKey = $panel.BackColor
        $panel.Size = New-Object System.Drawing.Size 10, 10
        $panelBox = @{ text = ''; lines = @(); h = @() }
        # (2026-12-18) The relic reward screen's reading (Box.Relic), beside the reward cards.
        $relicF = New-Object Pantheon.ToastForm
        $relicF.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $relicF.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $relicF.ShowInTaskbar = $false
        $relicF.TopMost = $true
        $relicF.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $relicF.TransparencyKey = $relicF.BackColor
        $relicF.Size = New-Object System.Drawing.Size 10, 10
        $relicBox = @{ key = ''; data = $null; px = 0; font = $null; small = $null; rowH = 0 }
        $gauge = New-Object Pantheon.ToastForm
        $gauge.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $gauge.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $gauge.ShowInTaskbar = $false
        $gauge.TopMost = $true
        $gauge.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $gauge.TransparencyKey = $gauge.BackColor
        $gauge.Size = New-Object System.Drawing.Size 10, 10
        $gaugeBox = @{ key = ''; data = $null; px = 0; small = $null; big = $null; name = 'boss'; slot = 0; title = 'Boss'; color = [System.Drawing.Color]::FromArgb(255, 214, 170, 72) }
        # (2026-12-12, the owner's ask: "all the same things for black rain") The Black Rain ring, under the boss one.
        $rainG = New-Object Pantheon.ToastForm
        $rainG.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $rainG.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $rainG.ShowInTaskbar = $false
        $rainG.TopMost = $true
        $rainG.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $rainG.TransparencyKey = $rainG.BackColor
        $rainG.Size = New-Object System.Drawing.Size 10, 10
        $rainBox = @{ key = ''; data = $null; px = 0; small = $null; big = $null; name = 'rain'; slot = 1; title = 'Black Rain'; color = [System.Drawing.Color]::FromArgb(255, 150, 120, 230) }
        $gauge.Tag = $gaugeBox; $rainG.Tag = $rainBox
        # (2026-12-22) Discord's overlay windows as last looked at (once a second while a ring shows), the rings' place
        # kept between ticks (Get-PantheonOverlayRingPlace), and what the looks cost (Box.DiscordLook: n, ms, maxMs).
        $discordBox = @{ at = [long]0; rects = @(); state = @{}; n = 0; ms = 0.0; maxMs = 0.0 }
        $rings = New-Object Pantheon.ToastForm
        $rings.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $rings.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $rings.ShowInTaskbar = $false
        $rings.TopMost = $true
        $rings.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $rings.TransparencyKey = $rings.BackColor
        $rings.Size = New-Object System.Drawing.Size 10, 10
        # top: the form's top in 1080-high rows; k: pixels per row; font for the percentages.
        $ringBox = @{ key = ''; data = @(); k = 1.0; top = 200; px = 0; font = $null }
        $life = New-Object Pantheon.ToastForm
        $life.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $life.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $life.ShowInTaskbar = $false
        $life.TopMost = $true
        $life.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $life.TransparencyKey = $life.BackColor
        $life.Size = New-Object System.Drawing.Size 10, 10
        $lifeBox = @{ key = ''; text = ''; px = 0; font = $null }
        # (2026-12-13, the owner's ask) A vault Joker's code: its reels as last seen (Box.Joker: @{ img; key }, Box.JokerAt).
        $joker = New-Object Pantheon.ToastForm
        $joker.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $joker.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $joker.ShowInTaskbar = $false
        $joker.TopMost = $true
        $joker.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $joker.TransparencyKey = $joker.BackColor
        $joker.Size = New-Object System.Drawing.Size 10, 10
        $jokerBox = @{ key = ''; img = $null; px = 0; font = $null; small = $null; mode = $null; left = 1.0 }
        # (2026-12-15, asked) The running boosters: a column of circles at the right edge, each with the game's
        # icon, its multiplier and its time left under it (Box.Boosts: @(@{ icon (a file); short; mult; to; ring });
        # Box.BoostsAt). The times are counted here.
        $boostF = New-Object Pantheon.ToastForm
        $boostF.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $boostF.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $boostF.ShowInTaskbar = $false
        $boostF.TopMost = $true
        $boostF.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $boostF.TransparencyKey = $boostF.BackColor
        $boostF.Size = New-Object System.Drawing.Size 10, 10
        # k: pixels per 1080-high row; texts: each circle's time left as last drawn; imgs: the icons, read once.
        $boostBox = @{ key = ''; data = @(); texts = @(); k = 1.0; px = 0; font = $null; small = $null; imgs = @{}; more = 0; moreRow = 0 }
        # (2026-12-16, asked) The kills so far and their rate, at the right edge above the booster column (Box.Kills:
        # @{ text; exact }, Box.KillsAt).
        $killF = New-Object Pantheon.ToastForm
        $killF.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $killF.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $killF.ShowInTaskbar = $false
        $killF.TopMost = $true
        $killF.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $killF.TransparencyKey = $killF.BackColor
        $killF.Size = New-Object System.Drawing.Size 10, 10
        $killBox = @{ key = ''; text = ''; exact = $false; px = 0; font = $null }
        # (plan 55, asked 2026-12-18) The movement trail: the last seconds of movement drawn on the game's own
        # map, a square window centred on the map's player arrow (Box.Trail: @{ points = @(@(dx, dy, ageMs), ...), the
        # offsets from the arrow in screen pixels as the map shows them now, oldest first; band = the mission's trail in
        # view, x, y pairs of the same offsets, NaN pairs where it breaks; arrow = @(x, y) on the screen; seconds },
        # Box.TrailAt). It is a picture of where the player is, so it goes as soon as the reader stops sending
        # (1 s), busy helper or not.
        $trailF = New-Object Pantheon.ToastForm
        $trailF.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $trailF.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $trailF.ShowInTaskbar = $false
        $trailF.TopMost = $true
        $trailF.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $trailF.TransparencyKey = $trailF.BackColor
        $trailF.Size = New-Object System.Drawing.Size 10, 10
        $trailBox = @{ key = ''; points = @(); band = $null; colour = 'cyan'; seconds = 10; k = 1.0; ext = $null }
        $pop = New-Object Pantheon.ToastForm
        $pop.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $pop.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $pop.ShowInTaskbar = $false
        $pop.TopMost = $true
        $pop.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $pop.TransparencyKey = $pop.BackColor
        $pop.Size = New-Object System.Drawing.Size 10, 10
        # phase: idle, wait (queued, for the ring to show), out, hold, in. w: the width shown; full: the box's width.
        $popQ = New-Object System.Collections.ArrayList
        $popBox = @{ phase = 'idle'; text = ''; w = 0.0; full = 0; h = 0; x = 0; y = 0; until = [DateTime]::MinValue; font = $null; px = 0 }
        $pop.add_Paint({
            param($s, $e)
            $popBag = New-Object System.Collections.ArrayList
            try {
                if (-not $popBox.font -or $popBox.full -le 0) { return }
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
                # The whole box drawn with its right edge at the form's: it seems to come out from behind the ring.
                $ox = [single]($pop.Width - $popBox.full); $w = $popBox.full - 1; $h = $pop.Height - 1; $rad = 8
                $g.TranslateTransform($ox, 0)
                $path = New-Object System.Drawing.Drawing2D.GraphicsPath; [void]$popBag.Add($path)
                $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
                $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                $g.FillPath((New-PantheonOverlayBrush -Bag $popBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
                $gold = $(if ($popBox.anchor -eq 'rain') { $rainBox.color } elseif ($popBox.anchor -eq 'cryo') { [System.Drawing.Color]::FromArgb(255, 232, 96, 64) } else { $gaugeBox.color })
                $g.FillRectangle((New-PantheonOverlayBrush -Bag $popBag -Color $gold), 0, 4, 4, $h - 8)
                $sz = $g.MeasureString($popBox.text, $popBox.font, $w - 24)
                $g.DrawString($popBox.text, $popBox.font, (New-PantheonOverlayBrush -Bag $popBag -Color ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))), (New-Object System.Drawing.RectangleF 14, ([single](($h - $sz.Height) / 2)), ([single]($w - 24)), ([single]$sz.Height)))
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the slide-out (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $popBag }
        })
        $popTimer = New-Object System.Windows.Forms.Timer
        $popTimer.Interval = 16
        $popTimer.add_Tick({
            try {
                $pb = $popBox; $now = [DateTime]::UtcNow
                if ($pb.phase -eq 'idle') { if ($popQ.Count) { $pb.phase = 'wait' } else { return } }
                if ($pb.phase -eq 'wait') {
                    $anc = $(if ($popQ[0].anchor -eq 'rain') { $rainG } elseif ($popQ[0].anchor -eq 'cryo') { $rings } else { $gauge })
                    # (2026-12-12) The cryopod's ring went away before its alert came out: the alert is dropped (it was queued
                    # here only while the ring showed, and a late one would be stale).
                    if (-not $anc.Visible) { if ($popQ[0].anchor -eq 'cryo') { $popQ.RemoveAt(0); $pb.phase = 'idle' }; return }
                    $pb.text = [string]$popQ[0].text; $pb.anchor = [string]$popQ[0].anchor; $popQ.RemoveAt(0)
                    $gb = $anc.Bounds; $k = $gb.Height / 66.0
                    $ppx = [int][Math]::Max(13, 15 * $k)
                    if ($ppx -ne $pb.px) { if ($pb.font) { $pb.font.Dispose() }; $pb.px = $ppx; $pb.font = New-Object System.Drawing.Font('Segoe UI', [single]$ppx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                    $mg = $pop.CreateGraphics(); $tw = $mg.MeasureString($pb.text, $pb.font).Width; $mg.Dispose()
                    $pb.full = [int][Math]::Min(400 * $k, $tw + 30); $pb.h = $gb.Height; $pb.x = $gb.Right + [int](6 * $k); $pb.y = $gb.Y
                    # (2026-12-12, the owner's ask: the defense target's health alerts slide out like the boss ones) From the
                    # cryopod's ring: level with it, right of its blue ring (the ring's middle is the form's, 32 rows across).
                    if ($pb.anchor -eq 'cryo') {
                        $rk = $ringBox.k; $cd = @($ringBox.data | Where-Object { $_['cryo'] } | Select-Object -First 1)
                        $cy = $(if ($cd.Count) { ([double]$cd[0].y + 26 - $ringBox.top) * $rk } else { $gb.Height / 2.0 })
                        $pb.h = [int](48 * $rk); $pb.x = $gb.X + [int]($gb.Width / 2.0 + 38 * $rk); $pb.y = $gb.Y + [int]($cy - $pb.h / 2.0)
                        $ppx = [int][Math]::Max(13, 15 * $rk)
                        if ($ppx -ne $pb.px) { if ($pb.font) { $pb.font.Dispose() }; $pb.px = $ppx; $pb.font = New-Object System.Drawing.Font('Segoe UI', [single]$ppx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                        $mg = $pop.CreateGraphics(); $tw = $mg.MeasureString($pb.text, $pb.font).Width; $mg.Dispose()
                        $pb.full = [int][Math]::Min(520 * $rk, $tw + 30)
                        # Its box in 1080-high rows, for the helper to blank out before reading the panel (Get-PantheonOverlayRects).
                        $ar = $Box.Area; if ($ar -and $ar.Width -gt 0 -and $rk -gt 0) { $Box.PopRect = @([int](($pb.x - $ar.X) / $rk), [int](($pb.y - $ar.Y) / $rk), [int]($pb.full / $rk) + 2, [int]($pb.h / $rk) + 2) }
                    }
                    $pb.w = 1.0; $pb.phase = 'out'
                    $pop.Bounds = New-Object System.Drawing.Rectangle $pb.x, $pb.y, 1, $pb.h
                    $pop.Show()
                }
                # (2026-12-22) It follows its ring when the ring moves while it shows (away from Discord's overlay, or back).
                if ($pb.anchor -ne 'cryo') {
                    $fa = $(if ($pb.anchor -eq 'rain') { $rainG } else { $gauge })
                    if ($fa.Visible) {
                        $fb = $fa.Bounds; $fx = $fb.Right + [int](6 * ($fb.Height / 66.0))
                        if ($fx -ne $pb.x -or $fb.Y -ne $pb.y) { $pb.x = $fx; $pb.y = $fb.Y; $pop.Bounds = New-Object System.Drawing.Rectangle $pb.x, $pb.y, ([int][Math]::Max(1, $pb.w)), $pb.h }
                    }
                }
                # About a fifth of a second each way.
                $step = $pb.full / 12.0
                switch ($pb.phase) {
                    'out' { $pb.w = [Math]::Min($pb.full, $pb.w + $step); if ($pb.w -ge $pb.full) { $pb.phase = 'hold'; $pb.until = $now.AddSeconds(6) } }
                    'hold' { if ($now -gt $pb.until -or ($popQ.Count -and $now -gt $pb.until.AddSeconds(-3))) { $pb.phase = 'in' }; return }
                    'in' { $pb.w = [Math]::Max(0, $pb.w - $step); if ($pb.w -le 0) { $pop.Hide(); $pb.phase = 'idle'; $Box.PopRect = $null; return } }
                }
                $pop.Bounds = New-Object System.Drawing.Rectangle $pb.x, $pb.y, ([int][Math]::Max(1, $pb.w)), $pb.h
                $pop.Invalidate()
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the slide-out' -Err $_ }
        })
        $popTimer.Start()
        $joker.add_Paint({
            param($s, $e)
            $jokerBag = New-Object System.Collections.ArrayList
            try {
                if ((-not $jokerBox.img -and -not $jokerBox.mode) -or -not $jokerBox.font) { return }
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
                $w = $joker.Width - 1; $h = $joker.Height - 1; $rad = 8
                $path = New-Object System.Drawing.Drawing2D.GraphicsPath; [void]$jokerBag.Add($path)
                $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
                $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                $g.FillPath((New-PantheonOverlayBrush -Bag $jokerBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
                $g.FillRectangle((New-PantheonOverlayBrush -Bag $jokerBag -Color ([System.Drawing.Color]::FromArgb(255, 214, 170, 72))), 0, 4, 4, $h - 8)
                $white = New-PantheonOverlayBrush -Bag $jokerBag -Color ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))
                if ($jokerBox.img) {
                    $g.DrawString('Vault code', $jokerBox.font, $white, [single]12, [single]6)
                    $g.DrawImage($jokerBox.img, 10, [int]($jokerBox.px + 14))
                }
                else {
                    # (2026-12-13, the owner's ask) The chime heard and the Joker looked for; while the pictures are taken, a
                    # ring counting three seconds down, the seconds left inside it.
                    $px = $jokerBox.px; $d = [int]($h - 16); $rx = 12; $ry = 8
                    $gold = [System.Drawing.Color]::FromArgb(255, 214, 170, 72)
                    $tx = [single]($rx + $d + 12)
                    if ($jokerBox.mode -eq 'shooting') {
                        $pw = [single][Math]::Max(3, $px / 4.0)
                        $box = @([single]($rx + $pw / 2), [single]($ry + $pw / 2), [single]($d - $pw), [single]($d - $pw))
                        $g.DrawEllipse((New-PantheonOverlayPen -Bag $jokerBag -Color ([System.Drawing.Color]::FromArgb(255, 60, 62, 70)) -Width $pw), $box[0], $box[1], $box[2], $box[3])
                        if ($jokerBox.left -gt 0) { $g.DrawArc((New-PantheonOverlayPen -Bag $jokerBag -Color $gold -Width $pw), $box[0], $box[1], $box[2], $box[3], [single]-90, [single](360 * $jokerBox.left)) }
                        $num = [string][int][Math]::Max(1, [Math]::Ceiling(3 * $jokerBox.left))
                        $sf = New-PantheonOverlayFormat -Bag $jokerBag; $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
                        $g.DrawString($num, $jokerBox.font, $white, (New-Object System.Drawing.RectangleF ([single]$rx, [single]$ry, [single]$d, [single]$d)), $sf)
                        $g.DrawString('Joker found', $jokerBox.font, $white, $tx, [single]($ry + $d / 2 - $px - 4))
                        $g.DrawString('Taking pictures', $jokerBox.small, (New-PantheonOverlayBrush -Bag $jokerBag -Color $gold), $tx, [single]($ry + $d / 2 + 2))
                    }
                    else {
                        $lw = [single][Math]::Max(2, $px / 6.0); $g.DrawEllipse((New-PantheonOverlayPen -Bag $jokerBag -Color $gold -Width $lw), [single]($rx + 4), [single]($ry + 4), [single]($d - 8), [single]($d - 8))
                        $g.FillEllipse((New-PantheonOverlayBrush -Bag $jokerBag -Color $gold), [single]($rx + $d / 2 - $px / 4), [single]($ry + $d / 2 - $px / 4), [single]($px / 2), [single]($px / 2))
                        $g.DrawString('Joker chime heard', $jokerBox.font, $white, $tx, [single]($ry + $d / 2 - $px - 4))
                        $g.DrawString('Looking for the Joker', $jokerBox.small, (New-PantheonOverlayBrush -Bag $jokerBag -Color $gold), $tx, [single]($ry + $d / 2 + 2))
                    }
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the Joker box (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $jokerBag }
        })
        $life.add_Paint({
            param($s, $e)
            $lifeBag = New-Object System.Collections.ArrayList
            try {
                if (-not $lifeBox.font) { return }
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
                $w = $life.Width - 1; $h = $life.Height - 1; $rad = [Math]::Min(6, [int]($h / 2))
                $path = New-Object System.Drawing.Drawing2D.GraphicsPath; [void]$lifeBag.Add($path)
                $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
                $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                $g.FillPath((New-PantheonOverlayBrush -Bag $lifeBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
                $sz = $g.MeasureString($lifeBox.text, $lifeBox.font)
                $g.DrawString($lifeBox.text, $lifeBox.font, (New-PantheonOverlayBrush -Bag $lifeBag -Color ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))), [single](($w - $sz.Width) / 2), [single](($h - $sz.Height) / 2))
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the time left (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $lifeBag }
        })
        $killF.add_Paint({
            param($s, $e)
            # (2026-12-16, review) The shape and brushes are let go after each drawing, also when it fails.
            $killBag = New-Object System.Collections.ArrayList
            try {
                if (-not $killBox.font) { return }
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
                $w = $killF.Width - 1; $h = $killF.Height - 1; $rad = [Math]::Min(6, [int]($h / 2))
                $path = New-Object System.Drawing.Drawing2D.GraphicsPath; [void]$killBag.Add($path)
                $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
                $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                $g.FillPath((New-PantheonOverlayBrush -Bag $killBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
                # Defense's exact count in gold, the host's estimate in white.
                $kc = $(if ($killBox.exact) { [System.Drawing.Color]::FromArgb(255, 240, 200, 90) } else { [System.Drawing.Color]::FromArgb(255, 236, 236, 240) })
                $sz = $g.MeasureString($killBox.text, $killBox.font)
                $g.DrawString($killBox.text, $killBox.font, (New-PantheonOverlayBrush -Bag $killBag -Color $kc), [single](($w - $sz.Width) / 2), [single](($h - $sz.Height) / 2))
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the kill rate (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $killBag }
        })
        $trailF.add_Paint({
            param($s, $e)
            try {
                # (2026-12-18, in-game cost) Drawn in C# (Pantheon.TrailDraw in PantheonTrail.cs, loaded with the trail): the
                # very pixels the PowerShell paint drew (no smoothing: the window's see-through colour would fringe a smoothed
                # line; the band a white Percent20 hatch; the line over a dark edge, fading with age), at about 1/70 of its
                # time on this window's thread (120 ms a paint with a long band, against 1.7).
                $pts = @($trailBox.points); if ($pts.Count -lt 2) { return }
                [Pantheon.TrailDraw]::Paint($e.Graphics, $trailF.Width, $trailF.BackColor, [object[]]$pts, $trailBox.band, [string]$trailBox.colour, [double]$trailBox.seconds, [double]$trailBox.k)
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the movement trail (drawing)' -Err $_ }
        })
        $boostF.add_Paint({
            param($s, $e)
            $boostBag = New-Object System.Collections.ArrayList
            try {
                if (-not $boostBox.font) { return }
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'; $g.InterpolationMode = 'HighQualityBicubic'
                $k = $boostBox.k; $r = [single](26 * $k); $step = 76 * $k
                $kindCol = @{ Af = @(90, 170, 230); Cr = @(214, 170, 72); Re = @(110, 200, 120); Rd = @(64, 200, 220); Md = @(170, 120, 230) }
                $white = New-PantheonOverlayBrush -Bag $boostBag -Color ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))
                $dark = New-PantheonOverlayBrush -Bag $boostBag -Color ([System.Drawing.Color]::FromArgb(230, 22, 24, 30))
                $i = 0
                foreach ($d in @($boostBox.data)) {
                    # (2026-12-16) Its row (its kind) and column (0 the right one: boosters, then blessings, events, relic boosters).
                    $cx = [single]($boostF.Width - 42 * $k - [int]$d['col'] * 84 * $k)
                    $cy = [single]($r + 4 * $k + [int]$d['row'] * $step)
                    $c = $(if ($d.ring -eq 'relic') { @(230, 200, 110) } elseif ($d.ring -eq 'event') { @(232, 140, 64) } elseif ($d.ring -eq 'blessing') { @(236, 236, 240) } elseif ($kindCol.ContainsKey([string]$d.short)) { $kindCol[[string]$d.short] } else { @(200, 200, 200) })
                    $col = [System.Drawing.Color]::FromArgb(255, $c[0], $c[1], $c[2])
                    $g.FillEllipse($dark, [single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r))
                    $pen = New-PantheonOverlayPen -Bag $boostBag -Color $col -Width ([single][Math]::Max(2, 3 * $k))
                    # An endless fissure's relic booster: a dashed ring (it lasts the mission, not a time).
                    if ($d.ring -eq 'relic') { $pen.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash }
                    $g.DrawEllipse($pen, [single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r))
                    $img = $(if ($d.icon -and $boostBox.imgs.ContainsKey([string]$d.icon)) { $boostBox.imgs[[string]$d.icon] } else { $null })
                    # (2026-12-16) The multiplier only where it varies (relic and event boosters): a booster is always 2x
                    # and a blessing +25%, which its ring's colour says; smaller, the text ran into the icon. Without it the
                    # icon fills the circle.
                    $showMult = $d.ring -eq 'relic' -or $d.ring -eq 'event'
                    $is = [single]($(if ($showMult) { 26 } else { 34 }) * $k); $iy = [single]($(if ($showMult) { -6 } else { 0 }) * $k)
                    if ($img) { $g.DrawImage($img, [single]($cx - $is / 2), [single]($cy - $is / 2 + $iy), $is, $is) }
                    else { $sz = $g.MeasureString([string]$d.short, $boostBox.font); $g.DrawString([string]$d.short, $boostBox.font, $white, [single]($cx - $sz.Width / 2), [single]($cy - $sz.Height / 2 + $iy)) }
                    if ($showMult) {
                        $mt = [string]$d.mult; $sz = $g.MeasureString($mt, $boostBox.small)
                        $g.DrawString($mt, $boostBox.small, (New-PantheonOverlayBrush -Bag $boostBag -Color $col), [single]($cx - $sz.Width / 2), [single]($cy + 7 * $k))
                    }
                    $tt = $(if ($i -lt $boostBox.texts.Count) { [string]$boostBox.texts[$i] } else { '' }); $sz = $g.MeasureString($tt, $boostBox.font)
                    $tx = [single]($cx - $sz.Width / 2); $ty = [single]($cy + $r + 1 * $k)
                    $g.FillRectangle($dark, [single]($tx - 3 * $k), $ty, [single]($sz.Width + 6 * $k), [single]$sz.Height)
                    $g.DrawString($tt, $boostBox.font, $white, $tx, $ty)
                    $i++
                }
                # (2026-12-17) A column cut to its band: its last row says how many circles were left out, at the right edge.
                if ($boostBox['more'] -gt 0) {
                    $mtx = '+' + [string]$boostBox['more'] + ' more'; $sz = $g.MeasureString($mtx, $boostBox.font)
                    $mcy = [single]($r + 4 * $k + [int]$boostBox['moreRow'] * $step)
                    $tx = [single][Math]::Max(0, $boostF.Width - $sz.Width - 4 * $k); $ty = [single]($mcy - $sz.Height / 2)
                    $g.FillRectangle($dark, [single][Math]::Max(0, $tx - 3 * $k), $ty, [single]($sz.Width + 6 * $k), [single]$sz.Height)
                    $g.DrawString($mtx, $boostBox.font, $white, $tx, $ty)
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the booster column (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $boostBag }
        })
        $colours = @{ alert = @(232, 96, 64); boss = @(214, 170, 72); rain = @(150, 110, 220); squad = @(90, 170, 230); hint = @(64, 200, 220); objective = @(200, 200, 200); extra = @(140, 210, 120) }
        $fontBox = @{ px = 16; font = (New-Object System.Drawing.Font('Segoe UI', 16, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)) }
        $form.add_Paint({
            param($s, $e)
            $toastBag = New-Object System.Collections.ArrayList
            try {
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'ClearTypeGridFit'
                $y = 0
                $toastBack = New-PantheonOverlayBrush -Bag $toastBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))
                $toastFore = New-PantheonOverlayBrush -Bag $toastBag -Color ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))
                foreach ($t in $shown) {
                    $c = $colours[[string]$t.kind]; if (-not $c) { $c = $colours.objective }
                    $h = $t.h
                    $path = New-Object System.Drawing.Drawing2D.GraphicsPath; [void]$toastBag.Add($path)
                    $rad = 8; $w = $form.Width - 1
                    $path.AddArc(0, $y, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, $y, $rad * 2, $rad * 2, 270, 90)
                    $path.AddArc($w - $rad * 2, $y + $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $y + $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                    $g.FillPath($toastBack, $path)
                    $g.FillRectangle((New-PantheonOverlayBrush -Bag $toastBag -Color ([System.Drawing.Color]::FromArgb(255, $c[0], $c[1], $c[2]))), 0, $y + 4, 4, $h - 8)
                    $g.DrawString([string]$t.text, $fontBox.font, $toastFore, (New-Object System.Drawing.RectangleF 14, ($y + 8), ($w - 24), ($h - 12)))
                    $y += $h + 6
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the toasts (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $toastBag }
        })
        $panel.add_Paint({
            param($s, $e)
            $panelBag = New-Object System.Collections.ArrayList
            try {
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'ClearTypeGridFit'
                $w = $panel.Width - 1; $h = $panel.Height - 1; $rad = 8
                $path = New-Object System.Drawing.Drawing2D.GraphicsPath; [void]$panelBag.Add($path)
                $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
                $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                $g.FillPath((New-PantheonOverlayBrush -Bag $panelBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
                $g.FillRectangle((New-PantheonOverlayBrush -Bag $panelBag -Color ([System.Drawing.Color]::FromArgb(255, 214, 170, 72))), 0, 4, 4, $h - 8)
                $y = 8
                for ($i = 0; $i -lt $panelBox.lines.Count; $i++) {
                    $c = $(if ($panelBox.lines[$i] -match '^(It opens|Your opponent holds)') { [System.Drawing.Color]::FromArgb(255, 240, 140, 110) } elseif ($i -eq 0) { [System.Drawing.Color]::FromArgb(255, 236, 236, 240) } else { [System.Drawing.Color]::FromArgb(255, 200, 200, 208) })
                    $g.DrawString([string]$panelBox.lines[$i], $fontBox.font, (New-PantheonOverlayBrush -Bag $panelBag -Color $c), (New-Object System.Drawing.RectangleF 14, $y, ($w - 24), $panelBox.h[$i]))
                    $y += $panelBox.h[$i]
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the Portau panel (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $panelBag }
        })
        $relicF.add_Paint({
            # (2026-12-18, the owner: each reward's "ducats and platinum ... and a suggested pick") A dark box: the title,
            # one row a reward (name at the left, "45p  100d" at the right; the pick in gold with a bar), the reason below.
            param($s, $e)
            $relicBag = New-Object System.Collections.ArrayList
            try {
                $d = $relicBox.data; if (-not $d -or -not $relicBox.font) { return }
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'ClearTypeGridFit'
                $w = $relicF.Width - 1; $h = $relicF.Height - 1; $rad = 8; $rh = $relicBox.rowH
                $path = New-Object System.Drawing.Drawing2D.GraphicsPath; [void]$relicBag.Add($path)
                $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
                $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                $g.FillPath((New-PantheonOverlayBrush -Bag $relicBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
                $goldC = [System.Drawing.Color]::FromArgb(255, 214, 170, 72); $textC = [System.Drawing.Color]::FromArgb(255, 220, 222, 228); $dimC = [System.Drawing.Color]::FromArgb(255, 150, 154, 164)
                $right = New-PantheonOverlayFormat -Bag $relicBag; $right.Alignment = [System.Drawing.StringAlignment]::Far
                $clip = New-PantheonOverlayFormat -Bag $relicBag; $clip.Trimming = [System.Drawing.StringTrimming]::EllipsisCharacter; $clip.FormatFlags = [System.Drawing.StringFormatFlags]::NoWrap
                $y = 8
                $g.DrawString([string]$d.title, $relicBox.small, (New-PantheonOverlayBrush -Bag $relicBag -Color $dimC), (New-Object System.Drawing.RectangleF 14, $y, ($w - 24), $rh)); $y += $rh
                foreach ($r in @($d.rows)) {
                    $c = $(if ($r.pick) { $goldC } elseif ($r.unsure) { $dimC } else { $textC })
                    if ($r.pick) { $g.FillRectangle((New-PantheonOverlayBrush -Bag $relicBag -Color $goldC), 0, $y + 2, 4, $rh - 4) }
                    $vw = [int]$g.MeasureString([string]$r.value, $relicBox.font).Width + 6
                    $nw = [single][Math]::Max(40, $w - 24 - $vw)
                    $g.DrawString([string]$r.name + $(if ($r.unsure) { ' (?)' } else { '' }), $relicBox.font, (New-PantheonOverlayBrush -Bag $relicBag -Color $c), (New-Object System.Drawing.RectangleF 14, $y, $nw, $rh), $clip)
                    $g.DrawString([string]$r.value, $relicBox.font, (New-PantheonOverlayBrush -Bag $relicBag -Color $c), (New-Object System.Drawing.RectangleF 14, $y, ($w - 24), $rh), $right)
                    $y += $rh
                }
                $g.DrawString([string]$d.foot, $relicBox.small, (New-PantheonOverlayBrush -Bag $relicBag -Color $dimC), (New-Object System.Drawing.RectangleF 14, ($y + 2), ($w - 24), ($h - $y)))
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the relic rewards (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $relicBag }
        })
        $gaugePaint = {
            # (2026-12-12, the owner's ask: "more like the defense objective health percentage circle") A ring with the
            # chance inside, like the game's own objective circles and Pantheon's siphon rings, and what it is beside it.
            param($s, $e)
            $gaugeBag = New-Object System.Collections.ArrayList
            try {
                $gaugeBox = $s.Tag; $gauge = $s
                $d = $gaugeBox.data; if (-not $d) { return }
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
                $w = $gauge.Width - 1; $h = $gauge.Height - 1; $rad = 8; $k = $gaugeBox.px / 14.0
                $path = New-Object System.Drawing.Drawing2D.GraphicsPath; [void]$gaugeBag.Add($path)
                $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
                $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                $g.FillPath((New-PantheonOverlayBrush -Bag $gaugeBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
                $gold = $gaugeBox.color
                $pct = [Math]::Max(0, [Math]::Min(100, [int]$d.pct))
                $r = [single](24 * $k); $cx = [single](10 * $k + $r); $cy = [single]($h / 2.0)
                $pw = [single][Math]::Max(3, 5 * $k)
                # (2026-12-13, the owner) The bar's colour slides with the chance: the boss from green (no spawn) through yellow
                # (a low chance) to orange and red (imminent); Black Rain from blue (no rain) to the Black Rain purple (imminent).
                # The empty track carries the same colours, faint, so where the bar is heading shows.
                # (2026-12-14, the owner's ask) An Assassination boss's rings: one colour of their own (the boss bar's), and the
                # plates ring cut into its segments.
                $stops = $(if ($d['colour']) { $cc = @($d['colour']); @(@(0, $cc[0], $cc[1], $cc[2]), @(100, $cc[0], $cc[1], $cc[2])) }
                    elseif ($gaugeBox.name -eq 'rain') { @(@(0, 80, 140, 240), @(100, 150, 60, 200)) }
                    else { @(@(0, 90, 200, 110), @(30, 230, 200, 70), @(65, 240, 140, 50), @(100, 230, 60, 60)) })
                # (2026-12-14, the owner's ask: confidence states) A number not yet agreed by the screen reads ('pending') is drawn
                # dimmed, one not read for a while ('stale') dimmer still; a confirmed one solid.
                $dimA = $(switch ([string]$d['state']) { 'pending' { 150 } 'stale' { 95 } default { 255 } })
                $dimC = { param($c) if ($dimA -ge 255) { return [System.Drawing.Color]::FromArgb(255, $c[0], $c[1], $c[2]) }; $m = $dimA / 255.0
                    [System.Drawing.Color]::FromArgb(255, [int](56 + ($c[0] - 56) * $m), [int](60 + ($c[1] - 60) * $m), [int](70 + ($c[2] - 70) * $m)) }
                $colAt = { param([double]$p, [int]$alpha)
                    $alpha = [Math]::Min($alpha, $dimA)
                    for ($q = 1; $q -lt $stops.Count; $q++) { if ($p -le $stops[$q][0] -or $q -eq $stops.Count - 1) { break } }
                    $s0 = $stops[$q - 1]; $s1 = $stops[$q]; $u = [Math]::Max(0.0, [Math]::Min(1.0, ($p - $s0[0]) / [double]($s1[0] - $s0[0])))
                    $c3 = @([int]($s0[1] + ($s1[1] - $s0[1]) * $u), [int]($s0[2] + ($s1[2] - $s0[2]) * $u), [int]($s0[3] + ($s1[3] - $s0[3]) * $u))
                    # Faint (alpha under 255): mixed into the dark ring and drawn solid, so overlapping pieces show no seams.
                    if ($alpha -lt 255) { $m = $alpha / 255.0; $c3 = @([int](56 + ($c3[0] - 56) * $m), [int](60 + ($c3[1] - 60) * $m), [int](70 + ($c3[2] - 70) * $m)) }
                    [System.Drawing.Color]::FromArgb(255, $c3[0], $c3[1], $c3[2]) }
                $box = @([single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r))
                $nseg = [int]$d['segments']
                if ($nseg -gt 1) {
                    $span = 360.0 / $nseg; $gap = [Math]::Min(8.0, $span * 0.3); $full = [int][Math]::Round($pct * $nseg / 100.0)
                    for ($q = 0; $q -lt $nseg; $q++) {
                        $pen = New-PantheonOverlayPen -Bag $gaugeBag -Color (& $colAt 50 $(if ($q -lt $full) { 255 } else { 60 })) -Width $pw
                        $g.DrawArc($pen, $box[0], $box[1], $box[2], $box[3], [single](-90 + $q * $span + $gap / 2), [single]($span - $gap))
                    }
                }
                for ($p = 0; $nseg -le 1 -and $p -lt 100; $p += 2) {
                    $g.DrawArc((New-PantheonOverlayPen -Bag $gaugeBag -Color (& $colAt ($p + 1) 60) -Width $pw), $box[0], $box[1], $box[2], $box[3], [single](-90 + 3.6 * $p), [single](3.6 * 2.3))
                }
                if ($pct -gt 0 -and $nseg -le 1) {
                    # The bar in short pieces, each its own colour (overlapping a little, so no seams show); round at both ends.
                    $cap = New-PantheonOverlayPen -Bag $gaugeBag -Color (& $colAt 0 255) -Width $pw; $cap.StartCap = 'Round'
                    $g.DrawArc($cap, $box[0], $box[1], $box[2], $box[3], -90, [single][Math]::Min(1.0, 3.6 * $pct))
                    for ($p = 0; $p -lt $pct; $p += 1) {
                        $len = [Math]::Min(1.0, $pct - $p)
                        $pen = New-PantheonOverlayPen -Bag $gaugeBag -Color (& $colAt ($p + $len / 2) 255) -Width $pw
                        if ($p + $len -ge $pct) { $pen.EndCap = 'Round' }
                        $g.DrawArc($pen, $box[0], $box[1], $box[2], $box[3], [single](-90 + 3.6 * $p), [single](3.6 * $len + $(if ($p + $len -ge $pct) { 0 } else { 0.6 })))
                    }
                }
                # (2026-12-14, the owner: "the two rings should share the same display, health outside, segments inside")
                $inn = $d['inner']
                if ($inn -and [int]$inn['segments'] -le 1) {
                    # (2026-12-14) A second phase's health: one arc, its share bright on a faint track.
                    $ir = [single]($r - $pw * 1.7); $iw = [single][Math]::Max(2, $pw * 0.8); $ic = @($inn['colour'])
                    $g.DrawEllipse((New-PantheonOverlayPen -Bag $gaugeBag -Color ([System.Drawing.Color]::FromArgb(255, 70, 74, 84)) -Width $iw), [single]($cx - $ir), [single]($cy - $ir), [single](2 * $ir), [single](2 * $ir))
                    $sw = [single](3.6 * [Math]::Max(0, [Math]::Min(100, [int]$inn['pct'])))
                    if ($sw -gt 0) { $g.DrawArc((New-PantheonOverlayPen -Bag $gaugeBag -Color (& $dimC $ic) -Width $iw), [single]($cx - $ir), [single]($cy - $ir), [single](2 * $ir), [single](2 * $ir), [single]-90, $sw) }
                }
                if ($inn -and [int]$inn['segments'] -gt 1) {
                    $ir = [single]($r - $pw * 1.7); $iw = [single][Math]::Max(2, $pw * 0.8); $ns = [int]$inn['segments']
                    $span = 360.0 / $ns; $gap = [Math]::Min(10.0, $span * 0.3); $full = [int][Math]::Round([int]$inn['pct'] * $ns / 100.0); $ic = @($inn['colour'])
                    for ($q = 0; $q -lt $ns; $q++) {
                        $c = $(if ($q -lt $full) { & $dimC $ic } else { [System.Drawing.Color]::FromArgb(255, 70, 74, 84) })
                        $g.DrawArc((New-PantheonOverlayPen -Bag $gaugeBag -Color $c -Width $iw), [single]($cx - $ir), [single]($cy - $ir), [single](2 * $ir), [single](2 * $ir), [single](-90 + $q * $span + $gap / 2), [single]($span - $gap))
                    }
                }
                $t = $(if ($d['label']) { [string]$d['label'] } else { "$pct%" }); $sz = $g.MeasureString($t, $gaugeBox.small)
                $g.DrawString($t, $gaugeBox.small, (New-PantheonOverlayBrush -Bag $gaugeBag -Color ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))), [single]($cx - $sz.Width / 2), [single]($cy - $sz.Height / 2))
                $tx = [single]($cx + $r + 10 * $k)
                $grey = New-PantheonOverlayBrush -Bag $gaugeBag -Color ([System.Drawing.Color]::FromArgb(255, 200, 200, 208))
                # The words the helper sends (title, sub, note: the last boss's kill time), defaults for the plain chance.
                $t1 = $(if ($d['title']) { [string]$d['title'] } else { [string]$gaugeBox.title }); $t2 = $(if ($d['sub']) { [string]$d['sub'] } else { 'in the next minute' }); $t3 = [string]$d['note']
                $lh = $g.MeasureString('Ag', $gaugeBox.small).Height - 2 * $k
                # (2026-12-13) A boss's warning ("Beware: ...") is longer than a kill time: wrapped at about 34 characters, in orange.
                # (2026-12-14, Hokra Sten's warning cut off in the game) The note's lines are wrapped where the box is sized, by
                # their measured width, and the box made wide and tall enough for them.
                $t3l = @($gaugeBox['noteLines'] | Where-Object { $_ })
                $ty = [single]($cy - $lh * (1 + $t3l.Count / 2))
                $g.DrawString($t1, $gaugeBox.small, (New-PantheonOverlayBrush -Bag $gaugeBag -Color $gold), $tx, $ty)
                $g.DrawString($t2, $gaugeBox.small, $grey, $tx, [single]($ty + $lh))
                $t3c = $(if ($t3 -like 'last seen*' -or $t3 -like 'checking*' -or $t3 -like 'reading*') { [System.Drawing.Color]::FromArgb(255, 160, 164, 176) } elseif ($t3 -like 'Beware*') { [System.Drawing.Color]::FromArgb(255, 240, 150, 70) } else { [System.Drawing.Color]::FromArgb(255, 150, 200, 150) })
                $t3b = New-PantheonOverlayBrush -Bag $gaugeBag -Color $t3c
                for ($li = 0; $li -lt $t3l.Count; $li++) { $g.DrawString($t3l[$li], $gaugeBox.small, $t3b, $tx, [single]($ty + (2 + $li) * $lh)) }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'a ring (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $gaugeBag }
        }
        $gauge.add_Paint($gaugePaint); $rainG.add_Paint($gaugePaint)
        $rings.add_Paint({
            param($s, $e)
            $ringBag = New-Object System.Collections.ArrayList
            try {
                $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
                $k = $ringBox.k; $cx = [single]($rings.Width / 2.0)
                foreach ($d in @($ringBox.data)) {
                    # (2026-12-12, the owner's ask) The cryopod's ring is its health, a little smaller, with a blue ring outside
                    # it while it has shields (a dark one when they are spent).
                    $cryo = [bool]$d['cryo']; $r = $(if ($cryo) { 21 * $k } else { 26 * $k })
                    # The block: its number at y, then its bar, KUVA HARVESTER and its timer; the ring sits level with the middle.
                    $cy = [single](([double]$d.y + 26 - $ringBox.top) * $k)
                    $pct = [Math]::Max(0, [Math]::Min(100, [int]$d.pct))
                    $col = $(if ($pct -gt 50) { [System.Drawing.Color]::FromArgb(255, 110, 200, 120) } elseif ($pct -gt 25) { [System.Drawing.Color]::FromArgb(255, 214, 170, 72) } else { [System.Drawing.Color]::FromArgb(255, 232, 96, 64) })
                    $br = $(if ($cryo) { 32 * $k } else { $r + 3 * $k })
                    $g.FillEllipse((New-PantheonOverlayBrush -Bag $ringBag -Color ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), [single]($cx - $br), [single]($cy - $br), [single](2 * $br), [single](2 * $br))
                    $w = [single][Math]::Max(3, 5 * $k)
                    if ($cryo -and $null -ne $d['shield']) {
                        $sr = 28 * $k
                        $scol = $(if ($d['shield']) { [System.Drawing.Color]::FromArgb(255, 70, 150, 255) } else { [System.Drawing.Color]::FromArgb(255, 56, 60, 70) })
                        $g.DrawEllipse((New-PantheonOverlayPen -Bag $ringBag -Color $scol -Width ([single][Math]::Max(2, 4 * $k))), [single]($cx - $sr), [single]($cy - $sr), [single](2 * $sr), [single](2 * $sr))
                    }
                    $g.DrawEllipse((New-PantheonOverlayPen -Bag $ringBag -Color ([System.Drawing.Color]::FromArgb(255, 56, 60, 70)) -Width $w), [single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r))
                    if ($pct -gt 0) {
                        $pen = New-PantheonOverlayPen -Bag $ringBag -Color $col -Width $w
                        $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
                        $g.DrawArc($pen, [single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r), -90, [single](3.6 * $pct))
                    }
                    $t = "$pct%"; $sz = $g.MeasureString($t, $ringBox.font)
                    $g.DrawString($t, $ringBox.font, (New-PantheonOverlayBrush -Bag $ringBag -Color ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))), [single]($cx - $sz.Width / 2), [single]($cy - $sz.Height / 2))
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the siphon rings (drawing)' -Err $_ }
            finally { Clear-PantheonOverlayBag -Bag $ringBag }
        })
        # (2026-12-18, wave C [71]) What the overlay holds besides its windows is freed when it stops (the fonts, the
        # booster icons, pictures the helper is done with), not left to the GC. A picture the helper is done with
        # (Box.Retired, Add-PantheonOverlayRetired) is freed here, on the overlay's own thread, once neither the Joker
        # box nor the helper's latest Box.Joker shows it.
        $freeHeld = {
            foreach ($fb in @($fontBox, $gaugeBox, $rainBox, $ringBox, $lifeBox, $jokerBox, $boostBox, $killBox, $popBox)) {
                foreach ($fk in 'font', 'small', 'big') { if ($fb -and $fb.Contains($fk) -and $fb[$fk]) { try { $fb[$fk].Dispose() } catch { }; $fb[$fk] = $null } }
            }
            foreach ($im in @($boostBox.imgs.Values)) { if ($im) { try { $im.Dispose() } catch { } } }
            $boostBox.imgs.Clear()
            foreach ($im in @($Box.Retired.ToArray())) { try { $im.Dispose() } catch { } }
            $Box.Retired.Clear()
        }
        $freeRetired = {
            $shown = $Box.Joker
            foreach ($im in @($Box.Retired.ToArray())) {
                if ([object]::ReferenceEquals($im, $jokerBox.img) -or ($shown -and [object]::ReferenceEquals($im, $shown['img']))) { continue }
                try { $im.Dispose() } catch { }
                $Box.Retired.Remove($im)
            }
        }
        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = 200
        $timer.add_Tick({
            if ($Box.Stop) { $timer.Stop(); $popTimer.Stop(); $pop.Close(); $pop.Dispose(); $rainG.Close(); $rainG.Dispose(); $life.Close(); $life.Dispose(); $boostF.Close(); $boostF.Dispose(); $killF.Close(); $killF.Dispose(); $trailF.Close(); $trailF.Dispose(); $rings.Close(); $rings.Dispose(); $gauge.Close(); $gauge.Dispose(); $joker.Close(); $joker.Dispose(); $panel.Close(); $panel.Dispose(); $relicF.Close(); $relicF.Dispose(); if ($relicBox.font) { $relicBox.font.Dispose(); $relicBox.small.Dispose() }; $form.Close(); $form.Dispose(); & $freeHeld; [System.Windows.Forms.Application]::ExitThread(); return }
            if ($Box.Retired.Count) { try { & $freeRetired } catch { } }
            # (2026-12-12) A window of the overlay minimized (show desktop, minimize all) stays minimized when shown again:
            # the owner saw two blank bars at the bottom left of the game and no cryopod ring. Put each back at once.
            try { foreach ($of in @($form, $panel, $relicF, $gauge, $rainG, $rings, $life, $joker, $pop, $boostF, $killF, $trailF)) { if ($of -and $of.WindowState -ne [System.Windows.Forms.FormWindowState]::Normal) { $of.WindowState = [System.Windows.Forms.FormWindowState]::Normal } } }
            catch { Add-PantheonOverlayFault -Box $Box -Piece 'putting a minimized window back' -Err $_ }
            # (2026-12-15) Box.Snap (a folder): a picture of each window that shows is saved there once, drawn by its own
            # paint (for the checks, which run the overlay off the screen where nothing is painted, and to look at a
            # piece without the game). Box.Snapped: when.
            if ($Box['Snap']) {
                try {
                    $snapTo = [string]$Box['Snap']; $Box['Snap'] = $null
                    foreach ($sp in @(@('toasts', $form), @('panel', $panel), @('relic', $relicF), @('boss', $gauge), @('rain', $rainG), @('rings', $rings), @('life', $life), @('joker', $joker), @('pop', $pop), @('boosts', $boostF), @('kills', $killF), @('trail', $trailF))) {
                        $sf = $sp[1]; if (-not $sf.Visible -or $sf.Width -lt 2 -or $sf.Height -lt 2) { continue }
                        $sb = New-Object System.Drawing.Bitmap $sf.Width, $sf.Height
                        try { $sf.DrawToBitmap($sb, (New-Object System.Drawing.Rectangle 0, 0, $sf.Width, $sf.Height)); $sb.Save((Join-Path $snapTo ($sp[0] + '.png')), [System.Drawing.Imaging.ImageFormat]::Png) } finally { $sb.Dispose() }
                    }
                    $Box['Snapped'] = [DateTime]::UtcNow
                } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the pictures' -Err $_ }
            }
            # (2026-12-14, the owner: "more resilient to freezing") A busy helper (its Beat over 2 s old) does not take a
            # panel or ring away: it is kept a while; a helper that is running and stopped sending did drop it (3 s).
            # (2026-12-15) How long then: what counts itself or stays true (a ring's clocks, a vault's code) 2 minutes; what
            # was read off the screen goes stale sooner: 15 s (the siphon and cryopod rings, the Portau advice), and a time
            # left 30 s (it is counted down from its last reading that long anyway).
            $keepFor = 3; $keepRead = 3; $keepLeft = 3; $nowU = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            try {
                $beatOld = $Box['Beat'] -and ([DateTime]::UtcNow - [DateTime]$Box['Beat']).TotalSeconds -gt 2
                if ($beatOld) { $keepFor = 120; $keepRead = 15; $keepLeft = 30 }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the helper''s beat' -Err $_ }
            try {
                # (s59) The Portau panel: shown while the helper keeps it fresh (within 3 s).
                $lines = @($Box.Panel)
                $fresh = $lines.Count -gt 0 -and $Box.PanelAt -and ([DateTime]::UtcNow - [DateTime]$Box.PanelAt).TotalSeconds -lt $keepRead
                if (-not $fresh) { if ($panel.Visible) { $panel.Hide() } }
                else {
                    $text = $lines -join [char]10
                    if ($text -ne $panelBox.text -or -not $panel.Visible) {
                        $panelBox.text = $text; $panelBox.lines = $lines
                        $pa = $Box.Area
                        if (-not $pa -or $pa.Width -le 0) { $pa = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                        $pw = [int][Math]::Min($pa.Width * 0.9, [Math]::Max(420, $pa.Height * 0.62))
                        $px = [int][Math]::Max(14, 16 * $pa.Height / 1080.0)
                        if ($px -ne $fontBox.px) { $fontBox.font.Dispose(); $fontBox.px = $px; $fontBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$px, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                        $pg = $panel.CreateGraphics()
                        $panelBox.h = @($lines | ForEach-Object { [int][Math]::Ceiling($pg.MeasureString([string]$_, $fontBox.font, $pw - 24).Height) + 2 })
                        $pg.Dispose()
                        $ph = 16; foreach ($hh in $panelBox.h) { $ph += $hh }
                        $panel.Bounds = New-Object System.Drawing.Rectangle ([int]($pa.X + ($pa.Width - $pw) / 2)), ([int]($pa.Y + $pa.Height * 0.015)), $pw, $ph
                        if (-not $panel.Visible) { $panel.Show() }
                        $panel.Invalidate()
                    }
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the Portau panel' -Err $_ -Hide $panel }
            try {
                # (2026-12-18) The relic rewards: shown until the time the helper gave (the screen's pick time and a little),
                # counted here, at the right of the game's picture beside the reward cards.
                $rd = $Box['Relic']
                if (-not $rd -or $nowU -ge [long]$rd['until']) { if ($relicF.Visible) { $relicF.Hide() }; $relicBox.key = '' }
                else {
                    $ra = $Box.Area
                    if (-not $ra -or $ra.Width -le 0) { $ra = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                    $rk = ('{0}|{1}|{2}|{3}|{4}' -f $rd['until'], $ra.X, $ra.Y, $ra.Width, $ra.Height)
                    if ($rk -ne $relicBox.key -or -not $relicF.Visible) {
                        $relicBox.key = $rk; $relicBox.data = $rd
                        $rpx = [int][Math]::Max(13, 15 * $ra.Height / 1080.0)
                        if ($rpx -ne $relicBox.px) {
                            if ($relicBox.font) { $relicBox.font.Dispose(); $relicBox.small.Dispose() }
                            $relicBox.px = $rpx
                            $relicBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$rpx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
                            $relicBox.small = New-Object System.Drawing.Font('Segoe UI', [single][Math]::Max(11, $rpx - 2), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
                        }
                        $relicBox.rowH = [int]($rpx * 1.6)
                        $rw = [int][Math]::Min($ra.Width * 0.3, [Math]::Max(300, $ra.Height * 0.36))
                        $rhAll = 16 + $relicBox.rowH * (1 + @($rd['rows']).Count) + [int]($rpx * 2.6)
                        $relicF.Bounds = New-Object System.Drawing.Rectangle ([int]($ra.X + $ra.Width - $rw - $ra.Width * 0.015)), ([int]($ra.Y + $ra.Height * 0.14)), $rw, $rhAll
                        if (-not $relicF.Visible) { $relicF.Show() }
                        $relicF.Invalidate()
                    }
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the relic rewards' -Err $_ -Hide $relicF }
            # The boss and Black Rain rings: each shown while the helper keeps it fresh (within 3 s).
            $ringsPlace = $null
            foreach ($gp in @(@($gauge, $gaugeBox, 'Gauge'), @($rainG, $rainBox, 'Rain'))) {
                try {
                    $gf = $gp[0]; $gbx = $gp[1]
                    $gd = $Box[$gp[2]]; $gdAt = $Box[$gp[2] + 'At']
                    $gFresh = $gd -and $gdAt -and ([DateTime]::UtcNow - [DateTime]$gdAt).TotalSeconds -lt $keepFor
                    # Its clocks counted here, from their start or end, whether the helper has sent anything since or not.
                    if ($gFresh) { $gd = Resolve-PantheonOverlayClocks -Data $gd -NowMs $nowU }
                    # A notification slides out from its ring: the ring stays (full: it has come) while it shows.
                    # (2026-12-19, in-game cost) Asked only for a ring with nothing fresh, and the queue looked through by a
                    # loop, not a pipeline (a quarter of the overlay's idle tick, twice a tick): the same answer.
                    if (-not $gFresh) {
                        $popHere = $popBox.phase -ne 'idle' -and $popBox.anchor -eq $gbx.name
                        if (-not $popHere) { foreach ($pq in $popQ) { if ($pq.anchor -eq $gbx.name) { $popHere = $true; break } } }
                        if ($popHere) { $gd = @{ pct = 100 }; $gFresh = $true }
                    }
                    if (-not $gFresh) { if ($gf.Visible) { $gf.Hide() }; $gbx.key = ''; $gbx['h'] = 0; continue }
                    $ga = $Box.Area
                    if (-not $ga -or $ga.Width -le 0) { $ga = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                    # (2026-12-13, the owner: "on racket missions, the black rain overlay blocks the game UI") Box.GaugeX: the
                    # rings' left edge in 1080-high rows when the game draws something of its own at the left (a Racket's chip
                    # counter, about 50 to 280 rows across); $null: the usual place, 1.2% of the width in.
                    $gx0 = $Box['GaugeX']
                    # (2026-12-22) Clear of Discord's overlay (its voice list) when it is over the rings' place: looked at once
                    # a second while a ring shows, the place worked out once a tick for both rings (Get-PantheonOverlayRingPlace).
                    if ($null -eq $ringsPlace) {
                        $rpk = ([int][Math]::Max(13, 14 * $ga.Height / 1080.0)) / 14.0
                        $rpLeft = $(if ($gx0) { $ga.X + [double]$gx0 * $ga.Height / 1080.0 } else { $ga.X + $ga.Width * 0.012 })
                        if ($nowU - [long]$discordBox.at -ge 1000) {
                            $discordBox.at = $nowU; $dsw = [System.Diagnostics.Stopwatch]::StartNew()
                            $discordBox.rects = @()
                            if ('Pantheon.OverlayNeighbours' -as [type]) {
                                try { $discordBox.rects = @(foreach ($dr in [Pantheon.OverlayNeighbours]::Discord($ga)) { , @($dr.X, $dr.Y, $dr.Width, $dr.Height) }) } catch { $discordBox.rects = @() }
                            }
                            $dms = $dsw.Elapsed.TotalMilliseconds; $discordBox.n++; $discordBox.ms += $dms; if ($dms -gt $discordBox.maxMs) { $discordBox.maxMs = $dms }
                            $Box['DiscordLook'] = @{ n = $discordBox.n; ms = $discordBox.ms; maxMs = $discordBox.maxMs; found = @($discordBox.rects).Count }
                        }
                        $rpOthers = @()
                        if ($rings.Visible) { $rb = $rings.Bounds; $rpOthers += , @($rb.X, $rb.Y, $rb.Width, $rb.Height) }
                        if ($life.Visible) { $lb = $life.Bounds; $rpOthers += , @($lb.X, $lb.Y, $lb.Width, $lb.Height) }
                        $rpW = [Math]::Max(236 * $rpk, [Math]::Max($(if ($gauge.Visible) { $gauge.Width } else { 0 }), $(if ($rainG.Visible) { $rainG.Width } else { 0 })))
                        $rpH = 74 * $rpk + [Math]::Max(0, [double]$gaugeBox['h'] - 66 * $rpk) + [Math]::Max(66 * $rpk, [double]$rainBox['h'])
                        $ringsPlace = Get-PantheonOverlayRingPlace -Area @($ga.X, $ga.Y, $ga.Width, $ga.Height) -Discord $discordBox.rects -Left $rpLeft -Width $rpW -Height $rpH -Others $rpOthers -State $discordBox.state -NowMs $nowU
                        $Box['RingsPlace'] = [string]$ringsPlace.why
                        # Moved, the rings' box in 1080-high rows, for the helper to blank out before it reads the panel
                        # (Get-PantheonOverlayRects): at the usual place they sit clear of it, as before.
                        $rpk1 = $ga.Height / 1080.0
                        $Box['RingsRect'] = $(if ($ringsPlace.why -eq 'under Discord' -or $ringsPlace.why -eq 'beside Discord') { @([int](($ringsPlace.left - $ga.X) / $rpk1), [int](($ringsPlace.top - $ga.Y) / $rpk1), ([int]($rpW / $rpk1) + 2), ([int]($rpH / $rpk1) + 2)) } else { $null })
                    }
                    # The ring below the boss's moves down when the boss's box is taller (a long warning): its height is in the key.
                    $gkey = Get-PantheonOverlayGaugeKey -Data $gd -AreaHeight $ga.Height -X0 $(if ($ringsPlace.why -eq 'usual') { $gx0 } else { "$gx0|$($ringsPlace.left)|$($ringsPlace.top)" }) -BoxHeight $(if ($gbx.slot) { $gaugeBox['h'] } else { '' })
                    if ($gkey -ne $gbx.key) {
                        $gbx.key = $gkey; $gbx.data = $gd
                        $gpx = [int][Math]::Max(13, 14 * $ga.Height / 1080.0)
                        if ($gpx -ne $gbx.px) {
                            if ($gbx.small) { $gbx.small.Dispose(); $gbx.big.Dispose() }
                            $gbx.px = $gpx
                            $gbx.small = New-Object System.Drawing.Font('Segoe UI', [single]$gpx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
                            $gbx.big = New-Object System.Drawing.Font('Segoe UI', [single]($gpx * 1.6), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
                        }
                        $gk = $gpx / 14.0
                        $gleft = $(if ($gx0) { $ga.X + [double]$gx0 * $ga.Height / 1080.0 } else { $ga.X + $ga.Width * 0.012 })
                        # (2026-12-14) The note wrapped by its measured width (the ring and its gap take 76 of the box's width); more
                        # than two lines at the usual width: the box made wider (400), then as tall as its lines need.
                        $gw = [int](236 * $gk); $gh = [int](66 * $gk); $nl = @(); $nt = [string]$gd['note']
                        if ($nt) {
                            $mg = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
                            $wrapAt = { param([double]$maxW)
                                $ls = New-Object System.Collections.ArrayList; $cur = ''
                                foreach ($wd in ($nt -split ' ')) {
                                    $try = $(if ($cur) { "$cur $wd" } else { $wd })
                                    if ($cur -and $mg.MeasureString($try, $gbx.small).Width -gt $maxW) { [void]$ls.Add($cur); $cur = $wd } else { $cur = $try }
                                }
                                if ($cur) { [void]$ls.Add($cur) }
                                $ls.ToArray()
                            }
                            $nl = @(& $wrapAt ($gw - 76 * $gk))
                            if ($nl.Count -gt 2) { $gw = [int](400 * $gk); $nl = @(& $wrapAt ($gw - 76 * $gk)) }
                            $glh = $mg.MeasureString('Ag', $gbx.small).Height - 2 * $gk
                            $gh = [int][Math]::Max($gh, (2 + $nl.Count) * $glh + 12 * $gk)
                            $mg.Dispose()
                        }
                        $gbx['noteLines'] = $nl; $gbx['h'] = $gh
                        $gbelow = $(if ($gbx.slot -and $gaugeBox['h']) { [Math]::Max(0, $gaugeBox['h'] - 66 * $gk) } else { 0 })
                        # (2026-12-22) Away from Discord's overlay: the place worked out above; else the usual place, as before.
                        if ($ringsPlace.why -eq 'usual' -or $ringsPlace.why -eq 'no room') { $gf.Bounds = New-Object System.Drawing.Rectangle ([int]$gleft), ([int]($ga.Y + $ga.Height * 0.40 + $gbx.slot * 74 * $gk + $gbelow)), $gw, $gh }
                        else { $gf.Bounds = New-Object System.Drawing.Rectangle ([int]$ringsPlace.left), ([int]($ringsPlace.top + $gbx.slot * 74 * $gk + $gbelow)), $gw, $gh }
                        if (-not $gf.Visible) { $gf.Show() }
                        $gf.Invalidate()
                    }
                } catch { Add-PantheonOverlayFault -Box $Box -Piece $(if ($gp[2] -eq 'Rain') { 'the Black Rain ring' } else { 'the boss ring' }) -Err $_ -Hide $gp[0]; $gp[1].key = '' }
            }
            # (2026-12-23) No ring shown this tick: the place kept for them goes too (Get-PantheonOverlayRingPlace -Hidden).
            if ($null -eq $ringsPlace) { $Box['RingsRect'] = $null; [void](Get-PantheonOverlayRingPlace -State $discordBox.state -Hidden) }
            try {
                # The siphon rings: shown while the helper keeps them fresh (within 3 s).
                $sd = @($Box.Siphons)
                $sFresh = $sd.Count -gt 0 -and $Box.SiphonsAt -and ([DateTime]::UtcNow - [DateTime]$Box.SiphonsAt).TotalSeconds -lt $keepRead
                if (-not $sFresh) { if ($rings.Visible) { $rings.Hide() }; $ringBox.key = '' }
                else {
                    $sa = $Box.Area
                    if (-not $sa -or $sa.Width -le 0) { $sa = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                    $skey = (@($sd | ForEach-Object { "$($_.pct)@$($_.y)s$($_['shield'])" }) -join ',') + "|$($sa.X),$($sa.Y),$($sa.Height)"
                    if ($skey -ne $ringBox.key) {
                        $ringBox.key = $skey; $ringBox.data = $sd
                        $k = $sa.Height / 1080.0; $ringBox.k = $k
                        $tops = @($sd | ForEach-Object { [int]$_.y }); $lo = ($tops | Measure-Object -Minimum).Minimum; $hi = ($tops | Measure-Object -Maximum).Maximum
                        $ringBox.top = $lo - 16
                        $spx = [int][Math]::Max(11, 15 * $k)
                        if ($spx -ne $ringBox.px) { if ($ringBox.font) { $ringBox.font.Dispose() }; $ringBox.px = $spx; $ringBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$spx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                        # Right of the panel's text (KUVA HARVESTER ends about 225 rows in), the ring's middle at 262.
                        $rx = @($sd | Where-Object { $_['x'] } | ForEach-Object { [int]$_['x'] } | Select-Object -First 1); $rx = $(if ($rx.Count) { $rx[0] } else { 228 })
                        $rings.Bounds = New-Object System.Drawing.Rectangle ([int]($sa.X + $rx * $k)), ([int]($sa.Y + $ringBox.top * $k)), ([int](68 * $k)), ([int](($hi - $lo + 90) * $k))
                        if (-not $rings.Visible) { $rings.Show() }
                        $rings.Invalidate()
                    }
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the siphon rings' -Err $_ -Hide $rings; $ringBox.key = '' }
            # (2026-12-15) Told to the helper while they show (kept while it was busy): it blanks them out of its next look.
            $Box.RingsShown = [bool]$rings.Visible
            try {
                # (2026-12-16, asked) The kill rate: shown while the helper keeps it fresh, right-aligned at row 440, the
                # booster column then below it.
                try {
                    $kd = $Box['Kills']
                    $kFresh = $kd -and $Box['KillsAt'] -and ([DateTime]::UtcNow - [DateTime]$Box['KillsAt']).TotalSeconds -lt $keepRead
                    if (-not $kFresh) { if ($killF.Visible) { $killF.Hide() }; $killBox.key = '' }
                    else {
                        $ka = $Box.Area
                        if (-not $ka -or $ka.Width -le 0) { $ka = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                        $kkey = "$($kd.text)|$($kd.exact)|$($ka.X),$($ka.Y),$($ka.Width),$($ka.Height)"
                        if ($kkey -ne $killBox.key) {
                            $killBox.key = $kkey; $killBox.text = [string]$kd.text; $killBox.exact = [bool]$kd.exact
                            $kk = $ka.Height / 1080.0
                            $kpx = [int][Math]::Max(11, 14 * $kk)
                            if ($kpx -ne $killBox.px) { if ($killBox.font) { $killBox.font.Dispose() }; $killBox.px = $kpx; $killBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$kpx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                            $ksz = [System.Windows.Forms.TextRenderer]::MeasureText($killBox.text, $killBox.font)
                            # (2026-12-16) Defense's wave in lines: the box as high as its lines.
                            $kLines = [Math]::Max(1, ($killBox.text -split "`n").Count)
                            $kw = [int]($ksz.Width + 16 * $kk); $kh = [int]([Math]::Max(24 * $kk, $ksz.Height + 8 * $kk)); $killBox.rows = [int](24 * $kLines + 8 * ($kLines - 1))
                            $killF.Bounds = New-Object System.Drawing.Rectangle ([int]($ka.X + $ka.Width - $kw - 12 * $kk)), ([int]($ka.Y + 440 * $kk)), $kw, $kh
                            if (-not $killF.Visible) { $killF.Show() }
                            $killF.Invalidate()
                        }
                    }
                } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the kill rate' -Err $_ -Hide $killF; $killBox.key = '' }
                $Box.KillsShown = [bool]$killF.Visible
                # (plan 55) The movement trail: shown while the reader keeps it fresh (1 s), centred on the map's arrow.
                try {
                    $td = $Box['Trail']
                    $tFresh = $td -and $Box['TrailAt'] -and ([DateTime]::UtcNow - [DateTime]$Box['TrailAt']).TotalSeconds -lt 1.0 -and @($td.points).Count -ge 2 -and $td.arrow
                    if (-not $tFresh) { if ($trailF.Visible) { $trailF.Hide() }; $trailBox.key = ''; $trailBox.ext = $null }
                    else {
                        $ta = $Box.Area
                        if (-not $ta -or $ta.Width -le 0) { $ta = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                        # (2026-12-18, in-game cost) Drawn again only when what it shows changed: the line's points (to the
                        # pixel), the band, the place, the colour; and once a second for the line's fading while the player stands.
                        $tkey = "$(@(foreach ($tp in @($td.points)) { "$([int]$tp[0]),$([int]$tp[1])" }) -join ';')|$(@($td['band']).Count)|$($td.arrow -join ',')|$($td['colour'])|$($ta.X),$($ta.Y),$($ta.Width),$($ta.Height)|$([long]([DateTime]::UtcNow.Ticks / 10000000))"
                        if ($tkey -ne $trailBox.key) {
                            $trailBox.key = $tkey; $trailBox.points = @($td.points); $trailBox.band = $(if ($td['band']) { [single[]]$td.band } else { $null }); $trailBox.colour = [string]$td['colour']; $trailBox.seconds = $(if ($td['seconds']) { [double]$td.seconds } else { 10 }); $trailBox.k = $ta.Height / 1080.0
                            $tside = [int]($ta.Height * 0.6)
                            $tb = New-Object System.Drawing.Rectangle ([int]$td.arrow[0] - [int]($tside / 2)), ([int]$td.arrow[1] - [int]($tside / 2)), $tside, $tside
                            # (2026-12-19, in-game cost) Only the part the old line and the new one can cover is drawn again
                            # (TrailDraw.Extent): outside it the window is the see-through colour before and after, so it
                            # shows the very pixels a whole repaint would (checked frame by frame on the tuning set's trails,
                            # band on and off, five window sizes); about a fifth of the window a look instead of all of it.
                            # The whole window when it moved or was hidden, or after a fault.
                            $tAll = $null -eq $trailBox['ext']
                            if ($trailF.Bounds -ne $tb) { $trailF.Bounds = $tb; $tAll = $true }
                            if (-not $trailF.Visible) { $trailF.Show(); $tAll = $true }
                            $tOld = $trailBox['ext']; $tExt = [Pantheon.TrailDraw]::Extent($trailF.Width, [object[]]@($trailBox.points), $trailBox.band, [double]$trailBox.k); $trailBox.ext = $tExt
                            if ($tAll) { $trailF.Invalidate() }
                            elseif ($tOld.IsEmpty) { if (-not $tExt.IsEmpty) { $trailF.Invalidate($tExt) } }
                            elseif ($tExt.IsEmpty) { $trailF.Invalidate($tOld) }
                            else { $trailF.Invalidate([System.Drawing.Rectangle]::Union($tOld, $tExt)) }
                        }
                    }
                } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the movement trail' -Err $_ -Hide $trailF; $trailBox.key = ''; $trailBox.ext = $null }
                # (2026-12-15, asked) The booster column: shown while the helper keeps it fresh; its times counted here.
                $bd = @($Box.Boosts | Where-Object { $_ })
                $bFresh = $bd.Count -gt 0 -and $Box.BoostsAt -and ([DateTime]::UtcNow - [DateTime]$Box.BoostsAt).TotalSeconds -lt $keepRead
                if (-not $bFresh) { if ($boostF.Visible) { $boostF.Hide() }; $boostBox.key = '' }
                else {
                    $ba = $Box.Area
                    if (-not $ba -or $ba.Width -le 0) { $ba = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                    # (2026-12-16) The columns keep to a band, rows 440 to 790 of 1080 (below the names and health bars of
                    # a full squad of six at the top right, asked: "When I have 5 other teammates some of their names get
                    # covered"; above the companion's bar), at 0.82 of their first size; with more rows than fit, every
                    # circle, text and gap is made smaller together (to no less than 0.5). (2026-12-17, review) Nine rows
                    # under the kill box, or twelve, still ran past row 790 at 0.5: the column is then cut, its last row
                    # saying "+N more" (Get-PantheonOverlayBoostFit).
                    $bRowsAll = 1 + [int](@($bd | ForEach-Object { [int]$_['row'] }) | Measure-Object -Maximum).Maximum
                    # (2026-12-16) Below the kill box when it shows (row 470 for one line; Defense's wave is taller).
                    $bTop = $(if ($killF.Visible) { 446 + $(if ($killBox["rows"]) { [int]$killBox["rows"] } else { 24 }) } else { 440 })
                    $bLay = Get-PantheonOverlayBoostFit -Rows $bRowsAll -Top $bTop
                    $bRows = [int]$bLay.rows; $bMore = 0
                    if ($bLay.cut) { $bKeep = @($bd | Where-Object { [int]$_['row'] -lt $bRows - 1 }); $bMore = $bd.Count - $bKeep.Count; $bd = $bKeep }
                    $texts = @($bd | ForEach-Object { Format-PantheonOverlayBoostTime -To ([long]$_.to) -NowMs $nowU })
                    $bkey = (@($bd | ForEach-Object { "$($_.icon)|$($_.mult)|$($_.ring)|$($_['row'])|$($_['col'])" }) -join ',') + '#' + ($texts -join ',') + "|$($ba.X),$($ba.Y),$($ba.Width),$($ba.Height)|$($killF.Visible)|$($killBox['rows'])|+$bMore"
                    if ($bkey -ne $boostBox.key) {
                        $boostBox.key = $bkey; $boostBox.data = $bd; $boostBox.texts = $texts
                        $boostBox['more'] = $bMore; $boostBox['moreRow'] = $bRows - 1
                        # $k: pixels per 1080-high row, times the column's size.
                        $k = $ba.Height / 1080.0 * [double]$bLay.fit; $boostBox.k = $k
                        $bpx = [int][Math]::Max(11, 14 * $k)
                        if ($bpx -ne $boostBox.px) {
                            if ($boostBox.font) { $boostBox.font.Dispose() }; if ($boostBox.small) { $boostBox.small.Dispose() }
                            $boostBox.px = $bpx
                            $boostBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$bpx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
                            $boostBox.small = New-Object System.Drawing.Font('Segoe UI', [single][Math]::Max(9, 11 * $k), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
                        }
                        foreach ($d in $bd) {
                            $ip = [string]$d.icon
                            if ($ip -and -not $boostBox.imgs.ContainsKey($ip)) {
                                # Read once into memory (the file is not held open); none when it cannot be read: the two letters instead.
                                $boostBox.imgs[$ip] = $null
                                # (2026-12-18, wave C [71]) A copy of its own, so the stream it was read from is closed at once.
                                try {
                                    if ([System.IO.File]::Exists($ip)) {
                                        $ms = New-Object System.IO.MemoryStream (, [System.IO.File]::ReadAllBytes($ip))
                                        try { $tmp = New-Object System.Drawing.Bitmap $ms; try { $boostBox.imgs[$ip] = New-Object System.Drawing.Bitmap $tmp } finally { $tmp.Dispose() } } finally { $ms.Dispose() }
                                    }
                                } catch { }
                            }
                        }
                        # At the right edge from row 440, one circle and its time every 76 (fitted) rows.
                        $bCols = 1 + [int](@($bd | ForEach-Object { [int]$_['col'] }) | Measure-Object -Maximum).Maximum
                        $bw = [int](84 * $bCols * $k); $bh = [int]((76 * $bRows + 8) * $k)
                        if ($bMore -gt 0) { $bw = [int][Math]::Max($bw, [System.Windows.Forms.TextRenderer]::MeasureText(('+' + $bMore + ' more'), $boostBox.font).Width + 10 * $k) }
                        $boostF.Bounds = New-Object System.Drawing.Rectangle ([int]($ba.X + $ba.Width - $bw - 12 * $ba.Height / 1080.0)), ([int]($ba.Y + $bTop * $ba.Height / 1080.0)), $bw, $bh
                        if (-not $boostF.Visible) { $boostF.Show() }
                        $boostF.Invalidate()
                    }
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the booster column' -Err $_ -Hide $boostF; $boostBox.key = '' }
            try {
                # Life support's time left: shown while the helper keeps it fresh (within 3 s); its clock is counted here.
                $ld = Resolve-PantheonOverlayClocks -Data $Box.LifeLeft -NowMs $nowU
                $lFresh = $ld -and $Box.LifeLeftAt -and ([DateTime]::UtcNow - [DateTime]$Box.LifeLeftAt).TotalSeconds -lt $keepLeft
                if (-not $lFresh) { if ($life.Visible) { $life.Hide() }; $lifeBox.key = '' }
                else {
                    $la = $Box.Area
                    if (-not $la -or $la.Width -le 0) { $la = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                    $lkey = "$($ld.text)|$($ld.x),$($ld.y)|$($la.X),$($la.Y),$($la.Height)"
                    if ($lkey -ne $lifeBox.key) {
                        $lifeBox.key = $lkey; $lifeBox.text = [string]$ld.text
                        $k = $la.Height / 1080.0
                        $lpx = [int][Math]::Max(11, 15 * $k)
                        if ($lpx -ne $lifeBox.px) { if ($lifeBox.font) { $lifeBox.font.Dispose() }; $lifeBox.px = $lpx; $lifeBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$lpx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                        # Right of the percentage, under LIFE SUPPORT SYSTEM (owner: "closer to the life support UI"). The
                        # helper blanks this box out of the frame before reading the panel (it lost the percentage under
                        # it). Box: the same place in Get-PantheonOverlayRects.
                        $lr = Get-PantheonOverlayLifeRect -X ([int]$ld.x) -Y ([int]$ld.y)
                        $life.Bounds = New-Object System.Drawing.Rectangle ([int]($la.X + $lr[0] * $k)), ([int]($la.Y + $lr[1] * $k)), ([int]($lr[2] * $k)), ([int]($lr[3] * $k))
                        if (-not $life.Visible) { $life.Show() }
                        $life.Invalidate()
                    }
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the time left' -Err $_ -Hide $life; $lifeBox.key = '' }
            $Box.LifeShown = [bool]$life.Visible
            try {
                # The Joker's code: shown while the helper keeps it fresh (within 3 s), at the right, a third of the way down.
                # (2026-12-15) Its three-second ring is counted here (clocks); the code itself stays while the helper is busy.
                $jd = Resolve-PantheonOverlayClocks -Data $Box.Joker -NowMs $nowU
                $jFresh = $jd -and ($jd.img -or $jd['mode']) -and $Box.JokerAt -and ([DateTime]::UtcNow - [DateTime]$Box.JokerAt).TotalSeconds -lt $(if ($jd.img) { $keepFor } else { $keepRead })
                if (-not $jFresh) { if ($joker.Visible) { $joker.Hide() }; $jokerBox.key = ''; $Box.JokerRect = $null }
                else {
                    $ja = $Box.Area
                    if (-not $ja -or $ja.Width -le 0) { $ja = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                    $jkey = "$($jd.key)|$(if ($jd['clocks']) { [int]([double]$jd['left'] * 30) })|$($ja.X),$($ja.Y),$($ja.Width),$($ja.Height)"
                    if ($jkey -ne $jokerBox.key) {
                        $jokerBox.key = $jkey; $jokerBox.img = $jd.img; $jokerBox.mode = $jd['mode']; $jokerBox.left = $(if ($null -ne $jd['left']) { [double]$jd['left'] } else { 1.0 })
                        $k = $ja.Height / 1080.0
                        $jpx = [int][Math]::Max(12, 15 * $k)
                        if ($jpx -ne $jokerBox.px) { if ($jokerBox.font) { $jokerBox.font.Dispose() }; $jokerBox.px = $jpx; $jokerBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$jpx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                        if (-not $jokerBox.small -or $jokerBox.small.Size -ne [single][Math]::Max(10, $jpx * 0.8)) { if ($jokerBox.small) { $jokerBox.small.Dispose() }; $jokerBox.small = New-Object System.Drawing.Font('Segoe UI', [single][Math]::Max(10, $jpx * 0.8), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel) }
                        if ($jd.img) { $jw = $jd.img.Width + 20; $jh = $jd.img.Height + $jpx + 24 } else { $jh = [int]($jpx * 4 + 16); $jw = [int]($jh + $jpx * 12) }
                        $jx = [int]($ja.Width - $jw - 24 * $k); $jy = [int]($ja.Height * 0.36)
                        # Its place in the game's picture, for the helper to blank out before it looks for a Joker.
                        $Box.JokerRect = @($jx, $jy, $jw, $jh)
                        $joker.Bounds = New-Object System.Drawing.Rectangle ([int]($ja.X + $jx)), ([int]($ja.Y + $jy)), $jw, $jh
                        if (-not $joker.Visible) { $joker.Show() }
                        $joker.Invalidate()
                    }
                }
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the Joker box' -Err $_ -Hide $joker; $jokerBox.key = ''; $Box.JokerRect = $null }
            try {
                $now = [DateTime]::UtcNow
                $changed = $false
                while ($Box.Queue.Count -gt 0) {
                    $q = $Box.Queue[0]; $Box.Queue.RemoveAt(0)
                    # (2026-12-14, the owner: the Hokra Sten warning slid out 'way too big') The slide-out says only the headline: a
                    # boss's tip (after ': beware') is already in the ring's own box, so it is not repeated two lines high beside it.
                    if ([string]$q.kind -in 'boss', 'rain') { if ($popQ.Count -lt 4) { [void]$popQ.Add(@{ text = ([string]$q.text -split ': beware', 2)[0]; anchor = [string]$q.kind }) }; continue }
                    # (2026-12-12, the owner's ask) The cryopod's health alerts slide out of its ring while it shows; a toast otherwise.
                    if ([string]$q.kind -eq 'alert' -and ([string]$q.text).StartsWith('The cryopod') -and $rings.Visible -and @($ringBox.data | Where-Object { $_['cryo'] }).Count) { if ($popQ.Count -lt 4) { [void]$popQ.Add(@{ text = [string]$q.text; anchor = 'cryo' }) }; continue }
                    $secs = $(if ($q.kind -in 'alert', 'boss', 'rain') { 7 } else { 5 })
                    [void]$shown.Add(@{ text = [string]$q.text; kind = [string]$q.kind; until = $now.AddSeconds($secs); h = 0 })
                    while ($shown.Count -gt 3) { $shown.RemoveAt(0) }
                    $changed = $true
                }
                for ($i = $shown.Count - 1; $i -ge 0; $i--) { if ($shown[$i].until -lt $now) { $shown.RemoveAt($i); $changed = $true } }
                $Box.Showing = $shown.Count
                if ($shown.Count -eq 0) { if ($form.Visible) { $form.Hide() }; return }
                if (-not $changed -and $form.Visible) { return }
                # Size: 30% of the game's width (at least 360 px), a line or two each; placed at the top middle, under the
                # boss bar (17% down), on the game's screen.
                $area = $Box.Area
                if (-not $area -or $area.Width -le 0) { $area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                $w = [int][Math]::Max(360, $area.Width * 0.3)
                # Text 16 px on a 1080-high game, in step with its height (14 at least).
                $px = [int][Math]::Max(14, 16 * $area.Height / 1080.0)
                if ($px -ne $fontBox.px) { $fontBox.font.Dispose(); $fontBox.px = $px; $fontBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$px, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                $g = $form.CreateGraphics()
                $total = 0
                foreach ($t in $shown) { $t.h = [int][Math]::Ceiling($g.MeasureString($t.text, $fontBox.font, $w - 24).Height) + 16; $total += $t.h + 6 }
                $g.Dispose()
                $form.Bounds = New-Object System.Drawing.Rectangle ([int]($area.X + ($area.Width - $w) / 2)), ([int]($area.Y + $area.Height * 0.17)), $w, ([int][Math]::Max(10, $total))
                if (-not $form.Visible) { $form.Show() }
                $form.Invalidate()
            } catch { Add-PantheonOverlayFault -Box $Box -Piece 'the toasts' -Err $_ -Hide $form }
        })
        $timer.Start()
        $Box.Ready = $true
        [System.Windows.Forms.Application]::Run()
    } catch {
        $Box.Error = $_.Exception.Message
    } finally {
        $Box.Ended = $true
    }
}

function Get-PantheonOverlayRects {
    # (2026-12-12) Where the overlay draws over the objective panel just now, in 1080-high rows (@(x, y, w, h) each):
    # (until 2026-12-23 the helper blanked these out of a frame before reading the panel, when it copied the screen; the game window's own picture never holds them) so it never read its own boxes (the siphon
    # ring's "100%" was read as a percentage, and the percentage was lost under the time-left box).
    param($Box)
    $out = @()
    if (-not $Box) { return ,$out }
    $now = [DateTime]::UtcNow
    $ld = $Box['LifeLeft']
    # (2026-12-15) Or while the overlay still shows it (kept while the helper was busy: Box.LifeShown, Box.RingsShown).
    if ($ld -and ($Box['LifeShown'] -or ($Box['LifeLeftAt'] -and ($now - [DateTime]$Box['LifeLeftAt']).TotalSeconds -lt 4))) { $out += ,@(([int]$ld.x + 46), ([int]$ld.y - 3), 118, 21) }
    # (2026-12-12) The cryopod's alert sliding out of its ring.
    if ($Box['PopRect']) { $out += ,@($Box['PopRect']) }
    # (2026-12-22) The boss and Black Rain rings while they are moved away from Discord's overlay (their usual place is
    # clear of the panel).
    if ($Box['RingsRect']) { $out += ,@($Box['RingsRect']) }
    $sd = @($Box['Siphons'] | Where-Object { $_ })
    if ($sd.Count -and ($Box['RingsShown'] -or ($Box['SiphonsAt'] -and ($now - [DateTime]$Box['SiphonsAt']).TotalSeconds -lt 4))) {
        $ys = @($sd | ForEach-Object { [int]$_.y }); $lo = ($ys | Measure-Object -Minimum).Minimum; $hi = ($ys | Measure-Object -Maximum).Maximum
        $rx = @($sd | Where-Object { $_['x'] } | ForEach-Object { [int]$_['x'] } | Select-Object -First 1); $rx = $(if ($rx.Count) { $rx[0] } else { 228 })
        $out += ,@($rx, ($lo - 16), 68, ($hi - $lo + 90))
    }
    return ,$out
}

function Start-PantheonOverlay {
    # Starts the toast window's thread (nothing shows until a toast is queued). Returns @{ Box; Shell; Runspace;
    # Handle } or throws when it did not come up.
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Error = ''; Stop = $false; Showing = 0; Area = $null; Panel = @(); PanelAt = $null; Relic = $null; RelicAt = $null; Gauge = $null; GaugeAt = $null; Rain = $null; RainAt = $null; Siphons = @(); SiphonsAt = $null; LifeLeft = $null; LifeLeftAt = $null; Kills = $null; KillsAt = $null; KillsShown = $false; Trail = $null; TrailAt = $null; Joker = $null; JokerAt = $null; JokerRect = $null; Boosts = @(); BoostsAt = $null; Beat = $null; RingsShown = $false; LifeShown = $false; Told = $null; FaultSeen = @{}; Snap = $null; Snapped = $null
        Faults = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList))
        Retired = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList))   # (2026-12-18, wave C [71]) pictures the helper is done with
        Queue = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)) })
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
    $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    # The parts first, in a call of their own that has ended before the overlay's script starts: they stay known on
    # the thread, and the script calls them. (As two statements of one call, AddStatement, the script never came up:
    # tried on 2026-12-15, 15 seconds without a word and no error.)
    # (2026-12-19) With a time limit: a call that never came back held the test suite for 100 minutes.
    try {
        $partsCall = $shell.AddScript($script:OverlayParts.ToString()).BeginInvoke()
        if (-not $partsCall.AsyncWaitHandle.WaitOne(15000)) { throw 'its parts did not load in 15 s' }
        [void]$shell.EndInvoke($partsCall)
    }
    catch { $why = $_.Exception.Message; try { [void]$shell.BeginStop($null, $null) } catch { }; throw "The overlay could not start: $why" }
    $shell.Commands.Clear()
    [void]$shell.AddScript($script:OverlayScript.ToString()).AddArgument($box)
    if (-not ('Pantheon.FormThreadGuard' -as [type])) { try { Add-Type -Path (Join-Path $PSScriptRoot 'PantheonFormThreadGuard.cs') -ReferencedAssemblies System.Windows.Forms -ErrorAction Stop -WarningAction SilentlyContinue } catch { } }   # (2026-12-20) its errors never show a box
    # (2026-12-22) Discord's overlay windows, for the rings to keep clear of; without it the rings keep their usual place.
    if (-not ('Pantheon.OverlayNeighbours' -as [type])) { try { Add-Type -Path (Join-Path $PSScriptRoot 'PantheonOverlayNeighbours.cs') -ReferencedAssemblies System.Drawing -ErrorAction Stop -WarningAction SilentlyContinue } catch { } }
    $handle = $shell.BeginInvoke()
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $box.Ready -and -not $box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    if (-not $box.Ready) {
        $why = $(if ($box.Error) { $box.Error } else { 'it did not start in time' })
        try { if ($shell.BeginStop($null, $null).AsyncWaitHandle.WaitOne(5000)) { $shell.Dispose(); $runspace.Dispose() } } catch { }
        throw "The overlay could not start: $why"
    }
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle }
}

function Stop-PantheonOverlay {
    param($Overlay)
    if (-not $Overlay) { return }
    $Overlay.Box.Stop = $true
    # (2026-12-20) Up to 15 s for its thread to leave its message loop and end (3 s was too short for a busy PC or Idle
    # priority, and a pipeline stopped while its windows still ran scripts showed Windows Forms' "Unhandled exception" box).
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $Overlay.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    # (2026-12-19) Stopped with a time limit too: Stop() waits for ever on a thread that does not answer (a test run sat
    # 100 minutes here). A shell that has not stopped in 5 s is left to end with the process, not disposed (that waits too).
    $stopped = $Overlay.Handle.IsCompleted
    if (-not $stopped) { try { $stopped = $Overlay.Shell.BeginStop($null, $null).AsyncWaitHandle.WaitOne(5000) } catch { } }
    if (-not $stopped) { try { $Overlay.Box.Error = 'it did not stop in time' } catch { }; return }
    try { $Overlay.Shell.Dispose(); $Overlay.Runspace.Dispose() } catch { }
    if ($Overlay.Box['ThreadErrors']) { Write-Host ("The overlay: {0} error(s) on its thread were caught, the last: {1}" -f $Overlay.Box['ThreadErrors'], $Overlay.Box['ThreadError']) }
}

function Add-PantheonOverlayRetired {
    # (2026-12-18, wave C [71]) A picture the helper is done with (a Joker code replaced or ended): handed to the
    # overlay's thread, which frees it once it no longer shows it; with no overlay running, freed at once. Freeing it
    # here could pull it from under a drawing on the overlay's thread.
    param($Overlay, $Image)
    if (-not $Image) { return }
    if ($Overlay -and -not $Overlay.Box.Ended -and -not $Overlay.Box.Stop -and $Overlay.Box.Contains('Retired')) {
        if (-not $Overlay.Box.Retired.Contains($Image)) { [void]$Overlay.Box.Retired.Add($Image) }
        return
    }
    try { $Image.Dispose() } catch { }
}

function Read-PantheonOverlayErrors {
    # (2026-12-15) What the overlay's thread could not do since the last call: each piece of it runs in its own try and
    # leaves what went wrong in Box.Faults (each different error once, "<the piece>: <message> (line N: <the line>)").
    # Whatever its shell's error stream holds is told too. That stream is only ever counted and emptied (ReadAll):
    # listing it waits for ever while the overlay runs, and so does passing it through $( ) or a pipeline (the helper
    # would stop with it). Nothing when there is none.
    param($Overlay)
    $out = @()
    if (-not $Overlay -or -not $Overlay.Box) { return $out }
    try {
        $faults = $Overlay.Box['Faults']
        while ($null -ne $faults -and $faults.Count -gt 0) { $out += [string]$faults[0]; $faults.RemoveAt(0) }
        if ($Overlay.Shell -and $Overlay.Shell.Streams.Error.Count -gt 0) {
            if (-not $Overlay.Box['Told']) { $Overlay.Box['Told'] = @{} }
            $told = $Overlay.Box['Told']
            $records = $Overlay.Shell.Streams.Error.ReadAll()
            for ($i = 0; $i -lt $records.Count; $i++) {
                $e = $records[$i]
                $text = [string]$e.Exception.Message
                $ii = $e.InvocationInfo
                if ($ii) { $ln = ([string]$ii.Line).Trim(); if ($ln.Length -gt 120) { $ln = $ln.Substring(0, 120) + '...' }; $text += " (line $($ii.ScriptLineNumber): $ln)" }
                if ($told.ContainsKey($text) -or $told.Count -ge 50) { continue }
                $told[$text] = 1; $out += $text
            }
        }
    } catch { }
    return $out
}

function Get-PantheonOverlayToasts {
    # The live events to show over the game since the last call: notify events of a mission, at most 20 s old, as
    # @{ text; kind }. Seen is a hashtable kept by the caller ({ id }): the first call only marks where the events are,
    # so nothing from before Pantheon was looking is shown.
    param($Live, $Seen, [long]$NowMs)
    $out = @()
    if (-not $Live) { return $out }
    $events = @($Live.events)
    $top = $(if ($events.Count) { [long]$events[$events.Count - 1].id } else { -1 })
    if ($null -eq $Seen.id) { $Seen.id = $top; return $out }
    foreach ($e in $events) {
        if ([long]$e.id -le [long]$Seen.id) { continue }
        if ($e.notify -and ($NowMs - [long]$e.at) -le 20000) { $out += @{ text = [string]$e.text; kind = [string]$e.kind } }
    }
    $Seen.id = $top
    return $out
}

Export-ModuleMember -Function Start-PantheonOverlay, Add-PantheonOverlayRetired, Format-PantheonOverlayBoostTime, Get-PantheonOverlayBoostFit, New-PantheonOverlayBrush, New-PantheonOverlayPen, New-PantheonOverlayFormat, Clear-PantheonOverlayBag, Stop-PantheonOverlay, Get-PantheonOverlayToasts, Get-PantheonOverlayRects, Read-PantheonOverlayErrors, Resolve-PantheonOverlayClocks, Get-PantheonOverlayGaugeKey, Get-PantheonOverlayRingPlace
