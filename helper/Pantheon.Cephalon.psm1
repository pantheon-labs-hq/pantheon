# Pantheon helper: the local AI (plan 26, "Cephalon"): opt-in, its set-up facts and a test question.
#
# Off unless the player switches it on in Settings (the setting `cephalon`). While it is off nothing here runs: no
# request to the local AI program and no look at the PC's hardware.
#
# The local AI program is Ollama, on this PC only: http://127.0.0.1:11434. This module never talks to any other
# address (a test override must also be this PC), never downloads the program or a model, and never starts or stops
# the program. What it does:
#   - says whether the program is installed, whether it answers, and which models it has (GET /api/version, /api/tags);
#   - reads the PC's graphics memory, memory and free disk space, so the page can say which model fits;
#   - asks the chosen model one fixed test question in the background (POST /api/chat) and times the answer.
# Nothing about the player's account is sent to the model by this module.
# (2026-12-23) Ollama also lists "cloud" models, which it runs on its own servers through the same address on this PC
# (named <model>:cloud or <model>-cloud, and marked in /api/tags and /api/show by remote_host and remote_model). Pantheon
# never asks one: they are not offered in the list, and a question, the test question or "free the memory" for one,
# chosen before, is refused before anything is sent. A model counts as local only on positive evidence of a model file
# on this PC (Iris's review): in /api/tags no remote field and a size of a real model file (10 MB or more; a cloud
# entry is a few hundred bytes), else in /api/show no remote field and what only a local file gives (tensors, or
# model_info keys read from the file: tokenizer.*, general.parameter_count; a cloud model's model_info holds only
# general.architecture, general.basename and <family>.context_length / .embedding_length, from its config). Anything
# else is "unchecked" and is not asked either. A local model named like a cloud one is refused (the safe side).
#
# Test overrides: PANTHEON_OLLAMA = 'off' (no local AI at all) or http://127.0.0.1:<port> (a stand-in);
# PANTHEON_OLLAMA_EXE = a path that stands for the program's file ('none': not installed);
# PANTHEON_PC_FACTS = a JSON file { gpu, gpuGb, ramGb, diskGb } in place of the PC's own.

$script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$script:CephalonDefault = 'http://127.0.0.1:11434'
$script:CephalonModelPattern = '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$'
$script:CephalonTestQuestion = 'Reply with one short sentence that says you are ready.'

function Test-PantheonCephalonModelName { param([string]$Name) return [bool]($Name -match $script:CephalonModelPattern) }

# The words the page shows for a cloud model (app/js/engine/cephalon.js has the same sentence).
$script:CephalonCloudWords = 'This model runs on Ollama''s servers, not on your PC, so Pantheon doesn''t use it.'

function Test-PantheonCephalonCloudName {
    # $true for a name with Ollama's cloud tag: <model>:cloud or <model>:<size>-cloud (any case).
    param([string]$Name)
    return [bool]($Name -match '(?i)[:-]cloud$')
}

function Test-PantheonCephalonRemoteEntry {
    # $true for a model entry of /api/tags or an answer of /api/show that Ollama runs elsewhere: the cloud tag on its
    # name, or a remote_host or remote_model given.
    param($Entry, [string]$Name = '')
    if (-not $Name -and $Entry -and $Entry.PSObject.Properties['name']) { $Name = [string]$Entry.name }
    if (Test-PantheonCephalonCloudName $Name) { return $true }
    if (-not $Entry) { return $false }
    foreach ($f in @('remote_host', 'remote_model')) { if ($Entry.PSObject.Properties[$f] -and ([string]$Entry.$f).Trim()) { return $true } }
    return $false
}

$script:CephalonLocalMinBytes = 10MB   # (the smallest models people use, 135M parameters, are about 90 MB)

function Test-PantheonCephalonFileEntry {
    # $true for an /api/tags entry that shows a model file on this PC: no remote field and a size of 10 MB or more.
    param($Entry)
    if (-not $Entry -or (Test-PantheonCephalonRemoteEntry -Entry $Entry)) { return $false }
    $size = 0.0
    if (-not $Entry.PSObject.Properties['size'] -or -not [double]::TryParse([string]$Entry.size, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$size)) { return $false }
    return ($size -ge $script:CephalonLocalMinBytes)
}

function Test-PantheonCephalonFileShow {
    # $true for an /api/show answer that shows a model file on this PC: no remote field, and tensors or model_info keys
    # that only the file gives (a cloud model's model_info is made from its config: general.architecture,
    # general.basename, <family>.context_length and <family>.embedding_length).
    param($Show, [string]$Name)
    if (-not $Show -or (Test-PantheonCephalonRemoteEntry -Entry $Show -Name $Name)) { return $false }
    if ($Show.PSObject.Properties['tensors'] -and @($Show.tensors | Where-Object { $_ }).Count) { return $true }
    if (-not $Show.PSObject.Properties['model_info'] -or -not $Show.model_info) { return $false }
    $keys = @($Show.model_info.PSObject.Properties | ForEach-Object { [string]$_.Name })
    return [bool](@($keys | Where-Object { $_ -like 'tokenizer.*' -or $_ -eq 'general.parameter_count' }).Count)
}

