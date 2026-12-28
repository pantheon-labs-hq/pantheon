<#
Checks the addresses of the helper that no other check asks for (2026-12-26): each one does what the page needs of it,
refuses wrong input in plain words, and answers nobody without the session key (helper/Pantheon.Helper.psm1:
Invoke-PantheonRequest, Invoke-PantheonApi). Real requests to a listener on 127.0.0.1, answered by the helper's own code
in this process, so that a check can also look at the helper's state. Runs in Windows PowerShell 5.1 (called by
tools/Test-Pantheon.ps1) and on Linux with PowerShell 7 (tools/test-cloud.sh routes).
Made-up data only, in a scratch folder. Nothing is installed or started again (the launcher is caught here), the local AI
is a stand-in on 127.0.0.1, videos are read from a folder, and nothing goes online.
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-routes-' + [guid]::NewGuid().ToString('N'))
$utf8 = New-Object System.Text.UTF8Encoding($false)
$freePort = { $l = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback), 0; $l.Start(); $l.LocalEndpoint.Port; $l.Stop() }
$port = & $freePort; $aiPort = & $freePort
$set = @{
    PANTHEON_HOME = (Join-Path $scratch 'data'); PANTHEON_CONFIG = (Join-Path $scratch 'config'); PANTHEON_PORT = "$port"; PANTHEON_DRYRUN = $null
    PANTHEON_ALECA_FILE = (Join-Path $scratch 'aleca.dat'); PANTHEON_EELOG = (Join-Path $scratch 'EE.log'); PANTHEON_OLLAMA = "http://127.0.0.1:$aiPort"
    PANTHEON_VIDEOS_SOURCE = (Join-Path $scratch 'videos'); PANTHEON_VIDEOS_AUTO = '0'; PANTHEON_INSTALL_ROOT = (Join-Path $scratch 'install'); PANTHEON_APPUPDATE = $null
    PANTHEON_APPUPDATE_SOURCE = (Join-Path $scratch 'no-release.json')
}
$kept = @{}; foreach ($k in $set.Keys) { $kept[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $set[$k]) }
foreach ($d in $scratch, $set.PANTHEON_HOME, $set.PANTHEON_CONFIG, $set.PANTHEON_VIDEOS_SOURCE) { [void][IO.Directory]::CreateDirectory($d) }
$listener = $null; $ai = $null
$script:rtRun = 0; $script:rtBad = 0
$script:rtWait = 20000   # how long a question that may need the internet is waited for (Complete-PantheonOutside; there is no loop here)
function Test-Route([string]$Name, [scriptblock]$Body) {
    $script:rtRun++; $said = ''
    try { $good = [bool](& $Body) } catch { $good = $false; $said = ' (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')' }
    if ($good) { Write-Output "ok   $Name" } else { $script:rtBad++; Write-Output "FAIL $Name$said" }
}

function Invoke-Route {
    # One request, answered by the helper's own code: { status; text; json; tag }. A failure in there is a 500, as in the
    # helper's loop. -Key: the session key sent ('' = none).
    param([string]$Path, [string]$Method = 'GET', $Body = $null, [string]$Key = $script:rtState.Token, [string]$Tag = '')
    $ask = [System.Net.HttpWebRequest]::Create("http://127.0.0.1:$port$Path")
    $ask.Method = $Method; $ask.Timeout = 30000; $ask.KeepAlive = $false; $ask.Proxy = $null; $ask.ServicePoint.Expect100Continue = $false
    if ($Key) { $ask.Headers.Add('X-Pantheon-Token', $Key) }
    if ($Tag) { $ask.Headers.Add('If-None-Match', $Tag) }
    if ($null -ne $Body) { $bytes = $utf8.GetBytes([string]$Body); $ask.ContentLength = $bytes.Length; $s = $ask.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close() }
    elseif ($Method -ne 'GET') { $ask.ContentLength = 0 }
    $answer = $ask.GetResponseAsync()
    $came = $script:rtListener.GetContextAsync()
    if (-not $came.Wait(20000)) { throw "no request came for $Path" }
    & $script:rtHelper {
        param($c, $s, $wait)
        try { Invoke-PantheonRequest -Context $c -State $s }
        catch { $s.Failed = [string]$_.Exception.Message; Send-PantheonJson -Response $c.Response -Status 500 -Data @{ error = 'Internal error' } }
        Complete-PantheonOutside -State $s -WaitMs $wait
    } $came.Result $script:rtState $script:rtWait
    try { [void]$answer.Wait(20000); $got = $answer.Result } catch { $got = $_.Exception.GetBaseException().Response; if (-not $got) { throw } }
    $reader = New-Object System.IO.StreamReader($got.GetResponseStream()); $text = $reader.ReadToEnd(); $reader.Close()
    $json = $null; try { $json = $text | ConvertFrom-Json } catch { }
    $out = [pscustomobject]@{ status = [int]$got.StatusCode; text = $text; json = $json; tag = [string]$got.Headers['ETag'] }
    $got.Close()
    return $out
}
function Send-Route { param([string]$Path, [string]$Body = '{}', [string]$Key = $script:rtState.Token) return (Invoke-Route -Path $Path -Method 'POST' -Body $Body -Key $Key) }
function Wait-Route { param([scriptblock]$Until, [int]$Ms = 30000) $sw = [Diagnostics.Stopwatch]::StartNew(); while (-not (& $Until)) { if ($sw.ElapsedMilliseconds -gt $Ms) { throw 'waited too long' }; Start-Sleep -Milliseconds 50 } }
function Set-RouteFile { param([string]$Path, [string]$Text) [void][IO.Directory]::CreateDirectory((Split-Path -Parent $Path)); [IO.File]::WriteAllText($Path, $Text, $utf8) }

