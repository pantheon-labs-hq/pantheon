// Tests for app/data/wiki/weapon-coded.json (2026-12-20, weapon-coded abilities A): which abilities take weapon mods,
// stats or buffs, by hand from the wiki. Every row carries its source (rule C6: the page, the day read, a tag); every
// kind and class it names is one the file explains; every ability is one the wiki snapshot (abilities.json) knows,
// unless the row says the snapshot does not have it yet; every exalted weapon is in the snapshot's weapons; and every
// ability the snapshot files under "Exalted Weapon" has a row.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); try { return x.status === 200 || x.status === 0 ? JSON.parse(x.responseText) : null; } catch (e) { return null; } };
  const wc = read('/data/wiki/weapon-coded.json'), ab = read('/data/wiki/abilities.json');
  const KINDS = ['exalted', 'pseudoExalted', 'borrowsEquipped', 'weaponDamageAbility', 'notWeaponDamage', 'buffsWeapons'];

  T('weapon-coded table: every row has a wiki page, the day it was read and a C6 tag; its kind and classes are explained', () => {
    if (!wc || !Array.isArray(wc.rows) || !wc.rows.length) return 'weapon-coded.json not read';
    const bad = wc.rows.filter(r => !/^https:\/\/wiki\.warframe\.com\/w\/\S+$/.test(r.source || '') || !/^\d{4}-\d{2}-\d{2}$/.test(r.read || '') || ['V', 'S', 'K', '?'].indexOf(r.tag) < 0 ||
      KINDS.indexOf(r.kind) < 0 || !Array.isArray(r.takes) || r.takes.some(c => !(c in wc.classes)) || !r.notes || !r.frame);
    return bad.length ? 'rows without a full source or with an unknown kind/class: ' + bad.map(r => r.ability).join(', ') : wc.rows.length >= 60 && !!wc.allAbilities && /^https:/.test(wc.allAbilities.source);
  });

  T('weapon-coded table: every ability is in the wiki snapshot (or marked as not yet), every weapon is a snapshot weapon, and each "Exalted Weapon" ability has a row', () => {
    if (!wc || !ab) return 'tables not read';
    const missing = wc.rows.filter(r => !r.notInSnapshot && !(ab.abilities || {})[r.ability]).map(r => r.ability);
    const noWeapon = wc.rows.filter(r => r.weapon && !(ab.weapons || {})[r.weapon]).map(r => r.weapon);
    const named = new Set(wc.rows.map(r => r.ability));
    const uncovered = Object.keys(ab.abilities || {}).filter(n => ((ab.abilities[n].categories || []).indexOf('Exalted Weapon') >= 0) && !named.has(n));
    return missing.length || noWeapon.length || uncovered.length ? 'not in the snapshot: ' + missing.join(', ') + '; weapons: ' + noWeapon.join(', ') + '; exalted without a row: ' + uncovered.join(', ') : true;
  });

  T('weapon-coded lookup: Radial Javelin takes universal damage and elemental bonuses and flat crit; Fireball and Final Stand take no flat crit (they cannot crit); Spectral Scream no universal element; an ability not named takes nothing', () => {
    const A = window.PantheonAbilities;
    if (!wc || !A || !A.weaponCoded) return 'not loaded';
    const rj = A.weaponCoded(wc, 'Radial Javelin'), fb = A.weaponCoded(wc, 'Fireball'), fs = A.weaponCoded(wc, 'Final Stand'), ss = A.weaponCoded(wc, 'Spectral Scream'), none = A.weaponCoded(wc, 'Roar');
    return rj.takes('universalDamage') && rj.takes('universalElemental') && rj.takes('flatCrit') && rj.kinds.join() === 'weaponDamageAbility' &&
      !fb.takes('flatCrit') && fb.takes('universalDamage') && !fs.takes('flatCrit') && !ss.takes('universalElemental') && ss.takes('universalDamage') &&
      none.rows.length === 0 && !none.takes('universalDamage') && none.roar === true &&
      A.weaponCoded(wc, 'Slash Dash').rows[0].weapon === 'Exalted Blade' && A.weaponCoded(wc, 'Exalted Blade').kinds.join() === 'exalted';
  });

  // ---- (B5) Ability buffs that reach ability damage (made-up buff numbers) ----
  const buff = (ability, how, amount, extra) => Object.assign({ id: ability + '|damage', ability, kind: 'damage', how, amount, on: true }, extra || {});
  const lookup = n => (window.PantheonAbilities && wc ? window.PantheonAbilities.weaponCoded(wc, n) : null);

  T('ability damage buffs: Roar (+50%, faction) and Vex Armor (+275%, base) multiply Spectral Scream (Chroma\'s own) by 1.5 x 3.75, and Eclipse (+200%) by 3 more as it takes weapon bonuses: 16.875; Rhino Stomp gets Roar only (x1.5); Eclipse (+200%) reaches Radial Javelin (x3) but not Rhino Stomp; an unticked buff counts nothing', () => {
    const L = window.PantheonLoadout;
    if (!L || !L.abilityDamageBuffs || !wc) return 'not loaded';
    const on = [buff('Roar', 'faction', 0.5), buff('Vex Armor', 'base', 2.75), buff('Eclipse', 'final', 2)];
    const ss = L.abilityDamageBuffs(on, { name: 'Spectral Scream', frame: 'Chroma' }, lookup('Spectral Scream'));
    const rs = L.abilityDamageBuffs(on, { name: 'Rhino Stomp', frame: 'Rhino' }, lookup('Rhino Stomp'));
    const rj = L.abilityDamageBuffs([buff('Eclipse', 'final', 2)], { name: 'Radial Javelin', frame: 'Excalibur' }, lookup('Radial Javelin'));
    const off = L.abilityDamageBuffs([buff('Roar', 'faction', 0.5, { on: false })], { name: 'Rhino Stomp', frame: 'Rhino' }, lookup('Rhino Stomp'));
    // (Spectral Scream is on the Universal Weapon Bonuses list too, so Eclipse reaches it: x3 more.)
    const close = (a, b) => Math.abs(a - b) < 1e-9;
    return close(ss.factor, 1.5 * 3.75 * 3) && close(rs.factor, 1.5) && rs.used.map(u => u.ability).join() === 'Roar' && close(rj.factor, 3) && off.factor === 1 && !off.used.length
      ? true : [ss.factor, rs.factor, rj.factor, off.factor].join(' ');
  });

  T('ability damage buffs: Vex Armor does not reach a Chroma ability cast through Helminth on another Warframe unless it takes weapon bonuses; Plunder (assumed) skips Helminth abilities; Sonar (assumed) only area hits; Covenant reaches Radial Javelin but is listed, not counted', () => {
    const L = window.PantheonLoadout;
    if (!L || !L.abilityDamageBuffs || !wc) return 'not loaded';
    const vex = [buff('Vex Armor', 'base', 1)];
    const elementalWard = L.abilityDamageBuffs(vex, { name: 'Elemental Ward', frame: 'Chroma', helminth: true }, lookup('Elemental Ward'));
    const plunderHel = L.abilityDamageBuffs([buff('Plunder', 'element', 0.5)], { name: 'Roar', frame: 'Rhino', helminth: true }, lookup('Roar'));
    const plunderOwn = L.abilityDamageBuffs([buff('Plunder', 'element', 0.5)], { name: 'Tempest Barrage', frame: 'Hydroid' }, lookup('Tempest Barrage'));
    const sonarOne = L.abilityDamageBuffs([buff('Sonar', 'vulnerable', 1)], { name: 'X', frame: 'Y', area: false }, null);
    const sonarArea = L.abilityDamageBuffs([buff('Sonar', 'vulnerable', 1)], { name: 'X', frame: 'Y', area: true }, null);
    const cov = L.abilityDamageBuffs([{ id: 'Covenant|critChance', ability: 'Covenant', kind: 'critChance', how: 'critFlat', amount: 0.5, on: true }], { name: 'Radial Javelin', frame: 'Excalibur' }, lookup('Radial Javelin'));
    return elementalWard.factor === 1 && plunderHel.factor === 1 && plunderOwn.factor === 1.5 && plunderOwn.used[0].assumed === true &&
      sonarOne.factor === 1 && sonarArea.factor === 2 && cov.factor === 1 && cov.listed.length === 1 && cov.listed[0].ability === 'Covenant'
      ? true : [elementalWard.factor, plunderHel.factor, plunderOwn.factor, sonarOne.factor, sonarArea.factor, cov.factor, cov.listed.length].join(' ');
  });

  T('ability damage buffs on a measure: Roar x1.5 raises the "Direct and area damage" part and its damage a cast (800 -> 1,200) and says so on its line; the measure given is not changed; with nothing reaching it the same measure comes back', () => {
    const M = window.PantheonAbilityMeasures;
    if (!M || !M.withDamageBuffs || !wc) return 'not loaded';
    const m = { name: 'Rhino Stomp', parts: [{ spoke: 'Ability damage', part: 'Direct and area damage', value: 10, perCast: 800, enemies: 5, line: 'About 800 damage a cast' }, { spoke: 'Control', part: 'Holding enemies still', value: 3, line: 'x' }] };
    const r = M.withDamageBuffs(m, { name: 'Rhino Stomp', frame: 'Rhino' }, [buff('Roar', 'faction', 0.5)], wc, false);
    const same = M.withDamageBuffs(m, { name: 'Rhino Stomp', frame: 'Rhino' }, [buff('Roar', 'faction', 0.5, { on: false })], wc, false);
    const h = r.parts[0];
    return h.value === 15 && h.perCast === 1200 && /x1\.5 with Roar/.test(h.line) && r.parts[1] === m.parts[1] && m.parts[0].perCast === 800 && same === m && r.damageBuffs.factor === 1.5;
  });

  T('planner score: a ticked Roar (+50%, made up) raises Rhino\'s ability damage measure by x1.5 (Roar reaches all ability damage); unticked, or with no buffs given, it is as before', () => {
    const F = window.PantheonFramePlanner;
    if (!F || !ab || !wc) return 'not loaded';
    const frameRow = { name: 'Rhino', rank30: { health: 300, shield: 300, armor: 300, energy: 150, sprint: 1 } };
    const dmg = extra => { const m = F.measure(Object.assign({ table: ab, frame: 'Rhino', frameRow, entries: [], weaponCoded: wc }, extra), {}).measures.abilityDamage;
      const p = Object.values((m && m.parts) || {}).find(x => x.part === 'Direct and area damage'); return p ? p.raw : null; };
    const plain = dmg({}), roar = dmg({ damageBuffs: [buff('Roar', 'faction', 0.5)] }), off = dmg({ damageBuffs: [buff('Roar', 'faction', 0.5, { on: false })] });
    return plain > 0 && Math.abs(roar / plain - 1.5) < 1e-9 && off === plain ? true : [plain, roar, off].join(' ');
  });

  T('Slash Dash (B3) strikes with Exalted Blade as built: 250 Slash with +100% melee damage is 500, with +100% critical chance 30% at 2x, an average hit of 650, times its combo multiplier 2.75 at 12x: about 1,787.5 a strike; with no weapon given, an unmodded blade, 250 x Strength x 2.75 = 687.5 (the page: every strike takes the combo multiplier)', () => {
    const A = window.PantheonAbilities, W = window.PantheonWeapon, M = window.PantheonAbilityMeasures;
    if (!A || !W || !M || !M.borrowedHit || !ab) return 'not loaded';
    const m = (name, text) => ({ mod: { name, uniqueName: '/T/' + name, levelStats: [{ stats: [text] }] }, rank: 0 });
    const blade = A.exaltedWeapon(ab, [], { name: 'Exalted Blade' }, {});
    const c = W.computeWeapon({ weapon: blade.weapon, mods: [m('Made-up Pressure', '+100% Melee Damage'), m('Made-up Crit', '+100% Critical Chance')], conditions: {} });
    const dash = Object.assign({ name: 'Slash Dash' }, ab.abilities['Slash Dash']), stats = { strength: 1, duration: 1, range: 1, efficiency: 1 };
    const hitOf = r => r.parts.find(p => p.part === 'Direct and area damage');
    const built = hitOf(M.measure(dash, stats, { share: 1, borrowed: { 'Slash Dash': M.borrowedHit(c, 'Exalted Blade') } }));
    const plain = hitOf(M.measure(dash, stats, { share: 1 }));
    // (DE's data gives Exalted Blade a 2.0005x critical multiplier, so 1,787.7.)
    return Math.abs(c.perShot - 500) < 1e-6 && Math.abs(built.perCast - 1787.5) < 0.5 && /Exalted Blade as built/.test(built.line) && Math.abs(plain.perCast - 687.5) < 1e-9 ? true : [c.perShot, built.perCast, plain.perCast].join(' ');
  });

  T('exalted augments (B4), from their words at rank 3 (wiki, read 2026-12-20): Primal Rage +15% a kill x130% Strength, capped at +150% (its cap point), Iron Staff only; Enraged +350% damage and critical chance on Valkyr Talons; Razorwing Blitz +25% x4 stacks on Dex Pixia and Diwata; Chromatic Blade +300% x130% status chance beside the mods on Exalted Blade; none reaches any other weapon', () => {
    const L = window.PantheonLoadout;
    if (!L || !L.augmentBuffs || !L.exaltedFits) return 'not loaded';
    const mods = [{ name: 'Primal Rage', text: 'Primal Fury Augment: Killing an enemy increases Critical Chance by 15%. The increase decays by 1%/s' },
      { name: 'Enraged', text: 'Hysteria Augment: Damage increased by 350%, Critical Chance increased by 350%. Hysteria lasts for 15s, and receives a matching cooldown.' },
      { name: 'Razorwing Blitz', text: 'Razorwing Augment: Flight Speed increased by 25% and Fire Rate increased by 25% for 8s when using abilities. Stacks up to 4x.' },
      { name: 'Chromatic Blade', text: 'Exalted Blade Augment: Exalted Blade\'s Damage Type changes depending on Excalibur\'s Emissive Color, and Status Chance is increased by 300%.' }];
    const list = L.augmentBuffs(mods, { strength: 1.3 }).map(b => Object.assign({}, b, { on: true }));
    const at = (name, kind) => list.find(b => b.ability === name && b.kind === kind);
    const close = (a, b) => Math.abs(a - b) < 1e-9;
    const pr = at('Primal Rage', 'critChance'), enD = at('Enraged', 'damage'), enC = at('Enraged', 'critChance'), rb = at('Razorwing Blitz', 'fireRate'), cb = at('Chromatic Blade', 'status');
    const strip = (bs, w) => bs.filter(b => L.exaltedFits(b, w)).map(b => Object.assign({}, b, { exalted: null }));
    const staff = L.buffSum(strip(list, 'Iron Staff Prime'), { melee: true }), talons = L.buffSum(strip(list, 'Valkyr Talons'), { melee: true });
    const blade = L.buffSum(strip(list, 'Exalted Umbra Blade'), { melee: true }), pixia = L.buffSum(strip(list, 'Dex Pixia'), {});
    const other = L.buffSum(list, { melee: true }), braton = strip(list, 'Braton');
    const ok = pr && close(pr.amount, 1.5) && close(pr.points.find(p => p.id === 'one').amount, 0.195) && enD && close(enD.amount, 3.5) && enC && close(enC.amount, 3.5) &&
      rb && close(rb.amount, 1.3) && cb && close(cb.amount, 3.9) && close(staff.critChance, 1.5) && close(talons.critChance, 3.5) && close(talons.damage, 3.5) &&
      close(blade.statusChance, 3.9) && !blade.statusChanceFlat && close(pixia.fireRate || 0, 1.3) && Object.keys(other).length === 0 && braton.length === 0;
    return ok ? true : JSON.stringify({ pr: pr && pr.amount, rb: rb && rb.amount, cb: cb && cb.amount, staff, talons, blade, pixia, other, braton: braton.length });
  });

  T('planner context (B5): the bench\'s ticked Roar reaches the planner\'s ability damage for the bench\'s Warframe only; nothing ticked, another Warframe or a buff that reaches no ability damage gives none', () => {
    if (typeof framePlannerDamageBuffs !== 'function' || typeof frameForge === 'undefined') return 'not loaded';
    const keep = { id: frameForge.frameId, on: frameForge.buffsOn, fn: window.frameForgeAbilityBuffs, idx: window.buildForgeIndex };
    try {
      window.buildForgeIndex = () => ({});
      window.frameForgeAbilityBuffs = () => [buff('Roar', 'faction', 0.5), buff('Eclipse', 'final', 2, { on: false }), buff('Warcry', 'base', 1)];
      frameForge.frameId = '/T/Rhino'; frameForge.buffsOn = { 'Roar|damage': true };
      const mine = framePlannerDamageBuffs({ id: '/T/Rhino', name: 'Rhino' }), other = framePlannerDamageBuffs({ id: '/T/Excal', name: 'Excalibur' });
      frameForge.buffsOn = {};
      const none = framePlannerDamageBuffs({ id: '/T/Rhino', name: 'Rhino' });
      return mine && mine.map(b => b.ability).join() === 'Roar' && other === null && none === null ? true : JSON.stringify([mine, other, none]);
    } finally { frameForge.frameId = keep.id; frameForge.buffsOn = keep.on; window.frameForgeAbilityBuffs = keep.fn; window.buildForgeIndex = keep.idx; }
  });

  T('Loadout tab: an exalted augment\'s buff (Primal Rage) is kept apart from the buffs offered to a loadout\'s primary, secondary, melee or arch-gun (splitExalted), in order', () => {
    const L = window.PantheonLoadout;
    if (!L || !L.splitExalted) return 'not loaded';
    const roar = buff('Roar', 'faction', 0.5), rage = Object.assign(buff('Primal Rage', 'critMod', 1.5), { exalted: ['Iron Staff'] }), eclipse = buff('Eclipse', 'final', 2);
    const s = L.splitExalted([roar, rage, eclipse]);
    return s.rest.length === 2 && s.rest[0] === roar && s.rest[1] === eclipse && s.exalted.length === 1 && s.exalted[0] === rage && L.splitExalted(null).rest.length === 0;
  });

  T('Universal Weapon Bonuses (B6): Nourish (+75% Viral) reaches Radial Javelin (x1.75) and not Spectral Scream (the sole exception) nor Rhino Stomp; Shooting Gallery (+25%) and Vex Armor (+275%) multiply each other on Radial Javelin (x1.25 x 3.75), not on Rhino Stomp; Parasitic Link reaches Fireball', () => {
    const L = window.PantheonLoadout;
    if (!L || !L.abilityDamageBuffs || !wc) return 'not loaded';
    const f = (buffs, name, frame) => L.abilityDamageBuffs(buffs, { name, frame }, lookup(name)).factor;
    const nourish = [buff('Nourish', 'element', 0.75, { type: 'Viral' })], two = [buff('Shooting Gallery', 'base', 0.25), buff('Vex Armor', 'base', 2.75)];
    const close = (a, b) => Math.abs(a - b) < 1e-9;
    const r = [f(nourish, 'Radial Javelin', 'Excalibur'), f(nourish, 'Spectral Scream', 'Chroma'), f(nourish, 'Rhino Stomp', 'Rhino'), f(two, 'Radial Javelin', 'Excalibur'), f(two, 'Rhino Stomp', 'Rhino'), f([buff('Parasitic Link', 'final', 0.5)], 'Fireball', 'Ember')];
    return close(r[0], 1.75) && r[1] === 1 && r[2] === 1 && close(r[3], 1.25 * 3.75) && r[4] === 1 && close(r[5], 1.5) ? true : r.join(' ');
  });

  T('Ironbride (B7) with the Necramech\'s Ability Strength: 1,500 (Impact 225, Puncture 225, Slash 1,050) x 130% = 1,950 (Slash 1,365); Power Donation on the Warframe adds +30%, added to the mods: x160% = 2,400; marked assumed and sourced; the Exalted Ironbride Blast & Heat row is not added', () => {
    const A = window.PantheonAbilities;
    if (!A || !A.ironbrideHit || !ab) return 'not loaded';
    const a = A.ironbrideHit(ab, 1.3), b = A.ironbrideHit(ab, 1.3, { powerDonation: true }), none = A.ironbrideHit({ weapons: {} }, 1.3);
    const close = (x, y) => Math.abs(x - y) < 1e-9;
    return a && close(a.total, 1950) && close(a.types.Slash, 1365) && !('Blast' in a.types) && !('Heat' in a.types) && close(b.strength, 1.6) && close(b.total, 2400) &&
      a.assumed === true && /wiki\.warframe\.com\/w\/Ironbride$/.test(a.source) && a.critChance === 0.45 && none === null ? true : JSON.stringify([a, b]);
  });

  T('Hephaestus: an exalted weapon (Exalted Umbra Blade, from Exalted Blade) lists what reaches it from the table: the exalted row and Slash Dash that uses it, each with its wiki page; a weapon the table lacks lists nothing', () => {
    if (typeof frameWeaponCodedReach !== 'function' || !wc) return 'not loaded';
    const keep = window.wiki;
    try {
      window.wiki = Object.assign({}, keep || {}, { weaponCoded: wc });
      const rows = frameWeaponCodedReach('Exalted Umbra Blade', 'Exalted Blade'), none = frameWeaponCodedReach('Braton', '');
      return rows.map(r => r.ability).sort().join() === 'Exalted Blade,Slash Dash' && rows.every(r => /^https:\/\/wiki\.warframe\.com\/w\//.test(r.source)) && none.length === 0 ? true : rows.map(r => r.ability).join();
    } finally { window.wiki = keep; }
  });

  // ---- (2026-12-26) Arcane Thermodynamic on the abilities that act like weapons ----
  const thermoItem = { name: 'Arcane Thermodynamic', uniqueName: '/T/Thermodynamic', levelStats: [4, 8, 12, 16, 20, 24].map(n => ({ stats: ['On Energy Pickup:\r\n+' + n + '% Weapon Cold Damage. Stacks up to 10x. for 20s\r\nOn Health Pickup:\r\n+' + n + '% Weapon Heat Damage. Stacks up to 10x. for 20s'] })) };
  T('Arcane Thermodynamic on abilities: rank 5 (+240% Heat, +240% Cold) makes Radial Javelin and Jade Stars x5.8, adds to Nourish (x6.55) and multiplies Eclipse (x17.4); Eclipse does not reach Jade Stars; Spectral Scream and Rhino Stomp get nothing; unticked counts nothing', () => {
    const L = window.PantheonLoadout, W = window.PantheonWeapon;
    if (!L || !L.arcaneDamageBuffs || !wc) return 'not loaded';
    const th = on => L.arcaneDamageBuffs([{ name: thermoItem.name, elements: W.frameArcaneElements(thermoItem, 5), on }, { name: 'Arcane Grace', elements: null, on: true }]);
    const f = (buffs, name) => L.abilityDamageBuffs(buffs, { name, frame: 'x' }, lookup(name)).factor, close = (a, b) => Math.abs(a - b) < 1e-9;
    const eclipse = buff('Eclipse', 'final', 2), nourish = buff('Nourish', 'element', 0.75, { type: 'Viral' });
    const r = [f(th(true), 'Radial Javelin'), f(th(true).concat(eclipse), 'Jade Stars'), f(th(true).concat(nourish), 'Radial Javelin'), f(th(true).concat(eclipse), 'Radial Javelin'), f(th(true), 'Spectral Scream'), f(th(true), 'Rhino Stomp'), f(th(false), 'Radial Javelin')];
    return th(true).length === 1 && [5.8, 5.8, 6.55, 17.4, 1, 1, 1].every((v, i) => close(r[i], v)) ? true : r.join(' ');
  });
  T('Warframe tab and planner: the bench\'s Arcane Thermodynamic has a tick on ability damage only when an ability of the kit takes elements; ticked, the box counts it (x5.8) and the planner gets it for the bench\'s Warframe; an exalted weapon counts it as a Warframe arcane', () => {
    if (typeof frameForgeArcaneDamageBuffs !== 'function' || !wc || !ab) return 'not loaded';
    const keep = { wiki: window.wiki, fn: window.frameForgeAbilityBuffs, idx: window.buildForgeIndex, id: frameForge.frameId, arcanes: frameForge.arcanes, on: frameForge.buffsOn };
    const kitOf = n => [{ ability: Object.assign({ name: n }, ab.abilities[n]) }], idx = { arcaneById: new Map([['th', thermoItem]]) }, stats = { strength: 1, duration: 1, range: 1, efficiency: 1 };
    try {
      window.wiki = Object.assign({}, keep.wiki || {}, { weaponCoded: wc }); window.frameForgeAbilityBuffs = () => []; window.buildForgeIndex = () => idx;
      frameForge.frameId = '/T/Excal'; frameForge.arcanes = [{ id: 'th', rank: 5 }, null]; frameForge.buffsOn = { 'arcane|Arcane Thermodynamic': true };
      const f = { id: '/T/Excal', name: 'Excalibur' };
      const box = frameAbilityDamageBox(idx, f, kitOf('Radial Javelin'), stats, () => {}), none = frameAbilityDamageBox(idx, f, kitOf('Rhino Stomp'), stats, () => {});
      const mine = framePlannerDamageBuffs(f), other = framePlannerDamageBuffs({ id: '/T/Rhino', name: 'Rhino' });
      const arcs = frameForgeWeaponArcanes(idx, { name: 'Exalted Blade', productCategory: 'Melee', uniqueName: '/T/x' }, true);
      frameForge.buffsOn = {};
      const off = framePlannerDamageBuffs(f);
      return box && /Arcane Thermodynamic x5\.8/.test(box.textContent) && box.querySelector('input[aria-label="Count Arcane Thermodynamic on ability damage"]').checked && none === null &&
        mine && mine.length === 1 && Math.abs(mine[0].amount - 4.8) < 1e-9 && other === null && off === null && arcs[0] && arcs[0].mod === thermoItem && arcs[1] === null
        ? true : JSON.stringify([box && box.textContent, !!none, mine, other, off, arcs.length]);
    } finally { window.wiki = keep.wiki; window.frameForgeAbilityBuffs = keep.fn; window.buildForgeIndex = keep.idx; frameForge.frameId = keep.id; frameForge.arcanes = keep.arcanes; frameForge.buffsOn = keep.on; }
  });
})(window.PantheonTest);
