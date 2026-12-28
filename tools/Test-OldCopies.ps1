<#
Checks that after an update the older Pantheons are off the PC and only the new one starts, with what steps in when a step
fails (helper/Pantheon.OldCopies.psm1, the launcher and its repair in helper/Pantheon.AppUpdate.psm1, taking an older one's
place and the friend link's in helper/Pantheon.Helper.psm1). Made-up copies in a scratch folder; a made-up older Pantheon answers on a free port of
this PC. Starts no real Pantheon, touches no shortcut and no installed copy, and sends nothing. Runs in Windows PowerShell 5.1
(tools/Test-Pantheon.ps1) and in PowerShell 7 on Linux (tools/test-cloud.sh oldcopies), where the launcher itself, a .cmd,
can't run: those checks are for Windows only.
Last line: "<n> checks, <m> failed"; exit code 1 when one failed.
#>
param()
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('pantheon-oldcopies-' + [guid]::NewGuid().ToString('N'))
$kept = @{}; foreach ($k in 'PANTHEON_HOME', 'PANTHEON_CONFIG', 'PANTHEON_INSTALL_ROOT', 'PANTHEON_APPUPDATE', 'PANTHEON_PORT', 'PANTHEON_QUIET_START', 'PANTHEON_LINK_KEY') { $kept[$k] = [Environment]::GetEnvironmentVariable($k) }
$script:ocRun = 0; $script:ocBad = 0
function Test-Copies {
    param([string]$Name, [scriptblock]$Check)
    $script:ocRun++; $why = ''
    try { $ok = [bool](& $Check) } catch { $ok = $false; $why = " ($($_.Exception.Message))" }
    if (-not $ok) { $script:ocBad++ }
    Write-Output ($(if ($ok) { 'ok   ' } else { 'FAIL ' }) + $Name + $why)
}
$onWindows = [IO.Path]::DirectorySeparatorChar -eq '\'
$put = { param($Path, $Text) [void][IO.Directory]::CreateDirectory((Split-Path -Parent $Path)); [IO.File]::WriteAllText($Path, $Text) }
# A made-up copy of Pantheon as a release has it: a few files and the manifest that lists them.
$copy = {
    param($Folder, $Version, $Extra = @())
    & $put (Join-Path $Folder 'Start-Pantheon.cmd') '@echo off'; & $put (Join-Path $Folder 'version.json') ('{ "version": "' + $Version + '" }')
    & $put (Join-Path $Folder 'helper/Start-Pantheon.ps1') "# $Version"; & $put (Join-Path $Folder 'app/js/engine/a.js') 'a'; & $put (Join-Path $Folder 'app/js/b.js') 'b'
    $files = @(foreach ($r in 'Start-Pantheon.cmd', 'app/js/b.js', 'app/js/engine/a.js', 'helper/Start-Pantheon.ps1', 'version.json') { $f = Join-Path $Folder $r; @{ path = $r; size = (New-Object IO.FileInfo $f).Length; sha256 = (Get-FileHash -LiteralPath $f -Algorithm SHA256).Hash.ToLowerInvariant() } })
    & $put (Join-Path $Folder 'manifest.json') (@{ product = 'Pantheon'; version = $Version; files = @($files) + @($Extra) } | ConvertTo-Json -Depth 4)
}
$there = { param($Path) Test-Path -LiteralPath $Path }
try {
    $env:PANTHEON_HOME = Join-Path $scratch 'data'; $env:PANTHEON_CONFIG = Join-Path $scratch 'config'; $env:PANTHEON_APPUPDATE = $null; $env:PANTHEON_LINK_KEY = $null
    $inst = Join-Path $scratch 'in stall (a&b)'; $env:PANTHEON_INSTALL_ROOT = $inst; $vers = Join-Path $inst 'versions'
    [void][IO.Directory]::CreateDirectory($env:PANTHEON_HOME)
    Import-Module (Join-Path $repo 'helper/Pantheon.AppUpdate.psm1') -Force -DisableNameChecking
    Import-Module (Join-Path $repo 'helper/Pantheon.OldCopies.psm1') -Force -DisableNameChecking
    $set = [pscustomobject]@{ DataRoot = $env:PANTHEON_HOME }
    $me = Join-Path $vers '2.0.0/Pantheon'; & $copy $me '2.0.0'
    $holds = { param($File) $p = Join-Path $inst $File; if (Test-Path -LiteralPath $p) { [IO.File]::ReadAllText($p).Trim() } else { '-' } }
    $remember = { param($Folders) $s = Read-PantheonAppUpdateState -Settings $set; $s.before = @($Folders); Write-PantheonAppUpdateState -Settings $set -State $s }
    $tidy = { param($Repo = $me) Complete-PantheonUpdate -Settings $set -RepoRoot $Repo -Running @() 6>$null }

    # ---------- The installed copy ----------
    & $copy (Join-Path $vers '1.0.0/Pantheon') '1.0.0'; & $copy (Join-Path $vers '1.1.0.old/Pantheon') '1.1.0'; & $put (Join-Path $vers '2.1.0.part/half') 'x'; & $put (Join-Path $vers 'my notes/n.txt') 'x'
    & $put (Join-Path $inst 'current.txt') '2.0.0'; & $put (Join-Path $inst 'previous.txt') '1.0.0'; & $put (Join-Path $inst 'Start-Pantheon.cmd') 'an older launcher'
    $r = & $tidy
    Test-Copies 'the new version deletes every older one, and nothing with a name the updater doesn''t give' { @($r.left).Count -eq 0 -and (@(Get-ChildItem -LiteralPath $vers | ForEach-Object Name | Sort-Object) -join ',') -ceq '2.0.0,my notes' }
    Test-Copies 'and is proven by then: nothing to go back to any more, and the launcher is this version''s own' { (& $holds 'previous.txt') -ceq '-' -and (& $holds 'Start-Pantheon.cmd') -match 'failed\.txt' }
    $stamp = [IO.File]::GetLastWriteTimeUtc((Join-Path $inst 'Start-Pantheon.cmd')); Start-Sleep -Milliseconds 30; [void](& $tidy)
    Test-Copies 'a launcher that is right is not written again, as Windows may be reading it' { [IO.File]::GetLastWriteTimeUtc((Join-Path $inst 'Start-Pantheon.cmd')) -eq $stamp }
    $broken = foreach ($c in '', 'nonsense', '7.7.7', $null) { if ($null -eq $c) { Remove-Item -LiteralPath (Join-Path $inst 'current.txt') } else { & $put (Join-Path $inst 'current.txt') $c }; & $copy (Join-Path $vers '1.0.0/Pantheon') '1.0.0'; [void](& $tidy); (& $holds 'current.txt') + [string](& $there (Join-Path $vers '1.0.0')) }
    Test-Copies 'current.txt empty, damaged, naming a version that is gone, or missing: it names the running one again, and the older one still goes' { (@($broken) -join ',') -ceq ((@('2.0.0False') * 4) -join ',') }
    # A removal cut short: the renamed folder is still there and the version came back beside it.
    & $copy (Join-Path $vers '1.0.0/Pantheon') '1.0.0'; & $copy (Join-Path $vers '1.0.0.old/Pantheon') '1.0.0'; $r = & $tidy
    Test-Copies 'a removal that was cut short is finished' { @($r.left).Count -eq 0 -and -not (& $there (Join-Path $vers '1.0.0')) -and -not (& $there (Join-Path $vers '1.0.0.old')) }
    # An older one that is still running, or that the launcher went back to, deletes nothing.
    & $copy (Join-Path $vers '1.0.0/Pantheon') '1.0.0'; & $put (Join-Path $inst 'previous.txt') '1.0.0'; & $put (Join-Path $inst 'failed.txt') '2.0.0'
    $r = & $tidy (Join-Path $vers '1.0.0/Pantheon')
    Test-Copies 'an older installed version deletes nothing and leaves the launcher''s notes alone' { @($r.removed).Count -eq 0 -and (& $there $me) -and (& $holds 'previous.txt') -ceq '1.0.0' -and (& $holds 'failed.txt') -ceq '2.0.0' -and (& $holds 'current.txt') -ceq '2.0.0' }
    Test-Copies 'the folder of an older installed version starts the current one, except when that one failed to start' {
        $old = Join-Path $vers '1.0.0/Pantheon'; $no = Get-PantheonNewerInstalled -RepoRoot $old -Current '1.0.0'; Remove-Item -LiteralPath (Join-Path $inst 'failed.txt')
        $yes = Get-PantheonNewerInstalled -RepoRoot $old -Current '1.0.0'; $self = Get-PantheonNewerInstalled -RepoRoot $me -Current '2.0.0'
        -not $no -and $yes.version -ceq '2.0.0' -and -not $self }
    # What the page and the watch are told.
    $s = Read-PantheonAppUpdateState -Settings $set; $s.latest = '2.0.0'; $s.installed = '2.0.0'; $s.zipUrl = 'x'; $s.signUrl = 'x'; $s.shaUrl = 'x'; Write-PantheonAppUpdateState -Settings $set -State $s
    $user = [pscustomobject]@{ appUpdateCheck = 'on'; appAutoUpdate = 'on' }; $ask = { Get-PantheonAppUpdateStatus -Settings $set -User $user -Current '1.0.0' -RepoRoot (Join-Path $vers '1.0.0/Pantheon') }
    & $put (Join-Path $inst 'failed.txt') "2.0.0`r`n"; $back = & $ask; Remove-Item -LiteralPath (Join-Path $inst 'failed.txt'); $well = & $ask
    Test-Copies 'after a version failed to start, the one before says so and doesn''t start again into it over and over' { -not $back.restartNeeded -and -not $back.installed -and $back.installProblem -match '^Version 2\.0\.0 stopped' -and $well.restartNeeded -and -not $well.installProblem }

    # ---------- A folder the player unpacked ----------
    $zip = Join-Path $scratch 'Downloads/Pantheon-1.0.0'; $un = Join-Path $zip 'Pantheon'
    & $copy $un '1.0.0'; & $remember $un; $r = & $tidy
    Test-Copies 'the unpacked folder that took the update is deleted, with the folder Windows made around it, and nothing else' { -not (& $there $zip) -and (& $there (Join-Path $scratch 'Downloads')) -and @($r.before).Count -eq 0 -and @($r.removed) -contains $un }
    & $copy $un '1.0.0'; & $put (Join-Path $un 'app/my build.txt') 'mine'; & $put (Join-Path $un 'app/js/b.js') 'c'; & $remember $un; $r = & $tidy
    Test-Copies 'a file the player added or changed there stays, everything of Pantheon goes, and it isn''t tried for ever' {
        (@(Get-ChildItem -LiteralPath $un -Recurse -File | ForEach-Object Name | Sort-Object) -join ',') -ceq 'b.js,my build.txt' -and @($r.left).Count -eq 0 -and @($r.before).Count -eq 0 }
    Remove-Item -LiteralPath $zip -Recurse -Force
    & $put (Join-Path $scratch 'outside.txt') 'x'; $sum = (Get-FileHash -LiteralPath (Join-Path $scratch 'outside.txt') -Algorithm SHA256).Hash
    & $copy $un '1.0.0' @(@{ path = '../../../outside.txt'; size = 1; sha256 = $sum }, @{ path = (Join-Path $scratch 'outside.txt'); size = 1; sha256 = $sum }); & $remember $un; [void](& $tidy)
    Test-Copies 'a manifest that names a file outside its folder deletes nothing there' { (& $there (Join-Path $scratch 'outside.txt')) -and -not (& $there $un) }
    $safe = @{ dev = '1.0.0'; newer = '3.0.0'; same = '2.0.0'; bare = '1.0.0'; other = '1.0.0' }; $by = Join-Path $scratch 'others'
    foreach ($k in $safe.Keys) { & $copy (Join-Path $by $k) $safe[$k] }
    [void][IO.Directory]::CreateDirectory((Join-Path $by 'dev/.git')); Remove-Item -LiteralPath (Join-Path $by 'bare/manifest.json'); & $put (Join-Path $by 'other/manifest.json') '{ "product": "Something else", "files": [] }'
    $around = Join-Path $scratch 'around'; & $copy $around '1.0.0'; & $copy (Join-Path $around 'new/Pantheon') '2.0.0'
    & $remember @(@($safe.Keys | ForEach-Object { Join-Path $by $_ }) + $scratch + 'Q:\gone' + $around); $r = & $tidy (Join-Path $around 'new/Pantheon')
    Test-Copies 'left alone: a development folder, a newer or the same version, one without a manifest, another program''s folder, one around the running copy, and one that is gone' {
        @($safe.Keys | Where-Object { -not (& $there (Join-Path $by "$_/version.json")) }).Count -eq 0 -and (& $there (Join-Path $around 'version.json')) -and @($r.removed).Count -eq 0 -and @($r.left).Count -eq 0 }
    Test-Copies 'a development folder never takes anything off the PC' { & $remember (Join-Path $by 'bare'); $d = & $tidy (Join-Path $by 'dev'); @($d.removed).Count -eq 0 -and (& $there $me) }
    if ($onWindows) {
        & $copy $un '1.0.0'; & $remember $un; $hold = [IO.File]::Open((Join-Path $un 'app/js/engine/a.js'), 'Open', 'Read', 'Read')
        & $copy (Join-Path $vers '1.0.0/Pantheon') '1.0.0'; $hold2 = [IO.File]::Open((Join-Path $vers '1.0.0/Pantheon/app/js/b.js'), 'Open', 'Read', 'Read')
        try { $r = & $tidy } finally { $hold.Dispose(); $hold2.Dispose() }
        $s = Read-PantheonAppUpdateState -Settings $set; $s.before = @($r.before); Write-PantheonAppUpdateState -Settings $set -State $s
        $half = -not (& $there (Join-Path $un 'Start-Pantheon.cmd')) -and (& $there (Join-Path $un 'manifest.json')); $whole = & $there (Join-Path $vers '1.0.0/Pantheon/helper/Start-Pantheon.ps1'); $r2 = & $tidy
        Test-Copies 'files in use: both older copies are named as left, can''t be started by the folder''s file, and are gone at the next try' { @($r.left).Count -eq 2 -and $half -and $whole -and @($r2.left).Count -eq 0 -and -not (& $there $zip) -and -not (& $there (Join-Path $vers '1.0.0')) }
    }

    # ---------- An older Pantheon that still runs ----------
    $helper = Import-Module (Join-Path $repo 'helper/Pantheon.Helper.psm1') -PassThru -Force -DisableNameChecking 3>$null
    Import-Module (Join-Path $repo 'helper/Pantheon.AppUpdate.psm1') -DisableNameChecking   # (the helper's module took it for itself)
    Import-Module (Join-Path $repo 'helper/Pantheon.OldCopies.psm1') -DisableNameChecking
    $free = New-Object Net.Sockets.TcpListener ([Net.IPAddress]::Loopback, 0); $free.Start(); $port = $free.LocalEndpoint.Port; $free.Stop()
    # The made-up one: a page with a key, its version, and an end when asked (or not: -Deaf).
    $serve = {
        param($Port, $Version, $Build, $Deaf, $Box)
        $l = New-Object Net.HttpListener; $l.Prefixes.Add("http://127.0.0.1:$Port/"); $l.Start(); $Box.up = $true
        while ($Box.up) {
            $w = $l.BeginGetContext($null, $null); while (-not $w.AsyncWaitHandle.WaitOne(100)) { if (-not $Box.up) { $l.Close(); return } }
            $c = $l.EndGetContext($w); $path = $c.Request.Url.AbsolutePath; $key = $c.Request.Headers['X-Pantheon-Token'] -ceq 'made-up'
            $say = $(if ($path -eq '/api/status' -and $key) { '{"version":"' + $Version + '"}' } elseif ($path -eq '/api/stop' -and $key -and $c.Request.HttpMethod -eq 'POST') { $Box.asked = $true; if (-not $Deaf) { $Box.up = $false }; '{}' } else { '<meta name="pantheon-token" content="made-up"><meta name="pantheon-build" content="' + $Build + '"><title>Pantheon</title>' })
            $b = [Text.Encoding]::UTF8.GetBytes($say); $c.Response.OutputStream.Write($b, 0, $b.Length); $c.Response.Close()
        }
        Start-Sleep -Milliseconds 600; $l.Close()
    }
    $turn = {
        param($Version, $Build = '', $Deaf = $false)
        $box = [hashtable]::Synchronized(@{ up = $false; asked = $false }); $ps = [powershell]::Create(); [void]$ps.AddScript($serve.ToString()).AddArgument($port).AddArgument($Version).AddArgument($Build).AddArgument($Deaf).AddArgument($box)
        $h = $ps.BeginInvoke(); for ($i = 0; $i -lt 100 -and -not $box.up; $i++) { Start-Sleep -Milliseconds 50 }
        try {
            $l = & $helper { param($Repo, $Port) function script:Stop-PantheonOlderCopies { param([string]$RepoRoot) $script:ocStopped = $true; 0 }; $script:ocStopped = $false
                Get-PantheonListenerInTurn -Settings ([pscustomobject]@{ RepoRoot = $Repo; Port = $Port; DryRun = $false }) -Origin "http://127.0.0.1:$Port" -WaitMs 2500 } $me $port 6>$null
            $got = [bool]$l; if ($l) { $l.Close() }
            "$got,$($box.asked),$(& $helper { $script:ocStopped })"
        } finally { $box.up = $false; [void]$h.AsyncWaitHandle.WaitOne(5000); $ps.Dispose() }
    }
    $mine = & $helper { [string]$script:PantheonVersion }
    $a = & $turn '0.0.1'; $b = & $turn '99.0.0'; $c = & $turn $mine; $d = & $turn '0.0.1' 'dev'; $e = & $turn '0.0.1' '' $true
    Test-Copies 'an older Pantheon still running is asked to end, and the new one takes its place' { if ($a -cne 'True,True,False') { throw $a }; $true }
    Test-Copies 'the same or a newer one, and a development build, are left running' { if ("$b $c $d" -cne 'False,False,False False,False,False False,False,False') { throw "$b $c $d" }; $true }
    Test-Copies 'one that doesn''t end when asked is stopped' { if ($e -cne 'False,True,True') { throw $e }; $true }
    Test-Copies 'only a Pantheon older than this one is ever stopped by force' {
        $sleeper = Start-Process -FilePath ([Diagnostics.Process]::GetCurrentProcess().MainModule.FileName) -ArgumentList '-NoProfile', '-Command', 'Start-Sleep 60' -PassThru; & $copy (Join-Path $by 'old') '1.0.0'
        try {
            $n = Stop-PantheonOlderCopies -RepoRoot $me -Running @(@{ id = $sleeper.Id; folder = (Join-Path $by 'dev') }, @{ id = $sleeper.Id; folder = (Join-Path $by 'newer') }, @{ id = $sleeper.Id; folder = $me }); $alive = -not $sleeper.HasExited
            $m = Stop-PantheonOlderCopies -RepoRoot $me -Running @(@{ id = $sleeper.Id; folder = (Join-Path $by 'old') }); $n -eq 0 -and $alive -and $m -eq 1 -and $sleeper.WaitForExit(5000)
        } finally { if (-not $sleeper.HasExited) { $sleeper.Kill() } } }

    # ---------- The friend link that names another folder ----------
    $lk = Join-Path $scratch 'link'; & $copy (Join-Path $lk 'old') '1.0.0'; & $copy (Join-Path $lk 'newer') '3.0.0'; $lgone = Join-Path $lk 'gone'
    foreach ($n in 'old', 'newer') { & $put (Join-Path $lk "$n/helper/Open-PantheonLink.ps1") '#' }
    & $put (Join-Path $lk 'dev/.git/HEAD') 'x'; & $put (Join-Path $lk 'worktree/.git') 'gitdir: x'
    $takes = { param($Repo, $Folder) & $helper { param($r, $f) Test-PantheonLinkTakeover -Settings ([pscustomobject]@{ RepoRoot = $r }) -Folder $f } $Repo $Folder }
    Test-Copies 'the friend link goes to this version from an older one or a missing folder, not from a newer one or itself' { $got = (@($lgone, (Join-Path $lk 'old'), (Join-Path $lk 'newer'), $me) | ForEach-Object { & $takes $me $_ }) -join ','; if ($got -cne 'True,True,False,False') { throw $got }; $true }
    Test-Copies 'a development folder takes it from a missing folder only, and a worktree made for a test never' { $got = (@((& $takes (Join-Path $lk 'dev') $lgone), (& $takes (Join-Path $lk 'dev') (Join-Path $lk 'old')), (& $takes (Join-Path $lk 'worktree') $lgone), (& $takes (Join-Path $lk 'worktree') (Join-Path $lk 'old')))) -join ','; if ($got -cne 'True,False,False,False') { throw $got }; $true }
    if ($onWindows) {
        # The registry itself, with a key of this test's own; without one, a test's helper leaves the real link alone.
        $testKey = 'HKCU:\Software\PantheonTest-oldcopies-' + $PID; $cmdKey = $testKey + '\pantheon\shell\open\command'
        $link = { param($Repo, $Folder)
            [void](New-Item -Path $cmdKey -Force); Set-Item -LiteralPath $cmdKey -Value ('"p.exe" -File "' + $Folder + '\helper\Open-PantheonLink.ps1" "%1"')
            [void](& $helper { param($r) Update-PantheonLinkStarter -Settings ([pscustomobject]@{ RepoRoot = $r }) } $Repo)
            [regex]::Match([string](Get-Item -LiteralPath $cmdKey).GetValue(''), '"([^"]+)\\helper\\Open').Groups[1].Value }
        try {
            $env:PANTHEON_LINK_KEY = $testKey + '\pantheon'; $ldev = Join-Path $lk 'dev'; $lold = Join-Path $lk 'old'; $ltree = Join-Path $lk 'worktree'
            $got = @((& $link $ldev $lgone), (& $link $ldev $lold), (& $link $ltree $lgone)); $env:PANTHEON_LINK_KEY = $null; $got += & $link $ldev $lgone
            Test-Copies 'the link in Windows is put right the same way, and never by a test without a key of its own' { if (($got -join '|') -cne (@($ldev, $lold, $lgone, $lgone) -join '|')) { throw ($got -join '|') }; $true }
        } finally { $env:PANTHEON_LINK_KEY = $null; Remove-Item -LiteralPath $testKey -Recurse -Force -ErrorAction SilentlyContinue }
    }

    # ---------- The launcher ----------
    Remove-Item -LiteralPath $inst -Recurse -Force; New-Item -ItemType Directory -Path $vers -Force | Out-Null; New-PantheonInstallLauncher -InstallRoot $inst
    $bytes = [IO.File]::ReadAllBytes((Join-Path $inst 'Start-Pantheon.cmd')); $text = [Text.Encoding]::ASCII.GetString($bytes)
    # The launchers players have: up to 0.1.95, and with the last line, 0.1.96. Windows goes on after the PowerShell line.
    $was = "@echo off`r`nrem Starts the installed Pantheon: the version named in current.txt (the updater changes it).`r`ntitle Pantheon`r`nset /p PANTHEON_CURRENT=<`"%~dp0current.txt`"`r`npowershell.exe -NoProfile -ExecutionPolicy Bypass -File `"%~dp0versions\%PANTHEON_CURRENT%\Pantheon\helper\Start-Pantheon.ps1`"`r`n"
    $was96 = $was + "if %errorlevel% equ 3 if not defined PANTHEON_QUIET_START pause`r`n"
    Test-Copies 'an older launcher replaced while it runs goes on reading in the empty lines, whose next word is the end' { $end = $text.IndexOf('exit /b'); $end -gt $was96.Length -and -not $text.Substring($was.Length - 2, $end - $was.Length + 2).Trim() }
    if ($onWindows) {
        $log = Join-Path $scratch 'ran.txt'
        $made = { param($Folder, $Says, $Code, $More = '') & $put (Join-Path $Folder 'helper/Start-Pantheon.ps1') ("[IO.File]::AppendAllText('$log', '$Says ')`r`n$More`r`nexit $Code") }
        # (through a file of its own: Windows PowerShell 5.1 can't hand cmd a quoted path with spaces and an & in it)
        $by = Join-Path $scratch 'go.cmd'; & $put $by "@call `"$inst\Start-Pantheon.cmd`"`r`n"
        $go = { [IO.File]::WriteAllText($log, ''); $o = ('' | & "$env:SystemRoot\System32\cmd.exe" /d /c $by 2>&1 | Out-String).Trim(); [IO.File]::ReadAllText($log).Trim() + '|' + $o }
        $env:PANTHEON_QUIET_START = 'hidden'
        & $made (Join-Path $vers '1.0.0/Pantheon') 'old' 0; & $made (Join-Path $vers '2.0.0/Pantheon') 'new' 0; & $put (Join-Path $inst 'current.txt') '2.0.0'
        $one = & $go; & $put (Join-Path $inst 'previous.txt') '1.0.0'; $two = & $go
        Test-Copies 'the launcher starts the new version alone, also while the older one is still there' { if ("$one $two" -cne 'new| new|') { throw "$one $two" }; $true }
        & $made (Join-Path $vers '2.0.0/Pantheon') 'new' 5; $three = & $go; $noted = & $holds 'failed.txt'; $four = & $go
        Test-Copies 'a new version that stops with an error: the one before starts at once, and alone from then on' { if ("$three $noted $four" -cne 'new old| 2.0.0 old|') { throw "$three $noted $four" }; $true }
        Remove-Item -LiteralPath (Join-Path $inst 'previous.txt'), (Join-Path $inst 'failed.txt'); $five = & $go
        & $put (Join-Path $inst 'previous.txt') '1.0.0'; $codes = foreach ($c in 0, 1, 4) { & $made (Join-Path $vers '2.0.0/Pantheon') 'new' $c; & $go }
        Test-Copies 'without a version to go back to, or ended in any other way, nothing else starts' { if ("$five $($codes -join ' ')" -cne 'new| new| new| new|') { throw "$five $($codes -join ' ')" }; -not (& $there (Join-Path $inst 'failed.txt')) }
        Remove-Item -LiteralPath (Join-Path $inst 'previous.txt'); & $made (Join-Path $vers '2.0.0/Pantheon') 'new' 0; & $made (Join-Path $vers '3.0.0.part/Pantheon') 'half' 0
        [IO.Directory]::SetLastWriteTimeUtc((Join-Path $vers '1.0.0'), [datetime]::UtcNow.AddDays(-2)); $odd = foreach ($c in '', '7.7.7', $null) { if ($null -eq $c) { Remove-Item -LiteralPath (Join-Path $inst 'current.txt') } else { & $put (Join-Path $inst 'current.txt') $c }; & $go }
        Test-Copies 'current.txt empty, naming a version that is gone, or missing: the newest whole version starts, never a half-unpacked one' { if (($odd -join ' ') -cne 'new| new| new|') { throw ($odd -join ' ') }; $true }
        # From a folder the player unpacked, with a name cmd reads in its own letters.
        $far = Join-Path $scratch 'my games & more/Pantheon'; & $made $far 'far' 0; & $put (Join-Path $inst 'current.txt') '2.0.0'; & $made (Join-Path $vers '2.0.0/Pantheon') 'new' 5
        & (Get-Module Pantheon.AppUpdate) { param($f) Set-PantheonVersionBefore -RepoRoot $f } $far; $six = & $go
        Test-Copies 'the same for an unpacked folder: it is started again when the installed version stops with an error' { if ($six -cne 'new far|') { throw $six }; $true }
        # The step from the versions players have: their launcher runs while the new version writes its own.
        $new = "Import-Module '$(Join-Path $repo 'helper\Pantheon.AppUpdate.psm1')' -DisableNameChecking; New-PantheonInstallLauncher -InstallRoot '$inst'"; & $made (Join-Path $vers '2.0.0/Pantheon') 'new' 0 $new
        $steps = foreach ($w in $was, $was96) { [IO.File]::WriteAllText((Join-Path $inst 'Start-Pantheon.cmd'), $w); & $go }
        Test-Copies 'the launcher of 0.1.92 to 0.1.96 replaced while it runs ends without a word and starts nothing twice' { if (($steps -join ' ') -cne 'new| new|') { throw ($steps -join ' ') }; (& $holds 'Start-Pantheon.cmd') -match 'failed\.txt' }
    }
} catch {
    $script:ocBad++; $script:ocRun++
    Write-Output ('FAIL the checks stopped (' + $_.Exception.Message + ' at line ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    foreach ($k in $kept.Keys) { [Environment]::SetEnvironmentVariable($k, $kept[$k]) }
    Remove-Item -LiteralPath $scratch -Recurse -Force -ErrorAction SilentlyContinue
}
Write-Output "$($script:ocRun) checks, $($script:ocBad) failed"
exit [int][bool]$script:ocBad
