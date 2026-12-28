# Pantheon.Timeline.psm1 - (data convergence, step 5) The account's timeline: everything that happened to the account,
# newest first, from its event log (helper/Pantheon.Events.psm1): inventory copies, DE's readings and daily numbers, the
# DE checks, missions, trades, Descendia checkpoints, purchases, the Helminth's feedings and infusions, boosters,
# invigorations and mods ranked up. Each entry is { at, kind, source, summary, refs }: at (unix ms, when it happened: the event's
# sourceTime, else when it was seen), kind (the event's), source (aleca, json, de-profile, eelog ...), summary (plain
# words, never a game path: a thing's path is in refs for the page to name), refs { name -> game path or tag }.
# Paged: -Before (unix ms, entries before it), -Limit (1-200, 50), -Kinds. The summaries of an account are made once
# for each state of its log (Get-PantheonEventsStamp) and kept in memory.
Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Events.psm1')

$script:TlCache = @{}
$script:TlKeep = 8
$script:TlSources = @{ aleca = 'AlecaFrame'; json = 'an inventory file'; 'de-profile' = 'DE''s profile'; eelog = 'the game''s log'; account = 'the inventory copy'; manual = 'you' }

function Get-PantheonTimelineCount {
    # "1 mission", "3 missions".
    param([long]$N, [string]$One, [string]$Many = '')
    if (-not $Many) { $Many = $One + 's' }
    return ('{0:N0} {1}' -f $N, $(if ($N -eq 1) { $One } else { $Many }))
}

function Get-PantheonTimelineWord {
    # A plain word from a value an event holds: $null for one that is not a short readable string (a game path, an
    # object, a number).
    param($V)
    if ($V -isnot [string]) { return $null }
    $t = $V.Trim()
    if (-not $t -or $t.Length -gt 120 -or $t -match '^/|/Lotus/|[\x00-\x1f]') { return $null }
    return $t
}

