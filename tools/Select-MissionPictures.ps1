# Select-MissionPictures.ps1: chooses the small set of a mission recorder's pictures that the screen readers still need
# as examples, and can delete the others. A developer's tool for Windows PowerShell 5.1.
#
# What it is for (2026-12-25, the owner: "We take screenshots to get useful data, but then we use the data and get rid of
# the screenshots where we can", and no screen reading may get worse): a recording is a picture every second or few, most of
# them alike. Their readings stay as text (tools\Read-MissionPictures.ps1); these pictures stay as they are:
#   mission   every picture of a mission whose name or type matches -Missions, in a row
#   boss      a boss bar was read, or the log says a boss is alive
#   health    an enemy's health bar was read
#   squad     the squad list was read
#   panel     a number of the objective panel that the pictures just before and after both show is missing, or stands off
#   marked    the owner marked the moment, or a Void Flood condition was added
#   unread    no reading, a failed one, or no line about its moment
#   sample    of the rest the first of each mission and screen, and one in -Every
#
#   tools\Select-MissionPictures.ps1 -Folder <missions-... folder>            counts only; it changes nothing
#   tools\Select-MissionPictures.ps1 -Folder <missions-... folder> -Delete    deletes the others, for good
#   ... -Few -List <file.jsonl>             chooses about 200 instead, spread over the recording, and writes their names and reasons
#                                           to the list: 60 panels with a number missing or off, 10 for each mission type with
#                                           numbers in its panel, 20 boss bars, 20 enemy health bars, 10 squad lists
#   ... -List <file.jsonl> -Delete          deletes every picture that the list, once checked by a person, does not name
#
# Reads frames.jsonl (the moment: time, mission, objective) and readings.jsonl (what was read) in the folder; both stay.
# What it deletes: with -Delete, only .jpg and .png files in the folder's own "frames" that have a line in both files.
# What it refuses: a "frames" that is a link to somewhere else. It opens no picture, sends nothing and prints no text read.
param([Parameter(Mandatory = $true)][string]$Folder, [string]$Missions = 'MT_DEFENSE|Mirror ?Defense|Armageddon', [int]$Every = 10, [switch]$Few, [string]$List = '', [switch]$Delete)
$ErrorActionPreference = 'Stop'
if ($Few -and ($Delete -or -not $List)) { throw 'With -Few give -List, a new file for the names; deleting is a step of its own, once the list was checked.' }
$frames = New-Object IO.DirectoryInfo (Join-Path $Folder 'frames')
if (-not $frames.Exists -or ($frames.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'There is no folder "frames" of its own there.' }

function Read-Lines([string]$Path) {
    # The file's lines by picture name; a line that does not read is left out, so its picture stays.
    $m = @{}
    foreach ($l in [IO.File]::ReadAllLines($Path)) { if (-not $l) { continue }; try { $j = $l | ConvertFrom-Json } catch { continue }; if ($j.PSObject.Properties['file'] -and $j.file) { $m[[string]$j.file] = $j } }
    return $m
}
function Get-Part($Object, [string]$Name) { if ($null -ne $Object -and $Object.PSObject.Properties[$Name]) { return $Object.$Name } }

function Select-Spread($Rows, [int]$Count) {
    # At most so many of them, evenly spread over the recording.
    $r = @($Rows); if ($r.Count -le $Count) { return $r }
    for ($n = 0; $n -lt $Count; $n++) { $r[[int][Math]::Floor($n * $r.Count / $Count)] }
}

function Find-Number($Panel, $Like) {
    # The number of the same kind nearest to the place of another, at most 12 steps off either way.
    $best = $null; $off = 13
    foreach ($t in $Panel) { if ($t.kind -ceq $Like.kind) { $o = [Math]::Max([Math]::Abs($t.x - $Like.x), [Math]::Abs($t.y - $Like.y)); if ($o -lt $off) { $off = $o; $best = $t } } }
    return $best
}

$moments = Read-Lines (Join-Path $Folder 'frames.jsonl')
$readings = Read-Lines (Join-Path $Folder 'readings.jsonl')
$all = @($frames.GetFiles() | Where-Object { $_.Extension -in '.jpg', '.png' } | Sort-Object Name)
# Each picture's place in the recording: its time, its mission, and its panel's numbers with their places.
$rows = @(foreach ($f in $all) {
    $m = $moments[$f.Name]; $r = $readings[$f.Name]; $a = Get-Part $m 'activity'
    [pscustomobject]@{ file = $f; m = $m; r = $r; at = [long](Get-Part $m 'at'); mission = ('{0} {1}' -f (Get-Part $a 'name'), (Get-Part $a 'missionType')); screen = [string](Get-Part $m 'screen')
        panel = @(foreach ($t in @(Get-Part $r 'panel')) { $d = 0.0; if ($t -and [double]::TryParse([string]$t.value, [ref]$d)) { [pscustomobject]@{ kind = [string]$t.kind; x = [int]$t.x; y = [int]$t.y; v = $d } } })
        why = New-Object System.Collections.Generic.List[string] }
})
# (A recording's parts each number from the start: the moments' own times give the order.)
$rows = @($rows | Sort-Object -Property at)
$seen = @{}; $rest = 0
for ($i = 0; $i -lt $rows.Count; $i++) {
    $x = $rows[$i]
    if (-not $x.m -or -not $x.r -or (Get-Part $x.r 'error')) { $x.why.Add('unread'); continue }
    if ($Missions -and $x.mission -match $Missions) { $x.why.Add('mission') }
    if ((Get-Part $x.r 'boss') -or (Get-Part $x.m 'bossBar') -or (Get-Part $x.m 'bossAlive')) { $x.why.Add('boss') }
    if (Get-Part $x.r 'health') { $x.why.Add('health') }
    if (Get-Part $x.r 'squad') { $x.why.Add('squad') }
    if ([string](Get-Part $x.m 'why') -match '^(mark|condition)') { $x.why.Add('marked') }
    # Its panel against the pictures just before and after, of the same mission and within half a minute.
    if ($i -gt 0 -and $i + 1 -lt $rows.Count) {
        $p = $rows[$i - 1]; $q = $rows[$i + 1]
        if ($p.mission -ceq $x.mission -and $q.mission -ceq $x.mission -and $x.at - $p.at -lt 30000 -and $q.at - $x.at -lt 30000) {
            foreach ($t in $p.panel) {
                # a number both neighbours have in the same place and nearly alike: this picture must have it too
                $u = Find-Number $q.panel $t; if (-not $u) { continue }
                $room = [Math]::Max(1.0, 0.1 * [Math]::Max([Math]::Abs($t.v), [Math]::Abs($u.v)))
                if ([Math]::Abs($t.v - $u.v) -gt $room) { continue }
                $own = Find-Number $x.panel $t
                if (-not $own -or $own.v -lt [Math]::Min($t.v, $u.v) - $room -or $own.v -gt [Math]::Max($t.v, $u.v) + $room) { $x.why.Add('panel'); break }
            }
        }
    }
    if ($x.why.Count) { continue }
    $key = $x.mission + '|' + $x.screen
    if (-not $seen.ContainsKey($key) -or $rest % $Every -eq 0) { $x.why.Add('sample') }
    $seen[$key] = $true; $rest++
}

$mb = { param($list) '{0,6} pictures, {1,8:N1} MB' -f @($list).Count, ((@($list) | ForEach-Object { $_.file.Length } | Measure-Object -Sum).Sum / 1MB) }
$go = @($rows | Where-Object { -not $_.why.Count }); $stay = @($rows | Where-Object { $_.why.Count })
Write-Output ('all       ' + (& $mb $rows))
foreach ($w in 'mission', 'boss', 'health', 'squad', 'panel', 'marked', 'unread', 'sample') {
    Write-Output ('{0,-9} {1}, only for this {2}' -f $w, (& $mb @($rows | Where-Object { $_.why.Contains($w) })), @($rows | Where-Object { $_.why.Count -eq 1 -and $_.why[0] -eq $w }).Count)
}
Write-Output ('stay      ' + (& $mb $stay)); Write-Output ('not kept  ' + (& $mb $go))
if ($Few) {
    if ([IO.File]::Exists($List)) { throw 'The list is there already; it is not written over.' }
    $chosen = @{}
    $take = { param($Name, $From, [int]$Count) foreach ($x in @(Select-Spread @($From) $Count)) { if (-not $chosen.ContainsKey($x.file.Name)) { $chosen[$x.file.Name] = New-Object System.Collections.Generic.List[string] }; $chosen[$x.file.Name].Add($Name) } }
    $read = @($rows | Where-Object { -not $_.why.Contains('unread') })
    & $take 'panel off' @($read | Where-Object { $_.why.Contains('panel') }) 60
    foreach ($g in @($read | Where-Object { $_.panel.Count -and (Get-Part (Get-Part $_.m 'activity') 'missionType') } | Group-Object { [string](Get-Part (Get-Part $_.m 'activity') 'missionType') } | Sort-Object Name)) { & $take ('type ' + $g.Name) $g.Group 10 }
    & $take 'boss bar' @($read | Where-Object { Get-Part $_.r 'boss' }) 20
    & $take 'enemy health' @($read | Where-Object { $_.why.Contains('health') }) 20
    & $take 'squad list' @($read | Where-Object { $_.why.Contains('squad') }) 10
    $some = @($rows | Where-Object { $chosen.ContainsKey($_.file.Name) })
    [IO.File]::WriteAllLines($List, [string[]]@($some | ForEach-Object { ConvertTo-Json -InputObject ([ordered]@{ file = $_.file.Name; at = $_.at; why = @($chosen[$_.file.Name]) }) -Compress }))
    foreach ($g in @($chosen.Values | ForEach-Object { $_ } | Group-Object | Sort-Object Name)) { Write-Output ('few       {0}: {1}' -f $g.Name, $g.Count) }
    Write-Output ('few       ' + (& $mb $some))
}
if (-not $Delete) { exit 0 }
if ($List) {
    $named = Read-Lines $List
    if (-not $named.Count -or @($named.Keys | Where-Object { -not [IO.File]::Exists((Join-Path $frames.FullName $_)) }).Count) { throw 'The list is empty or names a picture that is not there: nothing is deleted.' }
    $go = @($rows | Where-Object { $_.m -and $_.r -and -not $named.ContainsKey($_.file.Name) })
}
$n = 0; $bytes = [long]0
foreach ($x in $go) { $size = $x.file.Length; try { $x.file.Delete(); $n++; $bytes += $size } catch { Write-Output "Not deleted: $($x.file.Name) ($($_.Exception.GetType().Name))" } }
Write-Output ('Deleted {0} pictures, {1:N1} MB. Their moments and readings stay in frames.jsonl and readings.jsonl.' -f $n, ($bytes / 1MB))
