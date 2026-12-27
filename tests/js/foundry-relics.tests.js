// Tests for the Foundry and Void Relics screens' engines (app/js/engine/foundry.js, relics.js), over made-up recipes,
// catalogue rows and an account in PantheonAccount.buildAccount's shape (Plan 36, s57).
'use strict';

(function (T0) {
  const T = (name, fn) => T0('Foundry and relics: ' + name, fn);
  const F = window.PantheonFoundry, R = window.PantheonRelics;
  const rows = {
    '/W/Gun': { name: 'Testgun', category: 'Primary', entry: { description: 'A <b>made-up</b> rifle.' } },
    '/W/GunBarrel': { name: 'Testgun Barrel', category: 'Component' },
    '/R/Ferrite': { name: 'Ferrite', category: 'Resource' },
    '/R/Alloy': { name: 'Test Alloy', category: 'Resource' },
    '/R/Cell': { name: 'Orokin Cell', category: 'Resource' },
    '/Fish/Bait': { name: 'Test Bait', category: 'Resource' },
    '/P/T1VoidProjectionV13Bronze': { name: 'Meso V13 Relic', category: 'Relic', entry: { relicRewards: [
      { rewardName: '/S/BarrelPart', rarity: 'COMMON', itemCount: 1 }, { rewardName: '/S/Forma', rarity: 'COMMON', itemCount: 1 },
      { rewardName: '/S/Blade', rarity: 'RARE', itemCount: 1 }, { rewardName: '/S/Systems', rarity: 'UNCOMMON', itemCount: 1 }] } },
    '/P/T1VoidProjectionV13Platinum': { name: 'Meso V13 Relic', category: 'Relic' },
    '/P/T0VoidProjectionW4Bronze': { name: 'Lith W4 Relic', category: 'Relic' },
    '/P/T4VoidProjectionI1Bronze': { name: 'Requiem I Relic', category: 'Relic' },
    '/S/Blade': { id: '/S/Blade', name: 'Test Prime Blade', category: 'Component', entry: { primeSellingPrice: 100 } }
  };
  const row = id => rows[id] || null;
  const recipes = [
    { uniqueName: '/BP/Gun', resultType: '/W/Gun', buildPrice: 25000, buildTime: 86400, consumeOnUse: true, ingredients: [{ ItemType: '/W/GunBarrel', ItemCount: 1 }, { ItemType: '/R/Ferrite', ItemCount: 500 }] },
    { uniqueName: '/BP/GunBarrel', resultType: '/W/GunBarrel', buildPrice: 15000, buildTime: 43200, consumeOnUse: true, ingredients: [{ ItemType: '/R/Cell', ItemCount: 10 }] },
    { uniqueName: '/BP/Alloy', resultType: '/R/Alloy', num: 20, buildPrice: 1000, buildTime: 60, consumeOnUse: false, ingredients: [{ ItemType: '/R/Ferrite', ItemCount: 600 }] },
    { uniqueName: '/BP/Bait', resultType: '/Fish/Bait', buildPrice: 0, buildTime: 30, consumeOnUse: true, ingredients: [] }
  ];
  const account = (o) => Object.assign({
    summary: { credits: 100000, mr: 10 },
    resources: [{ type: '/R/Ferrite', count: 700 }, { type: '/R/Cell', count: 3 }, { type: '/R/Alloy', count: 75 },
      { type: '/P/T1VoidProjectionV13Bronze', count: 12 }, { type: '/P/T1VoidProjectionV13Platinum', count: 2 }, { type: '/P/T0VoidProjectionW4Bronze', count: 40 },
      { type: '/P/T4VoidProjectionI1Bronze', count: 0 }, { type: '/S/Blade', count: 1 }],
    blueprints: [{ type: '/BP/Gun', count: 2 }, { type: '/BP/GunBarrel', count: 1 }, { type: '/BP/Alloy', count: 1 }, { type: '/BP/Bait', count: 1 }],
    arsenal: [{ type: '/W/Gun', mastered: true }],
    progress: { building: [] }
  }, o || {});

  T('a card per blueprint owned: its name ("20 X" when it makes more), owned and mastered marks, needs with have/need, credits, time, blueprints left or reusable', () => {
    const c = F.cards(recipes, account(), { row, now: 0 }), by = n => c.find(x => x.plainName === n);
    const gun = by('Testgun'), alloy = by('Test Alloy');
    return c.length === 4 && gun.owned === 1 && gun.mastered && gun.blueprints === 2 && !gun.reusable && gun.time === '1 DAY' && gun.credits === 25000 &&
      gun.needs.length === 2 && gun.needs[0].name === 'Testgun Barrel' && gun.needs[0].have === 0 && !gun.needs[0].ok && gun.needs[1].ok && gun.state === 'short' &&
      gun.description === 'A made-up rifle.' && alloy.name === '20 X Test Alloy' && alloy.reusable && alloy.owned === 75 && alloy.time === '1 MINUTE' && alloy.state === 'ready';
  });

  // (s57, checked tab by tab in the game: a weapon's parts are under MISCELLANEOUS, a Warframe's under WARFRAME)
  T('tabs as the game\'s: a weapon\'s component under Miscellaneous, a Warframe\'s with it, fishing, keys and mutagens by path; Ready to Build; building and ready to claim', () => {
    const c = F.cards(recipes, account({ progress: { building: [{ type: '/BP/GunBarrel', doneAt: 50 }] } }), { row, now: 100 });
    const barrel = c.find(x => x.plainName === 'Testgun Barrel'), bait = c.find(x => x.plainName === 'Test Bait');
    const ready = F.view(c, { tab: 'Ready to Build' }).map(x => x.plainName);
    return barrel.tab === 'Miscellaneous' && F.tabOf('/S/Chassis', 'Component', 'Warframe') === 'Warframe' && F.tabOf('/Lotus/Types/Game/FishBait/X', 'Gear') === 'Fishing' &&
      F.tabOf('/Lotus/Types/Restoratives/Upgraded/HealthDebuffKey', 'Gear') === 'Keys' && F.tabOf('/P/CreaturePetParts/Deimos/MutagenA', 'Secondary') === 'Modular' && barrel.state === 'claim' && bait.tab === 'Fishing' && ready.join() === 'Test Alloy,Test Bait,Testgun Barrel' &&
      F.cards(recipes, account({ progress: { building: [{ type: '/BP/GunBarrel', doneAt: 500 }] } }), { row, now: 100 }).find(x => x.plainName === 'Testgun Barrel').state === 'building';
  });

  T('a search and the four sorts (name, state, type, unowned); the game\'s build times', () => {
    const c = F.cards(recipes, account(), { row, now: 0 });
    return F.view(c, { words: 'gun' }).length === 2 && F.view(c, {}).map(x => x.plainName).join() === 'Test Alloy,Test Bait,Testgun,Testgun Barrel' &&
      F.view(c, { sort: 'state' })[3].state === 'short' && F.view(c, { sort: 'type' })[0].tab === 'Primary' && F.view(c, { sort: 'unowned' })[0].owned === 0 &&
      F.timeText(43200) === '12 HOURS' && F.timeText(30) === '30 SECONDS' && F.timeText(259200) === '3 DAYS' && F.timeText(60) === '1 MINUTE';
  });

  // (seen in the game while 100 X CIPHER was built, s57)
  T('a build\'s progress from its finish time and build time; the Building tab while one runs; the rush price; a key already owned', () => {
    const rec = recipes.concat([{ uniqueName: '/BP/Key', resultType: '/K/Key', buildPrice: 5000, buildTime: 21600, skipBuildTimePrice: 25, consumeOnUse: true, ingredients: [{ ItemType: '/R/Cell', ItemCount: 50 }] }]);
    const rowsK = id => (id === '/K/Key' ? { name: 'Test Key', category: 'Quest or key' } : row(id));
    const acc = account({ blueprints: account().blueprints.concat([{ type: '/BP/Key', count: 1 }]), resources: account().resources.concat([{ type: '/K/Key', count: 1 }]),
      progress: { building: [{ type: '/BP/GunBarrel', doneAt: 1000 + 43200 * 1000 * 0.75 }] } });
    const c = F.cards(rec, acc, { row: rowsK, now: 1000 }), barrel = c.find(x => x.plainName === 'Testgun Barrel'), key = c.find(x => x.plainName === 'Test Key');
    const p = F.progress(barrel, 1000);
    return barrel.state === 'building' && Math.abs(p - 0.25) < 1e-9 && F.progress(barrel, barrel.doneAt + 5) === 1 && key.state === 'owned' && key.tab === 'Keys' &&
      F.view(c, { tab: 'Building' }).map(x => x.plainName).join() === 'Testgun Barrel' && c.find(x => x.plainName === 'Testgun').rushPlat === 0 &&
      F.cards(rec, acc, { row: rowsK, now: 1000 }).find(x => x.plainName === 'Test Key').rushPlat === 25;
  });

  T('relics: a tile per relic and refinement owned, eras, the collected and Radiant counts, sorts by owned, name and refinement', () => {
    const r = R.tiles(account(), { row, relicIds: ['/P/T1VoidProjectionV13Bronze', '/P/T1VoidProjectionV13Platinum', '/P/T0VoidProjectionW4Bronze', '/P/T4VoidProjectionI1Bronze'] });
    const owned = R.view(r.tiles, {}), meso = R.view(r.tiles, { era: 'Meso', sort: 'refinement' });
    return r.tiles.length === 3 && r.collected === 2 && r.radiant === 1 && r.total === 3 && owned[0].name === 'Lith W4 Relic' && owned[0].count === 40 &&
      meso.length === 2 && meso[0].refinement === 'Radiant' && R.view(r.tiles, { words: 'w4' }).length === 1 && R.eraOf('Requiem I Relic') === 'Requiem';
  });
  // (s57, seen in the game: COLLECTED and RADIANT follow the era filter)
  T('relics: the collected and Radiant counts for each era', () => {
    const e = R.tiles(account(), { row, relicIds: ['/P/T1VoidProjectionV13Bronze', '/P/T1VoidProjectionV13Platinum', '/P/T0VoidProjectionW4Bronze', '/P/T4VoidProjectionI1Bronze'] }).byEra;
    return e.Meso.collected === 1 && e.Meso.radiant === 1 && e.Meso.total === 1 && e.Lith.collected === 1 && e.Lith.radiant === 0 && e.Requiem.collected === 0 && e.Requiem.total === 1 && e.Axi.total === 0;
  });

  T('a relic\'s rewards by rarity with each refinement\'s chance, how many are owned and their Ducats; trace costs and the Void Trace cap', () => {
    const owned = id => (id === '/S/Blade' ? 1 : 0);
    const intact = R.rewards(row('/P/T1VoidProjectionV13Bronze'), 'Intact', { row, owned }), rad = R.rewards(row('/P/T1VoidProjectionV13Bronze'), 'Radiant', { row, owned });
    const rare = intact[intact.length - 1];
    return intact.map(x => x.rarity).join() === 'COMMON,COMMON,UNCOMMON,RARE' && rare.name === 'Test Prime Blade' && rare.chance === 2 && rare.owned === 1 && rare.ducats === 100 &&
      rad[rad.length - 1].chance === 10 && intact[0].chance === 25.33 && R.TRACES.Radiant === 100 && R.traceCap(10) === 600;
  });
  const S = window.PantheonScreens;
  T('Nightwave: the season (the world\'s tag first), its rank ladder with reached and next ranks, prestige ranks with 15 Cred each, the standing into the next rank', () => {
    const table = { TagA: { name: 'Test Mix', prestigeRanks: 150, rewards: [1, 2, 3].map(r => ({ rank: r, standing: r * 10000, reward: 'Reward ' + r })) }, TagB: { name: 'Old', rewards: [] } };
    const nw = { standing: [{ tag: 'TagB', season: 'Old', rank: 30, standing: 300000 }, { tag: 'TagA', season: 'Test Mix', rank: 4, standing: 41500 }] };
    const s = S.nightwaveSeason(nw, table, 'TagA'), l = S.nightwaveLadder(s, table);
    const p = l.tiers.filter(t => t.prestige);
    return s.name === 'Test Mix' && s.rank === 4 && l.tiers[0].claimed && l.tiers[2].claimed && p.length === 4 && p[0].claimed && !p[1].claimed && p[1].next && p[0].reward === 'Test Mix Cred x 15' &&
      l.into === 1500 && l.perRank === 10000 && S.nightwaveSeason(nw, table, null).tag === 'TagB' && S.nightwaveLadder(null, table) === null;
  });

  T('Helminth: abilities unlocked by subsuming (a Prime counts as its base), the Helminth\'s own always, and where each is infused; shard counts per colour, plain and Tauforged', () => {
    const g = S.helminthGrid([{ name: 'Roar', frame: 'Rhino' }, { name: 'Empower', frame: 'Helminth' }, { name: 'Eclipse', frame: 'Mirage' }], ['Rhino Prime'],
      [{ name: 'Test Frame', group: 'Warframes', helminth: { ability: 'Roar' } }, { name: 'Other', group: 'Primary', helminth: { ability: 'Eclipse' } }]);
    const roar = g.list.find(a => a.name === 'Roar'), ecl = g.list.find(a => a.name === 'Eclipse');
    const c = S.shardCounts([{ type: '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmar', count: 3 }, { type: '/Lotus/Types/Gameplay/NarmerSorties/ArchonCrystalAmarMythic', count: 1 }], { Crimson: 'Amar', Amber: 'Nira' });
    return g.unlocked === 2 && g.total === 3 && roar.unlocked && roar.infusedIn.join() === 'Test Frame' && !ecl.unlocked && ecl.infusedIn.length === 0 &&
      c.length === 6 && c[0].colour === 'Crimson' && c[0].plain === 3 && c[0].tauforged === 1 && c[1].plain === 0 && c[2].id === null;
  });
  T('screens: the feed planner picks the fitting resource you can feed most often, and never one that would pass 100%', () => {
    const table = { appetite: { liked: 30, neutral: 15, disliked: 3, cap: 100 }, secretions: {
      Oxides: [{ name: 'Ferrite', amount: 20000 }, { name: 'Rubedo', amount: 1000 }],
      Biotics: [{ name: 'Ganglion', amount: 50, double: true }, { name: 'Höllvanian Pitchweave Fragment', amount: 700 }],
      Bile: [{ name: 'Ticor Plate', amount: 5000 }] } };
    const owned = new Map([['ferrite', 100000], ['rubedo', 9000], ['ganglion', 5000], ['hollvanianpitchweavefragment', 1400], ['ticorplate', 50000]]);
    const p = S.feedPlan(table, owned, [{ name: 'Oxides', percent: 10 }, { name: 'Biotics', percent: 57 }, { name: 'Bile', percent: 80 }]);
    const ox = p.find(x => x.secretion === 'Oxides'), bio = p.find(x => x.secretion === 'Biotics'), bile = p.find(x => x.secretion === 'Bile'), calx = p.find(x => x.secretion === 'Calx');
    return p.map(x => x.secretion).join() === 'Oxides,Calx,Biotics,Synthetics,Pheromones,Bile' &&
      ox.pick.name === 'Rubedo' && ox.feeds === 3 && ox.insteadIfNeutral.name === 'Ferrite' && ox.also.length === 0 &&   // 9 feeds of Rubedo held, 3 fit in 90%; Ferrite if Rubedo shows no arrow
      bio.pick.name === 'Höllvanian Pitchweave Fragment' && bio.feeds === 1 && !bio.options.find(o => o.name === 'Ganglion').fits &&   // Ganglion's 60% would pass 100%
      bile.pick === null && bile.feeds === 0 && bile.fitsIfNeutral.name === 'Ticor Plate' &&    // 20% left: only a neutral 15% feed fits
      calx.percent === null && calx.pick === null && S.feedKey('Höllvanian Pitchweave') === 'hollvanianpitchweave';
  });
  T('screens: the feed planner puts what the Helminth wants first, a neutral one after, never a disliked one', () => {
    const table = { appetite: { liked: 30, neutral: 15, disliked: 3, cap: 100 }, secretions: {
      Oxides: [{ name: 'Ferrite', amount: 20000 }, { name: 'Rubedo', amount: 1000 }, { name: 'Salvage', amount: 20000 }] } };
    const owned = new Map([['ferrite', 100000], ['rubedo', 9000], ['salvage', 300000]]);
    const sec = [{ name: 'Oxides', percent: 10 }];
    const d = (state, upAt) => ({ share: state === 'neutral' ? 15 : 3, state, how: 'deduced', upAt: upAt || null });
    // Salvage (15 feeds) is red, Rubedo (9) no arrow, Ferrite (5) wanted: Ferrite first, no stand-in (Rubedo has no
    // arrow), Rubedo offered as well, Salvage never
    const a = S.feedPlan(table, owned, sec, new Map([['salvage', d('disliked')], ['rubedo', d('neutral', 123)]])).find(x => x.secretion === 'Oxides');
    // Rubedo without an arrow alone: Salvage (wanted, most held) first, Ferrite in its place if Salvage shows no arrow
    const b = S.feedPlan(table, owned, sec, new Map([['rubedo', d('neutral')]])).find(x => x.secretion === 'Oxides');
    // only one held, with no arrow: it is the pick, still counted at 30% a feed (3 fit in 90%), with no stand-in
    const c = S.feedPlan(table, new Map([['rubedo', 9000]]), sec, new Map([['rubedo', d('neutral')]])).find(x => x.secretion === 'Oxides');
    return a.pick.name === 'Ferrite' && a.feeds === 3 && a.insteadIfNeutral === null && a.also.map(o => o.name).join() === 'Rubedo' && a.also[0].upAt === 123 &&
      b.pick.name === 'Salvage' && b.insteadIfNeutral.name === 'Ferrite' && b.also.map(o => o.name).join() === 'Rubedo' &&
      c.pick.name === 'Rubedo' && c.pick.gain === 30 && c.pick.want === 15 && c.feeds === 3 && c.insteadIfNeutral === null && S.feedAppetite === undefined;
  });
  T('a blueprint being built counts as used ("2 BLUEPRINTS LEFT" of 3), a reusable one is not; consumables count as owned', () => {
    const rec = [{ uniqueName: '/BP/Forma', resultType: '/R/Forma', buildPrice: 35000, buildTime: 82800, consumeOnUse: true, ingredients: [] },
      { uniqueName: '/BP/TenCipher', resultType: '/G/Cipher', num: 10, buildPrice: 9000, buildTime: 60, consumeOnUse: false, ingredients: [] }];
    const acct = { blueprints: [{ type: '/BP/Forma', count: 3 }, { type: '/BP/TenCipher', count: 1 }], consumables: [{ type: '/G/Cipher', count: 37 }], resources: [], arsenal: [], summary: { credits: 0 },
      progress: { building: [{ type: '/BP/Forma', doneAt: 900 }, { type: '/BP/TenCipher', doneAt: 50 }] } };
    const c = F.cards(rec, acct, { now: 100 }), forma = c.find(x => x.id === '/BP/Forma'), cipher = c.find(x => x.id === '/BP/TenCipher');
    return forma.blueprints === 2 && !forma.reusable && forma.state === 'building' && cipher.reusable && cipher.blueprints === 1 && cipher.owned === 37 && cipher.state === 'claim';
  });
  T('ready to claim: finished builds (no flag in the account: the finish time has passed), the unseen ones, and the next to finish', () => {
    const b = [{ type: '/BP/Cipher', doneAt: 100 }, { type: '/BP/Forma', doneAt: 5000 }, { type: '/BP/Key', doneAt: 50 }, { type: '/BP/Odd' }];
    const r = F.readyToClaim(b, 200, new Set(['/BP/Key@50']));
    const again = F.readyToClaim([{ type: '/BP/Key', doneAt: 150 }], 200, ['/BP/Key@50']);
    return r.ready.map(x => x.type).join() === '/BP/Key,/BP/Cipher' && r.fresh.map(x => x.type).join() === '/BP/Cipher' && r.next === 5000 &&
      again.fresh.length === 1 && F.readyToClaim([], 1, null).ready.length === 0 && F.readyToClaim(b, 6000).next === 0;
  });
  T('screens: removing a shard costs 15% of its colour\'s secretion, 30% for a Tauforged one', () => {
    const sec = [{ name: 'Bile', type: '/b', percent: 91 }, { name: 'Oxides', type: '/o', percent: 10 }];
    const a = S.shardRemoval({ colour: 'Amber', tauforged: true }, sec), c = S.shardRemoval({ colour: 'Crimson', tauforged: false }, sec);
    const v = S.shardRemoval({ colour: 'Violet', tauforged: false }, sec);
    return a.secretion === 'Bile' && a.cost === 30 && a.have === 91 && a.enough && a.type === '/b' &&
      c.secretion === 'Oxides' && c.cost === 15 && !c.enough && v.secretion === 'Calx' && v.have === null && !v.enough &&
      S.shardRemoval({ colour: 'Nope' }, sec) === null;
  });
})(window.PantheonTest);

