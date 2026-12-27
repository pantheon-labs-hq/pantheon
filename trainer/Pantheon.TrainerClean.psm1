# Pantheon.TrainerClean.psm1: the trainer's pictures go once what they show is saved. Windows PowerShell 5.1.
#
# What it is for (2026-12-25): the trainer folder had grown to 2.3 GB, nearly all of it whole screenshots whose labels
# and readings were already in small text files. Run when the trainer opens, in the background, never while recording,
# one picture in memory at a time. The recordings' own frames go by Invoke-PantheonExpiry (Pantheon.Trainer.psm1).
# Each of the first three only once every reader that kind of picture is an example for is proven (the one list of them is
# in helper\Pantheon.PictureData.psm1; none is yet), and never for a picture whose reading is missing or doubtful:
#   - A menu snapshot marked done: its label file is read back, then a small preview takes the picture's place.
#   - A whole frame kept by an export: once the owner has said which screen it is, that is listed with its small picture,
#     and its words have been read.
#   - A mission recorder's pictures: two days after it stopped, those whose reading is saved in readings.jsonl
#     (tools\Read-MissionPictures.ps1) without a fault and with something read.
#   - All that still wait are under one limit, the oldest out first.
# (2026-12-26) Above these stands one limit for the whole folder: Limit-PantheonTrainerData (helper\Pantheon.PictureData.psm1).
# On hold (2026-12-25): every picture from before the date in Get-PantheonPictureHold (Pantheon.Trainer.psm1) stays and
# counts towards none of these limits (it does towards the whole folder's), until the screen readers have been compared on them. The rules above are for newer ones.
# What it never deletes: labels, answers, readings, logs, small crops, the gold sets of the Readers tab. It sends nothing.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking

$script:TrainerWaitingBytes = 300MB

function Clear-PantheonReadPictures {
    # Returns { snapshots; reserve; missions; waiting } in bytes freed. A picture that does not read stays for the next time.
    param([string]$Root, [long]$MaxBytes = $script:TrainerWaitingBytes, [DateTime]$Now = [DateTime]::UtcNow, [DateTime]$HoldBefore = (Get-PantheonPictureHold), [string[]]$Proven = (Get-PantheonProvenReaders))
    $freed = [ordered]@{ snapshots = [long]0; reserve = [long]0; missions = [long]0; waiting = [long]0 }
    if (-not (Test-Path -LiteralPath $Root)) { return [pscustomobject]$freed }

    if (Test-PantheonPictureProven -Kind 'snapshot' -Proven $Proven) { foreach ($s in @(Get-PantheonSnapshots -Root $Root)) { if ($s.Done -and -not $s.Preview -and -not (Test-PantheonPictureHeld -Path $s.Image -Before $HoldBefore)) { try { $freed.snapshots += Convert-PantheonSnapshotToCheck -Root $Root -Id $s.Id } catch { } } } }

    $reserve = Join-Path $Root 'dataset\reserve'
    $words = Join-Path $Root 'screen-words.json'
    if ((Test-PantheonPictureProven -Kind 'recording' -Proven $Proven) -and (Test-Path -LiteralPath $reserve) -and (Test-Path -LiteralPath $words)) {
        $read = @{}; $said = Get-PantheonScreenReviews -Root $Root
        # (A frame no word was read in may have failed to read: it waits.)
        try { foreach ($p in ([IO.File]::ReadAllText($words) | ConvertFrom-Json).words.PSObject.Properties) { if (@($p.Value).Count) { $read[$p.Name] = $true } } } catch { }
        foreach ($d in @(Get-ChildItem -LiteralPath $reserve -Directory)) {
            $list = Join-Path $Root ($d.Name + '\screens.jsonl')
            foreach ($f in @(Get-ChildItem -LiteralPath $d.FullName -Filter *.png -File)) {
                if (-not $read.ContainsKey($d.Name + '/s' + $f.BaseName) -or -not (Test-Path -LiteralPath (Join-Path $Root ($d.Name + '\screens\' + $f.BaseName + '.png')))) { continue }
                if (Test-PantheonPictureHeld -Path $f.FullName -Before $HoldBefore) { continue }
                # (A screen the owner has not named, or could not, is a doubtful one.)
                $a = $said[$d.Name + '/s' + $f.BaseName]; if (-not $a -or [string]$a.label -eq 'Unsure') { continue }
                $t = $f.BaseName
                $freed.reserve += Complete-PantheonPicture -Picture $f.FullName -Data $list -Check { param($text) $text -match ('"t":' + $t + ',') }
            }
        }
    }

    $missions = @(if (Test-PantheonPictureProven -Kind 'mission' -Proven $Proven) { Get-ChildItem -LiteralPath $Root -Directory | Where-Object { $_.Name -match '^missions-\d{8}-[\w-]+$' } })
    foreach ($d in $missions) {
        $frames = Join-Path $d.FullName 'frames'; $list = Join-Path $d.FullName 'readings.jsonl'
        if (-not (Test-Path -LiteralPath $frames) -or -not (Test-Path -LiteralPath $list) -or ($Now - (Get-Item -LiteralPath $list).LastWriteTimeUtc).TotalDays -lt 2) { continue }
        $have = New-Object 'System.Collections.Generic.HashSet[string]'
        foreach ($l in [IO.File]::ReadAllLines($list)) { try { $j = $l | ConvertFrom-Json; $jp = $j.PSObject.Properties; if ($jp['file'] -and -not $jp['error'] -and @('boss', 'health', 'panel', 'squad' | Where-Object { $jp[$_] -and $jp[$_].Value }).Count) { [void]$have.Add([string]$j.file) } } catch { } }
        foreach ($f in (New-Object IO.DirectoryInfo $frames).GetFiles('*.jpg')) { if ($have.Contains($f.Name) -and -not (Test-PantheonPictureHeld -Path $f.FullName -Before $HoldBefore)) { try { $n = $f.Length; $f.Delete(); $freed.missions += $n } catch { } } }
        if (-not [IO.Directory]::GetFileSystemEntries($frames).Length) { [IO.Directory]::Delete($frames) }
    }

    $wait = @(Join-Path $Root 'snapshots') + @(Get-ChildItem -LiteralPath $Root -Directory | Where-Object { $_.Name -match '^(missions|archive)-' } | ForEach-Object { $_.FullName; Join-Path $_.FullName 'frames' })
    if (Test-Path -LiteralPath $reserve) { $wait += @(Get-ChildItem -LiteralPath $reserve -Directory | ForEach-Object { $_.FullName }) }
    $freed.waiting = Limit-PantheonWaitingPictures -Folders $wait -MaxBytes $MaxBytes -HoldBefore $HoldBefore
    return [pscustomobject]$freed
}

Export-ModuleMember -Function Clear-PantheonReadPictures
