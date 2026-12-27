// Tests for the one index and its saved views (app/js/engine/index-views.js), over a made-up catalogue and account.
'use strict';

(function (T) {
  const I = window.PantheonIndex;
  const row = (id, name, category, extra) => ({ id: '/Lotus/Test/' + id, name, category, file: 'ExportWeapons', entry: Object.assign({ name, slot: 1 }, extra || {}) });
  const catalogue = [row('Gun', 'Gun', 'Primary'), row('Bow', 'Bow', 'Primary', { masteryReq: 9 }), row('Pistol', 'Pistol', 'Secondary'), row('Blade', 'Blade', 'Melee'),
    { id: '/Lotus/Test/Frame', name: 'Frame', category: 'Warframe', entry: { name: 'Frame' } }, row('Gun', 'Gun again', 'Primary'),
    { id: '/Lotus/Test/Ore', name: 'Ore', category: 'Resource', entry: {} }, null, { id: 5 }];
  const recipes = [{ uniqueName: '/Lotus/Test/BladeBlueprint', resultType: '/Lotus/Test/Blade' }, { uniqueName: '/Lotus/Test/PistolBlueprint', resultType: '/Lotus/Test/Pistol' }, null];
  const account = { summary: { mr: 4 },
    arsenal: [{ type: '/Lotus/Test/Gun', source: 'LongGuns', rank: 30, maxRank: 30, mastered: true }, { type: '/Lotus/Test/Frame', source: 'Suits', rank: 10, maxRank: 30, mastered: false }],
    blueprints: [{ type: '/Lotus/StoreItems/Test/BladeBlueprint', count: 1 }], progress: { xp: [{ type: '/Lotus/Test/Gun', xp: 450000 }] } };

  T('Index: one entry for each thing that gives mastery, by the kind tree, with the owned and mastered states and "can build" when you hold its blueprint', () => {
    const idx = I.build(catalogue, account, { recipes }), by = n => idx.find(e => e.name === n) || {};
    return idx.length === 5 && !idx.some(e => e.name === 'Ore' || e.name === 'Gun again') && by('Gun').sub === 'primary' && by('Frame').sub === 'warframes' &&
      by('Gun').states.owned && by('Gun').states.mastered && by('Frame').states.levelling && by('Blade').states.buildable && !by('Pistol').states.buildable &&
      by('Bow').masteryReq === 9 && by('Bow').states.mrLocked === 9;
  });

  T('Index: a pet at its top rank that gave no mastery XP (never gilded) is still to master, as the mastery count says; a K-Drive goes by its own rank', () => {
    const pet = { id: '/Lotus/Test/Pet', name: 'Pet', category: 'Companion', entry: { name: 'Pet' } }, cat = catalogue.concat([pet]);
    const copy = { type: pet.id, source: 'KubrowPets', rank: 30, maxRank: 30, mastered: true, xp: 2000000 };
    const acc = Object.assign({}, account, { arsenal: account.arsenal.concat([copy]) }), gilded = Object.assign({}, acc, { progress: { xp: account.progress.xp.concat([{ type: pet.id, xp: 900000 }]) } });
    const state = a => I.build(cat, a, { recipes }).find(e => e.name === 'Pet').states, count = a => window.PantheonProgress.mastery(cat, a).mastered, listed = a => I.counts(I.build(cat, a, { recipes })).mastered;
    return !state(acc).mastered && state(acc).levelling && state(gilded).mastered && count(acc) === listed(acc) && count(gilded) === listed(gilded) && count(gilded) === count(acc) + 1;
  });

  T('Index views: still to get, can build now, still levelling, owned, mastered and everything, under one kind or all of them', () => {
    const idx = I.build(catalogue, account, { recipes }), names = (view, sub) => I.view(idx, { view, sub }).map(e => e.name).join();
    const c = I.counts(idx), cp = I.counts(idx, 'primary');
    return names('missing') === 'Blade,Bow,Pistol' && names('buildable') === 'Blade' && names('levelling') === 'Frame' && names('owned') === 'Frame,Gun' && names('mastered') === 'Gun' &&
      names('all') === 'Blade,Bow,Frame,Gun,Pistol' && names('missing', 'primary') === 'Bow' && names('nonsense') === names('missing') &&
      c.missing === 3 && c.all === 5 && cp.all === 2 && cp.owned === 1 && I.kinds(idx).map(k => k.id).join() === 'warframes,primary,secondary,melee' &&
      I.VIEWS.every(v => typeof v.label === 'string' && Array.isArray(v.has) && Array.isArray(v.not));
  });

  T('Index: no account is every thing not owned (and nothing to build); no catalogue or broken input is an empty index, not an error', () => {
    const idx = I.build(catalogue, null, { recipes });
    return idx.length === 5 && idx.every(e => e.states.notOwned && !e.states.buildable) && I.build(null, account).length === 0 && I.build('x', account).length === 0 &&
      I.view(null, { view: 'owned' }).length === 0 && I.view([null, { states: null, name: 'x' }], { view: 'all' }).length === 1 && I.counts(undefined).all === 0 && I.kinds(null).length === 0;
  });
  // (2026-12-20, Muninn and Lugh speed pass) Kept per catalogue, account and recipe list: the same index asked again, a
  // fresh one for a new reading of the account or another recipe list.
  T('Index: kept per catalogue, account and recipes; a new account or recipe list gives a fresh index', () => {
    const acc = JSON.parse(JSON.stringify(account)), first = I.build(catalogue, acc, { recipes }), again = I.build(catalogue, acc, { recipes });
    const more = JSON.parse(JSON.stringify(account)); more.arsenal.push({ type: '/Lotus/Test/Pistol', source: 'Pistols', rank: 3, maxRank: 30, mastered: false });
    const after = I.build(catalogue, more, { recipes }), by = (idx, n) => idx.find(e => e.name === n) || { states: {} };
    const noRecipes = I.build(catalogue, acc, { recipes: [] });
    const ok = first === again && after !== first && !by(first, 'Pistol').states.owned && by(after, 'Pistol').states.owned && by(first, 'Blade').states.buildable &&
      noRecipes !== first && !by(noRecipes, 'Blade').states.buildable && I.build(catalogue, null, { recipes }) === I.build(catalogue, undefined, { recipes });
    if (ok) return true;
    throw new Error(JSON.stringify({ same: first === again, fresh: after !== first, pistol: by(after, 'Pistol').states }));
  });
})(window.PantheonTest);
