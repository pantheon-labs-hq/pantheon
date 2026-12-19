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
# are not checked: only the page itself. Third-party sign-in pages (Google, Steam, Discord) are not on the list, so
# they open in the normal browser.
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
# Sends:   nothing of Pantheon's; the window's pages are the sites' own (and each site's /favicon.ico on the home page).
# Reads:   nothing of the pages: Pantheon never reads, scrapes or records what a page shows.
# Writes:  <PANTHEON_HOME>\site-browser\profile (WebView2's own profile: cookies, so sign-ins last) and
#          <PANTHEON_HOME>\site-browser\home\home.html (the home page). No history list, bookmarks, sync or downloads
#          (a download is cancelled, with a short note in the window).
# Tests:   PANTHEON_SITE_BROWSER_DRY=1 (or PANTHEON_NO_BROWSER=1): the open route counts the ask and opens nothing.
#          PANTHEON_WINDOW_DRY_LINKS=1: the window hands no link to the normal browser.

Set-StrictMode -Version 2.0
# (Not -Force: a forced import here would take the window module away from whoever loaded it before, the helper or a test.)
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Window.psm1')   # Get-PantheonWindowFiles, Get-PantheonWebViewRuntime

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
body { margin: 0; padding: 32px; background: #110f20; color: #e8e4f4; font: 15px/1.4 'Segoe UI', sans-serif; }
h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; }
p { color: #a9a3c2; margin: 0 0 24px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 14px; }
.tile { display: grid; grid-template-columns: 32px 1fr; grid-template-rows: auto auto; column-gap: 12px; align-items: center; padding: 14px 16px;
  background: #1c1934; border: 1px solid #2f2a52; border-radius: 8px; color: inherit; text-decoration: none; }
.tile:hover, .tile:focus { border-color: #8f7cf0; background: #231f42; outline: none; }
.tile img { grid-row: 1 / span 2; }
.name { font-weight: 600; }
.url { color: #a9a3c2; font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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

$script:SiteWindowScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Windows.Forms
        Add-Type -AssemblyName System.Drawing
        [void][System.Reflection.Assembly]::LoadFrom([string]$Box.CoreDll)
        [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath([string]$Box.FilesFolder)
        Import-Module ([string]$Box.ModulePath) -Force   # Get-PantheonSiteNavigation: the same lock the tests check
        [System.Windows.Forms.Application]::EnableVisualStyles()
        try { [void][Pantheon.HelperWindow]::SetAppId('Pantheon.Sites') } catch { }

        $homeUrl = [string]$Box.HomeUrl
        $views = New-Object System.Collections.ArrayList     # one per tab: Page, Ctl (controller), Web
        $pending = New-Object System.Collections.ArrayList   # tabs whose web view is being made
        $jobs = New-Object System.Collections.ArrayList      # what handlers asked for, done on the next tick
        $seen = @{ noteUntil = [DateTime]::MinValue; clear = $null; env = $null; handoffs = @(); offer = '' }

        $form = New-Object System.Windows.Forms.Form
        $form.Text = 'Sites - Pantheon'
        $form.BackColor = [System.Drawing.Color]::FromArgb(255, 17, 15, 32)
        $form.MinimumSize = New-Object System.Drawing.Size 520, 360
        $form.KeyPreview = $true
        $form.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
        $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
        $form.Size = New-Object System.Drawing.Size ([Math]::Min(1400, [int]($area.Width * 0.8))), ([Math]::Min(950, [int]($area.Height * 0.85)))
        if ($Box.IconPath -and (Test-Path -LiteralPath ([string]$Box.IconPath) -PathType Leaf)) { try { $form.Icon = New-Object System.Drawing.Icon ([string]$Box.IconPath) } catch { } }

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
        $cells = @($btnBack, $btnForward, $btnReload, $btnHome, $address, $btnCopy, $btnNew, $btnClose)
        $bar.ColumnCount = $cells.Count
        for ($i = 0; $i -lt $cells.Count; $i++) {
            if ($cells[$i] -eq $address) { [void]$bar.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle ([System.Windows.Forms.SizeType]::Percent), 100)) }
            else { [void]$bar.ColumnStyles.Add((New-Object System.Windows.Forms.ColumnStyle ([System.Windows.Forms.SizeType]::AutoSize))) }
            $bar.Controls.Add($cells[$i], $i, 0)
        }

        # (Handlers run in this script's scope, so what they share is kept in the lists and tables above; a handler
        # finds its tab by the object that raised the event.)
        function Find-SbView($Sender) {
            foreach ($v in $views) { if ([object]::ReferenceEquals($v.Web, $Sender) -or [object]::ReferenceEquals($v.Ctl, $Sender) -or [object]::ReferenceEquals($v.Page, $Sender)) { return $v } }
            return $null
        }
        function Get-SbCurrent {
            $page = $tabs.SelectedTab
            if (-not $page) { return $null }
            return (Find-SbView $page)
        }
        function Show-SbNote([string]$Text) {
            $note.Text = $Text; $note.Visible = $true; $seen.noteUntil = [DateTime]::UtcNow.AddSeconds(7); $seen.offer = ''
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
        function Update-SbBar {
            $v = Get-SbCurrent
            if (-not $v -or -not $v.Web) { $address.Text = ''; $btnBack.Enabled = $false; $btnForward.Enabled = $false; return }
            $src = [string]$v.Web.Source
            $address.Text = $(if ($src.StartsWith($homeUrl, [StringComparison]::OrdinalIgnoreCase)) { '' } else { $src })
            $btnBack.Enabled = [bool]$v.Web.CanGoBack
            $btnForward.Enabled = [bool]$v.Web.CanGoForward
        }
        function Add-SbTab([string]$Url, $Popup = $null) {
            # Popup: a sign-in pop-up (@{ args; deferral; signIn; from }): the new tab becomes the page's own pop-up.
            if ($tabs.TabPages.Count -ge 20) { Show-SbNote 'Twenty tabs at most: close one first.'; if ($Popup) { try { $Popup.deferral.Complete() } catch { } }; return }
            $page = New-Object System.Windows.Forms.TabPage 'New tab'
            $page.BackColor = [System.Drawing.Color]::FromArgb(255, 17, 15, 32)
            $tabs.TabPages.Add($page)
            $tabs.SelectedTab = $page
            $page.add_Resize({ param($s, $e) $v = Find-SbView $s; if ($v -and $v.Ctl) { $v.Ctl.Bounds = $s.ClientRectangle } })
            [void]$pending.Add([pscustomobject]@{ Page = $page; Task = $seen.env.CreateCoreWebView2ControllerAsync($page.Handle); Url = $(if ($Url) { $Url } else { $homeUrl }); Popup = $Popup })
        }
        function Get-SbNowMs { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
        function Show-SbSignInNote($Step, [string]$Uri) {
            if ($Step.started) { Show-SbNote ('Signing in through ' + $(try { ([Uri]$Uri).Host } catch { 'a sign-in page' }) + ': allowed in this tab until you are back on ' + [string]$Step.signIn.host + ', for 5 minutes at most.') }
            elseif ($Step.ended -eq 'returned') { Show-SbNote 'Signed in: back on the site list.' }
            elseif ($Step.ended -eq 'timeout') { Show-SbNote 'The sign-in took longer than 5 minutes: start it again from the site.' }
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
            Show-SbSignInNote $d $uri
            if ($d.action -eq 'allow' -or $d.action -eq 'signin') { $v.LastNav = $uri; return }
            $e.Cancel = $true
            if ($d.action -eq 'upgrade') { [void]$jobs.Add(@{ kind = 'go'; web = $s; url = $d.url }) }
            elseif ($d.action -eq 'outside') { Request-SbHandOff $d.url ([bool]$e.IsUserInitiated) ([bool]$e.IsRedirected) ([long]$v.UserAt) }
        }
        $onNewWindow = {
            param($s, $e)
            $e.Handled = $true
            $uri = [string]$e.Uri
            $v = Find-SbView $s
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
            $v.Page.ToolTipText = $t
            $v.Page.Text = $(if ($t.Length -gt 28) { $t.Substring(0, 27) + '...' } else { $t })
            if ([object]::ReferenceEquals($v.Page, $tabs.SelectedTab)) { $form.Text = $t + ' - Sites - Pantheon' }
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
            $page = $Pending.Page
            $Ctl.Bounds = $page.ClientRectangle
            $Ctl.IsVisible = $true
            $w = $Ctl.CoreWebView2
            $w.Settings.AreDevToolsEnabled = $false
            $w.Settings.IsPasswordAutosaveEnabled = $false
            $w.Settings.IsGeneralAutofillEnabled = $false
            $w.Settings.IsStatusBarEnabled = $true
            $w.Settings.AreHostObjectsAllowed = $false   # (F7) nothing is shared with these pages
            $w.Settings.IsWebMessageEnabled = $false
            $w.SetVirtualHostNameToFolderMapping([string]$Box.HomeHost, [string]$Box.HomeFolder, [Microsoft.Web.WebView2.Core.CoreWebView2HostResourceAccessKind]::DenyCors)
            $popup = $Pending.Popup
            [void]$views.Add([pscustomobject]@{ Page = $page; Ctl = $Ctl; Web = $w; Popup = [bool]$popup
                SignIn = $(if ($popup) { $popup.signIn } else { $null }); LastNav = $(if ($popup) { [string]$popup.from } else { '' }); UserAt = [long]0; Reloaded = $false })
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
            $Ctl.add_AcceleratorKeyPressed($onKey)
            if ($popup) {
                # The page's own pop-up: the sign-in page loads in it, and it keeps its link to the page that opened it.
                try { $popup.args.NewWindow = $w } catch { $w.Navigate([string]$Pending.Url) }
                try { $popup.deferral.Complete() } catch { }
            } else { $w.Navigate([string]$Pending.Url) }
            if ([object]::ReferenceEquals($page, $tabs.SelectedTab)) { try { $Ctl.MoveFocus([Microsoft.Web.WebView2.Core.CoreWebView2MoveFocusReason]::Programmatic) } catch { } }
            Update-SbBar
        }

        $note.add_Click({
            # The player's own click on "Click here to open it in your normal browser".
            if ($seen.offer) { $u = [string]$seen.offer; $seen.offer = ''; Send-SbOutside $u }
        })
        $btnBack.add_Click({ $v = Get-SbCurrent; if ($v -and $v.Web.CanGoBack) { $v.Web.GoBack() } })
        $btnForward.add_Click({ $v = Get-SbCurrent; if ($v -and $v.Web.CanGoForward) { $v.Web.GoForward() } })
        $btnReload.add_Click({ $v = Get-SbCurrent; if ($v) { $v.Web.Reload() } })
        $btnHome.add_Click({ $v = Get-SbCurrent; if ($v) { $v.Web.Navigate($homeUrl) } })
        $btnCopy.add_Click({ if ($address.Text) { try { [System.Windows.Forms.Clipboard]::SetText($address.Text); Show-SbNote 'Address copied.' } catch { } } })
        $btnNew.add_Click({ [void]$jobs.Add(@{ kind = 'new'; url = '' }) })
        $btnClose.add_Click({ [void]$jobs.Add(@{ kind = 'close' }) })
        $tabs.add_SelectedIndexChanged({
            Update-SbBar
            $v = Get-SbCurrent
            if ($v) { $form.Text = [string]$v.Page.ToolTipText + ' - Sites - Pantheon'; try { $v.Ctl.MoveFocus([Microsoft.Web.WebView2.Core.CoreWebView2MoveFocusReason]::Programmatic) } catch { } }
        })
        $tabs.add_MouseUp({
            param($s, $e)
            # A middle click on a tab closes it.
            if ($e.Button -ne [System.Windows.Forms.MouseButtons]::Middle) { return }
            for ($i = 0; $i -lt $tabs.TabPages.Count; $i++) { if ($tabs.GetTabRect($i).Contains($e.Location)) { $v = Find-SbView $tabs.TabPages[$i]; if ($v) { [void]$jobs.Add(@{ kind = 'close'; view = $v }) } } }
        })
        $form.add_KeyDown({
            param($s, $e)
            if (Invoke-SbKey ([int]$e.KeyCode) $e.Control $e.Shift) { $e.Handled = $true; $e.SuppressKeyPress = $true }
        })
        $form.add_Move({ foreach ($v in $views) { try { $v.Ctl.NotifyParentWindowPositionChanged() } catch { } } })
        $form.add_Activated({ $v = Get-SbCurrent; if ($v) { try { $v.Ctl.MoveFocus([Microsoft.Web.WebView2.Core.CoreWebView2MoveFocusReason]::Programmatic) } catch { } } })
        $form.add_FormClosing({ if (-not $Box.Stop) { $Box.Closed = $true } })

        $form.Show()
        # The web view's environment, on this window's own profile folder (not Pantheon's window's), so sign-ins last.
        $task = [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::CreateAsync([NullString]::Value, [string]$Box.DataFolder, $null)
        $deadline = [DateTime]::UtcNow.AddSeconds(20)
        while (-not $task.IsCompleted -and [DateTime]::UtcNow -lt $deadline) { [System.Windows.Forms.Application]::DoEvents(); [System.Threading.Thread]::Sleep(10) }
        if (-not $task.IsCompleted) { throw 'the web view did not answer in time' }
        if ($task.IsFaulted) { throw $task.Exception.InnerException }
        $seen.env = $task.Result
        Add-SbTab $(if ($Box.FirstUrl) { [string]$Box.FirstUrl } else { $homeUrl })

        $timer = New-Object System.Windows.Forms.Timer
        $timer.Interval = 100
        $timer.add_Tick({
            if ($Box.Stop) { $timer.Stop(); try { $form.Close() } catch { }; [System.Windows.Forms.Application]::ExitThread(); return }
            if ($Box.Show) {
                $Box.Show = $false
                if ($form.WindowState -eq [System.Windows.Forms.FormWindowState]::Minimized) { $form.WindowState = [System.Windows.Forms.FormWindowState]::Normal }
                $form.Activate()
            }
            while ($Box.OpenUrls.Count -gt 0) { $u = [string]$Box.OpenUrls[0]; $Box.OpenUrls.RemoveAt(0); [void]$jobs.Add(@{ kind = 'new'; url = $u }) }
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
            for ($i = $pending.Count - 1; $i -ge 0; $i--) {
                $p = $pending[$i]
                if (-not $p.Task.IsCompleted) { continue }
                $pending.RemoveAt($i)
                if ($p.Task.IsFaulted) { Show-SbNote 'A tab could not open.'; if ($p.Popup) { try { $p.Popup.deferral.Complete() } catch { } }; try { $tabs.TabPages.Remove($p.Page) } catch { }; continue }
                try { Initialize-SbView $p $p.Task.Result } catch { Show-SbNote ('A tab could not open: ' + $_.Exception.Message) }
            }
            while ($jobs.Count -gt 0) {
                $j = $jobs[0]; $jobs.RemoveAt(0)
                try {
                    switch ([string]$j.kind) {
                        'new' { Add-SbTab ([string]$j.url) }
                        'reload' { if ($views.Contains($j.view)) { $j.view.Web.Reload() } }
                        'popup' { Add-SbTab ([string]$j.url) $j.popup }
                        'go' { $j.web.Navigate([string]$j.url) }
                        'close' { if ($j.ContainsKey('view')) { Close-SbTab $j.view } else { Close-SbTab (Get-SbCurrent) } }
                        'cycle' {
                            $n = $tabs.TabPages.Count
                            if ($n -gt 1) { $tabs.SelectedIndex = $(if ($j.back) { ($tabs.SelectedIndex + $n - 1) % $n } else { ($tabs.SelectedIndex + 1) % $n }) }
                        }
                        'address' { $address.Focus(); $address.SelectAll() }
                    }
                } catch { }
            }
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
            if ($note.Visible -and [DateTime]::UtcNow -gt $seen.noteUntil) { $note.Visible = $false; $seen.offer = '' }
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
    # is in Box (Ready, or Ended with Error).
    param($Settings, $Sites, [string]$FirstUrl = '', [string]$IconPath = '')
    $files = Get-PantheonWindowFiles
    $root = Get-PantheonSiteBrowserDir -Settings $Settings
    $profileDir = Join-Path $root 'profile'
    if (-not (Test-Path -LiteralPath $profileDir)) { New-Item -ItemType Directory -Path $profileDir -Force | Out-Null }
    $homeDir = Write-PantheonSiteHome -Settings $Settings -Sites $Sites
    $box = [hashtable]::Synchronized(@{ CoreDll = $files.Core; FilesFolder = $files.Folder; ModulePath = (Join-Path $PSScriptRoot 'Pantheon.SiteBrowser.psm1')
        DataFolder = $profileDir; HomeFolder = $homeDir; HomeHost = $script:SbHomeHost; HomeUrl = $script:SbHomeUrl; IconPath = $IconPath
        Sites = @($Sites); FirstUrl = $FirstUrl; OpenUrls = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList))
        Ready = $false; Ended = $false; Error = ''; Stop = $false; Show = $false; Closed = $false; HomeChanged = $false
        ClearData = $false; ClearedAt = 0; ClearProblem = ''; Outside = ''; OutsideCount = 0; OutsideDry = ($env:PANTHEON_WINDOW_DRY_LINKS -eq '1') })
    $runspace = [runspacefactory]::CreateRunspace()
    $runspace.ApartmentState = [System.Threading.ApartmentState]::STA
    $runspace.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
    $runspace.Open()
    $shell = [powershell]::Create()
    $shell.Runspace = $runspace
    [void]$shell.AddScript($script:SiteWindowScript.ToString()).AddArgument($box)
    $handle = $shell.BeginInvoke()
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $handle }
}

function Stop-PantheonSiteBrowser {
    param($Browser)
    if (-not $Browser) { return }
    $Browser.Box.Stop = $true
    $deadline = [DateTime]::UtcNow.AddSeconds(3)
    while (-not $Browser.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
    try { if (-not $Browser.Handle.IsCompleted) { $Browser.Shell.Stop() } } catch { }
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

function Update-PantheonSiteBrowserSites {
    # The list changed in Settings: a new home page, and the open window's lock follows at once.
    param($State, $Sites)
    if (-not (Test-PantheonSiteBrowserOpen -State $State)) { return }
    try { [void](Write-PantheonSiteHome -Settings $State.Settings -Sites $Sites) } catch { }
    $State.SiteBrowser.Box.Sites = @($Sites)
    $State.SiteBrowser.Box.HomeChanged = $true
}

function Clear-PantheonSiteBrowserData {
    # "Sign out of all sites": with the window open, it clears its own profile's data (cookies, storage, cache);
    # closed, the profile folder is removed. Returns @{ ok; how (cleared, removed, nothing); error }.
    param($State)
    if (Test-PantheonSiteBrowserOpen -State $State) {
        $State.SiteBrowser.Box.ClearData = $true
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
    # From the helper's loop: a window that was closed or stopped is let go (its error kept for the page).
    param($State)
    if (-not $State.SiteBrowser -or -not $State.SiteBrowser.Box.Ended) { return }
    if ($State.SiteBrowser.Box.Error) { $State.SiteBrowserProblem = 'The site browser stopped: ' + [string]$State.SiteBrowser.Box.Error; Write-Host $State.SiteBrowserProblem }
    try { $State.SiteBrowser.Shell.Dispose(); $State.SiteBrowser.Runspace.Dispose() } catch { }
    $State.SiteBrowser = $null
}

function Get-PantheonSiteBrowserStatus {
    param($State)
    $plan = Get-PantheonSiteBrowserPlan
    return [ordered]@{
        open      = (Test-PantheonSiteBrowserOpen -State $State)
        available = [bool]$plan.ok
        why       = [string]$plan.why
        dry       = (Test-PantheonSiteBrowserDry -Settings $State.Settings)
        asks      = [int]$State.SiteBrowserAsks.count
        problem   = [string]$State.SiteBrowserProblem
        clearedAt = $(if ($State.SiteBrowser) { [long]$State.SiteBrowser.Box.ClearedAt } else { 0 })
    }
}

Export-ModuleMember -Function Test-PantheonSiteSharedSuffix, Get-PantheonSiteHandOff, Test-PantheonSiteHandOffAllowed, Get-PantheonWindowHandOff, Get-PantheonSiteSignInHosts, Test-PantheonSiteSignInHost, Test-PantheonSiteSignInExpired, Get-PantheonSiteSignInStep, Get-PantheonSiteDefaults, Get-PantheonSiteHomeUrl, Test-PantheonSiteHostName, Get-PantheonSiteHost, Get-PantheonSiteBase,
    Test-PantheonSiteAllowed, Get-PantheonSiteNavigation, ConvertTo-PantheonSiteUrl, ConvertTo-PantheonSiteList, ConvertTo-PantheonSiteHomeHtml,
    Get-PantheonSiteBrowserDir, Write-PantheonSiteHome, Test-PantheonSiteBrowserDry, Get-PantheonSiteBrowserPlan, Start-PantheonSiteBrowser,
    Stop-PantheonSiteBrowser, Test-PantheonSiteBrowserOpen, Invoke-PantheonSiteBrowserOpen, Update-PantheonSiteBrowserSites,
    Clear-PantheonSiteBrowserData, Update-PantheonSiteBrowserState, Get-PantheonSiteBrowserStatus
