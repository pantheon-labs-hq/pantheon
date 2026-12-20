// Pantheon engine: what the account holds, for shop screens (plan 24 step 2, Ebisu). Pure functions.
// The rules are the Syndicates & Vendors tool's (its SOURCES.md "Ownership on a shop tile" and Get-SyndicateReport):
// holding a resource or a consumable is a count, not ownership; a few things the game files as stacks are kept for
// good; a part built into a Zaw, Kitgun, Amp or MOA is built though it is no longer in the inventory by itself.
// index(inv, config): the inventory as the helper keeps it (its lists, plus OtherHeld: ids and counts of the lists
// it drops); config: app/data/wiki/standing.json (for ownedOnce).
// traits(files, catalogue): what DE's game data says about items: what a blueprint builds, which part goes into
// which item, which blueprints stay after building, what gives mastery, look-alikes that share a name.
'use strict';

(function (global) {
  // Lists whose entries are used up: holding some does not mean a ware is owned.
  const STACK_LISTS = ['MiscItems', 'Consumables', 'FusionTreasures', 'CrewShipRawSalvage', 'CrewShipAmmo', 'LevelKeys'];
  // Lists that say something about an item without holding it.
  const NOT_HELD_COUNT = ['XPInfo', 'EvolutionProgress', 'LoreFragmentScans', 'PersonalTechProjects', 'FocusUpgrades'];
  const plain = id => PantheonCodex.idOf(id);   // (index plan step 4b: the one plain id)
  const nameKey = s => PantheonCodex.nameKey(s);   // (index plan step 4b: the one name key)

  // A pattern from the table (written for .NET: "(?i)" in front means any case).
  function pattern(text) {
    const t = String(text || '');
    try { return /^\(\?i\)/.test(t) ? new RegExp(t.slice(4), 'i') : new RegExp(t); } catch (e) { return null; }
  }

  function index(inv, config) {
    const I = inv || {}, once = ((config && config.ownedOnce) || []).map(x => pattern(x && x.match)).filter(Boolean);
    const ownedOnce = id => once.some(re => re.test(id));
    const held = new Set(), count = new Map(), stacks = new Set(), usedParts = new Map(), xp = new Map(), mastered = new Set(), rankCounts = new Map();
    const add = (list, id, n) => {
      held.add(id);
      if (NOT_HELD_COUNT.indexOf(list) >= 0) return;
      count.set(id, (count.get(id) || 0) + n);
      if (STACK_LISTS.indexOf(list) >= 0 && !ownedOnce(id)) stacks.add(id);
    };
    for (const list of Object.keys(I)) {
      const value = I[list];
      if (!Array.isArray(value)) continue;
      for (const e of value) {
        if (!e || typeof e !== 'object' || !e.ItemType) continue;
        const id = String(e.ItemType);
        add(list, id, e.ItemCount != null && isFinite(Number(e.ItemCount)) ? Math.trunc(Number(e.ItemCount)) : 1);
        // A modular item lists the parts it was built from: those parts are built.
        if (Array.isArray(e.ModularParts)) for (const part of e.ModularParts) if (part && !usedParts.has(String(part))) usedParts.set(String(part), id);
      }
    }
    // The lists the helper does not keep whole: ids and counts only.
    const other = I.OtherHeld && typeof I.OtherHeld === 'object' ? I.OtherHeld : {};
    for (const list of Object.keys(other)) {
      const ids = other[list];
      if (!ids || typeof ids !== 'object') continue;
      for (const id of Object.keys(ids)) add(list, id, Math.trunc(Number(ids[id])) || 1);
    }
    for (const x of Array.isArray(I.XPInfo) ? I.XPInfo : []) {
      if (!x || !x.ItemType) continue;
      mastered.add(String(x.ItemType));
      if (x.XP != null) xp.set(String(x.ItemType), Number(x.XP) || 0);
    }
    // Mods and arcanes: how many copies at each rank (ranked copies in Upgrades, spares at rank 0 in RawUpgrades).
    const addRank = (id, lvl, n) => { if (!rankCounts.has(id)) rankCounts.set(id, new Map()); const m = rankCounts.get(id); m.set(lvl, (m.get(lvl) || 0) + n); };
    for (const u of Array.isArray(I.Upgrades) ? I.Upgrades : []) {
      if (!u || !u.ItemType) continue;
      const m = /"lvl"\s*:\s*(\d+)/.exec(String(u.UpgradeFingerprint || ''));
      addRank(String(u.ItemType), m ? Number(m[1]) : 0, 1);
    }
    for (const u of Array.isArray(I.RawUpgrades) ? I.RawUpgrades : []) if (u && u.ItemType) addRank(String(u.ItemType), 0, u.ItemCount != null ? Math.trunc(Number(u.ItemCount)) || 0 : 1);
    return { held, count, stacks, usedParts, xp, mastered, rankCounts, has: id => held.has(id), countOf: id => count.get(id) || 0 };
  }

  // A recipe ingredient that is a part of the thing built (not a shared resource like Orokin Cells).
  function isPart(id) {
    const s = String(id || '');
    if (/\/Mechs\/[A-Za-z0-9]+Item$/.test(s)) return true;   // Necramech and Necraloid arch-gun parts sit under /Gameplay/
    if (/\/MiscItems\/|\/Resources\/|\/Gameplay\//.test(s)) return false;
    return /Blueprint$|Component$|\/Recipes\/|\/WeaponParts\//.test(s);
  }
  const PER_RANK = { Warframe: 1000, Archwing: 1000, Necramech: 1000, Companion: 1000, Primary: 500, Secondary: 500, Melee: 500, 'Arch-gun': 500, 'Arch-melee': 500, Amp: 500, 'Companion weapon': 500 };

  function traits(files, catalogue) {
    const product = new Map(), reusable = new Set();
    const recipes = (files && files.ExportRecipes && files.ExportRecipes.ExportRecipes) || [];
    for (const r of recipes) {
      if (!r || !r.uniqueName || !r.resultType) continue;
      product.set(r.uniqueName, r.resultType);
      if (r.consumeOnUse === false) reusable.add(r.uniqueName);
    }
    // A part goes into the item whose recipe asks for it (Vauban Systems -> Vauban).
    for (const r of recipes) {
      if (!r || !r.resultType) continue;
      for (const g of r.ingredients || []) if (g && g.ItemType && isPart(g.ItemType) && !product.has(g.ItemType)) product.set(g.ItemType, r.resultType);
    }
    const byId = new Map(), names = new Map(), byName = new Map();
    for (const row of catalogue || []) {
      if (!row || !row.id || !/^\/Lotus\//.test(row.id) || /^\/Lotus\/StoreItems\//.test(row.id)) continue;
      if (!byId.has(row.id)) byId.set(row.id, row);
      const name = String(row.name || '').replace(/<[^>]+>\s*/g, '').trim();
      if (!name) continue;
      if (!names.has(name)) names.set(name, []);
      if (names.get(name).indexOf(row.id) < 0) names.get(name).push(row.id);
      const k = nameKey(name);
      if (k && (!byName.has(k) || (/\/MiscItems\//.test(row.id) && !/\/MiscItems\//.test(byName.get(k))))) byName.set(k, row.id);
    }
    // Look-alikes: a name 2 or 3 items share ("Grimoire" is two entries). A name shared more widely is a generic word.
    const sameName = id => {
      const row = byId.get(id), name = row ? String(row.name || '').replace(/<[^>]+>\s*/g, '').trim() : '';
      const ids = name ? names.get(name) : null;
      return ids && ids.length <= 3 ? [id].concat(ids.filter(x => x !== id)) : [id];
    };
    // (Index plan, the one mastery rule) A row's rule from PantheonProgress (top rank from the game data's maxLevelCap,
    // K-Drive decks and the Plexus); the old table when progress.js is not loaded or does not count the row.
    const mastery = id => {
      const row = byId.get(id), P = global.PantheonProgress;
      let rule = null;
      try { rule = row && P && P.masteryRule ? P.masteryRule(row) : null; } catch (e) { rule = null; }
      if (rule) return { max: rule.top, per: rule.per };
      if (!row || !PER_RANK[row.category]) return null;
      const max = row.category === 'Necramech' || /^(Kuva|Tenet|Coda) /.test(row.name || '') || row.name === 'Paracesis' ? 40 : 30;
      return { max, per: PER_RANK[row.category] };
    };
    const nameOf = id => { const row = byId.get(plain(id)); return row ? String(row.name || '').replace(/<[^>]+>\s*/g, '').trim() : null; };
    return { product, reusable, byName, sameName, mastery, nameOf, has: id => byId.has(id) };
  }

  // Mastery of an item for an account: { max, rank, mastered, started }, the best of its look-alikes; null when the
  // thing gives no mastery.
  function masteryInfo(owned, tr, id) {
    if (!id || !tr) return null;
    let best = null;
    for (const cand of tr.sameName(id)) {
      const m = tr.mastery(cand);
      if (!m) continue;
      const started = owned.xp.has(cand), xp = owned.xp.get(cand) || 0;
      const P = global.PantheonProgress, rank = P && P.rankOf ? P.rankOf(xp, m.per, m.max) : Math.min(m.max, Math.floor(Math.sqrt(xp / m.per)));
      const info = { max: m.max, rank, mastered: P && P.isMastered ? P.isMastered(xp, { per: m.per, top: m.max }) : xp >= m.per * m.max * m.max, started };
      if (!best || (info.mastered && !best.mastered) || (info.mastered === best.mastered && info.rank > best.rank)) best = info;
    }
    return best;
  }

  const api = { STACK_LISTS, NOT_HELD_COUNT, plain, nameKey, pattern, index, isPart, traits, masteryInfo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonOwned = api;
})(typeof window !== 'undefined' ? window : globalThis);
