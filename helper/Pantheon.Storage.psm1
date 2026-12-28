# Pantheon.Storage.psm1: everything Pantheon writes has an owner, a limit and a rule for what goes. Windows PowerShell 5.1.
#
# What it is for (2026-12-25, the owner: "free from waste data and avoid producing bloat"): helper\data-kinds.json lists
# every kind of file under the data and settings folders. This measures them against that list (names and sizes only) and
# trims the kinds no other module does: "tail" (a log keeps its newest lines) and "oldest" (the oldest files go first).
# What it deletes: only kinds with a "trim" of their own in that list, all of them files Pantheon can fetch again or logs.
# What it refuses: a kind marked "yours", and folders that are links to somewhere else. It sends nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

$script:StorageUtf8 = New-Object System.Text.UTF8Encoding($false)

function Get-PantheonDataKinds {
    # The list: { root; path; what; kind; owner; maxMB; rule; trim; pictures; match }, the longest paths first (match: a regex).
    param([string]$Path = (Join-Path $PSScriptRoot 'data-kinds.json'))
    $kinds = foreach ($k in ([IO.File]::ReadAllText($Path, $script:StorageUtf8) | ConvertFrom-Json).kinds) {
        $trim = ''; if ($k.PSObject.Properties['trim']) { $trim = [string]$k.trim }
        $pictures = ''; if ($k.PSObject.Properties['pictures']) { $pictures = [string]$k.pictures }
        [pscustomobject]@{ root = [string]$k.root; path = [string]$k.path; what = [string]$k.what; kind = [string]$k.kind; owner = [string]$k.owner; maxMB = $k.maxMB; rule = [string]$k.rule; trim = $trim; pictures = $pictures
            match = '^' + [regex]::Escape([string]$k.path).Replace('\*', '[^\\]*') + '(\\|$)' }
    }
    return @($kinds | Sort-Object { $_.path.Length } -Descending)
}

