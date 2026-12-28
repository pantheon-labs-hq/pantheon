// Pantheon engine: a Warframe loadout's survival and resource economy, and what each slot adds to it (redesign, s57,
// 2026-12-02). Pure functions: no file, network or page access. Load after uptime.js and frame-planner.js.
//
// The owner (2026-12-02): what each mod gives a Warframe or companion build, in utility or survival, measured against
// the rest of the same loadout (Link Vitality, Synth Deconstruct); "it's not just healing, but if there's equilibrium or
// a health/energy conversion archon shard it contributes to energy economy."
//
// Five figures for a loadout (a Warframe build plus the names of its companion's mods):
//   Survival  the Warframe planner's own: the damage it can take in a minute under fire (PantheonFramePlanner.measure)
//   Energy    energy the loadout makes a second on its own (PantheonUptime: orbs, mods, arcanes, shards, the kit)
//   Health    health it gets back a second: regeneration, Health Orbs picked up (enemies' and the loadout's own, 50
//             each), and every sustain entry the build counts that gives health (pickups turned into health, heals on
//             a trigger, a share of max health...)
//   Shields   shields it gets back a second (s57, the owner: "Shields and overguard"): natural recharge for the share of
//             the time out of fire (PantheonSurvival.shieldRecharge, with the build's recharge and delay mods), and every
//             sustain entry that gives shields (Topaz shard on Blast kills, Augur mods' share of energy spent, companions'
//             shield boosts, Harrow's Condemn...)
//   Overguard Overguard it gains a second from mods, arcanes and companions, and the Overguard the kit holds at once
//             (the survival engine's pool: Iron Skin and the like), which is a pool, not a rate
// Chains count because each figure is worked out for the whole loadout: a companion's Synth Deconstruct makes Health
// Orbs, which are health on their own and energy through Equilibrium or a Violet Archon shard; taking it out lowers both.
// What a slot adds: the figure with it less the figure without it (`slotShares`), so a pair that feeds each other shows
// on both halves. Event rates (kills, orbs, hits a minute) are the uptime engine's settings, not predictions.
'use strict';

