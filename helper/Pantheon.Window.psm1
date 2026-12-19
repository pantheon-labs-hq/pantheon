# Pantheon's own window (plan 25). Windows PowerShell 5.1.
#
# A window of Pantheon's own that holds the same pages the browser shows, through Microsoft's WebView2 (the engine of
# Edge). The two Microsoft files it needs are in helper\webview2 (see the README there); the WebView2 runtime comes
# with Edge. Where either is missing, or the setting is off, Pantheon opens in the browser as before, and says why.
#
# The window runs on its own thread (a runspace in single-thread apartment mode, like the tray icon) and talks to the
# helper only through a synchronized table (Box): the helper sets Show, Stop, Zoom and KeepRunning; the window sets
# Ready, Closed, Hidden, Place and ZoomNow. Its saved pages' settings live in its own profile folder under Pantheon's
# data folder. Outside links open in the normal browser, never inside the window.
#
# (helper review H2/H5, 2026-12-19) What the window refuses: a link goes to the normal browser only when the player
# clicked it (at most once every 0.3 s, against a key held down: bug hunt 7) and only to a public web address, rebuilt and checked by the
# site browser's own Get-PantheonSiteHandOff (no IP address, localhost or LAN name, no other port, no user name);
# every permission request is denied and not kept, except the clipboard reading and the Save dialog that Pantheon's
# own page asks for; links that would start another program are cancelled; a download goes through only when it is
# Pantheon's own page saving a file it made; host objects and web messages are off; the developer tools are off
# unless PANTHEON_DEVTOOLS=1 (a development copy).

Set-StrictMode -Version 2.0

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:RuntimeClientId = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'   # Microsoft's id for the WebView2 runtime

function Get-PantheonWindowFiles {
    # Where the two Microsoft files are (PANTHEON_WEBVIEW2 points tests at another folder).
    $folder = $env:PANTHEON_WEBVIEW2
    if (-not $folder) { $folder = Join-Path $PSScriptRoot 'webview2' }
    return [pscustomobject]@{
        Folder = $folder
        Core   = Join-Path $folder 'Microsoft.Web.WebView2.Core.dll'
        Loader = Join-Path $folder 'WebView2Loader.dll'
    }
}

function Get-PantheonWebViewRuntime {
    # The installed WebView2 runtime's version, or '' when there is none. PANTHEON_WEBVIEW2_RUNTIME overrides it in
    # tests ('none' = not installed).
    if ($env:PANTHEON_WEBVIEW2_RUNTIME) { if ($env:PANTHEON_WEBVIEW2_RUNTIME -eq 'none') { return '' }; return [string]$env:PANTHEON_WEBVIEW2_RUNTIME }
    foreach ($key in @("HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\$script:RuntimeClientId",
            "HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\$script:RuntimeClientId",
            "HKCU:\Software\Microsoft\EdgeUpdate\Clients\$script:RuntimeClientId")) {
        try {
            $item = Get-ItemProperty -LiteralPath $key -ErrorAction Stop
            if ($item.PSObject.Properties['pv'] -and [string]$item.pv -and [string]$item.pv -ne '0.0.0.0') { return [string]$item.pv }
        } catch { }
    }
    return ''
}

function Get-PantheonWindowPlan {
    # How Pantheon opens on this start: mode 'window', 'browser' or 'none' (a test or stand-in that opens nothing),
    # with the reason in plain words when the own window was wanted and cannot be had.
    param($Settings, $User)
    if ($Settings.NoBrowser) { return [ordered]@{ mode = 'none'; why = '' } }
    if ([string]$User.ownWindow -ne 'on') { return [ordered]@{ mode = 'browser'; why = '' } }
    if (-not [Environment]::Is64BitProcess) { return [ordered]@{ mode = 'browser'; why = 'Pantheon''s own window needs 64-bit Windows.' } }
    $files = Get-PantheonWindowFiles
    if (-not (Test-Path -LiteralPath $files.Core -PathType Leaf) -or -not (Test-Path -LiteralPath $files.Loader -PathType Leaf)) {
        return [ordered]@{ mode = 'browser'; why = 'Two files Pantheon''s own window needs are missing from its helper\webview2 folder. Download Pantheon again to get them back.' }
    }
    if (-not (Get-PantheonWebViewRuntime)) {
        return [ordered]@{ mode = 'browser'; why = 'Microsoft''s WebView2 runtime is not on this PC. It comes with Microsoft Edge; installing or updating Edge brings it.' }
    }
    return [ordered]@{ mode = 'window'; why = '' }
}

