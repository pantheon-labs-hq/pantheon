// Pantheon engine: the one index of things that give mastery, and its saved views (index plan step 7, 2026-12-19).
// Lugh's "what's left" and any other list of "what do I have, what is missing" are views of this one index: a kind
// (from the one kind tree, engine/kinds.js) plus a state (from the one owned and mastered rules, engine/progress.js).
// Pure functions, no file or network access.
//
// build(catalogue, account, { recipes }) -> [{ id, name, category, top, sub, masteryReq, states }]
//   one entry for each thing that gives mastery (PantheonProgress.masterable), its states as PantheonProgress.statesOf
//   gives them, plus buildable: not owned, and the account holds a blueprint that makes it (recipes: ExportRecipes).
// VIEWS: the saved views, each { id, label, about, has: [states it must have], not: [states it must not have] }.
// view(index, { view, sub }) -> the entries of one view, under one kind of the tree (sub: its id; none: every kind),
//   by name. counts(index, sub) -> { <view id>: n }.
// Total: no catalogue, no account or broken entries give an empty index or empty views, never an exception.
'use strict';

(function (global) {
  const VIEWS = [
    { id: 'missing', label: 'Still to get', about: 'Not owned and not mastered', has: ['notOwned'], not: ['mastered'] },
    { id: 'buildable', label: 'Can build now', about: 'Not owned, and you hold its blueprint', has: ['notOwned', 'buildable'], not: ['mastered'] },
    { id: 'levelling', label: 'Still levelling', about: 'Owned, not mastered yet', has: ['owned'], not: ['mastered'] },
    { id: 'owned', label: 'Owned', about: 'Everything you have now', has: ['owned'], not: [] },
    { id: 'mastered', label: 'Mastered', about: 'Mastered, owned or not', has: ['mastered'], not: [] },
    { id: 'all', label: 'Everything', about: 'Every thing that gives mastery', has: [], not: [] }
  ];
  const VIEW_BY_ID = new Map(VIEWS.map(v => [v.id, v]));

  // (2026-12-20, Muninn and Lugh speed pass) The index, kept per catalogue, account and recipe list: each is made anew
  // when its data changes (a game data build, a reading or import of the account), never changed in place, so a change
  // misses on its own. Lugh asked for it on every draw and every view button. The index is shared: read it, don't
  // change it (lughViewSection copies an entry's states before adding to them).
  const KEPT = new WeakMap(), NONE = {};
  function build(catalogue, account, opts) {
    const P = global.PantheonProgress;
    if (!P || !Array.isArray(catalogue)) return [];
    const recipes = opts && Array.isArray(opts.recipes) ? opts.recipes : NONE, aKey = account && typeof account === 'object' ? account : NONE;
    let byAccount = KEPT.get(catalogue); if (!byAccount) KEPT.set(catalogue, byAccount = new WeakMap());
    let byRecipes = byAccount.get(aKey); if (!byRecipes) byAccount.set(aKey, byRecipes = new WeakMap());
    let index = byRecipes.get(recipes);
    if (!index) byRecipes.set(recipes, index = buildNow(catalogue, account, opts));
    return index;
  }
  function buildNow(catalogue, account, opts) {
    const P = global.PantheonProgress, K = global.PantheonKinds, C = global.PantheonCodex;
    const key = id => (C && C.idOf ? C.idOf(id) : String(id || ''));
    // What each thing is made from: result id -> the blueprint ids that make it.
    const makers = new Map();
    for (const r of (opts && Array.isArray(opts.recipes) ? opts.recipes : [])) {
      if (!r || !r.uniqueName || !r.resultType) continue;
      const k = key(r.resultType);
      if (!makers.has(k)) makers.set(k, []);
      makers.get(k).push(r.uniqueName);
    }
    const out = [];
    // The rows that give mastery, each once (PantheonProgress.masterableRows, kept per catalogue).
    const rows = P.masterableRows(catalogue);
    for (const { row, kind } of rows) {
      const category = kind;
      const place = K ? K.of({ category, id: row.id }) : { top: 'equipment', sub: null };
      let states = {};
      try { states = Object.assign({}, account ? P.statesOf(account, row.id, row) : { notOwned: true }); } catch (e) { states = { notOwned: true }; }
      if (account && states.notOwned && (makers.get(key(row.id)) || []).some(bp => P.isOwned(account, bp))) states.buildable = true;
      out.push({ id: row.id, name: String(row.name), category, top: place.top, sub: place.sub, masteryReq: Number(row.entry && row.entry.masteryReq) || 0, states });
    }
    return out;
  }

  function matches(entry, view) {
    const s = (entry && entry.states) || {};
    return view.has.every(k => !!s[k]) && view.not.every(k => !s[k]);
  }
  function view(index, o) {
    const v = VIEW_BY_ID.get(o && o.view) || VIEW_BY_ID.get('missing'), sub = o && o.sub;
    return (Array.isArray(index) ? index : []).filter(e => e && (!sub || e.sub === sub || e.category === sub) && matches(e, v))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  function counts(index, sub) {
    const out = {};
    for (const v of VIEWS) out[v.id] = view(index, { view: v.id, sub }).length;
    return out;
  }
  // The kinds of the tree the index holds things of, in the tree's order: [{ id, label, n }].
  function kinds(index) {
    const K = global.PantheonKinds, n = new Map();
    for (const e of Array.isArray(index) ? index : []) if (e && e.sub) n.set(e.sub, (n.get(e.sub) || 0) + 1);
    const order = K ? [].concat.apply([], K.TREE.map(t => (t.subs || []).map(s => s.id))) : [...n.keys()];
    return order.filter(id => n.has(id)).map(id => ({ id, label: K ? K.subLabel(id) : id, n: n.get(id) }));
  }

  const api = { VIEWS, build, view, counts, kinds, matches };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonIndex = api;
})(typeof window !== 'undefined' ? window : globalThis);
