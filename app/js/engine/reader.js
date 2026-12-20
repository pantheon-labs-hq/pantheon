// Pantheon engine: the reader layer (data convergence). The one place a fact about how the game's files are laid out
// is kept, so every page reads them the same way: the mod slots of an item, by the inventory list it is in (one slot
// table; capacity.js and account.js read it, and neither keeps a copy), a roll kept as a whole number (a valence
// bonus, a Railjack part's stat) as a fraction, and a Helminth secretion's count as a percent of its tank.
// Pure code: no page, no network, never throws. It keeps to the syntax chakra.dll reads (the helper's watch runs
// account.js, which uses it): no `??`, no `?.`, no `{ ...object }`, no bare `globalThis`.
'use strict';

(function (global) {
  // The account file lists an item's mod slots in reverse of the game's order (file slot 0 is the game's last mod
  // slot), then its extra slots, in this order. Seen on the owner's AX-52, Braton, Mesa and Skana (2026-11-23).
  const EXTRA = { LongGuns: ['exilus'], Pistols: ['exilus'], SpaceGuns: ['exilus'], Melee: ['stance', 'exilus'], Suits: ['aura', 'exilus'] };
  // Lists whose items have more than eight mod slots: a companion ten (s57, checked in the game), a Necramech twelve.
  const MANY = { Sentinels: 10, KubrowPets: 10, MoaPets: 10, MechSuits: 12 };
  // An exalted item (SpecialItems) is laid out as the thing it is: its slot or category ('Primary', 'Secondary',
  // 'Melee', 'LongGuns', 'Pistols', 'Suits', 'body' for another body, 'companion' for a Hound or Kavat that is part of
  // a Warframe). With no kind, a Hound or Kavat that is part of a Warframe (told by its game id; not its weapon) is a
  // companion; anything else keeps only its eight mod slots.
  const KIND_OF = { Primary: 'LongGuns', Secondary: 'Pistols', LongGuns: 'LongGuns', Pistols: 'Pistols', Melee: 'Melee', Suits: 'Suits', body: 'Suits', companion: 'companion' };

  // An item's slots: { slots: how many mod slots, extra: the extra slots' names in file order }.
  // list: its inventory list ('Suits', 'LongGuns', 'SpecialItems', ...). o: the exalted item's kind (a string), or
  // { kind, stance: false (a melee one with no stance slot: Exilus at 8), itemType (its game id) }.
  function slotLayout(list, o) {
    const opt = o && typeof o === 'object' ? o : { kind: o };
    const name = String(list || '');
    if (name !== 'SpecialItems') return { slots: MANY[name] || 8, extra: (EXTRA[name] || []).slice() };
    const as = KIND_OF[opt.kind] || null;
    const type = String(opt.itemType || '');
    if (as === 'companion' || (!as && /\/(Hound|Kavat)\//.test(type) && !/Weapon/i.test(type.split('/').pop()))) return { slots: 10, extra: [] };
    if (as === 'Melee' && opt.stance === false) return { slots: 8, extra: ['exilus'] };
    return { slots: 8, extra: as ? EXTRA[as].slice() : [] };
  }

  // A roll the game keeps as a whole number out of 0x3FFFFFFF (a valence bonus's, a Railjack part's, a riven's stat;
  // community reverse-engineering, research log R15, confirmed in game on valence bonuses) -> its fraction of the most
  // it can be, 0 to 1; null for a value that is not a number.
  const ROLL_MAX = 0x3FFFFFFF;
  function rollFraction(v) {
    if (v == null || v === '' || typeof v === 'boolean') return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(1, n / ROLL_MAX)) : null;
  }
  // A Helminth secretion's count is tenths of a percent of its tank (310 = 31%, 1000 = full; owner, 2026-11-25) ->
  // the percent, 0 for a count that is not a number.
  function secretionPercent(v) {
    const n = Number(v);
    return v != null && typeof v !== 'boolean' && Number.isFinite(n) && n > 0 ? n / 10 : 0;
  }

  const api = { slotLayout, rollFraction, secretionPercent, ROLL_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonReader = api;
})(typeof window !== 'undefined' ? window : globalThis);
