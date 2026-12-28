// Thoth: every build you have, weighed at once (session s48; roadmap F3 "Thoth's scales", the build audit that until
// now showed only inside Hephaestus, one build at a time). It lists the builds saved in Hephaestus and the configs on
// your own weapons (Omoikane's list: omoikaneBuildList), runs each through the same audit Hephaestus shows
// (PantheonThoth.audit by way of ledgerTools: what each slot adds against a level 200 Steel Path enemy you pick, damage
// types the target resists or is weak to, the same mod twice, empty slots), and puts the builds with something to fix
// first. Nothing is stored; the audits are worked out in small steps so the page stays usable, and kept until the
// builds, the account or the game data change. A second tab looks over the configs on your own Warframes (what a
// fitted thing needs and the config lacks, empty slots, low ranks): thothFrames. Uses main.js (el, account, wiki, loadWiki, gameDataWaiting,
// plainDetails, swapMain), hephaestus.js (buildForgeIndex, forgeBuilds, loadForgeBuilds, forgeFromSaved,
// forgeFromEquipped, redrawForge), ledger-ui.js (ledgerTools, ledgerEngineBuild) and omoikane.js (omoikaneBuildList,
// omoikaneEquippedSaved). The Colosseum tab is thoth-colosseum.js's.
'use strict';

const thothState = { key: '', rows: null, running: null, target: 'Heavy Gunner', filter: '', show: 'all', sort: 'fix', asked: false, wikiAsked: false, open: {}, limit: 0 };
// (2026-12-18, page speed pass) Cards drawn at first, and added with each "Show more". 150 cards were about 9,600
// nodes and a picture each, all drawn at once; the first ones are the ones the sort puts on top.
const THOTH_PAGE = 40;
// The cards a list draws now (S.limit, at least THOTH_PAGE), and the line under them with its "Show more" button.
function thothLimit(S) { return Math.max(THOTH_PAGE, S.limit || 0); }
function thothMore(S, total, lim, draw) {
  if (total <= lim) return '';
  return el('p', { class: 'dim' }, 'The first ' + lim + ' of ' + total + ' are shown. ',
    el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { S.limit = lim + THOTH_PAGE; draw(); } }, 'Show ' + Math.min(THOTH_PAGE, total - lim) + ' more'));
}

function thothRedraw() { if (typeof current !== 'undefined' && current === 'thoth') { const main = document.getElementById('main'); swapMain(main, renderThoth(), 'thoth'); } }

// One build's audit: { entry, label, weapon, verdict, bad, warn, dps, findings } or { entry, label, weapon, problem }.
function thothAudit(idx, entry) {
  const row = { entry, label: entry.label, weapon: entry.weapon };
  try {
    const saved = entry.saved || omoikaneEquippedSaved(idx, entry);
    const build = ledgerEngineBuild(idx, entry.weapon, saved);
    const a = ledgerTools(entry.weapon).audit(build, thothState.target);
    row.verdict = a.verdict; row.findings = a.findings; row.dps = a.dps;
    row.bad = a.findings.filter(f => f.level === 'bad').length; row.warn = a.findings.filter(f => f.level === 'warn').length;
    row.mods = (build.mods || []).filter(s => s && s.mod).length;
    row.grades = thothGradeOf(build);
  } catch (e) { row.problem = String((e && e.message) || e); row.bad = 0; row.warn = 0; row.findings = []; }
  return row;
}

// (s57, the owner's four measures) A build's grades: its ramped damage against one enemy and a group, its reach, and
// its split between direct hits and status damage. Worked out by the weapon planner's own measure (plannerEvaluator,
// with the status fight on), against the enemy picked here at level 200 on the Steel Path, in the crowd set in
// Omoikane's weapon planner. Returns PantheonThoth.weaponGrades plus { lines (how the reach was worked out), crowd },
// or null when the planner is not loaded.
function thothGradeOf(build) {
  if (typeof plannerEvaluator !== 'function' || typeof planner === 'undefined' || typeof PantheonPlanner === 'undefined' || !PantheonThoth.weaponGrades) return null;
  const rec = wiki && wiki.enemies && wiki.enemies[thothState.target];
  if (!rec) return null;
  const keep = { target: planner.target, level: planner.level, steelPath: planner.steelPath };
  let ev = null;
  try {
    Object.assign(planner, { target: thothState.target, level: THOTH_LEVEL, steelPath: true });
    ev = plannerEvaluator(build.weapon, true, true)(build);
  } finally { Object.assign(planner, keep); }
  if (!ev || !ev.reach) return null;
  const t = PantheonWeapon.scaleEnemy(rec, THOTH_LEVEL, true), hp = (Number(t.health) || 0) + (Number(t.shield) || 0);
  const g = PantheonThoth.weaponGrades({ hp, singleDps: ev.reach.singleDps, crowdDps: ev.reach.crowdDps, size: ev.reach.size, targets: ev.reach.targets,
    statusShare: ev.status ? ev.status.statusShare : 0 });
  return Object.assign(g, { hp, lines: ev.reach.lines || [], crowd: PantheonPlanner.crowdOf(planner.profile) });
}
const THOTH_LEVEL = 200;   // the enemy's level the builds are checked and graded at, on the Steel Path

