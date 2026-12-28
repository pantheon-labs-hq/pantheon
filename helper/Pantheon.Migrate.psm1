# Pantheon stored-file versions and the one migration runner (normalise plan, addition C, 2026-12-19).
#
# What it is for: every file Pantheon keeps for the player (settings, builds, loadouts, goals...) has a version, kept
# in <data>\migrations.json beside the list of migrations done. When a file's shape changes, the change is a numbered
# migration in $script:PantheonMigrations, run once at the helper's start, in order, with a copy of every file it
# touches kept first (<data>\backups\migrations\<id>\). A migration that fails puts its files back as they were, is
# recorded as failed, and stops the ones after it (they may build on it); Pantheon still starts. One cut off half way (a
# power cut) is told by the mark in its backup folder: the next start puts the copies back first, then runs it again.
# What it refuses: a migration id out of order or used twice (Test-PantheonMigrationList), a store name with a folder
# in it. It reads and writes only the folders it is given; it sends nothing.

Set-StrictMode -Version Latest

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

# The player's own files (in the config folder) and their current versions. A file not listed here is a cache or a
# log that Pantheon can make again, so it needs no version. A migration that changes a file's shape raises its
# number here and names it as its "store" and "to".
$script:PantheonStores = [ordered]@{
    'settings.json' = 1; 'builds.json' = 1; 'frame-builds.json' = 1; 'gear-builds.json' = 1; 'loadouts.json' = 1
    'benches.json' = 1; 'goals.json' = 1; 'checks.json' = 1; 'expected-changes.json' = 1; 'kairos.json' = 1
    'views.json' = 1; 'samples.json' = 1; 'videos.json' = 1; 'window.json' = 1; 'site-browser.json' = 1; 'alerts.json' = 1
}

# The numbered migrations, oldest first. Each: @{ id = '0001'; what = 'one line'; files = @('builds.json')
# (paths under the config folder, or 'data:<path>' under the data folder); store = 'builds.json'; to = 2;
# run = { param($Ctx) ... } } where $Ctx has ConfigRoot, DataRoot, NowMs and Path (a function: Path 'builds.json').
# (2026-12-19) perAccount = $true: the migration runs once in each account's folders (<config>\accounts\<key>\ and
# <data>\accounts\<key>\, keys of either side), its files named relative to them ('goals.json', 'data:relic-reads.json');
# $Ctx also has Account (the key), Path resolves inside that account's folders, and each account has its own backup
# (<data>\backups\migrations\<id>\<key>\). Each account done is recorded; one that fails is undone alone and stops the
# run (the accounts done stay done; the rest are tried at the next start). Done for every account, it is done.
# None yet: the shapes kept before 2026-12-19 are still read as they are. The per-account move (convergence step 2)
# is to be the first.
$script:PantheonMigrations = @()

function Get-PantheonMigrationList { return @($script:PantheonMigrations) }

function Test-PantheonMigrationList {
    # '' when the list is in order (ids of four digits, rising, each once, each with what and run), else the problem.
    param([object[]]$Migrations)
    $last = ''
    foreach ($m in @($Migrations)) {
        if (-not $m -or -not ($m['id'] -match '^\d{4}$')) { return 'A migration without a four-digit id' }
        if ($m['id'] -le $last) { return "Migration $($m['id']) is out of order or used twice" }
        if (-not $m['what'] -or -not ($m['run'] -is [scriptblock])) { return "Migration $($m['id']) has no what or run" }
        foreach ($f in @($m['files'])) { if ($f -and (([string]$f) -match '\.\.|^[\\/]|:\\')) { return "Migration $($m['id']) names a file outside its folders: $f" } }
        $last = $m['id']
    }
    return ''
}

function Resolve-PantheonMigrationPath {
    param([string]$ConfigRoot, [string]$DataRoot, [string]$Name)
    if ($Name.StartsWith('data:')) { return (Join-Path $DataRoot $Name.Substring(5)) }
    return (Join-Path $ConfigRoot $Name)
}

