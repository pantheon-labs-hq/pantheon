#!/usr/bin/env bash
# The part of Pantheon's tests that runs on Linux, for work in a cloud container (2026-12-25). No Windows, no network
# for the tests themselves, made-up data only.
#   tools/test-cloud.sh                 everything below
#   tools/test-cloud.sh engine robust   only those steps
# Steps:
#   syntax    every .ps1 and .psm1 parses (PowerShell 7's parser; code only PowerShell 5.1 refuses is not caught)
#   commands  tools/Test-PantheonCommands.ps1: every Pantheon command a helper module calls is found
#   python    the wiki table reader, the wiki table comparison, and game-themed.css is what its tool makes
#   node      tests/js/*.node.js: the relay session, friend request, moderation and last-mission map flows
#   engine    tests/js/engine-tests.html in headless Chromium, with the arguments tools/Test-Pantheon.ps1 uses
#   robust    tools/Test-Robust.ps1: every page with each made-up account, in both layouts
# It does NOT replace tools/Test-Pantheon.ps1. The helper, its routes, EE.log reading, screen reading, windows, the relay
# client and the release checks need Windows PowerShell 5.1: a full run on a PC is still needed before a merge into
# master and before a release (only it writes tests/last-pass.json, which tools/Build-Release.ps1 asks for).
# Needs: node, python3, and Chromium (PANTHEON_TEST_BROWSER, default /opt/pw-browsers/chromium). PowerShell 7 is
# downloaded once from its GitHub release into PANTHEON_CLOUD_TOOLS (default ~/.cache/pantheon-cloud), its SHA-256
# checked; nothing is installed on the system. Exit code 0 when every step passed, else 1.
set -uo pipefail
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PANTHEON_TEST_BROWSER="${PANTHEON_TEST_BROWSER:-/opt/pw-browsers/chromium}"
tools="${PANTHEON_CLOUD_TOOLS:-$HOME/.cache/pantheon-cloud}"
ps_version=7.4.6
ps_sha256=6f6015203c47806c5cc444c19d8ed019695e610fbd948154264bf9ca8e157561
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
failed=()

pwsh_path=''
need_pwsh() {
  [ -n "$pwsh_path" ] && return 0
  local dir="$tools/pwsh-$ps_version"
  if [ ! -x "$dir/pwsh" ]; then
    mkdir -p "$tools"
    curl -fsSL -o "$scratch/pwsh.tgz" "https://github.com/PowerShell/PowerShell/releases/download/v$ps_version/powershell-$ps_version-linux-x64.tar.gz" || { echo 'PowerShell could not be downloaded'; return 1; }
    echo "$ps_sha256  $scratch/pwsh.tgz" | sha256sum -c --quiet || return 1
    rm -rf "$dir.part"; mkdir -p "$dir.part"
    tar xzf "$scratch/pwsh.tgz" -C "$dir.part" && chmod +x "$dir.part/pwsh" && mv "$dir.part" "$dir" || return 1
  fi
  pwsh_path="$dir/pwsh"
}
# The helper modules join paths onto these Windows folders as they load: empty made-up ones, so nothing real is met.
run_pwsh() {
  mkdir -p "$scratch/local" "$scratch/roaming"
  env "ProgramFiles=$scratch/none" "ProgramFiles(x86)=$scratch/none" "LOCALAPPDATA=$scratch/local" "APPDATA=$scratch/roaming" \
    "TEMP=$scratch" POWERSHELL_TELEMETRY_OPTOUT=1 "$pwsh_path" -NoProfile "$@"
}

