# Pantheon's own updates from its GitHub releases (s57, 2026-12-02; the owner: "Update app from GitHub. App looks for
# updates and notifies user update is available via message from Cephalon and red pip ... Opt-in auto update if setting
# is toggled on ... Settings gets a new 'Update' tab"). Not the game's updates: those are Pantheon.Updater.psm1.
#
# The check asks GitHub's public API for the latest release of the repository (no login, nothing about the player: one
# GET with the program's name as its User-Agent), at most every 6 hours while the check is on. A release carries its zip
# (Pantheon-<version>.zip, built by tools\Build-Release.ps1 from the files the tests passed) and a .sha256.txt beside it.
# Installing downloads both, checks the SHA-256, unpacks the zip into <install root>\versions\<version>, and points the
# install's launcher (<install root>\Start-Pantheon.cmd, which reads current.txt) at it. A copy run from a development
# folder (a git checkout: it has .git) is never written to: the owner's choice of 2026-12-02 is a separate install, so a
# development folder only hears that a version is out. PANTHEON_APPUPDATE=off turns the check off; PANTHEON_APPUPDATE_SOURCE
# (a local JSON file shaped like GitHub's release) and PANTHEON_INSTALL_ROOT are for tests.
Set-StrictMode -Version 2.0

$script:AppUpdateRepo = 'pantheon-labs-hq/pantheon'
$script:AppUpdateEveryMs = 6 * 3600000
$script:AppUpdateUtf8 = New-Object System.Text.UTF8Encoding($false)

function Get-PantheonInstallRoot {
    if ($env:PANTHEON_INSTALL_ROOT) { return $env:PANTHEON_INSTALL_ROOT }
    return (Join-Path $env:LOCALAPPDATA 'Programs\Pantheon')
}

function Test-PantheonDeveloperCopy {
    # A git checkout is a development folder: never written to by the updater.
    param([string]$RepoRoot)
    return (Test-Path -LiteralPath (Join-Path $RepoRoot '.git'))
}

