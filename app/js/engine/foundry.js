// Pantheon engine: the game's Foundry screen, worked out from the account and the game's recipes (PantheonFoundry,
// s57; Plan 36, seen in the running game on 2026-12-05: pantheon-notes/design/foundry-in-game.md). Pure: no page.
//
// The game's Foundry lists every blueprint the player owns as a card: the item's picture with "N OWNED" and
// "MASTERED" marks, its name ("20 X ADRAMAL ALLOY" when a build makes more than one), the four (or fewer) things it
// takes with "have/need" and a tick when there are enough, and a bar with the credits, the build time, how many
// blueprints are left (or "REUSABLE BLUEPRINT") and BUILD (or "NOT ENOUGH COMPONENTS"). Tabs filter by kind (ALL, READY
// TO BUILD, WARFRAME, PRIMARY, ...), a search filters by name, and it sorts by NAME, STATE, TYPE or UNOWNED.
'use strict';

(function (global) {
  // The game's category tabs in its order (after ALL), as their tooltips name them.
  const TABS = ['Ready to Build', 'Warframe', 'Primary', 'Secondary', 'Melee', 'Archwing', 'Companion', 'Landing Craft',
    'Appearance', 'Gear', 'Keys', 'Modular', 'Fishing', 'Mining', 'Miscellaneous'];
  const BY_CATEGORY = { Warframe: 'Warframe', Necramech: 'Warframe', Primary: 'Primary', Secondary: 'Secondary', Melee: 'Melee',
    Archwing: 'Archwing', 'Arch-gun': 'Archwing', 'Arch-melee': 'Archwing', Companion: 'Companion', 'Companion weapon': 'Companion',
    Gear: 'Gear', 'Quest or key': 'Keys', Amp: 'Modular' };

  // The tab an item falls under: its game path first for the kinds the catalogue does not tell apart, then its
  // catalogue category. A Warframe's component goes under WARFRAME with it (Ash Chassis); every other component (a
  // weapon's barrel, receiver, handle) under MISCELLANEOUS, as the game's tabs list them (checked tab by tab in the
  // game, s57 2026-12-06: PRIMARY lists Aeolak, MISCELLANEOUS Aeolak Barrel and Aeolak Receiver).
  function tabOf(id, category, parentTab) {
    const p = String(id || '');
    // (the game's FISHING tab holds the baits and Luminous Dye, which the catalogue calls gear)
    if (/\/Fish(ing)?\/|\/FishBait\/|\/FishingBoosts\//i.test(p)) return 'Fishing';
    // (its MODULAR tab the Infested companions' Mutagens and Antigens; its KEYS tab the Dragon Keys)
    if (/\/CreaturePetParts\//i.test(p)) return 'Modular';
    if (/\/Restoratives\/Upgraded\/\w*Key$/i.test(p)) return 'Keys';
    if (/\/(Gems|Mining)\//i.test(p)) return 'Mining';
    if (/Modular|\/SolarisUnited\/|\/Hoverboard|\/OperatorAmplifiers?\/|\/MoaPets?\/|ZanukaPet|\/Kitgun/i.test(p)) return 'Modular';
    if (/\/Ships\/|LandingCraft/i.test(p)) return 'Landing Craft';
    if (/\/(ShipDecos|Skins|Sigils|Glyphs|Emotes|Scarves|Armor)\//i.test(p)) return 'Appearance';
    if (category === 'Component' && parentTab) return parentTab === 'Warframe' ? 'Warframe' : 'Miscellaneous';
    return BY_CATEGORY[category] || 'Miscellaneous';
  }

  // The game's build time: "1 MINUTE", "12 HOURS", "3 DAYS" (the largest whole unit).
  function timeText(seconds) {
    const s = Math.max(0, Number(seconds) || 0);
    const [n, unit] = s >= 86400 && s % 86400 === 0 ? [s / 86400, 'DAY'] : s >= 3600 ? [Math.round(s / 3600), 'HOUR'] : s >= 60 ? [Math.round(s / 60), 'MINUTE'] : [s, 'SECOND'];
    return n + ' ' + unit + PantheonFormat.word(n, '', 'S');
  }

  // cards(recipes, account, opts) -> the Foundry's cards, one per blueprint owned or being built.
  //   recipes: ExportRecipes' list ({ uniqueName, resultType, buildPrice, buildTime, num, consumeOnUse (false: reusable),
  //            ingredients: [{ ItemType, ItemCount }] }).
  //   account: PantheonAccount.buildAccount (blueprints, resources, arsenal, summary.credits, progress.building).
  //   opts: { row(id) -> catalogue row ({ name, category, entry }) or null, now (unix ms) }.
  function cards(recipes, account, opts) {
    const o = opts || {}, row = o.row || (() => null), now = Number(o.now) || 0;
    if (!account) return [];
    const byBlueprint = new Map((recipes || []).filter(r => r && r.uniqueName && r.resultType).map(r => [r.uniqueName, r]));
    const have = new Map();
    const add = (id, n) => { if (id) have.set(id, (have.get(id) || 0) + (Number(n) || 0)); };
    for (const r of account.resources || []) add(r.type, r.count);
    for (const b of account.blueprints || []) add(b.type, b.count);
    for (const c of account.consumables || []) add(c.type, c.count);   // (s57) Ciphers and other gear: the game's OWNED count
    const arsenalOf = new Map();
    for (const a of account.arsenal || []) {
      const e = arsenalOf.get(a.type) || { count: 0, mastered: false };
      e.count += 1; e.mastered = e.mastered || !!a.mastered; arsenalOf.set(a.type, e);
    }
    // Where each component goes: the tab of the item that takes it (its first recipe that does).
    const parentOf = new Map();
    for (const r of byBlueprint.values()) {
      for (const i of r.ingredients || []) if (i && i.ItemType && !parentOf.has(i.ItemType)) parentOf.set(i.ItemType, r.resultType);
    }
    const credits = Number(account.summary && account.summary.credits) || 0;
    const building = new Map(((account.progress && account.progress.building) || []).map(b => [b.type, b]));
    // (s57, seen in the game) a blueprint being built stays in the account until its item is claimed; the game counts
    // it as used: a Forma with 3 blueprints in the file and one building reads "2 BLUEPRINTS LEFT"
    const buildingCount = new Map();
    for (const b of (account.progress && account.progress.building) || []) if (b && b.type) buildingCount.set(b.type, (buildingCount.get(b.type) || 0) + 1);
    const owned = new Set((account.blueprints || []).filter(b => b.count > 0).map(b => b.type));
    for (const t of building.keys()) owned.add(t);
    const out = [];
    for (const id of owned) {
      const r = byBlueprint.get(id);
      if (!r) continue;
      const result = r.resultType, rr = row(result) || {}, makes = Math.max(1, Number(r.num) || 1);
      const parent = parentOf.get(result), parentRow = parent ? row(parent) : null;
      const tab = tabOf(result, rr.category, parentRow ? tabOf(parent, parentRow.category) : null);
      const needs = (r.ingredients || []).filter(i => i && i.ItemType).map(i => {
        const need = Number(i.ItemCount) || 0, got = have.get(i.ItemType) || 0, ir = row(i.ItemType) || {};
        return { id: i.ItemType, name: ir.name || i.ItemType.split('/').pop(), have: got, need, ok: got >= need };
      });
      const price = Number(r.buildPrice) || 0;
      const b = building.get(id);
      const ready = needs.every(n => n.ok) && credits >= price;
      // (Index plan, the one rule) OWNED and MASTERED by PantheonProgress.copyOf: copies, resources, blueprints and gear
      // by the one id rule; mastered by its mastery XP even when sold. The arsenal's own count when progress.js is not loaded.
      const P = global.PantheonProgress, copy = P && P.copyOf ? P.copyOf(account, result, rr.id ? rr : null) : null;
      const arsenal = arsenalOf.get(result);
      const ownedCount = copy ? copy.count : arsenal ? arsenal.count : have.get(result) || 0;
      // (seen in the game, s57) A key or quest you already have reads ITEM ALREADY OWNED whatever it lacks.
      const state = b ? (b.doneAt && b.doneAt <= now ? 'claim' : 'building') : tab === 'Keys' && ownedCount > 0 ? 'owned' : ready ? 'ready' : 'short';
      const name = String(rr.name || result.split('/').pop());
      out.push({
        id, result, name: (makes > 1 ? makes + ' X ' : '') + name, plainName: name, tab, category: rr.category || '',
        description: rr.entry && typeof rr.entry.description === 'string' ? rr.entry.description.replace(/<[^>]*>/g, '').trim() : '',
        credits: price, seconds: Number(r.buildTime) || 0, time: timeText(r.buildTime), rushPlat: Number(r.skipBuildTimePrice) || 0,
        blueprints: Math.max(0, (account.blueprints || []).filter(x => x.type === id).reduce((s, x) => s + x.count, 0) - (r.consumeOnUse === false || r.consumeOnBuild === false ? 0 : buildingCount.get(id) || 0)),
        // (s57) the game data's field is consumeOnUse (false: the blueprint stays after building); consumeOnBuild was
        // read before by mistake, so no card ever showed REUSABLE BLUEPRINT
        reusable: r.consumeOnUse === false || r.consumeOnBuild === false,
        owned: ownedCount, mastered: copy ? copy.mastered : !!(arsenal && arsenal.mastered),
        needs, state, doneAt: b ? b.doneAt || 0 : 0
      });
    }
    return out;
  }

  // How far a build has come (0..1) at `now`: the game's bar under the seconds left and the percent.
  function progress(card, now) {
    if (!card || !card.doneAt) return 0;
    const total = Math.max(1, (Number(card.seconds) || 0) * 1000), left = card.doneAt - (Number(now) || 0);
    return Math.max(0, Math.min(1, 1 - left / total));
  }

  const STATE_ORDER = { claim: 0, building: 1, ready: 2, short: 3, owned: 4 };
  // The cards a tab, a search and a sort show. view: { tab: 'All' | 'Building' | one of TABS, words, sort: 'name' |
  // 'state' | 'type' | 'unowned' }. ('Building' is the extra tab the game puts first while something is being built.)
  function view(list, v) {
    const s = v || {}, words = String(s.words || '').toLowerCase().trim(), tab = s.tab || 'All';
    const shown = (list || []).filter(c => (tab === 'All' || (tab === 'Building' ? c.state === 'building' || c.state === 'claim'
      : tab === 'Ready to Build' ? c.state === 'ready' || c.state === 'claim' : c.tab === tab))
      && (!words || c.name.toLowerCase().includes(words)));
    const byName = (a, b) => a.plainName.localeCompare(b.plainName);
    const sort = s.sort || 'name';
    if (sort === 'state') shown.sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || byName(a, b));
    else if (sort === 'type') shown.sort((a, b) => TABS.indexOf(a.tab) - TABS.indexOf(b.tab) || byName(a, b));
    else if (sort === 'unowned') shown.sort((a, b) => (a.owned > 0) - (b.owned > 0) || byName(a, b));
    else shown.sort(byName);
    return shown;
  }

  // (s57, the owner: "Add it, with a red pip when there's a new item to claim from the foundry.") What the game's
  // notices list counts as "N Item(s) Ready To Claim": the builds whose finish time has passed (the account holds no
  // ready flag: a finished build stays in PendingRecipes until it is claimed; seen in the game, s57). building: the
  // account's progress.building ([{ type, doneAt }]); seen: the keys already shown to the player. Returns { ready
  // ([{ type, doneAt, key }], soonest first), fresh (those not yet seen), next (the next finish time still to come, or
  // 0) }. A key is the blueprint and its finish time, so building the same blueprint again counts as new.
  function readyToClaim(building, now, seen) {
    const t = Number(now) || 0, known = seen instanceof Set ? seen : new Set(seen || []);
    const list = (building || []).filter(b => b && b.type && Number(b.doneAt) > 0);
    const ready = list.filter(b => b.doneAt <= t).map(b => ({ type: b.type, doneAt: b.doneAt, key: b.type + '@' + b.doneAt })).sort((a, b) => a.doneAt - b.doneAt);
    const next = list.filter(b => b.doneAt > t).reduce((m, b) => (m && m < b.doneAt ? m : b.doneAt), 0);
    return { ready, fresh: ready.filter(r => !known.has(r.key)), next };
  }

  const api = { TABS, tabOf, timeText, cards, view, progress, readyToClaim };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonFoundry = api;
})(typeof window !== 'undefined' ? window : globalThis);
