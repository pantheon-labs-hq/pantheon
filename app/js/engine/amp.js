// Pantheon engine: the Operator's Amp (session s52, the large gaps). Pure functions.
// An Amp is a prism (its main fire), a scaffold (its alt fire) and a brace. The numbers are each part's own attacks
// as the WARFRAME Wiki lists them (app/data/wiki/abilities.json "amps", from Module:Weapons/data/modular: damage by
// type, critical chance and multiplier, status chance, fire rate, multishot). A whole Amp (the Mote Amp, the
// Sirocco) is one entry with its attacks.
// (s54) The brace is counted: what each of the seven gives is in BRACES below (the wiki's Amp page), checked on five
// Amps in the game, 2026-11-30.
// (s58, roadmap [25]) Amp and Operator arcanes are numbers now (arcaneSum: each waits on something in a mission, so
// they count only when switched on), each shot's energy (the wiki's AmmoCost) gives how long an Amp fires before it
// runs dry and its damage a second over a whole cycle (sustained), and versusEnemy puts an attack through the weapon
// engine's armour and weakness maths. Still not counted: Focus ways that wait on a mission (Void Strike and the rest),
// ammo efficiency, the Operator's own abilities. An Amp takes no mods.
'use strict';

(function (global) {
  // One attack worked out: the hit (every type added, times multishot), the average hit with critical hits counted
  // (hit x (1 + chance x (multiplier - 1))), and that times the fire rate as damage a second while it fires.
  function attack(a) {
    const types = Object.entries((a && a.damage) || {}).map(([type, value]) => ({ type, value: Number(value) || 0 })).filter(t => t.value > 0);
    const per = types.reduce((n, t) => n + t.value, 0), multishot = Number(a && a.multishot) > 0 ? Number(a.multishot) : 1;
    const cc = Number(a && a.critChance) || 0, cm = Number(a && a.critMultiplier) || 1, rate = Number(a && a.fireRate) || 0;
    const hit = per * multishot, average = hit * (1 + cc * (cm - 1));
    // (s58) ammoCost: the energy one shot takes (the wiki's AmmoCost); an explosion or fragments that come with a shot
    // list none (the shot's own cost pays for them). burstCount: shots in one burst, shown only.
    const cost = Number(a && a.ammoCost) > 0 ? Number(a.ammoCost) : null;
    return { name: (a && a.name) || 'Attack', types, perShot: per, multishot, hit, critChance: cc, critMultiplier: cm, statusChance: Number(a && a.statusChance) || 0, fireRate: rate, average, dps: average * rate,
      area: (a && a.shotType) === 'AoE', shotType: (a && a.shotType) || '', ammoCost: cost, burstCount: Number(a && a.burstCount) || null, range: a && a.range != null ? Number(a.range) : null };
  }
  // (s54) What a brace gives the Amp (the wiki's Amp page). Energy and recharge go to the whole Amp. Critical and
  // status chance are added, as points, to the attacks that are not an explosion: in the game a Klamora Prism with a
  // Certus Brace lists 58% critical chance (its own 38%) and a Klebrik Scaffold with a Lohrin Brace 28% and 26% (16%
  // and 14%), while a Propa Scaffold's explosion keeps its 30% under a Certus Brace and a Granmu Prism's its 26% and
  // 12% under a Lohrin Brace. A Clapkra Brace: 140 energy; an Anspatha Brace: 120 energy and 45 a second.
  const BRACES = {
    'Clapkra Brace': { energy: 40 }, 'Juttni Brace': { rechargeDelay: -1 }, 'Lohrin Brace': { critChance: 0.12, statusChance: 0.12 },
    'Anspatha Brace': { energy: 20, rechargeRate: 15 }, 'Suo Brace': { energy: 100, rechargeDelay: 2 }, 'Plaga Brace': { energy: -20, rechargeDelay: -1.5 },
    'Certus Brace': { critChance: 0.2 }
  };
  const braceOf = name => BRACES[name] || BRACES[String(name || '').replace(/ Brace$/, '') + ' Brace'] || null;
  // The braces by name with what each gives in words: [{ name, words }].
  function braces() {
    const sign = (v, unit) => (v > 0 ? '+' : '\u2212') + Math.abs(v) + unit;
    return Object.keys(BRACES).sort().map(name => { const b = BRACES[name], w = [];
      if (b.energy) w.push(sign(b.energy, ' energy')); if (b.rechargeRate) w.push(sign(b.rechargeRate, ' energy a second')); if (b.rechargeDelay) w.push(sign(b.rechargeDelay, ' s before it recharges'));
      if (b.critChance) w.push(sign(Math.round(b.critChance * 100), '% critical chance')); if (b.statusChance) w.push(sign(Math.round(b.statusChance * 100), '% status chance'));
      return { name, words: w.join(', ') }; });
  }
  // The parts by kind, names in order: { prisms, scaffolds, whole }.
  function parts(amps) {
    const out = { prisms: [], scaffolds: [], whole: [] };
    for (const [name, p] of Object.entries(amps || {})) {
      if (!p || !Array.isArray(p.attacks)) continue;
      (p.part === 'prism' ? out.prisms : p.part === 'scaffold' ? out.scaffolds : out.whole).push(name);
    }
    for (const k of Object.keys(out)) out[k].sort((a, b) => a.localeCompare(b));
    return out;
  }
  // One part's numbers: { name, part, attacks: [attack()], energy, rechargeDelay, rechargeRate, trigger } or null.
  // brace (optional): a brace's name; what it gives is added (a whole Amp has no brace).
  // sum (optional, s54): what the Tektolyst Artifact's mods and the Focus ways add up to (operatorSum): shares of one.
  // Read on the artifact's upgrade screen in the game, 2026-11-30: Amp damage is its own times one plus the percents
  // added together (600 with +60% and five schools' +50%: 1,410 beside 750 with none); critical chance is multiplied
  // after the brace (58% x 1.6 = 92.8%; an explosion's 30% x 1.6 = 48%); critical damage is multiplied (2.4 x 1.1).
  // Status chance, multishot, fire rate, energy and recharge are taken the same way and were not read in the game.
  function part(amps, name, brace, sum) {
    const p = amps && name ? amps[name] : null;
    if (!p || !Array.isArray(p.attacks)) return null;
    const b = (p.part === 'prism' || p.part === 'scaffold') && brace ? braceOf(brace) : null, s = sum || {}, of = k => Number(s[k]) || 0;
    const plus = (v, k, pct) => (v == null ? null : Math.max(0, (Number(v) + ((b && b[k]) || 0)) * (1 + (pct ? of(pct) : 0))));
    const raised = a => (b && (b.critChance || b.statusChance) && a && a.shotType !== 'AoE' ? Object.assign({}, a, { critChance: (Number(a.critChance) || 0) + (b.critChance || 0), statusChance: (Number(a.statusChance) || 0) + (b.statusChance || 0) }) : a);
    const tuned = a => { if (!sum || !a) return a; const dmg = {}; for (const [t, v] of Object.entries(convert(a.damage, s.convert))) dmg[t] = (Number(v) || 0) * (1 + of('ampDamage'));
      return Object.assign({}, a, { damage: dmg, critChance: (Number(a.critChance) || 0) * (1 + of('ampCrit')), critMultiplier: (Number(a.critMultiplier) || 1) * (1 + of('ampCritDamage')),
        statusChance: (Number(a.statusChance) || 0) * (1 + of('ampStatus')), multishot: (Number(a.multishot) > 0 ? Number(a.multishot) : 1) * (1 + of('ampMultishot')), fireRate: (Number(a.fireRate) || 0) * (1 + of('ampFireRate')) }); };
    const out = { name, part: p.part || 'whole', id: p.id || '', attacks: p.attacks.map(a => attack(tuned(raised(a)))), energy: plus(p.energy, 'energy', 'ampEnergy'), rechargeDelay: plus(p.rechargeDelay, 'rechargeDelay'),
      rechargeRate: plus(p.rechargeRate, 'rechargeRate', 'ampRegen'), trigger: p.trigger || '' };
    // (s58) An attack with no cost of its own comes with the shot before it that has one (a scaffold's explosion with
    // its direct hit), so it shares that shot's cost; then how long the Amp fires from full and its damage a second
    // over a whole cycle (empty it, wait, fill it again).
    let cost = null;
    for (const a of out.attacks) { if (a.ammoCost != null) cost = a.ammoCost; a.shotCost = cost; Object.assign(a, sustained(a, out)); }
    return out;
  }
  // (s58) Void damage turned into another type (Virtuos Forge, Spike, Surge, Trojan: "Converts 98% Void Damage to Heat
  // Damage"). list: [{ from, to, share }]. Two at once from the same type share what there is (never more than all of
  // it); how the game splits two is not known, so it is shared in proportion.
  function convert(damage, list) {
    const out = Object.assign({}, damage || {});
    const by = {};
    for (const c of list || []) if (c && c.from && c.to && c.share > 0) (by[c.from] = by[c.from] || []).push(c);
    for (const [from, cs] of Object.entries(by)) {
      const have = Number(out[from]) || 0;
      if (!have) continue;
      const total = cs.reduce((n, c) => n + c.share, 0), scale = total > 1 ? 1 / total : 1;
      for (const c of cs) out[c.to] = (Number(out[c.to]) || 0) + have * c.share * scale;
      out[from] = have * (1 - Math.min(1, total));
      if (out[from] <= 1e-9) delete out[from];
    }
    return out;
  }
  // (s58) How long an attack fires from full energy and what it does a second over a cycle: fire until empty, wait the
  // recharge delay, fill again at the recharge rate. Pantheon's estimate: the game may start refilling as soon as the
  // delay passes even while energy is left, and how a burst Amp spends its energy (per shot or per burst) is not read
  // in the game. Returns { secondsFiring, cycle, sustainedDps } (nulls when the shot's cost or the energy is unknown).
  function sustained(a, p) {
    const cost = Number(a && a.shotCost) || 0, rate = Number(a && a.fireRate) || 0, energy = Number(p && p.energy) || 0, regen = Number(p && p.rechargeRate) || 0;
    if (!(cost > 0 && rate > 0 && energy > 0)) return { secondsFiring: null, cycle: null, sustainedDps: null };
    const firing = energy / (cost * rate);
    const refill = regen > 0 ? (Number(p.rechargeDelay) || 0) + energy / regen : Infinity;
    const cycle = firing + refill;
    return { secondsFiring: firing, cycle: isFinite(cycle) ? cycle : null, sustainedDps: isFinite(cycle) ? a.dps * firing / cycle : null };
  }

  // ---- (s58, roadmap [25]) The Amp and Operator arcanes as numbers ----
  // Each arcane waits on something in a mission ("On Headshot", "On Void Sling", "On Energy Depleted"), so none is in
  // the game's Arsenal numbers: they count only when switched on, as if each had just triggered (a chance to trigger
  // is taken as having triggered: it says so). Read from the arcane's own words at the rank given: DE's game data
  // (levelStats) when it has the arcane, else the wiki's top-rank description (Module:Arcane/data).
  // A percent on the Amp is taken like the Tektolyst Artifact's mods (added to theirs, then multiplying the Amp's own);
  // that is how the artifact was read in the game, and the arcanes were not read there.
  const AN = '(\\d+(?:\\.\\d+)?)';
  const ARCANE_LINES = [
    [new RegExp('\\+' + AN + '% Damage to Amps', 'i'), 'ampDamage', 'pct'], [new RegExp('\\+' + AN + '% Damage', 'i'), 'ampDamage', 'pct'],
    [new RegExp('\\+?' + AN + '% (?:Amp )?Critical Chance', 'i'), 'ampCrit', 'pct'],
    [new RegExp('\\+' + AN + '% (?:Amp )?Critical Damage', 'i'), 'ampCritDamage', 'pct'],
    [new RegExp('\\+' + AN + '% (?:Amp )?Status Chance', 'i'), 'ampStatus', 'pct'],
    [new RegExp('\\+' + AN + '% (?:Amp )?Fire Rate', 'i'), 'ampFireRate', 'pct'],
    [new RegExp('\\+' + AN + '% Amp Energy Regeneration', 'i'), 'ampRegen', 'pct'],
    [new RegExp('\\+' + AN + '% Sprint Speed', 'i'), 'opSprint', 'pct'],
    [new RegExp('\\+' + AN + ' Health$', 'i'), 'opHealthFlat', 'flat'],
    [new RegExp('\\+' + AN + ' Armor$', 'i'), 'opArmorFlat', 'flat']
  ];
  const CONVERTS = new RegExp('Converts ' + AN + '% Void Damage to (\\w+) Damage', 'i');
  // One arcane's words (a string or lines) into { effects: [{ key, value, kind, words }], convert: [{ from, to, share }],
  // chance (the share of the time it triggers, when it says "N% chance"), trigger ("On Headshot"), words (left over) }.
  function arcaneEffects(text) {
    const all = plainLine([].concat(text || []).join(' ')), out = { effects: [], convert: [], chance: null, trigger: '', words: [] };
    const t = /^((?:On|While) [^:]+):\s*/i.exec(all);
    if (t) out.trigger = t[1];
    const body = t ? all.slice(t[0].length) : all;
    const ch = new RegExp(N + '% chance (?:for|to)', 'i').exec(body);
    if (ch) out.chance = Math.min(1, Number(ch[1]) / 100);
    const c = CONVERTS.exec(body);
    if (c) { out.convert.push({ from: 'Void', to: c[2][0].toUpperCase() + c[2].slice(1).toLowerCase(), share: Number(c[1]) / 100 }); return out; }
    // Only the first stat named is taken, and only when the rest of the line is a time ("for 8s"): a line that goes on
    // (stacks, a heal, a cooldown that matters) is kept in words.
    const lead = body.replace(new RegExp('^' + AN + '% chance (?:for|to)\\s*', 'i'), '').replace(/\.?\s*(?:Cooldown:?\s*\d+(?:\.\d+)?s\.?)?$/i, '').replace(/\s+for \d+(?:\.\d+)?s$/i, '');
    for (const [rx, key, kind] of ARCANE_LINES) {
      const anchored = new RegExp('^' + rx.source + '$', 'i'), m = anchored.exec(lead);
      if (m) { out.effects.push({ key, value: Number(m[1]) / (kind === 'pct' ? 100 : 1), kind, words: body }); return out; }
    }
    out.words.push(body);
    return out;
  }
  // The arcanes fitted, added up. picks: [{ name, lines (its words at the rank fitted), rank }]. on: count what waits on
  // a trigger (else it is listed with the words). A conversion "On Hit" acts on every hit, so it always counts.
  // Returns { sum (the keys part() and operatorStats() read, plus convert), counted: [{ from, words, what }],
  //   words: [{ from, words }], waiting (how many were left out for not being switched on) } as operatorSum does.
  const ARCANE_KEY_WORDS = { ampDamage: 'Amp damage', ampCrit: 'Amp critical chance', ampCritDamage: 'Amp critical damage', ampStatus: 'Amp status chance', ampFireRate: 'Amp fire rate',
    ampRegen: 'Amp energy coming back', opSprint: 'Operator sprint speed', opHealthFlat: 'Operator health', opArmorFlat: 'Operator armour' };
  function arcaneSum(picks, on) {
    const sum = {}, counted = [], words = [];
    let waiting = 0;
    const said = e => '+' + (Math.round(e.value * (e.kind === 'pct' ? 10000 : 100)) / 100) + (e.kind === 'pct' ? '%' : '') + (ARCANE_KEY_WORDS[e.key] ? ' ' + ARCANE_KEY_WORDS[e.key] : '');
    for (const p of picks || []) {
      if (!p || !p.name) continue;
      const e = arcaneEffects(p.lines);
      const trig = e.trigger ? e.trigger.toLowerCase() : '';
      const when = trig === 'on hit' ? 'on every hit' : (trig + (e.chance != null && e.chance < 1 ? (trig ? ', ' : '') + 'a ' + Math.round(e.chance * 100) + '% chance, taken as triggered' : '')).trim();
      if (!on && e.effects.length) { waiting += e.effects.length; for (const x of e.effects) words.push({ from: p.name, words: x.words + ' (counted when the arcanes are switched on)' }); e.effects = []; }
      for (const x of e.effects) { sum[x.key] = (sum[x.key] || 0) + x.value; counted.push({ from: p.name, words: x.words, what: said(x) + (when ? ' (' + when + ')' : '') }); }
      for (const x of e.convert) { (sum.convert = sum.convert || []).push(x); counted.push({ from: p.name, words: 'Converts ' + Math.round(x.share * 100) + '% Void Damage to ' + x.to + ' Damage', what: Math.round(x.share * 100) + '% of Void as ' + x.to + (when ? ' (' + when + ')' : '') }); }
      for (const w of e.words) words.push({ from: p.name, words: w });
    }
    return { sum, counted, words, waiting };
  }
  // Two sums added together (the artifact's and Focus's, and the arcanes'): shares and flat amounts add; conversions join.
  function addSums(...sums) {
    const out = {};
    for (const s of sums) for (const [k, v] of Object.entries(s || {})) {
      if (k === 'convert') out.convert = (out.convert || []).concat(v || []); else out[k] = (out[k] || 0) + (Number(v) || 0);
    }
    return out;
  }
  // (s58) One worked-out attack against an enemy, through the weapon engine's own maths (PantheonWeapon.versusTarget:
  // weaknesses from the wiki's damage-type table, armour, shields first). W: PantheonWeapon; target: scaleEnemy();
  // damageTypes: the wiki's table. Returns versusTarget's { healthDps, shieldDps, ttk, perShotToHealth, armorFactor }.
  // No status damage, no headshots, no falloff; an explosion is taken as hitting the one enemy.
  function versusEnemy(a, target, damageTypes, W, strip) {
    if (!a || !target || !W || typeof W.versusTarget !== 'function') return null;
    const perType = {};
    for (const t of a.types || []) perType[t.type] = t.value;
    const result = { perType, multishot: a.multishot || 1, avgCrit: 1 + (a.critChance || 0) * ((a.critMultiplier || 1) - 1), fireRate: a.fireRate || 0, factions: {} };
    return W.versusTarget(result, target, damageTypes, strip || 0);
  }

  // ---- (s54) The Tektolyst Artifact's mods and the Focus ways ----
  // An artifact (one a Focus school: the Thara is Madurai's) takes five mods and one arcane. Its mods take no
  // capacity and act on the Amp and the Operator. Each mod belongs to a school, which the game shows on its card and
  // the game data does not have: SCHOOL_OF is the wiki's Antique Mods page. A mod may say "for each Mod from a unique
  // School" (how many different schools the five mods come from, its own counted: five schools gave +50% on a +10%
  // line in the game) or "for each <school> School Mod" (how many of the fitted mods are of that school).
  const SCHOOLS = ['Madurai', 'Vazarin', 'Naramon', 'Unairu', 'Zenurik'];
  const SCHOOL_OF = {
    'Ubri-Kaneph': 'Madurai', 'Sil-Tabol': 'Madurai', 'Hayan-Dabor': 'Madurai', 'Vikla-Safor': 'Madurai',
    'Metem-Erun': 'Naramon', 'Omn-Evi': 'Naramon', 'Evir-Ti': 'Naramon', 'Hok-Kaal': 'Naramon',
    'Empazu-Shol': 'Zenurik', 'Vik-Anam': 'Zenurik', 'Esti Vel-Ikha': 'Zenurik', 'Sey-Taph': 'Zenurik',
    'Metem-Hakh': 'Vazarin', 'Da-Ren': 'Vazarin', 'Lorun-Tash': 'Vazarin', 'Yar Dal': 'Vazarin',
    'Lashta-Vak': 'Unairu', 'Kaal-zidi': 'Unairu', 'Talsek-An': 'Unairu', 'Ulashta-Shol': 'Unairu'
  };
  // The artifact's five arcanes at their top rank (the wiki's arcane table; the game data does not list them). Each
  // waits on something in a mission, so none is in the numbers.
  const ARTIFACT_ARCANES = {
    'Zid-An Asheir': '6% status chance for all Warframe weapons for each enemy hit with Tauron Strike, up to 300%, for 30s. +18% Tauron Strike Initial Charge.',
    'Zid-An Haras': '48% Warframe ammo efficiency for 30s after a Tauron Strike. +18% Amp ammo efficiency.',
    'Zid-An Osbok': 'Void Sling strips 30% of enemy Overguard. When Overguard is stripped: +3.0x Amp critical damage for 15s.',
    'Zid-An Sek-Eel': 'Invisible for 30s after a Tauron Strike. +9% Tauron Strike charge rate.',
    'Zid-An Uskos': 'On an Operator or Tauron Strike kill: 2.4% Heat damage on the secondary weapon for the mission, up to 250%.'
  };
  // Which arcane a game id is (the wiki's arcane table gives each one's id; the tail is enough).
  const ARTIFACT_ARCANE_ID = { StatusChanceOnUltimateHit: 'Zid-An Asheir', AmmoEfficencyDuringUltimate: 'Zid-An Haras', VoidSlingsOverguardStrip: 'Zid-An Osbok', UltimateInvisibilty: 'Zid-An Sek-Eel', HeatStatusProcOnUltimateKill: 'Zid-An Uskos' };
  // One of the account's artifact configs as the Operator tab holds it. gear: the account's summary.operator;
  // list: artifactMods(); school: whose artifact; config (optional): which config, else the one that school's
  // loadout uses, else its first. Returns { school, config, artifactMods: [five names], artifactArcane, ranks:
  // { name: rank } }, or null when the account has no fitted config for that school.
  function artifactFromAccount(gear, list, school, config) {
    const a = ((gear && gear.artifacts) || []).find(x => x && x.school === school);
    if (!a || !(a.configs || []).length) return null;
    const want = config != null ? config : (gear.artifactConfig || {})[school];
    const c = a.configs.find(x => x.config === want) || (config != null ? null : a.configs[0]);
    if (!c) return null;
    const byId = new Map((list || []).map(x => [x.id, x])), ranks = {}, names = ['', '', '', '', ''], later = [];
    // (s57) A mod goes in its own slot (`at`, from the account); one without a known slot takes the first free one.
    for (const s of c.mods || []) {
      const m = s && byId.get(s.type);
      if (!m || names.includes(m.name) || later.some(x => x.m === m)) continue;
      ranks[m.name] = Math.max(0, Math.min(m.maxRank, Number(s.rank) || 0));
      if (Number.isInteger(s.at) && s.at >= 0 && s.at < 5 && !names[s.at]) names[s.at] = m.name; else later.push({ m });
    }
    for (const x of later) { const free = names.indexOf(''); if (free >= 0) names[free] = x.m.name; }
    return { school, config: c.config, artifactMods: names, artifactArcane: (c.arcane && ARTIFACT_ARCANE_ID[String(c.arcane.type).split('/').pop()]) || '', ranks };
  }
  // The rank you hold a mod at: the highest among the account's artifact configs, else its top rank.
  function artifactRank(gear, mod) {
    let best = -1;
    for (const a of (gear && gear.artifacts) || []) for (const c of a.configs || []) for (const s of c.mods || []) if (s && s.type === mod.id) best = Math.max(best, Number(s.rank) || 0);
    return best < 0 ? mod.maxRank : Math.min(mod.maxRank, best);
  }
  // The Operator's own numbers with nothing fitted (the artifact's upgrade screen with an empty config, 2026-11-30).
  const OPERATOR_BASE = { health: 350, shields: 350, armor: 75, sprint: 1 };
  const plainLine = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  const N = '(\\d+(?:\\.\\d+)?)';
  // A mod's or a way's line that Pantheon can count: [pattern, the sums it feeds, 'pct' (a share) or 'flat'].
  const LINES = [
    [new RegExp('^\\+' + N + '% Damage to Amps'), ['ampDamage'], 'pct'], [new RegExp('^\\+' + N + '% Amp Status Chance'), ['ampStatus'], 'pct'],
    [new RegExp('^\\+' + N + '% Amp Multishot'), ['ampMultishot'], 'pct'], [new RegExp('^\\+' + N + '% Amp Fire Rate'), ['ampFireRate'], 'pct'],
    [new RegExp('^\\+' + N + '% Amp Critical Chance'), ['ampCrit'], 'pct'], [new RegExp('^\\+' + N + '% Maximum Amp Energy'), ['ampEnergy'], 'pct'],
    [new RegExp('^\\+' + N + '% Operator Health & Shields'), ['opHealth', 'opShields'], 'pct'], [new RegExp('^\\+' + N + ' Operator Health$'), ['opHealthFlat'], 'flat'],
    [new RegExp('^\\+' + N + ' Operator Shields'), ['opShieldsFlat'], 'flat'], [new RegExp('^\\+' + N + ' Operator Armor'), ['opArmorFlat'], 'flat'],
    [new RegExp('^\\+' + N + '% Tauron Strike Initial Charge'), ['initialCharge'], 'pct'], [new RegExp('^Increase Operator Sprint Speed by \\+' + N + '%'), ['opSprint'], 'pct'],
    // Focus ways, in the game data's words.
    [new RegExp('^Physical Damage and Operator Damage increased by ' + N + '%'), ['ampDamage'], 'pct'], [new RegExp('^Increase Energy for Amps and Void Beam by ' + N + '%'), ['ampEnergy'], 'pct'],
    [new RegExp('^Increase Energy Regeneration Rate for Amps and Void Beam by ' + N + '%'), ['ampRegen'], 'pct'], [new RegExp('^Increases Operator Health and Armor by ' + N + '%'), ['opHealth', 'opArmor'], 'pct'],
    [new RegExp('^Increases Operator Armor by ' + N + '%'), ['opArmor'], 'pct'], [new RegExp('^Increases Armor for Warframe and Operator by ' + N), ['opArmorFlat'], 'flat'],
    [new RegExp('^Increases Operator Movement Speed by ' + N + '%'), ['opSprint'], 'pct']
  ];
  const EACH_UNIQUE = new RegExp('^\\+' + N + '(%|m)? bonus for each Mod from a unique School'), EACH_SCHOOL = new RegExp('^\\+' + N + ' bonus for each (\\w+) School Mod');
  const EACH_NAMED = [[new RegExp('^\\+' + N + '% Amp Critical Damage for each (\\w+) School Mod'), 'ampCritDamage'], [new RegExp('^\\+' + N + '% Amp Energy Regen Rate for each (\\w+) School Mod'), 'ampRegen']];
  const levelLines = (rec, rank) => { const ls = (rec && rec.levelStats) || []; if (!ls.length) return []; const i = Math.max(0, Math.min(ls.length - 1, Math.round(Number(rank) || 0))); return ((ls[i] && ls[i].stats) || []).map(plainLine).filter(Boolean); };
  // The artifact's mods and the Focus ways added up.
  // mods: [{ mod (its game data record: name, levelStats), rank }] (the fitted ones; empty slots left out).
  // ways: [{ name, school, lines: [its words at the unlocked rank] }] (the Focus ways that are on: focusWays()).
  // Returns { sum (shares of one, and the flat amounts), unique (how many schools the mods are from),
  //   counted: [{ from, words, what }] (each line that is in the numbers, with what it came to),
  //   words: [{ from, words }] (the lines that are not: they wait on something, or act on what has no number here) }.
  function operatorSum(mods, ways) {
    const sum = {}, counted = [], words = [], fitted = (mods || []).filter(s => s && s.mod && s.mod.name);
    const schools = fitted.map(s => SCHOOL_OF[s.mod.name] || ''), unique = new Set(schools.filter(Boolean)).size, count = sc => schools.filter(x => x === sc).length;
    const add = (keys, amount, kind) => { for (const k of keys) sum[k] = (sum[k] || 0) + (kind === 'pct' ? amount / 100 : amount); };
    const said = (v, kind) => '+' + (Math.round(v * 100) / 100) + (kind === 'pct' ? '%' : '');
    const read = (from, lines, isMod) => {
      let last = null;
      for (const line of lines) {
        const hit = LINES.find(l => l[0].test(line));
        if (hit) { const v = Number(hit[0].exec(line)[1]); add(hit[1], v, hit[2]); last = hit; counted.push({ from, words: line, what: said(v, hit[2]) }); continue; }
        let m = isMod && last ? EACH_UNIQUE.exec(line) : null;
        if (m) { const v = Number(m[1]) * unique; add(last[1], v, last[2]); counted.push({ from, words: line, what: said(v, last[2]) + ' (' + unique + PantheonFormat.word(unique, ' school', ' schools') + ')' }); continue; }
        m = isMod && last ? EACH_SCHOOL.exec(line) : null;
        if (m) { const n = count(m[2]), v = Number(m[1]) * n; add(last[1], v, last[2]); counted.push({ from, words: line, what: said(v, last[2]) + ' (' + n + ' ' + m[2] + ')' }); continue; }
        const named = isMod ? EACH_NAMED.find(e => e[0].test(line)) : null;
        if (named) { m = named[0].exec(line); const n = count(m[2]), v = Number(m[1]) * n; add([named[1]], v, 'pct'); counted.push({ from, words: line, what: said(v, 'pct') + ' (' + n + ' ' + m[2] + ')' }); continue; }
        words.push({ from, words: line });
      }
    };
    for (const s of fitted) read(s.mod.name, levelLines(s.mod, s.rank), true);
    for (const w of ways || []) if (w && w.name) read(w.name, (w.lines || []).map(plainLine).filter(Boolean), false);
    return { sum, unique, counted, words };
  }
  // The Operator's own numbers under a sum: each is its own figure times one plus the percents, plus the flat amounts
  // (350 health with +30% and five schools' +75%: 717 in the game; the flat amounts' place was not read in the game).
  function operatorStats(sum) {
    const s = sum || {}, of = k => Number(s[k]) || 0;
    return { health: OPERATOR_BASE.health * (1 + of('opHealth')) + of('opHealthFlat'), shields: OPERATOR_BASE.shields * (1 + of('opShields')) + of('opShieldsFlat'),
      armor: OPERATOR_BASE.armor * (1 + of('opArmor')) + of('opArmorFlat'), sprint: OPERATOR_BASE.sprint * (1 + of('opSprint')), initialCharge: of('initialCharge') };
  }
  // The Focus ways that are on. table: the game data's Focus list (ExportFocusUpgrades: uniqueName, name, polarity,
  // levelStats); unlocked: the account's [{ id, level, universal }]; school: the school that is active.
  // A way is on when it is unlocked and either its school is the active one or it is a waybound made universal.
  // Returns [{ id, name, school, universal, level, lines }], the active school's first.
  // (normalise, 2026-12-19) Each school by its ways' polarity, from the shared vocabulary.
  const POLARITY_SCHOOL = {};
  for (const s of PantheonVocab.list('focusSchool')) POLARITY_SCHOOL[s.polarity] = s.code;
  function focusWays(table, unlocked, school) {
    const byId = new Map((table || []).filter(r => r && r.uniqueName).map(r => [r.uniqueName, r])), out = [];
    for (const u of unlocked || []) {
      const rec = u && byId.get(u.id);
      if (!rec || !rec.name) continue;
      const sc = POLARITY_SCHOOL[rec.polarity] || '';
      if (!u.universal && sc !== school) continue;
      out.push({ id: rec.uniqueName, name: rec.name, school: sc, universal: !!u.universal, level: Number(u.level) || 0, lines: levelLines(rec, u.level) });
    }
    return out.sort((a, b) => (a.school === school ? 0 : 1) - (b.school === school ? 0 : 1) || a.school.localeCompare(b.school) || a.name.localeCompare(b.name));
  }
  // (s57, the owner: "account for what each focus school provides a loadout, power strength, energy regen, armor")
  // What the Focus ways that are on give the Warframe, its abilities and its weapons, read from each way's own words
  // at the rank unlocked (the game data, ExportFocusUpgrades; read 2026-12-03). Only these are turned into numbers:
  //   Unairu   Stone Skin: "+200 Armor for Warframe and Operator" (always on); Tempered Benison: armour motes, up to 5
  //            (while picked up).
  //   Zenurik  Spectral Pages: per page +10% Ability Strength, Duration (and cast speed) and +100 Energy, 4 pages
  //            (Boundless Energy raises the strength, duration and cast speed a page gives by its percent); Wellspring:
  //            +5 Energy a second; Hardened Wellspring: +20% Ability Strength inside it.
  //   Madurai  Sling Strength: +40% Ability Strength for 20s; Overwhelming Power: up to +50% Ability Strength.
  //   Naramon  Killer's Rush: +50% melee Critical Chance for 40s; Void Stalker: up to +50% melee Critical Chance.
  //   Madurai  Phoenix Talons: +30% Physical Damage on the Warframe's weapons, exalted ones too, not on abilities (all
  //            mission long; the WARFRAME Wiki, Focus/Madurai, read 2026-12-03).
  // All but Stone Skin wait on something done in the mission; none shows in the game's Arsenal, so all are conditional
  // (counted when switched on, and in "everything on"). The rest of a school's ways that touch the Warframe are given in their own words (`words`).
  // table: ExportFocusUpgrades; unlocked: the account's ways ([{ id, level, universal }]) or null for every way of the
  // school at its top rank; school: the school in use. Returns { school, effects: [{ id, name, way, school, target
  // ('frame' | 'ability' | 'weapon'), stat, how ('flat' | 'percent' | 'critMod'), value, conditional, only, text }],
  // words: [{ name, school, text }] }.
  const N2 = '(\\d+(?:\\.\\d+)?)';
  const FOCUS_FRAME = {
    'Stone Skin': [new RegExp('Increases Armor for Warframe and Operator by ' + N2, 'i'), m => [{ target: 'frame', stat: 'armor', how: 'flat', value: +m[1], conditional: false }]],
    'Tempered Benison': [new RegExp('create ' + N2 + ' Armor Motes that grant \\+' + N2 + ' temporary Armor\\. Max ' + N2, 'i'), m => [{ target: 'frame', stat: 'armor', how: 'flat', value: +m[2] * +m[3], conditional: true, note: m[3] + ' motes picked up' }]],
    'Spectral Pages': [new RegExp('Create ' + N2 + ' spectral pages granting an additional ' + N2 + '% Cast Speed, Ability Strength, Duration, and ' + N2 + ' bonus Energy per page', 'i'),
      (m, more) => { const pages = +m[1], k = 1 + (more.boundless || 0), each = +m[2] / 100 * k, note = pages + ' pages' + (more.boundless ? ', with Boundless Energy' : '');
        return [{ target: 'ability', stat: 'strength', how: 'percent', value: pages * each, conditional: true, note }, { target: 'ability', stat: 'duration', how: 'percent', value: pages * each, conditional: true, note },
          { target: 'ability', stat: 'castSpeed', how: 'percent', value: pages * each, conditional: true, note },
          { target: 'frame', stat: 'energy', how: 'flat', value: pages * +m[3], conditional: true, note: pages + ' pages' }]; }],
    'Wellspring': [new RegExp('gain ' + N2 + ' Energy/s', 'i'), m => [{ target: 'frame', stat: 'energyRegen', how: 'flat', value: +m[1], conditional: true }]],
    'Hardened Wellspring': [new RegExp('grant ' + N2 + '% Ability Strength', 'i'), m => [{ target: 'ability', stat: 'strength', how: 'percent', value: +m[1] / 100, conditional: true }]],
    'Sling Strength': [new RegExp('adds ' + N2 + '% Ability Strength', 'i'), m => [{ target: 'ability', stat: 'strength', how: 'percent', value: +m[1] / 100, conditional: true }]],
    'Overwhelming Power': [new RegExp('Max \\+' + N2 + '%', 'i'), m => [{ target: 'ability', stat: 'strength', how: 'percent', value: +m[1] / 100, conditional: true, note: 'at its most' }]],
    "Killer's Rush": [new RegExp('melee Critical Chance by ' + N2 + '%', 'i'), m => [{ target: 'weapon', stat: 'critChance', how: 'critMod', value: +m[1] / 100, conditional: true, only: 'melee' }]],
    'Phoenix Talons': [new RegExp('Physical Damage and Operator Damage increased by ' + N2 + '%', 'i'), m => [{ target: 'weapon', stat: 'physical', how: 'physical', value: +m[1] / 100, conditional: false }]],
    'Void Stalker': [new RegExp('Critical Chance of melee attacks by up to ' + N2 + '%', 'i'), m => [{ target: 'weapon', stat: 'critChance', how: 'critMod', value: +m[1] / 100, conditional: true, only: 'melee', note: 'at its most' }]]
  };
  // Ways that act on the Warframe or its weapons but are not turned into numbers here, given in their own words.
  // (Phoenix Spirit is left out: its words in the game data have no number ("|PERCENT|%") and the wiki has no such way.)
  // (s57) Power Transfer's Warframe half: "50% Casting Speed on switching to Warframe" (20s at its top rank, the wiki).
  FOCUS_FRAME['Power Transfer'] = [new RegExp(N2 + '% Casting Speed on switching to Warframe', 'i'), m => [{ target: 'ability', stat: 'castSpeed', how: 'percent', value: +m[1] / 100, conditional: true, note: 'after switching to the Warframe' }]];
  // (Wave G [55], 2026-12-18) Five ways that were words only are numbers now, from the same game data words at the rank
  // held. None of them changes a figure the Warframe tab already shows (shield regeneration, ammo efficiency, a damage
  // boost to one ability, a free cast, energy pickups), so each is a number of its own, given on the page and not
  // added into another figure (the engines skip a stat they do not hold):
  //   Guardian Break (Vazarin): shield regeneration +150% and its delay -80% for 12 s after the Guardian Shell breaks.
  //   Void Fuel (Madurai): +40% ammo efficiency for the Warframe's and Operator's weapons while Void Strike is up.
  //   Void Strike (Madurai): the first ability spends all energy for +10% damage per percent spent: +1,000% from a full
  //     pool, for 8 s, every 40 s.
  //   Inner Might (Zenurik): one ability cast with no energy every 60 s.
  //   Energy Pulse (Zenurik): energy pickups give +50% more, over 5 s.
  FOCUS_FRAME['Guardian Break'] = [new RegExp('Shield Regeneration rate is increased by ' + N2 + '% and Regeneration Delay is reduced by ' + N2 + '%, for ' + N2 + 's', 'i'),
    m => [{ target: 'frame', stat: 'shieldRegen', how: 'percent', value: +m[1] / 100, conditional: true, note: 'for ' + m[3] + ' s after the Guardian Shell breaks' },
      { target: 'frame', stat: 'shieldDelay', how: 'percent', value: -m[2] / 100, conditional: true, note: 'for ' + m[3] + ' s after the Guardian Shell breaks' }]];
  FOCUS_FRAME['Void Fuel'] = [new RegExp(N2 + '% Weapon Efficiency for Operator and Warframe', 'i'), m => [{ target: 'weapon', stat: 'ammoEfficiency', how: 'percent', value: +m[1] / 100, conditional: true, note: 'while Void Strike is up' }]];
  FOCUS_FRAME['Void Strike'] = [new RegExp('increase damage for ' + N2 + 's\\. Deal ' + N2 + '% additional damage for every percentage of energy consumed\\. ' + N2 + 's cooldown', 'i'),
    m => [{ target: 'ability', stat: 'firstAbilityDamage', how: 'percent', value: +m[2], conditional: true, note: 'the first ability, all energy spent from a full pool, for ' + m[1] + ' s every ' + m[3] + ' s', every: +m[3], lasts: +m[1] }]];
  FOCUS_FRAME['Inner Might'] = [new RegExp('requires ' + N2 + 's to recharge', 'i'), m => [{ target: 'ability', stat: 'freeCast', how: 'every', value: +m[1], conditional: true }]];
  FOCUS_FRAME['Energy Pulse'] = [new RegExp('Energy pickups grant ' + N2 + '% additional Energy over ' + N2 + 's', 'i'), m => [{ target: 'frame', stat: 'energyPickup', how: 'percent', value: +m[1] / 100, conditional: true, note: 'over ' + m[2] + ' s' }]];
  // (Wave E round 4, 2026-12-18) The last seven ways that were words only, from the same game data words at the rank
  // held (and the Focus/Naramon page for Lethal Levitation and Opening Slam, read 2026-12-18):
  //   Lethal Levitation (Naramon): +50% weapon damage a lifted enemy the Operator hits, 4 stacks, 60 s, on every weapon
  //     ("additive to mods like Serration", the page): a buff to tick, at its 4 stacks.
  //   Opening Slam (Naramon): the base combo gain doubled for 20 s after an Operator slam (the page: "only doubles base
  //     combo gain"). Power Spike (Naramon): the combo drops 5 at a time out of combat instead of all at once.
  //   Poise (Vazarin): no slow, stagger or knockdown for 40 s after a transference. Reinforced Return (Vazarin): the
  //     Warframe 4 s invulnerable after the Operator is downed. Last Gasp (Vazarin): 3 kills as the Operator within 15 s
  //     revive the Warframe. Protective Sling (Vazarin): allies the Void Sling touches take no damage for 5 s and heal
  //     60% over 5 s.
  //   Each is a number of its own, given on the page and not added into another figure (only Lethal Levitation reaches a
  //   weapon's numbers, as a buff to tick).
  FOCUS_FRAME['Lethal Levitation'] = [new RegExp('Additional ' + N2 + '% Weapon Damage per Lifted enemy attacked by Operator\\. Lasts for ' + N2 + 's, stacks up to ' + N2 + 'x', 'i'),
    m => [{ target: 'weapon', stat: 'damage', how: 'base', value: +m[1] / 100 * +m[3], conditional: true, note: m[3] + ' lifted enemies hit by the Operator, for ' + m[2] + ' s' }]];
  FOCUS_FRAME['Opening Slam'] = [new RegExp('grants double Combo gain for ' + N2 + 's', 'i'), m => [{ target: 'weapon', stat: 'comboGain', how: 'percent', value: 1, conditional: true, only: 'melee', note: 'the base gain, for ' + m[1] + ' s after a slam as the Operator' }]];
  FOCUS_FRAME['Power Spike'] = [new RegExp('decays while out of combat by ' + N2, 'i'), m => [{ target: 'weapon', stat: 'comboDecay', how: 'flat', value: +m[1], conditional: false, only: 'melee' }]];
  FOCUS_FRAME['Poise'] = [new RegExp('immunity to slow, stagger, and knockdown effects for ' + N2 + 's', 'i'), m => [{ target: 'frame', stat: 'ccImmunity', how: 'seconds', value: +m[1], conditional: true, note: 'after a transference' }]];
  FOCUS_FRAME['Reinforced Return'] = [new RegExp('invulnerable for ' + N2 + 's after Operator is downed', 'i'), m => [{ target: 'frame', stat: 'invulnerable', how: 'seconds', value: +m[1], conditional: true, note: 'after the Operator is downed' }]];
  FOCUS_FRAME['Last Gasp'] = [new RegExp('killing ' + N2 + ' enemies before ' + N2 + 's elapse', 'i'), m => [{ target: 'frame', stat: 'revive', how: 'kills', value: +m[1], conditional: true, note: 'as the Operator within ' + m[2] + ' s' }]];
  FOCUS_FRAME['PROTECTIVE SLING'] = FOCUS_FRAME['Protective Sling'] = [new RegExp('immunity from damage for ' + N2 + 's and healed ' + N2 + '% over ' + N2 + 's', 'i'),
    m => [{ target: 'frame', stat: 'allyImmunity', how: 'seconds', value: +m[1], conditional: true, note: 'allies the Void Sling touches; healed ' + m[2] + '% over ' + m[3] + ' s' }]];
  const FOCUS_WORDS = [];
  function focusForWarframe(table, unlocked, school) {
    const list = Array.isArray(unlocked) ? focusWays(table, unlocked, school)
      : (table || []).filter(r => r && r.name && POLARITY_SCHOOL[r.polarity] === school).map(r => ({ id: r.uniqueName, name: r.name, school, universal: false, level: ((r.levelStats || []).length || 1) - 1, lines: levelLines(r, ((r.levelStats || []).length || 1) - 1) }));
    const seen = new Set(), ways = list.filter(w => { const k = w.name; if (seen.has(k)) return false; seen.add(k); return true; });
    const boundless = ways.find(w => w.name === 'Boundless Energy'), b = boundless ? new RegExp('increased by ' + N2 + '%', 'i').exec(boundless.lines.join(' ')) : null;
    const more = { boundless: b ? +b[1] / 100 : 0 }, effects = [], words = [];
    for (const w of ways) {
      const rule = FOCUS_FRAME[w.name], text = w.lines.join(' ');
      if (rule) {
        const m = rule[0].exec(text);
        // Every one is conditional for the maths: the game's Arsenal shows none of them (they act in a mission), so they
        // count in "everything on" and when switched on. `always`: on all mission long once the school is in use.
        if (m) { rule[1](m, more).forEach((e, j) => effects.push(Object.assign({ id: 'focus:' + w.name + ':' + j, name: w.name + ' (' + w.school + ')', way: w.name, school: w.school, text, only: '' }, e, { always: !e.conditional, conditional: true }))); continue; }
      }
      // (The game data spells one way in capitals: "PROTECTIVE SLING".)
      const known = FOCUS_WORDS.find(n => n.toLowerCase() === String(w.name).toLowerCase());
      if (known) words.push({ name: known, school: w.school, text });
    }
    return { school, effects, words };
  }
  // The artifact's mods as the game data lists them, by name with their school: [{ id, name, school, maxRank, record }].
  function artifactMods(upgrades) {
    return (upgrades || []).filter(m => m && m.name && SCHOOL_OF[m.name] && String(m.uniqueName || '').indexOf('/Mods/Antiques/') >= 0)
      .map(m => ({ id: m.uniqueName, name: m.name, school: SCHOOL_OF[m.name], maxRank: Math.max(0, ((m.levelStats || []).length || 1) - 1), record: m })).sort((a, b) => a.school.localeCompare(b.school) || a.name.localeCompare(b.name));
  }
  // An Amp from a prism and a scaffold (either may be left out), or a whole Amp by name.
  // Returns { main (the prism's part or the whole Amp), alt (the scaffold's part), best: the attack with the most damage a second }.
  function build(amps, pick) {
    const o = pick || {}, whole = o.whole ? part(amps, o.whole) : null;
    // o.sum (s54): the artifact's mods and Focus ways added up (operatorSum().sum); it acts on a whole Amp too.
    const whole2 = whole && o.sum ? part(amps, o.whole, '', o.sum) : whole;
    const main = whole2 || part(amps, o.prism, o.brace, o.sum), alt = whole ? null : part(amps, o.scaffold, o.brace, o.sum);
    const all = [].concat(main ? main.attacks : [], alt ? alt.attacks : []);
    const best = all.slice().sort((a, b) => b.dps - a.dps)[0] || null;
    return { main, alt, best, whole: !!whole, brace: !whole && braceOf(o.brace) ? String(o.brace) : '' };
  }
  // The parts of one of the account's Amps (its part names as the game data has them) matched to the table:
  // { prism, scaffold, brace (the name, shown only), whole }.
  function fromOwned(amps, names, itemName) {
    const out = { prism: '', scaffold: '', brace: '', whole: '' };
    const table = Object.keys(amps || {});
    for (const n of names || []) {
      const s = String(n || '');
      const hit = table.find(t => t === s || t === s + ' Prism' || t === s + ' Scaffold' || s === t.replace(/ (Prism|Scaffold)$/, ''));
      if (hit && amps[hit].part === 'prism') out.prism = hit; else if (hit && amps[hit].part === 'scaffold') out.scaffold = hit;
      else if (/Brace/i.test(s)) out.brace = s;
    }
    if (!out.prism && !out.scaffold && itemName && amps && amps[itemName] && amps[itemName].part !== 'prism' && amps[itemName].part !== 'scaffold') out.whole = itemName;
    // (2026-12-19, review) An Amp the table lists whole (the Mote Amp) is made in the game of its own prism, scaffold
    // and brace: DE names them "Mote Prism", "Mote Scaffold" and "Mote Brace", and the account calls the Amp by the
    // first ("Mote Brace"). Any part named "<X> Prism|Scaffold|Brace" with a whole "<X> Amp" (or "<X>") in the table is
    // that whole Amp, and nothing else of it is kept.
    if (!out.whole && !out.prism && !out.scaffold) {
      for (const n of [itemName].concat(names || [])) {
        const stem = String(n || '').replace(/ (Prism|Scaffold|Brace|Amp)$/, '');
        const hit = stem && [stem + ' Amp', stem].find(t => amps && amps[t] && Array.isArray(amps[t].attacks) && amps[t].part !== 'prism' && amps[t].part !== 'scaffold');
        if (hit) { out.whole = hit; out.brace = ''; break; }
      }
    }
    return out;
  }
  // (2026-12-19, review) What the Operator's loadout carries, for the Operator tab to start from: the Amp it has on
  // (gear.amp: that Amp's arsenal id; gear.ampConfig: its config) found in `owned` (the account's Amps: { id, name,
  // parts, builds: [{ config, arcanes: [{ type }] }] }), its parts matched by fromOwned and that config's arcanes by
  // the arcane table's ids; and the Operator's (or Drifter's) own arcanes (gear.arcanes: [{ type }]).
  // Returns { prism, scaffold, whole, brace, ampArcanes: [two names], opArcanes: [two names], amp (the owned entry),
  // config } or null when the loadout's Amp is not among `owned` and it carries no arcanes either.
  function fromLoadout(amps, arcTable, owned, gear) {
    if (!gear) return null;
    const nameOf = (kind, t) => { const hit = arcanes(arcTable, kind).find(x => x.id && x.id === t); return hit ? hit.name : ''; };
    const two = (kind, list) => [0, 1].map(i => (list && list[i] ? nameOf(kind, list[i].type) : ''));
    const amp = gear.amp ? (owned || []).find(a => a && a.id && a.id === gear.amp) || null : null;
    const config = Number(gear.ampConfig) || 0;
    const opArcanes = two('Operator', gear.arcanes);
    if (!amp && !opArcanes.some(Boolean)) return null;
    const got = amp ? fromOwned(amps, amp.parts || [], amp.name) : { prism: '', scaffold: '', brace: '', whole: '' };
    const cfg = amp ? (amp.builds || []).find(b => b && Number(b.config) === config) || null : null;
    return Object.assign(got, { ampArcanes: two('Amp', cfg && cfg.arcanes), opArcanes, amp, config });
  }
  // The arcanes of one kind ('Amp' or 'Operator'), by name: [{ name, maxRank, rarity, description, id }].
  function arcanes(table, type) {
    return Object.entries(table || {}).filter(([, a]) => a && a.type === type).map(([name, a]) => ({ name, maxRank: a.maxRank == null ? null : Number(a.maxRank), rarity: a.rarity || '', description: a.description || '', id: a.id || '' }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  const api = { attack, parts, part, build, convert, sustained, arcaneEffects, arcaneSum, addSums, versusEnemy, fromOwned, fromLoadout, arcanes, braces, operatorSum, operatorStats, focusWays, focusForWarframe, artifactMods, artifactFromAccount, artifactRank, SCHOOLS, SCHOOL_OF, ARTIFACT_ARCANES, ARTIFACT_ARCANE_ID, OPERATOR_BASE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAmp = api;
})(typeof window !== 'undefined' ? window : globalThis);
