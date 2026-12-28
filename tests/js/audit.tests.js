// Tests for the reward audit (app/js/engine/audit.js) over made-up DE tables and ledger records.
'use strict';

(function (T) {
  const A = window.PantheonAudit;
  const de = {
    lastUpdate: '1 January, 2026',
    sections: {
      missionRewards: [
        { title: 'Neptune/Galatea (Capture)', chance: null, rows: [[null, null, 'Vitality', 10.84], [null, null, 'Rush', 11.06]] },
        { title: 'Neptune/Galatea (Extra)', chance: null, rows: [[null, null, 'Shocking Touch', 5]] },
        { title: 'Sedna/Hydron (Defense)', chance: null, rows: [['A', null, 'Lith A1 Relic', 10], ['C', null, '500X Nano Spores', 12.65]] },
        { title: 'Earth/Mantle (Capture)', chance: null, rows: [[null, null, 'Fast Hands', 10]] }
      ],
      transientRewards: [{ title: 'Nightmare Mode Rewards', chance: null, rows: [['A', null, 'Ice Storm', 18.97]] }],
      modByAvatar: [{ title: 'Corpus Crewman', chance: 3, rows: [[null, null, 'Pressure Point', 37.94]] }],
      blueprintByAvatar: [{ title: 'The Stalker', chance: 50, rows: [[null, null, 'Dread Blueprint', 64.8]] }],
      relicRewards: [{ title: 'Lith A1 Relic (Intact)', chance: null, rows: [[null, null, 'Forma Blueprint', 25]] }],
      sortieRewards: [{ title: 'Sortie', chance: null, rows: [[null, null, '6000X Kuva', 12]] }]
    }
  };
  const ix = A.buildDeIndex(de);
  const names = {
    'RawUpgrades|/Mods/Vitality': { name: 'Vitality', category: 'Mod' }, 'RawUpgrades|/Mods/IceStorm': { name: 'Ice Storm', category: 'Mod' },
    'RawUpgrades|/Mods/PressurePoint': { name: 'Pressure Point', category: 'Mod' }, 'Recipes|/Bp/Dread': { name: 'Dread Blueprint', category: 'Blueprint' },
    'Recipes|/Bp/Forma': { name: 'Forma Blueprint', category: 'Blueprint' }, 'MiscItems|/Res/Oxium': { name: 'Oxium', category: 'Resource' },
    'MiscItems|/Res/Kuva': { name: 'Kuva', category: 'Resource' }, 'MiscItems|/Relic/LithA1': { name: 'Lith A1 Intact', category: 'Relic' },
    'Recipes|/Bp/Mystery': { name: 'Mystery Blueprint', category: 'Blueprint' }, 'RawUpgrades|/Mods/FastHands': { name: 'Fast Hands', category: 'Mod' }
  };
  const nameOf = k => names[k] || null;
  const nodes = { SolNode1: { name: 'Galatea', planet: 'Neptune' }, SolNode177: { name: 'Hydron', planet: 'Sedna' }, SolNode63: { name: 'Mantle', planet: 'Earth' }, SolNode20: { name: 'Telesto', planet: 'Saturn' } };
  const nodeOf = m => nodes[m.node] || null;
  const gal = { id: 'g', node: 'SolNode1', missionType: 'MT_CAPTURE', variant: 'nightmare', outcome: 'succeeded', confidence: 'full', steelPath: false };

  T('reward audit: DE tables are indexed by bare item name, amounts and relic refinement split off', () =>
    ix.tables === 9 && ix.titles.missionRewards.length === 4 && ix.byName.get('nanospores')[0].amount === 500 && ix.byName.get('kuva')[0].amount === 6000 &&
    A.splitName('Axi A1 Relic (Radiant)').name === 'Axi A1 Relic' && A.splitName('2,000 Credits Cache').name === '2,000 Credits Cache' && A.tableName('Lith A1 Intact') === 'Lith A1 Relic');
  T('reward audit: a mission gets its node\'s tables (Extra included) and its mode\'s table', () => {
    const t = A.tablesFor(ix, gal, nodes.SolNode1);
    return t.has('missionRewards|Neptune/Galatea (Capture)') && t.has('missionRewards|Neptune/Galatea (Extra)') && t.has('transientRewards|Nightmare Mode Rewards') && t.size === 3;
  });
  T('reward audit: gains are classed: node table, mode table, enemy drop, pickup, currency, found only elsewhere, on no table', () => {
    const a = A.auditWindow(ix, { missions: [gal], nameOf, nodeOf, changes: {
      'RawUpgrades|/Mods/Vitality': [1, 2], 'RawUpgrades|/Mods/IceStorm': [null, 1], 'RawUpgrades|/Mods/PressurePoint': [3, 4], 'Recipes|/Bp/Dread': [35, 36],
      'MiscItems|/Res/Oxium': [100, 188], 'cur:RegularCredits': [10, 12510], 'Recipes|/Bp/Forma': [0, 1], 'Recipes|/Bp/Mystery': [0, 1],
      'MiscItems|/Unknown/Thing': [0, 2], 'Consumables|/Cipher': [5, 4], 'RawUpgrades|/Mods/FastHands': [0, 1] } });
    const v = k => (a.items.find(i => i.key === k) || {}).verdict;
    return v('RawUpgrades|/Mods/Vitality') === 'mission' && v('RawUpgrades|/Mods/IceStorm') === 'mission' && v('RawUpgrades|/Mods/PressurePoint') === 'enemy' &&
      v('Recipes|/Bp/Dread') === 'enemy' && a.items.find(i => i.key === 'Recipes|/Bp/Dread').where === 'The Stalker' && v('MiscItems|/Res/Oxium') === 'pickup' &&
      v('cur:RegularCredits') === 'currency' && v('Recipes|/Bp/Forma') === 'activity' && /Relic: Lith A1 Relic/.test(a.items.find(i => i.key === 'Recipes|/Bp/Forma').where) &&
      v('RawUpgrades|/Mods/FastHands') === 'elsewhere' && /Mission: Earth\/Mantle/.test(a.items.find(i => i.key === 'RawUpgrades|/Mods/FastHands').where) && a.counts.activity === 1 &&
      v('Recipes|/Bp/Mystery') === 'unknown' && v('MiscItems|/Unknown/Thing') === 'unnamed' && !a.items.some(i => i.key === 'Consumables|/Cipher') &&
      a.explained === 5 && a.considered === 7 && Math.abs(a.share - 5 / 7) < 1e-9 && !a.low && !a.noTable && a.items[0].verdict === 'elsewhere';
  });
  T('reward audit: an alert\'s fixed reward is explained; a relic from the node\'s table is matched by DE\'s relic name', () => {
    const alert = { id: 'a', node: 'SolNode177', missionType: 'MT_ARTIFACT', variant: 'alert', outcome: 'succeeded', confidence: 'full',
      fixedReward: { credits: 10000, items: [{ itemType: '/Res/Kuva', count: 200000 }] } };
    const a = A.auditWindow(ix, { missions: [alert], nameOf, nodeOf, changes: { 'MiscItems|/Res/Kuva': [0, 200000], 'MiscItems|/Relic/LithA1': [2, 3] } });
    return a.counts.fixed === 1 && a.items.find(i => i.key === 'MiscItems|/Relic/LithA1').verdict === 'mission' && a.items.find(i => i.key === 'MiscItems|/Relic/LithA1').rotation === 'A' && a.share === 1;
  });
  T('reward audit: mostly unexplained gains mark a window low; a node DE has no table for is flagged; Steel Essence in a normal run is a mismatch', () => {
    const tel = { id: 't', node: 'SolNode20', missionType: 'MT_EXTERMINATION', outcome: 'succeeded', confidence: 'full', steelPath: false };
    const extra = Object.assign({}, names, { 'MiscItems|/Res/SteelEssence': { name: 'Steel Essence', category: 'Resource' } });
    const a = A.auditWindow(ix, { missions: [tel], nameOf: k => extra[k] || null, nodeOf, changes: { 'RawUpgrades|/Mods/FastHands': [0, 1], 'Recipes|/Bp/Mystery': [0, 1], 'MiscItems|/Res/SteelEssence': [0, 5] } });
    return a.low && a.noTable && a.steelPathMismatch && a.considered === 3 && a.explained === 1 &&
      !A.auditWindow(ix, { missions: [Object.assign({}, tel, { steelPath: true })], nameOf: k => extra[k] || null, nodeOf, changes: { 'MiscItems|/Res/SteelEssence': [0, 5] } }).steelPathMismatch;
  });
  T('reward audit: what was bought between two inventory copies is told by the log\'s purchases, by name and by relic pack', () => {
    const buy = (item, at, count, outcome) => ({ item, at, count: count || 1, outcome: outcome || 'done' });
    const m = Object.assign({}, gal, { snapshots: { before: 100, after: 200 }, changes: { 'RawUpgrades|/Mods/Vitality': [1, 4], 'Recipes|/Bp/Mystery': [0, 1], 'MiscItems|/Relic/LithA1': [2, 5], 'MiscItems|/Relic/LithB2': [0, 1] } });
    const nm = k => k === 'MiscItems|/Relic/LithB2' ? { name: 'Lith B2 Intact', category: 'Relic' } : nameOf(k);
    const run = list => A.moveOutElsewhere(ix, [m], nm, nodeOf, {}, list)[0], left = (o, n) => (o.notFromMission || []).find(i => i.name === n);
    const all = run([buy('/Mods/Vitality', 150), buy('/Bp/Mystery', 200), buy('/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack', 160, 2)]);
    const none = run([buy('/Bp/Mystery', 100), buy('/Bp/Mystery', 201), buy('/Bp/Mystery', 150, 1, 'open'), buy('/Lotus/Types/BoosterPacks/RandomSyndicateProjectionPack', 160, 1)]);
    return JSON.stringify(all.changes) === JSON.stringify({ 'RawUpgrades|/Mods/Vitality': [1, 3] }) && !all.unclear && left(all, 'Vitality').change === 1 && left(all, 'Mystery Blueprint').where === 'bought' &&
      left(all, 'Lith A1 Intact').where === 'bought in a relic pack' && left(all, 'Lith B2 Intact').bought &&   // 4 relics, 6 cards
      none.unclear.some(i => i.name === 'Mystery Blueprint') && !left(none, 'Lith A1 Intact').bought &&   // before, after, not finished; 4 relics from 3 cards
      A.auditLedger(ix, [m], nm, nodeOf, [buy('/Bp/Mystery', 150)]).unexplained.every(u => u.name !== 'Mystery Blueprint') && A.boughtIn(null, []) === null;
  });
  T('reward audit: a shared snapshot window is audited once against all its missions\' tables', () => {
    const w = { before: 1, after: 2 };
    const m1 = { id: 'm1', node: 'SolNode63', missionType: 'MT_CAPTURE', outcome: 'succeeded', confidence: 'shared-window', snapshots: w, changes: { 'RawUpgrades|/Mods/Vitality': [1, 2] } };
    const m2 = Object.assign({}, m1, { id: 'm2', node: 'SolNode1' });
    const ws = A.windowsOf([m1, m2, gal]);
    const l = A.auditLedger(ix, [m1, m2, Object.assign({}, gal, { changes: { 'Recipes|/Bp/Mystery': [0, 1] } })], nameOf, nodeOf);
    return ws.length === 2 && ws[0].missions.length === 2 && l.windows === 2 && l.explained === 1 && l.considered === 2 &&
      l.byType.find(r => r.type === 'shared window').share === 1 && l.byType.find(r => r.type === 'MT_CAPTURE').share === 0 && l.unexplained[0].name === 'Mystery Blueprint';
  });
  T('reward audit: gains DE places elsewhere are moved out of the mission\'s rewards; on no table and node drops stay (R146)', () => {
    const m = Object.assign({}, gal, { changes: { 'RawUpgrades|/Mods/Vitality': [1, 2], 'RawUpgrades|/Mods/FastHands': [0, 1], 'Recipes|/Bp/Mystery': [0, 1], 'Recipes|/Bp/Forma': [0, 1], 'cur:RegularCredits': [10, 20] } });
    const out = A.moveOutElsewhere(ix, [m], nameOf, nodeOf)[0];
    return out !== m && !out.changes['RawUpgrades|/Mods/FastHands'] && !out.changes['Recipes|/Bp/Mystery'] && out.unclear.length === 1 && out.unclear[0].name === 'Mystery Blueprint' &&
      out.changes['RawUpgrades|/Mods/Vitality'] && out.changes['cur:RegularCredits'] && out.windowKey === gal.id && !out.calledMission &&
      out.changes['Recipes|/Bp/Forma'] &&   // on a relic table: may be a fissure reward, so it stays
      out.notFromMission.length === 1 && out.notFromMission[0].name === 'Fast Hands' && out.notFromMission[0].change === 1 && /Earth\/Mantle/.test(out.notFromMission[0].where) &&
      out.changesAsRead === m.changes && m.changes['RawUpgrades|/Mods/FastHands'] && !out.noTable;
  });
  T('reward audit: a shared window moves its gains out once for all its missions; clean missions come back unchanged (R146)', () => {
    const w = { before: 1, after: 2 }, ch = { 'MiscItems|/Relic/LithA1': [0, 1], 'RawUpgrades|/Mods/Vitality': [1, 2] };   // the relic drops on Hydron only
    const m1 = { id: 'm1', node: 'SolNode63', missionType: 'MT_CAPTURE', outcome: 'succeeded', confidence: 'shared-window', snapshots: w, changes: ch };
    const m2 = Object.assign({}, m1, { id: 'm2', node: 'SolNode1' });
    const clean = Object.assign({}, gal, { id: 'c', changes: { 'RawUpgrades|/Mods/Vitality': [2, 3] } });
    const out = A.moveOutElsewhere(ix, [m1, m2, clean], nameOf, nodeOf);
    return out[0].notFromMission === out[1].notFromMission && out[0].changes === out[1].changes && !out[0].changes['MiscItems|/Relic/LithA1'] &&
      out[2] === clean && A.moveOutElsewhere(ix, [], nameOf, nodeOf).length === 0;
  });
  // R146 4a: the mission's kind as evidence. Records shaped like the owner's real invasion runs (Telesto, 2026-11-24).
  const inv = { id: 'i1', node: 'SolNode20', missionType: 'MT_RESCUE', variant: 'invasion (grineer)', mode: 'INVASION (Grineer)', outcome: 'succeeded', confidence: 'full',
    invasion: { id: '6b04493a24ee83c898441bbb', side: 'defender', reward: { items: [{ itemType: '/Res/Detonite', count: 3 }], readAt: 1 } } };
  const names2 = Object.assign({}, names, { 'MiscItems|/Res/Detonite': { name: 'Detonite Injector', category: 'Resource' } });
  const nameOf2 = k => names2[k] || null;
  T('reward audit: a mission\'s kind is read from its record first, then from words (R146 4a)', () =>
    A.missionKind(inv).kind === 'invasion' && A.missionKind(inv).from === 'log' &&
    A.missionKind({ variant: 'invasion (corpus)', mode: 'INVASION (Corpus)' }).from === 'words' &&
    A.missionKind({ quest: 'The Second Dream' }).label === 'quest (The Second Dream)' && A.missionKind({ kind: 'quest' }).kind === 'quest' &&
    A.missionKind({ kind: 'railjack' }).kind === 'railjack' && A.missionKind({ node: 'CrewBattleNode519' }).kind === 'railjack' &&
    A.missionKind({ name: 'Mars Junction' }).kind === 'junction' && A.missionKind({ variant: 'kuvalichmission' }).kind === 'lich' &&
    A.missionKind({ name: 'Event: Thermia Fractures' }).kind === 'event' &&
    A.missionKind(gal) === null && A.missionKind({ name: 'Telesto', mode: 'THE STEEL PATH', variant: 'normal' }) === null && A.missionKind(null) === null);
  T('reward audit: in an invasion run a gain on no table is kept as the invasion\'s; its battle pay is not a fixed reward of the run (R146 4a)', () => {
    const a = A.auditWindow(ix, { missions: [inv], nameOf: nameOf2, nodeOf, changes: { 'Recipes|/Bp/Mystery': [0, 1], 'RawUpgrades|/Mods/FastHands': [0, 1] } });
    const v = k => a.items.find(i => i.key === k) || {};
    const failed = A.auditWindow(ix, { missions: [Object.assign({}, inv, { outcome: 'failed' })], nameOf: nameOf2, nodeOf, changes: { 'Recipes|/Bp/Mystery': [0, 1] } });
    return v('Recipes|/Bp/Mystery').verdict === 'kind' && v('Recipes|/Bp/Mystery').where === "may be the invasion's reward" &&
      v('RawUpgrades|/Mods/FastHands').verdict === 'elsewhere' &&   // on another node's table: still not the invasion's
      a.counts.kind === 1 && a.considered === 1 && a.kinds.join() === 'invasion' && A.fixedItemsOf(inv).length === 0 &&
      failed.items[0].verdict === 'kind';   // a failed run's kind still holds
  });
  // How invasions pay (wiki): 3 wins for one side earn its reward, which comes by inbox when the invasion ends.
  const run = (id, side, t, outcome, extra) => Object.assign({ id, node: 'SolNode20', missionType: 'MT_RESCUE', mode: 'INVASION (Grineer)', outcome: outcome || 'succeeded',
    startedAt: t, outcomeAt: t + 5, endedAt: t + 6, confidence: 'shared-window', snapshots: { before: t - 1, after: t + 7 }, changes: {},
    invasion: { id: 'inv1', side, reward: { items: [{ itemType: '/Res/Detonite', count: 3 }], readAt: 1 } } }, extra || {});
  T('invasion ledger: three wins for one side earn its reward; a loss does not count; switching sides starts again (R146 4a)', () => {
    const L = A.invasionLedger([run('r1', 'defender', 100), run('r2', 'defender', 200, 'failed'), run('r3', 'defender', 300), run('r4', 'defender', 400)]);
    const S = A.invasionLedger([run('s1', 'defender', 100), run('s2', 'attacker', 200), run('s3', 'attacker', 300)]);
    const i = L.invasions[0], s = S.invasions[0];
    return i.earned && i.runs === 3 && i.side === 'defender' && i.dueFrom === 405 && L.runOf.get('r4').run === 3 && !L.runOf.has('r2') && !i.paidIn &&
      !s.earned && s.side === 'attacker' && s.runs === 2 && S.runOf.get('s3').run === 2 && A.invasionLedger([]).invasions.length === 0;
  });
  T('invasion ledger: the reward arriving in a later window is moved out of that mission as the invasion\'s, once and only its count (R146 4a)', () => {
    const later = { id: 'later', node: 'SolNode63', missionType: 'MT_CAPTURE', outcome: 'succeeded', startedAt: 1000, confidence: 'shared-window', snapshots: { before: 900, after: 1100 },
      changes: { 'MiscItems|/Res/Detonite': [10, 15], 'RawUpgrades|/Mods/FastHands': [0, 1] } };
    const after = Object.assign({}, later, { id: 'after2', startedAt: 2000, snapshots: { before: 1900, after: 2100 }, changes: { 'MiscItems|/Res/Detonite': [15, 18] } });
    const ms = [run('r1', 'defender', 100), run('r2', 'defender', 200), run('r3', 'defender', 300), later, after];
    const L = A.invasionLedger(ms), out = A.moveOutElsewhere(ix, ms, nameOf2, nodeOf);
    const o = out[3], a = A.auditWindow(ix, { missions: [later], changes: later.changes, nameOf: nameOf2, nodeOf, owed: L.byWindow.get('900|1100') });
    return L.invasions[0].paidIn === '900|1100' && L.invasions[0].paidAt === 1100 && !L.byWindow.has('1900|2100') &&
      o.notFromMission.length === 1 && o.notFromMission[0].invasion && o.notFromMission[0].change === 3 && /invasion reward \(inbox\): Telesto/.test(o.notFromMission[0].where) &&
      o.changes['MiscItems|/Res/Detonite'][1] === 12 && o.changes['RawUpgrades|/Mods/FastHands'] &&   // 2 more were a drop: they stay
      out[4] === after && a.counts.owed === 1 && a.considered === 1;
  });
  T('reward audit: a gain kept as a quest\'s or invasion\'s stays in the rewards, not under unclear; a player\'s call still wins (R146 4a)', () => {
    const q = { id: 'q1', node: 'SolNode63', missionType: 'MT_CAPTURE', quest: 'Vor\'s Prize', outcome: 'succeeded', confidence: 'full', changes: { 'Recipes|/Bp/Mystery': [0, 1], 'RawUpgrades|/Mods/FastHands': [1, 2] } };
    const out = A.moveOutElsewhere(ix, [q], nameOf, nodeOf)[0];
    const called = A.moveOutElsewhere(ix, [q], nameOf, nodeOf, { 'q1|Recipes|/Bp/Mystery': 'elsewhere' })[0];
    const plain = A.moveOutElsewhere(ix, [Object.assign({}, q, { quest: null })], nameOf, nodeOf)[0];
    return out === q && called.notFromMission.length === 1 && called.notFromMission[0].called && !called.changes['Recipes|/Bp/Mystery'] &&
      plain.unclear.length === 1;
  });
  // R146 option 3: gains on no table wait for the player's call; a call wins over the tables both ways.
  T('reward audit: a gain on no drop table is unclear: out of the rewards, not called "not from this mission" (R146 option 3)', () => {
    const m = Object.assign({}, gal, { id: 'u1', changes: { 'Recipes|/Bp/Mystery': [0, 1], 'RawUpgrades|/Mods/Vitality': [1, 2] } });
    const out = A.moveOutElsewhere(ix, [m], nameOf, nodeOf)[0];
    return out.unclear.length === 1 && !out.notFromMission && !out.changes['Recipes|/Bp/Mystery'] && out.changes['RawUpgrades|/Mods/Vitality'] && out.changesAsRead === m.changes;
  });
  T('reward audit: your calls: "from the mission" keeps a gain, "not from it" moves it out, for that mission only (R146 option 3)', () => {
    const m = Object.assign({}, gal, { id: 'u2', changes: { 'Recipes|/Bp/Mystery': [0, 1], 'RawUpgrades|/Mods/FastHands': [0, 1], 'RawUpgrades|/Mods/Vitality': [1, 2] } });
    const other = Object.assign({}, gal, { id: 'u3', changes: { 'Recipes|/Bp/Mystery': [0, 1] } });
    const calls = { 'u2|Recipes|/Bp/Mystery': 'mission', 'u2|RawUpgrades|/Mods/FastHands': 'mission', 'u2|RawUpgrades|/Mods/Vitality': 'elsewhere' };
    const [a, b] = A.moveOutElsewhere(ix, [m, other], nameOf, nodeOf, calls);
    return a.changes['Recipes|/Bp/Mystery'] && a.changes['RawUpgrades|/Mods/FastHands'] && !a.changes['RawUpgrades|/Mods/Vitality'] && !a.unclear &&
      a.notFromMission.length === 1 && a.notFromMission[0].name === 'Vitality' && a.notFromMission[0].called && a.calledMission.length === 2 &&
      b.unclear.length === 1 && !b.changes['Recipes|/Bp/Mystery'];
  });
  T('reward audit: a call on a shared window holds for all its missions (R146 option 3)', () => {
    const w = { before: 1795000000000, after: 1795000900000 }, ch = { 'Recipes|/Bp/Mystery': [0, 1] };
    const m1 = { id: 's1', node: 'SolNode63', missionType: 'MT_CAPTURE', outcome: 'succeeded', confidence: 'shared-window', snapshots: w, changes: ch };
    const m2 = Object.assign({}, m1, { id: 's2' });
    const out = A.moveOutElsewhere(ix, [m1, m2], nameOf, nodeOf, { '1795000000000|1795000900000|Recipes|/Bp/Mystery': 'elsewhere' });
    return out[0].windowKey === '1795000000000|1795000900000' && out[0].notFromMission[0].called && out[1].notFromMission === out[0].notFromMission && !out[0].unclear;
  });
  // R146 fix: fissure, sortie and bounty rewards come from tables of their own, not the node's.
  const deB = JSON.parse(JSON.stringify(de));
  deB.sections.cetusRewards = [{ title: 'Level 5 - 15 Cetus Bounty', chance: null, rows: [['A', 'Stage 3', 'Hunter Adrenaline', 20]] }];
  deB.sections.transientRewards.push({ title: 'Arbitrations', chance: null, rows: [['C', null, 'Vitus Essence', 40]] });
  const ixB = A.buildDeIndex(deB);
  const namesB = Object.assign({}, names, { 'RawUpgrades|/Mods/HunterAdrenaline': { name: 'Hunter Adrenaline', category: 'Mod' }, 'MiscItems|/Res/Vitus': { name: 'Vitus Essence', category: 'Item' } });
  const nameB = k => namesB[k] || null;
  const verdictIn = (m, key) => A.auditWindow(ixB, { missions: [m], nameOf: nameB, nodeOf, changes: { [key]: [0, 1] } }).items[0].verdict;
  T('reward audit: a relic, sortie, bounty or activity reward is never moved out; it is kept as "may be" when the mission isn\'t recognised (R146 fix)', () => {
    const plain = Object.assign({}, gal, { id: 'p', changes: { 'Recipes|/Bp/Forma': [0, 1], 'MiscItems|/Res/Kuva': [0, 6000], 'RawUpgrades|/Mods/HunterAdrenaline': [0, 1], 'MiscItems|/Res/Vitus': [0, 3] } });
    const out = A.moveOutElsewhere(ixB, [plain], nameB, nodeOf)[0];
    const a = A.auditWindow(ixB, { missions: [plain], nameOf: nameB, nodeOf, changes: plain.changes });
    return out === plain && a.counts.activity === 3 && a.considered === 1 && a.explained === 1 &&   // Forma (relic), Hunter Adrenaline (bounty), Vitus (Arbitrations) kept apart; Kuva is a resource pickup
      verdictIn(plain, 'Recipes|/Bp/Forma') === 'activity' && verdictIn(plain, 'RawUpgrades|/Mods/HunterAdrenaline') === 'activity';
  });
  T('reward audit: a mission named a fissure, sortie, bounty or Arbitration explains rewards from those tables (R146 fix)', () => {
    const as = o => Object.assign({}, gal, o);
    return verdictIn(as({ mode: 'VOID FISSURE' }), 'Recipes|/Bp/Forma') === 'mission' && verdictIn(as({ rewardDeck: '/Lotus/Types/Game/MissionDecks/VoidT1Rewards' }), 'Recipes|/Bp/Forma') === 'mission' &&
      verdictIn(as({ name: 'Cetus Bounty' }), 'RawUpgrades|/Mods/HunterAdrenaline') === 'mission' && verdictIn(as({ mode: 'ARBITRATION' }), 'MiscItems|/Res/Vitus') === 'mission' &&
      verdictIn(as({ mode: 'SORTIE' }), 'Recipes|/Bp/Forma') === 'activity' && verdictIn(as({ mode: 'THE STEEL PATH' }), 'RawUpgrades|/Mods/HunterAdrenaline') === 'activity' &&
      A.tablesFor(ixB, as({ mode: 'SORTIE' }), nodes.SolNode1).has('sortieRewards|*');
  });
  T('reward audit: Nightwave acts done are counted with currencies and standing, not as items (R147)', () => {
    const a = A.auditWindow(ix, { missions: [gal], nameOf, nodeOf, changes: { 'nwact|SeasonWeeklyKillEximus#0019': [null, 1], 'standing|RadioLegionIntermission16Syndicate': [0, 4500] } });
    return a.counts.currency === 2 && a.considered === 0;
  });
  // Huginn N-D: two copies of DE's tables compared.
  const de2 = JSON.parse(JSON.stringify(de));
  de2.lastUpdate = '5 February, 2026';
  de2.sections.missionRewards[0].rows = [[null, null, 'Vitality', 12.5], [null, null, 'Hornet Strike', 2]];        // Galatea: Vitality up, Rush gone, Hornet Strike new
  de2.sections.missionRewards[2].rows[1] = ['C', null, '600X Nano Spores', 12.65];                                  // Hydron: amount 500 -> 600
  de2.sections.modByAvatar[0].chance = 4;                                                                             // Crewman table 3% -> 4%
  de2.sections.missionRewards.push({ title: 'Mars/Ares (Sabotage)', chance: null, rows: [[null, null, 'Rush', 5]] });
  de2.sections.missionRewards.splice(3, 1);                                                                           // Earth/Mantle (Capture) gone
  const dd = A.diffDropTables(de, de2);
  const find = (kind, name) => dd.changes.find(c => c.kind === kind && c.name === name);
  T('drop tables: two copies compared row by row: new, removed, chance, amount and table chance; tables added and gone (N-D)', () =>
    dd.before === '1 January, 2026' && dd.after === '5 February, 2026' && find('changed', 'Vitality').from === 10.84 && find('changed', 'Vitality').to === 12.5 &&
    find('added', 'Hornet Strike').to === 2 && find('removed', 'Rush').title === 'Neptune/Galatea (Capture)' && find('removed', 'Fast Hands') &&
    find('changed', 'Nano Spores').amountFrom === 500 && find('changed', 'Nano Spores').amount === 600 && find('changed', 'Pressure Point').tableFrom === 3 && find('changed', 'Pressure Point').tableTo === 4 &&
    find('added', 'Rush').title === 'Mars/Ares (Sabotage)' && dd.tablesAdded.join() === 'missionRewards|Mars/Ares (Sabotage)' && dd.tablesRemoved.join() === 'missionRewards|Earth/Mantle (Capture)' &&
    dd.changes.length === 7 && A.diffDropTables(de, de).changes.length === 0);
  T('drop tables: the changes for you: goal items first, then farmed items, then a played node\'s own tables (N-D)', () => {
    const mine = A.dropChangesFor(dd, {
      items: [{ name: 'Nano Spores', why: { kind: 'farmed', text: 'gained on 2 recorded missions' } }, { name: 'Pressure Point', why: { kind: 'goal', text: 'a goal needs it' } }],
      nodes: [{ name: 'Galatea', planet: 'Neptune', why: { kind: 'node', text: 'from Galatea (Neptune), played 3 times' } }] });
    const names = mine.map(r => r.name);
    return names[0] === 'Pressure Point' && names[1] === 'Nano Spores' && names.includes('Vitality') && names.includes('Hornet Strike') && names.includes('Rush') &&
      mine.find(r => r.name === 'Rush').changes.length === 1 && mine.find(r => r.name === 'Rush').changes[0].kind === 'removed' &&   // Ares' new Rush is not Galatea's
      !names.includes('Fast Hands') && A.dropChangesFor(dd, {}).length === 0 && A.dropChangesFor(null, { items: [] }).length === 0;
  });
  T('drop tables: a change reads as words, with the table, rotation, amount and chances (N-D)', () =>
    A.dropChangeText(find('changed', 'Vitality')) === 'Mission: Neptune/Galatea (Capture): 10.84% → 12.5%' &&
    A.dropChangeText(find('changed', 'Nano Spores')) === 'Mission: Sedna/Hydron (Defense), rotation C: amount 500 → 600' &&
    A.dropChangeText(find('added', 'Hornet Strike')) === 'Mission: Neptune/Galatea (Capture): new, 2%' &&
    A.dropChangeText(find('removed', 'Fast Hands')) === 'Mission: Earth/Mantle (Capture): removed (was 10%)' &&
    A.dropChangeText(find('changed', 'Pressure Point')) === 'Enemy (mod): Corpus Crewman: table chance 3% → 4%');
  T('reward audit: DE vs the community copy lists the mission tables the copy lacks', () => {
    const c = A.compareWithCommunity(ix, { missionRewards: { Neptune: { Galatea: { gameMode: 'Capture' } }, Sedna: { Hydron: { gameMode: 'Defense' } }, Earth: { Mantle: { gameMode: 'Capture' } } } });
    return c.deTables === 4 && c.communityTables === 3 && c.missing.length === 1 && c.missing[0] === 'Neptune/Galatea (Extra)';
  });
  // (2026-12-27) DE writes "Flexa (Skirmish) Extra", the copy "Flexa (Extra)": over fifty such tables counted as lacking.
  T('reward audit: the community copy\'s Extra, Caches and Variant tables are paired with DE\'s; Fornax\' bounties count as bounties', () => {
    const t = title => ({ title, chance: null, rows: [[null, null, 'Vitality', 5]] });
    const ix2 = A.buildDeIndex({ sections: { missionRewards: ['Venus/Made Cloud (Skirmish) Extra', 'Event: Mercury/Made Keep (Caches)', 'Saturn/(Variant) Made Match (Conclave)', 'Duviri/Endless: Tier 1 (Hard)', 'Mars/Made Node (Excavation)'].map(t) } });
    const c = A.compareWithCommunity(ix2, { missionRewards: { Venus: { 'Made Cloud (Extra)': { gameMode: 'Skirmish' } }, Mercury: { 'Made Keep (Caches)': { gameMode: 'Caches' } }, Saturn: { 'Variant Made Match': { gameMode: 'Conclave' } },
      Duviri: { 'Endless: Tier 1 (Hard)': { gameMode: 'Hard' } }, Mars: { 'Made Node': { gameMode: 'Survival' } } } });
    return c.missing.join() === 'Mars/Made Node (Excavation)' && A.SECTION_LABEL.tauRewards === 'Fornax bounty';
  });
})(window.PantheonTest);
