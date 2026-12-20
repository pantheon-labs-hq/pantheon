// Pantheon engine: what is in stock now (plan 24 step 3, Ebisu). Pure functions.
// Turns what Pantheon already reads (the world view: Baro, Varzia, events; the in-game news; the wiki's report of
// Acrithis's picks) into the stock facts engine/shops.js asks for, by the Syndicates & Vendors tool's rules
// (its BACKEND.md section 12 and Get-OperationState).
'use strict';

(function (global) {
  const DAY = 86400000;
  const key = s => PantheonCodex.nameKey(s);   // (index plan step 4b: the one name key)
  const plain = id => PantheonCodex.idOf(id);   // (index plan step 4b: the one plain id)
  // Monday 00:00 UTC of the week holding `now`.
  function weekStart(now) { const d = new Date(now), today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); return today - ((d.getUTCDay() + 6) % 7) * DAY; }

  // Acrithis's weekly picks as players reported them on the wiki: trusted only when seen in the current week.
  // report: { observedAt, items } from the helper. Returns { picks, observedAt } | { stale: observedAt } | null.
  function acrithis(report, now) {
    if (!report || !report.observedAt || !Array.isArray(report.items)) return null;
    const from = weekStart(now);
    return report.observedAt >= from && report.observedAt < from + 7 * DAY ? { picks: report.items.slice(), observedAt: report.observedAt } : { stale: report.observedAt };
  }

  // A date a headline names ("November 25", "25 Nov", "in December"), on or after the post: { at, approx } or null.
  const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
  const COMING = /\b(coming|soon|upcoming|announc\w*|arriv\w*|returns?|starts?|begins?|kicks? off|next week|devstream|preview)\b/i;
  function announcedDate(text, posted) {
    const t = String(text || ''), base = new Date(posted || Date.now());
    let m = new RegExp('\\b(' + MONTHS + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b', 'i').exec(t), mon = null, day = null, approx = false;
    if (m) { mon = m[1]; day = Number(m[2]); }
    else {
      m = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(' + MONTHS + ')\\b', 'i').exec(t);
      if (m) { mon = m[2]; day = Number(m[1]); }
      else { m = new RegExp('\\b(?:in|this|early|mid|late)\\s+(' + MONTHS + ')\\b', 'i').exec(t); if (m) { mon = m[1]; day = 1; approx = true; } }
    }
    if (!mon) return null;
    const index = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(mon.slice(0, 3).toLowerCase());
    const edge = approx ? Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), 1) : Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()) - DAY;
    for (const y of [base.getUTCFullYear(), base.getUTCFullYear() + 1]) {
      const d = Date.UTC(y, index, day);
      if (new Date(d).getUTCMonth() !== index) return null;   // 31 February and the like
      if (d >= edge) return { at: d, approx };
    }
    return null;
  }

  // Whether an operation (a pattern on the event's name) is running or announced, from the game's event list and its
  // news. goals: [{ text, from, to }]; news: [{ text, posted, start, end, url }].
  // Returns { state: 'live' | 'announced' | 'none', start, end, approx, why, url }.
  function operationState(match, goals, news, now) {
    const none = { state: 'none', start: null, end: null, approx: false, why: '', url: '' };
    let re;
    try { re = new RegExp(String(match || '\u0000')); } catch (e) { return none; }
    if (!match) return none;
    let res = none;
    for (const g of goals || []) {
      if (!re.test(String(g.text || ''))) continue;
      if (g.to && g.to <= now) continue;
      if (g.from && g.from > now) {
        if (res.state === 'none' || (res.start && g.from < res.start)) res = { state: 'announced', start: g.from, end: g.to || null, approx: false, why: 'scheduled in the game\'s event list', url: '' };
        continue;
      }
      return { state: 'live', start: g.from || null, end: g.to || null, approx: false, why: 'in the game\'s event list', url: '' };
    }
    for (const n of (news || []).slice().sort((a, b) => (b.posted || 0) - (a.posted || 0))) {
      const text = String(n.text || '');
      if (!re.test(text)) continue;
      if (n.end && n.end <= now) continue;
      let start = n.start || null, approx = false;
      const coming = COMING.test(text);
      if (!start && coming) { const ad = announcedDate(text, n.posted); if (ad) { start = ad.at; approx = ad.approx; } }
      if (start && start > now) { if (res.state === 'none') res = { state: 'announced', start, end: n.end || null, approx, why: 'In-game news: ' + text, url: n.url || '' }; continue; }
      if (start && !approx) {
        const end = n.end || start + 14 * DAY;   // the announced start has passed: running (the event list may not show it yet)
        if (now < end) return { state: 'live', start, end: n.end || null, approx: false, why: 'the announced start has passed (in-game news: ' + text + ')', url: n.url || '' };
        continue;
      }
      if (coming) { if (res.state === 'none') res = { state: 'announced', start, end: n.end || null, approx, why: 'In-game news: ' + text, url: n.url || '' }; continue; }
      return { state: 'live', start: n.start || null, end: n.end || null, approx: false, why: 'In-game news: ' + text, url: n.url || '' };
    }
    return res;
  }

  // Varzia's wares as the game lists them now (they replace the wiki's list): what she always has, and this rotation's.
  // world.vault.wares: [{ item, price, regal, always }]; name: id => display name; bundles: shops.json's bundles
  // ({ storeIds: { store id: bundle name }, bundles: { name: [part ids] } }).
  function varziaWares(world, name, bundles) {
    const list = world && world.vault && Array.isArray(world.vault.wares) ? world.vault.wares : null;
    if (!list) return null;
    const b = bundles || {}, storeIds = b.storeIds || {}, parts = b.bundles || {};
    return list.map(w => {
      const id = plain(w.item), bundle = storeIds[w.item] || storeIds[id] || null, own = bundle && parts[bundle] ? parts[bundle] : null;
      let shown = bundle || (typeof name === 'function' ? name(id) : null);
      if (!shown) shown = id.split('/').pop().replace(/([a-z])([A-Z])/g, '$1 $2').replace(/Prime Dual Pack|Single Pack/, m => m.replace(/Dual Pack|Single Pack/, 'Bundle'));
      const ware = { name: shown, cost: Number(w.price) || null, currency: w.regal ? 'Regal Aya' : 'Aya', vendor: w.always ? 'Always here' : 'This rotation', types: own ? own.slice() : [id] };
      if (own && own.length > 1) ware.allTypes = true;
      if (!w.always) ware.rotation = 'varzia';
      return ware;
    });
  }

  // The stock facts for engine/shops.js. o: { world (the helper's world view), news (in-game news posts as
  // { text, posted, start, end, url }), acrithis (the helper's wiki report), name (id => display name), now }.
  function build(o) {
    const opts = o || {}, world = opts.world || null, now = Number(opts.now) || Date.now();
    const rot = { known: !!world, baro: null, acrithis: null, acrithisStale: null, varziaUntil: null, operations: null, operation: null };
    if (world && world.trader) {
      const t = world.trader, active = now >= Number(t.from) && now < Number(t.to), keys = new Set();
      if (active) for (const id of t.items || []) { const n = typeof opts.name === 'function' ? opts.name(plain(id)) : null; if (n) keys.add(key(n)); }
      rot.baro = { active, arrive: Number(t.from) || null, leave: Number(t.to) || null, node: t.node || '', keys };
    } else if (world) rot.baro = { active: false, arrive: null, leave: null, node: '', keys: new Set() };   // the game's list has no visit: he is away
    const a = acrithis(opts.acrithis, now);
    if (a && a.picks) rot.acrithis = a; else if (a) rot.acrithisStale = a.stale;
    if (world && world.vault) rot.varziaUntil = Number(world.vault.to) || null;
    if (world) {
      const goals = (world.goals || []).map(g => ({ text: [g.tag, g.desc, g.node].filter(Boolean).join(' | '), from: Number(g.from) || null, to: Number(g.to) || null }));
      const news = opts.news || [], cache = new Map();
      rot.operation = match => { if (!cache.has(match)) cache.set(match, operationState(match, goals, news, now)); return cache.get(match); };
      rot.operations = match => rot.operation(match).state;
    }
    return rot;
  }

  // "New syndicate items": what was gained since the mark, and the mark to keep (the tool's Compare-TradeInCounts).
  // now: [{ key, count, ... }]; seen: { key: count }.
  //  - a kind the mark does not know starts from what you have now (a newly tracked thing is not "new"), except
  //    "new|" keys (content from a game update), which count from zero;
  //  - a count that dropped (you turned things in) lowers the mark to it, so later gains show at once;
  //  - a count above the mark is a gain; the mark stays until you mark things as seen.
  // Returns { gains: [{ entry, before, gain }], seen, changed }.
  function compareSeen(now, seen) {
    const out = {}, gains = [];
    let changed = false;
    for (const k of Object.keys(seen || {})) out[k] = Number(seen[k]) || 0;
    for (const e of now || []) {
      const k = String(e.key), count = Number(e.count) || 0;
      let before;
      if (!Object.prototype.hasOwnProperty.call(out, k)) {
        if (k.indexOf('new|') === 0) before = 0; else { out[k] = count; changed = true; continue; }
      } else before = out[k];
      if (count < before) { out[k] = count; changed = true; continue; }
      if (count > before) gains.push({ entry: e, before, gain: count - before });
    }
    return { gains, seen: out, changed };
  }
  // The things a standing report tracks for that notice: every faction's trade-ins and shop currencies, the flexible
  // trade-ins, and what a game update brought. [{ key, count, name, type, faction, tag, each }].
  function seenEntries(rep) {
    const out = [], done = new Set();
    const put = (k, count, name, type, faction, tag, each) => { if (!done.has(k)) { done.add(k); out.push({ key: k, count, name, type, faction, tag, each: each || 0 }); } };
    for (const r of (rep && rep.factions) || []) {
      const kind = r.group === 'New' ? 'new' : 'item';
      for (const i of r.items || []) {
        if (i.kind === 'Fish') { const size = (/\((S|M|L)\)$/.exec(i.name) || [])[1] || 'S'; put('fish|' + i.type + '|' + size, i.count, i.name, i.type, r.name, r.tag, i.each); }
        else put(kind + '|' + i.type, i.count, i.name, i.type, r.name, r.tag, i.each);
      }
      for (const c of r.currencies || []) if (c.type && !c.noNotice) put('cur|' + c.type, c.count, c.name, c.type, r.name, r.tag, 0);
    }
    for (const x of (rep && rep.flexible) || []) put('item|' + x.type, x.count, x.name, x.type, (x.accepts || []).join(', '), '', x.each);
    return out;
  }

  const api = { weekStart, acrithis, announcedDate, operationState, varziaWares, build, compareSeen, seenEntries, key };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRotations = api;
})(typeof window !== 'undefined' ? window : globalThis);
