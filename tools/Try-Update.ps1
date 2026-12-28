<#
Tries the update a player will make, before a release: from the last public release's zip to this tree, with the last release's
own updater, since that is the code which runs on players' PCs. (2026-12-28; two releases in a row had a fault here that only
such a trial showed.) Not part of the suite: it needs that zip, and minutes.
Usage: powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\Try-Update.ps1 -Before <Pantheon-x.y.z.zip>
What it does, all in one scratch folder that it deletes at the end (-Keep leaves it):
  1. makes three made-up releases of this tree: the next version, the one after it, and one that stops with an error as it starts.
     They carry throwaway release keys and are signed with them; the real keys are never looked for;
  2. a copy of the last release, unpacked as a player does, starts, finds the next version, installs it and starts it;
  3. the same for a copy the updater installed, whose launcher runs while it is replaced;
  4. that one then updates by itself to the version after, which must be signed;
  5. and to the one that can't start, after which the version before must be back.
After each step: which version answers, that every file is the released one, and that no older copy, download or shortcut is left.
In PowerShell 7 on Linux nothing can be started: there only the last release's installer and this tree's tidying run.
It refuses to begin while a player's Pantheon runs on this PC: the new version stops older ones, and would stop that one too.
Its Pantheons use a free port, show no window or tray icon, read no game, log or account, and ask the internet for nothing.
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
param([Parameter(Mandatory = $true)][string]$Before, [switch]$Keep)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$onWindows = [IO.Path]::DirectorySeparatorChar -eq '\'
$ps = [Diagnostics.Process]::GetCurrentProcess().MainModule.FileName
$utf8 = New-Object Text.UTF8Encoding($false)
Add-Type -AssemblyName System.IO.Compression.FileSystem
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Release.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Signing.psm1') -Force -DisableNameChecking
$script:tuRun = 0; $script:tuBad = 0
function Test-Try {
    param([string]$Name, [scriptblock]$Check)
    $script:tuRun++; $why = ''
    try { $ok = [bool](& $Check) } catch { $ok = $false; $why = " ($($_.Exception.Message))" }
    if (-not $ok) { $script:tuBad++ }
    Write-Output ($(if ($ok) { 'ok   ' } else { 'FAIL ' }) + $Name + $why)
}
if ($onWindows) {
    foreach ($p in @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'")) {
        $m = [regex]::Match([string]$p.CommandLine, '-File\s+"?([^"]+?)[\\/]helper[\\/]Start-Pantheon\.ps1"?\s*$', 'IgnoreCase')
        if ($m.Success -and -not (Test-Path -LiteralPath (Join-Path $m.Groups[1].Value '.git'))) { throw 'A player''s Pantheon runs on this PC, and the trial would stop it. Quit that one first. (A development folder may run.)' }
    }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-try-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$free = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback, 0); $free.Start(); $port = $free.LocalEndpoint.Port; $free.Stop()
