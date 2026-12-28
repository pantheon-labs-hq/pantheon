// Hephaestus's Operator and Amp tab (session s52, the large gaps): put an Amp together from a prism and a scaffold,
// see each attack's numbers, and choose the two Amp arcanes and the two Operator arcanes to read what they do.
// The working out is PantheonAmp (app/js/engine/amp.js) over the wiki's Amp table (wiki.abilities.amps) and arcane
// table (wiki.abilities.operatorArcanes). Braces since s54, the Tektolyst Artifact and Focus since s54/s57; since s58
// (roadmap [25]) the arcanes are numbers too (counted when switched on: each waits on a trigger), each shot's energy
// gives how long the Amp fires and its damage a second over a cycle, and every attack is put against the enemy chosen
// on the Weapon tab (forge.target) through the weapon engine. The choice is kept by the helper (s53; see benchesLoad
// below), with a copy in this browser.
'use strict';

const OPERATOR_KEY = 'pantheon.operator';
// (2026-12-19) Kept one per account (PantheonAccountStorage, and the helper's benches): read again for the account
// switched to, and the helper asked again.
function operatorForgeRead(blank) {
  // (s54) school, artifactMods, artifactArcane: the Tektolyst Artifact; focusOff: leave the Focus ways out.
  Object.assign(blank, { prism: '', scaffold: '', whole: '', brace: '', ampArcanes: ['', ''], opArcanes: ['', ''], school: '', artifactMods: ['', '', '', '', ''], artifactArcane: '', focusOff: false, arcanesOn: false, from: '', fromAccount: false, touched: false, helperAsked: false });
  try { const kept = JSON.parse(localStorage.getItem(PantheonAccountStorage.name(OPERATOR_KEY)) || 'null'); if (kept && typeof kept === 'object') for (const k of ['prism', 'scaffold', 'whole', 'brace', 'school', 'artifactArcane']) if (typeof kept[k] === 'string') blank[k] = kept[k].slice(0, 60);
    if (kept && Array.isArray(kept.artifactMods)) blank.artifactMods = [0, 1, 2, 3, 4].map(i => String(kept.artifactMods[i] || '').slice(0, 60)); if (kept) { blank.focusOff = kept.focusOff === true; blank.arcanesOn = kept.arcanesOn === true; }
    if (kept && Array.isArray(kept.ampArcanes)) blank.ampArcanes = [0, 1].map(i => String(kept.ampArcanes[i] || '').slice(0, 60)); if (kept && Array.isArray(kept.opArcanes)) blank.opArcanes = [0, 1].map(i => String(kept.opArcanes[i] || '').slice(0, 60)); } catch (e) { /* a fresh bench */ }
  return blank;
}
const operatorForge = weakNodeFields(operatorForgeRead({ wrap: null, wikiAsked: false }), 'wrap');   // (2026-12-18, page memory) the bench's box, held weakly (dom.js)
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { benchesAsked = null; operatorForgeRead(operatorForge); });
// (s53, audit N10) Both this tab and the Railjack tab are kept by the helper (/api/benches: benches.json in the
// config folder), so they survive the browser's site data being cleared and follow Pantheon into its own window.
// The browser's copy stays as the quick first paint; the helper's copy wins when it has one, and a browser copy
// from before this is handed to the helper once.
let benchesAsked = null;
// null: not read (the helper did not answer, or the account was changed meanwhile). That is not "none kept": the asker
// saves nothing then, and asks again at its next look (2026-12-27; an older browser copy used to be saved over the kept one).
function benchesLoad() {
  if (!benchesAsked) {
    const mine = benchesAsked = api('/api/benches').then(r => (benchesAsked === mine ? (r && r.benches) || {} : null)).catch(() => { if (benchesAsked === mine) benchesAsked = null; return null; });
  }
  return benchesAsked;
}
function benchKeep(bench, value) { try { postJson('/api/benches/save', { bench, value }).catch(() => {}); } catch (e) { /* no helper: the browser's copy is all there is */ } }
function operatorForgeValue() { const s = operatorForge; return { prism: s.prism, scaffold: s.scaffold, whole: s.whole, brace: s.brace, ampArcanes: s.ampArcanes, opArcanes: s.opArcanes, school: s.school, artifactMods: s.artifactMods, artifactArcane: s.artifactArcane, focusOff: !!s.focusOff, arcanesOn: !!s.arcanesOn }; }
function operatorForgePicked() { const s = operatorForge; return !!(s.prism || s.scaffold || s.whole || s.ampArcanes.some(Boolean) || s.opArcanes.some(Boolean) || s.artifactMods.some(Boolean) || s.artifactArcane); }
function operatorForgeKeep() { operatorForge.touched = true; operatorForge.fromAccount = false; try { localStorage.setItem(PantheonAccountStorage.name(OPERATOR_KEY), JSON.stringify(operatorForgeValue())); } catch (e) { /* this visit only */ } benchKeep('operator', operatorForgeValue()); }
function operatorForgeFromHelper() {
  if (operatorForge.helperAsked) return;
  operatorForge.helperAsked = true;
  benchesLoad().then(b => {
    if (!b) { operatorForge.helperAsked = false; return; }
    const k = b.operator, s = operatorForge;
    if (!k) { if (operatorForgePicked() && !s.fromAccount) benchKeep('operator', operatorForgeValue()); return; }
    if (s.touched) return;   // changed while the answer was on its way: what the player just set stays
    for (const f of ['prism', 'scaffold', 'whole', 'brace', 'school', 'artifactArcane']) s[f] = typeof k[f] === 'string' ? k[f].slice(0, 60) : '';
    for (const f of ['ampArcanes', 'opArcanes']) s[f] = [0, 1].map(i => String((Array.isArray(k[f]) && k[f][i]) || '').slice(0, 60));
    s.artifactMods = [0, 1, 2, 3, 4].map(i => String((Array.isArray(k.artifactMods) && k.artifactMods[i]) || '').slice(0, 60)); s.focusOff = k.focusOff === true; s.arcanesOn = k.arcanesOn === true;
    if (s.fromAccount) { s.fromAccount = false; s.from = ''; }
    try { localStorage.setItem(PantheonAccountStorage.name(OPERATOR_KEY), JSON.stringify(operatorForgeValue())); } catch (e) { /* this visit only */ }
    operatorForgeRedraw();
  });
}
function operatorForgeRedraw() { if (operatorForge.wrap && operatorForge.wrap.isConnected) operatorForge.wrap.replaceWith(renderOperatorForge()); }
function operatorForgeClear() { Object.assign(operatorForge, { prism: '', scaffold: '', whole: '', brace: '', ampArcanes: ['', ''], opArcanes: ['', ''], school: '', artifactMods: ['', '', '', '', ''], artifactArcane: '', focusOff: false, arcanesOn: false, from: '', fromAccount: false }); operatorForgeKeep(); operatorForgeRedraw(); }

