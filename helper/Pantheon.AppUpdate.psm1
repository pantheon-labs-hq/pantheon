# Pantheon's own updates from its GitHub releases (s57, 2026-12-02; the owner: "Update app from GitHub. App looks for
# updates and notifies user update is available via message from Cephalon and red pip ... Opt-in auto update if setting
# is toggled on ... Settings gets a new 'Update' tab"). Not the game's updates: those are Pantheon.Updater.psm1.
#
# The check asks GitHub's public API for the latest release of the repository (no login, nothing about the player: one
# GET with the program's name as its User-Agent), at most every 6 hours while the check is on. A release carries its zip
# (Pantheon-<version>.zip, built by tools\Build-Release.ps1 from the files the tests passed), a .sha256.txt beside it, and
# a .signed.txt: the maintainer's signature (Pantheon.Signature.psm1). Once this copy has release keys (release-keys.json)
# it installs only what one of them signed, and only a version newer than itself; the .sha256.txt is what copies
# older than the signature, and players installing by hand, go by.
# Installing downloads the zip, checks it, unpacks the zip into <install root>\versions\<version>, and points the
# install's launcher (<install root>\Start-Pantheon.cmd, which reads current.txt) at it. A copy run from a development
# folder (a git checkout: it has .git) is never written to: the owner's choice of 2026-12-02 is a separate install, so a
# development folder only hears that a version is out. (2026-12-24, the owner: no duplicated data on the PC) The download is deleted
# once it is unpacked or refused, and the older versions once the new one has run for a minute (Remove-PantheonOldVersions). PANTHEON_APPUPDATE=off turns the check off; PANTHEON_APPUPDATE_SOURCE
# (a local JSON file shaped like GitHub's release) and PANTHEON_INSTALL_ROOT are for tests.
Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Signature.psm1')
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1') -DisableNameChecking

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
    $state = [ordered]@{ checkedAt = 0; latest = $null; name = $null; url = $null; notes = $null; publishedAt = $null; zipUrl = $null; shaUrl = $null; signUrl = $null; problem = $null; installed = $null; installedAt = 0; installProblem = $null; installing = $false }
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
    # The latest release as { version, name, url, notes, publishedAt, zipUrl, shaUrl, signUrl } (GitHub's releases/latest, or the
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
    $zip = $null; $sha = $null; $sign = $null
    foreach ($a in @($r.assets)) {
        if ([string]$a.name -eq "Pantheon-$v.zip") { $zip = [string]$a.browser_download_url }
        if ([string]$a.name -eq "Pantheon-$v.zip.sha256.txt") { $sha = [string]$a.browser_download_url }
        if ([string]$a.name -eq "Pantheon-$v.zip.signed.txt") { $sign = [string]$a.browser_download_url }
    }
    $notes = [string]$r.body; if ($notes.Length -gt 3000) { $notes = $notes.Substring(0, 3000) }
    return [ordered]@{ version = [string]$v; name = [string]$r.name; url = [string]$r.html_url; notes = $notes; publishedAt = [string]$r.published_at; zipUrl = $zip; shaUrl = $sha; signUrl = $sign }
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
        $state.zipUrl = $r.zipUrl; $state.shaUrl = $r.shaUrl; $state.signUrl = $r.signUrl; $state.problem = $null
    } catch { $state.problem = $_.Exception.Message }
    Write-PantheonAppUpdateState -Settings $Settings -State $state
    return $state
}

function Get-PantheonAppUpdateStatus {
    # What the page shows: the running version, the latest seen, whether it is newer, the switches, where this copy runs,
    # whether releases must be signed (signed), and why a newer one can't be installed (blocked). $KeysPath: for the checks.
    param($Settings, $User, [string]$Current, [string]$RepoRoot, [string]$KeysPath = (Get-PantheonReleaseKeysPath))
    $s = Read-PantheonAppUpdateState -Settings $Settings
    $cur = ConvertTo-PantheonVersion $Current; $lat = ConvertTo-PantheonVersion ([string]$s.latest)
    $keys = Read-PantheonReleaseKeys -Path $KeysPath
    $newer = [bool]($cur -and $lat -and $lat -gt $cur)
    $blocked = $(if (-not $newer) { '' } elseif ($keys.problem) { $keys.problem } elseif ($keys.ready -and -not $s.signUrl) { "This release isn't signed by Pantheon's maker, so Pantheon won't install it." } else { '' })
    $installedV = ConvertTo-PantheonVersion ([string]$s.installed)
    return [ordered]@{ current = $Current; latest = $s.latest; name = $s.name; url = $s.url; notes = $s.notes; publishedAt = $s.publishedAt
        available = $newer; checkedAt = $s.checkedAt; problem = $s.problem
        check = [string]$User.appUpdateCheck; auto = [string]$User.appAutoUpdate
        developer = (Test-PantheonDeveloperCopy -RepoRoot $RepoRoot); installedCopy = (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)
        installRoot = (Get-PantheonInstallRoot); installed = $s.installed; installing = [bool]$s.installing; installProblem = $s.installProblem
        restartNeeded = [bool]($installedV -and $cur -and $installedV -gt $cur -and (Test-PantheonInstalledCopy -RepoRoot $RepoRoot))
        signed = [bool]$keys.ready; blocked = $blocked
        canInstall = [bool]($newer -and -not $blocked -and $s.zipUrl -and ($keys.ready -or $s.shaUrl)) }
}

