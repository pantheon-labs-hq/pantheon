// Tests for drop chances over your runs (app/js/engine/droptrack.js), over made-up places, chances and missions. Every
// number is worked by hand in the comment beside it.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('droptrack: ' + name, fn);
  const D = window.PantheonDropTrack, near = (a, b) => Math.abs(a - b) < 1e-9;
  const PART = '/Lotus/Types/Recipes/TestPartBlueprint', RELIC = '/Lotus/Types/Game/Projections/T1VoidProjectionTestA', OTHER = '/Lotus/Types/Game/Projections/T1VoidProjectionTestB';
  const NAMES = { [PART]: 'Test Part Blueprint', [RELIC + 'Bronze']: 'Lith Z1 Intact', [RELIC + 'Platinum']: 'Lith Z1 Radiant', [OTHER + 'Bronze']: 'Lith Z2 Intact' };
  const ctx = { nameOf: p => NAMES[p] || '', nodeOf: () => null };
  const item = { id: PART, name: 'Test Part Blueprint' };
  const mission = (where, rotation, chance) => ({ kind: 'Mission', where, rotation: rotation || null, chance, amount: 1 });
  let at = 1000000;
  const run = extra => { at += 1000000; return Object.assign({ id: 'm' + at, name: 'Probe', planet: 'Mars', missionType: 'MT_CAPTURE', outcome: 'succeeded', startedAt: at, endedAt: at + 1000, squadMax: 1 }, extra); };
  const checked = changes => ({ confidence: 'full', snapshots: { before: 1, after: 2 }, changes: changes || {} });
  const track = (missions, sources) => D.track(item, sources, D.indexRuns(missions, ctx));

  T('a mission that ends: each success is one try; three at 10% make 27.1%, a lost one is no try; the runs to come go by one run\'s chance alone', () => {
    // 1 - 0.9^3 = 0.271; at 10%: half within 7 (0.9^7 = 0.478), nine in ten within 22 (0.9^22 = 0.098).
    const src = [mission('Probe, Mars (Capture)', null, 10)], a = track([run(checked()), run(checked()), run(checked()), run({ outcome: 'failed' })], src), one = track([run(checked())], src);
    return a.runs === 3 && a.tries === 3 && near(a.chance, 0.271) && near(a.expected, 0.3) && a.got === 0 && a.unknown === 0 && a.next.half === 7 && a.next.most === 22 &&
      one.next.half === 7 && one.next.most === 22 && near(one.next.chance, a.next.chance);
  });

  T('rotations: only the rewards of its own rotation are tries, as the log paid them; Spy by its vaults; no word from the log is no try', () => {
    const src = [mission('Testa, Ceres (Survival)', 'C', 10)], surv = r => run({ name: 'Testa', planet: 'Ceres', missionType: 'MT_SURVIVAL', endless: { rewards: r.length, rotations: r } });
    const a = track([surv(['A', 'A', 'B', 'C', 'A', 'A', 'B', 'C']), surv(['A', 'A'])], src);   // 2 tries in the first, none in the second: 1 - 0.81
    const none = track([run({ name: 'Testa', planet: 'Ceres', missionType: 'MT_SURVIVAL' }), surv(['A', '?', 'B', 'C'])], src);
    const spy = track([run({ missionType: 'MT_INTEL', objective: { kind: 'spy', vaults: 3, cracked: 2 } }), run({ missionType: 'MT_INTEL', objective: { kind: 'spy', vaults: 3, cracked: 3 } })], [mission('Probe, Mars (Spy)', 'B', 20), mission('Probe, Mars (Spy)', 'C', 50)]);
    // Spy: B once, then B and C: 1 - 0.8 * 0.8 * 0.5 = 0.68.
    return a.runs === 1 && a.tries === 2 && near(a.chance, 0.19) && none.runs === 0 && none.skipped[0].why === 'rounds' && none.skipped[0].runs === 2 && spy.runs === 2 && spy.tries === 3 && near(spy.chance, 0.68);
  });

  T('Defense pays every 3 waves; a squad joined on the way is not counted by its waves', () => {
    const src = [mission('Hold, Venus (Defense)', 'B', 50)], def = x => run(Object.assign({ name: 'Hold', planet: 'Venus', missionType: 'MT_DEFENSE', objective: { kind: 'defense', waves: 12 } }, x));
    const a = track([def()], src), b = track([def({ joinedInProgress: true })], src);   // A A B C: one B
    return a.tries === 1 && near(a.chance, 0.5) && b.runs === 0 && b.skipped[0].why === 'rounds';
  });

  T('missions that pay by other rules, another mode on the node and caches are left out, each with its reason', () => {
    const src = [mission('Probe, Mars (Capture)', null, 10)];
    const a = track([run({ invasion: { id: 'x' } }), run({ periodic: { sortieId: 'n_1' } }), run({ variant: 'nightmare' }), run({ missionType: 'MT_RESCUE' })], src);
    const why = Object.fromEntries(a.skipped.map(s => [s.why, s.runs]));
    const c = track([run()], [mission('Probe (Caches), Mars (Caches)', 'A', 30)]);
    // Two different lists under the mission's name: which one paid is not known.
    const two = track([run()], [Object.assign(mission('Probe, Mars (Capture)', null, 8), { lists: 2 }), Object.assign(mission('Probe, Mars (Capture)', null, 3), { lists: 2 })]);
    if (two.runs !== 0 || two.skipped[0].why !== 'lists' || two.skipped[0].runs !== 1) return false;
    return a.runs === 0 && a.chance === 0 && a.next === null && why.special === 3 && why.mode === 1 && c.runs === 0 && c.skipped[0].why === 'caches' && c.notCounted.join() === 'hidden caches';
  });

  T('an Arbitration goes by its own table, never the node\'s', () => {
    const src = [mission('Hold, Venus (Defense)', 'A', 50), { kind: 'Activity', where: 'Arbitrations', rotation: 'C', chance: 10 }];
    // 15 waves: A A B B C: one C.
    const a = track([run({ name: 'Hold', planet: 'Venus', missionType: 'MT_DEFENSE', rewardDeck: '/Lotus/EliteAlertMissionRewards', objective: { kind: 'defense', waves: 15 } })], src);
    return a.runs === 1 && a.tries === 1 && near(a.chance, 0.1) && a.places[0].where === 'Arbitrations' && !a.notCounted.length;
  });

  const RS = [{ kind: 'Relic', where: 'Lith Z1 (Intact)', relic: 'Lith Z1', chance: 2 }, { kind: 'Relic', where: 'Lith Z1 (Radiant)', relic: 'Lith Z1', chance: 10 }];
  T('a relic is one try at its refinement\'s chance; the log\'s line for your own relic says whether it came', () => {
    const fis = (path, rewards, x) => run(Object.assign({ name: 'Elsewhere', fissure: { relics: [path], rounds: 1, rewards } }, x));
    const a = track([fis(RELIC + 'Bronze', ['/Lotus/Forma']), fis(RELIC + 'Platinum', [PART])], RS);   // 1 - 0.98 * 0.9 = 0.118
    return a.runs === 2 && near(a.chance, 0.118) && a.got === 1 && a.unknown === 0 && a.since.runs === 0 && a.places.length === 2;
  });

  T('a squad\'s relics: yours is the one you have fewer of afterwards; when nothing tells, the run is left out', () => {
    const f = { relics: [RELIC + 'Bronze', OTHER + 'Bronze'], rounds: 1, rewards: [] };
    const mine = track([run(Object.assign({ squadMax: 4, fissure: f }, checked({ ['MiscItems|' + RELIC + 'Bronze']: [3, 2] })))], RS);
    const theirs = track([run(Object.assign({ squadMax: 4, fissure: f }, checked({ ['MiscItems|' + OTHER + 'Bronze']: [3, 2] })))], RS);
    const unsure = track([run({ squadMax: 4, fissure: f })], RS);
    return mine.runs === 1 && near(mine.chance, 0.02) && theirs.runs === 0 && !theirs.skipped.length && unsure.runs === 0 && unsure.skipped[0].why === 'relic';
  });

  T('what came in is read from the inventory; runs without a check are "not known"; several missions in one check count it once; since the last one', () => {
    const src = [mission('Probe, Mars (Capture)', null, 50)], w = { confidence: 'shared-window', changes: { ['Recipes|' + PART]: [null, 1] } };
    const m1 = run(), m2 = run(), m3 = run(), m4 = run(checked()), snaps = { before: m1.startedAt + 5000, after: m3.endedAt + 5 };
    Object.assign(m2, w, { snapshots: snaps }); Object.assign(m3, w, { snapshots: snaps });
    const a = track([m4, m3, m2, m1], src);   // the ledger is newest first
    return a.runs === 4 && a.got === 1 && a.gotRuns === 1 && a.unknown === 1 && a.lastAt === snaps.after && a.since.runs === 1 && near(a.since.chance, 0.5) && near(a.chance, 0.9375);
  });

  T('a thing no run can be counted for says what it comes from; damaged records do no harm', () => {
    const a = track([null, {}, { fissure: {} }, run({ endless: { rotations: null }, changes: null, confidence: 'full' })], [{ kind: 'Enemy', where: 'A Made-Up Grunt', chance: 3 }, { kind: 'Mission', where: 'odd', chance: 5 }, null]);
    return a.runs === 0 && a.notCounted.join() === 'enemies' && D.track(null, null, null).runs === 0;
  });

  T('a chance never reads 0% or 100% when it is neither, and a sure drop does', () =>
    D.percent(0.0004) === 'under 0.1%' && D.percent(0.056) === '5.6%' && D.percent(0.271) === '27%' && D.percent(0.9999) === 'over 99%' && D.percent(1) === '100%' && D.percent(0) === '0%' && D.runsFor(1, 0.9) === 1);

  T('a relic is farmed as a thing of its own: the inventory\'s "Lith Z1 Intact" is the tables\' "Lith Z1 Relic"', () => {
    const t = D.track({ id: '', name: 'Lith Z1 Relic' }, [mission('Probe, Mars (Capture)', null, 25)], D.indexRuns([run(checked({ ['MiscItems|' + RELIC + 'Bronze']: [0, 1] }))], ctx));
    return D.tableName('Lith Z1 Intact') === 'Lith Z1 Relic' && t.runs === 1 && t.got === 1;
  });
})(window.PantheonTest);
