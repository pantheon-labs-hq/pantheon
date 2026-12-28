Set-StrictMode -Version Latest

# (2026-12-28, the owner: "Both, please" to a dialogue log for each mission and alerts for lines you choose) What was said
# on the radio in a mission, and telling the player when a line they picked comes. Windows PowerShell 5.1.
#
# What it reads: the codes the game's log gives its radio lines, as Pantheon.Live.psm1 kept them on the mission
# (activity['radio']: { id; at; heard }). A code such as DTauSurvivalLifeSuppIncoming1250Ikki holds the topic, a number and
# the speaker. app\data\radio-lines.json turns it into plain words; the log never holds the spoken words themselves, and
# nothing here listens to the game or looks at the screen. A code the table does not know says so, never the code itself.
# What it keeps: accounts\<key>\mission-radio.jsonl, one line a mission, the newest RadioKeep:
#   { startedAt, endedAt, node, lines: [[ms from the start, code], ...] }
# Codes and times only, never a player's name, so that better words later also reach old missions. Nothing is sent.
# With no account loaded nothing is kept. Only in a build that learns the spoken words (a development build) are they shown
# beside a line (-WordsOf); they are not kept here.
# The alerts: the picks are Pantheon.Alerts' `lines` ("topic:<id>", "who:<name>"). A line that comes is told over the game as
# a live event, during the mission: it would be worth nothing after it. The same topic by the same speaker is told once
# in RadioAgainMs. The log is written up to some 10 s late, so an alert can come after the voice.

Import-Module (Join-Path $PSScriptRoot 'Pantheon.AccountStores.psm1')   # the account playing, and its folder
Import-Module (Join-Path $PSScriptRoot 'Pantheon.Account.psm1')         # Write-PantheonJsonFile

$script:RadioName = 'mission-radio.jsonl'
$script:RadioKeep = 500
$script:RadioAgainMs = 15000   # (a minute hid real ones: the next Exolizer often turns 20 to 40 s after the last)
$script:RadioUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:RadioTable = $null
$script:RadioKnown = @{}   # code -> its words, so that each code is looked up once

function Get-PantheonRadioTable {
    # The table as { topics: [{ id; text; with; once; pick; rx }]; speakers: [{ end; name; pick }], longest first }. A table that can't be read is an empty one.
    if ($script:RadioTable) { return $script:RadioTable }
    $topics = New-Object System.Collections.ArrayList; $speakers = @()
    try {
        $j = [IO.File]::ReadAllText([IO.Path]::Combine($PSScriptRoot, '..', 'app', 'data', 'radio-lines.json'), $script:RadioUtf8) | ConvertFrom-Json
        foreach ($t in $j.topics) { [void]$topics.Add(@{ id = [string]$t.id; text = [string]$t.text; with = [string]$(if ($t.PSObject.Properties['with']) { $t.with }); once = [long]$(if ($t.PSObject.Properties['once']) { $t.once } else { 0 }); pick = -not $t.PSObject.Properties['pick']; rx = New-Object regex ([string]$t.match), 'CultureInvariant' }) }
        $speakers = @($(foreach ($s in 'speakers', 'names') { $j.$s.PSObject.Properties | ForEach-Object { @{ end = $_.Name; name = [string]$_.Value; pick = $s -eq 'speakers' } } }) | Sort-Object { -$_.end.Length })
    } catch { Write-Host "Radio lines: their names can't be read: $($_.Exception.Message)" }
    $script:RadioTable = @{ topics = $topics; speakers = $speakers }
    return $script:RadioTable
}

function Get-PantheonRadioWords {
    # A code in plain words: { topic; text; who }, each '' when it is not known.
    param([string]$Id)
    $had = $script:RadioKnown[$Id]
    if ($had) { return $had }
    $table = Get-PantheonRadioTable
    $out = @{ topic = ''; text = ''; with = ''; once = 0L; who = '' }
    foreach ($t in $table.topics) { if ($t.rx.IsMatch($Id)) { $out.topic = $t.id; $out.text = $t.text; $out.with = $t.with; $out.once = $t.once; break } }
    foreach ($s in $table.speakers) { if ($Id.EndsWith($s.end, [StringComparison]::Ordinal)) { $out.who = $s.name; break } }
    # (some codes name the speaker in the middle: only whole words of a code count)
    if (-not $out.who) { foreach ($s in $table.speakers) { if ($s.end.Length -ge 4 -and $Id -cmatch ($s.end + '(?=[A-Z0-9_])')) { $out.who = $s.name; break } } }
    if ($script:RadioKnown.Count -gt 2000) { $script:RadioKnown = @{} }
    $script:RadioKnown[$Id] = $out
    return $out
}

