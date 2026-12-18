// Tests for mod capacity and slot polarities (engine/capacity.js). The whole-build cases use the drains the game
// showed on upgrade-screen snapshots; mod names and base drains are DE's.
'use strict';

(function (T) {
  const C = window.PantheonCapacity;
  const mod = (baseDrain, polarity) => ({ baseDrain, polarity });

  T('Capacity: a mod drains its base plus its rank; half (rounded up) in a matching slot; a quarter more in another polarity', () =>
    C.drain(mod(4, 'AP_ATTACK'), 10, '').drain === 14 && C.drain(mod(4, 'AP_ATTACK'), 10, 'AP_ATTACK').drain === 7 &&
    C.drain(mod(6, 'AP_TACTIC'), 5, 'AP_TACTIC').drain === 6 && C.drain(mod(4, 'AP_ATTACK'), 10, 'AP_DEFENSE').drain === 18 &&
    C.drain(mod(4, 'AP_ATTACK'), 10, 'AP_DEFENSE').fit === 'mismatch' && C.drain(mod(4, 'AP_ATTACK'), 10, 'AP_ATTACK').fit === 'match');
  T('Capacity: a removed polarity and an empty slot are neutral; the universal polarity matches all but Umbra', () =>
    C.fit('AP_UNIVERSAL', 'AP_ATTACK') === 'neutral' && C.fit('', 'AP_ATTACK') === 'neutral' && C.fit(null, 'AP_ATTACK') === 'neutral' &&
    C.fit('AP_ANY', 'AP_TACTIC') === 'match' && C.fit('AP_ANY', 'AP_UMBRA') === 'neutral' && C.fit('AP_UMBRA', 'AP_UMBRA') === 'match' && C.fit('AP_ATTACK', 'AP_UNIVERSAL') === 'neutral');
  T('Capacity: an Omni mod matches a slot of any polarity, and nothing in a slot without one (owner, 2026-11-26)', () =>
    C.fit('AP_ATTACK', 'AP_ANY') === 'match' && C.fit('AP_ANY', 'AP_ANY') === 'match' && C.fit('', 'AP_ANY') === 'neutral' && C.fit('AP_UNIVERSAL', 'AP_ANY') === 'neutral' &&
    C.fit('AP_UMBRA', 'AP_ANY') === 'neutral' && C.drain(mod(4, 'AP_ANY'), 10, 'AP_TACTIC').drain === 7 && C.drain(mod(4, 'AP_ANY'), 10, '').drain === 14);
  T('Capacity: an aura or stance adds capacity, doubled in a matching slot (Energy Siphon rank 5: 7, or 14)', () =>
    C.drain(mod(-2, 'AP_TACTIC'), 5, '').drain === -7 && C.drain(mod(-2, 'AP_TACTIC'), 5, 'AP_TACTIC').drain === -14 && C.drain(mod(-2, 'AP_TACTIC'), 5, 'AP_ATTACK').drain === -6);
  T('Capacity: a mod without a base drain has no drain', () => C.drain({ polarity: 'AP_ATTACK' }, 3, '') === null && C.drain(null, 3, '') === null);
  T('Capacity: rank 30 with a Catalyst is 60; the mastery rank is the floor; rank 40 items reach 80', () =>
    C.baseCapacity(30, 0, true) === 60 && C.baseCapacity(30, 0, false) === 30 && C.baseCapacity(0, 31, true) === 60 && C.baseCapacity(12, 5, true) === 24 && C.baseCapacity(40, 30, true) === 80);
  T('Capacity: a rifle whose nine mods drain 60 shows 0/60 (as on the snapshot)', () => {
    // 8, 8, 4, 7, 6, 6, 12, 4 and an Exilus mod at 5, each written as base + rank in a slot that gives that drain.
    const slots = [[6, 10, 'AP_ATTACK', 'AP_ATTACK'], [6, 10, 'AP_ATTACK', 'AP_ATTACK'], [4, 3, 'AP_ATTACK', 'AP_ATTACK'], [4, 3, 'AP_ATTACK', ''],
      [6, 5, 'AP_TACTIC', 'AP_TACTIC'], [6, 5, 'AP_TACTIC', 'AP_TACTIC'], [2, 10, 'AP_DEFENSE', ''], [4, 3, 'AP_ATTACK', 'AP_ATTACK'], [6, 3, 'AP_TACTIC', 'AP_TACTIC']]
      .map(([b, r, mp, sp]) => ({ mod: mod(b, mp), rank: r, polarity: sp }));
    const c = C.capacity({ rank: 30, masteryRank: 30, doubled: true, slots });
    return c.total === 60 && c.used === 60 && c.remaining === 0 && c.bonus === 0;
  });
  T('Capacity: a stance in a matching slot raises the total (60 + 10 = 70), empty slots count nothing', () => {
    const c = C.capacity({ rank: 30, masteryRank: 30, doubled: true, slots: [{ mod: mod(-2, 'AP_ATTACK'), rank: 3, polarity: 'AP_ATTACK' }, null, { mod: null, rank: 0, polarity: 'AP_ATTACK' }, { mod: mod(4, 'AP_ATTACK'), rank: 10, polarity: '' }] });
    return c.total === 70 && c.bonus === 10 && c.used === 14 && c.remaining === 56;
  });
  T('Capacity: the account file\'s slots are the game\'s in reverse, then the extra slots by kind of item', () => {
    const gun = C.slotPolarities([{ Slot: 0, Value: 'AP_ATTACK' }, { Slot: 3, Value: 'AP_DEFENSE' }, { Slot: 4, Value: 'AP_UNIVERSAL' }, { Slot: 8, Value: 'AP_TACTIC' }, { Slot: 9, Value: 'AP_POWER' }], 'LongGuns');
    const melee = C.slotPolarities([{ Slot: 7, Value: 'AP_ATTACK' }, { Slot: 8, Value: 'AP_ATTACK' }, { Slot: 9, Value: 'AP_TACTIC' }], 'Melee');
    const suit = C.slotPolarities([{ Slot: 8, Value: 'AP_TACTIC' }, { Slot: 9, Value: 'AP_DEFENSE' }], 'Suits');
    return gun.mods[7] === 'AP_ATTACK' && gun.mods[4] === 'AP_DEFENSE' && gun.mods[3] === 'AP_UNIVERSAL' && gun.mods[0] === null && gun.exilus === 'AP_TACTIC' && gun.stance === null &&
      melee.mods[0] === 'AP_ATTACK' && melee.stance === 'AP_ATTACK' && melee.exilus === 'AP_TACTIC' && suit.aura === 'AP_TACTIC' && suit.exilus === 'AP_DEFENSE';
  });
  T('Capacity: bad entries in the file are ignored', () => {
    const s = C.slotPolarities([null, { Slot: 'x', Value: 'AP_ATTACK' }, { Slot: 2, Value: 'AP_NOPE' }, { Slot: -1, Value: 'AP_ATTACK' }, { Slot: 40, Value: 'AP_ATTACK' }], 'LongGuns');
    return s.mods.every(p => p === null) && s.exilus === null && C.slotPolarities(undefined, 'Nothing').mods.length === 8;
  });
  T('Capacity: the weapon\'s own polarities go on the slots Forma did not change, under a mod they fit first, then an empty slot, then a mod of no polarity', () => {
    const N = null, V = 'AP_ATTACK', D = 'AP_DEFENSE', R = 'AP_TACTIC';
    // Slot 1 Forma'd to Naramon, slot 2 removed (universal): neither is touched. Own V and D: V goes under the V mod in
    // slot 5, D on the first empty slot (7), not under the Naramon mod in slot 3.
    const a = C.placeOwn([R, 'AP_UNIVERSAL', N, N, N, N, N, N], [V, D], [V, D, R, '', V, R, null, null]);
    // No account slots, no mods: in slot order. Own polarity with nowhere to go but under a mismatched mod: still placed.
    const b = C.placeOwn([N, N, N, N, N, N, N, N], [V, V], [null, null, null, null, null, null, null, null]);
    const c = C.placeOwn([V, V, V, V, V, V, V, N], [D], [V, V, V, V, V, V, V, R]);
    // Two own polarities of the same kind with one matching mod: one under it, the other on a mod of no polarity.
    const d = C.placeOwn([N, N, N], [V, V], [V, R, '']);
    return a.mods.join() === [R, 'AP_UNIVERSAL', '', '', V, '', D, ''].join() && a.placed.join() === '4,6' && b.mods.slice(0, 3).join() === [V, V, ''].join() &&
      c.mods[7] === D && d.mods.join() === [V, '', V].join() && C.placeOwn([N], [], [V]).mods[0] === '';
  });
  T('Capacity: a planned build on a weapon\'s real slots: mods go where they fit; with Forma, one for each mod still without a matching slot, and the Exilus', () => {
    const V = 'AP_ATTACK', D = 'AP_DEFENSE', R = 'AP_TACTIC';
    // Slots V, V, R (anywhere); mods V, V, V, R, D. Without Forma: two V and the R matched, the rest neutral.
    const a = C.fitBuild({ pool: [V, '', R, '', V, '', '', ''], exilus: R, mods: [V, V, V, R, D], exilusMod: V, forma: false });
    // With Forma: the third V and the D take one each, the Exilus (Naramon slot, Madurai mod) one more.
    const b = C.fitBuild({ pool: [V, '', R, '', V, '', '', ''], exilus: R, mods: [V, V, V, R, D], exilusMod: V, forma: true });
    // A weapon with no polarities of its own, Forma allowed: every polarised mod takes one; a mod of no polarity none.
    const c = C.fitBuild({ pool: [], exilus: '', mods: [V, '', D], exilusMod: '', forma: true });
    return a.mods.join() === [V, V, '', R, ''].join() && a.exilus === R && a.forma === 0 && b.mods.join() === [V, V, V, R, D].join() && b.exilus === V && b.forma === 3 &&
      c.forma === 2 && c.mods.join() === [V, '', D].join();
  });
  T('Capacity: a planned Warframe build: the aura slot is fitted like the Exilus (an "any" aura slot fits every aura; a mismatched aura takes one Forma)', () => {
    const V = 'AP_ATTACK', D = 'AP_DEFENSE', R = 'AP_TACTIC', ANY = 'AP_ANY';
    // Inaros (wiki): aura Naramon, Exilus Naramon, mod slots Vazarin, Vazarin. Mods D, D, V; aura V (Steel Charge); Exilus R.
    const a = C.fitBuild({ pool: [D, D], exilus: R, aura: R, mods: [D, D, V], exilusMod: R, auraMod: V, forma: false });
    const b = C.fitBuild({ pool: [D, D], exilus: R, aura: R, mods: [D, D, V], exilusMod: R, auraMod: V, forma: true });
    // Jade's first aura slot ("Aura" polarity): any aura matches, no Forma.
    const c = C.fitBuild({ pool: [], exilus: '', aura: ANY, mods: [], exilusMod: '', auraMod: V, forma: true });
    // The aura's capacity: Steel Charge (base 2, rank 5 -> 7) doubled in a matching slot (14), cut in a Naramon one (6).
    const cap = s => C.capacity({ rank: 30, doubled: true, slots: [{ mod: { baseDrain: -2, polarity: V }, rank: 5, polarity: s }] }).total;
    return a.mods.join() === [D, D, ''].join() && a.aura === R && a.exilus === R && a.forma === 0 &&
      b.mods.join() === [D, D, V].join() && b.aura === V && b.forma === 2 && c.aura === ANY && c.forma === 0 &&
      cap(a.aura) === 66 && cap(b.aura) === 74 && C.fitBuild({ pool: [], mods: [] }).aura === '';
  });
  T('Capacity: a Warframe\'s account-file slots: 0-7 the mod slots reversed, then the aura (8) and the Exilus (9)', () => {
    const s = C.slotPolarities([{ Slot: 8, Value: 'AP_TACTIC' }, { Slot: 9, Value: 'AP_UNIVERSAL' }, { Slot: 0, Value: 'AP_ATTACK' }], 'Suits');
    // The slots the file does not list take the frame's own polarities (the planner's pool; where they are does not matter).
    const pool = C.placeOwn(s.mods, ['AP_DEFENSE', 'AP_DEFENSE'], null).mods;
    return s.aura === 'AP_TACTIC' && s.exilus === 'AP_UNIVERSAL' && s.mods[7] === 'AP_ATTACK' && s.mods[0] === null &&
      pool.filter(p => p === 'AP_DEFENSE').length === 2 && pool[7] === 'AP_ATTACK';
  });
  T('Capacity: names and marks for the polarities', () => C.polarityName('AP_ATTACK') === 'Madurai' && C.polarityName('AP_UNIVERSAL') === '' && C.polarityMark('AP_ATTACK') === 'V' && C.PICKABLE.length === 8);
  // s46: an exalted melee weapon's own stance is built in (the wiki's stance table names it by the weapon).
  T('Capacity: an exalted melee weapon has its stance built in on a matching polarity: +10 capacity; a weapon with none has no such stance', () => {
    const stances = { 'Hysteria': { name: 'Hysteria', class: 'Valkyr Talons', combos: {} }, 'Exalted Blade': { name: 'Exalted Blade', class: 'Sword', combos: {} }, 'Primal Fury': { name: 'Primal Fury', class: 'Iron Staff', combos: {} },
      'Sword': { name: 'Sword', class: 'Sword', stancelessStance: true }, 'Rising Steel': { name: 'Rising Steel', class: 'Sword', conclaveOnly: true }, 'Keratinos': { name: 'Keratinos', class: 'Claws', uniqueToWeapon: true } };
    const of = n => C.builtInStance(n, stances), h = of('Valkyr Prime Talons');
    const bare = C.capacity({ rank: 30, masteryRank: 0, doubled: true, slots: [] }), with_ = C.capacity({ rank: 30, masteryRank: 0, doubled: true, slots: [{ mod: h.mod, rank: h.rank, polarity: h.polarity }, { mod: mod(4, 'AP_ATTACK'), rank: 5, polarity: '' }] });
    return h.name === 'Hysteria' && h.capacity === 10 && of('Valkyr Talons').name === 'Hysteria' && of('Exalted Blade').name === 'Exalted Blade' && of('Exalted Prime Blade').name === 'Exalted Blade' && of('Exalted Umbra Blade').name === 'Exalted Blade' &&
      of('Iron Staff Prime').name === 'Primal Fury' && of('Whipclaw') === null && of('Claws') === null && of('') === null && C.builtInStance('Valkyr Talons', null) === null &&
      bare.total === 60 && with_.total === 70 && with_.bonus === 10 && with_.used === 9 && C.drain(h.mod, h.rank, h.polarity).fit === 'match';
  });
  T('Capacity: Garuda\'s Talons have a real stance slot for claws stances; other exalted melee weapons do not', () =>
    C.exaltedStanceClass('Garuda Talons') === 'Claws' && C.exaltedStanceClass('Garuda Prime Talons') === 'Claws' && C.exaltedStanceClass('Valkyr Talons') === null && C.exaltedStanceClass('Whipclaw') === null && C.exaltedStanceClass('') === null);
  T('Capacity: Diwata has a built-in stance of its own though the wiki\'s stance table does not list it', () => {
    const stances = { 'Hysteria': { name: 'Hysteria', class: 'Valkyr Talons', combos: {} } };
    return C.builtInStance('Diwata', stances).capacity === 10 && C.builtInStance('Diwata Prime', stances).name === 'Diwata' && C.builtInStance('Diwata', null) === null && C.builtInStance('Whipclaw', stances) === null;
  });
})(window.PantheonTest);

