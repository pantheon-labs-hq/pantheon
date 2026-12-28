# Pantheon "Connect account" by login (Heimdall's gate). Windows PowerShell 5.1.
#
# What it is: an optional way to fill in the Warframe account id S4 needs, for people who would rather log
# in than copy a cookie by hand. It opens the user's own installed Chromium browser (Chrome, Edge, Brave,
# Vivaldi, Opera or Chromium — ranked best-first for this task) in a throwaway profile pointed only at
# warframe.com. Firefox/Safari can't be used (no DevTools cookie protocol). The user logs in there
# themselves; Pantheon then reads the
# `user-info` cookie from that one isolated session, keeps only the 24-character account id, closes the
# browser and deletes the throwaway profile.
#
# Hard lines this keeps:
# - It never touches the user's normal browser profile; it makes its own empty one under Pantheon's data.
# - The user types their warframe.com password into warframe.com's own page. Pantheon never sees, captures
#   or stores the password or any keystroke.
# - Pantheon reads the cookie once, takes only the account id, and never stores or logs the cookie value or
#   any session token. The throwaway profile (and its warframe.com login) is deleted afterwards.
# - Only the account id leaves this module, to the caller, which stores it exactly like a pasted id.
# - It kills only the browser process Pantheon started (by PID), never other browsers.
# - It ships no browser: it launches the browser already installed, so it keeps Pantheon to readable
#   scripts and no new program (constraint C4).
#
# Reads: the DevTools cookie list from the browser Pantheon launched on 127.0.0.1:<port>, or, for tests,
#        PANTHEON_CONNECT_COOKIES (a JSON file of `[ { name, value, domain } ]`) so the flow is exercised
#        without a real browser. Writes: only the throwaway profile under <DataRoot>\connect-browser while
#        a session is open; nothing else. Sends nothing anywhere.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # Get-PantheonNowMsA, New-PantheonSerializer
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Profile.psm1') -Force   # Test-PantheonAccountId, platforms
Import-Module (Join-Path $PSScriptRoot 'Pantheon.BrowserFiles.psm1')   # Get-PantheonBrowserCacheFlag

$script:ConnectUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:ConnectUrl = 'https://www.warframe.com/user'
$script:ConnectCookieName = 'user-info'