function Test-PantheonCephalonLocal {
    # Whether a model runs on this PC, asked last before anything is sent for it: 'local' (positive evidence of a model
    # file here), 'cloud' (the cloud tag, or a remote field in /api/tags or /api/show) or 'unchecked' (no evidence
    # either way: then it is not asked either).
    param([string]$Server, [string]$Model)
    if (Test-PantheonCephalonCloudName $Model) { return 'cloud' }
    $tags = Invoke-PantheonCephalonRequest -Server $Server -Path '/api/tags' -TimeoutMs 3000
    if ($tags.ok -and $tags.body -and $tags.body.PSObject.Properties['models']) {
        $m = @($tags.body.models | Where-Object { $_ -and $_.PSObject.Properties['name'] -and [string]$_.name -eq $Model }) | Select-Object -First 1
        if ($m) { if (Test-PantheonCephalonRemoteEntry -Entry $m -Name $Model) { return 'cloud' }; if (Test-PantheonCephalonFileEntry $m) { return 'local' } }
    }
    $show = Invoke-PantheonCephalonRequest -Server $Server -Path '/api/show' -Method 'POST' -TimeoutMs 3000 -Body @{ model = $Model }
    if ($show.ok -and $show.body) { if (Test-PantheonCephalonRemoteEntry -Entry $show.body -Name $Model) { return 'cloud' }; if (Test-PantheonCephalonFileShow -Show $show.body -Name $Model) { return 'local' } }
    return 'unchecked'
}

function Get-PantheonCephalonServer {
    # The local AI program's address, or $null when a test switched it off. Only this PC is ever accepted.
    $v = [string]$env:PANTHEON_OLLAMA
    if ($v -eq 'off') { return $null }
    if ($v -match '^http://(127\.0\.0\.1|localhost):\d{2,5}$') { return $v }
    return $script:CephalonDefault
}

function Invoke-PantheonCephalonRequest {
    # One request to the local AI program. Returns @{ ok; status; body (parsed) ; problem }.
    param([string]$Server, [string]$Path, [string]$Method = 'GET', $Body = $null, [int]$TimeoutMs = 3000)
    try {
        $request = [System.Net.HttpWebRequest]::Create($Server + $Path)
        $request.Method = $Method; $request.Timeout = $TimeoutMs; $request.ReadWriteTimeout = $TimeoutMs; $request.Proxy = $null; $request.AllowAutoRedirect = $false
        if ($null -ne $Body) {
            $bytes = $script:Utf8NoBom.GetBytes((ConvertTo-Json -InputObject $Body -Depth 8 -Compress))
            $request.ContentType = 'application/json'
            $stream = $request.GetRequestStream(); $stream.Write($bytes, 0, $bytes.Length); $stream.Close()
        }
        $answer = $request.GetResponse()
        try {
            $reader = New-Object System.IO.StreamReader($answer.GetResponseStream(), $script:Utf8NoBom)
            $text = $reader.ReadToEnd()
            if ($text.Length -gt 2000000) { return @{ ok = $false; status = 200; problem = 'answer too long' } }
            return @{ ok = $true; status = [int]$answer.StatusCode; body = ($text | ConvertFrom-Json) }
        } finally { $answer.Close() }
    } catch [System.Net.WebException] {
        $status = 0
        if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode; try { $_.Exception.Response.Close() } catch { } }
        $why = $(if ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::Timeout) { 'timeout' } elseif ($status -eq 404) { 'not found' } elseif ($status) { "status $status" } else { 'no answer' })
        return @{ ok = $false; status = $status; problem = $why }
    } catch { return @{ ok = $false; status = 0; problem = 'no answer' } }
}

function Get-PantheonCephalonExe {
    # Where the local AI program's file is, or '' when it is not found.
    if ($env:PANTHEON_OLLAMA_EXE) { if ($env:PANTHEON_OLLAMA_EXE -ne 'none' -and (Test-Path -LiteralPath $env:PANTHEON_OLLAMA_EXE -PathType Leaf)) { return [string]$env:PANTHEON_OLLAMA_EXE }; return '' }
    $usual = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
    if (Test-Path -LiteralPath $usual -PathType Leaf) { return $usual }
    $cmd = Get-Command -Name 'ollama.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($cmd) { return [string]$cmd.Source }
    return ''
}