function ConvertTo-PantheonTimelineEntry {
    # One event as a timeline entry, or $null for one with nothing to tell. $Prev: the day before's DE numbers (for
    # de-stats, the change since).
    param($E, $Prev = $null)
    if (-not ($E -is [Collections.IDictionary])) { return $null }
    $kind = [string]$E['kind']; $src = [string]$E['source']; $d = $E['data']
    $st = ConvertTo-PantheonEventLong $E['sourceTime']; $at = ConvertTo-PantheonEventLong $E['at']
    $when = $(if ($st -and $st -gt 0) { $st } else { $at })
    if (-not $when -or $when -le 0) { return $null }
    if (-not ($d -is [Collections.IDictionary])) { $d = @{} }
    $refs = [ordered]@{}; $summary = $null
    $from = $(if ($script:TlSources.ContainsKey($src)) { $script:TlSources[$src] } else { 'a source' })
    switch ($kind) {
        'import' {
            $set = Get-PantheonEventField $d 'set'; $unset = Get-PantheonEventField $d 'unset'
            $n = $(if ($set -is [Collections.IDictionary]) { $set.Count } else { 0 }) + @($unset | Where-Object { $_ }).Count
            if ([string](Get-PantheonEventField $d 'facts') -eq 'extra') {
                if ($n -eq 0) { return $null }
                $summary = 'Star chart, weekly and mastery records from ' + $from + ': ' + (Get-PantheonTimelineCount $n 'change')
            } elseif ((Get-PantheonEventField $d 'full') -eq $true) { $summary = 'First inventory copy from ' + $from }
            elseif ($n -eq 0) { $summary = 'Inventory copy from ' + $from + ': nothing changed' }
            else { $summary = 'Inventory copy from ' + $from + ': ' + (Get-PantheonTimelineCount $n 'change') }
        }
        'de-read' {
            $set = Get-PantheonEventField $d 'set'; $unset = Get-PantheonEventField $d 'unset'
            $n = $(if ($set -is [Collections.IDictionary]) { $set.Count } else { 0 }) + @($unset | Where-Object { $_ }).Count
            $summary = $(if ((Get-PantheonEventField $d 'full') -eq $true) { 'DE''s profile read for the first time' } elseif ($n) { 'DE''s profile read: ' + (Get-PantheonTimelineCount $n 'change') } else { 'DE''s profile read: nothing changed' })
        }
        'de-stats' {
            $s = Get-PantheonEventField $d 'stats'
            if (-not ($s -is [Collections.IDictionary])) { return $null }
            $parts = @()
            if ($Prev -is [Collections.IDictionary]) {
                foreach ($pair in @(@('MissionsCompleted', 'mission'), @('KillsTotal', 'kill'), @('TimePlayedSec', $null))) {
                    $a = ConvertTo-PantheonEventLong $s[$pair[0]]; $b = ConvertTo-PantheonEventLong $Prev[$pair[0]]
                    if ($null -eq $a -or $null -eq $b -or $a -le $b) { continue }
                    if ($pair[1]) { $parts += '+' + (Get-PantheonTimelineCount ($a - $b) $pair[1]) } else { $h = [Math]::Round(($a - $b) / 3600.0, 1); if ($h -gt 0) { $parts += '+' + $h.ToString([Globalization.CultureInfo]::InvariantCulture) + ' h played' } }
                }
            }
            if (-not $parts.Count) { return $null }
            $summary = 'DE''s lifetime numbers: ' + ($parts -join ', ')
        }
        'de-check' {
            $c = Get-PantheonEventField $d 'counts'; $n = 0
            if ($c -is [Collections.IDictionary]) { foreach ($k in $c.Keys) { $v = ConvertTo-PantheonEventLong $c[$k]; if ($null -ne $v -and $v -gt 0) { $n += $v } } }
            $f = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'filled')
            $summary = 'Checked against DE''s profile: ' + $(if ($n) { Get-PantheonTimelineCount $n 'difference' } else { 'no differences' }) + $(if ($f) { ', ' + (Get-PantheonTimelineCount $f 'value') + ' filled in' } else { '' })
        }
        'ee-mission' {
            $name = Get-PantheonTimelineWord (Get-PantheonEventField $d 'name'); $planet = Get-PantheonTimelineWord (Get-PantheonEventField $d 'planet')
            $node = [string](Get-PantheonEventField $d 'node'); if ($node -match '^[A-Za-z0-9_]{1,60}$') { $refs.node = $node }
            $out = [string](Get-PantheonEventField $d 'outcome')
            $word = $(switch ($out) { 'succeeded' { 'won' } 'failed' { 'failed' } 'aborted' { 'left' } default { 'played' } })
            $where = $(if ($name -and $planet) { "$name ($planet)" } elseif ($name) { $name } elseif ($refs.Contains('node')) { 'a mission' } else { 'a mission' })
            $summary = 'Mission ' + $word + ': ' + $where
            if ((Get-PantheonEventField $d 'steelPath') -eq $true) { $summary += ', Steel Path' }
            $jobs = @(Get-PantheonEventField $d 'jobs' | Where-Object { $_ -is [Collections.IDictionary] })
            $stand = [long]0; foreach ($j in $jobs) { $v = ConvertTo-PantheonEventLong $j['standing']; if ($null -ne $v -and $v -gt 0) { $stand += $v } }
            if ($stand) { $summary += ', ' + ('{0:N0}' -f $stand) + ' standing from bounties' }
            $xp = [long]0; foreach ($u in @(Get-PantheonEventField $d 'used')) { if ($u -is [Collections.IDictionary]) { $v = ConvertTo-PantheonEventLong $u['xp']; if ($null -ne $v -and $v -gt 0) { $xp += $v } } }
            if ($xp) { $summary += ', ' + ('{0:N0}' -f $xp) + ' affinity' }
            $dur = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'durationMs')
            if ($dur -and $dur -gt 0) { $m = [Math]::Round($dur / 60000.0); if ($m -ge 1) { $summary += ' (' + $m + ' min)' } }
        }
        'ee-trade' {
            $g = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'platinumGot'); $v = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'platinumGave')
            $bits = @(); if ($g) { $bits += 'got ' + ('{0:N0}' -f $g) + ' platinum' }; if ($v) { $bits += 'gave ' + ('{0:N0}' -f $v) + ' platinum' }
            $summary = 'Trade done' + $(if ($bits.Count) { ': ' + ($bits -join ', ') } else { '' })
        }
        'ee-checkpoint' {
            $fl = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'floor'); if ($null -eq $fl) { return $null }
            $summary = 'Descendia: floor ' + $fl + ' reached' + $(if ((Get-PantheonEventField $d 'steelPath') -eq $true) { ' (Steel Path)' } else { '' })
        }
        'ee-purchase' {
            $item = [string](Get-PantheonEventField $d 'item'); if ($item -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') { $refs.item = $item }
            $name = Get-PantheonTimelineWord (Get-PantheonEventField $d 'name')
            $cnt = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'count')
            $amt = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'priceAmount'); $cur = Get-PantheonTimelineWord (Get-PantheonEventField $d 'priceCurrency')
            $gift = (Get-PantheonEventField $d 'gift') -eq $true; if ($gift -and $amt -and $cnt) { $amt = $amt * $cnt }   # (a gift's price is for one)
            $summary = $(if ($gift) { 'Given as a gift: ' } else { 'Bought ' }) + $(if ($name) { $name } else { 'an item' }) + $(if ($cnt -and $cnt -gt 1) { ' x' + $cnt } else { '' }) + $(if ($amt -and $cur) { ' for ' + ('{0:N0}' -f $amt) + ' ' + $cur } else { '' }) + $(if ((Get-PantheonEventField $d 'outcome') -eq 'unconfirmed') { ' (not seen to finish)' } else { '' })
        }
        'feeding' { $summary = 'The Helminth was fed' }
        'infusion' { $summary = 'A Helminth infusion' }
        'booster' {
            $type = [string](Get-PantheonEventField $d 'type'); $since = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'since'); $to = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'to')
            $word = Get-PantheonTimelineWord $type; if (-not $word -and $type -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') { $refs.booster = $type }
            $h = $(if ($since -and $to -and $to -gt $since) { [Math]::Round(($to - $since) / 3600000.0) } else { 0 })
            $summary = $(if ($word) { $word + ' booster' } else { 'A booster' }) + $(if ($h -ge 1) { ' for ' + (Get-PantheonTimelineCount $h 'hour') } else { '' })
        }
        'invigoration' {
            $frame = [string](Get-PantheonEventField $d 'frame'); if ($frame -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') { $refs.frame = $frame }
            $summary = 'A Warframe was invigorated'
        }
        'mod-rank' {
            $item = [string](Get-PantheonEventField $d 'item'); if ($item -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') { $refs.mod = $item }
            $a = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'from'); $b = ConvertTo-PantheonEventLong (Get-PantheonEventField $d 'to'); if (-not $b) { return $null }
            $summary = 'A mod was ranked up' + $(if ((Get-PantheonEventField $d 'early') -eq $true) { ' for the first time (later seen at rank ' + $b + ')' } else { ' from ' + [long]$a + ' to ' + $b })
        }
        default { return $null }
    }
    return [ordered]@{ at = [long]$when; kind = $kind; source = $src; summary = $summary; refs = $refs }
}

