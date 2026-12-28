# Pantheon site browser (2026-12-19, asked: "all the main functions of a browser, but locked down to certain websites...
# just a home page, tabs, forward/backward, home button, pre-defined bookmarks, and ability to select/copy/paste page
# content and URLs"; then "editable list, keep logins"). Windows PowerShell 5.1.
#
# A window of its own on WebView2 (the same two Microsoft files as Pantheon's own window, Pantheon.Window.psm1), run on
# its own thread like that window. Its top bar has tabs, Back, Forward, Reload, Home, a read-only address box and Copy.
# The home page is a local page made from the player's site list (the list's sites are its bookmarks).
#
# The lock: a page opens in the window only on a listed site's host or one of its subdomains, over https (a listed
# address with a path allows its whole host; "www." is left off a listed host, so www.warframe.com allows
# warframe.com and its subdomains). An http address of a listed host is opened as https. Any other web address is
# handed to the player's normal browser (Start-Process, only for an http or https address); anything else is refused.
# Pop-ups to listed sites become tabs, others go to the normal browser. Pictures, scripts and other parts a page loads
# are not checked by the lock: only the page itself (they are by the ad blocking, below). Third-party sign-in pages (Google, Steam, Discord) are not on the list, so
# they open in the normal browser.
#
# Ads and trackers (2026-12-19): blocked in both views (see "Ads and trackers" below): sends a plain GET of each filter
# list's address (easylist.to, ublockorigin.github.io, pgl.yoyo.org) at most once a day, writes the lists under
# <data>\site-browser\filters; refuses to block a listed site's own host, and never blocks everything.
#
# Signing in (2026-12-19, "allow while signing in"): when a page of a listed site sends its tab to a known sign-in
# page (Steam, Google or Discord; a fixed list, $script:SbSignInHosts, not the player's), that tab may visit those
# sign-in hosts until it comes back to a listed site, or for 5 minutes at most. A sign-in pop-up opened by a listed
# site becomes a tab that keeps its link to the page that opened it (so the site hears the sign-in finished), and is
# closed when the sign-in page closes itself. After the 5 minutes a tab still on a sign-in page goes Home.
# Hardening (2026-12-19 security self-review, pantheon-notes\design\site-browser-review.md): a link goes to the normal
# browser only when the player started that navigation (or it is a redirect within 15 s of one), at most once every
# 2 s and 6 times a minute, and only a public web address, rebuilt and checked; otherwise a note offers it on a click.
# Pop-ups nobody clicked are refused. Every permission request (camera, location, notifications...) is refused and
# not kept; links to other programs (steam:, mailto:...) are cancelled; host objects and web messages are off; an
# entry that would cover a whole shared domain (co.uk, github.io) is refused; a crashed page is reloaded once.
# Two views (2026-12-19, "the web page inside of pantheon, but also a button that pops it out"): Iris's own window on
# Pantheon's desktop holds the pages (web views of Pantheon's window, Pantheon.Window.psm1), and "Pop out" moves them to
# the window above; both run the same handlers ($script:SiteViewCore) on the same profile, one of them at a time.
# Sends:   nothing of Pantheon's; the window's pages are the sites' own (and each site's /favicon.ico on the home page).
# Reads:   nothing of the pages: Pantheon never reads, scrapes or records what a page shows.
# Writes:  <PANTHEON_HOME>\site-browser\profile (WebView2's own profile: cookies, so sign-ins last) and
#          <PANTHEON_HOME>\site-browser\home\home.html (the home page). No history list, bookmarks, sync or downloads
#          (a download is cancelled, with a short note in the window). <config>\site-browser.json: where Iris opens
#          (inside Pantheon or a window of its own).
# Tests:   PANTHEON_SITE_BROWSER_DRY=1 (or PANTHEON_NO_BROWSER=1): the open, pop-out and bring-back routes count the
#          ask and open nothing (and with NoBrowser there is no Pantheon window, so no Iris view either).
#          PANTHEON_WINDOW_DRY_LINKS=1: the window hands no link to the normal browser.

Set-StrictMode -Version 2.0
# (Not -Force: a forced import here would take the window module away from whoever loaded it before, the helper or a test.)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Window.psm1')   # Get-PantheonWindowFiles, Get-PantheonWebViewRuntime
Import-Module (Join-Path $PSScriptRoot 'Pantheon.BrowserFiles.psm1')   # what keeps its profile small
# (2026-12-23, site-browser safe read; not -Force, as above) Read-PantheonFileSteady, Write-PantheonJsonFile,
# Move-PantheonFileIntoPlace for site-browser.json
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')

$script:SbUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:SbMax = 30
$script:SbHomeHost = 'home.pantheon.example'
$script:SbHomeUrl = 'https://home.pantheon.example/home.html'
# Top-level names that are never a public site.
$script:SbReserved = @('localhost', 'local', 'test', 'invalid', 'example', 'internal', 'intranet', 'lan', 'home', 'corp', 'private', 'onion', 'arpa')
# The owner's list, in his order (2026-12-19).
$script:SbDefaults = @(
    @('Warframe', 'https://www.warframe.com/'),
    @('Warframe forums', 'https://forums.warframe.com/'),
    @('WARFRAME Wiki', 'https://wiki.warframe.com/'),
    @('warframe.market', 'https://warframe.market/'),
    @('SteamDB: Warframe', 'https://steamdb.info/app/230410/'),
    @('Warframestat Hub', 'https://hub.warframestat.us/'),
    @('wf.xuerian.net', 'https://wf.xuerian.net/'),
    @('Overframe', 'https://overframe.gg/')
)

# The sign-in pages a listed site may send a tab through, exact hosts (never their subdomains), https only. Fixed.
$script:SbSignInHosts = @(
    'steamcommunity.com', 'login.steampowered.com', 'store.steampowered.com',   # Steam OpenID and its sign-in page
    'accounts.google.com', 'accounts.youtube.com',                              # Google OAuth (it passes through youtube's)
    'discord.com', 'discordapp.com'                                             # Discord OAuth (oauth2/authorize, login)
)
$script:SbSignInMs = 300000   # 5 minutes

function Get-PantheonSiteSignInHosts { return @($script:SbSignInHosts) }

function Test-PantheonSiteSignInHost {
    # True for an https address whose host is exactly one of the known sign-in hosts.
    param([string]$Uri)
    $h = Get-PantheonSiteHost -Address $Uri
    return ([bool]$h -and $script:SbSignInHosts -contains $h)
}

function Test-PantheonSiteSignInExpired {
    # A tab's sign-in that has run its 5 minutes (or none at all).
    param($SignIn, [long]$NowMs)
    return (-not $SignIn -or $NowMs -ge [long]$SignIn.until)
}

function Get-PantheonSiteSignInStep {
    # What the window does with a page address in a tab, sign-ins included. From: the last address this tab was let
    # go to (the page the click or redirect came from). SignIn: the tab's sign-in (@{ since; until; host }) or $null.
    # Returns @{ action (allow, upgrade, signin, outside, block); url; signIn (the tab's sign-in after this step);
    # ended ('' , returned, timeout); started (a sign-in began here) }.
    param([string]$Uri, [string]$From, $Sites, $SignIn, [long]$NowMs)
    $ended = ''
    if ($SignIn -and (Test-PantheonSiteSignInExpired -SignIn $SignIn -NowMs $NowMs)) { $SignIn = $null; $ended = 'timeout' }
    $d = Get-PantheonSiteNavigation -Uri $Uri -Sites $Sites
    $out = [ordered]@{ action = $d.action; url = $d.url; signIn = $SignIn; ended = $ended; started = $false }
    $isSignIn = Test-PantheonSiteSignInHost -Uri $Uri
    if ($d.action -eq 'allow' -or $d.action -eq 'upgrade') {
        # Back on a listed site (not the home page or a blank page): the sign-in is over.
        if ($out.signIn -and -not $isSignIn -and (Test-PantheonSiteAllowed -Uri $d.url -Sites $Sites)) { $out.signIn = $null; $out.ended = 'returned' }
        return $out
    }
    if ($d.action -ne 'outside' -or -not $isSignIn) { return $out }
    if ($out.signIn) { $out.action = 'signin'; return $out }
    if (Test-PantheonSiteAllowed -Uri $From -Sites $Sites) {
        $out.action = 'signin'; $out.started = $true
        $out.signIn = @{ since = $NowMs; until = $NowMs + $script:SbSignInMs; host = (Get-PantheonSiteHost -Address $From) }
    }
    return $out
}

# Domains under which anyone can have a site: a list entry that would allow all of one is refused.
$script:SbSharedSuffixes = @('github.io', 'gitlab.io', 'netlify.app', 'vercel.app', 'pages.dev', 'workers.dev', 'web.app', 'firebaseapp.com',
    'appspot.com', 'herokuapp.com', 'azurewebsites.net', 'cloudfront.net', 'blogspot.com', 'wordpress.com', 'neocities.org', 'glitch.me')
$script:SbSecondLevel = @('co', 'com', 'net', 'org', 'gov', 'edu', 'ac', 'ne', 'or', 'go')
$script:SbHandOffGapMs = 2000      # at most one link to the normal browser every 2 s
$script:SbHandOffPerMinute = 6     # and 6 a minute
$script:SbRedirectGraceMs = 15000  # a redirect counts as the player's within 15 s of a navigation they started
$script:SbWindowFloorMs = 300      # (bug hunt 7) Pantheon's own window: one link every 0.3 s at most (a key held down)

function Test-PantheonSiteSharedSuffix {
    # True for a host under which anyone can have a site (co.uk, com.au, github.io...): allowing it allows them all.
    param([string]$HostName)
    $h = ([string]$HostName).ToLowerInvariant().TrimEnd('.')
    if ($script:SbSharedSuffixes -contains $h) { return $true }
    $labels = $h -split '\.'
    return ($labels.Count -eq 2 -and $script:SbSecondLevel -contains $labels[0] -and $labels[1] -match '^[a-z]{2}$')
}

function Get-PantheonSiteHandOff {
    # The exact text Start-Process may be given for a link to the normal browser, or '' when it is not one: http or
    # https, a public DNS host (no IP, localhost, LAN or reserved name), the default port, no user name; rebuilt from
    # the parsed address, and refused with a quote, angle bracket, backtick, backslash, space or control character,
    # or over 2048 characters.
    param([string]$Uri)
    if (-not $Uri -or $Uri.Length -gt 2048 -or $Uri -match '["<>`\\\s\x00-\x1f\x7f]') { return '' }
    $u = Get-PantheonSiteUri -Address $Uri -AllowHttp
    if (-not $u) { return '' }
    $h = ([string]$u.IdnHost).ToLowerInvariant().TrimEnd('.')
    if (-not (Test-PantheonSiteHostName $h)) { return '' }
    $abs = [string]$u.AbsoluteUri
    if ($abs.Length -gt 2048 -or $abs -match '["<>`\\\s\x00-\x1f\x7f]' -or $abs -notmatch '^https?://[a-z0-9]') { return '' }
    return $abs
}

function Test-PantheonSiteHandOffAllowed {
    # Whether a link may go to the normal browser now: @{ ok; why (no-click, too-often) }. UserInitiated: the player
    # started this navigation; Redirected with UserNavAtMs: a redirect of one they started (within 15 s); PastMs: when
    # earlier links went out.
    param([bool]$UserInitiated, [bool]$Redirected, [long]$UserNavAtMs, $PastMs, [long]$NowMs)
    $byPlayer = $UserInitiated -or ($Redirected -and $UserNavAtMs -gt 0 -and ($NowMs - $UserNavAtMs) -le $script:SbRedirectGraceMs)
    if (-not $byPlayer) { return @{ ok = $false; why = 'no-click' } }
    $recent = @(@($PastMs) | Where-Object { $null -ne $_ -and ($NowMs - [long]$_) -lt 60000 })
    if (@($recent | Where-Object { ($NowMs - [long]$_) -lt $script:SbHandOffGapMs }).Count -gt 0) { return @{ ok = $false; why = 'too-often' } }
    if ($recent.Count -ge $script:SbHandOffPerMinute) { return @{ ok = $false; why = 'too-often' } }
    return @{ ok = $true; why = '' }
}

function Get-PantheonWindowHandOff {
    # (helper review H2, 2026-12-19) Pantheon's own window: what a link may hand to the normal browser now, by the same
    # rules as the site browser's. @{ url ('' when none); why ('' | own | not-public | no-click | too-often); refused }.
    # own: Pantheon's own page or not a web address (nothing to hand over); refused: the address that was turned away.
    param([string]$Uri, [string]$Origin, [bool]$UserInitiated, [bool]$Redirected, $PastMs, [long]$NowMs)
    if (-not (Test-PantheonOutsideLink -Uri $Uri -Origin $Origin)) { return @{ url = ''; why = 'own'; refused = '' } }
    $clean = Get-PantheonSiteHandOff -Uri $Uri
    if (-not $clean) { return @{ url = ''; why = 'not-public'; refused = $Uri } }
    # (bug hunt 7) The click is the site browser's rule; its "one every 2 s, 6 a minute" is not: in Pantheon's own window
    # the page is Pantheon's and every link needs the player's click, and a 7th wiki link in a minute did nothing and said
    # nothing. Here only a floor against a key held down on a link: one every 0.3 s.
    $may = Test-PantheonSiteHandOffAllowed -UserInitiated $UserInitiated -Redirected $Redirected -UserNavAtMs 0 -PastMs @() -NowMs $NowMs
    if (-not $may.ok) { return @{ url = ''; why = $may.why; refused = $clean } }
    if (@(@($PastMs) | Where-Object { $null -ne $_ -and ($NowMs - [long]$_) -lt $script:SbWindowFloorMs }).Count) { return @{ url = ''; why = 'too-often'; refused = $clean } }
    return @{ url = $clean; why = ''; refused = '' }
}

function Get-PantheonSiteDefaults {
    return @(foreach ($d in $script:SbDefaults) { [ordered]@{ name = $d[0]; url = $d[1] } })
}

function Get-PantheonSiteHomeUrl { return $script:SbHomeUrl }

function Test-PantheonSiteHostName {
    # A public DNS name: letters, digits and dashes in dotted labels, a top-level name of letters (or xn--), not a
    # reserved one. An IP address or "localhost" is never one.
    param([string]$HostName)
    if (-not $HostName -or $HostName.Length -gt 253) { return $false }
    if ($HostName -cnotmatch '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})$') { return $false }
    # (2026-12-20) The test suite's made-up site only, and only while the suite runs (PANTHEON_TEST) with its off-screen
    # switch and port set (a .test name never resolves outside the test profile's own mapping); every other reserved
    # name stays refused, and normal use never sets these.
    if ($HostName -ceq $script:SbTestHost -and $env:PANTHEON_TEST -eq '1' -and (Get-PantheonSiteTestSwitch).port -gt 0) { return $true }
    $tld = ($HostName -split '\.')[-1]
    return ($script:SbReserved -notcontains $tld)
}

function Get-PantheonSiteUri {
    # The address as a checked https Uri with a public host, or $null.
    param([string]$Address, [switch]$AllowHttp)
    if (-not $Address -or $Address.Length -gt 4000) { return $null }
    $uri = $null
    if (-not [Uri]::TryCreate($Address, [UriKind]::Absolute, [ref]$uri)) { return $null }
    $schemes = $(if ($AllowHttp) { @('https', 'http') } else { @('https') })
    if ($schemes -notcontains $uri.Scheme) { return $null }
    if ($uri.UserInfo -or -not $uri.IsDefaultPort) { return $null }
    if ($uri.HostNameType -ne [UriHostNameType]::Dns) { return $null }
    return $uri
}

function Get-PantheonSiteHost {
    # The host of an address, lower case, in its ASCII form, without a trailing dot; '' when it is not a checked one.
    param([string]$Address, [switch]$AllowHttp)
    $uri = Get-PantheonSiteUri -Address $Address -AllowHttp:$AllowHttp
    if (-not $uri) { return '' }
    $h = ([string]$uri.IdnHost).ToLowerInvariant().TrimEnd('.')
    if (-not (Test-PantheonSiteHostName $h)) { return '' }
    return $h
}

function Get-PantheonSiteBase {
    # What a listed site allows: its host, "www." left off.
    param([string]$Url)
    $h = Get-PantheonSiteHost -Address $Url
    if ($h.StartsWith('www.') -and (Test-PantheonSiteHostName $h.Substring(4))) { return $h.Substring(4) }
    return $h
}

function Get-PantheonSiteUrlOf {
    # A list entry's address: an entry is a string, or an object or table with url.
    param($Entry)
    if ($null -eq $Entry) { return '' }
    if ($Entry -is [string]) { return $Entry }
    if ($Entry -is [System.Collections.IDictionary]) { if ($Entry.Contains('url')) { return [string]$Entry['url'] }; return '' }
    $p = $Entry.PSObject.Properties['url']
    if ($p) { return [string]$p.Value }
    return ''
}

function Test-PantheonSiteAllowed {
    # True when the address may open in the site browser: https, a public host, and that host a listed site's host
    # (www. left off) or a subdomain of it. Look-alikes (warframe.com.evil.test, evilwarframe.com) are not.
    param([string]$Uri, $Sites)
    $h = Get-PantheonSiteHost -Address $Uri
    if (-not $h) { return $false }
    foreach ($s in @($Sites)) {
        $base = Get-PantheonSiteBase -Url (Get-PantheonSiteUrlOf $s)
        if (-not $base) { continue }
        if ($h -eq $base -or $h.EndsWith('.' + $base)) { return $true }
    }
    return $false
}

function Get-PantheonSiteNavigation {
    # What the window does with a page address: allow, upgrade (an http address of a listed host: open it as https,
    # url says where), outside (another web address: the normal browser) or block (anything else).
    param([string]$Uri, $Sites)
    $u = [string]$Uri
    if ($u -eq 'about:blank') { return [ordered]@{ action = 'allow'; url = $u } }
    if ($u.StartsWith('https://' + $script:SbHomeHost + '/', [StringComparison]::OrdinalIgnoreCase)) { return [ordered]@{ action = 'allow'; url = $u } }
    if (Test-PantheonSiteAllowed -Uri $u -Sites $Sites) { return [ordered]@{ action = 'allow'; url = $u } }
    $plain = Get-PantheonSiteUri -Address $u -AllowHttp
    if ($plain -and $plain.Scheme -eq 'http') {
        $b = New-Object System.UriBuilder $plain
        $b.Scheme = 'https'; $b.Port = -1
        $secure = $b.Uri.AbsoluteUri
        if (Test-PantheonSiteAllowed -Uri $secure -Sites $Sites) { return [ordered]@{ action = 'upgrade'; url = $secure } }
    }
    if ($u -match '^https?://[A-Za-z0-9]') { return [ordered]@{ action = 'outside'; url = $u } }
    return [ordered]@{ action = 'block'; url = '' }
}

function ConvertTo-PantheonSiteUrl {
    # A typed address as it is kept: https://host/path?query (host in lower case, the #part left off), or '' when it
    # is not an https address of a public site.
    param($Value)
    if ($Value -isnot [string]) { return '' }
    $text = $Value.Trim()
    if ($text.Length -lt 12 -or $text.Length -gt 300 -or $text -match '\s') { return '' }
    if (-not $text.StartsWith('https://', [StringComparison]::OrdinalIgnoreCase)) { return '' }
    $uri = Get-PantheonSiteUri -Address $text
    if (-not $uri) { return '' }
    $h = Get-PantheonSiteHost -Address $text
    if (-not $h) { return '' }
    return 'https://' + $h + $uri.AbsolutePath + $uri.Query
}