function Get-PantheonPcFacts {
    # What decides which model fits: the graphics card and its memory, the PC's memory, free space on the user's drive.
    # Each is $null when it cannot be read.
    if ($env:PANTHEON_PC_FACTS) {
        try { $f = [System.IO.File]::ReadAllText($env:PANTHEON_PC_FACTS, $script:Utf8NoBom) | ConvertFrom-Json; return [ordered]@{ gpu = [string]$f.gpu; gpuGb = $f.gpuGb; ramGb = $f.ramGb; diskGb = $f.diskGb } } catch { return [ordered]@{ gpu = ''; gpuGb = $null; ramGb = $null; diskGb = $null } }
    }
    $gpu = ''; $gpuGb = $null; $ramGb = $null; $diskGb = $null
    try {
        # The registry holds the card's real memory; Windows' own list stops at 4 GB.
        $best = 0
        foreach ($key in @(Get-ChildItem -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue)) {
            if ($key.PSChildName -notmatch '^\d{4}$') { continue }
            $p = Get-ItemProperty -LiteralPath $key.PSPath -ErrorAction SilentlyContinue
            $size = 0
            try { $size = [double]$p.'HardwareInformation.qwMemorySize' } catch { $size = 0 }
            if ($size -gt $best) { $best = $size; $gpu = [string]$p.DriverDesc }
        }
        if ($best -gt 0) { $gpuGb = [Math]::Round($best / 1GB, 1) }
    } catch { }
    if (-not $gpu) { try { $card = Get-CimInstance -ClassName Win32_VideoController -ErrorAction Stop | Sort-Object AdapterRAM -Descending | Select-Object -First 1; if ($card) { $gpu = [string]$card.Name; if (-not $gpuGb -and $card.AdapterRAM -gt 0) { $gpuGb = [Math]::Round([double]$card.AdapterRAM / 1GB, 1) } } } catch { } }
    try { $ramGb = [Math]::Round([double](Get-CimInstance -ClassName Win32_ComputerSystem -ErrorAction Stop).TotalPhysicalMemory / 1GB, 0) } catch { }
    try { $drive = New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot($env:USERPROFILE)); $diskGb = [Math]::Round($drive.AvailableFreeSpace / 1GB, 0) } catch { }
    return [ordered]@{ gpu = $gpu; gpuGb = $gpuGb; ramGb = $ramGb; diskGb = $diskGb }
}

function Get-PantheonGpuFreeGb {
    # Free graphics memory in GB right now, or $null when it cannot be told (no NVIDIA tool on the PC, another make
    # of card). In a test: the made-up facts file's gpuFreeGb (absent = cannot be told); the PC's tool is never run.
    if ($env:PANTHEON_PC_FACTS) {
        try { $f = [System.IO.File]::ReadAllText($env:PANTHEON_PC_FACTS, $script:Utf8NoBom) | ConvertFrom-Json; if ($null -ne $f.gpuFreeGb) { return [double]$f.gpuFreeGb } } catch { }
        return $null
    }
    try {
        $tool = Get-Command 'nvidia-smi.exe' -ErrorAction Stop
        $line = & $tool.Source '--query-gpu=memory.free' '--format=csv,noheader,nounits' 2>$null | Select-Object -First 1
        $mb = 0.0
        if ([double]::TryParse(([string]$line).Trim(), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$mb) -and $mb -ge 0) { return [Math]::Round($mb / 1024, 1) }
    } catch { }
    return $null
}

function Test-PantheonCephalonRoom {
    # Plan 26 (s52): whether the chosen model has room on the graphics card before it is loaded. A model that goes
    # over the card's edge stops answering (the trial, s50), so the question is not sent then.
    # @{ ok; loaded; freeGb; needGb }: ok is true when the model is already loaded, when it fits, and whenever the
    # free memory or the model's size cannot be told (then nothing is held back).
    param([string]$Server, [string]$Model)
    $out = @{ ok = $true; loaded = $false; freeGb = $null; needGb = $null }
    # (An answer is read only where it has the field asked for: the module runs in strict mode.)
    $listOf = { param($r) if ($r.ok -and $r.body -and $r.body.PSObject.Properties['models']) { @($r.body.models | Where-Object { $_ -and $_.PSObject.Properties['name'] }) } else { @() } }
    $ps = Invoke-PantheonCephalonRequest -Server $Server -Path '/api/ps' -TimeoutMs 2000
    if (@(& $listOf $ps | Where-Object { [string]$_.name -eq $Model }).Count) { $out.loaded = $true; return $out }
    $free = Get-PantheonGpuFreeGb
    if ($null -eq $free) { return $out }
    $tags = Invoke-PantheonCephalonRequest -Server $Server -Path '/api/tags' -TimeoutMs 3000
    $m = @(& $listOf $tags | Where-Object { [string]$_.name -eq $Model }) | Select-Object -First 1
    if (-not $m -or -not $m.PSObject.Properties['size'] -or -not ([double]$m.size -gt 0)) { return $out }
    # (The trial: a model takes its file's size and up to 0.7 GB more once loaded.)
    $out.freeGb = $free; $out.needGb = [Math]::Round([double]$m.size / 1GB + 0.7, 1); $out.ok = ($free -ge $out.needGb)
    return $out
}

