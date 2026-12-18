// Tests for a Kitgun or Zaw worked out from its parts (app/js/engine/modular.js, s57), over the shipped
// wiki table (app/data/wiki/modular.json, Module:Modular/data read 2026-12-03).
'use strict';

(function (T) {
  const M = window.PantheonModular, W = window.PantheonWeapon;
  let cache = null;
  const table = () => { if (!cache) { const x = new XMLHttpRequest(); x.open('GET', '../../app/data/wiki/modular.json', false); x.send(); cache = JSON.parse(x.responseText).data; } return cache; };
  const near = (a, b, e) => Math.abs(a - b) < (e || 1e-6);

  T('Modular: the parts tell a Kitgun (primary or secondary by its grip) and a Zaw apart, in any order', () => {
    const t = table();
    const a = M.identify(t, ['Catchmoon', 'Gibber', 'Splat']), b = M.identify(t, ['Catchmoon', 'Splat', 'Brash']);
    const z = M.identify(t, ['Balla', 'Vargeet Jai', 'Jayap']);
    return a.kind === 'kitgunSecondary' && b.kind === 'kitgunPrimary' && b.loader === 'Splat' && z.kind === 'zaw' && z.link === 'Vargeet Jai' && M.identify(t, ['Bhaira', 'Garmr', 'Cela', 'Frak']) === null &&
      M.identify(t, ['Catchmoon', 'Gibber']) === null && M.identify(t, []) === null && M.identify(null, ['Balla']) === null;
  });

  T('Modular: a record is made again from its own id (a saved build or share code on another account); other ids give null', () => {
    const t = table(), ids = [['Catchmoon', 'Gibber', 'Splat'], ['Catchmoon', 'Brash', 'Splat'], ['Cyath', 'Shtung', 'Vargeet Ruhang II']].map(p => M.weapon(t, p));
    return ids.every(w => { const b = M.fromId(t, w.uniqueName); return b && b.uniqueName === w.uniqueName && b.totalDamage === w.totalDamage; }) &&
      M.fromId(t, '/Pantheon/Modular/Nope/Gibber/Splat') === null && M.fromId(t, '/Lotus/Weapons/Tenno/Rifle/BratonPrime') === null && M.fromId(t, null) === null;
  });

  T('Modular: a Kitgun takes its damage and fire rate from the chamber for its grip, critical and status from chamber plus loader, the magazine by the loader\'s size', () => {
    const t = table(), c = t.kitgunSecondary.chamber.Catchmoon, l = t.kitgunSecondary.loader.Splat;
    const w = M.weapon(t, ['Catchmoon', 'Gibber', 'Splat']);
    const dmg = Object.values(c.Damage.Gibber).reduce((n, v) => n + v, 0);
    return w.productCategory === 'Pistols' && near(w.totalDamage, dmg) && w.fireRate === c.FireRate.Gibber && near(w.criticalChance, c.CritChance + l.CritChance) &&
      near(w.procChance, c.StatusChance + l.StatusChance) && w.magazineSize === c.Magazine[l.Magazine] && w.reloadTime === l.Reload && w.trigger === 'SEMI' &&
      w.damagePerShot[3] === c.Damage.Gibber.Heat && w.damagePerShot[0] === c.Damage.Gibber.Impact;
  });

  T('Modular: a primary Catchmoon is a shotgun, a primary Tombfinger a charged launcher (rifle mods), and the weapon maths take both', () => {
    const t = table(), cm = M.weapon(t, ['Catchmoon', 'Brash', 'Splat']), tf = M.weapon(t, ['Tombfinger', 'Tremor', 'Splat']);
    const r = W.computeWeapon({ weapon: cm, mods: [], conditions: {} });
    return cm.productCategory === 'LongGuns' && W.weaponClass(cm) === 'Shotgun' && W.weaponClass(tf) === 'Rifle' && tf.trigger === 'CHARGE' && tf.chargeTime === t.kitgunPrimary.chamber.Tombfinger.ChargeTime.Tremor &&
      r && near(r.critChance, cm.criticalChance) && r.perShot > 0 && W.computeWeapon({ weapon: tf, mods: [], conditions: {} }).perShot > 0;
  });

  T('Modular: a Zaw adds the grip\'s and link\'s damage to the strike\'s, times its hand multiplier, split as the strike splits it; speed and chances add up', () => {
    const t = table(), z = t.zaw, s = z.strike.Cyath;
    // Cyath (230) + Shtung (two-handed, +28) + Vargeet Ruhang II (+28): (230 + 28 + 28) x 1.08 = 308.88.
    const w = M.weapon(t, ['Cyath', 'Shtung', 'Vargeet Ruhang II']);
    const all = (230 + 28 + 28) * s.Multi.TwoHanded.Base;
    return w.productCategory === 'Melee' && near(w.totalDamage, all, 1e-3) && near(w.damagePerShot[2], s.Damage.Slash * all / 230, 1e-6) &&
      near(w.fireRate, z.grip.Shtung.Speed + s.Speed + z.link['Vargeet Ruhang II'].Speed, 1e-3) && near(w.criticalChance, 0.18 + 0.07) && near(w.procChance, 0.18 - 0.04) &&
      w.modular.hand === 'two-handed' && w.modular.type === 'Polearm';
  });

  T('Modular: a Plague strike shares the added damage equally among its four types, as the wiki works it', () => {
    const t = table(), s = t.zaw.strike['Plague Keewar'], w = M.weapon(t, ['Plague Keewar', 'Korb', 'Ruhang']);
    const base = Object.values(s.Damage).reduce((n, v) => n + v, 0), all = (base + 28 + 14) * s.Multi.OneHanded.Base;
    return near(w.totalDamage, all, 1e-3) && near(w.damagePerShot[11], s.Damage.Viral + (all - base) / 4, 1e-6);
  });

  T('Modular: a Kitgun takes Kitgun arcanes and those of its kind; a Zaw Zaw arcanes and melee ones; other weapons neither', () => {
    const t = table(), kit = M.weapon(t, ['Catchmoon', 'Gibber', 'Splat']), zw = M.weapon(t, ['Balla', 'Peye', 'Ruhang']);
    const arc = name => ({ name, levelStats: [{ stats: ['x'] }] }), pistol = { name: 'P', uniqueName: '/Lotus/Weapons/P', productCategory: 'Pistols' };
    return W.arcaneFits(arc('Pax Bolt'), kit) && W.arcaneFits(arc('Secondary Deadhead'), kit) && !W.arcaneFits(arc('Exodia Force'), kit) &&
      W.arcaneFits(arc('Exodia Force'), zw) && W.arcaneFits(arc('Melee Influence'), zw) && !W.arcaneFits(arc('Pax Bolt'), zw) && !W.arcaneFits(arc('Pax Bolt'), pistol);
  });

  // (s57) Four Kitguns in the game's Arsenal, 2026-12-03 (base stats): Haymaker, Catchmoon, Killstream: fire rate 1.17, magazine 7, reload 1.3 s, 35%, 2.3x, status 13%, Impact 191, Heat 269; Ramble, Rattleguts,
  // Splat: 8.83, magazine 67, 1.7 s, 33%, 2.3x, 11%, Total 27; Haymaker, Gaze, Splat:
  // fire rate 12, magazine 43, 39%, 2.3x, 17%, Total 20; Haymaker, Tombfinger, Slapneedle: 2.17,
  // magazine 15, 31%, 2.1x, 20%, a hit of 91 and a blast of 89 (180 together, as Pantheon counts a launcher).
  T('Modular: four Kitguns as the game\'s Arsenal shows them (a beam at fire rate 12, a Rattleguts on a Splat loader holding 67)', () => {
    const t = table(), w = p => M.weapon(t, p);
    const aw = w(['Catchmoon', 'Haymaker', 'Killstream']), ff = w(['Rattleguts', 'Ramble', 'Splat']), zp = w(['Gaze', 'Haymaker', 'Splat']), te = w(['Tombfinger', 'Haymaker', 'Slapneedle']);
    return aw.fireRate === 1.17 && aw.magazineSize === 7 && aw.reloadTime === 1.3 && near(aw.criticalChance, 0.35) && near(aw.criticalMultiplier, 2.3) && near(aw.procChance, 0.13) && aw.damagePerShot[0] === 191 && aw.damagePerShot[3] === 269 &&
      ff.fireRate === 8.83 && ff.magazineSize === 67 && ff.reloadTime === 1.7 && near(ff.criticalChance, 0.33) && near(ff.procChance, 0.11) && near(ff.totalDamage, 27) &&
      zp.fireRate === 12 && zp.magazineSize === 43 && near(zp.criticalChance, 0.39) && near(zp.procChance, 0.17) && near(zp.totalDamage, 20) && w(['Vermisplicer', 'Gibber', 'Splat']).fireRate === 12 &&
      te.fireRate === 2.17 && te.magazineSize === 15 && near(te.criticalChance, 0.31) && near(te.criticalMultiplier, 2.1) && near(te.procChance, 0.2) && near(te.totalDamage, 180);
  });

  // (s57) Two Zaws in the game's Arsenal, 2026-12-03: Jayap, Cyath, Ekwana II Jai: Total 244, heavy
  // 1,464, slam 488, heavy slam 732, slide 488, reach 3 m; Peye, Sepfahn, Vargeet II Jai: Total 218,
  // heavy 1,090, slam 436, heavy slam 654, slide 436, reach 2.5 m.
  T('Modular: a Zaw\'s heavy, slam and slide attacks and reach are its kind of weapon\'s (a polearm, a nikana), as the game shows', () => {
    const t = table();
    const x = new XMLHttpRequest(); x.open('GET', '../../app/data/wiki/weapon-melee.json', false); x.send(); W.useMeleeFacts(JSON.parse(x.responseText));
    const one = (p, heavy, slam, hslam, slide, reach) => {
      const w = M.weapon(t, p), f = W.meleeFacts(w), r = W.computeWeapon({ weapon: w, mods: [], conditions: {} });
      return near(r.heavy.perHit, heavy, 1) && near(r.slam.hit, slam, 1) && near(r.slam.heavyHit, hslam, 1) && near(r.slide.hit, slide, 1) && f.reach === reach && f.windUp === null;
    };
    const ok = one(['Cyath', 'Jayap', 'Ekwana II Jai'], 1464, 488, 732, 488, 3) && one(['Sepfahn', 'Peye', 'Vargeet II Jai'], 1090, 436, 654, 436, 2.5);
    W.useMeleeFacts(null);
    return ok;
  });

  T('Claws: a beast\'s claws take the Claws mods (and its own kind\'s), not other melee mods, postures or arcanes, and have no combo counter', () => {
    const gear = { companions: { '/t/Smeeta': { attacks: [{ name: 'Smeeta Claws', damage: { Slash: 50 }, critChance: 0.2, critMultiplier: 2, statusChance: 0.1 }] } } };
    const rec = window.PantheonCompanion.clawsRecord(gear, { uniqueName: '/t/Smeeta', name: 'Smeeta Kavat' }, window.PantheonDamage.SLOTS);
    const mod = (compatName, type) => ({ name: 'm', compatName, type: type || 'MELEE', levelStats: [{ stats: ['+10% Melee Damage'] }] });
    return rec.name === 'Smeeta Kavat claws' && rec.uniqueName === '/t/Smeeta#claws' && W.modFits(mod('Claws'), rec) && W.modFits(mod('Kavat Claws'), rec) && !W.modFits(mod('Kubrow Claws'), rec) &&
      !W.modFits(mod('Melee'), rec) && !W.modFits(mod('Claws', 'STANCE'), rec) && !W.arcaneFits({ name: 'Melee Influence', levelStats: [{ stats: ['x'] }] }, rec) && W.hasCombo(rec) === false &&
      window.PantheonCompanion.clawsRecord(gear, { uniqueName: '/t/Smeeta', name: 'Helminth Charger' }, window.PantheonDamage.SLOTS).claws.compats.join() === 'Claws,Kubrow Claws,Helminth Claws';
  });
  T('Companion weapons: Sentinels and MOAs share theirs, the Deconstructor is the Helios\'s own, Hounds carry the Hound weapons only, beasts none', () => {
    const P = window.PantheonCompanion, w = (name, path) => ({ name, uniqueName: '/Lotus/' + path, productCategory: 'SentinelWeapons' });
    const verglas = w('Verglas', 'Types/Sentinels/SentinelWeapons/SentinelFreezeRayRifle'), vulcax = w('Vulcax', 'Types/Friendly/Pets/MoaPets/MoaPetComponents/ThermocorMoaWeapon');
    const decon = w('Deconstructor', 'Types/Sentinels/SentinelWeapons/SentGlaiveWeapon'), deconP = w('Deconstructor Prime', 'Types/Sentinels/SentinelWeapons/DeconstructorPrime/PrimeHeliosGlaiveWeapon');
    const akaten = w('Akaten', 'Types/Friendly/Pets/ZanukaPets/ZanukaPetMeleeWeaponPS'), rifle = { name: 'Braton', uniqueName: '/Lotus/Weapons/Tenno/Rifle/Braton', productCategory: 'LongGuns' };
    const carrier = { name: 'Carrier', productCategory: 'Sentinels' }, helios = { name: 'Helios Prime', productCategory: 'Sentinels' }, moa = { name: 'Para Moa', productCategory: 'MoaPets', robot: 'moa' };
    const hound = { name: 'Dorma Hound', productCategory: 'MoaPets', robot: 'hound' }, kavat = { name: 'Smeeta Kavat', productCategory: 'KubrowPets' };
    const all = [verglas, vulcax, decon, deconP, akaten, rifle], names = c => P.weaponsFor(c, all).map(x => x.name).join();
    return names(carrier) === 'Verglas,Vulcax' && names(moa) === 'Verglas,Vulcax' && names(helios) === 'Deconstructor,Deconstructor Prime,Verglas,Vulcax' &&
      names(hound) === 'Akaten' && names(kavat) === '' && !P.weaponFits(carrier, rifle);
  });
})(window.PantheonTest);