function Get-PantheonAccountTimeline {
    # The account's timeline, newest first: @{ entries; next (the -Before for the page after, 0 for none); total; notes }.
    param($Settings, [string]$Key, [long]$Before = 0, [int]$Limit = 50, [string[]]$Kinds = @(), $Events = $null)
    $out = [ordered]@{ entries = @(); next = [long]0; total = 0; notes = @() }
    if ($Key -notmatch '^[0-9a-f]{64}$') { $out.notes = @('Not an account key.'); return $out }
    if ($Limit -lt 1) { $Limit = 1 } elseif ($Limit -gt 200) { $Limit = 200 }
    $all = $null; $notes = @()
    if ($null -ne $Events) { $all = Get-PantheonTimelineEntries -Events $Events -Notes ([ref]$notes) }
    else {
        $stamp = Get-PantheonEventsStamp -Settings $Settings -Key $Key
        $ck = $Key
        if ($script:TlCache.ContainsKey($ck) -and $script:TlCache[$ck].stamp -ceq $stamp) { $all = $script:TlCache[$ck].entries; $notes = $script:TlCache[$ck].notes }
        else {
            $r = Read-PantheonAccountEvents -Settings $Settings -Key $Key
            $notes = @($r.notes)
            $all = Get-PantheonTimelineEntries -Events $r.events -Notes ([ref]$notes)
            if ($script:TlCache.Count -ge $script:TlKeep) { $script:TlCache.Clear() }
            $script:TlCache[$ck] = @{ stamp = $stamp; entries = $all; notes = $notes }
        }
    }
    $sel = New-Object System.Collections.ArrayList
    $more = $false
    foreach ($x in $all) {
        if ($Before -gt 0 -and $x.at -ge $Before) { continue }
        if ($Kinds.Count -and $Kinds -notcontains $x.kind) { continue }
        if ($sel.Count -ge $Limit) { $more = $true; break }
        [void]$sel.Add($x)
    }
    $out.entries = @($sel); $out.total = @($all).Count; $out.notes = @($notes)
    if ($more -and $sel.Count) { $out.next = [long]$sel[$sel.Count - 1].at }
    return $out
}

