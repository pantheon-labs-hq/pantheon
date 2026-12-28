# Pantheon trainer: one recording session (workshop R133). Used by the trainer window and its replay check.
# Windows PowerShell 5.1. Saves frames of the Warframe window and a log of what the readers saw to
# %LOCALAPPDATA%\Pantheon\trainer\<session>\ (the owner allowed the trainer to save screenshots, 2026-11-21).
# Never clicks, presses keys, hooks or reads the game's memory; the window only feeds it frames of Warframe.
#
# What it reads on an enemy's plate (learned from the owner's first recording, 2026-11-21):
#   the health bar (fill, and the green part = damage the damage-over-time statuses will still deal), the status icons with their stacks, the
#   enemy's name (Windows OCR, matched to the wiki's enemy list for the faction) and level (OCR).
# From name and level it scales the enemy's health and shields (same formula as the engine's scaleEnemy), so the
# green part becomes an estimate in hit points, and it tallies that estimate by which damage-over-time statuses
# were on the enemy at the time.

Set-StrictMode -Version 2.0
$script:Utf8 = New-Object System.Text.UTF8Encoding($false)
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking
$script:StatusNames = @('Impact', 'Puncture', 'Slash', 'Heat', 'Cold', 'Electricity', 'Toxin', 'Blast', 'Radiation', 'Gas', 'Magnetic', 'Viral', 'Corrosive')
# Statuses that deal damage over time (wiki: Status Effect - Slash bleed, Heat burn, Toxin poison, Gas cloud,
# Electricity shock).
$script:DotNames = @('Slash', 'Heat', 'Toxin', 'Gas', 'Electricity')
$script:NotStatus = @('PlateMark', 'Not a status', 'Unsure')

function Import-PantheonVision {
    if (-not ('Pantheon.Vision' -as [type])) {
        Add-Type -AssemblyName System.Drawing
        $source = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\helper\PantheonVision.cs'))
        Add-Type -TypeDefinition $source -Language CSharp -ReferencedAssemblies System.Drawing, System.Core
    }
    if (-not [Pantheon.Vision]::ArrowReference) {
        $ap = Join-Path $PSScriptRoot 'learned\map-arrow.json'
        if (Test-Path -LiteralPath $ap) { [Pantheon.Vision]::ArrowReference = [string](([System.IO.File]::ReadAllText($ap) | ConvertFrom-Json).arrowUp) }
    }
}

function Get-PantheonTrainerFolder {
    param([string]$Folder)
    if ($Folder) { return $Folder }
    return (Join-Path $env:LOCALAPPDATA 'Pantheon\trainer')
}

function Get-PantheonTrainerSize {
    # Total size of the trainer folder in bytes.
    param([string]$Folder)
    if (-not (Test-Path -LiteralPath $Folder)) { return 0 }
    # (A folder with no files yet: there is nothing to measure, and no Sum to read.)
    $files = @(Get-ChildItem -LiteralPath $Folder -Recurse -File -ErrorAction SilentlyContinue)
    if (-not $files.Count) { return 0 }
    $s = ($files | Measure-Object -Property Length -Sum).Sum
    if (-not $s) { return 0 }
    return [long]$s
}

function Get-PantheonValue {
    # A field of a hashtable or object, or $Default when it is missing (old session files lack newer fields).
    param($Obj, [string]$Name, $Default = 0)
    if ($null -eq $Obj) { return $Default }
    if ($Obj -is [System.Collections.IDictionary]) { if ($Obj.Contains($Name)) { return $Obj[$Name] } else { return $Default } }
    $p = $Obj.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $Default
}

# ---------- OCR (Windows' own text recognition, for the plate's name, level and stack counts) ----------
$script:Ocr = $null
function Initialize-PantheonOcr {
    if ($script:Ocr) { return $true }
    try {
        Add-Type -AssemblyName System.Runtime.WindowsRuntime
        [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
        [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
        [void][Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
        $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
        if (-not $engine -or -not $asTask) { return $false }
        $script:Ocr = @{ AsTask = $asTask; Engine = $engine }
        return $true
    } catch { return $false }
}

function Wait-PantheonWinRt($Op, [type]$Type) {
    $t = $script:Ocr.AsTask.MakeGenericMethod($Type).Invoke($null, @($Op))
    [void]$t.Wait(5000)
    return $t.Result
}

function Read-PantheonOcrText {
    # OCR of the white text in one box of the frame. Words come back with their left edge in frame pixels.
    param([System.Drawing.Bitmap]$Bitmap, [System.Drawing.Rectangle]$Rect, [int]$Scale = 3, [System.Drawing.Rectangle[]]$Blank = $null)
    $none = @{ Text = ''; Words = @() }
    if ($Rect.IsEmpty -or -not (Initialize-PantheonOcr)) { return $none }
    $img = [Pantheon.Vision]::WhiteTextImage($Bitmap, $Rect, $Scale, $Blank)
    if (-not $img) { return $none }
    $ms = New-Object System.IO.MemoryStream
    $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $img.Dispose()
    $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $writer = New-Object Windows.Storage.Streams.DataWriter($ras.GetOutputStreamAt(0))
    $writer.WriteBytes($ms.ToArray()); $ms.Dispose()
    [void](Wait-PantheonWinRt ($writer.StoreAsync()) ([uint32])); [void]$writer.DetachStream(); $ras.Seek(0)
    $decoder = Wait-PantheonWinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $soft = Wait-PantheonWinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-PantheonWinRt ($script:Ocr.Engine.RecognizeAsync($soft)) ([Windows.Media.Ocr.OcrResult])
    $soft.Dispose(); $ras.Dispose()
    if (-not $result) { return $none }
    $words = @()
    foreach ($line in $result.Lines) { foreach ($w in $line.Words) {
        $b = $w.BoundingRect
        $words += @{ Text = $w.Text; X = [int]($Rect.X + ($b.X - 20) / $Scale); Right = [int]($Rect.X + ($b.X + $b.Width - 20) / $Scale) }
    } }
    return @{ Text = (@($result.Lines | ForEach-Object { $_.Text }) -join ' '); Words = $words }
}

$script:OcrTurnSign = 1.0
function Read-PantheonOcrLines {
    # Windows OCR of a whole picture (any text, OCR audit): one entry per line with its box (union of its words) in the
    # picture's pixels. Pictures wider than OCR allows are read at a smaller scale.
    param([System.Drawing.Bitmap]$Bitmap)
    if (-not $Bitmap -or -not (Initialize-PantheonOcr)) { return @() }
    $max = 2600.0; try { $max = [double][Windows.Media.Ocr.OcrEngine]::MaxImageDimension } catch { }
    $k = [Math]::Min(1.0, $max / [Math]::Max($Bitmap.Width, $Bitmap.Height))
    $img = $Bitmap
    if ($k -lt 1.0) { $img = New-Object System.Drawing.Bitmap($Bitmap, [int]($Bitmap.Width * $k), [int]($Bitmap.Height * $k)) }
    $ms = New-Object System.IO.MemoryStream
    $img.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); if ($img -ne $Bitmap) { $img.Dispose() }
    $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $writer = New-Object Windows.Storage.Streams.DataWriter($ras.GetOutputStreamAt(0))
    $writer.WriteBytes($ms.ToArray()); $ms.Dispose()
    [void](Wait-PantheonWinRt ($writer.StoreAsync()) ([uint32])); [void]$writer.DetachStream(); $ras.Seek(0)
    $decoder = Wait-PantheonWinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $soft = Wait-PantheonWinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-PantheonWinRt ($script:Ocr.Engine.RecognizeAsync($soft)) ([Windows.Media.Ocr.OcrResult])
    $soft.Dispose(); $ras.Dispose()
    if (-not $result) { return @() }
    $out = @()
    # (When Windows judges the text to be turned by some angle, it reports the boxes as they would lie on the
    # straightened picture. A menu is never turned, so each box is put back where it is: turned by that angle about
    # the middle of the picture. Seen on a real snapshot, 2026-11-22: every line placed up to 120 pixels off.)
    $ang = 0.0; try { if ($null -ne $result.TextAngle) { $ang = [double]$result.TextAngle } } catch { }
    $turn = [Math]::Abs($ang) -gt 0.05; $ca = [Math]::Cos($ang * [Math]::PI / 180.0); $sa = [Math]::Sin($ang * [Math]::PI / 180.0)
    $mx = $Bitmap.Width * $k / 2.0; $my = $Bitmap.Height * $k / 2.0
    foreach ($line in $result.Lines) {
        $x0 = 1e9; $y0 = 1e9; $x1 = -1e9; $y1 = -1e9
        foreach ($w in $line.Words) { $b = $w.BoundingRect; $x0 = [Math]::Min($x0, $b.X); $y0 = [Math]::Min($y0, $b.Y); $x1 = [Math]::Max($x1, $b.X + $b.Width); $y1 = [Math]::Max($y1, $b.Y + $b.Height) }
        if ($x1 -le $x0) { continue }
        if ($turn) {
            $cx = ($x0 + $x1) / 2.0 - $mx; $cy = ($y0 + $y1) / 2.0 - $my; $hw = ($x1 - $x0) / 2.0; $hh = ($y1 - $y0) / 2.0
            $nx = $mx + $cx * $ca - $cy * $sa * $script:OcrTurnSign; $ny = $my + $cx * $sa * $script:OcrTurnSign + $cy * $ca
            $x0 = $nx - $hw; $x1 = $nx + $hw; $y0 = $ny - $hh; $y1 = $ny + $hh
        }
        $out += [pscustomobject]@{ Text = [string]$line.Text; X = [int]($x0 / $k); Y = [int]($y0 / $k); W = [int][Math]::Max(2, ($x1 - $x0) / $k); H = [int][Math]::Max(2, ($y1 - $y0) / $k); Words = @($line.Words).Count }
    }
    return $out
}

function Read-PantheonDamageNumbers {
    # Reads a sample of damage numbers in one OCR call: the numbers (Pantheon.DamageNumber) are drawn one per line on
    # a sheet; each OCR word goes to the line at its height; a line's text becomes the number (K = thousand, M =
    # million). Numbers OCR cannot read as a number keep Value -1.
    param([System.Drawing.Bitmap]$Bitmap, $Numbers, [int]$LineHeight = 40)
    if (-not $Numbers -or -not $Numbers.Count -or -not (Initialize-PantheonOcr)) { return }
    $list = New-Object 'System.Collections.Generic.List[Pantheon.DamageNumber]'
    foreach ($n in $Numbers) { $list.Add($n) }
    $sheet = [Pantheon.Vision]::NumbersSheet($Bitmap, $list, $LineHeight)
    $ms = New-Object System.IO.MemoryStream
    $sheet.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $sheet.Dispose()
    $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $writer = New-Object Windows.Storage.Streams.DataWriter($ras.GetOutputStreamAt(0))
    $writer.WriteBytes($ms.ToArray()); $ms.Dispose()
    [void](Wait-PantheonWinRt ($writer.StoreAsync()) ([uint32])); [void]$writer.DetachStream(); $ras.Seek(0)
    $decoder = Wait-PantheonWinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $soft = Wait-PantheonWinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-PantheonWinRt ($script:Ocr.Engine.RecognizeAsync($soft)) ([Windows.Media.Ocr.OcrResult])
    $soft.Dispose(); $ras.Dispose()
    if (-not $result) { return }
    $texts = @{}
    foreach ($line in $result.Lines) { foreach ($w in $line.Words) {
        $cy = $w.BoundingRect.Y + $w.BoundingRect.Height / 2
        $k = [int][Math]::Floor(($cy - 20) / (2 * $LineHeight))
        if ($k -ge 0 -and $k -lt $list.Count) { $texts[$k] = [string](Get-PantheonValue $texts $k '') + $w.Text }
    } }
    foreach ($k in @($texts.Keys)) {
        # Two display modes (owner): abbreviated ("1.4K", "2.3M": a comma there is a decimal point) and full numbers
        # ("1,437": commas separate thousands).
        $t = ($texts[$k] -replace '[Oo]', '0') -replace '[lI|]', '1'
        if ($t -match '[KkMm]') { $t = $t -replace ',', '.' } else { $t = $t -replace ',', '' }
        $list[$k].Text = $texts[$k]
        # A reading counts only when it is a damage number (a decimal point only with K or M) and has as many characters
        # as the number has digit-shaped parts: OCR dropping a narrow 1 ("1.4K" read as "4K") would be 3 times off.
        $plain = $t.TrimEnd('.')
        $chars = ($plain -replace '\.', '').Length
        if ($plain -match '^(\d{1,7}(?:\.\d{1,2})?)([KkMm])?$' -and ($Matches[2] -or $plain -notmatch '\.') -and $chars -eq $list[$k].Glyphs) {
            $v = [double]::Parse($Matches[1], [System.Globalization.CultureInfo]::InvariantCulture)
            if ($Matches[2] -match '[Kk]') { $v *= 1000 } elseif ($Matches[2] -match '[Mm]') { $v *= 1000000 }
            $list[$k].Value = $v
        }
    }
}


# ---------- Hits, weapon and the DPS estimate (owner, 2026-11-21) ----------
# Damage numbers are sampled (a few clear ones read per look, each followed as it floats up so it counts once) and
# sorted: white a normal hit, yellow / orange / red crits of rising tier (exclamation marks for higher tiers), cyan a
# hit on shields (crits on shields are cyan too, so their tier is not known), a status icon after the number a hit
# carrying a status; two display modes, abbreviated (1.4K) and full (1,437). The weapon (bottom-right HUD) gives the
# fire rate from its falling ammo count, and the wiki weapon table its multishot and damage mix. Each hit is worked
# back to its base damage with the enemy model (health class weaknesses, armour at the read level with Heat and
# Corrosive strips, Viral on health, Magnetic on shields), so the estimate can be compared with the bar and used for
# other enemies.

$script:DamageTypes = $null
function Import-PantheonDamageTypes {
    if (-not $script:DamageTypes) { $script:DamageTypes = ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\app\data\wiki\damage-types.json')) | ConvertFrom-Json).data.Types }
    return $script:DamageTypes
}

function Get-PantheonTypeMultiplier {
    # x1.5 if the class is in the type's Positives, x0.5 if in Negatives (wiki damage-type table; same as the engine).
    param([string]$Type, [string]$Class)
    $t = (Import-PantheonDamageTypes).PSObject.Properties[$Type]
    if (-not $t) { return 1.0 }
    $pos = @(Get-PantheonValue $t.Value 'Positives' @()); $neg = @(Get-PantheonValue $t.Value 'Negatives' @())
    if ($pos -contains $Class) { return 1.5 }
    if ($neg -contains $Class) { return 0.5 }
    return 1.0
}

$script:Weapons = $null
function Find-PantheonWeapon {
    # The weapon whose name is nearest to what OCR read on the HUD (score 0-1, 0.7 or better), with its first attack.
    param([string]$Text)
    if (-not $script:Weapons) {
        $d = ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\app\data\wiki\weapon-attacks.json')) | ConvertFrom-Json).data
        $m = @{}; foreach ($pr in $d.PSObject.Properties) { $n = [string]$pr.Value.name; if (-not $m.ContainsKey($n)) { $m[$n] = $pr.Value } }
        $script:Weapons = @{ Map = $m; Names = [string[]]@($m.Keys) }
    }
    $sc = 0.0
    $name = [Pantheon.Vision]::BestName($Text, $script:Weapons.Names, [ref]$sc)
    if (-not $name -or $sc -lt 0.7) { return $null }
    $w = $script:Weapons.Map[$name]
    $a = @($w.attacks)[0]
    $mix = @{}; $tot = 0.0
    foreach ($pr in $a.damage.PSObject.Properties) { $mix[$pr.Name] = [double]$pr.Value; $tot += [double]$pr.Value }
    return @{ Name = $name; Score = [Math]::Round($sc, 2); FireRate = [double](Get-PantheonValue $a 'fireRate' 0); Multishot = [double](Get-PantheonValue $a 'multishot' 1)
        Damage = $tot; Mix = $mix; CritChance = [double](Get-PantheonValue $a 'critChance' 0); CritMultiplier = [double](Get-PantheonValue $a 'critMultiplier' 1); StatusChance = [double](Get-PantheonValue $a 'statusChance' 0) }
}

function Read-PantheonWeaponHud {
    # The bottom-right HUD: the weapon's name (a line ending in [rank]) and its ammo (magazine / reserve).
    param([System.Drawing.Bitmap]$Bitmap)
    $sc = $Bitmap.Height / 1080.0
    $r = New-Object System.Drawing.Rectangle(($Bitmap.Width - [int](600 * $sc)), ($Bitmap.Height - [int](190 * $sc)), [int](580 * $sc), [int](110 * $sc))
    $o = Read-PantheonOcrText -Bitmap $Bitmap -Rect $r -Scale 2
    # OCR reads the white parts: the magazine count first, then the weapon's name ("17 BRATON 1301": the grey reserve
    # is not read, and "[30]" comes out as digits).
    $res = @{ Name = ''; Mag = -1; Reserve = -1; Read = $o.Text }
    if ($o.Text -match '(\d{1,4})\s*/\s*(\d{1,5})') { $res.Mag = [int]$Matches[1]; $res.Reserve = [int]$Matches[2] }
    elseif ($o.Text -match '^\s*(\d{1,4})') { $res.Mag = [int]$Matches[1] }
    if ($o.Text -match '([A-Za-z][A-Za-z\-]{2,}(?:\s+[A-Za-z][A-Za-z\-]{2,}){0,2})') { $res.Name = $Matches[1].Trim() }
    return $res
}

function Get-PantheonHitFactor {
    # How much a hit on this enemy is multiplied, compared with the same hit on a neutral, unarmoured target:
    # health layer = damage-mix weighted weakness/resistance of its health class x armour factor (armour at its level,
    # less Heat and Corrosive strips; 1 - 0.9 x the square root of (armour / 2700), PantheonWeapon.armorPasses) x Viral [2 + 0.25 (stacks - 1)];
    # shield layer = weighted 'Shield' weakness x Magnetic [2 + 0.25 (stacks - 1)]; overguard: 1 (not modelled).
    param($Weapon, [string]$Faction, $Scaled, [string]$Layer, $Statuses, [double]$HeatSeconds = 0)
    $stack = { param($k) if ($Statuses -and $Statuses.Contains($k)) { [Math]::Min(10, [int]$Statuses[$k]) } else { 0 } }
    $mix = if ($Weapon) { $Weapon.Mix } else { @{} }
    $tot = 0.0; foreach ($v in $mix.Values) { $tot += $v }
    $weighted = { param($cls) if ($tot -le 0) { 1.0 } else { $sum = 0.0; foreach ($k in $mix.Keys) { $sum += $mix[$k] / $tot * (Get-PantheonTypeMultiplier -Type $k -Class $cls) }; $sum } }
    if ($Layer -eq 'overguard') { return @{ Factor = 1.0; Parts = 'overguard (not modelled)' } }
    if ($Layer -eq 'shield') {
        $m = & $stack 'Magnetic'; $mag = if ($m -gt 0) { 2 + 0.25 * ($m - 1) } else { 1 }
        $w = & $weighted 'Shield'
        return @{ Factor = $w * $mag; Parts = ('shield weakness {0:N2} x Magnetic {1:N2}' -f $w, $mag) }
    }
    $heatTable = @(0, 0.159, 0.293, 0.405, 0.5)
    $heat = if ((& $stack 'Heat') -gt 0) { $heatTable[[int][Math]::Min(4, [Math]::Floor($HeatSeconds / 0.5))] } else { 0 }
    $c = & $stack 'Corrosive'; $corr = if ($c -gt 0) { 0.2 + 0.06 * $c } else { 0 }
    $armor = if ($Scaled) { [double]$Scaled.Armor * (1 - $heat) * (1 - $corr) } else { 0 }
    $af = 1 - 0.9 * [Math]::Sqrt([Math]::Max(0.0, [Math]::Min($armor, 2700.0)) / 2700)
    $v = & $stack 'Viral'; $vir = if ($v -gt 0) { 2 + 0.25 * ($v - 1) } else { 1 }
    $w = & $weighted $Faction
    return @{ Factor = $w * $af * $vir; Parts = ('{0} weakness {1:N2} x armour {2:N2} (armour {3:N0}) x Viral {4:N2}' -f $Faction, $w, $af, $armor, $vir) }
}

function Add-PantheonHitSamples {
    # Reads and tracks damage numbers on one frame (call at most every few hundred ms). New hits go into $State.Hits
    # with their kind and base damage. Returns the new hits.
    param($State, [System.Drawing.Bitmap]$Bitmap, $Bar, [long]$Now, [string]$Name, [int]$Level, $Statuses, $Scaled, [string]$Faction)
    $sc = $Bitmap.Height / 1080.0
    $skip = if ($Bar -and $Bar.Found) { New-Object System.Drawing.Rectangle(($Bar.Left - [int](180 * $sc)), ($Bar.Y - [int](80 * $sc)), ($Bar.Right - $Bar.Left + [int](260 * $sc)), [int](130 * $sc)) } else { [System.Drawing.Rectangle]::Empty }
    $all = [Pantheon.Vision]::FindDamageNumbers($Bitmap, $skip)
    $pick = @($all | Where-Object { $_.Clear } | Sort-Object { -($_.Y1 - $_.Y0) } | Select-Object -First 10)
    if (-not $pick.Count) { return @() }
    Read-PantheonDamageNumbers -Bitmap $Bitmap -Numbers $pick
    # Digit shapes learned from the owner's answers (DPS audit) read the same numbers; the better reading is used.
    $via = @{}; $ocrOf = @{}
    foreach ($n in $pick) { $ocrOf[$n] = $n.Value; $via[$n] = $(if ($n.Value -ge 0) { 'ocr' } else { '' }) }
    if ($State.ContainsKey('NumberTemplates') -and $State.NumberTemplates -and $State.NumberTemplates.Count) {
        foreach ($n in $pick) {
            $r = Read-PantheonNumberByShapes -Bitmap $Bitmap -Number $n -Templates $State.NumberTemplates
            if ($r -and $n.Value -ge 0 -and [Math]::Abs($r.Value - $n.Value) -lt 0.5) { $via[$n] = 'ocr+shapes' }   # two readers agree: confident
            elseif ((Select-PantheonNumberReading -Ocr $n.Value -Shapes $r) -eq 'shapes') { $n.Value = $r.Value; $n.Text = $r.Text; $via[$n] = 'learned shapes' }
        }
    }
    $new = @()
    $why = @{}; $hitOf = @{}    # number -> why it was or was not counted; number -> its hit (for the DPS audit)
    foreach ($n in $pick) {
        if ($n.Value -lt 0) { $why[$n] = 'not read'; continue }
        # Abbreviated numbers never show one digit before K (4.0K, 12K): "3K" means a lost "1." - left out.
        if ($n.Text -match '^\s*\d\s*[KkMm]') { $why[$n] = 'one digit before K (a lost "1.")'; continue }
        if ($n.Colour -eq 'white' -and $Level -gt 0 -and $n.Value -eq $Level) { $why[$n] = 'the plate''s level'; continue }
        # The display mode, from what was read so far: abbreviated shows 1,000 and up with K or M, so there a plain number
        # of four or more digits is a misread (or two numbers run together); full numbers show a thousands comma.
        if (-not $State.ContainsKey('ModeAbbrev')) { $State.ModeAbbrev = 0; $State.ModeFull = 0 }
        if ($n.Text -match '[KkMm]') { $State.ModeAbbrev++ } elseif ($n.Text -match '\d,\d{3}') { $State.ModeFull++ }
        if ($n.Text -notmatch '[KkMm]' -and $n.Value -ge 1000 -and $State.ModeAbbrev -ge 3 -and $State.ModeFull -eq 0) { $why[$n] = '4+ digits with no K (abbreviated display)'; continue }
        $x = ($n.X0 + $n.X1) / 2; $y = ($n.Y0 + $n.Y1) / 2
        # The same number seen again: same value and colour, near the same x, a little higher, within 1.5 s.
        $old = $null
        foreach ($h in $State.Track) { if ($h.v -eq $n.Value -and $h.c -eq $n.Colour -and [Math]::Abs($h.x - $x) -lt 60 * $sc -and $y -le $h.y + 15 * $sc -and $Now - $h.t -lt 1500) { $old = $h; break } }
        if ($old) { $old.x = $x; $old.y = $y; $old.t = $Now; $why[$n] = 'same hit as before'; continue }
        $State.Track.Add(@{ v = $n.Value; c = $n.Colour; x = $x; y = $y; t = $Now })
        $layer = switch ($n.Colour) { 'cyan' { 'shield' } 'purple' { 'overguard' } default { 'health' } }
        $tier = switch ($n.Colour) { 'white' { 'normal' } 'yellow' { 'crit1' } 'orange' { 'crit2' } 'red' { 'crit3' } default { 'unknown' } }
        if ($n.Bangs -gt 0) { $tier = 'crit3+' + $n.Bangs }
        $heatSecs = if ($State.HeatSince -gt 0) { ($Now - $State.HeatSince) / 1000.0 } else { 0 }
        $f = Get-PantheonHitFactor -Weapon $State.Weapon -Faction $(if ($Faction) { $Faction } else { 'Grineer' }) -Scaled $Scaled -Layer $layer -Statuses $Statuses -HeatSeconds $heatSecs
        $hit = [pscustomobject][ordered]@{ t = $Now; v = $n.Value; colour = $n.Colour; layer = $layer; tier = $tier; status = [bool]$n.Icon; bangs = $n.Bangs
            base = $(if ($f.Factor -gt 0) { [Math]::Round($n.Value / $f.Factor, 1) } else { $null }); factor = [Math]::Round($f.Factor, 3); name = $Name; level = $Level; sample = $null; item = -1 }
        $State.Hits.Add($hit); $new += $hit
        $why[$n] = 'counted'; $hitOf[$n] = $hit
    }
    if ($State.ContainsKey('Dir') -and $State.Dir -and -not $State.ContainsKey('NoAudit')) {
        try { Save-PantheonNumberSample -State $State -Bitmap $Bitmap -All $all -Why $why -HitOf $hitOf -Now $Now -Name $Name -Level $Level -Via $via -OcrOf $ocrOf } catch { }
    }
    # Forget numbers that have floated away.
    for ($i = $State.Track.Count - 1; $i -ge 0; $i--) { if ($Now - $State.Track[$i].t -gt 2000) { $State.Track.RemoveAt($i) } }
    return $new
}

# ---------- DPS audit (owner, 2026-11-21) ----------
# Each look that read damage numbers keeps a small picture of where they were (numbers\<t>.png) and a line in
# numbers.jsonl: every number found, its box in the picture, colour, shapes, what OCR read and why it was or was not
# counted. The DPS audit tab shows them; the owner's answers (number-reviews.json in the trainer folder) say whether a
# box is one number, its real value, its kind and status, and give a corrected DPS and how often OCR was right.

$script:NumberAreas = @('One number', 'Same hit as before', 'Several numbers', 'Part of a number', 'Not a number', 'Not damage')   # Not damage: a number or text that is not a hit (owner, 2026-11-21)
$script:NumberKinds = @('Normal (white)', 'Crit (yellow)', 'Crit (orange)', 'Crit (red)', 'Crit (red) !', 'Crit (red) !!', 'Crit (red) !!!', 'Shields (cyan)', 'Purple')
# Text in any picture (OCR audit, owner 2026-11-22): what a box is, and what kind of text.
$script:TextAreas = @('Text', 'Damage number', 'Part of the text', 'Several pieces of text', 'Not text')
$script:TextKinds = @('Menu or label', 'Name (item, mod, enemy)', 'Number or stat', 'Description', 'Chat or player name', 'Damage number', 'Other')
# One answer list for every box in the OCR audit (owner 2026-11-22): what the box is, whichever finder made it; then a
# role for UI text, or the hit's kind for a damage number.
$script:BoxWhat = @('Damage number', 'Damage number: same hit as before', 'Damage number: several numbers', 'Damage number: part of a number', 'UI text', 'UI text: part of the text', 'UI text: several pieces', 'Icon or graphic', 'Noise (not text)', 'Not a hit (unsorted)')
$script:TextRoles = @('Label', 'Button', 'Stat value', 'Item or mod name', 'Enemy or player name', 'Rank or level', 'Currency', 'Timer or countdown', 'Description', 'Chat', 'Other')
$script:DropReasons = @('Transition or loading', 'Blurry or unreadable', 'Duplicate', 'Wrong screen', 'Other')
# The owner's own categories for any answer field (owner, 2026-11-21): custom-categories.json in the trainer folder,
# one list per field ('icons', 'numberAreas', 'numberKinds'; screens keep theirs in screen-kinds.json).
function Get-PantheonCustomCategories {
    param([string]$Root, [string]$Field)
    if (-not $Root) { return @() }
    $p = Join-Path $Root 'custom-categories.json'
    if (-not (Test-Path -LiteralPath $p)) { return @() }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { return @() }
    $pr = $j.PSObject.Properties[$Field]
    if (-not $pr) { return @() }
    return @($pr.Value | ForEach-Object { [string]$_ })
}

function Add-PantheonCustomCategory {
    # Adds a category the owner typed to a field's list. Returns $false when it was there already.
    param([string]$Root, [string]$Field, [string]$Name)
    $n = ($Name -replace '\s+', ' ').Trim()
    if (-not $n -or $n.Length -gt 60 -or $n -match '[\r\n"\\]') { throw 'A category name is 1-60 characters, one line, no quotes or backslashes.' }
    if ($Field -in 'screens', 'sampleScreen') { return (Add-PantheonScreenKind -Root $Root -Name $n) }
    $builtIn = switch ($Field) { 'icons' { @($script:StatusNames) + @('Not a status', 'Unsure') } 'numberAreas' { $script:NumberAreas } 'numberKinds' { $script:NumberKinds } 'numberStatuses' { @($script:StatusNames) + @('Unknown status') } 'textAreas' { $script:TextAreas } 'textKinds' { $script:TextKinds } 'boxWhat' { $script:BoxWhat } 'textRoles' { $script:TextRoles } 'dropReasons' { $script:DropReasons } default { throw ('Unknown field: ' + $Field) } }
    if ($builtIn -contains $n -or (Get-PantheonCustomCategories -Root $Root -Field $Field) -contains $n) { return $false }
    $p = Join-Path $Root 'custom-categories.json'
    $all = [ordered]@{ note = 'Categories the owner added to answer fields in the trainer (on top of the built-in ones).' }
    if (Test-Path -LiteralPath $p) { try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json; foreach ($pr in $j.PSObject.Properties) { if ($pr.Name -ne 'note') { $all[$pr.Name] = @($pr.Value) } } } catch { } }
    $all[$Field] = @(@($(if ($all.Contains($Field)) { $all[$Field] } else { @() })) + $n)
    [System.IO.File]::WriteAllText($p, (ConvertTo-Json $all -Depth 4), $script:Utf8)
    return $true
}

function Get-PantheonFieldChoices {
    # Every choice of an answer field: built-in, then the owner's own.
    param([string]$Root, [string]$Field)
    $b = switch ($Field) { 'icons' { @($script:StatusNames) + @('Not a status', 'Unsure') } 'numberAreas' { $script:NumberAreas } 'numberKinds' { $script:NumberKinds } 'numberStatuses' { @($script:StatusNames) + @('Unknown status') } 'textAreas' { $script:TextAreas } 'textKinds' { $script:TextKinds } 'boxWhat' { $script:BoxWhat } 'textRoles' { $script:TextRoles } 'dropReasons' { $script:DropReasons }
        'screens' { @(Get-PantheonScreenKinds -Root $Root | ForEach-Object { $_ }) + @('Unsure') } 'sampleScreen' { @(Get-PantheonScreenKinds -Root $Root | ForEach-Object { $_ }) + @('Unsure') } default { @() } }
    if ($Field -eq 'sampleScreen') { $Field = 'screens' }
    $out = New-Object System.Collections.Generic.List[string]
    foreach ($x in @($b) + @(Get-PantheonCustomCategories -Root $Root -Field $Field)) { if ($x -and -not $out.Contains([string]$x)) { $out.Add([string]$x) } }
    return , $out.ToArray()
}

function Get-PantheonChoiceGroups {
    # Folds like choices under one heading for the pick menus: a choice is under another when it starts with that
    # choice and ': ' or ' ' ('Arsenal: Upgrade (mods)' under 'Arsenal', 'Crit (red) !!' under 'Crit (red)'); the heading
    # itself stays the first choice of its group. Returns Head and Items (Head first) for each group, in list order.
    param([string[]]$Choices)
    $groups = New-Object System.Collections.Generic.List[object]; $placed = @{}
    foreach ($c in $Choices) {
        if ($placed.ContainsKey($c)) { continue }
        $kids = @($Choices | Where-Object { $_ -ne $c -and -not $placed.ContainsKey($_) -and ($_.StartsWith($c + ':') -or $_.StartsWith($c + ' ')) })
        # Sub-screens whose heading is not a choice of its own ('POM-2: other' with no 'POM-2') still fold by their group.
        $placed[$c] = $true; foreach ($k in $kids) { $placed[$k] = $true }
        $groups.Add([pscustomobject]@{ Head = $c; Items = @(@($c) + $kids) })
    }
    return , $groups.ToArray()
}

# ---------- Managing categories (owner, 2026-11-21): rename, merge, delete, relabelling every answer ----------
function Get-PantheonAnswerFile([string]$Field) {
    switch ($Field) { 'icons' { @{ File = 'reviewed-glyphs.json'; Key = 'label' } } 'screens' { @{ File = 'screen-reviews.json'; Key = 'label' } } 'numberAreas' { @{ File = 'number-reviews.json'; Key = 'area' } } 'numberKinds' { @{ File = 'number-reviews.json'; Key = 'kind' } } 'textAreas' { @{ File = 'text-reviews.json'; Key = 'area' } } 'textKinds' { @{ File = 'text-reviews.json'; Key = 'kind' } } 'textRoles' { @{ File = 'text-reviews.json'; Key = 'role' } } default { throw ('Unknown field: ' + $Field) } }
}

function Get-PantheonCategoryUse {
    # How many answers use each category of a field (screens read through their old-name aliases).
    param([string]$Root, [string]$Field)
    $af = Get-PantheonAnswerFile $Field
    $use = @{}
    $p = Join-Path $Root $af.File
    if (Test-Path -LiteralPath $p) {
        try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { $j = $null }
        if ($j) { foreach ($pr in $j.reviews.PSObject.Properties) {
            $v = [string]$pr.Value.($af.Key)
            if ($Field -eq 'screens' -and $script:ScreenAliases.ContainsKey($v)) { $v = $script:ScreenAliases[$v] }
            if ($v) { $use[$v] = 1 + [int](Get-PantheonValue $use $v 0) }
        } }
    }
    return $use
}

function Get-PantheonOwnCategories([string]$Root, [string]$Field) {
    if ($Field -eq 'screens') {
        $p = Join-Path $Root 'screen-kinds.json'
        if (Test-Path -LiteralPath $p) { try { return @(([System.IO.File]::ReadAllText($p) | ConvertFrom-Json).screens | ForEach-Object { [string]$_ }) } catch { } }
        return @()
    }
    return @(Get-PantheonCustomCategories -Root $Root -Field $Field)
}

function Set-PantheonOwnCategories([string]$Root, [string]$Field, [string[]]$List) {
    if ($Field -eq 'screens') {
        [System.IO.File]::WriteAllText((Join-Path $Root 'screen-kinds.json'), (ConvertTo-Json ([ordered]@{ note = 'Screens the owner added in the Screens tab (on top of trainer/learned/screen-kinds.json).'; screens = @($List) })), $script:Utf8); return
    }
    $p = Join-Path $Root 'custom-categories.json'
    $all = [ordered]@{ note = 'Categories the owner added to answer fields in the trainer (on top of the built-in ones).' }
    if (Test-Path -LiteralPath $p) { try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json; foreach ($pr in $j.PSObject.Properties) { if ($pr.Name -ne 'note') { $all[$pr.Name] = @($pr.Value) } } } catch { } }
    $all[$Field] = @($List)
    [System.IO.File]::WriteAllText($p, (ConvertTo-Json $all -Depth 4), $script:Utf8)
}

function Rename-PantheonCategory {
    # Renames a category, or merges it into another: every answer with From gets To. Your own From leaves the list; a
    # new To joins it. Built-in categories can be merged away (their answers move) but stay in the list. Returns how many
    # answers changed.
    param([string]$Root, [string]$Field, [string]$From, [string]$To)
    $To = ($To -replace '\s+', ' ').Trim()
    if (-not $To -or $To.Length -gt 60 -or $To -match '[\r\n"\\]') { throw 'A category name is 1-60 characters, one line, no quotes or backslashes.' }
    if ($To -eq $From) { return 0 }
    $af = Get-PantheonAnswerFile $Field
    $p = Join-Path $Root $af.File; $n = 0
    if (Test-Path -LiteralPath $p) {
        $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json
        foreach ($pr in $j.reviews.PSObject.Properties) {
            $v = [string]$pr.Value.($af.Key)
            if ($Field -eq 'screens' -and $script:ScreenAliases.ContainsKey($v)) { $v = $script:ScreenAliases[$v] }
            if ($v -eq $From) { $pr.Value.($af.Key) = $To; $n++ }
        }
        $tmp = $p + '.tmp'; [System.IO.File]::WriteAllText($tmp, (ConvertTo-Json $j -Depth 6), $script:Utf8); Move-Item -LiteralPath $tmp -Destination $p -Force
    }
    $own = @(Get-PantheonOwnCategories $Root $Field | Where-Object { $_ -ne $From })
    $all = @(Get-PantheonFieldChoices -Root $Root -Field $Field)
    if ($all -notcontains $To) { $own += $To }
    Set-PantheonOwnCategories $Root $Field $own
    return $n
}

function Remove-PantheonCategory {
    # Deletes one of your own categories that no answer uses.
    param([string]$Root, [string]$Field, [string]$Name)
    if ((Get-PantheonOwnCategories $Root $Field) -notcontains $Name) { throw ('"' + $Name + '" is built in; merge it into another category instead.') }
    $u = Get-PantheonCategoryUse -Root $Root -Field $Field
    if ($u.ContainsKey($Name)) { throw ('{0} answers use "{1}"; merge it into another category first.' -f $u[$Name], $Name) }
    Set-PantheonOwnCategories $Root $Field @(Get-PantheonOwnCategories $Root $Field | Where-Object { $_ -ne $Name })
}

function Get-PantheonNumberChoices { [pscustomobject]@{ Areas = $script:NumberAreas; Kinds = $script:NumberKinds } }

function Get-PantheonNumberKind {
    # The audit's kind for a colour and exclamation marks, and the tier / layer the estimate uses for a kind.
    param([string]$Colour = '', [int]$Bangs = 0, [string]$Kind = '')
    if ($Kind) {
        switch -Regex ($Kind) {
            '^Normal' { return @{ tier = 'normal'; layer = 'health' } }
            '^Crit \(yellow' { return @{ tier = 'crit1'; layer = 'health' } }
            '^Crit \(orange' { return @{ tier = 'crit2'; layer = 'health' } }
            '^Crit \(red\) (!+)' { return @{ tier = 'crit3+' + $Matches[1].Length; layer = 'health' } }
            '^Crit \(red' { return @{ tier = 'crit3'; layer = 'health' } }
            '^Shields' { return @{ tier = 'unknown'; layer = 'shield' } }
            '^Purple' { return @{ tier = 'unknown'; layer = 'overguard' } }
            default { return @{ tier = 'unknown'; layer = 'health' } }   # the owner's own kinds count as hits on health
        }
    }
    $k = switch ($Colour) { 'white' { 'Normal (white)' } 'yellow' { 'Crit (yellow)' } 'orange' { 'Crit (orange)' } 'red' { 'Crit (red)' } 'cyan' { 'Shields (cyan)' } default { 'Purple' } }
    if ($Bangs -gt 0 -and $Colour -ne 'cyan') { $k = 'Crit (red) ' + ('!' * [Math]::Min(3, $Bangs)) }
    return $k
}

function Save-PantheonNumberSample {
    param($State, [System.Drawing.Bitmap]$Bitmap, $All, $Why, $HitOf, [long]$Now, [string]$Name, [int]$Level, $Via = @{}, $OcrOf = @{})
    if (-not $All -or -not $All.Count) { return }
    if (-not $State.ContainsKey('NumberSamples')) { $State.NumberSamples = 0 }
    if ($State.NumberSamples -ge 2000) { return }   # about 120 KB each
    $sc = $Bitmap.Height / 1080.0; $pad = [int](30 * $sc); $maxW = [int](900 * $sc); $maxH = [int](600 * $sc)
    # The picture covers the numbers that were read (all found ones if none was), at most 900x600 at 1080p around their
    # middle; numbers outside it are left out of the sample (first recording: half the pictures were wider than
    # 1500x700, 1.6 GB in all).
    $focus = @($All | Where-Object { $_.Value -ge 0 }); if (-not $focus.Count) { $focus = @($All) }
    $x0 = [int]::MaxValue; $y0 = [int]::MaxValue; $x1 = 0; $y1 = 0
    foreach ($n in $focus) { $x0 = [Math]::Min($x0, $n.X0); $y0 = [Math]::Min($y0, $n.Y0); $x1 = [Math]::Max($x1, $n.X1); $y1 = [Math]::Max($y1, $n.Y1) }
    $x0 -= $pad; $y0 -= $pad; $x1 += $pad; $y1 += $pad
    if ($x1 - $x0 -gt $maxW -or $y1 - $y0 -gt $maxH) {
        $mx = @($focus | ForEach-Object { ($_.X0 + $_.X1) / 2 } | Sort-Object)[[int]($focus.Count / 2)]
        $my = @($focus | ForEach-Object { ($_.Y0 + $_.Y1) / 2 } | Sort-Object)[[int]($focus.Count / 2)]
        if ($x1 - $x0 -gt $maxW) { $x0 = [int]($mx - $maxW / 2); $x1 = $x0 + $maxW }
        if ($y1 - $y0 -gt $maxH) { $y0 = [int]($my - $maxH / 2); $y1 = $y0 + $maxH }
    }
    $x0 = [Math]::Max(0, $x0); $y0 = [Math]::Max(0, $y0)
    $x1 = [Math]::Min($Bitmap.Width - 1, $x1); $y1 = [Math]::Min($Bitmap.Height - 1, $y1)
    $All = @($All | Where-Object { $_.X0 -ge $x0 -and $_.Y0 -ge $y0 -and $_.X1 -le $x1 -and $_.Y1 -le $y1 })
    if (-not $All.Count) { return }
    $nd = Join-Path $State.Dir 'numbers'
    if (-not (Test-Path -LiteralPath $nd)) { [void](New-Item -ItemType Directory -Path $nd -Force) }
    $file = 'numbers\' + $Now + '.png'
    [Pantheon.Vision]::SaveCrop($Bitmap, (New-Object System.Drawing.Rectangle($x0, $y0, ($x1 - $x0 + 1), ($y1 - $y0 + 1))), (Join-Path $State.Dir $file))
    $id = $State.Name + '/' + $Now
    $items = @()
    for ($i = 0; $i -lt $All.Count; $i++) {
        $n = $All[$i]
        $w = if ($Why.ContainsKey($n)) { $Why[$n] } elseif (-not $n.Clear) { 'overlaps another number' } else { 'not sampled (up to 10 a look)' }
        if ($HitOf.ContainsKey($n)) { $HitOf[$n].sample = $id; $HitOf[$n].item = $i }
        $items += [ordered]@{ i = $i; x = $n.X0 - $x0; y = $n.Y0 - $y0; w = $n.X1 - $n.X0 + 1; h = $n.Y1 - $n.Y0 + 1; colour = $n.Colour; glyphs = $n.Glyphs
            icon = [bool]$n.Icon; bangs = $n.Bangs; clear = [bool]$n.Clear; text = $(if ($n.Text) { [string]$n.Text } else { '' }); value = $n.Value; why = $w; counted = ($w -eq 'counted')
            ocr = $(if ($OcrOf.ContainsKey($n)) { $OcrOf[$n] } else { $n.Value }); via = $(if ($Via.ContainsKey($n)) { [string]$Via[$n] } else { '' })
            ix = $(if ($n.Icon) { $n.IconBox.X - $x0 } else { 0 }); iy = $(if ($n.Icon) { $n.IconBox.Y - $y0 } else { 0 }); iw = $(if ($n.Icon) { $n.IconBox.Width } else { 0 }); ih = $(if ($n.Icon) { $n.IconBox.Height } else { 0 }) }
    }
    $line = [ordered]@{ id = $id; t = $Now; file = $file; crop = [ordered]@{ x = $x0; y = $y0; w = $x1 - $x0 + 1; h = $y1 - $y0 + 1 }; frameW = $Bitmap.Width; frameH = $Bitmap.Height
        name = $Name; level = $Level; weapon = $(if ($State.Weapon) { $State.Weapon.Name } else { '' }); items = $items }
    [System.IO.File]::AppendAllText((Join-Path $State.Dir 'numbers.jsonl'), (ConvertTo-Json $line -Depth 5 -Compress) + "`n", $script:Utf8)
    $State.NumberSamples++
}

$script:Js = $null
function ConvertFrom-PantheonJsonFast([string]$Text) {
    # JSON to dictionaries and arrays, several times faster than ConvertFrom-Json in Windows PowerShell 5.1 (for the
    # big jsonl files read when a tab opens).
    if (-not $script:Js) { Add-Type -AssemblyName System.Web.Extensions; $script:Js = New-Object System.Web.Script.Serialization.JavaScriptSerializer; $script:Js.MaxJsonLength = [int]::MaxValue }
    return , $script:Js.DeserializeObject($Text)
}
function Get-PantheonKey($Dict, [string]$Key, $Default = $null) { if ($Dict -and $Dict.ContainsKey($Key)) { return $Dict[$Key] } else { return $Default } }

function Get-PantheonBoxConfidence {
    # A damage-number box's confidence for the moving review threshold: OCR and the learned digit shapes read the same
    # value - 0.99; one reader - how often numbers were read right in the owner's answers ($ReadRight, 0-1); not read - 0.
    param($Item, [double]$ReadRight)
    if ($Item.Value -lt 0) { return 0.0 }
    if ($Item.Via -eq 'ocr+shapes') { return 0.99 }
    return $ReadRight
}

function Get-PantheonKindColour([string]$Kind) {
    # The colour of a damage number of this kind (for boxes the owner drew: their pixels are read by that colour).
    switch -Regex ($Kind) { '^Crit \(yellow' { 'yellow' } '^Crit \(orange' { 'orange' } '^Crit \(red' { 'red' } '^Shields' { 'cyan' } '^Purple' { 'purple' } default { 'white' } }
}

function Get-PantheonNumberReviews {
    param([string]$Root)
    $p = Join-Path $Root 'number-reviews.json'
    $map = @{}
    if (-not (Test-Path -LiteralPath $p)) { return $map }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { return $map }
    foreach ($pr in $j.reviews.PSObject.Properties) { $map[$pr.Name] = $pr.Value }
    return $map
}

function Save-PantheonNumberReview {
    # The owner's answers for numbers in the DPS audit. -Items: objects with Id ('<recording>/<t>#<i>'), Area, Value
    # (text; blank = could not tell), Kind and Status.
    # An item may carry Box (x, y, w, h in its sample picture) and Origin: 'owner' for a box the owner drew (id
    # '<sample>#u<n>'), 'redrawn' for a trainer's box the owner drew again. -Remove: ids to forget (boxes deleted).
    param([string]$Root, [object[]]$Items = @(), [string[]]$Remove = @())
    $map = Get-PantheonNumberReviews -Root $Root
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    foreach ($id in $Remove) { if ($map.ContainsKey($id)) { $map.Remove($id) } }
    $areasOk = $null; $kindsOk = $null
    foreach ($it in $Items) {
        if ($null -eq $areasOk) { $areasOk = Get-PantheonFieldChoices -Root $Root -Field 'numberAreas'; $kindsOk = Get-PantheonFieldChoices -Root $Root -Field 'numberKinds' }
        if ($areasOk -notcontains [string]$it.Area) { throw ('Unknown area answer: ' + $it.Area) }
        if ($it.Kind -and $kindsOk -notcontains [string]$it.Kind) { throw ('Unknown kind: ' + $it.Kind) }
        $v = ConvertTo-PantheonNumberValue ([string]$it.Value)
        $e = [ordered]@{ area = [string]$it.Area; value = $v; shown = $(if ($v -ge 0) { ([string]$it.Value -replace '\s', '').ToUpper() } else { '' }); kind = [string]$it.Kind; status = [bool]$it.Status; at = $now }
        $has = $it.PSObject.Properties
        if ($has['Source'] -and $it.Source) { $e.source = [string]$it.Source }
        if ($has['Statuses'] -and $null -ne $it.Statuses) { $e.statuses = @($it.Statuses | Where-Object { $_ } | ForEach-Object { [string]$_ }); $e.status = $e.statuses.Count -gt 0 }   # which statuses the hit carried (owner)
        if ($has['Deleted'] -and $it.Deleted) { $e.deleted = $true }   # a trainer's box the owner deleted (kept as Not damage)
        # What the box is when it is not a hit (UI text, an icon, noise), its role and what it says (owner 2026-11-22).
        if ($has['What'] -and $it.What) { $e.what = [string]$it.What }
        if ($has['Role'] -and $it.Role) { $e.role = [string]$it.Role }
        if ($has['Says'] -and $it.Says) { $e.says = (([string]$it.Says) -replace '\s+', ' ').Trim(); $e.valueType = Get-PantheonValueType $e.says }
        if ($has['Box'] -and $it.Box) {
            $b = $it.Box
            if ([int]$b.w -lt 2 -or [int]$b.h -lt 2) { throw 'A box is at least 2 x 2 pixels.' }
            $e.box = [ordered]@{ x = [int]$b.x; y = [int]$b.y; w = [int]$b.w; h = [int]$b.h }
            $e.origin = $(if ($has['Origin'] -and $it.Origin) { [string]$it.Origin } else { 'owner' })
        }
        $map[[string]$it.Id] = $e
    }
    $out = [ordered]@{ version = 1; note = 'The owner''s corrections of damage numbers the trainer read (DPS audit tab): area = whether the box is one number; value -1 = could not tell.'; reviews = $map }
    if (-not (Test-Path -LiteralPath $Root)) { [void](New-Item -ItemType Directory -Path $Root -Force) }
    $tmp = Join-Path $Root 'number-reviews.json.tmp'
    [System.IO.File]::WriteAllText($tmp, (ConvertTo-Json $out -Depth 5), $script:Utf8)
    Move-Item -LiteralPath $tmp -Destination (Join-Path $Root 'number-reviews.json') -Force
}

function ConvertTo-PantheonNumberValue([string]$Text) {
    # What the owner typed: 1437, 1,437, 1.4K, 2.3M (a comma before K/M is a decimal point). -1 when empty or not a number.
    $t = ($Text -replace '\s', '')
    if (-not $t) { return -1 }
    if ($t -match '[KkMm]$') { $t = $t -replace ',', '.' } else { $t = $t -replace ',', '' }
    if ($t -notmatch '^(\d+(?:\.\d+)?)([KkMm])?$') { return -1 }
    $v = [double]::Parse($Matches[1], [System.Globalization.CultureInfo]::InvariantCulture)
    if ($Matches[2] -match '[Kk]') { $v *= 1000 } elseif ($Matches[2] -match '[Mm]') { $v *= 1000000 }
    return $v
}

function Get-PantheonNumberSamples {
    # A recording's saved number samples (numbers.jsonl), each item with the owner's answer if any. -Only: one sample id.
    param([string]$Dir, $Reviews = $null, [string]$Only = '')
    if ($null -eq $Reviews) { $Reviews = Get-PantheonNumberReviews -Root (Split-Path $Dir -Parent) }
    $out = New-Object System.Collections.Generic.List[object]
    # Boxes the owner drew, by sample ('<sample>#u<n>').
    $drawn = @{}
    foreach ($k in @($Reviews.Keys)) { if ($k -match '^(.+)#u(\d+)$') { if (-not $drawn.ContainsKey($Matches[1])) { $drawn[$Matches[1]] = New-Object System.Collections.Generic.List[object] }; $drawn[$Matches[1]].Add(@($k, [int]$Matches[2])) } }
    $p = Join-Path $Dir 'numbers.jsonl'
    if (-not (Test-Path -LiteralPath $p)) { return $out }
    # Which screen each sample was taken on (for leaving menus out of the DPS audit).
    $timeline = @(Get-PantheonScreenTimeline -Dir $Dir)
    $dropped = Get-PantheonDroppedSamples -Root (Split-Path $Dir -Parent)
    foreach ($line in [System.IO.File]::ReadLines($p)) {
        if (-not $line) { continue }
        if ($Only -and -not $line.Contains('"id":"' + $Only + '"')) { continue }
        try { $d = ConvertFrom-PantheonJsonFast $line } catch { continue }
        # (Lookups written out: a PowerShell function call per field made this several seconds slower.)
        $j = [pscustomobject]@{ id = [string]$d['id']; t = [long]$d['t']; file = [string]$d['file']; name = $(if ($d.ContainsKey('name')) { [string]$d['name'] } else { '' }); level = $(if ($d.ContainsKey('level')) { [int]$d['level'] } else { 0 }); weapon = $(if ($d.ContainsKey('weapon')) { [string]$d['weapon'] } else { '' }) }
        $items = @(foreach ($it in @($(if ($d.ContainsKey('items')) { $d['items'] } else { @() }))) {
            $key = $j.id + '#' + $it['i']
            $val = [double]$it['value']; $newer = $it.ContainsKey('ocr')
            [pscustomobject]@{ Id = $key; I = [int]$it['i']; X = [int]$it['x']; Y = [int]$it['y']; W = [int]$it['w']; H = [int]$it['h']; Colour = [string]$it['colour']; Glyphs = [int]$it['glyphs']
                Icon = [bool]$it['icon']; Bangs = [int]$it['bangs']; Text = [string]$it['text']; Value = $val; Why = [string]$it['why']; Counted = [bool]$it['counted']; Review = $Reviews[$key]
                Ocr = $(if ($newer) { [double]$it['ocr'] } else { $val }); Via = $(if ($newer) { [string]$it['via'] } else { 'ocr' })
                IX = $(if ($newer) { [int]$it['ix'] } else { 0 }); IY = $(if ($newer) { [int]$it['iy'] } else { 0 }); IW = $(if ($newer) { [int]$it['iw'] } else { 0 }); IH = $(if ($newer) { [int]$it['ih'] } else { 0 }); Origin = 'trainer' }
        })
        foreach ($x in $items) {
            # A box the owner drew again replaces the trainer's.
            $rv = $x.Review
            if ($rv -and $rv.PSObject.Properties['box'] -and $rv.box) { $x | Add-Member -NotePropertyName Was -NotePropertyValue @($x.X, $x.Y, $x.W, $x.H); $x.X = [int]$rv.box.x; $x.Y = [int]$rv.box.y; $x.W = [int]$rv.box.w; $x.H = [int]$rv.box.h; $x.Origin = 'redrawn' }
        }
        if ($drawn.ContainsKey([string]$j.id)) {
            foreach ($pair in @($drawn[[string]$j.id] | Sort-Object { $_[1] })) {
                $rv = $Reviews[$pair[0]]
                if (-not ($rv.PSObject.Properties['box'] -and $rv.box)) { continue }
                $items += [pscustomobject]@{ Id = $pair[0]; I = 100 + $pair[1]; X = [int]$rv.box.x; Y = [int]$rv.box.y; W = [int]$rv.box.w; H = [int]$rv.box.h
                    Colour = (Get-PantheonKindColour ([string]$rv.kind)); Glyphs = 0; Icon = [bool]$rv.status; Bangs = 0; Text = ''; Value = -1.0; Why = 'added by you'; Counted = $false; Review = $rv
                    Ocr = -1.0; Via = ''; IX = 0; IY = 0; IW = 0; IH = 0; Origin = 'owner' }
            }
        }
        $ctx = if ($timeline.Count) { Get-PantheonContextAt -Timeline $timeline -T ([long]$j.t) } else { '' }
        $out.Add([pscustomobject]@{ Id = [string]$j.id; T = [long]$j.t; Image = (Join-Path $Dir $j.file); Name = [string]$j.name; Level = [int]$j.level; Weapon = [string]$j.weapon; Context = $ctx
            Frame = (Join-Path $Dir ('frames\' + $j.t + '.png')); Items = $items; Reviewed = (@($items | Where-Object { $_.Review }).Count -eq $items.Count -and $items.Count -gt 0)
            Dropped = $dropped.ContainsKey([string]$j.id); DropReason = [string]$dropped[[string]$j.id] })
    }
    return $out
}

function Get-PantheonAuditedDps {
    # A recording's DPS as the trainer worked it out, and again with the owner's answers: answered boxes count with the
    # value and kind given (only 'One number' with a value), the others as the trainer counted them. Shots a second and
    # multishot are the recording's own (numbers-info.json or session.json). Also how often OCR agreed with the owner.
    param([string]$Dir, $Samples = $null)
    if ($null -eq $Samples) { $Samples = @(Get-PantheonNumberSamples -Dir $Dir) } else { $Samples = @($Samples) }
    $info = $null
    foreach ($f in 'numbers-info.json', 'session.json') {
        $p = Join-Path $Dir $f
        if (-not (Test-Path -LiteralPath $p)) { continue }
        try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { continue }
        if ($f -eq 'session.json') { if ($j.PSObject.Properties['dpsEstimate']) { $info = $j.dpsEstimate } } else { $info = $j }
        if ($info) { break }
    }
    $rate = if ($info) { [double]$info.fireRate } else { 0 }
    $ms = if ($info -and $info.multishot) { [double]$info.multishot } else { 1 }
    $trainer = New-Object System.Collections.Generic.List[double]; $audited = New-Object System.Collections.Generic.List[double]
    $checked = 0; $agreed = 0; $missed = 0; $wrongArea = 0; $answered = 0; $all = 0; $finderMissed = 0
    foreach ($s in @($Samples | Where-Object { -not ($_.PSObject.Properties['Dropped'] -and $_.Dropped) })) { foreach ($it in $s.Items) {
        $all++
        $kindT = Get-PantheonNumberKind -Kind (Get-PantheonNumberKind -Colour $it.Colour -Bangs $it.Bangs)
        if ($it.Counted -and $kindT.layer -ne 'overguard') { $trainer.Add($it.Value) }
        $rv = $it.Review
        if (-not $rv) { if ($it.Counted -and $kindT.layer -ne 'overguard') { $audited.Add($it.Value) }; continue }
        $answered++
        if ($it.Why -eq 'added by you') { $finderMissed++ }
        if ($rv.area -in 'Several numbers', 'Part of a number', 'Not a number', 'Not damage') { $wrongArea++; continue }
        if ($rv.area -eq 'One number' -and [double]$rv.value -gt 0) {
            $kindA = Get-PantheonNumberKind -Kind $(if ($rv.kind) { [string]$rv.kind } else { Get-PantheonNumberKind -Colour $it.Colour -Bangs $it.Bangs })
            if ($kindA.layer -ne 'overguard') { $audited.Add([double]$rv.value) }
        }
        if ([double]$rv.value -gt 0) {
            if ($it.Value -ge 0) { $checked++; if ([Math]::Abs($it.Value - [double]$rv.value) -lt 0.5) { $agreed++ } }
            elseif ($it.Why -ne 'added by you' -and ($it.Text -or $it.Why -eq 'not read')) { $missed++ }
        }
    } }
    $avgT = if ($trainer.Count) { ($trainer | Measure-Object -Average).Average } else { 0 }
    $avgA = if ($audited.Count) { ($audited | Measure-Object -Average).Average } else { 0 }
    return [pscustomobject]@{ Samples = $Samples.Count; Numbers = $all; Answered = $answered; FireRate = $rate; RateFrom = $(if ($info) { [string]$info.rateFrom } else { 'none' }); Multishot = $ms
        Weapon = $(if ($info -and $info.PSObject.Properties['weapon']) { [string]$info.weapon } else { '' })
        TrainerHits = $trainer.Count; TrainerAvg = [Math]::Round($avgT); TrainerDps = [Math]::Round($avgT * $rate * $ms)
        AuditedHits = $audited.Count; AuditedAvg = [Math]::Round($avgA); AuditedDps = [Math]::Round($avgA * $rate * $ms)
        OcrChecked = $checked; OcrAgreed = $agreed; OcrMissed = $missed; WrongAreas = $wrongArea; FinderMissed = $finderMissed }
}

# ---------- Text pictures (OCR audit, owner 2026-11-22) ----------
# The OCR audit shows every picture with readable text, not only damage numbers: a scan reads the recording's whole
# frames (or, once exported, its kept reserve frames) with Windows OCR and keeps each frame whose text changed as a
# text picture (text\<t>.jpg, text.jsonl), one box per line. The owner says what each box is and what it says, and
# which screen the picture is (sample-screens.json), so the text can be matched to the kind of screen it was on.

function Get-PantheonTextFrames {
    # The whole frames a text scan reads: the recording's own, else those its export kept in the dataset's reserve.
    param([string]$Dir)
    $own = @(Get-PantheonWholeFrames -Dir $Dir | ForEach-Object { [pscustomobject]@{ File = $_.File; T = $_.T; From = 'frame' } })
    if ($own.Count) { return $own }
    $rec = Split-Path $Dir -Leaf
    $rd = Join-Path (Join-Path (Split-Path $Dir -Parent) 'dataset\reserve') $rec
    if (-not (Test-Path -LiteralPath $rd)) { return @() }
    return @(Get-ChildItem -LiteralPath $rd -Filter *.png | Sort-Object Name | ForEach-Object { $t = 0L; [void][long]::TryParse($_.BaseName, [ref]$t); [pscustomobject]@{ File = $_.FullName; T = $t; From = 'reserve' } })
}

function New-PantheonTextScan {
    # Starts a text scan of a recording (a few frames at a time with Step-PantheonTextScan). Earlier text pictures of
    # that recording are replaced; answers stay saved (by line number, so they may no longer match).
    param([string]$Dir)
    Import-PantheonVision
    foreach ($old in 'text.jsonl') { $p = Join-Path $Dir $old; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } }
    $td = Join-Path $Dir 'text'; if (Test-Path -LiteralPath $td) { Remove-Item -LiteralPath $td -Recurse -Force }
    $q = New-Object System.Collections.Generic.Queue[object]
    foreach ($f in (Get-PantheonTextFrames -Dir $Dir)) { $q.Enqueue($f) }
    return @{ Dir = $Dir; Name = (Split-Path $Dir -Leaf); Queue = $q; Total = $q.Count; Done = 0; Kept = 0; LastText = $null; Timeline = @(Get-PantheonScreenTimeline -Dir $Dir) }
}

function Step-PantheonTextScan {
    # Reads $Count frames; a frame with readable text that differs from the last kept one becomes a text picture.
    param($Scan, [int]$Count = 1)
    for ($k = 0; $k -lt $Count -and $Scan.Queue.Count -gt 0; $k++) {
        $f = $Scan.Queue.Dequeue(); $b = $null
        try {
            $b = Read-PantheonBitmapCopy -Path $f.File
            $lines = @(Read-PantheonOcrLines -Bitmap $b | Where-Object { ($_.Text -replace '[^\p{L}\p{N}]', '').Length -ge 2 })
            # The same screen again (its words, digits aside: an FPS counter or a timer changes every frame) is skipped.
            $words = New-Object 'System.Collections.Generic.HashSet[string]'
            foreach ($l in $lines) { foreach ($w in ($l.Text -split '\s+')) { $w2 = ($w -replace '[^\p{L}]', '').ToLowerInvariant(); if ($w2.Length -ge 2) { [void]$words.Add($w2) } } }
            $same = $false
            if ($Scan.LastText -and $words.Count) {
                $common = 0; foreach ($w in $words) { if ($Scan.LastText.Contains($w)) { $common++ } }
                $same = ($common / [Math]::Max(1, ($words.Count + $Scan.LastText.Count - $common))) -ge 0.7
            }
            if ($lines.Count -and $words.Count -and -not $same) {
                $Scan.LastText = $words
                $td = Join-Path $Scan.Dir 'text'; if (-not (Test-Path -LiteralPath $td)) { [void](New-Item -ItemType Directory -Path $td -Force) }
                $name = 'text\' + $f.T + '.jpg'
                Save-PantheonJpeg -Bitmap $b -Path (Join-Path $Scan.Dir $name) -Quality 88
                $i = 0
                $items = @($lines | ForEach-Object { [ordered]@{ i = $i++; x = $_.X; y = $_.Y; w = $_.W; h = $_.H; text = $_.Text } })
                $ctx = if ($Scan.Timeline.Count) { Get-PantheonContextAt -Timeline $Scan.Timeline -T $f.T } else { '' }
                $line = [ordered]@{ id = ($Scan.Name + '/x' + $f.T); t = $f.T; file = $name; from = $f.From; screen = $ctx; items = $items }
                [System.IO.File]::AppendAllText((Join-Path $Scan.Dir 'text.jsonl'), (ConvertTo-Json $line -Depth 4 -Compress) + "`n", $script:Utf8)
                $Scan.Kept++
            }
        } catch { } finally { if ($b) { $b.Dispose() } }
        $Scan.Done++
    }
    return ($Scan.Queue.Count -eq 0)
}

function Read-PantheonBitmapCopy([string]$Path) {
    $ms = New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($Path))
    $img = [System.Drawing.Image]::FromStream($ms); $b = New-Object System.Drawing.Bitmap($img); $img.Dispose(); $ms.Dispose()
    return $b
}

function Save-PantheonJpeg {
    param([System.Drawing.Bitmap]$Bitmap, [string]$Path, [int]$Quality = 88)
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
    $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)
    $Bitmap.Save($Path, $codec, $ep); $ep.Dispose()
}

function Get-PantheonTextReviews {
    param([string]$Root)
    $p = Join-Path $Root 'text-reviews.json'
    $map = @{}
    if (-not (Test-Path -LiteralPath $p)) { return $map }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { return $map }
    foreach ($pr in $j.reviews.PSObject.Properties) { $map[$pr.Name] = $pr.Value }
    return $map
}

function Save-PantheonTextReview {
    # The owner's answers for text boxes (OCR audit). -Items: Id ('<rec>/x<t>#<i>', or '#u<n>' for a box the owner
    # drew), Area (textAreas), Says (what it says; for a damage number, as shown), Kind (textKinds), and optionally
    # Box/Origin as for numbers, Deleted for a trainer's box the owner deleted. -Remove: ids to forget.
    param([string]$Root, [object[]]$Items = @(), [string[]]$Remove = @())
    $map = Get-PantheonTextReviews -Root $Root
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    foreach ($id in $Remove) { if ($map.ContainsKey($id)) { $map.Remove($id) } }
    $areasOk = Get-PantheonFieldChoices -Root $Root -Field 'textAreas'
    $kindsOk = [string[]](Get-PantheonFieldChoices -Root $Root -Field 'textKinds') + [string[]](Get-PantheonFieldChoices -Root $Root -Field 'numberKinds')
    $rolesOk = Get-PantheonFieldChoices -Root $Root -Field 'textRoles'
    foreach ($it in $Items) {
        if ($areasOk -notcontains [string]$it.Area) { throw ('Unknown text answer: ' + $it.Area) }
        if ($it.Kind -and $kindsOk -notcontains [string]$it.Kind) { throw ('Unknown text kind: ' + $it.Kind) }
        $has = $it.PSObject.Properties
        if ($has['Role'] -and $it.Role -and $rolesOk -notcontains [string]$it.Role) { throw ('Unknown text role: ' + $it.Role) }
        $says = (([string]$it.Says) -replace '\s+', ' ').Trim()
        $e = [ordered]@{ area = [string]$it.Area; says = $says; kind = [string]$it.Kind; at = $now }
        if ($it.Area -eq 'Damage number') { $e.value = ConvertTo-PantheonNumberValue $says }
        if ($has['Role'] -and $it.Role) { $e.role = [string]$it.Role }
        if ($has['What'] -and $it.What) { $e.what = [string]$it.What }
        if ($has['Source'] -and $it.Source) { $e.source = [string]$it.Source }
        if ($says) { $e.valueType = Get-PantheonValueType $says }
        if ($has['Deleted'] -and $it.Deleted) { $e.deleted = $true }
        if ($has['Box'] -and $it.Box) {
            $b = $it.Box
            if ([int]$b.w -lt 2 -or [int]$b.h -lt 2) { throw 'A box is at least 2 x 2 pixels.' }
            $e.box = [ordered]@{ x = [int]$b.x; y = [int]$b.y; w = [int]$b.w; h = [int]$b.h }
            $e.origin = $(if ($has['Origin'] -and $it.Origin) { [string]$it.Origin } else { 'owner' })
        }
        $map[[string]$it.Id] = $e
    }
    $out = [ordered]@{ version = 1; note = 'The owner''s answers for text boxes in the OCR audit: area = what the box is; says = the text as shown.'; reviews = $map }
    if (-not (Test-Path -LiteralPath $Root)) { [void](New-Item -ItemType Directory -Path $Root -Force) }
    $tmp = Join-Path $Root 'text-reviews.json.tmp'
    [System.IO.File]::WriteAllText($tmp, (ConvertTo-Json $out -Depth 5), $script:Utf8)
    Move-Item -LiteralPath $tmp -Destination (Join-Path $Root 'text-reviews.json') -Force
}

function Get-PantheonValueType([string]$Says) {
    # What kind of value a box says (worked out from the text, not asked): Integer, Decimal, Percent, Time,
    # Abbreviated (1.3K), Words, Mixed.
    $t = ($Says -replace '\s', '')
    if (-not $t) { return '' }
    if ($t -match '^[+-]?\d{1,3}(,\d{3})+$|^[+-]?\d+$') { return 'Integer' }
    if ($t -match '^[+-]?\d+[.,]\d+$') { return 'Decimal' }
    if ($t -match '^[+-]?\d+([.,]\d+)?%$') { return 'Percent' }
    if ($t -cmatch '^\d+:\d{2}(:\d{2})?$|^\d+(\.\d+)?(s|m|h|ms)$') { return 'Time' }   # case matters: 2.3M is millions
    if ($t -match '^\d+([.,]\d+)?[KkMm]$') { return 'Abbreviated' }
    if ($t -notmatch '\d') { return 'Words' }
    return 'Mixed'
}

function Get-PantheonRoleFromKind([string]$Kind) {
    # Older text answers' kinds as roles.
    switch ($Kind) { 'Menu or label' { 'Label' } 'Name (item, mod, enemy)' { 'Item or mod name' } 'Number or stat' { 'Stat value' } 'Description' { 'Description' } 'Chat or player name' { 'Chat' } default { $(if ($Kind) { 'Other' } else { '' }) } }
}

function ConvertTo-PantheonBoxAnswer {
    # A saved answer as the OCR audit shows it: What (the one answer list), Role (UI text), Kind (a hit's colour and
    # crit tier), Says. $Type: numbers (number-reviews.json) or text (text-reviews.json).
    param($Review, [string]$Type)
    $rv = $Review; $has = $rv.PSObject.Properties
    $what = if ($has['what'] -and $rv.what) { [string]$rv.what } else { '' }
    $role = if ($has['role'] -and $rv.role) { [string]$rv.role } else { '' }
    $says = if ($has['says']) { [string]$rv.says } else { '' }
    $kind = [string]$rv.kind
    if ($Type -eq 'text') {
        if (-not $what) { $what = switch ([string]$rv.area) { 'Text' { 'UI text' } 'Part of the text' { 'UI text: part of the text' } 'Several pieces of text' { 'UI text: several pieces' } 'Damage number' { 'Damage number' } default { 'Noise (not text)' } } }
        if (-not $role -and $what -like 'UI text*') { $role = Get-PantheonRoleFromKind $kind; $kind = '' }
    } else {
        if (-not $what) { $what = switch ([string]$rv.area) { 'One number' { 'Damage number' } 'Same hit as before' { 'Damage number: same hit as before' } 'Several numbers' { 'Damage number: several numbers' } 'Part of a number' { 'Damage number: part of a number' } default { 'Not a hit (unsorted)' } } }
        if ($what -like 'Damage number*' -and -not $says -and $has['value'] -and [double]$rv.value -ge 0) { $says = [string]$rv.shown }
    }
    return [pscustomobject]@{ What = $what; Role = $role; Kind = $kind; Says = $says }
}

function ConvertFrom-PantheonBoxAnswer {
    # The other way: what to save for a box answered as $What. Numbers: Area (numberAreas) and Value; text: Area
    # (textAreas). Kind is kept only for a damage number, Role only for UI text.
    param([string]$What, [string]$Type)
    $dmg = $What -like 'Damage number*'
    if ($Type -eq 'text') {
        $area = switch -Wildcard ($What) { 'UI text: part*' { 'Part of the text' } 'UI text: several*' { 'Several pieces of text' } 'UI text' { 'Text' } 'Damage number*' { 'Damage number' } default { 'Not text' } }
    } else {
        $area = switch ($What) { 'Damage number' { 'One number' } 'Damage number: same hit as before' { 'Same hit as before' } 'Damage number: several numbers' { 'Several numbers' } 'Damage number: part of a number' { 'Part of a number' } default { 'Not damage' } }
    }
    return [pscustomobject]@{ Area = $area; Damage = $dmg; Text = ($What -like 'UI text*') }
}

function Get-PantheonDroppedSamples {
    # Pictures the owner dropped from the dataset (OCR audit), with the reason, by sample id.
    param([string]$Root)
    $p = Join-Path $Root 'dropped-samples.json'
    $map = @{}
    if (-not $Root -or -not (Test-Path -LiteralPath $p)) { return $map }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { return $map }
    foreach ($pr in $j.dropped.PSObject.Properties) { $map[$pr.Name] = [string]$pr.Value.reason }
    return $map
}

function Set-PantheonDroppedSample {
    # Drops a picture (with a reason from dropReasons) or, with -Restore, takes it back.
    param([string]$Root, [string]$Id, [string]$Reason = '', [switch]$Restore)
    if (-not $Restore -and (Get-PantheonFieldChoices -Root $Root -Field 'dropReasons') -notcontains $Reason) { throw ('Unknown reason: ' + $Reason) }
    $p = Join-Path $Root 'dropped-samples.json'
    $all = [ordered]@{}
    if (Test-Path -LiteralPath $p) { try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json; foreach ($pr in $j.dropped.PSObject.Properties) { $all[$pr.Name] = $pr.Value } } catch { } }
    if ($Restore) { if ($all.Contains($Id)) { $all.Remove($Id) } } else { $all[$Id] = [ordered]@{ reason = $Reason; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() } }
    $out = [ordered]@{ version = 1; note = 'Pictures the owner dropped from the trainer''s dataset (OCR audit): left out of the lists, scores and learning.'; dropped = $all }
    [System.IO.File]::WriteAllText($p, (ConvertTo-Json $out -Depth 4), $script:Utf8)
}

function Get-PantheonBoxKeys($Item, [int]$Cell = 6) {
    # Where a box is and what was read in it, as two keys (two cell grids, so boxes a few pixels apart still meet).
    $t = ConvertTo-PantheonTextKey ([string]$Item.Text)
    $a = '{0},{1},{2},{3}|{4}' -f [Math]::Floor($Item.X / $Cell), [Math]::Floor($Item.Y / $Cell), [Math]::Floor($Item.W / $Cell), [Math]::Floor($Item.H / $Cell), $t
    $h = [int]($Cell / 2)
    $b = '{0},{1},{2},{3}|{4}' -f [Math]::Floor(($Item.X + $h) / $Cell), [Math]::Floor(($Item.Y + $h) / $Cell), [Math]::Floor(($Item.W + $h) / $Cell), [Math]::Floor(($Item.H + $h) / $Cell), $t
    return @($a, $b)
}

function Find-PantheonRepeatBoxes {
    # The same screen again (owner: answer it once): unanswered boxes in other pictures that sit where an answered
    # box sits (within a few pixels) and read the same. $Answered: items with X, Y, W, H, Text and Answer; $Samples:
    # the pictures to look in. Returns Sample, Item and Answer for each match.
    param($Answered, $Samples)
    $index = @{}
    foreach ($a in $Answered) { foreach ($k in (Get-PantheonBoxKeys $a)) { if (-not $index.ContainsKey($k)) { $index[$k] = $a.Answer } } }
    $out = @()
    foreach ($smp in $Samples) {
        foreach ($it in $smp.Items) {
            if ($it.Review -or $it.Origin -eq 'owner') { continue }
            foreach ($k in (Get-PantheonBoxKeys $it)) { if ($index.ContainsKey($k)) { $out += [pscustomobject]@{ Sample = $smp; Item = $it; Answer = $index[$k] }; break } }
        }
    }
    return $out
}

function Get-PantheonSampleScreens {
    # Which screen each OCR audit picture is (the owner's answer), by sample id.
    param([string]$Root)
    $p = Join-Path $Root 'sample-screens.json'
    $map = @{}
    if (-not (Test-Path -LiteralPath $p)) { return $map }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { return $map }
    foreach ($pr in $j.screens.PSObject.Properties) { $map[$pr.Name] = [string]$pr.Value.screen }
    return $map
}

function Save-PantheonSampleScreen {
    param([string]$Root, [string]$Id, [string]$Screen)
    if ((Get-PantheonFieldChoices -Root $Root -Field 'screens') -notcontains $Screen) { throw ('Unknown screen: ' + $Screen) }
    $p = Join-Path $Root 'sample-screens.json'
    $all = [ordered]@{}
    if (Test-Path -LiteralPath $p) { try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json; foreach ($pr in $j.screens.PSObject.Properties) { $all[$pr.Name] = $pr.Value } } catch { } }
    $all[$Id] = [ordered]@{ screen = $Screen; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    $out = [ordered]@{ version = 1; note = 'Which screen each OCR audit picture is (owner), to match the text read to the kind of screen.'; screens = $all }
    [System.IO.File]::WriteAllText($p, (ConvertTo-Json $out -Depth 4), $script:Utf8)
}

function Test-PantheonTextSame([string]$A, [string]$B) {
    # OCR right on a text box: the same letters and digits, ignoring case, spaces and punctuation.
    $n = { param($x) ($x -replace '[^\p{L}\p{N}]', '').ToLowerInvariant() }
    return ((& $n $A) -eq (& $n $B))
}

function Get-PantheonTextSamples {
    # A recording's text pictures (text.jsonl) in the shape of number samples: Items with their boxes, what OCR read
    # (Text) and the owner's answer (Review); boxes the owner drew ('#u<n>') added; Type 'text'.
    param([string]$Dir, $Reviews = $null, $Screens = $null, [string]$Only = '')
    $root = Split-Path $Dir -Parent
    if ($null -eq $Reviews) { $Reviews = Get-PantheonTextReviews -Root $root }
    if ($null -eq $Screens) { $Screens = Get-PantheonSampleScreens -Root $root }
    $dropped = Get-PantheonDroppedSamples -Root $root
    $out = New-Object System.Collections.Generic.List[object]
    $p = Join-Path $Dir 'text.jsonl'
    if (-not (Test-Path -LiteralPath $p)) { return $out }
    $drawn = @{}
    foreach ($k in @($Reviews.Keys)) { if ($k -match '^(.+/x\d+)#u(\d+)$') { if (-not $drawn.ContainsKey($Matches[1])) { $drawn[$Matches[1]] = New-Object System.Collections.Generic.List[object] }; $drawn[$Matches[1]].Add(@($k, [int]$Matches[2])) } }
    foreach ($line in [System.IO.File]::ReadLines($p)) {
        if (-not $line) { continue }
        if ($Only -and -not $line.Contains('"id":"' + $Only + '"')) { continue }
        try { $d = ConvertFrom-Json $line } catch { continue }
        $id = [string]$d.id
        $items = @(foreach ($it in @($d.items)) {
            $key = $id + '#' + $it.i; $rv = $Reviews[$key]
            $x = [pscustomobject]@{ Id = $key; I = [int]$it.i; X = [int]$it.x; Y = [int]$it.y; W = [int]$it.w; H = [int]$it.h; Text = [string]$it.text; Review = $rv; Origin = 'trainer'; Why = 'read by OCR' }
            if ($rv -and $rv.PSObject.Properties['box'] -and $rv.box) { $x | Add-Member -NotePropertyName Was -NotePropertyValue @($x.X, $x.Y, $x.W, $x.H); $x.X = [int]$rv.box.x; $x.Y = [int]$rv.box.y; $x.W = [int]$rv.box.w; $x.H = [int]$rv.box.h; $x.Origin = 'redrawn' }
            $x
        })
        if ($drawn.ContainsKey($id)) {
            foreach ($pair in @($drawn[$id] | Sort-Object { $_[1] })) {
                $rv = $Reviews[$pair[0]]
                if (-not ($rv.PSObject.Properties['box'] -and $rv.box)) { continue }
                $items += [pscustomobject]@{ Id = $pair[0]; I = 100 + $pair[1]; X = [int]$rv.box.x; Y = [int]$rv.box.y; W = [int]$rv.box.w; H = [int]$rv.box.h; Text = ''; Review = $rv; Origin = 'owner'; Why = 'added by you' }
            }
        }
        $t = [long]$d.t
        $out.Add([pscustomobject]@{ Id = $id; Type = 'text'; T = $t; Image = (Join-Path $Dir ([string]$d.file)); Context = [string]$d.screen; Screen = [string]$Screens[$id]
            Frame = (Join-Path $Dir ('frames\' + $t + '.png')); Name = ''; Level = 0; Weapon = ''; Items = $items
            Reviewed = (@($items | Where-Object { $_.Review }).Count -eq $items.Count -and $items.Count -gt 0)
            Dropped = $dropped.ContainsKey($id); DropReason = [string]$dropped[$id] })
    }
    return $out
}

function Get-PantheonOcrSamples {
    # Everything the OCR audit shows for a recording: damage-number pictures (every screen, not only combat) and text
    # pictures, in time order, each with the screen the owner said (Screen) and the trainer's guess (Context).
    param([string]$Dir)
    $root = Split-Path $Dir -Parent
    $screens = Get-PantheonSampleScreens -Root $root
    $nums = @(Get-PantheonNumberSamples -Dir $Dir -Reviews (Get-PantheonNumberReviews -Root $root))
    foreach ($n in $nums) { $n | Add-Member -NotePropertyName Type -NotePropertyValue 'numbers' -Force; $n | Add-Member -NotePropertyName Screen -NotePropertyValue ([string]$screens[$n.Id]) -Force }
    $texts = @(Get-PantheonTextSamples -Dir $Dir -Screens $screens)
    return @(@($nums) + @($texts) | Sort-Object T)
    # (Dropped pictures carry Dropped and DropReason: Get-PantheonNumberSamples and Get-PantheonTextSamples set them.)
}

function Get-PantheonSampleDoubt {
    # How sure the trainer was about an answered OCR audit picture (reverse review, owner 2026-11-22): the least sure
    # answered box. 0 = the reading disagreed with the answer; text read the same = 1; numbers: OCR and the learned
    # shapes agreeing 0.99, else how often numbers are read right ($ReadRight). Unanswered pictures: 2 (left out).
    param($Sample, [double]$ReadRight = 0.5)
    $worst = 2.0
    foreach ($it in $Sample.Items) {
        $rv = $it.Review
        if (-not $rv) { continue }
        if ($Sample.Type -eq 'text') {
            $c = if ($it.Origin -eq 'owner') { 0.0 } elseif ($rv.area -ne 'Text') { 0.0 } elseif (Test-PantheonTextSame $it.Text ([string]$rv.says)) { 1.0 } else { 0.0 }
        } else {
            $wrongArea = $rv.area -in 'Several numbers', 'Part of a number', 'Not a number', 'Not damage'
            $c = if ($it.Origin -eq 'owner') { 0.0 }
                elseif ($wrongArea) { $(if ($it.Counted) { 0.0 } else { 0.5 }) }
                elseif ($it.Value -ge 0 -and [double]$rv.value -ge 0 -and [Math]::Abs($it.Value - [double]$rv.value) -ge 0.5) { 0.0 }
                else { Get-PantheonBoxConfidence -Item $it -ReadRight $ReadRight }
        }
        if ($c -lt $worst) { $worst = $c }
    }
    return $worst
}

function Get-PantheonAnswerDoubt {
    # Reverse review for icons or screens (owner 2026-11-22): every answered item read again with what the other
    # recordings taught; Sure = 0 when that reading disagrees with the answer, else 1 - distance / the farthest match
    # (closer = surer). Returns id -> Got, Distance, Right, Sure.
    param([string]$Root, [ValidateSet('icons', 'screens')][string]$Field)
    $p = if ($Field -eq 'icons') { @(Get-PantheonIconPredictions -Root $Root) } else { @(Get-PantheonScreenPredictions -Root $Root) }
    $max = 1.0; foreach ($x in $p) { if ([double]$x.Distance -gt $max) { $max = [double]$x.Distance } }
    $map = @{}
    foreach ($x in $p) {
        $right = if ($Field -eq 'icons') { Test-PantheonIconRight $x.Want $x.Got } else { $x.Got -eq $x.Want }
        $map[[string]$x.Id] = [pscustomobject]@{ Got = $x.Got; Distance = $x.Distance; Right = $right; Sure = $(if ($right) { [Math]::Round(1 - [double]$x.Distance / ($max + 1), 3) } else { 0.0 }) }
    }
    return $map
}

function Measure-PantheonTextScore {
    # How often OCR read the text right on the owner's answers (boxes answered as Text), overall and by screen, and
    # per recording (for the benchmark). Owner-drawn boxes count as missed by the finder.
    param([string]$Root)
    $rv = Get-PantheonTextReviews -Root $Root
    $screens = Get-PantheonSampleScreens -Root $Root
    $pred = New-Object System.Collections.Generic.List[object]; $byScreen = @{}; $missed = 0; $notText = 0
    if (Test-Path -LiteralPath $Root) {
        foreach ($d in @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'text.jsonl') })) {
            foreach ($smp in @(Get-PantheonTextSamples -Dir $d.FullName -Reviews $rv -Screens $screens | Where-Object { -not $_.Dropped })) {
                foreach ($it in $smp.Items) {
                    if (-not $it.Review) { continue }
                    if ($it.Origin -eq 'owner') { $missed++; continue }
                    if ($it.Review.area -ne 'Text') { $notText++; continue }
                    $ok = Test-PantheonTextSame $it.Text ([string]$it.Review.says)
                    $pred.Add([pscustomobject]@{ Rec = $d.Name; Right = $ok; Confident = $false })
                    $sc = if ($smp.Screen) { $smp.Screen } elseif ($smp.Context) { $smp.Context + ' (guess)' } else { 'screen not given' }
                    if (-not $byScreen.ContainsKey($sc)) { $byScreen[$sc] = @(0, 0) }
                    $byScreen[$sc] = @(($byScreen[$sc][0] + 1), ($byScreen[$sc][1] + [int]$ok))
                }
            }
        }
    }
    return [pscustomobject]@{ Boxes = $pred.Count; Right = @($pred | Where-Object { $_.Right }).Count; Missed = $missed; NotText = $notText; Pred = $pred.ToArray()
        ByScreen = @($byScreen.GetEnumerator() | Sort-Object { -$_.Value[0] } | ForEach-Object { [pscustomobject]@{ Screen = $_.Key; Boxes = $_.Value[0]; Right = $_.Value[1] } }) }
}

# ---------- Suggestions that follow the answers (owner, 2026-11-22) ----------
# The pre-filled answers are worked out again from everything learned so far, not kept as they were when recorded:
# icons and screens are matched again against all answers (and, after each new answer, the items it is closer to
# change their guess), damage numbers are read again with the digit shapes learned so far, and text boxes and the
# screen of a text picture are suggested from earlier text answers.

function Update-PantheonGlyphGuesses {
    # Unanswered icons matched again with the starting set and all the owner's answers. With -Bits/-Label, only the
    # icons that one new answer is closer to than their current guess change (fast, after each answer). Guess is
    # '?' when nothing is near. Returns the icons whose guess changed.
    param([string]$Root, $Glyphs, [string]$Bits = '', [string]$Label = '', [int]$MaxDistance = 40)
    $open = @($Glyphs | Where-Object { $_ -and -not $_.Reviewed -and $_.Bits -and ([string]$_.Bits).Length -eq 256 })
    if (-not $open.Count) { return @() }
    $gl = New-Object 'System.Collections.Generic.List[Pantheon.Glyph]'
    foreach ($g in $open) { $x = New-Object Pantheon.Glyph; $x.Bits = [string]$g.Bits; $gl.Add($x) }
    if ($Bits) {
        if ($Label -eq 'Unsure') { return @() }
        $t = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[string]]'
        $l = New-Object 'System.Collections.Generic.List[string]'; $l.Add($Bits); $t[$(if ($Label -eq 'Not a status') { 'PlateMark' } else { $Label })] = $l
    } else { $t = Get-PantheonGlyphTemplates -Root $Root }
    [Pantheon.Vision]::MatchGlyphs($gl, $t, $MaxDistance)
    $changed = @()
    for ($i = 0; $i -lt $open.Count; $i++) {
        $g = $open[$i]; $new = if ($gl[$i].Label) { $gl[$i].Label } else { '?' }
        if ($Bits -and ($new -eq '?' -or $gl[$i].Distance -ge [int]$g.Distance)) { continue }
        if ($new -ne $g.Guess -or $gl[$i].Distance -ne [int]$g.Distance) {
            if (-not $g.PSObject.Properties['Recorded']) { $g | Add-Member -NotePropertyName Recorded -NotePropertyValue $g.Guess }
            $g.Guess = $new; $g.Distance = $gl[$i].Distance
            if ($new -ne $g.Recorded) { $changed += $g }
        }
    }
    return $changed
}

function Update-PantheonScreenGuesses {
    # Unlabelled screen pictures read again by the watcher with every labelled one (all recordings): the three
    # signals together (-Root, or -Words: id -> words). With -Sigs/-Labels (a new answer), only the nearest-picture
    # signal: pictures closer to those change. Returns the samples whose guess changed; GuessFrom says which signals.
    param($Samples, [string[]]$Sigs = @(), [string[]]$Labels = @(), [string]$Root = '', $Words = $null, $Model = $null)
    $open = @($Samples | Where-Object { $_ -and -not $_.Reviewed -and $_.Sig })
    if (-not $open.Count) { return @() }
    $changed = @()
    if (-not $Sigs.Count -and ($Root -or $null -ne $Words -or $Model)) {
        if ($null -eq $Words) { $Words = $(if ($Root) { Get-PantheonScreenWordMap -Root $Root -Samples $Samples } else { @{} }) }
        $model = if ($Model) { $Model } else { New-PantheonScreenModel -Samples $Samples -Words $Words }
        foreach ($x in $open) {
            $wd = if ($Words.ContainsKey([string]$x.Id)) { [string[]]$Words[[string]$x.Id] } else { [string[]]@() }
            $r = Find-PantheonScreenCombined -Sample $x -Words $wd -Model $model
            if (-not $r.Kind) { continue }
            $x | Add-Member -NotePropertyName GuessFrom -NotePropertyValue $r.From -Force
            if ($r.Kind -ne $x.Guess -or $r.Distance -ne [double]$x.Distance) { $x.Guess = $r.Kind; $x.Distance = $r.Distance; $changed += $x }
        }
        return $changed
    }
    $ex = if ($Sigs.Count) {
        $a = New-Object 'System.Collections.Generic.List[byte[]]'; $b = New-Object System.Collections.Generic.List[string]
        for ($i = 0; $i -lt $Sigs.Count; $i++) { if ($Labels[$i] -and $Labels[$i] -ne 'Unsure') { $a.Add([Convert]::FromBase64String($Sigs[$i])); $b.Add($Labels[$i]) } }
        [pscustomobject]@{ Sigs = $a; Labels = $b }
    } else { Get-PantheonScreenExamples -Samples $Samples }
    if (-not $ex.Sigs.Count) { return @() }
    foreach ($x in $open) {
        $r = [Pantheon.Vision]::NearestScreen([Convert]::FromBase64String($x.Sig), $ex.Sigs)
        if ($r[0] -lt 0) { continue }
        $kind = $ex.Labels[[int]$r[0]]; $d = [Math]::Round($r[1], 1)
        if ($Sigs.Count -and $x.Guess -and $d -ge [double]$x.Distance) { continue }
        if ($kind -ne $x.Guess -or $d -ne [double]$x.Distance) { $x.Guess = $kind; $x.Distance = $d; $changed += $x }
    }
    return $changed
}

function ConvertTo-PantheonTextKey([string]$Text, [switch]$Letters) {
    if ($Letters) { return ($Text -replace '[^\p{L}]', '').ToLowerInvariant() }
    return ($Text -replace '[^\p{L}\p{N}]', '').ToLowerInvariant()
}

function Get-PantheonTextLearned {
    # What the owner's text answers teach (OCR audit): the answer for a line OCR read before (exactly, or the same
    # letters with other digits - an FPS counter), word corrections (OCR word -> the word you typed, when it was wrong
    # more often than right), and which words appear on which screen (from pictures whose screen you gave).
    param([string]$Root)
    $rv = Get-PantheonTextReviews -Root $Root
    $screens = Get-PantheonSampleScreens -Root $Root
    $exact = @{}; $loose = @{}; $fix = @{}; $keep = @{}; $ws = @{}; $wt = @{}; $n = 0
    if (Test-Path -LiteralPath $Root) {
        foreach ($d in @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'text.jsonl') })) {
            foreach ($smp in @(Get-PantheonTextSamples -Dir $d.FullName -Reviews $rv -Screens $screens)) {
                foreach ($it in $smp.Items) {
                    if (-not $it.Review -or $it.Origin -eq 'owner' -or -not $it.Text) { continue }
                    $a = $it.Review; $n++
                    $ba = ConvertTo-PantheonBoxAnswer -Review $a -Type 'text'
                    $ans = [pscustomobject]@{ Area = [string]$a.area; What = $ba.What; Role = $ba.Role; Says = [string]$a.says; Kind = $ba.Kind; At = [long](Get-PantheonValue $a 'at' 0) }
                    foreach ($pair in @(@($exact, (ConvertTo-PantheonTextKey $it.Text)), @($loose, (ConvertTo-PantheonTextKey $it.Text -Letters)))) {
                        $map = $pair[0]; $k = $pair[1]
                        if ($k -and (-not $map.ContainsKey($k) -or $map[$k].At -le $ans.At)) { $map[$k] = $ans }
                    }
                    if ($ans.Area -eq 'Text' -and $ans.Says) {
                        $ow = @($it.Text -split '\s+' | Where-Object { $_ }); $sw = @($ans.Says -split '\s+' | Where-Object { $_ })
                        if ($ow.Count -eq $sw.Count) {
                            for ($i = 0; $i -lt $ow.Count; $i++) {
                                $o = $ow[$i].ToLowerInvariant()
                                if ($ow[$i] -ceq $sw[$i]) { $keep[$o] = 1 + [int](Get-PantheonValue $keep $o 0) }
                                else { if (-not $fix.ContainsKey($o)) { $fix[$o] = @{} }; $fix[$o][$sw[$i]] = 1 + [int](Get-PantheonValue $fix[$o] $sw[$i] 0) }
                            }
                        }
                    }
                }
                if ($smp.Screen) {
                    $seen = @{}
                    foreach ($it in $smp.Items) { foreach ($w in (([string]$(if ($it.Review -and $it.Review.says) { $it.Review.says } else { $it.Text })) -split '\s+')) { $k = ConvertTo-PantheonTextKey $w -Letters; if ($k.Length -ge 3) { $seen[$k] = $true } } }
                    foreach ($k in $seen.Keys) { if (-not $ws.ContainsKey($k)) { $ws[$k] = @{} }; $ws[$k][$smp.Screen] = 1 + [int](Get-PantheonValue $ws[$k] $smp.Screen 0); $wt[$k] = 1 + [int](Get-PantheonValue $wt $k 0) }
                }
            }
        }
    }
    $words = @{}
    foreach ($o in $fix.Keys) {
        $best = @($fix[$o].GetEnumerator() | Sort-Object Value -Descending)[0]
        if ($best.Value -gt [int](Get-PantheonValue $keep $o 0)) { $words[$o] = [string]$best.Key }
    }
    return [pscustomobject]@{ Answers = $n; Exact = $exact; Loose = $loose; Words = $words; WordScreens = $ws; WordTotal = $wt }
}

function Get-PantheonTextSuggestion {
    # The suggested answer for a text box OCR read as $Text: the answer given before for the same line; for the same
    # letters with other digits, what it was (with today's digits); else the line with learned word corrections.
    # $null when nothing was learned that applies.
    param($Learned, [string]$Text)
    if (-not $Learned -or -not $Text) { return $null }
    $e = $Learned.Exact[(ConvertTo-PantheonTextKey $Text)]
    if ($e) { return [pscustomobject]@{ What = $e.What; Role = $e.Role; Says = $e.Says; Kind = $e.Kind; From = 'you answered this line before' } }
    $fixed = (@($Text -split '\s+' | Where-Object { $_ } | ForEach-Object { $o = $_.ToLowerInvariant(); if ($Learned.Words.ContainsKey($o)) { $Learned.Words[$o] } else { $_ } }) -join ' ')
    $l = $Learned.Loose[(ConvertTo-PantheonTextKey $Text -Letters)]
    if ($l) { return [pscustomobject]@{ What = $l.What; Role = $l.Role; Says = $(if ($l.What -like 'UI text*') { $fixed } else { '' }); Kind = $l.Kind; From = 'the same words as a line you answered' } }
    if ($fixed -cne (($Text -split '\s+' | Where-Object { $_ }) -join ' ')) { return [pscustomobject]@{ What = 'UI text'; Role = ''; Says = $fixed; Kind = ''; From = 'words you corrected before' } }
    return $null
}

function Get-PantheonScreenFromText {
    # The screen a text picture most likely is, from the words on it and the screens you gave pictures with those
    # words: each word votes for its screens (a word seen on one screen only counts fully). $null when unsure.
    param($Learned, [string[]]$Lines)
    if (-not $Learned -or -not $Learned.WordScreens.Count) { return $null }
    $score = @{}; $seen = @{}
    foreach ($line in $Lines) { foreach ($w in ([string]$line -split '\s+')) {
        $k = ConvertTo-PantheonTextKey $w -Letters
        if ($k.Length -lt 3 -or $seen.ContainsKey($k) -or -not $Learned.WordScreens.ContainsKey($k)) { continue }
        $seen[$k] = $true
        foreach ($kv in $Learned.WordScreens[$k].GetEnumerator()) { $score[$kv.Key] = [double](Get-PantheonValue $score $kv.Key 0.0) + $kv.Value / [double]$Learned.WordTotal[$k] }
    } }
    $top = @($score.GetEnumerator() | Sort-Object Value -Descending)
    if (-not $top.Count -or $top[0].Value -lt 2.0) { return $null }
    if ($top.Count -gt 1 -and $top[0].Value -lt 1.5 * $top[1].Value) { return $null }
    return [pscustomobject]@{ Screen = [string]$top[0].Key; Score = [Math]::Round($top[0].Value, 1) }
}

# ---------- Readers (plan 15 section 4: find, read, check, confidence; step 2, owner 2026-11-22) ----------
# A reader finds its screen, reads it, checks what it read against the game's own tables and gives each field a
# confidence. Pantheon will run the same readers (screenshots discarded after reading). Each reader has a gold set:
# screenshots labelled for their fields (confirming the reader's reading), never learned from, that measure it.
# H1 Invigoration: three frames a week (four with Override), each one offence and one utility buff from fixed lists
# (research log R1). The reader does not depend on where things are: it finds the lines that are warframe names and
# the lines that are buffs, and gives each name the nearest buffs - so any resolution and UI scale should work.

$script:InvigorationPools = [ordered]@{
    Offence = @(
        [pscustomobject]@{ Name = 'Ability Strength +200%'; Keys = @('strength'); Not = @(); Value = '200' }
        [pscustomobject]@{ Name = 'Ability Duration +100%'; Keys = @('duration'); Not = @(); Value = '100' }
        [pscustomobject]@{ Name = 'Ability Range +100%'; Keys = @('range'); Not = @(); Value = '100' }
        [pscustomobject]@{ Name = 'Primary Critical Chance +200%'; Keys = @('primary', 'critical|crit'); Not = @(); Value = '200' }
        [pscustomobject]@{ Name = 'Primary Damage +250%'; Keys = @('primary', 'damage'); Not = @('critical|crit'); Value = '250' }
        [pscustomobject]@{ Name = 'Secondary Critical Chance +200%'; Keys = @('secondary', 'critical|crit'); Not = @(); Value = '200' }
        [pscustomobject]@{ Name = 'Secondary Damage +250%'; Keys = @('secondary', 'damage'); Not = @('critical|crit'); Value = '250' }
        [pscustomobject]@{ Name = 'Melee Critical Chance +200%'; Keys = @('melee', 'critical|crit'); Not = @(); Value = '200' }
        [pscustomobject]@{ Name = 'Melee Damage +250%'; Keys = @('melee', 'damage'); Not = @('critical|crit'); Value = '250' })
    Utility = @(
        [pscustomobject]@{ Name = 'Armor +1000'; Keys = @('armor|armour'); Not = @(); Value = '1000' }
        [pscustomobject]@{ Name = 'Energy Max +200%'; Keys = @('energy', 'max|maximum'); Not = @('regen|regeneration|rate'); Value = '200' }
        [pscustomobject]@{ Name = 'Energy Regen +2/s'; Keys = @('energy', 'regen|regeneration|rate'); Not = @(); Value = '2' }
        [pscustomobject]@{ Name = 'Health +1000'; Keys = @('health'); Not = @('regen|regeneration|rate'); Value = '1000' }
        [pscustomobject]@{ Name = 'Health Regen +25/s'; Keys = @('health|heal', 'regen|regeneration|rate'); Not = @(); Value = '25' }
        [pscustomobject]@{ Name = 'Jump Resets 5'; Keys = @('jump'); Not = @(); Value = '5' }
        [pscustomobject]@{ Name = 'Sprint Speed +75%'; Keys = @('sprint'); Not = @(); Value = '75' }
        [pscustomobject]@{ Name = 'Parkour Velocity +75%'; Keys = @('parkour'); Not = @(); Value = '75' }
        [pscustomobject]@{ Name = 'Ability Efficiency +75%'; Keys = @('efficiency'); Not = @(); Value = '75' }
        [pscustomobject]@{ Name = 'Reload Speed +75%'; Keys = @('reload'); Not = @(); Value = '75' }
        [pscustomobject]@{ Name = 'Status Immunity'; Keys = @('immunity|immune'); Not = @(); Value = '' })
}
$script:FrameNames = $null

function Get-PantheonInvigorationPools([string]$Pool) { return , @($script:InvigorationPools[$Pool] | ForEach-Object { $_.Name }) }

function Get-PantheonWarframeNames {
    # Every Warframe's name from the game export Pantheon downloaded (no Archwings or Necramechs), for checking names.
    param([string]$Root)
    if ($script:FrameNames) { return , $script:FrameNames }
    $out = New-Object System.Collections.Generic.List[string]
    $cur = Join-Path (Split-Path $Root -Parent) 'gamedata\current.json'
    if (Test-Path -LiteralPath $cur) {
        try {
            $build = [string](([System.IO.File]::ReadAllText($cur) | ConvertFrom-Json).build)
            $f = Join-Path (Split-Path $cur -Parent) ($build + '\raw\ExportWarframes.json')
            if (Test-Path -LiteralPath $f) {
                $rx = [regex]'"uniqueName":"(/Lotus/Powersuits/[^"]+)","name":"([^"]+)"'
                foreach ($mt in $rx.Matches([System.IO.File]::ReadAllText($f))) {
                    $u = $mt.Groups[1].Value; $n = $mt.Groups[2].Value
                    if ($n.StartsWith('<') -or $u -match 'Archwing|EntratiMech|Necramech|Operator|Mech/' ) { continue }
                    if (-not $out.Contains($n)) { $out.Add($n) }
                }
            }
        } catch { }
    }
    $script:FrameNames = $out.ToArray()
    return , $script:FrameNames
}

function Test-PantheonWordLike([string]$Word, [string]$Want) {
    # A word read by OCR is the wanted word: the same, or one letter off for words of 5 letters or more.
    if ($Word -eq $Want) { return $true }
    if ($Want.Length -ge 5 -and [Math]::Abs($Word.Length - $Want.Length) -le 1) { return ([Pantheon.Vision]::EditDistance($Word, $Want) -le 1) }
    return $false
}

function Find-PantheonInvigorationBuff([string]$Text) {
    # Which buff a line of text is (both pools), from its key words; its value checked against the buff's.
    # Returns Pool, Name, Confidence (1 value agrees, 0.85 no value read, 0.5 a different value), or $null.
    $words = @(($Text -split '[^\p{L}]+') | Where-Object { $_.Length -ge 3 } | ForEach-Object { $_.ToLowerInvariant() })
    if (-not $words.Count) { return $null }
    # The value after '+', as OCR writes it ("+1 ,OOO Armor": letter O for zero, a space and a comma): digits only.
    $nums = @([regex]::Matches($Text, '\d+') | ForEach-Object { $_.Value })
    $lead = [regex]::Match($Text, '\+\s*([\dOo][\dOo\s,\.]*)')
    if ($lead.Success) { $v = (($lead.Groups[1].Value -replace '[Oo]', '0') -replace '[\s,]', '') -replace '\.\d*$', ''; if ($v) { $nums = @($v) + $nums } }
    $best = $null; $bestKeys = 0
    foreach ($pool in $script:InvigorationPools.Keys) {
        foreach ($b in $script:InvigorationPools[$pool]) {
            $ok = $true
            foreach ($k in $b.Keys) { $alts = $k -split '\|'; if (-not @($words | Where-Object { $w = $_; @($alts | Where-Object { Test-PantheonWordLike $w $_ }).Count }).Count) { $ok = $false; break } }
            if (-not $ok) { continue }
            foreach ($k in $b.Not) { $alts = $k -split '\|'; if (@($words | Where-Object { $w = $_; @($alts | Where-Object { Test-PantheonWordLike $w $_ }).Count }).Count) { $ok = $false; break } }
            if (-not $ok) { continue }
            if ($b.Keys.Count -gt $bestKeys) { $bestKeys = $b.Keys.Count; $best = [pscustomobject]@{ Pool = $pool; Name = $b.Name; Want = $b.Value } }
        }
    }
    if (-not $best) { return $null }
    $conf = if (-not $nums.Count -or -not $best.Want) { 0.85 } elseif ($nums -contains $best.Want) { 1.0 } else { 0.5 }
    return [pscustomobject]@{ Pool = $best.Pool; Name = $best.Name; Confidence = $conf }
}

function Find-PantheonFrameName([string]$Text, [string[]]$Names) {
    # Which Warframe a line names (the whole line, else one or two of its words), with its confidence: 1 exact,
    # less for each letter OCR got wrong; $null when nothing is close (a quarter of the letters or more wrong).
    $clean = ($Text -replace '[^\p{L}\s&]', ' ' -replace '\s+', ' ').Trim()
    if ($clean.Length -lt 3) { return $null }
    $tries = New-Object System.Collections.Generic.List[string]; $tries.Add($clean)
    $ws = @($clean -split ' ' | Where-Object { $_.Length -ge 3 })
    for ($i = 0; $i -lt $ws.Count; $i++) { $tries.Add($ws[$i]); if ($i + 1 -lt $ws.Count) { $tries.Add($ws[$i] + ' ' + $ws[$i + 1]) } }
    $best = $null; $bs = 0.0
    foreach ($t in $tries) { foreach ($n in $Names) {
        if ([Math]::Abs($n.Length - $t.Length) -gt [Math]::Max(2, $n.Length / 4)) { continue }
        $sc = 1.0 - [Pantheon.Vision]::EditDistance($t, $n) / [double][Math]::Max($t.Length, $n.Length)
        if ($sc -gt $bs) { $bs = $sc; $best = $n }
    } }
    if (-not $best -or $bs -lt 0.75) { return $null }
    return [pscustomobject]@{ Name = $best; Confidence = [Math]::Round($bs, 3) }
}

function Read-PantheonInvigorationLines {
    # The Invigoration reader on OCR lines (X, Y, W, H, Text). The screen (owner's screenshots, 2026-11-22): the
    # week's frames are portraits without names; the selected one is named twice - in the panel on the right
    # ("INVIGORATION" / "FOR OCTAVIA") and as the title of the box in the middle ("INVIGORATION FOR OCTAVIA") - and
    # its two buffs are the lines under that title. One screenshot reads one offer; a week's screenshots together give
    # the week (Get-PantheonInvigorationWeek). Find (the title), read, check (the name against the game's Warframes,
    # the buffs against the two lists, each value against its buff), confidence (the lowest field; the two names
    # disagreeing, or a buff missing, lowers it).
    param([object[]]$Lines, [string[]]$Names)
    $Lines = @($Lines | Where-Object { $_ })
    $title = @($Lines | Where-Object { $_.Text -match '(?i)invigorat' }).Count -gt 0
    # The selected frame's name: "INVIGORATION FOR X" on one line, or "INVIGORATION" over "FOR X".
    $named = @()
    foreach ($l in $Lines) {
        if ($l.Text -match '(?i)invigorat\w*\s+for\s+(.+)$') { $named += [pscustomobject]@{ Line = $l; Text = $Matches[1]; Where = 'box' }; continue }
        if ($l.Text -match '^(?i)\W*for\s+(.+)$') {
            $over = @($Lines | Where-Object { $_.Text -match '^(?i)\W*invigorat\w*\W*$' -and [Math]::Abs($_.X - $l.X) -le 60 -and $l.Y - $_.Y -gt 0 -and $l.Y - $_.Y -le 3 * [Math]::Max(10, $_.H) })
            if ($over.Count) { $named += [pscustomobject]@{ Line = $l; Text = $Matches[1]; Where = 'panel' } }
        }
    }
    $reads = @(foreach ($n in $named) { $f = Find-PantheonFrameName $n.Text $Names; if ($f) { [pscustomobject]@{ Name = $f.Name; Confidence = $f.Confidence; Line = $n.Line; Where = $n.Where } } })
    $flags = @()
    $offers = @()
    if ($reads.Count) {
        $best = @($reads | Sort-Object Confidence -Descending)[0]
        $agree = @($reads | Where-Object { $_.Name -eq $best.Name }).Count
        $fconf = [double]$best.Confidence
        if ($agree -ge 2) { $fconf = [Math]::Min(1.0, $fconf + 0.1) }
        if (@($reads | Where-Object { $_.Name -ne $best.Name }).Count) { $fconf = [Math]::Min($fconf, 0.5); $flags += 'the two places name different frames' }
        # The buffs: the lines under the box's title (or, without it, under the panel's name).
        $anchor = @($reads | Where-Object { $_.Where -eq 'box' } | Sort-Object Confidence -Descending)[0]; if (-not $anchor) { $anchor = $best }
        $a = $anchor.Line
        $o = [ordered]@{ Frame = $best.Name; FrameConf = [Math]::Round($fconf, 3); Offence = ''; OffenceConf = 0.0; Utility = ''; UtilityConf = 0.0; Box = @($a.X, $a.Y, $a.W, $a.H) }
        foreach ($pool in 'Offence', 'Utility') {
            $cand = @(foreach ($l in $Lines) {
                if ($l -eq $a) { continue }
                $dy = $l.Y - $a.Y; $dx = [Math]::Abs($l.X - $a.X)
                if ($dy -le 0 -or $dy -gt 12 * [Math]::Max(10, $a.H) -or $dx -gt 6 * [Math]::Max(10, $a.H)) { continue }
                $b = Find-PantheonInvigorationBuff $l.Text
                if ($b -and $b.Pool -eq $pool) { [pscustomobject]@{ B = $b; D = $dy + $dx } }
            })
            # (The surest reading of a line wins, then the nearest: the box is read more than once.)
            if ($cand.Count) { $c = @($cand | Sort-Object @{ Expression = { - [double]$_.B.Confidence } }, D)[0]; $o[$pool] = $c.B.Name; $o[$pool + 'Conf'] = $c.B.Confidence }
        }
        $why = @(); if (-not $o.Offence) { $why += 'no offence buff found' }; if (-not $o.Utility) { $why += 'no utility buff found' }; if ($best.Confidence -lt 1) { $why += ('name read with {0:P0} of letters right' -f $best.Confidence) }
        $o.Confidence = [Math]::Round([Math]::Min($o.FrameConf, [Math]::Min($o.OffenceConf, $o.UtilityConf)), 3); $o.Why = ($why -join '; ')
        $offers = @([pscustomobject]$o)
    } else { $flags += 'no "Invigoration for ..." name found (select a frame so its offer shows)' }
    if (-not $title) { $flags += 'the Invigoration screen was not found' }
    $conf = if ($offers.Count) { $offers[0].Confidence } else { 0.0 }
    return [pscustomobject]@{ Reader = 'invigoration'; Found = ($title -and $offers.Count -gt 0); Title = $title; Offers = $offers; Selected = $(if ($offers.Count) { $offers[0] } else { $null }); Confidence = [Math]::Round($conf, 3); Flags = $flags }
}

function Read-PantheonOcrBox {
    # A second look at the box under a title line: the area from just above the title to eleven line heights down is
    # cut out and read at its own size and doubled. Lines come back in the whole picture's pixels (the title's own
    # line left out), each marked Second = $true.
    param([System.Drawing.Bitmap]$Bitmap, $Title)
    $lh = [Math]::Max(10, [int]$Title.H)
    $cr = New-Object System.Drawing.Rectangle(([int]$Title.X - 2 * $lh), ([int]$Title.Y - $lh), ([Math]::Max([int]$Title.W + 8 * $lh, 24 * $lh)), (11 * $lh))
    $cr.Intersect((New-Object System.Drawing.Rectangle(0, 0, $Bitmap.Width, $Bitmap.Height)))
    if ($cr.Width -lt 20 -or $cr.Height -lt 20) { return @() }
    $out = @()
    $c = $Bitmap.Clone($cr, $Bitmap.PixelFormat)
    try {
        foreach ($k in 1, 2) {
            $img = $c
            if ($k -gt 1) { $img = New-Object System.Drawing.Bitmap(($c.Width * $k), ($c.Height * $k)); $g = [System.Drawing.Graphics]::FromImage($img); $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($c, 0, 0, $img.Width, $img.Height); $g.Dispose() }
            try {
                foreach ($l in @(Read-PantheonOcrLines -Bitmap $img)) {
                    $y = [int]($cr.Y + $l.Y / $k)
                    if ([Math]::Abs($y - [int]$Title.Y) -le $lh / 2) { continue }
                    $out += [pscustomobject]@{ Text = [string]$l.Text; X = [int]($cr.X + $l.X / $k); Y = $y; W = [int]($l.W / $k); H = [int]($l.H / $k); Words = $l.Words; Second = $true }
                }
            } finally { if ($img -ne $c) { $img.Dispose() } }
        }
    } finally { $c.Dispose() }
    return $out
}

function Read-PantheonInvigoration {
    # The Invigoration reader on a screenshot: Windows OCR of the whole picture, then a second look at the offer's box
    # alone. (Owner's snapshots, 2026-11-22: on the whole picture OCR dropped the line "+250% Melee Damage" between two
    # lines it did read; the box cut out reads every line, at its own size and doubled.)
    param([System.Drawing.Bitmap]$Bitmap, [string]$Root)
    $lines = @(Read-PantheonOcrLines -Bitmap $Bitmap)
    foreach ($t in @($lines | Where-Object { $_.Text -match '(?i)invigorat\w*\s+for\s+\S' })) { $lines += @(Read-PantheonOcrBox -Bitmap $Bitmap -Title $t) }
    $r = Read-PantheonInvigorationLines -Lines $lines -Names (Get-PantheonWarframeNames -Root $Root)
    $r | Add-Member -NotePropertyName Width -NotePropertyValue $Bitmap.Width -PassThru | Add-Member -NotePropertyName Height -NotePropertyValue $Bitmap.Height -PassThru
}

function Get-PantheonReaderGoldFolder([string]$Root, [string]$Reader) {
    $d = Join-Path $Root ('readers\' + $Reader + '\gold')
    if (-not (Test-Path -LiteralPath $d)) { [void](New-Item -ItemType Directory -Path $d -Force) }
    return $d
}

function Add-PantheonReaderGold {
    # Adds a screenshot to a reader's gold set (copied; any resolution). Returns its file name, or '' when it was
    # there already (same bytes).
    param([string]$Root, [string]$Reader, [string]$Path, [string]$Source = 'file')
    $d = Get-PantheonReaderGoldFolder $Root $Reader
    $sha = [System.Security.Cryptography.SHA256]::Create(); $bytes = [System.IO.File]::ReadAllBytes($Path)
    $h = -join ($sha.ComputeHash($bytes) | Select-Object -First 8 | ForEach-Object { $_.ToString('x2') }); $sha.Dispose()
    $name = $h + [System.IO.Path]::GetExtension($Path).ToLowerInvariant()
    $dst = Join-Path $d $name
    if (Test-Path -LiteralPath $dst) { return '' }
    [System.IO.File]::WriteAllBytes($dst, $bytes)
    $lab = Get-PantheonReaderLabels -Root $Root -Reader $Reader
    $lab[$name] = [ordered]@{ source = $Source; from = [System.IO.Path]::GetFileName($Path); added = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); labelled = $false }
    Save-PantheonReaderLabels -Root $Root -Reader $Reader -Labels $lab
    return $name
}

function Get-PantheonReaderLabels {
    param([string]$Root, [string]$Reader)
    $p = Join-Path $Root ('readers\' + $Reader + '\gold\labels.json')   # (no folder made just to look)
    $map = [ordered]@{}
    if (-not (Test-Path -LiteralPath $p)) { return $map }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json; foreach ($pr in $j.shots.PSObject.Properties) { $map[$pr.Name] = $pr.Value } } catch { }
    return $map
}

function Save-PantheonReaderLabels {
    param([string]$Root, [string]$Reader, $Labels)
    $p = Join-Path (Get-PantheonReaderGoldFolder $Root $Reader) 'labels.json'
    $out = [ordered]@{ version = 1; reader = $Reader; note = 'Gold set: screenshots labelled for their fields (the owner confirmed or corrected the reading). Never learned from; measures the reader.'; shots = $Labels }
    [System.IO.File]::WriteAllText($p, (ConvertTo-Json $out -Depth 6), $script:Utf8)
}

function Set-PantheonInvigorationGold {
    # The owner's answer for a gold screenshot: its offers (Frame, Offence, Utility), checked against the lists; or
    # -NotThisScreen to leave it out.
    param([string]$Root, [string]$File, [object[]]$Offers = @(), [switch]$NotThisScreen)
    $lab = Get-PantheonReaderLabels -Root $Root -Reader 'invigoration'
    if (-not $lab.Contains($File)) { throw ('Not in the gold set: ' + $File) }
    $names = Get-PantheonWarframeNames -Root $Root
    $off = @($script:InvigorationPools.Offence | ForEach-Object { $_.Name }); $uti = @($script:InvigorationPools.Utility | ForEach-Object { $_.Name })
    foreach ($o in $Offers) {
        if ($names.Count -and $names -notcontains [string]$o.Frame) { throw ('Not a Warframe name: ' + $o.Frame) }
        if ($o.Offence -and $off -notcontains [string]$o.Offence) { throw ('Not an offence buff: ' + $o.Offence) }
        if ($o.Utility -and $uti -notcontains [string]$o.Utility) { throw ('Not a utility buff: ' + $o.Utility) }
    }
    $e = [ordered]@{}; foreach ($pr in $lab[$File].PSObject.Properties) { $e[$pr.Name] = $pr.Value }
    if ($NotThisScreen) { $e.notThisScreen = $true; $e.labelled = $true; $e.offers = @() }
    else { $e.notThisScreen = $false; $e.labelled = $true; $e.offers = @($Offers | ForEach-Object { [ordered]@{ frame = [string]$_.Frame; offence = [string]$_.Offence; utility = [string]$_.Utility } }) }
    $e.at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $lab[$File] = $e
    Save-PantheonReaderLabels -Root $Root -Reader 'invigoration' -Labels $lab
}

function Get-PantheonGoldShown($Entry) {
    # The offer a labelled screenshot shows: the row given buffs (the others name the week's other frames).
    return @(@($Entry.offers) | Where-Object { $_.offence -or $_.utility })
}

function Measure-PantheonInvigorationReader {
    # The reader on its gold set: each labelled screenshot read again and its shown offer compared field by field
    # (frame, offence, utility); a screenshot whose label gives no buffs is left out. Returns Pred (one per field:
    # Right, Confident at 0.9 or more), Shots, AllRight (screenshots with every field right), and the readings.
    param([string]$Root, $Readings = $null)
    $lab = Get-PantheonReaderLabels -Root $Root -Reader 'invigoration'
    $d = Join-Path $Root 'readers\invigoration\gold'
    $pred = New-Object System.Collections.Generic.List[object]; $shots = 0; $allRight = 0; $reads = @{}
    foreach ($k in @($lab.Keys)) {
        $e = $lab[$k]
        if (-not $e.labelled -or $e.notThisScreen) { continue }
        $shown = @(Get-PantheonGoldShown $e)
        if ($shown.Count -ne 1) { continue }
        $w = $shown[0]
        $r = if ($Readings -and $Readings.ContainsKey($k)) { $Readings[$k] } else { $b = Read-PantheonBitmapCopy -Path (Join-Path $d $k); try { Read-PantheonInvigoration -Bitmap $b -Root $Root } finally { $b.Dispose() } }
        $reads[$k] = $r; $shots++
        $got = $r.Selected; $ok = $true
        foreach ($fld in 'frame', 'offence', 'utility') {
            $right = [bool]$got -and $(switch ($fld) { 'frame' { $got.Frame -eq [string]$w.frame } 'offence' { $got.Offence -eq [string]$w.offence } 'utility' { $got.Utility -eq [string]$w.utility } })
            $c = if ($got) { switch ($fld) { 'frame' { $got.FrameConf } 'offence' { $got.OffenceConf } 'utility' { $got.UtilityConf } } } else { 0 }
            $pred.Add([pscustomobject]@{ Rec = $k; Field = $fld; Right = $right; Confident = ($c -ge 0.9) }); if (-not $right) { $ok = $false }
        }
        if ($ok) { $allRight++ }
    }
    return [pscustomobject]@{ Shots = $shots; AllRight = $allRight; Pred = $pred.ToArray(); Readings = $reads; Fields = $pred.Count; Right = @($pred | Where-Object { $_.Right }).Count }
}

function Get-PantheonShotTime($Entry, [string]$Path) {
    # When a gold screenshot was taken: a recording frame's name is its time; else the file's.
    $from = [string]$Entry.from
    if ($from -match '^(\d{13})\.') { return [long]$Matches[1] }
    if ($Path -and (Test-Path -LiteralPath $Path)) { return [DateTimeOffset]::new((Get-Item -LiteralPath $Path).LastWriteTimeUtc).ToUnixTimeMilliseconds() }
    return 0L
}

function Get-PantheonInvigorationWeek {
    # A week's offers from its screenshots: each screenshot's offer (your label when given, else the reading),
    # grouped by Invigoration week (they change on Monday 00:00 UTC; research log R1). Returns one entry per week,
    # newest first: Week (its Monday), Offers (Frame, Offence, Utility, From: 'you' or 'reader', Confidence).
    param([string]$Root, $Readings = @{})
    $lab = Get-PantheonReaderLabels -Root $Root -Reader 'invigoration'
    $d = Join-Path $Root 'readers\invigoration\gold'
    $weeks = @{}
    foreach ($k in @($lab.Keys)) {
        $e = $lab[$k]
        if ($e.PSObject.Properties['notThisScreen'] -and $e.notThisScreen) { continue }
        $t = Get-PantheonShotTime $e (Join-Path $d $k)
        if ($t -le 0) { continue }
        $wk = [long][Math]::Floor(($t / 1000 - 1391990400) / 604800)
        if (-not $weeks.ContainsKey($wk)) { $weeks[$wk] = @{} }
        $list = @()
        if ($e.PSObject.Properties['labelled'] -and $e.labelled) { $list = @(Get-PantheonGoldShown $e | ForEach-Object { [pscustomobject]@{ Frame = [string]$_.frame; Offence = [string]$_.offence; Utility = [string]$_.utility; From = 'you'; Confidence = 1.0 } }) }
        elseif ($Readings.ContainsKey($k) -and $Readings[$k].Selected) { $s0 = $Readings[$k].Selected; $list = @([pscustomobject]@{ Frame = $s0.Frame; Offence = $s0.Offence; Utility = $s0.Utility; From = 'reader'; Confidence = $s0.Confidence }) }
        foreach ($o in $list) { $have = $weeks[$wk][$o.Frame]; if (-not $have -or ($have.From -eq 'reader' -and ($o.From -eq 'you' -or $o.Confidence -gt $have.Confidence))) { $weeks[$wk][$o.Frame] = $o } }
    }
    return @($weeks.Keys | Sort-Object -Descending | ForEach-Object { [pscustomobject]@{ Week = [DateTimeOffset]::FromUnixTimeSeconds(1391990400 + $_ * 604800).UtcDateTime; Offers = @($weeks[$_].Values | Sort-Object Frame) } })
}

# ---------- H4 relic rewards and H5 rivens (plan 15; wave G, 2026-12-18) ----------
# The two readers themselves are app/js/engine/screenread.js (PantheonScreenRead), run in Windows' own JavaScript
# engine (helper/PantheonJs.cs, as the helper's watch runs the engine): the same code the engine tests check on made-up
# lines. Here: the screenshot's lines from Windows OCR, the game tables they check against (trimmed once per game build
# into <trainer>\readers\screenread2-<build>.json), the gold sets and the measurement. Screenshots only: nothing here
# touches the game. A reading keeps item names, stats and numbers; other text on the screen (players' names) is dropped.
$script:ScreenReadData = $null; $script:ScreenReadBuild = ''
$script:NoReadData = 'no game data to check names against (update the game data in Pantheon)'

function Invoke-PantheonScreenReadEngine {
    # Runs screenread.js (and riven.js) then Script, with string globals. Returns the script's last value (a string).
    param([hashtable]$Globals, [string]$Script, [int]$MaxMegabytes = 512)
    if (-not ('Pantheon.Js' -as [type])) {
        $src = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\helper\PantheonJs.cs'), $script:Utf8)
        Add-Type -TypeDefinition $src -Language CSharp
    }
    $eng = Join-Path $PSScriptRoot '..\app\js\engine'
    $scripts = @('var globalThis = this;', [System.IO.File]::ReadAllText((Join-Path $eng 'riven.js'), $script:Utf8), [System.IO.File]::ReadAllText((Join-Path $eng 'screenread.js'), $script:Utf8), $Script)
    $names = @('shim', 'riven.js', 'screenread.js', 'reader step')
    $gN = @(); $gV = @(); if ($Globals) { foreach ($k in $Globals.Keys) { $gN += [string]$k; $gV += [string]$Globals[$k] } }
    return [Pantheon.Js]::Run([string[]]$scripts, [string[]]$names, [string[]]$gN, [string[]]$gV, $MaxMegabytes)
}

function Get-PantheonScreenReadData {
    # The tables both readers check against, as JSON: relic rewards from the drop tables, riven stats from
    # ExportUpgrades, each weapon's riven type from ExportWeapons and the wiki's classes. -Json gives them directly
    # (tests). Returns '' when the game data is not there.
    param([string]$Root, [string]$Json = '')
    if ($Json) { return $Json }
    $gd = Join-Path (Split-Path $Root -Parent) 'gamedata'
    $cur = Join-Path $gd 'current.json'
    if (-not (Test-Path -LiteralPath $cur)) { return '' }
    $build = ''; try { $build = [string](([System.IO.File]::ReadAllText($cur) | ConvertFrom-Json).build) } catch { return '' }
    if (-not $build -or $build -notmatch '^[\w.\-]+$') { return '' }
    if ($script:ScreenReadData -and $script:ScreenReadBuild -eq $build) { return $script:ScreenReadData }
    $keep = Join-Path $Root ('readers\screenread2-' + $build + '.json')
    if (Test-Path -LiteralPath $keep) { $script:ScreenReadData = [System.IO.File]::ReadAllText($keep, $script:Utf8); $script:ScreenReadBuild = $build; return $script:ScreenReadData }
    $raw = Join-Path $gd ($build + '\raw')
    $need = @('Drops.json', 'ExportUpgrades.json', 'ExportWeapons.json')
    foreach ($n in $need) { if (-not (Test-Path -LiteralPath (Join-Path $raw $n))) { return '' } }
    $wiki = Join-Path $PSScriptRoot '..\app\data\wiki'
    $g = @{ DROPS = [System.IO.File]::ReadAllText((Join-Path $raw 'Drops.json'), $script:Utf8); UPS = [System.IO.File]::ReadAllText((Join-Path $raw 'ExportUpgrades.json'), $script:Utf8)
        WPS = [System.IO.File]::ReadAllText((Join-Path $raw 'ExportWeapons.json'), $script:Utf8); C1 = ''; C2 = '' }
    foreach ($c in @(@('C1', 'weapon-slots.json'), @('C2', 'weapon-extras.json'))) { $p = Join-Path $wiki $c[1]; if (Test-Path -LiteralPath $p) { $g[$c[0]] = [System.IO.File]::ReadAllText($p, $script:Utf8) } }
    $json = Invoke-PantheonScreenReadEngine -Globals $g -Script 'JSON.stringify(PantheonScreenRead.prepare(DROPS, UPS, WPS, [C1, C2]))' -MaxMegabytes 1536
    $dir = Split-Path $keep -Parent; if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    foreach ($old in @(Get-ChildItem -LiteralPath $dir -Filter 'screenread*-*.json' -File -ErrorAction SilentlyContinue)) { Remove-Item -LiteralPath $old.FullName -Force }
    [System.IO.File]::WriteAllText($keep, $json, $script:Utf8)
    $script:ScreenReadData = $json; $script:ScreenReadBuild = $build
    return $json
}

function ConvertTo-PantheonScreenLines {
    # OCR lines (Text, X, Y, W, H) as the readers take them, JSON.
    param([object[]]$Lines)
    $list = @(@($Lines) | Where-Object { $_ -and $_.Text } | ForEach-Object { [ordered]@{ x = [int]$_.X; y = [int]$_.Y; w = [int]$_.W; h = [int]$_.H; text = [string]$_.Text } })
    if (-not $list.Count) { return '[]' }
    return (ConvertTo-Json -InputObject @($list) -Depth 3 -Compress)
}

function Read-PantheonRelicRewardLines {
    # H4 on OCR lines. -Relics: the relics in this mission ("Axi A1 Relic"), from the game's log, to narrow the check.
    param([object[]]$Lines, [string]$Data, [string[]]$Relics = @())
    if (-not $Data) { return [pscustomobject]@{ Reader = 'relic'; Found = $false; Rewards = @(); Confidence = 0.0; Flags = @($script:NoReadData) } }
    $rel = ConvertTo-Json -InputObject @($Relics | ForEach-Object { [string]$_ }) -Compress; if (-not @($Relics).Count) { $rel = '[]' }
    $out = Invoke-PantheonScreenReadEngine -Globals @{ LINES = (ConvertTo-PantheonScreenLines $Lines); DATA = $Data; RELICS = $rel } -Script @'
var d = JSON.parse(DATA), rel = JSON.parse(RELICS);
JSON.stringify(PantheonScreenRead.relicRewards(JSON.parse(LINES), { names: d.names, relicRewards: rel.length ? PantheonScreenRead.rewardsOf(d.relics, rel) : null }))
'@
    $j = $out | ConvertFrom-Json
    return [pscustomobject]@{ Reader = 'relic'; Found = [bool]$j.found; Rewards = @($j.rewards | ForEach-Object { [pscustomobject]@{ Name = [string]$_.name; Confidence = [double]$_.conf; InRelics = $_.inRelics; X = [int]$_.x; Y = [int]$_.y } }); Confidence = [double]$j.confidence; Flags = @($j.flags) }
}

function Read-PantheonRivenLines {
    # H5 on OCR lines.
    param([object[]]$Lines, [string]$Data)
    if (-not $Data) { return [pscustomobject]@{ Reader = 'riven'; Found = $false; Veiled = $false; Weapon = ''; WeaponConf = 0.0; Type = ''; Word = ''; NameOk = $null; Stats = @(); Rank = $null; Ranks = @(); Rolls = @(); Mr = $null; Rerolls = $null; Confidence = 0.0; Flags = @($script:NoReadData) } }
    $out = Invoke-PantheonScreenReadEngine -Globals @{ LINES = (ConvertTo-PantheonScreenLines $Lines); DATA = $Data } -Script @'
var d = JSON.parse(DATA);
JSON.stringify(PantheonScreenRead.riven(JSON.parse(LINES), { types: d.types, weapons: d.weapons }))
'@
    $j = $out | ConvertFrom-Json
    return [pscustomobject]@{ Reader = 'riven'; Found = [bool]$j.found; Veiled = [bool]$j.veiled; Weapon = [string]$j.weapon; WeaponConf = [double]$j.weaponConf; Type = [string]$j.type; Word = [string]$j.word; NameOk = $j.nameOk
        Stats = @($j.stats | ForEach-Object { [pscustomobject]@{ Tag = [string]$_.tag; Label = [string]$_.label; Number = $_.number; Value = $_.value; Curse = [bool]$_.curse; Confidence = [double]$_.conf; Fits = [bool]$_.fits } })
        Rank = $j.rank; Ranks = @($j.ranks); Rolls = @($j.rolls); Mr = $j.mr; Rerolls = $j.rerolls; Confidence = [double]$j.confidence; Flags = @($j.flags) }
}

function Read-PantheonRelicRewards {
    # H4 on a screenshot of the relic reward screen: Windows OCR of the whole picture, then the reader. -Data: the
    # tables as JSON (tests); else the game data Pantheon downloaded.
    param([System.Drawing.Bitmap]$Bitmap, [string]$Root, [string[]]$Relics = @(), [string]$Data = '')
    $lines = @(Read-PantheonOcrLines -Bitmap $Bitmap)
    $r = Read-PantheonRelicRewardLines -Lines $lines -Data (Get-PantheonScreenReadData -Root $Root -Json $Data) -Relics $Relics
    $r | Add-Member -NotePropertyName Width -NotePropertyValue $Bitmap.Width -PassThru | Add-Member -NotePropertyName Height -NotePropertyValue $Bitmap.Height -PassThru
}

function Read-PantheonRiven {
    # H5 on a screenshot of a riven card (the Mods screen with the riven picked): Windows OCR of the whole picture, then
    # a second look at the card (from just above its first stat line, read at its own size and doubled), then the reader.
    # (Windows OCR can miss a short "MR 12" on its own, in either look: the Mastery Rank is then left empty, never guessed.)
    param([System.Drawing.Bitmap]$Bitmap, [string]$Root, [string]$Data = '')
    $data = Get-PantheonScreenReadData -Root $Root -Json $Data
    $lines = @(Read-PantheonOcrLines -Bitmap $Bitmap)
    $first = @($lines | Where-Object { $_.Text -match '^\s*[+\-x]?\s*\d[\d.,]*\s*%?\s+\p{L}' } | Sort-Object Y)[0]
    if ($first) {
        $lh = [Math]::Max(10, [int]$first.H)
        $title = [pscustomobject]@{ X = [int]$first.X; Y = [int]([Math]::Max(0, $first.Y - 4 * $lh)); W = [int]$first.W; H = $lh }
        $lines += @(Read-PantheonOcrBox -Bitmap $Bitmap -Title $title)
    }
    $r = Read-PantheonRivenLines -Lines $lines -Data $data
    $r | Add-Member -NotePropertyName Width -NotePropertyValue $Bitmap.Width -PassThru | Add-Member -NotePropertyName Height -NotePropertyValue $Bitmap.Height -PassThru
}

function Set-PantheonScreenReaderGold {
    # The owner's answer for a gold screenshot of the relic or riven reader (the screenshot added with
    # Add-PantheonReaderGold -Reader relic|riven). relic: -Answer @{ rewards = @(names left to right) }; riven:
    # -Answer @{ weapon = ''; stats = @(@{ label = ''; number = 120.5 }, ...) } (the number as on the card; x1.32 is 1.32);
    # or -NotThisScreen to leave it out.
    param([string]$Root, [ValidateSet('relic', 'riven')][string]$Reader, [string]$File, $Answer = $null, [switch]$NotThisScreen)
    $lab = Get-PantheonReaderLabels -Root $Root -Reader $Reader
    if (-not $lab.Contains($File)) { throw ('Not in the gold set: ' + $File) }
    $e = [ordered]@{}; foreach ($pr in $lab[$File].PSObject.Properties) { $e[$pr.Name] = $pr.Value }
    $e.labelled = $true; $e.notThisScreen = [bool]$NotThisScreen
    if (-not $NotThisScreen) {
        if ($Reader -eq 'relic') {
            $rw = @(@($Answer.rewards) | ForEach-Object { [string]$_ } | Where-Object { $_ })
            if ($rw.Count -lt 1 -or $rw.Count -gt 4) { throw 'A relic reward screen shows one to four rewards.' }
            $e.rewards = $rw
        } else {
            $st = @(@($Answer.stats) | ForEach-Object { [ordered]@{ label = [string]$_.label; number = [double]$_.number } })
            if (-not [string]$Answer.weapon) { throw 'Name the riven''s weapon.' }
            if ($st.Count -lt 2 -or $st.Count -gt 4) { throw 'A riven shows two to four stats.' }
            $e.weapon = [string]$Answer.weapon; $e.stats = $st
        }
    }
    $e.at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $lab[$File] = $e
    Save-PantheonReaderLabels -Root $Root -Reader $Reader -Labels $lab
}

function Measure-PantheonScreenReader {
    # A reader on its gold set, field by field (Rec, Field, Right, Confident at 0.9 or more): relic - each reward in its
    # place; riven - the weapon, then each stat (its label and its number within 0.1). -Readings: name -> reading
    # (tests, or readings already made). Returns Shots, AllRight, Pred, Fields, Right, Readings.
    param([string]$Root, [ValidateSet('relic', 'riven')][string]$Reader, $Readings = $null, [string]$Data = '')
    $lab = Get-PantheonReaderLabels -Root $Root -Reader $Reader
    $d = Join-Path $Root ('readers\' + $Reader + '\gold')
    $pred = New-Object System.Collections.Generic.List[object]; $shots = 0; $allRight = 0; $reads = @{}
    foreach ($k in @($lab.Keys)) {
        $e = $lab[$k]
        if (-not ($e.PSObject.Properties['labelled'] -and $e.labelled) -or ($e.PSObject.Properties['notThisScreen'] -and $e.notThisScreen)) { continue }
        $r = if ($Readings -and $Readings.ContainsKey($k)) { $Readings[$k] } else {
            $b = Read-PantheonBitmapCopy -Path (Join-Path $d $k)
            try { if ($Reader -eq 'relic') { Read-PantheonRelicRewards -Bitmap $b -Root $Root -Data $Data } else { Read-PantheonRiven -Bitmap $b -Root $Root -Data $Data } } finally { $b.Dispose() }
        }
        $reads[$k] = $r; $shots++; $ok = $true
        if ($Reader -eq 'relic') {
            $want = @($e.rewards); $got = @($r.Rewards)
            for ($i = 0; $i -lt $want.Count; $i++) {
                $g = if ($i -lt $got.Count) { $got[$i] } else { $null }
                $right = [bool]$g -and $g.Name -eq [string]$want[$i]
                $pred.Add([pscustomobject]@{ Rec = $k; Field = 'reward'; Right = $right; Confident = ([bool]$g -and $g.Confidence -ge 0.9) }); if (-not $right) { $ok = $false }
            }
            if ($got.Count -gt $want.Count) { $ok = $false }
        } else {
            $right = $r.Weapon -eq [string]$e.weapon
            $pred.Add([pscustomobject]@{ Rec = $k; Field = 'weapon'; Right = $right; Confident = ($r.WeaponConf -ge 0.9) }); if (-not $right) { $ok = $false }
            $want = @($e.stats); $got = @($r.Stats)
            for ($i = 0; $i -lt $want.Count; $i++) {
                $g = if ($i -lt $got.Count) { $got[$i] } else { $null }
                $right = [bool]$g -and $g.Label -eq [string]$want[$i].label -and $null -ne $g.Number -and [Math]::Abs([double]$g.Number - [double]$want[$i].number) -le 0.1
                $pred.Add([pscustomobject]@{ Rec = $k; Field = 'stat'; Right = $right; Confident = ([bool]$g -and $g.Confidence -ge 0.9) }); if (-not $right) { $ok = $false }
            }
            if ($got.Count -gt $want.Count) { $ok = $false }
        }
        if ($ok) { $allRight++ }
    }
    return [pscustomobject]@{ Shots = $shots; AllRight = $allRight; Pred = $pred.ToArray(); Readings = $reads; Fields = $pred.Count; Right = @($pred | Where-Object { $_.Right }).Count }
}

# ---------- OCR measurements (owner, 2026-11-22) ----------
# How well text is found and read on the Warframe UI, from the owner's OCR audit answers: the finder (precision -
# boxes that were real text; recall - real text it found rather than you drew; overlap of its box with yours), the
# reading (character error rate - how many characters are wrong - by role, screen and background), snapping to a
# vocabulary (game names plus your answers from other recordings) and the layout of each screen (where a field sits
# and how still it stays).

$script:GameVocab = $null
function Get-PantheonGameVocabulary {
    # Words of every name in the game export Pantheon downloaded (warframes, abilities, weapons, mods, resources,
    # nodes...), lower case. Read once (a few seconds), then kept in dataset\vocabulary-<build>.json.
    param([string]$Root)
    if ($script:GameVocab -and $script:GameVocab.Count) { return , $script:GameVocab }
    $words = New-Object 'System.Collections.Generic.HashSet[string]'
    $gd = Join-Path (Split-Path $Root -Parent) 'gamedata'
    $cur = Join-Path $gd 'current.json'
    $build = ''
    if (Test-Path -LiteralPath $cur) { try { $build = [string](([System.IO.File]::ReadAllText($cur) | ConvertFrom-Json).build) } catch { } }
    if ($build) {
        $cache = Join-Path (Get-PantheonDatasetFolder -Root $Root) ('vocabulary-' + ($build -replace '[^\w.-]', '_') + '.json')
        if (Test-Path -LiteralPath $cache) { try { foreach ($w in ([System.IO.File]::ReadAllText($cache) | ConvertFrom-Json).words) { [void]$words.Add([string]$w) } } catch { } }
        if (-not $words.Count) {
            $raw = Join-Path (Join-Path $gd $build) 'raw'
            if (Test-Path -LiteralPath $raw) {
                $rx = [regex]'"(?:name|abilityName)"\s*:\s*"([^"]+)"'
                foreach ($f in @(Get-ChildItem -LiteralPath $raw -Filter 'Export*.json')) {
                    foreach ($mt in $rx.Matches([System.IO.File]::ReadAllText($f.FullName))) {
                        foreach ($w in (($mt.Groups[1].Value -replace '<[^>]*>', ' ') -split '[^\p{L}]+')) { if ($w.Length -ge 2) { [void]$words.Add($w.ToLowerInvariant()) } }
                    }
                }
                try { [System.IO.File]::WriteAllText($cache, (ConvertTo-Json ([ordered]@{ build = $build; words = @($words) }) -Compress), $script:Utf8) } catch { }
            }
        }
    }
    $script:GameVocab = $words
    return , $words   # (an empty set would otherwise come back as nothing)
}

function Get-PantheonCharErrorRate([string]$Read, [string]$Want) {
    # Character error rate: characters to change, add or remove to get from the reading to the answer, over the
    # answer's length (spaces collapsed, case ignored). 0 = right, 1 = all wrong (can be more when much was added).
    $a = (($Read -replace '\s+', ' ').Trim()); $b = (($Want -replace '\s+', ' ').Trim())
    if (-not $b) { return $(if ($a) { 1.0 } else { 0.0 }) }
    return [Math]::Round([Pantheon.Vision]::EditDistance($a, $b) / [double]$b.Length, 4)
}

function Invoke-PantheonVocabSnap {
    # Each word OCR read that is not a known word becomes the nearest known word, when that is close (one change in
    # four letters). Numbers and short marks stay as read.
    param([string]$Text, $Vocab, $ByLength)
    $out = foreach ($w in ($Text -split ' ')) {
        $core = $w -replace '[^\p{L}]', ''
        if ($core.Length -lt 3 -or $Vocab.Contains($core.ToLowerInvariant())) { $w; continue }
        $lc = $core.ToLowerInvariant(); $best = $null; $bd = [Math]::Max(1, [int][Math]::Floor($core.Length / 4)) + 1
        for ($L = $core.Length - 1; $L -le $core.Length + 1; $L++) {
            if (-not $ByLength.ContainsKey($L)) { continue }
            foreach ($c in $ByLength[$L]) { if ($c[0] -ne $lc[0] -and $c[$c.Length - 1] -ne $lc[$lc.Length - 1]) { continue }; $d = [Pantheon.Vision]::EditDistance($lc, $c); if ($d -lt $bd) { $bd = $d; $best = $c } }
        }
        if ($best) { $rep = if ($core -ceq $core.ToUpperInvariant()) { $best.ToUpperInvariant() } elseif ($core[0] -ceq [char]::ToUpperInvariant($core[0])) { [char]::ToUpperInvariant($best[0]) + $best.Substring(1) } else { $best }; $w.Replace($core, $rep) } else { $w }
    }
    return (@($out) -join ' ')
}

function Measure-PantheonOcrQuality {
    # The OCR measurements over every answered box (pictures you dropped left out). Groups: combat damage numbers,
    # menu boxes from the number finder, text pictures.
    param([string]$Root, [switch]$NoPictures)
    $groups = @{}; $cer = New-Object System.Collections.Generic.List[object]; $layout = @{}; $ious = New-Object System.Collections.Generic.List[double]
    $g0 = { param($n) if (-not $groups.ContainsKey($n)) { $groups[$n] = [ordered]@{ Answered = 0; Real = 0; Missed = 0; Unsorted = 0 } }; $groups[$n] }
    $saysByRec = @{}
    if (-not (Test-Path -LiteralPath $Root)) { return $null }
    $dirs = @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' -and ((Test-Path -LiteralPath (Join-Path $_.FullName 'numbers.jsonl')) -or (Test-Path -LiteralPath (Join-Path $_.FullName 'text.jsonl'))) })
    foreach ($d in $dirs) {
        foreach ($smp in @(Get-PantheonOcrSamples -Dir $d.FullName | Where-Object { -not ($_.PSObject.Properties['Dropped'] -and $_.Dropped) })) {
            $answered = @($smp.Items | Where-Object { $_.Review })
            if (-not $answered.Count) { continue }
            $type = if ($smp.Type -eq 'text') { 'text' } else { 'numbers' }
            $scr = if ($smp.Screen) { [string]$smp.Screen } elseif ($smp.Context) { [string]$smp.Context } else { '' }
            $combat = ($type -eq 'numbers') -and (-not $scr -or (Test-PantheonCombatScreen $scr))
            $gname = if ($type -eq 'text') { 'Text pictures (OCR scan)' } elseif ($combat) { 'Combat: damage-number finder' } else { 'Menus: damage-number finder' }
            $grp = & $g0 $gname
            $bmp = $null
            try {
                if (-not $NoPictures -and (Test-Path -LiteralPath $smp.Image)) { $bmp = Read-PantheonBitmapCopy -Path $smp.Image }
                foreach ($it in $answered) {
                    $ba = ConvertTo-PantheonBoxAnswer -Review $it.Review -Type $type
                    $real = $ba.What -like 'Damage number*' -or $ba.What -like 'UI text*'
                    if ($it.Origin -eq 'owner') { if ($real) { $grp.Missed++ }; continue }
                    # Older Not damage answers never said whether the box was UI text or noise: not counted either way.
                    if ($ba.What -eq 'Not a hit (unsorted)') { $grp.Unsorted++; continue }
                    $grp.Answered++; if ($real) { $grp.Real++ }
                    if ($it.PSObject.Properties['Was'] -and $it.Was) {
                        $a = $it.Was; $ix = [Math]::Max(0, [Math]::Min($a[0] + $a[2], $it.X + $it.W) - [Math]::Max($a[0], $it.X)); $iy = [Math]::Max(0, [Math]::Min($a[1] + $a[3], $it.Y + $it.H) - [Math]::Max($a[1], $it.Y))
                        $inter = $ix * $iy; $union = $a[2] * $a[3] + $it.W * $it.H - $inter; if ($union -gt 0) { $ious.Add($inter / $union) }
                    } elseif ($real) { $ious.Add(1.0) }
                    # The reading: what OCR read against what the box says (only boxes whose text you gave).
                    $want = if ($ba.Says) { $ba.Says } else { '' }
                    if (-not $real -or -not $want -or $ba.What -notin 'UI text', 'Damage number', 'Damage number: same hit as before') { continue }
                    $role = if ($ba.What -like 'Damage number*') { 'Damage number' } elseif ($ba.Role) { $ba.Role } else { 'UI text (no role)' }
                    $bg = ''
                    if ($bmp) { $sd = [Pantheon.Vision]::BoxBackground($bmp, $it.X, $it.Y, $it.W, $it.H, 6); $bg = if ($sd -lt 18) { 'plain panel' } elseif ($sd -lt 40) { 'mixed' } else { 'busy scene' } }
                    $cer.Add([pscustomobject]@{ Rec = $d.Name; Group = $gname; Role = $role; Screen = $(if ($scr) { $scr } else { 'screen not known' }); Background = $bg; Read = [string]$it.Text; Want = $want; Cer = (Get-PantheonCharErrorRate ([string]$it.Text) $want); Text = ($ba.What -like 'UI text*') })
                    if ($ba.What -like 'UI text*') {
                        if (-not $saysByRec.ContainsKey($d.Name)) { $saysByRec[$d.Name] = New-Object 'System.Collections.Generic.HashSet[string]' }
                        foreach ($w in ($want -split '[^\p{L}]+')) { if ($w.Length -ge 2) { [void]$saysByRec[$d.Name].Add($w.ToLowerInvariant()) } }
                        if ($scr) {
                            $k = $scr + '|' + (ConvertTo-PantheonTextKey $want -Letters)
                            if ((ConvertTo-PantheonTextKey $want -Letters).Length -ge 3) { if (-not $layout.ContainsKey($k)) { $layout[$k] = New-Object System.Collections.Generic.List[object] }; $layout[$k].Add(@(($it.X + $it.W / 2.0), ($it.Y + $it.H / 2.0), $want)) }
                        }
                    }
                }
            } finally { if ($bmp) { $bmp.Dispose() } }
        }
    }
    # Snapping to a vocabulary: the game's names plus your answers from the other recordings (fair, as other scores).
    $game = Get-PantheonGameVocabulary -Root $Root
    $snap = [ordered]@{ Boxes = 0; Before = 0.0; After = 0.0; Fixed = 0; Broken = 0; VocabWords = $game.Count }
    foreach ($rec in @($cer | Where-Object { $_.Text } | ForEach-Object { $_.Rec } | Sort-Object -Unique)) {
        $voc = New-Object 'System.Collections.Generic.HashSet[string]' ($game)
        foreach ($kv in $saysByRec.GetEnumerator()) { if ($kv.Key -ne $rec) { foreach ($w in $kv.Value) { [void]$voc.Add($w) } } }
        $byLen = @{}; foreach ($w in $voc) { if (-not $byLen.ContainsKey($w.Length)) { $byLen[$w.Length] = New-Object System.Collections.Generic.List[string] }; $byLen[$w.Length].Add($w) }
        foreach ($c in @($cer | Where-Object { $_.Text -and $_.Rec -eq $rec })) {
            $sn = Invoke-PantheonVocabSnap -Text $c.Read -Vocab $voc -ByLength $byLen
            $after = Get-PantheonCharErrorRate $sn $c.Want
            $snap.Boxes++; $snap.Before += $c.Cer; $snap.After += $after
            if ($after -lt $c.Cer) { $snap.Fixed++ } elseif ($after -gt $c.Cer) { $snap.Broken++ }
        }
    }
    if ($snap.Boxes) { $snap.Before = [Math]::Round($snap.Before / $snap.Boxes, 4); $snap.After = [Math]::Round($snap.After / $snap.Boxes, 4) }
    $sum = { param($list, $key) @($list | Group-Object $key | Sort-Object Count -Descending | ForEach-Object { [pscustomobject]@{ Name = $_.Name; Boxes = $_.Count; Exact = @($_.Group | Where-Object { $_.Cer -eq 0 }).Count; Cer = [Math]::Round((($_.Group | Measure-Object Cer -Average).Average), 4) } }) }
    # Layout: fields seen in 3 or more pictures of a screen, and how far their middle moves (pixels, spread).
    $fields = @(foreach ($kv in $layout.GetEnumerator()) {
        $pts = $kv.Value; if ($pts.Count -lt 3) { continue }
        $mx = ($pts | ForEach-Object { $_[0] } | Measure-Object -Average).Average; $my = ($pts | ForEach-Object { $_[1] } | Measure-Object -Average).Average
        $sd = [Math]::Sqrt((($pts | ForEach-Object { [Math]::Pow($_[0] - $mx, 2) + [Math]::Pow($_[1] - $my, 2) } | Measure-Object -Sum).Sum) / $pts.Count)
        [pscustomobject]@{ Screen = ($kv.Key -split '\|')[0]; Field = $pts[0][2]; Seen = $pts.Count; X = [int]$mx; Y = [int]$my; Spread = [Math]::Round($sd, 1) }
    })
    $finder = @($groups.GetEnumerator() | Sort-Object Name | ForEach-Object { $v = $_.Value
        [pscustomobject]@{ Group = $_.Name; Answered = $v.Answered; Real = $v.Real; Missed = $v.Missed; Unsorted = $v.Unsorted
            Precision = $(if ($v.Answered) { [Math]::Round($v.Real / $v.Answered, 4) } else { $null }); Recall = $(if ($v.Real + $v.Missed) { [Math]::Round($v.Real / ($v.Real + $v.Missed), 4) } else { $null }) } })
    return [pscustomobject]@{ Finder = $finder; BoxOverlap = $(if ($ious.Count) { [Math]::Round(($ious | Measure-Object -Average).Average, 4) } else { $null }); Redrawn = @($ious | Where-Object { $_ -lt 1.0 }).Count
        Read = $cer.Count; Exact = @($cer | Where-Object { $_.Cer -eq 0 }).Count; Cer = $(if ($cer.Count) { [Math]::Round(($cer | Measure-Object Cer -Average).Average, 4) } else { $null })
        ByRole = (& $sum $cer 'Role'); ByScreen = (& $sum $cer 'Screen'); ByBackground = (& $sum @($cer | Where-Object { $_.Background }) 'Background'); ByGroup = (& $sum $cer 'Group')
        Snap = [pscustomobject]$snap; Layout = @($fields | Sort-Object Spread); Items = $cer.ToArray() }
}

function Format-PantheonOcrQuality($Q) {
    # The measurements as lines of text (OCR audit, Measure-PantheonReaders).
    if (-not $Q) { return @('No OCR audit answers yet.') }
    $pc = { param($x) if ($null -eq $x) { '-' } else { '{0:P0}' -f $x } }
    $l = New-Object System.Collections.Generic.List[string]
    $l.Add('FINDING TEXT (does the box hold real text; did it find what you had to draw):')
    foreach ($f in $Q.Finder) { $l.Add(('  {0}: {1} of {2} boxes real text (precision {3}); {4} you drew (recall {5}){6}' -f $f.Group, $f.Real, $f.Answered, (& $pc $f.Precision), $f.Missed, (& $pc $f.Recall), $(if ($f.Unsorted) { '; {0} older Not damage answers not counted (sort them: Reverse review)' -f $f.Unsorted } else { '' }))) }
    $l.Add(('  Box overlap with yours: {0} on average ({1} boxes you redrew).' -f (& $pc $Q.BoxOverlap), $Q.Redrawn))
    if (-not $Q.Read) { $l.Add('READING: no boxes with what they say yet.') }
    else {
        $l.Add(('READING (character error rate, lower is better): {0} boxes, {1} exactly right, {2} of characters wrong on average.' -f $Q.Read, $Q.Exact, (& $pc $Q.Cer)))
        foreach ($pair in @(@('By role', $Q.ByRole), @('By screen', $Q.ByScreen), @('By background', $Q.ByBackground))) {
            if (@($pair[1]).Count) { $l.Add('  ' + $pair[0] + ': ' + ((@($pair[1]) | Select-Object -First 8 | ForEach-Object { '{0} {1} ({2} right of {3})' -f $_.Name, (& $pc $_.Cer), $_.Exact, $_.Boxes }) -join '; ')) }
        }
    }
    $s = $Q.Snap
    if ($s.Boxes) { $l.Add(('SNAPPING TO KNOWN WORDS ({0:N0} game words + your answers from other recordings): character errors {1} -> {2}; {3} boxes improved, {4} made worse.' -f $s.VocabWords, (& $pc $s.Before), (& $pc $s.After), $s.Fixed, $s.Broken)) }
    else { $l.Add(('SNAPPING TO KNOWN WORDS: {0:N0} game words ready; needs UI text answers with what they say.' -f $s.VocabWords)) }
    if (@($Q.Layout).Count) { $l.Add(('LAYOUT: {0} fields seen in 3+ pictures of a screen; steadiest: {1}.' -f @($Q.Layout).Count, ((@($Q.Layout) | Select-Object -First 5 | ForEach-Object { '{0} on {1} ({2} px spread, {3} pictures)' -f $_.Field, $_.Screen, $_.Spread, $_.Seen }) -join '; '))) }
    else { $l.Add('LAYOUT: needs the same field answered on 3+ pictures of a screen.') }
    return $l.ToArray()
}

# ---------- Learning from the owner's answers, and how well the readers do (owner, 2026-11-21) ----------
# Numbers: every box the owner answered as one number, with what it says, teaches the shape of each character
# (number-glyphs.json in the trainer folder, rebuilt from the answers). Scores are fair: each recording is read only
# with what was learned from the other recordings, so a shape is never marked right for having been learned from itself.

$script:ShapeTrust = 30    # learned shapes win over a different OCR reading when every character is this close (of 256)

function Select-PantheonNumberReading {
    # Which reading to use: 'ocr' or 'shapes' (learned digit shapes).
    param([double]$Ocr, $Shapes)
    if (-not $Shapes) { return 'ocr' }
    if ($Ocr -lt 0) { return 'shapes' }
    if ([Math]::Abs($Ocr - $Shapes.Value) -lt 0.5) { return 'ocr' }
    if ($Shapes.Worst -le $script:ShapeTrust) { return 'shapes' }
    return 'ocr'
}

function Read-PantheonNumberByShapes {
    # Reads one damage number with learned character shapes; $null if a character is not close to any.
    param([System.Drawing.Bitmap]$Bitmap, $Number, $Templates, [int]$MaxDistance = 60)
    if (-not $Templates -or -not $Templates.Count) { return $null }
    $shapes = [Pantheon.Vision]::NumberShapes($Bitmap, $Number)
    $real = New-Object 'System.Collections.Generic.List[Pantheon.Glyph]'
    foreach ($g in $shapes) { if ($g.Label -ne '.') { $real.Add($g) } }
    if (-not $real.Count -or $real.Count -gt 7) { return $null }
    [Pantheon.Vision]::MatchGlyphs($real, $Templates, $MaxDistance)
    foreach ($g in $real) { if (-not $g.Label) { return $null } }
    $text = -join @($shapes | ForEach-Object { $_.Label })
    $plain = if ($text -match '[KM]') { $text } else { $text -replace '\.', '' }
    if ($text -notmatch '[KM]') { $text = $text -replace '\.', ',' }   # full display: the small marks are thousands commas
    if ($plain -notmatch '^\d') { return $null }
    $v = ConvertTo-PantheonNumberValue $plain
    if ($v -lt 0) { return $null }
    $worst = 0; foreach ($g in $real) { if ($g.Distance -gt $worst) { $worst = $g.Distance } }
    return [pscustomobject]@{ Text = $text; Value = $v; Worst = $worst }
}

function ConvertTo-PantheonDamageNumber($Item) {
    # An audit item (box in its sample picture) as a Pantheon.DamageNumber.
    $n = New-Object Pantheon.DamageNumber
    $n.X0 = $Item.X; $n.Y0 = $Item.Y; $n.X1 = $Item.X + $Item.W - 1; $n.Y1 = $Item.Y + $Item.H - 1
    $n.Colour = $Item.Colour; $n.Bangs = $Item.Bangs; $n.Icon = $Item.Icon; $n.Glyphs = $Item.Glyphs
    if ($Item.Icon -and $Item.IW -gt 0) { $n.IconBox = New-Object System.Drawing.Rectangle($Item.IX, $Item.IY, $Item.IW, $Item.IH) }
    return $n
}

function Get-PantheonSampleGlyphs {
    # The character shapes the owner's answers teach in one sample picture: boxes answered as one number whose
    # characters (digits, K, M) line up one to one with the shapes found.
    param($Sample, [string]$Recording)
    $out = @()
    $todo = @($Sample.Items | Where-Object { $_.Review -and $_.Review.area -eq 'One number' -and $_.Review.PSObject.Properties['shown'] -and $_.Review.shown })
    if (-not $todo.Count -or -not (Test-Path -LiteralPath $Sample.Image)) { return $out }
    $ms = New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($Sample.Image))
    $img = [System.Drawing.Image]::FromStream($ms); $b = New-Object System.Drawing.Bitmap($img); $img.Dispose(); $ms.Dispose()
    try {
        foreach ($it in $todo) {
            $chars = ([string]$it.Review.shown).ToUpper() -replace '[^0-9KM]', ''
            $real = @([Pantheon.Vision]::NumberShapes($b, (ConvertTo-PantheonDamageNumber $it)) | Where-Object { $_.Label -ne '.' })
            if (-not $chars -or $chars.Length -ne $real.Count) { continue }
            for ($k = 0; $k -lt $real.Count; $k++) { $out += [ordered]@{ id = $it.Id + '/' + $k; rec = $Recording; ch = [string]$chars[$k]; bits = $real[$k].Bits } }
        }
    } finally { $b.Dispose() }
    return $out
}

function Read-PantheonNumberGlyphs {
    param([string]$Root)
    $p = Join-Path $Root 'number-glyphs.json'
    if (-not (Test-Path -LiteralPath $p)) { return @() }
    try { return @(([System.IO.File]::ReadAllText($p) | ConvertFrom-Json).glyphs) } catch { return @() }
}

function Update-PantheonNumberGlyphs {
    # Learns character shapes from the owner's answers: for one sample (after its answers are saved), or all of them.
    param([string]$Root, $Sample = $null, [string]$Recording = '')
    $list = New-Object System.Collections.Generic.List[object]
    if ($Sample) {
        foreach ($g in (Read-PantheonNumberGlyphs -Root $Root)) { if (-not ([string]$g.id).StartsWith($Sample.Id + '#')) { $list.Add($g) } }
        foreach ($g in (Get-PantheonSampleGlyphs -Sample $Sample -Recording $Recording)) { $list.Add($g) }
    } else {
        $reviews = Get-PantheonNumberReviews -Root $Root
        if (Test-Path -LiteralPath $Root) {
            foreach ($d in @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'numbers.jsonl') })) {
                foreach ($smp in @(Get-PantheonNumberSamples -Dir $d.FullName -Reviews $reviews)) {
                    if (-not $smp.Dropped -and @($smp.Items | Where-Object { $_.Review }).Count) { foreach ($g in (Get-PantheonSampleGlyphs -Sample $smp -Recording $d.Name)) { $list.Add($g) } }
                }
            }
        }
    }
    $out = [ordered]@{ version = 1; note = 'Damage number character shapes (16x16) learned from the owner''s DPS audit answers; rebuilt from number-reviews.json.'; glyphs = $list.ToArray() }
    [System.IO.File]::WriteAllText((Join-Path $Root 'number-glyphs.json'), (ConvertTo-Json $out -Depth 4 -Compress), $script:Utf8)
    return $list.Count
}

function Get-PantheonNumberTemplates {
    # Character -> learned 16x16 shapes, optionally without those learned from one recording (for fair scores).
    param([string]$Root, [string]$Exclude = '', $Glyphs = $null)
    if ($null -eq $Glyphs) { $Glyphs = Read-PantheonNumberGlyphs -Root $Root }
    $t = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[string]]'
    foreach ($g in $Glyphs) {
        if ($Exclude -and [string]$g.rec -eq $Exclude) { continue }
        $c = [string]$g.ch
        if (-not $t.ContainsKey($c)) { $t[$c] = New-Object 'System.Collections.Generic.List[string]' }
        $t[$c].Add([string]$g.bits)
    }
    return , $t
}

function Measure-PantheonNumberScore {
    # How the readers do against the owner's answers. Each recording is read with the shapes learned from the others.
    # Boxes: answered boxes that really were one number (or the same hit again). Numbers: boxes answered with a value -
    # right by OCR (as recorded), by learned shapes, and by the two together as the recorder now combines them.
    param([string]$Root)
    $reviews = Get-PantheonNumberReviews -Root $Root
    $r = [ordered]@{ Recordings = 0; Boxes = 0; BoxesRight = 0; FinderMissed = 0; Numbers = 0; OcrRight = 0; ShapesRead = 0; ShapesRight = 0; BothRight = 0; Kinds = 0; KindsRight = 0; Learned = 0; Characters = '' }
    $glyphs = @(Read-PantheonNumberGlyphs -Root $Root)
    $r.Learned = $glyphs.Count; $r.Characters = (@($glyphs | ForEach-Object { [string]$_.ch } | Sort-Object -Unique) -join ' ')
    if (-not $reviews.Count -or -not (Test-Path -LiteralPath $Root)) { return [pscustomobject]$r }
    foreach ($d in @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'numbers.jsonl') })) {
        $samples = @(Get-PantheonNumberSamples -Dir $d.FullName -Reviews $reviews | Where-Object { -not $_.Dropped -and @($_.Items | Where-Object { $_.Review }).Count })
        if (-not $samples.Count) { continue }
        $r.Recordings++
        $tpl = Get-PantheonNumberTemplates -Root $Root -Exclude $d.Name -Glyphs $glyphs
        foreach ($smp in $samples) {
            $b = $null
            try {
                foreach ($it in @($smp.Items | Where-Object { $_.Review })) {
                    $rv = $it.Review
                    if ($it.Why -eq 'added by you') { $r.FinderMissed++ } else { $r.Boxes++; if ($rv.area -in 'One number', 'Same hit as before') { $r.BoxesRight++ } }
                    if ($rv.kind) { $r.Kinds++; if ((Get-PantheonNumberKind -Colour $it.Colour -Bangs $it.Bangs) -eq [string]$rv.kind) { $r.KindsRight++ } }
                    if ($rv.area -ne 'One number' -or [double]$rv.value -le 0) { continue }
                    $want = [double]$rv.value; $r.Numbers++
                    $ocr = if ($it.Via -eq 'learned shapes') { $it.Ocr } else { $it.Value }
                    if ([Math]::Abs($ocr - $want) -lt 0.5) { $r.OcrRight++ }
                    $sh = $null
                    if ($tpl.Count -and (Test-Path -LiteralPath $smp.Image)) {
                        if (-not $b) { $ms = New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($smp.Image)); $img = [System.Drawing.Image]::FromStream($ms); $b = New-Object System.Drawing.Bitmap($img); $img.Dispose(); $ms.Dispose() }
                        $sh = Read-PantheonNumberByShapes -Bitmap $b -Number (ConvertTo-PantheonDamageNumber $it) -Templates $tpl
                    }
                    if ($sh) { $r.ShapesRead++; if ([Math]::Abs($sh.Value - $want) -lt 0.5) { $r.ShapesRight++ } }
                    $both = if ((Select-PantheonNumberReading -Ocr $ocr -Shapes $sh) -eq 'shapes') { $sh.Value } else { $ocr }
                    if ([Math]::Abs($both - $want) -lt 0.5) { $r.BothRight++ }
                }
            } finally { if ($b) { $b.Dispose() } }
        }
    }
    return [pscustomobject]$r
}

function Measure-PantheonIconScore {
    # How well status icons are recognised, on the owner's answers. Each recording's answered icons are matched with
    # templates that leave out that recording's own shapes: the starting set alone, and the starting set plus the
    # answers from the other recordings (what the owner's reviews add). 'Not a status' is right when nothing or a plate
    # mark is matched.
    param([string]$Root, [int]$MaxDistance = 40, [switch]$FromDataset)
    $base = Get-PantheonGlyphTemplates -Root ''
    $byRec = @{}
    $answers = if ($FromDataset) { Read-PantheonDatasetIconReviews -Root $Root } else { Get-PantheonGlyphReviews -Root $Root }
    foreach ($kv in $answers.GetEnumerator()) {
        $rv = $kv.Value
        if (-not $rv.bits -or $rv.label -eq 'Unsure' -or ([string]$rv.bits).Length -ne 256) { continue }
        $rec = ([string]$kv.Key -split '/')[0]
        if (-not $byRec.ContainsKey($rec)) { $byRec[$rec] = New-Object System.Collections.Generic.List[object] }
        $byRec[$rec].Add([pscustomobject]@{ Label = [string]$rv.label; Bits = [string]$rv.bits })
    }
    $res = [ordered]@{ Recordings = $byRec.Count; Icons = 0; BaseRight = 0; WithRight = 0; Labels = [ordered]@{} }
    $right = { param($want, $got) if ($want -eq 'Not a status') { (-not $got) -or $script:NotStatus -contains $got } else { $got -eq $want } }
    foreach ($rec in @($byRec.Keys | Sort-Object)) {
        $test = $byRec[$rec]
        $own = New-Object 'System.Collections.Generic.HashSet[string]'; foreach ($t in $test) { [void]$own.Add($t.Bits) }
        $mk = { $d = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[string]]'; $d }
        $b0 = & $mk; $w0 = & $mk
        foreach ($k in $base.Keys) {
            $l1 = New-Object 'System.Collections.Generic.List[string]'; $l2 = New-Object 'System.Collections.Generic.List[string]'
            foreach ($bits in $base[$k]) { if (-not $own.Contains($bits)) { $l1.Add($bits); $l2.Add($bits) } }
            $b0[$k] = $l1; $w0[$k] = $l2
        }
        foreach ($other in @($byRec.Keys | Where-Object { $_ -ne $rec })) {
            foreach ($t in $byRec[$other]) {
                foreach ($l in $w0.Values) { [void]$l.Remove($t.Bits) }
                $lab = if ($t.Label -eq 'Not a status') { 'PlateMark' } else { $t.Label }
                if (-not $w0.ContainsKey($lab)) { $w0[$lab] = New-Object 'System.Collections.Generic.List[string]' }
                $w0[$lab].Add($t.Bits)
            }
        }
        $ga = New-Object 'System.Collections.Generic.List[Pantheon.Glyph]'; $gb = New-Object 'System.Collections.Generic.List[Pantheon.Glyph]'
        foreach ($t in $test) { $x = New-Object Pantheon.Glyph; $x.Bits = $t.Bits; $ga.Add($x); $y = New-Object Pantheon.Glyph; $y.Bits = $t.Bits; $gb.Add($y) }
        [Pantheon.Vision]::MatchGlyphs($ga, $b0, $MaxDistance); [Pantheon.Vision]::MatchGlyphs($gb, $w0, $MaxDistance)
        for ($i = 0; $i -lt $test.Count; $i++) {
            $want = $test[$i].Label
            if (-not $res.Labels.Contains($want)) { $res.Labels[$want] = [ordered]@{ n = 0; base = 0; with = 0 } }
            $res.Icons++; $res.Labels[$want].n++
            if (& $right $want $ga[$i].Label) { $res.BaseRight++; $res.Labels[$want].base++ }
            if (& $right $want $gb[$i].Label) { $res.WithRight++; $res.Labels[$want].with++ }
        }
    }
    return [pscustomobject]$res
}

# ---------- Master dataset (plan 15, phase P1) ----------
# After review, what a recording taught goes into one dataset (trainer\dataset): every caught icon and every damage
# number box as a crop with the owner's answer (if any), a reserve of whole frames picked for variety, and the logs.
# Then the recording's frames can be deleted; its small files (logs, icon crops, number pictures) stay so the review
# tabs keep working, and exporting again refreshes the answers. Recordings not exported are exported and their frames
# deleted after ExpireDays, or oldest first when frames pass ExpireGB.

function Get-PantheonTotal {
    # The sum of one property over a list (0 for an empty list, which Measure-Object does not give under StrictMode).
    param([object[]]$Items, [string]$Property)
    # (A missing property counts as 0: older records, e.g. exports from before screens were counted.)
    $t = 0.0; foreach ($i in @($Items)) { if ($null -ne $i -and $i.PSObject.Properties[$Property]) { $t += [double]$i.$Property } }
    return $t
}

function Get-PantheonDatasetFolder {
    param([string]$Root)
    $d = Join-Path $Root 'dataset'
    foreach ($sub in '', 'items', 'reserve', 'recordings') { $p = Join-Path $d $sub; if (-not (Test-Path -LiteralPath $p)) { [void](New-Item -ItemType Directory -Path $p -Force) } }
    return $d
}

function Get-PantheonWholeFrames {
    # The recording's saved frames that are whole (not cut to the areas of interest when saved or by a clean-up shrink).
    param([string]$Dir)
    $fd = Join-Path $Dir 'frames'
    if (-not (Test-Path -LiteralPath $fd)) { return @() }
    $cut = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    $sh = Join-Path $Dir 'shrunk.jsonl'
    if (Test-Path -LiteralPath $sh) { foreach ($l in [System.IO.File]::ReadLines($sh)) { if ($l) { try { [void]$cut.Add((Split-Path ([string](ConvertFrom-Json $l).frame) -Leaf)) } catch { } } } }
    $info = @{}
    $lg = Join-Path $Dir 'log.jsonl'
    if (Test-Path -LiteralPath $lg) {
        foreach ($l in [System.IO.File]::ReadLines($lg)) {
            if ($l -notmatch '"frame":"frames') { continue }
            try { $j = ConvertFrom-Json $l } catch { continue }
            $name = Split-Path ([string]$j.frame) -Leaf
            $has = $j.PSObject.Properties
            if ($has['kept'] -and $j.kept -eq 'areas') { [void]$cut.Add($name) }
            $info[$name] = [pscustomobject]@{ Value = $(if ($has['value']) { [string]$j.value } else { '' }); Bar = $(if ($has['bar']) { [bool]$j.bar } else { $false }); Map = [bool]$has['map']; Why = $(if ($has['why']) { [string]$j.why } else { '' }) }
        }
    }
    return @(Get-ChildItem -LiteralPath $fd -Filter *.png | Where-Object { -not $cut.Contains($_.Name) } | Sort-Object Name | ForEach-Object {
        $i = $info[$_.Name]
        [pscustomobject]@{ File = $_.FullName; Name = $_.Name; T = [long]$_.BaseName; Bytes = $_.Length; Value = $(if ($i) { $i.Value } else { '' }); Bar = $(if ($i) { $i.Bar } else { $false }); Map = $(if ($i) { $i.Map } else { $false }) }
    })
}

function Select-PantheonReserveFrames {
    # Up to $Count whole frames that differ most from each other (farthest first, on small grey thumbnails), starting with
    # one of each kind present: a menu, an enemy plate, the large map. At most $MaxLook frames are looked at.
    param([object[]]$Frames, [int]$Count = 15, [int]$MaxLook = 120, [scriptblock]$Progress = $null)
    $Frames = @($Frames)
    if ($Frames.Count -le $Count) { return $Frames }
    $step = [Math]::Max(1, [Math]::Ceiling($Frames.Count / $MaxLook))
    $look = @(for ($i = 0; $i -lt $Frames.Count; $i += $step) { $Frames[$i] })
    $thumbs = @{}
    $k = 0
    foreach ($f in $look) {
        $k++; if ($Progress) { & $Progress $k $look.Count }
        try { $b = New-Object System.Drawing.Bitmap($f.File); try { $thumbs[$f.Name] = [Pantheon.Vision]::Thumb($b) } finally { $b.Dispose() } } catch { }
    }
    $look = @($look | Where-Object { $thumbs.ContainsKey($_.Name) })
    $pick = New-Object System.Collections.Generic.List[object]
    foreach ($want in @({ param($f) $f.Value -eq 'screen' }, { param($f) $f.Bar }, { param($f) $f.Map })) {
        $c = @($look | Where-Object { (& $want $_) -and $pick -notcontains $_ } | Select-Object -First 1)
        if ($c.Count -and $pick.Count -lt $Count) { $pick.Add($c[0]) }
    }
    if (-not $pick.Count) { $pick.Add($look[0]) }
    while ($pick.Count -lt $Count -and $pick.Count -lt $look.Count) {
        $best = $null; $bestD = -1.0
        foreach ($f in $look) {
            if ($pick.Contains($f)) { continue }
            $d = [double]::MaxValue
            foreach ($p in $pick) { $x = [Pantheon.Vision]::ThumbDiff($thumbs[$f.Name], $thumbs[$p.Name]); if ($x -lt $d) { $d = $x } }
            if ($d -gt $bestD) { $bestD = $d; $best = $f }
        }
        if (-not $best) { break }
        $pick.Add($best)
    }
    return @($pick | Sort-Object T)
}

function Export-PantheonRecording {
    # Copies what one recording taught into the dataset. Run again any time: answers are refreshed; the reserve is kept
    # once its frames are gone. Returns what was exported.
    param([string]$Root, [string]$Dir, [int]$ReserveCount = 10, [scriptblock]$Progress = $null)
    Import-PantheonVision
    $ds = Get-PantheonDatasetFolder -Root $Root
    $rec = Split-Path $Dir -Leaf
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $rd = Join-Path $ds ('recordings\' + $rec)
    if (-not (Test-Path -LiteralPath $rd)) { [void](New-Item -ItemType Directory -Path $rd -Force) }
    # Logs and small files, as they are now.
    foreach ($f in 'session.json', 'log.jsonl', 'glyphs.jsonl', 'numbers.jsonl', 'numbers-info.json', 'screens.jsonl', 'purged.jsonl', 'shrunk.jsonl', 'deleted.json') {
        $src = Join-Path $Dir $f; $dst = Join-Path $rd $f
        # (2026-12-26) A recording's list of numbers can be shorter now than when it was exported: the fuller copy stays.
        if ($f -eq 'numbers.jsonl' -and (Test-Path -LiteralPath $src) -and (Test-Path -LiteralPath $dst) -and (Get-Item -LiteralPath $dst).Length -gt (Get-Item -LiteralPath $src).Length) { continue }
        if (Test-Path -LiteralPath $src) { Copy-Item -LiteralPath $src -Destination (Join-Path $rd $f) -Force }
    }
    # Icons: every caught crop, with the owner's answer when there is one. (2026-12-26) The picture itself stays in the
    # recording's own folder, which no clean-up deletes; the dataset had a second copy of each (56 MB), which nothing read.
    # The line names it as before. The same for the screens below.
    $reviews = Get-PantheonGlyphReviews -Root $Root
    $iconDir = Join-Path $ds ('items\icons\' + $rec)
    $icons = New-Object System.Text.StringBuilder; $nIcons = 0; $nIconsAnswered = 0
    $gl = Join-Path $Dir 'glyphs.jsonl'
    if (Test-Path -LiteralPath $gl) {
        foreach ($l in [System.IO.File]::ReadLines($gl)) {
            if (-not $l) { continue }
            try { $g = ConvertFrom-Json $l } catch { continue }
            $src = Join-Path $Dir $g.file
            $name = Split-Path ([string]$g.file) -Leaf
            if (Test-Path -LiteralPath $src) { Remove-PantheonSecondCopy -Copy (Join-Path $iconDir $name) -Own $src }
            $rv = $reviews[[string]$g.id]
            $line = [ordered]@{ id = [string]$g.id; rec = $rec; t = [long]$g.t; file = ('icons/' + $rec + '/' + $name); bits = [string]$g.bits
                reader = [ordered]@{ guess = [string]$g.guess; distance = [int]$g.distance }
                answer = $(if ($rv) { [ordered]@{ label = [string]$rv.label; at = [long](Get-PantheonValue $rv 'at' 0) } } else { $null }) }
            [void]$icons.AppendLine((ConvertTo-Json $line -Depth 4 -Compress)); $nIcons++; if ($rv) { $nIconsAnswered++ }
        }
    }
    [System.IO.File]::WriteAllText((Join-Path $ds ('items\icons-' + $rec + '.jsonl')), $icons.ToString(), $script:Utf8)
    # Damage numbers: each box with its reading and the owner's answer, and for an answered one its crop with margin from the
    # sample picture. (2026-12-26) One without an answer gets no crop, and one made earlier goes: nothing learns from it, and
    # the recording's own number picture, which is there, holds it, so an answer given later gets its crop at the next export.
    # Those of an earlier export whose picture is gone since stay listed as they were, with their crops: the only copy.
    $numDir = Join-Path $ds ('items\numbers\' + $rec)
    $nums = New-Object System.Text.StringBuilder; $nNums = 0; $nNumsAnswered = 0
    $numList = Join-Path $ds ('items\numbers-' + $rec + '.jsonl'); $numSeen = New-Object 'System.Collections.Generic.HashSet[string]'
    $samples = @(Get-PantheonNumberSamples -Dir $Dir -Reviews (Get-PantheonNumberReviews -Root $Root))
    foreach ($smp in $samples) {
        if (-not (Test-Path -LiteralPath $smp.Image)) { continue }
        if (-not (Test-Path -LiteralPath $numDir)) { [void](New-Item -ItemType Directory -Path $numDir -Force) }
        $ms = New-Object System.IO.MemoryStream(, [System.IO.File]::ReadAllBytes($smp.Image))
        $img = [System.Drawing.Image]::FromStream($ms); $b = New-Object System.Drawing.Bitmap($img); $img.Dispose(); $ms.Dispose()
        try {
            foreach ($it in $smp.Items) {
                $m = [Math]::Max(6, [int]($it.H * 0.6))
                $r = New-Object System.Drawing.Rectangle(($it.X - $m), ($it.Y - $m), ($it.W + 2 * $m), ($it.H + 2 * $m))
                $r.Intersect((New-Object System.Drawing.Rectangle(0, 0, $b.Width, $b.Height)))
                if ($r.Width -le 0 -or $r.Height -le 0) { continue }
                $name = '{0}-{1}.png' -f $smp.T, $it.I
                $rv = $it.Review
                if ($rv) { [Pantheon.Vision]::SaveCrop($b, $r, (Join-Path $numDir $name)) } else { try { [System.IO.File]::Delete((Join-Path $numDir $name)) } catch { } }
                $line = [ordered]@{ id = $it.Id; rec = $rec; t = $smp.T; file = $(if ($rv) { 'numbers/' + $rec + '/' + $name } else { '' }); box = [ordered]@{ x = $it.X - $r.X; y = $it.Y - $r.Y; w = $it.W; h = $it.H }
                    origin = $it.Origin; reader = [ordered]@{ colour = $it.Colour; glyphs = $it.Glyphs; icon = $it.Icon; bangs = $it.Bangs; text = $it.Text; value = $it.Value; ocr = $it.Ocr; via = $it.Via; why = $it.Why }
                    answer = $(if ($rv) { [ordered]@{ area = [string]$rv.area; value = [double]$rv.value; shown = [string](Get-PantheonValue $rv 'shown' ''); kind = [string]$rv.kind; status = [bool]$rv.status; at = [long](Get-PantheonValue $rv 'at' 0) } } else { $null }) }
                [void]$numSeen.Add([string]$it.Id)
                [void]$nums.AppendLine((ConvertTo-Json $line -Depth 4 -Compress)); $nNums++; if ($rv) { $nNumsAnswered++ }
            }
        } finally { $b.Dispose() }
    }
    if (Test-Path -LiteralPath $numList) {
        foreach ($l in [System.IO.File]::ReadAllLines($numList)) {
            $im = [regex]::Match($l, '^\{"id":"([^"]+)"'); if (-not $im.Success -or -not $numSeen.Add($im.Groups[1].Value)) { continue }
            [void]$nums.AppendLine($l); $nNums++; if ($l -match '"answer":\{') { $nNumsAnswered++ }
        }
    }
    [System.IO.File]::WriteAllText($numList, $nums.ToString(), $script:Utf8)
    # Screens (context watcher samples) with the owner's labels.
    $scrDir = Join-Path $ds ('items\screens\' + $rec)
    $scr = New-Object System.Text.StringBuilder; $nScr = 0
    foreach ($x in @(Get-PantheonScreenSamples -Root $Root | Where-Object { $_.Rec -eq $rec })) {
        if (Test-Path -LiteralPath $x.Image) { Remove-PantheonSecondCopy -Copy (Join-Path $scrDir (Split-Path $x.Image -Leaf)) -Own $x.Image }
        [void]$scr.AppendLine((ConvertTo-Json ([ordered]@{ id = $x.Id; rec = $rec; t = $x.T; file = ('screens/' + $rec + '/' + (Split-Path $x.Image -Leaf)); sig = $x.Sig; reader = [ordered]@{ guess = $x.Guess; distance = $x.Distance; hint = $x.Hint }; answer = $(if ($x.Reviewed) { [ordered]@{ label = $x.Label } } else { $null }) }) -Depth 4 -Compress)); $nScr++
    }
    if ($nScr) { [System.IO.File]::WriteAllText((Join-Path $ds ('items\screens-' + $rec + '.jsonl')), $scr.ToString(), $script:Utf8) }
    # Reserve: whole frames picked for variety (kept from an earlier export once the frames are gone).
    $resDir = Join-Path $ds ('reserve\' + $rec)
    $resList = Join-Path $ds ('reserve\' + $rec + '.jsonl')
    $whole = @(Get-PantheonWholeFrames -Dir $Dir)
    $nReserve = 0
    if ($whole.Count) {
        if (Test-Path -LiteralPath $resDir) { Remove-Item -LiteralPath $resDir -Recurse -Force }
        [void](New-Item -ItemType Directory -Path $resDir -Force)
        $pick = @(Select-PantheonReserveFrames -Frames $whole -Count $ReserveCount -Progress $Progress)
        $lines = New-Object System.Text.StringBuilder
        foreach ($f in $pick) {
            Copy-Item -LiteralPath $f.File -Destination (Join-Path $resDir $f.Name) -Force
            [void]$lines.AppendLine((ConvertTo-Json ([ordered]@{ rec = $rec; t = $f.T; file = ('reserve/' + $rec + '/' + $f.Name); value = $f.Value; bar = $f.Bar; map = $f.Map }) -Compress))
        }
        [System.IO.File]::WriteAllText($resList, $lines.ToString(), $script:Utf8)
        $nReserve = $pick.Count
    } elseif (Test-Path -LiteralPath $resList) { $nReserve = @([System.IO.File]::ReadLines($resList) | Where-Object { $_ }).Count }
    $res = [ordered]@{ rec = $rec; at = $now; icons = $nIcons; iconsAnswered = $nIconsAnswered; numbers = $nNums; numbersAnswered = $nNumsAnswered; screens = $nScr; reserve = $nReserve; wholeFrames = $whole.Count }
    [System.IO.File]::WriteAllText((Join-Path $rd 'export.json'), (ConvertTo-Json $res), $script:Utf8)
    [System.IO.File]::AppendAllText((Join-Path $ds 'exports.jsonl'), (ConvertTo-Json $res -Compress) + "`n", $script:Utf8)
    [void](Update-PantheonDatasetManifest -Root $Root)
    return [pscustomobject]$res
}

function Update-PantheonDatasetManifest {
    param([string]$Root)
    $ds = Get-PantheonDatasetFolder -Root $Root
    $recs = @(Get-ChildItem -LiteralPath (Join-Path $ds 'recordings') -Directory | Sort-Object Name | ForEach-Object {
        $e = Join-Path $_.FullName 'export.json'
        if (Test-Path -LiteralPath $e) { try { [System.IO.File]::ReadAllText($e) | ConvertFrom-Json } catch { } }
    })
    $sum = { param($f) [int](Get-PantheonTotal $recs $f) }
    $bytes = [long](Get-PantheonTotal @(Get-ChildItem -LiteralPath $ds -Recurse -File -ErrorAction SilentlyContinue) 'Length')
    $m = [ordered]@{ version = 1; updated = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); recordings = @($recs | ForEach-Object { $_.rec })
        counts = [ordered]@{ icons = (& $sum 'icons'); iconsAnswered = (& $sum 'iconsAnswered'); numbers = (& $sum 'numbers'); numbersAnswered = (& $sum 'numbersAnswered'); screens = (& $sum 'screens'); reserve = (& $sum 'reserve') }
        bytes = $bytes
        note = 'Pantheon trainer master dataset (docs/planning/15-screen-reading-plan.md): items = crops with the reader''s reading and the owner''s answer; reserve = whole frames picked for variety; recordings = logs. The gold test set (phase P2) is not here yet.' }
    [System.IO.File]::WriteAllText((Join-Path $ds 'manifest.json'), (ConvertTo-Json $m -Depth 4), $script:Utf8)
    return [pscustomobject]$m
}

function Test-PantheonRecordingExport {
    # Reads an export back from the disk before the frames it came from are deleted (2026-12-25): '' when every icon,
    # number and screen it counted is listed and its small picture is there (an icon's or a screen's in the recording's own
    # folder or, from older exports, in the dataset), else what is missing.
    param([string]$Root, [string]$Rec)
    $ds = Join-Path $Root 'dataset'
    try { $e = [System.IO.File]::ReadAllText((Join-Path $ds ('recordings\' + $Rec + '\export.json'))) | ConvertFrom-Json } catch { return 'its export.json does not read' }
    foreach ($kind in 'icons', 'numbers', 'screens') {
        $want = [int](Get-PantheonValue $e $kind 0); if (-not $want) { continue }
        $list = Join-Path $ds ('items\' + $kind + '-' + $Rec + '.jsonl'); $n = 0
        if (-not (Test-Path -LiteralPath $list)) { return ('no list of ' + $kind) }
        foreach ($l in [System.IO.File]::ReadLines($list)) {
            if (-not $l) { continue }
            try { $j = ConvertFrom-Json $l } catch { return ('a line of ' + $kind + ' does not read') }
            if ($kind -eq 'numbers' -and -not $j.answer) { $n++; continue }   # no answer: a line without a crop, or one let go of since
            $f = Get-Item -LiteralPath (Join-Path $ds ('items\' + ([string]$j.file).Replace('/', '\'))) -ErrorAction SilentlyContinue
            # (One neither has was never caught.)
            $own = Join-Path $Root ($Rec + '\' + $(if ($kind -eq 'icons') { 'glyphs' } else { 'screens' }) + '\' + (Split-Path ([string]$j.file) -Leaf))
            if ($kind -ne 'numbers' -and (Test-Path -LiteralPath $own)) { $f = Get-Item -LiteralPath $own }
            if (($f -and -not $f.Length) -or (-not $f -and $kind -eq 'numbers')) { return ('a picture of ' + $kind + ' is missing') }
            $n++
        }
        if ($n -ne $want) { return ('{0} of {1} {2} are listed' -f $n, $want, $kind) }
    }
    return ''
}

function Remove-PantheonRecordingFrames {
    # Deletes a recording's frames once it has been exported (refused otherwise). The names and sizes of the deleted frames
    # are kept (deleted.json, also in the dataset). Returns the bytes freed.
    param([string]$Root, [string]$Dir)
    $rec = Split-Path $Dir -Leaf
    $ds = Get-PantheonDatasetFolder -Root $Root
    if (-not (Test-Path -LiteralPath (Join-Path $ds ('recordings\' + $rec + '\export.json')))) { throw ('Recording ' + $rec + ' is not exported yet; export it before deleting its frames.') }
    $missing = Test-PantheonRecordingExport -Root $Root -Rec $rec
    if ($missing) { throw ('Recording ' + $rec + ' is not whole in the dataset (' + $missing + '); its frames stay.') }
    $fd = Join-Path $Dir 'frames'
    if (-not (Test-Path -LiteralPath $fd)) { return 0L }
    $files = @(Get-ChildItem -LiteralPath $fd -File)
    $bytes = [long](Get-PantheonTotal $files 'Length')
    $list = [ordered]@{ rec = $rec; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); count = $files.Count; bytes = $bytes; frames = @($files | ForEach-Object { [ordered]@{ name = $_.Name; bytes = $_.Length } }) }
    $json = ConvertTo-Json $list -Depth 4 -Compress
    [System.IO.File]::WriteAllText((Join-Path $Dir 'deleted.json'), $json, $script:Utf8)
    [System.IO.File]::WriteAllText((Join-Path $ds ('recordings\' + $rec + '\deleted.json')), $json, $script:Utf8)
    Remove-Item -LiteralPath $fd -Recurse -Force
    Update-PantheonDatasetManifest -Root $Root | Out-Null
    return $bytes
}

# (2026-12-25) Pictures and recordings from before this moment are held: nothing deletes them by itself, and they count
# towards no limit, until every screen reader has given the same results on them before and after. Letting go of them is a
# later step of its own: this date then goes. What the owner deletes with a button that asks is not touched by this.
$script:PictureHoldBefore = New-Object DateTime 2026, 12, 27, 0, 0, 0, ([DateTimeKind]::Utc)

function Get-PantheonPictureHold { return $script:PictureHoldBefore }

function Test-PantheonPictureHeld {
    # $true for a file or folder made or last written before -Before (one of the two is enough: a copy keeps only one of
    # them), and for one whose dates cannot be read.
    param([string]$Path, [DateTime]$Before = $script:PictureHoldBefore)
    try {
        $i = if ([IO.Directory]::Exists($Path)) { New-Object IO.DirectoryInfo $Path } else { New-Object IO.FileInfo $Path }
        return (-not $i.Exists) -or $i.CreationTimeUtc -lt $Before -or $i.LastWriteTimeUtc -lt $Before
    } catch { return $true }
}

function Get-PantheonRecordingDoubt {
    # Why a recording's frames must not go for being old ('' when they may): something it read (an icon, a number, a
    # screen) has no answer from the owner, or cannot be looked at, or it read nothing at all. An answer is the only thing
    # that says a reading is right, so one without counts as doubtful however sure the reader was.
    param([string]$Root, [string]$Dir)
    $rec = Split-Path $Dir -Leaf; $read = 0; $open = 0
    foreach ($kind in @(@('glyphs.jsonl', (Get-PantheonGlyphReviews -Root $Root)), @('screens.jsonl', (Get-PantheonScreenReviews -Root $Root)))) {
        $p = Join-Path $Dir $kind[0]; if (-not (Test-Path -LiteralPath $p)) { continue }
        foreach ($l in [System.IO.File]::ReadLines($p)) {
            if (-not $l) { continue }
            $read++
            if ($l -notmatch '"id":"([^"]+)"') { $open++; continue }
            $a = $kind[1][$Matches[1]]; if (-not $a -or [string]$a.label -eq 'Unsure') { $open++ }
        }
    }
    $p = Join-Path $Dir 'numbers.jsonl'
    if (Test-Path -LiteralPath $p) {
        $lines = @([System.IO.File]::ReadLines($p) | Where-Object { $_ }).Count
        $samples = @(Get-PantheonNumberSamples -Dir $Dir)
        $read += $lines; $open += $lines - $samples.Count
        foreach ($s in $samples) { foreach ($i in @($s.Items)) { if (-not $i.Review -or [double](Get-PantheonValue $i.Review 'value' -1) -lt 0) { $open++ } } }
    }
    if (-not $read) { return 'nothing was read in it' }
    if ($open) { return ('{0} readings have no sure answer' -f $open) }
    return ''
}

function Get-PantheonRecordingStates {
    # Every recording with its frames on disk, answers, export state and when it expires (ExpireDays after it started;
    # sooner, oldest first, while frames on disk pass ExpireGB). One from before -HoldBefore is Held: it never expires and
    # does not count towards ExpireGB. (2026-12-25) One whose readers are not all in -Proven, or that has a doubtful or
    # missing reading, never expires for its days: Stays says why, and only ExpireGB takes it.
    param([string]$Root, [int]$ExpireDays = 14, [double]$ExpireGB = 3, [DateTime]$HoldBefore = $script:PictureHoldBefore, [string[]]$Proven = (Get-PantheonProvenReaders))
    if (-not (Test-Path -LiteralPath $Root)) { return @() }
    $reviews = Get-PantheonGlyphReviews -Root $Root
    $ds = Join-Path $Root 'dataset'
    $proved = Test-PantheonPictureProven -Kind 'recording' -Proven $Proven
    $list = @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' } | Sort-Object Name | ForEach-Object {
        $d = $_.FullName; $fd = Join-Path $d 'frames'
        $files = @(); if (Test-Path -LiteralPath $fd) { $files = @(Get-ChildItem -LiteralPath $fd -File) }
        # (A folder named like a recording but not a real date - copied or renamed by hand - counts as recorded now:
        # it does not expire early, and the list does not break: 2026-11-22 audit.)
        $started = [DateTime]::Now
        [void][DateTime]::TryParseExact($_.Name, 'yyyyMMdd-HHmmss', [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::None, [ref]$started)
        $exp = Join-Path $ds ('recordings\' + $_.Name + '\export.json')
        $e = if (Test-Path -LiteralPath $exp) { try { [System.IO.File]::ReadAllText($exp) | ConvertFrom-Json } catch { $null } } else { $null }
        $caught = 0; $answered = 0
        $gl = Join-Path $d 'glyphs.jsonl'
        if (Test-Path -LiteralPath $gl) { foreach ($l in [System.IO.File]::ReadLines($gl)) { if ($l -match '"id":"([^"]+)"') { $caught++; if ($reviews.ContainsKey($Matches[1])) { $answered++ } } } }
        [pscustomobject]@{ Name = $_.Name; Dir = $d; Started = $started; Frames = $files.Count; Bytes = [long](Get-PantheonTotal $files 'Length')
            Icons = $caught; IconsAnswered = $answered; Exported = $e; FramesDeleted = (Test-Path -LiteralPath (Join-Path $d 'deleted.json')) -and -not $files.Count
            ExpiresAt = $started.AddDays($ExpireDays); Expired = $false; Why = ''
            Stays = $(if (-not $files.Count) { '' } elseif (-not $proved) { 'its readers are not all proven yet' } else { Get-PantheonRecordingDoubt -Root $Root -Dir $d })
            Held = $started.ToUniversalTime() -lt $HoldBefore -or (Test-PantheonPictureHeld -Path $d -Before $HoldBefore) }
    })
    foreach ($r in $list) { if ($r.Frames -and -not $r.Held -and -not $r.Stays -and (Get-Date) -ge $r.ExpiresAt) { $r.Expired = $true; $r.Why = 'older than ' + $ExpireDays + ' days' } }
    $total = [long](Get-PantheonTotal @($list | Where-Object { -not $_.Expired -and -not $_.Held }) 'Bytes')
    foreach ($r in $list) {
        if ($total -le $ExpireGB * 1GB) { break }
        if ($r.Expired -or $r.Held -or -not $r.Frames) { continue }
        $r.Expired = $true; $r.Why = 'frames on disk past ' + $ExpireGB + ' GB (oldest first)'; $total -= $r.Bytes
    }
    return $list
}

function Invoke-PantheonExpiry {
    # Exports, then deletes the frames of, every expired recording (never the one being recorded, never a held one).
    # Returns what was done.
    param([string]$Root, [int]$ExpireDays = 14, [double]$ExpireGB = 3, [string]$Skip = '', [scriptblock]$Progress = $null, [DateTime]$HoldBefore = $script:PictureHoldBefore, [string[]]$Proven = (Get-PantheonProvenReaders))
    $done = @()
    foreach ($r in @(Get-PantheonRecordingStates -Root $Root -ExpireDays $ExpireDays -ExpireGB $ExpireGB -HoldBefore $HoldBefore -Proven $Proven | Where-Object { $_.Expired -and $_.Name -ne $Skip })) {
        # (2026-12-25) One that cannot be exported whole (a full disk, a picture that does not read) keeps its frames and
        # is tried again at the next opening; the others go on.
        try { $x = Export-PantheonRecording -Root $Root -Dir $r.Dir -Progress $Progress; $freed = Remove-PantheonRecordingFrames -Root $Root -Dir $r.Dir }
        catch { $done += [pscustomobject]@{ Name = $r.Name; Why = 'kept: ' + $_.Exception.Message; Freed = 0L; Export = $null }; continue }
        $done += [pscustomobject]@{ Name = $r.Name; Why = $r.Why; Freed = $freed; Export = $x }
    }
    return $done
}

function Read-PantheonDatasetIconReviews {
    # The icon answers as the dataset holds them (id -> label, bits), to check that an export kept every answer.
    param([string]$Root)
    $map = @{}
    $dir = Join-Path $Root 'dataset\items'
    if (-not (Test-Path -LiteralPath $dir)) { return $map }
    foreach ($f in @(Get-ChildItem -LiteralPath $dir -Filter 'icons-*.jsonl')) {
        foreach ($l in [System.IO.File]::ReadLines($f.FullName)) {
            if (-not $l) { continue }
            try { $j = ConvertFrom-Json $l } catch { continue }
            if ($j.answer) { $map[[string]$j.id] = [pscustomobject]@{ label = [string]$j.answer.label; bits = [string]$j.bits; at = [long]$j.answer.at } }
        }
    }
    return $map
}

# ---------- Benchmark, baseline and scorecard (plan 15, phase P2) ----------
# One measurement of every field Pantheon reads, on the owner's answers. Item fields (icons, damage numbers) are scored
# across recordings: each recording's answers are read with what was learned from the others only.
# When is a field (or a kind: each status, each screen) learned - at baseline? (owner, 2026-11-22: no fixed count)
#  1. Proven to its target: the low end of its score (Wilson interval, 95%) is at or above the target set by what the
#     reading is used for (Targets). Easy kinds stop early (all right: 35 answers prove 90%, 73 prove 95%); kinds often
#     wrong need more. When even the high end is below the target, more answers cannot get it there: the reader needs
#     work (CannotReach), and its items are asked last - judged only with 30+ answers each tested on 5+ examples from
#     other recordings and a score that has stopped climbing, since the readers learn from the answers.
#  2. Seen in enough conditions: a kind has answers from at least 3 recordings (each recording is scored on what the
#     others taught).
#  3. The score has stopped climbing: leaving out the latest answers (50; for a kind its latest third, at least 5)
#     changes it by under 1 point.
#  4. Confidence works: 95% of confident readings are right.
# A field at baseline leaves the review queue except for spot checks (1 in 20 of its accepted readings), so a game
# update that breaks a reader shows up as wrong spot checks and the field drops back. Every run can be added to the
# dataset's scores.jsonl.

$script:Baseline = @{ FlatPoints = 1.0; Latest = 50; ConfidentRight = 0.95; IconConfident = 24; MinRecordings = 3; Z = 1.96; MinForVerdict = 30; MinTeachers = 5
    # Targets by consequence: status icons and damage numbers feed DPS and statuses; screens only pick the reader.
    Targets = @{ 'Status icons' = 0.95; 'Damage numbers' = 0.95; 'Text (OCR)' = 0.95; 'Context watcher (which screen)' = 0.90; 'H1 Invigoration offers' = 0.99 }; DefaultTarget = 0.95 }

function Get-PantheonScoreBounds {
    # The Wilson interval of a score (95%): the lowest and highest true score still believable from $Right of $N.
    param([double]$Right, [double]$N, [double]$Z = 1.96)
    if ($N -le 0) { return [pscustomobject]@{ Low = 0.0; High = 1.0 } }
    $p = $Right / $N; $z2 = $Z * $Z
    $den = 1 + $z2 / $N; $mid = $p + $z2 / (2 * $N); $half = $Z * [Math]::Sqrt([Math]::Max(0.0, $p * (1 - $p) / $N + $z2 / (4 * $N * $N)))
    return [pscustomobject]@{ Low = [Math]::Max(0.0, ($mid - $half) / $den); High = [Math]::Min(1.0, ($mid + $half) / $den) }
}

function Get-PantheonAnswersNeeded {
    # About how many more answers prove $Target, if the score so far holds (all right when there are none yet).
    # 0 = already proven; -1 = cannot tell (the score so far is at or below the target).
    param([double]$Right, [double]$N, [double]$Target)
    if ((Get-PantheonScoreBounds $Right $N).Low -ge $Target) { return 0 }
    $p = if ($N -gt 0) { $Right / $N } else { 1.0 }
    if ($p -le $Target) { return -1 }
    for ($more = 1; $more -le 5000; $more++) { if ((Get-PantheonScoreBounds ($Right + $p * $more) ($N + $more)).Low -ge $Target) { return $more } }
    return -1
}

function Get-PantheonFieldTarget([string]$Field) {
    if ($script:Baseline.Targets.ContainsKey($Field)) { return [double]$script:Baseline.Targets[$Field] }
    return [double]$script:Baseline.DefaultTarget
}

function Get-PantheonCalibration {
    # How often a match at a given distance was right, measured on the owner's answers (each recording read with what
    # the others taught): for each distance band, the share right; a band with fewer than 10 answers borrows its
    # neighbours. This is a sample's confidence (0-1). $Pred: Distance and Right.
    param([object[]]$Pred, [double]$Step, [double]$Max)
    $bands = [int][Math]::Ceiling($Max / $Step)
    $n = New-Object int[] ($bands + 1); $r = New-Object int[] ($bands + 1)
    foreach ($p in $Pred) { $b = [int][Math]::Min($bands, [Math]::Floor([double]$p.Distance / $Step)); $n[$b]++; if ($p.Right) { $r[$b]++ } }
    $out = @()
    for ($b = 0; $b -le $bands; $b++) {
        $lo = $b; $hi = $b; $nn = $n[$b]; $rr = $r[$b]
        while ($nn -lt 10 -and ($lo -gt 0 -or $hi -lt $bands)) { if ($lo -gt 0) { $lo--; $nn += $n[$lo]; $rr += $r[$lo] }; if ($nn -lt 10 -and $hi -lt $bands) { $hi++; $nn += $n[$hi]; $rr += $r[$hi] } }
        $out += [pscustomobject]@{ UpTo = [Math]::Min($Max, ($b + 1) * $Step); Confidence = $(if ($nn) { [Math]::Round($rr / $nn, 3) } else { 0 }); N = $n[$b] }
    }
    return $out
}

function Get-PantheonConfidence {
    # A sample's confidence from its distance (Get-PantheonCalibration); 0 when there is no calibration or no match.
    param($Calibration, [double]$Distance)
    if (-not $Calibration) { return 0.0 }
    foreach ($c in @($Calibration)) { if ($Distance -lt [double]$c.UpTo) { return [double]$c.Confidence } }
    return 0.0
}

function Get-PantheonKindThreshold {
    # The moving review threshold for a kind (owner, 2026-11-21): how often the trainer is right on that kind across
    # recordings (its skill), capped at 95% so a perfected kind still lets confident matches through. A sample whose
    # confidence is at or below it is kept for review; above it, it is accepted without asking (and can still be
    # opened). A kind not measured yet (too few answers, or answers in one recording only) has no threshold: everything
    # is reviewed. $Run: Measure-PantheonReaders. Returns -1 for 'review everything'.
    param($Run, [string]$Field, [string]$Kind)
    if (-not $Run -or -not $Kind) { return -1 }
    $f = @($Run.Fields | Where-Object { $_.Field -eq $Field -and $_.Kind -eq $Kind }) | Select-Object -First 1
    if (-not $f -or [int]$f.Tested -lt 10 -or ($f.PSObject.Properties['Recordings'] -and [int]$f.Recordings -lt 2)) { return -1 }
    return [Math]::Min(0.95, [double]$f.Score)
}

function Test-PantheonNeedsReview {
    param([double]$Confidence, [double]$Threshold)
    return ($Threshold -lt 0 -or $Confidence -le $Threshold)
}

function Get-PantheonIconPredictions {
    # Every answered icon (not 'Unsure') read with the starting templates plus the answers from the other recordings,
    # less the answers in $Drop (ids), and less any shape equal to one of its own recording's. Returns
    # rec, id, want, got, distance, at for each.
    param([string]$Root, $Drop = $null, [int]$MaxDistance = 40, [switch]$FromDataset)
    $base = Get-PantheonGlyphTemplates -Root ''
    $byRec = @{}
    $answers = if ($FromDataset) { Read-PantheonDatasetIconReviews -Root $Root } else { Get-PantheonGlyphReviews -Root $Root }
    foreach ($kv in $answers.GetEnumerator()) {
        $rv = $kv.Value
        if (-not $rv.bits -or $rv.label -eq 'Unsure' -or ([string]$rv.bits).Length -ne 256) { continue }
        $rec = ([string]$kv.Key -split '/')[0]
        if (-not $byRec.ContainsKey($rec)) { $byRec[$rec] = New-Object System.Collections.Generic.List[object] }
        $byRec[$rec].Add([pscustomobject]@{ Id = [string]$kv.Key; Label = [string]$rv.label; Bits = [string]$rv.bits; At = [long](Get-PantheonValue $rv 'at' 0) })
    }
    $out = New-Object System.Collections.Generic.List[object]
    foreach ($rec in @($byRec.Keys | Sort-Object)) {
        $test = $byRec[$rec]
        $own = New-Object 'System.Collections.Generic.HashSet[string]'; foreach ($t in $test) { [void]$own.Add($t.Bits) }
        $tpl = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[string]]'
        foreach ($k in $base.Keys) { $l = New-Object 'System.Collections.Generic.List[string]'; foreach ($bits in $base[$k]) { if (-not $own.Contains($bits)) { $l.Add($bits) } }; $tpl[$k] = $l }
        foreach ($other in @($byRec.Keys | Where-Object { $_ -ne $rec })) {
            foreach ($t in $byRec[$other]) {
                if ($Drop -and $Drop.Contains($t.Id)) { continue }
                foreach ($l in $tpl.Values) { [void]$l.Remove($t.Bits) }
                $lab = if ($t.Label -eq 'Not a status') { 'PlateMark' } else { $t.Label }
                if (-not $tpl.ContainsKey($lab)) { $tpl[$lab] = New-Object 'System.Collections.Generic.List[string]' }
                $tpl[$lab].Add($t.Bits)
            }
        }
        $gl = New-Object 'System.Collections.Generic.List[Pantheon.Glyph]'
        foreach ($t in $test) { $x = New-Object Pantheon.Glyph; $x.Bits = $t.Bits; $gl.Add($x) }
        [Pantheon.Vision]::MatchGlyphs($gl, $tpl, $MaxDistance)
        for ($i = 0; $i -lt $test.Count; $i++) {
            $out.Add([pscustomobject]@{ Rec = $rec; Id = $test[$i].Id; Want = $test[$i].Label; Got = $gl[$i].Label; Distance = $gl[$i].Distance; At = $test[$i].At })
        }
    }
    return , $out
}

function Test-PantheonIconRight([string]$Want, $Got) {
    if ($Want -eq 'Not a status') { return (-not $Got) -or $script:NotStatus -contains $Got }
    return $Got -eq $Want
}

function New-PantheonFieldResult {
    # One field's (or kind's) result and its baseline state. $Pred: items with Right (bool) and Confident (bool), and
    # Rec (recording) when the kind must be seen in several recordings (-Recordings: how many it needs, 0 = no rule).
    param([string]$Field, [string]$Kind = '', [object[]]$Pred, [double]$Without = -1, [int]$LatestN = 0, [int]$Recordings = 0, [double]$Target = -1)
    if ($LatestN -le 0) { $LatestN = $script:Baseline.Latest }
    if ($Target -lt 0) { $Target = Get-PantheonFieldTarget $Field }
    $n = @($Pred).Count
    $right = @($Pred | Where-Object { $_.Right }).Count
    $conf = @($Pred | Where-Object { $_.Confident })
    $confRight = @($conf | Where-Object { $_.Right }).Count
    $score = if ($n) { $right / $n } else { 0 }
    $cr = if ($conf.Count) { $confRight / $conf.Count } else { 0 }
    $delta = if ($Without -ge 0) { [Math]::Round(($score - $Without) * 100, 1) } else { $null }
    $bounds = Get-PantheonScoreBounds $right $n $script:Baseline.Z
    $recs = @($Pred | Where-Object { $_.PSObject.Properties['Rec'] -and $_.Rec } | ForEach-Object { $_.Rec } | Sort-Object -Unique).Count
    $needed = Get-PantheonAnswersNeeded $right $n $Target
    # The reader needs work only when the verdict is fair: answers from two or more recordings (one recording has not
    # been taught by any other, so its score says nothing), at least 30 answers (for readers that learn from answers,
    # a few examples are not a fair chance), and a score that has stopped climbing.
    # Fairly taught answers: those whose kind has at least 5 answers in other recordings (43 answers in one recording
    # and 1 in another are not two recordings' worth: the 43 were tested on a single example).
    $taughtN = $n
    if ($Recordings -gt 0) {
        $perRec = @{}; foreach ($x in $Pred) { if ($x.PSObject.Properties['Rec'] -and $x.Rec) { $perRec[[string]$x.Rec] = 1 + $(if ($perRec.ContainsKey([string]$x.Rec)) { $perRec[[string]$x.Rec] } else { 0 }) } }
        $taughtN = 0; foreach ($kv in $perRec.GetEnumerator()) { if ($n - $kv.Value -ge $script:Baseline.MinTeachers) { $taughtN += $kv.Value } }
    }
    $taught = -not ($Recordings -gt 0 -and $recs -lt 2)
    $flat = ($null -eq $delta) -or ([Math]::Abs($delta) -lt $script:Baseline.FlatPoints)
    $cannot = $taught -and $taughtN -ge $script:Baseline.MinForVerdict -and $bounds.High -lt $Target -and $flat
    $why = @()
    if ($Recordings -gt 0 -and $n -and $recs -lt $Recordings) {
        $why += $(if ($recs -le 1) { 'answered in one recording only, so nothing else taught it; needs answers in {0} more recordings' -f ($Recordings - 1) } else { 'answered in {0} recordings only; needs answers in {1} more' -f $recs, ($Recordings - $recs) })
    }
    if ($Recordings -gt 0 -and $recs -ge 2 -and $taughtN -lt $n -and -not $cannot) { $why += 'only {0} of {1} answers were tested on 5+ examples from other recordings; answers in another recording will give a fair score' -f $taughtN, $n }
    if ($cannot) { $why += 'cannot reach {0:P0} by answering: at best {1:P0} on {2} answers - the reader needs work, not answers' -f $Target, $bounds.High, $n }
    elseif ($n -and $taught -and $bounds.Low -lt $Target) {
        if ($needed -gt 0) { $why += 'needs about {0} more answers to prove {1:P0} (proven {2:P0} so far, {3:P0} right)' -f $needed, $Target, $bounds.Low, $score }
        elseif ($bounds.High -lt $Target -and $taughtN -lt $n) { }   # said above: no fair score yet
        elseif ($bounds.High -lt $Target) { $why += '{0:P0} right on {1} answers, below the {2:P0} target; more answers (to {3}) will show whether it learns or the reader needs work' -f $score, $n, $Target, $script:Baseline.MinForVerdict }
        else { $why += 'not proven: {0:P0} right so far against a {1:P0} target; more answers will settle it' -f $score, $Target }
    }
    if ($null -ne $delta -and [Math]::Abs($delta) -ge $script:Baseline.FlatPoints) { $why += 'still changing: the latest {0} answers moved it {1:+0.0;-0.0} points' -f $LatestN, $delta }
    if ($conf.Count -and $cr -lt $script:Baseline.ConfidentRight) { $why += 'confident readings right {0:P0} (needs {1:P0})' -f $cr, $script:Baseline.ConfidentRight }
    if (-not $conf.Count -and $n) { $why += 'no confident readings yet' }
    return [pscustomobject][ordered]@{ Field = $Field; Kind = $Kind; Tested = $n; Right = $right; Score = [Math]::Round($score, 4)
        Taught = $taughtN; Low = [Math]::Round($bounds.Low, 4); High = [Math]::Round($bounds.High, 4); Target = $Target; Needed = $(if ($n) { $needed } else { Get-PantheonAnswersNeeded 0 0 $Target }); CannotReach = $cannot; Recordings = $recs
        Confident = $conf.Count; ConfidentRight = [Math]::Round($cr, 4); LatestMoved = $delta; AtBaseline = ($why.Count -eq 0 -and $n -gt 0); Why = ($why -join '; ') }
}

function Measure-PantheonReaders {
    # The benchmark: every field with answers, its score, confidence and baseline state (fields with no answers yet are
    # listed too). -Save adds the run to the dataset's scores.jsonl.
    param([string]$Root, [switch]$Save)
    $fields = New-Object System.Collections.Generic.List[object]
    # Status icons on the plate.
    $answers = Get-PantheonGlyphReviews -Root $Root
    $latest = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($kv in @($answers.GetEnumerator() | Where-Object { $_.Value.label -ne 'Unsure' -and $_.Value.bits } | Sort-Object { [long](Get-PantheonValue $_.Value 'at' 0) } -Descending | Select-Object -First $script:Baseline.Latest)) { [void]$latest.Add([string]$kv.Key) }
    $all = Get-PantheonIconPredictions -Root $Root
    $without = Get-PantheonIconPredictions -Root $Root -Drop $latest
    $mark = { param($p) $p | ForEach-Object { [pscustomobject]@{ Want = $_.Want; Rec = $_.Rec; Distance = $_.Distance; Right = (Test-PantheonIconRight $_.Want $_.Got); Confident = ($_.Got -and $_.Distance -le $script:Baseline.IconConfident) } } }
    $pa = @(& $mark $all); $pw = @(& $mark $without)
    $scoreW = if ($pw.Count) { @($pw | Where-Object { $_.Right }).Count / $pw.Count } else { 0 }
    $iconField = New-PantheonFieldResult -Field 'Status icons' -Pred $pa -Without $scoreW
    $fields.Add($iconField)
    $kinds = @(@($pa | ForEach-Object { $_.Want }) + @($script:StatusNames) + @('Not a status') | Sort-Object -Unique)
    # Has each kind stopped climbing? Leave out each kind's own latest answers (a third, at least 5) - all kinds in one
    # run (other kinds' answers barely change a kind's nearest matches) - and score them again.
    $dropAll = New-Object 'System.Collections.Generic.HashSet[string]'; $dropN = @{}
    foreach ($g in @($answers.GetEnumerator() | Where-Object { $_.Value.label -ne 'Unsure' -and $_.Value.bits } | Group-Object { [string]$_.Value.label })) {
        $mine = @($g.Group | Sort-Object { [long](Get-PantheonValue $_.Value 'at' 0) }, { [string]$_.Key } -Descending)
        $take = @($mine | Select-Object -First ([Math]::Max(5, [int][Math]::Ceiling($mine.Count / 3))))
        foreach ($kv in $take) { [void]$dropAll.Add([string]$kv.Key) }
        $dropN[$g.Name] = $take.Count
    }
    $prK = Get-PantheonIconPredictions -Root $Root -Drop $dropAll
    $notYet = @()
    foreach ($k in $kinds) {
        $pk = @($pa | Where-Object { $_.Want -eq $k })
        $sw = -1
        if ($pk.Count) { $wk = @(& $mark @($prK | Where-Object { $_.Want -eq $k })); if ($wk.Count) { $sw = @($wk | Where-Object { $_.Right }).Count / $wk.Count } }
        $kr = New-PantheonFieldResult -Field 'Status icons' -Kind $k -Pred $pk -Without $sw -Recordings $script:Baseline.MinRecordings -LatestN $(if ($dropN.ContainsKey($k)) { $dropN[$k] } else { 0 })
        if (-not $pk.Count) { $kr.Why = 'no answers yet' }
        if (-not $kr.AtBaseline) { $notYet += $k }
        $fields.Add($kr)
    }
    if ($notYet.Count) { $iconField.AtBaseline = $false; $iconField.Why = (@($iconField.Why, ('kinds not at baseline: ' + ($notYet -join ', '))) | Where-Object { $_ }) -join '; ' }
    # Damage numbers (DPS audit answers).
    $ns = Measure-PantheonNumberScore -Root $Root
    $np = @(for ($i = 0; $i -lt $ns.Numbers; $i++) { [pscustomobject]@{ Right = ($i -lt $ns.BothRight); Confident = $false } })
    $nr = New-PantheonFieldResult -Field 'Damage numbers' -Pred $np
    if (-not $ns.Numbers) { $nr.Why = 'no answers yet (OCR audit)' }
    $fields.Add($nr)
    # Text in any picture (OCR audit): how often OCR read a text box as the owner says it is.
    $ts = Measure-PantheonTextScore -Root $Root
    $tr = New-PantheonFieldResult -Field 'Text (OCR)' -Pred @($ts.Pred)
    if (-not $ts.Boxes) { $tr.Why = 'no answers yet (OCR audit, text pictures)' }
    try { $oq = Measure-PantheonOcrQuality -Root $Root -NoPictures; if ($oq -and $oq.Read) { $tr | Add-Member -NotePropertyName CharErrors -NotePropertyValue $oq.Cer } } catch { }
    $fields.Add($tr)
    # The context watcher: which screen (labelled samples, across recordings, per kind 10 answers).
    $sp = @(Get-PantheonScreenPredictions -Root $Root)
    $sm = @($sp | ForEach-Object { [pscustomobject]@{ Want = $_.Want; Rec = $_.Rec; Right = ($_.Got -eq $_.Want); Confident = $_.Confident } })
    $sl = Get-PantheonScreenReviews -Root $Root
    $latestS = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($kv in @($sl.GetEnumerator() | Sort-Object { [long](Get-PantheonValue $_.Value 'at' 0) } -Descending | Select-Object -First $script:Baseline.Latest)) { [void]$latestS.Add([string]$kv.Key) }
    $swS = -1; if ($sm.Count) { $spw = @(Get-PantheonScreenPredictions -Root $Root -Drop $latestS); $w = @($spw | Where-Object { $_.Got -eq $_.Want }).Count; $swS = if ($spw.Count) { $w / $spw.Count } else { 0 } }
    $scr = New-PantheonFieldResult -Field 'Context watcher (which screen)' -Pred $sm -Without $swS
    if (-not $sm.Count) { $scr.Why = 'no labelled screens yet (Screens tab)' }
    $hinted = @($sp | Where-Object { $_.Hint })
    $scr | Add-Member -NotePropertyName HintRight -NotePropertyValue $(if ($hinted.Count) { [Math]::Round(@($hinted | Where-Object { $_.Hint -eq $_.Want }).Count / $hinted.Count, 3) } else { $null })
    $fields.Add($scr)
    $groupRight = @($sp | Where-Object { $_.Got -and (Get-PantheonScreenGroup $_.Got) -eq (Get-PantheonScreenGroup $_.Want) }).Count
    if ($sm.Count) {
        $vp = @(Get-PantheonScreenPredictions -Root $Root -Split visits)
        $scr | Add-Member -NotePropertyName VisitScore -NotePropertyValue $(if ($vp.Count) { [Math]::Round(@($vp | Where-Object { $_.Got -eq $_.Want }).Count / $vp.Count, 4) } else { $null })
        $scr | Add-Member -NotePropertyName VisitGroupScore -NotePropertyValue $(if ($vp.Count) { [Math]::Round(@($vp | Where-Object { $_.Got -and (Get-PantheonScreenGroup $_.Got) -eq (Get-PantheonScreenGroup $_.Want) }).Count / $vp.Count, 4) } else { $null })
    }
    $scr | Add-Member -NotePropertyName GroupScore -NotePropertyValue $(if ($sp.Count) { [Math]::Round($groupRight / $sp.Count, 4) } else { $null })
    $notS = @()
    foreach ($k in @($sm | ForEach-Object { $_.Want } | Sort-Object -Unique)) {
        $pk = @($sm | Where-Object { $_.Want -eq $k })
        $kr = New-PantheonFieldResult -Field 'Context watcher (which screen)' -Kind $k -Pred $pk -Recordings $script:Baseline.MinRecordings
        if (-not $pk.Count) { $kr.Why = 'no labelled screens yet' }
        if (-not $kr.AtBaseline) { $notS += $k }
        $fields.Add($kr)
    }
    if ($notS.Count -and $sm.Count) { $scr.AtBaseline = $false; $scr.Why = (@($scr.Why, ('kinds not at baseline: ' + ($notS -join ', '))) | Where-Object { $_ }) -join '; ' }
    # Fields of the plan with nothing to measure yet.
    $h1 = $null; try { $h1 = Measure-PantheonInvigorationReader -Root $Root } catch { }
    if ($h1 -and $h1.Shots) {
        $hr = New-PantheonFieldResult -Field 'H1 Invigoration offers' -Pred @($h1.Pred)
        $hr | Add-Member -NotePropertyName Screenshots -NotePropertyValue $h1.Shots; $hr | Add-Member -NotePropertyName AllFieldsRight -NotePropertyValue $h1.AllRight
        $fields.Add($hr)
    } else { $fields.Add([pscustomobject][ordered]@{ Field = 'H1 Invigoration offers'; Kind = ''; Tested = 0; Right = 0; Score = 0; Low = 0; High = 1; Target = (Get-PantheonFieldTarget 'H1 Invigoration offers'); Needed = -1; CannotReach = $false; Recordings = 0; Confident = 0; ConfidentRight = 0; LatestMoved = $null; AtBaseline = $false; Why = 'no gold screenshots yet (Readers tab)' }) }
    # (wave G, 2026-12-18) H4 and H5 on their gold sets, once they have labelled screenshots.
    $later = @()
    foreach ($hx in @(@('relic', 'H4 Relic rewards'), @('riven', 'H5 Riven'))) {
        $hm = $null; try { $hm = Measure-PantheonScreenReader -Root $Root -Reader $hx[0] } catch { }
        if ($hm -and $hm.Shots) {
            $hr2 = New-PantheonFieldResult -Field $hx[1] -Pred @($hm.Pred)
            $hr2 | Add-Member -NotePropertyName Screenshots -NotePropertyValue $hm.Shots; $hr2 | Add-Member -NotePropertyName AllFieldsRight -NotePropertyValue $hm.AllRight
            $fields.Add($hr2)
        } else { $later += $hx[1] }
    }
    foreach ($f in @(@('H2 Arsenal panel') + @($later | Where-Object { $_ -eq 'H4 Relic rewards' }) + @('H6 Mission results') + @($later | Where-Object { $_ -eq 'H5 Riven' }) + @('H3 Mod screen', 'Enemy name and level', 'Bar layers and fill', 'Armour integrity icon', 'Weapon and magazine', 'Map arrow'))) {
        $fields.Add([pscustomobject][ordered]@{ Field = $f; Kind = ''; Tested = 0; Right = 0; Score = 0; Low = 0; High = 1; Target = (Get-PantheonFieldTarget $f); Needed = -1; CannotReach = $false; Recordings = 0; Confident = 0; ConfidentRight = 0; LatestMoved = $null; AtBaseline = $false; Why = 'no test set yet' })
    }
    $run = [pscustomobject][ordered]@{ At = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); Readers = (Get-PantheonCheckRules); Fields = $fields.ToArray()
        IconCalibration = @(Get-PantheonCalibration -Pred $pa -Step 4 -Max 64)
        ScreenCalibration = @(Get-PantheonCalibration -Pred @($sp | ForEach-Object { [pscustomobject]@{ Distance = $_.Distance; Right = ($_.Got -eq $_.Want) } }) -Step 2 -Max 40) }
    if ($Save) {
        $ds = Get-PantheonDatasetFolder -Root $Root
        $body = [ordered]@{ readers = $run.Readers; fields = @($fields | Where-Object { $_.Tested } | ForEach-Object { [ordered]@{ field = $_.Field; kind = $_.Kind; tested = $_.Tested; score = $_.Score; low = $_.Low; confident = $_.Confident; confidentRight = $_.ConfidentRight; baseline = $_.AtBaseline } }) }
        $key = ConvertTo-Json $body -Depth 4 -Compress
        $last = @(Get-PantheonScoreHistory -Root $Root) | Select-Object -Last 1
        $lastKey = if ($last) { ConvertTo-Json ([ordered]@{ readers = $last.readers; fields = $last.fields }) -Depth 4 -Compress } else { '' }
        if ($key -ne $lastKey) {
            # Only when something changed (new answers, readers or rules), so the history stays a list of real changes.
            $line = [ordered]@{ at = $run.At; readers = $body.readers; fields = $body.fields }
            [System.IO.File]::AppendAllText((Join-Path $ds 'scores.jsonl'), (ConvertTo-Json $line -Depth 4 -Compress) + "`n", $script:Utf8)
            $run | Add-Member -NotePropertyName Saved -NotePropertyValue $true
        }
    }
    return $run
}

function Get-PantheonReadersCached {
    # The benchmark (and the icon score), reused from dataset\benchmark-cache.json while nothing it depends on changed:
    # the readers, the answer files, and each recording's glyphs, screens and numbers lists. -Save as Measure-PantheonReaders.
    param([string]$Root, [switch]$Save)
    $parts = New-Object System.Collections.Generic.List[string]
    $parts.Add((Get-PantheonCheckRules))
    foreach ($f in 'reviewed-glyphs.json', 'screen-reviews.json', 'number-reviews.json', 'screen-kinds.json', 'text-reviews.json', 'sample-screens.json', 'readers\invigoration\gold\labels.json') { $fp = Join-Path $Root $f; if (Test-Path -LiteralPath $fp) { $fi = Get-Item -LiteralPath $fp; $parts.Add($f + $fi.Length + '@' + $fi.LastWriteTimeUtc.Ticks) } }
    if (Test-Path -LiteralPath $Root) {
        foreach ($d in @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' })) {
            foreach ($f in 'glyphs.jsonl', 'screens.jsonl', 'numbers.jsonl', 'text.jsonl') { $fp = Join-Path $d.FullName $f; if (Test-Path -LiteralPath $fp) { $fi = Get-Item -LiteralPath $fp; $parts.Add($d.Name + $f + $fi.Length + '@' + $fi.LastWriteTimeUtc.Ticks) } }
        }
    }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $key = -join ($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($parts -join '|')) | Select-Object -First 12 | ForEach-Object { $_.ToString('x2') })
    $ds = Get-PantheonDatasetFolder -Root $Root
    $cf = Join-Path $ds 'benchmark-cache.json'
    if (Test-Path -LiteralPath $cf) {
        try { $c = [System.IO.File]::ReadAllText($cf) | ConvertFrom-Json; if ($c.key -eq $key) { $c.run | Add-Member -NotePropertyName FromCache -NotePropertyValue $true -Force; return $c.run } } catch { }
    }
    $run = Measure-PantheonReaders -Root $Root -Save:$Save
    $run | Add-Member -NotePropertyName IconScore -NotePropertyValue (Measure-PantheonIconScore -Root $Root) -Force
    try { [System.IO.File]::WriteAllText($cf, (ConvertTo-Json ([ordered]@{ key = $key; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); run = $run }) -Depth 6 -Compress), $script:Utf8) } catch { }
    return $run
}

function Get-PantheonReadersLast {
    # The last benchmark worked out (even if answers changed since), read at once from the cache - for showing a tab
    # straight away while the benchmark is worked out again in the background. $null when there is none yet.
    param([string]$Root)
    $cf = Join-Path $Root 'dataset\benchmark-cache.json'
    if (-not (Test-Path -LiteralPath $cf)) { return $null }
    try { $c = [System.IO.File]::ReadAllText($cf) | ConvertFrom-Json; return $c.run } catch { return $null }
}

function Get-PantheonScoreHistory {
    # Earlier benchmark runs (scores.jsonl), oldest first.
    param([string]$Root)
    $p = Join-Path $Root 'dataset\scores.jsonl'
    if (-not (Test-Path -LiteralPath $p)) { return @() }
    return @([System.IO.File]::ReadLines($p) | Where-Object { $_ } | ForEach-Object { try { ConvertFrom-Json $_ } catch { } })
}

function Get-PantheonReviewQueue {
    # The icons worth the owner's time (plan 15, owner 2026-11-21): an icon is kept for review when its confidence (how
    # often matches that close were right) is at or below its guessed kind's threshold (how often the trainer is right
    # on that kind, at most 95%; kinds not measured yet: always). The rest are accepted without asking - still listed
    # under 'Accepted without asking' - and 1 in 20 of them comes back as a spot check. Order: guesses least confident
    # first, then shapes not recognised (nearest a known icon first, walls and text last), then guesses of kinds the
    # reader cannot reach by answers (it needs work first). A batch of at most $Batch.
    param($Glyphs, $Run, [int]$Batch = 30, [int]$SpotEvery = 20)
    $cal = if ($Run -and $Run.PSObject.Properties['IconCalibration']) { $Run.IconCalibration } else { $null }
    $open = @($Glyphs | Where-Object { -not $_.Reviewed })
    $review = New-Object System.Collections.Generic.List[object]; $auto = New-Object System.Collections.Generic.List[object]
    $info = @{}
    $needWork = @(if ($Run) { $Run.Fields | Where-Object { $_.Field -eq 'Status icons' -and $_.Kind -and $_.PSObject.Properties['CannotReach'] -and $_.CannotReach } | ForEach-Object { [string]$_.Kind } })
    foreach ($g in $open) {
        $k = if ($g.Guess -eq '?') { '' } elseif ($g.Guess -eq 'PlateMark') { 'Not a status' } else { [string]$g.Guess }
        $conf = if ($k) { Get-PantheonConfidence -Calibration $cal -Distance $g.Distance } else { 0.0 }
        $thr = Get-PantheonKindThreshold -Run $Run -Field 'Status icons' -Kind $k
        $info[[string]$g.Id] = [pscustomobject]@{ Confidence = $conf; Threshold = $thr; Kind = $k }
        if (-not $k -or (Test-PantheonNeedsReview -Confidence $conf -Threshold $thr)) { $review.Add([pscustomobject]@{ G = $g; R = $(if (-not $k) { 1 } elseif ($needWork -contains $k) { 2 } else { 0 }); C = $conf }) } else { $auto.Add($g) }
    }
    $want = @($review | Sort-Object R, C, @{ Expression = { $_.G.Distance } } | ForEach-Object { $_.G })
    $spots = @(); if ($auto.Count) { $n = [Math]::Max(1, [int][Math]::Floor($auto.Count / $SpotEvery)); $spots = @($auto | Get-Random -Count ([Math]::Min($n, $auto.Count)) -SetSeed 133) }
    $ask = @($want | Select-Object -First ([Math]::Max(0, $Batch - $spots.Count)))
    return [pscustomobject]@{ Ask = $ask; Spot = $spots; Later = $want.Count - $ask.Count; Skipped = $auto.Count - $spots.Count; Review = $want; Auto = $auto.ToArray(); Info = $info
        KindsAtBaseline = @($Run.Fields | Where-Object { $_.Field -eq 'Status icons' -and $_.Kind -and $_.AtBaseline } | ForEach-Object { $_.Kind }); KindsNeedWork = $needWork }
}

# ---------- Context watcher (plan 15, phase P3) ----------
# Always on in the finished app, light: about once a second a 48x27 grey picture of the game window is matched against
# the owner's labelled screens (nearest example; example tables only, C7), helped by hints from EE.log (the interface
# screen that took input, the mission state). In the trainer it also keeps a small picture of each new screen
# (screens\<t>.png, screens.jsonl) for the owner to label in one click (Screens tab).

# The screens (trainer\learned\screen-kinds.json, plus the owner's additions in screen-kinds.json in the trainer folder);
# 'Group: sub-screen' names. Older label names are read through 'aliases'.
$script:ScreenKinds = @(); $script:ScreenAliases = @{}
try {
    $sk = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'learned\screen-kinds.json')) | ConvertFrom-Json
    $script:ScreenKinds = @($sk.screens | ForEach-Object { [string]$_ })
    foreach ($pr in $sk.aliases.PSObject.Properties) { $script:ScreenAliases[$pr.Name] = [string]$pr.Value }
} catch { $script:ScreenKinds = @('In a mission', 'Arsenal', 'Helminth', 'Riven', 'Relic rewards', 'Mission results', 'Navigation', 'Loading', 'Other menu') }
$script:Baseline.ScreenConfident = 12.0   # mean grey difference (0-255) to the nearest example
$script:Baseline.ScreenChange = 18.0      # a new screen when the picture differs this much from the last sample

function Get-PantheonScreenKinds {
    # Every screen the watcher knows: the built-in list, then the owner's own (added in the Screens tab).
    param([string]$Root = '')
    $all = New-Object System.Collections.Generic.List[string]
    foreach ($k in $script:ScreenKinds) { $all.Add($k) }
    if ($Root) {
        $p = Join-Path $Root 'screen-kinds.json'
        if (Test-Path -LiteralPath $p) { try { foreach ($k in @(([System.IO.File]::ReadAllText($p) | ConvertFrom-Json).screens)) { if ($k -and -not $all.Contains([string]$k)) { $all.Add([string]$k) } } } catch { } }
    }
    return , $all.ToArray()
}

function Get-PantheonScreenGroup([string]$Kind) { return ($Kind -split ':')[0].Trim() }

function Add-PantheonScreenKind {
    # A screen the owner adds (e.g. 'Codex: Enemies'); kept in screen-kinds.json in the trainer folder.
    param([string]$Root, [string]$Name)
    $n = ($Name -replace '\s+', ' ').Trim()
    if (-not $n -or $n.Length -gt 60 -or $n -match '[\r\n"\\]' -or $n -eq 'Unsure') { throw 'A screen name is 1-60 characters, one line, no quotes or backslashes.' }
    $have = Get-PantheonScreenKinds -Root $Root
    if ($have -contains $n) { return $false }
    $p = Join-Path $Root 'screen-kinds.json'
    $mine = @(); if (Test-Path -LiteralPath $p) { try { $mine = @(([System.IO.File]::ReadAllText($p) | ConvertFrom-Json).screens) } catch { } }
    $mine += $n
    [System.IO.File]::WriteAllText($p, (ConvertTo-Json ([ordered]@{ note = 'Screens the owner added in the Screens tab (on top of trainer/learned/screen-kinds.json).'; screens = @($mine) })), $script:Utf8)
    return $true
}

# ---------- The context watcher, three signals (owner 2026-11-22: step 1 of making the trainer serve Pantheon) ----------
# Which screen is this, from three signals that vote: the nearest labelled pictures (48x27 grey thumbnails, the 5
# nearest), what the EE.log interface that took input meant in your labels (ResourceConversion = Helminth...; the
# starting map when not learned yet), and the words on screen (read once with Windows OCR when the screen changes;
# each word votes for the screens it was seen on). Every signal is learned from your labels only (example tables).

$script:ScreenWeights = @{ Thumb = 1.0; Iface = 1.0; Words = 2.5 }   # chosen on the owner's 156 labels (2026-11-22): words are the strongest signal
$script:FrameTimes = @{}

function ConvertTo-PantheonScreenWords([object[]]$Lines) {
    $w = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($l in $Lines) { foreach ($x in (([string]$l) -split '[^\p{L}]+')) { if ($x.Length -ge 3) { [void]$w.Add($x.ToLowerInvariant()) } } }
    return , @($w)
}

function Get-PantheonScreenFramePath {
    # The whole frame a screen picture was taken from: the dataset's reserve frame, or the recording's saved frame
    # within 1.5 s; else the small preview.
    param([string]$Root, $Sample)
    if ($Sample.Source -eq 'reserve') { $p = Join-Path $Root ('dataset\reserve\' + $Sample.Rec + '\' + $Sample.T + '.png'); if (Test-Path -LiteralPath $p) { return $p } }
    $fd = Join-Path $Root ($Sample.Rec + '\frames')
    if (Test-Path -LiteralPath $fd) {
        if (-not $script:FrameTimes.ContainsKey($fd)) { $script:FrameTimes[$fd] = @(Get-ChildItem -LiteralPath $fd -Filter *.png | ForEach-Object { $t = 0L; if ([long]::TryParse($_.BaseName, [ref]$t)) { $t } } | Sort-Object) }
        $best = $null; $bd = 1501
        foreach ($t in $script:FrameTimes[$fd]) { $d = [Math]::Abs($t - $Sample.T); if ($d -lt $bd) { $bd = $d; $best = $t } }
        if ($best) { return (Join-Path $fd ([string]$best + '.png')) }
    }
    return $Sample.Image
}

function Get-PantheonScreenWordMap {
    # Words on screen by picture: those read with the picture (live) and those read later (screen-words.json).
    param([string]$Root, $Samples)
    $map = Get-PantheonScreenWordCache -Root $Root
    foreach ($x in $Samples) { if ($x.PSObject.Properties['Words'] -and @($x.Words).Count) { $map[[string]$x.Id] = @($x.Words) } }
    return $map
}

function Get-PantheonScreenWordCache {
    param([string]$Root)
    $map = @{}
    $p = Join-Path $Root 'screen-words.json'
    if (-not (Test-Path -LiteralPath $p)) { return $map }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json; foreach ($pr in $j.words.PSObject.Properties) { $map[$pr.Name] = @($pr.Value | ForEach-Object { [string]$_ }) } } catch { }
    return $map
}

function Update-PantheonScreenWords {
    # Reads the words on screen for screen pictures that have none yet (Windows OCR of the whole frame, about 0.4 s
    # each) and keeps them in screen-words.json. -Max limits how many are read in one call. Returns how many were read.
    param([string]$Root, $Samples = $null, [int]$Max = 100000)
    if ($null -eq $Samples) { $Samples = @(Get-PantheonScreenSamples -Root $Root) }
    $cache = Get-PantheonScreenWordCache -Root $Root
    $n = 0
    foreach ($x in $Samples) {
        if ($n -ge $Max) { break }
        if ($cache.ContainsKey([string]$x.Id) -or ($x.PSObject.Properties['Words'] -and @($x.Words).Count)) { continue }
        $p = Get-PantheonScreenFramePath -Root $Root -Sample $x
        $words = @()
        if ($p -and (Test-Path -LiteralPath $p)) { $b = $null; try { $b = Read-PantheonBitmapCopy -Path $p; $words = ConvertTo-PantheonScreenWords @(Read-PantheonOcrLines -Bitmap $b | ForEach-Object { $_.Text }) } catch { } finally { if ($b) { $b.Dispose() } } }
        $cache[[string]$x.Id] = @($words); $n++
    }
    if ($n) {
        $o = [ordered]@{}; foreach ($k in @($cache.Keys | Sort-Object)) { $o[$k] = @($cache[$k]) }
        [System.IO.File]::WriteAllText((Join-Path $Root 'screen-words.json'), (ConvertTo-Json ([ordered]@{ note = 'Words on screen for each screen picture (Windows OCR of the whole frame), for the context watcher.'; words = $o }) -Depth 4 -Compress), $script:Utf8)
    }
    return $n
}

function New-PantheonScreenModel {
    # The watcher's example tables from labelled screen pictures, without one recording ($ExcludeRec) or some
    # pictures ($Drop: ids) - for fair scores. $Words: id -> words (Get-PantheonScreenWordCache).
    param($Samples, $Words, [string]$ExcludeRec = '', $Drop = $null, [string]$Root = '')
    $use = @($Samples | Where-Object { $_.Reviewed -and $_.Label -and $_.Label -ne 'Unsure' -and -not ($ExcludeRec -and $_.Rec -eq $ExcludeRec) -and -not ($Drop -and $Drop.Contains([string]$_.Id)) })
    $sigs = New-Object 'System.Collections.Generic.List[byte[]]'; $labels = New-Object System.Collections.Generic.List[string]; $ids = New-Object System.Collections.Generic.List[string]
    $iface = @{}; $word = @{}; $wordTotal = @{}
    foreach ($x in $use) {
        if ($x.Sig) { $sigs.Add([Convert]::FromBase64String($x.Sig)); $labels.Add($x.Label); $ids.Add([string]$x.Id) }
        if ($x.Iface) { if (-not $iface.ContainsKey($x.Iface)) { $iface[$x.Iface] = @{} }; $iface[$x.Iface][$x.Label] = 1 + [int](Get-PantheonValue $iface[$x.Iface] $x.Label 0) }
        if ($Words -and $Words.ContainsKey([string]$x.Id)) { foreach ($w in $Words[[string]$x.Id]) { if (-not $word.ContainsKey($w)) { $word[$w] = @{} }; $word[$w][$x.Label] = 1 + [int](Get-PantheonValue $word[$w] $x.Label 0); $wordTotal[$w] = 1 + [int](Get-PantheonValue $wordTotal $w 0) } }
    }
    return [pscustomobject]@{ Sigs = $sigs; Labels = $labels; Ids = $ids; Iface = $iface; Word = $word; WordTotal = $wordTotal; Starting = (Get-PantheonEeScreens -Root '') }
}

function Find-PantheonScreenCombined {
    # Which screen a picture is, from the three votes (see above). Returns Kind, Share (the winner's share of the
    # votes, 0-1), Distance ((1 - Share) x 40, comparable with the thumbnail distances used before), Confident,
    # From (the signals that agreed) and the separate votes.
    param($Sample, [string[]]$Words = @(), $Model, $Weights = $null, $Skip = $null, $Minus = $null)
    if (-not $Weights) { $Weights = $script:ScreenWeights }
    $Words = @($Words | Where-Object { $_ })
    $score = @{}; $why = @{}
    $add = { param($label, $v, $sig) if ($v -le 0) { return }; $score[$label] = [double](Get-PantheonValue $score $label 0.0) + $v; if (-not $why.ContainsKey($label)) { $why[$label] = @{} }; $why[$label][$sig] = $true }
    $tTop = ''; $eTop = ''; $wTop = ''
    # 1. The nearest pictures: the 5 nearest vote, closer ones more; all count less when even the nearest is far.
    if ($Sample.Sig -and $Model.Sigs.Count) {
        $k = 5 + $(if ($Skip) { $Skip.Count } else { 0 })
        $r = [Pantheon.Vision]::NearestScreens([Convert]::FromBase64String($Sample.Sig), $Model.Sigs, $k)
        $n = [int]($r.Count / 2); $vote = @{}; $tot = 0.0; $taken = 0; $first = -1.0
        for ($i = 0; $i -lt $n -and $taken -lt 5; $i++) {
            if ($Skip -and $Skip.Contains([int]$r[$i])) { continue }
            if ($first -lt 0) { $first = $r[$n + $i] }
            $wgt = 1.0 / (1.0 + $r[$n + $i] / 8.0); $l = $Model.Labels[[int]$r[$i]]; $vote[$l] = [double](Get-PantheonValue $vote $l 0.0) + $wgt; $tot += $wgt; $taken++
        }
        if (-not $taken) { $tot = 1.0; $first = 255.0 }
        $near = [Math]::Max(0.2, [Math]::Min(1.0, (32.0 - $first) / 20.0))
        foreach ($kv in $vote.GetEnumerator()) { & $add $kv.Key ($Weights.Thumb * $near * $kv.Value / $tot) 'picture' }
        if ($vote.Count) { $tTop = @($vote.GetEnumerator() | Sort-Object Value -Descending)[0].Key }
    }
    # 2. The EE.log interface: what it meant in your labels, else the starting map.
    if ($Sample.Iface) {
        $c = @{}
        if ($Model.Iface.ContainsKey($Sample.Iface)) {
            foreach ($kv in $Model.Iface[$Sample.Iface].GetEnumerator()) { $v = $kv.Value - $(if ($Minus -and $Minus.Iface.ContainsKey($Sample.Iface)) { [int](Get-PantheonValue $Minus.Iface[$Sample.Iface] $kv.Key 0) } else { 0 }); if ($v -gt 0) { $c[$kv.Key] = $v } }
        }
        if ($c.Count) {
            $tot = 0; foreach ($v in $c.Values) { $tot += $v }
            $str = [Math]::Min(1.0, $tot / 4.0)
            foreach ($kv in $c.GetEnumerator()) { & $add $kv.Key ($Weights.Iface * $str * $kv.Value / $tot) 'EE.log' }
            $eTop = @($c.GetEnumerator() | Sort-Object Value -Descending)[0].Key
        } elseif ($Model.Starting.ContainsKey($Sample.Iface)) { & $add $Model.Starting[$Sample.Iface] ($Weights.Iface * 0.5) 'EE.log'; $eTop = $Model.Starting[$Sample.Iface] }
    }
    # 3. The words on screen: each known word votes for the screens it was seen on (a word seen on one screen only
    # counts fully); the vote grows with the number of known words, up to 3.
    if ($Words.Count -and $Model.Word.Count) {
        $vote = @{}; $known = 0
        foreach ($w in $Words) {
            if (-not $Model.Word.ContainsKey($w)) { continue }
            $wt = [double]$Model.WordTotal[$w] - $(if ($Minus -and $Minus.WordTotal.ContainsKey($w)) { [double]$Minus.WordTotal[$w] } else { 0 })
            if ($wt -le 0) { continue }
            $known++
            foreach ($kv in $Model.Word[$w].GetEnumerator()) { $v = $kv.Value - $(if ($Minus -and $Minus.Word.ContainsKey($w)) { [int](Get-PantheonValue $Minus.Word[$w] $kv.Key 0) } else { 0 }); if ($v -gt 0) { $vote[$kv.Key] = [double](Get-PantheonValue $vote $kv.Key 0.0) + $v / $wt } }
        }
        if ($known) {
            $tot = 0.0; foreach ($v in $vote.Values) { $tot += $v }
            $str = [Math]::Min(1.0, $known / 3.0)
            foreach ($kv in $vote.GetEnumerator()) { & $add $kv.Key ($Weights.Words * $str * $kv.Value / $tot) 'words on screen' }
            $wTop = @($vote.GetEnumerator() | Sort-Object Value -Descending)[0].Key
        }
    }
    if (-not $score.Count) { return [pscustomobject]@{ Kind = ''; Share = 0.0; Distance = 40.0; Confident = $false; From = ''; Picture = $tTop; Ee = $eTop; Text = $wTop } }
    $all = 0.0; foreach ($v in $score.Values) { $all += $v }
    $top = @($score.GetEnumerator() | Sort-Object Value -Descending)[0]
    $share = [Math]::Round($top.Value / $all, 3)
    return [pscustomobject]@{ Kind = [string]$top.Key; Share = $share; Distance = [Math]::Round((1 - $share) * 40, 1); Confident = ($share -ge 0.7)
        From = (@($why[$top.Key].Keys | Sort-Object) -join ' + '); Picture = $tTop; Ee = $eTop; Text = $wTop }
}

function Add-PantheonScreenModelSample {
    # A newly labelled picture added to the watcher's examples (instead of building them all again).
    param($Model, $Sample, [string]$Label, [string[]]$Words = @())
    if (-not $Label -or $Label -eq 'Unsure') { return }
    if ($Sample.Sig) { $Model.Sigs.Add([Convert]::FromBase64String($Sample.Sig)); $Model.Labels.Add($Label); $Model.Ids.Add([string]$Sample.Id) }
    if ($Sample.Iface) { if (-not $Model.Iface.ContainsKey($Sample.Iface)) { $Model.Iface[$Sample.Iface] = @{} }; $Model.Iface[$Sample.Iface][$Label] = 1 + [int](Get-PantheonValue $Model.Iface[$Sample.Iface] $Label 0) }
    foreach ($w in @($Words | Where-Object { $_ })) { if (-not $Model.Word.ContainsKey($w)) { $Model.Word[$w] = @{} }; $Model.Word[$w][$Label] = 1 + [int](Get-PantheonValue $Model.Word[$w] $Label 0); $Model.WordTotal[$w] = 1 + [int](Get-PantheonValue $Model.WordTotal $w 0) }
}

function Get-PantheonScreenVisits {
    # Your labelled screen pictures grouped into visits: consecutive pictures of one recording with the same label,
    # less than a minute apart. Returns id -> visit number.
    param($Samples)
    $of = @{}; $v = 0
    foreach ($g in @($Samples | Where-Object { $_.Reviewed } | Group-Object Rec)) {
        $prev = $null
        foreach ($x in @($g.Group | Sort-Object T)) {
            if (-not $prev -or $prev.Label -ne $x.Label -or $x.T - $prev.T -gt 60000) { $v++ }
            $of[[string]$x.Id] = $v; $prev = $x
        }
    }
    return $of
}

function Get-PantheonEeScreens {
    # EE.log interface screens (the .swf that took input) -> screen kind: the starting guesses
    # (trainer\learned\ee-screens.json), then what the owner's labels taught (ee-learned.json in the trainer folder,
    # Update-PantheonEeLearned), which wins.
    param([string]$Root = '')
    $p = Join-Path $PSScriptRoot 'learned\ee-screens.json'
    $m = @{}
    if (Test-Path -LiteralPath $p) { try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json; foreach ($pr in $j.screens.PSObject.Properties) { $m[$pr.Name] = [string]$pr.Value } } catch { } }
    if ($Root) {
        $q = Join-Path $Root 'ee-learned.json'
        if (Test-Path -LiteralPath $q) { try { $j = [System.IO.File]::ReadAllText($q) | ConvertFrom-Json; foreach ($pr in $j.screens.PSObject.Properties) { $m[$pr.Name] = [string]$pr.Value.label } } catch { } }
    }
    return $m
}

function Update-PantheonEeLearned {
    # Learns which EE.log interface means which screen from the owner's labels: an interface labelled at least 5 times,
    # 80% or more with one screen, maps to that screen. Writes ee-learned.json; returns the map.
    param([string]$Root, $Samples = $null)
    if ($null -eq $Samples) { $Samples = @(Get-PantheonScreenSamples -Root $Root) }
    $out = [ordered]@{}
    foreach ($g in @($Samples | Where-Object { $_.Reviewed -and $_.Label -ne 'Unsure' -and $_.Iface } | Group-Object Iface)) {
        $top = @($g.Group | Group-Object Label | Sort-Object Count -Descending)[0]
        if ($g.Count -ge 5 -and $top.Count / $g.Count -ge 0.8) { $out[$g.Name] = [ordered]@{ label = $top.Name; seen = $g.Count; share = [Math]::Round($top.Count / $g.Count, 2) } }
    }
    [System.IO.File]::WriteAllText((Join-Path $Root 'ee-learned.json'), (ConvertTo-Json ([ordered]@{ note = 'EE.log interface -> screen, learned from the owner''s labels (5+ labels, 80%+ one screen). Used for hints, over trainer/learned/ee-screens.json.'; screens = $out }) -Depth 4), $script:Utf8)
    return $out
}

function Get-PantheonCombatTimes {
    # When an enemy's health bar was on screen in a recording (log.jsonl), for telling combat from the rest of a mission.
    param([string]$Dir)
    $p = Join-Path $Dir 'log.jsonl'
    $out = New-Object System.Collections.Generic.List[long]
    if (-not (Test-Path -LiteralPath $p)) { return , $out.ToArray() }
    foreach ($l in [System.IO.File]::ReadLines($p)) { if ($l.Contains('"bar":true') -and $l -match '"t":(\d+)') { $out.Add([long]$Matches[1]) } }
    return , $out.ToArray()
}

function Get-PantheonScreenGuess {
    # The pre-filled answer for a screen picture: the watcher's sure match, else EE.log (what the owner's labels taught,
    # or the starting map; 'In a mission' while a mission runs), else the watcher's nearest example; In a mission
    # becomes In a mission: Combat when an enemy bar was on screen within 1.5 s. Returns Kind and From.
    param($Sample, $EeMap, [long[]]$CombatTimes = @())
    $k = ''; $from = ''
    if ($Sample.PSObject.Properties['GuessFrom'] -and $Sample.Guess) { $k = $Sample.Guess; $from = 'watcher, ' + $(if ($Sample.Distance -le $script:Baseline.ScreenConfident) { 'sure' } else { 'unsure' }) + ': ' + $Sample.GuessFrom }
    elseif ($Sample.Guess -and $Sample.Distance -le $script:Baseline.ScreenConfident) { $k = $Sample.Guess; $from = 'watcher, sure' }
    elseif ($Sample.Iface -and $EeMap -and $EeMap.ContainsKey($Sample.Iface)) { $k = $EeMap[$Sample.Iface]; $from = 'EE.log' }
    elseif ($Sample.Mission -eq 'SS_STARTED') { $k = 'In a mission'; $from = 'EE.log' }
    elseif ($Sample.Hint) { $k = $Sample.Hint; $from = 'EE.log' }
    elseif ($Sample.Guess) { $k = $Sample.Guess; $from = 'watcher, unsure' }
    if ($k -eq 'In a mission' -and $CombatTimes.Count) {
        foreach ($c in $CombatTimes) { if ([Math]::Abs($c - $Sample.T) -le 1500) { $k = 'In a mission: Combat'; $from += ' + enemy bar'; break } }
    }
    return [pscustomobject]@{ Kind = $k; From = $from }
}

function Get-PantheonScreenRuns {
    # Consecutive unlabelled screen pictures of one recording that show the same screen form a run, labelled once:
    # next to each other in time (within 45 s) and either alike (a 48x27 difference under 14) or with the same pre-filled
    # guess ($GuessOf: id -> screen). Returns runs: Id (the first picture), Members (ids), T0, T1.
    param([object[]]$Samples, $GuessOf = @{})
    $runs = New-Object System.Collections.Generic.List[object]
    foreach ($g in @($Samples | Where-Object { -not $_.Reviewed } | Group-Object Rec)) {
        $cur = $null; $prev = $null
        foreach ($x in @($g.Group | Sort-Object T)) {
            $same = $false
            if ($cur -and $prev -and $x.T - $prev.T -le 45000) {
                $gx = [string]$GuessOf[$x.Id]; $gp = [string]$GuessOf[$prev.Id]
                if ($gx -and $gx -eq $gp) { $same = $true }
                elseif ($x.Sig -and $prev.Sig) { $same = [Pantheon.Vision]::ThumbDiff([Convert]::FromBase64String($x.Sig), [Convert]::FromBase64String($prev.Sig)) -lt 14 }
            }
            if ($same) { $cur.Members.Add($x.Id); $cur.T1 = $x.T }
            else { $cur = [pscustomobject]@{ Id = $x.Id; Members = (New-Object System.Collections.Generic.List[string]); T0 = $x.T; T1 = $x.T }; $cur.Members.Add($x.Id); $runs.Add($cur) }
            $prev = $x
        }
    }
    return , $runs.ToArray()
}



function New-PantheonEeTail {
    # Follows EE.log from its current end (read-only, shared). $Path: default %LOCALAPPDATA%\Warframe\EE.log.
    param([string]$Path = '', [string]$Root = '')
    if (-not $Path) { $Path = Join-Path $env:LOCALAPPDATA 'Warframe\EE.log' }
    $len = if (Test-Path -LiteralPath $Path) { (Get-Item -LiteralPath $Path).Length } else { 0L }
    return @{ Path = $Path; Pos = [long]$len; Iface = ''; IfaceAt = 0L; Mission = ''; Map = (Get-PantheonEeScreens -Root $Root); Rest = '' }
}

function Read-PantheonEeTail {
    # Reads what EE.log gained since the last call and updates the interface screen in front and the mission state.
    param($Tail, [long]$Now)
    if (-not (Test-Path -LiteralPath $Tail.Path)) { return }
    try {
        $fs = New-Object System.IO.FileStream($Tail.Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]'ReadWrite, Delete')
        try {
            if ($fs.Length -lt $Tail.Pos) { $Tail.Pos = 0; $Tail.Rest = '' }   # a new game session started a new log
            if ($fs.Length -eq $Tail.Pos) { return }
            $n = [int][Math]::Min(4MB, $fs.Length - $Tail.Pos)
            [void]$fs.Seek($Tail.Pos, 'Begin'); $buf = New-Object byte[] $n; $got = $fs.Read($buf, 0, $n); $Tail.Pos += $got
            $text = $Tail.Rest + [System.Text.Encoding]::UTF8.GetString($buf, 0, $got)
        } finally { $fs.Dispose() }
    } catch { return }
    $cut = $text.LastIndexOf("`n"); if ($cut -lt 0) { $Tail.Rest = $text; return }
    $Tail.Rest = $text.Substring($cut + 1)
    foreach ($m in [regex]::Matches($text.Substring(0, $cut), '(Unsubscribing|Subscribing) for /Lotus/Interface/([A-Za-z0-9_/]+)\.swf|changing state from \w+ to (\w+)')) {
        if ($m.Groups[3].Success) { $Tail.Mission = $m.Groups[3].Value; continue }
        # The log never says a screen closed for good; the last interface that took input is the one in front.
        $name = Split-Path $m.Groups[2].Value -Leaf
        if ($m.Groups[1].Value -eq 'Subscribing') { $Tail.Iface = $name; $Tail.IfaceAt = $Now } elseif ($Tail.Iface -eq $name) { $Tail.Iface = ''; $Tail.IfaceAt = $Now }
    }
}

function Get-PantheonEeHint {
    # The screen EE.log suggests now: the interface screen that last took input (if it maps to a kind), else 'In a mission'
    # while the mission is running. '' when it says nothing.
    param($Tail)
    if (-not $Tail) { return '' }
    if ($Tail.Iface -and $Tail.Map.ContainsKey($Tail.Iface)) { return $Tail.Map[$Tail.Iface] }
    if ($Tail.Mission -eq 'SS_STARTED') { return 'In a mission' }
    return ''
}

function ConvertTo-PantheonScreenSig([string]$B64) { , [Convert]::FromBase64String($B64) }

function Get-PantheonScreenReviews {
    param([string]$Root)
    $p = Join-Path $Root 'screen-reviews.json'
    $map = @{}
    if (-not (Test-Path -LiteralPath $p)) { return $map }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { return $map }
    foreach ($pr in $j.reviews.PSObject.Properties) {
        $v = $pr.Value
        if ($script:ScreenAliases.ContainsKey([string]$v.label)) { $v = [pscustomobject]@{ label = $script:ScreenAliases[[string]$v.label]; at = $v.at } }
        $map[$pr.Name] = $v
    }
    return $map
}

function Save-PantheonScreenReview {
    # The owner's answers: which screen a sample shows (a kind, or 'Unsure'). -Items: Id and Label.
    param([string]$Root, [object[]]$Items)
    $map = Get-PantheonScreenReviews -Root $Root
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); $kinds = $null
    foreach ($it in $Items) {
        if ($null -eq $kinds) { $kinds = Get-PantheonScreenKinds -Root $Root }
        if ($kinds -notcontains [string]$it.Label -and $it.Label -ne 'Unsure') { throw ('Unknown screen: ' + $it.Label) }
        $map[[string]$it.Id] = [ordered]@{ label = [string]$it.Label; at = $now }
    }
    if (-not (Test-Path -LiteralPath $Root)) { [void](New-Item -ItemType Directory -Path $Root -Force) }
    $tmp = Join-Path $Root 'screen-reviews.json.tmp'
    [System.IO.File]::WriteAllText($tmp, (ConvertTo-Json ([ordered]@{ version = 1; note = 'The owner''s labels of which screen a sample shows (Screens tab).'; reviews = $map }) -Depth 4), $script:Utf8)
    Move-Item -LiteralPath $tmp -Destination (Join-Path $Root 'screen-reviews.json') -Force
}

function Get-PantheonScreenSamples {
    # Every screen sample in the recordings (screens.jsonl), with the owner's label if any.
    param([string]$Root, $Reviews = $null)
    if ($null -eq $Reviews) { $Reviews = Get-PantheonScreenReviews -Root $Root }
    $out = New-Object System.Collections.Generic.List[object]
    if (-not (Test-Path -LiteralPath $Root)) { return }
    foreach ($d in @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' } | Sort-Object Name)) {
        $p = Join-Path $d.FullName 'screens.jsonl'
        if (-not (Test-Path -LiteralPath $p)) { continue }
        foreach ($l in [System.IO.File]::ReadLines($p)) {
            if (-not $l) { continue }
            try { $j = ConvertFrom-Json $l } catch { continue }
            $rv = $Reviews[[string]$j.id]
            $jp = $j.PSObject.Properties
            $out.Add([pscustomobject]@{ Id = [string]$j.id; Rec = $d.Name; T = [long]$j.t; Image = (Join-Path $d.FullName $j.file); Sig = [string]$j.sig
                Iface = $(if ($jp['iface']) { [string]$j.iface } else { '' }); Mission = $(if ($jp['mission']) { [string]$j.mission } else { '' })
                Words = $(if ($jp['words']) { @($j.words | ForEach-Object { [string]$_ }) } else { @() })
                Guess = [string]$j.guess; Distance = [double]$j.distance; Hint = [string]$j.hint; Source = [string](Get-PantheonValue $j 'source' 'recording')
                Label = $(if ($rv) { [string]$rv.label } else { $null }); Reviewed = [bool]$rv })
        }
    }
    return $out.ToArray()
}

function Get-PantheonScreenExamples {
    # The labelled screens as an example table (kinds only, 'Unsure' left out), optionally without one recording's.
    param($Samples, [string]$Exclude = '', $Drop = $null)
    $sigs = New-Object 'System.Collections.Generic.List[byte[]]'; $labels = New-Object System.Collections.Generic.List[string]
    foreach ($s in $Samples) {
        if (-not $s.Reviewed -or $s.Label -eq 'Unsure' -or -not $s.Sig) { continue }
        if ($Exclude -and $s.Rec -eq $Exclude) { continue }
        if ($Drop -and $Drop.Contains($s.Id)) { continue }
        $sigs.Add([Convert]::FromBase64String($s.Sig)); $labels.Add($s.Label)
    }
    return [pscustomobject]@{ Sigs = $sigs; Labels = $labels }
}

function Find-PantheonScreen {
    # Which screen a picture shows: the nearest labelled example; confident when it is close. With no confident match,
    # EE.log's hint is used if there is one. Returns Kind ('' when unknown), Distance, Confident, From ('example',
    # 'hint', '').
    param([byte[]]$Sig, $Examples, [string]$Hint = '')
    $kind = ''; $dist = 255.0
    if ($Examples -and $Examples.Sigs.Count) { $r = [Pantheon.Vision]::NearestScreen($Sig, $Examples.Sigs); if ($r[0] -ge 0) { $kind = $Examples.Labels[[int]$r[0]]; $dist = $r[1] } }
    if ($kind -and $dist -le $script:Baseline.ScreenConfident) { return [pscustomobject]@{ Kind = $kind; Distance = [Math]::Round($dist, 1); Confident = $true; From = 'example' } }
    if ($Hint) { return [pscustomobject]@{ Kind = $Hint; Distance = [Math]::Round($dist, 1); Confident = $false; From = 'hint' } }
    return [pscustomobject]@{ Kind = $kind; Distance = [Math]::Round($dist, 1); Confident = $false; From = $(if ($kind) { 'example' } else { '' }) }
}

function Test-PantheonCombatScreen([string]$Kind) {
    # Screens where the player deals damage, for damage numbers and the DPS audit (owner): In a mission: Combat and its
    # own sub-screens, and plain In a mission (labels from before Combat existed); not other in-mission sub-screens such
    # as a hacking screen.
    return ($Kind -eq 'In a mission' -or $Kind -eq 'In a mission: Combat' -or $Kind -like 'In a mission: Combat:*')
}

function Test-PantheonInMission {
    # Is this frame in a mission (where damage numbers are sampled)? The context watcher decides when it is sure or EE.log
    # gives a hint; otherwise the combat HUD or an enemy bar on screen.
    param($Screen, $Bar, [System.Drawing.Bitmap]$Bitmap)
    if ($Screen -and $Screen.Kind -and ($Screen.Confident -or $Screen.From -eq 'hint')) { return (Test-PantheonCombatScreen $Screen.Kind) }
    if ($Bar -and $Bar.Found) { return $true }
    return ([Pantheon.Vision]::ScreenSignals($Bitmap))[0] -ge 200
}

function Get-PantheonScreenTimeline {
    # A recording's screens over time, from its screen samples: the owner's label, else the watcher's guess when it was
    # sure, else EE.log's hint. Sorted by time; T and Kind ('' when nothing is known).
    param([string]$Dir, $Reviews = $null)
    $p = Join-Path $Dir 'screens.jsonl'
    if (-not (Test-Path -LiteralPath $p)) { return @() }
    if ($null -eq $Reviews) { $Reviews = Get-PantheonScreenReviews -Root (Split-Path $Dir -Parent) }
    $out = @(foreach ($l in [System.IO.File]::ReadLines($p)) {
        if (-not $l) { continue }
        try { $j = ConvertFrom-Json $l } catch { continue }
        $rv = $Reviews[[string]$j.id]
        $has = $j.PSObject.Properties
        $kind = if ($rv -and $rv.label -ne 'Unsure') { [string]$rv.label }
            elseif ($j.guess -and [double]$j.distance -le $script:Baseline.ScreenConfident) { [string]$j.guess }
            elseif ($has['hint'] -and $j.hint) { [string]$j.hint } else { '' }
        $src = if ($has['source']) { [string]$j.source } else { 'recording' }
        if ($src -eq 'reserve') { continue }   # pictures added from kept frames are not part of the recording's own timeline
        [pscustomobject]@{ T = [long]$j.t; Kind = $kind; Labelled = [bool]$rv }
    })
    return @($out | Sort-Object T)
}

function Get-PantheonContextAt {
    # The screen at time T: the latest timeline entry at or before T (within 60 s). '' when not known.
    param([object[]]$Timeline, [long]$T)
    $k = ''
    foreach ($e in $Timeline) { if ($e.T -gt $T) { break }; if ($T - $e.T -le 60000) { $k = $e.Kind } else { $k = '' } }
    return $k
}

function Step-PantheonWatcher {
    # One look of the watcher (call about once a second): the screen now, and in the trainer a sample of each new
    # screen (or one every 30 s on the same screen). Returns the result with the time it took.
    param($State, [System.Drawing.Bitmap]$Bitmap, [long]$Now, [bool]$Combat = $false)
    $sw = [Diagnostics.Stopwatch]::StartNew()
    if (-not $State.ContainsKey('Ee')) { $State.Ee = New-PantheonEeTail -Root $(if ($State.ContainsKey('Root')) { $State.Root } else { '' }); $State.ScreenExamples = $null; $State.LastScreenSig = $null; $State.LastScreenSample = 0L; $State.ScreenSamples = 0; $State.WatcherMs = New-Object System.Collections.Generic.List[double] }
    if ($null -eq $State.ScreenExamples) {
        $all = @(Get-PantheonScreenSamples -Root $State.Root)
        $State.ScreenExamples = Get-PantheonScreenExamples -Samples $all
        $State.ScreenModel = New-PantheonScreenModel -Samples $all -Words (Get-PantheonScreenWordMap -Root $State.Root -Samples $all)
        $State.ScreenWords = @()
    }
    Read-PantheonEeTail -Tail $State.Ee -Now $Now
    $hint = Get-PantheonEeHint -Tail $State.Ee
    $sig = [Pantheon.Vision]::ScreenThumb($Bitmap)
    # Three signals (owner, step 1): the picture, the EE.log interface, and the words on screen - read with OCR only
    # when the screen changes (about 0.4 s), not every second.
    $changed = -not $State.LastScreenSig -or [Pantheon.Vision]::ThumbDiff($sig, $State.LastScreenSig) -ge $script:Baseline.ScreenChange
    if ($changed) { try { $State.ScreenWords = ConvertTo-PantheonScreenWords @(Read-PantheonOcrLines -Bitmap $Bitmap | ForEach-Object { $_.Text }) } catch { $State.ScreenWords = @() } }
    $c = Find-PantheonScreenCombined -Sample ([pscustomobject]@{ Sig = [Convert]::ToBase64String($sig); Iface = [string]$State.Ee.Iface }) -Words @($State.ScreenWords) -Model $State.ScreenModel
    $res = if ($c.Kind) { [pscustomobject]@{ Kind = $c.Kind; Distance = $c.Distance; Confident = $c.Confident; From = $c.From } }
           elseif ($hint) { [pscustomobject]@{ Kind = $hint; Distance = 40.0; Confident = $false; From = 'hint' } }
           else { [pscustomobject]@{ Kind = ''; Distance = 40.0; Confident = $false; From = '' } }
    # An enemy bar on screen in a mission: combat (owner: combat is In a mission: Combat).
    if ($Combat -and $res.Kind -eq 'In a mission') { $res.Kind = 'In a mission: Combat' }
    $ms = $sw.Elapsed.TotalMilliseconds
    $State.WatcherMs.Add($ms)
    if ($State.ContainsKey('Dir') -and $State.Dir -and $State.ScreenSamples -lt 600 -and ($changed -or $Now - $State.LastScreenSample -ge 30000)) {
        $sd = Join-Path $State.Dir 'screens'; if (-not (Test-Path -LiteralPath $sd)) { [void](New-Item -ItemType Directory -Path $sd -Force) }
        $file = 'screens\' + $Now + '.png'
        [Pantheon.Vision]::SavePreview($Bitmap, (Join-Path $State.Dir $file), 384)
        $line = [ordered]@{ id = $State.Name + '/s' + $Now; t = $Now; file = $file; sig = [Convert]::ToBase64String($sig); guess = $res.Kind; distance = $res.Distance; from = $res.From; hint = $hint; words = @($State.ScreenWords); iface = $State.Ee.Iface; mission = $State.Ee.Mission }
        [System.IO.File]::AppendAllText((Join-Path $State.Dir 'screens.jsonl'), (ConvertTo-Json $line -Compress) + "`n", $script:Utf8)
        $State.LastScreenSig = $sig; $State.LastScreenSample = $Now; $State.ScreenSamples++
    }
    $res | Add-Member -NotePropertyName Ms -NotePropertyValue ([Math]::Round($ms, 2)) -PassThru | Add-Member -NotePropertyName Hint -NotePropertyValue $hint -PassThru
}

function Add-PantheonReserveScreens {
    # Screen samples from the dataset's reserve frames (whole frames kept by an export), so screens can be labelled for
    # recordings made before the watcher. Adds to each recording's screens.jsonl once (source 'reserve').
    param([string]$Root)
    Import-PantheonVision
    $added = 0
    $rd = Join-Path $Root 'dataset\reserve'
    if (-not (Test-Path -LiteralPath $rd)) { return 0 }
    foreach ($d in @(Get-ChildItem -LiteralPath $rd -Directory)) {
        $recDir = Join-Path $Root $d.Name
        if (-not (Test-Path -LiteralPath $recDir)) { continue }
        $have = @{}
        $sj = Join-Path $recDir 'screens.jsonl'
        if (Test-Path -LiteralPath $sj) { foreach ($l in [System.IO.File]::ReadLines($sj)) { if ($l -match '"t":(\d+)') { $have[$Matches[1]] = $true } } }
        $sd = Join-Path $recDir 'screens'; if (-not (Test-Path -LiteralPath $sd)) { [void](New-Item -ItemType Directory -Path $sd -Force) }
        foreach ($f in @(Get-ChildItem -LiteralPath $d.FullName -Filter *.png | Sort-Object Name)) {
            if ($have.ContainsKey($f.BaseName)) { continue }
            $b = New-Object System.Drawing.Bitmap($f.FullName)
            try {
                $sig = [Pantheon.Vision]::ScreenThumb($b)
                $file = 'screens\' + $f.BaseName + '.png'
                [Pantheon.Vision]::SavePreview($b, (Join-Path $recDir $file), 384)
            } finally { $b.Dispose() }
            $line = [ordered]@{ id = $d.Name + '/s' + $f.BaseName; t = [long]$f.BaseName; file = $file; sig = [Convert]::ToBase64String($sig); guess = ''; distance = 255; from = ''; hint = ''; source = 'reserve' }
            [System.IO.File]::AppendAllText($sj, (ConvertTo-Json $line -Compress) + "`n", $script:Utf8)
            $added++
        }
    }
    return $added
}

function Get-PantheonScreenPredictions {
    # Every labelled screen read by the watcher with what the rest taught: -Split recordings (strict: only other
    # recordings, as the benchmark), or visits (other visits of any recording: how it does on a screen visit it has
    # not seen). $Drop: ids left out of what it learns from. Want, Got, Distance, Confident, Hint, and each signal's own
    # answer (Picture, Ee, Text). (One set of examples is built; each group is left out by skipping its pictures and
    # taking away its counts - the same result as building a set per group, much faster: 2026-11-22 audit.)
    param([string]$Root, $Drop = $null, [ValidateSet('recordings', 'visits')][string]$Split = 'recordings', $Weights = $null)
    $samples = @(Get-PantheonScreenSamples -Root $Root)
    $words = Get-PantheonScreenWordMap -Root $Root -Samples $samples
    $out = New-Object System.Collections.Generic.List[object]
    $test = @($samples | Where-Object { $_.Reviewed -and $_.Label -ne 'Unsure' -and $_.Sig })
    $model = New-PantheonScreenModel -Samples $samples -Words $words
    $index = @{}; for ($i = 0; $i -lt $model.Ids.Count; $i++) { $index[$model.Ids[$i]] = $i }
    $learned = @{}; foreach ($x in $samples) { if ($x.Reviewed -and $x.Label -and $x.Label -ne 'Unsure') { $learned[[string]$x.Id] = $x } }
    $ct = @{}
    $combatAt = { param($x) if (-not $ct.ContainsKey($x.Rec)) { $ct[$x.Rec] = Get-PantheonCombatTimes -Dir (Join-Path $Root $x.Rec) }; foreach ($c in $ct[$x.Rec]) { if ([Math]::Abs($c - $x.T) -le 1500) { return $true } }; return $false }
    $groups = if ($Split -eq 'visits') { $vis = Get-PantheonScreenVisits -Samples $samples; @($test | Group-Object { $vis[[string]$_.Id] }) } else { @($test | Group-Object Rec) }
    $dropIds = @(); if ($Drop) { $dropIds = @($Drop | ForEach-Object { [string]$_ }) }
    foreach ($g in $groups) {
        # Left out: this group (for recordings, the whole recording, unlabelled pictures aside) and $Drop.
        $out_ids = if ($Split -eq 'recordings') { @($learned.Values | Where-Object { $_.Rec -eq $g.Name } | ForEach-Object { [string]$_.Id }) } else { @($g.Group | ForEach-Object { [string]$_.Id }) }
        $skip = New-Object 'System.Collections.Generic.HashSet[int]'
        $minus = @{ Iface = @{}; Word = @{}; WordTotal = @{} }
        foreach ($id in @($out_ids) + $dropIds) {
            $x = $learned[$id]; if (-not $x) { continue }
            if ($index.ContainsKey($id) -and $skip.Add([int]$index[$id])) { } elseif (-not $index.ContainsKey($id)) { } else { continue }
            if ($x.Iface) { if (-not $minus.Iface.ContainsKey($x.Iface)) { $minus.Iface[$x.Iface] = @{} }; $minus.Iface[$x.Iface][$x.Label] = 1 + [int](Get-PantheonValue $minus.Iface[$x.Iface] $x.Label 0) }
            if ($words.ContainsKey($id)) { foreach ($w in $words[$id]) { if (-not $minus.Word.ContainsKey($w)) { $minus.Word[$w] = @{} }; $minus.Word[$w][$x.Label] = 1 + [int](Get-PantheonValue $minus.Word[$w] $x.Label 0); $minus.WordTotal[$w] = 1 + [int](Get-PantheonValue $minus.WordTotal $w 0) } }
        }
        foreach ($s in $g.Group) {
            $wd = if ($words.ContainsKey([string]$s.Id)) { [string[]]$words[[string]$s.Id] } else { [string[]]@() }
            $r = Find-PantheonScreenCombined -Sample $s -Words $wd -Model $model -Weights $Weights -Skip $skip -Minus $minus
            $got = $r.Kind
            if ($got -eq 'In a mission' -and (& $combatAt $s)) { $got = 'In a mission: Combat' }
            $out.Add([pscustomobject]@{ Rec = $s.Rec; Id = $s.Id; Want = $s.Label; Got = $got; Distance = $r.Distance; Confident = $r.Confident; Hint = $s.Hint; Picture = $r.Picture; Ee = $r.Ee; Text = $r.Text; From = $r.From })
        }
    }
    return $out.ToArray()
}

# ---------- Scenario recordings (owner, 2026-11-21) ----------
# Before recording the owner can say what the session is: the enemy and its level, the status the weapon applies, and
# the hit on that enemy (normal hit and crit multiplier, as Hephaestus shows them). After Stop the trainer labels only
# what that makes certain - icons it already guesses as that status, damage numbers whose value and colour match a
# predicted hit (normal or crit tier 1-3) - as answers from the scenario, and scores the plate's name and level reads.
# Everything else stays for review.

function Get-PantheonScenarioHits {
    # The hits a scenario predicts: tier k (0 normal, 1 yellow, 2 orange, 3 red) = hit x (1 + k x (crit multiplier - 1)).
    param([double]$Hit, [double]$CritMultiplier)
    if ($Hit -le 0) { return @() }
    $cm = if ($CritMultiplier -gt 1) { $CritMultiplier } else { 0 }
    $kinds = @('Normal (white)', 'Crit (yellow)', 'Crit (orange)', 'Crit (red)')
    return @(for ($k = 0; $k -le $(if ($cm) { 3 } else { 0 }); $k++) { [pscustomobject]@{ Kind = $kinds[$k]; Value = [Math]::Round($Hit * (1 + $k * ($cm - 1)), 1) } })
}

function Test-PantheonScenarioHit {
    # Does a read number match a predicted hit (the precision the display shows: 1.3K is 1,250-1,349)?
    param([double]$Value, [string]$Text, [double]$Expected)
    $tol = [Math]::Max(1.0, $Expected * 0.03)
    if ($Text -match '[Mm]') { $tol = [Math]::Max($tol, 50000) } elseif ($Text -match '[Kk]') { $tol = [Math]::Max($tol, 50) }
    return [Math]::Abs($Value - $Expected) -le $tol
}

function Invoke-PantheonScenario {
    # Applies a recording's scenario (from its session.json, or -Scenario). Returns what it labelled and checked, and
    # writes it to session.json as scenarioResult.
    param([string]$Root, [string]$Dir, $Scenario = $null)
    $sp = Join-Path $Dir 'session.json'
    $info = if (Test-Path -LiteralPath $sp) { [System.IO.File]::ReadAllText($sp) | ConvertFrom-Json } else { $null }
    if (-not $Scenario -and $info -and $info.PSObject.Properties['scenario']) { $Scenario = $info.scenario }
    if (-not $Scenario) { return $null }
    $sc = [pscustomobject]@{ enemy = [string](Get-PantheonValue $Scenario 'enemy' ''); level = [int](Get-PantheonValue $Scenario 'level' 0); status = [string](Get-PantheonValue $Scenario 'status' '')
        hit = [double](Get-PantheonValue $Scenario 'hit' 0); critMultiplier = [double](Get-PantheonValue $Scenario 'critMultiplier' 0) }
    $res = [ordered]@{ iconsLabelled = 0; numbersLabelled = 0; plateReads = 0; nameRight = 0; levelRight = 0 }
    # Icons the trainer guesses as the weapon's status.
    if ($sc.status) {
        $reviews = Get-PantheonGlyphReviews -Root $Root
        $gl = Join-Path $Dir 'glyphs.jsonl'
        $items = @()
        if (Test-Path -LiteralPath $gl) {
            foreach ($l in [System.IO.File]::ReadLines($gl)) {
                if (-not $l) { continue }
                try { $g = ConvertFrom-Json $l } catch { continue }
                if ($reviews.ContainsKey([string]$g.id) -or [string]$g.guess -ne $sc.status) { continue }
                $items += [pscustomobject]@{ Id = [string]$g.id; Label = $sc.status; Bits = [string]$g.bits; Source = 'scenario' }
            }
        }
        if ($items.Count) { Save-PantheonGlyphReview -Root $Root -Items $items }
        $res.iconsLabelled = $items.Count
    }
    # Damage numbers matching a predicted hit, value and colour.
    $pred = @(Get-PantheonScenarioHits -Hit $sc.hit -CritMultiplier $sc.critMultiplier)
    if ($pred.Count) {
        $ans = @()
        foreach ($smp in @(Get-PantheonNumberSamples -Dir $Dir)) {
            foreach ($it in $smp.Items) {
                if ($it.Review -or $it.Value -lt 0 -or $it.Origin -eq 'owner') { continue }
                $colourKind = Get-PantheonNumberKind -Colour $it.Colour -Bangs 0
                foreach ($p in $pred) {
                    if ($p.Kind -eq $colourKind -and (Test-PantheonScenarioHit -Value $it.Value -Text $it.Text -Expected $p.Value)) {
                        $ans += [pscustomobject]@{ Id = $it.Id; Area = $(if ($it.Why -eq 'same hit as before') { 'Same hit as before' } else { 'One number' }); Value = ($it.Text -replace '\s', ''); Kind = $p.Kind; Status = [bool]$it.Icon; Source = 'scenario' }
                        break
                    }
                }
            }
        }
        if ($ans.Count) { Save-PantheonNumberReview -Root $Root -Items $ans }
        $res.numbersLabelled = $ans.Count
    }
    # The plate's name and level, as the trainer settled them, against the scenario.
    if ($sc.enemy -or $sc.level) {
        $lg = Join-Path $Dir 'log.jsonl'
        if (Test-Path -LiteralPath $lg) {
            foreach ($l in [System.IO.File]::ReadLines($lg)) {
                if (-not $l.Contains('"bar":true')) { continue }
                $nm = if ($l -match '"name":"([^"]*)"') { $Matches[1] } else { '' }
                $lv = if ($l -match '"level":(\d+)') { [int]$Matches[1] } else { 0 }
                if (-not $nm -and -not $lv) { continue }
                $res.plateReads++
                if ($sc.enemy -and $nm -eq $sc.enemy) { $res.nameRight++ }
                if ($sc.level -and $lv -eq $sc.level) { $res.levelRight++ }
            }
        }
    }
    if ($info) { $info | Add-Member -NotePropertyName scenarioResult -NotePropertyValue ([pscustomobject]$res) -Force; [System.IO.File]::WriteAllText($sp, (ConvertTo-Json $info -Depth 8), $script:Utf8) }
    return [pscustomobject]$res
}

function New-PantheonNumberExport {
    # For recordings made before the DPS audit: finds and reads the damage numbers in the saved frames (a few at a time,
    # Step-PantheonNumberExport), as the recorder does, with the weapon and fire rate from the HUD. Earlier results for
    # that recording (numbers.jsonl, numbers\) are replaced. (2026-12-26, review) With no frame left to read (they were
    # exported and deleted) it throws: the earlier results could not be made again.
    param([string]$Dir)
    $fd = Join-Path $Dir 'frames'
    $files = if (Test-Path -LiteralPath $fd) { @(Get-ChildItem -LiteralPath $fd -Filter *.png | Where-Object { $_.BaseName -match '^\d{13}$' } | Sort-Object Name) } else { @() }
    if (-not @($files).Count) { throw 'This recording has no frames left to read; its numbers stay as they are.' }
    Import-PantheonVision
    foreach ($old in 'numbers.jsonl', 'numbers-info.json') { $p = Join-Path $Dir $old; if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } }
    $nd = Join-Path $Dir 'numbers'; if (Test-Path -LiteralPath $nd) { Remove-Item -LiteralPath $nd -Recurse -Force }
    $queue = New-Object System.Collections.Generic.Queue[object]
    foreach ($f in $files) { $queue.Enqueue($f.FullName) }
    return @{ Dir = $Dir; Name = (Split-Path $Dir -Leaf); Queue = $queue; Total = $queue.Count; Done = 0; Finished = $false
        Hits = (New-Object System.Collections.Generic.List[object]); Track = (New-Object System.Collections.Generic.List[object])
        Weapon = $null; WeaponRead = ''; LastAmmo = $null; Rates = (New-Object System.Collections.Generic.List[double]); LastHud = 0; HeatSince = 0; NumberSamples = 0
        NumberTemplates = (Get-PantheonNumberTemplates -Root (Split-Path $Dir -Parent)); Timeline = @(Get-PantheonScreenTimeline -Dir $Dir); SkippedMenus = 0 }
}

function Step-PantheonNumberExport {
    param($Export, [int]$Count = 3)
    for ($k = 0; $k -lt $Count -and $Export.Queue.Count -gt 0; $k++) {
        $file = $Export.Queue.Dequeue(); $b = $null
        try {
            $b = New-Object System.Drawing.Bitmap($file)
            $t = [long][IO.Path]::GetFileNameWithoutExtension($file)
            if ($t - $Export.LastHud -ge 1000) { $Export.LastHud = $t; try { [void](Update-PantheonWeapon -State $Export -Bitmap $b -Now $t) } catch { } }
            $bar = [Pantheon.Vision]::ReadHealthBar($b)
            $ctx = if ($Export.Timeline.Count) { Get-PantheonContextAt -Timeline $Export.Timeline -T $t } else { '' }
            $inM = if ($ctx) { Test-PantheonCombatScreen $ctx } else { Test-PantheonInMission -Screen $null -Bar $bar -Bitmap $b }
            if ($inM) { [void](Add-PantheonHitSamples -State $Export -Bitmap $b -Bar $bar -Now $t -Name '' -Level 0 -Statuses $null -Scaled $null -Faction '') } else { $Export.SkippedMenus++ }
        } catch { } finally { if ($b) { $b.Dispose() } }
        $Export.Done++
    }
    if ($Export.Queue.Count -eq 0 -and -not $Export.Finished) {
        $Export.Finished = $true
        $est = Get-PantheonDpsEstimate -State $Export -Hits $Export.Hits.ToArray()
        if ($est) { [System.IO.File]::WriteAllText((Join-Path $Export.Dir 'numbers-info.json'), (ConvertTo-Json $est -Depth 4), $script:Utf8) }
    }
    return ($Export.Queue.Count -eq 0)
}

function Update-PantheonWeapon {
    # Weapon name and ammo from the HUD (call about once a second): the fire rate is the magazine falling over time
    # (a reload, the count going up, is skipped).
    param($State, [System.Drawing.Bitmap]$Bitmap, [long]$Now)
    $hud = Read-PantheonWeaponHud -Bitmap $Bitmap
    if ($hud.Name) {
        if (-not $State.Weapon -or $State.WeaponRead -ne $hud.Name) { $w = Find-PantheonWeapon -Text $hud.Name; if ($w) { $State.Weapon = $w; $State.WeaponRead = $hud.Name; $State.Rates.Clear() } }
    }
    if ($hud.Mag -ge 0) {
        if ($State.LastAmmo -and $hud.Mag -lt $State.LastAmmo.mag -and $Now - $State.LastAmmo.t -le 2500) {
            # A drop far beyond the weapon's listed rate (3x, more than fire-rate mods give) is a misread magazine.
            $r1 = ($State.LastAmmo.mag - $hud.Mag) / (($Now - $State.LastAmmo.t) / 1000.0)
            if (-not $State.Weapon -or $State.Weapon.FireRate -le 0 -or $r1 -le $State.Weapon.FireRate * 3) { $State.Rates.Add($r1) }
            if ($State.Rates.Count -gt 30) { $State.Rates.RemoveAt(0) }
        }
        $State.LastAmmo = @{ mag = $hud.Mag; t = $Now }
    }
    return $hud
}

function Get-PantheonDpsEstimate {
    # Estimated DPS from the sampled hits: the average hit (per kind, weighted by how often each kind was seen) x hits
    # a second (fire rate measured from the ammo, else the weapon table's, x multishot). Also the average base hit
    # (worked back to a neutral, unarmoured target).
    param($State, [object[]]$Hits)
    $hits = @($Hits | Where-Object { $_.layer -ne 'overguard' })
    if (-not $hits.Count) { return $null }
    $avg = ($hits | Measure-Object -Property v -Average).Average
    $bases = @($hits | Where-Object { $null -ne $_.base } | ForEach-Object { [double]$_.base })
    $avgBase = if ($bases.Count) { ($bases | Measure-Object -Average).Average } else { 0 }
    $rate = 0.0; $rateFrom = 'none'
    if ($State.Rates.Count -ge 3) {
        # The median drop (the middle two averaged for an even count).
        $r = @($State.Rates | Sort-Object); $m = [Math]::Floor($r.Count / 2)
        $rate = if ($r.Count % 2) { [double]$r[$m] } else { ([double]$r[$m - 1] + [double]$r[$m]) / 2 }; $rateFrom = 'ammo'
    }
    elseif ($State.Weapon) { $rate = $State.Weapon.FireRate; $rateFrom = 'weapon table' }
    $ms = if ($State.Weapon) { [Math]::Max(1, $State.Weapon.Multishot) } else { 1 }
    $kinds = [ordered]@{}
    foreach ($g in @($hits | Group-Object { $_.tier + $(if ($_.status) { '+status' } else { '' }) })) { $kinds[$g.Name] = [ordered]@{ n = $g.Count; share = [Math]::Round($g.Count / $hits.Count, 3); avg = [Math]::Round(($g.Group | Measure-Object -Property v -Average).Average) } }
    return [ordered]@{ hits = $hits.Count; avgHit = [Math]::Round($avg); avgBase = [Math]::Round($avgBase); fireRate = [Math]::Round($rate, 2); rateFrom = $rateFrom; multishot = $ms
        weapon = $(if ($State.Weapon) { $State.Weapon.Name } else { '' }); dps = [Math]::Round($avg * $rate * $ms); baseDps = [Math]::Round($avgBase * $rate * $ms); kinds = $kinds }
}

# ---------- Enemies (wiki enemy table, as the app uses it) ----------
$script:Enemies = $null
function Import-PantheonEnemies {
    if ($script:Enemies) { return $script:Enemies }
    $p = Join-Path $PSScriptRoot '..\app\data\wiki\enemies.json'
    $data = ([System.IO.File]::ReadAllText($p) | ConvertFrom-Json).data
    $map = @{}
    foreach ($pr in $data.PSObject.Properties) { $map[$pr.Name] = $pr.Value }
    $script:Enemies = @{ Map = $map; Names = [string[]]@($map.Keys) }
    return $script:Enemies
}

$script:Eximus = $null
function Find-PantheonEnemy {
    # The enemy whose name is nearest to what OCR read (score 0-1); $null below 0.62 or under 4 letters read.
    # Eximus units are not in the wiki enemy table: their names (seen on plates, trainer/learned/eximus.json) are
    # matched the same way, with no stats (Record $null).
    param([string]$Text)
    if (-not $script:Eximus) { $script:Eximus = [string[]]@(([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'learned\eximus.json')) | ConvertFrom-Json).names) }
    if ($Text -match '(?i)ex[il1]m') {
        $sc = 0.0
        $nm = [Pantheon.Vision]::BestName($Text, $script:Eximus, [ref]$sc)
        if ($nm -and $sc -ge 0.62) { return @{ Name = $nm; Score = [Math]::Round($sc, 2); Faction = 'Eximus'; Record = $null } }
        return $null
    }
    $e = Import-PantheonEnemies
    $score = 0.0
    $name = [Pantheon.Vision]::BestName($Text, $e.Names, [ref]$score)
    if (-not $name -or $score -lt 0.62 -or (($Text -replace '[^A-Za-z]', '').Length -lt 4)) { return $null }
    $rec = $e.Map[$name]
    return @{ Name = $name; Score = [Math]::Round($score, 2); Faction = [string](Get-PantheonValue $rec.General 'Faction' 'Unknown'); Record = $rec }
}

function Get-PantheonEnemyScaled {
    # Health, shields and armour at a level: a port of PantheonWeapon.scaleEnemy (app/js/engine/weapon.js,
    # codex 7: smoothstep blend between two curves from level-base 70 to 80), without Steel Path. Keep the two equal.
    param($Record, [double]$Level)
    $g = $Record.General; $st = $Record.Stats
    $f = [string](Get-PantheonValue $g 'Faction' '')
    $own = if ($f -and $f -notmatch '^(Unknown|\?)$') { $f } else { 'Unaffiliated' }
    $base = [double](Get-PantheonValue $st 'BaseLevel' 1); if ($base -le 0) { $base = 1 }
    # (2026-12-27: 0.0 and 1.0, not 0 and 1: with a whole number first, PowerShell rounds both, and the blend was lost.)
    $q = [Math]::Max(0.0, $Level - $base)
    $t = [Math]::Min(1.0, [Math]::Max(0.0, ($q - 70) / 10)); $s = $t * $t * (3 - 2 * $t)
    $blend = { param($a, $b) $a + ($b - $a) * $s }
    if ($own -match 'Corpus') { $h1 = 1 + 0.015 * [Math]::Pow($q, 2.12); $h2 = 1 + 13.4165 * [Math]::Pow($q, 0.55) }
    elseif ($own -match 'Infest') { $h1 = 1 + 0.0225 * [Math]::Pow($q, 2.12); $h2 = 1 + 16.0998 * [Math]::Pow($q, 0.72) }
    elseif ($own -match 'Techrot') { $h1 = 1 + 0.02 * [Math]::Pow($q, 2.12); $h2 = 1 + 15.0998 * [Math]::Pow($q, 0.7) }
    elseif ($own -match 'Orokin|Corrupted|Anarch') { $h1 = 1 + 0.015 * [Math]::Pow($q, 2.1); $h2 = 1 + 10.7332 * [Math]::Pow($q, 0.685) }
    elseif ($own -match 'Grineer|Scaldra') { $h1 = 1 + 0.015 * [Math]::Pow($q, 2.12); $h2 = 1 + 10.7332 * [Math]::Pow($q, 0.72) }
    else { $h1 = 1 + 0.015 * [Math]::Pow($q, 2); $h2 = 1 + 10.7332 * [Math]::Pow($q, 0.5) }
    if ($own -match 'Corpus') { $s1 = 1 + 0.02 * [Math]::Pow($q, 1.76); $s2 = 1 + 2 * [Math]::Pow($q, 0.76) }
    elseif ($own -match 'Techrot') { $s1 = 1 + 0.02 * [Math]::Pow($q, 1.76); $s2 = 1 + 3.5 * [Math]::Pow($q, 0.76) }
    elseif ($own -match 'Orokin|Corrupted|Anarch') { $s1 = 1 + 0.02 * [Math]::Pow($q, 1.75); $s2 = 1 + 2 * [Math]::Pow($q, 0.75) }
    else { $s1 = 1 + 0.02 * [Math]::Pow($q, 1.75); $s2 = 1 + 1.6 * [Math]::Pow($q, 0.75) }
    $a1 = 1 + 0.005 * [Math]::Pow($q, 1.75); $a2 = 1 + 0.4 * [Math]::Pow($q, 0.75)
    $health = [double](Get-PantheonValue $st 'Health' 0) * (& $blend $h1 $h2)
    $shield = [double](Get-PantheonValue $st 'Shield' 0) * (& $blend $s1 $s2)
    # (An enemy with armour never starts below 200, and the game keeps a whole number, rounded down.)
    $bare = [double](Get-PantheonValue $st 'Armor' 0)
    $armor = if ($bare -gt 0) { [Math]::Floor([Math]::Max(200.0, [Math]::Min(2700.0, $bare * (& $blend $a1 $a2))) + 1e-9) } else { 0.0 }
    return @{ Faction = $own; Level = $Level; Health = $health; Shield = $shield; Armor = $armor }
}

# ---------- Status icon templates (shipped, plus the owner's reviews) ----------
function Get-PantheonGlyphReviews {
    param([string]$Root)
    $p = Join-Path $Root 'reviewed-glyphs.json'
    if (-not (Test-Path -LiteralPath $p)) { return @{} }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { return @{} }
    $map = @{}
    foreach ($pr in $j.reviews.PSObject.Properties) { $map[$pr.Name] = $pr.Value }
    return $map
}

function Save-PantheonGlyphReview {
    # Records the owner's answers for caught icons (a status, or 'Not a status' / 'Unsure'). -Items: objects with
    # Id, Label and Bits; or one answer with -Id, -Label and -Bits.
    param([string]$Root, [string]$Id = '', [string]$Label = '', [string]$Bits = '', [object[]]$Items = @())
    $map = Get-PantheonGlyphReviews -Root $Root
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    if ($Id) { $Items = @($Items) + @([pscustomobject]@{ Id = $Id; Label = $Label; Bits = $Bits }) }
    foreach ($it in $Items) {
        $e = [ordered]@{ label = [string]$it.Label; bits = [string]$it.Bits; at = $now }
        if ($it.PSObject.Properties['Source'] -and $it.Source) { $e.source = [string]$it.Source }   # 'scenario': labelled by what a scenario made certain
        $map[[string]$it.Id] = $e
    }
    $out = [ordered]@{ version = 1; note = 'The owner''s corrections of status icons the trainer caught (Review icons tab). Used as templates on top of trainer/learned/plate-glyphs.json.'; reviews = $map }
    if (-not (Test-Path -LiteralPath $Root)) { [void](New-Item -ItemType Directory -Path $Root -Force) }
    [System.IO.File]::WriteAllText((Join-Path $Root 'reviewed-glyphs.json'), (ConvertTo-Json $out -Depth 5), $script:Utf8)
}

function Get-PantheonGlyphTemplates {
    # Label -> 16x16 shapes. Reviewed shapes move to the label the owner chose.
    param([string]$Root)
    $j = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'learned\plate-glyphs.json')) | ConvertFrom-Json
    $t = New-Object 'System.Collections.Generic.Dictionary[string,System.Collections.Generic.List[string]]'
    foreach ($pr in $j.templates.PSObject.Properties) { $l = New-Object 'System.Collections.Generic.List[string]'; foreach ($b in $pr.Value) { $l.Add([string]$b) }; $t[$pr.Name] = $l }
    if ($Root) {
        foreach ($r in (Get-PantheonGlyphReviews -Root $Root).Values) {
            if (-not $r.bits -or $r.label -eq 'Unsure') { continue }
            foreach ($l in $t.Values) { [void]$l.Remove([string]$r.bits) }
            $label = if ($r.label -eq 'Not a status') { 'PlateMark' } else { [string]$r.label }
            if (-not $t.ContainsKey($label)) { $t[$label] = New-Object 'System.Collections.Generic.List[string]' }
            $t[$label].Add([string]$r.bits)
        }
    }
    return $t
}

function Read-PantheonPlate {
    # The plate around a found bar: status icons matched to templates; with -Ocr also their stacks, the name
    # (matched to the enemy table) and the level. Icons with no number shown count one stack.
    param([System.Drawing.Bitmap]$Bitmap, $Bar, $Templates, [switch]$Ocr, [int]$FrameHeight = 0)
    $pt = [Pantheon.Vision]::ReadPlateText($Bitmap, $Bar, $FrameHeight)
    $wide = New-Object 'System.Collections.Generic.List[Pantheon.Glyph]'
    # Status icons are wider than digits, at least ~8 px tall at 1080p, and sit over the bar (the armour icon to the
    # bar's right and scenery beside the plate are left out).
    $fh = if ($FrameHeight -gt 0) { $FrameHeight } else { $Bitmap.Height }
    foreach ($g in $pt.IconGlyphs) {
        $gw = $g.X1 - $g.X0 + 1; $gh = $g.Y1 - $g.Y0 + 1
        if ($gw -gt 0.8 * $gh -and $gh -ge $fh * 8 / 1080 -and $g.X1 -le $Bar.Right + 2 -and $g.X0 -ge $Bar.Left - ($Bar.Right - $Bar.Left) / 2) { $wide.Add($g) }
    }
    [Pantheon.Vision]::MatchGlyphs($wide, $Templates, 40)
    $icons = @($wide | Where-Object { $_.Label -and $script:NotStatus -notcontains $_.Label })
    $statuses = [ordered]@{}
    foreach ($g in $icons) { if (-not $statuses.Contains($g.Label)) { $statuses[$g.Label] = 1 } }
    # A status icon Pantheon does not know yet: an unmatched shape of a status icon's size (known icons are 12-14 px tall
    # and 10-15 px wide at 1080p in the owner's recordings; letters and numbers caught on the line are other sizes).
    $newIcons = @($wide | Where-Object { -not $_.Label -and ($_.Y1 - $_.Y0 + 1) -ge $fh * 12 / 1080 -and ($_.Y1 - $_.Y0 + 1) -le $fh * 15 / 1080 -and ($_.X1 - $_.X0 + 1) -ge $fh * 9 / 1080 -and ($_.X1 - $_.X0 + 1) -le $fh * 16 / 1080 }).Count
    $res = @{ Plate = $pt; Glyphs = $wide; Statuses = $statuses; Unknown = $newIcons; Counted = $false
        Name = $null; Read = ''; Level = 0 }
    if ($Ocr) {
        if ($icons.Count -and -not $pt.Icons.IsEmpty) {
            # The icons are blanked so only their stack numbers are read; a number belongs to the icon on its left.
            $blank = [System.Drawing.Rectangle[]]@($wide | ForEach-Object { New-Object System.Drawing.Rectangle(($_.X0 - 1), ($_.Y0 - 1), ($_.X1 - $_.X0 + 3), ($_.Y1 - $_.Y0 + 3)) })
            $o = Read-PantheonOcrText -Bitmap $Bitmap -Rect $pt.Icons -Blank $blank
            # OCR may join two numbers across a blanked icon ("4", icon, "2" read as "42"): each digit is placed
            # along the word's width and goes to the icon on its left.
            foreach ($w in $o.Words) {
                $txt = (($w.Text -replace '[Oo]', '0') -replace '[lI|]', '1') -replace '[^0-9]', ''
                if (-not $txt -or $txt.Length -gt 6) { continue }
                $parts = [ordered]@{}
                for ($i = 0; $i -lt $txt.Length; $i++) {
                    $cx = $w.X + ($w.Right - $w.X) * ($i + 0.5) / $txt.Length
                    $owner = $icons | Where-Object { $_.X1 -le $cx } | Sort-Object X1 | Select-Object -Last 1
                    if (-not $owner) { continue }
                    $parts[$owner.Label] = [string](Get-PantheonValue $parts $owner.Label '') + $txt[$i]
                }
                foreach ($k in @($parts.Keys)) { $n = [int]$parts[$k]; if ($n -gt 1 -and $n -lt 1000) { $statuses[$k] = $n } }
            }
            $res.Counted = $true
        }
        if (-not $pt.Name.IsEmpty) { $o = Read-PantheonOcrText -Bitmap $Bitmap -Rect $pt.Name; $res.Read = $o.Text; $res.Name = Find-PantheonEnemy -Text $o.Text }
        if (-not $pt.Level.IsEmpty) {
            $o = Read-PantheonOcrText -Bitmap $Bitmap -Rect $pt.Level
            $txt = (($o.Text -replace '[Oo]', '0') -replace '[lI|]', '1') -replace '\s', ''
            if ($txt -match '^\d{1,4}$' -and [int]$txt -ge 1) { $res.Level = [int]$txt }
        }
    }
    return $res
}

function Save-PantheonGlyphCrops {
    # The wide shapes of one plate, as small pictures plus a line each in glyphs.jsonl, for the Review icons tab.
    param([string]$Dir, [string]$Session, [System.Drawing.Bitmap]$Bitmap, $Glyphs, [long]$T, [string]$Frame = '')
    $gd = Join-Path $Dir 'glyphs'
    if (-not (Test-Path -LiteralPath $gd)) { [void](New-Item -ItemType Directory -Path $gd -Force) }
    $lines = New-Object System.Text.StringBuilder
    $i = 0
    foreach ($g in $Glyphs) {
        $file = 'glyphs\' + $T + '-' + $i + '.png'
        $r = New-Object System.Drawing.Rectangle(($g.X0 - 3), ($g.Y0 - 3), ($g.X1 - $g.X0 + 7), ($g.Y1 - $g.Y0 + 7))
        [Pantheon.Vision]::SaveCrop($Bitmap, $r, (Join-Path $Dir $file))
        $line = [ordered]@{ id = $Session + '/' + $T + '-' + $i; t = $T; file = $file; frame = $Frame; guess = $g.Label; distance = $g.Distance; bits = $g.Bits }
        [void]$lines.AppendLine((ConvertTo-Json $line -Compress))
        $i++
    }
    if ($i) { [System.IO.File]::AppendAllText((Join-Path $Dir 'glyphs.jsonl'), $lines.ToString(), $script:Utf8) }
    return $i
}

function Get-PantheonCaughtGlyphs {
    # Every icon the recordings caught, with the owner's review if any (for the Review icons tab).
    param([string]$Root)
    $reviews = Get-PantheonGlyphReviews -Root $Root
    $out = New-Object System.Collections.Generic.List[object]
    if (-not (Test-Path -LiteralPath $Root)) { return $out }
    foreach ($d in @(Get-ChildItem -LiteralPath $Root -Directory | Sort-Object Name)) {
        $p = Join-Path $d.FullName 'glyphs.jsonl'
        if (-not (Test-Path -LiteralPath $p)) { continue }
        foreach ($line in [System.IO.File]::ReadLines($p)) {
            if (-not $line) { continue }
            try { $g = ConvertFrom-Json $line } catch { continue }
            $rv = $reviews[[string]$g.id]
            $out.Add([pscustomobject]@{ Id = [string]$g.id; Session = $d.Name; Image = (Join-Path $d.FullName $g.file); Guess = $(if ($g.guess) { [string]$g.guess } else { '?' })
                Distance = [int]$g.distance; Bits = [string]$g.bits; Chosen = $(if ($rv) { [string]$rv.label } else { $null }); Reviewed = [bool]$rv })
        }
    }
    return $out
}

# ---------- Coverage: what the recordings hold so far, and what the trainer still needs ----------
# A tally per recording. Fights: one enemy's plate followed from frame to frame (same name, same place, the bar not
# jumping back up). An enemy counts as finished when its bar was seen nearly empty (15% or less, after at least one
# earlier reading of the same plate) and the plate then stayed gone for 1.2 s; "for sure" when the last reading was
# 5% or less. Short gaps (a missed frame, numbers over the plate) do not end a fight.

function New-PantheonTrainerCoverage {
    $dots = @{}; foreach ($d in $script:DotNames) { $dots[$d] = 0 }
    $st = @{}; foreach ($d in $script:StatusNames) { $st[$d] = 0 }
    return @{ barFrames = 0; noBarFrames = 0; kills = 0; killsSure = 0; fullFights = 0; lowFrames = 0; greenFrames = 0; greenWithDot = 0
        namedFrames = 0; levelFrames = 0; unknownIconFrames = 0; likelyKills = 0; fightDps = (New-Object System.Collections.Generic.List[object]); armourFrames = 0; screenFrames = 0; markedFrames = 0; numbersFrames = 0; mapFrames = 0; mapOpens = 0; keptFrames = 0; skippedFrames = 0; facings = (New-Object int[] 8)
        colours = @{ health = 0; armour = 0; shield = 0; overshield = 0; overguard = 0 }; buckets = (New-Object int[] 10)
        dots = $dots; statuses = $st; names = @{}; greenByDots = @{}
        Fight = $null; Event = ''; LastKill = $null }
}

function Add-PantheonTrainerCoverage {
    # One reading. Sets $Cov.Event to 'kill' on the frame an enemy is counted as finished ($Cov.LastKill says which).
    param($Cov, [bool]$Found, [double]$Fill, [string[]]$Colours, [long]$T, [double]$Damage = 0, [int]$Left = -1,
        [string]$Name = '', $Statuses = $null, [double]$Hp = -1, [int]$Unknown = 0, [int]$Level = 0, [double]$Overguard = -1,
        [double]$Pool = 0)
    $Cov.Event = ''
    $f = $Cov.Fight
    if ($Found) {
        $Cov.barFrames++
        foreach ($c in @($Colours | Select-Object -Unique)) { if ($c -and $Cov.colours.ContainsKey($c)) { $Cov.colours[$c]++ } }
        $Cov.buckets[[Math]::Max(0, [Math]::Min(9, [int][Math]::Floor($Fill * 10)))]++
        if ($Fill -le 0.15) { $Cov.lowFrames++ }
        if ($Overguard -gt 0) { $Cov.colours['overguard']++ }
        if ($Name) { $Cov.namedFrames++; $Cov.names[$Name] = 1 + [int](Get-PantheonValue $Cov.names $Name 0) }
        if ($Level -gt 0) { $Cov.levelFrames++ }
        if ($Unknown -gt 0) { $Cov.unknownIconFrames++ }
        $active = @()
        if ($Statuses) { foreach ($k in @($Statuses.Keys)) { if ($Cov.statuses.ContainsKey($k)) { $Cov.statuses[$k]++ }; if ($script:DotNames -contains $k) { $Cov.dots[$k]++; $active += $k } } }
        if ($Damage -gt 0) {
            $Cov.greenFrames++
            if ($active.Count) { $Cov.greenWithDot++ }
            $key = if ($active.Count) { ($active | Sort-Object) -join '+' } else { 'none' }
            if (-not $Cov.greenByDots.ContainsKey($key)) { $Cov.greenByDots[$key] = @{ frames = 0; share = 0.0; hp = 0.0; hpFrames = 0 } }
            $gb = $Cov.greenByDots[$key]; $gb.frames++; $gb.share += $Damage
            if ($Hp -ge 0) { $gb.hp += $Hp; $gb.hpFrames++ }
        }
        # Another enemy: the bar jumps back up, the name changes, or the plate jumps across the screen.
        $other = -not $f -or $Fill -gt $f.Last + 0.3 -or ($Name -and $f.Name -and $Name -ne $f.Name) -or ($Left -ge 0 -and $f.Left -ge 0 -and [Math]::Abs($Left - $f.Left) -gt 400)
        # A nearly empty enemy whose plate gives way to another enemy's was finished (the owner's second timed run lost
        # a Trooper at 5% and a Crewman at 12% this way: the next plate showed within a second).
        if ($other -and $f -and $f.Low) { Complete-PantheonFight -Cov $Cov -Fight $f }
        if ($other -and $f) { Measure-PantheonFightDps -Cov $Cov -Fight $f }
        if ($other) { $f = @{ Start = $Fill; Last = $Fill; Low = $false; Empty = $false; LastSeen = $T; FirstSeen = $T; Readings = 0; Left = $Left; Name = $Name; Level = 0; NameVotes = @{}; LevelVotes = @{}; Recent = (New-Object System.Collections.Generic.List[double]); Likely = $false; FirstNow = ($Fill + $Damage); MinNow = ($Fill + $Damage); Pool = $Pool; Measured = $false }; $Cov.Fight = $f }
        # Damage dealt so far in this fight: health now (fill + the green part the DoTs will still take) fell from its
        # first reading; with the enemy's HP pool that is HP, over the time since.
        if (($Fill + $Damage) -lt $f.MinNow) { $f.MinNow = $Fill + $Damage }
        if ($Pool -gt 0) { $f.Pool = $Pool }
        $f.Recent.Add($Fill); if ($f.Recent.Count -gt 4) { $f.Recent.RemoveAt(0) }
        $f.Readings++
        $f.Last = $Fill; $f.LastSeen = $T; $f.Left = $Left
        if ($Name) { $f.Name = $Name }
        # A low reading only counts after an earlier reading of the same plate (a lone short run may be scenery).
        if ($f.Readings -ge 2 -and $Fill -le 0.15) { $f.Low = $true }
        $f.Empty = $f.Readings -ge 2 -and $Fill -le 0.05
    } else {
        $Cov.noBarFrames++
        if ($f -and $T - $f.LastSeen -ge 1200) {
            if ($f.Low) { Complete-PantheonFight -Cov $Cov -Fight $f }
            elseif (-not $f.Likely -and $f.Recent.Count -ge 3 -and $f.Recent[0] - $f.Recent[$f.Recent.Count - 1] -ge 0.1) {
                # The bar was dropping when the plate vanished: probably a big last hit (or the player looked away),
                # counted apart as a likely death.
                $Cov.likelyKills++; $f.Likely = $true
                $Cov.Event = 'likely'
                $Cov.LastKill = @{ name = $f.Name; sure = $false; likely = $true; lastFill = [Math]::Round($f.Last, 3); ms = $f.LastSeen - $f.FirstSeen; fromFull = $f.Start -ge 0.9 }
            }
            if ($T - $f.LastSeen -ge 5000) { Measure-PantheonFightDps -Cov $Cov -Fight $f; if ($Cov.Fight -eq $f) { $Cov.Fight = $null } }   # looked away for good
        }
    }
}

function Measure-PantheonFightDps {
    # The damage per second the bar shows over one fight (once per fight): HP lost (from the first reading of health
    # now to the lowest) over the time between the first and the last reading. Only fights with a known HP pool, at
    # least a second long and 5% lost. It includes armour, crits and damage over time, and any pauses in firing.
    param($Cov, $Fight)
    if (-not $Fight -or (Get-PantheonValue $Fight 'Measured' $true)) { return }
    $Fight.Measured = $true
    $secs = ($Fight.LastSeen - $Fight.FirstSeen) / 1000.0
    $lost = $Fight.FirstNow - $Fight.MinNow
    if ($Fight.Pool -le 0 -or $secs -lt 1 -or $lost -lt 0.05) { return }
    $hp = $lost * $Fight.Pool
    $Cov.fightDps.Add([ordered]@{ name = $Fight.Name; pool = [Math]::Round($Fight.Pool); secs = [Math]::Round($secs, 1); lost = [Math]::Round($lost, 3); hp = [Math]::Round($hp); hps = [Math]::Round($hp / $secs); t0 = $Fight.FirstSeen; t1 = $Fight.LastSeen })
}

function Get-PantheonFightDpsNow {
    # The running HP per second of the fight in progress (or -1).
    param($Cov, [long]$Now)
    $f = $Cov.Fight
    if (-not $f -or $f.Pool -le 0) { return -1 }
    $secs = ($f.LastSeen - $f.FirstSeen) / 1000.0
    if ($secs -lt 1) { return -1 }
    return [Math]::Round(($f.FirstNow - $f.MinNow) * $f.Pool / $secs)
}

function Complete-PantheonFight {
    # Counts a fight as an enemy finished ('seen empty' when its last reading was 5% or less).
    param($Cov, $Fight)
    Measure-PantheonFightDps -Cov $Cov -Fight $Fight
    $Cov.kills++
    if ($Fight.Empty) { $Cov.killsSure++ }
    if ($Fight.Start -ge 0.9) { $Cov.fullFights++ }
    $Cov.Event = 'kill'
    $Cov.LastKill = @{ name = $Fight.Name; sure = $Fight.Empty; lastFill = [Math]::Round($Fight.Last, 3); ms = $Fight.LastSeen - $Fight.FirstSeen; fromFull = $Fight.Start -ge 0.9 }
    if ($Cov.Fight -eq $Fight) { $Cov.Fight = $null }
}

function Get-PantheonTrainerSummary {
    # The tally without the live fight, for session.json and for adding up.
    param($Cov)
    $gb = [ordered]@{}
    foreach ($k in @($Cov.greenByDots.Keys | Sort-Object)) { $v = $Cov.greenByDots[$k]; $gb[$k] = [ordered]@{ frames = [int]$v.frames; share = [Math]::Round([double]$v.share, 4); hp = [Math]::Round([double]$v.hp, 1); hpFrames = [int]$v.hpFrames } }
    $o = [ordered]@{}
    foreach ($k in 'barFrames', 'noBarFrames', 'kills', 'killsSure', 'likelyKills', 'fullFights', 'lowFrames', 'greenFrames', 'greenWithDot', 'namedFrames', 'levelFrames', 'unknownIconFrames', 'armourFrames', 'screenFrames', 'markedFrames', 'numbersFrames', 'mapFrames', 'mapOpens', 'keptFrames', 'skippedFrames') { $o[$k] = [int]$Cov[$k] }
    $o.colours = [ordered]@{ health = [int]$Cov.colours.health; armour = [int]$Cov.colours.armour; shield = [int]$Cov.colours.shield; overshield = [int]$Cov.colours.overshield; overguard = [int]$Cov.colours.overguard }
    $o.buckets = @($Cov.buckets | ForEach-Object { [int]$_ })
    $o.facings = @($Cov.facings | ForEach-Object { [int]$_ })
    $o.dots = [ordered]@{}; foreach ($d in $script:DotNames) { $o.dots[$d] = [int]$Cov.dots[$d] }
    $o.statuses = [ordered]@{}; foreach ($d in $script:StatusNames) { $o.statuses[$d] = [int]$Cov.statuses[$d] }
    $o.names = [ordered]@{}; foreach ($k in @($Cov.names.Keys | Sort-Object)) { $o.names[$k] = [int]$Cov.names[$k] }
    $o.greenByDots = $gb
    $o.fightDps = @($Cov.fightDps | Select-Object -Last 200)
    return $o
}

function Add-PantheonTrainerSummary {
    # Sum of summaries (hashtables or objects read back from session.json; older files lack newer fields).
    param([object[]]$Summaries)
    $t = New-PantheonTrainerCoverage
    foreach ($s in $Summaries) {
        if (-not $s) { continue }
        foreach ($k in 'barFrames', 'noBarFrames', 'kills', 'killsSure', 'likelyKills', 'fullFights', 'lowFrames', 'greenFrames', 'greenWithDot', 'namedFrames', 'levelFrames', 'unknownIconFrames', 'armourFrames', 'screenFrames', 'markedFrames', 'numbersFrames', 'mapFrames', 'mapOpens', 'keptFrames', 'skippedFrames') { $t[$k] += [int](Get-PantheonValue $s $k 0) }
        $c = Get-PantheonValue $s 'colours' $null
        foreach ($k in 'health', 'armour', 'shield', 'overshield') { $t.colours[$k] += [int](Get-PantheonValue $c $k 0) }
        # Recordings before the overshield fix (version 3 and older without 'overshield') called the purple part
        # "overguard"; the owner says it is overshields. Real overguard (the Eximus mint stripe) is counted from then on.
        if ($c -and $null -eq (Get-PantheonValue $c 'overshield' $null)) { $t.colours['overshield'] += [int](Get-PantheonValue $c 'overguard' 0) }
        else { $t.colours['overguard'] += [int](Get-PantheonValue $c 'overguard' 0) }
        $b = @(Get-PantheonValue $s 'buckets' @()); for ($i = 0; $i -lt [Math]::Min(10, $b.Count); $i++) { $t.buckets[$i] += [int]$b[$i] }
        $fa = @(Get-PantheonValue $s 'facings' @()); for ($i = 0; $i -lt [Math]::Min(8, $fa.Count); $i++) { $t.facings[$i] += [int]$fa[$i] }
        $d = Get-PantheonValue $s 'dots' $null; foreach ($k in $script:DotNames) { $t.dots[$k] += [int](Get-PantheonValue $d $k 0) }
        $d = Get-PantheonValue $s 'statuses' $null; foreach ($k in $script:StatusNames) { $t.statuses[$k] += [int](Get-PantheonValue $d $k 0) }
        $n = Get-PantheonValue $s 'names' $null
        if ($n) { $keys = if ($n -is [System.Collections.IDictionary]) { @($n.Keys) } else { @($n.PSObject.Properties | ForEach-Object { $_.Name }) }; foreach ($k in $keys) { $t.names[$k] = [int](Get-PantheonValue $t.names $k 0) + [int](Get-PantheonValue $n $k 0) } }
        foreach ($fd in @(Get-PantheonValue $s 'fightDps' @())) { if ($fd) { $t.fightDps.Add($fd) } }
        $g = Get-PantheonValue $s 'greenByDots' $null
        if ($g) {
            $keys = if ($g -is [System.Collections.IDictionary]) { @($g.Keys) } else { @($g.PSObject.Properties | ForEach-Object { $_.Name }) }
            foreach ($k in $keys) {
                $v = Get-PantheonValue $g $k $null
                if (-not $t.greenByDots.ContainsKey($k)) { $t.greenByDots[$k] = @{ frames = 0; share = 0.0; hp = 0.0; hpFrames = 0 } }
                $x = $t.greenByDots[$k]; $x.frames += [int](Get-PantheonValue $v 'frames' 0); $x.share += [double](Get-PantheonValue $v 'share' 0); $x.hp += [double](Get-PantheonValue $v 'hp' 0); $x.hpFrames += [int](Get-PantheonValue $v 'hpFrames' 0)
            }
        }
    }
    return (Get-PantheonTrainerSummary $t)
}

function Import-PantheonTrainerCoverage {
    # All finished recordings in the trainer folder, summed. Uses each session.json's tally, or replays its log.
    param([string]$Folder)
    $list = @()
    if (Test-Path -LiteralPath $Folder) {
        foreach ($d in @(Get-ChildItem -LiteralPath $Folder -Directory | Sort-Object Name)) {
            $info = $null
            $sj = Join-Path $d.FullName 'session.json'
            if (Test-Path -LiteralPath $sj) { try { $info = [System.IO.File]::ReadAllText($sj) | ConvertFrom-Json } catch { } }
            if ($info -and $info.PSObject.Properties['coverage']) { $list += $info.coverage; continue }
            $log = Join-Path $d.FullName 'log.jsonl'
            if (-not (Test-Path -LiteralPath $log)) { continue }
            $cov = New-PantheonTrainerCoverage
            foreach ($line in [System.IO.File]::ReadLines($log)) {
                if (-not $line) { continue }
                try { $r = ConvertFrom-Json $line } catch { continue }
                # (Smart-recording burst lines have no bar, fill or runs: 2026-11-22.)
                $rp = $r.PSObject.Properties
                $bar = [bool]($rp['bar'] -and $r.bar)
                $cols = @(if ($rp['runs']) { $r.runs | ForEach-Object { ([string]$_ -split ':')[0] } })
                Add-PantheonTrainerCoverage -Cov $cov -Found $bar -Fill ([double]$(if ($bar -and $rp['fill']) { $r.fill } else { 0 })) -Colours $cols -T ([long]$(if ($rp['t']) { $r.t } else { 0 }))
            }
            $list += (Get-PantheonTrainerSummary $cov)
        }
    }
    return (Add-PantheonTrainerSummary $list)
}

function Get-PantheonTrainerCurriculum {
    param([string]$Path = (Join-Path $PSScriptRoot 'curriculum.json'))
    return @(([System.IO.File]::ReadAllText($Path) | ConvertFrom-Json).tasks)
}

function Get-PantheonMetric {
    # A task's metric from a summary: a field ("kills"), a field inside one ("colours.armour", "dots.Toxin"),
    # or "bucketsCovered" (fill tenths with at least perBucket frames).
    param($Summary, [string]$Metric, [int]$PerBucket = 0)
    if ($Metric -eq 'bucketsCovered') { return @($Summary.buckets | Where-Object { $_ -ge $PerBucket }).Count }
    $v = $Summary
    foreach ($part in (($Metric -replace '^colour\.', 'colours.') -split '\.')) { $v = Get-PantheonValue $v $part 0 }
    return [int]$v
}

function Get-PantheonTaskCount {
    # A task's count in $Summary since $Zero (the same session's summary when Reset was pressed; $null = from the start).
    param($Summary, $Zero, [string]$Metric, [int]$PerBucket = 0)
    if (-not $Summary) { return 0 }
    if ($Metric -eq 'bucketsCovered') {
        $b = @($Summary.buckets); $z = @(); if ($Zero) { $z = @($Zero.buckets) }
        $n = 0; for ($i = 0; $i -lt $b.Count; $i++) { $d = [int]$b[$i] - $(if ($i -lt $z.Count) { [int]$z[$i] } else { 0 }); if ($d -ge $PerBucket) { $n++ } }
        return $n
    }
    $v = Get-PantheonMetric -Summary $Summary -Metric $Metric -PerBucket $PerBucket
    if ($Zero) { $v -= Get-PantheonMetric -Summary $Zero -Metric $Metric -PerBucket $PerBucket }
    return [Math]::Max(0, $v)
}

function Get-PantheonTrainerTasks {
    # Each task with how many were seen this session (Have, since Start or Reset: $Summary less $Zero). The target
    # (Need) is not shown; it only decides when the window suggests the next task (Done; Current = first not done).
    param([object[]]$Curriculum, $Summary, $Zero = $null)
    $out = @()
    foreach ($task in $Curriculum) {
        $m = [string]$task.metric
        $per = [int](Get-PantheonValue $task 'perBucket' 0)
        $have = Get-PantheonTaskCount -Summary $Summary -Zero $Zero -Metric $m -PerBucket $per
        $need = [int]$task.target
        $out += [pscustomobject]@{ Id = $task.id; Title = $task.title; How = $task.how; Metric = $m; PerBucket = $per
            Have = $have; Need = $need; Done = $have -ge $need; Current = $false }
    }
    $cur = $out | Where-Object { -not $_.Done } | Select-Object -First 1
    if ($cur) { $cur.Current = $true }
    return $out
}

# ---------- Which frames are worth keeping ----------
# Reference points a frame can hold (owner, 2026-11-21): an enemy plate (bar, health type, fill, the green part),
# status icons, name and level, the armour integrity icon, an enemy's death, enemies outlined in red, damage numbers, and screens
# other than combat (menus, the Simulacrum spawner with enemy names and levels, the Arsenal). The minimap (top left) is
# always kept; the large map is found by its icons and the player's arrow (which way the character faces), from the
# owner's screenshots. Gameplay frames with nothing else are kept as a thin sample.

function Get-PantheonFrameReading {
    # What one frame holds, for deciding whether it is worth keeping. $Plate: Read-PantheonPlate's result or $null.
    param([System.Drawing.Bitmap]$Bitmap, $Bar, $Plate, $Armour, [string]$Name = '', [int]$Level = 0, $Map = $null)
    if (-not $Map) { $Map = [Pantheon.Vision]::ReadLargeMap($Bitmap) }
    $st = ''
    if ($Plate) { $st = (@($Plate.Statuses.Keys | Sort-Object) | ForEach-Object { $_ + ':' + $Plate.Statuses[$_] }) -join ',' }
    $sig = [Pantheon.Vision]::ScreenSignals($Bitmap)
    return @{ Plate = [bool]$Bar.Found; Fill = $Bar.Fill; Dmg = $Bar.Damage; Hud = $sig[0] -ge 200; Marked = $sig[0] -ge 200 -and $sig[1] -ge 60; Numbers = $sig[0] -ge 200 -and $sig[2] -ge 150
        # (runs under 3 px are left out: the red damage tick crossing the bar is not a health type)
        Colours = ((@($Bar.Runs | Where-Object { $_.Colour -ne 'damage' -and ($_.X1 - $_.X0) -ge 2 } | ForEach-Object { $_.Colour } | Select-Object -Unique) | Sort-Object) -join '+')
        Statuses = $st; Armour = $(if ($Armour -and $Armour.Found) { [Math]::Round($Armour.Integrity, 2) } else { -1 }); Name = $Name; Level = $Level
        Thumb = [Pantheon.Vision]::Thumb($Bitmap); Map = [bool]$Map.Found; Facing = $(if ($Map.Found) { [double]$Map.ArrowAngle } else { -1 }); MapInfo = $Map }
}

function Get-PantheonFrameValue {
    # 'useful' (reference points that changed since the last kept frame), 'death' (the frame an enemy is counted
    # finished: its body right after), 'screen' (not combat: a menu, the spawner, the Arsenal), 'sample' (gameplay with
    # no reference points, one kept every SampleEvery ms), 'duplicate' (barely changed from the last kept frame of its
    # kind) or 'empty'. Why: what made it useful, or why not. $LastScreen / $LastMarked: the last kept frame of those kinds.
    param($Reading, $Last, [long]$T, [long]$LastSample, [int]$SampleEvery = 10000, [bool]$Death = $false, $LastScreen = $null, $LastMarked = $null)
    if ($Death) { return @{ Class = 'death'; Why = 'enemy finished' } }
    if ($Reading.Map -and -not $Reading.Plate) {
        # The large map: useful when it opens or the player's arrow turns (which way the character faces).
        $lm = $LastMarked
        if (-not $lm -or -not $lm.Map -or [Math]::Abs((($Reading.Facing - $lm.Facing + 540) % 360) - 180) -ge 20 -or [Pantheon.Vision]::ThumbDiff($Reading.Thumb, $lm.Thumb) -ge 8) { return @{ Class = 'useful'; Why = ('large map, facing {0} degrees' -f $Reading.Facing) } }
        return @{ Class = 'duplicate'; Why = 'same large map view' }
    }
    if (-not $Reading.Plate -and -not $Reading.Hud) {
        # Menus animate, so most frames differ a little: a menu frame is kept when the screen changed (10+), or when it
        # changed a little and the last kept menu frame is 10 s old (first recording with the watcher: 425 menu frames,
        # 2.2 GB, in 8 minutes with the old rule of 3+). The watcher keeps a small picture of every new screen anyway.
        $dS = if ($LastScreen) { [Pantheon.Vision]::ThumbDiff($Reading.Thumb, $LastScreen.Thumb) } else { 255 }
        $tA = [long](Get-PantheonValue $Reading 'T' 0); $tB = [long](Get-PantheonValue $LastScreen 'T' 0)
        $ageS = if ($tA -gt 0 -and $tB -gt 0) { $tA - $tB } else { [long]::MaxValue }   # no times (clean-up scan): change alone decides
        # Menu backgrounds move, so even a changed screen is kept at most every 3 s.
        if (-not $LastScreen -or ($dS -ge 10 -and $ageS -ge 3000) -or ($dS -ge 3 -and $ageS -ge 10000)) { return @{ Class = 'screen'; Why = 'menu or other screen' } }
        return @{ Class = 'duplicate'; Why = 'same screen as the last kept one' }
    }
    if (-not $Reading.Plate -and ($Reading.Marked -or $Reading.Numbers)) {
        $what = @(); if ($Reading.Marked) { $what += 'enemies outlined in red' }; if ($Reading.Numbers) { $what += 'damage numbers' }
        if (-not $LastMarked -or [Pantheon.Vision]::ThumbDiff($Reading.Thumb, $LastMarked.Thumb) -ge 8) { return @{ Class = 'useful'; Why = ($what -join ', ') } }
        return @{ Class = 'duplicate'; Why = 'same view as the last kept one (' + ($what -join ', ') + ')' }
    }
    if (-not $Reading.Plate) {
        if ($SampleEvery -gt 0 -and $T - $LastSample -ge $SampleEvery) { return @{ Class = 'sample'; Why = 'no reference points; kept as a sample' } }
        return @{ Class = 'empty'; Why = 'no reference points' }
    }
    if (-not $Last -or -not $Last.Plate) { return @{ Class = 'useful'; Why = 'enemy plate' } }
    $why = @()
    if ([Math]::Abs($Reading.Fill - $Last.Fill) -ge 0.02) { $why += 'bar changed' }
    if ($Reading.Dmg -gt 0 -and [Math]::Abs($Reading.Dmg - $Last.Dmg) -ge 0.005) { $why += 'green part' }
    if ($Reading.Colours -ne $Last.Colours) { $why += 'health type' }
    if ($Reading.Statuses -ne $Last.Statuses) { $why += 'statuses' }
    if (($Reading.Armour -ge 0) -ne ($Last.Armour -ge 0) -or ($Reading.Armour -ge 0 -and [Math]::Abs($Reading.Armour - $Last.Armour) -ge 0.1)) { $why += 'armour icon' }
    if ($Reading.Name -and $Reading.Name -ne $Last.Name) { $why += 'enemy name' }
    if ($Reading.Level -gt 0 -and $Reading.Level -ne $Last.Level) { $why += 'level' }
    if ([Pantheon.Vision]::ThumbDiff($Reading.Thumb, $Last.Thumb) -ge 15) { $why += 'another view' }
    if ($why.Count) { return @{ Class = 'useful'; Why = ($why -join ', ') } }
    return @{ Class = 'duplicate'; Why = 'same readings as the last kept frame' }
}

function Get-PantheonCheckRules {
    # A fingerprint of the code that sorts frames (the readers and this module): when it changes, recordings are
    # checked again from the start.
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $text = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\helper\PantheonVision.cs')) + [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'Pantheon.Trainer.psm1'))
    $hash = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($text)); $sha.Dispose()
    return (($hash[0..7] | ForEach-Object { $_.ToString('x2') }) -join '')
}

function Read-PantheonCheckCache {
    # A recording's checked.json: what an earlier check found for each saved frame, and under which rules.
    param([string]$Dir)
    $p = Join-Path $Dir 'checked.json'
    if (-not (Test-Path -LiteralPath $p)) { return $null }
    try { return ([System.IO.File]::ReadAllText($p) | ConvertFrom-Json) } catch { return $null }
}

function Write-PantheonCheckCache {
    param([string]$Dir, [string]$Rules, $Items)
    $frames = [ordered]@{}
    foreach ($r in $Items) { $frames[(Split-Path $r.File -Leaf)] = [ordered]@{ class = $r.Class; why = $r.Why; plate = [bool]$r.Plate; bytes = [long]$r.Bytes } }
    $out = [ordered]@{ version = 1; rules = $Rules; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); note = 'What the Clean up check found for each saved frame; reused until the readers change or new frames appear.'; frames = $frames }
    [System.IO.File]::WriteAllText((Join-Path $Dir 'checked.json'), (ConvertTo-Json $out -Depth 4 -Compress), $script:Utf8)
}

function Update-PantheonCheckCache {
    # After a frame is shrunk or removed: keep its recording's checked.json in step (so it is not checked again).
    param([string]$Dir, [string]$Name, [long]$Bytes = -1)
    $c = Read-PantheonCheckCache -Dir $Dir
    if (-not $c -or -not $c.frames.PSObject.Properties[$Name]) { return }
    if ($Bytes -lt 0) { $c.frames.PSObject.Properties.Remove($Name) } else { $c.frames.$Name.bytes = $Bytes }
    [System.IO.File]::WriteAllText((Join-Path $Dir 'checked.json'), (ConvertTo-Json $c -Depth 4 -Compress), $script:Utf8)
}

function New-PantheonCleanupScan {
    # Sorts the saved frames of recordings as the recorder does now, a few at a time (Step-PantheonCleanupScan), so a
    # window stays responsive. A recording already checked under the same rules, with no new or changed frames, is
    # taken from its checked.json instead of being read again; -Full checks everything again.
    param([string]$Root, [int]$SampleEvery = 10000, [switch]$Full)
    Import-PantheonVision
    $rules = Get-PantheonCheckRules
    $queue = New-Object System.Collections.Generic.Queue[object]
    $results = New-Object System.Collections.Generic.List[object]
    $reused = 0; $scanned = @{}
    if (Test-Path -LiteralPath $Root) {
        foreach ($d in @(Get-ChildItem -LiteralPath $Root -Directory | Sort-Object Name)) {
            $fd = Join-Path $d.FullName 'frames'
            if (-not (Test-Path -LiteralPath $fd)) { continue }
            $files = @(Get-ChildItem -LiteralPath $fd -Filter *.png | Sort-Object Name)
            $cache = if ($Full) { $null } else { Read-PantheonCheckCache -Dir $d.FullName }
            $ok = $cache -and [string]$cache.rules -eq $rules
            if ($ok) { foreach ($f in $files) { $e = $cache.frames.PSObject.Properties[$f.Name]; if (-not $e -or [long]$e.Value.bytes -ne $f.Length) { $ok = $false; break } } }
            if ($ok) {
                foreach ($f in $files) { $e = $cache.frames.($f.Name); $results.Add([pscustomobject]@{ Dir = $d.FullName; Session = $d.Name; File = $f.FullName; T = [long]$f.BaseName; Bytes = $f.Length; Class = [string]$e.class; Why = [string]$e.why; Plate = [bool]$e.plate }); $reused++ }
                continue
            }
            $scanned[$d.FullName] = $true
            foreach ($f in $files) { $queue.Enqueue(@{ Dir = $d.FullName; Session = $d.Name; File = $f.FullName; Bytes = $f.Length; T = [long]$f.BaseName }) }
        }
    }
    return @{ Root = $Root; Queue = $queue; Total = $queue.Count; Done = 0; Finished = $false; Results = $results; SampleEvery = $SampleEvery; Rules = $rules; Reused = $reused; Scanned = $scanned
        Templates = (Get-PantheonGlyphTemplates -Root $Root); Session = ''; Last = $null; LastSample = 0; Cov = $null; LastScreen = $null; LastMarked = $null }
}

function Step-PantheonCleanupScan {
    param($Scan, [int]$Count = 4)
    for ($k = 0; $k -lt $Count -and $Scan.Queue.Count -gt 0; $k++) {
        $it = $Scan.Queue.Dequeue()
        if ($it.Session -ne $Scan.Session) { $Scan.Session = $it.Session; $Scan.Last = $null; $Scan.LastSample = 0; $Scan.Cov = New-PantheonTrainerCoverage; $Scan.LastScreen = $null; $Scan.LastMarked = $null }
        $b = $null
        try {
            $b = New-Object System.Drawing.Bitmap($it.File)
            $bar = [Pantheon.Vision]::ReadHealthBar($b)
            $plate = $null; $armour = $null
            if ($bar.Found) {
                $plate = Read-PantheonPlate -Bitmap $b -Bar $bar -Templates $Scan.Templates
                if (@($bar.Runs | Where-Object { $_.Colour -eq 'armour' }).Count) { $armour = [Pantheon.Vision]::ReadArmourIcon($b, $bar) }
            }
            Add-PantheonTrainerCoverage -Cov $Scan.Cov -Found $bar.Found -Fill $bar.Fill -Colours @($bar.Runs | ForEach-Object { $_.Colour }) -T $it.T -Left $(if ($bar.Found) { $bar.Left } else { -1 })
            $rd = Get-PantheonFrameReading -Bitmap $b -Bar $bar -Plate $plate -Armour $armour
            $v = Get-PantheonFrameValue -Reading $rd -Last $Scan.Last -T $it.T -LastSample $Scan.LastSample -SampleEvery $Scan.SampleEvery -Death ($Scan.Cov.Event -eq 'kill' -or $Scan.Cov.Event -eq 'likely') -LastScreen $Scan.LastScreen -LastMarked $Scan.LastMarked
            if ($v.Class -eq 'useful') { if ($rd.Plate) { $Scan.Last = $rd } else { $Scan.LastMarked = $rd } }
            if ($v.Class -eq 'screen') { $Scan.LastScreen = $rd }
            if ($v.Class -eq 'sample') { $Scan.LastSample = $it.T }
            $Scan.Results.Add([pscustomobject]@{ Dir = $it.Dir; Session = $it.Session; File = $it.File; T = $it.T; Bytes = $it.Bytes; Class = $v.Class; Why = $v.Why; Plate = [bool]$bar.Found })
        } catch {
            $Scan.Results.Add([pscustomobject]@{ Dir = $it.Dir; Session = $it.Session; File = $it.File; T = $it.T; Bytes = $it.Bytes; Class = 'unreadable'; Why = $_.Exception.Message; Plate = $false })
        } finally { if ($b) { $b.Dispose() } }
        $Scan.Done++
    }
    if ($Scan.Queue.Count -eq 0 -and -not $Scan.Finished) { if ($Scan.Total -gt 0) { Complete-PantheonCleanupScan -Scan $Scan }; $Scan.Finished = $true }
    return ($Scan.Queue.Count -eq 0)
}

function Complete-PantheonCleanupScan {
    # Saved frames are about a second apart: a frame with nothing found between two plate frames of the same recording
    # (each within 2.5 s) probably shows a plate the reader missed (numbers over it), so it is kept.
    param($Scan)
    foreach ($grp in @($Scan.Results | Group-Object Session)) {
        $list = @($grp.Group | Sort-Object T)
        for ($i = 0; $i -lt $list.Count; $i++) {
            $r = $list[$i]
            if ($r.Class -ne 'empty') { continue }
            $prev = $null; for ($j = $i - 1; $j -ge 0; $j--) { if ($list[$j].Plate) { $prev = $list[$j]; break } }
            $next = $null; for ($j = $i + 1; $j -lt $list.Count; $j++) { if ($list[$j].Plate) { $next = $list[$j]; break } }
            if ($prev -and $next -and $r.T - $prev.T -le 2500 -and $next.T - $r.T -le 2500) { $r.Class = 'useful'; $r.Why = 'between plate frames (a plate may be hidden)' }
        }
    }
    # Remember what was found, so the next check starts from here.
    if ($Scan.ContainsKey('Scanned')) {
        foreach ($dir in @($Scan.Scanned.Keys)) { Write-PantheonCheckCache -Dir $dir -Rules $Scan.Rules -Items @($Scan.Results | Where-Object { $_.Dir -eq $dir }) }
    }
}

function Remove-PantheonUselessFrames {
    # Deletes the frames a scan found useless ('duplicate', 'empty'), and notes each in the recording's purged.jsonl
    # (frame, class, why) and its session.json (purged count), so the log keeps what they showed.
    param([object[]]$Results)
    $n = 0; $bytes = 0L
    foreach ($grp in @($Results | Where-Object { $_.Class -eq 'duplicate' -or $_.Class -eq 'empty' } | Group-Object Dir)) {
        $lines = New-Object System.Text.StringBuilder
        $gone = 0
        foreach ($r in $grp.Group) {
            if (-not (Test-Path -LiteralPath $r.File)) { continue }
            Remove-Item -LiteralPath $r.File -Force
            Update-PantheonCheckCache -Dir $r.Dir -Name (Split-Path $r.File -Leaf)
            $gone++; $n++; $bytes += $r.Bytes
            [void]$lines.AppendLine((ConvertTo-Json ([ordered]@{ frame = 'frames\' + (Split-Path $r.File -Leaf); t = $r.T; class = $r.Class; why = $r.Why; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }) -Compress))
        }
        if ($gone) {
            [System.IO.File]::AppendAllText((Join-Path $grp.Name 'purged.jsonl'), $lines.ToString(), $script:Utf8)
            $sj = Join-Path $grp.Name 'session.json'
            if (Test-Path -LiteralPath $sj) {
                try {
                    $info = [System.IO.File]::ReadAllText($sj) | ConvertFrom-Json
                    $before = [int](Get-PantheonValue $info 'purged' 0)
                    if ($info.PSObject.Properties['purged']) { $info.purged = $before + $gone } else { $info | Add-Member -NotePropertyName purged -NotePropertyValue ($before + $gone) }
                    [System.IO.File]::WriteAllText($sj, (ConvertTo-Json $info -Depth 8), $script:Utf8)
                } catch { }
            }
        }
    }
    return @{ Frames = $n; Bytes = $bytes }
}

function Get-PantheonShrinkPlan {
    # From a clean-up scan: the kept gameplay frames (useful, death, sample) that can keep only their areas of interest.
    # Per recording, one gameplay frame every FullEvery ms stays whole (the map is not learned yet); menus stay whole;
    # frames already shrunk (shrunk.jsonl) are left alone.
    param([object[]]$Results, [int]$FullEvery = 60000)
    $plan = New-Object System.Collections.Generic.List[object]
    foreach ($grp in @($Results | Group-Object Dir)) {
        $done = @{}
        $sp = Join-Path $grp.Name 'shrunk.jsonl'
        if (Test-Path -LiteralPath $sp) { foreach ($l in [System.IO.File]::ReadLines($sp)) { try { $done[[string](ConvertFrom-Json $l).frame] = $true } catch { } } }
        $lastFull = -1L
        foreach ($r in @($grp.Group | Where-Object { 'useful', 'death', 'sample' -contains $_.Class } | Sort-Object T)) {
            $rel = 'frames\' + (Split-Path $r.File -Leaf)
            if ($done.ContainsKey($rel)) { continue }
            if ($lastFull -lt 0 -or $r.T - $lastFull -ge $FullEvery) { $lastFull = $r.T; continue }
            $plan.Add($r)
        }
    }
    return $plan
}

function Invoke-PantheonShrinkFrame {
    # Keeps only the areas of interest of one saved frame (blacks out the rest and saves it again), and notes it in the
    # recording's shrunk.jsonl. Returns the bytes saved.
    param($Item)
    if (-not (Test-Path -LiteralPath $Item.File)) { return 0 }
    $before = (Get-Item -LiteralPath $Item.File).Length
    $tmp = $Item.File + '.tmp'
    $b = New-Object System.Drawing.Bitmap($Item.File)
    try {
        $bmp = New-Object System.Drawing.Bitmap($b)   # a copy, so the file is not locked while it is replaced
    } finally { $b.Dispose() }
    try {
        $bar = [Pantheon.Vision]::ReadHealthBar($bmp)
        $areas = [Pantheon.Vision]::InterestAreas($bmp, $bar, [Pantheon.Vision]::ReadLargeMap($bmp))
        [Pantheon.Vision]::MaskOutside($bmp, $areas)
        $bmp.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally { $bmp.Dispose() }
    Move-Item -LiteralPath $tmp -Destination $Item.File -Force
    $after = (Get-Item -LiteralPath $Item.File).Length
    Update-PantheonCheckCache -Dir $Item.Dir -Name (Split-Path $Item.File -Leaf) -Bytes $after
    $line = [ordered]@{ frame = 'frames\' + (Split-Path $Item.File -Leaf); areas = @($areas | ForEach-Object { '{0},{1},{2},{3}' -f $_.X, $_.Y, $_.Width, $_.Height }); before = $before; after = $after; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    [System.IO.File]::AppendAllText((Join-Path $Item.Dir 'shrunk.jsonl'), (ConvertTo-Json $line -Compress) + [Environment]::NewLine, $script:Utf8)
    return ($before - $after)
}

# ---------- Timed runs: a score for how much a recording got within its time ----------
# Points per item (owner asked for a timer and a score, 2026-11-21). Counts come from the recording's own tally.
$script:ScoreItems = @(
    @{ Id = 'killsSure'; Title = 'Enemies seen to the very end'; Points = 10 }
    @{ Id = 'killsOther'; Title = 'Other enemies finished'; Points = 5 }
    @{ Id = 'killsLikely'; Title = 'Likely enemies finished (bar dropping when the plate vanished)'; Points = 2 }
    @{ Id = 'names'; Title = 'Different enemies named'; Points = 8 }
    @{ Id = 'hpTypes'; Title = 'Health types seen (armour, health, shields, overshields, overguard)'; Points = 5 }
    @{ Id = 'statuses'; Title = 'Status types seen'; Points = 4 }
    @{ Id = 'greenDot'; Title = 'Damage-over-time still to come (green) with its statuses read (per 5 frames)'; Points = 1 }
    @{ Id = 'armour'; Title = 'Armour icon readings (per 5 frames)'; Points = 1 }
    @{ Id = 'low'; Title = 'Nearly empty bars (per 5 frames)'; Points = 1 }
    @{ Id = 'mapOpens'; Title = 'Times the large map was opened'; Points = 3 }
    @{ Id = 'facings'; Title = 'Directions faced (eighths of a circle)'; Points = 2 }
    @{ Id = 'newIcons'; Title = 'Frames with status icons new to Pantheon (per 5 frames)'; Points = 2 }
)

function Get-PantheonTimedScore {
    # The score of one recording's tally: each item's count, its points and the total; per minute over $Minutes.
    param($Summary, [double]$Minutes)
    $get = { param($k) [int](Get-PantheonValue $Summary $k 0) }
    $colours = Get-PantheonValue $Summary 'colours' $null
    $statuses = Get-PantheonValue $Summary 'statuses' $null
    $names = Get-PantheonValue $Summary 'names' $null
    $keysOf = { param($o) if (-not $o) { @() } elseif ($o -is [System.Collections.IDictionary]) { @($o.Keys) } else { @($o.PSObject.Properties | ForEach-Object { $_.Name }) } }
    $counts = @{
        killsSure = & $get 'killsSure'
        killsOther = [Math]::Max(0, (& $get 'kills') - (& $get 'killsSure'))
        killsLikely = & $get 'likelyKills'
        names = @(& $keysOf $names).Count
        hpTypes = @('armour', 'health', 'shield', 'overshield', 'overguard' | Where-Object { [int](Get-PantheonValue $colours $_ 0) -gt 0 }).Count
        statuses = @(& $keysOf $statuses | Where-Object { [int](Get-PantheonValue $statuses $_ 0) -gt 0 }).Count
        greenDot = [int][Math]::Floor((& $get 'greenWithDot') / 5)
        armour = [int][Math]::Floor((& $get 'armourFrames') / 5)
        low = [int][Math]::Floor((& $get 'lowFrames') / 5)
        mapOpens = & $get 'mapOpens'
        facings = @(@(Get-PantheonValue $Summary 'facings' @()) | Where-Object { [int]$_ -gt 0 }).Count
        newIcons = [int][Math]::Floor((& $get 'unknownIconFrames') / 5)
    }
    $items = @(); $total = 0
    foreach ($it in $script:ScoreItems) {
        $n = [int]$counts[$it.Id]; $pts = $n * $it.Points; $total += $pts
        $items += [pscustomobject]@{ Id = $it.Id; Title = $it.Title; Count = $n; Points = $pts }
    }
    return [pscustomobject]@{ Total = $total; Minutes = $Minutes; PerMinute = $(if ($Minutes -gt 0) { [Math]::Round($total / $Minutes, 1) } else { 0 }); Items = $items }
}

function Save-PantheonTimedRun {
    # Adds a finished timed run to timed-runs.jsonl in the trainer folder (for comparing runs) and returns the best before it.
    param([string]$Root, [string]$Session, $Score, [double]$Minutes)
    $p = Join-Path $Root 'timed-runs.jsonl'
    $best = $null
    if (Test-Path -LiteralPath $p) { foreach ($l in [System.IO.File]::ReadLines($p)) { try { $r = ConvertFrom-Json $l; if (-not $best -or [double]$r.perMinute -gt [double]$best.perMinute) { $best = $r } } catch { } } }
    $line = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); session = $Session; minutes = $Minutes; score = $Score.Total; perMinute = $Score.PerMinute
        items = [ordered]@{} }
    foreach ($it in $Score.Items) { $line.items[$it.Id] = [ordered]@{ count = $it.Count; points = $it.Points } }
    [System.IO.File]::AppendAllText($p, (ConvertTo-Json $line -Compress -Depth 4) + [Environment]::NewLine, $script:Utf8)
    return $best
}

function Get-PantheonBestTimedRun {
    param([string]$Root)
    $p = Join-Path $Root 'timed-runs.jsonl'
    $best = $null
    if (Test-Path -LiteralPath $p) { foreach ($l in [System.IO.File]::ReadLines($p)) { try { $r = ConvertFrom-Json $l; if (-not $best -or [double]$r.perMinute -gt [double]$best.perMinute) { $best = $r } } catch { } } }
    return $best
}

# ---------- One recording ----------
function New-PantheonTrainerSession {
    # SampleEvery: seconds between kept frames that hold no reference points (0 = keep none).
    # FullEvery: seconds between gameplay frames kept whole (the others keep only the areas of interest; menus are
    # always kept whole). Whole frames let the minimap and large map be learned once a recording shows them.
    # Mask: gameplay frames keep only the areas of interest, with a whole frame every FullEvery seconds (whole frames are
    # about 5 MB for a whole frame, cut ones a fifth of that; damage numbers and icons are saved as their own crops anyway).
    # The whole frames are what the dataset's reserve is picked from (plan 15). -Mask:$false keeps every frame whole.
    param([string]$Folder, [double]$PerSecond = 4, [double]$SampleEvery = 10, [int]$MaxFrames = 3000, [double]$MaxGB = 5, [int]$OcrEvery = 1000, [int]$MaxGlyphs = 3000, [double]$FullEvery = 10, [bool]$Mask = $true)
    Import-PantheonVision
    $root = Get-PantheonTrainerFolder -Folder $Folder
    $name = Get-Date -Format 'yyyyMMdd-HHmmss'
    $dir = Join-Path $root $name
    [void](New-Item -ItemType Directory -Path (Join-Path $dir 'frames') -Force)
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $info = [ordered]@{ version = 3; session = $name; startedAt = $now; perSecond = $PerSecond; sampleEvery = $SampleEvery
        note = 'Frames of the Warframe window, saved while it was in front, a log of what the readers saw, and the status icons caught (glyphs). Delete this folder any time.' }
    [System.IO.File]::WriteAllText((Join-Path $dir 'session.json'), (ConvertTo-Json $info), $script:Utf8)
    return @{
        Root = $root; Dir = $dir; Name = $name; Info = $info; MaxFrames = $MaxFrames; MaxBytes = [long]($MaxGB * 1GB); SampleEvery = [int]($SampleEvery * 1000); FullEvery = [long]($FullEvery * 1000); LastFull = 0L; Mask = [bool]$Mask
        Writer = (New-Object System.IO.StreamWriter((Join-Path $dir 'log.jsonl'), $true, $script:Utf8))
        Looked = 0; Saved = 0; BarFrames = 0; LastSave = 0; LastFill = -1.0; LastBar = $null; LastPlate = $null; Coverage = (New-PantheonTrainerCoverage)
        RootBytes = (Get-PantheonTrainerSize -Folder $root); LastSizeCheck = $now; LimitReached = $false
        Templates = (Get-PantheonGlyphTemplates -Root $root); OcrEvery = $OcrEvery; LastOcr = 0; Glyphs = 0; MaxGlyphs = $MaxGlyphs; LastGlyphs = 0
        Counts = @{}; Pools = @{}; Shown = $null; MapOpen = $false; Hits = (New-Object System.Collections.Generic.List[object]); Track = (New-Object System.Collections.Generic.List[object])
        Weapon = $null; WeaponRead = ''; LastAmmo = $null; Rates = (New-Object System.Collections.Generic.List[double]); LastHits = 0; LastHud = 0; HeatSince = 0; FightHits = 0; LastEstimate = $null
        NumberTemplates = (Get-PantheonNumberTemplates -Root $root)
        LastKept = $null; LastSample = 0; LastValue = $null; LastArmour = $null; LastScreen = $null; LastMarked = $null
        Kept = @{ useful = 0; death = 0; sample = 0; screen = 0; duplicate = 0; empty = 0 }
    }
}

function Step-PantheonTrainer {
    # One frame: read the bar, plate and armour icon, log it, and keep the frame only when it is worth keeping
    # (Get-PantheonFrameValue). The bitmap is taken over: either saved (and disposed) in the background, or disposed here.
    param($State, [System.Drawing.Bitmap]$Bitmap, [long]$Now)
    $State.Looked++
    $bar = [Pantheon.Vision]::ReadHealthBar($Bitmap)
    $plate = $null; $name = ''; $level = 0; $hp = -1.0; $pool = $null; $State.Shown = $null; $armour = $null
    $f = $State.Coverage.Fight
    if ($bar.Found) {
        $State.BarFrames++
        $doOcr = ($Now - $State.LastOcr) -ge $State.OcrEvery
        $plate = Read-PantheonPlate -Bitmap $Bitmap -Bar $bar -Templates $State.Templates -Ocr:$doOcr
        if (@($bar.Runs | Where-Object { $_.Colour -eq 'armour' }).Count) { $armour = [Pantheon.Vision]::ReadArmourIcon($Bitmap, $bar) }
        if ($doOcr) {
            $State.LastOcr = $Now
            if ($plate.Counted) { $State.Counts = @{}; foreach ($k in @($plate.Statuses.Keys)) { $State.Counts[$k] = $plate.Statuses[$k] } }
        } else {
            # Between OCR reads, keep the last stack counts for icons still shown.
            foreach ($k in @($plate.Statuses.Keys)) { if ($State.Counts.ContainsKey($k)) { $plate.Statuses[$k] = $State.Counts[$k] } }
        }
        # Icons are kept for the Review icons tab, at most twice a second.
        if ($plate.Glyphs.Count -and $State.Glyphs -lt $State.MaxGlyphs -and ($Now - $State.LastGlyphs) -ge 500) {
            $State.Glyphs += Save-PantheonGlyphCrops -Dir $State.Dir -Session $State.Name -Bitmap $Bitmap -Glyphs $plate.Glyphs -T $Now
            $State.LastGlyphs = $Now
        }
        # Name and level: what most reads of this fight said (one-off misreads lose the vote).
        $name = if ($plate.Name) { $plate.Name.Name } else { '' }
        $level = $plate.Level
        if ($f -and -not ($name -and $f.Name -and $name -ne $f.Name)) {
            $nv = $f.NameVotes.Clone(); if ($name) { $nv[$name] = 1 + [int](Get-PantheonValue $nv $name 0) }
            $lv = $f.LevelVotes.Clone(); if ($level -gt 0) { $lv[[string]$level] = 1 + [int](Get-PantheonValue $lv ([string]$level) 0) }
            if ($nv.Count) { $name = ($nv.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 1).Key }
            if ($lv.Count) { $level = [int](($lv.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 1).Key) }
        }
        if ($name -and $level -gt 0 -and (Import-PantheonEnemies).Map.ContainsKey($name)) {
            $key = $name + '@' + $level
            if (-not $State.Pools.ContainsKey($key)) { $State.Pools[$key] = Get-PantheonEnemyScaled -Record (Import-PantheonEnemies).Map[$name] -Level $level }
            $pool = $State.Pools[$key]
            $hp = $bar.Damage * ($pool.Health + $pool.Shield)
        }
    }
    $State.LastPlate = $plate
    $State.LastArmour = $armour
    if ($Now - $State.LastSizeCheck -gt 30000) { $State.RootBytes = Get-PantheonTrainerSize -Folder $State.Root; $State.LastSizeCheck = $Now }
    $State.LimitReached = $State.Saved -ge $State.MaxFrames -or $State.RootBytes -ge $State.MaxBytes
    $w = $Bitmap.Width; $h = $Bitmap.Height
    if ($bar.Found) { $State.LastFill = $bar.Fill }
    $State.LastBar = $bar
    $statuses = if ($plate) { $plate.Statuses } else { $null }
    Add-PantheonTrainerCoverage -Cov $State.Coverage -Found $bar.Found -Fill $bar.Fill -Colours @($bar.Runs | ForEach-Object { $_.Colour }) -T $Now `
        -Damage $bar.Damage -Left $(if ($bar.Found) { $bar.Left } else { -1 }) -Name $name -Statuses $statuses -Hp $hp -Unknown $(if ($plate) { $plate.Unknown } else { 0 }) -Level $level -Overguard $bar.Overguard -Pool $(if ($pool) { $pool.Health + $pool.Shield } else { 0 })
    # Keep the frame only if it holds reference points that changed (or is a death, or a thin no-plate sample).
    # The context watcher (about once a second): which screen this is, and a sample of each new screen.
    $screen = $null
    if (-not $State.ContainsKey('LastWatch')) { $State.LastWatch = 0L }
    if ($Now - $State.LastWatch -ge 1000) { $State.LastWatch = $Now; try { $screen = Step-PantheonWatcher -State $State -Bitmap $Bitmap -Now $Now -Combat ([bool]$bar.Found); $State.Screen = $screen } catch { } }
    # Weapon (about once a second) and damage numbers (every 400 ms), before the frame is masked or saved.
    # Weapon OCR every 2 s and damage numbers every 800 ms (each costs 0.1-0.25 s of CPU; numbers float for ~1.5 s).
    if ($Now - $State.LastHud -ge 2000) { $State.LastHud = $Now; try { [void](Update-PantheonWeapon -State $State -Bitmap $Bitmap -Now $Now) } catch { } }
    $stNow = if ($plate) { $plate.Statuses } else { $null }
    if ($stNow -and $stNow.Contains('Heat')) { if ($State.HeatSince -eq 0) { $State.HeatSince = $Now } } else { $State.HeatSince = 0 }
    $newHits = @()
    if ($Now - $State.LastHits -ge 800 -and (Test-PantheonInMission -Screen $(if ($State.ContainsKey('Screen')) { $State.Screen } else { $null }) -Bar $bar -Bitmap $Bitmap)) {
        # Only in a mission (owner): on menus, ordinary text was taken for damage numbers.
        $State.LastHits = $Now
        try { $newHits = @(Add-PantheonHitSamples -State $State -Bitmap $Bitmap -Bar $bar -Now $Now -Name $name -Level $level -Statuses $stNow -Scaled $pool -Faction $(if ($pool) { $pool.Faction } else { '' })) } catch { }
    }
    $map = [Pantheon.Vision]::ReadLargeMap($Bitmap)
    # The minimap's arrow (top left; its spot is still to be confirmed by a recording): which way the character faces.
    # (Read before the frame goes to the background saver.)
    $mini = [Pantheon.Vision]::ReadMinimapArrow($Bitmap)
    $reading = Get-PantheonFrameReading -Bitmap $Bitmap -Bar $bar -Plate $plate -Armour $armour -Name $name -Level $level -Map $map
    $reading.T = $Now
    $value = Get-PantheonFrameValue -Reading $reading -Last $State.LastKept -T $Now -LastSample $State.LastSample -SampleEvery $State.SampleEvery -Death ($State.Coverage.Event -eq 'kill' -or $State.Coverage.Event -eq 'likely') -LastScreen $State.LastScreen -LastMarked $State.LastMarked
    $State.LastValue = $value
    $State.Kept[$value.Class]++
    if ($value.Class -eq 'useful') { if ($reading.Plate) { $State.LastKept = $reading } else { $State.LastMarked = $reading } }
    if ($value.Class -eq 'screen') { $State.LastScreen = $reading }
    if ($value.Class -eq 'sample') { $State.LastSample = $Now }
    $cv = $State.Coverage
    if ($armour -and $armour.Found) { $cv.armourFrames++ }
    if (-not $reading.Hud -and -not $reading.Plate) { $cv.screenFrames++ }
    if ($reading.Marked) { $cv.markedFrames++ }
    if ($reading.Numbers) { $cv.numbersFrames++ }
    if ($reading.Map) { $cv.mapFrames++; if (-not $State.MapOpen) { $cv.mapOpens++ } }
    $State.MapOpen = [bool]$reading.Map
    # Which way the character faces, in eighths of a circle (from the large map, else the minimap).
    $face = if ($map.Found) { $map.ArrowAngle } elseif ($mini.Found) { $mini.ArrowAngle } else { -1 }
    if ($face -ge 0) { $cv.facings[[int][Math]::Floor((($face + 22.5) % 360) / 45)]++ }
    if ('useful', 'death', 'sample', 'screen' -contains $value.Class) { $cv.keptFrames++ } else { $cv.skippedFrames++ }
    $file = $null
    $kept = $null; $areas = $null
    if (-not $State.LimitReached -and ('useful', 'death', 'sample', 'screen' -contains $value.Class)) {
        $file = 'frames\' + $Now + '.png'
        $State.Saved++; $State.LastSave = $Now
        # Menus and one gameplay frame every FullEvery are kept whole; other frames keep only the areas of interest.
        if (-not $State.Mask -or $value.Class -eq 'screen' -or $State.LastFull -eq 0 -or $Now - $State.LastFull -ge $State.FullEvery) {
            $kept = 'whole'; if ($value.Class -ne 'screen') { $State.LastFull = $Now }
            $State.RootBytes += 5MB   # estimate until the next size check
        } else {
            $areas = [Pantheon.Vision]::InterestAreas($Bitmap, $bar, $map)
            [Pantheon.Vision]::MaskOutside($Bitmap, $areas)
            $kept = 'areas'
            $State.RootBytes += 800KB
        }
        [Pantheon.Vision]::SavePngInBackground($Bitmap, (Join-Path $State.Dir $file))
    } else { $Bitmap.Dispose() }
    $nf = $State.Coverage.Fight
    if ($plate -and $nf) {
        if ($plate.Name) { $k = $plate.Name.Name; $nf.NameVotes[$k] = 1 + [int](Get-PantheonValue $nf.NameVotes $k 0) }
        if ($plate.Level -gt 0) { $k = [string]$plate.Level; $nf.LevelVotes[$k] = 1 + [int](Get-PantheonValue $nf.LevelVotes $k 0) }
        if ($name) { $nf.Name = $name }
        $nf.Level = $level
    }
    $faction = ''
    if ($pool) { $faction = $pool.Faction } elseif ($name -and (Import-PantheonEnemies).Map.ContainsKey($name)) { $faction = [string](Get-PantheonValue (Import-PantheonEnemies).Map[$name].General 'Faction' '') } elseif ($name -match 'Eximus$') { $faction = 'Eximus' }
    if ($bar.Found) { $State.Shown = @{ Name = $name; Level = $level; Faction = $faction; Hp = $hp; Pool = $pool } }
    $line = [ordered]@{ t = $Now; w = $w; h = $h; bar = $bar.Found; fill = $(if ($bar.Found) { [Math]::Round($bar.Fill, 4) } else { $null })
        dmg = $(if ($bar.Found) { [Math]::Round($bar.Damage, 4) } else { $null })   # green: damage the DoTs will still do
        now = $(if ($bar.Found) { [Math]::Round($bar.Fill + $bar.Damage, 4) } else { $null })   # health now (fill + green)
        y = $bar.Y; left = $bar.Left; right = $bar.Right; runs = @($bar.Runs | ForEach-Object { $_.Colour + ':' + $_.X0 + '-' + $_.X1 }); frame = $file
        value = $value.Class; why = $value.Why }
    if ($kept) { $line.kept = $kept; if ($areas) { $line.areas = @($areas | ForEach-Object { '{0},{1},{2},{3}' -f $_.X, $_.Y, $_.Width, $_.Height }) } }
    if ($armour -and $armour.Found) { $line.armour = [Math]::Round($armour.Integrity, 3) }
    if ($bar.Found -and $bar.Overguard -ge 0) { $line.overguard = [Math]::Round($bar.Overguard, 3) }
    if ($screen) { $line.screen = [ordered]@{ kind = $screen.Kind; d = $screen.Distance; sure = $screen.Confident; from = $screen.From; hint = $screen.Hint; ms = $screen.Ms } }
    if ($newHits.Count) { $line.hits = @($newHits | ForEach-Object { [ordered]@{ v = $_.v; kind = $_.tier; layer = $_.layer; status = $_.status; base = $_.base } }) }
    if ($State.Weapon) { $line.weapon = $State.Weapon.Name }
    if ($State.LastAmmo) { $line.mag = $State.LastAmmo.mag }
    if ($map.Found) { $line.map = [ordered]@{ area = ('{0},{1},{2},{3}' -f $map.Area.X, $map.Area.Y, $map.Area.Width, $map.Area.Height); facing = $map.ArrowAngle; fit = [Math]::Round($map.ArrowFit, 2); enemies = $map.EnemyMarks } }
    if ($mini.Found) { $line.minimap = [ordered]@{ facing = $mini.ArrowAngle; fit = [Math]::Round($mini.ArrowFit, 2); at = ('{0},{1}' -f $mini.ArrowX, $mini.ArrowY) } }
    if ($plate) {
        $line.statuses = $plate.Statuses
        if ($plate.Unknown) { $line.unknownIcons = $plate.Unknown }
        if ($plate.Read) { $line.nameRead = $plate.Read }
        if ($name) { $line.name = $name }
        if ($level) { $line.level = $level }
        if ($pool) { $line.faction = $pool.Faction; $line.pool = [Math]::Round($pool.Health + $pool.Shield); if ($hp -gt 0) { $line.hp = [Math]::Round($hp) } }   # hp: the green part in hit points (DoT damage still to come)
    }
    if ($State.Coverage.Event -eq 'kill' -or $State.Coverage.Event -eq 'likely') { $line.event = $State.Coverage.Event; $line.kill = $State.Coverage.LastKill }
    $State.Writer.WriteLine((ConvertTo-Json $line -Compress -Depth 4)); $State.Writer.Flush()
    return $bar
}

function Close-PantheonTrainerSession {
    param($State)
    if (-not $State -or -not $State.Writer) { return }
    [void][Pantheon.Vision]::WaitForSaves(10000)
    $State.Writer.Dispose(); $State.Writer = $null
    $State.Info.stoppedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $State.Info.looked = $State.Looked; $State.Info.saved = $State.Saved; $State.Info.barFrames = $State.BarFrames; $State.Info.glyphs = $State.Glyphs
    $State.Info.frames = [ordered]@{ useful = $State.Kept.useful; death = $State.Kept.death; screen = $State.Kept.screen; sample = $State.Kept.sample; duplicate = $State.Kept.duplicate; empty = $State.Kept.empty }
    $State.Info.coverage = Get-PantheonTrainerSummary $State.Coverage
    # DPS: the estimate from sampled hits for the whole recording and for each fight measured from the bar.
    $est = Get-PantheonDpsEstimate -State $State -Hits $State.Hits.ToArray()
    if ($est) { $State.Info.dpsEstimate = $est }
    foreach ($fd in $State.Info.coverage.fightDps) {
        $fh = @($State.Hits | Where-Object { $_.t -ge $fd.t0 - 500 -and $_.t -le $fd.t1 + 500 })
        if ($fh.Count -ge 3) { $e = Get-PantheonDpsEstimate -State $State -Hits $fh; $fd.estDps = $e.dps; $fd.hitsRead = $e.hits; $fd.avgHit = $e.avgHit }
    }
    $State.Info.hitsRead = $State.Hits.Count
    if ($State.ContainsKey('Burst') -and $State.Burst) { $State.Info.burst = $State.Burst }
    if ($State.ContainsKey('WatcherMs') -and $State.WatcherMs.Count) { $a = $State.WatcherMs.ToArray(); $State.Info.watcher = [ordered]@{ looks = $a.Count; avgMs = [Math]::Round(($a | Measure-Object -Average).Average, 2); maxMs = [Math]::Round(($a | Measure-Object -Maximum).Maximum, 2); samples = $State.ScreenSamples } }
    [System.IO.File]::WriteAllText((Join-Path $State.Dir 'session.json'), (ConvertTo-Json $State.Info -Depth 6), $script:Utf8)
}

function Export-PantheonTrainerGlyphs {
    # Catches the status icons in a recording's saved frames (for recordings made before the trainer caught them
    # itself), so they appear in the Review icons tab. Skips a recording that already has glyphs.jsonl.
    param([string]$Dir, [string]$Root)
    if (Test-Path -LiteralPath (Join-Path $Dir 'glyphs.jsonl')) { return 0 }
    Import-PantheonVision
    $templates = Get-PantheonGlyphTemplates -Root $Root
    $session = Split-Path $Dir -Leaf
    $n = 0
    foreach ($fp in @(Get-ChildItem -LiteralPath (Join-Path $Dir 'frames') -Filter *.png | Sort-Object Name)) {
        $b = New-Object System.Drawing.Bitmap($fp.FullName)
        try {
            $bar = [Pantheon.Vision]::ReadHealthBar($b)
            if (-not $bar.Found) { continue }
            $plate = Read-PantheonPlate -Bitmap $b -Bar $bar -Templates $templates
            if ($plate.Glyphs.Count) { $n += Save-PantheonGlyphCrops -Dir $Dir -Session $session -Bitmap $b -Glyphs $plate.Glyphs -T ([long]$fp.BaseName) -Frame ('frames\' + $fp.Name) }
        } finally { $b.Dispose() }
    }
    return $n
}

# ---------- Labelled snapshots (docs/planning/16-labelled-snapshots.md) ----------
# One whole screenshot of a menu, taken on purpose with its variables confirmed as it is taken: which menu and layout,
# the player's picks, the display settings. Each is <root>\snapshots\<unix ms>.png with <unix ms>.json beside it. Its
# fields (areas of text: what the reader found, what the player marked) are kept as fractions of the picture, so they
# carry to other window sizes.
$script:SnapshotPlan = $null
function Get-PantheonSnapshotPlan {
    # The menus in order of importance, their layouts and the variables (trainer\learned\snapshot-menus.json).
    if (-not $script:SnapshotPlan) { $script:SnapshotPlan = [System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'learned\snapshot-menus.json')) | ConvertFrom-Json }
    return $script:SnapshotPlan
}
function Get-PantheonSnapshotFolder { param([string]$Root) return (Join-Path $Root 'snapshots') }
function Get-PantheonSnapshotLayout {
    # A menu's layout from the plan, or $null. Its 'chosen' holds the menu's picks and then the layout's own.
    param([string]$Screen, [string]$Layout)
    $m = @((Get-PantheonSnapshotPlan).menus | Where-Object { $_.screen -eq $Screen }) | Select-Object -First 1
    if (-not $m) { return $null }
    $l = @($m.layouts | Where-Object { $_.name -eq $Layout }) | Select-Object -First 1
    if (-not $l) { return $null }
    $ch = @($m.chosen) + @($(if ($l.PSObject.Properties['chosen']) { $l.chosen } else { @() })) | Where-Object { $_ }
    return [pscustomobject]@{ Screen = [string]$m.screen; Rank = [int]$m.rank; Layout = [string]$l.name; How = [string]$l.how; Chosen = @($ch) }
}
function Get-PantheonAspectName {
    param([int]$Width, [int]$Height)
    if ($Width -le 0 -or $Height -le 0) { return '' }
    $r = $Width / [double]$Height
    foreach ($a in @(@('16:9', (16 / 9.0)), @('21:9', (64 / 27.0)), @('21:9', (43 / 18.0)), @('16:10', 1.6), @('32:9', (32 / 9.0)), @('4:3', (4 / 3.0)), @('5:4', 1.25))) { if ([Math]::Abs($r - $a[1]) -lt 0.02) { return [string]$a[0] } }
    return ('{0:0.00}:1' -f $r)
}
function Get-PantheonSnapshotDisplay {
    # The display settings carried from one snapshot to the next (snapshots\display.json), by variable name.
    param([string]$Root)
    $out = [ordered]@{}
    foreach ($v in (Get-PantheonSnapshotPlan).display) { $out[[string]$v.name] = [string]$v.default }
    $p = Join-Path (Get-PantheonSnapshotFolder $Root) 'display.json'
    if (Test-Path -LiteralPath $p) {
        try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json; foreach ($pr in $j.PSObject.Properties) { if ($out.Contains($pr.Name)) { $out[$pr.Name] = [string]$pr.Value } } } catch { }
    }
    return $out
}
function Set-PantheonSnapshotDisplay {
    param([string]$Root, $Display)
    $dir = Get-PantheonSnapshotFolder $Root
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    $out = [ordered]@{}
    foreach ($v in (Get-PantheonSnapshotPlan).display) { $n = [string]$v.name; if ($Display.Contains($n)) { $out[$n] = [string]$Display[$n] } }
    [System.IO.File]::WriteAllText((Join-Path $dir 'display.json'), ($out | ConvertTo-Json), (New-Object System.Text.UTF8Encoding($false)))
}
function Write-PantheonSnapshot {
    param([string]$Root, $Record)
    $p = Join-Path (Get-PantheonSnapshotFolder $Root) ([string]$Record.id + '.json')
    $tmp = $p + '.tmp'
    [System.IO.File]::WriteAllText($tmp, ($Record | ConvertTo-Json -Depth 6), (New-Object System.Text.UTF8Encoding($false)))
    if (Test-Path -LiteralPath $p) { [System.IO.File]::Delete($p) }
    [System.IO.File]::Move($tmp, $p)
}
function Get-PantheonSnapshot {
    # One snapshot's record with Fields in the picture's pixels (X, Y, W, H), or $null.
    param([string]$Root, [string]$Id)
    $p = Join-Path (Get-PantheonSnapshotFolder $Root) ($Id + '.json')
    if (-not (Test-Path -LiteralPath $p)) { return $null }
    try { $j = [System.IO.File]::ReadAllText($p) | ConvertFrom-Json } catch { return $null }
    $w = [int]$j.width; $h = [int]$j.height; $n = 0
    $fields = @(foreach ($f in @($j.fields)) {
        if (-not $f) { continue }
        $n++
        [pscustomobject]@{ N = $n; Kind = [string]$f.kind; Name = [string]$f.name; Says = [string]$f.says; Read = [string]$f.read; Origin = [string]$f.origin
            Carried = [bool]$(if ($f.PSObject.Properties['carried']) { $f.carried } else { $false })
            Placed = [bool]$(if ($f.PSObject.Properties['placed']) { $f.placed } else { $false }); LayoutName = [string]$(if ($f.PSObject.Properties['layoutName']) { $f.layoutName } else { '' }); LayoutSays = [string]$(if ($f.PSObject.Properties['layoutSays']) { $f.layoutSays } else { '' })
            X = [int][Math]::Round([double]$f.fx * $w); Y = [int][Math]::Round([double]$f.fy * $h); W = [int][Math]::Max(1, [Math]::Round([double]$f.fw * $w)); H = [int][Math]::Max(1, [Math]::Round([double]$f.fh * $h)) }
    })
    $chosen = [ordered]@{}; if ($j.chosen) { foreach ($pr in $j.chosen.PSObject.Properties) { $chosen[$pr.Name] = [string]$pr.Value } }
    $display = [ordered]@{}; if ($j.display) { foreach ($pr in $j.display.PSObject.Properties) { $display[$pr.Name] = [string]$pr.Value } }
    # (A check snapshot gives up its full picture once it is done: a small preview stays, for the eye only.)
    $full = Join-Path (Get-PantheonSnapshotFolder $Root) ([string]$j.file); $small = Join-Path (Get-PantheonSnapshotFolder $Root) ([string]$j.id + '.preview.jpg')
    $isPreview = (-not (Test-Path -LiteralPath $full)) -and (Test-Path -LiteralPath $small)
    return [pscustomobject]@{ Id = [string]$j.id; At = [long]$j.at; Image = $(if ($isPreview) { $small } else { $full }); Preview = $isPreview; Width = $w; Height = $h; Aspect = [string]$j.aspect
        Kind = [string]$(if ($j.PSObject.Properties['kind']) { $j.kind } else { '' }); Reader = [string]$(if ($j.PSObject.Properties['reader']) { $j.reader } else { '' })
        Screen = [string]$j.screen; Layout = [string]$j.layout; Chosen = $chosen; Display = $display; Done = [bool]$j.done; ReadAt = [long]$j.readAt; Fields = $fields
        TakenAs = [string]$(if ($j.PSObject.Properties['takenAs']) { $j.takenAs } else { '' }) }
}
function Get-PantheonSnapshots {
    # Every snapshot, oldest first.
    param([string]$Root)
    $dir = Get-PantheonSnapshotFolder $Root
    if (-not (Test-Path -LiteralPath $dir)) { return @() }
    return @(Get-ChildItem -LiteralPath $dir -Filter '*.json' -File | Where-Object { $_.BaseName -match '^\d{13}$' } | Sort-Object Name | ForEach-Object { Get-PantheonSnapshot -Root $Root -Id $_.BaseName } | Where-Object { $_ })
}
function ConvertTo-PantheonSnapshotRecord {
    # The stored shape of a snapshot (fields as fractions of the picture).
    param($Snapshot, $Fields = $null)
    $w = [double][Math]::Max(1, $Snapshot.Width); $h = [double][Math]::Max(1, $Snapshot.Height)
    $src = if ($null -ne $Fields) { @($Fields) } else { @($Snapshot.Fields) }
    $fl = @(foreach ($f in $src) {
        if (-not $f) { continue }
        $rec = [ordered]@{ kind = [string]$f.Kind; name = [string]$f.Name; says = [string]$f.Says; read = [string]$f.Read; origin = [string]$f.Origin
            carried = [bool]$(if ($f.PSObject.Properties['Carried']) { $f.Carried } else { $false })
            fx =[Math]::Round([Math]::Max(0, [int]$f.X) / $w, 5); fy = [Math]::Round([Math]::Max(0, [int]$f.Y) / $h, 5); fw = [Math]::Round([Math]::Max(1, [int]$f.W) / $w, 5); fh = [Math]::Round([Math]::Max(1, [int]$f.H) / $h, 5) }
        # (What the layout proposed for this field, kept so its part can be scored apart from the reading.)
        if ($f.PSObject.Properties['Placed'] -and $f.Placed) { $rec['placed'] = $true; $rec['layoutName'] = [string]$f.LayoutName; $rec['layoutSays'] = [string]$f.LayoutSays }
        $rec
    })
    $rec = [ordered]@{ id = [string]$Snapshot.Id; at = [long]$Snapshot.At; file = ([string]$Snapshot.Id + '.png'); width = [int]$Snapshot.Width; height = [int]$Snapshot.Height; aspect = [string]$Snapshot.Aspect
        screen = [string]$Snapshot.Screen; layout = [string]$Snapshot.Layout; chosen = $Snapshot.Chosen; display = $Snapshot.Display; done = [bool]$Snapshot.Done; readAt = [long]$Snapshot.ReadAt; fields = [object[]]$fl }
    # (Set when the picture itself showed another menu than the one chosen as it was taken: what it had been taken as.)
    if ($Snapshot.PSObject.Properties['TakenAs'] -and $Snapshot.TakenAs) { $rec['takenAs'] = [string]$Snapshot.TakenAs }
    if ($Snapshot.PSObject.Properties['Kind'] -and $Snapshot.Kind) { $rec['kind'] = [string]$Snapshot.Kind }
    if ($Snapshot.PSObject.Properties['Reader'] -and $Snapshot.Reader) { $rec['reader'] = [string]$Snapshot.Reader }
    return $rec
}
function Save-PantheonSnapshot {
    # Saves a whole screenshot with its label. The picture is copied as it is (not cropped, not scaled). Returns the
    # snapshot. Refuses a menu or layout that is not in the plan.
    param([string]$Root, [System.Drawing.Bitmap]$Bitmap, [string]$Screen, [string]$Layout, $Chosen = $null, $Display = $null, [long]$At = 0)
    if (-not $Bitmap) { throw 'no picture' }
    $lay = Get-PantheonSnapshotLayout -Screen $Screen -Layout $Layout
    if (-not $lay) { throw ('not a layout in the plan: ' + $Screen + ' / ' + $Layout) }
    $dir = Get-PantheonSnapshotFolder $Root
    if (-not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    if ($At -le 0) { $At = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    while (Test-Path -LiteralPath (Join-Path $dir ([string]$At + '.json'))) { $At++ }
    # Only the picks this layout asks for are kept, each with one of its values.
    $ch = [ordered]@{}
    foreach ($c in $lay.Chosen) { $n = [string]$c.name; $v = if ($Chosen -and $Chosen.Contains($n)) { [string]$Chosen[$n] } else { '' }; if ($v -notin @($c.values)) { $v = [string]@($c.values)[0] }; $ch[$n] = $v }
    $ds = Get-PantheonSnapshotDisplay -Root $Root
    if ($Display) { foreach ($k in @($ds.Keys)) { if ($Display.Contains($k)) { $ds[$k] = [string]$Display[$k] } } }
    Set-PantheonSnapshotDisplay -Root $Root -Display $ds
    $Bitmap.Save((Join-Path $dir ([string]$At + '.png')), [System.Drawing.Imaging.ImageFormat]::Png)
    $snap = [pscustomobject]@{ Id = [string]$At; At = $At; Width = $Bitmap.Width; Height = $Bitmap.Height; Aspect = (Get-PantheonAspectName $Bitmap.Width $Bitmap.Height)
        Screen = $lay.Screen; Layout = $lay.Layout; Chosen = $ch; Display = $ds; Done = $false; ReadAt = 0L; Fields = @() }
    Write-PantheonSnapshot -Root $Root -Record (ConvertTo-PantheonSnapshotRecord $snap)
    return (Get-PantheonSnapshot -Root $Root -Id ([string]$At))
}
function Set-PantheonSnapshotLabel {
    # Corrects a snapshot's label (menu, layout, picks, display settings).
    param([string]$Root, [string]$Id, [string]$Screen, [string]$Layout, $Chosen = $null, $Display = $null)
    $s = Get-PantheonSnapshot -Root $Root -Id $Id
    if (-not $s) { throw 'no such snapshot' }
    $lay = Get-PantheonSnapshotLayout -Screen $Screen -Layout $Layout
    if (-not $lay) { throw ('not a layout in the plan: ' + $Screen + ' / ' + $Layout) }
    $ch = [ordered]@{}
    foreach ($c in $lay.Chosen) { $n = [string]$c.name; $v = if ($Chosen -and $Chosen.Contains($n)) { [string]$Chosen[$n] } else { '' }; if ($v -notin @($c.values)) { $v = [string]@($c.values)[0] }; $ch[$n] = $v }
    if ($s.Screen -ne $lay.Screen -or $s.Layout -ne $lay.Layout) { $s.TakenAs = '' }
    $s.Screen = $lay.Screen; $s.Layout = $lay.Layout; $s.Chosen = $ch
    if ($Display) { foreach ($k in @($s.Display.Keys)) { if ($Display.Contains($k)) { $s.Display[$k] = [string]$Display[$k] } } }
    Write-PantheonSnapshot -Root $Root -Record (ConvertTo-PantheonSnapshotRecord $s)
}
function Set-PantheonSnapshotFields {
    # Saves a snapshot's fields (Kind, Name, Says, Read, Origin 'reader' or 'owner', X, Y, W, H in the picture's
    # pixels). -Done marks the snapshot as audited (it then counts toward its layout); -NotDone takes that back.
    param([string]$Root, [string]$Id, [object[]]$Fields = @(), [switch]$Done, [switch]$NotDone)
    $s = Get-PantheonSnapshot -Root $Root -Id $Id
    if (-not $s) { throw 'no such snapshot' }
    if ($Done) { $s.Done = $true } elseif ($NotDone) { $s.Done = $false }
    Write-PantheonSnapshot -Root $Root -Record (ConvertTo-PantheonSnapshotRecord $s $Fields)
}
function Read-PantheonSnapshotFields {
    # What the reader finds on a whole screenshot: one field per line of text Windows OCR reads, the text as its answer
    # until the player corrects it.
    param([System.Drawing.Bitmap]$Bitmap)
    return @(foreach ($l in @(Read-PantheonOcrLines -Bitmap $Bitmap)) {
        if (-not ([string]$l.Text).Trim()) { continue }
        [pscustomobject]@{ Kind = 'Label'; Name = ''; Says = [string]$l.Text; Read = [string]$l.Text; Origin = 'reader'; X = [int]$l.X; Y = [int]$l.Y; W = [int]$l.W; H = [int]$l.H }
    })
}
# ---------- Hit pictures (the Simulacrum hit check in Hephaestus) ----------
$script:HitScreen = 'Simulacrum: hits'
function Get-PantheonHitScreen { return $script:HitScreen }
function Read-PantheonSnapshotHits {
    # The damage numbers on a whole screenshot, one field each: Kind 'Damage number', Name = its colour (white a normal
    # hit, yellow / orange / red the critical tiers, cyan a hit on shields), Says = the number as it is written
    # ("1,437", "1.4K"), empty when it could not be read. Found by colour and shape, read with Windows OCR and, when
    # the two differ, with the learned digit shapes. The player corrects them in the Snapshots tab.
    param([System.Drawing.Bitmap]$Bitmap, [string]$Root = '')
    $all = @([Pantheon.Vision]::FindDamageNumbers($Bitmap, [System.Drawing.Rectangle]::Empty))
    if (-not $all.Count) { return @() }
    try { Read-PantheonDamageNumbers -Bitmap $Bitmap -Numbers $all } catch { }
    $templates = $null
    if ($Root) { try { $templates = Get-PantheonNumberTemplates -Root $Root } catch { $templates = $null } }
    return @(foreach ($n in ($all | Sort-Object Y0, X0)) {
        $text = ''
        if ($n.Value -ge 0) { $text = [string]$n.Text }
        if ($templates -and $templates.Count) {
            $shapes = $null
            try { $shapes = Read-PantheonNumberByShapes -Bitmap $Bitmap -Number $n -Templates $templates } catch { $shapes = $null }
            if ((Select-PantheonNumberReading -Ocr $n.Value -Shapes $shapes) -eq 'shapes') { $text = [string]$shapes.Text }
        }
        $text = ($text -replace '[^0-9KkMm.,]', '')
        [pscustomobject]@{ Kind = 'Damage number'; Name = ('Damage number (' + [string]$n.Colour + ')'); Says = $text; Read = $text; Origin = 'reader'
            X = [int]$n.X0; Y = [int]$n.Y0; W = [int][Math]::Max(2, $n.X1 - $n.X0 + 1); H = [int][Math]::Max(2, $n.Y1 - $n.Y0 + 1) }
    })
}
function Update-PantheonSnapshotReading {
    # Reads a snapshot's picture and stores what the reader found. Fields the player marked or corrected are kept:
    # only untouched reader fields are replaced. Returns the number of reader fields.
    param([string]$Root, [string]$Id)
    $s = Get-PantheonSnapshot -Root $Root -Id $Id
    if (-not $s -or -not (Test-Path -LiteralPath $s.Image)) { return 0 }
    # (Only the full picture is read. A preview would read differently, and its labels came from the full picture.)
    if ($s.Preview) { return 0 }
    $s.Reader = $script:SnapshotReaderVersion
    if ($s.Screen -eq $script:HitScreen) {
        # A hit picture: its fields are the damage numbers, not lines of text. Numbers the player added or corrected
        # are kept; an untouched reader number is replaced by the new reading.
        $bh = Read-PantheonBitmapCopy -Path $s.Image
        try { $hits = @(Read-PantheonSnapshotHits -Bitmap $bh -Root $Root) } finally { $bh.Dispose() }
        $keep = @($s.Fields | Where-Object { $_.Origin -ne 'reader' -or $_.Says -ne $_.Read })
        $new = @($hits | Where-Object { $r = $_; -not @($keep | Where-Object { $_.X -lt $r.X + $r.W -and $_.X + $_.W -gt $r.X -and $_.Y -lt $r.Y + $r.H -and $_.Y + $_.H -gt $r.Y }).Count })
        $s.ReadAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        Write-PantheonSnapshot -Root $Root -Record (ConvertTo-PantheonSnapshotRecord $s (@($keep) + @($new)))
        return $hits.Count
    }
    $b = Read-PantheonBitmapCopy -Path $s.Image
    try { $read = @(Read-PantheonSnapshotFields -Bitmap $b) } finally { $b.Dispose() }
    # The first reading of a fresh snapshot checks the menu: a picture that shows a menu with a layout map is filed
    # under that menu (and the layout the map makes out), whatever was chosen as it was taken. The choice is kept in
    # TakenAs. Later readings, and snapshots the player has worked on, keep their label.
    if ($s.ReadAt -eq 0 -and -not $s.Done -and -not @($s.Fields).Count) {
        $seen = Find-PantheonSnapshotMenu -Fields $read -Width $s.Width -Height $s.Height
        if ($seen) {
            $layout = $seen.Layout
            if ($seen.Screen -eq $s.Screen -and $seen.Keep -contains $s.Layout) { $layout = $s.Layout }
            $bg = Read-PantheonBitmapCopy -Path $s.Image
            try { $layout = Get-PantheonSnapshotLayoutSeen -Screen $seen.Screen -Layout $layout -Placed @(Read-PantheonSnapshotByLayout -Bitmap $bg -Screen $seen.Screen -Fields $read -Root $Root) -Chosen $s.Layout -Same ($seen.Screen -eq $s.Screen) } finally { $bg.Dispose() }
            $lay = Get-PantheonSnapshotLayout -Screen $seen.Screen -Layout $layout
            if ($lay -and ($lay.Screen -ne $s.Screen -or $lay.Layout -ne $s.Layout)) {
                $ch = [ordered]@{}
                foreach ($c in $lay.Chosen) { $n = [string]$c.name; $v = if ($s.Chosen.Contains($n)) { [string]$s.Chosen[$n] } else { '' }; if ($v -notin @($c.values)) { $v = [string]@($c.values)[0] }; $ch[$n] = $v }
                $s.TakenAs = $s.Screen + ' / ' + $s.Layout; $s.Screen = $lay.Screen; $s.Layout = $lay.Layout; $s.Chosen = $ch
            }
        }
    }
    $map = Get-PantheonSnapshotMap -Screen $s.Screen -Width $s.Width -Height $s.Height
    if ($map) {
        # A menu with a layout map: the map places and names the fields. Kept: fields the player marked or changed
        # (a placed field is untouched while its name and text are still the layout's).
        $b3 = Read-PantheonBitmapCopy -Path $s.Image
        try { $placed = @(Read-PantheonSnapshotByLayout -Bitmap $b3 -Screen $s.Screen -Fields $read -Root $Root) } finally { $b3.Dispose() }
        $keep = @($s.Fields | Where-Object { if ($_.Placed) { $_.Name -ne $_.LayoutName -or $_.Says -ne $_.LayoutSays } else { $_.Origin -eq 'owner' -or $_.Says -ne $_.Read -or $_.Kind -ne 'Label' -or $_.Name } })
        $new = @($placed | Where-Object { $r = $_; -not @($keep | Where-Object { $_.X -lt $r.X + $r.W -and $_.X + $_.W -gt $r.X -and $_.Y -lt $r.Y + $r.H -and $_.Y + $_.H -gt $r.Y -and [Math]::Abs(($_.X + $_.W / 2.0) - ($r.X + $r.W / 2.0)) -le [Math]::Max($_.W, $r.W) / 2.0 }).Count })
        $s.ReadAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        Write-PantheonSnapshot -Root $Root -Record (ConvertTo-PantheonSnapshotRecord $s (@($keep) + @($new)))
        return $read.Count
    }
    $keep = @($s.Fields | Where-Object { $_.Origin -ne 'reader' -or $_.Says -ne $_.Read -or $_.Kind -ne 'Label' -or $_.Name })
    # A reader field under a kept one (same place) is left out.
    $new = @($read | Where-Object { $r = $_; -not @($keep | Where-Object { [Math]::Abs($_.X - $r.X) -le 3 -and [Math]::Abs($_.Y - $r.Y) -le 3 -and [Math]::Abs($_.W - $r.W) -le 6 }).Count })
    # What earlier finished snapshots of this menu taught is carried over (the player still checks it).
    $b2 = Read-PantheonBitmapCopy -Path $s.Image
    try { $new = @(Add-PantheonSnapshotMemory -Root $Root -Snapshot $s -Fields $new -Kept $keep -Bitmap $b2) } finally { $b2.Dispose() }
    $s.ReadAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    Write-PantheonSnapshot -Root $Root -Record (ConvertTo-PantheonSnapshotRecord $s (@($keep) + @($new)))
    return $read.Count
}
function Test-PantheonSnapshotSame([string]$A, [string]$B) {
    # The reader is right on a field when it read the same characters as the answer: case and spaces aside, every
    # letter, digit and mark counts (a stray quote or a brace for a slash is a wrong reading).
    return ((($A -replace '\s', '').ToLowerInvariant()) -ceq (($B -replace '\s', '').ToLowerInvariant()))
}
function Read-PantheonSnapshotArea {
    # The text Windows OCR reads in one area of a picture, enlarged three times (a first guess for a marked field).
    param([System.Drawing.Bitmap]$Bitmap, [int]$X, [int]$Y, [int]$W, [int]$H)
    try {
        $cr = New-Object System.Drawing.Rectangle($X, $Y, $W, $H); $cr.Intersect((New-Object System.Drawing.Rectangle(0, 0, $Bitmap.Width, $Bitmap.Height)))
        if ($cr.Width -lt 4 -or $cr.Height -lt 4) { return '' }
        $c = $Bitmap.Clone($cr, $Bitmap.PixelFormat)
        $up = New-Object System.Drawing.Bitmap(($c.Width * 3 + 40), ($c.Height * 3 + 40)); $ug = [System.Drawing.Graphics]::FromImage($up); $ug.Clear([System.Drawing.Color]::Black); $ug.InterpolationMode = 'HighQualityBicubic'
        $ug.DrawImage($c, 20, 20, ($c.Width * 3), ($c.Height * 3)); $ug.Dispose(); $c.Dispose()
        $ls = @(Read-PantheonOcrLines -Bitmap $up); $up.Dispose()
        return ((@($ls | Sort-Object Y) | ForEach-Object { $_.Text }) -join ' ').Trim()
    } catch { return '' }
}
function Add-PantheonSnapshotMemory {
    # Carries over what the finished snapshots of the same menu taught, newest first, for fields in the same place:
    # - the same text read again: what it is, its name and the player's answer (so a misreading corrected once comes
    #   back corrected);
    # - other text where a value was (a timer, a count, a currency): what it is and its name; the text stays as read;
    # - a field the player had to mark, where nothing is found now: marked again, its text read from that area.
    # Carried fields are flagged (Carried) so the window can say so. Returns the fields, with any added ones.
    param([string]$Root, $Snapshot, [object[]]$Fields = @(), [object[]]$Kept = @(), [System.Drawing.Bitmap]$Bitmap = $null)
    $past = @(Get-PantheonSnapshots -Root $Root | Where-Object { $_.Done -and $_.Screen -eq $Snapshot.Screen -and $_.Id -ne $Snapshot.Id } | Sort-Object At -Descending)
    if (-not $past.Count) { return @($Fields) }
    $w = [double]$Snapshot.Width; $h = [double]$Snapshot.Height
    $tx = [Math]::Max(6.0, 0.004 * $w); $ty = [Math]::Max(5.0, 0.006 * $h)
    $valueKinds = 'Value', 'Currency', 'Timer or countdown', 'Rank or level'
    $out = New-Object System.Collections.Generic.List[object]
    foreach ($f in @($Fields)) {
        $done = $false
        foreach ($p in $past) {
            $kx = $w / [Math]::Max(1, $p.Width); $ky = $h / [Math]::Max(1, $p.Height)
            foreach ($q in $p.Fields) {
                if ([Math]::Abs($q.X * $kx - $f.X) -gt $tx -or [Math]::Abs($q.Y * $ky - $f.Y) -gt $ty) { continue }
                # (A field the player redrew has no reading of its own place: its text is not carried.)
                if ($q.Origin -eq 'reader' -and (Test-PantheonSnapshotSame $q.Read $f.Read)) { $f.Kind = $q.Kind; $f.Name = $q.Name; $f.Says = $q.Says; $done = $true }
                elseif ($q.Kind -in $valueKinds) { $f.Kind = $q.Kind; $f.Name = $q.Name; $done = $true }
                if ($done) { $f | Add-Member -NotePropertyName Carried -NotePropertyValue $true -Force; break }
            }
            if ($done) { break }
        }
        $out.Add($f)
    }
    # Fields the player marked on the newest finished snapshot, where nothing is found or kept now.
    if ($Bitmap) {
        $p = $past[0]; $kx = $w / [Math]::Max(1, $p.Width); $ky = $h / [Math]::Max(1, $p.Height)
        foreach ($q in @($p.Fields | Where-Object { $_.Origin -ne 'reader' -and $_.Kind -ne 'Not text' })) {
            $x = [int]($q.X * $kx); $y = [int]($q.Y * $ky); $qw = [int]($q.W * $kx); $qh = [int]($q.H * $ky)
            $over = @(@($out.ToArray()) + @($Kept) | Where-Object { $_ -and $_.X -lt $x + $qw -and $_.X + $_.W -gt $x -and $_.Y -lt $y + $qh -and $_.Y + $_.H -gt $y })
            if ($over.Count) { continue }
            $txt = if ($q.Kind -eq 'Icon or graphic') { $q.Says } else { Read-PantheonSnapshotArea -Bitmap $Bitmap -X $x -Y $y -W $qw -H $qh }
            if (-not $txt) { continue }
            $out.Add([pscustomobject]@{ Kind = $q.Kind; Name = $q.Name; Says = $txt; Read = ''; Origin = 'owner'; Carried = $true; X = $x; Y = $y; W = $qw; H = $qh })
        }
    }
    return $out.ToArray()
}
function Measure-PantheonSnapshot {
    # How the reader did on a snapshot, from the player's answers: Right (read the same as the answer), Wrong (read
    # differently), Missed (a field the player had to mark), False (a reader field that is not text). Icons and other
    # fields without text are not counted. Confidence = Right / (Right + Wrong + Missed), or -1 with nothing to count.
    param($Snapshot)
    $right = 0; $wrong = 0; $missed = 0; $notText = 0
    # Apart from the reading (plan 16, section 11): Layout = of the fields kept in the answer, how many the layout
    # had placed under the name they kept; Value = of the text fields, how many the layout proposed with the text
    # they kept. -1 where the snapshot was not read with a layout map.
    $lf = 0; $lr = 0; $vf = 0; $vr = 0; $any = $false
    foreach ($f in @($Snapshot.Fields)) {
        if ($f.PSObject.Properties['Placed'] -and $f.Placed) { $any = $true }
        if ($f.Kind -ne 'Not text') { $lf++; if ($f.PSObject.Properties['Placed'] -and $f.Placed -and $f.Name -eq $f.LayoutName) { $lr++ } }
        if ($f.Kind -notin 'Not text', 'Icon or graphic' -and ([string]$f.Says).Trim()) { $vf++; if ($f.PSObject.Properties['Placed'] -and $f.Placed -and (Test-PantheonSnapshotSame $f.LayoutSays $f.Says)) { $vr++ } }
    }
    foreach ($f in @($Snapshot.Fields)) {
        if ($f.Kind -eq 'Not text') { if ($f.Origin -eq 'reader') { $notText++ }; continue }
        if ($f.Kind -eq 'Icon or graphic' -or -not ([string]$f.Says).Trim()) { continue }
        if ($f.Origin -ne 'reader') { $missed++ }
        elseif (Test-PantheonSnapshotSame $f.Read $f.Says) { $right++ }
        else { $wrong++ }
    }
    $n = $right + $wrong + $missed
    return [pscustomobject]@{ Fields = $n; Right = $right; Wrong = $wrong; Missed = $missed; False = $notText; Confidence = $(if ($n) { $right / [double]$n } else { -1.0 })
        LayoutFields = $lf; LayoutRight = $lr; Layout = $(if ($any -and $lf) { $lr / [double]$lf } else { -1.0 }); ValueFields = $vf; ValueRight = $vr; Value = $(if ($any -and $vf) { $vr / [double]$vf } else { -1.0 }) }
}
function Get-PantheonSnapshotNeeds {
    # What the dataset needs next. Rows: every layout in order of importance with its snapshots (Have), audited ones
    # (Done) and the reader's confidence on those. Next: the first layout, top down, with fewer audited snapshots than
    # wanted; a layout with a snapshot waiting to be audited is named first (Audit = its id).
    param([string]$Root)
    $plan = Get-PantheonSnapshotPlan; $want = [int]$plan.wanted
    $all = @(Get-PantheonSnapshots -Root $Root)
    $rows = @(foreach ($m in @($plan.menus | Sort-Object rank)) {
        foreach ($l in $m.layouts) {
            $mine = @($all | Where-Object { $_.Screen -eq $m.screen -and $_.Layout -eq $l.name })
            $doneAll = @($mine | Where-Object { $_.Done })
            $done = $doneAll   # (2026-12-25) one whose picture went once it was labelled counts too
            $r = 0; $n = 0; foreach ($s in $doneAll) { $q = Measure-PantheonSnapshot $s; $r += $q.Right; $n += $q.Fields }
            $wait = @($mine | Where-Object { -not $_.Done }) | Select-Object -First 1
            [pscustomobject]@{ Rank = [int]$m.rank; Screen = [string]$m.screen; Layout = [string]$l.name; How = [string]$l.how; Have = $mine.Count; Done = $done.Count; Wanted = $want
                Confidence = $(if ($n) { $r / [double]$n } else { -1.0 }); Audit = $(if ($wait) { $wait.Id } else { '' }) }
        }
    })
    $next = @($rows | Where-Object { $_.Done -lt $_.Wanted }) | Select-Object -First 1
    return [pscustomobject]@{ Rows = $rows; Next = $next; Snapshots = $all.Count; Audited = @($all | Where-Object { $_.Done }).Count }
}
# ---------- Layout maps (plan 16, section 11): how a menu is laid out, taught once ----------
# Three things are kept apart: what is on the screen (a field's answer, true for one picture), how to read it (the
# plain reading and its mistakes) and how the screen is laid out (what each place means, true for every picture of the
# menu). A map (learned\snapshot-layouts.json) holds the last; this reader uses it to place and name the fields, so
# that a new picture only needs its values confirmed.
$script:SnapshotMaps = $null
function Find-PantheonSnapshotMenu {
    # Which mapped menu a plain reading shows, from the words each map says are always on its screen ("recognise":
    # every pattern in "all" and one in "any" must match a line). Returns Screen, Layout (the map's first guess: the
    # first of its "layouts" whose pattern matches a line, else its "layout") and Keep (layouts of that menu the words
    # cannot tell from the guess, so a chosen one of these stands), or $null when no mapped menu is recognised.
    param([object[]]$Fields = @(), [int]$Width, [int]$Height)
    if ($null -eq $script:SnapshotMaps) { [void](Get-PantheonSnapshotMap -Screen '' -Width $Width -Height $Height) }
    $a = Get-PantheonAspectName $Width $Height
    $lines = @($Fields | ForEach-Object { ([string]$_.Read).Trim() } | Where-Object { $_ })
    $has = { param([string]$rx) [bool]@($lines | Where-Object { $_ -cmatch $rx }).Count }
    foreach ($m in @($script:SnapshotMaps | Where-Object { $_.aspect -eq $a -and $_.PSObject.Properties['recognise'] })) {
        $r = $m.recognise
        if (@($r.all | Where-Object { -not (& $has ([string]$_)) }).Count) { continue }
        if (@($r.any).Count -and -not @($r.any | Where-Object { & $has ([string]$_) }).Count) { continue }
        $layout = [string]$r.layout
        foreach ($l in @($r.layouts)) { if (& $has ([string]$l.match)) { $layout = [string]$l.name; break } }
        return [pscustomobject]@{ Screen = [string]$m.screen; Layout = $layout; Keep = @($r.keep | ForEach-Object { [string]$_ }) }
    }
    return $null
}
function Get-PantheonSnapshotLayoutSeen {
    # The layout a mapped menu's picture shows, once its map has placed the fields: on the upgrade screen a hovered
    # mod's card; in the Arsenal the slot of the item whose stats are open. -Chosen: the layout picked as the picture
    # was taken, kept when the map cannot tell better (-Same: it was picked for this same menu).
    param([string]$Screen, [string]$Layout, [object[]]$Placed = @(), [string]$Chosen = '', [bool]$Same = $false)
    $names = @($Placed | ForEach-Object { [string]$_.Name })
    if ($Screen -eq 'Arsenal: Upgrade (mods)') {
        if ($names -contains 'Hovered mod: name') { return ($Layout -replace ', no hover$', ', mod hovered') }
        # (A hovered collection mod is not made out yet: a chosen "mod hovered" of the same kind stands.)
        if ($Same -and $Chosen -eq ($Layout -replace ', no hover$', ', mod hovered')) { return $Chosen }
        return $Layout
    }
    if ($Screen -eq 'Arsenal') {
        $item = @($names | Where-Object { $_ -match '^Selected Item Name \((.+)\)$' }) | Select-Object -First 1
        $slot = if ($item -and $item -match '\((.+)\)$') { $Matches[1] } else { '' }
        $sure = switch -Regex ($slot) { '^(Second )?Warframe$' { 'Warframe stats' } '^Primary Weapon$' { 'Primary stats' } '^Secondary Weapon$' { 'Secondary stats' } '^Melee Weapon$' { 'Melee stats' } default { '' } }
        if ($sure) { return $sure }
        if ($Same -and $Chosen) { return $Chosen }
        if (-not $slot) { return 'Stats panel closed' }
        return 'Other slot'
    }
    return $Layout
}
function Get-PantheonSnapshotMap {
    # The layout map for a menu at a picture's shape, with K (picture pixels per map pixel), or $null when the menu
    # has no map or the window shape has not been learned.
    param([string]$Screen, [int]$Width, [int]$Height)
    if ($null -eq $script:SnapshotMaps) {
        $p = Join-Path $PSScriptRoot 'learned\snapshot-layouts.json'
        $script:SnapshotMaps = if (Test-Path -LiteralPath $p) { @(([System.IO.File]::ReadAllText($p) | ConvertFrom-Json).maps) } else { @() }
    }
    $a = Get-PantheonAspectName $Width $Height
    $m = @($script:SnapshotMaps | Where-Object { $_.screen -eq $Screen -and $_.aspect -eq $a }) | Select-Object -First 1
    if (-not $m) { return $null }
    return [pscustomobject]@{ Map = $m; K = $Height / [double]$m.height }
}
function ConvertTo-PantheonLayoutValue([string]$Text) {
    # A value as the menu shows it, from a reading: no stray quote in front, "o." for "0.", no space inside a number.
    $t = $Text.Trim() -replace "^['`"]+", '' -replace '^[oO]\.', '0.' -replace '(\d)\s+([.,])', '$1$2' -replace '([.,])\s+(\d)', '$1$2'
    return $t.Trim()
}
function Read-PantheonSmallText {
    # Reads a short value (a lone digit, "25%", "2x") cut from a picture. Windows OCR finds nothing in so little text
    # on its own, so the cut-out is enlarged and given company: a word drawn in front of it, the same in dark on
    # light, then the cut-out three times in a row. The first try that gives a value wins. Measured on the owner's
    # Arsenal snapshots (2026-11-22): alone 2 of 12 values read, with these 11 of 12.
    # X, Y, W, H: the text's own box (tight). How much of its surroundings is cut out with it matters to OCR, so a
    # few margins are tried in turn.
    param([System.Drawing.Bitmap]$Bitmap, [int]$X, [int]$Y, [int]$W, [int]$H, [int[]]$Margins = @(5, 3, 8))
    foreach ($mg in $Margins) { $t = Read-PantheonSmallTextOnce -Bitmap $Bitmap -X ($X - $mg) -Y ($Y - $mg) -W ($W + 2 * $mg) -H ($H + 2 * $mg); if ($t) { return $t } }
    return ''
}
function Read-PantheonSmallTextOnce {
    param([System.Drawing.Bitmap]$Bitmap, [int]$X, [int]$Y, [int]$W, [int]$H)
    try {
        $cr = New-Object System.Drawing.Rectangle($X, $Y, $W, $H); $cr.Intersect((New-Object System.Drawing.Rectangle(0, 0, $Bitmap.Width, $Bitmap.Height)))
        if ($cr.Width -lt 3 -or $cr.Height -lt 6) { return '' }
        $c = $Bitmap.Clone($cr, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $bg = $c.GetPixel(0, 0); $k = [Math]::Max(2, [int][Math]::Round(69.0 / $c.Height)); $pad = 30
        $inv = New-Object System.Drawing.Imaging.ImageAttributes
        $cm = New-Object System.Drawing.Imaging.ColorMatrix; $cm.Matrix00 = -1; $cm.Matrix11 = -1; $cm.Matrix22 = -1; $cm.Matrix40 = 1; $cm.Matrix41 = 1; $cm.Matrix42 = 1
        $inv.SetColorMatrix($cm)
        $ok = { param($t) ($t -replace '\s', '') -match '^\d[\d.,]*[%xsm]?$|^[A-Za-z]{3,}$' }
        try {
            foreach ($try in 'lead', 'dark', 'three') {
                $lw = 0; $n = 1
                if ($try -eq 'three') { $n = 3 } else { $lw = [int]($c.Height * $k * 2.9) }
                $o = New-Object System.Drawing.Bitmap(($lw + ($c.Width * $k + $pad) * $n + $pad), ($c.Height * $k + 2 * $pad))
                $g = [System.Drawing.Graphics]::FromImage($o); $g.Clear($bg); $g.InterpolationMode = 'HighQualityBicubic'
                if ($lw) {
                    $font = New-Object System.Drawing.Font('Segoe UI', [float]($c.Height * $k * 0.62), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
                    $g.TextRenderingHint = 'AntiAlias'; $br = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(240, 120, 30))
                    $g.DrawString('Value', $font, $br, 10, [float]$pad); $font.Dispose(); $br.Dispose()
                }
                for ($i = 0; $i -lt $n; $i++) { $g.DrawImage($c, ($lw + $pad + $i * ($c.Width * $k + $pad)), $pad, ($c.Width * $k), ($c.Height * $k)) }
                $g.Dispose()
                if ($try -eq 'dark') {
                    $o2 = New-Object System.Drawing.Bitmap($o.Width, $o.Height); $g2 = [System.Drawing.Graphics]::FromImage($o2)
                    $g2.DrawImage($o, (New-Object System.Drawing.Rectangle(0, 0, $o.Width, $o.Height)), 0, 0, $o.Width, $o.Height, [System.Drawing.GraphicsUnit]::Pixel, $inv); $g2.Dispose(); $o.Dispose(); $o = $o2
                }
                $texts = @(Read-PantheonOcrLines -Bitmap $o | ForEach-Object { [string]$_.Text }); $o.Dispose()
                foreach ($t in $texts) {
                    $t = ($t -replace '\bValue\b', '' -replace '^[^A-Za-z0-9]+', '' -replace '[^A-Za-z0-9%]+$', '').Trim()
                    if ($try -eq 'three') { $parts = @($t -split '\s+' | Where-Object { $_ }); if ($parts.Count -eq 3 -and $parts[0] -eq $parts[1] -and $parts[1] -eq $parts[2]) { $t = $parts[0] } elseif ($t.Length % 3 -eq 0 -and $t.Length -ge 3 -and $t -eq ($t.Substring(0, $t.Length / 3) * 3)) { $t = $t.Substring(0, $t.Length / 3) } else { continue } }
                    $t = $t -creplace '^[Il](?=[\d.,sx%])', '1' -creplace '^[Il]$', '1' -creplace '^[oO](?=[.,])', '0'
                    $t = ConvertTo-PantheonLayoutValue $t
                    if ($t -and (& $ok $t)) { return $t }
                }
            }
        } finally { $c.Dispose(); $inv.Dispose() }
        return ''
    } catch { return '' }
}
function Read-PantheonSnapshotByLayout {
    # Places and names a menu's fields from its layout map. -Fields: the plain reading of the whole picture
    # (Read-PantheonSnapshotFields). Returns the fields (Placed, LayoutName and LayoutSays record what the layout
    # proposed; Origin 'reader' for a line the plain reading found, 'layout' for one only the layout found), or
    # $null when there is no map for this menu and window shape.
    # -Root: the trainer's folder, so a reader that corrects names can find the game's lists (optional).
    param([System.Drawing.Bitmap]$Bitmap, [string]$Screen, [object[]]$Fields = @(), [string]$Root = '')
    $mp = Get-PantheonSnapshotMap -Screen $Screen -Width $Bitmap.Width -Height $Bitmap.Height
    if (-not $mp) { return $null }
    Import-PantheonVision
    if ($mp.Map.PSObject.Properties['kind'] -and $mp.Map.kind -eq 'upgrade') { return (Read-PantheonUpgradeByLayout -Bitmap $Bitmap -Mp $mp -Fields $Fields -Root $Root) }
    $m = $mp.Map; $k = [double]$mp.K; $lv = [int]$m.bright
    $out = New-Object System.Collections.ArrayList
    # (Everything below works in the map's pixels; boxes are scaled back at the end.)
    $n = 0
    $src = @(foreach ($f in @($Fields)) { if (-not $f) { continue }; $n++; [pscustomobject]@{ N = $n; Read = [string]$f.Read; X = [int]($f.X / $k); Y = [int]($f.Y / $k); W = [int][Math]::Max(1, $f.W / $k); H = [int][Math]::Max(1, $f.H / $k) } }) | Sort-Object Y, X
    $src = @($src); $used = @{}
    $add = {
        param($kind, $name, $says, $from, $x, $y, $w, $h)
        $o = [pscustomobject]@{ Kind = [string]$kind; Name = [string]$name; Says = [string]$says; Read = $(if ($from) { [string]$from.Read } else { '' }); Origin = $(if ($from) { 'reader' } else { 'layout' })
            Placed = $true; LayoutName = [string]$name; LayoutSays = [string]$says; X = [int]$x; Y = [int]$y; W = [int][Math]::Max(1, $w); H = [int][Math]::Max(1, $h) }
        if ($from) { $used[$from.N] = 1 }
        [void]$out.Add($o)
    }
    $inside = { param($f, $a) ($f.X -ge $a[0] -and $f.Y -ge $a[1] -and $f.X -le $a[2] -and $f.Y -le $a[3]) }
    $bright = { param($x0, $y0, $x1, $y1, $min = 4) $r = [Pantheon.Vision]::BrightBox($Bitmap, [int]($x0 * $k), [int]($y0 * $k), [int]($x1 * $k), [int]($y1 * $k), $lv, $min); if ($r) { , @([int]($r[0] / $k), [int]($r[1] / $k), [int][Math]::Ceiling($r[2] / $k), [int][Math]::Ceiling($r[3] / $k)) } }
    $look = { param($x, $y, $w, $h) ([string](Read-PantheonSnapshotArea -Bitmap $Bitmap -X ([int]($x * $k)) -Y ([int]($y * $k)) -W ([int]($w * $k)) -H ([int]($h * $k)))).Trim() }
    $small = { param($x, $y, $w, $h, [int[]]$mg = @(5, 3, 8)) Read-PantheonSmallText -Bitmap $Bitmap -X ([int]($x * $k)) -Y ([int]($y * $k)) -W ([int]($w * $k)) -H ([int]($h * $k)) -Margins $mg }
    $title = { param([string]$t) if ($t.Length -lt 2) { $t } else { $t.Substring(0, 1).ToUpper() + $t.Substring(1).ToLower() } }

    # ---- the item shown on the right: its name tells which slot is picked
    $itemF = @($src | Where-Object { (& $inside $_ $m.itemName.area) -and $_.X -le $m.itemName.area[0] + 30 }) | Select-Object -First 1
    $itemText = if ($itemF) { $itemF.Read.Trim() } else { '' }
    $itemBox = $null
    if (-not $itemF) { $ib = & $bright $m.itemName.area[0] ($m.itemName.area[1] + 4) $m.itemName.area[2] $m.itemName.area[3] 20; if ($ib) { $itemBox = $ib; $itemText = & $look ($ib[0] - 6) ($ib[1] - 5) ($ib[2] + 12) ($ib[3] + 10) } }

    # ---- left: one row per slot (name, then a rank line)
    $ra = $m.rows.area
    $left = @($src | Where-Object { & $inside $_ $ra })
    $isSub = { param($t) $t -match '^(Max Rank|Rank \d|Unranked|Melee$|Primary$|Secondary$|\d+ / \d+ Unlocked)' }
    $names = @($left | Where-Object { -not (& $isSub $_.Read.Trim()) })
    $rows = @(foreach ($nf in $names) {
        $sub = @($left | Where-Object { (& $isSub $_.Read.Trim()) -and $_.Y -gt $nf.Y -and $_.Y -lt $nf.Y + $m.rows.subGap }) | Select-Object -First 1
        [pscustomobject]@{ F = $nf; Sub = $sub; Text = ($nf.Read.Trim() -creplace '^[^A-Z0-9]\S{0,2}\s(?=[A-Z])', ''); Slot = '' }
    })
    foreach ($sf in @($left | Where-Object { (& $isSub $_.Read.Trim()) })) {
        if (@($rows | Where-Object { $_.Sub -eq $sf }).Count) { continue }
        # (A rank line with no name above it: the plain reading dropped the name. Look for it there.)
        $nb = & $bright ($m.rows.nameX - 4) ($sf.Y - 26) 520 ($sf.Y - 4) 20
        if (-not $nb) { continue }
        $rows += [pscustomobject]@{ F = [pscustomobject]@{ N = 0; Read = ''; X = $nb[0]; Y = $nb[1]; W = $nb[2]; H = $nb[3] }; Sub = $sf; Text = (& $look ($nb[0] - 6) ($nb[1] - 5) ($nb[2] + 12) ($nb[3] + 10)); Slot = '' }
    }
    $rows = @($rows | Sort-Object { $_.F.Y })
    $fi = -1; for ($i = 0; $i -lt $rows.Count; $i++) { if ($rows[$i].Sub -and $rows[$i].Sub.Read -match 'Unlocked') { $fi = $i } }
    $pi = -1; for ($i = 0; $i -lt $rows.Count; $i++) { if ($rows[$i].Text -eq 'PARAZON') { $pi = $i } }
    if ($fi -lt 0) { $fi = if ($pi -ge 0) { $pi } else { $rows.Count } } else { $rows[$fi].Slot = 'Focus' }
    if ($pi -ge 0) { $rows[$pi].Slot = 'Parazon' }
    [object[]]$order = @(); if ($fi -eq 5) { $order = @($m.slots.beforeFocus5) } elseif ($fi -eq 4) { $order = @($m.slots.beforeFocus4) }
    for ($i = 0; $i -lt $rows.Count; $i++) {
        if ($rows[$i].Slot) { continue }
        if ($i -lt $fi) { $rows[$i].Slot = if ($i -lt $order.Count) { [string]$order[$i] } else { 'Slot ' + ($i + 1) } }
        else { $rows[$i].Slot = [string]$m.slots.afterFocus }
    }
    $btns = @($src | Where-Object { & $inside $_ $m.buttons.area })
    $picked = @($rows | Where-Object { $itemText -and (Test-PantheonSnapshotSame $_.Text $itemText) -and $_.Slot -notin 'Focus', 'Parazon' }) | Select-Object -First 1
    if (-not $picked -and $btns.Count -and $rows.Count) { $by = ($btns | Measure-Object Y -Minimum).Minimum + $m.buttons.rowOffset; $picked = @($rows | Sort-Object { [Math]::Abs($_.F.Y - $by) }) | Select-Object -First 1 }
    $slot = if ($picked) { $picked.Slot } else { 'Item' }
    $isWf = $slot -like '*Warframe'
    foreach ($r in $rows) {
        $nf = $r.F; $x = $nf.X; $w = $nf.W; if ($x -lt $m.rows.nameX - 9) { $w = $x + $w - $m.rows.nameX; $x = $m.rows.nameX }
        switch ($r.Slot) {
            'Focus' { $nn = 'Selected Focus School'; $sn = 'Focus School nodes unlocked' }
            'Parazon' { $nn = 'Parazon slot'; $sn = '' }
            default { if ($r.Slot -like "*Exalted*") { $nn = $r.Slot; $sn = $r.Slot + ' Rank' } else { $nn = $r.Slot + ' Name'; $sn = $r.Slot + ' Rank' } }
        }
        & $add $(if ($r.Slot -eq 'Parazon') { 'Label' } else { 'Value' }) $nn $r.Text $(if ($nf.N) { $nf } else { $null }) $x $nf.Y $w $nf.H
        if ($r.Slot -eq 'Focus') { $b = $m.rows.focusIcon; & $add 'Icon or graphic' ((& $title $r.Text) + ' Focus Icon') '' $null $b[0] ($nf.Y + $b[1]) $b[2] $b[3] }
        if ($r.Sub) {
            $sf = $r.Sub; $t = $sf.Read.Trim(); $sw = $sf.W
            if ($t -match '^(Max Rank|Rank \d+|Unranked) \S+$') { $t = $Matches[1]; $sw = $m.rows.rankWidth; $b = $m.rows.lensMark; & $add 'Icon or graphic' 'Focus lens mark after the rank' '' $null $b[0] ($sf.Y + $b[1]) $b[2] $b[3] }
            if ($t -in 'Melee', 'Primary', 'Secondary') { $sn = $r.Slot + ' slot kind (empty slot)' }
            & $add 'Value' $sn $t $sf $sf.X $sf.Y $sw $sf.H
        }
    }
    foreach ($b in $btns) { $t = $b.Read.Trim(); & $add 'Button' ('Button for the ' + $slot + ' slot: ' + (& $title $t)) $t $b $b.X $b.Y $b.W $b.H }

    # ---- top: loadout, currencies
    foreach ($f in @($src | Where-Object { -not $used[$_.N] -and (& $inside $_ $m.loadout.area) })) { & $add 'Button' $m.loadout.name $f.Read.Trim() $f $f.X $f.Y $f.W $f.H }
    $pf = @($src | Where-Object { -not $used[$_.N] -and $_.Y -ge $m.platinum.area[1] -and $_.Y -le $m.platinum.area[3] -and ($_.X -ge $m.platinum.area[0] -or ($_.X -ge 2100 -and $_.W -gt 200)) }) | Select-Object -First 1
    $pb = $m.platinum.box
    if ($pf) { $t = ''; if ($pf.Read -match '([\d][\d,. ]*)\s*$') { $t = ConvertTo-PantheonLayoutValue $Matches[1] }; & $add 'Currency' $m.platinum.name $t $pf $pb[0] $pb[1] $pb[2] $pb[3] }
    else { & $add 'Currency' $m.platinum.name (& $small $pb[0] $pb[1] $pb[2] $pb[3]) $null $pb[0] $pb[1] $pb[2] $pb[3] }
    $cf = @($src | Where-Object { -not $used[$_.N] -and (& $inside $_ $m.credits.area) }) | Select-Object -First 1
    $cb = $m.credits.box
    $ct = if ($cf) { $cf.Read } else { & $small $cb[0] $cb[1] $cb[2] $cb[3] @(2, 3, 1) }
    & $add 'Currency' $m.credits.name ((ConvertTo-PantheonLayoutValue $ct) -replace '\s', '' -replace '^\d(?=\d{3},)', '') $cf $cb[0] $cb[1] $cb[2] $cb[3]

    # ---- right: the item's name, rank, small icons, description
    $panel = [bool]($itemF -or $itemBox)
    if ($itemF) { & $add 'Value' ('Selected Item Name (' + $slot + ')') $itemText $itemF $itemF.X $itemF.Y $itemF.W $itemF.H }
    elseif ($itemBox) { & $add 'Value' ('Selected Item Name (' + $slot + ')') $itemText $null $itemBox[0] $itemBox[1] $itemBox[2] $itemBox[3] }
    if ($panel) {
        $rk = @($src | Where-Object { -not $used[$_.N] -and (& $inside $_ $m.itemRank.area) }) | Select-Object -First 1
        $rb = $m.itemRank.box
        if ($rk) { & $add 'Value' ($slot + ' Rank') ($rk.Read.Trim() -replace '^(Max Rank|Rank \d+|Unranked).*$', '$1') $rk $rk.X $rk.Y $rb[2] $rk.H }
        else { & $add 'Value' ($slot + ' Rank') (& $look ($rb[0] - 6) ($rb[1] - 5) ($rb[2] + 12) ($rb[3] + 10)) $null $rb[0] $rb[1] $rb[2] $rb[3] }
        # (Icons beside the rank, read from the right: the last has a count; the one before it may.)
        $sm = $m.small; $y0 = $sm.band[0]; $y1 = $sm.band[1]
        $has = { param($b) [bool](& $bright $b[0] $y0 ($b[0] + $b[2] - 1) $y1 8) }
        $count = { param($b) $t = & $small $b[0] $b[1] $b[2] $b[3] @(2, 1, 3); if ($t -match '^(\d{1,2})$') { $Matches[1] } else { '' } }
        if (& $has $sm.a.icon) {
            $b = $sm.a.icon; & $add 'Icon or graphic' $sm.a.iconName '' $null $b[0] $b[1] $b[2] $b[3]
            $b = $sm.a.count; & $add 'Value' $sm.a.countName (& $count $b) $null $b[0] $b[1] $b[2] $b[3]
            if (& $has $sm.bPlain.icon) {
                if ([Pantheon.Vision]::BrightGap($Bitmap, [int]($sm.bCount.gap[0] * $k), [int]($y0 * $k), [int]($sm.bCount.gap[1] * $k), [int]($y1 * $k), $lv)) {
                    $b = $sm.bCount.icon; & $add 'Icon or graphic' $sm.bCount.iconName '' $null $b[0] $b[1] $b[2] $b[3]
                    $b = $sm.bCount.count; & $add 'Value' $sm.bCount.countName (& $count $b) $null $b[0] $b[1] $b[2] $b[3]
                    if (& $has $sm.c.icon) { $b = $sm.c.icon; & $add 'Icon or graphic' $sm.c.iconName '' $null $b[0] $b[1] $b[2] $b[3] }
                } else { $b = $sm.bPlain.icon; & $add 'Icon or graphic' $sm.bPlain.iconName '' $null $b[0] $b[1] $b[2] $b[3] }
            }
        }
        foreach ($f in @($src | Where-Object { -not $used[$_.N] -and $_.Y -ge $y0 - 8 -and $_.Y -le $y1 -and $_.X -ge 2290 })) { & $add 'Not text' '' '' $f $f.X $f.Y $f.W $f.H }
    }
    $st = $m.stats; $ds = $m.description
    $right = @($src | Where-Object { -not $used[$_.N] -and $_.X -ge $st.labelX[0] -and $_.X -le $st.labelX[1] -and $_.Y -ge $ds.y[0] -and $_.Y -lt $st.y[1] })
    $desc = New-Object System.Collections.ArrayList; $last = $ds.y[0] - 11
    foreach ($f in $right) { if ($f.X -le $ds.x[1] -and $f.Y - $last -le $ds.gap -and $f.Y -lt $ds.y[1] -and $f.Read.Trim() -cnotmatch '^[A-Z][A-Z /]+$') { [void]$desc.Add($f); $last = $f.Y } else { break } }
    foreach ($f in $desc) { & $add 'Description' ($slot + ' description') $f.Read.Trim() $f $f.X $f.Y $f.W $f.H }
    if ($desc.Count) {
        # (More lines of the description below the last one read: the plain reading drops a short last line.)
        $ly = $desc[$desc.Count - 1].Y
        for ($i = 0; $i -lt 3; $i++) {
            $ly += $st.pitch
            if (@($right | Where-Object { [Math]::Abs($_.Y - $ly) -le 8 }).Count) { break }
            $bx = & $bright $ds.x[0] ($ly - 2) 2460 ($ly + 18) 20
            if (-not $bx -or $bx[0] -gt $ds.x[1] + 6) { break }
            $t = & $look ($bx[0] - 6) ($bx[1] - 5) ($bx[2] + 12) ($bx[3] + 10)
            if (-not $t) { break }
            & $add 'Description' ($slot + ' description') $t $null $bx[0] $bx[1] $bx[2] $bx[3]
        }
    }

    # ---- right: the list of stats (a label and, at the right end of its row, a value; headings in capitals)
    $stats = @($right | Where-Object { $desc -notcontains $_ -and $_.Y -ge $st.y[0] - 10 })
    $vals = @($src | Where-Object { -not $used[$_.N] -and $_.X -gt $st.valueX[0] - 15 -and $_.Y -ge $st.y[0] -and $_.Y -lt $st.y[1] })
    $list = New-Object System.Collections.ArrayList
    foreach ($f in $stats) { [void]$list.Add(@{ F = $f; Cy = $f.Y + $f.H / 2.0 }) }
    if ($list.Count -ge 2) {
        # (A line the plain reading dropped leaves a hole in the list's even spacing: look for text there.)
        $pitch = [double]$st.pitch
        $off = @($list | ForEach-Object { $_.Cy % $pitch } | Sort-Object)[[int]($list.Count / 2)]
        $top = ($list | ForEach-Object { $_.Cy } | Measure-Object -Minimum).Minimum; $bot = ($list | ForEach-Object { $_.Cy } | Measure-Object -Maximum).Maximum
        for ($cy = $top; $cy -le $bot + 1; $cy += $pitch) {
            $g = [Math]::Round(($cy - $off) / $pitch) * $pitch + $off
            if (@($list | Where-Object { [Math]::Abs($_.Cy - $g) -le 8 }).Count) { continue }
            $bx = & $bright $st.labelX[0] ($g - 8) $st.labelEndX ($g + 8) 12
            if (-not $bx -or $bx[2] -lt 12) { continue }
            $t = & $look ($bx[0] - 4) ($bx[1] - 3) ($bx[2] + 8) ($bx[3] + 6)
            [void]$list.Add(@{ F = $null; Guess = $t; Box = $bx; Cy = $g })
        }
    }
    $types = (@($m.damageTypes) -join '|'); $head = ''
    foreach ($r in @($list | Sort-Object { $_.Cy })) {
        $f = $r.F
        $raw = if ($f) { $f.Read } else { [string]$r.Guess }
        $x = if ($f) { $f.X } else { $r.Box[0] }; $y = if ($f) { $f.Y } else { $r.Box[1] }; $w = if ($f) { $f.W } else { $r.Box[2] }; $h = if ($f) { $f.H } else { $r.Box[3] }
        $t = ($raw -replace '^[^A-Za-z0-9]+', '' -replace '\s*[^\w)%]+$', '').Trim()
        if ($f -and $raw.Trim() -match '[^\w)%]$') { $w -= $st.markWidth }
        $rowVals = @($vals | Where-Object { [Math]::Abs(($_.Y + $_.H / 2.0) - $r.Cy) -le 7 })
        if ($r.Cy -gt $st.cutY) {
            if ($f) { & $add 'Not text' 'Stat row cut off by the edge of the list' '' $f $f.X $f.Y $f.W $f.H }
            foreach ($v in $rowVals) { & $add 'Not text' 'Stat row cut off by the edge of the list' '' $v $v.X $v.Y $v.W $v.H }
            continue
        }
        if (-not $t) { continue }
        if ($t -cmatch '^[A-Z][A-Z /]+$' -and $x -lt $st.indentX) { $head = $t; & $add 'Label' ($slot + ' stat heading') $t $f $x $y $w $h; continue }
        $indent = ($x -ge $st.indentX) -or ($raw -match '^[^A-Za-z0-9]')
        if ($t -match ('^\S{1,2} (' + $types + ')\b')) { $t = $t -replace '^\S{1,2} ', ''; $indent = $true }
        $word = ($t -split '[ (]')[0]
        if ($word -match ('^(' + $types + ')$')) { $indent = $true } else { $indent = $false }
        $note = ''
        $comb = $m.combined.PSObject.Properties[$word]
        if ($comb) {
            $ink = & $bright $st.textX ($r.Cy - 9) $st.labelEndX ($r.Cy + 9) 10
            $t = $word + ' ( + )'; if ($ink) { $w = $ink[0] + $ink[2] - $st.textX + 1 }; $x = $st.textX - 1; $note = ' (' + [string]$comb.Value + ' icons inside the brackets)'
        } elseif ($indent -and $x -lt $st.indentX) { $w = $x + $w - $st.textX; $x = $st.textX }
        $tn = $t
        if ($isWf) { $wn = $m.warframeNames.PSObject.Properties[$t]; if ($wn) { $tn = [string]$wn.Value } }
        if ($indent) { $tn = $word + ' Damage'; $b = $st.typeIcon; & $add 'Icon or graphic' ($word + ' Damage Icon') '' $null $b[0] ([int]$r.Cy + $b[1]) $b[2] $b[3] }
        $nm = if ($isWf) { $slot + $(if ($head -eq 'ABILITY') { ' Ability ' } else { ' ' }) + $tn } else { $slot + ' ' + $tn + $(if ($head) { ' (' + $head + ')' } else { '' }) }
        & $add 'Label' ($nm + $note) $t $f $x $y $w $h
        $vn = $nm + ' Value' + $(if ($isWf) { ' (non-conditionals)' } else { '' })
        $ib = & $bright $st.valueX[0] ($r.Cy - 8) $st.valueX[1] ($r.Cy + 8) 4
        $v = $rowVals | Select-Object -First 1
        if (-not $v -and -not $ib) { continue }
        $vt = if ($v) { ConvertTo-PantheonLayoutValue $v.Read } else { '' }
        # (A value cut short on the left, or not read at all: read its own row again, enlarged.)
        if ($ib -and (-not $v -or $ib[2] - $v.W -gt 5)) {
            $again = & $small $ib[0] $ib[1] $ib[2] $ib[3]
            if ($again -and (-not $vt -or $again.Length -gt $vt.Length)) { $vt = $again }
        }
        if ($ib) { & $add 'Value' $vn $vt $v $ib[0] $ib[1] $ib[2] $ib[3] } else { & $add 'Value' $vn $vt $v $v.X $v.Y $v.W $v.H }
    }

    # ---- bottom buttons, then what is left
    foreach ($f in @($src | Where-Object { -not $used[$_.N] })) {
        $t = $f.Read.Trim()
        if ($f.Y -ge $m.footer.y -and $t -match 'CONCLAVE') { $b = $m.footer.conclave; & $add 'Button' $m.footer.conclaveName 'CONCLAVE' $f $b[0] $b[1] $b[2] $b[3] }
        elseif ($f.Y -ge $m.footer.y -and $t -match 'EXIT$') { & $add 'Button' $m.footer.exitName 'EXIT' $f $f.X $f.Y $f.W $f.H }
        elseif ($f.Y -ge $m.footer.y -and $f.X -ge $m.footer.tipsX[0] -and $f.X -le $m.footer.tipsX[1]) { $used[$f.N] = 1 }
        else { & $add 'Not text' '' '' $f $f.X $f.Y $f.W $f.H }
    }
    foreach ($x in @($m.fixed)) { $b = $x.box; & $add 'Icon or graphic' $x.name '' $null $b[0] $b[1] $b[2] $b[3] }
    if ($isWf -and $panel) { foreach ($x in @($m.warframe)) { $b = $x.box; & $add 'Icon or graphic' $x.name '' $null $b[0] $b[1] $b[2] $b[3] } }
    foreach ($o in $out) { $o.X = [int][Math]::Round($o.X * $k); $o.Y = [int][Math]::Round($o.Y * $k); $o.W = [int][Math]::Max(1, [Math]::Round($o.W * $k)); $o.H = [int][Math]::Max(1, [Math]::Round($o.H * $k)) }
    return $out.ToArray()
}
$script:GameNames = @{}
function Get-PantheonGameNames {
    # Names from the game export Pantheon downloaded, for correcting misread names: 'mods', 'arcanes' or 'items'
    # (weapons, Warframes, companions). None when Pantheon has no game data yet. Read once per kind.
    param([string]$Root, [ValidateSet('mods', 'arcanes', 'items')][string]$Kind)
    if (-not $Root) { return , @() }
    $key = $Root + '|' + $Kind
    if ($script:GameNames.ContainsKey($key)) { return , $script:GameNames[$key] }
    $out = New-Object 'System.Collections.Generic.HashSet[string]'
    $cur = Join-Path (Split-Path $Root -Parent) 'gamedata\current.json'
    if (Test-Path -LiteralPath $cur) {
        try {
            $build = [string](([System.IO.File]::ReadAllText($cur) | ConvertFrom-Json).build)
            $files = switch ($Kind) { 'mods' { @('ExportUpgrades') } 'arcanes' { @('ExportRelicArcane') } default { @('ExportWeapons', 'ExportWarframes', 'ExportSentinels') } }
            $rx = [regex]'"name":"([^"\\<>/]{2,60})"'
            foreach ($file in $files) {
                $f = Join-Path (Split-Path $cur -Parent) ($build + '\raw\' + $file + '.json')
                if (-not (Test-Path -LiteralPath $f)) { continue }
                foreach ($mt in $rx.Matches([System.IO.File]::ReadAllText($f))) { $n = $mt.Groups[1].Value.Trim(); if ($Kind -eq 'arcanes' -and $n -match ' Relic$') { continue }; [void]$out.Add($n) }
            }
        } catch { }
    }
    $list = New-Object string[] $out.Count; $out.CopyTo($list)
    $script:GameNames[$key] = $list
    return , $list
}
$script:FrameAbilities = @{}
function Get-PantheonWarframeAbilities {
    # A Warframe's own four abilities in order, from the game export Pantheon downloaded ('' -Root or no data: none).
    # "Mesa Prime" and "Excalibur Umbra" give the same as their base. A Helminth ability put in place of one of them
    # is not known from this.
    param([string]$Root, [string]$Name)
    if (-not $Root -or -not $Name) { return , @() }
    if (-not $script:FrameAbilities.ContainsKey($Root)) {
        $map = @{}
        $cur = Join-Path (Split-Path $Root -Parent) 'gamedata\current.json'
        if (Test-Path -LiteralPath $cur) {
            try {
                $build = [string](([System.IO.File]::ReadAllText($cur) | ConvertFrom-Json).build)
                $f = Join-Path (Split-Path $cur -Parent) ($build + '\raw\ExportWarframes.json')
                if (Test-Path -LiteralPath $f) {
                    foreach ($w in @(([System.IO.File]::ReadAllText($f) | ConvertFrom-Json).ExportWarframes)) {
                        $ab = @($w.abilities | ForEach-Object { [string]$_.abilityName } | Where-Object { $_ })
                        if ($ab.Count) { $map[([string]$w.name).ToLowerInvariant()] = $ab }
                    }
                }
            } catch { }
        }
        $script:FrameAbilities[$Root] = $map
    }
    $got = $script:FrameAbilities[$Root][$Name.Trim().ToLowerInvariant()]
    if ($got) { return , @($got) }
    return , @()
}
function Find-PantheonGameName {
    # The game's name nearest to what was read, with how alike they are (0 to 1); '' and 0 when nothing is near.
    param([string]$Text, [string[]]$Names)
    if (-not $Names -or -not $Names.Count -or -not $Text) { return [pscustomobject]@{ Name = ''; Score = 0.0 } }
    $score = 0.0
    $best = [Pantheon.Vision]::BestName($Text, $Names, [ref]$score)
    if (-not $best) { return [pscustomobject]@{ Name = ''; Score = 0.0 } }
    return [pscustomobject]@{ Name = [string]$best; Score = [double]$score }
}
function Read-PantheonUpgradeByLayout {
    # The layout reader for an item's upgrade screen (Read-PantheonSnapshotByLayout hands maps of kind 'upgrade' here).
    # Fixed places: title, capacity, stat list, config tabs, a grid of mod slots, arcanes, the mod collection below.
    # -Root (the trainer's folder) lets misread mod, arcane and item names be corrected from the game's own lists.
    param([System.Drawing.Bitmap]$Bitmap, $Mp, [object[]]$Fields = @(), [string]$Root = '')
    $m = $Mp.Map; $k = [double]$Mp.K; $lv = [int]$m.bright
    $out = New-Object System.Collections.ArrayList
    $n = 0
    $src = @(foreach ($f in @($Fields)) { if (-not $f) { continue }; $n++; [pscustomobject]@{ N = $n; Read = [string]$f.Read; X = [int]($f.X / $k); Y = [int]($f.Y / $k); W = [int][Math]::Max(1, $f.W / $k); H = [int][Math]::Max(1, $f.H / $k) } }) | Sort-Object Y, X
    $src = @($src); $used = @{}
    $add = {
        param($kind, $name, $says, $from, $x, $y, $w, $h)
        $o = [pscustomobject]@{ Kind = [string]$kind; Name = [string]$name; Says = [string]$says; Read = $(if ($from) { [string]$from.Read } else { '' }); Origin = $(if ($from) { 'reader' } else { 'layout' })
            Placed = $true; LayoutName = [string]$name; LayoutSays = [string]$says; X = [int]$x; Y = [int]$y; W = [int][Math]::Max(1, $w); H = [int][Math]::Max(1, $h) }
        if ($from) { $used[$from.N] = 1 }
        [void]$out.Add($o)
    }
    $bright = { param($x0, $y0, $x1, $y1, $min = 4) $r = [Pantheon.Vision]::BrightBox($Bitmap, [int]($x0 * $k), [int]($y0 * $k), [int]($x1 * $k), [int]($y1 * $k), $lv, $min); if ($r) { , @([int]($r[0] / $k), [int]($r[1] / $k), [int][Math]::Ceiling($r[2] / $k), [int][Math]::Ceiling($r[3] / $k)) } }
    $look = { param($x, $y, $w, $h) ([string](Read-PantheonSnapshotArea -Bitmap $Bitmap -X ([int]($x * $k)) -Y ([int]($y * $k)) -W ([int]($w * $k)) -H ([int]($h * $k)))).Trim() }
    $small = { param($x, $y, $w, $h) Read-PantheonSmallText -Bitmap $Bitmap -X ([int]($x * $k)) -Y ([int]($y * $k)) -W ([int]($w * $k)) -H ([int]($h * $k)) }
    $free = { param($x0, $y0, $x1, $y1) @($src | Where-Object { -not $used[$_.N] -and $_.X -ge $x0 -and $_.X -le $x1 -and $_.Y -ge $y0 -and $_.Y -le $y1 }) }
    $modNames = Get-PantheonGameNames -Root $Root -Kind 'mods'; $arcaneNames = Get-PantheonGameNames -Root $Root -Kind 'arcanes'; $itemNames = Get-PantheonGameNames -Root $Root -Kind 'items'
    # A name as read, tidied: stray marks and lone characters in front dropped.
    $tidy = { param([string]$t) ($t -replace '^(?:[^A-Za-z]+|[A-Za-z0-9] )+', '' -replace '[^A-Za-z)]+$', '').Trim() }
    # The best of several readings of one name: the one nearest a known name (then that name), else the first tidy one.
    $pickName = {
        param([string[]]$cands, [string[]]$names, [double]$min)
        $bestN = ''; $bestS = 0.0
        foreach ($c in $cands) { if (-not $c) { continue }; $r = Find-PantheonGameName -Text $c -Names $names; if ($r.Score -gt $bestS) { $bestS = $r.Score; $bestN = $r.Name } }
        if ($bestS -ge $min) { return [pscustomobject]@{ Name = $bestN; Score = $bestS } }
        if ($names -and $names.Count) { return [pscustomobject]@{ Name = ''; Score = 0.0 } }
        foreach ($c in $cands) { $t = & $tidy $c; if ($t.Length -ge 3) { return [pscustomobject]@{ Name = $t; Score = 0.5 } } }
        return [pscustomobject]@{ Name = ''; Score = 0.0 }
    }
    # A drain number with its polarity icon read into it ("163", "16N", "83"): drains have one or two digits and stay under 26.
    $drain = { param([string]$t) $d = ($t -replace '^(\d{1,3}).*$', '$1'); if ($d.Length -eq 3) { $d = $d.Substring(0, 2) }; if ($d.Length -eq 2 -and [int]$d -gt 25) { $d = $d.Substring(0, 1) }; $d }

    # ---- the frame-rate overlay in the corner
    $ov = $m.overlay
    foreach ($f in @(& $free $ov[0] $ov[1] $ov[2] $ov[3])) { & $add 'Not text' '' '' $f $f.X $f.Y $f.W $f.H }

    # ---- title: "UPGRADES/<ITEM> [rank]" (or "UPGRADES/UNRANKED <ITEM>") in a tall narrow font, then icons
    # The strip is cut into runs of bright columns. Letters and digits are narrow runs; the first wide run is an icon,
    # so the title ends before it (and before any small piece standing right against it).
    $ta = $m.title.area
    $frag = @(& $free $ta[0] ($ta[1] - 6) ($ta[0] + $ta[2]) ($ta[1] + $ta[3]))
    $fy0 = $ta[1] + 10; $fy1 = $ta[1] + $ta[3] - 8; $runs = New-Object System.Collections.ArrayList; $inRun = $false; $rx = 0
    for ($x = $m.title.x - 3; $x -le $ta[0] + $ta[2]; $x++) {
        $cnt = 0
        for ($y = $fy0; $y -lt $fy1; $y += 2) { $px = [int]($x * $k); $py = [int]($y * $k); if ($px -lt $Bitmap.Width -and $py -lt $Bitmap.Height) { $c = $Bitmap.GetPixel($px, $py); if ([Math]::Max($c.R, [Math]::Max($c.G, $c.B)) -ge $lv) { $cnt++ } } }
        if ($cnt -ge 2 -and -not $inRun) { $inRun = $true; $rx = $x } elseif ($cnt -lt 2 -and $inRun) { $inRun = $false; [void]$runs.Add(@($rx, ($x - 1))) }
    }
    $item = @(); $titleEnd = 0
    if ($runs.Count -ge 3) {
        $wide = -1; for ($i = 0; $i -lt $runs.Count; $i++) { if (($runs[$i][1] - $runs[$i][0]) -ge $m.title.iconWidth) { $wide = $i; break } }
        $firstIcon = $runs.Count
        if ($wide -ge 0) { $firstIcon = $wide; while ($firstIcon -gt 1 -and ($runs[$firstIcon][0] - $runs[$firstIcon - 1][1]) -lt $m.title.iconGap) { $firstIcon-- } }
        $titleEnd = $runs[[Math]::Max(0, $firstIcon - 1)][1]
        # (Read at several sizes with a vote: no one size reads this font every time.)
        $reads = New-Object System.Collections.ArrayList
        foreach ($sc in @($m.title.sizes)) {
            try {
                $w = [int](($titleEnd - $ta[0] + 14) * $k); $h = [int]($ta[3] * $k)
                $o = New-Object System.Drawing.Bitmap(([int]($w * $sc[0]) + 80), ([int]($h * $sc[1]) + 80)); $g = [System.Drawing.Graphics]::FromImage($o); $g.Clear([System.Drawing.Color]::Black); $g.InterpolationMode = 'HighQualityBicubic'
                $g.DrawImage($Bitmap, (New-Object System.Drawing.Rectangle(40, 40, [int]($w * $sc[0]), [int]($h * $sc[1]))), (New-Object System.Drawing.Rectangle([int]($ta[0] * $k), [int]($ta[1] * $k), $w, $h)), [System.Drawing.GraphicsUnit]::Pixel); $g.Dispose()
                $line = ((@(Read-PantheonOcrLines -Bitmap $o | Sort-Object X) | ForEach-Object { [string]$_.Text }) -join ' ').Trim(); $o.Dispose()
                if ($line) { [void]$reads.Add($line) }
            } catch { }
        }
        $rank = ''; $votes = @{}; $unranked = 0
        foreach ($t in $reads) {
            if (-not $rank -and $t -match '\[(\d{1,2})[\]1I|]?\s*$') { $rank = $Matches[1] }
            if ($t -notmatch '/\s*(.+)$') { continue }
            $nm = ($Matches[1] -replace '\[\s*\d.*$', '' -replace '\s+', ' ').Trim()
            $w1 = ($nm -split ' ')[0]
            if ($w1.Length -ge 6 -and [Pantheon.Vision]::EditDistance($w1, 'UNRANKED') -le 2) { $unranked++; $nm = $nm.Substring($w1.Length).Trim() }
            if ($nm.Length -lt 3) { continue }
            $r = Find-PantheonGameName -Text $nm -Names $itemNames
            $plain = ($nm -replace '[^A-Za-z0-9]', '')
            $exact = @($itemNames | Where-Object { ($_ -replace '[^A-Za-z0-9]', '') -eq $plain }) | Select-Object -First 1
            $v = if ($exact) { $exact.ToUpperInvariant() } elseif ($r.Score -ge 0.75) { $r.Name.ToUpperInvariant() } elseif (-not $itemNames.Count) { $nm.ToUpperInvariant() } else { '' }
            if ($v) { $votes[$v] = 1 + [int]$votes[$v] }
        }
        $item = @($votes.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 1 | ForEach-Object { $_.Key })
        $text = 'UPGRADES/' + $(if ($unranked -and -not $rank) { 'UNRANKED ' } else { '' }) + $(if ($item.Count) { $item[0] } else { '' }) + $(if ($rank) { ' [' + $rank + ']' } else { '' })
        foreach ($f in $frag) { $used[$f.N] = 1 }
        & $add 'Label' $m.title.name $text $null $m.title.x ($ta[1] + 6) ($titleEnd - $m.title.x + 2) ($ta[3] - 14)

        # (After the title: icons, in groups of runs. The last group, when it is narrow, is the forma count; the group
        # before it the forma icon; anything before that the mark of a focus lens.)
        $groups = New-Object System.Collections.ArrayList
        for ($i = $firstIcon; $i -lt $runs.Count; $i++) {
            if ($groups.Count -and ($runs[$i][0] - $groups[$groups.Count - 1][1]) -lt $m.title.iconGap) { $groups[$groups.Count - 1][1] = $runs[$i][1] } else { [void]$groups.Add(@($runs[$i][0], $runs[$i][1])) }
        }
        if ($groups.Count -ge 2 -and ($groups[$groups.Count - 1][1] - $groups[$groups.Count - 1][0]) -le $m.title.formaSize[0]) {
            $lastRun = $groups[$groups.Count - 1]
            $fb = @(($lastRun[0] - 3), ($ta[1] + 8), ($lastRun[1] - $lastRun[0] + 7), ($ta[3] - 16))
            # (The title's tall digits read poorly alone. Pasted after the "[30]" of the title they read; with no rank
            # shown there is nothing to paste after, and only a lone thin stroke is taken, as a 1.)
            $t = ''
            $rk = @($frag | Where-Object { $_.Read -match '\[' }) | Select-Object -First 1
            if ($rk) {
                foreach ($sc in @(@(2.0, 1.0), @(1.0, 1.0), @(1.0, 0.5))) {
                    try {
                        $tw = [int](($rk.W + 20) * $k); $dw = [int]($fb[2] * $k); $hh = [int]($ta[3] * $k)
                        $o = New-Object System.Drawing.Bitmap(([int](($tw + $dw + 16) * $sc[0]) + 80), ([int]($hh * $sc[1]) + 80)); $g = [System.Drawing.Graphics]::FromImage($o); $g.Clear([System.Drawing.Color]::Black); $g.InterpolationMode = 'HighQualityBicubic'
                        $g.DrawImage($Bitmap, (New-Object System.Drawing.Rectangle(40, 40, [int]($tw * $sc[0]), [int]($hh * $sc[1]))), (New-Object System.Drawing.Rectangle([int](($rk.X - 10) * $k), [int]($ta[1] * $k), $tw, $hh)), [System.Drawing.GraphicsUnit]::Pixel)
                        $g.DrawImage($Bitmap, (New-Object System.Drawing.Rectangle((40 + [int](($tw + 16) * $sc[0])), 40, [int]($dw * $sc[0]), [int]($hh * $sc[1]))), (New-Object System.Drawing.Rectangle([int]($fb[0] * $k), [int]($ta[1] * $k), $dw, $hh)), [System.Drawing.GraphicsUnit]::Pixel)
                        $g.Dispose(); $got = @(Read-PantheonOcrLines -Bitmap $o | ForEach-Object { [string]$_.Text }); $o.Dispose()
                        foreach ($line in $got) { if ($line -match '\[\d{1,2}[\]1I|]?\s+(\d{1,2})\s*$') { $t = $Matches[1]; break } }
                    } catch { }
                    if ($t) { break }
                }
            }
            if (-not $t) { $t = Read-PantheonSmallText -Bitmap $Bitmap -X ([int](($fb[0] - 2) * $k)) -Y ([int](($fb[1] - 4) * $k)) -W ([int](($fb[2] + 4) * $k)) -H ([int](($fb[3] + 6) * $k)) -Margins @(0, 4) }
            if ($t -notmatch '^\d{1,2}$' -and ($lastRun[1] - $lastRun[0]) -le $m.title.oneWidth) { $t = '1' }
            & $add 'Value' $m.title.formaName $(if ($t -match '^\d{1,2}$') { $t } else { '' }) $null $fb[0] $fb[1] $fb[2] $fb[3]
            $fi = $groups[$groups.Count - 2]
            & $add 'Icon or graphic' $m.title.formaIconName '' $null ($fi[0] - 3) ($ta[1] + 7) ($fi[1] - $fi[0] + 7) ($ta[3] - 18)
            if ($groups.Count -ge 3) { $l0 = $groups[0][0]; $l1 = $groups[$groups.Count - 3][1]; & $add 'Icon or graphic' $m.title.lensName '' $null ($l0 - 4) $ta[1] ($l1 - $l0 + 7) ($ta[3] + 1) }
        }
    }

    # ---- platinum (top right), capacity
    $pa = $m.platinum.area
    $pf = @(& $free $pa[0] $pa[1] $pa[2] $pa[3]) | Select-Object -First 1
    if ($pf) {
        & $add 'Value' $m.platinum.name (($pf.Read -replace '[^\d,]', '') -replace '^0(?=\d\d,)', '') $pf $pf.X $pf.Y $pf.W $pf.H
        $ic = $m.platinum.icon
        & $add 'Icon or graphic' $m.platinum.iconName '' $null ($pf.X - 1) $ic[1] $ic[2] $ic[3]
        # (Credits to its left and Endo to its right, each after its own icon; the plain reading drops both.)
        foreach ($side in @(@($m.platinum.creditsName, $m.platinum.creditsX, ($pf.X - 12), $m.platinum.creditsIconName), @($m.platinum.endoName, ($pf.X + $pf.W + $m.platinum.endoGap), $m.platinum.endX, $m.platinum.endoIconName))) {
            $bx = & $bright $side[1] ($pf.Y + 2) $side[2] ($pf.Y + $pf.H - 2) 12
            if (-not $bx -or $bx[2] -lt 10) { continue }
            foreach ($f in @(& $free ($bx[0] - 6) ($pf.Y - 6) ($bx[0] + $bx[2]) ($pf.Y + $pf.H))) { $used[$f.N] = 1 }
            $v = ''
            foreach ($try in @((& $small $bx[0] $bx[1] $bx[2] $bx[3]), (& $look ($bx[0] - 6) ($bx[1] - 6) ($bx[2] + 12) ($bx[3] + 12)))) {
                $c = ([string]$try -replace '\s', '' -replace '!', '1' -replace '[^\d,]', '')
                if ($c -match '^\d{1,3}(,\d{3})*$') { $v = $c; break }
            }
            & $add 'Value' $side[0] $v $null $bx[0] $bx[1] $bx[2] $bx[3]
            & $add 'Icon or graphic' $side[3] '' $null ($bx[0] + $ic[0]) $ic[1] $ic[2] $ic[3]
        }
    }
    $ca = $m.capacity.valueArea
    $cf = @(& $free $ca[0] $ca[1] ($ca[0] + $ca[2]) ($ca[1] + $ca[3])) | Select-Object -First 1
    if ($cf) { & $add 'Value' $m.capacity.name (($cf.Read -replace '[^\d/]', '')) $cf $cf.X $cf.Y $cf.W $cf.H }
    else { $t = (& $look $ca[0] $ca[1] $ca[2] $ca[3]) -replace '[^\d/]', ''; $bx = & $bright $ca[0] ($ca[1] + 4) ($ca[0] + $ca[2]) ($ca[1] + $ca[3] - 4) 8; if ($bx -and $t -match '^\d+/\d+$') { & $add 'Value' $m.capacity.name $t $null $bx[0] $bx[1] $bx[2] $bx[3] } }

    # ---- the stat list: a label and, at the right end of its row, a value; headings in capitals
    $st = $m.stats
    $labels = @(& $free $st.labelX[0] $st.y[0] $st.labelX[1] $st.y[1])
    $vals = @($src | Where-Object { -not $used[$_.N] -and $_.X -ge $st.valueX[0] -and $_.X -le $st.valueX[1] -and $_.Y -ge $st.y[0] -and $_.Y -le $st.y[1] })
    $isWf = [bool]@($labels | Where-Object { $_.Read.Trim() -match '^(Health|Armor|Sprint Speed)\b' }).Count
    $kind = if ($isWf) { 'Warframe' } else { 'Weapon' }
    $types = (@($m.damageTypes) -join '|'); $head = ''
    foreach ($f in @($labels | Sort-Object Y)) {
        $cy = $f.Y + $f.H / 2.0
        $raw = $f.Read
        $t = ($raw -replace '^[^A-Za-z0-9]+', '' -replace '\s*[^\w)%]+$', '').Trim()
        if (-not $t) { continue }
        $x = $f.X; $w = $f.W
        if ($raw -match '[^\w)%]\s*$' -or $raw -match '\s$') { $w = [Math]::Max(8, $w - $st.markWidth) }
        if ($t -cmatch '^[A-Z][A-Z /]+$' -and $x -lt $st.indentX) { $head = $t; & $add 'Label' ($kind + ' stat heading') $t $f $x $f.Y $w $f.H; continue }
        # (A damage type's icon is sometimes read as a stray letter in front: "y Puncture".)
        if ($t -match ('^\S{1,2} (' + $types + ')\b')) { $lead = $t.IndexOf(' ') + 1; $t = $t.Substring($lead); $cut = [int]($w * $lead / [double]($t.Length + $lead)); $x += $cut; $w -= $cut }
        $word = ($t -split '[ (]')[0]; $note = ''; $tn = $t
        if ($word -match ('^(' + $types + ')$')) {
            $tn = $word + ' Damage'
            $comb = $m.combined.PSObject.Properties[$word]
            if ($comb) { $t = $word + ' ( + )'; $note = ' (' + [string]$comb.Value + ' icons inside the brackets)' } else { $t = $word }
        }
        $nm = $kind + ' ' + $tn + $(if ($head) { ' (' + $head + ')' } else { '' })
        & $add 'Label' ($nm + $note) $t $f $x $f.Y $w $f.H
        $v = @($vals | Where-Object { -not $used[$_.N] -and [Math]::Abs(($_.Y + $_.H / 2.0) - $cy) -le 7 }) | Select-Object -First 1
        $ib = & $bright $st.valueX[0] ($cy - 8) $st.valueEndX ($cy + 8) 4
        if (-not $v -and -not $ib) { continue }
        $vt = if ($v) { ConvertTo-PantheonLayoutValue $v.Read } else { '' }
        # (A value cut short on the left, or not read at all: read its own row again, enlarged.)
        if ($ib -and (-not $v -or $ib[2] - $v.W -gt 5)) {
            $again = & $small $ib[0] $ib[1] $ib[2] $ib[3]
            if (-not $again) {
                # (Last try: the row on its own. "%" comes back as "0/0"; a bare number on a row that shows a share gets its sign.)
                $again = ((& $look ($ib[0] - 30) ($ib[1] - 7) ($ib[2] + 36) ($ib[3] + 14)) -replace '\s', '' -replace '[0oO]/[0oO]$', '%')
                if ($again -match '^\d+(\.\d+)?$' -and @($st.percent) -contains $tn) { $again += '%' }
                if ($again -notmatch '^[\d.,]+[%xsm]?$') { $again = '' }
            }
            if ($again -and (-not $vt -or $again.Length -gt $vt.Length)) { $vt = $again }
        }
        if ($ib) { & $add 'Value' ($nm + ' Value') $vt $v $ib[0] $ib[1] $ib[2] $ib[3] } else { & $add 'Value' ($nm + ' Value') $vt $v $v.X $v.Y $v.W $v.H }
    }

    # ---- config tabs: the open one is written in red (less green in its letters)
    $tb = $m.tabs; $i = 0
    foreach ($f in @(& $free $tb.x[0] $tb.y[0] $tb.x[1] $tb.y[1] | Sort-Object X)) {
        $r = 0L; $gsum = 0L; $cnt = 0
        for ($yy = [int]($f.Y * $k); $yy -lt [int](($f.Y + $f.H) * $k) -and $yy -lt $Bitmap.Height; $yy += 2) { for ($xx = [int]($f.X * $k); $xx -lt [int](($f.X + $f.W) * $k) -and $xx -lt $Bitmap.Width; $xx += 2) { $p = $Bitmap.GetPixel($xx, $yy); if ($p.R -ge 150 -and $p.B -lt 100) { $gsum += $p.G; $cnt++ } } }
        $open = ($cnt -gt 0 -and ($gsum / $cnt) -lt $tb.openGreenBelow)
        $letter = [string][char](65 + [Math]::Min($i, 25)); $i++
        & $add 'Button' ('Config tab ' + $letter + $(if ($open) { ' (selected)' } else { '' })) ($f.Read.Trim() -creplace '^CONFIG([A-Z])$', 'CONFIG $1') $f $f.X $f.Y $f.W $f.H
        $tabEnd = $f.X + $f.W
    }
    # (While another config can be bought, a small plus stands after the last tab.)
    if ($i -gt 0) { $pb = & $bright ($tabEnd + $tb.plusGap[0]) ($tb.y[0] + 4) ($tabEnd + $tb.plusGap[1]) ($tb.y[1] + 6) 20; if ($pb -and $pb[2] -le 30) { & $add 'Icon or graphic' $tb.plusName '' $null $pb[0] $pb[1] $pb[2] $pb[3] } }

    # ---- arcanes (right of the grid)
    $ar = $m.arcanes; $slotNo = 0
    foreach ($band in @($ar.bands)) {
        $slotNo++
        $mine = @(& $free $ar.x[0] $band[0] $ar.x[1] $band[1] | Sort-Object Y)
        if (-not $mine.Count) { continue }
        $joined = (($mine | ForEach-Object { $_.Read.Trim() }) -join ' ')
        if ($joined -match 'EMPTY|SLOT') {
            $li = 0; foreach ($f in $mine) { $li++; & $add 'Label' ('Arcane ' + $slotNo + ': empty slot (' + $(if ($li -eq 1) { 'first' } else { 'second' }) + ' line)') (($f.Read -replace '[^A-Z ]', '').Trim()) $f $f.X $f.Y $f.W $f.H }
            continue
        }
        $name = (& $pickName @($joined, (& $look $ar.x[0] $band[0] ($ar.x[1] - $ar.x[0] + 100) ($band[1] - $band[0] + 20))) $arcaneNames $m.slots.alike).Name
        if (-not $name) { $name = & $tidy $joined }
        foreach ($f in ($mine | Select-Object -Skip 1)) { $used[$f.N] = 1 }
        & $add 'Value' ('Arcane ' + $slotNo) $name $mine[0] $mine[0].X $mine[0].Y $mine[0].W $mine[0].H
    }

    # ---- mod slots: a grid of fixed places; a hovered mod's enlarged card covers the slot under it
    $isMelee = [bool]@($labels | Where-Object { $_.Read.Trim() -match '^(Attack Speed|Combo Duration|Follow Through)\b' }).Count
    $sl = if ($isWf) { $m.slots.warframe } elseif ($isMelee) { $m.slots.melee } else { $m.slots.weapon }
    $hw = $m.slots.half[0]; $hh = $m.slots.half[1]
    $cells = New-Object System.Collections.ArrayList
    $nSlot = 0
    foreach ($ry in @($sl.rows)) { foreach ($cx in @($sl.cols)) { $nSlot++; [void]$cells.Add(@{ Name = ('Fitted mod, slot ' + $nSlot); Cx = [int]$cx; Cy = [int]$ry; Grid = $true }) } }
    foreach ($extra in 'aura', 'stance', 'exilus') { $p = $sl.PSObject.Properties[$extra]; if ($p) { [void]$cells.Add(@{ Name = ($extra.Substring(0, 1).ToUpper() + $extra.Substring(1) + ' mod'); Cx = [int]$p.Value[0]; Cy = [int]$p.Value[1]; Grid = $false }) } }
    $ga = $m.slots.area
    $inGrid = @(& $free $ga[0] $ga[1] $ga[2] $ga[3])
    $onCell = { param($f, $c) [Math]::Abs(($f.X + $f.W / 2.0) - $c.Cx) -le $hw -and [Math]::Abs(($f.Y + $f.H / 2.0) - $c.Cy) -le $hh }
    $isNum = { param($f) $f.H -le 30 -and $f.W -le 46 -and $f.Read.Trim() -match '^\W?\d{1,3}\s?\D{0,2}$' }
    $stray = @($inGrid | Where-Object { $f = $_; ($f.X + $f.W / 2.0) -lt $m.slots.gridEndX -and -not (& $isNum $f) -and -not @($cells | Where-Object { & $onCell $f $_ }).Count })
    $hover = $stray.Count -ge 2
    $covered = @{}
    if ($hover) {
        $y0 = ($stray | ForEach-Object { $_.Y } | Measure-Object -Minimum).Minimum - 70; $y1 = ($stray | ForEach-Object { $_.Y + $_.H } | Measure-Object -Maximum).Maximum + 40
        $hx = ($stray | ForEach-Object { $_.X + $_.W / 2.0 } | Measure-Object -Average).Average
        foreach ($c in $cells) { if ([Math]::Abs($c.Cx - $hx) -le $hw -and $c.Cy -ge $y0 -and $c.Cy -le $y1) { $covered[$c.Name] = 1 } }
        # (Lines of the enlarged card that happen to lie on a covered slot's place belong to the card too.)
        $stray = @($stray) + @($inGrid | Where-Object { $f = $_; -not (& $isNum $f) -and $stray -notcontains $f -and @($cells | Where-Object { $covered[$_.Name] -and (& $onCell $f $_) }).Count })
    }
    # (A mod is fitted once per item, so a name one slot has settled on is not offered to the others: the surest
    # slots are settled first.)
    $work = New-Object System.Collections.ArrayList
    foreach ($c in $cells) {
        if ($covered[$c.Name]) { continue }
        $mine = @($inGrid | Where-Object { -not $used[$_.N] -and (& $onCell $_ $c) -and -not (& $isNum $_) } | Sort-Object Y)
        $ink = & $bright ($c.Cx - $hw + 14) ($c.Cy - 12) ($c.Cx + $hw - 14) ($c.Cy + 12) 25
        if (-not $mine.Count -and -not $ink) { continue }
        $cands = @()
        if ($mine.Count) { $cands += (($mine | ForEach-Object { $_.Read.Trim() }) -join ' ') }
        $cands += (& $look ($c.Cx - $hw) ($c.Cy - 18) (2 * $hw) 40)
        $cands += (& $look ($c.Cx - $hw + 8) ($c.Cy - 14) (2 * $hw - 16) 30)
        [void]$work.Add(@{ Cell = $c; Mine = $mine; Ink = $ink; Cands = @($cands | Where-Object { $_ }); First = (& $pickName $cands $modNames $m.slots.alike) })
    }
    $taken = New-Object 'System.Collections.Generic.HashSet[string]'
    foreach ($wk in @($work | Sort-Object { - $_.First.Score })) {
        $c = $wk.Cell; $mine = $wk.Mine; $ink = $wk.Ink
        $pick = $wk.First
        if ($pick.Name -and $taken.Contains($pick.Name)) { $pick = & $pickName $wk.Cands @($modNames | Where-Object { -not $taken.Contains($_) }) $m.slots.alike }
        $name = $pick.Name
        if ($name) { [void]$taken.Add($name) }
        if (-not $name) { foreach ($f in $mine) { & $add 'Not text' '' '' $f $f.X $f.Y $f.W $f.H }; continue }
        if ($mine.Count) {
            $x0 = ($mine | ForEach-Object { $_.X } | Measure-Object -Minimum).Minimum; $x1 = ($mine | ForEach-Object { $_.X + $_.W } | Measure-Object -Maximum).Maximum
            $yy0 = ($mine | ForEach-Object { $_.Y } | Measure-Object -Minimum).Minimum; $yy1 = ($mine | ForEach-Object { $_.Y + $_.H } | Measure-Object -Maximum).Maximum
            foreach ($f in ($mine | Select-Object -Skip 1)) { $used[$f.N] = 1 }
            & $add 'Value' $c.Name $name $mine[0] $x0 $yy0 ($x1 - $x0) ($yy1 - $yy0)
        } else { & $add 'Value' $c.Name $name $null $ink[0] $ink[1] $ink[2] $ink[3] }
    }
    foreach ($f in @($inGrid | Where-Object { -not $used[$_.N] -and (& $isNum $_) })) {
        $c = @($cells | Where-Object { [Math]::Abs(($f.X + $f.W / 2.0) - $_.Cx) -le $hw -and ($_.Cy - ($f.Y + $f.H / 2.0)) -ge 14 -and ($_.Cy - ($f.Y + $f.H / 2.0)) -le 50 }) | Select-Object -First 1
        if ($c -and -not $covered[$c.Name]) { & $add 'Value' (($c.Name -replace '^Fitted mod, ', 'Fitted mod drain, ') -replace ' mod$', ' mod drain') (& $drain $f.Read.Trim()) $f $f.X $f.Y $f.W $f.H }
    }
    if ($hover) {
        $first = $true
        foreach ($f in @($stray | Sort-Object Y)) {
            $t = $f.Read.Trim()
            if ($first) { $first = $false; $nm = (& $pickName @($t) $modNames $m.slots.alike).Name; & $add 'Value' 'Hovered mod: name' $(if ($nm) { $nm } else { $t }) $f $f.X $f.Y $f.W $f.H }
            elseif ($t -cmatch '^[A-Z][A-Z ]{2,}$') { & $add 'Label' 'Hovered mod: fits' $t $f $f.X $f.Y $f.W $f.H }
            else { & $add 'Description' 'Hovered mod: description' $t $f $f.X $f.Y $f.W $f.H }
        }
    }

    # ---- icons at fixed places (the three config buttons), and under Rank Bonuses a Warframe's passive and abilities
    # (Always there, lit or dim: the notifications field cycles through what it shows.)
    foreach ($x in @($m.fixed)) { $b = $x.box; & $add 'Icon or graphic' $x.name '' $null $b[0] $b[1] $b[2] $b[3] }
    if ($isWf) {
        $own = ''; if ($item.Count) { $own = ([string]$item[0] -replace '\s+(PRIME|UMBRA)$', ''); $own = (($own.ToLowerInvariant() -split ' ' | ForEach-Object { if ($_) { $_.Substring(0, 1).ToUpper() + $_.Substring(1) } }) -join ' ') }
        $abil = Get-PantheonWarframeAbilities -Root $Root -Name $own
        $ai = 0
        foreach ($b in @($m.abilities.boxes)) {
            if (& $bright $b[0] $b[1] ($b[0] + $b[2]) ($b[1] + $b[3]) 20) {
                $nm = if ($ai -eq 0) { $m.abilities.passiveName } elseif ($abil.Count -ge $ai) { 'Ability ' + $ai + ' Icon (' + $abil[$ai - 1] + ' - ' + $own + ')' } else { 'Ability ' + $ai + ' Icon' }
                & $add 'Icon or graphic' $nm '' $null $b[0] $b[1] $b[2] $b[3]
            }
            $ai++
        }
        # (The row of filters above the collection: which marks it holds depends on the kind of item.)
        foreach ($x in @($m.filters.warframe)) { $b = $x.box; if (& $bright $b[0] $b[1] ($b[0] + $b[2]) ($b[1] + $b[3]) 12) { & $add 'Icon or graphic' $x.name '' $null $b[0] $b[1] $b[2] $b[3] } }
    }

    # ---- words that are always there, then the mod collection, then what is left
    foreach ($f in @($src | Where-Object { -not $used[$_.N] })) {
        $t = $f.Read.Trim()
        $hit = @($m.words | Where-Object { $t -match $_.match -and (-not $_.PSObject.Properties['minY'] -or $f.Y -ge $_.minY) }) | Select-Object -First 1
        if ($hit) { & $add $hit.kind $hit.name $hit.says $f $f.X $f.Y $f.W $f.H }
    }
    $co = $m.collection
    $coll = @($src | Where-Object { -not $used[$_.N] -and $_.Y -ge $co.y[0] -and $_.Y -le $co.y[1] })
    foreach ($f in $coll) {
        $t = $f.Read.Trim()
        if ($f.H -le 30 -and $f.W -le 46 -and $t -match '^\W?\d{1,3}\s?\D{0,2}$') { & $add 'Value' $co.drainName (& $drain ($t -replace '^\W', '')) $f $f.X $f.Y $f.W $f.H; continue }
        $cut = ($f.X + $f.W) -ge $co.edgeX
        $below = @($coll | Where-Object { $_.N -ne $f.N -and $_.Y -gt $f.Y + 10 -and $_.Y -lt $f.Y + 34 -and [Math]::Abs(($_.X + $_.W / 2.0) - ($f.X + $f.W / 2.0)) -le 60 -and $_.Read.Trim() -notmatch '^\d' }).Count
        $above = @($coll | Where-Object { $_.N -ne $f.N -and $_.Y -lt $f.Y - 10 -and $_.Y -gt $f.Y - 34 -and [Math]::Abs(($_.X + $_.W / 2.0) - ($f.X + $f.W / 2.0)) -le 60 -and $_.Read.Trim() -notmatch '^\d' }).Count
        $says = & $tidy $t
        if ($cut) { & $add 'Value' ($co.name + ' (cut by the edge)') $says $f $f.X $f.Y $f.W $f.H }
        elseif ($below -or $above) {
            # (A name on two lines: both lines together are looked up, then the name is split where the lines break.)
            $other = @($coll | Where-Object { $_.N -ne $f.N -and [Math]::Abs($_.Y - $f.Y) -gt 10 -and [Math]::Abs($_.Y - $f.Y) -lt 34 -and [Math]::Abs(($_.X + $_.W / 2.0) - ($f.X + $f.W / 2.0)) -le 60 -and $_.Read.Trim() -notmatch '^\d' }) | Select-Object -First 1
            $l1 = if ($below) { $says } else { & $tidy $other.Read.Trim() }; $l2 = if ($below) { & $tidy $other.Read.Trim() } else { $says }
            $r = Find-PantheonGameName -Text ($l1 + ' ' + $l2) -Names $modNames
            if ($r.Score -ge 0.8) {
                $wd = @($r.Name -split ' '); $bi = 1; $bd = 999
                for ($i = 1; $i -lt $wd.Count; $i++) { $d = [Math]::Abs((($wd[0..($i - 1)]) -join ' ').Length - $l1.Length); if ($d -lt $bd) { $bd = $d; $bi = $i } }
                if ($wd.Count -ge 2) { $says = if ($below) { ($wd[0..($bi - 1)]) -join ' ' } else { ($wd[$bi..($wd.Count - 1)]) -join ' ' } }
            }
            & $add 'Value' ($co.name + $(if ($below) { ' (first line)' } else { ' (second line)' })) $says $f $f.X $f.Y $f.W $f.H
        }
        else {
            $r = Find-PantheonGameName -Text $t -Names $modNames
            $starts = @(); if ($says.Length -ge 6) { $starts = @($modNames | Where-Object { $_.StartsWith($says, [System.StringComparison]::OrdinalIgnoreCase) }) }
            if ($starts.Count -eq 1) { & $add 'Value' $co.name $starts[0] $f $f.X $f.Y $f.W $f.H }
            elseif ($r.Score -ge $m.slots.alike) { & $add 'Value' $co.name $r.Name $f $f.X $f.Y $f.W $f.H }
            elseif (($says -replace '[^A-Za-z]', '').Length -lt 4) { & $add 'Not text' '' '' $f $f.X $f.Y $f.W $f.H }
            else { & $add 'Value' $co.name $says $f $f.X $f.Y $f.W $f.H }
        }
    }
    foreach ($f in @($src | Where-Object { -not $used[$_.N] })) { & $add 'Not text' '' '' $f $f.X $f.Y $f.W $f.H }
    foreach ($o in $out) { $o.X = [int][Math]::Round($o.X * $k); $o.Y = [int][Math]::Round($o.Y * $k); $o.W = [int][Math]::Max(1, [Math]::Round($o.W * $k)); $o.H = [int][Math]::Max(1, [Math]::Round($o.H * $k)) }
    return $out.ToArray()
}
# The reader's version, kept with every reading so a check can say which reader produced its numbers. Raise it when
# the plain reading or a layout reader changes what it gives.
$script:SnapshotReaderVersion = '2026.11.23'
function Get-PantheonSnapshotReaderVersion { return $script:SnapshotReaderVersion }
function Read-PantheonSnapshotPicture {
    # A snapshot's picture at the snapshot's own size: the full picture, or its preview enlarged (for the eye: boxes
    # and cut-outs stay in place; never for reading).
    param($Snapshot)
    $b = Read-PantheonBitmapCopy -Path $Snapshot.Image
    if (-not $Snapshot.Preview -or ($b.Width -eq $Snapshot.Width -and $b.Height -eq $Snapshot.Height)) { return $b }
    $full = New-Object System.Drawing.Bitmap([int]$Snapshot.Width, [int]$Snapshot.Height)
    $g = [System.Drawing.Graphics]::FromImage($full); $g.InterpolationMode = 'HighQualityBicubic'
    $g.DrawImage($b, 0, 0, $full.Width, $full.Height); $g.Dispose(); $b.Dispose()
    return $full
}
function Convert-PantheonSnapshotToCheck {
    # Makes a done snapshot a check snapshot: its labels stay, its full picture is replaced by a small preview
    # (JPEG, -Width pixels wide). After this it cannot be read again or scored against a changed reader, so only a
    # snapshot marked done is taken (its labels have been looked over). Returns the bytes freed (0: nothing done).
    param([string]$Root, [string]$Id, [int]$Width = 960, [int]$Quality = 80)
    if ($Id -notmatch '^\d{13}$') { throw 'not a snapshot id' }
    $s = Get-PantheonSnapshot -Root $Root -Id $Id
    if (-not $s -or -not $s.Done -or $s.Preview -or -not (Test-Path -LiteralPath $s.Image)) { return 0L }
    $dir = Get-PantheonSnapshotFolder $Root
    $small = Join-Path $dir ($Id + '.preview.jpg')
    $before = (Get-Item -LiteralPath $s.Image).Length
    $b = Read-PantheonBitmapCopy -Path $s.Image
    try {
        $w = [Math]::Min($Width, $b.Width); $h = [int][Math]::Max(1, [Math]::Round($b.Height * $w / [double]$b.Width))
        $p = New-Object System.Drawing.Bitmap($w, $h); $g = [System.Drawing.Graphics]::FromImage($p); $g.InterpolationMode = 'HighQualityBicubic'
        $g.DrawImage($b, 0, 0, $w, $h); $g.Dispose()
        $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
        $ep = New-Object System.Drawing.Imaging.EncoderParameters(1); $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$Quality)
        try { $p.Save($small, $codec, $ep) } finally { $p.Dispose(); $ep.Dispose() }
    } finally { $b.Dispose() }
    if (-not (Test-Path -LiteralPath $small) -or (Get-Item -LiteralPath $small).Length -lt 100) { return 0L }
    $s.Kind = 'check'
    Write-PantheonSnapshot -Root $Root -Record (ConvertTo-PantheonSnapshotRecord $s)
    # (2026-12-25) The labels are read back from the disk before the picture goes: every field, as it was.
    $back = Get-PantheonSnapshot -Root $Root -Id $Id
    $said = { param($x) (@($x.Fields) | ForEach-Object { [string]$_.Kind + '|' + $_.Name + '|' + $_.Says }) -join "`n" }
    if (-not $back -or -not $back.Done -or (& $said $back) -cne (& $said $s)) { [System.IO.File]::Delete($small); return 0L }
    [System.IO.File]::Delete($s.Image)
    # (At least 1 when the picture was dropped: a tiny flat picture can be smaller than its preview.)
    return [long][Math]::Max(1, $before - (Get-Item -LiteralPath $small).Length)
}
function Remove-PantheonSnapshot {
    param([string]$Root, [string]$Id)
    if ($Id -notmatch '^\d{13}$') { throw 'not a snapshot id' }
    $dir = Get-PantheonSnapshotFolder $Root
    foreach ($e in '.png', '.json', '.preview.jpg') { $p = Join-Path $dir ($Id + $e); if (Test-Path -LiteralPath $p) { [System.IO.File]::Delete($p) } }
}

Export-ModuleMember -Function Get-PantheonSnapshotPlan, Get-PantheonSnapshotFolder, Get-PantheonSnapshotLayout, Get-PantheonAspectName, Get-PantheonSnapshotDisplay, Set-PantheonSnapshotDisplay,
    Get-PantheonSnapshot, Get-PantheonSnapshots, Save-PantheonSnapshot, Set-PantheonSnapshotLabel, Set-PantheonSnapshotFields, Read-PantheonSnapshotFields, Read-PantheonSnapshotHits, Get-PantheonHitScreen, Update-PantheonSnapshotReading,
    Measure-PantheonSnapshot, Get-PantheonSnapshotNeeds, Remove-PantheonSnapshot, Test-PantheonSnapshotSame, Read-PantheonOcrBox, Read-PantheonSnapshotArea, Add-PantheonSnapshotMemory, Get-PantheonGameNames, Get-PantheonWarframeAbilities, Find-PantheonGameName, Read-PantheonUpgradeByLayout, Find-PantheonSnapshotMenu, Get-PantheonSnapshotLayoutSeen, Get-PantheonSnapshotReaderVersion, Read-PantheonSnapshotPicture, Convert-PantheonSnapshotToCheck, Get-PantheonSnapshotMap, Read-PantheonSnapshotByLayout, ConvertTo-PantheonLayoutValue, Read-PantheonSmallText, Read-PantheonOcrLines, Read-PantheonBitmapCopy, Test-PantheonTextSame
Export-ModuleMember -Function Invoke-PantheonScreenReadEngine, Get-PantheonScreenReadData, ConvertTo-PantheonScreenLines, Read-PantheonRelicRewardLines, Read-PantheonRivenLines, Read-PantheonRelicRewards, Read-PantheonRiven, Set-PantheonScreenReaderGold, Measure-PantheonScreenReader
Export-ModuleMember -Function Import-PantheonVision, Get-PantheonTrainerFolder, Get-PantheonTrainerSize, New-PantheonTrainerSession, Step-PantheonTrainer, Close-PantheonTrainerSession,
    New-PantheonTrainerCoverage, Add-PantheonTrainerCoverage, Get-PantheonFightDpsNow, Measure-PantheonFightDps, Get-PantheonTrainerSummary, Add-PantheonTrainerSummary, Import-PantheonTrainerCoverage,
    Get-PantheonTrainerCurriculum, Get-PantheonTrainerTasks, Get-PantheonTaskCount, Get-PantheonMetric, Get-PantheonValue,
    Initialize-PantheonOcr, Read-PantheonOcrText, Read-PantheonDamageNumbers, Import-PantheonDamageTypes, Get-PantheonTypeMultiplier, Find-PantheonWeapon, Read-PantheonWeaponHud,
    Get-PantheonHitFactor, Add-PantheonHitSamples, Update-PantheonWeapon, Get-PantheonDpsEstimate, Import-PantheonEnemies, Find-PantheonEnemy, Get-PantheonEnemyScaled,
    Get-PantheonGlyphReviews, Save-PantheonGlyphReview, Get-PantheonGlyphTemplates, Read-PantheonPlate, Save-PantheonGlyphCrops,
    Get-PantheonCaughtGlyphs, Export-PantheonTrainerGlyphs, Get-PantheonFrameReading, Get-PantheonFrameValue,
    New-PantheonCleanupScan, Step-PantheonCleanupScan, Complete-PantheonCleanupScan, Get-PantheonCheckRules, Read-PantheonCheckCache, Update-PantheonCheckCache, Remove-PantheonUselessFrames, Get-PantheonShrinkPlan, Invoke-PantheonShrinkFrame,
    Get-PantheonTimedScore, Save-PantheonTimedRun, Get-PantheonBestTimedRun,
    Get-PantheonNumberChoices, Get-PantheonAnswerFile, Get-PantheonCategoryUse, Get-PantheonOwnCategories, Rename-PantheonCategory, Remove-PantheonCategory, Get-PantheonCustomCategories, Add-PantheonCustomCategory, Get-PantheonFieldChoices, Get-PantheonChoiceGroups, Get-PantheonNumberKind, Save-PantheonNumberSample, Get-PantheonNumberReviews, Save-PantheonNumberReview, ConvertTo-PantheonNumberValue, Get-PantheonBoxConfidence, Get-PantheonKindColour, Get-PantheonNumberSamples, Get-PantheonAuditedDps, New-PantheonNumberExport, Step-PantheonNumberExport,
    Select-PantheonNumberReading, Read-PantheonNumberByShapes, ConvertTo-PantheonDamageNumber, Get-PantheonSampleGlyphs, Read-PantheonNumberGlyphs, Update-PantheonNumberGlyphs, Get-PantheonNumberTemplates, Measure-PantheonNumberScore, Measure-PantheonIconScore,
    Get-PantheonTotal, Get-PantheonDatasetFolder, Get-PantheonWholeFrames, Select-PantheonReserveFrames, Export-PantheonRecording, Update-PantheonDatasetManifest, Test-PantheonRecordingExport, Remove-PantheonRecordingFrames, Get-PantheonRecordingStates, Get-PantheonRecordingDoubt, Invoke-PantheonExpiry, Get-PantheonPictureHold, Test-PantheonPictureHeld, Read-PantheonDatasetIconReviews,
    Get-PantheonCalibration, Get-PantheonConfidence, Get-PantheonKindThreshold, Get-PantheonGoldShown, Get-PantheonShotTime, Get-PantheonInvigorationWeek, Get-PantheonReadersLast, Add-PantheonScreenModelSample, Get-PantheonInvigorationPools, Get-PantheonWarframeNames, Test-PantheonWordLike, Find-PantheonInvigorationBuff, Find-PantheonFrameName, Read-PantheonInvigorationLines, Read-PantheonInvigoration, Get-PantheonReaderGoldFolder, Add-PantheonReaderGold, Get-PantheonReaderLabels, Save-PantheonReaderLabels, Set-PantheonInvigorationGold, Measure-PantheonInvigorationReader, Get-PantheonScreenWordMap, ConvertTo-PantheonScreenWords, Get-PantheonScreenFramePath, Get-PantheonScreenWordCache, Update-PantheonScreenWords, New-PantheonScreenModel, Find-PantheonScreenCombined, Get-PantheonScreenVisits, Get-PantheonGameVocabulary, Get-PantheonCharErrorRate, Invoke-PantheonVocabSnap, Measure-PantheonOcrQuality, Format-PantheonOcrQuality, Get-PantheonValueType, Get-PantheonRoleFromKind, ConvertTo-PantheonBoxAnswer, ConvertFrom-PantheonBoxAnswer, Get-PantheonDroppedSamples, Set-PantheonDroppedSample, Get-PantheonBoxKeys, Find-PantheonRepeatBoxes, Update-PantheonGlyphGuesses, Update-PantheonScreenGuesses, ConvertTo-PantheonTextKey, Get-PantheonTextLearned, Get-PantheonTextSuggestion, Get-PantheonScreenFromText, Read-PantheonNumberByShapes, Select-PantheonNumberReading, ConvertTo-PantheonDamageNumber, Get-PantheonNumberTemplates, Read-PantheonOcrLines, Get-PantheonTextFrames, New-PantheonTextScan, Step-PantheonTextScan, Read-PantheonBitmapCopy, Save-PantheonJpeg, Get-PantheonTextReviews, Save-PantheonTextReview, Get-PantheonSampleScreens, Save-PantheonSampleScreen, Test-PantheonTextSame, Get-PantheonTextSamples, Get-PantheonOcrSamples, Get-PantheonSampleDoubt, Get-PantheonAnswerDoubt, Measure-PantheonTextScore, Get-PantheonScoreBounds, Get-PantheonAnswersNeeded, Get-PantheonFieldTarget, Test-PantheonNeedsReview, Get-PantheonIconPredictions, Test-PantheonIconRight, New-PantheonFieldResult, Measure-PantheonReaders, Get-PantheonReadersCached, Get-PantheonScoreHistory, ConvertFrom-PantheonJsonFast, Get-PantheonKey, Get-PantheonReviewQueue,
    Get-PantheonScreenKinds, Get-PantheonScreenGroup, Add-PantheonScreenKind, Get-PantheonEeScreens, Update-PantheonEeLearned, Get-PantheonCombatTimes, Get-PantheonScreenGuess, Get-PantheonScreenRuns, Get-PantheonScenarioHits, Test-PantheonScenarioHit, Invoke-PantheonScenario, New-PantheonEeTail, Read-PantheonEeTail, Get-PantheonEeHint, Get-PantheonScreenReviews, Save-PantheonScreenReview, Get-PantheonScreenSamples, Get-PantheonScreenExamples, Find-PantheonScreen, Test-PantheonCombatScreen, Test-PantheonInMission, Get-PantheonScreenTimeline, Get-PantheonContextAt, Step-PantheonWatcher, Add-PantheonReserveScreens, Get-PantheonScreenPredictions