(function (T) {
  // (wave F [26]) A Zaw's stance class is its strike's kind of weapon for the grip; the wiki's stance table has
  // stances for each such class, so the planner can measure a Zaw with one.
  const M = window.PantheonModular, P = window.PantheonPlanner;
  let cache = null;
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', path, false); x.send(); return JSON.parse(x.responseText).data; };
  const table = () => cache || (cache = read('../../app/data/wiki/modular.json'));
  T('modular: a Zaw\'s stance class follows its grip (Balla: Dagger one-handed, Staff two-handed); every strike\'s class has stances; a Kitgun has none', () => {
    const t = table(), stances = read('../../app/data/wiki/stances.json');
    const one = Object.keys(t.zaw.grip).find(g => t.zaw.grip[g].Type !== 'TwoHanded'), two = Object.keys(t.zaw.grip).find(g => t.zaw.grip[g].Type === 'TwoHanded');
    const link = Object.keys(t.zaw.link)[0];
    const b1 = M.weapon(t, ['Balla', one, link]), b2 = M.weapon(t, ['Balla', two, link]);
    const every = Object.keys(t.zaw.strike).every(s => [one, two].every(g => P.stancesFor(stances, M.stanceClass(M.weapon(t, [s, g, link]))).length > 0));
    const kit = M.weapon(t, ['Catchmoon', Object.keys(t.kitgunSecondary.grip)[0], Object.keys(t.kitgunSecondary.loader)[0]]);
    return M.stanceClass(b1) === 'Dagger' && M.stanceClass(b2) === 'Staff' && every && M.stanceClass(kit) === '' && M.stanceClass(null) === '';
  });
})(window.PantheonTest);
