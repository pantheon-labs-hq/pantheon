# Pantheon.Uninstall.psm1: takes Pantheon off a PC with nothing left behind. Windows PowerShell 5.1.
#
# What it is for (2026-12-25): INSTALL.md said to delete three folders by hand, which left the shortcuts, the pantheon://
# link and the task that wakes the PC. Run by Uninstall-Pantheon.cmd, which asks first (helper\Uninstall-Pantheon.ps1).
# What it deletes: this copy's shortcuts and those of a copy that is gone, the link and the wake task when they start this copy or one that is gone, what
# Pantheon can fetch again, and, when the player says so, the player's own files too; the installed copy in
# %LOCALAPPDATA%\Programs\Pantheon last. By the list in helper\data-kinds.json.
# What it refuses: a development folder, a Pantheon that is running, a data folder that is a drive's root or a link, and,
# with -KeepMine, every file of a kind marked "yours" or "dev" (a development build's recordings) or on no list. Links inside are never followed. It sends nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Storage.psm1') -DisableNameChecking
Import-Module (Join-Path $PSScriptRoot 'Pantheon.AppUpdate.psm1') -DisableNameChecking
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Shortcuts.psm1') -DisableNameChecking

$script:UninstallTask = 'Pantheon - wake for a Warframe update'   # (as in Pantheon.Updater.psm1)

function Test-PantheonOpen {
    # Whether a Pantheon answers on its port of this PC.
    param([int]$Port)
    $c = New-Object System.Net.Sockets.TcpClient
    try { $c.Connect('127.0.0.1', $Port); return $true } catch { return $false } finally { $c.Close() }
}

function Test-PantheonOwnFolder {
    # A folder that may be emptied: there, not a drive's root, not a link.
    param([string]$Path)
    if (-not $Path -or -not [IO.Directory]::Exists($Path)) { return $false }
    $d = New-Object IO.DirectoryInfo $Path
    return ($null -ne $d.Parent -and -not ($d.Attributes -band [IO.FileAttributes]::ReparsePoint))
}

function Remove-PantheonEmptyFolders {
    # The empty folders under a folder, deepest first, and the folder itself when it is then empty.
    param([string]$Path)
    foreach ($d in (New-Object IO.DirectoryInfo $Path).GetDirectories()) { if (-not ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)) { Remove-PantheonEmptyFolders -Path $d.FullName } }
    if (-not [IO.Directory]::GetFileSystemEntries($Path).Length) { try { [IO.Directory]::Delete($Path) } catch { } }
}

function Test-PantheonStarterStale {
    # Whether a command line (of the link or the wake task) runs this copy's script, or one that is no longer there.
    param([string]$Command, [string]$RepoRoot)
    $m = [regex]::Match($Command, '"([^"]+\\helper\\(?:Open-PantheonLink\.ps1|Wake-Pantheon[^"\\]*\.(?:js|ps1)))"')
    if (-not $m.Success) { return $false }
    return ($m.Groups[1].Value.StartsWith($RepoRoot.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase) -or -not [IO.File]::Exists($m.Groups[1].Value))
}

