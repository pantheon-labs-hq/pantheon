# How right the objective panel's numbers are read: pictures with their true values go through the live look's own path
# (Read-PantheonLivePanelLook in helper\Pantheon.Helper.psm1), one look each, and what comes out is counted. Reads the pictures,
# writes nothing, touches no game. Windows PowerShell 5.1.
#   tools\Measure-PantheonPanel.ps1 -Truth <jsonl> -Pictures <folder>[, <folder>] [-Rows 1080, 720] [-Known] [-Vision <PantheonVision.cs>] [-List]
# Truth: one line a number, { picture, mission, mode, field, true, of }; true is null where the panel has no such number.
# Pictures 460 wide are cut-outs of the reader's reference picture (1080 rows) from x 0, y 60 and are put back there first. Rows: the screen heights to
# measure at; a picture of another height is made smaller or larger, which tests places and limits but not how the game itself
# draws its letters at that size. Wide: how wide the window of the cut-outs was at 1080 rows (2560: 21:9; 1920: 16:9), which says
# where the panel stood in it. Known: the value of the mission's picture before is known, as in play. List: every number that
# was wrong, missed or found where none is.
param(
    [Parameter(Mandatory = $true)][string]$Truth,
    [Parameter(Mandatory = $true)][string[]]$Pictures,
    [int[]]$Rows = @(1080),
    [switch]$Known,
    [string]$Vision,
    [switch]$List,
    [int]$Wide = 2560,
    [string[]]$References = @('System.Drawing', 'System.Core')
)
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$helperRoot = Join-Path (Split-Path -Parent $PSScriptRoot) 'helper'
if (-not ('System.Drawing.Bitmap' -as [type])) { Add-Type -AssemblyName System.Drawing }
$code = [System.IO.File]::ReadAllText($(if ($Vision) { $Vision } else { Join-Path $helperRoot 'PantheonVision.cs' }))
if (-not ('Pantheon.Vision' -as [type])) { Add-Type -TypeDefinition $code -Language CSharp -ReferencedAssemblies $References }
$helper = Import-Module (Join-Path $helperRoot 'Pantheon.Helper.psm1') -PassThru -Force -DisableNameChecking

function Open-ScreenPicture([string]$Path, [int]$High) {
    # The picture as a whole screen of the height asked for. The file is read to memory first, so that it is never held or changed.
    $stream = New-Object System.IO.MemoryStream (, [System.IO.File]::ReadAllBytes($Path)); $first = [System.Drawing.Bitmap]::FromStream($stream)
    $cut = $first.Width -le 500
    $across = $(if ($cut) { $Wide } else { $first.Width }); $tall = $(if ($cut) { 1080 } else { $first.Height }); $by = $High / [double]$tall
    $out = New-Object System.Drawing.Bitmap ([int]($across * $by)), $High, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($out); $g.Clear([System.Drawing.Color]::Black)
    if ($by -ne 1) { $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic; $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality }
    $place = New-Object System.Drawing.RectangleF 0, ([single]($(if ($cut) { 60 } else { 0 }) * $by)), ([single]($first.Width * $by)), ([single]($first.Height * $by))
    $g.DrawImage($first, $place, (New-Object System.Drawing.RectangleF 0, 0, $first.Width, $first.Height), [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose(); $first.Dispose(); $stream.Dispose()
    return $out
}
function Get-Part($Line, [string]$Name) { if ($Line.PSObject.Properties[$Name]) { return $Line.$Name }; return $null }

$lines = @([System.IO.File]::ReadAllLines($Truth) | Where-Object { $_.Trim() } | ForEach-Object { ConvertFrom-Json $_ })
$byPicture = @($lines | Group-Object picture | Sort-Object Name)
$paths = @{}
foreach ($p in $byPicture) { foreach ($folder in $Pictures) { $path = Join-Path $folder $p.Name; if (Test-Path -LiteralPath $path) { $paths[$p.Name] = $path; break } } }
"pictures $($byPicture.Count), not found $($byPicture.Count - $paths.Count)"
foreach ($high in $Rows) {
    $count = @{}; $before = @{}; $clock = [System.Diagnostics.Stopwatch]::StartNew()
    foreach ($p in $byPicture) {
        if (-not $paths.ContainsKey($p.Name)) { continue }
        $mission = [string](Get-Part $p.Group[0] 'mission'); $mode = [string]$p.Group[0].mode
        $o = @{ mode = $mode; panel = @{}; panelOf = @{} }
        if ($Known -and $before.ContainsKey("$mission $mode")) { foreach ($k in $before["$mission $mode"].Keys) { $o.panel[$k] = @{ value = $before["$mission $mode"][$k] } } }
        $of = @($p.Group | ForEach-Object { Get-Part $_ 'of' } | Where-Object { $_ })
        if ($mode -eq 'extermination' -and $of.Count) { $o['exTarget'] = [int]$of[0]; $o['exLog'] = [int]$of[0] }
        $picture = Open-ScreenPicture $paths[$p.Name] $high
        try { $said = & $helper { param($b, $a) $t = @(Read-PantheonLivePanelLook -Bitmap $b -Activity $a -Hud ([Pantheon.HudPlace]::Of($b.Width, $b.Height))); ConvertTo-PantheonPanelValues -Mode $a.objective.mode -Tokens $t } $picture @{ objective = $o } } finally { $picture.Dispose() }
        foreach ($line in $p.Group) {
            $true0 = $line.true; $seen = $(if ($said -and $said.Contains([string]$line.field)) { $said[[string]$line.field].value } else { $null })
            $kind = $(if ($null -eq $true0) { $(if ($null -eq $seen) { 'none' } else { 'false' }) } elseif ($null -eq $seen) { 'missed' } elseif ([math]::Abs([double]$seen - [double]$true0) -lt 0.5) { 'right' } else { 'wrong' })
            $key = "$mode $($line.field)"
            foreach ($k in $key, 'all') { if (-not $count.ContainsKey($k)) { $count[$k] = @{ right = 0; wrong = 0; missed = 0; none = 0; false = 0 } }; $count[$k][$kind]++ }
            if ($List -and $kind -in 'wrong', 'missed', 'false') { "  $high $kind $key $($p.Name): is $(if ($null -eq $true0) { 'none' } else { $true0 }), read $(if ($null -eq $seen) { 'nothing' } else { $seen })" }
            if ($null -ne $true0) { if (-not $before.ContainsKey("$mission $mode")) { $before["$mission $mode"] = @{} }; $before["$mission $mode"][[string]$line.field] = [double]$true0 }
        }
    }
    "$high rows, $([int]($clock.ElapsedMilliseconds / [math]::Max(1, $paths.Count))) ms a picture (right / wrong / missed; found where none is, of how many)"
    foreach ($k in @($count.Keys | Sort-Object)) { $c = $count[$k]; "  ${k}: $($c.right) / $($c.wrong) / $($c.missed); $($c.false) of $($c.false + $c.none)" }
}