function ConvertTo-PantheonSiteList {
    # The player's list checked: 1 to 30 entries, each { name, url } with an https address of a public site (no IP
    # address, no localhost), a name of 1 to 40 characters (the host when none is given), no address twice.
    # Returns @{ ok; list; error }.
    param($Value)
    $fail = { param([string]$Why) return @{ ok = $false; list = @(); error = $Why } }
    if ($null -eq $Value -or $Value -is [string]) { return (& $fail 'Send the list of sites') }
    $items = @($Value)
    if ($items.Count -lt 1) { return (& $fail 'Keep at least one site on the list') }
    if ($items.Count -gt $script:SbMax) { return (& $fail "Up to $($script:SbMax) sites") }
    $list = @(); $seen = @{}; $n = 0
    foreach ($item in $items) {
        $n++
        if ($null -eq $item -or $item -is [string] -or $item -is [ValueType]) { return (& $fail "Site ${n}: give a name and an address") }
        $url = ConvertTo-PantheonSiteUrl -Value $(if ($item -is [System.Collections.IDictionary]) { $item['url'] } elseif ($item.PSObject.Properties['url']) { $item.url } else { $null })
        if (-not $url) { return (& $fail "Site ${n}: use an https:// address of a public site (no IP address or localhost)") }
        $nameRaw = $(if ($item -is [System.Collections.IDictionary]) { $item['name'] } elseif ($item.PSObject.Properties['name']) { $item.name } else { $null })
        if ($null -ne $nameRaw -and $nameRaw -isnot [string]) { return (& $fail "Site ${n}: the name is text") }
        $name = $(if ($nameRaw) { $nameRaw.Trim() } else { '' })
        if (-not $name) { $name = Get-PantheonSiteHost -Address $url }
        if ($name.Length -gt 40 -or $name -match '[<>\x00-\x1f\x7f]') { return (& $fail "Site ${n}: a name is up to 40 characters, without < or >") }
        $base = Get-PantheonSiteBase -Url $url
        if (Test-PantheonSiteSharedSuffix -HostName $base) { return (& $fail "Site ${n}: that address would allow every site under $base; add the site's own address instead") }
        $key = $url.ToLowerInvariant()
        if ($seen.ContainsKey($key)) { return (& $fail "Site ${n}: that address is on the list already") }
        $seen[$key] = $true
        $list += [ordered]@{ name = $name; url = $url }
    }
    return @{ ok = $true; list = @($list); error = '' }
}

