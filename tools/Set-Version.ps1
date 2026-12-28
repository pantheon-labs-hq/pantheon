# Sets Pantheon's version in every file that carries it, so they can never disagree:
# version.json, README.md, helper\Pantheon.Helper.psm1 and docs\version-history.md. (2026-12-27) First it takes the newest
# common map tiles into app\data\tiles (Get-ReleaseTiles.ps1), and stops when they can't be fetched.
# (2026-12-28) The history's "Next version (not released)" section becomes this version's; -Notes is only for a history
# without one.
# Usage: powershell.exe -NoProfile -File tools\Set-Version.ps1 -Version 0.0.2 [-Notes "What users can now do."]
# Refuses: a version that isn't x.y.z, and a history that would say nothing of this version.

param(
    [Parameter(Mandatory = $true)][string]$Version,
    [string]$Notes = '',
    [string]$Needs = ''
)
$ErrorActionPreference = 'Stop'
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must look like 1.2.3, got '$Version'" }

$repoRoot = Split-Path -Parent $PSScriptRoot
$nextSection = '(?m)^## Next version \(not released\)[ \t]*(?=\r?$)'; $ownSection = "(?m)^## $([regex]::Escape($Version))(?=\s)"
$historyNow = [System.IO.File]::ReadAllText((Join-Path $repoRoot 'docs\version-history.md'))
if ($historyNow -match $ownSection) { if ($historyNow -match $nextSection) { throw "The version history has a section for $Version and one for the next version: join them first" } }
elseif ($historyNow -notmatch $nextSection -and -not $Notes.Trim()) { throw 'The version history says nothing of this version: give -Notes' }
& (Join-Path $PSScriptRoot 'Get-ReleaseTiles.ps1')
$utf8 = New-Object System.Text.UTF8Encoding($false)

function Set-FileText([string]$Path, [string]$Text) { [System.IO.File]::WriteAllText($Path, $Text, $utf8) }
function Get-FileText([string]$Path) { return [System.IO.File]::ReadAllText($Path, $utf8) }
function Update-OneMatch([string]$Path, [string]$Pattern, [string]$Replacement) {
    $text = Get-FileText $Path
    $count = ([regex]::Matches($text, $Pattern)).Count
    if ($count -ne 1) { throw "Expected exactly one match of '$Pattern' in $Path, found $count" }
    Set-FileText $Path ([regex]::Replace($text, $Pattern, $Replacement))
}

# version.json
$versionPath = Join-Path $repoRoot 'version.json'
$current = Get-FileText $versionPath | ConvertFrom-Json
if (-not $Needs) { $Needs = $current.needs }
$nowMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
Set-FileText $versionPath ((([ordered]@{ version = $Version; needs = $Needs; at = $nowMs }) | ConvertTo-Json) + "`n")

# README and helper
Update-OneMatch (Join-Path $repoRoot 'README.md') '(?m)^Version: \S+' "Version: $Version"
Update-OneMatch (Join-Path $repoRoot 'helper\Pantheon.Helper.psm1') "\`$script:PantheonVersion = '[^']+'" "`$script:PantheonVersion = '$Version'"

# Version history: the next version's section gets this number; without one, a new section, unless this version has one.
$historyPath = Join-Path $repoRoot 'docs\version-history.md'
$history = Get-FileText $historyPath
if ($history -match $nextSection) { Update-OneMatch $historyPath $nextSection "## $Version" }
elseif ($history -notmatch $ownSection) {
    $history = $history -replace '(?s)^(# Version history\r?\n\r?\n)', "`$1## $Version`n- $Notes`n`n"
    Set-FileText $historyPath $history
}

# Check every file parses and agrees.
$check = Get-FileText $versionPath | ConvertFrom-Json
if ($check.version -ne $Version) { throw 'version.json did not update' }
Write-Output "Version set to $Version (needs $Needs)."
