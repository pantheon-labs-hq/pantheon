# Pantheon release helpers (developer only): which files ship to players, and a fingerprint of them.
# Used by Test-Pantheon.ps1 (records the fingerprint after a passing run) and Build-Release.ps1
# (refuses to package files that differ from what the tests passed). Reads files only.

Set-StrictMode -Version 2.0

# Only these ship. Never: tests, tools, git files.
$script:ShipFiles = @('Start-Pantheon.cmd', 'Start-Trainer.cmd', 'Uninstall-Pantheon.cmd', 'version.json', 'README.md', 'INSTALL.md',
    'docs/user-guide.md', 'docs/security.md', 'docs/troubleshooting.md', 'docs/version-history.md', 'docs/reference/what-pantheon-keeps.md')
$script:ShipFolders = @('helper', 'app', 'trainer')
$script:ShipExtensions = @('.cmd', '.ps1', '.psm1', '.cs', '.html', '.css', '.js', '.json', '.md', '.svg', '.png', '.jpg', '.webp', '.ico', '.woff2')   # .woff2: Roboto for the 1999 calendar (s57)
# Plan 25: the two Microsoft files Pantheon's own window needs, with their licence and notice. Named one by one, so no
# other .dll or .txt can ever ship by accident.
$script:ShipExact = @('helper/webview2/Microsoft.Web.WebView2.Core.dll', 'helper/webview2/WebView2Loader.dll', 'helper/webview2/LICENSE.txt', 'helper/webview2/NOTICE.txt',
    'app/data/game/LICENSE-public-export-plus.txt',   # (2026-12-12) the MIT notice of the game prices' source
    'app/js/vendor/LICENSES.txt',   # (social step 1) the licences of the two QR libraries (qrcodegen MIT, jsQR Apache-2.0)
    # (Looks, step 5) The picture cut-out: ONNX Runtime 1.32.0 (MIT) and BiRefNet's light model (MIT), with their
    # licences and notices; sources and SHA-256 in helper/onnx/LICENSES.txt. They ship with the Look panel's picture
    # button (the lead, 2026-12-19: not before it is on the page).
    'helper/onnx/onnxruntime.dll', 'helper/onnx/birefnet-lite.onnx', 'helper/onnx/LICENSES.txt', 'helper/onnx/LICENSE-onnxruntime.txt',
    'helper/onnx/ThirdPartyNotices-onnxruntime.txt', 'helper/onnx/LICENSE-birefnet.txt')
# The files that ship and are not text (the release's privacy scan reads every other one): unchanged from their source
# (the cut-out's model: made from it by tools/data/make_cutout_model.py), each with its SHA-256 pinned (helper/webview2/README.md, helper/onnx/LICENSES.txt).
$script:ShipBinary = @('helper/webview2/Microsoft.Web.WebView2.Core.dll', 'helper/webview2/WebView2Loader.dll', 'helper/onnx/onnxruntime.dll', 'helper/onnx/birefnet-lite.onnx')

function Get-PantheonShippingBinaries { return @($script:ShipBinary) }

function Get-PantheonShippingFiles {
    # Returns repo-relative paths with forward slashes, sorted, for every file that ships.
    param([string]$RepoRoot)
    $list = New-Object System.Collections.Generic.List[string]
    foreach ($f in @($script:ShipFiles) + @($script:ShipExact)) { if (Test-Path -LiteralPath (Join-Path $RepoRoot $f) -PathType Leaf) { $list.Add($f) } }
    foreach ($folder in $script:ShipFolders) {
        $base = Join-Path $RepoRoot $folder
        foreach ($file in Get-ChildItem -LiteralPath $base -Recurse -File) {
            if ($script:ShipExtensions -notcontains $file.Extension.ToLowerInvariant()) { continue }
            $rel = $file.FullName.Substring($RepoRoot.TrimEnd('\').Length + 1).Replace('\', '/')
            $list.Add($rel)
        }
    }
    return @($list | Sort-Object -Unique)
}

function Get-PantheonUnshippedFiles {
    # (s57) Files kept in git under app\ that would not ship (a type outside the list above): the page asks for them, a
    # player's copy would not have them. 0.1.6 shipped without the Focus tree backgrounds this way (.jpg was missing).
    param([string]$RepoRoot)
    $tracked = @(& git -C $RepoRoot ls-files -- app 2>$null)
    return @($tracked | Where-Object { $_ -and ($script:ShipExact -notcontains $_) -and ($script:ShipExtensions -notcontains [System.IO.Path]::GetExtension($_).ToLowerInvariant()) } | Sort-Object)
}

function Get-PantheonFileSha256 {
    param([string]$Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return (($sha.ComputeHash([System.IO.File]::ReadAllBytes($Path)) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
}

function Get-PantheonTreeHash {
    # One SHA-256 over "path:sha256" lines of every shipping file.
    param([string]$RepoRoot)
    $lines = foreach ($rel in Get-PantheonShippingFiles -RepoRoot $RepoRoot) { $rel + ':' + (Get-PantheonFileSha256 -Path (Join-Path $RepoRoot $rel)) }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return (($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes(($lines -join "`n"))) | ForEach-Object { $_.ToString('x2') }) -join '') } finally { $sha.Dispose() }
}

Export-ModuleMember -Function Get-PantheonShippingFiles, Get-PantheonUnshippedFiles,Get-PantheonFileSha256, Get-PantheonTreeHash, Get-PantheonShippingBinaries