function Get-PantheonFile {
    # A URL or (tests) a local path into a file.
    param([string]$From, [string]$To)
    $ProgressPreference = 'SilentlyContinue'   # Windows PowerShell's progress display makes a large download many times slower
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
        'if %errorlevel% equ 3 if not defined PANTHEON_QUIET_START pause'   # 3: the reason it could not start is in the window
    ) -join "`r`n"
    [System.IO.File]::WriteAllText((Join-Path $InstallRoot 'Start-Pantheon.cmd'), $cmd + "`r`n", (New-Object System.Text.ASCIIEncoding))
    # (2026-12-25) And one that removes it: asks first (helper\Uninstall-Pantheon.ps1). On one line, as this file goes too.
    $off = @(
        '@echo off'
        'rem Removes the installed Pantheon. It asks first what to keep.'
        'title Remove Pantheon'
        'set /p PANTHEON_CURRENT=<"%~dp0current.txt"'
        'cd /d "%SystemRoot%" & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0versions\%PANTHEON_CURRENT%\Pantheon\helper\Uninstall-Pantheon.ps1" & pause & exit'
    ) -join "`r`n"
    [System.IO.File]::WriteAllText((Join-Path $InstallRoot 'Uninstall-Pantheon.cmd'), $off + "`r`n", (New-Object System.Text.ASCIIEncoding))
}

function Install-PantheonAppUpdate {
    # Downloads the latest release's zip, checks it, unpacks it into <install root>\versions\<v>, and points current.txt
    # at it. Checked how: with release keys, the signature first (before the zip is fetched), then the zip against what
    # was signed; without any key yet, the zip against its published checksum. Returns { ok, version, path, problem }.
    # $KeysPath: the keys this copy trusts (its own; another file only in the checks).
    param($Settings, [string]$RepoRoot, [long]$NowMs, [string]$KeysPath = (Get-PantheonReleaseKeysPath))
    $state = Read-PantheonAppUpdateState -Settings $Settings
    $out = [ordered]@{ ok = $false; version = [string]$state.latest; path = $null; problem = $null }
    $zip = $null; $sideFile = $null; $stage = $null
    try {
        $keys = Read-PantheonReleaseKeys -Path $KeysPath
        if ($keys.problem) { throw $keys.problem }
        $v = [string](ConvertTo-PantheonVersion ([string]$state.latest))
        # (2026-12-26) Without one the folder to put it in would be versions itself: every installed version was removed.
        if (-not $v) { throw 'The latest release has no version number yet: look for updates again.' }
        if ($keys.ready) {
            if (-not $state.zipUrl -or -not $state.signUrl) { throw "The latest release isn't signed by Pantheon's maker; nothing was installed." }
        } elseif (-not $state.zipUrl -or -not $state.shaUrl) { throw 'The latest release has no zip and checksum to install.' }
        # Signed or not, an older release is never put in a newer one's place: it may hold a fault since mended. Nor the
        # same one, whose folder may be the one that runs. (2026-12-26, review: also in a copy without keys.)
        $running = ConvertTo-PantheonVersion ([string]([System.IO.File]::ReadAllText((Join-Path $RepoRoot 'version.json'), $script:AppUpdateUtf8) | ConvertFrom-Json).version)
        if (-not $v -or -not $running -or [version]$v -le $running) { throw "Version $v is not newer than this one; nothing was installed." }
        $root = Get-PantheonInstallRoot
        $versions = Join-Path $root 'versions'
        New-Item -ItemType Directory -Path $versions -Force | Out-Null
        $work = Join-Path $Settings.DataRoot 'updates'
        New-Item -ItemType Directory -Path $work -Force | Out-Null
        $zip = Join-Path $work "Pantheon-$v.zip"; $sideFile = $zip + $(if ($keys.ready) { '.signed.txt' } else { '.sha256.txt' })
        $state.installing = $true; $state.installProblem = $null; Write-PantheonAppUpdateState -Settings $Settings -State $state
        if ($keys.ready) {
            Get-PantheonFile -From $state.signUrl -To $sideFile
            $signed = Test-PantheonReleaseSignature -Text ([System.IO.File]::ReadAllText($sideFile)) -Version $v -Keys $keys
            Get-PantheonFile -From $state.zipUrl -To $zip
            Test-PantheonSignedFile -Path $zip -Signed $signed
        } else {
            Get-PantheonFile -From $state.shaUrl -To $sideFile
            Get-PantheonFile -From $state.zipUrl -To $zip
            $want = ([regex]::Match([System.IO.File]::ReadAllText($sideFile), '[0-9a-fA-F]{64}')).Value.ToLowerInvariant()
            $got = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
            if (-not $want -or $want -ne $got) { throw 'The download does not match its checksum; nothing was installed.' }
        }
        $target = Join-Path $versions $v
        $stage = $target + '.part'
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage)
        if (-not (Test-Path -LiteralPath (Join-Path $stage 'Pantheon\helper\Start-Pantheon.ps1'))) { throw 'The release zip does not hold Pantheon as expected; nothing was installed.' }
        # A version that has lost the keys could be given anything afterwards: a slip in the build must not get that far.
        if ($keys.ready -and -not (Read-PantheonReleaseKeys -Path (Join-Path $stage 'Pantheon\helper\release-keys.json')).ready) { throw 'The release has no release keys of its own; nothing was installed.' }
        # (2026-12-26, review) A folder of that version already there is renamed, not deleted first: when the new one can't
        # take its place, it is put back. The next start deletes it (Remove-PantheonOldVersions).
        $aside = ''
        if (Test-Path -LiteralPath $target) {
            $aside = $target + '.old'
            if (Test-Path -LiteralPath $aside) { Remove-Item -LiteralPath $aside -Recurse -Force }
            [System.IO.Directory]::Move($target, $aside)
        }
        try { [System.IO.Directory]::Move($stage, $target) } catch { if ($aside) { [System.IO.Directory]::Move($aside, $target) }; throw }
        # In one step: cut short, current.txt would name no version, and nothing would start.
        $currentFile = Join-Path $root 'current.txt'
        [System.IO.File]::WriteAllText($currentFile + '.part', $v, (New-Object System.Text.ASCIIEncoding))
        Move-PantheonFileOver -From ($currentFile + '.part') -To $currentFile
        New-PantheonInstallLauncher -InstallRoot $root
        $state.installed = $v; $state.installedAt = $NowMs
        $out.ok = $true; $out.path = $target
    } catch { $out.problem = $_.Exception.Message; $state.installProblem = $out.problem }
    # Neither the download nor a half-unpacked version is kept, whether the install worked or not.
    foreach ($left in @($zip, $sideFile, $stage)) { if ($left -and (Test-Path -LiteralPath $left)) { try { Remove-Item -LiteralPath $left -Recurse -Force } catch { } } }
    $state.installing = $false
    Write-PantheonAppUpdateState -Settings $Settings -State $state
    return $out
}

