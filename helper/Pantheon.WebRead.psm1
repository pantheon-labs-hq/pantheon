# Pantheon web read (2026-12-27). Windows PowerShell 5.1.
#
# What it is for: one read of an outside address that always ends. Invoke-WebRequest's -TimeoutSec only limits the wait
# for the beginning of an answer: a server that began its answer and never finished it held the read for ever. Seen in the
# cloud with a stand-in game server: Pantheon did not open at all, and in the helper's background work one such read kept
# every later picture, price and schedule waiting until the next start.
# What it does: gives an answer up when it does not begin in time, when nothing more of it comes for that long, when it
# comes slower than any real connection, when the whole takes longer than ten times the limit, or when it is larger than
# the caller takes. A slow connection that keeps going is let finish within that. An answer cut short of the length the
# server named counts as failed, never as the whole.
# What it sends: only the caller's own request, with the headers it is given. What it refuses: anything but http and https.
# Pantheon.Retry (the further tries) and Pantheon.SourceDown (the pause after a failure) see the errors they know.
# (Imported without -Force everywhere: see Pantheon.FilePlace.)

Set-StrictMode -Version 2.0

$script:WebLeastPerSec = 4096      # an answer slower than this on average...
$script:WebSlowAfterTimes = 2      # ...is given up on after this many times the time limit
$script:WebWholeTimes = 10         # the whole answer: this many times the time limit, when the caller names no other end
$script:WebMostBytes = 268435456   # 256 MB, when the caller names no size

function New-PantheonWebReadError {
    param([string]$Text, [System.Net.WebExceptionStatus]$Status)
    return (New-Object System.Net.WebException($Text, $null, $Status, $null))
}

function Invoke-PantheonWebRead {
    # Reads -Uri: @{ StatusCode; RawContentStream (a MemoryStream; $null with -OutFile); Content (the text; UTF-8 unless
    # the server names another); Length }. Throws a WebException as .NET gives it (its Response holds the status), or one of
    # this module's own for an answer that did not finish; 'The answer is too large' over -MaxBytes.
    # -TimeoutSec: for the beginning, and for each pause in what follows. -Body (bytes): sent with POST.
    # -WholeSec: the end of it all (ten times -TimeoutSec when not named).
    # -OutFile: the answer goes straight into that file; a failed read leaves no file.
    param([string]$Uri, [int]$TimeoutSec = 15, [string]$UserAgent = '', [hashtable]$Headers = @{}, [byte[]]$Body = $null, [long]$MaxBytes = 0, [string]$OutFile = '', [int]$WholeSec = 0)
    if ($Uri -notmatch '^https?://') { throw 'Not a web address' }
    if ($MaxBytes -le 0) { $MaxBytes = $script:WebMostBytes }
    $limitMs = $TimeoutSec * 1000
    $wholeMs = $(if ($WholeSec -gt 0) { $WholeSec * 1000L } else { [long]$limitMs * $script:WebWholeTimes })
    $request = [System.Net.HttpWebRequest][System.Net.WebRequest]::Create($Uri)
    $request.Timeout = $limitMs; $request.ReadWriteTimeout = $limitMs
    # (some servers refuse a request that names no program; Windows PowerShell's own name was sent here before)
    $request.UserAgent = $(if ($UserAgent) { $UserAgent } else { (New-Object Microsoft.PowerShell.Commands.WebRequestSession).UserAgent })
    foreach ($h in $Headers.Keys) {
        if ($h -eq 'User-Agent') { $request.UserAgent = [string]$Headers[$h] } elseif ($h -eq 'Accept') { $request.Accept = [string]$Headers[$h] } else { $request.Headers.Add([string]$h, [string]$Headers[$h]) }
    }
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $response = $null; $from = $null; $to = $null; $done = $false
    try {
        try {
            if ($null -ne $Body) {
                $request.Method = 'POST'; $request.ContentLength = $Body.Length
                $out = $request.GetRequestStream(); try { $out.Write($Body, 0, $Body.Length) } finally { $out.Dispose() }
            }
            $response = [System.Net.HttpWebResponse]$request.GetResponse()
            $named = [long]$response.ContentLength
            if ($named -gt $MaxBytes) { throw (New-Object System.IO.InvalidDataException('The answer is too large')) }
            $from = $response.GetResponseStream()
            $to = $(if ($OutFile) { [System.IO.File]::Create($OutFile) } else { New-Object System.IO.MemoryStream })
            $buffer = New-Object byte[] 65536
            $total = 0L
            while ($true) {
                # (the wait is on the task: a stream's own time limit is not kept by every kind of connection)
                $left = $wholeMs - $clock.ElapsedMilliseconds
                if ($left -le 0) { throw (New-PantheonWebReadError -Text 'The answer took too long' -Status Timeout) }
                $task = $from.ReadAsync($buffer, 0, $buffer.Length)
                if (-not $task.Wait([int][Math]::Min($left, $limitMs))) { throw (New-PantheonWebReadError -Text 'The answer stopped before its end' -Status Timeout) }
                $n = [int]$task.Result
                if ($n -le 0) { break }
                $total += $n
                if ($total -gt $MaxBytes) { throw (New-Object System.IO.InvalidDataException('The answer is too large')) }
                $to.Write($buffer, 0, $n)
                if ($clock.ElapsedMilliseconds -gt $limitMs * $script:WebSlowAfterTimes -and ($total * 1000 / $clock.ElapsedMilliseconds) -lt $script:WebLeastPerSec) {
                    throw (New-PantheonWebReadError -Text 'The answer came too slowly' -Status Timeout)
                }
            }
            if ($named -ge 0 -and $total -lt $named) { throw (New-PantheonWebReadError -Text 'The answer was cut off before its end' -Status ReceiveFailure) }
            $done = $true
        } catch {
            # the error itself, not PowerShell's wrapping of it ('Exception calling "GetResponse" ...')
            $ex = $_.Exception
            while ($ex.InnerException -and ($ex -is [System.Management.Automation.MethodInvocationException] -or $ex -is [System.AggregateException])) { $ex = $ex.InnerException }
            throw $ex
        }
        $text = ''
        if (-not $OutFile) {
            $encoding = [System.Text.Encoding]::UTF8
            try { if ($response.CharacterSet -and [string]$response.ContentType -match 'charset=') { $encoding = [System.Text.Encoding]::GetEncoding(([string]$response.CharacterSet).Trim('"', "'", ' ')) } } catch { $encoding = [System.Text.Encoding]::UTF8 }
            $to.Position = 0
        }
        $answer = [pscustomobject]@{ StatusCode = [int]$response.StatusCode; RawContentStream = $(if ($OutFile) { $null } else { $to }); Length = $total; Encoding = $(if ($OutFile) { $null } else { $encoding }) }
        # the text only when it is asked for: a picture is never made into one
        $answer | Add-Member -MemberType ScriptProperty -Name Content -Value { if ($null -eq $this.RawContentStream) { '' } else { $this.Encoding.GetString($this.RawContentStream.ToArray()) } }
        return $answer
    } finally {
        if (-not $done) { try { $request.Abort() } catch { Write-Verbose 'the request had ended already' } }
        if ($OutFile -and $to) { $to.Dispose(); if (-not $done) { try { [System.IO.File]::Delete($OutFile) } catch { Write-Verbose 'the unfinished file could not be deleted' } } }
        if ($done) { if ($from) { $from.Dispose() }; if ($response) { $response.Close() } }
    }
}

Export-ModuleMember -Function Invoke-PantheonWebRead