# Only Chromium-based browsers can be driven here: this reads cookies over the Chrome DevTools Protocol
# (--remote-debugging-port + Storage.getCookies), which Firefox and Safari do not speak. The catalog is
# ordered best-first for THIS task (a throwaway-profile login that must launch clean, expose CDP reliably
# and let warframe.com's Google reCAPTCHA log in): rank 1 is preferred, and Pantheon uses the lowest-ranked
# (best) one the PC has. All share the same Chromium launch flags.
$script:BrowserCatalog = @(
    [pscustomobject]@{ name = 'Google Chrome'; rank = 1; why = 'Reference Chromium: CDP is first-class and warframe.com''s Google reCAPTCHA logs in most smoothly.'; exes = @(
        (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
        (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')) },
    [pscustomobject]@{ name = 'Microsoft Edge'; rank = 2; why = 'Same engine as Chrome and always on Windows, so it is the reliable default; a touch more first-run noise.'; exes = @(
        (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
        (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')) },
    [pscustomobject]@{ name = 'Chromium'; rank = 3; why = 'The bare engine: clean CDP, no extra onboarding, but uncommon and build quality varies.'; exes = @(
        (Join-Path $env:LOCALAPPDATA 'Chromium\Application\chrome.exe'),
        (Join-Path $env:ProgramFiles 'Chromium\Application\chrome.exe')) },
    [pscustomobject]@{ name = 'Brave'; rank = 4; why = 'Chromium with CDP, but Shields and its own first-run can get in the way of the login page.'; exes = @(
        (Join-Path $env:ProgramFiles 'BraveSoftware\Brave-Browser\Application\brave.exe'),
        (Join-Path ${env:ProgramFiles(x86)} 'BraveSoftware\Brave-Browser\Application\brave.exe'),
        (Join-Path $env:LOCALAPPDATA 'BraveSoftware\Brave-Browser\Application\brave.exe')) },
    [pscustomobject]@{ name = 'Vivaldi'; rank = 5; why = 'Chromium with CDP, but a heavier UI and slower, more customised startup.'; exes = @(
        (Join-Path $env:LOCALAPPDATA 'Vivaldi\Application\vivaldi.exe'),
        (Join-Path $env:ProgramFiles 'Vivaldi\Application\vivaldi.exe')) },
    [pscustomobject]@{ name = 'Opera'; rank = 6; why = 'Chromium underneath, but opinionated onboarding, built-in VPN/ads and a launcher stub make the throwaway launch least predictable.'; exes = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Opera\opera.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs\Opera GX\opera.exe')) }
)

function Get-PantheonBrowserNames { return @($script:BrowserCatalog | ForEach-Object { $_.name }) }

function Select-PantheonBrowserByName {
    # The highest-ranked (best for this task) catalog entry among a set of browser names; $null if none match.
    param([string[]]$Names)
    $set = @($Names)
    foreach ($b in $script:BrowserCatalog) { if ($set -contains $b.name) { return $b } }
    return $null
}

# (2026-12-21) Flags every browser Pantheon starts on a profile of its own carries: a new profile otherwise fetches the
# browser's default and pre-installed extensions (Docs Offline, Drive, the PC's Acrobat or anti-virus add-ons) and left
# their downloads in %TEMP% as Cr24 .tmp files when the browser was closed (22 GB found on one PC, mostly test runs).
# Pantheon's browsers need none of them. (2026-12-25) And each keeps its own page cache small.
function Get-PantheonBrowserQuietFlags {
    return @('--disable-extensions', '--disable-default-apps', '--disable-component-update', '--disable-component-extensions-with-background-pages', (Get-PantheonBrowserCacheFlag))
}

function Find-PantheonBrowser {
    # The best installed Chromium browser for this task, or $null. Lowest rank wins.
    foreach ($b in $script:BrowserCatalog) {
        foreach ($p in $b.exes) { if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) { return [pscustomobject]@{ name = $b.name; exe = $p; rank = $b.rank; why = $b.why } } }
    }
    return $null
}

function Get-PantheonFreePort {
    $listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
    try { $listener.Start(); return [int]($listener.LocalEndpoint.Port) } finally { $listener.Stop() }
}

function Get-PantheonConnectDir { param($Settings) return (Join-Path $Settings.DataRoot 'connect-browser') }

function Test-PantheonLikelyAccountId {
    # A 24-hex id whose first 4 bytes are a plausible account-creation time (2012..next year) is far more
    # likely a real account ObjectId than a matchmaking/session id.
    param([string]$Id)
    if (-not (Test-PantheonAccountId -Id $Id)) { return $false }
    try { $ts = [Convert]::ToInt64($Id.Substring(0, 8), 16) } catch { return $false }
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    return ($ts -ge 1325376000 -and $ts -le ($now + 31536000))
}

function ConvertFrom-PantheonUserInfoCookie {
    # Pulls the account id out of the user-info cookie. Returns @{ best; candidates }. Never stores the
    # cookie. Prefers an id-looking field when the value is JSON; otherwise a plausible account ObjectId.
    param([string]$Value)
    $out = [pscustomobject]@{ best = $null; candidates = @() }
    if (-not $Value) { return $out }
    $decoded = $Value
    for ($i = 0; $i -lt 3; $i++) { $next = [Uri]::UnescapeDataString($decoded); if ($next -eq $decoded) { break }; $decoded = $next }

    # Strong path: the value is JSON with an id-ish field.
    try {
        $serializer = New-PantheonSerializer
        $obj = $serializer.DeserializeObject($decoded)
        if ($obj -is [System.Collections.IDictionary]) {
            foreach ($k in @('id', 'userId', 'user_id', 'accountId', 'account_id', 'Id', 'AccountId')) {
                if ($obj.ContainsKey($k)) {
                    $v = $obj[$k]
                    if ($v -is [System.Collections.IDictionary] -and $v.ContainsKey('$oid')) { $v = $v['$oid'] }
                    $s = ([string]$v).ToLowerInvariant()
                    if (Test-PantheonLikelyAccountId -Id $s) { $out.best = $s }
                }
                if ($out.best) { break }
            }
        }
    } catch { }

    # All plausible account ObjectIds in the value (deduped), as candidates / fallback.
    $cands = New-Object System.Collections.Specialized.OrderedDictionary
    foreach ($m in [regex]::Matches($decoded, '(?i)[0-9a-f]{24}')) {
        $id = $m.Value.ToLowerInvariant()
        if ((Test-PantheonLikelyAccountId -Id $id) -and -not $cands.Contains($id)) { [void]$cands.Add($id, $true) }
    }
    $out.candidates = @($cands.Keys)
    if (-not $out.best -and $out.candidates.Count -ge 1) { $out.best = $out.candidates[0] }
    return $out
}

function Get-PantheonConnectCookies {
    # Returns the browser's cookies as @( @{ name; value; domain } ). Test override: PANTHEON_CONNECT_COOKIES
    # is a JSON file read instead of talking to a browser. Never logs cookie values.
    param([int]$Port)
    if ($env:PANTHEON_CONNECT_COOKIES) {
        $raw = [IO.File]::ReadAllText($env:PANTHEON_CONNECT_COOKIES, $script:ConnectUtf8)
        return @((New-PantheonSerializer).DeserializeObject($raw))
    }
    $ver = Invoke-WebRequest -Uri ("http://127.0.0.1:$Port/json/version") -UseBasicParsing -TimeoutSec 5
    $wsUrl = ((New-PantheonSerializer).DeserializeObject($ver.Content))['webSocketDebuggerUrl']
    if (-not $wsUrl) { throw 'the browser gave no debugging address' }
    $result = Invoke-PantheonCdp -WebSocketUrl $wsUrl -Method 'Storage.getCookies'
    if ($result -and ($result -is [System.Collections.IDictionary]) -and $result.ContainsKey('cookies')) { return @($result['cookies']) }
    return @()
}

function Invoke-PantheonCdp {
    # One DevTools command over a WebSocket. Returns the command's result object. Short-lived, with a timeout.
    param([string]$WebSocketUrl, [string]$Method, [int]$TimeoutSec = 8)
    $ws = New-Object System.Net.WebSockets.ClientWebSocket
    $ct = [System.Threading.CancellationToken]::None
    try {
        # [void]: GetResult() hands back a VoidTaskResult, which would otherwise join the function's output and
        # turn the answer into an array (s57: the cookies then read as none, "not signed in").
        [void]$ws.ConnectAsync([Uri]$WebSocketUrl, $ct).GetAwaiter().GetResult()
        $cmd = '{"id":1,"method":"' + $Method + '"}'
        $send = New-Object System.ArraySegment[byte] (, ($script:ConnectUtf8.GetBytes($cmd)))
        [void]$ws.SendAsync($send, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, $ct).GetAwaiter().GetResult()
        $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSec)
        $buffer = New-Object 'System.ArraySegment[byte]' (, (New-Object byte[] 65536))
        while ([DateTime]::UtcNow -lt $deadline) {
            $sb = New-Object System.Text.StringBuilder
            do {
                $recvTask = $ws.ReceiveAsync($buffer, $ct)
                if (-not $recvTask.Wait([int]([Math]::Max(1, ($deadline - [DateTime]::UtcNow).TotalMilliseconds)))) { throw 'the browser did not answer in time' }
                $res = $recvTask.Result
                [void]$sb.Append($script:ConnectUtf8.GetString($buffer.Array, 0, $res.Count))
            } while (-not $res.EndOfMessage)
            $msg = (New-PantheonSerializer).DeserializeObject($sb.ToString())
            if ($msg -is [System.Collections.IDictionary] -and $msg.ContainsKey('id') -and [int]$msg['id'] -eq 1) {
                if ($msg.ContainsKey('result')) { return $msg['result'] }
                return $null
            }
        }
        throw 'the browser did not answer in time'
    } finally {
        try { $ws.Dispose() } catch { }
    }
}

function Remove-PantheonConnectProfile {
    # Deletes the throwaway profile, retrying briefly while the browser releases its files.
    param([string]$Dir)
    if (-not $Dir -or -not (Test-Path -LiteralPath $Dir)) { return }
    for ($i = 0; $i -lt 10; $i++) {
        try { Remove-Item -LiteralPath $Dir -Recurse -Force -ErrorAction Stop; return } catch { Start-Sleep -Milliseconds 200 }
    }
}

function Clear-PantheonConnectLeftover {
    # (2026-12-27) At Pantheon's start, when no login can be open: a throwaway profile that an earlier run left behind
    # (the PC or Pantheon ended during a sign-in) goes now, not at the next sign-in. One try: if its browser is still
    # open, the next start or sign-in deletes it. Returns whether nothing is left.
    param($Settings)
    $dir = Get-PantheonConnectDir -Settings $Settings
    if (Test-Path -LiteralPath $dir) { try { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction Stop } catch { } }
    return (-not (Test-Path -LiteralPath $dir))
}

function Stop-PantheonConnectBrowser {
    # Stops only the browser process Pantheon started.
    param($Connect)
    if ($Connect -and $Connect.pid) {
        try { $p = Get-Process -Id $Connect.pid -ErrorAction Stop; if (-not $p.HasExited) { $p.CloseMainWindow() | Out-Null; Start-Sleep -Milliseconds 300; if (-not $p.HasExited) { $p.Kill() } } } catch { }
    }
}

function Start-PantheonConnect {
    # Opens the throwaway browser at warframe.com. Returns @{ ok; browser; problem }. Stores the session on
    # $State.Connect. One at a time.
    param($Settings, $State)
    if ($State.Connect) { Stop-PantheonConnectBrowser -Connect $State.Connect; Remove-PantheonConnectProfile -Dir $State.Connect.dir; $State.Connect = $null }
    if ($env:PANTHEON_CONNECT_COOKIES) {
        # Test path only: no browser is launched; the cookies come from the override file on /finish.
        $dir = Get-PantheonConnectDir -Settings $Settings
        Remove-PantheonConnectProfile -Dir $dir
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $State.Connect = [pscustomobject]@{ pid = $null; port = 0; dir = $dir; startedAt = (Get-PantheonNowMsA); browser = 'test (no window)' }
        return [pscustomobject]@{ ok = $true; browser = 'test (no window)'; problem = '' }
    }
    $browser = Find-PantheonBrowser
    if (-not $browser) { return [pscustomobject]@{ ok = $false; browser = $null; problem = ('No supported browser was found (' + ((Get-PantheonBrowserNames) -join ', ') + '). Paste your account id instead. Firefox cannot be used for this.') } }
    $dir = Get-PantheonConnectDir -Settings $Settings
    Remove-PantheonConnectProfile -Dir $dir
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    $port = Get-PantheonFreePort
    $browserArgs = @(Get-PantheonBrowserQuietFlags) + @(   # (helper review H7) not $args, PowerShell's own automatic variable
        "--user-data-dir=`"$dir`"",   # (2026-12-27) quoted: a Windows user name may hold a space
        "--remote-debugging-port=$port",
        '--remote-allow-origins=http://127.0.0.1',
        '--no-first-run', '--no-default-browser-check', '--no-service-autorun', '--disable-sync',
        "--app=$($script:ConnectUrl)"
    )
    try { $proc = Start-Process -FilePath $browser.exe -ArgumentList $browserArgs -PassThru -ErrorAction Stop }
    catch { Remove-PantheonConnectProfile -Dir $dir; return [pscustomobject]@{ ok = $false; browser = $browser.name; problem = ('The browser would not start: ' + $_.Exception.Message) } }
    $State.Connect = [pscustomobject]@{ pid = $proc.Id; port = $port; dir = $dir; startedAt = (Get-PantheonNowMsA); browser = $browser.name }
    return [pscustomobject]@{ ok = $true; browser = $browser.name; problem = '' }
}

function Complete-PantheonConnect {
    # Reads the cookie from the open session, keeps only the account id, closes the browser and deletes the
    # profile. Returns @{ ok; accountId; candidates; problem }. Never returns or stores the cookie value.
    param($Settings, $State)
    $connect = $State.Connect
    if (-not $connect) { return [pscustomobject]@{ ok = $false; accountId = $null; candidates = @(); problem = 'No login is open. Start one first.' } }
    $accountId = $null
    $candidates = @()
    $problem = ''
    try {
        $cookies = @(Get-PantheonConnectCookies -Port $connect.port)
        $hit = $null
        foreach ($c in $cookies) {
            if ($c -is [System.Collections.IDictionary] -and $c.ContainsKey('name') -and ([string]$c['name'] -eq $script:ConnectCookieName)) {
                $dom = $(if ($c.ContainsKey('domain')) { [string]$c['domain'] } else { '' })
                if (-not $dom -or $dom -match '(^|\.)warframe\.com$') { $hit = $c; break }
            }
        }
        if (-not $hit) { $problem = 'You do not seem to be signed in to warframe.com yet. Sign in, then try again.' }
        else {
            $found = ConvertFrom-PantheonUserInfoCookie -Value ([string]$hit['value'])
            $accountId = $found.best
            $candidates = @($found.candidates)
            if (-not $accountId) { $problem = 'Signed in, but no account id was found in the page. Copy it by hand instead.' }
        }
    } catch {
        $problem = 'Could not read the login: ' + $_.Exception.Message
    } finally {
        Stop-PantheonConnectBrowser -Connect $connect
        Remove-PantheonConnectProfile -Dir $connect.dir
        $State.Connect = $null
    }
    return [pscustomobject]@{ ok = [bool]$accountId; accountId = $accountId; candidates = $candidates; problem = $problem }
}

function Stop-PantheonConnect {
    # Cancels an open login: closes the browser and deletes the profile. Reads nothing.
    param($Settings, $State)
    if ($State.Connect) { Stop-PantheonConnectBrowser -Connect $State.Connect; Remove-PantheonConnectProfile -Dir $State.Connect.dir; $State.Connect = $null }
    return [pscustomobject]@{ ok = $true }
}

Export-ModuleMember -Function Get-PantheonBrowserQuietFlags, Start-PantheonConnect, Complete-PantheonConnect, Stop-PantheonConnect, Clear-PantheonConnectLeftover, ConvertFrom-PantheonUserInfoCookie, Find-PantheonBrowser, Select-PantheonBrowserByName, Get-PantheonBrowserNames, Test-PantheonLikelyAccountId