function Get-PantheonMigrationAccounts {
    # The account keys with a folder on either side (<config>\accounts\<key>, <data>\accounts\<key>), sorted.
    param([string]$ConfigRoot, [string]$DataRoot)
    $keys = @{}
    foreach ($root in @($ConfigRoot, $DataRoot)) {
        foreach ($d in @(Get-ChildItem -LiteralPath (Join-Path $root 'accounts') -Directory -ErrorAction SilentlyContinue)) {
            if ($d.Name -match '^[A-Za-z0-9_-]{1,64}$') { $keys[$d.Name] = $true }
        }
    }
    return @($keys.Keys | Sort-Object)
}

$script:MigrationMark = 'running.mark'
function Get-PantheonMigrationFiles {
    # A migration's files in one pair of folders, each with its copy's place in Backup: @{ file; copy }.
    param($Migration, [string]$ConfigRoot, [string]$DataRoot, [string]$Backup)
    return @(foreach ($f in @($Migration['files'])) {
        if ($f) { @{ file = (Resolve-PantheonMigrationPath -ConfigRoot $ConfigRoot -DataRoot $DataRoot -Name $f); copy = (Join-Path $Backup (($f -replace '^data:', 'data_') -replace '[\\/]', '_')) } }
    })
}

function Restore-PantheonMigrationFiles {
    # Each file as its copy has it; one with no copy was not there before, and goes.
    param($Files)
    foreach ($k in @($Files)) {
        if (Test-Path -LiteralPath $k.file) { Remove-Item -LiteralPath $k.file -Recurse -Force }
        if (Test-Path -LiteralPath $k.copy) { Copy-Item -LiteralPath $k.copy -Destination $k.file -Recurse -Force }
    }
}

function Complete-PantheonMigrationRun {
    # A run that did its work: written down in migrations.json first, then its mark goes. Cut off between the two, it is done
    # and never looked at again.
    param([string]$DataRoot, $State, $Done, [string]$Backup)
    $State.done = @($Done)
    Write-PantheonMigrationState -DataRoot $DataRoot -State $State
    $mark = Join-Path $Backup $script:MigrationMark
    if (Test-Path -LiteralPath $mark) { Remove-Item -LiteralPath $mark -Force }
}

function Invoke-PantheonMigrationRun {
    # One run of a migration in one pair of folders, with its files copied first to Backup: '' when done, else the
    # problem (the files it touched put back as they were, none it made left behind).
    param($Migration, [string]$ConfigRoot, [string]$DataRoot, [string]$Backup, [long]$NowMs, [string]$Account = '')
    # (2026-12-27) The mark stands from the moment every file is copied until the run is written down as done
    # (Complete-PantheonMigrationRun). Found here, that run was cut off: its copies are the good files, and what lies in their
    # place may be half changed. Without this the half changed files were copied over the good ones.
    $mark = Join-Path $Backup $script:MigrationMark
    if (Test-Path -LiteralPath $mark) { Restore-PantheonMigrationFiles -Files (Get-PantheonMigrationFiles -Migration $Migration -ConfigRoot $ConfigRoot -DataRoot $DataRoot -Backup $Backup) }
    if (Test-Path -LiteralPath $Backup) { Remove-Item -LiteralPath $Backup -Recurse -Force }
    New-Item -ItemType Directory -Path $Backup -Force | Out-Null
    # An account has both its folders (one may not exist yet: an account seen only in the config folder).
    if ($Account) { foreach ($r in @($ConfigRoot, $DataRoot)) { if (-not (Test-Path -LiteralPath $r)) { New-Item -ItemType Directory -Path $r -Force | Out-Null } } }
    foreach ($k in (Get-PantheonMigrationFiles -Migration $Migration -ConfigRoot $ConfigRoot -DataRoot $DataRoot -Backup $Backup)) {
        if (Test-Path -LiteralPath $k.file) { Copy-Item -LiteralPath $k.file -Destination $k.copy -Recurse -Force }
    }
    [IO.File]::WriteAllText($mark, [string]$NowMs, $script:Utf8NoBom)
    $cr = $ConfigRoot; $dr = $DataRoot
    $ctx = [pscustomobject]@{ ConfigRoot = $ConfigRoot; DataRoot = $DataRoot; NowMs = $NowMs; Account = $Account
        Path = { param([string]$Name) if ($Name.StartsWith('data:')) { Join-Path $dr $Name.Substring(5) } else { Join-Path $cr $Name } }.GetNewClosure() }
    try { & $Migration['run'] $ctx | Out-Null; return '' }
    catch {
        $why = [string]$_.Exception.Message
        Restore-PantheonMigrationFiles -Files (Get-PantheonMigrationFiles -Migration $Migration -ConfigRoot $ConfigRoot -DataRoot $DataRoot -Backup $Backup)
        Remove-Item -LiteralPath $mark -Force
        return $why
    }
}

