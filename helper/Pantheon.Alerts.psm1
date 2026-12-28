# Pantheon alerts (2026-12-25): the player's own picks of Arbitrations, Steel Path rotations and vendor items, and
# telling them when one comes up. Windows PowerShell 5.1.
#
# What it keeps: %APPDATA%\Pantheon\alerts.json (or PANTHEON_CONFIG), with a .prev copy: the picks and which alerts were
# already given. Nothing is picked at first, and with nothing picked nothing here runs.
# What it reads: the world state and browse.wf's two schedule files the helper already keeps, the wiki's report of
# Acrithis's picks where Ebisu kept one, and ExportRegions.json for the names of places. The schedule files are fetched
# only as Pantheon.Schedules does it (once a week). No other request is made, and the friends relay is never asked.
# How: a background runspace works out what comes up in the next 26 hours (app/js/engine/alert-picks.js, the page's own
# rules, in Windows' JavaScript engine) when the picks or the world changed, else every 6 hours. In between, every 30 s,
# only times are compared.
# Where it tells: a Windows notification from the tray icon, Pantheon's own bell, and, when ticked, the phone (Kairos's
# phone alerts). The first two wait while a mission is played, so nothing covers the game; what ended meanwhile is not told.
# (2026-12-25) New update and hotfix notes (Huginn's checkbox, off by default) are told the same way, once each; the
# helper hands them over ready made (Pantheon.News' Get-PantheonNewsAlerts), with or without picks.
# What it refuses: a pick that is not in the shape below, a file it cannot read (the .prev copy, then no picks).

Set-StrictMode -Version 2.0
Import-Module (Join-Path $PSScriptRoot 'Pantheon.FilePlace.psm1')   # Read- and Save-PantheonOwnFile: a list read and saved whole

$script:AlertUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:AlertKeyPattern = '^[A-Za-z0-9:_/.-]{3,300}$'
$script:AlertSentKeepMs = 30L * 86400000
$script:AlertEveryMs = 30000L            # how often times are compared
$script:AlertListMaxMs = 6L * 3600000    # how old the worked-out list may be
$script:AlertHorizonHours = 26
$script:AlertRetryMs = 10L * 60000       # after a failed working-out
$script:AlertFetchRetryMs = 3600000L     # after a failed fetch of the schedules
$script:AlertJobMaxMs = 120000L          # a job that has not ended by then is left behind
$script:AlertShortestMs = 5L * 60000     # an Arbitration with less than this left is not worth telling
$script:AlertEngineFiles = @('vocab', 'time', 'format', 'damage', 'codex', 'kairos', 'owned', 'shops', 'rotations', 'world-tabs', 'alert-picks')
$script:AlertKept = $null                # the file as last read: @{ stamp; state }

function Get-PantheonAlertProp {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [System.Collections.IDictionary]) { return $Object[$Name] }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function Get-PantheonAlertsPath { param($Settings) return (Join-Path $Settings.ConfigRoot 'alerts.json') }

function Select-PantheonAlertTexts {
    # The texts of a list that match Pattern, each once, at most Max.
    param($Values, [string]$Pattern, [int]$Max)
    $out = New-Object System.Collections.Generic.List[string]
    foreach ($v in @($Values)) { if ($v -is [string] -and $v -cmatch $Pattern -and -not $out.Contains($v) -and $out.Count -lt $Max) { $out.Add($v) } }
    return , $out.ToArray()
}

function ConvertTo-PantheonAlertTurn {
    # A place in a shop's own loop, checked (see app/js/engine/alert-picks.js), or $null.
    param($Value)
    $shop = Get-PantheonAlertProp $Value 'shop'; $kind = [string](Get-PantheonAlertProp $Value 'kind')
    if ($shop -isnot [string] -or $shop -notmatch '^[^\x00-\x1f]{1,80}$') { return $null }
    $whole = { param($name, $min, $max) $n = 0; $v = Get-PantheonAlertProp $Value $name; if ([int]::TryParse([string]$v, [ref]$n) -and $n -ge $min -and $n -le $max) { $n } else { -1 } }
    $index = & $whole 'index' 0 200
    if ($kind -ceq 'steelpath' -and $index -ge 0 -and $index -le 7) { return [ordered]@{ shop = $shop; kind = $kind; index = $index } }
    if ($kind -ceq 'weekloop') {
        $anchor = [string](Get-PantheonAlertProp $Value 'anchor'); $days = & $whole 'days' 1 400; $count = & $whole 'count' 1 200
        if ($index -ge 0 -and $days -gt 0 -and $count -gt 0 -and $anchor -match '^\d{4}-\d{2}-\d{2}$') { return [ordered]@{ shop = $shop; kind = $kind; anchor = $anchor; days = $days; count = $count; index = $index } }
        return $null
    }
    if ($kind -ceq 'acrithis' -or $kind -ceq 'event') {
        $match = Get-PantheonAlertProp $Value 'match'
        if ($match -is [string] -and $match -match '^[^\x00-\x1f]{1,200}$') { return [ordered]@{ shop = $shop; kind = $kind; match = $match } }
    }
    return $null
}

