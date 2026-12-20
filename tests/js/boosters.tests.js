// Tests for active boosters (app/js/engine/boosters.js), over a made-up world view and made-up boosters of the
// player's own.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('boosters: ' + name, fn);
  const B = window.PantheonBoosters;
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const NOW = 1800000000000;
  // A double-affinity weekend that is on, a credit event that ended, a resource event that has not begun, an event
  // with a code Pantheon has no words for and no end time, and an entry that is not a booster at all.
  const world = { boosters: [
    { type: 'GAMEPLAY_KILL_XP_AMOUNT', value: 2, from: NOW - DAY, to: NOW + 2 * DAY },
    { type: 'GAMEPLAY_MONEY_REWARD_AMOUNT', value: 2, from: NOW - 3 * DAY, to: NOW - HOUR },
    { type: 'GAMEPLAY_PICKUP_AMOUNT', value: 3, from: NOW + HOUR, to: NOW + DAY },
    { type: 'GAMEPLAY_SOMETHING_NEW', value: 1.5, from: 0, to: 0 },
    { value: 2, from: 0, to: NOW + DAY }
  ] };

  T('an event booster is on only between its start and its end; an unknown code still shows, in plain words', () => {
    const got = B.fromWorld(world, NOW);
    return got.length === 2 && got[0].name === 'Double affinity' && got[0].kind === 'affinity' && got[0].source === 'event' && got[0].left === 2 * DAY &&
      /AffinityBooster3DayStoreItem$/.test(got[0].picture) && got[1].name === 'x1.5 something new' && got[1].left === null && got[1].picture === null && got[1].short === 'Ev' &&
      B.fromWorld(world, NOW + HOUR)[1].name === 'Triple resources picked up' && B.fromWorld(null, NOW).length === 0 && B.fromWorld({}, NOW).length === 0;
  });

  T('a booster of your own is added for a length, a second of the same kind adds its time, and another kind stands beside it', () => {
    const one = B.add([], 'credit', 3 * DAY, NOW);
    const two = B.add(one, 'credit', DAY, NOW + HOUR);
    const three = B.add(two, 'affinity', 90 * MIN, NOW + HOUR);
    return one.length === 1 && one[0].kind === 'credit' && one[0].from === NOW && one[0].to === NOW + 3 * DAY &&
      two.length === 1 && two[0].from === NOW && two[0].to === NOW + 4 * DAY &&
      three.length === 2 && three[0].kind === 'affinity' && three[0].to === NOW + HOUR + 90 * MIN && three[1].kind === 'credit' &&
      B.add(one, 'nonsense', DAY, NOW) === null && B.add(one, 'credit', 0, NOW) === null && B.add(one, 'credit', 500 * DAY, NOW) === null &&
      B.remove(three, 'credit', NOW + HOUR).length === 1 && B.remove(three, 'credit', NOW + HOUR)[0].kind === 'affinity';
  });

  T('a booster that has run out is dropped, and so is anything stored that is not a booster', () => {
    const stored = [{ kind: 'credit', from: NOW, to: NOW + DAY }, { kind: 'affinity', from: NOW, to: NOW + HOUR }, { kind: 'evil', from: NOW, to: NOW + DAY },
      { kind: 'resource', from: NOW + DAY, to: NOW }, { kind: 'modChance', from: 'x', to: NOW + DAY }, null, 'text', { kind: 'credit', from: NOW, to: NOW + 2 * HOUR }];
    const early = B.clean(stored, NOW), late = B.clean(stored, NOW + HOUR), gone = B.clean(stored, NOW + DAY);
    return early.length === 2 && early[0].kind === 'affinity' && early[1].kind === 'credit' && early[1].to === NOW + DAY &&
      late.length === 1 && late[0].kind === 'credit' && gone.length === 0 && B.clean('nothing', NOW).length === 0 && B.clean(null, NOW).length === 0 &&
      B.stale(stored, NOW) === true && B.stale(early, NOW) === false && B.stale(early, NOW + HOUR) === true && B.stale([], NOW) === false;
  });

  T('events and your own are one list, the one ending first on top, each saying where it comes from', () => {
    const own = B.add(B.add([], 'resource', 3 * HOUR, NOW), 'modChance', 5 * DAY, NOW);
    const all = B.active(world, own, NOW), s = B.summary(all);
    return all.map(r => r.source + ':' + (r.kind || r.code)).join(',') === 'own:resource,event:affinity,own:modChance,event:GAMEPLAY_SOMETHING_NEW' &&
      all[0].name === 'Resource Booster' && all[0].gives === 'Double resources picked up' && all[0].left === 3 * HOUR && all[1].gives === 'An event: on for everyone' &&
      s.count === 4 && s.events === 2 && s.own === 2 && s.first.kind === 'resource' && s.text === '4 boosters running, the first ends in 3 h 00 min' &&
      B.summary(B.active(null, own, NOW + 4 * HOUR)).text === '1 booster running, 4 d 20 h left' && B.summary(B.active(null, [], NOW)).text === 'No boosters running' && B.summary([]).count === 0;
  });

  T('the time left reads in days, hours, minutes or seconds; a typed length is minutes, hours or days', () => {
    return B.leftText(12 * DAY + 4 * HOUR + 5 * MIN) === '12 d 4 h' && B.leftText(3 * HOUR + 12 * MIN) === '3 h 12 min' && B.leftText(12 * MIN + 5000) === '12 min 05 s' && B.leftText(45000) === '45 s' &&
      B.leftText(500) === '1 s' && B.leftText(0) === 'ended' && B.leftText(-5) === 'ended' && B.leftText(null) === '' &&
      B.lengthMs('3', 'days') === 3 * DAY && B.lengthMs('1,5', 'hours') === 90 * MIN && B.lengthMs(45, 'minutes') === 45 * MIN &&
      B.lengthMs('', 'days') === 0 && B.lengthMs('-2', 'days') === 0 && B.lengthMs('abc', 'hours') === 0 && B.lengthMs('3', 'weeks') === 0 && B.lengthMs('999', 'days') === 0;
  });

  T('the next change is the nearest end of a running booster or start of a listed event', () => {
    const own = B.add([], 'credit', 30 * MIN, NOW);
    return B.nextChange(world, own, NOW) === NOW + 30 * MIN && B.nextChange(world, [], NOW) === NOW + HOUR && B.nextChange(world, [], NOW + HOUR) === NOW + DAY &&
      B.nextChange(null, [], NOW) === 0 && B.kindOfCode('GAMEPLAY_MONEY_PICKUP_AMOUNT').id === 'credit' && B.kindOfCode('GAMEPLAY_PICKUP_RATE').id === 'resourceChance' && B.kind('nope') === null && B.KINDS.length === 5;
  });

  // (s57) The account copy's own boosters and Relay blessings, as buildAccount gives them: { type, to (unix ms) }, one
  // entry per kind, kept after it has run out (made up; the shape as read on a real account, 2026-12-04).
  const P = '/Lotus/Types/Boosters/';
  const mine = [{ type: P + 'AffinityBooster', to: NOW + 2 * DAY }, { type: P + 'CreditBooster', to: NOW - HOUR }, { type: P + 'ResourceAmountBooster', to: NOW + 5 * HOUR },
    { type: P + 'DamageBlessing', to: NOW + 2 * HOUR }, { type: P + 'NarinBlessing', to: NOW + 3 * HOUR }, { type: P + 'ShieldBlessing', to: NOW - MIN },
    { type: P + 'MadeUpNewBlessing', to: NOW + HOUR }, { type: '/Lotus/Types/Items/MiscItems/Forma', to: NOW + DAY }, null, { type: P + 'ModDropChanceBooster', to: 0 }];
  T('the account\'s boosters and blessings: only running ones, each with the game\'s symbol, what it gives and how it works; an unknown one in plain words', () => {
    const got = B.fromAccount(mine, NOW), by = id => got.find(r => r.code === P + id);
    const aff = by('AffinityBooster'), dmg = by('DamageBlessing'), narin = by('NarinBlessing'), odd = by('MadeUpNewBlessing');
    return got.length === 5 && aff.source === 'account' && !aff.blessing && aff.kind === 'affinity' && aff.icon === '/img/core/booster-affinity.png' && aff.left === 2 * DAY && /kills, pickups and mission rewards/.test(aff.how) &&
      dmg.blessing && dmg.name === 'Damage Blessing' && dmg.gives === '25% more damage' && dmg.icon === '/img/core/blessing-damage.png' && dmg.value === 1.25 &&
      narin.name === 'Iceblade of Narin Blessing' && /Yuvan Peak/.test(narin.how) && narin.icon === '/img/core/blessing-narin.png' &&
      odd.blessing && odd.name === 'Made Up New Blessing' && odd.icon === null && odd.short === 'Bl' &&
      !by('CreditBooster') && !by('ShieldBlessing') && !by('ModDropChanceBooster') && B.fromAccount(null, NOW).length === 0 &&
      B.BLESSINGS.length === 7 && B.KINDS.every(k => /^\/img\/core\/booster-[a-z]+\.png$/.test(k.icon) && k.how) && B.BLESSINGS.every(k => /^\/img\/core\/blessing-[a-z]+\.png$/.test(k.icon) && k.how);
  });
  T('one list with the account\'s: a booster entered by hand gives way to the account\'s same kind running as long, else stays; the summary counts blessings apart', () => {
    const own = B.add(B.add([], 'affinity', DAY, NOW), 'resource', 9 * HOUR, NOW);   // affinity: the account's runs longer; resource: the hand-entered one does
    const all = B.active(null, own, NOW, mine), s = B.summary(all);
    const sources = all.map(r => r.source + ':' + (r.kind || r.code.replace(P, ''))).join(',');
    return sources === 'account:MadeUpNewBlessing,account:damage,account:narin,account:resource,own:resource,account:affinity' &&
      s.count === 6 && s.blessings === 3 && s.text === '3 boosters and 3 blessings running, the first ends in 1 h 00 min' &&
      B.summary(B.active(null, [], NOW, [{ type: P + 'HealthBlessing', to: NOW + HOUR }])).text === '1 blessing running, 1 h 00 min left' &&
      B.nextChange(null, [], NOW, mine) === NOW + HOUR && B.active(world, [], NOW).length === 2;
  });
  T('a mission\'s boosters (s57): the account\'s, an event and one entered by hand, named with their symbols; part of the mission marked; none, and not judged', () => {
    const b = B.missionBoosts({ known: true, list: [{ source: 'account', type: P + 'AffinityBooster', whole: true }, { source: 'account', type: P + 'DamageBlessing', whole: false },
      { source: 'event', type: 'GAMEPLAY_PICKUP_AMOUNT', value: 2, whole: true }, { source: 'own', type: 'affinity', whole: true }, { source: 'own', type: 'nonsense' }] });
    return b.rows.length === 3 && b.rows[0].name === 'Affinity Booster' && b.rows[0].icon === '/img/core/booster-affinity.png' &&
      b.rows[1].name === 'Damage Blessing' && b.rows[1].blessing && !b.rows[1].whole && b.rows[2].name === 'Double resources picked up (event)' && b.rows[2].icon === '/img/core/booster-resource.png' &&
      b.text === 'Boosted: Affinity Booster, Damage Blessing (part of the mission), Double resources picked up (event)' &&
      B.missionBoosts({ known: true, list: [] }).none === true && B.missionBoosts({ known: false, list: [] }) === null && B.missionBoosts(undefined) === null;
  });
})(window.PantheonTest);