function Get-PantheonRadioText {
    # A line as it is told: "Ikki: life support is on its way".
    param($Words)
    $said = $(if ($Words.text) { $Words.text } else { "a line Pantheon can't name yet" })
    if (-not $Words.who) { return $(if ($Words.text) { $Words.text.Substring(0, 1).ToUpperInvariant() + $Words.text.Substring(1) } else { 'A line Pantheon can''t name yet' }) }
    if ($Words.with) { return $Words.with.Replace('{who}', $Words.who) }   # "Hokra Zef has arrived"
    return $Words.who + ': ' + $said
}

function Test-PantheonRadioPicked {
    # Is this line one the player picked?
    param($Words, $Picks)
    foreach ($p in @($Picks)) {
        if (-not $p) { continue }
        if ($Words.topic -and $p -ceq ('topic:' + $Words.topic)) { return $true }
        if ($Words.who -and $p -ceq ('who:' + $Words.who)) { return $true }
    }
    return $false
}

function Test-PantheonRadioRepeat {
    # The same event told a second time (a Hokra brother speaks again 35.8 s after he came)? -Last: text -> when it was last said.
    param($Words, [string]$Text, [long]$At, [hashtable]$Last)
    if (-not $Words.once) { return $false }
    $was = $Last[$Text]; $Last[$Text] = $At
    return [bool]($null -ne $was -and $At -ge [long]$was -and $At - [long]$was -le $Words.once)
}

function Update-PantheonRadio {
    # At every look at the log: the lines that came get their words, those picked are told, and a mission that is over has
    # its lines kept. -PicksOf: gives the alert picks' `lines`, asked only when a line came. -Tell: { param($At, $Text) } puts a live event that is shown over the game.
    param($Settings, $Live, [scriptblock]$PicksOf, [scriptblock]$Tell, [scriptblock]$WordsOf)
    $picks = $null
    foreach ($slot in 'previous', 'activity') {
        $a = $Live[$slot]
        if (-not $a -or -not $a.Contains('radio')) { continue }
        $list = $a['radio']
        foreach ($l in $list) {
            if ($l.Contains('text')) { continue }
            $w = Get-PantheonRadioWords -Id $l.id
            $l['text'] = Get-PantheonRadioText -Words $w; $l['topic'] = $w.topic; $l['who'] = $w.who; $l['words'] = [string]$(if ($WordsOf) { & $WordsOf $l.id })
            if (-not $a.Contains('radioLast')) { $a['radioLast'] = @{} }
            if (Test-PantheonRadioRepeat -Words $w -Text $l.text -At ([long]$l.at) -Last $a['radioLast']) { $l['repeat'] = $true; continue }
            if ([long]$l.at -lt [long]$a.startedAt) { continue }   # said in the hub or on the way, before the mission began
            if ($null -eq $picks) { $picks = @(if ($PicksOf) { & $PicksOf }) }
            if (-not $Tell -or -not (Test-PantheonRadioPicked -Words $w -Picks $picks)) { continue }
            if (-not $Live['radioTold']) { $Live['radioTold'] = @{} }
            $last = $Live['radioTold'][$l.text]
            if ($last -and [Math]::Abs([long]$l.at - [long]$last) -lt $script:RadioAgainMs) { continue }
            $Live['radioTold'][$l.text] = [long]$l.at
            $l['told'] = $true
            & $Tell ([long]$l.at) $l.text
        }
        if ($a.kind -ne 'mission' -or $a.state -ne 'ended' -or -not $a.endedAt -or -not $a.startedAt) { continue }
        $mark = "$($a.startedAt)|$($a.endedAt)|$($list.Count)"
        if ([string]$Live["radio-$slot"] -ceq $mark) { continue }
        $Live["radio-$slot"] = $mark   # (first, so that a failure is told once, not at every look)
        [void](Save-PantheonMissionRadio -Settings $Settings -Activity $a)
    }
}

