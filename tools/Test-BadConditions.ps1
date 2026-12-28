<#
Checks that Pantheon keeps going under bad conditions (2026-12-27), each fault found by running it for hours in the cloud
against a stand-in internet and small, full and write-protected disks: an outside read that always ends
(helper/Pantheon.WebRead.psm1), the world state never waited for while a copy is kept (Get-PantheonWorldStateNow), a full
or closed disk told as what it is (Get-PantheonSaveTrouble), the kept world state never half written, unfinished files
let go at a start (Remove-PantheonLeftovers), and a line cut short in the problems file. Runs in Windows PowerShell 5.1
(called by tools/Test-Pantheon.ps1) and on Linux with PowerShell 7 (tools/test-cloud.sh badconditions).
A stand-in server on 127.0.0.1 and made-up files in a scratch folder only; nothing goes online.
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-bad-' + [guid]::NewGuid().ToString('N'))
$utf8 = New-Object System.Text.UTF8Encoding($false)
$set = @{ PANTHEON_HOME = $scratch; PANTHEON_CONFIG = (Join-Path $scratch 'config'); PANTHEON_NO_AUTODATA = '1'; PANTHEON_RETRY_MS = '0' }
$kept = @{}; foreach ($k in $set.Keys) { $kept[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $set[$k]) }
foreach ($d in 'cache', 'config', 'logs', 'accounts') { [void][IO.Directory]::CreateDirectory((Join-Path $scratch $d)) }
$script:bcRun = 0; $script:bcBad = 0
function Test-Bad([string]$Name, [scriptblock]$Body) {
    $script:bcRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:bcBad++; Write-Output "FAIL $Name$said" }
}

# The stand-in server: what it does is in the address. Each connection is held until the end of the checks.
$listener = New-Object System.Net.Sockets.TcpListener ([Net.IPAddress]::Loopback), 0; $listener.Start()
$base = "http://127.0.0.1:$($listener.LocalEndpoint.Port)"
# Two letters outside ASCII, by their numbers in JSON (AGENTS.md rule C4: no words built from character codes).
$letters = ('{"a":"\u00e9\u2713"}' | ConvertFrom-Json).a
$box = [hashtable]::Synchronized(@{ letters = $letters; stop = $false; asked = 0; worldMode = 'stall'; agent = ''; posted = '' })
$server = [powershell]::Create()
[void]$server.AddScript({
    param($Listener, $Box)
    $utf8 = New-Object System.Text.UTF8Encoding($false); $held = New-Object System.Collections.ArrayList; $drips = New-Object System.Collections.ArrayList
    while (-not $Box.stop) {
        foreach ($d in @($drips)) { try { $d.WriteByte(32); $d.Flush() } catch { $drips.Remove($d) } }
        if (-not $Listener.Pending()) { Start-Sleep -Milliseconds 20; continue }
        try {
            $c = $Listener.AcceptTcpClient(); [void]$held.Add($c); $s = $c.GetStream(); $s.ReadTimeout = 3000
            $text = ''; $buf = New-Object byte[] 8192
            while ($text -notmatch "`r`n`r`n") { $n = $s.Read($buf, 0, $buf.Length); if ($n -le 0) { break }; $text += $utf8.GetString($buf, 0, $n) }
            $path = ([string]$text -split ' ')[1]; $Box.asked++
            if ($text -match '(?im)^User-Agent: ([^\r\n]*)') { $Box.agent = $Matches[1] }
            $mode = $(if ($path -eq '/world') { $Box.worldMode } else { $path.Trim('/') })
            $say = { param($head, $body) $h = $utf8.GetBytes("HTTP/1.1 $head`r`nConnection: close`r`n`r`n"); $s.Write($h, 0, $h.Length); if ($body.Length) { $s.Write($body, 0, $body.Length) }; $s.Flush() }
            switch ($mode) {
                'whole' { & $say "200 OK`r`nContent-Type: application/json`r`nContent-Length: 13" $utf8.GetBytes('{"a":"' + $Box.letters + '"}'); $c.Close() }
                'latin' { & $say "200 OK`r`nContent-Type: text/plain; charset=iso-8859-1`r`nContent-Length: 1" ([byte[]]@(0xE9)); $c.Close() }
                'good' { $b = $utf8.GetBytes('{"BuildLabel":"2026.12.27.00.00/MadeUp","Time":1798000000}'); & $say "200 OK`r`nContent-Length: $($b.Length)" $b; $c.Close() }
                'stall' { & $say "200 OK`r`nContent-Length: 5000" $utf8.GetBytes('{"BuildLabel":"half') }
                'drip' { & $say "200 OK`r`nContent-Length: 5000000" $utf8.GetBytes('{'); [void]$drips.Add($s) }
                'cut' { & $say "200 OK`r`nContent-Length: 5000" $utf8.GetBytes('{"half":'); $c.Close() }
                'big' { & $say "200 OK`r`nContent-Length: 90000000" $utf8.GetBytes('x') }
                'bigunsaid' { & $say '200 OK' (New-Object byte[] 300000); $c.Close() }
                '503' { & $say "503 Service Unavailable`r`nContent-Length: 0" @(); $c.Close() }
                'post' { while ($text -notmatch 'made up$') { $n = $s.Read($buf, 0, $buf.Length); if ($n -le 0) { break }; $text += $utf8.GetString($buf, 0, $n) }; $Box.posted = $text; & $say "200 OK`r`nContent-Length: 0" @(); $c.Close() }
                default { }   # 'hang': taken, and never a word
            }
        } catch { $Box.fault = [string]$_ }
    }
    foreach ($c in $held) { try { $c.Close() } catch { $Box.fault = [string]$_ } }
}).AddArgument($listener).AddArgument($box)
$serverRun = $server.BeginInvoke()

