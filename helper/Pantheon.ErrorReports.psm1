# Pantheon helper: sending what went wrong in Pantheon to its maker, so it can be patched (2026-12-26; the owner: "the
# pantheon app should report errors and crashes to a place on the server even on other systems so that they can be patched
# in the future"; on by default, with a notice first).
#
# What it sends where: which step failed, the kind of error, its text, the places in Pantheon's own code that led to it,
# how often, whether this PC reports it for the first time in this version, and the versions of Pantheon and Windows, to the
# relay (POST /v1/errors). Built here field by field. No identity, no session, no tag and no time.
# What it takes out first (ConvertTo-PantheonErrorText): paths, addresses, e-mail, long ids, quoted values, and this PC's own
# names (the Windows user, the PC, the accounts' in-game names). The relay does the same rules again.
# When: only with the switch on, after the player answered the notice, while Warframe is closed, and only when the relay
# says it takes reports (it does once its privacy page is out). An hour apart, four times a day at most.
# What it reads: the list of problems, problems\problems.jsonl (Read-PantheonErrorReportLog). What it keeps: errors\share.json (when the notice was answered,
# how far the log was sent, and a short hash of each kind sent, 300 at most).
Set-StrictMode -Version 2.0
# The relay calls are the relay module's: Send-PantheonErrorReports runs only in the helper's background runspace, which
# loads that module first (Update-PantheonErrorReportWatch). The page's answers need no relay, so they don't load it.

# On since 0.1.95; the published privacy text says what a report holds (since its version 3). $false would hide the notice
# and the switch and stop the sending. Nothing goes, and the relay is not even asked, before the notice was answered.
$script:ErrorShareReady = $true
$script:ErrorShareHour = [long]3600000
$script:ErrorShareDay = 24 * $script:ErrorShareHour
$script:ErrorSharePerDay = 4
$script:ErrorShareKinds = 20      # in one report, as the relay takes them
$script:ErrorShareKnown = 300
$script:ErrorShareUtf8 = New-Object System.Text.UTF8Encoding($false)

function Test-PantheonErrorShareReady { return [bool]($script:ErrorShareReady -or ($env:PANTHEON_TEST -and $env:PANTHEON_ERROR_SHARE -eq '1')) }
function Get-PantheonErrorShareFile { param($Settings, [string]$Name = 'share.json') return (Join-Path (Join-Path $Settings.DataRoot 'errors') $Name) }

# ---- cleaning ----
# Pantheon's own places on the internet: their host stays in a text, any other address could say something about the player.
$script:ErrorHosts = New-Object System.Text.RegularExpressions.Regex('^https?://((?:[a-z0-9-]+\.)*(?:warframe\.com|warframe\.market|github\.com|pantheon-labs-hq\.com))(?![a-z0-9.-])', 'IgnoreCase, CultureInvariant')
# The rules, in order; the relay's cleanText (pantheon-relay src/routes/errors.ts) has the same ones, and the same examples
# check both (tests/fixtures/error-texts.json). A quoted word stays only where the language itself puts a name from the code
# there ("The property 'x' cannot be found").
$script:ErrorRules = @(foreach ($r in @(
            @('(?:\b[A-Za-z]:[\\/]|\\\\|file://|/(?:home|Users|mnt|tmp)/).*?(?=[''"](?:[\s.,;:)]|$)|$)', '<path>'),
            @('[^\s''"]*\\[^\s''"]*', '<path>'),
            @('[^\s''"<>@]+@[^\s''"<>@]+', '<email>'),
            # (2026-12-26, review) What Windows' JSON reader puts after its own words is the file itself; and any JSON quoted in
            # a text, whose quotes would not pair.
            @('(\([0-9]+\): |\bInvalid JSON primitive: ).*$', '$1<value>'),
            @('[\[{]\s*["{\[].*$', '<value>'),
            @('(\b(?:property|term|method|parameter|named|name|command|function|cmdlet|variable|type|reading|setting)s? \(?)([''"])([A-Za-z_$][A-Za-z0-9_$.-]{0,60})\2', '$1`$3`'),
            @('"[^"]*"|(?<![A-Za-z0-9])''.*?''(?![A-Za-z0-9])|\u201c[^\u201d]*\u201d', '<value>'),
            # The quotes Windows and .NET use in other languages.
            @('[\u201e\u201c\u201f][^\u201c\u201d]*[\u201c\u201d]|\u00ab[^\u00bb]*\u00bb|\u2039[^\u203a]*\u203a|[\u2018\u201a].*?[\u2018\u2019](?![A-Za-z0-9])', '<value>'),
            # A quotation without its end: the text was cut inside it.
            @('(?<![A-Za-z0-9])[''"\u201c][^''"]*$|[\u201e\u201c\u2018\u201a\u00ab\u2039].*$', '<value>'),
            @('\b[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\b', '<ip>'),
            @('\b(?:[0-9a-f]{0,4}:){3,}[0-9a-f]{0,4}', '<ip>'),
            @('\b[0-9a-f]{16,}\b', '<id>'),
            @('(?<![A-Za-z0-9_-])(?=[A-Za-z_-]*[0-9])(?=[0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}', '<id>'),
            @(' {2,}', ' '))) { , @((New-Object System.Text.RegularExpressions.Regex($r[0], 'IgnoreCase, CultureInvariant')), $r[1]) })

