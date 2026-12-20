// Pantheon engine: names for things the game's lists do not name yet (s57, the owner: "get as close as possible to
// being able to identify all the new items as they're added to the game, even under their internal names ... intuit
// the new items based on how you've learned from existing examples"). Pure functions.
//
// It learns from the catalogue (every row is an internal path with DE's name for it):
//   - the kind of thing a path is, from the folders it sits in: for every folder, the kinds of the things in it; a
//     folder where one kind holds 80% or more of 3 or more things says that kind;
//   - DE's code words: a whole item's code ("Mummy" for Inaros, from /Lotus/Powersuits/Mummy/Mummy; "PrimeGram" for
//     Gram Prime) learned from the Warframes, weapons, companions, resources, gear and keys, which other things are
//     made from;
//   - word for word swaps per folder ("Helmet" is "Neuroptics" in the Warframe blueprints, "TierB" is "MK II" in the
//     Railjack guns), kept where 3 or more things agree, 80% or more of the time.
// A new path is read as its last part split into words, internal noise dropped ("Tn", "Weapon", "PowerSuit"), the
// longest known codes replaced first, then the folder's word swaps, a leading "Prime" put after the thing it is.
//
// How good it is (measured 2026-12-04 on DE's Public Export, 16,212 named things, a fifth hidden and guessed with the
// rest known): the kind is right 85% of the time (97% where it gives one); the exact name for about two thirds of
// blueprints, Prime and Warframe names, a third of weapons, and almost none of mods, arcanes and cosmetics, whose
// names have nothing to do with their codes. So a guess is always shown as a guess.
'use strict';

