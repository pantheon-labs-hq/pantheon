# Pantheon DE public-profile source (Hermes, account-id lookup). Windows PowerShell 5.1.
#
# What it is: an account source that needs neither AlecaFrame nor any game-memory read (research R21,
# plan 17-account-sources.md S4). It asks Digital Extremes' public "profile viewing data" endpoint for one
# account by its 24-character account id and keeps what Pantheon uses: mastery rank, the equipped loadout,
# every mastered item with its XP, syndicate standing, mission completions and the lifetime number stats.
# It is not the full inventory (no resource counts, mod ranks or parts), so it is stored as its own source
# record (accounts/<key>/source-de-profile.json) and combined with other sources by Pantheon.Merge.psm1.
#
# Reads:  https://<host>/cdn/getProfileViewingData.php?playerId=<id>, host by platform (pc api.warframe.com,
#         playstation api-ps4, xbox api-xb1, switch api-swi, ios api-mob, android api-and), or
#         PANTHEON_PROFILE_SOURCE (a URL template containing {id}, or a local folder of <id>.json for tests).
# Sends:  only the account id, to DE's public endpoint. Nothing else leaves the PC.
# Writes, per account (accounts/<key>/):
#         raw/de-profile-<unix ms>.json   the full pull exactly as DE sent it (newest 3 kept); the source
#                                         for everything not in the main record, e.g. the per-weapon,
#                                         per-enemy and per-ability lists under Stats;
#         source-de-profile.json          the main profile for quick reference (the merge reads it; the
#                                         account id is kept there so a refresh needs no re-entry);
#         plus an entry in accounts.json, and cache/profile-rate.json (when lookups happened).
#         The display name, platform names and clan (name, tier, class) are kept; alliance and wishlist
#         are not. The endpoint URL is logged without the id.
# Refuses: an id that is not 24 hex characters; an unknown platform; an answer for a different account;
#          an empty answer (DE does not know the id on that platform, or it is limiting requests).
# Limits (DE limits this endpoint hard and can briefly block a network from logging in, per community
#          tools): at most one network lookup per account per hour (failed ones count; within the hour the
#          stored copy is returned), at least 2 minutes between any two lookups, and a 6-hour pause for the
#          whole PC after DE answers 403 or 429. Test overrides: PANTHEON_PROFILE_MIN_AGE_MS,
#          PANTHEON_PROFILE_GAP_MS.
# Retries (wave B): no answer (a timeout, no network) or a server error (HTTP 5xx, 503 among them) is tried again,
#          up to 3 times in a row for an account, each after a back-off that doubles: the hour (or the gap, if
#          longer) times 1, 2, 4. A retry is a lookup like any other: it waits for the hour and the gap, and counts
#          for them, so a retry never breaks the limits; before its back-off ends the stored copy is returned. The
#          result's retryAt says when (0: no retry; after the third, the usual hour). The daily read
#          (Pantheon.DeCheck.psm1) makes it then; the Muninn button can be pressed again then.
#
# Sources [S]: endpoint, playerId parameter and platform hosts from the FrameHub sync guide (gist, July 2026)
# and Tennoform (Oct 2026); confirmed live on PC 2026-11-23 (HTTP 200, same account key as AlecaFrame's file).
# The old content.warframe.com/dynamic/...?n=<name> form answers 404 and the cdn form with ?n= answers empty.

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.WebRead.psm1')   # one outside read that always ends

# Shared helpers (same account key, same safe write). Imported here because nested sibling modules under
# the helper cannot see each other's exports.
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1') -Force
Import-Module (Join-Path $PSScriptRoot 'Pantheon.KillCheck.psm1')   # (2026-12-25) the live kill counter checked against the profile's own counts

$script:ProfileUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:ProfilePath = '/cdn/getProfileViewingData.php'
$script:ProfileHosts = [ordered]@{ pc = 'api.warframe.com'; playstation = 'api-ps4.warframe.com'; xbox = 'api-xb1.warframe.com'; switch = 'api-swi.warframe.com'; ios = 'api-mob.warframe.com'; android = 'api-and.warframe.com' }
$script:MaxProfileBytes = 16MB
$script:ProfileBackoffMs = 6 * 3600 * 1000
$script:ProfileRawKeep = 3
$script:ProfileRetryMax = 3

function Get-PantheonProfilePlatforms { return @($script:ProfileHosts.Keys) }

function Get-PantheonProfileMinAgeMs {
    if ($env:PANTHEON_PROFILE_MIN_AGE_MS -match '^\d+$') { return [long]$env:PANTHEON_PROFILE_MIN_AGE_MS }
    return [long]3600000
}

function Get-PantheonProfileGapMs {
    if ($env:PANTHEON_PROFILE_GAP_MS -match '^\d+$') { return [long]$env:PANTHEON_PROFILE_GAP_MS }
    return [long]120000
}

function Test-PantheonAccountId {
    param([string]$Id)
    return [bool]($Id -match '^[0-9a-f]{24}$')
}

function Get-PantheonProfileEndpoint {
    # The endpoint without the id (safe to log and store).
    param([string]$Platform)
    return 'https://' + $script:ProfileHosts[$Platform] + $script:ProfilePath
}