function Test-PantheonInstalledCopy {
    # Whether the running copy is one the updater installed (it sits under <install root>\versions).
    param([string]$RepoRoot)
    $root = [System.IO.Path]::GetFullPath((Join-Path (Get-PantheonInstallRoot) 'versions')).TrimEnd('\') + '\'
    $here = [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd('\') + '\'
    return $here.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)
}

function ConvertTo-PantheonVersion {
    # "v0.0.7" or "0.0.7" -> [version]; $null when it is not a version.
    param([string]$Text)
    $t = ([string]$Text).Trim() -replace '^[vV]', ''
    if ($t -notmatch '^\d+(\.\d+){1,3}$') { return $null }
    return [version]$t
}

function Get-PantheonAppUpdateStatePath { param($Settings) return (Join-Path $Settings.DataRoot 'appupdate.json') }

function Read-PantheonAppUpdateState {
    param($Settings)
    $path = Get-PantheonAppUpdateStatePath -Settings $Settings
    $state = [ordered]@{ checkedAt = 0; latest = $null; name = $null; url = $null; notes = $null; publishedAt = $null; zipUrl = $null; shaUrl = $null; problem = $null; installed = $null; installedAt = 0; installProblem = $null; installing = $false }
    if (Test-Path -LiteralPath $path) {
        try { $saved = [System.IO.File]::ReadAllText($path, $script:AppUpdateUtf8) | ConvertFrom-Json; foreach ($p in $saved.PSObject.Properties) { if ($state.Contains($p.Name)) { $state[$p.Name] = $p.Value } } } catch { }
    }
    return $state
}

function Write-PantheonAppUpdateState {
    param($Settings, $State)
    if (-not (Test-Path -LiteralPath $Settings.DataRoot)) { New-Item -ItemType Directory -Path $Settings.DataRoot -Force | Out-Null }
    [System.IO.File]::WriteAllText((Get-PantheonAppUpdateStatePath -Settings $Settings), ($State | ConvertTo-Json -Depth 4), $script:AppUpdateUtf8)
}

function Get-PantheonLatestRelease {
    # The latest release as { version, name, url, notes, publishedAt, zipUrl, shaUrl } (GitHub's releases/latest, or the
    # test file PANTHEON_APPUPDATE_SOURCE). Throws with a plain reason when it cannot be read.
    if ($env:PANTHEON_APPUPDATE_SOURCE) {
        $r = [System.IO.File]::ReadAllText($env:PANTHEON_APPUPDATE_SOURCE, $script:AppUpdateUtf8) | ConvertFrom-Json
    } else {
        $uri = "https://api.github.com/repos/$($script:AppUpdateRepo)/releases/latest"
        try {
            $r = Invoke-RestMethod -Uri $uri -Headers @{ 'User-Agent' = 'Pantheon-updater'; 'Accept' = 'application/vnd.github+json' } -TimeoutSec 15 -UseBasicParsing
        } catch {
            $code = $null; try { $code = [int]$_.Exception.Response.StatusCode } catch { }
            if ($code -eq 404) { throw 'GitHub shows no release (the repository may still be private).' }
            throw ('GitHub could not be reached: ' + $_.Exception.Message)
        }
    }
    $v = ConvertTo-PantheonVersion ([string]$r.tag_name)
    if (-not $v) { throw "The latest release's name is not a version ($($r.tag_name))." }
    $zip = $null; $sha = $null
    foreach ($a in @($r.assets)) {
        if ([string]$a.name -eq "Pantheon-$v.zip") { $zip = [string]$a.browser_download_url }
        if ([string]$a.name -eq "Pantheon-$v.zip.sha256.txt") { $sha = [string]$a.browser_download_url }
    }
    $notes = [string]$r.body; if ($notes.Length -gt 3000) { $notes = $notes.Substring(0, 3000) }
    return [ordered]@{ version = [string]$v; name = [string]$r.name; url = [string]$r.html_url; notes = $notes; publishedAt = [string]$r.published_at; zipUrl = $zip; shaUrl = $sha }
}

function Invoke-PantheonAppUpdateCheck {
    # Asks for the latest release and keeps what it learned (or why it could not). Returns the state.
    param($Settings, [long]$NowMs)
    $state = Read-PantheonAppUpdateState -Settings $Settings
    $state.checkedAt = $NowMs
    try {
        $r = Get-PantheonLatestRelease
        # A new version gets a fresh try: an earlier install problem was about the one before.
        if ([string]$state.latest -ne [string]$r.version) { $state.installProblem = $null }
        $state.latest = $r.version; $state.name = $r.name; $state.url = $r.url; $state.notes = $r.notes; $state.publishedAt = $r.publishedAt
        $state.zipUrl = $r.zipUrl; $state.shaUrl = $r.shaUrl; $state.problem = $null
    } catch { $state.problem = $_.Exception.Message }
    Write-PantheonAppUpdateState -Settings $Settings -State $state
    return $state
}

function Get-PantheonAppUpdateStatus {
    # What the page shows: the running version, the latest seen, whether it is newer, the switches, where this copy runs.
    param($Settings, $User, [string]$Current, [string]$RepoRoot)
    $s = Read-PantheonAppUpdateState -Settings $Settings
    $cur = ConvertTo-PantheonVersion $Current; $lat = ConvertTo-PantheonVersion ([string]$s.latest)
    $installedV = ConvertTo-PantheonVersion ([string]$s.installed)
    return [ordered]@{ current = $Current; latest = $s.latest; name = $s.name; url = $s.url; notes = $s.notes; publishedAt = $s.publishedAt
        available = [bool]($cur -and $lat -and $lat -gt $cur); checkedAt = $s.checkedAt; problem = $s.problem
        check = [string]$User.appUpdateCheck; auto = [string]$User.appAutoUpdate
        developer = (Test-PantheonDeveloperCopy -RepoRoot $RepoRoot); installedCopy = (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)
        installRoot = (Get-PantheonInstallRoot); installed = $s.installed; installing = [bool]$s.installing; installProblem = $s.installProblem
        restartNeeded = [bool]($installedV -and $cur -and $installedV -gt $cur -and (Test-PantheonInstalledCopy -RepoRoot $RepoRoot))
        canInstall = [bool]($s.zipUrl -and $s.shaUrl -and $lat -and $cur -and $lat -gt $cur) }
}

function Get-PantheonFile {
    # A URL or (tests) a local path into a file.
    param([string]$From, [string]$To)
    if ($From -match '^https?://') { Invoke-WebRequest -Uri $From -OutFile $To -Headers @{ 'User-Agent' = 'Pantheon-updater' } -TimeoutSec 300 -UseBasicParsing | Out-Null }
    else { Copy-Item -LiteralPath $From -Destination $To -Force }
}

function New-PantheonInstallLauncher {
    # <install root>\Start-Pantheon.cmd: starts the version named in current.txt.
    param([string]$InstallRoot)
    $cmd = @(
        '@echo off'
        'rem Starts the installed Pantheon: the version named in current.txt (the updater changes it).'
        'title Pantheon'
        'set /p PANTHEON_CURRENT=<"%~dp0current.txt"'
        'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0versions\%PANTHEON_CURRENT%\Pantheon\helper\Start-Pantheon.ps1"'
    ) -join "`r`n"
    [System.IO.File]::WriteAllText((Join-Path $InstallRoot 'Start-Pantheon.cmd'), $cmd + "`r`n", (New-Object System.Text.ASCIIEncoding))
}

function Install-PantheonAppUpdate {
    # Downloads the latest release's zip and checksum, checks the SHA-256, unpacks it into <install root>\versions\<v>,
    # and points current.txt at it. Refuses for a development folder. Returns { ok, version, path, problem }.
    param($Settings, [string]$RepoRoot, [long]$NowMs)
    $state = Read-PantheonAppUpdateState -Settings $Settings
    $out = [ordered]@{ ok = $false; version = [string]$state.latest; path = $null; problem = $null }
    try {
        if (-not $state.zipUrl -or -not $state.shaUrl) { throw 'The latest release has no zip and checksum to install.' }
        $v = [string](ConvertTo-PantheonVersion ([string]$state.latest))
        $root = Get-PantheonInstallRoot
        $versions = Join-Path $root 'versions'
        New-Item -ItemType Directory -Path $versions -Force | Out-Null
        $work = Join-Path $Settings.DataRoot 'updates'
        New-Item -ItemType Directory -Path $work -Force | Out-Null
        $zip = Join-Path $work "Pantheon-$v.zip"; $shaFile = $zip + '.sha256.txt'
        $state.installing = $true; $state.installProblem = $null; Write-PantheonAppUpdateState -Settings $Settings -State $state
        Get-PantheonFile -From $state.shaUrl -To $shaFile
        Get-PantheonFile -From $state.zipUrl -To $zip
        $want = ([regex]::Match([System.IO.File]::ReadAllText($shaFile), '[0-9a-fA-F]{64}')).Value.ToLowerInvariant()
        $got = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
        if (-not $want -or $want -ne $got) { throw 'The download does not match its checksum; nothing was installed.' }
        $target = Join-Path $versions $v
        $stage = $target + '.part'
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage)
        if (-not (Test-Path -LiteralPath (Join-Path $stage 'Pantheon\helper\Start-Pantheon.ps1'))) { throw 'The release zip does not hold Pantheon as expected; nothing was installed.' }
        if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
        Rename-Item -LiteralPath $stage -NewName (Split-Path $target -Leaf)
        [System.IO.File]::WriteAllText((Join-Path $root 'current.txt'), $v, (New-Object System.Text.ASCIIEncoding))
        New-PantheonInstallLauncher -InstallRoot $root
        $state.installed = $v; $state.installedAt = $NowMs
        $out.ok = $true; $out.path = $target
    } catch { $out.problem = $_.Exception.Message; $state.installProblem = $out.problem }
    $state.installing = $false
    Write-PantheonAppUpdateState -Settings $Settings -State $state
    return $out
}

function Install-PantheonCopyFromFolder {
    # (Developer only) Makes the separate install from a development folder's shipping files, for when no release can be
    # downloaded (the repository private): copies them into <install root>\versions\<version>\Pantheon and points
    # current.txt at it. The owner's choice of 2026-12-02: run Pantheon from a separate install the updater keeps current.
    param([string]$RepoRoot, [string[]]$Files, [string]$Version)
    $root = Get-PantheonInstallRoot
    $target = Join-Path (Join-Path $root 'versions') $Version
    $app = Join-Path $target 'Pantheon'
    if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Recurse -Force }
    foreach ($rel in $Files) {
        $to = Join-Path $app ($rel.Replace('/', '\'))
        New-Item -ItemType Directory -Path (Split-Path $to) -Force | Out-Null
        Copy-Item -LiteralPath (Join-Path $RepoRoot $rel) -Destination $to
    }
    [System.IO.File]::WriteAllText((Join-Path $root 'current.txt'), $Version, (New-Object System.Text.ASCIIEncoding))
    New-PantheonInstallLauncher -InstallRoot $root
    return $target
}

Export-ModuleMember -Function Get-PantheonInstallRoot, Test-PantheonDeveloperCopy, Test-PantheonInstalledCopy, ConvertTo-PantheonVersion, Read-PantheonAppUpdateState, Write-PantheonAppUpdateState,
    Get-PantheonLatestRelease, Invoke-PantheonAppUpdateCheck, Get-PantheonAppUpdateStatus, Install-PantheonAppUpdate, Install-PantheonCopyFromFolder, New-PantheonInstallLauncher
Export-ModuleMember -Variable AppUpdateEveryMs
