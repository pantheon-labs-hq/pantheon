# Pantheon picture cut-out (cosmetic looks, step 5; Windows PowerShell 5.1).
#
# What it does: takes the background out of a picture of a Warframe (or any picture), on this PC, with U^2-Net's
# small model run by ONNX Runtime (helper\PantheonCutout.cs; the files and their licences: helper\onnx\LICENSES.txt).
# What it sends: nothing. The runtime has no network code, and its diagnostic events are switched off in this process
# before it starts (PantheonCutout.cs says how; a suite check proves it, and that no TCP connection is opened).
# What it keeps: only the picture the caller asks it to write. A picture it can't cut out is never lost: the caller
# keeps the plain picture.
# Cost: about 0.3-0.5 s of one background thread at below-normal priority per picture (2 of ORT's threads), and
# about 40 MB while the model is open; Close-PantheonCutoutIfIdle frees the model a minute after the last picture.

Set-StrictMode -Version 2.0
Add-Type -AssemblyName System.Drawing

$script:CutFailed = $null
$script:CutLastUse = [long]0
$script:CutIdleMs = [long]60000

function Get-PantheonCutoutFolder { return (Join-Path $PSScriptRoot 'onnx') }

function Import-PantheonCutout {
    # Compiles the cut-out and starts its runtime, once. $false (with the reason in Get-PantheonCutoutState) when it
    # can't, and it isn't tried again in this run.
    if (('Pantheon.Cutout' -as [type]) -and [Pantheon.Cutout]::Loaded) { return $true }
    if ($null -ne $script:CutFailed) { return $false }
    $dir = Get-PantheonCutoutFolder
    $dll = Join-Path $dir 'onnxruntime.dll'
    $model = Join-Path $dir 'u2netp.onnx'
    try {
        if (-not (Test-Path -LiteralPath $dll -PathType Leaf) -or -not (Test-Path -LiteralPath $model -PathType Leaf)) { throw 'the cut-out''s files are missing from helper\onnx' }
        if (-not [Environment]::Is64BitProcess) { throw 'the cut-out needs 64-bit PowerShell' }
        if (-not ('Pantheon.Cutout' -as [type])) {
            Add-Type -AssemblyName System.Drawing
            Add-Type -TypeDefinition ([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot 'PantheonCutout.cs'))) -Language CSharp -ReferencedAssemblies System.Drawing, System.Core
        }
        [Pantheon.Cutout]::ModelPath = $model
        if (-not [Pantheon.Cutout]::Load($dll)) { throw [Pantheon.Cutout]::Problem }
        return $true
    } catch {
        $script:CutFailed = $_.Exception.Message
        Write-Host "Picture cut-out: not available: $script:CutFailed"
        return $false
    }
}

function Get-PantheonCutoutState {
    $loaded = ('Pantheon.Cutout' -as [type]) -and [Pantheon.Cutout]::Loaded
    return [pscustomobject]@{
        loaded = [bool]$loaded
        problem = $(if ($null -ne $script:CutFailed) { $script:CutFailed } else { '' })
        telemetryOff = [bool]($loaded -and [Pantheon.Cutout]::TelemetryOff)
        modelOpen = [bool]($loaded -and [Pantheon.Cutout]::SessionOpen)
    }
}

