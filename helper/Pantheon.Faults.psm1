Set-StrictMode -Version Latest

# (2026-12-26, the owner said yes to noticing "silent failures") For a step that may fail without stopping anything, in a
# module that has no way to tell: until then such a step had an empty catch, and nobody ever learnt of it. It hands the
# error over here instead; the helper's loop takes what came every pass and keeps it with the failed steps
# (Receive-PantheonFaults, Update-PantheonProblemWatch; problems\problems.jsonl).
# The list is one for the whole process (a value of the AppDomain), as the helper's background work runs in runspaces of
# its own. Only the helper makes it (Start-PantheonFaults): anywhere else, a test or a tool, a fault is let go as before.
# Holds 200 at most between two passes. Text and places in the code only, never the error itself (it would hold its data).
# An empty catch stays right where nothing was lost: letting go of something already gone, or a file deleted twice.

$script:FaultsKey = 'Pantheon.Faults'

function Start-PantheonFaults { [AppDomain]::CurrentDomain.SetData($script:FaultsKey, (New-Object 'System.Collections.Concurrent.ConcurrentQueue[object]')) }

function Get-PantheonProblemAbout {
    # What an error record says of itself beyond its message: @{ type; where; stack }, file names without their folders.
    # $null for a plain text.
    param($Err)
    if ($Err -isnot [System.Management.Automation.ErrorRecord]) { return $null }
    $x = $Err.Exception; while ($x.InnerException) { $x = $x.InnerException }
    $frames = @([regex]::Matches([string]$Err.ScriptStackTrace, '(?m)^at (.+?), (?:.*[\\/])?([^\\/\r\n]+): line (\d+)') | Select-Object -First 6 | ForEach-Object { $_.Groups[1].Value + ' ' + $_.Groups[2].Value + ':' + $_.Groups[3].Value })
    return @{ type = $x.GetType().FullName; where = $(if ($frames.Count) { ($frames[0] -split ' ')[-1] } else { '' }); stack = ($frames -join ' < ') }
}

function Add-PantheonFault {
    # -Step: what could not be done, in a few fixed words. -Err: the caught error ($_). Never throws.
    param([string]$Step, $Err)
    try {
        $q = [AppDomain]::CurrentDomain.GetData($script:FaultsKey)
        if ($null -eq $q -or $q.Count -ge 200) { return }
        $q.Enqueue(@{ step = $Step; problem = $(if ($Err -is [System.Management.Automation.ErrorRecord]) { [string]$Err.Exception.Message } else { [string]$Err }); about = (Get-PantheonProblemAbout -Err $Err) })
    } catch { Write-Verbose 'a fault could not be handed over' }
}

function Receive-PantheonFaults {
    # What came since the last call, oldest first: @{ step; problem; about }.
    $q = [AppDomain]::CurrentDomain.GetData($script:FaultsKey)
    if ($null -eq $q -or $q.IsEmpty) { return }
    $one = $null
    for ($i = 0; $i -lt 200 -and $q.TryDequeue([ref]$one); $i++) { $one }
}

Export-ModuleMember -Function Start-PantheonFaults, Get-PantheonProblemAbout, Add-PantheonFault, Receive-PantheonFaults
