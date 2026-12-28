// Pantheon engine: Incarnon evolution perks and melee Incarnon forms (owner s34: "Also account for stat changes: base
// weapon, with incarnon adapter installed, with incarnon mode active"; "Account for conditional perks, wide beams and
// projectiles, and melee incarnons"). Pure data and functions, no file or network access.
//
// Read from the wiki on 2026-11-25: every Incarnon Genesis page (guns and melee) and the Incarnon weapons' own pages,
// each value tied to its variant by the Evolutions table's column headers (?action=raw). What the pages say:
//   - installing the adapter changes nothing by itself: it unlocks the first tier (the form);
//   - the perks (one choice per tier from EVO2) change base stats; a perk that "does not affect the Incarnon form"
//     changes the normal attack only (mode 'normal'), a status bonus "for Incarnon form" the form only (scI, cmI);
//     the rest is taken to apply to both (the game's rule; most pages do not say).
// A perk has up to three parts:
//   fx      always on;
//   when    a condition the player sets (WHEN keys below), with `then` counted only while it holds;
//   derive  a part worked out from the build itself (headshots, statuses, magazine, crowd...), see derivePerks.
// fx / then keys: dmg (+ base damage, to the attack's main hit, spread over its damage types), dmgAll (to every
// attack), cc (+ base crit chance), cm (+ base crit multiplier), cmI (the form's instead), cmMul (x crit multiplier),
// sc (+ base status chance), scI (the form's instead), ms (+ base multishot), msPct (+% multishot), fr (+% fire rate /
// attack speed), reload (+% reload speed), mag (+ magazine, normal attack only), magPct, followPct (+% follow-through),
// slamPct (+% slam radius), ccBelow (the perk counts only while the build's crit chance stays under it), sum (added to
// the weapon engine's sums: range, windUp, heavyEfficiency, punchThrough, headshotMultiplier, damagePerStatusType,
// finalDamage, statusDuration, extraComboChance...). A value given as an array is per variant, in `weapons` order.
// cond: what is still not counted, in words.
'use strict';