function Invoke-PantheonProfileFetch {
    # Returns @{ status; text; url (no id); problem }. Status 0 means no answer at all.
    param([string]$Id, [string]$Platform)
    $source = $env:PANTHEON_PROFILE_SOURCE
    if ($source -and $source -notmatch '^https?://') {
        # Test folder: <id>.json is the answer; <id>.status holds a refusal code; a missing file answers 404.
        $statusFile = Join-Path $source ($Id + '.status')
        $file = Join-Path $source ($Id + '.json')
        if (Test-Path -LiteralPath $statusFile) { return [pscustomobject]@{ status = [int]([IO.File]::ReadAllText($statusFile).Trim()); text = ''; url = 'file'; problem = 'refused' } }
        if (-not (Test-Path -LiteralPath $file)) { return [pscustomobject]@{ status = 404; text = ''; url = 'file'; problem = 'not found' } }
        return [pscustomobject]@{ status = 200; text = [IO.File]::ReadAllText($file, $script:ProfileUtf8); url = 'file'; problem = '' }
    }
    if ($source) {
        if ($source -match '\{id\}') { $target = $source -replace '\{id\}', $Id } else { $target = $source.TrimEnd('?', '&') + '?playerId=' + $Id }
    } else {
        $target = (Get-PantheonProfileEndpoint -Platform $Platform) + '?playerId=' + $Id
    }
    $url = ($target -split '\?', 2)[0]
    try {
        # (perf pass 3, 2026-12-18) A lookup the player asks for runs on the helper's thread: 15 s, not 20, for DE's
        # answer to begin, and a minute for all of it. A server that
        # does not answer is not asked again before the retry's wait (Import-PantheonProfile), so only one press waits.
        $answer = Invoke-PantheonWebRead -Uri $target -TimeoutSec 15 -WholeSec 60 -MaxBytes 67108864
        $text = [string]$answer.Content
        if ($script:ProfileUtf8.GetByteCount($text) -gt $script:MaxProfileBytes) { return [pscustomobject]@{ status = 200; text = ''; url = $url; problem = 'The profile answer was unexpectedly large' } }
        return [pscustomobject]@{ status = [int]$answer.StatusCode; text = $text; url = $url; problem = '' }
    } catch {
        $status = 0
        if ($_.Exception.Response) { try { $status = [int]$_.Exception.Response.StatusCode } catch { } }
        return [pscustomobject]@{ status = $status; text = ''; url = $url; problem = $_.Exception.Message }
    }
}

# (Looks, step 4; the lead, 2026-12-19) The equipped look of each piece of the equipped loadout: DE's profile carries the
# preset (LoadOutPreset: s/l/p/m = Warframe, primary, secondary, melee; each its ItemId and `cus`, the config shown)
# and those items with their Configs (LoadOutInventory). Kept: per slot, the item's game path and that one config's
# Skins (game paths only; anything else becomes '', the default) and colour blocks (pricol, attcol, syancol, sigcol,
# eyecol; slots t0-t3, m0, m1, en, e1; whole numbers in 32 bits). No ItemId, no config name, nothing else.
$script:ProfileLookSlots = [ordered]@{ s = @('frame', 'Suits'); l = @('primary', 'LongGuns'); p = @('secondary', 'Pistols'); m = @('melee', 'Melee') }
$script:ProfileLookBlocks = @('pricol', 'attcol', 'syancol', 'sigcol', 'eyecol')
$script:ProfileLookColourSlots = @('t0', 't1', 't2', 't3', 'm0', 'm1', 'en', 'e1')
function Get-PantheonProfileEquippedLooks {
    param($Source)
    $out = New-Object System.Collections.ArrayList
    if ($Source -isnot [System.Collections.IDictionary]) { return ,$out }
    $lo = $null; $pre = $null
    if ($Source.ContainsKey('LoadOutInventory')) { $lo = $Source['LoadOutInventory'] }
    if ($Source.ContainsKey('LoadOutPreset')) { $pre = $Source['LoadOutPreset'] }
    if ($lo -isnot [System.Collections.IDictionary]) { return ,$out }
    $oidOf = { param($v) if ($v -is [System.Collections.IDictionary]) { foreach ($n in @('$oid', '$id')) { if ($v.ContainsKey($n) -and $v[$n] -is [string]) { return $v[$n].ToLowerInvariant() } } } elseif ($v -is [string]) { return $v.ToLowerInvariant() }; return '' }
    foreach ($k in $script:ProfileLookSlots.Keys) {
        # (Not $(...): that would unroll a one-item list into its item.)
        $slot = $script:ProfileLookSlots[$k][0]; $list = $null
        if ($lo.ContainsKey($script:ProfileLookSlots[$k][1])) { $list = $lo[$script:ProfileLookSlots[$k][1]] }
        if ($null -eq $list -or $list -is [string] -or $list -isnot [System.Collections.IList] -or $list.Count -lt 1) { continue }
        $want = ''; $cus = 0
        if ($pre -is [System.Collections.IDictionary] -and $pre.ContainsKey($k) -and $pre[$k] -is [System.Collections.IDictionary]) {
            $want = & $oidOf $pre[$k]['ItemId']
            try { if ($pre[$k].ContainsKey('cus')) { $cus = [int]$pre[$k]['cus'] } } catch { $cus = 0 }
        }
        $item = $null
        foreach ($it in $list) { if ($it -is [System.Collections.IDictionary] -and $want -and (& $oidOf $it['ItemId']) -eq $want) { $item = $it; break } }
        if ($null -eq $item -and $list.Count -eq 1 -and $list[0] -is [System.Collections.IDictionary]) { $item = $list[0] }
        if ($null -eq $item -or $item['ItemType'] -isnot [string] -or $item['ItemType'] -notmatch '^/Lotus/[A-Za-z0-9_/]{1,200}$') { continue }
        $configs = $item['Configs']
        if ($null -eq $configs -or $configs -is [string] -or $configs -isnot [System.Collections.IList] -or $cus -lt 0 -or $cus -ge $configs.Count) { continue }
        $c = $configs[$cus]
        if ($c -isnot [System.Collections.IDictionary]) { continue }
        $config = [ordered]@{}
        $skins = $c['Skins']
        if ($skins -is [System.Collections.IList] -and $skins -isnot [string]) {
            # (A plain loop: Select-Object would hand back wrapped strings the serializer can't write.)
            $kept = New-Object 'System.Collections.Generic.List[string]'
            for ($i = 0; $i -lt [math]::Min($skins.Count, 64); $i++) { $s = $skins[$i]; if ($s -is [string] -and $s -match '^/Lotus/[A-Za-z0-9_/]{1,200}$') { $kept.Add($s) } else { $kept.Add('') } }
            $config['Skins'] = $kept.ToArray()
        }
        foreach ($b in $script:ProfileLookBlocks) {
            $v = $c[$b]
            if ($v -isnot [System.Collections.IDictionary]) { continue }
            $blk = [ordered]@{}
            foreach ($cs in $script:ProfileLookColourSlots) {
                if (-not $v.ContainsKey($cs)) { continue }
                $n = $v[$cs]
                if (($n -is [int] -or $n -is [long] -or $n -is [decimal] -or $n -is [double]) -and [double]$n -ge -2147483648 -and [double]$n -le 4294967295 -and [double]$n -eq [math]::Floor([double]$n)) { $blk[$cs] = [long]$n }
            }
            if ($blk.Count) { $config[$b] = $blk }
        }
        if (-not $config.Count -or (($config.Count -eq 1) -and $config.Contains('Skins') -and -not @($config['Skins'] | Where-Object { $_ }).Count)) { continue }
        [void]$out.Add([ordered]@{ slot = $slot; item = [string]$item['ItemType']; config = $config })
    }
    return ,$out
}