function Get-PantheonTimelineEntries {
    # Every event as an entry, newest first (DE's daily numbers as the change since the reading before).
    param($Events, [ref]$Notes)
    $list = New-Object System.Collections.ArrayList; $bad = 0; $prevStats = $null
    $Events = @(Select-PantheonCurrentMissions -Events $Events)   # (2026-12-26) each mission once, by its newest event
    $sorted = @(@($Events) | Where-Object { $_ -is [Collections.IDictionary] } | Sort-Object @{ Expression = { $t = ConvertTo-PantheonEventLong $_['sourceTime']; if ($t -and $t -gt 0) { $t } else { [long](ConvertTo-PantheonEventLong $_['at']) } } })
    # (2026-12-27) A purchase read while it was going through was kept twice: not finished, then finished a second later.
    $done = @{}; foreach ($e in $sorted) { if ([string]$e['kind'] -eq 'ee-purchase' -and $e['data'] -is [Collections.IDictionary] -and $e['data']['outcome'] -eq 'done') { $k = [string]$e['data']['item'] + '|' + [string]$e['data']['name']; if (-not $done[$k]) { $done[$k] = New-Object System.Collections.ArrayList }; [void]$done[$k].Add([long]$e['data']['at']) } }
    foreach ($e in $sorted) {
        if ([string]$e['kind'] -eq 'ee-purchase' -and $e['data'] -is [Collections.IDictionary] -and $e['data']['outcome'] -eq 'unconfirmed') {
            $t0 = [long]$e['data']['at']; if (@($done[[string]$e['data']['item'] + '|' + [string]$e['data']['name']] | Where-Object { $_ -and $_ -ge $t0 -and $_ - $t0 -le 120000 }).Count) { continue }
        }
        $x = $null
        try { $x = ConvertTo-PantheonTimelineEntry -E $e -Prev $prevStats } catch { $bad++ }
        if ([string]$e['kind'] -eq 'de-stats' -and $e['data'] -is [Collections.IDictionary] -and $e['data']['stats'] -is [Collections.IDictionary]) { $prevStats = $e['data']['stats'] }
        if ($x) { [void]$list.Add($x) }
    }
    if ($bad) { $Notes.Value = @($Notes.Value) + @("$bad events could not be put in words and were left out of the timeline.") }
    $list.Reverse()
    return @($list)
}

function Get-PantheonTimelineCacheCounts {
    # (2026-12-23) What Get-PantheonAccountTimeline keeps (TlCache): its accounts and their entries, counted, for the
    # development builds' memory line.
    $n = [long]0; foreach ($v in @($script:TlCache.Values)) { if ($v -and $null -ne $v['entries']) { $n += @($v['entries']).Count } }
    return [ordered]@{ accounts = $script:TlCache.Count; entries = $n }
}

Export-ModuleMember -Function Get-PantheonTimelineCacheCounts, Get-PantheonAccountTimeline, ConvertTo-PantheonTimelineEntry, Get-PantheonTimelineEntries
