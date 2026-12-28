# Pantheon picture cut-out (cosmetic looks, step 5; Windows PowerShell 5.1).
#
# What it does: takes the background out of a picture of a Warframe (or any picture), on this PC, with BiRefNet's
# light model run by ONNX Runtime (helper\PantheonCutout.cs; the files and their licences: helper\onnx\LICENSES.txt).
# What it sends: nothing. The runtime has no network code, and its diagnostic events are switched off in this process
# before it starts (PantheonCutout.cs says how; a suite check proves it, and that no TCP connection is opened).
# What it keeps: only the picture the caller asks it to write. A picture it can't cut out is never lost: the caller
# keeps the plain picture.
# Cost (2026-12-25, measured on Linux, and on a quiet Windows PC with an i7-12700K: 12 s the first, 10 s the next, 1.2 GB at the peak): about 12 s of two threads in the background and
# about 2 GB of memory while it runs, about 0.4 GB while the model stays open; Close-PantheonCutoutIfIdle frees the
# model 20 seconds after the last picture. It isn't started when the PC has less than 2.5 GB free.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step
Add-Type -AssemblyName System.Drawing

$script:CutFailed = $null
$script:CutLastUse = [long]0
$script:CutIdleMs = [long]20000

function Get-PantheonCutoutFolder { return (Join-Path $PSScriptRoot 'onnx') }

