# Pantheon account event log (data convergence, the foundation of the account record and the timeline; the owner,
# 2026-12-19: "I want to make sure they converge into a holistic record and profile", with the lead's addition: every
# observation is appended and never changed afterwards). Windows PowerShell 5.1.
#
# What it is for: one log per account of everything Pantheon has observed about it, from every source, so the account
# record (Pantheon.Merge.psm1) and the timeline (/api/account/timeline) are worked out from one place and can be built
# again by replaying it.
#
# Where: <data>\accounts\<key>\events\<yyyy-mm>.jsonl (the UTC month of when the observed data was made), one JSON
# line per event, oldest first in the order written:
#   { v, id, at, kind, source, sourceTime, data, aside }
#   v           the line's version (1). A line of a newer Pantheon is read as far as its known fields go, and the file
#               that holds it is never written again by this one (a note says so).
#   id          a hash of the kind, the source and the observation's own identity: the same observation read again
#               (an import read twice, an EE.log session saved twice, the same DE pull) has the same id and is not
#               added again.
#   at          when Pantheon observed it (unix ms); sourceTime: when the data itself was made (the game's sync time,
#               DE's reading, the mission's start), 0 when not known.
#   kind        import, de-read, de-stats, de-check, ee-mission, ee-trade, ee-checkpoint, ee-purchase, feeding,
#               infusion, booster, invigoration, mod-rank.
#   data        the observation, in Pantheon's own forms (unix ms, ids as the game writes them). An import or a DE read
#               holds a change set of the account's facts against the previous event of the same source:
#               { full, set: { fact: value }, unset: [fact] } (full: the first one, the whole view).
#   aside       the parts of the observation that were not kept, each { part, reason }: never a crash, never silent.
#
# Facts (the names an import or a DE read sets): the inventory summary's own keys (Get-PantheonInventorySummary:
# cur:<currency>, <list>|<type> counts, standing|<tag>, helminth|..., xp|<item id>, ...) and mxp|<type> (mastery XP),
# node|<tag> (completions), tier|<tag> (Steel Path), title|<tag> (syndicate rank), loadout|<slot> (DE's equipped
# types, comma-joined), stat|<name> (DE's lifetime numbers), descent|<mode>|<week end> (the Descendia's floor),
# sortie|<node>_<id> (a sortie or Archon Hunt run done), periodic|<tag> (a periodic mission's last completion, ms).
#
# A mission's record can change after its event was written: the log was read before the mission was over (some records
# of 2026-12-26 were without their affinity or their outcome), or its play session is read again
# with better rules and two halves become one mission. The first event stays; one more is added with the same data.id and
# data.rev (1, 2, ...: the newest counts), with data.replaced where the record's time is now in another mission's. Who adds missions up or shows
# them takes Select-PantheonCurrentMissions' events (the account record and the timeline do).
#
# Writes: a month's file is written whole beside itself and moved into its place by Windows' replacing move (a reader
# finds the old file or the new one, whole), after its last copy is kept as <month>.jsonl.prev; lines already there are
# kept byte for byte, even ones that cannot be read. One writer at a time per account (a named mutex). A line that
# cannot be read is skipped by the reader with a note (where and why); a month whose file cannot be read at all is read
# from its .prev copy.
#
# Sync-PantheonAccountEvents turns the account's stores into events (history records, the current inventory copy,
# DE's profile, its daily numbers, the DE checks, the mission ledger, the EE.log sessions' trades, checkpoints and
# purchases, the feeding, infusion and booster logs): the same function makes the log for an account that has none
# (the backfill, Convert-PantheonAccountToEvents) and keeps it up to date, since an event already in the log is not
# added again. It reads those stores only; it never changes them.
#
# Reads and writes only under the accounts folder. Sends nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force   # accounts root, serializer, summary, JSON reads
Import-Module (Join-Path $PSScriptRoot 'Pantheon.EeLog.psm1')   # the mission ledger, the sessions, file stamps (2026-12-25, memory: no -Force, see Pantheon.Merge.psm1)

$script:EvVersion = 1
$script:EvUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:EvKinds = @('import', 'de-read', 'de-stats', 'de-check', 'ee-mission', 'ee-trade', 'ee-checkpoint', 'ee-purchase', 'feeding', 'infusion', 'booster', 'invigoration', 'mod-rank')
$script:EvTries = 40
$script:EvWaitMs = 50
$script:EvCache = @{}   # key -> @{ stamp; events; notes }; let go once unused for a while (Clear-PantheonEventCacheIdle)
$script:EvCacheUsedAt = [long]0   # when it was last asked for (ms)
$script:EvMonths = @{}   # (2026-12-25, memory) a month file's path -> its events and which bytes they came from (Read-PantheonEventMonth); let go with EvCache
$script:EvMaxLine = 8MB
$script:EvSha = $null   # one hasher for the ids (one per call took a tenth of a millisecond)
$script:EvLog = New-Object System.Collections.ArrayList   # what was skipped and why (the last 200), for the helper's log

function Write-PantheonEventNote {
    # Every caught problem is kept with what was skipped (no silent catch), the last 200, and returned.
    param([string]$Text)
    [void]$script:EvLog.Add([ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); text = $Text })
    while ($script:EvLog.Count -gt 200) { $script:EvLog.RemoveAt(0) }
    return $Text
}
function Get-PantheonEventNotes { return @($script:EvLog) }

function Get-PantheonEventsDir {
    param($Settings, [string]$Key)
    return (Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'events')
}

function Get-PantheonEventMonth {
    # The file an event goes in: the UTC month of when its data was made, else of when it was observed.
    param([long]$SourceTime, [long]$At)
    $ms = $(if ($SourceTime -gt 0) { $SourceTime } else { $At })
    if ($ms -le 0 -or $ms -gt 253402300799000) { return '0000-00' }
    return [DateTimeOffset]::FromUnixTimeMilliseconds($ms).UtcDateTime.ToString('yyyy-MM', [Globalization.CultureInfo]::InvariantCulture)
}

function New-PantheonEventId {
    # A hash of what makes the observation the one it is: the same observation, the same id.
    param([string]$Kind, [string]$Source, [string]$Identity)
    if ($null -eq $script:EvSha) { $script:EvSha = [Security.Cryptography.SHA256]::Create() }
    $h = $script:EvSha.ComputeHash($script:EvUtf8.GetBytes($Kind + "`n" + $Source + "`n" + $Identity))
    return [BitConverter]::ToString($h, 0, 16).Replace('-', '').ToLowerInvariant()
}

function ConvertTo-PantheonEventPlain {
    # A value as plain data the serializer writes as it is: a value a function gave back comes wrapped (PSObject), and
    # an object read with ConvertFrom-Json is a PSCustomObject; both become what they hold. Depth held to 12.
    param($Value, [int]$Depth = 0)
    if ($null -eq $Value) { return $null }
    $base = $Value.PSObject.BaseObject
    if (-not ($base -is [Management.Automation.PSCustomObject])) { $Value = $base }
    if ($Value -is [string] -or $Value -is [ValueType]) { return $Value }
    if ($Depth -ge 12) { return $null }
    if ($Value -is [Collections.IDictionary]) {
        $o = [ordered]@{}
        foreach ($k in @($Value.Keys)) { $o[[string]$k] = ConvertTo-PantheonEventPlain -Value $Value[$k] -Depth ($Depth + 1) }
        return $o
    }
    if ($Value -is [Management.Automation.PSCustomObject]) {
        $o = [ordered]@{}
        foreach ($p in $Value.PSObject.Properties) { $o[$p.Name] = ConvertTo-PantheonEventPlain -Value $p.Value -Depth ($Depth + 1) }
        return $o
    }
    if ($Value -is [Collections.IEnumerable]) { return ,@(foreach ($x in $Value) { ConvertTo-PantheonEventPlain -Value $x -Depth ($Depth + 1) }) }
    return [string]$Value
}

