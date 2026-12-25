# Pantheon: predicted Helminth invigoration offers (session s47; Windows PowerShell 5.1).
#
# What it does: keeps, per account, the three Warframes the game offered for invigoration each week (as the page
# reads them from the account) and, when the player has switched the lookup on, asks the community site browse.wf
# which three it will offer next, with their buffs. It keeps every prediction beside what the game then really
# offered, so the page can say how often the predictions were right and warn when they were not.
# Why a lookup: the method is browse.wf's own and runs on its server (oracle.browse.wf; not in its public code).
# What it sends, ONLY with the setting "invigorationLookup" on (off by default; the owner's yes, 2026-11-27, is for
# his own account): one request per week and set of offers to https://oracle.browse.wf/invigorations with the
# player's in-game name (the text before "#"), the three Warframes offered before (game ids) and whether those are
# this week's. Nothing else. The request is logged without the name.
# What it refuses: a lookup with the setting off, without a usable name or without three offers; an answer that is
# not three Warframes with three offensive and three utility invigorations (game ids of exactly that shape).
# Tests: PANTHEON_INVIGORATIONS points at a made-up answer file ('off': never ask).
# (s57) Pantheon now works the offers out itself, on this PC (app/js/engine/invigorations.js): the page gets only a
# CRC-32 of the name (nameCrc, what the game's roll uses; never the name), and sends back its prediction for the coming
# week, which is kept ("native", once per week and set of offers) so it can be held against what the game then offers.
# Nothing is sent anywhere for that. Asking browse.wf stays as it was: off unless switched on.

Set-StrictMode -Version 2.0

Import-Module (Join-Path $PSScriptRoot 'Pantheon.SourceDown.psm1') -Force   # (perf pass 3) a source that does not answer is left alone
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')   # (2026-12-23) Write-PantheonJsonFile (not -Force: whoever loaded it keeps it)

$script:InvUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:InvSuit = '^/Lotus/Powersuits/[A-Za-z0-9]{1,40}/[A-Za-z0-9]{1,60}$'
$script:InvOffensive = '^/Lotus/Upgrades/Invigorations/Offensive/OffensiveInvigoration[A-Za-z]{1,40}$'
$script:InvUtility = '^/Lotus/Upgrades/Invigorations/Utility/UtilityInvigoration[A-Za-z]{1,40}$'
$script:InvName = '^[A-Za-z0-9._-]{4,24}$'
$script:InvWeekZeroMs = 1391990400000L
$script:InvWeekMs = 604800000L
$script:InvKeepWeeks = 60
$script:InvRetryMs = 3600000L
$script:InvTried = @{}
$script:InvCrcTable = $null
# (perf pass 3, 2026-12-18) The lookup is made on the helper's thread when the player presses it. With browse.wf not
# answering it waited 20 s, and every other answer to the page with it; a failed try was remembered for that one week
# and set of offers only. Now the wait is 10 s (the answer is under 20 KB), and a host that did not answer is not asked
# for ten minutes (Pantheon.SourceDown), whatever the offers; the predictions kept are shown meanwhile.
$script:InvDown = @{}
$script:InvTimeoutSec = 10

function Get-PantheonInvigorationWeek { param([long]$NowMs) return [long][Math]::Floor(($NowMs - $script:InvWeekZeroMs) / $script:InvWeekMs) }

function Get-PantheonInvProp {
    param($Object, [string]$Name)
    if ($null -eq $Object) { return $null }
    if ($Object -is [System.Collections.IDictionary]) { if ($Object.Contains($Name)) { return $Object[$Name] } else { return $null } }
    $p = $Object.PSObject.Properties[$Name]
    if ($p) { return $p.Value }
    return $null
}

function ConvertTo-PantheonInvigorationName {
    # A player name as browse.wf wants it: the text before "#", letters, digits, dot, underscore and dash only
    # (platform marks and other signs dropped). '' when what is left is not a name.
    param($Value)
    if ($Value -isnot [string]) { return '' }
    $n = (($Value -split '#')[0] -replace '[^A-Za-z0-9._-]', '')
    if ($n -cmatch $script:InvName) { return $n }
    return ''
}

