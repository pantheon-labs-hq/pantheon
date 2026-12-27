# Measure-PantheonData.ps1: how much Pantheon keeps on this PC, by kind, against its limits. Windows PowerShell 5.1.
#
# What it is for (2026-12-25): Pantheon is to leave no waste behind. Without parameters it lists the kinds of
# helper\data-kinds.json with their sizes, and what is on no list. -Leftovers lists what development left: Git worktrees
# of this folder and pantheon-* in the temporary folder. -Docs writes the table in docs\reference\what-pantheon-keeps.md.
# Ends with 1 when a kind is over its limit, a file is on no list, or leftovers are over -LeftoverMB.
# What it refuses: it reads names and sizes, never a file's content, deletes nothing and sends nothing.
param([string]$DataRoot = '', [string]$ConfigRoot = '', [switch]$Leftovers, [int]$LeftoverMB = 500, [switch]$Docs)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Import-Module (Join-Path $repo 'helper\Pantheon.Storage.psm1') -Force -DisableNameChecking
$mb = { param($n) '{0,9:N1} MB' -f ($n / 1MB) }

if ($Docs) {
    $page = Join-Path $repo 'docs\reference\what-pantheon-keeps.md'
    $text = [IO.File]::ReadAllText($page).Replace("`r`n", "`n")
    $text = $text.Substring(0, $text.IndexOf('## %LOCALAPPDATA%')) + (ConvertTo-PantheonDataTable) + "`n"
    [IO.File]::WriteAllText($page, $text.Replace("`n", "`r`n"), (New-Object System.Text.UTF8Encoding($false)))
    Write-Output "Written: $page"; exit 0
}

if ($Leftovers) {
    $sum = [long]0
    $size = { param($path) $n = [long]0; foreach ($x in (Get-PantheonPlainFiles -Root $path)) { try { $n += $x.file.Length } catch { } }; $n }
    $ErrorActionPreference = 'Continue'   # (git writes notes to its error stream)
    $trees = @(& git -C $repo worktree list --porcelain 2>$null | Where-Object { $_ -like 'worktree *' } | ForEach-Object { $_.Substring(9) } | Select-Object -Skip 1)
    $ErrorActionPreference = 'Stop'
    foreach ($t in $trees) { $n = & $size $t; $sum += $n; Write-Output ('{0}  worktree {1}' -f (& $mb $n), $t) }
    foreach ($d in @(Get-ChildItem -LiteralPath ([IO.Path]::GetTempPath()) -Filter 'pantheon-*' -Force -ErrorAction SilentlyContinue)) {
        if (($trees | ForEach-Object { $_.Replace('/', '\') }) -contains $d.FullName) { continue }
        $n = $(if ($d.PSIsContainer) { & $size $d.FullName } else { $d.Length }); $sum += $n
        Write-Output ('{0}  {1}' -f (& $mb $n), $d.Name)
    }
    Write-Output ('{0}  in all (limit {1} MB)' -f (& $mb $sum), $LeftoverMB)
    exit $(if ($sum -gt $LeftoverMB * 1MB) { 1 } else { 0 })
}

if (-not $DataRoot) { $DataRoot = $(if ($env:PANTHEON_HOME) { $env:PANTHEON_HOME } else { Join-Path $env:LOCALAPPDATA 'Pantheon' }) }
if (-not $ConfigRoot) { $ConfigRoot = $(if ($env:PANTHEON_CONFIG) { $env:PANTHEON_CONFIG } else { Join-Path $env:APPDATA 'Pantheon' }) }
$m = Measure-PantheonData -Settings ([pscustomobject]@{ DataRoot = $DataRoot; ConfigRoot = $ConfigRoot })
foreach ($r in $m.rows) { Write-Output ('{0}  {1,6} files  {2,-8} {3}:{4}{5}' -f (& $mb $r.bytes), $r.files, $r.kind, $r.root, $r.path, $(if ($r.over) { "  OVER its $($r.maxMB) MB" } else { '' })) }
Write-Output ('{0}  in all' -f (& $mb $m.bytes))
foreach ($g in ($m.rows | Group-Object kind)) { $n = [long]0; foreach ($r in $g.Group) { $n += $r.bytes }; Write-Output ('{0}  {1}' -f (& $mb $n), $g.Name) }
if ($m.unlisted.Count) { Write-Output ('On no list: ' + ($m.unlisted -join ', ')) }
exit $(if ($m.unlisted.Count -or @($m.rows | Where-Object { $_.over }).Count) { 1 } else { 0 })