function Import-PantheonEventCode {
    # helper\PantheonEvents.cs, compiled once. Throws when it cannot be.
    if (-not ('Pantheon.EventLog' -as [type])) { Add-Type -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonEvents.cs'), $script:EvUtf8)) -Language CSharp }
}

$script:EvPlainFast = $null   # whether helper\PantheonEvents.cs compiled ($null: not tried yet)
function Get-PantheonEventPlain {
    # ConvertTo-PantheonEventPlain's work done by helper\PantheonEvents.cs (compiled once): about a thousand times
    # faster. Falls back to the PowerShell one, with a note, when it cannot be compiled.
    param($Value)
    if ($null -eq $script:EvPlainFast) {
        try {
            Import-PantheonEventCode
            $script:EvPlainFast = $true
        } catch { $script:EvPlainFast = $false; [void](Write-PantheonEventNote ('PantheonEvents.cs could not be compiled; events are made the slow way: ' + $_.Exception.Message)) }
    }
    if ($script:EvPlainFast) { return ,([Pantheon.EventPlain]::Of($Value)) }
    return ,(ConvertTo-PantheonEventPlain -Value $Value)
}

function New-PantheonAccountEvent {
    # One event in the log's form. Refuses (returns $null, with a note) a kind it does not know.
    param([string]$Kind, [string]$Source, [long]$At, [long]$SourceTime = 0, [string]$Identity, $Data, $Aside = @())
    if ($script:EvKinds -notcontains $Kind) { [void](Write-PantheonEventNote "An event of an unknown kind ($Kind) was not made."); return $null }
    if (-not $Identity) { [void](Write-PantheonEventNote "A $Kind event without an identity was not made."); return $null }
    if ($At -le 0) { $At = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    return [ordered]@{ v = $script:EvVersion; id = (New-PantheonEventId -Kind $Kind -Source $Source -Identity $Identity); at = $At; kind = $Kind
        source = $Source; sourceTime = $(if ($SourceTime -gt 0) { $SourceTime } else { [long]0 }); data = (Get-PantheonEventPlain -Value $Data)
        aside = @(foreach ($a in @($Aside | Where-Object { $_ })) { Get-PantheonEventPlain -Value $a }) }
}

function Read-PantheonEventFileText {
    # A month file's text, in Tail (Pantheon.EventFile.Read); $null when it is not there. Throws when it is there and
    # could not be read in the tries. -Known: what is kept of it (length and hash): Same says the file still starts with
    # that, and Tail is then only what follows.
    param([string]$Path, $Known = $null)
    Import-PantheonEventCode
    $length = [long]0; $hash = ''; if ($Known) { $length = [long]$Known.length; $hash = [string]$Known.hash }
    $why = ''
    for ($try = 1; $try -le $script:EvTries; $try++) {
        if (-not [IO.File]::Exists($Path)) { return $null }
        try { return [Pantheon.EventFile]::Read($Path, $length, $hash) }
        catch {
            $met = $_.Exception.GetBaseException()
            if ($met -is [IO.FileNotFoundException] -or $met -is [IO.DirectoryNotFoundException]) { return $null }
            $why = $met.GetType().Name
            if ($try -lt $script:EvTries) { Start-Sleep -Milliseconds $script:EvWaitMs }
        }
    }
    throw "The event file $([IO.Path]::GetFileName($Path)) is there and could not be read ($why)."
}

function ConvertFrom-PantheonEventLines {
    # A month file's text as events: @{ events; notes; newer }. A line that is not an event is skipped with a note
    # (its place and why), never a crash. newer: a line of a newer Pantheon's version is in it. bad: the lines skipped,
    # as they are in the text (for taking them out of the file once, 2026-12-19). lines: how many it has. -After: how
    # many lines of the file stand before the text (it is the end of a file whose start is known).
    param([string]$Text, [string]$Name, $Serializer, [int]$After = 0)
    $events = New-Object System.Collections.ArrayList; $notes = New-Object System.Collections.ArrayList; $newer = $false
    $bad = New-Object System.Collections.Generic.List[string]
    if ($null -eq $Text) { return @{ events = $events; notes = $notes; newer = $false; bad = $bad; lines = 0 } }
    $n = $After
    foreach ($line in ($Text -split "`n")) {
        $n++
        $l = $line.TrimEnd("`r")
        if (-not $l.Trim()) { continue }
        if ($l.Length -gt $script:EvMaxLine) { [void]$notes.Add("$Name line ${n}: too long to be an event, skipped."); $bad.Add($l); continue }
        $o = $null
        try { $o = $Serializer.DeserializeObject($l) } catch { [void]$notes.Add("$Name line ${n}: not JSON (cut short?), skipped."); $bad.Add($l); continue }
        if (-not ($o -is [Collections.IDictionary]) -or -not $o.ContainsKey('id') -or -not $o.ContainsKey('kind') -or -not $o.ContainsKey('at')) { [void]$notes.Add("$Name line ${n}: not an event, skipped."); $bad.Add($l); continue }
        $v = 0; [void][int]::TryParse([string]$(if ($o.ContainsKey('v')) { $o['v'] } else { '0' }), [ref]$v)
        if ($v -gt $script:EvVersion) { $newer = $true }
        $at = [long]0; [void][long]::TryParse([string]$o['at'], [ref]$at)
        $st = [long]0; if ($o.ContainsKey('sourceTime')) { [void][long]::TryParse([string]$o['sourceTime'], [ref]$st) }
        if ([string]$o['id'] -notmatch '^[0-9a-f]{32}$' -or $at -le 0) { [void]$notes.Add("$Name line ${n}: its id or time is not readable, skipped."); $bad.Add($l); continue }
        # The line's own dictionary is the event (a new one for each took most of the reading time), its fields made sure of.
        $o['v'] = $v; $o['id'] = [string]$o['id']; $o['at'] = $at; $o['kind'] = [string]$o['kind']; $o['sourceTime'] = $st
        $o['source'] = $(if ($o.ContainsKey('source')) { [string]$o['source'] } else { '' })
        if (-not $o.ContainsKey('data')) { $o['data'] = $null }
        $asd = @(); if ($o.ContainsKey('aside') -and $o['aside'] -is [array]) { $asd = $o['aside'] }
        $o['aside'] = $asd
        [void]$events.Add($o)
    }
    return @{ events = $events; notes = $notes; newer = $newer; bad = $bad; lines = $n - $After }
}

function Read-PantheonEventMonth {
    # One month: its events, falling back to the .prev copy when the file cannot be read or holds no event while the
    # copy does. @{ events; notes; newer; fromPrev; bad }.
    # (2026-12-25, memory) A month grows only at its end: its events are kept with the hash of the bytes they came from,
    # and while the file still starts with those bytes only what follows is read. Before, one new mission had the whole
    # month (over 1 MB) read three times and made into objects twice.
    param([string]$Path, $Serializer)
    Import-PantheonEventCode
    $name = [IO.Path]::GetFileName($Path)
    $was = $script:EvMonths[$Path]
    $file = $null; $notes = New-Object System.Collections.ArrayList
    try { $file = Read-PantheonEventFileText -Path $Path -Known $was } catch { [void]$notes.Add((Write-PantheonEventNote ($_.Exception.Message + ' Its last copy is read instead.'))); $file = $null }
    if ($was -and $file -and $file.Same) {
        $r = $was
        if ($file.Tail) {
            $more = ConvertFrom-PantheonEventLines -Text $file.Tail -Name $name -Serializer $Serializer -After ($was.lines - 1)
            $all = New-Object System.Collections.ArrayList (,$was.events); $all.AddRange($more.events)
            $said = New-Object System.Collections.ArrayList (,$was.notes); $said.AddRange($more.notes)
            $skipped = New-Object System.Collections.Generic.List[string] (,$was.bad); $skipped.AddRange($more.bad)
            $r = @{ events = $all; notes = $said; newer = ($was.newer -or $more.newer); bad = $skipped; lines = $was.lines - 1 + $more.lines }
        }
    } else { $r = ConvertFrom-PantheonEventLines -Text $(if ($file) { $file.Tail } else { $null }) -Name $name -Serializer $Serializer }
    # Kept only when it ends with a line end (a cut line at the end could still grow) and every line was an event.
    if ($file -and $r.bad.Count -eq 0 -and $r.events.Count -and $(if ($file.Tail) { $file.Tail.EndsWith("`n") } else { $file.Same })) {
        $r.length = $file.Length; $r.hash = $file.Hash; $script:EvMonths[$Path] = $r
    } else { $script:EvMonths.Remove($Path) }
    foreach ($x in $r.notes) { [void]$notes.Add((Write-PantheonEventNote $x)) }
    if ($r.events.Count -eq 0 -and [IO.File]::Exists($Path + '.prev')) {
        $prevText = $null
        try { $before = Read-PantheonEventFileText -Path ($Path + '.prev'); if ($before) { $prevText = $before.Tail } } catch { [void]$notes.Add((Write-PantheonEventNote $_.Exception.Message)) }
        $p = ConvertFrom-PantheonEventLines -Text $prevText -Name ($name + '.prev') -Serializer $Serializer
        if ($p.events.Count -gt 0) {
            [void]$notes.Add((Write-PantheonEventNote "$name held no readable event; its last copy was read ($($p.events.Count) events)."))
            foreach ($x in $p.notes) { [void]$notes.Add((Write-PantheonEventNote $x)) }
            return @{ events = $p.events; notes = $notes; newer = $p.newer; fromPrev = $true; bad = $p.bad }
        }
    }
    return @{ events = $r.events; notes = $notes; newer = $r.newer; fromPrev = $false; bad = $r.bad }
}

function Get-PantheonEventsStamp {
    # The month files' sizes and times of writing: the same text, the same events.
    param($Settings, [string]$Key)
    $dir = Get-PantheonEventsDir -Settings $Settings -Key $Key
    if (-not [IO.Directory]::Exists($dir)) { return 'none' }
    return (@(Get-ChildItem -LiteralPath $dir -Filter '*.jsonl' | Where-Object { $_.Name -match '^\d{4}-\d\d\.jsonl$' } | Sort-Object Name | ForEach-Object { $_.Name + ':' + $_.Length + ':' + $_.LastWriteTimeUtc.Ticks }) -join '|')
}

function Read-PantheonAccountEvents {
    # Every event of an account, by when its data was made (then when observed), with what was skipped:
    # @{ events; notes }. -Kinds, -Since, -Before (by sourceTime, else at) narrow it. Kept in memory while the files
    # are the same.
    param($Settings, [string]$Key, [string[]]$Kinds = @(), [long]$Since = 0, [long]$Before = 0)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return @{ events = @(); notes = @('Not an account key.') } }
    $stamp = Get-PantheonEventsStamp -Settings $Settings -Key $Key
    $ck = (Get-PantheonAccountsRoot -Settings $Settings) + '|' + $Key
    $all = $null; $notes = @()
    $script:EvCacheUsedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($script:EvCache.ContainsKey($ck) -and $script:EvCache[$ck].stamp -ceq $stamp) { $all = $script:EvCache[$ck].events; $notes = $script:EvCache[$ck].notes }
    else {
        $list = New-Object System.Collections.ArrayList; $nl = New-Object System.Collections.ArrayList; $seen = @{}
        $dir = Get-PantheonEventsDir -Settings $Settings -Key $Key
        if ([IO.Directory]::Exists($dir)) {
            $ser = New-PantheonSerializer
            foreach ($f in @(Get-ChildItem -LiteralPath $dir -Filter '*.jsonl' | Where-Object { $_.Name -match '^\d{4}-\d\d\.jsonl$' } | Sort-Object Name)) {
                $m = Read-PantheonEventMonth -Path $f.FullName -Serializer $ser
                foreach ($x in $m.notes) { [void]$nl.Add($x) }
                if ($m.newer) { [void]$nl.Add("$($f.Name) holds events of a newer Pantheon: read as far as this one knows them, and never written by it.") }
                foreach ($e in $m.events) { if (-not $seen.ContainsKey($e.id)) { $seen[$e.id] = 1; [void]$list.Add($e) } }
            }
        }
        Import-PantheonEventCode
        $all = [Pantheon.EventLog]::Order($list)
        $notes = @($nl)
        $script:EvCache[$ck] = @{ stamp = $stamp; events = $all; notes = $notes }
    }
    $out = $all
    if ($Kinds.Count) { $out = @($out | Where-Object { $Kinds -contains $_.kind }) }
    if ($Since -gt 0 -or $Before -gt 0) {
        $out = @($out | Where-Object { $t = $(if ([long]$_.sourceTime -gt 0) { [long]$_.sourceTime } else { [long]$_.at }); ($Since -le 0 -or $t -ge $Since) -and ($Before -le 0 -or $t -lt $Before) })
    }
    return @{ events = @($out); notes = @($notes) }
}

function Save-PantheonEventMonthText {
    # Puts -Text in the month file's place, whole or not at all, its last copy kept as .prev. Throws when it could not
    # (the file is then as it was). -Add: only lines to put after those the file has; a file that does not end as this
    # module ends it (one line end) is then read and written whole.
    param([string]$Path, [string]$Text, [switch]$Add)
    $dir = Split-Path $Path
    if (-not [IO.Directory]::Exists($dir)) { [void][IO.Directory]::CreateDirectory($dir) }
    $part = $Path + '.' + [guid]::NewGuid().ToString('N') + '.part'
    $moved = $false; $why = ''
    try {
        Import-PantheonEventCode
        $grown = $Add -and [IO.File]::Exists($Path) -and [Pantheon.EventFile]::CopyAndAdd($Path, $part, $Text)
        if (-not $grown) {
            if ($Add) { $has = Read-PantheonEventFileText -Path $Path; if ($has -and $has.Tail.Trim()) { $Text = $has.Tail.TrimEnd("`r", "`n") + "`n" + $Text } }
            $bytes = $script:EvUtf8.GetBytes($Text)
            $stream = New-Object IO.FileStream($part, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
            try { $stream.Write($bytes, 0, $bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
        }
        $firstWrite = -not [IO.File]::Exists($Path)
        if (-not $firstWrite) { [IO.File]::Copy($Path, $Path + '.prev', $true) }
        for ($try = 1; $try -le $script:EvTries -and -not $moved; $try++) {
            try { [Microsoft.VisualBasic.FileIO.FileSystem]::MoveFile($part, $Path, $true); $moved = $true }
            catch { $why = $_.Exception.GetBaseException().GetType().Name; if ($try -lt $script:EvTries) { Start-Sleep -Milliseconds $script:EvWaitMs } }
        }
        # (2026-12-19, dry run) A month's first write gets its .prev too: a file damaged before its second write had none.
        if ($moved -and $firstWrite) { try { [IO.File]::WriteAllBytes($Path + '.prev', $bytes) } catch { [void](Write-PantheonEventNote "The last copy of $([IO.Path]::GetFileName($Path)) could not be made.") } }
    } catch { $why = $_.Exception.GetBaseException().GetType().Name }
    finally { if (-not $moved) { try { if ([IO.File]::Exists($part)) { [IO.File]::Delete($part) } } catch { [void](Write-PantheonEventNote "A part file was left beside $([IO.Path]::GetFileName($Path)).") } } }
    if (-not $moved) { throw "The event file $([IO.Path]::GetFileName($Path)) could not be written ($why). It was left as it was." }
}

function Get-PantheonEventLockId {
    # The event log's lock name: 24 hex of SHA-1 over the folder's full path, lower-cased (Windows paths ignore case).
    param([string]$Dir)
    $full = [IO.Path]::GetFullPath($Dir).TrimEnd('\').ToLowerInvariant()
    $sha = New-Object System.Security.Cryptography.SHA1Managed
    try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($full))).Replace('-', '').Substring(0, 24)) } finally { $sha.Dispose() }
}

function Add-PantheonAccountEvents {
    # Appends the events not in the log yet (by id). Lines already there are kept as they are. Returns
    # @{ ok; added; known; problems; notes (what reading the months found: lines skipped, a last copy read) }. One
    # writer at a time per account.
    # -Repair: months (yyyy-mm) to look at even with no event for them: a month with lines that cannot be read is
    # written again without them (they are kept in <month>.jsonl.bad), so a cut line is told once, not on every sync.
    param($Settings, [string]$Key, $Events, [string[]]$Repair = @())
    $out = @{ ok = $true; added = 0; known = 0; problems = @(); notes = @() }
    if ($Key -notmatch '^[0-9a-f]{64}$') { $out.ok = $false; $out.problems = @('Not an account key.'); return $out }
    $byMonth = @{}
    foreach ($e in @($Events | Where-Object { $_ })) {
        $m = Get-PantheonEventMonth -SourceTime ([long]$e.sourceTime) -At ([long]$e.at)
        if (-not $byMonth.ContainsKey($m)) { $byMonth[$m] = New-Object System.Collections.ArrayList }
        [void]$byMonth[$m].Add($e)
    }
    foreach ($m in @($Repair)) { if ($m -match '^\d{4}-\d\d$' -and -not $byMonth.ContainsKey($m)) { $byMonth[$m] = New-Object System.Collections.ArrayList } }
    if ($byMonth.Count -eq 0) { return $out }
    Add-Type -AssemblyName Microsoft.VisualBasic
    $dir = Get-PantheonEventsDir -Settings $Settings -Key $Key
    # (0.1.89, suite isolation) The lock is named by the log's own folder, not by the account key alone: one writer at a
    # time per event log (the helper's background sync, a page's sync and the tests share a folder, so they share it),
    # and none waits for another data folder's log of an account with the same key (test runs side by side in other
    # worktrees all use the same made-up accounts; a writer waiting 10 s for one of those gave up).
    $mutex = New-Object Threading.Mutex($false, ('Local\PantheonEvents-' + (Get-PantheonEventLockId -Dir $dir)))
    $held = $false
    try {
        try { $held = $mutex.WaitOne(10000) } catch [Threading.AbandonedMutexException] { $held = $true }
        if (-not $held) { $out.ok = $false; $out.problems = @((Write-PantheonEventNote 'Another writer held the event log for 10 s; nothing was added this time.')); return $out }
        $ser = New-PantheonSerializer
        $problems = New-Object System.Collections.ArrayList; $readNotes = New-Object System.Collections.ArrayList
        foreach ($m in @($byMonth.Keys | Sort-Object)) {
            $path = Join-Path $dir ($m + '.jsonl')
            $month = Read-PantheonEventMonth -Path $path -Serializer $ser
            foreach ($x in @($month.notes)) { if ($x) { [void]$readNotes.Add([string]$x) } }
            if ($month.newer) { [void]$problems.Add((Write-PantheonEventNote "$m.jsonl holds events of a newer Pantheon; this one does not write it ($($byMonth[$m].Count) events not added).")); continue }
            $ids = @{}; foreach ($x in $month.events) { $ids[$x.id] = 1 }
            $new = New-Object System.Collections.Generic.List[string]
            foreach ($e in $byMonth[$m]) {
                if ($ids.ContainsKey([string]$e.id)) { $out.known++; continue }
                $ids[[string]$e.id] = 1
                try { $new.Add($ser.Serialize($e)) } catch { [void]$problems.Add((Write-PantheonEventNote "A $($e.kind) event could not be written as JSON and was left out: $($_.Exception.Message)")) }
            }
            $badLines = @($month.bad)
            if ($new.Count -eq 0 -and $badLines.Count -eq 0) { continue }
            # The file's own text is kept byte for byte, but for the lines that cannot be read (2026-12-19, second dry
            # run): those are taken out and kept in <month>.jsonl.bad. From its .prev copy when that is what was read.
            # (2026-12-25, memory) The usual case, only new lines: they are added to a copy of the file, which is not read.
            if ($badLines.Count -eq 0 -and -not $month.fromPrev) {
                try { Save-PantheonEventMonthText -Path $path -Text (($new.ToArray() -join "`n") + "`n") -Add; $out.added += $new.Count }
                catch { [void]$problems.Add((Write-PantheonEventNote $_.Exception.Message)) }
                continue
            }
            $old = $null
            try { $has = Read-PantheonEventFileText -Path $path; if ($has) { $old = $has.Tail } } catch { $old = $null }   # (reading the month above has told of it)
            if ($month.fromPrev) { try { $has = Read-PantheonEventFileText -Path ($path + '.prev'); $old = $(if ($has) { $has.Tail } else { $null }) } catch { [void](Write-PantheonEventNote "The last copy of $m.jsonl could not be read again; the file's own text is kept.") } }
            if ($old -and $badLines.Count) {
                $badSet = New-Object 'System.Collections.Generic.HashSet[string]' (,[string[]]$badLines)
                $old = ((@($old -split "`n") | Where-Object { -not $badSet.Contains($_.TrimEnd("`r")) }) -join "`n")
                try { [IO.File]::AppendAllText($path + '.bad', (($badLines -join "`n") + "`n"), $script:EvUtf8) }
                catch { [void]$problems.Add((Write-PantheonEventNote "The unreadable lines of $m.jsonl could not be kept aside ($($_.Exception.GetBaseException().GetType().Name)); the file was left as it was.")); continue }
                [void]$readNotes.Add((Write-PantheonEventNote "$($badLines.Count) unreadable lines were taken out of $m.jsonl and kept in $m.jsonl.bad."))
            }
            $parts = New-Object System.Collections.Generic.List[string]
            if ($old -and $old.Trim()) { $parts.Add($old.TrimEnd("`r", "`n")) }
            foreach ($x in $new) { $parts.Add($x) }
            $text = $(if ($parts.Count) { ($parts.ToArray() -join "`n") + "`n" } else { '' })
            try { Save-PantheonEventMonthText -Path $path -Text $text; $out.added += $new.Count }
            catch { [void]$problems.Add((Write-PantheonEventNote $_.Exception.Message)) }
        }
        $out.problems = @($problems); $out.notes = @($readNotes)
        if ($problems.Count) { $out.ok = $false }
    } finally { if ($held) { try { $mutex.ReleaseMutex() } catch { [void](Write-PantheonEventNote 'The event log''s lock could not be let go.') } }; $mutex.Dispose() }
    return $out
}

# ---------------------------------------------------------------------------------------------------------------
# Facts and change sets

function ConvertTo-PantheonEventLong {
    # A number as a whole number; $null when it is not one (never a crash, never NaN).
    param($Value)
    if ($null -eq $Value -or $Value -is [bool]) { return $null }
    $d = 0.0
    if (-not [double]::TryParse([string]$Value, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$d)) { return $null }
    if ([double]::IsNaN($d) -or [double]::IsInfinity($d) -or [Math]::Abs($d) -gt 9e15) { return $null }
    return [long][Math]::Floor($d)
}

function Test-PantheonEventHas {
    # Whether a dictionary holds a key, whatever its kind (an ordered one has Contains only; the serializer's and a
    # hashtable ContainsKey).
    param($Dict, [string]$Name)
    if ($Dict -is [Collections.Specialized.OrderedDictionary]) { return $Dict.Contains($Name) }
    return $Dict.ContainsKey($Name)
}

function Get-PantheonEventField {
    # A field of a dictionary or an object; $null when it has none.
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [Collections.IDictionary]) { if ((Test-PantheonEventHas $Object $Name)) { return $Object[$Name] }; return $null }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function Get-PantheonInventoryFacts {
    # An inventory copy's facts: its summary's keys and the ones the record needs that the summary does not keep
    # (mastery XP by type, star chart nodes, syndicate ranks). @{ facts (hashtable); aside }.
    param($Inventory)
    $aside = New-Object System.Collections.ArrayList
    if (-not ($Inventory -is [Collections.IDictionary])) { return @{ facts = @{}; aside = @(@{ part = 'inventory'; reason = 'not an object' }) } }
    $facts = @{}
    try { $sum = Get-PantheonInventorySummary -Inventory $Inventory; foreach ($k in $sum.Keys) { $facts[[string]$k] = $sum[$k] } }
    catch { [void]$aside.Add(@{ part = 'summary'; reason = (Write-PantheonEventNote ('The inventory summary could not be made: ' + $_.Exception.Message)) }) }
    $bad = 0
    if ((Test-PantheonEventHas $Inventory 'XPInfo')) {
        foreach ($x in @($Inventory['XPInfo'])) {
            if (-not ($x -is [Collections.IDictionary])) { $bad++; continue }
            $t = $x['ItemType']; $raw = $x['XP']; $v = $(if ($raw -is [int] -or $raw -is [long]) { [long]$raw } else { ConvertTo-PantheonEventLong $raw })
            if (-not ($t -is [string]) -or $t -notmatch '^/[A-Za-z0-9_/]{1,200}$' -or $null -eq $v) { $bad++; continue }
            $k = 'mxp|' + $t; if (-not $facts.ContainsKey($k) -or $v -gt $facts[$k]) { $facts[$k] = $v }
        }
    }
    if ((Test-PantheonEventHas $Inventory 'Missions')) {
        foreach ($m in @($Inventory['Missions'])) {
            if (-not ($m -is [Collections.IDictionary])) { $bad++; continue }
            $t = $m['Tag']
            if (-not ($t -is [string]) -or $t -notmatch '^[A-Za-z0-9_]{1,80}$') { $bad++; continue }
            $raw = $m['Completes']; $c = $(if ($raw -is [int] -or $raw -is [long]) { [long]$raw } else { ConvertTo-PantheonEventLong $raw }); if ($null -eq $c) { $c = 0 }
            $facts['node|' + $t] = $c
            $raw = $m['Tier']; if ($null -ne $raw) { $tier = ConvertTo-PantheonEventLong $raw; if ($tier) { $facts['tier|' + $t] = $tier } }
        }
    }
    if ((Test-PantheonEventHas $Inventory 'Affiliations')) {
        foreach ($a in @($Inventory['Affiliations'])) {
            if (-not ($a -is [Collections.IDictionary])) { $bad++; continue }
            $t = $a['Tag']
            if (-not ($t -is [string]) -or $t -notmatch '^[A-Za-z0-9_]{1,80}$') { $bad++; continue }
            $ti = ConvertTo-PantheonEventLong $a['Title']; if ($null -ne $ti) { $facts['title|' + $t] = $ti }
        }
    }
    # The weekly and daily records the log lays over the copy (plan 43): the Descendia's floor per mode and week (by the
    # week's end, unix ms), the sortie and Archon Hunt runs done ("<node>_<id>"), each periodic mission's last completion.
    foreach ($d in @($Inventory['DescentRewards'])) {
        if (-not ($d -is [Collections.IDictionary])) { continue }
        $cat = [string]$d['Category']; $exp = Get-PantheonEventDateMs $d['Expiry']; $fl = ConvertTo-PantheonEventLong $d['FloorClaimed']
        if ($cat -notmatch '^DM_COH_(NORMAL|HARD)$' -or -not $exp) { $bad++; continue }
        $facts['descent|' + $cat + '|' + $exp] = $(if ($null -ne $fl) { $fl } else { 0 })
    }
    foreach ($id in @($Inventory['CompletedSorties'])) { if ($id -is [string] -and $id -match '^[A-Za-z0-9_]+_[0-9a-f]{24}$') { $facts['sortie|' + $id] = 1 } }
    foreach ($pm in @($Inventory['PeriodicMissionCompletions'])) {
        if (-not ($pm -is [Collections.IDictionary])) { continue }
        $tag = $pm['tag']; if ($null -eq $tag) { $tag = $pm['Tag'] }
        $dt = $pm['date']; if ($null -eq $dt) { $dt = $pm['Date'] }
        $ms = Get-PantheonEventDateMs $dt
        if (-not ($tag -is [string]) -or $tag -notmatch '^[A-Za-z0-9_]{1,40}$' -or -not $ms) { $bad++; continue }
        $facts['periodic|' + $tag] = $ms
    }
    if ($bad) { [void]$aside.Add(@{ part = 'entries'; reason = "$bad entries of XPInfo, Missions, Affiliations or the weekly records had no readable type, tag, time or number" }) }
    return @{ facts = $facts; aside = @($aside) }
}

function Get-PantheonEventDateMs {
    # A time as the game's files write it ({ $date: { $numberLong } }, { $date: n }, or a number of ms) -> unix ms, or 0.
    param($Value)
    $v = $Value
    if ($v -is [Collections.IDictionary]) { $v = $v['$date']; if ($v -is [Collections.IDictionary]) { $v = $v['$numberLong'] } }
    $n = ConvertTo-PantheonEventLong $v
    if ($null -eq $n -or $n -le 0) { return [long]0 }
    return [long]$n
}

function Get-PantheonProfileFacts {
    # DE's profile as kept (source-de-profile.json) as facts, in the inventory's names where the two hold the same
    # thing (cur:PlayerLevel, mxp|, standing|, title|, node|, tier|), with DE's own (loadout|, stat|). @{ facts; aside }.
    param($Profile)
    $aside = New-Object System.Collections.ArrayList
    if ($null -eq $Profile) { return @{ facts = @{}; aside = @(@{ part = 'profile'; reason = 'none' }) } }
    $facts = @{}; $bad = 0
    $mr = ConvertTo-PantheonEventLong (Get-PantheonEventField $Profile 'masteryRank'); if ($null -ne $mr) { $facts['cur:PlayerLevel'] = $mr }
    foreach ($x in @(Get-PantheonEventField $Profile 'mastered')) {
        if ($null -eq $x) { continue }
        $t = Get-PantheonEventField $x 'item'; $v = ConvertTo-PantheonEventLong (Get-PantheonEventField $x 'xp')
        if (-not ($t -is [string]) -or $t -notmatch '^/[A-Za-z0-9_/]{1,200}$' -or $null -eq $v) { $bad++; continue }
        $k = 'mxp|' + $t; if (-not $facts.ContainsKey($k) -or $v -gt $facts[$k]) { $facts[$k] = $v }
    }
    foreach ($a in @(Get-PantheonEventField $Profile 'standing')) {
        if ($null -eq $a) { continue }
        $t = Get-PantheonEventField $a 'tag'
        if (-not ($t -is [string]) -or $t -notmatch '^[A-Za-z0-9_]{1,80}$') { $bad++; continue }
        $s = ConvertTo-PantheonEventLong (Get-PantheonEventField $a 'standing'); if ($null -ne $s) { $facts['standing|' + $t] = $s }
        $ti = ConvertTo-PantheonEventLong (Get-PantheonEventField $a 'title'); if ($null -ne $ti) { $facts['title|' + $t] = $ti }
    }
    foreach ($m in @(Get-PantheonEventField $Profile 'missions')) {
        if ($null -eq $m) { continue }
        $t = Get-PantheonEventField $m 'tag'
        if (-not ($t -is [string]) -or $t -notmatch '^[A-Za-z0-9_]{1,80}$') { $bad++; continue }
        $c = ConvertTo-PantheonEventLong (Get-PantheonEventField $m 'completes'); if ($null -eq $c) { $c = 0 }
        $facts['node|' + $t] = $c
        $tier = ConvertTo-PantheonEventLong (Get-PantheonEventField $m 'tier'); if ($tier) { $facts['tier|' + $t] = $tier }
    }
    $lo = Get-PantheonEventField $Profile 'loadout'
    if ($null -ne $lo) {
        foreach ($slot in 'suits', 'primary', 'secondary', 'melee') {
            $list = @(Get-PantheonEventField $lo $slot | Where-Object { $_ -is [string] -and $_ -match '^/[A-Za-z0-9_/]{1,200}$' })
            if ($list.Count) { $facts['loadout|' + $slot] = ($list -join ',') }
        }
    }
    $st = Get-PantheonEventField $Profile 'stats'
    if ($null -ne $st) {
        $names = $(if ($st -is [Collections.IDictionary]) { @($st.Keys) } else { @($st.PSObject.Properties | ForEach-Object { $_.Name }) })
        foreach ($n in $names) {
            if ([string]$n -notmatch '^[A-Za-z0-9_]{1,60}$') { $bad++; continue }
            $v = ConvertTo-PantheonEventLong (Get-PantheonEventField $st ([string]$n)); if ($null -ne $v) { $facts['stat|' + $n] = $v }
        }
    }
    if ($bad) { [void]$aside.Add(@{ part = 'entries'; reason = "$bad entries of DE's profile had no readable item, tag or number" }) }
    return @{ facts = $facts; aside = @($aside) }
}

function Compare-PantheonFacts {
    # The change set from -Old to -New (both fact hashtables): @{ set; unset }. -Pattern: a regex a fact's name must
    # match to be looked at (the others are left alone).
    param([hashtable]$Old, [hashtable]$New, [string]$Pattern = '')
    $set = [ordered]@{}; $unset = New-Object System.Collections.ArrayList
    # (Only what changed is put in order: ordering all 3,000 names first was most of this function's garbage.)
    $changed = @(foreach ($k in $New.Keys) { if ((-not $Old.ContainsKey($k) -or [string]$Old[$k] -cne [string]$New[$k]) -and (-not $Pattern -or $k -match $Pattern)) { $k } })
    foreach ($k in @($changed | Sort-Object)) { $set[$k] = $New[$k] }
    $gone = @(foreach ($k in $Old.Keys) { if (-not $New.ContainsKey($k) -and (-not $Pattern -or $k -match $Pattern)) { $k } })
    foreach ($k in @($gone | Sort-Object)) { [void]$unset.Add($k) }
    return @{ set = $set; unset = @($unset) }
}

function Get-PantheonEventView {
    # A source's view of the account's facts, made by replaying its change sets in order (import: every inventory
    # copy's; de-read: DE's). -Events: the events to replay (default: the account's). -Upto: only those made by then.
    # @{ facts; at (sourceTime of the last); count }.
    param($Settings, [string]$Key, [string]$Kind = 'import', $Events = $null, [long]$Upto = 0)
    if ($null -eq $Events) { $Events = (Read-PantheonAccountEvents -Settings $Settings -Key $Key -Kinds @($Kind)).events }
    # In order of when the data was made, then observed; of two from the same moment a whole view first, so the change
    # set made beside it (an inventory copy's facts the history does not keep) is laid over it, not wiped by it.
    # (2026-12-25, memory) Done by helper\PantheonEvents.cs: the same steps here made some 35 MB of garbage at each asking.
    Import-PantheonEventCode
    $v = [Pantheon.EventLog]::Replay(@($Events), $Kind, $Upto, @{})
    return @{ facts = $v.Facts; at = $v.At; count = $v.Count }
}

# ---------------------------------------------------------------------------------------------------------------
# From the account's stores to events (the backfill and the keeping up to date are one function)

function Read-PantheonEventJsonLines {
    # A .jsonl store's lines as objects; a line that is not JSON is skipped and counted. @{ items; bad; lines }.
    # -Skip: so many lines at the start are passed over unread (counted in lines), but for those that hold one of -Also.
    param([string]$Path, [int]$Skip = 0, [string[]]$Also = @())
    $items = New-Object System.Collections.ArrayList; $bad = 0
    if (-not [IO.File]::Exists($Path)) { return @{ items = $items; bad = 0; lines = 0 } }
    $ser = New-PantheonSerializer
    $count = 0; $reader = $null
    try {
        # (2026-12-25, memory) Line by line: the ledger read whole took its size in memory several times over.
        $reader = New-Object IO.StreamReader($Path, $script:EvUtf8)
        while ($null -ne ($l = $reader.ReadLine())) {
            $t = $l.Trim(); if (-not $t) { continue }
            $count++
            if ($count -le $Skip) {
                $asked = $false; foreach ($a in $Also) { if ($t.Contains($a)) { $asked = $true; break } }
                if (-not $asked) { continue }
            }
            try { [void]$items.Add($ser.DeserializeObject($t)) } catch { $bad++ }
        }
    } catch { [void](Write-PantheonEventNote "$([IO.Path]::GetFileName($Path)) could not be read: $($_.Exception.GetBaseException().GetType().Name)"); return @{ items = (New-Object System.Collections.ArrayList); bad = 1; lines = 0 } }
    finally { if ($reader) { $reader.Dispose() } }
    return @{ items = $items; bad = $bad; lines = $count }
}

function Read-PantheonEventJsonFile {
    # A store's JSON (dictionaries), $null when not there or not readable (with a note, and its .prev copy tried).
    param([string]$Path)
    foreach ($p in @($Path, ($Path + '.prev'))) {
        if (-not [IO.File]::Exists($p)) { continue }
        try { return (New-PantheonSerializer).DeserializeObject([IO.File]::ReadAllText($p, $script:EvUtf8)) }
        catch { [void](Write-PantheonEventNote "$([IO.Path]::GetFileName($p)) could not be read as JSON; skipped.") }
    }
    return $null
}

function Get-PantheonHistoryEvents {
    # The account history (one record per inventory read): an import event each (its change set), and an invigoration
    # event for each Warframe it says was invigorated. -After: only records written after that time (their file names).
    param([string]$Dir, [long]$After = 0)
    $out = New-Object System.Collections.ArrayList
    $hdir = Join-Path $Dir 'history'
    if (-not [IO.Directory]::Exists($hdir)) { return @() }
    foreach ($f in @(Get-ChildItem -LiteralPath $hdir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d{1,15}$' -and [long]$_.BaseName -gt $After } | Sort-Object { [long]$_.BaseName })) {
        $r = Read-PantheonEventJsonFile -Path $f.FullName
        if (-not ($r -is [Collections.IDictionary])) { [void](Write-PantheonEventNote "history\$($f.Name) is not a history record; skipped."); continue }
        $at = ConvertTo-PantheonEventLong (Get-PantheonEventField $r 'at'); if (-not $at) { $at = [long]$f.BaseName }
        $st = ConvertTo-PantheonEventLong (Get-PantheonEventField $r 'sourceTime'); if ($null -eq $st) { $st = 0 }
        $src = [string](Get-PantheonEventField $r 'source'); if ($src -notmatch '^[a-z-]{1,20}$') { $src = 'json' }
        $set = [ordered]@{}; $bad = 0
        $ch = Get-PantheonEventField $r 'changes'
        if ($ch -is [Collections.IDictionary]) {
            foreach ($k in $ch.Keys) {
                $pair = @($ch[$k])
                $v = $(if ($pair.Count -ge 2) { ConvertTo-PantheonEventLong $pair[1] } else { $null })
                if ($null -eq $v) { $bad++; continue }
                $set[[string]$k] = $v
            }
        }
        $data = [ordered]@{ full = [bool](Get-PantheonEventField $r 'first'); set = $set; unset = @() }
        $lo = Get-PantheonEventField $r 'loadout'; if ($null -ne $lo) { $data.loadout = $lo }
        $aside = @(); if ($bad) { $aside = @(@{ part = 'changes'; reason = "$bad changes had no readable new value" }) }
        $e = New-PantheonAccountEvent -Kind 'import' -Source $src -At $at -SourceTime $st -Identity ('history:' + $at) -Data $data -Aside $aside
        if ($e) { [void]$out.Add($e) }
        $inv = Get-PantheonEventField $r 'invigorated'
        if ($inv -is [Collections.IDictionary]) {
            foreach ($frame in $inv.Keys) {
                $end = ConvertTo-PantheonEventLong $inv[$frame]
                if ([string]$frame -notmatch '^/[A-Za-z0-9_/]{1,200}$' -or -not $end) { continue }
                $e2 = New-PantheonAccountEvent -Kind 'invigoration' -Source $src -At $at -SourceTime $st -Identity ([string]$frame + '|' + $end) -Data ([ordered]@{ frame = [string]$frame; until = $end })
                if ($e2) { [void]$out.Add($e2) }
            }
        }
    }
    return @($out)
}

function Select-PantheonCurrentMissions {
    # (2026-12-26) The events with each mission once, by its newest event, and without the records another mission's
    # replaced (see the top); every other event as it is, in the same order. A plain loop: thousands of events.
    param($Events)
    $rev = @{}; $any = $false
    foreach ($e in $Events) {
        if (-not ($e -is [Collections.IDictionary]) -or [string]$e['kind'] -ne 'ee-mission') { continue }
        $d = $e['data']; if (-not ($d -is [Collections.IDictionary])) { continue }
        if ($d['replaced']) { $any = $true }
        $n = $d['rev']; if ($n -is [int] -or $n -is [long]) { $any = $true; $id = [string]$d['id']; if ([long]$n -gt [long]$rev[$id]) { $rev[$id] = [long]$n } }
    }
    if (-not $any) { return @($Events) }
    $out = New-Object System.Collections.ArrayList
    foreach ($e in $Events) {
        if ($e -is [Collections.IDictionary] -and [string]$e['kind'] -eq 'ee-mission' -and $e['data'] -is [Collections.IDictionary]) {
            $d = $e['data']; if ($d['replaced'] -or [long]$d['rev'] -lt [long]$rev[[string]$d['id']]) { continue }
        }
        [void]$out.Add($e)
    }
    return $out.ToArray()
}

function Test-PantheonMissionRowReplaced {
    # Whether a ledger line (a dictionary) is marked as replaced by another mission's record.
    param($M)
    foreach ($c in @($M['checks'])) { if ($c -is [Collections.IDictionary] -and [string]$c['rule'] -eq 'orphan' -and [string]$c['action'] -eq 'replaced') { return $true } }
    return $false
}

function Get-PantheonReplacedMissions {
    # The ids of the ledger's records marked as replaced (Pantheon.EeLog.psm1), read from the lines' text: no line is
    # taken apart, so an ordinary sync stays quick.
    param([string]$Path)
    $ids = New-Object System.Collections.ArrayList; $reader = $null
    if (-not [IO.File]::Exists($Path)) { return @() }
    try {
        $reader = New-Object IO.StreamReader($Path, $script:EvUtf8)
        while ($null -ne ($l = $reader.ReadLine())) {
            if (-not $l.Contains('"replaced"')) { continue }
            if ($l -match '"action"\s*:\s*"replaced"' -and $l -match '^\s*\{\s*"id"\s*:\s*"([0-9]{1,15}-[0-9]{1,15})"') { [void]$ids.Add($Matches[1]) }
        }
    } catch { [void](Write-PantheonEventNote "$([IO.Path]::GetFileName($Path)) could not be read for replaced missions: $($_.Exception.GetBaseException().GetType().Name)") }
    finally { if ($reader) { $reader.Dispose() } }
    return $ids.ToArray()
}

function Get-PantheonMissionEvent {
    # One mission of the ledger as an event: what the record and the timeline need of it (the ledger keeps the rest).
    # ($M: a ledger line as the serializer reads it, a dictionary: read by index, a missing field is $null.)
    # $null for a mission still running (no end yet: it is added once it has ended, so the event never changes).
    # (2026-12-19, dry run: 30 of 363 real missions had no endedAt, all with a duration) With no end, the end is worked
    # out from its start and duration, else its outcome's time, and marked endEstimated; with neither it is left out.
    # -Rev: the mission has an event already, and this one counts instead of it (see the top).
    param($M, [int]$Rev = 0)
    if (-not ($M -is [Collections.IDictionary])) { return $null }
    $id = [string]$M['id']
    $start = ConvertTo-PantheonEventLong $M['startedAt']
    $end = ConvertTo-PantheonEventLong $M['endedAt']
    $estimated = $false
    if (-not $end -and $start) {
        $dur = ConvertTo-PantheonEventLong $M['durationMs']; $oat = ConvertTo-PantheonEventLong $M['outcomeAt']
        if ($null -ne $dur -and $dur -gt 0) { $end = $start + $dur; $estimated = $true }
        elseif ($oat -and $oat -ge $start) { $end = $oat; $estimated = $true }
    }
    if ($id -notmatch '^[0-9]{1,15}-[0-9]{1,15}$' -or -not $start -or -not $end) { return $null }
    $used = New-Object System.Collections.ArrayList
    foreach ($u in @($M['used'])) {
        if (-not ($u -is [Collections.IDictionary])) { continue }
        $iid = [string]$u['itemId']; $xp = ConvertTo-PantheonEventLong $u['xp']
        if ($iid -match '^[0-9a-f]{24}$' -and $null -ne $xp) { [void]$used.Add([ordered]@{ itemId = $iid; slot = [string]$u['slot']; xp = $xp; type = $u['itemType'] }) }
    }
    $jobs = New-Object System.Collections.ArrayList
    foreach ($j in @($M['jobs'])) {
        if (-not ($j -is [Collections.IDictionary])) { continue }
        $syn = [string]$j['syndicate']; $stand = ConvertTo-PantheonEventLong $j['standing']
        # (step 4) hub: the open world it was played in, which names whose standing it gave (events before 2026-12-19 have none)
        $hub = [string]$j['hub']; if ($hub -notmatch '^[A-Za-z0-9_]{1,60}$') { $hub = $null }
        if ($syn -and $null -ne $stand) { [void]$jobs.Add([ordered]@{ syndicate = $syn; standing = $stand; name = [string]$j['name']; hub = $hub }) }
    }
    $data = [ordered]@{ id = $id; node = $M['node']; name = $M['name']; planet = $M['planet']
        missionType = $M['missionType']; kind = $M['kind']; outcome = $M['outcome']
        startedAt = $start; endedAt = $end; durationMs = (ConvertTo-PantheonEventLong $M['durationMs']); steelPath = $M['steelPath']
        used = @($used); jobs = @($jobs); periodic = $M['periodic'] }
    if ($estimated) { $data.endEstimated = $true }
    if ($Rev -gt 0) { $data.rev = $Rev }
    if (Test-PantheonMissionRowReplaced -M $M) { $data.replaced = $true }
    return (New-PantheonAccountEvent -Kind 'ee-mission' -Source 'eelog' -At $end -SourceTime $start -Identity $(if ($Rev -gt 0) { "$id|$Rev" } else { $id }) -Data $data)
}

function Get-PantheonSessionEvents {
    # The EE.log sessions' trades, Descendia checkpoints and vendor purchases (kept 50 sessions deep: what is in the
    # log stays there after the sessions go).
    param($Settings, [string]$Key)
    $out = New-Object System.Collections.ArrayList
    $sessions = @()
    try { $sessions = @(Get-PantheonEeSessionsForAccount -Settings $Settings -Key $Key -Limit 50) } catch { [void](Write-PantheonEventNote "The EE.log sessions could not be read: $($_.Exception.Message)"); return @() }
    foreach ($s in $sessions) {
        foreach ($t in @(Get-PantheonEeField $s 'trades' | Where-Object { $_ })) {
            $done = ConvertTo-PantheonEventLong (Get-PantheonEeField $t 'doneAt')
            if ((Get-PantheonEeField $t 'outcome') -ne 'done' -or -not $done) { continue }
            $got = ConvertTo-PantheonEventLong (Get-PantheonEeField $t 'platinumGot'); $gave = ConvertTo-PantheonEventLong (Get-PantheonEeField $t 'platinumGave')
            $e = New-PantheonAccountEvent -Kind 'ee-trade' -Source 'eelog' -At $done -SourceTime $done -Identity ('trade:' + $done + '|' + $got + '|' + $gave) -Data ([ordered]@{ doneAt = $done; platinumGot = $(if ($got) { $got } else { 0 }); platinumGave = $(if ($gave) { $gave } else { 0 }) })
            if ($e) { [void]$out.Add($e) }
        }
        foreach ($c in @(Get-PantheonEeField $s 'checkpoints' | Where-Object { $_ })) {
            $at = ConvertTo-PantheonEventLong (Get-PantheonEeField $c 'at'); $fl = ConvertTo-PantheonEventLong (Get-PantheonEeField $c 'floor'); $sp = Get-PantheonEeField $c 'steelPath'
            if (-not $at -or $null -eq $fl -or $null -eq $sp) { continue }
            $e = New-PantheonAccountEvent -Kind 'ee-checkpoint' -Source 'eelog' -At $at -SourceTime $at -Identity ('checkpoint:' + $at + '|' + $fl) -Data ([ordered]@{ at = $at; floor = $fl; steelPath = [bool]$sp })
            if ($e) { [void]$out.Add($e) }
        }
        foreach ($p in @(Get-PantheonEeField $s 'purchases' | Where-Object { $_ })) {
            $at = ConvertTo-PantheonEventLong (Get-PantheonEeField $p 'at'); $item = [string](Get-PantheonEeField $p 'item'); $name = [string](Get-PantheonEeField $p 'name')
            if ($item -notmatch '^/Lotus/(?:Types/)?StoreItems/[A-Za-z0-9_/]+$') { $item = '' }
            if (-not $at -or (-not $item -and -not $name)) { continue }
            # (2026-12-27) Confirmed a moment ago and not seen to finish: the log was read in between. Kept now, it stood beside
            # the finished purchase for good; when it never finishes, a later look takes it.
            if ((Get-PantheonEeField $p 'outcome') -eq 'unconfirmed' -and [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [Math]::Max($at, [long](ConvertTo-PantheonEventLong (Get-PantheonEeField $p 'confirmedAt'))) -lt 120000) { continue }
            $cnt = ConvertTo-PantheonEventLong (Get-PantheonEeField $p 'count')
            $e = New-PantheonAccountEvent -Kind 'ee-purchase' -Source 'eelog' -At $at -SourceTime $at -Identity ('purchase:' + $at + '|' + $(if ($item) { $item } else { $name })) -Data ([ordered]@{ at = $at
                item = $(if ($item) { $item } else { $null }); name = $(if ($name) { $name } else { $null }); count = $(if ($cnt) { $cnt } else { 1 })
                priceCurrency = (Get-PantheonEeField $p 'priceCurrency'); priceAmount = (ConvertTo-PantheonEventLong (Get-PantheonEeField $p 'priceAmount')); outcome = (Get-PantheonEeField $p 'outcome') })
            if ($e -and (Get-PantheonEeField $p 'gift')) { $e.data['gift'] = $true }
            if ($e) { [void]$out.Add($e) }
        }
    }
    return @($out)
}

function Sync-PantheonAccountEvents {
    # Turns the account's stores into events and adds the new ones (see the top). Returns @{ ok; added; known; notes }.
    # Stores whose files have not changed since the last sync are not read again (events\sync.json keeps their stamps).
    param($Settings, [string]$Key, [long]$NowMs = 0)
    $res = @{ ok = $true; added = 0; known = 0; notes = @() }
    if ($Key -notmatch '^[0-9a-f]{64}$') { $res.ok = $false; $res.notes = @('Not an account key.'); return $res }
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key
    if (-not [IO.Directory]::Exists($dir)) { $res.ok = $false; $res.notes = @('No such account.'); return $res }
    if ($NowMs -le 0) { $NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    $evDir = Get-PantheonEventsDir -Settings $Settings -Key $Key
    $syncPath = Join-Path $evDir 'sync.json'
    $sync = Read-PantheonEventJsonFile -Path $syncPath
    $stamps = @{}
    if ($sync -is [Collections.IDictionary] -and (Test-PantheonEventHas $sync 'stamps') -and $sync['stamps'] -is [Collections.IDictionary]) { foreach ($k in $sync['stamps'].Keys) { $stamps[[string]$k] = [string]$sync['stamps'][$k] } }
    $newStamps = @{}
    # Where the last sync got to in the two stores that only grow at their end (the history's newest record, the
    # ledger's line count): the next sync reads from there (the ledger from 200 lines before: a mission still running
    # then is finished in its place). With no sync.json, everything is read.
    $cursor = @{ history = [long]0; missionLines = 0 }
    if ($sync -is [Collections.IDictionary] -and (Test-PantheonEventHas $sync 'cursor') -and $sync['cursor'] -is [Collections.IDictionary]) {
        $c0 = ConvertTo-PantheonEventLong $sync['cursor']['history']; if ($c0) { $cursor.history = $c0 }
        $c1 = ConvertTo-PantheonEventLong $sync['cursor']['missionLines']; if ($c1) { $cursor.missionLines = [int]$c1 }
    }
    $notes = New-Object System.Collections.ArrayList
    # (2026-12-19, dry run) The month files as the last sync left them (size and hash each). One that is no longer so
    # (cut short, changed, gone), or one not recorded that holds unreadable lines, means events may be missing for good:
    # every store is then read again from the start (safe: an event already there is known by its id).
    $months = @{}
    if ($sync -is [Collections.IDictionary] -and (Test-PantheonEventHas $sync 'months') -and $sync['months'] -is [Collections.IDictionary]) { foreach ($k in $sync['months'].Keys) { $months[[string]$k] = [string]$sync['months'][$k] } }
    $nowMonths = Get-PantheonEventMonthHashes -Dir $evDir
    $damaged = @()
    foreach ($k in $months.Keys) { if (-not $nowMonths.ContainsKey($k) -or $nowMonths[$k] -cne $months[$k]) { $damaged += $k } }
    $unrecorded = @($nowMonths.Keys | Where-Object { -not $months.ContainsKey($_) })
    if ($unrecorded.Count) {
        $ser0 = New-PantheonSerializer
        foreach ($k in $unrecorded) { $mr = Read-PantheonEventMonth -Path (Join-Path $evDir $k) -Serializer $ser0; if (@($mr.notes).Count -or $mr.fromPrev) { $damaged += $k } }
    }
    $ledgerWas = $cursor.missionLines   # (second dry run) the ledger's length as the last sync left it, also after a reset
    if ($damaged.Count) {
        [void]$notes.Add((Write-PantheonEventNote ("The event log's " + (($damaged | Sort-Object) -join ', ') + ' is not as it was written (cut short or changed): every store is read again from the start.')))
        $stamps = @{}; $cursor = @{ history = [long]0; missionLines = 0 }
    }
    $newCursor = @{ history = $cursor.history; missionLines = $cursor.missionLines }
    $events = New-Object System.Collections.ArrayList; $known = 0
    $stampOf = {
        param([string]$Name)
        $p = Join-Path $dir $Name
        if ([IO.Directory]::Exists($p)) { return ((@(Get-ChildItem -LiteralPath $p | Sort-Object Name | ForEach-Object { $_.Name + ':' + $_.Length + ':' + $_.LastWriteTimeUtc.Ticks }) -join '|')) }
        return (Get-PantheonFileStamp -Path $p)
    }
    # ('r2|': the ledger is looked at once more after the update of 2026-12-26, for the missions put together by then)
    $due = { param([string]$Name) $s = & $stampOf $Name; if ($Name -eq 'missions.jsonl') { $s = 'r2|' + $s }; $newStamps[$Name] = $s; return (-not $stamps.ContainsKey($Name) -or $stamps[$Name] -cne $s) }

    # The inventory copies (history records) and the facts of the current copy the history does not keep.
    $histDue = & $due 'history'; $invDue = & $due 'inventory.json'; $metaDue = & $due 'meta.json'
    if ($histDue -or $invDue -or $metaDue) {
        foreach ($e in (Get-PantheonHistoryEvents -Dir $dir -After $cursor.history)) { [void]$events.Add($e); if ($e.kind -eq 'import' -and [long]$e.at -gt $newCursor.history) { $newCursor.history = [long]$e.at } }
        $invPath = Join-Path $dir 'inventory.json'
        if ([IO.File]::Exists($invPath)) {
            $inv = Read-PantheonEventJsonFile -Path $invPath
            $meta = Read-PantheonJsonFile -Path (Join-Path $dir 'meta.json')
            if ($inv -is [Collections.IDictionary]) {
                $f = Get-PantheonInventoryFacts -Inventory $inv
                $src = 'json'; $st = [long]0; $imp = [long]0
                if ($meta) {
                    if ($meta.PSObject.Properties['source'] -and [string]$meta.source -match '^[a-z-]{1,20}$') { $src = [string]$meta.source }
                    if ($meta.PSObject.Properties['sourceTime']) { $st = [long](ConvertTo-PantheonEventLong $meta.sourceTime) }
                    if ($meta.PSObject.Properties['importedAt']) { $imp = [long](ConvertTo-PantheonEventLong $meta.importedAt) }
                }
                # The facts the history does not keep, against the view so far (the history's events included).
                $replay = New-Object System.Collections.ArrayList; $seen = @{}
                foreach ($x in @((Read-PantheonAccountEvents -Settings $Settings -Key $Key -Kinds @('import')).events) + @($events)) {
                    if ($x.kind -ne 'import' -or $seen.ContainsKey($x.id)) { continue }
                    $seen[$x.id] = 1; [void]$replay.Add($x)
                }
                $view = Get-PantheonEventView -Kind 'import' -Events $replay
                $extra = '^(?:mxp|node|tier|title|descent|sortie|periodic)\|'
                $cs = Compare-PantheonFacts -Old $view.facts -New $f.facts -Pattern $extra
                if ($cs.set.Count -or $cs.unset.Count) {
                    $first = -not @($view.facts.Keys -match $extra).Count
                    $e = New-PantheonAccountEvent -Kind 'import' -Source $src -At $(if ($imp) { $imp } else { $NowMs }) -SourceTime $st -Identity ('facts:' + $st + ':' + $imp + ':' + (New-PantheonEventId -Kind 'set' -Source '' -Identity ((@($cs.set.Keys) -join ',') + '/' + ($cs.unset -join ',')))) -Data ([ordered]@{ full = $false; facts = 'extra'; first = $first; set = $cs.set; unset = $cs.unset }) -Aside $f.aside
                    if ($e) { [void]$events.Add($e) }
                }
            } else { [void]$notes.Add((Write-PantheonEventNote 'The inventory copy could not be read; its facts were not added this time.')) }
        }
    }

    # DE's profile: each reading kept (source-de-profile.json), as a change set against DE's view so far.
    if (& $due 'source-de-profile.json') {
        $prof = Read-PantheonJsonFile -Path (Join-Path $dir 'source-de-profile.json')
        if ($prof) {
            $pAt = [long](ConvertTo-PantheonEventLong (Get-PantheonEventField $prof 'fetchedAt'))
            if ($pAt -gt 0) {
                $f = Get-PantheonProfileFacts -Profile $prof
                $view = Get-PantheonEventView -Settings $Settings -Key $Key -Kind 'de-read' -Upto ($pAt - 1)
                $cs = Compare-PantheonFacts -Old $view.facts -New $f.facts
                $e = New-PantheonAccountEvent -Kind 'de-read' -Source 'de-profile' -At $pAt -SourceTime $pAt -Identity ('de:' + $pAt) -Data ([ordered]@{ full = ($view.count -eq 0); set = $(if ($view.count -eq 0) { $f.facts } else { $cs.set }); unset = $(if ($view.count -eq 0) { @() } else { $cs.unset }) }) -Aside $f.aside
                if ($e) { [void]$events.Add($e) }
            } else { [void]$notes.Add((Write-PantheonEventNote 'DE''s profile has no reading time; not added.')) }
        }
    }

    # DE's daily lifetime numbers.
    if (& $due 'profile-stats.jsonl') {
        $r = Read-PantheonEventJsonLines -Path (Join-Path $dir 'profile-stats.jsonl')
        if ($r.bad) { [void]$notes.Add((Write-PantheonEventNote "profile-stats.jsonl: $($r.bad) lines were not JSON; skipped.")) }
        foreach ($c in $r.items) {
            $at = ConvertTo-PantheonEventLong (Get-PantheonEventField $c 'at'); $day = [string](Get-PantheonEventField $c 'day'); $st = Get-PantheonEventField $c 'stats'
            if (-not $at -or $day -notmatch '^\d{4}-\d\d-\d\d$' -or -not ($st -is [Collections.IDictionary])) { continue }
            $nums = [ordered]@{}; foreach ($k in @($st.Keys | Sort-Object)) { $v = ConvertTo-PantheonEventLong $st[$k]; if ($null -ne $v -and [string]$k -match '^[A-Za-z0-9_]{1,60}$') { $nums[[string]$k] = $v } }
            $e = New-PantheonAccountEvent -Kind 'de-stats' -Source 'de-profile' -At $at -SourceTime $at -Identity ('stats:' + $day + ':' + $at) -Data ([ordered]@{ day = $day; stats = $nums })
            if ($e) { [void]$events.Add($e) }
        }
    }

    # The DE checks (one report a day, a later one replacing the day's).
    if (& $due 'de-checks') {
        $cdir = Join-Path $dir 'de-checks'
        if ([IO.Directory]::Exists($cdir)) {
            # (2026-12-26, wasted work) The page checks each time it loads the account, and the day's report then has a new time:
            # one that says the same as the day's check before it is no event of its own (a third of a month's were such, and
            # each made the month's file and the account record anew).
            $saidOf = @{}; $serC = New-PantheonSerializer
            foreach ($x in (Read-PantheonAccountEvents -Settings $Settings -Key $Key -Kinds @('de-check')).events) { if ($x.data -is [Collections.IDictionary]) { $saidOf[[string]$x.data['day']] = $x } }
            foreach ($f in @(Get-ChildItem -LiteralPath $cdir -Filter '*.json' | Where-Object { $_.BaseName -match '^\d{4}-\d\d-\d\d$' } | Sort-Object Name)) {
                $rep = Read-PantheonEventJsonFile -Path $f.FullName
                if (-not ($rep -is [Collections.IDictionary])) { continue }
                $at = ConvertTo-PantheonEventLong (Get-PantheonEventField $rep 'at'); if (-not $at) { continue }
                $lines = @(foreach ($l in @(Get-PantheonEventField $rep 'lines' | Select-Object -First 200)) { if ($l -is [Collections.IDictionary]) { [ordered]@{ field = $l['field']; kind = $l['kind']; label = $l['label']; ours = $l['ours']; theirs = $l['theirs'] } } })
                $e = New-PantheonAccountEvent -Kind 'de-check' -Source 'de-profile' -At $at -SourceTime (ConvertTo-PantheonEventLong (Get-PantheonEventField $rep 'profileAt')) -Identity ('check:' + $f.BaseName + ':' + $at) -Data ([ordered]@{ day = $f.BaseName; counts = (Get-PantheonEventField $rep 'counts'); filled = (Get-PantheonEventField $rep 'filled'); lines = @($lines) })
                if (-not $e) { continue }
                $was = $saidOf[$f.BaseName]
                if ($was -and $was.id -cne $e.id -and [long]$was.at -lt $at -and $serC.Serialize($was.data) -ceq $serC.Serialize($e.data)) { $known++; continue }
                [void]$events.Add($e)
            }
        }
    }

    # The mission ledger.
    if (& $due 'missions.jsonl') {
        # (2026-12-25, memory) A mission whose event is in the log is passed over before an event is made of it again: the
        # last 200 of the ledger are read each time, nearly all of them known.
        $have = @{}
        foreach ($e in (Read-PantheonAccountEvents -Settings $Settings -Key $Key -Kinds @('ee-mission')).events) {
            $d = $e.data; if (-not ($d -is [Collections.IDictionary])) { continue }
            $id = [string]$d['id']; $rv = [long]$d['rev']
            if (-not $have.ContainsKey($id) -or $rv -ge $have[$id].rev) { $xp = [long]0; foreach ($u in $d['used']) { $xp += [long]$u['xp'] }; $have[$id] = @{ rev = $rv; end = [long]$d['endedAt']; replaced = [bool]$d['replaced']; outcome = [string]$d['outcome']; xp = $xp } }
        }
        # (2026-12-26) The sessions read again since, by a replaced record whose newest event doesn't say so: their other
        # missions are looked at too, wherever they stand in the ledger. None on an ordinary sync.
        $again = @{}
        foreach ($id in (Get-PantheonReplacedMissions -Path (Join-Path $dir 'missions.jsonl'))) { if (-not $have.ContainsKey($id) -or -not $have[$id].replaced) { $again[$id.Substring(0, $id.IndexOf('-') + 1)] = 1 } }
        $also = @(foreach ($k in $again.Keys) { '"' + $k })
        $r = Read-PantheonEventJsonLines -Path (Join-Path $dir 'missions.jsonl') -Skip $(if ([string]$stamps['missions.jsonl'] -like 'r2|*') { [Math]::Max(0, $cursor.missionLines - 200) } else { 0 }) -Also $also
        if ($r.lines -lt $ledgerWas) {
            # (2026-12-19, dry run) Fewer lines than last time: the ledger was replaced or cut, not grown. Read whole.
            [void]$notes.Add((Write-PantheonEventNote "missions.jsonl has $($r.lines) lines where it had $($ledgerWas): it was replaced or cut short, and is read again from the start."))
            if ($cursor.missionLines -gt 0) { $r = Read-PantheonEventJsonLines -Path (Join-Path $dir 'missions.jsonl') }
        }
        $newCursor.missionLines = $r.lines
        if ($r.bad) { [void]$notes.Add((Write-PantheonEventNote "missions.jsonl: $($r.bad) lines were not JSON; skipped.")) }
        $noEnd = 0
        $newest = [long]0; foreach ($m in $r.items) { if ($m -is [Collections.IDictionary]) { $t0 = ConvertTo-PantheonEventLong $m['startedAt']; if ($t0 -gt $newest) { $newest = $t0 } } }
        foreach ($m in $r.items) {
            $rev = 0
            # The newest mission may still be running: its end is then only how far the log was read. With no outcome yet it
            # waits for one (or for the next mission, or ten minutes).
            $last = $m -is [Collections.IDictionary] -and $null -ne $m['endedAt'] -and (ConvertTo-PantheonEventLong $m['startedAt']) -eq $newest -and ($NowMs - [long](ConvertTo-PantheonEventLong $m['endedAt'])) -lt 600000
            if ($last -and -not $m['outcome'] -and -not $have.ContainsKey([string]$m['id'])) { continue }
            if ($m -is [Collections.IDictionary] -and $have.ContainsKey([string]$m['id'])) {
                $id = [string]$m['id']; $was = $have[$id]; $gone = Test-PantheonMissionRowReplaced -M $m
                # A new event only for a record replaced or given back, or one whose outcome, affinity or end (by a minute
                # or more) is another now. The end of a mission that may still be running moves at every reading: not that.
                $moved = $false
                if (-not $gone -and $null -ne $m['endedAt']) {
                    $xp = [long]0; foreach ($u in @($m['used'])) { if ($u -is [Collections.IDictionary] -and [string]$u['itemId'] -match '^[0-9a-f]{24}$') { $x = ConvertTo-PantheonEventLong $u['xp']; if ($null -ne $x) { $xp += $x } } }
                    $moved = [string]$m['outcome'] -cne $was.outcome -or $xp -ne $was.xp -or (-not $last -and [Math]::Abs([long](ConvertTo-PantheonEventLong $m['endedAt']) - $was.end) -ge 60000)
                }
                if ($gone -eq $was.replaced -and -not $moved) { $known++; continue }
                $rev = [int]$was.rev + 1
            }
            $e = Get-PantheonMissionEvent -M $m -Rev $rev; if ($e) { [void]$events.Add($e) } elseif ($m -is [Collections.IDictionary] -and $null -eq $m['endedAt'] -and $null -ne $m['startedAt']) { $noEnd++ }
        }
        if ($noEnd) { [void]$notes.Add((Write-PantheonEventNote "missions.jsonl: $noEnd missions have no end time and no duration (still running, or not read to the end): left out until they have one.")) }
    }

    # The EE.log sessions' trades, checkpoints and purchases (looked at each time: their files are not in the account's folder).
    foreach ($e in (Get-PantheonSessionEvents -Settings $Settings -Key $Key)) { [void]$events.Add($e) }

    # The Helminth's feeding and infusion logs, and the booster log.
    if (& $due 'feedings.json') {
        $log = Read-PantheonEventJsonFile -Path (Join-Path $dir 'feedings.json')
        foreach ($x in @($log | Where-Object { $_ -is [Collections.IDictionary] })) {
            $at = ConvertTo-PantheonEventLong $x['at']; if (-not $at) { continue }
            $e = New-PantheonAccountEvent -Kind 'feeding' -Source 'aleca' -At $at -SourceTime (ConvertTo-PantheonEventLong (Get-PantheonEventField $x 'sourceTime')) -Identity ('feed:' + $at) -Data ([ordered]@{ known = (Get-PantheonEventField $x 'known'); changes = (Get-PantheonEventField $x 'changes'); invigorated = (Get-PantheonEventField $x 'invigorated') })
            if ($e) { [void]$events.Add($e) }
        }
    }
    if (& $due 'infusions.json') {
        $log = Read-PantheonEventJsonFile -Path (Join-Path $dir 'infusions.json')
        foreach ($x in @($log | Where-Object { $_ -is [Collections.IDictionary] })) {
            $at = ConvertTo-PantheonEventLong $x['at']; if (-not $at) { continue }
            $e = New-PantheonAccountEvent -Kind 'infusion' -Source 'aleca' -At $at -SourceTime (ConvertTo-PantheonEventLong (Get-PantheonEventField $x 'sourceTime')) -Identity ('infusion:' + $at) -Data ([ordered]@{ changes = (Get-PantheonEventField $x 'changes'); invigorated = (Get-PantheonEventField $x 'invigorated') })
            if ($e) { [void]$events.Add($e) }
        }
    }
    if (& $due 'rankups.json') {
        # Mods and arcanes ranked up, told between two inventory copies (Update-PantheonRankUpsFromInventory).
        $log = Read-PantheonEventJsonFile -Path (Join-Path $dir 'rankups.json')
        foreach ($x in @($log | Where-Object { $_ -is [Collections.IDictionary] })) {
            $at = ConvertTo-PantheonEventLong (Get-PantheonEventField $x 'at'); $id = [string](Get-PantheonEventField $x 'id'); $item = [string](Get-PantheonEventField $x 'item')
            $to = ConvertTo-PantheonEventLong (Get-PantheonEventField $x 'to'); $st = ConvertTo-PantheonEventLong (Get-PantheonEventField $x 'when')
            if (-not $at -or -not $to -or -not $id -or $item -notmatch '^/[A-Za-z0-9_/]{1,200}$') { continue }
            if (-not $st) { $st = ConvertTo-PantheonEventLong (Get-PantheonEventField $x 'sourceTime') }
            $e = New-PantheonAccountEvent -Kind 'mod-rank' -Source 'account' -At $at -SourceTime $st -Identity ('rank:' + $id + '|' + $to) -Data ([ordered]@{ item = $item; from = (Get-PantheonEventField $x 'from'); to = $to; early = (Get-PantheonEventField $x 'early') })
            if ($e) { [void]$events.Add($e) }
        }
    }
    if (& $due 'boosters.json') {
        $log = Read-PantheonEventJsonFile -Path (Join-Path $dir 'boosters.json')
        foreach ($s in @(Get-PantheonEventField $log 'spans' | Where-Object { $_ -is [Collections.IDictionary] })) {
            $since = ConvertTo-PantheonEventLong $s['since']; $to = ConvertTo-PantheonEventLong (Get-PantheonEventField $s 'to'); $type = [string](Get-PantheonEventField $s 'type'); $src = [string](Get-PantheonEventField $s 'source')
            if (-not $since -or -not $to -or $to -le $since -or -not $type) { continue }
            # An account span's start can move earlier when a later copy shows it began before: its end and type are its identity.
            $ident = $(if ($src -eq 'account') { 'booster:account|' + $type + '|' + $to } else { 'booster:' + $src + '|' + $type + '|' + $since + '|' + $to })
            $e = New-PantheonAccountEvent -Kind 'booster' -Source $(if ($src) { $src } else { 'account' }) -At $since -SourceTime $since -Identity $ident -Data ([ordered]@{ type = $type; since = $since; to = $to; value = (Get-PantheonEventField $s 'value') })
            if ($e) { [void]$events.Add($e) }
        }
    }

    $add = Add-PantheonAccountEvents -Settings $Settings -Key $Key -Events @($events) -Repair @(foreach ($d0 in $damaged) { [IO.Path]::GetFileNameWithoutExtension([string]$d0) })
    $res.added = $add.added; $res.known = $add.known + $known
    foreach ($p in $add.problems) { [void]$notes.Add($p) }
    foreach ($p in @($add.notes)) { [void]$notes.Add($p) }
    if ($add.ok) {
        # The stamps are kept only when everything was written: a store that failed is read again next time. Written
        # only when something in it changed (a sync with nothing new leaves it, and its .prev, as they were).
        $after = Get-PantheonEventMonthHashes -Dir $evDir
        $same = ($damaged.Count -eq 0) -and (Test-PantheonEventSameMap $stamps $newStamps) -and (Test-PantheonEventSameMap $months $after) -and $cursor.history -eq $newCursor.history -and $cursor.missionLines -eq $newCursor.missionLines
        if (-not $same -or -not ($sync -is [Collections.IDictionary])) {
            try { Write-PantheonJsonFile -Path $syncPath -Json ((New-PantheonSerializer).Serialize([ordered]@{ v = $script:EvVersion; at = $NowMs; stamps = $newStamps; cursor = $newCursor; months = $after })) }
            catch { [void]$notes.Add((Write-PantheonEventNote "events\sync.json could not be written ($($_.Exception.Message)); the stores are read again next time.")) }
        }
    } else { $res.ok = $false }
    $res.notes = @($notes)
    return $res
}

function Get-PantheonEventMonthHashes {
    # Each month file of an events folder -> "<size>:<SHA-256>" (an empty map for no folder).
    param([string]$Dir)
    $out = @{}
    if (-not [IO.Directory]::Exists($Dir)) { return $out }
    Import-PantheonEventCode
    foreach ($f in @(Get-ChildItem -LiteralPath $Dir -Filter '*.jsonl' | Where-Object { $_.Name -match '^\d{4}-\d\d\.jsonl$' })) {
        try { $out[$f.Name] = [Pantheon.EventFile]::Hash($f.FullName) }
        catch { $out[$f.Name] = 'unreadable' }
    }
    return $out
}

function Test-PantheonEventSameMap {
    param($A, $B)
    if ($A.Count -ne $B.Count) { return $false }
    foreach ($k in $A.Keys) { if (-not $B.ContainsKey($k) -or [string]$B[$k] -cne [string]$A[$k]) { return $false } }
    return $true
}

function Get-PantheonEventSourceStamp {
    # What the account's log is made from, without reading it: the stores' sizes and times of writing and the EE.log
    # sessions' stamp. The same text: nothing new to add.
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return '' }
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key
    $parts = foreach ($n in 'history', 'inventory.json', 'meta.json', 'source-de-profile.json', 'profile-stats.jsonl', 'de-checks', 'missions.jsonl', 'feedings.json', 'infusions.json', 'rankups.json', 'boosters.json') {
        $p = Join-Path $dir $n
        if ([IO.Directory]::Exists($p)) { $d = New-Object IO.DirectoryInfo $p; "$n=" + $d.LastWriteTimeUtc.Ticks + ':' + @($d.GetFiles()).Count } else { "$n=" + (Get-PantheonFileStamp -Path $p) }
    }
    $ee = ''; try { $ee = Get-PantheonEeSessionsStamp -Settings $Settings -Key $Key } catch { $ee = 'unread' }
    return (($parts -join '|') + '|ee=' + $ee)
}

function Convert-PantheonAccountToEvents {
    # The backfill (and the migration runner's step): every account's stores into its event log, or one account's
    # (-Key). Safe to run again: an event already in the log is not added again. Returns one result per account.
    param($Settings, [string]$Key = '')
    $keys = @()
    if ($Key) { $keys = @($Key) }
    else {
        $root = Get-PantheonAccountsRoot -Settings $Settings
        if ([IO.Directory]::Exists($root)) { $keys = @(Get-ChildItem -LiteralPath $root -Directory | Where-Object { $_.Name -match '^[0-9a-f]{64}$' } | ForEach-Object { $_.Name }) }
    }
    return @(foreach ($k in $keys) {
        $r = $null
        try { $r = Sync-PantheonAccountEvents -Settings $Settings -Key $k } catch { $r = @{ ok = $false; added = 0; known = 0; notes = @((Write-PantheonEventNote "The account's stores could not be turned into events: $($_.Exception.Message)")) } }
        [ordered]@{ key = $k; ok = $r.ok; added = $r.added; known = $r.known; notes = @($r.notes) }
    })
}

function Clear-PantheonEventCacheIdle {
    # (2026-12-25, memory) Lets the kept events go (23 to 40 MB for a long-played account) when none was asked for in the
    # last -IdleMs (ms) up to -NowMs. Returns how many accounts' events were let go. What was given out stays good; the
    # next ask reads the month files again.
    param([long]$NowMs, [long]$IdleMs = 600000)
    if ($script:EvCache.Count -eq 0 -and $script:EvMonths.Count -eq 0) { return 0 }
    if (($NowMs - $script:EvCacheUsedAt) -lt $IdleMs) { return 0 }
    $n = $script:EvCache.Count
    $script:EvCache = @{}; $script:EvMonths = @{}
    return $n
}

function Get-PantheonEventCacheCounts {
    # (2026-12-23) What Read-PantheonAccountEvents keeps (EvCache): its accounts and their events, counted (no event
    # walked), for the development builds' memory line.
    $n = [long]0; foreach ($v in @($script:EvCache.Values)) { if ($v -and $null -ne $v['events']) { $n += @($v['events']).Count } }
    return [ordered]@{ accounts = $script:EvCache.Count; events = $n }
}

Export-ModuleMember -Function Clear-PantheonEventCacheIdle, Get-PantheonEventCacheCounts, Get-PantheonEventLockId, Get-PantheonEventsDir, Get-PantheonEventMonth, New-PantheonEventId, New-PantheonAccountEvent,
    Read-PantheonAccountEvents, Add-PantheonAccountEvents, Get-PantheonEventsStamp, Get-PantheonInventoryFacts, Get-PantheonProfileFacts,
    Compare-PantheonFacts, Get-PantheonEventView, Sync-PantheonAccountEvents, Convert-PantheonAccountToEvents, Get-PantheonEventNotes,
    ConvertTo-PantheonEventLong, Get-PantheonMissionEvent, Select-PantheonCurrentMissions, Get-PantheonEventSourceStamp, Get-PantheonEventDateMs, Get-PantheonEventField, Test-PantheonEventHas, Get-PantheonEventPlain, Import-PantheonEventCode
