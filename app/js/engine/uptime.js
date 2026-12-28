// Pantheon engine: a Warframe build's uptime, energy needed against energy made (plan 20 step 2d, session s42). Pure
// functions, no file or network access. Uses PantheonAbilities (costs, durations, Efficiency and Duration) and
// PantheonSustain (the sweep's entries, and the ones a build meets).
//
// Needed, a second, for each ability the player wants up (WARFRAME Wiki, ability pages, read 2026-11-25):
//   kept up for its duration:  cost x Efficiency's cost factor / (duration x Duration)
//   channelled:                drain a second x max((200% - Efficiency) / Duration, 25%) (CHANNEL_DRAIN below)
//   cast now and then:         cost x Efficiency's factor x casts a minute / 60 (BASELINE.castsPerMinute)
// Made, a second: every sustain entry the build counts (PantheonSustain.forBuild) that gives energy, worked out at the
// event rates of BASELINE (kills, orbs and hits a minute: the game publishes none of these, so they are settings said
// in layer 3). Orbs: an Energy Orb restores 25 energy, a Health Orb 50 health, a Universal Orb 25 of each (wiki, Dagath
// passive page). Focus ways (Zenurik) and squadmates are outside help: shown, but not in the score.
// Score 0-10: 10 when what the build makes on its own covers everything wanted; 0 when it covers nothing.
// Lavos runs on cooldowns, Hildryn on shields (costType in the ability table); their card says so.
'use strict';

