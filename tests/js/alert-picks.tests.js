// Tests for the player's own alerts (app/js/engine/alert-picks.js), over made-up picks, schedules, shops and a made-up
// world view.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('alert picks: ' + name, fn);
  const P = window.PantheonAlertPicks;
  const HOUR = 3600000, DAY = 86400000;
  const NOW = Date.UTC(2027, 0, 14, 12, 20), H0 = NOW - 20 * 60000, D0 = Date.UTC(2027, 0, 14), WEEK = PantheonTime.weekStart(NOW), NEXT = PantheonTime.nextWeekStart(NOW);
  const places = { SolNode106: { name: 'Alator (Mars)', mission: 'Interception' }, ClanNode22: { name: 'Seimeni (Ceres)', mission: 'Defense' }, SolNode5: { name: 'Madeup (Saturn)', mission: 'Survival' }, SolNode6: { name: 'Othermade (Mars)', mission: 'Spy' } };
  const schedule = {
    arbitrations: [{ from: H0, to: H0 + HOUR, node: 'SolNode5' }, { from: H0 + HOUR, to: H0 + 2 * HOUR, node: 'SolNode106' }, { from: H0 + 2 * HOUR, to: H0 + 3 * HOUR, node: 'ClanNode22' }],
    incursions: [{ from: D0, to: D0 + DAY, nodes: ['SolNode5', 'SolNode6'] }, { from: D0 + DAY, to: D0 + 2 * DAY, nodes: ['SolNode6', 'SolNode106'] }]
  };
  const ctx = more => Object.assign({ now: NOW, schedule: schedule, world: null, acrithis: null, node: c => places[c] || null }, more || {});
  const keys = list => list.map(e => e.key).join(' ');
  const shops = {
    SteelPath: { name: 'Teshin', wares: [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ name: 'Steel Ware ' + i, rotation: 'steelpath', rotIndex: i })) },
    MadeShop: { name: 'Made Shop', wares: ['Lamp A', 'Lamp B', 'Lamp C'].map((n, i) => ({ name: n, rotation: 'weekloop', rotAnchor: '2027-01-11', rotDays: 7, rotCount: 3, rotIndex: i })) },
    Baro: { name: 'Baro', wares: [{ name: 'Primed Madeup', rotation: 'baro', types: ['/Lotus/Upgrades/Mods/PrimedMadeup'] }, { name: 'Always There', types: ['/Lotus/Types/Always'] }] }
  };
  const src = { table: { shops: shops }, catalogue: [{ name: 'Gara Prime', id: '/Lotus/Powersuits/Glass/GaraPrime' }] };

  T('nothing picked, or rubbish for picks: nothing is needed and nothing comes up', () =>
    [null, undefined, {}, [], 'x', { arb: 5, items: 'x' }].every(p => !P.needs(p).any && P.upcoming(p, ctx()).length === 0) && P.upcoming({ arb: { tiers: ['S'] } }, null).length === 0);

  T('picks are cleaned: unknown tiers, leads, codes, ids and turns are left out, and a second item of the same name', () => {
    const c = P.clean({ lead: 7, phone: 'yes', arb: { tiers: ['S', 'Z', 'A'], nodes: ['SolNode5', '<b>', 'SolNode5'] }, items: [{ name: 'Lamp', ids: ['/Lotus/A', 'http://x', 3], turns: [{ shop: 'S', kind: 'steelpath', index: 9 }, { shop: 'S', kind: 'steelpath', index: 2 }] }, { name: 'LAMP' }, { name: '' }] });
    return c.lead === 10 && c.phone === false && c.pc === true && c.arb.tiers.join() === 'S,A' && c.arb.nodes.join() === 'SolNode5' && c.items.length === 1 && c.items[0].ids.join() === '/Lotus/A' && c.items[0].turns.length === 1 && JSON.stringify(P.clean(c)) === JSON.stringify(c);
  });

  T('an Arbitration by its tier, told the lead before it starts; missions narrow the tiers; a picked place always', () => {
    const s = P.upcoming({ lead: 15, arb: { tiers: ['S'] } }, ctx()), sa = { tiers: ['S', 'A'], missions: ['Defense'] };
    return s.length === 1 && s[0].from === H0 + HOUR && s[0].at === H0 + HOUR - 15 * 60000 && s[0].text === 'Arbitration: Interception at Alator (Mars), tier S' &&
      keys(P.upcoming({ arb: sa }, ctx())) === 'arb:' + (H0 + 2 * HOUR) &&
      keys(P.upcoming({ arb: { tiers: ['S'], missions: ['Defense'], nodes: ['SolNode5'] } }, ctx())) === 'arb:' + H0 &&
      P.upcoming({ arb: { missions: ['Defense'] } }, ctx()).length === 0 && !P.needs({ arb: { missions: ['Defense'] } }).any;
  });

  T('incursions: today\'s are on now, tomorrow\'s are told at the reset, only the picked missions named', () => {
    const l = P.upcoming({ incursions: ['Survival', 'Interception'] }, ctx());
    return l.length === 2 && l[0].text === 'Steel Path incursions: Survival at Madeup (Saturn)' && l[0].from === 0 && l[0].at === NOW && l[1].from === D0 + DAY && l[1].at === D0 + DAY && /Interception at Alator/.test(l[1].text) && !/Spy/.test(l[1].text);
  });

  T('the Steel Path Circuit\'s adapters by name, whatever their spacing; a week that is over is not told', () => {
    const w = to => ({ circuit: { from: WEEK, to: to, normal: ['Ash'], hard: ['CeramicDagger', 'Torid', 'DualToxocyst'] } });
    const l = P.upcoming({ circuit: ['Ceramic Dagger', 'Torid', 'Braton'] }, ctx({ world: w(NEXT) }));
    return l.length === 1 && l[0].text === 'Steel Path Circuit: Ceramic Dagger and Torid this week' && l[0].to === NEXT && P.upcoming({ circuit: ['Torid'] }, ctx({ world: w(NOW - 1) })).length === 0 && P.upcoming({ circuit: ['Ash'] }, ctx({ world: w(NEXT) })).length === 0;
  });

  T('Teshin\'s ware is told in its week, and within the day before it at the reset; not in the other weeks', () => {
    const i = PantheonShops.steelIndex(NOW), pick = k => ({ items: [P.itemPick('Steel Ware ' + (k % 8), src)] });
    const sunday = NEXT - 5 * HOUR, now = P.upcoming(pick(i), ctx()), soon = P.upcoming(pick(i + 1), ctx({ now: sunday }));
    return now.length === 1 && now[0].to === NEXT && now[0].from === 0 && P.upcoming(pick(i + 1), ctx()).length === 0 && P.upcoming(pick(i + 3), ctx({ now: sunday })).length === 0 &&
      soon.length === 1 && soon[0].from === NEXT && soon[0].at === NEXT && P.upcoming(pick(i + 1), ctx({ now: NEXT + HOUR }))[0].key === soon[0].key;
  });

  T('a shop\'s own loop, by its turn', () => {
    const at = PantheonShops.loopTurn('2027-01-11', 7, 3, NOW).index, name = n => 'Lamp ' + 'ABC'[n % 3];
    const l = P.upcoming({ items: [P.itemPick(name(at), src), P.itemPick(name(at + 1), src)] }, ctx());
    return l.length === 1 && l[0].text === 'Made Shop sells ' + name(at) && l[0].to === PantheonShops.loopTurn('2027-01-11', 7, 3, NOW).next;
  });

  T('Baro\'s wares while he is here, by any id the item has, once; not while he is on his way', () => {
    const item = P.itemPick('primed madeup', src), world = from => ({ trader: { node: 'EarthHUB', from: from, to: NOW + DAY, items: ['/Lotus/StoreItems/Upgrades/Mods/PrimedMadeup'] } });
    const l = P.upcoming({ items: [item] }, ctx({ world: world(NOW - HOUR) }));
    return item.name === 'Primed Madeup' && item.ids.length === 1 && l.length === 1 && l[0].kind === 'baro' && l[0].to === NOW + DAY && P.upcoming({ items: [item] }, ctx({ world: world(NOW + HOUR) })).length === 0;
  });

  T('an item is made ready from the shops and the game data; one no shop or data knows gives none; the search lists wares first', () => {
    const g = P.itemPick('Gara Prime', src), s = P.search('lamp', src, 2);
    return g.ids.join() === '/Lotus/Powersuits/Glass/GaraPrime' && P.itemPick('No Such Thing', src) === null && P.itemPick('', src) === null && P.itemPick('x', null) === null &&
      s.map(x => x.name).join() === 'Lamp A,Lamp B' && s[0].shops.join() === 'Made Shop' && P.search('l', src).length === 0 && P.search('gara', src)[0].name === 'Gara Prime' && P.search('always', src).length === 0;
  });

  T('every key is one the helper keeps, and the list is in the order of telling', () => {
    const l = P.upcoming({ arb: { tiers: P.TIERS }, incursions: ['Spy'], items: [P.itemPick('Steel Ware ' + PantheonShops.steelIndex(NOW), src)] }, ctx());
    return l.length === 6 && l.every(e => /^[A-Za-z0-9:_\/.-]{3,300}$/.test(e.key)) && l.every((e, i) => !i || l[i - 1].at <= e.at);
  });

  T('radio lines: only picks that are one are kept, and nothing is worked out for them here', () => {
    const p = P.clean({ lines: ['topic:can-extract', 'who:Tolvenar Hunra', 'who:Tolvenar Hunra', 'nonsense', 'topic:<b>', 7] });
    return p.lines.join() === 'topic:can-extract,who:Tolvenar Hunra' && P.needs(p).any === false && P.upcoming(p, ctx()).length === 0 && P.clean(null).lines.length === 0;
  });

  T('the section: nothing picked says so; a picked tier is ticked; a helper without alerts is not asked again', () => {
    if (typeof alertsSection !== 'function') return false;
    const kept = alertsState, own = {};
    // What main.js gives the page, where this test page has none of it.
    const need = { gameFiles: null, catalogue: [], plainDetails: (k, s, ...kids) => el('details', {}, el('summary', {}, s), ...kids), plainStatus: m => (m ? el('p', {}, m.text || m) : null) };
    try {
      for (const k of Object.keys(need)) if (window[k] === undefined) { own[k] = true; window[k] = need[k]; }
      alertsState = false; const none = alertsSection(() => null).textContent;
      alertsState = { picks: P.clean({}), next: [], recent: [] }; const quiet = alertsSection(() => null).textContent;
      alertsState = { picks: P.clean({ arb: { tiers: ['S'] } }), next: [{ key: 'arb:1', kind: 'arbitration', text: 'Arbitration: Madeup', from: Date.now() + HOUR, to: Date.now() + 2 * HOUR }], recent: [], listAt: 1 };
      const box = alertsSection(() => null);
      return /could not be read/.test(none) && /stays quiet/.test(quiet) && /Coming up for you/.test(box.textContent) && /Arbitration: Madeup/.test(box.textContent) && [...box.querySelectorAll('input[type=checkbox]')].filter(c => c.checked).length === 2;
    } finally { alertsState = kept; for (const k of Object.keys(own)) delete window[k]; }
  });
})(window.PantheonTest);
