# Pantheon: what the wake task runs (plan 32; made by Settings > Warframe updates, "wake the PC").
# Windows starts this at the time an update is expected, waking the PC to do so, and (s58) again every 30 minutes
# until the window ends, so a wake that failed gets another chance and a Pantheon that is not running (it failed to
# start, or stopped) is started again. It does two things:
#   1. writes wake.json in Pantheon's data folder: when it ran, and whether the PC had just woken from sleep
#      (Windows' own record of its last wake, in the System event log, read only), so Pantheon can put the PC back to
#      sleep afterwards only if it was asleep;
#   2. starts Pantheon if it is not running.
# It sends nothing anywhere and needs no administrator rights.
param([Parameter(Mandatory = $true)][string]$DataRoot)
$ErrorActionPreference = 'SilentlyContinue'
$now = [DateTimeOffset]::UtcNow
$wasAsleep = $false
try {
    $e = Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Power-Troubleshooter'; Id = 1 } -MaxEvents 1 -ErrorAction Stop
    if ($e -and ((Get-Date) - $e.TimeCreated).TotalMinutes -le 5) { $wasAsleep = $true }
} catch { }
try {
    if (-not (Test-Path -LiteralPath $DataRoot)) { New-Item -ItemType Directory -Path $DataRoot -Force | Out-Null }
    $notePath = Join-Path $DataRoot 'wake.json'
    # (s58) The task runs again every 30 minutes through the window. A run that finds the PC already awake leaves a
    # note of the last 12 hours that says it was asleep, so Pantheon still puts it back to sleep afterwards.
    $keep = $false
    if (-not $wasAsleep -and (Test-Path -LiteralPath $notePath)) {
        try {
            $old = [System.IO.File]::ReadAllText($notePath) | ConvertFrom-Json
            if ($old.wasAsleep -and ($now.ToUnixTimeMilliseconds() - [long]$old.at) -lt 12 * 3600000) { $keep = $true }
        } catch { }
    }
    if (-not $keep) {
        $note = [ordered]@{ at = $now.ToUnixTimeMilliseconds(); wasAsleep = $wasAsleep } | ConvertTo-Json
        [System.IO.File]::WriteAllText($notePath, $note, (New-Object System.Text.UTF8Encoding($false)))
    }
} catch { }
$running = @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -match 'helper\\Start-Pantheon\.ps1' }).Count
if (-not $running) {
    $cmd = Join-Path (Split-Path -Parent $PSScriptRoot) 'Start-Pantheon.cmd'
    # (s57) In an installed copy (<install root>\versions\<v>\Pantheon\helper) the install's own launcher starts the
    # current version, so a task made before an update never starts the old one.
    $versionDir = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
    $root = Split-Path -Parent (Split-Path -Parent $versionDir)
    if ((Split-Path -Leaf (Split-Path -Parent $versionDir)) -eq 'versions' -and (Test-Path -LiteralPath (Join-Path $root 'current.txt')) -and (Test-Path -LiteralPath (Join-Path $root 'Start-Pantheon.cmd'))) {
        $cmd = Join-Path $root 'Start-Pantheon.cmd'
    }
    # Minimized without taking the focus (7), as nobody pressed anything: Start-Process's own Minimized takes it, from a game too.
    if (Test-Path -LiteralPath $cmd) { [void](New-Object -ComObject WScript.Shell).Run('"' + $cmd + '"', 7, $false) }
}
