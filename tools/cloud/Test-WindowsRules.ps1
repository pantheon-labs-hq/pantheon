# Eight of the Windows suite's rules that the cloud can check too (tools/test-cloud.sh windows). Each once let a round
# fail on the PC only (2026-12-25):
#   - the helper's C# files compile as Windows PowerShell 5.1 compiles them: C# 5, .NET Framework, and a compiler
#     warning is an error there (Add-Type), so a field nobody sets keeps a whole file from loading;
#   - the guards against hand-written forms (tools/data/Test-Guards.ps1);
#   - no module but the helper names a late module, not even in a comment;
#   - the suite's two lists hold every tools\ module that the helper loads itself;
#   - the mission digests' rules number goes with the code that makes them (helper/Pantheon.EeLog.psm1);
#   - no check of the suite uses what only a skipped block sets or imports (tools/Test-BlockVars.ps1);
#   - no script of the project runs text as code;
#   - tools/Test-Robust.ps1 starts its browser with every quiet option of the helper's own.
# -References: a folder with .NET Framework 4.8's reference assemblies and Windows PowerShell 5's. Reads files only. Exit code 1 on a problem.
param([Parameter(Mandatory = $true)][string]$References)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$helper = Join-Path $repo 'helper'
$script:bad = 0
function Say([string]$What, [string[]]$Problems) {
    if ($Problems.Count) { $script:bad++; "FAIL $What"; $Problems | Select-Object -First 12 | ForEach-Object { "     $_" } } else { "ok   $What" }
}

$refs = [System.Collections.Generic.List[Microsoft.CodeAnalysis.MetadataReference]]::new()
foreach ($a in 'mscorlib', 'System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Web.Extensions', 'System.Management.Automation', 'System.Xml', 'System.Security', 'System.Net.Http') {
    $p = Join-Path $References "$a.dll"
    if (Test-Path -LiteralPath $p) { $refs.Add([Microsoft.CodeAnalysis.MetadataReference]::CreateFromFile($p)) }
}
$parse = [Microsoft.CodeAnalysis.CSharp.CSharpParseOptions]::new([Microsoft.CodeAnalysis.CSharp.LanguageVersion]::CSharp5)
$options = [Microsoft.CodeAnalysis.CSharp.CSharpCompilationOptions]::new([Microsoft.CodeAnalysis.OutputKind]::DynamicallyLinkedLibrary).WithAllowUnsafe($true).WithWarningLevel(4)
# The files the helper compiles together; every other file by itself.
$together = @(@('PantheonTrailWide.cs', 'PantheonTileLib.cs', 'PantheonTileCommon.cs', 'PantheonTileFix.cs', 'PantheonTileReview.cs', 'PantheonTileTags.cs', 'PantheonTileTagFill.cs'), @('PantheonVoice.cs', 'PantheonVoiceListen.cs', 'PantheonPressCue.cs', 'PantheonPickupCue.cs', 'PantheonDialogue.cs'))
$alone = @(Get-ChildItem -LiteralPath $helper -Filter '*.cs' | ForEach-Object Name | Where-Object { @($together | ForEach-Object { $_ }) -notcontains $_ } | Sort-Object)
$found = foreach ($set in @($alone | ForEach-Object { , @($_) }) + $together) {
    $trees = [Microsoft.CodeAnalysis.SyntaxTree[]]@($set | ForEach-Object {
        $f = Join-Path $helper $_
        [Microsoft.CodeAnalysis.CSharp.CSharpSyntaxTree]::ParseText([IO.File]::ReadAllText($f), $parse, $_, [Text.Encoding]::UTF8, [Threading.CancellationToken]::None)
    })
    $c = [Microsoft.CodeAnalysis.CSharp.CSharpCompilation]::Create('x', $trees, $refs, $options)
    foreach ($d in $c.GetDiagnostics([Threading.CancellationToken]::None)) { if ([string]$d.Severity -in 'Error', 'Warning') { [string]$d } }
}
Say "the helper's $((Get-ChildItem -LiteralPath $helper -Filter '*.cs').Count) C# files compile in C# 5 without a warning" @($found)

Say 'no new hand-written locale, plural, damage list, polarity map or StoreItems fold' @(@(& (Join-Path $repo 'tools/data/Test-Guards.ps1')) | Where-Object { $_ })

$late = @([regex]::Match([IO.File]::ReadAllText((Join-Path $helper 'Pantheon.Helper.psm1')), '(?s)\$script:LateModules = @\((.*?)\$script:LateFile').Groups[1].Value | ForEach-Object { [regex]::Matches($_, "'([^']+\.psm1)'") } | ForEach-Object { $_.Groups[1].Value })
$named = foreach ($f in @(Get-ChildItem -LiteralPath $helper -Filter '*.psm1') + @(Get-ChildItem -LiteralPath (Join-Path $repo 'tools') -Filter '*.psm1')) {
    if ($f.Name -eq 'Pantheon.Helper.psm1') { continue }
    $text = [IO.File]::ReadAllText($f.FullName)
    foreach ($l in $late) { if ($f.Name -ne $l -and $text.Contains($l)) { "$($f.Name) names $l" } }
}
if (-not $late.Count) { $named = @('the list of late modules was not found') }
Say "no other module names one of the $($late.Count) late modules" @($named)

