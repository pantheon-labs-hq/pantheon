# Pantheon file place (2026-12-25). Windows PowerShell 5.1.
#
# What it is for: a finished file (.tmp or .part) put in another's place without the file ever being missing. Move-Item
# -Force deletes the old file first; when the new one is held open just then (a virus scan, say) its move fails, the file
# is gone, only the .tmp is left and nothing tells of it: types.json of the log watcher was lost so on 2026-12-25.
# (2026-12-27) And the player's own small lists (goals, saved views, Kairos's checklist, alerts, friends' files): read, changed and
# saved whole. Read-PantheonOwnFile and Save-PantheonOwnFile see to it that a save is never made from an older copy.
# Also (2026-12-27): why a file could not be saved, for the player's eyes (Get-PantheonSaveTrouble).
# What it reads, writes and sends: only the files it is given (and, to see whether a folder can be written to, one small
# file that is deleted at once); nothing is sent.
# Pantheon.Account.psm1 (Move-PantheonFileIntoPlace) and the modules with a ...OneStep of their own do the same.

Set-StrictMode -Version 2.0
Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move

function Move-PantheonFileOver {
    # -From put in -To's place in one step (MoveFileEx with replace-existing), also when there is no file yet. With -Prev,
    # the file it replaces is copied there first. Refused while another program has a file open (5, 32), it is tried again,
    # 10 times about 50 ms apart; then it throws, and the old file is still there.
    # (2026-12-27) -Prev is given for the player's own files. Their new text is put on the disk itself before the old one
    # is given up: after a power cut a file Windows still held in memory can be there with its full size and nothing in it.
    param([string]$From, [string]$To, [string]$Prev = '')
    if ($Prev) { Write-PantheonFileThrough -Path $From }
    # A write-protected file (a backup put back can set that on every file) is replaced too, as Move-Item -Force did.
    foreach ($ro in $To, $Prev) { try { if ($ro -and [System.IO.File]::Exists($ro) -and ([System.IO.File]::GetAttributes($ro) -band [System.IO.FileAttributes]::ReadOnly)) { [System.IO.File]::SetAttributes($ro, ([System.IO.File]::GetAttributes($ro) -band (-bnot [System.IO.FileAttributes]::ReadOnly))) } } catch { } }
    for ($i = 1; ; $i++) {
        try {
            if ($Prev -and [System.IO.File]::Exists($To)) { [System.IO.File]::Copy($To, $Prev, $true) }
            [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($From, $To, $true); return
        }
        catch {
            # (one catch clause, the kind asked inside: see the code rule in Test-Pantheon.ps1)
            $ex = $_.Exception.GetBaseException()
            if ($i -ge 10 -or -not ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException])) { throw }
            Start-Sleep -Milliseconds (Get-Random -Minimum 10 -Maximum 91)   # uneven, as in Write-PantheonJsonFile (Pantheon.Account.psm1)
        }
    }
}

# ---- (2026-12-27) A list of the player's, read and saved whole ----
# Such a list was read with one try: while another program had it open (a backup, a virus scan), its .prev was taken for it,
# and the save after, which waits up to half a second, wrote that older list over the newer one. With both copies damaged the
# next save wrote a list of one over them. Now a held file is waited for, then marked, and a save of a marked one is refused;
# damaged copies are kept aside (<name>.unreadable-<ms>) before a fresh list is written.
$script:OwnFileTries = 6
$script:OwnFileState = @{}   # path -> 'held' or 'damaged', as its last reading found it (neither: not in here)
$script:OwnFileHeldText = 'PantheonFileHeld: This could not be saved just now: another program has the file open. Nothing was changed; try again in a moment.'

