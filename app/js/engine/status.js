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
    Blast: { duration: 1.5, cap: 10, burst: 0.3, detonate: true }, Impact: { duration: 1, cap: 5 },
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
  // (2026-12-27) An enemy's shield gate: 5% of what is left of the breaking hit, and of hits in the next 0.1 s, reaches
  // health (Abacus Prime's guide, read in the Simulacrum; Update 27.2's megathread on the forums gives the 5% too).
  const GATE = { passes: 0.05, seconds: 0.1 };
  // (2026-12-27) 10 Cold stacks freeze the target for 3 s, in which it takes no more of them; then 3 stacks are left for
  // 6 s (WARFRAME Wiki, Damage/Cold Damage and Status Effect). Before, 10 stacks stayed on while the statuses kept coming.
  const FREEZE = { seconds: 3, left: 3 };
  // The share of a hit armour lets through: PantheonWeapon.armorPasses, the same line (this file works without that one).
  const armorPasses = a => 1 - 0.9 * Math.sqrt(Math.max(0, Math.min(2700, a)) / 2700);
  // Heat armour strip while burning: 0 / 15.9 / 29.3 / 40.5 / 50% at 0, 0.5, 1, 1.5, 2 s (wiki Heat).
  const HEAT_STRIP = [0, 0.159, 0.293, 0.405, 0.5];

  // (2026-12-27) It comes back in the same steps once the burn has ended, one every 1.5 s, over 6 s (wiki Heat; its Status
  // Effect page says 2 s). Status duration lengthens both ways (the same page: +100% takes 4 s to the full 50%).
  const HEAT_STEP = 0.5, HEAT_BACK = 1.5;
  // (2026-12-27) A boss takes at most 4 Cold stacks, so it never freezes (WARFRAME Wiki, Damage/Cold Damage).
  const BOSS_COLD = 4;

  const viralMult = n => n > 0 ? 2 + 0.25 * (Math.min(10, n) - 1) : 1;      // wiki Viral: x[2 + 0.25(stacks - 1)]
  const magneticMult = n => n > 0 ? 2 + 0.25 * (Math.min(10, n) - 1) : 1;   // wiki Magnetic, to shields
  const corrosiveStrip = n => n > 0 ? 0.2 + 0.06 * Math.min(10, n) : 0;      // wiki: 1 - (20% + 6% x stacks)
  const coldCrit = n => n >= 10 ? 1.0 : n > 0 ? 0.1 + 0.05 * (Math.min(9, n) - 1) : 0; // +0.1, +0.05 per stack, +1.0 frozen
  // (2026-12-27) The same for a fight's expected stacks: n on average, with the chance p that at least one is on. The large
  // first step (Viral's x2, Corrosive's 26%) counts by that chance: a rare status is off most of the time. Before, a
  // hundredth of a stack counted as nearly a whole one. With a stack surely on they are the lines above.
  const viralMean = (n, p) => 1 + 0.75 * p + 0.25 * Math.min(10, n);
  const corrosiveMean = (n, p) => 0.2 * p + 0.06 * Math.min(10, n);
  const coldMean = (n, p) => 0.05 * p + 0.05 * Math.min(9, n);
  const punctureCrit = n => 0.05 * Math.min(5, n);                           // +5% flat crit chance per stack

  // The kinds whose stacks tick as one number and share the tick's fixed 1 (wiki Damage/Calculation); Heat, which
  // merges into one burn, is handled where it is kept.
  const SHARED_ONE = { Electricity: true, Gas: true };
  // One DoT tick for a proc (wiki element pages):
  //   Slash: 0.35 x ModdedBase x (1+Faction) x (1+StatusDamage) x CritMult
  //   Heat/Toxin/Electricity/Gas: 0.5 x ModdedBase x (1+ElementBonus) x (1+Faction) x (1+StatusDamage) x CritMult
  //   ModdedBase = Base x (1 + base damage mods) x (1+Faction): faction counts twice.
  function dotTick(type, ctx) { return tickOf(RULES[type], type, ctx, ctx.noOne); }
  // (speed pass) The same with the type's rule given, and whether the fixed 1 is left out: the fight asks it for every
  // new stack, and made a copy of its context with noOne set each time.
  function tickOf(rule, type, ctx, noOne) {
    if (!rule || !rule.dot) return 0;
    const moddedBase = ctx.baseTotal * (1 + ctx.damageBonus) * ctx.faction;
    const element = type === 'Slash' ? 0 : (ctx.elementBonus[type] || 0);
    // [I] A Warframe passive on bleeds (Ash: 25% more) multiplies the tick on its own, apart from status damage mods.
    const bleed = type === 'Slash' ? 1 + (ctx.bleedDamage || 0) : 1;
    // [I] A passive that multiplies the whole hit (Garuda, Vauban) multiplies the tick too; Vauban's counts once more
    // on damage over time (wiki Vauban: 0.35 x 100 x 1.25 x 1.25): finalMultiplier and dotExtra below.
    // (s53) The wiki's Damage/Calculation: a tick is (the hit's seed + 1) x 0.5 or 0.35 x the remaining multipliers.
    // The fixed 1 is added to the seed (the modded base with its critical multiplier), once a stack for Slash and
    // Toxin; for Heat, Electricity and Gas once for all the stacks that tick together (dotTickOne below).
    // What the enemy itself takes more of (statusDamageFinal: Burning Hate) raises the whole tick.
    // (2026-12-27) Status damage bonuses and the multipliers of the whole hit are in the seed, so the 1 is not raised by
    // them (the same page: "S: each stored damage seed, including status damage bonuses"; Abacus Prime the same).
    return rule.dot * (moddedBase * ctx.critMult * (1 + ctx.statusDamage) * (ctx.finalMultiplier || 1) + (noOne ? 0 : 1)) * (1 + element) * ctx.faction * (1 + (ctx.statusDamageFinal || 0)) * bleed * (1 + (ctx.dotExtra || 0));
  }
  // What the fixed 1 alone adds to one tick: for the kinds whose stacks share it.
  function dotTickOne(type, ctx) { return oneOf(RULES[type], type, ctx); }
  function oneOf(rule, type, ctx) {
    if (!rule || !rule.dot) return 0;
    const element = type === 'Slash' ? 0 : (ctx.elementBonus[type] || 0);
    return rule.dot * (1 + element) * ctx.faction * (1 + (ctx.statusDamageFinal || 0)) * (1 + (ctx.dotExtra || 0));
  }

  // One Blast detonation (wiki Blast Damage, read 2026-11-24): 0.3 x ModdedBase x (1+Faction) x (1+StatusDamage) x
  // additional multipliers (the critical multiplier among them). No elemental mod raises it, Blast mods included.
  // [I] A passive that multiplies the whole hit multiplies it too; the DoT-only extra (Vauban) does not.
  function blastBurst(ctx) { return burstOf(ctx, ctx.critMult); }
  // (speed pass) The same with the critical multiplier given (the fight made a copy of its context to change it).
  function burstOf(ctx, critMult) {
    const moddedBase = ctx.baseTotal * (1 + ctx.damageBonus) * ctx.faction;
    return RULES.Blast.burst * moddedBase * ctx.faction * (1 + ctx.statusDamage) * (1 + (ctx.statusDamageFinal || 0)) * critMult * (ctx.finalMultiplier || 1);
  }

  // (speed pass, 2026-12-18) The same fight as before, number for number (every output compared on the engine tests'
  // fights and two thousand made-up ones), in a quarter of the time or less. Where the time went, on a two-minute status
  // fight: every step went over every stack of every type three times (dropping the ones run out into a new list,
  // counting the stacks again after each new one, adding up the ticks), looked each type up by name many times, made
  // small objects for every hit and every part, and ran as one long loop the engine made fast only late (a first fight
  // took four times as long as later ones). Now:
  // - Stacks that run out are dropped from the front of the list (or, when a list is not in the order its stacks run
  //   out, in one pass). A type that lost none keeps its count and ticks.
  // - A count or a sum of ticks is worked out when asked, over the whole list in its order, as before. A new stack at
  //   the end is added to a sum already worked out: the same additions in the same order, so the same number, to the
  //   last bit.
  // - Types are numbers in the fight; a part's ticks are kept while its critical multiplier stays the same.
  // - The step is a few small functions.
  // Each stack keeps its tick for a step (tick x n x STEP, worked out as the loop did) until its n changes.
  //
  // A type's stacks, oldest first, as rows of numbers: the live ones are the rows head to head + len - 1. Stacks that
  // run out at the front only move head; a capped type's oldest giving way moves it too.
  const STACK_FIELDS = ['n', 'until', 'start', 'tick', 'one', 'burst', 'v', 'miss'];
  function newStacks() {
    const k = 32;
    return { head: 0, len: 0, cap: k, sorted: true, nextStart: Infinity, n: new Float64Array(k), until: new Float64Array(k), start: new Float64Array(k), tick: new Float64Array(k), one: new Float64Array(k), burst: new Float64Array(k), v: new Float64Array(k), miss: new Float64Array(k) };
  }
  // Copies row i to row w (w before i), every field.
  function moveRow(L, i, w) { L.n[w] = L.n[i]; L.until[w] = L.until[i]; L.start[w] = L.start[i]; L.tick[w] = L.tick[i]; L.one[w] = L.one[i]; L.burst[w] = L.burst[i]; L.v[w] = L.v[i]; L.miss[w] = L.miss[i]; }
  // Adds a stack at the end; returns its row. miss: the logarithm of the chance that none of it landed (minus infinity: it
  // surely did).
  function stackPush(L, n, until, start, tick, one, burst, miss) {
    // (Kept in the order they run out while every new one runs out no sooner than the last: then only the front runs out.)
    L.sorted = L.len === 0 || (L.sorted && until >= L.until[L.head + L.len - 1]);
    if (L.head + L.len === L.cap) {
      if (L.head >= L.cap / 2) { for (const f of STACK_FIELDS) L[f].copyWithin(0, L.head, L.head + L.len); }
      else { const cap = L.cap * 2; for (const f of STACK_FIELDS) { const a = new Float64Array(cap); a.set(L[f].subarray(L.head, L.head + L.len)); L[f] = a; } L.cap = cap; }
      L.head = 0;
    }
    const i = L.head + L.len++;
    L.n[i] = n; L.until[i] = until; L.start[i] = start; L.tick[i] = tick; L.one[i] = one; L.burst[i] = burst; L.miss[i] = miss; L.v[i] = tick * n * STEP;
    return i;
  }
  // The logarithm of the chance that `hits` hits, landing `n` statuses on average, land none.
  function missOf(n, hits) { const c = n / hits; return !(n > 0) ? 0 : c >= 1 - 1e-12 || !(hits > 0) ? -Infinity : hits * Math.log1p(-c); }
  const DOT_TYPES = ['Slash', 'Toxin', 'Electricity', 'Gas'];
  const RULE_TYPES = Object.keys(RULES);
  // (speed pass) Every type a fight meets has a number, the rules' types first (in RULE_TYPES order): the fight keeps
  // its state in arrays by that number instead of looking each type up by name many times a step.
  const TYPE_ID = new Map(), TYPE_NAME = [];
  const typeId = name => { let id = TYPE_ID.get(name); if (id === undefined) { id = TYPE_NAME.length; TYPE_ID.set(name, id); TYPE_NAME.push(name); } return id; };
  RULE_TYPES.forEach(typeId);
  const RULE_BY_ID = RULE_TYPES.map(type => RULES[type]);
  const SHARED_BY_ID = RULE_TYPES.map(type => !!SHARED_ONE[type]);
  const DOT_IDS = DOT_TYPES.map(typeId);
  const ID_HEAT = typeId('Heat'), ID_SLASH = typeId('Slash'), ID_TOXIN = typeId('Toxin'), ID_BLAST = typeId('Blast'), ID_ELECTRICITY = typeId('Electricity');
  const ID_PUNCTURE = typeId('Puncture'), ID_COLD = typeId('Cold'), ID_TAU = typeId('Tau'), ID_MAGNETIC = typeId('Magnetic'), ID_VIRAL = typeId('Viral'), ID_CORROSIVE = typeId('Corrosive');
  let RANDOM_IDS = null, COMBINED_IDS = null;   // (the lists are made further down: numbered at the first fight)
  // A part's lists, read once a fight instead of every step (simulate changes none of its parts).
  // A second hit's part takes a faction bonus twice (PantheonWeapon.typesWithBane, the same rule).
  function typesWithBane(r, bane) {
    const out = {};
    for (const [t, v] of Object.entries(r.perType || {})) out[t] = v * bane;
    if (bane !== 1) for (const e of r.extraHits || []) if (out[e.type] != null) out[e.type] += e.damage * (bane - 1) * bane;
    return out;
  }
  function partLists(r, bane) {
    const rules = r.ruleProcs || [], weights = Object.entries(r.statusWeights || {}), forced = Object.entries(r.forcedProcs || {});
    return { perType: Object.entries(typesWithBane(r, bane)), rules,
      extras: (r.extraHits || []).filter(e => e.lands !== 'counted').map(e => ({ id: typeId(e.type), sure: e.lands === 'sure', damage: e.damage, pl: { crit: NaN, ctx: null, tick: [], tickNoOne: [], one: [], burstCrit: NaN, burst: 0 } })),
      wIds: weights.map(([type]) => typeId(type)), wVals: weights.map(([, w]) => w),
      fIds: forced.map(([type]) => typeId(type)), fVals: forced.map(([, each]) => each),
      ruleType: rules.map(rule => typeId(String(rule.type))), ruleFrom: rules.map(rule => typeId(String(rule.from))),
      // (speed pass) The part's tick context and a new stack's ticks, kept while the critical multiplier they take is
      // the same (nothing else they read changes in a fight).
      crit: NaN, ctx: null, tick: [], tickNoOne: [], one: [], burstCrit: NaN, burst: 0 };
  }

  // parts: weapon results (one per attack: computeWeapon or computeMode's attacks). target: scaled enemy
  // { faction, health, shield, armor }. typeMultiplier(damageTypes, type, class). Options: { bane, strip (armour %),
  // seconds (cap), reload: true }.
  // (2026-12-26, the owner: the bench shows what Tau on the enemy gives.) A status chance against an enemy with `stacks` Tau
  // stacks: 10% of the modded chance more for each, at most 10 (WARFRAME Wiki, Damage/Tau_Damage and Status Effect,
  // read 2026-12-26: 210% becomes 315% at 5 stacks and 420% at 10; 108% becomes 151.2% at 4). Forced statuses gain nothing.
  const tauStatusChance = (chance, stacks) => (Number(chance) || 0) * (1 + TAU_STEP * Math.max(0, Math.min(RULES.Tau.cap, Number(stacks) || 0)));
  // The bench's extra line under a Status chance row. row: { key, value, full } (percent); attacks: the attacks listed
  // ({ types: [{ type, value, full }] }); set: the Tau stacks the player says something else keeps on the enemy. The
  // stacks are the player's, else the most (10) when an attack deals Tau itself, else there is no line (null).
  function tauRow(row, attacks, set) {
    if (!row || row.key !== 'statusChance') return null;
    const own = (attacks || []).some(a => (a.types || []).some(t => t.type === 'Tau' && (t.value > 0 || t.full > 0)));
    const stacks = Math.max(0, Math.min(RULES.Tau.cap, Math.round(Number(set) || 0))) || (own ? RULES.Tau.cap : 0);
    if (!stacks) return null;
    return { stacks, label: 'Against Tau \u00d7' + stacks, value: tauStatusChance(row.value, stacks), full: row.full == null ? null : tauStatusChance(row.full, stacks) };
  }
  // opts.tauStacks: Tau stacks something else keeps on the target for the whole fight; the parts' own count when more.
  function simulate(parts, target, damageTypes, typeMultiplier, opts) {
    opts = opts || {};
    const first = parts[0];
    const bane = opts.bane || 1, tauHeld = Number(opts.tauStacks) || 0;
    const maxT = opts.seconds || 60;
    const durationScale = Math.max(0, 1 + (first.statusDuration || 0)); // [I] status duration lengthens every status
    let health = target.health, shield = target.shield || 0, shieldBroke = false;
    const maxShield = target.shield || 0;
    let gateUntil = -1, gateOpen = 0;          // the enemy's shield gate (GATE)
    let frozenUntil = 0;                       // the target frozen by 10 Cold stacks (FREEZE), until then
    const baseArmor = (target.armor || 0) * (1 - (Number(opts.strip) || 0) / 100);
    let flatStrip = 0;  // armour taken off for good by hits (Shattering Impact: a flat amount per hit, before the percentage strips; wiki)
    const lists = parts.map(r => partLists(r, bane));
    if (!RANDOM_IDS) { RANDOM_IDS = RANDOM_TYPES.map(typeId); COMBINED_IDS = Object.entries(COMBINED_OF).map(([c, base]) => [typeId(c), base.map(typeId)]); }
    const NT = TYPE_NAME.length;
    const stacks = new Array(NT).fill(null); // type number -> its stacks (newStacks)
    const active = [];                        // the type numbers with stacks, in the order they came
    // Merged Heat: { rate (damage per second), start, since (the armour's clock), n, one, window (each step's Heat statuses with their miss, in the order
    // they run out), sure (how many of them surely landed), miss (the rest's sum) }. (2026-12-27) The burn ends when no new
    // status comes within its time, so its damage is lost by the chance of that; before, a rare status kept it burning,
    // and growing, for the whole fight.
    let heat = null, heatOn = 0, cooling = null;   // heatOn: the chance that it burns now; cooling: { from, level } after it
    const heatStep = HEAT_STEP * Math.max(durationScale, 0.01), heatBack = HEAT_BACK * Math.max(durationScale, 0.01);
    const heatChance = () => (heat.sure > 0 ? 1 : 1 - Math.exp(heat.miss));
    const heatLevel = t => heat ? Math.min(4, Math.floor((t - heat.since) / heatStep + 1e-9)) : cooling ? Math.max(0, cooling.level - Math.floor((t - cooling.from) / heatBack + 1e-9)) : 0;
    const heatExpire = t => {
      const L = heat.window;
      while (L.len && L.until[L.head] <= t) {
        const before = heatChance(), m = L.miss[L.head];
        L.head++; L.len--;
        if (m === -Infinity) heat.sure--; else heat.miss = L.len > heat.sure ? Math.min(0, heat.miss - m) : 0;
        const after = heat.sure > 0 ? 0 : Math.exp(heat.miss);
        const lost = before > 0 ? Math.min(1, (1 - Math.exp(m)) * after / before) : 1;
        heat.rate *= 1 - lost; heat.n *= 1 - lost;
      }
      if (!L.len) { cooling = { from: t, level: heatLevel(t) }; heat = null; heatOn = 0; } else heatOn = heatChance();
    };
    const dealt = { direct: 0, Slash: 0, Heat: 0, Toxin: 0, Electricity: 0, Gas: 0, Blast: 0 };
    // Statuses by type, summed; the types in the order they first came (the order of the result's keys).
    const pps = new Float64Array(NT), ppsHas = new Uint8Array(NT), ppsOrder = [];
    const timeline = [];
    // Firing: magazine then reload, as fractions per step.
    const mag = first.magazineShots || first.magazine || 0, reloadT = first.reload || 0, rate = first.fireRate || 1;
    let inMag = mag, reloading = 0;

    // Stack counts: the sum of a type's stacks in their order, kept while it holds (cntOk 0: count again).
    const cnt = new Float64Array(NT), cntOk = new Uint8Array(NT), cntMiss = new Float64Array(NT);
    const countList = L => { const N = L.n, end = L.head + L.len; let s = 0; for (let i = L.head; i < end; i++) s += N[i]; return s; };
    const missList = L => { const M = L.miss, end = L.head + L.len; let s = 0; for (let i = L.head; i < end; i++) s += M[i]; return s; };
    const count = id => { if (cntOk[id]) return cnt[id]; const l = stacks[id]; cntOk[id] = 1; cntMiss[id] = l ? missList(l) : 0; return (cnt[id] = l ? countList(l) : 0); };
    // (After count(id): the chance that at least one is on; worked out again only when the miss it comes from changed.)
    const seenMiss = new Float64Array(NT), seenChance = new Float64Array(NT);
    const onChance = id => { const m = cntMiss[id]; if (m !== seenMiss[id]) { seenMiss[id] = m; seenChance[id] = 1 - Math.exp(m); } return seenChance[id]; };
    const maxCold = target.boss ? BOSS_COLD : RULES.Cold.cap;
    // The damage over time types' ticks this step, the stacks ticking and the largest shared one, kept while they hold.
    // (Slash and Toxin share no fixed 1: their stacks' one is always 0, so only their ticks are added up.)
    const dot = new Array(NT).fill(null);
    for (const id of DOT_IDS) dot[id] = { ok: false, shared: SHARED_BY_ID[id], amount: 0, live: 0, one: 0 };
    // A type's ticks this step over its whole list, in order (after its oldest stacks gave way to new ones).
    const dotAll = (d, L, t) => {
      const N = L.n, S = L.start, V = L.v, O = L.one, end = L.head + L.len;
      let amount = 0, live = 0, one = 0, next = Infinity;
      if (d.shared) { for (let i = L.head; i < end; i++) if (t >= S[i]) { amount += V[i]; live += N[i]; one = Math.max(one, O[i] || 0); } else next = Math.min(next, S[i]); }
      else { for (let i = L.head; i < end; i++) if (t >= S[i]) amount += V[i]; else next = Math.min(next, S[i]); }
      d.amount = amount; d.live = live; d.one = one; d.ok = true;
      L.nextStart = next;   // the soonest a stack not ticking yet starts (then this is worked out again)
    };
    // A new stack at the end of a type's list: the count and the ticks go on from where they were.
    const added = (id, L, i, t) => {
      if (cntOk[id]) { cnt[id] = cnt[id] + L.n[i]; cntMiss[id] += L.miss[i]; }
      const d = dot[id];
      if (!d) return;
      if (t >= L.start[i]) { if (d.ok) { d.amount += L.v[i]; if (d.shared) { d.live += L.n[i]; d.one = Math.max(d.one, L.one[i] || 0); } } }
      else L.nextStart = Math.min(L.nextStart, L.start[i]);
    };
    // A type's damage multiplier against a health or shield class, asked once a fight for each pair.
    const typeMemo = {};
    const typeMult = (t, cls) => { const byCls = typeMemo[cls] || (typeMemo[cls] = {}); const m = byCls[t]; return m !== undefined ? m : (byCls[t] = typeMultiplier(damageTypes, t, cls)); };
    const armorNow = t => {
      const heatStrip = HEAT_STRIP[heatLevel(t)] * (heat ? heatOn : 1), corrosive = count(ID_CORROSIVE);
      return Math.max(0, (baseArmor - flatStrip) * (1 - heatStrip) * (1 - corrosiveMean(corrosive, onChance(ID_CORROSIVE))));
    };
    // One amount of damage of a type: shields first (Toxin bypasses them), then health through armour. Returns what it
    // did to health and shields together (as (health || 0) + (shield || 0) of the record it used to return).
    const hit = (amount, type, t, bypassShield, bypassArmor, noWeakness) => {
      let a = amount;
      if (shield > 0 && !bypassShield) {
        const magnetic = count(ID_MAGNETIC), toShield = a * typeMult(type, 'Shield') * viralMean(magnetic, onChance(ID_MAGNETIC));
        if (toShield <= shield) { shield -= toShield; return 0 + (toShield || 0); }
        const used = shield; shield = 0; a = a * (1 - used / toShield);
        // (s57) The shields just broke while Magnetic is on: the forced Electricity status (MAGNETIC_BREAK).
        if (!shieldBroke) {
          shieldBroke = true;
          gateUntil = t + GATE.seconds - 1e-9;
          const mag = count(ID_MAGNETIC);
          if (mag > 0) {
            const total = maxShield * Math.min(MAGNETIC_BREAK.most, MAGNETIC_BREAK.share * Math.min(10, mag));
            let L = stacks[ID_ELECTRICITY];
            if (!L) { L = stacks[ID_ELECTRICITY] = newStacks(); active.push(ID_ELECTRICITY); }
            added(ID_ELECTRICITY, L, stackPush(L, 1, t + MAGNETIC_BREAK.seconds, t, total / MAGNETIC_BREAK.seconds, 0, 0, -Infinity), t);
          }
        }
      }
      // (2026-12-27) The enemy's shield gate: what is left of the hit that broke the shields, and every hit in the 0.1 s
      // after, passes 5% to health. A weak point hit passes in full (gateOpen: the share of these hits on one).
      if (!bypassShield && t < gateUntil) a *= gateOpen + (1 - gateOpen) * GATE.passes;
      const armorFactor = bypassArmor ? 1 : armorPasses(armorNow(t));
      const viral = count(ID_VIRAL), toHealth = a * (noWeakness ? 1 : typeMult(type, target.faction)) * armorFactor * viralMean(viral, onChance(ID_VIRAL));
      health -= toHealth;
      return (toHealth || 0) + 0;
    };

    // Blast stacks go off: each when its own fuse ends, or all at once when they reach 10 (and are gone).
    // [I] The detonation is Blast damage through shields and armour like a hit, with the target's Blast weakness.
    // (2026-12-27) Every stack deals the target 30% of the base damage, by itself or with the other nine. The 300% a stack
    // at the tenth is for the enemies within 5 m and leaves the target out (WARFRAME Wiki, Damage/Blast Damage, Status
    // Effect and Damage/Calculation). From s53 on the target was given the 300% as well: ten times too much.
    const detonate = (L, t) => {
      const end = L.head + L.len;
      for (let i = L.head; i < end; i++) dealt.Blast += hit(L.burst[i] * L.n[i], 'Blast', t);
    };
    // The Blast stacks whose fuse ended, in their order.
    const detonateDue = (L, t) => {
      const end = L.head + L.len;
      for (let i = L.head; i < end; i++) if (L.until[i] <= t) dealt.Blast += hit(L.burst[i] * L.n[i], 'Blast', t);
    };

    // (speed pass) The step is cut into small functions, each called thousands of times a fight, so the engine makes
    // each fast early on: as one long loop the fight waited for a slow compile of the whole and ran slowly until then.
    const expire = t => {
      // Expire stacks, in place. A type that lost stacks is counted again when asked (and its ticks worked out again);
      // one that lost none keeps its count and ticks, unless a stack of it starts ticking now.
      for (let k = 0; k < active.length; k++) {
        const id = active[k], L = stacks[id], U = L.until, end = L.head + L.len;
        let i = L.head;
        while (i < end && !(U[i] > t)) i++;   // the oldest ran out: the list starts later
        let w = end;
        if (!L.sorted) { w = i; for (let j = i; j < end; j++) if (U[j] > t) { if (w !== j) moveRow(L, j, w); w++; } }
        const gone = i !== L.head || w !== end;
        if (gone) { L.head = i; L.len = w - i; cntOk[id] = 0; }
        const d = dot[id];
        if (d && (gone || !(L.nextStart > t))) d.ok = false;
      }
    };
    const cc = n => Math.max(0, n);
    // A part's ticks for a new stack, kept with its tick context.
    const tickFor = (pl, rule, id, noOne) => { const k = noOne ? pl.tickNoOne : pl.tick, v = k[id]; return v !== undefined ? v : (k[id] = tickOf(rule, TYPE_NAME[id], pl.ctx, noOne)); };
    const oneFor = (pl, rule, id) => { const v = pl.one[id]; return v !== undefined ? v : (pl.one[id] = oneOf(rule, TYPE_NAME[id], pl.ctx)); };
    const burstFor = (pl, avgCrit) => { if (!Object.is(pl.burstCrit, avgCrit)) { pl.burst = burstOf(pl.ctx, avgCrit); pl.burstCrit = avgCrit; } return pl.burst; };
    // A part's statuses this step by type number, with the types in the order they first came (as the keys of the
    // object it used to be): cGen marks the ones set this time.
    const cVal = new Float64Array(NT), cGen = new Uint32Array(NT), cOrder = new Int32Array(NT);
    let cN = 0, gen = 0;
    const cSet = (id, v) => { if (cGen[id] !== gen) { cGen[id] = gen; cOrder[cN++] = id; } cVal[id] = v; };
    const cGet0 = id => cGen[id] === gen ? (cVal[id] || 0) : 0;   // (counts[type] || 0)
    // One part (attack) of the weapon firing its shots of this step.
    const firePart = (r, pl, shots, t) => {
      // Crit with Puncture's and Cold's bonuses on the target (wiki: Puncture flat chance, Cold before tiers).
      // (2026-12-27) Neither raises area damage (WARFRAME Wiki, Damage/Cold Damage and Damage/Puncture Damage).
      const puncture = r.area ? 0 : punctureCrit(count(ID_PUNCTURE)), cold = r.area ? 0 : count(ID_COLD);
      const critChance = cc((r.critChance || 0) + puncture);
      const critMult = (r.critMultiplier || 1) + (r.area ? 0 : t < frozenUntil ? coldCrit(10) : coldMean(cold, onChance(ID_COLD)));
      // (2026-12-27) With the Vigilante set's chance of a tier more, which the fight left out (as in avgCrit of the weapon).
      const tierUp = cc => cc + (r.vigilante || 0) * Math.min(cc, 1);
      const avgCrit = 1 + tierUp(critChance) * (critMult - 1);
      // The direct hit: with what a hit that is not critical deals more (Cull the Weak), and your share of weak point hits
      // worked out with the bonuses the target's statuses give now: on a head they are doubled with the rest of the
      // critical multiplier (Abacus Prime, head hits on a chilled target: 3,200 at one stack, 4,571 frozen).
      const wk = r.weak, plainHit = avgCrit + (r.nonCritDamage || 0) * Math.max(0, 1 - critChance);
      const wkCrit = wk ? cc((wk.critChance || 0) + puncture) : 0;
      const hitCrit = wk && wk.share > 0 && wk.avgCrit != null
        ? (1 - wk.share) * wk.bodyFactor * plainHit + wk.share * wk.multiplier * (1 + tierUp(wkCrit) * ((wk.head ? 2 : 1) * critMult - 1))
        : plainHit * (r.aimFactor == null ? 1 : r.aimFactor);
      gateOpen = wk ? wk.share || 0 : 0;
      const projectiles = shots * (r.multishot || 1) * (r.strikeFactor || 1); // (a second strike is a hit of its own)
      for (const [type, v] of pl.perType) {
        // Toxin damage ignores shields (wiki Toxin).
        // (aimFactor: your share of weak point hits, and a bodyshot penalty, on the direct hit only.)
        dealt.direct += hit(v * projectiles * hitCrit, type, t, type === 'Toxin');
      }
      // (A projectile's chance to explode: a flat hit that mods and crits do not raise; a faction bonus does.)
      for (const rule of pl.rules) if (rule.stat === 'damageOnHit') dealt.direct += hit(rule.value * Math.min(1, rule.chance) * projectiles * bane, rule.type, t);
      if (r.armorPerHit) flatStrip = Math.min(baseArmor, flatStrip + r.armorPerHit * projectiles);
      // Procs: status chance per projectile, by damage share.
      // (s57) Tau stacks on the target raise the hit's status chance by 10% of it each (Damage/Tau_Damage).
      const procs = projectiles * (r.statusChance || 0) * (1 + TAU_STEP * Math.min(10, Math.max(tauHeld, count(ID_TAU))));   // (tauStatusChance)
      // (s57) A status applied by a weak point hit ticks with that body part's multiplier and the hit's critical
      // multiplier, the two multiplied (WARFRAME Wiki, Status Effect "DoT Damage Scaling", Damage/Slash_Damage and
      // Damage/Heat_Damage, read 2026-12-02: "multipliers on Enemy Body Parts ... stack multiplicatively"). So the
      // ticks take the same mix of weak point and other hits as the direct damage: your share of weak point hits at
      // the weak point multiplier and its critical chance, the rest with the bodyshot factor. Whether a head's doubled
      // critical damage reaches the ticks the pages do not say: not counted. Blast's burst goes round the target and
      // keeps the plain figure.
      const tickCrit = wk && (wk.share > 0 || wk.bodyFactor !== 1)
        ? (1 - wk.share) * wk.bodyFactor * avgCrit + wk.share * wk.multiplier * (1 + tierUp(wkCrit) * (critMult - 1))
        : avgCrit;
      if (!pl.ctx || !Object.is(pl.crit, tickCrit)) {
        pl.ctx = { baseTotal: r.baseTotal || 0, damageBonus: r.damageBonus || 0, faction: bane, elementBonus: r.elementBonus || {}, statusDamage: r.statusDamage || 0, statusDamageFinal: r.statusDamageFinal || 0, bleedDamage: r.bleedDamage || 0, finalMultiplier: r.finalMultiplier || 1, dotExtra: r.dotExtra || 0, critMult: tickCrit };
        pl.crit = tickCrit; pl.tick = []; pl.tickNoOne = [];
      }
      // (Forced statuses come on every projectile, on top of the ones the status chance gives.)
      gen++; cN = 0;   // (a new set of counts)
      const rules = pl.rules, RT = pl.ruleType, RF = pl.ruleFrom;
      for (let k = 0; k < pl.wIds.length; k++) cSet(pl.wIds[k], procs * pl.wVals[k]);
      // (Statuses a mod applies by a rule: on a critical hit (Hunter Munitions: a hit crits at most once for this), or
      // when another status lands (Internal Bleeding: more when the weapon fires slowly).)
      for (let k = 0; k < rules.length; k++) {
        const rule = rules[k];
        // (2026-12-27) By the chance the hits of this moment have to be critical: Puncture on the target raises it, and
        // your share of hits on a weak point has the critical chance of those.
        if (rule.stat === 'procOnCrit') cSet(RT[k], cGet0(RT[k]) + projectiles * (wk && wk.share > 0 ? (1 - wk.share) * Math.min(1, critChance) + wk.share * Math.min(1, wkCrit) : Math.min(1, critChance)) * rule.value);
        // (Wave E round 2) A status of its own on each projectile (Prototype Shock Coils: 20%, raised by status chance
        // mods), and random statuses on a hit (Melee Scourge: 15% for 7, drawn evenly from the 13 types).
        // (Wave E round 3) Bell Ringer, Protector Posture: `stacks` statuses with every attack, no roll.
        else if (rule.stat === 'procOnHit') cSet(RT[k], cGet0(RT[k]) + projectiles * (rule.stacks > 0 ? rule.stacks * Math.min(1, rule.value) : Math.min(1, rule.value * (rule.scaled ? (r.statusModFactor || 1) : 1))));
        else if (rule.stat === 'procRandomHit') { const each = projectiles * Math.min(1, rule.value) * (rule.count || 1) / RANDOM_TYPES.length; for (const id of RANDOM_IDS) cSet(id, cGet0(id) + each); }
        else if (rule.stat === 'procOnProc') cSet(RT[k], cGet0(RT[k]) + cGet0(RF[k]) * Math.min(1, rule.value * (rule.lowRate && (r.arsenalFireRate || r.fireRate || 0) < rule.lowRate ? rule.lowFactor : 1)) * (rule.times || 1));
      }
      for (let k = 0; k < pl.fIds.length; k++) cSet(pl.fIds[k], cGet0(pl.fIds[k]) + projectiles * pl.fVals[k]);
      // (s57) Primary Debilitate: a combined status landing on a target that already holds its 10 stacks also lands
      // one of its two elements, at the arcane's chance, half to each (the elements' own statuses, so they tick).
      for (const rule of rules) if (rule.stat === 'procCombined') for (const [c, base] of COMBINED_IDS) {
        if (!(cGen[c] === gen && cVal[c]) || count(c) < (rule.stacks || 10) - 1e-9) continue;
        const extra = cVal[c] * Math.min(1, rule.value);
        for (const e of base) cSet(e, cGet0(e) + extra / base.length);
      }
      // (Secondary Encumber: each status has a chance of a second one, drawn evenly from the 13 types (wiki).)
      for (const rule of rules) if (rule.stat === 'procRandom') {
        let sum = 0; for (let k = 0; k < cN; k++) sum = sum + cVal[cOrder[k]];
        const all = sum * Math.min(1, rule.value) / RANDOM_TYPES.length; for (const id of RANDOM_IDS) cSet(id, cGet0(id) + all);
      }
      // (Cascadia Empowered: every status adds a flat hit of its own damage type; mods and crits do not raise it, a
      // faction bonus does, once (wiki).)
      for (const rule of rules) if (rule.stat === 'damageOnProc') for (let k = 0; k < cN; k++) { const id = cOrder[k], n = cVal[id]; if (!n) continue; dealt.direct += hit(rule.value * n * bane, TYPE_NAME[id], t, id === ID_TOXIN); }
      land(r, pl, avgCrit, t, projectiles);
      // (2026-12-27) A second hit (Toxic Lash, Xata's Whisper) lands its own status: always, or by the hit's status chance.
      // Damage over time from it starts from the second hit's own damage and takes a faction bonus three times in all (once
      // here, twice in tickOf, as every tick does) and the weapon's mods of its element (WARFRAME Wiki, Extra Hit).
      for (const e of pl.extras) {
        const p = e.pl;
        if (!p.ctx || !Object.is(p.crit, tickCrit)) {
          p.ctx = { baseTotal: e.damage * bane, damageBonus: 0, faction: bane, elementBonus: r.elementBonus || {}, statusDamage: r.statusDamage || 0, statusDamageFinal: r.statusDamageFinal || 0, bleedDamage: r.bleedDamage || 0, finalMultiplier: 1, dotExtra: r.dotExtra || 0, critMult: tickCrit };
          p.crit = tickCrit; p.tick = []; p.tickNoOne = []; p.one = []; p.burstCrit = NaN;
        }
        gen++; cN = 0;
        cSet(e.id, e.sure ? projectiles : procs);
        land(r, p, avgCrit, t, projectiles);
      }
    };
    // The statuses of this step (cOrder, cVal) put on the target; pl: the ticks they start with; hits: how many hits they
    // come from.
    const land = (r, pl, avgCrit, t, hits) => {
      for (let k = 0; k < cN; k++) {
        const id = cOrder[k], n = cVal[id];
        if (!n) continue;
        if (!ppsHas[id]) { ppsHas[id] = 1; ppsOrder.push(id); }
        pps[id] = (pps[id] || 0) + n;
        const rule = RULE_BY_ID[id];
        if (!rule) continue;
        // [I] A passive that lengthens bleeds (Ash: 50%) multiplies the bleed's duration after status duration mods.
        const dur = rule.duration * durationScale * (id === ID_SLASH ? 1 + (r.bleedDuration || 0) : 1);
        if (id === ID_HEAT) {
          // All Heat stacks merge into one DoT; every new proc refreshes it (wiki Heat).
          // (s53) The fixed 1 of a tick is shared by all the Heat stacks: kept apart from their sum.
          const add = tickFor(pl, rule, id, true) * n;
          const miss = missOf(n, hits);
          if (!heat) { heat = { rate: 0, start: t, since: t - heatLevel(t) * heatStep, n: 0, one: 0, window: newStacks(), sure: 0, miss: 0 }; cooling = null; }
          stackPush(heat.window, n, t + dur, t, 0, 0, 0, miss);
          if (miss === -Infinity) heat.sure++; else heat.miss += miss;
          heatOn = heatChance();
          heat.rate += add; heat.n += n; heat.one = oneFor(pl, rule, id);
          continue;
        }
        if (id === ID_COLD && t < frozenUntil) continue;   // (a frozen target takes no more Cold)
        let list = stacks[id];
        if (!list) { list = stacks[id] = newStacks(); active.push(id); }
        const shared = SHARED_BY_ID[id];
        const row = stackPush(list, n, t + dur + (rule.delay || 0), t + (rule.delay || 0), rule.dot ? tickFor(pl, rule, id, shared) : 0, rule.dot && shared ? oneFor(pl, rule, id) : 0, rule.burst ? burstFor(pl, avgCrit) : 0, missOf(n, hits));
        added(id, list, row, t);
        if (rule.detonate) { if (count(id) >= rule.cap - 1e-9) { detonate(list, t); list.head = 0; list.len = 0; cnt[id] = 0; cntMiss[id] = 0; cntOk[id] = 1; } continue; }
        const most = id === ID_COLD ? maxCold : rule.cap;
        if (id === ID_COLD && !target.boss && count(id) >= most - 1e-9) { frozenUntil = t + FREEZE.seconds; list.head = 0; list.len = 0; cnt[id] = 0; cntMiss[id] = 0; cntOk[id] = 1; continue; }
        // Capped types: the oldest stacks give way to new ones (wiki: "replace the oldest"). Their count and ticks
        // are worked out again from the start after.
        if (isFinite(most)) {
          let over = count(id) - most;
          while (over > 1e-9 && list.len) { const o = list.head; const take = Math.min(list.n[o], over); list.n[o] -= take; list.v[o] = list.tick[o] * list.n[o] * STEP; over -= take; if (list.n[o] <= 1e-12) { list.head++; list.len--; } }
          cntOk[id] = 0;
          if (dot[id]) dot[id].ok = false;
        }
      }
    };
    const dotStep = t => {
      gateOpen = 0;
      // Damage over time this step (ticks spread evenly over each second: expected value).
      for (let k = 0; k < DOT_IDS.length; k++) {
        // (All stacks of a type tick together: nothing they change moves within a step, so one hit is the same.)
        const id = DOT_IDS[k], type = DOT_TYPES[k], l = stacks[id], d = dot[id];
        if (!l) continue;
        if (!d.ok) dotAll(d, l, t);
        let amount = d.amount;
        // (s53) Electricity and Gas stacks that tick together share one fixed 1 (as a share when less than one stack is expected).
        if (d.one && d.live > 0) amount += d.one * Math.min(1, d.live) * STEP;
        if (!amount) continue;
        // Slash bleed: true damage that ignores armour, no weakness (Cinematic ticks, wiki Slash); shields [I] as usual.
        dealt[type] += hit(amount, type, t, id === ID_TOXIN, id === ID_SLASH, id === ID_SLASH);
      }
      if (heat && t >= heat.start + 1) dealt.Heat += hit((heat.rate + (heat.one || 0) * Math.min(heatOn, heat.n || 0)) * STEP, 'Heat', t);
    };
    const snapshot = t => {
      if (Math.round(t / STEP) % Math.round(0.5 / STEP) === 0) {
        const snap = { t: Math.round(t * 100) / 100, health: Math.max(0, health), shield };
        for (let id = 0; id < RULE_TYPES.length; id++) { const n = id === ID_HEAT ? heatOn : id === ID_COLD && t < frozenUntil ? 10 : count(id); if (n) snap[RULE_TYPES[id]] = Math.round(n * 100) / 100; }
        timeline.push(snap);
      }
    };
    let t = 0;
    for (; t < maxT && health > 0; t += STEP) {
      if (stacks[ID_BLAST]) detonateDue(stacks[ID_BLAST], t);
      expire(t);
      if (heat) heatExpire(t);
      if (frozenUntil && t >= frozenUntil) { frozenUntil = 0; const L = stacks[ID_COLD]; added(ID_COLD, L, stackPush(L, FREEZE.left, t + RULES.Cold.duration * durationScale, t, 0, 0, 0, -Infinity), t); }
      // Shots this step.
      let shots = 0;
      if (reloading > 0) { reloading -= STEP; if (reloading <= 0) inMag = mag; }
      else { shots = rate * STEP; if (mag && opts.reload !== false) { if (shots >= inMag && reloadT > 0) { shots = inMag; inMag = 0; reloading = reloadT; } else if (reloadT > 0) inMag -= shots; } }
      if (shots > 0) for (let pi = 0; pi < parts.length; pi++) firePart(parts[pi], lists[pi], shots, t);
      dotStep(t);
      snapshot(t);
    }
    const procsPerSecond = {};
    for (const id of ppsOrder) procsPerSecond[TYPE_NAME[id]] = pps[id] / Math.max(t, STEP);
    const total = Object.values(dealt).reduce((a, b) => a + b, 0);
    return { ttk: health <= 0 ? t : null, seconds: t, dealt, total, procsPerSecond, timeline,
      statusShare: total ? 1 - dealt.direct / total : 0,
      notModelled: ['Blast\'s 10-stack blast on nearby enemies', 'Radiation\'s confusion (no damage to the target itself, except to Liches and the like from their allies)', 'Electricity and Gas spreading to other enemies', 'the mods on Magnetic\'s forced Electricity at shield break (its plain amount is counted)', 'Void\'s pull on projectiles (it deals no damage of its own)', 'enemy armour scaling with Steel Path modifiers beyond level', 'a head\'s doubled critical damage on status ticks (the wiki does not say whether ticks get it)'] };
  }

  // The elements each combined status is made of (wiki Damage), for Primary Debilitate.
  // (normalise, 2026-12-19) Both from engine/damage.js, the one list.
  const COMBINED_OF = PantheonDamage.COMBINED_FROM;
  const RANDOM_TYPES = PantheonDamage.BASIC;
  const api = { simulate, tauStatusChance, tauRow, dotTick, blastBurst, RULES, viralMult, magneticMult, corrosiveStrip, coldCrit, punctureCrit, STEP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonStatus = api;
})(typeof window !== 'undefined' ? window : globalThis);