function Get-PantheonInvigorationName {
    # The name to ask with and where it is from: the one typed in the settings, else the name the account last
    # logged in with (the game's EE.log, read on this PC; s57), else the account's public profile.
    param($Settings, [string]$Key, [string]$Typed, [string]$Logged = '')
    $n = ConvertTo-PantheonInvigorationName -Value $Typed
    if ($n) { return @{ name = $n; from = 'typed' } }
    $n = ConvertTo-PantheonInvigorationName -Value $Logged
    if ($n) { return @{ name = $n; from = 'log' } }
    if ($Key -match '^[0-9a-f]{64}$') {
        $path = Join-Path (Join-Path (Join-Path $Settings.DataRoot 'accounts') $Key) 'source-de-profile.json'
        if (Test-Path -LiteralPath $path) {
            try { $n = ConvertTo-PantheonInvigorationName -Value ([string](Get-PantheonInvProp ([System.IO.File]::ReadAllText($path, $script:InvUtf8) | ConvertFrom-Json) 'displayName')) } catch { $n = '' }
            if ($n) { return @{ name = $n; from = 'profile' } }
        }
    }
    return @{ name = ''; from = '' }
}

function Get-PantheonCrc32 {
    # CRC-32 (the zlib one) of a string's UTF-8 bytes, as a number 0..4294967295.
    param([string]$Text)
    # Worked in [long]: Windows PowerShell reads 0xEDB88320 and 0xFFFFFFFF as negative Int32s.
    $poly = 3988292384L; $all = 4294967295L
    if (-not $script:InvCrcTable) {
        $t = New-Object 'long[]' 256
        for ($n = 0; $n -lt 256; $n++) { $c = [long]$n; for ($k = 0; $k -lt 8; $k++) { if ($c -band 1L) { $c = $poly -bxor ($c -shr 1) } else { $c = $c -shr 1 } }; $t[$n] = $c }
        $script:InvCrcTable = $t
    }
    $crc = $all
    foreach ($b in $script:InvUtf8.GetBytes($Text)) { $crc = $script:InvCrcTable[[int](($crc -bxor [long]$b) -band 255L)] -bxor ($crc -shr 8) }
    return ($crc -bxor $all)
}

function ConvertTo-PantheonInvigorationSuits {
    # Three different Warframe ids, or $null.
    param($Value)
    $list = @(@($Value) | Where-Object { $_ -is [string] -and $_ -cmatch $script:InvSuit } | Select-Object -Unique)
    if ($list.Count -ne 3 -or @($Value).Count -ne 3) { return $null }
    return @($list)
}

function Get-PantheonInvigorationPath {
    param($Settings, [string]$Key)
    return (Join-Path (Join-Path (Join-Path $Settings.DataRoot 'accounts') $Key) 'invigorations.json')
}

# (2026-12-23, Iris's reading of cb4596c6) A history that could not be read (held by another program past the read's
# tries, or read in the moment of a move) is never taken for no weeks by a save: the read marks its path, and
# Save-PantheonInvigorationHistory writes nothing for it until a read of it succeeds (the page's next ask saves again).
# A damaged file is read from its .prev when that reads.
$script:InvReadRefused = @{}   # path -> $true while the last read of it was refused

