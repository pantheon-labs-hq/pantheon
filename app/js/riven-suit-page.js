// Pantheon: the Riven check's second mark, how well a Riven's stats suit its weapon (2026-12-27, the owner's yes to "Should
// I add the 'suits this weapon' mark?"). The damage calculation is Hephaestus' own; what is compared with what is in
// engine/riven-suit.js. This file picks the build and the enemy, works in short pieces so the page stays quick, and draws
// the line under a card on the Riven check. Sends nothing, keeps nothing on disk.
//
// The build: the one on your own weapon of that name with the most mods (its Riven taken out); with none, plain damage
// builds made from every mod the game has. The enemy: a Steel Path Heavy Gunner, level 200, as elsewhere in Pantheon, one
// that cannot die, so the damage over 15 seconds counts status effects and reloads. Every conditional counts as on
// (PantheonWeapon.fullBuild). A melee weapon is judged by its normal attacks, a gun by its first way of firing.
'use strict';

const RIVEN_SUIT_ENEMY = { name: 'Heavy Gunner', level: 200, steelPath: true }, RIVEN_SUIT_SECONDS = 15, RIVEN_SUIT_KEEP = 4;
const rivenSuit = { made: new Map(), jobs: [], running: false, asked: false, account: null };

// Damage a second of an engine build of weapon w.
function rivenSuitDamage(w) {
  const W = PantheonWeapon, split = wiki.weaponAttacks ? PantheonAttacks.splitAttacks(w, wiki.weaponAttacks[w.uniqueName]) : null;
  const mode = split && split.modes.length ? split.modes[0] : null;
  const enemy = Object.assign({}, W.scaleEnemy(wiki.enemies[RIVEN_SUIT_ENEMY.name], RIVEN_SUIT_ENEMY.level, RIVEN_SUIT_ENEMY.steelPath), { health: 1e12, shield: 0 });
  const compute = b => (mode ? PantheonAttacks.computeMode(W.computeWeapon, b, mode) : W.computeWeapon(b));
  return build => {
    let b = W.fullBuild(build), r = compute(b);
    const parts = r.attacks ? r.attacks.map(p => p.result) : [r];
    // (a bonus for each kind of status on the enemy, Condition Overload and its like: the kinds this build really keeps
    // up, not one for every kind of damage it deals. Else losing a trace of Puncture cost a rifle a third of its damage.)
    if (parts.some(p => p.conditionOverload && p.conditionOverload.bonus > 0)) { b = Object.assign({}, b, { conditions: Object.assign({}, b.conditions, { statusTypes: PantheonRivenSuit.kindsUp(parts, PantheonStatus.RULES) }) }); r = compute(b); }
    const v = r.attacks ? PantheonAttacks.versusMode(W.versusTarget, r, enemy, wiki.damage, 0) : W.versusTarget(r, enemy, wiki.damage, 0);
    const s = PantheonStatus.simulate(r.attacks ? r.attacks.map(p => p.result) : [r], enemy, wiki.damage, W.typeMultiplier, { bane: v.bane, strip: 0, seconds: RIVEN_SUIT_SECONDS });
    return s.total / Math.max(s.seconds, 1e-9);
  };
}

