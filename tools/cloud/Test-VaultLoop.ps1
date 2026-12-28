# The thread that marks a Spy vault's consoles, run on Linux over a made-up game (2026-12-27; tools/test-cloud.sh vault). What is
# real: the thread's code (helper/Pantheon.VaultMarks.psm1), the choice of the marks (PantheonVault.cs, VaultSteps) and the
# helper's part that starts and stops it. What is made up: the game's window and the signs found in it. Exit code 1 when a check fails.
$ErrorActionPreference = 'Stop'
$root = Split-Path (Split-Path $PSScriptRoot); $helper = Join-Path $root 'helper'
$fake = @'
namespace Pantheon {
    public class FakePic : System.IDisposable { public int Width = 1920, Height = 1080; public static int Made, LetGo; public FakePic() { Made++; } public void Dispose() { LetGo++; }
        public int PixelFormat = 0; public FakePic Clone(System.Drawing.Rectangle r, int f) { return new FakePic { Width = r.Width, Height = r.Height }; }
        public void Save(string path) { System.IO.File.WriteAllText(path, Width + "x" + Height); } }
    public static class Vision {
        public static bool Front = true, Broken, Signs = true; public static int Up;
        public static void SetCaller(string n) { }
        public static bool GameInFront() { return Front; }
        public static System.IntPtr WarframeWindow() { return new System.IntPtr(1); }
        public static FakePic CaptureWindow(System.IntPtr w) { if (Broken) throw new System.Exception("made to fail"); return new FakePic(); }
        static VaultSign S(int n, int place, double x, double y, double w, double turn, double foot) { return new VaultSign { Number = n, Place = place, X = x, Y = y, W = w, H = w * 1.28, Turn = turn, Fit = 0.8, Lead = 0.3, Foot = foot }; }
        public static System.Collections.Generic.List<VaultSign> Look() {
            var l = new System.Collections.Generic.List<VaultSign>(); if (!Signs) return l;
            l.Add(S(4, 0, 1200, 500, 80, 0, 0.4)); l.Add(S(5, 0, 1500, 500, 80, 0, 0.4)); l.Add(S(3, 0, 900, 500, 80, 0, 0.4)); if (Up > 0) l.Add(S(4, 1, 850, 150, 30, -0.8, 0)); return l;
        }
    }
}
'@
$cs = [IO.File]::ReadAllText((Join-Path $helper 'PantheonVault.cs')).Replace("`r`n", "`n")
$cut = [regex]::Replace($cs, 'public List<VaultSign> Find\(Bitmap b[^\n]*', 'public List<VaultSign> Find(FakePic b) { return Vision.Look(); }')
if ($cut -eq $cs) { throw 'the finder was not found in PantheonVault.cs' }
Add-Type -TypeDefinition ($cut + $fake) -ReferencedAssemblies System.Drawing.Common, System.Drawing.Primitives, System.Runtime, System.Runtime.InteropServices, System.Collections, System.Threading
$failed = 0
$check = { param($what, $ok, $more) if ($ok) { Write-Output "ok   $what" } else { $script:failed++; Write-Output "FAIL $what  $more" } }
$until = { param([scriptblock]$Want, [int]$Ms = 5000) $sw = [Diagnostics.Stopwatch]::StartNew(); while ($sw.ElapsedMilliseconds -lt $Ms) { if (& $Want) { return $true }; Start-Sleep -Milliseconds 20 }; return $false }
$env:PANTHEON_HOME = Join-Path ([IO.Path]::GetTempPath()) ('vault-loop-' + [guid]::NewGuid().ToString('N')); $env:PANTHEON_CONFIG = $env:PANTHEON_HOME
try {
    Import-Module (Join-Path $helper 'Pantheon.Helper.psm1') -Force -DisableNameChecking -WarningAction SilentlyContinue
    $mod = Get-Module Pantheon.Helper
    $over = [hashtable]::Synchronized(@{ Ended = $false; VaultMarks = $null; VaultMarksAt = $null })
    $st = [pscustomobject]@{ VaultMarks = $null; StepErrors = $null; Settings = $null; Overlay = [pscustomobject]@{ Box = $over } }
    $go = { param($code, $key) & $mod { param($s, $c, $k) Update-PantheonVaultMarks -State $s -Code $c -Key $k } $st $code $key }
    $said = { if (-not $over.VaultMarks) { return 'none' }; (@($over.VaultMarks.list | ForEach-Object { "$($_.Steps)$(if ($_.Next) { '!' })@$($_.X)" }) -join ' ') }
    & $go @(4, 5, 3) '0|1'
    & $check 'the thread starts for a code and marks its consoles' (& $until { (& $said) -eq '1st!@1200 2nd@1500 3rd@900' }) (& $said)
    [Pantheon.Vision]::Up = 1
    & $check 'after the first press the second console is the next' (& $until { (& $said) -eq '1st done@1200 2nd!@1500 3rd@900' }) (& $said)
    $now = { [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
    & $mod { param($r, $t) Add-PantheonVaultPress -Marks $r -At $t } $st.VaultMarks.Run (& $now); Start-Sleep -Milliseconds 600
    & $check 'the sound of the press just shown moves nothing on' ((& $said) -eq '1st done@1200 2nd!@1500 3rd@900' -and $st.VaultMarks.Run.Box.HeardAll -eq 1) (& $said)
    Start-Sleep -Milliseconds 2700; & $mod { param($r, $t) Add-PantheonVaultPress -Marks $r -At $t } $st.VaultMarks.Run (& $now)
    & $check 'a press heard and not shown marks the console after it' (& $until { (& $said) -eq '1st done@1200 2nd done@1500 3rd!@900' } 900) (& $said)
    & $check 'and nothing is next once the picture keeps showing one press less' (& $until { (& $said) -eq '1st done@1200 2nd@1500 3rd@900' }) (& $said)
    $st.VaultMarks.Run.Box.ForgetMs = 1500; [Pantheon.Vision]::Up = 0; [Pantheon.Vision]::Signs = $false; [void](& $until { (& $said) -eq '' }); Start-Sleep -Milliseconds 1700; [Pantheon.Vision]::Signs = $true
    & $check 'consoles seen again after a while with nothing pressed (the next vault, the same code): from its first step' (& $until { (& $said) -eq '1st!@1200 2nd@1500 3rd@900' }) (& $said)
    [Pantheon.Vision]::Front = $false
    & $check 'nothing is marked while another program is in front' (& $until { (& $said) -eq '' }) (& $said)
    [Pantheon.Vision]::Front = $true; [Pantheon.Vision]::Up = 0; $first = $st.VaultMarks.Run
    & $check 'the next vault''s code gets a thread of its own, the old one let go, from its first step' (& $until { & $go @(3, 5, 4) '1|2'; $st.VaultMarks -and $st.VaultMarks.Key -eq '1|2' -and (& $said) -eq '1st!@900 2nd@1500 3rd@1200' }) (& $said)
    & $check 'its shell is let go' ($first.Box.Ended -and -not $first.Shell) ''
    & $go $null ''
    & $check 'with no code the marks go at once' ($null -eq $over.VaultMarks) (& $said)
    & $check 'and the thread ends' (& $until { & $go $null ''; $null -eq $st.VaultMarks }) ''
    & $check "every picture was let go ($([Pantheon.FakePic]::Made) taken)" ([Pantheon.FakePic]::Made -gt 3 -and [Pantheon.FakePic]::Made -eq [Pantheon.FakePic]::LetGo) "$([Pantheon.FakePic]::LetGo)"
    # A development build keeps pictures of a vault, with the consoles told and the code in the name; a released one none.
    Import-Module (Join-Path $root 'tools/Pantheon.ScreenKeep.psm1') -Force -DisableNameChecking
    & $check 'no picture is asked for without a development build''s log watch' ($first.Box.Samples -eq 0 -and $null -eq $first.Box.Sample) "$($first.Box.Samples)"
    $dir = Join-Path $env:PANTHEON_HOME 'screens'; $st | Add-Member NoteProperty LogWatch @{ screenKeep = (New-PantheonScreenKeep -Root $dir) }
    & $mod { Import-Module (Join-Path $args[0] 'tools/Pantheon.ScreenKeep.psm1') -DisableNameChecking } $root
    $kept = { @(if ([IO.Directory]::Exists($dir)) { [IO.Directory]::GetFiles($dir) | ForEach-Object { ([IO.Path]::GetFileName($_) -replace '^\d+-') + ' ' + [IO.File]::ReadAllText($_) } }) -join ', ' }
    [void](& $until { & $go @(4, 5, 3) '3|4'; (& $kept) })
    & $check 'a picture of the vault is kept, without the window''s edges' ((& $kept) -eq 'vault-345_453.png 1382x864') (& $kept)
    [void](& $until { & $go $null ''; $null -eq $st.VaultMarks }); [Pantheon.Vision]::Signs = $false
    [void](& $until { & $go @(4, 5, 3) '4|5'; (& $kept) -match 'vaultmiss' })
    & $check 'and one where no console was told, under a name of its own' ((& $kept) -match 'vaultmiss-0_453\.png') (& $kept)
    [void](& $until { & $go $null ''; $null -eq $st.VaultMarks }); [Pantheon.Vision]::Signs = $true
    & $check "every one of them was let go ($([Pantheon.FakePic]::Made) taken)" ([Pantheon.FakePic]::Made -eq [Pantheon.FakePic]::LetGo) "$([Pantheon.FakePic]::LetGo)"
    $st.LogWatch = $null
    [Pantheon.Vision]::Broken = $true
    & $go @(4, 5, 3) '2|3'; $run = $st.VaultMarks.Run
    $gave = & $until { $run.Box.Ended } 9000
    [Pantheon.Vision]::Broken = $false; foreach ($i in 1..20) { & $go @(4, 5, 3) '2|3'; Start-Sleep -Milliseconds 20 }
    & $check 'after five failed looks it gives up for that code, marks nothing and is not started again' ($gave -and $run.Box.Error -match 'made to fail' -and $null -eq $over.VaultMarks -and [object]::ReferenceEquals($st.VaultMarks.Run, $run)) "$gave $($run.Box.Error)"
} catch { $failed++; Write-Output "FAIL the thread's checks ran to their end  $($_.Exception.Message) $($_.InvocationInfo.PositionMessage)" }
finally { Remove-Item -LiteralPath $env:PANTHEON_HOME -Recurse -Force -ErrorAction SilentlyContinue }
exit [int][bool]$failed
