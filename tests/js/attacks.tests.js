// Tests for weapons with several attacks (app/js/engine/attacks.js) and the arsenal numbers for them.
// Golden values: the owner's Acceltra config A as the game's arsenal showed it (workshop R127 screenshot, 2026-11-21):
// fire rate 9.6, multishot 1.8, magazine 48, reload 2 s, critical 96% x 6.2, status 21.6%, Cold 41.3, Impact 68.9,
// Corrosive 82.7, Total 347.3. Weapon from DE's ExportWeapons, attack split from the wiki (weapon-attacks.json).
'use strict';

(function (T) {
  const W = window.PantheonWeapon, A = window.PantheonAttacks;
  const near = (a, b, eps) => Math.abs(a - b) <= (eps || 1e-6) * Math.max(1, Math.abs(b));
  const mod = (name, stats) => ({ name, compatName: 'Rifle', levelStats: [{ stats }] });
  const acceltra = { name: 'Acceltra', uniqueName: '/Lotus/Weapons/Tenno/LongGuns/SapientPrimary/SapientPrimaryWeapon', damagePerShot: [26, 35.200001, 8.7999992, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    totalDamage: 70, criticalChance: 0.31999999, criticalMultiplier: 2.8, procChance: 0.060000002, fireRate: 12.000001, productCategory: 'LongGuns', magazineSize: 48, reloadTime: 2, multishot: 1 };
  const wikiEntry = { name: 'Acceltra', attacks: [
    { name: 'Rocket Impact', index: 1, damage: { Impact: 35 }, critChance: 0.32, critMultiplier: 2.8, statusChance: 0.06, fireRate: 12, multishot: 1, shotType: 'Projectile' },
    { name: 'Rocket Explosion', index: 2, damage: { Puncture: 35.2, Slash: 8.8 }, critChance: 0.32, critMultiplier: 2.8, statusChance: 0.06, fireRate: 12, multishot: 1, shotType: 'AoE', parent: 1, falloff: { EndRange: 4, Reduction: 0.5, StartRange: 0 } }] };
  // Config A in game order, at the ranks it is equipped with (texts as DE's export gives them at those ranks).
  const configA = [
    mod('Serration', ['+165% Damage']), mod('Galvanized Chamber', ['+80% Multishot', 'On Kill:\r\n+30% Multishot for 20s. Stacks up to 5x.']),
    mod('Vital Sense', ['+120% Critical Damage']), mod('Malignant Force', ['+60% <DT_POISON_COLOR>Toxin', '+60% Status Chance']),
    mod('High Voltage', ['+60% <DT_ELECTRICITY_COLOR>Electricity', '+60% Status Chance']), mod('Galvanized Aptitude', ['+80% Status Chance', 'On Kill:\r\n+40% Direct Damage per Status Type affecting the target for 20s. Stacks up to 2x.']),
    mod('Critical Delay', ['+200% Critical Chance', '-20% Fire Rate (x2 for Bows)']), mod('Rime Rounds', ['+60% <DT_FREEZE_COLOR>Cold', '+60% Status Chance'])
  ].map(m => ({ mod: m, rank: 0 }));
  const build = { weapon: acceltra, mods: configA, conditions: {} };
  const split = A.splitAttacks(acceltra, wikiEntry);
  const get = (rows, key) => (rows.find(r => r.key === key) || {}).value;

  T('attacks: DE\'s numbers split by the wiki (impact 26, explosion 35.2 + 8.8), with the wiki\'s 35 reported', () => {
    const m = split.modes[0], hit = m.attacks[0].weapon, boom = m.attacks[1].weapon;
    return split.modes.length === 1 && m.fromDe && near(hit.totalDamage, 26) && near(hit.damagePerShot[0], 26) && near(boom.damagePerShot[1], 35.200001) && near(boom.damagePerShot[2], 8.7999992) &&
      split.notes.some(n => /35/.test(n) && /26/.test(n));
  });
  T('attacks: guns with one attack, melee and unknown weapons are not split', () =>
    A.splitAttacks(acceltra, undefined) === null && A.splitAttacks(Object.assign({}, acceltra, { productCategory: 'Melee' }), wikiEntry) === null &&
    A.splitAttacks(acceltra, { attacks: [wikiEntry.attacks[0]] }) === null);
  T('attacks: elements come from each attack\'s own base (impact hit: Corrosive + Cold on 26)', () => {
    const r = A.computeMode(W.computeWeapon, build, split.modes[0]);
    const hit = r.attacks[0].result, boom = r.attacks[1].result;
    return hit.perType.Corrosive > 0 && hit.perType.Cold > 0 && near(hit.preTotal, 26 + 15.6 + 31.2, 1e-4) && boom.perType.Corrosive > 0 && near(boom.preTotal, 44 * 2.8, 1e-4) &&
      near(r.perShot, hit.perShot + boom.perShot) && near(r.burstDps, hit.burstDps + boom.burstDps);
  });
  T('Kata on the owner\'s Acceltra: every arsenal number matches the game\'s screen', () => {
    const hitBuild = Object.assign({}, build, { weapon: split.modes[0].attacks[0].weapon });
    const rows = W.kataExpected(hitBuild);
    const game = { damage: 347.3, critChance: 96, critMultiplier: 6.2, statusChance: 21.6, fireRate: 9.6, multishot: 1.8, magazine: 48, reload: 2 };
    return Object.entries(game).every(([k, v]) => { const c = W.kataCompare(get(rows, k), v); return c && c.match; });
  });
  T('Upgrade screen stats: a rocket lists its hit and its explosion (an area, with its reach) under the one fire mode, as the arsenal shows them', () => {
    const modes = A.arsenalModes(W, build, { split }), m = modes[0], hit = m.attacks[0], boom = m.attacks[1], by = (a, t) => (a.types.find(x => x.type === t) || {}).value;
    // The owner's screen (R127): Cold 41.3, Impact 68.9, Corrosive 82.7 on the hit, Total 347.3.
    return modes.length === 1 && m.attacks.length === 2 && hit.name === 'Rocket Impact' && !hit.area && boom.area && boom.radius === 4 && near(boom.edge, 0.5) &&
      near(by(hit, 'Cold'), 41.34, 1e-3) && near(by(hit, 'Impact'), 68.9, 1e-3) && near(by(hit, 'Corrosive'), 82.68, 1e-3) && near(hit.total, 347.26, 1e-4) &&
      // (s54) The explosion's Total is the sum of its rows, without multishot: an Acceltra in the game,
      // 2026-11-29, Slash 23.3 + Puncture 93.3 + Viral 139.9 shown as 256.5.
      near(boom.total, boom.types.reduce((a, t) => a + t.value, 0), 1e-6) && boom.own.length === 0 &&
      near(get(m.stats, 'critChance'), 96, 1e-3) && near(get(m.stats, 'multishot'), 1.8) && !m.stats.some(r => r.key === 'damage');
  });
  T('Upgrade screen stats: every fire mode is listed (normal, alt fire, Incarnon form); a mode that is only the area part of the one before joins it', () => {
    const gun = { name: 'Testgun', uniqueName: '/T/Gun', damagePerShot: [10, 20, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 60, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 };
    const at = (name, index, damage, more) => Object.assign({ name, index, damage, critChance: 0.2, critMultiplier: 2, statusChance: 0.1, fireRate: 5, multishot: 1, shotType: 'Hit-Scan' }, more || {});
    const entry = { name: 'Testgun', attacks: [at('Normal Attack', 1, { Impact: 10, Puncture: 20, Slash: 30 }), at('Alt-Fire', 2, { Impact: 100 }, { critChance: 0.4, fireRate: 1 }),
      at('Alt-Fire AoE', 3, { Radiation: 50 }, { parent: 2, shotType: 'AoE', statusChance: 0.5, critChance: 0.4, falloff: { EndRange: 7, Reduction: 0.7, StartRange: 0 } }),
      at('Incarnon Form', 4, { Slash: 80 }, { critChance: 0.38, critMultiplier: 3.2 }), at('Incarnon Form AoE', 5, { Heat: 40 }, { shotType: 'AoE', critChance: 0.38, critMultiplier: 3.2, falloff: { EndRange: 3, Reduction: 0.1, StartRange: 0 } })] };
    const sp = A.splitAttacks(gun, entry), modes = A.arsenalModes(W, { weapon: gun, mods: [{ mod: mod('Serration', ['+100% Damage']), rank: 0 }], conditions: {} }, { split: sp });
    const alt = modes[1], inc = modes[2];
    return sp.modes.length === 4 && modes.map(m => m.name + ':' + m.index + ':' + m.attacks.length).join() === 'Normal Attack:0:1,Alt-Fire:1:2,Incarnon Form:2:2' &&
      modes[0].fromDe && !alt.fromDe && !alt.incarnon && inc.incarnon && near(modes[0].attacks[0].total, 120) && near(alt.attacks[0].total, 200) && near(get(alt.stats, 'critChance'), 40) && near(get(alt.stats, 'fireRate'), 1) &&
      alt.attacks[1].area && alt.attacks[1].radius === 7 && near(alt.attacks[1].edge, 0.3) && alt.attacks[1].own.map(r => r.key).join() === 'statusChance' && near(alt.attacks[1].own[0].value, 50) &&
      inc.attacks[1].name === 'Incarnon Form AoE' && inc.attacks[1].area && near(inc.attacks[1].total, 80) && near(get(inc.stats, 'critMultiplier'), 3.2);
  });
  T('Upgrade screen stats: a melee weapon lists its normal attack, heavy attack, slam and heavy slam; its Incarnon form is a second mode with the form\'s bonus', () => {
    const sword = { name: 'Testblade', damagePerShot: [20, 30, 50], totalDamage: 100, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 1, productCategory: 'Melee', heavyAttackDamage: 500, slamRadialDamage: 200, slamRadius: 7, heavySlamRadialDamage: 400, heavySlamRadius: 8 };
    const b = { weapon: sword, mods: [{ mod: mod('Pressure Point', ['+100% Melee Damage']), rank: 0 }], conditions: { comboMultiplier: 12 } };
    const plain = A.arsenalModes(W, b, {}), m = plain[0], names = m.attacks.map(a => a.name).join(), heavy = m.attacks[1], slam = m.attacks[2];
    const form = { sum: { damage: 1 }, convert: { Impact: 'Puncture' }, entry: '6x combo, then a heavy attack', seconds: 180, hits: [{ name: 'rapiers' }] };
    const rec = (w, f) => Object.assign({}, w, { damagePerShot: [0, 50, 50] });
    const both = A.arsenalModes(W, b, { meleeForm: form, formRecord: rec }), inc = both[1];
    return plain.length === 1 && names === 'Normal attack,Heavy attack,Slam,Heavy slam' && near(m.attacks[0].total, 200) && near(heavy.total, 1000) && !heavy.area &&
      near(heavy.types.reduce((a, t) => a + t.value, 0), 1000) && near(heavy.types.find(t => t.type === 'Slash').value, 500) && slam.area && slam.radius === 7 && near(slam.total, 400) && near(m.attacks[3].total, 800) &&
      !m.stats.some(r => r.key === 'heavyDamage') && both.length === 2 && inc.incarnon && inc.index === 1 && near(inc.attacks[0].total, 300) && near(inc.attacks[1].total, 1500) &&
      !inc.attacks[0].types.some(t => t.type === 'Impact') && /6x combo/.test(inc.note) && /rapiers/.test(inc.note) && /180 s/.test(inc.note);
  });
  // (s54) Read in the game's Arsenal, 2026-11-30: a Skana lists Slide Attack 120 (the game data's; the wiki's table has
  // 75), a Glaive Prime Slide Attack 328, and its Throw (126 Slash, 27 Puncture, 27 Impact, 24%, 2.2x, 32%) with a
  // Radial Attack of 296 Blast over 4.8 m that falls off by 40%.
  T('Upgrade screen stats: a melee weapon lists its slide attack, the game data\'s number before the wiki\'s; a thrown weapon lists its throws and their explosions from the wiki\'s table, with their own critical and status numbers, and mods work on them', () => {
    const skana = { name: 'Testskana', uniqueName: '/t/Skana', damagePerShot: [18, 18, 84], totalDamage: 120, criticalChance: 0.05, criticalMultiplier: 1.5, procChance: 0.16, fireRate: 0.83, productCategory: 'Melee', heavyAttackDamage: 600, slamRadialDamage: 240, heavySlamRadialDamage: 360, slideAttack: 120 };
    const glaive = { name: 'Testglaive', uniqueName: '/t/Glaive', damagePerShot: [24.6, 24.6, 114.8], totalDamage: 164, criticalChance: 0.22, criticalMultiplier: 2, procChance: 0.3, fireRate: 1.25, productCategory: 'Melee', heavyAttackDamage: 164, slamRadialDamage: 328, heavySlamRadialDamage: 492, slideAttack: 328 };
    const noSlide = Object.assign({}, skana, { uniqueName: '/t/NoSlide', slideAttack: 0 });
    W.useMeleeFacts({ data: { '/t/Skana': { name: 'Testskana', class: 'Sword', base: 120, heavy: 600, slam: 240, heavySlam: 360, slide: 75 }, '/t/Glaive': { name: 'Testglaive', class: 'Glaive', base: 164, heavy: 0, slam: 328, heavySlam: 492, slide: 328 },
      '/t/NoSlide': { name: 'x', class: 'Sword', base: 120, heavy: 600, slam: 240, heavySlam: 360, slide: 75 } } });
    const entry = { name: 'Testglaive', attacks: [
      { name: 'Normal Attack', index: 1, damage: { Impact: 24.6, Puncture: 24.6, Slash: 114.8 }, critChance: 0.22, critMultiplier: 2, statusChance: 0.3 },
      { name: 'Throw', index: 2, damage: { Impact: 27, Puncture: 27, Slash: 126 }, critChance: 0.24, critMultiplier: 2.2, statusChance: 0.32, shotType: 'Thrown' },
      { name: 'Throw Bounce Explosion', index: 3, damage: { Blast: 296 }, critChance: 0.24, critMultiplier: 2.2, statusChance: 0.32, shotType: 'AoE', falloff: { EndRange: 4.8, Reduction: 0.4, StartRange: 0 } },
      { name: 'Slam Attack', index: 4, damage: { Impact: 328 }, shotType: 'AoE' }] };
    const row = (w, mods, name, o) => (A.arsenalModes(W, { weapon: w, mods: mods || [], conditions: {} }, o || {})[0].attacks.find(x => x.name === name) || null);
    const press = [{ mod: mod('Pressure Point', ['+100% Melee Damage']), rank: 0 }];
    const slide = row(skana, [], 'Slide attack'), slide2 = row(skana, press, 'Slide attack'), wikiSlide = row(noSlide, [], 'Slide attack');
    const names = A.arsenalModes(W, { weapon: glaive, mods: [], conditions: {} }, { wikiEntry: entry })[0].attacks.map(a => a.name).join();
    const thr = row(glaive, [], 'Throw', { wikiEntry: entry }), boom = row(glaive, [], 'Throw Bounce Explosion', { wikiEntry: entry }), thr2 = row(glaive, press, 'Throw', { wikiEntry: entry });
    const own = k => (thr.own.find(r => r.key === k) || {}).value;
    const gun = A.thrownAttacks({ productCategory: 'LongGuns', totalDamage: 164 }, entry), none = A.thrownAttacks(glaive, { attacks: [entry.attacks[0]] });
    W.useMeleeFacts({ data: {} });
    return near(slide.total, 120) && near(slide2.total, 240) && near(wikiSlide.total, 75) && names === 'Normal attack,Slam,Heavy slam,Slide attack,Throw,Throw Bounce Explosion' &&
      near(thr.total, 180) && near(thr.types.find(t => t.type === 'Slash').value, 126) && !thr.area && near(own('critChance'), 24) && near(own('critMultiplier'), 2.2) && near(own('statusChance'), 32) &&
      boom.area && boom.radius === 4.8 && near(boom.edge, 0.6) && near(boom.total, 296) && near(boom.types.find(t => t.type === 'Blast').value, 296) && near(thr2.total, 360) &&
      near(A.statValue(W, { weapon: skana, mods: [], conditions: {} }, 'slide', 'damage', false), 120) && gun.length === 0 && none.length === 0;
  });
  // (s54) Read in the game's Arsenal, 2026-11-30: a Fulmin lists Magazine 60 on its Auto block; the game data's 6 is
  // its Semi-Auto shots.
  T('A fire mode with a magazine of its own: a correction\'s magazine goes to that mode alone, and its damage with reloads counts that many shots', () => {
    const gun = { name: 'Testfulmin', uniqueName: '/t/Fulmin', productCategory: 'LongGuns', trigger: 'SEMI', damagePerShot: [100, 0, 0, 0, 0, 400], totalDamage: 500, criticalChance: 0.3, criticalMultiplier: 2.2, procChance: 0.16, fireRate: 2.17, magazineSize: 6, reloadTime: 3 };
    const table = { '/t/Fulmin': { name: 'Testfulmin', attacks: [
      { name: 'Full Auto Mode', index: 1, damage: { Electricity: 25, Puncture: 8 }, critChance: 0.28, critMultiplier: 2.4, statusChance: 0.1, fireRate: 9.33, multishot: 1 },
      { name: 'Semi-Auto Mode', index: 2, damage: { Electricity: 400, Impact: 100 }, critChance: 0.3, critMultiplier: 2.2, statusChance: 0.16, fireRate: 2.17, multishot: 1 }] } };
    const fixed = A.applyCorrections(table, { weapons: { '/t/Fulmin': { attacks: { 'Full Auto Mode': { set: { magazine: 60 }, was: { magazine: 6 }, source: 'the game' } } } } });
    const plain = A.splitAttacks(gun, table['/t/Fulmin']), sp = A.splitAttacks(gun, fixed['/t/Fulmin']);
    const mode = (s, n) => s.modes.find(m => m.name === n).attacks[0].weapon;
    const run = w => W.computeWeapon({ weapon: w, mods: [], conditions: {} });
    const auto = run(mode(sp, 'Full Auto Mode')), autoBefore = run(mode(plain, 'Full Auto Mode')), semi = run(mode(sp, 'Semi-Auto Mode'));
    return mode(plain, 'Full Auto Mode').magazineSize === 6 && mode(sp, 'Full Auto Mode').magazineSize === 60 && mode(sp, 'Semi-Auto Mode').magazineSize === 6 &&
      auto.magazine === 60 && semi.magazine === 6 && auto.sustainedDps > 2 * autoBefore.sustainedDps && near(auto.sustainedDps / auto.burstDps, (60 / 9.33) / (60 / 9.33 + 3));
  });
  // (s54) The owner's choice of 2026-11-30: a battery weapon reads as the Arsenal lists it. Read on a Fulmin: Magazine
  // 60 and Reload 1 s in both fire modes, where the Semi-Auto mode fires 6 shots and a full refill takes 3 s.
  T('A battery weapon reads as the game\'s Arsenal lists it: the battery and the wait before it refills, with the shots and the full refill as a note; the damage still counts the shots; a magazine mod moves the battery as it moves the shots; a weapon with no such figures is unchanged', () => {
    const gun = { name: 'Testfulmin', uniqueName: '/t/Fulmin', productCategory: 'LongGuns', trigger: 'SEMI', damagePerShot: [100, 0, 0, 0, 0, 400], totalDamage: 500, criticalChance: 0.3, criticalMultiplier: 2.2, procChance: 0.16, fireRate: 2.17, magazineSize: 6, reloadTime: 3 };
    const table = { '/t/Fulmin': { name: 'Testfulmin', attacks: [
      { name: 'Full Auto Mode', index: 1, damage: { Electricity: 25, Puncture: 8 }, critChance: 0.28, critMultiplier: 2.4, statusChance: 0.1, fireRate: 9.33, multishot: 1 },
      { name: 'Semi-Auto Mode', index: 2, damage: { Electricity: 400, Impact: 100 }, critChance: 0.3, critMultiplier: 2.2, statusChance: 0.16, fireRate: 2.17, multishot: 1 }] } };
    const fixed = A.applyCorrections(table, { weapons: { '/t/Fulmin': { attacks: {
      'Full Auto Mode': { set: { magazine: 60, arsenalReload: 1 }, source: 'the game' }, 'Semi-Auto Mode': { set: { arsenalMagazine: 60, arsenalReload: 1 }, source: 'the game' } } } } });
    const sp = A.splitAttacks(gun, fixed['/t/Fulmin']), plain = A.splitAttacks(gun, table['/t/Fulmin']);
    const mode = (s, n) => s.modes.find(m => m.name === n).attacks[0].weapon;
    const rows = (w, mods) => W.kataExpected({ weapon: w, mods: mods || [], conditions: {} }), row = (list, k) => list.find(x => x.key === k);
    const semi = rows(mode(sp, 'Semi-Auto Mode')), auto = rows(mode(sp, 'Full Auto Mode')), before = rows(mode(plain, 'Semi-Auto Mode'));
    const dps = W.computeWeapon({ weapon: mode(sp, 'Semi-Auto Mode'), mods: [], conditions: {} });
    return row(semi, 'magazine').value === 60 && row(semi, 'magazine').counts === 6 && /6 shots in this fire mode/.test(row(semi, 'magazine').note)
      && near(row(semi, 'reload').value, 1) && near(row(semi, 'reload').counts, 3) && /full refill takes 3 s/.test(row(semi, 'reload').note)
      && row(auto, 'magazine').value === 60 && !row(auto, 'magazine').note && near(row(auto, 'reload').value, 1)
      && row(before, 'magazine').value === 6 && !row(before, 'magazine').note && near(row(before, 'reload').value, 3) && !row(before, 'reload').note
      && dps.magazine === 6 && near(dps.reload, 3);
  });
  // (s54) Read in the game on a Braton Vandal and Lato Vandal, 2026-11-29.
  T('Incarnon evolutions: the Arsenal counts a waiting evolution in the form (channelled ability, reload from empty) and "just switched" in both', () => {
    const I = window.PantheonIncarnon, AW = A.ARSENAL_WHEN, near = (a, b) => Math.abs(a - b) < 1e-6;
    const pick = (weapon, name) => [].concat(...I.tiersFor(weapon)).find(p => p.name === name);
    const braton = { name: 'Braton Vandal', uniqueName: '/t/BratonVandal', productCategory: 'LongGuns', damagePerShot: [12.25, 1.75, 21].concat(new Array(17).fill(0)), totalDamage: 35, criticalChance: 0.16, criticalMultiplier: 2, procChance: 0.16, fireRate: 7.5 };
    const b = A.withPerks(I, { weapon: braton, mods: [], conditions: {} }, null, [pick('Braton Vandal', 'Daring Reverie')], AW.normal, AW.form);
    const plain = A.withPerks(I, { weapon: braton, mods: [], conditions: {} }, null, [pick('Braton Vandal', 'Daring Reverie')], {});
    const lato = { name: 'Lato Vandal', uniqueName: '/t/LatoVandal', productCategory: 'Pistols', damagePerShot: [6.9, 11.5, 27.6].concat(new Array(17).fill(0)), totalDamage: 46, criticalChance: 0.26, criticalMultiplier: 2.4, procChance: 0.1, fireRate: 5 };
    const l = A.withPerks(I, { weapon: lato, mods: [], conditions: {} }, null, [pick('Lato Vandal', 'Reified Bane'), pick('Lato Vandal', 'Deathtrap Trigger')], AW.normal, AW.form);
    return near(b.build.weapon.totalDamage, 47) && near(b.formBuild.weapon.totalDamage, 81) && near(plain.formBuild.weapon.totalDamage, 47) &&
      near(l.build.weapon.totalDamage, 58) && near(l.formBuild.weapon.totalDamage, 88) && near(l.build.weapon.criticalChance, 0.26 + 0.38) && near(l.build.weapon.criticalMultiplier, 2.4 + 2.6) &&
      !AW.normal.channel && !AW.normal.reloadEmpty && !AW.form.energy700 && !AW.form.armor450;
  });
  T('Incarnon evolutions: counted on the normal attack and on the Incarnon form, each by its own side; base damage goes to a normal mode\'s main hit only, and in the form to its blast too', () => {
    const I = window.PantheonIncarnon;
    const gun = { name: 'Testgun', uniqueName: '/T/Gun', damagePerShot: [10, 20, 30, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 60, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 };
    const at = (name, index, damage, more) => Object.assign({ name, index, damage, critChance: 0.2, critMultiplier: 2, statusChance: 0.1, fireRate: 5, multishot: 1, shotType: 'Hit-Scan' }, more || {});
    const entry = { name: 'Testgun', attacks: [at('Normal Attack', 1, { Impact: 10, Puncture: 20, Slash: 30 }), at('Incarnon Form', 2, { Slash: 80 }), at('Incarnon Form AoE', 3, { Heat: 40 }, { shotType: 'AoE' })] };
    const perk = (id, fx, mode) => ({ id, name: id, fx, mode: mode || 'both', when: null, then: null });
    const perks = [perk('evo2:Base', { dmg: 20 }), null, perk('evo3:Crit', { cc: 0.1 }, 'form'), perk('evo4:Reload', { reload: 1 }, 'normal'), perk('evo5:Sum', { sum: { damage: 1 } }, 'form')];
    const bare = { weapon: gun, mods: [], conditions: {} }, sp = A.splitAttacks(gun, entry);
    const e = A.withPerks(I, bare, sp, perks, {}), modes = A.arsenalModes(W, e.build, { split: e.split });
    const normal = modes[0], form = modes[1], none = A.withPerks(I, bare, sp, [null, null], {});
    // (The Total counts the evolution's added base damage once more, as the game's screen does; the rows do not.)
    // Normal: 60 + 20 = 80 base, reload halved, crit unchanged. Form: hit 80 + 20 = 100 base, doubled by the form-only
    // damage sum; its area part gains the 20 too (s54, read in the game): (40 + 20) doubled; crit 20% + 10%.
    return none.build === bare && none.split === sp && near(normal.attacks[0].total, 80 + 20) && near(normal.attacks[0].types.reduce((t, x) => t + x.value, 0), 80) && near(get(normal.stats, 'reload'), 1) && near(get(normal.stats, 'critChance'), 20) &&
      form.incarnon && near(form.attacks[0].total, 200 + 40) && near(form.attacks[0].types.reduce((t, x) => t + x.value, 0), 200) && near(form.attacks[1].total, 120) && near(get(form.stats, 'critChance'), 30) && near(get(form.stats, 'reload'), 2) &&
      near(A.computeMode(W.computeWeapon, e.build, e.split.modes[1]).attacks[0].result.damageBonus, 1) && near(A.computeMode(W.computeWeapon, e.build, e.split.modes[0]).attacks[0].result.damageBonus, 0) &&
      near(e.build.weapon.totalDamage, 80) && near(e.formBuild.weapon.criticalChance, 0.3) && gun.totalDamage === 60;
  });
  T('Incarnon evolutions: a melee weapon\'s form takes the form\'s side of the evolutions on top of the form\'s own bonus', () => {
    const I = window.PantheonIncarnon;
    const sword = { name: 'Testblade', damagePerShot: [20, 30, 50], totalDamage: 100, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 1, productCategory: 'Melee', heavyAttackDamage: 500 };
    const perks = [{ id: 'evo2:A', name: 'A', fx: { dmg: 50 }, mode: 'both' }, { id: 'evo3:B', name: 'B', fx: { cc: 0.2 }, mode: 'form' }];
    const e = A.withPerks(I, { weapon: sword, mods: [], conditions: {} }, null, perks, {});
    const modes = A.arsenalModes(W, e.build, { formBuild: e.formBuild, meleeForm: { sum: { damage: 1 }, entry: 'x' }, formRecord: I.formRecord });
    // (s54) A melee Total is the rows' sum, and a heavy attack gains the evolution's damage flat: (500 + 50) x 2 in the form.
    return near(modes[0].attacks[0].total, 150) && near(get(modes[0].stats, 'critChance'), 20) && near(modes[1].attacks[0].total, 300) && near(get(modes[1].stats, 'critChance'), 40) && near(modes[1].attacks[1].total, 1100);
  });
  // (s54) A Strun Wraith as the game's Arsenal showed its Incarnon form, 2026-11-29 (Blazing Barrel +24):
  // multishot 2.9, Impact 124, Total 849.9 with its mods; the blast Slash 100.8, Puncture 44.8, Blast 78.4 and a Total
  // that is the sum of its rows. Here with one made-up +170% Multishot mod and no elements.
  T('Incarnon evolutions: in the form the Arsenal shows building multishot at its first step, the blast gains the evolution\'s damage, and the blast\'s Total is the sum of its rows', () => {
    const I = window.PantheonIncarnon, shows = (v, want, step) => Math.abs(v - want) <= (step || 0.06);
    const strun = { name: 'Strun Wraith', uniqueName: '/t/StrunWraith', productCategory: 'LongGuns', damagePerShot: [26, 6, 8].concat(new Array(17).fill(0)), totalDamage: 40, criticalChance: 0.18, criticalMultiplier: 2.2, procChance: 0.04, fireRate: 2.5, multishot: 10, magazineSize: 10, reloadTime: 5 };
    const at = (name, index, damage, more) => Object.assign({ name, index, damage, critChance: 0.18, critMultiplier: 2.2, statusChance: 0.04, fireRate: 2.5, multishot: 1, shotType: 'Hit-Scan' }, more || {});
    const entry = { name: 'Strun Wraith', attacks: [at('Normal Attack', 1, { Impact: 26, Puncture: 6, Slash: 8 }, { multishot: 10 }), at('Incarnon Form', 2, { Impact: 100 }), at('Incarnon Form AoE', 3, { Blast: 70, Puncture: 40, Slash: 90 }, { shotType: 'AoE' })] };
    const perk = [].concat(...I.tiersFor('Strun Wraith')).find(x => x.name === 'Blazing Barrel');
    const bare = { weapon: strun, mods: [{ mod: { name: 'Shells', uniqueName: '/t/Shells', compatName: 'Shotgun', levelStats: [{ stats: ['+170% Multishot'] }] }, rank: 0 }], conditions: {} };
    const e = A.withPerks(I, bare, A.splitAttacks(strun, entry), [perk], A.ARSENAL_WHEN.normal, A.ARSENAL_WHEN.form), modes = A.arsenalModes(W, e.build, { split: e.split });
    const plain = A.withPerks(I, bare, A.splitAttacks(strun, entry), [perk], {}), plainModes = A.arsenalModes(W, plain.build, { split: plain.split });
    const form = modes.find(x => x.incarnon), hit = form.attacks[0], blast = form.attacks.find(x => x.area), type = (x, t) => (x.types.find(y => y.type === t) || {}).value;
    return shows(get(form.stats, 'multishot'), 1.05 * 2.7, 0.001) && shows(type(hit, 'Impact'), 124) && shows(hit.total, (124 + 24) * 1.05 * 2.7) &&
      shows(type(blast, 'Slash'), 100.8) && shows(type(blast, 'Puncture'), 44.8) && shows(type(blast, 'Blast'), 78.4) && shows(blast.total, 224) &&
      shows(get(plainModes.find(x => x.incarnon).stats, 'multishot'), 2.7, 0.001) && shows(get(modes[0].stats, 'multishot'), 27, 0.001);
  });
  // (s54) An Atomos in the game, 2026-11-29 (Hoplite Virtue +24, +30 more after shields break; Primed
  // Fulmination +44% blast radius): the form's Impact 154, its blast Blast 504 over 11.38 m (7.9 m without the mod).
  T('Incarnon evolutions: the Arsenal counts "after your shields break" in the form, and a blast is as wide as its mods make it', () => {
    const I = window.PantheonIncarnon, shows = (v, want, step) => Math.abs(v - want) <= (step || 0.06);
    const atomos = { name: 'Atomos', uniqueName: '/t/Atomos', productCategory: 'Pistols', damagePerShot: [0, 0, 0, 29].concat(new Array(16).fill(0)), totalDamage: 29, criticalChance: 0.15, criticalMultiplier: 1.7, procChance: 0.21, fireRate: 8, multishot: 1, magazineSize: 70, reloadTime: 2 };
    const at = (name, index, damage, more) => Object.assign({ name, index, damage, critChance: 0.15, critMultiplier: 1.7, statusChance: 0.21, fireRate: 8, multishot: 1, shotType: 'Hit-Scan' }, more || {});
    const entry = { name: 'Atomos', attacks: [at('Normal Attack', 1, { Heat: 29 }), at('Incarnon Form', 2, { Impact: 100 }), at('Incarnon Form Radial Attack', 3, { Blast: 450 }, { shotType: 'AoE', falloff: { StartRange: 0, EndRange: 7.9, Reduction: 0.8 } })] };
    const perk = [].concat(...I.tiersFor('Atomos')).find(x => x.name === 'Hoplite Virtue');
    const bare = { weapon: atomos, mods: [{ mod: { name: 'Fulm', uniqueName: '/t/Fulm', compatName: 'Pistol', levelStats: [{ stats: ['+44% Blast Radius'] }] }, rank: 0 }], conditions: {} };
    const e = A.withPerks(I, bare, A.splitAttacks(atomos, entry), [perk], A.ARSENAL_WHEN.normal, A.ARSENAL_WHEN.form), form = A.arsenalModes(W, e.build, { split: e.split }).find(x => x.incarnon);
    const blast = form.attacks.find(x => x.area), type = (x, t) => (x.types.find(y => y.type === t) || {}).value;
    return shows(type(form.attacks[0], 'Impact'), 154) && shows(type(blast, 'Blast'), 504) && shows(blast.total, 504) && shows(blast.radius, 7.9 * 1.44, 0.001);
  });
  // (s54) A Prisma Gorgon in the game, 2026-11-29: reload 1.7 s (Rapid Reinforcement +50% and +30% from
  // elsewhere on a 3 s reload); the form's blast Total counts multishot (each projectile carries its charge), and
  // the form shows no punch through.
  T('Incarnon evolutions: reload speed from an evolution adds to the mods\'; a Gorgon\'s form blast counts multishot in its Total and shows no punch through', () => {
    const I = window.PantheonIncarnon, shows = (v, want, step) => Math.abs(v - want) <= (step || 0.06);
    const gorgon = { name: 'Prisma Gorgon', uniqueName: '/t/PrismaGorgon', productCategory: 'LongGuns', damagePerShot: [18.75, 3.75, 2.5].concat(new Array(17).fill(0)), totalDamage: 25, criticalChance: 0.3, criticalMultiplier: 2.3, procChance: 0.15, fireRate: 14.17, multishot: 1, magazineSize: 120, reloadTime: 3 };
    const at = (name, index, damage, more) => Object.assign({ name, index, damage, critChance: 0.27, critMultiplier: 2.3, statusChance: 0.21, fireRate: 1.167, multishot: 1, shotType: 'Projectile' }, more || {});
    const entry = { name: 'Prisma Gorgon', attacks: [at('Fully Spooled', 1, { Impact: 18.75, Puncture: 3.75, Slash: 2.5 }, { shotType: 'Hit-Scan', fireRate: 14.17 }), at('Incarnon Form', 2, { Impact: 15, Puncture: 45, Slash: 15 }), at('Incarnon Form AoE', 3, { Heat: 700 }, { shotType: 'AoE', parent: 2, falloff: { StartRange: 0, EndRange: 5, Reduction: 0.1 } })] };
    const perk = [].concat(...I.tiersFor('Prisma Gorgon')).find(x => x.name === 'Rapid Reinforcement');
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Rifle', levelStats: [{ stats }] }, rank: 0 });
    const bare = { weapon: gorgon, mods: [m('Split', ['+80% Multishot']), m('Hands', ['+30% Reload Speed']), m('Shred', ['+0.6 Punch Through'])], weaponPunchThrough: 0, conditions: {} };
    const e = A.withPerks(I, bare, A.splitAttacks(gorgon, entry), [perk], A.ARSENAL_WHEN.normal, A.ARSENAL_WHEN.form), modes = A.arsenalModes(W, e.build, { split: e.split });
    const form = modes.find(x => x.incarnon), blast = form.attacks.find(x => x.area);
    return shows(get(modes[0].stats, 'reload'), 3 / 1.8, 0.001) && shows(get(modes[0].stats, 'punchThrough'), 0.6, 0.001) && get(form.stats, 'punchThrough') === undefined && shows(blast.total, 700 * 1.8, 0.01);
  });
  // (s54) A Stropha in the game, 2026-11-29, two configs: heavy attack 13,891 (Primed Pressure Point, Killing
  // Blow, +285% elements) and 7,812 (Primed Pressure Point, +210% elements).
  T('Upgrade screen stats: a gunblade\'s heavy attack is listed as the game\'s Arsenal lists it, from the game data\'s own figure', () => {
    const shows = (v, want, step) => Math.abs(v - want) <= (step || 0.06);
    const stropha = { name: 'Stropha', uniqueName: '/t/StrophaGunblade', productCategory: 'Melee', damagePerShot: [61.6, 74.8, 83.6].concat(new Array(17).fill(0)), totalDamage: 220, criticalChance: 0.3, criticalMultiplier: 2.4, procChance: 0.14, fireRate: 1,
      heavyAttackDamage: 1100, slamRadialDamage: 440, heavySlamRadialDamage: 660, slideAttack: 440 };
    W.useMeleeFacts({ data: { '/t/StrophaGunblade': { name: 'Stropha', class: 'Gunblade', base: 220, heavy: 2800, slam: 440, heavySlam: 660, slide: 440, windUp: 0.4, reach: 2 } } });
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Melee', levelStats: [{ stats }] }, rank: 0 });
    const heavy = mods => (A.arsenalModes(W, { weapon: stropha, mods, conditions: {} }, {})[0].attacks.find(x => x.name === 'Heavy attack') || {}).total;
    const e = heavy([m('PPP', ['+165% Melee Damage']), m('KB', ['+120% Melee Damage on Heavy Attack']), m('Tox', ['+225% <DT_POISON_COLOR>Toxin']), m('Cold', ['+60% <DT_FREEZE_COLOR>Cold'])]);
    const a = heavy([m('PPP', ['+165% Melee Damage']), m('Heat', ['+60% <DT_FIRE_COLOR>Heat']), m('Cold', ['+60% <DT_FREEZE_COLOR>Cold']), m('El', ['+90% <DT_ELECTRICITY_COLOR>Electricity'])]);
    const fight = W.computeWeapon({ weapon: stropha, mods: [], conditions: {} }).heavy.perHit, plain = heavy([]);
    // Sarpa: base 160, the game data's heavy figure 600; Steel Charge (+60% damage) and +300% elements: 4,352 shown.
    const sarpa = { name: 'Sarpa', uniqueName: '/t/SarpaGunblade', productCategory: 'Melee', damagePerShot: [16, 32, 112].concat(new Array(17).fill(0)), totalDamage: 160, criticalChance: 0.14, criticalMultiplier: 2, procChance: 0.28, fireRate: 1, heavyAttackDamage: 600 };
    W.useMeleeFacts({ data: { '/t/SarpaGunblade': { name: 'Sarpa', class: 'Gunblade', base: 160, heavy: 2100, slam: 320, heavySlam: 480, slide: 320, windUp: 0.3, reach: 2 } } });
    const s = (A.arsenalModes(W, { weapon: sarpa, mods: [m('SC', ['+60% Melee Damage']), m('H', ['+60% <DT_FIRE_COLOR>Heat']), m('C', ['+60% <DT_FREEZE_COLOR>Cold']), m('E', ['+180% <DT_ELECTRICITY_COLOR>Electricity'])], conditions: {} }, {})[0].attacks.find(x => x.name === 'Heavy attack') || {}).total;
    if (!shows(s, 4352, 1)) return false;
    W.useMeleeFacts({});
    return shows(e, 3.85 * 220 * (5 + 4 * 2.85), 1) && Math.abs(e - 13891) < 12 && shows(a, 2.65 * 220 * (5 + 4 * 2.1), 1) && Math.abs(a - 7812) < 8 && shows(plain, 1100, 0.5) && shows(fight, 2800, 0.5);
  });
  // (s54) A Paris in the game's Arsenal, 2026-11-30 (Deadly Pace +40 damage, Ardent Trigger, Critical Delay, +120%
  // elements, multishot 1.8): Quick Shot Impact 10, Puncture 150, Slash 40, Blast 240, Total 864; Charged Shot Impact 18,
  // Puncture 288, Slash 54, Blast 432, Total 1,497.6; Charge Time 0.36 s.
  T('Upgrade screen stats: a bow\'s uncharged shot has its own numbers, and a charged weapon lists its charge time as the game does', () => {
    const I = window.PantheonIncarnon, shows = (v, want, step) => Math.abs(v - want) <= (step || 0.06);
    const paris = { name: 'Paris', uniqueName: '/t/ParisBow', productCategory: 'LongGuns', trigger: 'CHARGE', damagePerShot: [16, 256, 48].concat(new Array(17).fill(0)), totalDamage: 320, criticalChance: 0.3, criticalMultiplier: 2, procChance: 0.1, fireRate: 1, multishot: 1, magazineSize: 1, reloadTime: 0.65 };
    const at = (name, index, damage) => ({ name, index, damage, critChance: 0.3, critMultiplier: 2, statusChance: 0.1, fireRate: 1, multishot: 1, shotType: 'Projectile' });
    const entry = { name: 'Paris', attacks: [at('Uncharged Shot', 1, { Impact: 8, Puncture: 120, Slash: 32 }), at('Charged Shot', 2, { Impact: 16, Puncture: 256, Slash: 48 })] };
    const sp = A.splitAttacks(paris, entry);
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Bow', levelStats: [{ stats }] }, rank: 0 });
    const perks = [{ id: 'evo2:Deadly Pace', name: 'Deadly Pace', fx: { dmg: 40 }, mode: 'both' }, { id: 'evo3:Ardent Trigger', name: 'Ardent Trigger', fx: {}, derive: { kind: 'punchHit', sum: { fireRate: 0.4 } }, mode: 'both' }];
    const bare = { weapon: paris, mods: [m('Split', ['+80% Multishot']), m('Heat', ['+60% <DT_FIRE_COLOR>Heat']), m('Cold', ['+60% <DT_FREEZE_COLOR>Cold']), m('Delay', ['-40% Fire Rate'])], conditions: {} };
    W.useRateFacts({ data: { '/t/ParisBow': { name: 'Paris', chargeTime: 0.5, chargeAttack: 'Charged Shot' } } });
    let ok = false;
    try {
      const e = A.withPerks(I, bare, sp, perks, A.ARSENAL_WHEN.normal, A.ARSENAL_WHEN.form), modes = A.arsenalModes(W, e.build, { split: e.split });
      const quick = modes.find(x => x.name === 'Uncharged Shot'), charged = modes.find(x => x.name === 'Charged Shot'), type = (x, t) => (x.attacks[0].types.find(y => y.type === t) || {}).value;
      const plain = A.arsenalModes(W, A.withPerks(I, bare, sp, perks, {}).build, { split: A.withPerks(I, bare, sp, perks, {}).split });
      ok = sp.modes[0].name === 'Charged Shot' && sp.modes[0].fromDe && shows(type(quick, 'Puncture'), 150) && shows(type(quick, 'Blast'), 240) && shows(quick.attacks[0].total, 864) &&
        shows(type(charged, 'Puncture'), 288) && shows(charged.attacks[0].total, 1497.6) && get(charged.stats, 'fireRate') === undefined &&
        shows(get(charged.stats, 'chargeTime'), 0.5 / 1.4, 0.001) && shows(get(plain[0].stats, 'chargeTime'), 0.5 / 0.6, 0.001);
    } finally { W.useRateFacts({}); }
    return ok;
  });
  // (s54) A Velocitus in the game's Arsenal, 2026-11-30 (Parallax Scope +100% critical chance, Hollowed Bullets +80%
  // critical damage, Shell Rush +50% charge rate): quick shot 60% and 3.6x, charged shot 120% and 6.48x (the game adds
  // a companion's +1.2 to both), charge time 0.67 s.
  T('Upgrade screen stats: a charged shot takes its own critical numbers when the game data\'s are the uncharged shot\'s; a charge rate mod shortens the charge', () => {
    const shows = (v, want, step) => Math.abs(v - want) <= (step || 0.06);
    const gun = { name: 'Velocitus', uniqueName: '/t/VelocitusGun', productCategory: 'SpaceGuns', trigger: 'CHARGE', damagePerShot: [400, 400, 400].concat(new Array(17).fill(0)), totalDamage: 1200, criticalChance: 0.3, criticalMultiplier: 2, procChance: 0.25, fireRate: 5, multishot: 1, magazineSize: 10, reloadTime: 1.4 };
    const at = (name, index, d, cc, cm) => ({ name, index, damage: { Impact: d, Puncture: d, Slash: d }, critChance: cc, critMultiplier: cm, statusChance: 0.25, fireRate: 5, multishot: 1, shotType: 'Hit-Scan' });
    const sp = A.splitAttacks(gun, { name: 'Velocitus', attacks: [at('Uncharged Shot', 1, 150, 0.3, 2), at('Charged Shot', 2, 400, 0.6, 3.6)] });
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Archgun', levelStats: [{ stats }] }, rank: 0 });
    W.useRateFacts({ data: { '/t/VelocitusGun': { name: 'Velocitus', chargeTime: 1, chargeAttack: 'Charged Shot' } } });
    let ok = false;
    try {
      const modes = A.arsenalModes(W, { weapon: gun, mods: [m('Scope', ['+100% Critical Chance']), m('Hollow', ['+80% Critical Damage']), m('Rush', ['+50% Charge Rate'])], conditions: {} }, { split: sp });
      const quick = modes.find(x => x.name === 'Uncharged Shot'), charged = modes.find(x => x.name === 'Charged Shot'), plain = A.arsenalModes(W, { weapon: gun, mods: [], conditions: {} }, { split: sp }).find(x => x.name === 'Charged Shot');
      ok = shows(get(quick.stats, 'critChance'), 60) && shows(get(quick.stats, 'critMultiplier'), 3.6, 0.001) && shows(get(charged.stats, 'critChance'), 120) && shows(get(charged.stats, 'critMultiplier'), 6.48, 0.001) &&
        shows(get(charged.stats, 'chargeTime'), 1 / 1.5, 0.001) && shows(get(plain.stats, 'chargeTime'), 1, 0.001) && shows(charged.attacks[0].total, 1200);
    } finally { W.useRateFacts({}); }
    return ok;
  });
  // (s54) An Ack & Brunt as the game's Arsenal showed it, 2026-11-29: Templar's Wrath (+150 base damage),
  // Steel Charge from the Warframe (+60% melee damage), Voltaic Strike (+60% Electricity), Berserker Fury and two
  // Galvanized mods. Normal: Slash 382.7, Puncture 47.8, Impact 47.8, Electricity 287, Total 765.4, heavy attack
  // 2,291, slam 1,146.9, heavy slam 1,528.3. Incarnon form (+100% damage): Total 1,243.8, heavy 3,723, slam 1,863.7,
  // heavy slam 2,483.5, with attack speed 0.833, critical damage 2x and status as the normal attack's.
  T('Incarnon evolutions: a melee weapon as the game shows it: the evolution\'s damage is added flat to heavy and slam attacks, the Total is the rows\' sum, the form shows no on-kill stack', () => {
    const I = window.PantheonIncarnon, shows = (v, want, step) => Math.abs(v - want) <= (step || 0.06);
    const ack = { name: 'Ack & Brunt', uniqueName: '/t/AckBrunt', productCategory: 'Melee', damagePerShot: [14.9, 14.9, 119.2].concat(new Array(17).fill(0)), totalDamage: 149, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 0.83333337,
      heavyAttackDamage: 745, slamRadialDamage: 298, heavySlamRadialDamage: 447, slideAttack: 149, slamRadius: 7, heavySlamRadius: 8 };
    const m = (name, stats) => ({ mod: { name, uniqueName: '/t/' + name, compatName: 'Melee', levelStats: [{ stats }] }, rank: 0 });
    const mods = [m('Charge', ['+60% Melee Damage']), m('Volt', ['+60% <DT_ELECTRICITY_COLOR>Electricity']), m('Fury', ['On Melee Kill:\r\n+35% Attack Speed for 10s. Stacks up to 2x.']), m('GSteel', ['On Melee Kill:\r\n+30% Critical Damage for 20s. Stacks up to 4x.'])];
    const perk = [].concat(...I.tiersFor('Ack & Brunt')).find(x => x.name === 'Templar\'s Wrath');
    const e = A.withPerks(I, { weapon: ack, mods, conditions: {} }, null, [perk], A.ARSENAL_WHEN.normal, A.ARSENAL_WHEN.form);
    const modes = A.arsenalModes(W, e.build, { formBuild: e.formBuild, meleeForm: I.meleeFormOf('Ack & Brunt'), formRecord: I.formRecord });
    const tot = (mode, name) => (mode.attacks.find(x => x.name === name) || {}).total, n = modes[0], f = modes[1];
    return shows(tot(n, 'Normal attack'), 765.4) && shows(tot(n, 'Heavy attack'), 2291, 0.5) && shows(tot(n, 'Slam'), 1146.9) && shows(tot(n, 'Heavy slam'), 1528.3) &&
      shows(tot(f, 'Normal attack'), 1243.8) && shows(tot(f, 'Heavy attack'), 3723, 0.5) && shows(tot(f, 'Slam'), 1863.7) && shows(tot(f, 'Heavy slam'), 2483.5) &&
      shows(get(f.stats, 'fireRate'), 0.833, 0.001) && shows(get(f.stats, 'critMultiplier'), 2, 0.001);
  });
  // The owner's Dera Vandal as the game's arsenal showed it (2026-11-26): Galvanized Chamber, Galvanized Aptitude,
  // Galvanized Scope, Vital Sense, Thermite Rounds, Rime Rounds, High Voltage, Vile Acceleration; evolutions Crimson
  // Overture (+6 base damage), Swift Deliverance, High Ground (+25% of status chance to base critical chance, to 35%).
  // Normal: fire rate 21.38, multishot 1.8, critical 35% x 4.4, status 108%, Slash 1.6, Puncture 24.2, Impact 6.5,
  // Blast 38.8, Electricity 19.4. Incarnon form: fire rate 3.8, critical x 6.6, status 79.2%, Slash 77.7, Puncture
  // 120.9, Impact 43.2, Blast 383.5, Electricity 191.8, Magnetic 77.7.
  // Total: the game counts the evolution's added base damage once more: normal 172 (and 160.3 with Paragon Essence,
  // +4). NOT matched yet (see docs/developer/handoff.md): the form's Total (1,644.5 and 1,632.7 against 1,620.0 and
  // 1,607.3 here: a constant 24.5 short, 16 of base damage) and the form's critical chance (59.1% against 49.8%).
  T('the account\'s SkillTree names the chosen evolutions: one digit per evolution, the first being Evolution I', () => {
    const I = window.PantheonIncarnon, names = (w, t) => I.fromSkillTree(w, t).map(x => (x ? x.name : null)).join('|');
    // The owner's two weapons, as his game shows them.
    return names('Dera Vandal', '0001') === 'Crimson Overture|Swift Deliverance|High Ground' && names('Telos Boltor', '0120') === 'Crimson Overture|Rapid Reinforcement|Elemental Balance' &&
      names('Dera Vandal', '0101') === 'Paragon Essence|Swift Deliverance|High Ground' &&
      // A digit past the choices, a short or missing string: that tier is not chosen; a weapon with no evolutions: none.
      names('Dera Vandal', '0091') === 'Crimson Overture||High Ground' && names('Dera Vandal', '00') === 'Crimson Overture||' && names('Dera Vandal', null) === '||' && I.fromSkillTree('Braton Nothing', '0001').length === 0;
  });
  T('Dera Vandal with its evolutions: every arsenal row of both modes but the totals and the form\'s critical chance matches the game', () => {
    const I = window.PantheonIncarnon;
    const dera = { name: 'Dera Vandal', uniqueName: '/Lotus/Weapons/ClanTech/Energy/DeraVandal', damagePerShot: [6.4000001, 24, 1.6000004, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], totalDamage: 32, criticalChance: 0.079999998, criticalMultiplier: 2, procChance: 0.30000001, fireRate: 11.250001, productCategory: 'LongGuns', magazineSize: 60, reloadTime: 1.8, multishot: 1 };
    const entry = { name: 'Dera Vandal', attacks: [
      { name: 'Normal Attack', index: 1, damage: { Impact: 6.4, Puncture: 24, Slash: 1.6 }, critChance: 0.08, critMultiplier: 2, statusChance: 0.3, fireRate: 11.25, multishot: 1, shotType: 'Projectile' },
      { name: 'Incarnon Form', index: 2, damage: { Impact: 50, Magnetic: 90, Puncture: 140, Slash: 90 }, critChance: 0.3, critMultiplier: 3, statusChance: 0.22, fireRate: 2, multishot: 1, shotType: 'Hit-Scan' }] };
    const mods = [mod('Galvanized Chamber', ['+80% Multishot', 'On Kill:\r\n+30% Multishot for 20s. Stacks up to 5x.']), mod('Galvanized Aptitude', ['+80% Status Chance', 'On Kill:\r\n+40% Direct Damage per Status Type affecting the target for 20s. Stacks up to 2x.']),
      mod('Galvanized Scope', ['On Headshot:\r\n+120% Critical Chance', 'On Headshot Kill:\r\n+40% Critical Chance for 12s. Stacks up to 5x.']), mod('Vital Sense', ['+120% Critical Damage']),
      mod('Thermite Rounds', ['+60% <DT_FIRE_COLOR>Heat', '+60% Status Chance']), mod('Rime Rounds', ['+60% <DT_FREEZE_COLOR>Cold', '+60% Status Chance']), mod('High Voltage', ['+60% <DT_ELECTRICITY_COLOR>Electricity', '+60% Status Chance']),
      mod('Vile Acceleration', ['+90% Fire Rate (x2 for Bows)', '-15% Damage'])].map(m => ({ mod: m, rank: 0 }));
    const tiers = I.tiersFor('Dera Vandal'), pick = n => tiers.flat().find(x => x.name === n);
    const e = A.withPerks(I, { weapon: dera, mods, conditions: {} }, A.splitAttacks(dera, entry), [pick('Crimson Overture'), pick('Swift Deliverance'), pick('High Ground')], {});
    const modes = A.arsenalModes(W, e.build, { split: e.split }), n = modes[0], f = modes[1];
    const row = (m, k) => (m.stats.find(r => r.key === k) || {}).value, type = (m, t) => (m.attacks[0].types.find(x => x.type === t) || {}).value;
    const shows = (v, shown) => Math.abs(v - shown) <= 0.051;
    return shows(row(n, 'critChance'), 35) && shows(row(n, 'critMultiplier'), 4.4) && shows(row(n, 'statusChance'), 108) && Math.abs(row(n, 'fireRate') - 21.38) < 0.006 && shows(row(n, 'multishot'), 1.8) && row(n, 'magazine') === 60 &&
      shows(type(n, 'Slash'), 1.6) && shows(type(n, 'Puncture'), 24.2) && shows(type(n, 'Impact'), 6.5) && shows(type(n, 'Blast'), 38.8) && shows(type(n, 'Electricity'), 19.4) &&
      f.incarnon && shows(row(f, 'critMultiplier'), 6.6) && shows(row(f, 'statusChance'), 79.2) && shows(row(f, 'fireRate'), 3.8) && shows(type(f, 'Slash'), 77.7) && shows(type(f, 'Puncture'), 120.9) && shows(type(f, 'Impact'), 43.2) &&
      shows(type(f, 'Blast'), 383.5) && shows(type(f, 'Electricity'), 191.8) && shows(type(f, 'Magnetic'), 77.7) &&
      // High Ground alone: 8% + 25% x 108% = 35%; the form reads the normal attack's status chance: 30% + 25% x 108% =
      // 57%, and in the form the screen counts a stacking on-kill bonus at 1/11 (Galvanized Scope: x (1 + 0.4 / 11) =
      // 59.1%). With no mods 37.5%, with the three 60/60 mods 51%, all the game's.
      shows(row(f, 'critChance'), 59.1) &&
      // One mod at a time, as the game showed them: [mods, normal critical, form critical, normal Total, form Total].
      [[[mods[1]], 21.5, 43.5, 44, 382], [[mods[2]], 15.5, 38.9, 44, 382], [[mods[3]], 15.5, 37.5, 44, 382], [[mods[0]], 15.5, 37.5, 79.2, 698], [[mods[7]], 15.5, 37.5, 37.4, 324.7],
        [[mod('Split Chamber', ['+90% Multishot'])].map(m => ({ mod: m, rank: 0 })), 15.5, 37.5, 83.6, 725.8]].every(([ms, cn, cf, tn, tf]) => { const x = A.withPerks(I, { weapon: dera, mods: ms, conditions: {} }, A.splitAttacks(dera, entry), [pick('Crimson Overture'), pick('Swift Deliverance'), pick('High Ground')], {}); const mm = A.arsenalModes(W, x.build, { split: x.split });
        return shows(row(mm[0], 'critChance'), cn) && shows(row(mm[1], 'critChance'), cf) && shows(mm[0].attacks[0].total, tn) && shows(mm[1].attacks[0].total, tf); }) &&
      [[[], 15.5, 37.5], [mods.slice(4, 7), 29, 51]].every(([ms, cn, cf]) => { const x = A.withPerks(I, { weapon: dera, mods: ms, conditions: {} }, A.splitAttacks(dera, entry), [pick('Crimson Overture'), pick('Swift Deliverance'), pick('High Ground')], {}); const mm = A.arsenalModes(W, x.build, { split: x.split }); return shows(row(mm[0], 'critChance'), cn) && shows(row(mm[1], 'critChance'), cf); }) && shows(n.attacks[0].total, 172) && shows(f.attacks[0].total, 1644.5) &&
      // What a hit deals is still the rows' sum.
      near(A.computeMode(W.computeWeapon, W.arsenalBuild(e.build), e.split.modes[0]).attacks[0].result.preTotal * 0.85, 90.44, 1e-3) &&
      // The owner's second pair of screenshots: Evolution II on Paragon Essence (+4 base damage).
      (() => {
        const p4 = A.withPerks(I, { weapon: dera, mods, conditions: {} }, A.splitAttacks(dera, entry), [pick('Paragon Essence'), pick('Swift Deliverance'), pick('High Ground')], {});
        const m4 = A.arsenalModes(W, p4.build, { split: p4.split }), n4 = m4[0], f4 = m4[1];
        return shows(type(n4, 'Slash'), 1.5) && shows(type(n4, 'Puncture'), 23) && shows(type(n4, 'Impact'), 6.1) && shows(type(n4, 'Blast'), 36.7) && shows(type(n4, 'Electricity'), 18.4) && shows(n4.attacks[0].total, 160.3) && shows(row(n4, 'critChance'), 35) &&
          shows(type(f4, 'Slash'), 77.3) && shows(type(f4, 'Puncture'), 120.3) && shows(type(f4, 'Impact'), 43) && shows(type(f4, 'Blast'), 381.5) && shows(type(f4, 'Electricity'), 190.7) && shows(type(f4, 'Magnetic'), 77.3) && shows(f4.attacks[0].total, 1632.7) && shows(row(f4, 'critChance'), 59.1);
      })();
  });
  T('An evolution that grows critical chance from status chance stops at its most, and follows the status chance of the all-on build', () => {
    const gun = { name: 'T', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.1, criticalMultiplier: 2, procChance: 0.5, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1, critFromStatus: { k: 0.25, max: 0.35 } };
    const plain = W.computeWeapon({ weapon: gun, mods: [] }), more = W.computeWeapon({ weapon: gun, mods: [{ mod: mod('S', ['+300% Status Chance']), rank: 0 }, { mod: mod('C', ['+100% Critical Chance']), rank: 0 }] });
    const mirror = W.computeWeapon({ weapon: Object.assign({}, gun, { critFromStatus: null, statusFromCrit: { k: 0.3, max: 0.4 } }), mods: [] });
    // 10% + 25% x 50% = 22.5%; with status 200% the bonus stops at 35%, and critical mods multiply the grown base: 45% x 2.
    return near(plain.critChance, 0.225) && near(more.statusChance, 2) && near(more.critChance, 0.9) && near(mirror.statusChance, 0.5 + 0.3 * 0.1) && near(mirror.critChance, 0.1);
  });
  T('a base record with a placeholder is corrected from a sourced entry: the Dark Split-Sword\'s 10 damage becomes Puncture 56, Slash 28, Radiation 32 (116), 25% critical chance at 2.5x, 15% status, 1.17 speed; a record with no entry, or an entry with nothing usable, is left as it is; a second pass changes nothing', () => {
    const types = W.TYPES, id = '/Lotus/Weapons/Tenno/Melee/Swords/DarkSword/DarkSwordDaggerHybridWeapon';
    const fixes = { bases: { [id]: { set: { damage: { Puncture: 56, Radiation: 32, Slash: 28 }, criticalChance: 0.25, criticalMultiplier: 2.5, procChance: 0.15, fireRate: 1.17 }, was: { totalDamage: 10 }, source: 'wiki' }, '/x/empty': { set: { damage: {} } } } };
    const list = [{ uniqueName: id, name: 'Dark Split-Sword', damagePerShot: [3.33, 3.33, 3.33], totalDamage: 10, criticalChance: 0, criticalMultiplier: 2, procChance: 0.1, fireRate: 1 }, { uniqueName: '/x/other', totalDamage: 50 }, { uniqueName: '/x/empty', totalDamage: 7 }];
    const other = list[1], empty = list[2], n = A.applyBaseCorrections(list, fixes, types), again = A.applyBaseCorrections(list, fixes, types), w = list[0];
    return n === 1 && again === 0 && w.totalDamage === 116 && w.damagePerShot[types.indexOf('Puncture')] === 56 && w.damagePerShot[types.indexOf('Radiation')] === 32 && w.damagePerShot[types.indexOf('Slash')] === 28 && w.damagePerShot[0] === 0
      && w.criticalChance === 0.25 && w.criticalMultiplier === 2.5 && w.procChance === 0.15 && w.fireRate === 1.17 && w._baseCorrection.source === 'wiki' && list[1] === other && list[2] === empty && A.correctBase(other, null, types) === other;
  });
  T('game data that is the main hit\'s alone leaves the explosion its own numbers: a Mausolon\'s Auto keeps 24 Impact, 46 Puncture and 50 Heat and its Radial Attack 48 Heat, where they shared the 50; a launcher whose game data is hit and explosion added up is split as before', () => {
    const at = t => W.TYPES.indexOf(t), per = o => W.TYPES.map(t => o[t] || 0);
    const gun = { name: 'Mausolon', uniqueName: '/x/Mausolon', damagePerShot: per({ Impact: 24, Puncture: 46, Heat: 50 }), totalDamage: 120, criticalChance: 0.3, criticalMultiplier: 2.2, procChance: 0.26, fireRate: 8.33, productCategory: 'SpaceGuns', trigger: 'AUTO', magazineSize: 300, reloadTime: 5.5, multishot: 1 };
    const rows = { name: 'Mausolon', attacks: [
      { name: 'Auto', index: 1, damage: { Heat: 50, Impact: 24, Puncture: 46 }, critChance: 0.3, critMultiplier: 2.2, statusChance: 0.26, fireRate: 8.33, shotType: 'Hit-Scan' },
      { name: 'Auto Radial Attack', index: 2, parent: 1, damage: { Heat: 48 }, critChance: 0.3, critMultiplier: 2.2, statusChance: 0.26, shotType: 'AoE' },
      { name: 'Charged Shot Laser', index: 3, damage: { Heat: 500, Impact: 100, Puncture: 400 }, critChance: 0.5, critMultiplier: 3.5, statusChance: 0.5, fireRate: 0.5 }] };
    const s = A.splitAttacks(gun, rows), auto = s.modes[0].attacks;
    const launcher = Object.assign({}, gun, { damagePerShot: per({ Impact: 24, Puncture: 46, Heat: 98 }), totalDamage: 168 }), l = A.splitAttacks(launcher, rows).modes[0].attacks;
    return s.modes[0].fromDe && auto[0].weapon.damagePerShot[at('Heat')] === 50 && auto[0].weapon.totalDamage === 120 && auto[1].weapon.damagePerShot[at('Heat')] === 48 && auto[1].weapon.totalDamage === 48
      && near(l[0].weapon.damagePerShot[at('Heat')], 50) && near(l[1].weapon.damagePerShot[at('Heat')], 48) && near(l[0].weapon.totalDamage + l[1].weapon.totalDamage, 168);
  });
  T('a Necramech\'s own gun is split into its hit and its Radial Attack like any gun: the Arquebex\'s 10 Impact, and 3,000 Heat with 9,000 Blast; another special item is left as one attack', () => {
    const at = t => W.TYPES.indexOf(t), per = o => W.TYPES.map(t => o[t] || 0);
    const gun = { name: 'Arquebex', uniqueName: '/Lotus/Types/Enemies/Orokin/Entrati/EntratiTech/NechroTech/ExaltedArtilleryWeapon', damagePerShot: per({ Impact: 10, Heat: 3000, Blast: 9000 }), totalDamage: 12010, criticalChance: 0.5, criticalMultiplier: 3, procChance: 0.5, fireRate: 3.33, productCategory: 'SpecialItems', trigger: 'AUTO', reloadTime: 3, multishot: 1 };
    const rows = { name: 'Arquebex', attacks: [{ name: 'Normal Attack', index: 1, damage: { Impact: 10 }, shotType: 'Projectile' }, { name: 'Radial Attack', index: 2, parent: 1, damage: { Blast: 9000, Heat: 3000 }, shotType: 'AoE' }] };
    const s = A.splitAttacks(gun, rows), a = s && s.modes[0].attacks;
    return !!s && a.length === 2 && a[0].weapon.totalDamage === 10 && a[1].weapon.damagePerShot[at('Blast')] === 9000 && a[1].weapon.damagePerShot[at('Heat')] === 3000
      && A.splitAttacks(Object.assign({}, gun, { uniqueName: '/Lotus/Powersuits/X/ExaltedGun' }), rows) === null;
  });
  T('a companion\'s gun is split like any gun: a Helstrum\'s hit keeps 4.95 Impact and 4.05 Puncture, its Explosion 24 Heat and 6 Impact; a companion\'s melee weapon, which has no trigger, is left as one attack', () => {
    const at = t => W.TYPES.indexOf(t), per = o => W.TYPES.map(t => o[t] || 0);
    const gun = { name: 'Helstrum', uniqueName: '/x/SwarmerWeapon', damagePerShot: per({ Impact: 10.95, Puncture: 4.05, Heat: 24 }), totalDamage: 39, criticalChance: 0.05, criticalMultiplier: 1.5, procChance: 0.3, fireRate: 0.909, productCategory: 'SentinelWeapons', trigger: 'BURST', reloadTime: 2, multishot: 1 };
    const rows = { name: 'Helstrum', attacks: [{ name: 'Normal Attack', index: 1, damage: { Impact: 4.95, Puncture: 4.05 }, fireRate: 0.25, shotType: 'Projectile' }, { name: 'Explosion', index: 2, parent: 1, damage: { Heat: 24, Impact: 6 }, shotType: 'AoE' }] };
    const s = A.splitAttacks(gun, rows), a = s && s.modes[0].attacks;
    return !!s && a.length === 2 && near(a[0].weapon.damagePerShot[at('Impact')], 4.95) && near(a[0].weapon.damagePerShot[at('Puncture')], 4.05) && a[0].weapon.damagePerShot[at('Heat')] === 0
      && near(a[1].weapon.damagePerShot[at('Impact')], 6) && a[1].weapon.damagePerShot[at('Heat')] === 24 && A.splitAttacks(Object.assign({}, gun, { trigger: undefined }), rows) === null;
  });
  T('an Arch-gun\'s numbers on the ground are fire modes of their own beside the game data\'s: a Mausolon\'s Auto on the ground has 35 Impact, 70 Puncture and 75 Heat with a Radial Attack of 72, the game data\'s mode stays first, and an Arch-gun with one attack gets its ground mode too', () => {
    const at = t => W.TYPES.indexOf(t), per = o => W.TYPES.map(t => o[t] || 0);
    const gun = { name: 'Mausolon', uniqueName: '/x/Mausolon', damagePerShot: per({ Impact: 24, Puncture: 46, Heat: 50 }), totalDamage: 120, criticalChance: 0.3, criticalMultiplier: 2.2, procChance: 0.26, fireRate: 8.33, productCategory: 'SpaceGuns', trigger: 'AUTO', magazineSize: 300, reloadTime: 5.5, multishot: 1 };
    const rows = { name: 'Mausolon', attacks: [
      { name: 'Auto', index: 1, damage: { Heat: 50, Impact: 24, Puncture: 46 }, critChance: 0.3, critMultiplier: 2.2, statusChance: 0.26, fireRate: 8.33 },
      { name: 'Auto Radial Attack', index: 2, parent: 1, damage: { Heat: 48 }, shotType: 'AoE' },
      { name: 'Auto (on the ground)', index: 101, ground: true, damage: { Heat: 75, Impact: 35, Puncture: 70 }, critChance: 0.3, critMultiplier: 2.2, statusChance: 0.26, fireRate: 8.33 },
      { name: 'Auto Radial Attack (on the ground)', index: 102, parent: 101, ground: true, damage: { Heat: 72 }, shotType: 'AoE' }] };
    const s = A.splitAttacks(gun, rows), g = s.modes[1].attacks;
    // Its reload and magazine on the ground go with the ground modes only.
    const timed = A.splitAttacks(gun, Object.assign({}, rows, { ground: { reload: 2, magazine: 250 } })).modes;
    if (!(timed[0].attacks[0].weapon.reloadTime === 5.5 && timed[0].attacks[0].weapon.magazineSize === 300 && timed[1].attacks[0].weapon.reloadTime === 2 && timed[1].attacks[1].weapon.magazineSize === 250 && g[0].weapon.reloadTime === 5.5)) return false;
    const one = Object.assign({}, gun, { damagePerShot: per({ Impact: 20, Puncture: 17.5, Slash: 12.5 }), totalDamage: 50 });
    const single = A.splitAttacks(one, { attacks: [{ name: 'Normal Attack', index: 1, damage: { Impact: 20, Puncture: 17.5, Slash: 12.5 } }, { name: 'Normal Attack (on the ground)', index: 101, ground: true, damage: { Impact: 40, Puncture: 35, Slash: 25 } }] });
    return s.modes.length === 2 && s.modes[0].fromDe && s.modes[0].name === 'Auto' && s.modes[0].attacks[1].weapon.totalDamage === 48 && !s.modes[1].fromDe && s.modes[1].name === 'Auto (on the ground)'
      && g[0].weapon.damagePerShot[at('Impact')] === 35 && g[0].weapon.totalDamage === 180 && g[1].weapon.damagePerShot[at('Heat')] === 72 && g[1].parent === true
      && single.modes.length === 2 && single.modes[0].fromDe && single.modes[0].attacks[0].weapon.totalDamage === 50 && single.modes[1].attacks[0].weapon.totalDamage === 100;
  });
  T('attacks vs a target: DPS of the attacks adds up', () => {
    const r = A.computeMode(W.computeWeapon, build, split.modes[0]);
    const target = { faction: 'Tenno', health: 10000, shield: 0, armor: 0 };
    const v = A.versusMode(W.versusTarget, r, target, { Types: {} }, 0);
    return near(v.healthDps, v.parts[0].healthDps + v.parts[1].healthDps) && near(v.ttk, 10000 / v.healthDps);
  });
  // (2026-12-18) The Corvas as the game's Arsenal shows it with an empty config (Config C, every slot empty; read from
  // the screen, pantheon-notes design/arsenal-checks-2026-12-18.md): Charged Shot Heat 960 + Impact 800 = 1,760, Fire
  // Rate 3.2; Quick Shot Heat 240 + Impact 200, 40% at 2.6x, 13% status; Charged Shot 40% at 3x. The wiki and DE's export
  // both say 880 and 2: corrections.json carries the game's numbers. The shipped files are read as they are.
  T('The Corvas (2026-12-18, in-game, empty config): its charged shot is Heat 960 + Impact 800 = 1,760 at fire rate 3.2 and its quick shot 240 + 200 at 3.2, as the game\'s Arsenal shows; the ground rows and the Corvas Prime are left as they are', () => {
    const read = path => { const x = new XMLHttpRequest(); x.open('GET', path, false); x.send(); return JSON.parse(x.responseText); };
    const fixes = read('../../app/data/wiki/corrections.json'), table = read('../../app/data/wiki/weapon-attacks.json').data;
    const id = '/Lotus/Weapons/Tenno/Archwing/Primary/LaunchGrenade/ArchCannon', prime = '/Lotus/Weapons/Tenno/Archwing/Primary/PrimeCorvas/PrimeCorvasWeapon';
    const per = o => W.TYPES.map(t => o[t] || 0);
    // DE's export record for the Corvas (ExportWeapons, 2026-12-18).
    const gun = { name: 'Corvas', uniqueName: id, damagePerShot: per({ Impact: 400, Heat: 480 }), totalDamage: 880, criticalChance: 0.40000001, criticalMultiplier: 2.5999999, procChance: 0.13, fireRate: 2, productCategory: 'SpaceGuns', trigger: 'CHARGE', magazineSize: 25, reloadTime: 8, multishot: 1 };
    const n = A.applyBaseCorrections([gun], fixes, W.TYPES);
    const fixed = A.applyCorrections(table, fixes), rows = fixed[id], by = name => rows.attacks.find(a => a.name === name);
    const charged = by('Charged Shot'), quick = by('Uncharged Shot'), groundCharged = by('Charged Shot (on the ground)');
    const modes = A.splitAttacks(gun, rows).modes, mode = name => modes.find(m => m.name === name).attacks[0].weapon;
    const ok = n === 1 && gun.totalDamage === 1760 && gun.damagePerShot[W.TYPES.indexOf('Heat')] === 960 && gun.damagePerShot[W.TYPES.indexOf('Impact')] === 800 && gun.fireRate === 3.2
      && /in-game, empty config, 2026-12-18/.test(gun._baseCorrection.source)
      && charged.damage.Heat === 960 && charged.damage.Impact === 800 && charged.fireRate === 3.2 && charged.critChance === 0.4 && charged.critMultiplier === 3 && charged.statusChance === 0.13
      && /in-game, empty config, 2026-12-18/.test(charged._corrections.source)
      && quick.damage.Heat === 240 && quick.damage.Impact === 200 && quick.fireRate === 3.2 && quick.critMultiplier === 2.6
      && groundCharged.fireRate === 2 && groundCharged.damage.Impact === 128 && !groundCharged._corrections
      && mode('Charged Shot').totalDamage === 1760 && mode('Charged Shot').fireRate === 3.2 && mode('Uncharged Shot').totalDamage === 440 && mode('Uncharged Shot').fireRate === 3.2
      && fixed[prime] === table[prime] && table[id].attacks[1].damage.Heat === 480;   // the snapshot itself unchanged
    if (!ok) throw new Error(JSON.stringify({ n, total: gun.totalDamage, rate: gun.fireRate, charged, quick: quick.fireRate }));
    return true;
  });
  // (2026-12-18) The Rumblejack's base critical chance in the game's Arsenal (the Swap preview) is 14%, as DE's export;
  // the wiki's normal attack row had 13%.
  T('The Rumblejack (2026-12-18, in-game): its normal attack\'s critical chance is 14% as the game shows, its slams stay 14%, nothing else changes', () => {
    const read = path => { const x = new XMLHttpRequest(); x.open('GET', path, false); x.send(); return JSON.parse(x.responseText); };
    const fixes = read('../../app/data/wiki/corrections.json'), table = read('../../app/data/wiki/weapon-attacks.json').data;
    const id = '/Lotus/Weapons/Operator/Melee/DrifterTazer/DrifterTazerPlayerWep', rows = A.applyCorrections(table, fixes)[id].attacks;
    const normal = rows.find(a => a.name === 'Normal Attack');
    return normal.critChance === 0.14 && normal.critMultiplier === 1.8 && normal.statusChance === 0.4 && normal.damage.Electricity === 180 && normal.damage.Impact === 120
      && rows.filter(a => a.name !== 'Normal Attack').every(a => a.critChance === 0.14 && !a._corrections) && /in-game/.test(normal._corrections.source);
  });
})(window.PantheonTest);