// The weapon a card names, and your own config for it: { w, own: { build, letter } or null }.
function rivenSuitWeapon(idx, name) {
  const w = idx.weapons.find(x => x.name === name);
  if (!w) return null;
  let best = null;
  if (account) for (const a of account.arsenal || []) {
    if (!/^(LongGuns|Pistols|Melee|SpaceGuns)$/.test(a.source) || !a.builds || !a.id) continue;
    const z = idx.byId.get(forgeRecordId(a));
    if (!z || !(z.name === name || z.name.endsWith(' ' + name) || z.name.startsWith(name + ' '))) continue;
    for (const cfg of a.builds) {
      const n = (cfg.mods || []).filter(m => m && !m.riven).length;
      if (n >= 5 && (!best || n > best.n)) best = { n, w: z, a, cfg };   // (fewer than five mods is no finished build)
    }
  }
  if (!best) return { w, own: null };
  const saved = omoikaneEquippedSaved(idx, { weapon: best.w, owned: best.a, cfg: best.cfg }), build = ledgerEngineBuild(idx, best.w, saved);
  build.mods = build.mods.map((m, i) => (saved.mods[i] && /\/Randomized\//.test(saved.mods[i].id) ? null : m));
  return build.mods.filter(Boolean).length >= 5 ? { w: best.w, own: { build, letter: CONFIG_LETTERS[best.cfg.config] } } : { w, own: null };
}

// One weapon made ready: { entries, score, plain, spliced (the bests, made when first needed), from }.
function* rivenSuitReady(idx, on) {
  const w = on.w, entries = forgeRivenType(idx, w).upgradeEntries, damage = rivenSuitDamage(w);
  let builds;
  if (on.own) {
    let b = on.own.build;
    // (eight mods and no Riven among them: the one that adds least makes room)
    if (b.mods.filter(Boolean).length > 7) {
      let least = null;
      for (let i = 0; i < b.mods.length; i++) { const t = Object.assign({}, b, { mods: b.mods.map((m, j) => (j === i ? null : m)) }), v = damage(t); if (!least || v > least.v) least = { v, t }; yield; }
      b = least.t;
    }
    builds = [b];
  } else {
    const c = plannerCandidates(idx, w, false);
    const elementOf = s => { const l = PantheonWeapon.modEffects(s.mod, s.rank).always.filter(x => x.stat === 'element'); return l.length === 1 ? l[0].type : ''; };
    builds = yield* PantheonRivenSuit.builds({ build: { weapon: w, mods: [], exilus: null, arcane: null, frameArcanes: [], modSets: idx.modSets, conditions: {} }, mods: c.mods, arcanes: c.arcanes, elementOf,
      givesElement: s => PantheonWeapon.modEffects(s.mod, s.rank).always.some(x => x.stat === 'element'),
      conflicts: l => PantheonWeapon.modConflicts(l), score: damage });
  }
  // The Riven first or last: which elements combine goes by the order of the mods, and the player puts it where it is best.
  const one = (b, riven) => { const m = b.mods.filter(Boolean); return Math.max(damage(Object.assign({}, b, { mods: m.concat(riven) })), damage(Object.assign({}, b, { mods: [riven].concat(m) }))); };
  const bare = Math.max(...builds.map(damage));
  const score = stats => { if (!stats.length) return bare; const riven = { mod: PantheonRiven.toMod(stats, entries), rank: 0 }; return Math.max(...builds.map(b => one(b, riven))); };
  return { entries, score, plain: null, spliced: null, weapon: w.name, letter: on.own ? on.own.letter : '' };
}
function* rivenSuitWork(idx, on, key, read) {
  const V = rivenSuit;
  let r = V.made.get(key);
  if (!r) { r = yield* rivenSuitReady(idx, on); V.made.set(key, r); while (V.made.size > RIVEN_SUIT_KEEP) V.made.delete(V.made.keys().next().value); }
  const kind = read.stats.some(s => PantheonRivenSuit.spliced(s.tag)) ? 'spliced' : 'plain';
  if (!r[kind]) r[kind] = yield* PantheonRivenSuit.best({ entries: r.entries, score: r.score, spliced: kind === 'spliced' });
  const j = PantheonRivenSuit.judge({ stats: read.stats, entries: r.entries, score: r.score, best: r[kind] });
  const label = t => PantheonRiven.label(r.entries.find(x => x.tag === t).upgradeValues[0].locTag).replace(/ \(x2 for [^)]*\)$/, '');
  return j ? Object.assign(j, { weapon: r.weapon, letter: r.letter, best: r[kind].tags.map(label), spliced: kind === 'spliced' }) : null;
}

// The jobs, one after another, at most 12 ms at a time.
function rivenSuitRun() {
  const V = rivenSuit, job = V.jobs[0];
  if (!job) { V.running = false; return; }
  V.running = true;
  const until = performance.now() + 12;
  try {
    for (;;) {
      const s = job.work.next();
      if (s.done) { job.result = s.value; job.done = true; break; }
      if (performance.now() >= until) break;
    }
  } catch (e) { job.done = true; job.result = null; console.warn('Riven check: how the stats suit the weapon could not be worked out', e); }
  if (job.done) { job.work = null; V.jobs.shift(); if (typeof rivenCheckDraw === 'function') rivenCheckDraw(); }
  setTimeout(rivenSuitRun, 0);
}

// A reading's result: { done, result }; null when there is nothing to work it out with yet.
const rivenSuitSeen = new Map();
function rivenSuitOf(read) {
  if (typeof gameFiles === 'undefined' || !gameFiles || typeof buildForgeIndex !== 'function' || typeof plannerCandidates !== 'function') return null;
  if (!wiki || !wiki.enemies) { if (!rivenSuit.asked && typeof loadWiki === 'function') { rivenSuit.asked = true; loadWiki().then(() => rivenCheckDraw()).catch(() => {}).finally(() => { rivenSuit.asked = false; }); } return null; }
  // (another inventory copy: your configs may have changed)
  if (rivenSuit.account !== account) { rivenSuit.account = account; rivenSuit.made.clear(); rivenSuitSeen.clear(); }
  const idx = buildForgeIndex(), id = idx.build + '|' + read.weapon + '|' + read.stats.map(s => s.tag + (s.curse ? '-' : '')).join();
  let job = rivenSuitSeen.get(id);
  if (!job) {
    const on = rivenSuitWeapon(idx, read.weapon);
    job = on && forgeRivenType(idx, on.w) && wiki.enemies[RIVEN_SUIT_ENEMY.name] ? { done: false, result: null, work: rivenSuitWork(idx, on, idx.build + '|' + read.weapon, read) } : { done: true, result: null };
    rivenSuitSeen.set(id, job);
    while (rivenSuitSeen.size > 60) rivenSuitSeen.delete(rivenSuitSeen.keys().next().value);
    if (!job.done) { rivenSuit.jobs.push(job); if (!rivenSuit.running) { rivenSuit.running = true; setTimeout(rivenSuitRun, 0); } }
  }
  return job;
}

function rivenSuitPercent(x) { const p = Math.round(100 * Math.abs(x)); return (x < 0 && p ? '\u2212' : '+') + p + '%'; }
// The result in words, under the card.
function rivenSuitText(j) {
  const list = l => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l.join(''));
  if (j.mark == null) return el('p', {}, 'Suits the ' + j.weapon + ': no Riven stat raises its damage, so there is nothing to compare.');
  const adds = j.stats.filter(s => s.adds != null && Math.abs(s.adds) >= 0.005), none = j.stats.filter(s => !s.curse && s.adds != null && Math.abs(s.adds) < 0.005), harmless = j.stats.filter(s => s.curse && s.adds != null && Math.abs(s.adds) < 0.005);
  const faction = j.stats.filter(s => s.apart === 'faction'), weak = j.stats.filter(s => s.apart === 'weak');
  return el('div', {}, el('p', {}, 'Suits the ' + j.weapon + ': ', el('strong', {}, j.mark + ' of 100'), ', ' + PantheonRivenSuit.word(j.mark) + '.',
      adds.length ? ' What each stat does to the damage: ' + adds.map(s => s.label + ' ' + rivenSuitPercent(s.adds)).join(', ') + '.' : '',
      harmless.length ? ' The ' + list(harmless.map(s => s.label)) + ' curse costs no damage.' : ''),
    none.length ? el('p', { class: 'dim' }, 'No damage from ' + list(none.map(s => s.label)) + ', so ' + (none.length > 1 ? 'they count for' : 'it counts for') + ' nothing here. You may still want ' + (none.length > 1 ? 'them' : 'it') + ' for other reasons.') : null,
    faction.length || weak.length ? el('p', { class: 'dim' }, 'Left out, because it depends on what you shoot: ' + list(faction.concat(weak).map(s => s.label)) + '.') : null,
    el('p', { class: 'dim' }, 'Compared with the best found for it: ' + list(j.best) + (j.spliced ? ' (one of them spliced)' : '') + ', with a curse that costs no damage. Every stat is taken at a middle roll, ' + (j.letter ? 'in your config ' + j.letter : 'in a standard damage build') + ', against a level 200 Steel Path Heavy Gunner.'));
}
function rivenSuitLine(c) {
  // (a reading that may still change is not worked out)
  if (!c.sure || !c.read.weapon || !(c.read.stats || []).length) return null;
  const job = rivenSuitOf(c.read);
  return !job ? null : !job.done ? el('p', { class: 'dim' }, 'Working out how well the stats suit the weapon\u2026') : job.result ? rivenSuitText(job.result) : el('p', { class: 'dim' }, 'How well the stats suit this weapon can\u2019t be worked out.');
}
