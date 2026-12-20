// Tests for the standing engine (app/js/engine/standing.js) over a made-up inventory and a small table in the shape
// of app/data/wiki/standing.json. Golden values are worked by hand in the comments; the two rank examples are the
// ones the Syndicates & Vendors tool checked against the game (295,449 at rank 5; -71,000 at rank -2).
'use strict';

(function (T) {
  const S = window.PantheonStanding;
  const DOG = '/Lotus/Types/Items/SyndicateDogTags/';
  const CONFIG = {
    dailyCap: { base: 16000, perMasteryRank: 500, resetHourUtc: 0 },
    rankMaxStanding: { 0: 5000, 1: 22000, 2: 44000, 3: 70000, 4: 99000, 5: 132000 },
    rankMinStanding: { 0: -5000, '-1': -22000, '-2': -44000 },
    medallionTiers: [{ suffix: 'DogTag', tier: 'Common', standing: 500 }, { suffix: 'UncommonDogTag', tier: 'Uncommon', standing: 1000 }, { suffix: 'RareDogTag', tier: 'Rare', standing: 5000 }],
    flexible: [{ type: DOG + 'UniversalSyndicateDogTag', name: 'Universal Medallion', standing: 1000, accepts: ['MeridianTag', 'LokaTag', 'VeilTag'] }],
    fishFolders: { Eidolon: '/Lotus/Types/Items/Fish/Eidolon/' },
    fishValues: { Eidolon: { Mawfish: [25, 35, 50], Glappid: [1200, 1500, 2000] } },
    locations: [{ key: 'Plains of Eidolon' }, { key: 'Hollvania', name: 'Höllvania' }],
    nightwave: { standingPerRank: 10000, ranks: 30, prestigeCreds: 15, oldCredSellCredits: 5000, current: 'RadioLegion3Syndicate',
      seasons: [{ tag: 'RadioLegion2Syndicate', name: 'Series 2', creds: 'NoraTwoCreds' }, { tag: 'RadioLegion3Syndicate', name: 'Series 3', creds: 'NoraThreeCreds' }] },
    factions: [
      { group: 'Relay syndicates', name: 'Steel Meridian', tag: 'MeridianTag', daily: 'DailyAffiliation', maxRank: 5, medallions: 'SteelMeridian' },
      { group: 'Relay syndicates', name: 'New Loka', tag: 'LokaTag', daily: 'DailyAffiliation', maxRank: 5, medallions: 'NewLoka' },
      { group: 'Relay syndicates', name: 'Red Veil', tag: 'VeilTag', daily: 'DailyAffiliation', maxRank: 5, medallions: 'RedVeil' },
      { group: 'Hub factions', location: 'Plains of Eidolon', name: 'Ostrons', tag: 'CetusTag', daily: 'DailyAffiliationCetus', maxRank: 5, fish: 'Eidolon',
        items: [{ type: '/Lotus/Gems/Azurite', name: 'Azurite', standing: 50, kind: 'Gems' }] },
      { group: 'Hub factions', location: 'Hollvania', name: 'The Hex', tag: 'HexTag', daily: 'DailyAffiliationHex', maxRank: 5, tradeInVendor: 'Leticia', items: [] },
      { group: 'Other syndicates', name: 'Cephalon Simaris', tag: 'LibrarySyndicate', daily: 'DailyAffiliationLibrary', maxRank: 0, maxStanding: 125000, items: [] },
      { group: 'Other syndicates', name: 'Kahl\'s Garrison', tag: 'KahlTag', maxRank: 5, noStanding: true, items: [], currencies: [{ type: '/Lotus/Stock', name: 'Stock' }],
        shop: { vendor: 'Chipper', stockPerWeek: 115, wares: [{ name: 'A Blueprint', cost: 60, rank: 2, type: '/Lotus/BpA', product: '/Lotus/GearA' }, { name: 'B Blueprint', cost: 30, rank: 2, type: '/Lotus/BpB', product: '/Lotus/GearB' },
          { name: 'C', cost: 400, rank: 4, typeEndsWith: 'SkinC' }] } },
      { group: 'Other syndicates', name: 'Baro', tag: 'BaroTag', maxRank: 0, noStanding: true, shopOnly: true, items: [], currencies: [{ field: 'RegularCredits', name: 'credits', noNotice: true }] },
      { group: 'Operations', name: 'Operational Supply', tag: 'EventTag', maxRank: 3, noDailyLimit: true, items: [], rankMax: { 0: 1000, 1: 2000, 2: 3000, 3: 494000 } }
    ]
  };
  const NAMES = { '/Lotus/Types/Items/Fish/Eidolon/DayCommonFishAItem': 'Mawfish', '/Lotus/Types/Items/Fish/Eidolon/NightLegendaryFishAItem': 'Glappid', '/Lotus/Types/Items/Fish/Eidolon/BootItem': 'Old Boot',
    [DOG + 'SteelMeridianDogTag']: 'Steel Meridian Medallion' };
  const NOW = Date.UTC(2026, 10, 27, 15, 0, 0), SNAP = NOW - 3600000;   // 15:00 UTC; the inventory saved an hour before
  const inventory = extra => Object.assign({
    PlayerLevel: 22, RegularCredits: 4200000, PrimeTokens: 12, DailyAffiliation: 9000, DailyAffiliationCetus: 99999, DailyAffiliationHex: 1000, DailyAffiliationLibrary: 20000,
    MiscItems: [
      { ItemType: DOG + 'SteelMeridianDogTag', ItemCount: 3 }, { ItemType: DOG + 'SteelMeridianUncommonDogTag', ItemCount: 2 }, { ItemType: DOG + 'SteelMeridianRareDogTag', ItemCount: 1 },
      { ItemType: DOG + 'RedVeilDogTag', ItemCount: 4 }, { ItemType: DOG + 'UniversalSyndicateDogTag', ItemCount: 6 },
      { ItemType: '/Lotus/Gems/Azurite', ItemCount: 10 },
      { ItemType: '/Lotus/Types/Items/Fish/Eidolon/DayCommonFishAItem', ItemCount: 4 }, { ItemType: '/Lotus/Types/Items/Fish/Eidolon/DayCommonFishAItemLarge', ItemCount: 2 },
      { ItemType: '/Lotus/Types/Items/Fish/Eidolon/NightLegendaryFishAMediumItem', ItemCount: 1 }, { ItemType: '/Lotus/Types/Items/Fish/Eidolon/BootItem', ItemCount: 7 },
      { ItemType: '/Lotus/Types/Items/Fish/Eidolon/FishParts/DayCommonFishAPartItem', ItemCount: 50 },
      { ItemType: '/Lotus/Stock', ItemCount: 85 }, { ItemType: '/Lotus/Types/Items/MiscItems/NoraThreeCreds', ItemCount: 45 }, { ItemType: '/Lotus/Types/Items/MiscItems/NoraTwoCreds', ItemCount: 10 },
      { ItemType: DOG + 'MadeUpDogTag', ItemCount: 4 }
    ],
    Recipes: [{ ItemType: '/Lotus/BpA', ItemCount: 1 }],
    XPInfo: [{ ItemType: '/Lotus/GearB', XP: 900000 }],
    Affiliations: [
      { Tag: 'MeridianTag', Standing: 295449, Title: 5 }, { Tag: 'LokaTag', Standing: -71000, Title: -2 }, { Tag: 'VeilTag', Standing: 41000, Title: 2 },
      { Tag: 'CetusTag', Standing: 60000, Title: 3 }, { Tag: 'HexTag', Standing: 372000, Title: 5 }, { Tag: 'LibrarySyndicate', Standing: 125000, Title: 0 },
      { Tag: 'KahlTag', Standing: 0, Title: 3 }, { Tag: 'EventTag', Standing: 2500, Title: 2 }, { Tag: 'MadeUpNewSyndicate', Standing: 3000, Title: 0 },
      { Tag: 'RadioLegion3Syndicate', Standing: 123000, Title: 12 }, { Tag: 'RadioLegion2Syndicate', Standing: 345000, Title: 34 }
    ],
    LibraryAvailableDailyTaskInfo: { RewardStanding: 3250 }
  }, extra || {});
  const run = (extra, opts) => S.report(inventory(extra), CONFIG, Object.assign({ now: NOW, snapshotAt: SNAP, name: id => NAMES[id] || null }, opts || {}));
  const row = (rep, tag) => rep.factions.find(r => r.tag === tag);

  T('Standing: cumulative standing becomes standing within the rank (295,449 at rank 5 is 55,449 of 132,000; -71,000 at rank -2 is -44,000 of -44,000)', () => {
    const R = CONFIG.rankMaxStanding, rep = run(), m = row(rep, 'MeridianTag'), l = row(rep, 'LokaTag'), v = row(rep, 'VeilTag');
    // Ranks 0..4 hold 5,000 + 22,000 + 44,000 + 70,000 + 99,000 = 240,000; 295,449 - 240,000 = 55,449. Max = 372,000.
    // Red Veil: 41,000 at rank 2: 41,000 - (5,000 + 22,000) = 14,000 of 44,000; 71,000 - 41,000 = 30,000 before the rank-up.
    return S.cumulativeMax(R, 5) === 372000 && S.cumulativeMax(R, 4) === 240000 && m.rankStanding === 55449 && m.rankLimit === 132000 && m.accountCap === 372000 && m.roomToCap === 76551 && m.roomBeforeRankUp === null &&
      l.rankStanding === -44000 && l.rankLimit === -44000 && l.hostile && l.roomToCap === 443000 && l.roomBeforeRankUp === null &&
      v.rankStanding === 14000 && v.rankLimit === 44000 && v.roomBeforeRankUp === 30000 && !v.hostile && !v.maxed;
  });

  T('Standing: the daily limit is 16,000 + 500 for each Mastery Rank; "left today" is the inventory\'s own, capped, and the full limit once the inventory is older than the reset', () => {
    const rep = run(), old = run(null, { snapshotAt: Date.UTC(2026, 10, 26, 23, 0, 0) }), none = run(null, { snapshotAt: 0 });
    // MR 22: 16,000 + 11,000 = 27,000. Relay 9,000 left; Cetus says 99,999, capped at 27,000; the last reset is 00:00 UTC today.
    return rep.dailyCap === 27000 && rep.masteryRank === 22 && !rep.capIsEstimated && rep.relayLeftToday === 9000 && row(rep, 'MeridianTag').leftToday === 9000 && row(rep, 'MeridianTag').sharedLimit &&
      row(rep, 'CetusTag').leftToday === 27000 && row(rep, 'HexTag').leftToday === 1000 && row(rep, 'KahlTag').leftToday === null && !row(rep, 'KahlTag').hasDailyLimit &&
      rep.lastResetAt === Date.UTC(2026, 10, 27) && rep.nextResetAt === Date.UTC(2026, 10, 28) &&
      old.capIsEstimated && old.relayLeftToday === 27000 && row(old, 'HexTag').leftToday === 27000 && none.capIsEstimated;
  });

  T('Standing: medallions are worth 500, 1,000 and 5,000 and skip the daily limit; other trade-ins count toward it', () => {
    const rep = run(), m = row(rep, 'MeridianTag'), c = row(rep, 'CetusTag');
    // Meridian: 3 x 500 + 2 x 1,000 + 1 x 5,000 = 8,500; room 76,551, so all of it is usable. Not counted against the limit: days to use up 0.
    // Ostrons: 10 Azurite x 50 = 500; Mawfish 4 small x 25 + 2 large x 50 = 200; Glappid 1 medium x 1,500 = 1,500; the boot and the fish part are not fish. 2,200 in all.
    // Ostrons: a made-up 60,000 at rank 3, which starts at 71,000 (5,000 + 22,000 + 44,000): read as 71,000 (bug hunt
    // BH-007), so 0 in the rank; room 372,000 - 71,000 = 301,000 = 11.1 days of 27,000 (11.15); the stash is 0.1 days (0.081).
    return m.items.length === 3 && m.items[0].name === 'Steel Meridian Medallion' && m.items[1].name === 'Uncommon medallion' && m.stashValue === 8500 && m.usable === 8500 && m.wasted === 0 && !m.countsTowardLimit && m.daysToUseUp === 0 &&
      c.items.length === 4 && c.items.map(i => i.name + '=' + i.value).join() === 'Azurite=500,Mawfish (S)=100,Mawfish (L)=100,Glappid (M)=1500' && c.stashValue === 2200 && c.countsTowardLimit &&
      c.daysToCap === 11.1 && c.daysToUseUp === 0.1 && c.timesOverMax === 0 && c.rankStanding === 0 && c.rankLimit === 70000 && c.standing === 71000;
  });

  T('Standing: Simaris has no ranks and tops out at 125,000; a faction with its own rank table uses it; a vendor-only shop has no standing', () => {
    const rep = run(), s = row(rep, 'LibrarySyndicate'), e = row(rep, 'EventTag'), b = row(rep, 'BaroTag'), h = row(rep, 'HexTag');
    // Operational Supply: a made-up 2,500 at rank 2 of its own table 1,000 / 2,000 / 3,000 / 494,000; ranks 0 and 1 hold
    // 3,000, so it is read as 3,000 (bug hunt BH-007): 0 in the rank, 500,000 - 3,000 = 497,000 to max.
    return s.maxRank === 0 && s.accountCap === 125000 && s.rankStanding === 125000 && s.rankLimit === 125000 && s.maxed && s.roomBeforeRankUp === null &&
      e.accountCap === 500000 && e.rankStanding === 0 && e.rankLimit === 3000 && e.noDailyLimit && e.roomToCap === 497000 &&
      b.shopOnly && b.noStanding && b.rankStanding === null && b.currencies[0].count === 4200000 && b.currencies[0].type === null && b.maxed &&
      h.maxed && h.roomToCap === 0 && h.rankStanding === 132000 && h.tradeInVendor === 'Leticia' &&
      rep.tips.some(t => t.kind === 'maxed' && /Cephalon Simaris is at its 125,000 limit/.test(t.text) && /\+3,250 today/.test(t.text));
  });

  T('Standing: Kahl\'s wares you do not own, in Stock and in weeks of 115; a blueprint for gear you already have is counted apart', () => {
    const rep = run(), k = row(rep, 'KahlTag').shop, own = run({ Recipes: [{ ItemType: '/Lotus/BpA' }, { ItemType: '/Lotus/BpB' }], WeaponSkins: [{ ItemType: '/Lotus/Skins/SkinC' }] });
    // Held: A's blueprint. Not owned: B (30; its product has mastery) and C (400). All: 430 - 85 Stock = 345 / 115 = 3 weeks. New only: C, 400 - 85 = 315 / 115 = 2.74 -> 3 weeks.
    return k.vendor === 'Chipper' && k.stock === 85 && k.countAll === 2 && k.countNew === 1 && k.needAll === 430 && k.needNew === 400 && k.weeksAll === 3 && k.weeksNew === 3 &&
      k.wares[0].owned && !k.wares[1].owned && k.wares[1].productOwned && k.wares[2].locked && row(rep, 'KahlTag').maxed === false &&
      row(own, 'KahlTag').shop.countAll === 0 && own.tips.some(t => /you own everything Chipper sells/.test(t.text));
  });

  T('Standing: a trade-in several syndicates take goes where the most room is left; hostile and maxed ones are passed over', () => {
    const rep = run(), u = rep.flexible[0];
    // 6 Universal Medallions = 6,000. Meridian: room 76,551 - 8,500 usable = 68,051. Red Veil: 372,000 - 41,000 = 331,000 - 2,000 = 329,000. New Loka is hostile.
    return u.count === 6 && u.value === 6000 && u.accepts.join() === 'Steel Meridian,New Loka,Red Veil' && u.bestTarget === 'Red Veil' && u.bestRoom === 329000 && u.days === 0.2 &&
      rep.tips.some(t => t.kind === 'flex' && /6 Universal Medallions \(6,000, count toward the limit\): best on Red Veil/.test(t.text));
  });

  T('Standing: Nightwave seasons, prestige ranks and creds; an unknown syndicate and a thing named like a trade-in are listed as new', () => {
    const rep = run(), n = rep.nightwave, shop = row(rep, 'NightwaveShop'), fresh = row(rep, 'MadeUpNewSyndicate'), maybe = row(rep, 'NewTradeIns');
    // Series 3 (current): rank 12, 123,000: next rank at 130,000 (7,000 to go), rank 30 at 300,000 (177,000 to go). Series 2: rank 34 = 4 prestige; 10 old creds sell for 50,000 credits.
    const newer = run({ Affiliations: inventory().Affiliations.concat([{ Tag: 'RadioLegion9Syndicate', Standing: 1000, Title: 0 }]) });
    return n.current.tag === 'RadioLegion3Syndicate' && n.current.toNextRank === 7000 && n.current.toFinalRank === 177000 && n.current.creds === 45 && n.current.prestige === 0 &&
      n.seasons.length === 2 && n.seasons[0].prestige === 4 && n.seasons[0].sellCredits === 50000 && n.oldCreds === 10 && n.oldCredsCredits === 50000 &&
      shop.shopOnly && shop.currencies[0].count === 45 && shop.currencies[0].name === 'Series 3 Creds' &&
      fresh.group === 'New' && fresh.name === 'Made Up New' && fresh.rankStanding === 3000 && fresh.maxRank === 5 && maybe.items.length === 1 && maybe.items[0].count === 4 &&
      newer.nightwave.current.tag === 'RadioLegion9Syndicate' && newer.nightwave.current.name === 'New season (RadioLegion9Syndicate)';
  });

  T('Standing: the page\'s groups are the relay six, the hub factions by place, the others, operations and what is new; halves round to the even digit', () => {
    const g = S.groups(run()).map(x => x.group + (x.place ? ':' + x.place : '') + '=' + x.rows.length);
    return g.join('|') === 'Relay syndicates=3|Hub factions:Plains of Eidolon=1|Hub factions:Höllvania=1|Other syndicates=4|Operations=1|New=2' &&
      S.round1(0.25) === 0.2 && S.round1(0.35) === 0.4 && S.round1(11.56) === 11.6 && S.round1(0.081) === 0.1 && S.report(null, null).factions.length === 0 && S.report({}, CONFIG).dailyCap === 16000;
  });
  // (s58, plan 39 B) The pledged syndicate, a Relay syndicate's initiation and free gifts earned but not taken. Made-up values.
  T('standing: pledged syndicate, Relay initiation and free gifts not taken', () => {
    const r = run({ SupportedSyndicate: 'VeilTag', Affiliations: [
      { Tag: 'MeridianTag', Standing: 295449, Title: 5, Initiated: true, FreeFavorsEarned: [1, 2, 3, 4, 5], FreeFavorsUsed: [1, 2, 4, 5] },
      { Tag: 'VeilTag', Standing: 41000, Title: 2, Initiated: true, FreeFavorsEarned: [-1, 1, 2], FreeFavorsUsed: [-1, 1, 2] },
      { Tag: 'CetusTag', Standing: 60000, Title: 3, FreeFavorsEarned: [1, 2, 3] }] });
    const row = n => r.factions.find(x => x.name === n);
    const plain = run().factions.find(x => x.name === 'Red Veil');
    return row('Red Veil').pledged && !row('Steel Meridian').pledged && row('Steel Meridian').giftsWaiting.join() === '3' && row('Red Veil').giftsWaiting.length === 0 &&
      row('Steel Meridian').initiated === true && row('New Loka').initiated === false && row('Ostrons').initiated === null && row('Ostrons').giftsWaiting.join() === '1,2,3' &&
      plain.pledged === false && plain.giftsWaiting.length === 0;
  });
  // (2026-12-19, polish pass) The syndicates low on trade-ins share one tip, in the place the first one's stood.
  T('Standing: syndicates low on trade-ins share one "Worth knowing" line', () => {
    const many = run({ MiscItems: [] }), lows = many.factions.filter(r => !r.noStanding && !r.hostile && r.stashValue < many.dailyCap && r.stashValue < r.roomToCap && r.items.length > 0);
    const joint = many.tips.filter(t => /^Low on trade-ins/.test(t.text)), single = many.tips.filter(t => /you're low/.test(t.text));
    // Made up: no trade-ins held, so Steel Meridian, Red Veil and Ostrons are low (New Loka is hostile, so passed over).
    return lows.length === 3 && joint.length === 1 && single.length === 0 && joint[0].kind === 'low' &&
      lows.every(r => joint[0].text.includes(r.name + ' (' + r.stashValue.toLocaleString('en-US') + ')')) && /under one day's limit \(27,000\)/.test(joint[0].text);
  });  // (Index plan, the one rule) opts.owned (Ebisu: PantheonProgress.isOwned on the built account) also marks wares owned.
  T('Standing: opts.owned marks a ware, or the gear it makes, owned (the one rule); the raw inventory stays the fallback', () => {
    const k = row(run(null, { owned: id => id === '/Lotus/BpB' || id === '/Lotus/GearA' }), 'KahlTag').shop, plain = row(run(null, { owned: 'not a function' }), 'KahlTag').shop;
    return k.wares[1].owned && k.wares[0].productOwned && plain.wares[0].owned && !plain.wares[1].owned;
  });
})(window.PantheonTest);
