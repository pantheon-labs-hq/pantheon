# Pantheon.DevClean.psm1: removes a development build's old captures by themselves. Developer tool, never packed for
# players. Windows PowerShell 5.1.
#
# The keepers in tools\ (Portau cards, vendor panels, the objective panel, the corner minimap) remove their own pictures
# by their own limits. Copies set aside to measure with, <data folder>\dev-logwatch\portau-kept-<name>\, had no end: five of them
# were 302 MB (2026-12-25). They go once nothing in them was written for 14 days, but not while the card reader is not
# proven (the list of proven readers in helper\Pantheon.PictureData.psm1): until then they stay.
# It deletes only folders of that name straight under dev-logwatch, never a link to another folder, and sends nothing.
# To keep a copy for good, give it another name.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot '..\helper\Pantheon.PictureData.psm1') -DisableNameChecking

function Clear-PantheonDevCaptures {
    # -Root: the dev-logwatch folder. Returns the names of the folders removed.
    param([Parameter(Mandatory = $true)][string]$Root, [int]$Days = (Get-PantheonPictureDays -Kind 'portau' -Days 14), [DateTime]$Now = [DateTime]::UtcNow)
    if (-not [IO.Directory]::Exists($Root)) { return @() }
    $limit = $Now.AddDays(-$Days)
    return @(foreach ($d in (New-Object IO.DirectoryInfo $Root).GetDirectories('portau-kept-*')) {
        if ($d.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        $newest = $d.CreationTimeUtc
        foreach ($f in $d.EnumerateFiles('*', [IO.SearchOption]::AllDirectories)) { if ($f.LastWriteTimeUtc -gt $newest) { $newest = $f.LastWriteTimeUtc } }
        if ($newest -ge $limit) { continue }
        try { $d.Delete($true); $d.Name } catch { }
    })
}

Export-ModuleMember -Function Clear-PantheonDevCaptures
