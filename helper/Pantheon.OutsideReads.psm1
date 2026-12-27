# Pantheon: what the page asks for that may need the internet, read beside the helper's own thread (2026-12-26).
# Windows PowerShell 5.1.
#
# What it is for: the helper answers the page, looks at the game and feeds the overlay from one thread. These answers
# were worked out on it, the outside request included, and everything else stood still meanwhile (seen on the owner's PC:
# 3.3 s for the shops' stock report, whose four requests to the wiki are kept a second apart; a source that does not
# answer took 10 to 20 s):
#   the shops' stock report (Pantheon.Wiki), a picture not kept yet (Pantheon.Pictures, Pantheon.Wiki), a price from
#   warframe.market (Pantheon.Market) and the arbitration and incursion schedules (Pantheon.Schedules).
# Now the question waits here with its connection (-Context), one thread of its own works the questions out one after the
# other, and the helper's loop sends each answer when it is ready. The page sees no difference: its request takes as long
# as before, and nothing else waits for it.
# The modules' own rules hold as before (how often a source is asked, the pause after a failure), as they all run in the
# one runspace here, one at a time. It is kept between the questions, because it holds those pauses, and let go after ten
# minutes without one (an hour when something could not be had).
# What it sends: nothing of its own. What it refuses: a kind of question it does not know.

Set-StrictMode -Version 2.0

$script:OutsideModules = @('Pantheon.Pictures.psm1', 'Pantheon.Wiki.psm1', 'Pantheon.Market.psm1', 'Pantheon.Schedules.psm1')
$script:OutsideKeepMs = 600000L          # the runspace, unused
$script:OutsideKeepFailedMs = 3600000L   # the same after something could not be had
$script:OutsideMostMs = 90000L           # a question older than this is answered with nothing (the page has given up)

function New-PantheonOutsideReads {
    # -PictureList: the table of DE's image list the helper's own copy of Pantheon.Pictures holds, so it is held once.
    param($PictureList = $null)
    return [pscustomobject]@{
        Quick = (New-Object 'System.Collections.Concurrent.ConcurrentQueue[object]')   # taken first
        Slow = (New-Object 'System.Collections.Concurrent.ConcurrentQueue[object]')    # the wiki's pictures: 2 s each
        Ready = (New-Object System.Threading.AutoResetEvent($false))                    # set whenever an answer is ready
        Waiting = (New-Object System.Collections.ArrayList); PictureList = $PictureList
        Runspace = $null; Shell = $null; Handle = $null; UsedAt = 0L; Failed = $false
    }
}

function Add-PantheonOutsideRead {
    # -Kind: 'picture', 'icon', 'wikipicture', 'stock', 'price' or 'schedules'. -Ask: what that one needs (a hashtable).
    # -Context: handed back with the answer, not looked at here.
    param($Reads, [string]$Kind, [hashtable]$Ask, $Context, [long]$NowMs)
    $task = [hashtable]::Synchronized(@{ kind = $Kind; ask = $Ask; done = $false; result = $null; problem = '' })
    [void]$Reads.Waiting.Add([pscustomobject]@{ Task = $task; Context = $Context; At = $NowMs })
    if ($Kind -eq 'wikipicture') { $Reads.Slow.Enqueue($task) } else { $Reads.Quick.Enqueue($task) }
    Start-PantheonOutsideReads -Reads $Reads -NowMs $NowMs
}