function Get-PantheonCloseAction {
    # The owner's close rule: with "keep running in the background" off (the default), closing the window quits
    # Pantheon altogether. On, the window is only put away, as long as there is a tray icon to bring it back with.
    param($User, [bool]$HasTray)
    if ([string]$User.keepRunning -eq 'on' -and $HasTray) { return 'hide' }
    return 'quit'
}

function ConvertTo-PantheonWindowPlace {
    # A checked copy of a saved place, or $null: whole numbers within sane limits, nothing else kept.
    param($Value)
    if ($null -eq $Value) { return $null }
    $place = [ordered]@{}
    foreach ($k in @('x', 'y', 'width', 'height')) {
        if (-not $Value.PSObject.Properties[$k] -or [string]$Value.$k -notmatch '^-?\d{1,6}$') { return $null }
        $place[$k] = [int]$Value.$k
    }
    if ($place.width -lt 480 -or $place.width -gt 20000 -or $place.height -lt 360 -or $place.height -gt 20000) { return $null }
    if ([Math]::Abs($place.x) -gt 60000 -or [Math]::Abs($place.y) -gt 60000) { return $null }
    $place['maximized'] = [bool]($Value.PSObject.Properties['maximized'] -and $Value.maximized -eq $true)
    return $place
}

function Get-PantheonWindowPlace {
    # The remembered size and place (<config>\window.json), or $null on a first start or a damaged file.
    param($Settings)
    $path = Join-Path $Settings.ConfigRoot 'window.json'
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    try { return (ConvertTo-PantheonWindowPlace -Value ([System.IO.File]::ReadAllText($path, $script:Utf8NoBom) | ConvertFrom-Json)) } catch { return $null }
}

function Save-PantheonWindowPlace {
    param($Settings, $Place)
    if ($null -eq $Place) { return $false }
    $checked = ConvertTo-PantheonWindowPlace -Value ([pscustomobject]$Place)
    if (-not $checked) { return $false }
    [System.IO.File]::WriteAllText((Join-Path $Settings.ConfigRoot 'window.json'), ($checked | ConvertTo-Json), $script:Utf8NoBom)
    return $true
}

function Test-PantheonOutsideLink {
    # True for an address the window hands to the normal browser: a web address that is not Pantheon's own.
    param([string]$Uri, [string]$Origin)
    if (-not $Uri) { return $false }
    if ($Uri -eq $Origin -or $Uri.StartsWith($Origin + '/', [System.StringComparison]::OrdinalIgnoreCase)) { return $false }
    return ($Uri -match '^https?://[A-Za-z0-9]')
}

