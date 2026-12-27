<#
.SYNOPSIS
    Developer tool: keeps this repository's Pantheon helper (debug build, with the EE.log watcher) running while
    Warframe runs.

.DESCRIPTION
    Every 10 seconds: when Warframe is running and no helper of this repository is, the installed helper (if any) is
    stopped and this repository's helper\Start-Pantheon.ps1 is started hidden, with PANTHEON_DEBUG=1, its output going
    to %LOCALAPPDATA%\Pantheon\dev-helper-out.txt. A helper that quits or crashes mid-game is started again. Only one
    keeper runs at a time. Not shipped: release builds do not include tools\.

    Before it starts the helper it lets tools\Pantheon.DevUpdate.psm1 update this folder from the private repository,
    when Settings > Update > "Install updates by themselves" is on. Whatever comes of that, the helper is started.

    Start it at logon with -Register (a Run entry under the current user), remove that with -Unregister.
#>
param([switch]$Register, [switch]$Unregister, [int]$EverySeconds = 10)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$start = Join-Path $repo 'helper\Start-Pantheon.ps1'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$runName = 'PantheonDevKeeper'

if ($Register) {
    $cmd = "powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    Set-ItemProperty -Path $runKey -Name $runName -Value $cmd
    Write-Host "Registered: the keeper starts at logon."
    return
}
if ($Unregister) {
    Remove-ItemProperty -Path $runKey -Name $runName -ErrorAction SilentlyContinue
    Write-Host 'Unregistered.'
    return
}

$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\PantheonDevKeeper', [ref]$created)
if (-not $created) { return }   # another keeper is running

$dataRoot = Join-Path $env:LOCALAPPDATA 'Pantheon'
if (-not (Test-Path -LiteralPath $dataRoot)) { [void](New-Item -ItemType Directory -Path $dataRoot -Force) }
$keeperLog = Join-Path $dataRoot 'dev-keeper.log'
function Write-KeeperLog([string]$Text) {
    Add-Content -LiteralPath $keeperLog -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $Text) -Encoding UTF8
}
Write-KeeperLog "Keeper started for $start"

$startPattern = [regex]::Escape($start)
while ($true) {
    try {
        if (Get-Process -Name 'Warframe.x64' -ErrorAction SilentlyContinue) {
            $helpers = @(Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" | Where-Object { $_.CommandLine -match 'Start-Pantheon\.ps1' -and $_.ProcessId -ne $PID })
            $mine = @($helpers | Where-Object { $_.CommandLine -match $startPattern })
            if (-not $mine.Count) {
                # The installed helper holds the same port: it gives way to the repository's (the owner's rule: run the dev copy).
                foreach ($h in $helpers) {
                    Write-KeeperLog "Stopping another helper (process $($h.ProcessId))"
                    Stop-Process -Id $h.ProcessId -Force -ErrorAction SilentlyContinue
                }
                if ($helpers.Count) { Start-Sleep -Seconds 3 }
                try {
                    Import-Module (Join-Path $PSScriptRoot 'Pantheon.DevUpdate.psm1') -Force -DisableNameChecking
                    $config = $(if ($env:PANTHEON_CONFIG) { $env:PANTHEON_CONFIG } else { Join-Path $env:APPDATA 'Pantheon' })
                    $note = Update-PantheonDevFolder -RepoRoot $repo -DataRoot $(if ($env:PANTHEON_HOME) { $env:PANTHEON_HOME } else { $dataRoot }) -ConfigRoot $config -NowMs ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
                    if ($note) { Write-KeeperLog $note }
                } catch { Write-KeeperLog "Not updated: $($_.Exception.Message)" }
                $env:PANTHEON_DEBUG = '1'
                $out = Join-Path $dataRoot 'dev-helper-out.txt'
                $p = Start-Process powershell.exe -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$start`"" -WindowStyle Hidden -RedirectStandardOutput $out -PassThru
                Write-KeeperLog "Warframe is running: started the dev helper (process $($p.Id))"
                Start-Sleep -Seconds 20   # let it come up before the next look
            }
        }
    } catch { Write-KeeperLog "Error: $($_.Exception.Message)" }
    Start-Sleep -Seconds $EverySeconds
}
