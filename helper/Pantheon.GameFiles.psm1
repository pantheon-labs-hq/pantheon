# Pantheon: where the game's log and AlecaFrame's inventory file are on this PC (plan 62; Windows PowerShell 5.1).
#
# What it does: finds the game's log (EE.log, with Preprocess.log and Launcher.log beside it) and AlecaFrame's
# inventory file (lastData.dat) on setups other than the usual one, and tells the page where each was found, or why
# not. Each is looked for in this order:
#   1. the test override (PANTHEON_EELOG, PANTHEON_ALECA_FILE), as before;
#   2. the file the player chose in Settings (saved as eelogPath / alecaPath in Pantheon's own settings);
#   3. the known places (Get-PantheonGameFilePlaces): of those that hold the file, the one written last.
# With nothing found, the usual place is used, so a game or AlecaFrame started later is read from where it writes.
# The path in use is kept for the whole process (Set-PantheonGameFilesInUse), so the readers that run in their own
# runspaces (the EE.log reading) use the same one: Get-PantheonEeLogPath, Get-PantheonAlecaPath and
# Get-PantheonWarframeLogDir look there before the usual place.
# What it reads: only whether these files exist, their size and time, and whether they can be opened for reading
# (opened shared and closed again at once). Never their contents. Nothing is sent anywhere.
# What it refuses: a chosen file that is not named EE.log or lastData.dat, or that is not there.
# What the page sees: the path in use, with the start of a usual folder shortened (%LOCALAPPDATA%), or the path the
# player chose. Nothing else about the PC or its other Windows users.
# What it cannot find: a game or AlecaFrame run by another Windows user (each user has their own folder, which this
# Windows user may not read), a game in Wine or Proton on Linux, and a copy of the log made with the launcher's
# "Get Logs" button (a copy, not the live log). Choose file covers any of these Windows can open.
# Tests: PANTHEON_LOCALAPPDATA puts the known places under a made-up folder instead of %LOCALAPPDATA% (more folders after
# a ; stand for a redirected one);
# PANTHEON_PICK_FILE answers the Choose button with that path (or "cancel") instead of opening Windows' file window.

Set-StrictMode -Version 2.0

$script:GfKinds = @{
    eelog = @{ name = 'EE.log'; setting = 'eelogPath'; env = 'PANTHEON_EELOG' }
    aleca = @{ name = 'lastData.dat'; setting = 'alecaPath'; env = 'PANTHEON_ALECA_FILE' }
}
$script:GfStaleMs = @{ eelog = 30L * 86400000; aleca = 14L * 86400000 }
$script:GfLargeBytes = 400MB
$script:GfPick = @{ kind = ''; shell = $null; handle = $null; result = $null }

function Get-PantheonGameFilesRoot {
    # Where the known places are looked for: %LOCALAPPDATA% (Windows' own answer when the variable is missing), or
    # PANTHEON_LOCALAPPDATA in tests.
    if ($env:PANTHEON_LOCALAPPDATA) { return @($env:PANTHEON_LOCALAPPDATA -split ';')[0] }
    if ($env:LOCALAPPDATA) { return $env:LOCALAPPDATA }
    return [Environment]::GetFolderPath('LocalApplicationData')
}

