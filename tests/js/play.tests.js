// Tests for Lachesis's play analytics (app/js/engine/play.js) over made-up ledger records.
'use strict';

(function (T) {
  const P = window.PantheonPlay;
  const rec = (o) => Object.assign({ outcome: 'succeeded', squadMax: 1, steelPath: false, used: [], usage: {} }, o);
  // Shaped like the owner's real normal run (plan 18 §2.2): pool 2052, melee kills 2214, ability 1782.
  const real = rec({ id: 'a', startedAt: 3000, durationMs: 300000, missionType: 'MT_EXTERMINATION', creditsReward: 1000,
    used: [{ slot: 'SUIT_SLOT', itemId: 'frame', xp: 6048 }, { slot: 'LONG_GUN_SLOT', itemId: 'bow', xp: 2052 }, { slot: 'PISTOL_SLOT', itemId: 'pistol', xp: 2052 },
      { slot: 'MELEE_SLOT', itemId: 'sword', xp: 4266 }, { slot: 'SPECIAL_A_SLOT', itemId: 'exalted', xp: 6048 }],
    usage: { weapons: 3, pool: 2052, weaponKills: { bow: 0, pistol: 0, sword: 2214 }, abilityOnly: 1782 } });
  const sp = rec({ id: 'b', startedAt: 5000, durationMs: 600000, missionType: 'MT_EXTERMINATION', steelPath: true, squadMax: 3, creditsReward: 2000,
    used: [{ slot: 'SUIT_SLOT', itemId: 'frame', xp: 9000 }, { slot: 'LONG_GUN_SLOT', itemId: 'bow', xp: 5000 }, { slot: 'PISTOL_SLOT', itemId: 'pistol', xp: 3659 },
      { slot: 'MELEE_SLOT', itemId: 'sword', xp: 3659 }],
    usage: { weapons: 3, pool: 3659, weaponKills: { bow: 1341, pistol: 0, sword: 0 }, abilityOnly: 153 } });
  const def = rec({ id: 'c', startedAt: 1000, durationMs: 900000, missionType: 'MT_DEFENSE', outcome: 'failed',
    used: [{ slot: 'SUIT_SLOT', itemId: 'frame2', xp: 4000 }, { slot: 'LONG_GUN_SLOT', itemId: 'bow', xp: 1500 }],
    usage: { weapons: 1, pool: 1500, weaponKills: { bow: 0 }, abilityOnly: 2000 } });
  const all = [def, real, sp];

  T('play: the newest mission is the last one played', () => P.newest(all).id === 'b' && P.newest([]) === null);
  T('play: filters by Steel Path, solo/squad, type, time and outcome', () =>
    P.filter(all, { steelPath: true }).length === 1 && P.filter(all, { steelPath: false }).length === 2 &&
    P.filter(all, { squad: 'solo' }).length === 2 && P.filter(all, { squad: 'squad' })[0].id === 'b' &&
    P.filter(all, { type: 'MT_DEFENSE' })[0].id === 'c' && P.filter(all, { sinceMs: 2000 }).length === 2 &&
    P.filter(all, { outcome: 'failed' }).length === 1 && P.filter(all).length === 3);
  T('play: by type counts, Steel Path split, solo split, success and average time; most played first', () => {
    const t = P.byType(all);
    return t[0].type === 'MT_EXTERMINATION' && t[0].count === 2 && t[0].steelPath === 1 && t[0].normal === 1 && t[0].solo === 1 && t[0].squad === 1 &&
      t[0].succeeded === 2 && t[0].avgMs === 450000 && t[1].type === 'MT_DEFENSE' && t[1].succeeded === 0 && P.preferredType(all) === 'MT_EXTERMINATION' &&
      P.preferredType(P.filter(all, { steelPath: true })) === 'MT_EXTERMINATION' && P.preferredType([]) === null;
  });
  T('play: solo versus squad counts and average time', () => {
    const s = P.soloSquad(all);
    return s.solo.count === 2 && s.squad.count === 1 && s.solo.avgMs === 600000 && s.squad.avgMs === 600000 && s.solo.succeeded === 1;
  });
  T('play: usage ranks own-kill XP, not shared XP; the Warframe counts ability XP; exalted weapons are left out', () => {
    const u = P.usage(all), by = id => u.find(r => r.itemId === id);
    return by('sword').ownXp === 2214 && by('bow').ownXp === 1341 && by('bow').missions === 3 && by('pistol').ownXp === 0 &&
      by('frame').ownXp === 1935 && by('frame2').ownXp === 2000 && !by('exalted') && u[0].itemId === 'sword' && by('bow').totalXp === 8552;
  });
  T('play: a loadout is the Warframe and weapons in slot order; loadouts are grouped per mission type', () => {
    const lo = P.loadoutOf(real), g = P.loadoutsByType(all);
    return lo.key === 'frame|bow|pistol|sword' && lo.parts.length === 4 && g[0].type === 'MT_EXTERMINATION' && g[0].loadouts.length === 1 &&
      g[0].loadouts[0].count === 2 && g[0].loadouts[0].steelPath === 1 && g[1].loadouts[0].key === 'frame2|bow' && P.loadoutOf(rec({})) === null;
  });
  T('play: totals: time, credits, successes, Steel Path', () => {
    const t = P.totals(all);
    return t.count === 3 && t.timeMs === 1800000 && t.credits === 3000 && t.succeeded === 2 && t.steelPath === 1 && t.alerts === 0;
  });
  T('play: rewards add up only missions with their own snapshots; a shared window counts once, apart', () => {
    const kuva = 'MiscItems|/Lotus/Types/Items/MiscItems/Kuva', cr = 'cur:RegularCredits';
    const a = rec({ id: 'f1', confidence: 'full', changes: { [kuva]: [100, 500], [cr]: [1000, 4600] } });
    const b = rec({ id: 'f2', confidence: 'full', changes: { [kuva]: [500, 600], 'MiscItems|/New': [null, 3] } });
    const w = { before: 1, after: 2 };
    const s1 = rec({ id: 's1', confidence: 'shared-window', snapshots: w, windowMissions: 2, changes: { [kuva]: [0, 200000] } });
    const s2 = rec({ id: 's2', confidence: 'shared-window', snapshots: w, windowMissions: 2, changes: { [kuva]: [0, 200000] } });
    const n = rec({ id: 'n1', confidence: 'no-snapshot', changes: {} });
    const r = P.rewards([a, b, s1, s2, n, real]);
    return r.fullCount === 2 && r.full[kuva] === 500 && r.full[cr] === 3600 && r.full['MiscItems|/New'] === 3 &&
      r.windows.length === 1 && r.windows[0].missions === 2 && r.windows[0].changes[kuva][1] === 200000 && r.noSnapshot === 2;
  });
  T('play: a preset names a mission only when its Warframe matches what was used; presets are counted', () => {
    const nova = rec({ id: 'p1', missionType: 'MT_CAPTURE', durationMs: 60000, used: real.used, loadout: { preset: { id: 'x', name: '14. NOVA' }, matchesUsed: true } });
    const other = rec({ id: 'p2', missionType: 'MT_CAPTURE', loadout: { preset: { id: 'y', name: '03. EXCALIBUR' }, matchesUsed: false } });
    const unknown = rec({ id: 'p3', missionType: 'MT_DEFENSE', loadout: { preset: { id: 'x', name: '14. NOVA' }, matchesUsed: null } });
    const bp = P.byPreset([nova, other, unknown]);
    return P.presetOf(nova) === '14. NOVA' && P.presetOf(other) === null && P.presetOf(unknown) === '14. NOVA' && P.presetOf(real) === null &&
      bp.length === 1 && bp[0].count === 2 && bp[0].types.MT_CAPTURE === 1 && bp[0].types.MT_DEFENSE === 1 &&
      P.loadoutsByType([nova])[0].loadouts[0].preset === '14. NOVA';
  });
  // R145: missions with no recorded preset are named from the saved presets by the gear they used.
  const presets = [
    { id: 'p-nova', name: '14. NOVA', items: { frame: 'frame', primary: 'bow', secondary: 'pistol', melee: 'sword' } },
    { id: 'p-nova2', name: '15. NOVA SP', items: { frame: 'frame', primary: 'bow', secondary: 'other', melee: 'other' } },
    { id: 'p-exc', name: '03. EXCALIBUR', items: { frame: 'frame2', primary: 'bow', melee: 'blade' } }
  ];
  T('play: with no preset recorded, the saved preset with the same Warframe and weapons names the mission (R145)', () => {
    const m = P.presetMatch(real, presets);
    return m.name === '14. NOVA' && m.how === 'gear' && m.also.length === 0 && P.presetOf(real, presets) === '14. NOVA' && P.presetOf(real) === null;
  });
  T('play: a recorded preset wins; a recorded one for another Warframe falls back to the gear (R145)', () => {
    const rec1 = rec({ id: 'r1', used: real.used, loadout: { preset: { id: 'p-nova2', name: '15. NOVA SP' }, matchesUsed: true } });
    const wrong = rec({ id: 'r2', used: real.used, loadout: { preset: { id: 'p-exc', name: '03. EXCALIBUR' }, matchesUsed: false } });
    return P.presetMatch(rec1, presets).how === 'recorded' && P.presetOf(rec1, presets) === '15. NOVA SP' &&
      P.presetMatch(wrong, presets).name === '14. NOVA' && P.presetMatch(wrong, presets).how === 'gear';
  });
  T('play: some weapons different gives the closest preset; another Warframe gives none; equal fits are listed (R145)', () => {
    const swapped = rec({ id: 'x1', used: [{ slot: 'SUIT_SLOT', itemId: 'frame2' }, { slot: 'LONG_GUN_SLOT', itemId: 'bow' }, { slot: 'MELEE_SLOT', itemId: 'sword' }] });
    const stranger = rec({ id: 'x2', used: [{ slot: 'SUIT_SLOT', itemId: 'nobody' }] });
    const twins = presets.concat([{ id: 'p-copy', name: '16. NOVA COPY', items: Object.assign({}, presets[0].items) }]);
    const c = P.presetMatch(swapped, presets), t = P.presetMatch(real, twins);
    return c.name === '03. EXCALIBUR' && c.how === 'closest' && P.presetMatch(stranger, presets) === null && P.presetMatch(real, []) === null &&
      t.name === '14. NOVA' && t.also.length === 1 && t.also[0] === '16. NOVA COPY';
  });
  T('play: loadouts per type and presets played use the gear match; a recorded name wins over a matched one (R145)', () => {
    const recorded = rec({ id: 'r3', missionType: 'MT_EXTERMINATION', used: real.used, loadout: { preset: { id: 'p-nova', name: '14. NOVA' }, matchesUsed: true } });
    const g = P.loadoutsByType([real, recorded], presets)[0].loadouts[0], bp = P.byPreset([real, def, sp], presets);
    return g.preset === '14. NOVA' && g.match.how === 'recorded' && g.count === 2 &&
      P.loadoutsByType([real], presets)[0].loadouts[0].match.how === 'gear' &&
      bp.find(r => r.preset === '14. NOVA').count === 2 && bp.find(r => r.preset === '03. EXCALIBUR').count === 1;
  });

  T('play: an alert\'s fixed reward is added up only when the mission succeeded', () => {
    const kuva = '/Lotus/Types/Items/MiscItems/Kuva';
    const won = rec({ id: 'd', missionType: 'MT_ARTIFACT', alert: { id: 'x', tag: 'LotusGift' }, fixedReward: { credits: 10000, items: [{ itemType: kuva, count: 200000 }] } });
    const lost = Object.assign({}, won, { id: 'e', outcome: 'failed' });
    const t = P.totals([won, lost, real]);
    return t.alerts === 2 && t.fixedItems[kuva] === 200000 && Object.keys(t.fixedItems).length === 1;
  });
  // s58 (plan 40): objectives from EE.log's mission scripts, made-up figures.
  T('play: an objective reads as a short line, longer in full; other modes give nothing', () => {
    const d = { kind: 'defense', waves: 15, enemies: 1, eximusPct: 5 };
    const r = { kind: 'disruption', conduitsStarted: 9, conduitsHeld: 8, demolysts: 8, rounds: 2, score: 657 };
    const s = { kind: 'spy', vaults: 3, cracked: 2, failed: 1 };
    return P.objectiveText({ kind: 'defense', waves: 3 }) === 'Wave 3' && P.objectiveText(d) === 'Wave 15 · rotation C' &&
      P.objectiveText(Object.assign({}, d, { enemies: 618, enemiesAnnounced: true }), true, 'succeeded').startsWith('Wave 15 (618 enemies announced)') &&
      P.objectiveText(d, true, 'succeeded') === 'Wave 15 (1 enemy sent in) · rotation A (rewards: 3 A, 1 B, 1 C)' &&
      P.objectiveText(r) === '8 of 9 conduits held, 2 rounds · rotation A' && P.objectiveText(r, true) === '8 of 9 conduits held, 2 rounds, 8 Demolysts killed, score 657 · rotation A (rewards: 2 A)' &&
      P.objectiveText(s) === '2 of 3 vaults cracked, 1 failed' && P.objectiveText({ kind: 'spy', vaults: 1, cracked: 1, failed: 0 }) === '1 of 1 vault cracked' &&
      P.objectiveText(null) === '' && P.objectiveText({ kind: 'survival' }) === '' && P.objectiveText({ kind: 'defense', waves: 0 }) === '';
  });
  T('play: objectives add up per mode (best and average wave, conduits held, vaults cracked)', () => {
    const o = P.objectives([
      rec({ objective: { kind: 'defense', waves: 10, enemies: 500 } }), rec({ objective: { kind: 'defense', waves: 5, enemies: 200 } }),
      rec({ objective: { kind: 'disruption', conduitsStarted: 4, conduitsHeld: 3, demolysts: 3, rounds: 1, score: 300 } }),
      rec({ objective: { kind: 'disruption', conduitsStarted: 8, conduitsHeld: 8, demolysts: 8, rounds: 2, score: 657 } }),
      rec({ objective: { kind: 'spy', vaults: 3, cracked: 3, failed: 0 } }), real]);
    return o.defense.runs === 2 && o.defense.bestWave === 10 && o.defense.avgWave === 7.5 && o.defense.enemies === 700 &&
      o.disruption.runs === 2 && o.disruption.held === 11 && o.disruption.started === 12 && o.disruption.bestScore === 657 &&
      o.spy.cracked === 3 && o.spy.vaults === 3 && Object.keys(P.objectives([real])).length === 0;
  });
  T('play: reward rotations: Defense A A B C every 3 waves then again from A, Disruption A A B then C each round', () => {
    const d = w => P.rotations({ kind: 'defense', waves: w }, 'succeeded'), x = n => P.rotations({ kind: 'disruption', rounds: n });
    const lost = P.rotations({ kind: 'defense', waves: 10 }, 'failed');
    return d(2) === null && d(12).last === 'C' && d(15).last === 'A' && d(15).A === 3 && d(24).C === 2 &&
      lost.A === 2 && lost.last === 'B' && x(0) === null && x(3).last === 'B' && x(6).C === 3 && x(6).A === 2 && P.rotations({ kind: 'spy', vaults: 3 }) === null;
  });
  // s58: an Arbitration pays A A B B, then C every time after (the wiki); its Disruption keeps the normal order.
  T('play: Arbitration rotations: Defense A A B B then C; an Arbitration is known by its reward deck', () => {
    const d = w => P.rotations({ kind: 'defense', waves: w }, 'succeeded', null, true);
    const arbRec = { rewardDeck: '/Lotus/Types/Game/MissionDecks/EliteAlertMissionRewards/EliteAlertMissionRewards' };
    const txt = P.objectiveText({ kind: 'defense', waves: 15 }, true, 'succeeded', { arbitration: true });
    return d(12).last === 'B' && d(12).B === 2 && d(15).last === 'C' && d(24).C === 4 && d(24).A === 2 &&
      P.rotations({ kind: 'disruption', rounds: 6 }, 'succeeded', null, true).A === 2 &&
      txt === 'Wave 15 · rotation C (rewards: 2 A, 2 B, 1 C)' &&
      P.isArbitration(arbRec) && P.isArbitration({ mode: 'Arbitration' }) && !P.isArbitration({ rewardDeck: '/Lotus/Types/Game/MissionDecks/Other' }) && !P.isArbitration(null);
  });
  // s58: Disruption's reward per round goes by the round and the conduits held in it (the wiki's table).
  T('play: Disruption rotations follow the round and the conduits held in it; old records keep the plain count', () => {
    const x = held => P.rotations({ kind: 'disruption', rounds: held.length, heldByRound: held }, 'succeeded');
    const four = x([4, 4, 4, 4, 4]), mixed = x([3, 4, 3]), none = x([0]);
    const txt = P.objectiveText({ kind: 'disruption', conduitsStarted: 12, conduitsHeld: 11, conduitsLost: 1, rounds: 3, heldByRound: [4, 3, 4] }, true, 'succeeded');
    return four.B === 2 && four.C === 3 && four.A === 0 && four.last === 'C' &&
      mixed.A === 1 && mixed.B === 2 && mixed.last === 'B' && none === null && x([1, 1, 1, 1]).last === 'B' &&
      txt === '11 of 12 conduits held (1 lost), 3 rounds · rotation C (rewards: 2 B, 1 C)' &&
      P.rotations({ kind: 'disruption', rounds: 3 }).last === 'B';
  });
  T('play: objectives are kept apart by squad size, solo first', () => {
    const g = P.objectivesBySquad([
      rec({ squadMax: 4, objective: { kind: 'defense', waves: 20 } }), rec({ squadMax: 1, objective: { kind: 'defense', waves: 10 } }),
      rec({ objective: { kind: 'spy', vaults: 3, cracked: 3, failed: 0 } }), rec({ squadMax: 2 }), real]);
    return g.length === 2 && g[0].label === 'Solo' && g[0].obj.defense.bestWave === 10 && g[0].obj.spy.runs === 1 &&
      g[1].label === 'Squad of 4' && g[1].obj.defense.bestWave === 20 && !g[1].obj.spy;
  });
  // s58 (plan 40): endless rewards as the log writes them, Void Cascade, a fissure, a lost conduit. Made-up figures.
  T('play: endless rewards count their written rotations; Void Cascade pillars; fissure relics and rewards in full', () => {
    const e = { rewards: 5, rotations: ['A', 'A', 'B', 'C', 'A'], lastAtSec: 881, rounds: null };
    const names = { '/Lotus/Types/Game/Projections/T2VoidProjectionMadeUpABronze': 'Meso Z1 Relic', '/Lotus/StoreItems/Types/Recipes/MadeUpPart': 'Made-Up Prime Barrel' };
    const name = id => names[id] || '';
    const f = { relics: ['/Lotus/Types/Game/Projections/T2VoidProjectionMadeUpAPlatinum', '/Lotus/Types/Game/Projections/T1VoidProjectionOtherDSilver'], rounds: 2, rewards: ['/Lotus/StoreItems/Types/Recipes/MadeUpPart'] };
    const cas = P.objectiveText({ kind: 'cascade', pillars: 22 }, false, 'succeeded', { endless: e });
    const sur = P.objectiveText(null, true, 'succeeded', { endless: { rewards: 2, rotations: ['A', 'A'], lastAtSec: 600 } });
    const arm = P.objectiveText(null, false, 'succeeded', { endless: { rewards: 4, rotations: ['A', 'A', 'B', 'C'], rounds: 4 } });
    const fis = P.objectiveText({ kind: 'cascade', pillars: 3 }, true, 'succeeded', { fissure: f, name });
    const lost = P.objectiveText({ kind: 'disruption', conduitsStarted: 12, conduitsHeld: 11, conduitsLost: 1, rounds: 3 }, true);
    const r = P.rotations({ kind: 'defense', waves: 30 }, 'succeeded', e);
    return cas === '5 rewards, 22 pillars used · rotation A' && sur === '2 rewards, the last at 10 min · rotation A (rewards: 2 A)' &&
      arm === '4 rewards in 4 rounds · rotation C' && r.A === 3 && r.last === 'A' &&
      fis === '3 pillars used. Void Fissure: 2 relic rounds; relics in the squad: Meso Z1 Relic (Radiant), Lith relic (Exceptional); your relic\'s rewards: Made-Up Prime Barrel' &&
      lost === '11 of 12 conduits held (1 lost), 3 rounds · rotation B (rewards: 2 A, 1 B)' &&
      P.objectiveText(null, false, 'succeeded', { endless: { rewards: 0, rotations: [] } }) === '';
  });
  T('play: endless rewards and Void Cascade add up per mission type', () => {
    const o = P.objectives([rec({ missionType: 'MT_SURVIVAL', endless: { rewards: 2, rotations: ['A', 'A'] } }), rec({ missionType: 'MT_SURVIVAL', endless: { rewards: 4, rotations: [] } }),
      rec({ missionType: 'MT_VOID_CASCADE', objective: { kind: 'cascade', pillars: 22 }, endless: { rewards: 5, rotations: [] } }), rec({ missionType: 'MT_VOID_CASCADE', objective: { kind: 'cascade', pillars: 9 } })]);
    const g = P.objectivesBySquad([rec({ squadMax: 3, missionType: 'MT_EXCAVATE', endless: { rewards: 1, rotations: ['A'] } })]);
    return o.endless.MT_SURVIVAL.runs === 2 && o.endless.MT_SURVIVAL.rewards === 6 && o.endless.MT_SURVIVAL.bestRewards === 4 &&
      o.cascade.runs === 2 && o.cascade.bestPillars === 22 && o.endless.MT_VOID_CASCADE.rewards === 5 && g.length === 1 && g[0].label === 'Squad of 3' && g[0].obj.endless.MT_EXCAVATE.runs === 1;
  });  T('play: prisoners freed are told with the objective, or alone (2026-12-25)', () => PantheonPlay.objectiveText({ kind: 'defense', waves: 3 }, false, '', { prisoners: 1 }) === 'Wave 3, 1 prisoner freed' &&
    PantheonPlay.objectiveText(null, true, '', { prisoners: 2 }) === '2 prisoners freed' && PantheonPlay.objectiveText(null, true, '', { prisoners: 0 }) === '');
  T('play: hub stays, roads between hubs and records without a place are told apart from missions; a hub\'s type gives way to the place\'s own', () => {
    const P = window.PantheonPlay, r = (id, o) => Object.assign({ id, kind: 'mission', used: [], outcome: null }, o), xp = [{ slot: 'SUIT_SLOT', itemId: 'x', xp: 5 }];
    const list = [r('blank', { durationMs: 9e6 }), r('relay', { name: 'Made Relay', node: 'MadeHUB', missionType: 'MT_PVP', outcome: 'succeeded', standingXp: 0 }), r('home', { name: 'Dormizone', node: 'SolNode234', missionType: 'MT_LANDSCAPE' }),
      r('road', { name: 'A to B', node: 'TauNode1', missionType: 'MT_HIGHWAY', enemies: { X: 30 } }), r('road2', { name: 'A to B', node: 'TauNode1', missionType: 'MT_PVP', enemies: { X: 30 } }),
      r('spy', { name: 'SPY', node: 'TauNode2', missionType: 'MT_PVP', outcome: 'succeeded', used: xp }), r('spy2', { name: 'SPY', node: 'TauNode2', missionType: 'MT_INTEL', outcome: 'succeeded' }),
      r('left', { name: 'Silica', node: 'TauNode3', missionType: null }), r('night', { kind: 'nightwalk', name: 'A to B', node: 'TauNode4', missionType: 'MT_NIGHT_WALK' }),
      r('half', { used: xp, checks: [{ rule: 'orphan', action: 'replaced', text: 'x' }] }), r('lost', { used: xp, checks: [{ rule: 'orphan', action: 'doubt', text: 'x' }] }), r('pvp', { name: 'Conclave', node: 'PvpNode1', missionType: 'MT_PVP' }), r('ice', { node: 'IceHUB', missionType: 'MT_PVP', used: xp }), r('fought', { enemies: { X: 1 } })];
    const a = P.apart(list), t = P.tidy(a.missions);
    return a.stays.map(s => s.mission.id + ':' + s.why).join() === 'blank:unknown,relay:hub,home:hub,road:walk,road2:walk,half:replaced' && a.missions.map(m => m.id).join() === 'spy,spy2,left,night,lost,pvp,ice,fought' &&
      t[0].missionType === 'MT_INTEL' && t[5].missionType === 'MT_PVP' && t[6].missionType === null && list[5].missionType === 'MT_PVP' && P.apart(null).missions.length === 0;
  });
  T('play: kills kept under a replaced half go to the one mission that has its time, and stay where several have it', () => {
    const m = (id, from, to, squadMax) => ({ id, sessionStartedAt: 1, startedAt: from, endedAt: to, squadMax }), k = kills => ({ kills, exact: true, own: false, at: 9 });
    const read = { missions: [m('whole', 10, 50, 4), m('a', 60, 70, 1), m('b', 72, 90, 1), m('c', 95, 99, 1)], stays: [{ mission: m('half', 20, 50, 1), why: 'replaced' }, { mission: m('long', 60, 90, 1), why: 'replaced' }, { mission: m('hub', 95, 99, 1), why: 'hub' }] };
    const games = { whole: k(5), half: k(364), long: k(7), hub: k(3) }, g = P.keptKills(read, games);
    return g.whole.kills === 369 && g.whole.exact === true && g.whole.own === true && g.whole.at === 50 && !g.half && g.long.kills === 7 && !g.a && g.hub.kills === 3 && !g.c && games.whole.kills === 5 && games.half.kills === 364 && Object.keys(P.keptKills(read)).length === 0;
  });
  T('play: the ledger as the pages read it: a hub\'s MT_PVP is no mission type, but a Conclave match keeps it; a planet written in capitals is the same planet; every other record is left as it is', () => {
    const list = [{ id: 1, node: 'TauNode1', planet: 'FORNAX', missionType: 'MT_PVP' }, { id: 2, node: 'PvpNode3', planet: 'Earth', missionType: 'MT_PVP' }, { id: 3, node: 'SolNode1', planet: 'Fornax', missionType: 'MT_CAPTURE' }, { id: 4 }, null];
    const out = window.PantheonPlay.tidy(list);
    return out[0].planet === 'Fornax' && out[0].missionType === null && list[0].planet === 'FORNAX' && out[1] === list[1] && out[2] === list[2] && out[3] === list[3] && out[4] === null && window.PantheonPlay.tidy(null).length === 0;
  });
})(window.PantheonTest);
