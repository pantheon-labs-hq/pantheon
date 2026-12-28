# Pantheon: the consoles of a Fornax Spy vault marked in the code's order (2026-12-27; Windows PowerShell 5.1). The owner: "The
# screen should highlight the console that should be pressed based on the order of the vault code."
#
# What it does: once the vault's code is known (Pantheon.Helper.psm1, Update-PantheonJoker), a thread of its own takes the Warframe
# window's own picture (PrintWindow, never the screen), finds the consoles' signs by their symbol and the small signs over the
# pillar that show what has been pressed (PantheonVault.cs), and gives the overlay the marks to draw (Box.VaultMarks): the
# next console in gold, the later ones in white. While no sign is seen it looks about once a second, else five times a second
# (eight while the picture moves), and then mostly only where the consoles must be now (VaultFinder).
#   - It marks nothing it is not sure of, and nothing after a symbol of the code that is not known.
#   - A press can also be heard (Add-PantheonVaultPress): it moves the marks on when the picture missed it, and one press seen and
#     heard counts once (VaultSteps.Hear).
#   - It stops when the vault is done, after an alarm (what was pressed is not known then), when the mission ends, when screen reading or
#     the overlay is switched off, or with Pantheon.
# What it keeps: nothing; each picture is let go once looked at. What it sends: nothing. What it refuses: any key, click or
# memory read of the game: you press the consoles.
# Tests: tools\Test-VaultCode.ps1 (made-up vaults). Found right in the one full picture of a vault there is; not proven in play.

Set-StrictMode -Version 2.0

$script:VaultScript = {
    param($Box)
    try {
        [System.Threading.Thread]::CurrentThread.Priority = [System.Threading.ThreadPriority]::BelowNormal
        [Pantheon.Vision]::SetCaller('vault')
        $code = [int[]]@($Box.Code); $steps = New-Object Pantheon.VaultSteps (, $code); $finder = New-Object Pantheon.VaultFinder (, $code)
        $wait = 0; $ms = 0; $wasWhole = $false; $seenAt = [long]0; $fails = 0; $goldOff = [long]0; $hadGold = $false; $sampleAt = [long]0; $Box.Ready = $true
        while (-not $Box.Stop) {
            for ($slept = 0; $slept -lt $wait -and -not $Box.Stop -and -not $Box.Heard.Count; $slept += 100) { Start-Sleep -Milliseconds ([math]::Min(100, $wait - $slept)) }
            if ($Box.Stop) { break }
            $t0 = [Environment]::TickCount; $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $marks = @(); $w = 0; $h = 0
            try {
                $win = $(if ([Pantheon.Vision]::GameInFront()) { [Pantheon.Vision]::WarframeWindow() } else { [IntPtr]::Zero })   # a frame in the middle of another program's window helps nobody
                $bmp = $(if ($win -ne [IntPtr]::Zero) { [Pantheon.Vision]::CaptureWindow($win) } else { $null })
                if ($bmp) {
                    $w = $bmp.Width; $h = $bmp.Height
                    $copy = $null
                    try {
                        $signs = $finder.Find($bmp)
                        # A development build keeps a few pictures of vaults to learn from (Box.Samples, how many at most):
                        # this thread hands over a copy, the helper saves and frees it.
                        if ($Box.Samples -gt 0 -and -not $Box.Sample -and $at -ge $sampleAt) { $Box.Samples--; $copy = $bmp.Clone((New-Object System.Drawing.Rectangle 0, 0, $w, $h), $bmp.PixelFormat); $sampleAt = $at + 5000 }
                    } finally { $bmp.Dispose() }
                    # Consoles again after 15 s without any may be the next vault's, with the very same code (a client's log names
                    # no vault): what was pressed is read anew from the signs over the pillar, before anything is marked.
                    if ($steps.Pressed -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $seenAt -gt $Box.ForgetMs) { $steps = New-Object Pantheon.VaultSteps (, $code) }
                    # (a sound with no console in view in the 10 s before it is another vault's, or none)
                    while ($Box.Heard.Count) { $t = [long]$Box.Heard.Dequeue(); if ($t - $seenAt -lt 10000) { $was = $steps.HeardOnly; $steps.Hear($t); $Box.HeardAll++; $Box.HeardOnly += $steps.HeardOnly - $was } }
                    if ($copy) {
                        $told = @($signs | Where-Object { $_.Place -eq 0 -and ($_.Left -or [Pantheon.VaultSteps]::Sure($_)) } | Sort-Object X | ForEach-Object { $_.Number }) -join ''
                        $Box.Sample = @{ img = $copy; told = $told }
                    }
                    $was = $steps.Shown; $marks = @($steps.Update($signs, $at, $finder.MoveX, $finder.MoveY)); $Box.Pressed = $steps.Pressed
                    if ($steps.Shown -gt $was) { $Box.Shown += " $($steps.Shown) at $([DateTime]::UtcNow.ToString('HH:mm:ss.f', [cultureinfo]::InvariantCulture))" }
                    if ($steps.Seen) { $seenAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
                    $ms = [Environment]::TickCount - $t0; $Box.Looks++; if ($finder.Whole) { $Box.Whole++ }; $Box.LookMs += $ms; $Box.LongestMs = [math]::Max($Box.LongestMs, $ms); if ($marks.Count) { $Box.Marked++ }
                    # How often the gold frame went out and came back within 1.5 s: what a player sees as flicker.
                    $gold = [bool]@($marks | Where-Object { $_.Next }).Count
                    if ($gold) { if ($goldOff -and $at - $goldOff -lt 1500) { $Box.Flickers++ }; $goldOff = [long]0 } elseif ($hadGold) { $goldOff = $at }
                    $hadGold = $gold
                }
                $fails = 0
            } catch { $fails++; $Box.Error = $_.Exception.Message; if ($fails -ge 5) { break } }
            $o = $Box.Overlay
            if ($o -and -not $Box.Stop) { $o['VaultMarks'] = @{ w = $w; h = $h; list = $marks }; $o['VaultMarksAt'] = [DateTime]::UtcNow }
            # A whole look takes a while, and its marks are late by then: the next look follows at once. Whole looks one after another
            # (nothing to follow) are dear: they pause longer, so they never take more than about a third of a core.
            $wait = $(if ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - $seenAt -ge 3000) { 900 }
                elseif ($finder.Whole) { if ($wasWhole) { [math]::Max(150, [math]::Min(500, 2 * $ms)) } else { 0 } }
                elseif ([math]::Abs($finder.MoveX) + [math]::Abs($finder.MoveY) -gt $h / 90) { 70 } else { 150 })
            $wasWhole = $finder.Whole
        }
    } catch { $Box.Error = $_.Exception.Message }
    finally { if ($Box.Overlay) { $Box.Overlay['VaultMarks'] = $null }; $Box.Ended = $true }
}