$script:WindowScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        [void][System.Reflection.Assembly]::LoadFrom([string]$Box.CoreDll)
        # The site browser's hand-off checks (Get-PantheonWindowHandOff: the same rules its window uses, and the tests check).
        Import-Module (Join-Path ([string]$Box.ModuleFolder) 'Pantheon.SiteBrowser.psm1')
        [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath([string]$Box.FilesFolder)
        [System.Windows.Forms.Application]::EnableVisualStyles()
        # (s57) A dev build is its own taskbar group and says so in its title, beside an installed Pantheon.
        $appName = $(if ($Box.Name) { [string]$Box.Name } else { 'Pantheon' })
        try { [void][Pantheon.HelperWindow]::SetAppId($(if ($appName -ne 'Pantheon') { 'Pantheon.App.Dev' } else { 'Pantheon.App' })) } catch { }

        $form = New-Object System.Windows.Forms.Form
        $form.Text = $appName
        $form.BackColor = [System.Drawing.Color]::FromArgb(255, 17, 15, 32)
        $form.MinimumSize = New-Object System.Drawing.Size 480, 360
        if ($Box.IconPath -and (Test-Path -LiteralPath ([string]$Box.IconPath) -PathType Leaf)) { try { $form.Icon = New-Object System.Drawing.Icon ([string]$Box.IconPath) } catch { } }
        $place = $Box.Place
        if ($place) {
            $wanted = New-Object System.Drawing.Rectangle ([int]$place.x), ([int]$place.y), ([int]$place.width), ([int]$place.height)
            # A place on a screen that is no longer there (a monitor unplugged) is not used.
            $onScreen = $false
            foreach ($screen in [System.Windows.Forms.Screen]::AllScreens) { if ($screen.WorkingArea.IntersectsWith($wanted)) { $onScreen = $true } }
            if ($onScreen) { $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual; $form.Bounds = $wanted }
            else { $form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen; $form.Size = New-Object System.Drawing.Size ([int]$place.width), ([int]$place.height) }
            if ($place.maximized) { $form.WindowState = [System.Windows.Forms.FormWindowState]::Maximized }
        } else {
            $form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
            $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
            $form.Size = New-Object System.Drawing.Size ([Math]::Min(1500, [int]($area.Width * 0.85))), ([Math]::Min(950, [int]($area.Height * 0.88)))
        }
        $form.Show()

        # The web view is made on the form's handle. Its two steps answer through Windows messages, so the message
        # queue is worked while waiting.
        $wait = {
            param($Task, [int]$Seconds)
            $deadline = [DateTime]::UtcNow.AddSeconds($Seconds)
            while (-not $Task.IsCompleted -and [DateTime]::UtcNow -lt $deadline) { [System.Windows.Forms.Application]::DoEvents(); [System.Threading.Thread]::Sleep(10) }
            if (-not $Task.IsCompleted) { throw 'the web view did not answer in time' }
            if ($Task.IsFaulted) { throw $Task.Exception.InnerException }
            return $Task.Result
        }
        $environment = & $wait ([Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync([NullString]::Value, [string]$Box.DataFolder, $null)) 20
        $controller = & $wait ($environment.CreateCoreWebView2ControllerAsync($form.Handle)) 20
        $controller.Bounds = $form.ClientRectangle
        $controller.IsVisible = $true
        $zoom = [int]$Box.Zoom
        $controller.ZoomFactor = $zoom / 100.0
        $web = $controller.CoreWebView2
        $web.Settings.IsStatusBarEnabled = $false
        $web.Settings.AreHostObjectsAllowed = $false
        $web.Settings.IsWebMessageEnabled = $false
        $web.Settings.AreDevToolsEnabled = [bool]$Box.DevTools
        # The page reads this word to know it is in Pantheon's own window (it then shows the text size buttons).
        try { $web.Settings.UserAgent = [string]$web.Settings.UserAgent + ' PantheonWindow' } catch { }

        $outside = {
            param([string]$Uri, [bool]$UserInitiated, [bool]$Redirected)
            # Only web addresses, and never Pantheon's own, go to the normal browser: a public one, rebuilt and checked,
            # that the player clicked (not a frame's script on its own), not more than once every 2 s and 6 a minute.
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $d = Get-PantheonWindowHandOff -Uri $Uri -Origin ([string]$Box.Origin) -UserInitiated $UserInitiated -Redirected $Redirected -PastMs @($seen.handoffs) -NowMs $now
            if (-not $d.url) { if ($d.refused) { $Box.OutsideRefused = $d.refused }; return }
            $seen.handoffs = @(@($seen.handoffs) + $now | Where-Object { ($now - [long]$_) -lt 60000 })
            $clean = [string]$d.url
            if ($clean -ne (Get-PantheonSiteHandOff -Uri $clean)) { return }
            $Box.Outside = $clean
            if (-not $Box.OutsideDry) { try { Start-Process $clean } catch { } }
        }
        $web.add_NewWindowRequested({ param($s, $e) $e.Handled = $true; & $outside ([string]$e.Uri) ([bool]$e.IsUserInitiated) $false })
        $web.add_NavigationStarting({
            param($s, $e)
            $uri = [string]$e.Uri
            if ($uri -eq [string]$Box.Origin -or $uri.StartsWith([string]$Box.Origin + '/', [System.StringComparison]::OrdinalIgnoreCase)) { return }
            $e.Cancel = $true
            & $outside $uri ([bool]$e.IsUserInitiated) ([bool]$e.IsRedirected)
        })
        $ownPage = { param([string]$Uri) $o = [string]$Box.Origin; ($Uri -eq $o -or $Uri.StartsWith($o + '/', [System.StringComparison]::OrdinalIgnoreCase)) }
        # Permissions: Pantheon's own page may ask to read the clipboard (Friends: a pasted QR picture) and to save a
        # file through the Save dialog (Friends: a share file); those keep WebView2's own question. Anything else, and
        # anything a frame (YouTube's player) asks, is denied and not kept.
        $web.add_PermissionRequested({
            param($s, $e)
            $kind = [string]$e.PermissionKind
            if ((& $ownPage ([string]$e.Uri)) -and @('ClipboardRead', 'FileReadWrite') -contains $kind) { return }
            $e.State = [Microsoft.Web.WebView2.Core.CoreWebView2PermissionState]::Deny
            try { $e.SavesInProfile = $false } catch { }
            $e.Handled = $true
            $Box.Refused = $kind
        })
        # Links that would start another program (steam:, mailto:, ms-settings: and the like) are never opened.
        $web.add_LaunchingExternalUriScheme({ param($s, $e) $e.Cancel = $true; $Box.Refused = 'scheme' })
        # A download goes through only when it is Pantheon's own page saving a file it made (a blob: of its own origin).
        $web.add_DownloadStarting({
            param($s, $e)
            $from = [string]$e.DownloadOperation.Uri
            if ($from.StartsWith('blob:' + [string]$Box.Origin + '/', [System.StringComparison]::OrdinalIgnoreCase)) { return }
            $e.Cancel = $true; $e.Handled = $true; $Box.Refused = 'download'
        })
        # A text size changed in the window itself (Ctrl and the mouse wheel) is handed to the helper to keep; one the
        # helper set is not handed back.
        $controller.add_ZoomFactorChanged({
            $now = [int][Math]::Round($controller.ZoomFactor * 100)
            $Box.ZoomNow = $now
            if ($now -ne $seen.zoom -and $now -ge 50 -and $now -le 300) { $seen.zoom = $now; $Box.Zoom = $now; $Box.ZoomUser = $now }
        })

        $notePlace = {
            # The normal (not maximized, not minimized) bounds, so a maximized window comes back to its own size.
            $max = ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Maximized)
            $b = $(if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Normal) { $form.Bounds } else { $form.RestoreBounds })
            $Box.Place = @{ x = $b.X; y = $b.Y; width = $b.Width; height = $b.Height; maximized = $max }
            $Box.PlaceChanged = $true
        }
        $form.add_Resize({
            if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Minimized) { $controller.IsVisible = $false; return }
            $controller.IsVisible = $true
            $controller.Bounds = $form.ClientRectangle
        })
        $form.add_ResizeEnd({ & $notePlace })
        $form.add_Move({ try { $controller.NotifyParentWindowPositionChanged() } catch { } })
        $form.add_Activated({ try { $controller.MoveFocus([Microsoft.Web.WebView2.Core.CoreWebView2MoveFocusReason]::Programmatic) } catch { } })
        $form.add_FormClosing({
            param($s, $e)
            & $notePlace
            if ($Box.Stop) { return }
            if ($Box.KeepRunning) { $e.Cancel = $true; $form.Hide(); $Box.Hidden = $true; return }
            $Box.Closed = $true
        })

        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = 200
        $timer.add_Tick({
            if ($Box.Stop) { $timer.Stop(); try { $form.Close() } catch { }; [System.Windows.Forms.Application]::ExitThread(); return }
            if ($Box.Show) {
                $Box.Show = $false
                $form.Show()
                if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Minimized) { $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal }
                $form.Activate()
                $Box.Hidden = $false
            }
            # For developer trials only (nothing in Pantheon sets it): a line of page script to run, its answer put back.
            if ($Box.Script) {
                $js = [string]$Box.Script; $Box.Script = ''; $Box.ScriptResult = $null
                try { $seen.task = $web.ExecuteScriptAsync($js) } catch { $Box.ScriptResult = 'error: ' + $_.Exception.Message }
            }
            if ($seen.task -and $seen.task.IsCompleted) {
                $Box.ScriptResult = $(if ($seen.task.IsFaulted) { 'error' } else { [string]$seen.task.Result })
                $seen.task = $null
            }
            # (A handler runs in its own scope, so what it remembers between ticks is kept in a table.)
            if ([int]$Box.Zoom -ne $seen.zoom) { $seen.zoom = [int]$Box.Zoom; $controller.ZoomFactor = $seen.zoom / 100.0; $Box.ZoomNow = $seen.zoom }
            if ([string]$Box.IconPath -ne $seen.icon) {
                $seen.icon = [string]$Box.IconPath
                if ($seen.icon -and (Test-Path -LiteralPath $seen.icon -PathType Leaf)) { try { $form.Icon = New-Object System.Drawing.Icon $seen.icon } catch { } }
            }
        })
        $seen = @{ zoom = $zoom; icon = [string]$Box.IconPath; task = $null; handoffs = @() }
        $timer.Start()
        $web.Navigate([string]$Box.Url)
        $Box.Ready = $true
        [System.Windows.Forms.Application]::Run($form)
        if (-not $Box.Stop) { $Box.Closed = $true }
    } catch {
        $Box.Error = $_.Exception.Message
    } finally {
        $Box.Ended = $true
    }
}

