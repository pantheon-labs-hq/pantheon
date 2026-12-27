# Pantheon tray icon (R143). Windows PowerShell 5.1.
#
# While the helper runs, an icon in the Windows notification area: Open Pantheon (also a double-click), Phone alerts
# (on or off, once a topic is set in Kairos), Show / Hide helper window, Quit Pantheon. Its picture is the icon style chosen in\n# Settings (Box.IconPath; the helper changes it when the setting changes). With the icon up, the helper's
# own console window is put away (PANTHEON_TRAY_HIDE=0 keeps it); Quit stops everything.
# The icon runs on its own thread (a runspace in single-thread apartment mode, as Windows Forms needs) and talks to
# the helper only through a synchronized table: it sets Quit or ToggleAlerts, the helper's loop acts on them and
# fills in AlertsOn, AlertsReady and Tip. No program is started; Windows Forms is part of .NET.

Set-StrictMode -Version 2.0

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Initialize-PantheonHelperWindow {
    if (-not ('Pantheon.HelperWindow' -as [type])) {
        $source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonWindow.cs'), $script:Utf8NoBom)
        Add-Type -TypeDefinition $source -Language CSharp
    }
}

$script:TrayScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        # (2026-12-20) First, before any window: an error in a handler (above all once this thread's pipeline is stopped)
        # is noted in Box and never shows Windows Forms' "Unhandled exception" box (helper\PantheonFormThreadGuard.cs).
        if ('Pantheon.FormThreadGuard' -as [type]) { [Pantheon.FormThreadGuard]::Install($Box) }
        [System.Windows.Forms.Application]::EnableVisualStyles()
        # The icon: the style chosen in Settings (app\icons\pantheon-<style>.ico, at the tray's size); a gold disc
        # with a P, drawn here, when the file cannot be read.
        $loadIcon = {
            param([string]$Path)
            if (-not $Path -or -not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
            try { return (New-Object System.Drawing.Icon($Path, [System.Windows.Forms.SystemInformation]::SmallIconSize)) } catch { return $null }
        }
        $bmp = New-Object System.Drawing.Bitmap 32, 32
        $g = [System.Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
        $g.Clear([System.Drawing.Color]::Transparent)
        $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 201, 162, 74))), 1, 1, 30, 30)
        $font = New-Object System.Drawing.Font('Segoe UI', 19, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
        $format = New-Object System.Drawing.StringFormat
        $format.Alignment = [System.Drawing.StringAlignment]::Center
        $format.LineAlignment = [System.Drawing.StringAlignment]::Center
        $g.DrawString('P', $font, (New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 30, 24, 12))), (New-Object System.Drawing.RectangleF 0, 1, 32, 32), $format)
        $g.Dispose()
        $drawn = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
        $iconPath = [string]$Box.IconPath
        $icon = & $loadIcon $iconPath
        if (-not $icon) { $icon = $drawn }

        $tray = New-Object System.Windows.Forms.NotifyIcon
        $tray.Icon = $icon
        $appName = $(if ($Box.Name) { [string]$Box.Name } else { 'Pantheon' })   # (s57) "Pantheon (dev build)" in a development folder
        $tray.Text = $appName
        $menu = New-Object System.Windows.Forms.ContextMenuStrip
        $open = $menu.Items.Add('Open ' + $appName)
        $open.Font = New-Object System.Drawing.Font($open.Font, [System.Drawing.FontStyle]::Bold)
        $open.add_Click({ if ($Box.WindowMode) { $Box.OpenWindow = $true } else { Start-Process $Box.Url } })   # plan 25: the own window comes to the front
        $alerts = New-Object System.Windows.Forms.ToolStripMenuItem 'Phone alerts'
        $alerts.add_Click({ $Box.ToggleAlerts = $true })
        [void]$menu.Items.Add($alerts)
        $window = New-Object System.Windows.Forms.ToolStripMenuItem 'Show helper window'
        $window.add_Click({ [void][Pantheon.HelperWindow]::Set(-not [Pantheon.HelperWindow]::Visible()) })
        [void]$menu.Items.Add($window)
        [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
        $quit = $menu.Items.Add('Quit ' + $appName)
        $quit.add_Click({ $Box.Quit = $true; $tray.Text = $appName + ': stopping' })
        $menu.add_Opening({
            $alerts.Checked = [bool]$Box.AlertsOn
            $alerts.Enabled = [bool]$Box.AlertsReady
            $alerts.Text = $(if ($Box.AlertsReady) { 'Phone alerts' } else { 'Phone alerts (set a topic in Kairos first)' })
            $window.Visible = [Pantheon.HelperWindow]::Has()
            $window.Text = $(if ([Pantheon.HelperWindow]::Visible()) { 'Hide helper window' } else { 'Show helper window' })
        })
        $tray.ContextMenuStrip = $menu
        $tray.add_DoubleClick({ if ($Box.WindowMode) { $Box.OpenWindow = $true } else { Start-Process $Box.Url } })
        $tray.Visible = $true

        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = 1000
        $meter = [bool][GC].GetMethod('GetAllocatedBytesForCurrentThread')   # (2026-12-26) what this thread has made, for a development build's memory line
        $timer.add_Tick({
            if ($meter) { $Box.Made = [GC]::GetAllocatedBytesForCurrentThread() }
            if ($Box.Stop) { $timer.Stop(); $tray.Visible = $false; $tray.Dispose(); [System.Windows.Forms.Application]::ExitThread(); return }
            if ([string]$Box.IconPath -ne $iconPath) {
                $iconPath = [string]$Box.IconPath
                $next = & $loadIcon $iconPath
                if (-not $next) { $next = $drawn }
                $tray.Icon = $next
                if ($icon -ne $drawn -and $icon -ne $next) { $icon.Dispose() }
                $icon = $next
            }
            $tip = [string]$Box.Tip
            if ($tip.Length -gt 63) { $tip = $tip.Substring(0, 63) }
            if ($tip -and $tray.Text -ne $tip -and -not $Box.Quit) { $tray.Text = $tip }
            if ($Box.Balloon) {
                # (s54) BalloonTitle: another heading for one balloon (the game updater's notices), then the usual one again.
                $title = $(if ($Box.BalloonTitle) { [string]$Box.BalloonTitle } else { 'Pantheon keeps running' })
                $tray.ShowBalloonTip(8000, $title, [string]$Box.Balloon, [System.Windows.Forms.ToolTipIcon]::Info)
                $Box.Balloon = ''; $Box.BalloonTitle = ''
            }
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

function Start-PantheonTray {
    # Starts the tray icon; returns @{ Box; Shell; Runspace; Handle; Hidden } or throws when it did not come up.
    param([string]$Url, [string]$IconPath = '', [switch]$HideConsole, [switch]$Quiet, [string]$Name = 'Pantheon')   # -Quiet: no notice, a game is being played
    Initialize-PantheonHelperWindow
    $box = [hashtable]::Synchronized(@{ Url = $Url; Name = $Name; Ready = $false; Ended = $false; Error = ''; Stop = $false; Quit = $false; ToggleAlerts = $false
        AlertsOn = $false; AlertsReady = $false; Tip = $Name; Balloon = ''; BalloonTitle = ''; IconPath = $IconPath; WindowMode = $false; OpenWindow = $false })
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
    $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    [void]$shell.AddScript($script:TrayScript.ToString()).AddArgument($box)
    if (-not ('Pantheon.FormThreadGuard' -as [type])) { try { Add-Type -Path (Join-Path $PSScriptRoot 'PantheonFormThreadGuard.cs') -ReferencedAssemblies System.Windows.Forms -ErrorAction Stop -WarningAction SilentlyContinue } catch { } }   # (2026-12-20) its errors never show a box
    $handle = $shell.BeginInvoke()
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while (-not $box.Ready -and -not $box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    if (-not $box.Ready) {
        $why = $(if ($box.Error) { $box.Error } else { 'it did not start in time' })
        try { $shell.Stop(); $shell.Dispose(); $runspace.Dispose() } catch { }
        throw "The tray icon could not start: $why"
    }
    $hidden = $false
    if ($HideConsole -and [Pantheon.HelperWindow]::Has()) {
        $hidden = [Pantheon.HelperWindow]::Set($false)
        if ($hidden -and -not $Quiet) { $box.Balloon = 'The helper window is put away. Right-click the Pantheon icon here to open Pantheon, show the window or quit.' }
    }
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle; Hidden = $hidden }
}

function Stop-PantheonTray {
    # Removes the icon and ends its thread (the helper is stopping; its window closes with it).
    param($Tray)
    if (-not $Tray) { return }
    $Tray.Box.Stop = $true
    # (2026-12-20) Up to 15 s for its thread to leave its message loop and end (3 s was too short for a busy PC or Idle
    # priority, and a pipeline stopped while its windows still ran scripts showed Windows Forms' "Unhandled exception" box).
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $Tray.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    # (2026-12-21) Stopped with a time limit, as the overlay's (Stop-PantheonOverlay): Stop() waits for ever on a thread
    # that does not answer (a pop-out stuck outside its message loop held a soak run until it was ended). A shell not
    # stopped in 5 s is left to end with the process, not disposed (that waits too), and the log says so.
    $stopped = $false   # no shell (nothing to stop) or one already ended counts as stopped; read in try, as before (StrictMode)
    try { $stopped = (-not $Tray.Shell) -or [bool]$Tray.Handle.IsCompleted } catch { }
    if (-not $stopped) { try { $stopped = $Tray.Shell.BeginStop($null, $null).AsyncWaitHandle.WaitOne(5000) } catch { } }
    if ($Tray.Box['ThreadErrors']) { Write-Host ("The tray icon: {0} error(s) on its thread were caught, the last: {1}" -f $Tray.Box['ThreadErrors'], $Tray.Box['ThreadError']) }
    if (-not $stopped) { try { $Tray.Box.Error = 'it did not stop in time' } catch { }; Write-Host 'The tray icon: its thread did not stop in time; it ends with Pantheon.'; return }
    try { $Tray.Shell.Dispose(); $Tray.Runspace.Dispose() } catch { }
}

Export-ModuleMember -Function Start-PantheonTray, Stop-PantheonTray, Initialize-PantheonHelperWindow
