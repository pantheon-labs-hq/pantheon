# Pantheon's own updates from its GitHub releases (s57, 2026-12-02; the owner: "Update app from GitHub. App looks for
# updates and notifies user update is available via message from Cephalon and red pip ... Opt-in auto update if setting
# is toggled on ... Settings gets a new 'Update' tab"). Not the game's updates: those are Pantheon.Updater.psm1.
#
# The check asks GitHub's public API for the latest release of the repository (no login, nothing about the player: one
# GET with the program's name as its User-Agent), at most once an hour while the check is on. A release carries its zip
# (Pantheon-<version>.zip, built by tools\Build-Release.ps1 from the files the tests passed), a .sha256.txt beside it, and
# a .signed.txt: the maintainer's signature (Pantheon.Signature.psm1). Once this copy has release keys (release-keys.json)
# it installs only what one of them signed, and only a version newer than itself; the .sha256.txt is what copies
# older than the signature, and players installing by hand, go by.
# (2026-12-27, the owner: "When it notices an update, it should download it right away") With "Install updates by
# themselves" on, a new release's zip is downloaded and checked as soon as it is seen, beside the helper's own work, also
# during a mission (Save-PantheonAppUpdate), and kept in <data>\updates until it is installed: installing then takes seconds.
# Installing takes that download (checked again) or fetches the zip now, checks it, unpacks it into <install root>\versions\<version>, and points the
# install's launcher (<install root>\Start-Pantheon.cmd, which reads current.txt) at it. A copy run from a development
# folder (a git checkout: it has .git) is never written to: the owner's choice of 2026-12-02 is a separate install, so a
# development folder only hears that a version is out. (2026-12-24, the owner: no duplicated data on the PC) The download is deleted
# once it is unpacked or refused, and the older versions once the new one has run for a minute (Pantheon.OldCopies.psm1). PANTHEON_APPUPDATE=off turns the check off; PANTHEON_APPUPDATE_SOURCE
# (a local JSON file shaped like GitHub's release) and PANTHEON_INSTALL_ROOT are for tests.
Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Signature.psm1')
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1') -DisableNameChecking
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends

$script:AppUpdateRepo = 'pantheon-labs-hq/pantheon'
$script:AppUpdateEveryMs = 3600000
$script:DownloadNames = '^Pantheon-(\d+(\.\d+){1,3})\.zip(\.(sha256|signed)\.txt|\.part)?$'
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
    $slash = [System.IO.Path]::DirectorySeparatorChar   # (a backslash; the cloud's checks run on Linux)
    $root = [System.IO.Path]::GetFullPath((Join-Path (Get-PantheonInstallRoot) 'versions')).TrimEnd($slash) + $slash
    $here = [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd($slash) + $slash
    return $here.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)
}

function Get-PantheonNewerInstalled {
    # (2026-12-27, the owner: copies unzipped by hand update by themselves too) For a copy the player unpacked: the newer
    # one the updater installed beside it, @{ version; launcher }, or $null. Goes by what is on the disk, since the player
    # may have removed the installed copy. (2026-12-28) Also for an older installed version whose own folder was started. A
    # development folder, the installed copy itself, and a newer one that failed to start: always $null.
    param([string]$RepoRoot, [string]$Current)
    if (Test-PantheonDeveloperCopy -RepoRoot $RepoRoot) { return $null }
    $root = Get-PantheonInstallRoot; $names = Join-Path $root 'current.txt'; $launcher = Join-Path $root 'Start-Pantheon.cmd'
    if (-not (Test-Path -LiteralPath $names) -or -not (Test-Path -LiteralPath $launcher)) { return $null }
    $there = ConvertTo-PantheonVersion ([System.IO.File]::ReadAllText($names)); $here = ConvertTo-PantheonVersion $Current
    if (-not $there -or -not $here -or $there -le $here) { return $null }
    if (-not (Test-Path -LiteralPath (Join-Path $root "versions\$there\Pantheon\helper\Start-Pantheon.ps1"))) { return $null }
    if ([string]$there -eq (Get-PantheonFailedVersion)) { return $null }
    return @{ version = [string]$there; launcher = $launcher }
}