$origin = "http://127.0.0.1:$port"; $none = Join-Path $scratch 'none'
$set = @{
    PANTHEON_TEST = '1'; PANTHEON_PORT = "$port"; PANTHEON_NO_BROWSER = '1'; PANTHEON_NO_TRAY = '1'; PANTHEON_NO_SCREEN = '1'; PANTHEON_OVERLAY = 'off'; PANTHEON_WATCH = 'off'; PANTHEON_UPDATER = 'off'
    PANTHEON_NO_AUTODATA = '1'; PANTHEON_NEWS_AUTO = '0'; PANTHEON_VIDEOS_AUTO = '0'; PANTHEON_TILES_AUTO = '0'; PANTHEON_WIKI = 'off'; PANTHEON_MARKET = 'off'; PANTHEON_RELAY = 'off'; PANTHEON_DE_DROPS = 'off'; PANTHEON_DROPS_BASE = 'off'
    PANTHEON_WORLDSTATE = (Join-Path $repo 'tests/fixtures/worldstate.sample.json'); PANTHEON_ALECA_FILE = (Join-Path $none 'lastData.dat'); PANTHEON_EELOG = (Join-Path $none 'EE.log'); PANTHEON_LOCALAPPDATA = $none; PANTHEON_WARFRAME_LOGS = $none; PANTHEON_OLLAMA = 'http://127.0.0.1:9'
    PANTHEON_APPUPDATE = $null; PANTHEON_APPUPDATE_SOURCE = (Join-Path $scratch 'release.json'); PANTHEON_QUIET_START = $null; PANTHEON_BEFORE = $null; PANTHEON_LINK_KEY = $null; PANTHEON_DRYRUN = $null
    PANTHEON_HOME = $null; PANTHEON_CONFIG = $null; PANTHEON_INSTALL_ROOT = $null; PANTHEON_SHORTCUT_DESKTOP = $null; PANTHEON_SHORTCUT_STARTMENU = $null; PANTHEON_SHORTCUT_TASKBAR = $null
}
$kept = @{}; foreach ($k in $set.Keys) { $kept[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $set[$k]) }

