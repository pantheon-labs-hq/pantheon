// Pantheon engine: Seshat, the ledger (pure functions, no page and no helper).
// Three records over what the other engines already work out:
//   costs:    what each goal costs to build, side by side, with totals (from PantheonGoals.plan).
//   earmarks: what the goals hold in reserve of each thing the account owns, and what is left free. The goals are
//             served in order from one stock (PantheonGoals.plan), so nothing is reserved twice.
//   flows:    income and spending, from the account's history (one record per inventory snapshot that changed
//             something: { at, sourceTime, first, changes: { key: [before, after] } }, keys as the helper writes
//             them: cur:RegularCredits, cur:FusionPoints, cur:PremiumCredits, cur:PremiumCreditsFree,
//             MiscItems|id, Recipes|id, RawUpgrades|id, Consumables|id, standing|tag, xp|id, count:mastered).
// Not here: selling for platinum (Pantheon has no trade prices), time to gather, declutter.
'use strict';

(function (global) {
  const DAY = 86400000;
  const plainId = id => PantheonCodex.idOf(id);   // (index plan step 4b: the one plain id)

  // ---------- Costs ----------
  // planResult: PantheonGoals.plan's result. Returns { rows: [per goal that is not finished], totals }.
  //   row: { goal, state ('have' | 'coming' | 'ready' | 'short'), credits, creditsShort, crafts, seconds, rushPlat
  //          (platinum to rush every build), missingKinds, missingUnits, masteryShort }
  //   totals: { credits, creditsHeld, creditsShort, crafts, seconds (the longest goal: goals build side by side),
  //             rushPlat, missingKinds (different things across all goals), missingUnits }
  function costs(planResult) {
    const rows = [];
    for (const g of (planResult && planResult.goals) || []) {
      if (!g || !g.tree) continue;
      let rush = 0;
      const walk = n => { if (n.recipe) rush += Number(n.recipe.rushPlat) || 0; for (const c of n.children || []) walk(c); };
      walk(g.tree);
      rows.push({ goal: g.goal, state: g.done ? 'have' : g.coming ? 'coming' : g.ready ? 'ready' : 'short', credits: g.credits, creditsShort: g.creditsShort, crafts: g.crafts,
        seconds: g.seconds, rushPlat: rush, missingKinds: g.missing.length, missingUnits: g.missing.reduce((s, m) => s + m.count, 0), masteryShort: !!(g.mastery && g.mastery.short) });
    }
    const sum = f => rows.reduce((s, r) => s + f(r), 0);
    const missing = (planResult && planResult.missing) || [];
    const credits = (planResult && planResult.credits) || { needed: 0, held: 0, short: 0 };
    return { rows, totals: { credits: credits.needed, creditsHeld: credits.held, creditsShort: credits.short, crafts: sum(r => r.crafts), seconds: Math.max(0, ...rows.map(r => r.seconds)),
      rushPlat: sum(r => r.rushPlat), missingKinds: missing.length, missingUnits: missing.reduce((s, m) => s + m.count, 0) } };
  }

  // ---------- Earmarks ----------
  // planResult: PantheonGoals.plan's result; held: Map(item id -> count held before any goal took its share), from
  // PantheonGoals.stockOf(account, index).counts (read before plan runs: plan works on its own copy).
  // Returns { rows: [{ id, held, reserved, free, by: [{ goal, count }] }] most reserved share first,
  //           credits: { held, reserved, free, short, by: [{ goal, count }] } }.
  // A thing a goal takes is what its tree found in hand (node.have), at any depth; the goal's own item counts too
  // (a goal for a second copy holds the first).
  function earmarks(planResult, held) {
    const byId = new Map();
    const creditsBy = [];
    for (const g of (planResult && planResult.goals) || []) {
      if (!g || !g.tree) continue;
      const mine = new Map();
      const walk = n => { if (n.have > 0) mine.set(n.id, (mine.get(n.id) || 0) + n.have); for (const c of n.children || []) walk(c); };
      walk(g.tree);
      for (const [id, count] of mine) {
        if (!byId.has(id)) byId.set(id, { id, held: Number(held && held.get(id)) || 0, reserved: 0, free: 0, by: [] });
        const row = byId.get(id);
        row.reserved += count;
        row.by.push({ goal: g.goal, count });
      }
      if (g.credits > 0) creditsBy.push({ goal: g.goal, count: g.credits });
    }
    const rows = [...byId.values()];
    for (const r of rows) { if (r.held < r.reserved) r.held = r.reserved; r.free = r.held - r.reserved; }
    rows.sort((a, b) => (b.reserved / (b.held || 1)) - (a.reserved / (a.held || 1)) || b.reserved - a.reserved || String(a.id).localeCompare(String(b.id)));
    const c = (planResult && planResult.credits) || { needed: 0, held: 0, short: 0 };
    return { rows, credits: { held: c.held, reserved: Math.min(c.needed, c.held), free: Math.max(0, c.held - c.needed), short: c.short, by: creditsBy } };
  }

  // ---------- Income and spending ----------
  const CURRENCIES = [
    { id: 'credits', name: 'Credits', keys: ['cur:RegularCredits'] },
    { id: 'endo', name: 'Endo', keys: ['cur:FusionPoints'] },
    { id: 'platinum', name: 'Platinum', keys: ['cur:PremiumCredits', 'cur:PremiumCreditsFree'] }
  ];
  const when = r => Number(r && (r.sourceTime || r.at)) || 0;
  // The records that count: not the first import (it has nothing to compare with), oldest first.
  function usable(history) {
    return (history || []).filter(r => r && r.changes && !r.first && when(r) > 0).sort((a, b) => when(a) - when(b));
  }
  const delta = pair => (Array.isArray(pair) ? (Number(pair[1]) || 0) - (pair[0] == null ? 0 : Number(pair[0]) || 0) : 0);

  // history: the helper's records, any order. spans: [{ id, name, ms }] (ms: 0 or missing = everything recorded).
  // Returns { since (the oldest snapshot there is anything to compare with, or 0), records, spans: [{ id, name,
  //   days (how much of the span the records cover), records, lines: [{ id, name, gained, spent, net, perDay }] }] }.
  //   gained and spent are summed snapshot by snapshot, so earning 5,000 and spending 3,000 between two snapshots
  //   shows as 2,000 gained: the game does not tell Pantheon more than the snapshots do.
  //   knownFrom: when the history starts (the first import's time), so a span is not credited with days before it.
  function flows(history, now, spans) {
    const all = usable(history);
    const firstEver = (history || []).reduce((m, r) => { const t = when(r); return t > 0 && (m === 0 || t < m) ? t : m; }, 0);
    const out = [];
    for (const span of spans || []) {
      const from = span.ms > 0 ? now - span.ms : 0;
      const records = all.filter(r => when(r) > from && when(r) <= now);
      const start = Math.max(from, firstEver);
      const days = firstEver > 0 && now > start ? (now - start) / DAY : 0;
      const lines = CURRENCIES.map(c => {
        let gained = 0, spent = 0;
        for (const r of records) {
          let d = 0;
          for (const k of c.keys) d += delta(r.changes[k]);
          if (d > 0) gained += d; else spent -= d;
        }
        const net = gained - spent;
        return { id: c.id, name: c.name, gained, spent, net, perDay: days >= 0.5 ? net / days : null };
      });
      out.push({ id: span.id, name: span.name, days, records: records.length, lines });
    }
    return { since: firstEver, records: all.length, spans: out };
  }

  // What moved most in a span: things gained and things used up, by history key (the page names them).
  // kinds: which key kinds to count (default: resources, blueprints, unranked mods, gear items).
  // Returns { gained: [{ key, kind, id, amount }], spent: [...] }, largest first, at most `limit` each.
  function movers(history, now, spanMs, limit, kinds) {
    const want = new Set(kinds || ['MiscItems', 'Recipes', 'RawUpgrades', 'Consumables']);
    const from = spanMs > 0 ? now - spanMs : 0;
    const up = new Map(), down = new Map();
    for (const r of usable(history)) {
      if (!(when(r) > from && when(r) <= now)) continue;
      for (const [key, pair] of Object.entries(r.changes)) {
        const cut = key.indexOf('|');
        if (cut < 0 || !want.has(key.slice(0, cut))) continue;
        const d = delta(pair);
        if (d > 0) up.set(key, (up.get(key) || 0) + d); else if (d < 0) down.set(key, (down.get(key) || 0) - d);
      }
    }
    const list = m => [...m].map(([key, amount]) => ({ key, kind: key.slice(0, key.indexOf('|')), id: key.slice(key.indexOf('|') + 1), amount }))
      .sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key)).slice(0, limit > 0 ? limit : undefined);
    return { gained: list(up), spent: list(down) };
  }

  // How long until an amount is covered at a measured pace. Returns days (a number, rounded up to tenths), or null
  // when there is nothing short, no pace measured, or the pace is not positive.
  function daysToCover(short, perDay) {
    if (!(short > 0) || perDay == null || !(perDay > 0)) return null;
    return Math.ceil((short / perDay) * 10) / 10;
  }

  // What the account could sell to other players (s52): its Prime parts and Prime blueprints that no goal has
  // claimed and no keep-rule names. A keep-rule names the part itself or the thing it belongs to ("Rhino Prime"
  // keeps "Rhino Prime Neuroptics Blueprint").
  //   account: { resources: [{ type, count }], blueprints: [{ type, count }] }; nameOf(id) -> the game's name;
  //   reserved: Map id -> count set aside for goals; keep: the player's keep list.
  // Returns [{ id, name (the name traders use), count, free }] sorted by name; kept rows are left out.
  function tradeParts(account, nameOf, reserved, keep) {
    const rows = new Map();
    const kept = name => { const n = name.toLowerCase(); return (Array.isArray(keep) ? keep : []).some(k => { const w = String(k || '').trim().toLowerCase(); return !!w && (n === w || n.startsWith(w + ' ')); }); };
    const add = (id, count, blueprint) => {
      const key = plainId(id), n = Math.floor(Number(count) || 0);
      let name = String((nameOf && nameOf(key)) || '').trim();
      if (!key || n <= 0 || !/\bPrime\b/.test(name) || /^\//.test(name)) return;
      if (blueprint && !/ Blueprint$/i.test(name)) name += ' Blueprint';
      const row = rows.get(name) || { id: key, name, count: 0, free: 0 };
      row.count += n; rows.set(name, row);
    };
    for (const r of (account && account.resources) || []) add(r && r.type, r && r.count, false);
    for (const b of (account && account.blueprints) || []) add(b && b.type, b && b.count, true);
    const out = [];
    for (const row of rows.values()) {
      row.free = Math.max(0, row.count - (Number(reserved && reserved.get(row.id)) || 0));
      if (row.free > 0 && !kept(row.name)) out.push(row);
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  // The rows priced: prices is { <name>: { median } or null (asked, nobody trades it) }; a name not in it was not asked.
  // Returns { rows: [{ ...row, each (or null), worth }] dearest first, total, priced, unasked }.
  function tradeWorth(rows, prices) {
    let total = 0, priced = 0, unasked = 0;
    const out = (rows || []).map(r => {
      const has = !!prices && Object.prototype.hasOwnProperty.call(prices, r.name), p = has ? prices[r.name] : null;
      const each = p && Number(p.median) > 0 ? Number(p.median) : null;
      if (!has) unasked++;
      if (each != null) { priced++; total += each * r.free; }
      return Object.assign({}, r, { each, asked: has, worth: each != null ? Math.round(each * r.free) : 0 });
    });
    out.sort((a, b) => b.worth - a.worth || a.name.localeCompare(b.name));
    return { rows: out, total: Math.round(total), priced, unasked };
  }

  // ---- Endo from Ayatan treasures (s57, plan 27 item 6: an income engine with no prices) ----
  // WARFRAME Wiki, Ayatan Treasures (read 2026-12-04): a sculpture sells to Maroo for
  //   Endo = (B + 50C + 100A) x (1 + M x (C + A) / S)
  // B its base, C and A the Cyan and Amber Stars in it, S its sockets, M 0.5 for Anasa, 3 for Chattraka, Hemakara,
  // Kitha and Zambuka, 2 for the rest. A loose Cyan Star sells for 50, an Amber Star for 100.
  const AYATAN = {
    Anasa: { base: 2000, amber: 2, cyan: 2, m: 0.5 }, Kitha: { base: 450, amber: 1, cyan: 4, m: 3 }, Hemakara: { base: 450, amber: 1, cyan: 2, m: 3 },
    Zambuka: { base: 450, amber: 1, cyan: 2, m: 3 }, Chattraka: { base: 450, amber: 1, cyan: 2, m: 3 }, Orta: { base: 650, amber: 1, cyan: 3, m: 2 },
    Vaya: { base: 400, amber: 1, cyan: 2, m: 2 }, Piv: { base: 375, amber: 1, cyan: 2, m: 2 }, Valana: { base: 325, amber: 1, cyan: 2, m: 2 },
    Sah: { base: 300, amber: 1, cyan: 2, m: 2 }, Ayr: { base: 325, amber: 0, cyan: 3, m: 2 }
  };
  const STAR_ENDO = { cyan: 50, amber: 100 };
  function ayatanKind(name) { const k = Object.keys(AYATAN).find(n => new RegExp('\\b' + n + '\\b', 'i').test(String(name || ''))); return k || null; }
  function ayatanEndo(kind, cyan, amber) {
    const s = AYATAN[kind];
    if (!s) return null;
    const C = Math.max(0, Math.min(s.cyan, Number(cyan) || 0)), A = Math.max(0, Math.min(s.amber, Number(amber) || 0)), S = s.amber + s.cyan;
    return Math.round((s.base + 50 * C + 100 * A) * (1 + s.m * (C + A) / S));
  }
  // What a list of Ayatan treasures sells for. list: [{ name, count, filled }] (filled: sockets with a star; which
  // colour is not known, so a partly filled sculpture is given as the range from the fewest Amber Stars to the most).
  // Returns { rows: [{ name, kind ('sculpture' | 'star'), count, filled, sockets, low, high }], low, high, unknown: [names] }.
  function ayatanWorth(list) {
    const rows = [], unknown = [];
    let low = 0, high = 0;
    for (const it of list || []) {
      const count = Math.max(0, Number(it && it.count) || 0);
      if (!it || !count) continue;
      const star = /amber star/i.test(it.name) ? 'amber' : /cyan star/i.test(it.name) ? 'cyan' : '';
      if (star) { const v = STAR_ENDO[star] * count; rows.push({ name: it.name, kind: 'star', count, filled: 0, sockets: 0, low: v, high: v }); low += v; high += v; continue; }
      const kind = ayatanKind(it.name);
      if (!kind) { unknown.push(it.name); continue; }
      const s = AYATAN[kind], S = s.amber + s.cyan, f = Math.max(0, Math.min(S, Number(it.filled) || 0));
      const fewA = Math.max(0, f - s.cyan), manyA = Math.min(s.amber, f);
      const a = ayatanEndo(kind, f - fewA, fewA) * count, b = ayatanEndo(kind, f - manyA, manyA) * count;
      rows.push({ name: it.name, kind: 'sculpture', count, filled: f, sockets: S, low: Math.min(a, b), high: Math.max(a, b) });
      low += Math.min(a, b); high += Math.max(a, b);
    }
    rows.sort((x, y) => y.high - x.high || x.name.localeCompare(y.name));
    return { rows, low, high, unknown };
  }

  // ---- (wave F [28]) Seshat's other income ways: Ducats, Endo and credits from spare mods, arcanes, syndicate wares ----
  // Ducats: a Prime part's primeSellingPrice in DE's own export is what Baro's Void Trader kiosks give for it.
  // rows: tradeParts' rows; ducatOf(id) -> Ducats for one (0 or null = none). Returns { rows (with ducats, ducatsAll), total }.
  function withDucats(rows, ducatOf) {
    let total = 0;
    const out = (rows || []).map(r => {
      const d = Math.max(0, Math.floor(Number(ducatOf && ducatOf(r.id)) || 0));
      total += d * (Number(r.free) || 0);
      return Object.assign({}, r, { ducats: d || null, ducatsAll: d ? d * (Number(r.free) || 0) : 0 });
    });
    return { rows: out, total };
  }
  // WARFRAME Wiki, Mod (Dissolution and Selling tables, wiki.warframe.com/w/Mod, read 2026-12-18) [V]: dissolving a mod
  // gives 75% of the Endo put into it, selling it 75% of the credits; index = the mod's rank (0 to 10).
  const DISSOLVE_ENDO = {
    COMMON: [5, 13, 28, 58, 118, 238, 478, 958, 1918, 3838, 7678],
    UNCOMMON: [10, 25, 55, 115, 235, 475, 955, 1915, 3835, 7675, 15355],
    RARE: [15, 38, 83, 173, 353, 713, 1433, 2873, 5753, 11513, 23033],
    LEGENDARY: [20, 50, 110, 230, 470, 950, 1910, 3830, 7670, 15350, 30710]
  };
  const SELL_CREDITS = {
    COMMON: [200, 562, 1287, 2736, 5634, 11430, 23022, 46206, 92574, 185310, 370782],
    UNCOMMON: [500, 1225, 2674, 5572, 11368, 22960, 46144, 92512, 185248, 370720, 741664],
    RARE: [1000, 2087, 4260, 8607, 17301, 34689, 69465, 139017, 278121, 556329, 1112745],
    LEGENDARY: [3000, 4449, 7347, 13143, 24735, 47919, 94287, 187023, 372495, 743439, 1485327]
  };
  const RARITY_KEY = r => { const k = String(r || '').toUpperCase(); return k === 'PECULIAR' ? 'UNCOMMON' : k === 'AMALGAM' ? 'RARE' : k; };
  function modEndo(rarity, rank) { const t = DISSOLVE_ENDO[RARITY_KEY(rarity)]; const k = Math.max(0, Math.floor(Number(rank) || 0)); return t ? (t[Math.min(k, t.length - 1)] || null) : null; }
  function modCredits(rarity, rank) { const t = SELL_CREDITS[RARITY_KEY(rarity)]; const k = Math.max(0, Math.floor(Number(rank) || 0)); return t ? (t[Math.min(k, t.length - 1)] || null) : null; }
  // The copies of a mod that no build uses and that are not the one copy kept (the best rank is kept, unless a fitted
  // copy already stands for the mod). mods: account.mods ({ type, name, kind, groups: [{ rank, count, installed }] });
  // rarityOf(type) -> 'COMMON' | ...; keep: the keep list (a name or its start). Rivens and arcanes are left out (a
  // Riven's Endo needs its rerolls and mastery, which the wiki's own formula takes; arcanes are priced in platinum).
  // Returns { rows: [{ type, name, rarity, spare, ranks: { rank: count }, endo, credits }] most Endo first, endo, credits, unknown: [names] }.
  function spareMods(mods, rarityOf, keep) {
    const kept = name => { const n = String(name || '').toLowerCase(); return (Array.isArray(keep) ? keep : []).some(k => { const w = String(k || '').trim().toLowerCase(); return !!w && (n === w || n.startsWith(w + ' ')); }); };
    const rows = [], unknown = [];
    let endo = 0, credits = 0;
    for (const m of mods || []) {
      if (!m || m.kind !== 'Mod' || kept(m.name) || /\/Randomized\//.test(m.type || '')) continue;
      const groups = (m.groups || []).filter(g => g && !g.installed && Number(g.count) > 0).map(g => ({ rank: Number(g.rank) || 0, count: Number(g.count) || 0 })).sort((a, b) => b.rank - a.rank);
      if (!groups.length) continue;
      if (!(m.groups || []).some(g => g && g.installed)) groups[0].count -= 1;
      const ranks = {};
      let spare = 0;
      for (const g of groups) if (g.count > 0) { ranks[g.rank] = (ranks[g.rank] || 0) + g.count; spare += g.count; }
      if (!spare) continue;
      const rarity = rarityOf ? rarityOf(m.type) : null;
      if (!DISSOLVE_ENDO[RARITY_KEY(rarity)]) { unknown.push(m.name); continue; }
      let e = 0, c = 0;
      for (const [rk, n] of Object.entries(ranks)) { e += modEndo(rarity, rk) * n; c += modCredits(rarity, rk) * n; }
      rows.push({ type: m.type, name: m.name, rarity: RARITY_KEY(rarity), spare, ranks, endo: e, credits: c });
      endo += e; credits += c;
    }
    rows.sort((a, b) => b.endo - a.endo || a.name.localeCompare(b.name));
    return { rows, endo, credits, unknown };
  }
  // Arcanes no build uses, to sell to other players. Ranked copies are counted one each and priced as rank 0 (the
  // trading site's statistics used here are for the unranked arcane). Returns [{ type, name, count, ranked }] A to Z.
  function spareArcanes(mods, keep) {
    const kept = name => { const n = String(name || '').toLowerCase(); return (Array.isArray(keep) ? keep : []).some(k => { const w = String(k || '').trim().toLowerCase(); return !!w && (n === w || n.startsWith(w + ' ')); }); };
    const out = [];
    for (const m of mods || []) {
      if (!m || m.kind !== 'Arcane' || kept(m.name) || /^\//.test(String(m.name || ''))) continue;
      let count = 0, ranked = 0;
      for (const g of m.groups || []) if (g && !g.installed && Number(g.count) > 0) { count += Number(g.count); if (Number(g.rank) > 0) ranked += Number(g.count); }
      if (count > 0) out.push({ type: m.type, id: m.type, name: m.name, count, free: count, ranked });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  // The name a trader lists a syndicate ware under: the ware's name without the shop's "(Weapon)" note.
  function marketName(name) { return String(name || '').replace(/\s*\([^)]*\)\s*$/, '').trim(); }
  // A syndicate's wares that cost standing and can be traded (shops.json, the wiki's shop table): [{ name, ware, cost, rank }].
  function standingWares(shop) {
    const out = [], seen = new Set();
    for (const w of (shop && shop.wares) || []) {
      if (!w || !w.trade || w.currency !== 'standing' || !(Number(w.cost) > 0)) continue;
      const name = marketName(w.name);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      out.push({ name, ware: w.name, cost: Number(w.cost), rank: w.rank != null ? Number(w.rank) : null, id: (w.types && w.types[0]) || null });
    }
    return out;
  }
  // The wares priced (prices as in tradeWorth): platinum for each 1,000 standing spent. Returns rows best first, then
  // the unpriced A to Z: [{ ...row, each, asked, perThousand }].
  function standingWorth(rows, prices) {
    const out = (rows || []).map(r => {
      const has = !!prices && Object.prototype.hasOwnProperty.call(prices, r.name), p = has ? prices[r.name] : null;
      const each = p && Number(p.median) > 0 ? Number(p.median) : null;
      return Object.assign({}, r, { each, asked: has, perThousand: each != null ? Math.round(each / r.cost * 1000 * 100) / 100 : null });
    });
    return out.sort((a, b) => (b.perThousand == null ? -1 : b.perThousand) - (a.perThousand == null ? -1 : a.perThousand) || a.name.localeCompare(b.name));
  }

  const api = { costs, earmarks, flows, movers, daysToCover, tradeParts, tradeWorth, plainId, CURRENCIES, AYATAN, STAR_ENDO, ayatanKind, ayatanEndo, ayatanWorth,
    withDucats, DISSOLVE_ENDO, SELL_CREDITS, modEndo, modCredits, spareMods, spareArcanes, marketName, standingWares, standingWorth };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonSeshat = api;
})(typeof window !== 'undefined' ? window : globalThis);
