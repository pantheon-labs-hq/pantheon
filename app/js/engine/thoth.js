// Pantheon engine: Thoth's scales, a build audit for Hephaestus (feature F3). Pure functions.
// Every finding is measured, not a rule of thumb: what each slot adds is the build's damage with the slot minus
// the damage without it (same maths as the cards); resisted / favoured damage types come from the wiki's
// damage-type table for the chosen target (codex 8.1). No letter grade: no source defines one, so the audit lists
// findings with their numbers and says what it does not check yet.
'use strict';

(function (global) {
  // evaluate(build) -> { dps, result, versus } for the build against the target (or without a target: burst DPS).
  // build: Hephaestus engine build ({ weapon, mods[8], exilus, arcane, frameArcanes[2], ... }).
  // info: { slotNames: [...10+], target: { name, faction } | null, damageTypes, typeMultiplier, isUtility(slot) }.
  function audit(build, evaluate, info) {
    const full = evaluate(build);
    const findings = [];
    const add = (level, text, data) => findings.push(Object.assign({ level, text }, data || {}));
    const base = full.dps || 0;
    const against = info.target ? 'against ' + info.target.name : 'in burst DPS';
    const pct = x => (Math.round(x * 1000) / 10) + '%';

    // 1. What each slot adds: the build without that slot.
    const slots = [];
    // Stats Pantheon does not count in arsenal-mode damage yet (status over time, weak points, utility...): a mod made
    // only of these shows no gain here, which says nothing about its worth.
    const UNCOUNTED = /^(statusChance|statusDuration|statusDamage|weakPointDamage|weakPointCritChance|headshotMultiplier|punchThrough|projectileSpeed|recoil|zoom|range|ammoMax|ammoEfficiency|holsterReload|comboDuration|initialCombo|extraComboChance|comboGainChance|slideCritChance|finisherDamage|parryAngle|arcaneRevive|procOnCrit|procOnProc|syndicateBurst|utility|heavyDamage|windUp|heavyEfficiency|slamDamage|blastRadius|beamRange|accuracy|bounce|lifeSteal|mobility|movementSpeed|sprintSpeed|dodgeSpeed|energy|energyRate|tennokai\w*|armorPerHit|channelingDamage|chargeRate|comboOnBleed|notModelled|statusChanceFinal|statusChanceFlat|headshotDamage|bodyshotDamage|lastShotDamage)$/;
    // Stats that add nothing until a condition is set (the combo counter, the status types on the enemy): Blood Rush,
    // Weeping Wounds and Condition Overload at a combo of 1 and no status are not useless.
    const CONDITION = /^(damagePerStatusType|critChancePerCombo|statusChancePerCombo)$/;
    const uncountedOnly = s => {
      if (!info.statsOf || !s || !s.mod) return false;
      const stats = info.statsOf(s);
      // One such stat is enough: Hunter Munitions (bleeds on critical hits) or a set mod with status chance beside a
      // damage type the weapon has none of shows no gain in direct hits, and is not useless for that.
      return stats.length > 0 && (stats.every(st => UNCOUNTED.test(st)) ? true : stats.some(st => UNCOUNTED.test(st)) ? 'partly' : false);
    };
    const triggered = s => !!(s && s.mod && ((info.hasTrigger && info.hasTrigger(s)) || (info.statsOf && info.statsOf(s).some(st => CONDITION.test(st)))));
    // A mod Pantheon reads no effect from at all (a heal on kill, a minimap reveal, an effect written as a sentence):
    // it shows no gain, and that says nothing about its worth either.
    const unread = s => !!(info.statsOf && s && s.mod && info.statsOf(s).length === 0);
    // A mod made only of reload speed and magazine size (with a target only: without one, burst DPS is the measure
    // and the page shows "with reloads" beside it).
    const HANDLING = /^(reloadSpeed|magazine)$/;
    const handlingOnly = s => { if (!info.target || !info.statsOf || !s || !s.mod) return false; const stats = info.statsOf(s); return stats.length > 0 && stats.every(st => HANDLING.test(st)); };
    const tryWithout = (label, kind, change, utility, uncounted, trigger, noStats, handling) => {
      const r = evaluate(change());
      const share = base > 0 ? (base - r.dps) / base : 0;
      slots.push({ label, kind, share, utility: !!utility, uncounted: uncounted === true, partly: uncounted === 'partly', trigger: !!trigger, unread: !!noStats, handling: !!handling });
    };
    (build.mods || []).forEach((s, i) => {
      if (!s || !s.mod) return;
      tryWithout(s.mod.name + ' (slot ' + (i + 1) + ')', 'mod', () => Object.assign({}, build, { mods: build.mods.map((x, j) => j === i ? null : x) }), info.isUtility && info.isUtility(s.mod), uncountedOnly(s), triggered(s), unread(s), handlingOnly(s));
    });
    if (build.exilus && build.exilus.mod) tryWithout(build.exilus.mod.name + ' (Exilus)', 'exilus', () => Object.assign({}, build, { exilus: null }), true);
    if (build.arcane && build.arcane.mod) tryWithout(build.arcane.mod.name + ' (arcane)', 'arcane', () => Object.assign({}, build, { arcane: null }), false, uncountedOnly(build.arcane), triggered(build.arcane), unread(build.arcane));
    (build.frameArcanes || []).forEach((a, i) => {
      if (!a || !a.mod) return;
      tryWithout(a.mod.name + ' (Warframe arcane)', 'frameArcane', () => Object.assign({}, build, { frameArcanes: build.frameArcanes.map((x, j) => j === i ? null : x) }), false, uncountedOnly(a), triggered(a));
    });
    slots.sort((a, b) => b.share - a.share);
    for (const s of slots) {
      if (s.utility) continue; // Exilus and utility mods are there for handling, not damage
      if (s.trigger && !s.uncounted && s.share < 0.005) { add('info', s.label + ' adds damage only when its triggered part is up (on-kill stacks, the combo counter, status types or arcane stacks under Conditions); as set now it adds nothing.', { slot: s.label }); continue; }
      if ((s.uncounted || s.partly) && Math.abs(s.share) < 0.005) { add('info', s.label + ' works on things Pantheon does not count yet (status over time, weak points or utility), so it shows no gain here.', { slot: s.label }); continue; }
      if (s.unread && !s.trigger && Math.abs(s.share) < 0.005) { add('info', s.label + ' does something Pantheon does not read as a number (its effect is written as a sentence, or is not about damage), so it shows no gain here.', { slot: s.label }); continue; }
      // (s54) Reload speed and magazine size count over several magazines. Against one enemy, measured by the time
      // to kill it, they show no gain: that is not a fault of the build (a player's builds: Primed Fast Hands,
      // Tactical Pump, Primed Slip Magazine and others stood under "to fix").
      if (s.handling && Math.abs(s.share) < 0.005) { add('info', s.label + ' is about reloading or magazine size, which count over several magazines, so it shows no gain ' + against + '.', { slot: s.label }); continue; }
      // (s54) A loss too small to show is no loss: it read "lowers damage by 0%".
      if (s.share < -0.0005) add('bad', s.label + ' lowers damage ' + against + ' by ' + pct(-s.share) + '.', { slot: s.label });
      else if (s.share < 0.005) add('bad', s.label + ' adds nothing to damage ' + against + '.', { slot: s.label });
      else if (s.share < 0.03) add('warn', s.label + ' adds only ' + pct(s.share) + ' ' + against + '.', { slot: s.label });
    }
    const empty = (build.mods || []).filter(s => !s || !s.mod).length;
    if (empty) add('warn', empty + ' of the 8 mod slots ' + PantheonFormat.word(empty, 'is', 'are') + ' empty.');

    // 2. Damage types against the target's health class (wiki damage-type table).
    if (info.target && info.damageTypes && full.result) {
      const parts = full.result.attacks ? full.result.attacks.map(p => p.result) : [full.result];
      const shares = {};
      let total = 0;
      for (const r of parts) for (const [t, v] of Object.entries(r.perType || {})) { shares[t] = (shares[t] || 0) + v; total += v; }
      const resisted = [], favoured = [];
      for (const [t, v] of Object.entries(shares)) {
        const m = info.typeMultiplier(info.damageTypes, t, info.target.faction);
        const share = total ? v / total : 0;
        if (m < 1 && share >= 0.05) resisted.push(t + ' (' + pct(share) + ' of the damage)');
        if (m > 1) favoured.push(t + ' (' + pct(share) + ')');
      }
      if (resisted.length) add('warn', info.target.faction + ' resists ' + resisted.join(', ') + ': that part does half damage.');
      const weak = Object.entries(info.damageTypes.Types || {}).filter(([, ty]) => (ty.Positives || []).includes(info.target.faction)).map(([n]) => n);
      const missing = weak.filter(t => !shares[t]);
      if (favoured.length) {
        add('good', info.target.faction + ' takes extra damage from ' + favoured.join(', ') + '.');
        if (missing.length) add('info', info.target.faction + ' is also weak to ' + missing.join(', ') + ', which this build does not deal.');
      } else if (weak.length) add('warn', 'No damage type ' + info.target.faction + ' is weak to. It takes extra damage from ' + weak.join(', ') + '.');
    }

    // 3. Critical chance: the average crit is linear in crit chance (codex 2.3), so 100% is not a damage step, but
    // below it some hits do not crit at all.
    const r0 = full.result || {};
    if (r0.critChance > 0.85 && r0.critChance < 1) add('info', 'Critical chance ' + pct(r0.critChance) + ': ' + pct(1 - r0.critChance) + ' of hits do not crit. Reaching 100% makes every hit a crit; the average damage rises smoothly either way.');

    // 4. How much of the damage rests on things that must be triggered (stacks, arcanes, combo).
    if (info.calm) {
      const calm = evaluate(info.calm(build));
      if (base > 0 && calm.dps < base * 0.8) add('info', pct(1 - calm.dps / base) + ' of this damage relies on triggered effects (on-kill stacks, arcane stacks, Warframe arcanes, combo). With none up: ' + Math.round(calm.dps).toLocaleString(PantheonFormat.locale()) + ' instead of ' + Math.round(base).toLocaleString(PantheonFormat.locale()) + '.');
    }

    // 5. The same mod twice (the game does not allow it, codex 10.8).
    const seen = new Map();
    for (const s of build.mods || []) { if (!s || !s.mod || s.mod.name === 'Riven') continue; seen.set(s.mod.name, (seen.get(s.mod.name) || 0) + 1); }
    for (const [n, c] of seen) if (c > 1) add('bad', n + ' is equipped ' + c + ' times; the game allows one.');

    const bad = findings.filter(f => f.level === 'bad').length, warn = findings.filter(f => f.level === 'warn').length;
    const verdict = bad ? bad + ' thing' + PantheonFormat.s(bad) + ' to fix' + (warn ? ', ' + warn + ' to look at' : '') : warn ? warn + ' thing' + PantheonFormat.s(warn) + ' to look at' : 'Nothing found to change ' + against + '.';
    return { verdict, findings, slots, dps: base };
  }

  // A Warframe config looked over (the Warframes part of Thoth's page, s48). Nothing here is a damage or survival
  // number: it is what the config itself shows. c: { mods: [{ name, rank, top } | null] (the 8 slots), aura, exilus,
  // arcanes: [{ name, rank, top } | null] (2), warnings: [text] (what a fitted thing needs and this config lacks, from
  // PantheonNeeds), missing (mods the config names that are no longer in the inventory), notes: [text] (things that
  // could not be read) }. Returns { verdict, findings: [{ level: 'bad' | 'warn' | 'info', text }], bad, warn, fitted }.
  function frameAudit(c) {
    const cfg = c || {}, findings = [];
    const add = (level, text) => findings.push({ level, text });
    const mods = Array.from({ length: 8 }, (_, i) => (cfg.mods || [])[i] || null), arcanes = [0, 1].map(i => (cfg.arcanes || [])[i] || null);
    const fitted = mods.filter(Boolean);
    // The same mod twice (the game does not allow it; a config read from an old save can show it).
    const count = new Map();
    for (const m of fitted.concat([cfg.exilus, cfg.aura].filter(Boolean))) count.set(m.name, (count.get(m.name) || 0) + 1);
    for (const [name, n] of count) if (n > 1) add('bad', name + ' is fitted ' + n + ' times.');
    const missing = Math.max(0, Math.floor(Number(cfg.missing) || 0));
    if (missing) add('bad', missing + ' mod' + PantheonFormat.s(missing) + ' of this config ' + PantheonFormat.word(missing, 'is', 'are') + ' no longer in your inventory.');
    for (const w of cfg.warnings || []) if (w) add('warn', String(w));
    const empty = 8 - fitted.length;
    if (empty) add('warn', empty + ' of the 8 mod slots ' + PantheonFormat.word(empty, 'is', 'are') + ' empty.');
    if (!cfg.aura) add('warn', 'No aura: an aura adds mod capacity as well as its effect.');
    const noArc = arcanes.filter(a => !a).length;
    if (noArc) add('warn', noArc === 2 ? 'Both arcane slots are empty.' : 'One arcane slot is empty.');
    if (!cfg.exilus) add('info', 'The Exilus slot is empty.');
    const low = fitted.concat([cfg.exilus, cfg.aura].filter(Boolean), arcanes.filter(Boolean)).filter(m => m.top != null && Number(m.rank) < Number(m.top));
    if (low.length) add('info', low.length + PantheonFormat.word(low.length, ' thing is', ' things are') + ' below top rank: ' + low.slice(0, 6).map(m => m.name + ' (' + m.rank + ' of ' + m.top + ')').join(', ') + (low.length > 6 ? ', and ' + (low.length - 6) + ' more' : '') + '.');
    for (const n of cfg.notes || []) if (n) add('info', 'Not read: ' + n + '.');
    const bad = findings.filter(f => f.level === 'bad').length, warn = findings.filter(f => f.level === 'warn').length;
    const verdict = bad ? bad + ' thing' + PantheonFormat.s(bad) + ' to fix' + (warn ? ', ' + warn + ' to look at' : '') : warn ? warn + ' thing' + PantheonFormat.s(warn) + ' to look at' : 'Nothing found to change.';
    return { verdict, findings, bad, warn, fitted: fitted.length };
  }

  // ---- Weapon grades (s57, 2026-12-02; the owner: "Weapons should be graded for the following: ramped DPS/time to
  // kill (TTK) for one target; ramped DPS against a group of enemies based on TTK for a single target;
  // AoE/chaining/multi-target/punch-through effectiveness; ratio of DPS between raw damage or status damage") ----
  // The letters are Pantheon's own judgement (no game source grades weapons), set against one level 200 Steel Path
  // enemy: the time a build needs to kill one, alone and in a group, and how many enemies one attack reaches. They live
  // in GRADE_STEPS so they can be read and changed in one place.
  const LETTERS = ['S', 'A', 'B', 'C', 'D', 'F'];
  const GRADE_STEPS = {
    // Seconds to kill one enemy (at most): S, A, B, C, D; slower is F. Set for a level 200 Steel Path enemy, whose
    // armour is at its cap (about 90% less damage) unless stripped: tried on made-up builds on 2026-12-02, a plain
    // Braton Prime crit build took about 116 s on a Heavy Gunner, a Kuva Bramma 67 s, an Ignis Wraith status build 22 s.
    ttk: [1, 3, 8, 20, 60],
    // Enemies one attack reaches on average (at least): S, A, B, C, D; fewer is F.
    reach: [4, 3, 2, 1.5, 1.15]
  };
  function letterAtMost(x, steps) { if (!(x >= 0) || !isFinite(x)) return 'F'; const i = steps.findIndex(s => x <= s); return LETTERS[i < 0 ? 5 : i]; }
  function letterAtLeast(x, steps) { if (!(x > 0)) return 'F'; const i = steps.findIndex(s => x >= s); return LETTERS[i < 0 ? 5 : i]; }
  // The words for a split of the damage between direct hits and status damage over time.
  function statusWord(share) { const s = Number(share) || 0; return s >= 0.65 ? 'Status' : s >= 0.35 ? 'Mixed' : 'Direct hits'; }
  // m: { hp (the enemy's health and shields), singleDps (ramped damage a second on one enemy), crowdDps (ramped damage a
  //     second over a group), size (enemies in the group), targets (enemies one attack reaches on average), statusShare
  //     (share of the damage from status effects over time, 0-1) }.
  // Returns { single: { ttk, dps, grade }, group: { size, seconds, perEnemy, dps, grade }, reach: { targets, gain, grade },
  //   split: { status, direct, word } }. The group is cleared at the crowd rate: size x hp / crowdDps (one enemy's TTK
  //   against the group's damage); its grade is the time per enemy on the TTK scale. A figure that cannot be worked out
  //   is null with grade '—'.
  function weaponGrades(m) {
    const hp = Number(m && m.hp) || 0, sd = Number(m && m.singleDps) || 0, cd = Number(m && m.crowdDps) || 0;
    const size = Math.max(1, Number(m && m.size) || 1), targets = Math.max(1, Number(m && m.targets) || 1);
    const ttk = hp > 0 && sd > 0 ? hp / sd : null;
    const perEnemy = hp > 0 && cd > 0 ? hp / cd : null;
    const st = Math.max(0, Math.min(1, Number(m && m.statusShare) || 0));
    return {
      single: { ttk, dps: sd, grade: ttk == null ? '—' : letterAtMost(ttk, GRADE_STEPS.ttk) },
      group: { size, seconds: perEnemy == null ? null : perEnemy * size, perEnemy, dps: cd, grade: perEnemy == null ? '—' : letterAtMost(perEnemy, GRADE_STEPS.ttk) },
      reach: { targets, gain: sd > 0 && cd > 0 ? cd / sd : 1, grade: letterAtLeast(targets, GRADE_STEPS.reach) },
      split: { status: st, direct: 1 - st, word: statusWord(st) }
    };
  }

  // (2026-12-19, polish pass 3) A time in seconds as a player reads it: "4.25 s", "38 s", "3.1 min", "33 min", "5.6 h".
  // Thoth's pages wrote "2,001 s to kill" where Athena writes minutes.
  function span(x) {
    if (x == null || !isFinite(x)) return '\u2014';
    const one = v => (v < 10 ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString(PantheonFormat.locale());
    if (x < 10) return (Math.round(x * 100) / 100).toLocaleString(PantheonFormat.locale()) + ' s';
    if (x < 60) return Math.round(x).toLocaleString(PantheonFormat.locale()) + ' s';
    if (x < 3600) return one(x / 60) + ' min';
    return one(x / 3600) + ' h';
  }

  const api = { audit, frameAudit, LETTERS, GRADE_STEPS, weaponGrades, statusWord, span };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonThoth = api;
})(typeof window !== 'undefined' ? window : globalThis);
