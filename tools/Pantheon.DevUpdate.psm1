Set-StrictMode -Version 2.0

# Updates for a development folder (2026-12-24, the owner: "I want the dev build I have installed on my PC to update from
# the private dev github repo, and the live build ... the public pantheon repo"). Developer only: tools\ never ships. The
# live copy's updates are helper\Pantheon.AppUpdate.psm1 (the public repository's releases) and know nothing of this.
#
# What it reads: the git remote named "dev", branch master. Its address is only in that folder's own .git\config, never in
# this file, since this repository's code is published. Set up once, in the development folder:
#     git remote add dev <address of the private repository>
#     git fetch dev                      (Git asks to sign in the first time)
# A folder without that remote (a clone of the public repository) keeps the old behaviour: it only hears of a release.
#
# Signing in is Git's own business (Git Credential Manager on Windows). Pantheon never asks for, sees or keeps a token,
# and Git is told never to ask from here: a missing sign-in is a plain message, not a window over the game.
#
# What it writes: the remote's branch (git fetch), <data>\devupdate.json, and, for an update, the folder itself by
# "git merge --ff-only". So nothing of the developer's is ever overwritten. It refuses when another branch than master is
# out, when master has commits the remote lacks, and when a file edited here is one the update changes. Edits to other
# files stay as they are. It never pushes, stashes, resets or switches a branch.

$script:DevRemote = 'dev'
$script:DevBranch = 'master'
$script:DevRef = 'refs/remotes/dev/master'
$script:DevUpdateEveryMs = 30 * 60000      # one small question to the remote, in a process of its own
$script:DevFetchLimitMs = 120000           # a fetch that hangs is stopped
$script:DevUtf8 = New-Object System.Text.UTF8Encoding($false)

function Get-PantheonDevGitPath {
    # git's path, or $null: from PATH, else where Git for Windows installs itself.
    $c = Get-Command git -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($c) { return [string]$c.Path }
    foreach ($base in @($env:ProgramFiles, $env:LOCALAPPDATA)) {
        if (-not $base) { continue }
        foreach ($rel in @('Git\cmd\git.exe', 'Programs\Git\cmd\git.exe')) { $p = Join-Path $base $rel; if (Test-Path -LiteralPath $p) { return $p } }
    }
    return $null
}

function Start-PantheonDevGit {
    # Starts git in the folder without a window and without any way to ask something. Both outputs are read as they come
    # (a full pipe would hold git up). Arguments: one string of this file's own words, never anything from outside.
    param([string]$RepoRoot, [string]$Arguments)
    $git = Get-PantheonDevGitPath
    if (-not $git) { throw 'Git is not installed, or not found.' }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $git; $psi.Arguments = $Arguments; $psi.WorkingDirectory = $RepoRoot
    $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = $script:DevUtf8; $psi.StandardErrorEncoding = $script:DevUtf8
    $psi.EnvironmentVariables['GIT_TERMINAL_PROMPT'] = '0'
    $psi.EnvironmentVariables['GCM_INTERACTIVE'] = 'never'
    $psi.EnvironmentVariables['LC_ALL'] = 'C'
    $p = [System.Diagnostics.Process]::Start($psi)
    return [pscustomobject]@{ Process = $p; Out = $p.StandardOutput.ReadToEndAsync(); Err = $p.StandardError.ReadToEndAsync(); Clock = [System.Diagnostics.Stopwatch]::StartNew() }
}

function Complete-PantheonDevGit {
    # Waits for a started git (at most WaitMs, then it is stopped): @{ code; out; err }.
    param($Run, [int]$WaitMs)
    try {
        if (-not $Run.Process.WaitForExit($WaitMs)) {
            try { $Run.Process.Kill() } catch { }
            return [pscustomobject]@{ code = -1; out = ''; err = 'Git did not finish in time.' }
        }
        # A helper git leaves behind (its credential cache) can hold the pipes open: the text is waited for briefly.
        $out = $(if ($Run.Out.Wait(3000)) { [string]$Run.Out.Result } else { '' })
        $err = $(if ($Run.Err.Wait(3000)) { [string]$Run.Err.Result } else { '' })
        return [pscustomobject]@{ code = $Run.Process.ExitCode; out = $out.Trim(); err = $err.Trim() }
    } finally { $Run.Process.Dispose() }
}

function Invoke-PantheonDevGit {
    param([string]$RepoRoot, [string]$Arguments, [int]$WaitMs = 15000)
    return (Complete-PantheonDevGit -Run (Start-PantheonDevGit -RepoRoot $RepoRoot -Arguments $Arguments) -WaitMs $WaitMs)
}

