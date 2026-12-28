# Pantheon helper: Warframe's dialogue lines, learned hearing by hearing (2026-12-27). The owner: "a way for Pantheon to learn
# what each dialogue transmission is by watching the screen for the transmission box and listening to the transmission audio
# signature", "a page that can give what pantheon parses a human review", and of the listening: "very lightweight, not create
# waste data, and keep a rolling recording of only the warframe output".
#
# What it does while a mission is played, in a development build only (the owner: "Yes, on my PC only"):
#   - the game's log names a line (Add-PantheonLiveVoiceLine, Pantheon.Live.psm1);
#   - a thread of its own looks at the places where the game draws a line's box and reads name and words (Windows' text
#     recognition on this PC), a few times while a box is up;
#   - VoiceListener keeps the marks of the last 90 seconds of Warframe's own sound (GameSound, PantheonSound.cs).
#   DialogueBook (PantheonDialogue.cs) puts the three together.
# In a Fornax Spy the same listener learns the sound of a pressed console (PantheonPressCue.cs, Update-PantheonPressCue).
# What it keeps, in <data>\dialogue: lines.json (each line's words, speaker, counts and the player's answers), sounds.json (each
# line's marks: pairs of tones, from which no speech can be made again) and pictures\ (the box of a line that waits for its
# review: at most 200, each deleted with the answer), presses.json (how loud three bands were around the newest 16 pressed consoles),
# medallions.json (one round of each tileset's medallion hum, how loud eleven bands are). No sound is ever written. Nothing is sent.
# What it can hold of other people: a squad mate's voice in the game's own voice chat can leave marks in a line's first
# hearing; marks that don't come again are dropped at the next ones. Names of players in the squad are never kept with an event.
Set-StrictMode -Version 2.0

$script:DialogueMaxPictures = 200
$script:DialogueSaveMs = 300000        # while playing, at most this often; and when a mission ends
$script:DialogueUtf8 = New-Object System.Text.UTF8Encoding($false)
$script:DialogueJson = $null

function Get-PantheonDialogueFolder { param($Settings) return (Join-Path $Settings.DataRoot 'dialogue') }

