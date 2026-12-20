// People you played with (social step 2, piece 6; asked by the lead on 2026-12-20: "names from EE.log, kept on this PC
// only"). The squadmates the live view (EE.log) names in missions, as a list kept on this PC for 30 days: names only,
// with where and when they were last seen and in how many missions. Never sent anywhere. The design (22, "Finding
// someone") gives each a Look up in the name directory; that waits for the directory, so the list only remembers.
// No DOM, no storage: played.js keeps the list.
(function (global) {
  'use strict';

  const KEEP_MS = 30 * 86400000;   // the last 30 days
  const MAX = 300;                 // at most this many names (the newest kept)
  const NAME_MAX = 40;

  // A name as the log gives it: trimmed, no control characters, at most 40 characters; '' when there is none.
  const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
  const keyOf = n => clip(n, NAME_MAX).toLowerCase();

  // The squadmates one live view shows: from the activity and the one before it, missions only (a hub's crowd is not a
  // squad), without the player (view.self). [{ name, where, run }] where run tells two missions apart (their start).
  function fromLive(view) {
    if (!view || !view.found) return [];
    const self = keyOf(view.self), out = [], seen = new Set();
    for (const a of [view.activity, view.previous]) {
      if (!a || a.kind === 'hub' || !Array.isArray(a.players)) continue;
      const where = clip(a.name || a.node, 60), run = String(a.startedAt || '');
      for (const p of a.players) {
        const name = clip(p, NAME_MAX), k = name.toLowerCase();
        if (!name || k === self || seen.has(k)) continue;
        seen.add(k);
        out.push({ name, where, run });
      }
    }
    return out;
  }

  // The list with what one look saw added: a name seen again moves to now (and counts one more mission when the run is
  // new). list: [{ name, at, first, where, runs, run }]. Returns a new list, newest first, cleaned.
  function add(list, seen, now) {
    const by = new Map((Array.isArray(list) ? list : []).map(x => [keyOf(x && x.name), Object.assign({}, x)]));
    for (const s of Array.isArray(seen) ? seen : []) {
      const k = keyOf(s && s.name);
      if (!k) continue;
      const had = by.get(k);
      if (!had) { by.set(k, { name: clip(s.name, NAME_MAX), at: now, first: now, where: s.where || '', runs: 1, run: s.run || '' }); continue; }
      const again = (s.run || '') !== (had.run || '');
      by.set(k, Object.assign(had, { at: now, where: s.where || had.where || '', runs: (had.runs || 1) + (again ? 1 : 0), run: s.run || had.run || '' }));
    }
    return clean([...by.values()], now);
  }

  // Only well-formed entries of the last 30 days, one per name, newest first, at most MAX.
  function clean(list, now) {
    const out = [], seen = new Set();
    const sorted = (Array.isArray(list) ? list : []).filter(x => x && typeof x === 'object' && Number.isFinite(x.at)).sort((a, b) => b.at - a.at);
    for (const x of sorted) {
      const name = clip(x.name, NAME_MAX), k = name.toLowerCase();
      if (!name || seen.has(k) || now - x.at > KEEP_MS || x.at - now > 86400000) continue;
      seen.add(k);
      out.push({ name, at: x.at, first: Number.isFinite(x.first) ? Math.min(x.first, x.at) : x.at, where: clip(x.where, 60),
        runs: Math.max(1, Math.floor(Number(x.runs) || 1)), run: clip(x.run, 20) });
      if (out.length >= MAX) break;
    }
    return out;
  }

  // The list without one name.
  const remove = (list, name) => (Array.isArray(list) ? list : []).filter(x => keyOf(x && x.name) !== keyOf(name));

  const api = { KEEP_MS, MAX, fromLive, add, clean, remove };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonPlayedWith = api;
})(typeof window !== 'undefined' ? window : globalThis);
