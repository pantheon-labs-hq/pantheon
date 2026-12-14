// Pantheon engine: is a wiki entry in the game? Pure functions, no file or network access.
// Rule (owner 2026-11-23): DE's game data decides what exists; the wiki only adds detail to it. The wiki's own marks
// (_IgnoreEntry, "TBA", placeholder text; kept as `_wiki` hints by tools/data/update_wiki_tables.py) are hints, never
// the verdict: _IgnoreEntry marks unreleased entries such as Brysko, but also parts of released Warframes (Sevagoth's
// Shadow, the bodies of Sirius & Orion). Three answers for the kinds DE's data lists, a fourth for the rest:
//   released     its game id is in DE's game data (or it is played as bodies that are)
//   part         not in DE's game data itself, but a part of something that is (Sevagoth's Shadow; an ability of a
//                released frame that DE's lists leave out)
//   unconfirmed  tied to nothing in DE's game data: shown as "not confirmed in the game", never as a real thing
//   notJudged    a kind DE's data does not list (Operator/Drifter, Railjack, K-Drives), or no game data yet
// Input: the ability table (app/data/wiki/abilities.json: frames with type, id, partOf, bodies, _wiki; abilities with
// frame, id) and the catalogue rows (PantheonGameData.buildCatalogue: Warframes with their ability lists, and DE's
// Helminth abilities as rows of their own).
'use strict';

