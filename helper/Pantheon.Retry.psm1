# Pantheon retry (update readiness 4, 2026-12-18). Windows PowerShell 5.1.
#
# What it is for: on the Tau update day DE's servers answered 503 under the launch load (origin.warframe.com) and the
# Public Export lagged; one failed request then meant no game data, no world state or no news until the next timed try.
# A read of DE's content (the Public Export and the drop tables, the world state, the news) now tries again a few
# times, waiting longer each time, when the server answered 5xx or did not answer in time (a timeout, a dropped
# connection). It never tries again on any other answer (a 403 from a bot check, a 404), so it gets past nothing.
# What it sends: nothing of its own; it runs the caller's request again. Waits use Start-Sleep in the caller's own
# thread or runspace (a background job, or the helper's thread with a small budget).
# Override: PANTHEON_RETRY_MS, a comma list of waits in milliseconds ("0" or "" = no retry), for tests.
# Not covered (2026-12-18, left for later as asked): the public profile lookup in Pantheon.Profile.psm1.

Set-StrictMode -Version 2.0

# The waits before each further try, by kind of read.
$script:RetryWaits = @{
    export = @(2000, 8000, 20000)   # Public Export, drop tables: a background job, minutes to spare
    news   = @(2000, 6000)          # news: a background job
    world  = @(1500)                # the world state: on the helper's thread, so one quick retry only (see -BudgetMs)
}
$script:RetryLastTries = 0

function Get-PantheonRetryWaits {
    # The waits (ms) for -Kind, or PANTHEON_RETRY_MS when set (each 0 to 60000). Given down the pipeline: wrap in @().
    param([string]$Kind = 'export')
    if ($null -ne $env:PANTHEON_RETRY_MS) {
        $own = @(([string]$env:PANTHEON_RETRY_MS -split ',') | ForEach-Object { $_.Trim() } | Where-Object { $_ -match '^\d{1,5}$' } | ForEach-Object { [Math]::Min(60000, [int]$_) })
        if ($own.Count -eq 1 -and $own[0] -eq 0) { return @() }
        return $own
    }
    if ($script:RetryWaits.ContainsKey($Kind)) { return $script:RetryWaits[$Kind] }
    return $script:RetryWaits['export']
}

function Get-PantheonRetryStatus {
    # The HTTP status an error carries (0 when none), from a WebException's response.
    param($Exception)
    $e = $Exception
    while ($e) {
        if ($e -is [System.Net.WebException] -and $e.Response) { try { return [int]$e.Response.StatusCode } catch { return 0 } }
        $e = $e.InnerException
    }
    return 0
}

function Test-PantheonRetryable {
    # True when an error is worth another try: the server answered 5xx, or it did not answer in time or dropped the
    # connection. A wrong address, a refused certificate, a 4xx or anything else: false.
    param($Exception)
    $e = $Exception
    while ($e) {
        if ($e -is [System.Net.WebException]) {
            if ($e.Status -eq [System.Net.WebExceptionStatus]::ProtocolError) { $code = Get-PantheonRetryStatus -Exception $e; return ($code -ge 500 -and $code -le 599) }
            return ($e.Status -in @([System.Net.WebExceptionStatus]::Timeout, [System.Net.WebExceptionStatus]::ConnectFailure, [System.Net.WebExceptionStatus]::ReceiveFailure,
                [System.Net.WebExceptionStatus]::SendFailure, [System.Net.WebExceptionStatus]::ConnectionClosed, [System.Net.WebExceptionStatus]::KeepAliveFailure,
                [System.Net.WebExceptionStatus]::PipelineFailure))
        }
        if ($e -is [System.TimeoutException]) { return $true }
        if ($e -is [System.IO.IOException] -and $e.InnerException -is [System.Net.Sockets.SocketException]) { return $true }
        $e = $e.InnerException
    }
    return $false
}

function Invoke-PantheonWithRetry {
    # Runs -Action; when it throws an error worth another try (Test-PantheonRetryable), or -RetryIf says so of its answer,
    # waits and runs it again, at most once per wait in -Waits (default Get-PantheonRetryWaits -Kind). -BudgetMs: no
    # further try once that much time has gone (counting the wait), so a read on the helper's thread stays short.
    # The last error is thrown, or the last answer given back. $script:RetryLastTries says how many tries it took
    # (Get-PantheonRetryLastTries).
    param([scriptblock]$Action, [string]$Kind = 'export', $Waits = $null, [scriptblock]$RetryIf = $null, [long]$BudgetMs = 0)
    $list = @(if ($null -ne $Waits) { $Waits } else { Get-PantheonRetryWaits -Kind $Kind })
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $try = 0
    while ($true) {
        $try++
        $script:RetryLastTries = $try
        $again = $false; $failure = $null; $answer = $null
        try {
            $answer = & $Action
            if ($RetryIf -and (& $RetryIf $answer)) { $again = $true }
        } catch {
            $failure = $_
            $again = Test-PantheonRetryable -Exception $_.Exception
        }
        $left = $try - 1 -lt $list.Count
        $wait = $(if ($left) { [int]$list[$try - 1] } else { 0 })
        if ($again -and $left -and ($BudgetMs -le 0 -or ($clock.ElapsedMilliseconds + $wait) -lt $BudgetMs)) {
            if ($wait -gt 0) { Start-Sleep -Milliseconds $wait }
            continue
        }
        if ($failure) { throw $failure }
        return $answer
    }
}

function Get-PantheonRetryLastTries { return $script:RetryLastTries }

Export-ModuleMember -Function Invoke-PantheonWithRetry, Test-PantheonRetryable, Get-PantheonRetryWaits, Get-PantheonRetryStatus, Get-PantheonRetryLastTries
