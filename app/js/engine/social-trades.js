// Pantheon engine: trades with friends, tradeables against wishlists (social step 3, piece 12; plan 60-social/25
// section 4). Asked by the lead on 2026-12-20: "12 trades with prices off". Two parts on the Sharing tab, both nobody
// by default (they show what a player holds): "Wishlist" (what I want: the items I list, and, if I tick it, the
// tradeable parts my goals still miss) and "Tradeables" (what I can trade away: tradeable things I hold beyond what my
// goals use, one of a mod or of an unmastered set's part kept). Matching runs on this PC: my spares against a friend's
// wishlist, and theirs against mine. Pantheon makes no trade (the game's terms): it gives a /w line to copy. No prices:
// Pantheon does not ask any market for them. Names, not ids, so two game versions still meet. Pure: no page.
'use strict';

(function (global) {
  const ITEMS_MAX = 300, NAME_MAX = 80, N_MAX = 9999;
  const str = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const n1 = v => Math.min(N_MAX, Math.max(1, Math.floor(Number(v) || 1)));
  const keyOf = s => str(s, NAME_MAX).toLowerCase();

  // Items by name, each once (counts added, ranks kept highest), A to Z.
  function merge(list) {
    const by = new Map();
    for (const x of list || []) {
      const item = str(x && x.item, NAME_MAX);
      if (!item) continue;
      const k = item.toLowerCase(), had = by.get(k);
      const rank = x.rank != null && Number.isSafeInteger(Number(x.rank)) && Number(x.rank) >= 0 ? Math.min(30, Number(x.rank)) : null;
      if (had) { had.n = Math.min(N_MAX, had.n + n1(x.n)); if (rank != null) had.rank = Math.max(had.rank || 0, rank); }
      else by.set(k, Object.assign({ item, n: n1(x.n) }, rank != null ? { rank } : {}));
    }
    return [...by.values()].sort((a, b) => a.item.localeCompare(b.item)).slice(0, ITEMS_MAX);
  }
  // My wishlist: the items I typed (one per line, "2 x Name" or "Name") and, when wanted, my goals' missing parts that
  // can be traded. goalParts: [{ part, n }]; tradable(name) -> bool.
  function wishMine(typed, goalParts, tradable, now) {
    const lines = String(typed || '').split(/\r?\n/).map(l => { const m = /^\s*(\d{1,4})\s*x\s+(.+)$/i.exec(l); return m ? { item: m[2], n: Number(m[1]) } : { item: l, n: 1 }; });
    const fromGoals = (goalParts || []).filter(p => p && tradable(p.part)).map(p => ({ item: p.part, n: p.n }));
    // a wanted item is listed once, with the larger count of the two lists
    const by = new Map();
    for (const x of merge(lines).concat(merge(fromGoals))) { const k = keyOf(x.item); if (!by.has(k) || by.get(k).n < x.n) by.set(k, x); }
    return { items: [...by.values()].sort((a, b) => a.item.localeCompare(b.item)).slice(0, ITEMS_MAX), updated: Math.floor(Number(now) || 0) };
  }
  // What I can trade away. held: [{ item, id, held, use, keep, rank? }]; tradable(id, name) -> bool.
  function tradeablesMine(held, tradable, now) {
    const items = [];
    for (const h of held || []) {
      const spare = Math.floor(Number(h.held) || 0) - Math.floor(Number(h.use) || 0) - Math.floor(Number(h.keep) || 0);
      if (spare > 0 && h.item && tradable(h.id, h.item)) items.push(Object.assign({ item: h.item, n: spare }, h.rank != null ? { rank: h.rank } : {}));
    }
    return { items: merge(items), updated: Math.floor(Number(now) || 0) };
  }
  function clean(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.items)) return null;
    return { items: merge(d.items.slice(0, ITEMS_MAX)), updated: Math.max(0, Math.floor(Number(d.updated) || 0)) };
  }
  // What one side has that the other wants: [{ item, n (as many as both), want, have, rank? }].
  function matches(have, want) {
    const wants = new Map(((want && want.items) || []).map(x => [keyOf(x.item), x])), out = [];
    for (const h of (have && have.items) || []) {
      const w = wants.get(keyOf(h.item));
      if (w) out.push(Object.assign({ item: h.item, n: Math.min(h.n, w.n), want: w.n, have: h.n }, h.rank != null ? { rank: h.rank } : {}));
    }
    return out;
  }
  // The whisper to copy: offering (mine: I have it for their wishlist) or asking (they have it, it is on mine). '' for a
  // name the game cannot whisper (empty or with spaces).
  function whisper(name, item, offering) {
    const n = str(name, 40), i = str(item, NAME_MAX);
    if (!n || /\s/.test(n) || !i) return '';
    return '/w ' + n + ' ' + (offering ? 'Hi! I have ' + i + ' for your wishlist. Want to trade?' : 'Hi! Do you still have a spare ' + i + '? It is on my wishlist.');
  }
  // Friends who have a spare of something: [{ id, name, n }]. friends: [{ id, name, data }] (tradeables).
  function sparesOf(item, friends) {
    const k = keyOf(item), out = [];
    for (const f of friends || []) { const h = ((f.data && f.data.items) || []).find(x => keyOf(x.item) === k); if (h) out.push({ id: f.id, name: f.name, n: h.n }); }
    return out;
  }

  const api = { ITEMS_MAX, merge, wishMine, tradeablesMine, clean, matches, whisper, sparesOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonHelpTrades = api;
})(typeof window !== 'undefined' ? window : globalThis);
