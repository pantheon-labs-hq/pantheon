# Pantheon.OldCopies.psm1: after an update only the new version is on the PC, and only it starts. Windows PowerShell 5.1.
#
# (2026-12-28, the owner: "when a client updates, the old version is removed from users' PC and only launches the update",
# and "make sure there's redundancies to this function") Run by the helper once the running version has been up for a minute,
# in a background job, and again until nothing is left (Update-PantheonAppUpdateWatch). In this order, each step also when one
# before it failed:
#   1. the version counts as proven: the launcher no longer falls back to the one before (previous.txt, failed.txt);
#   2. the install's launcher and current.txt are put right when they are missing, damaged or an older version's;
#   3. an older Pantheon that never ended is stopped;
#   4. shortcuts that start an older copy start this one;
#   5. older installed versions are deleted (Remove-PantheonOldVersions, Pantheon.AppUpdate.psm1);
#   6. older folders the player unpacked are deleted: those that took the update (remembered in appupdate.json) and those a
#      shortcut or the friend link started.
# What it deletes of an unpacked folder: only the files its own manifest.json lists, each only while it is still the very file
# that was published (size and SHA-256); then folders left empty. A file the player added or changed stays.
# What it refuses: a development folder, a copy that isn't older than the running one, a folder without a manifest, links,
# anything outside the folder. Settings, accounts and goals live elsewhere and are never looked at. It sends nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AppUpdate.psm1') -DisableNameChecking
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Shortcuts.psm1') -DisableNameChecking

function Get-PantheonCopyVersion {
    # The version of the Pantheon in a folder, from its version.json; $null when there is none, or it is a development folder.
    param([string]$Folder)
    try {
        if (-not $Folder -or (Test-PantheonDeveloperCopy -RepoRoot $Folder)) { return $null }
        return (ConvertTo-PantheonVersion ([string]([System.IO.File]::ReadAllText((Join-Path $Folder 'version.json')) | ConvertFrom-Json).version))
    } catch { return $null }
}

function Test-PantheonOlderCopy {
    # Whether a folder holds a Pantheon older than the one in -RepoRoot (neither a development folder).
    param([string]$Folder, [string]$RepoRoot)
    $mine = Get-PantheonCopyVersion -Folder $RepoRoot; $its = Get-PantheonCopyVersion -Folder $Folder
    return [bool]($mine -and $its -and $its -lt $mine)
}

function Get-PantheonRunningCopies {
    # The Pantheons running on this PC, from their command lines: @{ id; folder }. Not this process.
    foreach ($p in @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" -ErrorAction Stop)) {
        $m = [regex]::Match([string]$p.CommandLine, '-File\s+"?([^"]+?)[\\/]helper[\\/]Start-Pantheon\.ps1"?\s*$', 'IgnoreCase')
        if ($m.Success -and [int]$p.ProcessId -ne $PID) { [pscustomobject]@{ id = [int]$p.ProcessId; folder = $m.Groups[1].Value } }
    }
}

function Stop-PantheonOlderCopies {
    # Stops every running Pantheon that is older than -RepoRoot's. Only called when this one has the port, or when the other was
    # asked to end and did not. Returns how many were stopped. -Running (the checks) stands for the list.
    param([string]$RepoRoot, $Running = $null)
    $n = 0
    if ($null -eq $Running) { $Running = @(Get-PantheonRunningCopies) }
    foreach ($r in @($Running)) {
        if (-not (Test-PantheonOlderCopy -Folder $r.folder -RepoRoot $RepoRoot)) { continue }
        try { Stop-Process -Id $r.id -Force -ErrorAction Stop; $n++ } catch { Write-Host "Pantheon updates: an older Pantheon (process $($r.id)) could not be stopped: $($_.Exception.Message)" }
    }
    return $n
}