function Test-PantheonDevRemote {
    # Whether this folder has the "dev" remote (its address is not read out).
    param([string]$RepoRoot)
    if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot '.git'))) { return $false }
    try { $r = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments 'remote' } catch { return $false }
    return [bool]($r.code -eq 0 -and @($r.out -split '\r?\n') -ccontains $script:DevRemote)
}

function Get-PantheonDevHead {
    # The commit that is out, '' when git cannot say.
    param([string]$RepoRoot)
    try { $r = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments 'rev-parse --verify -q HEAD' } catch { return '' }
    return $(if ($r.code -eq 0) { $r.out } else { '' })
}

function Get-PantheonDevUpdatePath { param($Settings) return (Join-Path $Settings.DataRoot 'devupdate.json') }

function Read-PantheonDevUpdateState {
    # What the last look learned. Kept apart from appupdate.json: the live copy on the same PC uses the same data folder.
    param($Settings)
    $state = [ordered]@{ checkedAt = 0; head = ''; remote = ''; version = ''; behind = 0; subjects = @(); blocked = ''; problem = ''; installProblem = ''; failedAt = '' }
    $path = Get-PantheonDevUpdatePath -Settings $Settings
    if (Test-Path -LiteralPath $path) {
        try { $saved = [System.IO.File]::ReadAllText($path, $script:DevUtf8) | ConvertFrom-Json; foreach ($p in $saved.PSObject.Properties) { if ($state.Contains($p.Name)) { $state[$p.Name] = $p.Value } } } catch { }
    }
    return $state
}

function Write-PantheonDevUpdateState {
    param($Settings, $State)
    if (-not (Test-Path -LiteralPath $Settings.DataRoot)) { New-Item -ItemType Directory -Path $Settings.DataRoot -Force | Out-Null }
    [System.IO.File]::WriteAllText((Get-PantheonDevUpdatePath -Settings $Settings), ($State | ConvertTo-Json -Depth 4), $script:DevUtf8)
}

function Get-PantheonDevDifference {
    # The folder against the fetched branch, without the network:
    # @{ head; remote; version; behind; subjects; files; blocked }. blocked: why an update would not be made, or ''.
    param([string]$RepoRoot)
    $d = [ordered]@{ head = (Get-PantheonDevHead -RepoRoot $RepoRoot); remote = ''; version = ''; behind = 0; subjects = @(); files = @(); blocked = '' }
    $r = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments "rev-parse --verify -q $script:DevRef"
    if ($r.code -ne 0 -or -not $d.head) { return $d }
    $d.remote = $r.out
    $count = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments "rev-list --left-right --count HEAD...$script:DevRef"
    if ($count.code -ne 0 -or $count.out -notmatch '^(\d+)\s+(\d+)$') { throw ('Git could not compare this folder with the private repository. ' + $count.err) }
    $ahead = [int]$Matches[1]; $d.behind = [int]$Matches[2]
    if (-not $d.behind) { return $d }

    $v = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments "show ${script:DevRef}:version.json"
    if ($v.code -eq 0) { try { $d.version = [string]($v.out | ConvertFrom-Json).version } catch { } }
    $log = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments "log --first-parent -n 30 --format=%s HEAD..$script:DevRef"
    $d.subjects = @($log.out -split '\r?\n' | Where-Object { $_ })

    $branch = (Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments 'symbolic-ref --short -q HEAD').out
    if ($branch -cne $script:DevBranch) { $d.blocked = "This folder is on $(if ($branch) { "the branch $branch" } else { 'no branch' }), not on master."; return $d }
    if ($ahead) { $d.blocked = "This folder has $ahead commit$(if ($ahead -ne 1) { 's' }) of its own that the private repository does not have."; return $d }
    $coming = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments "-c core.quotepath=off diff --no-renames --name-only HEAD $script:DevRef"
    $edited = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments '-c core.quotepath=off diff --no-renames --name-only HEAD'
    if ($coming.code -ne 0 -or $edited.code -ne 0) { throw ('Git could not list the changed files. ' + $coming.err + $edited.err) }
    $d.files = @($coming.out -split '\r?\n' | Where-Object { $_ })
    $mine = @($edited.out -split '\r?\n' | Where-Object { $_ })
    $both = @($d.files | Where-Object { $mine -ccontains $_ })
    if ($both.Count) { $d.blocked = 'The update changes files that are also edited here and not committed: ' + ((@($both | Select-Object -First 5) -join ', ') + $(if ($both.Count -gt 5) { " and $($both.Count - 5) more" })) + '.' }
    return $d
}

