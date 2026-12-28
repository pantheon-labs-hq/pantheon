// Pantheon engine: shop wares (plan 24 steps 2 and 3, Ebisu). Pure functions over app/data/wiki/shops.json.
// The rules are the Syndicates & Vendors tool's (its BACKEND.md sections 6.4, 7, 8, 10 to 13): which game ids a ware
// stands for, how its price is read, how much of a currency you hold, whether you can afford it, whether you own it
// or have built what it makes, its buy limit, and whether it is in stock now.
// ctx (the context every ware of an account shares): { owned: PantheonOwned.index(...), traits: PantheonOwned.traits(...),
//   report: PantheonStanding.report(...), config: standing.json, table: prepare(shops.json), rot: stock facts or null, now,
//   read (optional): readIndex(...), the prices read from the shops' own panels }.
'use strict';

(function (global) {
  const O = () => global.PantheonOwned;
  const num = s => Number(String(s).replace(/,/g, ''));
  const DAY = 86400000;

  // ---- Stock that takes turns on a fixed loop (Bird 3's Archon Shard week by week; Eleanor's Coda batches) ----
  // Returns the table with those wares marked: rotation 'weekloop', rotIndex, rotAnchor, rotDays, rotCount.
  function prepare(table) {
    const t = table || {}, shops = t.shops || {};
    for (const tag of Object.keys(t.loops || {})) {
      const shop = shops[tag], L = t.loops[tag];
      if (!shop || !L || !L.match) continue;
      let re;
      try { re = new RegExp(L.match); } catch (e) { continue; }
      const days = L.days != null ? Number(L.days) : L.weeks != null ? 7 * Number(L.weeks) : 7;
      const batches = Array.isArray(L.batches) ? L.batches : null;
      const wares = (shop.wares || []).filter(w => re.test(String(w.name)));
      const count = batches ? batches.length : wares.length;
      let i = 0;
      for (const w of wares) {
        let idx = i;
        if (batches) {
          idx = -1;
          batches.forEach((names, b) => { for (const n of names || []) if (String(w.name).toLowerCase().indexOf(String(n).toLowerCase()) === 0) idx = b; });
          if (idx < 0) continue;
        }
        w.rotation = 'weekloop'; w.rotIndex = idx; w.rotAnchor = String(L.anchor); w.rotDays = days; w.rotCount = count;
        i++;
      }
    }
    return t;
  }
  // (s59) Shops read from the game's own screens before the wiki had them (app/data/shops-seen.json, the Tau
  // vendors). Each is added to the table only when the table has no shop with its tag, name or wiki title, so a
  // table built from the wiki once it lists them takes over by itself. Their limits come along; returns the table.
  function addSeen(table, seen) {
    const t = table || {}, add = (seen && seen.shops) || {};
    t.shops = t.shops || {};
    const key = s => PantheonCodex.nameKey(s);
    const have = new Set();
    for (const tag of Object.keys(t.shops)) { const s = t.shops[tag] || {}; have.add(key(tag)); if (s.name) have.add(key(s.name)); if (s.wikiTitle) have.add(key(s.wikiTitle)); }
    for (const tag of Object.keys(add)) {
      const s = add[tag];
      if (!s || have.has(key(tag)) || (s.name && have.has(key(s.name))) || (s.wikiTitle && have.has(key(s.wikiTitle)))) continue;
      t.shops[tag] = Object.assign({}, s, { seen: true, seenAt: seen.readAt || null });
      if (seen.limits && seen.limits[tag]) { t.limits = t.limits || {}; t.limits[tag] = seen.limits[tag]; }
    }
    return t;
  }
  // Whose turn it is on a loop: { index, next (unix ms when it changes) }.
  function loopTurn(anchor, days, count, now) {
    const a = Date.parse(String(anchor) + 'T00:00:00Z'), n = Math.floor((now - a) / (days * DAY));
    return { index: ((n % count) + count) % count, next: a + (n + 1) * days * DAY };
  }
  // Teshin's weekly offer: eight wares, one a week, from Monday 16 November 2020.
  function steelIndex(now) { return ((Math.floor((now - Date.UTC(2020, 10, 16)) / (7 * DAY)) % 8) + 8) % 8; }
  // The next change of a stock or a limit: tomorrow 00:00 UTC, next Monday 00:00 UTC, or the next 00 / 08 / 16 UTC.
  function rotationNext(every, now) {
    // (normalise, 2026-12-19) The resets from engine/time.js.
    const d = new Date(now), today = PantheonTime.utcDayStart(now);
    if (every === 'week') return PantheonTime.nextWeekStart(now);
    if (every === '8h') { const h = d.getUTCHours(); return today + (Math.floor(h / 8) + 1) * 8 * 3600000; }
    return today + DAY;
  }

  // ---- Which game ids a ware stands for ----
  function wareIds(w, traits) {
    const out = [];
    for (const t of (w && w.types) || []) if (t) out.push(O().plain(t));
    if (!out.length && w && w.name && traits && traits.byName) {
      // A ware the table could not link gets one exact look-up by its name, amounts aside ("10,000 Kuva" is Kuva).
      const n = String(w.name).replace(/^[\d,.]+\s*(x\s+)?/, '').replace(/\s*\([\d,.\s]+\)\s*$/, '').replace(/\s+x\s*\d+$/, '');
      const id = traits.byName.get(O().nameKey(n));
      if (id) out.push(id);
    }
    return out;
  }

  // ---- Prices ----
  // main: what you pay, all of it; options: every way to pay (main is the first).
  function prices(w) {
    const main = [], options = [], extra = w && w.extra ? String(w.extra) : '';
    if (w && w.cost != null && String(w.cost) !== '' && w.currency) main.push({ cost: Number(w.cost), currency: String(w.currency) });
    if (/^\s*\+/.test(extra)) {
      const re = /\+\s*([\d,]+)\s+([^+]+?)\s*(?=\+|$)/g;
      for (let m = re.exec(extra); m; m = re.exec(extra)) main.push({ cost: num(m[1]), currency: m[2].trim() });
    }
    if (main.length) options.push(main);
    const or = /^\s*or\s+([\d,]+)\s+(.+?)\s*$/.exec(extra);
    if (or) options.push([{ cost: num(or[1]), currency: or[2].trim() }]);
    return { main, options, extra };
  }
  // A random price from the wiki ("Random price, two of: 250-350 Agnovidisc, 100-140 Laudavi"): how many
  // currencies the game picks and each one's range; null when the text is not a random price.
  function randomPrice(text) {
    const t = String(text || '');
    if (!/^Random price/.test(t)) return null;
    const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5 };
    const m = /\b(one|two|three|four|five|\d+) of:\s*(.+)$/.exec(t);
    let pick = 0;
    const parts = [];
    if (m) {
      pick = WORDS[m[1]] || Number(m[1]) || 0;
      const re = /([\d,]+)\s*-\s*([\d,]+)\s+([^,]+?)\s*(?:,|$)/g;
      for (let p = re.exec(m[2]); p; p = re.exec(m[2])) parts.push({ lo: num(p[1]), hi: num(p[2]), name: p[3].trim() });
    }
    return { pick, parts };
  }
  // The game id a price's currency counts: a fixed one from the table, else the item with that name; a name that
  // only matches a part or blueprint ("Chassis") gives null unless the currency says Blueprint: a wrong count is
  // worse than none.
  function currencyId(currency, ctx) {
    const fixed = ((ctx.config && ctx.config.currencyIds) || []).find(c => c && c.name === currency && c.type);
    if (fixed) return fixed.type;
    const id = ctx.traits && ctx.traits.byName ? ctx.traits.byName.get(O().nameKey(currency)) : null;
    if (!id) return null;
    if (/\/Recipes\/|Component$|Blueprint$/.test(id) && !/blueprint/i.test(currency)) return null;
    return id;
  }
  // How much of a price's currency you hold for this shop; null when it cannot be counted.
  function heldCurrency(tag, row, currency, ctx) {
    const c = String(currency);
    if (c === 'standing') {
      if (!row || row.noStanding) return null;
      return row.maxRank > 0 && row.rankStanding != null ? row.rankStanding : row.standing;
    }
    if (/^[Cc]redits$/.test(c)) return ctx.report ? ctx.report.credits : null;
    if (c === 'Regal Aya') return ctx.report ? ctx.report.regalAya : null;
    for (const x of (row && row.currencies) || []) if (x && (x.name === c || (tag === 'NightwaveShop' && /Creds$/.test(String(x.name))))) return x.count;
    const id = currencyId(c, ctx);
    return id ? ctx.owned.countOf(id) : null;
  }
  // true when you hold every price of at least one way to pay; null when a currency cannot be counted.
  function canAfford(tag, row, p, ctx) {
    let unknown = false;
    for (const option of p.options) {
      let ok = true;
      for (const price of option) {
        const held = heldCurrency(tag, row, price.currency, ctx);
        if (held == null) { unknown = true; ok = false; break; }
        if (held < price.cost) { ok = false; break; }
      }
      if (ok) return true;
    }
    return unknown ? null : false;
  }

  // ---- Prices read from the screen (2026-12-25) ----
  // The helper keeps the price each confirm panel showed (/api/vendors/prices: week, rows). readIndex() keeps the rows
  // of this week that are sure (the row, and every currency on it) and are for one item: whether a quantity's panel
  // shows the price of one or of all is not known. config.rotations says how often a vendor's stock changes; a price
  // read before the last change is not used. Returns Map(ware's name key -> [{ vendor, at, parts: [{ cost, currency }] }]).
  function readIndex(prices, now) {
    const out = new Map(), week = prices && prices.week;
    for (const r of (prices && prices.rows) || []) {
      if (!r || !r.item || !r.vendor || r.uncertain || Number(r.qty) > 1 || (week && r.week !== week)) continue;
      const at = Number(r.lastAt) || 0, costs = Array.isArray(r.costs) ? r.costs : [];
      if (!at || at > now + DAY || !costs.length || costs.some(c => !c || c.uncertain || !c.currency || !(Number(c.amount) > 0))) continue;
      const k = O().nameKey(r.item);
      if (!out.has(k)) out.set(k, []);
      out.get(k).push({ vendor: String(r.vendor), at, parts: costs.map(c => ({ cost: Number(c.amount), currency: PantheonVocab.currencyWord(c.currency) })) });
    }
    return out;
  }
  // The start of the stock that is on sale now ('day', '8h', 'week').
  function rotationStart(every, now) { return rotationNext(every, now) - (every === '8h' ? 8 * 3600000 : every === 'day' ? DAY : 7 * DAY); }
  const vendorKey = v => O().nameKey(String(v || '').replace(/\s*\([^)]*\)\s*$/, ''));
  // The newest price read for a ware in its present stock, or null. w: { name, vendor }; shop: { tag or name }. The log
  // names a vendor shorter than the wiki does at times ("Yonta" for "Archimedean Yonta", "Kaya" for "Kaya Velasco"); a vendor not named fits nothing.
  function readPrice(w, shop, read, config, now) {
    const hits = read && w ? read.get(O().nameKey(w.name)) : null;
    if (!hits) return null;
    const mine = [vendorKey(w.vendor), vendorKey(shop && shop.name)].filter(Boolean);
    const fits = v => { const k = vendorKey(v); return k.length > 2 && mine.some(m => m === k || m.startsWith(k) || m.endsWith(k)); };
    const rule = ((config && config.rotations) || []).find(r => r && shop && r.shop === shop.tag && vendorKey(r.vendor) === vendorKey(w.vendor));
    const from = rotationStart(rule ? rule.every : 'week', now);
    return hits.filter(h => fits(h.vendor) && h.at >= from).sort((a, b) => b.at - a.at)[0] || null;
  }
  const sameParts = (a, b) => a.length === b.length && a.every(x => b.some(y => y.currency === x.currency && y.cost === x.cost));

  // ---- Buy limits ----
  // { per, n, short ('1/wk'), text, next (unix ms of the reset, when it resets on a clock) } or null.
  function limit(tag, w, ctx) {
    const rules = ctx.table && ctx.table.limits ? ctx.table.limits[tag] : null;
    if (!rules || !w) return null;
    for (const x of rules) {
      let ok = false;
      try { ok = new RegExp(x.match).test(String(w.name)) && (!x.vendor || new RegExp(x.vendor).test(String(w.vendor || ''))); } catch (e) { ok = false; }
      if (!ok) continue;
      const n = Number(x.limit) || 1, now = ctx.now;
      if (x.per === 'day') return { per: 'day', n, short: n + '/day', text: 'Limited: ' + n + ' a day. Resets every day at 00:00 UTC.', next: rotationNext('day', now) };
      if (x.per === '8h') return { per: '8h', n, short: n + '/8h', text: 'Limited: ' + n + ' every 8 hours (probably at 00:00, 08:00 and 16:00 UTC; the wiki does not say which hours).', next: rotationNext('8h', now) };
      if (x.per === 'restock') return { per: 'restock', n, short: n + '/restock', text: 'Limited: ' + n + ' until the vendor restocks' + (x.every ? ' (' + x.every + ')' : '') + '.', next: null };
      if (x.per === 'visit') return { per: 'visit', n, short: n + '/visit', text: 'Limited: ' + n + ' each time Baro visits.', next: null };
      if (x.per === 'once') return { per: 'once', n, short: n === 1 ? 'once' : n + ' max', next: null,
        text: x.scope === 'operation' ? 'Limited: ' + n + ' in total for the whole operation.' : n === 1 ? 'Limited: can be bought only once, ever.' : 'Limited: ' + n + ' in total, ever.' };
      return { per: 'week', n, short: n + '/wk', text: 'Limited: ' + n + ' a week. Resets every Monday at 00:00 UTC.', next: rotationNext('week', now) };
    }
    return null;
  }

  // ---- Stock: 'perm' (always sold), 'now' (in this rotation), 'out' (not this rotation), 'unknown' ----
  // rot (from the world state and the wiki, engine/rotations.js): { baro: { active, keys: Set of name keys } | null,
  //   acrithis: { picks: [match] } | null, operations: match => 'live' | 'announced' | 'none', known: bool }.
  function state(w, ctx) {
    const kind = (w && w.rotation) || 'permanent', rot = ctx.rot || null, now = ctx.now;
    if (kind === 'permanent') return 'perm';
    if (kind === 'varzia') return 'now';
    if (kind === 'steelpath') return w.rotIndex != null ? (Number(w.rotIndex) === steelIndex(now) ? 'now' : 'out') : 'unknown';
    if (kind === 'weekloop') { try { return Number(w.rotIndex) === loopTurn(w.rotAnchor, Number(w.rotDays), Number(w.rotCount), now).index ? 'now' : 'out'; } catch (e) { return 'unknown'; } }
    if (kind === 'acrithis') return rot && rot.acrithis ? (rot.acrithis.picks.indexOf(w.rotMatch) >= 0 ? 'now' : 'out') : 'unknown';
    if (kind === 'baro') return rot && rot.baro ? (rot.baro.active && rot.baro.keys.has(O().nameKey(w.name)) ? 'now' : 'out') : 'unknown';
    if (kind === 'event') return rot && typeof rot.operations === 'function' ? (w.rotMatch && rot.operations(String(w.rotMatch)) === 'live' ? 'now' : 'out') : 'unknown';
    return 'unknown';
  }

  // ---- One ware as a shop screen shows it ----
  function tile(w, tag, row, ctx) {
    const owned = ctx.owned, tr = ctx.traits, ids = wareIds(w, tr), linked = ((w && w.types) || []).some(Boolean);
    // Resources and consumables are counted, never "owned": you can always buy more.
    let own = ids.some(t => owned.held.has(t) && !owned.stacks.has(t));
    if (own && w.allTypes) own = ids.every(t => owned.held.has(t));   // a bundle or set: every part
    let count = 0, stack = false;
    for (const t of ids) { count += owned.countOf(t); if (owned.stacks.has(t)) stack = true; }
    const myRank = row ? row.rank : 0;
    const locked = w.rank != null && Number(w.rank) > myRank;
    let p = prices(w), st = state(w, ctx);
    const random = w.cost == null && w.extra ? randomPrice(w.extra) : null, lim = limit(tag, w, ctx);
    // (2026-12-25) What the shop's own panel showed: the price of a ware the table has none for, and the sign that a
    // ware whose stock nobody publishes is on sale now. Where the table has another price neither is taken as right.
    const shop = ctx.read && ctx.table && ctx.table.shops ? ctx.table.shops[tag] : null;
    const seen = shop ? readPrice(w, { tag, name: shop.name }, ctx.read, ctx.config, ctx.now) : null;
    const differs = !!(seen && p.options.length && !p.options.some(o => sameParts(o, seen.parts)));
    if (seen && !p.options.length) p = { main: seen.parts, options: [seen.parts], extra: p.extra };
    if (seen && st === 'unknown') st = 'now';
    // What a blueprint builds; a part blueprint goes one step further to the finished item (Vauban Systems -> Vauban).
    let prodId = O().plain(w.product || '');
    if (!prodId) for (const t of ids) if (tr.product.has(t)) { prodId = tr.product.get(t); break; }
    const isBlueprint = !!(prodId && (w.blueprint || /blueprint$/i.test(String(w.name)) || (ids.length && tr.product.has(ids[0]))));
    const finalId = isBlueprint && tr.product.has(prodId) ? tr.product.get(prodId) : null;
    const mastery = O().masteryInfo(owned, tr, isBlueprint ? (finalId || prodId) : ids[0]);
    let prodCount = 0, prodHeld = false;
    if (isBlueprint) for (const id of tr.sameName(prodId)) { prodCount += owned.countOf(id); if (owned.held.has(id)) prodHeld = true; }
    const finalHeld = !!(finalId && (owned.held.has(finalId) || owned.xp.has(finalId)));
    const usedIn = isBlueprint && prodId && owned.usedParts.has(prodId) ? owned.usedParts.get(prodId) : null;
    let built = isBlueprint && (prodCount > 0 || !!(mastery && mastery.started) || prodHeld || finalHeld || !!usedIn);
    let productOwned = isBlueprint && (prodCount > 0 || prodHeld || finalHeld || !!usedIn);
    // A reusable blueprint stays after building: you only buy it once, and what it builds says nothing about that.
    const reusable = ids.some(t => tr.reusable.has(t));
    if (reusable) { built = false; productOwned = false; }
    // Rotating wares in stock first, then the other rotating ones, then wares with a limit, then the rest.
    const prio = st === 'now' ? 0 : st === 'out' || st === 'unknown' ? 1 : lim ? 2 : 3;
    // (s57, plan 33) Mods and arcanes: your copies at each rank ([{ rank, count }], lowest rank first), for the
    // tile's callout; null for anything else.
    let copies = null;
    for (const t of ids) {
      const m = owned.rankCounts ? owned.rankCounts.get(t) : null;
      if (m) { copies = [...m.entries()].filter(e => e[1] > 0).map(([rank, n]) => ({ rank, count: n })).sort((a, b) => a.rank - b.rank); break; }
    }
    // The wiki page: a blueprint's is the item it builds (Styanax Systems Blueprint -> Styanax).
    let wiki = String(w.name);
    if (isBlueprint && tr.nameOf) { const bn = tr.nameOf(finalId || prodId); if (bn) wiki = bn; }
    return { ware: w, ids, linked, owned: own, count, stack, locked, prices: p, random, afford: p.options.length && !differs ? canAfford(tag, row, p, ctx) : null,
      read: seen ? { at: seen.at, parts: seen.parts, differs } : null,
      state: st, limit: lim, prio, isBlueprint, product: prodId || null, finalId, built, productOwned, reusable, mastery, usedIn,
      productHave: !!(w.product && (owned.held.has(O().plain(w.product)) || owned.mastered.has(O().plain(w.product)))),
      trade: !!w.trade, copies, wikiName: wikiName(wiki),
      // (plan 33 step 5) a Coda or Tenet weapon's element bonus this turn, while it is on sale (ctx.valence: valence())
      valence: ctx.valence && st !== 'out' ? ctx.valence.get(String(w.name)) || null : null };
  }
  // Every ware of a shop as tiles (the rows of a shop screen).
  function tiles(tag, ctx) {
    const shop = ctx.table && ctx.table.shops ? ctx.table.shops[tag] : null;
    if (!shop) return [];
    const row = ctx.report ? ctx.report.factions.find(r => r.tag === tag) || null : null;
    return (shop.wares || []).map(w => tile(w, tag, row, ctx));
  }
  // What the wares you do not own cost, per currency (main prices; wares not linked to an item are left out, since
  // whether you own them is not known). Standing first. unpriced: the wares you do not own that have no known price
  // (BH2-017: counted, so a summary that names how many are priced still adds up).
  function totals(list) {
    const sum = new Map();
    let wares = 0, unpriced = 0;
    for (const t of list) {
      if (!t.linked || t.owned || t.state === 'out') continue;
      if (!t.prices.main.length) { unpriced++; continue; }
      wares++;
      for (const p of t.prices.main) sum.set(p.currency, (sum.get(p.currency) || 0) + p.cost);
    }
    const out = [...sum.entries()].map(([currency, cost]) => ({ currency, cost })).sort((a, b) => (a.currency === 'standing' ? -1 : b.currency === 'standing' ? 1 : b.cost - a.cost));
    return { wares, unpriced, costs: out };
  }
  // The currencies a list of wares costs (second and "or" prices too), the most used first, with what you hold.
  function currencies(tag, row, list, ctx) {
    const use = new Map();
    for (const t of list) for (const option of t.prices.options) for (const p of option) use.set(p.currency, (use.get(p.currency) || 0) + 1);
    return [...use.entries()].sort((a, b) => b[1] - a[1]).map(([currency, wares]) => ({ currency, wares, held: heldCurrency(tag, row, currency, ctx) }));
  }
  // The headings of a shop screen: rotating wares in stock, the others that rotate, limited per reset, limited in
  // total, then by the shop's own groups or by rank. Returns [{ title, locked, tiles }].
  function sections(list, row) {
    const myRank = row ? row.rank : 0, out = [], put = (title, items, locked) => { if (items.length) out.push({ title, locked: !!locked, tiles: items }); };
    put('In stock now', list.filter(t => t.state === 'now'));
    put('Rotating: not on sale now', list.filter(t => t.state === 'out'));
    put('Rotating: the game does not publish what is on sale', list.filter(t => t.state === 'unknown'));
    const rest = list.filter(t => t.state === 'perm');
    put('Limited, and the limit resets', rest.filter(t => t.limit && t.limit.per !== 'once'));
    put('Limited in total', rest.filter(t => t.limit && t.limit.per === 'once'));
    const plainOnes = rest.filter(t => !t.limit);
    if (plainOnes.some(t => t.ware.group)) {
      const groups = [];
      for (const t of plainOnes) { const g = t.ware.group || 'Other'; if (groups.indexOf(g) < 0) groups.push(g); }
      for (const g of groups) put(g, plainOnes.filter(t => (t.ware.group || 'Other') === g));
    } else {
      const ranks = [];
      for (const t of plainOnes) { const r = t.ware.rank == null ? null : Number(t.ware.rank); if (ranks.indexOf(r) < 0) ranks.push(r); }
      ranks.sort((a, b) => (a == null ? 1 : b == null ? -1 : a - b));
      for (const r of ranks) {
        const items = plainOnes.filter(t => (t.ware.rank == null ? null : Number(t.ware.rank)) === r);
        const title = r == null ? 'Available at any rank' : 'Rank ' + r + (items[0].ware.rankTitle ? ': ' + items[0].ware.rankTitle : '');
        put(title, items, r != null && r > myRank);
      }
    }
    return out;
  }
  // A price in words: "5,000 standing", "100 Orokin Ducats + 25,000 credits", "10 Emerald Talent or 10 Crimson Talent".
  function priceText(p) {
    const fmt = n => Math.round(n).toLocaleString(PantheonFormat.locale());
    return p.options.map(o => o.map(x => fmt(x.cost) + ' ' + x.currency).join(' + ')).join(' or ');
  }

  // ---- The shopping list and "Can buy now" (plan 24 step 4) ----
  // A ware is known by its shop, vendor, name and price (the same thing can be sold twice).
  function wareKey(tag, w) { return [tag, w.vendor || '', w.name, w.cost == null ? '' : w.cost, w.currency || ''].join('|'); }
  // A saved list entry for a ware.
  function listEntry(tag, w, now) { return { key: wareKey(tag, w), tag, vendor: w.vendor || '', name: String(w.name), cost: w.cost == null ? null : Number(w.cost), currency: w.currency || '', addedAt: now || 0 }; }
  // The saved list matched back to today's shop tables. Returns { rows: [{ entry, tag, row, tile | null, note }],
  // missing (entries no shop sells any more), owned, needs: [{ tag, shop, currency, sum, held, short, days }] }.
  function shoppingList(items, ctx) {
    const rows = [], need = new Map();
    let missing = 0, owned = 0;
    for (const e of items || []) {
      const shop = ctx.table && ctx.table.shops ? ctx.table.shops[e.tag] : null;
      const row = ctx.report ? ctx.report.factions.find(r => r.tag === e.tag) || null : null;
      let w = null;
      if (shop) {
        w = (shop.wares || []).find(x => String(x.name) === e.name && String(x.vendor || '') === String(e.vendor || '') && String(x.cost == null ? '' : x.cost) === String(e.cost == null ? '' : e.cost));
        if (!w) w = (shop.wares || []).find(x => String(x.name) === e.name) || null;   // its price or vendor changed
      }
      if (!w) { missing++; continue }
      const t = tile(w, e.tag, row, ctx);
      const have = t.owned || (t.built && !t.reusable);
      if (have) owned++;
      else for (const p of t.prices.main) {
        const k = e.tag + '|' + p.currency;
        if (!need.has(k)) need.set(k, { tag: e.tag, shop: shop.name, row, currency: p.currency, sum: 0 });
        need.get(k).sum += p.cost;
      }
      rows.push({ entry: e, tag: e.tag, shop: shop.name, row, tile: t, have });
    }
    const cap = ctx.report ? ctx.report.dailyCap : 0;
    const needs = [...need.values()].map(n => {
      const held = heldCurrency(n.tag, n.row, n.currency, ctx), short = held == null ? null : Math.max(0, n.sum - held);
      return { tag: n.tag, shop: n.shop, currency: n.currency, sum: n.sum, held, short, days: n.currency === 'standing' && short && cap > 0 ? Math.ceil(short / cap) : null };
    });
    return { rows, missing, owned, needs };
  }
  // Everything you could buy right now: not owned, what it builds not owned either, in stock or always sold, at
  // your rank, and paid for with what you hold. Left out: resources and consumables (always "affordable", never a
  // goal), wares Pantheon cannot match to an item, and anything in `hidden` (a set of ware keys).
  function canBuyNow(ctx, hidden) {
    const out = [];
    const shops = (ctx.table && ctx.table.shops) || {};
    for (const tag of Object.keys(shops)) {
      const row = ctx.report ? ctx.report.factions.find(r => r.tag === tag) || null : null;
      for (const w of shops[tag].wares || []) {
        if (!w || !w.name) continue;
        if (hidden && (hidden.has(wareKey(tag, w)) || hidden.has(hiddenKey(w.name)))) continue;
        if (w.rank != null && Number(w.rank) > (row ? row.rank : 0)) continue;
        const t = tile(w, tag, row, ctx);
        if (!t.prices.options.length || !t.ids.length) continue;
        if (t.state !== 'perm' && t.state !== 'now') continue;
        if (t.afford !== true || t.owned || t.productOwned || t.built || t.stack) continue;
        // (BH2-004) A ware the shop table files under resources or consumables is left out too, as the list says.
        if (w.cat === 'resources' || w.cat === 'consumables') continue;
        out.push({ tag, shop: shops[tag].name, row, tile: t });
      }
    }
    return out.sort((a, b) => (a.shop === b.shop ? String(a.tile.ware.name).localeCompare(String(b.tile.ware.name)) : a.shop.localeCompare(b.shop)));
  }
  // The wares that sell a thing (by its game id, or by the id of what a blueprint builds): [{ tag, shop, ware }].
  // Each shop's wares by id are worked out once per list of wares: a page asks once for every goal, and going through
  // the whole table each time took most of the Shopping list's opening. A shop whose stock changes gets a new list
  // (Varzia, ebisu.js), so it is read afresh; an old list's index goes with it.
  const wareIndexes = new WeakMap();
  function wareIndex(wares) {
    let byId = wareIndexes.get(wares);
    if (!byId) {
      byId = new Map();
      for (const w of wares) for (const id of new Set((w.types || []).concat(w.product || '').map(x => O().plain(x)))) { const l = byId.get(id); if (l) l.push(w); else byId.set(id, [w]); }
      wareIndexes.set(wares, byId);
    }
    return byId;
  }
  function waresFor(id, ctx) {
    const want = O().plain(id), out = [];
    const shops = (ctx.table && ctx.table.shops) || {};
    for (const tag of Object.keys(shops)) for (const w of (shops[tag].wares && wareIndex(shops[tag].wares).get(want)) || []) out.push({ tag, shop: shops[tag].name, ware: w });
    return out;
  }

  // ---- The wiki page of a ware (plan 33, s57; S&V's Get-WikiName and Get-WikiUrl) ----
  // The wiki's name for a ware: amounts dropped ("15 Lyroic Bridge", "Forma x3", "Eidolon Phylaxis (x5) Blueprint"),
  // a leading "*", a bracket at the end ("Axios Javelineers (Styanax)": the page is "Axios Javelineers") and
  // " Blueprint" (the page is the item's). A number before "Day" stays ("3 Day Affinity Booster").
  function wikiName(name) {
    let n = String(name == null ? '' : name).trim().replace(/^\*+\s*/, '').replace(/\s*\(\s*(?:x\s*[\d,]+|[\d,]+\s*x)\s*\)/gi, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+Blueprint$/i, '');
    n = n.replace(/^[\d,]+\s*x?\s+(?=[^\d\s])(?!Day\b)/i, '').replace(/\s+x\s*[\d,]+$/i, '');
    return n.trim();
  }
  // Its address: a name with a page of another name (app/data/wiki/wiki-pages.json, `pages`) opens that page; any
  // other opens the wiki's search, which goes straight to a page of that name. Only ever the wiki.
  function wikiUrl(name, pages) {
    const n = String(name || '');
    if (!n) return null;
    const known = pages && Object.prototype.hasOwnProperty.call(pages, n) ? String(pages[n]) : null;
    if (known) {
      const m = /^(.*?)#(.+)$/.exec(known), page = m ? m[1] : known, frag = m ? '#' + m[2].replace(/ /g, '_') : '';
      return 'https://wiki.warframe.com/w/' + encodeURIComponent(page.replace(/ /g, '_')).replace(/%2F/g, '/') + frag;
    }
    return 'https://wiki.warframe.com/w/Special:Search?search=' + encodeURIComponent(n) + '&go=Go';
  }

  // ---- Search across every shop (plan 33 step 3, s57; S&V's SyndicatesVendors.Search.psm1) ----
  const SPLIT = /[^a-z0-9]+/;
  const words = s => String(s || '').toLowerCase().split(SPLIT).filter(Boolean);
  // Edit distance (optimal string alignment): inserting, deleting or changing a letter, or swapping two neighbours,
  // costs 1 each.
  function editDistance(a, b) {
    const n = a.length, m = b.length;
    if (!n) return m;
    if (!m) return n;
    const w = m + 1, d = new Array((n + 1) * w);
    for (let i = 0; i <= n; i++) d[i * w] = i;
    for (let j = 0; j <= m; j++) d[j] = j;
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      let v = Math.min(d[(i - 1) * w + j] + 1, d[i * w + j - 1] + 1, d[(i - 1) * w + j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[(i - 2) * w + j - 2] + 1);
      d[i * w + j] = v;
    }
    return d[n * w + m];
  }
  // The index's words within a typo or two of a typed word (1 from 4 letters, 2 from 7), whole or as the start of
  // a longer word.
  function fuzzyWords(tok, vocab) {
    const out = new Set(), max = tok.length >= 7 ? 2 : tok.length >= 4 ? 1 : 0;
    if (!max) return out;
    for (const v of vocab) {
      if (v.length < tok.length - max) continue;
      if (!(v[0] === tok[0] || v[0] === tok[1] || (v.length > 1 && v[1] === tok[0]))) continue;
      if (Math.abs(v.length - tok.length) <= max && editDistance(tok, v) <= max) { out.add(v); continue; }
      if (v.length > tok.length && editDistance(tok, v.slice(0, tok.length)) <= max) out.add(v);
    }
    return out;
  }
  // Everything a search can find: every ware of every shop, with its extra words (the builder's "terms": an
  // augment's Warframe and ability), the shop's and the vendor's name; the trade-ins syndicates take
  // (kind 'tradein') and the currencies shops take (kind 'currency'), which open the shop that takes them.
  function searchIndex(ctx) {
    const entries = [], vocab = new Set(), shops = (ctx.table && ctx.table.shops) || {}, rep = ctx.report || { factions: [], flexible: [] };
    const rowOf = tag => rep.factions.find(r => r.tag === tag) || null;
    const add = (tag, w, more, kind) => {
      const nameLow = String(w.name).toLowerCase(), shopName = shops[tag] ? shops[tag].name : (rowOf(tag) || {}).name || tag;
      const hay = [nameLow, String(more || '').toLowerCase(), String(shopName).toLowerCase(), String(w.vendor || '').toLowerCase()].join(' ');
      const ws = new Set(words(hay));
      for (const x of ws) vocab.add(x);
      entries.push({ tag, shopName, ware: w, name: String(w.name), nameLow, hay, words: ws, label: String(more || ''), key: nameLow.replace(/[^a-z0-9]/g, ''), kind: kind || '' });
    };
    const use = new Map();
    for (const tag of Object.keys(shops)) {
      const cu = new Map();
      for (const w of shops[tag].wares || []) {
        if (!w || !w.name) continue;
        add(tag, w, w.terms || '', '');
        for (const option of prices(w).options) for (const p of option) cu.set(p.currency, (cu.get(p.currency) || 0) + 1);
      }
      use.set(tag, cu);
    }
    for (const r of rep.factions || []) {
      if (r.group === 'New' || !r.items || !r.items.length) continue;
      for (const it of r.items) {
        if (!it || !it.name || !(it.each > 0)) continue;
        add(r.tag, { name: it.name, vendor: r.tradeInVendor || '', types: it.kind === 'Fish' ? [] : [it.type], tradeIn: it.each, count: it.count,
          note: 'Trade-in: ' + Math.round(it.each).toLocaleString(PantheonFormat.locale()) + ' standing each with ' + r.name + (r.tradeInVendor ? ' (at ' + r.tradeInVendor + ')' : '') + (r.countsTowardLimit ? '; counts toward the daily limit' : '; skips the daily limit') },
          'trade in trade-in standing', 'tradein');
      }
    }
    for (const x of rep.flexible || []) {
      if (!x || !x.name) continue;
      const target = rep.factions.find(r => r.name === (x.bestTarget || (x.accepts || [])[0]));
      if (!target) continue;
      add(target.tag, { name: x.name, vendor: '', types: [x.type], tradeIn: x.each, count: x.count,
        note: 'Trade-in: ' + Math.round(x.each).toLocaleString(PantheonFormat.locale()) + ' standing each with any of ' + (x.accepts || []).join(', ') + '; counts toward the daily limit' + (x.bestTarget ? '; best on ' + x.bestTarget + ' now' : '') },
        'trade in trade-in standing ' + (x.accepts || []).join(' '), 'tradein');
    }
    for (const [tag, cu] of use) {
      for (const [c, n] of cu) {
        if (c === 'standing' || /^credits$/i.test(c)) continue;   // (standing is the syndicate's own; credits are spent everywhere)
        const id = currencyId(c, ctx), held = heldCurrency(tag, rowOf(tag), c, ctx);
        add(tag, { name: c, vendor: '', types: id ? [id] : [], count: held, note: 'Currency: ' + n + PantheonFormat.word(n, ' ware', ' wares') + ' here cost it' + (held != null ? '; you have ' + Math.round(held).toLocaleString(PantheonFormat.locale()) : '') },
          'currency spend spent pay', 'currency');
      }
    }
    return { entries, vocab };
  }
  // The entries a search finds: every word of one comma-separated part must be found, in the item's own name
  // (7 at the start of a word, 3 inside one) or the rest (5 / 2: an augment's Warframe, the shop, the vendor), as a
  // plural (3) or a typo (1); an exact name adds 10, a name that starts with the part 3. hidden: ware keys left out.
  // Returns { hits: [{ entry, score }], parts, hidden }.
  function findWares(index, q, hidden) {
    const parts = String(q || '').toLowerCase().split(/[,;|]/).map(s => s.trim()).filter(Boolean), best = new Map();
    let hid = 0;
    for (const part of parts) {
      const tokens = words(part);
      if (!tokens.length) continue;
      const fuzzy = new Map(tokens.map(t => [t, fuzzyWords(t, index.vocab)])), starts = new Map(tokens.map(t => [t, new RegExp('\\b' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))]));
      for (const e of index.entries) {
        let score = 0;
        for (const t of tokens) {
          let s = 0;
          if (e.nameLow.includes(t)) s = starts.get(t).test(e.nameLow) ? 7 : 3;
          else if (e.hay.includes(t)) s = starts.get(t).test(e.hay) ? 5 : 2;
          else {
            const stem = t.replace(/(es|s)$/, '');
            if (stem.length >= 3 && e.hay.includes(stem)) s = 3;
            else for (const fw of fuzzy.get(t)) if (e.words.has(fw)) { s = 1; break; }
          }
          if (!s) { score = 0; break; }
          score += s;
        }
        if (score <= 0) continue;
        if (hidden && hidden.has(e.key)) { hid++; continue; }
        if (e.nameLow === part) score += 10; else if (e.nameLow.startsWith(part)) score += 3;
        const was = best.get(e);
        if (!was || was.score < score) best.set(e, { entry: e, score });
      }
    }
    return { hits: [...best.values()], parts: parts.length, hidden: hid };
  }
  // Every ware of a category at every shop, A to Z (browsing with nothing typed); 'tradeable' and 'rotating' are
  // filters across the categories. catOf(ware) gives a ware's category.
  function categoryWares(index, cat, catOf) {
    return index.entries.filter(e => !e.kind && (cat === 'tradeable' ? !!e.ware.trade : cat === 'rotating' ? !!(e.ware.rotation && e.ware.rotation !== 'permanent') : catOf(e.ware) === cat))
      .sort((a, b) => a.nameLow.localeCompare(b.nameLow)).map(e => ({ entry: e, score: 0 }));
  }
  // Syndicates, vendors and their sellers whose names match ("ostron", "hok"): every word of a part starts a word of
  // the name. Returns up to 8 [{ tag, name, vendor ('' for the whole shop), wares }].
  function findShops(ctx, q) {
    const parts = String(q || '').toLowerCase().split(/[,;|]/).map(s => s.trim()).filter(s => s.length >= 2), out = [];
    if (!parts.length) return out;
    const fits = name => { const ws = words(name); return parts.some(p => words(p).every(t => ws.some(x => x.startsWith(t)))); };
    const shops = (ctx.table && ctx.table.shops) || {};
    for (const tag of Object.keys(shops)) {
      const shop = shops[tag], wares = shop.wares || [];
      if (fits(shop.name)) out.push({ tag, name: shop.name, vendor: '', wares: wares.length });
      for (const v of shop.vendors || []) {
        const n = String(v.name || '');
        if (!n || n === 'General offerings' || n === shop.name) continue;
        if (fits(n.replace(/\s*\((weekly|daily|rotating) offer\)$/, ''))) out.push({ tag, name: n, vendor: n, wares: wares.filter(w => w.vendor === n).length });
      }
    }
    return out.slice(0, 8);
  }

  // ---- Hiding and rotation alerts (plan 33 step 4) ----
  // The key an item is hidden by: its name in lowercase letters and digits (S&V's rule: hidden everywhere by name,
  // at every shop that sells it).
  function hiddenKey(name) { return PantheonCodex.nameKey(name); }
  // What the rotating shops have on sale now: [{ tag, name, now (wares in stock), lack (of those, not yours),
  // until (unix ms when the stock changes, or null) }], the shops with the most you lack first. S&V's rotation
  // alert ("Baro Ki'Teer: 12 new in stock, 9 you don't own").
  function rotationAlerts(ctx) {
    const out = [], shops = (ctx.table && ctx.table.shops) || {}, rot = ctx.rot || {}, now = ctx.now;
    for (const tag of Object.keys(shops)) {
      const list = tiles(tag, ctx).filter(t => t.state === 'now');
      if (!list.length) continue;
      const lack = list.filter(t => !t.owned && !(t.built && !t.reusable) && !t.stack).length, first = list[0].ware;
      let until = null;
      if (tag === 'BaroKiTeer' && rot.baro) until = rot.baro.leave || null;
      else if (first.rotation === 'varzia') until = rot.varziaUntil || null;
      else if (first.rotation === 'steelpath' || first.rotation === 'acrithis') until = rotationNext('week', now);
      else if (first.rotation === 'weekloop') { try { until = loopTurn(first.rotAnchor, Number(first.rotDays), Number(first.rotCount), now).next; } catch (e) { until = null; } }
      else if (first.rotation === 'event' && typeof rot.operation === 'function') until = rot.operation(String(first.rotMatch)).end || null;
      else if (first.rotation === 'baro' && rot.baro) until = rot.baro.leave || null;
      out.push({ tag, name: shops[tag].name, now: list.length, lack, until });
    }
    return out.sort((a, b) => b.lack - a.lack || a.name.localeCompare(b.name));
  }

  // ---- Coda and Tenet weapons' element bonus (plan 33 step 5; S&V's Get-ValenceBonuses) ----
  // v: the helper's reading of the wiki's two tables ({ tenet: { editedAt, rows }, coda: { editedAt, a, b } }).
  // Each turn lasts 4 days: Tenet's from 3 December 2015, Coda's from 18 March 2025, when batch A (even turns) and
  // batch B take turns. A table last edited before this turn began may still hold the last turn's values (stale).
  // Returns Map weapon name -> { element, pct, reported (unix ms of the page's last edit, or null), stale, until }.
  const ELEMENTS = PantheonDamage.BASIC.concat(['Void', 'Tau']);   // (normalise, 2026-12-19) engine/damage.js
  function valence(v, now) {
    const out = new Map();
    if (!v) return out;
    const list = x => Array.isArray(x) ? x : x && typeof x === 'object' ? [x] : [];
    const turn = anchor => { const a = Date.parse(anchor + 'T00:00:00Z'), n = Math.floor((now - a) / (4 * DAY)); return { n, start: a + n * 4 * DAY, next: a + (n + 1) * 4 * DAY }; };
    const add = (rows, editedAt, t) => {
      const reported = Number(editedAt) > 0 ? Number(editedAt) : null;
      for (const r of list(rows)) {
        if (!r || typeof r.name !== 'string' || ELEMENTS.indexOf(r.element) < 0 || !(Number(r.pct) >= 0 && Number(r.pct) <= 100)) continue;
        out.set(r.name, { element: r.element, pct: Number(r.pct), reported, stale: !reported || reported < t.start, until: t.next });
      }
    };
    if (v.tenet) add(v.tenet.rows, v.tenet.editedAt, turn('2015-12-03'));
    if (v.coda) { const t = turn('2025-03-18'); add(((t.n % 2) + 2) % 2 === 0 ? v.coda.a : v.coda.b, v.coda.editedAt, t); }
    return out;
  }

  const api = { prepare, addSeen, loopTurn, steelIndex, rotationNext, wareIds, prices, randomPrice, currencyId, heldCurrency, canAfford, readIndex, readPrice, limit, state, tile, tiles, totals, currencies, sections, priceText,
    wareKey, listEntry, shoppingList, canBuyNow, waresFor, wikiName, wikiUrl, editDistance, fuzzyWords, searchIndex, findWares, categoryWares, findShops, hiddenKey, rotationAlerts, valence };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonShops = api;
})(typeof window !== 'undefined' ? window : globalThis);
