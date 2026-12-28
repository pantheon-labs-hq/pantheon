# Starts the Pantheon helper. Run by Start-Pantheon.cmd; see helper\Pantheon.Helper.psm1.
# Exit code 3: the reason it could not start was written in the window, and Start-Pantheon.cmd keeps the window open.
# Exit code 5 (2026-12-28): it stopped because of an error. In the first minute of a version just installed, the installed copy's
# launcher then starts the version before it (Pantheon.AppUpdate.psm1: New-PantheonInstallLauncher), so no message is shown here.
if ("$($ExecutionContext.SessionState.LanguageMode)" -ne 'FullLanguage') {
    # Windows (Smart App Control, or a rule on a work or school PC) limits what scripts may do; Pantheon needs all of it.
    Write-Host 'Pantheon could not start: Windows limits what scripts may do on this PC.'
    Write-Host 'On your own PC, tick Unblock in the Properties of the downloaded zip, extract it again, and start it from the new folder.'
    Write-Host 'On a work or school PC, only its administrator can allow it.'
    exit 3
}
# (2026-12-27; the owner: "a console associated with pantheon should never be visible") First of all the console is put away.
# A small window says that Pantheon is starting, and a message says why when it can't (PantheonStartNote.cs). A click in the
# console, if somebody brings it back, must not hold Pantheon up (PantheonWindow.cs). Shortcuts and restarts open it
# minimized, so only Start-Pantheon.cmd started by hand shows it, until this line. PANTHEON_TRAY_HIDE=0 (development) keeps it;
# tests and stand-ins (PANTHEON_NO_BROWSER=1) show nothing.
$mode = [long]-1; $note = $false
$talks = $env:PANTHEON_NO_BROWSER -ne '1' -and $env:PANTHEON_TRAY_HIDE -ne '0' -and $env:PANTHEON_TEST_OFFSCREEN -ne '1'
try {
    Add-Type -Path (Join-Path $PSScriptRoot 'PantheonWindow.cs'), (Join-Path $PSScriptRoot 'PantheonStartNote.cs') -ReferencedAssemblies System.Windows.Forms, System.Drawing
    $note = $true
    if ($talks) { [void][Pantheon.HelperWindow]::Set($false) }
    $mode = [Pantheon.HelperWindow]::NoClickToSelect()
    [Pantheon.StartNote]::Talks = $talks; [Pantheon.StartNote]::Quiet = [bool]$env:PANTHEON_QUIET_START
    if ($talks -and -not $env:PANTHEON_QUIET_START) { [Pantheon.StartNote]::Show('Pantheon is starting', (Join-Path (Split-Path -Parent $PSScriptRoot) 'app\icons\pantheon-tile.ico')) }
} catch { Write-Host "The console could not be put away: $($_.Exception.Message)" }
$code = 1
try {
    Import-Module (Join-Path $PSScriptRoot 'Pantheon.Helper.psm1') -Force
    $code = Start-PantheonHelper
} catch {
    # (without this the reason would stand in a window nobody sees)
    Write-Host "Pantheon stopped: $($_.Exception.Message)`n$($_.InvocationInfo.PositionMessage)"
    $code = 5
    $back = $env:PANTHEON_BEFORE -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..\..\previous.txt'))
    if ($note -and -not $back) { [void][Pantheon.StartNote]::Tell("Pantheon stopped because of an error:`n`n$($_.Exception.Message)`n`nStart it again. If it keeps happening, see pantheon-labs-hq.com/help or ask on Discord.") }
} finally {
    if ($note) { [Pantheon.StartNote]::Close() }
    if ($mode -ge 0) { [Pantheon.HelperWindow]::GiveBack($mode) }
}
exit $code
