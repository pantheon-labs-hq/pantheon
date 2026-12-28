# Pantheon.VendorKeep.psm1: keeps small pictures of the vendor confirm panels Pantheon was not sure of for a short while,
# with what was read in them, so the reader can be measured and improved on real panels. A development build only: the
# helper loads this from tools\, which is never packed for players (as tools\Pantheon.PortauKeep.psm1).
#
# (2026-12-25, a real visit: the Chips row of two panels in five was left out by every look, and nothing was left to see
# why from.)
# What is kept, in <data folder>\dev-logwatch\vendor\:
#   <ms>-first.png, <ms>-last.png   the panel at its first and its last look, cut to the panel's own place
#   missed.jsonl                    a line for each purchase panel no look read: how long it was up and the looks around it
#   <ms>-first.png alone            (2026-12-26) what a look at a missed panel saw, the whole part: only such a picture shows
#                                   why nothing was found in it (at most 6 a run)
#   panels.jsonl                    a line for each unsure panel: its place in the picture taken, the ware and costs read,
#                                   what was unsure (the reader's own words, never the text on the screen), the looks
# Panels whose reading stayed unsure or incomplete. (2026-12-26) Also ten that were read surely, since only a picture shows
# whether a sure price was right; after ten, a sure one leaves nothing. use in panels.jsonl: 'learn' for every other unsure
# panel, 'test' for the rest and for the sure ones. The reader is only ever changed by looking at 'learn', and its figures
# are taken from 'test'. The panel shows how many of each currency the player holds: the pictures stay on this PC, and
# nothing is sent anywhere.
# At most 40 panels a run and 20 MB in all. Gone again: on hold, never by age for now (it was
# 3 days; 2026-12-25, the owner: no screen reading may get worse): the pictures stay until this reader gives the same results on them before and after, and is proven in play (the list of proven
# readers in helper\Pantheon.PictureData.psm1). Then: 3 again.
# (2026-12-27, two real visits read right) Meanwhile only examples stay (Limit-PantheonVendorKeep): of the panels read surely
# the newest of each kind (its currencies), and the newest ten unsure ones and ten looks at a missed panel.
# With 20 MB there nothing more is kept. Clear-PantheonVendorKeep (tools\Measure-VendorPanels.ps1 -Delete) removes the lot.
# The reader's thread hands over copies of its pictures (Add-PantheonVendorKeepLook) and they are written only once the
# panel is done with (Save-PantheonVendorKeep), so no price waits for the disk.

$script:KeepUtf8 = New-Object System.Text.UTF8Encoding($false)
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking
$script:KeepDays = Get-PantheonPictureDays -Kind 'vendor' -Days 3   # no end while its reader is not proven: see "Gone again" above
$script:KeepMaxBytes = 20MB
$script:KeepMaxPanels = 40
$script:KeepSure = 10

function New-PantheonVendorKeep {
    # The keeper's state for one folder; old pictures go at once.
    param([Parameter(Mandatory = $true)][string]$Root)
    [void](Clear-PantheonVendorKeep -Root $Root -OlderThanDays $script:KeepDays)
    [void](Limit-PantheonVendorKeep -Root $Root)
    return @{ root = $Root; panels = 0; up = @{}; blank = (New-Object System.Collections.ArrayList); blanks = 0 }
}

