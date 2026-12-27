# Pantheon news browser (Huginn): reads the Warframe forum's three RSS feeds through the player's own installed
# Chromium browser. Since 2026-12-02 the forum answers plain requests with Cloudflare's "Just a moment..." check,
# which only a real browser can pass. This is opt-in ("Read the forum through your browser" in Settings).
#
# What it does: starts the browser "Connect account" would use (Find-PantheonBrowser), with its own lasting profile
# at <DataRoot>\news-browser. The window sits off the screen: a normal window with a taskbar button, not a hidden
# process, and not headless. The browser opens the first feed and waits until the forum lets it in. It then reads
# every feed with an in-page fetch from that tab, so the browser's own cookie and fingerprint are used.
# Then it closes only the process it started. The profile is kept, and with it Cloudflare's cf_clearance cookie
# (DE set it to last a year).
#
# When the forum asks the player to confirm they are human (Cloudflare's checkbox), the helper takes pictures of
# that tab, about two a second. They are kept in memory only, never written to disk, and the Cephalon panel shows
# them. It waits up to 3 minutes. Each click the player makes on the picture is passed on once to the same spot in
# the tab (Input.dispatchMouseEvent: move, press, release). Pantheon never clicks by itself: a click is sent only
# right after the player's own click in the panel. The panel can also bring the window on screen ("Show the forum
# window"). If nobody clicks, it gives up and the feeds back off as before.
#
# Reads:  the DevTools protocol of the browser it started, on 127.0.0.1:<port>.
# Sends:  one page load of the first feed, then one in-page fetch per feed, at least 2 s apart (plus
#         Cloudflare's own check traffic). Nothing about the player.
# Writes: only the browser's profile folder.
# Tests:  PANTHEON_NEWS_BROWSER_FAKE = a folder; no browser starts. mode.txt holds open (the default: let in at
#         once), check (the forum asks; a click queued by the panel lets it in) or closed (never lets in). Each
#         feed's answer is the file the caller names (fixture), <fixture>.status an HTTP status instead.
#         PANTHEON_NEWS_CHECK_WAIT_MS = how long to wait for a click (default 180000).
#
# Invoke-PantheonBrowserPageRead (2026-12-18, used by Pantheon.Overframe.psm1): the same off-screen browser, with
# its own profile named by the caller and sound muted, opens ONE page the player named, waits for the caller's
# "ready" script, and runs the caller's read script there once. If the site checks the browser, the window comes on
# screen and the player answers the check there (or by clicking the panel's picture, as above); Pantheon never
# answers it. It reads nothing else, follows no link, and closes only the process it started.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # New-PantheonSerializer
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Connect.psm1') -Force   # Find-PantheonBrowser (the browser catalog)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.BrowserFiles.psm1')   # Clear-PantheonBrowserExtras, Limit-PantheonBrowserCache

$script:NbUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:NbAutoMs = 10000          # how long a trusted profile gets to pass by itself before the player is asked
$script:NbFeedGapMs = 2000        # between two feed fetches
$script:NbClickFreshMs = 5000     # a click older than this (the panel's picture was stale) is dropped
$script:NbHiddenAt = -32000       # where the window sits while out of sight

