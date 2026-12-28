# Pantheon.PictureData.psm1: a picture is kept only until what it shows is saved as data. Windows PowerShell 5.1.
#
# What it is for (2026-12-25, the owner: "We take screenshots to get useful data, but then we use the data and get rid of
# the screenshots where we can", "We don't want to lose any important data"). The order is always the same:
#   1. the data is written beside its place, flushed to the disk, read back and compared, and only then takes its place;
#   2. the picture goes only when the saved data, read again from the disk, passes the caller's check.
# So a crash or a full disk between the two leaves the picture, and the next run ends the work. A picture whose reading
# failed waits; all that wait are under one limit, the oldest out first.
# (2026-12-25) No picture goes for being old, or for being read, until its reader is in $script:ProvenReaders below: until
# then only a size limit takes pictures. Nor does one whose reading failed or is doubtful, proven reader or not.
# (2026-12-26) A keeper that can tell a sure reading from a doubtful one doesn't wait for that: Limit-PantheonExamples lets
# the surely read ones go at once, keeps a few of each kind, and of the doubtful ones only the newest few.
# What it deletes: only the picture it is given, and only .png and .jpg files of the folders it is given.
# What it refuses: folders that are links to somewhere else. It takes no picture, sends nothing and opens no picture.

Set-StrictMode -Version 2.0

$script:PictureUtf8 = New-Object System.Text.UTF8Encoding($false)

# The screen readers that gave the same results on their kept pictures before and after, and are proven in real play. None
# yet. Adding a name here is the whole step that lets that reader's pictures go again: the trainer
# (trainer\Pantheon.Trainer.psm1, Pantheon.TrainerClean.psm1) and the keepers of development builds in tools\ all ask here.
# (The trail's clips have their age in PantheonTrail.cs, MaxAgeDays.)
$script:ProvenReaders = @()
# What each kind of kept picture is an example for: it goes only when all of its readers are proven.
$script:MissionReaders = @('boss health', 'target health', 'life support', 'squad', 'excavation', 'archon hunt')
$script:PictureReaders = @{
    'snapshot' = @('menus'); 'mission' = $script:MissionReaders
    'recording' = @('status icons', 'damage numbers', 'screens') + $script:MissionReaders
    'corner' = @('corner minimap'); 'vendor' = @('vendor panels'); 'portau' = @('portau cards')
    'reactant' = @('squad'); 'calendar' = @('1999 calendar'); 'calmiss' = @('1999 calendar'); 'code' = @('spy code'); 'codemiss' = @('spy code'); 'nocode' = @('spy code')
    'vault' = @('spy consoles'); 'vaultmiss' = @('spy consoles')
    'panel' = @('target health', 'life support', 'excavation', 'archon hunt')
}

function Get-PantheonProvenReaders { return $script:ProvenReaders }

function Test-PantheonPictureProven {
    # Whether every reader this kind of picture is an example for is proven. A kind that is not listed is not.
    param([string]$Kind, [string[]]$Proven = $script:ProvenReaders)
    if (-not $script:PictureReaders.ContainsKey($Kind)) { return $false }
    foreach ($r in $script:PictureReaders[$Kind]) { if (@($Proven) -notcontains $r) { return $false } }
    return $true
}

function Get-PantheonPictureDays {
    # How many days a development build keeps this kind of picture: -Days once its readers are proven, before that no end.
    param([string]$Kind, [int]$Days)
    if (Test-PantheonPictureProven -Kind $Kind) { return $Days } else { return 36500 }
}

function Save-PantheonPictureData {
    # Writes the text read from a picture so that it is whole on the disk or not there at all. $true when it is there
    # and reads the same; $false otherwise (a full disk, a folder that is gone), with an older file left as it was.
    param([string]$Path, [string]$Text)
    $part = $Path + '.part'
    try {
        $bytes = $script:PictureUtf8.GetBytes($Text)
        $out = [IO.File]::Create($part)
        try { $out.Write($bytes, 0, $bytes.Length); $out.Flush($true) } finally { $out.Dispose() }
        if (-not [string]::Equals([IO.File]::ReadAllText($part, $script:PictureUtf8), $Text, [StringComparison]::Ordinal)) { throw 'it does not read the same' }
        if ([IO.File]::Exists($Path)) { [IO.File]::Replace($part, $Path, [NullString]::Value) } else { [IO.File]::Move($part, $Path) }
        return $true
    } catch { try { [IO.File]::Delete($part) } catch { }; return $false }
}

