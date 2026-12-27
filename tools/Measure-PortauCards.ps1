# Measures Portau's card reader on the pictures the development build kept (tools\Pantheon.PortauKeep.psm1): how many cards
# are read right, wrong or not at all, and how often a reading changes while the cards do not. A developer's tool for
# Windows PowerShell 5.1. It reads kept pictures only, looks at no window and sends nothing.
#
#   tools\Measure-PortauCards.ps1 [-DataRoot <folder>] [-Root <a checkout>] [-Labels <labels.json>] [-Csv <file>] [-Delete]
#
# -Root: the checkout whose reader is measured (this one at first), so two versions can be set against the same pictures.
# -Labels: what the cards really are, one entry a picture: { "<picture's name>": "7,K,JK,4", ... } (a board: x for a card,
#   JK for a Joker, - for an empty slot, 13 of them). Without it only unread cards and changes are counted.
# -Shapes: writes what the reader has to go by on each labelled card (Portau.CardShapes: corner shapes as bits, the edge's
#   lettering as greys, no picture) to this file, one line a card, to teach it from.
# -Pictures: a folder of kept pictures other than the recorder's own (one set aside).
# -Set: the reader's own numbers set otherwise for this measurement, such as "SoftInk=0 JokerRows=0.35" (Portau's public
#   fields). -Misses: how often each card was read as what, for those not read right.
# -Pack: writes a small set to measure on into this new folder, so the pictures themselves can go (the owner,
#   2026-12-25: "we use the data and get rid of the screenshots where we can"). Of each labelled hand or board of a game
#   the first three pictures and every one with a card not read right; in them only the corners and middles the reader
#   goes by stay as they were, the rest is black and white. Each is read again: one read otherwise than its picture is
#   kept as it was. Its looks.jsonl and labels.json go with it: measure with -Pictures <folder> -Labels <folder>\labels.json.
# -Delete: removes every kept picture and the list afterwards.
param([string]$DataRoot = $(if ($env:PANTHEON_HOME) { $env:PANTHEON_HOME } else { Join-Path $env:LOCALAPPDATA 'Pantheon' }),
    [string]$Root = (Split-Path -Parent $PSScriptRoot), [string]$Labels = '', [string]$Csv = '', [string]$Shapes = '', [string]$Pictures = '', [string]$Set = '', [string]$Pack = '', [switch]$Misses, [switch]$Delete)
