# (2026-12-23) Every Pantheon command a helper module calls is found from inside that module: a quick check to run
# before a commit (a few seconds; no helper started, no data read). A module sees only the commands of the modules it
# imports itself (and their exports), not those a module it imports imports in turn: Pantheon.Helper.psm1 called
# Get-PantheonMasteryFailures, which only Pantheon.Merge imports, and in a real helper the baseline route answered 500
# just when a mastered count failed. tools\Test-Pantheon.ps1's "Late modules" check finds this too, in a full run.
# Each module is imported on its own in a runspace of its own; the commands its file calls (Verb-Pantheon...) are
# looked up in its scope. The helper's late modules count as found (a stand-in loads them on the first call), and so
# do the commands of the tools\ modules the helper loads itself in a development folder (Pantheon.DuviriRolls, Pantheon.DevUpdate, Pantheon.PortauKeep,
# Pantheon.VendorKeep, Pantheon.PanelKeep, Pantheon.CornerKeep, Pantheon.ScreenKeep, Pantheon.DevClean).
#   powershell -NoProfile -File tools\Test-PantheonCommands.ps1 [-Module Pantheon.Helper.psm1,...]
# Exit code 0 when every call is found and no module defines a function twice, else 1 (each is listed: the module, the command, its line).
param([string[]]$Module = @())

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$helperDir = Join-Path $repoRoot 'helper'
$files = @(Get-ChildItem -LiteralPath $helperDir -Filter '*.psm1' | Sort-Object Name)
if ($Module.Count) { $files = @($files | Where-Object { $Module -contains $_.Name }) }
$dv = @(foreach ($dvPath in @('tools\Pantheon.DuviriRolls.psm1', 'tools\Pantheon.DevUpdate.psm1', 'tools\Pantheon.PortauKeep.psm1', 'tools\Pantheon.VendorKeep.psm1', 'tools\Pantheon.PanelKeep.psm1', 'tools\Pantheon.CornerKeep.psm1', 'tools\Pantheon.ScreenKeep.psm1', 'tools\Pantheon.DevClean.psm1' | ForEach-Object { Join-Path $repoRoot $_ })) { if (Test-Path -LiteralPath $dvPath) { [regex]::Matches([IO.File]::ReadAllText($dvPath), '(?m)^function ([A-Za-z]+-[A-Za-z0-9]+)') | ForEach-Object { $_.Groups[1].Value } } })