function renderOperatorForge() {
  const S = operatorForge, A = typeof PantheonAmp !== 'undefined' ? PantheonAmp : null, parts = [];
  operatorForgeFromHelper();
  const wrap = kids => { S.wrap = el('section', { class: 'section comp-forge' }, el('h2', {}, 'Operator and Amp'), ...kids.filter(Boolean)); return S.wrap; };
  if (typeof wiki === 'undefined' || !wiki) { if (!S.wikiAsked && typeof loadWiki === 'function') { S.wikiAsked = true; loadWiki().then(operatorForgeRedraw); } return wrap([el('p', { class: 'dim' }, 'Reading the tables…')]); }
  const amps = wiki.abilities && wiki.abilities.amps, arcTable = wiki.abilities && wiki.abilities.operatorArcanes;
  if (!A || !amps || !Object.keys(amps).length) return wrap([el('p', { class: 'dim' }, 'The Amp table is not loaded.')]);
  const names = A.parts(amps), num = n => Math.round(n).toLocaleString(PantheonFormat.locale());
  // (2026-12-19, review) Nothing kept or picked here: the Amp and config the Operator's loadout carries, with that
  // config's arcanes and the Operator's own (PantheonAmp.fromLoadout), as the Railjack tab starts from the account's
  // Plexus. Not kept until changed; the helper's kept copy wins when it comes.
  const loadGear = (typeof account !== 'undefined' && account && account.summary && account.summary.operator) || null;
  if (loadGear && !S.touched && !S.fromAccount && !operatorForgePicked()) {
    const L = A.fromLoadout(amps, wiki.abilities && wiki.abilities.operatorArcanes, ((account && account.arsenal) || []).filter(a => a.source === 'OperatorAmps'), loadGear);
    if (L && (L.prism || L.scaffold || L.whole || L.ampArcanes.some(Boolean) || L.opArcanes.some(Boolean))) {
      const letter = (typeof CONFIG_LETTERS !== 'undefined' && CONFIG_LETTERS[L.config]) || String(L.config + 1);
      Object.assign(S, { prism: L.prism, scaffold: L.scaffold, whole: L.whole, brace: L.brace, ampArcanes: L.ampArcanes, opArcanes: L.opArcanes, fromAccount: true,
        from: L.amp ? 'The Amp your ' + (loadGear.drifter ? 'Drifter' : 'Operator') + ' carries (config ' + letter + '), with its arcanes, from your account.' : 'Your ' + (loadGear.drifter ? 'Drifter' : 'Operator') + '\'s arcanes, from your account.' });
    }
  }
  const set = change => { Object.assign(S, change); operatorForgeKeep(); operatorForgeRedraw(); };
  const sel = (label, list, value, onPick, none) => { const b = el('select', { class: 'field', 'aria-label': label }, el('option', { value: '' }, none), ...list.map(n => el('option', { value: n }, n))); b.value = list.includes(value) ? value : ''; b.addEventListener('change', () => onPick(b.value)); return b; };
  parts.push(el('div', { class: 'row-actions' },
    sel('Prism', names.prisms, S.prism, v => set({ prism: v, whole: '', from: '' }), '— prism (main fire) —'),
    sel('Scaffold', names.scaffolds, S.scaffold, v => set({ scaffold: v, whole: '', from: '' }), '— scaffold (alt fire) —'),
    (() => { const list = A.braces(), b = el('select', { class: 'field', 'aria-label': 'Brace' }, el('option', { value: '' }, '— brace —'), ...list.map(x => el('option', { value: x.name }, x.name + ' (' + x.words + ')')));
      b.value = list.some(x => x.name === S.brace) ? S.brace : ''; b.addEventListener('change', () => set({ brace: b.value, whole: '', from: '' })); return b; })(),
    names.whole.length ? sel('A whole Amp', names.whole, S.whole, v => set({ whole: v, prism: v ? '' : S.prism, scaffold: v ? '' : S.scaffold, from: '' }), '— or a whole Amp —') : null,
    typeof clearSelection === 'function' ? clearSelection('heph-operator') : null));
  // Your own Amps (the account's list), each by its parts.
  const mine = ((account && account.arsenal) || []).filter(a => a.source === 'OperatorAmps');
  if (mine.length) parts.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Your Amps:'), ...mine.slice(0, 12).map(a => {
    const got = A.fromOwned(amps, a.parts || [], a.name), label = (a.customName ? '"' + a.customName + '" ' : '') + (got.whole || [got.prism, got.scaffold].filter(Boolean).map(x => x.replace(/ (Prism|Scaffold)$/, '')).join(' + ') || a.name);
    // (s54) The arcanes the Amp carries in the game (its first config with any), by the arcane table's ids.
    const arcBuild = (a.builds || []).find(x => (x.arcanes || []).length) || null, arcNameOf = t => { const hit = A.arcanes(arcTable, 'Amp').find(x => x.id === t); return hit ? hit.name : ''; };
    const ampArc = arcBuild ? [0, 1].map(i => (arcBuild.arcanes[i] ? arcNameOf(arcBuild.arcanes[i].type) : '')) : null;
    return el('button', { class: 'btn btn-quiet', type: 'button', 'data-own-amp': a.id || a.type, onclick: () => set({ prism: got.prism, scaffold: got.scaffold, whole: got.whole, brace: got.brace, ...(ampArc ? { ampArcanes: ampArc } : {}), from: 'Your Amp' + (a.customName ? ' "' + a.customName + '"' : '') + (got.brace ? ', with the ' + got.brace + '.' : '.') }) }, label);
  })));
  if (S.from) parts.push(el('p', { class: 'dim' }, S.from));
  // (s54) The Tektolyst Artifact (its five mods and its arcane) and the Focus ways that are on.
  const up = (typeof gameFiles !== 'undefined' && gameFiles && gameFiles.ExportUpgrades) || {}, antiques = A.artifactMods(up.ExportUpgrades || []);
  const fAcc = (account && account.summary && account.summary.focus) || null, school = A.SCHOOLS.includes(S.school) ? S.school : (fAcc && A.SCHOOLS.includes(fAcc.active) ? fAcc.active : '');
  const gearAcc = (account && account.summary && account.summary.operator) || null;
  const fitted = S.artifactMods.map(n => antiques.find(x => x.name === n)).filter(Boolean).map(x => ({ mod: x.record, rank: A.artifactRank(gearAcc, x) }));
  // (Wave G [55]) An account with an empty Focus list has nothing unlocked: nothing is counted (it no longer reads as
  // "no account"). With "count my plans" on (focus-tree.js), the school's plan is counted as if done.
  const knownWays = fAcc && Array.isArray(fAcc.ways) ? fAcc.ways : null, planOn = typeof focusPlanCounting === 'function' && focusPlanCounting(school);
  const hasWays = !!knownWays || planOn, counted = typeof focusWaysCounted === 'function' ? focusWaysCounted(up.ExportFocusUpgrades || [], knownWays, school) : (knownWays || []);
  const ways = hasWays && !S.focusOff && school ? A.focusWays(up.ExportFocusUpgrades || [], counted, school) : [];
  const O = A.operatorSum(fitted, ways);
  // (s58) The four arcanes in numbers: their words at the top rank, DE's (levelStats) when the game data has the arcane,
  // else the wiki's. A conversion on every hit always counts; the rest wait on a trigger and count when switched on.
  const idxA = typeof buildForgeIndex === 'function' ? buildForgeIndex() : null, arcAll = A.arcanes(arcTable, 'Amp').concat(A.arcanes(arcTable, 'Operator'));
  const arcLines = x => { const r = x && idxA && idxA.arcaneById ? idxA.arcaneById.get(x.id) : null, ls = r && Array.isArray(r.levelStats) ? r.levelStats : null;
    return ls && ls.length ? ((ls[ls.length - 1] || {}).stats || []) : (x ? x.description : ''); };
  const arcPicks = S.ampArcanes.concat(S.opArcanes).filter(Boolean).map(n => arcAll.find(x => x.name === n)).filter(Boolean).map(x => ({ name: x.name, lines: arcLines(x) }));
  const R = A.arcaneSum(arcPicks, !!S.arcanesOn), arcCounts = Object.keys(R.sum).length > 0;
  const anySum = fitted.length > 0 || ways.length > 0 || arcCounts, total = anySum ? A.addSums(O.sum, R.sum) : null;
  const b = A.build(amps, Object.assign({}, S, { sum: total }));
  // (s58) The enemy chosen on the Weapon tab, scaled to its level there.
  const tgt = typeof forge !== 'undefined' && forge && forge.target ? forge.target : null, enemyRec = tgt && wiki.enemies ? wiki.enemies[tgt.name] : null;
  const enemy = enemyRec && typeof PantheonWeapon !== 'undefined' ? PantheonWeapon.scaleEnemy(enemyRec, tgt.level, tgt.steelPath) : null;
  const secs = v => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10) + ' s';
  if (!b.main && !b.alt) { parts.push(el('p', { class: 'dim' }, 'Pick a prism, a scaffold or a whole Amp to see its numbers.')); }
  else {
    const card = (a, of) => el('div', { class: 'card' }, el('h2', {}, of + ': ' + a.name), el('div', { class: 'value' }, num(a.dps) + ' a second'),
      el('div', { class: 'note' }, a.types.map(t => num(t.value) + ' ' + t.type).join(', ') + (a.multishot > 1 ? ' × ' + a.multishot + ' at once' : '') + ' · critical ' + (Math.round(a.critChance * 1000) / 10) + '% at ' + (Math.round(a.critMultiplier * 100) / 100) + '× · status ' + (Math.round(a.statusChance * 1000) / 10) + '% · '
        + (Math.round(a.fireRate * 100) / 100) + ' a second · about ' + num(a.average) + ' a hit with critical hits counted' + (a.area ? ' · an explosion' : '')),
      a.shotCost != null ? el('div', { class: 'note', 'data-amp-energy': String(a.shotCost) }, (a.ammoCost != null ? a.shotCost + ' energy a shot' : 'comes with the shot before it (' + a.shotCost + ' energy)')
        + (a.secondsFiring != null ? ' · fires for ' + secs(a.secondsFiring) + ' from full' : '') + (a.sustainedDps != null ? ' · about ' + num(a.sustainedDps) + ' a second counting the wait to refill' : '')) : null,
      (() => { const v = enemy ? A.versusEnemy(a, enemy, wiki.damage, PantheonWeapon, tgt.strip) : null;
        return v ? el('div', { class: 'note', 'data-amp-enemy': '1' }, 'On a level ' + enemy.level + ' ' + tgt.name + (tgt.steelPath ? ' (Steel Path)' : '') + ': ' + num(v.healthDps) + ' a second to health' + (enemy.shield ? ', ' + num(v.shieldDps) + ' to shields' : '') + ', down in about ' + secs(v.ttk) + ' while it fires') : null; })());
    const cards = [].concat(b.main ? b.main.attacks.map(a => card(a, b.whole ? b.main.name : 'Main fire')) : [], b.alt ? b.alt.attacks.map(a => card(a, 'Alt fire')) : []);
    parts.push(el('div', { class: 'comp-cards', 'data-amp-cards': String(cards.length) }, ...cards));
    const e = b.main || b.alt;
    if (e && e.energy != null) parts.push(el('p', { class: 'dim' }, 'Amp energy ' + num(e.energy) + (e.rechargeRate != null ? ', coming back at ' + num(e.rechargeRate) + ' a second' : '') + (e.rechargeDelay != null ? ' after ' + e.rechargeDelay + ' s without firing' : '') + '.' + (b.brace ? ' The ' + b.brace + ' is counted in these.' : '') + (anySum ? ' So are the artifact\'s mods, the Focus ways and the arcanes listed below as in the numbers.' : '')));
    parts.push(el('p', { class: 'dim' }, enemy ? 'Against the enemy chosen on the Weapon tab (' + tgt.name + ', level ' + enemy.level + '): its weaknesses and armour as for a gun; no status damage, no headshots.' : 'Choose an enemy on the Weapon tab\'s "Target and conditions" to see each attack against it.'));
  }
  const focusAt = parts.length;
  // ---- (s54) The Tektolyst Artifact ----
  if (antiques.length) {
    const schoolSel = sel('Focus school', A.SCHOOLS, school, v => set({ school: v }), '— school —');
    const st = A.operatorStats(total), pctOf = v => (Math.round(v * 1000) / 10) + '%';
    const opCard = (title, value, note) => el('div', { class: 'card' }, el('h2', {}, title), el('div', { class: 'value' }, value), el('div', { class: 'note' }, note));
    const lineList = rows => el('ul', { class: 'needs-list' }, ...rows.map(r => el('li', {}, el('b', {}, r.from + ': '), r.words + (r.what ? ' — counted as ' + r.what : ''))));
    const mineRow = [];
    if (gearAcc) {
      for (const art of gearAcc.artifacts || []) for (const c of art.configs || []) {
        const got = A.artifactFromAccount(gearAcc, antiques, art.school, c.config);
        if (!got) continue;
        const inUse = (gearAcc.artifactConfig || {})[art.school] === c.config, letter = (typeof CONFIG_LETTERS !== 'undefined' && CONFIG_LETTERS[c.config]) || String(c.config + 1);
        mineRow.push(el('button', { class: 'btn btn-quiet', type: 'button', 'data-own-artifact': art.school + ':' + c.config, onclick: () => set({ school: got.school, artifactMods: got.artifactMods, artifactArcane: got.artifactArcane }) },
          art.school + ' ' + letter + (inUse ? ' (in use)' : '')));
      }
      const opNames = (gearAcc.arcanes || []).map(s => { const hit = A.arcanes(arcTable, 'Operator').find(x => x.id === s.type); return hit ? hit.name : ''; }).filter(Boolean);
      if (opNames.length) mineRow.push(el('button', { class: 'btn btn-quiet', type: 'button', 'data-own-oparcanes': String(opNames.length), onclick: () => set({ opArcanes: [0, 1].map(i => opNames[i] || '') }) }, (gearAcc.drifter ? 'Your Drifter\'s arcanes' : 'Your Operator\'s arcanes')));
    }
    parts.push(el('h3', {}, 'Tektolyst Artifact and Focus'),
      mineRow.length ? el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'From your account:'), ...mineRow) : null,
      el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'School:'), schoolSel),
      operatorArtifactScreen(S, A, antiques, gearAcc, set, school),
      S.artifactArcane && A.ARTIFACT_ARCANES[S.artifactArcane] ? el('p', { class: 'dim' }, S.artifactArcane + ' at rank 5: ' + A.ARTIFACT_ARCANES[S.artifactArcane] + ' It waits on something in a mission, so it is not in the numbers.') : null,
      el('p', { class: 'dim' }, 'The artifact\'s mods take no capacity and are counted at the rank you hold them at (their top rank when your account has none fitted). Each belongs to a school, shown in brackets; your five come from ' + O.unique + PantheonFormat.word(O.unique, ' school.', ' schools.')));
    if (hasWays) { const tick = el('input', { type: 'checkbox', id: 'op-focus-on' }); tick.checked = !S.focusOff; tick.addEventListener('change', () => set({ focusOff: !tick.checked }));
      parts.push(el('p', {}, tick, el('label', { for: 'op-focus-on' }, (planOn ? ' Count the Focus ways of your plan (as if it were done): ' : ' Count the Focus ways you have unlocked: ') + (school ? school + '\'s, and every waybound you have made universal (' + ways.length + ' on).' : 'pick a school first.') + (knownWays && !knownWays.length && !planOn ? ' Your account has none unlocked yet.' : '')))); }
    else parts.push(el('p', { class: 'dim' }, 'Your Focus ways are read from your account data; there is none here yet, so no Focus way is counted.'));
    // (s57) The school's tree of ways as the game lays it out (focus-tree.js).
    if (school && typeof focusTreeScreen === 'function') { const tree = focusTreeScreen(school, { plan: true, redraw: operatorForgeRedraw }); if (tree) parts.push(el('h3', {}, school + '\'s ways'), tree, typeof focusPlanBox === 'function' ? focusPlanBox(school, operatorForgeRedraw) : null); }
    parts.push(el('div', { class: 'comp-cards', 'data-operator-cards': '4' },
      opCard('Operator health', num(st.health), 'its own ' + A.OPERATOR_BASE.health), opCard('Operator shields', num(st.shields), 'its own ' + A.OPERATOR_BASE.shields),
      opCard('Operator armour', num(st.armor), 'its own ' + A.OPERATOR_BASE.armor), opCard('Tauron Strike', pctOf(st.initialCharge), 'charge it starts a mission with')));
    const inNumbers = O.counted.concat(R.counted), notIn = O.words.concat(R.words);
    if (inNumbers.length) parts.push(plainDetails('operator.counted', 'In the numbers (' + inNumbers.length + ')', lineList(inNumbers)));
    if (notIn.length) parts.push(plainDetails('operator.words', 'On, but not in the numbers (' + notIn.length + ')', el('p', { class: 'dim' }, 'These wait on something in a mission, or act on something that has no number here.'), lineList(notIn)));
  }
  // The arcanes: two on the Amp, two on the Operator. Their words at the top rank.
  // (s57) As the game's Drifter Equipment screen shows them: two arcane tiles for each, filled from a tray of the
  // arcanes that fit by drag and drop or a click, moved or swapped between the two, dragged back to the tray (or
  // clicked) to come off. Their words at the top rank under each.
  const arcBox = (kind, key, title) => {
    const list = A.arcanes(arcTable, kind);
    if (!list.length) return null;
    // DE's own arcane when the game data has it (its card, its rarity), else one from the table's words.
    const recOf = x => (x && idxA && idxA.arcaneById.get(x.id)) || (x ? { name: x.name, uniqueName: x.id || '', rarity: 'RARE', levelStats: [{ stats: [x.description || ''] }] } : null);
    const top = x => { const r = recOf(x); return r && Array.isArray(r.levelStats) ? Math.max(0, r.levelStats.length - 1) : 0; };
    const byName = new Map(list.map(x => [x.name, x])), slotKey = i => key + i;
    const putAt = (i, name) => set({ [key]: S[key].map((x, j) => (j === i ? name : x === name ? '' : x)) });
    const drop = (i, what) => {
      if (what.slot != null && what.slot.indexOf(key) === 0) { const f = Number(what.slot.slice(key.length)); if (f !== i) { const v = S[key].slice(); const t = v[f]; v[f] = v[i]; v[i] = t; set({ [key]: v }); } return; }
      if (what.item != null && byName.has(what.item)) putAt(i, what.item);
    };
    const tiles = [0, 1].map(i => {
      const cur = byName.get(S[key][i]) || null, rec = recOf(cur);
      let face;
      try { face = cur ? arcaneCard(rec, top(cur), { compact: true }) : el('div', { class: 'bg-hole bg-hole-arcane' }, title + ' ' + (i + 1)); } catch (e) { face = el('span', {}, cur ? cur.name : ''); }
      const tile = el('button', { class: 'op-arc-tile' + (cur ? '' : ' op-arc-empty'), type: 'button', 'data-op-arcane': slotKey(i), 'aria-label': title + ' arcane ' + (i + 1) + (cur ? ': ' + cur.name : ', empty'),
        'aria-description': cur ? null : 'Drag an arcane here, or click one in the tray', onclick: () => { if (cur) putAt(i, ''); } }, face);
      if (cur) {
        face.removeAttribute && face.removeAttribute('title');
        cardFloat.attach(tile, () => arcaneCard(recOf(cur), top(cur), {}));
        dragSource(tile, () => ({ slot: slotKey(i), name: cur.name }));
      }
      dropTarget(tile, { cls: 'bg-drop-ok', accept: what => (what.slot != null ? what.slot !== slotKey(i) && what.slot.indexOf(key) === 0 : what.item != null && byName.has(what.item)), drop: what => drop(i, what) });
      return el('div', { class: 'op-arc-slot' }, tile, cur ? el('span', { class: 'dim op-arc-words' }, (cur.maxRank != null ? 'At rank ' + cur.maxRank + ': ' : '') + cur.description) : null);
    });
    const tray = modTray({ label: title + ' arcanes', items: list.map(x => ({ id: x.name, name: x.name, item: recOf(x), rank: top(x), kind: 'arcane' })), taken: new Set(S[key].filter(Boolean)),
      removable: k => k.indexOf(key) === 0, onPick: id => { const free = S[key].findIndex(n => !n); putAt(free >= 0 ? free : 0, id); },
      onRemove: k => putAt(Number(k.slice(key.length)), '') });
    return el('div', { class: 'op-arcanes', 'data-op-arcanes': kind }, el('h3', {}, title.toUpperCase()), el('div', { class: 'op-arc-row' }, ...tiles), tray);
  };
  const arcanesAt = parts.length;
  // In the game's order (its Drifter Equipment screen, s57): the Operator's two, then the Amp's two.
  parts.push(arcBox('Operator', 'opArcanes', 'Operator'), arcBox('Amp', 'ampArcanes', 'Amp'));
  // (s58) Arcanes wait on a trigger: switched on, each counts as if it had just triggered.
  if (arcPicks.length) { const tickA = el('input', { type: 'checkbox', id: 'op-arcanes-on', 'data-op-arcanes-on': '1' }); tickA.checked = !!S.arcanesOn; tickA.addEventListener('change', () => set({ arcanesOn: tickA.checked }));
    parts.push(el('p', {}, tickA, el('label', { for: 'op-arcanes-on' }, ' Count the arcanes as if each has just triggered (' + (S.arcanesOn ? R.counted.length + ' counted' : R.waiting + ' waiting') + '). A conversion on every hit counts either way.'))); }
  const how = plainDetails('operator.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'Each card is one attack of the part, as the WARFRAME Wiki lists it: its damage, times how many it fires at once, times one plus critical chance times (critical multiplier less one), times its fire rate. That is damage a second while it fires, against nothing in particular.'),
    el('p', { class: 'dim' }, 'The brace is counted: its energy and recharge on the Amp, and its critical and status chance on the attacks that are not an explosion, as the game lists them. An Amp takes no mods.'),
    el('p', { class: 'dim' }, 'Arcanes: read from their words at the top rank (the game\'s own data when it has the arcane, else the WARFRAME Wiki). A conversion of Void damage on every hit always counts. A bonus that waits on something (a headshot, a kill, a Void Sling) counts only with "Count the arcanes" ticked, as if it had just triggered, a chance to trigger included; a percent is taken like the artifact\'s (added to them, then multiplying the Amp\'s own). That way of adding arcanes was not read in the game. Arcanes that heal, pull, stun or stack are listed in their words.'),
    el('p', { class: 'dim' }, 'Energy: each shot takes the energy the wiki lists for it (an explosion comes with its shot). "Fires for" is the Amp\'s energy over that cost and the fire rate; "counting the wait" spreads the damage over firing until empty, the wait before it recharges and filling up again. That is Pantheon\'s estimate: the game may start refilling sooner, and whether a burst Amp pays for each shot of the burst is not read in the game. Ammo efficiency is not counted.'),
    el('p', { class: 'dim' }, 'Against an enemy: each attack goes through the same maths as a gun on the Weapon tab (the wiki\'s weaknesses, armour, shields first), at its damage a second while firing. Not counted: status damage, headshots, falloff, an explosion hitting more than one enemy. Not counted at all: Focus ways that wait on a mission (Void Strike and the rest) and the Operator\'s own abilities.'),
    el('p', { class: 'dim' }, 'The Tektolyst Artifact: Amp damage is the Amp\'s own times one plus the percents added together; critical chance and critical damage are each multiplied, after the brace. That much was read on the artifact\'s upgrade screen in the game. Status chance, multishot, fire rate, energy and recharge are taken the same way and were not read there, nor was where a flat amount of health, shields or armour goes.'),
    el('p', { class: 'dim' }, 'Focus: a way is on when you have unlocked it and either its school is the one chosen here or it is a waybound you have made universal. Its words are the game data\'s at your rank. The game\'s own screens leave Focus out of these numbers, so this part is not checked against the game. The game\'s artifact screen also shows a quarter more Amp damage than the Amp\'s own with nothing fitted; where that comes from is not known, and it is not counted here.'),
    el('p', { class: 'dim' }, 'The Operator\'s own health, shields and armour are the ones the game shows with nothing fitted (350, 350 and 75). Your picks are kept with your saved builds.'));
  // (2026-12-25, asked: "each section should be a separate page") All three count in each other's numbers, so they are
  // worked out together and shown one at a time.
  const openPage = S.openPage || undefined;
  S.openPage = '';
  const amp = parts.slice(1, focusAt), focus = parts.slice(focusAt, arcanesAt), arcanes = parts.slice(arcanesAt);
  return wrap([parts[0], subTabs('hephaestus.operator', [{ id: 'amp', label: 'Amp', draw: () => amp },
    ...(focus.length ? [{ id: 'focus', label: 'Tektolyst Artifact and Focus', draw: () => focus }] : []), { id: 'arcanes', label: 'Arcanes', draw: () => arcanes }], { open: openPage }), how]);
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'heph-operator', page: 'hephaestus', label: 'Hephaestus: the Amp and arcanes on the Operator tab',
  picked: () => operatorForgePicked(),
  clear: operatorForgeClear,
  pick: async () => { if (typeof loadWiki === 'function') await loadWiki(); const n = PantheonAmp.parts((wiki.abilities || {}).amps || {}); operatorForge.prism = n.prisms[0] || ''; operatorForge.scaffold = n.scaffolds[0] || ''; operatorForge.touched = true; forgeOpenTab = 'operator'; const main = document.getElementById('main'); main.dataset.view = ''; show('hephaestus'); }
});

