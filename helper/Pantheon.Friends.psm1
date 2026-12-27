# Pantheon friends' account files (plan 50, the Friends page). Windows PowerShell 5.1.
#
# Asked: "a 'share account' button/app that has an import/export feature to see a friends account", then "Friends
# page". A friend's file (.pantheon-account, made by engine/account-share.js in their Pantheon) is kept as it came, in
# <data>\friends\<id>.pantheon-account, with a list of what is kept in <data>\friends\friends.json. Only its head is
# read here (format, in-game name, when it was made, game version, parts shared): the page checks the whole file, its
# sum and every field, each time it opens one (PantheonAccountShare.readAccountFile). Nothing is fetched or sent.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Move-PantheonFileOver: a finished file put in place in one step

$script:FriendsUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:MaxFriendBytes = 16MB
$script:MaxFriends = 100
# The same parts as PICKS in app/js/engine/account-share.js: a file that names any other part is refused whole.
$script:FriendPicks = @('arsenal', 'mods', 'quests', 'standing', 'resources', 'helminth', 'credits', 'looks', 'pictures')
$script:LastFriendProblem = $null

function Get-PantheonFriendsRoot { param($Settings) return (Join-Path $Settings.DataRoot 'friends') }

function Read-PantheonFriendsList {
    param($Settings)
    $path = Join-Path (Get-PantheonFriendsRoot -Settings $Settings) 'friends.json'
    foreach ($candidate in @($path, ($path + '.prev'))) {
        if (-not (Test-Path -LiteralPath $candidate)) { continue }
        try { return @((([System.IO.File]::ReadAllText($candidate, $script:FriendsUtf8)) | ConvertFrom-Json).friends | Where-Object { $_ -and ([string]$_.id) -match '^f[0-9a-f]{12}$' }) } catch { continue }
    }
    return @()
}

function Write-PantheonFriendsList {
    param($Settings, $List)
    $root = Get-PantheonFriendsRoot -Settings $Settings
    if (-not (Test-Path -LiteralPath $root)) { [void](New-Item -ItemType Directory -Path $root -Force) }
    $path = Join-Path $root 'friends.json'
    $part = $path + '.part'
    [System.IO.File]::WriteAllText($part, ((([ordered]@{ friends = @($List) }) | ConvertTo-Json -Depth 4)), $script:FriendsUtf8)
    Move-PantheonFileOver -From $part -To $path -Prev ($path + '.prev')
}

function Get-PantheonFriends {
    # The friends' files kept, newest import first: id, name, madeAt, game, picks, importedAt, bytes.
    param($Settings)
    return @(Read-PantheonFriendsList -Settings $Settings | Sort-Object -Property @{ Expression = { [double]$_.importedAt }; Descending = $true })
}

function Get-PantheonFriendHead {
    # The head of a file's text, or $null with the reason in $script:LastFriendProblem. The page writes the head first
    # ({"format":"PANACCT1","name":..,"madeAt":..,"game":..,"picks":[..],"data":{..},"sum":".."}); a quote inside a
    # name is written \" there, so the first ,"data": is the field's own.
    param([string]$Text)
    $script:LastFriendProblem = $null
    if (-not $Text -or $Text.Length -gt $script:MaxFriendBytes) { $script:LastFriendProblem = 'The file is empty or too large.'; return $null }
    if (-not $Text.StartsWith('{"format":"PANACCT1",')) { $script:LastFriendProblem = 'This is not a Pantheon account file.'; return $null }
    if ($Text -notmatch ',"sum":"[0-9a-f]{8}"\}\s*$') { $script:LastFriendProblem = 'The file was cut short.'; return $null }
    $at = $Text.IndexOf(',"data":')
    if ($at -lt 0 -or $at -gt 4096) { $script:LastFriendProblem = 'This is not a Pantheon account file.'; return $null }
    try { $head = ($Text.Substring(0, $at) + '}') | ConvertFrom-Json } catch { $script:LastFriendProblem = 'This is not a Pantheon account file.'; return $null }
    $name = [string]$head.name
    if ($name.Length -gt 40 -or $name -match '[<>]') { $script:LastFriendProblem = 'The name in the file is not allowed.'; return $null }
    $picks = @(@($head.picks) | ForEach-Object { [string]$_ })
    if ($picks.Count -lt 1 -or @($picks | Where-Object { $script:FriendPicks -notcontains $_ }).Count -gt 0) { $script:LastFriendProblem = 'The file names parts Pantheon does not know.'; return $null }
    $made = 0.0; [void][double]::TryParse([string]$head.madeAt, [ref]$made)
    $game = [string]$head.game; if ($game.Length -gt 200) { $game = $game.Substring(0, 200) }
    return [ordered]@{ name = $name; madeAt = $made; game = $game; picks = $picks }
}

function Get-PantheonFriendSigner { param($Friend) if ($Friend.PSObject.Properties['signedBy']) { return [string]$Friend.signedBy } return '' }

