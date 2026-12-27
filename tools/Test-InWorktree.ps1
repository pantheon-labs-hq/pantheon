# Runs the full suite on one commit in a git worktree of its own, and removes the worktree after it. Developer tool.
# Windows PowerShell 5.1.
#
# What it is for (2026-12-25): runs made by hand left 66 worktrees (7 GB) on one PC. This one puts its worktree in
# %TEMP%\pantheon-run-<commit>-<process id>, runs tools\Test-Pantheon.ps1 there and removes the worktree whatever came
# of the run: passed, failed or stopped with Ctrl+C.
# What it refuses to delete: a worktree with a change or a new file of its own in it that Git does not ignore (it says so
# and leaves it), and any worktree it did not make in this run. The run's printed lines go to the console, so send them
# to a file outside the worktree to keep them.
#   -Commit  the commit, branch or tag to test
#   -Keep    leaves the worktree, and says where it is
param([Parameter(Mandatory = $true)][string]$Commit, [switch]$Keep)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$sha = [string](& git -C $repo rev-parse --verify --quiet ($Commit + '^{commit}'))
if ($sha -notmatch '^[0-9a-f]{40}$') { throw "No such commit here: $Commit" }
$tree = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-run-' + $sha.Substring(0, 8) + '-' + $PID)
$made = $false; $code = 1
$ErrorActionPreference = 'Continue'   # Git's words on its error stream are not errors, also when the output goes to a file
try {
    & git -C $repo worktree add --quiet --detach $tree $sha
    if ($LASTEXITCODE -ne 0) { throw 'Git could not make the worktree.' }
    $made = $true
    $global:LASTEXITCODE = 0
    & (Join-Path $tree 'tools\Test-Pantheon.ps1')
    $code = $LASTEXITCODE
} finally {
    if ($made) {
        if ($Keep) { Write-Host "The worktree stays: $tree" }
        else {
            # The suite's record of a pass, for a release build from this folder: only when this folder is on that commit.
            $pass = Join-Path $tree 'tests\last-pass.json'
            if ((Test-Path -LiteralPath $pass) -and [string](& git -C $repo rev-parse HEAD) -eq $sha) { Copy-Item -LiteralPath $pass -Destination (Join-Path $repo 'tests\last-pass.json') -Force }
            & git -C $repo worktree remove $tree
            if ($LASTEXITCODE -ne 0) { Write-Host "The worktree was not removed, it holds changes: $tree" }
        }
    }
}
exit $code