function Start-PantheonWindow {
    # Opens the window; returns @{ Box; Shell; Runspace; Handle } or throws when it did not come up (the caller then
    # opens the browser and says why).
    param([string]$Url, [string]$Origin, [string]$DataFolder, [string]$IconPath = '', $Place = $null, [int]$Zoom = 100, [bool]$KeepRunning = $false, [string]$Name = 'Pantheon')
    $files = Get-PantheonWindowFiles
    if (-not (Test-Path -LiteralPath $DataFolder)) { New-Item -ItemType Directory -Path $DataFolder -Force | Out-Null }
    $box = [hashtable]::Synchronized(@{ Url = $Url; Origin = $Origin; Name = $Name; DataFolder = $DataFolder; IconPath = $IconPath; CoreDll = $files.Core; FilesFolder = $files.Folder
        Place = $Place; PlaceChanged = $false; Zoom = $Zoom; ZoomNow = $Zoom; ZoomUser = 0; KeepRunning = $KeepRunning
        Ready = $false; Ended = $false; Error = ''; Stop = $false; Show = $false; Hidden = $false; Closed = $false; Script = ''; ScriptResult = $null; Outside = ''; OutsideDry = ($env:PANTHEON_WINDOW_DRY_LINKS -eq '1')
        OutsideRefused = ''; Refused = ''; ModuleFolder = $PSScriptRoot; DevTools = ($env:PANTHEON_DEVTOOLS -eq '1') })
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
    $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    [void]$shell.AddScript($script:WindowScript.ToString()).AddArgument($box)
    $handle = $shell.BeginInvoke()
    $deadline = [DateTime]::UtcNow.AddSeconds(45)
    while (-not $box.Ready -and -not $box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    if (-not $box.Ready) {
        $why = $(if ($box.Error) { $box.Error } else { 'it did not start in time' })
        $box.Stop = $true
        try { $shell.Stop(); $shell.Dispose(); $runspace.Dispose() } catch { }
        throw "Pantheon's own window could not open: $why"
    }
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle }
}

function Stop-PantheonWindow {
    # Closes the window and ends its thread (the helper is stopping).
    param($Window)
    if (-not $Window) { return }
    $Window.Box.Stop = $true
    $deadline = [DateTime]::UtcNow.AddSeconds(3)
    while (-not $Window.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    try { if (-not $Window.Handle.IsCompleted) { $Window.Shell.Stop() } } catch { }
    try { $Window.Shell.Dispose(); $Window.Runspace.Dispose() } catch { }
}

Export-ModuleMember -Function Get-PantheonWindowFiles, Get-PantheonWebViewRuntime, Get-PantheonWindowPlan, Get-PantheonCloseAction, ConvertTo-PantheonWindowPlace,
    Get-PantheonWindowPlace, Save-PantheonWindowPlace, Test-PantheonOutsideLink, Start-PantheonWindow, Stop-PantheonWindow
