# Pantheon EE.log line kinds (update readiness 2, 2026-12-18). Windows PowerShell 5.1.
#
# What it is for: after a game update the log gains lines of new kinds (Tau brought new Lua scripts, rank-ups shown
# only as voice lines, plain-word vendor options), and nothing told which ones. This counts every kind of line the
# game writes, says which kinds no reader of Pantheon's looks for, and which first appeared on the newest game build.
# A kind is the line's channel and its first words ("Script [Info]: ThemedSquadOverlay.lua: Active jobId"), with
# numbers, ids and game paths taken out.
# What it writes: <DataRoot>\eelog\line-kinds.json only: for each kind its count, the build it was first and last
# seen on, whether a reader knows it, and one short sample line. Player names are taken out of keys and samples (the
# names the log itself gives: the player's own login, squad members, trade partners, chat senders); chat lines keep no
# sample; long hex ids and long numbers are replaced. It is read from the text the EE.log reader already read, so
# it opens no file of the game's, sends nothing anywhere and keeps no raw log.
# What it refuses: more than $script:KindCap kinds (the rarest and oldest go first), samples over 160 characters.

Set-StrictMode -Version 2.0

$script:KindUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:KindCap = 1500
$script:KindSampleMax = 160
# (2026-12-18, the session-records rework) The part of the log to count is taken a piece at a time, each piece whole
# lines of about this many characters. No pattern here reads past a line's end, so the pieces give what the whole part
# gave; the whole part and its line lists were never held at once (on a 54 MB log, several strings of 108 MB each).
$script:KindPiece = 1MB
# (2026-12-18, the session-records rework) The per-line step is done by helper/PantheonKinds.cs when it compiles: the
# same steps on the same tables. In PowerShell each line cost a few kilobytes (a 54 MB log: about 3 GB made in 25 s on
# a first count). $null: not tried yet; $true: compiled; $false: could not be, or turned off (the test suite compares
# the two ways).
$script:KindFast = $null
$script:KindOpt = [System.Text.RegularExpressions.RegexOptions]::Multiline -bor [System.Text.RegularExpressions.RegexOptions]::CultureInvariant
# A line that starts a log entry: its time, then the channel.
$script:KindNotEntry = New-Object regex('^(?![ \t]*\d+\.\d+[ \t]+\S)[^\n]*', $script:KindOpt)
$script:KindTime = New-Object regex('^[ \t]*\d+\.\d+[ \t]+', $script:KindOpt)
$script:KindPath = New-Object regex('/Lotus/[^\s,;)"''\]}]*', $script:KindOpt)
$script:KindHex = New-Object regex('\b(?=[0-9A-Fa-f]*\d)[0-9A-Fa-f]{8,}\b', $script:KindOpt)
$script:KindNumber = New-Object regex('[-+]?\d+(?:[.,:]\d+)*', $script:KindOpt)
$script:KindQuoted = New-Object regex('"[^"\n]*"', $script:KindOpt)
$script:KindHead = New-Object regex('^[ \t]*(\S+(?:[ \t]+\S+){0,4})[^\n]*', $script:KindOpt)
# Where the log names a player (the names are gathered first, then taken out everywhere).
$script:KindNameRx = @(
    'Logged in (\S+)',
    'AddSquadMember: (\S+)',
    'RemoveSquadMember: (\S+)',
    'will receive from (\S+) the following',
    'Chat message from (\S+)'
)
# (0.1.89, the helper's memory) Each made once, as [regex]::Matches made it (no options). [regex]::Matches($Text, ...) kept
# the regex in .NET's process-wide cache, and with it the whole log text it last searched (its runner holds the text):
# after a reading, and after the reader's runspace was let go. These search an empty text after each use instead.
$script:KindNameRegex = @(foreach ($p in $script:KindNameRx) { [regex]::new($p) })
$script:KindChat = New-Object regex('ChatRedux|Chat message|ChatMessage|\bwhisper', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)