function ConvertTo-PantheonAlertPicks {
    # The picks, checked: everything that is not one is left out. $null gives the empty picks.
    param($Value)
    $words = '^[A-Za-z0-9 &''.-]{2,60}$'
    $arb = Get-PantheonAlertProp $Value 'arb'
    $lead = 10; $n = 0
    if ([int]::TryParse([string](Get-PantheonAlertProp $Value 'lead'), [ref]$n) -and @(0, 5, 10, 15, 30) -contains $n) { $lead = $n }
    $items = New-Object System.Collections.ArrayList; $names = @{}
    foreach ($i in @(Get-PantheonAlertProp $Value 'items')) {
        $name = Get-PantheonAlertProp $i 'name'
        if ($name -isnot [string]) { continue }
        $name = $name.Trim()
        if ($name -notmatch '^[^\x00-\x1f]{1,120}$' -or $names.ContainsKey($name) -or $items.Count -ge 60) { continue }
        $names[$name] = $true
        $turns = New-Object System.Collections.ArrayList
        foreach ($t in @(Get-PantheonAlertProp $i 'turns')) { $c = ConvertTo-PantheonAlertTurn -Value $t; if ($c -and $turns.Count -lt 6) { [void]$turns.Add($c) } }
        [void]$items.Add([ordered]@{ name = $name; ids = (Select-PantheonAlertTexts -Values (Get-PantheonAlertProp $i 'ids') -Pattern '^/Lotus/[A-Za-z0-9_/]{1,200}$' -Max 40); turns = $turns.ToArray() })
    }
    return [ordered]@{
        pc = ((Get-PantheonAlertProp $Value 'pc') -ne $false); phone = ((Get-PantheonAlertProp $Value 'phone') -eq $true); lead = $lead
        arb = [ordered]@{ tiers = (Select-PantheonAlertTexts -Values (Get-PantheonAlertProp $arb 'tiers') -Pattern '^[SABCDF]$' -Max 6)
            missions = (Select-PantheonAlertTexts -Values (Get-PantheonAlertProp $arb 'missions') -Pattern $words -Max 40)
            nodes = (Select-PantheonAlertTexts -Values (Get-PantheonAlertProp $arb 'nodes') -Pattern '^[A-Za-z]{3,20}Node\d{1,4}$' -Max 60) }
        incursions = (Select-PantheonAlertTexts -Values (Get-PantheonAlertProp $Value 'incursions') -Pattern $words -Max 40)
        circuit = (Select-PantheonAlertTexts -Values (Get-PantheonAlertProp $Value 'circuit') -Pattern $words -Max 60)
        items = $items.ToArray()
        # (2026-12-28) Radio lines, by what they are about or who speaks. Told by Pantheon.Radio.psm1 as they come, in the
        # mission; nothing here waits for them, so Get-PantheonAlertNeeds leaves them out.
        lines = (Select-PantheonAlertTexts -Values (Get-PantheonAlertProp $Value 'lines') -Pattern '^(topic|who):[A-Za-z0-9 ''.-]{2,40}$' -Max 100)
    }
}

function Get-PantheonAlertNeeds {
    # What the picks need: @{ schedule; world; any }.
    param($Picks)
    $schedule = [bool](@($Picks.arb.tiers).Count -or @($Picks.arb.nodes).Count -or @($Picks.incursions).Count)
    $world = [bool](@($Picks.circuit).Count -or @($Picks.items).Count)
    return @{ schedule = $schedule; world = $world; any = ($schedule -or $world) }
}

