// Purchases from vendors, as the game's log records them (the helper's EE.log sessions: `purchases`, s59), priced
// from the game's own prices (app/data/game/vendor-prices.json, tools/Build-VendorPrices.ps1) and the shop table
// (app/data/wiki/shops.json, PantheonShops). The log says what was bought, when, and which shop
// screen it was bought on. The shop window never says what was paid, so the price is the table's; a plain purchase
// question does ("Purchase <item> for <currency> x <amount>?": name, priceAmount, priceCurrency), and that price
// wins. `count` is the packs opened (one card reveal a pack), 1 otherwise. Every entry says how sure the price is.
//
// (2026-12-25, the owner: "the vendor price reading is meant to be another data source to check purchases against to
// properly assign expenditures to items") assign() lays every source beside each purchase: the price tables, what the
// shop's panel showed on the screen as it was bought (the helper's `buys`), and what the inventory lost between two of
// AlecaFrame's copies. A purchase is matched when they settle its spending, else it is marked not matched and no sum
// counts it: a list's price alone settles nothing (how many were bought is not in the log, and a list can be old); the
// panel or the inventory must bear it out. The player can say what was paid (corrections), which outweighs the rest. Only a purchase in the log is ever spending: a price read, or something the inventory lost, makes none.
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
  // (2026-12-27) Vendors neither price table has, whose shop code is not their name (as VendorNames in
  // helper/Pantheon.VendorPrices.psm1). What others ask for the same ware says nothing about theirs: only their own panel,
  // the log or the inventory gives a price.
  const SELLERS = [[/\/PraghasaVendor$/, 'Natahgasa']];
  const sellerOf = via => { const s = SELLERS.find(x => x[0].test(String(via || ''))); return s ? s[1] : null; };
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
    if (!pick.length && sellerOf(p && p.via)) return null;
    if (!pick.length) pick = all;
    const priced = pick.map(o => ({ offer: o, parts: offerParts(o, shops, nameOf) }));
    if (priced.every(x => partsKey(x.parts) === partsKey(priced[0].parts))) return priced[0];
    return null;
  }

  // One purchase priced: { at, item, outcome, via, shop (tag or null), shopName, name, count, parts (the whole
  // purchase: [{ currency, cost, shopName }]), each and cost and currency (its first part, for one and for all),
  // seller (who spoke as the shop opened, when the log says), extra, sure, fromLog (the log gave the price), fromGame (the game's data did), choices (one of several prices), places (the shops it may be from), rolled (a price
  // the vendor picks: { pick, from: [{ currency, min, max }] }), single (the shop sells one to a player) }.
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
    const base = { at: p && p.at, item: p && p.item || null, outcome: p && p.outcome, via: p && p.via || null, seller: p && p.vendor || sellerOf(p && p.via), count, gift: !!(p && p.gift), fromLog: false, fromGame: false, choices: [], places: [], rolled: null, single: false };
    const finish = (r, parts, shop, shopName) => {
      const whole = parts ? parts.map(x => Object.assign({}, x, { currency: currencyName(x.currency) }, { key: x.key || (currencyName(x.currency) === 'standing' && shop ? 'standing|' + shop : currencyName(x.currency) === 'credits' ? 'cur:RegularCredits' : undefined) }, { cost: isRange(x.cost) ? { min: x.cost.min * count, max: x.cost.max * count } : x.cost * count, shopName: x.shopName || (currencyName(x.currency) === 'standing' ? shopName : undefined) })) : null;
      const exact = whole && !whole.some(x => isRange(x.cost));
      return Object.assign(base, r, {
        shop, shopName: shopName || sellerOf(p && p.via), parts: whole, each: exact ? parts[0].cost : null, cost: exact ? whole[0].cost : null, currency: whole ? whole[0].currency : null,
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
      let extra = null, rolled = null;
      if (g.offer.random) {
        rolled = { pick: g.offer.random.pick, from: g.offer.random.from.map(x => ({ currency: currencyName((nameOf && nameOf(x.type)) || currencyWord(x.type.split('/').pop()) || words(x.type.split('/').pop())), min: x.min, max: x.max })) };
        const n = g.offer.random.pick, list = g.offer.random.from.map(x => (x.min === x.max ? amount(x.min) : amount(x)) + ' ' + ((nameOf && nameOf(x.type)) || currencyWord(x.type.split('/').pop()) || words(x.type.split('/').pop())));
        extra = (n === 1 ? 'One' : n === 2 ? 'Two' : String(n)) + ' of ' + list.join(', ') + ' (the vendor picks again every ' + (g.offer.hours || '?') + ' hours)';
      }
      return finish({ name: nameIt(first), fromGame: true, sure: true, vendor: known && known.x.vendor || null, extra, rolled, single: g.offer.limit === 1 }, g.parts, shop, shopName);
    }
    // 3. Wares neither table has, or has right.
    if (known) {
      const x = known.x, shop = x.shop && shops[x.shop] ? x.shop : tag;
      return finish({ name: x.name(known.m), vendor: x.vendor || null, sure: !!x.parts, extra: x.extra || null }, x.parts, shop, shop ? shops[shop].name || shop : x.shopName || null);
    }
    // 4. The wiki's shop table.
    let found = tag ? look(tag) : [];
    if (!found.length && !sellerOf(p && p.via)) found = look(null);
    const same = found.length > 0 && found.every(f => f.cost === found[0].cost && f.currency === found[0].currency && f.cost != null);
    const first = found[0] || null;
    const shop = found.length && found.every(f => f.shop === first.shop) ? first.shop : tag;
    const shopName = shop && shops[shop] ? shops[shop].name || shop : null;
    const parts = same ? [{ currency: first.currency, cost: first.cost }] : null;
    return finish({ name: nameIt(first), sure: same && (found.length === 1 || !!tag), extra: same ? first.extra : null, choices: same ? [] : found, places: found }, parts, shop, shopName);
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
    return { rows, totals: totalsOf(rows) };
  }
  // The spending per currency of finished purchases with a price; after assign(), only of the matched ones.
  function totalsOf(rows) {
    const sum = new Map();
    for (const r of rows) {
      if (r.cost == null || r.outcome !== 'done' || (r.match && r.match.state !== 'matched')) continue;
      for (const x of r.parts || []) {
        const c = currencyName(x.currency), standing = c === 'standing';
        const key = standing ? 'standing|' + (x.shopName || r.shopName) : c;
        const s = sum.get(key) || { currency: c, shopName: standing ? x.shopName || r.shopName : null, cost: 0 };
        s.cost += x.cost; sum.set(key, s);
      }
    }
    return [...sum.values()];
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
  // The purchases by the two copies they were made between: [{ from, to, spent [{ key, cost }], missions, near, clean, group }].
  function windowsOf(rows, history, missions) {
    const copies = (history || []).filter(h => h && h.changes).map(h => ({ t: Number(h.sourceTime) || Number(h.at) || 0, changes: h.changes })).filter(c => c.t).sort((a, b) => a.t - b.t);
    const groups = new Map(), out = [];
    if (copies.length < 2) return out;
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
      out.push({ from, to, spent, changes: copies[i].changes, missions: inMissions, near, clean, group });
    }
    return out;
  }
  function checkInventory(rows, history, missions) {
    for (const { from, to, spent, missions: inMissions, near, clean, group } of windowsOf(rows, history, missions)) {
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

  // ---------- One purchase, every source (2026-12-25) ----------
  const PAIR_MS = 10000;                // a panel's purchase and the log's: the same clock, but for a log read late
  const SAME_VISIT_MS = 30 * 60000;     // a price read this near a purchase stands for a panel that was not read
  const MOST_WAYS = 500;                // ways of sharing out what the inventory lost that are tried, per two copies
  const curKey = c => String(currencyName(c) || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/s$/, '');
  const byCurrency = ps => new Map((ps || []).map(x => [curKey(x.currency), x]));
  // Whether the parts `got` are the parts `want` (cost may be a range there), `times` over: the same currencies, no more, no fewer.
  function sameParts(got, want, times) {
    const a = byCurrency(got), b = byCurrency(want), n = times || 1;
    if (!a.size || a.size !== b.size || a.size !== got.length || b.size !== want.length) return false;
    for (const [k, x] of a) {
      const y = b.get(k); if (!y || y.cost == null) return false;
      if (isRange(y.cost) ? x.cost < y.cost.min * n || x.cost > y.cost.max * n : x.cost !== y.cost * n) return false;
    }
    return true;
  }
  // How many times `each` the parts `got` are (every currency the same whole number), or 0.
  function timesOf(got, each) {
    const first = got[0], b = byCurrency(each), y = first && b.get(curKey(first.currency));
    const n = y && !isRange(y.cost) && y.cost > 0 ? first.cost / y.cost : 0;
    return n >= 1 && Number.isInteger(n) && sameParts(got, each, n) ? n : 0;
  }
  const scaled = (parts, n, by) => parts.map(x => { const f = c => c * n / (by || 1); return Object.assign({}, x, { cost: isRange(x.cost) ? { min: f(x.cost.min), max: f(x.cost.max) } : f(x.cost) }); });
  // Whether the parts read may be a price the vendor picked from its list, for n of the ware.
  function mayRoll(got, rolled, n) {
    const of = new Map(rolled.from.map(x => [curKey(x.currency), x]));
    return got.length === rolled.pick && byCurrency(got).size === got.length && got.every(x => { const y = of.get(curKey(x.currency)); return y && x.cost >= y.min * n && x.cost <= y.max * n; });
  }

  // The panels read as something was bought: one entry a purchase, { at, item, read, clear, qty, parts, week (the price
  // read for that ware on another of its panels in the same visit, or null) }. Rows kept before `buys` have only the
  // time (boughtAt): their price is the row's.
  function readingsOf(vendorRows) {
    const out = [];
    const partsOf = costs => (costs || []).map(c => ({ currency: c.currency ? currencyName(c.currency) : null, cost: Number(c.amount) })).filter(x => x.cost > 0);
    for (const v of vendorRows || []) {
      if (!v) continue;
      const own = partsOf(v.costs), good = !v.uncertain && !v.changed && own.length > 0 && own.every(x => x.currency);
      const times = (v.times || []).map(Number);
      const week = at => (good && times.some(t => Math.abs(t - at) <= SAME_VISIT_MS) ? own : null);
      const buys = (v.buys || []).filter(b => b && b.at);
      for (const b of buys) {
        const parts = b.read ? partsOf(b.costs) : [];
        out.push({ at: Number(b.at), item: b.item || null, name: v.item || null, vendor: v.vendor || null, read: parts.length > 0, clear: !!b.clear && parts.length > 0 && parts.every(x => x.currency), qty: Number(b.qty) || 0, parts, week: week(Number(b.at)) });
      }
      for (const at of v.boughtAt || []) {
        if (buys.some(b => Math.abs(Number(b.at) - Number(at)) <= PAIR_MS)) continue;
        out.push({ at: Number(at), item: null, name: v.item || null, vendor: v.vendor || null, read: false, clear: false, qty: 1, parts: [], week: week(Number(at)) });
      }
    }
    return out;
  }
  // Each finished purchase with the one panel that is its own: the same ware, the nearest in time, each used once.
  function pair(rows, readings) {
    const near = [], plain = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    rows.forEach((r, i) => { if (r.outcome === 'done') readings.forEach((e, j) => {
      const d = Math.abs(Number(r.at) - e.at);
      if (d <= PAIR_MS && (e.item && r.item ? typeOf(e.item) === typeOf(r.item) : e.name && plain(e.name) === plain(r.name))) near.push([d, i, j]);
    }); });
    near.sort((a, b) => a[0] - b[0]);
    const of = new Map(), used = new Set();
    for (const [, i, j] of near) if (!of.has(i) && !used.has(j)) { of.set(i, readings[j]); used.add(j); }
    return of;
  }

  // A row's spending settled: the whole of it (parts), how many were bought, by which sources, and (basis)
  // whether a quantity's panel showed the price of 'all' or of 'one'.
  function settle(r, parts, count, by, basis, more, early) {
    Object.assign(r, { parts, count, cost: parts[0].cost, currency: parts[0].currency, each: parts[0].cost / count, choices: [], sure: true, match: { state: 'matched', by, basis, early: !!early } }, more || {});
    return r;
  }
  // A row not settled: what it may have cost (ways: [{ parts, count, by, shop, shopName }]), why, and no price of its own.
  function leave(r, why, ways, read) {
    const seen = new Set(), list = ways.filter(w => { const k = JSON.stringify(w.parts.map(x => [curKey(x.currency), x.cost, x.shopName || null])); return !seen.has(k) && seen.add(k); });
    Object.assign(r, { parts: null, cost: null, currency: null, each: null, sure: false, match: { state: 'unmatched', by: [], why, ways: list, read: read || null } });
    return r;
  }

  // The currencies the game shows as an icon alone on a panel, with no name beside the amount.
  const ICONS = new Set(['Platinum', 'credits', 'Ducats', 'standing'].map(curKey));
  // One purchase and its panel. The table's price (one, one of several, or a range) and the price read must be the same
  // for what was bought; a price read surely stands alone only where the tables have none.
  function weigh(r, e) {
    if (r.outcome !== 'done') { r.match = { state: 'unconfirmed', by: [] }; return; }
    const from = r.fromLog ? 'log' : r.fromGame ? 'game' : 'table';
    const one = r.parts ? scaled(r.parts, 1, r.count) : null, exact = !!one && !one.some(x => isRange(x.cost));
    // One price wherever it is sold is its price, but standing is a different one at each syndicate.
    const everywhere = exact && !r.sure && (r.places || []).length > 1, apart = everywhere && one[0].currency === 'standing', sure = r.sure || everywhere && !apart;
    const tables = one && !apart ? [{ each: one, shop: r.shop, shopName: r.shopName }]
      : (apart ? r.places : r.choices || []).filter(c => c.cost != null && c.currency).map(c => ({ each: [{ currency: c.currency, cost: c.cost, shopName: c.currency === 'standing' ? c.shopName : undefined, key: c.currency === 'standing' ? 'standing|' + c.shop : undefined }], shop: c.shop, shopName: c.shopName }));
    const tableWays = tables.filter(t => !t.each.some(x => isRange(x.cost))).map(t => ({ parts: scaled(t.each, r.count), count: r.count, by: [from], shop: t.shop, shopName: t.shopName }));
    if (from === 'log') {   // the game's own question named the price: nothing read from a picture outweighs it
      return void settle(r, r.parts, r.count, ['log']);
    }
    // What the panel said: the whole for the quantity chosen, or the price of one of them. (A pack's cards, r.count.)
    const read = e && e.read ? e.parts : e && e.week ? e.week : null, clear = !!e && (e.read ? e.clear : !!e.week);
    const many = Math.max(r.count, e && e.read ? e.qty : 1), counted = !e || !e.read || e.qty > 0;
    // (2026-12-26, a real evening) A price of one amount beside an icon (standing, Platinum, Credits, Ducats): the amount
    // is read, the currency is not. The lists name it when one of them has just that amount in such a currency.
    const icon = read && read.length === 1 && !read[0].currency ? read[0].cost : 0;
    const iconOf = !icon ? [] : [...new Set(tables.filter(t => t.each.length === 1 && ICONS.has(curKey(t.each[0].currency)) && [1, many].some(n => t.each[0].cost * n === icon)).map(t => t.each[0].currency))];
    const named = iconOf.length === 1 ? [{ currency: iconOf[0], cost: icon }] : read && read.every(x => x.currency) ? read : null;
    const early = !!(e && !e.read && e.week);
    // Whether how many were bought is known: a pack's cards, the panel, or a ware sold once to a player.
    const known = r.count > 1 || !!(e && e.read && e.qty > 0) || r.single;
    const open = ways => (known ? ways : ways.map(w => Object.assign(w, { loose: true, uncounted: !counted && w.by[0] === 'screen' })));
    const readWays = !named ? [] : (e.read ? [1] : []).concat(many > 1 || !e.read ? [many] : []).map(n => ({ parts: scaled(named, n), count: many, by: ['screen'], soft: !clear, basis: e.read && many > 1 ? (n > 1 ? 'one' : 'all') : undefined }))
      .filter(w => !r.rolled || mayRoll(w.parts, r.rolled, w.count));
    const withShop = (way, t) => ({ parts: t.each.map(y => Object.assign({}, y, { cost: byCurrency(way.parts).get(curKey(y.currency)).cost })), count: way.count, by: [from, 'screen'], basis: way.basis, shop: t.shop, shopName: t.shopName });
    const fits = [];
    for (const t of tables) {
      for (const w of readWays) if (sameParts(w.parts, t.each, w.count)) { fits.push(withShop(w, t)); break; }
      // A quantity panel whose number was not read: the price says how many.
      const n = named && !counted && !fits.length ? timesOf(named, t.each) : 0;
      if (n) fits.push(withShop({ parts: named, count: n }, t));
    }
    const priceKey = w => JSON.stringify(w.parts.map(x => [curKey(x.currency), x.cost, x.shopName || null]));
    if (fits.length && fits.every(f => priceKey(f) === priceKey(fits[0]))) {
      if (!known && fits[0].count === 1) return void leave(r, 'count', fits.map(f => Object.assign(f, { loose: true, uncounted: !counted })), named);
      const f = fits[0], shared = fits.every(x => x.shop === f.shop);
      return void settle(r, f.parts, f.count, f.by, f.basis, shared ? { shop: f.shop, shopName: f.shopName, extra: null } : { extra: null }, early);
    }
    if (fits.length) return void leave(r, 'several', fits, named);
    const standing = w => Object.assign({}, w, { parts: w.parts.map(x => (x.currency === 'standing' ? Object.assign({ key: r.shop ? 'standing|' + r.shop : undefined, shopName: r.shopName || undefined }, x) : x)) });
    if (icon && !named && !tables.length) {   // in no list: every currency an icon stands for, until the inventory tells which
      const ways = ['Platinum', 'credits', 'Ducats'].concat(/Syndicate$/.test(r.shop || '') ? ['standing'] : []).map(c => standing({ parts: [{ currency: c, cost: icon }], count: many, by: ['screen'], soft: true }));
      return void leave(r, 'icon', open(ways), read);
    }
    const alone = readWays.map(standing);
    if (named && clear) {
      if (exact && sure || tables.length && (!one || !exact) || !alone.length) { leave(r, 'differ', tableWays.concat(alone), named); r.match.seen = known && !!e.read; return; }
      if (!counted) return void leave(r, 'count', open(alone), named);
      if (alone.length === 1 && !known) return void leave(r, 'count', open(alone), named);
      if (alone.length === 1) return void settle(r, alone[0].parts, alone[0].count, r.rolled ? [from, 'screen'] : ['screen'], undefined, { extra: null }, early);
      return void leave(r, 'quantity', tableWays.concat(alone), named);
    }
    // (2026-12-25, a price that nothing bears out is not counted) The list alone: said, and left open for the inventory.
    const n = e && e.read && e.qty > 1 ? many : r.count, listed = open(exact && sure ? [Object.assign({}, tableWays[0], { parts: scaled(one, n), count: n })] : tableWays);
    leave(r, named ? 'unsure' : exact && sure ? (known ? 'list' : 'count') : tableWays.length > 1 ? 'several' : tableWays.length ? 'shop' : 'none', listed.concat(alone), named);
  }

  // What the inventory lost settles what is left: purchases that share a currency together, when exactly one way of
  // choosing among what they may have cost is what was lost. A ware whose number is not known may have been bought as
  // often as it came in. With a mission in between, or copies far apart, only prices with no choice are borne out so.
  function byInventory(rows, history, missions, nameOf, table) {
    const shops = (table && table.shops) || {}, ids = new Map();
    for (const h of history || []) for (const k of Object.keys((h && h.changes) || {})) {
      if (!k.startsWith('MiscItems|')) continue;
      const n = curKey(inventoryKeyName(k, nameOf, shops)); if (n) ids.set(n, ids.has(n) && ids.get(n) !== k ? null : k);
    }
    const keyed = ps => (ps || []).map(x => (x.key ? x : Object.assign({}, x, { key: x.currency === 'credits' ? 'cur:RegularCredits' : /^platinum$/i.test(x.currency || '') ? 'cur:PremiumCredits' : ids.get(curKey(x.currency)) || undefined })));
    for (const r of rows) {
      if (r.parts) r.parts = keyed(r.parts);
      if (r.match && r.match.ways) r.match.ways = r.match.ways.map(w => Object.assign({}, w, { parts: keyed(w.parts).map(x => (x.key ? x : Object.assign({}, x, { key: 'none|' + curKey(x.currency) }))) }));   // (a currency no copy ever saw change was not lost here)
    }
    for (const w of windowsOf(rows, history, missions)) {
      const lost = new Map(w.spent.map(x => [x.key, x.cost])), fixed = new Map();
      for (const r of w.group) if (r.match.state === 'matched') for (const x of r.parts) if (x.key) fixed.set(x.key, (fixed.get(x.key) || 0) + x.cost);
      const came = r => {
        const id = typeOf(r.item); if (!id || w.group.filter(x => typeOf(x.item) === id).length > 1) return 0;
        return Object.entries(w.changes).reduce((m, [k, v]) => (k.endsWith('|' + id) && Array.isArray(v) ? Math.max(m, (Number(v[1]) || 0) - (Number(v[0]) || 0)) : m), 0);
      };
      const left = w.group.filter(r => r.match.state === 'unmatched' && r.match.ways.length)
        .map(r => {
          // (a quantity panel whose number was not read: its price may be the whole one, so what came in says how many)
          const n = w.clean ? came(r) : 0, own = r.match.ways.filter(y => !y.uncounted || n > 0).map(y => (y.uncounted ? Object.assign({}, y, { count: n }) : y));
          return { r, ways: own.concat(n > 1 ? r.match.ways.filter(y => y.loose).map(y => Object.assign({}, y, { parts: scaled(y.parts, n), count: n })) : []) };
        }).filter(z => z.ways.length);
      // (2026-12-26, a bundle bought between missions) Missions between the two copies bring and take most things, but never
      // spend Platinum: one purchase that alone can have cost Platinum, and an equal amount gone, belong together.
      const PLAT = 'cur:PremiumCredits', gone = lost.get(PLAT) || 0;
      if (!w.clean && gone) {
        const isPlat = ps => (ps || []).some(x => x.key === PLAT);
        const may = w.group.filter(r => (r.match.state === 'unmatched' ? !r.match.ways.length || r.match.ways.some(y => isPlat(y.parts)) : isPlat(r.parts)));
        const at = may.length === 1 ? left.findIndex(z => z.r === may[0]) : -1;
        // (a panel's number of wares not read says nothing against it: what is gone is the price of one, once)
        const fit = may.length !== 1 || may[0].match.state !== 'unmatched' ? [] : may[0].match.ways.filter(y => y.parts.length === 1 && isPlat(y.parts) && y.parts[0].cost === gone);
        if (fit.length === 1) {
          const y = fit[0]; if (at >= 0) left.splice(at, 1);
          settle(may[0], y.parts, y.count, [...new Set(y.by.concat('inventory'))], y.basis, y.shop ? { shop: y.shop, shopName: y.shopName, extra: null } : { extra: null });
        }
      }
      while (left.length) {
        const some = [left.pop()], all = new Set();
        for (let i = 0; i < some.length; i++) {
          for (const y of some[i].ways) for (const x of y.parts) all.add(x.key);
          for (let k = left.length - 1; k >= 0; k--) if (left[k].ways.some(y => y.parts.some(x => all.has(x.key)))) some.push(left.splice(k, 1)[0]);
        }
        if (some.reduce((n, z) => n * z.ways.length, 1) > MOST_WAYS || !w.clean && some.some(z => z.ways.length > 1 || z.ways[0].soft)) continue;
        const found = [];
        const go = (i, sum, picks) => {
          if (found.length > 1) return;
          if (i === some.length) {
            if (![...all].every(k => (lost.get(k) || 0) === (sum.get(k) || 0))) return;
            // (an unsure panel may lack a currency: then nothing else may have gone that is not accounted for)
            if (picks.some(y => y.soft) && [...lost].some(([k, n]) => n !== (sum.get(k) || 0))) return;
            found.push(picks); return;
          }
          for (const y of some[i].ways) { const sums = new Map(sum); for (const x of y.parts) sums.set(x.key, (sums.get(x.key) || 0) + x.cost); go(i + 1, sums, picks.concat([y])); }
        };
        go(0, fixed, []);
        if (found.length === 1) some.forEach((z, i) => { const y = found[0][i]; settle(z.r, y.parts, y.count, [...new Set(y.by.concat('inventory'))], y.basis, y.shop ? { shop: y.shop, shopName: y.shopName, extra: null } : { extra: null }); });
      }
    }
  }

  // Whether a quantity's panel shows the price of all of them or of one. It was the price of all on the two real panels
  // whose price for one was known (2026-12-26), so the ones left open for that alone are settled so. When a purchase
  // settled otherwise shows a panel with the price of one, only at least two that all say so decide. Returns how many.
  function byBasis(rows) {
    const seen = rows.map(r => r.match.basis).filter(Boolean);
    if (seen.includes('one') && (seen.length < 2 || new Set(seen).size > 1)) return 0;
    const basis = seen[0] || 'all';
    let n = 0;
    for (const r of rows) {
      if (r.match.state !== 'unmatched' || r.match.why !== 'quantity') continue;
      const ways = r.match.ways.filter(w => w.basis === basis && !w.soft);
      if (ways.length !== 1 || r.match.ways.some(w => !w.basis)) continue;
      settle(r, ways[0].parts, ways[0].count, ways[0].by, undefined, { extra: null }); n++;
    }
    return n;
  }

  // (2026-12-27) A price list out of date: the panel, read surely, says another price every time, and each such purchase
  // stayed open. Two witnesses outweigh the list: the same price for the same ware on a panel of another visit, or one the
  // inventory settled. Not where one price is the other with digits lost at an end ("5,000" for "15,000") or
  // with a look-alike digit (3 and 8): a reader can misread that way twice. Only panels for one of the ware; the inventory still has its say after. Returns how many.
  function byRepeat(rows) {
    const LIKE = /^(?:[0689]{2}|[35][3568]|[68][35]|17|71)$/, digits = ps => ps.map(x => String(x.cost));
    const cut = (a, b) => a !== b && (a.startsWith(b) || a.endsWith(b) || b.startsWith(a) || b.endsWith(a) || a.length === b.length && [...a].every((d, i) => d === b[i] || LIKE.test(d + b[i])));
    const open = rows.filter(r => r.match.state === 'unmatched' && r.match.why === 'differ' && r.match.seen && r.item).map(r => ({ r, own: r.match.ways.filter(w => w.by.length === 1 && w.by[0] === 'screen' && !w.soft) }))
      .filter(z => z.own.length === 1 && z.own[0].count === 1 && !z.r.match.ways.some(w => w !== z.own[0] && digits(w.parts).some(a => digits(z.own[0].parts).some(b => cut(a, b)))));
    const same = (z, r, parts) => typeOf(r.item) === typeOf(z.r.item) && sameParts(parts, z.own[0].parts, 1);
    const sure = open.filter(z => open.some(o => o !== z && Math.abs(o.r.at - z.r.at) > SAME_VISIT_MS && same(z, o.r, o.own[0].parts))
      || rows.some(r => r !== z.r && r.item && r.match.state === 'matched' && r.match.by.includes('inventory') && same(z, r, scaled(r.parts, 1, r.count))));
    for (const z of sure) settle(z.r, z.own[0].parts, 1, ['screen'], undefined, { extra: null });
    return sure.length;
  }

  // Every purchase with its spending, or marked not matched (r.match = { state: 'matched' | 'unmatched' | 'unconfirmed',
  // by: ['log' | 'game' | 'table' | 'screen' | 'inventory' | 'you'], why, ways }): { rows, totals, unmatched (how many) }.
  // sources: { vendorRows (/api/vendors/prices rows), history, missions, nameOf, table, corrections (what the
  // player said was paid: [{ at, item (the item or its name), count, costs: [{ currency, amount }] }]) }.
  function assign(priced, sources) {
    const rows = priced.rows, s = sources || {}, of = pair(rows, readingsOf(s.vendorRows));
    const own = new Map((s.corrections || []).filter(c => c && (c.costs || []).length).map(c => [c.at + '|' + c.item, c]));
    rows.forEach((r, i) => {
      const c = r.outcome === 'done' && own.get(idOf(r));
      if (!c) return void weigh(r, of.get(i) || null);
      settle(r, c.costs.map(x => { const cur = currencyName(x.currency); return { currency: cur, cost: Number(x.amount), shopName: cur === 'standing' ? r.shopName || undefined : undefined, key: cur === 'standing' && r.shop ? 'standing|' + r.shop : undefined }; }), Math.max(1, Number(c.count) || 1), ['you'], undefined, { extra: null });
    });
    byInventory(rows, s.history, s.missions, s.nameOf, s.table);
    if (byBasis(rows) + byRepeat(rows)) byInventory(rows, s.history, s.missions, s.nameOf, s.table);   // (what is settled now may settle a neighbour)
    checkInventory(rows, s.history, s.missions);
    return { rows, totals: totalsOf(rows), unmatched: rows.filter(r => r.match.state === 'unmatched').length };
  }
  // A purchase's own mark, for a correction of it.
  function idOf(r) { return r.at + '|' + (r.item || r.name); }
  // Why a purchase is not matched, or what bears its price out, in words ('' when there is nothing to add).
  function matchText(r) {
    const m = r && r.match; if (!m) return '';
    const say = ps => ps.map(x => partText(x, r.shopName)).join(' + ');
    if (m.state === 'matched') return m.by.includes('you') ? 'Set by you' : m.by.includes('screen') ? (m.by.length > 1 ? 'The price on the shop\'s panel agrees' : 'Read from the shop\'s panel' + (m.early ? ' in the same visit' : ' as you bought it')) : m.by.includes('inventory') ? 'Your inventory lost just this' : '';
    if (m.state !== 'unmatched') return '';
    const table = (m.ways || []).filter(w => !w.by.includes('screen'));
    if (m.why === 'differ') return 'Not matched: the shop\'s panel showed ' + say(m.read) + (table.length === 1 ? ', the price list says ' + say(table[0].parts) : ', which no price list has');
    if (m.why === 'icon') return 'Not matched: the shop\'s panel showed ' + amount(m.read[0].cost) + ', in a currency Pantheon could not tell';
    if (m.why === 'unsure') return 'Not matched: the shop\'s panel was read as ' + say(m.read) + ', but not surely';
    if (m.why === 'quantity') return 'Not matched: the shop\'s panel showed ' + say(m.read) + ', for one or for all of them';
    if (m.why === 'count') return 'Quantity not known: ' + say(m.ways[0].parts) + ' for one';
    if (m.why === 'list') return 'Not matched: the price list says ' + say(m.ways[0].parts) + ', but neither the shop\'s panel nor your inventory bears it out';
    if (m.why === 'several') return 'Not matched: it is sold for different prices' + (m.ways.length <= 3 ? ' (' + m.ways.map(w => say(w.parts)).join(' or ') + ')' : '');
    if (m.why === 'shop') return 'Not matched: ' + say(m.ways[0].parts) + ' if it was this shop\'s';
    return 'Not matched: price not known';
  }

  const api = { assign, matchText, idOf, price, priceAll, priceText, currencyName, shopOf, typeOf, checkInventory, inventoryText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PantheonPurchases = api;
})(typeof window !== 'undefined' ? window : globalThis);