(function (T) {
  // (wave F [27]) A Nightwave reward's picture is found by the reward's own words before the table's target.
  const G = window.PantheonScreens;
  const rows = [['/i/salute', { name: 'Wolf Salute' }], ['/i/sigil', { name: 'Saturn Six Sigil' }], ['/i/kind', { name: 'Sigil' }], ['/i/cred', { name: 'Wolf Cred' }],
    ['/i/boost', { name: '3 Day Affinity Booster' }], ['/i/nog', { name: 'Noggle Statue - Wolf' }], ['/i/pal', { name: 'Gamma' }], ['/i/both', { name: 'Noggle Statue - Yareli and Merulina' }],
    ['/i/yareli', { name: 'Noggle Statue - Yareli' }], ['/i/mix', { name: 'Nora\'s Mix:\nDreams of the Dead Cred' }], ['/i/glyph', { name: 'Wolf of Saturn Six Glyph' }]];
  T('nightwave: reward pictures by the reward\'s own name (emote, sigil, cred counts, boosters, noggles, palettes, two-part rewards, line breaks); a kind word alone is not used', () => {
    const id = (reward, target) => G.nightwaveRewardId({ reward, target }, { name: 'Series 1: The Wolf' }, rows);
    return id('Wolf Salute - Emote', 'emote') === '/i/salute' && id('Saturn Six - Sigil', 'Sigil') === '/i/sigil' && id('Wolf Cred x50') === '/i/cred'
      && id('3-Day Affinity Booster', 'affinity booster') === '/i/boost' && id('The Wolf - Noggle Statue') === '/i/nog' && id('Gamma Color Picker') === '/i/pal'
      && id('Noggle Statue - Yareli and Merulina') === '/i/both' && id('Nora\'s Mix: Dreams of the Dead Cred x150') === '/i/mix'
      && id('Wolf of Saturn Six - Glyph (Light) and Wolf of Saturn Six - Glyph (Dark)') === '/i/glyph' && id('Weapon Slots x2', 'Sigil') === null
      && G.nightwaveRewardId({ prestige: true }, { name: 'Series 1: The Wolf' }, rows) === null && G.nightwaveRewardNames({ prestige: true }, { name: 'Wolf: x' })[0] === 'wolf cred';
  });
  // (Index plan, the one rule) The card's owned count and mastered mark come from PantheonProgress.copyOf: a gun sold
  // after levelling it to the top still reads mastered.
  T('Foundry: owned and mastered follow the one rule (mastered by its mastery XP when it is no longer held)', () => {
    const recipes = [{ uniqueName: '/BP/Sold', resultType: '/Lotus/Weapons/Made/SoldGun', buildPrice: 0, buildTime: 1, ingredients: [] }];
    const row = id => id === '/Lotus/Weapons/Made/SoldGun' ? { id, name: 'Sold Gun', category: 'Primary', file: 'ExportWeapons', entry: { name: 'Sold Gun', slot: 1 } } : null;
    const acc = { summary: { credits: 0, mr: 10 }, resources: [], blueprints: [{ type: '/BP/Sold', count: 1 }], arsenal: [], progress: { building: [], xp: [{ type: '/Lotus/Weapons/Made/SoldGun', xp: 450000 }] } };
    const c = window.PantheonFoundry.cards(recipes, acc, { row, now: 0 })[0];
    return c.owned === 0 && c.mastered === true;
  });
  T('Nightwave reward pictures: rows read once for a drawing still give the first of two rows with one name, a longer name only when none is exact, and a row added since', () => {
    const G = window.PantheonScreens, rows = new Map([['/a', { name: 'Made Up Longer Name' }], ['/b', { name: 'Twice Named' }], ['/c', { name: 'twice  named' }]]);
    const id = reward => G.nightwaveRewardId({ reward }, null, rows);
    const first = id('Twice Named') === '/b' && id('Made Up') === '/a' && id('Nothing Such') === null;
    rows.set('/d', { name: 'Made Up' });
    return first && id('Made Up') === '/d';
  });
})(window.PantheonTest);