(function (global) {
  // Conditions the player sets on the planner page (fight.perkWhen), with their default.
  const WHEN = {
    overshields: { label: 'You have Overshields', on: false },
    energy700: { label: 'Energy Max over 700', on: false },
    channel: { label: 'A channelled ability is active', on: false },
    reloadEmpty: { label: 'You reload from empty', on: false },
    shieldBreak: { label: 'Your shields break often (shield gating)', on: false },
    armor450: { label: 'Armor over 450', on: false },
    sprint: { label: 'Sprint speed 1.2 or more', on: false },
    casting: { label: 'You cast abilities often', on: true },
    justSwitched: { label: 'Just switched to the weapon (a few seconds)', on: false },
    noPrimary: { label: 'No primary equipped', on: false },
    meleeOnly: { label: 'Only melee equipped', on: false },
    incarnonSet: { label: 'Dread, Hate and Despair equipped together', on: false }
  };
  const F = (weapons, source, tiers) => ({ weapons, source, tiers });
  const p = (name, fx, extra) => Object.assign({ name, fx: fx || {} }, extra || {});
  const NORMAL = { mode: 'normal' };
  const PER_STATUS = x => ({ sum: { damagePerStatusType: x } });
  const STACK = (stat, per, max, dur, rate, chance) => ({ kind: 'stacks', stat, per, max, dur, rate, chance: chance == null ? 1 : chance });
  const FAMILIES = [
    // ---- Guns ----
    F(['Angstrum', 'Prisma Angstrum'], 'Angstrum Incarnon Genesis', [
      [p('Haven Foray', { dmg: 50 }, { when: 'overshields', then: { dmg: 50 } }), p('Paladin Virtue', { dmg: 75 }, { when: 'energy700', then: { cm: 0.5 } })],
      [p('Swift Deliverance'), p('Rapid Reinforcement', { reload: 0.5 }), p('Hitman\'s Hoard', {}, NORMAL)],
      [p('Critical Parallel', { cc: [0.14, 0.10], cm: 0.2 }), p('Survivor\'s Edge', { cc: [0.09, 0.06], sc: [0.09, 0.06] }), p('Fatal Affliction', PER_STATUS(0.4))]]),
    F(['Atomos'], 'Atomos Incarnon Genesis', [
      [p('Paladin Virtue', { dmg: 24 }, { when: 'energy700', then: { cm: 1 } }), p('Hoplite Virtue', { dmg: 24 }, { when: 'shieldBreak', then: { dmg: 30 } })],
      [p('Moonrise Velocity', {}, NORMAL), p('Mercenary Chamber', {}, NORMAL), p('Resonant Restore', {}, Object.assign({ when: 'reloadEmpty', then: { mag: 35 } }, NORMAL))],
      [p('Elemental Balance', { sc: 0.2 }), p('Commodore\'s Fortune', { cc: 0.19 }), p('Survivor\'s Edge', { cc: 0.1, sc: 0.1 })]]),
    F(['Ballistica', 'Rakta Ballistica', 'Ballistica Prime'], 'Ballistica Incarnon Genesis', [
      [p('Headcracker', { dmg: [30, 10, 3] }, { derive: STACK('fireRate', 0.075, 10, 4, 'headshot', 0.5) }), p('Prolific Perforation', { dmg: [30, 10, 3] }, { derive: { kind: 'punchHit', sum: { critChance: 0.8 } } })],
      [p('Rapid Reinforcement', { reload: 0.5 }), p('Swift Deliverance'), p('Void\'s Guidance')],
      [p('Elemental Balance', { sc: [0.2, 0.2, 0.18], scI: [0.2, 0.2, 0.72] }), p('Survivor\'s Edge', { cc: [0.1, 0.08, 0.07], sc: [0.1, 0.08, 0.07], scI: [0.1, 0.08, 0.28] }), p('Critical Parallel', { cc: [0.15, 0.14, 0.12], cm: 1 })]]),
    F(['Boar', 'Boar Prime'], 'Boar Incarnon Genesis', [
      [p('Reified Bane', { dmg: 10 }, { when: 'reloadEmpty', then: { dmg: 14 } }), p('Fortress Salvo', { dmg: 16 }, { when: 'armor450', then: { sum: { punchThrough: 4 } } })],
      [p('Ready Retaliation'), p('Mercenary Chamber', {}, NORMAL), p('Practiced Grip')],
      [p('Elemental Balance', { sc: 0.12, scI: 0.96 }), p('Critical Parallel', { cc: 0.2, cm: 0.5 }), p('Survivor\'s Edge', { cc: 0.1, sc: 0.06, scI: 0.48 })]]),
    F(['Boltor', 'Telos Boltor', 'Boltor Prime'], 'Boltor Incarnon Genesis', [
      [p('Hunter\'s Mantra', { dmg: [18, 4, 4] }, { when: 'channel', then: { sum: { punchThrough: 4 } } }), p('Crimson Overture', { dmg: [12, 0, 0] })],
      [p('Swift Deliverance'), p('Extended Volley', { mag: 20 }, NORMAL), p('Rapid Reinforcement', { reload: 0.6 })],
      [p('Elemental Balance', { sc: [0.2, 0.2, 0.18] }), p('Survivor\'s Edge', { cc: [0.08, 0.04, 0.1], sc: [0.08, 0.04, 0.1] }), p('Commodore\'s Fortune', { cc: [0.12, 0.06, 0.14] })]]),
    F(['Braton', 'MK1-Braton', 'Braton Vandal', 'Braton Prime'], 'Braton Incarnon Genesis', [
      [p('Daring Reverie', { dmg: [24, 28, 12, 4] }, { when: 'channel', then: { dmg: [30, 22, 34, 38] } }), p('Munitions Grit', { dmg: [14, 20, 8, 2], msPct: 0.2 }, { derive: { kind: 'multishotAmmo', pct: [0.6, 0.48, 0.58, 0.54] } })],
      [p('Mercenary Chamber', {}, NORMAL), p('Void\'s Guidance'), p('Gunsmoke Pick Up', {}, NORMAL)],
      [p('Critical Parallel', { cc: [0.16, 0.18, 0.16, 0.18], cm: [0.4, 0.5, 0.4, 0.2] }), p('Prelude of Might', { cm: [3.4, 3.3, 3.0, 3.0], ccBelow: 0.5 }), p('Survivor\'s Edge', { cc: [0.1, 0.12, 0.1, 0.1], sc: [0.12, 0.12, 0.12, 0.14] })]]),
    F(['Bronco', 'Bronco Prime'], 'Bronco Incarnon Genesis', [
      [p('Speeding Bullet', { dmg: [36, 30] }), p('Infused Shots', { dmg: [20, 16] }, { when: 'casting', then: { dmg: [40, 36] } })],
      [p('Kinetic Battle'), p('Practised Grip'), p('Extended Volley', { mag: 2 }, NORMAL)],
      [p('Enough for Everyone'), p('Commodore\'s Fortune', { cc: 0.2 }), p('Rain of Lead', { ms: 2 })]]),
    F(['Burston', 'Burston Prime'], 'Burston Incarnon Genesis', [
      [p('Forceful Finality', { dmg: 42 }, { derive: { kind: 'lastBurst', ms: 5, burst: 3, normalOnly: true } }), p('Fortress Salvo', { dmg: 42 }, { when: 'armor450', then: { sum: { punchThrough: 2 } } })],
      [p('Extended Volley', { mag: 21 }, NORMAL), p('Ready Retaliation'), p('Kinetic Battle')],
      [p('Reaver\'s Rapture', {}, { derive: { kind: 'reaver', per: 0.2, max: 5, burst: 3, normalOnly: true } }), p('Absolute Valor', { cc: 0.22 }), p('Fatal Affliction', PER_STATUS(0.4))]]),
    F(['Cestra'], 'Cestra Incarnon Genesis', [
      [p('Steadfast Grit', { dmg: 10 }, { when: 'shieldBreak', then: { cmMul: 3 } }), p('Fortress Salvo', { dmg: 10 }, { when: 'armor450', then: { msPct: 0.8 } })],
      [p('Rapid Reinforcement', { reload: 0.5 }), p('Slayer\'s Nerve'), p('Swift Deliverance')],
      [p('Survivor\'s Edge', { cc: 0.18 }), p('Deathtrap Trigger', { cm: 2 }), p('Wiseman\'s Regard', {}, { derive: { kind: 'scFromCc', k: 0.3, max: 0.4 } })]]),
    F(['Dera', 'Dera Vandal'], 'Dera Incarnon Genesis', [
      [p('Crimson Overture', { dmg: [8, 6] }), p('Paragon Essence', { dmg: [6, 4] }, { derive: STACK('fireRate', 0.05, 6, 5, 'status') })],
      [p('Swift Deliverance'), p('Extended Volley', { mag: [22, 30] }, NORMAL), p('Evolved Autoloader')],
      [p('Deathtrap Trigger', { cc: 0.14, cm: [0.6, 0.4] }), p('High Ground', {}, { derive: { kind: 'ccFromSc', k: 0.25, max: 0.35 } }), p('Elemental Balance', { sc: [0.18, 0.14] })]]),
    F(['Despair'], 'Despair Incarnon Genesis', [
      [p('Fatal Affliction', Object.assign({ dmg: 50 }, PER_STATUS(0.4))), p('Stalker\'s Vendetta', { dmg: 60 }, { when: 'incarnonSet', then: { msPct: 0.3 }, derive: { kind: 'multishotAmmo', pct: 1, onlyWhen: 'incarnonSet' } })],
      [p('Marksman\'s Focus'), p('Swift Deliverance'), p('Rapid Reinforcement', { reload: 1 })],
      [p('Elemental Balance', { sc: 0.24 }), p('Survivor\'s Edge', { cc: 0.12, sc: 0.12 }), p('Critical Parallel', { cc: 0.18, cm: 0.4 })]]),
    F(['Dread'], 'Dread Incarnon Genesis', [
      [p('Hitman\'s Opportunity', { dmg: 70 }, { derive: { kind: 'underHalf', x: 1 } }), p('Stalker\'s Resentment', { dmg: 50 }, { when: 'incarnonSet', then: { dmg: 50, fr: 0.5 } })],
      [p('Swift Deliverance'), p('Marksman\'s Focus'), p('Hitman\'s Hoard', {}, NORMAL)],
      [p('Survivor\'s Edge', { cc: 0.1, sc: 0.1 }), p('Elemental Balance', { sc: 0.24 }), p('Zeroed In', { cm: 1 })]]),
    F(['Dual Toxocyst'], 'Dual Toxocyst Incarnon Genesis', [
      [p('Carnage Reign', Object.assign({ dmg: 60 }, PER_STATUS(0.33))), p('Fevered Frenzy', { dmg: 50 }, { when: 'casting', then: { msPct: 1 } })],
      [p('Ready Retaliation'), p('Evolved Autoloader'), p('Marksman\'s Hand')],
      [p('Commodore\'s Fortune', { cc: 0.2 }), p('Neurotoxin', {}, { derive: { kind: 'headshotElement', pct: 0.7, dur: 3 }, note: 'the Toxin is counted as more of the hit (its weakness or resistance on the target is not)' }), p('Ripper Rounds', {}, { derive: { kind: 'kill', sum: { punchThrough: 3 } } })]]),
    F(['Furis', 'MK1-Furis'], 'Furis Incarnon Genesis', [
      [p('Haven Foray', { dmg: [28, 34] }, { when: 'overshields', then: { dmg: 30 } }), p('Stormburst', { dmg: [28, 34] }, { derive: STACK('msFlat', 0.4, 3, 2, 'electric') })],
      [p('Practiced Grip'), p('Extended Volley', { mag: 25 }, NORMAL), p('Executioner\'s Fortune')],
      [p('Headcracker', {}, { derive: STACK('fireRate', 0.05, 10, 2, 'headshot', 0.5) }), p('Prelude of Might', { cm: 3, ccBelow: 0.4 }), p('Elemental Balance', { sc: [0.28, 0.39] })]]),
    F(['Gammacor', 'Synoid Gammacor'], 'Gammacor Incarnon Genesis', [
      [p('Sage\'s Resolve', { dmg: 10 }, { when: 'channel', then: { msPct: 0.25 } }), p('Infused Shots', { dmg: 6 }, { when: 'casting', then: { dmg: 20 } })],
      [p('Evolved Autoloader'), p('Moonrise Velocity'), p('Extended Volley', { mag: 40 }, NORMAL)],
      [p('Critical Parallel', { cc: [0.2, 0.1], cm: 0.2 }), p('Survivor\'s Edge', { cc: [0.12, 0.06], sc: [0.1, 0.06] }), p('Elemental Balance', { sc: [0.2, 0.1] })]]),
    F(['Gorgon', 'Gorgon Wraith', 'Prisma Gorgon'], 'Gorgon Incarnon Genesis', [
      [p('Hunter\'s Mantra', { dmg: [10, 5, 5] }, { when: 'channel', then: { sum: { punchThrough: 3 } } }), p('Hoplite Virtue', { dmg: [10, 5, 5] }, { when: 'shieldBreak', then: { dmg: [13, 8, 8] } })],
      [p('Resonant Restore', {}, { when: 'reloadEmpty', then: { mag: 45 } }), p('Rapid Reinforcement', { reload: 0.5 }), p('Void\'s Guidance')],
      [p('Survivor\'s Edge', { cc: [0.08, 0.08, 0.02], sc: [0.09, 0.06, 0.06] }), p('Elemental Balance', { sc: [0.16, 0.14, 0.12] }), p('Absolute Valor', { cc: [0.14, 0.14, 0.06] })]]),
    F(['Kunai', 'MK1-Kunai'], 'Kunai Incarnon Genesis', [
      [p('Swift Conclusion', { dmg: [70, 80] }, { derive: { kind: 'underHalf', x: 2 } }), p('Sage\'s Resolve', { dmg: [80, 70] }, { when: 'channel', then: { msPct: 1 } })],
      [p('Swift Deliverance'), p('Extended Volley', { mag: 10 }, NORMAL), p('Rapid Reinforcement', { reload: 0.5 })],
      [p('Deathtrap Trigger', {}, { when: 'justSwitched', then: { cc: [0.4, 0.42], cm: [1.4, 1] } }), p('Accelerating Volley', {}, { derive: STACK('fireRate', 0.2, 5, 0.5, 'hit') }), p('Survivor\'s Edge', { cc: 0.12, sc: 0.12, scI: 0.06 })]]),
    F(['Lato', 'Lato Vandal', 'Lato Prime'], 'Lato Incarnon Genesis', [
      [p('Haven Foray', { dmg: [40, 22, 2] }, { when: 'overshields', then: { dmg: [40, 40, 34] } }), p('Reified Bane', { dmg: [30, 12, 2] }, { when: 'reloadEmpty', then: { dmg: [30, 30, 24] } })],
      [p('Void\'s Guidance'), p('Marksman\'s Gain', {}, NORMAL), p('Exact Penance', {}, NORMAL)],
      [p('Survivor\'s Edge', { cc: [0.2, 0.06, 0.04], sc: [0.12, 0.12, 0.10] }), p('Deathtrap Trigger', {}, { when: 'justSwitched', then: { cc: [0.5, 0.38, 0.30], cm: [3.2, 2.6, 2.3] } }), p('Carnage Reign', PER_STATUS(0.4))]]),
    F(['Latron', 'Latron Wraith', 'Latron Prime'], 'Latron Incarnon Genesis', [
      [p('Riddled Target', { dmg: [48, 12, 6] }, { derive: STACK('multishot', 0.25, 4, 8, 'puncture') }), p('Swift Punishment', { dmg: [48, 12, 6] }, { when: 'sprint', then: PER_STATUS(0.3) })],
      [p('Marksman\'s Hand'), p('Extended Volley', { mag: 15 }, NORMAL), p('Marksman\'s Focus')],
      [p('Flensing Spikes', {}, { cond: '20% armour stripped per Puncture status (armour strip: not counted yet)' }), p('Deadhead', { sum: { headshotMultiplier: 1 } }), p('Critical Parallel', { cc: [0.3, 0.24, 0.24], cm: [0.6, 0.2, 0.2] })]]),
    F(['Lex', 'Lex Prime'], 'Lex Incarnon Genesis', [
      [p('Hoplite Virtue', { dmg: [80, 20] }, { when: 'shieldBreak', then: { dmg: 80 } }), p('Trusty Sidearm', { dmg: [80, 20] })],
      [p('Lex Talionis'), p('Extended Volley', { mag: 10 }, NORMAL), p('Ready Retaliation')],
      [p('Executioner\'s Dawn', {}, { when: 'justSwitched', then: { sum: { headshotMultiplier: 1 } } }), p('Elemental Balance', { sc: [0.4, 0.3] }), p('Critical Parallel', { cc: [0.2, 0.19], cm: 0.4 })]]),
    F(['Miter'], 'Miter Incarnon Genesis', [
      [p('Swift Sawblades', { dmg: 77 }, { when: 'channel', then: { fr: 0.7 } }), p('Plentiful Mayhem', { dmg: 57 }, { derive: { kind: 'multishotAmmo', flat: 20 } })],
      [p('Swift Deliverance'), p('Ready Retaliation'), p('Mercenary Chamber', {}, NORMAL)],
      [p('Sawblade Storm', {}, Object.assign({ cond: 'a bigger blast on a 1 s charge (not counted yet)' }, NORMAL)), p('Commodore\'s Fortune', { cc: 0.22 }), p('Critical Parallel', { cc: 0.12, sc: 0.12 })]]),
    F(['Paris', 'MK1-Paris', 'Paris Prime'], 'Paris Incarnon Genesis', [
      [p('Deadly Pace', { dmg: [40, 50, 20] }, { when: 'sprint', then: { fr: 0.8 } }), p('Guardian\'s Might', { dmg: [40, 50, 20] }, { when: 'overshields', then: { dmg: [52, 40, 74] } })],
      [p('Ardent Trigger', {}, { derive: { kind: 'punchHit', sum: { fireRate: 0.4 } } }), p('Marksman\'s Focus'), p('Swift Deliverance')],
      [p('Vicious Promise', {}, { derive: { kind: 'firstHit', cc: 0.4, cm: 2 } }), p('Elemental Balance', { sc: 0.6 }), p('Striking Succession', {}, { derive: STACK('dmgFlat', 15, 4, 3, 'hit') })]]),
    F(['Sicarus', 'Sicarus Prime'], 'Sicarus Incarnon Genesis', [
      [p('Feigned Retreat', { dmg: [50, 40] }, { derive: { kind: 'underHalf', x: 0.4 } }), p('King\'s Gambit', { dmg: [50, 40] }, { derive: { kind: 'kingsGambit', ccPct: 1.5 } })],
      [p('Void\'s Guidance'), p('Rapid Reinforcement', { reload: 0.5 }), p('Extended Volley', { mag: [9, 12] }, NORMAL)],
      [p('Commodore\'s Fortune', { cc: [0.18, 0.14] }), p('Survivor\'s Edge', { cc: [0.12, 0.09], sc: [0.12, 0.09] }), p('Wiseman\'s Regard', {}, { derive: { kind: 'scFromCc', k: 0.3, max: 0.4 } })]]),
    F(['Soma', 'Soma Prime'], 'Soma Incarnon Genesis', [
      [p('Fortress Salvo', { dmg: 12 }, { when: 'armor450', then: { sum: { punchThrough: 4 } } }), p('Fortifying Bloodshed', { dmg: 10 })],
      [p('Kinetic Battle'), p('Practiced Grip'), p('Rapid Reinforcement', { reload: 0.5 })],
      [p('Fresh Havoc', {}, { when: 'reloadEmpty', then: { dmg: 12 } }), p('Fatal Affliction', PER_STATUS(0.4)), p('Zeroed In', { cm: 0.6 })]]),
    F(['Strun', 'MK1-Strun', 'Strun Wraith', 'Strun Prime'], 'Strun Incarnon Genesis', [
      [p('Tenno Targeting', { dmg: [54, 68, 24, 2] }, { when: 'channel', then: { sum: { punchThrough: 4 } } }), p('Blazing Barrel', { dmg: [54, 68, 24, 2] }, { derive: { kind: 'barrel', per: 0.05, max: 5, flat: true } })],
      [p('Rapid Reinforcement', { reload: 0.6 }), p('Galvanic Reload', {}, NORMAL), p('Swift Deliverance')],
      [p('Elemental Balance', { sc: [0.11, 0.11, 0.10, 0.113], scI: [1.32, 1.10, 1.0, 1.36] }), p('Commodore\'s Fortune', { cc: [0.16, 0.10, 0.12, 0.12] }), p('Brutal Edge', { cc: [0.04, 0.02, 0.04, 0.04], sc: [0.04, 0.02, 0.048, 0.04], scI: [0.48, 0.20, 0.48, 0.48] })]]),
    F(['Stug'], 'Stug Incarnon Genesis', [
      [p('Blazing Barrel', { dmgAll: 175 }, { derive: { kind: 'barrel', per: 0.05, max: 10 } }), p('Overcharge Blast', { dmgAll: 300 }, { when: 'energy700', then: { radiusPct: 0.5 } })],
      [p('Rapid Reinforcement', { reload: 0.5 }), p('Swift Deliverance'), p('Resonant Restore', {}, { when: 'reloadEmpty', then: { mag: 30 } })],
      [p('Survivor\'s Edge', { cc: 0.15, sc: 0.15 }), p('Deathtrap Trigger', { cc: 0.25, cm: 1.5 }), p('Elemental Dominance', { sc: 0.2, scI: 0.4 })]]),
    F(['Sybaris', 'Dex Sybaris', 'Sybaris Prime'], 'Sybaris Incarnon Genesis', [
      [p('Well Rehearsed', { dmg: [20, 15, 15] }, { derive: STACK('dmgFlat', 5, 3, 0, 'consecutive') }), p('Blazing Barrel', { dmg: [20, 15, 15] }, { derive: { kind: 'barrel', per: 0.05, max: 10 } })],
      [p('Extended Volley', { mag: [8, 10, 12] }, NORMAL), p('Ready Retaliation'), p('Marksman\'s Hand')],
      [p('Elemental Dominance', { sc: [0.15, 0.15, 0.08], scI: [0.3, 0.3, 0.16] }), p('Reaver\'s Rapture', {}, { derive: { kind: 'reaver', per: 0.2, max: 4, burst: 4 } }), p('Survivor\'s Edge', { cc: 0.05, sc: 0.1 })]]),
    F(['Torid'], 'Torid Incarnon Genesis', [
      [p('Final Fusillade', { dmg: 51 }, { derive: { kind: 'lastShot', ms: 3 } }), p('Plentiful Mayhem', { dmg: 31 }, { derive: { kind: 'multishotAmmo', pct: 0.6 } })],
      [p('Swift Deliverance'), p('Renewed Horror', {}, Object.assign({ when: 'reloadEmpty', then: { cloudFirstShot: 1 } }, NORMAL)), p('Extended Volley', { mag: 9 }, NORMAL)],
      [p('Commodore\'s Fortune', { cc: 0.2 }), p('Survivor\'s Edge', { cc: 0.15, sc: 0.15 }), p('Elemental Balance', { sc: 0.34 })]]),
    F(['Vasto', 'Vasto Prime'], 'Vasto Incarnon Genesis', [
      [p('Lone Gun', { dmg: [66, 24] }, { when: 'noPrimary', then: { dmg: 40, mag: 14 } }), p('Deathtrap Trigger', { dmg: [66, 24] }, { when: 'justSwitched', then: { cc: 0.3, cm: [2.2, 0.8] } })],
      [p('Extended Volley', { mag: 6 }, NORMAL), p('Marksman\'s Hand'), p('Awakened Readiness', {}, NORMAL)],
      [p('Commodore\'s Fortune', { cc: [0.16, 0.18] }), p('Survivor\'s Edge', { cc: 0.1, sc: 0.1 }), p('Reaper\'s Plenty', {}, NORMAL)]]),
    F(['Vectis', 'Vectis Prime'], 'Vectis Incarnon Genesis', [
      [p('Inciting Incident', { dmg: [100, 200] }, { when: 'channel', then: { sum: { punchThrough: 2 } } }), p('Lone Enforcer', { dmg: [75, 150] }, { derive: { kind: 'noEnemyNear', msPct: 0.25 } })],
      [p('Rapid Reinforcement', { reload: 0.6 }), p('Marksman\'s Hand'), p('Silent Running')],
      [p('Deadhead', { sum: { headshotMultiplier: 0.25 } }), p('Critical Parallel', { cc: [0.1, 0.08], cm: 0.5 }), p('Survivor\'s Edge', {}, { derive: { kind: 'scFromCc', k: 0.3, max: 0.4 } })]]),
    F(['Zylok', 'Zylok Prime'], 'Zylok Incarnon Genesis', [
      [p('Precision\'s Payoff', { dmg: [76, 30] }, { derive: Object.assign(STACK('dmgFlat', 20, 3, 0, 'consecutive'), { normalOnly: true }) }), p('Mauler\'s Magazine', { dmg: [76, 30] }, { when: 'reloadEmpty', then: { cm: 2 } })],
      [p('Extended Volley', { mag: [12, 18] }, NORMAL), p('Rapid Reinforcement', { reload: 0.5 }), p('Void\'s Guidance')],
      [p('Survivor\'s Edge', { cc: [0.2, 0.22], sc: [0.2, 0.16] }), p('Commodore\'s Fortune', { cc: [0.32, 0.3] }), p('Fatal Affliction', PER_STATUS(0.4))]]),
    // Incarnon guns (their own pages): five tiers from EVO2; "flat after mods" crit and status are counted as base.
    F(['Felarx'], 'Felarx', [
      [p('Attuned Accuracy'), p('Kinetic Baffle'), p('Frictionless Flight')],
      [p('Dual-Mode Chamber', { sum: { punchThrough: 2 } }, Object.assign({ note: 'every other shell +4 m punch-through, counted as +2 m (the other mode, projectile speed, is not)' }, NORMAL)), p('Evolved Autoloader'), p('Mounting Momentum', {}, Object.assign({ derive: { kind: 'momentum', per: 0.1, max: 99 } }, NORMAL))],
      [p('Brutal Edge', { cc: 0.1, sc: 0.1 }), p('Incarnon Catalyst', { chargeGain: 0.5 }), p('Racking Wrath', { sc: 0.2, cc: -0.1 })],
      [p('Devastating Attrition', {}, { derive: { kind: 'attrition', chance: 0.5, bonus: 20 } }), p('Ruptured Plentitude', {}, NORMAL), p('Agile Executor')]]),
    F(['Laetum'], 'Laetum', [
      [p('Marksman\'s Hand'), p('Rapid Wrath', { fr: 0.2 }), p('Raptor\'s Chase')],
      [p('Lethal Rearmament'), p('Awakened Readiness', {}, NORMAL), p('Feather of Justice', {}, NORMAL)],
      [p('Caput Mortuum', { sum: { headshotMultiplier: 0.5 } }), p('Incarnon Efficiency', { chargeGain: 0.5 }), p('Elemental Excess', { sc: 0.2, cc: -0.1 })],
      [p('Devouring Attrition', {}, { derive: { kind: 'attrition', chance: 0.5, bonus: 20 } }), p('Reaper\'s Plenty', {}, NORMAL), p('Overwhelming Attrition', {}, { derive: { kind: 'overwhelming', per: 4, max: 3, dur: 10 } })]]),
    F(['Onos'], 'Onos', [
      [p('Marksman\'s Hand'), p('Rapid Wrath', { fr: 0.25 }), p('Swift Deliverance')],
      [p('Extended Volley', { mag: 10 }, NORMAL), p('Rapid Reinforcement', { reload: 0.3 }), p('Hunter\'s Rearmament', {}, NORMAL)],
      [p('Lethal Lance', {}, { derive: { kind: 'kill', sum: { punchThrough: 2.5 } } }), p('Incarnon Efficiency', { chargeGain: 0.5 }), p('Elemental Excess', { sc: 0.2, cc: -0.1 })],
      [p('Sequential Skullbuster', {}, { derive: STACK('headshotMultiplier', 0.3, 4, 0, 'consecutive') }), p('Impaler\'s Ferocity', {}, { derive: { kind: 'punchHit', sum: { damage: 2 } } }), p('Devastation Cascade', { ccMul: 3.5, cmMul: 3.5 }, { mode: 'form', attack: 'Charge', attackLabel: 'the charged blast', note: 'the 50 stacks taken as reached (the held beam hits many times before a charged blast)' })]]),
    F(['Phenmor'], 'Phenmor', [
      [p('Void\'s Guidance'), p('Rapid Wrath', { fr: 0.2 }), p('Swift Deliverance')],
      [p('Retribution\'s Vessel', { magPct: 0.5 }, NORMAL), p('Ready Retaliation'), p('Executioner\'s Fortune', {}, NORMAL)],
      [p('Survivor\'s Edge', { cc: 0.1, sc: 0.1 }), p('Incarnon Efficiency', { chargeGain: 0.5 }), p('Elemental Excess', { sc: 0.2, cc: -0.1 })],
      [p('Devouring Attrition', {}, { derive: { kind: 'attrition', chance: 0.5, bonus: 20 } }), p('Spiteful Defilement', {}, { derive: { kind: 'lowStatus', cm: 1 } }), p('Lingering Judgement', {}, { derive: STACK('headshotMultiplier', 0.5, 1, 1, 'headshot') })]]),

    // ---- Melee (14 Genesis adapters: EVO2-EVO4; 4 Incarnon melee weapons: EVO2-EVO5) ----
    F(['Skana', 'Prisma Skana', 'Skana Prime'], 'Skana Incarnon Genesis', [
      [p('Guardian\'s Promise', { dmg: [100, 100, 10] }, { when: 'overshields', then: { sum: { heavyEfficiency: 0.8 } } }), p('Wartime Nerve', { dmg: [90, 90, 10] })],
      [p('Orokin Reach', { sum: { range: 0.4 } }), p('Resolute Force'), p('Swift Break', { sum: { windUp: 0.5 } })],
      [p('Survivor\'s Edge', { cc: [0.12, 0.12, 0.02], sc: [0.10, 0.10, 0.04] }), p('Elemental Excess', { sc: [0.2, 0.2, 0.1] }), p('Absolute Valor', { cc: [0.25, 0.25, 0.04] })]]),
    F(['Bo', 'MK1-Bo', 'Bo Prime'], 'Bo Incarnon Genesis', [
      [p('Stalwart Oak', { dmg: [110, 90, 34] }), p('Swordsman\'s Flourish', { dmg: [100, 85, 30] }, { when: 'meleeOnly', then: { sum: { extraComboChance: 1 } } })],
      [p('Orokin Reach', { sum: { range: 0.5 } }), p('Overhand', { sum: { heavyEfficiency: 0.2 } }), p('Swordsman\'s Celerity')],
      [p('Flashing Bleed', { slashOnImpact: 0.4 }, { note: 'the Bleed\'s own damage counts only in the status fight' }), p('Subtle Force', { cc: [0.12, 0.15, 0.06], sc: [0.12, 0.15, 0.06] }), p('Absolute Dominion', { sc: [0.34, 0.38, 0.30] })]]),
    F(['Ack & Brunt'], 'Ack & Brunt Incarnon Genesis', [
      [p('Templar\'s Wrath', { dmg: 150 }, { when: 'armor450', then: { sum: { heavyEfficiency: 0.7 } } }), p('Shieldmaiden\'s Rush', { dmg: 150 })],
      [p('Orokin Reach', { sum: { range: 0.7 } }), p('Abiding Hold'), p('Swift Break', { sum: { windUp: 0.7 } })],
      [p('Rogue Readiness'), p('Absolute Valor', { cc: 0.17 }), p('Versatile Creed', { cc: 0.09, sc: 0.09 })]]),
    F(['Anku'], 'Anku Incarnon Genesis', [
      [p('Edge of Justice', { dmg: 50 }, { when: 'meleeOnly', then: { fr: 0.4 } }), p('Guardian\'s Promise', { dmg: 50 }, { when: 'overshields', then: { sum: { heavyEfficiency: 0.8 } } })],
      [p('Standoff'), p('Swordsman\'s Celerity'), p('Swift Break', { sum: { windUp: 0.6 } })],
      [p('Absolute Dominion', { sc: 0.2 }), p('Subtle Force', { cc: 0.06, sc: 0.14 }), p('Absolute Valor', { cc: 0.12 })]]),
    F(['Ceramic Dagger'], 'Ceramic Dagger Incarnon Genesis', [
      [p('Gun and Blade', { dmg: 100 }), p('Breacher\'s Opportunity', { dmg: 120 }, { when: 'shieldBreak', then: { dmg: 80 } })],
      [p('Orokin Reach', { sum: { range: 1 } }), p('Adept Reflexes'), p('Rogue Readiness')],
      [p('Red Right Hand', {}, { derive: { kind: 'firstHit', cm: 2, onlyWhen: 'justSwitched' } }), p('Absolute Dominion', { sc: 0.3 }), p('Absolute Valor', { cc: 0.3 })]]),
    F(['Destreza', 'Destreza Prime'], 'Destreza Incarnon Genesis', [
      [p('Weighted Impetus', {}, { cond: 'base damage: the page says it applies to neither melee nor rapiers', derive: { kind: 'kill', sum: { windUp: 1 } } }), p('Piercing Stature', {}, { cond: 'base damage: as Weighted Impetus', derive: STACK('statusChance', 0.2, 5, 6, 'puncture') })],
      [p('Orokin Reach', { sum: { range: 1 } }), p('Overhand', { sum: { heavyEfficiency: 0.3 } }), p('Adept Reflexes')],
      [p('Absolute Dominion', { sc: [0.2, 0.16] }), p('Critical Forte', { cm: [1.2, 0.6] }), p('Decisive Stature', {}, { derive: { kind: 'ccFromSc', k: 0.25, max: 0.35 } })]]),
    F(['Dual Ichor'], 'Dual Ichor Incarnon Genesis', [
      [p('Alchemist\'s Wrath', { dmg: 90 }), p('Ronin\'s Rush', { dmg: 90 }, { when: 'meleeOnly', then: { fr: 0.3 }, cond: '+30% attack speed after a neutral combo\'s last strike (counted with "only melee")' })],
      [p('Orokin Reach', { sum: { range: 0.6 } }), p('Resolute Force'), p('Swift Break', { sum: { windUp: 1 } })],
      [p('Absolute Valor', { sc: 0.34 }), p('Poison Parasite'), p('Universal Readiness')]]),
    F(['Furax', 'MK1-Furax', 'Furax Wraith'], 'Furax Incarnon Genesis', [
      [p('Swordsman\'s Flourish', { dmg: [110, 100, 65] }, { when: 'meleeOnly', then: { sum: { extraComboChance: 1 } } }), p('Kill Joy', { dmg: [90, 80, 55] }, { derive: { kind: 'crowdNear', stat: 'fireRate', per: 0.1, max: 5, radius: 6 } })],
      [p('Moonrise Velocity', { sum: { range: 1 } }), p('Overhand', { sum: { heavyEfficiency: 0.2 } }), p('Standoff')],
      [p('Flashing Bleed', { slashOnImpact: 0.4 }, { note: 'the Bleed\'s own damage counts only in the status fight' }), p('Kinetic Killer', {}, { cond: 'x4 crit multiplier on slide attacks (the planner has no slide attacks)' }), p('Absolute Dominion', { sc: [0.24, 0.22, 0.14] })]]),
    F(['Hate'], 'Hate Incarnon Genesis', [
      [p('Swordsman\'s Flourish', { dmg: 30 }, { when: 'meleeOnly', then: { sum: { extraComboChance: 1 } } }), p('Stalker\'s Legacy', { dmg: 30 })],
      [p('Orokin Reach', { sum: { range: 0.8 } }), p('Swift Break', { sum: { windUp: 0.6 } }), p('Resolute Force')],
      [p('Absolute Valor', { cc: 0.1 }), p('Absolute Dominion', { sc: 0.2 }), p('Subtle Force', { cc: 0.06, sc: 0.1 })]]),
    F(['Magistar', 'Sancti Magistar'], 'Magistar Incarnon Genesis', [
      [p('Crushing Verdict', { dmg: [100, 20] }, { when: 'channel', then: { followPct: 0.4 } }), p('Edge of Justice', { dmg: [100, 20] }, { when: 'meleeOnly', then: { fr: 0.4 } })],
      [p('Seismic Slam', { slamPct: 1 }), p('Orokin Reach', { sum: { range: 1.4 } }), p('Swift Break', { sum: { windUp: 0.3 } })],
      [p('Flashing Bleed', { slashOnImpact: 0.5 }, { note: 'the Bleed\'s own damage counts only in the status fight; the wiki notes it procs at most once a hit' }), p('Subtle Force', { cc: 0.08, sc: 0.08 }), p('Critical Parallel', { cc: [0.16, 0.12], cm: [1, 0.2] })]]),
    F(['Nami Solo'], 'Nami Solo Incarnon Genesis', [
      [p('Brigand\'s Frenzy', { dmg: 80 }, { when: 'justSwitched', then: { fr: 0.3 } }), p('Master\'s Flourish', { dmg: 80 })],
      [p('Lone Blade', {}, { when: 'meleeOnly', then: { followPct: 0.6 } }), p('Swift Break', { sum: { windUp: 0.5 } }), p('Resolute Force')],
      [p('Absolute Valor', { cc: 0.21 }), p('Versatile Creed', { cc: 0.14, sc: 0.14 }), p('Absolute Dominion', { sc: 0.3 })]]),
    F(['Obex', 'Prisma Obex'], 'Obex Incarnon Genesis', [
      [p('Balanced Stagger', {}, { cond: 'base damage: the page says it does not work' }), p('Armored Finisher', {}, { cond: 'finisher damage with Armor over 450; base damage does not work (not counted)' })],
      [p('Rapid Conclusion'), p('Orokin Reach', { sum: { range: 1.2 } }), p('Standoff')],
      [p('Subtle Force', { cc: 0.1, sc: [0.18, 0.12] }), p('Absolute Dominion', { sc: [0.28, 0.20] }), p('Critical Coefficient', { cm: 0.6, cmI: 1.2 })]]),
    F(['Okina', 'Okina Prime'], 'Okina Incarnon Genesis', [
      [p('Seeing Red', {}, { cond: 'base damage goes to the form\'s daggers, not the swings (not counted)' }), p('Synergist Surety', {}, { cond: 'base damage to the daggers; status damage on crits (not counted)' })],
      [p('Orokin Reach', { sum: { range: 1 } }), p('Standoff'), p('Swordsman\'s Celerity')],
      [p('Commodore\'s Fortune', { cc: [0.12, 0.06] }), p('Alchemy of War', { sc: [0.16, 0.12], sum: { statusDuration: 0.25 } }), p('Survivor\'s Edge', { cc: [0.06, 0.02], sc: [0.10, 0.08] })]]),
    F(['Sibear'], 'Sibear Incarnon Genesis', [
      [p('Master\'s Shatter', { dmg: 20 }), p('Thane\'s Wrath', { dmg: 20 }, { when: 'armor450', then: { dmg: 40 } })],
      [p('Orokin Reach', { sum: { range: 1 } }), p('Kinetic Harmony', { sum: { windUp: 0.6 } }), p('Resolute Force')],
      [p('Mounting Avalanche'), p('Absolute Valor', { cc: 0.25 }), p('Red Right Hand', {}, { derive: { kind: 'firstHit', cm: 2, onlyWhen: 'justSwitched' } })]]),
    F(['Praedos'], 'Praedos', [
      [p('Seismic Slam', { slamPct: 0.5 }), p('Whirling Flurry', { fr: 0.2 }), p('Drifting Grace')],
      [p('Shockwave Synergy'), p('Reaching Lunge'), p('Adept Reflexes')],
      [p('Swift Transmute'), p('Evolved Ascension'), p('Vaulting Leap')],
      [p('Transfigured Momentum'), p('Kinetic Harmony', { sum: { windUp: 1 } }), p('Universal Readiness')]]),
    F(['Innodem'], 'Innodem', [
      [p('Orokin Reach', { sum: { range: 0.5 } }), p('Bladed Harmony', { fr: 0.25 }), p('Striking Swiftness')],
      [p('Hawk Momentum'), p('Skyborne Hunter'), p('Blade Twister', {}, { cond: '+60% finisher damage (the planner has no finishers)' })],
      [p('Incarnon Imago'), p('Swooping Lunge', {}, { cond: '+50% melee damage for 10 s after airborne kills, up to 3 stacks (the planner has no aerial attacks)' }), p('Protracted Execution')],
      [p('Blood Anointed'), p('Stunning Brutality'), p('Armed Inspiration')]]),
    F(['Ruvox'], 'Ruvox', [
      [p('Orokin Reach', { sum: { range: 1 } }), p('Lethal Impetus', {}, { derive: { kind: 'kill', fr: 0.45 } }), p('Gathering Momentum')],
      [p('Shockwave Synergy'), p('Seismic Slam', { slamPct: 0.6 }), p('Adept Reflexes')],
      [p('Swift Transmute'), p('Ternary Vault'), p('Inspiring Execution')],
      [p('Brutal Efficiency'), p('Vulnerability Serum', {}, { derive: { kind: 'impaled', sc: 0.35 } }), p('Permanent Perforation', {}, { cond: '5 Puncture statuses on impaled enemies (not counted: the planner counts statuses from the weapon\'s own hits)' })]]),
    F(['Thalys'], 'Thalys', [
      [p('Dreadful Reach', {}, { derive: STACK('range', 0.1, 20, 8, 'status') }), p('Whirling Flurry', { fr: 0.2 }), p('Raging Drift')],
      [p('Nimble Scythe'), p('Echoes of Rage'), p('Adept Reflexes')],
      [p('Swift Transmute'), p('Vaulting Leap'), p('Devastating Mercy')],
      [p('Explosive Growth', {}, { cond: 'shards grow up to 3 times and erupt at x2 (how fast they grow is not given: not counted)' }), p('Chain Shatter', { shardHeavy: 2 }, { mode: 'form' }), p('Void Splinters', { shardScale: 0.5 }, { mode: 'form', cond: '+100% crit chance on the shards is not counted' })]])
  ];

  // Melee Incarnon forms (no attack-table rows: what the pages give). sum: added to the weapon engine's sums in the
  // form; convert: damage moved from one type to another; extra: what the form adds that is not counted.
  // hits (s35, plan 20 11b item 3): the extra attacks a form adds that the pages give numbers for, counted by
  // PantheonPlanner.formExtras: on 'hit' | 'heavy' | 'heavySlam' | 'kill'; damage (base) or base (x the weapon's base
  // damage); count; radius or line (through every body). A damage array is per variant, in `weapons` order.
  const GENESIS_FORM = { sum: { damage: 1 }, entry: '6x combo, then a heavy attack', entryCombo: 6, seconds: 180 };
  const MF = (weapons, source, more) => ({ weapons, source, form: Object.assign({}, GENESIS_FORM, more, { sum: Object.assign({}, GENESIS_FORM.sum, (more || {}).sum) }) });
  const MELEE_FORMS = [
    MF(['Skana', 'Prisma Skana', 'Skana Prime'], 'Skana Incarnon Genesis', { extra: 'stuns enemies within 10 m on entering' }),
    MF(['Bo', 'MK1-Bo', 'Bo Prime'], 'Bo Incarnon Genesis', { sum: { range: 4, heavyEfficiency: 0.5 } }),
    MF(['Ack & Brunt'], 'Ack & Brunt Incarnon Genesis', { extra: 'spectral axes on aerial and slide attacks (149, then 303 Heat over 5 m; the planner has no aerial or slide attacks)' }),
    MF(['Anku'], 'Anku Incarnon Genesis', { extra: '+3 range and forced Slash for 6 s after slide attacks' }),
    MF(['Ceramic Dagger'], 'Ceramic Dagger Incarnon Genesis', { extra: 'heavy attacks throw 2 exploding daggers (damage not given)' }),
    MF(['Destreza', 'Destreza Prime'], 'Destreza Incarnon Genesis', { hits: [{ name: 'rapiers', on: 'heavy', damage: [711, 765], count: 5, line: true }] }),
    MF(['Dual Ichor'], 'Dual Ichor Incarnon Genesis', { hits: [{ name: 'Toxin field', on: 'kill', damage: 350, radius: 4 }] }),
    MF(['Furax', 'MK1-Furax', 'Furax Wraith'], 'Furax Incarnon Genesis', { hits: [{ name: 'Heat field', on: 'heavySlam', damage: 350, radius: 5 }] }),
    MF(['Hate'], 'Hate Incarnon Genesis', { extra: 'forward and neutral combos launch exploding blades (3 m; damage not given)' }),
    MF(['Magistar', 'Sancti Magistar'], 'Magistar Incarnon Genesis', { sum: { windUp: 0.5 }, extra: '+30 initial combo' }),
    MF(['Nami Solo'], 'Nami Solo Incarnon Genesis', { sum: { range: 3 } }),
    MF(['Obex', 'Prisma Obex'], 'Obex Incarnon Genesis', { seconds: 90, extra: 'finishers hit everything within 12 m (the planner has no finishers)' }),
    MF(['Okina', 'Okina Prime'], 'Okina Incarnon Genesis', { extra: 'kills send up to 6 seeking daggers (Cold, 4 m; damage not given)' }),
    MF(['Sibear'], 'Sibear Incarnon Genesis', { sum: { windUp: 0.5 }, extra: 'heavy slams leave a Cold field for 4 s' }),
    { weapons: ['Praedos'], source: 'Praedos', form: { sum: { range: 3, fireRate: 0.4 }, entry: '5x combo, then a heavy attack', entryCombo: 5, seconds: 90 } },
    { weapons: ['Innodem'], source: 'Innodem', form: { sum: { range: 3, fireRate: 0.4 }, entry: '5x combo, then a heavy attack', entryCombo: 5, seconds: 90, extra: 'aim-glide attacks launch 360 Radiation projectiles through every body (the planner has no aerial attacks)' } },
    { weapons: ['Ruvox'], source: 'Ruvox', form: { sum: { range: 3 }, convert: { Impact: 'Puncture' }, entry: '6x combo, then a heavy attack', entryCombo: 6, seconds: 90, extra: 'heavy slams impale enemies within 8 m; -35% max attack speed (not counted: the page does not say against what)' } },
    { weapons: ['Thalys'], source: 'Thalys', form: { sum: { range: 3, fireRate: 0.4 }, entry: '6x combo, then a heavy attack', entryCombo: 6, seconds: 90, hits: [{ name: 'shards', on: 'hit', base: 0.75, shard: true }] } }
  ];

  // The family a weapon (DE's name) belongs to, and its index among the variants; or null.
  function familyOf(name) {
    for (const f of FAMILIES) { const i = f.weapons.indexOf(name); if (i >= 0) return { family: f, variant: i }; }
    return null;
  }
  const valueAt = (v, i) => (Array.isArray(v) ? v[i] : v);
  const resolve = (o, i) => {
    if (!o) return null;
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      if (k === 'sum') { out.sum = {}; for (const [s, x] of Object.entries(v)) out.sum[s] = valueAt(x, i); continue; }
      if (k === 'kind' || k === 'stat' || k === 'rate' || k === 'onlyWhen' || typeof v === 'boolean') { out[k] = v; continue; }
      const x = valueAt(v, i);
      if (x != null) out[k] = x;
    }
    return out;
  };
  // Plan 20 step 5 (s50): what a weapon's Incarnon costs, from the wiki's page for it (`table` is
  // app/data/wiki/incarnon-icons.json's data; `costs` there is written by tools/data/update_incarnon_icons.py):
  // { page, install: [{ count, name }], platinum, challenges: [text] }, or null when the weapon has no Incarnon or
  // the table says nothing about its page.
  function pageOf(name) {
    const gun = familyOf(name), form = gun ? null : MELEE_FORMS.find(f => f.weapons.includes(name));
    return gun ? gun.family.source : form ? form.source : null;
  }
  function costsOf(table, name) {
    const page = pageOf(name), c = page && table && table.costs ? table.costs[page] : null;
    if (!c) return null;
    return { page, install: (c.install || []).map(x => ({ count: Number(x[0]) || 0, name: String(x[1]) })), platinum: c.platinum > 0 ? Number(c.platinum) : null, challenges: (c.challenges || []).map(String) };
  }
  // The same in words, for a card: "Installing it takes 20 Pathos Clamp, 60 Rune Marrow and 60 Tasoma Extract ...".
  function costsText(c) {
    if (!c) return '';
    const list = a => (a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a.join(''));
    const out = [];
    if (c.install.length) out.push('Installing it takes ' + list(c.install.map(x => x.count.toLocaleString(PantheonFormat.locale()) + ' ' + x.name)) + (c.platinum ? ' (or ' + c.platinum + ' platinum once from Cavalero, with those resources included)' : '') + '.');
    if (c.challenges.length) out.push((c.challenges.length === 1 ? 'Its challenge: ' : 'Its ' + c.challenges.length + ' challenges, one for each step of evolutions: ') + c.challenges.map((t, i) => (c.challenges.length > 1 ? (i + 1) + '. ' : '') + t.replace(/\.\)$/, ')').replace(/\.$/, '')).join('; ') + '.');
    return out.join(' ');
  }
  // (s52) The install costs against what an account holds. find(name) -> { id, have } for a thing the game data
  // knows by that name, or null. Returns { rows: [{ name, count, id (or null), have (or null: not known), short }],
  // short: the rows still short, unknown: how many names the game data does not know, ready: nothing short or unknown }.
  function costsHeld(c, find) {
    const rows = ((c && c.install) || []).map(x => {
      const hit = find ? find(x.name) : null, have = hit && hit.have != null ? Math.max(0, Number(hit.have) || 0) : null;
      return { name: x.name, count: x.count, id: hit ? hit.id : null, have: hit ? (have == null ? 0 : have) : null, short: hit ? Math.max(0, x.count - (have || 0)) : null };
    });
    const short = rows.filter(r => r.short > 0), unknown = rows.filter(r => r.id == null).length;
    return { rows, short, unknown, ready: rows.length > 0 && !short.length && !unknown };
  }
  // A weapon's perk tiers with its own values: [[{ id, tier (2...), name, fx, when, then, derive, cond, mode }]].
  function tiersFor(name) {
    const at = familyOf(name);
    if (!at) return [];
    return at.family.tiers.map((choices, t) => choices.map(c => ({
      id: 'evo' + (t + 2) + ':' + c.name, tier: t + 2, name: c.name, fx: resolve(c.fx, at.variant) || {},
      when: c.when || null, then: resolve(c.then, at.variant), derive: resolve(c.derive, at.variant),
      cond: c.cond || '', note: c.note || '', mode: c.mode || 'both', attack: c.attack || null, attackLabel: c.attackLabel || c.attack || null, source: at.family.source
    })));
  }
  // The evolutions chosen on an account's weapon, from its record's SkillTree (PantheonAccount's skillTree): one perk
  // (tiersFor's) or null per tier that has a choice. The string has one digit per evolution, Evolution I first, each
  // the chosen option counted from 0 in the order the game lists them, which is the order of the table here (the
  // owner's account against his game, 2026-11-26: Dera Vandal '0001' = Crimson Overture, Swift Deliverance, High
  // Ground; Telos Boltor '0120' = Crimson Overture, Rapid Reinforcement, Elemental Balance).
  function fromSkillTree(name, tree) {
    const t = typeof tree === 'string' ? tree : '';
    return tiersFor(name).map(choices => { const no = choices[0] ? choices[0].tier : 0, d = no >= 1 && /\d/.test(t[no - 1] || '') ? Number(t[no - 1]) : -1; return choices[d] || null; });
  }
  // A melee weapon's Incarnon form, or null.
  function meleeFormOf(name) {
    const f = MELEE_FORMS.find(x => x.weapons.includes(name));
    if (!f) return null;
    const i = f.weapons.indexOf(name);
    const out = Object.assign({ source: f.source }, f.form);
    if (f.form.hits) out.hits = f.form.hits.map(h => Object.assign({}, h, { damage: valueAt(h.damage, i) }));
    return out;
  }
  // A melee form's extra attacks with the chosen perks (Thalys: Void Splinters halves the shards, Chain Shatter
  // detonates them on heavy attacks for 200% base damage within about 1 m).
  function formHits(form, perks) {
    const hits = ((form && form.hits) || []).map(h => Object.assign({}, h));
    for (const perk of perks || []) {
      if (!perk || !perk.fx) continue;
      if (perk.fx.shardScale) for (const h of hits) if (h.shard) h.base = (Number(h.base) || 0) * perk.fx.shardScale;
      if (perk.fx.shardHeavy && hits.some(h => h.shard)) hits.push({ name: 'shards detonated (Chain Shatter)', on: 'heavy', base: perk.fx.shardHeavy, radius: 1 });
    }
    return hits;
  }
  // How much faster the form charges (Incarnon Catalyst / Efficiency: +50% charge a hit, the pages' 30 -> 20 and 12 -> 8).
  function chargeGainScale(perks) {
    return (perks || []).reduce((k, perk) => k * (perk && perk.fx && perk.fx.chargeGain ? 1 + perk.fx.chargeGain : 1), 1);
  }
  // Perks that change an attack's reach: radiusScale (Stug's Overcharge Blast, with its condition), cloudScale (Torid's
  // Renewed Horror: the first cloud after a reload from empty lasts twice as long, so 1 + 1 / magazine on average).
  function reachMods(perks, inForm, when, magazine) {
    let radiusScale = 1, cloudScale = 1;
    for (const perk of perks || []) {
      if (!perk || (perk.mode === 'normal' && inForm) || (perk.mode === 'form' && !inForm)) continue;
      for (const fx of activeFx(perk, when)) {
        if (fx.radiusPct) radiusScale *= 1 + fx.radiusPct;
        if (fx.cloudFirstShot && Number(magazine) > 0) cloudScale *= 1 + fx.cloudFirstShot / Number(magazine);
      }
    }
    return { radiusScale, cloudScale };
  }
  // The extra Slash statuses a Flashing Bleed adds: share of Impact statuses (0 when none chosen).
  function slashOnImpact(perks) {
    return (perks || []).reduce((s, perk) => s + (perk && perk.fx && perk.fx.slashOnImpact ? perk.fx.slashOnImpact : 0), 0);
  }
  // Does a perk change anything Pantheon counts?
  const counts = perk => !!perk && (Object.keys(perk.fx).some(k => k !== 'ccBelow') || !!perk.then || !!perk.derive);

  const isOn = (perk, when) => !perk.when || !!(when && when[perk.when]);
  // The record fx that apply: the perk's own, plus its `then` while its condition holds.
  const activeFx = (perk, when) => (perk.when && perk.then && isOn(perk, when) ? [perk.fx, perk.then] : [perk.fx]);

  // A weapon record (DE-shaped: damagePerShot, totalDamage, criticalChance, criticalMultiplier, procChance, multishot,
  // fireRate, reloadTime, magazineSize, followThrough, slamRadius) with the chosen perks applied, for the normal attack
  // (inForm false) or the form (true). main: whether this record is the attack's main hit (base damage goes there,
  // dmgAll to every attack). skip: perk ids left out (a crit-capped perk whose condition fails). when: the player's
  // conditions ({ key: true }).
  function applyPerks(rec, perks, inForm, main, skip, when, attackName) {
    const out = Object.assign({}, rec);
    for (const perk of perks || []) {
      if (!perk || (skip && skip.includes(perk.id))) continue;
      if (perk.mode === 'normal' && inForm) continue;
      if (perk.mode === 'form' && !inForm) continue;
      // A perk for one attack only (Onos's Devastation Cascade: the charged blast).
      if (perk.attack && !String(attackName || '').includes(perk.attack)) continue;
      for (const fx of activeFx(perk, when)) {
        const add = (main ? Number(fx.dmg) || 0 : 0) + (Number(fx.dmgAll) || 0);
        if (add && Array.isArray(out.damagePerShot)) {
          const tot = out.damagePerShot.reduce((s, v) => s + (Number(v) || 0), 0);
          if (tot > 0) {
            const k = (tot + add) / tot; out.damagePerShot = out.damagePerShot.map(v => (Number(v) || 0) * k); out.totalDamage = (Number(out.totalDamage) || tot) * k;
            // (How much base damage the evolutions added: the game's arsenal Total counts it once more; see kataExpected.)
            out.evolutionBaseDamage = (Number(out.evolutionBaseDamage) || 0) + add;
            // (s54) A melee weapon's heavy attack, slams and slide attack each gain the same flat amount, not their
            // multiple of it. An Ack & Brunt in the game, 2026-11-29 (Templar's Wrath +150, Steel Charge,
            // Voltaic Strike: x1.6 x1.6): heavy 2,291 = (745 + 150) x 2.56, slam 1,146.9 = (298 + 150) x 2.56, heavy
            // slam 1,528.3 = (447 + 150) x 2.56, slide 765.4 = (149 + 150) x 2.56. PantheonWeapon.meleeFacts does the
            // same for the wiki's figures, from evolutionBaseDamage.
            for (const f of ['heavyAttackDamage', 'slamRadialDamage', 'heavySlamRadialDamage', 'slideAttack']) if (Number(out[f]) > 0) out[f] = Number(out[f]) + add;
          }
        }
        if (fx.cc) out.criticalChance = Math.max(0, (Number(out.criticalChance) || 0) + fx.cc);
        if (fx.ccMul) out.criticalChance = (Number(out.criticalChance) || 0) * fx.ccMul;
        const cm = inForm && fx.cmI != null ? fx.cmI : fx.cm;
        if (cm) out.criticalMultiplier = (Number(out.criticalMultiplier) || 1) + cm;
        if (fx.cmMul) out.criticalMultiplier = (Number(out.criticalMultiplier) || 1) * fx.cmMul;
        const sc = inForm && fx.scI != null ? fx.scI : fx.sc;
        if (sc) out.procChance = Math.max(0, (Number(out.procChance) || 0) + sc);
        if (fx.ms) out.multishot = (Number(out.multishot) || 1) + fx.ms;
        if (fx.msPct) out.multishot = (Number(out.multishot) || 1) * (1 + fx.msPct);
        if (fx.fr) out.fireRate = (Number(out.fireRate) || 1) * (1 + fx.fr);
        // (s54) Reload speed is not put on the record: it adds to the mods' reload speed (perksSum). A
        // Prisma Gorgon in the game, 2026-11-29: Rapid Reinforcement +50% with +30% from elsewhere: 3 / 1.8 = 1.67 s,
        // shown 1.7 s (dividing twice gave 1.54 s). The wiki: it "stacks additively with mods such as Tactical Pump".
        if (!inForm && fx.mag && out.magazineSize) out.magazineSize = Number(out.magazineSize) + fx.mag;
        if (!inForm && fx.magPct && out.magazineSize) out.magazineSize = Math.round(Number(out.magazineSize) * (1 + fx.magPct));
        if (fx.followPct && out.followThrough != null) out.followThrough = Math.min(1, Number(out.followThrough) * (1 + fx.followPct));
        if (fx.slamPct) { if (out.slamRadius) out.slamRadius = Number(out.slamRadius) * (1 + fx.slamPct); if (out.heavySlamRadius) out.heavySlamRadius = Number(out.heavySlamRadius) * (1 + fx.slamPct); }
      }
    }
    return out;
  }
  // The engine sums the chosen perks add (their `sum`, and `then.sum` while the condition holds).
  function perksSum(perks, inForm, skip, when) {
    const out = {};
    for (const perk of perks || []) {
      if (!perk || (skip && skip.includes(perk.id))) continue;
      if (perk.mode === 'normal' && inForm) continue;
      if (perk.mode === 'form' && !inForm) continue;
      for (const fx of activeFx(perk, when)) {
        for (const [k, v] of Object.entries(fx.sum || {})) out[k] = (out[k] || 0) + (Number(v) || 0);
        if (fx.reload) out.reloadSpeed = (out.reloadSpeed || 0) + Number(fx.reload);
      }
    }
    return out;
  }
  // A melee form's record (damage moved between types where it says so).
  function formRecord(rec, form) {
    if (!form || !form.convert || !Array.isArray(rec.damagePerShot)) return rec;
    const TYPES = PantheonDamage.PHYSICAL;   // (normalise, 2026-12-19) engine/damage.js
    const out = Object.assign({}, rec, { damagePerShot: rec.damagePerShot.slice() });
    for (const [from, to] of Object.entries(form.convert)) {
      const a = TYPES.indexOf(from), b = TYPES.indexOf(to);
      if (a >= 0 && b >= 0) { out.damagePerShot[b] = (Number(out.damagePerShot[b]) || 0) + (Number(out.damagePerShot[a]) || 0); out.damagePerShot[a] = 0; }
    }
    return out;
  }

  // Average stacks over a run of n events when each adds one, up to max: (Σ min(k, max), k = 0..n-1) / n.
  function avgStacks(n, max) {
    if (!(n > 0)) return 0;
    const full = Math.max(0, n - max);
    const climbing = Math.min(n, max);
    return ((climbing * (climbing - 1)) / 2 + full * max) / n;
  }
  // The parts worked out from the build (derive). ctx: { res (the weapon engine's result with the perks' own
  // effects), hs (headshot share 0-1), crowd { size, spacing, distance }, procs ({ type: statuses a second }),
  // statusCount, electricShare (share of time Electricity is on the target), punch (m), inForm, when, base
  // { totalDamage, criticalMultiplier, multishot, procChance, criticalChance } (the record's own), hitsToKill (hits a
  // kill takes against the target), style (the melee attack style) }. Returns
  // { sum (engine sums to add), lines: [text] }.
  function derivePerks(perks, ctx) {
    const sum = {}, lines = [];
    const add = (k, v) => { if (v) sum[k] = (sum[k] || 0) + v; };
    const res = ctx.res || {}, base = ctx.base || {}, crowd = ctx.crowd || { size: 1, spacing: 4, distance: 12 };
    const hits = (Number(res.fireRate) || 0) * (Number(res.multishot) || 1) * (Number(res.strikeFactor) || 1);
    const mag = Number(res.magazineShots || res.magazine) || 0;
    const cc = Math.max(0, Number(res.critChance) || 0), scNow = Math.max(0, Math.min(1, Number(res.statusChance) || 0));
    const many = (Number(crowd.size) || 1) > 1;
    const r2 = x => Math.round(x * 100) / 100;
    for (const perk of perks || []) {
      const d = perk && perk.derive;
      if (!d) continue;
      // (A perk of one mode only stays out of the other, as in applyPerks: Mounting Momentum is not the form's.)
      if ((d.normalOnly || perk.mode === 'normal') && ctx.inForm) continue;
      if (perk.mode === 'form' && !ctx.inForm) continue;
      if (d.onlyWhen && !(ctx.when && ctx.when[d.onlyWhen])) continue;
      const before = JSON.stringify(sum);
      switch (d.kind) {
        case 'underHalf': add('finalDamage', 2 / (1 + 1 / (1 + d.x)) - 1); break;
        case 'attrition': {
          const pnc = cc >= 1 ? 0 : 1 - cc, avg = Number(res.avgCrit) || 1;
          add('finalDamage', (pnc * d.chance * d.bonus) / avg); break;
        }
        case 'overwhelming': add('damage', d.per * Math.min(d.max, hits * (1 - Math.min(1, cc)) * (1 - scNow) * d.dur)); break;
        case 'scFromCc': { const x = Math.min(d.max, d.k * cc); add(base.procChance > 0 ? 'statusChance' : 'statusChanceFlat', base.procChance > 0 ? x / base.procChance : x); break; }
        case 'ccFromSc': { const x = Math.min(d.max, d.k * scNow); add(base.criticalChance > 0 ? 'critChance' : 'critChanceFlat', base.criticalChance > 0 ? x / base.criticalChance : x); break; }
        case 'lowStatus': if ((Number(ctx.statusCount) || 0) < 3 && base.criticalMultiplier > 0) add('critDamage', d.cm / base.criticalMultiplier); break;
        case 'lastShot': if (mag > 0 && base.multishot > 0) add('multishot', (d.ms / mag) / base.multishot); break;
        case 'lastBurst': if (mag > 0 && base.multishot > 0) add('multishot', (d.ms * d.burst / mag) / base.multishot); break;
        case 'barrel': { const s = avgStacks(mag || 30, d.max) * d.per; add('multishot', d.flat ? s / (base.multishot || 1) : s); break; }
        case 'reaver': add('finalDamage', d.per * avgStacks(Math.max(1, (mag || 30) / d.burst), d.max)); break;
        case 'multishotAmmo': {
          const ms = Number(res.multishot) || 1, pct = d.pct != null ? d.pct : (d.flat || 0) / (base.totalDamage || 1);
          add('finalDamage', pct * Math.max(0, ms - 1) / ms); break;
        }
        case 'stacks': {
          const rate = d.rate === 'hit' ? hits : d.rate === 'headshot' ? hits * (ctx.hs || 0) : d.rate === 'status' ? Object.values(ctx.procs || {}).reduce((s, v) => s + v, 0)
            : d.rate === 'puncture' ? (ctx.procs || {}).Puncture || 0 : d.rate === 'electric' ? hits * (ctx.electricShare || 0) : 0;
          const n = d.rate === 'consecutive' ? d.max * (ctx.hs || 0) : Math.min(d.max, rate * (d.chance || 1) * d.dur);
          const v = d.per * n;
          if (d.stat === 'dmgFlat') add('finalDamage', v / (base.totalDamage || 1));
          else if (d.stat === 'msFlat') add('multishot', v / (base.multishot || 1));
          else add(d.stat, v);
          break;
        }
        case 'noEnemyNear': if (!many || (Number(crowd.distance) || 0) > 5) add('multishot', d.msPct); break;
        case 'punchHit': if (many && (Number(ctx.punch) || 0) > 0) for (const [k, v] of Object.entries(d.sum || {})) add(k, v); break;
        case 'kill': if (many) { for (const [k, v] of Object.entries(d.sum || {})) add(k, v); if (d.fr) add('fireRate', d.fr); } break;
        case 'crowdNear': if (many) { const sp = Math.max(0.5, Number(crowd.spacing) || 4); add(d.stat, d.per * Math.min(d.max, crowd.size - 1, Math.PI * d.radius * d.radius / (sp * sp))); } break;
        // s35 (plan 20 11b item 9). King's Gambit: no crits on body shots, weak points +150% crit chance (of the base):
        // the hits' average crit over the headshot share against the build's own.
        case 'kingsGambit': {
          const hs = Math.max(0, Math.min(1, Number(ctx.hs) || 0)), cm = Math.max(1, Number(res.critMultiplier) || 1);
          const ccW = cc + d.ccPct * (Number(base.criticalChance) || 0), now = Number(res.avgCrit) || (1 + cc * (cm - 1));
          add('finalDamage', (hs * (1 + ccW * (cm - 1)) + (1 - hs)) / now - 1); break;
        }
        // Neurotoxin: +70% Toxin (of the base) for 3 s after a headshot, for the share of time it is up.
        case 'headshotElement': {
          const up = 1 - Math.exp(-hits * (Number(ctx.hs) || 0) * d.dur);
          const pre = Number(res.preTotal) || 0, bt = Number(res.baseTotal) || Number(base.totalDamage) || 0;
          if (pre > 0 && bt > 0) add('finalDamage', up * d.pct * bt / pre); break;
        }
        // The first hit on an undamaged enemy (Vicious Promise) or the first attack after switching (Red Right Hand):
        // one hit of every kill.
        case 'firstHit': {
          const share = 1 / Math.max(1, Number(ctx.hitsToKill) || 1);
          if (d.cc) add('critChanceFlat', d.cc * share);
          if (d.cm && base.criticalMultiplier > 0) add('critDamage', d.cm / base.criticalMultiplier * share);
          break;
        }
        // Mounting Momentum: +10% fire rate for each shell reloaded, kept until the next reload (a full magazine each time).
        case 'momentum': add('fireRate', d.per * Math.min(d.max, Number(res.magazine) || mag || 0)); break;
        // Ruvox: impaled enemies (the form's heavy slams impale) take +35% status chance, and 5 Puncture statuses.
        case 'impaled': if (ctx.inForm && ctx.style === 'heavySlam') { if (d.sc) add('statusChanceFlat', d.sc); } break;
        default: break;
      }
      if (JSON.stringify(sum) !== before) lines.push(perk.name);
      void r2;
    }
    return { sum, lines };
  }
  // What a perk does, in words (for the page).
  function fxText(fx) {
    const pc = x => (x >= 0 ? '+' : '') + Math.round(x * 1000) / 10 + '%';
    const parts = [];
    if (fx.dmg) parts.push('+' + fx.dmg + ' base damage');
    if (fx.dmgAll) parts.push('+' + fx.dmgAll + ' base damage to every attack');
    if (fx.cc) parts.push(pc(fx.cc) + ' crit chance');
    if (fx.cm) parts.push('+' + fx.cm + 'x crit multiplier' + (fx.cmI != null ? ' (+' + fx.cmI + 'x in the form)' : '') + (fx.ccBelow ? ' (while crit chance is under ' + Math.round(fx.ccBelow * 100) + '%)' : ''));
    if (fx.cmMul) parts.push('x' + fx.cmMul + ' crit multiplier');
    if (fx.sc) parts.push(pc(fx.sc) + ' status' + (fx.scI != null ? ' (' + pc(fx.scI) + ' in the form)' : ''));
    else if (fx.scI) parts.push(pc(fx.scI) + ' status in the form');
    if (fx.ms) parts.push('+' + fx.ms + ' multishot');
    if (fx.msPct) parts.push(pc(fx.msPct) + ' multishot');
    if (fx.fr) parts.push(pc(fx.fr) + ' fire rate / attack speed');
    if (fx.reload) parts.push(pc(fx.reload) + ' reload speed');
    if (fx.mag) parts.push('+' + fx.mag + ' magazine');
    if (fx.magPct) parts.push(pc(fx.magPct) + ' magazine');
    if (fx.followPct) parts.push(pc(fx.followPct) + ' follow-through');
    if (fx.slamPct) parts.push(pc(fx.slamPct) + ' slam radius');
    if (fx.ccMul) parts.push('x' + fx.ccMul + ' crit chance');
    if (fx.chargeGain) parts.push(pc(fx.chargeGain) + ' Incarnon charge a hit');
    if (fx.radiusPct) parts.push(pc(fx.radiusPct) + ' blast radius');
    if (fx.cloudFirstShot) parts.push('the first cloud after it lasts twice as long');
    if (fx.slashOnImpact) parts.push(pc(fx.slashOnImpact) + ' chance of a Slash status on each Impact status');
    if (fx.shardScale) parts.push('shards x' + fx.shardScale + ' damage');
    if (fx.shardHeavy) parts.push('heavy attacks detonate shards for ' + Math.round(fx.shardHeavy * 100) + '% base damage');
    const S = { range: 'm range', windUp: ' heavy wind-up speed', heavyEfficiency: ' heavy attack efficiency', punchThrough: ' m punch-through', headshotMultiplier: ' headshot damage', damagePerStatusType: ' direct damage per status type on the target', statusDuration: ' status duration', extraComboChance: ' combo chance' };
    for (const [k, v] of Object.entries(fx.sum || {})) parts.push((k === 'range' || k === 'punchThrough' ? '+' + v : pc(v)) + (S[k] || ' ' + k));
    return parts.join(', ');
  }
  const DERIVE_TEXT = {
    underHalf: 'more damage below half health, worked out over the kill', attrition: 'the chance of x21 on non-critical hits, worked out from the build\'s crit chance',
    overwhelming: 'stacks from hits that neither crit nor apply a status, worked out from the build', scFromCc: 'status chance from the build\'s crit chance', ccFromSc: 'crit chance from the build\'s status chance',
    lowStatus: 'crit multiplier while the target has under 3 status types', lastShot: 'multishot on the last shot, averaged over the magazine', lastBurst: 'multishot on the last burst, averaged over the magazine',
    barrel: 'multishot building while firing, averaged over the magazine', reaver: 'damage building per full burst, averaged over the magazine', multishotAmmo: 'extra damage on multishot projectiles',
    stacks: 'stacks worked out from the build\'s hits, headshots or statuses', noEnemyNear: 'counted when you fight from beyond 5 m', punchHit: 'counted when the weapon punches through enemies in a crowd',
    kill: 'counted in crowds (kills come often)', crowdNear: 'per enemy near you in the crowd',
    kingsGambit: 'no crits on body shots and +150% crit chance on weak points, worked out from the headshot share', headshotElement: '+70% Toxin for 3 s after a headshot, worked out from the headshot share',
    firstHit: 'on the first hit of each kill', momentum: '+10% fire rate per shell reloaded, worked out from the magazine', impaled: 'counted with heavy slams in the Incarnon form (they impale)'
  };
  function perkText(perk) {
    const parts = [];
    const own = fxText(perk.fx);
    if (own) parts.push(own);
    if (perk.when && perk.then) parts.push((WHEN[perk.when] ? WHEN[perk.when].label : perk.when) + ': ' + fxText(perk.then));
    if (perk.derive) parts.push(DERIVE_TEXT[perk.derive.kind] || 'worked out from the build');
    return parts.join('; ') + (perk.attack ? ' (' + String(perk.attackLabel || perk.attack).toLowerCase() + ' only)' : '') + (perk.note ? ' (' + perk.note + ')' : '') + (perk.mode === 'normal' ? (parts.length ? ' (normal attack only)' : 'normal attack only') : perk.mode === 'form' ? (parts.length ? ' (Incarnon form only)' : '') : '') + (perk.cond ? (parts.length ? '; ' : '') + (/not counted|counted with/.test(perk.cond) ? perk.cond : 'not counted: ' + perk.cond) : '');
  }

  const api = { WHEN, FAMILIES, MELEE_FORMS, familyOf, pageOf, costsOf, costsText, costsHeld, tiersFor, fromSkillTree, meleeFormOf, formHits, chargeGainScale, reachMods, slashOnImpact, counts, applyPerks, perksSum, formRecord, derivePerks, avgStacks, perkText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonIncarnon = api;
})(typeof window !== 'undefined' ? window : globalThis);