function Get-PantheonGameFilePlaces {
    # The known places for one kind of file, most usual first: @{ path; label }. -Root: the local application data
    # folder to look under. Planning note 62 says where each comes from: the game writes its log to %LOCALAPPDATA%\Warframe
    # whatever the store (Steam, the game's own launcher, Epic) and the drive it is installed on (there is no Microsoft
    # Store copy for PC), and AlecaFrame keeps its file in %LOCALAPPDATA%\AlecaFrame, inside Overwolf or not. So the places
    # differ only where the variable and Windows' own answer for the folder differ (a changed or redirected profile).
    param([ValidateSet('eelog', 'aleca')][string]$Kind, [string]$Root = (Get-PantheonGameFilesRoot))
    $places = New-Object System.Collections.ArrayList
    $add = { param($p, $label) if ($p -and -not @($places | Where-Object { $_.path -eq $p }).Count) { [void]$places.Add([ordered]@{ path = $p; label = $label }) } }
    $roots = @($Root)
    # A redirected local application data folder: Windows' own answer, when it differs from the variable. In tests the
    # folders after the first in PANTHEON_LOCALAPPDATA (split by ;) stand for it.
    if ($env:PANTHEON_LOCALAPPDATA) { $roots += @(@($env:PANTHEON_LOCALAPPDATA -split ';') | Select-Object -Skip 1 | Where-Object { $_ }) }
    else { $known = [Environment]::GetFolderPath('LocalApplicationData'); if ($known -and $known -ne $Root) { $roots += $known } }
    foreach ($r in $roots) {
        $other = $(if ($r -ne $Root) { ' (Windows'' own local app data folder)' } else { '' })
        if ($Kind -eq 'eelog') { & $add (Join-Path $r 'Warframe\EE.log') ('the game''s usual place' + $other) }
        else { & $add (Join-Path $r 'AlecaFrame\lastData.dat') ('AlecaFrame''s usual place' + $other) }
    }
    return @($places)
}