function Test-PantheonUnpackedCopy {
    # Whether a folder is an older Pantheon the player unpacked, which may be taken off: a whole folder of its own with the
    # manifest of a release in it, outside the install, no link, no development folder, and not around the running copy.
    param([string]$Folder, [string]$RepoRoot)
    try {
        if (-not $Folder -or -not [System.IO.Directory]::Exists($Folder)) { return $false }
        $d = New-Object System.IO.DirectoryInfo ([System.IO.Path]::GetFullPath($Folder))
        if ($null -eq $d.Parent -or ($d.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { return $false }
        if (Test-PantheonInstalledCopy -RepoRoot $d.FullName) { return $false }
        $slash = [string][System.IO.Path]::DirectorySeparatorChar
        $here = [System.IO.Path]::GetFullPath($RepoRoot).TrimEnd('\', '/') + $slash
        if ($here.StartsWith($d.FullName.TrimEnd('\', '/') + $slash, [System.StringComparison]::OrdinalIgnoreCase)) { return $false }
        if (-not (Test-PantheonOlderCopy -Folder $d.FullName -RepoRoot $RepoRoot)) { return $false }
        return ([string]([System.IO.File]::ReadAllText((Join-Path $d.FullName 'manifest.json')) | ConvertFrom-Json).product -ceq 'Pantheon')
    } catch { return $false }
}

function Remove-PantheonUnpackedCopy {
    # Deletes an older unpacked copy (see the head of this file). Its starter goes first, so that nobody starts half a Pantheon,
    # and its version and manifest last, so that a removal cut short is known again and finished. Returns @{ removed = files
    # deleted; busy = files in use, for the next try; kept = the player's own or changed ones }.
    param([string]$Folder, [string]$RepoRoot)
    $out = @{ removed = 0; busy = 0; kept = 0 }
    if (-not (Test-PantheonUnpackedCopy -Folder $Folder -RepoRoot $RepoRoot)) { return $out }
    $slash = [string][System.IO.Path]::DirectorySeparatorChar
    $root = [System.IO.Path]::GetFullPath($Folder).TrimEnd('\', '/')
    $manifestPath = Join-Path $root 'manifest.json'
    $entries = @(([System.IO.File]::ReadAllText($manifestPath) | ConvertFrom-Json).files)
    $first = @($entries | Where-Object { [string]$_.path -ceq 'Start-Pantheon.cmd' }); $last = @($entries | Where-Object { [string]$_.path -ceq 'version.json' })
    $rest = @($entries | Where-Object { [string]$_.path -cne 'Start-Pantheon.cmd' -and [string]$_.path -cne 'version.json' })
    $folders = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    $links = @{}
    $drop = {
        param($Entry)
        $rel = [string]$Entry.path
        # (a path that leads out of the folder, or names a drive or a stream, is no file of a release)
        if (-not $rel -or $rel -match '(^|[\\/])\.\.?([\\/]|$)' -or $rel -match '^[\\/]' -or $rel.Contains(':')) { return }
        $path = $root; $parts = $rel -split '[\\/]'
        for ($i = 0; $i -lt $parts.Count - 1; $i++) {
            $path = $path + $slash + $parts[$i]
            if (-not $links.ContainsKey($path)) { $links[$path] = [bool]([System.IO.Directory]::Exists($path) -and ([System.IO.File]::GetAttributes($path) -band [System.IO.FileAttributes]::ReparsePoint)) }
            if ($links[$path]) { return }
            [void]$folders.Add($path)
        }
        $file = New-Object System.IO.FileInfo ($path + $slash + $parts[-1])
        if (-not $file.Exists) { return }
        try {
            $same = $false
            if ($file.Length -eq [long]$Entry.size -and -not ($file.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) {
                $sha = [System.Security.Cryptography.SHA256]::Create(); $in = $file.OpenRead()
                try { $same = ([BitConverter]::ToString($sha.ComputeHash($in)).Replace('-', '') -eq [string]$Entry.sha256) } finally { $in.Dispose(); $sha.Dispose() }
            }
            if (-not $same) { $out.kept++; return }
            if ($file.IsReadOnly) { $file.IsReadOnly = $false }
            $file.Delete(); $out.removed++
        } catch { $out.busy++ }
    }
    foreach ($e in $first) { & $drop $e }
    if ($out.busy) { return $out }   # it is being started just now: whole for the next try
    foreach ($e in $rest) { & $drop $e }
    if (-not $out.busy) {
        foreach ($e in $last) { & $drop $e }
        try { [System.IO.File]::Delete($manifestPath) } catch { $out.busy++ }
    }
    foreach ($f in @($folders | Sort-Object { $_.Length } -Descending) + @($root)) {
        try { if ([System.IO.Directory]::Exists($f) -and -not [System.IO.Directory]::GetFileSystemEntries($f).Length) { [System.IO.Directory]::Delete($f) } } catch { if (-not $out.busy) { Write-Host "Pantheon updates: the empty folder $f could not be deleted." } }
    }
    # Windows' "Extract All" puts Pantheon into a folder named after the zip: that one goes too once nothing is in it.
    $outer = Split-Path -Parent $root
    try { if (-not [System.IO.Directory]::Exists($root) -and (Split-Path -Leaf $outer) -match '^Pantheon-\d+(\.\d+){1,3}( ?\(\d+\))?$' -and -not [System.IO.Directory]::GetFileSystemEntries($outer).Length) { [System.IO.Directory]::Delete($outer) } } catch { Write-Host "Pantheon updates: the empty folder $outer could not be deleted." }
    return $out
}

function Complete-PantheonUpdate {
    # The whole tidying, for a running version that has been up for a minute (the head of this file). -Shortcuts: this copy may
    # touch shortcuts (a test may not). -Starters: folders something else started, such as the friend link. Returns
    # @{ removed = names; left = names still there, to be tried again; before = folders to remember }. Never throws.
    param($Settings, [string]$RepoRoot, [bool]$Shortcuts = $false, [string[]]$Starters = @(), $Running = $null)
    $removed = New-Object System.Collections.Generic.List[string]; $left = New-Object System.Collections.Generic.List[string]
    $before = New-Object System.Collections.Generic.List[string]
    $mine = Get-PantheonCopyVersion -Folder $RepoRoot
    if (-not $mine) { return @{ removed = @(); left = @(); before = @() } }   # a development folder: nothing here is its own
    $step = { param([string]$What, [scriptblock]$Do) try { . $Do } catch { Write-Host "Pantheon updates: $What did not work ($($_.Exception.Message))." } }
    if (Test-PantheonInstalledCopy -RepoRoot $RepoRoot) { . $step 'the launcher''s repair' { [void](Repair-PantheonInstall -RepoRoot $RepoRoot) } }
    . $step 'stopping an older Pantheon' { [void](Stop-PantheonOlderCopies -RepoRoot $RepoRoot -Running $Running) }
    # The older folders: remembered at the update, and where shortcuts lead.
    $folders = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
    . $step 'reading the folder before' { foreach ($f in @((Read-PantheonAppUpdateState -Settings $Settings).before) + @($Starters)) { if ($f) { [void]$folders.Add([string]$f) } } }
    $moved = $true
    if ($Shortcuts) {
        . $step 'the shortcuts' {
            $moved = $false
            $launcher = Get-PantheonLauncher -Settings ([pscustomobject]@{ RepoRoot = $RepoRoot })
            foreach ($f in @(Find-PantheonShortcutFolders)) {
                if (-not (Test-PantheonUnpackedCopy -Folder $f -RepoRoot $RepoRoot)) { continue }
                [void](Move-PantheonShortcuts -Settings ([pscustomobject]@{ RepoRoot = $f }) -Launcher $launcher)
                [void]$folders.Add($f)
            }
            $moved = $true
        }
    }
    . $step 'deleting older versions' { foreach ($n in @(Remove-PantheonOldVersions -Settings $Settings -RepoRoot $RepoRoot)) { $removed.Add([string]$n) }; foreach ($n in @(Get-PantheonOldVersions -RepoRoot $RepoRoot)) { $left.Add([string]$n) } }
    foreach ($f in $folders) {
        if (-not (Test-PantheonUnpackedCopy -Folder $f -RepoRoot $RepoRoot)) { continue }
        # (a shortcut that still starts it would start nothing: the folder waits for the next try)
        $busy = $true
        if ($moved) { . $step "deleting $f" { $r = Remove-PantheonUnpackedCopy -Folder $f -RepoRoot $RepoRoot; $busy = [bool]$r.busy; if (-not $busy) { $removed.Add($f) } } }
        if ($busy) { $left.Add($f); $before.Add($f) }
    }
    return @{ removed = @($removed); left = @($left); before = @($before) }
}

Export-ModuleMember -Function Get-PantheonCopyVersion, Test-PantheonOlderCopy, Stop-PantheonOlderCopies, Test-PantheonUnpackedCopy, Remove-PantheonUnpackedCopy, Complete-PantheonUpdate