function Complete-PantheonPicture {
    # Deletes one picture when its data is safe. -Data: the file that holds it. -Check: given that file's text as it is on
    # the disk now, says $true when all that was read from the picture is in it. Returns the bytes freed (0: it stays).
    param([string]$Picture, [string]$Data, [scriptblock]$Check)
    try {
        $f = New-Object IO.FileInfo $Picture
        if (-not $f.Exists -or -not [IO.File]::Exists($Data)) { return [long]0 }
        $good = @(& $Check ([IO.File]::ReadAllText($Data, $script:PictureUtf8)))
        if ($good.Count -ne 1 -or $good[0] -isnot [bool] -or -not $good[0]) { return [long]0 }
        $n = [long]$f.Length; $f.Delete(); return $n
    } catch { return [long]0 }
}

function Limit-PantheonExamples {
    # (2026-12-26, the owner: "whenever pantheon gets what it needs from image data, the images should be gotten ridof") For a
    # development build's keepers, whose readers still learn: what was read surely goes at once, but for a few examples.
    # -Items: one for each look or panel: @{ at (ms); kind (what it is an example of); done (read surely); files (its pictures,
    #   which go or stay together); mark (text that stands in its line of the data file); group (the doubtful are counted
    #   apart for each, when given) }.
    # -Data: the file with the readings. A done one goes only when its mark is found there, read again from the disk.
    # Kept: of the done, the newest -PerKind of each kind; of the others, the newest -Doubtful of each group (they show what the
    #   reader cannot do yet; more of them teach nothing new). -Keep: marks that always stay.
    # Only .png and .jpg files under -Root. Returns @{ files; bytes; marks (of the items gone, for the keeper's own list) }.
    param([Parameter(Mandatory = $true)][string]$Root, $Items, [Parameter(Mandatory = $true)][string]$Data, [int]$PerKind = 2, [int]$Doubtful = 10, [string[]]$Keep = @())
    $out = @{ files = 0; bytes = [long]0; marks = (New-Object System.Collections.Generic.List[string]) }
    $dir = New-Object IO.DirectoryInfo $Root
    if (-not $dir.Exists -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not [IO.File]::Exists($Data)) { return $out }
    $base = $dir.FullName.TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
    $text = [IO.File]::ReadAllText($Data, $script:PictureUtf8)
    $had = @{}; $open = @{}
    foreach ($i in @($Items | Where-Object { $_ } | Sort-Object { -[long]$_.at }, { [string]$_.mark })) {
        $mark = [string]$i.mark
        if (-not $mark -or $Keep -ccontains $mark) { continue }
        $written = $text.IndexOf($mark, [StringComparison]::Ordinal) -ge 0
        if ($i.done) {
            if (-not $written) { continue }
            $had[[string]$i.kind] = 1 + [int]$had[[string]$i.kind]
            if ($had[[string]$i.kind] -le $PerKind) { continue }
        } else { $g = [string]$i['group']; $open[$g] = 1 + [int]$open[$g]; if ($open[$g] -le $Doubtful) { continue } }
        $left = 0
        foreach ($f in @($i.files | Where-Object { $_ })) {
            $fi = New-Object IO.FileInfo ([string]$f)
            if (-not $fi.Exists) { continue }
            if (-not $fi.FullName.StartsWith($base, [StringComparison]::OrdinalIgnoreCase) -or $fi.Extension -notin '.png', '.jpg') { $left++; continue }
            try { $n = [long]$fi.Length; $fi.Delete(); $out.files++; $out.bytes += $n } catch { $left++ }   # held open: the next time
        }
        if (-not $left) { $out.marks.Add($mark) }
    }
    return $out
}