(function (global) {
  const NOISE = new Set(['Weapon', 'Power', 'Suit', 'Item', 'Mod', 'Store', 'Player', 'Tn', 'Tenno', 'Grn', 'Crp', 'Inf', 'Lotus']);
  // The kinds other things are built from: their codes are learned as whole items.
  const BASE_CATEGORIES = new Set(['Warframe', 'Archwing', 'Necramech', 'Primary', 'Secondary', 'Melee', 'Arch-gun', 'Arch-melee', 'Amp',
    'Companion weapon', 'Companion', 'Resource', 'Component', 'Gear', 'Quest or key', 'Special']);
  const plain = id => PantheonCodex.idOf(id);   // (index plan step 4b: the one plain id)
  const camel = s => String(s || '').match(/[A-Z]+(?=[A-Z][a-z]|\d|$)|[A-Z]?[a-z]+|[A-Z]+|\d+/g) || [];
  const tokens = id => camel(plain(id).split('/').pop()).filter(t => !NOISE.has(t));
  const words = name => String(name || '').match(/[A-Za-z0-9'&\-]+/g) || [];
  const folders = id => { const p = plain(id).split('/'), out = []; for (let k = p.length - 1; k >= 2; k--) out.push(p.slice(0, k).join('/')); return out; };   // deepest first
  const top = counter => { let best = null, n = 0, all = 0; for (const [k, v] of counter) { all += v; if (v > n) { best = k; n = v; } } return { best, n, all }; };
  const bump = (map, key, val) => { let c = map.get(key); if (!c) map.set(key, c = new Map()); c.set(val, (c.get(val) || 0) + 1); };

  // rows: the catalogue ({ id, name, category }). Returns the model.
  function learn(rows) {
    const kinds = new Map(), whole = new Map(), swaps = new Map(), known = new Map(), byTail = new Map(), phrases = new Map(), eras = new Map();
    for (const r of rows || []) {
      if (!r || !r.id || !r.name || r.list === 'unlisted') continue;
      const id = plain(r.id);
      // A relic's era by the number after T ("T4VoidProjection..." is Axi), from the relics already named.
      { const m = /\/T(\d)VoidProjection[^/]*$/.exec(id); if (m && r.category === 'Relic') bump(eras, m[1], words(r.name)[0]); }
      known.set(id, r.name); if (!byTail.has(id.split('/').pop())) byTail.set(id.split('/').pop(), r.name);
      for (const f of folders(id)) bump(kinds, f, r.category || '');
      const t = tokens(id), w = words(r.name);
      if (!t.length) continue;
      let tt = t.filter(x => x !== 'Blueprint'), ww = w.filter(x => x !== 'Blueprint');
      if (tt[0] === 'Prime') tt = tt.slice(1).concat('Prime');
      if (BASE_CATEGORIES.has(r.category)) {
        bump(whole, tt.join(' '), ww.join(' '));
        if (tt.includes('Prime') && ww.includes('Prime')) bump(whole, tt.filter(x => x !== 'Prime').join(' '), ww.filter(x => x !== 'Prime').join(' '));
        const p = id.split('/');
        if (p[2] === 'Powersuits' && p.length > 4 && p[3] === p[4]) { bump(whole, p[3], ww.join(' ')); bump(whole, p[3], ww.join(' ')); }
      }
      // The middle of a code against the middle of its name, once the words both share at the start and end are
      // set aside ("ZektiAutoCannonTierC" and "Zetki Apoc Mk III" share none at the end, "VoltPrimeHelmet" and
      // "Volt Prime Neuroptics" share "Volt Prime" at the start): a phrase swap for the folder.
      { let i = 0, j = 0; const x = t, y = w;
        while (i < x.length && j < y.length && x[i].toLowerCase() === y[j].toLowerCase()) { i++; j++; }
        let e = x.length, g = y.length;
        while (e > i && g > j && x[e - 1].toLowerCase() === y[g - 1].toLowerCase()) { e--; g--; }
        if (e - i >= 2 && e - i <= 4 && g > j) for (const f of folders(id).slice(0, 2)) bump(phrases, f + '|' + x.slice(i, e).join(' '), y.slice(j, g).join(' ')); }
      const a = t.filter(x => x !== 'Prime'), b = w.filter(x => x !== 'Prime');
      if (a.length === b.length) for (const f of folders(id).slice(0, 2)) { let m = swaps.get(f); if (!m) swaps.set(f, m = new Map()); a.forEach((x, i) => bump(m, x, x.toLowerCase() === b[i].toLowerCase() ? x : b[i])); }
    }
    const kindOf = new Map();
    for (const [f, c] of kinds) { const t = top(c); if (t.all >= 3 && t.n / t.all >= 0.8) kindOf.set(f, t.best); }
    const codes = new Map();
    for (const [k, c] of whole) { const t = top(c); if (t.n / t.all >= 0.7) codes.set(k, t.best); }
    const phraseOf = new Map();
    for (const [k, c] of phrases) { const t = top(c); if (t.n >= 2 && t.n / t.all >= 0.8) phraseOf.set(k, t.best); }
    const swapOf = new Map();
    for (const [f, m] of swaps) {
      const out = new Map();
      for (const [x, c] of m) { const t = top(c); if (t.best !== x && t.n >= 3 && t.n / t.all >= 0.8) out.set(x, t.best); }
      if (out.size) swapOf.set(f, out);
    }
    const eraOf = new Map(); for (const [k, c] of eras) eraOf.set(k, top(c).best);
    return { kindOf, codes, swapOf, phraseOf, eraOf, known, byTail, longest: Math.max(1, ...[...codes.keys()].map(k => k.split(' ').length)) };
  }

  // The kind of thing a path is, by its folders; null when no folder is sure.
  function kind(model, id) {
    for (const f of folders(id)) if (model.kindOf.has(f)) return model.kindOf.get(f);
    return null;
  }

  // A guess for a path the catalogue does not name. Returns { name, kind, sure, from } or null for a known path:
  //   sure: 'likely' when every word came from a learned code or swap (or the path is a blueprint of a known thing),
  //         'rough' when some words are the code's own;
  //   from: what it was made from, in words ("Gram", "Helmet = Neuroptics").
  function guess(model, id) {
    const p = plain(id);
    if (!model || !p || model.known.has(p)) return null;
    const k = kind(model, p);
    // A blueprint of a known thing: that thing's name.
    const tail = p.split('/').pop();
    if (/Blueprint$/.test(tail)) {
      const made = model.byTail.get(tail.replace(/Blueprint$/, ''));
      if (made) return { name: made + ' Blueprint', kind: k || 'Blueprint', sure: 'likely', from: [made] };
    }
    // A relic: its era and what it holds; its letter and number ("A19") are not in the code. The refinement is the
    // ending: Bronze Intact, Silver Exceptional, Gold Flawless, Platinum Radiant (wiki, Void Relic).
    const relic = /^T(\d)VoidProjection(.*?)(Bronze|Silver|Gold|Platinum)$/.exec(tail);
    if (relic && model.eraOf.has(relic[1])) {
      const ref = { Bronze: 'Intact', Silver: 'Exceptional', Gold: 'Flawless', Platinum: 'Radiant' }[relic[3]];
      return { name: model.eraOf.get(relic[1]) + ' relic (' + (camel(relic[2]).join(' ') || 'unknown set') + ')' + (ref !== 'Intact' ? ', ' + ref : ''), kind: 'Relic', sure: 'rough', from: ['T' + relic[1] + ' = ' + model.eraOf.get(relic[1])] };
    }
    let t = tokens(p);
    const leadPrime = t[0] === 'Prime';
    if (leadPrime) t = t.slice(1);
    const fs = folders(p).slice(0, 2), swap = x => { for (const f of fs) { const m = model.swapOf.get(f); if (m && m.has(x)) return m.get(x); } return null; };
    const chunks = [], from = [];
    let unknown = 0;
    for (let i = 0; i < t.length;) {
      let hit = false;
      for (let L = Math.min(Math.max(model.longest, 4), t.length - i); L >= 1 && !hit; L--) {
        const key = t.slice(i, i + L).join(' ');
        const ph = L >= 2 ? fs.map(f => model.phraseOf.get(f + '|' + key)).find(Boolean) : null;
        if (ph) { chunks.push(ph); from.push(key.replace(/ /g, '') + ' = ' + ph); i += L; hit = true; break; }
        if (model.codes.has(key) && !(L === 1 && swap(t[i]))) {
          const v = model.codes.get(key); chunks.push(v); if (v !== key) from.push(key.replace(/ /g, '') + ' = ' + v); i += L; hit = true;
        }
      }
      if (hit) continue;
      const s = swap(t[i]);
      if (s) { chunks.push(s); from.push(t[i] + ' = ' + s); } else { chunks.push(t[i]); if (!/^(Blueprint|Prime|\d+)$/.test(t[i])) unknown++; }
      i++;
    }
    if (leadPrime) chunks.splice(chunks.length ? 1 : 0, 0, 'Prime');
    const name = chunks.join(' ').replace(/\s+/g, ' ').trim();
    if (!name) return null;
    return { name, kind: k, sure: unknown === 0 && from.length ? 'likely' : 'rough', from };
  }

  // How well the model does on things it knows: hides every fifth row (by position), learns from the rest, and
  // guesses those. Returns { tried, exact, kindRight, byCategory: { cat: { tried, exact } } }.
  function selfTest(rows) {
    const list = (rows || []).filter(r => r && r.id && r.name && r.list !== 'unlisted');
    const hidden = list.filter((r, i) => i % 5 === 0 && !BASE_CATEGORIES.has(r.category)), keep = list.filter(r => !hidden.includes(r));
    const model = learn(keep), byCategory = {};
    let exact = 0, kindRight = 0;
    for (const r of hidden) {
      const g = guess(model, r.id) || { name: '', kind: null };
      const ok = g.name.toLowerCase() === String(r.name).toLowerCase();
      exact += ok ? 1 : 0; kindRight += g.kind === r.category ? 1 : 0;
      const c = byCategory[r.category] || (byCategory[r.category] = { tried: 0, exact: 0 }); c.tried++; c.exact += ok ? 1 : 0;
    }
    return { tried: hidden.length, exact, kindRight, byCategory };
  }

  // What an account holds that nothing names: every entry of the inventory's lists whose ItemType isKnown() does not
  // name, with its guess. Returns [{ id, list (the inventory list it is in), count, guess }], the most held first.
  function unnamed(model, inventory, isKnown) {
    const seen = new Map();
    for (const [list, v] of Object.entries(inventory || {})) {
      if (!Array.isArray(v)) continue;
      for (const e of v) {
        const id = e && typeof e.ItemType === 'string' ? e.ItemType : null;
        if (!id || !/^\/Lotus\//.test(id) || (isKnown && isKnown(id))) continue;
        const key = plain(id), n = Number(e.ItemCount) > 0 ? Number(e.ItemCount) : 1;
        const s = seen.get(key);
        if (s) s.count += n; else seen.set(key, { id: key, list, count: n, guess: guess(model, key) });
      }
    }
    return [...seen.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  }

  const api = { learn, kind, guess, selfTest, unnamed, tokens };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonNamer = api;
})(typeof window !== 'undefined' ? window : globalThis);
