// Tests for the Warframe ability buffs on weapons (app/js/engine/loadout.js BUFF_RULES, abilityBuffs, buffSum; wave E
// round 1, 2026-12-18): one test per rule, each against a number worked out by hand from the ability's WARFRAME Wiki
// page (its rows at rank 4, x Ability Strength where the row scales with it, and the page's own worked examples where
// it gives one). The ability rows below are written the way app/data/wiki/abilities.json holds them; the weapons and
// builds are made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('ability buffs: ' + name, fn);
  const L = window.PantheonLoadout, W = window.PantheonWeapon, A = window.PantheonAbilities;
  const S = 'strength';
  const row = (label, values, unit, scalesWith, more) => Object.assign({ field: scalesWith || 'misc', scalesWith: scalesWith === undefined ? S : scalesWith, label, values, unit: unit || '%' }, more || {});
  // name -> { stats, helminth } as the wiki snapshot has them (rank 1 .. 4).
  const WIKI = {
    'Roar': { stats: [row(undefined, [10, 15, 25, 50])], helminth: { numbers: [row('damage bonus', [2, 9, 15, 30])] } },
    'Eclipse': { stats: [row('damage reduction', [25, 40, 60, 75]), row('weapon and melee damage bonus', [50, 100, 150, 200])], helminth: { numbers: [row('damage bonus', [2, 9, 15, 30])] } },
    'Vex Armor': { stats: [row('Fury damage bonus per ranged weapon kill', [7, 10, 12, 15]), row('Fury max damage bonus', [200, 225, 250, 275])] },
    'Amp': { stats: [row('min damage buff', [10, 15, 20, 25]), row('max damage buff', [125, 150, 175, 200])] },
    "Xata's Whisper": { stats: [row('Void damage bonus', [17, 23, 23, 26])] },
    'Toxic Lash': { stats: [row('added gun damage', [20, 24, 26, 30]), row('added melee damage', [40, 48, 52, 60])] },
    'Nourish': { stats: [row('Viral damage on hit', [100, 150, 200, 250], ''), row('Viral damage buff', [40, 50, 60, 75])], helminth: { numbers: [row('Viral weapon bonus damage', [24, 30, 36, 45])] } },
    'Wrathful Advance': { stats: [row('melee final critical chance', [50, 100, 150, 200])], helminth: { numbers: [row('melee critical chance bonus', [25, 50, 75, 100])] } },
    'Covenant': { stats: [row('base critical chance', [5]), row('critical chance per 100 damage', [1.5]), row('bodyshot critical chance cap', [50], '%', null)] },
    'Overdrive': { stats: [row('Heat Damage', [300, 450, 600, 750], ''), row('Critical Chance', [10, 15, 20, 25])] },
    'Cathode Grace': { stats: [row('weapon crit chance', [25, 30, 40, 50]), row('ability crit chance', [25, 30, 40, 50])] },
    'Grave Spirit': { stats: [row('critical damage bonus', [35, 40, 45, 50]), row('Doom critical damage bonus', [70, 80, 90, 100])] },
    'Electric Shield': { stats: [row('Electricity Damage', [50], '%', null), row('Critical Damage', [100], '%', null)] },
    'Symphony of Mercy': { stats: [row('Power of The Seven bonus', [10, 15, 20, 25]), row('Deathbringer weapon damage bonus', [40, 60, 80, 100])] },
    'Shooting Gallery': { stats: [row('damage bonus', [10, 15, 20, 25])] },
    'Parasitic Link': { stats: [row('strength bonus', [10, 15, 20, 25]), row('damage bonus', [10, 15, 20, 25]), row('damage redirection', [20, 30, 40, 50])] },
    'Metamorphosis': { stats: [row('armor bonus', [100, 150, 200, 250], ''), row('damage bonus', [10, 15, 20, 25])] },
    'Metronome': { stats: [row('multishot bonus', [12, 20, 25, 30]), row('melee damage bonus', [20, 25, 25, 30])] },
    'Hall of Mirrors': { stats: [row('melee weapon damage', [5, 10, 15, 20], '%', S, { times: [1, 2, 3, 4] }), row('ranged weapon damage', [5, 20, 22.5, 40], '%', S, { times: [1, 1, 2, 2] })] },
    "Ripper's Wail": { stats: [row('Heat Damage', [30, 45, 60, 75]), row('Heat Damage Cap', [750], '%', null)] },
    'Silken Stride': { stats: [row('Toxin Weapon Damage', [10, 20, 30, 40]), row('Wall Latch Toxin Weapon Damage', [20, 40, 60, 80])] },
    'Resupply': { stats: [row('weapon damage bonus', [10, 15, 20, 25]), row('sniper damage bonus', [20, 30, 40, 50])] },
    'Plunder': { stats: [row('Corrosive bonus damage per enemy', [5, 6, 7.5, 10]), row('Corrosive bonus damage cap', [200])] },
    'Absorb': { stats: [row('damage converted to weapon damage bonus', [0.025]), row('weapon damage bonus cap', [400], '%', null)] },
    'Demonium': { stats: [row('Damage Vulnerability', [35, 40, 45, 50]), row('Vythelas Rune Fire Rate', [30]), row('Vythelas Rune Bonus Heat Damage', [30])] },
    'Reservoirs': { stats: [row('max health', [300], ''), row('movement speed', [20]), row('attack speed', [20]), row('fire rate', [30])] },
    'Prowl': { stats: [row('headshot bonus', [10, 20, 30, 40])] },
    'Warcry': { stats: [row('attack speed buff', [15, 20, 25, 50]), row('armor buff', [25, 35, 45, 50])], helminth: { numbers: [row('attack speed bonus', [9, 12, 15, 30])] } },
    'Penance': { stats: [row('fire rate and attack speed bonus', [20, 25, 30, 35]), row('reload speed bonus', [40, 50, 60, 70])] },
    'Redline': { stats: [row('fire rate buff', [6, 9, 12, 15], '%', 'duration', { maxValues: [30, 45, 60, 75] }), row('attack speed buff', [5, 6, 7, 8], '%', 'duration', { maxValues: [25, 30, 35, 40] }), row('reload speed buff', [4, 6, 8, 10], '%', 'duration', { maxValues: [20, 30, 40, 50] })] },
    'Speed': { stats: [row('speed buff', [75]), row('reload speed buff', [10, 15, 20, 25])] },
    'Elemental Ward': { stats: [row('Holster damage', [15, 25, 30, 35])] },
    'Shroud of Dynar': { stats: [row('flat melee critical damage bonus', [0.5, 1, 1.5, 2], 'x'), row('flat critical chance', [100], '%', null), row('flat status chance', [25, 50, 75, 100], '%', null)] },
    'Sonar': { stats: [row(undefined, [2, 3, 4, 5], 'x')] },
    'Seek': { stats: [row('weak point damage', [30, 45, 60, 75])] },
    'Molecular Prime': { frame: 'Nova', stats: [row('slow/speed-up', [35, 40, 45, 50]), row('Damage Vulnerability', [100], '%', null)] },
    'Webbed Embrace': { frame: 'Oraxia', stats: [row('Damage Vulnerability', [35, 40, 45, 50])] },
    'Paralysis': { frame: 'Valkyr', stats: [row('Melee Damage Vulnerability', [20, 30, 40, 50])] },
    'Hakchum': { frame: 'Narin', stats: [row('Cold Damage Vulnerability', [120, 130, 140, 150])] },
    'Tether': { frame: 'Railjack', stats: [row('Damage Vulnerability', [50])] }
  };
  // The buffs of one ability at a strength (1.3 = 130%), Helminth or not, all switched on, at a point when one is given.
  const buffs = (name, strength, helminth, point) => L.abilityBuffs([{ name, parts: [], helminth: !!helminth, ability: Object.assign({ name }, WIKI[name]), stats: { strength: strength || 1 } }])
    .map(b => Object.assign({}, b, { on: true }, point && b.points && b.points.some(p => p.id === point) ? { point } : {}));
  const sum = (name, strength, opts) => L.buffSum(buffs(name, strength, opts && opts.helminth, opts && opts.point), { melee: !!(opts && opts.melee) });
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  // Only these keys, each as given.
  const just = (s, want) => Object.keys(s).sort().join() === Object.keys(want).sort().join() && Object.keys(want).every(k => near(s[k], want[k]));
  const gun = (more) => Object.assign({ name: 'Test Rifle', uniqueName: '/Lotus/Weapons/TestRifle', damagePerShot: [10, 10, 10], totalDamage: 30, criticalChance: 0.2, criticalMultiplier: 2, procChance: 0.1, fireRate: 5, productCategory: 'LongGuns', magazineSize: 30, reloadTime: 2, multishot: 1 }, more || {});
  const dmgMod = pct => ({ name: 'Test Serration', uniqueName: '/m/serr' + pct, compatName: 'Rifle', levelStats: [{ stats: ['+' + pct + '% Damage'] }] });
  // (The weapon maths rounds each damage type to the game's steps first: 10 / 10 / 10 comes out as 30.9375, so a
  // whole-hit check is worked from that; an element from a buff is worked on the unrounded 30.)
  const bare = () => shot(gun(), {}).perShot;
  const shot = (w, s, mods) => W.computeWeapon({ weapon: w, mods: (mods || []).map(m => ({ mod: m, rank: 0 })), conditions: {}, extraSum: s });

  // ---- The nine first rules, checked against their pages ----
  T('Roar: faction damage, 50% x 130% = 65% on the hit and again on damage over time; Helminth 30% x 253% = 75.9% (the page\'s own example)', () =>
    just(sum('Roar', 1.3), { finalDamage: 0.65, dotExtra: 0.65 }) && just(sum('Roar', 2.53, { helminth: true }), { finalDamage: 0.759, dotExtra: 0.759 }) && near(shot(gun(), sum('Roar', 1.3)).perShot, bare() * 1.65));
  T('Eclipse: its own multiplier, 200% x 130% = 260%; with Roar 65% the two multiply: 1.65 x 3.6; Helminth 30%', () =>
    just(sum('Eclipse', 1.3), { finalDamage: 2.6 }) && near(L.buffSum(buffs('Eclipse', 1.3).concat(buffs('Roar', 1.3)), {}).finalDamage, 1.65 * 3.6 - 1) && just(sum('Eclipse', 1, { helminth: true }), { finalDamage: 0.3 }));
  T('Vex Armor: Fury beside Serration, 275% x 130% = 357.5%: (1 + 1.65 + 3.575) = 6.225 x the hit; half built up 178.75%', () =>
    just(sum('Vex Armor', 1.3), { damage: 3.575 }) && near(shot(gun(), sum('Vex Armor', 1.3), [dmgMod(165)]).perShot, bare() * 6.225) && just(sum('Vex Armor', 1.3, { point: 'half' }), { damage: 1.7875 }));
  T('Amp: beside the base damage mods, a loud fight 200%, a quiet one 25% (the build picks)', () =>
    just(sum('Amp', 1), { damage: 2 }) && just(sum('Amp', 1, { point: 'min' }), { damage: 0.25 }) && buffs('Amp')[0].points.map(p => p.id).join() === 'max,min');
  T('Xata\'s Whisper: a second Void hit, 26% x 130% = 33.8% of the whole hit: 1.338 x the hit', () =>
    just(sum("Xata's Whisper", 1.3), { extraVoid: 0.338 }) && near(shot(gun(), sum("Xata's Whisper", 1.3)).perShot, bare() * 1.338));
  T('Toxic Lash: a second Toxin hit, 30% on guns and twice that, 60%, on melee', () =>
    just(sum('Toxic Lash', 1), { extraToxin: 0.3, extraSureToxin: 1 }) && just(sum('Toxic Lash', 1, { melee: true }), { extraToxin: 0.6, extraSureToxin: 1 }));
  T('Nourish: Viral like an elemental mod on the base damage, 75% x 130% = 97.5%: (30 + 29.25) x 2.65 with Serration; Helminth 45%', () =>
    just(sum('Nourish', 1.3), { elemViral: 0.975 }) && near(shot(gun(), sum('Nourish', 1.3), [dmgMod(165)]).perShot, (bare() + 29.25) * 2.65) && just(sum('Nourish', 1, { helminth: true }), { elemViral: 0.45 }));
  T('Wrathful Advance: final critical chance on melee only, +200%; Helminth +100%; nothing on a gun', () =>
    just(sum('Wrathful Advance', 1, { melee: true }), { critChanceFlat: 2 }) && just(sum('Wrathful Advance', 1, { melee: true, helminth: true }), { critChanceFlat: 1 }) && just(sum('Wrathful Advance', 1), {}));
  T('Electric Shield: +50% Electricity on the base damage and x2 critical damage on every other source, guns only, not raised by Ability Strength: 15 more, crit x4', () => {
    const s = sum('Electric Shield', 2), r = shot(gun(), s);
    return just(s, { elemElectricity: 0.5, critDamageFinal: 1 }) && near(r.perShot, bare() + 15) && near(r.critMultiplier, 4) && just(sum('Electric Shield', 2, { melee: true }), {});
  });

  // ---- Critical chance and damage ----
  T('Covenant: flat after the mods, to its 50% body cap; with nothing soaked up 5% x 130% = 6.5%', () =>
    just(sum('Covenant', 1.3), { critChanceFlat: 0.5 }) && near(shot(gun(), sum('Covenant', 1.3)).critChance, 0.7) && just(sum('Covenant', 1.3, { point: 'none' }), { critChanceFlat: 0.065 }));
  T('Overdrive: final critical chance on the enemies it hits, 25%, doubled on the Backbeat', () =>
    just(sum('Overdrive', 1), { critChanceFlat: 0.25 }) && just(sum('Overdrive', 1, { point: 'beat' }), { critChanceFlat: 0.5 }) && buffs('Overdrive')[0].enemy);
  T('Cathode Grace: beside Point Strike, 50% x 130% = 65%: 0.2 x 1.65 = 0.33', () =>
    just(sum('Cathode Grace', 1.3), { critChance: 0.65 }) && near(shot(gun(), sum('Cathode Grace', 1.3)).critChance, 0.33));
  T('Grave Spirit: critical damage beside Vital Sense, 50%, and 100% on a Doomed enemy: x2 becomes x4', () =>
    just(sum('Grave Spirit', 1), { critDamage: 0.5 }) && near(shot(gun(), sum('Grave Spirit', 1, { point: 'doom' })).critMultiplier, 4));
  T('Shroud of Dynar: on melee, +100% critical chance and status chance flat, +2x critical multiplier at 100% (assumed flat)', () =>
    just(sum('Shroud of Dynar', 1, { melee: true }), { critChanceFlat: 1, critMultiplierFlat: 2, statusChanceFlat: 1 }) && just(sum('Shroud of Dynar', 1), {}) && buffs('Shroud of Dynar').every(b => b.assumed));

  // ---- More damage beside the mods ----
  T('Symphony of Mercy: Deathbringer beside the damage mods, +100%', () => just(sum('Symphony of Mercy', 1), { damage: 1 }));
  T('Shooting Gallery: the page\'s example, 130 x (1 + 2.2 + 0.25 x 1.3) = 458.25', () =>
    just(sum('Shooting Gallery', 1.3), { damage: 0.325 }) && near(shot(gun({ damagePerShot: [130, 0, 0], totalDamage: 130 }), sum('Shooting Gallery', 1.3), [dmgMod(220)]).perShot, 458.25));
  T('Metamorphosis: the page\'s example just cast, 100 x (1 + 1.65 + 0.25 x 1.3) = 297.5; on average half; guns only', () =>
    near(shot(gun({ damagePerShot: [100, 0, 0], totalDamage: 100 }), sum('Metamorphosis', 1.3, { point: 'peak' }), [dmgMod(165)]).perShot, 297.5) && just(sum('Metamorphosis', 1.3), { damage: 0.1625 }) && just(sum('Metamorphosis', 1.3, { melee: true }), {}));
  T('Metronome: Forte +30% melee damage beside the mods, Opera +30% multishot beside the multishot mods, half when half in time', () =>
    just(sum('Metronome', 1, { melee: true }), { damage: 0.3 }) && just(sum('Metronome', 1), { multishot: 0.3 }) && just(sum('Metronome', 1, { point: 'half' }), { multishot: 0.15 }));
  T('Elemental Ward (Toxin): holster damage beside Serration, +35%', () => just(sum('Elemental Ward', 1), { damage: 0.35 }));
  T('Absorb: the page\'s example, (0.025% x 130% x 20,000) ^ 0.5 = 254.95%, capped at 400% (assumed beside the base mods)', () =>
    near(sum('Absorb', 1.3, { point: 'd20' }).damage, Math.sqrt(6.5)) && just(sum('Absorb', 1.3, { point: 'cap' }), { damage: 4 }) && buffs('Absorb')[0].assumed);

  // ---- Multipliers of their own ----
  T('Parasitic Link: a multiplier of its own on Nidus and the linked ally, 25% x 200% = 50% (the page\'s example)', () => just(sum('Parasitic Link', 2), { finalDamage: 0.5 }));
  T('Hall of Mirrors: two holograms at 40% for guns, four at 20% for melee: x1.8 (assumed)', () =>
    just(sum('Hall of Mirrors', 1), { finalDamage: 0.8 }) && just(sum('Hall of Mirrors', 1, { melee: true }), { finalDamage: 0.8 }) && buffs('Hall of Mirrors')[0].assumed);

  // ---- One element ----
  T('Ripper\'s Wail: Heat like an elemental mod, 75% at cast, 750% at its Backbeat cap', () =>
    just(sum("Ripper's Wail", 1), { elemHeat: 0.75 }) && just(sum("Ripper's Wail", 1, { point: 'cap' }), { elemHeat: 7.5 }));
  T('Silken Stride: a second Toxin hit for guns, 40%, 80% latched to a wall', () =>
    just(sum('Silken Stride', 1), { extraToxin: 0.4 }) && just(sum('Silken Stride', 1, { point: 'wall' }), { extraToxin: 0.8 }) && just(sum('Silken Stride', 1, { melee: true }), {}));
  T('Resupply: a second hit of the pack\'s element, 25%, 50% on a sniper rifle', () =>
    just(sum('Resupply', 1), { extraHeat: 0.25 }) && just(sum('Resupply', 1, { point: 'sniperCold' }), { extraCold: 0.5 }) && just(sum('Resupply', 1, { point: 'toxin' }), { extraToxin: 0.25 }));
  T('Plunder: Corrosive 10% for each enemy in view, to 200% x Strength (assumed like an elemental mod)', () =>
    just(sum('Plunder', 1.3), { elemCorrosive: 0.65 }) && just(sum('Plunder', 1.3, { point: 'cap' }), { elemCorrosive: 2.6 }));
  T('Demonium: a Vythelas rune, +30% fire rate beside the mods and a 30% Heat hit, x 130%; its souls 50% x 130% vulnerability (assumed)', () =>
    just(sum('Demonium', 1.3), { fireRate: 0.39, extraHeat: 0.39, finalDamage: 0.65 }));

  // ---- Speed and reload ----
  T('Warcry: melee attack speed beside the mods, 50% x 130% = 65%; Helminth 30% x 130%', () =>
    just(sum('Warcry', 1.3, { melee: true }), { fireRate: 0.65 }) && just(sum('Warcry', 1.3, { melee: true, helminth: true }), { fireRate: 0.39 }) && just(sum('Warcry', 1.3), {}));
  T('Penance: +35% fire rate and attack speed, +70% reload (assumed beside the mods)', () => just(sum('Penance', 1), { fireRate: 0.35, reloadSpeed: 0.7 }) && near(shot(gun(), sum('Penance', 1)).fireRate, 5 * 1.35));
  T('Redline: by the battery, 15% to 75% fire rate, 8% to 40% attack speed, not raised by Ability Strength', () =>
    just(sum('Redline', 2), { fireRate: 0.75, reloadSpeed: 0.5 }) && just(sum('Redline', 2, { point: 'low' }), { fireRate: 0.15, reloadSpeed: 0.1 }) && just(sum('Redline', 2, { melee: true }), { fireRate: 0.4, reloadSpeed: 0.5 }));
  T('Speed (Volt): melee attack speed +75%, reload +25%', () => just(sum('Speed', 1, { melee: true }), { fireRate: 0.75 }) && just(sum('Speed', 1), { reloadSpeed: 0.25 }));
  T('Reservoirs: a Haste mote, +30% fire rate on guns, +20% attack speed on melee', () => just(sum('Reservoirs', 1), { fireRate: 0.3 }) && just(sum('Reservoirs', 1, { melee: true }), { fireRate: 0.2 }));

  // ---- Headshots, weak points and the enemy's side ----
  T('Prowl: +40% on headshots beside other headshot bonuses', () => just(sum('Prowl', 1), { headshotDamage: 0.4 }));
  T('Seek: +75% weak point damage on the enemies it finds (assumed beside the mods)', () => just(sum('Seek', 1), { weakPointDamage: 0.75 }) && buffs('Seek')[0].enemy);
  T('Sonar: x5 on its spots; a quarter of hits there is x2 on average, every hit x5', () => just(sum('Sonar', 1), { finalDamage: 1 }) && just(sum('Sonar', 1, { point: 'all' }), { finalDamage: 4 }));
  T('an enemy vulnerability with no rule of its own: Molecular Prime +100% (not raised by Strength) and Webbed Embrace 50% x 130% multiply; Paralysis melee only; Cold only and Railjack left out', () => {
    const both = L.buffSum(buffs('Molecular Prime', 1.3).concat(buffs('Webbed Embrace', 1.3)), {});
    return near(both.finalDamage, 2 * 1.65 - 1) && buffs('Molecular Prime', 1.3)[0].assumed && buffs('Molecular Prime')[0].enemy &&
      just(sum('Paralysis', 1), {}) && just(sum('Paralysis', 1, { melee: true }), { finalDamage: 0.5 }) && buffs('Hakchum').length === 0 && buffs('Tether').length === 0;
  });
  T('what is not a weapon buff is said in words: Link, Parasitic Link on an enemy, Marked For Death, Smite, Mind Control', () => {
    const n = L.abilityNotes(['Link', 'Marked For Death', 'Smite', 'Mind Control', 'Parasitic Link', 'Roar', 'Link']);
    return n.map(x => x.ability).join() === 'Link,Marked For Death,Smite,Mind Control,Parasitic Link' && n.every(x => x.words.length > 20);
  });
  T('every rule names a way the weapon maths knows, and every rule in the table makes a buff from its rows here', () =>
    Object.keys(L.BUFF_RULES).every(n => L.BUFF_RULES[n].every(e => ['faction', 'base', 'final', 'instance', 'element', 'vulnerable', 'headshot', 'weakPoint', 'critFlat', 'critMod', 'critDmgMod', 'critDmgFinal', 'critMultFlat', 'speed', 'multishot', 'statusFlat', 'reload'].indexOf(e.how) >= 0))
    && Object.keys(L.BUFF_RULES).every(n => WIKI[n] && buffs(n).length === L.BUFF_RULES[n].length) && Object.keys(L.BUFF_RULES).length === 35);

  // ---- Manifold Bond's uptime for Arcane Impetus ----
  T('Manifold Bond: its kinds count for the share of the 20 s its quickest carrier keeps up: Equilibrium Audit every 30 s, 2 of 3; Arc Coil every 1 s, all of it (and its own Electricity)', () => {
    const table = { frames: { Test: { abilities: [] } }, abilities: {} };
    const o = mods => ({ companionMods: ['Manifold Bond'].concat(mods), companionWeaponTypes: ['Heat', 'Toxin'], companionWeapon: 'Test Laser' });
    const slow = A.impetus(table, 'Test', null, o(['Equilibrium Audit'])), fast = A.impetus(table, 'Test', null, o(['Equilibrium Audit', 'Arc Coil'])), none = A.impetus(table, 'Test', null, {});
    return slow.count === 2 && near(slow.bond.uptime, 2 / 3) && slow.average === 1.33 && slow.notes.some(t => /67% of the time/.test(t)) &&
      fast.bond.carrier === 'Arc Coil' && fast.bond.uptime === 1 && fast.average === 3 && none.bond === null && none.average === 0;
  });
})(window.PantheonTest);