(function (global) {
  const ORB = { energy: 25, health: 50, universal: 25 };
  const BASELINE = {
    castsPerMinute: 6,             // an ability cast now and then: every 10 s
    killsPerMinute: 30, abilityKillShare: 0.5, killsPerCast: 1, enemiesHitPerCast: 6, enemiesNear: 6,
    energyOrbsPerMinute: 2, healthOrbsPerMinute: 3,
    hitsPerMinute: 120, healthDamagePerMinute: 300,
    headshotKillsPerMinute: 6, meleeKillsPerMinute: 10, meleeHitsPerMinute: 60, heavyAttacksPerMinute: 6,
    weaponHitsPerMinute: 120, weaponStatusPerMinute: 60, reloadsPerMinute: 6, operatorPerMinute: 2, mercyPerMinute: 1,
    companionPerMinute: 10, shieldBreaksPerMinute: 2, lowEnergyPerMinute: 1, buffSeconds: 10,
    enemyShieldsArmour: 1000,      // an enemy's shields plus armour, for what Pillage takes back
    shieldRechargeShare: 0.25      // share of the time out of fire, when natural shield recharge runs
  };
  // Drain a second at rank 3 for channelled abilities (each ability's wiki page, 2026-11-25). per: 'enemy' multiplies by
  // enemies near (to a cap), 'kill' by kills, 'shot' by shots a minute; resource 'shield' for Hildryn.
  const CHANNEL_DRAIN = {
    'Sound Quake': { perSecond: 13 }, Hysteria: { perSecond: 5 }, Renewal: { perSecond: 3.5, note: 'per ally healed' }, Prism: { perSecond: 10 },
    Peacemaker: { perSecond: 15 }, Penumbra: { perSecond: 5 }, 'Spectral Scream': { perSecond: 3 }, Effigy: { perSecond: 10 },
    'Exalted Blade': { perSecond: 2.5 }, 'Pacify & Provoke': { perSecond: 0.5, per: 'enemy', note: 'Night form, per enemy in range' },
    'Mend & Maim': { perSecond: 3.5 }, 'Primal Fury': { perSecond: 5 }, Navigator: { perSecond: 3, note: 'rises 2 a second while steering' },
    Prowl: { perSecond: 3, note: '1 standing still, 3 moving' }, 'Artemis Bow': { perShot: 15, note: 'per shot, no drain' }, 'Warding Grace': { perSecond: 10 },
    Razorwing: { perSecond: 5 }, 'Mass Vitrify': { perSecond: 5, note: '3 rising to 5' }, Elude: { perSecond: 2.5 },
    'Aegis Storm': { perSecond: 25, resource: 'shield', perEnemy: 25, note: '25 shields a second, plus 25 per enemy lifted' },
    Haven: { perSecond: 0, resource: 'shield', perEnemy: 25, toggle: true, note: '25 shields a second per enemy linked (5 per ally)' },
    'Sol Gate': { perSecond: 12, note: '24 when boosted' }, 'Mach Rush': { perSecond: 12.5 }, Pulverize: { perSecond: 3, note: 'on an empty stomach' },
    Immolation: { perSecond: 4, note: 'none until full heat, then rising 0.4 a second every second (4 after 10 s)' }, 'Guard Mode': { perSecond: 5 },
    'Exalted Ironbride': { perSecond: 2.5 }, Gloom: { perSecond: 0.75, per: 'enemy', cap: 10, note: '0.75 per enemy in range, up to 10' },
    'Glory on High': { perSecond: 5 }, 'Silken Stride': { perSecond: 5 }, Desecrate: { perKill: 10, note: '10 per corpse desecrated' }
  };

  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const Ab = () => global.PantheonAbilities, Su = () => global.PantheonSustain;

  // How one ability uses energy: { name, runsOn ('energy' | 'shield' | 'cooldown'), how ('duration' | 'channelled' |
  // 'cast'), cost (after Efficiency), duration (after Duration), perSecond (needed to keep it as wanted), note }.
  // (Performance pass, 2026-12-18) An ability's longest duration row at rank 3, before Duration: the same for every
  // build, worked out once per row list (the wiki table's own array; planner searches asked it for every build).
  const DURATION_KEPT = typeof WeakMap === 'function' ? new WeakMap() : null;
  function baseDuration(rows) {
    if (DURATION_KEPT && DURATION_KEPT.has(rows)) return DURATION_KEPT.get(rows);
    const durRows = rows.filter(s => s.field === 'duration' && s.unit === 's' && (!s.label || /^(buff |prime |effect |ability )?duration$|lasts|buff/i.test(s.label)));
    const v = durRows.length ? Math.max(...durRows.map(s => (Ab() ? Ab().valueAt(s, 3) : s.values[s.values.length - 1]) || 0)) : 0;
    if (DURATION_KEPT && rows.length && Ab()) DURATION_KEPT.set(rows, v);
    return v;
  }
  function abilityNeed(ability, stats, opts) {
    const a = ability || {}, o = opts || {}, R = Object.assign({}, BASELINE, o.rates || {});
    const m = Ab() ? Ab().modifiers(stats) : { cost: 1, duration: 1, efficiency: 1 };
    const runsOn = a.costType === 'shield' ? 'shield' : a.costType === 'time' ? 'cooldown' : 'energy';
    const base = num(a.cost != null ? a.cost : ((a.stats || []).find(s => s.field === 'energy') || {}).values?.[0]);
    const cost = runsOn === 'cooldown' ? base : base * m.cost;
    const durBase = baseDuration(a.stats || []);
    const out = { name: a.name || o.name || '', runsOn, cost, duration: durBase * m.duration, note: '' };
    const want = o.want || 'auto';
    if (runsOn === 'cooldown') { out.how = 'cooldown'; out.perSecond = 0; out.note = 'every ' + base + ' s, no energy'; return out; }
    const drain = CHANNEL_DRAIN[a.name];
    if ((a.channelled || (drain && drain.toggle)) && want !== 'cast') {
      out.how = 'channelled';
      if (!drain) { out.perSecond = null; out.note = 'drain not known'; return out; }
      const f = Math.max((2 - m.efficiency) / Math.max(m.duration, 0.01), 0.25);
      let d = drain.perSecond || 0;
      if (drain.per === 'enemy') d *= Math.min(R.enemiesNear, drain.cap || Infinity);
      if (drain.perEnemy) d += drain.perEnemy * R.enemiesNear;
      if (drain.perShot) d = drain.perShot * m.cost * R.castsPerMinute / 60;
      if (drain.perKill) d = drain.perKill * m.cost * R.killsPerMinute / 60;
      out.perSecond = drain.perShot || drain.perKill ? d : d * f;
      if (drain.resource) out.runsOn = drain.resource;
      out.note = drain.note || '';
      return out;
    }
    if (out.duration > 0 && want !== 'cast') { out.how = 'duration'; out.perSecond = cost / out.duration; return out; }
    out.how = 'cast'; out.perSecond = cost * R.castsPerMinute / 60; out.note = 'cast every ' + Math.round(60 / R.castsPerMinute) + ' s';
    return out;
  }

  // Events a minute for one trigger. ctx: { R, castsOf(name), casts (all, a minute), damageCasts, spent (energy a minute),
  // orbs: { energy, health }, continuous: Set of keys that hold all the time }.
  function eventsPerMinute(entry, ctx) {
    const t = entry.trigger || {}, R = ctx.R, k = t.key, own = entry.kind === 'ability' || entry.kind === 'helminth';
    if (ctx.continuous.has(k)) return null;
    switch (k) {
      case 'always': return null;
      case 'kill': return t.detail === 'with this ability' ? ctx.castsOf(entry.name) * R.killsPerCast : R.killsPerMinute;
      case 'kill-status': return R.killsPerMinute * 0.3;
      case 'headshot-kill': return R.headshotKillsPerMinute;
      case 'melee-kill': case 'heavy-kill': return k === 'heavy-kill' ? R.heavyAttacksPerMinute : R.meleeKillsPerMinute;
      case 'melee-hit': return R.meleeHitsPerMinute;
      case 'heavy-attack': return R.heavyAttacksPerMinute;
      case 'energy-pickup': return ctx.orbs.energy;
      case 'health-pickup': return ctx.orbs.health;
      case 'pickup': return ctx.orbs.energy + ctx.orbs.health;
      case 'cast': return own ? ctx.castsOf(entry.name) : ctx.casts;
      case 'ability-active': return own ? ctx.castsOf(entry.name) : entry.kind === 'augment' ? ctx.casts / 4 : ctx.casts;
      case 'ability-hit': return (own ? ctx.castsOf(entry.name) : ctx.casts / 4) * R.enemiesHitPerCast;
      case 'ability-damage': case 'status-ability': return ctx.damageCasts;
      case 'energy-spent': return ctx.spent;
      case 'health-damaged': case 'damaged': case 'shield-damaged': return R.hitsPerMinute;
      case 'shield-break': return R.shieldBreaksPerMinute;
      case 'low-energy': return R.lowEnergyPerMinute;
      case 'operator': return R.operatorPerMinute;
      case 'mercy': return R.mercyPerMinute;
      case 'reload': return R.reloadsPerMinute;
      case 'companion': return R.companionPerMinute;
      case 'weapon-hit': case 'crit': return R.weaponHitsPerMinute;
      case 'weapon-status': case 'status-count': case 'status': case 'status-melee': return R.weaponStatusPerMinute;
      default: return 0;   // spawn, revive, lethal, energy-depleted: once or rarely; not counted toward a second
    }
  }
  // Orb kinds an entry drops a minute: { energy, health } (a Universal Orb counts as both).
  function orbsOf(entry, ctx) {
    const out = { energy: 0, health: 0 };
    for (const g of entry.gives || []) {
      if (g.resource !== 'orb' || g.amount == null) continue;
      let r = eventsPerMinute(entry, ctx);
      if (r == null) continue;
      // Orbs "on enemy death" from ability status (Universal Fallout) come with the kills the abilities make.
      if (/status-ability|ability-damage/.test(entry.trigger.key)) r = ctx.R.killsPerMinute * ctx.R.abilityKillShare;
      const n = g.amount / 100 * limit(r, entry) * (g.count || 1);
      if (g.orb === 'energy' || g.orb === 'universal') out.energy += n;
      if (g.orb === 'health' || g.orb === 'universal') out.health += n;
      if (g.orb === 'mixed') { out.energy += n / 2; out.health += n / 2; }
    }
    return out;
  }
  function limit(r, entry) {
    let x = r;
    if (entry.chance != null) x *= entry.chance / 100;
    if (entry.cooldown) x = Math.min(x, 60 / entry.cooldown);
    return x;
  }
  // How much of a give that is a share of a maximum counts a second. per: triggers a minute (null: it holds all the
  // time). Once a trigger; one that runs a second at a time (rate) lasts its duration after each, never more than all the time.
  function shareOfMax(g, entry, per, buffSeconds) {
    if (per == null) return g.rate ? 1 : 0;
    return g.rate ? Math.min(1, per * (entry.duration || buffSeconds) / 60) : per / 60;
  }
  // Energy (or, for a kit that runs on shields, shields) a second from one entry (orbs as energy), and a multiplier if
  // it is one.
  function energyOf(entry, ctx, res) {
    let total = 0, mult = null;
    const r0 = eventsPerMinute(entry, ctx);
    const shield = res === 'shield';
    for (const g of entry.gives || []) {
      const isEnergy = shield ? g.resource === 'shield' : g.resource === 'energy' || (g.resource === 'orb' && g.orb !== 'health');
      if (!isEnergy) continue;
      if (shield && g.unit === 'convert' && /enemy's shields/i.test(g.from || '')) { total += num(g.amount) / 100 * ctx.R.enemyShieldsArmour * (r0 || 0) / 60; continue; }
      if (shield && g.unit === 'percent-max') { total += num(g.amount) / 100 * ctx.maxShield * shareOfMax(g, entry, r0 == null ? null : limit(r0, entry), ctx.R.buffSeconds); continue; }
      const cont = r0 == null;
      const per = cont ? (entry.cooldown ? 60 / entry.cooldown : null) : limit(r0, entry);
      switch (g.unit) {
        case 'per-second': {
          if (cont) { total += num(g.amount); break; }
          const d = entry.duration || ctx.R.buffSeconds;
          total += num(g.amount) * Math.min(1, per * d / 60);
          break;
        }
        case 'flat': total += num(g.amount) * (per == null ? 0 : per) / 60; break;
        // A share of max energy: once per event, or a second while it holds (rate).
        case 'percent-max': total += num(g.amount) / 100 * ctx.maxEnergy * shareOfMax(g, entry, per, ctx.R.buffSeconds); break;
        case 'percent': {
          const from = String(g.from || '');
          const pick = /health/i.test(from) ? ORB.health * ctx.orbs.health : /energy (orb|pickup)/i.test(from) ? ORB.energy * ctx.orbs.energy : 0;
          const chance = entry.chance != null ? entry.chance / 100 : 1;
          total += num(g.amount) / 100 * pick * chance / 60;
          break;
        }
        case 'convert': if (/damage on health/i.test(g.from || '')) total += num(g.amount) / 100 * ctx.R.healthDamagePerMinute / 60; break;
        case 'orb-chance': {
          let r = r0 == null ? 0 : r0;
          if (/status-ability|ability-damage/.test(entry.trigger.key)) r = ctx.R.killsPerMinute * ctx.R.abilityKillShare;
          total += num(g.amount) / 100 * limit(r, entry) * (g.count || 1) * ORB.energy * (g.orb === 'mixed' ? 0.5 : 1) / 60;
          break;
        }
        case 'free-cast': total += ctx.avgCost * (per == null ? (entry.cooldown ? 60 / entry.cooldown : 0) : per) / 60; break;
        case 'multiplier': mult = num(g.amount); break;
        default: break;
      }
    }
    return { perSecond: total, mult };
  }

  // The uptime of a build. b: { table, frame, abilityStats, frameStats (PantheonFrameStats.build result), entries (the
  // sweep's), build (PantheonSustain.forBuild's build: mods, arcanes, focus, shards, invigorations, helminth), want:
  // { ability: 'up' | 'cast' | 'off' }, weapons, companion, rates (BASELINE overrides) }.
  function evaluate(b) {
    const o = b || {}, table = o.table || {}, A = table.abilities || {}, F = (table.frames || {})[o.frame] || {};
    const R = Object.assign({}, BASELINE, o.rates || {});
    const names = (F.abilities || []).slice();
    const hel = o.build && o.build.helminth;
    if (hel && hel.ability) names[Math.max(1, Math.min(4, Number(hel.slot) || 1)) - 1] = hel.ability;
    const want = o.want || {};
    const needs = names.filter(n => A[n] && want[n] !== 'off').map(n => Object.assign(abilityNeed(Object.assign({ name: n }, A[n]), o.abilityStats, { want: want[n] === 'cast' ? 'cast' : 'auto', rates: R }), { helminth: !!(hel && hel.ability === n) }));
    const runsOn = needs.some(x => x.runsOn === 'energy') ? 'energy' : needs.some(x => x.runsOn === 'shield') ? 'shield' : needs.length ? 'cooldown' : 'energy';
    // The budget is in the pool the kit runs on: energy, or shields for Hildryn (cooldown kits need none).
    const res = runsOn === 'shield' ? 'shield' : 'energy';
    const energyNeeds = needs.filter(x => x.runsOn === res);
    const needed = energyNeeds.reduce((t, x) => t + (x.perSecond || 0), 0);
    const casts = needs.reduce((t, x) => t + (x.how === 'cast' ? R.castsPerMinute : x.how === 'duration' && x.duration ? 60 / x.duration : x.how === 'cooldown' ? 60 / Math.max(1, x.cost) : 1), 0);
    const castsOf = n => { const x = needs.find(y => y.name === n); return !x ? 0 : x.how === 'cast' ? R.castsPerMinute : x.how === 'duration' && x.duration ? 60 / x.duration : x.how === 'cooldown' ? 60 / Math.max(1, x.cost) : 1; };
    const damageCasts = needs.filter(x => (A[x.name].stats || []).some(s => (s.damageTypes || []).length)).reduce((t, x) => t + castsOf(x.name), 0);
    const avgCost = energyNeeds.length ? energyNeeds.reduce((t, x) => t + x.cost, 0) / energyNeeds.length : 0;
    const maxEnergy = num(o.frameStats && o.frameStats.stats ? o.frameStats.stats.energy : o.maxEnergy);
    const maxShield = num(o.frameStats && o.frameStats.stats ? o.frameStats.stats.shield : o.maxShield);
    const continuous = new Set(['always']);
    if (needs.some(x => x.how === 'channelled')) continuous.add('channelled');
    // The entries this build counts.
    const S = Su();
    let counted = [];
    if (S && o.entries) {
      const met = S.kitTriggers({ table, frame: o.frame, helminth: hel, weapons: o.weapons, exaltedStatuses: o.exaltedStatuses, companion: o.companion, operator: o.operator });
      counted = S.forBuild(o.entries, met, Object.assign({ table, frame: o.frame }, o.build || {})).counted.map(x => x.entry);
    }
    counted = counted.filter(e => e.scope !== 'allies');
    const ctx = { R, castsOf, casts, damageCasts, spent: res === 'energy' ? needed * 60 : 0, avgCost, maxEnergy, maxShield, continuous, orbs: { energy: R.energyOrbsPerMinute, health: R.healthOrbsPerMinute } };
    // Orbs the build makes feed the pickup entries (Equilibrium, Arcane Energize...).
    for (const e of counted) { const x = orbsOf(e, ctx); ctx.orbs.energy += x.energy; ctx.orbs.health += x.health; }
    const sources = [];
    let mult = 1;
    const regen = num(o.frameStats && o.frameStats.regen ? o.frameStats.regen.energy : 0);
    if (regen && res === 'energy') sources.push({ name: 'Helminth invigoration', kind: 'invigoration', perSecond: regen, outside: false });
    // Energy Orbs enemies drop anyway (BASELINE.energyOrbsPerMinute, 25 energy each).
    if (res === 'energy' && R.energyOrbsPerMinute) sources.push({ name: 'Energy Orbs from enemies', kind: 'orbs', perSecond: R.energyOrbsPerMinute * ORB.energy / 60, outside: false });
    // Shields recharge on their own only out of fire (survival.js's rule: (15 + 5% of max) a second).
    if (res === 'shield' && maxShield) {
      const rate = global.PantheonSurvival ? global.PantheonSurvival.shieldRecharge(maxShield).perSecond : 15 + 0.05 * maxShield;
      sources.push({ name: 'Shield recharge between fights', kind: 'recharge', perSecond: rate * R.shieldRechargeShare, outside: false });
    }
    for (const e of counted) {
      const x = energyOf(e, ctx, res);
      if (x.mult) {
        // A multiplier on every energy gain while its ability is up (Nourish): its share of the time.
        const need = needs.find(y => y.name === e.name);
        const share = need && need.how === 'duration' ? 1 : need ? Math.min(1, (e.duration || R.buffSeconds) * castsOf(e.name) / 60) : 1;
        mult *= 1 + (x.mult - 1) * share;
        sources.push({ name: e.name, kind: e.kind, multiplier: x.mult, share, outside: false, helminth: !!(hel && hel.ability === e.name) });
        continue;
      }
      if (x.perSecond > 0) sources.push({ name: e.name, kind: e.kind, perSecond: x.perSecond, chance: e.chance, outside: e.kind === 'focus', helminth: !!(hel && hel.ability === e.name), entry: e });
    }
    const own = sources.filter(s => !s.outside && s.perSecond).reduce((t, s) => t + s.perSecond, 0) * mult;
    const outside = sources.filter(s => s.outside && s.perSecond).reduce((t, s) => t + s.perSecond, 0) * mult;
    // Abilities kept up on the build's own energy: cheapest first.
    let budget = own, kept = 0;
    for (const x of energyNeeds.slice().sort((p, q) => (p.perSecond || 0) - (q.perSecond || 0))) { if (x.perSecond != null && x.perSecond <= budget + 1e-9) { budget -= x.perSecond; kept++; } }
    kept += needs.filter(x => x.runsOn !== res).length;
    const ratio = runsOn === 'cooldown' ? 1 : needed > 0 ? own / needed : 1;
    const score = Math.round(Math.min(10, 10 * Math.min(1, ratio)) * 10) / 10;
    // (s57) counted and context: the entries this build counts and the event rates they were read at, for what else
    // they give (PantheonEconomy reads the health from them).
    return { runsOn, needs, needed, made: own, outside, multiplier: mult, sources, kept, wanted: needs.length, ratio, score, orbs: ctx.orbs, rates: R, maxEnergy, counted, context: ctx,
      unknown: needs.filter(x => x.perSecond == null).map(x => x.name) };
  }

  // ---- Words for players (20b section 2, "Energy and uptime") ----
  const r1 = v => Math.round(v * 10) / 10;
  function card(u) {
    const lines = [], how = [];
    const headline = u.runsOn === 'cooldown' ? 'Runs on cooldowns' : u.ratio >= 1 ? 'Keeps its abilities up' : u.ratio < 0.5 ? (u.runsOn === 'shield' ? 'Needs shield help' : 'Needs energy help') : '';
    lines.push('Keeps ' + u.kept + ' of its ' + u.wanted + ' abilities up on its own · ' + u.score + ' / 10');
    if (u.runsOn === 'energy') lines.push('Runs on energy · needs ' + r1(u.needed) + ' a second, makes ' + r1(u.made));
    else if (u.runsOn === 'cooldown') lines.push('Runs on cooldowns, not energy');
    else lines.push('Runs on shields · needs ' + Math.round(u.needed) + ' a second, makes ' + Math.round(u.made));
    const parts = u.sources.filter(s => !s.outside).map(s => s.multiplier ? s.name + (s.helminth ? ' (Helminth)' : '') + ' ×' + s.multiplier : s.name + (s.helminth ? ' (Helminth)' : '') + (s.chance != null && s.perSecond < 0.5 ? ' when lucky' : ' +' + r1(s.perSecond)));
    const out = u.sources.filter(s => s.outside).map(s => s.name + ' +' + r1(s.perSecond) + ' (outside help)');
    if (parts.length || out.length) lines.push(parts.concat(out).join(' · '));
    how.push('10: everything stays up all the time without help. 0: you can only cast now and then.');
    how.push('Needed: ' + u.needs.map(x => x.name + ' ' + (x.perSecond == null ? '?' : r1(x.perSecond)) + ' a second (' + (x.how === 'duration' ? r1(x.cost) + ' energy every ' + r1(x.duration) + ' s' : x.how === 'channelled' ? 'channelled' + (x.note ? ', ' + x.note : '') : x.how === 'cast' ? r1(x.cost) + ' energy, ' + x.note : x.note) + ')').join('; ') + '.');
    how.push('Made: counted at ' + u.rates.killsPerMinute + ' kills, ' + r1(u.orbs.energy) + ' Energy Orbs and ' + r1(u.orbs.health) + ' Health Orbs a minute, ' + u.rates.hitsPerMinute + ' hits taken a minute and abilities cast every ' + Math.round(60 / u.rates.castsPerMinute) + ' s unless kept up. The game publishes none of these; change them to match how you play.');
    if (u.outside) how.push('Outside help (Focus ways, squadmates) is shown but not in the score.');
    if (u.unknown.length) how.push('Not known yet: ' + u.unknown.join(', ') + '.');
    return { headline, lines, how };
  }

  const api = { ORB, BASELINE, CHANNEL_DRAIN, abilityNeed, eventsPerMinute, limit, shareOfMax, evaluate, card };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonUptime = api;
})(typeof window !== 'undefined' ? window : globalThis);