function Remove-PantheonOldVersions {
    # Deletes what earlier updates left: the other versions under <install root>\versions, and downloads in <data>\updates.
    # Only for the installed copy that current.txt names (never a development folder, nor an old copy still running), and
    # only folders and files with the names the updater gives; links are left alone. A folder is renamed before it is
    # deleted: Windows refuses that while something in it is in use, so a version still in use stays whole for the next
    # start. Settings, account and goals are not here: they live in their own folders. Returns what was removed.
    param($Settings, [string]$RepoRoot)
    $removed = New-Object System.Collections.Generic.List[string]
    if ((Test-PantheonDeveloperCopy -RepoRoot $RepoRoot) -or -not (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)) { return @() }
    $root = Get-PantheonInstallRoot; $versions = Join-Path $root 'versions'; $currentFile = Join-Path $root 'current.txt'
    if (-not (Test-Path -LiteralPath $currentFile)) { return @() }
    $current = [System.IO.File]::ReadAllText($currentFile).Trim()
    if (-not (ConvertTo-PantheonVersion $current) -or (Split-Path -Leaf (Split-Path -Parent $RepoRoot)) -ne $current) { return @() }
    foreach ($dir in @(Get-ChildItem -LiteralPath $versions -Directory -Force)) {
        if ($dir.Name -eq $current -or $dir.Name -notmatch '^\d+(\.\d+){1,3}(\.part|\.old)?$') { continue }
        if ($dir.Attributes -band [System.IO.FileAttributes]::ReparsePoint) { continue }
        try {
            $old = $dir.FullName
            if (-not $old.EndsWith('.old')) { $old += '.old'; [System.IO.Directory]::Move($dir.FullName, $old) }
            Remove-Item -LiteralPath $old -Recurse -Force
            $removed.Add($dir.Name)
        } catch { }
    }
    $work = Join-Path $Settings.DataRoot 'updates'
    if (Test-Path -LiteralPath $work) {
        foreach ($f in @(Get-ChildItem -LiteralPath $work -File -Force | Where-Object { $_.Name -match '^Pantheon-\d+(\.\d+){1,3}\.zip(\.(sha256|signed)\.txt)?$' })) {
            try { Remove-Item -LiteralPath $f.FullName -Force; $removed.Add($f.Name) } catch { }
        }
    }
    return @($removed)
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
    Get-PantheonLatestRelease, Invoke-PantheonAppUpdateCheck, Get-PantheonAppUpdateStatus, Install-PantheonAppUpdate, Remove-PantheonOldVersions, Install-PantheonCopyFromFolder, New-PantheonInstallLauncher
Export-ModuleMember -Variable AppUpdateEveryMs
