# (2026-12-23, Forseti's read of the loop check) What the loop check's two scripts check before they start anything:
# every reason the run must not go ahead, or none. A test run only (PANTHEON_TEST=1), on made-up folders that are not,
# and are not inside or around, the player's own Pantheon folders; its own port (never 47811); a made-up log (never the
# game's own); no browser, window or tray; a made-up PC facts file. Read only: it reads the environment and nothing else.
function Get-PantheonLoopGuardProblems {
    param([string]$Out = '')
    $problems = New-Object System.Collections.ArrayList
    $full = { param([string]$p) try { [IO.Path]::GetFullPath($p).TrimEnd('\') } catch { '' } }
    $local = @(@($env:LOCALAPPDATA, [Environment]::GetFolderPath('LocalApplicationData')) | Where-Object { $_ } | ForEach-Object { & $full $_ } | Where-Object { $_ } | Sort-Object -Unique)
    $roam = @(@($env:APPDATA, [Environment]::GetFolderPath('ApplicationData')) | Where-Object { $_ } | ForEach-Object { & $full $_ } | Where-Object { $_ } | Sort-Object -Unique)
    $real = @(@($local | ForEach-Object { Join-Path $_ 'Pantheon' }) + @($roam | ForEach-Object { Join-Path $_ 'Pantheon' }))
    $near = { param([string]$a, [string]$b)   # a is b, inside b, or around b
        $a -and $b -and ([string]::Equals($a, $b, 'OrdinalIgnoreCase') -or $a.StartsWith($b + '\', 'OrdinalIgnoreCase') -or $b.StartsWith($a + '\', 'OrdinalIgnoreCase')) }
    if ($env:PANTHEON_TEST -ne '1') { [void]$problems.Add('PANTHEON_TEST is not 1') }
    foreach ($n in @('PANTHEON_HOME', 'PANTHEON_CONFIG')) {
        $v = [Environment]::GetEnvironmentVariable($n)
        if (-not $v) { [void]$problems.Add("$n is not set"); continue }
        $f = & $full $v
        if (-not $f) { [void]$problems.Add("$n is not a path"); continue }
        foreach ($r in $real) { if (& $near $f $r) { [void]$problems.Add("$n is the player's own Pantheon folder, or inside or around it") ; break } }
    }
    if ($Out) { $fo = & $full $Out; foreach ($r in $real) { if (& $near $fo $r) { [void]$problems.Add("the output is in the player's own Pantheon folder"); break } } }
    $port = [string]$env:PANTHEON_PORT
    if (-not $port) { [void]$problems.Add('PANTHEON_PORT is not set') }
    elseif ($port -notmatch '^\d{4,5}$' -or [int]$port -lt 1024 -or [int]$port -gt 65535) { [void]$problems.Add('PANTHEON_PORT is not a port') }
    elseif ([int]$port -eq 47811) { [void]$problems.Add('PANTHEON_PORT is the player''s own port (47811)') }
    $log = [string]$env:PANTHEON_EELOG
    if (-not $log) { [void]$problems.Add('PANTHEON_EELOG is not set') }
    else { $fl = & $full $log; foreach ($l in $local) { if ([string]::Equals($fl, (Join-Path $l 'Warframe\EE.log'), 'OrdinalIgnoreCase')) { [void]$problems.Add('PANTHEON_EELOG is the game''s own log'); break } } }
    if ($env:PANTHEON_NO_BROWSER -ne '1') { [void]$problems.Add('PANTHEON_NO_BROWSER is not 1 (a window or the browser would open)') }
    if ($env:PANTHEON_NO_TRAY -ne '1') { [void]$problems.Add('PANTHEON_NO_TRAY is not 1 (a tray icon would show)') }
    if (-not $env:PANTHEON_PC_FACTS) { [void]$problems.Add('PANTHEON_PC_FACTS is not set') }
    return @($problems)
}