function ConvertTo-PantheonSiteHomeHtml {
    # The home page: the list's sites as tiles (name, favicon, address). Everything from the list is escaped.
    param($Sites)
    $enc = { param([string]$T) [System.Net.WebUtility]::HtmlEncode($T) }
    $tiles = foreach ($s in @($Sites)) {
        $url = Get-PantheonSiteUrlOf $s
        $h = Get-PantheonSiteHost -Address $url
        if (-not $h) { continue }
        $name = $(if ($s -is [System.Collections.IDictionary]) { [string]$s['name'] } elseif ($s -isnot [string] -and $s.PSObject.Properties['name']) { [string]$s.name } else { $h })
        $shown = ($url -replace '^https://', '').TrimEnd('/')
        '<a class="tile" href="' + (& $enc $url) + '"><img src="https://' + (& $enc $h) + '/favicon.ico" alt="" width="32" height="32" onerror="this.style.visibility=''hidden''">' +
            '<span class="name">' + (& $enc $name) + '</span><span class="url">' + (& $enc $shown) + '</span></a>'
    }
    return @"
<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Home</title>
<style>
body { margin: 0; padding: 32px; background: #0b1022; color: #f3ede0; font: 15px/1.4 'Segoe UI', sans-serif; }
h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; }
p { color: #a9b2cc; margin: 0 0 24px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 14px; }
.tile { display: grid; grid-template-columns: 32px 1fr; grid-template-rows: auto auto; column-gap: 12px; align-items: center; padding: 14px 16px;
  background: #141c36; border: 1px solid #2b3761; border-radius: 8px; color: inherit; text-decoration: none; }
.tile:hover, .tile:focus { border-color: #c9a24a; background: #1f2a4a; outline: none; }
.tile img { grid-row: 1 / span 2; }
.name { font-weight: 600; }
.url { color: #a9b2cc; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style></head><body>
<h1>Sites</h1>
<p>Links to other sites open in your normal browser. Change this list in Pantheon's Settings, under Data and sites.</p>
<div class="tiles">
$($tiles -join "`n")
</div>
</body></html>
"@
}

function Get-PantheonSiteBrowserDir { param($Settings) return (Join-Path $Settings.DataRoot 'site-browser') }

function Write-PantheonSiteHome {
    # Writes home.html for the window; returns its folder.
    param($Settings, $Sites)
    $dir = Join-Path (Get-PantheonSiteBrowserDir -Settings $Settings) 'home'
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [System.IO.File]::WriteAllText((Join-Path $dir 'home.html'), (ConvertTo-PantheonSiteHomeHtml -Sites $Sites), $script:SbUtf8)
    return $dir
}

# (2026-12-20) The test suite's off-screen switch, PANTHEON_TEST_OFFSCREEN=1, set only by tools\Test-Pantheon.ps1 and
# read once as a window starts. With it set, a window that shows site pages (the separate window here, and Pantheon's
# own window, Pantheon.Window.psm1) is made far off screen with no taskbar button and never takes the focus
# (helper\PantheonOffscreenForm.cs). While the suite runs (PANTHEON_TEST=1) with PANTHEON_TEST_SITE_PORT and
# PANTHEON_TEST_SITE_SPKI too, the made-up site iris-test.example.test is served by the suite on 127.0.0.1 at that
# port (a host rule inside the web view only, never the PC's own name lookups), and its self-signed certificate is
# accepted inside the test profile by its key's hash only (never the Windows certificate store).
# Unset (every normal start): nothing of this is read or made.
$script:SbTestHost = 'iris-test.example.test'

function Get-PantheonSiteTestSwitch {
    if ($env:PANTHEON_TEST_OFFSCREEN -ne '1') { return [ordered]@{ on = $false; host = ''; port = 0; spki = '' } }
    $port = 0
    # The made-up site only while the suite runs (PANTHEON_TEST), with a good port and its certificate key's hash.
    $spki = [string]$env:PANTHEON_TEST_SITE_SPKI
    if ($env:PANTHEON_TEST -ne '1' -or $spki -cnotmatch '^[A-Za-z0-9+/]{43}=$' -or -not [int]::TryParse([string]$env:PANTHEON_TEST_SITE_PORT, [ref]$port) -or $port -lt 1024 -or $port -gt 65535) { $port = 0; $spki = '' }
    return [ordered]@{ on = $true; host = $(if ($port) { $script:SbTestHost } else { '' }); port = $port; spki = $spki }
}

function Initialize-PantheonOffscreenFormType {
    # The off-screen switch's window kind, compiled once a process, only when the switch is on.
    if ('Pantheon.OffscreenForm' -as [type]) { return $true }
    try { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonOffscreenForm.cs'), $script:SbUtf8)) -ReferencedAssemblies System.Windows.Forms -Language CSharp -ErrorAction Stop -WarningAction SilentlyContinue } catch { }
    return [bool]('Pantheon.OffscreenForm' -as [type])
}

function Test-PantheonSiteBrowserDry {
    param($Settings)
    return ($env:PANTHEON_SITE_BROWSER_DRY -eq '1' -or [bool]$Settings.NoBrowser)
}

function Get-PantheonSiteBrowserPlan {
    # Whether the window can open here: @{ ok; why }.
    if (-not [Environment]::Is64BitProcess) { return @{ ok = $false; why = 'The site browser needs 64-bit Windows.' } }
    $files = Get-PantheonWindowFiles
    if (-not (Test-Path -LiteralPath $files.Core -PathType Leaf) -or -not (Test-Path -LiteralPath $files.Loader -PathType Leaf)) {
        return @{ ok = $false; why = 'Two files the site browser needs are missing from Pantheon''s helper\webview2 folder. Download Pantheon again to get them back.' }
    }
    if (-not (Get-PantheonWebViewRuntime)) { return @{ ok = $false; why = 'Microsoft''s WebView2 runtime is not on this PC. It comes with Microsoft Edge; installing or updating Edge brings it.' } }
    return @{ ok = $true; why = '' }
}

# (2026-12-19, the owner: "I want the web page to exist inside of pantheon, but also have a button that pops it out")
# The part both views of the site browser share: the lock, sign-ins, hand-offs to the normal browser, the refusals
# (downloads, permissions, pop-ups nobody clicked, other programs), crashed pages and the tab jobs. The pop-out window
# below and Iris's view inside Pantheon's own window (Pantheon.Window.psm1) each have this text written into their own
# thread's script (Join-PantheonSiteViewCore, before the thread starts), so both run the very same handlers. Each gives it the same names: $Box (its table: Sites, HomeHost,
# HomeFolder, OutsideDry, Outside, ClearData...), $seen (what the handlers keep: env, handoffs, offer, clear, gen),
# $views, $pending, $jobs, $homeUrl; and functions of its own: Show-SbNote, Get-SbCurrent, Update-SbBar, Add-SbTab,
# Close-SbTab, Set-SbTitle, Mount-SbView, Complete-SbView, Step-SbTab, Focus-SbAddress, Remove-SbPage.
$script:SiteViewCore = {
    # (Handlers run in the scope of the script that holds them, so what they share is kept in the lists and tables
    # above; a handler finds its tab by the object that raised the event.)
    function Find-SbView($Sender) {
        foreach ($v in $views) { if ([object]::ReferenceEquals($v.Web, $Sender) -or [object]::ReferenceEquals($v.Ctl, $Sender) -or [object]::ReferenceEquals($v.Page, $Sender)) { return $v } }
        return $null
    }
    function Get-SbNowMs { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    function Get-SbCoverFlags($Handle) {
        # (Iris check: CPU) What Windows says of this window (Pantheon.WindowCover, PantheonCover.cs): -1 when not known.
        $t = 'Pantheon.WindowCover' -as [type]
        if (-not $t) { return -1 }
        try { return [int]$t::Look($Handle) } catch { return -1 }
    }
    function Resume-SbView($V) {
        # (Iris check) A suspended tab is woken before it is told to go anywhere: a suspended page does not go on until
        # it is shown again (the address, title and shield stayed on the old page until a minimise and restore).
        try { if ($V -and $V.Web.IsSuspended) { $V.Web.Resume() } } catch { }
    }
    function Send-SbOutside([string]$Uri) {
        # Only a checked public web address goes to the normal browser (Get-PantheonSiteHandOff rebuilt it).
        if ($Uri -notmatch '^https?://[A-Za-z0-9]' -or $Uri -ne (Get-PantheonSiteHandOff -Uri $Uri)) { return }
        $seen.handoffs = @(@($seen.handoffs) + (Get-SbNowMs) | Select-Object -Last 10)
        $Box.Outside = $Uri
        $Box.OutsideCount = [int]$Box.OutsideCount + 1
        if (-not $Box.OutsideDry) { try { Start-Process $Uri } catch { } }
        $shown = $(try { ([Uri]$Uri).Host } catch { 'another site' })
        Show-SbNote ('Opened in your normal browser: ' + $shown + ' is not on the site list.')
    }
    function Request-SbHandOff([string]$Uri, [bool]$User, [bool]$Redirected, [long]$UserAt) {
        # A link to another site: out to the normal browser when the player asked for it (F1), else a note that
        # opens it on the player's own click.
        $clean = Get-PantheonSiteHandOff -Uri $Uri
        $shown = $(try { ([Uri]$Uri).Host } catch { 'another address' })
        if (-not $clean) { Show-SbNote ('Not opened: ' + $shown + ' is not a public web address.'); return }
        $ok = Test-PantheonSiteHandOffAllowed -UserInitiated $User -Redirected $Redirected -UserNavAtMs $UserAt -PastMs $seen.handoffs -NowMs (Get-SbNowMs)
        if ($ok.ok) { Send-SbOutside $clean; return }
        Show-SbNote ('The page tried to open ' + $shown + ' (not on the site list). Click here to open it in your normal browser.')
        $seen.offer = $clean
    }
    function Show-SbSignInNote($Step, [string]$Uri) {
        if ($Step.started) { Show-SbNote ('Signing in through ' + $(try { ([Uri]$Uri).Host } catch { 'a sign-in page' }) + ': allowed in this tab until you are back on ' + [string]$Step.signIn.host + ', for 5 minutes at most.') }
        elseif ($Step.ended -eq 'returned') { Show-SbNote 'Signed in: back on the site list.' }
        elseif ($Step.ended -eq 'timeout') { Show-SbNote 'The sign-in took longer than 5 minutes: start it again from the site.' }
    }
    function Invoke-SbKey([int]$Key, [bool]$Ctrl, [bool]$Shift) {
        # Ctrl+T, Ctrl+W, Ctrl+Tab (Shift back), Ctrl+L. Ctrl+S (save the page) is refused. True when handled.
        if (-not $Ctrl) { return $false }
        switch ($Key) {
            0x54 { [void]$jobs.Add(@{ kind = 'new'; url = '' }); return $true }
            0x57 { [void]$jobs.Add(@{ kind = 'close' }); return $true }
            0x09 { [void]$jobs.Add(@{ kind = 'cycle'; back = $Shift }); return $true }
            0x4C { [void]$jobs.Add(@{ kind = 'address' }); return $true }
            0x53 { return $true }
        }
        return $false
    }

    $onStarting = {
        param($s, $e)
        $uri = [string]$e.Uri
        $v = Find-SbView $s
        if (-not $v) { $d = Get-PantheonSiteNavigation -Uri $uri -Sites $Box.Sites; if ($d.action -ne 'allow') { $e.Cancel = $true }; return }
        # The tab's sign-in (if any) is carried from page to page: started from a listed site, over when it is back.
        $d = Get-PantheonSiteSignInStep -Uri $uri -From ([string]$v.LastNav) -Sites $Box.Sites -SignIn $v.SignIn -NowMs (Get-SbNowMs)
        $v.SignIn = $d.signIn
        if ($e.IsUserInitiated) { $v.UserAt = Get-SbNowMs }
        # (Iris check, 2026-12-19) A note such as "Address copied." does not stay when the player goes on: a link they
        # clicked, or Home.
        if ($d.action -eq 'allow' -and ($e.IsUserInitiated -or $uri.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase))) { Clear-SbNote }
        Show-SbSignInNote $d $uri
        if ($d.action -eq 'allow') {
            if ($v.Ad) { $v.Ad.BeginPage($uri) }   # (ad blocking) the shield counts this page afresh
            Add-SbTrail $v $uri ([bool]$e.IsRedirected)   # (Iris check) the tab's own Back/Forward trail
        }
        if ($d.action -eq 'allow' -or $d.action -eq 'signin') { $v.LastNav = $uri; return }
        if ($d.action -eq 'outside' -and $v.Ad -and $v.Ad.CheckNavigation($d.url, 4096)) {
            # (ad blocking) A page or a redirect on its way to an ad or tracker host: stopped, never handed to the normal browser.
            $e.Cancel = $true
            Show-SbNote ('Blocked: ' + $(try { ([Uri]$d.url).Host } catch { 'that address' }) + ' is an ad or tracker address.')
            return
        }
        $e.Cancel = $true
        if ($d.action -eq 'upgrade') { [void]$jobs.Add(@{ kind = 'go'; web = $s; url = $d.url }) }
        elseif ($d.action -eq 'outside') { Request-SbHandOff $d.url ([bool]$e.IsUserInitiated) ([bool]$e.IsRedirected) ([long]$v.UserAt) }
    }
    $onNewWindow = {
        param($s, $e)
        $e.Handled = $true
        $uri = [string]$e.Uri
        $v = Find-SbView $s
        if ($v -and $v.Ad) {
            # (ad blocking) A pop-up to an ad or tracker address, or opened by a frame of one: refused.
            $fromFrame = ''; try { $fromFrame = [string]$e.OriginalSourceFrameInfo.Source } catch { }
            if ($v.Ad.CheckNavigation($uri, 2048) -or ($fromFrame -match '^https?://' -and $v.Ad.CheckNavigation($fromFrame, 32))) { Show-SbNote 'An ad''s pop-up was blocked.'; return }
        }
        if (-not $e.IsUserInitiated) {
            # A pop-up nobody clicked (F2): refused; one to another site is offered on the note.
            $shown = $(try { ([Uri]$uri).Host } catch { 'a page' })
            $clean = Get-PantheonSiteHandOff -Uri $uri
            if ($clean -and -not (Test-PantheonSiteAllowed -Uri $uri -Sites $Box.Sites)) { Show-SbNote ('A pop-up to ' + $shown + ' was blocked. Click here to open it in your normal browser.'); $seen.offer = $clean }
            else { Show-SbNote ('A pop-up was blocked (' + $shown + ').') }
            return
        }
        $d = Get-PantheonSiteSignInStep -Uri $uri -From ([string]$s.Source) -Sites $Box.Sites -SignIn $(if ($v) { $v.SignIn } else { $null }) -NowMs (Get-SbNowMs)
        if ($d.action -eq 'signin') {
            # A sign-in pop-up: a tab of ours given to the page as its pop-up (the site keeps its link to it), the
            # answer held until the tab's web view is made.
            [void]$jobs.Add(@{ kind = 'popup'; url = $uri; popup = @{ args = $e; deferral = $e.GetDeferral(); signIn = $d.signIn; from = [string]$s.Source } })
            Show-SbSignInNote $d $uri
        }
        elseif ($d.action -eq 'allow' -or $d.action -eq 'upgrade') { [void]$jobs.Add(@{ kind = 'new'; url = $d.url }) }
        elseif ($d.action -eq 'outside') { Request-SbHandOff $d.url $true $false 0 }
    }
    $onTitle = {
        param($s, $e)
        $v = Find-SbView $s
        if (-not $v) { return }
        $t = [string]$s.DocumentTitle
        if (-not $t -or ([string]$s.Source).StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { $t = 'Home' }
        Set-SbTitle $v $t
    }
    $onCloseAsked = {
        param($s, $e)
        # A page closing itself (a sign-in pop-up when it is done): only a tab opened as a pop-up is closed.
        $v = Find-SbView $s
        if ($v -and $v.Popup) { [void]$jobs.Add(@{ kind = 'close'; view = $v }) }
    }
    $onPermission = {
        param($s, $e)
        # Every permission a page asks for (camera, microphone, location, notifications, clipboard read...) is
        # refused and not kept (F3). Copy and paste by keys and the menu need none.
        $e.State = [Microsoft.Web.WebView2.Core.CoreWebView2PermissionState]::Deny
        try { $e.SavesInProfile = $false } catch { }
        try { $e.Handled = $true } catch { }
        Show-SbNote ('The page asked for ' + [string]$e.PermissionKind + '; the site browser does not give it.')
    }
    $onExternal = {
        param($s, $e)
        # Links that would start another program (steam:, mailto:, discord:...), from the page or a frame (F4).
        $e.Cancel = $true
        Show-SbNote 'Links that open other programs are off in the site browser.'
    }
    $onCrash = {
        param($s, $e)
        # (F9) A page's process ended: that tab is loaded again, once; the browser's own process: say so.
        $kind = [string]$e.ProcessFailedKind
        if ($kind -eq 'BrowserProcessExited') { Show-SbNote 'The site browser stopped working: close it and open it again.'; return }
        if ($kind -notmatch '^RenderProcess') { return }
        $v = Find-SbView $s
        if (-not $v) { return }
        if (-not $v.Reloaded) { $v.Reloaded = $true; [void]$jobs.Add(@{ kind = 'reload'; view = $v }); Show-SbNote 'The page stopped working and is loaded again.' }
        else { Show-SbNote 'The page stopped working again. Press Reload to try once more.' }
    }
    $onChanged = { param($s, $e) $v = Get-SbCurrent; if ($v -and [object]::ReferenceEquals($v.Web, $s)) { Update-SbBar } }
    $onFrame = {
        param($s, $e)
        # (ad blocking) An ad or tracker frame (iframe) is stopped before it loads, not only its requests.
        try { $v = Find-SbView $s; if ($v -and $v.Ad -and $v.Ad.CheckNavigation([string]$e.Uri, 32)) { $e.Cancel = $true } } catch { }
    }
    $onDownload = {
        param($s, $e)
        $e.Cancel = $true; $e.Handled = $true
        Show-SbNote 'Downloads are off in the site browser. Open the page in your normal browser to download.'
    }
    $onMenu = {
        param($s, $e)
        # The page's own right-click menu, less saving to disk (no downloads here).
        try {
            $items = $e.MenuItems
            for ($i = $items.Count - 1; $i -ge 0; $i--) { if (@('saveAs', 'saveImageAs', 'saveLinkAs', 'saveMediaAs', 'saveFrameAs') -contains [string]$items[$i].Name) { $items.RemoveAt($i) } }
        } catch { }
    }
    $onKey = {
        param($s, $e)
        $kind = [string]$e.KeyEventKind
        if ($kind -ne 'KeyDown' -and $kind -ne 'SystemKeyDown') { return }
        $mods = [System.Windows.Forms.Control]::ModifierKeys
        $ctrl = ($mods -band [System.Windows.Forms.Keys]::Control) -ne 0
        $shift = ($mods -band [System.Windows.Forms.Keys]::Shift) -ne 0
        if (Invoke-SbKey ([int]$e.VirtualKey) $ctrl $shift) { $e.Handled = $true }
    }

    function Initialize-SbView($Pending, $Ctl) {
        # One tab's web view, locked down the same way in both views (Mount-SbView places it, Complete-SbView shows it).
        $page = $Pending.Page
        Mount-SbView $Pending $Ctl
        $w = $Ctl.CoreWebView2
        $w.Settings.AreDevToolsEnabled = $false
        $w.Settings.IsPasswordAutosaveEnabled = $false
        $w.Settings.IsGeneralAutofillEnabled = $false
        $w.Settings.IsStatusBarEnabled = $true
        $w.Settings.AreHostObjectsAllowed = $false   # (F7) nothing is shared with these pages
        $w.Settings.IsWebMessageEnabled = $false
        Set-SbPrivacy $w
        $w.SetVirtualHostNameToFolderMapping([string]$Box.HomeHost, [string]$Box.HomeFolder, [Microsoft.Web.WebView2.Core.CoreWebView2HostResourceAccessKind]::DenyCors)
        $popup = $Pending.Popup
        $view = [pscustomobject]@{ Page = $page; Ctl = $Ctl; Web = $w; Popup = [bool]$popup
            SignIn = $(if ($popup) { $popup.signIn } else { $null }); LastNav = $(if ($popup) { [string]$popup.from } else { '' }); UserAt = [long]0; Reloaded = $false
            Trail = (New-Object System.Collections.ArrayList); TrailAt = -1; Ad = $null; AdScript = $null; AdScriptId = ''; AdScriptGen = -1; AdShown = -1; HiddenAt = [DateTime]::MinValue; Suspending = $null; Suspended = $false }
        [void]$views.Add($view)
        if (-not $popup) { try { Set-SbStartTrail $view ([string]$Pending.Url) } catch { } }
        $w.add_NavigationStarting($onStarting)
        $w.add_NewWindowRequested($onNewWindow)
        $w.add_DocumentTitleChanged($onTitle)
        $w.add_SourceChanged($onChanged)
        $w.add_HistoryChanged($onChanged)
        $w.add_DownloadStarting($onDownload)
        $w.add_ContextMenuRequested($onMenu)
        $w.add_WindowCloseRequested($onCloseAsked)
        $w.add_PermissionRequested($onPermission)
        $w.add_LaunchingExternalUriScheme($onExternal)
        $w.add_ProcessFailed($onCrash)
        $w.add_FrameNavigationStarting($onFrame)
        $Ctl.add_AcceleratorKeyPressed($onKey)
        Connect-SbGuard $view   # (ad blocking) before the first page loads, when the filter is ready
        if ($popup) {
            # The page's own pop-up: the sign-in page loads in it, and it keeps its link to the page that opened it.
            try { $popup.args.NewWindow = $w } catch { $w.Navigate([string]$Pending.Url) }
            try { $popup.deferral.Complete() } catch { }
        } else { $w.Navigate([string]$Pending.Url) }
        Complete-SbView $view
    }
    # (Iris check, 2026-12-19: "Back/Forward history is lost after pop out and bring back") WebView2 cannot hand its own
    # history to another web view, so each tab keeps a trail of the listed pages it went through (30 at most, the home
    # page left out), carried with the tab; Back and Forward walk it where the web view's own history ends.
    function Add-SbTrail($V, [string]$Uri, [bool]$Redirected) {
        if (-not $Uri -or $Uri -eq 'about:blank' -or $Uri.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { return }
        $t = $V.Trail; $at = [int]$V.TrailAt
        if ($at -ge 0 -and $at -lt $t.Count -and [string]$t[$at] -eq $Uri) { return }
        if ($Redirected -and $at -ge 0 -and $at -lt $t.Count) { $t[$at] = $Uri; $seen.trailsDirty = $true; return }
        if ($at -gt 0 -and $at -le $t.Count -and [string]$t[$at - 1] -eq $Uri) { $V.TrailAt = $at - 1; $seen.trailsDirty = $true; return }
        if ($at + 1 -lt $t.Count -and [string]$t[$at + 1] -eq $Uri) { $V.TrailAt = $at + 1; $seen.trailsDirty = $true; return }
        while ($t.Count -gt $at + 1 -and $t.Count -gt 0) { $t.RemoveAt($t.Count - 1) }
        [void]$t.Add($Uri)
        while ($t.Count -gt 30) { $t.RemoveAt(0) }
        $V.TrailAt = $t.Count - 1
        $seen.trailsDirty = $true
    }
    function Test-SbTrailStep($V, [bool]$Back) {
        if (-not $V -or -not $V.Trail) { return $false }
        if ($Back) { return ([int]$V.TrailAt -gt 0) }
        return ([int]$V.TrailAt + 1 -lt $V.Trail.Count)
    }
    function Invoke-SbHistory($V, [bool]$Back) {
        # Back or Forward: the web view's own history first, then the tab's trail.
        Resume-SbView $V
        if ($Back) {
            if ($V.Web.CanGoBack) { $V.Web.GoBack(); return }
            if (Test-SbTrailStep $V $true) { $V.Web.Navigate([string]$V.Trail[[int]$V.TrailAt - 1]) }
        } else {
            if ($V.Web.CanGoForward) { $V.Web.GoForward(); return }
            if (Test-SbTrailStep $V $false) { $V.Web.Navigate([string]$V.Trail[[int]$V.TrailAt + 1]) }
        }
    }
    function Get-SbTrails {
        # The tabs' pages with their trails, in tab order (as Get-SbAddresses): what a pop-out or a bring-back carries.
        return @(foreach ($v in @($views)) {
            $src = [string]$v.Web.Source
            if ($src -and $src -ne 'about:blank' -and -not $src.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { @{ url = $src; trail = @($v.Trail); at = [int]$v.TrailAt } }
        })
    }
    function Set-SbStartTrail($View, [string]$Url) {
        # A tab carried over: its trail back from where it came, each page checked against the list again.
        $st = $Box.StartTrails
        if (-not $st -or -not $Url -or -not $st.ContainsKey($Url)) { return }
        $c = $st[$Url]; [void]$st.Remove($Url)
        $at = -1; $i = 0
        foreach ($u in @($c.trail) | Select-Object -First 30) {
            if ($u -is [string] -and (Test-PantheonSiteAllowed -Uri $u -Sites $Box.Sites)) { [void]$View.Trail.Add($u); if ($i -le [int]$c.at -and $u -eq $Url) { $at = $View.Trail.Count - 1 } }
            $i++
        }
        if ($at -lt 0) { [void]$View.Trail.Add($Url); $at = $View.Trail.Count - 1 }
        $View.TrailAt = $at
    }
    function Update-SbSuspend {
        # (Iris check: CPU) A tab not shown for 5 s is suspended (WebView2's TrySuspendAsync: its scripts and timers stop);
        # showing it again (IsVisible) wakes it.
        $now = [DateTime]::UtcNow
        foreach ($v in @($views)) {
            try {
                if ($v.Ctl.IsVisible) { $v.HiddenAt = [DateTime]::MinValue; $v.Suspended = $false; continue }
                if ($v.HiddenAt -eq [DateTime]::MinValue) { $v.HiddenAt = $now; continue }
                if ($v.Suspending) { if ($v.Suspending.IsCompleted) { $v.Suspending = $null; $v.Suspended = $true }; continue }
                if (-not $v.Suspended -and ($now - $v.HiddenAt).TotalSeconds -ge 5) { $v.Suspending = $v.Web.TrySuspendAsync() }
            } catch { $v.Suspended = $true }
        }
    }
    function Set-SbPrivacy($W) {
        # (ad blocking) WebView2's own protections, on the shared profile: tracking prevention at Strict, autofill and
        # password saving off, SmartScreen on. Each alone, so an older WebView2 runtime without one keeps the others.
        try { $W.Profile.PreferredTrackingPreventionLevel = [Microsoft.Web.WebView2.Core.CoreWebView2TrackingPreventionLevel]::Strict } catch { }
        try { $W.Profile.IsGeneralAutofillEnabled = $false } catch { }
        try { $W.Profile.IsPasswordAutosaveEnabled = $false } catch { }
        try { $W.Settings.IsReputationCheckingRequired = $true } catch { }
        if ($env:PANTHEON_IRIS_MUTED -eq '1') { try { $W.IsMuted = $true } catch { } }   # (checks on screen: no sound at all)
    }
    function Get-SbGuard {
        # The process's ad and tracker guard once the helper has made it (Pantheon.SiteBrowser.psm1), else $null.
        $type = 'Pantheon.AdGuard' -as [type]
        if (-not $type) { return $null }
        $g = $type::Shared
        if (-not $g.Template) { return $null }
        return $g
    }
    function Connect-SbGuard($View) {
        if ($View.Ad) { return }
        $g = Get-SbGuard
        if (-not $g) { return }
        try { $View.Ad = $g.Attach($View.Web, $seen.env) } catch { $View.Ad = $null }
    }
    function Update-SbGuard {
        # Each tick: views hooked up once the guard is there (a page that loaded before it is loaded again, once), the
        # hiding script kept current, the boxes of blocked pictures and frames folded away, the shield's count passed on.
        $g = Get-SbGuard
        if (-not $g) { return }
        foreach ($v in @($views)) {
            try {
                if (-not $v.Ad) {
                    Connect-SbGuard $v
                    if (-not $v.Ad) { continue }
                    $src = [string]$v.Web.Source
                    if ($src -match '^https://' -and -not $src.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { $v.Ad.BeginPage($src); try { $v.Web.Reload() } catch { } }
                }
                $gen = $g.Generation
                if ($v.AdScript) {
                    if ($v.AdScript.IsCompleted) {
                        # (Nothing is run in a page that is already showing: the window never runs script in its pages.
                        # A view that had no guard yet was loaded again above; new lists reach the next page.)
                        if (-not $v.AdScript.IsFaulted) { $v.AdScriptId = [string]$v.AdScript.Result }
                        $v.AdScript = $null
                    }
                } elseif ($v.AdScriptGen -ne $gen) {
                    if ($v.AdScriptId) { try { $v.Web.RemoveScriptToExecuteOnDocumentCreated($v.AdScriptId) } catch { }; $v.AdScriptId = '' }
                    $v.AdScriptGen = $gen
                    try { $v.AdScript = $v.Web.AddScriptToExecuteOnDocumentCreatedAsync($g.CosmeticScript()) } catch { $v.AdScript = $null }
                }
                [void]$v.Ad.TakeCollapse()   # (the page's hiding script folds blocked pictures and frames itself, by their load errors)
                $n = [int]$v.Ad.PageBlocked
                if ($n -ne [int]$v.AdShown) { $v.AdShown = $n; $cur = Get-SbCurrent; if ([object]::ReferenceEquals($cur, $v)) { Update-SbBar } }
            } catch { }
        }
    }
    function Get-SbShield($View) {
        # The shield for a tab: @{ ready (blocking is set up); on (this page is checked); n (blocked on it); host;
        # allowed (the player allows ads on this site) }.
        $g = Get-SbGuard
        $out = @{ ready = [bool]$g; on = $false; n = 0; host = ''; allowed = $false }
        if (-not $g -or -not $View) { return $out }
        $src = [string]$View.Web.Source
        if ($src -notmatch '^https://([^/:?#]+)' -or $src.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { return $out }
        $h = [Pantheon.AdGuard]::CleanHost($Matches[1])
        if (-not $h) { return $out }
        $out.host = $h
        $out.allowed = [bool]$g.AdsAllowedOn($h)
        $out.on = [bool]$g.Checks($h)
        if ($View.Ad) { $out.n = [int]$View.Ad.PageBlocked }
        return $out
    }
    function Set-SbAdsAllowed($View, [bool]$Allow) {
        # "Allow ads on this site": the guard keeps it at once (the helper saves it), and the page is loaded again.
        $g = Get-SbGuard
        $s = Get-SbShield $View
        if (-not $g -or -not $s.host) { return }
        if ($g.Allow($s.host, $Allow)) {
            Show-SbNote $(if ($Allow) { 'Ads are allowed on ' + $s.host + '. Blocking stays on for the other sites.' } else { 'Ads and trackers are blocked on ' + $s.host + ' again.' })
            try { $View.Web.Reload() } catch { }
        }
    }
    function Update-SbPending {
        # Tabs whose web view is made: set up. One made for a view since let go (gen changed) is closed at once.
        foreach ($p in @($pending)) {
            if (-not $p.Task.IsCompleted) { continue }
            [void]$pending.Remove($p)
            if ([int]$p.Gen -ne [int]$seen.gen) { if (-not $p.Task.IsFaulted) { try { $p.Task.Result.Close() } catch { } }; if ($p.Popup) { try { $p.Popup.deferral.Complete() } catch { } }; continue }
            if ($p.Task.IsFaulted) { Show-SbNote 'A tab could not open.'; if ($p.Popup) { try { $p.Popup.deferral.Complete() } catch { } }; Remove-SbPage $p.Page; continue }
            try { Initialize-SbView $p $p.Task.Result } catch { Show-SbNote ('A tab could not open: ' + $_.Exception.Message) }
        }
    }
    function Invoke-SbJobs {
        # What the handlers asked for, done here (outside the handlers).
        while ($jobs.Count -gt 0) {
            $j = $jobs[0]; $jobs.RemoveAt(0)
            try {
                switch ([string]$j.kind) {
                    'new' { Add-SbTab ([string]$j.url) }
                    'reload' { if ($views.Contains($j.view)) { $j.view.Web.Reload() } }
                    'popup' { Add-SbTab ([string]$j.url) $j.popup }
                    'go' { $j.web.Navigate([string]$j.url) }
                    'close' { if ($j.ContainsKey('view')) { Close-SbTab $j.view } else { Close-SbTab (Get-SbCurrent) } }
                    'cycle' { Step-SbTab ([bool]$j.back) }
                    'address' { Focus-SbAddress }
                }
            } catch { }
        }
    }
    function Update-SbSignIns {
        # A sign-in past its 5 minutes: the tab's lock is as before, and a tab still on a sign-in page goes Home.
        $nowMs = Get-SbNowMs
        foreach ($v in @($views)) {
            if (-not $v.SignIn -or -not (Test-PantheonSiteSignInExpired -SignIn $v.SignIn -NowMs $nowMs)) { continue }
            $v.SignIn = $null
            $src = [string]$v.Web.Source
            if ((Test-PantheonSiteSignInHost -Uri $src) -and -not (Test-PantheonSiteAllowed -Uri $src -Sites $Box.Sites)) {
                try { $v.Web.Navigate($homeUrl) } catch { }
                Show-SbNote 'The sign-in took longer than 5 minutes: start it again from the site.'
            }
        }
    }
    function Update-SbData {
        # A new home page (the list changed), and "Sign out of all sites" (the shared profile's data cleared).
        if ($Box.HomeChanged) {
            $Box.HomeChanged = $false
            foreach ($v in $views) { if (([string]$v.Web.Source).StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { try { $v.Web.Reload() } catch { } } }
        }
        if ($Box.ClearData -and $views.Count -gt 0 -and -not $seen.clear) {
            $Box.ClearData = $false
            try { $seen.clear = $views[0].Web.Profile.ClearBrowsingDataAsync() } catch { $Box.ClearProblem = $_.Exception.Message }
        }
        if ($seen.clear -and $seen.clear.IsCompleted) {
            if ($seen.clear.IsFaulted) { $Box.ClearProblem = 'clearing failed' } else { $Box.ClearedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
            $seen.clear = $null
            foreach ($v in $views) { try { $v.Web.Navigate($homeUrl) } catch { } }
            Show-SbNote 'Signed out of every site: cookies and the sites'' saved data are cleared.'
        }
    }
    function Get-SbAddresses {
        # The tabs' pages (the home page left out), in tab order: what a pop-out or a bring-back carries over.
        return @(foreach ($v in @($views)) { $src = [string]$v.Web.Source; if ($src -and $src -ne 'about:blank' -and -not $src.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { $src } })
    }
    # (Iris check, 2026-12-19: an "Unhandled exception" box with a Quit button came up once, from a web view that had
    # just died.) Every handler above is called through one that lets nothing out: a fault in a handler costs that one
    # event, never the window.
    $sbInner = @{ starting = $onStarting; newWindow = $onNewWindow; title = $onTitle; closeAsked = $onCloseAsked; permission = $onPermission
        external = $onExternal; crash = $onCrash; changed = $onChanged; download = $onDownload; menu = $onMenu; key = $onKey; frame = $onFrame }
    $onStarting = { param($s, $e) try { & $sbInner.starting $s $e } catch { } }
    $onNewWindow = { param($s, $e) try { & $sbInner.newWindow $s $e } catch { try { $e.Handled = $true } catch { } } }
    $onTitle = { param($s, $e) try { & $sbInner.title $s $e } catch { } }
    $onCloseAsked = { param($s, $e) try { & $sbInner.closeAsked $s $e } catch { } }
    $onPermission = { param($s, $e) try { & $sbInner.permission $s $e } catch { try { $e.State = [Microsoft.Web.WebView2.Core.CoreWebView2PermissionState]::Deny } catch { } } }
    $onExternal = { param($s, $e) try { & $sbInner.external $s $e } catch { try { $e.Cancel = $true } catch { } } }
    $onCrash = { param($s, $e) try { & $sbInner.crash $s $e } catch { } }
    $onChanged = { param($s, $e) try { & $sbInner.changed $s $e } catch { } }
    $onDownload = { param($s, $e) try { & $sbInner.download $s $e } catch { try { $e.Cancel = $true } catch { } } }
    $onMenu = { param($s, $e) try { & $sbInner.menu $s $e } catch { } }
    $onKey = { param($s, $e) try { & $sbInner.key $s $e } catch { } }
    $onFrame = { param($s, $e) try { & $sbInner.frame $s $e } catch { } }
}

function Get-PantheonSiteViewCore {
    # The shared part's text (see $script:SiteViewCore).
    return $script:SiteViewCore.ToString()
}

function Join-PantheonSiteViewCore {
    # A window's script with the shared part written in where its "# <site view core>" line is, before the script is
    # handed to the window's thread (one script, so no text is made into code there). Exactly one such line, or a throw.
    param([string]$Script)
    $marker = [regex]'(?m)^[ \t]*# <site view core>[^\r\n]*'
    if ($marker.Matches($Script).Count -ne 1) { throw 'The window script has no single place for the site view''s handlers.' }
    $core = Get-PantheonSiteViewCore
    return $marker.Replace($Script, { param($m) $core }, 1)
}

$script:SiteWindowScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        # (2026-12-20) First, before any window: an error in a handler (above all once this thread's pipeline is stopped)
        # is noted in Box and never shows Windows Forms' "Unhandled exception" box (helper\PantheonFormThreadGuard.cs).
        if ('Pantheon.FormThreadGuard' -as [type]) { [Pantheon.FormThreadGuard]::Install($Box) }
        [void][System.Reflection.Assembly]::LoadFrom([string]$Box.CoreDll)
        # WebView2 lets its loader folder be set only before its first use in a process: when the other window (Pantheon's
        # own or the site browser) came first, it already loaded the same loader from the same folder, so a refusal here is fine.
        try { [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath([string]$Box.FilesFolder) } catch { }
        Import-Module ([string]$Box.ModulePath) -Force   # Get-PantheonSiteNavigation: the same lock the tests check
        # <site view core>   (Start-PantheonSiteBrowser puts the handlers both views share here: Get-PantheonSiteViewCore)
        [System.Windows.Forms.Application]::EnableVisualStyles()
        try { [void][Pantheon.HelperWindow]::SetAppId('Pantheon.Sites') } catch { }

        $homeUrl = [string]$Box.HomeUrl
        $views = New-Object System.Collections.ArrayList     # one per tab: Page, Ctl (controller), Web
        $pending = New-Object System.Collections.ArrayList   # tabs whose web view is being made
        $jobs = New-Object System.Collections.ArrayList      # what handlers asked for, done on the next tick
        $seen = @{ noteUntil = [DateTime]::MinValue; clear = $null; env = $null; handoffs = @(); offer = ''; gen = 0
            away = $false; coverAt = [DateTime]::MinValue; coveredSince = [DateTime]::MinValue; awayShot = $null }

        # (2026-12-20) The test suite's off-screen switch: a window that never takes the focus, or none at all.
        if ($Box.Offscreen -and -not ('Pantheon.OffscreenForm' -as [type])) { throw 'The off-screen test window could not be made.' }
        $form = $(if ($Box.Offscreen) { New-Object Pantheon.OffscreenForm } else { New-Object System.Windows.Forms.Form })
        $form.Text = 'Sites - Pantheon'
        $form.BackColor = [System.Drawing.Color]::FromArgb(255, 17, 15, 32)
        $form.MinimumSize = New-Object System.Drawing.Size 520, 360
        $form.KeyPreview = $true
        $form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
        $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
        $form.Size = New-Object System.Drawing.Size ([Math]::Min(1400, [int]($area.Width * 0.8))), ([Math]::Min(950, [int]($area.Height * 0.85)))
        if ($Box.IconPath -and (Test-Path -LiteralPath ([string]$Box.IconPath) -PathType Leaf)) { try { $form.Icon = New-Object System.Drawing.Icon ([string]$Box.IconPath) } catch { } }
        if ($Box.Offscreen) { $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual; $form.Location = New-Object System.Drawing.Point -32000, -32000; $form.ShowInTaskbar = $false }

        $tabs = New-Object System.Windows.Forms.TabControl
        $tabs.Dock = [System.Windows.Forms.DockStyle]::Fill
        $tabs.ShowToolTips = $true
        $bar = New-Object System.Windows.Forms.TableLayoutPanel
        $bar.Dock = [System.Windows.Forms.DockStyle]::Top
        $bar.Height = 36
        $bar.Padding = New-Object System.Windows.Forms.Padding 4, 4, 4, 2
        $bar.BackColor = [System.Drawing.Color]::FromArgb(255, 28, 25, 52)
        $bar.RowCount = 1
        $note = New-Object System.Windows.Forms.Label
        $note.Dock = [System.Windows.Forms.DockStyle]::Bottom
        $note.Height = 22
        $note.Visible = $false
        $note.ForeColor = [System.Drawing.Color]::FromArgb(255, 232, 228, 244)
        $note.BackColor = [System.Drawing.Color]::FromArgb(255, 47, 42, 82)
        $note.Padding = New-Object System.Windows.Forms.Padding 8, 3, 8, 0
        $form.Controls.Add($tabs)
        $form.Controls.Add($bar)
        $form.Controls.Add($note)
        $tips = New-Object System.Windows.Forms.ToolTip

        function New-SbButton([string]$Text, [string]$Tip) {
            $b = New-Object System.Windows.Forms.Button
            $b.Text = $Text; $b.AutoSize = $true; $b.Height = 26; $b.Margin = New-Object System.Windows.Forms.Padding 2, 0, 2, 0
            $b.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
            $b.ForeColor = [System.Drawing.Color]::FromArgb(255, 232, 228, 244)
            $b.TabStop = $true
            $tips.SetToolTip($b, $Tip)
            return $b
        }
        $btnBack = New-SbButton 'Back' 'Back (Alt+Left)'
        $btnForward = New-SbButton 'Forward' 'Forward (Alt+Right)'
        $btnReload = New-SbButton 'Reload' 'Reload (F5)'
        $btnHome = New-SbButton 'Home' 'The site list'
        $address = New-Object System.Windows.Forms.TextBox
        $address.ReadOnly = $true
        $address.Dock = [System.Windows.Forms.DockStyle]::Fill
        $address.Margin = New-Object System.Windows.Forms.Padding 6, 2, 6, 0
        $address.BackColor = [System.Drawing.Color]::FromArgb(255, 17, 15, 32)
        $address.ForeColor = [System.Drawing.Color]::FromArgb(255, 232, 228, 244)
        $address.BorderStyle = [System.Windows.Forms.BorderStyle]::FixedSingle
        $tips.SetToolTip($address, 'The page''s address: select it and copy (Ctrl+L)')
        $btnCopy = New-SbButton 'Copy address' 'Copy the page''s address'
        $btnNew = New-SbButton 'New tab' 'New tab (Ctrl+T)'
        $btnClose = New-SbButton 'Close tab' 'Close tab (Ctrl+W)'
        # (2026-12-20) The owner: "the iris window doesn't have a button to pop the browser back into pantheon". It closes
        # this window and its tabs (the chosen one too) open in Iris inside Pantheon, which comes to the front; the helper
        # does it (Update-PantheonSiteBrowserState), or says here why it cannot. Shown only when Iris opens inside Pantheon.
        $btnBackIn = New-SbButton 'Pop back in' 'Close this window and show these pages in Iris, inside Pantheon'
        $btnBackIn.Visible = [bool]$Box.CanBackIn
        # (ad blocking) The shield: how many ads and trackers were blocked on this page; a click opens its menu.
        $btnShield = New-SbButton 'Shield' 'Ads and trackers blocked on this page'
        $shieldMenu = New-Object System.Windows.Forms.ContextMenuStrip
        $shieldCount = New-Object System.Windows.Forms.ToolStripMenuItem 'Nothing blocked on this page'
        $shieldCount.Enabled = $false
        $shieldAllow = New-Object System.Windows.Forms.ToolStripMenuItem 'Allow ads on this site'
        $shieldAllow.CheckOnClick = $false
        $shieldNote = New-Object System.Windows.Forms.ToolStripMenuItem 'Blocking settings: Pantheon''s Settings > Data and sites'
        $shieldNote.Enabled = $false
        [void]$shieldMenu.Items.Add($shieldCount); [void]$shieldMenu.Items.Add($shieldAllow); [void]$shieldMenu.Items.Add($shieldNote)
        $cells = @($btnBack, $btnForward, $btnReload, $btnHome, $address, $btnCopy, $btnShield, $btnNew, $btnClose, $btnBackIn)
        $bar.ColumnCount = $cells.Count
        for ($i = 0; $i -lt $cells.Count; $i++) {
            if ($cells[$i] -eq $address) { [void]$bar.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle ([System.Windows.Forms.SizeType]::Percent), 100)) }
            else { [void]$bar.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle ([System.Windows.Forms.SizeType]::AutoSize))) }
            $bar.Controls.Add($cells[$i], $i, 0)
        }

        # This window's own parts of the shared code: its tabs are TabPages, its note a label at the bottom.
        function Get-SbCurrent {
            $page = $tabs.SelectedTab
            if (-not $page) { return $null }
            return (Find-SbView $page)
        }
        function Show-SbNote([string]$Text) {
            $note.Text = $Text; $note.Visible = $true; $seen.noteUntil = [DateTime]::UtcNow.AddSeconds(7); $seen.offer = ''
        }
        function Clear-SbNote { if ($note.Visible) { $note.Visible = $false; $note.Text = ''; $seen.offer = '' } }
        function Update-SbBar {
            $v = Get-SbCurrent
            if (-not $v -or -not $v.Web) { $address.Text = ''; $btnBack.Enabled = $false; $btnForward.Enabled = $false; $btnShield.Text = 'Shield'; return }
            $src = [string]$v.Web.Source
            $address.Text = $(if ($src.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { '' } else { $src })
            $btnBack.Enabled = [bool]($v.Web.CanGoBack -or (Test-SbTrailStep $v $true))
            $btnForward.Enabled = [bool]($v.Web.CanGoForward -or (Test-SbTrailStep $v $false))
            $sh = Get-SbShield $v
            $btnShield.Text = $(if (-not $sh.host) { 'Shield' } elseif ($sh.allowed) { 'Ads allowed' } elseif (-not $sh.on) { 'Shield off' } else { 'Shield ' + [string]$sh.n })
        }
        function Add-SbTab([string]$Url, $Popup = $null) {
            # Popup: a sign-in pop-up (@{ args; deferral; signIn; from }): the new tab becomes the page's own pop-up.
            if ($tabs.TabPages.Count -ge 20) { Show-SbNote 'Twenty tabs at most: close one first.'; if ($Popup) { try { $Popup.deferral.Complete() } catch { } }; return }
            $page = New-Object System.Windows.Forms.TabPage 'New tab'
            $page.BackColor = [System.Drawing.Color]::FromArgb(255, 17, 15, 32)
            $tabs.TabPages.Add($page)
            $tabs.SelectedTab = $page
            $page.add_Resize({ param($s, $e) try { $v = Find-SbView $s; if ($v -and $v.Ctl) { $v.Ctl.Bounds = $s.ClientRectangle } } catch { } })
            [void]$pending.Add([pscustomobject]@{ Page = $page; Task = $seen.env.CreateCoreWebView2ControllerAsync($page.Handle); Url = $(if ($Url) { $Url } else { $homeUrl }); Popup = $Popup; Gen = [int]$seen.gen })
        }
        function Close-SbTab($View) {
            if (-not $View) { return }
            if ($tabs.TabPages.Count -le 1) { $View.Web.Navigate($homeUrl); return }   # the last tab goes home
            [void]$views.Remove($View)
            try { $View.Ctl.Close() } catch { }
            $tabs.TabPages.Remove($View.Page)
            $View.Page.Dispose()
            Update-SbBar
        }
        function Set-SbTitle($View, [string]$Title) {
            $View.Page.ToolTipText = $Title
            $View.Page.Text = $(if ($Title.Length -gt 28) { $Title.Substring(0, 27) + '...' } else { $Title })
            if ([object]::ReferenceEquals($View.Page, $tabs.SelectedTab)) { $form.Text = $Title + ' - Sites - Pantheon' }
        }
        function Mount-SbView($Pending, $Ctl) { $Ctl.Bounds = $Pending.Page.ClientRectangle; $Ctl.IsVisible = $true }
        function Complete-SbView($View) {
            # This window was opened by the player's click (Pop out, or Open), so its new tab may take the keys.
            if ([object]::ReferenceEquals($View.Page, $tabs.SelectedTab)) { try { $View.Ctl.MoveFocus([Microsoft.Web.WebView2.Core.CoreWebView2MoveFocusReason]::Programmatic) } catch { } }
            Set-SbWindowShown ($form.WindowState -ne [System.Windows.Forms.FormWindowState]::Minimized)
            Update-SbBar
        }
        function Set-SbWindowShown([bool]$On) {
            # (Iris check: CPU) Only the chosen tab's view is visible, and none while the window is minimised or away
            # (covered for 5 s: Update-SbAway; a hidden view is suspended after 5 s more: Update-SbSuspend).
            $cur = Get-SbCurrent
            foreach ($v in @($views)) { try { $want = $On -and -not $seen.away -and [object]::ReferenceEquals($v, $cur); if ($v.Ctl.IsVisible -ne $want) { $v.Ctl.IsVisible = $want } } catch { } }
        }
        function Clear-SbAwayPictures {
            foreach ($v in @($views)) { try { $old = $v.Page.BackgroundImage; if ($old) { $v.Page.BackgroundImage = $null; $old.Dispose() } } catch { } }
        }
        function Update-SbAway {
            # (Iris check, 2026-12-19: covering this window never paused its pages, only minimising did) Looked at ten
            # times a second: covered (Test-PantheonWindowCovered: another program in front, or this window wholly
            # behind others) for 5 s in a row, the tab's still picture takes its place and the view is hidden (then
            # suspended); uncovered, the view shows again at once.
            if ($Box.Offscreen) { return }   # (test switch) off screen by design: its pages are never paused for it
            $now = [DateTime]::UtcNow
            $onScreen = ($form.Visible -and $form.WindowState -ne [System.Windows.Forms.FormWindowState]::Minimized)
            if (($now - $seen.coverAt).TotalMilliseconds -ge 100) {
                $seen.coverAt = $now
                $st = Step-PantheonWindowAway -Covered (Test-PantheonWindowCovered -OnScreen $onScreen -Flags (Get-SbCoverFlags $form.Handle)) -Since $seen.coveredSince -Now $now
                $seen.coveredSince = $st.since
                if (-not $st.away) {
                    if ($seen.awayShot) { try { $seen.awayShot.Stream.Dispose() } catch { }; $seen.awayShot = $null }
                    if ($seen.away) { $seen.away = $false; Set-SbWindowShown $onScreen; Clear-SbAwayPictures }
                } elseif (-not $seen.away -and -not $seen.awayShot) {
                    # Going away: a picture of the tab first (what shows where the page was, as in Iris inside Pantheon).
                    $cur = Get-SbCurrent
                    $ms = New-Object System.IO.MemoryStream
                    $task = $null
                    if ($cur -and $onScreen) { try { if ($cur.Ctl.IsVisible) { $task = $cur.Web.CapturePreviewAsync([Microsoft.Web.WebView2.Core.CoreWebView2CapturePreviewImageFormat]::Jpeg, $ms) } } catch { $task = $null } }
                    $seen.awayShot = @{ Task = $task; Stream = $ms; View = $cur; At = $now }
                }
            }
            $shot = $seen.awayShot
            if ($shot -and (-not $shot.Task -or $shot.Task.IsCompleted -or ($now - $shot.At).TotalSeconds -ge 2)) {
                $seen.awayShot = $null
                try {
                    if ($shot.Task -and $shot.Task.IsCompleted -and -not $shot.Task.IsFaulted -and $shot.Stream.Length -gt 0 -and $views.Contains($shot.View)) {
                        $pic = [System.Drawing.Image]::FromStream($shot.Stream)
                        $copy = New-Object System.Drawing.Bitmap $pic
                        $pic.Dispose()
                        Clear-SbAwayPictures
                        $shot.View.Page.BackgroundImageLayout = [System.Windows.Forms.ImageLayout]::Stretch
                        $shot.View.Page.BackgroundImage = $copy
                    }
                } catch { }
                try { $shot.Stream.Dispose() } catch { }
                $seen.away = $true
                Set-SbWindowShown $onScreen
            }
        }
        function Step-SbTab([bool]$Back) {
            $n = $tabs.TabPages.Count
            if ($n -gt 1) { $tabs.SelectedIndex = $(if ($Back) { ($tabs.SelectedIndex + $n - 1) % $n } else { ($tabs.SelectedIndex + 1) % $n }) }
        }
        function Focus-SbAddress { $address.Focus(); $address.SelectAll() }
        function Remove-SbPage($Page) { try { $tabs.TabPages.Remove($Page) } catch { } }

        $note.add_Click({
            # The player's own click on "Click here to open it in your normal browser".
            if ($seen.offer) { $u = [string]$seen.offer; $seen.offer = ''; Send-SbOutside $u }
        })
        # (Iris check, 2026-12-19) Every handler of this window lets nothing out to Windows Forms' "Unhandled exception" box.
        $btnBack.add_Click({ try { $v = Get-SbCurrent; if ($v) { Invoke-SbHistory $v $true } } catch { } })
        $btnForward.add_Click({ try { $v = Get-SbCurrent; if ($v) { Invoke-SbHistory $v $false } } catch { } })
        $btnReload.add_Click({ try { $v = Get-SbCurrent; if ($v) { $v.Web.Reload() } } catch { } })
        # (Pop back in) The tabs as they are now, then the helper is asked (it closes this window from its loop).
        $btnBackIn.add_Click({ try { $Box.Urls = @(Get-SbAddresses); $Box.Trails = @(Get-SbTrails); $Box.SelIndex = [int]$tabs.SelectedIndex; $btnBackIn.Enabled = $false; $Box.BackIn = $true } catch { } })
        $btnHome.add_Click({ try { $v = Get-SbCurrent; if ($v) { Clear-SbNote; $v.Web.Navigate($homeUrl) } } catch { } })
        $btnCopy.add_Click({ if ($address.Text) { try { [System.Windows.Forms.Clipboard]::SetText($address.Text); Show-SbNote 'Address copied.' } catch { } } })
        $btnShield.add_Click({
            try {
                $sh = Get-SbShield (Get-SbCurrent)
                $shieldCount.Text = $(if (-not $sh.ready) { 'Ad blocking is starting' } elseif (-not $sh.host) { 'Nothing to block on the home page' } elseif ($sh.allowed) { 'Ads are allowed on ' + $sh.host } elseif (-not $sh.on) { 'Ad blocking is off (Settings)' } else { [string]$sh.n + ' ads and trackers blocked on this page, plus anything blocked by Windows'' tracking prevention' })
                $shieldAllow.Text = $(if ($sh.host) { 'Allow ads on ' + $sh.host } else { 'Allow ads on this site' })
                $shieldAllow.Checked = [bool]$sh.allowed
                $shieldAllow.Enabled = [bool]$sh.host
                $shieldMenu.Show($btnShield, 0, $btnShield.Height)
            } catch { }
        })
        $shieldAllow.add_Click({ try { $v = Get-SbCurrent; if ($v) { Set-SbAdsAllowed $v (-not $shieldAllow.Checked); Update-SbBar } } catch { } })
        $btnNew.add_Click({ [void]$jobs.Add(@{ kind = 'new'; url = '' }) })
        $btnClose.add_Click({ [void]$jobs.Add(@{ kind = 'close' }) })
        $tabs.add_SelectedIndexChanged({
            try {
                Update-SbBar
                $v = Get-SbCurrent
                $Box.SelIndex = [int]$tabs.SelectedIndex
                Set-SbWindowShown ($form.WindowState -ne [System.Windows.Forms.FormWindowState]::Minimized)
                if ($v) { $form.Text = [string]$v.Page.ToolTipText + ' - Sites - Pantheon'; try { $v.Ctl.MoveFocus([Microsoft.Web.WebView2.Core.CoreWebView2MoveFocusReason]::Programmatic) } catch { } }
            } catch { }
        })
        $tabs.add_MouseUp({
            param($s, $e)
            # A middle click on a tab closes it.
            try {
                if ($e.Button -ne [System.Windows.Forms.MouseButtons]::Middle) { return }
                for ($i = 0; $i -lt $tabs.TabPages.Count; $i++) { if ($tabs.GetTabRect($i).Contains($e.Location)) { $v = Find-SbView $tabs.TabPages[$i]; if ($v) { [void]$jobs.Add(@{ kind = 'close'; view = $v }) } } }
            } catch { }
        })
        $form.add_KeyDown({
            param($s, $e)
            try { if (Invoke-SbKey ([int]$e.KeyCode) $e.Control $e.Shift) { $e.Handled = $true; $e.SuppressKeyPress = $true } } catch { }
        })
        $form.add_Move({ foreach ($v in $views) { try { $v.Ctl.NotifyParentWindowPositionChanged() } catch { } } })
        $form.add_Activated({ try { $v = Get-SbCurrent; if ($v) { $v.Ctl.MoveFocus([Microsoft.Web.WebView2.Core.CoreWebView2MoveFocusReason]::Programmatic) } } catch { } })
        # (Iris check: CPU) Minimised, the pages are hidden and, after a few seconds, suspended; shown again on restore.
        $form.add_Resize({ try { Set-SbWindowShown ($form.WindowState -ne [System.Windows.Forms.FormWindowState]::Minimized) } catch { } })
        $form.add_FormClosing({ try { $Box.Urls = @(Get-SbAddresses); $Box.Trails = @(Get-SbTrails) } catch { }; if (-not $Box.Stop) { $Box.Closed = $true } })

        $form.Show()
        # The web view's environment, on the site browser's own profile folder (not Pantheon's window's), so sign-ins
        # last; Iris's view inside Pantheon's window uses the same folder with the same options, so they are shared.
        $task = [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync([NullString]::Value, [string]$Box.DataFolder, (New-PantheonSiteEnvOptions -TestPort ([int]$Box.TestPort) -TestSpki ([string]$Box.TestSpki)))
        $deadline = [DateTime]::UtcNow.AddSeconds(20)
        while (-not $task.IsCompleted -and [DateTime]::UtcNow -lt $deadline) { [System.Windows.Forms.Application]::DoEvents(); [System.Threading.Thread]::Sleep(10) }
        if (-not $task.IsCompleted) { throw 'the web view did not answer in time' }
        if ($task.IsFaulted) { throw $task.Exception.InnerException }
        $seen.env = $task.Result
        Add-SbTab $(if ($Box.FirstUrl) { [string]$Box.FirstUrl } else { $homeUrl })

        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = 100
        $meter = [bool][GC].GetMethod('GetAllocatedBytesForCurrentThread')   # (2026-12-26) what this thread has made, for a development build's memory line
        $timer.add_Tick({
            if ($meter) { $Box.Made = [GC]::GetAllocatedBytesForCurrentThread() }
            if ($Box.Stop) { $timer.Stop(); try { $form.Close() } catch { }; [System.Windows.Forms.Application]::ExitThread(); return }
            # (Iris check, 2026-12-19) Nothing of a tick reaches Windows Forms' "Unhandled exception" box: each part alone.
            try {
                if ($Box.Show) {
                    $Box.Show = $false
                    if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Minimized) { $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal }
                    if (-not $Box.Offscreen) { $form.Activate() }
                }
            } catch { }
            try {
                # (Pop back in) The helper could not take the pages back (Pantheon's window is not open, say): why, here.
                if ($Box.BackInNote) { $why = [string]$Box.BackInNote; $Box.BackInNote = ''; $btnBackIn.Enabled = $true; Show-SbNote $why }
            } catch { }
            try { while ($Box.OpenUrls.Count -gt 0) { $u = [string]$Box.OpenUrls[0]; $Box.OpenUrls.RemoveAt(0); [void]$jobs.Add(@{ kind = 'new'; url = $u }) } } catch { }
            try { Update-SbData } catch { }
            try { Update-SbPending } catch { }
            try { Invoke-SbJobs } catch { }
            try { Update-SbSignIns } catch { }
            try { Update-SbGuard } catch { }
            try { Update-SbAway } catch { }
            try { Update-SbSuspend } catch { }
            try {
                # (Iris check) The tab chosen in Iris is the one shown once the carried tabs are all made.
                if ([int]$Box.Select -ge 0 -and $pending.Count -eq 0 -and $jobs.Count -eq 0 -and $Box.OpenUrls.Count -eq 0) {
                    if ([int]$Box.Select -lt $tabs.TabPages.Count) { $tabs.SelectedIndex = [int]$Box.Select }
                    $Box.Select = -1
                }
                # The tabs' pages and trails, for "Bring it back" into Pantheon's window.
                $Box.Urls = @(Get-SbAddresses)
                if ($seen.trailsDirty) { $seen.trailsDirty = $false; $Box.Trails = @(Get-SbTrails) }
                $Box.SelIndex = [int]$tabs.SelectedIndex
                if ($note.Visible -and [DateTime]::UtcNow -gt $seen.noteUntil) { $note.Visible = $false; $seen.offer = '' }
            } catch { }
        })
        $timer.Start()
        $Box.Ready = $true
        [System.Windows.Forms.Application]::Run($form)
        if (-not $Box.Stop) { $Box.Closed = $true }
    } catch {
        $Box.Error = $_.Exception.Message
    } finally {
        try { foreach ($v in @($views)) { try { $v.Ctl.Close() } catch { } } } catch { }
        $Box.Ended = $true
    }
}

function Start-PantheonSiteBrowser {
    # Starts the window on its own thread and returns at once: @{ Box; Shell; Runspace; Handle }. Whether it came up
    # is in Box (Ready, or Ended with Error). MoreUrls: more tabs after the first (a pop-out from Iris carries its tabs).
    param($Settings, $Sites, [string]$FirstUrl = '', [string]$IconPath = '', [string[]]$MoreUrls = @(), [int]$Select = -1, $Trails = @())
    $files = Get-PantheonWindowFiles
    $root = Get-PantheonSiteBrowserDir -Settings $Settings
    $profileDir = Join-Path $root 'profile'
    if (-not (Test-Path -LiteralPath $profileDir)) { New-Item -ItemType Directory -Path $profileDir -Force | Out-Null }
    try { [void](Limit-PantheonBrowserCache -ProfileFolder (Join-Path $profileDir 'EBWebView\Default')); $eb = Join-Path $profileDir 'EBWebView'; [void](Clear-PantheonBrowserExtras -Folder $eb); [void](Limit-PantheonBrowserReports -Folder $eb) } catch { }   # (2026-12-25) never the sign-ins
    $homeDir = Write-PantheonSiteHome -Settings $Settings -Sites $Sites
    $open = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList))
    foreach ($u in @($MoreUrls)) { if ($u) { [void]$open.Add([string]$u) } }
    $box = [hashtable]::Synchronized(@{ CoreDll = $files.Core; FilesFolder = $files.Folder; ModulePath = (Join-Path $PSScriptRoot 'Pantheon.SiteBrowser.psm1')
        DataFolder = $profileDir; HomeFolder = $homeDir; HomeHost = $script:SbHomeHost; HomeUrl = $script:SbHomeUrl; IconPath = $IconPath
        Sites = @($Sites); FirstUrl = $FirstUrl; OpenUrls = $open; Urls = @()
        Ready = $false; Ended = $false; Error = ''; Stop = $false; Show = $false; Closed = $false; HomeChanged = $false
        ClearData = $false; ClearedAt = 0; ClearProblem = ''; Outside = ''; OutsideCount = 0; OutsideDry = ($env:PANTHEON_WINDOW_DRY_LINKS -eq '1')
        Select = $Select; SelIndex = 0; Trails = @(); StartTrails = [hashtable]::Synchronized(@{})
        CanBackIn = ((Get-PantheonSiteBrowserMode -Settings $Settings) -eq 'inside'); BackIn = $false; BackInNote = '' })
    Add-PantheonSiteStartTrails -Box $box -Trails $Trails -Sites $Sites
    Initialize-PantheonSiteFilters -Settings $Settings -Sites $Sites
    [void](Initialize-PantheonWindowCoverType)   # (Iris check: CPU) a covered window's pages are paused
    $test = Get-PantheonSiteTestSwitch
    $box.Offscreen = [bool]$test.on; $box.TestHost = [string]$test.host; $box.TestPort = [int]$test.port; $box.TestSpki = [string]$test.spki
    if ($test.on) { [void](Initialize-PantheonOffscreenFormType) }
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
    $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    [void]$shell.AddScript((Join-PantheonSiteViewCore -Script $script:SiteWindowScript.ToString())).AddArgument($box)
    if (-not ('Pantheon.FormThreadGuard' -as [type])) { try { Add-Type -Path (Join-Path $PSScriptRoot 'PantheonFormThreadGuard.cs') -ReferencedAssemblies System.Windows.Forms -ErrorAction Stop -WarningAction SilentlyContinue } catch { } }   # (2026-12-20) its errors never show a box
    $handle = $shell.BeginInvoke()
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle }
}

function Stop-PantheonSiteBrowser {
    param($Browser)
    if (-not $Browser) { return }
    $Browser.Box.Stop = $true
    # (2026-12-20) Up to 15 s for its thread to leave its message loop and end (3 s was too short for a busy PC or Idle
    # priority, and a pipeline stopped while its windows still ran scripts showed Windows Forms' "Unhandled exception" box).
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $Browser.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    # (2026-12-21) Stopped with a time limit, as the overlay's (Stop-PantheonOverlay): Stop() waits for ever on a thread
    # that does not answer (a pop-out stuck outside its message loop held a soak run until it was ended). A shell not
    # stopped in 5 s is left to end with the process, not disposed (that waits too), and the log says so.
    $stopped = $false   # no shell (nothing to stop) or one already ended counts as stopped; read in try, as before (StrictMode)
    try { $stopped = (-not $Browser.Shell) -or [bool]$Browser.Handle.IsCompleted } catch { }
    if (-not $stopped) { try { $stopped = $Browser.Shell.BeginStop($null, $null).AsyncWaitHandle.WaitOne(5000) } catch { } }
    if ($Browser.Box['ThreadErrors']) { Write-Host ("The site browser: {0} error(s) on its thread were caught, the last: {1}" -f $Browser.Box['ThreadErrors'], $Browser.Box['ThreadError']) }
    if (-not $stopped) { try { $Browser.Box.Error = 'it did not stop in time' } catch { }; Write-Host 'The site browser: its thread did not stop in time; it ends with Pantheon.'; return }
    try { $Browser.Shell.Dispose(); $Browser.Runspace.Dispose() } catch { }
}

function Test-PantheonSiteBrowserOpen {
    param($State)
    return [bool]($State.SiteBrowser -and -not $State.SiteBrowser.Box.Ended)
}

function Invoke-PantheonSiteBrowserOpen {
    # The page's "open": the window comes up, or to the front when it is open (with Url in a new tab, when given).
    # Url must be allowed by the list. Dry (tests, a stand-in): the ask is counted and nothing opens.
    # Returns @{ ok; action (open, front, none); dry; error }.
    param($State, $Sites, [string]$Url = '', [string]$IconPath = '')
    $State.SiteBrowserAsks.count = [int]$State.SiteBrowserAsks.count + 1
    $State.SiteBrowserAsks.at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($Url -and -not (Test-PantheonSiteAllowed -Uri $Url -Sites $Sites)) { return [ordered]@{ ok = $false; action = 'none'; dry = $false; error = 'That address is not on the site list' } }
    $State.SiteBrowserAsks.last = $Url
    $isOpen = Test-PantheonSiteBrowserOpen -State $State
    if (Test-PantheonSiteBrowserDry -Settings $State.Settings) { return [ordered]@{ ok = $true; action = $(if ($isOpen) { 'front' } else { 'open' }); dry = $true; error = '' } }
    if ($isOpen) {
        $State.SiteBrowser.Box.Show = $true
        if ($Url) { [void]$State.SiteBrowser.Box.OpenUrls.Add($Url) }
        return [ordered]@{ ok = $true; action = 'front'; dry = $false; error = '' }
    }
    if ($State.SiteBrowser) { Stop-PantheonSiteBrowser -Browser $State.SiteBrowser; $State.SiteBrowser = $null }
    $plan = Get-PantheonSiteBrowserPlan
    if (-not $plan.ok) { return [ordered]@{ ok = $false; action = 'none'; dry = $false; error = $plan.why } }
    $State.SiteBrowserProblem = ''
    $State.SiteBrowser = Start-PantheonSiteBrowser -Settings $State.Settings -Sites $Sites -FirstUrl $Url -IconPath $IconPath
    return [ordered]@{ ok = $true; action = 'open'; dry = $false; error = '' }
}

# ---- Iris inside Pantheon's own window (2026-12-19) ----
# The owner: "I want the web page to exist inside of pantheon, but also have a button that pops it out like it
# currently is", then "I want it to be the same window as Iris". Iris's window on Pantheon's desktop holds the pages:
# a second WebView2 of Pantheon's own window (Pantheon.Window.psm1), laid over the part of Iris's window the page keeps
# for it, with the same lock as the pop-out window (the shared code above) and the same profile, so sign-ins are
# shared. One of the two holds the pages at a time: "Pop out" moves them to the separate window, "Bring it back" (or
# closing that window) moves them back. Which one Iris opens is the player's choice (Settings > Data and sites).

$script:IrisActs = @('back', 'forward', 'reload', 'home', 'new', 'close', 'select', 'copy', 'offer', 'open', 'ads')
$script:IrisMaxTabs = 20

function Get-PantheonSiteBrowserMode {
    # Where Iris shows the sites: 'inside' (Iris's own window in Pantheon, the default) or 'window' (a window of its
    # own), from <config>\site-browser.json.
    # (2026-12-23, site-browser safe read) As Read-PantheonSiteBrowserConfig reads it.
    param($Settings)
    return [string](Read-PantheonSiteBrowserConfig -Settings $Settings).mode
}

function Set-PantheonSiteBrowserMode {
    # Keeps the choice; returns $false (nothing written) for anything but 'inside' or 'window'. Throws
    # $script:SbConfigHeldText while another program holds site-browser.json (nothing written).
    param($Settings, $Mode)
    if ($Mode -isnot [string] -or @('inside', 'window') -cnotcontains $Mode) { return $false }
    $kept = Read-PantheonSiteBrowserConfig -Settings $Settings -ForSave
    $kept.mode = $Mode
    Save-PantheonSiteBrowserConfig -Settings $Settings -Config $kept
    return $true
}

function Get-PantheonIrisUrls {
    # Addresses carried between the two views, checked again: up to 20, each an https page of a listed site (the home
    # page and anything else left out).
    param($Urls, $Sites)
    $out = @()
    foreach ($u in @($Urls)) {
        if ($out.Count -ge $script:IrisMaxTabs) { break }
        if ($u -isnot [string] -or $u.Length -gt 2048) { continue }
        if (Test-PantheonSiteAllowed -Uri $u -Sites $Sites) { $out += $u }
    }
    return , @($out)
}

function Test-PantheonIrisNumber {
    param($Value)
    return ($null -ne $Value -and $Value -isnot [bool] -and $Value -isnot [string] -and $Value -is [ValueType] -and -not [double]::IsNaN([double]$Value) -and -not [double]::IsInfinity([double]$Value))
}

function ConvertTo-PantheonIrisAsk {
    # The page's answer when Pantheon's window asks how Iris looks now, checked. Returns @{ ok; open; show; rect
    # (@{ x; y; w; h } or $null); vw; vh; acts }. Only true counts as true; a rectangle or size that is not plain numbers
    # within limits is dropped (and then nothing shows); acts are kept only of the known kinds (back, forward, reload,
    # home, new, close, select, copy, offer, open), 20 at most, with a tab number of 0 to 19 and up to 20 addresses.
    param($Value)
    $out = [ordered]@{ ok = $false; open = $false; show = $false; rect = $null; vw = 0; vh = 0; acts = @() }
    if ($null -eq $Value -or $Value -is [string] -or $Value -is [ValueType] -or $Value -is [array]) { return $out }
    $get = { param($o, [string]$n) $p = $o.PSObject.Properties[$n]; if ($p) { $p.Value } else { $null } }
    $out.ok = $true
    $out.open = ((& $get $Value 'open') -eq $true -and (& $get $Value 'open') -is [bool])
    $out.show = ((& $get $Value 'show') -eq $true -and (& $get $Value 'show') -is [bool])
    $vw = & $get $Value 'vw'; $vh = & $get $Value 'vh'
    if ((Test-PantheonIrisNumber $vw) -and (Test-PantheonIrisNumber $vh) -and [double]$vw -ge 100 -and [double]$vw -le 20000 -and [double]$vh -ge 100 -and [double]$vh -le 20000) { $out.vw = [double]$vw; $out.vh = [double]$vh }
    $r = & $get $Value 'rect'
    if ($null -ne $r -and $r -isnot [string] -and $r -isnot [ValueType] -and $r -isnot [array]) {
        $rect = @{}
        foreach ($k in 'x', 'y', 'w', 'h') { $n = & $get $r $k; if ((Test-PantheonIrisNumber $n) -and [Math]::Abs([double]$n) -le 100000) { $rect[$k] = [double]$n } }
        if ($rect.Count -eq 4 -and $rect.w -gt 0 -and $rect.h -gt 0) { $out.rect = $rect }
    }
    if (-not $out.rect -or -not $out.vw) { $out.show = $false }
    # (@(): a list of one comes out of the property as its one item)
    $acts = @(& $get $Value 'acts')
    if ($acts.Count) {
        foreach ($a in $acts) {
            if (@($out.acts).Count -ge 20) { break }
            if ($null -eq $a -or $a -is [string] -or $a -is [ValueType] -or $a -is [array]) { continue }
            $kind = & $get $a 'kind'
            if ($kind -isnot [string] -or $script:IrisActs -cnotcontains $kind) { continue }
            $act = @{ kind = $kind }
            if ($kind -eq 'close' -or $kind -eq 'select') {
                $i = & $get $a 'i'
                if (-not (Test-PantheonIrisNumber $i) -or [double]$i -ne [Math]::Floor([double]$i) -or [double]$i -lt 0 -or [double]$i -ge $script:IrisMaxTabs) { continue }
                $act.i = [int]$i
            }
            if ($kind -eq 'ads') {
                # (ad blocking) "Allow ads on this site" for the chosen tab: only true or false.
                $allow = & $get $a 'allow'
                if ($allow -isnot [bool]) { continue }
                $act.allow = $allow
            }
            if ($kind -eq 'open') {
                # (Iris check) The tab to show of those carried back: a whole number of 0 to 19, else the first.
                $oi = & $get $a 'i'
                if ((Test-PantheonIrisNumber $oi) -and [double]$oi -eq [Math]::Floor([double]$oi) -and [double]$oi -ge 0 -and [double]$oi -lt $script:IrisMaxTabs) { $act.i = [int]$oi }
                $urls = & $get $a 'urls'
                $act.urls = @(@($urls) | Where-Object { $_ -is [string] -and $_.Length -le 2048 } | Select-Object -First $script:IrisMaxTabs)
            }
            $out.acts += , $act
        }
    }
    return $out
}

function Get-PantheonIrisBounds {
    # Where Iris's view goes in Pantheon's window, in the window's own units. Rect: the part of Iris's window the page
    # keeps for it, in CSS pixels from the top left of the page's viewport, which is ViewWidth x ViewHeight CSS pixels;
    # the window's web view is HostWidth x HostHeight units at HostX, HostY. So one CSS pixel is HostWidth / ViewWidth
    # units: the page's text size and the screen's DPI are both in that one number, whatever DPI mode the window runs
    # in. Clipped to the web view. $null when the two scales disagree (a size from before a resize), or under 40 x 40.
    param($Rect, [double]$ViewWidth, [double]$ViewHeight, [int]$HostX = 0, [int]$HostY = 0, [int]$HostWidth, [int]$HostHeight)
    if (-not $Rect -or $ViewWidth -lt 100 -or $ViewHeight -lt 100 -or $HostWidth -lt 1 -or $HostHeight -lt 1) { return $null }
    $sx = $HostWidth / $ViewWidth
    $sy = $HostHeight / $ViewHeight
    if ([Math]::Abs($sx - $sy) -gt 0.05 * [Math]::Max($sx, $sy)) { return $null }
    $x0 = [Math]::Max(0, [Math]::Min($HostWidth, [int][Math]::Round([double]$Rect.x * $sx)))
    $y0 = [Math]::Max(0, [Math]::Min($HostHeight, [int][Math]::Round([double]$Rect.y * $sy)))
    $x1 = [Math]::Max(0, [Math]::Min($HostWidth, [int][Math]::Round(([double]$Rect.x + [double]$Rect.w) * $sx)))
    $y1 = [Math]::Max(0, [Math]::Min($HostHeight, [int][Math]::Round(([double]$Rect.y + [double]$Rect.h) * $sy)))
    if (($x1 - $x0) -lt 40 -or ($y1 - $y0) -lt 40) { return $null }
    return [ordered]@{ x = $HostX + $x0; y = $HostY + $y0; width = $x1 - $x0; height = $y1 - $y0; scale = $sx }
}

function Get-PantheonIrisBox {
    # The table Pantheon's window shares with the helper for Iris's view, or $null (no window: Pantheon is in the
    # normal browser, or a test).
    param($State)
    if (-not $State.Window -or -not $State.Window.Box -or -not $State.Window.Box.ContainsKey('Iris')) { return $null }
    return $State.Window.Box.Iris
}

function Set-PantheonIrisConfig {
    # Hands Iris's view what it needs: the list, the home page and the shared profile folder. Again after the list
    # changed (the home pages showing are loaded again). Returns whether there is a view to hand it to.
    param($State, $Sites)
    $iris = Get-PantheonIrisBox -State $State
    if (-not $iris) { return $false }
    $root = Get-PantheonSiteBrowserDir -Settings $State.Settings
    $profileDir = Join-Path $root 'profile'
    if (-not (Test-Path -LiteralPath $profileDir)) { New-Item -ItemType Directory -Path $profileDir -Force | Out-Null }
    try { [void](Limit-PantheonBrowserCache -ProfileFolder (Join-Path $profileDir 'EBWebView\Default')); $eb = Join-Path $profileDir 'EBWebView'; [void](Clear-PantheonBrowserExtras -Folder $eb); [void](Limit-PantheonBrowserReports -Folder $eb) } catch { }   # (2026-12-25) once a run, before its first view
    $homeDir = Write-PantheonSiteHome -Settings $State.Settings -Sites $Sites
    $iris.Sites = @($Sites)
    $iris.DataFolder = $profileDir
    $iris.HomeFolder = $homeDir
    $iris.HomeHost = $script:SbHomeHost
    $iris.HomeUrl = $script:SbHomeUrl
    if (-not $iris.ContainsKey('StartTrails')) { $iris.StartTrails = [hashtable]::Synchronized(@{}); $iris.Trails = @(); $iris.SelIndex = 0; $iris.StartSel = -1 }
    if ($iris.Configured) { $iris.HomeChanged = $true }
    Initialize-PantheonSiteFilters -Settings $State.Settings -Sites $Sites   # (ad blocking) the guard, before a page opens
    $iris.Configured = $true
    return $true
}

function Get-PantheonSiteBrowserMemo {
    # What the helper remembers of the pop-out between its windows: the pages it held when it closed, and when.
    param($State)
    $m = $State.SiteBrowserAsks
    if (-not $m.PSObject.Properties['backUrls']) { $m | Add-Member -NotePropertyName backUrls -NotePropertyValue @() -Force }
    if (-not $m.PSObject.Properties['backAt']) { $m | Add-Member -NotePropertyName backAt -NotePropertyValue ([long]0) -Force }
    if (-not $m.PSObject.Properties['backTrails']) { $m | Add-Member -NotePropertyName backTrails -NotePropertyValue @() -Force }
    if (-not $m.PSObject.Properties['backSel']) { $m | Add-Member -NotePropertyName backSel -NotePropertyValue 0 -Force }
    return $m
}

function Invoke-PantheonSiteBrowserPopOut {
    # "Pop out" in Iris: its pages (the tabs' addresses the page sends, each checked against the list again) open in
    # the separate window, which comes up, or to the front with them as new tabs. The page has let go of its own view
    # first. Dry (tests, a stand-in): counted, nothing opens. Returns @{ ok; action; dry; error; urls }.
    param($State, $Sites, $Urls, [string]$IconPath = '', [int]$Select = -1)
    $list = Get-PantheonIrisUrls -Urls $Urls -Sites $Sites
    # (Iris check) The tabs' trails come from Iris's view itself (never from the page), the chosen tab from the page.
    $irisBox = Get-PantheonIrisBox -State $State
    $trails = $(if ($irisBox -and $irisBox.ContainsKey('Trails')) { @($irisBox.Trails) } else { @() })
    if ($Select -lt 0 -or $Select -ge $list.Count) { $Select = -1 }
    $State.SiteBrowserAsks.count = [int]$State.SiteBrowserAsks.count + 1
    $State.SiteBrowserAsks.at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $isOpen = Test-PantheonSiteBrowserOpen -State $State
    if (Test-PantheonSiteBrowserDry -Settings $State.Settings) { return [ordered]@{ ok = $true; action = $(if ($isOpen) { 'front' } else { 'open' }); dry = $true; error = ''; urls = $list } }
    if ($isOpen) {
        $sbBox = $State.SiteBrowser.Box
        $sbBox.Show = $true
        Add-PantheonSiteStartTrails -Box $sbBox -Trails $trails -Sites $Sites
        if ($Select -ge 0) { $sbBox.Select = @($sbBox.Urls).Count + $Select }
        foreach ($u in $list) { [void]$sbBox.OpenUrls.Add($u) }
        return [ordered]@{ ok = $true; action = 'front'; dry = $false; error = ''; urls = $list }
    }
    if ($State.SiteBrowser) { Stop-PantheonSiteBrowser -Browser $State.SiteBrowser; $State.SiteBrowser = $null }
    $plan = Get-PantheonSiteBrowserPlan
    if (-not $plan.ok) { return [ordered]@{ ok = $false; action = 'none'; dry = $false; error = $plan.why; urls = $list } }
    $State.SiteBrowserProblem = ''
    $first = $(if ($list.Count) { [string]$list[0] } else { '' })
    $more = @($list | Select-Object -Skip 1)
    $State.SiteBrowser = Start-PantheonSiteBrowser -Settings $State.Settings -Sites $Sites -FirstUrl $first -IconPath $IconPath -MoreUrls $more -Select $Select -Trails $trails
    return [ordered]@{ ok = $true; action = 'open'; dry = $false; error = ''; urls = $list }
}

function Invoke-PantheonSiteBrowserBringBack {
    # "Bring it back": the separate window's pages go back into Iris, and that window closes first (one of the two
    # holds the pages at a time). With no window open, the pages it held when it closed (if any). Returns @{ ok; urls;
    # dry; closed }.
    param($State, $Sites)
    Update-PantheonSiteBrowserState -State $State   # a window closed since the helper's loop last looked: its pages kept first
    $memo = Get-PantheonSiteBrowserMemo -State $State
    if (Test-PantheonSiteBrowserDry -Settings $State.Settings) { return [ordered]@{ ok = $true; urls = @(); dry = $true; closed = $false } }
    $irisBox = Get-PantheonIrisBox -State $State
    if (-not (Test-PantheonSiteBrowserOpen -State $State)) {
        $urls = Get-PantheonIrisUrls -Urls $memo.backUrls -Sites $Sites
        if ($irisBox) { Add-PantheonSiteStartTrails -Box $irisBox -Trails @($memo.backTrails) -Sites $Sites }
        $sel = [int]$memo.backSel
        $memo.backUrls = @(); $memo.backTrails = @()
        return [ordered]@{ ok = $true; urls = $urls; dry = $false; closed = $false; sel = $(if ($sel -ge 0 -and $sel -lt $urls.Count) { $sel } else { 0 }) }
    }
    $sbBox = $State.SiteBrowser.Box
    $urls = Get-PantheonIrisUrls -Urls @($sbBox.Urls) -Sites $Sites
    $trails = @($sbBox.Trails); $sel = [int]$sbBox.SelIndex
    Stop-PantheonSiteBrowser -Browser $State.SiteBrowser
    $State.SiteBrowser = $null
    # The tabs' trails go to Iris's view itself (the page carries only the addresses), and Iris shows the chosen tab.
    if ($sbBox.Trails -and @($sbBox.Trails).Count) { $trails = @($sbBox.Trails) }
    if ($irisBox) { Add-PantheonSiteStartTrails -Box $irisBox -Trails $trails -Sites $Sites }
    $memo.backUrls = @(); $memo.backTrails = @()
    return [ordered]@{ ok = $true; urls = $urls; dry = $false; closed = $true; sel = $(if ($sel -ge 0 -and $sel -lt $urls.Count) { $sel } else { 0 }) }
}

function Update-PantheonSiteBrowserSites {
    # The list changed in Settings: a new home page, and the lock of the open window and of Iris's view follows at once.
    param($State, $Sites)
    $iris = Get-PantheonIrisBox -State $State
    if ($iris -and $iris.Configured) { try { [void](Set-PantheonIrisConfig -State $State -Sites $Sites) } catch { } }
    try { Set-PantheonSiteGuardSites -Sites $Sites } catch { }
    if (-not (Test-PantheonSiteBrowserOpen -State $State)) { return }
    try { [void](Write-PantheonSiteHome -Settings $State.Settings -Sites $Sites) } catch { }
    $State.SiteBrowser.Box.Sites = @($Sites)
    $State.SiteBrowser.Box.HomeChanged = $true
}

function Clear-PantheonSiteBrowserData {
    # "Sign out of all sites": with the window or Iris's view holding pages, it clears their shared profile's data
    # (cookies, storage, cache); with neither, the profile folder is removed. Returns @{ ok; how (cleared, removed,
    # nothing); error }.
    param($State)
    if (Test-PantheonSiteBrowserOpen -State $State) {
        $State.SiteBrowser.Box.ClearData = $true
        return [ordered]@{ ok = $true; how = 'cleared'; error = '' }
    }
    $iris = Get-PantheonIrisBox -State $State
    if ($iris -and $iris.Live) {
        $iris.ClearData = $true
        return [ordered]@{ ok = $true; how = 'cleared'; error = '' }
    }
    $dir = Join-Path (Get-PantheonSiteBrowserDir -Settings $State.Settings) 'profile'
    if (-not (Test-Path -LiteralPath $dir)) { return [ordered]@{ ok = $true; how = 'nothing'; error = '' } }
    try {
        Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction Stop
        return [ordered]@{ ok = $true; how = 'removed'; error = '' }
    } catch {
        return [ordered]@{ ok = $false; how = 'nothing'; error = 'The site browser''s data is still in use. Wait a few seconds after closing it, then try again.' }
    }
}

function Update-PantheonSiteBrowserState {
    # From the helper's loop: a window that was closed or stopped is let go (its error kept for the page, its pages
    # kept for Iris to take back).
    param($State)
    try { Update-PantheonSiteFilterWatch -State $State } catch { Write-Host "Ad blocking: $($_.Exception.Message)" }
    if ($State.SiteBrowser -and $State.SiteBrowser.Box.ContainsKey('BackIn') -and $State.SiteBrowser.Box.BackIn) {
        # (2026-12-20) "Pop back in" in the separate window: it closes, its pages are kept as when it is closed, and
        # Pantheon's window comes forward and asks its page to show Iris with them (irisPopBackIn in site-browser.js).
        $State.SiteBrowser.Box.BackIn = $false
        $why = ''
        if (-not (Get-PantheonIrisBox -State $State)) { $why = 'Pantheon''s own window is not open, so the pages stay here. Open Pantheon, then Iris.' }
        elseif ((Get-PantheonSiteBrowserMode -Settings $State.Settings) -ne 'inside') { $why = 'Iris opens in a window of its own (Settings > Data and sites), so the pages stay here.' }
        if ($why) { $State.SiteBrowser.Box.BackInNote = $why; return }
        Stop-PantheonSiteBrowser -Browser $State.SiteBrowser
        Save-PantheonSiteBrowserMemo -State $State
        $State.Window.Box.Show = $true
        $State.Window.Box.IrisBackIn = $true
        return
    }
    if (-not $State.SiteBrowser -or -not $State.SiteBrowser.Box.Ended) { return }
    if ($State.SiteBrowser.Box.Error) { $State.SiteBrowserProblem = 'The site browser stopped: ' + [string]$State.SiteBrowser.Box.Error; Write-Host $State.SiteBrowserProblem }
    Save-PantheonSiteBrowserMemo -State $State
}

function Save-PantheonSiteBrowserMemo {
    # The separate window's pages (its tabs, trails and chosen tab) kept for Iris to take back, and the window let go.
    param($State)
    $memo = Get-PantheonSiteBrowserMemo -State $State
    $memo.backUrls = @(@($State.SiteBrowser.Box.Urls) | Where-Object { $_ -is [string] } | Select-Object -First $script:IrisMaxTabs)
    $memo.backTrails = @($State.SiteBrowser.Box.Trails)
    $memo.backSel = [int]$State.SiteBrowser.Box.SelIndex
    $memo.backAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    try { $State.SiteBrowser.Shell.Dispose(); $State.SiteBrowser.Runspace.Dispose() } catch { }
    $State.SiteBrowser = $null
}

function Get-PantheonSiteBrowserStatus {
    param($State)
    $plan = Get-PantheonSiteBrowserPlan
    $iris = Get-PantheonIrisBox -State $State
    $memo = Get-PantheonSiteBrowserMemo -State $State
    return [ordered]@{
        open      = (Test-PantheonSiteBrowserOpen -State $State)
        available = [bool]$plan.ok
        why       = [string]$plan.why
        dry       = (Test-PantheonSiteBrowserDry -Settings $State.Settings)
        asks      = [int]$State.SiteBrowserAsks.count
        problem   = [string]$State.SiteBrowserProblem
        clearedAt = $(if ($State.SiteBrowser) { [long]$State.SiteBrowser.Box.ClearedAt } elseif ($iris) { [long]$iris.ClearedAt } else { 0 })
        mode      = (Get-PantheonSiteBrowserMode -Settings $State.Settings)
        inside    = [bool]($iris -and $plan.ok)   # Iris's view can show inside Pantheon's own window
        backAt    = [long]$memo.backAt
        adblock   = [bool](Get-PantheonSiteFilterConfig -Settings $State.Settings).on
        configNote = (Get-PantheonSiteBrowserConfigNote -Settings $State.Settings)   # (2026-12-23) site-browser.json mended in this run
    }
}

# ---- Ads and trackers (2026-12-19, the owner: "Iris needs every method of blocking ads to be added") ----
# Both views of the site browser share one guard (helper/PantheonAdFilter.cs, compiled here at run time): every request a
# page, its frames and its workers make is checked in WebView2's WebResourceRequested (a hash of the host's label
# suffixes and a token of each rule, in compiled code, on the view's own thread) and an ad's or tracker's answered with
# an empty 204 (a frame: 403); ad frames, ad pop-ups and redirects to ad hosts are stopped; the lists' element-hiding
# rules hide what is left (helper/iris-cosmetic.js). The lists are EasyList, EasyPrivacy and uBlock Origin's "unbreak"
# (its exceptions), with Peter Lowe's list as a choice, downloaded by the helper to each PC (never in the repository:
# their licences ask for attribution and share-alike), at most once a day; a built-in list of well-known ad and
# tracker hosts (written for Pantheon) covers the first start and an offline PC.
# Writes: <PANTHEON_HOME>\site-browser\filters\<list>.txt (and .prev, the copy before), filters.json (when, how big,
#         the list's version, its rules); the switches in <config>\site-browser.json; each download in the request log.
# Sends:  a plain GET of each list's address (client name "Pantheon"), nothing else.
# Tests:  PANTHEON_SITE_FILTERS: a folder of <list>.txt files read instead of the web (a missing one fails as a
#         download would), or 'off' (no downloads). With PANTHEON_NO_AUTODATA=1 or a dry run nothing is downloaded either.

$script:SbFilterLists = @(
    [ordered]@{ id = 'easylist'; name = 'EasyList'; url = 'https://easylist.to/easylist/easylist.txt'; on = $true; what = 'ads'
        licence = 'GPL v3 or CC BY-SA 3.0 (the EasyList authors, easylist.to)' },
    [ordered]@{ id = 'easyprivacy'; name = 'EasyPrivacy'; url = 'https://easylist.to/easylist/easyprivacy.txt'; on = $true; what = 'trackers'
        licence = 'GPL v3 or CC BY-SA 3.0 (the EasyList authors, easylist.to)' },
    [ordered]@{ id = 'unbreak'; name = 'uBlock filters: Unbreak'; url = 'https://ublockorigin.github.io/uAssets/filters/unbreak.txt'; on = $true; what = 'fixes for pages the lists break'
        licence = 'GPL v3 (uBlock Origin''s uAssets)' },
    [ordered]@{ id = 'peterlowe'; name = 'Peter Lowe''s list'; url = 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext'; on = $false; what = 'ad and tracker hosts'
        licence = 'No licence stated; its page (pgl.yoyo.org/adservers) lets anyone combine it with other lists and republish it' }
)
$script:SbFilterDayMs = 86400000
$script:SbFilterRetryMs = 3600000      # a failed download is tried again an hour later at the earliest
$script:SbFilterMaxBytes = 12MB
$script:SbFilterJob = $null
$script:SbAllowRetryAt = 0L      # (2026-12-23) the guard's allow list not saved (site-browser.json held): tried again from then
$script:SbAllowRetryMs = 5000
$script:SbFilterState = @{ built = $false; builtAt = [long]0; problem = ''; loaded = @(); lastUpdateAt = [long]0; force = $false; savedAllow = -1; used = $false; listsKey = '' }

# The built-in list: well-known ad, tracker and analytics hosts, written for Pantheon (not copied from a list), for the
# first start and an offline PC. Hosts only: a page's own parts are never blocked by it.
$script:SbBuiltInFilters = @'
! Pantheon's built-in list (2026-12-19): well-known ad, tracker and analytics hosts.
||doubleclick.net^
||googlesyndication.com^
||googleadservices.com^
||googletagservices.com^
||google-analytics.com^
||googletagmanager.com^
||adservice.google.com^
||pagead2.googlesyndication.com^
||imasdk.googleapis.com^
||amazon-adsystem.com^
||adnxs.com^
||adsrvr.org^
||rubiconproject.com^
||pubmatic.com^
||openx.net^
||casalemedia.com^
||indexww.com^
||criteo.com^
||criteo.net^
||taboola.com^
||outbrain.com^
||scorecardresearch.com^
||quantserve.com^
||quantcount.com^
||moatads.com^
||adform.net^
||smartadserver.com^
||teads.tv^
||yieldmo.com^
||sharethrough.com^
||33across.com^
||lijit.com^
||sovrn.com^
||media.net^
||contextweb.com^
||adroll.com^
||bidswitch.net^
||mathtag.com^
||demdex.net^
||everesttech.net^
||krxd.net^
||bluekai.com^
||exelator.com^
||turn.com^
||rlcdn.com^
||agkn.com^
||adsafeprotected.com^
||doubleverify.com^
||serving-sys.com^
||adition.com^
||yieldlab.net^
||adkernel.com^
||gumgum.com^
||kargo.com^
||triplelift.com^
||3lift.com^
||onetag-sys.com^
||sonobi.com^
||connatix.com^
||primis.tech^
||aniview.com^
||springserve.com^
||spotxchange.com^
||adlightning.com^
||confiant-integrations.net^
||hotjar.com^
||mouseflow.com^
||fullstory.com^
||crazyegg.com^
||clarity.ms^
||newrelic.com^
||nr-data.net^
||chartbeat.com^
||chartbeat.net^
||parsely.com^
||mixpanel.com^
||segment.io^
||amplitude.com^
||heap.io^
||branch.io^
||adjust.com^
||appsflyer.com^
||kochava.com^
||omtrdc.net^
||2o7.net^
||quantummetric.com^
||permutive.com^
||permutive.app^
||id5-sync.com^
||liveintent.com^
||lotame.com^
||crwdcntrl.net^
||tapad.com^
||zeotap.com^
||cootlogix.com^
||btloader.com^
||fundingchoicesmessages.google.com^
||ads-twitter.com^
||analytics.twitter.com^
||static.ads-twitter.com^
||connect.facebook.net^
||ads.linkedin.com^
||px.ads.linkedin.com^
||snap.licdn.com^
||bat.bing.com^
||ads.reddit.com^
||redditstatic.com/ads/
||analytics.tiktok.com^
||ads.pubmatic.com^
||nitropay.com^
||nitroplay.com^
||playwire.com^
||venatus.com^
||venatusmedia.com^
||adinplay.com^
||ezoic.net^
||ezojs.com^
||mediavine.com^
||adthrive.com^
||raptive.com^
||freestar.com^
||pub.network^
||snigelweb.com^
||adngin.com^
||setupad.net^
||youtube.com/api/stats/ads^
||youtube.com/pagead/
||youtube.com/ptracking^
||youtube-nocookie.com/api/stats/ads^
||youtube-nocookie.com/pagead/
||googlevideo.com/ptracking^
##.adsbygoogle
##ins.adsbygoogle
##[id^="google_ads_iframe"]
##[id^="div-gpt-ad"]
##.ad-slot
##.ad-container
##.ad-banner
##.advertisement
'@

# ---- (2026-12-23, site-browser safe read) site-browser.json holds the player's own choices: where Iris opens, the
# ad-blocking switch, the lists switched off and up to 200 sites where ads are allowed. Every change is read-change-save,
# and any read that failed (a file held by another program, cut short, damaged) used to read as the defaults: the next
# change then wrote the defaults with that one change, and the rest was gone without a word. Now:
#  - no file: the defaults (nothing was chosen yet);
#  - a file that cannot be read as JSON (cut short, zeros, not an object): kept aside under a dated name
#    (site-browser.broken-<stamp>.json), its .prev put back when that reads, else the defaults; the page says so in one
#    sentence for this run (Get-PantheonSiteBrowserConfigNote);
#  - a file another program holds: tried again for a moment (Read-PantheonFileSteady), then the last good reading of this
#    run is given (else the defaults, the stricter side: see below), and a save is refused in plain words ($script:SbConfigHeldText):
#    a failed read is never the base of a save. A refused save of the guard's allow list leaves the guard as it is in
#    memory, and is tried again later (Update-PantheonSiteFilterWatch).
# Written by Write-PantheonJsonFile: in one step, the file it replaces kept as .prev.
$script:SbConfigLast = @{}   # path -> the last good reading of this run (a table as Read-PantheonSiteBrowserConfig gives)
$script:SbConfigNote = @{}
# (2026-12-23, Iris's reading of cb4596c6) Held with no good reading yet in this run: the stricter side (blocking on, no
# allowed sites, the defaults), never the older .prev, which may be looser; the guard filled from it is marked
# ($script:SbGuardStrict) and read again at the next watch, and what it held is never saved over the file.
$script:SbConfigStrict = @{}   # path -> $true while the last reading of it was the strict stand-in
$script:SbGuardStrict = $false   # path -> the sentence for the page when that file had to be mended in this run
$script:SbConfigHeldText = 'The site browser''s settings could not be saved just now: another program has its settings file open. Try again in a moment.'

function Get-PantheonSiteBrowserConfigNote {
    # The sentence for the page when site-browser.json had to be mended in this run ('' when not).
    param($Settings)
    $path = Join-Path $Settings.ConfigRoot 'site-browser.json'
    return [string]$(if ($script:SbConfigNote.ContainsKey($path)) { $script:SbConfigNote[$path] } else { '' })
}

function Read-PantheonSiteBrowserConfigText {
    # One file: @{ state = 'none' | 'good' | 'bad' | 'busy'; saved }.
    param([string]$Path)
    $text = $null
    try { $text = Read-PantheonFileSteady -Path $Path }
    catch {
        # (one catch clause, the kind asked inside) refused past the tries (held; a folder in its place): busy, never bad
        $ex = $_.Exception.GetBaseException()
        if ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException]) { return @{ state = 'busy'; saved = $null } }
        return @{ state = 'bad'; saved = $null }
    }
    if ($null -eq $text) { return @{ state = 'none'; saved = $null } }
    $saved = $null
    try { $saved = $text | ConvertFrom-Json } catch { return @{ state = 'bad'; saved = $null } }
    if (-not ($saved -is [System.Management.Automation.PSCustomObject])) { return @{ state = 'bad'; saved = $null } }
    return @{ state = 'good'; saved = $saved }
}

function Read-PantheonSiteBrowserConfig {
    # <config>\site-browser.json as a table: mode, and adblock { on, lists { id: bool }, allow [hosts] } (see above for
    # a file that is not there, cannot be read, or is held). -ForSave: throws $script:SbConfigHeldText when what it would
    # give is not the file's own (held), so no save is made on it.
    param($Settings, [switch]$ForSave)
    $path = Join-Path $Settings.ConfigRoot 'site-browser.json'; $prev = $path + '.prev'
    $main = Read-PantheonSiteBrowserConfigText -Path $path
    $keep = { param($t) $script:SbConfigLast[$path] = ($t | ConvertTo-Json -Depth 5 -Compress); [void]$script:SbConfigStrict.Remove($path); return (& $give) }
    $give = { return (ConvertTo-PantheonSiteBrowserConfig -Saved ($script:SbConfigLast[$path] | ConvertFrom-Json)) }   # a copy each time: a change made to it before a save that fails is not kept
    if ($main.state -eq 'good') { return (& $keep (ConvertTo-PantheonSiteBrowserConfig -Saved $main.saved)) }
    if ($main.state -eq 'none') { [void]$script:SbConfigStrict.Remove($path); return (ConvertTo-PantheonSiteBrowserConfig -Saved $null) }
    $held = {
        if ($ForSave) { throw $script:SbConfigHeldText }
        if ($script:SbConfigLast.ContainsKey($path)) { return (& $give) }
        $script:SbConfigStrict[$path] = $true
        return (ConvertTo-PantheonSiteBrowserConfig -Saved $null)
    }
    if ($main.state -eq 'busy') { return (& $held) }
    # Damaged: copied aside, then the .prev put in its place in one step when it reads (else the damaged file removed):
    # the file is never left missing while a good .prev is there.
    $p = Read-PantheonSiteBrowserConfigText -Path $prev
    if ($p.state -eq 'busy') { return (& $held) }
    $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss', [System.Globalization.CultureInfo]::InvariantCulture)
    $dir = Split-Path -Parent $path
    $aside = "site-browser.broken-$stamp.json"; $n = 1
    while ([System.IO.File]::Exists((Join-Path $dir $aside))) { $n++; $aside = "site-browser.broken-$stamp-$n.json" }
    try {
        [System.IO.File]::Copy($path, (Join-Path $dir $aside), $false)
        if ($p.state -eq 'good') {
            $part = $path + '.' + [guid]::NewGuid().ToString('N').Substring(0, 12) + '.part'
            try {
                [System.IO.File]::Copy($prev, $part, $true)
                for ($i = 1; ; $i++) {
                    # (the .prev kept as it is: Write-PantheonJsonFile would put the damaged file there) tried again for a
                    # moment while the file is held or opened just then; one catch clause, the kind asked inside
                    try { Move-PantheonFileIntoPlace -Part $part -Path $path; break }
                    catch { $ex = $_.Exception.GetBaseException(); if ($i -ge 10 -or -not ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }; Start-Sleep -Milliseconds 20 }
                }
            }
            finally { if ([System.IO.File]::Exists($part)) { try { [System.IO.File]::Delete($part) } catch { } } }
            $script:SbConfigNote[$path] = "The site browser's settings file could not be read, so Pantheon went back to the copy saved before your last change (the unreadable file is kept as $aside in Pantheon's settings folder)."
            return (& $keep (ConvertTo-PantheonSiteBrowserConfig -Saved $p.saved))
        }
        [System.IO.File]::Delete($path)
        $script:SbConfigNote[$path] = "The site browser's settings file could not be read and there was no good copy before it, so the site browser is using its default settings (the unreadable file is kept as $aside in Pantheon's settings folder)."
        return (& $keep (ConvertTo-PantheonSiteBrowserConfig -Saved $null))
    } catch {
        # Nothing could be put right (the folder or a file in use): left as it is, and taken as held.
        if ($_.Exception.Message -ceq $script:SbConfigHeldText) { throw }
        return (& $held)
    }
}

function ConvertTo-PantheonSiteBrowserConfig {
    # A saved site-browser.json (as ConvertFrom-Json gives it; $null: none) as the table Read-PantheonSiteBrowserConfig gives.
    param($Saved)
    $out = [ordered]@{ mode = 'inside'; adblock = [ordered]@{ on = $true; lists = [ordered]@{}; allow = @() } }
    if ($null -eq $Saved) { return $out }
    $saved = $Saved
    try {
        if ($saved.PSObject.Properties['mode'] -and @('inside', 'window') -contains [string]$saved.mode) { $out.mode = [string]$saved.mode }
        $ab = $(if ($saved.PSObject.Properties['adblock']) { $saved.adblock } else { $null })
        if ($ab -and $ab -isnot [string] -and $ab -isnot [ValueType]) {
            if ($ab.PSObject.Properties['on'] -and $ab.on -is [bool]) { $out.adblock.on = $ab.on }
            if ($ab.PSObject.Properties['lists'] -and $ab.lists -and $ab.lists -isnot [string] -and $ab.lists -isnot [ValueType]) {
                foreach ($l in $script:SbFilterLists) { $pr = $ab.lists.PSObject.Properties[$l.id]; if ($pr -and $pr.Value -is [bool]) { $out.adblock.lists[$l.id] = $pr.Value } }
            }
            if ($ab.PSObject.Properties['allow']) { $out.adblock.allow = @(@($ab.allow) | Where-Object { $_ -is [string] } | ForEach-Object { Get-PantheonSiteCleanHost $_ } | Where-Object { $_ } | Select-Object -Unique -First 200) }
        }
    } catch { }
    return $out
}

Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move (Move-PantheonSiteBrowserOneStep)
function Move-PantheonSiteBrowserOneStep {
    # (2026-12-23, one-step writers) -From put in -To's place in one step: Windows' replacing move (MoveFileEx with
    # replace-existing, through Microsoft.VisualBasic's FileSystem.MoveFile), also when there is no file yet. File.Replace
    # is two steps for anyone looking (the old file renamed away, then the new one in), and left no file for a moment at
    # nearly every write (see Move-PantheonFileIntoPlace, Pantheon.Account.psm1). With -Prev, the file it replaces is
    # copied there first. A copy or move refused while someone has the file open (5, 32) is tried again, 10 times
    # about 50 ms apart, unevenly (2026-12-27): five even waits were at times all met by whatever looks at the file.
    param([string]$From, [string]$To, [string]$Prev = '')
    for ($i = 1; ; $i++) {
        try {
            if ($Prev -and [System.IO.File]::Exists($To)) { [System.IO.File]::Copy($To, $Prev, $true) }
            [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($From, $To, $true); return
        }
        catch {
            # (one catch clause, the kind asked inside: see the code rule in Test-Pantheon.ps1)
            $ex = $_.Exception.GetBaseException()
            if ($i -ge 10 -or -not ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }
            Start-Sleep -Milliseconds (Get-Random -Minimum 10 -Maximum 91)
        }
    }
}
function Save-PantheonSiteBrowserConfig {
    # Written whole (a temporary file, then put in place), so a crash leaves the old file or the new one.
    # (2026-12-23, site-browser safe read) By Write-PantheonJsonFile: in one step, the old file kept as .prev. A file
    # another program holds past its waits throws $script:SbConfigHeldText (nothing written).
    param($Settings, $Config)
    $path = Join-Path $Settings.ConfigRoot 'site-browser.json'
    try { Write-PantheonJsonFile -Path $path -Json ($Config | ConvertTo-Json -Depth 5) }
    catch {
        $ex = $_.Exception.GetBaseException()
        if ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException]) { throw $script:SbConfigHeldText }
        throw
    }
    $script:SbConfigLast[$path] = ($Config | ConvertTo-Json -Depth 5 -Compress)
}

function Get-PantheonSiteCleanHost {
    # A host as the switches keep it: lower case, "www." left off, a public DNS name; '' otherwise.
    param($Value)
    if ($Value -isnot [string]) { return '' }
    $h = $Value.Trim().ToLowerInvariant().TrimEnd('.')
    if ($h.StartsWith('www.')) { $h = $h.Substring(4) }
    if (-not (Test-PantheonSiteHostName $h)) { return '' }
    return $h
}

function Get-PantheonSiteFilterConfig {
    # The ad-blocking switches: @{ on; lists (id -> on, every list given); allow (hosts) }.
    param($Settings)
    $c = (Read-PantheonSiteBrowserConfig -Settings $Settings).adblock
    $lists = [ordered]@{}
    foreach ($l in $script:SbFilterLists) { $lists[$l.id] = $(if ($c.lists.Contains($l.id)) { [bool]$c.lists[$l.id] } else { [bool]$l.on }) }
    return [ordered]@{ on = [bool]$c.on; lists = $lists; allow = @($c.allow) }
}

function Set-PantheonSiteFilterConfig {
    # Changes from Settings: { on (bool), lists { id: bool }, allow [hosts] } (each optional). Returns @{ ok; error };
    # nothing is written when anything sent is not of its kind.
    param($Settings, $Changes)
    if ($null -eq $Changes -or $Changes -is [string] -or $Changes -is [ValueType] -or $Changes -is [array]) { return @{ ok = $false; error = 'Send an object' } }
    $get = { param([string]$n) $p = $Changes.PSObject.Properties[$n]; if ($p) { , $p.Value } else { $null } }
    # (2026-12-23, site-browser safe read) held: refused in plain words, nothing written, the guard as it is
    $all = $null
    try { $all = Read-PantheonSiteBrowserConfig -Settings $Settings -ForSave } catch { if ($_.Exception.Message -ceq $script:SbConfigHeldText) { return @{ ok = $false; held = $true; error = $script:SbConfigHeldText } }; throw }
    $on = & $get 'on'
    if ($null -ne $on) { if ($on -isnot [bool]) { return @{ ok = $false; error = 'on is true or false' } }; $all.adblock.on = $on }
    $lists = & $get 'lists'
    if ($null -ne $lists) {
        if ($lists -is [string] -or $lists -is [ValueType] -or $lists -is [array]) { return @{ ok = $false; error = 'lists is an object' } }
        foreach ($pr in $lists.PSObject.Properties) {
            if (-not ($script:SbFilterLists | Where-Object { $_.id -ceq $pr.Name })) { return @{ ok = $false; error = 'No list called ' + $pr.Name } }
            if ($pr.Value -isnot [bool]) { return @{ ok = $false; error = 'A list is on (true) or off (false)' } }
            $all.adblock.lists[$pr.Name] = $pr.Value
        }
    }
    $allow = & $get 'allow'
    if ($null -ne $allow) {
        $hosts = @()
        foreach ($h in @($allow)) { $c = Get-PantheonSiteCleanHost $h; if (-not $c) { return @{ ok = $false; error = 'Each site is a host name, such as wiki.warframe.com' } }; if ($hosts -notcontains $c) { $hosts += $c } }
        if ($hosts.Count -gt 200) { return @{ ok = $false; error = 'Up to 200 sites' } }
        $all.adblock.allow = $hosts
    }
    # (Iris's reading of cb4596c6) the guard filled from the strict stand-in: sites allowed in it since are kept with the file's
    $guardNow = Get-PantheonSiteGuard
    if ($script:SbGuardStrict -and $guardNow -and $null -eq $allow) { $all.adblock.allow = @(@($all.adblock.allow) + @($guardNow.AllowedSites) | Select-Object -Unique) }
    try { Save-PantheonSiteBrowserConfig -Settings $Settings -Config $all } catch { if ($_.Exception.Message -ceq $script:SbConfigHeldText) { return @{ ok = $false; held = $true; error = $script:SbConfigHeldText } }; throw }
    $guard = Get-PantheonSiteGuard
    if ($guard) {
        $cfg = Get-PantheonSiteFilterConfig -Settings $Settings
        $guard.On = [bool]$cfg.on
        $guard.SetAllowed([string[]]@($cfg.allow))
        $script:SbFilterState.savedAllow = $guard.AllowVersion
        $script:SbGuardStrict = $false
    }
    return @{ ok = $true; error = '' }
}

function Initialize-PantheonSiteFilterType {
    # The filter's compiled code, once a process (Add-Type, as the helper's other .cs files). True when it is there.
    if ('Pantheon.AdGuard' -as [type]) { return $true }
    try { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonAdFilter.cs'), $script:SbUtf8)) -Language CSharp -ErrorAction Stop } catch { if (-not ('Pantheon.AdGuard' -as [type])) { return $false } }
    return [bool]('Pantheon.AdGuard' -as [type])
}

function Initialize-PantheonWindowCoverType {
    # (Iris check: CPU) WindowCover's compiled code (helper\PantheonCover.cs), once a process, before a window that runs
    # site pages starts. True when it is there; without it a window is never counted as covered (only minimised).
    if ('Pantheon.WindowCover' -as [type]) { return $true }
    try { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonCover.cs'), $script:SbUtf8)) -Language CSharp -ErrorAction Stop } catch { }
    return [bool]('Pantheon.WindowCover' -as [type])
}

function Test-PantheonWindowCovered {
    # (Iris check, 2026-12-19: covering Pantheon with another program never paused its site pages; only minimising did)
    # Whether a window of Pantheon's that shows site pages counts as covered. OnScreen: the window is shown and not
    # minimised (Windows Forms' own view). Flags: WindowCover.Look's answer (-1: not known, as when the compiled code is
    # missing). Covered: off screen; or wholly behind other windows; or another program's window in front (or none).
    # Not covered: one of Pantheon's own windows in front (its other window, a dialog of its own or of its web view's;
    # its overlay never takes the front) with this one not wholly behind it; or nothing known.
    param([bool]$OnScreen, [int]$Flags = -1)
    if (-not $OnScreen) { return $true }
    if ($Flags -lt 0) { return $false }
    if ($Flags -band 8) { return $true }
    if ($Flags -band 4) { return $true }
    if ($Flags -band 1) { return $false }
    return $true
}

function Step-PantheonWindowAway {
    # One look at a window's covered state over time: covered for AfterSeconds in a row counts as away (its site pages
    # are hidden, a still picture shown in their place, and suspended 5 s later: Update-SbSuspend); uncovered is back at
    # once. Since: when the covering began ([DateTime]::MinValue: not covered). Returns @{ since; away }.
    param([bool]$Covered, [DateTime]$Since, [DateTime]$Now, [double]$AfterSeconds = 5)
    if (-not $Covered) { return @{ since = [DateTime]::MinValue; away = $false } }
    if ($Since -eq [DateTime]::MinValue -or $Since -gt $Now) { $Since = $Now }
    return @{ since = $Since; away = (($Now - $Since).TotalSeconds -ge $AfterSeconds) }
}

function Get-PantheonSiteGuard {
    $type = 'Pantheon.AdGuard' -as [type]
    if (-not $type) { return $null }
    return $type::Shared
}

function Get-PantheonSiteFilterHosts {
    # The listed sites' hosts ("www." left off), for the guard: never blocked as a whole host, and the sites whose own
    # element-hiding rules the pages get.
    param($Sites)
    return [string[]]@(foreach ($s in @($Sites)) { $b = Get-PantheonSiteBase -Url (Get-PantheonSiteUrlOf $s); if ($b) { $b } })
}

function Set-PantheonSiteGuardSites {
    param($Sites)
    $g = Get-PantheonSiteGuard
    if ($g) { $g.SetSites((Get-PantheonSiteFilterHosts -Sites $Sites)) }
}

function Initialize-PantheonSiteFilters {
    # Called when Iris or the pop-out window is about to show pages: the guard is made at once with the built-in list
    # (and the switches), so the first page is already checked; the downloaded lists follow from the helper's loop.
    param($Settings, $Sites)
    $script:SbFilterState.used = $true
    if (-not (Initialize-PantheonSiteFilterType)) { $script:SbFilterState.problem = 'The ad blocking code could not be compiled on this PC.'; return }
    $g = [Pantheon.AdGuard]::Shared
    $cfg = Get-PantheonSiteFilterConfig -Settings $Settings
    $g.On = [bool]$cfg.on
    $g.SetAllowed([string[]]@($cfg.allow))
    $script:SbGuardStrict = $script:SbConfigStrict.ContainsKey((Join-Path $Settings.ConfigRoot 'site-browser.json'))
    $g.SetSites((Get-PantheonSiteFilterHosts -Sites $Sites))
    if ($script:SbFilterState.savedAllow -lt 0) { $script:SbFilterState.savedAllow = $g.AllowVersion }
    if (-not $g.Filter) { $g.Filter = [Pantheon.AdFilter]::Build(@($script:SbBuiltInFilters)) }
    if (-not $g.Template) { $g.Template = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'iris-cosmetic.js'), $script:SbUtf8) }
}

function Get-PantheonSiteFilterDir { param($Settings) return (Join-Path (Get-PantheonSiteBrowserDir -Settings $Settings) 'filters') }

function Test-PantheonSiteFilterText {
    # Whether a downloaded list looks like one: text, no web page, at least 50 rules. '' when it does, else why not.
    param([string]$Text)
    if (-not $Text -or $Text.Length -lt 200) { return 'empty' }
    $head = $Text.Substring(0, [Math]::Min(2000, $Text.Length))
    if ($head -match '(?i)<!doctype html|<html[\s>]|<head[\s>]|<body[\s>]') { return 'a web page, not a list' }
    $rules = 0
    foreach ($line in $Text.Split("`n")) { $l = $line.Trim(); if ($l -and $l[0] -ne '!' -and $l[0] -ne '[' -and $l[0] -ne '#') { $rules++; if ($rules -ge 50) { return '' } } }
    return 'fewer than 50 rules'
}

function Read-PantheonSiteFilterMeta {
    param($Settings)
    $path = Join-Path (Get-PantheonSiteFilterDir -Settings $Settings) 'filters.json'
    $out = @{}
    if (-not (Test-Path -LiteralPath $path)) { return $out }
    try {
        $j = [System.IO.File]::ReadAllText($path, $script:SbUtf8) | ConvertFrom-Json
        foreach ($pr in $j.PSObject.Properties) { if ($pr.Value -and $pr.Value -isnot [string] -and $pr.Value -isnot [ValueType]) { $out[$pr.Name] = $pr.Value } }
    } catch { }
    return $out
}

function Save-PantheonSiteFilterMeta {
    param($Settings, $Meta)
    $dir = Get-PantheonSiteFilterDir -Settings $Settings
    $path = Join-Path $dir 'filters.json'
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, ($Meta | ConvertTo-Json -Depth 4), $script:SbUtf8)
    Move-PantheonSiteBrowserOneStep -From $tmp -To $path   # (2026-12-23) in one step
}

function Save-PantheonSiteFilterText {
    # A good list put in place whole: <id>.txt.tmp, then it replaces <id>.txt, whose old copy becomes <id>.txt.prev.
    param([string]$Dir, [string]$Id, [string]$Text)
    $path = Join-Path $Dir ($Id + '.txt')
    $tmp = $path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $Text, $script:SbUtf8)
    Move-PantheonSiteBrowserOneStep -From $tmp -To $path -Prev ($path + '.prev')   # (2026-12-23) in one step
}

function Get-PantheonSiteFilterSource {
    # Where the lists come from: 'web', a test folder, or 'off'.
    param($Settings)
    $o = [string]$env:PANTHEON_SITE_FILTERS
    if ($o -eq 'off') { return 'off' }
    if ($o -eq 'web') { return 'web' }   # (checks by hand: the real lists, whatever else is switched off)
    if ($o) { return $o }
    if ($env:PANTHEON_NO_AUTODATA -eq '1' -or $Settings.DryRun) { return 'off' }
    return 'web'
}

function Invoke-PantheonSiteFilterFetch {
    # One list: a plain GET of its address (client name "Pantheon", 30 s, 12 MB at most), or its file in a test folder.
    # Returns @{ ok; text; bytes; problem; url }.
    param($List, [string]$Source)
    $out = @{ ok = $false; text = ''; bytes = [long]0; problem = ''; url = [string]$List.url }
    try {
        if ($Source -ne 'web') {
            $f = Join-Path $Source ([string]$List.id + '.txt')
            $out.url = 'file:' + [string]$List.id + '.txt'
            if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { $out.problem = 'not there'; return $out }
            $out.text = [System.IO.File]::ReadAllText($f, $script:SbUtf8)
        } else {
            [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
            $req = [System.Net.HttpWebRequest]::Create([string]$List.url)
            $req.Method = 'GET'; $req.UserAgent = 'Pantheon'; $req.Timeout = 30000; $req.ReadWriteTimeout = 30000
            $req.AutomaticDecompression = [System.Net.DecompressionMethods]::GZip -bor [System.Net.DecompressionMethods]::Deflate
            $resp = $req.GetResponse()
            try {
                $stream = $resp.GetResponseStream()
                $mem = New-Object System.IO.MemoryStream
                $buf = New-Object byte[] 65536
                while (($n = $stream.Read($buf, 0, $buf.Length)) -gt 0) { $mem.Write($buf, 0, $n); if ($mem.Length -gt $script:SbFilterMaxBytes) { throw 'larger than 12 MB' } }
                $out.text = $script:SbUtf8.GetString($mem.ToArray())
            } finally { $resp.Close() }
        }
        $out.bytes = [long]$script:SbUtf8.GetByteCount($out.text)
        $why = Test-PantheonSiteFilterText -Text $out.text
        if ($why) { $out.problem = $why; $out.text = ''; return $out }
        $out.ok = $true
    } catch { $out.problem = $_.Exception.Message; $out.text = '' }
    return $out
}

function Read-PantheonSiteFilterTexts {
    # The lists that are on, as kept on this PC: each from <id>.txt, or its .prev when that is broken or missing.
    # Returns @{ texts; loaded (@{ id; from: file, prev, none }) }.
    param($Settings)
    $dir = Get-PantheonSiteFilterDir -Settings $Settings
    $cfg = Get-PantheonSiteFilterConfig -Settings $Settings
    $texts = @(); $loaded = @()
    foreach ($l in $script:SbFilterLists) {
        if (-not $cfg.lists[$l.id]) { continue }
        $from = 'none'
        foreach ($kind in @('file', 'prev')) {
            $f = Join-Path $dir ([string]$l.id + $(if ($kind -eq 'file') { '.txt' } else { '.txt.prev' }))
            if (-not (Test-Path -LiteralPath $f -PathType Leaf)) { continue }
            try { $tx = [System.IO.File]::ReadAllText($f, $script:SbUtf8) } catch { continue }
            if (Test-PantheonSiteFilterText -Text $tx) { continue }
            $texts += $tx; $from = $kind; break
        }
        $loaded += @{ id = $l.id; from = $from }
    }
    return @{ texts = $texts; loaded = $loaded }
}

function Update-PantheonSiteFilterLists {
    # The lists that are on and due (a day old, or Force), downloaded and put in place when good; a failed one is left
    # as it was and not tried again for an hour. Returns the request log lines to write (@{ url; ok; bytes; problem }).
    param($Settings, [switch]$Force, [long]$NowMs)
    $source = Get-PantheonSiteFilterSource -Settings $Settings
    if ($source -eq 'off') { return @() }
    $dir = Get-PantheonSiteFilterDir -Settings $Settings
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $cfg = Get-PantheonSiteFilterConfig -Settings $Settings
    $meta = Read-PantheonSiteFilterMeta -Settings $Settings
    $log = @()
    foreach ($l in $script:SbFilterLists) {
        if (-not $cfg.lists[$l.id]) { continue }
        $m = $meta[$l.id]
        $got = [long]$(if ($m -and $m.PSObject.Properties['fetchedAt']) { $m.fetchedAt } else { 0 })
        $tried = [long]$(if ($m -and $m.PSObject.Properties['triedAt']) { $m.triedAt } else { 0 })
        $have = Test-Path -LiteralPath (Join-Path $dir ([string]$l.id + '.txt'))
        if (-not $Force -and $have -and ($NowMs - $got) -lt $script:SbFilterDayMs) { continue }
        if (-not $Force -and ($NowMs - $tried) -lt $script:SbFilterRetryMs -and $tried -gt $got) { continue }
        $r = Invoke-PantheonSiteFilterFetch -List $l -Source $source
        $log += @{ url = $r.url; ok = $r.ok; bytes = $r.bytes; problem = $r.problem }
        $entry = [ordered]@{ fetchedAt = $got; triedAt = $NowMs; bytes = [long]$(if ($m -and $m.PSObject.Properties['bytes']) { $m.bytes } else { 0 }); version = $(if ($m -and $m.PSObject.Properties['version']) { [string]$m.version } else { '' }); problem = $r.problem }
        if ($r.ok) {
            try {
                Save-PantheonSiteFilterText -Dir $dir -Id $l.id -Text $r.text
                $v = [regex]::Match($r.text.Substring(0, [Math]::Min(4000, $r.text.Length)), '(?im)^!\s*(?:Version|Last modified)\s*:\s*(.{1,60})$')
                $entry.fetchedAt = $NowMs; $entry.bytes = $r.bytes; $entry.version = $(if ($v.Success) { $v.Groups[1].Value.Trim() } else { '' }); $entry.problem = ''
                $entry.sha256 = [BitConverter]::ToString((New-Object System.Security.Cryptography.SHA256Managed).ComputeHash($script:SbUtf8.GetBytes($r.text))).Replace('-', '').ToLowerInvariant()
            } catch { $entry.problem = 'not saved: ' + $_.Exception.Message }
        }
        $meta[$l.id] = $entry
    }
    try { Save-PantheonSiteFilterMeta -Settings $Settings -Meta $meta } catch { }
    return $log
}

function New-PantheonSiteFilterSet {
    # The filter from the built-in list and the lists kept on this PC. A list whose text will not read leaves the rest.
    # Returns @{ filter; loaded; problem }.
    param($Settings)
    if (-not (Initialize-PantheonSiteFilterType)) { return @{ filter = $null; loaded = @(); problem = 'The ad blocking code could not be compiled on this PC.' } }
    $got = Read-PantheonSiteFilterTexts -Settings $Settings
    $f = $null; $problem = ''
    try { $f = [Pantheon.AdFilter]::Build([string[]](@($script:SbBuiltInFilters) + @($got.texts))) } catch { $problem = $_.Exception.Message }
    if (-not $f) { try { $f = [Pantheon.AdFilter]::Build(@($script:SbBuiltInFilters)) } catch { } }
    return @{ filter = $f; loaded = $got.loaded; problem = $problem }
}

function Start-PantheonSiteFilterJob {
    # Downloads (when due) and the filter's build, in a runspace of its own: the helper's loop and the web views go on.
    param($State, [switch]$Force)
    if ($script:SbFilterJob) { return $false }
    $box = [hashtable]::Synchronized(@{ done = $false; filter = $null; loaded = @(); log = @(); problem = '' })
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Settings, $Force, $NowMs, $Box)
        try {
            Import-Module $ModulePath
            $Box.log = @(Update-PantheonSiteFilterLists -Settings $Settings -Force:$Force -NowMs $NowMs)
            $b = New-PantheonSiteFilterSet -Settings $Settings
            $Box.filter = $b.filter; $Box.loaded = $b.loaded; $Box.problem = $b.problem
        } catch { $Box.problem = $_.Exception.Message }
        $Box.done = $true
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.SiteBrowser.psm1')).AddArgument($State.Settings).AddArgument([bool]$Force).AddArgument([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()).AddArgument($box)
    $script:SbFilterJob = @{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box; At = [DateTime]::UtcNow }
    return $true
}

function Write-PantheonSiteFilterLog {
    # The helper's request log (logs\requests.jsonl), in its own form: one JSON line per outside request.
    param($Settings, $Entry)
    $logDir = Join-Path $Settings.DataRoot 'logs'
    if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }
    $line = ([ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); url = [string]$Entry.url; ok = [bool]$Entry.ok; bytes = [long]$Entry.bytes; problem = [string]$Entry.problem } | ConvertTo-Json -Compress) + "`n"
    try { [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), $line, $script:SbUtf8) } catch { Write-Verbose 'the request was not noted' }
}