function Uninstall-PantheonCopy {
    # -KeepMine: settings, builds, accounts and the rest of the player's own stay. Returns { removed = @(lines); kept =
    # @(lines); problem }: problem says why nothing was done.
    param($Settings, [switch]$KeepMine)
    $out = [pscustomobject]@{ removed = (New-Object System.Collections.ArrayList); kept = (New-Object System.Collections.ArrayList); problem = '' }
    if (Test-PantheonDeveloperCopy -RepoRoot $Settings.RepoRoot) { $out.problem = 'This is a development folder; nothing was removed.'; return $out }
    if (Test-PantheonOpen -Port $Settings.Port) { $out.problem = 'Pantheon is open. Close it (or choose Quit Pantheon at its icon near the clock) and start this again.'; return $out }

    # What starts Pantheon.
    try {
        foreach ($s in @(Find-PantheonShortcuts -Settings $Settings)) {
            if ($s.place -eq 'taskbar') { [void]$out.kept.Add('The pin on the taskbar: right-click it and choose Unpin'); continue }
            [IO.File]::Delete($s.path); [void]$out.removed.Add('Shortcut (' + $s.place + ')')
        }
        # (2026-12-25) Those made by an older version of the installed copy, or by a folder that is gone, start nothing any more.
        $roots = @([string]$Settings.RepoRoot) + @(if (Test-PantheonInstalledCopy -RepoRoot $Settings.RepoRoot) { Get-PantheonInstallRoot })
        foreach ($s in @(Find-PantheonLeftShortcuts -Roots $roots)) { [IO.File]::Delete($s.path); [void]$out.removed.Add('Shortcut (' + $s.place + ')') }
    } catch { [void]$out.kept.Add('A shortcut: ' + $_.Exception.Message) }
    $link = $(if ($env:PANTHEON_LINK_KEY) { [string]$env:PANTHEON_LINK_KEY } else { 'HKCU:\Software\Classes\pantheon' })
    try {
        if ($link.StartsWith('HKCU:\Software\') -and (Test-Path -LiteralPath $link)) {
            $command = [string](Get-Item -LiteralPath (Join-Path $link 'shell\open\command') -ErrorAction Stop).GetValue('')
            if (Test-PantheonStarterStale -Command $command -RepoRoot $Settings.RepoRoot) { Remove-Item -LiteralPath $link -Recurse -Force; [void]$out.removed.Add('The pantheon:// link') }
            else { [void]$out.kept.Add('The pantheon:// link: another Pantheon uses it') }
        }
    } catch { [void]$out.kept.Add('The pantheon:// link: ' + $_.Exception.Message) }
    if (-not $env:PANTHEON_HOME) {   # (a test's folder: the real task is not its own)
        try {
            $task = Get-ScheduledTask -TaskName $script:UninstallTask -ErrorAction SilentlyContinue
            if ($task) {
                if (Test-PantheonStarterStale -Command ([string]@($task.Actions)[0].Arguments) -RepoRoot $Settings.RepoRoot) { Unregister-ScheduledTask -TaskName $script:UninstallTask -Confirm:$false; [void]$out.removed.Add('The task that wakes this PC') }
                else { [void]$out.kept.Add('The task that wakes this PC: another Pantheon uses it') }
            }
        } catch { [void]$out.kept.Add('The task that wakes this PC: ' + $_.Exception.Message) }
    }

    # What Pantheon wrote.
    $kinds = Get-PantheonDataKinds
    foreach ($r in @(@('data', [string]$Settings.DataRoot), @('config', [string]$Settings.ConfigRoot))) {
        if (-not (Test-PantheonOwnFolder -Path $r[1])) {
            # (2026-12-26, review) A folder that is a link was passed over without a word, as if there had been nothing in it.
            if ($r[1] -and [IO.Directory]::Exists($r[1])) { [void]$out.kept.Add($r[1] + ': it is a link to another place, so nothing in it was removed. Delete it yourself') }
            continue
        }
        $gone = [long]0; $left = 0
        foreach ($x in (Get-PantheonPlainFiles -Root $r[1])) {
            $k = Find-PantheonDataKind -Kinds $kinds -Root $r[0] -Rel $x.rel
            if ($KeepMine -and (-not $k -or $k.kind -in 'yours', 'dev')) { $left++; continue }
            try { $n = $x.file.Length; if ($x.file.IsReadOnly) { $x.file.IsReadOnly = $false }; $x.file.Delete(); $gone += $n } catch { $left++; [void]$out.kept.Add($x.file.FullName + ': ' + $_.Exception.GetBaseException().Message) }
        }
        Remove-PantheonEmptyFolders -Path $r[1]
        [void]$out.removed.Add(('{0:N1} MB in {1}' -f ($gone / 1MB), $r[1]))
        if ($left) { [void]$out.kept.Add("$left files in " + $r[1]) }
    }

    # The program itself: the installed copy; a folder the player unpacked is theirs to delete.
    if (Test-PantheonInstalledCopy -RepoRoot $Settings.RepoRoot) {
        $root = Get-PantheonInstallRoot
        if ((Test-PantheonOwnFolder -Path $root) -and [IO.File]::Exists((Join-Path $root 'current.txt'))) {
            try { [IO.Directory]::Delete($root, $true); [void]$out.removed.Add('The program in ' + $root) } catch { [void]$out.kept.Add($root + ': ' + $_.Exception.GetBaseException().Message + ' Delete this folder yourself.') }
        }
    } else { [void]$out.kept.Add('The program: delete the folder ' + $Settings.RepoRoot + ' yourself')
        # (2026-12-26, review) The updater's copy is another one, and stays: it takes itself off.
        $other = Join-Path (Get-PantheonInstallRoot) 'Uninstall-Pantheon.cmd'
        if ([IO.File]::Exists($other)) { [void]$out.kept.Add('Another Pantheon, installed by the updater: start ' + $other + ' to remove it') }
    }
    return $out
}

Export-ModuleMember -Function Uninstall-PantheonCopy, Test-PantheonStarterStale