function Get-PantheonPlainFiles {
    # Every file under a folder as { file; rel } (rel: its path from there, with \). Links are not followed.
    param([string]$Root)
    $out = New-Object System.Collections.Generic.List[object]
    if (-not [IO.Directory]::Exists($Root)) { return , $out }
    $todo = New-Object System.Collections.Generic.Stack[object]; $todo.Push(@((New-Object IO.DirectoryInfo $Root), ''))
    while ($todo.Count) {
        $next = $todo.Pop()
        try {
            foreach ($f in $next[0].GetFiles()) { $out.Add([pscustomobject]@{ file = $f; rel = $next[1] + $f.Name }) }
            foreach ($d in $next[0].GetDirectories()) { if (-not ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)) { $todo.Push(@($d, ($next[1] + $d.Name + '\'))) } }
        } catch { }
    }
    return , $out
}

function Find-PantheonDataKind {
    # The kind a file belongs to, or $null.
    param([object[]]$Kinds, [string]$Root, [string]$Rel)
    foreach ($k in $Kinds) { if ($k.root -eq $Root -and $Rel -match $k.match) { return $k } }
    return $null
}

function Measure-PantheonData {
    # What is there now: { rows = @({ root; path; kind; files; bytes; maxMB; over }); unlisted = @(names); bytes }.
    # Names and sizes only; no file is opened. unlisted: files of no kind in the list, the top of their path, at most 50.
    param($Settings)
    $kinds = Get-PantheonDataKinds
    $sum = @{}; $unlisted = New-Object System.Collections.Generic.List[string]; $all = [long]0
    foreach ($r in @(@('data', [string]$Settings.DataRoot), @('config', [string]$Settings.ConfigRoot))) {
        if (-not $r[1]) { continue }
        $found = @{}   # a folder's files are nearly always one kind: asked once for each folder and top file
        foreach ($x in (Get-PantheonPlainFiles -Root $r[1])) {
            $cut = $x.rel.LastIndexOf('\'); $key = $(if ($cut -ge 0) { $x.rel.Substring(0, $cut) } else { $x.rel })
            if (-not $found.ContainsKey($key)) { $found[$key] = Find-PantheonDataKind -Kinds $kinds -Root $r[0] -Rel $x.rel }
            $k = $found[$key]; $n = [long]0; try { $n = $x.file.Length } catch { }
            $all += $n
            if (-not $k) { $top = $r[0] + ':' + ($x.rel -split '\\')[0]; if ($unlisted.Count -lt 50 -and -not $unlisted.Contains($top)) { $unlisted.Add($top) }; continue }
            $id = $k.root + ':' + $k.path
            if (-not $sum.ContainsKey($id)) { $sum[$id] = @{ kind = $k; files = 0; bytes = [long]0 } }
            $sum[$id].files++; $sum[$id].bytes += $n
            # A picture in a kind that says nothing of pictures: a capture with no rule for what is taken from it.
            if (-not $k.pictures -and $k.kind -ne 'browser' -and $x.file.Extension -in '.png', '.jpg') { $top = $id + ' (pictures)'; if (-not $unlisted.Contains($top)) { $unlisted.Add($top) } }
        }
    }
    $rows = foreach ($s in $sum.Values) {
        [pscustomobject]@{ root = $s.kind.root; path = $s.kind.path; kind = $s.kind.kind; files = $s.files; bytes = $s.bytes; maxMB = $s.kind.maxMB; over = [bool]($null -ne $s.kind.maxMB -and $s.bytes -gt [double]$s.kind.maxMB * 1MB) }
    }
    return [pscustomobject]@{ rows = @($rows | Sort-Object bytes -Descending); unlisted = @($unlisted); bytes = $all }
}

function Get-PantheonKindFiles {
    # The files of a kind, found along its path: a file, a folder with all in it, or either named with * in any part
    # (accounts\*\events\*.jsonl.bad). Only the folders on the way are looked into, never the whole data folder.
    param([string]$Root, [string]$Path)
    $out = New-Object System.Collections.Generic.List[object]
    $parts = $Path -split '\\'; $at = @($Root)
    try {
        for ($i = 0; $i -lt $parts.Count - 1; $i++) { $at = @(foreach ($d in $at) { if ([IO.Directory]::Exists($d)) { [IO.Directory]::GetDirectories($d, $parts[$i]) } }) }
        foreach ($d in $at) {
            if (-not [IO.Directory]::Exists($d)) { continue }
            foreach ($f in [IO.Directory]::GetFiles($d, $parts[-1])) { $out.Add((New-Object IO.FileInfo $f)) }
            foreach ($s in [IO.Directory]::GetDirectories($d, $parts[-1])) { foreach ($x in (Get-PantheonPlainFiles -Root $s)) { $out.Add($x.file) } }
        }
    } catch { }
    return , $out
}

function Remove-PantheonLeftovers {
    # (2026-12-27) At the helper's start: the .part and .tmp files of saves that never ended (a stop by force, a power cut).
    # Each left one for good beside the file it was for. Only in the folders of the player's own files, the accounts, the
    # kept world state and the news, never deeper (the EE.log sessions' parts\ folder holds finished files of that name),
    # and only those an hour old, so a save another copy of Pantheon is making is left alone. Returns how many went.
    param($Settings, [int]$OlderThanMin = 60)
    $dirs = New-Object System.Collections.Generic.List[string]
    foreach ($root in ([string]$Settings.DataRoot), ([string]$Settings.ConfigRoot)) {
        if (-not $root -or -not [IO.Directory]::Exists($root)) { continue }
        $dirs.Add($root)
        foreach ($n in 'accounts', 'cache', 'news') { $d = Join-Path $root $n; if ([IO.Directory]::Exists($d)) { $dirs.Add($d) } }
        $acc = Join-Path $root 'accounts'
        if ([IO.Directory]::Exists($acc)) { foreach ($d in [IO.Directory]::GetDirectories($acc)) { $dirs.Add($d); foreach ($n in 'events', 'history') { $e = Join-Path $d $n; if ([IO.Directory]::Exists($e)) { $dirs.Add($e) } } } }
    }
    $before = [DateTime]::UtcNow.AddMinutes(-$OlderThanMin); $gone = 0
    foreach ($d in $dirs) {
        foreach ($f in (New-Object IO.DirectoryInfo $d).GetFiles()) {
            if ($f.Name -match '\.(part|tmp)$' -and $f.LastWriteTimeUtc -lt $before) { try { $f.Delete(); $gone++ } catch { Write-Verbose 'an unfinished file is still held' } }
        }
    }
    return $gone
}

function Limit-PantheonDataLogs {
    # At the helper's start, before anything writes: a log ("tail") past its limit keeps its newest half, whole lines.
    # Returns the bytes let go.
    param($Settings, [object[]]$Kinds = (Get-PantheonDataKinds))
    $gone = [long]0
    foreach ($k in $Kinds) {
        if ($k.trim -ne 'tail' -or $k.kind -eq 'yours') { continue }
        $root = $(if ($k.root -eq 'data') { [string]$Settings.DataRoot } else { [string]$Settings.ConfigRoot })
        foreach ($file in (Get-PantheonKindFiles -Root $root -Path $k.path)) {
            $size = $file.Length
            if ($size -le [double]$k.maxMB * 1MB) { continue }
            try {
                $in = [IO.File]::Open($file.FullName, 'Open', 'Read', 'ReadWrite')
                try { $keep = New-Object byte[] ([int]([double]$k.maxMB * 1MB / 2)); [void]$in.Seek(-$keep.Length, 'End'); $got = 0; while ($got -lt $keep.Length) { $n = $in.Read($keep, $got, $keep.Length - $got); if ($n -le 0) { break }; $got += $n } } finally { $in.Dispose() }
                $from = [Array]::IndexOf($keep, [byte]10) + 1   # the first line is cut in two: from the next one on
                $part = $file.FullName + '.part'
                $to = [IO.File]::Create($part); try { $to.Write($keep, $from, $got - $from) } finally { $to.Dispose() }
                Move-PantheonFileOver -From $part -To $file.FullName
                $gone += $size - ($got - $from)
            } catch { }
        }
    }
    return $gone
}

function Limit-PantheonDataFiles {
    # The kinds with "oldest": past their limit the files written longest ago go, down to four fifths of it. Files of one
    # name but for their endings (a post, its heading and its copies) go together. The trainer's folder too. On a thread of its own; -Wait (the
    # checks): not back before it is done.
    param($Settings, [object[]]$Kinds = (Get-PantheonDataKinds), [switch]$Wait)
    $jobs = @(foreach ($k in $Kinds) {
        if ($k.trim -ne 'oldest' -or $k.kind -eq 'yours') { continue }
        [pscustomobject]@{ root = $(if ($k.root -eq 'data') { [string]$Settings.DataRoot } else { [string]$Settings.ConfigRoot }); match = $k.match; top = ($k.path -split '\\')[0]; max = [double]$k.maxMB * 1MB }
    })
    $trainer = $(if ($Settings.DataRoot -and [IO.Directory]::Exists((Join-Path $Settings.DataRoot 'trainer'))) { Join-Path $Settings.DataRoot 'trainer' } else { '' })
    if (-not $jobs.Count -and -not $trainer) { return }
    $shell = [powershell]::Create()
    [void]$shell.AddScript({
        param($Module, $Jobs, $Trainer, $Pictures)
        [Threading.Thread]::CurrentThread.Priority = 'BelowNormal'
        Import-Module $Module -DisableNameChecking
        foreach ($j in $Jobs) {
            $groups = @{}; $all = [long]0
            foreach ($x in (Get-PantheonPlainFiles -Root (Join-Path $j.root $j.top))) {
                $rel = $j.top + '\' + $x.rel
                if ($rel -notmatch $j.match) { continue }
                $id = $x.file.DirectoryName + '|' + ($x.file.Name -split '\.')[0]
                if (-not $groups.ContainsKey($id)) { $groups[$id] = @{ at = [DateTime]::MinValue; bytes = [long]0; files = (New-Object System.Collections.Generic.List[object]) } }
                $g = $groups[$id]; $g.files.Add($x.file); $g.bytes += $x.file.Length; $all += $x.file.Length
                if ($x.file.LastWriteTimeUtc -gt $g.at) { $g.at = $x.file.LastWriteTimeUtc }
            }
            if ($all -le $j.max) { continue }
            foreach ($g in ($groups.Values | Sort-Object { $_.at })) {
                if ($all -le $j.max * 0.8) { break }
                foreach ($f in $g.files) { try { $n = $f.Length; $f.Delete(); $all -= $n } catch { } }
            }
        }
        # (2026-12-26) The trainer has an order of its own in which things go (Limit-PantheonTrainerData).
        if ($Trainer) { Import-Module $Pictures -DisableNameChecking; [void](Limit-PantheonTrainerData -Root $Trainer) }
    }).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Storage.psm1')).AddArgument($jobs).AddArgument($trainer).AddArgument((Join-Path $PSScriptRoot 'Pantheon.PictureData.psm1'))
    if ($Wait) { try { [void]$shell.Invoke() } finally { $shell.Dispose() } } else { [void]$shell.BeginInvoke() }
}

function ConvertTo-PantheonDataTable {
    # The list as the Markdown table of docs\reference\what-pantheon-keeps.md.
    $name = @{ yours = 'Yours'; cache = 'Fetched again'; browser = 'Browser'; log = 'Log'; dev = 'Development only' }
    $lines = New-Object System.Collections.Generic.List[string]
    foreach ($r in @(@('data', '%LOCALAPPDATA%\Pantheon'), @('config', '%APPDATA%\Pantheon'))) {
        $lines.Add('## ' + $r[1]); $lines.Add(''); $lines.Add('| File or folder | What it is | Kind | At most | What removes it | Kept in order by |'); $lines.Add('|---|---|---|---|---|---|')
        # (Ordinal: Sort-Object puts "videos.json*" and "videos-key.json*" in another order in Windows PowerShell than in 7.)
        $byPath = @{}; foreach ($k in (Get-PantheonDataKinds)) { if ($k.root -eq $r[0]) { $byPath[[string]$k.path] = $k } }
        [string[]]$paths = @($byPath.Keys); [Array]::Sort($paths, [StringComparer]::OrdinalIgnoreCase)
        foreach ($p in $paths) {
            $k = $byPath[$p]
            $most = $(if ($null -eq $k.maxMB) { 'no limit' } else { [string]$k.maxMB + ' MB' + $(if ($k.kind -eq 'yours') { ' expected' } else { '' }) })
            $lines.Add(('| `{0}` | {1} | {2} | {3} | {4} | `{5}` |' -f $k.path, $k.what, $name[$k.kind], $most, ($k.rule + $(if ($k.pictures -and $k.pictures -ne 'art') { ' Saved from its pictures: ' + $k.pictures + '.' } else { '' })), $k.owner))
        }
        $lines.Add('')
    }
    return ($lines -join "`n").TrimEnd()
}

Export-ModuleMember -Function Get-PantheonDataKinds, Get-PantheonPlainFiles, Find-PantheonDataKind, Measure-PantheonData, Limit-PantheonDataLogs, Remove-PantheonLeftovers, Limit-PantheonDataFiles, ConvertTo-PantheonDataTable
