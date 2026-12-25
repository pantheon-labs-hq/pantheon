// Tests for the Warframe tab's kept answers (2026-12-23, the redraw profile): plannerOwnedRank (app/js/planner-ui.js)
// and framePlannerCandidates (app/js/frame-planner-ui.js) are worked out once and kept, so each test changes what they
// are kept for (the account's list of mods, the index, the frame, owned-only) and checks the next call gives the new
// answer. The two functions are read from their files and run with their own account and made-up mods, so the page's
// globals are not touched.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  // The text from `from` up to (not taking) `to`.
  const cut = (src, from, to) => { const a = src.indexOf(from), b = src.indexOf(to, a + 1); return a >= 0 && b > a ? src.slice(a, b) : ''; };
  const load = () => {
    const owned = cut(read('/js/planner-ui.js'), 'let plannerOwnedRanks', '\n// What a weapon can take');
    const cands = cut(read('/js/frame-planner-ui.js'), 'let framePlannerCandidateMemo', '\n// What a Warframe\'s slots carry');
    if (!owned || !cands) return null;
    const fresh = { n: 0 };
    // A made-up slot rule: a mod's compatName says where it goes ('mod', 'exilus' or anything else for none).
    const W = { frameModSlot: m => { fresh.n++; return m.compatName; }, arcaneType: a => a.arcaneType };
    const C = { frameBaseOf: f => f };
    // eslint-disable-next-line no-new-func
    const api = new Function('PantheonWeapon', 'PantheonCodex', 'let account = null;\n' + owned + '\n' + cands +
      '\nreturn { use: a => { account = a; }, plannerOwnedRank, framePlannerCandidates };')(W, C);
    return { api, fresh };
  };
  const lvl = n => Array.from({ length: n + 1 }, () => ({}));
  const M = (id, compat, top) => ({ uniqueName: '/MadeUp/' + id, name: 'Made-up ' + id, compatName: compat, levelStats: lvl(top) });
  const index = extra => ({ mods: [M('Vigor', 'mod', 10), M('Reach', 'exilus', 5), M('Other', 'none', 5)].concat(extra || []),
    auras: [M('Aura', 'aura', 5)], arcanes: [Object.assign(M('Arcane', 'arcane', 5), { arcaneType: 'Warframe' })] });
  const acct = ranks => ({ mods: Object.entries(ranks).map(([id, r]) => ({ type: '/MadeUp/' + id, ranks: r })) });
  const rankIn = (c, id) => { const x = c.mods.concat(c.exilus, c.auras, c.arcanes).find(e => e.mod.uniqueName === '/MadeUp/' + id); return x ? x.rank : null; };

  T('owned ranks kept per account: the highest rank held (a rank held 0 times does not count, the first entry of a type counts); a new account (import, merge, switch, an EE.log reading: each builds a new one) gives its own ranks at once; no account, none', () => {
    const L = load(); if (!L) return 'not loaded';
    const A = L.api;
    A.use(acct({ Vigor: { 3: 1, 5: 0 }, Reach: { 0: 2 } }));
    const first = [A.plannerOwnedRank('/MadeUp/Vigor'), A.plannerOwnedRank('/MadeUp/Reach'), A.plannerOwnedRank('/MadeUp/Aura')];
    const two = acct({ Vigor: { 7: 1 } }); two.mods.push({ type: '/MadeUp/Vigor', ranks: { 10: 1 } });
    A.use(two);
    const second = A.plannerOwnedRank('/MadeUp/Vigor');
    A.use(null);
    const none = A.plannerOwnedRank('/MadeUp/Vigor');
    return JSON.stringify(first) === '[3,0,null]' && second === 7 && none === null ? true : JSON.stringify([first, second, none]);
  });

  T('frame candidates kept: worked out once for a frame and owned-only, then the next redraw gives the same lists; a new account, a new index (catalogue update, the account\'s mods or the wiki\'s tables), another frame or the other owned-only setting each give their own', () => {
    const L = load(); if (!L) return 'not loaded';
    const A = L.api, idx = index();
    A.use(acct({ Vigor: { 3: 1 }, Arcane: { 2: 1 } }));
    const a = A.framePlannerCandidates(idx, 'Madeupframe', true), n1 = L.fresh.n;
    const b = A.framePlannerCandidates(idx, 'Madeupframe', true), n2 = L.fresh.n;
    const ok1 = rankIn(a, 'Vigor') === 3 && rankIn(a, 'Arcane') === 2 && rankIn(a, 'Reach') === null && rankIn(b, 'Vigor') === 3 && n2 === n1;
    // a new account (an import, or the same account read again): its ranks at once
    A.use(acct({ Vigor: { 9: 1 }, Reach: { 1: 1 } }));
    const c = A.framePlannerCandidates(idx, 'Madeupframe', true);
    const ok2 = rankIn(c, 'Vigor') === 9 && rankIn(c, 'Reach') === 1 && rankIn(c, 'Arcane') === null && L.fresh.n > n2;
    // signed out: owned-only offers nothing
    A.use(null);
    const d = A.framePlannerCandidates(idx, 'Madeupframe', true);
    const ok3 = d.mods.length + d.exilus.length + d.auras.length + d.arcanes.length === 0;
    // everything: each at its top rank, with or without an account
    const e = A.framePlannerCandidates(idx, 'Madeupframe', false);
    const ok4 = rankIn(e, 'Vigor') === 10 && rankIn(e, 'Reach') === 5 && rankIn(e, 'Aura') === 5 && rankIn(e, 'Other') === null;
    // a new index (the catalogue updated: a new mod in it)
    const f = A.framePlannerCandidates(index([M('NewOne', 'mod', 3)]), 'Madeupframe', false);
    const ok5 = rankIn(f, 'NewOne') === 3 && rankIn(e, 'NewOne') === null;
    // another frame is worked out on its own
    const n3 = L.fresh.n; A.framePlannerCandidates(idx, 'Otherframe', false);
    const ok6 = L.fresh.n > n3;
    return ok1 && ok2 && ok3 && ok4 && ok5 && ok6 ? true : JSON.stringify([ok1, ok2, ok3, ok4, ok5, ok6]);
  });

  T('frame candidates kept: a caller that changes the lists it was given (a rank, an entry pushed or taken out) changes nothing the next redraw gets', () => {
    const L = load(); if (!L) return 'not loaded';
    const A = L.api, idx = index();
    A.use(null);
    const a = A.framePlannerCandidates(idx, 'Madeupframe', false);
    a.mods[0].rank = 0; a.mods.push({ mod: M('Stray', 'mod', 1), rank: 1 }); a.exilus.length = 0; a.auras.reverse();
    const b = A.framePlannerCandidates(idx, 'Madeupframe', false);
    return b.mods.length === 1 && b.mods[0].rank === 10 && b.exilus.length === 1 && b.auras.length === 1 ? true : JSON.stringify(b);
  });
})(window.PantheonTest);
