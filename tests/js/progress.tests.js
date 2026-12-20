// Tests for account progress (app/js/engine/progress.js) and the account's progress part (app/js/engine/account.js),
// over a made-up catalogue and a made-up inventory.
'use strict';

(function (T) {
  const P = window.PantheonProgress, A = window.PantheonAccount;
  const row = (id, name, category, extra) => ({ id: '/Lotus/Test/' + id, name, category, entry: Object.assign({ name }, extra || {}) });
  const catalogue = [
    row('FrameA', 'Frame A', 'Warframe'), row('FrameB', 'Frame B', 'Warframe', { masteryReq: 8 }), row('FrameC', 'Frame C', 'Warframe'),
    row('Rifle', 'Rifle', 'Primary'), row('KuvaRifle', 'Kuva Rifle', 'Primary', { masteryReq: 13 }), row('Mech', 'Mech', 'Necramech'),
    row('Hidden', 'Hidden', 'Primary', { excludeFromCodex: true }), row('PvP/Rifle', 'Arena Rifle', 'Primary'), Object.assign(row('ZawPart', 'A Zaw Strike', 'Secondary'), { file: 'ExportWeapons' }), row('Mod', 'A Mod', 'Mod'), row('Res', 'A Resource', 'Resource')
  ];
  const account = { summary: { mr: 5 }, arsenal: [{ type: '/Lotus/Test/FrameA' }, { type: '/Lotus/Test/FrameC' }, { type: '/Lotus/Test/Rifle' }],
    progress: { xp: [{ type: '/Lotus/Test/FrameA', xp: 900000 }, { type: '/Lotus/Test/FrameC', xp: 100000 }, { type: '/Lotus/Test/Rifle', xp: 450000 }, { type: '/Lotus/Test/KuvaRifle', xp: 450000 }, { type: '/Lotus/Test/Mech', xp: 1600000 }],
      quests: [{ type: '/Lotus/Test/QuestOneKeyChain', done: true }, { type: '/Lotus/Test/QuestTwoKeyChain', done: false }],
      nodes: [{ tag: 'SolNode1', completes: 3, tier: 1 }, { tag: 'SolNode2', completes: 1, tier: 0 }, { tag: 'SolNode3', completes: 0, tier: 0 }] } };

  T('progress: mastery counts a thing once its XP reaches its top rank (30, or 40 for Kuva weapons and Necramechs), owned or not', () => {
    const m = P.mastery(catalogue, account), kind = n => m.kinds.find(k => k.name === n);
    // Frame A 900,000 = rank 30 (1,000 x 30^2). Frame C 100,000 = rank 10. Rifle 450,000 = rank 30 (500 x 30^2).
    // Kuva Rifle 450,000 = rank 30 of 40: not mastered, and not owned. Mech 1,600,000 = rank 40 of 40.
    return m.total === 6 && m.mastered === 3 && kind('Warframe').total === 3 && kind('Warframe').mastered === 1 &&
      kind('Warframe').levelling.length === 1 && kind('Warframe').levelling[0].name === 'Frame C' && kind('Warframe').levelling[0].rank === 10 &&
      kind('Warframe').unowned.length === 1 && kind('Warframe').unowned[0].masteryReq === 8 &&
      kind('Primary').total === 2 && kind('Primary').mastered === 1 && kind('Primary').unowned[0].name === 'Kuva Rifle' && kind('Primary').unowned[0].rank === 30 &&
      kind('Necramech').mastered === 1 && !m.kinds.some(k => k.name === 'Melee');
  });
  T('progress: with no account nothing is mastered and everything is still to get; hidden things, arena copies and modular parts are not counted', () => {
    const m = P.mastery(catalogue, null);
    return m.total === 6 && m.mastered === 0 && m.kinds.every(k => k.levelling.length === 0) && P.maxRank(catalogue[4]) === 40 && P.maxRank(catalogue[3]) === 30 && P.rankOf(449999, 500, 30) === 29;
  });
  T('progress: quests are done, started or not started against the game\'s list of quest chains', () => {
    const keys = [{ uniqueName: '/Lotus/Test/QuestOneKeyChain', name: 'One' }, { uniqueName: '/Lotus/Test/QuestTwoKeyChain', name: 'Two' }, { uniqueName: '/Lotus/Test/QuestThreeKeyChain', name: 'Three' }, { uniqueName: '/Lotus/Test/SomeKey', name: 'A key, not a quest' }];
    const q = P.quests(keys, account), state = n => q.list.find(x => x.name === n).state;
    return q.total === 3 && q.done === 1 && state('One') === 'done' && state('Two') === 'started' && state('Three') === 'not started' && P.quests(keys, null).done === 0;
  });
  T('progress: the star chart counts nodes done and Steel Path nodes per planet, and names what is left', () => {
    const regions = [{ uniqueName: 'SolNode1', name: 'Alpha', systemName: 'Earth' }, { uniqueName: 'SolNode2', name: 'Beta', systemName: 'Earth' }, { uniqueName: 'SolNode3', name: 'Gamma', systemName: 'Mars' }, { uniqueName: 'SolNode4', name: 'Delta', systemName: 'Mars' }];
    const s = P.starChart(regions, account), earth = s.planets.find(p => p.name === 'Earth'), mars = s.planets.find(p => p.name === 'Mars');
    return s.total === 4 && s.done === 2 && s.steel === 1 && earth.done === 2 && earth.steel === 1 && earth.left.length === 0 && mars.done === 0 && mars.left.join() === 'Gamma,Delta';
  });
  T('account: the progress part carries mastery XP, quests, star chart nodes and what the Foundry is building', () => {
    const inv = { XPInfo: [{ ItemType: '/Lotus/Test/FrameA', XP: 12345 }], QuestKeys: [{ ItemType: '/Lotus/Test/QuestOneKeyChain', Completed: true }, { ItemType: '/Lotus/Test/QuestTwoKeyChain' }],
      Missions: [{ Tag: 'SolNode1', Completes: 2, Tier: 1 }], PendingRecipes: [{ ItemType: '/Lotus/Test/HelmetBlueprint', CompletionDate: { $date: { $numberLong: '1700000000000' } } }] };
    const p = A.buildAccount(inv, []).progress, none = A.buildAccount({}, []).progress;
    return p.xp[0].type === '/Lotus/Test/FrameA' && p.xp[0].xp === 12345 && p.quests[0].done === true && p.quests[1].done === false && p.nodes[0].tag === 'SolNode1' && p.nodes[0].tier === 1 &&
      p.building[0].type === '/Lotus/Test/HelmetBlueprint' && p.building[0].doneAt === 1700000000000 && none.xp.length === 0 && none.building.length === 0;
  });
  // (2026-12-19, the one XP-to-rank rule) rankOf(xp, kind, cap): kind by inventory list, category, game id or both.
  T('rankOf: 1,000 affinity a rank for Warframes, companions, Archwings, Necramechs, K-Drives and a Warframe\'s own hound or kavat; 500 else', () => {
    const P = window.PantheonProgress, r = (xp, kind, cap) => P.rankOf(xp, kind, cap);
    return r(900000, 'Suits') === 30 && r(900000, 'Warframe') === 30 && r(899999, 'Suits') === 29 && r(450000, 'LongGuns') === 30 && r(449999, 'LongGuns') === 29 &&
      r(250000, 'Sentinels') === 15 && r(250000, 'KubrowPets') === 15 && r(250000, 'Hoverboards') === 15 && r(250000, 'SpaceSuits') === 15 && r(250000, 'Pistols') === 22 &&
      r(1600000, 'MechSuits') === 40 && r(1600000, 'Suits') === 30 && r(800000, 'LongGuns', 40) === 40 && r(800000, 'LongGuns') === 30 &&
      r(250000, { source: 'SpecialItems', id: '/Lotus/Powersuits/Made/Hound/MadeHoundSuit' }) === 15 && r(250000, { source: 'SpecialItems', id: '/Lotus/Powersuits/Made/MadeExaltedSword' }) === 22 &&
      r(250000, '/Lotus/Powersuits/Made/Made') === 15 && r(250000, '/Lotus/Powersuits/Made/MadeMeleeWeapon') === 22 && r(250000, '/Lotus/Types/Friendly/Pets/CreaturePets/MadePetPowerSuit') === 15 &&
      r(250000, '/Lotus/Types/Friendly/Pets/MoaPets/MoaPetParts/MadeLeg') === 22 && r(250000, '/Lotus/Types/Friendly/Pets/MoaPets/MoaPetComponents/MadeWeapon') === 22 &&
      r(250000, '/Lotus/Types/Vehicles/Motorcycle/MadeBike') === 15 && r(250000, 'Motorcycles') === 15 && r(30, 2) === 3;
  });
  T('rankOf and maxRank: Necramechs, Kuva, Tenet, Coda, Dual Coda and Paracesis top out at 40, the rest at 30', () => {
    const P = window.PantheonProgress;
    return P.maxRank({ category: 'Necramech' }) === 40 && P.maxRank({ name: 'Kuva Bramma' }) === 40 && P.maxRank({ name: 'Dual Coda Torxica' }) === 40 && P.maxRank({ name: 'Paracesis' }) === 40 &&
      P.maxRank({ name: 'Tenet Arca Plasmor' }) === 40 && P.maxRank({ name: 'Braton' }) === 30 && P.maxRank(null) === 30 && P.maxRank({}) === 30 &&
      P.rankOf(1e9, { source: 'MechSuits' }) === 40 && P.rankOf(1e9, { source: 'LongGuns', name: 'Kuva Karak' }) === 40 && P.rankOf(1e9, 'LongGuns') === 30;
  });
  T('rankOf is total: missing, negative or wrong-type XP is rank 0; an unknown kind counts 500; a bad cap is the default; never NaN or past the cap', () => {
    const P = window.PantheonProgress, ok = v => Number.isInteger(v) && v >= 0 && v <= 40;
    const odd = [undefined, null, NaN, -5, 'abc', {}, [], Infinity, -Infinity, '450000'];
    const kinds = [undefined, null, '', 'Nonsense', 42, -1, 0, NaN, {}, [], { id: 5 }, '/Lotus/', '/', 'Suits'];
    const caps = [undefined, null, NaN, -3, 0, 'x', Infinity, 12.7];
    for (const x of odd) for (const k of kinds) for (const c of caps) if (!ok(P.rankOf(x, k, c)) && !(c === Infinity && P.rankOf(x, k, c) <= 1000)) return false;
    return P.rankOf(undefined, 'Suits') === 0 && P.rankOf(-100, 'Suits') === 0 && P.rankOf('450000', 'LongGuns') === 30 && P.rankOf(Infinity, 'LongGuns') === 0 &&
      P.rankOf(450000, 'Nonsense') === 30 && P.rankOf(450000, 'LongGuns', 12.7) === 12 && P.rankOf(450000, 'LongGuns', -3) === 30 && P.perRankOf(null) === 500 && P.perRankOf(0) === 500;
  });
  // (Index plan step 1) The one rule for "owned", beside "mastered": a copy in the arsenal or a count above 0 anywhere
  // the account counts things; ids with or without the shop part; total on broken input. All made up.
  T('owned: one rule (arsenal copies, resources, blueprints, gear, mods; with or without the shop part); copyOf and statesOf give Your copy and the chips; broken input is not owned', () => {
    const acc = { summary: { mr: 8 },
      arsenal: [{ type: '/Lotus/Test/Rifle', source: 'LongGuns', rank: 12, maxRank: 30, forma: 2, mastered: false, customName: 'Old Faithful' }, { type: '/Lotus/Test/Rifle', source: 'LongGuns', rank: 30, maxRank: 30, mastered: true }],
      resources: [{ type: '/Lotus/StoreItems/Test/Ore', count: 5 }, { type: '/Lotus/Test/None', count: 0 }], blueprints: [{ type: '/Lotus/Test/RifleBlueprint', count: 1 }],
      consumables: [{ type: '/Lotus/Test/Cipher', count: 3 }], mods: [{ type: '/Lotus/Test/Mod', copies: 2 }, null],
      progress: { xp: [{ type: '/Lotus/Test/Sold', xp: 450000 }, { type: '/Lotus/Test/Halfway', xp: 72000 }] } };
    const sold = { id: '/Lotus/Test/Sold', name: 'Sold Rifle', category: 'Primary', file: 'ExportWeapons', entry: { slot: 1, masteryReq: 10 } };
    const half = { id: '/Lotus/Test/Halfway', name: 'Halfway', category: 'Primary', file: 'ExportWeapons', entry: { slot: 1 } };
    const rifle = P.copyOf(acc, '/Lotus/Test/Rifle'), gone = P.copyOf(acc, sold.id, sold), part = P.copyOf(acc, half.id, half);
    const counts = P.ownedCount(acc, '/Lotus/Test/Ore') === 5 && P.ownedCount(acc, '/Lotus/StoreItems/Test/Ore') === 5 && P.ownedCount(acc, '/Lotus/Test/Rifle') === 2 &&
      P.isOwned(acc, '/Lotus/Test/RifleBlueprint') && P.isOwned(acc, '/Lotus/Test/Cipher') && P.ownedCount(acc, '/Lotus/Test/Mod') === 2 && !P.isOwned(acc, '/Lotus/Test/None');
    const copy = rifle.owned && rifle.count === 2 && rifle.copies.length === 2 && rifle.copies[0].custom === 'Old Faithful' && rifle.copies[0].forma === 2 && rifle.mastered && rifle.states.owned && !rifle.states.levelling;
    const before = !gone.owned && gone.builtBefore && gone.mastered && gone.states.notOwned && gone.states.mrLocked === 10 && gone.rank === 30;
    const levelling = !part.owned && !part.mastered && part.rank === 12 && part.builtBefore && part.states.levelling === null;
    const odd = [null, undefined, 5, 'x', {}, { arsenal: 'nope', resources: [null, 7] }].every(a => !P.isOwned(a, '/Lotus/Test/Ore') && P.ownedCount(a, '') === 0) &&
      P.copyOf(null, 'x') === null && JSON.stringify(P.statesOf(null, 'x')) === '{}' && P.copyOf({}, null).owned === false;
    if (counts && copy && before && levelling && odd) return true;
    throw new Error(JSON.stringify({ counts, copy, before, levelling, odd }));
  });
  // (Index plan step 2) K-Drive boards (one a deck) and the Plexus give mastery, 1,000 a rank; Lugh lists the kinds in
  // the one kind tree's order. A board counts by its deck's XP or a built board in the arsenal that is mastered. Made up.
  T('mastery: K-Drive boards (by deck) and the Plexus count, 1,000 a rank, in the kind tree\'s order; a board is owned and mastered through the arsenal\'s K-Drive built on it', () => {
    const deck = n => ({ id: '/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/Test' + n + '/Test' + n + 'Deck', name: 'Deck ' + n, category: 'Secondary', file: 'ExportWeapons', entry: { name: 'Deck ' + n } });
    const cat = [deck('A'), deck('B'), deck('C'), { id: '/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness', name: 'Plexus', category: 'Special', entry: {} },
      { id: '/Lotus/Test/Frame', name: 'Frame', category: 'Warframe', entry: { name: 'Frame' } },
      { id: '/Lotus/Types/Vehicles/Hoverboard/HoverboardParts/PartComponents/TestA/TestAEngine', name: 'Engine A', category: 'Secondary', file: 'ExportWeapons', entry: { name: 'Engine A' } }];
    const acc = { arsenal: [{ type: '/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit', picture: deck('B').id, source: 'Hoverboards', rank: 30, xp: 900000, mastered: true },
      { type: '/Lotus/Types/Vehicles/Hoverboard/HoverboardSuit', picture: deck('C').id, source: 'Hoverboards', rank: 10, xp: 100000, mastered: false }],
      progress: { xp: [{ type: deck('A').id, xp: 900000 }, { type: '/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness', xp: 400000 }] } };
    const m = P.mastery(cat, acc), by = n => m.kinds.find(k => k.name === n) || {};
    const kd = by('K-Drive'), px = by('Plexus');
    const ok = kd.total === 3 && kd.mastered === 2 && kd.levelling.length === 1 && kd.levelling[0].rank === 10 && px.total === 1 && px.mastered === 0 && px.unowned[0].rank === 20 &&
      P.masteryRule(deck('A')).per === 1000 && P.masteryRule(cat[3]).per === 1000 && P.masteryKind(cat[5]) === 'Secondary' && !P.masterable(cat[5]) &&
      m.kinds.map(k => k.name).join() === 'Warframe,K-Drive,Plexus' && P.ORDER.indexOf('Necramech') < P.ORDER.indexOf('K-Drive') && P.ORDER.indexOf('Amp') < P.ORDER.indexOf('Plexus');
    if (ok) return true;
    throw new Error(JSON.stringify({ kinds: m.kinds.map(k => [k.name, k.total, k.mastered, k.levelling.length]), order: P.ORDER }));
  });
  // (2026-12-19, the lead) Modular gear gives mastery once, for the part that names it: an Amp by its prism (and the
  // Mote and Sirocco), a Zaw by its strike, a Kitgun by its chamber, a MOA or Hound by its model; never a scaffold,
  // brace, grip, link, handle, blueprint or the Doppelganger Grimoire. Venari-like companions and Hound weapons count
  // though DE hides them from its codex. Ids shaped like DE's, made up.
  T('mastery: modular gear counts once by the part that names it (Amp prism, Zaw strike, Kitgun chamber, MOA and Hound model); scaffolds, braces, handles and blueprints do not', () => {
    const w = (id, name, category, extra) => ({ id: '/Lotus/' + id, name, category, file: 'ExportWeapons', entry: Object.assign({ name }, extra || {}) });
    const cat = [
      w('Weapons/Sentients/OperatorAmplifiers/SetT/Barrel/TestAmpBarrelPartA', 'Test Prism', 'Amp'), w('Weapons/Sentients/OperatorAmplifiers/SetT/Chassis/TestAmpChassisPartA', 'Test Scaffold', 'Amp'),
      w('Weapons/Sentients/OperatorAmplifiers/SetT/Grip/TestAmpGripPartA', 'Test Brace', 'Amp'), w('Weapons/Sentients/OperatorAmplifiers/SetT/Barrel/TestAmpBarrelPartABlueprint', 'Test Prism Blueprint', 'Amp'),
      w('Weapons/Operator/Pistols/DrifterPistol/DrifterPistolPlayerWeapon', 'Test Sirocco', 'Amp'),
      w('Weapons/Ostron/Melee/ModularMelee01/Tip/TipTest', 'Test Strike', 'Secondary'), w('Weapons/Ostron/Melee/ModularMeleeInfested/Tips/InfestedTipTest', 'Test Plague Strike', 'Secondary'),
      w('Weapons/Ostron/Melee/ModularMelee01/Tip/PvPVariantTipTest', 'Test Strike', 'Secondary', { excludeFromCodex: true }), w('Weapons/Ostron/Melee/ModularMelee01/Handle/HandleTest', 'Test Handle', 'Secondary'),
      w('Weapons/SolarisUnited/Secondary/SUModularSecondarySet1/Barrel/SUTestBarrelPart', 'Test Chamber', 'Secondary'), w('Weapons/SolarisUnited/Secondary/SUModularSecondarySet1/Handles/SUTestHandle', 'Test Grip', 'Secondary'),
      w('Weapons/Infested/Pistols/InfKitGun/Barrels/InfBarrelTest/InfModularBarrelTestPart', 'Test Infested Chamber', 'Secondary'),
      w('Types/Friendly/Pets/MoaPets/MoaPetParts/MoaPetHeadTest', 'Test Moa', 'Secondary'), w('Types/Friendly/Pets/MoaPets/MoaPetParts/MoaPetLegTest', 'Test Moa Legs', 'Secondary'),
      w('Types/Friendly/Pets/ZanukaPets/ZanukaPetParts/ZanukaPetPartHeadT', 'Test Hound', 'Secondary'), w('Types/Friendly/Pets/ZanukaPets/ZanukaPetMeleeWeaponT', 'Test Hound Weapon', 'Companion weapon', { excludeFromCodex: true, slot: 1 }),
      { id: '/Lotus/Powersuits/TestFrame/Kavat/TestKavatPowerSuit', name: 'Test Venari', category: 'Special', entry: { excludeFromCodex: true } },
      w('Weapons/Tenno/Grimoire/TnDoppelgangerGrimoire', 'Grimoire', 'Secondary', { slot: 5 }), w('Weapons/Tenno/Grimoire/TnGrimoire', 'Grimoire', 'Secondary', { slot: 0 })];
    const counted = cat.filter(r => P.masterable(r)).map(r => r.name + '/' + P.masteryKind(r)).join();
    const want = 'Test Prism/Amp,Test Sirocco/Amp,Test Strike/Melee,Test Plague Strike/Melee,Test Chamber/Secondary,Test Infested Chamber/Secondary,Test Moa/Companion,Test Hound/Companion,Test Hound Weapon/Companion weapon,Test Venari/Companion,Grimoire/Secondary';
    // A built Zaw in the arsenal (one generic item, its strike the picture) makes the strike owned; mastery from the strike's XP.
    const acc = { arsenal: [{ type: '/Lotus/Weapons/Ostron/Melee/PlayerMeleeWeapon', picture: cat[5].id, source: 'Melee', rank: 30, xp: 450000, mastered: false }],
      progress: { xp: [{ type: cat[12].id, xp: 900000 }] } };
    const m = P.mastery(cat, acc), by = n => m.kinds.find(k => k.name === n) || { levelling: [], unowned: [] };
    const zawOwned = by('Melee').levelling.some(x => x.name === 'Test Strike'), moaMastered = by('Companion').mastered === 1 && P.masteryRule(cat[12]).per === 1000 && P.masteryRule(cat[5]).per === 500;
    if (counted === want && zawOwned && moaMastered && P.perRankOf(cat[12].id) === 1000) return true;
    throw new Error(JSON.stringify({ counted, zawOwned, moaMastered }));
  });
  // (2026-12-20, Muninn and Lugh speed pass) The answer is kept per catalogue and account object: asked again it is the
  // same answer; a new reading of the account (a new object, more XP) or a new catalogue gives a fresh one.
  T('progress: mastery is kept per catalogue and account, and a changed account or catalogue gives a fresh answer', () => {
    const acc = JSON.parse(JSON.stringify(account)), first = P.mastery(catalogue, acc), again = P.mastery(catalogue, acc);
    const more = JSON.parse(JSON.stringify(account)); more.progress.xp.find(x => x.type === '/Lotus/Test/FrameC').xp = 900000;
    const after = P.mastery(catalogue, more), cat2 = catalogue.slice(0, 3), fewer = P.mastery(cat2, acc);
    const rows = P.masterableRows(catalogue);
    const ok = first === again && first.mastered === 3 && after !== first && after.mastered === 4 && P.mastery(catalogue, acc).mastered === 3 &&
      fewer.total === 3 && P.mastery(catalogue, null) === P.mastery(catalogue, undefined) && P.mastery(catalogue, null).mastered === 0 &&
      rows === P.masterableRows(catalogue) && rows.length === first.total && P.masterableRows(null).length === 0;
    if (ok) return true;
    throw new Error(JSON.stringify({ first: first.mastered, after: after.mastered, fewer: fewer.total, rows: rows.length, total: first.total }));
  });
})(window.PantheonTest);
