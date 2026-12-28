#!/usr/bin/env bash
# The part of Pantheon's tests that runs on Linux, for work in a cloud container (2026-12-25). No Windows, no network
# for the tests themselves, made-up data only.
#   tools/test-cloud.sh                 everything below
#   tools/test-cloud.sh engine robust   only those steps
# Steps:
#   syntax    every .ps1 and .psm1 parses (PowerShell 7's parser; code only PowerShell 5.1 refuses is not caught)
#   commands  tools/Test-PantheonCommands.ps1: every Pantheon command a helper module calls is found
#   sound     tools/Test-GameSound.ps1: Warframe's own sound and the Joker's chime in it, on made-up sound
#   dialogue  tools/Test-VoiceLines.ps1: dialogue lines learned from the log, the box and the sound, on made-up voices
#   hex       tools/Test-HexOverrides.ps1: the Hex Overrides listed over the game in 1999 missions, on made-up data
#   calendar  tools/Test-CalendarOwned.ps1: the 1999 calendar found in a picture and the counts over its prizes, on drawn ones
#   vault     tools/Test-VaultCode.ps1: the numbers under a Spy vault's code on Fornax, on drawn symbols,
#             and from the chime to the code over a made-up game (tools/cloud/Test-JokerLoop.ps1)
#   riven     tools/Test-RivenCheck.ps1: the Riven check, from text lines to rolls, on made-up cards, and its
#             thread over a made-up game (tools/cloud/Test-RivenLoop.ps1)
#   python    the wiki table reader, the wiki table comparison, the comparison with the game's files (on made-up tables),
#             vendors.json is what its tool makes of shops.json, and game-themed.css is what its tool makes
#   node      tests/js/*.node.js: the relay session, friend request, moderation and last-mission map flows
#   engine    tests/js/engine-tests.html in headless Chromium, with the arguments tools/Test-Pantheon.ps1 uses
#   logcues   tools/Test-LogCues.ps1: the EE.log cues added from 2026-12-25 on, on made-up lines
#   rankups   tools/Test-RankUps.ps1: the mods ranked up, told between two inventory copies, on made-up copies
#   saved     tools/Test-SavedFiles.ps1: the player's saved files held open, damaged or cut off, on made-up data
#   signing   tools/Test-ReleaseSigning.ps1: signed updates, with throwaway keys (needs git and openssl)
#   archimedea tools/Test-ArchimedeaWeeks.ps1: the week's Archimedea setups, kept when their session goes
#   radio     tools/Test-RadioLines.ps1: what was said on the radio in a mission, kept, and the lines picked to be told
#   tally     tools/Test-MissionTally.ps1: a mission's kills and downs kept at its end, on made-up lines
#   portau    tools/Test-PortauGames.ps1: each game of Portau kept move by move, on made-up games
#   updates   tools/Test-UpdateMoment.ps1: when Pantheon may install its own update beside the game, on made-up states
#   oldcopies tools/Test-OldCopies.ps1: older versions taken off after an update, and only the new one started, on made-up copies
#   loop      tools/Test-Loop.ps1: the helper loop's stopwatch, its looks at the files and windows, and when its steps are due
#   quietlog  tools/Test-QuietLog.ps1: a log that only grew by lines no reader uses is not read again, on a made-up log
#   problems  tools/Test-Problems.ps1: failed steps kept in a file, and a crashed page loaded again, on made-up faults
#   badconditions  tools/Test-BadConditions.ps1: a stalling internet, a full disk and stops by force, against a stand-in server
#   alerts    tools/Test-Alerts.ps1: the player's own alerts, what is told where and when, on made-up data
#   routes    tools/Test-Routes.ps1: the helper's addresses no other check asks for, wrong input and no session key included
#   errors    tools/cloud/Test-ErrorReports.ps1: what went wrong, cleaned and sent, against a stand-in relay
#   windows   tools/cloud/Test-WindowsRules.ps1: rules of the Windows suite that failed on the PC only: the helper's C# as
#             Windows PowerShell compiles it, the guards, the late modules' names, the digests' rules number
#   robust    tools/Test-Robust.ps1: every page with each made-up account, in both layouts
#   vendor    the vendor price reader: how much it reads right and how fast (tools/bench-vendor-read.js), its thread over
#             a made-up visit (tools/cloud/Test-VendorLoop.ps1), a reading's way to a kept price (Test-VendorKeep.ps1),
#             and how many made-up purchases get the right spending (tools/bench-purchases.js)
#   tiles     this PC's finished map tiles made ready (tools/cloud/Test-TileReady.ps1), corrected by hand
#             (Test-TileFix.ps1), what happens in each (Test-TileTags.ps1), finished tiles on the map after a mission (Test-TileDraw.ps1), made-up walks with the
#             camera and the character turned apart (Test-TrailWalk.ps1) or followed on the small map alone (Test-TrailCorner.ps1), rooms the game took off its map again (Test-TrailGone.ps1), the trail against the log's places (Test-TrailLog.ps1), players' tiles sent (Test-TileShare.ps1) and merged (Test-TileMerge.ps1), and the
#             common set made, published and taken by a player's copy (Test-TileSync.ps1)
# It does NOT replace tools/Test-Pantheon.ps1. The helper, its routes, EE.log reading, screen reading, windows, the relay
# client and the release checks need Windows PowerShell 5.1: a full run on a PC is still needed before a merge into
# master and before a release (only it writes tests/last-pass.json, which tools/Build-Release.ps1 asks for).
# Needs: node, python3, and Chromium (PANTHEON_TEST_BROWSER, default /opt/pw-browsers/chromium). PowerShell 7 is
# downloaded once from its GitHub release into PANTHEON_CLOUD_TOOLS (default ~/.cache/pantheon-cloud), its SHA-256
# checked; nothing is installed on the system. The vendor and alerts steps also need g++, and download ChakraCore (the engine family
# Windows' chakra.dll is of) from nuget.org the same way. Exit code 0 when every step passed, else 1.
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
step_logcues() { need_pwsh && run_pwsh -File "$repo/tools/Test-LogCues.ps1"; }
step_portau() { need_pwsh && run_pwsh -File "$repo/tools/Test-PortauGames.ps1"; }
step_radio() { need_pwsh && run_pwsh -File "$repo/tools/Test-RadioLines.ps1"; }
step_archimedea() { need_pwsh && run_pwsh -File "$repo/tools/Test-ArchimedeaWeeks.ps1"; }
step_tally() { need_pwsh && run_pwsh -File "$repo/tools/Test-MissionTally.ps1"; }
step_rankups() { need_pwsh && run_pwsh -File "$repo/tools/Test-RankUps.ps1"; }
step_saved() { need_pwsh && run_pwsh -File "$repo/tools/Test-SavedFiles.ps1"; }
step_problems() { need_pwsh && run_pwsh -File "$repo/tools/Test-Problems.ps1"; }
step_loop() { need_pwsh && run_pwsh -File "$repo/tools/Test-Loop.ps1"; }
step_badconditions() { need_pwsh && run_pwsh -File "$repo/tools/Test-BadConditions.ps1"; }
step_quietlog() { need_pwsh && run_pwsh -File "$repo/tools/Test-QuietLog.ps1"; }
step_updates() { need_pwsh && run_pwsh -File "$repo/tools/Test-UpdateMoment.ps1"; }
step_oldcopies() { need_pwsh && run_pwsh -File "$repo/tools/Test-OldCopies.ps1"; }
step_routes() { need_pwsh && run_pwsh -File "$repo/tools/Test-Routes.ps1"; }
step_sound() { need_pwsh && run_pwsh -File "$repo/tools/Test-GameSound.ps1"; }
step_dialogue() { need_pwsh && run_pwsh -File "$repo/tools/Test-VoiceLines.ps1"; }
step_hex() { need_pwsh && run_pwsh -File "$repo/tools/Test-HexOverrides.ps1"; }
step_calendar() { need_pwsh && run_pwsh -File "$repo/tools/Test-CalendarOwned.ps1"; }
step_vault() {
  need_pwsh || return 1
  local ok=0
  run_pwsh -File "$repo/tools/cloud/Test-VaultLoop.ps1" > "$scratch/vault.txt" 2>&1 & local first=$!
  run_pwsh -File "$repo/tools/cloud/Test-JokerLoop.ps1" > "$scratch/joker.txt" 2>&1 & local second=$!
  run_pwsh -File "$repo/tools/Test-VaultCode.ps1" || ok=1
  wait "$first" || ok=1; wait "$second" || ok=1; cat "$scratch/vault.txt" "$scratch/joker.txt"
  return $ok
}
step_riven() {
  need_pwsh && need_chakra || return 1
  local ok=0
  LD_LIBRARY_PATH="$chakra_path" run_pwsh -File "$repo/tools/Test-RivenCheck.ps1" > "$scratch/riven.txt" 2>&1 & local first=$!
  LD_LIBRARY_PATH="$chakra_path" run_pwsh -File "$repo/tools/cloud/Test-RivenLoop.ps1" || ok=1
  wait "$first" || ok=1; cat "$scratch/riven.txt"
  return $ok
}
step_signing() { need_pwsh && run_pwsh -File "$repo/tools/Test-ReleaseSigning.ps1"; }
step_errors() { need_pwsh && run_pwsh -File "$repo/tools/cloud/Test-ErrorReports.ps1"; }
step_python() {
  local ok=0
  python3 -I "$repo/tools/data/test_wiki_reader.py" || ok=1
  python3 -I "$repo/tools/data/compare_wiki_tables.py" --self-test | tail -n 1 || ok=1
  python3 -I "$repo/tools/data/check_game_data.py" --self-test || ok=1
  python3 -I "$repo/tools/data/update_vendor_table.py" --check || ok=1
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

chakra_version=3.31.0
chakra_sha256=28b6c61766b233d8e676e1b7fcaa4e12e8e5ed1f234b31c7a71878063c7a1a07
chakra_path=''
need_chakra() {
  [ -n "$chakra_path" ] && return 0
  local dir="$tools/chakra-$chakra_version" pkg=javascriptengineswitcher.chakracore.native.linux-x64
  if [ ! -f "$dir/libChakraCore.so" ]; then
    mkdir -p "$tools"
    curl -fsSL -o "$scratch/chakra.zip" "https://api.nuget.org/v3-flatcontainer/$pkg/$chakra_version/$pkg.$chakra_version.nupkg" || { echo 'ChakraCore could not be downloaded'; return 1; }
    echo "$chakra_sha256  $scratch/chakra.zip" | sha256sum -c --quiet || return 1
    rm -rf "$dir.part"; mkdir -p "$dir.part"
    python3 -I -c 'import sys, zipfile; open(sys.argv[2], "wb").write(zipfile.ZipFile(sys.argv[1]).read("runtimes/linux-x64/native/libChakraCore.so"))' "$scratch/chakra.zip" "$dir.part/libChakraCore.so" && mv "$dir.part" "$dir" || return 1
  fi
  # The one call Windows' chakra.dll has and this one leaves out, made each time from its source.
  mkdir -p "$scratch/chakra"
  g++ -shared -fPIC -O1 -o "$scratch/chakra/chakra.dll" "$repo/tools/cloud/chakra-shim.cpp" "$dir/libChakraCore.so" "-Wl,-rpath,$dir" || return 1
  cp "$scratch/chakra/chakra.dll" "$scratch/chakra/chakra.dll.so"
  chakra_path="$scratch/chakra:$dir"
}
step_alerts() { need_pwsh && need_chakra && LD_LIBRARY_PATH="$chakra_path" run_pwsh -File "$repo/tools/Test-Alerts.ps1"; }
# Windows' own .NET Framework and PowerShell 5, as reference files only (Microsoft's packages): the names and types, no code.
step_windows() {
  need_pwsh || return 1
  local dir="$tools/windows-refs-1" p url sha
  if [ ! -f "$dir/System.Management.Automation.dll" ]; then
    rm -rf "$dir.part"; mkdir -p "$dir.part"
    for p in microsoft.netframework.referenceassemblies.net48/1.0.3/8a7e348538e7eb91351696911689f49e3d4f63f8bab517432bbe159b8b1104a2 \
             microsoft.powershell.5.referenceassemblies/1.1.0/2bc5ab45f20bfa5d9d141611cf8b68c23a8d94371f01bcea65e5f71a86deea45; do
      sha="${p##*/}"; p="${p%/*}"; url="https://api.nuget.org/v3-flatcontainer/$p/${p%/*}.${p#*/}.nupkg"
      curl -fsSL -o "$scratch/refs.zip" "$url" || { echo "$url could not be downloaded"; return 1; }
      echo "$sha  $scratch/refs.zip" | sha256sum -c --quiet || return 1
      python3 -I -c '
import sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
for n in z.namelist():
    d, _, f = n.rpartition("/")
    if f.endswith(".dll") and (d == "build/.NETFramework/v4.8" or d == "lib/net4" and f == "System.Management.Automation.dll"):
        open(sys.argv[2] + "/" + f, "wb").write(z.read(n))' "$scratch/refs.zip" "$dir.part" || return 1
    done
    rm -rf "$dir"; mv "$dir.part" "$dir" || return 1
  fi
  run_pwsh -File "$repo/tools/cloud/Test-WindowsRules.ps1" -References "$dir"
}
step_vendor() {
  need_pwsh && need_chakra || return 1
  local ok=0
  node "$repo/tools/bench-vendor-read.js" --check || ok=1
  node "$repo/tools/bench-purchases.js" --check || ok=1
  LD_LIBRARY_PATH="$chakra_path" run_pwsh -File "$repo/tools/cloud/Test-VendorKeep.ps1" || ok=1
  # (in a whole run its reader is timed at the end, with nothing beside it: see below)
  if [ -z "${PANTHEON_CLOUD_BESIDE:-}" ]; then step_vendorloop || ok=1; fi
  return $ok
}
step_vendorloop() {
  need_pwsh && need_chakra || return 1
  LD_LIBRARY_PATH="$chakra_path" run_pwsh -File "$repo/tools/cloud/Test-VendorLoop.ps1" -Check
}
step_tiles() {
  need_pwsh || return 1
  local ok=0
  # (side by side: the comparing takes most of the time)
  local jobs=() f
  for f in Ready Fix Draw Merge Share Sync Tags; do run_pwsh -File "$repo/tools/cloud/Test-Tile$f.ps1" > "$scratch/tile-$f.txt" 2>&1 & jobs+=($!); done
  run_pwsh -File "$repo/tools/cloud/Test-TrailWalk.ps1" > "$scratch/trail-walk.txt" 2>&1 & jobs+=($!)
  run_pwsh -File "$repo/tools/cloud/Test-TrailCorner.ps1" > "$scratch/trail-corner.txt" 2>&1 & jobs+=($!)
  run_pwsh -File "$repo/tools/cloud/Test-TrailGone.ps1" > "$scratch/trail-gone.txt" 2>&1 & jobs+=($!)
  run_pwsh -File "$repo/tools/cloud/Test-TrailLog.ps1" > "$scratch/trail-log.txt" 2>&1 & jobs+=($!)
  for f in "${jobs[@]}"; do wait "$f" || ok=1; done
  cat "$scratch/trail-walk.txt" "$scratch/trail-corner.txt" "$scratch/trail-gone.txt" "$scratch/trail-log.txt"
  for f in Ready Fix Draw Merge Share Sync Tags; do cat "$scratch/tile-$f.txt"; done
  return $ok
}

# A whole run gives the two longest steps, vendor and tiles, to a second run of this script beside it: one after another it
# took GitHub just over the 10 minutes a run could last there then (2026-12-27; now 15). It starts once what both download is there (after riven).
beside=''; whole=''
steps=("$@"); [ ${#steps[@]} -eq 0 ] && whole=yes && steps=(syntax commands windows logcues sound dialogue hex calendar vault riven rankups saved signing updates oldcopies loop quietlog problems badconditions tally radio archimedea portau alerts routes errors python node engine robust)
for s in "${steps[@]}"; do
  if ! declare -F "step_$s" > /dev/null; then echo "No step named '$s'."; failed+=("$s"); continue; fi
  echo "== $s"
  if "step_$s"; then echo "ok: $s"; else echo "FAILED: $s"; failed+=("$s"); fi
  if [ -n "$whole" ] && [ "$s" = riven ]; then PANTHEON_CLOUD_BESIDE=1 "$repo/tools/test-cloud.sh" vendor tiles > "$scratch/beside.txt" 2>&1 & beside=$!; fi
done
if [ -n "$beside" ]; then wait "$beside" || failed+=('vendor or tiles, see above'); cat "$scratch/beside.txt"; fi
# The vendor reader is measured in real time, panels up for half a second among them: beside the browsers of the step robust it
# missed one on GitHub (2026-12-27). So it runs last, alone.
if [ -n "$whole" ]; then echo '== vendorloop'; if step_vendorloop; then echo 'ok: vendorloop'; else echo 'FAILED: vendorloop'; failed+=(vendorloop); fi; fi
if [ ${#failed[@]} -gt 0 ]; then echo "Failed: ${failed[*]}"; exit 1; fi
echo 'All steps passed. A full tools\Test-Pantheon.ps1 on Windows is still needed before a merge into master or a release.'