function Update-PantheonSiteFilterWatch {
    # From the helper's loop: a finished job taken in (its downloads logged, its filter put to use); a new one started
    # once the site browser has been used, when the filter was never built, the lists that are on changed, "Update now"
    # was pressed, or a list is due; and "Allow ads on this site" pressed in a view saved.
    param($State)
    $st = $script:SbFilterState
    $j = $script:SbFilterJob
    if ($j) {
        if (-not $j.Box.done) {
            if (([DateTime]::UtcNow - $j.At).TotalMinutes -gt 5) { try { $j.Shell.Stop() } catch { }; $st.problem = 'The list update did not finish in 5 minutes.'; $script:SbFilterJob = $null }
            return
        }
        $script:SbFilterJob = $null
        foreach ($entry in @($j.Box.log)) { try { Write-PantheonSiteFilterLog -Settings $State.Settings -Entry $entry } catch { } }
        $g = Get-PantheonSiteGuard
        if ($g -and $j.Box.filter) { $g.Filter = $j.Box.filter }
        $st.built = [bool]$j.Box.filter; $st.builtAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $st.problem = [string]$j.Box.problem; $st.loaded = @($j.Box.loaded)
        if (@($j.Box.log).Count) { $st.lastUpdateAt = $st.builtAt }
        try { $j.Shell.Dispose() } catch { }
        return
    }
    $g = Get-PantheonSiteGuard
    # (2026-12-23, site-browser safe read) Saved on the file's own reading only; refused (held), the guard goes on as it
    # is in memory and the save is tried again after SbAllowRetryMs.
    # (Iris's reading of cb4596c6) the guard filled from the strict stand-in: read again; once the file reads, its
    # switch and its sites (with any allowed since) go to the guard, and only then may its allow list be saved.
    if ($g -and $script:SbGuardStrict) {
        try {
            $again = Get-PantheonSiteFilterConfig -Settings $State.Settings
            if (-not $script:SbConfigStrict.ContainsKey((Join-Path $State.Settings.ConfigRoot 'site-browser.json'))) {
                $g.On = [bool]$again.on
                $g.SetAllowed([string[]]@(@($again.allow) + @($g.AllowedSites) | Select-Object -Unique))
                $script:SbGuardStrict = $false
            }
        } catch { }
    }
    $nowAllow = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($g -and -not $script:SbGuardStrict -and $st.savedAllow -ge 0 -and $g.AllowVersion -ne $st.savedAllow -and $nowAllow -ge [long]$script:SbAllowRetryAt) {
        $version = $g.AllowVersion
        try {
            $all = Read-PantheonSiteBrowserConfig -Settings $State.Settings -ForSave
            $all.adblock.allow = @($g.AllowedSites)
            Save-PantheonSiteBrowserConfig -Settings $State.Settings -Config $all
            $st.savedAllow = $version; $script:SbAllowRetryAt = 0L
        } catch { $script:SbAllowRetryAt = $nowAllow + $script:SbAllowRetryMs }
    }
    if (-not $st.used) { return }
    $cfg = Get-PantheonSiteFilterConfig -Settings $State.Settings
    $key = (@($cfg.lists.Keys | Where-Object { $cfg.lists[$_] }) -join ',')
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $due = $st.force -or -not $st.built -or $key -ne $st.listsKey -or ($now - [long]$st.builtAt) -gt $script:SbFilterDayMs
    if (-not $due) { return }
    $force = [bool]$st.force
    $st.force = $false; $st.listsKey = $key
    if (-not $st.built) { $st.builtAt = $now }
    [void](Start-PantheonSiteFilterJob -State $State -Force:$force)
}