function Test-PantheonCephalonListens {
    # (2026-12-26) Whether any program listens at the local AI program's port. Windows takes 2 seconds to refuse a connection to a
    # port of this PC where nobody listens, and all of Pantheon waited that long. $true also when it cannot be told.
    param([string]$Server)
    try {
        $port = ([Uri]$Server).Port
        foreach ($l in [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()) { if ($l.Port -eq $port) { return $true } }
        return $false
    } catch { return $true }
}

function Get-PantheonCephalonFacts {
    # The set-up facts for the page (only asked for while the setting is on).
    # { installed, running, version, models: [{ name, sizeGb, parameters, chat }], pc }
    $server = Get-PantheonCephalonServer
    $facts = [ordered]@{ installed = [bool](Get-PantheonCephalonExe); running = $false; version = ''; models = @(); pc = (Get-PantheonPcFacts) }
    if (-not $server -or -not (Test-PantheonCephalonListens -Server $server)) { return $facts }
    $v = Invoke-PantheonCephalonRequest -Server $server -Path '/api/version' -TimeoutMs 2000
    if (-not $v.ok) { return $facts }
    $facts.running = $true; $facts.installed = $true
    $facts.version = ([string]$v.body.version -replace '[^0-9A-Za-z.\-]', '').Substring(0, [Math]::Min(20, ([string]$v.body.version -replace '[^0-9A-Za-z.\-]', '').Length))
    $t = Invoke-PantheonCephalonRequest -Server $server -Path '/api/tags' -TimeoutMs 4000
    if ($t.ok -and $t.body.models) {
        $facts.models = @($t.body.models | Where-Object { Test-PantheonCephalonModelName ([string]$_.name) } | Select-Object -First 60 | ForEach-Object {
            $family = [string]$_.details.family; $name = [string]$_.name
            # (2026-12-23) A cloud model is listed as such (cloud), never as one to chat with; nor is one without
            # evidence of a model file on this PC (unchecked).
            $cloud = Test-PantheonCephalonRemoteEntry -Entry $_ -Name $name
            $file = -not $cloud -and (Test-PantheonCephalonFileEntry $_)
            [ordered]@{ name = $name; sizeGb = [Math]::Round([double]$_.size / 1GB, 1); parameters = ([string]$_.details.parameter_size -replace '[^0-9A-Za-z.]', '')
                chat = [bool]($file -and $name -notmatch 'embed' -and $family -notmatch 'bert'); cloud = [bool]$cloud; unchecked = [bool](-not $cloud -and -not $file) }
        })
    }
    return $facts
}

function Start-PantheonCephalonTest {
    # Asks the model the test question in a background runspace (loading a model can take a minute). One at a time.
    # Returns 'started', 'running', 'badmodel', 'off' (a test switched the local AI off), 'cloud' (a model Ollama runs
    # on its own servers: nothing is sent) or 'unchecked' (whether it runs on this PC could not be told: nothing sent).
    param($State, [string]$Model)
    if ($State.CephalonTest -and -not $State.CephalonTest.Handle.IsCompleted) { return 'running' }
    if ($State.CephalonTest) { try { $State.CephalonTest.Shell.Dispose() } catch { }; $State.CephalonTest = $null }
    if (-not (Test-PantheonCephalonModelName $Model)) { return 'badmodel' }
    $server = Get-PantheonCephalonServer
    if (-not $server) { return 'off' }
    $where = Test-PantheonCephalonLocal -Server $server -Model $Model
    if ($where -ne 'local') { return $where }
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Server, $Model, $Question)
        Import-Module $ModulePath -Force
        # (Iris's review) judged again here, the last thing before the question goes, as the module took a moment to load.
        $where = Test-PantheonCephalonLocal -Server $Server -Model $Model
        if ($where -ne 'local') { return [ordered]@{ model = $Model; ok = $false; seconds = 0; answer = ''; problem = $where } }
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $r = Invoke-PantheonCephalonRequest -Server $Server -Path '/api/chat' -Method 'POST' -TimeoutMs 180000 -Body @{ model = $Model; stream = $false; messages = @(@{ role = 'user'; content = $Question }); options = @{ temperature = 0; num_predict = 40 } }
        $sw.Stop()
        $answer = ''
        if ($r.ok) { $answer = ([string]$r.body.message.content -replace '[\x00-\x1f<>]', ' ').Trim(); if ($answer.Length -gt 300) { $answer = $answer.Substring(0, 300) } }
        [ordered]@{ model = $Model; ok = [bool]($r.ok -and $answer); seconds = [Math]::Round($sw.Elapsed.TotalSeconds, 1); answer = $answer
            problem = $(if ($r.ok -and $answer) { '' } elseif ($r.ok) { 'empty' } else { [string]$r.problem }) }
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Cephalon.psm1')).AddArgument($server).AddArgument($Model).AddArgument($script:CephalonTestQuestion)
    $State.CephalonTest = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Model = $Model; StartedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); Result = $null }
    return 'started'
}

function Get-PantheonCephalonTest {
    # The test's state for the page: $null (none yet), @{ running; model; startedAt } or the finished result.
    param($State)
    $t = $State.CephalonTest
    if (-not $t) { return $null }
    if (-not $t.Handle.IsCompleted) { return [ordered]@{ running = $true; model = $t.Model; startedAt = $t.StartedAt } }
    if (-not $t.Result) {
        try { $out = @($t.Shell.EndInvoke($t.Handle)); $t.Result = $(if ($out.Count) { $out[-1] } else { [ordered]@{ model = $t.Model; ok = $false; seconds = 0; answer = ''; problem = 'no answer' } }) }
        catch { $t.Result = [ordered]@{ model = $t.Model; ok = $false; seconds = 0; answer = ''; problem = 'no answer' } }
    }
    $r = $t.Result
    return [ordered]@{ running = $false; model = [string]$r.model; ok = [bool]$r.ok; seconds = $r.seconds; answer = [string]$r.answer; problem = [string]$r.problem; startedAt = $t.StartedAt }
}

# ---------- Downloading a model (the owner, 2026-11-27: yes, behind a typed confirmation) ----------
# Only the models Pantheon's guide offers, only when the player has typed "download <model> model" exactly, and only
# by asking the local AI program on this PC to fetch it (its own /api/pull): Pantheon itself fetches nothing. One at
# a time, in the background; a model is several GB, so it may take long.
$script:CephalonDownloadable = @('qwen2.5:3b', 'qwen2.5:7b')
function Get-PantheonCephalonConfirmWords { param([string]$Model) return ('download ' + $Model + ' model') }

