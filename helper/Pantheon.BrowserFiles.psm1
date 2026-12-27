# Pantheon.BrowserFiles.psm1: keeps the browser profiles Pantheon has of its own small. Windows PowerShell 5.1.
#
# What it is for (2026-12-25): on one PC the window's cache had grown to 331 MB and the news browser's profile held 110 MB of
# parts Pantheon never uses (language models, a speech engine, copies of extensions). What a page needs again is fetched
# again: the window's own pictures come from the helper on this PC. Each browser is also told to keep its page cache under
# 50 MB by itself (Get-PantheonBrowserCacheFlag); the clearing below is for what that does not reach (the scripts' cache).
# What it deletes: only the cache folders, the named parts and old crash reports below, only inside a profile folder it is given, and only
# before Pantheon starts a browser on it. Never cookies, sign-ins, settings or page storage.
# What it refuses: a folder that is a link to somewhere else, and one in use (Windows does not let it be renamed: it is
# left as it is, and looked at again after the next start). It sends nothing and reads no file's content.

Set-StrictMode -Version 2.0

$script:BrowserCacheMaxBytes = 75MB
$script:BrowserCacheKeepBytes = 50MB   # what the browser itself keeps its page cache under
$script:BrowserReportsMaxBytes = 20MB
$script:BrowserAside = '.pantheon-old-'   # a cache folder renamed out of the way, until it is deleted
$script:BrowserLooked = @{}   # the folders looked at in this run
# Parts the browser fetched for itself before Pantheon's starts said not to (Get-PantheonBrowserQuietFlags).
$script:BrowserExtras = @('optimization_guide_model_store', 'component_crx_cache', 'extensions_crx_cache', 'WasmTtsEngine', 'OnDeviceHeadSuggestModel')

function Test-PantheonPlainFolder {
    # Whether the path is a folder of its own, not a link to another.
    param([string]$Path)
    $d = New-Object IO.DirectoryInfo $Path
    return ($d.Exists -and -not ($d.Attributes -band [IO.FileAttributes]::ReparsePoint))
}

function Get-PantheonFolderBytes {
    # The size of a folder's files; a file that goes while they are counted is left out.
    param([string]$Path)
    $n = [long]0
    try { foreach ($f in (New-Object IO.DirectoryInfo $Path).EnumerateFiles('*', [IO.SearchOption]::AllDirectories)) { try { $n += $f.Length } catch { } } } catch { }
    return $n
}

function Limit-PantheonBrowserCache {
    # Before a browser starts on the profile: a cache over -MaxBytes is renamed out of the way at once and deleted on a
    # thread of its own (thousands of files), so the window does not wait for it. -ProfileFolder: the folder that holds "Cache"
    # (for a WebView2 data folder, EBWebView\Default). -Wait (the checks): not back before it is deleted. Returns the bytes let go.
    param([string]$ProfileFolder, [long]$MaxBytes = $script:BrowserCacheMaxBytes, [switch]$Wait, [switch]$Again)
    if (-not $Again -and $script:BrowserLooked.ContainsKey($ProfileFolder)) { return [long]0 }
    $script:BrowserLooked[$ProfileFolder] = $true
    if (-not (Test-PantheonPlainFolder -Path $ProfileFolder)) { return [long]0 }
    $gone = [long]0
    foreach ($name in 'Cache', 'Code Cache') {
        $dir = Join-Path $ProfileFolder $name
        if (-not (Test-PantheonPlainFolder -Path $dir)) { continue }
        $size = Get-PantheonFolderBytes -Path $dir
        if ($size -le $MaxBytes) { continue }
        try { [IO.Directory]::Move($dir, $dir + $script:BrowserAside + [guid]::NewGuid().ToString('N')); $gone += $size } catch { }
    }
    # Those just renamed, and any a helper that stopped too soon left behind.
    $old = @((New-Object IO.DirectoryInfo $ProfileFolder).GetDirectories('*' + $script:BrowserAside + '*') | Where-Object { Test-PantheonPlainFolder -Path $_.FullName } | ForEach-Object { $_.FullName })
    if ($old.Count) {
        $shell = [powershell]::Create()
        [void]$shell.AddScript({ param($Paths) [Threading.Thread]::CurrentThread.Priority = 'BelowNormal'; foreach ($p in $Paths) { try { [IO.Directory]::Delete($p, $true) } catch { } } }).AddArgument([string[]]$old)
        if ($Wait) { try { [void]$shell.Invoke() } finally { $shell.Dispose() } } else { [void]$shell.BeginInvoke() }
    }
    return $gone
}