(function (T) {
  const C = window.PantheonCapacity;
  const mod = (baseDrain, polarity) => ({ baseDrain, polarity });
  const eight = (list) => list.map((m, i) => ({ slot: 'm' + i, mod: m, rank: 0 }));
  T('Forma planner: two builds that both fit as the item is need no Forma; a build over capacity gets the fewest polarities that make it fit, on the slots where they save most', () => {
    const light = { name: 'Light', slots: eight([mod(10, 'AP_ATTACK'), mod(10, 'AP_ATTACK'), mod(10, 'AP_TACTIC')]) };
    const none = C.sharedLayout({ base: 60, start: {}, builds: [light, light] });
    // 8 mods of 10 on a 60 item: 80 needed. One matching slot saves 5: four Forma bring it to exactly 60.
    const heavy = { name: 'Heavy', slots: eight([0, 1, 2, 3, 4, 5, 6, 7].map(() => mod(10, 'AP_ATTACK'))) };
    const four = C.sharedLayout({ base: 60, start: {}, builds: [heavy] });
    // The same with two slots already of that polarity: two more Forma.
    const two = C.sharedLayout({ base: 60, start: { m0: 'AP_ATTACK', m5: 'AP_ATTACK' }, builds: [heavy] });
    return none.ok && none.forma === 0 && none.changes.length === 0 && none.builds[0].remaining === 30
      && four.ok && four.forma === 4 && four.builds[0].remaining === 0 && four.changes.every(c => c.to === 'AP_ATTACK' && c.from === '')
      && two.ok && two.forma === 2 && two.layout.m0 === 'AP_ATTACK' && two.layout.m5 === 'AP_ATTACK';
  });
  T('Forma planner: two builds that want different polarities on a slot: the layout must suit both; a slot one build needs and the other is hurt by is weighed; when nothing fits both, it says so and whether each fits alone', () => {
    // Slot 0: build A has a 16-drain attack mod, build B a 16-drain tactic mod. Slots 1-3 are shared 14-drain defence mods.
    const A = { name: 'A', slots: eight([mod(16, 'AP_ATTACK'), mod(14, 'AP_DEFENSE'), mod(14, 'AP_DEFENSE'), mod(14, 'AP_DEFENSE')]) };
    const B = { name: 'B', slots: eight([mod(16, 'AP_TACTIC'), mod(14, 'AP_DEFENSE'), mod(14, 'AP_DEFENSE'), mod(14, 'AP_DEFENSE')]) };
    // Capacity 44: bare both need 58. Defence on slots 1 and 2 saves 14 for both: 44. Slot 0 stays bare (a polarity there would cost the other build 4 more).
    const both = C.sharedLayout({ base: 44, start: {}, builds: [A, B] });
    // Capacity 30: even all three defence slots (37 left) and slot 0 matched for one (29) leave the other at 41: no layout.
    const never = C.sharedLayout({ base: 30, start: {}, builds: [A, B] });
    // An aura gives capacity: 7-drain aura, doubled in a matching slot, lets a build of 40 fit a base of 30 with one Forma on the aura slot.
    const aura = C.sharedLayout({ base: 30, start: {}, builds: [{ name: 'F', slots: [{ slot: 'aura', mod: mod(-7, 'AP_TACTIC'), rank: 0 }, { slot: 'm0', mod: mod(40, ''), rank: 0 }] }] });
    const umbra = C.sharedLayout({ base: 10, start: {}, builds: [{ name: 'U', slots: [{ slot: 'm0', mod: mod(16, 'AP_UMBRA'), rank: 0 }] }] });
    return both.ok && both.forma === 2 && both.layout.m0 === '' && both.changes.every(c => c.to === 'AP_DEFENSE') && both.builds.every(b => b.remaining === 0)
      && never.ok === false && never.alone.length === 2 && never.alone.every(x => x.fits === true)
      && aura.ok && aura.forma === 1 && aura.layout.aura === 'AP_TACTIC' && aura.builds[0].total === 44
      && umbra.ok && umbra.forma === 1 && umbra.umbra === 1;
  });
})(window.PantheonTest);

