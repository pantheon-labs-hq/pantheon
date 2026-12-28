# Pantheon's icon and shortcuts (Session 6). Windows PowerShell 5.1.
#
# The icon: three styles drawn by tools\New-PantheonIcons.ps1 into app\icons (tile, disc, temple), chosen in
# Settings; the tray, the browser tab and the shortcuts all use the chosen one.
# The shortcuts: "Pantheon" ("Pantheon (dev build)" from a development folder; s57) on the Desktop and in the Start menu, made once on the first real start and again from
# the Settings button. Windows lets no program pin to the taskbar, so the player pins the Start menu entry
# (right-click > More > Pin to taskbar); a pinned copy is found and its icon follows the setting like the others.
# Shortcuts run Windows' own cmd.exe with Start-Pantheon.cmd (a shortcut straight to a .cmd cannot be pinned).
# Locations come from Windows, or from PANTHEON_SHORTCUT_DESKTOP / _STARTMENU / _TASKBAR (tests use scratch folders).

Set-StrictMode -Version 2.0

$script:IconStyles = @('tile', 'disc', 'temple')
$script:ShortcutName = 'Pantheon.lnk'
$script:ShortcutsKept = $null   # (2026-12-19) Find-PantheonShortcuts's last answer and the stamp it was read from

function Get-PantheonIconStyles { return $script:IconStyles }

function Get-PantheonIconPath {
    # The .ico for a style (the default style when the name is unknown).
    param($Settings, [string]$Style)
    if ($script:IconStyles -notcontains $Style) { $Style = $script:IconStyles[0] }
    return (Join-Path $Settings.AppRoot "icons\pantheon-$Style.ico")
}

function Get-PantheonShortcutPlaces {
    # Where the shortcuts go: desktop, startMenu (made by Pantheon) and taskbar (pinned by the player; read only).
    $desktop = $env:PANTHEON_SHORTCUT_DESKTOP
    if (-not $desktop) { $desktop = [Environment]::GetFolderPath('Desktop') }
    $startMenu = $env:PANTHEON_SHORTCUT_STARTMENU
    if (-not $startMenu) { $startMenu = [Environment]::GetFolderPath('Programs') }
    $taskbar = $env:PANTHEON_SHORTCUT_TASKBAR
    if (-not $taskbar) { $taskbar = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar' }
    return [ordered]@{ desktop = $desktop; startMenu = $startMenu; taskbar = $taskbar }
}

function Test-PantheonDevBuild {
    # (s57) True when this copy runs from a development folder (a git checkout), not from a download or the install.
    param($Settings)
    return [bool]($Settings.RepoRoot -and (Test-Path -LiteralPath (Join-Path $Settings.RepoRoot '.git')))
}

function Test-PantheonOwnerBuild {
    # (2026-12-28) True in the maintainer's own development folder alone: a git checkout with the remote named "dev"
    # (tools\Pantheon.DevUpdate.psm1). A clone of the public repository is a development build too, but not this one:
    # what the privacy notice doesn't tell players of (listening to dialogue) and correcting tiles stay off there. When it
    # cannot be told: no.
    param($Settings)
    try {
        if (-not $Settings.RepoRoot) { return $false }
        $git = Join-Path $Settings.RepoRoot '.git'
        if ([System.IO.File]::Exists($git)) {
            # (a second working folder of the same checkout: .git names its place, and that names the checkout's)
            if ([System.IO.File]::ReadAllText($git) -notmatch '(?m)^gitdir:\s*(.+?)\s*$') { return $false }
            $git = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($Settings.RepoRoot, $Matches[1])); $common = Join-Path $git 'commondir'
            if ([System.IO.File]::Exists($common)) { $git = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($git, [System.IO.File]::ReadAllText($common).Trim())) }
        }
        $config = Join-Path $git 'config'
        return [bool]([System.IO.File]::Exists($config) -and [System.IO.File]::ReadAllText($config) -cmatch '(?m)^\s*\[remote "dev"\]')
    } catch { return $false }
}