function Get-PantheonLineKindsPath { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'eelog') 'line-kinds.json') }

function Get-PantheonEeLogNames {
    # The player names the log gives (see $script:KindNameRx), and -Extra (the account's own name), longest first, so a
    # name inside another is taken out after it. Only names of 3 to 24 letters, digits, '_', '-', '.'.
    param([string]$Text, [string[]]$Extra = @())
    $names = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($rx in $script:KindNameRegex) {
        foreach ($m in $rx.Matches($Text)) {
            $n = $m.Groups[1].Value.Trim('"', ',', ':', ';')
            if ($n -match '^[A-Za-z0-9_\-\.]{3,24}$' -and $n -notmatch '^\d+$') { [void]$names.Add($n) }
        }
        [void]$rx.Match('')   # (it lets go of -Text)
    }
    foreach ($n in $Extra) { if ($n -and $n -match '^[A-Za-z0-9_\-\.]{3,24}$') { [void]$names.Add($n) } }
    return @($names | Sort-Object -Property Length -Descending)
}

function ConvertTo-PantheonLineKindText {
    # -Text with the names taken out (<name>) and, unless -KeepNumbers, ids and numbers too. Used for samples (paths kept)
    # and, with -Key, for kinds (paths, quoted texts, numbers out, the first five words only).
    param([string]$Text, [string[]]$Names = @(), [switch]$Key)
    $t = $Text
    if ($Names.Count) {
        $alt = ($Names | ForEach-Object { [regex]::Escape($_) }) -join '|'
        $t = [regex]::Replace($t, '(?<![A-Za-z0-9_])(?:' + $alt + ')(?![A-Za-z0-9_])', '<name>')
    }
    $t = $script:KindHex.Replace($t, '<id>')
    if ($Key) {
        $t = $script:KindPath.Replace($t, '<path>')
        $t = $script:KindQuoted.Replace($t, '"<text>"')
        $t = $script:KindNumber.Replace($t, 'N')
        $t = $script:KindHead.Replace($t, '$1')
    } else {
        # Long numbers (a 9-digit id, a long count) are hidden; times and small counts stay readable.
        $t = [regex]::Replace($t, '\d{6,}', 'N')
    }
    return $t
}

# (0.1.89, line kinds off the reading's path) The table as the last count wrote it, kept for the process (AppDomain:
# the readings' runspace is let go after a quiet while) with the file's stamp, so a count does not read and take apart
# line-kinds.json again. A count takes it out while it works (a count that fails leaves none, and the next reads the
# file); one whose file changed or went (Clear-PantheonEeLineKinds, another copy) is not used.
function Get-PantheonLineKindsStore {
    $s = [AppDomain]::CurrentDomain.GetData('Pantheon.LineKinds.Kept')
    if (-not ($s -is [System.Collections.Hashtable])) {
        [AppDomain]::CurrentDomain.SetData('Pantheon.LineKinds.Kept', [System.Collections.Hashtable]::Synchronized([System.Collections.Hashtable]::new()))
        $s = [AppDomain]::CurrentDomain.GetData('Pantheon.LineKinds.Kept')
    }
    return $s
}
function Get-PantheonLineKindsStamp {
    param([string]$Path)
    try { $f = [IO.FileInfo]::new($Path); if ($f.Exists) { return ('{0}|{1}' -f $f.Length, $f.LastWriteTimeUtc.Ticks) } } catch { }
    return ''
}