function Get-PantheonGameFileShown {
    # A path as the page shows it: the start of the local application data folder or the user's folder written as
    # %LOCALAPPDATA% / %USERPROFILE%, so a found file does not show the Windows user's name.
    param([string]$Path, [string]$Root = (Get-PantheonGameFilesRoot))
    if (-not $Path) { return '' }
    foreach ($pair in @(@($Root, '%LOCALAPPDATA%'), @([Environment]::GetFolderPath('LocalApplicationData'), '%LOCALAPPDATA%'), @($env:USERPROFILE, '%USERPROFILE%'))) {
        $start = [string]$pair[0]
        if ($start -and $Path.Length -gt $start.Length -and $Path.StartsWith($start.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { return $pair[1] + $Path.Substring($start.TrimEnd('\').Length) }
    }
    return $Path
}

function Get-PantheonGameFileFacts {
    # Whether a file is there and readable: @{ exists; bytes; modifiedAt; readable }. Opens it shared and closes it.
    param([string]$Path)
    $facts = [ordered]@{ exists = $false; bytes = 0L; modifiedAt = 0L; readable = $false }
    if (-not $Path) { return $facts }
    try {
        $info = New-Object System.IO.FileInfo($Path)
        if (-not $info.Exists) { return $facts }
        $facts.exists = $true; $facts.bytes = [long]$info.Length
        $facts.modifiedAt = [long]([DateTimeOffset]$info.LastWriteTimeUtc).ToUnixTimeMilliseconds()
        try { $fs = New-Object System.IO.FileStream($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]'ReadWrite, Delete'); $fs.Dispose(); $facts.readable = $true } catch { }
    } catch { }
    return $facts
}

function Test-PantheonGameFileDrivePath {
    # (helper review H3, 2026-12-19) A path on one of this PC's drives (C:\...). A network path (\\server\share) or a
    # device path (\\?\, \\.\) is refused before anything looks at it: looking would send this Windows user's
    # sign-in (NTLM) to that server. The game's log and AlecaFrame's file are never on a network share.
    param([string]$Path)
    return ([string]$Path -match '^[A-Za-z]:[\\/]')
}

function Test-PantheonGameFileChoice {
    # A path the player gives for one kind: @{ ok; path; problem }. It must be there and carry the file's own name.
    param([ValidateSet('eelog', 'aleca')][string]$Kind, [string]$Path)
    $want = $script:GfKinds[$Kind].name
    $p = ([string]$Path).Trim().Trim('"')
    if (-not $p -or $p.Length -gt 400 -or $p.IndexOfAny([IO.Path]::GetInvalidPathChars()) -ge 0) { return @{ ok = $false; path = ''; problem = 'That is not a file path.' } }
    if (-not (Test-PantheonGameFileDrivePath $p)) { return @{ ok = $false; path = ''; problem = 'Choose a file on one of this PC''s drives (a path like C:\...), not a network folder.' } }
    try { $p = [IO.Path]::GetFullPath($p) } catch { return @{ ok = $false; path = ''; problem = 'That is not a file path.' } }
    if (-not (Test-PantheonGameFileDrivePath $p)) { return @{ ok = $false; path = ''; problem = 'Choose a file on one of this PC''s drives (a path like C:\...), not a network folder.' } }
    if (Test-Path -LiteralPath $p -PathType Container) { $p = Join-Path $p $want }
    if ([IO.Path]::GetFileName($p) -ne $want -and [IO.Path]::GetFileName($p).ToLowerInvariant() -ne $want.ToLowerInvariant()) { return @{ ok = $false; path = ''; problem = "Choose the file named $want." } }
    if (-not (Test-Path -LiteralPath $p -PathType Leaf)) { return @{ ok = $false; path = ''; problem = "There is no $want there." } }
    return @{ ok = $true; path = $p; problem = '' }
}

function Get-PantheonGameFileStatus {
    # Where one kind of file is read from, and in what state, for the page and for the readers.
    # -Chosen: the path the player chose ('' for none). Returns an ordered table:
    #   kind, file (its name), how (override | chosen | found | missing), path (in use), shown (as the page shows it),
    #   state (ok | missing | empty | locked | stale | large), bytes, modifiedAt, others (how many other known places
    #   hold one too), place (what the place in use is), chosenProblem (a chosen file no longer there), help.
    param([ValidateSet('eelog', 'aleca')][string]$Kind, [string]$Chosen = '', [long]$NowMs = 0, [string]$Root = (Get-PantheonGameFilesRoot))
    $now = $(if ($NowMs -gt 0) { $NowMs } else { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() })
    $k = $script:GfKinds[$Kind]
    $out = [ordered]@{ kind = $Kind; file = $k.name; how = 'missing'; path = ''; shown = ''; state = 'missing'; bytes = 0L; modifiedAt = 0L; others = 0; place = ''; chosenProblem = ''; help = '' }
    $override = [Environment]::GetEnvironmentVariable($k.env)
    $places = @(Get-PantheonGameFilePlaces -Kind $Kind -Root $Root)
    if ($override) {
        $out.how = 'override'; $out.path = $override; $out.place = 'set for this run (a test switch)'
    } else {
        if ($Chosen -and -not (Test-PantheonGameFileDrivePath $Chosen)) { $out.chosenProblem = 'The file you chose is not on one of this PC''s drives.'; $Chosen = '' }
        if ($Chosen) {
            if (Test-Path -LiteralPath $Chosen -PathType Leaf) { $out.how = 'chosen'; $out.path = $Chosen; $out.place = 'the file you chose' }
            else { $out.chosenProblem = 'The file you chose is no longer there.' }
        }
        $found = @()
        foreach ($pl in $places) { $f = Get-PantheonGameFileFacts -Path $pl.path; if ($f.exists) { $found += ,@($pl, $f) } }
        if ($out.how -ne 'chosen') {
            if ($found.Count) {
                $best = @($found | Sort-Object { $_[1].modifiedAt } -Descending)[0]
                $out.how = 'found'; $out.path = $best[0].path; $out.place = $best[0].label
            } else {
                $out.path = $places[0].path; $out.place = $places[0].label   # read from there once it is written
            }
        }
        $out.others = @($found | Where-Object { $_[0].path -ne $out.path }).Count
    }
    $facts = Get-PantheonGameFileFacts -Path $out.path
    $out.shown = $(if ($out.how -eq 'chosen') { $out.path } else { Get-PantheonGameFileShown -Path $out.path -Root $Root })
    $out.bytes = $facts.bytes; $out.modifiedAt = $facts.modifiedAt
    $days = $(if ($facts.modifiedAt) { [math]::Floor(($now - $facts.modifiedAt) / 86400000) } else { 0 })
    if (-not $facts.exists) { $out.state = 'missing'; if ($out.how -eq 'found') { $out.how = 'missing' } }
    elseif (-not $facts.readable) { $out.state = 'locked' }
    elseif ($facts.bytes -eq 0) { $out.state = 'empty' }
    elseif ($Kind -eq 'eelog' -and $facts.bytes -gt $script:GfLargeBytes) { $out.state = 'large' }
    elseif (($now - $facts.modifiedAt) -gt $script:GfStaleMs[$Kind]) { $out.state = 'stale' }
    else { $out.state = 'ok' }
    $out.help = Get-PantheonGameFileHelp -Kind $Kind -State $out.state -Days $days -Others $out.others -ChosenProblem $out.chosenProblem -How $out.how
    return $out
}

function Get-PantheonGameFileHelp {
    # What to do, in plain words, for a state.
    param([string]$Kind, [string]$State, [long]$Days = 0, [int]$Others = 0, [string]$ChosenProblem = '', [string]$How = 'found')
    $t = ''
    if ($Kind -eq 'eelog') {
        switch ($State) {
            'missing' { $t = 'Start Warframe once: the game writes its log when it starts. Pantheon must run as the same Windows user as the game. If your Windows folders were moved, use Choose file and pick EE.log.' }
            'empty'   { $t = 'The game has just started a new log. It fills in as you play.' }
            'locked'  { $t = 'Another program is holding the log so it cannot be read. Close log viewers or antivirus scans of it, then Look again.' }
            'stale'   { $t = "The game has not written this log for $Days days. If you play on another copy of the game, use Choose file and pick its EE.log." }
            'large'   { $t = 'This log is very large; reading it takes longer. It starts afresh the next time the game starts.' }
            default   { $t = '' }
        }
    } else {
        switch ($State) {
            'missing' { $t = 'Start AlecaFrame once and let it sync: log in to Warframe with AlecaFrame running, and it saves your inventory. Pantheon must run as the same Windows user as AlecaFrame. Without AlecaFrame, load an inventory file or use your public profile on the Muninn page.' }
            'empty'   { $t = 'AlecaFrame has not saved your inventory yet. Let it sync with the game once.' }
            'locked'  { $t = 'AlecaFrame is writing the file right now. Pantheon tries again when it changes.' }
            'stale'   { $t = "AlecaFrame last saved your inventory $Days days ago. Start AlecaFrame with the game to bring it up to date." }
            default   { $t = '' }
        }
    }
    if ($Others -gt 0) {
        $t = ($t + ' ' + $(if ($How -eq 'chosen') { 'There is another one where Pantheon looks by itself; it reads the one you chose. Use Let Pantheon find it to go back to that one.' }
                           else { 'There is another one on this PC as well; Pantheon reads the one written last. Use Choose file to pick another.' })).Trim()
    }
    if ($ChosenProblem) { $t = ($ChosenProblem + ' ' + $t).Trim() }
    return $t
}

function Set-PantheonGameFilesInUse {
    # Keeps the paths in use for the whole process (every runspace): the readers' path functions look here.
    param([string]$EeLog, [string]$Aleca)
    [AppDomain]::CurrentDomain.SetData('Pantheon.GameFile.eelog', $EeLog)
    [AppDomain]::CurrentDomain.SetData('Pantheon.GameFile.aleca', $Aleca)
}

function Get-PantheonGameFileInUse {
    param([ValidateSet('eelog', 'aleca')][string]$Kind)
    return [string][AppDomain]::CurrentDomain.GetData('Pantheon.GameFile.' + $Kind)
}

function Start-PantheonGameFilePick {
    # Opens Windows' own Open window for one kind, in its own thread so the helper keeps answering. The answer is
    # read with Get-PantheonGameFilePick. PANTHEON_PICK_FILE answers at once instead (tests).
    param([ValidateSet('eelog', 'aleca')][string]$Kind, [string]$StartIn = '')
    if ($script:GfPick.handle -and -not $script:GfPick.handle.IsCompleted) { return $false }
    Stop-PantheonGameFilePick
    $name = $script:GfKinds[$Kind].name
    $script:GfPick.kind = $Kind; $script:GfPick.result = $null
    if ($env:PANTHEON_PICK_FILE) {
        $script:GfPick.result = $(if ($env:PANTHEON_PICK_FILE -eq 'cancel') { '' } else { $env:PANTHEON_PICK_FILE })
        return $true
    }
    $shell = [PowerShell]::Create()
    $rs = [RunspaceFactory]::CreateRunspace(); $rs.ApartmentState = 'STA'; $rs.ThreadOptions = 'ReuseThread'; $rs.Open()
    $shell.Runspace = $rs
    [void]$shell.AddScript({
        param($Name, $StartIn)
        Add-Type -AssemblyName System.Windows.Forms
        $owner = New-Object System.Windows.Forms.Form
        $owner.TopMost = $true; $owner.ShowInTaskbar = $false; $owner.StartPosition = 'CenterScreen'; $owner.Size = New-Object System.Drawing.Size(1, 1); $owner.Opacity = 0
        $owner.Show(); $owner.Activate()
        $dlg = New-Object System.Windows.Forms.OpenFileDialog
        $dlg.Title = "Pantheon: choose $Name"; $dlg.Filter = "$Name|$Name|All files|*.*"; $dlg.CheckFileExists = $true; $dlg.Multiselect = $false
        if ($StartIn -and (Test-Path -LiteralPath $StartIn -PathType Container)) { $dlg.InitialDirectory = $StartIn }
        try { if ($dlg.ShowDialog($owner) -eq 'OK') { $dlg.FileName } else { '' } } finally { $dlg.Dispose(); $owner.Close(); $owner.Dispose() }
    }).AddArgument($name).AddArgument($StartIn)
    $script:GfPick.shell = $shell
    $script:GfPick.handle = $shell.BeginInvoke()
    return $true
}

function Get-PantheonGameFilePick {
    # The Choose window's answer: @{ kind; open (still showing); done; path ('' when cancelled) }.
    $p = $script:GfPick
    if ($p.handle -and $p.handle.IsCompleted -and $null -eq $p.result) {
        try { $p.result = [string](@($p.shell.EndInvoke($p.handle)) | Select-Object -Last 1) } catch { $p.result = '' }
        Stop-PantheonGameFilePick -KeepResult
    }
    return [ordered]@{ kind = $p.kind; open = [bool]($p.handle -and -not $p.handle.IsCompleted); done = ($null -ne $p.result); path = [string]$p.result }
}

function Clear-PantheonGameFilePick {
    # Forgets an answer once it is used.
    $script:GfPick.result = $null; $script:GfPick.kind = ''
}

function Stop-PantheonGameFilePick {
    param([switch]$KeepResult)
    $p = $script:GfPick
    if ($p.shell) { try { if ($p.shell.Runspace) { $p.shell.Runspace.Dispose() } } catch { }; try { $p.shell.Dispose() } catch { } }
    $p.shell = $null; $p.handle = $null
    if (-not $KeepResult) { $p.result = $null }
}

Export-ModuleMember -Function Test-PantheonGameFileDrivePath, Get-PantheonGameFilesRoot, Get-PantheonGameFilePlaces, Get-PantheonGameFileShown, Get-PantheonGameFileFacts, Test-PantheonGameFileChoice,
    Get-PantheonGameFileStatus, Get-PantheonGameFileHelp, Set-PantheonGameFilesInUse, Get-PantheonGameFileInUse, Start-PantheonGameFilePick, Get-PantheonGameFilePick,
    Clear-PantheonGameFilePick, Stop-PantheonGameFilePick