function ConvertFrom-PantheonProfile {
    # Normalizes DE's answer, or throws. Keeps only what Pantheon uses; drops alliance, wishlist, accolades.
    param([string]$Text, [string]$ExpectedId)
    $serializer = New-PantheonSerializer
    $root = $serializer.DeserializeObject($Text.TrimStart([char]0xFEFF))
    if (-not ($root -is [System.Collections.IDictionary]) -or -not $root.ContainsKey('Results')) { throw 'not a profile answer (no Results)' }
    $results = $root['Results']
    if (-not ($results -is [System.Collections.ICollection]) -or $results.Count -lt 1) { throw 'the profile has no Results' }
    $p = @($results)[0]
    if (-not ($p -is [System.Collections.IDictionary]) -or -not $p.ContainsKey('Created')) { throw 'the profile has no account creation date' }
    if ($ExpectedId -and $p.ContainsKey('AccountId')) {
        $got = $p['AccountId']
        if ($got -is [System.Collections.IDictionary] -and $got.ContainsKey('$oid')) { $got = $got['$oid'] }
        if ($got -and ([string]$got).ToLowerInvariant() -ne $ExpectedId) { throw 'the answer is for a different account' }
    }

    $key = Get-PantheonAccountKey -Inventory $p

    $loadout = [ordered]@{}
    $mastered = @()
    if ($p.ContainsKey('LoadOutInventory') -and $p['LoadOutInventory'] -is [System.Collections.IDictionary]) {
        $lo = $p['LoadOutInventory']
        $map = [ordered]@{ Suits = 'suits'; LongGuns = 'primary'; Pistols = 'secondary'; Melee = 'melee' }
        foreach ($src in $map.Keys) {
            if ($lo.ContainsKey($src) -and $lo[$src] -is [System.Collections.ICollection]) {
                $loadout[$map[$src]] = @(foreach ($it in $lo[$src]) { if ($it -is [System.Collections.IDictionary] -and $it.ContainsKey('ItemType')) { [string]$it['ItemType'] } })
            }
        }
        if ($lo.ContainsKey('XPInfo') -and $lo['XPInfo'] -is [System.Collections.ICollection]) {
            $mastered = @(foreach ($x in $lo['XPInfo']) { if ($x -is [System.Collections.IDictionary] -and $x.ContainsKey('ItemType')) { [ordered]@{ item = [string]$x['ItemType']; xp = $(if ($x.ContainsKey('XP')) { [long]$x['XP'] } else { 0 }) } } })
        }
    }

    $standing = @()
    if ($p.ContainsKey('Affiliations') -and $p['Affiliations'] -is [System.Collections.ICollection]) {
        $standing = @(foreach ($a in $p['Affiliations']) { if ($a -is [System.Collections.IDictionary] -and $a.ContainsKey('Tag')) { [ordered]@{ tag = [string]$a['Tag']; standing = $(if ($a.ContainsKey('Standing')) { [long]$a['Standing'] } else { 0 }); title = $(if ($a.ContainsKey('Title')) { [int]$a['Title'] } else { 0 }) } } })
    }

    $missions = @()
    if ($p.ContainsKey('Missions') -and $p['Missions'] -is [System.Collections.ICollection]) {
        $missions = @(foreach ($m in $p['Missions']) { if ($m -is [System.Collections.IDictionary] -and $m.ContainsKey('Tag')) { [ordered]@{ tag = [string]$m['Tag']; completes = $(if ($m.ContainsKey('Completes')) { [long]$m['Completes'] } else { 0 }); tier = $(if ($m.ContainsKey('Tier')) { [int]$m['Tier'] } else { 0 }) } } })
    }

    # Lifetime stats: every top-level number goes in the main record. (Data convergence step 4, 2026-12-19) The lists
    # per weapon, enemy, ability and scan are kept too (lists: ConvertTo-PantheonProfileLists, written to
    # profile-lists.json); mission high scores, races and PvP items stay only in the raw pull.
    $stats = [ordered]@{}
    if ($root.ContainsKey('Stats') -and $root['Stats'] -is [System.Collections.IDictionary]) {
        $st = $root['Stats']
        foreach ($k in ($st.Keys | Sort-Object)) {
            $v = $st[$k]
            if ($v -is [int] -or $v -is [long] -or $v -is [double] -or $v -is [decimal]) { $stats[$k] = $v }
        }
        # (Plan 51) Kills in all: the per-enemy list's kills added up (DE gives no single total), for Janus's spans.
        if ($st.ContainsKey('Enemies') -and $st['Enemies'] -is [System.Collections.ICollection] -and -not $stats.Contains('KillsTotal')) {
            [long]$kills = 0
            foreach ($e in $st['Enemies']) { if ($e -is [System.Collections.IDictionary] -and $e.ContainsKey('kills')) { try { $kills += [long]$e['kills'] } catch { } } }
            $stats['KillsTotal'] = $kills
        }
    }

    $lists = $null
    if ($root.ContainsKey('Stats') -and $root['Stats'] -is [System.Collections.IDictionary]) { $lists = ConvertTo-PantheonProfileLists -Stats $root['Stats'] }

    $mr = $null
    if ($p.ContainsKey('PlayerLevel')) { try { $mr = [int]$p['PlayerLevel'] } catch { } }

    # Display name, platform names and clan are kept (owner, 2026-11-23); alliance and wishlist are not.
    $displayName = $(if ($p.ContainsKey('DisplayName') -and $p['DisplayName']) { [string]$p['DisplayName'] } else { $null })
    $platformNames = @()
    if ($p.ContainsKey('PlatformNames') -and $p['PlatformNames'] -is [System.Collections.ICollection]) { $platformNames = @(foreach ($n in $p['PlatformNames']) { if ($n) { [string]$n } }) }
    $clan = $null
    if ($p.ContainsKey('GuildName') -and $p['GuildName']) {
        $clan = [ordered]@{ name = [string]$p['GuildName'] }
        if ($p.ContainsKey('GuildTier')) { try { $clan.tier = [int]$p['GuildTier'] } catch { } }
        if ($p.ContainsKey('GuildClass')) { try { $clan.class = [int]$p['GuildClass'] } catch { } }
    }

    $equippedLooks = Get-PantheonProfileEquippedLooks -Source $p
    return [pscustomobject]@{ key = $key; masteryRank = $mr; displayName = $displayName; platformNames = $platformNames; clan = $clan; loadout = $loadout; mastered = $mastered; standing = $standing; missions = $missions; stats = $stats; lists = $lists; equippedLooks = $equippedLooks }
}