// (Wave G [56], 2026-12-18) The Forma planner with mods free to move between the mod slots (sharedLayoutMoving).
(function (T) {
  const C = window.PantheonCapacity;
  const mod = (baseDrain, polarity) => ({ baseDrain, polarity });
  const eight = (list) => list.map((m, i) => ({ slot: 'm' + i, mod: m, rank: 0 }));
  T('Forma planner, mods moving: a build whose mods sit on other slots than the item\'s polarities needs no Forma once they move (the fixed planner needs two); the moves are listed', () => {
    const M = p => ({ baseDrain: 4, polarity: p }), V = 'AP_ATTACK', D = 'AP_DEFENSE';
    const A = { name: 'A', slots: [{ slot: 'm0', mod: M(V), rank: 10 }, { slot: 'm1', mod: M(D), rank: 10 }] }, B = { name: 'B', slots: [{ slot: 'm2', mod: M(V), rank: 10 }, { slot: 'm3', mod: M(D), rank: 10 }] };
    const start = { m0: V, m1: D }, fixed = C.sharedLayout({ base: 20, start, builds: [A, B] }), moving = C.sharedLayoutMoving({ base: 20, start, builds: [A, B] });
    return fixed.ok && fixed.forma === 2 && moving.ok && moving.forma === 0 && moving.changes.length === 0 && moving.moved === 2
      && moving.builds[0].moves.length === 0 && JSON.stringify(moving.builds[1].moves) === JSON.stringify([{ from: 'm2', to: 'm0' }, { from: 'm3', to: 'm1' }])
      && moving.builds.every(b => b.remaining === 6) && moving.builds[1].order[0] === 2 && moving.builds[1].order[2] === null;
  });
  T('Forma planner, mods moving: two builds that want different polarities on one slot both fit once one moves its mod (five Forma, where the fixed planner finds no layout); an aura keeps its own slot', () => {
    const A = { name: 'A', slots: eight([mod(16, 'AP_ATTACK'), mod(14, 'AP_DEFENSE'), mod(14, 'AP_DEFENSE'), mod(14, 'AP_DEFENSE')]) };
    const B = { name: 'B', slots: eight([mod(16, 'AP_TACTIC'), mod(14, 'AP_DEFENSE'), mod(14, 'AP_DEFENSE'), mod(14, 'AP_DEFENSE')]) };
    // Attack, three defence and tactic slots: A 8 + 21 = 29, B 8 + 21 = 29 of 30.
    const r = C.sharedLayoutMoving({ base: 30, start: {}, builds: [A, B] });
    const pols = Object.values(r.layout).filter(Boolean).sort().join();
    const aura = C.sharedLayoutMoving({ base: 30, start: {}, builds: [{ name: 'F', slots: [{ slot: 'aura', mod: mod(-7, 'AP_TACTIC'), rank: 0 }, { slot: 'm0', mod: mod(40, ''), rank: 0 }] }] });
    return C.sharedLayout({ base: 30, start: {}, builds: [A, B] }).ok === false && r.ok && r.forma === 5 && pols === 'AP_ATTACK,AP_DEFENSE,AP_DEFENSE,AP_DEFENSE,AP_TACTIC'
      && r.builds.every(b => b.used === 29) && r.moved === 1 && aura.ok && aura.forma === 1 && aura.layout.aura === 'AP_TACTIC' && aura.builds[0].total === 44;
  });
  T('Forma planner, mods moving: slots already of a polarity are kept and only the missing ones get a Forma; a build too heavy for any layout is named', () => {
    const heavy = { name: 'Heavy', slots: eight([0, 1, 2, 3, 4, 5, 6, 7].map(() => mod(10, 'AP_ATTACK'))) };
    const two = C.sharedLayoutMoving({ base: 60, start: { m0: 'AP_ATTACK', m5: 'AP_ATTACK' }, builds: [heavy] });
    const tooMuch = C.sharedLayoutMoving({ base: 20, start: {}, builds: [heavy] });
    return two.ok && two.forma === 2 && two.layout.m0 === 'AP_ATTACK' && two.layout.m5 === 'AP_ATTACK' && two.builds[0].remaining === 0
      && tooMuch.ok === false && tooMuch.alone[0].fits === false && tooMuch.moving === true;
  });
})(window.PantheonTest);
