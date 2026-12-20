// Pantheon engine: the background watch (R143). Pure functions shared by the Kairos page and the helper.
// The helper runs this file, with gamedata.js, drops.js, account.js, goals.js and kairos.js, in Windows' own
// JavaScript engine (chakra.dll, helper/PantheonJs.cs), so phone alerts go out by the same rules while the page is
// closed. Those six files must keep to the syntax that engine reads: no `??`, no `?.`, no `{ ...object }`, and no
// bare `globalThis` (the helper defines it first). The helper's checks load them there to catch a slip.
'use strict';

(function (global) {
  function plainId(id) { return PantheonCodex.idOf(id); }
  // A catalogue row by game id, with or without the /StoreItems/ part.
  function rowOf(byId, id) {
    if (!byId) return null;
    const plain = plainId(id);
    return byId.get(id) || byId.get(plain) || byId.get(PantheonCodex.storeIdOf(plain)) || null;
  }
  function itemName(byId, id) {
    const row = rowOf(byId, id);
    return row ? row.name : (typeof PantheonLabels !== 'undefined' ? PantheonLabels.name(id) : String(id).split('/').pop().replace(/([a-z])([A-Z])/g, '$1 $2'));   // (2026-12-18, labels) one resolver
  }
  // What a relic can hold (game ids), from the game data: Varzia's relics are matched by what is inside them.
  function relicRewards(byId, id) {
    const row = rowOf(byId, id);
    return row && row.entry && Array.isArray(row.entry.relicRewards) ? row.entry.relicRewards.map(r => r.rewardName).filter(Boolean) : [];
  }
  // Node code -> "Name (Planet)" from ExportRegions.
  function nodeNames(regions) {
    const out = {};
    for (const r of regions || []) if (r && r.uniqueName && r.name) out[r.uniqueName] = r.name + (r.systemName ? ' (' + r.systemName + ')' : '');
    return out;
  }

  // The things the active goals still need, and the goals' own things: what Kairos looks for in the world.
  // ctx: { recipes (ExportRecipes' list), byId (catalogue row by id), account (PantheonAccount.buildAccount or
  // null: then nothing counts as owned), dropIndex (PantheonDrops.buildDropIndex or null), bought(id) and comesWith(id)
  // (optional, PantheonGoals.plan's: gear the Market sells built is bought, not looked for in the world; BH3-063) }.
  // Returns [{ id, name, goal, count? }].
  function wanted(goals, ctx) {
    const c = ctx || {};
    if (!goals || !c.recipes || !c.byId) return [];
    const index = global.PantheonGoals.recipeIndex(c.recipes);
    const active = goals.filter(g => !g.done);
    const gathered = id => {
      const row = c.byId.get(id);
      return !!(row && row.category === 'Resource' && c.dropIndex && global.PantheonDrops.sourcesFor(c.dropIndex, row.name).length);
    };
    const plan = global.PantheonGoals.plan(active, index, c.account || null, { gathered, bought: c.bought, comesWith: c.comesWith });
    const out = plan.missing.map(m => ({ id: m.id, name: itemName(c.byId, m.id), goal: false, count: m.count }));
    for (const g of plan.goals) if (!g.done && !g.coming && g.goal && g.goal.item) out.push({ id: g.goal.item, name: itemName(c.byId, g.goal.item), goal: true });
    return out;
  }

  // The helper's side: everything the watch needs, worked out from the stored files in one go.
  // input: { files (export key -> parsed export file, as the page loads them), drops (WFCD drops or null),
  // inventory (the current account's stored inventory or null), goals (the saved goals), acquisition (optional: the
  // wiki's acquisition.json, for gear the Market sells built and gear that comes with other gear; BH3-063) }.
  // Returns { wanted, relics: { relic id -> { name, rewards } } (only relics that can hold a wanted thing), nodes }.
  function watchList(input) {
    const i = input || {};
    const files = i.files || {};
    const catalogue = global.PantheonGameData.buildCatalogue(files);
    const byId = new Map(catalogue.map(r => [r.id, r]));
    const dropIndex = i.drops ? global.PantheonDrops.buildDropIndex(i.drops) : null;
    // (data convergence, step 3) With the account record given: its values laid over the copy, as the page lays them
    // (PantheonAccount.fromRecord), so the phone's list and the page agree. Without one, or one behind the copy: the copy.
    const laid = i.inventory && i.record && global.PantheonAccount.fromRecord ? global.PantheonAccount.fromRecord(i.inventory, i.record, { copyAt: i.copyAt, knownItem: id => byId.has(id) }) : null;
    const inventory = laid && laid.record ? laid.inv : i.inventory;
    const account = inventory ? global.PantheonAccount.buildAccount(inventory, catalogue, laid && laid.record ? { eelog: { xp: laid.laid.xp } } : undefined) : null;
    const recipes = files.ExportRecipes && files.ExportRecipes.ExportRecipes;
    const GEAR = /^(Warframe|Primary|Secondary|Melee|Companion|Companion weapon|Archwing|Arch-gun|Arch-melee|Necramech|Amp)$/;
    const acq = i.acquisition ? global.PantheonGoals.acquisitionIndex(i.acquisition, catalogue.filter(r => GEAR.test(r.category))) : null;
    const comes = global.PantheonGoals.comesWithIndex ? global.PantheonGoals.comesWithIndex(catalogue, i.acquisition || null) : null;
    const list = wanted(i.goals || [], { recipes, byId, account, dropIndex, bought: acq ? id => acq.buy.get(id) || null : undefined, comesWith: comes ? id => comes.get(plainId(id)) || null : undefined });
    const keys = new Set(list.map(x => plainId(x.id)));
    const relics = {};
    if (keys.size) {
      for (const r of catalogue) {
        if (!r.entry || !Array.isArray(r.entry.relicRewards)) continue;
        const inside = r.entry.relicRewards.map(x => x.rewardName).filter(Boolean);
        if (inside.some(x => keys.has(plainId(x)))) relics[plainId(r.id)] = { name: r.name, rewards: inside };
      }
    }
    const regions = files.ExportRegions && files.ExportRegions.ExportRegions;
    // (s57) With the shop table given (opt-in phone alerts for rotating shops): the shops' part too.
    const shops = i.shops ? shopWatch({ table: i.shops.table, config: i.shops.config, inventory: inventory, now: i.now }, files, catalogue) : null;
    return { wanted: list, relics, nodes: nodeNames(regions), account: account ? true : false, record: laid && laid.record ? true : false, shops: shops };
  }

  // The world matched against a watch list (watchList's shape): PantheonKairos.alerts with the list's lookups.
  function found(world, list, now) {
    const l = list || {};
    if (!world) return [];
    const relic = id => (l.relics || {})[plainId(id)] || null;
    return global.PantheonKairos.alerts(world, l.wanted || [], now, {
      nodeName: code => (l.nodes || {})[code] || '',
      itemName: id => { const r = relic(id); return r ? r.name : ''; },
      relicRewards: id => { const r = relic(id); return r ? r.rewards : []; }
    });
  }

  // ---- Rotating shops (s57, the owner 2026-12-03: "rotation alerts as phone alerts, opt-in") ----
  // The heavy part, with the watch list: every rotating ware of every shop with whether you have it (PantheonShops.tile:
  // owned, built, or a thing you only ever count), the ids of what Baro may bring (so the world's list can be read
  // without the game data), the things you hold (for Varzia's live list) and her bundles. input: { table (shops.json),
  // config (standing.json), inventory, now }; files and catalogue as watchList has them. Returns null without a table.
  function shopWatch(input, files, catalogue) {
    const i = input || {}, S = global.PantheonShops, O = global.PantheonOwned;
    if (!i.table || !S || !O) return null;
    const table = S.prepare(i.table), config = i.config || {};
    const owned = O.index(i.inventory || {}, config), traits = O.traits(files, catalogue);
    const ctx = { owned: owned, traits: traits, config: config, table: table, report: null, rot: null, now: Number(i.now) || Date.now() };
    const shops = [], baroKeys = new Set();
    for (const tag of Object.keys(table.shops || {})) {
      const shop = table.shops[tag], wares = [];
      for (const w of shop.wares || []) {
        if (!w || !w.name || !w.rotation || w.rotation === 'permanent' || w.rotation === 'varzia') continue;
        const t = S.tile(w, tag, null, ctx);
        wares.push({ name: String(w.name), rotation: w.rotation, rotIndex: w.rotIndex == null ? null : w.rotIndex, rotAnchor: w.rotAnchor || null, rotDays: w.rotDays || null,
          rotCount: w.rotCount || null, rotMatch: w.rotMatch || null, have: !!(t.owned || (t.built && !t.reusable) || t.stack) });
        if (w.rotation === 'baro') baroKeys.add(O.nameKey(w.name));
      }
      if (wares.length) shops.push({ tag: tag, name: String(shop.name || tag), wares: wares });
    }
    const baroIds = {};
    if (baroKeys.size) for (const r of catalogue || []) if (r && r.id && baroKeys.has(O.nameKey(r.name))) baroIds[O.plain(r.id)] = r.name;
    const held = [];
    owned.held.forEach(id => { if (!owned.stacks.has(id)) held.push(id); });
    return { shops: shops, baroIds: baroIds, held: held, bundles: table.bundles || null, varziaName: table.shops && table.shops.Varzia ? String(table.shops.Varzia.name) : 'Varzia' };
  }
  // The light part, each round: what the rotating shops have on sale now (the world state; Acrithis's picks from the
  // wiki's report), how many of those you do not have, and when the stock changes. Returns [{ tag, name, now, lack,
  // until }], only shops with something on sale.
  function shopState(world, sw, acrithis, now) {
    const S = global.PantheonShops, R = global.PantheonRotations;
    if (!world || !sw || !S || !R) return [];
    const names = sw.baroIds || {};
    const rot = R.build({ world: world, news: [], acrithis: acrithis || null, name: id => names[id] || null, now: now });
    const ctx = { rot: rot, now: now };
    const out = [];
    for (const shop of sw.shops || []) {
      const live = shop.wares.filter(w => S.state(w, ctx) === 'now');
      if (!live.length) continue;
      const first = live[0];
      let until = null;
      if (first.rotation === 'baro' && rot.baro) until = rot.baro.leave || null;
      else if (first.rotation === 'steelpath' || first.rotation === 'acrithis') until = S.rotationNext('week', now);
      else if (first.rotation === 'weekloop') { try { until = S.loopTurn(first.rotAnchor, Number(first.rotDays), Number(first.rotCount), now).next; } catch (e) { until = null; } }
      else if (first.rotation === 'event' && typeof rot.operation === 'function') until = rot.operation(String(first.rotMatch)).end || null;
      out.push({ tag: shop.tag, name: shop.name, now: live.length, lack: live.filter(w => !w.have).length, until: until });
    }
    // Varzia: the game's own list of this rotation (her always-there stock is not a rotation).
    const vw = R.varziaWares(world, () => null, sw.bundles);
    if (vw && vw.length) {
      const held = new Set(sw.held || []), turn = vw.filter(w => w.rotation === 'varzia');
      if (turn.length) out.push({ tag: 'Varzia', name: sw.varziaName || 'Varzia', now: turn.length, lack: turn.filter(w => !(w.types || []).every(id => held.has(plainId(id)))).length, until: rot.varziaUntil || null });
    }
    return out;
  }
  // As phone lines: a shop with something you do not have, once per rotation (the key holds when it changes).
  function shopLines(state, whenText) {
    const w = whenText || when;
    return (state || []).filter(s => s.lack > 0).map(s => ({
      key: ('shop:' + s.tag + ':' + (s.until || 0)).replace(/[^A-Za-z0-9:_/.-]/g, '_').slice(0, 300),
      text: (s.name + ': ' + s.now + (s.now === 1 ? ' ware' : ' wares') + ' on sale now, ' + s.lack + ' you do not have' + (s.until ? '. The stock changes ' + w(s.until) : '') + '.').slice(0, 300)
    }));
  }

  // (2026-12-19, polish pass 2) The hour without a leading zero, as Kairos's own times (kairosWhen).
  function when(ms) { return new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
  // Kairos's matches as phone lines: { key, text }. The key names the thing and its end, so each goes out once.
  function phoneLines(foundList, whenText) {
    const w = whenText || when;
    return (foundList || []).map(a => ({
      key: (a.kind + ':' + (a.id || 'all') + ':' + (a.to || 0)).replace(/[^A-Za-z0-9:_/.-]/g, '_').slice(0, 300),
      text: (a.text + (a.to ? '. Ends ' + w(a.to) + '.' : '.')).slice(0, 300)
    }));
  }

  const api = { plainId, rowOf, itemName, relicRewards, nodeNames, wanted, watchList, found, when, phoneLines, shopWatch, shopState, shopLines };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonWatch = api;
})(typeof window !== 'undefined' ? window : globalThis);