# (Data convergence step 4, 2026-12-19) DE's lists per weapon, enemy, ability and scan, as the profile gives them
# (Stats.Weapons [{ type, kills, xp, equipTime, fired, hits, headshots, assists ... }], Stats.Enemies, Stats.Abilities,
# Stats.Scans): each entry its game path and its numbers, nothing else. An entry with no readable path, or past the
# cap, is counted in aside with its reason, never a crash. { v; weapons; enemies; abilities; scans; aside }.
$script:ProfileListNames = [ordered]@{ Weapons = 'weapons'; Enemies = 'enemies'; Abilities = 'abilities'; Scans = 'scans' }
$script:ProfileListMax = 5000
$script:ProfileListsKeep = 120
function ConvertTo-PantheonProfileLists {
    param($Stats)
    $out = [ordered]@{ v = 1 }; $aside = New-Object System.Collections.ArrayList
    foreach ($src in $script:ProfileListNames.Keys) {
        $name = $script:ProfileListNames[$src]; $list = New-Object System.Collections.ArrayList; $bad = 0; $over = 0
        if ($Stats -is [System.Collections.IDictionary] -and $null -ne $Stats[$src]) {
            $raw = $Stats[$src]
            if ($raw -is [System.Collections.ICollection] -and -not ($raw -is [System.Collections.IDictionary]) -and -not ($raw -is [string])) {
                foreach ($e in $raw) {
                    if (-not ($e -is [System.Collections.IDictionary]) -or $null -eq $e['type'] -or [string]$e['type'] -notmatch '^/[A-Za-z0-9_/]{1,200}$') { $bad++; continue }
                    if ($list.Count -ge $script:ProfileListMax) { $over++; continue }
                    $row = [ordered]@{ type = [string]$e['type'] }
                    foreach ($k in @($e.Keys | Sort-Object)) {
                        if ($k -eq 'type' -or [string]$k -notmatch '^[A-Za-z]{1,30}$') { continue }
                        $v = $e[$k]
                        if (($v -is [int] -or $v -is [long] -or $v -is [double] -or $v -is [decimal]) -and -not [double]::IsNaN([double]$v) -and -not [double]::IsInfinity([double]$v)) { $row[[string]$k] = $v }
                    }
                    [void]$list.Add($row)
                }
            } elseif ($null -ne $raw) { [void]$aside.Add([ordered]@{ part = $name; reason = "DE's $src is not a list" }) }
        }
        if ($bad) { [void]$aside.Add([ordered]@{ part = $name; reason = "$bad entries of DE's $src had no readable game path" }) }
        if ($over) { [void]$aside.Add([ordered]@{ part = $name; reason = "$over entries of DE's $src past the first $($script:ProfileListMax) were left out" }) }
        $out[$name] = @($list)
    }
    $out.aside = @($aside)
    return $out
}

function Write-PantheonProfileListsDay {
    # One day's lists as profile-lists\<day>.json.gz: written beside, read back, and put in place in one step.
    param([string]$Dir, [string]$Day, [string]$Json)
    $folder = Join-Path $Dir 'profile-lists'; if (-not [IO.Directory]::Exists($folder)) { [void][IO.Directory]::CreateDirectory($folder) }
    $path = Join-Path $folder ($Day + '.json.gz'); $part = $path + '.' + [Guid]::NewGuid().ToString('N').Substring(0, 12) + '.part'
    try {
        $file = [IO.File]::Create($part)
        try { $w = New-Object IO.StreamWriter((New-Object IO.Compression.GZipStream($file, [IO.Compression.CompressionMode]::Compress)), $script:ProfileUtf8); try { $w.Write($Json) } finally { $w.Dispose() } } finally { $file.Dispose() }
        if ((Read-PantheonProfileListsDay -Path $part) -cne $Json) { throw "the lists of $Day did not read back the same" }
        for ($i = 1; ; $i++) { try { Move-PantheonFileIntoPlace -Part $part -Path $path; return } catch { if ($i -ge 20) { throw }; Start-Sleep -Milliseconds 50 } }
    } finally { if ([IO.File]::Exists($part)) { try { [IO.File]::Delete($part) } catch { } } }
}

function Read-PantheonProfileListsDay {
    # The JSON of one kept day (profile-lists\<day>.json.gz).
    param([string]$Path)
    $file = [IO.File]::OpenRead($Path)
    try { $r = New-Object IO.StreamReader((New-Object IO.Compression.GZipStream($file, [IO.Compression.CompressionMode]::Decompress)), $script:ProfileUtf8); try { return $r.ReadToEnd() } finally { $r.Dispose() } } finally { $file.Dispose() }
}

