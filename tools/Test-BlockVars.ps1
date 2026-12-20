# Finds the uses in tools\Test-Pantheon.ps1 that a -Changed run would break: a variable set only inside Test-Block
# blocks, used outside every block (those lines always run) or in a block that is not one of the blocks that set it,
# not inside one, and does not need one (tools\test-map.json "needs"). A -Changed run skips the blocks no changed file
# picks, so such a use reads an empty value there although a full run passes (2026-12-19: $appRoot, set in 'watch',
# used in 'normalise'; $eeStart and others, set in 'eelog', used in 'ledger'). Reads the script's syntax only: runs
# nothing. Prints one line per variable and place; nothing when all is well.
# (2026-12-20) Also every Test-Check outside every block that tools\test-outside-blocks.txt does not list: "check outside any
# block: <name> (line N)". A -ShardOwn run runs such a check without a word and records nothing, so a check meant for
# a block run must be in a block; the list holds the ones the main run reports (as they were on 2026-12-20).
# -Outside lists every check outside every block, listed or not.
# Use: powershell -NoProfile -File tools\Test-BlockVars.ps1 [-Path tools\Test-Pantheon.ps1] [-MapPath tools\test-map.json] [-OutsidePath tools\test-outside-blocks.txt] [-Outside]
param([string]$Path = '', [string]$MapPath = '', [string]$OutsidePath = '', [switch]$Outside, [string]$ModuleRoot = '')
Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'
if (-not $Path) { $Path = Join-Path $PSScriptRoot 'Test-Pantheon.ps1' }
if (-not $MapPath) { $MapPath = Join-Path $PSScriptRoot 'test-map.json' }
if (-not $OutsidePath) { $OutsidePath = Join-Path $PSScriptRoot 'test-outside-blocks.txt' }
$tok = $null; $err = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Path, [ref]$tok, [ref]$err)
$map = Get-Content -Raw $MapPath | ConvertFrom-Json
$blocks = @(foreach ($b in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.IfStatementAst] -and $n.Clauses.Count -and $n.Clauses[0].Item1.Extent.Text -match '^\(?\s*Test-Block\b' }, $true)) {
    $tags = @([regex]::Matches($b.Clauses[0].Item1.Extent.Text, "'([^']+)'") | ForEach-Object { $_.Groups[1].Value })
    [pscustomobject]@{ s = $b.Extent.StartOffset; e = $b.Extent.EndOffset; line = $b.Extent.StartLineNumber; tags = $tags } })