# ---------- Asking the Pantheon that runs ----------
function Get-TryKey { $page = (New-Object Net.WebClient).DownloadString("$origin/"); return [regex]::Match($page, 'name="pantheon-token" content="([0-9a-f]{64})"').Groups[1].Value }
function Invoke-Try {
    param([string]$Path, [switch]$Post)
    $ask = @{ Uri = $origin + $Path; Headers = @{ 'X-Pantheon-Token' = (Get-TryKey) }; TimeoutSec = 240; UseBasicParsing = $true }
    if ($Post) { $ask.Method = 'Post'; $ask.Body = '{}'; $ask.ContentType = 'application/json' }
    return Invoke-RestMethod @ask
}
function Get-TryVersion { try { return [string](Invoke-Try '/api/status').version } catch { return '' } }
function Wait-Try { param([scriptblock]$For, [int]$Seconds) $c = [Diagnostics.Stopwatch]::StartNew(); while ($c.Elapsed.TotalSeconds -lt $Seconds) { if (& $For) { return $true }; Start-Sleep -Milliseconds 700 }; return $false }
function Get-TryProcesses { @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'cmd.exe'" | Where-Object { [string]$_.CommandLine -match [regex]::Escape($scratch) -and $_.ProcessId -ne $PID }) }
function Stop-Try {
    try { [void](Invoke-Try '/api/stop' -Post) } catch { Write-Verbose 'none runs' }
    [void](Wait-Try { -not @(Get-TryProcesses).Count } 20)
    foreach ($p in @(Get-TryProcesses)) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
}

# ---------- Made-up releases of this tree ----------
$pass = 'made up for this run only'; $keyFile = Join-Path $scratch 'throwaway.key'; $signRepo = Join-Path $scratch 'signrepo'
$release = {
    # -> { version; zip; manifest }. $Broken: it stops with an error as it starts.
    param([string]$Version, [string]$KeysFile, [bool]$Broken = $false)
    $stage = Join-Path $scratch "stage-$Version"; $app = Join-Path $stage 'Pantheon'
    $entries = foreach ($rel in Get-PantheonShippingFiles -RepoRoot $repo) {
        $to = Join-Path $app $rel; [void][IO.Directory]::CreateDirectory((Split-Path -Parent $to)); [IO.File]::Copy((Join-Path $repo $rel), $to, $true)
        if ($rel -ceq 'version.json') { [IO.File]::WriteAllText($to, ('{ "version": "' + $Version + '", "needs": "0.0.1", "at": 1 }'), $utf8) }
        elseif ($rel -ceq 'helper/release-keys.json') { [IO.File]::Copy($KeysFile, $to, $true) }
        elseif ($rel -ceq 'helper/Pantheon.Helper.psm1') {
            $t = [IO.File]::ReadAllText($to, $utf8); $n = [regex]::Replace($t, '\$script:PantheonVersion = ''[^'']+''', ('$$script:PantheonVersion = ''' + $Version + ''''))
            if ($t -cnotmatch '\$script:PantheonVersion = ''[^'']+''') { throw 'The helper''s version was not found.' }
            [IO.File]::WriteAllText($to, $(if ($Broken) { "throw 'made up: this version cannot start'`r`n" } else { '' }) + $n, $utf8)
        }
        [ordered]@{ path = $rel; size = (New-Object IO.FileInfo $to).Length; sha256 = (Get-PantheonFileSha256 -Path $to) }
    }
    [IO.File]::WriteAllText((Join-Path $app 'manifest.json'), ([ordered]@{ product = 'Pantheon'; version = $Version; files = @($entries) } | ConvertTo-Json -Depth 4), $utf8)
    $zip = Join-Path $scratch "Pantheon-$Version.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($stage, $zip, [IO.Compression.CompressionLevel]::Fastest, $false); Remove-Item -LiteralPath $stage -Recurse -Force
    [IO.File]::WriteAllText("$zip.sha256.txt", (Get-PantheonFileSha256 -Path $zip) + "  Pantheon-$Version.zip`r`n")
    [void](New-PantheonReleaseSignature -ZipPath $zip -KeyFile $keyFile -Passphrase $pass -RepoRoot $signRepo)
    return [pscustomobject]@{ version = $Version; zip = $zip; files = @($entries) }
}
$offer = {
    param($Release)
    $assets = foreach ($e in '', '.sha256.txt', '.signed.txt') { @{ name = "Pantheon-$($Release.version).zip$e"; browser_download_url = $Release.zip + $e } }
    [IO.File]::WriteAllText($env:PANTHEON_APPUPDATE_SOURCE, (ConvertTo-Json -Depth 4 -InputObject @{ tag_name = "v$($Release.version)"; name = "Pantheon $($Release.version)"; html_url = ''; body = 'made up'; published_at = ''; assets = @($assets) }), $utf8)
}
# A state of its own for each case: data, settings, install and shortcut folders.
$case = {
    param([string]$Name)
    $script:tuCase = Join-Path $scratch $Name
    foreach ($p in @(('HOME', 'data'), ('CONFIG', 'config'), ('INSTALL_ROOT', 'install'), ('SHORTCUT_DESKTOP', 'desktop'), ('SHORTCUT_STARTMENU', 'startmenu'), ('SHORTCUT_TASKBAR', 'taskbar'))) { $d = Join-Path $script:tuCase $p[1]; [void][IO.Directory]::CreateDirectory($d); [Environment]::SetEnvironmentVariable('PANTHEON_' + $p[0], $d) }
}
$unpack = { param([string]$To) [void][IO.Directory]::CreateDirectory($To); [IO.Compression.ZipFile]::ExtractToDirectory($Before, $To)
    # (a zip made on Windows, opened on Linux: its names hold backslashes)
    if (-not $onWindows) { foreach ($f in @([IO.Directory]::GetFiles($To))) { $r = [IO.Path]::GetFileName($f); if ($r.Contains('\')) { $n = Join-Path $To $r.Replace('\', '/'); [void][IO.Directory]::CreateDirectory((Split-Path -Parent $n)); [IO.File]::Move($f, $n) } } } }
$holds = { param($File) $p = Join-Path $env:PANTHEON_INSTALL_ROOT $File; if (Test-Path -LiteralPath $p) { [IO.File]::ReadAllText($p).Trim() } else { '-' } }
$versions = { (@(Get-ChildItem -LiteralPath (Join-Path $env:PANTHEON_INSTALL_ROOT 'versions') | ForEach-Object Name | Sort-Object) -join ',') }
$whole = {
    # Every file of a release is in the installed copy, unchanged, and nothing beside them.
    param($Release)
    $root = Join-Path $env:PANTHEON_INSTALL_ROOT "versions/$($Release.version)/Pantheon"
    $odd = @($Release.files | Where-Object { $f = Join-Path $root $_.path; -not (Test-Path -LiteralPath $f) -or (Get-PantheonFileSha256 -Path $f) -cne $_.sha256 } | ForEach-Object { $_.path })
    $n = @(Get-ChildItem -LiteralPath $root -Recurse -File -Force).Count - 1   # (the manifest itself)
    if ($odd.Count -or $n -ne $Release.files.Count) { throw "$($odd.Count) files differ ($(@($odd | Select-Object -First 3) -join ', ')), $n there of $($Release.files.Count)" }
    $true
}
$starters = {
    # What the shortcuts start: the folders of their Start-Pantheon.cmd.
    $shell = New-Object -ComObject WScript.Shell
    @(foreach ($d in $env:PANTHEON_SHORTCUT_DESKTOP, $env:PANTHEON_SHORTCUT_STARTMENU) { foreach ($f in @(Get-ChildItem -LiteralPath $d -Filter '*.lnk')) { [regex]::Match([string]$shell.CreateShortcut($f.FullName).Arguments, '"([^"]+)\\Start-Pantheon\.cmd"').Groups[1].Value } })
}

try {
    [void][IO.Directory]::CreateDirectory($none)
    $was = [version][regex]::Match((Split-Path -Leaf $Before), '^Pantheon-(\d+\.\d+\.\d+)').Groups[1].Value
    $names = 1..3 | ForEach-Object { "$($was.Major).$($was.Minor).$($was.Build + $_)" }
    $pub = New-PantheonReleaseKeyFile -Path $keyFile -Use 'everyday' -Passphrase $pass; $keys = Join-Path $scratch 'keys.json'; Write-PantheonReleaseKeys -Path $keys -Keys @($pub)
    # (the signing tool asks a repository's newest tag which keys players' copies know)
    [void][IO.Directory]::CreateDirectory((Join-Path $signRepo 'helper')); [IO.File]::Copy($keys, (Join-Path $signRepo 'helper/release-keys.json'))
    $git = { param([string[]]$a) $e = $ErrorActionPreference; $ErrorActionPreference = 'Continue'; try { [void](& git -C $signRepo -c user.name=made-up -c user.email=made-up@example.invalid -c core.autocrlf=false -c commit.gpgsign=false -c tag.gpgsign=false @a 2>&1) } finally { $ErrorActionPreference = $e }; if ($LASTEXITCODE) { throw "git $($a -join ' ') failed" } }
    & $git @('init', '-q'); & $git @('add', '-A'); & $git @('commit', '-q', '-m', 'made up'); & $git @('tag', 'v0.0.1')
    $next = & $release $names[0] $keys
    if ($onWindows) { $after = & $release $names[1] $keys; $broken = & $release $names[2] $keys $true }
    Write-Output "From $was to $($next.version), $(@($next.files).Count) files."

    foreach ($kind in 'unpacked', 'installed') {
        & $case $kind; & $offer $next
        $zipDir = Join-Path $script:tuCase "Downloads/Pantheon-$was"; $copy = Join-Path $zipDir 'Pantheon'
        if ($kind -eq 'installed') { $zipDir = Join-Path $env:PANTHEON_INSTALL_ROOT "versions/$was"; $copy = Join-Path $zipDir 'Pantheon' }
        & $unpack $zipDir
        $oldUpdater = Join-Path $copy 'helper/Pantheon.AppUpdate.psm1'
        if ($kind -eq 'installed') { & $ps -NoProfile -Command "Import-Module '$oldUpdater' -DisableNameChecking; New-PantheonInstallLauncher -InstallRoot '$($env:PANTHEON_INSTALL_ROOT)'; [IO.File]::WriteAllText('$(Join-Path $env:PANTHEON_INSTALL_ROOT 'current.txt')', '$was')" }

        if (-not $onWindows) {
            # The last release's installer in a process of its own, then this tree's tidying in the new copy's.
            $said = & $ps -NoProfile -Command "Import-Module '$oldUpdater' -DisableNameChecking; `$s = [pscustomobject]@{ DataRoot = '$($env:PANTHEON_HOME)' }; [void](Invoke-PantheonAppUpdateCheck -Settings `$s -NowMs 1); `$r = Install-PantheonAppUpdate -Settings `$s -RepoRoot '$copy' -NowMs 2; [string]`$r.ok + ' ' + `$r.problem"
            Test-Try "$($kind): the last release installs this one" { if ("$said".Trim() -cne 'True') { throw "$said" }; (& $holds 'current.txt') -ceq $next.version }
            Test-Try "$($kind): every file of it is there, unchanged" { & $whole $next }
            $new = Join-Path $env:PANTHEON_INSTALL_ROOT "versions/$($next.version)/Pantheon"
            [void](& $ps -NoProfile -Command "Import-Module '$new/helper/Pantheon.OldCopies.psm1' -DisableNameChecking; [void](Complete-PantheonUpdate -Settings ([pscustomobject]@{ DataRoot = '$($env:PANTHEON_HOME)' }) -RepoRoot '$new' -Starters '$copy' -Running @())")
            Test-Try "$($kind): and the older copy is deleted" { if (Test-Path -LiteralPath $zipDir) { throw "$(@(Get-ChildItem -LiteralPath $zipDir -Recurse -File).Count) files left" }; (& $versions) -ceq $next.version }
            continue
        }

        $start = $(if ($kind -eq 'installed') { Join-Path $env:PANTHEON_INSTALL_ROOT 'Start-Pantheon.cmd' } else { Join-Path $copy 'Start-Pantheon.cmd' })
        Start-Process -FilePath $start -WorkingDirectory (Split-Path -Parent $start) -WindowStyle Minimized
        Test-Try "$($kind): the last release starts, and finds the new version" { if (-not (Wait-Try { (Get-TryVersion) -ceq "$was" } 90)) { throw "it answers '$(Get-TryVersion)'" }; $u = Invoke-Try '/api/appupdate/check' -Post; $u.available -and $u.canInstall -and $u.latest -ceq $next.version }
        if ($kind -eq 'unpacked') { Test-Try 'unpacked: its shortcuts start the unpacked folder' { $f = @(& $starters | Select-Object -Unique); $f.Count -eq 1 -and $f[0] -eq $copy } }
        $clock = [Diagnostics.Stopwatch]::StartNew()
        Test-Try "$($kind): installs it when asked, and starts it" { $r = Invoke-Try '/api/appupdate/install' -Post; if (-not $r.ok) { throw $r.problem }; [void](Invoke-Try '/api/appupdate/restart' -Post); if (-not (Wait-Try { (Get-TryVersion) -ceq $next.version } 90)) { throw "'$(Get-TryVersion)' answers" }; $true }
        Write-Output "     ($([int]$clock.Elapsed.TotalSeconds) s from the press to the new version's answer)"
        Test-Try "$($kind): every file of it is there, unchanged" { & $whole $next }
        Test-Try "$($kind): within three minutes the older copy is deleted, and nothing is left behind" {
            if (-not (Wait-Try { -not (Test-Path -LiteralPath $zipDir) -and (& $holds 'Start-Pantheon.cmd') -match 'failed\.txt' } 180)) { throw "left: $(& $versions); $(Test-Path -LiteralPath $zipDir)" }
            if (-not (Wait-Try { -not (Invoke-Try '/api/appupdate').leftBehind } 30)) { throw 'the page still names one' }; (& $versions) -ceq $next.version }
        Test-Try "$($kind): the shortcuts start the installed copy" { $f = @(& $starters | Select-Object -Unique); if ($f.Count -ne 1 -or $f[0] -ne $env:PANTHEON_INSTALL_ROOT) { throw ($f -join '; ') }; $true }
        Test-Try "$($kind): one Pantheon runs, and no console of the older one waits" { $n = @(Get-TryProcesses | Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -match 'Start-Pantheon\.ps1' }).Count; $c = @(Get-TryProcesses | Where-Object Name -eq 'cmd.exe').Count; if ($n -ne 1 -or $c -gt 1) { throw "$n Pantheons, $c consoles" }; $true }
        if ($kind -eq 'unpacked') { Stop-Try; continue }

        # By itself from here on: a look is due once the last one is old.
        $due = { $p = Join-Path $env:PANTHEON_HOME 'appupdate.json'; $f = @(Get-ChildItem -LiteralPath $env:PANTHEON_HOME -Recurse -Filter 'appupdate.json')[0].FullName; $s = [IO.File]::ReadAllText($f, $utf8) | ConvertFrom-Json; $s.checkedAt = 0; [IO.File]::WriteAllText($f, ($s | ConvertTo-Json -Depth 4), $utf8) }
        $go = {
            # Waits for $Version. Where somebody uses this PC Pantheon asks first: then the answer is yes.
            param([string]$Version, [scriptblock]$Done, [int]$Seconds)
            $c = [Diagnostics.Stopwatch]::StartNew(); $said = 'by itself'
            while ($c.Elapsed.TotalSeconds -lt $Seconds) {
                if (& $Done) { return $said }
                if ($said -eq 'by itself' -and $c.Elapsed.TotalSeconds -gt 100) { try { $u = Invoke-Try '/api/appupdate'; if ($u.downloaded -and $u.latest -ceq $Version) { $said = 'after a yes'; [void](Invoke-Try '/api/appupdate/install' -Post); [void](Invoke-Try '/api/appupdate/restart' -Post) } } catch { Write-Verbose 'between two' } }
                Start-Sleep -Milliseconds 700
            }
            throw "'$(Get-TryVersion)' answers; $((Invoke-Try '/api/appupdate') | ConvertTo-Json -Compress -Depth 3)"
        }
        & $offer $after; & $due
        Test-Try 'the new version downloads, checks the signature of, installs and starts the one after it' { $h = & $go $after.version { (Get-TryVersion) -ceq $after.version } 300; Write-Host "     ($h)"; & $whole $after }
        Test-Try 'and that one deletes it' { if (-not (Wait-Try { (& $versions) -ceq $after.version -and (& $holds 'previous.txt') -ceq '-' } 180)) { throw (& $versions) }; $true }
        & $offer $broken; & $due
        Test-Try 'a version that can''t start: the one before is back by itself' { $h = & $go $broken.version { (& $holds 'failed.txt') -ceq $broken.version -and (Get-TryVersion) -ceq $after.version } 300; Write-Host "     ($h)"; $true }
        Test-Try 'it says why, and doesn''t try that version again' { Start-Sleep -Seconds 100; $u = Invoke-Try '/api/appupdate'; if ($u.installProblem -notmatch 'stopped with an error') { throw ($u | ConvertTo-Json -Compress -Depth 3) }; (Get-TryVersion) -ceq $after.version }
        Stop-Try
        Start-Process -FilePath $start -WorkingDirectory (Split-Path -Parent $start) -WindowStyle Minimized
        Test-Try 'and it is the one that starts the next time' { if (-not (Wait-Try { (Get-TryVersion) -ceq $after.version } 90)) { throw "'$(Get-TryVersion)' answers" }; $true }
        Stop-Try
    }
} catch {
    $script:tuBad++; $script:tuRun++
    Write-Output ('FAIL the trial stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    if ($onWindows) { Stop-Try }
    foreach ($k in $kept.Keys) { [Environment]::SetEnvironmentVariable($k, $kept[$k]) }
    if ($Keep) { Write-Output "Kept: $scratch" } else { Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue; if (Test-Path -LiteralPath $scratch) { Write-Output "Not all of $scratch could be deleted." } }
}
Write-Output "$($script:tuRun) checks, $($script:tuBad) failed"
exit [int][bool]$script:tuBad