function Get-PantheonAlerts {
    # The kept file: @{ picks; sent = @{ "pc:<key>" or "phone:<key>" = ms } }. Read again only when the file changed.
    param($Settings)
    $path = Get-PantheonAlertsPath -Settings $Settings
    $stamp = $path
    foreach ($candidate in @($path, ($path + '.prev'))) { $fi = New-Object System.IO.FileInfo($candidate); if ($fi.Exists) { $stamp += '|' + $fi.Length + '|' + $fi.LastWriteTimeUtc.Ticks } }
    if ($script:AlertKept -and $script:AlertKept.stamp -ceq $stamp) { return $script:AlertKept.state }
    $state = $null
    $data = Read-PantheonOwnFile -Path $path -Needs 'picks'
    # Held by another program: what this run last read, and nothing kept from the older copy.
    $held = Test-PantheonOwnFileHeld -Path $path
    if ($held -and $script:AlertKept -and $script:AlertKept.path -ceq $path) { return $script:AlertKept.state }
    if ($data) {
        $sent = @{}
        $kept = Get-PantheonAlertProp $data 'sent'
        if ($kept -is [System.Management.Automation.PSCustomObject]) {
            foreach ($p in @($kept.PSObject.Properties | Select-Object -First 600)) { $ms = 0L; if ($p.Name -match $script:AlertKeyPattern -and [long]::TryParse([string]$p.Value, [ref]$ms) -and $ms -gt 0) { $sent[$p.Name] = $ms } }
        }
        $state = @{ picks = (ConvertTo-PantheonAlertPicks -Value (Get-PantheonAlertProp $data 'picks')); sent = $sent }
    }
    if (-not $state) { $state = @{ picks = (ConvertTo-PantheonAlertPicks -Value $null); sent = @{} } }
    if (-not $held) { $script:AlertKept = @{ stamp = $stamp; path = $path; state = $state } }
    return $state
}

function Save-PantheonAlerts {
    param($Settings, $Picks, [hashtable]$Sent)
    $path = Get-PantheonAlertsPath -Settings $Settings
    if (-not (Test-Path -LiteralPath $Settings.ConfigRoot)) { [void](New-Item -ItemType Directory -Path $Settings.ConfigRoot -Force) }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; picks = $Picks; sent = $Sent }) -Depth 8
    Save-PantheonOwnFile -Path $path -Json $json
    $script:AlertKept = $null
}

function Set-PantheonAlertPicks {
    # Keeps the picks (the whole of them, checked). Returns them as kept.
    param($Settings, $Value)
    $picks = ConvertTo-PantheonAlertPicks -Value $Value
    Save-PantheonAlerts -Settings $Settings -Picks $picks -Sent (Get-PantheonAlerts -Settings $Settings).sent
    return $picks
}

function Add-PantheonAlertsSent {
    # Remembers alerts as given (Marks: "pc:<key>", "phone:<key>"); forgets those older than 30 days and all but the
    # newest 400.
    param($Settings, [string[]]$Marks, [long]$NowMs)
    $state = Get-PantheonAlerts -Settings $Settings
    $all = @{}; foreach ($k in $state.sent.Keys) { $all[$k] = $state.sent[$k] }
    foreach ($m in $Marks) { $all[$m] = $NowMs; $state.sent[$m] = $NowMs }   # (in what is held too: a save refused just now tells nothing twice)
    $keep = @{}
    foreach ($e in @($all.GetEnumerator() | Where-Object { ($NowMs - [long]$_.Value) -lt $script:AlertSentKeepMs } | Sort-Object -Property Value -Descending | Select-Object -First 400)) { $keep[$e.Key] = [long]$e.Value }
    Save-PantheonAlerts -Settings $Settings -Picks $state.picks -Sent $keep
}

