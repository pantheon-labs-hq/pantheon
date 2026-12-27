# Pantheon: the window on top while a Warframe update is seen through (plan 32). Windows PowerShell 5.1.
#
# A small window in the corner of the screen, above other windows, for as long as Pantheon is at work on a Warframe
# update: while the launcher fetches it, while the game files are optimized, while the PC is held awake for an update
# that is expected, and during the minute before the PC is put back to sleep. It says what is going on and has one
# button, Stop task (and Stay awake during that minute). It goes away by itself when the work is done.
# When an update is out while the PC is in use, the same window asks first: for 30 seconds it offers Go ahead and
# Not now, and only then is the launcher started.
# Closing it with the X stops nothing: it only puts the window away until the next step. It never takes the keyboard
# from the program in front.
# Like the tray icon it runs on its own thread (a runspace in single-thread apartment mode, as Windows Forms needs)
# and talks to the helper only through a synchronized table: the helper fills in Show, Step, Line and CountdownTo,
# the window sets StopPressed or StayPressed, and the helper's loop acts on them. No program is started.

Set-StrictMode -Version 2.0

# The window's kind: shown without being made the active window and never made active by a click either (WS_EX_NOACTIVATE:
# its buttons and X still work, the program in front keeps the keyboard), on top (WS_EX_TOPMOST), no taskbar button
# (WS_EX_TOOLWINDOW). (2026-12-20) Its own name: it was Pantheon.QuietForm, a name a test window also used, and
# whichever was compiled first in a process was used by both; and without no-activate a click on Not now took the
# keyboard from the game.
$script:PanelFormSource = @'
// The update window's kind (helper/Pantheon.UpdaterPanel.psm1): never the active window, on top, no taskbar button.
namespace Pantheon {
    public class UpdaterPanelForm : System.Windows.Forms.Form {
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override System.Windows.Forms.CreateParams CreateParams {
            get { System.Windows.Forms.CreateParams p = base.CreateParams; p.ExStyle |= 0x08 | 0x80 | 0x08000000; return p; }
        }
    }
}
'@

function Initialize-PantheonUpdaterPanelFormType {
    # Compiles the window's kind once a process (before its thread starts); returns whether it is there.
    if ('Pantheon.UpdaterPanelForm' -as [type]) { return $true }
    try {
        Add-Type -AssemblyName System.Windows.Forms, System.Drawing
        Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition $script:PanelFormSource -ErrorAction Stop -WarningAction SilentlyContinue
    } catch { }
    return [bool]('Pantheon.UpdaterPanelForm' -as [type])
}

