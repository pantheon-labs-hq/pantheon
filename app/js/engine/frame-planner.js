// Pantheon engine: the Warframe planner, suggestions for one Warframe (plan 20 step 2f; docs/planning/20b-warframe-
// measures.md sections 1-3 and 5; plan 20 sections 3, 4, 7 and 11c). Pure functions: no file, network or page access.
// Load after abilities, ability-rules, frame-stats, sustain-kit, sustain, survival, uptime, ability-measures and planner.
//
// A build: { mods: [8 x { mod, rank } | null], aura, aura2 (a second aura that also acts, measured only), exilus ({ mod, rank } | null), arcanes: [2 x { mod, rank } | null]
// (mod = the ExportRelicArcane entry), shards: [up to 5 x { colour, stat, tauforged }], helminth: { ability, slot } |
// null, invigorations: { offense: 'strength' | 'duration' | 'range' | null, utility: 'efficiency' | 'health' | 'armor'
// | 'energy' | 'sprint' | 'healthRegen' | 'energyRegen' | null } }.
//
// What a build is measured on comes from the engines of steps 2a-2e: base stats and stat mods (PantheonFrameStats),
// ability stats (PantheonAbilities.buildStats), uptime (PantheonUptime), survival (PantheonSurvival) and each ability's
// part in the other spokes (PantheonAbilityMeasures). This file puts them together:
//   Survival: one number, the damage the build can take in a minute under fire: effective health, plus 60 s of healing,
//     plus the hits shield gating shrugs off and the hits blocked (each worth BASELINE.hitDamage), all divided by the
//     share of the time it can't be hurt (1 - invulnerable). Kit parts (damage reduction, Overguard) count in proportion
//     to how often the build can keep the ability going (uptime).
//   The other spokes: their parts in their own units (damage a minute, enemies held, x weapon damage...); each part is
//     scored on its own against its best, and the spoke is the best part plus restShare (25%) of the rest (plan 20 §7:
//     one strong way is enough, a second still helps). A multiplier (x weapon damage) is scored on what it adds (x1.5
//     counts 0.5).
//   Energy and uptime: the uptime score (0-10) itself, weighted by the profile's uptime slider.
// Scores 0-10 on a log scale against a best (PantheonPlanner.score: 10 at the best, 10 / doublings less for each
// halving): the best found in the game, and the best on the account. A spoke the kit fills with nothing scores 0 (a
// Warframe is compared with other Warframes); Support counts only in squad play.
'use strict';