function Read-PantheonInvigorationHistory {
    # weeks: "<week>" -> @{ actual = @(3 ids) | $null; seenAt; predicted = @{ suits; offensive; utility; askedAt; from; peek } | $null }.
    param($Settings, [string]$Key)
    $weeks = [ordered]@{}
    $path = Get-PantheonInvigorationPath -Settings $Settings -Key $Key
    $text = $null
    try { $text = Read-PantheonFileSteady -Path $path } catch { $script:InvReadRefused[$path] = $true; return $weeks }
    [void]$script:InvReadRefused.Remove($path)
    $doc = $null
    if ($null -ne $text) { try { $doc = $text | ConvertFrom-Json } catch { $doc = $null } }
    if ($null -ne $text -and $null -eq $doc) { try { $pt = Read-PantheonFileSteady -Path ($path + '.prev'); if ($null -ne $pt) { $doc = $pt | ConvertFrom-Json } } catch { $doc = $null } }
    if ($null -ne $doc) {
        try {
            $stored = Get-PantheonInvProp $doc 'weeks'
            if ($stored) {
                foreach ($p in @($stored.PSObject.Properties | Sort-Object { [long]$_.Name } | Select-Object -Last $script:InvKeepWeeks)) {
                    if ($p.Name -notmatch '^\d{1,6}$') { continue }
                    $entry = [ordered]@{ actual = $null; seenAt = 0L; predicted = $null; native = $null }
                    $actual = ConvertTo-PantheonInvigorationSuits -Value (Get-PantheonInvProp $p.Value 'actual')
                    if ($actual) { $entry.actual = @($actual); $s = 0L; [void][long]::TryParse([string](Get-PantheonInvProp $p.Value 'seenAt'), [ref]$s); $entry.seenAt = $s }
                    $pred = ConvertTo-PantheonInvigorationAnswer -Value (Get-PantheonInvProp $p.Value 'predicted')
                    if ($pred) {
                        $src = Get-PantheonInvProp $p.Value 'predicted'
                        $a = 0L; [void][long]::TryParse([string](Get-PantheonInvProp $src 'askedAt'), [ref]$a)
                        $pred.askedAt = $a; $pred.peek = ((Get-PantheonInvProp $src 'peek') -eq $true)
                        $from = ConvertTo-PantheonInvigorationSuits -Value (Get-PantheonInvProp $src 'from')
                        $pred.from = $(if ($from) { @($from) } else { @() })
                        $entry.predicted = $pred
                    }
                    $nat = ConvertTo-PantheonInvigorationAnswer -Value (Get-PantheonInvProp $p.Value 'native')
                    if ($nat) {
                        $src = Get-PantheonInvProp $p.Value 'native'
                        $from = ConvertTo-PantheonInvigorationSuits -Value (Get-PantheonInvProp $src 'from')
                        $a = 0L; [void][long]::TryParse([string](Get-PantheonInvProp $src 'at'), [ref]$a)
                        if ($from) { $nat.from = @($from); $nat.at = $a; $entry.native = $nat }
                    }
                    if ($entry.actual -or $entry.predicted -or $entry.native) { $weeks[$p.Name] = $entry }
                }
            }
        } catch { $weeks = [ordered]@{} }
    }
    return $weeks
}

function Save-PantheonInvigorationHistory {
    param($Settings, [string]$Key, $Weeks)
    $path = Get-PantheonInvigorationPath -Settings $Settings -Key $Key
    if ($script:InvReadRefused.ContainsKey($path)) { return }   # (2026-12-23) weeks from a refused read: nothing written
    $dir = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $json = ConvertTo-Json -InputObject ([ordered]@{ version = 1; weeks = $Weeks }) -Depth 6
    # (2026-12-23, Iris's reading of 582072d3) Put in place in one step, the old one copied to .prev first
    # (Write-PantheonJsonFile, tried again while the file is held or opened just then): Move-Item -Force removed the file
    # and then moved, so a stop or a reader between the two found no history of the weeks.
    Write-PantheonJsonFile -Path $path -Json $json
}

function ConvertTo-PantheonInvigorationAnswer {
    # browse.wf's answer (or a stored prediction), checked: @{ suits; offensive; utility } with three of each, or $null.
    param($Value)
    if ($null -eq $Value) { return $null }
    $suits = ConvertTo-PantheonInvigorationSuits -Value (Get-PantheonInvProp $Value 'suits')
    $off = Get-PantheonInvProp $Value 'offensiveUpgrades'; if ($null -eq $off) { $off = Get-PantheonInvProp $Value 'offensive' }
    $uti = Get-PantheonInvProp $Value 'defensiveUpgrades'; if ($null -eq $uti) { $uti = Get-PantheonInvProp $Value 'utility' }
    $off = @(@($off) | Where-Object { $_ -is [string] -and $_ -cmatch $script:InvOffensive })
    $uti = @(@($uti) | Where-Object { $_ -is [string] -and $_ -cmatch $script:InvUtility })
    if (-not $suits -or $off.Count -ne 3 -or $uti.Count -ne 3) { return $null }
    return [ordered]@{ suits = @($suits); offensive = @($off); utility = @($uti) }
}

function Test-PantheonInvigorationKey { param([string]$Key) return ($Key -match '^[0-9a-f]{64}$') }