function Read-PantheonOwnFile {
    # The file as an object, else its .prev, else $null. -Needs: a field the object must have to be taken for the list.
    # -List: the file is a JSON list, given as an object whose `items` are its entries.
    param([string]$Path, [string]$Needs = '', [switch]$List)
    [void]$script:OwnFileState.Remove($Path)
    $found = $false; $held = $false
    foreach ($candidate in @($Path, ($Path + '.prev'))) {
        $text = $null
        for ($i = 1; $i -le $script:OwnFileTries; $i++) {
            if (-not [System.IO.File]::Exists($candidate)) { break }
            $found = $true
            try { $text = [System.IO.File]::ReadAllText($candidate, (New-Object System.Text.UTF8Encoding($false))); break }
            catch { if ($i -lt $script:OwnFileTries) { Start-Sleep -Milliseconds (Get-Random -Minimum 10 -Maximum 91) } else { $held = $true; if ($candidate -eq $Path) { $script:OwnFileState[$Path] = 'held' } } }
        }
        if (-not $text) { continue }
        $data = $null
        try { $data = $text | ConvertFrom-Json } catch { }
        if ($List) { if ($text.TrimStart().StartsWith('[') -and ($null -ne $data -or $text.Trim() -match '^\[\s*\]$')) { return [pscustomobject]@{ items = @(@($data) | Where-Object { $_ }) } }; continue }
        if ($data -is [System.Management.Automation.PSCustomObject] -and (-not $Needs -or $data.PSObject.Properties[$Needs])) { return $data }
    }
    if ($held) { $script:OwnFileState[$Path] = 'held' } elseif ($found) { $script:OwnFileState[$Path] = 'damaged' }
    return $null
}

function Test-PantheonOwnFileHeld { param([string]$Path) return ($script:OwnFileState[$Path] -eq 'held') }

function Assert-PantheonOwnFileRead {
    # For a reader whose answer is saved whole later: stops when the last reading could not open the file (it gave an older copy or nothing).
    param([string]$Path)
    if ($script:OwnFileState[$Path] -eq 'held') { throw 'PantheonFileHeld: This could not be read just now: another program has the file open. Try again in a moment.' }
}

function Limit-PantheonAsideFiles {
    # Of a file's damaged copies kept aside (<name>.unreadable-<ms>), the newest four stay: two times it was damaged, with its
    # copy from before. Older ones go; they are the only files deleted here.
    param([string]$Path, [int]$Keep = 4)
    try {
        $name = [System.IO.Path]::GetFileName($Path)
        $aside = @([System.IO.Directory]::GetFiles([System.IO.Path]::GetDirectoryName($Path), $name + '.unreadable-*') | Where-Object { $_ -match '\.unreadable-\d{1,15}$' } | Sort-Object { [long]($_ -replace '^.*-') } -Descending)
        foreach ($old in @($aside | Select-Object -Skip $Keep)) { [System.IO.File]::Delete($old) }
    } catch { Write-Verbose "Damaged copies of $([System.IO.Path]::GetFileName($Path)): the older ones stay for now ($($_.Exception.Message))" }
}

function Move-PantheonDamagedAside {
    # Before a save of a file that must be a JSON object: of the file and its .prev, each that isn't one is kept as
    # <name>.unreadable-<ms>, so it is neither written over nor made the .prev of the new one. A good copy stays in place.
    # -Good: a check of its own (text -> true or false). Else the first and last sign decide: a power cut leaves a file empty
    # or full of zeros. A file that can't be opened now is left to the save itself.
    param([string]$Path, [scriptblock]$Good = { param($T) $t = $T.Trim(); $t.StartsWith('{') -and $t.EndsWith('}') })
    $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $moved = $false
    foreach ($f in $Path, ($Path + '.prev')) {
        if (-not [System.IO.File]::Exists($f)) { continue }
        $text = $null; try { $text = [System.IO.File]::ReadAllText($f) } catch { continue }
        if (& $Good $text) { continue }
        try { [System.IO.File]::Move($f, "$Path.unreadable-$at"); $at++; $moved = $true } catch { throw $script:OwnFileHeldText }
    }
    if ($moved) { Limit-PantheonAsideFiles -Path $Path }
}

function Save-PantheonOwnFile {
    # Writes the whole list, the file it replaces kept as .prev. Refused, with nothing written, when its last reading could not
    # open it (the list to save was then made from an older copy), or while it is held open now.
    param([string]$Path, [string]$Json)
    if ($script:OwnFileState[$Path] -eq 'held') { throw $script:OwnFileHeldText }
    if ($script:OwnFileState[$Path] -eq 'damaged') {
        $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        foreach ($f in $Path, ($Path + '.prev')) { if ([System.IO.File]::Exists($f)) { try { [System.IO.File]::Move($f, "$Path.unreadable-$at") } catch { throw $script:OwnFileHeldText }; $at++ } }
        Limit-PantheonAsideFiles -Path $Path
        [void]$script:OwnFileState.Remove($Path)
    }
    $tmp = $Path + '.tmp'
    [System.IO.File]::WriteAllText($tmp, $Json, (New-Object System.Text.UTF8Encoding($false)))
    try { Move-PantheonFileOver -From $tmp -To $Path -Prev ($Path + '.prev') }
    catch {
        try { [System.IO.File]::Delete($tmp) } catch { }
        if ((Get-PantheonSaveErrorKind -Err $_) -in 'full', 'protected') { throw }   # told as what it is (Get-PantheonSaveTrouble)
        $ex = $_.Exception.GetBaseException()
        if ($ex -is [System.IO.IOException] -or $ex -is [System.UnauthorizedAccessException]) { throw $script:OwnFileHeldText }
        throw
    }
}