function Get-PantheonDialogueNow { return [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }

function ConvertTo-PantheonDialogueText {
    # Words for a file or the page: no control signs, one space between words, at most so many letters.
    param([string]$Text, [int]$Max = 300)
    $t = ([regex]::Replace([string]$Text, '[\x00-\x1F\x7F]+', ' ') -replace '\s{2,}', ' ').Trim()
    if ($t.Length -gt $Max) { $t = $t.Substring(0, $Max) }
    return $t
}

function New-PantheonDialogue {
    # The book, filled from its files. The C# (PantheonVoice.cs, PantheonVoiceListen.cs, PantheonDialogue.cs) is loaded first.
    param($Settings)
    $d = @{ Dir = (Get-PantheonDialogueFolder -Settings $Settings); Book = (New-Object Pantheon.DialogueBook); Ear = $null; EarPid = 0; Reader = $null; Retired = (New-Object System.Collections.ArrayList)
        SavedAt = (Get-PantheonDialogueNow); SavedChanges = 0; ListenAt = [long]0; TickAt = [long]0; EventId = 0; Which = ''; Problem = ''; ReadBad = $false }
    Read-PantheonDialogueStore -D $d
    return $d
}

function Read-PantheonDialogueStore {
    # Fills the book. A file that can't be read is left alone and nothing is written over it until the player's answers could be
    # read again (ReadBad); its .prev is tried first.
    param($D)
    $path = Join-Path $D.Dir 'lines.json'; $v = $null
    foreach ($p in $path, ($path + '.prev')) {
        if (-not [IO.File]::Exists($p)) { continue }
        try { $v = [IO.File]::ReadAllText($p, $script:DialogueUtf8) | ConvertFrom-Json; $null = $v.lines; $D.ReadBad = $false; break } catch { $v = $null; $D.ReadBad = $true }
    }
    if ($D.ReadBad) { $D.Problem = 'The file of learned lines could not be read, so nothing new is saved.'; return }
    if (-not $v) { return }
    $b = $D.Book; $b.Next = [int]$v.next; $b.PlayedMs = [double]$v.playedMs
    foreach ($e in @($v.events)) { if ($e) { $b.EventCounts[[string]$e.kind] = [int]$e.n } }
    foreach ($o in @($v.lines)) {
        if (-not $o -or -not $o.id) { continue }
        $l = New-Object Pantheon.DialogueLine
        $l.Id = [string]$o.id; $l.Code = [bool]$o.code; $l.Speaker = [string]$o.speaker; $l.Words = [string]$o.words; $l.Meaning = [string]$o.meaning; $l.Answer = [string]$o.answer; $l.Doubt = [bool]$o.doubt
        foreach ($k in 'Heard', 'InLog', 'InBox', 'InSound', 'Agreed', 'Against', 'Missions', 'SoundRight', 'SoundWrong', 'Refused') { $l.$k = [int]$o.($k.Substring(0, 1).ToLowerInvariant() + $k.Substring(1)) }
        foreach ($k in 'LeadMs', 'FirstAt', 'LastAt', 'AnsweredAt') { $l.$k = [long]$o.($k.Substring(0, 1).ToLowerInvariant() + $k.Substring(1)) }
        $pic = [string]$o.picture; if ($pic -match '^\d{1,17}\.jpg$') { $l.Picture = $pic }
        foreach ($s in @($o.said)) { if ($s) { $l.Said[[string]$s.t] = [int]$s.n } }
        foreach ($m in @($o.modes)) { if ($m) { $l.Modes[[string]$m.t] = [int]$m.n } }
        foreach ($t in @($o.ties)) { if ($t) { $x = New-Object Pantheon.DialogueTie; $x.Kind = [string]$t.kind; $x.Times = [int]$t.n; foreach ($g in @($t.gaps)) { $x.Gaps.Add([int]$g) }; $l.Ties[$x.Kind] = $x } }
        $b.Put($l)
    }
    [void]$b.DropNotices()
    # The marks can be learned again: without their file the lines stay and only the ear begins anew.
    try {
        $sp = Join-Path $D.Dir 'sounds.json'
        if ([IO.File]::Exists($sp)) {
            $s = [IO.File]::ReadAllText($sp, $script:DialogueUtf8) | ConvertFrom-Json
            foreach ($o in @($s.lines)) { if ($o -and $b.Get([string]$o.id)) { $x = [Pantheon.VoiceBook]::Unpack([string]$o.id, [int]$o.heard, [string]$o.marks); if ($x) { $b.Sounds.Put($x) } } }
        }
    } catch { $D.Problem = 'The learned sounds could not be read. They are learned again.' }
    Remove-PantheonDialoguePictures -D $D
}

function Remove-PantheonDialoguePictures {
    # Deletes pictures no line has any more, and past the limit those of the lines least in need of a review. Only files this
    # module wrote (a number and .jpg) in its own folder.
    param($D)
    $dir = Join-Path $D.Dir 'pictures'
    if (-not [IO.Directory]::Exists($dir)) { [void]$D.Book.TakeGone(); return }
    foreach ($n in $D.Book.TakeGone()) { if ($n -match '^\d{1,17}\.jpg$') { try { [IO.File]::Delete((Join-Path $dir $n)) } catch { } } }
    $keep = @{}
    $with = @($D.Book.Lines | Where-Object { $_.Picture } | Sort-Object -Property @{ Expression = { $_.Wait }; Descending = $true })
    for ($i = 0; $i -lt $with.Count; $i++) { if ($i -lt $script:DialogueMaxPictures) { $keep[$with[$i].Picture] = $true } else { $with[$i].Picture = '' } }
    $old = [DateTime]::UtcNow.AddMinutes(-10)   # a picture just written may wait for its line
    foreach ($f in [IO.Directory]::GetFiles($dir, '*.jpg')) {
        $n = [IO.Path]::GetFileName($f)
        if ($n -match '^\d{1,17}\.jpg$' -and -not $keep.ContainsKey($n) -and [IO.File]::GetLastWriteTimeUtc($f) -lt $old) { try { [IO.File]::Delete($f) } catch { } }
    }
}

function Save-PantheonDialogue {
    # Writes what was learned, when something changed. -AnswerOnly: the lines, not the marks (they wait for the next save). -Write: how a file is put in place (Write-PantheonJsonFile in the helper).
    param($D, [scriptblock]$Write, [switch]$AnswerOnly)
    if ($D.ReadBad -or ($D.Book.Changes -eq $D.SavedChanges -and ($AnswerOnly -or -not $D['SoundsDue']))) { return $false }
    [void][IO.Directory]::CreateDirectory($D.Dir)
    $b = $D.Book; $count = $b.Changes; $all = $b.Lines
    $pairs = { param($h) @(foreach ($k in @($h.Keys)) { [ordered]@{ t = $k; n = $h[$k] } }) }
    $lines = @(foreach ($l in $all) {
        [ordered]@{ id = $l.Id; code = $l.Code; speaker = $l.Speaker; words = $l.Words; meaning = $l.Meaning; answer = $l.Answer; doubt = $l.Doubt
            heard = $l.Heard; inLog = $l.InLog; inBox = $l.InBox; inSound = $l.InSound; agreed = $l.Agreed; against = $l.Against; missions = $l.Missions
            soundRight = $l.SoundRight; soundWrong = $l.SoundWrong; refused = $l.Refused; leadMs = $l.LeadMs; firstAt = $l.FirstAt; lastAt = $l.LastAt; answeredAt = $l.AnsweredAt
            picture = $l.Picture; said = @(& $pairs $l.Said); modes = @(& $pairs $l.Modes)
            ties = @(foreach ($t in @($l.Ties.Values)) { [ordered]@{ kind = $t.Kind; n = $t.Times; gaps = @($t.Gaps) } }) }
    })
    $events = @(foreach ($k in @($b.EventCounts.Keys)) { [ordered]@{ kind = $k; n = $b.EventCounts[$k] } })
    & $Write (Join-Path $D.Dir 'lines.json') (ConvertTo-Json ([ordered]@{ v = 1; next = $b.Next; playedMs = [long]$b.PlayedMs; events = $events; lines = $lines }) -Depth 6 -Compress)
    $D.SavedChanges = $count; $D.SavedAt = Get-PantheonDialogueNow
    if ($AnswerOnly) { $D['SoundsDue'] = $true } else {
        $D['SoundsDue'] = $false
        $marks = @(foreach ($s in @($b.Sounds.Lines)) { [ordered]@{ id = $s.Id; heard = $s.Heard; marks = [Pantheon.VoiceBook]::Pack($s) } })
        & $Write (Join-Path $D.Dir 'sounds.json') (ConvertTo-Json ([ordered]@{ v = 1; lines = $marks }) -Depth 4 -Compress)
        try { [IO.File]::Delete((Join-Path $D.Dir 'sounds.json.prev')) } catch { }   # (they can be learned again: no second copy)
    }
    Remove-PantheonDialoguePictures -D $D
    return $true
}

# --- What happens around a line ---

function Get-PantheonDialogueEventName {
    # A live event as something that comes again: its words without numbers and what follows them, or '' for one that is
    # not used. An event with a player's name is never used.
    param($Event, [string[]]$Players = @())
    if (@('objective', 'boss', 'rain', 'fissure', 'result') -notcontains [string]$Event.kind) { return '' }
    $t = [string]$Event.text
    foreach ($p in $Players) { if ($p -and $t.IndexOf($p, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return '' } }
    $t = [regex]::Split($t, '[:;(,.]|\s-\s')[0]
    $t = ([regex]::Replace($t, '\s*\S*\d\S*', '') -replace '\s{2,}', ' ').Trim()
    if ($t.Length -lt 5 -or $t.Length -gt 60) { return '' }
    return $t
}

# --- The box on the screen: a thread of its own ---

$script:DialogueScript = {
    param($Box)
    try {
        Add-Type -AssemblyName System.Drawing
        Import-Module (Join-Path $Box.ModuleDir 'Pantheon.RelicScreen.psm1') -Force
        [Pantheon.Vision]::SetCaller('dialogue')
        [Threading.Thread]::CurrentThread.Priority = [Threading.ThreadPriority]::BelowNormal
        $places = @('right', 'left', 'middle'); $px = New-Object byte[] 0
        $up = $null; $hot = [long]0; $Box.Ready = $true
        $cpu = New-Object Diagnostics.Stopwatch; $meter = [bool][GC].GetMethod('GetAllocatedBytesForCurrentThread')   # what this thread has made, for a development build's memory line
        # A box that went: what it said longest is handed over.
        $close = {
            if ($up -and $up.words.Length -ge 6) {
                $s = New-Object Pantheon.DialogueSeen
                $s.From = $up.from; $s.To = $up.last; $s.Place = $up.place; $s.Name = $up.name; $s.Words = $up.words
                if ($up.jpg) {
                    try {
                        [void][IO.Directory]::CreateDirectory($Box.PictureDir); $n = "$($up.from).jpg"
                        [IO.File]::WriteAllBytes((Join-Path $Box.PictureDir $n), $up.jpg); $s.Picture = $n
                    } catch { }
                }
                [void]$Box.Seen.Add($s); $Box.Boxes++
            }
        }
        while (-not $Box.Stop) {
            if ($meter) { $Box.Made = [GC]::GetAllocatedBytesForCurrentThread() }
            $now = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            $win = $(if ($Box.On) { [Pantheon.Vision]::WarframeWindow() } else { [IntPtr]::Zero })
            if ($win -eq [IntPtr]::Zero) { . $close; $up = $null; for ($i = 0; $i -lt 10 -and -not $Box.Stop -and $win -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 100 }; continue }
            $cpu.Restart(); $found = $null
            $size = [Pantheon.Vision]::ClientArea($win); $w = $size.Width; $h = $size.Height
            if ($w -ge 640 -and $h -ge 480) {
                $look = $(if ($up) { @($up.place) } else { $places })
                $rects = @(foreach ($p in $look) { $r = [Pantheon.DialogueBox]::Part($p, $w, $h); New-Object System.Drawing.Rectangle $r[0], $r[1], $r[2], $r[3] })
                $pics = [Pantheon.Vision]::CaptureParts($win, [System.Drawing.Rectangle[]]$rects); $Box.Looks++
                if ($pics) {
                    try {
                        for ($k = 0; $k -lt $pics.Length -and -not $found; $k++) {
                            $bmp = $pics[$k]; if (-not $bmp) { continue }
                            $bits = $bmp.LockBits((New-Object System.Drawing.Rectangle 0, 0, $bmp.Width, $bmp.Height), [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
                            try { $len = $bits.Stride * $bmp.Height; if ($px.Length -lt $len) { $px = New-Object byte[] $len }; [Runtime.InteropServices.Marshal]::Copy($bits.Scan0, $px, 0, $len) } finally { $bmp.UnlockBits($bits) }
                            $b = [Pantheon.DialogueBox]::Find($px, $bits.Stride, $bmp.Width, $bmp.Height, $look[$k], $h)
                            if (-not $b) { continue }
                            $found = $b
                            if ($up -and $up.place -ne $look[$k]) { . $close; $up = $null }
                            if (-not $up) { $up = @{ place = $look[$k]; from = $now; last = $now; name = ''; words = ''; jpg = $null; reads = 0; same = 0; readAt = [long]0 } }
                            $up.last = $now
                            # Words fade in letter by letter: read again until two readings are the same, six at most.
                            if ($up.reads -ge 6 -or $up.same -ge 1 -or $now - $up.readAt -lt 700) { continue }
                            $up.readAt = $now; $up.reads++; $Box.Reads++
                            $big = New-Object System.Drawing.Bitmap $bmp, ([int]($bmp.Width * $Box.Zoom)), ([int]($bmp.Height * $Box.Zoom))
                            try { $rows = @(Read-PantheonRelicOcrLines -Bitmap $big) } finally { $big.Dispose() }
                            $name = ''; $words = New-Object System.Collections.ArrayList
                            foreach ($r in @($rows | Sort-Object { $_.y })) {
                                $mid = ($r.y + $r.h / 2) / $Box.Zoom
                                if ($b.NameBottom -gt 0 -and $mid -ge $b.NameTop - 3 -and $mid -le $b.NameBottom + 3) { $name = ([string]$r.text).Trim() } elseif ($mid -gt $b.NameBottom) { [void]$words.Add(([string]$r.text).Trim()) }
                            }
                            $said = ($words -join ' ').Trim()
                            # Other words in the same place without a break: another line.
                            if ($up.words.Length -ge 8 -and $said.Length -ge 8 -and [Pantheon.DialogueBook]::Alike($up.words, $said) -lt 0.5 -and -not $said.StartsWith($up.words.Substring(0, 6))) {
                                $up.last = $now - 300; . $close
                                $up = @{ place = $look[$k]; from = $now - 300; last = $now; name = ''; words = ''; jpg = $null; reads = 1; same = 0; readAt = $now }
                            }
                            if ($name.Length -gt $up.name.Length) { $up.name = $name }
                            if ($said.Length -ge $up.words.Length) {
                                if ($said -eq $up.words -and $said) { $up.same++ }
                                $up.words = $said
                                if ($Box.Pictures) { $m = New-Object IO.MemoryStream; $bmp.Save($m, [System.Drawing.Imaging.ImageFormat]::Jpeg); $up.jpg = $m.ToArray(); $m.Dispose() }
                            }
                        }
                    } finally { foreach ($p in $pics) { if ($p) { $p.Dispose() } } }
                }
            }
            if (-not $found -and $up -and $now - $up.last -ge 700) { . $close; $up = $null; $hot = $now + 4000 }
            $Box.WorkMs += $cpu.Elapsed.TotalMilliseconds
            # Slowly while nothing is up, sooner while a line is, was a moment ago, or was just told by the log or the ear.
            $wait = $(if ($up) { 500 } elseif ($now -lt $hot -or $now -lt [long]$Box.SoonUntil) { 500 } else { [int]$Box.SlowMs })
            for ($i = 0; $i -lt $wait -and -not $Box.Stop; $i += 100) { Start-Sleep -Milliseconds 100 }
        }
        . $close
    } catch { $Box.Error = $_.Exception.Message }
    finally { $Box.Ended = $true }
}

function Start-PantheonDialogueReader {
    # The thread that watches for the box (the screen reader, PantheonVision.cs, loaded first). @{ Box; Shell; Runspace; Handle }.
    param($D)
    $box = [hashtable]::Synchronized(@{ Ready = $false; Ended = $false; Stop = $false; On = $false; Error = ''; ModuleDir = $PSScriptRoot; PictureDir = (Join-Path $D.Dir 'pictures'); Pictures = $true
        Zoom = 2.0; SlowMs = 1000; SoonUntil = [long]0; Looks = 0; Reads = 0; Boxes = 0; WorkMs = [double]0; Seen = [System.Collections.ArrayList]::Synchronized((New-Object System.Collections.ArrayList)) })
    $rs = [runspacefactory]::CreateRunspace(); $rs.Open()
    $shell = [powershell]::Create(); $shell.Runspace = $rs
    [void]$shell.AddScript($script:DialogueScript.ToString()).AddArgument($box)
    $D.Reader = @{ Box = $box; Shell = $shell; Runspace = $rs; Handle = $shell.BeginInvoke() }
}

function Stop-PantheonDialogueReader {
    # Asked to stop, and let go once it has (Complete-PantheonDialogueReaders at a later tick), so nothing waits for it.
    param($D)
    if ($D.Reader) { $D.Reader.Box.Stop = $true; [void]$D.Retired.Add($D.Reader); $D.Reader = $null }
}
function Complete-PantheonDialogueReaders {
    param($D)
    foreach ($r in @($D.Retired)) {
        if (-not ($r.Box.Ended -or $r.Handle.IsCompleted)) { continue }
        while ($r.Box.Seen.Count) { $D.Book.Box($r.Box.Seen[0]); $r.Box.Seen.RemoveAt(0) }
        try { $r.Shell.Dispose() } catch { }; try { $r.Runspace.Dispose() } catch { }
        $D.Retired.Remove($r)
    }
}

# --- One turn of the helper's loop ---

function Update-PantheonDialogue {
    # On: a mission is being played and the log is read up to now. Lines: what the log named since the last turn, @{ id; at;
    # toldAt; started }. Events: the live events, newest last. Sound, Screen: whether it may listen and look. Program: the game's
    # process, 0 for none. Write: as for Save-PantheonDialogue.
    param($D, [bool]$On, [string]$Kind = '', [string]$Which = '', $Lines = @(), $Events = @(), [string[]]$Players = @(), [bool]$Sound, [bool]$Screen, [int]$Program = 0, [scriptblock]$Write, [long]$NowMs = 0)
    $now = $(if ($NowMs) { $NowMs } else { Get-PantheonDialogueNow }); $b = $D.Book
    Complete-PantheonDialogueReaders -D $D
    # The ear: only while a mission is played, and only Warframe's own sound.
    $hear = $On -and $Sound -and $Program -gt 0
    if ($hear -and -not $D.Ear) { $D.Ear = New-Object Pantheon.VoiceListener; $D['Hand'] = [Delegate]::CreateDelegate([Pantheon.GameSound+Heard], $D.Ear, 'Hear') }
    if ($hear) { [Pantheon.GameSound]::Use('dialogue', $Program, $D['Hand']) }
    # The eye.
    if ($D.Reader -and $D.Reader.Box.Ended) { if ($D.Reader.Box.Error) { $D.Problem = 'Reading the box failed: ' + $D.Reader.Box.Error }; $D['ReaderAgainAt'] = $now + 60000; Stop-PantheonDialogueReader -D $D }
    if ($On -and $Screen -and -not $D.Reader -and $now -ge [long]$D['ReaderAgainAt']) { Start-PantheonDialogueReader -D $D }
    if ($D.Reader) {
        $r = $D.Reader.Box; $r.On = $On -and $Screen
        while ($r.Seen.Count) { $b.Box($r.Seen[0]); $r.Seen.RemoveAt(0) }
    }
    foreach ($l in @($Lines)) { if ($l) { $b.Log([string]$l.id, [long]$l.at, [long]$l.toldAt, [bool]$l.started); if ($D.Reader) { $D.Reader.Box.SoonUntil = $now + 6000 } } }
    foreach ($e in @($Events)) {
        if (-not $e -or [int]$e.id -le $D.EventId) { continue }
        $D.EventId = [int]$e.id; if (-not $On) { continue }
        $n = Get-PantheonDialogueEventName -Event $e -Players $Players
        if ($n -and ($b.EventCounts.Count -lt 300 -or $b.EventCounts.ContainsKey($n))) { $b.Event($n, [long]$e.at) }
    }
    if ($now - $D.TickAt -ge 1000) {
        $D.TickAt = $now
        $b.SetMission($(if ($On) { $Kind } else { '' }), $(if ($On) { $Which } else { '' }), $now)
        if ($hear) { $id = $b.Listen($D.Ear, $now); if ($id) { $D['Told'] = @{ id = $id; at = $now }; if ($D.Reader) { $D.Reader.Box.SoonUntil = $now + 4000 } } }
        $b.Tick($now, $D.Ear, $On)
    }
    # After a mission: the last lines have their time, then everything stops, is saved and the sound is wiped.
    if ($On) { $D['OnAt'] = $now } elseif ([long]$D['OnAt'] -and $now - [long]$D['OnAt'] -gt 65000) {
        $D['OnAt'] = [long]0; Stop-PantheonDialogueReader -D $D
        if ($D.Ear) { [Pantheon.GameSound]::Leave('dialogue'); $D.Ear.Forget(); $D['EarWorkMs'] = [double]$D['EarWorkMs'] + $D.Ear.WorkMs; $D.Ear = $null }
        [void](Save-PantheonDialogue -D $D -Write $Write)
    } elseif (-not $On -and $D.Ear) { [Pantheon.GameSound]::Leave('dialogue') }
    if ($now - $D.SavedAt -ge $script:DialogueSaveMs -and $b.Changes -ne $D.SavedChanges) { [void](Save-PantheonDialogue -D $D -Write $Write) }
}

# --- The sound of a pressed console in a Fornax Spy vault (PantheonPressCue.cs) ---

function Read-PantheonPressCue {
    # What was learned of it, from presses.json; nothing or a damaged file: learned anew, which one mission does.
    param($D)
    $c = New-Object Pantheon.PressCue; $p = Join-Path $D.Dir 'presses.json'
    if ([IO.File]::Exists($p)) {
        try {
            $v = [IO.File]::ReadAllText($p, $script:DialogueUtf8) | ConvertFrom-Json
            $kept = @(foreach ($o in @($v.presses)) {
                if (-not $o) { continue }
                $s = New-Object Pantheon.PressSample; $s.At = [long]$o.at; $s.What = [string]$o.what; $s.Highs = [string]$o.highs; $s
            })
            # (2026-12-28) Files of version 1 judged pairs of tones: their presses still teach, their counts say nothing of this rule.
            $same = [int]$v.v -eq 2; $c.Put([Pantheon.PressSample[]]$kept, [double[]]@(if ($same) { $v.falses }))
            if ($same) { $c.Right = [int]$v.right; $c.Wrong = [int]$v.wrong; $c.Missed = [int]$v.missed; $c.Row = [int]$v.row }
        } catch { $c = New-Object Pantheon.PressCue }
    }
    return $c
}

function Save-PantheonPressCue {
    param($D, [scriptblock]$Write)
    $c = $D['Cue']; if (-not $c -or $c.Changes -eq [int]$D['CueSaved'] -or -not $Write) { return }
    [void][IO.Directory]::CreateDirectory($D.Dir); $D['CueSaved'] = $c.Changes; $path = Join-Path $D.Dir 'presses.json'
    $rows = @(foreach ($s in $c.Samples) {
        [ordered]@{ at = $s.At; what = $s.What; highs = $s.Highs }
    })
    & $Write $path (ConvertTo-Json ([ordered]@{ v = 2; right = $c.Right; wrong = $c.Wrong; missed = $c.Missed; row = $c.Row; falses = @($c.Falses); presses = $rows }) -Depth 4 -Compress)
    try { [IO.File]::Delete("$path.prev") } catch { }   # (learned again in one mission: no second copy)
}

function Update-PantheonPressCue {
    # One turn, after Update-PantheonDialogue, whose listener it uses. Spy: a Fornax Spy is played. Lines: the presses the log
    # named, @{ at; what }. Alone: nobody else in the squad. Wake: set as a press is told. Returns the notes for the numbers
    # kept of it (Pantheon.PressNote). The presses told are asked for with $D.Cue.Take().
    param($D, [bool]$Spy, $Lines = @(), [bool]$Alone, $Wake, [scriptblock]$Write, [long]$NowMs = 0)
    $now = $(if ($NowMs) { $NowMs } else { Get-PantheonDialogueNow })
    if ($Spy -and $D.Ear -and -not $D['Cue']) { $D['Cue'] = Read-PantheonPressCue -D $D; $D['CueSaved'] = 0 }
    $c = $D['Cue']; if (-not $c) { return }
    $c.Alone = $Alone; $c.Wake = $Wake
    if ($D.Ear) { $D.Ear.Cue = $(if ($Spy) { $c } else { $null }) }
    foreach ($l in @($Lines)) { if ($l) { $c.Log([long]$l.at, [string]$l.what) } }
    if ($now - [long]$D['CueAt'] -lt 1000) { return }
    $D['CueAt'] = $now; $c.Tick($now)
    # After the mission the log's last lines and what was heard still have their time (the listener stays 65 s).
    if (-not $Spy -and (-not $c.Waiting -or -not $D.Ear)) { Save-PantheonPressCue -D $D -Write $Write; $D['Cue'] = $null }
}

# --- The hum of a syndicate medallion (PantheonPickupCue.cs) ---

function Read-PantheonPickupCue {
    # The hums known, from medallions.json, and the newest judgements (Notes, for the numbers only).
    param($D)
    $c = New-Object Pantheon.PickupCue; $notes = New-Object System.Collections.ArrayList; $p = Join-Path $D.Dir 'medallions.json'
    if ([IO.File]::Exists($p)) {
        try {
            $v = [IO.File]::ReadAllText($p, $script:DialogueUtf8) | ConvertFrom-Json
            $kept = @(foreach ($o in @($v.loops)) { if ($o) { $s = New-Object Pantheon.PickupLoop; $s.At = [long]$o.at; $s.What = [string]$o.what; $s.Tiles = [string]$o.tiles; $s.Bands = [string]$o.bands; $s.Steps = [int]$o.steps; $s } })
            $c.Put([Pantheon.PickupLoop[]]$kept); foreach ($n in @($v.notes)) { if ($n) { [void]$notes.Add($n) } }
        } catch { $c = New-Object Pantheon.PickupCue; $notes.Clear() }
    }
    return @{ Cue = $c; Notes = $notes; Due = (New-Object System.Collections.ArrayList); Fresh = $false }
}

function Save-PantheonPickupCue {
    param($D, [scriptblock]$Write)
    $m = $D['Medal']; if (-not $m -or -not $m.Fresh -or -not $Write) { return }
    [void][IO.Directory]::CreateDirectory($D.Dir); $m.Fresh = $false; $path = Join-Path $D.Dir 'medallions.json'
    while ($m.Notes.Count -gt 100) { $m.Notes.RemoveAt(0) }
    $rows = @(foreach ($s in $m.Cue.Loops) { [ordered]@{ at = $s.At; what = $s.What; tiles = $s.Tiles; steps = $s.Steps; bands = $s.Bands } })
    & $Write $path (ConvertTo-Json ([ordered]@{ v = 1; notes = @($m.Notes.ToArray()); loops = $rows }) -Depth 4 -Compress)
}

function Update-PantheonPickupCue {
    # One turn, after Update-PantheonDialogue, whose listener it uses. Lines: the log's reward popups, @{ at; what }, the same
    # objects as in the live state: what can still turn from '' to 'other' for half a second, so each is judged 2 s after its
    # time. Returns those that were medallions by their hum (Pantheon.PickupNote); a named one only teaches, when the player stood beside it for two rounds of its hum.
    param($D, [bool]$On, $Lines = @(), [scriptblock]$Write, [long]$NowMs = 0)
    $now = $(if ($NowMs) { $NowMs } else { Get-PantheonDialogueNow })
    if ($On -and $D.Ear -and -not $D['Medal']) { $D['Medal'] = Read-PantheonPickupCue -D $D }
    $m = $D['Medal']; if (-not $m) { return }
    if ($D.Ear) { $D.Ear.Pickup = $(if ($On) { $m.Cue } else { $null }) }
    foreach ($l in @($Lines)) { if ($l) { [void]$m.Due.Add($l) } }
    foreach ($l in @($m.Due.ToArray())) {
        if ($now - [long]$l.at -lt 2000) { continue }
        $m.Due.Remove($l)
        $n = $m.Cue.Judge([long]$l.at, [string]$l.what); if (-not $n) { continue }
        [void]$m.Notes.Add([ordered]@{ at = $n.At; what = $n.What; tiles = $n.Tiles; hum = $n.Hum; heard = $n.Heard; learned = $n.Learned }); $m.Fresh = $true
        if ($n.Heard) { $n }
    }
    if (-not $On -and -not $m.Due.Count) { Save-PantheonPickupCue -D $D -Write $Write; $D['Medal'] = $null }
}

function Stop-PantheonDialogue {
    param($D, [scriptblock]$Write)
    if (-not $D) { return }
    Stop-PantheonDialogueReader -D $D
    if ('Pantheon.GameSound' -as [type]) { [Pantheon.GameSound]::Leave('dialogue') }
    if ($D.Ear) { $D.Ear.Forget() }
    try { Save-PantheonPressCue -D $D -Write $Write } catch { }
    try { Save-PantheonPickupCue -D $D -Write $Write } catch { }
    $D.Book.DropClips()
    [void](Save-PantheonDialogue -D $D -Write $Write)
}

# --- The page Review ---

function Get-PantheonDialoguePage {
    # Every line for the page, those that wait first. Codes stay out: the page shows words, speaker and what happened.
    param($D)
    $b = $D.Book
    $lines = @(foreach ($l in @($b.Lines | Sort-Object -Property @{ Expression = { $_.Wait }; Descending = $true }, @{ Expression = { $_.LastAt }; Descending = $true })) {
        $t = $b.TieOf($l)
        [ordered]@{ id = $l.Id; speaker = $l.Speaker; words = $l.Words; meaning = $l.Meaning; answer = $l.Answer; doubt = $l.Doubt; sure = $l.Sure; wait = [math]::Round($l.Wait, 1); heard = $l.Heard
            inLog = $l.InLog; inBox = $l.InBox; inSound = $l.InSound; against = $l.Against; missions = $l.Missions; named = $l.Code
            soundRight = $l.SoundRight; soundWrong = $l.SoundWrong; leadMs = $(if ($l.SoundRight) { [int]($l.LeadMs / $l.SoundRight) } else { 0 }); lastAt = $l.LastAt; picture = [bool]$l.Picture; clip = [bool]$b.ClipOf($l.Id)
            other = @(@($l.Said.Keys) | Where-Object { $_ -ne $l.Words } | Sort-Object { $l.Said[$_] } -Descending | Select-Object -First 3)
            modes = @(@($l.Modes.Keys) | Sort-Object { $l.Modes[$_] } -Descending | Select-Object -First 3)
            tie = $(if ($t) { [ordered]@{ event = [string]$t[0]; times = [int]$t[1]; from = [int]$t[2]; to = [int]$t[3] } } else { $null }) }
    })
    $r = $(if ($D.Reader) { $D.Reader.Box } else { $null })
    return [ordered]@{ lines = $lines; problem = $D.Problem; stamp = $b.Changes; soundOn = [bool]($D.Ear -and [Pantheon.GameSound]::Listening); soundProblem = $(if ('Pantheon.GameSound' -as [type]) { [Pantheon.GameSound]::Error } else { '' }); told = $b.Told; playedMs = [long]$b.PlayedMs
        cost = [ordered]@{ soundMs = [long]([double]$D['EarWorkMs'] + $(if ($D.Ear) { $D.Ear.WorkMs } else { 0 })); boxMs = [long]$(if ($r) { $r.WorkMs } else { 0 }); looks = $(if ($r) { $r.Looks } else { 0 }); reads = $(if ($r) { $r.Reads } else { 0 }) } }
}

function Set-PantheonDialogueAnswer {
    # The player's answer on the page: right, fixed (with words, speaker and meaning), no (not a line), or '' to take it back.
    param($D, $Value, [scriptblock]$Write)
    $has = { param($k) $null -ne $Value -and $Value.PSObject.Properties[$k] -and $Value.$k -is [string] }
    if (-not ((& $has 'answer') -and (& $has 'id'))) { return @{ ok = $false; error = 'Name the line and the answer' } }
    $a = $Value.answer; $id = $Value.id
    if ('right', 'fixed', 'no', '' -notcontains $a) { return @{ ok = $false; error = 'Use right, fixed, no or nothing' } }
    if ($D.ReadBad) { return @{ ok = $false; error = $D.Problem } }
    $of = { param($k) if (& $has $k) { ConvertTo-PantheonDialogueText $Value.$k } else { '' } }
    $words = & $of 'words'; $speaker = & $of 'speaker'; $meaning = & $of 'meaning'
    if ($a -eq 'fixed' -and -not ($words -or $speaker -or $meaning)) { return @{ ok = $false; error = 'Write the words, the speaker or the meaning' } }
    if (-not $D.Book.Say($id, $a, $speaker, $words, $meaning, (Get-PantheonDialogueNow))) { return @{ ok = $false; error = 'That line is no longer there' } }
    [void](Save-PantheonDialogue -D $D -Write $Write -AnswerOnly)
    return @{ ok = $true }
}

function Get-PantheonDialoguePicture {
    # The kept picture of a line's box, as bytes; $null when there is none.
    param($D, [string]$Id)
    $l = $D.Book.Get($Id); if (-not $l -or $l.Picture -notmatch '^\d{1,17}\.jpg$') { return $null }
    $p = Join-Path (Join-Path $D.Dir 'pictures') $l.Picture
    if ([IO.File]::Exists($p)) { return , [IO.File]::ReadAllBytes($p) }
    return $null
}

Export-ModuleMember -Function New-PantheonDialogue, Save-PantheonDialogue, Get-PantheonDialogueEventName, Update-PantheonDialogue, Update-PantheonPressCue, Read-PantheonPressCue, Save-PantheonPressCue, Update-PantheonPickupCue, Read-PantheonPickupCue, Save-PantheonPickupCue, Stop-PantheonDialogue, Get-PantheonDialoguePage, Set-PantheonDialogueAnswer, Get-PantheonDialoguePicture
