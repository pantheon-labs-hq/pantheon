// Pantheon engine: what a coming game update is expected to change (update readiness 3, 2026-12-18; pure functions,
// no file or network access).
// What it is for: before an update, the player or the maintainer writes down what devstreams and DE's news say it
// will change; after it lands, each entry is checked off as seen (or not in the update, or dropped). An entry may name
// something to look for ("look"): when the game data has a thing of that name, the entry says so, as a hint only.
// Input: the shipped list ({ items }) and the player's own ({ items, marks }) as /api/expected sends them, and the
// names in the current game data. Output: new copies; nothing is changed in place. It sends nothing.
// What it refuses: to mark an entry seen by itself. A name found in the game data is a hint, never a check-off.
'use strict';

(function (global) {
  const KINDS = { warframe: 'Warframe', ability: 'Ability', weapon: 'Weapon', mod: 'Mod', arcane: 'Arcane', enemy: 'Enemy', faction: 'Faction',
    mission: 'Mission type', place: 'Place', vendor: 'Vendor or syndicate', resource: 'Resource', system: 'System', quest: 'Quest', other: 'Other' };
  const STATES = { expected: 'Expected', seen: 'Seen in the game', 'not-in': 'Not in the update', dropped: 'Dropped' };
  const LIMITS = { text: 300, update: 60, source: 200, url: 300, look: 80 };
  const one = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim() : '').slice(0, max);

  // A new id for the player's own entry: 'p-<ms>-<up to 8 of a-z0-9>'.
  function newId(now, rand) {
    const r = String(rand || Math.random().toString(36).slice(2)).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || '0';
    return 'p-' + Math.max(1e9, Math.floor(Number(now) || 0)) + '-' + r;
  }

  // An entry as the helper will take it, or null with a reason: { item } or { problem }.
  function clean(v) {
    if (!v || typeof v !== 'object') return { problem: 'Not an entry' };
    const text = one(v.text, LIMITS.text + 1);
    if (!text) return { problem: 'Write what is expected to change' };
    if (text.length > LIMITS.text) return { problem: 'At most ' + LIMITS.text + ' characters' };
    const url = one(v.url, LIMITS.url);
    if (url && !/^https?:\/\/[^\s<>"]+$/.test(url)) return { problem: 'The link must start with http:// or https://' };
    const kind = KINDS[v.kind] ? v.kind : 'other';
    return { item: { id: String(v.id || ''), update: one(v.update, LIMITS.update), text, kind, source: one(v.source, LIMITS.source), url, look: one(v.look, LIMITS.look), addedAt: Math.max(0, Number(v.addedAt) || 0) } };
  }

  // Both lists as one: each entry with by ('maintainer' or 'you'), state, at, build, note. Open ones first, then by
  // update (as written), then the order they were added.
  function merge(shipped, mine) {
    const marks = (mine && mine.marks && typeof mine.marks === 'object') ? mine.marks : {};
    const rows = [];
    const add = (list, by) => (Array.isArray(list) ? list : []).forEach(i => {
      if (!i || !i.id || !i.text) return;
      const m = marks[i.id] && STATES[marks[i.id].state] ? marks[i.id] : { state: 'expected' };
      rows.push(Object.assign({}, i, { by, state: m.state, at: Number(m.at) || 0, build: m.build || '', note: m.note || '' }));
    });
    add(shipped && shipped.items, 'maintainer');
    add(mine && mine.items, 'you');
    const open = r => (r.state === 'expected' ? 0 : 1);
    return rows.sort((a, b) => open(a) - open(b) || String(a.update).localeCompare(String(b.update)) || a.addedAt - b.addedAt || (a.id < b.id ? -1 : 1));
  }

  // Hints: for each open entry with a "look", the first game-data name that is it (any case) or, for a look of four
  // letters or more, holds it. { id: name }.
  function look(rows, names) {
    const list = (Array.isArray(names) ? names : []).filter(n => typeof n === 'string' && n);
    const lower = list.map(n => n.toLowerCase());
    const out = {};
    for (const r of rows || []) {
      if (r.state !== 'expected' || !r.look) continue;
      const want = r.look.toLowerCase();
      let at = lower.indexOf(want);
      if (at < 0 && want.length >= 4) at = lower.findIndex(n => n.includes(want));
      if (at >= 0) out[r.id] = list[at];
    }
    return out;
  }

  // The player's list with one entry's state set (state 'expected' takes the mark away). Returns a new list.
  function mark(mine, id, state, extra) {
    const out = { items: ((mine && mine.items) || []).slice(), marks: Object.assign({}, (mine && mine.marks) || {}) };
    if (!STATES[state]) return out;
    if (state === 'expected') delete out.marks[id];
    else out.marks[id] = { state, at: Math.max(0, Number(extra && extra.at) || 0), build: one(extra && extra.build, 80), note: one(extra && extra.note, 200) };
    return out;
  }

  // The player's list with an entry added (or replaced, by id), or one taken away with its mark.
  function put(mine, item) {
    const items = ((mine && mine.items) || []).filter(i => i.id !== item.id);
    items.push(item);
    return { items, marks: Object.assign({}, (mine && mine.marks) || {}) };
  }
  function remove(mine, id) {
    const marks = Object.assign({}, (mine && mine.marks) || {});
    delete marks[id];
    return { items: ((mine && mine.items) || []).filter(i => i.id !== id), marks };
  }

  // Counts and one sentence: { total, open, seen, notIn, dropped, found, line }.
  function summary(rows, hints) {
    const c = { total: 0, open: 0, seen: 0, notIn: 0, dropped: 0, found: Object.keys(hints || {}).length };
    for (const r of rows || []) { c.total++; if (r.state === 'seen') c.seen++; else if (r.state === 'not-in') c.notIn++; else if (r.state === 'dropped') c.dropped++; else c.open++; }
    c.line = !c.total ? 'Nothing written down yet. Add what a devstream or DE\'s news says the next update will change, then check it off when the update lands.'
      : c.open + ' expected' + (c.seen ? ', ' + c.seen + ' seen' : '') + (c.notIn ? ', ' + c.notIn + ' not in the update' : '') + (c.dropped ? ', ' + c.dropped + ' dropped' : '') +
        (c.found ? '. ' + c.found + PantheonFormat.word(c.found, ' expected entry names something', ' expected entries name something') + ' the game data has now: look and check it off.' : '.');
    return c;
  }

  const api = { KINDS, STATES, LIMITS, newId, clean, merge, look, mark, put, remove, summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonExpected = api;
})(typeof window !== 'undefined' ? window : globalThis);
