// Pantheon engine: status effects over a fight (milestone M10, workshop R132). Pure functions.
// A time-stepped expected-value fight against one target: every step the weapon fires its expected number of
// shots, each projectile procs its expected number of statuses (status chance, over 100% means more than one),
// split by type in proportion to each type's share of the hit (wiki Status Effect: "Proc Type Chance = Damage /
// Total Damage"). Stacks are kept as cohorts with their own timers; damage over time ticks; Viral, Magnetic,
// Corrosive, Heat, Cold and Puncture change the next hits. No dice: the same build always gives the same answer.
// Sources: WARFRAME wiki status pages, read 2026-11-21 (codex section 5). [I] marks Pantheon's own assumptions.
'use strict';

(function (global) {
  const STEP = 0.05; // seconds
  // Base durations (s) and stack caps from the wiki's Status Effect table and element pages.
  const RULES = {
    Slash: { duration: 6, dot: 0.35, delay: 1, cap: Infinity, bypassArmor: true },
    Heat: { duration: 6, dot: 0.5, delay: 1, merged: true },
    Toxin: { duration: 6, dot: 0.5, delay: 1, cap: Infinity, bypassShield: true },
    Electricity: { duration: 6, dot: 0.5, delay: 0, cap: Infinity },
    Gas: { duration: 6, dot: 0.5, delay: 0, cap: 10 },
    Viral: { duration: 6, cap: 10 }, Magnetic: { duration: 6, cap: 10 }, Corrosive: { duration: 8, cap: 10 },
    Cold: { duration: 6, cap: 10 }, Puncture: { duration: 10, cap: 5 }, Radiation: { duration: 12, cap: 10 },
    Blast: { duration: 1.5, cap: 10, burst: 0.3, full: 3, detonate: true }, Impact: { duration: 1, cap: 5 },
    // (s57) Tau: each stack lasts 8 s on its own, at most 10, and raises the status chance of later hits by 10% of
    // their own (multiplicative: 10 stacks double it). Void: a 3 s field that pulls projectiles; no damage of its own.
    // (WARFRAME Wiki, Damage/Tau_Damage, Damage/Void_Damage and Status Effect, read 2026-12-03.)
    Tau: { duration: 8, cap: 10 }, Void: { duration: 3, cap: Infinity }
  };
  const TAU_STEP = 0.1;
  // (s57) Magnetic on shield break: a forced Electricity status dealing 3% of the target's maximum shields per Magnetic
  // stack, 30% at most, over 6 s (WARFRAME Wiki, Damage/Magnetic_Damage, read 2026-12-03). [I] Pantheon gives it as a
  // plain amount: the page says status and Electricity mods raise it, which is not counted.
  const MAGNETIC_BREAK = { share: 0.03, most: 0.3, seconds: 6 };
  // Heat armour strip while burning: 0 / 15.9 / 29.3 / 40.5 / 50% at 0, 0.5, 1, 1.5, 2 s (wiki Heat).
  const HEAT_STRIP = [0, 0.159, 0.293, 0.405, 0.5];

  const viralMult = n => n > 0 ? 2 + 0.25 * (Math.min(10, n) - 1) : 1;      // wiki Viral: x[2 + 0.25(stacks - 1)]
  const magneticMult = n => n > 0 ? 2 + 0.25 * (Math.min(10, n) - 1) : 1;   // wiki Magnetic, to shields
  const corrosiveStrip = n => n > 0 ? 0.2 + 0.06 * Math.min(10, n) : 0;      // wiki: 1 - (20% + 6% x stacks)
  const coldCrit = n => n >= 10 ? 1.0 : n > 0 ? 0.1 + 0.05 * (Math.min(9, n) - 1) : 0; // +0.1, +0.05 per stack, +1.0 frozen
  const punctureCrit = n => 0.05 * Math.min(5, n);                           // +5% flat crit chance per stack

  // The kinds whose stacks tick as one number and share the tick's fixed 1 (wiki Damage/Calculation); Heat, which
  // merges into one burn, is handled where it is kept.
  const SHARED_ONE = { Electricity: true, Gas: true };
  // One DoT tick for a proc (wiki element pages):
  //   Slash: 0.35 x ModdedBase x (1+Faction) x (1+StatusDamage) x CritMult
  //   Heat/Toxin/Electricity/Gas: 0.5 x ModdedBase x (1+ElementBonus) x (1+Faction) x (1+StatusDamage) x CritMult
  //   ModdedBase = Base x (1 + base damage mods) x (1+Faction): faction counts twice.
  function dotTick(type, ctx) {
    const rule = RULES[type];
    if (!rule || !rule.dot) return 0;
    const moddedBase = ctx.baseTotal * (1 + ctx.damageBonus) * ctx.faction;
    const element = type === 'Slash' ? 0 : (ctx.elementBonus[type] || 0);
    // [I] A Warframe passive on bleeds (Ash: 25% more) multiplies the tick on its own, apart from status damage mods.
    const bleed = type === 'Slash' ? 1 + (ctx.bleedDamage || 0) : 1;
    // [I] A passive that multiplies the whole hit (Garuda, Vauban) multiplies the tick too; Vauban's counts once more
    // on damage over time (wiki Vauban: 0.35 x 100 x 1.25 x 1.25).
    const whole = (ctx.finalMultiplier || 1) * (1 + (ctx.dotExtra || 0));
    // (s53) The wiki's Damage/Calculation: a tick is (the hit's seed + 1) x 0.5 or 0.35 x the remaining multipliers.
    // The fixed 1 is added to the seed (the modded base with its critical multiplier), once a stack for Slash and
    // Toxin; for Heat, Electricity and Gas once for all the stacks that tick together (dotTickOne below).
    return rule.dot * (moddedBase * ctx.critMult + (ctx.noOne ? 0 : 1)) * (1 + element) * ctx.faction * (1 + ctx.statusDamage) * (1 + (ctx.statusDamageFinal || 0)) * bleed * whole;
  }
  // What the fixed 1 alone adds to one tick: for the kinds whose stacks share it.
  function dotTickOne(type, ctx) {
    const rule = RULES[type];
    if (!rule || !rule.dot) return 0;
    const element = type === 'Slash' ? 0 : (ctx.elementBonus[type] || 0);
    return rule.dot * (1 + element) * ctx.faction * (1 + ctx.statusDamage) * (1 + (ctx.statusDamageFinal || 0)) * (ctx.finalMultiplier || 1) * (1 + (ctx.dotExtra || 0));
  }

  // One Blast detonation (wiki Blast Damage, read 2026-11-24): 0.3 x ModdedBase x (1+Faction) x (1+StatusDamage) x
  // additional multipliers (the critical multiplier among them). No elemental mod raises it, Blast mods included.
  // [I] A passive that multiplies the whole hit multiplies it too; the DoT-only extra (Vauban) does not.
  function blastBurst(ctx) {
    const moddedBase = ctx.baseTotal * (1 + ctx.damageBonus) * ctx.faction;
    return RULES.Blast.burst * moddedBase * ctx.faction * (1 + ctx.statusDamage) * (1 + (ctx.statusDamageFinal || 0)) * ctx.critMult * (ctx.finalMultiplier || 1);
  }

  // parts: weapon results (one per attack: computeWeapon or computeMode's attacks). target: scaled enemy
  // { faction, health, shield, armor }. typeMultiplier(damageTypes, type, class). Options: { bane, strip (armour %),
  // seconds (cap), reload: true }.
  function simulate(parts, target, damageTypes, typeMultiplier, opts) {
    opts = opts || {};
    const first = parts[0];
    const bane = opts.bane || 1;
    const maxT = opts.seconds || 60;
    const durationScale = Math.max(0, 1 + (first.statusDuration || 0)); // [I] status duration lengthens every status
    let health = target.health, shield = target.shield || 0, shieldBroke = false;
    const maxShield = target.shield || 0;
    const baseArmor = (target.armor || 0) * (1 - (Number(opts.strip) || 0) / 100);
    let flatStrip = 0;  // armour taken off for good by hits (Shattering Impact: a flat amount per hit, before the percentage strips; wiki)
    const stacks = {}; // type -> [{ n, until, tick, from }]
    let heat = null;    // merged Heat: { rate (damage per second), until, since }
    const dealt = { direct: 0, Slash: 0, Heat: 0, Toxin: 0, Electricity: 0, Gas: 0, Blast: 0 };
    const procsPerSecond = {};
    const timeline = [];
    // Firing: magazine then reload, as fractions per step.
    const mag = first.magazineShots || first.magazine || 0, reloadT = first.reload || 0, rate = first.fireRate || 1;
    let inMag = mag, reloading = 0;

    // Stack counts, kept until the stacks of that type change (every hit asks for several of them).
    let counted = {};
    const count = type => counted[type] !== undefined ? counted[type] : (counted[type] = (stacks[type] || []).reduce((s, c) => s + c.n, 0));
    const typeMult = (t, cls) => typeMultiplier(damageTypes, t, cls);
    const armorNow = t => {
      const heatStrip = heat && t < heat.until ? HEAT_STRIP[Math.min(4, Math.floor((t - heat.since) / 0.5))] : 0;
      return Math.max(0, (baseArmor - flatStrip) * (1 - heatStrip) * (1 - corrosiveStrip(count('Corrosive'))));
    };
    const hit = (amount, type, t, opt) => {
      // One amount of damage of a type: shields first (Toxin bypasses them), then health through armour.
      let a = amount;
      if (shield > 0 && !(opt && opt.bypassShield)) {
        const toShield = a * typeMult(type, 'Shield') * magneticMult(count('Magnetic'));
        if (toShield <= shield) { shield -= toShield; return { shield: toShield, health: 0 }; }
        const used = shield; shield = 0; a = a * (1 - used / toShield);
        // (s57) The shields just broke while Magnetic is on: the forced Electricity status (MAGNETIC_BREAK).
        if (!shieldBroke) {
          shieldBroke = true;
          const mag = count('Magnetic');
          if (mag > 0) {
            const total = maxShield * Math.min(MAGNETIC_BREAK.most, MAGNETIC_BREAK.share * Math.min(10, mag));
            (stacks.Electricity = stacks.Electricity || []).push({ n: 1, until: t + MAGNETIC_BREAK.seconds, start: t, tick: total / MAGNETIC_BREAK.seconds, one: 0, burst: 0, fromBreak: true });
            delete counted.Electricity;
          }
        }
      }
      const armorFactor = (opt && opt.bypassArmor) ? 1 : 1 - 0.9 * Math.min(armorNow(t), 2700) / 2700;
      const toHealth = a * (opt && opt.noWeakness ? 1 : typeMult(type, target.faction)) * armorFactor * viralMult(count('Viral'));
      health -= toHealth;
      return { health: toHealth };
    };

    // Blast stacks go off: each when its own fuse ends, or all at once when they reach 10 (and are gone).
    // [I] The detonation is Blast damage through shields and armour like a hit, with the target's Blast weakness.
    // (s53) A stack that runs out by itself deals 30% of the base damage. When the stacks reach their most (10), all
    // of them go off at once at 300% each (WARFRAME Wiki, Status Effect and Damage/Calculation, read 2026-11-27):
    // "times" is 10 for that early detonation.
    const detonate = (cohorts, t, times) => {
      for (const c of cohorts) { const got = hit(c.burst * (times || 1) * c.n, 'Blast', t); dealt.Blast += (got.health || 0) + (got.shield || 0); }
    };

    let t = 0;
    for (; t < maxT && health > 0; t += STEP) {
      if (stacks.Blast) detonate(stacks.Blast.filter(c => c.until <= t), t);
      // Expire stacks.
      for (const type of Object.keys(stacks)) stacks[type] = stacks[type].filter(c => c.until > t);
      counted = {};
      // Shots this step.
      let shots = 0;
      if (reloading > 0) { reloading -= STEP; if (reloading <= 0) inMag = mag; }
      else { shots = rate * STEP; if (mag && opts.reload !== false) { if (shots >= inMag) { shots = inMag; inMag = 0; reloading = reloadT; } else inMag -= shots; } }
      if (shots > 0) {
        const cc = n => Math.max(0, n);
        for (const r of parts) {
          // Crit with Puncture's and Cold's bonuses on the target (wiki: Puncture flat chance, Cold before tiers).
          const critChance = cc((r.critChance || 0) + punctureCrit(count('Puncture')));
          const critMult = (r.critMultiplier || 1) + coldCrit(count('Cold'));
          const avgCrit = 1 + critChance * (critMult - 1);
          const projectiles = shots * (r.multishot || 1) * (r.strikeFactor || 1); // (a second strike is a hit of its own)
          for (const [type, v] of Object.entries(r.perType || {})) {
            // Toxin damage ignores shields (wiki Toxin).
            // (aimFactor: your share of weak point hits, and a bodyshot penalty, on the direct hit only.)
            const got = hit(v * projectiles * avgCrit * bane * (r.aimFactor == null ? 1 : r.aimFactor), type, t, { bypassShield: type === 'Toxin' });
            dealt.direct += (got.health || 0) + (got.shield || 0);
          }
          // (A projectile's chance to explode: a flat hit that mods and crits do not raise; a faction bonus does.)
          for (const rule of r.ruleProcs || []) if (rule.stat === 'damageOnHit') { const got = hit(rule.value * Math.min(1, rule.chance) * projectiles * bane, rule.type, t); dealt.direct += (got.health || 0) + (got.shield || 0); }
          if (r.armorPerHit) flatStrip = Math.min(baseArmor, flatStrip + r.armorPerHit * projectiles);
          // Procs: status chance per projectile, by damage share.
          // (s57) Tau stacks on the target raise the hit's status chance by 10% of it each (Damage/Tau_Damage).
          const procs = projectiles * (r.statusChance || 0) * (1 + TAU_STEP * Math.min(10, count('Tau')));
          // (s57) A status applied by a weak point hit ticks with that body part's multiplier and the hit's critical
          // multiplier, the two multiplied (WARFRAME Wiki, Status Effect "DoT Damage Scaling", Damage/Slash_Damage and
          // Damage/Heat_Damage, read 2026-12-02: "multipliers on Enemy Body Parts ... stack multiplicatively"). So the
          // ticks take the same mix of weak point and other hits as the direct damage: your share of weak point hits at
          // the weak point multiplier and its critical chance, the rest with the bodyshot factor. Whether a head's doubled
          // critical damage reaches the ticks the pages do not say: not counted. Blast's burst goes round the target and
          // keeps the plain figure.
          const wk = r.weak;
          const tickCrit = wk && (wk.share > 0 || wk.bodyFactor !== 1)
            ? (1 - wk.share) * wk.bodyFactor * avgCrit + wk.share * wk.multiplier * (1 + cc((wk.critChance || 0) + punctureCrit(count('Puncture'))) * (critMult - 1))
            : avgCrit;
          const ctx = { baseTotal: r.baseTotal || 0, damageBonus: r.damageBonus || 0, faction: bane, elementBonus: r.elementBonus || {}, statusDamage: r.statusDamage || 0, statusDamageFinal: r.statusDamageFinal || 0, bleedDamage: r.bleedDamage || 0, finalMultiplier: r.finalMultiplier || 1, dotExtra: r.dotExtra || 0, critMult: tickCrit };
          const burstCtx = tickCrit === avgCrit ? ctx : Object.assign({}, ctx, { critMult: avgCrit });
          // (Forced statuses come on every projectile, on top of the ones the status chance gives.)
          const counts = {};
          for (const [type, w] of Object.entries(r.statusWeights || {})) counts[type] = procs * w;
          // (Statuses a mod applies by a rule: on a critical hit (Hunter Munitions: a hit crits at most once for this), or
          // when another status lands (Internal Bleeding: more when the weapon fires slowly).)
          for (const rule of r.ruleProcs || []) {
            if (rule.stat === 'procOnCrit') counts[rule.type] = (counts[rule.type] || 0) + projectiles * Math.min(1, Math.max(0, r.critChance || 0)) * rule.value;
            // (Wave E round 2) A status of its own on each projectile (Prototype Shock Coils: 20%, raised by status chance
            // mods), and random statuses on a hit (Melee Scourge: 15% for 7, drawn evenly from the 13 types).
            // (Wave E round 3) Bell Ringer, Protector Posture: `stacks` statuses with every attack, no roll.
            else if (rule.stat === 'procOnHit') counts[rule.type] = (counts[rule.type] || 0) + projectiles * (rule.stacks > 0 ? rule.stacks * Math.min(1, rule.value) : Math.min(1, rule.value * (rule.scaled ? (r.statusModFactor || 1) : 1)));
            else if (rule.stat === 'procRandomHit') { const each = projectiles * Math.min(1, rule.value) * (rule.count || 1) / RANDOM_TYPES.length; for (const type of RANDOM_TYPES) counts[type] = (counts[type] || 0) + each; }
            else if (rule.stat === 'procOnProc') counts[rule.type] = (counts[rule.type] || 0) + (counts[rule.from] || 0) * Math.min(1, rule.value * (rule.lowRate && (r.arsenalFireRate || r.fireRate || 0) < rule.lowRate ? rule.lowFactor : 1)) * (rule.times || 1);
          }
          for (const [type, each] of Object.entries(r.forcedProcs || {})) counts[type] = (counts[type] || 0) + projectiles * each;
          // (s57) Primary Debilitate: a combined status landing on a target that already holds its 10 stacks also lands
          // one of its two elements, at the arcane's chance, half to each (the elements' own statuses, so they tick).
          for (const rule of r.ruleProcs || []) if (rule.stat === 'procCombined') for (const [c, base] of Object.entries(COMBINED_OF)) {
            if (!counts[c] || count(c) < (rule.stacks || 10) - 1e-9) continue;
            const extra = counts[c] * Math.min(1, rule.value);
            for (const e of base) counts[e] = (counts[e] || 0) + extra / base.length;
          }
          // (Secondary Encumber: each status has a chance of a second one, drawn evenly from the 13 types (wiki).)
          for (const rule of r.ruleProcs || []) if (rule.stat === 'procRandom') { const all = Object.values(counts).reduce((a, b) => a + b, 0) * Math.min(1, rule.value) / RANDOM_TYPES.length; for (const type of RANDOM_TYPES) counts[type] = (counts[type] || 0) + all; }
          // (Cascadia Empowered: every status adds a flat hit of its own damage type; mods and crits do not raise it, a
          // faction bonus does, once (wiki).)
          for (const rule of r.ruleProcs || []) if (rule.stat === 'damageOnProc') for (const [type, n] of Object.entries(counts)) { if (!n) continue; const got = hit(rule.value * n * bane, type, t, { bypassShield: type === 'Toxin' }); dealt.direct += (got.health || 0) + (got.shield || 0); }
          for (const [type, n] of Object.entries(counts)) {
            if (!n) continue;
            procsPerSecond[type] = (procsPerSecond[type] || 0) + n;
            const rule = RULES[type];
            if (!rule) continue;
            // [I] A passive that lengthens bleeds (Ash: 50%) multiplies the bleed's duration after status duration mods.
            const dur = rule.duration * durationScale * (type === 'Slash' ? 1 + (r.bleedDuration || 0) : 1);
            if (type === 'Heat') {
              // All Heat stacks merge into one DoT; every new proc refreshes it (wiki Heat).
              // (s53) The fixed 1 of a tick is shared by all the Heat stacks: kept apart from their sum.
              const add = dotTick('Heat', Object.assign({}, ctx, { noOne: true })) * n;
              if (!heat || t >= heat.until) heat = { rate: 0, until: 0, since: t, n: 0, one: 0 };
              heat.rate += add; heat.until = t + dur; heat.n += n; heat.one = dotTickOne('Heat', ctx);
              continue;
            }
            const list = stacks[type] = stacks[type] || [];
            list.push({ n, until: t + dur + (rule.delay || 0), start: t + (rule.delay || 0), tick: rule.dot ? dotTick(type, SHARED_ONE[type] ? Object.assign({}, ctx, { noOne: true }) : ctx) : 0, one: rule.dot && SHARED_ONE[type] ? dotTickOne(type, ctx) : 0, burst: rule.burst ? blastBurst(burstCtx) : 0 });
            delete counted[type];
            if (rule.detonate) { if (count(type) >= rule.cap - 1e-9) { detonate(list, t, rule.full && rule.burst ? rule.full / rule.burst : 1); stacks[type] = []; delete counted[type]; } continue; }
            // Capped types: the oldest stacks give way to new ones (wiki: "replace the oldest").
            if (isFinite(rule.cap)) { let over = count(type) - rule.cap; while (over > 1e-9 && list.length) { const c = list[0]; const take = Math.min(c.n, over); c.n -= take; over -= take; if (c.n <= 1e-12) list.shift(); } delete counted[type]; }
          }
        }
      }
      // Damage over time this step (ticks spread evenly over each second: expected value).
      for (const type of ['Slash', 'Toxin', 'Electricity', 'Gas']) {
        // (All stacks of a type tick together: nothing they change moves within a step, so one hit is the same.)
        let amount = 0;
        let live = 0, one = 0;
        for (const c of stacks[type] || []) if (t >= c.start) { amount += c.tick * c.n * STEP; live += c.n; one = Math.max(one, c.one || 0); }
        // (s53) Electricity and Gas stacks that tick together share one fixed 1 (as a share when less than one stack is expected).
        if (one && live > 0) amount += one * Math.min(1, live) * STEP;
        if (!amount) continue;
        // Slash bleed: true damage that ignores armour, no weakness (Cinematic ticks, wiki Slash); shields [I] as usual.
        const got = hit(amount, type, t, { bypassArmor: type === 'Slash', bypassShield: type === 'Toxin', noWeakness: type === 'Slash' });
        dealt[type] += (got.health || 0) + (got.shield || 0);
      }
      if (heat && t < heat.until && t >= heat.since + 1) { const got = hit((heat.rate + (heat.one || 0) * Math.min(1, heat.n || 0)) * STEP, 'Heat', t); dealt.Heat += (got.health || 0) + (got.shield || 0); }
      if (Math.round(t / STEP) % Math.round(0.5 / STEP) === 0) {
        const snap = { t: Math.round(t * 100) / 100, health: Math.max(0, health), shield };
        for (const type of Object.keys(RULES)) { const n = type === 'Heat' ? (heat && t < heat.until ? 1 : 0) : count(type); if (n) snap[type] = Math.round(n * 100) / 100; }
        timeline.push(snap);
      }
    }
    for (const k of Object.keys(procsPerSecond)) procsPerSecond[k] /= Math.max(t, STEP);
    const total = Object.values(dealt).reduce((a, b) => a + b, 0);
    return { ttk: health <= 0 ? t : null, seconds: t, dealt, total, procsPerSecond, timeline,
      statusShare: total ? 1 - dealt.direct / total : 0,
      notModelled: ['Blast\'s 10-stack blast on nearby enemies', 'Radiation\'s confusion (no damage to the target itself, except to Liches and the like from their allies)', 'Electricity and Gas spreading to other enemies', 'the mods on Magnetic\'s forced Electricity at shield break (its plain amount is counted)', 'Void\'s pull on projectiles (it deals no damage of its own)', 'enemy armour scaling with Steel Path modifiers beyond level', 'a head\'s doubled critical damage on status ticks (the wiki does not say whether ticks get it)'] };
  }

  // The elements each combined status is made of (wiki Damage), for Primary Debilitate.
  const COMBINED_OF = { Blast: ['Heat', 'Cold'], Corrosive: ['Electricity', 'Toxin'], Gas: ['Heat', 'Toxin'], Magnetic: ['Cold', 'Electricity'], Radiation: ['Heat', 'Electricity'], Viral: ['Cold', 'Toxin'] };
  const RANDOM_TYPES = ['Impact', 'Puncture', 'Slash', 'Heat', 'Cold', 'Electricity', 'Toxin', 'Blast', 'Corrosive', 'Gas', 'Magnetic', 'Radiation', 'Viral'];
  const api = { simulate, dotTick, blastBurst, RULES, viralMult, magneticMult, corrosiveStrip, coldCrit, punctureCrit, STEP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonStatus = api;
})(typeof window !== 'undefined' ? window : globalThis);