function Get-PantheonNewsBrowserNow { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

function New-PantheonNewsCheck {
    # The state the helper's pages share with a running read: none, starting, needed (the forum asks), passed,
    # gaveup, cancelled, failed. frame is the latest picture (base64 JPEG, memory only); clicks holds the player's
    # clicks as fractions of the picture; show and cancel are the panel's two buttons.
    return [hashtable]::Synchronized(@{
        state = 'none'; since = 0; until = 0; frame = ''; frameAt = 0; shown = $false; show = $false; cancel = $false
        clicks = [System.Collections.Queue]::Synchronized((New-Object System.Collections.Queue)); clicked = 0; problem = ''
    })
}

function Add-PantheonNewsCheckClick {
    # The panel's click, as fractions (0..1) of the picture. Taken only while the forum is asking. Returns $true if queued.
    param($Check, [double]$Fx, [double]$Fy)
    if (-not $Check -or $Check.state -ne 'needed') { return $false }
    if ($Fx -lt 0 -or $Fx -gt 1 -or $Fy -lt 0 -or $Fy -gt 1) { return $false }
    if ($Check.clicks.Count -ge 5) { return $false }
    $Check.clicks.Enqueue(@{ fx = $Fx; fy = $Fy; at = (Get-PantheonNewsBrowserNow) })
    return $true
}

function Get-PantheonNewsBrowserDir { param($Settings) return (Join-Path $Settings.DataRoot 'news-browser') }

function Test-PantheonNewsBrowserAvailable {
    if ($env:PANTHEON_NEWS_BROWSER_FAKE) { return $true }
    return ($null -ne (Find-PantheonBrowser))
}

function Invoke-PantheonNewsCdp {
    # One DevTools command with parameters over a WebSocket. Returns the result (a dictionary) or throws.
    param([string]$WebSocketUrl, [string]$Method, $Params = @{}, [int]$TimeoutSec = 10)
    $ws = New-Object System.Net.WebSockets.ClientWebSocket
    $ct = [System.Threading.CancellationToken]::None
    try {
        $connect = $ws.ConnectAsync([Uri]$WebSocketUrl, $ct)
        if (-not $connect.Wait(5000)) { throw 'the browser did not answer in time' }
        $cmd = [ordered]@{ id = 1; method = $Method; params = $Params } | ConvertTo-Json -Depth 8 -Compress
        $send = New-Object System.ArraySegment[byte] (, ($script:NbUtf8.GetBytes($cmd)))
        [void]$ws.SendAsync($send, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult()
        $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSec)
        $buffer = New-Object 'System.ArraySegment[byte]' (, (New-Object byte[] 262144))
        $serializer = New-PantheonSerializer
        while ([DateTime]::UtcNow -lt $deadline) {
            $bytes = New-Object System.IO.MemoryStream
            do {
                $recvTask = $ws.ReceiveAsync($buffer, $ct)
                if (-not $recvTask.Wait([int]([Math]::Max(1, ($deadline - [DateTime]::UtcNow).TotalMilliseconds)))) { throw 'the browser did not answer in time' }
                $res = $recvTask.Result
                $bytes.Write($buffer.Array, 0, $res.Count)
                if ($bytes.Length -gt 32MB) { throw 'the browser''s answer was unexpectedly large' }
            } while (-not $res.EndOfMessage)
            $msg = $serializer.DeserializeObject($script:NbUtf8.GetString($bytes.ToArray()))
            if ($msg -is [System.Collections.IDictionary] -and $msg.ContainsKey('id') -and [int]$msg['id'] -eq 1) {
                if ($msg.ContainsKey('error')) { throw ($Method + ' failed: ' + [string]$msg['error']['message']) }
                if ($msg.ContainsKey('result')) { return $msg['result'] }
                return $null
            }
        }
        throw 'the browser did not answer in time'
    } finally {
        try { $ws.Dispose() } catch { }
    }
}

function Get-PantheonNewsPageValue {
    # Runs a script in the tab and returns its value (a string, as the scripts here all return).
    param([string]$PageWs, [string]$Expression, [switch]$Await, [int]$TimeoutSec = 10)
    $r = Invoke-PantheonNewsCdp -WebSocketUrl $PageWs -Method 'Runtime.evaluate' -Params @{ expression = $Expression; returnByValue = $true; awaitPromise = [bool]$Await } -TimeoutSec $TimeoutSec
    if ($r -and $r.ContainsKey('exceptionDetails')) { throw 'the page script failed' }
    if ($r -and $r.ContainsKey('result') -and $r['result'].ContainsKey('value')) { return [string]$r['result']['value'] }
    return ''
}

function Test-PantheonNewsPagePassed {
    # The forum let the tab in: the title left "Just a moment..." and the page is the RSS feed.
    param([string]$PageWs)
    try {
        $raw = Get-PantheonNewsPageValue -PageWs $PageWs -Expression "JSON.stringify({t: document.title, ct: document.contentType, root: document.documentElement ? document.documentElement.nodeName : ''})" -TimeoutSec 5
        $p = (New-PantheonSerializer).DeserializeObject($raw)
        return ([string]$p['t'] -notmatch 'Just a moment' -and ([string]$p['root'] -eq 'rss' -or [string]$p['ct'] -match 'xml'))
    } catch { return $false }
}

function Set-PantheonNewsWindow {
    # hidden: off the screen (a normal window, its taskbar button stays); shown: on screen and in front.
    param([string]$BrowserWs, [string]$PageWs, [int]$WindowId, [ValidateSet('hidden', 'shown')][string]$Place)
    try {
        Invoke-PantheonNewsCdp -WebSocketUrl $BrowserWs -Method 'Browser.setWindowBounds' -Params @{ windowId = $WindowId; bounds = @{ windowState = 'normal' } } | Out-Null
        if ($Place -eq 'hidden') {
            Invoke-PantheonNewsCdp -WebSocketUrl $BrowserWs -Method 'Browser.setWindowBounds' -Params @{ windowId = $WindowId; bounds = @{ left = $script:NbHiddenAt; top = $script:NbHiddenAt; width = 900; height = 700 } } | Out-Null
        } else {
            Invoke-PantheonNewsCdp -WebSocketUrl $BrowserWs -Method 'Browser.setWindowBounds' -Params @{ windowId = $WindowId; bounds = @{ left = 120; top = 80; width = 900; height = 700 } } | Out-Null
            Invoke-PantheonNewsCdp -WebSocketUrl $PageWs -Method 'Page.bringToFront' | Out-Null
        }
    } catch { }
}

function Send-PantheonNewsClick {
    # Passes on one click of the player's at a spot in the tab (CSS pixels): move, press, release.
    param([string]$PageWs, [double]$X, [double]$Y)
    foreach ($type in @('mouseMoved', 'mousePressed', 'mouseReleased')) {
        $p = @{ type = $type; x = $X; y = $Y }
        if ($type -ne 'mouseMoved') { $p.button = 'left'; $p.clickCount = 1 }
        Invoke-PantheonNewsCdp -WebSocketUrl $PageWs -Method 'Input.dispatchMouseEvent' -Params $p -TimeoutSec 5 | Out-Null
        Start-Sleep -Milliseconds $(if ($type -eq 'mouseMoved') { 120 } else { 60 })
    }
}

function Wait-PantheonNewsCheck {
    # The forum is asking: pictures for the panel, the player's clicks passed on, until it lets the tab in, the
    # player cancels or the wait runs out. Returns passed, gaveup or cancelled. $Look / $Click / $Passed / $Show
    # are the browser's (or the test's) actions, so the same loop runs in tests.
    param($Check, [scriptblock]$Look, [scriptblock]$Click, [scriptblock]$Passed, [scriptblock]$Show, [long]$WaitMs)
    $now = Get-PantheonNewsBrowserNow
    $Check.state = 'needed'; $Check.since = $now; $Check.until = $now + $WaitMs; $Check.cancel = $false; $Check.show = $false
    while ($true) {
        if ($Check.cancel) { return 'cancelled' }
        if ($Check.show -and -not $Check.shown) { $Check.show = $false; $Check.shown = $true; & $Show }
        while ($Check.clicks.Count -gt 0) {
            $c = $Check.clicks.Dequeue()
            if ((Get-PantheonNewsBrowserNow) - [long]$c.at -le $script:NbClickFreshMs) { & $Click ([double]$c.fx) ([double]$c.fy); $Check.clicked = [int]$Check.clicked + 1 }
        }
        if (& $Passed) { return 'passed' }
        if ((Get-PantheonNewsBrowserNow) -ge [long]$Check.until) { return 'gaveup' }
        try { $pic = & $Look; if ($pic) { $Check.frame = $pic; $Check.frameAt = Get-PantheonNewsBrowserNow } } catch { }
        Start-Sleep -Milliseconds 450
    }
}

function Get-PantheonNewsCheckWait {
    if ($env:PANTHEON_NEWS_CHECK_WAIT_MS -match '^\d+$') { return [long]$env:PANTHEON_NEWS_CHECK_WAIT_MS }
    return [long]180000
}

function Invoke-PantheonNewsBrowserFake {
    # The test stand-in: the same states and the same loop, no browser.
    param($Feeds, $Check)
    $dir = $env:PANTHEON_NEWS_BROWSER_FAKE
    $modeFile = Join-Path $dir 'mode.txt'
    $mode = $(if (Test-Path -LiteralPath $modeFile) { ([IO.File]::ReadAllText($modeFile)).Trim() } else { 'open' })
    $out = [ordered]@{ ok = $false; asked = $false; outcome = ''; problem = ''; browser = 'test (no browser)'; answers = @{} }
    if ($mode -ne 'open') {
        $out.asked = $true
        $state = @{ clicked = $false }
        $outcome = Wait-PantheonNewsCheck -Check $Check -WaitMs (Get-PantheonNewsCheckWait) `
            -Look { 'AAAA' } -Click { param($fx, $fy) $state.clicked = $true } -Passed { $mode -eq 'check' -and $state.clicked } -Show { }
        $out.outcome = $outcome
        if ($outcome -ne 'passed') { $Check.state = $outcome; $Check.frame = ''; $out.problem = (Get-PantheonNewsCheckProblem -Outcome $outcome); return [pscustomobject]$out }
    }
    $Check.state = 'passed'; $Check.frame = ''
    foreach ($f in @($Feeds)) {
        $file = Join-Path $dir ([string]$f.fixture)
        $a = [pscustomobject]@{ status = 404; text = ''; etag = ''; lastModified = ''; problem = 'not found' }
        if (Test-Path -LiteralPath ($file + '.status')) { $a.status = [int]([IO.File]::ReadAllText($file + '.status').Trim()); $a.problem = 'refused' }
        elseif (Test-Path -LiteralPath $file -PathType Leaf) { $a.status = 200; $a.text = [IO.File]::ReadAllText($file, $script:NbUtf8); $a.problem = '' }
        $out.answers[[string]$f.url] = $a
    }
    $out.ok = $true
    return [pscustomobject]$out
}

function Get-PantheonNewsCheckProblem {
    param([string]$Outcome)
    switch ($Outcome) {
        'gaveup' { return 'The forum asked to confirm you are human, and nobody did in time' }
        'cancelled' { return 'The forum asked to confirm you are human; you chose Not now' }
        default { return 'The forum''s check did not finish' }
    }
}

function Invoke-PantheonNewsBrowserRead {
    # Reads the forum feeds in one browser start. Feeds = @( @{ url; fixture } ), the first one is opened as the
    # page. Check = New-PantheonNewsCheck (shared with the helper's pages). Returns @{ ok; asked; outcome; problem;
    # browser; answers = @{ url = @{ status; text; etag; lastModified; problem } } }.
    param($Settings, $Feeds, $Check = $null)
    if (-not $Check) { $Check = New-PantheonNewsCheck }
    # (A check is made new for each run, so a click can only be one the player made while this run's forum asked.)
    $Check.state = 'starting'; $Check.frame = ''; $Check.shown = $false; $Check.clicked = 0; $Check.problem = ''
    if ($env:PANTHEON_NEWS_BROWSER_FAKE) { return (Invoke-PantheonNewsBrowserFake -Feeds $Feeds -Check $Check) }
    $out = [ordered]@{ ok = $false; asked = $false; outcome = ''; problem = ''; browser = ''; answers = @{} }
    $feedList = @($Feeds)
    if (-not $feedList.Count) { $Check.state = 'none'; $out.ok = $true; return [pscustomobject]$out }
    # (helper review H7) The first address goes on the browser's command line: no space or quote (see the page read below).
    if ([string]$feedList[0].url -notmatch '^https://[a-z0-9.-]+/[^\s"]*$') { $Check.state = 'failed'; $out.problem = 'Not a web address'; return [pscustomobject]$out }
    $browser = Find-PantheonBrowser
    if (-not $browser) { $Check.state = 'failed'; $out.problem = 'No supported browser was found'; return [pscustomobject]$out }
    $out.browser = $browser.name
    $dir = Get-PantheonNewsBrowserDir -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
    try { $listener.Start(); $port = [int]$listener.LocalEndpoint.Port } finally { $listener.Stop() }
    try { [void](Clear-PantheonBrowserExtras -Folder $dir); [void](Limit-PantheonBrowserCache -ProfileFolder (Join-Path $dir 'Default')); [void](Limit-PantheonBrowserReports -Folder $dir) } catch { }   # (2026-12-25) its profile kept small
    # Off the screen from the start; the occlusion flags keep an off-screen window drawing, so the pictures and
    # Cloudflare's script run as in a window on screen.
    $procArgs = @(Get-PantheonBrowserQuietFlags) + @("--user-data-dir=`"$dir`"", "--remote-debugging-port=$port", '--remote-allow-origins=http://127.0.0.1',
        '--no-first-run', '--no-default-browser-check', '--no-service-autorun', '--disable-sync',
        '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion',
        '--window-size=900,700', "--window-position=$($script:NbHiddenAt),$($script:NbHiddenAt)", [string]$feedList[0].url)
    $proc = $null
    try {
        try { $proc = Start-Process -FilePath $browser.exe -ArgumentList $procArgs -PassThru -ErrorAction Stop }
        catch { $Check.state = 'failed'; $out.problem = 'The browser would not start: ' + $_.Exception.Message; return [pscustomobject]$out }
        $serializer = New-PantheonSerializer
        $page = $null
        for ($i = 0; $i -lt 50 -and -not $page; $i++) {
            Start-Sleep -Milliseconds 300
            try {
                $list = $serializer.DeserializeObject((Invoke-WebRequest -Uri "http://127.0.0.1:$port/json/list" -UseBasicParsing -TimeoutSec 2).Content)
                foreach ($t in @($list)) { if ($t['type'] -eq 'page' -and -not $page) { $page = $t } }
            } catch { }
        }
        if (-not $page) { $Check.state = 'failed'; $out.problem = 'The browser''s DevTools did not answer'; return [pscustomobject]$out }
        $pageWs = [string]$page['webSocketDebuggerUrl']
        $browserWs = [string]($serializer.DeserializeObject((Invoke-WebRequest -Uri "http://127.0.0.1:$port/json/version" -UseBasicParsing -TimeoutSec 5).Content))['webSocketDebuggerUrl']
        $windowId = [int](Invoke-PantheonNewsCdp -WebSocketUrl $browserWs -Method 'Browser.getWindowForTarget' -Params @{ targetId = [string]$page['id'] })['windowId']
        Set-PantheonNewsWindow -BrowserWs $browserWs -PageWs $pageWs -WindowId $windowId -Place hidden

        # A trusted profile is let in within seconds, with nobody asked.
        $passed = $false
        $deadline = (Get-PantheonNewsBrowserNow) + $script:NbAutoMs
        while (-not $passed -and (Get-PantheonNewsBrowserNow) -lt $deadline) { Start-Sleep -Milliseconds 800; $passed = Test-PantheonNewsPagePassed -PageWs $pageWs }
        if (-not $passed) {
            $out.asked = $true
            $size = @{ w = 900; h = 700 }
            $outcome = Wait-PantheonNewsCheck -Check $Check -WaitMs (Get-PantheonNewsCheckWait) `
                -Look {
                    $vp = Get-PantheonNewsPageValue -PageWs $pageWs -Expression 'innerWidth + "x" + innerHeight' -TimeoutSec 3
                    if ($vp -match '^(\d+)x(\d+)$') { $size.w = [int]$Matches[1]; $size.h = [int]$Matches[2] }
                    $shot = Invoke-PantheonNewsCdp -WebSocketUrl $pageWs -Method 'Page.captureScreenshot' -Params @{ format = 'jpeg'; quality = 60 } -TimeoutSec 4
                    if ($shot -and $shot.ContainsKey('data')) { [string]$shot['data'] } else { '' }
                } `
                -Click { param($fx, $fy) Send-PantheonNewsClick -PageWs $pageWs -X ([Math]::Round($fx * $size.w, 1)) -Y ([Math]::Round($fy * $size.h, 1)) } `
                -Passed { Test-PantheonNewsPagePassed -PageWs $pageWs } `
                -Show { Set-PantheonNewsWindow -BrowserWs $browserWs -PageWs $pageWs -WindowId $windowId -Place shown }
            $out.outcome = $outcome
            $Check.frame = ''
            if ($outcome -ne 'passed') { $Check.state = $outcome; $out.problem = Get-PantheonNewsCheckProblem -Outcome $outcome; return [pscustomobject]$out }
            if ($Check.shown) { Set-PantheonNewsWindow -BrowserWs $browserWs -PageWs $pageWs -WindowId $windowId -Place hidden }
        }
        $Check.state = 'passed'

        # Every feed is fetched from the tab, the first one too: the page itself is Chrome's XML viewer, whose
        # document is not the feed as served (2026-12-14, first live run: 'not an RSS feed').
        $first = $true
        foreach ($f in $feedList) {
            $url = [string]$f.url
            $a = [pscustomobject]@{ status = 0; text = ''; etag = ''; lastModified = ''; problem = '' }
            try {
                if (-not $first) { Start-Sleep -Milliseconds $script:NbFeedGapMs }
                $js = "fetch(" + (ConvertTo-Json $url -Compress) + ", {credentials: 'include'}).then(async r => JSON.stringify({s: r.status, t: await r.text()}))"
                $got = $serializer.DeserializeObject((Get-PantheonNewsPageValue -PageWs $pageWs -Expression $js -Await -TimeoutSec 45))
                $a.status = [int]$got['s']; $a.text = [string]$got['t']
                if ($a.status -ne 200) { $a.problem = 'HTTP ' + $a.status }
            } catch { $a.problem = [string]$_.Exception.Message }
            $out.answers[$url] = $a
            $first = $false
        }
        $out.ok = $true
        return [pscustomobject]$out
    } catch {
        $Check.state = 'failed'; $Check.frame = ''
        $out.problem = 'Reading the forum through the browser failed: ' + $_.Exception.Message
        return [pscustomobject]$out
    } finally {
        $Check.frame = ''
        if ($proc) { try { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction Stop } } catch { } }
    }
}

