// Purchases from vendors, as the game's log records them (the helper's EE.log sessions: `purchases`, s59), priced
// from the game's own prices (app/data/game/vendor-prices.json, tools/Build-VendorPrices.ps1) and the shop table
// (app/data/wiki/shops.json, PantheonShops). The log says what was bought, when, and which shop
// screen it was bought on. The shop window never says what was paid, so the price is the table's; a plain purchase
// question does ("Purchase <item> for <currency> x <amount>?": name, priceAmount, priceCurrency), and that price
// wins. `count` is the packs opened (one card reveal a pack), 1 otherwise. Every entry says how sure the price is.
'use strict';

(function (root) {
  // The shop a logged purchase was made at, from the log's `via`: a shop's list loading (the game's
  // /Lotus/Syndicates/<X>Manifest, whose shop is <X>Syndicate in the table) or a conversation option that opened the
  // shop. The forms seen in the game's log so far: Roathe's cosmetics, the syndicates' shops, Teshin's Steel Path Honors, Eleanor.
  const VIA = [
    [/^\/Lotus\/Syndicates\/([A-Za-z0-9_]+)Manifest$/, m => m[1] + 'Syndicate'],
    [/^\/Lotus\/Language\/CircleOfHell\//, () => 'DevilsTriad'],
    [/^\/Lotus\/Language\/Syndicates\/TeshinHardModeVendor$/, () => 'SteelPath'],
    [/^\/Lotus\/Language\/1999\//, () => 'HexSyndicate'],
    // (s59) Albrecht's Laboratories: Bird 3's shop and Loid's (commissions, arcane distillation) are the Cavia's.
    [/^\/Lotus\/Language\/(?:EntratiLab\/|Entrati\/EntratiLab)/, () => 'EntratiLabSyndicate'],
    // (2026-12-12) Nora's Nightwave Cred Offerings ('RadioLegion' is the game's name for Nightwave).
    [/^\/Lotus\/Types\/Game\/VendorManifests\/Events\/RadioLegion/, () => 'NightwaveShop'],
    // (wave F [34]) The other vendor lists the log names when a shop loads ("Resloader ... (/Lotus/Types/Game/VendorManifests/
    // <hub>/<list>) starting"): the hub folder and list, as DE's vendor files name them (Public Export Plus ExportVendors,
    // 2026-12-18), to the shop-table entry that holds that vendor's wares. Not yet seen in a real log: each is the game
    // data's path, and a list not here stays unnamed (Ostron masks, Ticker's debt tokens, the Focus schools, events).
    [/^\/Lotus\/Types\/Game\/VendorManifests\/([A-Za-z]+)\/(?:[A-Za-z]+\/)?([A-Za-z0-9_]+)$/, m => HUB_LISTS(m[1], m[2])]
  ];
  function HUB_LISTS(hub, list) {
    if (hub === 'Ostron' && /^(Fishmonger|Prospector|ConservationRewards)/.test(list)) return 'CetusSyndicate';
    if (hub === 'Solaris') return /^Nightcap/.test(list) ? 'NightcapJournalSyndicate' : /^(Fishmonger|Prospector|ConservationRewards)/.test(list) ? 'SolarisSyndicate' : '';
    if (hub === 'Deimos' && /^(Fishmonger|Prospector|PetVendor|ConservationRewards|HivemindTokenVendor|EntratiFragmentVendor|OtakLastWish)/.test(list)) return 'EntratiSyndicate';
    if (hub === 'Duviri' && /^Acrithis/.test(list)) return 'Acrithis';
    if (hub === 'EntratiLabs') return 'EntratiLabSyndicate';
    if (hub === 'Kahl') return 'KahlSyndicate';
    if (hub === 'TheHex') return 'HexSyndicate';
    if (hub === 'Zariman') return 'ZarimanSyndicate';
    if (hub === 'Tau' && /^(Roathe|Triad)/.test(list)) return 'DevilsTriad';
    if (hub === 'Hubs') return ({ AspirantZorbaVendorManifest: 'AspirantZorba', HunhowVendorManifest: 'Hunhow', MelicaVendorManifest: 'CephalonMelica', TeshinHardModeVendorManifest: 'SteelPath' })[list] || '';
    return '';
  }
  // Wares the shop table lists by name only (the syndicates' Relic Pack): the store item's other names, in
  // app/data/aliases.json (index plan step 4b). A ware fits when its name holds one of them.
  const aliasKeys = item => (typeof PantheonCodex !== 'undefined' ? PantheonCodex.aliasesOf(item) : []).map(n => PantheonCodex.nameKey(n)).filter(Boolean);
  // (2026-12-12) Names and prices for wares neither price table has, by the store item's id: { re, shop, shopName,
  // vendor, name(m), parts ([{ currency, cost }], null: not known), extra }. The game's own prices
  // (app/data/game/vendor-prices.json) come first when they have the ware; these name it and stand in when they don't.
  // - Loid's Arcane Dissolution: a pack of 3 arcanes from the chosen collection, 200 Vosfor and 50,000 credits each
  //   (wiki, Loid (Original); the game's data says the same). Bought 10 at a time, the log shows 10 card screens.
  // - Loid's commissions LoidTaskA/B/C are a Shrill, Bellow and Echo Voca (the game's bundles say so); each costs two
  //   of a list of the laboratories' materials, picked again every 8 hours (the game's data).
  // - Dagath's augment for Rakhali's Cavalry, Rakhali's Charge: 25,000 standing at Red Veil or the Perrin Sequence
  //   (wiki; not in the game data's copy yet), the shop from the log.
  // - Garvon's trades in the Lastbloom Lounge (GarvonTaskA-E, "Trade for Fornax Alliance Portau Cards") give Portau
  //   cards for Fornax resources; neither the wiki nor the game data's copy has them yet.
  const PACK_NAMES = { AlbrechtsLaboratories: 'Albrecht\'s Laboratories', PlainsOfEidolon: 'Plains of Eidolon', ZarimanAndLua: 'Zariman and Lua', Hollvania: 'Höllvania' };
  const EXTRA = [
    { re: /\/Powersuits\/Dagath\/DagathHorseAugmentCard$/, name: () => 'Rakhali\'s Charge (Dagath)', parts: [{ currency: 'standing', cost: 25000 }] },
    { re: /\/Tasks\/TauFornax\/GarvonTask([A-Z])$/, shopName: 'Fornax Alliance', vendor: 'Garvon',
      name: m => 'Portau cards (Garvon\'s trade ' + m[1] + ')', parts: null, extra: 'Paid in Fornax resources; the amounts are not known' },
    { re: /\/BoosterPacks\/EntratiLabsArcanePack([A-Za-z]+)$/, shop: 'EntratiLabSyndicate', vendor: 'Loid',
      name: m => 'Arcane pack: ' + (PACK_NAMES[m[1]] || words(m[1])), parts: [{ currency: 'Vosfor', cost: 200 }, { currency: 'credits', cost: 50000 }] },
    { re: /\/Tasks\/EntratiLabs\/LoidTask([ABC])$/, shop: 'EntratiLabSyndicate', vendor: 'Loid',
      name: m => ({ A: 'Shrill', B: 'Bellow', C: 'Echo' })[m[1]] + ' Voca (Loid\'s commission)', parts: null, extra: 'Paid in Albrecht\'s Laboratories materials; the amounts are not known' }
  ];
  // The game data's vendors (its list files) as the shop table's tags, where they are a shop the log names.
  const MANIFEST_SHOP = [
    [/^EntratiLab/, 'EntratiLabSyndicate'], [/^TeshinHardMode/, 'SteelPath'], [/^RadioLegion/, 'NightwaveShop'],
    [/^(?:InfestedLichWeapon|HexScaldranWeapons|HexFurniture|Temple1999|Nova1999Conquest|AmirNightwave)/, 'HexSyndicate']
  ];
  // Currencies the game data names by id, where the page's names may not have them.
  // (normalise, 2026-12-19) A currency's name by the word its path ends in (DistillPoints, SteelEssence), from the
  // shared vocabulary (currency aliases); null when it is not a currency there.
  const currencyWord = w => PantheonVocab.name('currency', w);

  // (2026-12-19) A currency in its one spelling: standing and credits lowercase, whatever the shop table, the game's
  // log or this file wrote (goals.js keeps the same rule); every other currency as named. Shown capitalised.
  // (normalise) The rule and the shown name are the shared vocabulary's (spelledAsCode in app/data/vocab.json).
  const currencyName = c => PantheonVocab.currencyWord(c);
  const currencyLabel = c => (c === 'credits' ? PantheonVocab.name('currency', 'credits') : c);
  function words(s) { return String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2'); }
  function shopOf(via, shops) {
    for (const [re, tag] of VIA) { const m = re.exec(String(via || '')); if (m) { const t = tag(m); return shops && shops[t] ? t : null; } }
    return null;
  }
  // The store item's id as the tables write it (/Lotus/StoreItems/Types/... -> /Lotus/Types/...).
  function typeOf(item) { return PantheonCodex.idOf(item); }
  function offerShop(o) {
    if (o.standing) return o.standing.tag;
    for (const [re, tag] of MANIFEST_SHOP) if (re.test(o.at)) return tag;
    return null;
  }
  const isRange = x => x != null && typeof x === 'object';
  const amount = x => isRange(x) ? Number(x.min).toLocaleString(PantheonFormat.locale()) + '–' + Number(x.max).toLocaleString(PantheonFormat.locale()) : Number(x).toLocaleString(PantheonFormat.locale());
  // An offer of the game data as price parts [{ currency, cost, shopName }] (cost may be { min, max }), or null for a
  // price the vendor picks (random).
  function offerParts(o, shops, nameOf) {
    if (o.random) return null;
    const cur = t => (nameOf && nameOf(t)) || currencyWord(String(t).split('/').pop()) || words(String(t).split('/').pop());
    const out = [];
    if (o.standing) out.push({ currency: 'standing', cost: o.standing.cost, shopName: shops[o.standing.tag] ? shops[o.standing.tag].name || o.standing.tag : words(o.standing.tag.replace(/Syndicate$/, '')), key: 'standing|' + o.standing.tag });
    if (o.platinum != null) out.push({ currency: 'Platinum', cost: o.platinum, key: 'cur:PremiumCredits' });
    for (const i of o.items || []) out.push({ currency: cur(i.type), cost: i.count, key: 'MiscItems|' + i.type });
    if (o.credits != null) out.push({ currency: 'credits', cost: o.credits, key: 'cur:RegularCredits' });
    return out.length ? out : null;
  }
  const partsKey = ps => JSON.stringify(ps);
  // The game data's offer for a purchase: the one named by the log's shop (its list, or the shop's tag), or the only
  // price the ware has. { offer, parts } or null.
  function gameOffer(p, id, game, shops, tag, nameOf) {
    const all = game && game.items && game.items[id];
    if (!Array.isArray(all) || !all.length) return null;
    const leaf = String((p && p.via) || '').split('/').pop();
    let pick = all.filter(o => o.at === leaf);
    if (!pick.length && tag) pick = all.filter(o => offerShop(o) === tag);
    if (!pick.length) pick = all;
    const priced = pick.map(o => ({ offer: o, parts: offerParts(o, shops, nameOf) }));
    if (priced.every(x => partsKey(x.parts) === partsKey(priced[0].parts))) return priced[0];
    return null;
  }

  // One purchase priced: { at, item, outcome, via, shop (tag or null), shopName, name, count, parts (the whole
  // purchase: [{ currency, cost, shopName }]), each and cost and currency (its first part, for one and for all),
  // extra, sure, fromLog (the log gave the price), fromGame (the game's data did), choices (one of several prices) }.
  // table: the wiki's shop table; nameOf(id): the game's name or null; game: the game's prices (vendor-prices.json).
  function price(p, table, nameOf, game) {
    const shops = (table && table.shops) || {};
    const id = typeOf(p && p.item), alias = p && p.item ? aliasKeys(p.item) : [];
    const given = p && p.name ? String(p.name) : nameOf && p && p.item ? nameOf(id) : null, plain = given ? String(given).toLowerCase() : null;
    const fits = w => (p && p.item && Array.isArray(w.types) && w.types.includes(id)) || (alias.length > 0 && alias.some(k => PantheonCodex.nameKey(w.name).includes(k))) || (plain && String(w.name).toLowerCase() === plain);
    const look = only => {
      const out = [];
      for (const t of Object.keys(shops)) {
        if (only && t !== only) continue;
        for (const w of shops[t].wares || []) if (w && fits(w)) out.push({ shop: t, shopName: shops[t].name || t, vendor: w.vendor || null, name: w.name, cost: w.cost == null ? null : Number(w.cost), currency: w.currency ? currencyName(w.currency) : null, extra: w.extra || null });
      }
      return out;
    };
    const tag = shopOf(p && p.via, shops);
    const count = Math.max(1, Math.floor(Number(p && p.count) || 1));
    const known = p && p.item ? EXTRA.map(x => ({ x, m: x.re.exec(String(p.item)) })).find(z => z.m) || null : null;
    const base = { at: p && p.at, item: p && p.item || null, outcome: p && p.outcome, via: p && p.via || null, count, fromLog: false, fromGame: false, choices: [] };
    const finish = (r, parts, shop, shopName) => {
      const whole = parts ? parts.map(x => Object.assign({}, x, { currency: currencyName(x.currency) }, { key: x.key || (currencyName(x.currency) === 'standing' && shop ? 'standing|' + shop : currencyName(x.currency) === 'credits' ? 'cur:RegularCredits' : undefined) }, { cost: isRange(x.cost) ? { min: x.cost.min * count, max: x.cost.max * count } : x.cost * count, shopName: x.shopName || (currencyName(x.currency) === 'standing' ? shopName : undefined) })) : null;
      const exact = whole && !whole.some(x => isRange(x.cost));
      return Object.assign(base, r, {
        shop, shopName, parts: whole, each: exact ? parts[0].cost : null, cost: exact ? whole[0].cost : null, currency: whole ? whole[0].currency : null,
        sure: !!(r.sure && exact), extra: r.extra != null ? r.extra : whole && !exact ? 'Between ' + whole.map(x => amount(x.cost) + ' ' + (x.currency === 'standing' ? (x.shopName || 'syndicate') + ' standing' : currencyLabel(x.currency))).join(' + ') : null
      });
    };
    const nameIt = first => first ? first.name : known ? known.x.name(known.m) : given || words(String((p && p.item) || '').split('/').pop());

    // 1. The game asked a plain question with the price in it.
    if (p && p.priceAmount != null && p.priceCurrency) {
      const found = look(tag); const first = found[0] || look(null)[0] || null; const shop = first ? first.shop : tag;
      return finish({ name: nameIt(first), fromLog: true, sure: true }, [{ currency: String(p.priceCurrency), cost: Number(p.priceAmount) }], shop, shop && shops[shop] ? shops[shop].name || shop : null);
    }
    // 2. The game's own data.
    const g = gameOffer(p, id, game, shops, tag, nameOf);
    if (g) {
      const shop = offerShop(g.offer) || tag || (known && known.x.shop) || null;
      const shopName = shop && shops[shop] ? shops[shop].name || shop : known && known.x.shopName || null;
      const first = look(shop)[0] || null;
      let extra = null;
      if (g.offer.random) {
        const n = g.offer.random.pick, list = g.offer.random.from.map(x => (x.min === x.max ? amount(x.min) : amount(x)) + ' ' + ((nameOf && nameOf(x.type)) || currencyWord(x.type.split('/').pop()) || words(x.type.split('/').pop())));
        extra = (n === 1 ? 'One' : n === 2 ? 'Two' : String(n)) + ' of ' + list.join(', ') + ' (the vendor picks again every ' + (g.offer.hours || '?') + ' hours)';
      }
      return finish({ name: nameIt(first), fromGame: true, sure: true, vendor: known && known.x.vendor || null, extra }, g.parts, shop, shopName);
    }
    // 3. Wares neither table has, or has right.
    if (known) {
      const x = known.x, shop = x.shop && shops[x.shop] ? x.shop : tag;
      return finish({ name: x.name(known.m), vendor: x.vendor || null, sure: !!x.parts, extra: x.extra || null }, x.parts, shop, shop ? shops[shop].name || shop : x.shopName || null);
    }
    // 4. The wiki's shop table.
    let found = tag ? look(tag) : [];
    if (!found.length) found = look(null);
    const same = found.length > 0 && found.every(f => f.cost === found[0].cost && f.currency === found[0].currency && f.cost != null);
    const first = found[0] || null;
    const shop = found.length && found.every(f => f.shop === first.shop) ? first.shop : tag;
    const shopName = shop && shops[shop] ? shops[shop].name || shop : null;
    const parts = same ? [{ currency: first.currency, cost: first.cost }] : null;
    return finish({ name: nameIt(first), sure: same && (found.length === 1 || !!tag), extra: same ? first.extra : null, choices: same ? [] : found }, parts, shop, shopName);
  }
  // A price in words: "150 Maphica", "20,000 Steel Meridian standing", "2,000 Vosfor + 500,000 Credits" (the whole
  // purchase, all its packs); null when it is not known exactly.
  function partText(x, shopName) {
    const c = currencyName(x.currency);
    return amount(x.cost) + ' ' + (c === 'standing' ? (x.shopName || shopName || 'syndicate') + ' standing' : currencyLabel(c) || '');
  }
  function priceText(r) {
    if (!r || r.cost == null) return null;
    if (Array.isArray(r.parts) && r.parts.length) return r.parts.map(x => partText(x, r.shopName)).join(' + ');
    return partText(r, r.shopName);
  }
  // Many purchases priced, newest first, each kept once (the same item at the same time from two sessions), with the
  // totals per currency of those whose price is known: { rows, totals: [{ currency, shopName, cost }] }.
  function priceAll(list, table, nameOf, game) {
    const seen = new Set(), rows = [];
    for (const p of list || []) {
      if (!p || !(p.item || p.name)) continue;
      const k = p.at + '|' + (p.item || p.name);
      if (seen.has(k)) continue;
      seen.add(k); rows.push(price(p, table, nameOf, game));
    }
    rows.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    const sum = new Map();
    for (const r of rows) {
      if (r.cost == null || r.outcome !== 'done') continue;
      for (const x of r.parts || []) {
        const c = currencyName(x.currency), standing = c === 'standing';
        const key = standing ? 'standing|' + (x.shopName || r.shopName) : c;
        const s = sum.get(key) || { currency: c, shopName: standing ? x.shopName || r.shopName : null, cost: 0 };
        s.cost += x.cost; sum.set(key, s);
      }
    }
    return { rows, totals: [...sum.values()] };
  }

  // (2026-12-12) What the account's inventory says the purchases cost: AlecaFrame's copies (the account history: each
  // copy's changes, { key: [before, after] }, keys 'MiscItems|<id>', 'cur:RegularCredits', 'standing|<tag>' ...) taken
  // before and after each purchase. Everything that went down between the two copies is what was spent, when they are
  // at most 2 hours apart (near); a mission between them (clean: none) can add to the same things. Sets on each row
  // r.inventory = { from, to, together (purchases between the same two copies), missions, clean, spent [{ key, cost }],
  // check ('matches' | 'about' (within 2%) | 'differs' (only between clean copies) | null: not known), seen (for a row
  // with no price, near copies: what the inventory lost that the priced purchases beside it do not explain), shared
  // (other unpriced purchases were made between the same copies: seen is their total), rough (a mission was between
  // them) }. Rows with no copy after them (or before) are left alone.
  // history: [{ at, sourceTime, changes }]; missions: [{ startedAt, endedAt }].
  const CLEAN_GAP_MS = 2 * 3600 * 1000;
  function checkInventory(rows, history, missions) {
    const copies = (history || []).filter(h => h && h.changes).map(h => ({ t: Number(h.sourceTime) || Number(h.at) || 0, changes: h.changes })).filter(c => c.t).sort((a, b) => a.t - b.t);
    if (copies.length < 2) return rows;
    const groups = new Map();
    for (const r of rows || []) {
      if (!r || r.outcome !== 'done' || !r.at) continue;
      const i = copies.findIndex(c => c.t >= Number(r.at));
      if (i < 1) continue;
      if (!groups.has(i)) groups.set(i, []);
      groups.get(i).push(r);
    }
    for (const [i, group] of groups) {
      const from = copies[i - 1].t, to = copies[i].t;
      const spent = [];
      for (const [key, v] of Object.entries(copies[i].changes)) {
        if (!/^(MiscItems\||cur:|standing\|)/.test(key) || !Array.isArray(v)) continue;
        const d = (Number(v[0]) || 0) - (Number(v[1]) || 0);
        if (d > 0) spent.push({ key, cost: d });
      }
      // A mission counts when it ended after the first copy and began before the second (one with no end: its start).
      const inMissions = (missions || []).filter(m => m && Number(m.startedAt) < to && (Number(m.endedAt) || Number(m.startedAt)) > from).length;
      // Two copies close together say what was spent: exactly with no mission between them, roughly with one (a mission
      // adds to the same things). A long gap leaves a price checked only when the inventory agrees.
      const near = to - from <= CLEAN_GAP_MS, clean = near && inMissions === 0;
      const expected = new Map(), unpriced = group.filter(r => r.cost == null);
      for (const r of group) for (const x of r.cost != null ? r.parts || [] : []) if (x.key) expected.set(x.key, (expected.get(x.key) || 0) + x.cost);
      const got = k => (spent.find(x => x.key === k) || { cost: 0 }).cost;
      for (const r of group) {
        const inv = { from, to, together: group.length, missions: inMissions, clean, spent, check: null, seen: null, shared: false, rough: false };
        const keys = r.cost != null ? (r.parts || []).filter(x => x.key) : [];
        if (keys.length) {
          const verdicts = keys.map(x => { const want = expected.get(x.key), have = got(x.key); return have === want ? 'matches' : Math.abs(have - want) <= Math.max(1, 0.02 * want) ? 'about' : 'differs'; });
          inv.check = verdicts.includes('differs') ? (clean ? 'differs' : null) : verdicts.includes('about') ? 'about' : 'matches';
        }
        if (r.cost == null && near) {
          const left = spent.map(x => ({ key: x.key, cost: x.cost - (expected.get(x.key) || 0) })).filter(x => x.cost > 0);
          // A total shared by several unpriced purchases is said once, on the newest of them (the first a list shows).
          const lead = unpriced.reduce((a, b) => (Number(b.at) > Number(a.at) ? b : a));
          if (left.length && r === lead) { inv.seen = left; inv.shared = unpriced.length > 1; inv.rough = !clean; }
        }
        r.inventory = inv;
      }
    }
    return rows;
  }

  // What checkInventory found, in words for the page ('' when nothing): "Your inventory agrees", or what it lost
  // ("Your inventory lost 60 Lastbloom Signet, 15 Hydraulystic Fluid between two reads, with 4 other purchases").
  // (normalise, 2026-12-19) The account's currency keys (cur:RegularCredits) are aliases in the shared vocabulary.
  function inventoryKeyName(key, nameOf, shops) {
    if (/^cur:/.test(key) && PantheonVocab.name('currency', key)) return PantheonVocab.name('currency', key);
    if (key.startsWith('standing|')) { const t = key.slice(9); return ((shops && shops[t] && shops[t].name) || words(t.replace(/Syndicate$/, ''))) + ' standing'; }
    const id = key.replace(/^[A-Za-z]+\|/, '');
    return (nameOf && nameOf(id)) || currencyWord(id.split('/').pop()) || words(id.split('/').pop());
  }
  function inventoryText(r, nameOf, table) {
    const i = r && r.inventory, shops = (table && table.shops) || {};
    if (!i) return '';
    const list = xs => xs.map(x => Number(x.cost).toLocaleString(PantheonFormat.locale()) + ' ' + inventoryKeyName(x.key, nameOf, shops)).join(', ');
    if (i.seen && i.seen.length) {
      return 'Your inventory lost ' + list(i.seen) + ' between two reads' + (i.shared ? ', with ' + (i.together - 1) + ' other purchase' + (i.together === 2 ? '' : 's') + ' (the total)' : '') + (i.rough ? '; a mission was in between, so roughly' : '');
    }
    if (i.check === 'matches') return 'Your inventory agrees';
    if (i.check === 'about') return 'Your inventory agrees, near enough (a mission was in between)';
    if (i.check === 'differs') {
      const keys = new Set((r.parts || []).map(x => x.key).filter(Boolean));
      const mine = i.spent.filter(x => keys.has(x.key));
      return 'Your inventory shows ' + (mine.length ? list(mine) : 'nothing of that') + ' spent between two reads' + (i.together > 1 ? ', with ' + (i.together - 1) + ' other purchase' + (i.together === 2 ? '' : 's') : '');
    }
    return '';
  }

  const api = { price, priceAll, priceText, currencyName, shopOf, typeOf, checkInventory, inventoryText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PantheonPurchases = api;
})(typeof window !== 'undefined' ? window : globalThis);