// (s57, the owner: "add mod/arcane screen for tektolyst artifacts") The Tektolyst Artifact as a mod screen like the
// other benches': five mod slots and the arcane slot as cards (buildGrid), filled from two trays by drag and drop or a
// click, moved or swapped between slots, and dragged back onto a tray to come off. S: the Operator tab's state (names
// in S.artifactMods and S.artifactArcane); antiques: PantheonAmp.artifactMods(); set: change the state and redraw.
function operatorArtifactScreen(S, A, antiques, gearAcc, set, school) {
  const byName = new Map(antiques.map(x => [x.name, x]));
  // The artifact arcanes are not in DE's arcane list: a card from the wiki's words at rank 5 and DE's picture id.
  const ids = {};
  for (const [tail, name] of Object.entries(A.ARTIFACT_ARCANE_ID || {})) ids[name] = tail;
  const arcaneOf = name => (A.ARTIFACT_ARCANES[name] ? { name, uniqueName: '/Lotus/Upgrades/CosmeticEnhancers/Antiques/' + (ids[name] || ''), rarity: 'LEGENDARY',
    levelStats: [0, 1, 2, 3, 4, 5].map(i => ({ stats: [i === 5 ? A.ARTIFACT_ARCANES[name] : '(its words below rank 5 are not in the tables)'] })) } : null);
  const mods = [0, 1, 2, 3, 4].map(i => { const x = byName.get(S.artifactMods[i]); return x ? { mod: x.record, rank: A.artifactRank(gearAcc, x), name: x.name + ' (' + x.school + ')' } : null; });
  const arc = arcaneOf(S.artifactArcane);
  const modKey = k => /^mod[0-4]$/.test(k), idxOf = k => Number(k.slice(3));
  // What a drop means: a mod name from the tray onto a mod slot, a slot's card onto another slot (move or swap), an
  // arcane onto the arcane slot.
  const drop = (to, what) => {
    if (to === 'arcane0') { if (what.item != null && A.ARTIFACT_ARCANES[what.item]) set({ artifactArcane: what.item }); return; }
    if (!modKey(to)) return;
    const list = S.artifactMods.slice(), t = idxOf(to);
    if (what.slot != null && modKey(what.slot)) { const f = idxOf(what.slot); const v = list[f]; list[f] = list[t]; list[t] = v; }
    else if (what.item != null && byName.has(what.item)) { const had = list.indexOf(what.item); if (had >= 0) list[had] = list[t]; list[t] = what.item; }
    else return;
    set({ artifactMods: list });
  };
  const grid = buildGrid({ kind: 'plain', width: 118, mods, arcanes: [arc ? { arcane: arc, rank: 5 } : null],
    canDrag: k => modKey(k) || k === 'arcane0', canDrop: k => modKey(k) || k === 'arcane0',
    accepts: (k, what) => (k === 'arcane0' ? what.item != null && !!A.ARTIFACT_ARCANES[what.item] : what.slot != null ? modKey(what.slot) : what.item != null && byName.has(what.item)),
    onDrop: drop });
  grid.setAttribute('data-artifact-grid', String(mods.filter(Boolean).length));
  const board = operatorArtifactBoard(grid, school || S.school);
  const modTrayBox = modTray({ label: 'Artifact mods', items: antiques.map(x => ({ id: x.name, name: x.name + ' (' + x.school + ')', item: x.record, rank: A.artifactRank(gearAcc, x) })), taken: new Set(S.artifactMods.filter(Boolean)),
    query: { get: () => S.trayQuery || '', set: v => { S.trayQuery = v; } }, removable: modKey,
    onPick: id => { const free = S.artifactMods.findIndex(n => !n); if (free >= 0) drop('mod' + free, { item: id }); },
    onRemove: k => { if (modKey(k)) set({ artifactMods: S.artifactMods.map((n, j) => (j === idxOf(k) ? '' : n)) }); },
    onRemoveAll: () => set({ artifactMods: ['', '', '', '', ''] }) });
  const arcTrayBox = modTray({ label: 'Artifact arcanes', items: Object.keys(A.ARTIFACT_ARCANES).map(n => ({ id: n, name: n, item: arcaneOf(n), rank: 5, kind: 'arcane' })), taken: new Set([S.artifactArcane].filter(Boolean)),
    removable: k => k === 'arcane0', onPick: id => drop('arcane0', { item: id }), onRemove: k => { if (k === 'arcane0') set({ artifactArcane: '' }); } });
  return el('div', { class: 'artifact-screen' }, board || grid, modTrayBox, arcTrayBox);
}