(function (global) {
  const JUDGED = ['Warframe', 'Archwing', 'Necramech'];   // what DE's game data lists as suits
  const WORDS = { released: 'in the game', part: 'part of something in the game', unconfirmed: 'not confirmed in the game', notJudged: 'not checked' };

  // Every game id the catalogue holds, and every ability id its Warframes list.
  function knownIds(rows) {
    const ids = new Set();
    for (const r of rows || []) {
      if (!r || !r.id) continue;
      ids.add(r.id);
      const abs = r.entry && Array.isArray(r.entry.abilities) ? r.entry.abilities : [];
      for (const a of abs) if (a && a.abilityUniqueName) ids.add(a.abilityUniqueName);
    }
    return ids;
  }

  function hintWords(h) {
    const out = [];
    if (h && h.hidden) out.push('the wiki keeps it out of its own lists');
    if (h && h.tba) out.push('its release is marked TBA');
    if (h && h.placeholder) out.push('the wiki has only placeholder text for it');
    return out;
  }

  // What DE's own patch notes say was released (owner 2026-11-23: "use update releases and hotfix patch notes to
  // confirm"). Read from PC update and hotfix posts only (announcements and Developer Workshops speak of what is
  // coming): a heading or line "New Warframe: Narin", and "Citrine Prime Access" for a Prime. A mere mention does not
  // count (the Stalker is named in fixes as an enemy). Returns Map(lower-case name -> { name, versions, kind, at,
  // postId, title, text }), the earliest post for each name.
  function evidence(posts) {
    const out = new Map();
    const add = (name, p, text) => {
      const n = String(name || '').replace(/[\s.!:]+$/, '').replace(/\s+/g, ' ').trim();
      if (!n || n.length > 40) return;
      const key = n.toLowerCase();
      const old = out.get(key);
      if (old && old.at <= (Number(p.publishedAt) || 0)) return;
      out.set(key, { name: n, versions: (p.versions || []).slice(), kind: p.kind, at: Number(p.publishedAt) || 0, postId: p.id, title: p.title, text: String(text).slice(0, 160) });
    };
    for (const p of posts || []) {
      if (!p || (p.source !== 'pc-notes' && p.source !== 'site-notes') || (p.kind !== 'update' && p.kind !== 'hotfix')) continue;   // the forum's or DE's site copy
      for (const b of p.blocks || []) {
        const x = b && typeof b.x === 'string' ? b.x : '';
        const m = /^\s*new warframe\s*:\s*(.+?)\s*$/i.exec(x);
        if (m) add(m[1], p, x);
        // "Purchase Citrine Prime Access" also gives "Citrine Prime": every ending of the capitalised words is kept,
        // and only one that names a frame is ever used.
        for (const pm of x.matchAll(/\b([A-Z][\w'’&-]*(?: (?:&|[A-Z][\w'’&-]*))*) Prime Access\b/g)) {
          const words = pm[1].split(' ');
          for (let k = 1; k <= Math.min(words.length, 4); k++) add(words.slice(-k).join(' ') + ' Prime', p, x);
        }
      }
    }
    return out;
  }
  function evidenceText(e) {
    const what = e.kind === 'hotfix' ? 'Hotfix' : 'Update';
    return 'named as released in DE\'s patch notes (' + what + (e.versions.length ? ' ' + e.versions.join(' + ') : '') + ': "' + e.text + '"); not yet in the game data on this PC';
  }

  // A frame's answer: { state, why, parent (the frame it is part of), bodies, notes (the patch-note evidence) }.
  // ev (optional): evidence(posts); a frame tied to nothing in DE's game data but named as released in the patch
  // notes is in the game (the game data on this PC can be older than the latest update).
  function frameState(table, name, ids, depth, ev) {
    const F = (table && table.frames) || {};
    const f = F[name];
    if (!ids || !ids.size) return { state: 'notJudged', why: 'no game data yet' };
    if (!f) return { state: 'unconfirmed', why: 'not in the ability table' };
    if (!JUDGED.includes(f.type)) return { state: 'notJudged', why: 'DE\'s game data does not list ' + (f.type || 'this kind') + 's' };
    if (f.id && ids.has(f.id)) return { state: 'released', why: 'in DE\'s game data', parent: f.partOf || null };
    if ((depth || 0) < 3 && Array.isArray(f.bodies) && f.bodies.length) {
      const bs = f.bodies.map(b => frameState(table, b, ids, (depth || 0) + 1, ev));
      if (bs.every(b => b.state === 'released')) return { state: 'released', why: 'played as ' + f.bodies.join(' and ') + ', which are in DE\'s game data', bodies: f.bodies.slice() };
    }
    if ((depth || 0) < 3 && f.partOf) {
      const p = frameState(table, f.partOf, ids, (depth || 0) + 1, ev);
      if (p.state === 'released') return { state: 'part', why: 'part of ' + f.partOf, parent: f.partOf };
    }
    const e = ev && ev.get ? ev.get(String(name).toLowerCase()) : null;
    if (e) return { state: 'released', why: evidenceText(e), notes: e };
    const why = hintWords(f._wiki);
    why.unshift(f.id ? 'its game id is not in DE\'s game data' : 'it has no game id');
    return { state: 'unconfirmed', why: why.join('; ') };
  }

  // An ability's answer: in DE's lists itself, else whatever its frame is (an ability of a released frame is a part).
  function abilityState(table, name, ids, ev) {
    const A = (table && table.abilities) || {}, F = (table && table.frames) || {};
    const a = A[name];
    if (!ids || !ids.size) return { state: 'notJudged', why: 'no game data yet' };
    if (!a) return { state: 'unconfirmed', why: 'not in the ability table' };
    if (a.id && ids.has(a.id)) return { state: 'released', why: 'in DE\'s game data' };
    if (a.frame && F[a.frame]) {
      const f = frameState(table, a.frame, ids, 0, ev);
      if (f.state === 'released' || f.state === 'part') return { state: 'part', why: 'an ability of ' + a.frame, parent: a.frame };
      return { state: f.state, why: f.state === 'notJudged' ? f.why : 'an ability of ' + a.frame + ', which is ' + WORDS[f.state] + ' (' + f.why + ')' };
    }
    if (a.frame === 'Helminth') return { state: 'unconfirmed', why: 'a Helminth ability DE\'s list does not hold' };
    return { state: 'notJudged', why: 'DE\'s game data does not list ' + (a.frame || 'its owner') + '\'s abilities' };
  }

  // The frames that are parts or bodies of a frame (Sevagoth -> Sevagoth's Shadow; Sirius & Orion -> its bodies).
  function partsOf(table, name) {
    return Object.entries((table && table.frames) || {}).filter(([, f]) => f.partOf === name).map(([n]) => n);
  }

  // Every frame and ability by answer, for the data review.
  // byNotes: frames that only the patch notes confirm (not yet in the game data on this PC).
  function summary(table, ids, ev) {
    const out = { frames: { released: [], part: [], unconfirmed: [], notJudged: [] }, abilities: { released: 0, part: 0, unconfirmed: [], notJudged: 0 }, byNotes: [] };
    for (const n of Object.keys((table && table.frames) || {})) {
      const s = frameState(table, n, ids, 0, ev);
      out.frames[s.state].push({ name: n, why: s.why, parent: s.parent || null });
      if (s.notes) out.byNotes.push({ name: n, why: s.why, notes: s.notes });
    }
    for (const n of Object.keys((table && table.abilities) || {})) {
      const s = abilityState(table, n, ids, ev);
      if (s.state === 'unconfirmed') out.abilities.unconfirmed.push({ name: n, why: s.why });
      else out.abilities[s.state]++;
    }
    return out;
  }

  const api = { knownIds, evidence, frameState, abilityState, partsOf, summary, JUDGED, WORDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRelease = api;
})(typeof window !== 'undefined' ? window : globalThis);
