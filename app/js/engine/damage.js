// Pantheon engine: the damage types, kept in one place (pure data and small functions, no file or network access).
// What it is for: every other engine file takes its list of damage types from here, so a type the game adds is added
// once. It sends nothing and reads nothing.
// What it refuses: to drop damage it has no name for. A slot of DE's damagePerShot list past the ones named here is
// kept under the name "Unknown damage N" (slotType), counted in the total and shown as not understood yet.
//
// The Tau combinations (Bind, Marrow, Rend) follow DE's notes for Update 45: Tau (warframe.com/en/patch-notes/pc/45-0-0,
// "Tau Damage Expansion", read 2026-12-11). What the notes give is exact here; what they leave out is kept as an
// estimate and says what is missing (TAU_RULE.assumed, STATUS_WORDS[...].missing).
'use strict';

(function (global) {
  // (normalise, 2026-12-19) The lists are data in the shared vocabulary (app/data/vocab.json, "damage"), which the
  // helper reads too; this file is still the one place the page takes them from.
  const DD = (global.PantheonVocab || (typeof require === 'function' ? require('./vocab.js') : {})).DATA.damage;
  // DE's damagePerShot order (slots 0-8 and 12 checked against single-element weapons; the rest DE's usual order).
  const SLOTS = DD.slots.slice();
  const PHYSICAL = DD.physical.slice();
  const PRIMARY = DD.primary.slice();
  const COMBINED = DD.combined.slice();
  // Two primary elements in slot order make one combined element (keys: the two names in alphabetical order).
  const COMBINE = Object.assign({}, DD.combine);
  const COMBINED_FROM = {};
  for (const [pair, c] of Object.entries(COMBINE)) COMBINED_FROM[c] = pair.split('+');

  // A Tau mod with a physical (IPS) mod on the same weapon (Update 45's notes: Bind = Tau + Impact, Marrow = Tau +
  // Puncture, Rend = Tau + Slash).
  const TAU_COMBINE = Object.assign({}, DD.tauCombine);
  const TAU_COMBINED = Object.values(TAU_COMBINE);
  // The rules of the combination, in one place:
  //   needsMods          from the notes: "You will need to equip both an IPS Mod and a Tau Damage Mod together"; a
  //                      weapon's own physical damage does not set it off
  //   needsBasePhysical  from the notes: "a weapon must have base physical damage to create the new damage types"
  //                      (the Haalvu and the Grimoire have none)
  //   merge              (wave E round 4, the wiki's Tau page, read 2026-12-18): "The resulting damage amount of a combined
  //                      type is simply the sum of those 2 damage types": the Tau the mods add becomes the new type
  //   pick               the wiki's Tau page: the physical type "in the correct position": its example (Rending Strike's
  //                      Slash and Puncture, then a Sensate mod, then Heavy Trauma's Impact) makes Marrow, so the type
  //                      listed just before the Tau mod decides. Assumed: with none before it, the first after it
  //   innateTau          the wiki's Bind and Marrow pages: it "does not combine with a weapon's base damage types", and
  //                      takes a Tau mod: a weapon's own Tau stays Tau (read so, not said of Tau in so many words)
  //   typeNonZero        the wiki: the physical type must be non-zero on the weapon; a riven's negative one still counts
  // Only the case with no physical type before the Tau mod is assumed now (estimate: true for it alone).
  const TAU_RULE = { needsMods: true, needsBasePhysical: true, merge: true, pick: 'the type just before the Tau mod, else the first after it', innateTau: 'stays Tau', typeNonZero: true, estimate: false,
    assumed: ['pick after'],
    missing: 'Neither the Tau update\'s notes nor the wiki say which physical type decides when no physical mod is listed before the Tau mod: the first one after it is taken.',
    source: 'Update 45: Tau notes (warframe.com/en/patch-notes/pc/45-0-0), read 2026-12-11; WARFRAME Wiki: Tau, Bind and Marrow damage pages, read 2026-12-18' };

  // What each status does, in plain words, for the types that deal no damage of their own, as Update 45's notes give it.
  // `estimate`: a part is not in the notes; `missing` says which.
  const STATUS_WORDS = {
    Tau: { text: 'Each stack makes other status effects 10% more likely on this enemy, up to 10 stacks.', estimate: false },
    Bind: { text: 'When this enemy dies, enemies within 5 m are pulled to it (1 m more for each stack, up to 10 stacks).', estimate: false },
    Marrow: { text: '15% of the damage you take goes to this enemy instead, up to 8 stacks and 80% at most across all enemies. Each stack after the first adds 5% (the wiki\'s figure).', estimate: true,
      missing: 'The Tau update\'s notes give 15%, 8 stacks and the 80% cap, but not how much each stack after the first adds.' },
    Rend: { text: 'This enemy has a 20% chance for each stack to drop a Health Orb and 5% to drop an Energy Orb, up to 10 stacks.', estimate: false }
  };

  // Every type with a name a player sees, in the order lists show them.
  const NAMED = PHYSICAL.concat(PRIMARY, COMBINED, ['Void', 'Tau'], TAU_COMBINED);
  // The types a status can come from (the 13 a random status picks among, then Void and Tau and Tau's combinations).
  const STATUS = PHYSICAL.concat(PRIMARY, ['Blast', 'Corrosive', 'Gas', 'Magnetic', 'Radiation', 'Viral', 'Void', 'Tau'], TAU_COMBINED);
  // (normalise, 2026-12-19) The other lists the engine and pages used to keep themselves, built here:
  //   ELEMENTAL  the four primary elements and the six combined ones (what "elemental" resistances and mods mean)
  //   BASIC      the 13 a random status picks among (physical, primary, combined)
  //   ICONED     the types with an icon (app/img/core/damage-<type>.png), in the order lists show them
  const ELEMENTAL = PRIMARY.concat(COMBINED);
  const BASIC = PHYSICAL.concat(ELEMENTAL);
  const ICONED = BASIC.concat(['Void', 'Tau', 'True']);
  const iconFile = type => (ICONED.includes(type) ? 'damage-' + type.toLowerCase() + '.png' : null);
  const UNKNOWN_RE = /^Unknown damage \d+$/;

  // The type a slot of DE's damagePerShot holds. A slot past the named ones keeps its place in the name (counted from 1).
  function slotType(index) { return SLOTS[index] || 'Unknown damage ' + (Number(index) + 1); }
  function isUnknown(type) { return UNKNOWN_RE.test(String(type || '')); }
  function isKnown(type) { return SLOTS.includes(type) || TAU_COMBINED.includes(type); }
  // The slots of a damagePerShot list that hold damage and have no name here: [{ index, type, value }].
  function unknownSlots(damagePerShot) {
    const out = [];
    (damagePerShot || []).forEach((v, i) => { if (i >= SLOTS.length && Number(v)) out.push({ index: i, type: slotType(i), value: Number(v) }); });
    return out;
  }
  // Tau with physical mods: fitted = the physical types the build's mods raise, earliest slot first; basePhysical =
  // whether the weapon has physical damage of its own (false: none forms, by the notes; left out: not checked here).
  // Returns { type, from, others } or null when no combination forms.
  // fitted: the physical types of the fitted mods in the order the mods list them (slot by slot, a mod's own lines in
  // order), the one that decides first; opts.after: true when it came after the Tau mod (the assumed case).
  function tauCombination(fitted, basePhysical, opts) {
    if (basePhysical === false && TAU_RULE.needsBasePhysical) return null;
    const list = (fitted || []).filter(t => TAU_COMBINE[t]);
    if (!list.length) return null;
    return { type: TAU_COMBINE[list[0]], from: list[0], others: list.slice(1).map(t => TAU_COMBINE[t]), after: !!(opts && opts.after) };
  }

  const api = { SLOTS, PHYSICAL, PRIMARY, COMBINED, COMBINE, COMBINED_FROM, TAU_COMBINE, TAU_COMBINED, TAU_RULE, STATUS_WORDS, NAMED, STATUS,
    ELEMENTAL, BASIC, ICONED, iconFile, slotType, isUnknown, isKnown, unknownSlots, tauCombination };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonDamage = api;
})(typeof window !== 'undefined' ? window : globalThis);