function Request-PantheonSiteFilterUpdate {
    # "Update the lists now" in Settings: downloaded on the helper's next turn, whatever their age.
    param($State)
    $script:SbFilterState.used = $true
    $script:SbFilterState.force = $true
    return [ordered]@{ ok = $true; busy = [bool]$script:SbFilterJob }
}

function Get-PantheonSiteFilterStatus {
    # For Settings: the switches, each list (on, kept since, version, size, problem, where its text came from), the
    # rules read, and what was blocked since Pantheon started.
    param($State)
    $cfg = Get-PantheonSiteFilterConfig -Settings $State.Settings
    $meta = Read-PantheonSiteFilterMeta -Settings $State.Settings
    $st = $script:SbFilterState
    $g = Get-PantheonSiteGuard
    $f = $(if ($g) { $g.Filter } else { $null })
    $lists = @(foreach ($l in $script:SbFilterLists) {
        $m = $meta[$l.id]
        $ld = @($st.loaded | Where-Object { $_.id -eq $l.id }) | Select-Object -First 1
        [ordered]@{ id = $l.id; name = $l.name; url = $l.url; what = $l.what; licence = $l.licence; on = [bool]$cfg.lists[$l.id]
            fetchedAt = [long]$(if ($m -and $m.PSObject.Properties['fetchedAt']) { $m.fetchedAt } else { 0 })
            version = [string]$(if ($m -and $m.PSObject.Properties['version']) { $m.version } else { '' })
            bytes = [long]$(if ($m -and $m.PSObject.Properties['bytes']) { $m.bytes } else { 0 })
            problem = [string]$(if ($m -and $m.PSObject.Properties['problem']) { $m.problem } else { '' })
            from = [string]$(if ($ld) { $ld.from } else { '' }) }
    })
    $skipped = [ordered]@{}
    if ($f) { foreach ($k in @($f.SkippedWhy.Keys | Sort-Object)) { $skipped[$k] = [int]$f.SkippedWhy[$k] } }
    return [ordered]@{
        configNote = (Get-PantheonSiteBrowserConfigNote -Settings $State.Settings)   # (2026-12-23) site-browser.json mended in this run
        # (after 0.1.92, Iris's reading of dd304461) the switches shown are the strict stand-in (the file held, no reading yet):
        # the page shows them but offers no change from them
        strict = [bool]$script:SbConfigStrict.ContainsKey((Join-Path $State.Settings.ConfigRoot 'site-browser.json'))
        on = [bool]$cfg.on; allow = @($cfg.allow); lists = $lists; updating = [bool]$script:SbFilterJob; problem = [string]$st.problem
        lastUpdateAt = [long]$st.lastUpdateAt; builtAt = [long]$st.builtAt; ready = [bool]$f; source = (Get-PantheonSiteFilterSource -Settings $State.Settings)
        rules = [ordered]@{ network = [int]$(if ($f) { $f.Network } else { 0 }); exceptions = [int]$(if ($f) { $f.Exceptions } else { 0 }); hiding = [int]$(if ($f) { $f.Cosmetic } else { 0 })
            hidingExceptions = [int]$(if ($f) { $f.CosmeticExceptions } else { 0 }); skipped = [int]$(if ($f) { $f.Skipped } else { 0 }); skippedWhy = $skipped }
        counts = [ordered]@{ requests = [long]$(if ($g) { $g.Requests } else { 0 }); blocked = [long]$(if ($g) { $g.Blocked } else { 0 }); pages = [long]$(if ($g) { $g.Pages } else { 0 })
            usPerRequest = [double]$(if ($g -and $g.Requests -gt 0) { [Math]::Round($g.Microseconds / $g.Requests, 1) } else { 0 }) }
    }
}