function Import-PantheonCutout {
    # Compiles the cut-out and starts its runtime, once. $false (with the reason in Get-PantheonCutoutState) when it
    # can't, and it isn't tried again in this run.
    if (('Pantheon.Cutout' -as [type]) -and [Pantheon.Cutout]::Loaded) { return $true }
    if ($null -ne $script:CutFailed) { return $false }
    $dir = Get-PantheonCutoutFolder
    $dll = Join-Path $dir 'onnxruntime.dll'
    $model = Join-Path $dir 'birefnet-lite.onnx'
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
    # Frees the model 20 seconds after the last picture (the runtime stays loaded: about 30 MB). $true when it did. Never
    # while a cut-out runs: freeing waits for it, and this is called on the helper's own thread. Also lets go a picture
    # that was taken and then neither kept nor thrown away.
    param([long]$NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    if ($script:LookShot -and $NowMs - $script:LookShot.at -gt $script:LookShotMs) { Clear-PantheonLookShot }
    if (-not (('Pantheon.Cutout' -as [type]) -and [Pantheon.Cutout]::SessionOpen) -or [Pantheon.Cutout]::Busy) { return $false }
    if ($NowMs - [Math]::Max($script:CutLastUse, [Pantheon.Cutout]::LastEndMs) -lt $script:CutIdleMs) { return $false }
    [Pantheon.Cutout]::CloseSession()
    return $true
}

# ---- The Look panel's pictures (one per account, item and config) ----
# Kept in <data>\accounts\<key>\looks\<first 20 hex of the item path's SHA-256>-<config>.png, on this PC only. A picture
# holds whatever the game window showed, cropped to its middle (where the Arsenal shows the item); it leaves the PC only
# in a Friends share with its own tick, off by default.
# The crop: centred, its half width as a share of the window's HEIGHT (the game's menus are sized by the height), and the
# window's whole height.
#   half   for a picture that keeps its background: 0.38 clears the menus on a 16:9 window (2026-12-20, real pictures).
#   menu   what the menus take at each side, so a wider window gives a wider picture (2026-12-25, real pictures of a
#          wide window: the left menu with its Swap/Upgrade/Appearance part ends 0.63 of the height from the edge).
#   cut    for the cut-out: wide enough for a bow or a second frame beside the first. It may take in menus; the model
#          left them out on all six real pictures it was tried on.
$script:LookCrop = @{ half = 0.38; menu = 0.64; cut = 0.56 }
# A picture just taken, held in memory until the player keeps it, throws it away or takes another; let go after 10 minutes.
$script:LookShot = $null
$script:LookShotMs = [long]600000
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
    # -Cut: the wider one for the cut-out.
    param([System.Drawing.Bitmap]$Bitmap, [switch]$Cut)
    $w = $Bitmap.Width; $h = $Bitmap.Height
    $dark = 0; $n = 0
    for ($y = 0; $y -lt $h; $y += [Math]::Max(1, [int]($h / 24))) {
        for ($x = 0; $x -lt $w; $x += [Math]::Max(1, [int]($w / 32))) {
            $c = $Bitmap.GetPixel($x, $y); $n++
            if (($c.R + $c.G + $c.B) -lt 24) { $dark++ }
        }
    }
    if ($n -and $dark / $n -gt 0.98) { return $null }
    $half = $(if ($Cut) { [Math]::Max($script:LookCrop.cut * $h, $w / 2 - $script:LookCrop.menu * $h) } else { [Math]::Max($script:LookCrop.half * $h, $w / 2 - $script:LookCrop.menu * $h) })
    $cw = [Math]::Max(1, [Math]::Min($w, [int](2 * $half)))
    $rect = New-Object System.Drawing.Rectangle ([int][Math]::Floor(($w - $cw) / 2)), 0, $cw, $h
    return $Bitmap.Clone($rect, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
}

function ConvertTo-PantheonPictureText {
    # A bitmap as base64: a PNG, or a JPEG (-Jpeg: smaller and quicker, for a preview with no transparency).
    param([System.Drawing.Bitmap]$Bitmap, [switch]$Jpeg)
    $ms = New-Object System.IO.MemoryStream
    try {
        $Bitmap.Save($ms, $(if ($Jpeg) { [System.Drawing.Imaging.ImageFormat]::Jpeg } else { [System.Drawing.Imaging.ImageFormat]::Png }))
        return [Convert]::ToBase64String($ms.ToArray())
    } finally { $ms.Dispose() }
}

# (2026-12-25) Take, look, then keep: a picture just taken replaced the kept one at once, so one bad shot lost a good
# picture, and a bad cut-out lost the background with it. Now it is shown first, both ways, and only Keep writes a file.
function New-PantheonLookShot {
    # Holds a picture of the game window for an account's item and config and starts its cut-out when -Cut. Returns
    # { ok; id; jpg (the picture with its background, base64); cutting; reason }. The one held before is let go.
    param($Settings, [string]$Key, [string]$Item, $Config, [System.Drawing.Bitmap]$Bitmap, [bool]$Cut = $true,
        [long]$NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    $out = [ordered]@{ ok = $false; id = ''; jpg = ''; cutting = $false; reason = '' }
    if (-not (Get-PantheonLookPicturePath -Settings $Settings -Key $Key -Item $Item -Config $Config)) { $out.reason = 'That isn''t an item and config of yours.'; return [pscustomobject]$out }
    $plain = Get-PantheonLookCrop -Bitmap $Bitmap
    if (-not $plain) { $out.reason = 'The picture came out black: the game is probably in exclusive fullscreen. Switch Display Mode to Borderless Fullscreen in the game''s options to take pictures.'; return [pscustomobject]$out }
    Clear-PantheonLookShot
    $shot = @{ id = [guid]::NewGuid().ToString('N'); at = $NowMs; key = $Key; item = $Item; config = $Config; plain = $plain; job = $null; reason = ''; loadMs = 0 }
    if ($Cut) {
        $loadWatch = [System.Diagnostics.Stopwatch]::StartNew()
        if (Import-PantheonCutout) {
            $script:CutLastUse = $NowMs
            $wide = Get-PantheonLookCrop -Bitmap $Bitmap -Cut
            try { $shot.job = [Pantheon.Cutout]::Start($wide) } finally { $wide.Dispose() }
        } else { $shot.reason = 'the cut-out isn''t available (' + $script:CutFailed + ')' }
        $shot.loadMs = [int]$loadWatch.ElapsedMilliseconds
    }
    $script:LookShot = $shot
    $out.ok = $true; $out.id = $shot.id; $out.jpg = ConvertTo-PantheonPictureText -Bitmap $plain -Jpeg
    $out.cutting = $null -ne $shot.job; $out.reason = $shot.reason
    return [pscustomobject]$out
}

function Get-PantheonLookShot {
    # How the held picture's cut-out is: { state ('cutting', 'cutout', 'plain': no cut-out, 'none': no such picture); png; reason; cutMs }.
    param([string]$Id)
    $out = [ordered]@{ state = 'none'; png = ''; reason = '' }
    $shot = $script:LookShot
    if (-not $shot -or $shot.id -ne $Id) { return [pscustomobject]$out }
    if (-not $shot.job) { $out.state = 'plain'; $out.reason = $shot.reason; return [pscustomobject]$out }
    if (-not $shot.job.Done) { $out.state = 'cutting'; return [pscustomobject]$out }
    $r = $shot.job.Result
    # Where its time went (ms): loading the runtime (the first picture), waiting, opening the model, running it.
    $out.cutMs = [ordered]@{ load = $shot.loadMs; wait = [int]$r.WaitMs; open = [int]$r.OpenMs; run = [int]$r.RunMs; all = [int]$r.Ms }
    if ($r.Ok -and $r.Picture) { $out.state = 'cutout'; $out.png = ConvertTo-PantheonPictureText -Bitmap $r.Picture } else { $out.state = 'plain'; $out.reason = $r.Reason }
    return [pscustomobject]$out
}

function Clear-PantheonLookShot {
    # Lets the held picture go; nothing of it was written anywhere. -Id: only when it is that one.
    param([string]$Id = '')
    $shot = $script:LookShot
    if (-not $shot -or ($Id -and $shot.id -ne $Id)) { return }
    $script:LookShot = $null
    $shot.plain.Dispose()
    if ($shot.job) { $shot.job.Drop() }
}

function Save-PantheonLookShot {
    # Keeps the held picture as its item and config's one, with its background ('plain') or without ('cutout'), and
    # lets it go. Returns { ok; mode; reason }; when it isn't ok, the kept picture and the held one stay as they were.
    param($Settings, [string]$Id, [string]$Mode, [long]$NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    $out = [ordered]@{ ok = $false; mode = $Mode; reason = '' }
    $shot = $script:LookShot
    if (-not $shot -or $shot.id -ne $Id) { $out.reason = 'That picture is gone. Take it again.'; return [pscustomobject]$out }
    $bitmap = $null
    if ($Mode -eq 'plain') { $bitmap = $shot.plain }
    elseif ($Mode -eq 'cutout' -and $shot.job -and $shot.job.Done -and $shot.job.Result.Ok) { $bitmap = $shot.job.Result.Picture }
    if (-not $bitmap) { $out.reason = 'The picture has no cut-out to keep.'; return [pscustomobject]$out }
    try {
        Save-PantheonLookPicture -Settings $Settings -Key $shot.key -Item $shot.item -Config $shot.config -Bitmap $bitmap -NowMs $NowMs
        $out.ok = $true
    } catch { $out.reason = 'The picture couldn''t be kept: ' + ($_.Exception.Message -replace '^PantheonFileHeld: ', ''); return [pscustomobject]$out }
    Clear-PantheonLookShot
    return [pscustomobject]$out
}

function Save-PantheonLookPicture {
    # Writes a finished picture for an account's item and config. Throws when it can't; the old picture then stays.
    param($Settings, [string]$Key, [string]$Item, $Config, [System.Drawing.Bitmap]$Bitmap, [long]$NowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
    $path = Get-PantheonLookPicturePath -Settings $Settings -Key $Key -Item $Item -Config $Config -Make
    if (-not $path) { throw 'that isn''t an item and config of yours' }
    # Written beside, then moved over the old one: a picture is never half-written. A PNG from a new bitmap holds
    # no metadata (no time, no place, no path).
    $tmp = $path + '.new'
    $Bitmap.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
    # The list of pictures first: when it can't be written, the picture before stays, and so does what the list says of it.
    try { Set-PantheonLookIndex -Path $path -Item $Item -Config $Config -NowMs $NowMs; Move-PantheonFileOver -From $tmp -To $path }
    catch { try { [System.IO.File]::Delete($tmp) } catch { }; throw }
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
    if (Test-Path -LiteralPath $path) { Set-PantheonLookIndex -Path $path -Remove; Remove-Item -LiteralPath $path -Force; return $true }
    return $false
}

# The folder's index.json: which item and config each picture is of (the file names are hashes), for sharing.
function Get-PantheonLookIndex {
    param([string]$Dir)
    $file = Join-Path $Dir 'index.json'
    $out = @{}
    $j = Read-PantheonOwnFile -Path $file
    if (-not $j) { return $out }
    try {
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
    Save-PantheonOwnFile -Path (Join-Path $dir 'index.json') -Json ($idx | ConvertTo-Json -Depth 3 -Compress)
}

# A PNG with only the chunks that draw it (IHDR, PLTE, tRNS, IDAT, IEND): no text, time, EXIF or anything else.
$script:PngKeep = @('IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND')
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
    Get-PantheonLookPicturePath, Get-PantheonLookCrop, New-PantheonLookShot, Get-PantheonLookShot, Save-PantheonLookShot, Clear-PantheonLookShot, Get-PantheonLookPicture, Remove-PantheonLookPicture,
    Get-PantheonLookShareList, Get-PantheonPngStripped