function Read-PantheonLineKinds {
    # The kept document, or a new one: { version, updatedAt, builds: [{ build, firstAt }], log: { head, chars }, kinds: { key: {...} } }.
    param($Settings)
    $path = Get-PantheonLineKindsPath -Settings $Settings
    $store = Get-PantheonLineKindsStore
    $kept = $null
    [Threading.Monitor]::Enter($store.SyncRoot)
    try { $kept = $store[$path]; $store.Remove($path) } finally { [Threading.Monitor]::Exit($store.SyncRoot) }
    if ($kept -and [string]$kept.stamp -ceq (Get-PantheonLineKindsStamp -Path $path) -and $kept.stamp) { return $kept.state }
    $doc = $null
    if (Test-Path -LiteralPath $path) { try { $doc = [System.IO.File]::ReadAllText($path, $script:KindUtf8) | ConvertFrom-Json } catch { $doc = $null } }
    $kinds = New-Object System.Collections.Hashtable
    $builds = New-Object System.Collections.ArrayList
    $log = @{ head = ''; headLen = 0; chars = 0 }
    if ($doc -and $doc.PSObject.Properties['kinds'] -and $doc.kinds) {
        foreach ($p in $doc.kinds.PSObject.Properties) {
            $v = $p.Value
            $kinds[$p.Name] = @{ n = [long]$v.count; firstBuild = [string]$v.firstBuild; lastBuild = [string]$v.lastBuild; firstAt = [long]$v.firstAt; lastAt = [long]$v.lastAt
                known = [bool]$v.known; sample = [string]$v.sample }
        }
    }
    if ($doc -and $doc.PSObject.Properties['builds']) { foreach ($b in @($doc.builds)) { if ($b -and $b.build) { [void]$builds.Add(@{ build = [string]$b.build; firstAt = [long]$b.firstAt }) } } }
    if ($doc -and $doc.PSObject.Properties['log'] -and $doc.log) { $log = @{ head = [string]$doc.log.head; headLen = $(if ($doc.log.PSObject.Properties['headLen']) { [int]$doc.log.headLen } else { 300 }); chars = [long]$doc.log.chars } }
    return @{ kinds = $kinds; builds = $builds; log = $log }
}