function Read-PantheonMigrationState {
    param([string]$DataRoot)
    $path = Join-Path $DataRoot 'migrations.json'
    $state = [ordered]@{ schema = 1; stores = [ordered]@{}; done = @() }
    # (normalise E) The file, else its .prev (a write cut short, a file spoiled): unreadable only when neither reads.
    $tried = 0
    foreach ($p in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $p)) { continue }
        $tried++
        try {
            $saved = [IO.File]::ReadAllText($p, $script:Utf8NoBom) | ConvertFrom-Json
            if ($null -eq $saved -or $saved -is [array]) { throw 'not an object' }
            $stores = [ordered]@{}
            if ($saved.PSObject.Properties['stores'] -and $saved.stores) { foreach ($sp in $saved.stores.PSObject.Properties) { $stores[$sp.Name] = [int]$sp.Value } }
            $state.stores = $stores
            if ($saved.PSObject.Properties['done']) { $state.done = @($saved.done | Where-Object { $_ -and $_.PSObject.Properties['id'] }) }
            if ($p -ne $path) { $state.fromPrev = $true }
            return $state
        } catch { continue }
    }
    if ($tried) { $state.unreadable = $true }
    return $state
}

Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move (Move-PantheonMigrateOneStep)
function Move-PantheonMigrateOneStep {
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
function Write-PantheonMigrationState {
    param([string]$DataRoot, $State)
    $path = Join-Path $DataRoot 'migrations.json'
    $out = [ordered]@{ schema = 1; stores = $State.stores; done = @($State.done) }
    [IO.File]::WriteAllText($path + '.part', ($out | ConvertTo-Json -Depth 6), $script:Utf8NoBom)
    # (normalise E) The copy it replaces is kept as .prev.
    Move-PantheonMigrateOneStep -From ($path + '.part') -To $path -Prev ($path + '.prev')   # (2026-12-23) in one step
}

function Invoke-PantheonMigrations {
    # Runs the migrations not yet done, in order; records each and the stores' versions. Returns
    # @{ ran = ids done now; failed = the id that failed (or $null); problem; stores }.
    param([Parameter(Mandatory)][string]$ConfigRoot, [Parameter(Mandatory)][string]$DataRoot, [object[]]$Migrations = $script:PantheonMigrations,
        $Stores = $script:PantheonStores, [long]$NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    foreach ($d in @($ConfigRoot, $DataRoot)) { if (-not (Test-Path -LiteralPath $d)) { New-Item -ItemType Directory -Path $d | Out-Null } }
    $result = [ordered]@{ ran = @(); failed = $null; problem = ''; stores = $null; newer = @() }
    $bad = Test-PantheonMigrationList -Migrations $Migrations
    if ($bad) { $result.problem = $bad; return [pscustomobject]$result }
    $state = Read-PantheonMigrationState -DataRoot $DataRoot
    if ($state.Contains('unreadable')) { $result.problem = 'migrations.json could not be read: nothing was run'; return [pscustomobject]$result }
    $doneIds = @{}; foreach ($d in @($state.done)) { if ($d.ok -and -not $d.PSObject.Properties['account']) { $doneIds[[string]$d.id] = $true } }
    # (resilience 1.3) A store a newer Pantheon has moved past this one's version: named, kept at its version (never
    # lowered), and no migration of this copy runs on it.
    foreach ($name in $Stores.Keys) { if ($state.stores.Contains($name) -and [int]$state.stores[$name] -gt [int]$Stores[$name]) { $result.newer += $name } }
    if ($result.newer.Count) { $result.problem = 'Kept by a newer Pantheon (left as they are): ' + ($result.newer -join ', ') }
    # A store first seen gets version 1 when its file is there (it was written before versions), else the current one.
    foreach ($name in $Stores.Keys) {
        if (-not $state.stores.Contains($name)) {
            $state.stores[$name] = $(if (Test-Path -LiteralPath (Join-Path $ConfigRoot $name)) { 1 } else { [int]$Stores[$name] })
        }
    }
    # A failure is tried again at the next start; only its latest try is kept in the list.
    $done = New-Object System.Collections.ArrayList; foreach ($d in @($state.done)) { if ($d.ok -or -not ($Migrations | Where-Object { $_['id'] -eq $d.id })) { [void]$done.Add($d) } }
    foreach ($m in @($Migrations)) {
        if ($doneIds.Contains([string]$m['id'])) { continue }
        if ($m['store'] -and $result.newer -contains [string]$m['store']) { continue }
        $backupRoot = Join-Path (Join-Path (Join-Path $DataRoot 'backups') 'migrations') $m['id']
        $problem = ''
        if ($m['perAccount']) {
            # Once in each account's folders; an account already done (recorded with its key) is not run again.
            $accountsDone = @{}; foreach ($d in @($done)) { if ($d.id -eq $m['id'] -and $d.PSObject.Properties['account'] -and $d.ok) { $accountsDone[[string]$d.account] = $true } }
            foreach ($key in @(Get-PantheonMigrationAccounts -ConfigRoot $ConfigRoot -DataRoot $DataRoot)) {
                if ($accountsDone.ContainsKey($key)) { continue }
                $cfgA = Join-Path (Join-Path $ConfigRoot 'accounts') $key; $dataA = Join-Path (Join-Path $DataRoot 'accounts') $key
                $problem = Invoke-PantheonMigrationRun -Migration $m -ConfigRoot $cfgA -DataRoot $dataA -Backup (Join-Path $backupRoot $key) -NowMs $NowMs -Account $key
                if ($problem) { $problem = "account $($key): $problem"; break }
                [void]$done.Add([pscustomobject]@{ id = $m['id']; what = $m['what']; at = $NowMs; ok = $true; account = $key })
                Complete-PantheonMigrationRun -DataRoot $DataRoot -State $state -Done $done -Backup (Join-Path $backupRoot $key)
            }
        } else {
            $problem = Invoke-PantheonMigrationRun -Migration $m -ConfigRoot $ConfigRoot -DataRoot $DataRoot -Backup $backupRoot -NowMs $NowMs
        }
        if (-not $problem) {
            [void]$done.Add([pscustomobject]@{ id = $m['id']; what = $m['what']; at = $NowMs; ok = $true })
            if ($m['store'] -and $m['to']) { $state.stores[[string]$m['store']] = [int]$m['to'] }
            Complete-PantheonMigrationRun -DataRoot $DataRoot -State $state -Done $done -Backup $backupRoot
            $result.ran += $m['id']
        } else {
            [void]$done.Add([pscustomobject]@{ id = $m['id']; what = $m['what']; at = $NowMs; ok = $false; problem = $problem })
            $result.failed = $m['id']; $result.problem = "Migration $($m['id']) failed and was undone: $problem"
            break
        }
    }
    $state.done = @($done)
    Write-PantheonMigrationState -DataRoot $DataRoot -State $state
    $result.stores = $state.stores
    return [pscustomobject]$result
}

Export-ModuleMember -Function Get-PantheonMigrationList, Test-PantheonMigrationList, Invoke-PantheonMigrations, Read-PantheonMigrationState
