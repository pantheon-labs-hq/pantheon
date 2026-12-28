// Pantheon engine: weapons with several attacks (pure functions, no file or network access).
// DE's ExportWeapons gives one damagePerShot per weapon. For a rocket or grenade launcher it is the direct hit and
// the explosion added together (Acceltra: Impact 26 + Puncture 35.2 + Slash 8.8 = 70), but the game modifies,
// shows and deals them as separate attacks: elemental mods add to each attack from that attack's own base, and
// the arsenal lists the direct hit and a "Radial attack" apart (owner's Acceltra screenshot, workshop R127).
// The wiki's weapon modules (app/data/wiki/weapon-attacks.json) say which damage types belong to which attack.
// Their numbers can be out of date (Acceltra impact: wiki 35, DE and the game 26), so DE's numbers are kept and
// the wiki is used only to split them; a difference is reported. Other fire modes (alt fire, charged shots)
// come from the wiki only and are labelled so.
'use strict';

(function (global) {
  // DE's damagePerShot order, from engine/damage.js (loaded first).
  const TYPES = global.PantheonDamage.SLOTS;
  const WIKI_TYPE = { Heat: 'Heat', Cold: 'Cold', Electricity: 'Electricity', Toxin: 'Toxin', Blast: 'Blast', Radiation: 'Radiation', Gas: 'Gas',
    Magnetic: 'Magnetic', Viral: 'Viral', Corrosive: 'Corrosive', Void: 'Void', Tau: 'Tau', Impact: 'Impact', Puncture: 'Puncture', Slash: 'Slash', True: 'True' };
  const GUNS = { LongGuns: true, Pistols: true, SpaceGuns: true };

  const arrayFrom = dmg => TYPES.map(t => Number(dmg[t]) || 0);
  const total = arr => arr.reduce((a, b) => a + b, 0);
  const typesOf = arr => TYPES.filter((t, i) => arr[i]);

  // weapon: DE ExportWeapons record; entry: weapon-attacks.json record or undefined.
  // -> { modes: [{ name, fromDe, attacks: [{ name, weapon (a DE-shaped record for this attack), shotType, falloff }] }], notes: [] }
  // or null when the weapon has a single attack (or is not a gun).
  // (Wave E round 2) The explosion radius of an attack group (the wiki's falloff EndRange of its area attack), for
  // Primary Compression.
  function aoeFacts(g) {
    const r = Math.max(0, ...g.filter(x => x.src.shotType === 'AoE' && x.src.falloff && Number(x.src.falloff.EndRange) > 0).map(x => Number(x.src.falloff.EndRange)));
    return r > 0 ? { aoeRadius: r } : {};
  }
  function splitAttacks(weapon, entry) {
    // (s54) A Necramech's own gun (the Arquebex) is filed as a special item in the game data, and fires like a gun: the
    // game's Arsenal lists its direct hit and its Radial Attack apart (read in the game, 2026-11-30).
    // A companion's gun (a MOA's Helstrum: its hit, and a Radial Attack) the same; a companion's melee weapon has no trigger.
    const gun = weapon && (GUNS[weapon.productCategory] || (weapon.productCategory === 'SentinelWeapons' && !!weapon.trigger) ||
      (weapon.productCategory === 'SpecialItems' && !!weapon.trigger && String(weapon.uniqueName || '').indexOf('/NechroTech/') >= 0));
    if (!weapon || !entry || !gun || !Array.isArray(entry.attacks)) return null;
    const notes = [];
    const attacks = entry.attacks.map(a => ({ src: a, dmg: arrayFrom(Object.fromEntries(Object.entries(a.damage || {}).map(([k, v]) => [WIKI_TYPE[k] || k, v]))) }))
      .filter(a => total(a.dmg) > 0);
    if (attacks.length < 2) return null;
    const roots = attacks.filter(a => a.src.parent == null);
    const groups = roots.map(r => [r].concat(attacks.filter(c => c.src.parent != null && c.src.parent === r.src.index)));
    if (!groups.length) return null;
    const de = (weapon.damagePerShot || []).map(Number);
    const deTypes = typesOf(de).join();
    // The group DE's numbers describe: the one with the same damage types (first such group).
    // (s54) When several groups have those types (a bow's uncharged and charged shot), the one whose damage is
    // nearest the game data's. It was the first, so a Paris's uncharged shot took the charged shot's numbers: 1,497.6
    // where the game's Arsenal lists 864 for the Quick Shot (read in the game, 2026-11-30).
    const groupSum = g => g.reduce((acc, a) => acc.map((v, i) => v + a.dmg[i]), new Array(20).fill(0)), deTotal = total(de);
    // (s54) The game data's numbers are sometimes the main hit's alone, and its explosion comes on top: a Mausolon's 24
    // Impact, 46 Puncture and 50 Heat are its Auto hit's, and the Radial Attack's 48 Heat is not in them (read in the
    // game, 2026-11-30: both rows in full). Told by the main hit's own types and total matching the game data's within
    // 1%; the other attacks of that group then keep the wiki's numbers (rootOnly).
    let deIndex = -1, deDist = Infinity, rootOnly = false;
    groups.forEach((g, i) => {
      const s = groupSum(g);
      if (typesOf(s).join() === deTypes) { const d = Math.abs(total(s) - deTotal); if (d < deDist - 1e-9) { deIndex = i; deDist = d; rootOnly = false; } }
      if (g.length > 1 && typesOf(g[0].dmg).join() === deTypes) { const d = Math.abs(total(g[0].dmg) - deTotal); if (d <= 0.01 * Math.max(1, deTotal) && d < deDist - 1e-9) { deIndex = i; deDist = d; rootOnly = true; } }
    });
    if (deIndex < 0) notes.push('The wiki\'s attacks for ' + weapon.name + ' do not match DE\'s damage types; Pantheon shows DE\'s numbers as one attack.');
    const rootSame = deIndex >= 0 && ['critChance', 'statusChance'].every(k => groups[deIndex][0].src[k] == null ||
      Math.abs(Number(groups[deIndex][0].src[k]) - Number(k === 'critChance' ? weapon.criticalChance : weapon.procChance)) < 0.005);
    // (s54) An Arch-gun's fire modes on the ground reload as a heavy weapon does there, not as it recharges in space:
    // a Kuva Grattler 2.5 s for 4 s (read in the game, 2026-11-30, with its ground numbers). In a Necramech's hands
    // the game's Arsenal lists the space figure's wait instead (a Mausolon 4 s), which Pantheon does not show.
    const groundFacts = src => { const f = src && src.ground && entry.ground; const o = {}; if (f && Number(f.reload) > 0) o.reloadTime = Number(f.reload); if (f && Number(f.magazine) > 0) o.magazineSize = Number(f.magazine); return o; };
    // (s54) A fire mode with a magazine of its own (a wiki row's `magazine`, set through corrections.json): a Fulmin's
    // battery holds 60, which is 6 Semi-Auto shots (the game data's magazine) and 60 Full Auto ones. The game's
    // Arsenal lists Magazine 60 on its Auto block (read 2026-11-30; a Fulmin Prime 80).
    // (s54) What the game's Arsenal lists for a battery weapon's fire mode, where that is not its shots and its whole
    // refill: `arsenalMagazine` (the battery) and `arsenalReload` (the wait before it refills), also through
    // corrections.json. They change only what the bench lists (PantheonWeapon.kataExpected), never the damage.
    const ownFacts = src => {
      const o = {};
      if (src && Number(src.magazine) > 0) o.magazineSize = Number(src.magazine);
      if (src && Number(src.arsenalMagazine) > 0) o.arsenalMagazine = Number(src.arsenalMagazine);
      if (src && Number(src.arsenalReload) > 0) o.arsenalReload = Number(src.arsenalReload);
      return o;
    };
    // (s57) What the Condition Overload-style bonus needs to know of each attack (PantheonWeapon.conditionOverloadRule):
    // its name; whether it hangs off another hit (an explosion: the bonus only on the enemy hit directly, counted with
    // that hit); and for a charged shot with an uncharged one beside it, the uncharged base's share (the bonus is taken
    // from it: a Cernos' charged shot 50%, by the wiki's numbers for both).
    const isCharged = n => /charged/i.test(n || '') && !/uncharged/i.test(n || ''), isUncharged = n => /uncharged|quick/i.test(n || '');
    const coFacts = (a, ai, g) => {
      const o = { coAttack: a.src.name || g[0].src.name || '' };
      if (ai > 0 || a.src.parent != null) o.coChild = true;
      else if (isCharged(a.src.name)) {
        const un = groups.find(g2 => g2 !== g && isUncharged(g2[0].src.name));
        if (un && total(a.dmg) > 0) o.coShare = Math.min(1, total(un[0].dmg) / total(a.dmg));
      }
      return o;
    };
    const modes = groups.map((g, gi) => {
      const fromDe = gi === deIndex;
      const out = g.map((a, ai) => {
        let dmg = a.dmg;
        if (fromDe && rootOnly) { if (ai === 0) dmg = de.slice(); }
        else if (fromDe) {
          // Each of DE's damage types goes to the attacks that have it, shared by the wiki's proportions.
          // (s54) A slot past the named ones (a damage type the game added later) is in no wiki row: it stays with the
          // first attack, so it is never dropped.
          dmg = de.map((v, i) => { if (i >= TYPES.length) return ai === 0 ? v : 0; const share = g.reduce((s, x) => s + x.dmg[i], 0); return share ? v * a.dmg[i] / share : 0; });
          const wikiTotal = total(a.dmg), deTotal = total(dmg);
          if (Math.abs(wikiTotal - deTotal) > 0.01 * Math.max(1, deTotal)) notes.push(a.src.name + ': the wiki lists ' + +wikiTotal.toFixed(2) + ' damage, DE ' + +deTotal.toFixed(2) + '; DE\'s number is used.');
        }
        // (s54) The game data gives one critical chance and multiplier for the weapon. When they are another attack's
        // by the wiki, and the wiki has other ones for this attack, the wiki's are used: a Velocitus's charged shot in
        // the game, 2026-11-30, 120% and 7.7x (the wiki's 0.6 and 3.6 with its mods), where the game data's 0.3 and 2
        // are its uncharged shot's.
        const elsewhere = (k, deValue) => fromDe && ai === 0 && a.src[k] != null && Math.abs(Number(a.src[k]) - Number(deValue)) >= 0.005 &&
          groups.some((g2, i2) => i2 !== gi && g2[0].src[k] != null && Math.abs(Number(g2[0].src[k]) - Number(deValue)) < 0.005);
        const pick = (k, deValue) => elsewhere(k, deValue) ? Number(a.src[k]) : (fromDe && (ai === 0 || !rootSame)) ? deValue : (a.src[k] != null ? Number(a.src[k]) : deValue);
        return {
          name: a.src.name || ('Attack ' + (ai + 1)), shotType: a.src.shotType || null, falloff: a.src.falloff || null, parent: a.src.parent != null,
          punchThrough: a.src.punchThrough != null ? Number(a.src.punchThrough) : null,
          weapon: Object.assign({}, weapon, {
            damagePerShot: dmg, totalDamage: total(dmg),
            criticalChance: pick('critChance', weapon.criticalChance), criticalMultiplier: pick('critMultiplier', weapon.criticalMultiplier),
            procChance: pick('statusChance', weapon.procChance), multishot: pick('multishot', weapon.multishot || 1),
            fireRate: fromDe ? weapon.fireRate : (g[0].src.fireRate != null ? Number(g[0].src.fireRate) : weapon.fireRate)
          }, groundFacts(a.src), ownFacts(a.src), coFacts(a, ai, g), aoeFacts(g))
        };
      });
      return { name: g[0].src.name || ('Mode ' + (gi + 1)), fromDe, attacks: out };
    });
    // DE's own mode first.
    if (deIndex > 0) modes.unshift(modes.splice(deIndex, 1)[0]);
    if (deIndex < 0) return { modes: [], notes };
    if (modes.length === 1 && modes[0].attacks.length === 1) return null;
    return { modes, notes };
  }

  // Runs the weapon engine once per attack of a mode and adds them up. compute = PantheonWeapon.computeWeapon.
  function computeMode(compute, build, mode) {
    // (A mode that carries its own extraSum, from withPerks, is worked out with it: an Incarnon form's evolutions.)
    const own = mode.extraSum ? { extraSum: mode.extraSum } : null;
    const parts = mode.attacks.map(a => ({ name: a.name, shotType: a.shotType, falloff: a.falloff, punchThrough: a.punchThrough, result: Object.assign(compute(Object.assign({}, build, own, { weapon: a.weapon })), { area: a.shotType === 'AoE' }) }));
    const first = parts[0].result;
    const sum = k => parts.reduce((s, p) => s + (p.result[k] || 0), 0);
    const combined = Object.assign({}, first, {
      perShot: sum('perShot'),
      burstDps: sum('burstDps'),
      sustainedDps: parts.every(p => p.result.sustainedDps != null) ? sum('sustainedDps') : null,
      unknown: first.unknown, waiting: first.waiting, attacks: parts
    });
    return combined;
  }

  // Target maths for a combined result: each attack against the target, damage per second added up.
  function versusMode(versus, combined, target, damageTypes, strip) {
    const parts = combined.attacks.map(p => versus(p.result, target, damageTypes, strip));
    const healthDps = parts.reduce((s, v) => s + v.healthDps, 0), shieldDps = parts.reduce((s, v) => s + v.shieldDps, 0);
    const pastDps = parts.reduce((s, v) => s + (v.pastDps || 0), 0);
    const ttk = global.PantheonWeapon.secondsToKill(target, healthDps, shieldDps, pastDps);
    return Object.assign({}, parts[0], { healthDps, shieldDps, pastDps, ttk, perShotToHealth: parts.reduce((s, v) => s + v.perShotToHealth, 0), parts });
  }

  // A sourced correction to a weapon's base record in DE's export, for a record that holds a placeholder
  // (corrections.json "bases": DE id -> { set: { damage: { Puncture: 56, ... }, criticalChance, criticalMultiplier,
  // procChance, fireRate }, was, source }; s50: the Dark Split-Sword, 10 damage in the export). Returns a corrected
  // copy carrying _baseCorrection, or the record itself when there is nothing usable to set. types: DE's
  // damagePerShot order (PantheonWeapon.TYPES).
  function correctBase(record, fix, types) {
    const set = fix && fix.set;
    if (!record || !set || typeof set !== 'object') return record;
    const out = Object.assign({}, record);
    let changed = false;
    if (set.damage && typeof set.damage === 'object' && Array.isArray(types)) {
      const per = types.map(t => (typeof set.damage[t] === 'number' && set.damage[t] > 0 ? set.damage[t] : 0)), total = per.reduce((a, b) => a + b, 0);
      if (total > 0) { out.damagePerShot = per; out.totalDamage = total; changed = true; }
    }
    for (const k of ['criticalChance', 'criticalMultiplier', 'procChance', 'fireRate']) if (typeof set[k] === 'number' && set[k] >= 0) { out[k] = set[k]; changed = true; }
    if (!changed) return record;
    out._baseCorrection = { set, was: fix.was || null, source: String(fix.source || '') };
    return out;
  }
  // The same over a list of export records, in place (the game data in memory): how many were corrected. A record
  // already corrected is left.
  function applyBaseCorrections(list, corrections, types) {
    const fixes = (corrections && corrections.bases) || {};
    let n = 0;
    (list || []).forEach(w => {
      const fix = w && fixes[w.uniqueName];
      if (!fix || w._baseCorrection) return;
      const c = correctBase(w, fix, types);
      if (c !== w) { Object.assign(w, c); n++; }   // in place: other tables already point at this record
    });
    return n;
  }

  // The sourced corrections to the wiki's attack rows (corrections.json "weapons": DE id -> { attacks: { name: { set:
  // { 'damage.Cold': 150, 'falloff.EndRange': 4.9, punchThrough: 0.5 }, conflict, source } } }). Returns a copy of the
  // table with each corrected row carrying _corrections; the snapshot itself is not changed.
  function applyCorrections(table, corrections) {
    const fixes = (corrections && corrections.weapons) || {};
    const out = Object.assign({}, table || {});
    for (const [id, fix] of Object.entries(fixes)) {
      const rec = out[id];
      if (!rec || !Array.isArray(rec.attacks) || !fix || !fix.attacks) continue;
      const copy = JSON.parse(JSON.stringify(rec));
      for (const a of copy.attacks) {
        const f = fix.attacks[a.name];
        if (!f || !f.set) continue;
        for (const [path, value] of Object.entries(f.set)) {
          if (typeof value !== 'number') continue;
          const [section, field] = path.split('.');
          if (!field) { a[section] = value; continue; }
          a[section] = Object.assign({}, a[section] || {});
          a[section][field] = value;
        }
        a._corrections = { set: f.set, was: f.was || null, conflict: String(f.conflict || ''), source: String(f.source || '') };
      }
      out[id] = copy;
    }
    return out;
  }

  // (s54) Burst weapons take the wiki's Fire Rate of their first attack as `burstRate` (bursts a second, what the
  // game's Arsenal lists; see computeWeapon). weapons: ExportWeapons records, changed in place; table: the wiki's
  // weapon attacks by game id. Returns how many were given one.
  // A burst weapon with one attack is not in that table: it takes the rate from `rates` ({ game id: bursts a second },
  // the wiki's rates table; a Perigale 2 where the game data has 6.06 shots a second, read in the game, 2026-11-30).
  function burstRates(weapons, table, rates) {
    let n = 0;
    for (const w of weapons || []) {
      if (!w || !/^(auto )?burst$/i.test(String(w.trigger || ''))) continue;   // ("Auto Burst": a Battacor, 2.5 in the game's Arsenal)
      const row = table && table[w.uniqueName], first = row && Array.isArray(row.attacks) ? row.attacks.find(a => a && a.parent == null && !/incarnon/i.test(String(a.name || ''))) : null;
      if (first && Number(first.fireRate) > 0) { w.burstRate = Number(first.fireRate); n++; }
      else if (!row && rates && Number(rates[w.uniqueName]) > 0) { w.burstRate = Number(rates[w.uniqueName]); n++; }
    }
    return n;
  }
  // A build with its chosen Incarnon evolutions counted. I: PantheonIncarnon; perks: the chosen perks (tiersFor's
  // entries; empty slots skipped); when: the player's conditions ({ key: true }; none: only what is always on).
  // Returns { build (the normal attack: the perks on the weapon record and in extraSum), formBuild (the same for the
  // Incarnon form; a melee form's own bonus is added by arsenalModes), split (each fire mode's attacks with the perks
  // on their records and the mode's own extraSum; an Incarnon mode takes the form's side of each perk) }.
  // A perk's base damage goes to a mode's main hit only (the first Incarnon attack for the form), dmgAll to all.
  // formWhen (optional): the conditions for the Incarnon form's side, when they differ from the normal attack's
  // (ARSENAL_WHEN: what the game's Arsenal counts).
  function withPerks(I, build, split, perks, whenNormal, formWhen) {
    const list = (perks || []).filter(Boolean);
    if (!I || !list.length) return { build, formBuild: build, split };
    const w = build.weapon;
    const whenOf = inForm => (inForm && formWhen ? formWhen : whenNormal);
    // (s54) An evolution that gives fire rate after a hit through an enemy (Ardent Trigger) is counted where the
    // Arsenal counts it (ARSENAL_WHEN.punchHit), and twice on a bow, as fire rate mods are.
    const bow = typeof globalThis !== 'undefined' && globalThis.PantheonWeapon && globalThis.PantheonWeapon.weaponClass ? globalThis.PantheonWeapon.weaponClass(w) === 'Bow' : false;
    const sumOf = inForm => {
      const out = Object.assign({}, build.extraSum || {}), wh = whenOf(inForm);
      for (const [k, v] of Object.entries(I.perksSum(list, inForm, [], wh))) out[k] = (out[k] || 0) + v;
      if (wh && wh.punchHit) for (const perk of list) { const d = perk.derive; if (d && d.kind === 'punchHit' && d.sum && !(perk.mode === 'normal' && inForm) && !(perk.mode === 'form' && !inForm)) for (const [k, v] of Object.entries(d.sum)) out[k] = (out[k] || 0) + (Number(v) || 0) * (k === 'fireRate' && bow ? 2 : 1); }
      return out;
    };
    // An evolution that is worked out from the build's own stats and is always on goes on the record too, so the
    // arsenal's numbers have it (High Ground: critical chance from status chance; its mirror: status from critical).
    const normalStatus = Number(I.applyPerks(w, list, false, true, [], whenNormal).procChance) || 0;
    const grown = (rec, inForm) => {
      const out = Object.assign({}, rec), when = whenOf(inForm);
      if (inForm) out.incarnonForm = true;
      for (const perk of list) {
        const d = perk.derive;
        if (!d || (d.normalOnly && inForm) || (perk.mode === 'normal' && inForm) || (perk.mode === 'form' && !inForm) || (d.onlyWhen && !(when && when[d.onlyWhen]))) continue;
        // In the Incarnon form the game reads the NORMAL attack's status chance (the owner's Dera Vandal, 2026-11-26:
        // no mods, form 37.5% = 30% + 25% x 30%, the form's own status being 22%; three 60/60 mods: 51% = 30% + 25% x 84%).
        if (d.kind === 'ccFromSc') out.critFromStatus = inForm ? { k: d.k, max: d.max, from: normalStatus } : { k: d.k, max: d.max };
        else if (d.kind === 'scFromCc') out.statusFromCrit = { k: d.k, max: d.max };
        // (s54) Multishot that builds while firing, at its first step, where the Arsenal shows it (ARSENAL_WHEN).
        else if (d.kind === 'barrel' && inForm && when && when.oneStack) out.multishot = (Number(out.multishot) || 1) + (d.flat ? d.per : (Number(out.multishot) || 1) * d.per);
      }
      return out;
    };
    const side = inForm => Object.assign({}, build, { weapon: grown(I.applyPerks(w, list, inForm, true, [], whenOf(inForm)), inForm), extraSum: sumOf(inForm) });
    let formMain = true;
    const modes = split && Array.isArray(split.modes) ? split.modes.map(m => {
      const inForm = /incarnon/i.test(m.name);
      return Object.assign({}, m, { extraSum: sumOf(inForm), attacks: m.attacks.map((a, i) => {
        // (s54) In the Incarnon form the blast gains the evolution's base damage too. Read in the game, 2026-11-29:
        // Strun Wraith, +24: the form's hit 100 -> 124 and its blast 200 -> 224 (Slash 100.8, Puncture 44.8, Blast 78.4,
        // Viral 268.8); Braton Vandal, +46: the blast's Radiation 151 and Viral 113.2.
        const main = inForm ? (formMain || a.shotType === 'AoE') : i === 0;
        if (inForm) formMain = false;
        return Object.assign({}, a, { weapon: grown(I.applyPerks(a.weapon, list, inForm, main, [], whenOf(inForm), a.name), inForm) });
      }) });
    }) : null;
    return { build: side(false), formBuild: side(true), split: modes ? Object.assign({}, split, { modes }) : split };
  }

  // (s54) What the game's Arsenal counts of an evolution that waits for a condition, read off a player's own
  // weapons in the game, 2026-11-29:
  //   Braton Vandal, Daring Reverie (+12 damage, +34 more while a channelled ability is active): the normal attack
  //     shows +12 (Slash 24, total 219.7), the Incarnon form shows +46 (Slash 52.8, total 554.2, radial 264.2).
  //   Lato Vandal, Reified Bane (+10 damage, +14 more after a reload from empty): the normal attack shows +10 (total
  //     2,156.2), the form +24 (Slash 188.8, total 9,273.5). Deathtrap Trigger (critical chance and damage for a few
  //     seconds after switching to the weapon): counted in both (147.2% and 14.5x; 165.6% and 16.2x in the form).
  // Only these three conditions were seen. The others stay off until one is read in the game.
  //   Strun Wraith, Blazing Barrel (+24 damage; multishot builds by +5% a shot): the form shows one step of it,
  //     multishot 2.9 = 1.05 x (1 + 1.7 + 0.3 / 11) and Total 849.9 = (124 + 148.8 + 24) x that (`oneStack`).
  //   Atomos, Hoplite Virtue (+24 damage, +30 more after your shields break): the form shows +54 (Impact 154, Heat
  //     277.2, Total 1,323.3; the blast Heat 907.2, Blast 504).
  const EMBEDDED_BLAST = /\bGorgon\b/i;
  //   Paris, Ardent Trigger (+40% fire rate after a hit through an enemy), with Critical Delay (-20%, twice on a bow):
  //     charge time 0.36 s = 0.5 / (1 - 0.4 + 0.8), in both blocks (read 2026-11-30): counted, and doubled on the bow.
  const ARSENAL_WHEN = { normal: { justSwitched: true, punchHit: true }, form: { justSwitched: true, punchHit: true, channel: true, reloadEmpty: true, shieldBreak: true, oneStack: true } };

  // The upgrade screen's numbers for every way a weapon attacks, with nothing triggered (as the arsenal shows them).
  // W: PantheonWeapon; build: the engine's build; o: { split (splitAttacks' answer for a gun, or null; withPerks' when
  // evolutions are chosen), formBuild (the build for a melee Incarnon form, from withPerks; else `build`), meleeForm (a
  // melee weapon's Incarnon form from PantheonIncarnon.meleeFormOf, or null), formRecord (PantheonIncarnon.formRecord) }.
  // Returns modes: [{ name, index (the fire mode it is in split.modes; 0 for melee's normal attacks, 1 for its form),
  //   fromDe (false: the wiki's numbers only), incarnon, note, stats: [{ key, label, unit, value }],
  //   attacks: [{ name, area (true: it hits an area), radius (m, when known), edge (the share of the damage left at the
  //     edge, when known), types: [{ type, value }], total, own: [stat rows that differ from the mode's],
  //     card (the attack's status chance and weights and critical numbers, for its info cards) }] }].
  // Every stat row and damage type also has `full`, and every attack `totalFull`: the same number with every
  // conditional of the build turned on (PantheonWeapon.fullBuild).
  // (s54) A thrown melee weapon's throws and their explosions, from the wiki's attack table (entry): every row from
  // the first "Thrown" one on that is a throw or names one. Each is a record shaped like the weapon's own, so mods
  // work on it as on a normal hit (taken so: read in the game without mods only). The wiki's numbers are scaled by
  // the game data's normal hit over the wiki's, which is 1 unless the two disagree.
  // -> [{ name, weapon, area, radius, edge }]
  function thrownAttacks(weapon, entry) {
    if (!weapon || !entry || !Array.isArray(entry.attacks) || GUNS[weapon.productCategory]) return [];
    const at = entry.attacks.findIndex(a => a && a.shotType === 'Thrown');
    if (at < 1) return [];
    const wikiDmg = a => arrayFrom(Object.fromEntries(Object.entries(a.damage || {}).map(([k, v]) => [WIKI_TYPE[k] || k, v])));
    const base = total(wikiDmg(entry.attacks[0])), de = Number(weapon.totalDamage) || 0, k = base > 0 && de > 0 ? de / base : 1;
    return entry.attacks.slice(at).filter(a => a && (a.shotType === 'Thrown' || /throw/i.test(String(a.name || '')))).map(a => {
      const dmg = wikiDmg(a).map(v => v * k), num = (v, d) => (v != null && isFinite(Number(v)) ? Number(v) : d);
      return { name: a.name || 'Throw', area: a.shotType === 'AoE', radius: a.falloff && Number(a.falloff.EndRange) > 0 ? Number(a.falloff.EndRange) : null,
        edge: a.falloff && a.falloff.Reduction != null ? 1 - Number(a.falloff.Reduction) : null,
        weapon: Object.assign({}, weapon, { damagePerShot: dmg, totalDamage: total(dmg), criticalChance: num(a.critChance, weapon.criticalChance),
          criticalMultiplier: num(a.critMultiplier, weapon.criticalMultiplier), procChance: num(a.statusChance, weapon.procChance) }) };
    }).filter(t => t.weapon.totalDamage > 0);
  }
  // A gun: one mode per fire mode (normal, alt fire, charged, Incarnon form), each with its hit and its explosion; a
  // mode that is only the area part of the one before it ("Incarnon Form AoE") joins it.
  // A melee weapon: its normal attack, heavy attack, slam and heavy slam; and the same in its Incarnon form.
  function arsenalModes(W, build, o) {
    const opt = o || {}, w = build.weapon || {}, melee = W.isMelee ? W.isMelee(w) : w.productCategory === 'Melee';
    const SAME = ['critChance', 'critMultiplier', 'statusChance', 'multishot'];
    const block = (name, b, more) => {
      const rows = W.kataExpected(b), total = rows.find(r => r.key === 'damage'), r = W.computeWeapon(W.arsenalBuild(b));
      // (For the info cards: the status chance and how it is shared between the damage types, the critical numbers.)
      const more0 = { statusChance: r.statusChance, statusWeights: r.statusWeights, critChance: r.critChance, critMultiplier: r.critMultiplier, avgCrit: r.avgCrit, fireRate: r.fireRate, magazine: r.magazine, vigilante: r.vigilante || 0 };
      // Beside each arsenal number, the same with every conditional of the build on (`full`; W.fullBuild).
      const rowsF = W.kataExpected(b, true), totalF = rowsF.find(x => x.key === 'damage'), typesF = W.arsenalDamage(b, true), rF = W.computeWeapon(W.fullBuild(b));
      more0.full = { statusChance: rF.statusChance, statusWeights: rF.statusWeights, critChance: rF.critChance, critMultiplier: rF.critMultiplier, avgCrit: rF.avgCrit, fireRate: rF.fireRate, magazine: rF.magazine, vigilante: rF.vigilante || 0 };
      // (s54) A charged weapon: the game's Arsenal lists its charge time, not a fire rate (a Paris: "Charge Time 0.36s").
      if (r.chargeTime > 0) for (const [list, x] of [[rows, r], [rowsF, rF]]) { const at = list.findIndex(y => y.key === 'fireRate'); if (at >= 0) list[at] = { key: 'chargeTime', label: 'Charge time', unit: 's', value: x.chargeTime }; }
      const types = W.arsenalDamage(b).map(t => Object.assign({}, t, { full: (typesF.find(x => x.type === t.type) || {}).value }));
      for (const t of typesF) if (!types.some(x => x.type === t.type)) types.push({ type: t.type, value: 0, full: t.value });
      return Object.assign({ name, area: false, radius: null, edge: null, types, total: total ? total.value : 0, totalFull: totalF ? totalF.value : 0, own: [], card: more0, build: b, kind: 'normal',
        rows: rows.filter(x => x.key !== 'damage' && x.key !== 'heavyDamage').map(x => Object.assign({}, x, { full: (rowsF.find(y => y.key === x.key) || {}).value })) }, more || {});
    };
    // A part of an attack (heavy, slam) has the attack's damage types in the same shares.
    const shared = (types, total, totalFull) => { const sum = types.reduce((a, t) => a + t.value, 0), sumF = types.reduce((a, t) => a + (t.full || 0), 0);
      return sum > 0 && total > 0 ? types.map(t => ({ type: t.type, value: t.value * total / sum, full: sumF > 0 && totalFull > 0 ? (t.full || 0) * totalFull / sumF : null })) : []; };
    const finish = (mode, blocks) => {
      const first = blocks[0];
      mode.stats = first.rows;
      mode.attacks = blocks.map((b, i) => {
        const own = i ? b.rows.filter(r => SAME.includes(r.key) && Math.abs(r.value - ((first.rows.find(x => x.key === r.key) || {}).value || 0)) > 0.005) : [];   // (smaller than the screen can show: the same)
        return { name: b.name, area: b.area, radius: b.radius, edge: b.edge, types: b.types, total: b.total, totalFull: b.totalFull == null ? null : b.totalFull, own, card: b.card || null, build: b.build || null, kind: b.kind || 'normal', shown: b.shown || '' };
      });
      return mode;
    };
    if (melee) {
      const one = (b, mode) => {
        const first = block('Normal attack', b), r = W.computeWeapon(W.arsenalBuild(b)), rF = W.computeWeapon(W.fullBuild(b)), blocks = [first];
        const part = (name, total, totalFull, more) => { if (total > 0) blocks.push(Object.assign({ name, area: false, radius: null, edge: null, types: shared(first.types, total, totalFull), total, totalFull: totalFull > 0 ? totalFull : null, rows: [], build: b,
          kind: name === 'Heavy attack' ? 'heavy' : name === 'Slam' ? 'slam' : name === 'Slide attack' ? 'slide' : 'heavySlam' }, more || {})); };
        // (s54) The screen shows these, like the Total, before the damage types are rounded to the game's steps: the
        // engine's hit is after it. An Ack & Brunt, 2026-11-29: heavy 2,291 = 895 x 2.56 shown, 2,282.3 = 895 x
        // 2.55 after rounding. Only a rounding step is put back (under 2%).
        const back = (shown, hit) => { const k = hit > 0 && shown > 0 ? shown / hit : 1; return Math.abs(k - 1) < 0.02 ? k : 1; };
        // (2026-12-28) A bonus to the whole hit (a ticked ability buff such as Strangledome) is in no number of the Arsenal
        // column: the normal attack's leaves it out (kataExpected), so its heavy attack, slams and slide do too.
        const whole = r.finalMultiplier > 0 ? r.finalMultiplier : 1;
        const k = back(first.total, r.perShot / whole) / whole, kF = back(first.totalFull, rF.perShot);
        // (s54) A gunblade: the game's Arsenal lists the heavy attack as five normal hits, with elemental mods working
        // on four of them, though the shot really deals more (the wiki's figure, which the fight keeps). Read in the
        // game, 2026-11-29: Stropha (base 220), three configs: 13,891 = 3.85 x 220 x (5 + 4 x 2.85), 7,812 = 2.65 x 220 x
        // (5 + 4 x 2.1), 7,938; Sarpa (base 160): 4,352 = 1.6 x 160 x (5 + 4 x 3). `shown` says the row is the Arsenal's.
        const facts = typeof W.meleeFacts === 'function' ? W.meleeFacts(b.weapon || {}) : null;
        const gunblade = r.heavy && facts && facts.kind === 'Gunblade' && facts.heavy > 0 && r.baseTotal > 0;
        const arsenalHeavy = (x) => { const e = Math.max(0, x.preTotal / x.baseTotal - 1); return x.heavy.perHit * (5 + 4 * e) / (facts.heavy * (1 + e)); };
        if (gunblade) part('Heavy attack', arsenalHeavy(r) * k, rF.heavy ? arsenalHeavy(rF) * kF : 0, { shown: 'arsenal' });
        // (Wave E round 4) A thrown weapon's heavy attack is its throw's recall explosion, listed below as the game lists it.
        else if (r.heavy && !r.heavy.thrown) part('Heavy attack', r.heavy.perHit * k, rF.heavy ? rF.heavy.perHit * kF : 0);
        if (r.slam) {
          part('Slam', r.slam.hit * k, rF.slam ? rF.slam.hit * kF : 0, { area: true, radius: r.slam.radius, edge: r.slam.edge });
          part('Heavy slam', r.slam.heavyHit * k, rF.slam ? rF.slam.heavyHit * kF : 0, { area: true, radius: r.slam.heavyRadius, edge: r.slam.heavyEdge });
        }
        // (s54) The game's Arsenal lists a melee weapon's Slide Attack beside its Slam Attack (read in the game,
        // 2026-11-30: a Skana 120, a Prisma Skana 170, a Glaive Prime 328, each the game data's own number).
        if (r.slide) part('Slide attack', r.slide.hit * k, rF.slide ? rF.slide.hit * kF : 0);
        // (s54) A thrown weapon: the Arsenal lists its throw and the throw's explosion as attacks of their own (a
        // Glaive Prime, 2026-11-30: "Throw" 126 Slash, 27 Puncture, 27 Impact at 24% and 2.2x, and a Radial Attack of
        // 296 Blast over 4.8 m). The wiki's attack table has them, with the charged throw and the recall explosions.
        for (const t of thrownAttacks(b.weapon || w, opt.wikiEntry)) blocks.push(block(t.name, Object.assign({}, b, { weapon: t.weapon }), { area: t.area, radius: t.radius, edge: t.edge }));
        return finish(mode, blocks);
      };
      const modes = [one(build, { name: 'Normal', index: 0, fromDe: true, incarnon: false, note: '' })];
      const form = opt.meleeForm;
      if (form) {
        const extra = Object.assign({}, (opt.formBuild || build).extraSum || {});
        for (const [k, v] of Object.entries(form.sum || {})) extra[k] = (extra[k] || 0) + (Number(v) || 0);
        const fb = opt.formBuild || build;
        const rec = typeof opt.formRecord === 'function' ? opt.formRecord(fb.weapon || w, form) : (fb.weapon || w);
        const also = (form.hits || []).map(h => h.name).filter(Boolean);
        modes.push(one(Object.assign({}, opt.formBuild || build, { weapon: rec, extraSum: extra }),
          { name: 'Incarnon form', index: 1, fromDe: false, incarnon: true,
            note: [form.entry ? 'Entered with ' + form.entry : '', form.seconds ? 'lasts ' + form.seconds + ' s' : '', also.length ? 'adds ' + also.join(', ') + ' (not in these numbers)' : '', form.extra || ''].filter(Boolean).join('; ') }));
      }
      return modes;
    }
    const split = opt.split && Array.isArray(opt.split.modes) && opt.split.modes.length ? opt.split : null;
    if (!split) return [finish({ name: '', index: 0, fromDe: true, incarnon: false, note: '' }, [block('', build)])];
    const modes = [];
    split.modes.forEach((m, index) => {
      const blocks = m.attacks.map(a => block(a.name, Object.assign({}, build, m.extraSum ? { extraSum: m.extraSum } : null, { weapon: a.weapon }),
        { area: a.shotType === 'AoE', radius: a.falloff && Number(a.falloff.EndRange) > 0 ? Number(a.falloff.EndRange) : null,
          edge: a.falloff && a.falloff.Reduction != null ? 1 - Number(a.falloff.Reduction) : null }));
      // (s54) The Incarnon form's blast: the game's "Radial Attack" Total is the sum of its rows, with no multishot
      // (Strun Wraith 100.8 + 44.8 + 268.8 + 78.4 = 492.8 shown; Braton Vandal 151 + 113.2 = 264.2 shown).
      // (s54) A blast is as wide as its mods make it: Primed Fulmination (+44% blast radius) on an Atomos,
      // 2026-11-29: the game shows 11.38 m for the form's 7.9 m blast.
      for (const b of blocks) if (b.area && b.radius && b.build) { const wide = Number(W.computeWeapon(W.arsenalBuild(b.build)).blastRadius) || 0; if (wide) b.radius = b.radius * (1 + wide); }
      // Not on a Gorgon: its form's blast is a charge each projectile carries (the game lists an "Embed Delay"), and
      // its Total counts multishot: a Prisma Gorgon, 719.1 + 599.2 shown as 2,409 = 1,318.3 x (1.8 + 0.3 / 11).
      // The wiki table Pantheon keeps does not say which blasts are of that kind, so it is told by the weapon's name.
      // (In neither kind does the blast's Total count an evolution's base damage a second time.)
      // The same holds outside an Incarnon form: an Acceltra (23.3 + 93.3 + 139.9 shown as 256.5, with
      // multishot 1.8) and Akarius (942.8 + 419 + 1,194.1 shown as 2,555.9, with multishot 2.7).
      {
        const carried = /incarnon/i.test(m.name) && EMBEDDED_BLAST.test(String((build.weapon || {}).name || '')), shots = blocks[0] && (blocks[0].rows || []).find(r => r.key === 'multishot');
        const ms = carried && shots ? Number(shots.value) || 1 : 1, msFull = carried && shots ? Number(shots.full) || ms : 1;
        for (const b of blocks) if (b.area) { b.total = b.types.reduce((s, t) => s + (Number(t.value) || 0), 0) * ms; if (b.totalFull != null) b.totalFull = b.types.reduce((s, t) => s + (Number(t.full) || 0), 0) * msFull; }
      }
      // (s54) An Incarnon form whose projectile carries its blast shows no punch through (the game shows a locked 0):
      // Prisma Gorgon with Rifle Elementalist's +0.6, Strun Wraith and Atomos, where a Braton Vandal's and a Lato
      // Vandal's forms (no carried blast) show theirs.
      // The same outside a form: an Acceltra (Rifle Elementalist's +0.6) and Akarius show a locked 0.
      if (m.attacks.some(a => a.shotType === 'AoE' && a.parent === true)) for (const b of blocks) b.rows = (b.rows || []).filter(r => r.key !== 'punchThrough');
      const host = modes.find(x => m.name.indexOf(x.name + ' ') === 0);
      if (host && blocks.every(b => b.area)) { host.blocks.push(...blocks); return; }
      modes.push({ name: m.name, index, fromDe: !!m.fromDe, incarnon: /incarnon/i.test(m.name), note: '', blocks });
    });
    return modes.map(m => { const blocks = m.blocks; delete m.blocks; return finish(m, blocks); });
  }

  // One number of an attack, as the stats table shows it. b: the attack's build (arsenalModes puts it on each attack);
  // kind: 'normal', 'heavy', 'slam' or 'heavySlam'; key: a stat row's key, 'damage' (the total) or 'type:Heat'; full:
  // with every conditional on. A heavy attack's or slam's number is its total, whatever the key.
  function statValue(W, b, kind, key, full) {
    if (kind && kind !== 'normal') {
      const r = W.computeWeapon(full ? W.fullBuild(b) : W.arsenalBuild(b));
      return (kind === 'heavy' ? r.heavy && r.heavy.perHit : kind === 'slam' ? r.slam && r.slam.hit : kind === 'slide' ? r.slide && r.slide.hit : r.slam && r.slam.heavyHit) || 0;
    }
    if (/^type:/.test(key)) return (W.arsenalDamage(b, full).find(t => t.type === key.slice(5)) || { value: 0 }).value;
    return (W.kataExpected(b, full).find(r => r.key === key) || { value: 0 }).value;
  }
  // What each thing fitted to the build adds to one number: the number with it less the number without it, for the
  // arsenal's value and for the all-on one. [{ name, arsenal, full }], only those that change either. The lines need
  // not add up to the number: things multiply each other. Mods, the Exilus mod, the arcane, the Warframe's aura and
  // arcanes are taken out one at a time (the page adds Archon shards and Incarnon evolutions the same way).
  function contributions(W, b, kind, key) {
    const slots = [];
    (b.mods || []).forEach((x, i) => { if (x && x.mod) slots.push({ name: x.mod.name || 'Riven mod', without: () => Object.assign({}, b, { mods: b.mods.map((y, j) => (j === i ? null : y)) }) }); });
    for (const k of ['exilus', 'arcane', 'aura']) if (b[k] && b[k].mod) slots.push({ name: b[k].mod.name + (k === 'aura' ? ' (aura)' : ''), without: () => Object.assign({}, b, { [k]: null }) });
    (b.frameArcanes || []).forEach((x, i) => { if (x && x.mod) slots.push({ name: x.mod.name + ' (Warframe arcane)', without: () => Object.assign({}, b, { frameArcanes: b.frameArcanes.map((y, j) => (j === i ? null : y)) }) }); });
    const a0 = statValue(W, b, kind, key, false), a1 = statValue(W, b, kind, key, true);
    const eps = v => 5e-4 * Math.max(1, Math.abs(v));
    return slots.map(x => { const w = x.without(); return { name: x.name, arsenal: a0 - statValue(W, w, kind, key, false), full: a1 - statValue(W, w, kind, key, true) }; })
      .filter(x => Math.abs(x.arsenal) > eps(a0) || Math.abs(x.full) > eps(a1));
  }

  // A weapon whose form follows its stance (s52): the Dark Split-Sword is dual swords with a Dual Swords stance (or
  // none) and a heavy blade with a Heavy Blade stance, each form with its own numbers (the wiki's rows, one a form).
  // STANCE_FORMS: weapon id -> { the stance's kind (DE's compatName): the id the wiki files that form under }.
  // Returns the record itself, or a copy with the form's normal attack as its base (damage, critical chance and
  // multiplier, status chance, attack speed) and _form: the form's name. The same copy is given each time.
  const STANCE_FORMS = { '/Lotus/Weapons/Tenno/Melee/Swords/DarkSword/DarkSwordDaggerHybridWeapon': { 'Heavy Blade': '/Lotus/Weapons/Tenno/Melee/Swords/DarkSword/DarkSwordDaggerSingle' } };
  const formCopies = new WeakMap();
  function stanceForm(record, stance, table, types) {
    const forms = record && STANCE_FORMS[record.uniqueName], kind = stance && stance.compatName, id = forms && kind ? forms[kind] : null;
    const row = id && table ? table[id] : null, a = row && Array.isArray(row.attacks) ? row.attacks.find(x => x && x.name === 'Normal Attack') : null;
    if (!a || !a.damage || !Array.isArray(types)) return record;
    const kept = formCopies.get(record);
    if (kept && kept._form === kind) return kept;
    const per = types.map(t => (typeof a.damage[t] === 'number' && a.damage[t] > 0 ? a.damage[t] : 0)), total = per.reduce((x, y) => x + y, 0);
    if (!(total > 0)) return record;
    const out = Object.assign({}, record, { damagePerShot: per, totalDamage: total, _form: kind });
    for (const [from, to] of [['critChance', 'criticalChance'], ['critMultiplier', 'criticalMultiplier'], ['statusChance', 'procChance'], ['fireRate', 'fireRate']]) if (typeof a[from] === 'number' && a[from] >= 0) out[to] = a[from];
    formCopies.set(record, out);
    return out;
  }

  const api = { splitAttacks, thrownAttacks, computeMode, versusMode, applyCorrections, correctBase, applyBaseCorrections, withPerks, burstRates, ARSENAL_WHEN, arsenalModes, statValue, contributions, stanceForm, STANCE_FORMS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAttacks = api;
})(typeof window !== 'undefined' ? window : globalThis);
