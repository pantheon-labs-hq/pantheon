<#
.SYNOPSIS
    The checks of the player's own saved files when one of them is held open, damaged or lost, on made-up data only.
.DESCRIPTION
    One file for both runs: tools\Test-Pantheon.ps1 runs it in its 'account' block (Windows PowerShell 5.1), and
    tools/test-cloud.sh in its 'saved' step (PowerShell 7 on Linux). It writes one line a check, "ok   <name>" or
    "FAIL <name>", then "<n> checks, <m> failed". It opens no window, sends nothing, and writes only in a scratch folder
    under the temp folder, which it removes.
#>
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
foreach ($n in 'Goals', 'Views', 'Kairos', 'Alerts', 'Friends', 'Account', 'Ebisu', 'Trail', 'Cutout', 'KillCheck', 'Fusions', 'VendorPrices', 'RelicScreen', 'RivenScreen', 'Builds') { Import-Module (Join-Path $repo "helper/Pantheon.$n.psm1") -Force -DisableNameChecking }
$script:sfRun = 0; $script:sfBad = 0
function Test-Saved([string]$Name, [scriptblock]$Body) {
    $script:sfRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:sfBad++; Write-Output "FAIL $Name$said" }
}
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-saved-' + [guid]::NewGuid().ToString('N'))
$T = [long]1800000000000
try {
    $key = 'ab' * 32
    # Each store: how it adds the thing named by a number, and what it gives (the numbers, sorted). Its file is found by name.
    $friend = { param($N) '{"format":"PANACCT1","name":"Made' + $N + '","madeAt":' + $N + ',"game":"x","picks":["mods"],"data":{},"sum":"0123abcd"}' }
    $stores = @(
        @{ name = 'goals'; file = 'config/goals.json'
            add = { param($S, $N) $r = Save-PantheonGoal -Settings $S -Value ([pscustomobject]@{ id = "madegoal$N"; item = "/Lotus/Made/Item$N"; count = 1 }) -NowMs ($T + $N); if (-not $r.ok) { throw $r.error } }
            get = { param($S) (@(Get-PantheonGoals -Settings $S | ForEach-Object { $_.id -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'kairos'; file = 'config/kairos.json'
            add = { param($S, $N) $r = Save-PantheonKairosTask -Settings $S -Value ([pscustomobject]@{ id = "ownmadeup$N"; name = "Made $N"; period = 'day' }); if (-not $r.ok) { throw $r.error } }
            get = { param($S) (@((Get-PantheonKairos -Settings $S).custom | ForEach-Object { $_.id -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'reward calls'; file = "data/accounts/$key/reward-calls.json"
            add = { param($S, $N) $r = Set-PantheonRewardCall -Settings $S -Key $key -Window "made$N" -Item 'MiscItems|/Lotus/Made' -Call 'mission'; if (-not $r.ok) { throw $r.error } }
            get = { param($S) (@((Get-PantheonRewardCalls -Settings $S -Key $key).Keys | ForEach-Object { $_ -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'mission checks'; file = "data/accounts/$key/mission-checks-ok.json"
            add = { param($S, $N) $r = Set-PantheonMissionCheckOk -Settings $S -Key $key -Id "180000000000$N-180000000000$N" -Rule 'made-up' -Ok $true -NowMs $T; if (-not $r.ok) { throw $r.error } }
            get = { param($S) (@((Get-PantheonMissionChecksOk -Settings $S -Key $key).Keys | ForEach-Object { $_.Substring(12, 1) }) | Sort-Object) -join ' ' } }
        @{ name = 'friends'' files'; file = 'data/friends/friends.json'
            add = { param($S, $N) $r = Save-PantheonFriendFile -Settings $S -Text (& $friend $N) -NowMs ($T + $N); if (-not $r.ok) { throw $r.error } }
            get = { param($S) (@(Get-PantheonFriends -Settings $S | ForEach-Object { $_.name -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'alerts'; file = 'config/alerts.json'
            add = { param($S, $N) $was = @((Get-PantheonAlerts -Settings $S).picks.circuit); [void](Set-PantheonAlertPicks -Settings $S -Value ([pscustomobject]@{ circuit = @($was + "Made$N") })) }
            get = { param($S) (@((Get-PantheonAlerts -Settings $S).picks.circuit | ForEach-Object { $_ -replace '\D' }) | Sort-Object) -join ' ' } }
        # The shopping list and the hidden items are saved whole, as the page has them: a page that could not read them saves nothing.
        @{ name = 'shopping list'; file = "data/accounts/$key/ebisu-list.json"
            add = { param($S, $N) $was = @((Get-PantheonEbisuList -Settings $S -Key $key).items | ForEach-Object { [pscustomobject]$_ }); if (-not (Save-PantheonEbisuList -Settings $S -Key $key -Items @($was + [pscustomobject]@{ tag = 'Made'; name = "Made $N"; cost = 1 }) -NowMs $T)) { throw 'not saved' } }
            get = { param($S) (@((Get-PantheonEbisuList -Settings $S -Key $key).items | ForEach-Object { $_.name -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'hidden items'; file = "data/accounts/$key/ebisu-hidden.json"
            add = { param($S, $N) $was = @((Get-PantheonEbisuHidden -Settings $S -Key $key).items | ForEach-Object { [pscustomobject]$_ }); if (-not (Save-PantheonEbisuHidden -Settings $S -Key $key -Items @($was + [pscustomobject]@{ key = "made$N"; name = "Made $N" }) -Cats @() -NowMs $T)) { throw 'not saved' } }
            get = { param($S) (@((Get-PantheonEbisuHidden -Settings $S -Key $key).items | ForEach-Object { $_.key -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'kept maps'; file = 'data/trails/index.json'
            add = { param($S, $N)
                # (as Save-PantheonTrailRecord does with its row; the drawing around it needs Windows and is in Test-Pantheon.ps1)
                & (Get-Module Pantheon.Trail) { param($S, $N) $dir = Get-PantheonTrailFolder -Settings $S -Play; [void](New-Item -ItemType Directory -Path $dir -Force)
                    Save-PantheonTrailRows -Folder $dir -Rows (@([ordered]@{ startedAt = $N; name = 'Made' }) + @(Get-PantheonTrailRecords -Settings $S -Folder $dir -ToSave)) } $S $N }
            get = { param($S) (@(Get-PantheonTrailRecords -Settings $S | ForEach-Object { [string]$_.startedAt }) | Sort-Object) -join ' ' } }
        @{ name = 'look pictures'; file = "data/accounts/$key/looks/index.json"
            add = { param($S, $N) & (Get-Module Pantheon.Cutout) { param($P, $N, $T) Set-PantheonLookIndex -Path $P -Item "/Lotus/Made/Suit$N" -Config 0 -NowMs $T } (Join-Path $S.DataRoot "accounts/$key/looks/$("$N" * 20)-0.png") $N $T }
            get = { param($S) (@((& (Get-Module Pantheon.Cutout) { param($D) Get-PantheonLookIndex -Dir $D } (Join-Path $S.DataRoot "accounts/$key/looks")).Values | ForEach-Object { $_.item -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'vendor prices'; file = 'data/vendors/prices.json'
            add = { param($S, $N) $read = [pscustomobject]@{ found = $true; uncertain = $false; flags = @(); item = [pscustomobject]@{ name = "Made $N"; qty = 1; conf = 1 }; costs = @([pscustomobject]@{ currency = 'Credits'; amount = 5; uncertain = $false; why = @() }) }
                [void](Add-PantheonVendorPrice -Settings $S -Vendor 'Made' -Reading $read -AtMs ($T + $N)) }
            get = { param($S) (@(Get-PantheonVendorPrices -Settings $S | ForEach-Object { $_.item -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'purchase corrections'; file = 'data/vendors/corrections.json'
            add = { param($S, $N) $r = Set-PantheonPurchaseCorrection -Settings $S -Value ([pscustomobject]@{ at = $T + $N; item = "Made $N"; count = 1; costs = @([pscustomobject]@{ currency = 'Credits'; amount = 5 }) }); if (-not $r.ok) { throw $r.error } }
            get = { param($S) (@(Get-PantheonPurchaseCorrections -Settings $S | ForEach-Object { $_.item -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'rank-ups'' costs'; file = "data/accounts/$key/fusions.json"
            add = { param($S, $N) $was = [AppDomain]::CurrentDomain.GetData('Pantheon.PlayAccount'); [AppDomain]::CurrentDomain.SetData('Pantheon.PlayAccount', $key)
                try { [void](Save-PantheonFusions -Settings $S -Live @{ fusions = [Collections.ArrayList]@(@{ at = $T + $N; endo = $N }) }) } finally { [AppDomain]::CurrentDomain.SetData('Pantheon.PlayAccount', $was) } }
            get = { param($S) (@((& (Get-Module Pantheon.Fusions) { param($P) Read-PantheonOwnFile -Path $P -List } (Join-Path $S.DataRoot "accounts/$key/fusions.json")).items | ForEach-Object { [string]$_.endo }) | Sort-Object) -join ' ' } }
        # (loadouts.json: one of the files of Pantheon.Builds.psm1, which all go through the same two functions)
        @{ name = 'loadouts'; file = 'config/loadouts.json'
            add = { param($S, $N) $r = Save-PantheonLoadout -Settings $S -NowMs ($T + $N) -Value ([pscustomobject]@{ id = "madeupid$N"; name = "Made $N"; slots = [pscustomobject]@{ frame = [pscustomobject]@{ type = '/Lotus/Made/Up' } } }); if (-not $r.ok) { throw $r.error } }
            get = { param($S) (@(Get-PantheonLoadouts -Settings $S | ForEach-Object { $_.name -replace '\D' }) | Sort-Object) -join ' ' } }
        @{ name = 'kill check'; file = "data/accounts/$key/kill-check.json"
            add = { param($S, $N) & (Get-Module Pantheon.KillCheck) { param($P, $N, $T) $d = Read-PantheonKillCheck -Path $P; $d.games["made$N"] = [ordered]@{ kills = 1; exact = $true; own = $false; at = $T; to = $T }; Save-PantheonKillCheck -Path $P -Doc $d } (Join-Path $S.DataRoot "accounts/$key/kill-check.json") $N $T }
            get = { param($S) (@((& (Get-Module Pantheon.KillCheck) { param($P) Read-PantheonKillCheck -Path $P } (Join-Path $S.DataRoot "accounts/$key/kill-check.json")).games.Keys | ForEach-Object { $_ -replace '\D' }) | Sort-Object) -join ' ' } }
    )
    foreach ($st in $stores) {
        $name = $st.name; $root = Join-Path $scratch ($name -replace '\W')
        $set = [pscustomobject]@{ DataRoot = (Join-Path $root 'data'); ConfigRoot = (Join-Path $root 'config') }
        foreach ($d in $set.ConfigRoot, (Join-Path $set.DataRoot "accounts/$key")) { [void](New-Item -ItemType Directory -Path $d -Force) }
        if ($name -eq 'look pictures') { [void](New-Item -ItemType Directory -Path (Join-Path $set.DataRoot "accounts/$key/looks") -Force) }
        if ($name -in 'goals', 'kairos', 'alerts', 'friends'' files', 'kept maps') { Remove-Item -LiteralPath (Join-Path $set.DataRoot 'accounts') -Recurse -Force }   # no account: the old place
        $file = Join-Path $root $st.file
        foreach ($i in 1, 2, 3) { & $st.add $set $i }
        Test-Saved "${name}: three saved are three kept" { (& $st.get $set) -eq '1 2 3' }
        # Held by another program (a backup, a virus scan) while the page saves a fourth.
        $lock = [IO.File]::Open($file, 'Open', 'ReadWrite', 'None'); $refused = ''
        try { try { & $st.add $set 4 } catch { $refused = $_.Exception.Message } } finally { $lock.Dispose() }
        Test-Saved "${name}: a save while another program holds the file is refused in plain words" { $refused -like 'PantheonFileHeld: *' }
        Test-Saved "${name}: and the newest one is still there after it" { (& $st.get $set) -eq '1 2 3' }
        # Held for a moment only: the save waits it out, and is not made from the copy before.
        # (The one who lets go is already running when the file is taken: started after, it once took 11.8 s to begin, and the
        # save rightly gave up; its error then ended the whole run, so it is kept for the check now.)
        $held = [hashtable]::Synchronized(@{ file = $null; ready = (New-Object Threading.ManualResetEvent($false)); go = (New-Object Threading.ManualResetEvent($false)) }); $late = ''
        $timer = [powershell]::Create().AddScript({ param($H) [void]$H.ready.Set(); [void]$H.go.WaitOne(60000); [Threading.Thread]::Sleep(60); if ($H.file) { $H.file.Dispose() } }).AddArgument($held); $run = $timer.BeginInvoke()
        try {
            [void]$held.ready.WaitOne(60000)
            $held.file = [IO.File]::Open($file, 'Open', 'ReadWrite', 'None'); [void]$held.go.Set()
            try { & $st.add $set 4 } catch { $late = $_.Exception.Message }
        } finally { [void]$held.go.Set(); [void]$timer.EndInvoke($run); $timer.Dispose(); $held.ready.Dispose(); $held.go.Dispose() }
        Test-Saved "${name}: a save while the file is held for a moment loses nothing" { if ($late) { throw $late }; (& $st.get $set) -eq '1 2 3 4' }
        & $st.add $set 5
        Test-Saved "${name}: let go, the next save works" { (& $st.get $set) -eq '1 2 3 4 5' }
        # The file filled with zeros (a power cut): the copy before the last save.
        [IO.File]::WriteAllBytes($file, (New-Object byte[] 300))
        Test-Saved "${name}: a damaged file gives the copy before it" { (& $st.get $set) -eq '1 2 3 4' }
        # Both damaged: a save starts afresh, and what was there is kept aside.
        [IO.File]::WriteAllText($file, '{ "cut sho'); [IO.File]::WriteAllText($file + '.prev', '{ "cut before')
        & $st.add $set 6
        $aside = @(Get-ChildItem -LiteralPath (Split-Path $file) -Filter ((Split-Path -Leaf $file) + '.unreadable-*'))
        Test-Saved "${name}: with both damaged the next save starts afresh and keeps the damaged files aside" {
            (& $st.get $set) -eq '6' -and ((@($aside | ForEach-Object { [IO.File]::ReadAllText($_.FullName) }) | Sort-Object) -join '|') -eq '{ "cut before|{ "cut sho' }
    }

    # The benches (Operator, Railjack, Focus) share one file: left empty by a power cut, the copy before it counts, so a
    # save of one bench doesn't lose the others.
    $set = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'benches/data'); ConfigRoot = (Join-Path $scratch 'benches/config') }
    $bench = { param($Prism) $r = Save-PantheonBench -Settings $set -Bench 'operator' -NowMs $T -Value ([pscustomobject]@{ prism = $Prism }); if (-not $r.ok) { throw $r.error } }
    foreach ($p in 'Made One', 'Made Two') { & $bench $p }
    $file = Get-ChildItem -LiteralPath $set.ConfigRoot -Recurse -Filter 'benches.json' | Select-Object -First 1
    [IO.File]::WriteAllText($file.FullName, '')
    Test-Saved 'benches: an empty file gives the copy before it' { $o = (Get-PantheonBenches -Settings $set).operator; $o -and $o.prism -eq 'Made One' }
    $r = Save-PantheonBench -Settings $set -Bench 'focus' -NowMs $T -Value ([pscustomobject]@{ plans = [pscustomobject]@{}; count = $true })
    Test-Saved 'benches: and a save of another bench keeps it' { $b = Get-PantheonBenches -Settings $set; $r.ok -and $b.operator -and $b.operator.prism -eq 'Made One' -and $b.focus.count }

    # Damaged again and again: the newest four copies kept aside stay, and nothing else goes.
    $many = Join-Path $scratch 'many/list.json'; [void](New-Item -ItemType Directory -Path (Split-Path $many) -Force)
    foreach ($n in 'list.json.unreadable-mine', 'other.json.unreadable-1', 'list.json') { [IO.File]::WriteAllText((Join-Path (Split-Path $many) $n), 'x') }
    foreach ($n in 5, 40, 300, 2000, 10000) { [IO.File]::WriteAllText("$many.unreadable-$n", 'x') }
    & (Get-Module Pantheon.Goals) { param($P) Limit-PantheonAsideFiles -Path $P } $many
    Test-Saved 'damaged copies: the newest four of a list stay, other files are left alone' {
        (@(Get-ChildItem -LiteralPath (Split-Path $many) -Name | Sort-Object) -join ' ') -eq 'list.json list.json.unreadable-10000 list.json.unreadable-2000 list.json.unreadable-300 list.json.unreadable-40 list.json.unreadable-mine other.json.unreadable-1' }

    # The word lists the relic and Riven readers keep for a game build: one cut short is not taken for a list.
    $word = Join-Path $scratch 'readers'; [void](New-Item -ItemType Directory -Path $word -Force)
    $whole = '{"names":["Made"]}'; $lists = @(foreach ($k in 'relic', 'riven') {
            $f = Join-Path $word "$k-made.json"
            foreach ($t in $whole, $whole.Substring(0, 9), '') { [IO.File]::WriteAllText($f, $t); $(if ($k -eq 'relic') { Get-PantheonRelicTables -CachePath $f } else { Get-PantheonRivenTables -CachePath $f }) } })
    Test-Saved 'the screen readers'' word lists: a whole one is used, one cut short is not (it is made again)' { ($lists -join '|') -ceq "$whole|||$whole||" }

    # --- The account import, when a log of its own is damaged ---
    $account = Get-Module Pantheon.Account
    if (-not ('System.Web.Script.Serialization.JavaScriptSerializer' -as [type])) { try { Add-Type -AssemblyName System.Web.Extensions } catch { } }
    if (-not ('System.Web.Script.Serialization.JavaScriptSerializer' -as [type])) {
        # PowerShell 7 has no JavaScriptSerializer: a stand-in with the two calls the import makes.
        Add-Type -TypeDefinition @'
using System; using System.Collections; using System.Collections.Generic; using System.Text.Json;
public class MadeSerializer {
    static object Of(JsonElement e) {
        switch (e.ValueKind) {
            case JsonValueKind.Object: var d = new Dictionary<string, object>(); foreach (var p in e.EnumerateObject()) d[p.Name] = Of(p.Value); return d;
            case JsonValueKind.Array: var l = new List<object>(); foreach (var x in e.EnumerateArray()) l.Add(Of(x)); return l.ToArray();
            case JsonValueKind.String: return e.GetString();
            case JsonValueKind.Number: int i; if (e.TryGetInt32(out i)) return i; long n; if (e.TryGetInt64(out n)) return n; return e.GetDecimal();
            case JsonValueKind.True: return true; case JsonValueKind.False: return false; default: return null;
        }
    }
    static object Plain(object o) {
        var ps = o as System.Management.Automation.PSObject; if (ps != null) o = ps.BaseObject;
        if (o is string || o == null) return o;
        var d = o as IDictionary; if (d != null) { var r = new Dictionary<string, object>(); foreach (DictionaryEntry k in d) r[k.Key.ToString()] = Plain(k.Value); return r; }
        var l = o as IEnumerable; if (l != null) { var r = new List<object>(); foreach (var x in l) r.Add(Plain(x)); return r; }
        return o;
    }
    public object DeserializeObject(string s) { using (var doc = JsonDocument.Parse(s)) return Of(doc.RootElement); }
    public string Serialize(object o) { return JsonSerializer.Serialize(Plain(o)); }
}
'@
        & $account { function script:New-PantheonSerializer { return (New-Object MadeSerializer) } }
    }
    $set = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'import/data'); ConfigRoot = (Join-Path $scratch 'import/config') }
    $inventory = { param([int]$Iron, [int]$Fed, [int]$Applied)
        ConvertTo-Json -Depth 8 -Compress -InputObject ([ordered]@{ Created = @{ '$date' = @{ '$numberLong' = '1500000000000' } }; PlayerLevel = 5
            Suits = @(@{ ItemType = '/Lotus/Made/Suit'; ItemId = @{ '$oid' = 'a' * 24 }; XP = 1 }); XPInfo = @(@{ ItemType = '/Lotus/Made/Suit'; XP = 1 })
            MiscItems = @(@{ ItemType = '/Lotus/Made/Iron'; ItemCount = $Iron })
            InfestedFoundry = @{ Resources = @(@{ ItemType = '/Lotus/Made/Bile'; Count = $Fed }); InvigorationsApplied = $Applied } }) }
    $r1 = Import-PantheonInventory -Settings $set -Text (& $inventory 100 10 1) -Source 'json' -SourceTime $T
    $r2 = Import-PantheonInventory -Settings $set -Text (& $inventory 90 20 2) -Source 'json' -SourceTime ($T + 1000)
    $r3 = Import-PantheonInventory -Settings $set -Text (& $inventory 80 30 3) -Source 'json' -SourceTime ($T + 2000)
    $dir = Join-Path $set.DataRoot "accounts/$($r1.key)"
    Test-Saved 'import: the infusion and feeding logs are written' { $r1.ok -and $r2.ok -and $r3.ok -and @(Get-Content -Raw (Join-Path $dir 'infusions.json') | ConvertFrom-Json | ForEach-Object { $_ }).Count -eq 2 -and @(Get-Content -Raw (Join-Path $dir 'feedings.json') | ConvertFrom-Json | ForEach-Object { $_ }).Count -eq 2 }
    foreach ($f in 'infusions.json', 'feedings.json') { [IO.File]::WriteAllBytes((Join-Path $dir $f), (New-Object byte[] 200)) }
    $r4 = Import-PantheonInventory -Settings $set -Text (& $inventory 70 40 4) -Source 'json' -SourceTime ($T + 3000)
    Test-Saved 'import: a damaged infusion or feeding log does not stop the import' { if (-not $r4.ok) { throw $r4.problem }; $true }
    Test-Saved 'import: each goes on from the copy before it, and the damaged file is kept aside' {
        @(Get-Content -Raw (Join-Path $dir 'infusions.json') | ConvertFrom-Json | ForEach-Object { $_ }).Count -eq 2 -and @(Get-Content -Raw (Join-Path $dir 'feedings.json') | ConvertFrom-Json | ForEach-Object { $_ }).Count -eq 2 -and
        @(Get-ChildItem -LiteralPath $dir -Filter '*.unreadable-*').Count -eq 2 }
    [IO.File]::WriteAllBytes((Join-Path $dir 'summary.json'), (New-Object byte[] 200))
    $r5 = Import-PantheonInventory -Settings $set -Text (& $inventory 60 40 4) -Source 'json' -SourceTime ($T + 4000)
    $newest = Get-ChildItem -LiteralPath (Join-Path $dir 'history') -Filter '*.json' | Sort-Object { [long]$_.BaseName } | Select-Object -Last 1
    $rec = Get-Content -Raw -LiteralPath $newest.FullName | ConvertFrom-Json
    Test-Saved 'import: a damaged summary is compared with the copy before it, not taken for a first import' {
        $r5.ok -and -not $rec.first -and (@($rec.changes.'MiscItems|/Lotus/Made/Iron') -join '>') -eq '80>60' }

    # --- Mitra's friend list and own card (Pantheon.Social.psm1): damaged is not the same as none ---
    if ($PSVersionTable.PSVersion.Major -le 5) {   # (that module reads JSON with a part of Windows' own .NET)
    Import-Module (Join-Path $repo 'helper/Pantheon.Social.psm1') -DisableNameChecking
    $soc = [pscustomobject]@{ DataRoot = (Join-Path $scratch 'social/data'); ConfigRoot = (Join-Path $scratch 'social/config') }
    $list = { param($Names) '{"v":1,"list":[' + (@($Names | ForEach-Object { '{"id":"' + $_ + '","state":"friend"}' }) -join ',') + ']}' }
    Test-Saved 'friend list: none yet is not damaged' { -not (Test-PantheonSocialDocDamaged -Settings $soc -Name 'contacts') }
    foreach ($names in @('a'), @('a', 'b'), @('a', 'b', 'c')) { [void](Save-PantheonSocialDoc -Settings $soc -Name 'contacts' -Text (& $list $names)) }
    $at = Join-Path (Get-PantheonSocialRoot -Settings $soc) 'contacts.json'; $dir = Split-Path -Parent $at
    [IO.File]::WriteAllBytes($at, (New-Object byte[] 300))
    Test-Saved 'friend list: one damaged copy, the copy from before is read' { (Read-PantheonSocialDoc -Settings $soc -Name 'contacts') -eq (& $list @('a', 'b')) -and -not (Test-PantheonSocialDocDamaged -Settings $soc -Name 'contacts') }
    [void](Save-PantheonSocialDoc -Settings $soc -Name 'contacts' -Text (& $list @('a', 'b', 'd')))
    Test-Saved 'friend list: the next save keeps the damaged copy aside, and the good one stays the copy from before' {
        [IO.File]::ReadAllText($at) -eq (& $list @('a', 'b', 'd')) -and [IO.File]::ReadAllText($at + '.prev') -eq (& $list @('a', 'b')) -and @(Get-ChildItem -LiteralPath $dir -Filter 'contacts.json.unreadable-*').Count -eq 1 }
    foreach ($f in $at, ($at + '.prev')) { [IO.File]::WriteAllBytes($f, (New-Object byte[] 300)) }
    Test-Saved 'friend list: both copies damaged is told as damaged' { $null -eq (Read-PantheonSocialDoc -Settings $soc -Name 'contacts') -and (Test-PantheonSocialDocDamaged -Settings $soc -Name 'contacts') }
    [void](Save-PantheonSocialDoc -Settings $soc -Name 'contacts' -Text (& $list @('e')))
    Test-Saved 'friend list: a fresh one leaves both damaged copies aside' { [IO.File]::ReadAllText($at) -eq (& $list @('e')) -and @(Get-ChildItem -LiteralPath $dir -Filter 'contacts.json.unreadable-*').Count -eq 3 -and -not (Test-PantheonSocialDocDamaged -Settings $soc -Name 'contacts') }
    }

    # --- A change of a file's shape (Pantheon.Migrate.psm1) cut off half way by a power cut ---
    # The run in a process of its own that ends in the middle: nothing after it is written, as when the power goes.
    $cfg = Join-Path $scratch 'move/config'; $data = Join-Path $scratch 'move/data'
    foreach ($d in $cfg, $data) { [void](New-Item -ItemType Directory -Path $d -Force) }
    $made = Join-Path $cfg 'builds.json'; [IO.File]::WriteAllText($made, 'good')
    $script = Join-Path $scratch 'move/cut.ps1'
    [IO.File]::WriteAllText($script, @'
param([string]$Module, [string]$Config, [string]$Data)
Import-Module $Module -DisableNameChecking
$cut = @(@{ id = '0001'; what = 'made up'; files = @('builds.json', 'new.json'); store = 'builds.json'; to = 2; run = { param($Ctx)
    [IO.File]::WriteAllText((& $Ctx.Path 'builds.json'), 'half'); [IO.File]::WriteAllText((& $Ctx.Path 'new.json'), 'half'); [Environment]::Exit(7) } })
[void](Invoke-PantheonMigrations -ConfigRoot $Config -DataRoot $Data -Migrations $cut)
'@)
    $module = Join-Path $repo 'helper/Pantheon.Migrate.psm1'
    & ([Diagnostics.Process]::GetCurrentProcess().MainModule.FileName) -NoProfile -ExecutionPolicy Bypass -File $script $module $cfg $data | Out-Null
    $left = [IO.File]::ReadAllText($made)
    Import-Module $module -Force -DisableNameChecking
    $found = [hashtable]::Synchronized(@{ was = ''; other = $true })
    $whole = @(@{ id = '0001'; what = 'made up'; files = @('builds.json', 'new.json'); store = 'builds.json'; to = 2; run = { param($Ctx)
        $found.was = [IO.File]::ReadAllText((& $Ctx.Path 'builds.json')); $found.other = [IO.File]::Exists((& $Ctx.Path 'new.json')); [IO.File]::WriteAllText((& $Ctx.Path 'builds.json'), $found.was + ' moved') }.GetNewClosure() })
    $m1 = Invoke-PantheonMigrations -ConfigRoot $cfg -DataRoot $data -Migrations $whole
    Test-Saved 'migration: one cut off half way starts again from the files as they were' { $left -eq 'half' -and $m1.ran.Count -eq 1 -and $found.was -eq 'good' -and -not $found.other -and [IO.File]::ReadAllText($made) -eq 'good moved' }
    $m2 = Invoke-PantheonMigrations -ConfigRoot $cfg -DataRoot $data -Migrations $whole
    $copies = Join-Path $data 'backups/migrations/0001'
    Test-Saved 'migration: done, it is not run again; its copy stays and its mark is gone' { @($m2.ran).Count -eq 0 -and [IO.File]::ReadAllText((Join-Path $copies 'builds.json')) -eq 'good' -and @(Get-ChildItem -LiteralPath $copies).Count -eq 1 }
} finally { if (Test-Path -LiteralPath $scratch) { Remove-Item -LiteralPath $scratch -Recurse -Force } }
Write-Output "$($script:sfRun) checks, $($script:sfBad) failed"
exit [int][bool]$script:sfBad