function ConvertTo-PantheonErrorText {
    # An error's text without what could name the player. -Names: words of this PC that are taken out wherever they stand.
    param([string]$Text, [int]$Max = 500, [string[]]$Names = @())
    $s = $(if ($Text.Length -gt 4000) { $Text.Substring(0, 4000) } else { $Text })
    $s = $s -replace '[\u0000-\u001f\u007f\u2028\u2029]+', ' '
    $s = [regex]::Replace($s, '\bhttps?://[^\s''"<>)]*', { param($m) $h = $script:ErrorHosts.Match($m.Value); if ($h.Success) { '<' + $h.Groups[1].Value.ToLowerInvariant() + '>' } else { '<address>' } }, 'IgnoreCase, CultureInvariant')
    foreach ($r in $script:ErrorRules[0..1]) { $s = $r[0].Replace($s, [string]$r[1]) }
    # After the paths, which can hold a name with a space or an apostrophe in it.
    foreach ($n in @($Names | Where-Object { $_ -and $_.Length -ge 3 } | Sort-Object -Property Length -Descending)) { $s = [regex]::Replace($s, '(?<![A-Za-z0-9])' + [regex]::Escape($n) + '(?![A-Za-z0-9])', '<name>', 'IgnoreCase, CultureInvariant') }
    foreach ($r in $script:ErrorRules[2..($script:ErrorRules.Count - 1)]) { $s = $r[0].Replace($s, [string]$r[1]) }
    $s = $s.Trim(' ')
    return $(if ($s.Length -gt $Max) { $s.Substring(0, $Max) } else { $s })
}

function Get-PantheonErrorFrames {
    # The places in Pantheon's code out of a problem's stack ("Name File.psm1:12 < Name File.psm1:34"), the first 8, or its
    # one place (-Where) when it has no stack. One that is not a plain name, file and line is left out.
    param([string]$Stack, [string]$Where)
    $out = New-Object System.Collections.ArrayList
    foreach ($f in $(if ($Stack) { $Stack -split ' < ' } else { $Where })) {
        $f = ([string]$f).Trim()
        if ($out.Count -lt 8 -and $f -cmatch '^[A-Za-z0-9_$.<>-]{0,80} ?[A-Za-z0-9_.-]{1,60}\.(psm1|ps1|js|cs|html):[0-9]{1,6}$') { [void]$out.Add($f) }
    }
    return , [string[]]$out.ToArray()
}