function Clear-PantheonVendorKeep {
    # Removes the kept pictures older than so many days (0: all of them) and gives how many went, their lines with them;
    # with none left the folder goes too. Only this keeper's own files.
    param([Parameter(Mandatory = $true)][string]$Root, [double]$OlderThanDays = 0)
    if (-not [IO.Directory]::Exists($Root)) { return 0 }
    $gone = 0; $limit = [DateTimeOffset]::UtcNow.AddDays(-$OlderThanDays).ToUnixTimeMilliseconds()
    foreach ($f in [IO.Directory]::GetFiles($Root, '*.png')) {
        $m = [regex]::Match([IO.Path]::GetFileName($f), '^(\d{13})-(?:first|last)\.png$')
        if ($m.Success -and ($OlderThanDays -le 0 -or [long]$m.Groups[1].Value -lt $limit)) { [IO.File]::Delete($f); $gone++ }
    }
    foreach ($name in 'panels.jsonl', 'missed.jsonl') {
        $list = Join-Path $Root $name
        if (-not [IO.File]::Exists($list)) { continue }
        $keep = @(if ($OlderThanDays -gt 0) { foreach ($l in [IO.File]::ReadAllLines($list)) { $m = [regex]::Match($l, '^\{"at":(\d+)'); if ($m.Success -and [long]$m.Groups[1].Value -ge $limit) { $l } } })
        if ($keep.Count) { [IO.File]::WriteAllLines($list, [string[]]$keep, $script:KeepUtf8) } else { [IO.File]::Delete($list) }
    }
    if (-not [IO.Directory]::GetFileSystemEntries($Root).Length) { [IO.Directory]::Delete($Root) }
    return $gone
}

function Limit-PantheonVendorKeep {
    # Only examples stay (see the top). A picture with no line in panels.jsonl is a look at a missed panel. The lines stay:
    # they are the readings. Gives how many files went.
    param([Parameter(Mandatory = $true)][string]$Root)
    $list = Join-Path $Root 'panels.jsonl'
    if (-not [IO.File]::Exists($list)) { return 0 }
    $known = @{}
    $items = @(foreach ($l in [IO.File]::ReadAllLines($list)) {
        $o = $null; try { $o = ConvertFrom-Json -InputObject $l } catch { continue }
        if (-not $o -or $null -eq $o.PSObject.Properties['at'] -or $known[[string]$o.at]) { continue }
        $known[[string]$o.at] = $true
        $kind = (@(if ($null -ne $o.PSObject.Properties['costs']) { foreach ($c in @($o.costs)) { if ($c) { [string]$c.currency } } }) | Sort-Object) -join '+'
        @{ at = [long]$o.at; kind = $kind; group = 'unsure'; done = [bool]($null -ne $o.PSObject.Properties['sure'] -and $o.sure); mark = '{"at":' + [string]$o.at + ','
            files = @((Join-Path $Root "$($o.at)-first.png"), (Join-Path $Root "$($o.at)-last.png")) }
    })
    $items += @(foreach ($f in [IO.Directory]::GetFiles($Root, '*-first.png')) {
        $m = [regex]::Match([IO.Path]::GetFileName($f), '^(\d{13})-first\.png$')
        if ($m.Success -and -not $known[$m.Groups[1].Value]) { @{ at = [long]$m.Groups[1].Value; kind = ''; group = 'missed'; done = $false; mark = '{"at":' + $m.Groups[1].Value + ','; files = @($f) } }
    })
    # (a line whose pictures are gone already takes no example's place)
    $items = @($items | Where-Object { @($_.files | Where-Object { [IO.File]::Exists($_) }).Count })
    return (Limit-PantheonExamples -Root $Root -Items $items -Data $list -PerKind 1 -Doubtful 10).files
}

function Add-PantheonVendorKeepMiss {
    # A purchase panel (by the log's clock, OpenMs to CloseMs) that gave no reading: written with the looks from 2 s before
    # it to 1 s after, in ms from its opening, each with what it did (Notes, Pantheon.VendorPrices.psm1). No picture, no ware.
    param([Parameter(Mandatory = $true)][string]$Root, [object[]]$Notes, [long]$OpenMs, [long]$CloseMs)
    $near = @($Notes | Where-Object { $_ -and [long]$_.at -ge $OpenMs - 2000 -and [long]$_.at -le $CloseMs + 1000 } | ForEach-Object { ('{0} {1}' -f ([long]$_.at - $OpenMs), $_.did).Trim() })
    $path = Join-Path $Root 'missed.jsonl'
    if ([IO.File]::Exists($path) -and (New-Object IO.FileInfo $path).Length -gt 1MB) { return }
    [void][IO.Directory]::CreateDirectory($Root)
    [IO.File]::AppendAllText($path, (ConvertTo-Json -InputObject ([ordered]@{ at = $OpenMs; upMs = $CloseMs - $OpenMs; looks = $near }) -Compress) + "`n", $script:KeepUtf8)
}