function Invoke-PantheonBrowserPageRead {
    # (2026-12-18) One page the player asked for, read in the same kind of browser: started off the screen with its own
    # lasting profile <DataRoot>\<ProfileName>, pointed at Url only. Ready is a script that answers 'ready' (the page is
    # there), 'check' (the site is checking the browser), 'other' (a page, but not the one wanted) or 'wait'. When the
    # site checks and does not let the browser in within a few seconds, the window comes on screen at once (the player
    # asked for this page and is waiting) and the panel gets pictures and clicks as for the forum; it waits until the
    # page loads, the player says Not now, or the wait runs out. Then Extract (a script returning a string) runs once in
    # the page. Only the process started here is closed. Returns @{ ok; asked; outcome; problem; browser; text }.
    param($Settings, [string]$Url, [string]$ProfileName, [string]$Ready, [string]$Extract, $Check = $null, [int]$LoadSec = 25)
    if (-not $Check) { $Check = New-PantheonNewsCheck }
    $Check.state = 'starting'; $Check.frame = ''; $Check.shown = $false; $Check.clicked = 0; $Check.problem = ''
    $out = [ordered]@{ ok = $false; asked = $false; outcome = ''; problem = ''; browser = ''; text = '' }
    # (helper review H7) Start-Process joins the arguments with spaces and quotes none: an address with a space or a
    # quote could add a switch of its own to the browser's command line. Every caller passes an address rebuilt from
    # fixed parts; this module holds on its own as well.
    if ($Url -notmatch '^https://[a-z0-9.-]+/[^\s"]*$') { $Check.state = 'failed'; $out.problem = 'Not a web address'; return [pscustomobject]$out }
    if ($ProfileName -notmatch '^[a-z][a-z-]{2,30}$') { $Check.state = 'failed'; $out.problem = 'Bad profile name'; return [pscustomobject]$out }
    $browser = Find-PantheonBrowser
    if (-not $browser) { $Check.state = 'failed'; $out.problem = 'No supported browser was found (Chrome, Edge, Chromium, Brave, Vivaldi or Opera)'; return [pscustomobject]$out }
    $out.browser = $browser.name
    $dir = Join-Path $Settings.DataRoot $ProfileName
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
    try { $listener.Start(); $port = [int]$listener.LocalEndpoint.Port } finally { $listener.Stop() }
    try { [void](Clear-PantheonBrowserExtras -Folder $dir); [void](Limit-PantheonBrowserCache -ProfileFolder (Join-Path $dir 'Default')); [void](Limit-PantheonBrowserReports -Folder $dir) } catch { }
    $procArgs = @(Get-PantheonBrowserQuietFlags) + @("--user-data-dir=`"$dir`"", "--remote-debugging-port=$port", '--remote-allow-origins=http://127.0.0.1',
        '--no-first-run', '--no-default-browser-check', '--no-service-autorun', '--disable-sync',
        '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-features=CalculateNativeWinOcclusion',
        '--mute-audio', '--window-size=900,700', "--window-position=$($script:NbHiddenAt),$($script:NbHiddenAt)", $Url)
    $proc = $null
    try {
        try { $proc = Start-Process -FilePath $browser.exe -ArgumentList $procArgs -PassThru -ErrorAction Stop }
        catch { $Check.state = 'failed'; $out.problem = 'The browser would not start: ' + $_.Exception.Message; return [pscustomobject]$out }
        $serializer = New-PantheonSerializer
        $page = $null
        for ($i = 0; $i -lt 50 -and -not $page; $i++) {
            Start-Sleep -Milliseconds 300
            try {
                $list = $serializer.DeserializeObject((Invoke-WebRequest -Uri "http://127.0.0.1:$port/json/list" -UseBasicParsing -TimeoutSec 2).Content)
                foreach ($t in @($list)) { if ($t['type'] -eq 'page' -and -not $page) { $page = $t } }
            } catch { }
        }
        if (-not $page) { $Check.state = 'failed'; $out.problem = 'The browser''s DevTools did not answer'; return [pscustomobject]$out }
        $pageWs = [string]$page['webSocketDebuggerUrl']
        $browserWs = [string]($serializer.DeserializeObject((Invoke-WebRequest -Uri "http://127.0.0.1:$port/json/version" -UseBasicParsing -TimeoutSec 5).Content))['webSocketDebuggerUrl']
        $windowId = [int](Invoke-PantheonNewsCdp -WebSocketUrl $browserWs -Method 'Browser.getWindowForTarget' -Params @{ targetId = [string]$page['id'] })['windowId']
        Set-PantheonNewsWindow -BrowserWs $browserWs -PageWs $pageWs -WindowId $windowId -Place hidden
        $look = { try { Get-PantheonNewsPageValue -PageWs $pageWs -Expression $Ready -TimeoutSec 5 } catch { 'wait' } }
        # The page loads, or the site checks the browser (a trusted profile is often let in within seconds).
        $state = 'wait'; $checkSince = 0; $others = 0
        $deadline = (Get-PantheonNewsBrowserNow) + $LoadSec * 1000
        while ((Get-PantheonNewsBrowserNow) -lt $deadline) {
            Start-Sleep -Milliseconds 700
            $state = [string](& $look)
            if ($state -eq 'ready') { break }
            if ($state -eq 'other') { $others++; if ($others -ge 3) { break } ; continue }
            $others = 0
            if ($state -eq 'check') {
                if (-not $checkSince) { $checkSince = Get-PantheonNewsBrowserNow }
                if ((Get-PantheonNewsBrowserNow) - $checkSince -ge $script:NbAutoMs) { break }
            }
        }
        if ($state -eq 'check' -or $state -eq 'wait') {
            # The site is checking (or never finished loading): the player finishes it in the window, now on screen.
            $out.asked = $true
            $size = @{ w = 900; h = 700 }
            Set-PantheonNewsWindow -BrowserWs $browserWs -PageWs $pageWs -WindowId $windowId -Place shown
            $outcome = Wait-PantheonNewsCheck -Check $Check -WaitMs (Get-PantheonNewsCheckWait) `
                -Look {
                    $vp = Get-PantheonNewsPageValue -PageWs $pageWs -Expression 'innerWidth + "x" + innerHeight' -TimeoutSec 3
                    if ($vp -match '^(\d+)x(\d+)$') { $size.w = [int]$Matches[1]; $size.h = [int]$Matches[2] }
                    $shot = Invoke-PantheonNewsCdp -WebSocketUrl $pageWs -Method 'Page.captureScreenshot' -Params @{ format = 'jpeg'; quality = 60 } -TimeoutSec 4
                    if ($shot -and $shot.ContainsKey('data')) { [string]$shot['data'] } else { '' }
                } `
                -Click { param($fx, $fy) Send-PantheonNewsClick -PageWs $pageWs -X ([Math]::Round($fx * $size.w, 1)) -Y ([Math]::Round($fy * $size.h, 1)) } `
                -Passed { $s = [string](& $look); $s -eq 'ready' -or $s -eq 'other' } `
                -Show { }
            $Check.shown = $true
            $out.outcome = $outcome
            $Check.frame = ''
            if ($outcome -ne 'passed') { $Check.state = $outcome; $out.problem = Get-PantheonNewsCheckProblem -Outcome $outcome; return [pscustomobject]$out }
            Set-PantheonNewsWindow -BrowserWs $browserWs -PageWs $pageWs -WindowId $windowId -Place hidden
            # (after the check the site loads the page itself; give it a moment to finish)
            for ($i = 0; $i -lt 20; $i++) { if ([string](& $look) -eq 'ready') { break }; Start-Sleep -Milliseconds 500 }
        }
        $Check.state = 'passed'
        Start-Sleep -Milliseconds 400
        $out.text = Get-PantheonNewsPageValue -PageWs $pageWs -Expression $Extract -TimeoutSec 15
        $out.ok = $true
        return [pscustomobject]$out
    } catch {
        $Check.state = 'failed'; $Check.frame = ''
        $out.problem = 'Reading the page through the browser failed: ' + $_.Exception.Message
        return [pscustomobject]$out
    } finally {
        $Check.frame = ''
        if ($proc) { try { if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction Stop } } catch { } }
    }
}

Export-ModuleMember -Function New-PantheonNewsCheck, Add-PantheonNewsCheckClick, Test-PantheonNewsBrowserAvailable, Invoke-PantheonNewsBrowserRead,
    Wait-PantheonNewsCheck, Get-PantheonNewsBrowserDir, Invoke-PantheonBrowserPageRead, Get-PantheonNewsCheckWait, Get-PantheonNewsCheckProblem
