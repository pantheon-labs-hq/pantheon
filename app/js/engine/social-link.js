// Pantheon engine: the trade list (what a player has spare) and the link between two friends (2026-12-25). Asked by the
// owner on 2026-12-25: "a way to link like sharing your account inventory ... with both of our consent ... what they
// don't have that I have. Um, from what they need for specific things", then: "It needs to be on surplus. So not just
// everything that I have, but like, hey, I have XYZ items that are surplus and I'm willing to trade these."
//
// The trade list: surplusOf() suggests what is spare; nothing of it is shared until the player marks it "to trade" or
// "to give away" and saves. offerOf() is the marked part, with counts that follow the inventory.
// The link: one friend asks (link.ask), the other agrees (link.ok); then each sends the other one list (link.list) and a
// new one when it changes; either ends it (link.end), and both Pantheons delete what they had. All four are sealed mail.
//   A list holds: the marked spares of the kinds this friend gets, what my goals and wishlist still need that can be
//   traded, which of THEIR offered things I own none of, and when my inventory was read. Never the inventory, an
//   account id, or a spare that is not marked.
// Every ask has an id of its own, and a list or an end counts only for the ask both sides know, so late mail from a link
// that has ended changes nothing. (A changed Pantheon could keep a copy: the page says so.)
// Pure: no page, no network, no storage. What a friend sent goes through clean().
'use strict';

