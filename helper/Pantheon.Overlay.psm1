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
# next 10 seconds (Box.Gauge: @{ pct; at; curve }, Box.GaugeAt), a bar and its percentage over a strip of how the
# chance rises from the last boss on. It goes when the helper stops refreshing it.
# (2026-12-12, the owner's ask) And in a Kuva survival, a ring beside each running Kuva siphon's block in the objective
# panel with its health left (Box.Siphons: @(@{ pct; y }), y the block's number in 1080-high rows; Box.SiphonsAt). They
# go when the helper stops refreshing them.
# (2026-12-12, the owner's ask) And in a survival, "Time Left: N:NN" beside life support's percentage (Box.LifeLeft:
# @{ text; x; y }, the percentage's place in 1080-high rows; Box.LifeLeftAt).

Set-StrictMode -Version 2.0

$script:OverlayScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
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
        $gauge = New-Object Pantheon.ToastForm
        $gauge.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
        $gauge.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $gauge.ShowInTaskbar = $false
        $gauge.TopMost = $true
        $gauge.BackColor = [System.Drawing.Color]::FromArgb(255, 1, 2, 3)
        $gauge.TransparencyKey = $gauge.BackColor
        $gauge.Size = New-Object System.Drawing.Size 10, 10
        $gaugeBox = @{ key = ''; data = $null; px = 0; small = $null; big = $null }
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
        $life.add_Paint({
            param($s, $e)
            if (-not $lifeBox.font) { return }
            $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
            $w = $life.Width - 1; $h = $life.Height - 1; $rad = [Math]::Min(6, [int]($h / 2))
            $path = New-Object System.Drawing.Drawing2D.GraphicsPath
            $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
            $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
            $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
            $sz = $g.MeasureString($lifeBox.text, $lifeBox.font)
            $g.DrawString($lifeBox.text, $lifeBox.font, (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))), [single](($w - $sz.Width) / 2), [single](($h - $sz.Height) / 2))
            $path.Dispose()
        })
        $colours = @{ alert = @(232, 96, 64); boss = @(214, 170, 72); rain = @(150, 110, 220); squad = @(90, 170, 230); hint = @(64, 200, 220); objective = @(200, 200, 200); extra = @(140, 210, 120) }
        $fontBox = @{ px = 16; font = (New-Object System.Drawing.Font('Segoe UI', 16, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)) }
        $form.add_Paint({
            param($s, $e)
            $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'ClearTypeGridFit'
            $y = 0
            foreach ($t in $shown) {
                $c = $colours[[string]$t.kind]; if (-not $c) { $c = $colours.objective }
                $h = $t.h
                $path = New-Object System.Drawing.Drawing2D.GraphicsPath
                $rad = 8; $w = $form.Width - 1
                $path.AddArc(0, $y, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, $y, $rad * 2, $rad * 2, 270, 90)
                $path.AddArc($w - $rad * 2, $y + $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $y + $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
                $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
                $g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, $c[0], $c[1], $c[2]))), 0, $y + 4, 4, $h - 8)
                $g.DrawString([string]$t.text, $fontBox.font, (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))), (New-Object System.Drawing.RectangleF 14, ($y + 8), ($w - 24), ($h - 12)))
                $path.Dispose()
                $y += $h + 6
            }
        })
        $panel.add_Paint({
            param($s, $e)
            $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'ClearTypeGridFit'
            $w = $panel.Width - 1; $h = $panel.Height - 1; $rad = 8
            $path = New-Object System.Drawing.Drawing2D.GraphicsPath
            $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
            $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
            $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
            $g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 214, 170, 72))), 0, 4, 4, $h - 8)
            $y = 8
            for ($i = 0; $i -lt $panelBox.lines.Count; $i++) {
                $c = $(if ($panelBox.lines[$i] -match '^(It opens|Your opponent holds)') { [System.Drawing.Color]::FromArgb(255, 240, 140, 110) } elseif ($i -eq 0) { [System.Drawing.Color]::FromArgb(255, 236, 236, 240) } else { [System.Drawing.Color]::FromArgb(255, 200, 200, 208) })
                $g.DrawString([string]$panelBox.lines[$i], $fontBox.font, (New-Object System.Drawing.SolidBrush $c), (New-Object System.Drawing.RectangleF 14, $y, ($w - 24), $panelBox.h[$i]))
                $y += $panelBox.h[$i]
            }
            $path.Dispose()
        })
        $gauge.add_Paint({
            param($s, $e)
            $d = $gaugeBox.data; if (-not $d) { return }
            $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'ClearTypeGridFit'
            $w = $gauge.Width - 1; $h = $gauge.Height - 1; $rad = 8; $k = $gaugeBox.px / 14.0
            $path = New-Object System.Drawing.Drawing2D.GraphicsPath
            $path.AddArc(0, 0, $rad * 2, $rad * 2, 180, 90); $path.AddArc($w - $rad * 2, 0, $rad * 2, $rad * 2, 270, 90)
            $path.AddArc($w - $rad * 2, $h - $rad * 2, $rad * 2, $rad * 2, 0, 90); $path.AddArc(0, $h - $rad * 2, $rad * 2, $rad * 2, 90, 90); $path.CloseFigure()
            $g.FillPath((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), $path)
            $gold = [System.Drawing.Color]::FromArgb(255, 214, 170, 72)
            $g.FillRectangle((New-Object System.Drawing.SolidBrush $gold), 0, 4, 4, $h - 8)
            $pad = [int](12 * $k)
            $g.DrawString('Boss in the next 10 s', $gaugeBox.small, (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 200, 200, 208))), [single]$pad, [single](8 * $k))
            $pctText = "$([int]$d.pct)%"
            $pw = $g.MeasureString($pctText, $gaugeBox.big).Width
            $g.DrawString($pctText, $gaugeBox.big, (New-Object System.Drawing.SolidBrush $gold), [single]($w - $pw - 6 * $k), [single](2 * $k))
            # The bar.
            $by = [int](34 * $k); $bw = $w - 2 * $pad; $bh = [int][Math]::Max(5, 7 * $k)
            $g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 48, 52, 62))), $pad, $by, $bw, $bh)
            $g.FillRectangle((New-Object System.Drawing.SolidBrush $gold), $pad, $by, [int]($bw * [Math]::Min(1, [double]$d.pct / 100)), $bh)
            # The curve: how the chance rises from the last boss on, scaled to its top, and a mark at now.
            $cy = $by + $bh + [int](8 * $k); $ch = $h - $cy - [int](8 * $k)
            $curve = @($d.curve); $n = $curve.Count
            if ($n -ge 2 -and $ch -gt 6) {
                $top = 0.01; foreach ($v in $curve) { if ($v -gt $top) { $top = $v } }
                $pts = New-Object 'System.Collections.Generic.List[System.Drawing.PointF]'
                $pts.Add((New-Object System.Drawing.PointF ([single]$pad), ([single]($cy + $ch))))
                for ($i = 0; $i -lt $n; $i++) { $pts.Add((New-Object System.Drawing.PointF ([single]($pad + $bw * $i / ($n - 1))), ([single]($cy + $ch - $ch * $curve[$i] / $top)))) }
                $pts.Add((New-Object System.Drawing.PointF ([single]($pad + $bw)), ([single]($cy + $ch))))
                $g.FillPolygon((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 48, 52, 62))), $pts.ToArray())
                $line = $pts.GetRange(1, $n).ToArray()
                $g.DrawLines((New-Object System.Drawing.Pen $gold, ([single][Math]::Max(1.5, 1.6 * $k))), $line)
                $mx = [single]($pad + $bw * [Math]::Min(1, [Math]::Max(0, [double]$d.at)))
                $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 236, 236, 240)), 1
                $pen.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash
                $g.DrawLine($pen, $mx, [single]$cy, $mx, [single]($cy + $ch))
            }
            $path.Dispose()
        })
        $rings.add_Paint({
            param($s, $e)
            $g = $e.Graphics; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
            $k = $ringBox.k; $r = 26 * $k; $cx = [single]($rings.Width / 2.0)
            foreach ($d in @($ringBox.data)) {
                # The block: its number at y, then its bar, KUVA HARVESTER and its timer; the ring sits level with the middle.
                $cy = [single](([double]$d.y + 26 - $ringBox.top) * $k)
                $pct = [Math]::Max(0, [Math]::Min(100, [int]$d.pct))
                $col = $(if ($pct -gt 50) { [System.Drawing.Color]::FromArgb(255, 110, 200, 120) } elseif ($pct -gt 25) { [System.Drawing.Color]::FromArgb(255, 214, 170, 72) } else { [System.Drawing.Color]::FromArgb(255, 232, 96, 64) })
                $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 22, 24, 30))), [single]($cx - $r - 3 * $k), [single]($cy - $r - 3 * $k), [single](2 * $r + 6 * $k), [single](2 * $r + 6 * $k))
                $w = [single][Math]::Max(3, 5 * $k)
                $g.DrawEllipse((New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 56, 60, 70)), $w), [single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r))
                if ($pct -gt 0) {
                    $pen = New-Object System.Drawing.Pen $col, $w
                    $pen.StartCap = 'Round'; $pen.EndCap = 'Round'
                    $g.DrawArc($pen, [single]($cx - $r), [single]($cy - $r), [single](2 * $r), [single](2 * $r), -90, [single](3.6 * $pct))
                }
                $t = "$pct%"; $sz = $g.MeasureString($t, $ringBox.font)
                $g.DrawString($t, $ringBox.font, (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 236, 236, 240))), [single]($cx - $sz.Width / 2), [single]($cy - $sz.Height / 2))
            }
        })
        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = 200
        $timer.add_Tick({
            if ($Box.Stop) { $timer.Stop(); $life.Close(); $life.Dispose(); $rings.Close(); $rings.Dispose(); $gauge.Close(); $gauge.Dispose(); $panel.Close(); $panel.Dispose(); $form.Close(); $form.Dispose(); [System.Windows.Forms.Application]::ExitThread(); return }
            # (s59) The Portau panel: shown while the helper keeps it fresh (within 3 s).
            $lines = @($Box.Panel)
            $fresh = $lines.Count -gt 0 -and $Box.PanelAt -and ([DateTime]::UtcNow - [DateTime]$Box.PanelAt).TotalSeconds -lt 3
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
            # The boss chance gauge: shown while the helper keeps it fresh (within 3 s).
            $gd = $Box.Gauge
            $gFresh = $gd -and $Box.GaugeAt -and ([DateTime]::UtcNow - [DateTime]$Box.GaugeAt).TotalSeconds -lt 3
            if (-not $gFresh) { if ($gauge.Visible) { $gauge.Hide() }; $gaugeBox.key = '' }
            else {
                $ga = $Box.Area
                if (-not $ga -or $ga.Width -le 0) { $ga = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                $gkey = '{0}|{1:N3}|{2}|{3}' -f $gd.pct, $gd.at, $ga.Height, @($gd.curve).Count
                if ($gkey -ne $gaugeBox.key) {
                    $gaugeBox.key = $gkey; $gaugeBox.data = $gd
                    $gpx = [int][Math]::Max(13, 14 * $ga.Height / 1080.0)
                    if ($gpx -ne $gaugeBox.px) {
                        if ($gaugeBox.small) { $gaugeBox.small.Dispose(); $gaugeBox.big.Dispose() }
                        $gaugeBox.px = $gpx
                        $gaugeBox.small = New-Object System.Drawing.Font('Segoe UI', [single]$gpx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
                        $gaugeBox.big = New-Object System.Drawing.Font('Segoe UI', [single]($gpx * 1.6), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
                    }
                    $gk = $gpx / 14.0
                    $gauge.Bounds = New-Object System.Drawing.Rectangle ([int]($ga.X + $ga.Width * 0.012)), ([int]($ga.Y + $ga.Height * 0.40)), ([int](230 * $gk)), ([int](88 * $gk))
                    if (-not $gauge.Visible) { $gauge.Show() }
                    $gauge.Invalidate()
                }
            }
            # The siphon rings: shown while the helper keeps them fresh (within 3 s).
            $sd = @($Box.Siphons)
            $sFresh = $sd.Count -gt 0 -and $Box.SiphonsAt -and ([DateTime]::UtcNow - [DateTime]$Box.SiphonsAt).TotalSeconds -lt 3
            if (-not $sFresh) { if ($rings.Visible) { $rings.Hide() }; $ringBox.key = '' }
            else {
                $sa = $Box.Area
                if (-not $sa -or $sa.Width -le 0) { $sa = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds }
                $skey = (@($sd | ForEach-Object { "$($_.pct)@$($_.y)" }) -join ',') + "|$($sa.X),$($sa.Y),$($sa.Height)"
                if ($skey -ne $ringBox.key) {
                    $ringBox.key = $skey; $ringBox.data = $sd
                    $k = $sa.Height / 1080.0; $ringBox.k = $k
                    $tops = @($sd | ForEach-Object { [int]$_.y }); $lo = ($tops | Measure-Object -Minimum).Minimum; $hi = ($tops | Measure-Object -Maximum).Maximum
                    $ringBox.top = $lo - 16
                    $spx = [int][Math]::Max(11, 15 * $k)
                    if ($spx -ne $ringBox.px) { if ($ringBox.font) { $ringBox.font.Dispose() }; $ringBox.px = $spx; $ringBox.font = New-Object System.Drawing.Font('Segoe UI', [single]$spx, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel) }
                    # Right of the panel's text (KUVA HARVESTER ends about 225 rows in), the ring's middle at 262.
                    $rings.Bounds = New-Object System.Drawing.Rectangle ([int]($sa.X + 228 * $k)), ([int]($sa.Y + $ringBox.top * $k)), ([int](68 * $k)), ([int](($hi - $lo + 90) * $k))
                    if (-not $rings.Visible) { $rings.Show() }
                    $rings.Invalidate()
                }
            }
            # Life support's time left: shown while the helper keeps it fresh (within 3 s).
            $ld = $Box.LifeLeft
            $lFresh = $ld -and $Box.LifeLeftAt -and ([DateTime]::UtcNow - [DateTime]$Box.LifeLeftAt).TotalSeconds -lt 3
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
                    # Level with LIFE SUPPORT SYSTEM and its percentage, right of the title, and outside the part of the
                    # panel the helper reads (to 460 rows across): over the percentage it covered the title, and the
                    # reader saw it and lost the percentage on half its looks (the owner's Kuva survival, 2026-12-12).
                    $lw = [int](122 * $k); $lh = [int](26 * $k)
                    $life.Bounds = New-Object System.Drawing.Rectangle ([int]($la.X + 468 * $k)), ([int]($la.Y + ([int]$ld.y - 20) * $k)), $lw, $lh
                    if (-not $life.Visible) { $life.Show() }
                    $life.Invalidate()
                }
            }
            $now = [DateTime]::UtcNow
            $changed = $false
            while ($Box.Queue.Count -gt 0) {
                $q = $Box.Queue[0]; $Box.Queue.RemoveAt(0)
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

function Start-PantheonOverlay {
    # Starts the toast window's thread (nothing shows until a toast is queued). Returns @{ Box; Shell; Runspace;
    # Handle } or throws when it did not come up.
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Error = ''; Stop = $false; Showing = 0; Area = $null; Panel = @(); PanelAt = $null; Gauge = $null; GaugeAt = $null; Siphons = @(); SiphonsAt = $null; LifeLeft = $null; LifeLeftAt = $null
        Queue = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)) })
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
    $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    [void]$shell.AddScript($script:OverlayScript.ToString()).AddArgument($box)
    $handle = $shell.BeginInvoke()
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $box.Ready -and -not $box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    if (-not $box.Ready) {
        $why = $(if ($box.Error) { $box.Error } else { 'it did not start in time' })
        try { $shell.Stop(); $shell.Dispose(); $runspace.Dispose() } catch { }
        throw "The overlay could not start: $why"
    }
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle }
}

function Stop-PantheonOverlay {
    param($Overlay)
    if (-not $Overlay) { return }
    $Overlay.Box.Stop = $true
    $deadline = [DateTime]::UtcNow.AddSeconds(3)
    while (-not $Overlay.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    try { if (-not $Overlay.Handle.IsCompleted) { $Overlay.Shell.Stop() } } catch { }
    try { $Overlay.Shell.Dispose(); $Overlay.Runspace.Dispose() } catch { }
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

Export-ModuleMember -Function Start-PantheonOverlay, Stop-PantheonOverlay, Get-PantheonOverlayToasts
