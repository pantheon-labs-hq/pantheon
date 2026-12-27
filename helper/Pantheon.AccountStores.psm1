# Pantheon account stores (data convergence step 2c, 2026-12-19). Windows PowerShell 5.1.
#
# What it is for: every store that holds one player's own things is kept with that player's account, so a PC with
# two accounts never mixes them, and an account switch shows the other account's. The stores and where they live:
#   <data>\accounts\<key>\relic-reads.jsonl     the relic reward screens read (Pantheon.RelicScreen.psm1)
#   <data>\accounts\<key>\duviri-seen.jsonl     the Duviri Cave offers the game showed (Pantheon.Helper.psm1)
#   <data>\accounts\<key>\trails\               the missions' movement trails (Pantheon.Trail.psm1)
#   <config>\accounts\<key>\goals.json          Ganesha's goals (Pantheon.Goals.psm1)
#   <config>\accounts\<key>\benches.json        Hephaestus's Operator, Railjack and Focus benches (Pantheon.Builds.psm1)
# (<data> is %LOCALAPPDATA%\Pantheon or PANTHEON_HOME; <config> is %APPDATA%\Pantheon or PANTHEON_CONFIG: what the
# player makes stays in the config folder, as before, one folder per account.) Saved builds and loadouts stay shared
# by every account on the PC (the owner's choice to make; left shared on 2026-12-19).
#
# Which account: what the page shows and changes goes to the account chosen in Pantheon (settings.json's `account`;
# with none chosen, the only account or the one read last). What is read from the game while it is played goes to
# the account playing (Set-PantheonPlayAccountKey: the helper's live reader sets it from the logged-in name, by the
# rule EE.log's sessions are kept with), else the chosen one. With no account at all, the old place (<data>\<name>,
# <config>\<name>) is used, as before.
#
# The move (Invoke-PantheonAccountStoreMigration, once, by the helper at start): each store still in its old place is
# copied first to <data>\backups\account-stores-<unix ms>\ (the config folder's in its config\), then moved to the chosen account
# (a store already there keeps its lines or files, and the old ones are added: none is lost). accounts\stores-moved.json
# in each folder says it was done. Until it is, readers fall back to the old place (Get-PantheonAccountStoreReadPath);
# the first account read while the helper runs has the move made at the first write (Get-PantheonAccountStorePath).
#
# Reads and writes only under the two folders above. Sends nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # Get-PantheonAccounts, Read/Write-PantheonJsonFile

$script:StoreUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:DataStores = @('relic-reads.jsonl', 'duviri-seen.jsonl', 'trails')
$script:ConfigStores = @('goals.json', 'benches.json')
$script:ActiveCache = $null   # @{ stamp; key }
$script:ActiveNotKnown = $false   # (2026-12-23) the last Get-PantheonActiveAccountKey could not know the chosen account
$script:ActiveNotKnownText = 'PantheonAccountsBusy: the chosen account is not known just now (the settings file is open in another program)'

function Get-PantheonStoreRoot {
    # The folder a store's account folders sit in: the config folder for what the player makes, else the data folder.
    param($Settings, [string]$Name)
    if ($script:ConfigStores -contains $Name -and $null -ne $Settings.PSObject.Properties['ConfigRoot'] -and $Settings.ConfigRoot) { return [string]$Settings.ConfigRoot }
    return [string]$Settings.DataRoot
}

