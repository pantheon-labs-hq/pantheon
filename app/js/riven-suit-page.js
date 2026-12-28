// Pantheon: the Riven check's second mark, how well a Riven's stats suit its weapon (2026-12-27, the owner's yes to "Should
// I add the 'suits this weapon' mark?"). The damage calculation is Hephaestus' own; what is compared with what is in
// engine/riven-suit.js. This file picks the build and the enemy, works in short pieces so the page stays quick, and draws
// the line under a card on the Riven check. Sends nothing, keeps nothing on disk.
//
// The build: the one on your own weapon of that name with the most mods (its Riven taken out); with none, plain damage
// builds made from every mod the game has. The enemy: a Steel Path Heavy Gunner, level 200, as elsewhere in Pantheon, one
// that cannot die, so the damage over 15 seconds counts status effects and reloads. Every conditional counts as on
// (PantheonWeapon.fullBuild). A gun is judged by its first way of firing. A melee weapon three ways (2026-12-27), because
// a Riven for one is often no use for another: its normal attacks on one enemy, the same in a group (Range, and Melee
// Influence spreading statuses: PantheonPlanner), and heavy attacks (Initial Combo, efficiency, wind-up:
// PantheonRivenSuit.heavyCycle). The way it suits best stands first, the others are said.
'use strict';

const RIVEN_SUIT_ENEMY = { name: 'Heavy Gunner', level: 200, steelPath: true }, RIVEN_SUIT_SECONDS = 15, RIVEN_SUIT_KEEP = 4;
const rivenSuit = { made: new Map(), jobs: [], running: false, asked: false, account: null };

// The ways of using a melee weapon, and the group (the planner's Steel Path endless one).
const RIVEN_SUIT_WAYS = { one: 'with normal attacks on one enemy', group: 'against a group', heavy: 'for heavy attacks' }, RIVEN_SUIT_CROWD = { size: 10, spacing: 3 };

// Damage a second of an engine build of weapon w, one way (RIVEN_SUIT_WAYS; none: 'one').
function rivenSuitDamage(w, way) {
  const W = PantheonWeapon, split = wiki.weaponAttacks ? PantheonAttacks.splitAttacks(w, wiki.weaponAttacks[w.uniqueName]) : null;
  const mode = split && split.modes.length ? split.modes[0] : null;
  const enemy = Object.assign({}, W.scaleEnemy(wiki.enemies[RIVEN_SUIT_ENEMY.name], RIVEN_SUIT_ENEMY.level, RIVEN_SUIT_ENEMY.steelPath), { health: 1e12, shield: 0 });
  const compute = b => (mode ? PantheonAttacks.computeMode(W.computeWeapon, b, mode) : W.computeWeapon(b));
  const total = (parts, bane) => { const s = PantheonStatus.simulate(parts, enemy, wiki.damage, W.typeMultiplier, { bane, strip: 0, seconds: RIVEN_SUIT_SECONDS }); return s.total / Math.max(s.seconds, 1e-9); };
  const combo = (b, n, kinds) => Object.assign({}, b, { conditions: Object.assign({}, b.conditions, { comboMultiplier: n }, kinds == null ? null : { statusTypes: kinds }) });
  // Heavy attacks: struck at the combo that gives the most damage a second.
  if (way === 'heavy') return build => {
    const b = W.fullBuild(build), first = W.computeWeapon(b);
    if (!first.heavy) return 0;
    let top = 0;
    for (const c of PantheonRivenSuit.heavyCycles(first)) {
      let r = c.combo === first.heavy.combo ? first : W.computeWeapon(combo(b, c.combo)), parts = PantheonRivenSuit.heavyParts(r, c);
      if (r.conditionOverload && r.conditionOverload.bonus > 0) { r = W.computeWeapon(combo(b, c.combo, PantheonRivenSuit.kindsUp(parts, PantheonStatus.RULES))); parts = PantheonRivenSuit.heavyParts(r, c); }
      top = Math.max(top, total(parts, W.versusTarget(r, enemy, wiki.damage, 0).bane));
    }
    return top;
  };
  return build => {
    let b = W.fullBuild(build), r = compute(b);
    const parts = r.attacks ? r.attacks.map(p => p.result) : [r];
    // (a bonus for each kind of status on the enemy, Condition Overload and its like: the kinds this build really keeps
    // up, not one for every kind of damage it deals. Else losing a trace of Puncture cost a rifle a third of its damage.)
    if (parts.some(p => p.conditionOverload && p.conditionOverload.bonus > 0)) { b = Object.assign({}, b, { conditions: Object.assign({}, b.conditions, { statusTypes: PantheonRivenSuit.kindsUp(parts, PantheonStatus.RULES) }) }); r = compute(b); }
    const v = r.attacks ? PantheonAttacks.versusMode(W.versusTarget, r, enemy, wiki.damage, 0) : W.versusTarget(r, enemy, wiki.damage, 0);
    const one = total(r.attacks ? r.attacks.map(p => p.result) : [r], v.bane);
    if (way !== 'group') return one;
    const m = (r.attacks ? r.attacks[0].result : r).meleeExtra, arc = PantheonPlanner.crowdHits('arc', { range: m && m.range != null ? m.range : 1.5, followThrough: w.followThrough }, RIVEN_SUIT_CROWD);
    const a = b.arcane, text = a && a.mod.levelStats[a.rank] ? a.mod.levelStats[a.rank].stats.join(' ') : '';
    return one * arc.factor + (text ? PantheonPlanner.spreading([{ name: a.mod.name, text }], r, { crowd: RIVEN_SUIT_CROWD, single: v.healthDps, bane: v.bane }).crowdAdd : 0);
  };
}