function Get-PantheonFailedVersion {
    # (2026-12-28) The installed version that stopped with an error in its first minute, so that the launcher started the one
    # before it (failed.txt, New-PantheonInstallLauncher), or ''. It is not started or installed by itself again; the next
    # release is.
    try { return [string](ConvertTo-PantheonVersion ([System.IO.File]::ReadAllText((Join-Path (Get-PantheonInstallRoot) 'failed.txt')))) } catch { return '' }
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
    $state = [ordered]@{ checkedAt = 0; latest = $null; name = $null; url = $null; notes = $null; publishedAt = $null; zipUrl = $null; shaUrl = $null; signUrl = $null; problem = $null; installed = $null; installedAt = 0; installProblem = $null; installing = $false; downloaded = $null; downloadProblem = $null; before = @(); leftBehind = @() }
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
            $r = (Invoke-PantheonWebRead -Uri $uri -Headers @{ 'User-Agent' = 'Pantheon-updater'; 'Accept' = 'application/vnd.github+json' } -TimeoutSec 15 -MaxBytes 4194304).Content | ConvertFrom-Json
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
    # Asks for the latest release and keeps what it learned (or why it could not). Returns the state. -Found: the answer a
    # background job already got, @{ release; problem }: nothing is asked then.
    param($Settings, [long]$NowMs, $Found = $null)
    $state = Read-PantheonAppUpdateState -Settings $Settings
    $state.checkedAt = $NowMs
    try {
        if ($Found -and $Found.problem) { throw [string]$Found.problem }
        $r = $(if ($Found) { $Found.release } else { Get-PantheonLatestRelease })
        # A new version gets a fresh try: an earlier problem was about the one before.
        if ([string]$state.latest -ne [string]$r.version) { $state.installProblem = $null; $state.downloadProblem = $null }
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
    # (2026-12-28) An installed version that failed to start, or whose files are gone, is none to start again into.
    $failed = Get-PantheonFailedVersion; $installProblem = $s.installProblem
    if ($failed -and $cur -and [version]$failed -gt $cur -and $lat -and $failed -eq [string]$lat) { $installProblem = "Version $failed stopped with an error while it started, so the version before it was started again. The next version is installed as usual." }
    if ($installedV -and $cur -and $installedV -gt $cur -and ([string]$installedV -eq $failed -or -not (Test-Path -LiteralPath (Join-Path (Get-PantheonInstallRoot) "versions\$installedV\Pantheon\helper\Start-Pantheon.ps1")))) { $installedV = $null }
    $beside = Get-PantheonNewerInstalled -RepoRoot $RepoRoot -Current $Current
    return [ordered]@{ current = $Current; latest = $s.latest; name = $s.name; url = $s.url; notes = $s.notes; publishedAt = $s.publishedAt
        available = $newer; checkedAt = $s.checkedAt; problem = $s.problem
        check = [string]$User.appUpdateCheck; auto = [string]$User.appAutoUpdate
        developer = (Test-PantheonDeveloperCopy -RepoRoot $RepoRoot); installedCopy = (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)
        installRoot = (Get-PantheonInstallRoot); installed = $(if ($beside) { $beside.version } elseif ($installedV) { [string]$installedV } else { $null }); installing = [bool]$s.installing; installProblem = $installProblem
        leftBehind = @($s.leftBehind | Where-Object { $_ })
        downloaded = [bool]($newer -and (Test-PantheonDownloadKept -Settings $Settings -State $s)); downloadProblem = $s.downloadProblem
        restartNeeded = [bool]($beside -or ($installedV -and $cur -and $installedV -gt $cur -and (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)))
        signed = [bool]$keys.ready; blocked = $blocked
        canInstall = [bool]($newer -and -not $blocked -and $s.zipUrl -and ($keys.ready -or $s.shaUrl)) }
}

function Get-PantheonFile {
    # A URL or (tests) a local path into a file.
    param([string]$From, [string]$To)
    if ($From -match '^https?://') { [void](Invoke-PantheonWebRead -Uri $From -OutFile $To -Headers @{ 'User-Agent' = 'Pantheon-updater' } -TimeoutSec 60 -WholeSec 3600 -MaxBytes 1073741824) }
    else { Copy-Item -LiteralPath $From -Destination $To -Force }
}

function Test-PantheonDownloadKept {
    # Whether the latest release's zip was downloaded, checked, and is still there.
    param($Settings, $State)
    return [bool]($State.downloaded -and [string]$State.downloaded -eq [string]$State.latest -and (Test-Path -LiteralPath (Join-Path $Settings.DataRoot "updates\Pantheon-$($State.latest).zip")))
}

function Get-PantheonCheckedRelease {
    # The latest release's zip in <data>\updates, checked: @{ version; zip; side; keys }. One kept there from before is
    # checked again and used; one that no longer passes is fetched anew. With release keys the signature is checked first
    # (before the zip is fetched), then the zip against what was signed; without any key, the zip against its published
    # checksum. The zip has its own name only once it is whole and right. Throws the reason; writes no state.
    param($Settings, $State, [string]$RepoRoot, [string]$KeysPath)
    $keys = Read-PantheonReleaseKeys -Path $KeysPath
    if ($keys.problem) { throw $keys.problem }
    $v = [string](ConvertTo-PantheonVersion ([string]$State.latest))
    # (2026-12-26) Without one the folder to put it in would be versions itself: every installed version was removed.
    if (-not $v) { throw 'The latest release has no version number yet: look for updates again.' }
    if ($keys.ready) {
        if (-not $State.zipUrl -or -not $State.signUrl) { throw "The latest release isn't signed by Pantheon's maker; nothing was installed." }
    } elseif (-not $State.zipUrl -or -not $State.shaUrl) { throw 'The latest release has no zip and checksum to install.' }
    # Signed or not, an older release is never put in a newer one's place: it may hold a fault since mended. Nor the
    # same one, whose folder may be the one that runs. (2026-12-26, review: also in a copy without keys.)
    $running = ConvertTo-PantheonVersion ([string]([System.IO.File]::ReadAllText((Join-Path $RepoRoot 'version.json'), $script:AppUpdateUtf8) | ConvertFrom-Json).version)
    if (-not $running -or [version]$v -le $running) { throw "Version $v is not newer than this one; nothing was installed." }
    $work = Join-Path $Settings.DataRoot 'updates'
    New-Item -ItemType Directory -Path $work -Force | Out-Null
    $zip = Join-Path $work "Pantheon-$v.zip"; $side = $zip + $(if ($keys.ready) { '.signed.txt' } else { '.sha256.txt' }); $part = $zip + '.part'
    $check = {
        param($Get)
        $text = [System.IO.File]::ReadAllText($side)
        if ($keys.ready) {
            $signed = Test-PantheonReleaseSignature -Text $text -Version $v -Keys $keys
            if ($Get) { Get-PantheonFile -From $State.zipUrl -To $part }
            Test-PantheonSignedFile -Path $(if ($Get) { $part } else { $zip }) -Signed $signed
        } else {
            if ($Get) { Get-PantheonFile -From $State.zipUrl -To $part }
            $want = ([regex]::Match($text, '[0-9a-fA-F]{64}')).Value.ToLowerInvariant()
            $got = (Get-FileHash -LiteralPath $(if ($Get) { $part } else { $zip }) -Algorithm SHA256).Hash.ToLowerInvariant()
            if (-not $want -or $want -ne $got) { throw 'The download does not match its checksum; nothing was installed.' }
        }
    }
    $kept = $false
    if ((Test-Path -LiteralPath $zip) -and (Test-Path -LiteralPath $side)) { try { [void](& $check $false); $kept = $true } catch { $kept = $false } }
    if (-not $kept) {
        try {
            if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
            Get-PantheonFile -From $(if ($keys.ready) { $State.signUrl } else { $State.shaUrl }) -To $side
            [void](& $check $true)
            [System.IO.File]::Move($part, $zip)
        } catch {
            foreach ($left in $part, $side) { if (Test-Path -LiteralPath $left) { try { Remove-Item -LiteralPath $left -Force } catch { Write-Host "Pantheon updates: $left could not be deleted." } } }
            throw
        }
    }
    return @{ version = $v; zip = $zip; side = $side; keys = $keys }
}

function Save-PantheonAppUpdate {
    # Downloads and checks the latest release without installing it, for a background job: $State is read, never written
    # (the helper's own thread keeps the file). Downloads of other versions go. Returns the version; throws the reason.
    param($Settings, $State, [string]$RepoRoot, [string]$KeysPath = (Get-PantheonReleaseKeysPath))
    $got = Get-PantheonCheckedRelease -Settings $Settings -State $State -RepoRoot $RepoRoot -KeysPath $KeysPath
    foreach ($f in @(Get-ChildItem -LiteralPath (Split-Path -Parent $got.zip) -File -Force | Where-Object { $_.Name -match $script:DownloadNames -and -not $_.Name.StartsWith("Pantheon-$($got.version).zip") })) {
        try { Remove-Item -LiteralPath $f.FullName -Force } catch { Write-Host "Pantheon updates: $($f.Name) could not be deleted." }
    }
    return $got.version
}

function Write-PantheonInstallFile {
    # A small file of the install, written in one step and only when it says something else: cmd may be reading it just now.
    param([string]$Path, [string]$Text, $Encoding = (New-Object System.Text.ASCIIEncoding))
    try { if ([System.IO.File]::ReadAllText($Path, $Encoding) -ceq $Text) { return $false } } catch { Write-Verbose 'not there yet' }
    [System.IO.File]::WriteAllText($Path + '.part', $Text, $Encoding)
    Move-PantheonFileOver -From ($Path + '.part') -To $Path
    return $true
}

function New-PantheonInstallLauncher {
    # <install root>\Start-Pantheon.cmd: starts the version named in current.txt, and only that one.
    # (2026-12-28, the owner: redundancies) It never leaves the player without a Pantheon:
    # - current.txt missing or damaged, or its version not there: the newest whole version in versions starts;
    # - a new version that stops with an error in its first minute (exit code 5; previous.txt is there until it has run that
    #   long): its name goes into failed.txt and the version before starts, then and from then on, until the next update.
    # Windows reads a .cmd by its place in the file, also one replaced while it runs. A launcher of 0.1.92 to 0.1.96 goes on
    # reading somewhere in the first 700 bytes, so those are empty lines and an end; the part that runs Pantheon is one
    # bracketed block, which is read whole before it begins.
    param([string]$InstallRoot)
    $script = 'Pantheon\helper\Start-Pantheon.ps1'
    $run = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File '
    $cmd = @('@echo off', 'goto start') + @('') * 350 + @(
        'exit /b'
        ':start'
        'rem Starts the installed Pantheon: the version named in current.txt (the updater changes it).'
        'title Pantheon'
        'set "PANTHEON_CURRENT="'
        'set "PANTHEON_FAILED="'
        'set "PANTHEON_BEFORE="'
        'set "PANTHEON_RUN="'
        'if exist "%~dp0current.txt" set /p PANTHEON_CURRENT=<"%~dp0current.txt"'
        'if exist "%~dp0failed.txt" set /p PANTHEON_FAILED=<"%~dp0failed.txt"'
        'if exist "%~dp0previous.txt" set /p PANTHEON_BEFORE=<"%~dp0previous.txt"'
        'if not defined PANTHEON_BEFORE goto pick'
        ('if exist "%~dp0versions\%PANTHEON_BEFORE%\' + $script + '" set "PANTHEON_BEFORE=%~dp0versions\%PANTHEON_BEFORE%\Pantheon"')
        'if not exist "%PANTHEON_BEFORE%\helper\Start-Pantheon.ps1" set "PANTHEON_BEFORE="'
        ':pick'
        'if not defined PANTHEON_CURRENT goto other'
        ('if exist "%~dp0versions\%PANTHEON_CURRENT%\' + $script + '" set "PANTHEON_RUN=%~dp0versions\%PANTHEON_CURRENT%\Pantheon"')
        'if not defined PANTHEON_BEFORE goto other'
        'if defined PANTHEON_RUN if not "%PANTHEON_FAILED%"=="%PANTHEON_CURRENT%" goto run'
        'set "PANTHEON_RUN=%PANTHEON_BEFORE%"'
        'set "PANTHEON_BEFORE="'
        ':other'
        'if defined PANTHEON_RUN goto run'
        ('for /f "delims=" %%v in (''dir /b /ad /o-d "%~dp0versions" ^| findstr /r /x "[0-9][0-9.]*"'') do if not defined PANTHEON_RUN if exist "%~dp0versions\%%v\' + $script + '" set "PANTHEON_RUN=%~dp0versions\%%v\Pantheon"')
        'if defined PANTHEON_RUN goto run'
        'echo.'
        'echo   Pantheon''s files are gone. Download it again: pantheon-labs-hq.com/download'
        'echo.'
        'pause'
        'exit /b 1'
        ':run'
        '('
        ($run + '"%PANTHEON_RUN%\helper\Start-Pantheon.ps1"')
        'if errorlevel 5 if not errorlevel 6 if defined PANTHEON_BEFORE if exist "%~dp0previous.txt" ('
        '>"%~dp0failed.txt" echo %PANTHEON_CURRENT%'
        ($run + '"%PANTHEON_BEFORE%\helper\Start-Pantheon.ps1"')
        ')'
        'if errorlevel 3 if not errorlevel 4 if not defined PANTHEON_QUIET_START pause'   # 3: the reason it could not start is in the window
        'exit /b'
        ')'
    ) -join "`r`n"
    [void](Write-PantheonInstallFile -Path (Join-Path $InstallRoot 'Start-Pantheon.cmd') -Text ($cmd + "`r`n"))
    # (2026-12-25) And one that removes it: asks first (helper\Uninstall-Pantheon.ps1). On one line, as this file goes too.
    $off = @(
        '@echo off'
        'rem Removes the installed Pantheon. It asks first what to keep.'
        'title Remove Pantheon'
        'set /p PANTHEON_CURRENT=<"%~dp0current.txt"'
        'cd /d "%SystemRoot%" & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0versions\%PANTHEON_CURRENT%\Pantheon\helper\Uninstall-Pantheon.ps1" & pause & exit'
    ) -join "`r`n"
    [void](Write-PantheonInstallFile -Path (Join-Path $InstallRoot 'Uninstall-Pantheon.cmd') -Text ($off + "`r`n"))
}

function Set-PantheonVersionBefore {
    # (2026-12-28) previous.txt: the copy the launcher goes back to when the version just installed stops with an error in its
    # first minute: an installed version's name, or the folder the player unpacked, in the letters cmd reads. A name those
    # letters can't write is left out: the launcher then has nothing to go back to, as before.
    param([string]$RepoRoot)
    $file = Join-Path (Get-PantheonInstallRoot) 'previous.txt'
    $text = $(if (Test-PantheonInstalledCopy -RepoRoot $RepoRoot) { Split-Path -Leaf (Split-Path -Parent $RepoRoot) } else { [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd('\', '/') })
    try {
        $letters = [System.Text.Encoding]::GetEncoding([System.Globalization.CultureInfo]::InstalledUICulture.TextInfo.OEMCodePage)
        if ($text.Contains('%') -or $letters.GetString($letters.GetBytes($text)) -cne $text) { throw 'letters cmd has no code for' }
        [void](Write-PantheonInstallFile -Path $file -Text $text -Encoding $letters)
    } catch { Write-Host "Pantheon updates: no version to go back to was noted ($($_.Exception.Message))."; if (Test-Path -LiteralPath $file) { [System.IO.File]::Delete($file) } }
}

function Repair-PantheonInstall {
    # (2026-12-28) For the installed copy that runs, once it has been up for a minute. The version current.txt names is proven:
    # previous.txt and failed.txt go. When current.txt is missing or damaged, or names a version that isn't there, it names this
    # one. The launcher and the uninstaller are written anew when they aren't this version's (an update's launcher comes from
    # the version that installed it). An older version still running, or one the launcher went back to, changes nothing.
    # Returns whether this copy is the current one.
    param([string]$RepoRoot)
    if ((Test-PantheonDeveloperCopy -RepoRoot $RepoRoot) -or -not (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)) { return $false }
    $root = Get-PantheonInstallRoot; $me = Split-Path -Leaf (Split-Path -Parent $RepoRoot); $currentFile = Join-Path $root 'current.txt'
    if (-not (ConvertTo-PantheonVersion $me)) { return $false }
    $named = ''; try { $named = [string](ConvertTo-PantheonVersion ([System.IO.File]::ReadAllText($currentFile))) } catch { $named = '' }
    if (-not $named -or -not (Test-Path -LiteralPath (Join-Path $root "versions\$named\Pantheon\helper\Start-Pantheon.ps1"))) { [void](Write-PantheonInstallFile -Path $currentFile -Text $me); $named = $me }
    if ($named -ne $me) { return $false }
    foreach ($f in 'previous.txt', 'failed.txt') { $p = Join-Path $root $f; if (Test-Path -LiteralPath $p) { [System.IO.File]::Delete($p) } }
    New-PantheonInstallLauncher -InstallRoot $root
    return $true
}

function Install-PantheonAppUpdate {
    # Takes the latest release's checked zip (Get-PantheonCheckedRelease: kept from before, or fetched now), unpacks it into
    # <install root>\versions\<v>, and points current.txt at it. Returns { ok, version, path, problem }.
    # $KeysPath: the keys this copy trusts (its own; another file only in the checks).
    param($Settings, [string]$RepoRoot, [long]$NowMs, [string]$KeysPath = (Get-PantheonReleaseKeysPath))
    $state = Read-PantheonAppUpdateState -Settings $Settings
    $out = [ordered]@{ ok = $false; version = [string]$state.latest; path = $null; problem = $null }
    $zip = $null; $sideFile = $null; $stage = $null
    try {
        $state.installing = $true; $state.installProblem = $null; Write-PantheonAppUpdateState -Settings $Settings -State $state
        $got = Get-PantheonCheckedRelease -Settings $Settings -State $state -RepoRoot $RepoRoot -KeysPath $KeysPath
        $v = $got.version; $zip = $got.zip; $sideFile = $got.side; $keys = $got.keys
        $root = Get-PantheonInstallRoot
        $versions = Join-Path $root 'versions'
        New-Item -ItemType Directory -Path $versions -Force | Out-Null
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
        # The launcher first, and what it goes back to; then current.txt, in one step: cut short anywhere, a whole version starts.
        New-PantheonInstallLauncher -InstallRoot $root
        Set-PantheonVersionBefore -RepoRoot $RepoRoot
        $failedFile = Join-Path $root 'failed.txt'; if (Test-Path -LiteralPath $failedFile) { [System.IO.File]::Delete($failedFile) }
        [void](Write-PantheonInstallFile -Path (Join-Path $root 'current.txt') -Text $v)
        # The folder the player unpacked goes once the new version runs (Pantheon.OldCopies.psm1).
        if (-not (Test-PantheonDeveloperCopy -RepoRoot $RepoRoot) -and -not (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)) { $state.before = @(@($state.before) + $RepoRoot | Where-Object { $_ } | Select-Object -Unique) }
        $state.installed = $v; $state.installedAt = $NowMs; $state.downloadProblem = $null
        $out.ok = $true; $out.path = $target
    } catch { $out.problem = $_.Exception.Message; $state.installProblem = $out.problem }
    # Neither the download nor a half-unpacked version is kept, whether the install worked or not.
    foreach ($left in @($zip, $sideFile, $stage)) { if ($left -and (Test-Path -LiteralPath $left)) { try { Remove-Item -LiteralPath $left -Recurse -Force } catch { } } }
    $state.installing = $false; $state.downloaded = $null
    Write-PantheonAppUpdateState -Settings $Settings -State $state
    return $out
}

function Get-PantheonOldVersions {
    # The folders under <install root>\versions that Remove-PantheonOldVersions deletes, by name: only for the installed copy that
    # current.txt names (never a development folder, nor an old copy still running).
    param([string]$RepoRoot)
    if ((Test-PantheonDeveloperCopy -RepoRoot $RepoRoot) -or -not (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)) { return @() }
    $versions = Join-Path (Get-PantheonInstallRoot) 'versions'; $currentFile = Join-Path (Get-PantheonInstallRoot) 'current.txt'
    if (-not (Test-Path -LiteralPath $currentFile)) { return @() }
    $current = [System.IO.File]::ReadAllText($currentFile).Trim()
    if (-not (ConvertTo-PantheonVersion $current) -or (Split-Path -Leaf (Split-Path -Parent $RepoRoot)) -ne $current) { return @() }
    return @(Get-ChildItem -LiteralPath $versions -Directory -Force | Where-Object { $_.Name -ne $current -and $_.Name -match '^\d+(\.\d+){1,3}(\.part|\.old)?$' -and -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) } | ForEach-Object Name)
}

function Remove-PantheonOldVersions {
    # Deletes what earlier updates left: the other versions under <install root>\versions, and downloads in <data>\updates.
    # Only for the installed copy that current.txt names (never a development folder, nor an old copy still running), and
    # only folders and files with the names the updater gives (a download newer than this copy waits to be installed, and stays); links are left alone. A folder is renamed before it is
    # deleted: Windows refuses that while something in it is in use, so a version still in use stays whole for the next
    # start. Settings, account and goals are not here: they live in their own folders. Returns what was removed.
    param($Settings, [string]$RepoRoot)
    $removed = New-Object System.Collections.Generic.List[string]
    if ((Test-PantheonDeveloperCopy -RepoRoot $RepoRoot) -or -not (Test-PantheonInstalledCopy -RepoRoot $RepoRoot)) { return @() }
    $root = Get-PantheonInstallRoot; $versions = Join-Path $root 'versions'; $currentFile = Join-Path $root 'current.txt'
    if (-not (Test-Path -LiteralPath $currentFile)) { return @() }
    $current = [System.IO.File]::ReadAllText($currentFile).Trim()
    if (-not (ConvertTo-PantheonVersion $current) -or (Split-Path -Leaf (Split-Path -Parent $RepoRoot)) -ne $current) { return @() }
    foreach ($name in @(Get-PantheonOldVersions -RepoRoot $RepoRoot)) {
        try {
            $from = Join-Path $versions $name; $old = $from
            if (-not $old.EndsWith('.old')) {
                $old += '.old'
                # (a removal cut short earlier left that name: it goes first, or the rename would fail every time)
                if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
                [System.IO.Directory]::Move($from, $old)
            }
            if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force }
            $removed.Add($name)
        } catch { Write-Host "Pantheon updates: the older version $name is still in use; tried again later." }
    }
    $work = Join-Path $Settings.DataRoot 'updates'
    if (Test-Path -LiteralPath $work) {
        foreach ($f in @(Get-ChildItem -LiteralPath $work -File -Force | Where-Object { $_.Name -match $script:DownloadNames })) {
            [void]($f.Name -match $script:DownloadNames)
            if (-not $f.Name.EndsWith('.part') -and [version]$Matches[1] -gt [version]$current) { continue }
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

Export-ModuleMember -Function Get-PantheonInstallRoot, Test-PantheonDeveloperCopy, Test-PantheonInstalledCopy, Get-PantheonNewerInstalled, ConvertTo-PantheonVersion, Read-PantheonAppUpdateState, Write-PantheonAppUpdateState,
    Get-PantheonLatestRelease, Invoke-PantheonAppUpdateCheck, Get-PantheonAppUpdateStatus, Test-PantheonDownloadKept, Save-PantheonAppUpdate, Install-PantheonAppUpdate, Remove-PantheonOldVersions, Get-PantheonOldVersions, Repair-PantheonInstall, Get-PantheonFailedVersion, Install-PantheonCopyFromFolder, New-PantheonInstallLauncher
Export-ModuleMember -Variable AppUpdateEveryMs
