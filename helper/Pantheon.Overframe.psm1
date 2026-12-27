# Pantheon and Overframe (2026-12-18; the owner: "I want Pantheon to be able to read an Overframe URL to determine the
# build ... If a 'checking your browser' comes up, render the browser for the user to address it if that happens, and
# then continue when the overframe page loads.")
#
# What it does: when the player pastes the address of a build saved on overframe.gg and asks Pantheon to read it, this
# opens that one page in the player's own installed browser (Invoke-PantheonBrowserPageRead in Pantheon.NewsBrowser.psm1:
# off the screen, its own lasting profile <DataRoot>\overframe-browser, sound off). If Overframe checks the browser
# ("Just a moment..."), the window comes on screen and the player finishes the check there; Pantheon never answers a
# check itself. When the build page is there, one script reads what the page itself holds ($script:OfExtract): the
# build's code (the same code as Overframe's "?bs=" links), its title, item, Archon shards and the name the page shows
# in each slot (helper/overframe-page.js). The page's engine (app/js/engine/overframe.js, fromPage) turns that into a build the player looks over
# before saving it; saving goes through the usual checks (ConvertTo-PantheonBuild and the others).
#
# Reads:  the page's own data (__NEXT_DATA__) and the names in its build slots. Never the author, guide, comments or votes.
# Sends:  one page load of the address the player gave (rebuilt from its build number), per "Read". Nothing else is asked
#         of Overframe; robots.txt allows /build/ pages and Pantheon does not touch /api/.
# Writes: the page's answer for each build read, <DataRoot>\overframe\<build number>.json (kept 24 hours, at most 100
#         files), so reading the same build again does not open the page again; and the browser's profile folder.
# Tests:  PANTHEON_OVERFRAME_FAKE = a folder; no browser starts. pages.js there (tests/fixtures/overframe/pages.js) holds
#         the pages by build number; mode.txt holds open (the default), check (Overframe asks; a click queued by the
#         panel lets it in) or closed (never lets in). A build number not in pages.js answers as Overframe's "not found".

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force       # New-PantheonSerializer
Import-Module (Join-Path $PSScriptRoot 'Pantheon.NewsBrowser.psm1') -Force   # the browser, the check and its panel state

$script:OfUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:OfKeepMs = 24 * 3600 * 1000
$script:OfKeepFiles = 100

# The scripts run in the page (helper/overframe-page.js; the engine tests run them on made-up pages): is the page there
# yet, and what it holds (the parsing contract: app/js/engine/overframe.js, fromPage).
$script:OfPageJs = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'overframe-page.js'), $script:OfUtf8)
$script:OfReady = $script:OfPageJs + "`n;PantheonOverframeReady(document)"
$script:OfExtract = $script:OfPageJs + "`n;PantheonOverframeRead(document)"

function Get-PantheonOverframeNow { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

function Get-PantheonOverframeLink {
    # A pasted address as a build page to open: @{ ok; id; url } (https://overframe.gg/build/<number>/<slug>/), or
    # @{ ok = $false; problem }. Only overframe.gg's saved build pages are taken.
    param([string]$Text)
    $t = ([string]$Text).Trim()
    if ($t.Length -gt 600) { return @{ ok = $false; problem = 'That is too long to be an Overframe address' } }
    if ($t -match '[?&]bs=') { return @{ ok = $false; problem = 'That link carries the build in it: paste it under Overframe links, Pantheon reads it without opening anything' } }
    if ($t -notmatch '^(?:https?://)?(?:www\.)?overframe\.gg/build/(\d{1,9})(?:/([A-Za-z0-9_-]{0,200}))?(?:/[A-Za-z0-9_-]{0,300})?/?(?:[?#].*)?$') {
        return @{ ok = $false; problem = 'That is not the address of a build saved on Overframe (overframe.gg/build/<number>/...)' }
    }
    $id = [long]$Matches[1]
    if ($id -lt 1) { return @{ ok = $false; problem = 'That build number is not one Overframe uses' } }
    $slug = $(if ($Matches.Count -gt 2 -and $Matches[2]) { ([string]$Matches[2]).ToLowerInvariant() + '/' } else { '' })
    return @{ ok = $true; id = $id; url = ('https://overframe.gg/build/' + $id + '/' + $slug) }
}

function Get-PantheonOverframeCacheFile { param($Settings, [long]$Id) return (Join-Path (Join-Path $Settings.DataRoot 'overframe') ([string]$Id + '.json')) }

function Get-PantheonOverframeCached {
    # The page's answer kept from an earlier read of this build, while it is under 24 hours old; or $null.
    param($Settings, [long]$Id, [long]$NowMs = 0)
    if (-not $NowMs) { $NowMs = Get-PantheonOverframeNow }
    $file = Get-PantheonOverframeCacheFile -Settings $Settings -Id $Id
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return $null }
    try { $kept = (New-PantheonSerializer).DeserializeObject([IO.File]::ReadAllText($file, $script:OfUtf8)) } catch { return $null }
    if (-not ($kept -is [System.Collections.IDictionary]) -or -not $kept.ContainsKey('readAt') -or -not $kept.ContainsKey('page')) { return $null }
    if ($NowMs - [long]$kept['readAt'] -gt $script:OfKeepMs -or [long]$kept['readAt'] -gt $NowMs + 60000) { return $null }
    return $kept
}