function Write-PantheonFileThrough {
    # A written file put on the disk itself, not left in Windows' memory for later. Never throws: without it the file is
    # as safe as before.
    param([string]$Path)
    try {
        $f = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Write, [System.IO.FileShare]::ReadWrite)
        try { $f.Flush($true) } finally { $f.Dispose() }
    } catch { Write-Verbose 'the file could not be put through to the disk' }
}

function Get-PantheonFolderTrouble {
    # Whether a small file can be written in -Folder: '' when it can, else 'full', 'protected' or 'denied'. The file is deleted at once. A folder that is not there yet is not judged.
    param([string]$Folder)
    if (-not $Folder -or -not [System.IO.Directory]::Exists($Folder)) { return '' }
    $probe = Join-Path $Folder ('write-check.' + [Guid]::NewGuid().ToString('N').Substring(0, 12) + '.part')
    try { [System.IO.File]::WriteAllBytes($probe, (New-Object byte[] 65536)); return '' }
    catch { $kind = Get-PantheonSaveErrorKind -Err $_; if ($kind) { return $kind }; return 'denied' }
    finally { try { [System.IO.File]::Delete($probe) } catch { Write-Verbose 'the check file is not there' } }
}

function Get-PantheonSaveErrorKind {
    # 'full' (the disk, or the space this user may take), 'protected' (a write-protected disk) or 'denied' for the error
    # of a write; '' for anything else, a file held by another program included.
    param($Err)
    $ex = $(if ($Err -is [System.Management.Automation.ErrorRecord]) { $Err.Exception } else { $Err })
    if ($ex -isnot [Exception]) { return '' }
    $ex = $ex.GetBaseException()
    if ($ex -is [System.UnauthorizedAccessException]) { return 'denied' }
    if ($ex -isnot [System.IO.IOException]) { return '' }
    # Windows' codes 112, 39, 1295 and 19 (in an HResult 0x8007....); 28 and 30 are what Linux, where the cloud tests run, says
    if ($ex.HResult -in -2147024784, -2147024857, -2147023601, 28) { return 'full' }
    if ($ex.HResult -in -2147024877, 30) { return 'protected' }
    return ''
}

function Get-PantheonSaveTrouble {
    # Why nothing can be saved now, in words for the player: @{ kind; text }, or $null when saving works (or the error is of
    # another sort). -Err: a failed save's error; without it -Folders alone are tried. "Denied" counts only when a folder
    # itself refuses: one file refused for a moment is a file another program has open.
    param($Err = $null, [string[]]$Folders = @())
    $kind = $(if ($null -ne $Err) { Get-PantheonSaveErrorKind -Err $Err } else { '?' })
    if (-not $kind) { return $null }
    if ($kind -in 'denied', '?') {
        $kind = ''
        foreach ($f in $Folders) { $kind = Get-PantheonFolderTrouble -Folder $f; if ($kind) { break } }
        if (-not $kind) { return $null }
    }
    $text = $(switch ($kind) {
        'full' { 'Your disk is full, so Pantheon can''t save anything. What was saved before is safe. Free some space, then make your last change again.' }
        'protected' { 'The disk Pantheon keeps its files on is write-protected, so nothing can be saved. What was saved before is safe.' }
        default { 'Windows doesn''t let Pantheon write in its own folder, so nothing can be saved. What was saved before is safe. Antivirus software or Windows'' ransomware protection can block it: allow Pantheon there.' }
    })
    return @{ kind = $kind; text = $text }
}

Export-ModuleMember -Function Move-PantheonFileOver, Read-PantheonOwnFile, Save-PantheonOwnFile, Test-PantheonOwnFileHeld, Assert-PantheonOwnFileRead, Limit-PantheonAsideFiles, Move-PantheonDamagedAside, Write-PantheonFileThrough, Get-PantheonSaveErrorKind, Get-PantheonSaveTrouble