function Start-PantheonCephalonPull {
    # Returns 'started', 'running', 'badmodel' (not one the guide offers), 'confirm' (the typed words are not the
    # ones asked for) or 'off'.
    param($State, [string]$Model, [string]$Typed)
    if ($State.CephalonPull -and -not $State.CephalonPull.Handle.IsCompleted) { return 'running' }
    if ($State.CephalonPull) { try { $State.CephalonPull.Shell.Dispose() } catch { }; $State.CephalonPull = $null }
    if ($script:CephalonDownloadable -notcontains $Model) { return 'badmodel' }
    if (([string]$Typed).Trim() -cne (Get-PantheonCephalonConfirmWords $Model)) { return 'confirm' }
    $server = Get-PantheonCephalonServer
    if (-not $server) { return 'off' }
    $shell = [powershell]::Create()
    $job = {
        param($ModulePath, $Server, $Model)
        Import-Module $ModulePath -Force
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $r = Invoke-PantheonCephalonRequest -Server $Server -Path '/api/pull' -Method 'POST' -TimeoutMs 7200000 -Body @{ name = $Model; stream = $false }
        $sw.Stop()
        $done = [bool]($r.ok -and $r.body -and $r.body.PSObject.Properties['status'] -and [string]$r.body.status -eq 'success')
        [ordered]@{ model = $Model; ok = $done; seconds = [Math]::Round($sw.Elapsed.TotalSeconds, 0); problem = $(if ($done) { '' } elseif ($r.ok) { 'not finished' } else { [string]$r.problem }) }
    }
    [void]$shell.AddScript($job.ToString()).AddArgument((Join-Path $PSScriptRoot 'Pantheon.Cephalon.psm1')).AddArgument($server).AddArgument($Model)
    $State.CephalonPull = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Model = $Model; StartedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); Result = $null }
    return 'started'
}

function Get-PantheonCephalonPull {
    # The download's state for the page: $null (none), @{ running; model; startedAt } or the finished result.
    param($State)
    $t = $State.CephalonPull
    if (-not $t) { return $null }
    if (-not $t.Handle.IsCompleted) { return [ordered]@{ running = $true; model = $t.Model; startedAt = $t.StartedAt } }
    if (-not $t.Result) {
        try { $out = @($t.Shell.EndInvoke($t.Handle)); $t.Result = $(if ($out.Count) { $out[-1] } else { [ordered]@{ model = $t.Model; ok = $false; seconds = 0; problem = 'no answer' } }) }
        catch { $t.Result = [ordered]@{ model = $t.Model; ok = $false; seconds = 0; problem = 'no answer' } }
    }
    $r = $t.Result
    return [ordered]@{ running = $false; model = [string]$r.model; ok = [bool]$r.ok; seconds = $r.seconds; problem = [string]$r.problem; startedAt = $t.StartedAt }
}

# ---------- A question to the model (plan 26 step 2) ----------
# The page runs the conversation and the lookups (app/js/engine/cephalon-tools.js); the helper only passes one turn
# to the local AI program and gives the model's reply back. The page sends the messages and the tool list as two JSON
# texts; they are checked (a list of at most 40 messages with known roles, at most 20 tools (13 since s57), 60,000 characters in
# all) and put into the request as they are, so nothing is lost in re-writing them. One turn at a time, in the
# background (a model that has to load first takes up to a minute).
function Test-PantheonCephalonTurn {
    # '' when the two texts are a usable turn, else the reason.
    param([string]$Messages, [string]$Tools)
    if (-not $Messages -or ($Messages.Length + $Tools.Length) -gt 60000) { return 'too long' }
    try { $m = @((ConvertFrom-Json -InputObject $Messages) | ForEach-Object { $_ }) } catch { return 'messages are not JSON' }
    if ($Messages.TrimStart()[0] -ne '[' -or $m.Count -lt 1 -or $m.Count -gt 40) { return 'messages must be a list of 1 to 40' }
    foreach ($x in $m) { if (@('system', 'user', 'assistant', 'tool') -notcontains [string]$x.role) { return 'unknown role' } }
    if ($Tools) {
        try { $t = @((ConvertFrom-Json -InputObject $Tools) | ForEach-Object { $_ }) } catch { return 'tools are not JSON' }
        if ($Tools.TrimStart()[0] -ne '[' -or $t.Count -gt 20) { return 'tools must be a list of at most 20' }
        foreach ($x in $t) { if ([string]$x.type -ne 'function' -or [string]$x.function.name -notmatch '^[a-z_]{1,40}$') { return 'not a tool' } }
    }
    return ''
}

