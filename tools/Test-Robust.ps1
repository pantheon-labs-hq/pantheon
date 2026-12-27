# The page robustness suite (resilience standard, section 4; normalise plan, addition E). Every page of Pantheon is
# opened in a headless Edge or Chrome with each made-up scenario of tests/robust/scenarios.js:
#   empty, noAccount, partial, corrupted, large, unknown and helperDown (every route but the start's answers 503; each
#   page and sub-tab stays open 20 s, and a route asked more than 3 times in that time is a finding).
# The page's /api/ requests are answered by tests/robust/stub.js, so the network is never used and no Pantheon is
# started. Each scenario's report lists the uncaught errors, the raw values on screen (undefined, NaN, null, Infinity,
# [object Object], /Lotus/ paths) and the pages that show nothing.
# Developer tool and part of the suite; Windows PowerShell 5.1. It also runs in PowerShell 7 on Linux (a cloud
# container, through tools/test-cloud.sh), where PANTHEON_TEST_BROWSER names the Chromium to use. Reads the repo and writes only under -OutDir.
#   -Scenario  some of the scenarios (default: all)
#   -Pages     some page ids (default: every page)
#   -Json      gives the findings as JSON, not as lines
#   -Layout    pages (default: each page alone) or desktop (each page in a window)
#   -Tabs      also opens each page's sub-tabs (pages layout), each scanned as a page of its own
#   -Check     the suite's form: '' when every finding is a known one (tests/robust/known.txt), else the new ones
param([string[]]$Scenario, [string[]]$Pages, [string]$OutDir, [switch]$Json, [int]$BudgetMs = 0, [ValidateSet('pages', 'desktop')][string]$Layout = 'pages', [switch]$Check, [switch]$Tabs)