function Save-PantheonProfileLists {
    # The lists as last read (profile-lists.json, its last copy kept as .prev) and one copy a day, packed
    # (profile-lists\<day>.json.gz, the day's later read replacing its earlier one, the newest 120 days kept).
    # (2026-12-26, no bloat) The days were lines of one profile-lists.jsonl, some 715 KB each: 86 MB when full and as much again in
    # its .prev, all read and written again at each reading, about every two hours. DE gives only totals up to now, so the
    # days cannot be made again: every one in the old file is packed, and only when all of them read back the same does it go.
    param([string]$Dir, [double]$NowMs, $Lists)
    if (-not ($Lists -is [System.Collections.IDictionary])) { return }
    $day = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$NowMs).LocalDateTime.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
    $ser = New-PantheonSerializer; $ser.MaxJsonLength = 67108864
    $doc = [ordered]@{ v = 1; at = [long]$NowMs; day = $day }
    foreach ($k in $Lists.Keys) { if ($k -ne 'v') { $doc[$k] = $Lists[$k] } }
    $json = $ser.Serialize($doc)
    Write-PantheonJsonFile -Path (Join-Path $Dir 'profile-lists.json') -Json $json
    Write-PantheonProfileListsDay -Dir $Dir -Day $day -Json $json
    Convert-PantheonProfileListsFile -Dir $Dir
    $all = @([IO.Directory]::GetFiles((Join-Path $Dir 'profile-lists'), '*.json.gz') | Where-Object { [IO.Path]::GetFileName($_) -match '^\d{4}-\d\d-\d\d\.json\.gz$' } | Sort-Object)
    if ($all.Count -gt $script:ProfileListsKeep) { foreach ($f in $all[0..($all.Count - $script:ProfileListsKeep - 1)]) { [IO.File]::Delete($f) } }
}