function Get-PantheonAlertsUpcoming {
    # What is picked and comes up within the horizon, soonest first: @{ list = @(@{ key; kind; text; from; to; at });
    # problem }. Runs in the background runspace. -View: the world view, or $null to read the kept world state.
    # -Fetch: the schedule files may be fetched when they are missing or a week old.
    param([string]$AppRoot, [string]$DataRoot, $Picks, $View, [string]$RawDir, [long]$NowMs, [bool]$Fetch)
    # Its partners are loaded here, so that the helper's own thread does without them.
    foreach ($m in 'Kairos', 'Schedules', 'Watch') { Import-Module (Join-Path $PSScriptRoot "Pantheon.$m.psm1") -DisableNameChecking }
    $needs = Get-PantheonAlertNeeds -Picks $Picks
    $set = [pscustomobject]@{ DataRoot = $DataRoot }
    $problem = ''; $arbs = @(); $incs = @(); $nodes = '{}'; $world = 'null'; $acrithis = ''
    if ($needs.schedule) {
        if ($Fetch) { foreach ($k in 'arbitrations', 'incursions') { $r = Update-PantheonSchedule -Settings $set -Key $k -NowMs $NowMs; if ($r.problem -and -not $problem) { $problem = [string]$r.problem } } }
        $sec = [long][Math]::Floor($NowMs / 1000)
        $arbs = @(Get-PantheonScheduleRows -Settings $set -Key 'arbitrations' -FromSec ($sec - ($sec % 3600)) -Count ($script:AlertHorizonHours + 1) | ForEach-Object { [ordered]@{ from = [long]$_.at; to = [long]$_.at + 3600000; node = [string]$_.nodes[0] } })
        $incs = @(Get-PantheonScheduleRows -Settings $set -Key 'incursions' -FromSec ($sec - ($sec % 86400)) -Count 3 | ForEach-Object { [ordered]@{ from = [long]$_.at; to = [long]$_.at + 86400000; nodes = @($_.nodes) } })
        if (-not $arbs.Count -and -not $incs.Count -and -not $problem) { $problem = 'The Arbitration schedule is not here yet' }
        $regions = $(if ($RawDir) { Join-Path $RawDir 'ExportRegions.json' } else { '' })
        if ($regions -and [System.IO.File]::Exists($regions)) { $nodes = [System.IO.File]::ReadAllText($regions, $script:AlertUtf8) }
    }
    if ($needs.world) {
        if (-not $View) { $View = Get-PantheonWorldView -Path (Join-Path $DataRoot 'cache/worldstate.json') }
        if ($View) {
            $part = [ordered]@{}
            # Windows PowerShell writes a call that gave nothing as {}, not null, and one event alone as no list: both said here.
            foreach ($k in 'trader', 'vault', 'deal', 'circuit') { $v = Get-PantheonAlertProp $View $k; if ($null -eq $v) { $v = $null }; $part[$k] = $v }
            $part['goals'] = @(Get-PantheonAlertProp $View 'goals' | Where-Object { $null -ne $_ })
            $world = ConvertTo-Json -InputObject $part -Depth 10 -Compress
        } elseif (-not $problem) { $problem = 'The world state could not be read' }
        $report = Join-Path $DataRoot 'wiki/acrithis.json'
        if ([System.IO.File]::Exists($report)) { $acrithis = [System.IO.File]::ReadAllText($report, $script:AlertUtf8) }
    }
    $step = @'
(function (g) {
  var regions = {}, file = JSON.parse(g.__nodes), rows = Array.isArray(file) ? file : (file && file.ExportRegions) || [];
  if (Array.isArray(rows)) rows.forEach(function (r) { if (r && r.uniqueName) regions[r.uniqueName] = r; });
  var acrithis = null;
  try { acrithis = g.__acrithis ? JSON.parse(g.__acrithis) : null; } catch (e) { acrithis = null; }
  return JSON.stringify(PantheonAlertPicks.upcoming(JSON.parse(g.__picks), {
    now: Number(g.__now), horizon: Number(g.__horizon), schedule: JSON.parse(g.__schedule), world: JSON.parse(g.__world), acrithis: acrithis,
    node: function (code) { var r = regions[code]; return r ? { name: r.name + (r.systemName ? ' (' + r.systemName + ')' : ''), mission: PantheonWorldTabs.MISSIONS[r.missionIndex] || '' } : null; }
  }));
})(this);
'@
    $json = Invoke-PantheonEngine -AppRoot $AppRoot -Files $script:AlertEngineFiles -MaxMegabytes 128 -Script $step -Globals @{
        __picks = (ConvertTo-Json -InputObject $Picks -Depth 8 -Compress); __now = [string]$NowMs; __horizon = [string]($script:AlertHorizonHours * 3600000L); __nodes = $nodes; __world = $world; __acrithis = $acrithis
        __schedule = (ConvertTo-Json -InputObject ([ordered]@{ arbitrations = $arbs; incursions = $incs }) -Depth 5 -Compress) }
    $list = @(foreach ($e in ($json | ConvertFrom-Json)) { @{ key = [string]$e.key; kind = [string]$e.kind; text = [string]$e.text; from = [long]$e.from; to = [long]$e.to; at = [long]$e.at } })
    return @{ list = $list; problem = $problem }
}