function Add-PantheonVendorKeepBlank {
    # A look in an open shop that found no panel: a copy of its picture waits in memory, the newest six, until the log says
    # (seconds later) whether a panel was up then.
    param($Keep, [System.Drawing.Bitmap]$Bitmap, [long]$AtMs)
    if ($Keep.blanks -ge 6) { foreach ($b in $Keep.blank) { $b.bitmap.Dispose() }; $Keep.blank.Clear(); return }
    [void]$Keep.blank.Add(@{ at = $AtMs; bitmap = $Bitmap.Clone((New-Object System.Drawing.Rectangle 0, 0, $Bitmap.Width, $Bitmap.Height), $Bitmap.PixelFormat) })
    while ($Keep.blank.Count -gt 6) { $Keep.blank[0].bitmap.Dispose(); $Keep.blank.RemoveAt(0) }
}

function Save-PantheonVendorKeepBlank {
    # A panel no look read (by the log's clock): the last such picture taken while it was up, from 0.3 s after it opened, is
    # written; older ones are let go. Gives how many were written.
    param($Keep, [long]$OpenMs, [long]$CloseMs)
    $written = 0
    $hit = @($Keep.blank | Where-Object { [long]$_.at -ge $OpenMs + 300 -and [long]$_.at -le $CloseMs }) | Select-Object -Last 1
    $bytes = [long]0
    if ([IO.Directory]::Exists($Keep.root)) { foreach ($f in [IO.Directory]::GetFiles($Keep.root)) { $bytes += (New-Object IO.FileInfo $f).Length } }
    if ($hit -and $bytes -lt $script:KeepMaxBytes) {
        [void][IO.Directory]::CreateDirectory($Keep.root)
        $hit.bitmap.Save((Join-Path $Keep.root ('{0}-first.png' -f [long]$hit.at)), [System.Drawing.Imaging.ImageFormat]::Png); $written++; $Keep.blanks++
    }
    foreach ($b in @($Keep.blank | Where-Object { [long]$_.at -le $CloseMs })) { $b.bitmap.Dispose(); $Keep.blank.Remove($b) }
    return $written
}

function Test-PantheonVendorKeepWanted {
    # Whether a panel's reading leaves something to look into: none at all, unsure, incomplete, or a number or the ware
    # not read.
    param($Reading)
    if (-not $Reading) { return $true }
    return [bool]($Reading.uncertain -or -not $Reading.complete -or -not @($Reading.costs).Count -or @($Reading.missing).Count -or -not $Reading.item)
}

function Add-PantheonVendorKeepLook {
    # A look at a panel that is up: a copy of its picture waits in memory, the first and the newest one, until the panel
    # is done with. Open: the reader's own note of the panel (its part's open), Bitmap: the picture the look read.
    param($Keep, [string]$Panel, $Open, [System.Drawing.Bitmap]$Bitmap)
    if (-not $Open -or $Keep.panels -ge $script:KeepMaxPanels) { return }
    $u = $Keep.up[$Panel]
    if ($u -and -not [object]::ReferenceEquals($u.open, $Open)) { [void](Save-PantheonVendorKeep -Keep $Keep -Panel $Panel); $u = $null }
    if (-not $u) { $u = $Keep.up[$Panel] = @{ open = $Open; first = $null; last = $null } }
    $copy = $Bitmap.Clone((New-Object System.Drawing.Rectangle 0, 0, $Bitmap.Width, $Bitmap.Height), $Bitmap.PixelFormat)
    if (-not $u.first) { $u.first = $copy } else { if ($u.last) { $u.last.Dispose() }; $u.last = $copy }
}