(function (global) {
  const U = () => global.PantheonUptime, FP = () => global.PantheonFramePlanner;
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);

  // One resource a second from one sustain entry, at the event rates in ctx (PantheonUptime.evaluate's context).
  // resource: 'health', 'shield' or 'overguard'; max: { health, shield } (a share of a maximum is of the resource's own,
  // and Overguard's is of max health unless the text names shields). Orbs an entry drops are not counted here: they are
  // in ctx.orbs, and every Health Orb picked up is counted once, in `measure`.
  function gainOf(entry, ctx, resource, max) {
    const u = U(), r0 = u.eventsPerMinute(entry, ctx);
    const mx = max || {};
    let total = 0;
    for (const g of entry.gives || []) {
      if (g.resource !== resource || g.capacity) continue;   // (capacity: a larger maximum, which frame-stats counts)
      const cont = r0 == null, per = cont ? (entry.cooldown ? 60 / entry.cooldown : null) : u.limit(r0, entry);
      const of = resource === 'shield' || (resource === 'overguard' && /shield/i.test(g.from || '')) ? num(mx.shield) : num(mx.health);
      switch (g.unit) {
        case 'per-second': {
          // (An "always" health regeneration a second is frame-stats' regeneration, already in the figure: not twice.)
          if (cont) { if (!(resource === 'health' && g.rate)) total += num(g.amount); break; }
          total += num(g.amount) * Math.min(1, per * (entry.duration || ctx.R.buffSeconds) / 60);
          break;
        }
        case 'flat': total += num(g.amount) * (per == null ? 0 : per) / 60; break;
        case 'percent-max': total += num(g.amount) / 100 * of * u.shareOfMax(g, entry, per, ctx.R.buffSeconds); break;
        case 'percent': {
          const from = String(g.from || ''), chance = entry.chance != null ? entry.chance / 100 : 1;
          const pick = /energy (orb|pickup)/i.test(from) ? u.ORB.energy * ctx.orbs.energy : /health (orb|pickup)/i.test(from) ? u.ORB.health * ctx.orbs.health : 0;
          total += num(g.amount) / 100 * pick * chance / 60;
          break;
        }
        case 'convert':
          if (/damage on health/i.test(g.from || '')) total += num(g.amount) / 100 * ctx.R.healthDamagePerMinute / 60;
          // A share of the energy spent (Brief Respite: "150% of Energy spent to Shields"): the kit's energy a minute; or so
          // much for each point spent (Molt Reconstruct: "6 Health for each Energy point spent").
          else if (/energy spent/i.test(g.from || '')) total += (/per point/i.test(g.from) ? num(g.amount) : num(g.amount) / 100) * num(ctx.spent) / 60;
          break;
        default: break;
      }
    }
    return total;
  }
  // Health a second from one sustain entry (as gainOf, for health).
  function healthOf(entry, ctx, maxHealth) { return gainOf(entry, ctx, 'health', { health: maxHealth }); }

  // One loadout's figures. ctx: the Warframe planner's context (framePlannerCtx) with companionMods: [names]; build: the
  // planner's build. Returns { survival, energy, energyNeeded, health, healthSources: [{ name, perSecond }], orbs,
  // uptimeScore, measured (the planner's whole result) }.
  function measure(ctx, build) {
    const m = FP().measure(ctx, build), d = m.detail, up = d.uptime, c = up.context || { R: up.rates, orbs: up.orbs };
    const maxHealth = num(d.frameStats && d.frameStats.stats && d.frameStats.stats.health);
    const sources = [];
    const regen = num(d.healPerSecond);
    if (regen) sources.push({ name: 'Health regeneration', perSecond: regen });
    const orbs = num(c.orbs && c.orbs.health);
    if (orbs) sources.push({ name: 'Health Orbs picked up', perSecond: orbs * U().ORB.health / 60 });
    for (const e of up.counted || []) { const h = healthOf(e, c, maxHealth); if (h > 1e-9) sources.push({ name: e.name, perSecond: h }); }
    // Shields: natural recharge between fights (none for a kit that runs on shields: Hildryn's recharge is its energy),
    // then every entry that gives shields.
    const maxShield = num(d.frameStats && d.frameStats.stats && d.frameStats.stats.shield), sv = d.survival || {}, sm = sv.shieldMods || {};
    const shieldSources = [];
    if (maxShield > 0 && up.runsOn !== 'shield' && global.PantheonSurvival) {
      const rate = global.PantheonSurvival.shieldRecharge(maxShield, sm.rechargeBonus, sm.delayReduction).perSecond * num(c.R && c.R.shieldRechargeShare);
      if (rate > 1e-9) shieldSources.push({ name: 'Shield recharge between fights', perSecond: rate });
    }
    const max = { health: maxHealth, shield: maxShield };
    for (const e of up.counted || []) { const s = gainOf(e, c, 'shield', max); if (s > 1e-9) shieldSources.push({ name: e.name, perSecond: s }); }
    // Overguard, Warframe by Warframe (PantheonOverguard.plan): the pool an ability holds and what it is multiplied by
    // (Iron Skin from armour and Strength, Ironclad Charge), what adds or regenerates without breaking (Light Verse,
    // Final Verse on kills, Naraemagi past full shields, Icy Avalanche, Rhythm Guard), each held to its cap. Then what
    // other mods, arcanes and companions give a second. The kit's own sweep entries are the plan's, not counted twice.
    const OG = global.PantheonOverguard, slotName = x => (x && x.mod && x.mod.name) || null;
    const fitted = [].concat(build && build.mods || [], [build && build.aura, build && build.aura2, build && build.exilus]).map(slotName).filter(Boolean);
    const hitsPerMinute = num(c.R && c.R.hitsPerMinute), hitDamage = num(d.hitDamage);
    const og = OG ? OG.plan({ frame: ctx.frame, table: ctx.table, strength: d.abilityStats && d.abilityStats.stats && d.abilityStats.stats.strength, armor: d.frameStats && d.frameStats.stats && d.frameStats.stats.armor,
      maxShield, mods: fitted, helminth: build && build.helminth, rates: c.R, castsOf: c.castsOf, casts: c.casts, shieldLoss: hitsPerMinute * hitDamage / 60, outOfFire: c.R && c.R.shieldRechargeShare,
      duration: d.abilityStats && d.abilityStats.stats && d.abilityStats.stats.duration, maxHealth,
      // (s57) The Warframe's arcanes (Arcane Circumvent), an Archgun carried (ctx.archgun, unless false: most loadouts
      // carry one), the secondary's arcane and damage when the caller knows them (ctx.secondary), the enemies' level.
      arcanes: (build && build.arcanes || []).map(slotName).filter(Boolean), archgun: ctx.archgun !== false, secondary: ctx.secondary || null, level: ctx.level }) : { sources: [], held: 0, perSecond: 0, cap: null };
    const overguardSources = og.sources.filter(x => x.perSecond > 1e-9).map(x => ({ name: x.name, perSecond: x.perSecond }));
    const handled = new Set(OG ? OG.HANDLED : []);
    for (const e of up.counted || []) {
      if (e.kind === 'ability' || e.kind === 'helminth' || handled.has(e.name)) continue;
      const o = gainOf(e, c, 'overguard', max); if (o > 1e-9) overguardSources.push({ name: e.name, perSecond: o });
    }
    const held = og.held;
    const sum = list => list.reduce((t, s) => t + s.perSecond, 0);
    return { survival: num(m.measures.survival.value), energy: num(up.made), energyNeeded: num(up.needed), runsOn: up.runsOn,
      health: sum(sources), healthSources: sources, shield: sum(shieldSources), shieldSources, maxShield,
      overguard: sum(overguardSources), overguardSources, overguardHeld: held, overguardCap: og.cap, overguardPlan: og.sources, orbs: c.orbs, uptimeScore: up.score, measured: m };
  }

  // The build with one slot taken out. key: 'aura', 'aura2', 'exilus', 'mod0'..'mod7', 'arcane0', 'arcane1', 'shard0'...
  // (an index into build.shards) or 'comp0'... (an index into ctx.companionMods). Returns { ctx, build }.
  function without(ctx, build, key) {
    const b = Object.assign({}, build, { mods: (build.mods || []).slice(), arcanes: (build.arcanes || []).slice(), shards: (build.shards || []).slice() });
    let c = ctx;
    const n = Number((/\d+$/.exec(key) || [])[0]);
    if (key === 'aura' || key === 'aura2' || key === 'exilus') b[key] = null;
    else if (/^mod\d+$/.test(key)) b.mods[n] = null;
    else if (/^arcane\d+$/.test(key)) b.arcanes[n] = null;
    else if (/^shard\d+$/.test(key)) b.shards.splice(n, 1);
    else if (/^comp\d+$/.test(key)) c = Object.assign({}, ctx, { companionMods: (ctx.companionMods || []).map((x, i) => (i === n ? null : x)) });
    return { ctx: c, build: b };
  }

  // What each slot adds. slots: [{ key (as `without` takes it), name, page (the page's own key for it, optional) }].
  // Returns { base, list: [{ key, page, name, survival, energy, health, survivalShare, energyShare, healthShare }] }:
  // survival, energy and health are what the loadout loses without it (energy and health a second); the shares are
  // those losses as a share of the loadout's figure (0 when the figure is 0).
  function slotShares(ctx, build, slots) {
    const base = measure(ctx, build);
    const share = (now, lost) => (now > 1e-9 ? lost / now : 0);
    const list = (slots || []).map(s => {
      const w = without(ctx, build, s.key), r = measure(w.ctx, w.build);
      const sv = base.survival - r.survival, en = base.energy - r.energy, he = base.health - r.health, sh = base.shield - r.shield, og = base.overguard - r.overguard;
      const ogh = base.overguardHeld - r.overguardHeld;
      return { key: s.key, page: s.page || s.key, name: s.name, survival: sv, energy: en, health: he, shield: sh, overguard: og, overguardHeld: ogh,
        survivalShare: share(base.survival, sv), energyShare: share(base.energy, en), healthShare: share(base.health, he),
        shieldShare: share(base.shield, sh), overguardShare: share(base.overguard, og), overguardHeldShare: share(base.overguardHeld, ogh) };
    });
    return { base, list };
  }

  const api = { gainOf, healthOf, measure, without, slotShares };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonEconomy = api;
})(typeof window !== 'undefined' ? window : globalThis);
