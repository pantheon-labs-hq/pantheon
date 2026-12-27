// Tests for how well a Riven's stats suit its weapon (app/js/engine/riven-suit.js, app/js/riven-suit-page.js): made-up
// weapons whose damage is a plain product, so the right answer is known. No account, no game data.
'use strict';

(function (T) {
  const S = window.PantheonRivenSuit;
  if (!S || !window.PantheonScreenReadData) return;
  const entries = window.PantheonScreenReadData.types.LotusRifleRandomModRare, R = window.PantheonRiven;
  const run = g => { let s; do { s = g.next(); } while (!s.done); return s.value; };
  // Damage: each of these stats multiplies it by (1 + weight x value); every other stat does nothing.
  const weights = { WeaponCritDamageMod: 1, WeaponFireIterationsMod: 0.9, WeaponDamageAmountMod: 0.3, WeaponViralDamageMod: 3, WeaponFactionDamageGrineer: 9 };
  const score = w => stats => 1000 * stats.reduce((t, s) => t * Math.max(0.01, 1 + (w[s.tag] || 0) * s.value), 1);
  const riven = tags => tags.map(t => ({ tag: t.replace('-', ''), label: t.replace('-', ''), curse: t[0] === '-' }));
  const best = (spliced, w) => run(S.best({ entries, score: score(w || weights), spliced }));
  const judge = (tags, spliced) => S.judge({ stats: riven(tags), entries, score: score(weights), best: best(spliced) });

  T('Riven suits: the best stats are found; a spliced one only for a spliced Riven; damage to one faction is never among them', () =>
    best(false).tags.slice().sort().join() === 'WeaponCritDamageMod,WeaponDamageAmountMod,WeaponFireIterationsMod' && best(true).tags.includes('WeaponViralDamageMod') && !best(true).tags.includes('WeaponFactionDamageGrineer') && best(true).gain > best(false).gain);

  T('Riven suits: the best stats with a harmless curse are 100, stats that add no damage 0, two of the three in between, and a curse on damage costs marks', () => {
    const top = judge(['WeaponCritDamageMod', 'WeaponFireIterationsMod', 'WeaponDamageAmountMod', '-WeaponZoomFovMod']), none = judge(['WeaponZoomFovMod', 'WeaponAmmoMaxMod', 'WeaponRecoilReductionMod']);
    const two = judge(['WeaponCritDamageMod', 'WeaponFireIterationsMod', 'WeaponAmmoMaxMod', '-WeaponZoomFovMod']), hurt = judge(['WeaponCritDamageMod', 'WeaponFireIterationsMod', 'WeaponAmmoMaxMod', '-WeaponDamageAmountMod']);
    return top.mark === 100 && none.mark === 0 && two.mark > 50 && two.mark < 100 && hurt.mark < two.mark && hurt.stats[3].adds < 0 && two.stats[3].adds === 0 && two.stats[2].adds === 0 && two.stats[0].adds > two.stats[2].adds;
  });

  T('Riven suits: a stat that depends on the enemy is left out and said, a stat the weapon can\'t have gives no answer, and a weapon nothing helps gives no mark', () => {
    const f = judge(['WeaponCritDamageMod', 'WeaponFactionDamageGrineer', 'WeaponWeakpointDamage']), flat = { entries, score: score({}), best: best(false, {}) };
    return f.stats[1].apart === 'faction' && f.stats[2].apart === 'weak' && f.stats[1].adds === null && f.mark > 0 && judge(['WeaponCritDamageMod', 'NotAStat']) === null && S.judge(Object.assign({ stats: riven(['WeaponCritDamageMod', 'WeaponZoomFovMod']) }, flat)).mark === null;
  });

  T('Riven suits: the plain builds take the mods that add most, never two that exclude each other, and leave out builds far behind', () => {
    const mod = (name, v, el) => ({ mod: { uniqueName: name, name, v, el: el || '' }, rank: 0 });
    const mods = [mod('a', 0.5), mod('b', 0.4), mod('b2', 0.45), mod('c', 0.1), mod('cold', 0.2, 'Cold'), mod('tox', 0.2, 'Toxin'), mod('none', 0)];
    const dmg = b => b.mods.filter(Boolean).reduce((t, c) => t * (1 + c.mod.v), 1);
    const l = run(S.builds({ build: { mods: [] }, mods, arcanes: [], slots: 4, elementOf: c => c.mod.el, conflicts: m => (m.some(x => x.name === 'b') && m.some(x => x.name === 'b2') ? ['no'] : []), score: dmg }));
    const names = b => b.mods.filter(Boolean).map(c => c.mod.name).sort().join();
    return names(l[0]) === 'a,b2,cold,tox' && l.every(b => !/b,b2/.test(names(b)) && !/none/.test(names(b))) && new Set(l.map(names)).size === l.length;
  });

  T('Riven suits: a wrong early choice of mod is changed for a better one, and the best build is also there with room for a Riven\'s own element', () => {
    const mod = (name, v, el) => ({ mod: { uniqueName: name, name, v, el: el || '' }, rank: 0 });
    // (alone "early" is best; beside "pair" its place belongs to "late")
    const mods = [mod('early', 0.5), mod('pair', 0.4), mod('late', 0.1), mod('heat', 0.6, 'Heat'), mod('spare', 0.05)];
    const dmg = b => { const l = b.mods.filter(Boolean).map(c => c.mod), n = l.map(x => x.name); return l.reduce((t, m) => t * (1 + m.v), 1) * (n.includes('pair') && n.includes('late') ? 2 : 1); };
    const o = { mods, conflicts: () => [], score: dmg }, better = run(S.improve(o, { mods: [mods[0], mods[1], null] }));
    const l = run(S.builds(Object.assign({}, o, { build: { mods: [] }, arcanes: [], slots: 3, elementOf: c => c.mod.el })));
    const names = b => b.mods.filter(Boolean).map(c => c.mod.name).sort().join();
    return names(better) === 'late,pair' && names(l[0]) === 'heat,late,pair' && l.some(b => names(b) === 'early,late,pair');
  });

  T('Riven suits: the kinds of status counted are those a build keeps up: a sure one counts whole, a rare one hardly, one it never causes not at all', () => {
    const rules = { Heat: { duration: 6 }, Slash: { duration: 6 }, Cold: { duration: 6 } };
    const part = { multishot: 2, fireRate: 5, statusChance: 0.5, statusWeights: { Heat: 0.999, Slash: 0.001, Cold: 0 } };
    const n = S.kindsUp([part], rules), none = S.kindsUp([Object.assign({}, part, { statusChance: 0 })], rules), forced = S.kindsUp([Object.assign({}, part, { statusChance: 0, forcedProcs: { Slash: 1 } })], rules);
    return n > 1 && n < 1.05 && none === 0 && forced > 0.99 && forced <= 1;
  });

  T('Riven suits page: the mark and what each stat does in plain words, for a spliced Riven too; nothing for a reading not sure yet', () => {
    if (typeof rivenSuitText !== 'function') return false;
    const j = { mark: 62, weapon: 'Madeup Rifle', letter: 'B', spliced: true, best: ['Viral', 'Critical Damage', 'Damage'], stats: [{ label: 'Critical Damage', adds: 0.58 }, { label: 'Zoom', adds: 0 }, { label: 'Damage to Infested', apart: 'faction', adds: null }, { label: 'Weapon Recoil', curse: true, adds: 0 }] };
    const t = rivenSuitText(j).textContent, u = rivenSuitText(Object.assign({}, j, { letter: '', mark: null })).textContent;
    return /62 of 100, well\./.test(t) && /Critical Damage \+58%\./.test(t) && /No damage from Zoom, so it counts for nothing/.test(t) && /Weapon Recoil curse costs no damage/.test(t) && /depends on what you shoot: Damage to Infested/.test(t) && /your config B/.test(t) && /nothing to compare/.test(u)
      && !/undefined|null|NaN/.test(t + u) && rivenSuitLine({ sure: false, read: { weapon: 'x', stats: [1] } }) === null;
  });
})(window.PantheonTest);