function Save-PantheonVendorKeep {
    # The panels done with (all their looks taken, or gone from the screen): written when their reading is wanted, and let
    # go either way. Panel: this one, done or not. Gives how many pictures were written.
    param($Keep, [string]$Panel = '')
    $written = 0
    foreach ($id in @($Keep.up.Keys)) {
        $u = $Keep.up[$id]
        if ($(if ($Panel) { $id -ne $Panel } else { [bool]$u.open.more })) { continue }
        $Keep.up.Remove($id)
        try {
            $r = $u.open.merged
            $sure = -not (Test-PantheonVendorKeepWanted -Reading $r); $list = Join-Path $Keep.root 'panels.jsonl'
            $had = @(if ([IO.File]::Exists($list)) { [IO.File]::ReadAllLines($list) })
            $sureHad = @($had | Where-Object { $_ -match '"sure":true' }).Count
            if ($sure -and $sureHad -ge $script:KeepSure) { continue }
            [void](Clear-PantheonVendorKeep -Root $Keep.root -OlderThanDays $script:KeepDays)
            $bytes = [long]0
            if ([IO.Directory]::Exists($Keep.root)) { foreach ($f in [IO.Directory]::GetFiles($Keep.root)) { $bytes += (New-Object IO.FileInfo $f).Length } }
            if ($bytes -ge $script:KeepMaxBytes) { continue }
            [void][IO.Directory]::CreateDirectory($Keep.root)
            # The panel's own place with a little around it; the whole part when no look gave a place.
            $w = $u.first.Width; $h = $u.first.Height; $x0 = 0; $y0 = 0; $x1 = $w; $y1 = $h; $b = $u.open.box
            if ($b) {
                $m = 3 * [double]$b.h
                $x0 = [int][math]::Max(0, [double]$b.x - $m); $y0 = [int][math]::Max(0, [double]$b.y - $m)
                $x1 = [int][math]::Min($w, [double]$b.x2 + $m); $y1 = [int][math]::Min($h, [double]$b.y2 + $m)
                if ($x1 - $x0 -lt 8 -or $y1 - $y0 -lt 8) { $x0 = 0; $y0 = 0; $x1 = $w; $y1 = $h }
            }
            $at = [long]$u.open.at
            foreach ($which in 'first', 'last') {
                if (-not $u[$which]) { continue }
                $rect = New-Object System.Drawing.Rectangle $x0, $y0, ([math]::Min($x1, $u[$which].Width) - $x0), ([math]::Min($y1, $u[$which].Height) - $y0)
                $cut = $u[$which].Clone($rect, $u[$which].PixelFormat)
                try { $cut.Save((Join-Path $Keep.root ('{0}-{1}.png' -f $at, $which)), [System.Drawing.Imaging.ImageFormat]::Png) } finally { $cut.Dispose() }
                $written++
            }
            $Keep.panels++
            $line = [ordered]@{ at = $at; use = $(if ($sure -or ($had.Count - $sureHad) % 2) { 'test' } else { 'learn' }); sure = $sure; panel = $id; looks = [int]$u.open.looks; firstMs = $(if ($null -ne $u.open['ms']) { [int]$u.open.ms } else { $null })
                left = $x0; top = $y0; width = $w; height = $h
                item = $(if ($r -and $r.item) { [string]$r.item.name } else { $null })
                costs = @(if ($r) { foreach ($c in @($r.costs)) { [ordered]@{ amount = [long]$c.amount; currency = $c.currency; uncertain = [bool]$c.uncertain } } })
                missing = $(if ($r) { @($r.missing).Count } else { 0 }); flags = @(if ($r) { @($r.flags) }) }
            [IO.File]::AppendAllText((Join-Path $Keep.root 'panels.jsonl'), (ConvertTo-Json -InputObject $line -Compress -Depth 4) + "`n", $script:KeepUtf8)
            [void](Limit-PantheonVendorKeep -Root $Keep.root)
        } finally { if ($u.first) { $u.first.Dispose() }; if ($u.last) { $u.last.Dispose() } }
    }
    return $written
}

Export-ModuleMember -Function New-PantheonVendorKeep, Clear-PantheonVendorKeep, Limit-PantheonVendorKeep, Add-PantheonVendorKeepMiss, Add-PantheonVendorKeepBlank, Save-PantheonVendorKeepBlank, Test-PantheonVendorKeepWanted, Add-PantheonVendorKeepLook, Save-PantheonVendorKeep