$ErrorActionPreference = 'Stop'
$dir = $(if ($Pictures) { $Pictures } else { Join-Path $DataRoot 'dev-logwatch\portau' })
if ($Pictures -and $Delete) { throw '-Delete is for the recorder''s own folder only.' }
if ($Pack -and (-not $Labels -or (Test-Path -LiteralPath $Pack))) { throw '-Pack needs -Labels and a folder that is not there yet.' }
$looks = New-Object System.Collections.ArrayList
$shapeLines = New-Object System.Collections.ArrayList
$list = Join-Path $dir 'looks.jsonl'
if (-not (Test-Path -LiteralPath $list)) { Write-Host 'No kept Portau pictures.'; return }
Import-Module (Join-Path (Join-Path $Root 'helper') 'Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue 3>$null 6>$null
$helper = @(Get-Module Pantheon.Helper)[0]
if (-not (& $helper { Import-PantheonLiveVision })) { throw 'The screen reader could not be loaded.' }
foreach ($p in @($Set -split '\s+' | Where-Object { $_ })) { $k, $v = $p -split '=', 2; $f = [Pantheon.Portau].GetField($k); if (-not $f) { throw "No such number: $k" }; $f.SetValue($null, [Convert]::ChangeType($v, $f.FieldType, [Globalization.CultureInfo]::InvariantCulture)) }
$missed = @{}
$truth = @{}
function Read-KeptPicture {
    # What the reader sees in one kept picture: the reading, and what each card or slot was read as.
    param($Bitmap, $Look)
    $part = New-Object System.Drawing.Rectangle ([int]$Look.left), ([int]$Look.top), $Bitmap.Width, $Bitmap.Height; $area = New-Object System.Drawing.Rectangle 0, 0, ([int]$Look.width), ([int]$Look.height)
    $r = & $helper { param($b, $p, $a, $h) Read-PantheonPortau -Bitmap $b -Part $p -Area $a -Hands $h } $Bitmap $part $area ($Look.kind -ne 'board')
    $read = @(if ($Look.kind -eq 'board') { $r.Board | ForEach-Object { if ($_ -eq 'joker') { 'JK' } elseif ($_) { 'x' } else { '-' } } } elseif ($Look.kind -eq 'mine') { $r.Mine | ForEach-Object { $_.Rank } } else { $r.Theirs | ForEach-Object { $_.Rank } })
    return @{ reading = $r; read = $read }
}
function Open-KeptPicture {
    param([string]$Path)
    $raw = New-Object System.Drawing.Bitmap $Path
    try { return $raw.Clone((New-Object System.Drawing.Rectangle 0, 0, $raw.Width, $raw.Height), [System.Drawing.Imaging.PixelFormat]::Format24bppRgb) } finally { $raw.Dispose() }
}
if ($Labels) { $j = Get-Content -LiteralPath $Labels -Raw | ConvertFrom-Json; foreach ($p in $j.PSObject.Properties) { $truth[$p.Name] = [string]$p.Value } }
$sum = @{}; $rows = New-Object System.Collections.ArrayList; $before = @{}
foreach ($kind in 'mine', 'theirs', 'board') { $sum[$kind] = @{ pictures = 0; cards = 0; right = 0; wrong = 0; unread = 0; count = 0; flips = 0; pairs = 0 } }
foreach ($line in [IO.File]::ReadAllLines($list)) {
    $l = $line | ConvertFrom-Json
    if ($l.kind -eq 'played' -or -not $l.PSObject.Properties['left']) { continue }
    $name = '{0}-{1}.png' -f $l.at, $l.kind; $path = Join-Path $dir $name
    if (-not (Test-Path -LiteralPath $path)) { continue }
    $bmp = Open-KeptPicture $path
    try { $k = Read-KeptPicture $bmp $l } finally { $bmp.Dispose() }
    $r = $k.reading; $read = $k.read
    if ($Pack -and $truth.ContainsKey($name)) { [void]$looks.Add(@{ name = $name; path = $path; look = $l; line = $line; read = ($read -join ','); cards = @(if ($l.kind -eq 'mine') { $r.Mine } elseif ($l.kind -eq 'theirs') { $r.Theirs }) }) }
    if ($Shapes -and $l.kind -ne 'board' -and $truth.ContainsKey($name)) {
        $t = @($truth[$name] -split ','); $cs = @(if ($l.kind -eq 'mine') { $r.Mine } else { $r.Theirs })
        if ($t.Count -eq $cs.Count) { for ($i = 0; $i -lt $t.Count; $i++) { [void]$shapeLines.Add((@($name, $l.kind, $i, $t[$i], $cs[$i].Rank, "$($cs[$i].X),$($cs[$i].Y),$($cs[$i].W),$($cs[$i].H)") + @([Pantheon.Portau]::CardShapes($cs[$i]))) -join '|') } }
    }
    $s = $sum[$l.kind]; $s.pictures++; $s.unread += @($read | Where-Object { $_ -eq '?' }).Count
    if ($truth.ContainsKey($name)) {
        $t = @($truth[$name] -split ','); $s.cards += $t.Count
        if ($t.Count -ne $read.Count) { $s.count++; $s.wrong += $t.Count }
        else { for ($i = 0; $i -lt $t.Count; $i++) { if ($read[$i] -eq $t[$i]) { $s.right++ } elseif ($read[$i] -ne '?') { $s.wrong++ }; if ($read[$i] -ne $t[$i]) { $mk = "$($l.kind) $($t[$i]) -> $($read[$i])"; $missed[$mk] = 1 + [int]$missed[$mk] } } }
        # The same cards at the picture before, read otherwise: a flicker.
        $b = $before[$l.kind]
        if ($b -and $b.truth -eq $truth[$name] -and $b.game -eq $l.game) { $s.pairs++; if ($b.read -ne ($read -join ',')) { $s.flips++ } }
        $before[$l.kind] = @{ truth = $truth[$name]; read = ($read -join ','); game = $l.game }
    }
    [void]$rows.Add([pscustomobject]@{ picture = $name; why = $l.why; then = $l.read; now = ($read -join ','); settled = $l.settled; truth = $truth[$name] })
}
foreach ($kind in 'mine', 'theirs', 'board') {
    $s = $sum[$kind]
    if (-not $s.pictures) { continue }
    if ($s.cards) { Write-Host ('{0}: {1} pictures, {2} cards labelled: {3:0.0}% right, {4:0.0}% wrong ({5} pictures with the wrong number of cards); {6} of {7} looks at the same cards read otherwise than the look before' -f $kind, $s.pictures, $s.cards, (100 * $s.right / $s.cards), (100 * $s.wrong / $s.cards), $s.count, $s.flips, $s.pairs) }
    else { Write-Host ('{0}: {1} pictures, {2} cards unread (no labels)' -f $kind, $s.pictures, $s.unread) }
}
if ($Misses) { Write-Host ('  ' + (@($missed.GetEnumerator() | Sort-Object -Property Value -Descending | ForEach-Object { "$($_.Key): $($_.Value)" }) -join '; ')) }
if ($Shapes) { [IO.File]::WriteAllLines($Shapes, [string[]]@($shapeLines)); Write-Host "$($shapeLines.Count) cards' shapes written" }
if ($Pack) {
    if (-not ('PortauPack' -as [type])) {
        Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Imaging; using System.Runtime.InteropServices;
public static class PortauPack
{
    // Outside the rectangles (in the picture's own pixels) only card face or not is left, as Portau.White sees it.
    public static void Flatten(Bitmap b, Rectangle[] keep)
    {
        var d = b.LockBits(new Rectangle(0, 0, b.Width, b.Height), ImageLockMode.ReadWrite, PixelFormat.Format24bppRgb);
        var p = new byte[d.Stride * b.Height]; Marshal.Copy(d.Scan0, p, 0, p.Length);
        for (int y = 0; y < b.Height; y++) for (int x = 0; x < b.Width; x++)
        {
            bool stay = false; foreach (var r in keep) if (r.Contains(x, y)) { stay = true; break; }
            if (stay) continue;
            int i = y * d.Stride + x * 3, mn = Math.Min(p[i], Math.Min(p[i + 1], p[i + 2])), mx = Math.Max(p[i], Math.Max(p[i + 1], p[i + 2]));
            p[i] = p[i + 1] = p[i + 2] = (byte)(mn > 165 && mx - mn < 60 ? 255 : 0);
        }
        Marshal.Copy(p, 0, d.Scan0, p.Length); b.UnlockBits(d);
    }
}
'@
    }
    [void][IO.Directory]::CreateDirectory($Pack)
    $seen = @{}; $lines = New-Object System.Collections.ArrayList; $names = [ordered]@{}; $whole = 0; $was = [long]0; $now = [long]0
    foreach ($k in $looks) {
        $was += (New-Object IO.FileInfo $k.path).Length; $l = $k.look; $t = $truth[$k.name]
        $key = "$($l.game) $($l.kind) $t"; $seen[$key] = 1 + [int]$seen[$key]
        if ($seen[$key] -gt 3 -and $k.read -eq (@($t -split ',') -join ',')) { continue }
        $to = Join-Path $Pack $k.name; $bmp = Open-KeptPicture $k.path
        try {
            # A hand: from a little left of each card to its right side, down past its middle. A board: the slots of J, Q, K.
            $keep = @(if ($l.kind -eq 'board') { $x = [int]($l.width / 2 + 3.4 * 0.1254 * $l.height) - [int]$l.left; New-Object System.Drawing.Rectangle $x, 0, ([Math]::Max(1, $bmp.Width - $x)), $bmp.Height }
                else { foreach ($c in $k.cards) { New-Object System.Drawing.Rectangle ([int]($c.X - 0.3 * $c.W) - [int]$l.left), ([int]($c.Y - 0.1 * $c.H) - [int]$l.top), ([int](1.3 * $c.W)), ([int](0.75 * $c.H)) } })
            [PortauPack]::Flatten($bmp, [System.Drawing.Rectangle[]]$keep); $bmp.Save($to, [System.Drawing.Imaging.ImageFormat]::Png)
            $again = (Read-KeptPicture $bmp $l).read -join ','
        } finally { $bmp.Dispose() }
        if ($again -ne $k.read) { [IO.File]::Copy($k.path, $to, $true); $whole++ }
        $now += (New-Object IO.FileInfo $to).Length; [void]$lines.Add($k.line); $names[$k.name] = $t
    }
    $enc = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText((Join-Path $Pack 'looks.jsonl'), (@($lines) -join "`n") + "`n", $enc)
    [IO.File]::WriteAllText((Join-Path $Pack 'labels.json'), (ConvertTo-Json -InputObject $names), $enc)
    Write-Host ('Packed {0} of {1} labelled pictures ({2} kept as they were): {3:0.0} MB of {4:0.0} MB' -f $names.Count, $looks.Count, $whole, ($now / 1MB), ($was / 1MB))
}
if ($Csv) { $rows | Export-Csv -LiteralPath $Csv -NoTypeInformation -Encoding UTF8 }
if ($Delete) { Import-Module (Join-Path $PSScriptRoot 'Pantheon.PortauKeep.psm1') -Force; Write-Host "Removed $(Clear-PantheonPortauKeep -Root $dir) pictures." }