function Get-PantheonAppName {
    # (s57) The name on the shortcuts, the window and the tray: "Pantheon", and "Pantheon (dev build)" for a development
    # folder, so the two copies on one PC are told apart.
    param($Settings)
    if (Test-PantheonDevBuild -Settings $Settings) { return 'Pantheon (dev build)' }
    return 'Pantheon'
}

function Get-PantheonLauncher {
    # A copy installed by the updater (<install root>\versions\<version>\Pantheon) starts from the install's own
    # launcher, which follows current.txt, so its shortcuts keep working after an update.
    param($Settings)
    $versionDir = Split-Path -Parent $Settings.RepoRoot
    $versions = if ($versionDir) { Split-Path -Parent $versionDir } else { '' }
    $root = if ($versions) { Split-Path -Parent $versions } else { '' }
    if ($versions -and (Split-Path -Leaf $versions) -eq 'versions' -and (Test-Path -LiteralPath (Join-Path $root 'current.txt') -PathType Leaf) -and (Test-Path -LiteralPath (Join-Path $root 'Start-Pantheon.cmd') -PathType Leaf)) {
        return (Join-Path $root 'Start-Pantheon.cmd')
    }
    return (Join-Path $Settings.RepoRoot 'Start-Pantheon.cmd')
}

function Test-PantheonShortcutTarget {
    # True when a shortcut starts this copy of Pantheon (directly or through cmd.exe). -Launcher: the launcher already
    # worked out (Get-PantheonLauncher), for a caller that tests many shortcuts.
    param($Link, $Settings, [string]$Launcher = $null)
    $launcher = $(if ($Launcher) { $Launcher } else { Get-PantheonLauncher -Settings $Settings })
    if ([string]::Equals([string]$Link.TargetPath, $launcher, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    return ([string]$Link.Arguments).IndexOf($launcher, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
}

function Find-PantheonShortcuts {
    # Every .lnk in the three places that starts this Pantheon: @{ place; path }.
    # (2026-12-19, soak test 2) Opening every .lnk through WScript.Shell took about 1 ms a shortcut: Settings asked for
    # it on every draw (/api/shortcuts, 116 ms a call on a full Desktop). The answer is kept with a stamp of what it
    # was read from (the launcher, each folder, and each .lnk's name, size and time of writing) and given again while
    # the stamp is the same; a shortcut made, removed, changed or given another icon changes the stamp.
    param($Settings)
    $places = Get-PantheonShortcutPlaces
    $launcher = Get-PantheonLauncher -Settings $Settings
    $lists = [ordered]@{}
    $stamp = New-Object System.Text.StringBuilder
    [void]$stamp.Append($launcher)
    foreach ($place in $places.Keys) {
        $dir = $places[$place]
        if (-not $dir -or -not (Test-Path -LiteralPath $dir -PathType Container)) { [void]$stamp.Append("|$place`:-"); continue }
        $files = @(Get-ChildItem -LiteralPath $dir -Filter '*.lnk' -File -ErrorAction SilentlyContinue)
        $lists[$place] = $files
        [void]$stamp.Append("|$place`:$dir")
        foreach ($file in $files) { [void]$stamp.Append('|' + $file.Name + '/' + $file.Length + '/' + $file.LastWriteTimeUtc.Ticks) }
    }
    $key = $stamp.ToString()
    if (-not ($script:ShortcutsKept -and $script:ShortcutsKept.key -eq $key)) {
        $shell = New-Object -ComObject WScript.Shell
        $found = New-Object System.Collections.ArrayList
        foreach ($place in $lists.Keys) {
            foreach ($file in $lists[$place]) {
                try {
                    $link = $shell.CreateShortcut($file.FullName)
                    if (Test-PantheonShortcutTarget -Link $link -Settings $Settings -Launcher $launcher) { [void]$found.Add([pscustomobject]@{ place = $place; path = $file.FullName }) }
                } catch { }
            }
        }
        $script:ShortcutsKept = @{ key = $key; found = @($found) }
    }
    # (a copy of each, so a caller cannot change what is kept)
    return @($script:ShortcutsKept.found | ForEach-Object { [pscustomobject]@{ place = $_.place; path = $_.path } })
}

function Test-PantheonShortcutLeft {
    # (2026-12-25) For uninstalling: whether a shortcut that Pantheon made (by its description) starts a copy in one of
    # -Roots, or one that is no longer there. The first copy may have been a folder since deleted, or an older version.
    param([string]$Arguments, [string]$Description, [string[]]$Roots)
    if (-not $Description.EndsWith(': Warframe build and loadout planner')) { return $false }
    $m = [regex]::Match($Arguments, '^/c "([^"]+[\\/]Start-Pantheon\.cmd)"$')
    if (-not $m.Success) { return $false }
    $start = $m.Groups[1].Value
    foreach ($r in $Roots) { if ($r -and $start.StartsWith($r.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { return $true } }
    return -not [IO.File]::Exists($start)
}

function Find-PantheonLeftShortcuts {
    # The shortcuts on the Desktop and in the Start menu that Test-PantheonShortcutLeft names: @{ place; path }.
    param([string[]]$Roots)
    $shell = New-Object -ComObject WScript.Shell; $places = Get-PantheonShortcutPlaces
    foreach ($place in 'desktop', 'startMenu') {
        if (-not $places[$place] -or -not (Test-Path -LiteralPath $places[$place] -PathType Container)) { continue }
        foreach ($f in @(Get-ChildItem -LiteralPath $places[$place] -Filter 'Pantheon*.lnk' -File -ErrorAction SilentlyContinue)) {
            try { $l = $shell.CreateShortcut($f.FullName); if (Test-PantheonShortcutLeft -Arguments ([string]$l.Arguments) -Description ([string]$l.Description) -Roots $Roots) { [pscustomobject]@{ place = $place; path = $f.FullName } } } catch { }
        }
    }
}

function Get-PantheonShortcutStatus {
    # For Settings: which shortcuts exist now.
    param($Settings)
    $found = @(Find-PantheonShortcuts -Settings $Settings)
    return [ordered]@{
        desktop   = [bool]($found | Where-Object { $_.place -eq 'desktop' })
        startMenu = [bool]($found | Where-Object { $_.place -eq 'startMenu' })
        taskbar   = [bool]($found | Where-Object { $_.place -eq 'taskbar' })
    }
}

function New-PantheonShortcuts {
    # Makes (or remakes) Pantheon.lnk on the Desktop and in the Start menu with the chosen icon.
    # Returns @{ made = @(places); problems = @(text) }.
    param($Settings, [string]$Style)
    $shell = New-Object -ComObject WScript.Shell
    $places = Get-PantheonShortcutPlaces
    $icon = Get-PantheonIconPath -Settings $Settings -Style $Style
    $launcher = Get-PantheonLauncher -Settings $Settings
    $cmd = Join-Path $env:SystemRoot 'System32\cmd.exe'
    $made = New-Object System.Collections.ArrayList
    $problems = New-Object System.Collections.ArrayList
    $name = Get-PantheonAppName -Settings $Settings
    $file = $name + '.lnk'
    # (s57) This copy's shortcuts under another name (a dev build's old "Pantheon.lnk") are replaced, not left beside.
    $old = @(Find-PantheonShortcuts -Settings $Settings | Where-Object { $_.place -ne 'taskbar' -and (Split-Path -Leaf $_.path) -ne $file })
    foreach ($place in @('desktop', 'startMenu')) {
        $dir = $places[$place]
        try {
            if (-not (Test-Path -LiteralPath $dir -PathType Container)) { throw "the folder $dir is not there" }
            $link = $shell.CreateShortcut((Join-Path $dir $file))
            $link.TargetPath = $cmd
            $link.Arguments = '/c "' + $launcher + '"'
            $link.WorkingDirectory = Split-Path -Parent $launcher
            $link.IconLocation = "$icon,0"
            $link.Description = $name + ': Warframe build and loadout planner'
            $link.WindowStyle = 7   # minimised: the console is never on the screen, and Start-Pantheon.ps1 puts it away at once
            $link.Save()
            [void]$made.Add($place)
        } catch { [void]$problems.Add("$place`: $($_.Exception.Message)") }
    }
    foreach ($o in $old) { if ($made -contains $o.place) { try { Remove-Item -LiteralPath $o.path -Force } catch { } } }
    return [ordered]@{ made = @($made); problems = @($problems) }
}

function Set-PantheonShortcutIcons {
    # Points every existing Pantheon shortcut (Desktop, Start menu, a taskbar pin) at the chosen icon.
    # Returns how many were changed.
    param($Settings, [string]$Style)
    $shell = New-Object -ComObject WScript.Shell
    $icon = Get-PantheonIconPath -Settings $Settings -Style $Style
    $changed = 0
    foreach ($s in @(Find-PantheonShortcuts -Settings $Settings)) {
        try {
            $link = $shell.CreateShortcut($s.path)
            if ($link.IconLocation -ne "$icon,0") { $link.IconLocation = "$icon,0"; $link.Save(); $changed++ }
        } catch { }
    }
    return $changed
}

function Move-PantheonShortcuts {
    # (2026-12-27) A copy the player unpacked was updated, which made the installed copy: this copy's shortcuts (Desktop,
    # Start menu, a taskbar pin) start that one from now on. Its icons follow at its start. Returns how many were changed.
    param($Settings, [string]$Launcher)
    $shell = New-Object -ComObject WScript.Shell
    $changed = 0
    foreach ($s in @(Find-PantheonShortcuts -Settings $Settings)) {
        try {
            $link = $shell.CreateShortcut($s.path)
            $link.TargetPath = Join-Path $env:SystemRoot 'System32\cmd.exe'; $link.Arguments = '/c "' + $Launcher + '"'
            $link.WorkingDirectory = Split-Path -Parent $Launcher; $link.Save(); $changed++
        } catch { Write-Host "Shortcut $($s.path) not changed: $($_.Exception.Message)" }
    }
    return $changed
}

function Find-PantheonShortcutFolders {
    # (2026-12-28) The folders whose Start-Pantheon.cmd a shortcut on the Desktop, in the Start menu or on the taskbar starts,
    # each once: how an older copy is found that a newer one takes the place of (Pantheon.OldCopies.psm1).
    $places = Get-PantheonShortcutPlaces; $shell = New-Object -ComObject WScript.Shell; $found = New-Object System.Collections.ArrayList
    foreach ($place in $places.Keys) {
        if (-not $places[$place] -or -not (Test-Path -LiteralPath $places[$place] -PathType Container)) { continue }
        foreach ($f in @(Get-ChildItem -LiteralPath $places[$place] -Filter '*.lnk' -File -ErrorAction SilentlyContinue)) {
            try {
                $l = $shell.CreateShortcut($f.FullName); $m = [regex]::Match([string]$l.TargetPath + '|' + [string]$l.Arguments, '(?:^|")([^"|]+)[\\/]Start-Pantheon\.cmd(?:"|\||$)', 'IgnoreCase')
                if ($m.Success -and $found -notcontains $m.Groups[1].Value) { [void]$found.Add($m.Groups[1].Value) }
            } catch { Write-Verbose 'a shortcut that cannot be read is none of Pantheon''s' }
        }
    }
    return @($found)
}

Export-ModuleMember -Function Find-PantheonShortcutFolders, Move-PantheonShortcuts, Test-PantheonDevBuild, Test-PantheonOwnerBuild, Get-PantheonAppName, Get-PantheonLauncher, Get-PantheonIconStyles, Get-PantheonIconPath, Get-PantheonShortcutPlaces, Find-PantheonShortcuts, Test-PantheonShortcutLeft, Find-PantheonLeftShortcuts, Get-PantheonShortcutStatus, New-PantheonShortcuts, Set-PantheonShortcutIcons