function New-PantheonSiteEnvOptions {
    # The web views' environment options, the same for Iris's view and the pop-out window (they share one profile,
    # and WebView2 wants one set of options per profile): media starts only after the player's click on the page
    # (no autoplay, no sound by itself), third-party cookies are blocked, and the page cache is kept small.
    # TestPort and TestSpki (the test suite's off-screen switch only, Get-PantheonSiteTestSwitch): the made-up site's name
    # is sent to the suite's page on 127.0.0.1, and its self-signed certificate is accepted by its key's hash alone.
    param([int]$TestPort = 0, [string]$TestSpki = '')
    $flags = '--autoplay-policy=user-gesture-required --test-third-party-cookie-phaseout ' + (Get-PantheonBrowserCacheFlag)
    if ($TestPort -gt 0 -and $TestSpki -cmatch '^[A-Za-z0-9+/]{43}=$') { $flags += ' --host-resolver-rules="MAP ' + $script:SbTestHost + ' 127.0.0.1:' + $TestPort + '" --ignore-certificate-errors-spki-list=' + $TestSpki }
    try { return (New-Object Microsoft.Web.WebView2.Core.CoreWebView2EnvironmentOptions -ArgumentList $flags, ([NullString]::Value), ([NullString]::Value), $false, $null) } catch { return $null }
}