function Start-PantheonDevFetch {
    # Asks the private repository for its master, in a git of its own: the helper goes on answering meanwhile.
    param([string]$RepoRoot)
    return (Start-PantheonDevGit -RepoRoot $RepoRoot -Arguments "fetch --quiet --no-tags $script:DevRemote +refs/heads/${script:DevBranch}:$script:DevRef")
}

function Test-PantheonDevFetchDone {
    # Whether a started fetch has ended, or has run for so long that it is to be stopped.
    param($Run)
    return [bool]($Run.Process.HasExited -or $Run.Clock.ElapsedMilliseconds -ge $script:DevFetchLimitMs)
}

function Complete-PantheonDevCheck {
    # The end of a look: the fetch's answer, then the comparison; kept and returned.
    param($Settings, [string]$RepoRoot, $Run, [long]$NowMs, [int]$WaitMs = 0)
    $state = Read-PantheonDevUpdateState -Settings $Settings
    $state.checkedAt = $NowMs; $state.problem = ''
    $f = Complete-PantheonDevGit -Run $Run -WaitMs $WaitMs
    if ($f.code -ne 0) {
        # Git's own words can hold the address: only what kind of failure it was is kept.
        if ($f.err -match 'Authentication failed|could not read Username|terminal prompts disabled|Repository not found|Permission denied|interactivity has been disabled|returned error: 40[13]') { $state.problem = 'Git is not signed in to the private repository on this PC. In the development folder, run "git fetch dev" once and sign in.' }
        elseif ($f.err -match 'Could not resolve host|Failed to connect|Connection|timed out|did not finish in time') { $state.problem = 'The private repository could not be reached. Pantheon tries again later.' }
        elseif ($f.err -match "couldn't find remote ref") { $state.problem = 'The private repository has no master branch.' }
        else { $state.problem = 'Git could not fetch from the private repository. Run "git fetch dev" in the development folder to see why.' }
    }
    try {
        $d = Get-PantheonDevDifference -RepoRoot $RepoRoot
        if ([string]$state.remote -cne $d.remote) { $state.installProblem = '' }   # a new commit gets a fresh try
        foreach ($k in 'head', 'remote', 'version', 'behind', 'subjects', 'blocked') { $state[$k] = $d[$k] }
    } catch { $state.problem = $_.Exception.Message }
    Write-PantheonDevUpdateState -Settings $Settings -State $state
    return $state
}

function Get-PantheonDevUpdateStatus {
    # What Settings > Update shows for a development folder: the same names as Get-PantheonAppUpdateStatus answers, and
    # channel, currentBuild, blocked. StartHead: the commit this helper was started on (it still runs that one's code).
    param($Settings, $User, [string]$Current, [string]$RepoRoot, [string]$StartHead)
    $s = Read-PantheonDevUpdateState -Settings $Settings
    $head = Get-PantheonDevHead -RepoRoot $RepoRoot
    if ($head -and $head -cne [string]$s.head -and $s.remote) {
        # Committed, merged or switched by hand since the last look: compared again.
        try { $d = Get-PantheonDevDifference -RepoRoot $RepoRoot; foreach ($k in 'head', 'remote', 'version', 'behind', 'subjects', 'blocked') { $s[$k] = $d[$k] }; Write-PantheonDevUpdateState -Settings $Settings -State $s } catch { }
    }
    $short = { param($c) $(if (([string]$c).Length -ge 7) { ([string]$c).Substring(0, 7) } else { '' }) }
    $behind = [int]$s.behind
    $latest = $(if ($behind) { ("$($s.version) (" + (& $short $s.remote) + ')').Trim() } elseif ($s.remote) { "$Current (" + (& $short $head) + ')' } else { $null })
    return [ordered]@{ channel = 'dev'; current = $Current; currentBuild = (& $short $(if ($StartHead) { $StartHead } else { $head }))
        latest = $latest; name = $(if ($behind) { "$behind new commit$(if ($behind -ne 1) { 's' })" } else { $null }); url = $null
        notes = (@($s.subjects | ForEach-Object { '- ' + $_ }) -join "`n"); publishedAt = $null
        available = [bool]$behind; checkedAt = $s.checkedAt; problem = $s.problem; check = [string]$User.appUpdateCheck; auto = [string]$User.appAutoUpdate
        developer = $true; installedCopy = $false; installRoot = $RepoRoot; installed = $null; installing = $false; installProblem = $s.installProblem; blocked = [string]$s.blocked
        restartNeeded = [bool]($StartHead -and $head -and $StartHead -cne $head); canInstall = [bool]($behind -and -not $s.blocked)
        failed = [bool]($s.remote -and [string]$s.failedAt -ceq [string]$s.remote) }
}