function Get-Needs([string[]]$Tags) { $set = @{}; foreach ($t in $Tags) { $set[$t] = 1 }; $more = $true; while ($more) { $more = $false; foreach ($p in $map.needs.PSObject.Properties) { if ($set.ContainsKey($p.Name)) { foreach ($t in @($p.Value)) { if (-not $set.ContainsKey($t)) { $set[$t] = 1; $more = $true } } } } }; $set }
$blocks = @($blocks | Sort-Object s)
function Get-Around($n) {
    # The blocks around a node, outermost first (plain loops: this runs for every variable of a long script).
    $a = New-Object System.Collections.ArrayList; $o = $n.Extent.StartOffset; $e = $n.Extent.EndOffset
    foreach ($b in $blocks) { if ($b.s -gt $o) { break }; if ($o -ge $b.s -and $e -le $b.e) { [void]$a.Add($b) } }
    ,$a.ToArray()
}
$auto = @{}; foreach ($n in 'true','false','null','_','PSItem','args','input','this','PSScriptRoot','PSCommandPath','MyInvocation','PID','HOME','PSHOME','Error','LASTEXITCODE','matches','ErrorActionPreference','PSBoundParameters','ExecutionContext','Host','foreach','sender','event','EventArgs','ProgressPreference','WarningPreference','VerbosePreference','ConfirmPreference','PSVersionTable','OFS','StackTrace','PWD') { $auto[$n.ToLower()] = 1 }
function Test-Local($v, [string]$name) {
    # A function's or a script block's own parameter or variable (functions are their own scope: left out whole).
    for ($p = $v.Parent; $p; $p = $p.Parent) {
        if ($p -is [System.Management.Automation.Language.FunctionDefinitionAst]) { return $true }
        if ($p -is [System.Management.Automation.Language.ScriptBlockAst] -and $p.ParamBlock) { foreach ($q in $p.ParamBlock.Parameters) { if ($q.Name.VariablePath.UserPath -ieq $name) { return $true } } }
    }
    $false
}
$set = @{}; $use = New-Object System.Collections.ArrayList
foreach ($v in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.VariableExpressionAst] }, $true)) {
    $vp = $v.VariablePath; if (-not ($vp.IsUnqualified -or $vp.IsScript)) { continue }
    $name = ($vp.UserPath -replace '^script:', '').ToLower(); if ($auto.ContainsKey($name)) { continue }
    if (Test-Local $v $name) { continue }
    $p = $v.Parent
    $isSet = ($p -is [System.Management.Automation.Language.AssignmentStatementAst] -and $p.Left -eq $v) -or ($p -is [System.Management.Automation.Language.ForEachStatementAst] -and $p.Variable -eq $v) -or
        ($p -is [System.Management.Automation.Language.ConvertExpressionAst] -and $p.Parent -is [System.Management.Automation.Language.AssignmentStatementAst] -and $p.Parent.Left -eq $p)
    $around = Get-Around $v
    if ($isSet) { if (-not $set.ContainsKey($name)) { $set[$name] = New-Object System.Collections.ArrayList }; [void]$set[$name].Add($(if ($around.Count) { $around[-1] } else { 'top' })) }
    else { [void]$use.Add([pscustomobject]@{ name = $name; line = $v.Extent.StartLineNumber; around = $around }) }
}
# [ref]$x and Set-Variable/New-Variable -Name x: set where they are.
foreach ($c in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -match '^(Set|New)-Variable$' }, $true)) {
    $m = [regex]::Match($c.Extent.Text, "-Name\s+'?(\w+)"); if ($m.Success) { $nm = $m.Groups[1].Value.ToLower(); if (-not $set.ContainsKey($nm)) { $set[$nm] = New-Object System.Collections.ArrayList }; $a = Get-Around $c; [void]$set[$nm].Add($(if ($a.Count) { $a[-1] } else { 'top' })) }
}
$seen = @{}; $needsOf = @{}
# A name set outside every block somewhere is always set: none of its uses can be left empty.
# (PSBase.Keys: the script has a $keys, and a hashtable key of that name would hide the property.)
$always = @{}; foreach ($k in @($set.PSBase.Keys)) { foreach ($x in $set[$k]) { if ($x -is [string]) { $always[$k] = 1; break } } }
$found = foreach ($u in $use) {
    if (-not $set.ContainsKey($u.name) -or $always.ContainsKey($u.name)) { continue }
    $sets = $set[$u.name]
    $mine = @{}; foreach ($b in $u.around) { $mine[[string]$b.line] = 1 }
    $tk = (@(foreach ($b in $u.around) { $b.tags }) -join ','); if (-not $needsOf.ContainsKey($tk)) { $needsOf[$tk] = Get-Needs @($tk -split ',' | Where-Object { $_ }) }; $have = $needsOf[$tk]
    $ok = $false
    foreach ($s in $sets) {
        $inner = $s   # the innermost block that sets it
        if ( ($mine.ContainsKey([string]$inner.line) -or @($inner.tags | Where-Object { $have.ContainsKey($_) }).Count)) { $ok = $true; break }
    }
    if ($ok) { continue }
    $where = $(if ($u.around.Count) { "block '" + ($u.around[-1].tags -join ',') + "' (line $($u.around[-1].line))" } else { 'outside every block' })
    $key = $u.name + '|' + $where; if ($seen.ContainsKey($key)) { continue }; $seen[$key] = 1
    $from = (@($sets | ForEach-Object { "'" + ($_.tags -join ',') + "'" } | Sort-Object -Unique) -join ', ')
    '$' + $u.name + ' at line ' + $u.line + ', ' + $where + ': set only in block ' + $from
}
if (-not $Outside) { $found }
# (2026-12-20) Commands as well: a command of a module the script imports (Import-Module ...\<Name>.psm1), used where no
# import of that module came before it outside every block, in a block around the use, or in a block the use's blocks
# need. A -Changed or -ShardOwn run that skips the importing block finds no such command (2026-12-20: the shops block
# used Pantheon.Wiki, imported only in the cephalon block). The module's commands are the functions its file exports
# (Export-ModuleMember -Function, or all of them). Not counted: uses inside a function, and inside a script block run in
# a module's own scope (& $module { ... }). "command <name> (<module>) at line N, ...: imported only in block ...".
$modRoot = Split-Path -Parent (Split-Path -Parent $Path)
if ($ModuleRoot) { $modRoot = $ModuleRoot }
$varMod = @{}
foreach ($a in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and $n.Left -is [System.Management.Automation.Language.VariableExpressionAst] }, $true)) {
    $mm = [regex]::Match($a.Right.Extent.Text, '([\w.]+)\.psm1'); if ($mm.Success) { $varMod[$a.Left.VariablePath.UserPath.ToLower()] = $mm.Groups[1].Value }
}
$imports = New-Object System.Collections.ArrayList
foreach ($c in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Import-Module' }, $true)) {
    $arg = @($c.CommandElements | Select-Object -Skip 1 | Where-Object { $_ -isnot [System.Management.Automation.Language.CommandParameterAst] })[0]
    if (-not $arg) { continue }
    $mm = [regex]::Match($arg.Extent.Text, '([\w.]+)\.psm1'); $mods = @($(if ($mm.Success) { $mm.Groups[1].Value } elseif ($arg -is [System.Management.Automation.Language.VariableExpressionAst]) { $varMod[$arg.VariablePath.UserPath.ToLower()] }))
    # foreach ($m in 'A.psm1', 'B.psm1') { Import-Module (... $m) }: each module the loop names.
    if (-not $mods.Count -or -not $mods[0]) { for ($q = $c.Parent; $q; $q = $q.Parent) { if ($q -is [System.Management.Automation.Language.ForEachStatementAst] -and $arg.Extent.Text -match ('\$' + [regex]::Escape($q.Variable.VariablePath.UserPath) + '\b')) { $mods = @([regex]::Matches($q.Condition.Extent.Text, '([\w.]+)\.psm1') | ForEach-Object { $_.Groups[1].Value }); break } } }
    $ar = Get-Around $c
    foreach ($mod in $mods) { if ($mod) { [void]$imports.Add([pscustomobject]@{ mod = $mod; line = $c.Extent.StartLineNumber; around = $ar }) } }
}
$cmdMod = @{}
foreach ($mod in @($imports | ForEach-Object { $_.mod } | Sort-Object -Unique)) {
    $file = @(foreach ($d in 'helper', 'tools', 'trainer', '.') { $f = Join-Path (Join-Path $modRoot $d) ($mod + '.psm1'); if (Test-Path -LiteralPath $f -PathType Leaf) { Get-Item -LiteralPath $f } })[0]
    if (-not $file) { continue }
    $mt = $null; $me = $null; $mast = [System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$mt, [ref]$me)
    $fns = @($mast.EndBlock.Statements | Where-Object { $_ -is [System.Management.Automation.Language.FunctionDefinitionAst] } | ForEach-Object { $_.Name })
    $exp = @(foreach ($e in $mast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Export-ModuleMember' }, $false)) {
        $txt = $e.Extent.Text; $fm = [regex]::Match($txt, '(?s)-Function\s+(.+?)(?=\s-\w+\s|$)'); if ($fm.Success) { [regex]::Matches($fm.Groups[1].Value, '[\w*-]+') | ForEach-Object { $_.Value } } })
    $out = $(if ($exp.Count) { @($fns | Where-Object { $f = $_; @($exp | Where-Object { $f -like $_ }).Count }) } else { $fns })
    foreach ($f in $out) { $k = $f.ToLower(); if (-not $cmdMod.ContainsKey($k)) { $cmdMod[$k] = New-Object System.Collections.ArrayList }; if (-not $cmdMod[$k].Contains($mod)) { [void]$cmdMod[$k].Add($mod) } }
}
function Test-InModuleScope($n) {
    for ($p = $n.Parent; $p; $p = $p.Parent) {
        if ($p -is [System.Management.Automation.Language.FunctionDefinitionAst]) { return $true }
        if ($p -is [System.Management.Automation.Language.ScriptBlockExpressionAst] -and $p.Parent -is [System.Management.Automation.Language.CommandAst] -and
            $p.Parent.InvocationOperator -eq [System.Management.Automation.Language.TokenKind]::Ampersand -and $p.Parent.CommandElements[0] -ne $p) { return $true }
    }
    $false
}
$cmdSeen = @{}
$cmdFound = foreach ($c in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] }, $true)) {
    $cn = $c.GetCommandName(); if (-not $cn) { continue }
    $k = $cn.ToLower(); if (-not $cmdMod.ContainsKey($k)) { continue }
    if (Test-InModuleScope $c) { continue }
    $line = $c.Extent.StartLineNumber; $around = Get-Around $c
    $mine = @{}; foreach ($b in $around) { $mine[[string]$b.line] = 1 }
    $tk = (@(foreach ($b in $around) { $b.tags }) -join ','); if (-not $needsOf.ContainsKey($tk)) { $needsOf[$tk] = Get-Needs @($tk -split ',' | Where-Object { $_ }) }; $have = $needsOf[$tk]
    $ok = $false; $from = @()
    foreach ($i in @($imports | Where-Object { $cmdMod[$k] -contains $_.mod })) {
        $from += $(if ($i.around.Count) { "'" + ($i.around[-1].tags -join ',') + "'" } else { 'outside' })
        if ($i.line -gt $line) { continue }
        if (-not $i.around.Count) { $ok = $true; break }
        $inner = $i.around[-1]
        if ($mine.ContainsKey([string]$inner.line) -or @($inner.tags | Where-Object { $have.ContainsKey($_) }).Count) { $ok = $true; break }
    }
    if ($ok) { continue }
    $where = $(if ($around.Count) { "block '" + ($around[-1].tags -join ',') + "' (line $($around[-1].line))" } else { 'outside every block' })
    $key = $k + '|' + $where; if ($cmdSeen.ContainsKey($key)) { continue }; $cmdSeen[$key] = 1
    'command ' + $cn + ' (' + ($cmdMod[$k] -join ', ') + ') at line ' + $line + ', ' + $where + ': imported only ' + $(if ($from.Count) { 'in or after: ' + ((@($from | Sort-Object -Unique)) -join ', ') } else { 'nowhere before it' })
}
if (-not $Outside) { $cmdFound }
# Checks outside every block (not inside a function: a helper that calls Test-Check is not a check).
$listed = @{}
if (Test-Path -LiteralPath $OutsidePath -PathType Leaf) { foreach ($l in [IO.File]::ReadAllLines($OutsidePath)) { if ($l.Trim() -and -not $l.StartsWith('#')) { $listed[$l.Trim()] = 1 } } }
$outsideFound = foreach ($c in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Test-Check' }, $true)) {
    if ((Get-Around $c).Count) { continue }
    $inFn = $false; for ($p = $c.Parent; $p; $p = $p.Parent) { if ($p -is [System.Management.Automation.Language.FunctionDefinitionAst]) { $inFn = $true; break } }
    if ($inFn -or $c.CommandElements.Count -lt 2) { continue }
    $nm = $c.CommandElements[1].Extent.Text
    if ($Outside) { $(if ($listed.ContainsKey($nm)) { 'listed  ' } else { 'NEW     ' }) + 'line ' + $c.Extent.StartLineNumber + ': ' + $nm; continue }
    if (-not $listed.ContainsKey($nm)) { 'check outside any block: ' + $nm + ' (line ' + $c.Extent.StartLineNumber + ')' }
}
if ($Outside) { $outsideFound; return }
$outsideFound