step_syntax() {
  need_pwsh || return 1
  cat > "$scratch/syntax.ps1" <<'PS'
param([string]$Repo)
$bad = 0; $n = 0
foreach ($f in Get-ChildItem -LiteralPath $Repo -Recurse -File -Include *.ps1, *.psm1) {
    $n++; $errs = $null
    [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$null, [ref]$errs)
    foreach ($e in @($errs)) { if ($e) { $bad++; "$($f.FullName):$($e.Extent.StartLineNumber): $($e.Message)" } }
}
"$n scripts read, $bad errors"
exit [int][bool]$bad
PS
  run_pwsh -File "$scratch/syntax.ps1" -Repo "$repo"
}
step_commands() { need_pwsh && run_pwsh -File "$repo/tools/Test-PantheonCommands.ps1"; }
step_python() {
  local ok=0
  python3 -I "$repo/tools/data/test_wiki_reader.py" || ok=1
  python3 -I "$repo/tools/data/compare_wiki_tables.py" --self-test | tail -n 1 || ok=1
  python3 -I "$repo/tools/make_game_themed_css.py" --check || ok=1
  return $ok
}
step_node() {
  local ok=0 f
  for f in "$repo"/tests/js/*.node.js; do
    if node "$f" > "$scratch/node.txt" 2>&1; then echo "$(basename "$f"): $(tail -n 1 "$scratch/node.txt")"
    else ok=1; echo "$(basename "$f"): failed"; grep -v '^ok ' "$scratch/node.txt"; fi
  done
  return $ok
}
step_engine() {
  # As the suite's 'engine' block, and: no sandbox (a container runs as root), no proxy and no host names (nothing goes online).
  timeout 180 "$PANTHEON_TEST_BROWSER" --no-sandbox --no-proxy-server '--host-resolver-rules=MAP * ~NOTFOUND' \
    --disable-extensions --disable-default-apps --disable-component-update --disable-background-networking \
    --js-flags=--expose-gc --headless=new --disable-gpu --no-first-run --no-default-browser-check \
    --allow-file-access-from-files --virtual-time-budget=60000 "--user-data-dir=$scratch/engine" --dump-dom \
    "file://$repo/tests/js/engine-tests.html" > "$scratch/engine.html" 2> "$scratch/engine.txt"
  local title; title="$(grep -o '<title>[^<]*' "$scratch/engine.html" | head -n 1 | sed 's/<title>//')"
  echo "${title:-no answer from the browser}"
  sed 's/^.*<pre[^>]*>//' "$scratch/engine.html" | grep '^FAIL ' | head -n 20
  # At least 1,000 tests, as the suite asks: a page that loaded only some of its files is not a pass.
  [[ "$title" =~ ^PASS\ ([0-9]+)$ ]] && [ "${BASH_REMATCH[1]}" -ge 1000 ]
}
step_robust() {
  need_pwsh || return 1
  local ok=0 layout out
  for layout in pages desktop; do
    out="$(run_pwsh -File "$repo/tools/Test-Robust.ps1" -Layout "$layout" -Check -OutDir "$scratch/robust-$layout" 2>&1)" || ok=1
    out="$(printf '%s' "$out" | sed '/^[[:space:]]*$/d')"
    # -Check says nothing when there is no new finding; each scenario must have written its result.
    [ "$(grep -l 'id="robust-out"' "$scratch/robust-$layout"/dom-*.html 2>/dev/null | wc -l)" -eq 7 ] || { ok=1; echo "$layout: not every scenario ran"; }
    if [ -n "$out" ]; then ok=1; echo "$layout: $out"; else echo "$layout: no new finding"; fi
  done
  return $ok
}

steps=("$@"); [ ${#steps[@]} -eq 0 ] && steps=(syntax commands python node engine robust)
for s in "${steps[@]}"; do
  if ! declare -F "step_$s" > /dev/null; then echo "No step named '$s'."; failed+=("$s"); continue; fi
  echo "== $s"
  if "step_$s"; then echo "ok: $s"; else echo "FAILED: $s"; failed+=("$s"); fi
done
if [ ${#failed[@]} -gt 0 ]; then echo "Failed: ${failed[*]}"; exit 1; fi
echo 'All steps passed. A full tools\Test-Pantheon.ps1 on Windows is still needed before a merge into master or a release.'