function New-PantheonAlertsWatch {
    # What the helper's loop keeps between its looks.
    return [pscustomobject]@{ checkedAt = 0L; list = @(); listAt = 0L; listFor = ''; worldAt = -1L; worldSign = ''; job = $null; failedAt = 0L; fetchFailedAt = 0L; problem = ''; waiting = 0; recent = (New-Object System.Collections.ArrayList) }
}

function Get-PantheonAlertsWorldSign {
    # The parts of the world view the picks look at, told by their times and sizes: the same sign, nothing to work out.
    param($View)
    if (-not $View) { return '' }
    $bits = @()
    foreach ($k in 'trader', 'vault', 'deal', 'circuit') {
        $o = Get-PantheonAlertProp $View $k
        $bits += $k + ':' + [string](Get-PantheonAlertProp $o 'from') + ':' + [string](Get-PantheonAlertProp $o 'to') + ':' + @(Get-PantheonAlertProp $o 'items').Count + ':' + [string](Get-PantheonAlertProp $o 'item')
    }
    foreach ($g in @(Get-PantheonAlertProp $View 'goals')) { $bits += [string](Get-PantheonAlertProp $g 'tag') + ':' + [string](Get-PantheonAlertProp $g 'to') }
    return ($bits -join '|')
}

function Start-PantheonAlertsJob {
    # Works the list out in a runspace of its own, below normal priority.
    param($Watch, $Settings, $Picks, [string]$PicksJson, $View, [string]$RawDir, [long]$NowMs)
    $box = [hashtable]::Synchronized(@{ state = 'running'; result = $null; problem = ''; startedAt = $NowMs; listFor = $PicksJson; fetch = (($NowMs - $Watch.fetchFailedAt) -ge $script:AlertFetchRetryMs) })
    $shell = [powershell]::Create()
    $job = {
        param($Helper, $AppRoot, $DataRoot, $PicksJson, $View, $RawDir, $NowMs, $Box)
        try {
            [System.Threading.Thread]::CurrentThread.Priority = [System.Threading.ThreadPriority]::BelowNormal
            Import-Module (Join-Path $Helper 'Pantheon.Alerts.psm1') -DisableNameChecking
            $picks = ConvertTo-PantheonAlertPicks -Value ($PicksJson | ConvertFrom-Json)
            $Box.result = Get-PantheonAlertsUpcoming -AppRoot $AppRoot -DataRoot $DataRoot -Picks $picks -View $View -RawDir $RawDir -NowMs $NowMs -Fetch ([bool]$Box.fetch)
            $Box.state = 'done'
        } catch { $Box.state = 'failed'; $Box.problem = $_.Exception.Message }
    }
    [void]$shell.AddScript($job.ToString()).AddArgument($PSScriptRoot).AddArgument($Settings.AppRoot).AddArgument($Settings.DataRoot).AddArgument($PicksJson).AddArgument($View).AddArgument($RawDir).AddArgument($NowMs).AddArgument($box)
    $Watch.job = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Box = $box }
}

function Complete-PantheonAlertsJob {
    # Takes a finished working-out in. $true while one still runs.
    param($Watch, [long]$NowMs)
    $job = $Watch.job
    if (-not $job) { return $false }
    if (-not $job.Handle.IsCompleted) {
        if (($NowMs - [long]$job.Box.startedAt) -lt $script:AlertJobMaxMs) { return $true }
        try { [void]$job.Shell.BeginStop($null, $null) } catch { }
        $Watch.job = $null; $Watch.failedAt = $NowMs; $Watch.listFor = ''; $Watch.problem = 'Working out what comes up did not end in time'
        return $false
    }
    $Watch.job = $null
    try { $job.Shell.Dispose() } catch { }
    if ($job.Box.state -ne 'done') { $Watch.failedAt = $NowMs; $Watch.listFor = ''; $Watch.problem = [string]$job.Box.problem; return $false }
    $Watch.list = @($job.Box.result.list); $Watch.listAt = [long]$job.Box.startedAt; $Watch.listFor = [string]$job.Box.listFor; $Watch.failedAt = 0L
    $Watch.problem = [string]$job.Box.result.problem
    if ($Watch.problem -and $job.Box.fetch) { $Watch.fetchFailedAt = $NowMs }
    return $false
}

