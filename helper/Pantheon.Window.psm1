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
#
# (2026-12-19) Iris's view: the site browser's pages inside Iris's window on Pantheon's desktop, as web views of this
# window laid over the part of the page Iris keeps for them (see "Iris's view" in the window script). They run the
# site browser's own lock and handlers (Pantheon.SiteBrowser.psm1, Get-PantheonSiteViewCore) on its own profile; this
# window reads where Iris is by running one short script of its own in its page, so web messages stay off here too.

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
        # (2026-12-20) First, before any window: an error in a handler (above all once this thread's pipeline is stopped)
        # is noted in Box and never shows Windows Forms' "Unhandled exception" box (helper\PantheonFormThreadGuard.cs).
        if ('Pantheon.FormThreadGuard' -as [type]) { [Pantheon.FormThreadGuard]::Install($Box) }
        [void][System.Reflection.Assembly]::LoadFrom([string]$Box.CoreDll)
        # The site browser's hand-off checks (Get-PantheonWindowHandOff: the same rules its window uses, and the tests check).
        Import-Module (Join-Path ([string]$Box.ModuleFolder) 'Pantheon.SiteBrowser.psm1')
        # (0.1.89) Test-PantheonWindowSeen, for window.pantheonSeen (Update-PantheonActive).
        Import-Module (Join-Path ([string]$Box.ModuleFolder) 'Pantheon.Window.psm1')
        # WebView2 lets its loader folder be set only before its first use in a process: when the other window (Pantheon's
        # own or the site browser) came first, it already loaded the same loader from the same folder, so a refusal here is fine.
        try { [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath([string]$Box.FilesFolder) } catch { }
        [System.Windows.Forms.Application]::EnableVisualStyles()
        # (s57) A dev build is its own taskbar group and says so in its title, beside an installed Pantheon.
        $appName = $(if ($Box.Name) { [string]$Box.Name } else { 'Pantheon' })
        try { [void][Pantheon.HelperWindow]::SetAppId($(if ($appName -ne 'Pantheon') { 'Pantheon.App.Dev' } else { 'Pantheon.App' })) } catch { }

        # (2026-12-20) The test suite's off-screen switch (Get-PantheonSiteTestSwitch): never the focus, never seen.
        if ($Box.Offscreen -and -not ('Pantheon.OffscreenForm' -as [type])) { throw 'The off-screen test window could not be made.' }
        # (2026-12-26) Started again by an update while a game runs: the window comes back behind the others, without the focus.
        $form = $(if ($Box.Offscreen) { New-Object Pantheon.OffscreenForm } elseif ($Box.Quiet -and 'Pantheon.BehindForm' -as [type]) { New-Object Pantheon.BehindForm } else { New-Object System.Windows.Forms.Form })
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
            # (Windows gives a window shown maximized the focus: a quiet one is maximized when the player first turns to it.)
            if ($place.maximized -and $Box.Quiet) { $Box.MaximizeLater = $true }
            elseif ($place.maximized) { $form.WindowState = [System.Windows.Forms.FormWindowState]::Maximized }
        } else {
            $form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
            $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
            $form.Size = New-Object System.Drawing.Size ([Math]::Min(1500, [int]($area.Width * 0.85))), ([Math]::Min(950, [int]($area.Height * 0.88)))
        }
        if ($Box.Offscreen) { $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal; $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual; $form.Location = New-Object System.Drawing.Point -32000, -32000; $form.ShowInTaskbar = $false }
        if ($Box.Quiet -eq 'hidden') { $Box.Hidden = $true } else { $form.Show() }   # (hidden: put away as it was; the tray icon opens it)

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
        # (2026-12-25) its page cache kept small by the browser itself; without the option when it cannot be made
        $envOptions = $null
        try { $envOptions = New-Object Microsoft.Web.WebView2.Core.CoreWebView2EnvironmentOptions -ArgumentList ([string]$Box.CacheFlag), ([NullString]::Value), ([NullString]::Value), $false, $null } catch { }
        $environment = & $wait ([Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync([NullString]::Value, [string]$Box.DataFolder, $envOptions)) 20
        $controller = & $wait ($environment.CreateCoreWebView2ControllerAsync($form.Handle)) 20
        $controller.Bounds = $form.ClientRectangle
        $controller.IsVisible = $true
        $zoom = [int]$Box.Zoom
        function Set-PantheonViewZoom($Ctl, [double]$Factor) {
            # (Iris check) A web view's text size, within WebView2's range (0.25 to 5); a view that has just died is let be.
            if ([double]::IsNaN($Factor) -or $Factor -le 0) { return }
            $f = [Math]::Max(0.25, [Math]::Min(5.0, $Factor))
            try { if ([Math]::Abs($Ctl.ZoomFactor - $f) -gt 0.001) { $Ctl.ZoomFactor = $f } } catch { }
        }
        Set-PantheonViewZoom $controller ($zoom / 100.0)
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
        # (2026-12-26) The page's process ended: the window stayed empty and nothing said why. It is loaded again on the
        # next tick, at most three times in ten minutes (Get-PantheonPageRescue). The browser's own process ended: this
        # window ends with an error, and the helper goes on in the player's browser. What happened is handed to the
        # helper (PageFaults), which keeps it with the failed steps; a page that only hangs is noted, never cut off.
        $web.add_ProcessFailed({
            param($s, $e)
            try {
                $kind = [string]$e.ProcessFailedKind
                $why = $kind; try { $why = $kind + ' (' + [string]$e.Reason + ', ' + [int]$e.ExitCode + ')' } catch { }
                $rescue = Get-PantheonPageRescue -Kind $kind -PastMs @($seen.rescues) -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
                if ($Box.PageFaults.Count -lt 50) { [void]$Box.PageFaults.Add($why + ': ' + $rescue.said) }
                $seen.rescues = $rescue.past
                if ($rescue.act -eq 'reload') { $seen.reload = $true } elseif ($rescue.act -eq 'end') { $seen.pageEnded = $why }
            } catch { }
        })
        # A text size changed in the window itself (Ctrl and the mouse wheel) is handed to the helper to keep; one the
        # helper set is not handed back.
        $controller.add_ZoomFactorChanged({
            try {
                $now = [int][Math]::Round($controller.ZoomFactor * 100)
                $Box.ZoomNow = $now
                if ($now -ne $seen.zoom -and $now -ge 50 -and $now -le 300) { $seen.zoom = $now; $Box.Zoom = $now; $Box.ZoomUser = $now }
            } catch { }
        })

        $notePlace = {
            # The normal (not maximized, not minimized) bounds, so a maximized window comes back to its own size.
            $max = ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Maximized -or $Box.MaximizeLater)
            $b = $(if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Normal) { $form.Bounds } else { $form.RestoreBounds })
            $Box.Place = @{ x = $b.X; y = $b.Y; width = $b.Width; height = $b.Height; maximized = $max }
            $Box.PlaceChanged = $true
        }
        $form.add_Resize({
            try {
                if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Minimized) { $controller.IsVisible = $false; return }
                $controller.IsVisible = $true
                $controller.Bounds = $form.ClientRectangle
            } catch { }
        })
        $form.add_ResizeEnd({ & $notePlace })
        $form.add_Move({ try { $controller.NotifyParentWindowPositionChanged() } catch { } })
        $form.add_Activated({ $Box.Front = $true; if ($Box.MaximizeLater) { $Box.MaximizeLater = $false; $form.WindowState = [System.Windows.Forms.FormWindowState]::Maximized } })
        $form.add_Deactivate({ $Box.Front = $false })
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
        $meter = [bool][GC].GetMethod('GetAllocatedBytesForCurrentThread')   # (2026-12-26) what this thread has made, for a development build's memory line
        $timer.add_Tick({
            if ($meter) { $Box.Made = [GC]::GetAllocatedBytesForCurrentThread() }
            if ($Box.Stop) { $timer.Stop(); try { $irisTimer.Stop() } catch { }; try { $form.Close() } catch { }; [System.Windows.Forms.Application]::ExitThread(); return }
            # (Iris check, 2026-12-19: an "Unhandled exception" box with a Quit button) nothing of a tick gets out.
            try {
            if ($seen.pageEnded) { $Box.Error = 'the browser part of the window ended: ' + $seen.pageEnded; $timer.Stop(); try { $irisTimer.Stop() } catch { }; $form.Hide(); [System.Windows.Forms.Application]::ExitThread(); return }
            if ($seen.reload) { $seen.reload = $false; $web.Navigate([string]$Box.Url) }
            if ($Box.Show) {
                $Box.Show = $false
                $form.Show()
                if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Minimized) { $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal }
                if (-not $Box.Offscreen) { $form.Activate() }
                $Box.Hidden = $false
            }
            # (2026-12-20) "Pop back in" in the site browser's separate window: the helper closed it and kept its pages;
            # the page shows Iris in front with them (site-browser.js, irisPopBackIn).
            if ($Box.IrisBackIn) {
                $Box.IrisBackIn = $false
                try { [void]$web.ExecuteScriptAsync('(typeof irisPopBackIn === "function") && irisPopBackIn()') } catch { }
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
            if ([int]$Box.Zoom -ne $seen.zoom) { $seen.zoom = [int]$Box.Zoom; Set-PantheonViewZoom $controller ($seen.zoom / 100.0); $Box.ZoomNow = $seen.zoom }
            if ([string]$Box.IconPath -ne $seen.icon) {
                $seen.icon = [string]$Box.IconPath
                if ($seen.icon -and (Test-Path -LiteralPath $seen.icon -PathType Leaf)) { try { $form.Icon = New-Object System.Drawing.Icon $seen.icon } catch { } }
            }
            } catch { }
        })
        $seen = @{ zoom = $zoom; icon = [string]$Box.IconPath; task = $null; handoffs = @(); rescues = @(); reload = $false; pageEnded = '' }

        # ---- Iris's view (2026-12-19): the site browser inside Iris's own window on Pantheon's desktop ----
        # The owner: "I want the web page to exist inside of pantheon, but also have a button that pops it out", "the
        # same window as Iris". Most of the listed sites refuse to be shown in a frame, so the pages are not in this
        # page at all: a panel of this form, above the page's web view, holds a web view per tab on the site browser's
        # own profile (shared with its pop-out window; one of the two holds the pages at a time). The page keeps a part
        # of Iris's window for it; when this window asks (a short script, every 50 ms while Iris is open and this window in front, 200 ms behind; the page
        # cannot send anything by itself: host objects and web messages stay off) it says whether Iris is open, whether
        # the view should show (Iris in front, not minimised, nothing of the page over that part, not moving) and where
        # that part is, plus the player's presses on Iris's own buttons and tabs. The panel is moved and sized to that
        # part (Get-PantheonIrisBounds: the page's text size and the screen's DPI included) and hidden at once when the
        # page says so; the tabs' titles and addresses and the notes go back the same way, with a still picture of the
        # page now and then that the page shows under the view, so whatever covers Iris covers a picture. The lock, the
        # hand-offs and the refusals are the pop-out window's own handlers (Get-PantheonSiteViewCore). Nothing here
        # moves the keyboard's focus: only the player's click into the view does.
        $irisBox = $Box.Iris
        $irisSeen = @{ noteUntil = [DateTime]::MinValue; clear = $null; env = $null; envTask = $null; handoffs = @(); offer = ''; gen = 0; n = 0
            note = ''; open = $false; show = $false; shown = $false; bounds = $null; asking = $null; askedAt = [DateTime]::MinValue; current = $null; want = $null
            dirty = $true; pushing = $null; pushedAt = [DateTime]::MinValue; start = $null; shot = $null; shotStream = $null; shotAt = [DateTime]::MinValue
            navAt = [DateTime]::MinValue; failed = ''; active = $true; lastText = ''; onScreen = $false; awayAt = [DateTime]::MinValue; startSel = 0; trailsDirty = $false; selDirty = $false
            away = $false; coverAt = [DateTime]::MinValue; coveredSince = [DateTime]::MinValue; actSent = ''; seenSent = ''; actAt = [DateTime]::MinValue; actTask = $null; actLook = '' }
        $homeUrl = Get-PantheonSiteHomeUrl
        $views = New-Object System.Collections.ArrayList     # one per tab: Page (@{ N; Title }), Ctl, Web
        $pending = New-Object System.Collections.ArrayList   # tabs whose web view is being made
        $jobs = New-Object System.Collections.ArrayList      # what the handlers asked for, done on the next tick
        $irisPanel = New-Object System.Windows.Forms.Panel
        $irisPanel.Visible = $false
        $irisPanel.TabStop = $false
        $irisPanel.BackColor = $form.BackColor
        $form.Controls.Add($irisPanel)
        # <site view core>   (Start-PantheonWindow puts the handlers the pop-out window runs here, the same text: Get-PantheonSiteViewCore)
        # The shared handlers read $Box and $seen, which in this script are Pantheon's window's own; each is called
        # through a wrapper that names Iris's for it (and for whatever it calls).
        $irisCore = @{ starting = $onStarting; newWindow = $onNewWindow; title = $onTitle; closeAsked = $onCloseAsked; permission = $onPermission
            external = $onExternal; crash = $onCrash; changed = $onChanged; download = $onDownload; menu = $onMenu; key = $onKey; frame = $onFrame }
        $onStarting = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.starting $s $e } catch { } }
        $onNewWindow = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.newWindow $s $e } catch { } }
        $onTitle = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.title $s $e } catch { } }
        $onCloseAsked = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.closeAsked $s $e } catch { } }
        $onPermission = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.permission $s $e } catch { } }
        $onExternal = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.external $s $e } catch { } }
        $onCrash = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.crash $s $e } catch { } }
        $onChanged = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.changed $s $e } catch { } }
        $onDownload = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.download $s $e } catch { } }
        $onMenu = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.menu $s $e } catch { } }
        $onKey = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.key $s $e } catch { } }
        $onFrame = { param($s, $e) try { $Box = $irisBox; $seen = $irisSeen; & $irisCore.frame $s $e } catch { } }

        # Iris's own parts of the shared code: its tabs and note are drawn by the page, so these mark what changed.
        function Get-IrisTabs { return @($views | Sort-Object { [int]$_.Page.N }) }
        function Get-SbCurrent {
            if ($seen.current -and $views.Contains($seen.current)) { return $seen.current }
            $all = @(Get-IrisTabs)
            if ($all.Count) { return $all[0] }
            return $null
        }
        function Show-SbNote([string]$Text) { $seen.note = $Text; $seen.noteUntil = [DateTime]::UtcNow.AddSeconds(7); $seen.offer = ''; $seen.dirty = $true }
        function Clear-SbNote { if ($seen.note) { $seen.note = ''; $seen.offer = ''; $seen.dirty = $true } }
        function Update-SbBar { $seen.dirty = $true }
        function Add-SbTab([string]$Url, $Popup = $null) {
            if (($views.Count + $pending.Count) -ge 20) { Show-SbNote 'Twenty tabs at most: close one first.'; if ($Popup) { try { $Popup.deferral.Complete() } catch { } }; return }
            $seen.n = [int]$seen.n + 1
            $page = [pscustomobject]@{ N = [int]$seen.n; Title = 'New tab' }
            [void]$pending.Add([pscustomobject]@{ Page = $page; Task = $seen.env.CreateCoreWebView2ControllerAsync($irisPanel.Handle); Url = $(if ($Url) { $Url } else { $homeUrl }); Popup = $Popup; Gen = [int]$seen.gen })
            $seen.want = $page   # shown when it is made, as a new tab is in the pop-out window
            $seen.dirty = $true
        }
        function Close-SbTab($View) {
            if (-not $View) { return }
            if ($views.Count -le 1) { $View.Web.Navigate($homeUrl); return }   # the last tab goes home
            $all = @(Get-IrisTabs)
            $at = [array]::IndexOf($all, $View)
            [void]$views.Remove($View)
            try { $View.Ctl.Close() } catch { }
            if ([object]::ReferenceEquals($seen.current, $View)) { $left = @(Get-IrisTabs); $seen.current = $left[[Math]::Max(0, [Math]::Min($at, $left.Count - 1))] }
            Set-IrisShown
            $seen.dirty = $true
        }
        function Set-SbTitle($View, [string]$Title) { $View.Page.Title = $Title; $seen.dirty = $true }
        function Mount-SbView($Pending, $Ctl) {
            # Made hidden; Set-IrisShown shows the chosen tab where the page says, at the page's own text size.
            try { $Ctl.Bounds = $irisPanel.ClientRectangle } catch { }
            try { $Ctl.IsVisible = $false } catch { }
            Set-PantheonViewZoom $Ctl ([double]$controller.ZoomFactor)
        }
        function Complete-SbView($View) {
            $View.Web.add_NavigationCompleted({ $irisSeen.navAt = [DateTime]::UtcNow; $irisSeen.dirty = $true })
            if (-not $seen.current -or -not $views.Contains($seen.current) -or [object]::ReferenceEquals($seen.want, $View.Page)) { $seen.current = $View }
            $Box.Live = $true
            Set-IrisShown
            $seen.dirty = $true
        }
        function Step-SbTab([bool]$Back) {
            $all = @(Get-IrisTabs)
            if ($all.Count -lt 2) { return }
            $at = [array]::IndexOf($all, (Get-SbCurrent))
            $seen.current = $all[$(if ($Back) { ($at + $all.Count - 1) % $all.Count } else { ($at + 1) % $all.Count })]
            $seen.navAt = [DateTime]::UtcNow
            Set-IrisShown
            $seen.dirty = $true
        }
        function Focus-SbAddress { }   # Iris's address box is the page's own
        function Remove-SbPage($Page) { $seen.dirty = $true }

        function Set-IrisShown {
            # The chosen tab's view where the page said, or the panel hidden: only while Iris is open, the page says
            # show, the place is known, and this window is on screen.
            $cur = Get-SbCurrent
            $b = $seen.bounds
            # (Iris check: CPU) Pantheon's window covered for 5 s counts as hidden: the still picture shows, and the view is
            # suspended 5 s later (Update-SbSuspend); it wakes when Pantheon is uncovered. Worked out by Update-IrisAway
            # (2026-12-19: it was worked out only here, so a window covered with nothing changing never hid, and one
            # brought back to the front stayed hidden until something else changed: an empty view).
            $away = [bool]$seen.away
            $want = [bool]($seen.open -and $seen.show -and $b -and $cur -and -not $away -and $form.Visible -and $form.WindowState -ne [System.Windows.Forms.FormWindowState]::Minimized)
            if ($want) {
                $r = New-Object System.Drawing.Rectangle ([int]$b.x), ([int]$b.y), ([int]$b.width), ([int]$b.height)
                try { if ($irisPanel.Bounds -ne $r) { $irisPanel.Bounds = $r } } catch { }
                foreach ($v in @($views)) {
                    # (A view whose page process just failed can refuse any of these: that view is let be, the others go on.)
                    try {
                        $on = [object]::ReferenceEquals($v, $cur)
                        if ($on) {
                            Resume-SbView $v
                            if ($v.Ctl.Bounds -ne $irisPanel.ClientRectangle) { $v.Ctl.Bounds = $irisPanel.ClientRectangle }
                            Set-PantheonViewZoom $v.Ctl ([double]$controller.ZoomFactor)
                        }
                        if ($v.Ctl.IsVisible -ne $on) { $v.Ctl.IsVisible = $on }
                    } catch { }
                }
                try { if (-not $irisPanel.Visible) { $irisPanel.Visible = $true; $irisPanel.BringToFront() } } catch { }
            } else {
                try { if ($irisPanel.Visible) { $irisPanel.Visible = $false } } catch { }
                foreach ($v in @($views)) { try { if ($v.Ctl.IsVisible) { $v.Ctl.IsVisible = $false } } catch { } }
            }
            $seen.shown = $want
        }
        function Clear-IrisViews {
            # Iris closed, or its pages popped out or brought back afresh: every tab's web view is closed (a view still
            # being made is closed when it comes: Update-SbPending, by gen).
            $seen.gen = [int]$seen.gen + 1
            foreach ($j in @($jobs)) { if ($j.ContainsKey('popup')) { try { $j.popup.deferral.Complete() } catch { } } }
            $jobs.Clear()
            foreach ($v in @($views)) { try { $v.Ctl.Close() } catch { } }
            $views.Clear()
            $seen.current = $null; $seen.want = $null; $seen.note = ''; $seen.offer = ''
            $Box.Live = $false
            Set-IrisShown
            $seen.dirty = $true
        }
        function Invoke-IrisAct($Act) {
            # A press on Iris's own buttons and tabs in the page (only the player's: the page sends nothing else).
            $cur = Get-SbCurrent
            switch ([string]$Act.kind) {
                'open' { $seen.start = Get-PantheonIrisUrls -Urls $Act.urls -Sites $Box.Sites; $seen.startSel = $(if ($Act.ContainsKey('i')) { [int]$Act.i } else { 0 }); if ($views.Count -or $pending.Count) { Clear-IrisViews } }
                'back' { if ($cur) { Invoke-SbHistory $cur $true } }
                'forward' { if ($cur) { Invoke-SbHistory $cur $false } }
                'reload' { if ($cur) { Resume-SbView $cur; $cur.Web.Reload() } }
                'home' { if ($cur) { Clear-SbNote; Resume-SbView $cur; $cur.Web.Navigate($homeUrl) } }
                'ads' { if ($cur) { Set-SbAdsAllowed $cur ([bool]$Act.allow) } }
                'new' { [void]$jobs.Add(@{ kind = 'new'; url = '' }) }
                'close' { $all = @(Get-IrisTabs); if ($Act.i -lt $all.Count) { [void]$jobs.Add(@{ kind = 'close'; view = $all[$Act.i] }) } }
                'select' { $all = @(Get-IrisTabs); if ($Act.i -lt $all.Count) { $seen.current = $all[$Act.i]; $seen.navAt = [DateTime]::UtcNow; Set-IrisShown; $seen.dirty = $true } }
                'copy' {
                    $src = $(if ($cur) { [string]$cur.Web.Source } else { '' })
                    if ($src -and -not $src.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { try { [System.Windows.Forms.Clipboard]::SetText($src); Show-SbNote 'Address copied.' } catch { } }
                }
                'offer' { if ($seen.offer) { $u = [string]$seen.offer; $seen.offer = ''; Send-SbOutside $u } }
            }
        }
        function Invoke-IrisAsk($Raw) {
            $a = ConvertTo-PantheonIrisAsk -Value $Raw
            if (-not $Box.Configured) { $a.open = $false }
            if (-not $a.open) {
                if ($seen.open -or $views.Count -or $pending.Count) { Clear-IrisViews }
                $seen.open = $false; $seen.show = $false; $seen.start = $null
                Set-IrisShown
                return
            }
            if (-not $seen.open) { $seen.dirty = $true }
            $seen.open = $true
            foreach ($act in @($a.acts)) { try { Invoke-IrisAct $act } catch { Show-SbNote ('Iris: ' + $_.Exception.Message) } }
            if (-not $seen.env -and -not $seen.envTask -and -not $seen.failed) {
                # The same profile folder and options as the pop-out window, so the two share sign-ins.
                try { $seen.envTask = [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync([NullString]::Value, [string]$Box.DataFolder, (New-PantheonSiteEnvOptions)) } catch { $seen.failed = $_.Exception.Message }
                $seen.dirty = $true
            }
            $seen.show = [bool]$a.show
            $hb = $controller.Bounds
            $seen.bounds = $(if ($a.show) { Get-PantheonIrisBounds -Rect $a.rect -ViewWidth $a.vw -ViewHeight $a.vh -HostX $hb.X -HostY $hb.Y -HostWidth $hb.Width -HostHeight $hb.Height } else { $null })
            Set-IrisShown
        }
        function Send-IrisState {
            # The tabs, the chosen one and the note, for the page to draw Iris's bar (at most 10 times a second).
            $now = [DateTime]::UtcNow
            # (Iris check) A send the page never answered is let go after 5 s, so it cannot hold back every later one.
            if ($seen.pushing -and -not $seen.pushing.IsCompleted -and ($now - $seen.pushedAt).TotalSeconds -gt 5) { $seen.pushing = $null; $seen.dirty = $true }
            if (-not $seen.dirty -or ($seen.pushing -and -not $seen.pushing.IsCompleted)) { return }
            if (($now - $seen.pushedAt).TotalMilliseconds -lt 100) { return }
            $seen.dirty = $false; $seen.pushedAt = $now
            $all = @(Get-IrisTabs)
            $cur = Get-SbCurrent
            $tabList = @(foreach ($v in $all) {
                $src = [string]$v.Web.Source
                $sh = Get-SbShield $v
                [ordered]@{ title = [string]$v.Page.Title; url = $(if ($src.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase) -or $src -eq 'about:blank') { '' } else { $src })
                    back = [bool]($v.Web.CanGoBack -or (Test-SbTrailStep $v $true)); fwd = [bool]($v.Web.CanGoForward -or (Test-SbTrailStep $v $false))
                    shield = [ordered]@{ on = [bool]$sh.on; n = [int]$sh.n; host = [string]$sh.host; allowed = [bool]$sh.allowed; ready = [bool]$sh.ready } }
            })
            $state = [ordered]@{ v = 1; open = [bool]$seen.open; live = [bool]($views.Count -or $pending.Count); loading = [bool]($pending.Count -or ($seen.open -and -not $seen.env -and -not $seen.failed))
                failed = [string]$seen.failed; tabs = $tabList;  sel = $(if ($cur) { [array]::IndexOf($all, $cur) } else { -1 }); note = [string]$seen.note; offer = [bool]$seen.offer }
            try { $seen.pushing = $web.ExecuteScriptAsync('(typeof irisFromHost === "function") && irisFromHost(' + ($state | ConvertTo-Json -Depth 4 -Compress) + ')') } catch { $seen.pushing = $null }
        }
        function Update-IrisShot {
            # A still picture of the tab shown (now and then, and soon after a page loads), for the page to put under
            # the view: what shows in Iris's window while something covers it or Iris is behind.
            if ($seen.shot) {
                if (-not $seen.shot.IsCompleted) { return }
                $t = $seen.shot; $ms = $seen.shotStream; $seen.shot = $null; $seen.shotStream = $null
                try {
                    if (-not $t.IsFaulted -and $ms.Length -gt 0 -and $ms.Length -lt 4MB) {
                        $pic = '{"v":1,"shot":"data:image/jpeg;base64,' + [Convert]::ToBase64String($ms.ToArray()) + '"}'   # (base64 needs no escaping)
                        [void]$web.ExecuteScriptAsync('(typeof irisFromHost === "function") && irisFromHost(' + $pic + ')')
                    }
                } catch { }
                try { $ms.Dispose() } catch { }
                return
            }
            if (-not $seen.shown) { return }
            if (-not $seen.active -and $seen.shotAt -ge $seen.awayAt) { return }   # (only while the player may be looking, and once as Pantheon goes behind)
            $cur = Get-SbCurrent
            if (-not $cur) { return }
            $now = [DateTime]::UtcNow
            if ($seen.active -and ($now - $seen.shotAt).TotalMilliseconds -lt 6000 -and -not ($seen.navAt -gt $seen.shotAt -and ($now - $seen.navAt).TotalMilliseconds -ge 800)) { return }
            $seen.shotAt = $now
            $seen.shotStream = New-Object System.IO.MemoryStream
            try { $seen.shot = $cur.Web.CapturePreviewAsync([Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat]::Jpeg, $seen.shotStream) } catch { $seen.shotStream.Dispose(); $seen.shotStream = $null; $seen.shot = $null }
        }
        function Update-IrisAway([DateTime]$Now, [bool]$OnScreen) {
            # (Iris check, 2026-12-19: covering Pantheon with another program never hid or paused Iris's pages; only
            # minimising did) Ten times a second while Iris holds pages: covered (Test-PantheonWindowCovered: another
            # program in front, or Pantheon wholly behind other windows; its own dialogs, overlay and pop-out window in
            # front do not count) for 5 s in a row, the view is hidden and the still picture shows; uncovered, it is back.
            if (-not ($views.Count -or $pending.Count)) { $seen.coveredSince = [DateTime]::MinValue; if ($seen.away) { $seen.away = $false }; return }
            if (($Now - $seen.coverAt).TotalMilliseconds -lt 100) { return }
            $seen.coverAt = $Now
            $st = Step-PantheonWindowAway -Covered (Test-PantheonWindowCovered -OnScreen $OnScreen -Flags (Get-SbCoverFlags $form.Handle)) -Since $seen.coveredSince -Now $Now
            $seen.coveredSince = $st.since
            if ([bool]$st.away -ne [bool]$seen.away) { $seen.away = [bool]$st.away; Set-IrisShown; $seen.dirty = $true }
        }
        function Update-PantheonActive([DateTime]$Now, [bool]$OnScreen) {
            # (0.1.88, a profile: Pantheon's own page spent about a quarter of a CPU core on its theme's effects even while
            # the game was in front) Whether Pantheon is the window in use, told to its page (window.pantheonActive and a
            # 'pantheon:active' event, main.js pantheonActiveNow) when it changes: on screen and not covered
            # (Test-PantheonWindowCovered: another program in front, or wholly behind other windows; Pantheon's own
            # dialogs and windows in front count as in use). Four times a second, and at once when the window is
            # activated or left. Without WindowCover (not compiled), Windows Forms' own Activated and Deactivate decide.
            if (($Now - $seen.actAt).TotalMilliseconds -lt 250) { return }
            if ($seen.actTask -and -not $seen.actTask.IsCompleted -and ($Now - $seen.actAt).TotalSeconds -lt 5) { return }
            $seen.actAt = $Now; $seen.actTask = $null
            $flags = Get-SbCoverFlags $form.Handle
            # (2026-12-27, the helper's memory) The same as at the last look, and the page was told: nothing more to work out.
            $look = "$flags|$OnScreen|$($seen.active)"
            if ($look -eq [string]$seen.actLook -and $seen.actSent -and $seen.seenSent) { return }
            $seen.actLook = $look
            $act = $(if ($flags -lt 0) { $OnScreen -and [bool]$seen.active } else { -not (Test-PantheonWindowCovered -OnScreen $OnScreen -Flags $flags) })
            # (0.1.89, performance pass) Also whether it can still be seen (window.pantheonSeen, a 'pantheon:seen' event):
            # on screen and not wholly behind other windows, though another program is in front, as Heimdall on a second
            # monitor beside the game is (Test-PantheonWindowSeen). The page's loops sleep by these two (app/js/active.js).
            $vis = $act -or (Test-PantheonWindowSeen -OnScreen $OnScreen -Flags $flags)
            $word = $(if ($act) { 'true' } else { 'false' }); $seenWord = $(if ($vis) { 'true' } else { 'false' })
            if ($word -eq [string]$seen.actSent -and $seenWord -eq [string]$seen.seenSent) { return }
            try {
                $seen.actTask = $web.ExecuteScriptAsync('window.pantheonSeen = ' + $seenWord + '; window.pantheonActive = ' + $word + '; window.dispatchEvent(new CustomEvent("pantheon:seen", { detail: ' + $seenWord + ' })); window.dispatchEvent(new CustomEvent("pantheon:active", { detail: ' + $word + ' })); ' + $word)
                $seen.actSent = $word; $seen.seenSent = $seenWord
            } catch { $seen.actSent = ''; $seen.seenSent = '' }
        }
        function Invoke-IrisTick {
            $now = [DateTime]::UtcNow
            $onScreen = ($form.Visible -and $form.WindowState -ne [System.Windows.Forms.FormWindowState]::Minimized)
            if ($seen.asking) {
                if ($seen.asking.IsCompleted) {
                    $t = $seen.asking; $seen.asking = $null
                    $text = $(if ($t.IsFaulted) { '' } else { [string]$t.Result })
                    # The same answer as last time, with no presses in it: nothing to do (most asks, while nothing moves).
                    if ($text -ne $seen.lastText -or $text -notmatch '"acts":\[\]') {
                        $seen.lastText = $text
                        $raw = $null
                        if ($text) { try { $raw = $text | ConvertFrom-Json } catch { $raw = $null } }
                        Invoke-IrisAsk $raw
                    }
                } elseif (($now - $seen.askedAt).TotalSeconds -gt 5) { $seen.asking = $null }
            } elseif ($Box.Configured -and $onScreen -and ($seen.open -or $seen.actSent -eq 'true') -and ($now - $seen.askedAt).TotalMilliseconds -ge $(if (-not $seen.open) { 500 } elseif ($seen.active) { 50 } else { 200 })) {
                # (Not before the page first asked about the site browser: until then nothing here runs. 0.1.88: with Iris
                # closed, asked only while Pantheon is in use, twice a second: Iris is opened by the player's own click.)
                $seen.askedAt = $now
                try { $seen.asking = $web.ExecuteScriptAsync('(typeof irisHostAsk === "function") ? irisHostAsk() : null') } catch { $seen.asking = $null }
            }
            if ($onScreen -ne [bool]$seen.onScreen) { $seen.onScreen = $onScreen; Set-IrisShown }   # hidden with the window, back with it
            if ($views.Count -or $pending.Count -or $seen.away -or $seen.coveredSince -ne [DateTime]::MinValue) { Update-IrisAway $now $onScreen }
            Update-PantheonActive $now $onScreen
            # (2026-12-27, the helper's memory) Iris closed and nothing of it left to do or to tell: the rest of the tick has
            # nothing to find. Four ticks a second made about a gigabyte of throwaway memory an hour, Pantheon in use or not.
            if (-not ($seen.open -or $seen.envTask -or $views.Count -or $pending.Count -or $seen.dirty -or $seen.note -or $seen.shot)) {
                if ($irisTimer.Interval -ne 250) { $irisTimer.Interval = 250 }
                return
            }
            if ($seen.envTask -and $seen.envTask.IsCompleted) {
                if ($seen.envTask.IsFaulted) { $seen.failed = [string]$seen.envTask.Exception.InnerException.Message } else { $seen.env = $seen.envTask.Result }
                $seen.envTask = $null; $seen.dirty = $true
            }
            Update-SbPending
            if ($seen.env -and ($seen.open -or $views.Count -or $pending.Count)) {   # (0.1.88) nothing to look after while Iris is closed
                if ($seen.open -and $views.Count -eq 0 -and $pending.Count -eq 0) {
                    # Iris opened (or its pages came back): its tabs, or the home page.
                    $list = @($seen.start); $seen.start = $null
                    if ($list.Count -eq 0) { Add-SbTab $homeUrl } else { foreach ($u in $list) { Add-SbTab ([string]$u) } }
                    # (Iris check) The tab that was chosen in the pop-out window is the one shown.
                    $pick = [int]$seen.startSel; $seen.startSel = 0
                    if ($pending.Count) { $seen.want = $pending[$(if ($pick -ge 0 -and $pick -lt $pending.Count) { $pick } else { 0 })].Page }
                }
                Invoke-SbJobs
                Update-SbSignIns
                Update-SbData
                Update-SbGuard
                Update-SbSuspend
                if ($seen.trailsDirty -or $seen.dirty) {
                    # The tabs' trails and the chosen tab, for "Pop out" (the helper reads them here, never from the page).
                    $seen.trailsDirty = $false; $seen.selDirty = $false
                    $Box.Trails = @(Get-SbTrails)
                    $Box.SelIndex = [Math]::Max(0, [array]::IndexOf(@(Get-IrisTabs | Where-Object { [string]$_.Web.Source -and -not ([string]$_.Web.Source).StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase) }), (Get-SbCurrent)))
                }
            }
            if ($seen.note -and $now -gt $seen.noteUntil) { $seen.note = ''; $seen.offer = ''; $seen.dirty = $true }
            Update-IrisShot
            Send-IrisState
            # (0.1.88, a profile: the page and this timer cost CPU every moment Pantheon was open) 40 times a second only
            # while Iris is open and Pantheon on screen; else 4 times a second.
            $iv = $(if ($onScreen -and ($seen.open -or $views.Count -or $pending.Count -or $seen.envTask)) { 25 } else { 250 })
            if ($irisTimer.Interval -ne $iv) { $irisTimer.Interval = $iv }
        }
        $form.add_Resize({ try { $Box = $irisBox; $seen = $irisSeen; $seen.show = $false; $seen.lastText = ''; Set-IrisShown } catch { } })   # shown again where the page says next
        $form.add_Activated({ $irisSeen.active = $true; $irisSeen.awayAt = [DateTime]::MinValue; $irisSeen.actAt = [DateTime]::MinValue })
        $form.add_Deactivate({ $irisSeen.active = $false; $irisSeen.awayAt = [DateTime]::UtcNow; $irisSeen.actAt = [DateTime]::MinValue })
        # (0.1.88) A page loaded afresh is told again whether Pantheon is in use.
        $web.add_NavigationCompleted({ $irisSeen.actSent = ''; $irisSeen.seenSent = ''; $irisSeen.actAt = [DateTime]::MinValue })   # (asked less often while another window is in front; hidden after 5 s)
        $form.add_Move({ foreach ($v in @($views)) { try { $v.Ctl.NotifyParentWindowPositionChanged() } catch { } } })
        $irisTimer = New-Object System.Windows.Forms.Timer
        $irisTimer.Interval = 25
        $irisTimer.add_Tick({ $Box = $irisBox; $seen = $irisSeen; try { Invoke-IrisTick } catch { $seen.note = ('Iris: ' + $_.Exception.Message); $seen.noteUntil = [DateTime]::UtcNow.AddSeconds(7); $seen.dirty = $true } })
        $irisTimer.Start()

        $timer.Start()
        $web.Navigate([string]$Box.Url)
        $Box.Ready = $true
        # Run($form) shows the form, so a window that stays put away has a loop of its own, ended when the form is closed.
        if ($Box.Quiet -eq 'hidden') { $form.add_FormClosed({ [System.Windows.Forms.Application]::ExitThread() }); [System.Windows.Forms.Application]::Run() }
        else { [System.Windows.Forms.Application]::Run($form) }
        if (-not $Box.Stop -and -not $Box.Error) { $Box.Closed = $true }   # (an error set above: the window ended by itself, it was not closed)
    } catch {
        $Box.Error = $_.Exception.Message
    } finally {
        try { foreach ($v in @($views)) { try { $v.Ctl.Close() } catch { } } } catch { }   # Iris's tabs, if any were made
        $Box.Ended = $true
    }
}

