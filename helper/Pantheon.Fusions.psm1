Set-StrictMode -Version Latest

# (2026-12-25, asked: "I also want Pantheon to track when I rank up mods") What each rank-up cost and when, as the game's
# log tells it the moment it is confirmed. The log never names the mod or its rank: those come with the next inventory
# copy (Update-PantheonRankUpsFromInventory in Pantheon.Account.psm1), and app/js/engine/rankups.js puts the two together.
# The live reading (Add-PantheonLiveFusionLine in Pantheon.Live.psm1) lists what it met in $Live['fusions']; here it is
# written to accounts\<key>\fusions.json of the account playing: [{ at, endo, credits }], oldest first, the newest 1,000.
# A log read again from its start gives the same ones, which are not added twice. Counts and times only; nothing is sent.

Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # the account playing, and its folder
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')         # reading and writing its files

$script:FusionsKept = 1000

function Save-PantheonFusions {
    # At every look at the log; does nothing when it met no rank-up since. Gives how many were added. Those met with no
    # account loaded are let go: there is nobody to keep them for.
    param($Settings, $Live)
    if (-not $Live -or -not $Live['fusions'] -or $Live['fusions'].Count -eq 0) { return 0 }
    $key = Get-PantheonPlayAccountKey -Settings $Settings
    if (-not $key) { $Live['fusions'].Clear(); return 0 }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name 'fusions.json' -Key $key
    $prev = Read-PantheonJsonFile -Path $path
    if ($null -eq $prev -and [IO.File]::Exists($path)) { $prev = Read-PantheonJsonFile -Path ($path + '.prev') }
    $list = New-Object System.Collections.ArrayList; $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::Ordinal)
    foreach ($e in @($prev)) { if ($null -ne $e -and $e.PSObject.Properties['at'] -and $e.PSObject.Properties['endo']) { [void]$list.Add($e); [void]$seen.Add("$($e.at)|$($e.endo)") } }
    $added = 0
    foreach ($f in @($Live['fusions'])) { if ($seen.Add("$($f.at)|$($f.endo)")) { [void]$list.Add([pscustomobject]$f); $added++ } }
    if ($added) {
        $keep = @($list | Sort-Object { [long]$_.at } | Select-Object -Last $script:FusionsKept)
        Write-PantheonJsonFile -Path $path -Json (ConvertTo-Json -InputObject ([object[]]$keep) -Depth 3 -Compress)
    }
    $Live['fusions'].Clear()   # (last, so that a write that failed is tried again)
    return $added
}

Export-ModuleMember -Function Save-PantheonFusions