function Get-PantheonActiveAccountKey {
    # The account chosen in Pantheon (settings.json's `account`, when it is an account Pantheon has); with none chosen,
    # the only account, or the one read last. '' when there is no account.
    param($Settings)
    $script:ActiveNotKnown = $false   # (2026-12-23) see below: the choice could not be read and none is known yet
    if ($null -eq $Settings -or $null -eq $Settings.PSObject.Properties['DataRoot'] -or -not $Settings.DataRoot) { return '' }   # (a folder of saved files alone has no accounts)
    $accs = @(Get-PantheonAccounts -Settings $Settings | Where-Object { $_ -and [string]$_.key -match '^[0-9a-f]{64}$' })
    if ($accs.Count -eq 0) { return '' }
    $chosen = ''
    if ($null -ne $Settings.PSObject.Properties['ConfigRoot'] -and $Settings.ConfigRoot) {
        $sp = Join-Path ([string]$Settings.ConfigRoot) 'settings.json'
        # (2026-12-23, the file never missing) Looked for again for a moment while a save may be putting it in place, and
        # read through the moment of the move (Read-PantheonFileSteady): the save's moment was taken for no settings,
        # so no chosen account. A reading that failed is not kept for the file's stamp.
        $there = -not (Test-PantheonFileGone -Path $sp)
        $fi = New-Object IO.FileInfo $sp
        $stamp = $(if ($there -and $fi.Exists) { $sp + '|' + $fi.Length + ':' + $fi.LastWriteTimeUtc.Ticks } else { $sp + '|none' })
        if ($script:ActiveCache -and $script:ActiveCache.stamp -ceq $stamp) { $chosen = $script:ActiveCache.key }
        else {
            $readOk = $true
            if ($there) {
                try {
                    $t = Read-PantheonFileSteady -Path $sp
                    $s = $(if ($null -ne $t) { $t | ConvertFrom-Json } else { $null })
                    if ($s -and $null -ne $s.PSObject.Properties['account'] -and [string]$s.account -match '^[0-9a-f]{64}$') { $chosen = [string]$s.account }
                } catch { $readOk = $false }
            }
            if ($readOk) { $script:ActiveCache = @{ stamp = $stamp; key = $chosen }; [AppDomain]::CurrentDomain.SetData('Pantheon.ChosenAccount|' + $sp.ToLowerInvariant(), $chosen) }
            else {
                # (2026-12-23, Iris's reading of 582072d3) settings.json refused past its tries (or not readable): the choice
                # last known in this process (any runspace's), never the newest import in its place; none known yet:
                # not known, '' given, and Resolve-PantheonAccountStorePath refuses a store's path for that moment.
                $known = [AppDomain]::CurrentDomain.GetData('Pantheon.ChosenAccount|' + $sp.ToLowerInvariant())
                # (2026-12-23, Iris) the only account on this PC is the choice whatever settings.json says: given as before
                if ($null -eq $known -and $accs.Count -eq 1) { return [string]$accs[0].key }
                if ($null -eq $known) { $script:ActiveNotKnown = $true; return '' }
                $chosen = [string]$known
            }
        }
    }
    if ($chosen -and @($accs | Where-Object { [string]$_.key -eq $chosen }).Count -eq 1) { return $chosen }
    if ($accs.Count -eq 1) { return [string]$accs[0].key }
    $last = @($accs | Sort-Object { $at = $(if ($null -ne $_.PSObject.Properties['importedAt']) { [double]$_.importedAt } else { 0 }); $at } | Select-Object -Last 1)
    return [string]$last[0].key
}

function Set-PantheonPlayAccountKey {
    # The account being played now ('' for none known), for the stores the game's play fills. Kept for the whole
    # process (the helper's readers run in runspaces of their own).
    param([string]$Key)
    [AppDomain]::CurrentDomain.SetData('Pantheon.PlayAccount', $(if ($Key -match '^[0-9a-f]{64}$') { $Key } else { '' }))
}

function Get-PantheonPlayAccountKey {
    # The account being played (Set-PantheonPlayAccountKey) when Pantheon has it, else the chosen one.
    param($Settings)
    $k = [string][AppDomain]::CurrentDomain.GetData('Pantheon.PlayAccount')
    if ($null -eq $Settings.PSObject.Properties['DataRoot'] -or -not $Settings.DataRoot) { return '' }
    if ($k -match '^[0-9a-f]{64}$' -and (Test-Path -LiteralPath (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $k) -PathType Container)) { return $k }
    return (Get-PantheonActiveAccountKey -Settings $Settings)
}

function Resolve-PantheonAccountStorePath {
    # <root>\accounts\<key>\<name> for the account (-Key, else the one playing with -Play, else the chosen one); the
    # old place <root>\<name> when there is no account.
    param($Settings, [string]$Name, [string]$Key = '', [switch]$Play)
    $root = Get-PantheonStoreRoot -Settings $Settings -Name $Name
    $script:ActiveNotKnown = $false   # (2026-12-23) only this call's reading counts (a -Play key may give '' without one)
    if ($Key -notmatch '^[0-9a-f]{64}$') { $Key = $(if ($Play) { Get-PantheonPlayAccountKey -Settings $Settings } else { Get-PantheonActiveAccountKey -Settings $Settings }) }
    # (2026-12-23) the chosen account not known just now (settings.json refused, none known in this process): no path,
    # so no store is written to (or read from) the old place or another account's
    if (-not $Key -and $script:ActiveNotKnown) { throw $script:ActiveNotKnownText }
    if (-not $Key) { return (Join-Path $root $Name) }
    return (Join-Path (Join-Path (Join-Path $root 'accounts') $Key) $Name)
}

function Get-PantheonAccountStorePath {
    # Where a store is written (Resolve-PantheonAccountStorePath). A store still in its old place when the first account
    # came after the helper started is moved first (Invoke-PantheonAccountStoreMigration), so a write never starts a
    # fresh file beside the old one.
    param($Settings, [string]$Name, [string]$Key = '', [switch]$Play)
    $path = Resolve-PantheonAccountStorePath -Settings $Settings -Name $Name -Key $Key -Play:$Play
    $root = Get-PantheonStoreRoot -Settings $Settings -Name $Name
    $old = Join-Path $root $Name
    if ($path -ne $old -and (Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath (Join-Path (Join-Path $root 'accounts') 'stores-moved.json'))) {
        [void](Invoke-PantheonAccountStoreMigration -Settings $Settings)
    }
    return $path
}

