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
  T('duviri cave (2026-12-17): after Kullervo is picked the game draws once more; Dex Dakra is not Dakra Prime\'s family', () => {
    // An account owning every family (no unowned chances), with Kullervo or another Warframe at the same place.
    const none = { 3: [], 1: [], 0: [], 5: [] }, kv = F('PaxDuviricus/PaxDuviricus');
    const at = p => Object.assign({}, lists, { 3: lists[3].slice(0, 2).concat([p], lists[3].slice(2)), unowned: none });
    const a = C.roll(C.seed(249644, 0), at(kv), nameOf), b = C.roll(C.seed(249644, 0), at(F('Kappa/Kappa')), nameOf);
    const kvAt = a.warframes.findIndex(w => w.path === kv), dex = { Dk: 'Dex Dakra', DkP: 'Dakra Prime', Sy: 'Dex Sybaris' }, nm = p => dex[p.split('/').pop()] || '';
    return kvAt === 1 && b.warframes[1].path === F('Kappa/Kappa') && a.draws === b.draws + 1 && C.family(Wp('Dk'), nm) === 'Dex Dakra' && C.family(Wp('DkP'), nm) === 'Dakra' && C.family(Wp('Sy'), nm) === 'Sybaris';
  });
  T('duviri cave (2026-12-17): the Machete\'s version is drawn among those owned (marked unsure); another family of three takes its top tier', () => {
    const none = { 3: [], 1: [], 0: [], 5: [] }, nm = p => ({ M1: 'Machete', M2: 'Machete Wraith', M3: 'Prisma Machete', G1: 'Gorp', G2: 'Gorp Wraith', G3: 'Prisma Gorp' })[p.split('/').pop()] || p.split('/').pop();
    const with5 = ids => Object.assign({}, lists, { 5: ids.map(Wp), unowned: none });
    const a = C.roll(C.seed(249644, 0), with5(['M1', 'M2', 'M3']), nm), b = C.roll(C.seed(249644, 0), with5(['G1', 'G2', 'G3']), nm);
    const m = a.weapons.find(w => w.category === 5), g = b.weapons.find(w => w.category === 5);
    return m.family === 'Machete' && m.sure === false && m.versions === 3 && ['M1', 'M2', 'M3'].includes(last(m.path)) &&
      last(g.path) === 'G2' && g.sure === true && a.draws === b.draws + 1;
  });
  T('duviri cave: the forecast: this Spiral and the next ones; the runs count only when the copy was made in this Spiral', () => {
    const now = C.spiralStart(249644) + 3600000, inv = { PlayerSkills: { LPS_DRIFT_OPPORTUNITY: 9 }, Suits: lists[3].map(t => ({ ItemType: t })), LongGuns: lists[1].map(t => ({ ItemType: t })), Pistols: lists[0].map(t => ({ ItemType: t })), Melee: lists[5].map(t => ({ ItemType: t })) };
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
  T('duviri cave: without an adapter the highest tier is shown, whatever was got later (a Prime over a base, a Prisma or Dex over a base); two of one tier are marked unsure', () => {
    const names = { Gun: 'Made Gun', GunPrime: 'Made Gun Prime', GunPrisma: 'Prisma Made Gun', GunDex: 'Dex Made Gun', Axe: 'Made Axe', AxeDex: 'Dex Made Axe' }, nm = p => names[p.split('/').pop()] || '';
    const one = list => C.roll(C.seed(249644, 0), { 3: lists[3], 1: list.map(Wp), 0: [], 5: [] }, nm).weapons.find(x => x.category === 1);
    const a = one(['GunPrime', 'Gun']), b = one(['GunPrisma', 'Gun']), c = one(['AxeDex', 'Axe']), d = one(['Gun']), e = one(['GunPrisma', 'GunDex']);
    return last(a.path) === 'GunPrime' && a.sure === true && last(b.path) === 'GunPrisma' && b.sure === true && last(c.path) === 'AxeDex' && c.sure === true && d.sure === true && e.sure === false;
  });
  const game = [
    { path: F('Test/Test'), name: 'Test', category: 3 }, { path: F('Test/TestPrime'), name: 'Test Prime', category: 3 }, { path: F('Omega/Omega'), name: 'Omega', category: 3 },
    { path: F('Omega/OmegaPrime'), name: 'Omega Prime', category: 3 }, { path: F('Excal/Excal'), name: 'Excalibur', category: 3 }, { path: F('Mag/Mag'), name: 'Mag', category: 3 },
    { path: Wp('Bow'), name: 'Made Bow', category: 1 }, { path: Wp('Lance'), name: 'Made Lance', category: 1 }, { path: Wp('LancePrime'), name: 'Made Lance Prime', category: 1 },
    { path: Wp('KuvaHarp'), name: 'Kuva Made Harp', category: 1 }, { path: Wp('Pike'), name: 'Made Pike', category: 5 }];
  const gnames = {}; for (const g of game) gnames[g.path] = g.name;
  const gname = p => gnames[p] || nameOf(p);
  T('duviri cave: the version tiers: Prime; Kuva, Tenet, Coda; Vandal, Wraith, Carmine; syndicate versions; Prisma, Dex; the base; MK1-', () =>
    C.tier('Made Gun Prime') > C.tier('Kuva Made Gun') && C.tier('Tenet Made Gun') === C.tier('Coda Made Gun') && C.tier('Kuva Made Gun') > C.tier('Made Gun Wraith') &&
    C.tier('Made Gun Vandal') === C.tier('Carmine Made Gun') && C.tier('Made Gun Wraith') > C.tier('Sancti Made Gun') && C.tier('Telos Made Gun') > C.tier('Prisma Made Gun') &&
    C.tier('Dex Made Gun') === C.tier('Prisma Made Gun') && C.tier('Prisma Made Gun') > C.tier('Made Gun') && C.tier('Made Gun') > C.tier('MK1-Made Gun'));
  T('duviri cave: the Drifter\'s Opportunity sets how many are offered (Warframes 3, 4 from rank 4, 5 from 8; weapons 4, 6 from 2, 8 from 7), the same draws stopped early', () => {
    const at = rank => { const l = C.pools({ PlayerSkills: { LPS_DRIFT_OPPORTUNITY: rank }, Suits: lists[3].map(t => ({ ItemType: t })), LongGuns: lists[1].map(t => ({ ItemType: t })), Pistols: lists[0].map(t => ({ ItemType: t })), Melee: lists[5].map(t => ({ ItemType: t })) }, nameOf);
      return { l, o: C.roll(C.seed(249644, 0), l, nameOf) }; };
    const r0 = at(0), r4 = at(4), r9 = at(9), r2 = at(2);
    return r0.o.warframes.length === 3 && r0.o.weapons.length === 4 && r2.o.weapons.length === 6 && r4.o.warframes.length === 4 && r9.o.warframes.length === 5 && r9.o.weapons.length === 8 &&
      r0.o.warframes.every((w, i) => w.path === r9.o.warframes[i].path) && r0.l.unchecked.includes('Opportunity rank 0') && r9.l.unchecked.length === 0;
  });
  T('duviri cave: what an account owns nothing of comes from the game\'s items: a family\'s base version only (none where it exists only as a Prime or Kuva)', () => {
    const l = C.pools({ PlayerSkills: { LPS_DRIFT_OPPORTUNITY: 9 }, Suits: [{ ItemType: F('Test/Test') }], LongGuns: [{ ItemType: Wp('Bow') }] }, gname, game);
    return l.unowned[3].join() === [F('Omega/Omega'), F('Excal/Excal'), F('Mag/Mag')].join() && l.unowned[1].join() === Wp('Lance') && l.unowned[5].join() === Wp('Pike') &&
      l.unowned[0].length === 0 && l.unchecked.includes('gear not yet owned');
  });
  T('duviri cave: at Mastery Rank 5 or below the Warframes come from the fixed list, each marked owned or not', () => {
    const l = C.pools({ PlayerLevel: 3, PlayerSkills: { LPS_DRIFT_OPPORTUNITY: 9 }, Suits: [{ ItemType: F('Mag/Mag') }] }, gname, game);
    const o = C.roll(C.seed(249644, 0), l, gname);
    return l[3].join() === [F('Excal/Excal'), F('Mag/Mag')].join() && l.unchecked.includes('Mastery Rank 5 or below') && o.warframes.length === 2 &&
      o.warframes.find(w => w.path === F('Mag/Mag')).owned === true && o.warframes.find(w => w.path === F('Excal/Excal')).owned === false;
  });
  T('duviri cave: an unowned item is offered once a roll at most (Fear 249646 after 3 runs drew the melee one twice before)', () => {
    let ok = true;
    for (let sp = 249600; sp < 249700 && ok; sp++) for (let r = 0; r < 4 && ok; r++) { const o = C.roll(C.seed(sp, r), lists, nameOf); const un = o.weapons.filter(w => !w.owned).map(w => w.path); ok = new Set(un).size === un.length; }
    return ok;
  });
  // The Spiral Forecast's pieces (made-up gear and classes).
  T('duviri cave (forecast): a Spiral\'s roll after runs is the forecast\'s; the Spirals over a span, in order', () => {
    const now = C.spiralStart(249644) + 60000, inv = { PlayerSkills: { LPS_DRIFT_OPPORTUNITY: 9 }, Suits: lists[3].map(t => ({ ItemType: t })), LongGuns: lists[1].map(t => ({ ItemType: t })), Pistols: lists[0].map(t => ({ ItemType: t })), Melee: lists[5].map(t => ({ ItemType: t })) };
    const f = C.forecast({ inventory: inv, nameOf, now, runs: 2, runsAt: now }), l = C.pools(inv, nameOf), r = C.rollAt(249644, 2, l, nameOf);
    const span = C.spiralsBetween(C.spiralStart(249644) + 1, C.spiralStart(249647));
    return r.warframes.map(w => w.path).join() === f[0].warframes.map(w => w.path).join() && r.weapons.map(w => w.path).join() === f[0].weapons.map(w => w.path).join() &&
      span.join() === '249644,249645,249646' && C.spiralsBetween(C.spiralStart(249644), C.spiralStart(249644)).length === 0;
  });
  T('duviri cave (forecast): what the account has: rank from affinity (Warframe 1000, weapon 500 a rank squared, up to 40), Forma, an adapter; the best of two', () => {
    const facts = C.ownedFacts({ Suits: [{ ItemType: F('Test/Test'), XP: 900000, Polarized: 2 }], LongGuns: [{ ItemType: Wp('Bow'), XP: 500 * 100, Features: 512 }, { ItemType: Wp('Bow'), XP: 500 * 400, Polarized: 1 }],
      Melee: [{ ItemType: Wp('Sword'), XP: 500 * 2000 }] });
    const t = facts.get(F('Test/Test')), b = facts.get(Wp('Bow')), s = facts.get(Wp('Sword'));
    return t.rank === 30 && t.forma === 2 && !t.adapter && b.rank === 20 && b.forma === 1 && b.adapter && s.rank === 40 && !facts.has(Wp('Whip'));
  });
  T('duviri cave (forecast): an offer described: its class, version word, Incarnon (by family), adapter, owned, rank, mastery', () => {
    const facts = C.ownedFacts({ LongGuns: [{ ItemType: Wp('BowPrime'), XP: 500 * 1600, Features: 512, Polarized: 3 }] });
    const ctx = { nameOf, kindOf: p => (/Bow/.test(p) ? 'Bow' : 'Rifle'), incarnon: new Set(['Made Bow']), facts };
    const a = C.describe({ path: Wp('BowPrime'), adapter: true }, 1, ctx), b = C.describe({ path: Wp('Rifle') }, 1, ctx), w = C.describe({ path: F('Test/TestPrime'), owned: false }, 3, ctx);
    return a.name === 'Made Bow Prime' && a.kind === 'Bow' && a.version === 'Prime' && a.incarnon && a.adapter && a.rank === 30 && a.forma === 3 && a.mastered &&
      b.kind === 'Rifle' && !b.incarnon && b.version === '' && !b.mastered && w.kind === 'Warframe' && w.owned === false && !w.incarnon &&
      C.version('Kuva Made Pistol') === 'Kuva' && C.version('MK1-Made Gun') === 'MK1' && C.version('Made Gun Wraith') === 'Wraith';
  });
  T('duviri cave (forecast): the filters: any in a list, every filter given; nothing chosen matches nothing; "all in one roll" needs every name', () => {
    const it = (name, kind, extra) => Object.assign({ name, kind, version: C.version(name), incarnon: false, adapter: false, owned: true, rank: 30, mastered: true }, extra || {});
    const roll = { all: [it('Made Bow Prime', 'Bow', { incarnon: true }), it('Made Rifle', 'Rifle', { owned: false, rank: 0, mastered: false }), it('Made Sword', 'Sword')] };
    const names = f => C.rollMatches(roll, f).map(i => i.name).join();
    return !C.filtering({}) && names({}) === '' && names({ kinds: ['Bow', 'Rifle'] }) === 'Made Bow Prime,Made Rifle' && names({ kinds: ['Bow', 'Rifle'], versions: ['Prime'] }) === 'Made Bow Prime' &&
      names({ incarnon: 'takes' }) === 'Made Bow Prime' && names({ incarnon: 'installed' }) === '' && names({ notOwned: true }) === 'Made Rifle' && names({ notMastered: true }) === 'Made Rifle' &&
      names({ names: ['Made Sword', 'Made Rifle'] }) === 'Made Rifle,Made Sword' && names({ names: ['Made Sword', 'Made Whip'], all: true }) === '' && names({ names: ['Made Sword', 'Made Rifle'], all: true }) === 'Made Rifle,Made Sword';
  });
  T('duviri cave (forecast): a roll the game showed is placed by its seed (Spiral and runs, a Spiral off by the clock), and compared with the forecast', () => {
    const at = C.spiralStart(249644) + 5000, seen = { at, seed: C.seed(249644, 3).toString(), picks: [] };
    const early = { at: C.spiralStart(249645) - 20000, seed: C.seed(249645, 0).toString() }, wrong = { at, seed: '12345' };
    const r = C.roll(C.seed(249644, 0), lists, nameOf), paths = r.warframes.concat(r.weapons).map(x => ({ path: x.path, category: x.category == null ? 3 : x.category, owned: true }));
    const same = C.compareSeen(paths, r), off = C.compareSeen(paths.slice(1).concat([{ path: Wp('Made Other'), category: 1 }]), r), cached = C.compareSeen([], r);
    const back = C.seenRoll(paths);
    return JSON.stringify(C.placeSeen(seen)) === '{"spiral":249644,"runs":3}' && JSON.stringify(C.placeSeen(early)) === '{"spiral":249645,"runs":0}' && C.placeSeen(wrong) === null &&
      same.same && !off.same && off.missing.length === 1 && off.extra.length === 1 && cached.same && back.warframes.length === r.warframes.length && back.weapons.length === r.weapons.length;
  });
})(window.PantheonTest);