function Get-PantheonPageRescue {
    # (2026-12-26) What to do when a process of Pantheon's page failed: { act; past; said }. act: reload (the page's own
    # process ended, at most three times in ten minutes), end (the browser's process ended: the window cannot go on), or
    # '' (a helper process the browser replaces by itself, a page that hangs, or too many reloads). past: when it was
    # loaded again. -Kind: WebView2's ProcessFailedKind.
    param([string]$Kind, [long[]]$PastMs = @(), [long]$NowMs)
    $past = @($PastMs | Where-Object { $_ -and ($NowMs - $_) -lt 600000 })
    if ($Kind -eq 'BrowserProcessExited') { return @{ act = 'end'; past = $past; said = 'the window ends' } }
    if ($Kind -eq 'RenderProcessUnresponsive') { return @{ act = ''; past = $past; said = 'the page does not answer; it is left to go on' } }
    if ($Kind -ne 'RenderProcessExited') { return @{ act = ''; past = $past; said = 'the browser replaces it by itself' } }
    if ($past.Count -ge 3) { return @{ act = ''; past = $past; said = 'three times in ten minutes; not loaded again' } }
    return @{ act = 'reload'; past = @($past + $NowMs); said = 'the page is loaded again' }
}

function Test-PantheonWindowSeen {
    # (0.1.89, performance pass) Whether Pantheon's window can still be seen: shown, not minimised or cloaked (flag 8)
    # and not wholly behind other windows (flag 4), whoever's window is in front. Flags: Pantheon.WindowCover.Look's
    # answer (-1: not known; then shown is enough). Heimdall keeps asking while it is seen; most loops only while in use.
    param([bool]$OnScreen, [int]$Flags = -1)
    if (-not $OnScreen) { return $false }
    if ($Flags -lt 0) { return $true }
    return -not (($Flags -band 8) -or ($Flags -band 4))
}

