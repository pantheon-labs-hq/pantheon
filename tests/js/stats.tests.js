// Tests for your week, month, year and all time (app/js/engine/stats.js, plan 51), over made-up missions, history
// records and daily lifetime-stat copies.
'use strict';

(function (T) {
  const S = window.PantheonStats;
  const at = (y, mo, d, h) => new Date(y, mo - 1, d, h == null ? 12 : h).getTime();
  const NOW = at(2026, 12, 17, 15);   // a Thursday

  T('stats (plan 51): a week starts on Monday, a month on the 1st, a year on 1 January; offsets step back; all time has no edges', () => {
    const w = S.periodOf('week', 0, NOW), w1 = S.periodOf('week', 1, NOW), w3 = S.periodOf('week', 3, NOW), m = S.periodOf('month', 0, NOW), m12 = S.periodOf('month', 12, NOW), y = S.periodOf('year', 1, NOW), all = S.periodOf('all', 5, NOW);
    return w.from === at(2026, 12, 14, 0) && w.to === at(2026, 12, 21, 0) && w.label === 'This week' && w1.label === 'Last week' && w1.from === at(2026, 12, 7, 0)
      && w3.label === 'Week of 23 Nov' && m.from === at(2026, 12, 1, 0) && m.to === at(2027, 1, 1, 0) && m.label === 'December 2026' && m12.label === 'December 2025'
      && y.label === '2025' && y.from === at(2025, 1, 1, 0) && all.from === 0 && all.to === Infinity && all.label === 'All time'
      && S.previous(m, NOW).label === 'November 2026' && S.previous(all, NOW) === null;
  });

  const missions = [
    { startedAt: at(2026, 12, 15, 20), durationMs: 1800000, missionType: 'MT_SURVIVAL', planet: 'Sedna', outcome: 'succeeded', steelPath: true, creditsReward: 1000,
      used: [{ slot: 'SUIT_SLOT', itemId: 'f1' }, { slot: 'LONG_GUN_SLOT', itemId: 'g1' }, { slot: 'SPECIAL_SLOT', itemId: 'x' }] },
    { startedAt: at(2026, 12, 15, 21), durationMs: 600000, missionType: 'MT_DEFENSE', planet: 'Sedna', outcome: 'failed', used: [{ slot: 'SUIT_SLOT', itemId: 'f1' }] },
    { startedAt: at(2026, 12, 16, 20), durationMs: 900000, missionType: 'MT_SURVIVAL', planet: 'Pluto', outcome: 'succeeded', used: [{ slot: 'SUIT_SLOT', itemId: 'f2' }, { slot: 'MELEE_SLOT', itemId: 'g2' }] },
    { startedAt: at(2026, 11, 20, 20), durationMs: 600000, missionType: 'MT_CAPTURE', planet: 'Mars', outcome: 'succeeded', used: [] }
  ];
  const arsenal = [{ id: 'f1', source: 'Suits', maxRank: 30 }, { id: 'g1', source: 'LongGuns', maxRank: 30 }, { id: 'g9', source: 'LongGuns', maxRank: 30 }];
  const history = [
    { at: at(2026, 11, 1), first: true, changes: { 'cur:PlayerLevel': [null, 20], 'xp|f1': [null, 1000] } },
    { at: at(2026, 12, 15, 22), changes: { 'cur:PlayerLevel': [20, 21], 'cur:PremiumCredits': [100, 40], 'xp|f1': [400000, 900000], 'xp|g9': [null, 2000], 'MiscItems|/Made/Up/Ferrite': [10, 510], 'MiscItems|/Made/Up/Alloy': [300, 100], 'standing|X': [0, 5000] } },
    { at: at(2026, 12, 16, 22), changes: { 'xp|g1': [400000, 100], 'cur:FusionPoints': [0, 300] } }
  ];
  const profile = [
    { day: '2026-11-29', at: at(2026, 11, 29), stats: { MissionsCompleted: 900, TimePlayedSec: 360000, KillsTotal: 50000 } },
    { day: '2026-12-10', at: at(2026, 12, 10), stats: { MissionsCompleted: 950, TimePlayedSec: 400000, KillsTotal: 56000 } },
    { day: '2026-12-16', at: at(2026, 12, 16), stats: { MissionsCompleted: 990, TimePlayedSec: 430000, KillsTotal: 60000 } }
  ];
  const src = { missions, history, profile, arsenal, itemName: id => 'Item ' + id };

  T('stats (plan 51): a span adds up its missions (time, types, planets, the gear used most, the busiest day); missions outside it stay out', () => {
    const st = S.periodStats(src, S.periodOf('week', 0, NOW)), m = st.missions;
    return m.count === 3 && m.succeeded === 2 && m.failed === 1 && m.timeMs === 3300000 && m.steelPath === 1 && m.credits === 1000
      && m.types[0].type === 'MT_SURVIVAL' && m.types[0].count === 2 && m.planets[0].name === 'Sedna' && m.frames[0].itemId === 'f1' && m.frames[0].missions === 2 && m.frames[0].name === 'Item f1'
      && m.weapons.map(g => g.itemId).join() === 'g1,g2' && m.bestDay.day === '2026-12-15' && m.bestDay.count === 2
      && st.starts.missions === at(2026, 11, 20, 20) && st.covers.missions === true;
  });

  T('stats (plan 51): from the history: MR gained, platinum, new items (not the first read), ranks, items maxed, resources gained and spent; a Forma reset is not a loss of ranks', () => {
    const a = S.periodStats(src, S.periodOf('month', 0, NOW)).account;
    return a.reads === 2 && a.mrGain === 1 && a.platinum === -60 && a.endo === 300 && a.standing === 5000 && a.newItems.join() === 'g9' && a.maxed.join() === 'f1'
      && a.ranks === 30 - 20 + 2 && a.gained[0].type === '/Made/Up/Ferrite' && a.gained[0].n === 500 && a.spent[0].type === '/Made/Up/Alloy' && a.spent[0].n === 200;
  });

  T('stats (plan 51): lifetime copies: all time is the newest copy; a span is the change since the copy before it, partial when there is none; no copy inside, nothing', () => {
    const all = S.periodStats(src, S.periodOf('all', 0, NOW)).profile, week = S.periodStats(src, S.periodOf('week', 0, NOW)).profile;
    const dec = S.periodStats(src, S.periodOf('month', 0, NOW)).profile, oct = S.periodStats(src, S.periodOf('month', 2, NOW));
    const novOnly = S.periodStats({ profile: profile.slice(0, 1) }, S.periodOf('month', 1, NOW)).profile;
    return all.values.MissionsCompleted === 990 && all.change === false && week.values.MissionsCompleted === 40 && week.values.KillsTotal === 4000 && week.partial === false
      && dec.values.TimePlayedSec === 70000 && oct.profile === null && oct.missions === null && oct.account === null && oct.covers.history === false && novOnly === null;
  });

  T('stats (plan 51): the headline figures, and what a shared file carries: names and totals only, no day or time; a file\'s stats are cleaned when read', () => {
    const st = S.periodStats(src, S.periodOf('week', 0, NOW)), h = S.headline(st), sh = S.shareable(st), text = JSON.stringify(sh);
    const bad = S.cleanShared({ span: 'week', label: '<b>x</b>', figures: [{ key: 'hours', label: 'H', text: '1' }, { key: 'evil', label: 'x', text: 'y' }], frames: ['A', 'B', 'C', 'D'], extra: 1 });
    return h.map(f => f.key).join() === 'hours,missions,mr,maxed,new,kills,platinum' && h[0].text === '55 min' && h[0].label === 'Time in missions' && h[2].text === '+1' && h[5].text === '4,000'
      && sh.span === 'week' && sh.label === 'This week' && sh.frames.join() === 'Item f1,Item f2' && !/2026|bestDay|startedAt|day/.test(text)
      && bad.label === 'bx/b' && bad.figures.length === 1 && bad.frames.length === 3 && !('extra' in bad) && S.cleanShared({ span: 'decade' }) === null;
  });
  T('stats: kills say from when they count when DE\'s first copy lies inside the span, and nothing when an older copy covers it', () => {
    const now = new Date(2026, 11, 26, 12).getTime(), on = d => new Date(2026, 11, d, 12).getTime(), copy = (d, k) => ({ at: on(d), stats: { KillsTotal: k } });
    const kills = kind => window.PantheonStats.headline(window.PantheonStats.periodStats({ profile: [copy(18, 100), copy(25, 400)] }, window.PantheonStats.periodOf(kind, 0, now))).find(f => f.key === 'kills');
    return kills('month').value === 300 && kills('month').since === on(18) && kills('week').since === undefined && kills('all').since === undefined;
  });
})(window.PantheonTest);