function Get-PantheonInvigorations {
    # Notes what the account shows this time (the offers of the week they were rolled for) and returns everything
    # the page needs to show and judge a prediction. Asks nobody.
    # -Week / -Offers: InfestedFoundry.InvigorationIndex and InvigorationSuitOfferings as the page read them.
    # -Native (s57): Pantheon's own prediction from the page, { week, suits, offensive, utility, from }, kept for its
    # week (this one or the next) unless one made from the same offers is kept already.
    # -LoggedName: the name in the game's log for this account, used when none is typed (s57).
    param($Settings, [string]$Key, $Week, $Offers, [string]$Setting, [string]$TypedName, [long]$NowMs, $Native = $null, [string]$LoggedName = '')
    if (-not (Test-PantheonInvigorationKey -Key $Key) -or -not (Test-Path -LiteralPath (Join-Path (Join-Path $Settings.DataRoot 'accounts') $Key) -PathType Container)) { return [ordered]@{ ok = $false; error = 'Unknown account' } }
    $weeks = Read-PantheonInvigorationHistory -Settings $Settings -Key $Key
    $suits = ConvertTo-PantheonInvigorationSuits -Value $Offers
    $w = -1L
    if ([string]$Week -match '^\d{1,6}$') { $w = [long][string]$Week }
    $nowWeek = Get-PantheonInvigorationWeek -NowMs $NowMs
    if ($suits -and $w -ge 0 -and $w -le $nowWeek) {
        $k = [string]$w
        if (-not $weeks.Contains($k)) { $weeks[$k] = [ordered]@{ actual = $null; seenAt = 0L; predicted = $null; native = $null } }
        if (-not $weeks[$k].actual -or (@($weeks[$k].actual) -join '|') -ne ($suits -join '|')) {
            $weeks[$k].actual = @($suits); $weeks[$k].seenAt = $NowMs
            Save-PantheonInvigorationHistory -Settings $Settings -Key $Key -Weeks $weeks
        }
    }
    if ($null -ne $Native) {
        $nat = ConvertTo-PantheonInvigorationAnswer -Value $Native
        $from = ConvertTo-PantheonInvigorationSuits -Value (Get-PantheonInvProp $Native 'from')
        $nw = -1L; if ([string](Get-PantheonInvProp $Native 'week') -match '^\d{1,6}$') { $nw = [long][string](Get-PantheonInvProp $Native 'week') }
        if ($nat -and $from -and ($nw -eq $nowWeek -or $nw -eq $nowWeek + 1)) {
            $k = [string]$nw
            if (-not $weeks.Contains($k)) { $weeks[$k] = [ordered]@{ actual = $null; seenAt = 0L; predicted = $null; native = $null } }
            $had = $weeks[$k].native
            if (-not $had -or (@($had.from) -join '|') -ne (@($from) -join '|')) {
                $nat.from = @($from); $nat.at = $NowMs; $weeks[$k].native = $nat
                Save-PantheonInvigorationHistory -Settings $Settings -Key $Key -Weeks $weeks
            }
        }
    }
    $name = Get-PantheonInvigorationName -Settings $Settings -Key $Key -Typed $TypedName -Logged $LoggedName
    # nameFound: a name Pantheon found by itself (not typed), for the page to fill its box with; it stays on this PC.
    return [ordered]@{ ok = $true; setting = $(if ($Setting -eq 'on') { 'on' } else { 'off' }); hasName = [bool]$name.name; nameFrom = $name.from
        nameFound = $(if ($name.from -eq 'log' -or $name.from -eq 'profile') { $name.name } else { '' })
        nameCrc = $(if ($name.name) { Get-PantheonCrc32 -Text $name.name } else { $null })
        week = $nowWeek; account = [ordered]@{ week = $(if ($w -ge 0) { $w } else { $null }); offers = $(if ($suits) { @($suits) } else { @() }) }; weeks = $weeks }
}

