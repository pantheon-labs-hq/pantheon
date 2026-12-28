// Pantheon engine: syndicate standing and trade-ins (plan 24 step 1, the page Ebisu). Pure functions.
// A port of the Syndicates & Vendors tool's report (its Get-SyndicateReport), rule for rule, so the same inventory
// gives the same numbers: rank bands, the daily limit, what each trade-in is worth, how far to max, Kahl's weeks of
// Stock, Nightwave, and the tips. The facts no feed gives come from app/data/wiki/standing.json (config below).
// report(inv, config, opts): inv is the account's inventory as the helper keeps it; opts = { now (unix ms),
// snapshotAt (unix ms: when the inventory was saved), name: id => display name (the game data's; needed for fish) }.
'use strict';

(function (global) {
  const DOG_TAGS = '/Lotus/Types/Items/SyndicateDogTags/';
  const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? 0 : Math.trunc(Number(v)));
  const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k) && o[k] != null;
  // (2026-12-19, polish pass 2) A syndicate's name in the middle of a tip: "best on the Quills" (PantheonLabels.inSentence).
  const mid = n => (global.PantheonLabels && global.PantheonLabels.inSentence ? global.PantheonLabels.inSentence(n) : n);
  const fmt = n => Math.round(Number(n) || 0).toLocaleString(PantheonFormat.locale());
  // One decimal, halves to the even digit (as the tool this is checked against rounds).
  function round1(v) {
    const x = v * 10, f = Math.floor(x), d = x - f;
    if (Math.abs(d - 0.5) < 1e-9) return (f % 2 === 0 ? f : f + 1) / 10;
    return Math.round(x) / 10;
  }

  // The last daily reset at or before now (00:00 UTC by the config).
  function lastReset(now, hour) {
    const d = new Date(now);
    let r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour || 0);
    if (r > now) r -= 86400000;
    return r;
  }
  // Total standing at the top of a rank, counting every rank from 0 up (the inventory's standing is cumulative).
  function cumulativeMax(table, rank) {
    let sum = 0;
    for (let i = 0; i <= rank; i++) if (has(table, String(i))) sum += num(table[String(i)]);
    return sum;
  }
  // (Bug hunt 2026-12-17, BH-007) The standing is read as at least the bottom of the rank the file gives. The game
  // keeps the two in step; a damaged file that does not (rank 5 with 100,000) showed "-140,000 / 132,000 in this rank"
  // and standing still to max at the top rank.
  function atLeastRank(table, rank, standing) {
    return rank > 0 ? Math.max(standing, cumulativeMax(table, rank - 1)) : standing;
  }
  // Cumulative standing as the game shows it: standing within the current rank, and that rank's limit.
  // 295,449 at rank 5 -> 55,449 / 132,000; -71,000 at rank -2 -> -44,000 / -44,000.
  function rankStanding(config, table, rank, standing) {
    if (rank >= 0) {
      const below = rank > 0 ? cumulativeMax(table, rank - 1) : 0;
      return { value: standing - below, limit: has(table, String(rank)) ? num(table[String(rank)]) : null };
    }
    const mins = config.rankMinStanding || {};
    let offset = Math.abs(num(mins['0']));
    for (let k = -1; k > rank; k--) offset += Math.abs(num(mins[String(k)]));
    return { value: standing + offset, limit: num(mins[String(rank)]) };
  }
  const fishSize = type => (/Large/.test(type) ? 2 : /Medium/.test(type) ? 1 : 0);
  const fishBase = type => type.replace(/(Large|Medium)?Item(Large|Medium)?$/, 'Item');

  function report(inv, config, opts) {
    const o = opts || {}, I = inv || {}, C = config || {};
    const now = Number(o.now) || Date.now();
    const nameOf = typeof o.name === 'function' ? o.name : () => null;
    const counts = new Map();
    for (const e of Array.isArray(I.MiscItems) ? I.MiscItems : []) if (e && e.ItemType) counts.set(String(e.ItemType), num(e.ItemCount));
    const count = id => counts.get(id) || 0;
    // What is held anywhere (for Kahl's wares) and what has mastery XP.
    const held = new Set(), mastered = new Set();
    for (const [key, value] of Object.entries(I)) {
      if (!Array.isArray(value)) continue;
      for (const e of value) if (e && typeof e === 'object' && e.ItemType) held.add(String(e.ItemType));
      if (key === 'XPInfo') for (const e of value) if (e && e.ItemType) mastered.add(String(e.ItemType));
    }
    const aff = new Map();
    for (const a of Array.isArray(I.Affiliations) ? I.Affiliations : []) if (a && a.Tag) aff.set(String(a.Tag), a);

    const mr = num(I.PlayerLevel);
    const capRule = C.dailyCap || { base: 16000, perMasteryRank: 500, resetHourUtc: 0 };
    const cap = num(capRule.base) + num(capRule.perMasteryRank) * mr;
    const resetAt = lastReset(now, num(capRule.resetHourUtc));
    // An inventory saved before the last reset no longer says what is left today: the full limit is assumed.
    const stale = !o.snapshotAt || Number(o.snapshotAt) < resetAt;
    const leftFor = field => (stale || !has(I, field) ? cap : Math.min(num(I[field]), cap));
    const days = v => (cap > 0 ? round1(v / cap) : 0);

    const freeGiftsWaiting = a => {
      const used = new Set((a && Array.isArray(a.FreeFavorsUsed) ? a.FreeFavorsUsed : []).map(Number));
      return (a && Array.isArray(a.FreeFavorsEarned) ? a.FreeFavorsEarned : []).map(Number).filter(n => Number.isFinite(n) && !used.has(n)).sort((x, y) => x - y);
    };
    const rows = [];
    for (const f of C.factions || []) {
      const a = aff.get(f.tag);
      const rank = a ? num(a.Title) : 0;
      const table = f.rankMax || C.rankMaxStanding || {};
      const standing = atLeastRank(table, rank, a ? num(a.Standing) : 0);
      const maxRank = num(f.maxRank), noStanding = !!f.noStanding;
      const accountCap = has(f, 'maxStanding') ? num(f.maxStanding) : noStanding ? 0 : cumulativeMax(table, maxRank);
      const room = noStanding ? 0 : Math.max(0, accountCap - standing);
      const currencies = (f.currencies || []).map(c => ({ name: c.name, count: c.field ? num(I[c.field]) : count(c.type), type: c.type || null, noNotice: !!c.noNotice }));
      const isRelay = has(f, 'medallions');

      const items = [];
      if (isRelay) for (const t of C.medallionTiers || []) {
        const type = DOG_TAGS + f.medallions + t.suffix, n = count(type);
        items.push({ type, name: nameOf(type) || t.tier + ' medallion', kind: 'Medallion', tier: t.tier, count: n, each: num(t.standing), value: n * num(t.standing) });
      }
      for (const it of f.items || []) {
        const n = count(it.type);
        items.push({ type: it.type, name: it.name, kind: it.kind || 'Item', tier: '', count: n, each: num(it.standing), value: n * num(it.standing) });
      }
      if (f.fish) {
        const folder = (C.fishFolders || {})[f.fish], values = (C.fishValues || {})[f.fish] || {};
        for (const type of [...counts.keys()].filter(t => folder && t.startsWith(folder) && !t.includes('/FishParts/')).sort()) {
          const base = fishBase(type), species = nameOf(base);
          if (!species || !values[species]) continue;   // boots and other things that are not fish
          const size = fishSize(type), each = num(values[species][size]);
          items.push({ type: base, species, name: species + ' (' + ['S', 'M', 'L'][size] + ')', kind: 'Fish', tier: '', count: count(type), each, value: count(type) * each });
        }
      }
      const stash = items.reduce((s, i) => s + i.value, 0);
      const usable = Math.min(stash, room);
      const left = has(f, 'daily') ? leftFor(f.daily) : null;

      let shop = null;
      if (f.shop) {
        const stock = currencies.length ? currencies[0].count : 0;
        // (Index plan, the one rule) opts.owned(id), when given (Ebisu: PantheonProgress.isOwned on the built account), says
        // whether a ware or the gear it makes is owned; the raw inventory's held and XP lists stay as the fallback (the helper).
        const ownedBy = typeof o.owned === 'function' ? o.owned : null;
        const isHeld = w => (w.type ? held.has(w.type) || !!(ownedBy && ownedBy(w.type)) : [...held].some(t => t.endsWith(w.typeEndsWith || '\u0000')));
        const wares = (f.shop.wares || []).map(w => ({ name: w.name, cost: num(w.cost), rank: num(w.rank), owned: isHeld(w), productOwned: !!w.product && (held.has(w.product) || mastered.has(w.product) || !!(ownedBy && ownedBy(w.product))), locked: num(w.rank) > rank }));
        const need = wares.filter(w => !w.owned), fresh = need.filter(w => !w.productOwned);
        const needAll = need.reduce((s, w) => s + w.cost, 0), needNew = fresh.reduce((s, w) => s + w.cost, 0);
        const perWeek = num(f.shop.stockPerWeek) || 1;
        shop = { vendor: f.shop.vendor, stock, perWeek, wares, needAll, needNew, countAll: need.length, countNew: fresh.length,
          weeksAll: Math.ceil(Math.max(0, needAll - stock) / perWeek), weeksNew: Math.ceil(Math.max(0, needNew - stock) / perWeek) };
      }
      const rs = noStanding ? { value: null, limit: null } : maxRank === 0 ? { value: standing, limit: accountCap } : rankStanding(C, table, rank, standing);
      const roomBeforeRankUp = !noStanding && maxRank > 0 && rank >= 0 && rank < maxRank ? Math.max(0, cumulativeMax(table, rank) - standing) : null;

      rows.push({
        group: f.group, name: f.name, tag: f.tag, rank, maxRank, location: f.location || null, eventMatch: f.eventMatch || null,
        standing, accountCap, roomToCap: room, maxed: noStanding ? rank >= maxRank : room === 0, hostile: rank < 0,
        noDailyLimit: !!f.noDailyLimit, noStanding, shopOnly: !!f.shopOnly, currencies, hasDailyLimit: left != null,
        rankStanding: rs.value, rankLimit: rs.limit, shop, countsTowardLimit: !isRelay, dailyLimit: cap, leftToday: left, sharedLimit: isRelay,
        items, stashValue: stash, usable, wasted: stash - usable,
        daysToCap: days(room), daysToUseUp: isRelay ? 0 : days(stash), timesOverMax: room > 0 ? round1(stash / room) : null,
        stashInDaysOfLimit: days(stash), daysToCapAfterStash: days(Math.max(0, room - usable)), roomBeforeRankUp,
        note: f.note || null, tradeInVendor: f.tradeInVendor || null,
        // (s58, plan 39 B) The syndicate the player is pledged to (SupportedSyndicate); whether a Relay syndicate's
        // initiation is done (Affiliations[].Initiated [?]: Relay syndicates never joined lack it; null for the
        // others, whose entries mostly lack it); the ranks whose free gift is earned but not taken
        // (FreeFavorsEarned minus FreeFavorsUsed [?]).
        pledged: !!I.SupportedSyndicate && I.SupportedSyndicate === f.tag,
        initiated: isRelay ? !!(a && a.Initiated === true) : null,
        giftsWaiting: freeGiftsWaiting(a)
      });
    }

    // New since a game update: syndicates in the inventory the table does not know, and things named like trade-ins
    // that no faction here takes.
    const known = new Set((C.factions || []).map(f => f.tag).concat(C.ignoredTags || []));
    const usedDaily = new Set((C.factions || []).map(f => f.daily).filter(Boolean));
    const keyOf = s => String(s).toLowerCase().replace(/\(.*?\)/g, '').replace(/^the /, '').replace(/syndicate/g, '').replace(/[^a-z0-9]/g, '');
    for (const tag of [...aff.keys()].sort()) {
      if (known.has(tag) || /^RadioLegion/.test(tag)) continue;
      const a = aff.get(tag), rank = num(a.Title), table = C.rankMaxStanding || {}, standing = atLeastRank(table, rank, num(a.Standing));
      const maxRank = Math.max(5, rank), accountCap = cumulativeMax(table, maxRank), room = Math.max(0, accountCap - standing);
      const k = keyOf(tag);
      const daily = Object.keys(I).find(p => /^DailyAffiliation./.test(p) && !usedDaily.has(p) && keyOf(p.replace(/^DailyAffiliation/, '')).length >= 3 && k.includes(keyOf(p.replace(/^DailyAffiliation/, '')))) || null;
      const left = daily ? leftFor(daily) : null, rs = rankStanding(C, table, rank, standing);
      rows.push({
        group: 'New', name: tag.replace(/Syndicate$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').trim(), tag, rank, maxRank, location: null, eventMatch: null,
        standing, accountCap, roomToCap: room, maxed: room === 0, hostile: rank < 0, noDailyLimit: false, noStanding: false, shopOnly: false, currencies: [], hasDailyLimit: left != null,
        rankStanding: rs.value, rankLimit: rs.limit, shop: null, countsTowardLimit: true, dailyLimit: cap, leftToday: left, sharedLimit: false,
        items: [], stashValue: 0, usable: 0, wasted: 0, daysToCap: days(room), daysToUseUp: 0, timesOverMax: null, stashInDaysOfLimit: 0, daysToCapAfterStash: days(room),
        roomBeforeRankUp: rank >= 0 && rank < maxRank ? Math.max(0, cumulativeMax(table, rank) - standing) : null,
        note: 'New since the update: found in your inventory (' + tag + '). Ranks, standing limits and the daily limit are the usual ones until checked.',
        tradeInVendor: null, source: 'inventory'
      });
    }
    const tracked = new Set((C.flexible || []).map(x => x.type).concat(C.ignoredItems || []));
    for (const f of C.factions || []) {
      if (has(f, 'medallions')) for (const t of C.medallionTiers || []) tracked.add(DOG_TAGS + f.medallions + t.suffix);
      for (const it of f.items || []) tracked.add(it.type);
      for (const c of f.currencies || []) if (c.type) tracked.add(c.type);
    }
    const possible = [...counts.keys()].sort().filter(t => !tracked.has(t) && /DogTag|Standing\w*Item/i.test(t) && count(t) > 0)
      .map(t => ({ type: t, name: nameOf(t) || (typeof PantheonLabels !== 'undefined' ? PantheonLabels.name(t) : t.split('/').pop().replace(/([a-z])([A-Z])/g, '$1 $2')), kind: 'Item', tier: '', count: count(t), each: 0, value: 0 }));
    if (possible.length) rows.push({
      group: 'New', name: 'Possible new trade-ins', tag: 'NewTradeIns', rank: 0, maxRank: 0, location: null, eventMatch: null, standing: 0, accountCap: 0, roomToCap: 0, maxed: false, hostile: false,
      noDailyLimit: true, noStanding: true, shopOnly: false, currencies: [], hasDailyLimit: false, rankStanding: null, rankLimit: null, shop: null, countsTowardLimit: false,
      dailyLimit: cap, leftToday: null, sharedLimit: false, items: possible, stashValue: 0, usable: 0, wasted: 0, daysToCap: 0, daysToUseUp: 0, timesOverMax: null,
      stashInDaysOfLimit: 0, daysToCapAfterStash: 0, roomBeforeRankUp: null,
      note: 'Items named like trade-ins that no faction here takes yet. Their standing value isn\'t known until the wiki lists it.', tradeInVendor: null, source: 'items'
    });

    // Trade-ins more than one faction takes: best spent where the most room is left after that faction's own.
    const flexible = (C.flexible || []).map(x => {
      const n = count(x.type), accepts = rows.filter(r => (x.accepts || []).includes(r.tag));
      const best = accepts.filter(r => !r.hostile && !r.maxed).sort((p, q) => (q.roomToCap - q.usable) - (p.roomToCap - p.usable))[0] || null;
      return { type: x.type, name: x.name, count: n, each: num(x.standing), value: n * num(x.standing), accepts: accepts.map(r => r.name),
        bestTarget: best ? best.name : null, bestRoom: best ? Math.max(0, best.roomToCap - best.usable) : 0, days: days(n * num(x.standing)) };
    });

    // Nightwave: one entry per season the inventory has standing in; a season the table does not list is the newest.
    const nw = C.nightwave || { seasons: [] }, per = num(nw.standingPerRank) || 10000;
    const knownSeason = new Map((nw.seasons || []).map(s => [s.tag, s]));
    const unknown = [...aff.keys()].filter(t => /^RadioLegion/.test(t) && !knownSeason.has(t)).sort();
    const currentTag = unknown.length ? unknown[unknown.length - 1] : nw.current;
    const seasons = [];
    for (const tag of (nw.seasons || []).map(s => s.tag).concat(unknown)) {
      const a = aff.get(tag);
      if (!a) continue;
      const def = knownSeason.get(tag) || null, ranks = def && def.ranks ? num(def.ranks) : num(nw.ranks) || 30;
      const st = num(a.Standing), rk = num(a.Title), credType = def ? '/Lotus/Types/Items/MiscItems/' + def.creds : null;
      const creds = credType ? count(credType) : 0, isCurrent = tag === currentTag;
      seasons.push({ tag, name: def ? def.name : 'New season (' + tag + ')', isCurrent, rank: rk, ranks, prestige: Math.max(0, rk - ranks), standing: st,
        toNextRank: Math.max(0, (rk + 1) * per - st), toFinalRank: Math.max(0, ranks * per - st), creds, credType, sellCredits: isCurrent ? 0 : creds * num(nw.oldCredSellCredits) });
    }
    const cur = seasons.find(s => s.isCurrent) || null;
    const oldCreds = seasons.filter(s => !s.isCurrent).reduce((s, x) => s + x.creds, 0), oldCredits = seasons.filter(s => !s.isCurrent).reduce((s, x) => s + x.sellCredits, 0);
    const nightwave = { current: cur, seasons, oldCreds, oldCredsCredits: oldCredits, standingPerRank: per, prestigeCreds: num(nw.prestigeCreds) };
    if (cur) rows.push({
      group: 'Other syndicates', name: 'Nightwave Cred Offerings', tag: 'NightwaveShop', rank: 0, maxRank: 0, location: null, eventMatch: null, standing: 0, accountCap: 0, roomToCap: 0, maxed: true, hostile: false,
      noDailyLimit: true, noStanding: true, shopOnly: true, hasDailyLimit: false, currencies: [{ name: cur.name + ' Creds', count: cur.creds, type: cur.credType, noNotice: false }],
      rankStanding: null, rankLimit: null, shop: null, countsTowardLimit: false, dailyLimit: cap, leftToday: null, sharedLimit: false, items: [], stashValue: 0, usable: 0, wasted: 0,
      daysToCap: 0, daysToUseUp: 0, timesOverMax: null, stashInDaysOfLimit: 0, daysToCapAfterStash: 0, roomBeforeRankUp: null,
      note: 'Nightwave\'s shop (' + cur.name + '). It takes only this season\'s creds; creds from ended seasons can only be sold.', tradeInVendor: null
    });

    // Tips. Standing is spent at vendors, so trade-ins beyond max standing are not lost: they top it up after spending.
    const tips = [], tip = (group, kind, text) => tips.push({ group, kind, text });
    // (2026-12-19, polish pass) The syndicates low on trade-ins share one line, where the first one's tip stood: on an
    // account holding few trade-ins "Worth knowing" opened with ten copies of "<name>: you're low. ...".
    const lowOnes = []; let lowAt = -1;
    for (const r of rows) {
      if (r.shop) {
        const sh = r.shop;
        if (sh.countAll === 0) tip(r.group, 'covered', r.name + ': you own everything ' + sh.vendor + ' sells. ' + sh.stock + ' Stock spare.');
        else {
          tip(r.group, 'low', r.name + ': ' + sh.vendor + '\'s ' + sh.countAll + ' unowned wares cost ' + fmt(sh.needAll) + ' Stock (you have ' + sh.stock + '): about ' + sh.weeksAll + ' weeks of Break Narmer at ' + sh.perWeek + ' a week.');
          if (sh.countNew < sh.countAll) tip(r.group, 'flex', r.name + ': ' + (sh.countAll - sh.countNew) + ' of those are blueprints for gear you already own or mastered. Skipping them, you need ' + fmt(sh.needNew) + ' Stock, about ' + sh.weeksNew + ' weeks.');
        }
      }
      if (r.noStanding) continue;
      if (r.tag === 'LibrarySyndicate' && r.maxed) {
        const task = I.LibraryAvailableDailyTaskInfo, bonus = task && task.RewardStanding != null ? ' (+' + fmt(num(task.RewardStanding)) + ' today)' : '';
        tip(r.group, 'maxed', 'Cephalon Simaris is at its 125,000 limit. Spend some before turning in the daily Synthesis target' + bonus + ', or that standing is lost.');
        continue;
      }
      if (r.hostile) { if (r.stashValue > 0) tip(r.group, 'hostile', r.name + ': you are hostile (rank ' + r.rank + '). Check in-game before turning these in.'); continue; }
      if (r.maxed) { if (r.stashValue > 0) tip(r.group, 'maxed', r.name + ' is at max standing (' + fmt(r.standing) + '). Spend some at its vendors first; your ' + fmt(r.stashValue) + ' of trade-ins can refill it later.'); continue; }
      if (r.stashValue >= r.roomToCap && r.stashValue > 0) {
        // (BH2-018) No brackets inside brackets, and no "right away" when a rank-up stops the standing first.
        const rankFirst = r.roomBeforeRankUp != null && r.roomBeforeRankUp < Math.min(r.stashValue, r.roomToCap);
        const how = r.countsTowardLimit ? ' (' + r.daysToCap + PantheonFormat.word(r.daysToCap, ' day', ' days') + ' at the full daily limit).'
          : '. Medallions skip the daily limit' + (rankFirst ? '.' : ', so it can all go in today.');
        tip(r.group, 'covered', r.name + ': your trade-ins cover the last ' + fmt(r.roomToCap) + ' to max, ' + (r.timesOverMax >= 100 ? fmt(r.timesOverMax) : r.timesOverMax) + 'x over' + how);
      }
      if (r.roomBeforeRankUp != null && r.roomBeforeRankUp < Math.min(r.stashValue, r.roomToCap)) tip(r.group, 'rank', r.name + ': only ' + fmt(r.roomBeforeRankUp) + ' fits before the next rank-up (rank ' + r.rank + ' of ' + r.maxRank + ').');
      if (r.stashValue < cap && r.stashValue < r.roomToCap && r.items.length > 0) { if (lowAt < 0) lowAt = tips.length; lowOnes.push(r); }
      if (r.countsTowardLimit && r.daysToUseUp >= 30) tip(r.group, 'backlog', r.name + ': turning in everything at full limit takes ' + r.daysToUseUp + ' days. No need to farm more.');
      if (!r.countsTowardLimit && r.items.some(i => i.count > 0)) {
        const low = r.items.slice().sort((p, q) => p.count - q.count)[0];
        if (low.count < 5 && r.stashValue >= cap) tip(r.group, 'low', r.name + ': fewest of ' + low.name + ' (' + low.tier + ', ' + low.count + ' left).');
      }
    }
    if (lowOnes.length === 1) {
      const r = lowOnes[0];
      tips.splice(lowAt, 0, { group: r.group, kind: 'low', text: r.name + ': you\'re low. Trade-ins worth ' + fmt(r.stashValue) + ', under one day\'s limit (' + fmt(cap) + '), with ' + fmt(r.roomToCap) + ' still to max.' });
    } else if (lowOnes.length > 1) {
      tips.splice(lowAt, 0, { group: lowOnes[0].group, kind: 'low', text: 'Low on trade-ins, worth under one day\'s limit (' + fmt(cap) + '): ' + lowOnes.map(r => mid(r.name) + ' (' + fmt(r.stashValue) + ')').join(', ') + '.' });
    }
    for (const x of flexible) {
      if (x.count <= 0) continue;
      const first = rows.find(r => x.accepts.includes(r.name)), grp = first ? first.group : '';
      if (x.bestTarget && x.bestRoom > 0) tip(grp, 'flex', x.count + ' ' + x.name + 's (' + fmt(x.value) + ', count toward the limit): best on ' + mid(x.bestTarget) + ', which still needs ' + fmt(x.bestRoom) + ' to max after its own trade-ins.');
      else tip(grp, 'flex', x.count + ' ' + x.name + 's (' + fmt(x.value) + '): every faction that takes them (' + x.accepts.map(mid).join(', ') + ') is already covered by its own trade-ins. Keep them for after you spend standing.');
    }
    if (cur) {
      if (cur.rank < cur.ranks) tip('Nightwave', 'low', cur.name + ': ' + fmt(cur.toFinalRank) + ' standing to rank ' + cur.ranks + ' (' + (cur.ranks - cur.rank) + ' ranks of ' + fmt(per) + ').');
      else tip('Nightwave', 'covered', cur.name + ': all ' + cur.ranks + ' ranks done, plus ' + cur.prestige + ' prestige. ' + fmt(cur.toNextRank) + ' to the next prestige rank (' + nightwave.prestigeCreds + ' creds).');
      if (cur.creds > 0) tip('Nightwave', 'flex', 'You have ' + cur.creds + ' ' + cur.name + ' creds. Spend them before the season ends; after that they only sell for credits.');
    }
    if (oldCreds > 0) tip('Nightwave', 'backlog', fmt(oldCreds) + ' creds from ended seasons can only be sold now: ' + fmt(oldCredits) + ' credits in total, from your inventory.');

    return { masteryRank: mr, dailyCap: cap, capIsEstimated: stale, snapshotAt: o.snapshotAt || null, lastResetAt: resetAt, nextResetAt: resetAt + 86400000,
      credits: num(I.RegularCredits), regalAya: num(I.PrimeTokens), factions: rows, flexible, nightwave, locations: C.locations || [], relayLeftToday: leftFor('DailyAffiliation'), tips };
  }

  // The rows of a group as the page lays them out: the relay six, the hub factions by place, the others, operations, new.
  function groups(rep) {
    const rows = (rep && rep.factions) || [], order = ['Relay syndicates', 'Hub factions', 'Other syndicates', 'Operations', 'New'], out = [];
    for (const g of order) {
      const mine = rows.filter(r => r.group === g);
      if (!mine.length) continue;
      if (g !== 'Hub factions') { out.push({ group: g, place: null, rows: mine }); continue; }
      const places = (rep.locations || []).map(l => ({ key: l.key, name: l.name || l.key }));
      for (const p of places) { const here = mine.filter(r => r.location === p.key); if (here.length) out.push({ group: g, place: p.name, rows: here }); }
      const rest = mine.filter(r => !places.some(p => p.key === r.location));
      if (rest.length) out.push({ group: g, place: 'Elsewhere', rows: rest });
    }
    return out;
  }

  const api = { DOG_TAGS, round1, lastReset, cumulativeMax, rankStanding, fishSize, fishBase, report, groups };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonStanding = api;
})(typeof window !== 'undefined' ? window : globalThis);