// The four grades on a card: a tile each, the split as a bar.
function thothGradeTiles(g) {
  if (!g) return null;
  // (2026-12-19, polish pass 3) Seconds under a minute, then minutes, then hours, as Athena gives times to kill: it wrote
  // "2,001 s to kill" and "20,009 s to clear".
  const s1 = x => PantheonThoth.span(x);
  const n0 = x => Math.round(x).toLocaleString(PantheonFormat.locale());
  const tile = (label, grade, big, small, title) => el('div', { class: 'th-grade', title: title || '' },
    el('span', { class: 'th-letter th-l-' + (grade === '—' ? 'none' : grade) }, grade), el('div', {}, el('div', { class: 'figure-name' }, label), el('div', { class: 'th-g-big' }, big), el('div', { class: 'figure-note' }, small)));
  return el('div', { class: 'th-grades' },
    tile('One enemy', g.single.grade, s1(g.single.ttk) + ' to kill', n0(g.single.dps) + ' a second, ramped'),
    tile('A group of ' + Math.round(g.group.size), g.group.grade, s1(g.group.seconds) + ' to clear', s1(g.group.perEnemy) + ' an enemy, ' + n0(g.group.dps) + ' a second'),
    tile('Reach', g.reach.grade, (Math.round(g.reach.targets * 10) / 10).toLocaleString(PantheonFormat.locale()) + ' enemies an attack', '×' + (Math.round(g.reach.gain * 10) / 10).toLocaleString(PantheonFormat.locale()) + ' damage in the group', (g.lines || []).join('\n')),
    // (The weapon planner run without status effects has no split: it says so rather than show 0%.)
    g.splitUnknown ? el('div', { class: 'th-grade' }, el('span', { class: 'th-letter th-l-none' }, '—'), el('div', {}, el('div', { class: 'figure-name' }, 'Damage: hits and status'), el('div', { class: 'figure-note' }, 'Status effects are off in the planner\'s fight settings, so the split is not worked out.'))) :
    el('div', { class: 'th-grade' }, el('span', { class: 'th-letter th-l-split', title: 'share of the damage from status effects' }, Math.round(g.split.status * 100) + '%'),
      el('div', { class: 'th-g-split' }, el('div', { class: 'figure-name' }, 'Damage: ' + g.split.word.toLowerCase()),
        el('div', { class: 'th-split th-split-small', role: 'img', 'aria-label': Math.round(g.split.direct * 100) + '% direct hits, ' + Math.round(g.split.status * 100) + '% status damage' },
          g.split.direct > 0 ? el('i', { class: 'th-direct', style: 'width:' + (g.split.direct * 100).toFixed(1) + '%' }) : null, g.split.status > 0 ? el('i', { class: 'th-status', style: 'width:' + (g.split.status * 100).toFixed(1) + '%' }) : null),
        el('div', { class: 'figure-note' }, Math.round(g.split.direct * 100) + '% hits · ' + Math.round(g.split.status * 100) + '% status'))));
}

// Works the list out in slices of WORK_SLICE_MS (dom.js), so the page still draws and answers between them.
function thothRun(idx, list, key) {
  thothState.key = key; thothState.rows = []; thothState.running = { done: 0, total: list.length };
  const todo = list.slice();
  const step = () => {
    if (thothState.key !== key) return;   // the builds changed meanwhile: a newer run has taken over
    const t0 = Date.now();
    while (todo.length && Date.now() - t0 < WORK_SLICE_MS) { thothState.rows.push(thothAudit(idx, todo.shift())); thothState.running.done++; }
    if (todo.length) {
      const bar = document.getElementById('thoth-progress');
      if (bar) bar.textContent = 'Checking your builds: ' + thothState.running.done + ' of ' + thothState.running.total + '…';
      setTimeout(step, 0);
      return;
    }
    thothState.running = null;
    thothRedraw();
  };
  setTimeout(step, 0);
}

function thothOpen(idx, row) {
  const e = row.entry;
  try {
    if (e.saved) forgeFromSaved(e.saved);
    else { forgeFromEquipped(idx, e.weapon, e.owned, e.cfg); forge.weaponId = e.weapon.uniqueName; }
    PantheonBlocks.rememberTab('hephaestus', 'build');
    const main = document.getElementById('main');
    if (main) main.dataset.view = '';   // Hephaestus is built once per visit: have it built again for this build
    show('hephaestus');
  } catch (err) { /* the build could not be opened: the page stays */ }
}

// ---- Warframes: every config on your own Warframes, looked over (PantheonThoth.frameAudit) ----
const thothFrameState = { key: '', rows: null, running: null, filter: '', show: 'all', open: {} };