function Get-PantheonAccountStoreReadPath {
    # Where a store is read from: the account's own; while the move has not been made and the account has none, the
    # old place.
    param($Settings, [string]$Name, [string]$Key = '', [switch]$Play)
    $path = Resolve-PantheonAccountStorePath -Settings $Settings -Name $Name -Key $Key -Play:$Play
    if (Test-Path -LiteralPath $path) { return $path }
    $root = Get-PantheonStoreRoot -Settings $Settings -Name $Name
    $old = Join-Path $root $Name
    if ($old -ne $path -and (Test-Path -LiteralPath $old) -and -not (Test-Path -LiteralPath (Join-Path (Join-Path $root 'accounts') 'stores-moved.json'))) { return $old }
    return $path
}

function Test-PantheonStoreFileReads {
    # Whether a store file reads: a .json file as JSON, a .jsonl file each line that is not empty. A folder: its
    # index.json when it has one. Returns '' when it reads, else what is wrong (plain words).
    param([string]$Path)
    try {
        if ((Get-Item -LiteralPath $Path).PSIsContainer) {
            $ix = Join-Path $Path 'index.json'
            if (Test-Path -LiteralPath $ix) { return (Test-PantheonStoreFileReads -Path $ix) }
            return ''
        }
        $text = [IO.File]::ReadAllText($Path, $script:StoreUtf8)
        if ($Path -like '*.jsonl') {
            $n = 0
            foreach ($l in ($text -split "`r?`n")) { $n++; if (-not $l.Trim()) { continue }; try { $null = $l | ConvertFrom-Json } catch { return "line $n does not read" } }
            return ''
        }
        if (-not $text.Trim()) { return 'it is empty' }
        $null = $text | ConvertFrom-Json
        return ''
    } catch { return 'it does not read' }
}

