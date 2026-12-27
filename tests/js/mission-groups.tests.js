// Tests for the missions kept together (app/js/engine/mission-groups.js, its card and list heading, app/js/mission-groups.js),
// over made-up missions.
'use strict';

(function (T) {
  const G = window.PantheonMissionGroups, MIN = 60000, HOUR = 60 * MIN, ID = 'ab'.repeat(12), ID2 = 'cd'.repeat(12);
  let n = 0;
  const mis = (at, o) => { n++; return Object.assign({ id: 'g' + n, node: 'SolNode901', missionType: 'MT_DEFENSE', variant: 'normal', squadMax: 1, outcome: 'succeeded', startedAt: at, endedAt: at + 10 * MIN, durationMs: 10 * MIN, inMissionMs: 8 * MIN,
    enemyLevels: { min: 375, max: 400 }, creditsReward: 1000 }, o); };
  const lab = (at, dev, place, o) => mis(at, Object.assign({ archimedea: { kind: 'CT_LAB', deviation: dev, n: place } }, o));
  const sor = (at, node, id, o) => mis(at, Object.assign({ node, periodic: { sortieId: node + '_' + (id || ID), tag: null, cooldown: 0 } }, o));
  const say = list => G.groups(list).map(g => g.kind + ' ' + g.done + ' ' + g.state + ' ' + g.steps.map(s => (s.n === null ? '?' : s.n) + 'x' + s.tries.length).join(',')).join(' | ');

  T('mission groups (2026-12-26): an Archimedea\'s three missions are one group, the Temporal one another; other missions are in none', () => {
    const a = [lab(0, 'A', 1), lab(15 * MIN, 'B', 2), lab(30 * MIN, 'C', 3)], hex = mis(45 * MIN, { archimedea: { kind: 'CT_HEX', deviation: 'A', n: 1 } }), other = mis(HOUR, {});
    const list = G.groups([other, hex].concat(a)), by = G.indexOf(list);
    return say([other, hex].concat(a)) === 'temporal 1 part 1x1 | deep 3 done 1x1,2x1,3x1' && by.get(a[0].id) === by.get(a[2].id) && !by.has(other.id) && list[1].missions[0] === a[0];
  });
  T('mission groups: an Archimedea lost at its second mission ends there; the next try is a group of its own', () =>
    say([lab(0, 'A', 1), lab(15 * MIN, 'B', 2, { outcome: 'failed' }), lab(30 * MIN, 'A', 1), lab(45 * MIN, 'B', 2), lab(HOUR, 'C', 3)]) === 'deep 3 done 1x1,2x1,3x1 | deep 1 lost 1x1,2x1');
  T('mission groups: with no place in the log (a squad member\'s), the deviations and the order tell the run; a place is said only when all three are there', () => {
    const d = (at, x) => lab(at, x, null);
    return say([d(0, 'A'), d(15 * MIN, 'B'), d(30 * MIN, 'C'), d(45 * MIN, 'A'), d(HOUR, 'B')]) === 'deep 2 part ?x1,?x1 | deep 3 done 1x1,2x1,3x1' && say([d(0, 'A'), d(5 * HOUR, 'B')]) === 'deep 1 part ?x1 | deep 1 part ?x1';
  });
  T('mission groups: a run whose first mission was not recorded keeps the places the log gave', () => say([lab(0, 'B', 2), lab(15 * MIN, 'C', 3)]) === 'deep 2 part 2x1,3x1');
  T('mission groups: a sortie and an Archon Hunt by their id, days apart too; a step tried again is another try of the same step', () => {
    const s = [sor(0, 'SolNode1'), sor(HOUR, 'SolNode2', ID, { outcome: 'failed' }), sor(2 * HOUR, 'SolNode2'), sor(3 * HOUR, 'SolNode3')];
    const a = [sor(10 * HOUR, 'SolNode4', ID2, { mode: 'Archon Hunt' }), sor(60 * HOUR, 'SolNode5', ID2)];
    return say(s.concat(a)) === 'archon 2 part ?x1,?x1 | sortie 3 done 1x1,2x2,3x1';
  });
  T('mission groups (2026-12-26): a hunt played again after all three were won is a group of its own; its last step once more stays with it, and a lost try before all are won begins nothing', () => {
    const go = (at, o) => ['SolNode4', 'SolNode5', 'SolNode6'].map((node, i) => sor(at + i * 15 * MIN, node, ID2, Object.assign({ mode: 'Archon Hunt' }, o)));
    const first = go(0), again = go(20 * HOUR), last = sor(HOUR, 'SolNode6', ID2), lost = sor(20 * HOUR + 50 * MIN, 'SolNode4', ID2, { outcome: 'failed' });
    const list = G.groups(first.concat(again)), by = G.indexOf(list);
    return say(first.concat(again)) === 'archon 3 done 1x1,2x1,3x1 | archon 3 done 1x1,2x1,3x1' && list[0].key !== list[1].key && by.get(again[0].id) === list[0] && by.get(first[2].id) === list[1]
      && say(first.concat(last)) === 'archon 3 done 1x1,2x1,3x2' && say(first.concat(again.slice(0, 1))) === 'archon 1 part ?x1 | archon 3 done 1x1,2x1,3x1'
      && say(first.slice(0, 2).concat(sor(HOUR, 'SolNode4', ID2), sor(2 * HOUR, 'SolNode6', ID2))) === 'archon 3 done 1x2,2x1,3x1' && say(again.concat(lost)) === 'archon 0 part ?x1 | archon 3 done 1x1,2x1,3x1';
  });
  T('mission groups: the sums are over every mission and say from how many; what nobody knows is null, never 0', () => {
    const g = G.groups([lab(0, 'A', 1), lab(15 * MIN, 'B', 2), lab(30 * MIN, 'C', 3, { creditsReward: null })])[0];
    const s = G.sums(g, m => (m === g.missions[0] ? { kills: 100, killsAbout: true, downs: null } : { kills: m === g.missions[1] ? 50 : null, downs: null }));
    return s.time.n === 24 * MIN && s.time.known === 3 && s.kills.n === 150 && s.kills.known === 2 && s.kills.about && s.downs.n === null && s.credits.n === 2000 && s.credits.known === 2 && s.standing.n === null;
  });
  T('mission groups: an inventory check over several missions counts once, and only when all of them are the group\'s', () => {
    const w = { before: 1, after: 2 }, sh = (k) => ({ confidence: 'shared-window', snapshots: w, windowMissions: k, changes: { x: [1, 4] } });
    const e = k => G.earned(G.groups([lab(0, 'A', 1, { confidence: 'full', changes: { x: [0, 2] } }), lab(15 * MIN, 'B', 2, sh(k)), lab(30 * MIN, 'C', 3, sh(k))])[0]);
    return e(2).changes.x[1] === 5 && e(2).known === 3 && e(3).changes.x[1] === 2 && e(3).known === 1 && e(3).others === 2;
  });
  T('mission groups: in a list the group stands where its newest mission would, in the order played; no mission is lost or doubled, no group cut', () => {
    const a = [sor(0, 'SolNode1'), sor(2 * HOUR, 'SolNode2'), sor(4 * HOUR, 'SolNode3')], x = mis(HOUR, {}), y = mis(5 * HOUR, {});
    const all = [y, a[2], a[1], x, a[0]], by = G.indexOf(G.groups(all)), rows = G.rows(all, by, 100), short = G.rows(all, by, 2);
    return rows.length === 3 && rows[0].mission === y && rows[1].missions.join() === a.join() && rows[1].missions[0] === a[0] && rows[2].mission === x && short.length === 2 && short[1].missions.length === 3 &&
      G.rows([y, a[1]], by, 100)[1].missions.length === 1;
  });
  T('mission groups: records with nothing in them do not throw', () => G.groups([{}, null, { id: 'x', periodic: {} }, { id: 'y', archimedea: {} }]).length === 0 && G.groups(null).length === 0);

  T('mission groups: an Archon Hunt\'s steps are the ones the game names, whatever the order in the records', () => {
    const h = (at, node, step) => mis(at, { node, periodic: { sortieId: node + '_Lite_' + ID, step } });
    return say([h(0, 'SolNode2', 2), h(20 * HOUR, 'SolNode3', 3)]) === 'archon 2 part 2x1,3x1' && say([h(0, 'SolNode1', 1), h(HOUR, 'SolNode2', 2), h(20 * HOUR, 'SolNode3', 3), h(21 * HOUR, 'SolNode3', 3)]) === 'archon 3 done 1x1,2x1,3x2';
  });
  T('mission groups: old records with no marks: a hunt by its week, sorties following on each other, an Archimedea from its named first mission; each says it was matched', () => {
    const mon = 4 * 24 * HOUR, hunt = at => mis(at, { node: 'N' + at, mode: 'Archon Hunt', variant: 'archon hunt' }), so = (at, node, o) => mis(at, Object.assign({ node, mode: 'SORTIE', variant: 'sortie' }, o));
    const arch = [mis(0, { kind: 'mission', name: 'Deep Archimedea (Deimos)', sessionStartedAt: 1 }), mis(10 * MIN, { kind: 'mission', name: null, sessionStartedAt: 1 }), mis(20 * MIN, { kind: 'mission', name: null, sessionStartedAt: 1 }), mis(30 * MIN, { kind: 'mission', name: null, sessionStartedAt: 1 })];
    const lost = [Object.assign({}, arch[0], { id: 'q1' }), Object.assign({}, arch[1], { id: 'q2', outcome: 'failed' }), Object.assign({}, arch[2], { id: 'q3' })];
    const apart = [Object.assign({}, arch[0], { id: 'r1' }), Object.assign({}, arch[1], { id: 'r2', startedAt: 12 * MIN }), Object.assign({}, arch[1], { id: 'r3', node: 'SolNode5' })];
    return say([hunt(mon - HOUR), hunt(mon + HOUR), hunt(mon + 100 * HOUR)]) === 'archon 2 part ?x1,?x1 | archon 1 part ?x1' &&
      say([so(0, 'A'), so(12 * MIN, 'B', { outcome: 'failed' }), so(24 * MIN, 'B'), so(36 * MIN, 'C'), so(48 * MIN, 'D')]) === 'sortie 1 part ?x1 | sortie 3 done 1x1,2x2,3x1' &&
      say(arch) === 'deep 3 done 1x1,2x1,3x1' && G.groups(arch)[0].inferred && say(lost) === 'deep 1 lost 1x1,2x1' && say(apart) === 'deep 1 part 1x1' && !G.groups([lab(0, 'A', 1)])[0].inferred;
  });

  // --- The card's words ---
  const source = [missionClock, missionGroups, missionGroupState, missionGroupSum, missionGroupFigures, missionGroupType, missionGroupFight, missionGroupStep, missionGroupCard, missionGroupHeading].map(String).join('\n') +
    '\nconst missionGroupsKept = { of: null, list: [], byId: new Map() };';
  const run = (missions, fight, code) => new Function('accountMissions', 'missionFight', 'missionTypeLabel', 'missionPlace', 'lachesisOutcome', 'changeLines', 'changeChips', 'm', source + '\n' + code)(
    missions, fight, t => t, m => 'Made-up ' + m.node, o => String(o || 'not finished'), c => ({ gained: Object.keys(c) }), l => el('span', {}, 'chips ' + l.length), missions[missions.length - 1]);
  T('mission groups card: a tile for each mission with its own figures, the sums over them, and what is still to play', () => {
    const list = [lab(0, 'A', 1), lab(15 * MIN, 'B', 2, { missionType: 'MT_EXTERMINATION' })], fight = m => (m === list[0] ? { kills: 200, killsAbout: true, downs: 1 } : { kills: 100, downs: 0 });
    const c = run(list, fight, 'return missionGroupCard(m);'), t = c.textContent, steps = c.querySelectorAll('[data-mission-step]');
    return steps.length === 2 && /Deep Archimedea 2 of 3 done/.test(t) && /16:00 in all/.test(t) && /~300 kills/.test(t) && /1 down\b/.test(t) && /2,000 credits/.test(t) && /~200 kills/.test(steps[0].textContent) && /Mirror Defense/.test(steps[0].textContent) &&
      /100 kills \u00b7 0 downs/.test(steps[1].textContent) && /shown above/.test(steps[1].textContent) && /1 mission of the 3 not played yet or not recorded/.test(t) && !/undefined|NaN|null/.test(t);
  });
  T('mission groups card: a mission that is in no group gets none; the list\'s heading says how many of it the filters show', () => {
    const list = [sor(0, 'SolNode1'), sor(HOUR, 'SolNode2')], none = () => ({ kills: null, downs: null });
    const h = run(list, none, 'return missionGroupHeading(missionGroups().list[0], [m], 9);');
    const row = run(list, m => ({ kills: 60, killsAbout: true, downs: null }), 'return missionGroupStep(missionGroups().list[0], m);');
    return row === '~60 kills' && run([mis(0, {})], none, 'return missionGroupCard(m);') === null && /^Sortie \u00b7 2 of 3 done \u00b7 16:00 in all/.test(h.textContent) && /1 of its 2 missions match the filters/.test(h.textContent) && h.cells[0].colSpan === 9;
  });
})(window.PantheonTest);
