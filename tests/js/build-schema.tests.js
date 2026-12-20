// Tests for the one build shape (engine/build-schema.js, data app/data/build-schema.json). The cases are made up and
// shared with the suite's helper check (tests/fixtures/builds/same-input.js).
'use strict';

(function (T) {
  const S = window.PantheonBuildSchema, C = window.PantheonBuildCases;
  T('Build schema: the good made-up build keeps its mods in game order, slots, polarities, Valence and riven', () => {
    const b = S.clean(C.good);
    return b.weapon === C.good.weapon && b.mods.length === 8 && b.mods[0].id === C.good.mods[0].id && b.mods[0].rank === 10 && b.mods[1] === null && b.mods[7].rank === 5 &&
      b.exilus.rank === 2 && b.arcane.rank === 5 && b.stance === null && b.valence.element === 'Heat' && b.valence.percent === 40 &&
      b.polarities.mods.join() === 'AP_ATTACK,,AP_TACTIC,,,,,AP_UMBRA' && b.polarities.exilus === 'AP_TACTIC' &&
      b.riven.rank === 8 && b.riven.polarity === 'AP_POWER' && b.riven.stats.length === 2 && b.riven.stats[1].curse === true && b.riven.stats[1].roll === null && !('id' in b);
  });
  T('Build schema: the bad one is brought into range (rank 30 at most, eight mods, no Fusion polarity, no Puncture Valence, no markup in the name)', () => {
    const b = S.clean(C.bad);
    return b.mods.length === 8 && b.mods[0].rank === 30 && b.polarities.mods[0] === '' && b.valence.element === '' && b.valence.percent === 0 && b.name === 'Made-up  bad  build';
  });
  T('Build schema: the limits are build-schema.json\'s, and a loadout cleans builds with it', () =>
    S.LIMITS.modSlots === 8 && S.LIMITS.rank[1] === 30 && S.VERSION === 1 && window.PantheonLoadout.cleanBuild(C.good).riven.rank === 8 &&
    S.clean({ weapon: 'not a path' }) === null && S.clean({ kind: 'companion', item: '/Lotus/Types/Sentinels/MadeUp', mods: [] }).mods.length === 12 &&
    S.polarity('AP_ANY') === 'AP_ANY' && S.polarity('AP_UNIVERSAL') === '' && S.polarity('ap_attack') === 'AP_ATTACK' && S.polarity('madurai') === '' && S.polarity('AP_FUSION') === '');
  T('Build schema: what pasted text becomes passes the schema unchanged (an adapter converts at its edge)', () => {
    const I = window.PantheonImportText;
    if (!I) return true;
    const items = [{ id: '/Lotus/Weapons/Tenno/Rifle/MadeUpRifle', name: 'Madeup Rifle', kind: 'W' }], mods = [{ id: '/Lotus/Upgrades/Mods/Rifle/MadeUpModA', name: 'Madeup Serration' }];
    const p = I.parse('Madeup Rifle\nMadurai Madeup Serration r10', { items, mods, arcanes: [] });
    if (!p.ok) return 'parse: ' + p.error;
    const out = I.toBuild(p, () => 'mod', () => 10, 'x1', 'From text').build, c = S.clean(out);
    return c.mods[0].id === mods[0].id && c.mods[0].rank === 10 && JSON.stringify(c.mods) === JSON.stringify(out.mods) && c.polarities.mods[0] === (out.polarities ? out.polarities.mods[0] : '');
  });
})(window.PantheonTest);