function Start-PantheonCephalonTurn {
    # Returns 'started', 'running', 'badmodel', 'bad' (the reason is in $script:CephalonTurnProblem), 'off', or
    # 'noroom' (the model is not loaded and the graphics card has too little free memory for it: $script:CephalonRoom
    # holds the two figures; -Force sends the question all the same), 'cloud' or 'unchecked' (as for the test question:
    # nothing is sent, -Force or not).
    param($State, [string]$Model, [string]$Messages, [string]$Tools, [switch]$Force)
    if ($State.CephalonTurn -and -not $State.CephalonTurn.Handle.IsCompleted) { return 'running' }
    if ($State.CephalonTurn) { try { $State.CephalonTurn.Shell.Dispose() } catch { }; $State.CephalonTurn = $null }
    if (-not (Test-PantheonCephalonModelName $Model)) { return 'badmodel' }
    $server = Get-PantheonCephalonServer
    if (-not $server) { return 'off' }
    $script:CephalonTurnProblem = Test-PantheonCephalonTurn -Messages $Messages -Tools $Tools
    if ($script:CephalonTurnProblem) { return 'bad' }
    if (-not $Force) { $script:CephalonRoom = Test-PantheonCephalonRoom -Server $server -Model $Model; if (-not $script:CephalonRoom.ok) { return 'noroom' } }
    # (Iris's review) The last thing before the question's body is made.
    $where = Test-PantheonCephalonLocal -Server $server -Model $Model
    if ($where -ne 'local') { return $where }
    $body = '{"model":' + (ConvertTo-Json -InputObject $Model) + ',"stream":false,"keep_alive":"5m","options":{"temperature":0,"num_ctx":8192},"messages":' + $Messages + $(if ($Tools) { ',"tools":' + $Tools } else { '' }) + '}'
    $shell = [powershell]::Create()
    $box = [hashtable]::Synchronized(@{ stop = $false })
    $job = {
        param($Server, $Body, $Box)
        $utf8 = New-Object System.Text.UTF8Encoding($false)
        $sw = [Diagnostics.Stopwatch]::StartNew()
        $took = { [Math]::Round($sw.Elapsed.TotalSeconds, 1) }
        try {
            $request = [System.Net.HttpWebRequest]::Create($Server + '/api/chat')
            $request.Method = 'POST'; $request.ContentType = 'application/json'; $request.Timeout = 180000; $request.ReadWriteTimeout = 180000; $request.Proxy = $null; $request.AllowAutoRedirect = $false
            $bytes = $utf8.GetBytes($Body); $stream = $request.GetRequestStream(); $stream.Write($bytes, 0, $bytes.Length); $stream.Close()
            # Waited for in small steps, so that "stop" can end the request: the local AI program stops working on a
            # question when its connection closes, and only then lets go of the model.
            $async = $request.BeginGetResponse($null, $null)
            while (-not $async.IsCompleted) {
                if ($Box.stop) { $request.Abort(); return @{ ok = $false; problem = 'stopped'; seconds = (& $took) } }
                if ($sw.Elapsed.TotalSeconds -gt 180) { $request.Abort(); return @{ ok = $false; problem = 'timeout'; seconds = (& $took) } }
                Start-Sleep -Milliseconds 100
            }
            $answer = $request.EndGetResponse($async)
            try { $text = (New-Object System.IO.StreamReader($answer.GetResponseStream(), $utf8)).ReadToEnd() } finally { $answer.Close() }
            if ($text.Length -gt 400000) { return @{ ok = $false; problem = 'answer too long'; seconds = (& $took) } }
            $parsed = $text | ConvertFrom-Json
            if (-not $parsed.message) { return @{ ok = $false; problem = 'empty'; seconds = (& $took) } }
            # The reply is handed on as the local AI program wrote it (re-writing it could change a tool call's arguments).
            return @{ ok = $true; reply = $text; seconds = (& $took) }
        } catch [System.Net.WebException] {
            $status = 0
            if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode; try { $_.Exception.Response.Close() } catch { } }
            $why = $(if ($Box.stop) { 'stopped' } elseif ($_.Exception.Status -eq [System.Net.WebExceptionStatus]::Timeout) { 'timeout' } elseif ($status -eq 404) { 'not found' } elseif ($status) { "status $status" } else { 'no answer' })
            return @{ ok = $false; problem = $why; seconds = (& $took) }
        } catch { return @{ ok = $false; problem = $(if ($Box.stop) { 'stopped' } else { 'no answer' }); seconds = (& $took) } }
    }
    [void]$shell.AddScript($job.ToString()).AddArgument($server).AddArgument($body).AddArgument($box)
    $State.CephalonTurn = [pscustomobject]@{ Shell = $shell; Handle = $shell.BeginInvoke(); Model = $Model; Result = $null; Box = $box }
    return 'started'
}

function Stop-PantheonCephalonTurn {
    # Ends the question that is out, if one is. $true when there was one to stop.
    param($State)
    $t = $State.CephalonTurn
    if (-not $t -or $t.Handle.IsCompleted) { return $false }
    $t.Box.stop = $true
    return $true
}

function Clear-PantheonCephalonModel {
    # Asks the local AI program to let go of a model now (it frees the graphics memory). Any question out is ended
    # first, since the program keeps a model while a question to it is open. Returns @{ ok; problem }.
    param($State, [string]$Model)
    [void](Stop-PantheonCephalonTurn -State $State)
    if (-not (Test-PantheonCephalonModelName $Model)) { return @{ ok = $false; problem = 'no model' } }
    $server = Get-PantheonCephalonServer
    if (-not $server) { return @{ ok = $false; problem = 'off' } }
    for ($i = 0; $i -lt 20 -and $State.CephalonTurn -and -not $State.CephalonTurn.Handle.IsCompleted; $i++) { Start-Sleep -Milliseconds 100 }
    $where = Test-PantheonCephalonLocal -Server $server -Model $Model
    if ($where -ne 'local') { return @{ ok = $false; problem = $where } }
    $r = Invoke-PantheonCephalonRequest -Server $server -Path '/api/generate' -Method 'POST' -TimeoutMs 8000 -Body @{ model = $Model; keep_alive = 0 }
    return @{ ok = [bool]$r.ok; problem = [string]$r.problem }
}