function Convert-PantheonProfileListsFile {
    # profile-lists.jsonl of an earlier version into packed days, then away with it and its .prev. A line that names no day
    # leaves the file as it is. A day packed already stays (it is the later reading, or this one's from a try before).
    param([string]$Dir)
    $old = Join-Path $Dir 'profile-lists.jsonl'
    if (-not [IO.File]::Exists($old)) { return }
    $r = New-Object IO.StreamReader($old, $script:ProfileUtf8)
    try {
        while ($null -ne ($l = $r.ReadLine())) {
            if (-not $l) { continue }
            $m = [regex]::Match($l, '^\{"v":1,"at":\d+,"day":"(\d{4}-\d\d-\d\d)"')
            if (-not $m.Success) { return }
            if (-not [IO.File]::Exists((Join-Path $Dir ('profile-lists\' + $m.Groups[1].Value + '.json.gz')))) { Write-PantheonProfileListsDay -Dir $Dir -Day $m.Groups[1].Value -Json $l }
        }
    } finally { $r.Dispose() }
    foreach ($f in $old, ($old + '.prev')) { if ([IO.File]::Exists($f)) { [IO.File]::Delete($f) } }
}

# (Plan 51) Asked: "I want a 'your month/year/all time' page with player stats". DE's profile has lifetime totals only,
# so a copy of its numbers is kept once a day (accounts/<key>/profile-stats.jsonl, one JSON line a day, oldest first;
# the day's later copy replaces its earlier one; at most 3660 lines). Only the numbers: no names, clan or loadout.
$script:ProfileStatsKeep = 3660
function Save-PantheonProfileStatsCopy {
    param([string]$Dir, [double]$NowMs, $Stats)
    if (-not $Stats -or @($Stats.Keys).Count -eq 0) { return }
    $path = Join-Path $Dir 'profile-stats.jsonl'
    $day = [DateTimeOffset]::FromUnixTimeMilliseconds([long]$NowMs).LocalDateTime.ToString('yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
    # (2026-12-23, Iris's reading of 582072d3) The history cannot be made again: read through the moment of a move (a
    # file held past its tries throws, and nothing is written), and put in place in one step, the old one kept as .prev
    # (Write-PantheonJsonFile, which writes any text: a part of its own, tried again while the file is held or opened just
    # then). It was removed and then moved: a stop between the two lost it, a reader found none.
    $lines = New-Object System.Collections.Generic.List[string]
    $had = Read-PantheonFileSteady -Path $path
    if ($null -ne $had) {
        foreach ($l in ($had -split "`r?`n")) { if ($l -and $l -notmatch ('^\{"day":"' + $day + '"')) { $lines.Add($l) } }
    }
    $copy = [ordered]@{ day = $day; at = [long]$NowMs; stats = $Stats }
    $lines.Add((New-PantheonSerializer).Serialize($copy))
    $keep = @($lines | Select-Object -Last $script:ProfileStatsKeep)
    Write-PantheonJsonFile -Path $path -Json (($keep -join "`n") + "`n")
}

function Get-PantheonProfileStatsCopies {
    # The daily copies of an account's lifetime numbers, oldest first ([] when there are none).
    param($Settings, [string]$Key)
    if ($Key -notmatch '^[0-9a-f]{64}$') { return @() }
    $path = Join-Path (Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $Key) 'profile-stats.jsonl'
    if (-not (Test-Path -LiteralPath $path)) { return @() }
    return @(foreach ($l in [IO.File]::ReadAllLines($path, $script:ProfileUtf8)) { if ($l) { try { $l | ConvertFrom-Json } catch { } } })
}

function Get-PantheonProfileRateState {
    param($Settings)
    $path = Join-Path (Join-Path $Settings.DataRoot 'cache') 'profile-rate.json'
    $state = Read-PantheonJsonFile -Path $path
    $out = @{ lastAnyAt = [long]0; backoffUntil = [long]0; ids = @{}; retries = @{} }
    if ($state) {
        if ($null -ne $state.PSObject.Properties['lastAnyAt']) { $out.lastAnyAt = [long]$state.lastAnyAt }
        if ($null -ne $state.PSObject.Properties['backoffUntil']) { $out.backoffUntil = [long]$state.backoffUntil }
        if ($null -ne $state.PSObject.Properties['ids'] -and $state.ids) { foreach ($p in $state.ids.PSObject.Properties) { $out.ids[$p.Name] = [long]$p.Value } }
        # Retries due per account (the same hash): { n (failures in a row), at (not before) }.
        if ($null -ne $state.PSObject.Properties['retries'] -and $state.retries) {
            foreach ($p in $state.retries.PSObject.Properties) { if ($p.Value -and $null -ne $p.Value.PSObject.Properties['n'] -and $null -ne $p.Value.PSObject.Properties['at']) { $out.retries[$p.Name] = @{ n = [int]$p.Value.n; at = [long]$p.Value.at } } }
        }
    }
    return $out
}

function Save-PantheonProfileRateState {
    param($Settings, $State)
    $dir = Join-Path $Settings.DataRoot 'cache'
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $retries = $(if ($State.ContainsKey('retries') -and $State.retries) { $State.retries } else { @{} })
    # (2026-12-23) A file held open or a drive refusing: said, and the lookup goes on; the times are kept again at the next save.
    try {
        Write-PantheonJsonFile -Path (Join-Path $dir 'profile-rate.json') -Json (([ordered]@{ lastAnyAt = $State.lastAnyAt; backoffUntil = $State.backoffUntil; ids = $State.ids; retries = $retries }) | ConvertTo-Json -Depth 4)
    } catch { Write-Host ('DE profile: the request times could not be kept this time: ' + $_.Exception.Message) }
}

function Get-PantheonProfileIdHash {
    param([string]$Id)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return (($sha.ComputeHash($script:ProfileUtf8.GetBytes('pantheon-profile|' + $Id)) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
}

function Find-PantheonProfileSource {
    # The stored profile record for an account id or an account key, with its key; $null when none.
    param($Settings, [string]$Id, [string]$Key)
    $root = Get-PantheonAccountsRoot -Settings $Settings
    if (-not (Test-Path -LiteralPath $root)) { return $null }
    $dirs = @()
    if ($Key) { if ($Key -match '^[0-9a-f]{64}$') { $dirs = @(Join-Path $root $Key) } }
    else { $dirs = @(Get-ChildItem -LiteralPath $root -Directory | ForEach-Object { $_.FullName }) }
    foreach ($d in $dirs) {
        $rec = Read-PantheonJsonFile -Path (Join-Path $d 'source-de-profile.json')
        if (-not $rec) { continue }
        if ($Id -and (-not ($null -ne $rec.PSObject.Properties['playerId']) -or $rec.playerId -ne $Id)) { continue }
        return [pscustomobject]@{ key = (Split-Path $d -Leaf); record = $rec }
    }
    return $null
}

function New-PantheonProfileResult {
    param([bool]$Ok, [string]$Problem, $Key = $null, $MasteryRank = $null, [bool]$Cached = $false, [long]$FetchedAt = 0, [long]$NextAllowedAt = 0, [string]$Url = $null, [long]$Bytes = 0, [int]$Status = 0, [bool]$Network = $false, [long]$RetryAt = 0)
    return [pscustomobject]@{ ok = $Ok; problem = $Problem; key = $Key; masteryRank = $MasteryRank; cached = $Cached; fetchedAt = $FetchedAt; nextAllowedAt = $NextAllowedAt; url = $Url; bytes = $Bytes; status = $Status; network = $Network; retryAt = $RetryAt }
}

function Import-PantheonProfile {
    # Looks an account up by id (or refreshes the account with -Key) and stores the public profile as its
    # own source. Never throws for bad input; the result says why. Within the limits the stored copy is
    # returned (cached = true) instead of asking DE again.
    param($Settings, [string]$AccountId, [string]$Platform = 'pc', [string]$Key, [long]$NowMs = 0)
    $now = $(if ($NowMs -gt 0) { $NowMs } else { Get-PantheonNowMsA })

    if ($Key) {
        $known = Find-PantheonProfileSource -Settings $Settings -Key $Key
        if (-not $known -or -not ($null -ne $known.record.PSObject.Properties['playerId'])) { return (New-PantheonProfileResult -Ok $false -Problem 'This account has no public profile linked yet; look it up by account id first') }
        $AccountId = [string]$known.record.playerId
        if ($null -ne $known.record.PSObject.Properties['platform'] -and $known.record.platform) { $Platform = [string]$known.record.platform }
    }
    $AccountId = ([string]$AccountId).Trim().ToLowerInvariant()
    $Platform = ([string]$Platform).Trim().ToLowerInvariant()
    if (-not (Test-PantheonAccountId -Id $AccountId)) { return (New-PantheonProfileResult -Ok $false -Problem 'An account id is 24 characters, digits 0-9 and letters a-f') }
    if (-not $script:ProfileHosts.Contains($Platform)) { return (New-PantheonProfileResult -Ok $false -Problem ('Unknown platform; use one of: ' + ((Get-PantheonProfilePlatforms) -join ', '))) }

    $stored = Find-PantheonProfileSource -Settings $Settings -Id $AccountId
    $storedResult = {
        param([string]$Why, [long]$Next)
        $mrStored = $(if ($null -ne $stored.record.PSObject.Properties['masteryRank']) { $stored.record.masteryRank } else { $null })
        return (New-PantheonProfileResult -Ok $true -Problem $Why -Key $stored.key -MasteryRank $mrStored -Cached $true -FetchedAt ([long]$stored.record.fetchedAt) -NextAllowedAt $Next)
    }

    # Limits: the PC-wide pause, the per-account hour, the gap between lookups.
    $rate = Get-PantheonProfileRateState -Settings $Settings
    $idHash = Get-PantheonProfileIdHash -Id $AccountId
    if ($rate.backoffUntil -gt $now) {
        if ($stored) { return (& $storedResult 'DE is limiting requests from this network; showing the stored copy' $rate.backoffUntil) }
        return (New-PantheonProfileResult -Ok $false -Problem 'DE recently refused a lookup from this network; Pantheon waits before asking again' -NextAllowedAt $rate.backoffUntil)
    }
    $lastForId = $(if ($rate.ids.ContainsKey($idHash)) { $rate.ids[$idHash] } else { [long]0 })
    $minAge = Get-PantheonProfileMinAgeMs
    # A retry's back-off (after no answer or a server error) is waited out like the hour.
    $retry = $(if ($rate.retries.ContainsKey($idHash)) { $rate.retries[$idHash] } else { $null })
    if ($retry -and $retry.at -gt $now) {
        # (perf pass 3) the page is told that what it gets is the copy stored before, and why
        if ($stored) { return (& $storedResult 'DE''s server did not answer the last lookup; Pantheon tries again later' $retry.at) }
        return (New-PantheonProfileResult -Ok $false -Problem 'DE''s server did not answer the last lookup; Pantheon tries again later' -NextAllowedAt $retry.at -RetryAt $retry.at)
    }
    if ($lastForId -gt 0 -and ($now - $lastForId) -lt $minAge) {
        if ($stored) { return (& $storedResult '' ($lastForId + $minAge)) }
        return (New-PantheonProfileResult -Ok $false -Problem 'This account was looked up less than an hour ago; try again later' -NextAllowedAt ($lastForId + $minAge))
    }
    $gap = Get-PantheonProfileGapMs
    if ($rate.lastAnyAt -gt 0 -and ($now - $rate.lastAnyAt) -lt $gap) {
        if ($stored) { return (& $storedResult '' ($rate.lastAnyAt + $gap)) }
        return (New-PantheonProfileResult -Ok $false -Problem 'Pantheon spaces lookups out; try again in a couple of minutes' -NextAllowedAt ($rate.lastAnyAt + $gap))
    }

    # The attempt counts whether or not it succeeds.
    $rate.ids[$idHash] = $now
    $rate.lastAnyAt = $now
    Save-PantheonProfileRateState -Settings $Settings -State $rate

    $fetched = Invoke-PantheonProfileFetch -Id $AccountId -Platform $Platform
    $bytes = $(if ($fetched.text) { [long]$script:ProfileUtf8.GetByteCount($fetched.text) } else { [long]0 })
    $network = ($fetched.url -ne 'file')
    # No answer or a server error: a retry with back-off (see the top). Any other answer ends a run of retries.
    $failedRun = $(if ($retry) { $retry.n } else { 0 })
    if ([int]$fetched.status -eq 0 -or ([int]$fetched.status -ge 500 -and [int]$fetched.status -le 599)) {
        $n = $failedRun + 1
        $what = $(if ([int]$fetched.status -eq 0) { 'DE did not answer (' + $fetched.problem + ')' } else { 'DE''s server had a problem (HTTP ' + $fetched.status + ')' })
        if ($n -le $script:ProfileRetryMax) {
            $wait = [long]([Math]::Max($minAge, (Get-PantheonProfileGapMs)) * [Math]::Pow(2, $n - 1))
            $rate.retries[$idHash] = @{ n = $n; at = $now + $wait }
            Save-PantheonProfileRateState -Settings $Settings -State $rate
            return (New-PantheonProfileResult -Ok $false -Problem ($what + '; Pantheon tries again later (retry ' + $n + ' of ' + $script:ProfileRetryMax + ')') -NextAllowedAt ($now + $wait) -RetryAt ($now + $wait) -Url $fetched.url -Status $fetched.status -Network $network)
        }
        if ($rate.retries.ContainsKey($idHash)) { $rate.retries.Remove($idHash) }
        Save-PantheonProfileRateState -Settings $Settings -State $rate
        return (New-PantheonProfileResult -Ok $false -Problem ($what + '; tried ' + ($script:ProfileRetryMax + 1) + ' times in a row, so Pantheon waits for the next usual lookup') -NextAllowedAt ($now + $minAge) -Url $fetched.url -Status $fetched.status -Network $network)
    }
    if ($rate.retries.ContainsKey($idHash)) { $rate.retries.Remove($idHash); Save-PantheonProfileRateState -Settings $Settings -State $rate }
    if ($fetched.status -eq 403 -or $fetched.status -eq 429) {
        $rate.backoffUntil = $now + $script:ProfileBackoffMs
        Save-PantheonProfileRateState -Settings $Settings -State $rate
        return (New-PantheonProfileResult -Ok $false -Problem ('DE is limiting requests from this network (HTTP ' + $fetched.status + '); Pantheon will not ask again for 6 hours') -NextAllowedAt $rate.backoffUntil -Url $fetched.url -Status $fetched.status -Network $network)
    }
    if ($fetched.status -ne 200) {
        return (New-PantheonProfileResult -Ok $false -Problem ('Could not get the profile (HTTP ' + $fetched.status + '): ' + $fetched.problem) -NextAllowedAt ($now + $minAge) -Url $fetched.url -Status $fetched.status -Network $network)
    }
    if (-not $fetched.text -or -not $fetched.text.Trim()) {
        return (New-PantheonProfileResult -Ok $false -Problem 'DE sent back nothing: the id is not known on that platform, or DE is limiting requests. Check the platform and try again in an hour' -NextAllowedAt ($now + $minAge) -Url $fetched.url -Status 200 -Network $network)
    }

    try { $norm = ConvertFrom-PantheonProfile -Text $fetched.text -ExpectedId $AccountId }
    catch { return (New-PantheonProfileResult -Ok $false -Problem ('No usable profile: ' + $_.Exception.Message) -Url $fetched.url -Bytes $bytes -Status 200 -Network $network) }

    $key = $norm.key
    $dir = Join-Path (Get-PantheonAccountsRoot -Settings $Settings) $key
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $record = [ordered]@{
        source      = 'de-profile'
        endpoint    = (Get-PantheonProfileEndpoint -Platform $Platform)
        platform    = $Platform
        playerId    = $AccountId
        fetchedAt   = $now
        masteryRank = $norm.masteryRank
        displayName   = $norm.displayName
        platformNames = @($norm.platformNames)
        clan        = $norm.clan
        loadout     = $norm.loadout
        equippedLooks = @($norm.equippedLooks)
        mastered    = @($norm.mastered)
        standing    = @($norm.standing)
        missions    = @($norm.missions)
        stats       = $norm.stats
    }
    $serializer = New-PantheonSerializer

    # (2026-12-23, the account import race) The account's files and the list written under the accounts' lock (after the
    # network call, never over it). Busy: refused with a reason, the reading not lost: the page may ask again.
    try {
        Invoke-PantheonAccountLocked -Settings $Settings -Do {
        # 1) The full pull, exactly as DE sent it (raw/de-profile-<unix ms>.json; the newest 3 are kept).
        $rawDir = Join-Path $dir 'raw'
        if (-not (Test-Path -LiteralPath $rawDir)) { New-Item -ItemType Directory -Path $rawDir -Force | Out-Null }
        [IO.File]::WriteAllText((Join-Path $rawDir ('de-profile-' + $now + '.json')), $fetched.text, $script:ProfileUtf8)
        @(Get-ChildItem -LiteralPath $rawDir -Filter 'de-profile-*.json' | Where-Object { $_.BaseName -match '^de-profile-\d+$' } |
            Sort-Object { [long]($_.BaseName.Substring(11)) } -Descending | Select-Object -Skip $script:ProfileRawKeep) | Remove-Item -Force

        # 2) The main profile for quick reference (source-de-profile.json; the merge reads this one).
        Write-PantheonJsonFile -Path (Join-Path $dir 'source-de-profile.json') -Json ($serializer.Serialize($record))
        # 3) (Plan 51) One copy a day of the lifetime numbers, for Janus's week, month and year.
        Save-PantheonProfileStatsCopy -Dir $dir -NowMs $now -Stats $norm.stats
        # 4) (Data convergence step 4) DE's lists per weapon, enemy, ability and scan, and one copy of them a day.
        if ($norm.lists) { try { Save-PantheonProfileLists -Dir $dir -NowMs $now -Lists $norm.lists } catch { Write-Host ("DE profile: its lists could not be kept (" + $_.Exception.Message + "); the rest of the reading was.") } }

        # 5) (2026-12-25) Its kills set against the last reading's, for the missions between the two.
        try { Add-PantheonKillCheckReading -Settings $Settings -Key $key -NowMs $now -Lists $norm.lists -Stats $norm.stats } catch { Write-Host ('Kill check: this reading was left out (' + $_.Exception.Message + ')') }

        # (2026-12-23) An account left half imported (its inventory there, no meta or no list entry) is put right first,
        # so it is not listed as a profile-only account (Repair-PantheonAccountEntry; nothing deleted).
        [void](Repair-PantheonAccountEntry -Settings $Settings -Key $key)
        # List the account even with no AlecaFrame snapshot.
        $accounts = @(Get-PantheonAccounts -Settings $Settings)
        # (after 0.1.92, Iris's reading of d741594e) a stand-in entry (its files could not be read) is no entry: the
        # profile's own takes its place
        $hit = @($accounts | Where-Object { $_.key -eq $key -and -not ($null -ne $_.PSObject.Properties['source'] -and [string]$_.source -eq 'unreadable') })
        if ($hit.Count -gt 0) {
            $entry = $hit[0]
            $entry | Add-Member -NotePropertyName profileAt -NotePropertyValue $now -Force
            $hasMr = $null -ne $entry.PSObject.Properties['mr']
            if (($null -ne $norm.masteryRank) -and (-not $hasMr -or $null -eq $entry.mr)) { $entry | Add-Member -NotePropertyName mr -NotePropertyValue $norm.masteryRank -Force }
            Save-PantheonAccountList -Settings $Settings -Accounts $accounts
            # (2026-12-19, data convergence step 1e) meta.json says when the profile was last read too, as accounts.json
            # does: before, only the list was updated and meta.json kept the profileAt of the last inventory import.
            $metaPath = Join-Path $dir 'meta.json'
            $metaNow = Read-PantheonJsonFile -Path $metaPath
            if ($metaNow) {
                $metaNow | Add-Member -NotePropertyName profileAt -NotePropertyValue $now -Force
                Write-PantheonJsonFile -Path $metaPath -Json ($metaNow | ConvertTo-Json -Depth 5)
            }
        } else {
            $name = 'Account (MR ' + $(if ($null -ne $norm.masteryRank) { $norm.masteryRank } else { '?' }) + ')'
            # (Iris's reading of 7a29fe62) a name the player gave the stand-in is kept, as an import keeps it
            $named = @($accounts | Where-Object { $_.key -eq $key -and $null -ne $_.PSObject.Properties['named'] -and $_.named -and $_.name }) | Select-Object -First 1
            if ($named) { $name = [string]$named.name }
            $meta = [ordered]@{ key = $key; name = $name; source = 'de-profile'; importedAt = $now; profileAt = $now; mr = $norm.masteryRank }
            if ($named) { $meta.named = $true }
            Save-PantheonAccountList -Settings $Settings -Accounts (@($accounts | Where-Object { $_.key -ne $key }) + @([pscustomobject]$meta))
        }
        }
    } catch {
        if (Test-PantheonAccountBusyError $_) { return (New-PantheonProfileResult -Ok $false -Problem 'Another import was being saved; ask again in a moment.' -Key $key -Url $fetched.url -Bytes $bytes -Status 200 -Network $network) }
        return (New-PantheonProfileResult -Ok $false -Problem ('The profile could not be saved: ' + $_.Exception.Message) -Key $key -Url $fetched.url -Bytes $bytes -Status 200 -Network $network)
    }

    return (New-PantheonProfileResult -Ok $true -Problem '' -Key $key -MasteryRank $norm.masteryRank -FetchedAt $now -NextAllowedAt ($now + $minAge) -Url $fetched.url -Bytes $bytes -Status 200 -Network $network)
}

Export-ModuleMember -Function ConvertTo-PantheonProfileLists, Save-PantheonProfileLists, Read-PantheonProfileListsDay, Save-PantheonProfileStatsCopy, Get-PantheonProfileStatsCopies, Import-PantheonProfile, ConvertFrom-PantheonProfile, Invoke-PantheonProfileFetch, Test-PantheonAccountId, Get-PantheonProfilePlatforms, Find-PantheonProfileSource
