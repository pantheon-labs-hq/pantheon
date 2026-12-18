# Pantheon: a source that does not answer is left alone for a while (perf pass 3, 2026-12-18). Windows PowerShell 5.1.
#
# What it is for: the helper answers the page from one thread. Some reads of an outside source are made on that
# thread when the page asks (browse.wf's schedules and live service, the invigoration lookup, the wiki), and each
# waits up to its time limit for an answer. While such a source did not answer, every ask of the page waited that
# long again, and every other answer to the page waited behind it. The same rule as the picture source
# (Pantheon.Pictures, commit 03e87ca) now holds for these: after a timeout, a refused or dropped connection, a failed
# name lookup or a 5xx, the source (its scheme and host) is marked as not answering for ten minutes. Until then it is
# not asked: the caller gives what it kept, and says that the source did not answer.
# Each module keeps its own marks (a hashtable, -Book) and gives its own clock (-NowMs), so tests can move time on.
# What it sends: nothing. What it refuses: nothing; it only remembers.

Set-StrictMode -Version 2.0

$script:SourceDownMs = 600000L

function Get-PantheonSourceKey {
    # 'https://example.org/a/b' -> 'https://example.org'. '' for anything that is not a web address (a test folder).
    param([string]$Source)
    if ($Source -match '^(https?://[^/?#]+)') { return $Matches[1].ToLowerInvariant() }
    return ''
}

function Test-PantheonSourceNoAnswer {
    # True when an error says the source did not answer (a timeout, a refused or dropped connection, a failed name
    # lookup, a 5xx), not that it refused this one request (a 404, an answer in the wrong shape).
    param($Exception)
    $e = $Exception
    while ($e) {
        if ($e -is [System.Net.WebException]) {
            if ($e.Status -eq [System.Net.WebExceptionStatus]::ProtocolError) {
                $code = 0; try { $code = [int]$e.Response.StatusCode } catch { $code = 0 }
                return ($code -ge 500 -and $code -le 599)
            }
            return ($e.Status -in @([System.Net.WebExceptionStatus]::Timeout, [System.Net.WebExceptionStatus]::ConnectFailure, [System.Net.WebExceptionStatus]::NameResolutionFailure,
                [System.Net.WebExceptionStatus]::ReceiveFailure, [System.Net.WebExceptionStatus]::SendFailure, [System.Net.WebExceptionStatus]::ConnectionClosed,
                [System.Net.WebExceptionStatus]::KeepAliveFailure, [System.Net.WebExceptionStatus]::PipelineFailure, [System.Net.WebExceptionStatus]::ProxyNameResolutionFailure))
        }
        if ($e -is [System.TimeoutException]) { return $true }
        if ($e -is [System.Net.Sockets.SocketException]) { return $true }
        $e = $e.InnerException
    }
    return $false
}

function Set-PantheonSourceDown {
    # Marks -Source's host as not answering from -NowMs on.
    param([hashtable]$Book, [string]$Source, [long]$NowMs)
    $k = Get-PantheonSourceKey -Source $Source
    if ($k) { $Book[$k] = $NowMs }
}

function Clear-PantheonSourceDown {
    # The source answered: it is no longer marked.
    param([hashtable]$Book, [string]$Source)
    $k = Get-PantheonSourceKey -Source $Source
    if ($k -and $Book.ContainsKey($k)) { [void]$Book.Remove($k) }
}

function Get-PantheonSourceDownUntil {
    # When -Source may be asked again (unix ms), or 0 when it is not marked (or its ten minutes are over).
    param([hashtable]$Book, [string]$Source, [long]$NowMs)
    $k = Get-PantheonSourceKey -Source $Source
    if (-not $k -or -not $Book.ContainsKey($k)) { return 0L }
    $at = [long]$Book[$k]
    if ($NowMs -lt $at -or ($NowMs - $at) -ge $script:SourceDownMs) { return 0L }
    return ($at + $script:SourceDownMs)
}

function Get-PantheonSourceDownWords {
    # The plain words the page shows while -Source is marked: "<name> did not answer; Pantheon asks again in 7 minutes".
    param([hashtable]$Book, [string]$Source, [long]$NowMs, [string]$Name)
    $until = Get-PantheonSourceDownUntil -Book $Book -Source $Source -NowMs $NowMs
    if ($until -le 0) { return '' }
    $min = [long][Math]::Ceiling(($until - $NowMs) / 60000.0)
    return ($Name + ' did not answer; Pantheon asks again in ' + $min + $(if ($min -eq 1) { ' minute' } else { ' minutes' }))
}

Export-ModuleMember -Function Get-PantheonSourceKey, Test-PantheonSourceNoAnswer, Set-PantheonSourceDown, Clear-PantheonSourceDown, Get-PantheonSourceDownUntil, Get-PantheonSourceDownWords