function Invoke-PantheonAccountStoreMigration {
    # Moves the stores from their old place to the chosen account, once per folder (see the top). Returns
    # @{ moved = @(names); key; backup = @(folders); problems = @(plain lines) } ($null when there is no account to
    # move them to yet). A store that does not read (Test-PantheonStoreFileReads) is never rewritten: moved as its
    # bytes are when the account has none, else left in its old place; either way it is in the backup and said in
    # `problems` (and on the helper's console).
    param($Settings, [long]$NowMs = 0)
    if ($NowMs -le 0) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    $key = Get-PantheonActiveAccountKey -Settings $Settings
    if (-not $key) { return $null }
    $moved = New-Object System.Collections.ArrayList; $backups = New-Object System.Collections.ArrayList; $problems = New-Object System.Collections.ArrayList
    # (2026-12-19, review) One backup folder for both: <data>\backups\account-stores-<ms>\, the config folder's stores
    # in its `config` folder (the migrations' backups are under <data>\backups too).
    $backupRoot = Join-Path (Join-Path ([string]$Settings.DataRoot) 'backups') ('account-stores-' + $NowMs)
    $roots = @(@{ root = [string]$Settings.DataRoot; names = $script:DataStores; backup = $backupRoot })
    if ($null -ne $Settings.PSObject.Properties['ConfigRoot'] -and $Settings.ConfigRoot) { $roots += @{ root = [string]$Settings.ConfigRoot; names = $script:ConfigStores; backup = (Join-Path $backupRoot 'config') } }
    else { $roots[0].names = @($script:DataStores) + @($script:ConfigStores) }
    foreach ($r in $roots) {
        $marker = Join-Path (Join-Path $r.root 'accounts') 'stores-moved.json'
        if (Test-Path -LiteralPath $marker) { continue }
        $backup = $r.backup
        $here = @()
        foreach ($n in $r.names) {
            $old = Join-Path $r.root $n
            if (-not (Test-Path -LiteralPath $old)) { continue }
            if (-not (Test-Path -LiteralPath $backup)) { New-Item -ItemType Directory -Path $backup -Force | Out-Null; [void]$backups.Add($backup) }
            Copy-Item -LiteralPath $old -Destination (Join-Path $backup $n) -Recurse -Force
            $prev = $old + '.prev'
            if (Test-Path -LiteralPath $prev) { Copy-Item -LiteralPath $prev -Destination (Join-Path $backup ($n + '.prev')) -Force }
            $dir = Join-Path (Join-Path $r.root 'accounts') $key
            if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
            $new = Join-Path $dir $n
            $bad = Test-PantheonStoreFileReads -Path $old
            $badNew = $(if ((Test-Path -LiteralPath $new) -and $bad -eq '') { Test-PantheonStoreFileReads -Path $new } else { '' })
            if ($bad) { [void]$problems.Add("$n does not read ($bad): " + $(if (Test-Path -LiteralPath $new) { 'left where it was' } else { 'moved as it is' }) + '; a copy is in ' + $backup) }
            elseif ($badNew) { [void]$problems.Add("the account's own $n does not read ($badNew): the old one was left where it was; a copy is in " + $backup) }
            if (($bad -or $badNew) -and (Test-Path -LiteralPath $new)) { continue }   # never rewritten: both stay as they are
            if ((Get-Item -LiteralPath $old).PSIsContainer) {
                if (-not (Test-Path -LiteralPath $new)) { Move-Item -LiteralPath $old -Destination $new }
                else {
                    # A trails folder on both sides: the old pictures join the new; the index rows are put together.
                    foreach ($f in @(Get-ChildItem -LiteralPath $old -File)) {
                        $to = Join-Path $new $f.Name
                        if ($f.Name -eq 'index.json' -and (Test-Path -LiteralPath $to)) { Join-PantheonTrailIndex -Old $f.FullName -New $to; continue }
                        if (-not (Test-Path -LiteralPath $to)) { Move-Item -LiteralPath $f.FullName -Destination $to }
                    }
                    Remove-Item -LiteralPath $old -Recurse -Force
                }
            } elseif ($n -like '*.jsonl' -and (Test-Path -LiteralPath $new)) {
                # Lines: the old ones first, then those written to the account's own file already.
                $lines = New-Object System.Collections.Generic.List[string]
                foreach ($l in [IO.File]::ReadAllLines($old, $script:StoreUtf8)) { if ($l.Trim()) { $lines.Add($l) } }
                foreach ($l in [IO.File]::ReadAllLines($new, $script:StoreUtf8)) { if ($l.Trim()) { $lines.Add($l) } }
                [IO.File]::WriteAllText($new + '.part', (($lines -join [Environment]::NewLine) + [Environment]::NewLine), $script:StoreUtf8)
                Move-PantheonFileOver -From ($new + '.part') -To $new
                Remove-Item -LiteralPath $old -Force
            } else {
                # goals.json, benches.json (or a line file the account has none of): the account's own wins when it has
                # one (made after the switch); the old one is in the backup either way.
                if (-not (Test-Path -LiteralPath $new)) { Move-Item -LiteralPath $old -Destination $new } else { Remove-Item -LiteralPath $old -Force }
            }
            # (2026-12-19, review) The .prev copy goes beside the account's file too: a damaged file then still falls back
            # to it, as it did in the old place.
            if (Test-Path -LiteralPath $prev) {
                if (-not (Test-Path -LiteralPath ($new + '.prev'))) { Move-Item -LiteralPath $prev -Destination ($new + '.prev') } else { Remove-Item -LiteralPath $prev -Force }
            }
            [void]$moved.Add($n); $here += $n
        }
        if (-not (Test-Path -LiteralPath (Split-Path $marker))) { New-Item -ItemType Directory -Path (Split-Path $marker) -Force | Out-Null }
        [IO.File]::WriteAllText($marker, (([ordered]@{ at = $NowMs; key = $key; moved = @($here); backup = $backup }) | ConvertTo-Json -Compress), $script:StoreUtf8)
    }
    foreach ($p in $problems) { Write-Host ('Account stores: ' + $p) }
    return [ordered]@{ moved = @($moved); key = $key; backup = @($backups); problems = @($problems) }
}

function Join-PantheonTrailIndex {
    # Two trail indexes (rows with startedAt, newest first) as one, each mission once.
    param([string]$Old, [string]$New)
    $rows = @{}
    foreach ($p in @($New, $Old)) {
        try { $doc = [IO.File]::ReadAllText($p, $script:StoreUtf8) | ConvertFrom-Json } catch { continue }
        $list = $(if ($doc -and $null -ne $doc.PSObject.Properties['rows']) { @($doc.rows) } else { @($doc) })
        foreach ($row in $list) { if ($row -and $null -ne $row.PSObject.Properties['startedAt']) { $k = [string]$row.startedAt; if (-not $rows.ContainsKey($k)) { $rows[$k] = $row } } }
    }
    $sorted = @($rows.Values | Sort-Object { [double]$_.startedAt } -Descending)
    [IO.File]::WriteAllText($New, (ConvertTo-Json -InputObject @($sorted) -Depth 8 -Compress), $script:StoreUtf8)
}

Export-ModuleMember -Function Test-PantheonStoreFileReads, Get-PantheonActiveAccountKey, Set-PantheonPlayAccountKey, Get-PantheonPlayAccountKey, Get-PantheonAccountStorePath, Get-PantheonAccountStoreReadPath, Invoke-PantheonAccountStoreMigration
