// Tests for the year in review (app/js/engine/year-review.js, plan 53), over two made-up years of missions, account
// history and daily copies of DE's lifetime numbers.
'use strict';

(function (T) {
  const Y = window.PantheonYear;
  const at = (m, d, h) => new Date(2026, m, d, h == null ? 12 : h).getTime();
  const H = 3600000;
  const frameA = 'fa', frameB = 'fb', gun = 'g1', sword = 's1';
  const mission = (m, d, frame, mins, extra) => Object.assign({ startedAt: at(m, d), durationMs: mins * 60000, outcome: 'succeeded', missionType: 'MT_SURVIVAL', squadMax: 1,
    used: [{ slot: 'SUIT_SLOT', itemId: frame }, { slot: 'LONG_GUN_SLOT', itemId: gun }, { slot: 'MELEE_SLOT', itemId: sword }] }, extra || {});
  function source() {
    const missions = [];
    for (let d = 1; d <= 10; d++) missions.push(mission(0, d, frameA, 30));                       // January: ten days in a row with A
    for (let d = 1; d <= 3; d++) missions.push(mission(4, d, frameA, 60, { steelPath: true, squadMax: 4, missionType: 'MT_EXTERMINATION' }));   // May: back after a gap
    for (let d = 5; d <= 6; d++) missions.push(mission(1, d, frameB, 20, { missionType: 'MT_LANDSCAPE' }));   // February: B
    missions.push(Object.assign(mission(5, 1, frameA, 30), { startedAt: new Date(2025, 5, 1, 12).getTime() }));   // last year, one mission
    const history = [{ at: at(0, 1, 9), first: true, changes: {} },
      { at: at(2, 1), changes: { 'cur:PlayerLevel': [20, 22], 'xp|fa': [100000, 900000], 'xp|nw': [null, 10] } },
      { at: new Date(2025, 6, 1).getTime(), changes: { 'cur:PlayerLevel': [19, 20] } }];
    const copies = [{ at: new Date(2025, 11, 31, 20).getTime(), stats: { TimePlayedSec: 1000 * 3600, MissionsCompleted: 500, KillsTotal: 1e5 } },
      { at: at(5, 1), stats: { TimePlayedSec: 1100 * 3600, MissionsCompleted: 560, KillsTotal: 1.5e5 } },
      { at: at(5, 2), stats: { TimePlayedSec: 1102 * 3600, MissionsCompleted: 563, KillsTotal: 1.6e5 } }];
    const arsenal = [{ id: 'fa', name: 'Frame A', source: 'Suits', maxRank: 30 }, { id: 'fb', name: 'Frame B', source: 'Suits', maxRank: 30 }, { id: 'nw', name: 'New Thing', source: 'LongGuns', maxRank: 30 }];
    const names = { fa: 'Frame A', fb: 'Frame B', g1: 'Gun One', s1: 'Sword One' };
    return { missions, history, profile: copies, arsenal, itemName: id => names[id] || null };
  }
  const now = at(11, 20);

  T('Year in review (plan 53): the three headline numbers come from their own sources: hours in Warframe and missions from DE\'s daily copies, hours in missions from the records', () => {
    const r = Y.yearReview(source(), 2026, now), h = r.headline;
    return r.soFar && Math.abs(h.hoursGame - 102) < 1e-9 && Math.abs(h.hoursMissions - (5 + 3 + 40 / 60)) < 1e-9 && h.missions === 63 && h.missionsFrom === 'de'
      && h.mrGain === 2 && h.maxed === 1 && h.newItems === 1 && h.steelPath === 3 && h.kills === 60000 && r.lastYear && r.lastYear.hoursMissions === 0.5 && r.lastYear.mrGain === 1 && r.lastYear.hoursGame === null;
  });

  T('Year in review: when DE\'s first daily copy came after Pantheon\'s own records began, the missions are the records\' count, and the page is told from when DE\'s hours and kills count', () => {
    const s = source(), late = [{ at: at(11, 18), stats: { TimePlayedSec: 3600, MissionsCompleted: 500, KillsTotal: 10 } }, { at: at(11, 19), stats: { TimePlayedSec: 7200, MissionsCompleted: 501, KillsTotal: 30 } }];
    const h = Y.yearReview(Object.assign({}, s, { profile: late }), 2026, now).headline, full = Y.yearReview(s, 2026, now).headline;
    return h.missionsFrom === 'ledger' && h.missions > 1 && h.missions >= h.steelPath && h.hoursGameSince === at(11, 18) && h.killsSince === at(11, 18) && full.missionsFrom === 'de' && full.hoursGameSince === null;
  });

  T('Year in review (plan 53): the top Warframe has its share of mission time, its streak, the month it was picked back up and its rank change; weapons count every mission', () => {
    const r = Y.yearReview(source(), 2026, now), a = r.top[0], b = r.top[1], total = 5 + 3 + 40 / 60;
    return a.name === 'Frame A' && Math.abs(a.share - 8 / total) < 1e-9 && a.missions === 13 && a.streak.days === 10 && a.backUp === 4 && a.rankFrom === 10 && a.rankTo === 30 && a.maxed
      && b.name === 'Frame B' && b.backUp === -1 && r.weapons[0].missions === 15 && Math.abs(r.weapons[0].share - 1) < 1e-9 && r.finished.length === 3 && r.finished[0].label === 'Mastery Rank 21';
  });

  T('Year in review (plan 53): mission families for the radar, the squad and Steel Path splits, month bars (no records marked), the longest streak from both sources, and the summing-up sentence', () => {
    const r = Y.yearReview(source(), 2026, now), fam = id => r.families.find(f => f.id === id), total = 5 + 3 + 40 / 60;
    const may = r.months[4], mar = r.months[2], jun = r.months[5];
    return Math.abs(fam('endless').share - 5 / total) < 1e-9 && Math.abs(fam('quick').share - 3 / total) < 1e-9 && fam('open').missions === 2
      && Math.abs(r.splits.squad.missions - 3 / 15) < 1e-9 && Math.abs(r.splits.steelPath.time - 3 / total) < 1e-9
      && may.missionHours === 3 && may.parts[0].hours === 3 && mar.noRecords && !jun.noRecords && Math.abs(jun.gameHours - 102) < 1e-9 && r.months[11].future === false
      && r.streak.days === 10 && r.streak.frames === 1 && r.streak.source === 'missions' && r.timeline.length === 3 && r.timeline[0].frames[0].name === 'Frame A'
      && r.sentence === 'Mostly endless, and a lot of Frame A.' && !r.enough && Y.yearReview(source(), 2025, now).soFar === false;
  });

  T('Year in review (plan 53): what a shared file carries has no dates or days, and a file\'s review read back keeps only known fields in range', () => {
    const r = Y.yearReview(source(), 2026, now), s = Y.shareable(r), text = JSON.stringify(s);
    const back = Y.cleanShared(Object.assign(JSON.parse(text), { evil: '<x>', frames: [{ name: '<b>A</b>', share: 7, missions: -3 }], families: [{ id: 'nope', share: 1 }, { id: 'quick', share: 0.5 }], year: 2026 }));
    return s.months.length === 12 && s.streak === 10 && !/"at"|"from"|"to"|"day"/.test(text) && !/2026-/.test(text) && back && !('evil' in back) && back.frames[0].name === 'bA/b' && back.frames[0].share === 1
      && back.frames[0].missions === 0 && back.families.length === 1 && Y.cleanShared({ year: 1999 }) === null && Y.longestRun(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-03']).days === 3;
  });
})(window.PantheonTest);
