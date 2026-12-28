// Pantheon engine: the player's own alerts (2026-12-25): the Arbitrations, Steel Path rotations and vendor items they
// picked, matched against what is on now and what comes in the next day or so. Pure functions, shared by the page (the
// choices on Kairos's Alerts tab) and the helper, which runs this file in Windows' own JavaScript engine
// (helper/Pantheon.Alerts.psm1): keep to the syntax that engine reads (no `??`, no `?.`, no `{ ...object }`).
// Nothing picked means nothing is ever told.
//
// The picks: { pc, phone, lead (minutes before an Arbitration), arb: { tiers: ['S'], missions: ['Defense'], nodes: [code] },
//   incursions: ['Survival'], circuit: ['Braton'], items: [{ name, ids: [game id], turns: [turn] }],
//   lines: ['topic:life-support-coming', 'who:Ordis'] (radio lines in a mission, 2026-12-28: told by helper/Pantheon.Radio.psm1
//   as they come, so nothing here works them out) }.
//   An Arbitration is told when its place is picked, or when its tier is picked and, with missions picked, its mission too.
//   An item is made ready by the page (itemPick), so that the helper needs neither the shop table nor the game data for
//   it: `ids` are what Baro, Varzia and Darvo list it by; a `turn` is a place in a shop's own loop:
//   { shop, kind: 'steelpath', index } | { shop, kind: 'weekloop', anchor, days, count, index } |
//   { shop, kind: 'acrithis' | 'event', match }.
'use strict';

