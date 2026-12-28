// Tests for the end-of-mission summary (app/js/engine/mission-bests.js and its card, app/js/mission-card.js), over
// made-up missions, tallies and game counts.
'use strict';

(function (T) {
  const B = window.PantheonMissionBests, MIN = 60000, HOUR = 60 * MIN;
  let n = 0;
  const mis = o => { n++; return Object.assign({ id: 'm' + n, kind: 'mission', node: 'SolNode901', missionType: 'MT_EXTERMINATION', steelPath: false, variant: 'normal', squadMax: 1, outcome: 'succeeded',
    startedAt: n * HOUR, endedAt: n * HOUR + 5 * MIN, inMissionMs: 5 * MIN, enemyLevels: { min: 10, max: 15 }, creditsReward: 1000 }, o); };
  const tal = (m, o) => Object.assign({ startedAt: m.startedAt + 900, node: m.node, squad: m.squadMax, seen: true, kills: 100, margin: 5, killsExact: false, crossfire: false, you: 0, youKilled: 0, mates: 0, companion: 0, unknown: 0 }, o);
  const sum = (m, missions, tallies, games) => B.summary(m, { missions: missions.concat([m]), tallies, games });

  T('mission bests (2026-12-25): only like missions are compared: another place, mode, level, squad size, variant or a fissure is not one', () => {
    const now = mis({}), base = B.likeKey(now).key;
    const others = [{ node: 'SolNode902' }, { missionType: 'MT_CAPTURE' }, { steelPath: true }, { enemyLevels: { min: 60, max: 80 } }, { squadMax: 4 }, { variant: 'nightmare' }, { fissure: { relics: [] } }, { alert: true },
      { invasion: { side: 'attacker' } }, { periodic: { sortieId: 'x' } }, { faction: 'FC_OTHER' }];
    return others.every(o => B.likeKey(mis(o)).key !== base) && B.likeKey(mis({ creditsReward: 5, inMissionMs: 1 })).key === base &&
      B.likeKey(mis({ steelPath: null })).why === 'unknown' && B.likeKey(mis({ node: null })).why === 'unknown' && B.likeKey(mis({ joinedInProgress: true })).why === 'joined' &&
      B.likeKey(mis({ kind: 'open world' })).why === 'open' && B.likeKey(mis({ jobs: [{}] })).why === 'open' && B.likeKey(mis({ missionType: 'MT_LANDSCAPE' })).why === 'open';
  });
  T('mission bests: the fastest of the earlier ones that succeeded; a failed one and a later one set no best', () => {
    const a = mis({ inMissionMs: 4 * MIN }), b = mis({ inMissionMs: 2 * MIN, outcome: 'failed' }), m = mis({ inMissionMs: 3 * MIN }), later = mis({ inMissionMs: MIN });
    const s = sum(m, [a, b, later], []);
    const slow = sum(mis({ inMissionMs: 9 * MIN }), [a], []), same = sum(mis({ inMissionMs: 4 * MIN + 300 }), [a], []);
    const lost = sum(mis({ outcome: 'failed', inMissionMs: MIN }), [a], []);
    return s.compared === true && s.earlier === 1 && s.time.vs.state === 'best' && s.time.vs.best.n === 4 * MIN && slow.time.vs.state === 'behind' && same.time.vs.state === 'level' &&
      lost.compared === 'failed' && lost.time.vs === null && lost.time.n === MIN && B.newBests(lost).length === 0;
  });
  T('mission bests (2026-12-27): the time the pause menu held a mission is not in its time, nor in the best\'s; one kept without it is as it was', () => {
    const a = mis({ inMissionMs: 6 * MIN }), m = mis({ inMissionMs: 5 * MIN }), s = sum(m, [a], [tal(a, { pausedMs: 2 * MIN }), tal(m, { pausedMs: 30000 })]);
    const old = sum(mis({ inMissionMs: 5 * MIN }), [a], [tal(a, {})]);
    return s.time.n === 4.5 * MIN && s.time.vs.state === 'behind' && s.time.vs.best.n === 4 * MIN && old.time.n === 5 * MIN && old.time.vs.best.n === 6 * MIN;
  });
  T('mission bests: the first of its kind has nothing to compare with, and is no new best', () => {
    const s = sum(mis({}), [], []);
    return s.earlier === 0 && s.time.vs.state === 'first' && B.newBests(s).length === 0;
  });
  T('mission bests: an endless mission goes by how far it went, never by its time; a type nobody sorted gets no time comparison', () => {
    const def = w => mis({ missionType: 'MT_DEFENSE', objective: { kind: 'defense', waves: w }, inMissionMs: w * MIN });
    const before = [def(10), def(15), mis({ missionType: 'MT_MADE_UP' }), mis({ missionType: 'MT_SURVIVAL', endless: { rewards: 6 } })];
    const s = sum(def(20), before, []), odd = sum(mis({ missionType: 'MT_MADE_UP' }), before, []);
    const surv = sum(mis({ missionType: 'MT_SURVIVAL', endless: { rewards: 4 } }), before, []);
    return s.time.vs === null && s.reach.unit === 'wave' && s.reach.vs.state === 'best' && s.reach.vs.best.n === 15 && surv.reach.vs.state === 'behind' && odd.earlier === 1 && odd.time.vs === null && odd.reach === null;
  });
  T('mission bests: a kill count is a best only beyond both margins', () => {
    const a = mis({}), m = mis({}), run = (k, g) => sum(m, [a], [tal(a, { kills: 100, margin: 5 }), tal(m, { kills: k, margin: g })]).kills;
    return run(111, 5).vs.state === 'best' && run(110, 5).vs.state === 'level' && run(96, 5).vs.state === 'level' && run(80, 5).vs.state === 'behind' && run(111, 5).margin === 5;
  });
  T('mission bests: the game\'s own count goes first; one shared out over missions, or with another faction\'s kills in it, is shown and never compared', () => {
    const a = mis({}), m = mis({}), ta = tal(a, {}), tm = tal(m, { kills: 130 });
    const exact = sum(m, [a], [ta, tm], { [m.id]: { kills: 126, exact: true } }).kills;
    const shared = sum(m, [a], [ta], { [m.id]: { kills: 500, exact: false } }).kills;
    const both = sum(m, [a], [ta, tm], { [m.id]: { kills: 500, exact: false } }).kills;
    const cross = sum(m, [a], [ta, tal(m, { kills: 500, crossfire: true })]).kills;
    const best = sum(m, [a], [ta, tm], { [a.id]: { kills: 900, exact: false } }).kills;
    return exact.n === 126 && exact.margin === 0 && exact.vs.state === 'best' && shared.n === 500 && shared.shared && shared.vs === null && both.n === 130 && cross.mixed && cross.vs === null && best.vs.best.n === 100;
  });
  T('mission bests: in a squad your kills and the squad\'s are never set against each other', () => {
    const a = mis({ squadMax: 3 }), b = mis({ squadMax: 3 }), m = mis({ squadMax: 3 }), ts = [tal(a, { kills: 300 }), tal(m, { kills: 400 })];
    const own = sum(m, [a, b], ts, { [m.id]: { kills: 90, exact: true, own: true }, [b.id]: { kills: 50, exact: true, own: true } }).kills;
    const squad = sum(m, [a, b], ts, { [b.id]: { kills: 50, exact: true, own: true } }).kills;
    return own.whose === 'you' && own.n === 90 && own.vs.best.n === 50 && own.vs.count === 1 && own.squad.n === 400 && squad.whose === 'squad' && squad.vs.best.n === 300 && squad.vs.count === 1;
  });
  T('mission bests (2026-12-26): in a squad, a count of yours shared out over missions leaves the squad\'s own count to be compared', () => {
    const a = mis({ squadMax: 3 }), b = mis({ squadMax: 3 }), m = mis({ squadMax: 3 }), ts = [tal(a, { kills: 300 }), tal(m, { kills: 400 })];
    const games = { [m.id]: { kills: 90, exact: false }, [a.id]: { kills: 950, exact: false }, [b.id]: { kills: 990, exact: false } };
    const s = sum(m, [a, b], ts, games).kills, close = sum(m, [a], [tal(a, { kills: 395 }), ts[1]], games).kills;
    const cross = sum(m, [a, b], [ts[0], tal(m, { kills: 400, crossfire: true })], games).kills, none = sum(m, [a, b], [ts[0]], games).kills;
    return s.whose === 'squad' && s.n === 400 && s.margin === 5 && !s.shared && s.yours.n === 90 && s.vs.state === 'best' && s.vs.best.n === 300 && s.vs.count === 1 &&
      close.vs.state === 'level' && cross.whose === 'you' && cross.shared && cross.vs === null && none.whose === 'you' && none.vs === null;
  });
  T('mission bests: fewest downs; what was not kept is not known, never 0', () => {
    const a = mis({}), b = mis({}), m = mis({});
    const run = t => sum(m, [a, b], [tal(a, { you: 2 })].concat(t ? [tal(m, t)] : [])).downs;
    return run({ you: 0 }).vs.state === 'best' && run({ you: 2 }).vs.state === 'level' && run({ you: 3 }).vs.state === 'behind' && run({ you: 0 }).vs.count === 1 &&
      run(null).n === null && run(null).why === 'no-tally' && run({ you: null }).n === null && run({ you: null }).why === 'no-name' && run({ you: 0, unknown: 1 }).vs === null &&
      sum(m, [a], [tal(m, { kills: null })]).kills.why === 'no-count';
  });
  T('mission bests: credits are compared only under the same credit boosters', () => {
    const none = { known: true, list: [] }, twice = { known: true, list: [{ source: 'account', type: 'CreditBooster', whole: true }] }, other = { known: true, list: [{ source: 'account', type: 'AffinityBooster', whole: true }] };
    const a = mis({ creditsReward: 2000, boosted: twice }), b = mis({ creditsReward: 900, boosted: other });
    const s = sum(mis({ creditsReward: 1000, boosted: none }), [a, b], []), u = sum(mis({ creditsReward: 9000 }), [a, b], []);
    return s.credits.vs.state === 'best' && s.credits.vs.best.n === 900 && u.credits.vs === null && u.credits.why === 'boost';
  });
  T('mission bests: a tally goes to the nearest mission at its place, and to one only', () => {
    const a = mis({ startedAt: 1000000 }), b = mis({ startedAt: 1100000 }), far = mis({ startedAt: 9000000 });
    const p = B.pairTallies([a, b, far], [{ startedAt: 1090000, node: 'SolNode901', kills: 1 }, { startedAt: 1005000, node: 'SolNode902', kills: 2 }, null, { startedAt: 'x' }]);
    return p.size === 1 && p.get(b.id).kills === 1;
  });
  T('mission bests (2026-12-26): a tally with the same start is the mission\'s, also when it carries the next mission\'s place', () => {
    const a = mis({ startedAt: 1000000 }), next = mis({ startedAt: 1200000, node: 'SolNode902' });
    const p = B.pairTallies([a, next], [{ startedAt: 1000000, node: 'SolNode902', kills: 1 }, { startedAt: 1200000, node: 'SolNode902', kills: 2 }]);
    const off = B.pairTallies([a], [{ startedAt: 1003000, node: 'SolNode902', kills: 1 }]);
    return p.size === 2 && p.get(a.id).kills === 1 && p.get(next.id).kills === 2 && off.size === 0;
  });
  T('mission bests: records with nothing in them do not throw', () => {
    const s = B.summary({ id: 'x' }, { missions: [{}, null, { id: 'x' }], tallies: [{}], games: null });
    return s.time.n === null && s.kills.n === null && s.downs.n === null && s.credits.n === null && B.newBests(null).length === 0;
  });

  // --- The card's words ---
  const source = [missionSummary, missionBestsText, missionClock, missionReach, missionVersus, missionTile, missionCard].map(String).join('\n') +
    '\nlet missionTallies = []; const missionCardKept = { of: [], byId: new Map() }; const MISSION_BEST_NAMES = ' + JSON.stringify(MISSION_BEST_NAMES) + '; const MISSION_NO_TALLY = ' + JSON.stringify(MISSION_NO_TALLY) + '; const missionKills = ' + String(missionKills) + ';';
  const card = (m, missions, tallies, games) => new Function('accountMissions', 'tallies', 'killGames', 'changeLines', 'formatLocal', 'm', source + '\nmissionTallies = tallies; const c = missionCard(m); return { text: c.textContent, best: c.querySelectorAll(".mission-best").length, bests: missionBestsText(m) };')(
    missions.concat([m]), tallies, games || {}, () => ({ gainedText: '+3 Made-up Thing' }), () => 'a day ago', m);
  T('mission card: the figures with their margin, the best before each, and what they are compared with', () => {
    const a = mis({ inMissionMs: 4 * MIN + 5000 }), m = mis({ inMissionMs: 3 * MIN + 7000, confidence: 'full', boosted: { known: true, list: [] } });
    const c = card(m, [a], [tal(a, { you: 1 }), tal(m, { kills: 217, margin: 9, you: 0 })]);
    return /3:07/.test(c.text) && /Best before: 4:05, a day ago/.test(c.text) && /~217 \u00b19/.test(c.text) && /\+3 Made-up Thing/.test(c.text) && /1 earlier mission like it/.test(c.text) && c.best === 3 && c.bests === 'New best: fastest, most kills, fewest downs';
  });
  T('mission card (2026-12-26): the squad\'s kills compared say whose they are, with your shared-out count beside them', () => {
    const a = mis({ squadMax: 2, inMissionMs: MIN }), m = mis({ squadMax: 2 });
    const c = card(m, [a], [tal(a, {}), tal(m, { kills: 217, margin: 9 })], { [m.id]: { kills: 80, exact: false } });
    return /~217 \u00b19The whole squad's; yours about 80, shared out/.test(c.text) && /Best before: ~100 \u00b15/.test(c.text) && c.bests === 'New best: most squad kills' && c.best === 1;
  });
  T('mission card: what is not known says so with the reason, and no number', () => {
    const c = card(mis({ inMissionMs: 0, creditsReward: null }), [], []);
    return (c.text.match(/Not known/g) || []).length === 4 && /wasn.t following this mission/.test(c.text) && /AlecaFrame wasn.t running/.test(c.text) && !/undefined|NaN|null/.test(c.text) && c.best === 0 && c.bests === '';
  });
})(window.PantheonTest);