// (s52) A config's strength number: the Warframe planner's own measures of it (PantheonFramePlanner.measure, with the
// planner's settings as they stand): how much damage it can take in a minute under fire, that against the same
// Warframe with nothing fitted, how much of what its abilities use the energy it makes covers, and its four ability stats.
// null when the planner's tables are not loaded or the config cannot be worked out.
const thothBareSurvival = new Map();
function thothFrameStrength(idx, f, own, cfg, saved) {
  if (!f || typeof PantheonFramePlanner === 'undefined' || typeof framePlannerCtx !== 'function' || !wiki || !wiki.abilities) return null;
  try {
    const P = PantheonFramePlanner, ctx = framePlannerCtx(f), eb = P.emptyBuild();
    const slot = (s, byId) => { const m = s && byId.get(s.type || s.id); return m ? { mod: m, rank: Number(s.rank) || 0 } : null; };
    eb.mods = Array.from({ length: 8 }, (_, i) => slot((cfg.mods || [])[i], idx.modById));
    eb.aura = slot(cfg.aura, idx.auraById); eb.exilus = slot(cfg.exilus, idx.modById);
    eb.arcanes = [0, 1].map(i => slot((cfg.arcanes || [])[i], idx.arcaneById));
    const shards = saved ? saved.shards : own.shards;
    eb.shards = (Array.isArray(shards) ? shards : []).filter(s => s && s.colour).map(s => ({ colour: s.colour, stat: s.stat, tauforged: !!s.tauforged }));
    eb.helminth = cfg.helminth && cfg.helminth.ability ? { ability: cfg.helminth.ability, slot: Number(cfg.helminth.slot) || 1 } : null;
    const m = P.measure(ctx, eb), ab = m.detail.abilityStats.stats, survival = m.measures.survival ? Number(m.measures.survival.value) || 0 : 0;
    const bareKey = catalogueBuild + '|' + f.id;
    if (!thothBareSurvival.has(bareKey)) { const b0 = P.measure(ctx, P.emptyBuild()); thothBareSurvival.set(bareKey, b0.measures.survival ? Number(b0.measures.survival.value) || 0 : 0); }
    const bare = thothBareSurvival.get(bareKey);
    return { survival, times: bare > 0 ? survival / bare : null, uptime: m.measures.uptime ? Math.min(1, Number(m.measures.uptime.ratio) || 0) : null, strength: ab.strength, duration: ab.duration, range: ab.range, efficiency: ab.efficiency };
  } catch (e) { return null; }
}
// (Redesign, s57) The page's summary as one bar of to fix / worth a look / nothing found, with three tiles that are
// also the filter: clicking one shows only those builds.
function thothSummary(toFix, toLook, fine, state, noun) {
  const total = toFix + toLook + fine;
  const tile = (id, n, label, cls) => el('button', { class: 'figure th-tile ' + cls, type: 'button', 'aria-pressed': String(state.show === id), onclick: () => { state.show = state.show === id ? 'all' : id; thothRedraw(); } },
    el('div', { class: 'figure-name' }, label), el('div', { class: 'figure-value' }, String(n)), el('div', { class: 'figure-note' }, total ? Math.round(n / total * 100) + '% of ' + total + ' ' + noun : ''));
  return el('div', { class: 'section' },
    el('div', { class: 'th-split', role: 'img', 'aria-label': toFix + ' to fix, ' + toLook + ' worth a look, ' + fine + ' with nothing found' },
      ...[[toFix, 'th-bad'], [toLook, 'th-warn'], [fine, 'th-fine']].map(([n, c]) => n ? el('i', { class: c, style: 'width:' + (n / Math.max(1, total) * 100).toFixed(1) + '%' }) : null)),
    el('div', { class: 'figures th-tiles' }, tile('fix', toFix, 'To fix', 'th-bad'), tile('look', toLook, 'Worth a look', 'th-warn'), tile('fine', fine, 'Nothing found', 'th-fine')));
}
// Eight pips, one a mod slot, filled for each mod fitted.
function thothPips(n) { return el('span', { class: 'th-pips', role: 'img', 'aria-label': n + ' of 8 mods fitted' }, ...Array.from({ length: 8 }, (_, i) => el('i', { class: i < n ? 'on' : '' }))); }
function thothLevel(r) { return r.bad > 0 ? 'th-bad' : r.warn > 0 ? 'th-warn' : 'th-fine'; }
// A Warframe config's measures as figures: what it can take (and against the bare Warframe), the energy uptime as a
// bar, the four ability stats as chips.
function thothStrengthFigures(s) {
  const n = x => Math.round(x).toLocaleString(PantheonFormat.locale()), p = x => Math.round(x * 100) + '%';
  return el('div', { class: 'th-strength', 'data-frame-strength': '1', title: thothStrengthText(s) },
    el('div', { class: 'hero-num' }, el('b', {}, n(s.survival)), el('span', {}, 'damage taken in a minute under fire' + (s.times != null ? ', ×' + (Math.round(s.times * 10) / 10).toLocaleString(PantheonFormat.locale()) + ' the bare Warframe' : ''))),
    s.uptime != null ? el('div', { class: 'lugh-row th-up' }, el('span', {}, 'Energy made'), el('div', { class: 'cov-meter', role: 'img', 'aria-label': 'the energy it makes covers ' + p(s.uptime) + ' of what its abilities use' }, el('i', { style: 'width:' + (s.uptime * 100).toFixed(1) + '%' })), el('b', {}, p(s.uptime) + ' of use')) : null,
    el('div', { class: 'world-chips' }, ...[['Strength', s.strength], ['Duration', s.duration], ['Range', s.range], ['Efficiency', s.efficiency]].map(([k, v]) => el('span', { class: 'world-task' }, k + ' ' + p(v)))));
}
function thothStrengthText(s) {
  const n = x => Math.round(x).toLocaleString(PantheonFormat.locale()), p = x => Math.round(x * 100) + '%';
  return 'Takes ' + n(s.survival) + ' damage in a minute under fire' + (s.times != null ? ' (\u00d7' + (Math.round(s.times * 10) / 10).toLocaleString(PantheonFormat.locale()) + ' the bare Warframe)' : '')
    + (s.uptime != null ? ' \u00b7 the energy it makes on its own covers ' + p(s.uptime) + ' of what its abilities use' : '')
    + ' \u00b7 Strength ' + p(s.strength) + ', Duration ' + p(s.duration) + ', Range ' + p(s.range) + ', Efficiency ' + p(s.efficiency);
}
// One row a config that has anything fitted: { key, label, own, cfg, verdict, findings, bad, warn, fitted, strength }.
// What there is to look over, and the function that looks one over (null: nothing fitted, not a build yet).
function thothFrameWork(idx) {
  const B = PantheonBlocks, letters = typeof CONFIG_LETTERS !== 'undefined' ? CONFIG_LETTERS : 'ABCDEFGH';
  const helminths = (() => { try { return PantheonAbilities.helminth(wiki.abilities); } catch (e) { return []; } })();
  // The Warframe builds saved in Hephaestus, in the shape of a config ({ frame, mods: [{ id, rank }], ... }).
  const frames = typeof framePlannerFrames === 'function' ? framePlannerFrames() : [];
  const savedList = (typeof frameBuilds !== 'undefined' && Array.isArray(frameBuilds) ? frameBuilds : []).map(b => {
    const f = frames.find(x => x.id === b.frame);
    return f ? { own: { type: f.id, name: f.name, id: (typeof framePlannerOwnedFrame === 'function' && framePlannerOwnedFrame(f.name) || {}).id || '' }, saved: b,
      cfg: { config: 's' + b.id, name: b.name || '', mods: b.mods || [], aura: b.aura || null, exilus: b.exilus || null, arcanes: (b.arcanes || []).filter(Boolean), helminth: b.helminth || null } } : null;
  }).filter(Boolean);
  const mine = ((account && account.arsenal) || []).filter(a => a.source === 'Suits' && Array.isArray(a.builds) && a.builds.length);
  const audit = entry => {
    const own = entry.own, cfg = entry.cfg;
    {
      const notes = [];
      const take = (s, byId, what) => {
        if (!s) return null;
        const m = byId.get(s.type || s.id);
        if (!m) { notes.push(what + ' that is not in this game data'); return null; }
        const top = B.maxRank(m);
        return { item: m, name: m.name, rank: Math.min(Number(s.rank) || 0, top), top };
      };
      const mods = Array.from({ length: 8 }, (_, i) => take((cfg.mods || [])[i], idx.modById, 'a mod'));
      const aura = take(cfg.aura, idx.auraById, 'an aura'), exilus = take(cfg.exilus, idx.modById, 'an Exilus mod');
      const arcs = (cfg.arcanes || []).map(a => take(a, idx.arcaneById, 'an arcane')).filter(Boolean);
      if (!mods.some(Boolean) && !aura && !exilus && !arcs.length) return null;
      let warnings = [];
      try {
        const defs = [aura, exilus].concat(mods, arcs).filter(Boolean).map((x, i) => ({ key: 'k' + i, item: x.item }));
        const known = cfg.helminth && cfg.helminth.ability ? helminths.find(a => a.name.toLowerCase() === String(cfg.helminth.ability).toLowerCase()) : null;
        if (cfg.helminth && cfg.helminth.ability && !known) notes.push('its Helminth ability (' + cfg.helminth.ability + ')');
        const ctx = needsFrameContext({ id: own.type, name: own.name }, known ? { ability: known.name, slot: cfg.helminth.slot || 1 } : null, defs.map(d => d.item));
        ctx.loadout = own.id ? needsLoadoutContext(idx, own.id, null) : { known: false };
        warnings = Object.values(PantheonNeeds.audit(defs, ctx));
      } catch (e) { notes.push('what its mods need'); }
      const a = PantheonThoth.frameAudit({ mods, aura, exilus, arcanes: [arcs[0] || null, arcs[1] || null], warnings, missing: cfg.missing, notes });
      return Object.assign({ key: (own.id || own.type) + '|' + cfg.config, own, cfg, saved: entry.saved || null, strength: thothFrameStrength(idx, frames.find(x => x.id === own.type), own, cfg, entry.saved || null),
        label: entry.saved ? (cfg.name || own.name) + ' (saved, ' + own.name + ')' : own.name + (own.customName ? ' "' + own.customName + '"' : '') + ' (your config ' + (letters[cfg.config] || cfg.config) + (cfg.name ? ', ' + cfg.name : '') + ')' }, a);
    }
  };
  return { entries: savedList.concat(...mine.map(own => own.builds.map(cfg => ({ own, cfg })))), audit };
}
// Looks the configs over in slices, as thothRun does for the weapons. The first slice runs at once, so a player with a
// few configs sees no counter; with a hundred the page stood still for half a second before it opened.
const THOTH_FIRST_SLICE_MS = 80;
function thothFrameRun(idx, key) {
  const S = thothFrameState, work = thothFrameWork(idx), rows = [];
  S.key = key; S.rows = null;
  let done = 0;
  const slice = most => {
    const t0 = Date.now();
    while (done < work.entries.length && Date.now() - t0 < most) { const r = work.audit(work.entries[done++]); if (r) rows.push(r); }
    S.running = done < work.entries.length ? { done, total: work.entries.length } : null;
    if (!S.running) S.rows = rows;
  };
  const step = () => {
    if (S.key !== key) return;   // the configs changed meanwhile: a newer run has taken over
    slice(WORK_SLICE_MS);
    if (!S.running) { thothRedraw(); return; }
    const bar = document.getElementById('thoth-frames-progress');
    if (bar) bar.textContent = thothFrameProgress();
    setTimeout(step, 0);
  };
  slice(THOTH_FIRST_SLICE_MS);
  if (S.running) setTimeout(step, 0);
}
const thothFrameProgress = () => 'Checking your Warframes: ' + thothFrameState.running.done + ' of ' + thothFrameState.running.total + '…';

