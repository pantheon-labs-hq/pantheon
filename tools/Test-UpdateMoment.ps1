<#
Checks when Pantheon downloads its own update, and when it installs it and starts again (2026-12-26, 2026-12-27): the
download at once, the install only between missions, asking first while Pantheon is the window in front, and without taking
the focus (helper/Pantheon.Helper.psm1: Get-PantheonUpdateMoment, Update-PantheonAppUpdateWatch, Get-PantheonQuietStart,
Start-PantheonLauncherAgain). Runs in Windows PowerShell 5.1 (called by tools/Test-Pantheon.ps1) and on Linux with
PowerShell 7 (tools/test-cloud.sh updates).
Made-up states only: no game is looked for, the one installed is made up and goes into the scratch folder, and no launcher is started (what would be is caught here).
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-moment-' + [guid]::NewGuid().ToString('N'))
$kept = @{ PANTHEON_HOME = $env:PANTHEON_HOME; PANTHEON_CONFIG = $env:PANTHEON_CONFIG; PANTHEON_QUIET_START = $env:PANTHEON_QUIET_START; PANTHEON_INSTALL_ROOT = $env:PANTHEON_INSTALL_ROOT; PANTHEON_APPUPDATE = $env:PANTHEON_APPUPDATE; PANTHEON_APPUPDATE_SOURCE = $env:PANTHEON_APPUPDATE_SOURCE; PANTHEON_TEST_GAME_RUNNING = $env:PANTHEON_TEST_GAME_RUNNING }
$env:PANTHEON_HOME = $scratch; $env:PANTHEON_CONFIG = Join-Path $scratch 'config'
$script:umRun = 0; $script:umBad = 0
function Test-Moment([string]$Name, [scriptblock]$Body) {
    $script:umRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:umBad++; Write-Output "FAIL $Name$said" }
}
try {
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $helper = Get-Module Pantheon.Helper
    $now = [long]1800000000000
    # A state on the ship for five minutes, ten minutes after a mission; $Set changes it.
    $state = {
        param([scriptblock]$Set = {})
        $live = @{ offset = 100L; fileLength = 100L; tradeOpen = $false; portau = $null
            activity = @{ kind = 'hub'; name = 'Your ship'; state = 'playing'; startedAt = $now - 300000; endedAt = 0L }
            previous = @{ kind = 'mission'; state = 'ended'; endedAt = $now - 600000 } }
        $s = [pscustomobject]@{ Live = $live; AccountJob = $null; SiteBrowser = $null; Window = $null }
        . $Set
        $s
    }
    $when = { param([scriptblock]$Set = {}, $Runs = $true, $Idle = 0) $s = & $state $Set; & $helper { param($s, $r, $n, $i) Get-PantheonUpdateMoment -State $s -GameRuns $r -NowMs $n -IdleMs $i } $s $Runs $now $Idle }
    $may = { param([scriptblock]$Set = {}, $Runs = $true, $Idle = 0) (& $when $Set $Runs $Idle) -ceq 'now' }

    Test-Moment 'an update goes in on the ship or in a hub, and with Warframe closed when Pantheon''s window is not the one in use' {
        (& $may) -and (& $may { $live.activity.name = 'Cetus' }) -and (& $may { $live.previous = $null }) -and (& $may { $s.Live = $null; $s.Window = @{ Box = @{ Front = $false } } } $false) -and
            (& $may { $live.activity.kind = 'mission'; $s.Window = @{ Box = @{ Front = $false; Hidden = $true } } } $false) }
    # (2026-12-27, the owner: "If pantheon is the front window a pop-up will ask", with and without Warframe)
    Test-Moment 'it asks first while Pantheon''s window is in front or its site browser is open, with or without the game, however long the PC is left alone' {
        $front = { $s.Window = @{ Box = @{ Front = $true } } }; $sites = { $s.Window = @{ Box = @{ Front = $false } }; $s.SiteBrowser = @{ Box = @{} } }
        @(foreach ($set in $front, $sites) { foreach ($runs in $true, $false) { foreach ($idle in 0, 900000, -1) { if ((& $when $set $runs $idle) -cne 'ask') { 'x' } } } }).Count -eq 0 }
    Test-Moment 'in the browser with Warframe closed it asks while the PC is being used, and goes in once nobody has touched it for 5 minutes' {
        (& $when {} $false 0) -ceq 'ask' -and (& $when {} $false 299000) -ceq 'ask' -and (& $when {} $false 300000) -ceq 'now' -and (& $when {} $false -1) -ceq 'now' }
    Test-Moment 'neither goes in nor asks during an import, or with Pantheon in front during a mission' {
        (& $when { $s.Window = @{ Box = @{ Front = $false } }; $s.AccountJob = @{ Handle = @{ IsCompleted = $false } } } $false 900000) -ceq 'wait' -and
            (& $when { $s.Window = @{ Box = @{ Front = $true } }; $live.activity.kind = 'mission' }) -ceq 'wait' }
    Test-Moment 'never during a mission: loading, played, or over with its results still up' {
        @('loading', 'playing', 'ended' | Where-Object { $mode = $_; & $may { $live.activity.kind = 'mission'; $live.activity.state = $mode } }).Count -eq 0 }
    Test-Moment 'never where the log does not say: live reading off, no place known yet, or the log not read to its end' {
        -not (& $may { $s.Live = $null }) -and -not (& $may { $live.activity = $null }) -and -not (& $may { $live.fileLength = 101L }) }
    Test-Moment 'not in the first 45 s on the ship, nor in the 2 minutes after a mission' {
        -not (& $may { $live.activity.startedAt = $now - 44000 }) -and (& $may { $live.activity.startedAt = $now - 46000 }) -and
            -not (& $may { $live.previous.endedAt = $now - 119000 }) -and (& $may { $live.previous.endedAt = $now - 121000 }) }
    Test-Moment 'not on the way to a hub, in the Simulacrum, in a trade, in a game of Portau, or during an import' {
        -not (& $may { $live.activity.state = 'loading' }) -and -not (& $may { $live.activity.name = 'Simulacrum' }) -and -not (& $may { $live.tradeOpen = $true }) -and
            -not (& $may { $live.portau = [pscustomobject]@{ on = $true } }) -and -not (& $may { $s.AccountJob = @{ Handle = @{ IsCompleted = $false } } }) }
    $how = { param($Hidden, $Runs, $Front) $w = $(if ($null -ne $Hidden) { @{ Box = @{ Hidden = $Hidden; Front = [bool]$Front } } }); & $helper { param($w, $r) Get-PantheonQuietStart -State ([pscustomobject]@{ Window = $w }) -GameRuns $r } $w $Runs }
    Test-Moment 'beside the game an open window comes back quietly and one put away stays so; the same with no game, except when Pantheon''s window is the one in use or it runs in the browser' {
        (& $how $false $true) -ceq 'shown' -and (& $how $true $true) -ceq 'hidden' -and (& $how $null $true) -ceq 'hidden' -and (& $how $false $false) -ceq 'shown' -and (& $how $true $false) -ceq 'hidden' -and (& $how $false $false $true) -ceq '' -and (& $how $null $false) -ceq '' }
    # Both ways to start are caught inside the module: what each was given, and the word it would pass on.
    & $helper {
        $script:umSaw = $null
        function script:Start-Process { param($FilePath, $WorkingDirectory, $WindowStyle) $script:umSaw = "$FilePath|$WindowStyle|$env:PANTHEON_QUIET_START" }
        function script:New-Object { param($ComObject) [pscustomobject]@{} | Add-Member -MemberType ScriptMethod -Name Run -Value { param($what, $how, $wait) $script:umSaw = "$what|$how|$wait|$env:PANTHEON_QUIET_START"; 0 } -PassThru }
    }
    $start = { param($q) & $helper { param($q) Start-PantheonLauncherAgain -Launcher 'made-up.cmd' -Folder 'x' -Quiet $q; $script:umSaw } $q }
    Test-Moment 'every start after an update is minimized, never hidden; a quiet one without the focus, and it passes its word on to that start alone' {
        (& $start 'shown') -ceq '"made-up.cmd"|7|False|shown' -and -not $env:PANTHEON_QUIET_START -and (& $start '') -ceq 'made-up.cmd|Minimized|' }

    & $helper { Remove-Item Function:\New-Object, Function:\Start-Process }
    # ---------- From a new release to the new Pantheon, over the watch the helper's loop runs ----------
    $env:PANTHEON_INSTALL_ROOT = Join-Path $scratch 'install'; $env:PANTHEON_APPUPDATE = $null; $env:PANTHEON_TEST_GAME_RUNNING = '1'
    $put = { param($Path, $Text) [void][IO.Directory]::CreateDirectory((Split-Path -Parent $Path)); [IO.File]::WriteAllText($Path, $Text) }
    $mine = & $helper { [string]$script:PantheonVersion }
    $here = Join-Path $env:PANTHEON_INSTALL_ROOT "versions/$mine/Pantheon"; & $put (Join-Path $here 'version.json') ('{ "version": "' + $mine + '" }'); & $put (Join-Path $env:PANTHEON_INSTALL_ROOT 'current.txt') $mine
    & $put (Join-Path $scratch 'release/Pantheon/helper/Start-Pantheon.ps1') '# made up'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = Join-Path $scratch 'made-up.zip'; [IO.Compression.ZipFile]::CreateFromDirectory((Join-Path $scratch 'release'), $zip)
    & $put "$zip.sha256.txt" (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
    $env:PANTHEON_APPUPDATE_SOURCE = Join-Path $scratch 'release.json'
    $publish = { param($Version, $Sum = "$zip.sha256.txt") & $put $env:PANTHEON_APPUPDATE_SOURCE (@{ tag_name = "v$Version"; name = 'Made up'; html_url = ''; body = ''; published_at = ''; assets = @(
                @{ name = "Pantheon-$Version.zip"; browser_download_url = $zip }, @{ name = "Pantheon-$Version.zip.sha256.txt"; browser_download_url = $Sum }) } | ConvertTo-Json -Depth 4) }
    $known = & $helper { Get-PantheonSettings }; $known = $known.PSObject.Copy(); $known.RepoRoot = $here
    $updates = Join-Path $known.DataRoot 'updates'
    $w = [pscustomobject]@{ checkedAt = 0; tidied = $true; tidyAt = [long]::MaxValue; tidyTries = 0; dev = $false; devHead = ''; devFetch = $null; job = $null; ready = ''; downloadTries = 0; downloadFailedAt = 0 }
    $live = @{ offset = 100L; fileLength = 100L; tradeOpen = $false; portau = $null; previous = $null; activity = @{ kind = 'mission'; name = 'Made up'; state = 'playing'; startedAt = 1L; endedAt = 0L } }
    $run = [pscustomobject]@{ Settings = $known; Live = $live; AccountJob = $null; SiteBrowser = $null; Window = @{ Box = @{ Front = $false; Hidden = $false } }; AppUpdateWatch = $w; StartedAt = 1L; Running = $true; StepErrors = $null }
    # One look of the watch, and the end of the job it may start.
    $look = { $w.checkedAt = 0; & $helper { param($s) Update-PantheonAppUpdateWatch -State $s } $run; if ($w.job) { [void]$w.job.Handle.AsyncWaitHandle.WaitOne(30000) } }
    $state = { Read-PantheonAppUpdateState -Settings $known }
    $current = { [IO.File]::ReadAllText((Join-Path $env:PANTHEON_INSTALL_ROOT 'current.txt')) }
    & $helper { $script:umStarted = @(); function script:Start-PantheonLauncherAgain { param([string]$Launcher, [string]$Folder, [string]$Quiet = '') $script:umStarted += $Quiet } }
    $started = { @(& $helper { $script:umStarted }) }

    # This copy has the maintainer's keys, and the made-up release no signature: the real way refuses it.
    Import-Module (Join-Path $repo 'helper/Pantheon.AppUpdate.psm1') -DisableNameChecking
    & $publish '99.0.0'; & $look; & $look
    Test-Moment 'a release seen without the maintainer''s signature is not even downloaded' { (& $state).latest -ceq '99.0.0' -and -not $w.ready -and -not $w.job -and -not (Test-Path -LiteralPath $updates) }
    & $helper { param($s) Start-PantheonAppUpdateJob -State $s -Kind 'download' } $run; [void]$w.job.Handle.AsyncWaitHandle.WaitOne(30000)
    Test-Moment 'the download job itself refuses it too, says why, and leaves nothing' { if ($w.job.Box.problem -notmatch "isn't signed") { throw "said: $($w.job.Box.problem)" }; $w.job.Box.problem -match "isn't signed" -and -not (Test-Path -LiteralPath $updates) }
    $w.job = $null

    # From here on as a copy without keys, so that a checksum is enough. The job has modules of its own: it is run here instead.
    $app = & $helper { Get-Module Pantheon.AppUpdate }; & $put (Join-Path $scratch 'no-keys.json') '{ "keys": [] }'
    & $app { param($p) $script:umKeys = $p; function script:Get-PantheonReleaseKeysPath { return $script:umKeys } } (Join-Path $scratch 'no-keys.json')
    & $helper {
        $script:umJob = ${function:Start-PantheonAppUpdateJob}
        function script:Start-PantheonAppUpdateJob {
            param($State, [string]$Kind)
            $box = @{ kind = $Kind; release = $null; version = ''; problem = '' }
            if ($Kind -eq 'tidy') { & $script:umJob -State $State -Kind $Kind; return }
            try { if ($Kind -eq 'look') { $box.release = Get-PantheonLatestRelease } else { $box.version = Save-PantheonAppUpdate -Settings $State.Settings -State (Read-PantheonAppUpdateState -Settings $State.Settings) -RepoRoot $State.Settings.RepoRoot } } catch { $box.problem = $_.Exception.Message }
            $State.AppUpdateWatch.job = [pscustomobject]@{ Shell = (New-Object IO.MemoryStream); Handle = [pscustomobject]@{ IsCompleted = $true; AsyncWaitHandle = (New-Object Threading.ManualResetEvent $true) }; Box = $box }
        }
    }
    $again = { $s = & $state; $s.checkedAt = 0; Write-PantheonAppUpdateState -Settings $known -State $s }
    & $put (Join-Path $scratch 'bad.txt') ('0' * 64); & $publish '99.0.1' (Join-Path $scratch 'bad.txt'); & $again; & $look; & $look; & $look
    Test-Moment 'a download that does not match its checksum is refused and not kept, and the next try waits an hour' {
        $s = & $state; $s.downloadProblem -match 'checksum' -and -not $s.installProblem -and -not $w.job -and -not $w.ready -and $w.downloadTries -eq 1 -and @(Get-ChildItem -LiteralPath $updates).Count -eq 0 }
    $w.downloadFailedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - 3700000; & $publish '99.0.2'; & $again; & $look; & $look; & $look
    Test-Moment 'in a mission a new release is downloaded and checked at once, and kept without being installed' {
        $s = & $state; $s.downloaded -ceq '99.0.2' -and -not $s.downloadProblem -and $w.ready -ceq '99.0.2' -and (Test-Path -LiteralPath (Join-Path $updates 'Pantheon-99.0.2.zip')) -and (& $current) -ceq $mine -and (& $started).Count -eq 0 }
    $asks = { & $helper { param($s) Get-PantheonUpdateAsk -State $s } $run }
    $quiet = & $asks
    & $put (Join-Path $updates 'Pantheon-99.0.1.zip.part') 'x'; & $put (Join-Path $updates "Pantheon-$mine.zip") 'x'; [void](Remove-PantheonOldVersions -Settings $known -RepoRoot $here)
    Test-Moment 'the tidying after a start keeps the download that waits, and deletes an unfinished and an old one' { (@(Get-ChildItem -LiteralPath $updates | ForEach-Object Name | Sort-Object) -join ',') -ceq 'Pantheon-99.0.2.zip,Pantheon-99.0.2.zip.sha256.txt' }
    # (2026-12-28) The same by the helper's own watch: in the background, a minute after the start, and again while something is left.
    & $put (Join-Path $env:PANTHEON_INSTALL_ROOT 'versions/0.0.1/Pantheon/helper/Start-Pantheon.ps1') 'x'; $oldOne = Join-Path $env:PANTHEON_INSTALL_ROOT 'versions/0.0.1'
    $w.tidied = $false; & $look; $kind = $(if ($w.job) { [string]$w.job.Box.kind }); $w.checkedAt = 0; & $helper { param($s) Update-PantheonAppUpdateWatch -State $s } $run
    $once = $w.tidied -and [long]$w.tidyAt -eq [long]::MaxValue -and -not (Test-Path -LiteralPath $oldOne)
    $w.job = [pscustomobject]@{ Shell = (New-Object IO.MemoryStream); Handle = [pscustomobject]@{ IsCompleted = $true }; Box = @{ kind = 'tidy'; problem = ''; tidied = @{ removed = @(); left = @('0.0.1'); before = @('Q:\unpacked') } } }
    $clock = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); & $helper { param($s, $n) Complete-PantheonAppUpdateJob -State $s -NowMs $n } $run $clock; $s = & $state
    Test-Moment 'older versions go in the background a minute after a start; one still in use is noted for Settings and tried again after 10 minutes' {
        if ($kind -cne 'tidy' -or -not $once) { throw "$kind $once" }; [long]$w.tidyAt -eq $clock + 600000 -and @($s.leftBehind).Count -eq 1 -and @($s.before).Count -eq 1 }
    $w.tidyAt = [long]::MaxValue
    & $publish '99.0.3'; & $again; & $look; & $look; & $look
    Test-Moment 'a newer release takes the place of one that still waits' { $w.ready -ceq '99.0.3' -and @(Get-ChildItem -LiteralPath $updates -Filter '*99.0.2*').Count -eq 0 }
    $live.activity.kind = 'hub'; $run.Window.Box.Front = $true; & $look
    Test-Moment 'back at a hub with Pantheon in front the page is told to ask, and nothing is installed; in the mission it was not' { $quiet -ceq '' -and (& $asks) -ceq '99.0.3' -and (& $current) -ceq $mine -and (& $started).Count -eq 0 }
    $run.Window.Box.Front = $false; & $look
    Test-Moment 'once Pantheon is no longer in front it is installed and started again without taking the focus, and the download is gone' {
        (& $asks) -ceq '' -and (& $current) -ceq '99.0.3' -and ((& $started) -join ',') -ceq 'shown' -and -not $run.Running -and @(Get-ChildItem -LiteralPath $updates).Count -eq 0 }
    $run.Running = $true; & $helper { $script:umStarted = @() }
    [void](Save-PantheonUserSettings -Settings $known -Changes @{ appAutoUpdate = 'off' }); & $publish '99.0.4'; & $again; & $look; & $look; & $look
    Test-Moment 'switched off, a new release is only told of' { (& $state).latest -ceq '99.0.4' -and -not $w.ready -and @(Get-ChildItem -LiteralPath $updates).Count -eq 0 -and (& $started).Count -eq 0 -and $run.Running }

    # ---------- The same for a copy the player unzipped by hand: it gets the installed copy, and gives way to it ----------
    $env:PANTHEON_INSTALL_ROOT = Join-Path $scratch 'install two'; $by = Join-Path $scratch 'unzipped/Pantheon'; & $put (Join-Path $by 'version.json') ('{ "version": "' + $mine + '" }')
    [void](Save-PantheonUserSettings -Settings $known -Changes @{ appAutoUpdate = 'on' }); $known.RepoRoot = $by
    & $helper { $script:umMoved = @(); function script:Move-PantheonShortcutsTo { param($Settings, [string]$Launcher) $script:umMoved += $Launcher } }
    $moved = { @(& $helper { $script:umMoved }) }
    $hand = { & $helper { param($s) Invoke-PantheonHandOver -Settings $s } $known 6>$null }
    $early = & $hand; $live.activity.kind = 'mission'; & $publish '99.0.5'; & $again; & $look; & $look; & $look
    Test-Moment 'an unzipped copy downloads a new release too, and waits with it during a mission' { -not $early -and $w.ready -ceq '99.0.5' -and (& $started).Count -eq 0 -and -not (Test-Path -LiteralPath $env:PANTHEON_INSTALL_ROOT) }
    $live.activity.kind = 'hub'; & $look
    Test-Moment 'then it installs without a press: the installed copy is started, the shortcuts lead to it, and the unzipped folder is as it was' {
        (& $current) -ceq '99.0.5' -and ((& $started) -join ',') -ceq 'shown' -and -not $run.Running -and ((& $moved) -join ',') -ceq (Join-Path $env:PANTHEON_INSTALL_ROOT 'Start-Pantheon.cmd') -and @(Get-ChildItem -LiteralPath $by).Count -eq 1 }
    & $helper { $script:umStarted = @() }
    Test-Moment 'started again, the unzipped copy starts the installed one instead' { (& $hand) -and (& $started).Count -eq 1 }
    [void](Save-PantheonUserSettings -Settings $known -Changes @{ appAutoUpdate = 'off' }); $offered = & $hand
    Test-Moment 'also with the switch off: once a newer version is installed, only that one starts' { $offered -and (& $started).Count -eq 2 }
    [void](Save-PantheonUserSettings -Settings $known -Changes @{ appAutoUpdate = 'on' }); [IO.File]::WriteAllText((Join-Path $env:PANTHEON_INSTALL_ROOT 'current.txt'), $mine); $same = & $hand
    [IO.File]::WriteAllText((Join-Path $env:PANTHEON_INSTALL_ROOT 'current.txt'), '99.0.6'); $gone = & $hand
    [IO.File]::WriteAllText((Join-Path $env:PANTHEON_INSTALL_ROOT 'current.txt'), '99.0.5'); [void][IO.Directory]::CreateDirectory((Join-Path $by '.git')); $dev = & $hand
    Test-Moment 'it starts itself beside a copy that isn''t newer or isn''t whole, and as a development folder' { -not $same -and -not $gone -and -not $dev -and (& $started).Count -eq 2 }
} catch {
    $script:umBad++; $script:umRun++
    Write-Output ('FAIL the checks stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    foreach ($k in $kept.Keys) { [Environment]::SetEnvironmentVariable($k, $kept[$k]) }
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:umRun) checks, $($script:umBad) failed"
exit [int][bool]$script:umBad