try {
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    Import-Module (Join-Path $repo 'helper/Pantheon.WebRead.psm1'); Import-Module (Join-Path $repo 'helper/Pantheon.Retry.psm1')
    Import-Module (Join-Path $repo 'helper/Pantheon.FilePlace.psm1'); Import-Module (Join-Path $repo 'helper/Pantheon.Storage.psm1') -DisableNameChecking
    $helper = Get-Module Pantheon.Helper
    # A read that must fail: { ms; error; retry }.
    $fails = { param([string]$Mode, [hashtable]$More = @{})
        $sw = [Diagnostics.Stopwatch]::StartNew(); $e = $null
        try { [void](Invoke-PantheonWebRead -Uri "$base/$Mode" -TimeoutSec 1 @More) } catch { $e = $_.Exception }
        [pscustomobject]@{ ms = $sw.ElapsedMilliseconds; error = $e; retry = [bool]($e -and (Test-PantheonRetryable -Exception $e)) } }

    Test-Bad 'an answer is read whole, as UTF-8, or in the letters the server names' {
        $a = Invoke-PantheonWebRead -Uri "$base/whole" -TimeoutSec 5
        $a.StatusCode -eq 200 -and ($a.Content | ConvertFrom-Json).a -ceq $letters -and $a.RawContentStream.ToArray().Length -eq 13 -and
        (Invoke-PantheonWebRead -Uri "$base/latin" -TimeoutSec 5).Content -ceq $letters.Substring(0, 1) }
    Test-Bad 'an answer that begins and never goes on is given up, as a server that does not answer' {
        $f = & $fails 'stall'; $f.ms -ge 800 -and $f.ms -lt 15000 -and $f.error -is [System.Net.WebException] -and $f.error.Status -eq 'Timeout' -and $f.retry }
    Test-Bad 'an answer that comes a letter at a time is given up too' {
        $f = & $fails 'drip'; $f.ms -ge 1500 -and $f.ms -lt 20000 -and $f.error.Message -ceq 'The answer came too slowly' -and $f.retry }
    Test-Bad 'a server that says nothing is given up at the time limit' {
        $f = & $fails 'hang'; if ($f.ms -lt 15000 -and $f.error.Status -eq 'Timeout') { return $true }
        throw "after $($f.ms) ms: $($f.error)" }   # (2026-12-28: failed once beside other tests, cause not found; now it says what came)
    Test-Bad 'an answer cut off before its end is never taken for the whole' { $f = & $fails 'cut'; $null -ne $f.error -and $f.error -isnot [System.Management.Automation.RuntimeException] }
    Test-Bad 'an answer larger than the caller takes is not read' {
        (& $fails 'big' @{ MaxBytes = 1000 }).error.Message -ceq 'The answer is too large' -and (& $fails 'bigunsaid' @{ MaxBytes = 1000 }).error.Message -ceq 'The answer is too large' }
    Test-Bad 'a server''s refusal keeps its number, and a file half read is not left behind' {
        $f = & $fails '503'; $to = Join-Path $scratch 'half.bin'; [void](& $fails 'stall' @{ OutFile = $to })
        [int]$f.error.Response.StatusCode -eq 503 -and $f.retry -and -not [IO.File]::Exists($to) }
    Test-Bad 'a file is written as it came, a text is sent with its headers, and the program''s name is said' {
        $to = Join-Path $scratch 'whole.bin'; [void](Invoke-PantheonWebRead -Uri "$base/whole" -TimeoutSec 5 -OutFile $to -UserAgent 'Pantheon')
        $named = $box.agent; $size = (New-Object IO.FileInfo $to).Length
        [void](Invoke-PantheonWebRead -Uri "$base/post" -TimeoutSec 5 -Body $utf8.GetBytes('made up') -Headers @{ Title = 'Pantheon' })
        $size -eq 13 -and $named -ceq 'Pantheon' -and $box.posted -match '^POST ' -and $box.posted -match '(?m)^Title: Pantheon' }
    Test-Bad 'no module of the helper reads the internet with a command that may never end' {
        # (127.0.0.1 is the player's own browser, asked by NewsBrowser and Connect)
        $found = @(Get-ChildItem -LiteralPath (Join-Path $repo 'helper') -File | Where-Object { $_.Extension -in '.ps1', '.psm1' } | Select-String -Pattern 'Invoke-WebRequest|Invoke-RestMethod' | Where-Object { $_.Line -notmatch '^\s*#' -and $_.Line -notmatch '127\.0\.0\.1' })
        foreach ($x in $found) { Write-Output "     $($x.Filename):$($x.LineNumber)" | Out-Host }
        $found.Count -eq 0 }

    # ---- the world state
    $state = [pscustomobject]@{ Settings = [pscustomobject]@{ DataRoot = $scratch; ConfigRoot = $set.PANTHEON_CONFIG; AppRoot = (Join-Path $repo 'app'); WorldSource = "$base/world"; PhoneTarget = '' }
        WorldJob = $null; WorldJobsLeft = (New-Object System.Collections.ArrayList); WorldAskedAt = [long]0; WorldView = $null; DataJob = $null; StepErrors = $null
        Watch = [pscustomobject]@{ checkedAt = [long]0; worldAt = [long]0; dataTriedAt = [long]0; lastRound = [long]0; lastFound = 0; roundListAt = [long]0; problem = ''; failedSignature = ''; jobHandled = $false; on = $false } }
    $now = { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    $worldFile = Join-Path $scratch 'cache/worldstate.json'; $metaFile = Join-Path $scratch 'cache/worldstate.meta.json'
    $ask = { $sw = [Diagnostics.Stopwatch]::StartNew(); $m = & $helper { param($s) Get-PantheonWorldStateNow -State $s } $state; [pscustomobject]@{ ms = $sw.ElapsedMilliseconds; meta = $m } }
    $takeIn = { $sw = [Diagnostics.Stopwatch]::StartNew(); while ($state.WorldJob -and $sw.ElapsedMilliseconds -lt 60000) { Start-Sleep -Milliseconds 50; [void](& $helper { param($s) Complete-PantheonWorldJob -State $s } $state) } }
    Test-Bad 'at a start with an old kept copy and a server that says nothing, the copy is given at once' {
        $box.worldMode = 'hang'
        [IO.File]::WriteAllText($worldFile, '{"BuildLabel":"2026.12.26.00.00/Older"}', $utf8)
        [IO.File]::WriteAllText($metaFile, ('{"ok":true,"fetchedAt":' + ((& $now) - 3 * 3600000) + ',"buildLabel":"2026.12.26.00.00/Older","source":"made up","bytes":1,"problem":""}'), $utf8)
        $a = & $ask
        $a.ms -lt 5000 -and $a.meta.ok -and $a.meta.buildLabel -ceq '2026.12.26.00.00/Older' -and [bool]$state.WorldJob }
    $state.WorldJob.Shell.Stop(); $state.WorldJob = $null; & $helper { $script:WorldFetchBusy = $false }; $state.WorldAskedAt = 0L
    [IO.File]::Delete($metaFile); [IO.File]::Delete($worldFile)
    $box.worldMode = 'good'
    Test-Bad 'without a kept world state the answer is waited for a moment and kept' {
        $a = & $ask; if (-not $a.meta.ok) { & $takeIn; $a = & $ask }
        $a.meta.ok -and $a.meta.buildLabel -ceq '2026.12.27.00.00/MadeUp' -and [IO.File]::Exists($worldFile) -and -not [IO.File]::Exists($worldFile + '.part') }
    $keptText = [IO.File]::ReadAllText($worldFile); $box.worldMode = 'stall'
    [IO.File]::WriteAllText($metaFile, ('{"ok":true,"fetchedAt":' + ((& $now) - 3 * 3600000) + ',"buildLabel":"2026.12.27.00.00/MadeUp","source":"' + "$base/world" + '","bytes":1,"problem":""}'), $utf8)
    Test-Bad 'while the server stalls, the kept world state is given at once and the fetch goes on beside it' {
        $state.WorldAskedAt = 0L; $a = & $ask
        $a.ms -lt 5000 -and $a.meta.ok -and [bool]$state.WorldJob }
    Test-Bad 'the page''s next asks start no fetch of their own' {
        $n = $box.asked; $a = & $ask; $b = & $ask; $a.meta.ok -and $b.meta.ok -and ($box.asked - $n) -le 1 }
    # (the job itself ends by the 15 s limit; here it is ended now)
    $state.WorldJob.Shell.Stop(); $state.WorldJob.Box.got = @{ text = $null; problem = 'made up: no answer'; tookMs = 100 }; $state.WorldJob.Box.state = 'done'; & $takeIn
    Test-Bad 'after a fetch that failed the old copy says why it is old, and a new fetch waits 20 s' {
        $a = & $ask; $a.meta.ok -and [string]$a.meta.lastProblem -ceq 'made up: no answer' -and -not $state.WorldJob }
    Test-Bad 'an answer that has come is taken in by the next ask, without the loop''s own round (a page that asks without a pause)' {
        $box.worldMode = 'good'; $state.WorldAskedAt = 0L
        try {
            [void](& $ask); $sw = [Diagnostics.Stopwatch]::StartNew()
            while ($state.WorldJob -and -not $state.WorldJob.Handle.IsCompleted -and $sw.ElapsedMilliseconds -lt 60000) { Start-Sleep -Milliseconds 50 }
            $a = & $ask; $a.meta.ok -and ((& $now) - [long]$a.meta.fetchedAt) -lt 120000 -and -not $state.WorldJob
        } finally { $box.worldMode = 'stall' } }
    Test-Bad 'with nothing kept, a server that stalls holds nobody up: "still asking" within seconds' {
        [IO.File]::Delete($metaFile); [IO.File]::Delete($worldFile); $state.WorldAskedAt = 0L
        $a = & $ask
        $a.ms -lt 10000 -and -not $a.meta.ok -and $a.meta.asking -and [string]$a.meta.problem -match 'still asking' }
    $state.WorldJob.Shell.Stop(); $state.WorldJob.Box.got = @{ text = $null; problem = 'made up: no answer'; tookMs = 100 }; $state.WorldJob.Box.state = 'done'; & $takeIn

    $keep = { param([string]$Text) & $helper { param($s, $t, $n) Save-PantheonWorldStateAnswer -Settings $s -Asked @{ meta = (Get-PantheonWorldStateMeta -Settings $s); nowMs = $n; source = 'file' } -Got @{ text = $t; problem = ''; tookMs = 5 } } $state.Settings $Text (& $now) }
    Test-Bad 'a world state that cannot be saved leaves the one before whole, and is not asked for again at once' {
        [void](& $keep $keptText); $was = [IO.File]::ReadAllText($metaFile)
        [void][IO.Directory]::CreateDirectory($worldFile + '.part')   # a folder in the way: the write fails
        try { $m = & $keep ($keptText.Replace('MadeUp', 'Newer')) } finally { [IO.Directory]::Delete($worldFile + '.part') }
        $m.ok -and $m.buildLabel -ceq '2026.12.27.00.00/MadeUp' -and [string]$m.lastProblem -match 'could not be saved' -and
        [IO.File]::ReadAllText($worldFile) -ceq $keptText -and [IO.File]::ReadAllText($metaFile) -ceq $was -and (& $helper { $script:WorldStateFailure.waitMs }) -eq 300000 }
    Test-Bad 'a request log that cannot be written stops nothing' {
        $log = Join-Path $scratch 'logs/requests.jsonl'; if ([IO.File]::Exists($log)) { [IO.File]::Delete($log) }; [void][IO.Directory]::CreateDirectory($log)
        try { $m = & $keep ($keptText.Replace('MadeUp', 'Newer')) } finally { [IO.Directory]::Delete($log) }
        $m.ok -and $m.buildLabel -ceq '2026.12.27.00.00/Newer' }

    # ---- a disk that takes nothing
    $full = New-Object IO.IOException('made up: There is not enough space on the disk.', -2147024784)
    $closed = New-Object IO.IOException('made up: The media is write protected.', -2147024877)
    $heldBy = New-Object IO.IOException('made up: used by another process', -2147024864)
    Test-Bad 'a full disk, a write-protected one and a file another program holds are told apart' {
        (Get-PantheonSaveTrouble -Err $full).kind -ceq 'full' -and (Get-PantheonSaveTrouble -Err $closed).kind -ceq 'protected' -and
        $null -eq (Get-PantheonSaveTrouble -Err $heldBy -Folders $scratch) -and $null -eq (Get-PantheonSaveTrouble -Err (New-Object InvalidOperationException 'made up') -Folders $scratch) -and
        $null -eq (Get-PantheonSaveTrouble -Err (New-Object UnauthorizedAccessException 'made up') -Folders $scratch) }
    Test-Bad 'its words are plain, and no check file is left in the folder' {
        $t = (Get-PantheonSaveTrouble -Err $full).text
        $t -match '^Your disk is full' -and $t -match 'saved before is safe' -and @([IO.Directory]::GetFiles($scratch, 'write-check*')).Count -eq 0 }
    Test-Bad 'the page is told while nothing can be saved, and no longer once it can' {
        [void](& $helper { param($e, $s) Set-PantheonSaveTrouble -Err $e -Settings $s } $full $state.Settings)
        $noted = & $helper { [string]$script:SaveTrouble.kind }
        $noted -ceq 'full' -and (& $helper { param($s) Get-PantheonSaveTroubleNow -Settings $s } $state.Settings) -ceq '' }
    Test-Bad 'a build that cannot be saved on a full disk does not blame another program' {
        $builds = Get-Module Pantheon.Builds; if (-not $builds) { $builds = & $helper { Get-Module Pantheon.Builds } }
        $said = @(foreach ($e in $full, $heldBy) { & $builds { param($e, $p) function Write-PantheonJsonFile { throw $e }; try { Write-PantheonBuildsFile -Path $p -Json '{}' } catch { [string]$_.Exception.Message } } $e (Join-Path $scratch 'builds.json') })
        $said.Count -eq 2 -and $said[0] -match 'not enough space' -and $said[1] -like 'PantheonFileHeld:*' }

    # ---- what a stop by force leaves
    Test-Bad 'unfinished files of saves that never ended go at a start; new ones and finished files stay' {
        $acc = Join-Path $scratch ('accounts/' + ('0a' * 32)); [void][IO.Directory]::CreateDirectory((Join-Path $scratch 'eelog/sessions/parts')); [void][IO.Directory]::CreateDirectory((Join-Path $acc 'events'))
        $old = @('config/settings.json.0123456789ab.part', 'cache/worldstate.json.part', "accounts/$('0a' * 32)/goals.json.tmp", "accounts/$('0a' * 32)/events/2026-12.jsonl.0123456789ab.part")
        $stay = @('config/settings.json', "accounts/$('0a' * 32)/goals.json", 'eelog/sessions/parts/1798000000000.part')
        foreach ($f in $old + $stay) { $p = Join-Path $scratch $f; [IO.File]::WriteAllText($p, '{}'); [IO.File]::SetLastWriteTimeUtc($p, [DateTime]::UtcNow.AddHours(-3)) }
        $new = Join-Path $scratch 'config/settings.json.ba9876543210.part'; [IO.File]::WriteAllText($new, '{}')
        $n = Remove-PantheonLeftovers -Settings $state.Settings
        $n -eq 4 -and [IO.File]::Exists($new) -and @($old | Where-Object { [IO.File]::Exists((Join-Path $scratch $_)) }).Count -eq 0 -and @($stay | Where-Object { [IO.File]::Exists((Join-Path $scratch $_)) }).Count -eq 3 }
    Test-Bad 'a line cut short in the problems file does not swallow the next one' {
        $file = Join-Path $scratch 'problems/problems.jsonl'; [void][IO.Directory]::CreateDirectory((Split-Path $file)); [IO.File]::WriteAllText($file, '{"at":1,"step":"cut sho', $utf8)
        & $helper { param($s) Write-PantheonProblemLine -Settings $s -Step 'Made up step' -Text 'made up' -Count 1; Write-PantheonProblemLine -Settings $s -Step 'Another' } $state.Settings
        $l = [IO.File]::ReadAllLines($file); $l.Count -eq 3 -and ($l[1] | ConvertFrom-Json).step -ceq 'Made up step' -and ($l[2] | ConvertFrom-Json).step -ceq 'Another' }
    Test-Bad 'a player''s own file is put in place whole, with the one before beside it' {
        $p = Join-Path $scratch 'own.json'; [IO.File]::WriteAllText($p, 'before'); [IO.File]::WriteAllText($p + '.part', 'after')
        Move-PantheonFileOver -From ($p + '.part') -To $p -Prev ($p + '.prev')
        [IO.File]::ReadAllText($p) -ceq 'after' -and [IO.File]::ReadAllText($p + '.prev') -ceq 'before' -and -not [IO.File]::Exists($p + '.part') }
} finally {
    $box.stop = $true; try { [void]$serverRun.AsyncWaitHandle.WaitOne(5000) } catch { Write-Verbose 'the stand-in had ended' }
    $listener.Stop(); if ($serverRun.IsCompleted) { $server.Dispose() }
    foreach ($k in $kept.Keys) { [Environment]::SetEnvironmentVariable($k, $kept[$k]) }
    try { [IO.Directory]::Delete($scratch, $true) } catch { Write-Verbose 'a file of the scratch folder is still held' }
}
Write-Output "$($script:bcRun) checks, $($script:bcBad) failed"
exit [int][bool]$script:bcBad
