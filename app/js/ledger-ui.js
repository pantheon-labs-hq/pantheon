// Hephaestus: the learning set for build grades (Thoth's ledger). Uses main.js helpers (el, api, account, wiki,
// formatLocal), hephaestus.js (forge, forgeToSaved, forgeFromSaved, forgeFromEquipped, forgeRivenType, newBuildId,
// postJson, redrawForge, CONFIG_LETTERS) and the engines (PantheonLedger, PantheonThoth, PantheonWeapon,
// PantheonAttacks, PantheonRiven). Samples live in the helper (/api/samples, samples.json in the config folder).
'use strict';

let ledgerSamples = null; // newest list from the helper
let ledgerBusy = false;
let ledgerFailedAt = 0;   // (2026-12-19, robustness walk) when the last read failed: asked again only 15 s later
const LEDGER_RETRY_MS = 15000;

async function loadLedger() {
  try { ledgerSamples = (await api('/api/samples')).samples || []; ledgerFailedAt = 0; } catch (e) { ledgerSamples = null; ledgerFailedAt = Date.now(); }
  return ledgerSamples;
}

// A saved-shape build (forgeToSaved) -> the engine's build for weapon w.
function ledgerEngineBuild(idx, w, saved) {
  const rivenType = forgeRivenType(idx, w);
  const rivenMod = rivenType && saved.riven ? PantheonRiven.toMod(saved.riven.stats, rivenType.upgradeEntries) : null;
  // (Plan 29 step 4, s53) What this weapon can never set off by itself is left out, as on the bench.
  let unmet = [];
  try { if (typeof needsNeverMet === 'function') unmet = needsNeverMet(w, [].concat(saved.mods || [], [saved.exilus]).map(s => s && idx.modById.get(s.id)).concat([saved.arcane && idx.arcaneById.get(saved.arcane.id)])); } catch (e) { unmet = []; }
  return {
    unmet,
    weapon: typeof forgeStanceForm === 'function' ? forgeStanceForm(idx, w, saved.stance) : w,
    mods: (saved.mods || []).map(s => !s ? null : /\/Randomized\//.test(s.id) ? (rivenMod ? { mod: rivenMod, rank: 0 } : null) : (idx.modById.get(s.id) ? { mod: idx.modById.get(s.id), rank: s.rank } : null)),
    exilus: saved.exilus && idx.modById.get(saved.exilus.id) ? { mod: idx.modById.get(saved.exilus.id), rank: saved.exilus.rank } : null,
    arcane: saved.arcane && idx.arcaneById.get(saved.arcane.id) ? { mod: idx.arcaneById.get(saved.arcane.id), rank: saved.arcane.rank } : null,
    frameArcanes: (saved.frameArcanes || []).map(a => a && idx.arcaneById.get(a.id) ? { mod: idx.arcaneById.get(a.id), rank: a.rank, active: a.active !== false, residual: a.residual } : null),
    modSets: idx.modSets,
    valence: saved.valence && saved.valence.element ? saved.valence : null,
    conditions: saved.conditions || {}
  };
}

// The same measurements for every build: the weapon's first fire mode, benchmark enemies from the wiki table.
// pickMode(modes) -> a mode: another fire mode instead (Omoikane's planner: the Incarnon form).
function ledgerTools(w, pickMode) {
  const split = wiki && wiki.weaponAttacks ? PantheonAttacks.splitAttacks(w, wiki.weaponAttacks[w.uniqueName]) : null;
  const mode = split && split.modes.length ? (pickMode ? pickMode(split.modes) || split.modes[0] : split.modes[0]) : null;
  const compute = b => mode ? PantheonAttacks.computeMode(PantheonWeapon.computeWeapon, b, mode) : PantheonWeapon.computeWeapon(b);
  const evaluate = (b, bench) => {
    const r0 = compute(b);
    if (!bench) return { dps: r0.burstDps, result: r0 };
    const rec = wiki && wiki.enemies && wiki.enemies[bench.name];
    if (!rec) return null;
    // A mission condition (Athena's briefing, s50): more armour or shields on the enemy, or a resistance to a group
    // of damage types (PantheonAthena.CONDITION).
    const cond = bench.condition && typeof PantheonAthena !== 'undefined' ? bench.condition : null;
    const t = cond ? PantheonAthena.conditionTarget(PantheonWeapon.scaleEnemy(rec, bench.level, bench.steelPath), cond) : PantheonWeapon.scaleEnemy(rec, bench.level, bench.steelPath);
    const r = cond && cond.resist ? (() => { const cut = x => Object.assign({}, x, { perType: PantheonAthena.conditionPerType(x.perType, cond),
      extraHits: (x.extraHits || []).map(e => Object.assign({}, e, { damage: PantheonAthena.conditionPerType({ [e.type]: e.damage }, cond)[e.type] })) }); return r0.attacks ? Object.assign({}, r0, { attacks: r0.attacks.map(p => Object.assign({}, p, { result: cut(p.result) })) }) : cut(r0); })() : r0;
    const v = r.attacks ? PantheonAttacks.versusMode(PantheonWeapon.versusTarget, r, t, wiki.damage, Number(bench.strip) || 0) : PantheonWeapon.versusTarget(r, t, wiki.damage, Number(bench.strip) || 0);
    if (bench.status && typeof PantheonStatus !== 'undefined') {
      // With status effects (Omoikane's third measure): the expected-value fight Hephaestus shows, reloads included;
      // a target still standing after 30 s is measured by the damage dealt in that time (several magazines and reloads).
      const sim = PantheonStatus.simulate(r.attacks ? r.attacks.map(p => p.result) : [r], t, wiki.damage, PantheonWeapon.typeMultiplier, { bane: v.bane, strip: Number(bench.strip) || 0, tauStacks: (b.conditions || {}).tauStacks, seconds: 30 });
      return { dps: sim.ttk != null ? (t.health + t.shield) / Math.max(sim.ttk, 1e-9) : sim.total / Math.max(sim.seconds, 1e-9), result: r, status: sim };
    }
    return { dps: (t.health + t.shield) / Math.max(v.ttk, 1e-9), result: r };
  };
  const bare = b => Object.assign({}, b, { mods: new Array(8).fill(null), exilus: null, arcane: null, frameArcanes: [], conditions: {} });
  // against: another enemy from the wiki's table by name (Thoth's page); without it, the Heavy Gunner as always.
  const audit = (b, against) => {
    const rec = against && wiki && wiki.enemies && wiki.enemies[against], name = rec ? against : 'Heavy Gunner';
    const faction = rec ? PantheonWeapon.scaleEnemy(rec, 100, true).faction : 'Grineer';
    return auditAgainst(b, name, faction);
  };
  const auditAgainst = (b, name, faction) => PantheonThoth.audit(b, x => evaluate(x, { name, level: 200, steelPath: true }), {
    target: { name, faction }, damageTypes: wiki && wiki.damage, typeMultiplier: PantheonWeapon.typeMultiplier,
    isUtility: m => !!(m && m.isUtility),
    hasTrigger: s => PantheonWeapon.modEffects(s.mod, s.rank).conditional.some(c => c.effects.length),
    statsOf: s => { const fx = PantheonWeapon.modEffects(s.mod, s.rank); return fx.always.concat(...fx.conditional.map(c => c.effects)).map(e => e.stat); }
  });
  return { evaluate, bare, audit };
}

function ledgerSample(idx, w, saved, id, source, grade) {
  const metrics = PantheonLedger.measure(ledgerEngineBuild(idx, w, saved), ledgerTools(w));
  for (const k of Object.keys(metrics)) if (!isFinite(metrics[k])) metrics[k] = 0;
  return { id, source, grade: grade || '', weaponClass: PantheonWeapon.weaponClass(w), metrics, build: Object.assign({}, saved, { id }) };
}

// The learning-set part of the audit: rate this build, the suggested grade, the reference table, bulk collection.
function drawLedger(wrap, idx, w) {
  if (typeof PantheonLedger === 'undefined') return;
  if (ledgerSamples === null && !(ledgerFailedAt && Date.now() - ledgerFailedAt < LEDGER_RETRY_MS)) { loadLedger().then(() => { if (ledgerSamples) drawLedger(wrap, idx, w); }); }
  const samples = ledgerSamples || [];
  const saved = forgeToSaved();
  saved.name = (saved.name || w.name).slice(0, 60) || w.name;
  const sampleId = forge.sampleId || saved.id || null;
  const mine = sampleId ? samples.find(s => s.id === sampleId) : null;
  let metrics = null;
  try { metrics = ledgerSample(idx, w, Object.assign({}, saved, { id: sampleId || 'measure0000' }), sampleId || 'measure0000', 'manual', '').metrics; } catch (e) { metrics = null; }
  const msg = el('span', { class: 'dim', role: 'status' });

  // Suggested grade from rated builds that resemble this one.
  const sug = metrics ? PantheonLedger.suggest(metrics, samples.filter(s => s.id !== sampleId), PantheonWeapon.weaponClass(w)) : null;
  // Plain pages (s37): the suggestion in one line; how it was found goes under "How we worked it out".
  const sugText = !sug ? '' : sug.grade ? 'Suggested grade: ' + sug.grade + ' (' + sug.sure + ').'
    : 'Rate ' + (sug.needed - sug.rated) + ' more build' + PantheonFormat.s(sug.needed - sug.rated) + ' to get suggested grades (' + sug.rated + ' rated so far).';
  const sugHow = sug && sug.grade ? 'This build\'s suggested grade comes from the ' + sug.from + ' most similar of your ' + sug.rated + ' rated builds' + (sug.sameClass ? ' (same weapon type)' : '') + '.' : '';

  // Rate this build.
  const pick = el('select', { class: 'field field-small', 'aria-label': 'Your grade for this build' }, el('option', { value: '' }, '— not rated —'), ...PantheonLedger.GRADES.map(g => el('option', { value: g }, g)));
  pick.value = mine ? mine.grade || '' : '';
  const rate = async () => {
    if (!forge.weaponId) return;
    try {
      const id = sampleId && /^[a-z0-9]{8,32}$/.test(sampleId) ? sampleId : newBuildId();
      const s = ledgerSample(idx, w, Object.assign({}, saved, { id }), id, forge.sampleSource || (forge.buildId ? 'build' : 'manual'), pick.value);
      await postJson('/api/samples/save', { samples: [s] });
      if (mine && !pick.value) await postJson('/api/samples/grade', { id, grade: '' });
      forge.sampleId = id;
      await loadLedger(); drawLedger(wrap, idx, w);
    } catch (e) { msg.textContent = 'Not saved: ' + e.message; }
  };
  pick.addEventListener('change', rate);

  // (2026-12-25) Take this build out of the learning set, with its grade. A build saved in Hephaestus stays saved.
  const dropBtn = mine ? el('button', { class: 'btn btn-quiet', type: 'button', 'data-sample-delete': mine.id, onclick: async () => {
    if (!await gameConfirm('Remove this build from your rated builds?' + (mine.grade ? ' Your grade (' + mine.grade + ') goes with it.' : '') + ' This can\'t be undone. A build you saved stays saved.', 'REMOVE')) return;
    try {
      await postJson('/api/samples/delete', { id: mine.id });
      if (forge.sampleId === mine.id) forge.sampleId = null;
      await loadLedger(); drawLedger(wrap, idx, w);
    } catch (e) { msg.textContent = 'Not removed: ' + e.message; }
  } }, 'Remove from rated builds') : null;

  // Open the next unrated build (unrated equipped builds first).
  const nextBtn = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => {
    const un = samples.filter(s => !s.grade && s.id !== sampleId);
    if (!un.length) { msg.textContent = 'Every build in the learning set is rated.'; return; }
    const s = un[Math.floor(Math.random() * un.length)];
    forgeFromSaved(s.build);
    forge.buildId = null; forge.sampleId = s.id; forge.sampleSource = s.source;
    redrawForge();
  } }, 'Rate an unrated build');

  // Add every equipped weapon build of the account (unrated), measured the same way.
  const addBtn = el('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
    if (ledgerBusy || !account) return;
    ledgerBusy = true;
    const keep = JSON.stringify(forge);
    try {
      const items = account.arsenal.filter(a => /^(LongGuns|Pistols|Melee)$/.test(a.source) && a.builds && a.builds.length && a.id && idx.byId.get(forgeRecordId(a)));
      const batch = [];
      let done = 0, total = items.reduce((n, a) => n + a.builds.length, 0);
      for (const a of items) {
        const wpn = idx.byId.get(forgeRecordId(a));
        for (const cfg of a.builds) {
          // Each equipped config is measured on its own: nothing from the build on screen carries over.
          forge.frameArcanes = [null, null];
          forge.conditions = { galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {} };
          forgeFromEquipped(idx, wpn, a, cfg);
          forge.weaponId = wpn.uniqueName;
          const id = (a.id.toLowerCase().replace(/[^a-z0-9]/g, '') + 'c' + cfg.config).slice(0, 32);
          const sv = forgeToSaved();
          sv.name = (wpn.name + ' config ' + CONFIG_LETTERS[cfg.config]).slice(0, 60);
          try { batch.push(ledgerSample(idx, wpn, Object.assign({}, sv, { id }), id, 'equipped', '')); } catch (e) { /* a build the engine cannot read is skipped */ }
          done++;
          if (batch.length >= 50) { await postJson('/api/samples/save', { samples: batch.splice(0) }); msg.textContent = 'Measured ' + done + ' of ' + total + '…'; await new Promise(r => setTimeout(r, 0)); }
        }
      }
      if (batch.length) await postJson('/api/samples/save', { samples: batch });
      msg.textContent = 'Added or refreshed ' + done + ' equipped builds (ratings you gave are kept).';
    } catch (e) { msg.textContent = 'Stopped: ' + e.message; }
    finally { Object.assign(forge, JSON.parse(keep)); ledgerBusy = false; await loadLedger(); drawLedger(wrap, idx, w); }
  } }, 'Add my equipped weapon builds');

  // The reference: what each grade's builds look like.
  const ref = PantheonLedger.reference(samples);
  const refTable = ref.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
    el('tr', {}, el('th', {}, 'Grade'), el('th', {}, 'Builds'), el('th', {}, 'Mods make the weapon stronger by'), el('th', {}, 'Test damage a second (average)'), el('th', {}, 'Against a level 200 Heavy Gunner (Steel Path)')),
    ...ref.map(r => el('tr', {}, el('td', {}, r.grade), el('td', {}, String(r.count)), el('td', {}, '×' + fmt(r.modGain, 1)), el('td', {}, fmt(r.benchMean, 0)), el('td', {}, fmt(r.sp, 0))))))
    : el('p', { class: 'dim' }, 'No rated builds yet: rate some to build the reference.');
  const rated = samples.filter(s => s.grade).length;
  const thisLine = metrics ? 'This build: mods make the weapon ×' + fmt(metrics.modGain, 1) + ' stronger · test damage a second ' + fmt(metrics.benchMean, 0) + ' · against a level 200 Heavy Gunner (Steel Path) ' + fmt(metrics.bench_grineer_sp100, 0) + '.' : '';

  wrap.replaceChildren(el('h3', {}, 'Your grade for this build'),
    el('p', {}, el('b', {}, sugText)),
    el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Your grade'), pick, dropBtn, nextBtn, addBtn, msg),
    el('p', { class: 'dim' }, thisLine),
    forgeDetails('ledger', 'Your rated builds: ' + samples.length + ' builds, ' + rated + ' rated', refTable,
      el('p', { class: 'dim' }, (sugHow ? sugHow + ' ' : '') + 'Every build is measured the same way: its first fire mode against a Heavy Gunner, Corpus Tech, Ancient Healer and Corrupted Heavy Gunner at level 50 and at level 200 on the Steel Path, with the conditions saved in the build. "Test damage a second" is the average over those. Grades are yours: Pantheon suggests one from your rated builds most like this one (plain statistics), once ' + PantheonLedger.MIN_RATED + ' are rated. Kept in %APPDATA%\\Pantheon\\samples.json.')));
}
