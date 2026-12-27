# Pantheon: opens a friend link (pantheon://friend/1/...) clicked in another app, when the player turned on "Open
# friend links in Pantheon" (Mitra, You; social step 1). Asked by the owner on 2026-12-18: "Step 1, opt-in switch".
#
# Windows runs this script in a normal, visible window (powershell.exe -NoProfile -File ... "%1"; never cmd.exe, whose
# reading of & and ^ in a link is a known way in). What it does: checks the link against one strict pattern, writes it
# to <Pantheon data>\social\incoming.link for the running Pantheon to pick up (the page shows the "Add a friend" check
# window; nothing is added until the player presses Add), and brings Pantheon to the front, or starts it.
# What it sends where: nothing over any network; one small file in Pantheon's own data folder. What it refuses: any
# text that is not exactly pantheon://friend/1/ and up to 3,000 base64url characters (no spaces, quotes, &, %, other
# schemes, or longer links).
param([string]$Link)

$ErrorActionPreference = 'Stop'
if ([string]$Link -cnotmatch '^pantheon://friend/1/[A-Za-z0-9_-]{1,3000}\z') {
    Write-Host 'Pantheon: this is not a friend link Pantheon opens. Nothing was done.'
    if (-not $env:PANTHEON_HOME) { Start-Sleep -Seconds 4 }
    exit 2
}
$dataRoot = $env:PANTHEON_HOME
if (-not $dataRoot) { $dataRoot = Join-Path $env:LOCALAPPDATA 'Pantheon' }
$folder = Join-Path $dataRoot 'social'
if (-not (Test-Path -LiteralPath $folder)) { [void](New-Item -ItemType Directory -Path $folder -Force) }
$target = Join-Path $folder 'incoming.link'
$part = $target + '.part'
[System.IO.File]::WriteAllText($part, $Link, (New-Object System.Text.UTF8Encoding($false)))
if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }   # a burst of links: only the newest is kept
Move-Item -LiteralPath $part -Destination $target

# The running Pantheon is asked to come to the front (the same signal a second start sends); if none runs, start it.
$port = 47811
if ($env:PANTHEON_PORT -match '^\d{2,5}$') { $port = [int]$env:PANTHEON_PORT }
try {
    $running = [System.Threading.EventWaitHandle]::OpenExisting("Local\Pantheon.Open.$port")
    [void]$running.Set(); $running.Close()
    Write-Host 'Pantheon: the friend link is open in Pantheon (Mitra). Check their code before you add them.'
} catch {
    if ($env:PANTHEON_LINK_NO_START -eq '1') { Write-Host 'Pantheon: not running; the link waits for it.'; exit 0 }
    Write-Host 'Pantheon: starting Pantheon; the friend link waits for it.'
    $launcher = Join-Path (Split-Path -Parent $PSScriptRoot) 'Start-Pantheon.cmd'
    Start-Process -FilePath $launcher -WindowStyle Minimized
}
exit 0