$ErrorActionPreference = 'Stop'
$script:BudgetGiven = $BudgetMs
$repo = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path ([IO.Path]::GetTempPath()) 'pantheon-robust' }
if (-not (Test-Path -LiteralPath $OutDir)) { New-Item -ItemType Directory -Path $OutDir | Out-Null }
$onLinux = [bool](Get-Variable -Name IsLinux -ValueOnly -ErrorAction SilentlyContinue)   # not set in PowerShell 5.1
$browser = @($env:PANTHEON_TEST_BROWSER, 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', 'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files\Google\Chrome\Application\chrome.exe') | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $browser) { return 'robust: no Edge or Chrome on this PC' }
if (-not $Scenario) { $Scenario = @('empty', 'noAccount', 'partial', 'corrupted', 'large', 'unknown', 'helperDown') }

$utf8 = New-Object System.Text.UTF8Encoding($false)
$fileUrl = { param($p) 'file:///' + ($p -replace '\\', '/').TrimStart('/') }
$appUrl = (& $fileUrl (Join-Path $repo 'app')) + '/'
$html = [IO.File]::ReadAllText((Join-Path $repo 'app\index.html'), $utf8)
$html = $html.Replace('{{PANTHEON_TOKEN}}', 'robust')
$html = [regex]::Replace($html, '(src|href)="/(?!/)', '$1="')
$head = '<head>' + "`n" + '  <base href="' + $appUrl + '">' + "`n" +
    '  <script src="' + (& $fileUrl (Join-Path $repo 'tests\robust\scenarios.js')) + '"></script>' + "`n" +
    '  <script src="' + (& $fileUrl (Join-Path $repo 'tests\robust\stub.js')) + '"></script>'
$html = ([regex]'<head>').Replace($html, $head, 1)
$page = Join-Path $OutDir 'robust.html'
[IO.File]::WriteAllText($page, $html, $utf8)

# The browser keeps the page until its virtual time is spent: the start (4 s), then 1.2 s a page, and a margin.
# Pages known.txt names as "skip: <page id>" are left out while their owner's fix is waited for (a page that never rests
# would stop the walk of every page after it); the skip is said in the findings, so it is never forgotten.
$skips = @(Get-Content -LiteralPath (Join-Path $repo 'tests\robust\known.txt') -ErrorAction SilentlyContinue | Where-Object { $_ -match '^skip: *[a-z0-9-]+$' } | ForEach-Object { ($_ -replace '^skip: *', '').Trim() })
$all = @()
foreach ($s in $Scenario) {
    # helperDown keeps each page and sub-tab open 20 s (virtual time: quick, unless a page never rests).
    $perPage = $(if ($s -eq 'helperDown') { if ($Tabs) { 220000 } else { 21000 } } elseif ($Tabs) { 9000 } else { 1500 })
    $BudgetMs = $(if ($script:BudgetGiven) { $script:BudgetGiven } else { 15000 + $perPage * $(if ($Pages) { $Pages.Count } else { 80 }) })
    $out = Join-Path $OutDir ("dom-$s.html")
    if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force }
    $url = (& $fileUrl $page) + '?scenario=' + $s + '&layout=' + $Layout + $(if ($Tabs) { '&tabs=1' } else { '' }) + $(if ($Pages) { '&pages=' + ($Pages -join ',') } else { '' }) + $(if ($skips.Count) { '&skip=' + ($skips -join ',') } else { '' })
    # Every host name fails at once (no network, and nothing waits on it), and the browser's own background traffic is off.
    $args2 = @('--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files',
        '--host-resolver-rules="MAP * ~NOTFOUND"', '--disable-background-networking', '--disable-component-update', '--disable-sync',
        # (2026-12-21) No extensions or default apps on the new profile: they were fetched into %TEMP% and left there
        # (as Get-PantheonBrowserQuietFlags in helper\Pantheon.Connect.psm1).
        '--disable-extensions', '--disable-default-apps', '--disable-component-extensions-with-background-pages', '--disk-cache-size=52428800',
        '--enable-logging=stderr', '--v=0',
        "--virtual-time-budget=$BudgetMs", "--user-data-dir=`"$(Join-Path $OutDir ('profile-' + $s))`"", '--dump-dom', "`"$url`"")
    if ($onLinux) { $args2 = @('--no-sandbox', '--no-proxy-server') + $args2 }   # a container runs as root and sends all traffic to a proxy
    $proc = Start-Process -FilePath $browser -ArgumentList $args2 -RedirectStandardOutput $out -RedirectStandardError (Join-Path $OutDir "err-$s.txt") -PassThru -NoNewWindow
    $waitMs = [math]::Max(120000, $BudgetMs * 2)
    $hung = $false
    if (-not $proc.WaitForExit($waitMs)) { $hung = $true }
    # The browser's helper processes can outlive it; a later run on the same profile would hand its page to them and
    # end at once. Its own profile's processes only (each scenario has its own profile) are stopped.
    $prof = Join-Path $OutDir ('profile-' + $s)
    if (-not $onLinux) { Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like ('*' + $prof + '*') } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } }
    $dom = ''
    for ($i = 0; $i -lt 40 -and -not $dom; $i++) {
        try {
            $fs = [IO.File]::Open($out, 'Open', 'Read', 'ReadWrite')
            try { $dom = (New-Object IO.StreamReader($fs)).ReadToEnd() } finally { $fs.Dispose() }
            if ($dom -notmatch '</html>') { $dom = ''; Start-Sleep -Milliseconds 250 }
        } catch { Start-Sleep -Milliseconds 250 }
    }
    $m = [regex]::Match($dom, '<pre id="robust-out">([^<]*)</pre>')
    if (-not $m.Success) {
        # The page that was open when the page stopped answering: the last one the walk named (browser log).
        $last = Select-String -Path (Join-Path $OutDir "err-$s.txt") -Pattern '"robust: page ([a-z0-9-]+)"' -ErrorAction SilentlyContinue | Select-Object -Last 1
        $at = $(if ($last) { $last.Matches[0].Groups[1].Value } else { '(before the first page)' })
        $all += [pscustomobject]@{ scenario = $s; problem = $(if ($hung) { "the page stopped answering on $at" } else { "the walk did not finish (last page $at)" }); pages = @(); errors = @(); header = @() }; continue
    }
    $r = [System.Net.WebUtility]::HtmlDecode($m.Groups[1].Value) | ConvertFrom-Json
    $all += $r
}
if ($Json) { return ($all | ConvertTo-Json -Depth 6) }
$lines = @()
foreach ($sk in $skips) { $lines += "(all): page $sk skipped (tests/robust/known.txt)" }
foreach ($r in $all) {
    if ($r.PSObject.Properties['problem'] -and $r.problem) { $lines += "$($r.scenario): $($r.problem)"; continue }
    foreach ($e in @($r.errors)) { $lines += "$($r.scenario) (start): error: $e" }
    foreach ($h in @($r.header)) { $lines += "$($r.scenario) (header): raw $h" }
    foreach ($p in @($r.pages)) {
        foreach ($e in @($p.errors)) { $lines += "$($r.scenario) $($p.id): error: $e" }
        foreach ($a in @($p.PSObject.Properties['asks'] | ForEach-Object { $_.Value })) { if ($a) { $lines += "$($r.scenario) $($p.id): $a" } }
        foreach ($x in @($p.raw)) { $lines += "$($r.scenario) $($p.id): raw $x" }
        if ($p.blank) { $lines += "$($r.scenario) $($p.id): shows nothing" }
    }
}
if ($Check) {
    # Known findings (one a line; # comments): each line is a pattern of a finding's start; they wait for their owner's fix.
    $known = @(Get-Content -LiteralPath (Join-Path $repo 'tests\robust\known.txt') -ErrorAction SilentlyContinue | Where-Object { $_ -and -not $_.StartsWith('#') })
    $new = @($lines | Where-Object { $l = $_; -not ($known | Where-Object { $l.StartsWith($_) }) })
    return ($new -join "`n")
}
return $lines
