# Pantheon file place (2026-12-25). Windows PowerShell 5.1.
#
# What it is for: a finished file (.tmp or .part) put in another's place without the file ever being missing. Move-Item
# -Force deletes the old file first; when the new one is held open just then (a virus scan, say) its move fails, the file
# is gone, only the .tmp is left and nothing tells of it: types.json of the log watcher was lost so on 2026-12-25.
# What it reads, writes and sends: only the files it is given; nothing is sent.
# Pantheon.Account.psm1 (Move-PantheonFileIntoPlace) and the modules with a ...OneStep of their own do the same.

Set-StrictMode -Version 2.0
Add-Type -AssemblyName Microsoft.VisualBasic   # its FileSystem.MoveFile is Windows' replacing move

function Move-PantheonFileOver {
    # -From put in -To's place in one step (MoveFileEx with replace-existing), also when there is no file yet. With -Prev,
    # the file it replaces is copied there first. Refused while another program has a file open (5, 32), it is tried again,
    # 10 times about 50 ms apart; then it throws, and the old file is still there.
    param([string]$From, [string]$To, [string]$Prev = '')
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

Export-ModuleMember -Function Move-PantheonFileOver
