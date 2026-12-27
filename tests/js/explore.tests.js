// Tests for the mission explorer (app/js/engine/explore.js) over made-up ledger records.
'use strict';

(function (T) {
  const X = window.PantheonExplore;
  const H = 3600000, D = 86400000;
  const now = new Date(2026, 10, 23, 12, 0, 0).getTime();   // local noon, 23 Nov 2026
  const used = (frame, gun, fx, gx) => [{ slot: 'SUIT_SLOT', itemId: frame, xp: fx }, { slot: 'LONG_GUN_SLOT', itemId: gun, xp: gx }, { slot: 'SPECIAL_A_SLOT', itemId: 'exalted', xp: fx }];
  const kuva = 'MiscItems|/Lotus/Types/Items/MiscItems/Kuva';
  const rec = o => Object.assign({ outcome: 'succeeded', squadMax: 1, steelPath: false, variant: 'normal', sessionStartedAt: now - 5 * H, used: [], usage: {} }, o);
  const ms = [
    rec({ id: 'a', startedAt: now - 1 * H, durationMs: 10 * 60000, node: 'SolNode1', missionType: 'MT_CAPTURE', faction: 'FC_CORPUS', variant: 'nightmare', creditsReward: 3600,
      used: used('nova', 'felarx', 79668, 11480), usage: { abilityOnly: 68188, weaponKills: { felarx: 4446 } }, confidence: 'full', changes: { [kuva]: [100, 400], 'cur:RegularCredits': [0, 12500] },
      loadout: { preset: { name: '14. NOVA' }, matchesUsed: true } }),
    rec({ id: 'b', startedAt: now - 2 * H, durationMs: 5 * 60000, node: 'SolNode63', missionType: 'MT_CAPTURE', faction: 'Grineer', steelPath: true, creditsReward: 2200, squadMax: 2,
      used: used('excal', 'daikyu', 3812, 0), usage: { abilityOnly: 3812, weaponKills: { daikyu: 0 } }, confidence: 'full', changes: { [kuva]: [400, 500] },
      loadout: { preset: { name: '03. EXCALIBUR' }, matchesUsed: true } }),
    rec({ id: 'c', startedAt: now - 3 * H, durationMs: 30 * 60000, node: 'SolNode177', missionType: 'MT_ARTIFACT', faction: 'Grineer', alert: { tag: 'LotusGift' }, variant: 'alert', outcome: 'failed',
      used: used('excal', 'daikyu', 51003, 21875), usage: { abilityOnly: 14782, weaponKills: { daikyu: 8546 } }, confidence: 'shared-window', changes: { [kuva]: [0, 200000] } }),
    rec({ id: 'd', startedAt: now - 9 * D, durationMs: 20 * 60000, node: 'SolNode1', missionType: 'MT_CAPTURE', creditsReward: 1000, sessionStartedAt: now - 9 * D - H, confidence: 'no-snapshot' })
  ];
  const ctx = { nodeOf: m => ({ SolNode1: { name: 'Galatea', planet: 'Neptune' }, SolNode63: { name: 'Mantle', planet: 'Earth' }, SolNode177: { name: 'Kappa', planet: 'Sedna' } })[m.node] || null,
    itemName: id => ({ nova: 'Nova', excal: 'Excalibur Umbra', felarx: 'Felarx', daikyu: 'Daikyu' })[id] || null };

  T('explore: with no group, one row over every mission; the period cuts by start time', () => {
    const all = X.explore(ms, {}, ctx, now), week = X.explore(ms, { period: '7' }, ctx, now);
    return all.total === 4 && all.rows.length === 1 && all.rows[0].label === 'All missions' && all.rows[0].count === 4 && week.total === 3 &&
      all.rows[0].timeMs === 65 * 60000 && all.rows[0].succeeded === 3 && all.rows[0].credits === 6800;
  });
  T('explore: group by node names the node; time, fastest, slowest, success and credits per hour per group', () => {
    const r = X.explore(ms, { groupBy: 'node' }, ctx, now).rows;
    const gal = r.find(x => x.key === 'SolNode1');
    return r.length === 3 && r[0].key === 'SolNode1' && gal.label === 'Galatea (Neptune)' && gal.count === 2 && gal.bestMs === 10 * 60000 && gal.worstMs === 20 * 60000 &&
      gal.avgMs === 15 * 60000 && gal.creditsPerHour === Math.round(4600 / (30 * 60000) * H) && r.find(x => x.key === 'SolNode177').successRate === 0 && r.find(x => x.key === 'SolNode177').bestMs === null;
  });
  T('explore: filters by field (is / is not) and by number (at least / at most), together', () => {
    const corp = X.explore(ms, { filters: [{ field: 'faction', op: 'is', value: 'Corpus' }] }, ctx, now).total;
    const notCap = X.explore(ms, { filters: [{ field: 'type', op: 'isnot', value: 'MT_CAPTURE' }] }, ctx, now).total;
    const long = X.explore(ms, { filters: [{ field: 'minutes', op: 'atleast', value: '15' }, { field: 'outcome', op: 'is', value: 'succeeded' }] }, ctx, now).total;
    const squad = X.explore(ms, { filters: [{ field: 'squadSize', op: 'atleast', value: '2' }] }, ctx, now).total;
    return corp === 1 && notCap === 1 && long === 1 && squad === 1;
  });
  T('explore: a reward per hour rests only on missions with their own snapshots', () => {
    const r = X.explore(ms, { groupBy: 'type', rewardKey: kuva, sortBy: 'rewardPerHour' }, ctx, now).rows;
    const cap = r.find(x => x.key === 'MT_CAPTURE'), art = r.find(x => x.key === 'MT_ARTIFACT');
    return r[0].key === 'MT_CAPTURE' && cap.rewardMissions === 2 && cap.rewardTotal === 400 && cap.rewardPerHour === Math.round(400 / (15 * 60000) * H) &&
      art.rewardMissions === 0 && art.rewardPerHour === null && cap.snapshots.full === 2 && cap.snapshots.none === 1;
  });
  T('explore: group by item counts a mission once per item used (exalted left out) with that item\'s XP only', () => {
    const r = X.explore(ms, { groupBy: 'item', sortBy: 'ownXp' }, ctx, now).rows;
    const ex = r.find(x => x.key === 'excal'), dk = r.find(x => x.key === 'daikyu');
    return r[0].key === 'nova' && r[0].ownXp === 68188 && ex.count === 2 && ex.ownXp === 3812 + 14782 && ex.xp === 3812 + 51003 && dk.ownXp === 8546 && dk.label === 'Daikyu' &&
      !r.some(x => x.key === 'exalted') && r.find(x => x.key === 'unknown').count === 1;
  });
  T('explore: mode, squad, preset, day, hour and length groups', () => {
    const v = f => X.valuesOf(ms, f, ctx).map(x => x.value);
    return v('mode').sort().join(',') === 'Alert,Nightmare,Normal,Steel Path' && v('squad').sort().join(',') === 'Solo,Squad of 2' &&
      v('preset').sort().join(',') === '03. EXCALIBUR,14. NOVA,unknown' && v('day').length === 2 && v('day')[0] === X.dayOf(now) &&
      v('length').sort().join(',') === '10–20 min,20–40 min,5–10 min' && X.weekOf(now) === '2026-W48' && v('hour').length === 4;
  });
  T('explore: sort by any measure either way, or by name', () => {
    const asc = X.explore(ms, { groupBy: 'node', sortBy: 'timeMs', desc: false }, ctx, now).rows.map(r => r.key).join(',');
    const byName = X.explore(ms, { groupBy: 'day', sortBy: 'key', desc: true }, ctx, now).rows.map(r => r.key);
    return asc === 'SolNode63,SolNode1,SolNode177' && byName[0] > byName[1];   // a tie (30 min each) goes to more missions
  });
  T('explore: reward keys offered from own-snapshot missions; a view is cleaned to known fields', () => {
    const k = X.rewardKeys(ms);
    const c = X.cleanSpec({ period: '999', groupBy: 'evil', sortBy: 'drop', desc: 0, rewardKey: kuva, filters: [{ field: 'node', op: 'is', value: 'SolNode1' }, { field: 'x', op: 'is', value: 1 }, { field: 'type', op: 'like', value: 1 }] });
    return k[0].key === kuva && k[0].missions === 2 && k.length === 2 && c.period === 'all' && c.groupBy === '' && c.sortBy === 'count' && c.desc === true && c.filters.length === 1 && c.rewardKey === kuva &&
      X.BUILT_IN.every(b => JSON.stringify(X.cleanSpec(b.spec)) === JSON.stringify(Object.assign({}, b.spec, { filters: b.spec.filters })));
  });
  T('explore: a mission with no Steel Path answer (its start was not read) is "Not known", not "Normal"; an alert stays an alert (2026-12-15)', () => {
    const some = [rec({ id: 'n1', startedAt: now - H, steelPath: null }), rec({ id: 'n2', startedAt: now - H }), rec({ id: 'n3', startedAt: now - H, steelPath: null, variant: 'alert' }),
      rec({ id: 'n4', startedAt: now - H, steelPath: undefined }), rec({ id: 'n5', startedAt: now - H, steelPath: true })];
    const got = X.valuesOf(some, 'mode', ctx);
    return got.map(x => x.value).sort().join(',') === 'Alert,Normal,Not known,Steel Path' && got.find(x => x.value === 'Not known').count === 2;
  });
  T('explore: a planet the game once wrote all in capitals is one group with its missions of today ("FORNAX" and "Fornax"), by its own name and by the star chart, and a view saved with the old spelling still finds them; other names are left as they are (2026-12-15)', () => {
    const some = [rec({ id: 'p1', startedAt: now - H, node: 'MadeUpRoad1', name: 'A to B', planet: 'FORNAX' }), rec({ id: 'p2', startedAt: now - H, node: 'MadeUpRoad2', name: 'B to A', planet: 'Fornax' }),
      rec({ id: 'p3', startedAt: now - H, node: 'SolNode1' }), rec({ id: 'p4', startedAt: now - H, node: 'MadeUpRoad3', name: 'C', planet: 'Lua' }), rec({ id: 'p5', startedAt: now - H })];
    const loose = { nodeOf: m => (m.node === 'SolNode1' ? { name: 'Galatea', planet: 'NEPTUNE' } : (m.name && m.planet ? { name: m.name, planet: m.planet } : null)) };
    const got = X.valuesOf(some, 'planet', loose);
    const byNode = X.explore(some, { groupBy: 'node' }, loose, now).rows;
    return got.map(x => x.value + ' ' + x.count).sort().join(',') === 'Fornax 2,Lua 1,Neptune 1,unknown 1' &&
      byNode.find(r => r.key === 'MadeUpRoad1').label === 'A to B (Fornax)' && byNode.find(r => r.key === 'SolNode1').label === 'Galatea (Neptune)' &&
      ['FORNAX', 'Fornax'].every(old => X.applyFilters(some, { filters: [{ field: 'planet', op: 'is', value: old }] }, loose, now).map(m => m.id).join(',') === 'p1,p2' &&
        X.applyFilters(some, { filters: [{ field: 'planet', op: 'isnot', value: old }] }, loose, now).map(m => m.id).join(',') === 'p3,p4,p5') &&
      X.planetName('KUVA FORTRESS') === 'Kuva Fortress' && X.planetName('DARK REFRACTORY, DEIMOS') === 'Dark Refractory, Deimos' && X.planetName('H\u00D6LLVANIA') === 'H\u00F6llvania' &&
      X.planetName('Kuva Fortress') === 'Kuva Fortress' && X.planetName('Io') === 'Io' && X.planetName('') === '' && X.planetName(undefined) === undefined && X.planetName(null) === null;
  });
  // (2026-12-25) Your kills and downs.
  T('explore: kills and downs come only from missions where they are known, and the kills per hour from those alone', () => {
    const X = PantheonExplore, HOUR = 3600000, ms = ['a', 'b', 'c'].map(id => ({ id, startedAt: 1, durationMs: HOUR, missionType: 'MT_TEST' }));
    const fight = { a: { kills: 100, killsAbout: true, downs: 1 }, b: { kills: 300, downs: 2, downsAtLeast: true }, c: { kills: null, downs: null } };
    const r = X.explore(ms, { groupBy: 'type', sortBy: 'killsPerHour' }, { fightOf: m => fight[m.id] }, 2).rows[0], none = X.explore(ms, { groupBy: 'type' }, {}, 2).rows[0];
    return r.count === 3 && r.kills === 400 && r.killMissions === 2 && r.killsPerHour === 200 && r.killsAbout && r.downs === 3 && r.downMissions === 2 && r.downsAtLeast && none.kills === null && none.killsPerHour === null && none.downs === null &&
      X.cleanSpec({ sortBy: 'downs' }).sortBy === 'downs';
  });
})(window.PantheonTest);