// Every Kitgun of a chamber or Zaw of a strike (what its Riven's card names), from the wiki's parts; a Kitgun as a secondary.
function rivenSuitParts(name) {
  const t = wiki.modular || {}, out = [];
  for (const [kind, main, end] of [['kitgunSecondary', 'chamber', 'loader'], ['zaw', 'strike', 'link']]) {
    if (!t[kind] || !(t[kind][main] || {})[name]) continue;
    for (const grip of Object.keys(t[kind].grip)) for (const last of Object.keys(t[kind][end])) { const w = PantheonModular.weapon(t, [name, grip, last]); if (w) out.push(w); }
  }
  return out;
}
// The weapon a card names, and your own config for it: { w, own: { build, letter } or null, pick }. pick: for a Kitgun or
// Zaw with no finished config, the ones to take the strongest of (rivenSuitReady): your own, else all that can be built.
function rivenSuitWeapon(idx, name) {
  let w = idx.weapons.concat(idx.companionWeapons || []).find(x => x.name === name), pick = null, all = false;
  if (!w && typeof PantheonModular !== 'undefined') {
    pick = account ? (account.arsenal || []).map(a => idx.byId.get(forgeRecordId(a))).filter((x, i, l) => x && x.modular && x.name.startsWith(name + ' (') && l.indexOf(x) === i) : [];
    if (!pick.length) { pick = rivenSuitParts(name); all = true; }
    w = pick[0];
  }
  if (!w) return null;
  let best = null;
  if (account) for (const a of account.arsenal || []) {
    if (!/^(LongGuns|Pistols|Melee|SpaceGuns|SentinelWeapons)$/.test(a.source) || !a.builds || !a.id) continue;
    const z = idx.byId.get(forgeRecordId(a));
    if (!z || !(z.name === name || z.name.endsWith(' ' + name) || z.name.startsWith(name + ' '))) continue;
    for (const cfg of a.builds) {
      const n = (cfg.mods || []).filter(m => m && !m.riven).length;
      if (n >= 5 && (!best || n > best.n)) best = { n, w: z, a, cfg };   // (fewer than five mods is no finished build)
    }
  }
  if (!best) return { w, own: null, pick, all };
  const saved = omoikaneEquippedSaved(idx, { weapon: best.w, owned: best.a, cfg: best.cfg }), build = ledgerEngineBuild(idx, best.w, saved);
  build.mods = build.mods.map((m, i) => (saved.mods[i] && /\/Randomized\//.test(saved.mods[i].id) ? null : m));
  return build.mods.filter(Boolean).length >= 5 ? { w: best.w, own: { build, letter: CONFIG_LETTERS[best.cfg.config] } } : { w, own: null, pick, all };
}
// How strong a set of parts is before any choice of mods: with one strong mod of every usual kind.
const RIVEN_SUIT_PLAIN = { rank: 0, mod: { name: 'Plain', levelStats: [{ stats: ['+165% Damage', '+165% Melee Damage', '+90% Multishot', '+200% Critical Chance', '+120% Critical Damage', '+60% Status Chance', '+90% <DT_VIRAL_COLOR>Viral'] }] } };

// The weapon to judge, with its ways: { w, ways: [key] }. A companion's melee weapon has the plain one only.
function* rivenSuitPick(idx, on) {
  let w = on.w;
  if (on.pick && on.pick.length > 1) {
    let top = -1;
    for (const x of on.pick) { const v = rivenSuitDamage(x)({ weapon: x, mods: [RIVEN_SUIT_PLAIN], exilus: null, arcane: null, frameArcanes: [], modSets: idx.modSets, conditions: {} }); if (v > top) { top = v; w = x; } yield; }
  }
  return { w, ways: PantheonWeapon.weaponClass(w) === 'Melee' && w.productCategory === 'Melee' ? ['one', 'group', 'heavy'] : ['one'] };
}
// One way of one weapon made ready: { score, plain, spliced (the bests, made when first needed), bare (the damage without a
// Riven), builds }. had: the builds of the weapon's plain way, which are tried in a group too.
function* rivenSuitReady(idx, on, w, way, had) {
  const entries = forgeRivenType(idx, w).upgradeEntries, damage = rivenSuitDamage(w, way);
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
    const o = { build: { weapon: w, mods: [], exilus: null, arcane: null, frameArcanes: [], modSets: idx.modSets, conditions: {} }, mods: c.mods, arcanes: c.arcanes, elementOf,
      givesElement: s => PantheonWeapon.modEffects(s.mod, s.rank).always.some(x => x.stat === 'element'),
      conflicts: l => PantheonWeapon.modConflicts(l), score: damage };
    if (way === 'group') {
      // (the same mods serve a group; beside them builds with an arcane that spreads statuses, made round what starts it)
      const spreads = c.arcanes.find(a => PantheonPlanner.influenceOf({}, a.mod.levelStats[a.rank].stats.join(' ')));
      builds = had.concat(spreads ? yield* PantheonRivenSuit.builds(Object.assign({}, o, { build: Object.assign({}, o.build, { arcane: spreads }), arcanes: [], rounds: [['Electricity'], ['Cold', 'Toxin', 'Electricity'], ['Heat', 'Electricity']] })) : []);
    } else builds = yield* PantheonRivenSuit.builds(way === 'heavy' ? Object.assign({}, o, { rounds: [[], ['Cold', 'Toxin'], ['Toxin', 'Electricity'], ['Heat'], ['Electricity']] }) : o);
  }
  // The Riven first or last: which elements combine goes by the order of the mods, and the player puts it where it is best.
  const one = (b, riven) => { const m = b.mods.filter(Boolean); return Math.max(damage(Object.assign({}, b, { mods: m.concat(riven) })), damage(Object.assign({}, b, { mods: [riven].concat(m) }))); };
  const bare = Math.max(...builds.map(damage));
  const score = stats => { if (!stats.length) return bare; const riven = { mod: PantheonRiven.toMod(stats, entries), rank: 0 }; return Math.max(...builds.map(b => one(b, riven))); };
  return { score, plain: null, spliced: null, bare, builds };
}
// The work for one reading: gives the result so far ({ best way first }) as each way is done, else nothing.
function* rivenSuitWork(idx, on, key, read) {
  const V = rivenSuit;
  let m = V.made.get(key);
  if (!m) { m = Object.assign(yield* rivenSuitPick(idx, on), { done: {} }); V.made.set(key, m); while (V.made.size > RIVEN_SUIT_KEEP) V.made.delete(V.made.keys().next().value); }
  const entries = forgeRivenType(idx, m.w).upgradeEntries, kind = read.stats.some(s => PantheonRivenSuit.spliced(s.tag)) ? 'spliced' : 'plain';
  const label = t => PantheonRiven.label(entries.find(x => x.tag === t).upgradeValues[0].locTag).replace(/ \(x2 for [^)]*\)$/, '');
  const found = [];
  for (const way of m.ways) {
    const r = m.done[way] || (m.done[way] = yield* rivenSuitReady(idx, on, m.w, way, (m.done.one || {}).builds));
    if (!(r.bare > 0)) continue;
    // (heavy attacks that do far less than the normal ones are nothing to choose a Riven for)
    if (way === 'heavy' && r.bare < 0.35 * m.done.one.bare) continue;
    if (!r[kind]) r[kind] = yield* PantheonRivenSuit.best({ entries, score: r.score, spliced: kind === 'spliced' });
    const j = PantheonRivenSuit.judge({ stats: read.stats, entries, score: r.score, best: r[kind] });
    if (!j) return null;
    found.push(Object.assign(j, { way: m.ways.length > 1 ? way : '', best: r[kind].tags.map(label) }));
    const list = found.slice().sort((x, y) => (y.mark || 0) - (x.mark || 0)), last = way === m.ways[m.ways.length - 1];
    yield Object.assign({}, list[0], { weapon: m.w.name, letter: on.own ? on.own.letter : '', parts: !!on.all, spliced: kind === 'spliced', others: list.slice(1).map(x => ({ way: x.way, mark: x.mark })), more: !last });
  }
  return null;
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
      if (s.done) { job.done = true; break; }
      // (the first way's result shows while the next is worked out)
      if (s.value) { job.result = s.value; if (typeof rivenCheckDraw === 'function') rivenCheckDraw(); }
      if (performance.now() >= until) break;
    }
  } catch (e) { job.done = true; job.result = null; console.warn('Riven check: how the stats suit the weapon could not be worked out', e); }
  if (job.done) { if (job.result) job.result.more = false; job.work = null; V.jobs.shift(); if (typeof rivenCheckDraw === 'function') rivenCheckDraw(); }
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
const rivenSuitWayWords = way => RIVEN_SUIT_WAYS[way].charAt(0).toUpperCase() + RIVEN_SUIT_WAYS[way].slice(1);
// The result in words, under the card.
function rivenSuitText(j) {
  const list = l => (l.length > 1 ? l.slice(0, -1).join(', ') + ' and ' + l[l.length - 1] : l.join(''));
  if (j.mark == null) return el('p', {}, 'Suits the ' + j.weapon + ': no Riven stat raises its damage, so there is nothing to compare.');
  const adds = j.stats.filter(s => s.adds != null && Math.abs(s.adds) >= 0.005), none = j.stats.filter(s => !s.curse && s.adds != null && Math.abs(s.adds) < 0.005), harmless = j.stats.filter(s => s.curse && s.adds != null && Math.abs(s.adds) < 0.005);
  const faction = j.stats.filter(s => s.apart === 'faction'), weak = j.stats.filter(s => s.apart === 'weak');
  return el('div', {}, el('p', {}, 'Suits the ' + j.weapon + ': ', el('strong', {}, j.mark + ' of 100'), ', ' + PantheonRivenSuit.word(j.mark) + (j.way ? ', ' + RIVEN_SUIT_WAYS[j.way] : '') + '.',
      (j.others || []).map(o => ' ' + rivenSuitWayWords(o.way) + ': ' + (o.mark == null ? 'nothing to compare' : o.mark + ', ' + PantheonRivenSuit.word(o.mark)) + '.').join(''),
      adds.length ? ' What each stat does to the damage' + (j.way ? ' ' + RIVEN_SUIT_WAYS[j.way] : '') + ': ' + adds.map(s => s.label + ' ' + rivenSuitPercent(s.adds)).join(', ') + '.' : '',
      harmless.length ? ' The ' + list(harmless.map(s => s.label)) + ' curse costs no damage.' : ''),
    j.more ? el('p', { class: 'dim' }, 'Still working out the other ways to use it\u2026') : null,
    none.length ? el('p', { class: 'dim' }, 'No damage from ' + list(none.map(s => s.label)) + ', so ' + (none.length > 1 ? 'they count for' : 'it counts for') + ' nothing here. You may still want ' + (none.length > 1 ? 'them' : 'it') + ' for other reasons.') : null,
    faction.length || weak.length ? el('p', { class: 'dim' }, 'Left out, because it depends on what you shoot: ' + list(faction.concat(weak).map(s => s.label)) + '.') : null,
    el('p', { class: 'dim' }, 'Compared with the best found for it: ' + list(j.best) + (j.spliced ? ' (one of them spliced)' : '') + ', with a curse that costs no damage. Every stat is taken at a middle roll, ' + (j.letter ? 'in your config ' + j.letter : 'in a standard damage build') + ', against a level 200 Steel Path Heavy Gunner.' + (j.parts ? ' You have none of this kind, so the strongest parts found for it are taken.' : '')));
}
function rivenSuitLine(c) {
  // (a reading that may still change is not worked out)
  if (!c.sure || !c.read.weapon || !(c.read.stats || []).length) return null;
  const job = rivenSuitOf(c.read);
  return !job ? null : !job.done && !job.result ? el('p', { class: 'dim' }, 'Working out how well the stats suit the weapon\u2026') : job.result ? rivenSuitText(job.result) : el('p', { class: 'dim' }, 'How well the stats suit this weapon can\u2019t be worked out.');
}