function Update-PantheonEeLineKinds {
    # Counts the kinds of line in -Text (the whole EE.log as just read) and keeps them. Only the part not counted before
    # is read: the same log (its first 300 characters the same) grown since is read from where the last count ended; a
    # new log from its start. -KnownWords: the fixed words of the log readers' patterns (Get-PantheonEeKnownWords); a
    # kind whose first line holds one of them counts as known. -Names: names to take out besides those the log gives.
    # Returns { ok, lines, kinds, newKinds, unknown, problem }.
    param($Settings, [string]$Text, [string]$Build = '', [string[]]$KnownWords = @(), [string[]]$Names = @(), [long]$NowMs = 0)
    $now = $(if ($NowMs -gt 0) { $NowMs } else { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() })
    $result = [ordered]@{ ok = $false; lines = 0; kinds = 0; newKinds = 0; unknown = 0; problem = '' }
    if (-not $Text) { $result.problem = 'No log text'; return [pscustomobject]$result }
    $state = Read-PantheonLineKinds -Settings $Settings
    $buildName = $(if ($Build) { ($Build -split '\s')[0] } else { 'unknown' })
    # The log is the same one when its start is: the first 300 characters (fewer when the log was shorter last time).
    $headOf = {
        param([int]$len)
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try { return ((($sha.ComputeHash($script:KindUtf8.GetBytes($Text.Substring(0, $len)))) | Select-Object -First 8 | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
    }
    $from = 0
    if ($state.log.chars -gt 0 -and $state.log.chars -le $Text.Length -and $state.log.headLen -gt 0 -and $state.log.headLen -le $Text.Length -and (& $headOf $state.log.headLen) -eq $state.log.head) { $from = [int]$state.log.chars }
    $headLen = [Math]::Min(300, $Text.Length)
    $head = & $headOf $headLen
    # Only whole lines: up to the last line feed (a line still being written is counted next time).
    $end = $Text.LastIndexOf([char]"`n")
    if ($end -lt $from) {
        $keepStamp = Get-PantheonLineKindsStamp -Path (Get-PantheonLineKindsPath -Settings $Settings)
        if ($keepStamp) { (Get-PantheonLineKindsStore)[(Get-PantheonLineKindsPath -Settings $Settings)] = @{ stamp = $keepStamp; state = $state } }
        $result.ok = $true; return [pscustomobject]$result
    }
    $names = Get-PantheonEeLogNames -Text $Text -Extra $Names
    # The names' pattern for the samples, made once (ConvertTo-PantheonLineKindText's, without its call and pipeline
    # for each new kind).
    $nameRx = $null
    if (@($names).Count) {
        $alt = [System.Text.StringBuilder]::new()
        foreach ($nm in @($names)) { if ($alt.Length) { [void]$alt.Append('|') }; [void]$alt.Append([regex]::Escape($nm)) }
        $nameRx = [regex]::new('(?<![A-Za-z0-9_])(?:' + $alt.ToString() + ')(?![A-Za-z0-9_])')
    }
    $knownRx = $null
    $words = @($KnownWords | Where-Object { $_ -and $_.Trim().Length -ge 3 } | Select-Object -Unique)
    if ($words.Count) { $knownRx = New-Object regex((($words | ForEach-Object { [regex]::Escape($_) }) -join '|'), [System.Text.RegularExpressions.RegexOptions]::CultureInvariant) }
    $buildsBefore = $state.builds.Count
    if (-not @($state.builds | Where-Object { $_.build -eq $buildName }).Count) { [void]$state.builds.Add(@{ build = $buildName; firstAt = $now }) }
    $kinds = $state.kinds
    $seen = @{}
    $n = 0
    $ps = $from
    if ($null -eq $script:KindFast) {
        $script:KindFast = $false
        try {
            if (-not ('Pantheon.LineKindCount' -as [type])) { Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonKinds.cs'), $script:KindUtf8)) -Language CSharp }
            $script:KindFast = $true
        } catch { }
    }
    if ($script:KindFast) {
        $pat = [Pantheon.LineKindCount+Patterns]::new()
        $pat.NotEntry = $script:KindNotEntry; $pat.Time = $script:KindTime; $pat.Names = $nameRx; $pat.Hex = $script:KindHex; $pat.Path = $script:KindPath
        $pat.Quoted = $script:KindQuoted; $pat.Number = $script:KindNumber; $pat.Head = $script:KindHead; $pat.Chat = $script:KindChat; $pat.Known = $knownRx; $pat.SampleMax = $script:KindSampleMax
        $counted = [Pantheon.LineKindCount]::Count($Text, [int]$from, [int]$end, $kinds, $seen, $buildName, [long]$now, $pat)
        $n = [int]$counted[0]; $result.newKinds = [int]$counted[1]
        $ps = $end + 1   # counted: the loop below is the way without the compiled step
    }
    while ($ps -le $end) {
        # a piece of whole lines: up to the last line end within the piece's size (a longer line: to its own end)
        $pe = $end
        if ($end - $ps + 1 -gt $script:KindPiece) {
            $pe = $Text.LastIndexOf([char]"`n", $ps + $script:KindPiece - 1)
            if ($pe -lt $ps) { $pe = $Text.IndexOf([char]"`n", $ps) }
        }
        $chunk = $Text.Substring($ps, $pe + 1 - $ps).Replace("`r", '')
        $ps = $pe + 1
        $rawLines = $chunk.Split([char]"`n")
        $keyText = $script:KindNotEntry.Replace($chunk, '')
        $keyText = $script:KindTime.Replace($keyText, '')
        $keyText = ConvertTo-PantheonLineKindText -Text $keyText -Names $names -Key
        $keyLines = $keyText.Split([char]"`n")
        $chunk = $null; $keyText = $null
        if ($keyLines.Count -ne $rawLines.Count) {
            $result.newKinds = 0; while ($state.builds.Count -gt $buildsBefore) { $state.builds.RemoveAt($state.builds.Count - 1) }
            $result.problem = 'Lines did not line up'; return [pscustomobject]$result
        }
        for ($i = 0; $i -lt $keyLines.Count; $i++) {
            $k = $keyLines[$i]
            if ($k.Length -eq 0) { continue }
            if ($k.Length -gt 120) { $k = $k.Substring(0, 120) }
            $n++
            $e = $kinds[$k]
            if ($null -eq $e) {
                $raw = $script:KindTime.Replace($rawLines[$i], '')
                if ($script:KindChat.IsMatch($raw)) { $sample = '(a chat line: no sample is kept)' }
                else {
                    # ConvertTo-PantheonLineKindText's steps for a sample (not -Key), in place
                    $sample = $raw
                    if ($nameRx) { $sample = $nameRx.Replace($sample, '<name>') }
                    $sample = $script:KindHex.Replace($sample, '<id>')
                    $sample = [regex]::Replace($sample, '\d{6,}', 'N')
                }
                if ($sample.Length -gt $script:KindSampleMax) { $sample = $sample.Substring(0, $script:KindSampleMax - 3) + '...' }
                $e = @{ n = 0; firstBuild = $buildName; lastBuild = $buildName; firstAt = $now; lastAt = $now; known = [bool]($knownRx -and $knownRx.IsMatch($raw)); sample = $sample }
                $kinds[$k] = $e
                $result.newKinds++
            } elseif (-not $seen.ContainsKey($k)) {
                $e.lastBuild = $buildName; $e.lastAt = $now
                # A reader added since may know it now.
                if (-not $e.known -and $knownRx) { $e.known = $knownRx.IsMatch($script:KindTime.Replace($rawLines[$i], '')) }
            }
            $seen[$k] = $true
            $e.n++
        }
    }
    # Over the cap: the rarest go first, the least lately seen among equals.
    if ($kinds.Count -gt $script:KindCap) {
        $drop = @($kinds.Keys | Sort-Object -Property @{ Expression = { $kinds[$_].n } }, @{ Expression = { $kinds[$_].lastAt } } | Select-Object -First ($kinds.Count - $script:KindCap))
        foreach ($d in $drop) { $kinds.Remove($d) }
    }
    $out = [ordered]@{ version = 1; updatedAt = $now; build = $buildName
        builds = @($state.builds | Sort-Object -Property @{ Expression = { $_.firstAt } } | Select-Object -Last 20 | ForEach-Object { [ordered]@{ build = $_.build; firstAt = $_.firstAt } })
        log = [ordered]@{ head = $head; headLen = $headLen; chars = ($end + 1) }
        kinds = [ordered]@{} }
    foreach ($k in @($kinds.Keys | Sort-Object)) {
        $v = $kinds[$k]
        $out.kinds[$k] = [ordered]@{ count = $v.n; firstBuild = $v.firstBuild; lastBuild = $v.lastBuild; firstAt = $v.firstAt; lastAt = $v.lastAt; known = $v.known; sample = $v.sample }
    }
    $path = Get-PantheonLineKindsPath -Settings $Settings
    $dir = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [System.IO.File]::WriteAllText($path + '.part', ($out | ConvertTo-Json -Depth 5 -Compress), $script:KindUtf8)
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    Move-Item -LiteralPath ($path + '.part') -Destination $path
    $state.log = @{ head = $head; headLen = $headLen; chars = [long]($end + 1) }
    # as the file now gives it: the last 20 builds
    $state.builds = [System.Collections.ArrayList]@($out.builds | ForEach-Object { @{ build = [string]$_.build; firstAt = [long]$_.firstAt } })
    $keepStamp = Get-PantheonLineKindsStamp -Path $path
    if ($keepStamp) { (Get-PantheonLineKindsStore)[$path] = @{ stamp = $keepStamp; state = $state } }
    $result.ok = $true; $result.lines = $n; $result.kinds = $kinds.Count
    $result.unknown = @($kinds.Values | Where-Object { -not $_.known }).Count
    return [pscustomobject]$result
}

function Get-PantheonEeLineKinds {
    # The kept document as the page gets it (the page sorts and words it: app/js/engine/linekinds.js), or an empty one.
    param($Settings)
    $path = Get-PantheonLineKindsPath -Settings $Settings
    if (Test-Path -LiteralPath $path) { try { return ([System.IO.File]::ReadAllText($path, $script:KindUtf8) | ConvertFrom-Json) } catch { } }
    return [pscustomobject]@{ version = 1; updatedAt = 0; build = ''; builds = @(); kinds = [pscustomobject]@{} }
}

function Clear-PantheonEeLineKinds {
    # Forgets every kind counted (the page's "Start counting again", e.g. after Pantheon learned to read the new lines).
    param($Settings)
    $path = Get-PantheonLineKindsPath -Settings $Settings
    (Get-PantheonLineKindsStore).Remove($path)
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
}

# (0.1.89, line kinds off the reading's path) A reading no longer counts the kinds of line itself (on a first reading
# of a 13 MB log that was 3.6 s of its 7.3 s): it leaves a note that a count is due (for the process, AppDomain), with
# what the count goes by, and the helper counts at a quiet moment (no mission played, no reading running) or when the
# page asks (Update-PantheonEeLineKindsNow, in Pantheon.EeLog). Keyed by the data folder's kinds file.
function Clear-PantheonEeLineKindTexts {
    # (0.1.89, the helper's memory) The regexes this module keeps hold the last text they searched (a whole log): each
    # searches an empty text, so a count lets the log go.
    foreach ($v in @(Get-Variable -Scope Script | Where-Object { $_.Value -is [regex] -or $_.Value -is [regex[]] -or $_.Value -is [object[]] })) {
        foreach ($x in @($v.Value)) { if ($x -is [regex]) { [void]$x.Match('') } }
    }
}

function Set-PantheonEeLineKindsDue {
    param($Settings, [string]$LogPath, [string]$Build = '', [string[]]$KnownWords = @(), [string[]]$Names = @(), [long]$ReadAt = 0)
    $d = [AppDomain]::CurrentDomain.GetData('Pantheon.LineKinds.Due')
    if (-not ($d -is [System.Collections.Hashtable])) {
        [AppDomain]::CurrentDomain.SetData('Pantheon.LineKinds.Due', [System.Collections.Hashtable]::Synchronized([System.Collections.Hashtable]::new()))
        $d = [AppDomain]::CurrentDomain.GetData('Pantheon.LineKinds.Due')
    }
    $d[(Get-PantheonLineKindsPath -Settings $Settings)] = @{ log = $LogPath; build = $Build; words = @($KnownWords); names = @($Names); readAt = $ReadAt }
}
function Get-PantheonEeLineKindsDue {
    # The note a reading left for this data folder, or $null when the count is fresh.
    param($Settings)
    $d = [AppDomain]::CurrentDomain.GetData('Pantheon.LineKinds.Due')
    if (-not ($d -is [System.Collections.Hashtable])) { return $null }
    return $d[(Get-PantheonLineKindsPath -Settings $Settings)]
}
function Complete-PantheonEeLineKindsDue {
    # The count of -Due is done: the note goes, unless a reading since left a new one.
    param($Settings, $Due)
    $d = [AppDomain]::CurrentDomain.GetData('Pantheon.LineKinds.Due')
    if (-not ($d -is [System.Collections.Hashtable])) { return }
    $p = Get-PantheonLineKindsPath -Settings $Settings
    [Threading.Monitor]::Enter($d.SyncRoot)
    try { if ([object]::ReferenceEquals($d[$p], $Due)) { $d.Remove($p) } } finally { [Threading.Monitor]::Exit($d.SyncRoot) }
}

Export-ModuleMember -Function Clear-PantheonEeLineKindTexts, Set-PantheonEeLineKindsDue, Get-PantheonEeLineKindsDue, Complete-PantheonEeLineKindsDue, Update-PantheonEeLineKinds, Get-PantheonEeLineKinds, Clear-PantheonEeLineKinds, Get-PantheonEeLogNames, ConvertTo-PantheonLineKindText