# The tools\ modules that the helper loads itself in a development folder are named in two lists of the suite.
$own = @([regex]::Matches([IO.File]::ReadAllText((Join-Path $helper 'Pantheon.Helper.psm1')), "'tools\\(Pantheon\.\w+\.psm1)'") | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
$lists = [ordered]@{ 'Test-Pantheon.ps1' = 'AddArgument\(\[string\[\]\]@\(\(Join-Path \$repoRoot .tools\\Pantheon\.DuviriRolls[^\r\n]*'; 'Test-PantheonCommands.ps1' = '(?m)^\$dv = [^\r\n]*' }
$unlisted = @(foreach ($f in $lists.Keys) { $line = [regex]::Match([IO.File]::ReadAllText((Join-Path $repo "tools/$f")), $lists[$f]).Value; foreach ($n in $own) { if (-not $line.Contains($n)) { "$f does not list $n" } } })
Say "the suite knows the $($own.Count) tools modules that the helper loads" $unlisted

$ee = Import-Module (Join-Path $helper 'Pantheon.EeLog.psm1') -PassThru -DisableNameChecking -WarningAction SilentlyContinue
$now = (& $ee { Get-PantheonEeDigestCode }).code; $rules = & $ee { $script:EeDigestRules }
$listed = [IO.File]::ReadAllText((Join-Path $repo 'tools/Test-Pantheon.ps1')) -match ('\$dgSeen = @\{[^}\r\n]*\b' + $rules.n + " = '$now'")
Say "the mission digests' rules number goes with their code" @(if ($now -cne $rules.code -or -not $listed) { "raise EeDigestRules.n and write '$now' there and in the list `$dgSeen of tools/Test-Pantheon.ps1" })

Say 'no check uses what only another block sets or imports' @(@(& (Join-Path $repo 'tools/Test-BlockVars.ps1')) | Where-Object { $_ })

$asCode = foreach ($f in @('helper', 'tools', 'trainer' | ForEach-Object { Get-ChildItem -LiteralPath (Join-Path $repo $_) -Recurse -File -ErrorAction SilentlyContinue } | Where-Object { $_.Extension -in '.ps1', '.psm1' })) {
    $tree = [System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$null, [ref]$null)
    foreach ($n in $tree.FindAll({ param($x) $x -is [System.Management.Automation.Language.CommandAst] -or $x -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true)) {
        $hit = $(if ($n -is [System.Management.Automation.Language.CommandAst]) { @('Invoke-Expression', 'iex') -contains $n.GetCommandName() } else {
            $m = [string]$n.Member.Extent.Text
            ($m -eq 'Create' -and $n.Static -and $n.Expression.Extent.Text -match '^\[(System\.Management\.Automation\.)?scriptblock\]$') -or @('NewScriptBlock', 'GetScriptBlock', 'InvokeScript', 'ExpandString') -contains $m })
        if ($hit) { "$($f.Name) line $($n.Extent.StartLineNumber)" }
    }
}
Say 'no script runs text as code' @($asCode)

# (2026-12-27) AGENTS.md rule C4: Malwarebytes took a test script for a hidden one, as it joined letters by their character codes.
# A set of signs goes into a pattern as '\uE000-\uF8FF', a name with an accent through JSON ('"H\u00F6llvania"' | ConvertFrom-Json).
$spelled = foreach ($f in @('helper', 'trainer' | ForEach-Object { Get-ChildItem -LiteralPath (Join-Path $repo $_) -Recurse -File -ErrorAction SilentlyContinue } | Where-Object { $_.Extension -in '.ps1', '.psm1' })) {
    Select-String -LiteralPath $f.FullName -Pattern '[A-Za-z]'' \+ (\[string\])?\[char\]\d', '\[char\]\d\w* \+ (''[A-Za-z-]|(\[string\])?\[char\]\d)' | ForEach-Object { "$($f.Name) line $($_.LineNumber)" }
}
Say 'no script a player gets builds a word or a set of signs from character codes' @($spelled)

$connect = Import-Module (Join-Path $helper 'Pantheon.Connect.psm1') -PassThru -DisableNameChecking -ErrorAction SilentlyContinue 2>$null
$quiet = @(& $connect { Get-PantheonBrowserQuietFlags }); $robust = [IO.File]::ReadAllText((Join-Path $repo 'tools/Test-Robust.ps1'))
Say 'Test-Robust.ps1 has every quiet option of the helper''s browsers' @(if (-not $quiet.Count) { 'none found' }; $quiet | Where-Object { -not $robust.Contains("'$_'") })
exit [int]($script:bad -gt 0)
