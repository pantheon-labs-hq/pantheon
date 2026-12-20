// Tests for "You" (app/js/engine/you.js; data convergence step 6), on a made-up account, record, profile, DE's daily
// numbers and lists.
'use strict';

(function (T) {
  const Y = window.PantheonYou;
  const DAY = 86400000, NOW = 20822 * DAY + 12 * 3600000;
  const names = { '/Lotus/Powersuits/Made/Frame': 'Made Frame', '/Lotus/Weapons/Made/Gun': 'Made Gun', '/Lotus/Weapons/Made/Blade': 'Made Blade', '/Lotus/Types/Enemies/Made/Grunt': 'Made Grunt', '/Lotus/Powersuits/Made/FrameAbility1': 'Made Ability' };
  const name = id => names[id] || null;
  const account = { summary: { mr: 12, readAt: NOW - 2 * 3600000 }, arsenal: [
    { group: 'Warframes', mastered: true }, { group: 'Warframes', mastered: false }, { group: 'Primary', mastered: true }, null, { group: 7 }] };
  const record = { copy: { source: 'aleca', at: NOW - 3 * 3600000 }, de: { at: NOW - 30 * 60000 }, eelog: { lastAt: NOW - 20000 }, fields: { 'cur:PlayerLevel': { value: 13 } } };
  const profile = { displayName: 'MadeUpTenno', platformNames: ['MadeUpTenno', '/Lotus/Bad'], clan: { name: 'Made Clan', tier: 2 }, fetchedAt: NOW - DAY };
  const copy = (d, m, k, s) => ({ day: 'd' + d, at: NOW - d * DAY, stats: { MissionsCompleted: m, KillsTotal: k, TimePlayedSec: s, Deaths: 4 } });
  const copies = [copy(15, 100, 1000, 36000), copy(8, 110, 1300, 43200), copy(1, 125, 1500, 54000), { at: 'x' }, null];
  const lists = { at: NOW - DAY, weapons: [{ type: '/Lotus/Powersuits/Made/Frame', equipTime: 36000 }, { type: '/Lotus/Weapons/Made/Gun', equipTime: 7200, kills: 400 }, { type: '/Lotus/Weapons/Made/Blade', equipTime: 9000 },
    { type: '/Lotus/Weapons/Not/Named', equipTime: 99999 }, { type: '/Lotus/Weapons/Made/Gun', equipTime: 'lots' }, 'junk'], enemies: [{ type: '/Lotus/Types/Enemies/Made/Grunt', kills: 900 }], abilities: [{ type: '/Lotus/Powersuits/Made/FrameAbility1', used: 50 }] };
  const mastery = { total: 10, mastered: 4, kinds: [{ name: 'Warframe', total: 4, mastered: 1, levelling: [{}] }, { name: 'Primary', total: 6, mastered: 3, levelling: [] }, { name: 'Empty', total: 0 }] };

  T('you: who (the record\'s Mastery Rank first, DE\'s name, platforms and clan, no game path), what is owned and mastered, what is left by kind', () => {
    const s = Y.summary({ account, record, profile, statsCopies: copies, lists, mastery, name, now: NOW });
    return s.identity.mr === 13 && s.identity.name === 'MadeUpTenno' && s.identity.platforms.length === 0 && s.identity.clan.name === 'Made Clan' &&
      s.owned.total === 3 && s.owned.mastered === 2 && s.owned.byGroup.length === 2 &&
      s.left.left === 6 && s.left.kinds.map(k => k.name).join() === 'Primary,Warframe' && s.left.kinds[1].left === 3 && s.left.kinds[1].owned === 1 && s.left.kinds.length === 2;
  });
  T('you: DE\'s lifetime numbers from the newest daily copy; how you play by equip time, things with no name counted, never shown; the weeks as changes between copies', () => {
    const s = Y.summary({ account, record, profile, statsCopies: copies, lists, mastery, name, now: NOW });
    const w = s.overTime.filter(x => x.missions != null);
    return s.lifetime.missions === 125 && s.lifetime.kills === 1500 && s.lifetime.hours === 15 && s.lifetime.deaths === 4 &&
      s.style.frames.length === 1 && s.style.frames[0].name === 'Made Frame' && s.style.frames[0].hours === 10 &&
      s.style.weapons.map(x => x.name).join() === 'Made Blade,Made Gun' && s.style.weapons[1].kills === 400 && s.style.unnamed === 1 &&
      s.style.enemies[0].kills === 900 && s.style.abilities[0].used === 50 &&
      s.overTime.length === 12 && w.length >= 1 && w[w.length - 1].missions === 15 && w[w.length - 1].hours === 3 && !JSON.stringify(s).includes('/Lotus/');
  });
  T('you: each source\'s age in words; nothing known is null and "not yet", never 0; bad input never throws', () => {
    const s = Y.summary({ account, record, profile, statsCopies: copies, lists, mastery, name, now: NOW });
    const f = Object.fromEntries(s.fresh.map(x => [x.id, x.ago]));
    const e = Y.summary({});
    const j = Y.summary({ account: 'x', record: 5, profile: [], statsCopies: 'x', lists: 7, mastery: 'x', now: 'x' });
    return f.copy === '3 hours ago' && f.de === '30 minutes ago' && f.eelog === 'just now' && f.lists === '1 day ago' && f.stats === '1 day ago' &&
      e.owned === null && e.lifetime === null && e.style === null && e.overTime === null && e.left === null && e.identity.name === null && e.fresh.every(x => x.ago === null) &&
      j.owned === null && j.lifetime === null && Y.ago(null, NOW) === null && Y.ago(NOW - 2 * 60000, NOW) === '2 minutes ago';
  });
  T('you: the summary as plain lines for the share file', () => {
    const l = Y.lines(Y.summary({ account, record, profile, statsCopies: copies, lists, mastery, name, now: NOW }));
    return l[0] === 'Name: MadeUpTenno' && l.includes('Mastery Rank: 13') && l.includes('Most played Warframes: Made Frame') && Y.lines(null).length === 0;
  });
  T('you: the share file\'s text has a You part when the arsenal is shared, plain lines only (a game path, "undefined" or "NaN" left out); none without the arsenal', () => {
    const S = window.PantheonAccountShare;
    if (!S) return true;
    const acc = { summary: { mr: 13 }, arsenal: [] };
    const you = ['Name: MadeUpTenno', 'Mastery Rank: 13', 'Most used weapons: /Lotus/Weapons/X', 'Kills: undefined', 7];
    const a = S.readableAccount(acc, { name: 'MadeUpTenno', madeAt: NOW, picks: ['arsenal'], you });
    const b = S.readableAccount(acc, { name: 'MadeUpTenno', madeAt: NOW, picks: ['mods'], you });
    const t = a.replace(/\r\n/g, '\n');
    return t.includes('\nYou\n===\nName: MadeUpTenno\nMastery Rank: 13\n') && !a.includes('/Lotus/') && !a.includes('undefined') && !b.replace(/\r\n/g, '\n').includes('\nYou\n');
  });
})(window.PantheonTest);
