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
})(window.PantheonTest);