function Install-PantheonDevUpdate {
    # Moves the folder to the commit last fetched (no network): { ok; version; path; problem }. -Running: a helper runs from
    # this folder. Windows does not let a loaded .dll be replaced, so an update that changes one waits for a start by the keeper.
    param($Settings, [string]$RepoRoot, [switch]$Running)
    $out = [ordered]@{ ok = $false; version = ''; path = $RepoRoot; problem = $null }
    $state = Read-PantheonDevUpdateState -Settings $Settings
    try {
        $d = Get-PantheonDevDifference -RepoRoot $RepoRoot
        foreach ($k in 'head', 'remote', 'version', 'behind', 'subjects', 'blocked') { $state[$k] = $d[$k] }
        if (-not $d.behind) { throw 'There is nothing new to install.' }
        $out.version = "$($d.version) ($($d.remote.Substring(0, 7)))".Trim()
        if ($d.blocked) { throw $d.blocked }
        if ($Running -and @($d.files | Where-Object { $_ -match '\.dll$' }).Count) { throw 'This update replaces a program file Pantheon is using. Quit Pantheon and run "git merge --ff-only dev/master" in the development folder.' }
        # The commit just compared, not the name: a fetch in between cannot slip another one in.
        $m = Invoke-PantheonDevGit -RepoRoot $RepoRoot -Arguments "-c merge.autoStash=false merge --quiet --ff-only --no-overwrite-ignore $($d.remote)" -WaitMs 60000
        if ($m.code -ne 0) { throw ('Git did not make the update: ' + $(if ($m.err) { $m.err } else { $m.out })) }
        $state.head = $d.remote; $state.behind = 0; $state.subjects = @(); $state.installProblem = ''; $state.failedAt = ''
        $out.ok = $true
    } catch { $out.problem = $_.Exception.Message; $state.installProblem = $out.problem; $state.failedAt = $state.remote }
    Write-PantheonDevUpdateState -Settings $Settings -State $state
    return $out
}

function Update-PantheonDevFolder {
    # For tools\Start-PantheonDevKeeper.ps1, just before it starts the helper (nothing runs from the folder then): with
    # "Look for Pantheon updates" and "Install updates by themselves" both on (as they are until switched off), fetch (at most 20 s) and update. Returns a line for its log, or ''.
    param([string]$RepoRoot, [string]$DataRoot, [string]$ConfigRoot, [long]$NowMs)
    $user = $null
    try { $user = [System.IO.File]::ReadAllText((Join-Path $ConfigRoot 'settings.json'), $script:DevUtf8) | ConvertFrom-Json } catch { return '' }
    $look = $user.PSObject.Properties['appUpdateCheck']; $auto = $user.PSObject.Properties['appAutoUpdate']
    if (($auto -and $auto.Value -eq 'off') -or ($look -and $look.Value -eq 'off')) { return '' }
    if (-not (Test-PantheonDevRemote -RepoRoot $RepoRoot)) { return '' }
    $settings = [pscustomobject]@{ DataRoot = $DataRoot }
    $s = Complete-PantheonDevCheck -Settings $settings -RepoRoot $RepoRoot -Run (Start-PantheonDevFetch -RepoRoot $RepoRoot) -NowMs $NowMs -WaitMs 20000
    if (-not [int]$s.behind) { return $(if ($s.problem) { 'Not updated: ' + $s.problem } else { '' }) }
    $r = Install-PantheonDevUpdate -Settings $settings -RepoRoot $RepoRoot
    return $(if ($r.ok) { "Updated to $($r.version)" } else { 'Not updated: ' + $r.problem })
}

Export-ModuleMember -Function Invoke-PantheonDevGit, Test-PantheonDevRemote, Get-PantheonDevHead, Read-PantheonDevUpdateState, Get-PantheonDevDifference, Start-PantheonDevFetch, Test-PantheonDevFetchDone,
    Complete-PantheonDevCheck, Get-PantheonDevUpdateStatus, Install-PantheonDevUpdate, Update-PantheonDevFolder
Export-ModuleMember -Variable DevUpdateEveryMs