function Get-PantheonCephalonTurn {
    # $null (none), @{ running } or the finished turn: @{ running = $false; ok; seconds; problem; reply (the local AI
    # program's own reply as JSON text, holding `message`) }. A finished turn is given once and then forgotten.
    param($State)
    $t = $State.CephalonTurn
    if (-not $t) { return $null }
    if (-not $t.Handle.IsCompleted) { return [ordered]@{ running = $true; model = $t.Model } }
    $r = $null
    try { $out = @($t.Shell.EndInvoke($t.Handle)); if ($out.Count) { $r = $out[-1] } } catch { $r = $null }
    try { $t.Shell.Dispose() } catch { }
    $State.CephalonTurn = $null
    if (-not $r) { return [ordered]@{ running = $false; ok = $false; seconds = 0; problem = 'no answer'; model = $t.Model } }
    return [ordered]@{ running = $false; ok = [bool]$r.ok; seconds = $r.seconds; problem = [string]$r.problem; reply = [string]$r.reply; model = $t.Model }
}

# ---------- The conversation trail (the owner, 2026-11-27: "keep a conversation trail ... so we can audit and
# improve responses over time") ----------
# Every exchange with the Cephalon is kept on this PC in <data>\cephalon\trail.jsonl, one JSON line each: when, on
# which page, the model, the question, the answer, what was looked up (each lookup's name, arguments and the
# sentences it gave), the warning shown, how long it took, whether the page had to send the AI back for a lookup.
# A mark the player gives an answer (right or wrong, with a note) is a line of its own, joined to its exchange when
# the trail is read. Append-only; past 20 MB (the owner, 2026-11-27) the file becomes trail.1.jsonl (one older file
# is kept): at 1 to 2 KB an exchange that is ten to twenty thousand exchanges a file. Never sent
# anywhere. Every field is checked and cut to size on the way in: a trail line is only ever text.
$script:TrailMaxBytes = 20MB

function Get-PantheonCephalonTrailPath { param($Settings) return (Join-Path (Join-Path $Settings.DataRoot 'cephalon') 'trail.jsonl') }

function ConvertTo-PantheonTrailText {
    param($Value, [int]$Max)
    $t = ([string]$Value -replace '[\x00-\x08\x0b\x0c\x0e-\x1f]', ' ').Trim()
    if ($t.Length -gt $Max) { $t = $t.Substring(0, $Max) }
    return $t
}

function Add-PantheonCephalonTrailLine {
    param($Settings, $Line)
    $path = Get-PantheonCephalonTrailPath -Settings $Settings
    $dir = Split-Path -Parent $path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    if ((Test-Path -LiteralPath $path) -and (Get-Item -LiteralPath $path).Length -gt $script:TrailMaxBytes) { Move-Item -LiteralPath $path -Destination (Join-Path $dir 'trail.1.jsonl') -Force }
    [System.IO.File]::AppendAllText($path, (ConvertTo-Json -InputObject $Line -Depth 6 -Compress) + "`n", $script:Utf8NoBom)
}

function Add-PantheonCephalonTrail {
    # Keeps one exchange. Returns its id, or '' when there is no question in it.
    param($Settings, $Entry, [long]$NowMs)
    $q = ConvertTo-PantheonTrailText $Entry.question 600
    if (-not $q) { return '' }
    $id = 'c' + [Convert]::ToString($NowMs, 16) + ('{0:x4}' -f (Get-Random -Maximum 65536))
    $lookups = @(@($Entry.lookups) | Where-Object { $_ } | Select-Object -First 10 | ForEach-Object {
        [ordered]@{ name = (ConvertTo-PantheonTrailText $_.name 40); args = (ConvertTo-PantheonTrailText $_.args 300); source = (ConvertTo-PantheonTrailText $_.source 120)
            found = [bool]$_.found; words = @(@($_.words) | Where-Object { $_ } | Select-Object -First 14 | ForEach-Object { ConvertTo-PantheonTrailText $_ 500 }) }
    })
    $line = [ordered]@{ type = 'exchange'; id = $id; at = $NowMs
        model = (ConvertTo-PantheonTrailText $Entry.model 80); page = (ConvertTo-PantheonTrailText $Entry.page 40); tab = (ConvertTo-PantheonTrailText $Entry.tab 60)
        question = $q; answer = (ConvertTo-PantheonTrailText $Entry.answer 2000); problem = (ConvertTo-PantheonTrailText $Entry.problem 300); warning = (ConvertTo-PantheonTrailText $Entry.warning 400)
        seconds = [Math]::Round([double]$(if ($Entry.seconds -as [double]) { $Entry.seconds } else { 0 }), 1); turns = [int]$(if ($Entry.turns -as [int]) { [Math]::Min(20, [int]$Entry.turns) } else { 0 })
        sentBack = @(@($Entry.sentBack) | Where-Object { @('lookup', 'item') -contains [string]$_ } | Select-Object -First 4 | ForEach-Object { [string]$_ })
        followsUp = [bool]$Entry.followsUp; lookups = $lookups }
    Add-PantheonCephalonTrailLine -Settings $Settings -Line $line
    return $id
}