function Start-PantheonWindow {
    # Opens the window; returns @{ Box; Shell; Runspace; Handle } or throws when it did not come up (the caller then
    # opens the browser and says why).
    param([string]$Url, [string]$Origin, [string]$DataFolder, [string]$IconPath = '', $Place = $null, [int]$Zoom = 100, [bool]$KeepRunning = $false, [string]$Name = 'Pantheon', [ValidateSet('', 'shown', 'hidden')][string]$Quiet = '')
    $files = Get-PantheonWindowFiles
    if (-not (Test-Path -LiteralPath $DataFolder)) { New-Item -ItemType Directory -Path $DataFolder -Force | Out-Null }
    $box = [hashtable]::Synchronized(@{ Url = $Url; Origin = $Origin; Name = $Name; DataFolder = $DataFolder; CacheFlag = ''; IconPath = $IconPath; CoreDll = $files.Core; FilesFolder = $files.Folder
        Place = $Place; PlaceChanged = $false; Zoom = $Zoom; ZoomNow = $Zoom; ZoomUser = 0; KeepRunning = $KeepRunning
        Ready = $false; Ended = $false; Error = ''; Stop = $false; Show = $false; Hidden = $false; Closed = $false; Script = ''; ScriptResult = $null; PageFaults = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)); Outside = ''; OutsideDry = ($env:PANTHEON_WINDOW_DRY_LINKS -eq '1')
        OutsideRefused = ''; Refused = ''; ModuleFolder = $PSScriptRoot; DevTools = ($env:PANTHEON_DEVTOOLS -eq '1')
        Quiet = $Quiet; MaximizeLater = $false; Front = $false   # Quiet: how it opens while a game runs (Get-PantheonQuietStart); Front: it is the window in use
        Offscreen = ($env:PANTHEON_TEST_OFFSCREEN -eq '1')   # the test suite's off-screen switch (Get-PantheonSiteTestSwitch), read once here
        # Iris's view inside this window (the site browser's table: the helper fills in the list and folders when the
        # page first asks about the site browser, Set-PantheonIrisConfig).
        Iris = [hashtable]::Synchronized(@{ Configured = $false; Sites = @(); DataFolder = ''; HomeFolder = ''; HomeHost = ''; HomeUrl = ''; Live = $false
            HomeChanged = $false; ClearData = $false; ClearedAt = 0; ClearProblem = ''; Outside = ''; OutsideCount = 0; OutsideDry = ($env:PANTHEON_WINDOW_DRY_LINKS -eq '1') }) })
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
    $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    Import-Module (Join-Path $PSScriptRoot 'Pantheon.SiteBrowser.psm1')   # (already loaded by the helper: not loaded again)
    Import-Module (Join-Path $PSScriptRoot 'Pantheon.BrowserFiles.psm1')
    # (2026-12-25) a cache grown large, unused parts and old crash reports go before the window opens on it
    try {
        $eb = Join-Path $DataFolder 'EBWebView'
        [void](Limit-PantheonBrowserCache -ProfileFolder (Join-Path $eb 'Default')); [void](Clear-PantheonBrowserExtras -Folder $eb); [void](Limit-PantheonBrowserReports -Folder $eb)
        $box.CacheFlag = Get-PantheonBrowserCacheFlag
    } catch { }
    [void](Initialize-PantheonWindowCoverType)   # (Iris check: CPU) Iris's pages are paused while Pantheon is covered
    if ($Quiet -eq 'shown' -and -not ('Pantheon.BehindForm' -as [type])) { try { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonBehindForm.cs'), $script:Utf8NoBom)) -ReferencedAssemblies System.Windows.Forms -Language CSharp -ErrorAction Stop } catch { } }
    if ($box.Offscreen) { [void](Initialize-PantheonOffscreenFormType) }   # (2026-12-20) the test suite's off-screen switch only
    [void]$shell.AddScript((Join-PantheonSiteViewCore -Script $script:WindowScript.ToString())).AddArgument($box)
    if (-not ('Pantheon.FormThreadGuard' -as [type])) { try { Add-Type -Path (Join-Path $PSScriptRoot 'PantheonFormThreadGuard.cs') -ReferencedAssemblies System.Windows.Forms -ErrorAction Stop -WarningAction SilentlyContinue } catch { } }   # (2026-12-20) its errors never show a box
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
    # (2026-12-20) Up to 15 s for its thread to leave its message loop and end (3 s was too short for a busy PC or Idle
    # priority, and a pipeline stopped while its windows still ran scripts showed Windows Forms' "Unhandled exception" box).
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $Window.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    # (2026-12-21) Stopped with a time limit, as the overlay's (Stop-PantheonOverlay): Stop() waits for ever on a thread
    # that does not answer (a pop-out stuck outside its message loop held a soak run until it was ended). A shell not
    # stopped in 5 s is left to end with the process, not disposed (that waits too), and the log says so.
    $stopped = $false   # no shell (nothing to stop) or one already ended counts as stopped; read in try, as before (StrictMode)
    try { $stopped = (-not $Window.Shell) -or [bool]$Window.Handle.IsCompleted } catch { }
    if (-not $stopped) { try { $stopped = $Window.Shell.BeginStop($null, $null).AsyncWaitHandle.WaitOne(5000) } catch { } }
    if ($Window.Box['ThreadErrors']) { Write-Host ("Pantheon's window: {0} error(s) on its thread were caught, the last: {1}" -f $Window.Box['ThreadErrors'], $Window.Box['ThreadError']) }
    if (-not $stopped) { try { $Window.Box.Error = 'it did not stop in time' } catch { }; Write-Host 'Pantheon''s window: its thread did not stop in time; it ends with Pantheon.'; return }
    try { $Window.Shell.Dispose(); $Window.Runspace.Dispose() } catch { }
}

Export-ModuleMember -Function Test-PantheonWindowSeen, Get-PantheonPageRescue, Get-PantheonWindowFiles, Get-PantheonWebViewRuntime, Get-PantheonWindowPlan, Get-PantheonCloseAction, ConvertTo-PantheonWindowPlace,
    Get-PantheonWindowPlace, Save-PantheonWindowPlace, Test-PantheonOutsideLink, Start-PantheonWindow, Stop-PantheonWindow
