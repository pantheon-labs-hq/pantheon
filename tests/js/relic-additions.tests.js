// Tests for the void relics screen's recent additions, tile facts, filters and sorts (app/js/engine/relics.js, s59),
// over a made-up catalogue, history and log.
'use strict';

(function (T) {
  const R = window.PantheonRelics;
  const rw = (name, rarity) => ({ rewardName: '/X/' + name.replace(/ /g, ''), rarity });
  const rows = {
    '/P/RelA': { name: 'Lith A1 Relic', category: 'Relic', entry: { vaulted: true, relicRewards: [rw('Test Prime Chassis Blueprint', 'RARE'), rw('Forma Blueprint', 'COMMON'), rw('Other Prime Barrel', 'UNCOMMON')] } },
    '/P/RelB': { name: 'Meso B2 Relic', category: 'Relic', entry: { relicRewards: [rw('Other Prime Stock', 'RARE'), rw('Forma Blueprint', 'COMMON')] } },
    '/P/RelC': { name: 'Neo C3 Relic', category: 'Relic', entry: { relicRewards: [rw('Forma Blueprint', 'COMMON')] } },
    '/X/TestPrimeChassisBlueprint': { id: '/X/TestPrimeChassisBlueprint', name: 'Test Prime Chassis Blueprint', entry: { primeSellingPrice: 100 } },
    '/X/OtherPrimeBarrel': { id: '/X/OtherPrimeBarrel', name: 'Other Prime Barrel', entry: { primeSellingPrice: 45 } },
    '/X/OtherPrimeStock': { id: '/X/OtherPrimeStock', name: 'Other Prime Stock', entry: { primeSellingPrice: 65 } },
    '/X/FormaBlueprint': { id: '/X/FormaBlueprint', name: 'Forma Blueprint' }
  };
  const row = id => rows[id] || null;
  const pack = '/Lotus/StoreItems/Types/BoosterPacks/RandomSyndicateProjectionPack';
  const ch = (pairs) => { const c = {}; for (const [id, a, b] of pairs) c['MiscItems|' + id] = [a, b]; return c; };
  const history = [
    { at: 1000, sourceTime: 1000, first: true, changes: ch([['/P/RelA', null, 5]]) },
    { at: 2000, sourceTime: 2000, changes: ch([['/P/RelA', 5, 6], ['/P/RelB', 1, 2], [R.AYA, 10, 11]]) },
    { at: 3000, sourceTime: 3000, changes: ch([['/P/RelC', 0, 2], ['/P/RelA', 6, 5]]) },
    { at: 4000, sourceTime: 4000, changes: ch([['/P/RelB', 2, 4]]) },
    { at: 5000, sourceTime: 5000, changes: ch([['/X/OtherPrimeStock', 0, 1]]) }
  ];
  const play = { purchases: [{ at: 1500, item: pack, via: '/Lotus/Syndicates/RedVeilManifest', outcome: 'done', count: 1 },
    { at: 3500, item: pack, outcome: 'done', count: 1 }],
    sessions: [{ startedAt: 500, activities: [{ kind: 'mission', startedAt: 2500, endedAt: 2900 }, { kind: 'mission', startedAt: 3600, endedAt: 3700 }, { kind: 'hub', startedAt: 1200, endedAt: 1300 }], trades: [] }] };
  const b = R.additions(history, play, { row });

  T('relic additions: each copy\'s new relics and Aya, newest first; the first copy and non-relics are no addition', () =>
    b.length === 3 && b[0].at === 4000 && b[2].at === 2000 && b[2].relicCount === 2 && b[2].aya === 1 && b[1].relics.length === 1 && b[1].relics[0].id === '/P/RelC');
  T('relic additions: where they came from by what the log saw in the window (a hub visit is no mission)', () =>
    b[2].source === 'vendor' && b[1].source === 'mission' && b[0].source === 'mixed');
  T('relic additions: a pack is three cards, each a relic or Aya: every card accounted for', () =>
    b[2].packs === 1 && b[2].cards === 3 && b[2].complete === true && b[1].complete === null);
  T('relic additions: with no log, the source is not known', () => R.additions(history, null, { row }).every(x => x.source === 'unknown'));
  // (2026-12-19) /api/eelog sends a session's `stays` for its `activities` and `missions`: each place (with no places,
  // each mission) but the hubs, its startedAt, endedAt and outcomeAt (the helper's Get-PantheonEeSessionLight). The
  // batches are the same; an empty list of places is still no mission.
  T('relic additions: the sessions as /api/eelog sends them (stays for places and missions) give the very same batches', () => {
    const stay = a => ({ startedAt: a.startedAt === undefined ? null : a.startedAt, endedAt: a.endedAt === undefined ? null : a.endedAt, outcomeAt: a.outcomeAt === undefined ? null : a.outcomeAt });
    const light = s => { const o = Object.assign({}, s); delete o.activities; delete o.missions; const from = s.activities != null ? s.activities : (s.missions != null ? s.missions : null);
      o.stays = from == null ? null : from.filter(a => a && a.kind !== 'hub').map(stay); return o; };
    const plays = [play,
      { purchases: play.purchases, sessions: [{ startedAt: 500, activities: null, missions: [{ startedAt: 3600, endedAt: 3700 }], trades: [] }] },
      { purchases: play.purchases, sessions: [{ startedAt: 500, activities: [], missions: [{ startedAt: 3600, endedAt: 3700 }], trades: [] }] },
      { purchases: play.purchases, sessions: [{ startedAt: 500, activities: [null, { kind: 'relay', startedAt: 2500, outcomeAt: 2950 }, { kind: 'mission', startedAt: 0 }], trades: [] }] },
      { purchases: play.purchases, sessions: [{ startedAt: 500, missions: [{ kind: 'hub', startedAt: 2500, endedAt: 2600 }, { startedAt: 3600, endedAt: 3700 }], trades: [] }, { startedAt: 400, trades: [] }] }];
    return plays.every(p => JSON.stringify(R.additions(history, p, { row })) === JSON.stringify(R.additions(history, { purchases: p.purchases, sessions: p.sessions.map(light) }, { row })));
  });
  T('relic additions: new counts since "seen", and only from some sources', () => {
    const all = R.newCounts(b, 1500), vendor = R.newCounts(b, 1500, ['vendor']), late = R.newCounts(b, 3000);
    return all.get('/P/RelB').count === 3 && all.get('/P/RelA').count === 1 && vendor.get('/P/RelB').count === 1 && !vendor.has('/P/RelC') && !late.has('/P/RelA') && late.get('/P/RelB').count === 2;
  });

  const account = { resources: [{ type: '/P/RelA', count: 6 }, { type: '/P/RelB', count: 4 }, { type: '/P/RelC', count: 2 }, { type: '/X/OtherPrimeBarrel', count: 1 }] };
  const tiles = () => R.enrich(R.tiles(account, { row, relicIds: Object.keys(rows).filter(k => k.startsWith('/P/')) }).tiles,
    { row, owned: id => ((account.resources.find(x => x.type === id) || {}).count || 0), mastered: new Set(['Other Prime']), onSale: new Set(['Meso B2 Relic']), added: R.newCounts(b, 1500) });
  const tile = (list, id) => list.find(t => t.id === id);

  T('relic tiles: rewards, sets, still-needed (owned none, not mastered), Ducats, vaulted and new', () => {
    const t = tiles(), a = tile(t, '/P/RelA'), bb = tile(t, '/P/RelB');
    return R.setOf('Citrine Prime Chassis Blueprint') === 'Citrine Prime' && R.setOf('Forma Blueprint') === null &&
      a.sets.slice().sort().join() === 'Other Prime,Test Prime' && a.needed === 1 && a.neededNames[0] === 'Test Prime Chassis Blueprint' && bb.needed === 0 &&
      a.rareDucats === 100 && a.ducats === 7 && a.vaulted === true && bb.vaulted === false && bb.added === 3 && a.added === 1;
  });
  T('relic view: search by a reward\'s name, every word', () => {
    const t = tiles(); const v = R.view(t, { words: 'other stock' }), w = R.view(t, { words: 'forma' });
    return v.length === 1 && v[0].id === '/P/RelB' && w.length === 3;
  });
  T('relic view: filters combine (vaulted, set, needed, owned bounds, new from vendors, refinement)', () => {
    const t = tiles();
    return R.view(t, { vaulted: 'vaulted' }).length === 1 && R.view(t, { vaulted: 'available' }).length === 2 &&
      R.view(t, { set: 'Other Prime' }).length === 2 && R.view(t, { needed: true }).map(x => x.id).join() === '/P/RelA' &&
      R.view(t, { minCount: 3, maxCount: 5 }).map(x => x.id).join() === '/P/RelB' &&
      R.view(t, { added: 'vendor' }).map(x => x.id).sort().join() === '/P/RelA,/P/RelB' && R.view(t, { added: 'mission' }).map(x => x.id).sort().join() === '/P/RelC' &&
      R.view(t, { refinements: ['Radiant'] }).length === 0 && R.view(t, { set: 'Other Prime', vaulted: 'available' }).map(x => x.id).join() === '/P/RelB';
  });
  T('relic view: new sorts (recently added, still needed, Ducats, era)', () => {
    const t = tiles(), ids = s => R.view(t, { sort: s }).map(x => x.id).join();
    return ids('added') === '/P/RelB,/P/RelC,/P/RelA' && ids('needed').startsWith('/P/RelA') && ids('rareDucats') === '/P/RelA,/P/RelB,/P/RelC' && ids('era') === '/P/RelA,/P/RelB,/P/RelC';
  });
})(window.PantheonTest);