# ---- the list of problems ----
function Read-PantheonErrorReportLog {
    # What problems\problems.jsonl (the helper's Write-PantheonProblemLine) says after -After (unix ms), oldest first: @{ at;
    # version; src ('helper', 'page' or 'crash'); step; type; msg; stack; where; n }. The one place that knows its shape.
    # A kind's count there is the times so far in one run, written again as it grows: n is what came since the line before.
    # A start with no stop since the last one: Pantheon ended by force, told as 'crash' at that start (a PC that was
    # switched off looks the same).
    param($Settings, [long]$After)
    $out = New-Object System.Collections.ArrayList; $counts = @{}; $running = $false; $version = ''; $lastStep = ''
    $file = Join-Path (Join-Path $Settings.DataRoot 'problems') 'problems.jsonl'
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { return , @() }
    $stream = New-Object System.IO.FileStream($file, 'Open', 'Read', 'ReadWrite, Delete')
    try { $text = (New-Object System.IO.StreamReader($stream, $script:ErrorShareUtf8)).ReadToEnd() } finally { $stream.Dispose() }
    foreach ($line in ($text -split '\r?\n')) {
        if (-not $line) { continue }
        try { $o = $line | ConvertFrom-Json; $v = @{}; foreach ($p in $o.PSObject.Properties) { $v[$p.Name] = $p.Value }; $at = [long]$v['at'] } catch { continue }
        $step = [string]$v['step']; $msg = [string]$v['problem']
        if (-not $msg -and $step -match '^Pantheon (?:.* )?(started|stopped)$') {
            $started = $Matches[1] -eq 'started'
            if ($started -and $running -and $at -gt $After) { [void]$out.Add(@{ at = $at; version = $version; src = 'crash'; step = 'Pantheon ended without stopping'; type = ''; msg = $(if ($lastStep) { 'The last problem before it: ' + $lastStep } else { '' }); stack = ''; where = ''; n = 1 }) }
            $running = $started; $counts.Clear(); $lastStep = ''; $version = [string]$v['version']
            continue
        }
        $lastStep = $step; $version = [string]$v['version']
        $key = [string]$v['from'] + '|' + $step + '|' + ($msg -replace '[0-9]+', '#'); $total = $(if ($v['count'] -as [int] -gt 0) { [int]$v['count'] } else { 1 })
        $n = $total - $(if ($counts.ContainsKey($key)) { $counts[$key] } else { 0 }); if ($n -lt 1) { $n = 1 }
        $counts[$key] = $total
        if ($at -le $After) { continue }
        [void]$out.Add(@{ at = $at; version = $version; src = $(if ($v['from'] -eq 'page') { 'page' } else { 'helper' }); step = $step; type = [string]$v['type']; msg = $msg; stack = [string]$v['stack']; where = [string]$v['where']; n = $n })
    }
    return , @($out.ToArray() | Sort-Object -Property { $_.at })
}

# ---- what was sent ----
function Edit-PantheonErrorShare {
    # The one way share.json changes: read, changed by -Change (param $doc) and put in its place, with no other reader or
    # writer meanwhile (the page's answers and the sending are in different threads). Without -Change it is only read. One
    # that can't be read starts afresh as "notice not answered": then nothing is sent until the player is asked again.
    param($Settings, [scriptblock]$Change)
    $lock = New-Object System.Threading.Mutex($false, 'Pantheon.ErrorShare'); $held = $false
    try {
        try { $held = $lock.WaitOne(5000) } catch [System.Threading.AbandonedMutexException] { $held = $true }
        if (-not $held) { throw 'errors\share.json is in use' }
        $doc = @{ seenAt = [long]0; nextAt = [long]0; day = ''; today = 0; upTo = [long]0; sent = 0; lastAt = [long]0; known = @{} }
        $file = Get-PantheonErrorShareFile -Settings $Settings
        if (Test-Path -LiteralPath $file -PathType Leaf) {
            try {
                $o = [System.IO.File]::ReadAllText($file, $script:ErrorShareUtf8) | ConvertFrom-Json; $known = @{}
                foreach ($p in $o.known.PSObject.Properties) { $known[$p.Name] = [string]$p.Value }
                $doc = @{ seenAt = [long]$o.seenAt; nextAt = [long]$o.nextAt; day = [string]$o.day; today = [int]$o.today; upTo = [long]$o.upTo; sent = [int]$o.sent; lastAt = [long]$o.lastAt; known = $known }
            } catch { Write-Verbose "errors\share.json could not be read: $_" }
        }
        if (-not $Change) { return $doc }
        [void](& $Change $doc)
        $dir = Split-Path $file; if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir) }
        [System.IO.File]::WriteAllText($file + '.new', (ConvertTo-Json -InputObject $doc -Depth 4 -Compress), $script:ErrorShareUtf8)
        if ([System.IO.File]::Exists($file)) { [System.IO.File]::Replace($file + '.new', $file, [NullString]::Value) } else { [System.IO.File]::Move($file + '.new', $file) }
        return $doc
    } finally { if ($held) { $lock.ReleaseMutex() }; $lock.Dispose() }
}