try {
    Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $script:rtHelper = Get-Module Pantheon.Helper
    $settings = & $script:rtHelper { Get-PantheonSettings }
    $script:rtState = [pscustomobject]@{
        Settings = $settings; Token = 'Made-up-Key'; Origin = "http://127.0.0.1:$port"; StartedAt = [long]1; Running = $true; StepErrors = $null; Failed = ''
        Live = $null; AccountJob = $null; LedgerJob = $null; VideosJob = $null; NewsJob = $null; CephalonPull = $null; VendorReader = $null; VendorWatch = $null; VendorLast = $null; Alerts = $null; AlertsAt = [long]5
        AlecaWatch = [pscustomobject]@{ checkedAt = 0; stamp = $null; changedAt = 0; importedStamp = $null; handled = $true; found = $false; lastResult = $null }
        TileSendJob = $null; AppUpdateWatch = [pscustomobject]@{ checkedAt = 0; tidied = $false; tidyAt = [long]::MaxValue; tidyTries = 0; dev = $false; devHead = ''; devFetch = $null; job = $null; ready = ''; downloadTries = 0; downloadFailedAt = 0 }
    }
    $state = $script:rtState
    # Nothing is started from here: what would be is noted.
    & $script:rtHelper { $script:rtStarted = @(); function script:Start-PantheonLauncherAgain { param([string]$Launcher, [string]$Folder, [string]$Quiet = '') $script:rtStarted += $Launcher } }
    $started = { @(& $script:rtHelper { $script:rtStarted }) }
    $script:rtListener = $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://127.0.0.1:$port/"); $listener.Start()

    $key = 'ab' * 32; $other = 'cd' * 32; $data = $settings.DataRoot
    $mine = { param($name, $k = $key) Join-Path (Join-Path (Join-Path $data 'accounts') $k) $name }

    # ---------- the session key, the method, and what is no JSON object ----------
    $posts = '/api/account/portau-record/remove', '/api/account/refresh', '/api/appupdate/install', '/api/appupdate/restart', '/api/looks/picture/drop', '/api/looks/picture/keep',
        '/api/dialogue/answer', '/api/news/human/cancel', '/api/vendors/correct', '/api/videos/check', '/api/videos/remove', '/api/videos/reset-list', '/api/videos/unfollow'
    $gets = '/api/account/kill-check', '/api/account/mission-tallies', '/api/account/mission-radio', '/api/account/archimedea-weeks', '/api/account/portau-games', '/api/account/portau-record', '/api/duviri/seen', '/api/catalogue', '/api/integrity', '/api/alerts', '/api/cephalon/pull'
    $files = { @(Get-ChildItem -LiteralPath $scratch -Recurse -File | ForEach-Object { $_.FullName + '|' + $_.Length + '|' + $_.LastWriteTimeUtc.Ticks }) -join "`n" }
    Test-Route 'without the session key, or with it in other letter case, none of them answers or does anything' {
        $was = & $files
        $let = @(foreach ($k in '', 'made-up-key') { foreach ($p in $posts + '/api/cephalon/pull' + '/api/alerts') { if ((Send-Route $p '{}' $k).status -ne 401) { $p } }; foreach ($p in $gets) { if ((Invoke-Route $p -Key $k).status -ne 401) { $p } } })
        if ($let.Count) { throw "answered: $($let -join ', ')" }
        (& $files) -ceq $was -and $state.Running -and -not $state.AccountJob -and (& $started).Count -eq 0 }
    Test-Route 'riven-check: only with the session key; with screen reading off it doesn''t start and says why; stopping what never ran is fine; no JSON object is refused' {
        if (-not $state.PSObject.Properties['RivenCheck']) { $state | Add-Member -NotePropertyName RivenCheck -NotePropertyValue $null }
        $was = $env:PANTHEON_NO_SCREEN; $env:PANTHEON_NO_SCREEN = '1'
        try {
            $no = (Send-Route '/api/riven-check' '{"on":true}' '').status; $on = Send-Route '/api/riven-check' '{"on":true}'
            $off = Send-Route '/api/riven-check' '{"on":false}'; $how = Invoke-Route '/api/riven-check?since=3'; $bad = Send-Route '/api/riven-check' 'no'
            "$no $($on.status) $($on.json.why) $($off.status) $($how.status) $($bad.status) $($null -eq $state.RivenCheck)" -eq '401 200 off 200 200 400 True'
        } finally { $env:PANTHEON_NO_SCREEN = $was } }
    Test-Route 'what changes something is not done by a GET' {
        $let = @(foreach ($p in $posts) { if ((Invoke-Route $p).status -ne 405) { $p } })
        if ($let.Count) { throw "answered: $($let -join ', ')" }
        $state.Running -and -not $state.AccountJob }
    Test-Route 'a body that is no JSON object is refused in words, never an internal error' {
        $let = @(foreach ($p in $posts | Where-Object { $_ -notmatch 'refresh|appupdate|human' }) { foreach ($b in '', 'null', '[]', '"x"', '5', '{"id":') { $r = Send-Route $p $b; if ($r.status -ne 400 -or -not $r.json.error) { "$p '$b' $($r.status)" } } })
        if ($let.Count) { throw ($let -join ', ') }
        $true }
    Test-Route 'fields left out, empty or of another kind never end in an internal error' {
        $let = @(foreach ($p in $posts | Where-Object { $_ -notmatch 'refresh|appupdate|human' }) { foreach ($b in '{}', '{"x":1}', '{"id":null,"key":null,"at":null}', '{"id":[],"mode":[],"key":[],"who":[],"at":[],"item":{}}', '{"id":{"a":1},"key":7,"who":true}') { $r = Send-Route $p $b; if ($r.status -ge 500) { "$p $b $($r.status) ($($state.Failed))" } } })
        if ($let.Count) { throw ($let -join ', ') }
        $true }
    Test-Route 'the other addresses for a picture of a look refuse a body without their fields too' {
        $let = @(foreach ($p in '/api/looks/picture/take', '/api/looks/picture/delete') { $r = Send-Route $p '{}'; if ($r.status -ge 500) { "$p $($r.status) ($($state.Failed))" } })
        if ($let.Count) { throw ($let -join ', ') }
        $true }
    Test-Route 'an account key that is none gives an empty list, and no way out of the accounts'' folder' {
        Set-RouteFile (Join-Path $data 'mission-tallies.jsonl') "{`"startedAt`":1,`"x`":1}`n"
        $let = @(foreach ($p in $gets | Where-Object { $_ -match '/account/' }) { foreach ($k in '', 'nope', '..', '..%2F..', ('0' * 64), ('zz' * 32)) {
                    $r = Invoke-Route "${p}?key=$k"; $n = $(if ($p -match 'kill') { @($r.json.games.PSObject.Properties).Count } else { @($r.json.rows).Count })
                    if ($r.status -ne 200 -or $n) { "$p $k $($r.status) $n" } } })
        [IO.File]::Delete((Join-Path $data 'mission-tallies.jsonl'))
        if ($let.Count) { throw ($let -join ', ') }
        -not (Test-Path -LiteralPath (Join-Path (Join-Path $data 'accounts') ('0' * 64))) }

    # ---------- account: kills, tallies, Portau ----------
    $t0 = [long]1790000000000
    Test-Route 'kill-check: a mission''s kills as the game counted them, once the ledger has it, and kept' {
        Set-RouteFile (& $mine 'kill-check.json') ('{"v":1,"last":{"at":' + ($t0 + 3600000) + ',"missions":8,"kills":{"MadeupLancer":190}},"open":[{"from":' + $t0 + ',"to":' + ($t0 + 3600000) + ',"missions":1,"kills":{"MadeupLancer":90}}],"shares":{},"games":{}}')
        $before = (Invoke-Route "/api/account/kill-check?key=$key").json
        Set-RouteFile (& $mine 'missions.jsonl') ('{"id":"made-1","startedAt":' + ($t0 + 600000) + ',"endedAt":' + ($t0 + 1500000) + ',"outcome":"succeeded","squadMax":1,"faction":"Grineer","enemies":{"MadeupLancerAgent":100}}' + "`n")
        $r = (Invoke-Route "/api/account/kill-check?key=$key").json; $again = (Invoke-Route "/api/account/kill-check?key=$key").json
        $doc = [IO.File]::ReadAllText((& $mine 'kill-check.json')) | ConvertFrom-Json
        @($before.games.PSObject.Properties).Count -eq 0 -and $r.games.'made-1'.kills -eq 90 -and $r.games.'made-1'.exact -eq $true -and $again.games.'made-1'.kills -eq 90 -and @($doc.open).Count -eq 0 -and @($doc.shares.MadeupLancer)[1] -eq 90 }
    Test-Route 'kill-check: another account''s missions are not in it' { @((Invoke-Route "/api/account/kill-check?key=$other").json.games.PSObject.Properties).Count -eq 0 }
    Test-Route 'kill-check: a damaged file gives no numbers and is left as it is' {
        Set-RouteFile (& $mine 'kill-check.json' $other) '{"v":1,"open":[{"from":"nonsense"'
        $r = Invoke-Route "/api/account/kill-check?key=$other"
        $r.status -eq 200 -and @($r.json.games.PSObject.Properties).Count -eq 0 -and [IO.File]::ReadAllText((& $mine 'kill-check.json' $other)) -ceq '{"v":1,"open":[{"from":"nonsense"' }
    Test-Route 'mission-tallies: the kept lines, oldest first, a line cut short left out' {
        Set-RouteFile (& $mine 'mission-tallies.jsonl') ("{`"startedAt`":100,`"kills`":7,`"you`":null}`n{`"startedAt`":200,`"kills`":9}`n{`"startedAt`":300,`"ki`n`n")
        $r = Invoke-Route "/api/account/mission-tallies?key=$key"; $rows = @($r.json.rows)
        $r.status -eq 200 -and $rows.Count -eq 2 -and $rows[0].startedAt -eq 100 -and $null -eq $rows[0].you -and $rows[1].kills -eq 9 -and @((Invoke-Route "/api/account/mission-tallies?key=$other").json.rows).Count -eq 0 }
    $game = { param($at, $who, $house) '{"startedAt":' + $at + ',"opponent":' + $(if ($who) { '"' + $who + '"' } else { 'null' }) + ',"house":' + $house + ',"endedAt":' + ($at + 50) + ',"outcome":"won","first":"me","start":3,"me":12,"them":9,"steps":[{"at":' + $at + ',"who":"me","do":"play","card":"x","slot":1,"suit":0}],"looks":[],"tips":[]}' }
    $line = { param($at, $who, $house) '{"startedAt":' + $at + ',"name":' + $(if ($who) { '"' + $who + '"' } else { 'null' }) + ',"house":' + $house + ',"outcome":"won","me":12,"them":9}' }
    $players = @(@(1000, 'Madeup Tenno', 'false'), @(2000, '', 'true'), @(3000, '', 'false'), @(4000, 'MADEUP tenno', 'false'), @(5000, 'Other Tenno', 'false'))
    $fill = {
        Set-RouteFile (& $mine 'portau-games.jsonl') ((@($players | ForEach-Object { & $game $_[0] $_[1] $_[2] }) -join "`n") + "`n")
        Set-RouteFile (& $mine 'portau-record.jsonl') ((@($players | ForEach-Object { & $line $_[0] $_[1] $_[2] }) -join "`n") + "`n{`"startedAt`":6000,`"na`n")
        Set-RouteFile (& $mine 'portau-record.jsonl.prev') 'Madeup Tenno'; Set-RouteFile (& $mine 'portau-games.jsonl.prev') 'Madeup Tenno' }
    . $fill
    Test-Route 'portau-games and portau-record: every whole line, oldest first' {
        $g = @((Invoke-Route "/api/account/portau-games?key=$key").json.rows); $r = @((Invoke-Route "/api/account/portau-record?key=$key").json.rows)
        $g.Count -eq 5 -and $g[0].opponent -ceq 'Madeup Tenno' -and @($g[0].steps).Count -eq 1 -and $r.Count -eq 5 -and $r[4].name -ceq 'Other Tenno' -and $r[1].house -eq $true }
    Test-Route 'mission-radio: the lines of the mission asked for, in words; none for another time or account' {
        Set-RouteFile (& $mine 'mission-radio.jsonl') ('{"startedAt":5000000,"endedAt":5900000,"node":"SolNode1","lines":[[60000,"DTauSurvivalLifeSuppIncoming1250Ikki"]]}' + "`n")
        $r = Invoke-Route "/api/account/mission-radio?key=$key&at=5000100"; $l = @($r.json.rows)
        $r.status -eq 200 -and $l.Count -eq 1 -and $l[0].at -eq 5060000 -and $l[0].text -ceq 'Ikki: life support is on its way' -and @((Invoke-Route "/api/account/mission-radio?key=$key&at=9000000").json.rows).Count -eq 0 -and
            @((Invoke-Route "/api/account/mission-radio?key=$other&at=5000100").json.rows).Count -eq 0 -and @((Invoke-Route "/api/account/mission-radio?key=$key&at=nonsense").json.rows).Count -eq 0 }
    Test-Route 'archimedea-weeks: the kept weeks of the account asked for, oldest first; a broken line is left out; not sent again while they are the same' {
        Set-RouteFile (& $mine 'archimedea-weeks.jsonl') ('{"week":2970,"kind":"CT_LAB","at":1,"buffs":["WarframeRange"]}' + "`n" + '{"week":2971,"kind":"CT_HEX","at":2,"buffs":["WarframeArmor"]}' + "`n" + '{"week":2972,"ki' + "`n")
        $p = "/api/account/archimedea-weeks?key=$key"; $r = Invoke-Route $p; $l = @($r.json.rows)
        $r.status -eq 200 -and $l.Count -eq 2 -and $l[0].week -eq 2970 -and $l[1].kind -ceq 'CT_HEX' -and (Invoke-Route $p -Tag $r.tag).status -eq 304 -and
            @((Invoke-Route "/api/account/archimedea-weeks?key=$other").json.rows).Count -eq 0 -and @((Invoke-Route '/api/account/archimedea-weeks?key=nonsense').json.rows).Count -eq 0 }
    Test-Route 'tallies and games are not sent again while they are the same, and are once they change' {
        @('mission-tallies', 'portau-games' | Where-Object {
                $p = "/api/account/${_}?key=$key"; $a = Invoke-Route $p; $b = Invoke-Route $p -Tag $a.tag
                [IO.File]::AppendAllText((& $mine "$_.jsonl"), $(if ($_ -eq 'portau-games') { (& $game 7000 'Late Tenno' 'false') } else { '{"startedAt":400,"kills":1}' }) + "`n")
                $c = Invoke-Route $p -Tag $a.tag
                $a.tag -and $b.status -eq 304 -and -not $b.text -and $c.status -eq 200 -and @($c.json.rows).Count -eq @($a.json.rows).Count + 1 }).Count -eq 2 }
    . $fill
    Test-Route 'portau-record/remove: one opponent goes from the record in any letter case, the games stay without the name' {
        $r = (Send-Route '/api/account/portau-record/remove' ('{"key":"' + $key + '","who":"name","name":"madeup TENNO"}')).json
        $rec = @((Invoke-Route "/api/account/portau-record?key=$key").json.rows); $g = @((Invoke-Route "/api/account/portau-games?key=$key").json.rows)
        $all = [IO.File]::ReadAllText((& $mine 'portau-games.jsonl')) + [IO.File]::ReadAllText((& $mine 'portau-record.jsonl'))
        $r.removed -eq 2 -and $rec.Count -eq 3 -and $g.Count -eq 5 -and $null -eq $g[0].opponent -and $g[0].forgot -eq $true -and $all -notmatch '(?i)madeup tenno' -and -not (Test-Path -LiteralPath (& $mine 'portau-record.jsonl.prev')) -and -not (Test-Path -LiteralPath (& $mine 'portau-games.jsonl.prev')) }
    Test-Route 'portau-record/remove: the house, those not known, then all' {
        $n = @('house', 'unknown', 'all' | ForEach-Object { (Send-Route '/api/account/portau-record/remove' ('{"key":"' + $key + '","who":"' + $_ + '","name":""}')).json.removed })
        ($n -join ',') -ceq '1,1,1' -and @((Invoke-Route "/api/account/portau-record?key=$key").json.rows).Count -eq 0 }
    . $fill
    Test-Route 'portau-record/remove: no name, another word or another account removes nothing' {
        $n = @(@($key, 'name'), @($key, 'everyone'), @($key, ''), @($other, 'all'), @('nope', 'all') | ForEach-Object { (Send-Route '/api/account/portau-record/remove' ('{"key":"' + $_[0] + '","who":"' + $_[1] + '","name":""}')).json.removed })
        ($n -join ',') -ceq '0,0,0,0,0' -and @((Invoke-Route "/api/account/portau-record?key=$key").json.rows).Count -eq 5 }

    # ---------- account/refresh ----------
    $watch = { $state.AlecaWatch.checkedAt = 0; & $script:rtHelper { param($s) Update-PantheonAlecaWatch -State $s } $state 6>&1 | Out-Null }
    $jobDone = { Wait-Route { $state.AccountJob.Handle.IsCompleted } }
    Test-Route 'refresh: AlecaFrame''s file is read now, though it did not change, and once only' {
        Set-RouteFile $set.PANTHEON_ALECA_FILE 'made-up, not an inventory'
        . $watch; $state.AlecaWatch.changedAt = 1; . $watch   # (as the helper does by itself: seen, then read once settled)
        $first = $state.AccountJob; . $jobDone; . $watch
        $r = Send-Route '/api/account/refresh'; $second = $state.AccountJob; . $jobDone
        . $watch; . $watch; . $watch
        if ($first -and -not [object]::ReferenceEquals($second, $state.AccountJob)) { . $jobDone; throw 'the file was read a second time after it' }
        $first -and $r.status -eq 202 -and $r.json.started -eq $true -and -not [object]::ReferenceEquals($first, $second) -and $state.AlecaWatch.lastResult -and -not $state.AlecaWatch.lastResult.ok }
    Test-Route 'refresh: while the file is being read no second reading begins, and it is read again after' {
        $gate = New-Object System.Threading.ManualResetEventSlim; $busy = [powershell]::Create().AddScript('param($g) $g.Wait(20000)').AddArgument($gate)
        $state.AccountJob = [pscustomobject]@{ Shell = $busy; Handle = $busy.BeginInvoke(); Box = [hashtable]::Synchronized(@{ state = 'running'; result = $null }) }
        $held = $state.AccountJob; $r = Send-Route '/api/account/refresh'; $same = [object]::ReferenceEquals($held, $state.AccountJob)
        $gate.Set(); . $jobDone; . $watch; $after = -not [object]::ReferenceEquals($held, $state.AccountJob); . $jobDone; . $watch
        $r.status -eq 202 -and $r.json.started -eq $false -and $same -and $after }

    # ---------- Pantheon's own update (a made-up release in a folder) ----------
    $app = & $script:rtHelper { Get-Module Pantheon.AppUpdate }
    $noKeys = Join-Path $scratch 'no-keys.json'; Set-RouteFile $noKeys '{"keys":[]}'
    & $app { param($p) $script:rtKeys = $p; function script:Get-PantheonReleaseKeysPath { return $script:rtKeys } } $noKeys   # (whatever keys this copy has by now)
    $root = $set.PANTHEON_INSTALL_ROOT; $zip = Join-Path $scratch 'release.zip'
    $release = { param($version, $sha) Set-RouteFile (Join-Path $data 'appupdate.json') (@{ latest = $version; zipUrl = $zip; shaUrl = "$zip.sha256.txt" } | ConvertTo-Json); Set-RouteFile "$zip.sha256.txt" $sha }
    Test-Route 'restart: with nothing installed it says so and this Pantheon goes on' {
        $r = Send-Route '/api/appupdate/restart'; $r.status -eq 409 -and $r.json.error -ceq 'No installed Pantheon to start yet.' -and $state.Running -and (& $started).Count -eq 0 }
    Test-Route 'install: with no release known nothing is installed, and why is said' {
        $r = Send-Route '/api/appupdate/install'; $r.status -eq 409 -and $r.json.ok -eq $false -and $r.json.problem -and -not (Test-Path -LiteralPath (Join-Path $root 'current.txt')) }
    $from = Join-Path $scratch 'release'; Set-RouteFile (Join-Path $from 'Pantheon/helper/Start-Pantheon.ps1') '# made-up'
    Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($from, $zip)
    $sum = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
    Test-Route 'install: a download that does not match its checksum is not installed, and nothing of it is left' {
        & $release '9.9.9' ('0' * 64); $r = Send-Route '/api/appupdate/install'
        $r.status -eq 409 -and $r.json.problem -match 'checksum' -and -not (Test-Path -LiteralPath (Join-Path $root 'current.txt')) -and @(Get-ChildItem -LiteralPath (Join-Path $data 'updates')).Count -eq 0 }
    Test-Route 'install: the release goes into its own folder and is the one started next; this Pantheon goes on' {
        & $release '9.9.9' $sum; $r = Send-Route '/api/appupdate/install'
        $r.status -eq 200 -and $r.json.ok -and $r.json.version -ceq '9.9.9' -and [IO.File]::ReadAllText((Join-Path $root 'current.txt')) -ceq '9.9.9' -and (Test-Path -LiteralPath (Join-Path $root 'versions/9.9.9/Pantheon/helper/Start-Pantheon.ps1')) -and
            (Test-Path -LiteralPath (Join-Path $root 'Start-Pantheon.cmd')) -and @(Get-ChildItem -LiteralPath (Join-Path $data 'updates')).Count -eq 0 -and $state.Running -and (& $started).Count -eq 0 }
    Test-Route 'install: a release whose version is none touches none of the versions installed' {
        & $release 'nonsense' $sum; $r = Send-Route '/api/appupdate/install'
        $r.status -eq 409 -and (Test-Path -LiteralPath (Join-Path $root 'versions/9.9.9/Pantheon/helper/Start-Pantheon.ps1')) -and [IO.File]::ReadAllText((Join-Path $root 'current.txt')) -ceq '9.9.9' }
    Test-Route 'restart: the installed Pantheon is started, once, and this one ends' {
        $r = Send-Route '/api/appupdate/restart'; $s = @(& $started); $ends = -not $state.Running; $state.Running = $true
        $r.status -eq 200 -and $r.json.restarting -eq $true -and $s.Count -eq 1 -and $s[0] -ceq (Join-Path $root 'Start-Pantheon.cmd') -and $ends }
    # A development folder: updated in place (its git part has its own checks, Test-Pantheon.ps1), then started again.
    & $script:rtHelper { $script:rtStarted = @(); $script:rtDev = @{ ok = $false; problem = 'made-up: files were changed here' }; function script:Install-PantheonDevUpdate { param($Settings, [string]$RepoRoot, [switch]$Running) return $script:rtDev } }
    $state.AppUpdateWatch.dev = $true
    Test-Route 'install in a development folder: refused, it goes on; done, it is started again' {
        $no = Send-Route '/api/appupdate/install'; $stays = $state.Running -and (& $started).Count -eq 0
        & $script:rtHelper { $script:rtDev = @{ ok = $true } }
        $yes = Send-Route '/api/appupdate/install'; $s = @(& $started); $ends = -not $state.Running; $state.Running = $true
        $no.status -eq 409 -and $no.json.problem -match 'made-up' -and $stays -and $yes.status -eq 200 -and $ends -and $s.Count -eq 1 -and $s[0] -ceq (Join-Path $settings.RepoRoot 'Start-Pantheon.cmd') }
    Test-Route 'restart in a development folder starts that folder''s own' {
        & $script:rtHelper { $script:rtStarted = @() }
        $r = Send-Route '/api/appupdate/restart'; $s = @(& $started); $ends = -not $state.Running; $state.Running = $true
        $r.status -eq 200 -and $ends -and $s.Count -eq 1 -and $s[0] -ceq (Join-Path $settings.RepoRoot 'Start-Pantheon.cmd') }
    $state.AppUpdateWatch.dev = $false

    # ---------- a model for the local AI (a stand-in for the program) ----------
    $user = { param($more) & $script:rtHelper { param($s, $c) Save-PantheonUserSettings -Settings $s -Changes $c } $settings $more }
    $ai = New-Object System.Net.HttpListener; $ai.Prefixes.Add("http://127.0.0.1:$aiPort/"); $ai.Start()
    $good = '{"model":"qwen2.5:3b","confirm":"download qwen2.5:3b model"}'
    Test-Route 'cephalon/pull: refused while the local AI is switched off; nothing is asked of it' {
        & $user @{ cephalon = 'off' }; $came = $ai.GetContextAsync(); $script:rtAsked = $came
        $r = Send-Route '/api/cephalon/pull' $good; $r.status -eq 403 -and $null -eq (Invoke-Route '/api/cephalon/pull').json.pull -and -not $came.Wait(300) }
    Test-Route 'cephalon/pull: another model, or other words than the ones asked for, download nothing' {
        & $user @{ cephalon = 'on' }
        $a = @('{"model":"madeup:70b","confirm":"download madeup:70b model"}', '{"model":"qwen2.5:3b","confirm":"yes"}', '{"model":"qwen2.5:3b"}', '{}' | ForEach-Object { $r = Send-Route '/api/cephalon/pull' $_; "$($r.status) $($r.json.result)" })
        ($a -join ',') -ceq '400 badmodel,400 confirm,400 confirm,400 badmodel' -and (Send-Route '/api/cephalon/pull' '[]').status -eq 400 -and -not $script:rtAsked.Wait(300) }
    $reply = { param($c, $json) $b = $utf8.GetBytes($json); $c.Response.ContentType = 'application/json'; $c.Response.ContentLength64 = $b.Length; $c.Response.OutputStream.Write($b, 0, $b.Length); $c.Response.Close() }
    Test-Route 'cephalon/pull: the program is asked for that model once, and the page can follow it to its end' {
        $r = Send-Route '/api/cephalon/pull' $good; if (-not $script:rtAsked.Wait(30000)) { throw 'the program was not asked' }
        $c = $script:rtAsked.Result; $sent = (New-Object IO.StreamReader $c.Request.InputStream).ReadToEnd() | ConvertFrom-Json
        $on = (Invoke-Route '/api/cephalon/pull').json.pull; $twice = Send-Route '/api/cephalon/pull' $good
        & $reply $c '{"status":"success"}'; Wait-Route { $state.CephalonPull.Handle.IsCompleted }
        $end = (Invoke-Route '/api/cephalon/pull').json.pull
        $r.status -eq 202 -and $c.Request.RawUrl -ceq '/api/pull' -and $sent.name -ceq 'qwen2.5:3b' -and $on.running -eq $true -and $twice.status -eq 409 -and $end.running -eq $false -and $end.ok -eq $true -and $end.model -ceq 'qwen2.5:3b' }
    Test-Route 'cephalon/pull: a download that did not finish is not called done, and can be tried again' {
        $script:rtAsked = $ai.GetContextAsync(); $r = Send-Route '/api/cephalon/pull' $good; if (-not $script:rtAsked.Wait(30000)) { throw 'the program was not asked' }
        & $reply $script:rtAsked.Result '{"error":"made-up: no room"}'; Wait-Route { $state.CephalonPull.Handle.IsCompleted }
        $end = (Invoke-Route '/api/cephalon/pull').json.pull; $r.status -eq 202 -and $end.ok -eq $false -and $end.problem }

    # ---------- Duviri, looks, news, vendors ----------
    Test-Route 'duviri/seen: none kept is an empty list; one is a list of one; a line cut short is left out' {
        $none = Invoke-Route '/api/duviri/seen'
        $path = & $script:rtHelper { param($s) Get-PantheonDuviriSeenPath -Settings $s } $settings
        Set-RouteFile $path "{`"at`":100,`"seed`":`"1`",`"picks`":[{`"path`":`"/Lotus/Madeup`",`"owned`":true}]}`n{`"at`":200,`"se`n"
        $one = Invoke-Route '/api/duviri/seen'
        $none.text -ceq '{"rolls":[]}' -and $one.json.rolls -is [array] -and $one.json.rolls.Count -eq 1 -and $one.json.rolls[0].seed -ceq '1' -and $one.json.rolls[0].picks[0].owned -eq $true }
    $cut = & $script:rtHelper { Get-Module Pantheon.Cutout }
    $holdShot = { $p = New-Object IO.MemoryStream; & $cut { param($p) $script:LookShot = @{ id = 'made-up-shot'; at = 1; key = 'x'; item = 'x'; config = 0; plain = $p; job = $null; reason = ''; loadMs = 0 } } $p; $p }
    Test-Route 'looks/picture/drop: lets go of that picture, and of no other' {
        $p = & $holdShot; $r = Send-Route '/api/looks/picture/drop' '{"id":"another"}'; $stays = $p.CanRead
        $e = Send-Route '/api/looks/picture/drop' '{"id":""}'; $still = $p.CanRead
        $d = Send-Route '/api/looks/picture/drop' '{"id":"made-up-shot"}'
        $r.status -eq 200 -and $e.status -eq 200 -and $stays -and $still -and $d.json.ok -and -not $p.CanRead -and $null -eq (& $cut { $script:LookShot }) }
    Test-Route 'looks/picture/keep: a picture that is gone, or one without a cut-out, is not kept, and the held one stays' {
        $p = & $holdShot; $gone = Send-Route '/api/looks/picture/keep' '{"id":"another","mode":"plain"}'; $noCut = Send-Route '/api/looks/picture/keep' '{"id":"made-up-shot","mode":"cutout"}'; $odd = Send-Route '/api/looks/picture/keep' '{"id":"made-up-shot"}'
        $held = $p.CanRead; [void](Send-Route '/api/looks/picture/drop' '{"id":"made-up-shot"}')
        $gone.status -eq 409 -and $gone.json.error -match 'Take it again' -and $noCut.status -eq 409 -and $odd.status -eq 409 -and $noCut.json.error -and $held }
    Test-Route 'news/human/cancel: only while the forum asks, and it says "Not now" to that ask alone' {
        $none = Send-Route '/api/news/human/cancel'
        $ask = [hashtable]::Synchronized(@{ state = 'needed'; cancel = $false; show = $false }); $state.NewsJob = [pscustomobject]@{ Box = [hashtable]::Synchronized(@{ check = $ask }) }
        $yes = Send-Route '/api/news/human/cancel'; $said = $ask.cancel -and -not $ask.show
        $ask.state = 'passed'; $ask.cancel = $false; $late = Send-Route '/api/news/human/cancel'; $state.NewsJob = $null
        $none.status -eq 409 -and $yes.status -eq 202 -and $said -and $late.status -eq 409 -and -not $ask.cancel }
    $fix = { param($json) Send-Route '/api/vendors/correct' $json }
    $bought = { @((Invoke-Route '/api/vendors/prices?bought=1').json.corrections) }
    Test-Route 'vendors/correct: what a purchase cost is kept, changed and taken back' {
        $a = & $fix '{"at":1790000000000,"item":"Madeup Lamp","count":2,"costs":[{"currency":" Madeup Fluid ","amount":128}]}'
        $b = & $fix '{"at":1790000000000,"item":"Madeup Lamp","count":3,"costs":[{"currency":"Madeup Fluid","amount":192},{"currency":"Credits","amount":5000}]}'
        $c = & $fix '{"at":1790000000000,"item":"Madeup Gun","count":1,"costs":[{"currency":"Credits","amount":1}]}'
        $file = [IO.File]::ReadAllText((Join-Path $data 'vendors/corrections.json')) | ConvertFrom-Json; $page = @(& $bought)
        $d = & $fix '{"at":1790000000000,"item":"Madeup Lamp","clear":true}'; $e = & $fix '{"at":1790000000000,"item":"Madeup Gun","clear":true}'
        $a.json.corrections -is [array] -and $a.json.corrections[0].costs[0].currency -ceq 'Madeup Fluid' -and @($b.json.corrections).Count -eq 1 -and $b.json.corrections[0].count -eq 3 -and @($b.json.corrections[0].costs).Count -eq 2 -and
            @($c.json.corrections).Count -eq 2 -and @($file.rows).Count -eq 2 -and $page.Count -eq 2 -and @($d.json.corrections).Count -eq 1 -and $e.status -eq 200 -and $e.json.corrections -is [array] -and $e.json.corrections.Count -eq 0 }
    Test-Route 'vendors/correct: a price that is none is refused with the reason, and what was kept stays' {
        [void](& $fix '{"at":1790000000000,"item":"Madeup Lamp","count":2,"costs":[{"currency":"Madeup Fluid","amount":128}]}')
        $was = [IO.File]::ReadAllText((Join-Path $data 'vendors/corrections.json'))
        # (each is right but for one of its three parts)
        $right = @('"at":1790000000000,"item":"Madeup Lamp"', '"count":1', '"costs":[{"currency":"Credits","amount":5}]'); $seven = '"costs":[' + ((@('{"currency":"Credits","amount":5}') * 7) -join ',') + ']'
        $let = @(foreach ($w in @(0, '"item":"Madeup Lamp"'), @(0, '"at":-5,"item":"Madeup Lamp"'), @(0, '"at":1790000000000,"item":""'), @(0, '"at":1790000000000,"item":7'), @(1, '"count":0'), @(1, '"count":1.5'), @(1, '"count":"2"'), @(1, '"x":1'),
                @(2, '"costs":[]'), @(2, '"x":1'), @(2, '"costs":[{"currency":"<b>","amount":5}]'), @(2, '"costs":[{"currency":"Credits","amount":-5}]'), @(2, '"costs":[{"currency":"Credits"}]'), @(2, '"costs":[5]'), @(2, $seven)) {
                $parts = @($right); $parts[$w[0]] = $w[1]; $b = '{' + ($parts -join ',') + '}'; $r = & $fix $b; if ($r.status -ne 400 -or -not $r.json.error) { "$b $($r.status)" } })
        if ($let.Count) { throw ($let -join ', ') }
        [IO.File]::ReadAllText((Join-Path $data 'vendors/corrections.json')) -ceq $was }
    Test-Route 'vendors/correct: a damaged file is set aside, never written over' {
        Remove-Item -LiteralPath (Join-Path $data 'vendors/corrections.json.prev') -Force -ErrorAction SilentlyContinue
        Set-RouteFile (Join-Path $data 'vendors/corrections.json') '{"v":1,"rows":[{"at":17'
        $r = & $fix '{"at":1790000000000,"item":"Madeup Gun","count":1,"costs":[{"currency":"Credits","amount":1}]}'
        $aside = @(Get-ChildItem -LiteralPath (Join-Path $data 'vendors') -Filter 'corrections.json.unreadable-*')
        $r.status -eq 200 -and @($r.json.corrections).Count -eq 1 -and $aside.Count -eq 1 -and [IO.File]::ReadAllText($aside[0].FullName) -ceq '{"v":1,"rows":[{"at":17' }

    # ---------- videos ----------
    $list = Join-Path $settings.ConfigRoot 'videos.json'; $ch1 = 'UC' + ('a' * 22); $ch2 = 'UC' + ('b' * 22)
    $videos = { Set-RouteFile $list ('{"channels":[{"id":"' + $ch1 + '","title":"Madeup One","tags":[],"addedAt":1},{"id":"' + $ch2 + '","title":"Madeup Two","tags":[],"addedAt":2}],"videos":{"madeupVid01":{"tags":["x"],"added":{"title":"Madeup","author":"One","addedAt":3}},"madeupVid02":{"tags":["y"]}}}') }
    $now = { [IO.File]::ReadAllText($list) | ConvertFrom-Json }
    . $videos
    Test-Route 'videos/unfollow: that channel and its kept videos go, the others stay; the last one can go too' {
        $chFile = & $script:rtHelper { param($s, $i) & (Get-Module Pantheon.Videos) { param($s, $i) Get-PantheonVideosChannelFile -Settings $s -Id $i } $s $i } $settings $ch1; Set-RouteFile $chFile '{}'
        $a = Send-Route '/api/videos/unfollow' ('{"id":"' + $ch1 + '"}'); $left = & $now; $again = Send-Route '/api/videos/unfollow' ('{"id":"' + $ch1 + '"}'); $odd = Send-Route '/api/videos/unfollow' '{"id":"../x"}'
        $b = Send-Route '/api/videos/unfollow' ('{"id":"' + $ch2 + '"}'); $page = (Invoke-Route '/api/videos').json
        $a.status -eq 200 -and @($left.channels).Count -eq 1 -and $left.channels[0].id -ceq $ch2 -and -not (Test-Path -LiteralPath $chFile) -and $again.status -eq 400 -and $again.json.problem -ceq 'That channel is not followed' -and $odd.status -eq 400 -and
            $b.status -eq 200 -and @($page.channels).Count -eq 0 -and $left.videos.madeupVid01 }
    . $videos
    Test-Route 'videos/remove: that video goes, the others and the channels stay' {
        $a = Send-Route '/api/videos/remove' '{"id":"madeupVid01"}'; $left = & $now; $again = Send-Route '/api/videos/remove' '{"id":"madeupVid01"}'
        $a.status -eq 200 -and -not $left.videos.PSObject.Properties['madeupVid01'] -and $left.videos.madeupVid02 -and @($left.channels).Count -eq 2 -and $again.status -eq 400 -and $again.json.problem }
    Test-Route 'videos/check: without the player''s own key it says so and asks nobody' {
        $r = Send-Route '/api/videos/check'; $r.status -eq 200 -and $r.json.keySet -eq $false -and $r.json.started -eq $false -and -not $state.VideosJob }
    Test-Route 'videos/check: with it the channels are read, one check at a time, and the key is never sent back' {
        $yt = 'madeup' + ('K' * 30); Set-RouteFile (Join-Path $settings.ConfigRoot 'videos-key.json') ('{"key":"' + $yt + '"}')
        $r = Send-Route '/api/videos/check'; $job = $state.VideosJob; $two = $(if (-not $job.Handle.IsCompleted) { Send-Route '/api/videos/check' } else { $null })
        $same = [object]::ReferenceEquals($job, $state.VideosJob); Wait-Route { $state.VideosJob.Handle.IsCompleted }
        $page = Invoke-Route '/api/videos'
        $r.json.started -eq $true -and (-not $two -or ($two.json.started -eq $false -and $same)) -and $page.json.keySet -eq $true -and $page.json.job.running -eq $false -and ($r.text + $page.text) -notmatch $yt }
    Test-Route 'videos/reset-list: a list that is fine is left alone' {
        $was = [IO.File]::ReadAllText($list); $r = Send-Route '/api/videos/reset-list'; $r.status -eq 400 -and $r.json.problem -and [IO.File]::ReadAllText($list) -ceq $was }
    Test-Route 'videos/reset-list: a damaged list is kept beside the fresh one, and until then nothing writes over it' {
        $bad = '{"channels":[{"id":"UCma'; Set-RouteFile $list $bad
        $no = @('unfollow', 'remove' | ForEach-Object { (Send-Route "/api/videos/$_" ('{"id":"' + $(if ($_ -eq 'remove') { 'madeupVid02' } else { @((Invoke-Route '/api/videos').json.channels)[0].id }) + '"}')).status }) -join ','
        $whole = [IO.File]::ReadAllText($list) -ceq $bad; $r = Send-Route '/api/videos/reset-list'
        $no -ceq '409,400' -and $whole -and $r.status -eq 200 -and [IO.File]::ReadAllText((Join-Path $settings.ConfigRoot $r.json.kept)) -ceq $bad -and @((& $now).channels).Count -ge 1 -and (Send-Route '/api/videos/reset-list').status -eq 400 }

    # ---------- the kept catalogue, the installed files, the alerts ----------
    Test-Route 'catalogue: the kept one of a game version, not sent twice; none, or a name that is no version, is a 404' {
        $v = & $script:rtHelper { & (Get-Module Pantheon.Catalogue) { $script:CatalogueVersion } }
        Set-RouteFile (Join-Path $data 'gamedata/madeup-1/catalogue.json') ('{"version":"' + $v + '","build":"madeup-1","rows":[{"id":"/Lotus/Madeup","name":"Madeup"}]}')
        $a = Invoke-Route '/api/catalogue?build=madeup-1'; $b = Invoke-Route '/api/catalogue?build=madeup-1' -Tag $a.tag
        $no = @('/api/catalogue', '/api/catalogue?build=madeup-2', '/api/catalogue?build=..%2Fmadeup-1', '/api/catalogue?build=..' | ForEach-Object { (Invoke-Route $_).status }) -join ','
        $a.status -eq 200 -and $a.json.rows[0].name -ceq 'Madeup' -and $b.status -eq 304 -and $no -ceq '404,404,404,404' }
    Test-Route 'integrity: a packaged copy''s files against its list: right, changed, missing; a development copy has none' {
        $dev = (Invoke-Route '/api/integrity').json
        $pack = Join-Path $scratch 'pack'; Set-RouteFile (Join-Path $pack 'app/a.txt') 'one'; Set-RouteFile (Join-Path $pack 'b.txt') 'two'
        $h = { param($f) (Get-FileHash -LiteralPath (Join-Path $pack $f) -Algorithm SHA256).Hash.ToLowerInvariant() }
        $man = { param($more) Set-RouteFile (Join-Path $pack 'manifest.json') ('{"version":"0.0.1","needs":"","builtAt":1,"testedChecks":1,"files":[{"path":"app/a.txt","sha256":"' + (& $h 'app/a.txt') + '"},{"path":"b.txt","sha256":"' + (& $h 'b.txt') + '"}' + $more + ']}') }
        $was = $settings.RepoRoot; $settings.RepoRoot = $pack
        try { & $man ''; $fine = (Invoke-Route '/api/integrity').json; & $man ',{"path":"gone.txt","sha256":"00"},{"path":"../x","sha256":"00"}'; Set-RouteFile (Join-Path $pack 'b.txt') 'changed'; $bad = (Invoke-Route '/api/integrity').json } finally { $settings.RepoRoot = $was }
        $dev.packaged -eq $false -and $fine.ok -eq $true -and $fine.checked -eq 2 -and $bad.ok -eq $false -and (@($bad.problems) -join '; ') -ceq 'b.txt: changed or damaged; gone.txt: missing; ../x: bad name in manifest' }
    Test-Route 'integrity: every file that ships has a name the check and the page''s addresses take (letters, digits, _ - . /)' {
        # (2026-12-27) One icon had a "!": the check called a good copy damaged, and the icon was never shown.
        Import-Module (Join-Path $repo 'tools/Pantheon.Release.psm1') -DisableNameChecking
        $ships = @(Get-PantheonShippingFiles -RepoRoot $repo); $odd = @($ships | Where-Object { $_ -notmatch '^[A-Za-z0-9_\-./]+$' })
        if ($odd.Count) { Write-Host ('      ' + ($odd -join ', ')) }
        $ships.Count -gt 1000 -and $odd.Count -eq 0 }
    Test-Route 'alerts: what is picked is given back, a pick that is none is left out, and no picks at all is refused' {
        $a = Invoke-Route '/api/alerts'; $no = @('{}', '{"picks":null}', '{"picks":[]}', '{"picks":"x"}', 'null' | ForEach-Object { (Send-Route '/api/alerts' $_).status }) -join ','
        $same = $state.AlertsAt -eq 5; $r = Send-Route '/api/alerts' '{"picks":{"nonsense":["x"]}}'
        $a.status -eq 200 -and $no -ceq '400,400,400,400,400' -and $same -and $r.status -eq 200 -and $r.text -notmatch 'nonsense' -and $state.AlertsAt -eq 0 -and (Invoke-Route '/api/alerts' -Method 'DELETE').status -eq 405 }

    # ---------- what may need the internet is worked out beside the loop ----------
    Test-Route 'a price whose source does not answer holds nothing up: other questions are answered meanwhile, and the price is sent by the loop''s wait once it is there; the thread''s runspace is let go later' {
        $keep = @{}; foreach ($n in 'PANTHEON_MARKET', 'PANTHEON_PRIME_PRICES') { $keep[$n] = [Environment]::GetEnvironmentVariable($n) }
        $slow = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback), 0; $slow.Start()
        try {
            $env:PANTHEON_MARKET = "http://127.0.0.1:$($slow.LocalEndpoint.Port)"; $env:PANTHEON_PRIME_PRICES = 'off'
            $ask = [System.Net.HttpWebRequest]::Create("http://127.0.0.1:$port/api/market/price"); $ask.Method = 'POST'; $ask.Timeout = 30000; $ask.KeepAlive = $false; $ask.Proxy = $null; $ask.ServicePoint.Expect100Continue = $false
            $ask.Headers.Add('X-Pantheon-Token', $state.Token); $bytes = $utf8.GetBytes('{"name":"Made Up Thing"}'); $ask.ContentLength = $bytes.Length; $s = $ask.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close()
            $answer = $ask.GetResponseAsync(); $came = $script:rtListener.GetContextAsync(); [void]$came.Wait(20000)
            $sw = [Diagnostics.Stopwatch]::StartNew()
            & $script:rtHelper { param($c, $s) Invoke-PantheonRequest -Context $c -State $s } $came.Result $state
            $took = $sw.ElapsedMilliseconds
            $asked = $slow.AcceptTcpClientAsync(); [void]$asked.Wait(20000)
            $script:rtWait = 0; $sw.Restart(); $other1 = (Invoke-Route '/api/duviri/seen').status; $otherMs = $sw.ElapsedMilliseconds; $early = $answer.IsCompleted
            $net = $asked.Result.GetStream(); $line = New-Object byte[] 4096; [void]$net.Read($line, 0, 4096)
            $body = '{"payload":{"statistics_closed":{"90days":[{"median":12,"volume":3}],"48hours":[]}}}'
            $sent = $utf8.GetBytes("HTTP/1.1 200 OK`r`nContent-Type: application/json`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n$body"); $net.Write($sent, 0, $sent.Length); $net.Flush(); $asked.Result.Close()
            $next = $script:rtListener.BeginGetContext($null, $null)
            $was = & $script:rtHelper { param($s, $p) Wait-PantheonRequest -State $s -Pending $p -Ms 4000 } $state $next
            $done = $answer.IsCompleted; [void]$answer.Wait(5000)
            $r = New-Object System.IO.StreamReader($answer.Result.GetResponseStream()); $price = $r.ReadToEnd() | ConvertFrom-Json; $r.Close()
            # (the listener's open question is used up by one more request)
            $last = [System.Net.HttpWebRequest]::Create("http://127.0.0.1:$port/api/duviri/seen"); $last.KeepAlive = $false; $last.Proxy = $null; $last.Headers.Add('X-Pantheon-Token', $state.Token); $lastAnswer = $last.GetResponseAsync()
            $woke = & $script:rtHelper { param($s, $p) Wait-PantheonRequest -State $s -Pending $p -Ms 4000 } $state $next
            $ctx = $script:rtListener.EndGetContext($next); & $script:rtHelper { param($c, $s) Invoke-PantheonRequest -Context $c -State $s } $ctx $state; [void]$lastAnswer.Wait(5000); $lastAnswer.Result.Close()
            $held = $null -ne $state.Outside.Runspace
            & $script:rtHelper { param($s) [void](Receive-PantheonOutsideReads -Reads $s.Outside -NowMs ((Get-PantheonNowMs) + 700000)); Start-Sleep -Milliseconds 300; [void](Receive-PantheonOutsideReads -Reads $s.Outside -NowMs ((Get-PantheonNowMs) + 700000)) } $state
            $said = "took $took other $other1 $otherMs early $early was $was done $done price $($price.price.median) woke $woke held $held gone $($null -eq $state.Outside.Runspace)"
            if (-not ($took -lt 1500 -and $other1 -eq 200 -and $otherMs -lt 1500 -and -not $early -and -not $was -and $done -and $price.price.median -eq 12 -and $woke -and $held -and $null -eq $state.Outside.Runspace)) { throw $said }
            $true
        } finally { $script:rtWait = 20000; $slow.Stop(); foreach ($n in $keep.Keys) { [Environment]::SetEnvironmentVariable($n, $keep[$n]) } } }

    # ---------- a new player's first account (2026-12-27) ----------
    Test-Route 'the first account read is chosen; an inventory also takes the place of a public profile, and of nothing else' {
        $byKey = @{ ('1' * 64) = 'de-profile'; ('2' * 64) = 'aleca' }
        $was = & $script:rtHelper { ${function:Get-PantheonAccounts} }
        try {
            & $script:rtHelper { param($k) $script:rtAccounts = @($k.Keys | ForEach-Object { [pscustomobject]@{ key = $_; source = $k[$_] } }); function script:Get-PantheonAccounts { param($Settings) return $script:rtAccounts } } $byKey
            $ask = { param($chosen, $key, [bool]$inventory) & $script:rtHelper { param($s, $c, $k, $i) Test-PantheonAccountToChoose -State $s -Chosen $c -Key $k -Inventory:$i } $state $chosen $key $inventory }
            $p = '1' * 64; $a = '2' * 64; $new = '3' * 64
            $got = @((& $ask '' $p $false), (& $ask '' $new $true), (& $ask $p $new $true), (& $ask $p $new $false), (& $ask $a $new $true), (& $ask $a $p $false), (& $ask $p $p $true), (& $ask '' '' $true)) -join ' '
            if ($got -cne 'True True True False False False False False') { throw $got }
            $true
        } finally { & $script:rtHelper { param($f) Remove-Variable rtAccounts -Scope Script -ErrorAction SilentlyContinue; Set-Item function:script:Get-PantheonAccounts $f } $was } }
    if ([IO.Path]::DirectorySeparatorChar -eq '\') {   # (reading a profile needs Windows' own JSON reader)
        Test-Route 'account/profile: a player without AlecaFrame who looks up the public profile has an account from then on; a second look at another changes nothing' {
            $names = 'PANTHEON_PROFILE_SOURCE', 'PANTHEON_PROFILE_GAP_MS'; $keep = @{}; foreach ($n in $names) { $keep[$n] = [Environment]::GetEnvironmentVariable($n) }
            $chosen = { [string](& $script:rtHelper { param($s) Get-PantheonUserSettings -Settings $s } $settings).account }
            $wasChosen = & $chosen
            try {
                $env:PANTHEON_PROFILE_SOURCE = Join-Path $repo 'tests\fixtures\profiles'; $env:PANTHEON_PROFILE_GAP_MS = '0'
                & $script:rtHelper { param($s) Save-PantheonUserSettings -Settings $s -Changes @{ account = '' } } $settings
                $one = Send-Route '/api/account/profile' '{"accountId":"aaaaaaaaaaaaaaaaaaaa0016"}'; $first = & $chosen
                $two = Send-Route '/api/account/profile' '{"accountId":"aaaaaaaaaaaaaaaaaaaa0012"}'
                $one.status -eq 200 -and $first -ceq $one.json.key -and $two.status -eq 200 -and $two.json.key -cne $first -and (& $chosen) -ceq $first
            } finally { foreach ($n in $names) { [Environment]::SetEnvironmentVariable($n, $keep[$n]) }; & $script:rtHelper { param($s, $a) Save-PantheonUserSettings -Settings $s -Changes @{ account = $a } } $settings $wasChosen } }
    }

    # ---------- dialogue lines (development builds) ----------
    Test-Route 'dialogue: a player''s build has none and takes no answer; a development one gives the lines without a path, keeps an answer, and says when nothing changed' {
        $held = $state.PSObject.Properties['Dialogue']; $was = $(if ($held) { $held.Value } else { $null })
        try {
            if (-not $held) { $state | Add-Member -NotePropertyName Dialogue -NotePropertyValue $null }
            $state.Dialogue = @{ dev = $false; d = $null }
            $off = Invoke-Route '/api/dialogue'; $no = Send-Route '/api/dialogue/answer' '{"id":"DMadeUpCapsule0010Ikki","answer":"right"}'
            $state.Dialogue = @{ dev = $true; d = $null }
            $empty = Invoke-Route '/api/dialogue'
            $line = New-Object Pantheon.DialogueLine; $line.Id = 'DMadeUpCapsule0010Ikki'; $line.Heard = 3; $state.Dialogue.d.Book.Put($line)
            $yes = Send-Route '/api/dialogue/answer' '{"id":"DMadeUpCapsule0010Ikki","answer":"fixed","words":"A made-up capsule."}'
            $gone = Send-Route '/api/dialogue/answer' '{"id":"DMadeUpNothing0010","answer":"right"}'; $odd = Send-Route '/api/dialogue/answer' '{"id":"DMadeUpCapsule0010Ikki","answer":"perhaps"}'
            $page = Invoke-Route '/api/dialogue'; $same = Invoke-Route "/api/dialogue?since=$($state.Dialogue.d.Book.Changes)"
            $kept = [IO.File]::ReadAllText((Join-Path $data 'dialogue/lines.json'))
            $off.json.off -and $no.status -eq 400 -and $empty.status -eq 200 -and @($empty.json.lines).Count -eq 0 -and $yes.status -eq 200 -and $gone.status -eq 400 -and $gone.json.error -and $odd.status -eq 400 -and
                @($page.json.lines).Count -eq 1 -and $page.json.lines[0].words -ceq 'A made-up capsule.' -and $same.json.same -and $kept -match 'A made-up capsule' -and
                (Invoke-Route '/api/dialogue?picture=DMadeUpCapsule0010Ikki').status -eq 404 -and (Invoke-Route '/api/dialogue?clip=DMadeUpCapsule0010Ikki').status -eq 404
        } finally { $state.Dialogue = $was; Remove-Item -LiteralPath (Join-Path $data 'dialogue') -Recurse -Force -ErrorAction SilentlyContinue } }

    # A made-up copy of Pantheon as the maintainer's development folder, for the page Correct tiles.
    $tileDev = Join-Path $scratch 'tile-dev'
    [void](New-Item -ItemType Directory -Force -Path (Join-Path $tileDev '.git'), (Join-Path $tileDev 'tools')); [IO.File]::WriteAllText((Join-Path $tileDev '.git/config'), "[core]`n[remote `"origin`"]`n`turl = x`n[remote `"dev`"]`n`turl = y`n")
    foreach ($f in 'Send-ReviewedTiles.ps1', 'Pantheon.DevUpdate.psm1') { Copy-Item -LiteralPath (Join-Path $repo "tools/$f") -Destination (Join-Path $tileDev 'tools') }

    Test-Route 'dialogue: a clone of the public repository learns no lines and never listens; the maintainer''s development folder does' {
        $was = $settings.RepoRoot; $held = $state.PSObject.Properties['Dialogue']; $before = $(if ($held) { $held.Value } else { $null }); $clone = Join-Path $scratch 'dialogue-clone'
        [void](New-Item -ItemType Directory -Force -Path (Join-Path $clone '.git')); [IO.File]::WriteAllText((Join-Path $clone '.git/config'), "[core]`n[remote `"origin`"]`n`turl = x`n")
        try {
            $state.PSObject.Properties.Remove('Dialogue'); $settings.RepoRoot = $clone; $player = Invoke-Route '/api/dialogue'
            $state.PSObject.Properties.Remove('Dialogue'); $settings.RepoRoot = $tileDev; $own = Invoke-Route '/api/dialogue'
            $player.json.off -and $own.status -eq 200 -and -not $own.json.PSObject.Properties['off']
        } finally {
            $settings.RepoRoot = $was; $state.PSObject.Properties.Remove('Dialogue'); if ($held) { $state | Add-Member -NotePropertyName Dialogue -NotePropertyValue $before }
        } }

    Test-Route 'tiles/fix: only the maintainer''s development folder corrects tiles: not an installed copy, a download or a clone of the public repository; nothing is read, changed or sent there' {
        $was = $settings.RepoRoot; $bad = @(); $shared = Join-Path $settings.DataRoot 'tiles'
        $installed = Join-Path $scratch 'tile-installed'; $clone = Join-Path $scratch 'tile-clone'; $second = Join-Path $scratch 'tile-second'; $secondClone = Join-Path $scratch 'tile-second-clone'
        try {
            # (each with the sending script, which a release does not hold: the address refuses before it looks for it)
            foreach ($d in $installed, $clone, $second, $secondClone) { [void](New-Item -ItemType Directory -Force -Path $d); Copy-Item -LiteralPath (Join-Path $tileDev 'tools') -Destination $d -Recurse }
            [void](New-Item -ItemType Directory -Force -Path (Join-Path $clone '.git')); [IO.File]::WriteAllText((Join-Path $clone '.git/config'), "[remote `"origin`"]`n`turl = https://example.invalid/dev`n[branch `"dev`"]`n`tremote = origin`n")
            # (second working folders, of the development folder and of the clone)
            foreach ($p in @($second, $tileDev), @($secondClone, $clone)) { $at = Join-Path $p[1] '.git/worktrees/w'; [void](New-Item -ItemType Directory -Force -Path $at); [IO.File]::WriteAllText((Join-Path $at 'commondir'), "../..`n"); [IO.File]::WriteAllText((Join-Path $p[0] '.git'), "gitdir: $at`n") }
            foreach ($d in $installed, $clone, $secondClone, (Join-Path $scratch 'no-such-folder'), '') {
                $settings.RepoRoot = $d
                foreach ($q in '', '?map=1', '?map=1&like=0', '?map=1&suggest=1%2C0', '?same=abcdefghijkl', '?send=1', '?later=1') { $r = Invoke-Route "/api/tiles/fix$q"; if ($r.json.off -ne $true -or @($r.json.PSObject.Properties).Count -ne 1) { $bad += "$d GET $q" } }
                foreach ($do in 'join', 'keep', 'pass', 'split', 'move', 'door', 'review', 'odd', 'undo', 'redo', 'send') { $r = Send-Route '/api/tiles/fix' ('{"do":"' + $do + '","map":"1","a":1,"b":2}'); if ($r.json.off -ne $true) { $bad += "$d POST $do" } }
            }
            foreach ($d in $tileDev, $second) { $settings.RepoRoot = $d; if ((Invoke-Route '/api/tiles/fix?send=1').json.can -ne $true) { $bad += "$d is not let in" } }
            $none = Invoke-Route '/api/tiles/fix' -Key ''
        } finally { $settings.RepoRoot = $was }
        if ($bad.Count) { Write-Host ('   ' + ($bad -join '; ')) }
        -not $bad.Count -and $none.status -ge 401 -and $none.status -le 403 -and -not (Test-Path -LiteralPath $shared) }

    Test-Route 'tiles/fix: what takes longer is given a number, and the answer is asked for by it' {
        $was = $settings.RepoRoot
        try {
            $settings.RepoRoot = $tileDev
            $first = Send-Route '/api/tiles/fix' '{"do":"undo"}'; if ($first.status -eq 500) { return $env:OS -ne 'Windows_NT' }   # (the tile library's code is for Windows)
            $r = $first; for ($i = 0; $i -lt 200 -and $r.json.PSObject.Properties['later']; $i++) { Start-Sleep -Milliseconds 50; $r = Invoke-Route "/api/tiles/fix?later=$($r.json.later)" }
            $none = Invoke-Route '/api/tiles/fix?later=999999'; $bad = Send-Route '/api/tiles/fix' '{"do":"nothing"}'
        } finally { $settings.RepoRoot = $was }
        $first.status -eq 200 -and $r.json.problem -eq 'There is nothing to undo.' -and $none.status -eq 404 -and $bad.status -eq 400 }

    Test-Route 'tiles/tags: every copy reads what happens in a tile; only the maintainer''s development folder changes it, and not into something odd' {
        $was = $settings.RepoRoot; $file = Join-Path $settings.DataRoot 'tiles/library/tags.json'; $ask = { param($Do, $Kind) '{"tile":"abcdefghijkl","do":"' + $Do + '","kind":"' + $Kind + '","mission":"MT_INTEL","label":"B","at":[5,-7]}' }
        try {
            $other = Join-Path $scratch 'tile-installed'; $settings.RepoRoot = $other   # (not the folder of these checks: on the maintainer's PC that is a development one)
            $none = Invoke-Route '/api/tiles/tags'; $off = Send-Route '/api/tiles/tags' (& $ask 'yes' 'spy-vault'); $kept = Test-Path -LiteralPath $file; $look = Invoke-Route '/api/tiles/tags?read=1'; $start = Send-Route '/api/tiles/tags' '{"do":"read"}'
            $settings.RepoRoot = $tileDev; $edit = Invoke-Route '/api/tiles/tags'; $yes = Send-Route '/api/tiles/tags' (& $ask 'yes' 'spy-vault')
            $first = $none.status -eq 200 -and -not $none.json.edit -and @($none.json.kinds).Count -gt 20 -and -not @($none.json.tags.PSObject.Properties).Count -and $off.json.off -and $look.json.off -and $start.json.off -and -not $kept -and $edit.json.edit
            if ($yes.status -eq 500) { return $first -and $env:OS -ne 'Windows_NT' }   # (the tile library's code is for Windows)
            $odd = @((Send-Route '/api/tiles/tags' (& $ask 'yes' 'No Kind')), (Send-Route '/api/tiles/tags' '[1]'), (Send-Route '/api/tiles/tags' '{"tile":"../x","do":"yes","kind":"start"}'), (Send-Route '/api/tiles/tags' '{"tile":"abcdefghijkl","do":"other","kind":"spy-vault","mission":"MT_INTEL","label":"B"}'))
            $move = Send-Route '/api/tiles/tags' '{"tile":"abcdefghijkl","do":"spot-move","kind":"spy-vault","mission":"MT_INTEL","label":"B","at":[5,-7],"to":[6,40]}'
            $lost = Send-Route '/api/tiles/tags' '{"tile":"abcdefghijkl","do":"spot-no","kind":"spy-vault","mission":"MT_INTEL","label":"B","at":[500,500]}'
            $left = Invoke-Route '/api/tiles/tags?read=1'; $settings.RepoRoot = $other; $read = Invoke-Route '/api/tiles/tags'
        } finally { $settings.RepoRoot = $was; Remove-Item -LiteralPath (Split-Path $file) -Recurse -Force -ErrorAction SilentlyContinue }
        $tag = @($read.json.tags.abcdefghijkl)
        $first -and $left.json.left -eq 0 -and -not $left.json.running -and $yes.status -eq 200 -and $yes.json.problem -eq '' -and -not @($odd | Where-Object { $_.status -ne 200 -or -not $_.json.problem }).Count -and $tag.Count -eq 1 -and $tag[0].kind -eq 'spy-vault' -and $tag[0].by -eq 'yes' -and $move.json.problem -eq '' -and $lost.json.problem -and @($tag[0].spots).Count -eq 1 -and "$($tag[0].spots[0])" -eq '6 40 0 0 1' }

    Test-Route 'tiles/fix: the reviewed tiles are counted, and sent only when asked; a failed sending says why' {
        $was = $settings.RepoRoot; $ready = Join-Path $settings.DataRoot 'tiles/share-ready.json'; $to = Join-Path $scratch 'tiles.git'; $keep = @($env:PANTHEON_TEST, $env:PANTHEON_TILES_REPO)
        $wait = { for ($i = 0; $i -lt 300; $i++) { $r = (Invoke-Route '/api/tiles/fix?send=1').json; if (-not $r.running) { return $r }; Start-Sleep -Milliseconds 100 } }
        try {
            $settings.RepoRoot = $tileDev; $env:PANTHEON_TEST = '1'; $env:PANTHEON_TILES_REPO = ''
            [void](New-Item -ItemType Directory -Force -Path (Split-Path $ready)); $git = @(Get-Command git -CommandType Application)[0].Path; [void](& $git init -q --bare $to)
            [IO.File]::WriteAllText($ready, '{"sets":{"Lua_Orokin":[{"ref":"abcdefghijkl","name":"","reviewed":1,"scale":250,"q":90,"full":1,"outline":[0,0,9,0,9,9],"walls":[],"doors":[]},{"ref":"abcdefghijkm","name":"","scale":250,"q":90,"full":1,"outline":[0,0,9,0,9,9],"walls":[],"doors":[]}]},"retired":[]}')
            $first = (Invoke-Route '/api/tiles/fix?send=1').json; [void](Send-Route '/api/tiles/fix' '{"do":"send"}'); $no = & $wait
            $env:PANTHEON_TILES_REPO = $to.Replace('\', '/'); [void](Send-Route '/api/tiles/fix' '{"do":"send"}'); $yes = & $wait; [void](Send-Route '/api/tiles/fix' '{"do":"send"}'); $again = & $wait
            $there = (& $git "--git-dir=$to" show tiles:reviewed.json) -join ''
        } finally { $settings.RepoRoot = $was; $env:PANTHEON_TEST = $keep[0]; $env:PANTHEON_TILES_REPO = $keep[1]; Remove-Item -LiteralPath (Split-Path $ready), $to -Recurse -Force -ErrorAction SilentlyContinue }
        $first.can -and $first.tiles -eq 1 -and $null -eq $first.sent -and $no.problem -eq 'A test sends nothing.' -and $yes.sent -eq 1 -and -not $yes.same -and -not $yes.problem -and $again.same -and $there -match 'abcdefghijkl' -and $there -notmatch 'abcdefghijkm' }

    # ---------- no address without a check ----------
    Test-Route 'every address of the helper is named in a check: a new one gets its own' {
        $has = New-Object 'System.Collections.Generic.HashSet[string]'
        foreach ($f in @(Get-ChildItem -LiteralPath (Join-Path $repo 'tools'), (Join-Path $repo 'tests') -Recurse -File | Where-Object { @('.ps1', '.js', '.html') -contains $_.Extension })) { foreach ($m in [regex]::Matches([IO.File]::ReadAllText($f.FullName), '/api/[A-Za-z0-9/-]*[A-Za-z0-9]')) { [void]$has.Add($m.Value) } }
        $all = @([regex]::Matches([IO.File]::ReadAllText((Join-Path $repo 'helper/Pantheon.Helper.psm1')), "'(/api/[A-Za-z0-9/-]*[A-Za-z0-9])'") | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
        $let = @($all | Where-Object { -not $has.Contains($_) })
        if ($let.Count) { throw "in no check: $($let -join ', ')" }
        $all.Count -gt 150 }

    # ---------- keeping a picture for good needs Windows' own drawing ----------
    if ([IO.Path]::DirectorySeparatorChar -eq '\') {
        Test-Route 'looks/picture/keep: the held picture becomes that item and config''s, once' {
            $item = '/Lotus/Powersuits/MadeUp/Frame'; $bmp = New-Object System.Drawing.Bitmap 64, 36; $g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::Teal); $g.Dispose()
            $shot = & $cut { param($s, $k, $i, $b) New-PantheonLookShot -Settings $s -Key $k -Item $i -Config 1 -Bitmap $b -Cut $false } $settings $key $item $bmp; $bmp.Dispose()
            $body = '{"id":"' + $shot.id + '","mode":"plain"}'; $r = Send-Route '/api/looks/picture/keep' $body; $again = Send-Route '/api/looks/picture/keep' $body
            $kept1 = (Invoke-Route "/api/looks/picture?key=$key&item=$([uri]::EscapeDataString($item))&config=1").json
            $r.status -eq 200 -and $r.json.ok -and $kept1.exists -and $again.status -eq 409 }
    }
    Test-Route 'none of all this ended in an internal error' { if ($state.Failed) { throw $state.Failed }; $true }
} catch {
    $script:rtBad++; $script:rtRun++
    Write-Output ('FAIL the checks stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    foreach ($l in $listener, $ai) { if ($l) { try { $l.Close() } catch { } } }
    foreach ($k in $kept.Keys) { [Environment]::SetEnvironmentVariable($k, $kept[$k]) }
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:rtRun) checks, $($script:rtBad) failed"
exit [int][bool]$script:rtBad
