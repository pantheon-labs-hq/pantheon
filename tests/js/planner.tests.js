// Tests for the build profiles planner (app/js/engine/planner.js): scores, fit, statuses per second, and the beam
// search over made-up mods with a made-up weapon maths. Golden values worked by hand in the comments.
'use strict';

(function (T) {
  const P = window.PantheonPlanner;
  const close = (a, b) => Math.abs(a - b) < 1e-9;

  T('planner: a measure scores 10 at the best, 10/6 less per halving, 0 at 64 times less, 10 past the best, 0 with nothing', () =>
    close(P.score(100, 100, 6), 10) && close(P.score(50, 100, 6), 10 - 10 / 6) && close(P.score(100 / 64, 100, 6), 0) &&
    close(P.score(400, 100, 6), 10) && P.score(0, 100, 6) === 0 && close(P.score(25, 100, 4), 5));

  T('planner: fit is the sliders\' weighted mean of the measured spokes; unmeasured spokes are listed; a spoke under its floor fails', () => {
    // Weapon power 8 at slider 9, crowd control 2 at slider 3: (72 + 6) / 12 = 6.5. Survival unmeasured (slider 5).
    const profile = { sliders: { survival: 5, abilityDamage: 0, weaponPower: 9, crowdControl: 3, support: 0, utility: 0 }, floors: { crowdControl: 4 } };
    const f = P.fit({ survival: null, abilityDamage: null, weaponPower: 8, crowdControl: 2, support: null, utility: null }, profile);
    return close(f.fit, 6.5) && f.unmeasured.join() === 'survival' && f.below.length === 1 && f.below[0].spoke === 'crowdControl' && !f.ok;
  });

  T('planner: statuses per second = fire rate x multishot x status chance x the type\'s share, plus forced ones; crowd control counts Cold, Impact half, x status duration, up to 20 in the baseline (Survival off there)', () => {
    // 10 shots/s x 2 multishot x 50% = 10 statuses/s; Cold is 1 of 4 parts: 2.5/s, Impact 1 of 4: 2.5/s, Slash 5/s.
    // Forced Cold 1 per pellet: +20/s. Crowd control: (22.5 + 0.5 x 2.5) x (1 + 1 status duration) = 47.5.
    const res = { fireRate: 10, multishot: 2, statusChance: 0.5, statusWeights: { Cold: 1, Impact: 1, Slash: 2 }, forcedProcs: { Cold: 1 }, statusDuration: 1 };
    // With no caps and Survival on: 47.5 and 0. The baseline counts crowd control up to 20 and leaves Survival off.
    const open = P.baseline(); open.caps = {}; open.measures.protectProcs.on = true;
    const p = P.procsPerSecond(res), m = P.weaponMeasures({ dps: 1234, result: res }, open), d = P.weaponMeasures({ dps: 1234, result: res });
    return close(p.Cold, 22.5) && close(p.Slash, 5) && close(m.crowdControl.value, 47.5) && m.weaponPower.value === 1234 && m.survival.value === 0 &&
      m.abilityDamage === null && m.support === null && m.utility === null && d.crowdControl.value === 20 && close(d.crowdControl.raw, 47.5) && d.survival === null;
  });

  T('planner: presets carry the baseline sliders and uptime; an empty profile is all 5 with no floors', () => {
    const d = P.profileFrom('defense'), e = P.profileFrom('');
    return d.sliders.crowdControl === 8 && d.uptime === 6 && d.preset === 'defense' && e.sliders.weaponPower === 5 && e.floors.survival === null && Object.keys(P.PRESETS).length === 9;
  });

  // A made-up weapon: 100 damage x (1 + damage mods) x multishot, one shot a second, 50% status (+ mods), Slash with
  // Cold from the Cold mod. Every mod drains 10 and the weapon has 30: three mods fit.
  const mod = (name, fx) => ({ mod: { name, uniqueName: '/T/' + name.replace(/\W/g, ''), fx }, rank: 5 });
  const mods = [mod('Serration', { dmg: 1.65 }), mod('Split Chamber', { ms: 0.9 }), mod('Heavy Caliber', { dmg: 1.65 }), mod('Cryo Rounds', { cold: 3 }),
    mod('Rifle Aptitude', { sc: 0.9 }), mod('Useless', {})];
  const arcanes = [mod('Primary Merciless', { dmg: 3.6 })];
  const evaluate = b => {
    const fx = k => [].concat(b.mods, [b.exilus, b.arcane]).filter(Boolean).reduce((s, x) => s + (x.mod.fx[k] || 0), 0);
    const ms = 1 + fx('ms');
    return { dps: 100 * (1 + fx('dmg')) * ms, result: { fireRate: 1, multishot: ms, statusChance: 0.5 + fx('sc'), statusWeights: { Slash: 1, Cold: fx('cold') }, statusDuration: 0 } };
  };
  const room = b => 30 - 10 * b.mods.filter(Boolean).length;
  // Serration and Heavy Caliber are one family in this test (as Serration and Amalgam Serration are in the game).
  const conflicts = list => (list.some(m => m.name === 'Serration') && list.some(m => m.name === 'Heavy Caliber') ? ['Serration and Heavy Caliber cannot be fitted together'] : []);
  const start = () => ({ weapon: { name: 'Test Rifle' }, mods: new Array(8).fill(null), exilus: null, arcane: null });
  const refs = { weaponPower: 100 * 64, crowdControl: 2, survival: 2 };

  T('planner: a damage profile takes Serration or Heavy Caliber (never both: one family) and Split Chamber, adds the arcane, and leaves the third slot empty since nothing else adds damage; capacity holds', () => {
    const profile = { sliders: { survival: 0, abilityDamage: 0, weaponPower: 10, crowdControl: 0, support: 0, utility: 0 }, floors: {} };
    const r = P.searchWeapon({ build: start(), mods, arcanes, evaluate, room, conflicts, profile, refs, doublings: 6 });
    const best = r.results[0].build, names = best.mods.filter(Boolean).map(s => s.mod.name).sort();
    // Serration (or Heavy Caliber, the same 1.65) + Split Chamber + the arcane (adds to damage here): 100 x (1 + 1.65 +
    // 3.6) x 1.9 = 1187.5. Cryo Rounds and Rifle Aptitude add no damage, so the third slot stays empty.
    return names.length === 2 && names.includes('Split Chamber') && (names.includes('Serration') !== names.includes('Heavy Caliber')) &&
      best.arcane && best.arcane.mod.name === 'Primary Merciless' && close(r.results[0].measures.weaponPower.value, 1187.5) &&
      r.shortlist[r.shortlist.length - 1] !== 'Serration' && !r.results.some(x => x.build.mods.some(m => m && m.mod.name === 'Useless')) && r.results.every(x => room(x.build) >= 0);
  });

  T('planner: a crowd-control profile takes Cryo Rounds and Rifle Aptitude; an anchored mod is always kept; missing() lists what the account lacks', () => {
    const cc = { sliders: { survival: 0, abilityDamage: 0, weaponPower: 2, crowdControl: 10, support: 0, utility: 0 }, floors: {} };
    const r = P.searchWeapon({ build: start(), mods, arcanes, evaluate, room, conflicts, profile: cc, refs, doublings: 6 });
    const names = r.results[0].build.mods.filter(Boolean).map(s => s.mod.name);
    const anchored = P.searchWeapon({ build: start(), mods, arcanes, evaluate, room, conflicts, profile: { sliders: { weaponPower: 10 }, floors: {} }, refs, anchors: { mods: ['/T/Useless'] } });
    const kept = anchored.results.every(x => x.build.mods.some(s => s && s.mod.name === 'Useless'));
    const owned = { '/T/Serration': 5, '/T/SplitChamber': 3 };
    const miss = P.missing({ mods: [mods[0], mods[1], mods[3]], arcane: arcanes[0] }, id => (id in owned ? owned[id] : null));
    return names.includes('Cryo Rounds') && names.includes('Rifle Aptitude') && kept && anchored.pinned.length === 1 &&
      miss.length === 3 && miss[0].mod.name === 'Split Chamber' && miss[0].have === 3 && miss[1].have === null && miss[2].where === 'arcane';
  });

  T('planner: a floor steers the search: weapon power 10 with crowd control at least 5 keeps Cryo Rounds in', () => {
    const profile = { sliders: { survival: 0, abilityDamage: 0, weaponPower: 10, crowdControl: 1, support: 0, utility: 0 }, floors: { crowdControl: 5 } };
    const r = P.searchWeapon({ build: start(), mods, arcanes, evaluate, room, conflicts, profile, refs, doublings: 6 });
    const top = r.results[0];
    return top.build.mods.some(s => s && s.mod.name === 'Cryo Rounds') && P.fit(P.scores(top.measures, refs, 6), profile).ok;
  });
  T('planner: starting from your config, a "prefer not to change" slot is swapped when the gain beats the cost, never at a cost of 100; a kept slot stays; the change is listed; rate() gives both fits', () => {
    // Your config fills the 3 slots the capacity allows: Useless, Split Chamber, Rifle Aptitude. Only Useless is
    // "prefer not to change"; the other two are kept.
    const mine = () => Object.assign(start(), { mods: [mods[5], mods[1], mods[4], null, null, null, null, null] });
    const profile = { sliders: { weaponPower: 10 }, floors: {} };
    const base = { mods, arcanes, evaluate, room, conflicts, profile, refs, doublings: 6 };
    const swap = P.searchWeapon(Object.assign({ build: mine(), prefer: { mods: [0] } }, base));
    const dear = P.searchWeapon(Object.assign({ build: mine(), prefer: { mods: [0] }, changeCost: 100 }, base));
    const kept = P.searchWeapon(Object.assign({ build: mine() }, base));
    const names = r => r.results[0].build.mods.filter(Boolean).map(s => s.mod.name).sort().join(',');
    const ch = swap.results[0].changes;
    const both = P.rate({ weaponPower: { value: 50 } }, { game: { weaponPower: 100 }, account: { weaponPower: 50 } }, profile, 6);
    // Swapping Useless for Serration (x2.65 damage) gains far more than 0.5 of fit; Rifle Aptitude is kept as asked.
    return (/Serration|Heavy Caliber/.test(names(swap)) && /Rifle Aptitude/.test(names(swap)) && !/Useless/.test(names(swap)) && ch.length === 1 && ch[0].where === 'slot 1' && ch[0].from.mod.name === 'Useless' &&
      /Useless/.test(names(dear)) && dear.results[0].changes.length === 0 &&
      /Useless/.test(names(kept)) && /Split Chamber/.test(names(kept)) &&
      close(both.game.weaponPower, 10 - 10 / 6) && both.account.weaponPower === 10 && close(both.fitGame.fit, 10 - 10 / 6));
  });

  T('planner: status types on the target for Galvanized and Condition Overload: each by the share of time it is there (1 - e^-(rate x duration)); crit-only statuses count; status duration lengthens them; outside types count fully', () => {
    // 1 shot/s, 50% status, Slash and Heat each half the damage: 0.25 statuses/s each, on for 6 s: 1 - e^-1.5 = 0.7769.
    const res = { fireRate: 1, multishot: 1, statusChance: 0.5, statusWeights: { Slash: 1, Heat: 1 }, statusDuration: 0, critChance: 0.5 };
    const a = P.statusTypesOn(res);
    const b = P.statusTypesOn(res, ['Viral', 'Heat']);
    // Hunter Munitions-like: Slash on 50% crits adds 0.5/s: Slash 0.75/s, 1 - e^-4.5 = 0.98889.
    const c = P.statusTypesOn(Object.assign({}, res, { ruleProcs: [{ stat: 'procOnCrit', type: 'Slash', value: 1 }] }));
    // +100% status duration: 12 s, 1 - e^-3 = 0.9502.
    const d = P.statusTypesOn(Object.assign({}, res, { statusDuration: 1 }));
    const share = (r, t) => r.types.find(x => x.type === t).share;
    const m = P.weaponMeasures({ dps: 10, result: res, statusTypes: b });
    return close(share(a, 'Slash'), 1 - Math.exp(-1.5)) && close(a.count, 2 * (1 - Math.exp(-1.5))) &&
      close(b.count, 2 + (1 - Math.exp(-1.5))) && b.types.find(x => x.type === 'Viral').from === 'outside' && share(b, 'Heat') === 1 &&
      close(share(c, 'Slash'), 1 - Math.exp(-4.5)) && close(share(d, 'Heat'), 1 - Math.exp(-3)) &&
      /Galvanized and Condition Overload counted with 2.78 status types/.test(m.weaponPower.how) && /Viral from your Warframe or companion/.test(m.weaponPower.how);
  });

  T('planner: a Kuva/Tenet/Coda bonus element is a choice the search makes (Cold here, for crowd control and for damage), kept when the build has its own; only those weapons take one', () => {
    // The made-up maths reads the bonus element: Cold adds 2 to the Cold status weight, Heat adds 60% damage.
    const ev2 = b => {
      const r = evaluate(b), v = b.valence && b.valence.element;
      if (v === 'Heat') r.dps *= 1 + b.valence.percent / 100;
      if (v === 'Cold') r.result.statusWeights.Cold += 2;
      return r;
    };
    const base = { mods, arcanes, evaluate: ev2, room, conflicts, refs, doublings: 6, valences: P.valenceChoices() };
    const cc = P.searchWeapon(Object.assign({ build: start(), profile: { sliders: { weaponPower: 1, crowdControl: 10 }, floors: {} } }, base));
    const dmg = P.searchWeapon(Object.assign({ build: start(), profile: { sliders: { weaponPower: 10 }, floors: {} } }, base));
    // A build that has its own element (owned, "only what I own") and no choices keeps it.
    const own = P.searchWeapon(Object.assign({}, base, { valences: undefined, build: Object.assign(start(), { valence: { element: 'Toxin', percent: 41 } }), profile: { sliders: { weaponPower: 10 }, floors: {} } }));
    return cc.results[0].build.valence.element === 'Cold' && dmg.results[0].build.valence.element === 'Heat' && dmg.results[0].build.valence.percent === 60 &&
      close(dmg.results[0].measures.weaponPower.value, 1187.5 * 1.6) && own.results.every(x => x.build.valence.element === 'Toxin') &&
      P.takesValence({ name: 'Kuva Nukor' }) && P.takesValence({ name: 'Dual Coda Torxica' }) && P.takesValence({ name: 'Tenet Exec' }) && !P.takesValence({ name: 'Nukor' }) && !P.takesValence({ name: 'Kuvael' }) &&
      P.VALENCE_ELEMENTS.length === 7;
  });

  T('planner: a Warframe\'s weapons (not the Drifter\'s, Duviri\'s or the Doppelganger\'s); mastery rank allows a weapon at or under it, or one owned; no account allows all; headshots are in the fight, 0 by default', () =>
    P.forWarframes({ uniqueName: '/Lotus/Weapons/Tenno/Grimoire/TnGrimoire' }) && !P.forWarframes({ uniqueName: '/Lotus/Weapons/Tenno/Grimoire/TnDoppelgangerGrimoire' }) &&
    !P.forWarframes({ uniqueName: '/Lotus/Weapons/Operator/Melee/DrifterTazer/DrifterTazerPlayerWep' }) && !P.forWarframes({ uniqueName: '/Lotus/Types/Friendly/PlayerControllable/Weapons/DuviriDualSwordsWeapon' }) &&
    P.masteryAllows({ masteryReq: 14 }, 14, null) && !P.masteryAllows({ masteryReq: 15 }, 14, null) && P.masteryAllows({ masteryReq: 15 }, 14, { rank: 3 }) && P.masteryAllows({ masteryReq: 30 }, null, null) &&
    P.baseline().fight.weakPointShare === 0 && P.baseline().fight.weakPointMultiplier === 3);

  T('planner: reach in a crowd: falloff in a straight line, its mean over a blast (2/3 with half at the edge), enemies hit by a blast, punch-through and a melee swing with follow-through; one target is always 1', () => {
    const half = { StartRange: 0, EndRange: 4, Reduction: 0.5 };
    const crowd = { size: 10, spacing: 2 };
    const a = P.crowdHits('area', { radius: 4, falloff: half }, crowd);        // 1 + pi x 16 / 4 = 13.6, held at 10: 1 + 9 x 2/3 = 7
    const l = P.crowdHits('line', { punchThrough: 3 }, crowd);                 // 1 + 3 / 2 = 2.5
    const m = P.crowdHits('arc', { range: 3, followThrough: 0.5 }, { size: 10, spacing: 3 }); // n = 1 + pi/2; (1 - 0.5^n) / 0.5
    const n = 1 + Math.PI / 2;
    const one = P.crowdHits('area', { radius: 10, falloff: half }, { size: 1, spacing: 1 });
    return close(P.falloffAt({ StartRange: 10, EndRange: 20, Reduction: 0.5 }, 15), 0.75) && P.falloffAt(null, 99) === 1 && P.falloffAt(half, 9) === 0.5 &&
      Math.abs(P.discMean(half, 4) - 2 / 3) < 1e-3 && a.targets === 10 && Math.abs(a.factor - 7) < 1e-2 && close(l.factor, 2.5) &&
      close(m.targets, n) && close(m.factor, (1 - Math.pow(0.5, n)) / 0.5) && one.targets === 1 && one.factor === 1;
  });

  T('planner: a build\'s reach adds its attacks by their share (a shotgun-like hit loses 25% at 15 m, a blast hits 10); Weapon power blends one target and the crowd on the log scale; crowds come with the presets', () => {
    const parts = [{ name: 'Pellets', shotType: 'Hit-Scan', falloff: { StartRange: 10, EndRange: 20, Reduction: 0.5 }, share: 0.4 },
      { name: 'Explosion', shotType: 'AoE', falloff: { StartRange: 0, EndRange: 4, Reduction: 0.5 }, share: 0.6 }];
    const r = P.reach(parts, { crowd: { size: 10, spacing: 2, distance: 15 }, punchThrough: 0 });
    // Single: 0.4 x 0.75 + 0.6 = 0.9. Crowd: 0.3 + 0.6 x 7 = 4.5. Targets: 0.4 + 6 = 6.4.
    return close(r.single, 0.9) && Math.abs(r.crowd - 4.5) < 1e-2 && Math.abs(r.targets - 6.4) < 1e-6 && r.lines.length === 2 &&
      close(P.blendReach(100, 400, 0.5), 200) && P.blendReach(100, 400, 0) === 100 &&
      P.crowdOf({ preset: 'boss' }).size === 1 && P.crowdOf({}).size === 6 && P.profileFrom('defense').crowd.size === 12 && P.crowdOf({ preset: 'defense', crowd: { size: 3 } }).size === 3;
  });

  T('planner: melee styles: heavy attacks every wind-up plus the swings that rebuild the combo, slams every n seconds over their radius, normal swings unchanged; the baseline is combo x4, normal swings, Incarnon form half the time', () => {
    // Heavy at combo x3, kept x1: 40 swings (40 s at 1 a second) + 1 s wind-up: (600 + 100 x 40) / 41 / 100 = 1.122.
    const res = { fireRate: 1, multishot: 1, strikeFactor: 1, perShot: 100, heavy: { combo: 3, comboAfter: 1, windUp: 1 }, meleeExtra: { hitsPerTier: 20 } };
    const h = P.meleeStyle(res, { heavyToHealth: 600, healthDps: 100 }, { meleeAttack: 'heavy' });
    // Slam x3 every 1.5 s against 2 swings a second: 3 / 1.5 / 2 = 1.
    const s = P.meleeStyle({ fireRate: 2, multishot: 1, perShot: 100, slam: { hit: 300, radius: 5, edge: 0.5, multiplier: 3 } }, null, { meleeAttack: 'slam', slamSeconds: 1.5 });
    const n = P.meleeStyle(res, null, { meleeAttack: 'normal' });
    const f = P.baseline().fight;
    return close(h.factor, 4600 / 41 / 100) && close(h.rate, 1) && close(s.factor, 1) && s.area.radius === 5 && close(s.area.falloff.Reduction, 0.5) && close(s.rate, 1 / 1.5) &&
      n.factor === 1 && f.comboMultiplier === 4 && f.meleeAttack === 'normal' && f.incarnonShare === 0.5;
  });

  T('planner: the wiki\'s multi-target rules: Boar\'s 3 beams chaining to 2 at 80%, Torid\'s 2.3 m impact chaining to 5 at 75%, Torid\'s 10 s cloud, Vectis\'s headshot blast by the headshot share; one target gains only from the scale', () => {
    const crowd = { size: 10, spacing: 3, distance: 12 };
    const part = (w, a, shotType, hs) => [{ name: a, shotType, falloff: null, share: 1, rule: P.reachRule(w, a, hs) }];
    // Boar: 1 enemy on the line, x3 beams on separate enemies, each chaining to 2 (0.8 + 0.64): 3 x 2.44 = 7.32 over 9 enemies.
    const boar = P.reach(part('Boar Prime', 'Incarnon Form', 'Hit-Scan'), { crowd, punchThrough: 0 });
    // Torid: 1 + pi x 2.3² / 9 = 2.847 within the impact, each chaining 5 (0.75 ... 0.75^5 = 2.288): 2.847 x 3.288 = 9.36.
    const torid = P.reach(part('Torid', 'Incarnon Form', 'Hit-Scan'), { crowd, punchThrough: 5 });
    const n = 1 + Math.PI * 2.3 * 2.3 / 9, ch = [1, 2, 3, 4, 5].reduce((s, k) => s + Math.pow(0.75, k), 0);
    const cloud = P.reach(part('Torid', 'Poison Cloud', 'AoE'), { crowd: { size: 1 }, punchThrough: 0 });
    const vec = P.reachRule('Vectis Prime', 'Incarnon Form Headshot AoE', 0.5), none = P.reachRule('Braton', 'Normal Attack', 0);
    const alone = P.reach(part('Boar Prime', 'Incarnon Form', 'Hit-Scan'), { crowd: { size: 1 }, punchThrough: 0 });
    return Math.abs(boar.crowd - 7.32) < 1e-9 && Math.abs(boar.targets - 9) < 1e-9 && Math.abs(torid.crowd - n * (1 + ch)) < 1e-9 && torid.targets === 10 &&
      /every second for 10 s/.test(cloud.lines[0]) && cloud.single === 10 && vec.scaleNow === 1 && none === null && alone.crowd === 1 && alone.single === 1 &&
      P.REACH_RULES.every(r => r.source && r.note && r.weapons.length);
  });

  T('planner: Incarnon perks: a variant\'s own values, base damage spread over the main hit\'s types, crit and status to every attack (the form\'s own status where the wiki gives one), normal-only perks left out of the form; the search picks one per tier', () => {
    const I = window.PantheonIncarnon;
    const prime = I.tiersFor('Braton Prime'), mk1 = I.tiersFor('MK1-Braton');
    const reverie = prime[0].find(x => x.name === 'Daring Reverie'), parallel = prime[2].find(x => x.name === 'Critical Parallel');
    // Braton Prime: +4 base damage, +18% crit, +0.2x; MK1-Braton: +28 damage, +18%, +0.5x (the table's columns).
    const rec = { damagePerShot: [10, 10, 0], totalDamage: 20, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, multishot: 1, fireRate: 5, magazineSize: 30, reloadTime: 2 };
    const a = I.applyPerks(rec, [reverie, parallel], false, true);
    const side = I.applyPerks(rec, [reverie], true, false);
    const boarEB = I.tiersFor('Boar')[2].find(x => x.name === 'Elemental Balance');
    const chamber = I.tiersFor('Boltor')[1].find(x => x.name === 'Extended Volley');
    // A made-up search: one tier whose second choice adds damage; the first changes nothing counted and is never offered.
    const tiers = [[{ id: 'evo2:Nothing', fx: {} }, { id: 'evo2:Power', fx: { dmg: 10 } }]];
    const ev = b => { const r = evaluate(b); if (b.perks && b.perks[0] && b.perks[0].id === 'evo2:Power') r.dps *= 2; return r; };
    const r = P.searchWeapon({ build: start(), mods, arcanes, evaluate: ev, room, conflicts, profile: { sliders: { weaponPower: 10 }, floors: {} }, refs, doublings: 6, perkTiers: tiers });
    return reverie.fx.dmg === 4 && mk1[0][0].fx.dmg === 28 && parallel.fx.cm === 0.2 && mk1[2][0].fx.cm === 0.5 &&
      close(a.totalDamage, 24) && close(a.damagePerShot[0], 12) && close(a.criticalChance, 0.28) && close(a.criticalMultiplier, 2.2) &&
      close(side.totalDamage, 20) && close(I.applyPerks(rec, [boarEB], true, true).procChance, 1.06) && close(I.applyPerks(rec, [boarEB], false, true).procChance, 0.22) &&
      I.applyPerks(rec, [chamber], true, true).magazineSize === 30 && I.applyPerks(rec, [chamber], false, true).magazineSize === 50 &&
      r.results[0].build.perks[0].id === 'evo2:Power' && I.tiersFor('Not A Weapon').length === 0 &&
      I.FAMILIES.every(f => f.tiers.every(t => t.every(c => Object.values(c.fx).every(v => !Array.isArray(v) || v.length === f.weapons.length))));
  });

  T('planner: conditional perks: a condition\'s part counts only while ticked; parts worked out from the build (below half health over the kill, the last shot over the magazine, stacks from headshots, x21 on non-crits); melee forms; wide beams hit beside the line', () => {
    const I = window.PantheonIncarnon;
    const rec = { damagePerShot: [10, 10, 0], totalDamage: 20, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.1, multishot: 1, fireRate: 5, magazineSize: 30, reloadTime: 2 };
    const haven = I.tiersFor('Lato Prime')[0].find(x => x.name === 'Haven Foray');           // +2, +34 with Overshields
    const off = I.applyPerks(rec, [haven], false, true, [], {}), on = I.applyPerks(rec, [haven], false, true, [], { overshields: true });
    const fatal = I.tiersFor('Zylok')[2].find(x => x.name === 'Fatal Affliction');
    // Below half health at +100%: the second half dies twice as fast: 2 / (1 + 1/2) = 4/3, finalDamage +1/3.
    const hit = I.tiersFor('Dread')[0].find(x => x.name === 'Hitman\'s Opportunity');
    const dh = I.derivePerks([hit], { res: {}, base: {} });
    // Final Fusillade: +3 multishot on the last of 5 shots: +0.6 a shot on average, against base multishot 1.
    const ff = I.tiersFor('Torid')[0].find(x => x.name === 'Final Fusillade');
    const dl = I.derivePerks([ff], { res: { magazine: 5 }, base: { multishot: 1 } });
    // Headcracker: +7.5% fire rate per stack, 10 max, 4 s, 50% chance: 10 hits/s x 40% headshots x 0.5 x 4 s = 8 stacks: +60%.
    const mm = I.tiersFor('Felarx')[1].find(x => x.name === 'Mounting Momentum'), momentum = inForm => I.derivePerks([mm], { res: { magazine: 6 }, inForm, base: {} }).sum.fireRate || 0;
    const hc = I.tiersFor('Ballistica')[0].find(x => x.name === 'Headcracker');
    const dhc = I.derivePerks([hc], { res: { fireRate: 10, multishot: 1 }, hs: 0.4, base: {} });
    // Devouring Attrition at 20% crit, x2: avg crit 1.2; non-crits 80% x 0.5 x 20 = 8 extra: finalDamage + 8 / 1.2.
    const att = I.tiersFor('Laetum')[3].find(x => x.name === 'Devouring Attrition');
    const da = I.derivePerks([att], { res: { critChance: 0.2, avgCrit: 1.2 }, base: {} });
    const skana = I.meleeFormOf('Skana Prime'), bo = I.meleeFormOf('MK1-Bo'), ruvox = I.meleeFormOf('Ruvox');
    const conv = I.formRecord({ damagePerShot: [30, 10, 5] }, ruvox);
    // A wide beam (Furis: 2 m) at 2 m spacing: 1 + 2 / 2 = 2 across.
    const furis = P.reach([{ name: 'Incarnon Form', shotType: 'Hit-Scan', falloff: null, share: 1, rule: P.reachRule('Furis', 'Incarnon Form', 0) }], { crowd: { size: 10, spacing: 2 }, punchThrough: 0 });
    return close(off.totalDamage, 22) && close(on.totalDamage, 56) && I.perksSum([fatal], false, [], {}).damagePerStatusType === 0.4 &&
      close(dh.sum.finalDamage, 1 / 3) && close(dl.sum.multishot, 0.6) && close(dhc.sum.fireRate, 0.6) && close(da.sum.finalDamage, 8 / 1.2) &&
      close(momentum(false), 0.6) && momentum(true) === 0 && skana.sum.damage === 1 && bo.sum.range === 4 && conv.damagePerShot[0] === 0 && conv.damagePerShot[1] === 40 && I.meleeFormOf('Braton') === null &&
      close(furis.crowd, 2) && I.avgStacks(10, 5) === (0 + 1 + 2 + 3 + 4 + 5 * 5) / 10 && I.tiersFor('Thalys').length === 4 && Object.keys(I.WHEN).length === 12;
  });

  T('planner (s35): Incarnon form time from the charge rule: weak-point hits (or any direct hit for Torid) fill it, its rounds last at the form\'s fire rate; melee re-enters at its combo', () => {
    // Braton: 10 rounds a weak-point hit, 200 rounds. 10 shots/s at 50% headshots: 5 hits/s, filled in 200 / 50 = 4 s;
    // the form fires 5 a second: 40 s. Share 40 / 44. Catalyst-like +50%: 200 / 75 s to fill.
    const info = { gain: 10, charges: 200, ammoCost: 1 };
    const b = P.incarnonUptime('Braton', info, { fireRate: 10, multishot: 1 }, { fireRate: 5 }, 0.5, 1);
    const fast = P.incarnonUptime('Braton', info, { fireRate: 10, multishot: 1 }, { fireRate: 5 }, 0.5, 1.5);
    const never = P.incarnonUptime('Braton', info, { fireRate: 10, multishot: 1 }, { fireRate: 5 }, 0, 1);
    // Torid charges on any direct hit: 34 a hit, 170 rounds, 1 shot/s: 5 s; 170 rounds at 5 a second: 34 s.
    const t = P.incarnonUptime('Torid', { gain: 34, charges: 170, ammoCost: 1 }, { fireRate: 1, multishot: 1 }, { fireRate: 5 }, 0, 1);
    // With reloads: 45 shots at 10/s = 4.5 s, then 2.4 s: firing 4.5 / 6.9 of the time.
    const rl = P.incarnonUptime('Braton', info, { fireRate: 10, multishot: 1, magazineShots: 45, reload: 2.4 }, { fireRate: 5 }, 0.5, 1);
    // Melee: 180 s, entry at x6 (100 hits at 2 a second); normal swings rebuild it inside the form: out only for the
    // 1 s wind-up. Heavy attacks at combo x4 spend it: 50 s more.
    const res = { heavy: { windUp: 1 }, meleeExtra: { hitsPerTier: 20 } };
    const mn = P.meleeUptime(180, 6, res, { meleeAttack: 'normal' }, 2), mh = P.meleeUptime(180, 6, res, { meleeAttack: 'heavy', comboMultiplier: 4 }, 2);
    return close(b.share, 40 / 44) && close(b.fill, 4) && close(fast.fill, 200 / 75) && never.share === 0 && /never charges/.test(never.text) &&
      close(t.share, 34 / 39) && close(rl.fill, 200 / (10 * 5 * 4.5 / 6.9)) && close(mn.share, 180 / 181) && close(mh.share, 180 / 231) &&
      P.incarnonUptime('Braton', null, {}, {}, 0.5) === null && P.baseline().fight.incarnonFrom === 'charge' && P.baseline().fight.stance === 'best';
  });

  T('planner (s35): stance combos (best timed combo, damage and hits a second against plain swings, forced knockdowns as crowd control), heavy slams, reloads in direct hits', () => {
    const row = { name: 'Test Dervish', class: 'Sword', combos: { Neutral: { name: 'Flurry', dmg: 1400, hits: 5, seconds: 2, procs: { Knockdown: 1, Knockback: 1 } },
      'Forward Block': { name: 'Impale', dmg: 800, hits: 3, seconds: 1.5 }, Heavy: { name: 'Cut', dmg: 1000, hits: 2 } } };
    const best = P.stanceCombo(row);
    const res = { fireRate: 1, multishot: 1, strikeFactor: 1, perShot: 100, heavy: { combo: 3, comboAfter: 1, windUp: 1 }, meleeExtra: { hitsPerTier: 20 },
      slam: { heavyHit: 900, heavyRadius: 8, heavyEdge: 0.7, heavyMultiplier: 3, radius: 7, hit: 200, edge: 0.5, multiplier: 2 } };
    // Neutral: 1400% over 2 s = 7 hits' damage a second against plain swings' 1; 5 hits over 2 s = 2.5 a second.
    const n = P.meleeStyle(res, null, { meleeAttack: 'normal' }, best);
    // Heavy slam at x3, back to x1: 40 swings (40 s) + 1 s: (900 / 100 + 40) / 41 plain swings' damage.
    const hs = P.meleeStyle(res, null, { meleeAttack: 'heavySlam' }, null);
    // Knockdown 1 + Knockback 0.5 every 2 s at attack speed 1: 0.75 a second.
    const cc = P.stanceCcPerSecond(best.combo, 1);
    const m = P.weaponMeasures({ dps: 10, result: { fireRate: 1, multishot: 1, statusChance: 0, statusWeights: {} }, reach: { stanceCc: cc } });
    const list = P.stancesFor({ a: row, b: Object.assign({}, row, { name: 'Other', combos: { Neutral: { dmg: 100, hits: 1, seconds: 1 } } }), c: Object.assign({}, row, { name: 'Conclave', conclaveOnly: true }) }, 'Sword');
    // 10 shots in 2 s, 2 s reload: half the time against the crowd; a 5 s kill takes 2 reloads: 5 / 9.
    const rl = P.reloadFactors({ magazineShots: 10, fireRate: 5, reload: 2 }, 5), quick = P.reloadFactors({ magazineShots: 10, fireRate: 5, reload: 2 }, 1);
    return best.combo.block === 'Neutral' && close(n.factor, 7) && close(n.rate, 2.5) && close(n.hitsFactor, 2.5) && /Test Dervish/.test(n.text) &&
      close(hs.factor, 49 / 41) && close(hs.slamShare, 9 / 49) && hs.area.radius === 8 && close(hs.area.falloff.Reduction, 0.3) && close(hs.heavySlamPerSec, 1 / 41) &&
      close(cc, 0.75) && close(m.crowdControl.raw, 0.75) && list.length === 2 && list[0].name === 'Test Dervish' &&
      close(rl.crowd, 0.5) && close(rl.single, 5 / 9) && quick.single === 1;
  });

  T('planner (s35): melee forms\' extra attacks counted like the weapon\'s hits; pellets over the spread; chains on beams that are not Incarnons; the wiki corrections to the attack table', () => {
    const I = window.PantheonIncarnon;
    // Destreza's 5 rapiers of 711 on each heavy, 0.1 heavies a second, 2 damage a second per base damage a second:
    // 711 a second on one target, through every body of a crowd of 10: 7110.
    const d = P.formExtras([{ name: 'rapiers', on: 'heavy', damage: 711, count: 5, line: true }], { perBase: 2, heavyPerSec: 0.1, crowd: { size: 10, spacing: 3 } });
    // Dual Ichor's field (350 over 4 m) a kill, 1 kill a second: none on the dead target; 1 + pi x 16 / 9 enemies.
    const k = P.formExtras([{ on: 'kill', damage: 350, radius: 4 }], { perBase: 2, killsPerSec: 1, crowd: { size: 10, spacing: 3 } });
    const thalys = I.formHits(I.meleeFormOf('Thalys'), [{ fx: { shardScale: 0.5 } }, { fx: { shardHeavy: 2 } }]);
    // 8 pellets over a 10° cone at 12 m: radius 12 tan 5° = 1.05 m; 1 + pi r² / 9 = 1.385 enemies share a shot.
    const r = 12 * Math.tan(5 * Math.PI / 180);
    const pel = P.reach([{ name: 'hit', shotType: null, falloff: null, share: 1, rule: null }], { crowd: { size: 10, spacing: 3, distance: 12 }, punchThrough: 0, pellets: { multishot: 8, spread: 10 } });
    const amp = P.reachRule('Amprex', '', 0), tg = P.reachRule('Tenet Glaxion', 'Normal Attack', 0);
    const table = { id: { name: 'V', attacks: [{ name: 'Form', damage: { Cold: 5 }, falloff: { EndRange: 0.15, Reduction: 0 } }, { name: 'Other', damage: { Cold: 5 } }] } };
    const fixed = window.PantheonAttacks.applyCorrections(table, { weapons: { id: { attacks: { Form: { set: { 'damage.Cold': 150, 'falloff.EndRange': 0.5, punchThrough: 0.5 }, conflict: 'test', source: 'wiki' } } } } });
    const fa = fixed.id.attacks[0];
    return close(d.single, 711) && close(d.crowd, 7110) && k.single === 0 && close(k.crowd, 700 * (1 + Math.PI * 16 / 9)) &&
      I.meleeFormOf('Destreza Prime').hits[0].damage === 765 && thalys.length === 2 && thalys[0].base === 0.375 && thalys[1].on === 'heavy' && thalys[1].base === 2 &&
      close(pel.targets, 1 + Math.PI * r * r / 9) && close(pel.crowd, 1) && amp && amp.chain.count === 3 && amp.chain.keep === 0.5 && tg.chain.range === 8 &&
      P.reachRule('Glaxion', '', 0) === null && P.reachRule('Amprex', 'Incarnon Form', 0) === null &&
      fa.damage.Cold === 150 && fa.falloff.EndRange === 0.5 && fa.falloff.Reduction === 0 && fa.punchThrough === 0.5 && fa._corrections.conflict === 'test' &&
      table.id.attacks[0].damage.Cold === 5 && !fixed.id.attacks[1]._corrections;
  });

  T('planner (s35): the remaining perks: King\'s Gambit by the headshot share, Neurotoxin\'s uptime, first-hit perks, Mounting Momentum, charge gain, Stug\'s blast and Torid\'s cloud, Devastation Cascade on the charged blast only, Flashing Bleed', () => {
    const I = window.PantheonIncarnon, find = (w, n) => [].concat(...I.tiersFor(w)).find(x => x.name === n);
    // King's Gambit: weak points at 20% + 150% of 20% = 50% crit, x2; bodies none. Half headshots: (0.5 x 1.5 + 0.5) / 1.2.
    const kg = find('Sicarus', 'King\'s Gambit');
    const k5 = I.derivePerks([kg], { res: { critChance: 0.2, critMultiplier: 2, avgCrit: 1.2 }, hs: 0.5, base: { criticalChance: 0.2 } });
    const k0 = I.derivePerks([kg], { res: { critChance: 0.2, critMultiplier: 2, avgCrit: 1.2 }, hs: 0, base: { criticalChance: 0.2 } });
    // Neurotoxin: 10 hits/s x 10% headshots = 1 a second, 3 s: up 1 - e^-3; +70% of base 50 against 100 before mods.
    const nt = I.derivePerks([find('Dual Toxocyst', 'Neurotoxin')], { res: { fireRate: 10, multishot: 1, preTotal: 100, baseTotal: 50 }, hs: 0.1, base: {} });
    // Vicious Promise: 1 hit in 4 a kill: +10% crit chance, +2x on a base x2 = +100% crit damage, a quarter.
    const vp = I.derivePerks([find('Paris', 'Vicious Promise')], { res: {}, hitsToKill: 4, base: { criticalMultiplier: 2 } });
    const rrh = I.derivePerks([find('Sibear', 'Red Right Hand')], { res: {}, hitsToKill: 4, base: { criticalMultiplier: 2 } });
    const rrhOn = I.derivePerks([find('Sibear', 'Red Right Hand')], { res: {}, hitsToKill: 4, base: { criticalMultiplier: 2 }, when: { justSwitched: true } });
    const mm = I.derivePerks([find('Felarx', 'Mounting Momentum')], { res: { magazine: 6 }, base: {} });
    const stug = find('Stug', 'Overcharge Blast'), torid = find('Torid', 'Renewed Horror');
    const cascade = find('Onos', 'Devastation Cascade');
    const rec = { criticalChance: 0.2, criticalMultiplier: 2 };
    return close(k5.sum.finalDamage, 1.25 / 1.2 - 1) && close(k0.sum.finalDamage, 1 / 1.2 - 1) &&
      close(nt.sum.finalDamage, (1 - Math.exp(-3)) * 0.7 * 0.5) && close(vp.sum.critChanceFlat, 0.1) && close(vp.sum.critDamage, 0.25) &&
      !rrh.sum.critDamage && close(rrhOn.sum.critDamage, 0.25) && close(mm.sum.fireRate, 0.6) &&
      I.chargeGainScale([find('Felarx', 'Incarnon Catalyst')]) === 1.5 && I.chargeGainScale([]) === 1 &&
      I.reachMods([stug], false, { energy700: true }, 5).radiusScale === 1.5 && I.reachMods([stug], false, {}, 5).radiusScale === 1 &&
      close(I.reachMods([torid], false, { reloadEmpty: true }, 5).cloudScale, 1.2) &&
      close(I.applyPerks(rec, [cascade], true, false, [], {}, 'Incarnon Form Charge Attack').criticalChance, 0.7) &&
      I.applyPerks(rec, [cascade], true, true, [], {}, 'Incarnon Form Held Damage').criticalChance === 0.2 &&
      I.applyPerks(rec, [cascade], false, true, [], {}, 'Incarnon Form Charge Attack').criticalChance === 0.2 &&
      I.slashOnImpact([find('Magistar', 'Flashing Bleed')]) === 0.5 && I.counts(kg) && I.counts(find('Felarx', 'Dual-Mode Chamber'));
  });

  T('planner: far below the game\'s best (scored 0 on the page), the search still climbs: twice the damage scores higher; nothing at all is held at -10', () => {
    // Against a best of 1e9, 100 and 200 both show 0; the search sees 10 + (10/6) x log2(1e-7) = -28.8, held at -10,
    // so it compares 100 with 200 through a best of 1e5 here: -6.6 and -5.0.
    const profile = { sliders: { weaponPower: 10 }, floors: {} };
    const m = v => ({ weaponPower: { value: v } });
    const near = P.objective(m(200), profile, { weaponPower: 1e5 }, 6) > P.objective(m(100), profile, { weaponPower: 1e5 }, 6);
    return P.score(100, 1e9, 6) === 0 && near && P.objective(m(0), profile, { weaponPower: 1e5 }, 6) === -10 &&
      close(P.objective(m(100), profile, { weaponPower: 1e5 }, 6), 10 + (10 / 6) * Math.log2(1e-3));
  });

  // ---- s36: sensitivity (E1), confidence flags (E2), variety (F1) ----
  T('planner: sensitivity moves each guessed setting to half and double (guns: crowd, distance, wide beams, crowd-control ceiling; headshots at 0 skipped; melee: combo instead), on copies', () => {
    // Steel Path: crowd 10 / 3 m / 70% / 12 m. Share x2 = 1.4 is held at 100%. Baseline: wide 1 m, ceiling 20, headshots 0.
    const prof = P.profileFrom('steelPath'), sc = P.baseline();
    const g = P.sensitivityVariants(prof, sc, { melee: false }), m = P.sensitivityVariants(prof, sc, { melee: true });
    const ids = list => list.variants.map(v => v.id + ':' + v.dir).join(',');
    const share = g.variants.find(v => v.id === 'crowd.share' && v.dir === 'double'), size = g.variants.find(v => v.id === 'crowd.size' && v.dir === 'half');
    const combo = m.variants.find(v => v.id === 'fight.comboMultiplier' && v.dir === 'double');
    return g.variants.length === 12 && ids(g) === 'crowd.size:half,crowd.size:double,crowd.spacing:half,crowd.spacing:double,crowd.share:half,crowd.share:double,crowd.distance:half,crowd.distance:double,fight.wideWidth:half,fight.wideWidth:double,caps.crowdControl:half,caps.crowdControl:double' &&
      g.skipped.join() === 'headshot share 0%' && share.to === 1 && share.text === 'share of the fight against groups 70% → 100%' && share.profile.crowd.share === 1 &&
      size.profile.crowd.size === 5 && prof.crowd.size === 10 && sc.fight.comboMultiplier === 4 &&
      m.variants.length === 10 && combo.scoring.fight.comboMultiplier === 8 && !m.variants.some(v => v.id === 'crowd.distance' || v.id === 'fight.weakPointShare');
  });

  T('planner: sensitivity says which card moves and with what; a swap of near-equal fits (within 0.05) is no flip; a build that falls under a floor drops below those that pass', () => {
    const base = [{ ok: true, fit: 8 }, { ok: true, fit: 7 }, { ok: true, fit: 6 }];
    const steady = P.sensitivity(base, [{ id: 'a', text: 'A', dir: 'half', fits: [{ ok: true, fit: 7.5 }, { ok: true, fit: 7 }, { ok: true, fit: 6 }] },
      { id: 'c', text: 'C', dir: 'double', fits: [{ ok: true, fit: 7 }, { ok: true, fit: 7.03 }, { ok: true, fit: 6 }] }]);
    const flip = P.sensitivity(base, [{ id: 'b', text: 'B', dir: 'double', fits: [{ ok: true, fit: 6.9 }, { ok: true, fit: 7 }, { ok: true, fit: 6 }] },
      { id: 'd', text: 'D', dir: 'half', fits: [{ ok: false, fit: 9 }, { ok: true, fit: 7 }, { ok: true, fit: 6 }] }]);
    const c0 = flip.cards[0].flips;
    return steady.steady && steady.cards.every(c => c.steady) && !flip.steady && flip.cards[2].steady === false &&
      c0.length === 2 && c0[0].id === 'b' && c0[0].from === 1 && c0[0].to === 2 && c0[1].id === 'd' && c0[1].to === 3 &&
      flip.cards[1].flips[0].to === 1 && P.rankOrder([{ ok: true, fit: 1 }, { ok: true, fit: 1.04 }]).join() === '0,1';
  });

  T('planner: variety folds a build one change away under the first and keeps at most two builds of a weapon', () => {
    const mod = n => ({ mod: { uniqueName: '/m/' + n, name: 'M' + n }, rank: 5 });
    const b = ns => ({ mods: ns.map(mod).concat(new Array(8 - ns.length).fill(null)), exilus: null, arcane: null });
    const A = { uniqueName: '/w/A' }, B = { uniqueName: '/w/B' };
    const list = [{ weapon: A, build: b([1, 2, 3, 4]) }, { weapon: A, build: b([1, 2, 3, 5]) }, { weapon: A, build: b([6, 7, 8, 1]) },
      { weapon: A, build: b([9, 10, 11, 12]) }, { weapon: B, build: b([1, 2]) }, { weapon: B, build: b([1, 2, 3]) }];
    const out = P.foldVariety(list, { perWeapon: 2, top: 8 });
    const f = out[0].folded;
    return out.length === 3 && out[0] === list[0] && out[1] === list[2] && out[2] === list[4] &&
      f.length === 2 && f[0].why === 'near' && f[0].diff.out.join() === 'M4 (5)' && f[0].diff.in.join() === 'M5 (5)' && f[1].why === 'more' &&
      out[2].folded.length === 1 && out[2].folded[0].diff.out.length === 0 && out[2].folded[0].diff.in.join() === 'M3 (5)' &&
      P.foldVariety(list, { perWeapon: 2, top: 1 }).length === 1;
  });

  T('planner: confidence flags: reach names its rule and the rule\'s guess, a blast radius read off the falloff, and the crowd; the measures carry their sources, judgements flagged in the "how" line', () => {
    const crowd = { size: 10, spacing: 3, share: 0.7, distance: 12 };
    const boar = P.reach([{ name: 'Incarnon Form', shotType: null, falloff: null, share: 1, rule: P.reachRule('Boar', 'Incarnon Form', 0) }], { crowd });
    const blast = P.reach([{ name: 'Blast', shotType: 'AoE', falloff: { StartRange: 0, EndRange: 5, Reduction: 0.5 }, share: 1 }], { crowd });
    const sB = P.reachSources(boar.basis, { crowd }), sA = P.reachSources(blast.basis, { crowd });
    const merged = P.mergeSources([{ kind: 'judgement', what: 'x' }, { kind: 'export', what: 'y' }], [{ kind: 'judgement', what: 'x' }, { kind: 'wiki', what: 'z', page: 'P' }]);
    const ev = { dps: 100, result: { fireRate: 1, statusChance: 0 }, sources: sA };
    const m = P.weaponMeasures(ev);
    const by = P.sourcesByKind(m.weaponPower.sources);
    return boar.basis.rules.length === 1 && sB.some(s => s.kind === 'rule' && s.page === 'Boar Incarnon Genesis') &&
      sB.some(s => s.kind === 'judgement' && /separate enemies/.test(s.what)) && sB.some(s => /^the crowd: 10 enemies 3 m apart, 70%/.test(s.what)) &&
      blast.basis.blastFromFalloff && sA.some(s => /falloff's end range/.test(s.what)) && !boar.basis.blastFromFalloff &&
      merged.map(s => s.kind).join() === 'export,wiki,judgement' && P.judgementText(merged) === ' [⚑ judgement: x]' && P.judgementText([]) === '' &&
      m.weaponPower.sources[0].kind === 'export' && /\[⚑ judgement: .*falloff's end range/.test(m.weaponPower.how) && by.wiki.some(s => s.page === 'Damage') &&
      m.crowdControl.sources.some(s => s.kind === 'judgement' && /up to 20/.test(s.what)) && / judgement: /.test(m.crowdControl.how) &&
      P.perkSources({ name: 'Mounting Momentum', source: 'Felarx', derive: {} }).map(s => s.kind).join() === 'rule,judgement';
  });

  T('planner: plain words (s36): a one-line verdict in game words, and each moved guess says what it means for the player', () => {
    // Damage 7 (6.5-8.5: strong), 3.2 enemies hit in a group fight (crowds), crowd control 4.5 (some), 2 Forma.
    const r = { game: { weaponPower: 7, crowdControl: 4.5 }, measures: { weaponPower: { reach: { targets: 3.2, share: 0.7 } } }, forma: 2 };
    const solo = { game: { weaponPower: 9, crowdControl: 1 }, measures: { weaponPower: { reach: { targets: 1, share: 0 } } }, forma: 0 };
    const g = P.sensitivityVariants(P.profileFrom('steelPath'), P.baseline(), { melee: false }).variants;
    const share = g.find(v => v.id === 'crowd.share' && v.dir === 'half');
    const flip = P.sensitivity([{ ok: true, fit: 8 }, { ok: true, fit: 7 }], [{ id: share.id, text: share.text, plain: share.plain, dir: 'half', fits: [{ ok: true, fit: 6 }, { ok: true, fit: 7 }] }]);
    return P.plainVerdict(r).join(' · ') === 'Strong damage · Hits crowds (about 3 enemies) · Some crowd control · Needs up to 2 Forma' &&
      P.plainVerdict(solo).join(' · ') === 'Top damage · No Forma needed' && share.plain === 'if you fight fewer groups' &&
      flip.cards[0].flips[0].plain === 'if you fight fewer groups' && g.every(v => v.plain);
  });
  // s46: effects on the enemies round the one hit, counted in the crowd (the owner's four most fitted with no maths).
  T('planner: Secondary Irradiate deals its share of a hit to the others within reach while the target holds 10 Radiation stacks; nothing against one enemy or with no Radiation', () => {
    const it = [{ name: 'Secondary Irradiate', text: 'On hitting enemies afflicted by 10 stacks of <DT_RADIATION_COLOR>Radiation:\r\nDeal 180% of the hit damage to enemies within 7m.' }];
    const res = { fireRate: 5, multishot: 1, statusChance: 1, statusWeights: { Radiation: 1 }, statusDuration: 0 };
    // 5 Radiation statuses a second, 12 s each: well past 10 stacks, so always up. Crowd 10, 7 m apart: pi x 49 / 49 = 3.14 others.
    const a = P.spreading(it, res, { crowd: { size: 10, spacing: 7 }, single: 1000, capOne: Infinity });
    const few = P.spreading(it, Object.assign({}, res, { fireRate: 0.5, statusChance: 0.1 }), { crowd: { size: 10, spacing: 7 }, single: 1000, capOne: Infinity });   // 0.05 a second x 12 s = 0.6 stacks: 6% of the time
    const one = P.spreading(it, res, { crowd: { size: 1, spacing: 7 }, single: 1000, capOne: Infinity }), none = P.spreading(it, { fireRate: 5, multishot: 1, statusChance: 1, statusWeights: { Heat: 1 } }, { crowd: { size: 10, spacing: 7 }, single: 1000, capOne: Infinity });
    const capped = P.spreading(it, res, { crowd: { size: 10, spacing: 7 }, single: 1000, capOne: 100 });
    return Math.abs(a.crowdAdd - 1000 * 1.8 * Math.PI) < 1e-6 && Math.abs(few.crowdAdd - 1000 * 0.06 * 1.8 * Math.PI) < 1e-6 && one.crowdAdd === 0 && none.crowdAdd === 0 && /no Radiation/.test(none.lines[0]) &&
      Math.abs(capped.crowdAdd - 100 * Math.PI) < 1e-6 && a.sources.length === 1 && a.sources[0].kind === 'judgement' && /180% of a hit to 3.14 other enemies/.test(a.lines[0]);
  });
  T('planner: Melee Influence, Shivering Contagion and Primary Debilitate add statuses: on the others within reach, or one of a combined status\'s two elements', () => {
    const influence = [{ name: 'Melee Influence', text: 'On Melee Electricity Status:\r\n20% chance for elemental Melee Status Effects to apply to enemies within 20m for 18s. Cannot refresh while active.' }];
    const contagion = [{ name: 'Shivering Contagion', text: 'On <DT_FREEZE_COLOR>Cold Status Effect:\r\n100% chance to spread that status to other enemies within 6m.' }];
    const debilitate = [{ name: 'Primary Debilitate', text: 'If an enemy has 10 stacks of a combined Status Effect, inflicting the same Status Effect again has a 100% chance to inflict one of the base Status Effects it is composed of.' }];
    const crowd = { size: 6, spacing: 4 };
    // 2 hits a second, always a status: half Electricity, half Cold, half... weights by damage: Electricity 1, Cold 1, Slash 2.
    const res = { fireRate: 2, multishot: 1, statusChance: 1, statusWeights: { Electricity: 1, Cold: 1, Slash: 2 }, statusDuration: 0 };
    const inf = P.spreading(influence, res, { crowd, single: 100 });
    // Electricity 0.5 a second x 20% = 0.1 starts a second: up 18 / (18 + 10) = 64.3%; everyone is within 20 m: 5 others.
    const up = 18 / 28, perShot = t => inf.forced[t] || 0;
    const con = P.spreading(contagion, res, { crowd, single: 100 });   // 6 m: pi x 36 / 16 = 7.07, held to the 5 others
    const viral = { fireRate: 4, multishot: 1, statusChance: 1, statusWeights: { Viral: 1 }, statusDuration: 0 };
    const deb = P.spreading(debilitate, viral, { crowd, single: 100 });   // 4 Viral a second x 6 s = 24 stacks: always 10; 4 more a second, half Cold, half Toxin
    const noElec = P.spreading(influence, { fireRate: 2, multishot: 1, statusChance: 1, statusWeights: { Slash: 1 } }, { crowd, single: 100 });
    return Math.abs(perShot('Electricity') - 0.5 * up * 5 / 2) < 1e-9 && Math.abs(perShot('Cold') - 0.5 * up * 5 / 2) < 1e-9 && !('Slash' in inf.forced) && inf.crowdAdd === 0 &&
      Math.abs(con.forced.Cold - 0.5 * 5 / 2) < 1e-9 && Object.keys(con.forced).join() === 'Cold' &&
      Math.abs(deb.forced.Cold - 2 / 4) < 1e-9 && Math.abs(deb.forced.Toxin - 2 / 4) < 1e-9 && Object.keys(noElec.forced).length === 0 && /no Electricity/.test(noElec.lines[0]) &&
      // and the statuses a second the measures read take them in
      Math.abs(P.procsPerSecond(Object.assign({}, res, { forcedProcs: con.forced })).Cold - (0.5 + 2.5)) < 1e-9 && P.spreading([], res, { crowd }).lines.length === 0;
  });
  T('planner: Melee Influence spreads the hit\'s damage of each element with its status: Arcane Thermodynamic\'s Heat and Cold land on the others too, faction mods twice on the hit and three times on the status', () => {
    const W = window.PantheonWeapon, near = (a, b, tol) => Math.abs(a - b) <= (tol || 1e-6) * Math.max(1, Math.abs(b));
    const text = 'On Melee <DT_ELECTRICITY_COLOR>Electricity Status:\r\n20% chance for elemental Melee Status Effects to apply to enemies within 20m for 18s. Cannot refresh while active.';
    const orb = (n, tag, type) => 'On ' + n + ' Pickup:\r\n+24% <' + tag + '>Weapon ' + type + ' Damage. Stacks up to 10x. for 20s';
    const thermo = { name: 'Arcane Thermodynamic', uniqueName: '/T/Thermodynamic', levelStats: [{ stats: [orb('Energy', 'DT_FREEZE_COLOR', 'Cold'), orb('Health', 'DT_FIRE_COLOR', 'Heat')] }] };
    const shock = { name: 'Shocking Touch', compatName: 'Melee', levelStats: [{ stats: ['+90% <DT_ELECTRICITY_COLOR>Electricity'] }] };
    const per = new Array(W.TYPES.length).fill(0); per[W.TYPES.indexOf('Impact')] = 100;
    const sword = { name: 'Test Sword', uniqueName: '/T/Sword', productCategory: 'Melee', totalDamage: 100, damagePerShot: per, criticalChance: 0, criticalMultiplier: 2, procChance: 0.5, fireRate: 1 };
    const go = arcanes => W.computeWeapon({ weapon: sword, mods: [{ mod: shock, rank: 0 }], frameArcanes: arcanes, conditions: {} });
    const plain = go([]), hot = go([{ mod: thermo, rank: 0, active: true }]), a = P.influenceOf(plain, text), b = P.influenceOf(hot, text);
    const of = (x, t) => x.types.find(y => y.type === t);
    // 100 base: 90 Electricity; with the arcane 240 Heat and 240 Cold as well (rounded to 1/32 of the base).
    const shown = a.types.length === 1 && b.types.length === 3 && near(of(b, 'Heat').hit, 240, 0.02) && near(of(b, 'Cold').hit, 240, 0.02) && near(of(b, 'Electricity').hit, 90, 0.02) && of(b, 'Cold').status === 0 &&
      near(of(b, 'Heat').status, 0.5 * 101 * 3.4 * 6) && b.up < a.up && near(b.perSecond, b.up * b.types.reduce((s, t) => s + t.rate * (t.hit + t.status), 0)) && P.influenceOf(hot, 'Something else') === null;
    // In a crowd of 6 (5 others, all within 20 m), nothing lost to armour; then with a +30% faction mod.
    const items = [{ name: 'Melee Influence', text }], crowd = { size: 6, spacing: 4 }, single = hot.perShot * hot.avgCrit * hot.fireRate * hot.strikeFactor;
    const c = P.spreading(items, hot, { crowd, single }), f = P.spreading(items, hot, { crowd, single: single * 1.3, bane: 1.3 });
    const want = 5 * b.up * b.types.reduce((s, t) => s + t.rate * (t.hit * 1.69 + t.status * 2.197), 0);
    return shown && near(c.crowdAdd, 5 * b.perSecond) && near(f.crowdAdd, want) && c.forced.Heat > 0 && c.forced.Cold > 0 ? true : JSON.stringify([a, b, c, f, want]);
  });
  T('planner: Arcane Thermodynamic is added to a build once, at its top rank, and saved in a Warframe arcane slot; no arcane leaves the build alone; no Electricity status, and Melee Influence spreads nothing', () => {
    const stats = n => ({ stats: ['On Health Pickup:\r\n+' + n + '% Weapon Heat Damage. Stacks up to 10x. for 20s'] });
    const mod = { name: 'Arcane Thermodynamic', uniqueName: '/T/Thermodynamic', levelStats: [stats(4), stats(8)] };
    const b = { weapon: { name: 'Test Sword', uniqueName: '/T/Sword', productCategory: 'Melee' }, frameArcanes: [null, null] };
    const on = P.withFrameArcane(b, mod), saved = P.savedFrameArcanes(on), none = P.savedFrameArcanes(b);
    const cold = P.influenceOf({ fireRate: 2, multishot: 1, statusChance: 1, perType: { Cold: 100 }, statusWeights: { Cold: 1 } }, 'On Melee Electricity Status: 20% chance for elemental Melee Status Effects to apply to enemies within 20m for 18s.');
    return P.withFrameArcane(b, null) === b && P.withFrameArcane(on, mod) === on && saved[0].id === '/T/Thermodynamic' && saved[0].rank === 1 && saved[1] === null && none[0] === null && cold.up === 0 && cold.perSecond === 0;
  });
  T('planner: a spread status that deals damage carries its damage (Heat, Toxin, Electricity, Gas, Blast); Viral, Cold, Magnetic and Corrosive carry none', () => {
    const S = window.PantheonStatus;
    const influence = [{ name: 'Melee Influence', text: 'On Melee Electricity Status: 20% chance for elemental Melee Status Effects to apply to enemies within 20m for 18s.' }];
    const contagion = [{ name: 'Shivering Contagion', text: 'On Cold Status Effect: 100% chance to spread that status to other enemies within 6m.' }];
    const debilitate = [{ name: 'Primary Debilitate', text: 'If an enemy has 10 stacks of a combined Status Effect, inflicting the same Status Effect again has a 100% chance to inflict one of the base Status Effects it is composed of.' }];
    const crowd = { size: 6, spacing: 4 }, base = { fireRate: 2, multishot: 1, statusChance: 1, statusDuration: 0, baseTotal: 100, damageBonus: 0, statusDamage: 0, avgCrit: 1, perShot: 100, elementBonus: {} };
    // single = the direct damage before the target (100 x 2 = 200), so nothing is lost to armour here.
    const elec = P.spreading(influence, Object.assign({}, base, { statusWeights: { Electricity: 1 } }), { crowd, single: 200 });
    // 2 Electricity statuses a second: 0.4 starts a second, up 18 / 20.5; on 5 others; one status ticks 0.5 x 100 for 6 s = 300.
    // (s53: a tick is (the hit + 1) x 0.5, so 303 where it was 300.)
    const up = 18 / (18 + 1 / 0.4), want = 2 * up * 5 * 303;
    const mixed = P.spreading(influence, Object.assign({}, base, { statusWeights: { Electricity: 1, Viral: 1 } }), { crowd, single: 200 });   // the Viral half adds statuses, no damage
    const upM = 18 / (18 + 1 / 0.2);
    const cold = P.spreading(contagion, Object.assign({}, base, { statusWeights: { Cold: 1 } }), { crowd, single: 200 });
    const armoured = P.spreading(influence, Object.assign({}, base, { statusWeights: { Electricity: 1 } }), { crowd, single: 100 });   // half the direct damage reaches this target
    const viral = P.spreading(debilitate, Object.assign({}, base, { fireRate: 4, statusWeights: { Viral: 1 } }), { crowd, single: 400 });   // 4 a second: 2 Cold (nothing), 2 Toxin x 300
    const blast = P.spreading(debilitate, Object.assign({}, base, { fireRate: 4, statusWeights: { Blast: 1 } }), { crowd, single: 400 });   // Blast lasts 1.5 s: 6 stacks, 60% of the time: 2.4 a second, half Heat x 300, half Cold
    return typeof S.dotTick === 'function' && Math.abs(elec.crowdAdd - want) < 1e-6 && /their damage with them/.test(elec.lines[0]) && elec.sources.some(s => /Heat, Toxin, Electricity, Gas, Blast/.test(s.what)) &&
      Math.abs(mixed.crowdAdd - 1 * upM * 5 * 303) < 1e-6 && mixed.forced.Viral > 0 && cold.crowdAdd === 0 && cold.forced.Cold > 0 && cold.sources.length === 0 &&
      Math.abs(armoured.crowdAdd - want / 2) < 1e-6 && Math.abs(viral.singleAdd - 2 * 303) < 1e-6 && viral.crowdAdd === 0 && Math.abs(blast.singleAdd - 1.2 * 303) < 1e-6;
  });
})(window.PantheonTest);

// Plan 20 step 5 (s50): Valence Fusion's steps and an Incarnon's costs.
(function (T) {
  const P = window.PantheonPlanner, I = window.PantheonIncarnon;
  T('valence fusion: the codex table (25% needs 9 fusions to 60%, 27.3 needs 8, 30 needs 7, 33 six, 36.2 five, 39.8 four, 43.7 three, 48 two, 52.8 one); 41% Toxin to Impact 60% is 4 fusions, the first giving Impact 45.1%; the same element at 60% needs none', () => {
    const n = p => P.valencePlan({ element: 'Heat', percent: p }, { element: 'Heat', percent: 60 }).fusions;
    const swap = P.valencePlan({ element: 'Toxin', percent: 41 }, { element: 'Impact', percent: 60 });
    const there = P.valencePlan({ element: 'Heat', percent: 60 }, { element: 'Heat', percent: 60 }), justSwap = P.valencePlan({ element: 'Heat', percent: 60 }, { element: 'Cold', percent: 60 });
    return [25, 27.3, 30, 33, 36.2, 39.8, 43.7, 48, 52.8].map(n).join(',') === '9,8,7,6,5,4,3,2,1' && swap.fusions === 4 && swap.first === 45.1 && !swap.sameElement
      && !there.needed && there.fusions === 0 && justSwap.needed && justSwap.fusions === 1 && P.valenceFuse(52.8, 30) === 60 && P.valenceFuse(43.7, 25) === 48
      && /Kuva Lich/.test(P.valenceCopySource({ name: 'Kuva Nukor' })) && /Ergo Glast/.test(P.valenceCopySource({ name: 'Tenet Livia' })) && /Eleanor/.test(P.valenceCopySource({ name: 'Dual Coda Torxica' })) && P.valenceCopySource({ name: 'Braton' }) === '';
  });
  T('an Incarnon\'s costs from the wiki table: Braton Prime reads its family\'s page (20 Pathos Clamp, 60 Rune Marrow, 60 Tasoma Extract; 120 platinum; the challenges in order), a weapon with no Incarnon gives nothing, a page the table lacks gives nothing', () => {
    const table = { costs: { 'Braton Incarnon Genesis': { install: [[20, 'Pathos Clamp'], [60, 'Rune Marrow'], [60, 'Tasoma Extract']], platinum: 120, challenges: ['Complete a solo mission with this weapon equipped.', 'Kill 100 enemies.'] } } };
    const c = I.costsOf(table, 'Braton Prime'), text = I.costsText(c);
    return I.pageOf('Braton Prime') === 'Braton Incarnon Genesis' && c.install.length === 3 && c.install[1].name === 'Rune Marrow' && c.platinum === 120 && c.challenges.length === 2
      && text === 'Installing it takes 20 Pathos Clamp, 60 Rune Marrow and 60 Tasoma Extract (or 120 platinum once from Cavalero, with those resources included). Its 2 challenges, one for each step of evolutions: 1. Complete a solo mission with this weapon equipped; 2. Kill 100 enemies.'
      && I.costsOf(table, 'Soma Prime') === null && I.costsOf({}, 'Braton') === null && I.costsText(null) === '';
  });

  // (s57) Ignis and Ignis Wraith: the wiki's data says punch-through 0, their pages "Innate Infinite Body Punch Through".
  T('Planner: Ignis hits every body along its 20 m beam (Ignis Wraith 27 m), and punch-through mods add nothing', () => {
    const P = window.PantheonPlanner;
    const run = (w, pt) => P.reach([{ name: 'Normal Attack', shotType: 'Hit-Scan', falloff: null, share: 1, rule: P.reachRule(w, '', 0) }], { crowd: { size: 12, spacing: 3 }, punchThrough: pt });
    const ig = run('Ignis', 0), igMod = run('Ignis', 2.1), wr = run('Ignis Wraith', 0), braton = run('Braton', 0);
    return Math.abs(ig.targets - (1 + 20 / 3)) < 1e-9 && Math.abs(igMod.targets - ig.targets) < 1e-9 && Math.abs(wr.targets - 10) < 1e-9 && Math.abs(braton.targets - 1) < 1e-9;
  });
})(window.PantheonTest);