function Add-PantheonSiteStartTrails {
    # Carried tabs' trails, by address, for the view that makes them (Set-SbStartTrail): each checked again there.
    param($Box, $Trails, $Sites)
    if (-not $Box -or -not $Box.ContainsKey('StartTrails')) { return }
    foreach ($t in @($Trails | Select-Object -First $script:IrisMaxTabs)) {
        if (-not $t -or $t -is [string] -or $t -is [ValueType]) { continue }
        $u = [string]$t.url
        if (-not (Test-PantheonSiteAllowed -Uri $u -Sites $Sites)) { continue }
        $Box.StartTrails[$u] = @{ trail = @(@($t.trail) | Where-Object { $_ -is [string] } | Select-Object -First 30); at = [int]$t.at }
    }
}

Export-ModuleMember -Function Test-PantheonSiteSharedSuffix, Get-PantheonSiteHandOff, Test-PantheonSiteHandOffAllowed, Get-PantheonWindowHandOff, Get-PantheonSiteSignInHosts, Test-PantheonSiteSignInHost, Test-PantheonSiteSignInExpired, Get-PantheonSiteSignInStep, Get-PantheonSiteDefaults, Get-PantheonSiteHomeUrl, Test-PantheonSiteHostName, Get-PantheonSiteHost, Get-PantheonSiteBase,
    Test-PantheonSiteAllowed, Get-PantheonSiteNavigation, ConvertTo-PantheonSiteUrl, ConvertTo-PantheonSiteList, ConvertTo-PantheonSiteHomeHtml,
    Get-PantheonSiteBrowserDir, Write-PantheonSiteHome, Test-PantheonSiteBrowserDry, Get-PantheonSiteBrowserPlan, Start-PantheonSiteBrowser,
    Stop-PantheonSiteBrowser, Test-PantheonSiteBrowserOpen, Invoke-PantheonSiteBrowserOpen, Update-PantheonSiteBrowserSites,
    Clear-PantheonSiteBrowserData, Update-PantheonSiteBrowserState, Get-PantheonSiteBrowserStatus, Get-PantheonSiteViewCore, Join-PantheonSiteViewCore,
    Get-PantheonSiteBrowserMode, Set-PantheonSiteBrowserMode, Get-PantheonIrisUrls, ConvertTo-PantheonIrisAsk, Get-PantheonIrisBounds,
    Get-PantheonSiteTestSwitch, Initialize-PantheonOffscreenFormType, Get-PantheonIrisBox, Set-PantheonIrisConfig, Get-PantheonSiteBrowserMemo, Invoke-PantheonSiteBrowserPopOut, Invoke-PantheonSiteBrowserBringBack,
    Read-PantheonSiteBrowserConfig, Save-PantheonSiteBrowserConfig, Get-PantheonSiteBrowserConfigNote, Get-PantheonSiteCleanHost, Get-PantheonSiteFilterConfig, Set-PantheonSiteFilterConfig, Initialize-PantheonSiteFilterType,
    Get-PantheonSiteGuard, Get-PantheonSiteFilterHosts, Set-PantheonSiteGuardSites, Initialize-PantheonSiteFilters, Get-PantheonSiteFilterDir, Test-PantheonSiteFilterText,
    Read-PantheonSiteFilterMeta, Save-PantheonSiteFilterMeta, Save-PantheonSiteFilterText, Get-PantheonSiteFilterSource, Invoke-PantheonSiteFilterFetch, Read-PantheonSiteFilterTexts,
    Update-PantheonSiteFilterLists, New-PantheonSiteFilterSet, Start-PantheonSiteFilterJob, Write-PantheonSiteFilterLog, Update-PantheonSiteFilterWatch, Request-PantheonSiteFilterUpdate,
    Get-PantheonSiteFilterStatus, New-PantheonSiteEnvOptions, Add-PantheonSiteStartTrails, Initialize-PantheonWindowCoverType, Test-PantheonWindowCovered, Step-PantheonWindowAway