function Limit-PantheonWaitingPictures {
    # Pictures still waiting to be read, in all the folders together: past -MaxBytes the oldest go. Returns the bytes freed.
    # One made or last written before -HoldBefore stays and is not counted.
    param([string[]]$Folders, [long]$MaxBytes, [DateTime]$HoldBefore = [DateTime]::MinValue)
    $all = New-Object System.Collections.Generic.List[object]; $sum = [long]0; $gone = [long]0
    foreach ($dir in $Folders) {
        $d = New-Object IO.DirectoryInfo $dir
        if (-not $d.Exists -or ($d.Attributes -band [IO.FileAttributes]::ReparsePoint)) { continue }
        foreach ($f in $d.GetFiles()) { if ($f.CreationTimeUtc -ge $HoldBefore -and $f.LastWriteTimeUtc -ge $HoldBefore -and $f.Extension -in '.png', '.jpg' -and $f.Name -notlike '*.preview.jpg') { $all.Add($f); $sum += $f.Length } }
    }
    if ($sum -le $MaxBytes) { return $gone }
    foreach ($f in ($all | Sort-Object LastWriteTimeUtc, Name)) {
        if ($sum -le $MaxBytes) { break }
        try { $n = $f.Length; $f.Delete(); $sum -= $n; $gone += $n } catch { }
    }
    return $gone
}

function Test-PantheonSameFile {
    # Whether two files hold the same bytes.
    param([string]$A, [string]$B)
    $x = New-Object IO.FileInfo $A; $y = New-Object IO.FileInfo $B
    if (-not $x.Exists -or -not $y.Exists -or $x.Length -ne $y.Length -or $x.FullName -eq $y.FullName) { return $false }
    $h = [Security.Cryptography.SHA256]::Create()
    try { return [Convert]::ToBase64String($h.ComputeHash([IO.File]::ReadAllBytes($A))) -ceq [Convert]::ToBase64String($h.ComputeHash([IO.File]::ReadAllBytes($B))) } catch { return $false } finally { $h.Dispose() }
}

function Remove-PantheonSecondCopy {
    # Deletes -Copy when -Own holds the very same bytes. Nothing is lost.
    param([string]$Copy, [string]$Own)
    if (Test-PantheonSameFile -A $Copy -B $Own) { try { [IO.File]::Delete($Copy) } catch { } }
}

function Get-PantheonTrainerLimit {
    # The trainer's limit in bytes, as helper\data-kinds.json has it (the one place it is written).
    $k = @(([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'data-kinds.json'), $script:PictureUtf8) | ConvertFrom-Json).kinds | Where-Object { $_.root -eq 'data' -and $_.path -eq 'trainer' })
    return [long]([double]$k[0].maxMB * 1MB)
}

