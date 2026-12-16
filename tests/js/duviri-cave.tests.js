// Tests for Duviri's Cave (app/js/engine/duviri-cave.js), over made-up gear. The Spiral's seeds are the game's (the
// same for every player); the generator's first values were checked by hand in PowerShell's BigInteger.
'use strict';

(function (T) {
  const C = window.PantheonDuviriCave;
  const F = n => '/Lotus/Powersuits/' + n, Wp = n => '/Lotus/Weapons/Made/Up/' + n;
  const lists = {
    3: ['Test/Test', 'Test/TestPrime', 'Alpha/Alpha', 'Beta/Beta', 'Gamma/GammaPrime', 'Delta/Delta', 'Eps/Eps', 'Zeta/Zeta'].map(F),
    1: ['Bow', 'BowPrime', 'Rifle', 'Shotgun', 'Launcher'].map(Wp),
    0: ['Pistol', 'KuvaPistol', 'Dagger', 'Thrower'].map(Wp),
    5: ['Sword', 'Staff', 'Whip', 'Fist'].map(Wp)
  };
  const NAMES = { BowPrime: 'Made Bow Prime', Bow: 'Made Bow', KuvaPistol: 'Kuva Made Pistol', Pistol: 'Made Pistol' };
  const nameOf = p => NAMES[p.split('/').pop()] || p.split('/').pop();
  const last = p => p.split('/').pop();

  T('duviri cave: a Spiral is 2 hours from 52 s past the epoch, its mood in the order Sorrow, Fear, Joy, Anger, Envy', () =>
    C.spiralStart(249644) === 1797436852000 && C.spiralAt(1797436852000) === 249644 && C.spiralAt(1797436851999) === 249643 &&
    C.mood(249644) === 'Envy' && C.mood(249645) === 'Sorrow' && C.mood(249643) === 'Anger');
  T('duviri cave: a Spiral\'s seed, and 24 draws on for each successful run (the seeds the game wrote: 2 runs into 249643, 1 into 249644)', () =>
    C.seed(249644, 0).toString() === '6652669777709667597' && C.seed(249643, 2).toString() === '15462717078307424925' &&
    C.seed(249644, 1).toString() === '15167424615982107621');
  T('duviri cave: the generator\'s whole numbers and fractions (from 1: 4, 9, 5, 7, 6 out of 0..9, then 0.002045), a range of one draws nothing', () => {
    const r = C.rng(1n), ints = [0, 1, 2, 3, 4].map(() => r.int(0, 9)), f = r.fraction(), same = r.int(3, 3);
    return ints.join(',') === '4,9,5,7,6' && Math.abs(f - 0.0020450949668884277) < 1e-9 && same === 3 && r.draws === 6;
  });
  T('duviri cave: each list keeps the inventory\'s order, once each, without Kitguns, Zaws, the Drifter\'s melee or bayonets', () => {
    const inv = { Suits: [{ ItemType: F('A/A') }, { ItemType: F('B/B') }, { ItemType: F('A/A') }, null],
      LongGuns: [{ ItemType: '/Lotus/Weapons/SolarisUnited/Primary/LotusModularPrimary' }, { ItemType: Wp('Bow') }],
      Pistols: [{ ItemType: '/Lotus/Weapons/SolarisUnited/Secondary/LotusModularSecondary' }],
      Melee: [{ ItemType: '/Lotus/Weapons/Ostron/Melee/LotusModularWeapon' }, { ItemType: '/Lotus/Weapons/Tenno/Melee/Made/DrifterTazerWeapon' }, { ItemType: Wp('Sword') }] };
    const p = C.pools(inv);
    return p[3].join() === [F('A/A'), F('B/B')].join() && p[1].join() === Wp('Bow') && p[0].length === 0 && p[5].join() === Wp('Sword') && C.pools(null)[3].length === 0;
  });
  T('duviri cave: a family: a Warframe\'s folder, a weapon\'s name less Prime, Kuva and the other version words', () =>
    C.family(F('Test/TestPrime'), nameOf) === 'Test' && C.family(Wp('BowPrime'), nameOf) === 'Made Bow' && C.family(Wp('KuvaPistol'), nameOf) === 'Made Pistol' &&
    C.family(Wp('Rifle'), () => '') === Wp('Rifle'));
  T('duviri cave: the offers from a seed: 5 Warframes (the Prime shown), 8 weapons in the game\'s order, an unowned one marked, one of each family', () => {
    const o = C.roll(C.seed(249644, 0), lists, nameOf);
    const fams = o.warframes.map(w => w.family).concat(o.weapons.map(w => w.family));
    return o.warframes.map(w => last(w.path)).join() === 'TestPrime,GammaPrime,Alpha,Delta,Beta' &&
      o.weapons.map(w => w.category + ':' + last(w.path) + (w.owned ? '' : '!') + w.versions).join() === '1:Rifle1,0:Dagger1,5:Whip1,0:KuvaPistol2,1:SentBryskoShotgunPlayer!0,5:Staff1,5:Sword1,1:Shotgun1' &&
      new Set(fams).size === fams.length && o.draws === 22;
  });
  T('duviri cave: the forecast: this Spiral and the next ones; the runs count only when the copy was made in this Spiral', () => {
    const now = C.spiralStart(249644) + 3600000, inv = { Suits: lists[3].map(t => ({ ItemType: t })), LongGuns: lists[1].map(t => ({ ItemType: t })), Pistols: lists[0].map(t => ({ ItemType: t })), Melee: lists[5].map(t => ({ ItemType: t })) };
    const fresh = C.forecast({ inventory: inv, nameOf, now, runs: 1, runsAt: now - 60000, count: 3 });
    const stale = C.forecast({ inventory: inv, nameOf, now, runs: 1, runsAt: C.spiralStart(249644) - 1 });
    return fresh.length === 3 && fresh[0].spiral === 249644 && fresh[0].runs === 1 && fresh[0].seed === '15167424615982107621' && fresh[1].mood === 'Sorrow' && fresh[1].runs === 0 &&
      fresh[0].to === fresh[1].from && stale.length === 5 && stale[0].runs === 0 && stale[0].seed === '6652669777709667597' && fresh[0].warframes.length === 5 && fresh[0].weapons.length === 8;
  });
  T('duviri cave: a weapon with an Incarnon adapter is the version shown, even when another was got later', () => {
    const inv = { LongGuns: [{ ItemType: Wp('Bow'), Features: 512 }, { ItemType: Wp('BowPrime'), Features: 1 }] }, p = C.pools(inv);
    const solo = { 3: lists[3], 1: p[1], 0: [], 5: [], incarnon: p.incarnon }, w = C.roll(C.seed(249644, 0), solo, nameOf).weapons.find(x => x.category === 1);
    const plain = C.roll(C.seed(249644, 0), { 3: lists[3], 1: p[1], 0: [], 5: [] }, nameOf).weapons.find(x => x.category === 1);
    return p.incarnon.join() === Wp('Bow') && last(w.path) === 'Bow' && w.adapter === true && w.versions === 2 && last(plain.path) === 'BowPrime' && plain.adapter === false;
  });
  T('duviri cave: without an adapter a variant proper (Prime, Vandal, Wraith, Kuva...) is shown over a base or Prisma got later; between bases the last got, marked unsure', () => {
    const names = { Gun: 'Made Gun', GunPrime: 'Made Gun Prime', GunPrisma: 'Prisma Made Gun', Axe: 'Made Axe', AxeDex: 'Dex Made Axe' }, nm = p => names[p.split('/').pop()] || '';
    const one = list => C.roll(C.seed(249644, 0), { 3: lists[3], 1: list.map(Wp), 0: [], 5: [] }, nm).weapons.find(x => x.category === 1);
    const a = one(['GunPrime', 'Gun']), b = one(['Gun', 'GunPrisma']), c = one(['AxeDex', 'Axe']), d = one(['Gun']);
    return last(a.path) === 'GunPrime' && a.sure === true && last(b.path) === 'GunPrisma' && b.sure === false && last(c.path) === 'Axe' && c.sure === false && d.sure === true;
  });
  T('duviri cave: an unowned item is offered once a roll at most (Fear 249646 after 3 runs drew the melee one twice before)', () => {
    let ok = true;
    for (let sp = 249600; sp < 249700 && ok; sp++) for (let r = 0; r < 4 && ok; r++) { const o = C.roll(C.seed(sp, r), lists, nameOf); const un = o.weapons.filter(w => !w.owned).map(w => w.path); ok = new Set(un).size === un.length; }
    return ok;
  });
})(window.PantheonTest);