(function (global) {
  const DAY = 24 * 3600 * 1000;
  const OFFER_MAX = 1000, NEEDS_MAX = 300, N_MAX = 9999;
  const KEEP_MS = 14 * DAY;      // a friend's list goes from this PC after so long without word from them
  const REFRESH_MS = 5 * DAY;    // so an unchanged one is sent again before that
  const GAP_MS = 2 * 3600 * 1000, GAP_AWAY_MS = DAY;   // changes by play alone go out at most this often per friend, less often to one not heard from for a day (the relay takes 300 mails a day)
  const ASK_MS = 30 * DAY, LINKS_MAX = 20;
  const ID = /^\/Lotus\/[A-Za-z0-9_/]{1,200}$/;
  const plain = id => global.PantheonCodex.idOf(String(id || ''));
  const int = (v, min, max) => Math.max(min, Math.min(max, Math.floor(Number(v) || 0)));

  const KINDS = [
    { id: 'prime', label: 'Prime parts and blueprints' },
    { id: 'mods', label: 'Mods' },
    { id: 'arcanes', label: 'Arcanes' },
    { id: 'relics', label: 'Relics' },
    { id: 'other', label: 'Other things', holds: 'cut gems, Ayatan stars, lenses, Necramech parts, Captura scenes' }
  ];
  const KIND_IDS = KINDS.map(k => k.id);
  function kindOf(id, name) {
    const i = String(id || '');
    if (/\/Projections\//.test(i)) return 'relics';
    if (/\/CosmeticEnhancers\//.test(i)) return 'arcanes';
    if (/\/Upgrades\/(?!Focus\/)|Augment\w*Card$|DisablePassiveMod$|\/Weapons\/.*Augment$|\/MeleeTrees\/|Precepts?\/|\/BeastWeapons\/Stances\//.test(i)) return 'mods';
    return /\bPrime\b/.test(String(name || '')) ? 'prime' : 'other';
  }

  // What is always kept, before anything counts as spare. The player sets these numbers.
  //   prime: sets kept of a Prime item already mastered (of one not mastered, one whole set always stays);
  //   mods: copies of each mod; arcanes: full sets (the copies one arcane needs to reach its top rank); relics, other: each.
  const KEEP = { prime: 0, mods: 1, arcanes: 1, relics: 5, other: 0 };
  function cleanKeep(k) { const out = {}; for (const id of KIND_IDS) out[id] = k && Number.isFinite(Number(k[id])) && k[id] !== '' && k[id] !== null ? int(k[id], 0, 999) : KEEP[id]; return out; }
  // Copies an arcane at a rank is worth: 1, 3, 6, 10, 15, 21 (each rank takes one more than the last).
  const copiesFor = rank => (rank + 1) * (rank + 2) / 2;

  // One mod or arcane's spare copies: { n, rank (the best among them) }. groups: account.js's cards of it
  // [{ rank, count, installed }]. Copies fitted in a build stay, and so do the best ones, up to `keep`.
  function spareCopies(groups, keep) {
    let left = keep, n = 0, rank = 0;
    const list = (groups || []).filter(g => g && g.count > 0).slice().sort((a, b) => (b.rank || 0) - (a.rank || 0) || (b.installed ? 1 : 0) - (a.installed ? 1 : 0));
    // A fitted copy is one of those kept, but never offered, however many are fitted.
    for (const g of list) if (g.installed) left -= g.count;
    for (const g of list) {
      if (g.installed) continue;
      const stay = Math.min(g.count, Math.max(0, left)), spare = g.count - stay;
      left -= stay;
      if (spare > 0) { n += spare; rank = Math.max(rank, g.rank || 0); }
    }
    return { n, rank };
  }
  function spareArcanes(groups, sets, top) {
    if (!(top > 0)) return spareCopies(groups, sets);
    const full = copiesFor(top), ranked = [], stack = { n: 0 };
    let kept = 0;
    for (const g of (groups || []).slice().sort((a, b) => (b.rank || 0) - (a.rank || 0))) {
      if (!g || !(g.count > 0)) continue;
      if (g.installed) kept += g.count * copiesFor(g.rank || 0);
      else if (g.rank > 0) ranked.push(g);
      else stack.n += g.count;
    }
    let want = Math.max(0, sets * full - kept), n = 0, rank = 0;
    for (const g of ranked) {
      const each = copiesFor(g.rank), stay = Math.min(g.count, Math.ceil(want / each));
      want = Math.max(0, want - stay * each);
      if (g.count > stay) { n += g.count - stay; rank = Math.max(rank, g.rank); }
    }
    return { n: n + Math.max(0, stack.n - want), rank };
  }

  // What is spare. rows: [{ id, name, held, use (what my goals use of it), groups (mods and arcanes), top (an arcane's
  // top rank), setNeed (how many one set takes), mastered }]; only things that can be traded.
  // Returns [{ id, name, kind, n, rank, held }], A to Z.
  function surplusOf(rows, keep) {
    const k = cleanKeep(keep), out = [];
    for (const r of rows || []) {
      if (!r || !r.id || !r.name) continue;
      const kind = kindOf(r.id, r.name), held = int(r.held, 0, 1e9), use = int(r.use, 0, 1e9);
      let n = 0, rank = 0;
      if (kind === 'mods' && r.groups) ({ n, rank } = spareCopies(r.groups, k.mods));
      else if (kind === 'arcanes' && r.groups) ({ n, rank } = spareArcanes(r.groups, k.arcanes, r.top));
      else n = held - (kind === 'prime' ? (r.setNeed || 1) * Math.max(k.prime, r.mastered ? 0 : 1) : k[kind]);
      // What goals use comes off too (a kept copy may be the one a goal uses, so it is not taken off twice).
      n = Math.min(n, held - use);
      if (n > 0) out.push({ id: plain(r.id), name: r.name, kind, n: Math.min(n, N_MAX), rank, held });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  // The player's marks: { id: { m: 'trade' | 'give' | 'keep', max? (at most this many) } }.
  const MARKS = ['trade', 'give', 'keep'];
  function cleanMarks(m) {
    const out = {};
    for (const [id, v] of Object.entries(m && typeof m === 'object' && !Array.isArray(m) ? m : {})) {
      if (ID.test(id) && v && MARKS.includes(v.m)) out[id] = Object.assign({ m: v.m }, v.max > 0 ? { max: int(v.max, 1, N_MAX) } : {});
    }
    return out;
  }
  // What is on offer: the marked spares, the counts as they are now. A thing with nothing spare left is not on it, and
  // comes back when there is again. kinds: only these (a friend's choice).
  function offerOf(surplus, marks, kinds) {
    const out = [];
    for (const s of surplus || []) {
      const v = (marks || {})[s.id];
      if (!v || (v.m !== 'trade' && v.m !== 'give') || (kinds && !kinds.includes(s.kind))) continue;
      out.push(Object.assign({ i: s.id, n: v.max ? Math.min(v.max, s.n) : s.n }, s.rank ? { r: s.rank } : {}, v.m === 'give' ? { g: 1 } : {}));
    }
    return out.slice(0, OFFER_MAX);
  }
  // What I still need that can be traded: my goals' missing parts (f: the goal's item), then my wishlist.
  // goals: PantheonGoals.plan().goals; wished: [{ id, n }]; tradable(id) -> bool. [{ i, n, f? }]
  function needsOf(goals, wished, tradable) {
    const by = new Map();
    const add = (id, n, f) => {
      const i = plain(id);
      if (!ID.test(i) || !tradable(i)) return;
      const had = by.get(i);
      if (had) { if (f && had.f) had.n = Math.min(N_MAX, had.n + n); return; }
      by.set(i, Object.assign({ i, n }, f ? { f } : {}));
    };
    for (const g of goals || []) if (g && !g.done && g.goal) for (const m of g.missing || []) add(m.id, int(m.count, 1, N_MAX), ID.test(plain(g.goal.item)) ? plain(g.goal.item) : '');
    for (const w of wished || []) if (w && w.id) add(w.id, int(w.n, 1, N_MAX), '');
    return [...by.values()].slice(0, NEEDS_MAX);
  }

  // A friend's list as it came: bounded, each id once; null when out of shape. now: a time ahead of it counts as now.
  function clean(d, now) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.offer) || !Array.isArray(d.needs) || !Array.isArray(d.lacks)) return null;
    const once = (list, max, make) => {
      const seen = new Set(), out = [];
      for (const x of list.slice(0, max)) { const i = typeof x === 'string' ? x : x && x.i; if (typeof i !== 'string' || !ID.test(i) || seen.has(i)) continue; seen.add(i); out.push(make(x, i)); }
      return out;
    };
    return {
      offer: once(d.offer, OFFER_MAX, (x, i) => Object.assign({ i, n: int(x.n, 1, N_MAX) }, int(x.r, 0, 10) ? { r: int(x.r, 0, 10) } : {}, x.g === 1 ? { g: 1 } : {})),
      needs: once(d.needs, NEEDS_MAX, (x, i) => Object.assign({ i, n: int(x.n, 1, N_MAX) }, typeof x.f === 'string' && ID.test(x.f) ? { f: x.f } : {})),
      lacks: once(d.lacks, OFFER_MAX, (x, i) => i),
      read: Math.min(Math.max(0, Math.floor(Number(d.read) || 0)), Number(now) || Infinity)
    };
  }

  // One side's spares against the other's needs: [{ i, n, r, g, need: { n, f } | null, lack }], what is needed for a goal
  // first, then what is wished for, then what they own none of, then the rest. nameOf(id) sorts within each.
  function match(offer, needs, lacks, nameOf) {
    const need = new Map((needs || []).map(x => [x.i, x])), lack = new Set(lacks || []), name = nameOf || (x => x);
    const step = x => (x.need ? (x.need.f ? 0 : 1) : x.lack ? 2 : 3);
    return (offer || []).map(o => ({ i: o.i, n: o.n, r: o.r || 0, g: !!o.g, need: need.get(o.i) || null, lack: lack.has(o.i) }))
      .sort((a, b) => step(a) - step(b) || String(name(a.i)).localeCompare(String(name(b.i))));
  }

  // The needs, and the relics of an offer that hold one of them (via: the part's name). rewardsOf(relic id) -> names.
  function withRelics(offer, needs, nameOf, rewardsOf) {
    const by = new Map((needs || []).map(x => [String(nameOf(x.i)).toLowerCase(), x])), had = new Set((needs || []).map(x => x.i)), out = (needs || []).slice();
    for (const o of offer || []) {
      if (kindOf(o.i, '') !== 'relics' || had.has(o.i)) continue;
      const hit = (rewardsOf(o.i) || []).map(n => by.get(String(n).toLowerCase())).filter(Boolean).sort((a, b) => (b.f ? 1 : 0) - (a.f ? 1 : 0))[0];
      if (hit) out.push(Object.assign({ i: o.i, n: hit.n, via: nameOf(hit.i) }, hit.f ? { f: hit.f } : {}));
    }
    return out;
  }

  // ---- the links: { friend id: { state, ids, kinds, at, acct?, sent? } } ----
  // state: 'asked' (I asked), 'asking' (they asked me), 'on', 'ended' (they ended it: shown until read).
  // ids: the asks this link goes by (two when both asked at once). acct: the account it is for (its key on this PC; never
  // sent). sent: { h, at } of my last list to them.
  const cleanKinds = k => KIND_IDS.filter(id => Array.isArray(k) && k.includes(id));
  function put(links, fid, v) { const out = Object.assign({}, links || {}); if (v) out[fid] = v; else delete out[fid]; return out; }
  const get = (links, fid) => (links && Object.prototype.hasOwnProperty.call(links, fid) ? links[fid] : null) || null;
  const live = l => !!l && (l.state === 'asked' || l.state === 'asking' || l.state === 'on');
  const count = links => Object.values(links || {}).filter(live).length;
  // I ask. id: random, new for each ask.
  function ask(links, fid, id, kinds, acct, now) { return put(links, fid, { state: 'asked', ids: [id], kinds: cleanKinds(kinds), acct, at: now }); }
  // I agree to theirs.
  function agree(links, fid, kinds, acct, now) {
    const l = get(links, fid);
    return l && l.state === 'asking' ? put(links, fid, { state: 'on', ids: l.ids, kinds: cleanKinds(kinds), acct, at: now }) : links;
  }
  // Their mail. Each returns { links, drop (their list must go from this PC) }.
  function onAsk(links, fid, id, now) {
    const l = get(links, fid);
    if (l && live(l) && l.ids.includes(id)) return { links, drop: false };
    // Both asked at once: both have said yes. (Not for an old ask of mine: they may have ended it since.)
    if (l && l.state === 'asked' && now - l.at < ASK_MS) return { links: put(links, fid, Object.assign({}, l, { state: 'on', ids: l.ids.concat([id]), at: now })), drop: false };
    // An ask while linked: their side of the old link is gone (a new PC, say). It starts over, and I am asked again.
    return { links: put(links, fid, { state: 'asking', ids: [id], kinds: [], at: now }), drop: true };
  }
  function onOk(links, fid, id, now) {
    const l = get(links, fid);
    return l && l.state === 'asked' && l.ids.includes(id) ? put(links, fid, Object.assign({}, l, { state: 'on', at: now })) : links;
  }
  function onEnd(links, fid, id, now) {
    const l = get(links, fid);
    if (!live(l) || !l.ids.includes(id)) return { links, drop: false };
    return { links: put(links, fid, l.state === 'on' ? { state: 'ended', ids: [], kinds: [], at: now } : null), drop: true };
  }
  // Is a list of this link's taken? (Theirs may come before their "yes".)
  const takes = (links, fid, id) => { const l = get(links, fid); return !!l && (l.state === 'on' || l.state === 'asked') && l.ids.includes(id); };
  const end = (links, fid) => put(links, fid, null);
  // Asks unanswered and endings shown for 30 days go; so do links with anyone who is no longer a friend.
  function tidy(links, isFriend, now) {
    let out = links || {};
    for (const [fid, l] of Object.entries(out)) if (!isFriend(fid) || (l.state !== 'on' && now - l.at > ASK_MS)) out = end(out, fid);
    return out;
  }
  // Is my list to go to them now? hash: of what it would hold. soon: the player just changed something, or their list
  // just came. heard: when they last sent anything.
  function due(link, hash, now, soon, heard) {
    if (!link || link.state !== 'on') return false;
    const s = link.sent;
    if (!s) return true;
    if (s.h !== hash) return !!soon || now - s.at >= (now - (heard || 0) < DAY ? GAP_MS : GAP_AWAY_MS);
    return now - s.at >= REFRESH_MS;
  }

  const api = { KINDS, KIND_IDS, KEEP, OFFER_MAX, NEEDS_MAX, KEEP_MS, REFRESH_MS, GAP_MS, GAP_AWAY_MS, ASK_MS, LINKS_MAX, kindOf, cleanKeep, copiesFor, spareCopies, spareArcanes, surplusOf, cleanMarks, offerOf, needsOf,
    clean, match, withRelics, cleanKinds, get, live, count, ask, agree, onAsk, onOk, onEnd, takes, end, tidy, due };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonLink = api;
})(typeof window !== 'undefined' ? window : globalThis);