function Set-PantheonCephalonTrailMark {
    # The player's verdict on one answer: 'right', 'wrong' or '' (taken back), with a note. $false for a bad id or mark.
    param($Settings, [string]$Id, [string]$Mark, [string]$Note, [long]$NowMs)
    if ($Id -notmatch '^c[0-9a-f]{8,20}$' -or @('right', 'wrong', '') -notcontains $Mark) { return $false }
    Add-PantheonCephalonTrailLine -Settings $Settings -Line ([ordered]@{ type = 'mark'; id = $Id; at = $NowMs; mark = $Mark; note = (ConvertTo-PantheonTrailText $Note 400) })
    return $true
}

function Get-PantheonCephalonTrail {
    # The trail, newest first: @{ entries (at most $Limit, each exchange with its latest mark and note); total; file }.
    param($Settings, [int]$Limit = 300)
    $path = Get-PantheonCephalonTrailPath -Settings $Settings
    $byId = [ordered]@{}; $total = 0
    # Every exchange is counted, but only the newest lines are read in full: a full file holds many thousands, and
    # the page shows the newest few hundred. A mark comes after its exchange, so it is among the newest lines too
    # unless the exchange is older than what is shown.
    $lines = New-Object System.Collections.Generic.List[string]
    foreach ($file in @((Join-Path (Split-Path -Parent $path) 'trail.1.jsonl'), $path)) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { $lines.AddRange([System.IO.File]::ReadAllLines($file, $script:Utf8NoBom)) }
    }
    $keep = [Math]::Max(1000, $Limit * 5)
    $from = [Math]::Max(0, $lines.Count - $keep)
    for ($i = 0; $i -lt $from; $i++) { if ($lines[$i].StartsWith('{"type":"exchange"')) { $total++ } }
    foreach ($none in 1) {
        for ($i = $from; $i -lt $lines.Count; $i++) {
            $text = $lines[$i]
            if (-not $text) { continue }
            try { $o = $text | ConvertFrom-Json } catch { continue }
            if ($o.type -eq 'exchange' -and $o.id) { $total++; $byId[[string]$o.id] = $o; $o | Add-Member -NotePropertyName mark -NotePropertyValue '' -Force; $o | Add-Member -NotePropertyName note -NotePropertyValue '' -Force }
            elseif ($o.type -eq 'mark' -and $o.id -and $byId.Contains([string]$o.id)) { $byId[[string]$o.id].mark = [string]$o.mark; $byId[[string]$o.id].note = [string]$o.note }
        }
    }
    $all = @($byId.Values)
    [array]::Reverse($all)
    return [ordered]@{ entries = @($all | Select-Object -First $Limit); total = $total; file = $path }
}

function Clear-PantheonCephalonTrail {
    # Deletes the trail (both files). Returns how many files went.
    param($Settings)
    $path = Get-PantheonCephalonTrailPath -Settings $Settings; $n = 0
    foreach ($file in @($path, (Join-Path (Split-Path -Parent $path) 'trail.1.jsonl'))) { if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force -Confirm:$false; $n++ } }
    return $n
}

function Get-PantheonCephalonStatus {
    # What the Settings page shows. Off: only that it is off (nothing is asked, nothing is read).
    param($State, [string]$Setting, [string]$Model)
    if ($Setting -ne 'on') { return [ordered]@{ setting = 'off' } }
    $facts = Get-PantheonCephalonFacts
    return [ordered]@{ setting = 'on'; model = $Model; installed = $facts.installed; running = $facts.running; version = $facts.version; models = @($facts.models); pc = $facts.pc
        test = (Get-PantheonCephalonTest -State $State); available = [bool](Get-PantheonCephalonServer) }
}

Export-ModuleMember -Function Test-PantheonCephalonCloudName, Test-PantheonCephalonRemoteEntry, Test-PantheonCephalonFileEntry, Test-PantheonCephalonFileShow, Test-PantheonCephalonLocal, Start-PantheonCephalonPull, Get-PantheonCephalonPull, Get-PantheonCephalonConfirmWords, Get-PantheonGpuFreeGb, Test-PantheonCephalonRoom, Add-PantheonCephalonTrail, Set-PantheonCephalonTrailMark, Get-PantheonCephalonTrail, Clear-PantheonCephalonTrail, Get-PantheonCephalonTrailPath, Test-PantheonCephalonTurn, Start-PantheonCephalonTurn, Get-PantheonCephalonTurn, Stop-PantheonCephalonTurn, Clear-PantheonCephalonModel, Test-PantheonCephalonModelName, Get-PantheonCephalonServer, Invoke-PantheonCephalonRequest, Get-PantheonCephalonExe, Get-PantheonPcFacts, Get-PantheonCephalonFacts, Start-PantheonCephalonTest, Get-PantheonCephalonTest, Get-PantheonCephalonStatus