function Format-PantheonAlertSpan {
    # A wait in words: "10 min", "3 h 5 min", "2 d 4 h".
    param([long]$Ms)
    $m = [long][Math]::Max(1, [Math]::Round($Ms / 60000.0))
    if ($m -ge 1440) { $h = [Math]::Floor(($m % 1440) / 60); return ('{0} d' -f [Math]::Floor($m / 1440)) + $(if ($h) { " $h h" } else { '' }) }
    if ($m -ge 60) { return ('{0} h' -f [Math]::Floor($m / 60)) + $(if ($m % 60) { ' {0} min' -f ($m % 60) } else { '' }) }
    return "$m min"
}

function Get-PantheonAlertText {
    # One alert as it is told now: what it is, then when it starts or how long it is on.
    param($Entry, [long]$NowMs)
    if ([long]$Entry.from -gt $NowMs) { return $Entry.text + '. Starts in ' + (Format-PantheonAlertSpan ([long]$Entry.from - $NowMs)) + '.' }
    if ([long]$Entry.to -gt 0) { return $Entry.text + '. On for another ' + (Format-PantheonAlertSpan ([long]$Entry.to - $NowMs)) + '.' }
    return $Entry.text + '.'
}

function Join-PantheonAlertTexts {
    # Several alerts in one note of at most Max characters: as many as fit, then "and 3 more".
    param([string[]]$Texts, [int]$Max)
    for ($n = $Texts.Count; $n -ge 1; $n--) {
        $said = ($Texts[0..($n - 1)] -join "`n") + $(if ($n -lt $Texts.Count) { "`nand $($Texts.Count - $n) more in Kairos" } else { '' })
        if ($said.Length -le $Max) { return $said }
    }
    return $Texts[0].Substring(0, [Math]::Min($Max, $Texts[0].Length))
}

function Get-PantheonAlertsDue {
    # The entries to tell now on one channel ('pc' or 'phone'): their time has come, they are still on, and they were
    # not told there yet.
    param($List, [hashtable]$Sent, [string]$Channel, [long]$NowMs)
    return @($List | Where-Object {
        $_ -and [long]$_.at -le $NowMs -and $_.key -match $script:AlertKeyPattern -and -not $Sent.ContainsKey($Channel + ':' + $_.key) -and
        ([long]$_.to -eq 0 -or ([long]$_.to - $NowMs) -gt $(if ($_.kind -eq 'arbitration') { $script:AlertShortestMs } else { 0L })) })
}