// Opens a config on Hephaestus's Warframe tab.
function thothOpenFrame(idx, row) {
  try {
    const f = framePlannerFrames().find(x => x.id === row.own.type);
    if (!f) return false;
    if (row.saved) frameForgeOpenSaved(row.saved);
    else {
      frameForgePick(f.id);
      const notes = frameForgeFromConfig(idx, f, row.own, row.cfg);
      frameForge.message = notes.length ? 'Left out: ' + notes.join('; ') + '.' : '';
    }
    PantheonBlocks.rememberTab('hephaestus', 'frame');
    const main = document.getElementById('main');
    if (main) main.dataset.view = '';
    show('hephaestus');
    return true;
  } catch (err) { return false; }
}

function thothFrames(idx) {
  const parts = [], S = thothFrameState;
  if (typeof PantheonThoth.frameAudit !== 'function' || typeof PantheonNeeds === 'undefined' || typeof needsFrameContext !== 'function') { parts.push(el('p', { class: 'dim' }, 'The Warframe check is not loaded.')); return parts; }
  if (typeof frameBuilds !== 'undefined' && frameBuilds === null && typeof loadFrameBuilds === 'function' && !S.asked) { S.asked = true; loadFrameBuilds().then(thothRedraw); }
  const savedN = typeof frameBuilds !== 'undefined' && Array.isArray(frameBuilds) ? frameBuilds : [];
  if (!account && !savedN.length) { parts.push(el('p', { role: 'status' }, 'Load your account in Inventory, or save a Warframe build in Hephaestus: the configs on your own Warframes and your saved Warframe builds are checked here.')); return parts; }
  const key = [catalogueBuild, omoikaneAccountMark(), account ? (account.presets || []).length : 0, savedN.map(b => b.id + ':' + (b.savedAt || '')).join(',')].join('|');
  if (S.key !== key) thothFrameRun(idx, key);
  if (S.running) { parts.push(el('p', { id: 'thoth-frames-progress', role: 'status' }, thothFrameProgress())); return parts; }
  const rows = (S.rows || []).slice().sort((a, b) => (b.bad - a.bad) || (b.warn - a.warn) || a.label.localeCompare(b.label));
  if (!rows.length) { parts.push(el('p', { role: 'status' }, 'None of your Warframes has a config with mods fitted yet, and no Warframe build is saved in Hephaestus.')); return parts; }
  const toFix = rows.filter(r => r.bad > 0).length, toLook = rows.filter(r => !r.bad && r.warn > 0).length, fine = rows.length - toFix - toLook;
  parts.push(thothSummary(toFix, toLook, fine, S, PantheonFormat.word(rows.length, 'Warframe build')));
  const filter = el('input', { class: 'field', type: 'search', placeholder: 'Filter by Warframe or config name', 'aria-label': 'Filter the Warframe configs', value: S.filter });
  const pick = (id, label) => el('button', { class: 'btn ' + (S.show === id ? 'btn-main' : 'btn-quiet'), type: 'button', 'aria-pressed': String(S.show === id), onclick: () => { S.show = id; S.limit = 0; thothRedraw(); } }, label);
  const listBox = el('div', {}), MARK = { bad: '\u2717', warn: '!', info: 'i' };
  const draw = () => {
    const words = filter.value.trim().toLowerCase();
    const shown = rows.filter(r => (S.show === 'all' || (S.show === 'fix' ? r.bad > 0 : S.show === 'look' ? !r.bad && r.warn > 0 : !r.bad && !r.warn)) && (!words || r.label.toLowerCase().includes(words)));
    const lim = thothLimit(S);
    listBox.replaceChildren(...(shown.length ? shown.slice(0, lim).map(r => {
      const open = !!S.open[r.key], findings = r.findings.filter(f => open || f.level !== 'info');
      // (Redesign, s57) A card edged by its verdict, the verdict as a pill, the mods as pips, the measures as figures.
      return el('section', { class: 'section goal-card th-card ' + thothLevel(r) },
        el('div', { class: 'goal-side' }, typeof itemPicture === 'function' ? itemPicture(r.own.type, 'm', '') : ''),
        el('div', { class: 'goal-body' },
          el('h3', {}, r.label),
          el('p', { role: 'status', class: 'th-verdict' }, el('span', { class: 'th-pill ' + thothLevel(r) }, r.verdict), thothPips(r.fitted)),
          r.strength ? thothStrengthFigures(r.strength) : '',
          findings.length ? el('ul', { class: 'plain' }, ...findings.map(f => el('li', {}, el('b', {}, (MARK[f.level] || '') + ' '), f.text))) : '',
          el('div', { class: 'row-actions' },
            el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => thothOpenFrame(idx, r) }, 'Open in Hephaestus'),
            r.findings.some(f => f.level === 'info') ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-expanded': String(open), onclick: () => { S.open[r.key] = !open; draw(); } }, open ? 'Show less' : 'Show everything found') : '')));
    }) : [el('p', { class: 'dim' }, 'No config matches.')]), thothMore(S, shown.length, lim, draw));
  };
  filter.addEventListener('input', () => { S.filter = filter.value; S.limit = 0; draw(); });
  draw();
  parts.push(el('div', { class: 'row-actions' }, filter, el('span', { class: 'choice-row', role: 'group', 'aria-label': 'Which configs to show' }, pick('all', 'All'), pick('fix', 'To fix (' + toFix + ')'), pick('look', 'Worth a look (' + toLook + ')'), pick('fine', 'Nothing found (' + fine + ')'))), listBox);
  parts.push(plainDetails('thoth.frames.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'The configs: every config on your own Warframes that has anything fitted, as your account file has it, and every Warframe build saved in Hephaestus.'),
    el('p', { class: 'dim' }, '"To fix": the same mod fitted twice, or a mod the config names that is no longer in your inventory. "Worth a look": a mod or arcane that needs something this config does not have (the same warnings Hephaestus marks on the slots: an ability of a kind the Warframe lacks, shields on a Warframe with none, a weapon the loadout does not hold), empty mod slots, no aura, an empty arcane slot. "Show everything found" adds the Exilus slot, things below their top rank and anything that could not be read.'),
    el('p', { class: 'dim' }, 'The line of numbers under each verdict is the Warframe planner\'s measure of the config, with the planner\'s settings as they stand: the damage it can take in a minute under fire (its health, shields, armour and what its abilities add, counted in proportion to the energy the build makes for them), that against the same Warframe with nothing fitted, how much of what its abilities use the build makes on its own (Energy Orbs from enemies, arcanes, Helminth and mods that give energy; Zenurik, Energy Pads and squadmates are outside help and not counted), and its four ability stats. Archon shards count for a saved build and for the Warframe they sit on. How hard its abilities hit is not in the line: Hephaestus\'s Warframe tab works that out for one config, and Omoikane\'s Warframe planner looks for better ones.')));
  return parts;
}

function renderThoth() {
  const parts = [el('h1', {}, 'Thoth'), el('p', { class: 'lead' }, 'Every build you have, checked at once: what in it does nothing, what works against the enemy, and what is missing.')];
  if (typeof PantheonThoth === 'undefined' || typeof ledgerTools !== 'function' || typeof omoikaneBuildList !== 'function') { parts.push(el('p', { class: 'dim' }, 'The build check is not loaded.')); return parts; }
  if (!gameFiles || !catalogue) { parts.push(gameDataWaiting()); return parts; }
  if (!wiki) { if (!thothState.wikiAsked) { thothState.wikiAsked = true; loadWiki().then(thothRedraw); } parts.push(el('p', { class: 'dim' }, 'Reading the tables…')); return parts; }
  if (typeof forgeBuilds !== 'undefined' && forgeBuilds === null && !thothState.asked) { thothState.asked = true; loadForgeBuilds().then(thothRedraw); }
  const idx = buildForgeIndex();
  if (typeof subTabs !== 'function') return parts.concat(thothWeapons(idx));
  // (plan 62) The Colosseum tab (thoth-colosseum.js): the Trainer's lessons, only where the Trainer has been used.
  const tabs = [{ id: 'weapons', label: 'Weapons', draw: () => thothWeapons(idx) }, { id: 'frames', label: 'Warframes', draw: () => thothFrames(idx) }];
  if (typeof colosseumShown === 'function' && colosseumShown()) tabs.push({ id: 'colosseum', label: 'Colosseum', draw: () => thothColosseum() });
  parts.push(subTabs('thoth', tabs));
  return parts;
}

// The Weapons tab: every weapon build, through the damage check.
function thothWeapons(idx) {
  const parts = [];
  const list = omoikaneBuildList(idx);
  if (forgeBuilds === null && readFailed('forgeBuilds')) parts.push(el('p', { class: 'dim', role: 'status' }, 'The builds you saved in Hephaestus ' + READ_FAILED_WORDS));
  if (!list.length) {
    parts.push(el('p', { role: 'status' }, account ? 'No builds to check yet. Save one on the Build page, or fit mods on a weapon in the game: the configs on your own weapons are checked here.'
      : 'No builds to check yet. Save one on the Build page, or load your account in Inventory: the configs on your own weapons are checked here.'));
    return parts;
  }
  // The enemy the builds are checked against: the weapon planner's list.
  const targets = (typeof PLANNER_TARGETS !== 'undefined' ? PLANNER_TARGETS : []).filter(t => wiki.enemies && wiki.enemies[t.name]);
  if (!targets.some(t => t.name === thothState.target)) thothState.target = 'Heavy Gunner';
  // (The grades use the crowd and fight settings of Omoikane's weapon planner: a change there grades again.)
  const plannerKey = typeof planner !== 'undefined' && typeof PantheonPlanner !== 'undefined' ? JSON.stringify([PantheonPlanner.crowdOf(planner.profile), planner.scoring && planner.scoring.fight]) : '';
  const key = [catalogueBuild, thothState.target, omoikaneBuildsMark(list), plannerKey].join('|');
  if (thothState.key !== key) thothRun(idx, list, key);
  if (thothState.running) {
    parts.push(el('p', { id: 'thoth-progress', role: 'status' }, 'Checking your builds: ' + thothState.running.done + ' of ' + thothState.running.total + '…'));
    return parts;
  }
  // Sorted by what to fix first, or by one of the grades (the best first; a build with no grade last).
  const by = { single: r => r.grades && r.grades.single.ttk, group: r => r.grades && r.grades.group.perEnemy, reach: r => r.grades && -r.grades.reach.targets, status: r => r.grades && -r.grades.split.status };
  const sortKey = by[thothState.sort];
  const rows = (thothState.rows || []).slice().sort(sortKey ? (a, b) => { const x = sortKey(a), y = sortKey(b); return ((x == null) - (y == null)) || ((x == null || y == null) ? 0 : x - y) || a.label.localeCompare(b.label); }
    : (a, b) => (b.bad - a.bad) || (b.warn - a.warn) || a.label.localeCompare(b.label));
  const toFix = rows.filter(r => r.bad > 0).length, toLook = rows.filter(r => !r.bad && r.warn > 0).length, fine = rows.length - toFix - toLook;
  // The whole at a glance: one bar and three tiles.
  parts.push(thothSummary(toFix, toLook, fine, thothState, PantheonFormat.word(rows.length, 'build')));
  const tSel = el('select', { class: 'field', 'aria-label': 'Enemy to check against' }, ...targets.map(t => el('option', { value: t.name }, t.label)));
  tSel.value = thothState.target;
  tSel.addEventListener('change', () => { thothState.target = tSel.value; thothRedraw(); });
  if (targets.length > 1) parts.push(el('p', {}, 'Check against ', tSel));
  const crowdNow = typeof planner !== 'undefined' && typeof PantheonPlanner !== 'undefined' ? PantheonPlanner.crowdOf(planner.profile) : null;
  parts.push(el('p', { class: 'dim' }, rows.length + PantheonFormat.word(rows.length, ' build', ' builds') + ' checked and graded against a level ' + THOTH_LEVEL + ' Steel Path ' + thothState.target
    + (crowdNow ? '; the group is ' + crowdNow.size + ' of them ' + crowdNow.spacing + ' m apart' : '')
    + (typeof plannerStrip === 'function' ? '; ' + (plannerStrip() > 0 ? plannerStrip() + '% of its armour' : 'none of its armour') + ' already stripped' : '')
    + (crowdNow || typeof plannerStrip === 'function' ? ' (both set in Omoikane\'s weapon planner)' : '') + '.'));
  const sortPick = el('select', { class: 'field', 'aria-label': 'Sort the builds' }, ...[['fix', 'What to fix first'], ['single', 'Fastest on one enemy'], ['group', 'Fastest on a group'], ['reach', 'Most enemies an attack'], ['status', 'Most status damage']].map(([v, l]) => el('option', { value: v }, l)));
  sortPick.value = thothState.sort || 'fix';
  sortPick.addEventListener('change', () => { thothState.sort = sortPick.value; thothRedraw(); });
  parts.push(el('p', {}, 'Sort by ', sortPick));

  const filter = el('input', { class: 'field', type: 'search', placeholder: 'Filter by weapon or build name', 'aria-label': 'Filter the builds', value: thothState.filter });
  const pick = (id, label) => el('button', { class: 'btn ' + (thothState.show === id ? 'btn-main' : 'btn-quiet'), type: 'button', 'aria-pressed': String(thothState.show === id), onclick: () => { thothState.show = id; thothState.limit = 0; thothRedraw(); } }, label);
  const listBox = el('div', {});
  const MARK = { bad: '✗', warn: '!', good: '✓', info: 'i' };
  const draw = () => {
    const words = filter.value.trim().toLowerCase();
    const shown = rows.filter(r => (thothState.show === 'all' || (thothState.show === 'fix' ? r.bad > 0 : thothState.show === 'look' ? !r.bad && r.warn > 0 : !r.bad && !r.warn)) && (!words || r.label.toLowerCase().includes(words)));
    const lim = thothLimit(thothState);
    listBox.replaceChildren(...(shown.length ? shown.slice(0, lim).map(r => {
      const open = !!thothState.open[r.entry.key];
      const findings = (r.findings || []).filter(f => open || f.level === 'bad' || f.level === 'warn');
      // (Redesign, s57) A card edged by its verdict: the verdict as a pill, the mods as pips, the damage a second large.
      return el('section', { class: 'section goal-card th-card ' + (r.problem ? '' : thothLevel(r)) },
        el('div', { class: 'goal-side' }, typeof itemPicture === 'function' ? itemPicture(r.weapon.uniqueName, 'm', '') : null),
        el('div', { class: 'goal-body' },
          el('h3', {}, r.label),
          r.problem ? el('p', { class: 'dim' }, 'Pantheon couldn\'t work this build out (' + r.problem + ').')
            : el('div', {}, el('p', { role: 'status', class: 'th-verdict' }, el('span', { class: 'th-pill ' + thothLevel(r) }, r.verdict), r.mods != null ? thothPips(r.mods) : null),
              r.grades ? thothGradeTiles(r.grades) : r.dps > 0 ? el('div', { class: 'hero-num' }, el('b', {}, Math.round(r.dps).toLocaleString(PantheonFormat.locale())), el('span', {}, 'damage a second against this enemy')) : null),
          findings.length ? el('ul', { class: 'plain' }, ...findings.map(f => el('li', {}, el('b', {}, (MARK[f.level] || '') + ' '), f.text))) : null,
          el('div', { class: 'row-actions' },
            el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => thothOpen(idx, r) }, 'Open in Hephaestus'),
            (r.findings || []).some(f => f.level === 'good' || f.level === 'info') ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-expanded': String(open), onclick: () => { thothState.open[r.entry.key] = !open; draw(); } }, open ? 'Show less' : 'Show everything found') : null)));
    }) : [el('p', { class: 'dim' }, 'No build matches.')]), thothMore(thothState, shown.length, lim, draw));
  };
  const clearSpot = clearSelectionSpot('thoth');
  filter.addEventListener('input', () => { thothState.filter = filter.value; thothState.limit = 0; draw(); clearSpot.refresh(); });
  draw();
  parts.push(el('div', { class: 'row-actions' }, filter, clearSpot, el('span', { class: 'choice-row', role: 'group', 'aria-label': 'Which builds to show' }, pick('all', 'All'), pick('fix', 'To fix (' + toFix + ')'), pick('look', 'Worth a look (' + toLook + ')'), pick('fine', 'Nothing found (' + fine + ')'))), listBox);
  parts.push(plainDetails('thoth.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'The builds: every build saved in Hephaestus and every config on your own primary, secondary and melee weapons that has mods fitted.'),
    el('p', { class: 'dim' }, 'The check is the one Hephaestus shows under "Grade and cost": each mod, the Exilus and the arcane is taken out in turn to see what it adds to the damage against the enemy you picked, at level ' + THOTH_LEVEL + ' on the Steel Path; the build\'s damage types are held against what that enemy\'s faction resists and is weak to; a mod fitted twice and empty slots are named. "To fix" is a slot that adds nothing or lowers the damage, or a mod fitted twice; "worth a look" is a slot that adds under 3%, an empty slot, or damage the enemy resists.'),
    el('p', { class: 'dim' }, 'A mod that works on things this number leaves out (status over time, weak points, handling) shows no gain here; open the build in Hephaestus and "Show everything found" says so. Nothing found does not mean the build is the best: Omoikane\'s weapon planner looks for better ones. Other levels are not checked here; Hephaestus lets you set one.'),
    el('p', { class: 'dim' }, 'The grades are worked out the way Omoikane\'s weapon planner measures a weapon, with status effects on: the fight built up over 30 seconds (statuses stacked, their damage over time, reloads), one kill per attack and enemy at most, the Incarnon form for its share of the time when your weapon has it. One enemy: its health and shields over that damage a second. A group: the enemies in the planner\'s crowd (its size and spacing are set there), cleared at the damage a second over all of them, so one enemy\'s time to kill against what the attacks reach. Reach: how many enemies one attack hits on average, from blasts and their falloff, punch-through, pellets, chains and ricochets, beams and melee swings with follow-through, and mods that spread statuses (hover the tile for how). Damage: the share of the damage from status effects over time against direct hits.'),
    el('p', { class: 'dim' }, 'The letters are Pantheon\'s own scale, not the game\'s: one enemy and a group by the seconds an enemy takes (S ' + PantheonThoth.GRADE_STEPS.ttk[0] + ' s or less, A ' + PantheonThoth.GRADE_STEPS.ttk[1] + ', B ' + PantheonThoth.GRADE_STEPS.ttk[2] + ', C ' + PantheonThoth.GRADE_STEPS.ttk[3] + ', D ' + PantheonThoth.GRADE_STEPS.ttk[4] + ', slower F); reach by the enemies an attack hits (S ' + PantheonThoth.GRADE_STEPS.reach[0] + ' or more, A ' + PantheonThoth.GRADE_STEPS.reach[1] + ', B ' + PantheonThoth.GRADE_STEPS.reach[2] + ', C ' + PantheonThoth.GRADE_STEPS.reach[3] + ', D ' + PantheonThoth.GRADE_STEPS.reach[4] + ', fewer F).')));
  return parts;
}

// Plan 22 rule 2: Thoth's weapons tab back to its start: the Heavy Gunner, every build, no filter.
function thothClear() {
  Object.assign(thothState, { target: 'Heavy Gunner', filter: '', show: 'all', sort: 'fix', open: {} });
  thothRedraw();
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'thoth', page: 'thoth', label: 'Thoth: the enemy checked against, the filter and which builds are shown',
  picked: () => thothState.target !== 'Heavy Gunner' || !!thothState.filter || thothState.show !== 'all',
  clear: thothClear,
  pick: async () => { show('thoth'); await new Promise(r => setTimeout(r, 300)); clearSweepTab(/^Weapons/i); thothState.target = 'Corpus Tech'; thothState.show = 'fix'; thothRedraw(); }
});