$script:PanelScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        # (2026-12-20) First, before any window: an error in a handler (above all once this thread's pipeline is stopped)
        # is noted in Box and never shows Windows Forms' "Unhandled exception" box (helper\PantheonFormThreadGuard.cs).
        if ('Pantheon.FormThreadGuard' -as [type]) { [Pantheon.FormThreadGuard]::Install($Box) }
        # (Compiled by Start-PantheonUpdaterPanel before this thread: Initialize-PantheonUpdaterPanelFormType.)
        if (-not ('Pantheon.UpdaterPanelForm' -as [type])) { throw 'its window kind could not be made' }
        [System.Windows.Forms.Application]::EnableVisualStyles()
        $form = New-Object Pantheon.UpdaterPanelForm
        $form.Text = 'Pantheon: Warframe update'
        $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedToolWindow
        $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
        $form.ShowInTaskbar = $false
        $form.TopMost = $true
        $form.MaximizeBox = $false; $form.MinimizeBox = $false
        $form.ClientSize = New-Object System.Drawing.Size 430, 150
        $form.BackColor = [System.Drawing.Color]::FromArgb(255, 20, 28, 54)
        $form.ForeColor = [System.Drawing.Color]::FromArgb(255, 243, 237, 224)
        $form.Font = New-Object System.Drawing.Font('Segoe UI', 9.5)
        $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
        $form.Location = New-Object System.Drawing.Point ($area.Right - $form.Width - 16), ($area.Bottom - $form.Height - 16)

        $line = New-Object System.Windows.Forms.Label
        $line.Location = New-Object System.Drawing.Point 14, 12
        $line.Size = New-Object System.Drawing.Size 402, 58
        $form.Controls.Add($line)
        $count = New-Object System.Windows.Forms.Label
        $count.Location = New-Object System.Drawing.Point 14, 72
        $count.Size = New-Object System.Drawing.Size 402, 38
        $count.ForeColor = [System.Drawing.Color]::FromArgb(255, 201, 162, 74)
        $count.Font = New-Object System.Drawing.Font('Segoe UI', 9.5, [System.Drawing.FontStyle]::Bold)
        $form.Controls.Add($count)
        $button = {
            param([string]$Text, [int]$Left)
            $b = New-Object System.Windows.Forms.Button
            $b.Text = $Text
            $b.Location = New-Object System.Drawing.Point $Left, 112
            $b.Size = New-Object System.Drawing.Size 120, 30
            $b.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
            $b.BackColor = [System.Drawing.Color]::FromArgb(255, 31, 42, 74)
            $form.Controls.Add($b)
            return $b
        }
        $stop = & $button 'Stop task' 296
        $stay = & $button 'Stay awake' 166
        $go = & $button 'Go ahead' 296
        $later = & $button 'Not now' 166
        $stay.Visible = $false; $go.Visible = $false; $later.Visible = $false
        # (2026-12-26) A pressed button is not switched off: Windows draws a switched-off button's text itself, nearly black on
        # this dark blue (contrast 1.4). It keeps a grey text of its own (6.7) and takes no second press (its Tag) until the
        # next step.
        $rest = [System.Drawing.Color]::FromArgb(255, 169, 178, 204)
        $press = { param($Buttons) foreach ($b in $Buttons) { $b.Tag = 'pressed'; $b.ForeColor = $rest } }
        $stop.add_Click({ if ($stop.Tag -ne 'pressed') { $Box.StopPressed = $true; & $press @($stop); $stop.Text = 'Stopping' } })
        $stay.add_Click({ if ($stay.Tag -ne 'pressed') { $Box.StayPressed = $true; & $press @($stay) } })
        $go.add_Click({ if ($go.Tag -ne 'pressed') { $Box.GoPressed = $true; & $press @($go, $later) } })
        $later.add_Click({ if ($later.Tag -ne 'pressed') { $Box.LaterPressed = $true; & $press @($go, $later) } })

        $state = @{ step = ''; putAway = $false }
        # The X puts the window away until the next step; it stops nothing.
        $form.add_FormClosing({ param($s, $e) if (-not $Box.Stop) { $e.Cancel = $true; $state.putAway = $true; $form.Hide() } })

        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = 400
        $timer.add_Tick({
            if ($Box.Stop) { $timer.Stop(); $form.Close(); $form.Dispose(); [System.Windows.Forms.Application]::ExitThread(); return }
            if (-not $Box.Show) {
                if ($form.Visible) { $form.Hide() }
                $Box.Visible = $false
                $state.step = ''; $state.putAway = $false
                return
            }
            if ([string]$Box.Step -ne $state.step) {
                $state.step = [string]$Box.Step; $state.putAway = $false
                foreach ($b in $stop, $stay, $go, $later) { $b.Tag = ''; $b.ForeColor = $form.ForeColor }
                $stop.Text = 'Stop task'
            }
            $asking = ($state.step -eq 'asking')
            $go.Visible = $asking; $later.Visible = $asking; $stop.Visible = -not $asking
            if ($line.Text -ne [string]$Box.Line) { $line.Text = [string]$Box.Line }
            $to = [long]$Box.CountdownTo
            if ($to -gt 0) {
                $left = [long][Math]::Ceiling(($to - [long]([datetime]::UtcNow - [datetime]'1970-01-01').TotalMilliseconds) / 1000.0)
                if ($left -lt 0) { $left = 0 }
                $count.Text = $(if ($asking) { "Starting the launcher in $left s." } else { "Going to sleep in $left s. Move the mouse or press a key to stay awake." })
                $stay.Visible = -not $asking
            } else { $count.Text = ''; $stay.Visible = $false }
            if (-not $state.putAway -and -not $form.Visible) { $form.Show() }
            $Box.Visible = [bool]$form.Visible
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

function Start-PantheonUpdaterPanel {
    # Starts the window's thread (the window itself stays hidden until Box.Show is set). Returns
    # @{ Box; Shell; Runspace; Handle } or throws when it did not come up.
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Error = ''; Stop = $false; Show = $false; Visible = $false
        Step = ''; Line = ''; CountdownTo = 0L; StopPressed = $false; StayPressed = $false; GoPressed = $false; LaterPressed = $false })
    if (-not (Initialize-PantheonUpdaterPanelFormType)) { throw 'The update window could not start: its window kind could not be made' }
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
    $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    [void]$shell.AddScript($script:PanelScript.ToString()).AddArgument($box)
    if (-not ('Pantheon.FormThreadGuard' -as [type])) { try { Add-Type -Path (Join-Path $PSScriptRoot 'PantheonFormThreadGuard.cs') -ReferencedAssemblies System.Windows.Forms -ErrorAction Stop -WarningAction SilentlyContinue } catch { } }   # (2026-12-20) its errors never show a box
    $handle = $shell.BeginInvoke()
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $box.Ready -and -not $box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    if (-not $box.Ready) {
        $why = $(if ($box.Error) { $box.Error } else { 'it did not start in time' })
        try { $shell.Stop(); $shell.Dispose(); $runspace.Dispose() } catch { }
        throw "The update window could not start: $why"
    }
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle }
}

function Stop-PantheonUpdaterPanel {
    param($Panel)
    if (-not $Panel) { return }
    $Panel.Box.Stop = $true
    # (2026-12-20) Up to 15 s for its thread to leave its message loop and end (3 s was too short for a busy PC or Idle
    # priority, and a pipeline stopped while its windows still ran scripts showed Windows Forms' "Unhandled exception" box).
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $Panel.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    # (2026-12-21) Stopped with a time limit, as the overlay's (Stop-PantheonOverlay): Stop() waits for ever on a thread
    # that does not answer (a pop-out stuck outside its message loop held a soak run until it was ended). A shell not
    # stopped in 5 s is left to end with the process, not disposed (that waits too), and the log says so.
    $stopped = $false   # no shell (nothing to stop) or one already ended counts as stopped; read in try, as before (StrictMode)
    try { $stopped = (-not $Panel.Shell) -or [bool]$Panel.Handle.IsCompleted } catch { }
    if (-not $stopped) { try { $stopped = $Panel.Shell.BeginStop($null, $null).AsyncWaitHandle.WaitOne(5000) } catch { } }
    if ($Panel.Box['ThreadErrors']) { Write-Host ("The update window: {0} error(s) on its thread were caught, the last: {1}" -f $Panel.Box['ThreadErrors'], $Panel.Box['ThreadError']) }
    if (-not $stopped) { try { $Panel.Box.Error = 'it did not stop in time' } catch { }; Write-Host 'The update window: its thread did not stop in time; it ends with Pantheon.'; return }
    try { $Panel.Shell.Dispose(); $Panel.Runspace.Dispose() } catch { }
}

Export-ModuleMember -Function Start-PantheonUpdaterPanel, Stop-PantheonUpdaterPanel, Initialize-PantheonUpdaterPanelFormType