function Invoke-PantheonInvigorationLookup {
    # Asks browse.wf for the next offers after the account's (this week's when the account's are last week's, next
    # week's when they are this week's) and keeps the answer. One request per week and set of offers; a failed try
    # is not repeated within the hour.
    param($Settings, [string]$Key, $Week, $Offers, [string]$Setting, [string]$TypedName, [long]$NowMs, [string]$LoggedName = '')
    $state = Get-PantheonInvigorations -Settings $Settings -Key $Key -Week $Week -Offers $Offers -Setting $Setting -TypedName $TypedName -NowMs $NowMs -LoggedName $LoggedName
    if (-not $state.ok) { return $state }
    $fail = { param($why) $state.problem = $why; return $state }
    if ($state.setting -ne 'on') { return (& $fail 'The lookup is switched off') }
    $name = Get-PantheonInvigorationName -Settings $Settings -Key $Key -Typed $TypedName -Logged $LoggedName
    if (-not $name.name) { return (& $fail 'Pantheon does not know your in-game name: type it in, or connect your public profile') }
    $suits = @($state.account.offers)
    if ($suits.Count -ne 3 -or $null -eq $state.account.week) { return (& $fail 'Your account shows no three invigoration offers to start from') }
    $peek = ([long]$state.account.week -eq [long]$state.week)
    $forWeek = [string]$(if ($peek) { [long]$state.week + 1 } else { [long]$state.week })
    $weeks = $state.weeks
    if ($weeks.Contains($forWeek) -and $weeks[$forWeek].predicted -and (@($weeks[$forWeek].predicted.from) -join '|') -eq ($suits -join '|')) { $state.asked = $false; return $state }
    $source = $env:PANTHEON_INVIGORATIONS
    if (-not $source) { $source = 'https://oracle.browse.wf/invigorations' }
    if ($source -eq 'off') { return (& $fail 'Asking is switched off on this PC') }
    $tryKey = $Key + '|' + $forWeek + '|' + ($suits -join '|')
    if ($script:InvTried.ContainsKey($tryKey) -and ($NowMs - $script:InvTried[$tryKey]) -lt $script:InvRetryMs) { return (& $fail 'The last try failed; Pantheon asks again within the hour') }
    $down = Get-PantheonSourceDownWords -Book $script:InvDown -Source $source -NowMs $NowMs -Name 'browse.wf'
    if ($down) { return (& $fail $down) }
    $problem = ''; $answer = $null; $bytes = 0L; $noAnswer = $false
    # (perf pass 3) plain http only to this PC itself: a test's stand-in server; the name is never sent unencrypted
    $isWeb = ($source -match '^https://' -or $source -match '^http://127\.0\.0\.1[:/]')
    try {
        if ($isWeb) {
            $query = ConvertTo-Json -Compress -InputObject ([ordered]@{ n = $name.name; s = @($suits); p = $peek })
            $r = Invoke-WebRequest -Uri ($source + '?' + [Uri]::EscapeDataString($query)) -UseBasicParsing -TimeoutSec $script:InvTimeoutSec -UserAgent 'Pantheon'
            $text = [string]$r.Content
        } else {
            $text = [System.IO.File]::ReadAllText($source, $script:InvUtf8)
        }
        $bytes = $text.Length
        if ($bytes -gt 20000) { throw 'The answer is too large' }
        $answer = ConvertTo-PantheonInvigorationAnswer -Value ($text | ConvertFrom-Json)
        if (-not $answer) { throw 'The answer is not three Warframes with their invigorations' }
    } catch { $problem = $_.Exception.Message; $noAnswer = Test-PantheonSourceNoAnswer -Exception $_.Exception }
    try {
        $logDir = Join-Path $Settings.DataRoot 'logs'
        if (-not (Test-Path -LiteralPath $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }
        $entry = [ordered]@{ at = $NowMs; url = $(if ($isWeb) { $source + '?(your name and offers)' } else { 'file' }); ok = (-not $problem); bytes = $bytes; problem = $problem }
        [System.IO.File]::AppendAllText((Join-Path $logDir 'requests.jsonl'), (($entry | ConvertTo-Json -Compress) + "`n"), $script:InvUtf8)
    } catch { }
    if ($problem -and $noAnswer) {
        $script:InvTried[$tryKey] = $NowMs
        Set-PantheonSourceDown -Book $script:InvDown -Source $source -NowMs $NowMs
        return (& $fail ('browse.wf did not answer (' + $problem + '); Pantheon asks again in 10 minutes'))
    }
    if ($problem) { $script:InvTried[$tryKey] = $NowMs; return (& $fail ('browse.wf could not be asked: ' + $problem)) }
    Clear-PantheonSourceDown -Book $script:InvDown -Source $source
    $answer.askedAt = $NowMs; $answer.peek = $peek; $answer.from = @($suits)
    if (-not $weeks.Contains($forWeek)) { $weeks[$forWeek] = [ordered]@{ actual = $null; seenAt = 0L; predicted = $null; native = $null } }
    $weeks[$forWeek].predicted = $answer
    Save-PantheonInvigorationHistory -Settings $Settings -Key $Key -Weeks $weeks
    $state.weeks = $weeks; $state.asked = $true
    return $state
}

function Reset-PantheonInvigorationState {
    # Tests: forget what this run remembers (the failed tries, the hosts that did not answer).
    $script:InvTried = @{}
    $script:InvDown = @{}
}

Export-ModuleMember -Function Get-PantheonCrc32, Get-PantheonInvigorations, Invoke-PantheonInvigorationLookup, ConvertTo-PantheonInvigorationName, ConvertTo-PantheonInvigorationAnswer, Get-PantheonInvigorationWeek, Reset-PantheonInvigorationState