function Step-PantheonAlerts {
    # One look, from the helper's loop. -Busy: a mission is played (or may be): the PC's own notice waits, and with no
    # phone alerts nothing is worked out either. -TellPc and -TellPhone: { param($text) } that give '' when it was told,
    # else why not; -TellPhone is $null while phone alerts are off. -WorldAt: when the kept world state was read; -View:
    # its view when the helper has it at hand. Returns how many alerts were told.
    # -News: further entries that are ready made (new update notes, Huginn's checkbox), told by the same rules.
    param($Watch, $Settings, [bool]$Busy, [long]$WorldAt, $View, [string]$RawDir, [long]$NowMs, [scriptblock]$TellPc, $TellPhone, $News = @())
    $working = Complete-PantheonAlertsJob -Watch $Watch -NowMs $NowMs
    $state = Get-PantheonAlerts -Settings $Settings
    $picks = $state.picks; $needs = Get-PantheonAlertNeeds -Picks $picks
    $phone = [bool]($picks.phone -and $TellPhone)
    $Watch.waiting = 0
    $news = @($News | Where-Object { $null -ne $_ })
    if (-not $needs.any -or -not ($picks.pc -or $phone)) { $Watch.list = @(); $Watch.listAt = 0L; $Watch.listFor = ''; if (-not $news.Count) { return 0 } }
    $json = ConvertTo-Json -InputObject $picks -Depth 8 -Compress
    if ($needs.any -and -not $working -and -not ($Busy -and -not $phone) -and ($NowMs - $Watch.failedAt) -ge $script:AlertRetryMs) {
        $due = ($Watch.listFor -cne $json -or ($NowMs - $Watch.listAt) -ge $script:AlertListMaxMs -or $NowMs -lt $Watch.listAt)
        if (-not $due -and $needs.schedule -and $Watch.problem -and ($NowMs - $Watch.fetchFailedAt) -ge $script:AlertFetchRetryMs) { $due = $true }
        if ($needs.world -and $WorldAt -ne $Watch.worldAt) {
            $sign = Get-PantheonAlertsWorldSign -View $View
            if (-not $sign -or $sign -cne $Watch.worldSign) { $due = $true }
            $Watch.worldAt = $WorldAt; $Watch.worldSign = $sign
        }
        if ($due) { Start-PantheonAlertsJob -Watch $Watch -Settings $Settings -Picks $picks -PicksJson $json -View $View -RawDir $RawDir -NowMs $NowMs }
    }
    $list = $news
    if ($Watch.listFor -ceq $json) { $list = @($Watch.list) + $news }   # worked out for other picks than these: nothing of it is told
    if (-not $list.Count) { return 0 }
    $marks = @(); $told = @{}
    if ($picks.pc) {
        $pc = @(Get-PantheonAlertsDue -List $list -Sent $state.sent -Channel 'pc' -NowMs $NowMs)
        if ($pc.Count -and $Busy) { $Watch.waiting = $pc.Count }
        elseif ($pc.Count) {
            $texts = @($pc | ForEach-Object { Get-PantheonAlertText -Entry $_ -NowMs $NowMs })
            # Windows shows at most 255 characters.
            if (-not (& $TellPc (Join-PantheonAlertTexts -Texts $texts -Max 250))) {
                for ($i = 0; $i -lt $pc.Count; $i++) { $marks += 'pc:' + $pc[$i].key; $told[$pc[$i].key] = $true; $Watch.recent.Insert(0, [ordered]@{ key = $pc[$i].key; text = $texts[$i]; at = $NowMs }) }
                while ($Watch.recent.Count -gt 20) { $Watch.recent.RemoveAt(20) }
            }
        }
    }
    if ($phone) {
        $ph = @(Get-PantheonAlertsDue -List $list -Sent $state.sent -Channel 'phone' -NowMs $NowMs)
        if ($ph.Count -and -not (& $TellPhone (Join-PantheonAlertTexts -Texts @($ph | ForEach-Object { Get-PantheonAlertText -Entry $_ -NowMs $NowMs }) -Max 300))) { foreach ($e in $ph) { $marks += 'phone:' + $e.key; $told[$e.key] = $true } }
    }
    if ($marks.Count) { Add-PantheonAlertsSent -Settings $Settings -Marks $marks -NowMs $NowMs }
    return $told.Count
}

function Get-PantheonAlertsStatus {
    # For the page: the picks, what comes up next, what was told in this run, and how the watch is doing.
    param($Settings, $Watch, [long]$NowMs)
    $next = @()
    if ($Watch) { $next = @($Watch.list | Where-Object { [long]$_.to -eq 0 -or [long]$_.to -gt $NowMs } | Select-Object -First 12 | ForEach-Object { [ordered]@{ key = $_.key; kind = $_.kind; text = $_.text; from = $_.from; to = $_.to; at = $_.at } }) }
    return [ordered]@{ picks = (Get-PantheonAlerts -Settings $Settings).picks; next = $next; recent = $(if ($Watch) { @($Watch.recent.ToArray()) } else { @() })
        working = [bool]($Watch -and $Watch.job); listAt = $(if ($Watch) { [long]$Watch.listAt } else { 0L }); waiting = $(if ($Watch) { [int]$Watch.waiting } else { 0 }); problem = $(if ($Watch) { [string]$Watch.problem } else { '' }) }
}

Export-ModuleMember -Function Get-PantheonAlerts, Set-PantheonAlertPicks, ConvertTo-PantheonAlertPicks, Get-PantheonAlertsUpcoming, New-PantheonAlertsWatch, Step-PantheonAlerts, Get-PantheonAlertsStatus, Get-PantheonAlertsPath