function Get-PantheonErrorReport {
    # The next report out of -Entries: @{ app; upTo; errors = @(@{ key; src; step; type; msg; stack; n; first }) }, cleaned, one
    # version of Pantheon and at most 20 kinds. upTo: the time of the last entry it holds; the rest goes in the next one.
    param($Entries, $Known, [string]$App, [string[]]$Names = @())
    $kinds = [ordered]@{}; $version = ''; $upTo = [long]0
    foreach ($e in @($Entries)) {
        $v = $(if ($e.version -match '^[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,4}(-dev)?$') { $e.version } else { $App })
        if (-not $version) { $version = $v }
        if ($v -ne $version) { break }
        $step = ConvertTo-PantheonErrorText -Text $e.step -Max 80 -Names $Names; $msg = ConvertTo-PantheonErrorText -Text $e.msg -Names $Names
        $type = $(if ($e.type -match '^[A-Za-z0-9_.+`-]{1,120}$') { $e.type } else { '' }); $stack = Get-PantheonErrorFrames -Stack $e.stack -Where $e.where
        if (-not $step -and -not $msg) { $upTo = $e.at; continue }
        $kind = (@($e.src, $step, $type, $msg, ([string]($stack | Select-Object -First 1) -replace ':[0-9]+$', '')) -join '|') -replace '[0-9]+', '#'
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try { $sum = $sha.ComputeHash($script:ErrorShareUtf8.GetBytes($kind)) } finally { $sha.Dispose() }
        $key = ($sum[0..7] | ForEach-Object { $_.ToString('x2') }) -join ''
        if ($kinds.Contains($key)) { $kinds[$key].n = [Math]::Min(1000000, $kinds[$key].n + $e.n) }
        elseif ($kinds.Count -lt $script:ErrorShareKinds) {
            $first = [int][bool]($Known[$key] -ne $version -and ($Known.ContainsKey($key) -or $Known.Count -lt $script:ErrorShareKnown))
            $kinds[$key] = @{ key = $key; src = $e.src; step = $step; type = $type; msg = $msg; stack = $stack; n = [Math]::Min(1000000, $e.n); first = $first }
        } elseif ($e.at -gt $upTo) { break }
        $upTo = $e.at
    }
    return @{ app = $version; upTo = $upTo; errors = @($kinds.Values) }
}

function Get-PantheonErrorShareState {
    # For the page: whether reporting can run in this version, whether the notice is due (only once there is something to
    # report), how much went, and what would go next, exactly as it would be sent.
    param($Settings, [string]$Setting, [string]$App, [string[]]$Names = @())
    $view = [ordered]@{ ready = (Test-PantheonErrorShareReady); on = ($Setting -ne 'off'); notice = $false; sent = 0; lastAt = [long]0; next = @() }
    if (-not $view.ready) { return $view }
    $doc = Edit-PantheonErrorShare -Settings $Settings; $view.sent = $doc.sent; $view.lastAt = $doc.lastAt
    if (-not $view.on) { return $view }
    $r = Get-PantheonErrorReport -Entries (Read-PantheonErrorReportLog -Settings $Settings -After $doc.upTo) -Known $doc.known -App $App -Names $Names
    $view.next = @($r.errors | ForEach-Object { [ordered]@{ step = $_.step; type = $_.type; msg = $_.msg; stack = $_.stack; n = $_.n } })
    $view.notice = [bool](-not $doc.seenAt -and $view.next.Count)
    return $view
}
function Set-PantheonErrorShareSeen {
    # The notice was answered (either way): reports may go from now on, if the switch is on.
    param($Settings, [long]$NowMs)
    [void](Edit-PantheonErrorShare -Settings $Settings -Change { param($d) if (-not $d.seenAt) { $d.seenAt = $NowMs } })
}