function Start-PantheonVaultMarks {
    # Starts the thread (PantheonVision.cs and PantheonVault.cs loaded first). Code: the three symbols' numbers, 0 for one not
    # known; Overlay: the overlay's box. Returns @{ Box; Shell; Runspace; Handle }.
    # Samples: how many pictures of the vault to hand over, one every 5 s at most (Box.Sample, @{ img; told }; the caller frees it and sets it to $null).
    param([int[]]$Code, $Overlay, [int]$Samples = 0)
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Stop = $false; Error = ''; Code = $Code; Overlay = $Overlay; Looks = 0; Whole = 0; Marked = 0; Flickers = 0; Samples = $Samples; Sample = $null; LookMs = 0; LongestMs = 0; Pressed = 0; ForgetMs = 15000; Heard = [System.Collections.Queue]::Synchronized((New-Object System.Collections.Queue)); HeardAll = 0; HeardOnly = 0; Shown = '' })
    $runspace = [runspacefactory]::CreateRunspace(); $runspace.Open()
    $shell = [powershell]::Create(); $shell.Runspace = $runspace
    [void]$shell.AddScript($script:VaultScript.ToString()).AddArgument($box)
    return [pscustomobject]@{ Box = $box; Shell = $shell; Runspace = $runspace; Handle = $shell.BeginInvoke() }
}

function Add-PantheonVaultPress {
    # The sound of a console pressed rightly was heard. At: when it began, ms since 1970 (UTC). Only for a sound that is sure: a press
    # that never was puts the gold frame on a console too early, and a wrong console sets off the alarm.
    param($Marks, [long]$At)
    if ($Marks -and -not $Marks.Box.Stop -and -not $Marks.Box.Ended) { $Marks.Box.Heard.Enqueue($At) }
}

function Stop-PantheonVaultMarks {
    # Tells the thread to stop and takes the marks away at once. It ends within a look; nothing waits for it here
    # (Complete-PantheonVaultMarks lets it go), but for at most -WaitMs at Pantheon's own end.
    param($Marks, [int]$WaitMs = 0)
    if (-not $Marks) { return }
    $Marks.Box.Stop = $true
    if ($Marks.Box.Overlay) { $Marks.Box.Overlay['VaultMarks'] = $null }
    $deadline = [DateTime]::UtcNow.AddMilliseconds($WaitMs)
    while (-not $Marks.Box.Ended -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 50 }
}

function Complete-PantheonVaultMarks {
    # A thread that has ended: its shell and runspace let go. $true when done.
    param($Marks)
    if (-not $Marks -or -not $Marks.Shell) { return $true }
    if (-not ($Marks.Box.Ended -and $Marks.Handle.IsCompleted)) { return $false }
    if ($Marks.Box.Sample) { $Marks.Box.Sample.img.Dispose(); $Marks.Box.Sample = $null }
    try { $Marks.Shell.Dispose() } catch { }
    try { $Marks.Runspace.Dispose() } catch { }
    $Marks.Shell = $null
    return $true
}

Export-ModuleMember -Function Start-PantheonVaultMarks, Add-PantheonVaultPress, Stop-PantheonVaultMarks, Complete-PantheonVaultMarks