function Limit-PantheonTrainerData {
    # (2026-12-26) The trainer's whole folder under one limit, held by Pantheon itself: a minute after a start and when the
    # trainer opens. First what is there twice goes: a dataset picture its recording still has. Then, only past -MaxBytes and
    # down to nine tenths of it, the oldest first, in this order:
    #   1. the dataset's crops of damage numbers without an answer (the reading stays, as text)
    #   2. whole pictures: frames of recordings that were exported, of missions, of old archives
    #   3. the dataset's reserve frames
    #   4. number pictures of exported recordings of which no number was answered
    # Never: answers, labels, readings, logs, answered crops, icons, screens, snapshots, a mission's chosen set (few.jsonl), and
    # anything of a recording or mission written to in the last day. Returns { before; after; files; twice (bytes) }.
    param([string]$Root, [long]$MaxBytes = (Get-PantheonTrainerLimit), [DateTime]$Now = [DateTime]::UtcNow)
    $out = [pscustomobject]@{ before = [long]0; after = [long]0; files = 0; twice = [long]0 }
    $dir = New-Object IO.DirectoryInfo $Root
    if (-not $dir.Exists -or ($dir.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $out }
    $all = $dir.GetFiles('*', [IO.SearchOption]::AllDirectories)
    foreach ($f in $all) { $out.before += $f.Length }
    $out.after = $out.before
    $items = Join-Path $Root 'dataset\items'; $sets = Join-Path $Root 'dataset\recordings'
    $quiet = @{}; foreach ($d in $dir.GetDirectories()) { $quiet[$d.Name] = $true }
    foreach ($f in $all) { $top = $f.FullName.Substring($dir.FullName.TrimEnd('\', '/').Length + 1).Split([char[]]'\/')[0]; if (($Now - $f.LastWriteTimeUtc).TotalDays -lt 1) { $quiet[$top] = $false } }
    foreach ($pair in @(@('icons', 'glyphs'), @('screens', 'screens'))) {
        $p = New-Object IO.DirectoryInfo (Join-Path $items $pair[0]); if (-not $p.Exists) { continue }
        foreach ($r in $p.GetDirectories()) {
            foreach ($f in $r.GetFiles('*.png')) {
                if (-not (Test-PantheonSameFile -A $f.FullName -B (Join-Path $Root ($r.Name + '\' + $pair[1] + '\' + $f.Name)))) { continue }
                try { $n = $f.Length; $f.Delete(); $out.twice += $n; $out.after -= $n; $out.files++ } catch { }
            }
            if (-not [IO.Directory]::GetFileSystemEntries($r.FullName).Length) { try { $r.Delete() } catch { } }
        }
    }
    if ($out.after -le $MaxBytes) { return $out }

    $pics = { param([string]$Folder) $d = New-Object IO.DirectoryInfo $Folder; if ($d.Exists) { $d.GetFiles() | Where-Object { $_.Extension -in '.png', '.jpg' } } }
    $old = { param($Files) @($Files | Where-Object { $_ } | Sort-Object LastWriteTimeUtc, FullName) }
    $done = @($dir.GetDirectories() | Where-Object { $_.Name -match '^\d{8}-\d{6}$' -and $quiet[$_.Name] -and [IO.File]::Exists((Join-Path $sets ($_.Name + '\export.json'))) })
    $steps = @(
        { foreach ($l in @(if ([IO.Directory]::Exists($items)) { [IO.Directory]::GetFiles($items, 'numbers-*.jsonl') })) {
                foreach ($t in [IO.File]::ReadLines($l)) { if ($t.IndexOf('"answer":null', [StringComparison]::Ordinal) -ge 0) { $m = [regex]::Match($t, '"file":"(numbers/[\w./-]+\.png)"'); if ($m.Success -and $m.Groups[1].Value -notmatch '\.\.') { $f = New-Object IO.FileInfo (Join-Path $items $m.Groups[1].Value.Replace('/', '\')); if ($f.Exists) { $f } } } } } }
        { foreach ($d in $done) { & $pics (Join-Path $d.FullName 'frames') }
            foreach ($d in $dir.GetDirectories()) { if ($d.Name -match '^(missions|archive)-' -and $quiet[$d.Name] -and -not [IO.File]::Exists((Join-Path $d.FullName 'few.jsonl'))) { & $pics $d.FullName; & $pics (Join-Path $d.FullName 'frames') } } }
        { $r = New-Object IO.DirectoryInfo (Join-Path $Root 'dataset\reserve'); if ($r.Exists) { foreach ($d in $r.GetDirectories()) { & $pics $d.FullName } } }
        { $said = ''; $p = Join-Path $Root 'number-reviews.json'; if ([IO.File]::Exists($p)) { $said = [IO.File]::ReadAllText($p) }
            foreach ($d in $done) { foreach ($f in (& $pics (Join-Path $d.FullName 'numbers'))) { if ($said.IndexOf('"' + $d.Name + '/' + $f.BaseName + '#', [StringComparison]::Ordinal) -lt 0) { $f } } } }
    )
    foreach ($s in $steps) {
        foreach ($f in (& $old (& $s))) {
            if ($out.after -le $MaxBytes * 0.9) { return $out }
            try { $n = $f.Length; $f.Delete(); $out.after -= $n; $out.files++ } catch { }
        }
    }
    return $out
}

Export-ModuleMember -Function Get-PantheonProvenReaders, Test-PantheonPictureProven, Get-PantheonPictureDays, Save-PantheonPictureData, Complete-PantheonPicture, Limit-PantheonExamples, Limit-PantheonWaitingPictures, Remove-PantheonSecondCopy, Get-PantheonTrainerLimit, Limit-PantheonTrainerData