function Save-PantheonFriendFile {
    # Keeps a friend's file; returns @{ ok; friend; replaced; kept } or @{ ok = $false; error }. One file per friend
    # (plan 50, "Left for later"): a file with the same in-game name (case ignored) as one kept replaces it when it was
    # made at the same time or later (replaced = the old id), and is not kept when it is older (kept = $true, friend =
    # the newer one already kept). A file with no name is always kept beside the others.
    # (Social step 1) SignedBy (16 hex, the friend's key as the page checked it): the file put together from a friend's
    # sealed parts. It replaces the one with the same signer, whatever its name; a file without a signer never
    # replaces a signed one (a name is only a claim).
    param($Settings, [string]$Text, [double]$NowMs, [string]$SignedBy = '')
    if ($SignedBy -and $SignedBy -notmatch '^[0-9a-f]{16}$') { return [ordered]@{ ok = $false; error = 'Not a friend''s key.' } }
    $head = Get-PantheonFriendHead -Text $Text
    if (-not $head) { return [ordered]@{ ok = $false; error = $script:LastFriendProblem } }
    $list = @(Read-PantheonFriendsList -Settings $Settings)
    $same = $null
    if ($SignedBy) { $same = @($list | Where-Object { (Get-PantheonFriendSigner $_) -eq $SignedBy }) | Select-Object -First 1 }
    elseif ($head.name) { $same = @($list | Where-Object { -not (Get-PantheonFriendSigner $_) -and ([string]$_.name).Trim() -and ([string]$_.name).Trim().ToLowerInvariant() -eq $head.name.Trim().ToLowerInvariant() } | Sort-Object -Property @{ Expression = { [double]$_.madeAt }; Descending = $true }) | Select-Object -First 1 }
    if ($same -and -not $SignedBy -and [double]$same.madeAt -gt [double]$head.madeAt) { return [ordered]@{ ok = $true; friend = $same; replaced = $null; kept = $true } }
    $others = @($list | Where-Object { -not $same -or $_.id -ne $same.id })
    if ($others.Count -ge $script:MaxFriends) { return [ordered]@{ ok = $false; error = 'Pantheon keeps at most 100 friends'' files: delete one first.' } }
    $bytes = $script:FriendsUtf8.GetBytes($Text)
    $id = 'f' + (([guid]::NewGuid().ToString('N')).Substring(0, 12))
    $root = Get-PantheonFriendsRoot -Settings $Settings
    if (-not (Test-Path -LiteralPath $root)) { [void](New-Item -ItemType Directory -Path $root -Force) }
    [System.IO.File]::WriteAllBytes((Join-Path $root ($id + '.pantheon-account')), $bytes)
    $friend = [ordered]@{ id = $id; name = $head.name; madeAt = $head.madeAt; game = $head.game; picks = @($head.picks); importedAt = $NowMs; bytes = $bytes.Length }
    if ($SignedBy) { $friend.signedBy = $SignedBy }
    Write-PantheonFriendsList -Settings $Settings -List (@($others) + @([pscustomobject]$friend))
    $replaced = $null
    foreach ($old in @($list | Where-Object { $others -notcontains $_ })) {
        $oldPath = Join-Path $root ([string]$old.id + '.pantheon-account')
        if (([string]$old.id) -match '^f[0-9a-f]{12}$' -and (Test-Path -LiteralPath $oldPath)) { Remove-Item -LiteralPath $oldPath -Force }
        if (-not $replaced) { $replaced = [string]$old.id }
    }
    return [ordered]@{ ok = $true; friend = $friend; replaced = $replaced; kept = $false }
}

function Get-PantheonFriendFilePath {
    # The kept file of a friend, or $null (a known id only).
    param($Settings, [string]$Id)
    if ($Id -notmatch '^f[0-9a-f]{12}$') { return $null }
    if (@(Read-PantheonFriendsList -Settings $Settings | Where-Object { $_.id -eq $Id }).Count -eq 0) { return $null }
    $path = Join-Path (Get-PantheonFriendsRoot -Settings $Settings) ($Id + '.pantheon-account')
    if (Test-Path -LiteralPath $path -PathType Leaf) { return $path }
    return $null
}

function Remove-PantheonFriendFile {
    # Deletes a friend's file and its line in the list; $false when there is no such friend.
    param($Settings, [string]$Id)
    if ($Id -notmatch '^f[0-9a-f]{12}$') { return $false }
    $list = @(Read-PantheonFriendsList -Settings $Settings)
    if (@($list | Where-Object { $_.id -eq $Id }).Count -eq 0) { return $false }
    $path = Join-Path (Get-PantheonFriendsRoot -Settings $Settings) ($Id + '.pantheon-account')
    if (Test-Path -LiteralPath $path) { Remove-Item -LiteralPath $path -Force }
    Write-PantheonFriendsList -Settings $Settings -List @($list | Where-Object { $_.id -ne $Id })
    return $true
}

Export-ModuleMember -Function Get-PantheonFriends, Save-PantheonFriendFile, Get-PantheonFriendFilePath, Remove-PantheonFriendFile, Get-PantheonFriendHead