# Calls known to be made only where the command is loaded, with why (module|command).
$known = @{
    'Pantheon.Catalogue.psm1|Invoke-PantheonEngine' = 'the catalogue is made in a runspace that loads Pantheon.Watch first (Pantheon.Helper.psm1''s catalogue job)'
    'Pantheon.VendorPrices.psm1|Invoke-PantheonEngine' = 'Get-PantheonVendorNames runs only in the vendor reader''s runspace, which loads Pantheon.Watch first'
    'Pantheon.VendorPrices.psm1|New-PantheonEngineSession' = 'the vendor reader''s engine is opened only in its runspace, which loads Pantheon.Watch first'
    'Pantheon.VendorPrices.psm1|Invoke-PantheonEngineSession' = 'the vendor reader''s engine is opened only in its runspace, which loads Pantheon.Watch first'
    'Pantheon.VendorPrices.psm1|Close-PantheonEngineSession' = 'the vendor reader''s engine is opened only in its runspace, which loads Pantheon.Watch first'
    'Pantheon.VendorPrices.psm1|Read-PantheonRelicOcrLines' = 'Read-PantheonVendorPicture runs only in the vendor reader''s runspace, which loads Pantheon.RelicScreen first'
    'Pantheon.Relay.psm1|Import-PantheonSocialBundle' = 'reached only with a relay session, and the check with a session runs in a runspace that loads Pantheon.Social (the helper''s module list)'
    'Pantheon.Relay.psm1|Remove-PantheonSocialEnvelopes' = 'as Import-PantheonSocialBundle: only with a session, in the check''s runspace'
    'Pantheon.TileShare.psm1|Invoke-PantheonRelayRequest' = 'Send-PantheonTileShare runs only in the sending''s runspace, which loads Pantheon.Relay first (the helper''s Update-PantheonTileShareWatch)'
    'Pantheon.TileShare.psm1|Get-PantheonRelayInfo' = 'as Invoke-PantheonRelayRequest: only in the sending''s runspace'
    'Pantheon.ErrorReports.psm1|Invoke-PantheonRelayRequest' = 'Send-PantheonErrorReports runs only in the sending''s runspace, which loads Pantheon.Relay first (the helper''s Update-PantheonErrorReportWatch)'
    'Pantheon.ErrorReports.psm1|Get-PantheonRelayInfo' = 'as Invoke-PantheonRelayRequest: only in the sending''s runspace'
}
$clock = [Diagnostics.Stopwatch]::StartNew()
$missing = New-Object System.Collections.ArrayList
$calls = 0
foreach ($f in $files) {
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$null, [ref]$null)
    # (2026-12-26) A function of the file defined twice: the later one takes the place of the first, without a word.
    foreach ($g in @($ast.EndBlock.Statements | Where-Object { $_ -is [System.Management.Automation.Language.FunctionDefinitionAst] } | Group-Object Name | Where-Object { $_.Count -gt 1 })) { [void]$missing.Add(('{0}:{1}: {2} is defined twice in this module' -f $f.Name, $g.Group[1].Extent.StartLineNumber, $g.Name)) }
    $named = @{}
    $cmds = @($ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true))
    # A call inside a script block that imports modules itself (one run in a runspace of its own, or a function that
    # loads its partner) is looked up where that block runs, not in this module's scope: left to that block. The blocks
    # holding an Import-Module (the file itself apart) are marked once.
    $loads = New-Object 'System.Collections.Generic.HashSet[object]'
    foreach ($c in $cmds) { if ($c.GetCommandName() -eq 'Import-Module') { for ($a = $c.Parent; $a -and $a -ne $ast; $a = $a.Parent) { if ($a -is [System.Management.Automation.Language.ScriptBlockAst]) { [void]$loads.Add($a) } } } }
    foreach ($c in $cmds) {
        $n = $c.GetCommandName()
        if (-not $n -or $n -notmatch '^[A-Z][a-z]+-Pantheon') { continue }
        $own = $false
        for ($a = $c.Parent; $a -and $a -ne $ast; $a = $a.Parent) { if ($loads.Contains($a)) { $own = $true; break } }
        if ($own) { continue }
        if (-not $named.ContainsKey($n)) { $named[$n] = $c.Extent.StartLineNumber }
    }
    # Functions the file defines are found whatever runs them (a script block handed to a runspace of its own included).
    foreach ($d in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] }, $true)) { $named.Remove($d.Name) }
    if (-not $named.Count) { continue }
    $calls += $named.Count
    $rs = [runspacefactory]::CreateRunspace(); $rs.Open()
    $ps = [powershell]::Create(); $ps.Runspace = $rs
    [void]$ps.AddScript({
        param($path, $names)
        $m = Import-Module $path -PassThru -DisableNameChecking -WarningAction SilentlyContinue
        $late = @{}; try { foreach ($k in @((& $m { if (Get-Variable -Name LateFile -Scope Script -ErrorAction SilentlyContinue) { $script:LateFile.Keys } }))) { $late[$k] = $true } } catch { }
        @(foreach ($n in $names) { if (-not $late.ContainsKey($n) -and -not (& $m { param($x) Get-Command -Name $x -ErrorAction SilentlyContinue } $n)) { $n } })
    }).AddArgument($f.FullName).AddArgument(@($named.Keys))
    try {
        $out = @($ps.Invoke())
        # (outside Windows there is no System.Web.Extensions; a module that loads it still gives its commands)
        foreach ($e in $ps.Streams.Error) { if ($env:OS -ne 'Windows_NT' -and [string]$e -like '*System.Web.Extensions*') { continue }; [void]$missing.Add(('{0}: could not be imported: {1}' -f $f.Name, [string]$e)) }
        foreach ($n in $out) { if ($dv -notcontains $n -and -not $known.ContainsKey($f.Name + '|' + $n)) { [void]$missing.Add(('{0}:{1}: {2} is not found from this module' -f $f.Name, $named[$n], $n)) } }
    } catch { [void]$missing.Add(('{0}: could not be imported: {1}' -f $f.Name, $_.Exception.Message)) }
    finally { $ps.Dispose(); $rs.Dispose() }
}
foreach ($m in $missing) { Write-Output $m }
Write-Output ('{0} modules, {1} commands called, {2} not found ({3:N1} s)' -f $files.Count, $calls, $missing.Count, $clock.Elapsed.TotalSeconds)
if ($missing.Count) { exit 1 }
exit 0
