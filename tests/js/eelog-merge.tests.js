// Tests for laying EE.log's readings since the copy over the account (app/js/engine/account.js: withEeLog and the
// arsenal's logged XP; plan 43), on a made-up inventory and made-up log readings.
'use strict';

(function (T) {
  const A = window.PantheonAccount;
  const HOUR = 3600000, DAY = 86400000, WEEK = 7 * DAY;
  const MONDAY = 20822 * DAY;                 // Monday 4 January 2027 00:00 UTC
  const NOW = MONDAY + 2 * DAY + 18 * HOUR;   // Wednesday 18:00 UTC
  const stamp = ms => ({ $date: { $numberLong: String(ms) } });
  const ID = (n) => String(n).padStart(24, 'a');
  const inv = () => ({
    Suits: [{ ItemType: '/Lotus/Powersuits/Test/Test', ItemId: { $oid: ID(1) }, XP: 100000 }, { ItemType: '/Lotus/Powersuits/Test/Other', ItemId: { $oid: ID(2) }, XP: 899000 }],
    LongGuns: [{ ItemType: '/Lotus/Weapons/Test/Rifle', ItemId: { $oid: ID(3) }, XP: 0 }],
    DescentRewards: [{ Category: 'DM_COH_NORMAL', Expiry: stamp(MONDAY + WEEK), FloorClaimed: 3, PendingRewards: [] }, { Category: 'DM_COH_HARD', Expiry: stamp(MONDAY), FloorClaimed: 21, PendingRewards: [] }],
    CompletedSorties: ['SolNode1_' + ID(9)],
    PeriodicMissionCompletions: [{ tag: 'HardDaily1', date: stamp(MONDAY + 2 * DAY + HOUR) }, { tag: 'GetClem', date: stamp(MONDAY - 2 * DAY) }]
  });
  const since = {
    since: NOW - 5 * HOUR, lastAt: NOW - HOUR, missions: 4, won: 4,
    xp: { [ID(1)]: 5000, [ID(2)]: 5000, [ID(7)]: 300 },
    descent: [{ category: 'DM_COH_HARD', floor: 6, at: NOW - 2 * HOUR }, { category: 'DM_COH_NORMAL', floor: 2, at: NOW - 2 * HOUR }],
    sorties: [{ id: 'SolNode1_' + ID(9), at: NOW - 3 * HOUR }, { id: 'SolNode2_' + ID(9), at: NOW - 3 * HOUR }],
    periodic: [{ tag: 'HardDaily1', at: NOW - 4 * HOUR, cooldown: 86400 }, { tag: 'HardDaily2', at: NOW - 4 * HOUR, cooldown: 86400 }, { tag: 'GetClem', at: NOW - 4 * HOUR, cooldown: 604800 }]
  };

  T('EE.log over the copy: no readings leave the copy as it is', () => {
    const r = A.withEeLog(inv(), null);
    return r.inv.DescentRewards.length === 2 && r.applied.sorties === 0 && r.applied.periodic === 0 && r.applied.descent.length === 0;
  });
  T('EE.log over the copy: a Steel Path checkpoint this week makes this week\'s record when the copy only has an old one', () => {
    const r = A.withEeLog(inv(), since), d = r.inv.DescentRewards;
    const hard = d.filter(x => x.Category === 'DM_COH_HARD');
    return hard.length === 2 && hard.some(x => x.FloorClaimed === 21) && hard.some(x => x.FloorClaimed === 6 && Number(x.Expiry.$date.$numberLong) === MONDAY + WEEK)
      && r.applied.descent.some(x => x.category === 'DM_COH_HARD' && x.floor === 6 && x.from === 0);
  });
  T('EE.log over the copy: a lower checkpoint never lowers what the copy says (normal: copy 3, log 2)', () => {
    const r = A.withEeLog(inv(), since);
    return r.inv.DescentRewards.find(x => x.Category === 'DM_COH_NORMAL').FloorClaimed === 3 && !r.applied.descent.some(x => x.category === 'DM_COH_NORMAL');
  });
  T('EE.log over the copy: a higher checkpoint raises this week\'s record', () => {
    const s = Object.assign({}, since, { descent: [{ category: 'DM_COH_NORMAL', floor: 7, at: NOW - HOUR }] });
    const r = A.withEeLog(inv(), s);
    return r.inv.DescentRewards.find(x => x.Category === 'DM_COH_NORMAL').FloorClaimed === 7 && r.applied.descent[0].from === 3;
  });
  T('EE.log over the copy: sortie missions are added once, in the copy\'s own form', () => {
    const r = A.withEeLog(inv(), since);
    return r.inv.CompletedSorties.length === 2 && r.inv.CompletedSorties.includes('SolNode2_' + ID(9)) && r.applied.sorties === 1;
  });
  T('EE.log over the copy: a periodic mission the copy already has this period is not counted again; a new one is', () => {
    const r = A.withEeLog(inv(), since), p = r.inv.PeriodicMissionCompletions;
    const hd1 = p.filter(x => x.tag === 'HardDaily1');
    return hd1.length === 1 && Number(hd1[0].date.$date.$numberLong) === MONDAY + 2 * DAY + HOUR && p.some(x => x.tag === 'HardDaily2');
  });
  T('EE.log over the copy: a weekly mission from last week in the copy is replaced by this week\'s', () => {
    const r = A.withEeLog(inv(), since), clem = r.inv.PeriodicMissionCompletions.filter(x => x.tag === 'GetClem');
    return clem.length === 1 && Number(clem[0].date.$date.$numberLong) === NOW - 4 * HOUR && r.applied.periodic === 2;
  });
  T('EE.log over the copy: the original inventory is not changed', () => {
    const i = inv(); A.withEeLog(i, since);
    return i.DescentRewards.length === 2 && i.CompletedSorties.length === 1 && i.PeriodicMissionCompletions.length === 2;
  });
  T('EE.log over the copy: logged XP raises an item\'s XP up to its cap and says how much came from the log', () => {
    const acc = A.buildAccount(inv(), [], { eelog: since });
    const one = acc.arsenal.find(a => a.type === '/Lotus/Powersuits/Test/Test'), two = acc.arsenal.find(a => a.type === '/Lotus/Powersuits/Test/Other');
    const gun = acc.arsenal.find(a => a.type === '/Lotus/Weapons/Test/Rifle');
    return one.xp === 105000 && one.xpFromLog === 5000 && one.rank === 10 && two.xp === 900000 && two.xpFromLog === 1000 && two.rank === 30 && gun.xpFromLog === 0;
  });
  T('EE.log over the copy: without log readings the arsenal reads the copy as before', () => {
    const acc = A.buildAccount(inv(), []);
    return acc.arsenal.every(a => a.xpFromLog === 0) && acc.arsenal.find(a => a.type === '/Lotus/Powersuits/Test/Test').xp === 100000;
  });
  T('EE.log over the copy: the checklist sees the log\'s Descendia floor and incursions', () => {
    const acc = A.buildAccount(A.withEeLog(inv(), since).inv, []);
    const hard = acc.kairos.descent.find(d => d.category === 'DM_COH_HARD' && d.expiry === MONDAY + WEEK);
    const tags = acc.kairos.periodic.map(p => p.tag).sort().join(',');
    return hard && hard.floorClaimed === 6 && tags === 'GetClem,HardDaily1,HardDaily2';
  });
  // (2026-12-25) Things bought or traded since the copy, laid over it.
  T('since the copy: what was bought and traded changes the owned counts, never below none, and the copy itself stays as it is', () => {
    const A = PantheonAccount, MI = '/Lotus/Types/Items/MiscItems/', MOD = '/Lotus/Upgrades/Mods/Test/MadeMod';
    const ids = { 'Made Mod': MOD, 'Made Part': MI + 'MadePart' };
    const g = A.gainsSince([{ outcome: 'done', item: MI + 'MadeOre', name: '30 X Made Ore', match: { state: 'matched' }, count: 2 }, { outcome: 'done', item: MI + 'MadeDust', name: 'Made Dust' },
      { outcome: 'unconfirmed', item: MI + 'MadeOre', name: 'Made Ore' }, { outcome: 'done', name: 'Made Mod Pack' }, { outcome: 'done', name: 'Nobody Knows' }],
    [{ at: 1, gave: [{ name: 'Made Part', count: 5 }], got: [{ name: 'Made Mod', count: 1, rank: 3 }] }], { idOf: n => ids[n] || null });
    const inv = { MiscItems: [{ ItemType: MI + 'MadeOre', ItemCount: 10 }, { ItemType: MI + 'MadePart', ItemCount: 2 }], Upgrades: [] }, was = JSON.stringify(inv), r = A.withItems(inv, g.items);
    const n = id => (r.inv.MiscItems.find(e => e.ItemType === id) || { ItemCount: 0 }).ItemCount;
    return g.unmatched.join() === 'Nobody Knows' && JSON.stringify(inv) === was && n(MI + 'MadeOre') === 70 && n(MI + 'MadeDust') === 1 && n(MI + 'MadePart') === 0 && r.inv.Upgrades.length === 1 &&
      r.notes.get(MI + 'MadePart').change === -2 && r.notes.get(MI + 'MadeDust').atLeast && !r.notes.get(MI + 'MadeOre').atLeast && /60 more .* bought since/.test(A.sinceText(r.notes.get(MI + 'MadeOre'))) && A.sinceText(null) === '' &&
      A.withItems(null, []).notes.size === 0;
  });
})(window.PantheonTest);