function Get-PantheonBrowserCacheFlag {
    # The start option that makes the browser keep its own page cache small: it lets the pages unused for longest go.
    return '--disk-cache-size=' + [long]$script:BrowserCacheKeepBytes
}

function Limit-PantheonBrowserReports {
    # Before a browser starts on the profile: the oldest crash reports it kept (Crashpad\reports\*.dmp) are deleted until the
    # rest is within -MaxBytes. The newest always stays. A development copy (a git folder) keeps them all: they are read to
    # find faults. -Folder: the browser's user data folder. Returns the bytes let go.
    param([string]$Folder, [long]$MaxBytes = $script:BrowserReportsMaxBytes, [string]$ProgramFolder = (Split-Path -Parent $PSScriptRoot))
    if (Test-Path -LiteralPath (Join-Path $ProgramFolder '.git')) { return [long]0 }
    $dir = Join-Path (Join-Path $Folder 'Crashpad') 'reports'
    foreach ($d in $Folder, (Split-Path -Parent $dir), $dir) { if (-not (Test-PantheonPlainFolder -Path $d)) { return [long]0 } }
    $kept = [long]0; $gone = [long]0; $first = $true
    foreach ($f in @((New-Object IO.DirectoryInfo $dir).GetFiles('*.dmp') | Sort-Object -Property LastWriteTimeUtc -Descending)) {
        if ($first -or $kept + $f.Length -le $MaxBytes) { $kept += $f.Length; $first = $false; continue }
        $kept = $MaxBytes   # (every older one goes too)
        $size = $f.Length
        try { $f.Delete(); $gone += $size } catch { }
    }
    return $gone
}

function Clear-PantheonBrowserExtras {
    # Before a browser starts on the profile: the named parts it fetched for itself are deleted. -Folder: the browser's
    # user data folder. Returns how many went.
    param([string]$Folder)
    if ($script:BrowserLooked.ContainsKey('extras|' + $Folder)) { return 0 }
    $script:BrowserLooked['extras|' + $Folder] = $true
    if (-not (Test-PantheonPlainFolder -Path $Folder)) { return 0 }
    $n = 0
    foreach ($name in $script:BrowserExtras) {
        $dir = Join-Path $Folder $name
        if (-not (Test-PantheonPlainFolder -Path $dir)) { continue }
        try { [IO.Directory]::Delete($dir, $true); $n++ } catch { }
    }
    return $n
}

function Test-PantheonBrowserIdle {
    # Whether no browser runs on the user data folder: a running one holds its "lockfile" open for itself alone.
    param([string]$Folder)
    $lock = Join-Path $Folder 'lockfile'
    if (-not [IO.File]::Exists($lock)) { return $true }
    try { [IO.File]::Open($lock, 'Open', 'ReadWrite', 'None').Dispose(); return $true } catch { return $false }
}

function Limit-PantheonIdleBrowsers {
    # Once a run, on a thread of its own: the same clearing for the browsers Pantheon opens only now and then. Without it
    # one that is not opened again (its setting switched off) would keep what it holds for good. One in use is left
    # alone: it is cleared before its next start. -Wait (the checks): not back before it is done.
    param([string]$DataRoot, [switch]$Wait)
    $shell = [powershell]::Create()
    [void]$shell.AddScript({
        param($Module, $Root)
        [Threading.Thread]::CurrentThread.Priority = 'BelowNormal'
        Import-Module $Module
        foreach ($p in @('news-browser', 'Default'), @('overframe-browser', 'Default'), @('site-browser\profile\EBWebView', 'Default')) {
            $dir = Join-Path $Root $p[0]
            if (-not [IO.Directory]::Exists($dir) -or -not (Test-PantheonBrowserIdle -Folder $dir)) { continue }
            try { [void](Clear-PantheonBrowserExtras -Folder $dir); [void](Limit-PantheonBrowserCache -ProfileFolder (Join-Path $dir $p[1]) -Wait); [void](Limit-PantheonBrowserReports -Folder $dir) } catch { }
        }
    }).AddArgument((Join-Path $PSScriptRoot 'Pantheon.BrowserFiles.psm1')).AddArgument($DataRoot)
    if ($Wait) { try { [void]$shell.Invoke() } finally { $shell.Dispose() } } else { [void]$shell.BeginInvoke() }
}

Export-ModuleMember -Function Limit-PantheonIdleBrowsers, Test-PantheonBrowserIdle, Limit-PantheonBrowserCache, Limit-PantheonBrowserReports, Get-PantheonBrowserCacheFlag, Clear-PantheonBrowserExtras