function Save-PantheonMissionRadio {
    # Puts a mission's lines in the file of the account playing, in the place of an earlier copy of the same mission with no
    # more lines. Gives $true when the file was written.
    param($Settings, $Activity, [int]$Keep = $script:RadioKeep)
    $a = $Activity
    if (-not $a -or -not $a.Contains('radio') -or -not $a['radio'].Count) { return $false }
    $key = Get-PantheonPlayAccountKey -Settings $Settings
    if (-not $key) { return $false }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:RadioName -Key $key
    # (a file that is there and cannot be read throws, and is left as it is)
    $lines = @(if ([IO.File]::Exists($path)) { [IO.File]::ReadAllLines($path, $script:RadioUtf8) | Where-Object { $_ } })
    $said = @($a['radio'] | Where-Object { [long]$_.at -ge [long]$a.startedAt } | ForEach-Object { '[' + ([long]$_.at - [long]$a.startedAt) + ',"' + $_.id + '"]' })
    if (-not $said.Count) { return $false }   # only talk from before it began
    $head = '{"startedAt":' + [long]$a.startedAt + ','
    $line = $head + '"endedAt":' + [long]$a.endedAt + ',"node":' + (ConvertTo-Json -InputObject ([string]$a.node) -Compress) + ',"lines":[' + ($said -join ',') + ']}'
    $had = @($lines | Where-Object { $_.StartsWith($head, [StringComparison]::Ordinal) })
    if ($had.Count -and $had[-1].Length -ge $line.Length) { return $false }
    $lines = @($lines | Where-Object { -not $_.StartsWith($head, [StringComparison]::Ordinal) }) + $line
    if ($lines.Count -gt $Keep) { $lines = @($lines | Select-Object -Last $Keep) }
    Write-PantheonJsonFile -Path $path -Json (($lines -join "`n") + "`n")
    return $true
}

function Get-PantheonMissionRadio {
    # The kept lines of one mission in words, first to last: @([ordered]@{ at; text; topic; who; words }), empty when it has none.
    # -At: when the mission began; the record's start and the live one's may differ by some seconds.
    param($Settings, [string]$Key, [long]$At, [scriptblock]$WordsOf)
    $out = New-Object System.Collections.ArrayList
    if ($Key -notmatch '^[0-9a-f]{64}$' -or $At -le 0) { return , $out }
    $path = Get-PantheonAccountStorePath -Settings $Settings -Name $script:RadioName -Key $Key
    if (-not [IO.File]::Exists($path)) { return , $out }
    $best = $null; $off = 300001L
    foreach ($line in [IO.File]::ReadAllLines($path, $script:RadioUtf8)) {
        $m = [regex]::Match($line, '^\{"startedAt":(\d{1,15}),.*\]\}$')
        if (-not $m.Success) { continue }
        $d = [Math]::Abs([long]$m.Groups[1].Value - $At)
        if ($d -lt $off) { $off = $d; $best = $line }
    }
    if (-not $best) { return , $out }
    $row = $best | ConvertFrom-Json; $last = @{}
    foreach ($l in $row.lines) {
        $w = Get-PantheonRadioWords -Id ([string]$l[1])
        $at1 = [long]$row.startedAt + [long]$l[0]; $text = Get-PantheonRadioText -Words $w
        if (Test-PantheonRadioRepeat -Words $w -Text $text -At $at1 -Last $last) { continue }
        [void]$out.Add([ordered]@{ at = $at1; text = $text; topic = $w.topic; who = $w.who; words = [string]$(if ($WordsOf) { & $WordsOf ([string]$l[1]) }) })
    }
    return , $out
}

function Get-PantheonRadioChoices {
    # What can be picked: { topics: [{ id; text }], speakers: [name] }, for Kairos's Alerts tab.
    $t = Get-PantheonRadioTable
    $seen = @{}
    return [ordered]@{
        topics = @($t.topics | Where-Object { $_.pick -and -not $seen.ContainsKey($_.id) } | ForEach-Object { $seen[$_.id] = $true; [ordered]@{ id = $_.id; text = $_.text.Substring(0, 1).ToUpperInvariant() + $_.text.Substring(1) } })
        speakers = @($t.speakers | Where-Object { $_.pick } | ForEach-Object { $_.name } | Sort-Object -Unique)
    }
}

Export-ModuleMember -Function Get-PantheonRadioWords, Get-PantheonRadioText, Update-PantheonRadio, Save-PantheonMissionRadio, Get-PantheonMissionRadio, Get-PantheonRadioChoices