function Send-PantheonErrorReports {
    # One report, when one is due. Returns what it did: 'off', 'notice', 'wait', 'nothing', 'closed', 'sent' or 'failed'. The
    # caller runs it in the background, with Warframe closed.
    param($Settings, [string]$Setting, [long]$NowMs, [string]$App, [string]$Win, [string[]]$Names = @())
    if (-not (Test-PantheonErrorShareReady)) { return 'off' }
    $doc = Edit-PantheonErrorShare -Settings $Settings
    # A clock that was set back: what was logged since counts again from now on.
    if ($doc.upTo -gt $NowMs + $script:ErrorShareHour) { $doc = Edit-PantheonErrorShare -Settings $Settings -Change { param($d) $d.upTo = $NowMs; $d.nextAt = [long]0 } }
    $entries = Read-PantheonErrorReportLog -Settings $Settings -After $doc.upTo
    if ($Setting -eq 'off') {
        # What went wrong while the switch was off is never sent, also not after it is turned on again.
        if ($entries.Count) { [void](Edit-PantheonErrorShare -Settings $Settings -Change { param($d) $d.upTo = $NowMs }) }
        return 'off'
    }
    if (-not $doc.seenAt) { return 'notice' }
    $day = [DateTimeOffset]::FromUnixTimeMilliseconds($NowMs).ToString('yyyy-MM-dd')
    if (($NowMs -lt $doc.nextAt -and $doc.nextAt -le $NowMs + $script:ErrorShareDay) -or ($doc.day -eq $day -and $doc.today -ge $script:ErrorSharePerDay)) { return 'wait' }
    $r = Get-PantheonErrorReport -Entries $entries -Known $doc.known -App $App -Names $Names
    if (-not $r.errors.Count) { return 'nothing' }

    $info = Get-PantheonRelayInfo -Settings $Settings -NowMs $NowMs; $open = $false
    if ($info.ok) { try { $o = $info.info | ConvertFrom-Json; $open = [bool]($o.PSObject.Properties['errors'] -and $o.errors -eq $true -and $o.PSObject.Properties['privacy'] -and $o.privacy) } catch { $open = $false } }
    if (-not $open) {
        $wait = $(if ($info.ok) { $script:ErrorShareDay } else { $script:ErrorShareHour })
        [void](Edit-PantheonErrorShare -Settings $Settings -Change { param($d) $d.nextAt = $NowMs + $wait })
        return $(if ($info.ok) { 'closed' } else { 'failed' })
    }
    $json = { param([string]$S) ConvertTo-Json -InputObject $S -Compress }
    $list = @($r.errors | ForEach-Object { '{"src":' + (& $json $_.src) + ',"step":' + (& $json $_.step) + ',"type":' + (& $json $_.type) + ',"msg":' + (& $json $_.msg) + ',"stack":[' + (@($_.stack | ForEach-Object { & $json $_ }) -join ',') + '],"n":' + $_.n + ',"first":' + $_.first + '}' }) -join ','
    $w = $(if ($Win -match '^[0-9]{1,2}\.[0-9]{1,2}\.[0-9]{1,6}$') { $Win } else { '' })
    $a = Invoke-PantheonRelayRequest -Settings $Settings -Url $info.url -Method 'POST' -Path '/v1/errors' -BodyText ('{"v":1,"app":"' + $r.app + '","win":"' + $w + '","errors":[' + $list + ']}')
    [void](Edit-PantheonErrorShare -Settings $Settings -Change {
        param($d)
        if ($d.day -ne $day) { $d.day = $day; $d.today = 0 }
        $d.today++; $d.nextAt = $NowMs + $(if ((403, 429, 503) -contains $a.status) { $script:ErrorShareDay } else { $script:ErrorShareHour })
        # Refused as out of shape: passed over, or it would hold back everything after it.
        if ($a.status -eq 200 -or $a.status -eq 400) { $d.upTo = [Math]::Max($d.upTo, $r.upTo) }
        if ($a.status -ne 200) { return }
        $d.sent += $r.errors.Count; $d.lastAt = $NowMs
        foreach ($e in $r.errors) { if ($d.known.ContainsKey($e.key) -or $d.known.Count -lt $script:ErrorShareKnown) { $d.known[$e.key] = $r.app } }
        # Full: the kinds last sent by another version go.
        if ($d.known.Count -ge $script:ErrorShareKnown) { foreach ($k in @($d.known.Keys)) { if ($d.known[$k] -ne $r.app) { $d.known.Remove($k) } } }
    })
    return $(if ($a.status -eq 200) { 'sent' } else { 'failed' })
}

Export-ModuleMember -Function ConvertTo-PantheonErrorText, Get-PantheonErrorFrames, Get-PantheonErrorShareState, Set-PantheonErrorShareSeen, Send-PantheonErrorReports
