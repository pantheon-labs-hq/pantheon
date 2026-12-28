// Pantheon engine: riven mods (pure functions, no file or network access).
// Sources (docs/planning/02-codex.md section 10b):
// - Stat value = base x 10 x (rank + 1) x 1.2 x L x (0.9 + 0.2 x roll). Disposition was retired in
//   Hotfix 44.1.3 (2026-10-22): every weapon now uses 1.2 (wiki, Riven Mods, read 2026-11-21).
//   L by buffs/curse: 2/0 0.99, 2/1 1.2375 (curse -0.495), 3/0 0.75, 3/1 0.9375 (curse -0.75) (same page).
// - "base" is the per-stat value in DE's ExportUpgrades riven entries (upgradeEntries[].upgradeValues[0]);
//   x 90 it gives the wiki's rank-8 base table (rifle Damage 0.0183333 x 90 = 165%).
// - roll = fingerprint Value / 0x3FFFFFFF (community reverse-engineering, research log R15; the same
//   encoding gives the Kuva bonus, confirmed in game by the owner). Rank scaling (rank + 1) is from the same
//   reverse-engineering and agrees with the wiki at rank 8.
'use strict';

(function (global) {
  const ROLL_MAX = 0x3FFFFFFF;
  const DISPOSITION = 1.2;
  const L = { '2/0': [0.99, 0], '2/1': [1.2375, -0.495], '3/0': [0.75, 0], '3/1': [0.9375, -0.75] };
  const TYPE_FOR_CLASS = { Rifle: 'LotusRifleRandomModRare', Bow: 'LotusRifleRandomModRare', Sniper: 'LotusRifleRandomModRare',
    Shotgun: 'LotusShotgunRandomModRare', Pistol: 'LotusPistolRandomModRare', Melee: 'PlayerMeleeWeaponRandomModRare', Archgun: 'LotusArchgunRandomModRare' };

  // A Kitgun's and a Zaw's own (by modular.js's kind).
  const MODULAR_TYPES = { kitgun: 'LotusModularPistolRandomModRare', zaw: 'LotusModularMeleeRandomModRare' };

  // The riven type a weapon takes, as the tail of its ExportUpgrades uniqueName.
  function typeFor(weaponClass) { return TYPE_FOR_CLASS[weaponClass] || null; }
  // The same for a weapon record: a Kitgun or Zaw by what it is, a beast's claws none, any other by its class.
  function typeOf(w, weaponClass) { return !w || w.claws ? null : w.modular ? MODULAR_TYPES[w.modular.kind] || null : typeFor(weaponClass); }

  // One stat's value (a fraction, e.g. 1.65 for +165%; faction 0.45 for x1.45; Punch Through 2.7 metres).
  function statValue(base, rank, buffs, curses, isCurse, roll) {
    const l = L[buffs + '/' + curses];
    if (!l) return null;
    return Number(base) * 10 * (Number(rank) + 1) * DISPOSITION * (isCurse ? l[1] : l[0]) * (0.9 + 0.2 * Number(roll));
  }
  function statRange(base, rank, buffs, curses, isCurse) {
    const a = statValue(base, rank, buffs, curses, isCurse, 0), b = statValue(base, rank, buffs, curses, isCurse, 1);
    return a == null ? null : [Math.min(a, b), Math.max(a, b)];
  }

  // How a stat is written on the card, from DE's locTag: percent, faction multiplier or flat.
  function kindOf(locTag) {
    const t = String(locTag || '');
    if (/ Damage to /.test(t)) return 'faction';
    if (/\|(val|STAT1)\|%/.test(t)) return 'percent';
    return 'flat';
  }
  function label(locTag) {
    return String(locTag || '').replace(/<[^>]+>/g, '').replace(/^\|(val|STAT1)\|%?s?\s*/, '').replace(/ \(x2 for [^)]+\)$/, '');
  }
  // Value as shown in game: "+165.3%", "x1.45", "+2.7".
  function display(locTag, value) {
    const k = kindOf(locTag);
    const r = n => String(Math.round(n * 10) / 10);
    if (k === 'faction') return 'x' + (Math.round((1 + value) * 100) / 100).toFixed(2);
    if (k === 'percent') return (value >= 0 ? '+' : '') + r(value * 100) + '%';
    return (value >= 0 ? '+' : '') + r(value) + (/\|val\|s/.test(locTag) ? 's' : '');
  }
  // What the player types (the number on the card) -> value, and back.
  function fromShown(locTag, shown) {
    const n = Number(shown);
    if (!isFinite(n)) return null;
    const k = kindOf(locTag);
    return k === 'faction' ? n - 1 : k === 'percent' ? n / 100 : n;
  }
  function toShown(locTag, value) {
    const k = kindOf(locTag);
    const n = k === 'faction' ? 1 + value : k === 'percent' ? value * 100 : value;
    return Math.round(n * 1000) / 1000;
  }

  // The riven as a mod the weapon engine reads. Its text lines use the game's own wording (locTag), so the
  // usual mod reader applies. Several elements on one riven apply bottom-up (codex 3.5: the last listed
  // has priority), so element lines are reversed.
  function toMod(stats, entries) {
    const byTag = new Map((entries || []).map(e => [e.tag, e]));
    const lines = [], elements = [];
    for (const s of stats || []) {
      const e = byTag.get(s.tag);
      if (!e) continue;
      const loc = e.upgradeValues && e.upgradeValues[0] && e.upgradeValues[0].locTag;
      if (!loc) continue;
      const k = kindOf(loc);
      let text;
      if (k === 'faction') text = 'x' + (1 + s.value) + loc.replace(/^\|val\|/, '');
      else if (k === 'percent') text = loc.replace(/\|(val|STAT1)\|/, (s.value >= 0 ? '+' : '') + (s.value * 100));
      else text = loc.replace(/\|(val|STAT1)\|/, (s.value >= 0 ? '+' : '') + s.value);
      const isElement = /<DT_(FIRE|FREEZE|ELECTRICITY|POISON|GAS|CORROSIVE|VIRAL|RADIATION|EXPLOSION|MAGNETIC)_COLOR>/.test(loc);
      (isElement ? elements : lines).push(text);
    }
    return { name: 'Riven', levelStats: [{ stats: lines.concat(elements.reverse()) }] };
  }

  // A riven from the account (account.js record with exact rolls) -> stats at a rank.
  function decode(riven, entries, rank) {
    const byTag = new Map((entries || []).map(e => [e.tag, e]));
    const buffs = (riven.buffs || []).length, curses = (riven.curses || []).length;
    const out = [];
    const add = (list, isCurse) => {
      for (const b of list || []) {
        const e = byTag.get(b.tag);
        const base = e && e.upgradeValues && e.upgradeValues[0] ? e.upgradeValues[0].value : null;
        const v = base == null ? null : statValue(base, rank, buffs, curses, isCurse, b.u);
        if (v != null) out.push({ tag: b.tag, value: v, curse: isCurse, roll: b.u });
      }
    };
    add(riven.buffs, false); add(riven.curses, true);
    return out;
  }

  // (s57) A Riven's name after its weapon's, as the game gives it: its buffs ordered by how good each roll is (u), the
  // best one's prefix, then for three a hyphen and the second's prefix, then the last one's suffix, from DE's entries
  // (prefixTag, suffixTag): prefix "vexi" + suffix "tis" = Vexitis; with a second prefix, Sati-vexitis. Checked on 13 named
  // Rivens against the game's Mods screen (2026-12-06). '' when it has fewer than two buffs or an entry is missing.
  function name(riven, entries) {
    const byTag = new Map((entries || []).map(e => [e.tag, e]));
    const parts = ((riven && riven.buffs) || []).map(b => ({ e: byTag.get(b.tag), u: Number(b.u) || 0 }));
    if (parts.length < 2 || parts.some(p => !p.e || !p.e.prefixTag)) return '';
    parts.sort((a, b) => b.u - a.u);
    const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
    return cap(parts[0].e.prefixTag) + (parts.length === 3 ? '-' + parts[1].e.prefixTag : '') + (parts[parts.length - 1].e.suffixTag || '');
  }

  // (s57, the owner: "any riven that has specific stats is a spliced riven") Since Update 44.1 (2026-10-07) a Riven
  // Splicer merges two of a Riven's stats into one only splicing gives (wiki, Riven Splicer, read 2026-12-06): the
  // combined elements, Weak Point damage and critical chance, Ammo Efficiency, reloading while holstered, Status
  // Damage, four melee stats and damage to Orokin, Techrot and Scaldra. A Riven has one at most. Its tag is in DE's
  // Riven entries like any other stat; one of these tags marks a spliced Riven (the game draws it with ice crystals).
  const SPLICED_TAGS = ['WeaponBlastDamageMod', 'WeaponCorrosiveDamageMod', 'WeaponGasDamageMod', 'WeaponMagneticDamageMod', 'WeaponRadiationDamageMod',
    'WeaponViralDamageMod', 'WeaponWeakpointDamage', 'WeaponWeakpointCriticalChance', 'WeaponAmmoEfficiency', 'WeaponMagazineReloadHolstered',
    'WeaponStatusDamage', 'WeaponMeleeHeavyAttackDamageMod', 'WeaponMeleeHeavyAttackChargeMod', 'WeaponMeleeParryAngleMod', 'WeaponMeleeSlamDamageMod',
    'WeaponFactionDamageOrokin', 'WeaponFactionDamageTechrot', 'WeaponFactionDamageScaldra'];
  // The spliced stat's tag of a Riven (account.js record: { buffs: [{ tag }] }), or null.
  function splicedTag(riven) {
    const b = ((riven && riven.buffs) || []).find(x => SPLICED_TAGS.includes(x.tag));
    return b ? b.tag : null;
  }

  // (2026-12-18, the owner: "proposal accepted") Which two traits make each spliced trait: DE's patch notes 44.1.0
  // (2026-10-07, warframe.com) and the wiki's Riven Splicer page (read 2026-12-18) agree on every pair; DE's export
  // (ExportUpgrades) settles where a trait can be: Reload While Holstered is on no Archgun Riven (the notes' heading says
  // ranged, the wiki's grid leaves Archgun out). Any pair listed makes the trait; a Riven may hold one spliced trait.
  // A curse can be one of the two (the random trait taking the freed place is then a curse too). Melee's "Attack Speed"
  // is the trait DE's entries call WeaponFireRateMod (its card says Attack Speed on melee); melee faction damage has its
  // own tags. A spliced trait's value is held like any other: its own roll with its own base, so decode() gives what the
  // card shows (a spliced Riven seen in the game, 2026-12-18: its spliced line matched to the tenth). Nothing here works
  // out what a splice will roll. (2026-12-18, the owner: "If a stat is spliced (like blast) it is locked by default.")
  const SPLICES = [
    { tag: 'WeaponWeakpointDamage', from: [['WeaponDamageAmountMod', 'WeaponZoomFovMod'], ['WeaponDamageAmountMod', 'WeaponFireIterationsMod']] },
    { tag: 'WeaponWeakpointCriticalChance', from: [['WeaponCritChanceMod', 'WeaponZoomFovMod'], ['WeaponCritChanceMod', 'WeaponFireIterationsMod']] },
    { tag: 'WeaponAmmoEfficiency', from: [['WeaponClipMaxMod', 'WeaponReloadSpeedMod'], ['WeaponRecoilReductionMod', 'WeaponAmmoMaxMod']] },
    { tag: 'WeaponMagazineReloadHolstered', from: [['WeaponAmmoMaxMod', 'WeaponReloadSpeedMod'], ['WeaponAmmoMaxMod', 'WeaponClipMaxMod']] },
    { tag: 'WeaponStatusDamage', from: [['WeaponDamageAmountMod', 'WeaponStunChanceMod'], ['WeaponMeleeDamageMod', 'WeaponStunChanceMod']] },
    { tag: 'WeaponMeleeHeavyAttackDamageMod', from: [['WeaponMeleeComboEfficiencyMod', 'WeaponMeleeComboBonusOnHitMod']] },
    { tag: 'WeaponMeleeHeavyAttackChargeMod', from: [['WeaponMeleeComboEfficiencyMod', 'ComboDurationMod']] },
    { tag: 'WeaponMeleeParryAngleMod', from: [['WeaponFireRateMod', 'WeaponMeleeRangeIncMod']] },
    { tag: 'WeaponMeleeSlamDamageMod', from: [['WeaponMeleeDamageMod', 'WeaponFireRateMod']] },
    { tag: 'WeaponGasDamageMod', from: [['WeaponToxinDamageMod', 'WeaponFireDamageMod']] },
    { tag: 'WeaponCorrosiveDamageMod', from: [['WeaponToxinDamageMod', 'WeaponElectricityDamageMod']] },
    { tag: 'WeaponViralDamageMod', from: [['WeaponToxinDamageMod', 'WeaponFreezeDamageMod']] },
    { tag: 'WeaponRadiationDamageMod', from: [['WeaponFireDamageMod', 'WeaponElectricityDamageMod']] },
    { tag: 'WeaponBlastDamageMod', from: [['WeaponFireDamageMod', 'WeaponFreezeDamageMod']] },
    { tag: 'WeaponMagneticDamageMod', from: [['WeaponElectricityDamageMod', 'WeaponFreezeDamageMod']] },
    { tag: 'WeaponFactionDamageOrokin', from: [['WeaponFactionDamageCorpus', 'WeaponFactionDamageGrineer'], ['WeaponMeleeFactionDamageCorpus', 'WeaponMeleeFactionDamageGrineer']] },
    { tag: 'WeaponFactionDamageTechrot', from: [['WeaponFactionDamageCorpus', 'WeaponFactionDamageInfested'], ['WeaponMeleeFactionDamageCorpus', 'WeaponMeleeFactionDamageInfested']] },
    { tag: 'WeaponFactionDamageScaldra', from: [['WeaponFactionDamageInfested', 'WeaponFactionDamageGrineer'], ['WeaponMeleeFactionDamageInfested', 'WeaponMeleeFactionDamageGrineer']] }
  ];
  // (2026-12-18) What a Riven (account.js record: buffs and curses with tags) can be spliced into, with its type's
  // entries (DE's ExportUpgrades for that Riven type): [{ tag, from: [a, b] }], one per spliced trait (its first pair the
  // Riven holds). None when it holds a spliced trait already. Locks are not kept (a lock lasts only while the game's
  // Cycle menu is open), so none is asked for.
  function splicesFor(riven, entries) {
    if (splicedTag(riven)) return [];
    const has = new Set([].concat((riven && riven.buffs) || [], (riven && riven.curses) || []).map(b => b && b.tag));
    const can = new Set((entries || []).map(e => e && e.tag));
    const out = [];
    for (const r of SPLICES) {
      if (!can.has(r.tag)) continue;
      const pair = r.from.find(p => has.has(p[0]) && has.has(p[1]));
      if (pair) out.push({ tag: r.tag, from: pair.slice() });
    }
    return out;
  }
  // (2026-12-18) The table against DE's entries (typesEntries: { <Riven type>: entries }): spliced traits of SPLICED_TAGS
  // with no recipe or a recipe with none (missing, extra), and per type each spliced trait it has but no pair of whose
  // traits it can roll (noPair) and each trait a recipe names that no type has (unknown). All empty when it matches.
  function checkSplices(typesEntries) {
    const recipeTags = SPLICES.map(r => r.tag);
    const all = new Set();
    Object.keys(typesEntries || {}).forEach(t => (typesEntries[t] || []).forEach(e => all.add(e.tag)));
    const unknown = [];
    SPLICES.forEach(r => r.from.forEach(p => p.forEach(x => { if (!all.has(x) && unknown.indexOf(x) < 0) unknown.push(x); })));
    const noPair = {};
    Object.keys(typesEntries || {}).forEach(t => {
      const can = new Set((typesEntries[t] || []).map(e => e.tag));
      const miss = SPLICES.filter(r => can.has(r.tag) && !r.from.some(p => can.has(p[0]) && can.has(p[1]))).map(r => r.tag);
      if (miss.length) noPair[t] = miss;
    });
    return { missing: SPLICED_TAGS.filter(t => recipeTags.indexOf(t) < 0), extra: recipeTags.filter(t => SPLICED_TAGS.indexOf(t) < 0), unknown, noPair };
  }
  // (2026-12-18) Shown values the owner's screenshots are to confirm: Ammo Efficiency's sign (a spliced trait's value was
  // confirmed the same day, see SPLICES) (DE's base is negative, like recoil: a buff is shown "-").
  // '' for a trait with nothing to confirm.
  function toConfirm(tag) {
    if (tag === 'WeaponAmmoEfficiency') return 'To confirm: DE gives Ammo Efficiency a negative base, so Pantheon shows a buff as "-"; how the game writes it is not checked yet.';
    return '';
  }

  // (2026-12-26, the Riven check) A Riven read off the screen against the Rivens of the inventory copy, whose rolls are
  // exact. read: { weapon, ranks: [n], stats: [{ tag, number, curse }] } (number as the card shows it: 120.5, -34.2,
  // 1.45); rivens: account.js records; entriesOf(itemType): DE's entries for that kind. Returns { found, same, id, rank,
  // stats: [{ tag, same, real }] }: 'found' when a Riven of that weapon has the same stats (a card may be shown at the
  // Riven's own rank or fully ranked, so both are tried, then the ranks the reading fits); 'same' when every number is
  // the same to the last digit shown. Not found says nothing about the reading: a Riven cycled since is not in the copy.
  function compareRead(read, rivens, entriesOf) {
    const out = { found: false, same: false, id: null, rank: null, stats: [] };
    const key = l => l.map(s => s.tag + (s.curse ? '-' : '')).sort().join();
    const want = key(read.stats || []), name = String(read.weapon || '').toLowerCase();
    let best = -1;
    for (const r of rivens || []) {
      if (!r || r.veiled || String(r.weapon || '').toLowerCase() !== name) continue;
      const has = (r.buffs || []).map(b => ({ tag: b.tag })).concat((r.curses || []).map(b => ({ tag: b.tag, curse: true })));
      if (key(has) !== want) continue;
      const entries = entriesOf(r.itemType) || [], byTag = new Map(entries.map(e => [e.tag, e]));
      for (const rank of new Set([Number(r.rank) || 0, 8].concat(read.ranks || []))) {
        const vals = new Map(decode(r, entries, rank).map(s => [s.tag, s.value]));
        const stats = (read.stats || []).map(s => {
          const loc = byTag.has(s.tag) ? byTag.get(s.tag).upgradeValues[0].locTag : '', k = kindOf(loc), v = vals.get(s.tag);
          if (v == null) return { tag: s.tag, same: false, real: null };
          const real = k === 'faction' ? Math.round((1 + v) * 100) / 100 : Math.round((k === 'percent' ? v * 100 : v) * 10) / 10;
          // (half a last digit of slack: a value exactly between two may be rounded the other way by the game)
          const raw = k === 'faction' ? 1 + v : k === 'percent' ? v * 100 : v;
          return { tag: s.tag, same: Math.abs(raw - s.number) <= (k === 'faction' ? 0.00501 : 0.0501), real };
        });
        const n = stats.filter(s => s.same).length;
        if (n > best) { best = n; Object.assign(out, { found: true, same: n === stats.length, id: r.id || null, rank, stats }); }
      }
    }
    return out;
  }

  const api = { compareRead, SPLICES, splicesFor, checkSplices, toConfirm, ROLL_MAX, DISPOSITION, SPLICED_TAGS, typeFor, typeOf, statValue, statRange, kindOf, label, display, fromShown, toShown, toMod, decode, name, splicedTag };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRiven = api;
})(typeof window !== 'undefined' ? window : globalThis);