(function (global) {
  const HOUR = 3600000, DAY = 86400000;
  const TIERS = ['S', 'A', 'B', 'C', 'D', 'F'];
  const LEADS = [0, 5, 10, 15, 30];
  const MAX = { missions: 40, nodes: 60, circuit: 60, items: 60, ids: 40, turns: 6, lines: 100 };
  const ID = /^\/Lotus\/[A-Za-z0-9_\/]{1,200}$/, NODE = /^[A-Za-z]{3,20}Node\d{1,4}$/, LINE = /^(topic|who):[A-Za-z0-9 '.-]{2,40}$/;

  const list = x => (Array.isArray(x) ? x : []);
  const text = (x, max) => (typeof x === 'string' ? x.replace(/[\x00-\x1f]/g, ' ').trim().slice(0, max) : '');
  function each(values, max, keep) {
    const out = [];
    for (const v of list(values)) { const k = keep(v); if (k && out.indexOf(k) < 0 && out.length < max) out.push(k); }
    return out;
  }
  // "Ceramic Dagger", "CeramicDagger"; "Ack & Brunt", "AckAndBrunt": one key.
  function squash(s) { return String(s == null ? '' : s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, ''); }

  function cleanTurn(t) {
    if (!t || typeof t !== 'object') return null;
    const shop = text(t.shop, 80), whole = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : -1);
    if (!shop) return null;
    if (t.kind === 'steelpath') { const i = whole(t.index, 7); return i < 0 ? null : { shop: shop, kind: 'steelpath', index: i }; }
    if (t.kind === 'weekloop') {
      const i = whole(t.index, 200), days = whole(t.days, 400), count = whole(t.count, 200);
      return i < 0 || days < 1 || count < 1 || !/^\d{4}-\d{2}-\d{2}$/.test(String(t.anchor)) ? null : { shop: shop, kind: 'weekloop', anchor: String(t.anchor), days: days, count: count, index: i };
    }
    if (t.kind === 'acrithis' || t.kind === 'event') { const m = text(t.match, 200); return m ? { shop: shop, kind: t.kind, match: m } : null; }
    return null;
  }
  // The picks with everything that is not one left out; {} and worse give the empty picks.
  function clean(picks) {
    const p = picks && typeof picks === 'object' ? picks : {}, a = p.arb && typeof p.arb === 'object' ? p.arb : {};
    const items = [], names = {};
    for (const i of list(p.items)) {
      const name = i && typeof i === 'object' ? text(i.name, 120) : '', key = squash(name);
      if (!key || names[key] || items.length >= MAX.items) continue;
      names[key] = true;
      items.push({ name: name, ids: each(i.ids, MAX.ids, v => (typeof v === 'string' && ID.test(v) ? v : '')), turns: list(i.turns).map(cleanTurn).filter(Boolean).slice(0, MAX.turns) });
    }
    return {
      pc: p.pc !== false, phone: p.phone === true, lead: LEADS.indexOf(p.lead) >= 0 ? p.lead : 10,
      arb: { tiers: TIERS.filter(t => list(a.tiers).indexOf(t) >= 0), missions: each(a.missions, MAX.missions, v => text(v, 40)), nodes: each(a.nodes, MAX.nodes, v => (typeof v === 'string' && NODE.test(v) ? v : '')) },
      incursions: each(p.incursions, MAX.missions, v => text(v, 40)), circuit: each(p.circuit, MAX.circuit, v => text(v, 60)), items: items,
      lines: each(p.lines, MAX.lines, v => (typeof v === 'string' && LINE.test(v) ? v : ''))
    };
  }
  // Which sources the picks need: { schedule, world, any }.
  function needs(picks) {
    const p = clean(picks), schedule = !!(p.arb.tiers.length || p.arb.nodes.length || p.incursions.length), world = !!(p.circuit.length || p.items.length);
    return { schedule: schedule, world: world, any: schedule || world };
  }

  function arbitrationWanted(p, code, tier, mission) {
    if (p.arb.nodes.indexOf(code) >= 0) return true;
    return p.arb.tiers.indexOf(tier) >= 0 && (!p.arb.missions.length || p.arb.missions.indexOf(mission) >= 0);
  }
  function words(names) { return names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]; }

  // Everything picked that is on now or begins within the horizon (default 26 hours, so the next reset is in it).
  // ctx: { now, horizon, schedule: { arbitrations: [{ from, to, node }], incursions: [{ from, to, nodes }] }, world (the
  //   helper's view), acrithis (the wiki's report), node(code) -> { name, mission } }.
  // Returns [{ key, kind, text, from, to, at }], by `at`: when to tell it (an Arbitration `lead` minutes early). `from`
  // is 0 for a thing that is on already and `to` is 0 where the end is not known. A key names the thing and its turn, so
  // each is told once.
  function upcoming(picks, ctx) {
    const p = clean(picks), c = ctx && typeof ctx === 'object' ? ctx : {}, now = Number(c.now) || 0, until = now + (Number(c.horizon) || 26 * HOUR);
    const out = [], seen = {}, S = global.PantheonShops, R = global.PantheonRotations, W = global.PantheonWorldTabs, T = global.PantheonTime;
    const put = (key, kind, said, from, to, lead) => {
      const k = key.replace(/[^A-Za-z0-9:_\/.-]/g, '_').slice(0, 280);
      if (seen[k] || (to > 0 && to <= now) || from > until) return;
      seen[k] = true;
      out.push({ key: k, kind: kind, text: said.slice(0, 200), from: from > now ? from : 0, to: to || 0, at: from > now ? from - (lead || 0) : now });
    };
    const node = code => { let n = null; try { n = c.node ? c.node(code) : null; } catch (e) { n = null; } return { name: (n && text(n.name, 80)) || String(code), mission: (n && text(n.mission, 40)) || '' }; };
    const sched = c.schedule && typeof c.schedule === 'object' ? c.schedule : {};

    for (const a of list(sched.arbitrations)) {
      if (!a || typeof a.node !== 'string' || !(Number(a.to) > 0)) continue;
      const n = node(a.node), tier = W ? W.arbitrationTier(a.node) : 'F';
      if (arbitrationWanted(p, a.node, tier, n.mission)) put('arb:' + a.from, 'arbitration', 'Arbitration: ' + (n.mission ? n.mission + ' at ' : '') + n.name + ', tier ' + tier, Number(a.from) || 0, Number(a.to), p.lead * 60000);
    }
    if (p.incursions.length) for (const d of list(sched.incursions)) {
      if (!d || !(Number(d.to) > 0)) continue;
      const hits = list(d.nodes).map(node).filter(n => p.incursions.indexOf(n.mission) >= 0).map(n => n.mission + ' at ' + n.name);
      if (hits.length) put('inc:' + d.from, 'incursions', 'Steel Path incursions: ' + words(hits), Number(d.from) || 0, Number(d.to), 0);
    }

    const world = c.world && typeof c.world === 'object' ? c.world : null;
    const circuit = world && world.circuit;
    if (circuit && p.circuit.length && Number(circuit.to) > now) {
      const hits = p.circuit.filter(n => list(circuit.hard).some(h => squash(h) === squash(n)));
      if (hits.length) put('circuit:' + circuit.from, 'circuit', 'Steel Path Circuit: ' + words(hits) + ' this week', Number(circuit.from) || 0, Number(circuit.to), 0);
    }
    if (p.items.length && S && T) {
      // What Baro, Varzia and Darvo sell now, by Kairos's own matching (its invasions and alerts are no vendors).
      const wanted = [], owner = {};
      for (const i of p.items) for (const id of i.ids) { wanted.push({ id: id, name: i.name }); }
      const from = { baro: world && world.trader, vault: world && world.vault, deal: world && world.deal };
      let found = [];
      try { found = world && wanted.length ? global.PantheonKairos.alerts({ trader: world.trader, vault: world.vault, deal: world.deal }, wanted, now, {}) : []; } catch (e) { found = []; }
      for (const f of found) {
        const item = wanted.find(w => w.id === f.id), k = f.kind + ':' + squash(item ? item.name : f.id);
        if (owner[k] || !from[f.kind]) continue;   // an item known by several ids is told once
        owner[k] = true;
        put('item:' + k + ':' + (f.to || 0), f.kind, f.text, 0, Number(f.to) || 0, 0);
      }
      const rot = R ? R.build({ world: world, news: [], acrithis: c.acrithis || null, now: now }) : null, week = T.weekStart(now), next = T.nextWeekStart(now);
      for (const i of p.items) for (const t of i.turns) {
        const key = 'item:' + squash(t.shop) + ':' + squash(i.name) + ':';
        if (t.kind === 'steelpath') {
          for (const at of [week, next]) if (S.steelIndex(at) === t.index) put(key + at, 'teshin', 'Teshin offers ' + i.name + ' for Steel Essence this week', at, at + 7 * DAY, 0);
        } else if (t.kind === 'weekloop') {
          const here = S.loopTurn(t.anchor, t.days, t.count, now);
          if (!Number.isFinite(here.next)) continue;
          const span = t.days * DAY;
          for (const at of [here.next - span, here.next]) if (S.loopTurn(t.anchor, t.days, t.count, at).index === t.index) put(key + at, 'shop', t.shop + ' sells ' + i.name, at, at + span, 0);
        } else if (t.kind === 'acrithis') {
          if (rot && rot.acrithis && rot.acrithis.picks.indexOf(t.match) >= 0) put(key + week, 'shop', t.shop + ' sells ' + i.name + ' this week', week, next, 0);
        } else if (t.kind === 'event' && rot && rot.operation) {
          const o = rot.operation(t.match);
          if (o.state === 'live') put(key + (o.start || 0), 'shop', t.shop + ' sells ' + i.name, Number(o.start) || 0, Number(o.end) || 0, 0);
        }
      }
    }
    return out.sort((a, b) => a.at - b.at || (a.to || Infinity) - (b.to || Infinity) || (a.key < b.key ? -1 : 1));
  }

  // ---- The page's side: an item made ready, and the names to pick from ----
  // o: { table (PantheonShops.prepare's), catalogue (the game data's rows) }.
  function rotatingWares(table) {
    const out = [], shops = (table && table.shops) || {};
    for (const tag of Object.keys(shops)) for (const w of list(shops[tag] && shops[tag].wares)) {
      if (!w || !w.name || ['steelpath', 'weekloop', 'acrithis', 'event', 'baro'].indexOf(w.rotation) < 0) continue;
      out.push({ shop: String(shops[tag].name || tag), ware: w });
    }
    return out;
  }
  function turnOf(shop, w) {
    if (w.rotation === 'steelpath') return cleanTurn({ shop: shop, kind: 'steelpath', index: Number(w.rotIndex) });
    if (w.rotation === 'weekloop') return cleanTurn({ shop: shop, kind: 'weekloop', anchor: w.rotAnchor, days: Number(w.rotDays), count: Number(w.rotCount), index: Number(w.rotIndex) });
    if (w.rotation === 'acrithis' || w.rotation === 'event') return cleanTurn({ shop: shop, kind: w.rotation, match: w.rotMatch });
    return null;
  }
  // The item by its name, with every way it can be told; null when no rotating shop, Baro, Varzia or Darvo could list it.
  function itemPick(name, o) {
    const src = o || {}, key = squash(name), ids = [], turns = [];
    if (!key) return null;
    let shown = '';
    const addId = id => { const x = typeof id === 'string' ? PantheonCodex.idOf(id) : ''; if (x && ID.test(x) && ids.indexOf(x) < 0) ids.push(x); };
    for (const r of rotatingWares(src.table)) {
      if (squash(r.ware.name) !== key) continue;
      shown = shown || String(r.ware.name);
      // A bundle's ids are its parts: only a ware of one thing is known by its id.
      if (list(r.ware.types).length === 1) addId(r.ware.types[0]);
      const t = turnOf(r.shop, r.ware);
      if (t && !turns.some(x => JSON.stringify(x) === JSON.stringify(t))) turns.push(t);
    }
    const rows = list(src.catalogue).filter(r => r && r.name && squash(r.name) === key);
    for (const r of rows) { shown = shown || String(r.name); addId(r.id); }
    // Varzia sells a Prime Warframe or weapon in packs with ids of their own, named in the shop table.
    const b = (src.table && src.table.bundles) || {};
    for (const store of Object.keys(b.storeIds || {})) if (list((b.bundles || {})[b.storeIds[store]]).some(part => rows.some(r => PantheonCodex.idOf(part) === PantheonCodex.idOf(r.id))) || squash(b.storeIds[store]) === key) { shown = shown || String(b.storeIds[store]); addId(store); }
    return shown && (ids.length || turns.length) ? clean({ items: [{ name: shown, ids: ids, turns: turns }] }).items[0] : null;
  }
  // Names that hold every typed word, the rotating shops' wares first: [{ name, shops: [name] }].
  function search(typed, o, max) {
    const src = o || {}, asked = String(typed == null ? '' : typed).toLowerCase().split(/\s+/).filter(Boolean), top = max || 12, out = [], at = {};
    if (asked.join('').length < 2) return out;
    const fits = n => { const s = String(n).toLowerCase(); return asked.every(w => s.indexOf(w) >= 0); };
    const add = (name, shop) => {
      const k = squash(name);
      if (at[k]) { if (shop && at[k].shops.indexOf(shop) < 0) at[k].shops.push(shop); return; }
      if (out.length < top) out.push(at[k] = { name: String(name), shops: shop ? [shop] : [] });
    };
    for (const r of rotatingWares(src.table)) if (fits(r.ware.name)) add(r.ware.name, r.shop);
    if (out.length < top) for (const r of list(src.catalogue)) if (r && r.name && fits(r.name)) add(r.name, '');
    return out;
  }

  const api = { TIERS, LEADS, clean, needs, upcoming, itemPick, search, squash };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAlertPicks = api;
})(typeof window !== 'undefined' ? window : globalThis);