function Invoke-PantheonCutout {
    # Cuts the background out of the picture at -Path and writes it as a PNG (with transparency, no metadata) to
    # -OutPath. Returns { ok; reason; coverage; mainBlob; ms }; on ok = $false nothing is written.
    param([Parameter(Mandatory)][string]$Path, [Parameter(Mandatory)][string]$OutPath, [long]$NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    $out = [ordered]@{ ok = $false; reason = ''; coverage = 0.0; mainBlob = 0.0; ms = 0.0 }
    if (-not (Import-PantheonCutout)) { $out.reason = 'The cut-out isn''t available: ' + $script:CutFailed; return [pscustomobject]$out }
    $script:CutLastUse = $NowMs
    $source = $null; $r = $null
    try {
        $source = New-Object System.Drawing.Bitmap $Path
        $r = [Pantheon.Cutout]::Run($source)
        $out.reason = $r.Reason; $out.coverage = $r.Coverage; $out.mainBlob = $r.MainBlob; $out.ms = $r.Ms
        if ($r.Ok) {
            $r.Picture.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
            $out.ok = $true
        }
    } catch {
        $out.ok = $false; $out.reason = 'The picture couldn''t be read or written: ' + $_.Exception.Message
    } finally {
        if ($null -ne $source) { $source.Dispose() }
        if ($null -ne $r -and $null -ne $r.Picture) { $r.Picture.Dispose() }
    }
    return [pscustomobject]$out
}

function Close-PantheonCutoutIfIdle {
    # Frees the model a minute after the last picture (the runtime stays loaded: about 30 MB). $true when it did.
    param([long]$NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    if (-not (('Pantheon.Cutout' -as [type]) -and [Pantheon.Cutout]::SessionOpen)) { return $false }
    if ($NowMs - $script:CutLastUse -lt $script:CutIdleMs) { return $false }
    [Pantheon.Cutout]::CloseSession()
    return $true
}

# ---- The Look panel's pictures (one per account, item and config) ----
# Kept in <data>\accounts\<key>\looks\<first 20 hex of the item path's SHA-256>-<config>.png, on this PC only. A picture
# holds whatever the game window showed, cropped to its middle (where the Arsenal shows the item); it leaves the PC only
# in a Friends share with its own tick, off by default.
# The crop (fractions of the window): where the Arsenal shows the item. To measure on real pictures (the lead's go).
# (2026-12-20, tuned on real Arsenal pictures, the owner's go) The game's menus are sized by the window's height, not its
# width: a share of the width took in the item's Swap/Upgrade/Appearance menu and the round preview on a wide window.
# The crop is centred and as wide as 0.76 of the height (0.38 each side; the whole width if narrower), from 4% to 98%
# of the height (the feet are near the bottom). The frame on the Arsenal stand filled it on every picture.
$script:LookCrop = @{ half = 0.38; y0 = 0.04; y1 = 0.98 }
$script:LookSha = $null

function Get-PantheonLookPicturePath {
    # The picture's path, or $null for a bad key, item or config. -Make: with its folder made.
    param($Settings, [string]$Key, [string]$Item, $Config, [switch]$Make)
    if ($Key -notmatch '^[0-9a-f]{64}$' -or $Item -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$' -or [string]$Config -notmatch '^([0-9]|1[0-5])$') { return $null }
    if ($null -eq $script:LookSha) { $script:LookSha = [System.Security.Cryptography.SHA256]::Create() }
    $hex = (($script:LookSha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($Item)) | Select-Object -First 10 | ForEach-Object { $_.ToString('x2') }) -join '')
    $dir = Join-Path (Join-Path (Join-Path $Settings.DataRoot 'accounts') $Key) 'looks'
    if ($Make -and -not (Test-Path -LiteralPath $dir)) { [void](New-Item -ItemType Directory -Path $dir -Force) }
    return (Join-Path $dir ($hex + '-' + [int]$Config + '.png'))
}

function Get-PantheonLookCrop {
    # The middle of a window's picture, as a new bitmap. $null for a picture that is (almost) all black: the game in
    # exclusive fullscreen gives that.
    param([System.Drawing.Bitmap]$Bitmap)
    $w = $Bitmap.Width; $h = $Bitmap.Height
    $dark = 0; $n = 0
    for ($y = 0; $y -lt $h; $y += [Math]::Max(1, [int]($h / 24))) {
        for ($x = 0; $x -lt $w; $x += [Math]::Max(1, [int]($w / 32))) {
            $c = $Bitmap.GetPixel($x, $y); $n++
            if (($c.R + $c.G + $c.B) -lt 24) { $dark++ }
        }
    }
    if ($n -and $dark / $n -gt 0.98) { return $null }
    $cw = [Math]::Min($w, [int](2 * $script:LookCrop.half * $h))
    $rect = New-Object System.Drawing.Rectangle ([int](($w - $cw) / 2)), ([int]($h * $script:LookCrop.y0)), $cw, ([int]($h * ($script:LookCrop.y1 - $script:LookCrop.y0)))
    return $Bitmap.Clone($rect, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
}

function Save-PantheonLookPicture {
    # Keeps a picture for an account's item and config: cropped, with its background cut out when -Cut and the
    # cut-out can, else as it is (the plain picture is never lost). Returns { ok; mode ('cutout' or 'plain'); reason }.
    param($Settings, [string]$Key, [string]$Item, $Config, [System.Drawing.Bitmap]$Bitmap, [bool]$Cut = $true,
        [long]$NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    $out = [ordered]@{ ok = $false; mode = ''; reason = '' }
    $path = Get-PantheonLookPicturePath -Settings $Settings -Key $Key -Item $Item -Config $Config -Make
    if (-not $path) { $out.reason = 'That isn''t an item and config of yours.'; return [pscustomobject]$out }
    $crop = Get-PantheonLookCrop -Bitmap $Bitmap
    if (-not $crop) { $out.reason = 'The picture came out black: the game is probably in exclusive fullscreen. Switch Display Mode to Borderless Fullscreen in the game''s options to take pictures.'; return [pscustomobject]$out }
    $keep = $crop; $cutPic = $null
    try {
        $out.mode = 'plain'
        if ($Cut) {
            $loadWatch = [System.Diagnostics.Stopwatch]::StartNew()
            $isLoaded = Import-PantheonCutout
            $loadMs = [int]$loadWatch.ElapsedMilliseconds
            if ($isLoaded) {
                $script:CutLastUse = $NowMs
                $r = [Pantheon.Cutout]::Run($crop)
                # (2026-12-19) Where the cut-out's time went (ms): loading it (the first picture), waiting, opening the model, running it.
                $out.cutMs = [ordered]@{ load = $loadMs; wait = [int]$r.WaitMs; open = [int]$r.OpenMs; run = [int]$r.RunMs; all = [int]$r.Ms }
                if ($r.Ok) { $cutPic = $r.Picture; $keep = $cutPic; $out.mode = 'cutout' } else { $out.reason = 'The background stayed: ' + $r.Reason + '.' }
            } else { $out.reason = 'The background stayed: the cut-out isn''t available (' + $script:CutFailed + ').' }
        }
        # Written beside, then moved over the old one: a picture is never half-written. A PNG from a new bitmap holds
        # no metadata (no time, no place, no path).
        $tmp = $path + '.new'
        $keep.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
        if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
        Move-Item -LiteralPath $tmp -Destination $path
        Set-PantheonLookIndex -Path $path -Item $Item -Config $Config -NowMs $NowMs
        $out.ok = $true
    } catch { $out.ok = $false; $out.reason = 'The picture couldn''t be kept: ' + $_.Exception.Message }
    finally { $crop.Dispose(); if ($cutPic) { $cutPic.Dispose() } }
    return [pscustomobject]$out
}

function Get-PantheonLookPicture {
    # { exists; png (base64); at } for the page.
    param($Settings, [string]$Key, [string]$Item, $Config)
    $path = Get-PantheonLookPicturePath -Settings $Settings -Key $Key -Item $Item -Config $Config
    if (-not $path -or -not (Test-Path -LiteralPath $path -PathType Leaf)) { return [pscustomobject]@{ exists = $false; png = ''; at = [long]0 } }
    $f = Get-Item -LiteralPath $path
    return [pscustomobject]@{ exists = $true; png = [Convert]::ToBase64String([System.IO.File]::ReadAllBytes($path)); at = [DateTimeOffset]::new($f.LastWriteTimeUtc).ToUnixTimeMilliseconds() }
}

function Remove-PantheonLookPicture {
    param($Settings, [string]$Key, [string]$Item, $Config)
    $path = Get-PantheonLookPicturePath -Settings $Settings -Key $Key -Item $Item -Config $Config
    if (-not $path) { return $false }
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force; Set-PantheonLookIndex -Path $path -Remove; return $true }
    return $false
}

# The folder's index.json: which item and config each picture is of (the file names are hashes), for sharing.
function Get-PantheonLookIndex {
    param([string]$Dir)
    $file = Join-Path $Dir 'index.json'
    $out = @{}
    if (-not (Test-Path -LiteralPath $file)) { return $out }
    try {
        $j = [System.IO.File]::ReadAllText($file) | ConvertFrom-Json
        foreach ($p in $j.PSObject.Properties) {
            if ($p.Name -match '^[0-9a-f]{20}-([0-9]|1[0-5])\.png$' -and [string]$p.Value.item -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') {
                $out[$p.Name] = [ordered]@{ item = [string]$p.Value.item; config = [int]$p.Value.config; at = [long]$p.Value.at }
            }
        }
    } catch { Write-Host "Look pictures: index.json unreadable, read as empty: $($_.Exception.Message)" }
    return $out
}

function Set-PantheonLookIndex {
    param([string]$Path, [string]$Item, $Config, [long]$NowMs, [switch]$Remove)
    $dir = Split-Path $Path; $name = Split-Path $Path -Leaf
    $idx = Get-PantheonLookIndex -Dir $dir
    if ($Remove) { [void]$idx.Remove($name) } else { $idx[$name] = [ordered]@{ item = $Item; config = [int]$Config; at = $NowMs } }
    $tmp = Join-Path $dir 'index.json.new'
    [System.IO.File]::WriteAllText($tmp, ($idx | ConvertTo-Json -Depth 3 -Compress), (New-Object System.Text.UTF8Encoding($false)))
    $dest = Join-Path $dir 'index.json'
    if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Force }
    Move-Item -LiteralPath $tmp -Destination $dest
}

# A PNG with only the chunks that draw it (IHDR, PLTE, tRNS, IDAT, IEND): no text, time, EXIF or anything else.
$script:PngKeep = @('IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND')
function Get-PantheonPngChunks {
    # The chunk types of a PNG, in order; $null when it isn't one.
    param([byte[]]$Bytes)
    $sig = [byte[]](137, 80, 78, 71, 13, 10, 26, 10)
    if ($Bytes.Length -lt 8) { return $null }
    for ($i = 0; $i -lt 8; $i++) { if ($Bytes[$i] -ne $sig[$i]) { return $null } }
    $list = New-Object System.Collections.Generic.List[string]
    $at = 8
    while ($at + 12 -le $Bytes.Length) {
        $len = ([int]$Bytes[$at] -shl 24) -bor ([int]$Bytes[$at + 1] -shl 16) -bor ([int]$Bytes[$at + 2] -shl 8) -bor [int]$Bytes[$at + 3]
        if ($len -lt 0 -or $at + 12 + $len -gt $Bytes.Length) { return $null }
        $list.Add([System.Text.Encoding]::ASCII.GetString($Bytes, $at + 4, 4))
        $at += 12 + $len
    }
    if ($at -ne $Bytes.Length) { return $null }
    return ,$list.ToArray()
}
function Get-PantheonPngStripped {
    param([byte[]]$Bytes)
    $ms = New-Object System.IO.MemoryStream
    $ms.Write($Bytes, 0, 8)
    $at = 8
    while ($at + 12 -le $Bytes.Length) {
        $len = ([int]$Bytes[$at] -shl 24) -bor ([int]$Bytes[$at + 1] -shl 16) -bor ([int]$Bytes[$at + 2] -shl 8) -bor [int]$Bytes[$at + 3]
        $type = [System.Text.Encoding]::ASCII.GetString($Bytes, $at + 4, 4)
        if ($script:PngKeep -contains $type) { $ms.Write($Bytes, $at, 12 + $len) }
        $at += 12 + $len
    }
    return ,$ms.ToArray()
}

function Get-PantheonLookShareList {
    # (Looks, step 5) The account's pictures as a Friends share carries them: the newest -Max, each drawn again into a
    # new bitmap, made smaller until its PNG is at most -MaxBytes, and stripped to the chunks that draw it.
    # [{ item; config; png (base64) }]. A sealed share part holds about 448 KB: 4 x 100 KB fits.
    param($Settings, [string]$Key, [int]$Max = 4, [int]$MaxBytes = 102400)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return @() }
    $dir = Join-Path (Join-Path (Join-Path $Settings.DataRoot 'accounts') $Key) 'looks'
    if (-not (Test-Path -LiteralPath $dir)) { return @() }
    $idx = Get-PantheonLookIndex -Dir $dir
    $out = New-Object System.Collections.ArrayList
    foreach ($name in @($idx.Keys | Sort-Object { $idx[$_].at } -Descending)) {
        if ($out.Count -ge $Max) { break }
        $file = Join-Path $dir $name
        if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { continue }
        $src = $null
        try {
            $src = New-Object System.Drawing.Bitmap $file
            $scale = 1.0; $png = $null
            for ($try = 0; $try -lt 8; $try++) {
                $w = [Math]::Max(16, [int]($src.Width * $scale)); $h = [Math]::Max(16, [int]($src.Height * $scale))
                $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
                try {
                    $g = [System.Drawing.Graphics]::FromImage($bmp)
                    try { $g.InterpolationMode = 'HighQualityBicubic'; $g.DrawImage($src, 0, 0, $w, $h) } finally { $g.Dispose() }
                    $ms = New-Object System.IO.MemoryStream
                    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                    $bytes = Get-PantheonPngStripped -Bytes $ms.ToArray()
                } finally { $bmp.Dispose() }
                if ($bytes.Length -le $MaxBytes) { $png = $bytes; break }
                $scale = $scale * [Math]::Sqrt($MaxBytes / $bytes.Length) * 0.9
            }
            if ($png) { [void]$out.Add([ordered]@{ item = $idx[$name].item; config = $idx[$name].config; png = [Convert]::ToBase64String($png) }) }
        } catch { Write-Host "Look pictures: $name left out of the share: $($_.Exception.Message)" }
        finally { if ($src) { $src.Dispose() } }
    }
    return $out.ToArray()   # (callers take it with @(): one picture is a list too)
}

Export-ModuleMember -Function Import-PantheonCutout, Get-PantheonCutoutState, Invoke-PantheonCutout, Close-PantheonCutoutIfIdle,
    Get-PantheonLookPicturePath, Get-PantheonLookCrop, Save-PantheonLookPicture, Get-PantheonLookPicture, Remove-PantheonLookPicture,
    Get-PantheonLookShareList, Get-PantheonPngChunks, Get-PantheonPngStripped