(function (global) {
  const P = () => global.PantheonPlanner, Ab = () => global.PantheonAbilities, FS = () => global.PantheonFrameStats;
  const Sv = () => global.PantheonSurvival, U = () => global.PantheonUptime, AM = () => global.PantheonAbilityMeasures;

  const SPOKES = ['survival', 'abilityDamage', 'weaponPower', 'crowdControl', 'support', 'utility'];
  const SPOKE_LABEL = { survival: 'Survival', abilityDamage: 'Ability damage', weaponPower: 'Weapon power', crowdControl: 'Crowd control', support: 'Support', utility: 'Utility' };
  const SPOKE_OF = { 'Ability damage': 'abilityDamage', 'Weapon power': 'weaponPower', 'Crowd control': 'crowdControl', Support: 'support', Utility: 'utility' };

  // The generic baseline (plan 20 §7, owner Q5: every part can be changed and saved by the page).
  //   doublings: halvings from the best that bring a score to 0. restShare: what the parts after the best add.
  //   partWeights: { part name: weight } inside its spoke (default 1). hitDamage: one enemy hit's damage, for what
  //   shield gating and blocks are worth (judgement: the game publishes no such number). squad: count Support.
  //   rates: overrides of the event rates of the uptime, survival and ability-measure engines (kills, orbs, casts a
  //   minute, enemy hits a second, enemies a square metre...); the sensitivity check moves them.
  //   A yes / no part scores 10 wherever it is met (1 against a best of 1), so one that only qualifies another (damage
  //   that holds up at high level says how the damage scales, not how much there is) counts at half weight.
  //   reductionCap: damage reduction and redirection together are counted up to this share in the Survival number.
  const BASELINE = { doublings: 6, restShare: 0.25, partWeights: { 'Holding up at high level': 0.5 }, hitDamage: 100, reductionCap: 0.95, squad: true, rates: {}, changeCost: 0.5 };
  function baseline() { return JSON.parse(JSON.stringify(BASELINE)); }
  const settings = sc => Object.assign({}, BASELINE, sc || {}, { rates: Object.assign({}, BASELINE.rates, (sc && sc.rates) || {}), partWeights: Object.assign({}, BASELINE.partWeights, (sc && sc.partWeights) || {}) });

  // Archon shards that change something counted (wiki "Archon Shard"): Crimson on the ability stats, Azure on the base
  // stats, Topaz, Emerald and Violet through the sustain sweep. Tauforged ones give 1.5 times as much.
  const SHARDS = [
    { colour: 'Crimson', stat: 'Ability Strength' }, { colour: 'Crimson', stat: 'Ability Duration' },
    { colour: 'Azure', stat: 'Health Max' }, { colour: 'Azure', stat: 'Shield Max' }, { colour: 'Azure', stat: 'Armor Max' },
    { colour: 'Azure', stat: 'Energy Max' }, { colour: 'Azure', stat: 'Health Regen' },
    { colour: 'Topaz', stat: 'Shields on Blast kills' }, { colour: 'Emerald', stat: 'Health on Toxin damage' }, { colour: 'Violet', stat: 'Energy from Health pickups' }
  ];
  const SHARD_WORDS = { 'Ability Strength': ['+10% Strength', '+15% Strength'], 'Ability Duration': ['+10% Duration', '+15% Duration'], 'Health Max': ['+150 health', '+225 health'],
    'Shield Max': ['+150 shields', '+225 shields'], 'Armor Max': ['+150 armour', '+225 armour'], 'Energy Max': ['+50 energy', '+75 energy'], 'Health Regen': ['+5 health a second', '+7.5 health a second'],
    'Shields on Blast kills': ['+5 shields per Blast kill', '+7.5 shields per Blast kill'], 'Health on Toxin damage': ['+2 health per Toxin tick', '+3 health per Toxin tick'],
    'Energy from Health pickups': ['Health pickups give +20% energy', 'Health pickups give +30% energy'] };
  // Helminth invigorations (wiki "Helminth", Invigoration): one offense and one utility at once, for a week.
  const INVIGORATION = {
    offense: { strength: '+200% Strength', duration: '+100% Duration', range: '+100% Range' },
    utility: { efficiency: '+75% Efficiency', health: '+1,000 health', armor: '+1,000 armour', energy: '+200% max energy', sprint: '+75% sprint speed', healthRegen: '+25 health a second', energyRegen: '+2 energy a second' }
  };

  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const entryOf = s => (s && (s.mod || s.arcane)) || null;
  const nameOf = s => (entryOf(s) ? entryOf(s).name || entryOf(s).uniqueName || '' : '');
  const idOf = s => (entryOf(s) ? entryOf(s).uniqueName || entryOf(s).name : null);
  function emptyBuild() { return { mods: new Array(8).fill(null), aura: null, aura2: null, exilus: null, arcanes: [null, null], shards: [], helminth: null, invigorations: { offense: null, utility: null } }; }
  function normal(b) {
    const x = Object.assign(emptyBuild(), b || {});
    x.mods = (x.mods || []).slice(0, 8); while (x.mods.length < 8) x.mods.push(null);
    x.arcanes = (x.arcanes || []).slice(0, 2); while (x.arcanes.length < 2) x.arcanes.push(null);
    x.shards = (x.shards || []).filter(Boolean).slice(0, 5);
    x.invigorations = Object.assign({ offense: null, utility: null }, x.invigorations || {});
    return x;
  }
  const copy = b => { const x = normal(b); return Object.assign({}, x, { mods: x.mods.slice(), arcanes: x.arcanes.slice(), shards: x.shards.slice(), invigorations: Object.assign({}, x.invigorations) }); };

  // A build's ability stats and base stats with every conditional source on it counted (a mod or arcane line with a
  // trigger: "On kill", "for 20s", stacks at their most): { abilityStats, frameStats, turnedOn: [source names] }.
  // The planner's measures count none of them (the arsenal's numbers); this is the other end.
  function allOn(ctx, build) {
    const c = ctx || {}, b = normal(build);
    // (aura2: another aura that acts on this body as well: a second aura slot's, or the other brother's of a pair.)
    const slots = [b.aura, b.aura2, b.exilus].concat(b.mods).filter(s => entryOf(s)).map(s => ({ mod: entryOf(s), rank: s.rank }));
    const arcs = b.arcanes.filter(s => entryOf(s)).map(s => ({ arcane: entryOf(s), rank: s.rank }));
    const inv = [b.invigorations.offense, b.invigorations.utility].filter(Boolean);
    // (Plan 29 step 4, s53) c.unmet: the names of fitted mods and arcanes whose condition nothing in the loadout can
    // meet (PantheonNeeds). Their conditional lines stay off; `leftOut` names them.
    const unmet = Array.isArray(c.unmet) ? c.unmet : [], leftOut = [];
    const isUnmet = x => { const n = unmet.find(u => x.name === u || String(x.name).indexOf(u + ' ') === 0); if (n && !leftOut.includes(n)) leftOut.push(n); return !!n; };
    const twice = (run) => { const first = run({}), use = {}; for (const x of first.sources || []) if (x.conditional && x.stat && !isUnmet(x)) use[x.id] = true; return { use, out: Object.keys(use).length ? run(use) : first }; };
    // (s57) c.focusEffects: what the Focus school in use gives (PantheonAmp.focusForWarframe().effects).
    const extra = Array.isArray(c.focusEffects) ? c.focusEffects : [];
    const A = twice(use => Ab().buildStats({ mods: slots, arcanes: arcs, shards: b.shards, invigorations: inv.filter(k => Ab().INVIGORATIONS[k] != null), use, statusCount: c.statusCount, extra }));
    const S = twice(use => FS().build(c.frameRow, { mods: slots, arcanes: arcs, shards: b.shards, invigorations: inv.filter(k => FS().INVIGORATIONS[k]), use, extra }));
    const names = [];
    for (const x of (A.out.sources || []).concat(S.out.sources || [])) if (x.conditional && x.counted && !names.includes(x.name)) names.push(x.name);
    return { abilityStats: A.out, frameStats: S.out, turnedOn: names, leftOut: leftOut };
  }

  // What a kit does depends only on the build's ability stats, its Helminth ability and how often it can be kept going,
  // not on which mods gave those: a search tries hundreds of builds that share them (every health or armour mod), so
  // the two kit readings are kept per ability table and sweep (s48 audit: about a third of a search's time). The kept
  // values are read, never changed.
  const kitKept = new WeakMap();
  function kept(c, kind, key, make) {
    const holder = (c.entries && typeof c.entries === 'object') ? c.entries : c.table;
    if (!holder || typeof holder !== 'object') return make();
    let k = kitKept.get(holder);
    if (!k || k.table !== c.table) { k = { table: c.table, kit: new Map(), parts: new Map() }; kitKept.set(holder, k); }
    const m = k[kind];
    if (m.has(key)) return m.get(key);
    if (m.size > 4000) m.clear();
    const v = make();
    m.set(key, v);
    return v;
  }

  // ---- Measures of one build ----
  // ctx: { table (wiki ability table), frame (its name), frameRow (PantheonFrameStats.baseStats output), entries (the
  // sustain sweep's), want ({ ability: 'up' | 'cast' | 'off' }), squad, focus ([Focus way names]), weapons, companion,
  // scoring (BASELINE overrides) }. Returns { measures: { survival: { value, unit, parts }, abilityDamage ... utility:
  // { parts: { key: { part, unit, value, raw, lines } } }, uptime: { score, ratio } }, detail: { abilityStats,
  // frameStats, uptime, survival, kit, share, invShare, blocksPerMinute, healPerSecond } }.
  function measure(ctx, build) {
    const c = ctx || {}, b = normal(build), sc = settings(c.scoring), R = sc.rates;
    const slots = [b.aura, b.aura2, b.exilus].concat(b.mods).filter(s => entryOf(s));
    const arcs = b.arcanes.filter(s => entryOf(s)).map(s => ({ arcane: entryOf(s), rank: s.rank }));
    const inv = [b.invigorations.offense, b.invigorations.utility].filter(Boolean);
    // (s57) The Focus school's ways (c.focusEffects). Left out of the arsenal's numbers (the game's upgrade screen shows
    // none), unless c.focusOn: then every one counts here too, so the measures (survival, uptime and the energy a
    // second it rests on, the scores the planner ranks by) are of the Warframe with its school in a mission.
    const extra = Array.isArray(c.focusEffects) ? c.focusEffects : [], focusUse = {};
    if (c.focusOn) for (const x of extra) if (x && x.id) focusUse[x.id] = true;
    const ab = Ab().buildStats({ mods: slots.map(s => ({ mod: entryOf(s), rank: s.rank })), arcanes: arcs, shards: b.shards, invigorations: inv.filter(k => Ab().INVIGORATIONS[k] != null), statusCount: c.statusCount, extra, use: focusUse });
    const fs = FS().build(c.frameRow, { mods: slots.map(s => ({ mod: entryOf(s), rank: s.rank })), arcanes: arcs, shards: b.shards, invigorations: inv.filter(k => FS().INVIGORATIONS[k]), extra, use: focusUse });
    // The sweep's build: names, as PantheonSustain.forBuild matches them (the regeneration invigorations and the Azure
    // shard's regeneration are counted once, by frame-stats).
    // (s57) c.companionMods: the names of the loadout's companion's mods, so what they give the Warframe counts (Synth
    // Deconstruct's Health Orbs, Medi-Ray), and what they set off (Equilibrium turning those orbs into energy).
    const compMods = Array.isArray(c.companionMods) ? c.companionMods.filter(Boolean) : [];
    // (s57) How many pieces of each mod set are fitted, so the set's bonus for that count is counted (Augur's shields).
    const sets = {};
    for (const s of slots) { const m = entryOf(s); if (m && m.modSet) sets[m.modSet] = (sets[m.modSet] || 0) + 1; }
    const sustainBuild = { mods: slots.map(nameOf).concat(compMods), arcanes: b.arcanes.map(nameOf).filter(Boolean), shards: b.shards.filter(s => s.colour !== 'Azure'), focus: c.focus || [], helminth: b.helminth, sets };
    const up = U().evaluate({ table: c.table, frame: c.frame, abilityStats: ab.stats, frameStats: fs, entries: c.entries, build: sustainBuild, want: c.want, weapons: c.weapons, companion: c.companion || (compMods.length ? true : undefined), rates: R });
    const share = up.runsOn === 'cooldown' ? 1 : Math.max(0, Math.min(1, up.ratio));
    const cpm = U().BASELINE.castsPerMinute, castsOf = n => {
      const x = up.needs.find(y => y.name === n);
      return !x ? 0 : x.how === 'duration' && x.duration ? 60 / x.duration : x.how === 'cast' ? num(R.castsPerMinute) || cpm : x.how === 'cooldown' ? 60 / Math.max(1, x.cost) : 1;
    };
    // Survival: the kit's parts in proportion to how often the build can keep them going.
    const statKey = [c.frame, ab.stats.strength, ab.stats.duration, ab.stats.range, ab.stats.efficiency, b.helminth ? b.helminth.ability + '@' + b.helminth.slot : '', JSON.stringify(ab.byKey || {})].join('|');
    const kp = kept(c, 'parts', statKey + '|' + fs.stats.armor, () => Sv().kitParts(c.table, c.frame, ab.stats, { helminth: b.helminth, armor: fs.stats.armor, byKey: ab.byKey }));
    const parts = {
      reduction: kp.reduction.map(x => Object.assign({}, x, { value: x.value * share })),
      redirection: kp.redirection.map(x => Object.assign({}, x, { value: x.value * share })),
      overguard: kp.overguard.map(x => Object.assign({}, x, { amount: num(x.amount) * share })),
      pools: kp.pools.map(x => Object.assign({}, x, { amount: num(x.amount) * share })),
      invulnerable: kp.invulnerable, blocks: kp.blocks
    };
    // Damage reduction and redirection together are counted up to reductionCap (95%): 100% makes effective health
    // endless on paper, which would leave every other build at 0 on a log scale (a judgement, said in layer 3).
    const cap = Math.max(0, Math.min(0.999, num(sc.reductionCap) || BASELINE.reductionCap));
    const pureR = Sv().combine(parts.reduction.map(x => x.value)), redR = Sv().combine(parts.redirection.map(x => x.value));
    let capped = false;
    if (Sv().combine([pureR, redR]) > cap + 1e-12) {
      capped = true;
      const label = 'counted up to ' + Math.round(cap * 100) + '%';
      if (redR >= cap) { parts.redirection = [{ name: 'Damage redirection together (' + label + ')', value: cap }]; parts.reduction = []; }
      else parts.reduction = [{ name: 'Damage reduction together (' + label + ')', value: 1 - (1 - cap) / (1 - redR) }];
    }
    const catalyzing = slots.some(s => /^Catalyzing Shields$/.test(nameOf(s)));
    const healPerSecond = num(fs.regen && fs.regen.health);
    // The mods' and arcanes' shield recharge and recharge delay (Fast Deflection, Fortitude, Vigilante Vigor...).
    const sm = Sv().shieldMods(slots.map(s => ({ mod: entryOf(s), rank: s.rank })).concat(arcs));
    // (s57 shakedown) Armour, shields and health the kit adds (Night Form, Scarab Shell, Haven, Warcry...), for the
    // share of the time the build keeps them up.
    const withKit = Object.assign({}, fs.stats);
    for (const x of kp.bonus || []) {
      withKit.armor = ((Number(withKit.armor) || 0) + x.armor * share) * (1 + x.armorPct * share);
      withKit.shield = ((Number(withKit.shield) || 0) + x.shield * share) * (1 + x.shieldPct * share);
      withKit.health = (Number(withKit.health) || 0) * (1 + x.healthPct * share);
    }
    parts.bonus = kp.bonus || [];
    const sv = Sv().evaluate(withKit, parts, { frame: c.frame, catalyzing, healPerSecond, hitsPerSecond: R.hitsPerSecond, rechargeBonus: sm.rechargeBonus, delayReduction: sm.delayReduction });
    sv.shieldMods = sm;
    const invShare = Math.min(0.9, Sv().combine(kp.invulnerable.map(x => Math.min(1, num(x.seconds) * castsOf(x.name) / 60) * share)));
    const blocksPerMinute = kp.blocks.reduce((t, x) => t + num(x.hits) * castsOf(x.name) * share, 0);
    const ehp = Number.isFinite(sv.effectiveHealth) ? sv.effectiveHealth : 1e9;
    const hitDamage = num(sc.hitDamage) || BASELINE.hitDamage;
    const survival = (ehp + 60 * healPerSecond + (sv.gate.hitsShrugged + blocksPerMinute) * hitDamage) / (1 - invShare);
    const measures = {
      survival: { value: survival, unit: 'damage it can take in a minute under fire', parts: {
        'Effective health': ehp, Healing: 60 * healPerSecond, 'Shield gating': sv.gate.hitsShrugged * hitDamage, Blocks: blocksPerMinute * hitDamage, 'Can\'t be hurt': invShare } },
      uptime: { score: up.score, ratio: up.ratio, runsOn: up.runsOn }
    };
    // The other spokes, from the abilities.
    const squad = c.squad != null ? !!c.squad : sc.squad !== false;
    // (2026-12-20, weapon-coded abilities B5) c.damageBuffs (PantheonLoadout.abilityBuffs' list with on) and
    // c.weaponCoded (wiki.weaponCoded): the switched-on ability buffs that reach ability damage (Roar ...) count in the
    // ability damage measure; kept apart by which are on and how much.
    const dmgKey = Array.isArray(c.damageBuffs) ? c.damageBuffs.filter(x => x && x.on !== false).map(x => (x.id || x.ability) + ':' + x.amount + ':' + (x.point || '')).join(',') : '';
    // (2026-12-20, ability crits) c.critArcanes ([{ name, rank, on }], Arcane Avenger counted active): weapon-damage
    // abilities' hits count their critical hits (PantheonAbilityMeasures.forKit); kept apart by which are on.
    const critKey = Array.isArray(c.critArcanes) ? c.critArcanes.filter(x => x && x.on).map(x => x.name + ':' + x.rank).join(',') : '';
    const kit = kept(c, 'kit', [statKey, up.runsOn, up.ratio, (up.needs || []).map(x => x.name + ':' + x.how + ':' + x.duration + ':' + x.cost).join(','), squad ? 1 : 0, JSON.stringify(R), dmgKey, critKey, c.weaponCoded ? 1 : 0].join('|'),
      () => AM().forKit({ table: c.table, frame: c.frame, abilityStats: ab.stats, byKey: ab.byKey, helminth: b.helminth, uptime: up, entries: c.entries, squad, rates: R,
        damageBuffs: dmgKey ? c.damageBuffs : null, weaponCoded: c.weaponCoded || null, critArcanes: critKey ? c.critArcanes : null }));
    for (const s of SPOKES.slice(1)) measures[s] = { parts: {} };
    for (const [label, s] of Object.entries(kit.spokes || {})) {
      const key = SPOKE_OF[label];
      if (!key) continue;
      for (const q of Object.values(s.parts)) {
        if (q.value == null) continue;
        const gain = /^x\b|^×/.test(q.unit || '') ? Math.max(0, q.value - 1) : q.value;
        measures[key].parts[q.part + ' · ' + q.unit] = { part: q.part, unit: q.unit, value: gain, raw: q.value, lines: q.lines };
      }
    }
    if (!squad) measures.support = null;
    return { measures, detail: { abilityStats: ab, frameStats: fs, uptime: up, survival: sv, kit, share, invShare, blocksPerMinute, healPerSecond, hitDamage, capped, reductionCap: cap } };
  }

  // ---- Scores ----
  const weightOf = (sc, part) => { const w = sc.partWeights && sc.partWeights[part]; return w == null ? 1 : Math.max(0, Number(w) || 0); };
  // One spoke's parts as scores (best first): [{ key, part, score }]. open: the search's version, not held to 0-10
  // (below -10 held), so a far-off build still has something to climb.
  function partScores(m, best, sc, open) {
    const d = sc.doublings > 0 ? sc.doublings : BASELINE.doublings;
    return Object.entries((m && m.parts) || {}).map(([k, p]) => {
      const ref = best && best[k];
      let s;
      if (open) s = p.value > 0 && ref > 0 ? Math.max(-10, 10 + (10 / d) * Math.log2(p.value / ref)) : -10;
      else s = P().score(p.value, ref, d);
      return { key: k, part: p.part, score: s * weightOf(sc, p.part) };
    }).sort((a, b) => b.score - a.score);
  }
  // Spoke scores { spoke: 0-10 | null } against bests { survival, parts: { spoke: { key: value } } }.
  function spokeScores(measures, bests, scoring, open) {
    const sc = settings(scoring), d = sc.doublings > 0 ? sc.doublings : BASELINE.doublings, b = bests || {}, out = {};
    const m = measures || {};
    out.survival = !m.survival ? null : open ? (m.survival.value > 0 && b.survival > 0 ? Math.max(-10, 10 + (10 / d) * Math.log2(m.survival.value / b.survival)) : -10) : P().score(m.survival.value, b.survival, d);
    for (const s of SPOKES.slice(1)) {
      if (m[s] === null) { out[s] = null; continue; }
      const ps = partScores(m[s], (b.parts || {})[s], sc, open);
      if (!ps.length) { out[s] = open ? -10 : 0; continue; }
      const v = ps[0].score + sc.restShare * ps.slice(1).reduce((t, x) => t + Math.max(0, x.score), 0);
      out[s] = open ? v : Math.min(10, v);
    }
    return out;
  }
  // Fit to a profile: the sliders' weighted mean of the spoke scores, with the uptime score weighted by the uptime
  // slider (plan 20 §4b); floors are hard limits (profile.floors, uptime's in profile.floors.uptime).
  function fit(spokes, uptimeScore, profile) {
    const p = profile || {}, sl = p.sliders || {}, fl = p.floors || {};
    let num_ = 0, den = 0;
    const below = [];
    for (const s of SPOKES) {
      const w = Number(sl[s]) || 0, v = spokes[s];
      if (v == null) continue;
      num_ += w * v; den += w;
      if (fl[s] != null && fl[s] !== '' && v < Number(fl[s])) below.push({ spoke: s, score: v, floor: Number(fl[s]) });
    }
    const wu = Number(p.uptime) || 0;
    if (uptimeScore != null) {
      num_ += wu * uptimeScore; den += wu;
      if (fl.uptime != null && fl.uptime !== '' && uptimeScore < Number(fl.uptime)) below.push({ spoke: 'uptime', score: uptimeScore, floor: Number(fl.uptime) });
    }
    return { fit: den > 0 ? num_ / den : 0, below, ok: !below.length };
  }
  // The search's score for one build: the open fit against the references, less 2 for each point under a floor.
  function objective(measures, profile, refs, scoring) {
    const up = measures && measures.uptime ? measures.uptime.score : null;
    const f = fit(spokeScores(measures, refs, scoring, true), up, profile);
    const held = fit(spokeScores(measures, refs, scoring, false), up, profile);
    return f.fit - 2 * held.below.reduce((s, x) => s + (x.floor - x.score), 0);
  }
  // One spoke's own climb, for finding what 10 means: survival's number, or the sum of log2(1 + part) of a spoke.
  function spokeObjective(spoke) {
    return m => {
      if (!m) return 0;
      if (spoke === 'survival') return m.survival ? m.survival.value : 0;
      if (spoke === 'uptime') return m.uptime ? m.uptime.score : 0;
      return Object.values((m[spoke] && m[spoke].parts) || {}).reduce((t, p) => t + Math.log2(1 + Math.max(0, p.value)), 0);
    };
  }
  // The best of every spoke and part over a list of measures.
  function bests(list) {
    const out = { survival: 0, parts: {} };
    for (const m of list || []) {
      if (!m) continue;
      if (m.survival && m.survival.value > out.survival) out.survival = m.survival.value;
      for (const s of SPOKES.slice(1)) for (const [k, p] of Object.entries((m[s] && m[s].parts) || {})) {
        const o = (out.parts[s] = out.parts[s] || {});
        if (p.value > (o[k] || 0)) o[k] = p.value;
      }
    }
    return out;
  }
  // Raise bests { game, account } by a build found later (a wider search can beat the quick pass). ownedOnly: the build
  // is the account's (raises both). Returns whether anything moved.
  function raise(bestsBoth, measures, ownedOnly) {
    let moved = false;
    const one = bests([measures]);
    for (const side of ownedOnly ? ['game', 'account'] : ['game']) {
      const b = (bestsBoth[side] = bestsBoth[side] || { survival: 0, parts: {} });
      if (one.survival > (b.survival || 0)) { b.survival = one.survival; moved = true; }
      for (const [s, ps] of Object.entries(one.parts)) for (const [k, v] of Object.entries(ps)) {
        const o = ((b.parts = b.parts || {})[s] = b.parts[s] || {});
        if (v > (o[k] || 0)) { o[k] = v; moved = true; }
      }
    }
    return moved;
  }
  // A build's two scores and fits (game and account).
  function rate(measures, bestsBoth, profile, scoring) {
    const g = spokeScores(measures, (bestsBoth && bestsBoth.game) || {}, scoring), a = spokeScores(measures, (bestsBoth && bestsBoth.account) || {}, scoring);
    const up = measures && measures.uptime ? measures.uptime.score : null;
    return { game: g, account: a, uptime: up, fitGame: fit(g, up, profile), fitAccount: fit(a, up, profile) };
  }

  // ---- The search ----
  // Beam search over a Warframe's build (plan 10 §3.4; as PantheonPlanner.searchWeapon). opts: {
  //   build (the start; filled slots stay), evaluate(build) -> measures (or ctx: measure(ctx, build) is used),
  //   mods, auras, exilus, arcanes: [{ mod, rank }] candidates, shards: [{ colour, stat, tauforged }] choices (default
  //   SHARDS; [] for none), helminth: [ability names] Helminth can give (default none), invigorations: { offense: [keys],
  //   utility: [keys] } (default none),
  //   anchors: { mods: [id], aura: id, exilus: id, arcanes: [id], shards: [{ colour, stat }], helminth: { ability, slot },
  //     invigorations: { offense, utility }, keep: [ability names Helminth must not replace] },
  //   abilities: [the frame's four ability names] (for Helminth slots), room(build) -> capacity left (negative: does not
  //   fit), conflicts(mods) -> [text], profile, refs (bests to climb against), scoring, objective(measures) (replaces the
  //   fit), beam (4), keep (5), shortlist ({ mods: 30, auras: 6, exilus: 6, arcanes: 8, helminth: 12 }) }.
  // Returns { results: [{ build, measures, objective }], evals, pinned }.
  function searchFrame(opts) {
    const o = opts || {}, beamW = o.beam > 0 ? o.beam : 4, keepN = o.keep > 0 ? o.keep : 5, sc = settings(o.scoring);
    const short = Object.assign({ mods: 30, auras: 6, exilus: 6, arcanes: 8, helminth: 12 }, o.shortlist || {});
    const evaluate = o.evaluate || (b => measure(o.ctx, b).measures);
    let evals = 0;
    const run = b => { evals++; try { return evaluate(b); } catch (e) { return null; } };
    const obj = m => (!m ? -Infinity : o.objective ? o.objective(m) : objective(m, o.profile, o.refs || {}, sc));
    const conflicts = o.conflicts || (() => []);
    const fits = b => !(o.room && Number(o.room(b)) < 0) && !conflicts([b.aura, b.exilus].concat(b.mods).filter(Boolean).map(s => s.mod)).length;
    const anchors = o.anchors || {};
    const keepAb = new Set(anchors.keep || []);
    const shardKey = s => s.colour + ':' + s.stat + (s.tauforged ? ':T' : '');
    const keyOf = b => [b.mods.map(idOf).filter(Boolean).sort().join(','), idOf(b.aura) || '', idOf(b.exilus) || '', b.arcanes.map(idOf).filter(Boolean).sort().join(','),
      b.shards.map(shardKey).sort().join(','), b.helminth ? b.helminth.ability + '@' + b.helminth.slot : '', b.invigorations.offense || '', b.invigorations.utility || ''].join('|');

    // The start, with the anchors placed (never removed: the search only fills empty slots).
    const start = copy(o.build);
    const pinned = [];
    const find = (list, id) => (list || []).find(x => idOf(x) === id);
    for (const id of anchors.mods || []) {
      const c = find(o.mods, id) || find(o.exilus, id), at = start.mods.findIndex(x => !x);
      if (c && at >= 0 && !start.mods.some(x => idOf(x) === id)) { start.mods[at] = c; pinned.push(nameOf(c)); }
    }
    if (anchors.aura && find(o.auras, anchors.aura)) { start.aura = find(o.auras, anchors.aura); pinned.push(nameOf(start.aura)); }
    if (anchors.exilus && find(o.exilus, anchors.exilus)) { start.exilus = find(o.exilus, anchors.exilus); pinned.push(nameOf(start.exilus)); }
    for (const id of anchors.arcanes || []) {
      const c = find(o.arcanes, id), at = start.arcanes.findIndex(x => !x);
      if (c && at >= 0 && !start.arcanes.some(x => idOf(x) === id)) { start.arcanes[at] = c; pinned.push(nameOf(c)); }
    }
    for (const s of anchors.shards || []) if (start.shards.length < 5) { start.shards.push(Object.assign({}, s)); pinned.push(s.colour + ' shard'); }
    if (anchors.helminth && anchors.helminth.ability) { start.helminth = Object.assign({}, anchors.helminth); pinned.push(anchors.helminth.ability + ' (Helminth)'); }
    if (anchors.invigorations) for (const k of ['offense', 'utility']) if (anchors.invigorations[k]) start.invigorations[k] = anchors.invigorations[k];
    const baseM = run(start), baseObj = obj(baseM);

    // Candidates in order of what each adds on its own (those adding nothing stay, after the others: an enabler adds
    // only beside another), cut at the shortlist.
    const lone = (list, put, n) => (list || []).map(c => {
      const b = copy(start); if (!put(b, c)) return null;
      if (!fits(b)) return null;
      const m = run(b);
      return m ? { c, gain: obj(m) - baseObj } : null;
    }).filter(x => x && x.gain > -1e-9).sort((a, b) => b.gain - a.gain).slice(0, n).map(x => x.c);
    const modList = start.mods.some(x => !x) ? lone((o.mods || []).filter(c => !start.mods.some(x => idOf(x) === idOf(c))), (b, c) => { b.mods[b.mods.findIndex(x => !x)] = c; return true; }, short.mods) : [];
    const auraList = start.aura ? [] : lone(o.auras, (b, c) => { b.aura = c; return true; }, short.auras);
    const exList = start.exilus ? [] : lone(o.exilus, (b, c) => { b.exilus = c; return true; }, short.exilus);
    const arcList = start.arcanes.some(x => !x) ? lone((o.arcanes || []).filter(c => !start.arcanes.some(x => idOf(x) === idOf(c))), (b, c) => { b.arcanes[b.arcanes.findIndex(x => !x)] = c; return true; }, short.arcanes) : [];
    const shardList = start.shards.length >= 5 ? [] : lone(o.shards == null ? SHARDS : o.shards, (b, c) => { b.shards.push(Object.assign({}, c)); return true; }, 99);
    const abilities = o.abilities || [];
    const helPairs = [];
    if (!start.helminth) for (const ability of o.helminth || []) {
      if (abilities.includes(ability)) continue;
      for (let slot = 1; slot <= 4; slot++) if (abilities[slot - 1] && !keepAb.has(abilities[slot - 1])) helPairs.push({ ability, slot });
    }
    const helList = lone(helPairs, (b, c) => { b.helminth = c; return true; }, short.helminth);
    const invOff = start.invigorations.offense ? [] : lone(((o.invigorations || {}).offense) || [], (b, c) => { b.invigorations.offense = c; return true; }, 99);
    const invUti = start.invigorations.utility ? [] : lone(((o.invigorations || {}).utility) || [], (b, c) => { b.invigorations.utility = c; return true; }, 99);

    // Beam: each step adds one thing to each build in the beam; the best beamW different builds go on.
    const beam0 = { build: start, measures: baseM, objective: baseObj };
    let beam = [beam0];
    const seen = new Map([[keyOf(start), beam0]]);
    for (let step = 0; step < 20; step++) {
      const next = [];
      for (const node of beam) {
        const b = node.build, tries = [];
        const free = b.mods.findIndex(x => !x);
        if (free >= 0) for (const c of modList) if (!b.mods.some(x => idOf(x) === idOf(c))) tries.push(t => { t.mods[free] = c; });
        if (!b.aura) for (const c of auraList) tries.push(t => { t.aura = c; });
        if (!b.exilus) for (const c of exList) if (!b.mods.some(x => idOf(x) === idOf(c))) tries.push(t => { t.exilus = c; });
        const fa = b.arcanes.findIndex(x => !x);
        if (fa >= 0) for (const c of arcList) if (!b.arcanes.some(x => idOf(x) === idOf(c))) tries.push(t => { t.arcanes[fa] = c; });
        if (b.shards.length < 5) for (const c of shardList) tries.push(t => { t.shards.push(Object.assign({}, c)); });
        if (!b.helminth) for (const c of helList) tries.push(t => { t.helminth = c; });
        if (!b.invigorations.offense) for (const c of invOff) tries.push(t => { t.invigorations.offense = c; });
        if (!b.invigorations.utility) for (const c of invUti) tries.push(t => { t.invigorations.utility = c; });
        for (const put of tries) {
          const t = copy(b); put(t);
          const k = keyOf(t);
          if (seen.has(k)) continue;
          if (!fits(t)) { seen.set(k, null); continue; }
          const m = run(t);
          const n2 = { build: t, measures: m, objective: obj(m) };
          n2.improved = n2.objective > node.objective + 1e-9;
          seen.set(k, n2);
          if (n2.improved) next.push(n2);
        }
      }
      if (!next.length) break;
      next.sort((a, b) => b.objective - a.objective);
      beam = next.slice(0, beamW);
    }
    const idsOf = b => new Set(keyOf(b).split(/[|,]/).filter(Boolean));
    const all = [...seen.values()].filter(x => x && (x.improved || x === beam0)).sort((a, b) => b.objective - a.objective || idsOf(a.build).size - idsOf(b.build).size);
    // The best few that differ: a build inside a better one, or one with a thing more that adds nothing, is left out.
    const results = [];
    for (const r of all) {
      if (results.length >= keepN) break;
      const ids = idsOf(r.build);
      if (results.some(x => { const xi = idsOf(x.build); return [...ids].every(i => xi.has(i)) || ([...xi].every(i => ids.has(i)) && r.objective <= x.objective + 1e-9); })) continue;
      results.push(r);
    }
    return { results, evals, pinned };
  }

  // ---- What a suggestion needs that the account lacks (with "everything" on) ----
  // own: { modRank(uniqueName) -> highest rank owned | null, helminth: Set of ability names the Helminth has (or null:
  // not known), shards: [{ colour, tauforged }] owned and not fitted elsewhere (or null: not known) }.
  function missing(build, own) {
    const b = normal(build), o = own || {}, out = [];
    const check = (s, where) => {
      if (!entryOf(s) || !o.modRank) return;
      const have = o.modRank(idOf(s));
      if (have == null) out.push({ where, name: nameOf(s), rank: s.rank, have: null });
      else if (have < s.rank) out.push({ where, name: nameOf(s), rank: s.rank, have });
    };
    b.mods.forEach((s, i) => check(s, 'slot ' + (i + 1)));
    check(b.aura, 'aura'); check(b.exilus, 'Exilus');
    b.arcanes.forEach((s, i) => check(s, 'arcane ' + (i + 1)));
    if (b.helminth && o.helminth && !o.helminth.has(b.helminth.ability)) out.push({ where: 'Helminth', name: b.helminth.ability, rank: null, have: null });
    if (o.shards) {
      const left = o.shards.slice();
      for (const s of b.shards) {
        const i = left.findIndex(x => x.colour === s.colour && (!s.tauforged || x.tauforged));
        if (i >= 0) left.splice(i, 1); else out.push({ where: 'shard', name: (s.tauforged ? 'Tauforged ' : '') + s.colour + ' Archon Shard', rank: null, have: null });
      }
    }
    return out;
  }

  // ---- Words for players (20b sections 1-3; docs/developer/writing-guide.md) ----
  const r1 = v => Math.round(v * 10) / 10;
  // 20b §3: "Swap Ability 2 for Roar (Helminth)", "Needs a +200% Strength invigoration (this week's Helminth)",
  // "Crimson shard: +10% Strength". Returns [lines], the mods first.
  function buildLines(build) {
    const b = normal(build), out = [];
    const mods = b.mods.filter(s => entryOf(s)).map(s => nameOf(s) + (s.rank != null ? ' (rank ' + s.rank + ')' : ''));
    if (entryOf(b.aura)) out.push('Aura: ' + nameOf(b.aura));
    if (entryOf(b.exilus)) out.push('Exilus: ' + nameOf(b.exilus));
    if (mods.length) out.push('Mods: ' + mods.join(', '));
    const arcs = b.arcanes.filter(s => entryOf(s)).map(nameOf);
    if (arcs.length) out.push('Arcanes: ' + arcs.join(', '));
    if (b.helminth) out.push('Swap Ability ' + b.helminth.slot + ' for ' + b.helminth.ability + ' (Helminth)');
    for (const k of ['offense', 'utility']) if (b.invigorations[k]) out.push('Needs a ' + INVIGORATION[k][b.invigorations[k]] + ' invigoration (this week\'s Helminth)');
    for (const s of b.shards) out.push((s.tauforged ? 'Tauforged ' : '') + s.colour + ' shard: ' + ((SHARD_WORDS[s.stat] || [s.stat, s.stat])[s.tauforged ? 1 : 0]));
    return out;
  }
  // The words of one spoke at its score: survival's card word, a kit spoke by its strongest part.
  function spokeWord(spoke, r, detail, bestsSide, sc) {
    if (spoke === 'survival') return detail && detail.survival ? Sv().card(detail.survival).headline || 'Tanky' : 'Tanky';
    const words = { 'Direct and area damage': 'Strong ability damage', 'Holding up at high level': 'Keeps up on Steel Path', 'Weakening enemies': 'Strips armour', 'Weapon buffs': 'Buffs your weapons',
      'Holding enemies still': 'Locks down crowds', Slows: 'Slows enemies', Grouping: 'Pulls enemies together', 'Blind and disarm': 'Blinds enemies', 'Buffs for the squad': 'Buffs the squad',
      'Healing and shields for others': 'Heals the squad', 'Energy for the squad': 'Gives energy', 'Farming and loot': 'Extra loot', Stealth: 'Stealth', 'Moving fast': 'Moves fast', 'Seeing enemies and loot': 'Sees enemies and loot' };
    // A part with a number of its own (damage, enemies held) at 6 / 10 or more names the spoke before a yes / no part.
    const yes = k => (((r.measures[spoke] || {}).parts || {})[k] || {}).unit === 'yes' ? 1 : 0;
    const ranked = partScores(r.measures[spoke], ((bestsSide || {}).parts || {})[spoke], sc, false).sort((a, b) => (b.score - a.score) || (yes(a.key) - yes(b.key)));
    const top = ranked.find(x => !yes(x.key) && x.score >= 6) || ranked[0];
    if (!top) return SPOKE_LABEL[spoke];
    // Area damage: "Strong AoE damage" when the best damage ability reaches several enemies (20b §2).
    if (top.part === 'Direct and area damage' && detail && detail.kit) {
      const hit = detail.kit.abilities.filter(a => a.parts.some(p => p.part === 'Direct and area damage')).sort((a, b) => (b.parts.find(p => p.part === 'Direct and area damage').value) - (a.parts.find(p => p.part === 'Direct and area damage').value))[0];
      if (hit && hit.enemies >= 3) return 'Strong AoE damage';
    }
    return words[top.part] || top.part;
  }
  // 20b §1: up to four words, strongest first (a spoke named only at 6 / 10 or higher; uptime only when very high or
  // low), then what the build needs. r: { measures, game (spoke scores), uptime }; opts: { detail, bests (the game's),
  // scoring, forma, build }. Returns { words, needs, text }.
  function headline(r, opts) {
    const o = opts || {}, sc = settings(o.scoring), g = r.game || {};
    const strong = SPOKES.filter(s => g[s] != null && g[s] >= 6).sort((a, b) => g[b] - g[a]);
    const words = [];
    for (const s of strong) { const w = spokeWord(s, r, o.detail, o.bests, sc); if (!words.includes(w)) words.push(w); }
    const up = r.uptime;
    const runsOn = r.measures && r.measures.uptime && r.measures.uptime.runsOn;
    if (up != null && runsOn !== 'cooldown') { if (up >= 9) words.push('Keeps its abilities up'); else if (up < 4) words.push(runsOn === 'shield' ? 'Needs shield help' : 'Needs energy help'); }
    const shown = words.slice(0, 4);
    const needs = [];
    const b = o.build ? normal(o.build) : null;
    if (b && b.helminth) needs.push('Helminth');
    if (b && (b.invigorations.offense || b.invigorations.utility)) needs.push('an invigoration');
    const f = Number(o.forma) || 0;
    if (f > 0) needs.push(f + ' Forma');
    const text = shown.join(' · ') + (needs.length ? (shown.length ? ' · ' : '') + 'Needs ' + needs.join(', ') : '');
    return { words: shown, needs, text };
  }
  // The cards of a suggestion (20b §2): survival, uptime, the kit's spokes, the build itself and what the scores mean.
  function cards(r, detail, opts) {
    const o = opts || {}, side = o.side === 'account' ? 'account' : 'game';
    return {
      build: buildLines(r.build),
      survival: Sv().card(detail.survival),
      uptime: U().card(detail.uptime),
      kit: AM().card(detail.kit),
      scores: SPOKES.map(s => ({ spoke: s, label: SPOKE_LABEL[s], game: r.game ? r.game[s] : null, account: r.account ? r.account[s] : null })),
      how: ['10 is the best Pantheon found ' + (side === 'account' ? 'on your account' : 'in the game') + '. Each halving below the best costs ' + r1(10 / (settings(o.scoring).doublings || 6)) + ' points.',
        'Survival is the damage the build can take in a minute under fire: effective health, a minute of healing, and the hits shield gating and blocks shrug off at ' + detail.hitDamage + ' damage each, made larger by the time it can\'t be hurt. Survival is compared between builds, not predicted.',
        'Every other spoke counts its strongest part fully and the others at ' + Math.round(settings(o.scoring).restShare * 100) + '%. "Best found", not "best possible": the search is not exhaustive.']
    };
  }

  // ---- Trust: source flags (E2) and sensitivity (E1), as the weapon planner has them ----
  // What a Warframe suggestion rests on, as PantheonPlanner sources: DE's export (base stats, mod and arcane text), the
  // wiki (ability table, armour, shields, Overguard), hand rules (the sustain kit list, ability rules, channelled
  // drains) and the judgements (every event rate used, the hit damage, the crowd density).
  function sourcesOf(detail, scoring) {
    const sc = settings(scoring), Ub = Object.assign({}, U().BASELINE, sc.rates), Mb = Object.assign({}, AM().BASELINE, sc.rates), Sb = Object.assign({}, Sv().BASELINE, sc.rates);
    const out = [
      { kind: 'export', what: 'base health, shields, armour and energy (ExportWarframes)' },
      { kind: 'export', what: 'mod and arcane text (ExportUpgrades, ExportRelicArcane)' },
      { kind: 'wiki', what: 'ability numbers at rank 3', page: 'Module:Ability/data' },
      { kind: 'wiki', what: 'armour, shield gating and Overguard rules', page: 'Armor; Shield; Overguard' },
      { kind: 'rule', what: 'energy and healing from passives and abilities (hand list)', page: 'sustain-kit.js' },
      { kind: 'rule', what: 'ability caps and conditions (hand rules)', page: 'ability-rules.js' },
      { kind: 'judgement', what: Ub.killsPerMinute + ' kills, ' + Ub.energyOrbsPerMinute + ' Energy Orbs and ' + Ub.healthOrbsPerMinute + ' Health Orbs a minute' },
      { kind: 'judgement', what: 'abilities cast every ' + r1(60 / (Ub.castsPerMinute || 6)) + ' s unless kept up' },
      { kind: 'judgement', what: Sb.hitsPerSecond + ' enemy hits a second, ' + sc.hitDamage + ' damage each' },
      { kind: 'judgement', what: Mb.enemiesPerSquareMetre + ' enemies a square metre, at most ' + Mb.crowdCap + ' reached' }
    ];
    if (detail && detail.capped) out.push({ kind: 'judgement', what: 'damage reduction counted up to ' + Math.round(detail.reductionCap * 100) + '% (this build reaches more; 100% would make it endless on paper)' });
    if (detail && detail.uptime && detail.uptime.runsOn === 'energy' && detail.uptime.needs.some(x => x.how === 'channelled')) out.push({ kind: 'rule', what: 'channelled drains (hand list)', page: 'uptime.js CHANNEL_DRAIN' });
    return P().mergeSources(out);
  }
  // The guessed settings a suggestion is re-scored with, at half and double (11c E1). where: 'rates' (scoring.rates) or
  // 'scoring'. applies(c): c { squad, runsOn }.
  const GUESSES = [
    { id: 'rates.killsPerMinute', where: 'rates', key: 'killsPerMinute', base: () => U().BASELINE.killsPerMinute, plain: ['if you kill less', 'if you kill more'], label: 'kills a minute', min: 1, max: 300 },
    { id: 'rates.energyOrbsPerMinute', where: 'rates', key: 'energyOrbsPerMinute', base: () => U().BASELINE.energyOrbsPerMinute, plain: ['with fewer Energy Orbs', 'with more Energy Orbs'], label: 'Energy Orbs a minute', min: 0.25, max: 30 },
    { id: 'rates.castsPerMinute', where: 'rates', key: 'castsPerMinute', base: () => U().BASELINE.castsPerMinute, plain: ['if you cast less often', 'if you cast more often'], label: 'casts a minute', min: 1, max: 60 },
    { id: 'rates.hitsPerSecond', where: 'rates', key: 'hitsPerSecond', base: () => Sv().BASELINE.hitsPerSecond, plain: ['if enemies hit you less', 'if enemies hit you more'], label: 'enemy hits a second', min: 0.25, max: 20 },
    { id: 'rates.enemiesPerSquareMetre', where: 'rates', key: 'enemiesPerSquareMetre', base: () => AM().BASELINE.enemiesPerSquareMetre, plain: ['if enemies are more spread out', 'if enemies are packed closer'], label: 'enemies a square metre', min: 0.002, max: 0.5 },
    { id: 'hitDamage', where: 'scoring', key: 'hitDamage', base: () => BASELINE.hitDamage, plain: ['if enemy hits are weaker', 'if enemy hits are stronger'], label: 'damage of one enemy hit', min: 1, max: 100000 }
  ];
  function sensitivityVariants(scoring) {
    const sc = settings(scoring), variants = [];
    for (const g of GUESSES) {
      const v0 = Number(g.where === 'rates' ? (sc.rates[g.key] != null ? sc.rates[g.key] : g.base()) : sc[g.key]);
      if (!(v0 > 0)) continue;
      for (const [dir, k] of [['half', 0.5], ['double', 2]]) {
        const v = Math.max(g.min, Math.min(g.max, v0 * k));
        if (Math.abs(v - v0) < 1e-12) continue;
        const s2 = JSON.parse(JSON.stringify(sc));
        if (g.where === 'rates') s2.rates[g.key] = v; else s2[g.key] = v;
        variants.push({ id: g.id, label: g.label, dir, from: v0, to: v, text: g.label + ' ' + r1(v0 * 1000) / 1000 + ' → ' + r1(v * 1000) / 1000, plain: g.plain[dir === 'half' ? 0 : 1], scoring: s2 });
      }
    }
    return { variants };
  }
  // Whether the order of the top suggestions holds when each guess moves: every suggestion measured again with the
  // moved setting (no new search), rated against the same bests. list: [{ build, ctx }] in the shown order.
  // Returns PantheonPlanner.sensitivity's { steady, cards } plus the variants' texts.
  function sensitivity(list, bestsBoth, profile, scoring, side) {
    const fitOf = r => (side === 'account' ? r.fitAccount : r.fitGame);
    const base = (list || []).map(x => { const r = rate(measure(Object.assign({}, x.ctx, { scoring }), x.build).measures, bestsBoth, profile, scoring); return { ok: fitOf(r).ok, fit: fitOf(r).fit }; });
    const vs = sensitivityVariants(scoring).variants.map(v => ({ id: v.id, dir: v.dir, text: v.text, plain: v.plain,
      fits: (list || []).map(x => { const r = rate(measure(Object.assign({}, x.ctx, { scoring: v.scoring }), x.build).measures, bestsBoth, profile, v.scoring); return { ok: fitOf(r).ok, fit: fitOf(r).fit }; }) }));
    const out = P().sensitivity(base, vs);
    out.variants = vs.map(v => ({ id: v.id, dir: v.dir, text: v.text, plain: v.plain }));
    return out;
  }

  // Plan 23, the last open point (s50): a Warframe with another body (Sevagoth and his Shadow) gets one fit from the
  // two. Each body's own fit counts for the share of the time it is played: `share` is the percent of the time spent
  // as the other body (split evenly when there are several). A minimum either body misses is carried over, with the
  // body's name on the other body's, unless that body is not played at all.
  function weighBodies(mainFit, bodies, share) {
    const list = (bodies || []).filter(b => b && b.fit), main = mainFit || { fit: 0, below: [] };
    const s = list.length ? Math.max(0, Math.min(100, Number(share) || 0)) / 100 : 0;
    let other = 0;
    const below = (main.below || []).slice();
    for (const b of list) {
      other += (Number(b.fit.fit) || 0) / list.length;
      if (s > 0) for (const x of b.fit.below || []) below.push(Object.assign({}, x, { body: b.name || '' }));
    }
    return { fit: (Number(main.fit) || 0) * (1 - s) + other * s, share: s * 100, below, ok: !below.length };
  }
  // (Wave E round 4, A14: the owner's rule, 2026-12-18: "real play time per body where the game says, else half and
  // half".) Where the game sets how long the other body lasts, the share comes from that rule; elsewhere it is 50%.
  //   Sevagoth: the Shadow is out until the Death Well is empty. The Exalted Shadow page (read 2026-12-18): it can be
  //     released above 75%, drains 1% a second while out, and each enemy Sevagoth's abilities touch that is killed adds
  //     5%. So with k kills a second: 75 / (5 k) s as Sevagoth to fill it, 75 / (1 - 5 k) s as the Shadow (for ever at
  //     k >= 0.2). The kill rate is the one number the game does not give: BODY_KILLS_PER_SECOND (0.1, a judgement:
  //     half the time as each), and assumed: kills as the Shadow fill the well at the same rate.
  //   Sirius & Orion: the page gives no meter, duration or cooldown on either son: half and half.
  // The player's own number in the box still wins.
  const BODY_KILLS_PER_SECOND = 0.1;
  const BODY_RULES = { Sevagoth: { body: "Sevagoth's Shadow", readyAt: 75, drainPerSecond: 1, fillPerKill: 5, source: 'WARFRAME Wiki: Exalted Shadow' } };
  function bodyShare(frame, opts) {
    const o = opts || {}, r = BODY_RULES[String(frame || '').replace(/ Prime$/, '')];
    if (!r) return { share: 50, from: 'even', how: 'half and half: the game sets no time for either body' };
    const k = o.killsPerSecond > 0 ? Number(o.killsPerSecond) : BODY_KILLS_PER_SECOND;
    const fill = r.readyAt / (r.fillPerKill * k), net = r.drainPerSecond - r.fillPerKill * k, out = net > 0 ? r.readyAt / net : Infinity;
    const share = out === Infinity ? 100 : out / (fill + out) * 100;
    return { share, from: 'game', fillSeconds: fill, outSeconds: out, killsPerSecond: k, source: r.source,
      how: 'the Death Well fills in ' + Math.round(fill) + ' s and the Shadow lasts ' + (out === Infinity ? 'as long as you keep killing' : Math.round(out) + ' s') + ' at ' + k + ' kills a second (the kill rate is a judgement)' };
  }
  const api = { SHARD_WORDS, SPOKES, SPOKE_LABEL, BASELINE, SHARDS, INVIGORATION, GUESSES, BODY_RULES, BODY_KILLS_PER_SECOND, bodyShare, baseline, emptyBuild, normal, measure, allOn, partScores, spokeScores, fit, objective, spokeObjective, bests, raise, rate, weighBodies,
    searchFrame, missing, buildLines, headline, cards, sourcesOf, sensitivityVariants, sensitivity };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonFramePlanner = api;
})(typeof window !== 'undefined' ? window : globalThis);
