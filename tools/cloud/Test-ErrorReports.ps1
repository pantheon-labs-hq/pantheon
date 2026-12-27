# Sending what went wrong in Pantheon (helper/Pantheon.ErrorReports.psm1) against a stand-in relay, or against a private
# local copy of the real one (-Relay http://127.0.0.1:port). Made-up errors only. Exit code 1 when a check fails.
param([string]$Relay = '')
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot)
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('error-reports-' + [guid]::NewGuid().ToString('N')); [void](New-Item -ItemType Directory (Join-Path $scratch 'problems'))
$env:PANTHEON_TEST = '1'; $env:PANTHEON_ERROR_SHARE = '1'; $env:PANTHEON_RELAY = $(if ($Relay) { $Relay } else { 'https://relay.example.test' })
$S = [pscustomobject]@{ DataRoot = $scratch; ConfigRoot = (Join-Path $scratch 'config') }
$script:bad = 0; $script:n = 0
function Check([string]$what, [bool]$ok, $got = '') { $script:n++; if (-not $ok) { $script:bad++; "FAIL $what ($got)" } }
$H = [long]3600000; $T = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
try {
    Import-Module (Join-Path $root 'helper/Pantheon.Relay.psm1') -Force -DisableNameChecking
    Import-Module (Join-Path $root 'helper/Pantheon.ErrorReports.psm1') -Force -DisableNameChecking
    $global:calls = New-Object System.Collections.ArrayList; $global:answer = @{ status = 200; text = '{"ok":true,"kept":1}' }; $global:open = 'true'
    if (-not $Relay) {
        & (Get-Module Pantheon.ErrorReports) {
            function script:Invoke-PantheonRelayRequest { param($Settings, $Url, $Method, $Path, $BodyText) [void]$global:calls.Add(@{ path = $Path; body = $BodyText }); return $global:answer }
            function script:Get-PantheonRelayInfo { param($Settings, $NowMs) [void]$global:calls.Add(@{ path = '/v1/info'; body = '' }); return @{ ok = $true; url = 'https://relay.example.test'; info = '{"errors":' + $global:open + ',"privacy":"https://relay.example.test/privacy"}' } }
        }
    }
    $log = Join-Path $scratch 'problems/problems.jsonl'
    function Log([long]$at, [hashtable]$with = @{}) {
        $e = @{ at = $at; version = '0.1.94'; from = 'helper'; step = 'Live: clues'; type = 'System.IO.IOException'; problem = 'It failed after 12 tries'; stack = 'Sync-PantheonLiveClues Pantheon.Live.psm1:120 < Go C:\Users\Ana.ps1:3'; count = 1; detail = 'made-up figure 312' }
        foreach ($k in $with.Keys) { $e[$k] = $with[$k] }
        [IO.File]::AppendAllText($log, (ConvertTo-Json -Compress -InputObject $e) + "`n")
    }
    function Go([long]$at, [string]$setting = 'on') { return (Send-PantheonErrorReports -Settings $S -Setting $setting -NowMs $at -App '0.1.94' -Win '10.0.26100' -Names 'Ana Lind', 'ANAS-PC') }
    function Posts { return , @($global:calls | Where-Object { $_.path -eq '/v1/errors' }) }
    function Last { return ((Posts)[-1].body | ConvertFrom-Json) }
    function State([string]$setting = 'on') { return (Get-PantheonErrorShareState -Settings $S -Setting $setting -App '0.1.94' -Names 'Ana Lind', 'ANAS-PC') }

    foreach ($pair in ([IO.File]::ReadAllText((Join-Path $root 'tests/fixtures/error-texts.json'), [Text.Encoding]::UTF8) | ConvertFrom-Json)) {
        $got = ConvertTo-PantheonErrorText -Text $pair[0]; Check "cleaned: $($pair[1])" ($got -ceq $pair[1]) $got
    }
    Check 'this PC''s own names go wherever they stand' ((ConvertTo-PantheonErrorText -Text 'ana lind on ANAS-PC, not Banana' -Names 'Ana Lind', 'ANAS-PC', 'an') -ceq '<name> on <name>, not Banana') (ConvertTo-PantheonErrorText -Text 'ana lind on ANAS-PC, not Banana' -Names 'Ana Lind', 'ANAS-PC', 'an')
    $f = Get-PantheonErrorFrames -Stack 'Update-PantheonTrail<Process> Pantheon.Trail.psm1:12 < Go C:\Users\Ana\own.ps1:3 < main.js:9'
    Check 'a stack keeps plain places alone' (($f -join '|') -ceq 'Update-PantheonTrail<Process> Pantheon.Trail.psm1:12|main.js:9') ($f -join '|')
    Check 'without a stack its one place counts' ((Get-PantheonErrorFrames -Where 'Pantheon.Trail.psm1:7')[0] -eq 'Pantheon.Trail.psm1:7')

    Check 'no notice while nothing went wrong' (-not (State).notice -and (Go $T) -eq 'notice')
    Log ($T + 1); Log ($T + 2) @{ count = 5; problem = 'It failed after 99 tries' }; Log ($T + 3) @{ step = 'Trail'; problem = "Cannot open 'C:\Users\Ana Lind\x.json' for Ana Lind" }
    Check 'then the notice is due, and not with the switch off' ((State).notice -and -not (State 'off').notice)
    Check 'and the page can show what would go' (@((State).next).Count -eq 2 -and (State).next[0].n -eq 5) (ConvertTo-Json (State).next -Depth 4 -Compress)
    Check 'nothing goes before the notice, not even a look at the relay' ((Go ($T + $H)) -eq 'notice' -and $calls.Count -eq 0) $calls.Count
    Set-PantheonErrorShareSeen -Settings $S -NowMs ($T + $H)

    if ($Relay) {
        Check 'the real relay takes a report' ((Go ($T + $H)) -eq 'sent' -and (State).sent -eq 2) (State).sent
        Check 'and there is nothing left to send' ((Go ($T + 3 * $H)) -eq 'nothing')
    } else {
        $global:open = 'false'
        Check 'nothing goes to a relay that takes no reports' ((Go ($T + $H)) -eq 'closed' -and (Posts).Count -eq 0)
        $global:open = 'true'; $t0 = $T + 30 * $H
        Check 'a report goes' ((Go $t0) -eq 'sent' -and (Posts).Count -eq 1)
        $b = Last; $raw = (Posts)[0].body
        Check 'with the known fields alone' ((@($b.PSObject.Properties.Name) -join ',') -eq 'v,app,win,errors' -and (@($b.errors[0].PSObject.Properties.Name) -join ',') -eq 'src,step,type,msg,stack,n,first') $raw
        Check 'one kind counted together, a new one marked first' ($b.errors.Count -eq 2 -and $b.errors[0].n -eq 5 -and $b.errors[0].first -eq 1 -and $b.errors[0].stack[0] -eq 'Sync-PantheonLiveClues Pantheon.Live.psm1:120') $raw
        Check 'and no name, folder or time' ($raw -notmatch 'Ana|Lind|Users|x\.json' -and $raw -notmatch [string]$T) $raw
        Check 'what the list keeps under detail stays on this PC' (($raw -notmatch 'made-up figure') -and [IO.File]::ReadAllText($log) -match 'made-up figure') $raw
        Check 'nothing twice' ((Go ($t0 + 2 * $H)) -eq 'nothing')
        Log ($t0 + 3); Check 'an hour between two' ((Go ($t0 + $H / 2)) -eq 'wait' -and (Go ($t0 + 2 * $H)) -eq 'sent')
        Check 'a kind sent before is not a first' ((Last).errors[0].first -eq 0)
        Log ($t0 + 4) @{ version = '0.1.95' }; [void](Go ($t0 + 4 * $H))
        Check 'but it is in a new version, which is named' ((Last).errors[0].first -eq 1 -and (Last).app -eq '0.1.95')

        Log ($t0 + 5) @{ step = 'While off' }; Check 'with the switch off nothing goes' ((Go ($t0 + 6 * $H) 'off') -eq 'off')
        Check 'and what went wrong then never does' ((Go ($t0 + 30 * $H)) -eq 'nothing')
        $t1 = [long]([Math]::Floor(($t0 + 72 * $H) / (24 * $H)) * 24 * $H)
        foreach ($i in 0..24) { Log ($t1 + $i) @{ step = 'Step ' + [char](97 + $i) } }
        Check 'twenty kinds at most in one' ((Go ($t1 + $H)) -eq 'sent' -and (Last).errors.Count -eq 20)
        Check 'the rest in the next' ((Go ($t1 + 2 * $H)) -eq 'sent' -and (Last).errors.Count -eq 5) (Last).errors.Count
        $sent = 2; foreach ($hr in 3..23) { Log ($t1 + $hr * $H); if ((Go ($t1 + $hr * $H + 1)) -eq 'sent') { $sent++ } }
        Check 'four a day at most' ($sent -eq 4) $sent
        $t2 = $t1 + 48 * $H; [void](Go ($t2 - $H)); Log $t2
        $global:answer = @{ status = 429; text = '{"error":"limit"}' }
        Check 'turned away, it waits a day' ((Go ($t2 + 1)) -eq 'failed' -and (Go ($t2 + 23 * $H)) -eq 'wait')
        $global:answer = @{ status = 0; text = '' }; Check 'without an answer it tries again' ((Go ($t2 + 25 * $H)) -eq 'failed')
        $global:answer = @{ status = 200; text = '{}' }; Check 'and then it goes' ((Go ($t2 + 27 * $H)) -eq 'sent')
        Log ($t2 + 28 * $H); $global:answer = @{ status = 400; text = '{}' }
        Check 'one the relay finds out of shape is passed over' ((Go ($t2 + 29 * $H)) -eq 'failed' -and (Go ($t2 + 31 * $H)) -eq 'nothing')
        $t3 = $t2 + 32 * $H; $global:answer = @{ status = 200; text = '{}' }
        function Mark([long]$at, [string]$step) { [IO.File]::AppendAllText($log, (ConvertTo-Json -Compress -InputObject @{ at = $at; version = '0.1.94'; from = 'helper'; step = $step }) + "`n") }
        Mark $t3 'Pantheon stopped'; Mark ($t3 + 1) 'Pantheon 0.1.94 started'
        Check 'a start after a stop is no crash' ((Go ($t3 + $H)) -eq 'nothing')
        Log ($t3 + 2) @{ step = 'Trail' }; Mark ($t3 + 3) 'Pantheon 0.1.94 started'; [void](Go ($t3 + 25 * $H)); $crash = @((Last).errors | Where-Object { $_.src -eq 'crash' })
        Check 'a start without a stop is one, with the problem before it' ($crash.Count -eq 1 -and $crash[0].msg -eq 'The last problem before it: Trail') (Posts)[-1].body
        Log ($t3 + 4) @{ count = 7 }; [void](Go ($t3 + 27 * $H))
        Check 'a new run counts from nothing' ((Last).errors[0].n -eq 7) (Posts)[-1].body
        [IO.File]::AppendAllText($log, "{broken`n"); [IO.File]::WriteAllText((Join-Path $scratch 'errors/share.json'), '{broken')
        Check 'a broken record asks the player again and sends nothing' ((Go ($t3 + 80 * $H)) -eq 'notice' -and (State).notice)
        $env:PANTHEON_ERROR_SHARE = ''
        Check 'this version has the reports on by itself, and still asks first' ((Go ($t3 + 90 * $H)) -eq 'notice' -and (State).ready)
    }
} finally { Remove-Item -LiteralPath $scratch -Recurse -Force }
"$($script:n - $script:bad) of $script:n error report checks passed"
exit [int][bool]$script:bad