// (s57, the owner: "give each Tektolyst artifact screen its own layout as it is in the arsenal") Where each school's
// artifact puts its five mod slots around the arcane, read off the game's upgrade screen 2026-12-03 (the owner's
// artifacts; which slot is which from the order the account lists their mods). x, y: the card's centre in percent of
// the board, which keeps the game screen's proportions (560 x 340). Unairu's (Cogron) was checked in the game the same
// day with five different mods fitted and a relay visited: the account lists them clockwise from the top (top,
// upper right, lower right, lower left, upper left), as placed here.
const ARTIFACT_BOARDS = {
  Vazarin: { name: 'Nidri', slots: [[64.5, 16.8], [84.8, 45.6], [80.4, 73.5], [48.8, 86.2], [16.4, 87.1]], arcane: [49.8, 52.9] },
  Naramon: { name: 'Vexoric', slots: [[32.3, 12.6], [70, 25.3], [84.3, 69.4], [48.8, 83.8], [17, 48.5]], arcane: [49.8, 52.4] },
  Madurai: { name: 'Thara', slots: [[49.8, 15.3], [81.4, 56.8], [71.6, 82.1], [26.8, 73.8], [17, 40.6]], arcane: [49.8, 52.4] },
  Zenurik: { name: 'Lorak', slots: [[49.8, 15.3], [81.4, 53.2], [65.7, 81.2], [33.9, 81.2], [18, 53.2]], arcane: [49.8, 52.4] },
  Unairu: { name: 'Cogron', slots: [[49.8, 15.3], [76.1, 48.5], [82.7, 82.1], [17.5, 71.2], [24.1, 44.1]], arcane: [49.8, 52.4] }
};
// The grid's six slots (mod0 to mod4, arcane0) moved onto a board laid out as the school's artifact is in the game:
// the arcane in a diamond at the middle, a line from it to each mod slot. null when no school is chosen (the plain
// grid stays). The slots keep their own drag, drop and pop-up card.
function operatorArtifactBoard(grid, school) {
  const L = ARTIFACT_BOARDS[school];
  if (!L || !grid) return null;
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'art-lines'); svg.setAttribute('viewBox', '0 0 560 340'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  const px = p => [p[0] * 5.6, p[1] * 3.4];
  const [cx, cy] = px(L.arcane);
  const add = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); svg.append(n); };
  for (const p of L.slots) { const [x, y] = px(p); add('line', { x1: cx, y1: cy, x2: x, y2: y }); }
  add('path', { class: 'art-diamond', d: 'M' + cx + ' ' + (cy - 78) + ' L' + (cx + 70) + ' ' + cy + ' L' + cx + ' ' + (cy + 78) + ' L' + (cx - 70) + ' ' + cy + ' Z' });
  const board = el('div', { class: 'art-board art-' + school.toLowerCase(), role: 'group', 'aria-label': L.name + ', the ' + school + ' Tektolyst Artifact: five mod slots around its arcane, laid out as in the game', 'data-artifact-grid': grid.getAttribute('data-artifact-grid'), 'data-artifact-board': school },
    svg, el('span', { class: 'art-name' }, L.name, el('small', {}, school)));
  const place = (node, p) => { if (!node) return; node.style.left = p[0] + '%'; node.style.top = p[1] + '%'; node.classList.add('art-slot'); board.append(node); };
  L.slots.forEach((p, i) => place(grid.querySelector('[data-slot="mod' + i + '"]'), p));
  place(grid.querySelector('[data-slot="arcane0"]'), L.arcane);
  return el('div', { class: 'art-board-wrap' }, board);
}