function Start-PantheonOutsideReads {
    # The thread that works the questions out, when there are some and it is not at it already.
    param($Reads, [long]$NowMs)
    if ($Reads.Handle) {
        if (-not $Reads.Handle.IsCompleted) { return }
        try { $Reads.Shell.Dispose() } catch { Write-Host "Outside reads: the ended work could not be let go ($($_.Exception.Message))." }
        $Reads.Shell = $null; $Reads.Handle = $null
    }
    if ($Reads.Quick.IsEmpty -and $Reads.Slow.IsEmpty) { return }
    $rs = $Reads.Runspace
    if ($rs -and $rs.RunspaceStateInfo.State -ne [System.Management.Automation.Runspaces.RunspaceState]::Opened) { $rs.Dispose(); $rs = $null }
    if (-not $rs) {
        $rs = [runspacefactory]::CreateRunspace()
        $rs.ThreadOptions = [System.Management.Automation.Runspaces.PSThreadOptions]::ReuseThread
        $rs.Open(); $Reads.Runspace = $rs; $Reads.Failed = $false
    }
    $Reads.UsedAt = $NowMs
    $shell = [powershell]::Create(); $shell.Runspace = $rs
    [void]$shell.AddScript({
        param($Dir, $Modules, $Quick, $Slow, $Ready, $PictureList)
        $ProgressPreference = 'SilentlyContinue'
        $loadProblem = ''
        try {
            [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal
            if (-not (Get-Command 'Get-PantheonSchedules' -ErrorAction SilentlyContinue)) {
                foreach ($m in $Modules) { Import-Module (Join-Path $Dir $m) -DisableNameChecking }
                if ($PictureList) { Set-PantheonPictureListTable -Table $PictureList }
            }
        } catch { $loadProblem = $_.Exception.Message }
        $task = $null
        while ($Quick.TryDequeue([ref]$task) -or $Slow.TryDequeue([ref]$task)) {
            try {
                if ($loadProblem) { throw $loadProblem }
                $a = $task.ask; $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
                $task.result = $(switch ($task.kind) {
                    'picture' { Get-PantheonPicture -Settings $a.settings -Id $a.id -Build $a.build }
                    'icon' { Get-PantheonWikiIcon -Settings $a.settings -File $a.file }
                    'wikipicture' { Get-PantheonWikiPicture -Settings $a.settings -File $a.file }
                    'stock' {
                        $s = Get-PantheonWikiStock -Settings $a.settings -NowMs $now -NoFetch:$a.noFetch
                        $s['valence'] = Get-PantheonWikiValence -Settings $a.settings -NowMs $now -NoFetch:$a.noFetch
                        $s
                    }
                    'price' { Get-PantheonMarketPrice -Settings $a.settings -Name $a.name -NowMs $now -Setting $a.setting -Build $a.build }
                    'schedules' { Get-PantheonSchedules -Settings $a.settings -NowMs $now }
                    default { throw "An unknown kind of question: $($task.kind)" }
                })
            } catch { $task.problem = [string]$_.Exception.Message }
            $task.done = $true; $task = $null
            [void]$Ready.Set()
        }
    }).AddArgument($PSScriptRoot).AddArgument($script:OutsideModules).AddArgument($Reads.Quick).AddArgument($Reads.Slow).AddArgument($Reads.Ready).AddArgument($Reads.PictureList)
    $Reads.Shell = $shell; $Reads.Handle = $shell.BeginInvoke()
}

function Receive-PantheonOutsideReads {
    # The questions answered since the last call: @{ kind; result; problem; context } each. Starts the thread again for a
    # question that came just as it ended, and lets the runspace go once it has not been needed for a while.
    param($Reads, [long]$NowMs)
    $out = @()
    foreach ($w in @($Reads.Waiting)) {
        $t = $w.Task; $late = ($NowMs - $w.At) -gt $script:OutsideMostMs
        if (-not $t.done -and -not $late) { continue }
        [void]$Reads.Waiting.Remove($w)
        $result = $null; $problem = 'It took too long'
        if ($t.done) { $result = $t.result; $problem = [string]$t.problem }
        if ($problem -or $null -eq $result -or ($result -is [System.Collections.IDictionary] -and $result.Contains('problem') -and $result['problem'])) { $Reads.Failed = $true }
        $out += @{ kind = $t.kind; result = $result; problem = $problem; context = $w.Context }
    }
    Start-PantheonOutsideReads -Reads $Reads -NowMs $NowMs
    if (-not $Reads.Handle -and $Reads.Runspace -and ($NowMs - $Reads.UsedAt) -gt $(if ($Reads.Failed) { $script:OutsideKeepFailedMs } else { $script:OutsideKeepMs })) {
        try { $Reads.Runspace.Dispose() } catch { Write-Host "Outside reads: the runspace could not be let go ($($_.Exception.Message))." }
        $Reads.Runspace = $null
    }
    return , $out
}

function Stop-PantheonOutsideReads {
    # At the helper's stop. A request still running is told to end, without waiting for it.
    param($Reads)
    if ($Reads.Handle -and -not $Reads.Handle.IsCompleted) { [void]$Reads.Shell.BeginStop($null, $null) }
    else {
        if ($Reads.Shell) { $Reads.Shell.Dispose() }
        if ($Reads.Runspace) { $Reads.Runspace.Dispose() }
    }
    $Reads.Waiting.Clear(); $Reads.Shell = $null; $Reads.Handle = $null; $Reads.Runspace = $null
}

Export-ModuleMember -Function New-PantheonOutsideReads, Add-PantheonOutsideRead, Receive-PantheonOutsideReads, Stop-PantheonOutsideReads
