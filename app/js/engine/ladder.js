// Pantheon engine: the three damage figures the Build page leads with, what each one counts, and what each fitted
// slot adds to each of them. Pure functions: the weapon, attack and status engines are passed in, nothing is fetched.
// (Redesign pilot, s57, 2026-12-02. The owner: "present 3 primary numbers: arsenal damage, damage on X target, ramp
// damage on X target", the rest kept in their own places, and every figure saying what it counts.)
//
// 1. Arsenal damage: damage a second from the build as the game's Arsenal counts it (nothing triggered), no enemy.
// 2. Damage on the target: damage a second to the chosen enemy from hits, with the conditions as set (armour,
//    weaknesses, faction mod, the share of weak point hits). No status damage over time, no reloads.
// 3. Ramped damage on the target: damage a second once the fight has built up: every conditional of the build up
//    (kill and arcane stacks at their most, triggers met), status effects stacked, their damage over time and their
//    boosts counted, reloads counted. Read from the status fight against a copy of the target that cannot die, over
//    the last seconds of the run.
'use strict';

(function (global) {
  // What a figure can count. A figure says 'yes', 'no', or a few words ('as set', 'all on') for each.
  const INCLUDES = [
    { key: 'mods', label: 'Mods and arcanes' },
    { key: 'crit', label: 'Critical hits (average)' },
    { key: 'multishot', label: 'Multishot' },
    { key: 'rate', label: 'Fire rate' },
    { key: 'conditionals', label: 'Conditional effects' },
    { key: 'weak', label: 'Weak point hits' },
    { key: 'enemy', label: 'Armour, weakness, faction' },
    { key: 'reload', label: 'Reloads' },
    { key: 'status', label: 'Status damage over time' },
    { key: 'boosts', label: 'Status boosts to hits' }
  ];

  const RAMP_SECONDS = 30;   // how long the ramp fight runs, unless the player picks another length
  const RAMP_CHOICES = [10, 20, 30, 60, 120];   // the lengths the Build page offers (the owner, 2026-12-02: "selectable, default 30 s")
  const RAMP_WINDOW = 5;     // the last seconds its rate is read over (half the fight, for a fight shorter than 10 s)
  // A ramp length as asked for: one of the choices, else the default.
  function rampLength(s) { const n = Number(s); return RAMP_CHOICES.includes(n) ? n : RAMP_SECONDS; }
  const HUGE = 1e12;         // the health of a target that cannot die (well inside a double's exact range)

  // Damage a second over [from, to] of a status fight's timeline (health snapshots every 0.5 s), or null.
  function rateBetween(timeline, from, to) {
    const a = nearest(timeline, from), b = nearest(timeline, to);
    if (!a || !b || b.t <= a.t) return null;
    return (a.health + (a.shield || 0) - b.health - (b.shield || 0)) / (b.t - a.t);
  }
  function nearest(timeline, t) {
    let best = null;
    for (const s of timeline || []) if (!best || Math.abs(s.t - t) < Math.abs(best.t - t)) best = s;
    return best;
  }
  // The rate second by second ([{ t, rate }]) and when it first reached 90% of the final rate.
  function rampCurve(timeline, end) {
    const out = [];
    for (let t = 1; t <= end + 1e-9; t += 1) { const r = rateBetween(timeline, t - 1, t); if (r != null) out.push({ t, rate: r }); }
    return out;
  }

  // o: { W (PantheonWeapon), A (PantheonAttacks), S (PantheonStatus, optional), build, mode (a fire mode or null),
  //      target (scaled enemy or null), damage (the damage-type table), strip (armour strip %), rampSeconds (the ramp
  //      fight's length, one of RAMP_CHOICES; default 30) }
  // Returns { arsenal, target, ramp, details } where each figure is { value, unit, includes: { key: word }, triggered
  // ([{ name, trigger, stacks, of }]: the triggered parts it counted, from the weapon engine), ... }.
  function primary(o) {
    const { W, A } = o;
    const compute = b => (o.mode ? A.computeMode(W.computeWeapon, b, o.mode) : W.computeWeapon(b));
    const versus = (r, t) => (r.attacks ? A.versusMode(W.versusTarget, r, t, o.damage, o.strip) : W.versusTarget(r, t, o.damage, o.strip));
    const ra = compute(W.arsenalBuild(o.build));
    const r = compute(o.build);
    const weakSet = !!(r.weak && r.weak.share > 0) || (r.aimFactor != null && Math.abs(r.aimFactor - 1) > 1e-9);
    const out = {
      arsenal: { value: ra.burstDps, unit: 'a second', perShot: ra.perShot * (ra.multishot || 1), avgCrit: ra.avgCrit, triggered: [],
        includes: { mods: 'yes', crit: 'yes', multishot: 'yes', rate: 'yes', conditionals: 'no', weak: 'no', enemy: 'no', reload: 'no', status: 'no', boosts: 'no' } },
      target: null, ramp: null,
      details: { oneHit: r.perShot * (r.multishot || 1) * (r.avgCrit || 1), firing: r.burstDps, withReloads: r.sustainedDps, result: r }
    };
    if (!o.target) return out;
    const v = versus(r, o.target);
    out.details.versus = v;
    out.details.ttkHits = v.ttk;
    out.target = { value: (o.target.health + (o.target.shield || 0)) / Math.max(v.ttk, 1e-9), unit: 'a second', healthDps: v.healthDps, shieldDps: v.shieldDps, ttk: v.ttk,
      triggered: (r.triggeredOn || []).filter(x => !x.fightOnly), waiting: r.waiting || [],   // (what acts only through statuses is the ramp's)
      includes: { mods: 'yes', crit: 'yes', multishot: 'yes', rate: 'yes', conditionals: 'as set', weak: weakSet ? 'as set' : 'no', enemy: 'yes', reload: 'no', status: 'no', boosts: 'no' } };
    if (!o.S) return out;
    const rf = compute(W.fullBuild(o.build));
    const vf = versus(rf, o.target);
    const parts = rf.attacks ? rf.attacks.map(p => p.result) : [rf];
    const endless = Object.assign({}, o.target, { health: HUGE, shield: 0 });
    const len = rampLength(o.rampSeconds), win = Math.min(RAMP_WINDOW, len / 2);
    const sim = o.S.simulate(parts, endless, o.damage, W.typeMultiplier, { bane: vf.bane, strip: o.strip, tauStacks: (o.build.conditions || {}).tauStacks, seconds: len });
    const value = rateBetween(sim.timeline, len - win, len);
    const curve = rampCurve(sim.timeline, len);
    const top = value || 0, reached = curve.find(c => c.rate >= 0.9 * top);
    out.ramp = { value: value == null ? 0 : value, unit: 'a second', seconds: len, window: win, curve, triggered: rf.triggeredOn || [], rampTime: reached ? reached.t : null, statusShare: sim.statusShare, dealt: sim.dealt, notModelled: sim.notModelled,
      includes: { mods: 'yes', crit: 'yes', multishot: 'yes', rate: 'yes', conditionals: 'all on', weak: weakSet ? 'as set, on status ticks too' : 'no', enemy: 'yes', reload: 'yes', status: 'yes', boosts: 'yes' } };
    return out;
  }

  // What each fitted slot adds to each of the three figures: the figure with it, less the figure without it, as a
  // share of the figure with it (negative: the build does better without it). Slots: mods by their index, the
  // Exilus mod, the weapon's arcane and the Warframe's arcanes. Returns [{ key, name, arsenal, target, ramp }]
  // (target and ramp are null without a target). The shares need not add up: things multiply each other.
  function slotShares(o) {
    const b = o.build, slots = [];
    (b.mods || []).forEach((x, i) => { if (x && x.mod) slots.push({ key: 'mod' + i, name: x.mod.name || 'Riven mod', without: Object.assign({}, b, { mods: b.mods.map((y, j) => (j === i ? null : y)) }) }); });
    if (b.exilus && b.exilus.mod) slots.push({ key: 'exilus', name: b.exilus.mod.name, without: Object.assign({}, b, { exilus: null }) });
    if (b.arcane && b.arcane.mod) slots.push({ key: 'arcane0', name: b.arcane.mod.name, without: Object.assign({}, b, { arcane: null }) });
    (b.frameArcanes || []).forEach((x, i) => { if (x && x.mod) slots.push({ key: 'framearcane' + i, name: x.mod.name, without: Object.assign({}, b, { frameArcanes: b.frameArcanes.map((y, j) => (j === i ? null : y)) }) }); });
    const base = o.base || primary(o);
    const share = (now, was) => (now > 0 ? (now - was) / now : 0);
    return slots.map(s => {
      const p = primary(Object.assign({}, o, { build: s.without }));
      return { key: s.key, name: s.name,
        arsenal: share(base.arsenal.value, p.arsenal.value),
        target: base.target && p.target ? share(base.target.value, p.target.value) : null,
        ramp: base.ramp && p.ramp ? share(base.ramp.value, p.ramp.value) : null };
    });
  }

  // A share as the tiles write it: "+12%", "-3%", "0%".
  function shareText(x) {
    if (x == null || !isFinite(x)) return '—';
    const p = Math.round(x * 100);
    return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '%';
  }

  const api = { INCLUDES, RAMP_SECONDS, RAMP_CHOICES, RAMP_WINDOW, rampLength, primary, slotShares, rateBetween, rampCurve, shareText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonLadder = api;
})(typeof window !== 'undefined' ? window : globalThis);