function Save-PantheonOverframeCached {
    # Keeps a page's answer (only one whose page was a build page) and lets the oldest go past 100 files.
    param($Settings, [long]$Id, [string]$Url, $Page, [long]$NowMs = 0)
    if (-not $NowMs) { $NowMs = Get-PantheonOverframeNow }
    $dir = Join-Path $Settings.DataRoot 'overframe'
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $json = (New-PantheonSerializer).Serialize([ordered]@{ readAt = $NowMs; url = $Url; page = $Page })
    $file = Get-PantheonOverframeCacheFile -Settings $Settings -Id $Id
    [IO.File]::WriteAllText($file + '.tmp', $json, $script:OfUtf8)
    Move-PantheonFileOver -From ($file + '.tmp') -To $file
    $all = @(Get-ChildItem -LiteralPath $dir -Filter '*.json' -File | Sort-Object LastWriteTimeUtc -Descending)
    if ($all.Count -gt $script:OfKeepFiles) { $all | Select-Object -Skip $script:OfKeepFiles | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue } }
}

function Read-PantheonOverframeFake {
    # The test stand-in: the same states and the same check loop, no browser.
    param([long]$Id, $Check)
    $dir = $env:PANTHEON_OVERFRAME_FAKE
    $modeFile = Join-Path $dir 'mode.txt'
    $mode = $(if (Test-Path -LiteralPath $modeFile) { ([IO.File]::ReadAllText($modeFile)).Trim() } else { 'open' })
    $out = [ordered]@{ ok = $false; asked = $false; outcome = ''; problem = ''; browser = 'test (no browser)'; text = '' }
    if ($mode -ne 'open') {
        $out.asked = $true
        $state = @{ clicked = $false }
        $Check.shown = $true
        $outcome = Wait-PantheonNewsCheck -Check $Check -WaitMs (Get-PantheonNewsCheckWait) `
            -Look { 'AAAA' } -Click { param($fx, $fy) $state.clicked = $true } -Passed { $mode -eq 'check' -and $state.clicked } -Show { }
        $out.outcome = $outcome
        if ($outcome -ne 'passed') { $Check.state = $outcome; $Check.frame = ''; $out.problem = (Get-PantheonNewsCheckProblem -Outcome $outcome) -replace 'The forum', 'Overframe'; return [pscustomobject]$out }
    }
    $Check.state = 'passed'; $Check.frame = ''
    $src = [IO.File]::ReadAllText((Join-Path $dir 'pages.js'), $script:OfUtf8)
    $at = $src.IndexOf('window.PantheonOverframePages = ')
    $all = (New-PantheonSerializer).DeserializeObject($src.Substring($at + 32).Trim().TrimEnd(';'))
    $hit = $null
    foreach ($k in @($all['pages'].Keys)) { $p = $all['pages'][$k]; if ([long]$p['build']['id'] -eq $Id) { $hit = $p } }
    $out.text = $(if ($hit) { (New-PantheonSerializer).Serialize($hit) } else { '{"v":1,"page":"/404","problem":"not found"}' })
    $out.ok = $true
    return [pscustomobject]$out
}

function Read-PantheonOverframePage {
    # Reads one build page (a background run's work): @{ ok; id; url; page (the page's answer, a dictionary); cached;
    # asked; problem }. Again: open the page even when an answer under 24 hours old is kept.
    param($Settings, [string]$Text, $Check = $null, [switch]$Again, [long]$NowMs = 0)
    if (-not $Check) { $Check = New-PantheonNewsCheck }
    $link = Get-PantheonOverframeLink -Text $Text
    $out = [ordered]@{ ok = $false; id = 0; url = ''; page = $null; cached = $false; asked = $false; problem = ''; readAt = 0 }
    if (-not $link.ok) { $out.problem = $link.problem; $Check.state = 'none'; return [pscustomobject]$out }
    $out.id = $link.id; $out.url = $link.url
    if (-not $Again) {
        $kept = Get-PantheonOverframeCached -Settings $Settings -Id $link.id -NowMs $NowMs
        if ($kept) { $out.ok = $true; $out.page = $kept['page']; $out.cached = $true; $out.readAt = [long]$kept['readAt']; $Check.state = 'none'; return [pscustomobject]$out }
    }
    if ($env:PANTHEON_OVERFRAME_FAKE) { $read = Read-PantheonOverframeFake -Id $link.id -Check $Check }
    else {
        $read = Invoke-PantheonBrowserPageRead -Settings $Settings -Url $link.url -ProfileName 'overframe-browser' -Ready $script:OfReady -Extract $script:OfExtract -Check $Check
        if ($read.problem) { $read.problem = ([string]$read.problem) -replace 'The forum', 'Overframe' }
    }
    $out.asked = [bool]$read.asked
    if (-not $read.ok) { $out.problem = $read.problem; return [pscustomobject]$out }
    try { $page = (New-PantheonSerializer).DeserializeObject([string]$read.text) } catch { $page = $null }
    if (-not ($page -is [System.Collections.IDictionary])) { $out.problem = 'Overframe''s page gave nothing Pantheon could read'; return [pscustomobject]$out }
    $out.ok = $true; $out.page = $page; $out.readAt = $(if ($NowMs) { $NowMs } else { Get-PantheonOverframeNow })
    if ([string]$page['page'] -eq '/build/[id]/[[...slug]]' -and -not [string]$page['problem']) { Save-PantheonOverframeCached -Settings $Settings -Id $link.id -Url $link.url -Page $page -NowMs $out.readAt }
    return [pscustomobject]$out
}

Export-ModuleMember -Function Get-PantheonOverframeLink, Get-PantheonOverframeCached, Read-PantheonOverframePage
