// Pantheon engine: ability rules written by hand (M4 step 3, docs/planning/11-curation-plan.md section 1).
// Each entry turns the lines an ability's WARFRAME Wiki page flags (app/data/wiki/abilities.json "flags") into
// rules PantheonAbilities.withRules applies: caps on scaled numbers, combo and stack formulas, the Helminth
// version's own numbers (from the page's Helminth section), and notes for what changes no number.
// Source: each ability's wiki page as read on 2026-11-24 (CC BY-NC-SA). Golden values: tests/js/abilities.tests.js.
// Frames done (owner 2026-11-24, "most-flagged first"): Nidus, Ember, Nova, Helminth, Ash; batch 2: Follie, Qorvex,
// Chroma, Excalibur, Dante, Jade, Atlas; batch 3: Frost, Koumei, Volt, Oberon, Valkyr, Gara, Banshee; batch 4: Kullervo,
// Nyx, Octavia, Trinity, Garuda, Harrow, Revenant, Cyte-09, Ivara; batch 5: Mesa, Nokko, Wukong, Dagath, Mirage, Sevagoth,
// Voruna, Xaku, Narin, Equinox, Oraxia; batch 6: Baruuk, Saryn, Titania, Vauban, Khora, Hildryn, Gyre, Grendel, Citrine,
// Gauss, Rhino, Inaros.
'use strict';

(function (global) {
  const A = global.PantheonAbilities;
  if (!A) return;
  const R = A.RULES;
  const pct = 1 / 100;
  // A number from one of the page's tabs (`sub =`, stats rows carrying `tab`): that tab's row of that field whose label
  // matches (no pattern: the row with no label, such as a tab's plain duration). NaN when the table has no such row, so
  // the real-table test catches a renamed label instead of a silent 0.
  const tabAt = (ctx, tab, field, re) => {
    const s = (ctx.ability.stats || []).find(x => x.tab === tab && x.field === field && (re ? re.test(x.label || '') : !x.label));
    return s ? A.valueAt(s, ctx.rank) : NaN;
  };
  // The high end of a tab's min-max row ("75 - 375 / ..."), NaN when missing.
  const tabMaxAt = (ctx, tab, field, re) => {
    const s = (ctx.ability.stats || []).find(x => x.tab === tab && x.field === field && (re ? re.test(x.label || '') : !x.label));
    return s && Array.isArray(s.maxValues) ? (s.maxValues.length === 4 ? s.maxValues[ctx.rank] : s.maxValues[0]) : NaN;
  };
  // A field's number with no label (Whipclaw's and Strangledome's damage, Roar's bonus), NaN when missing.
  const plainAt = (ctx, field) => {
    const s = (ctx.ability.stats || []).find(x => x.field === field && !x.label && !x.tab);
    return s ? A.valueAt(s, ctx.rank) : NaN;
  };
  // A number from the page's Helminth part (abilities.json `helminth.numbers`, labelled by the words before it), at this
  // rank. NaN when the table has none that matches, so the real-table test catches a renamed label.
  const helmAt = (ctx, re) => {
    const h = ctx.ability.helminth, s = h && (h.numbers || []).find(x => re.test(x.label || ''));
    return s ? A.valueAt(s, ctx.rank) : NaN;
  };

  // ---- Ember --------------------------------------------------------------------------------------------------
  // Fireball: the page's numbers are the first cast's (combo 1x). The game's base is half of them (400 direct / 150
  // area at rank 3); damage = base x (combo multiplier + 1) x Strength. The multiplier steps 1, 2, 4, 8 with each
  // cast in the chain (1.5 s window), and Immolation's heat adds 4 x heat to it (up to 12x at full heat).
  R.Fireball = {
    conditions: [
      { key: 'chain', label: 'Casts before it in the combo', unit: '', min: 0, max: 3, step: 1, default: 0 },
      { key: 'heat', label: 'Immolation heat', unit: '%', min: 0, max: 100, step: 5, default: 0 }
    ],
    rows: ctx => {
      const mult = [1, 2, 4, 8][ctx.cond.chain] + 4 * ctx.cond.heat * pct;
      const direct = ctx.base(/on impact/) / 2, area = ctx.base(/area damage/) / 2;
      return [
        { label: 'Combo multiplier', value: mult, unit: 'x', formula: '[1, 2, 4, 8] by casts before + 4 x heat' },
        { label: 'Direct hit with combo', value: direct * (mult + 1) * ctx.S, unit: '', damageTypes: ['Heat'], formula: direct + ' x (multiplier + 1) x Strength' },
        { label: 'Area with combo', value: area * (mult + 1) * ctx.S, unit: '', damageTypes: ['Heat'], formula: area + ' x (multiplier + 1) x Strength' }
      ];
    },
    notes: ['Recast within the combo window (1.5 s, follows Duration) to climb the chain; the page\'s damage is the first cast with no heat.']
  };
  // Immolation: damage reduction blends from its low end (no heat) to its high end (full heat), each end capped:
  // DR = H x min(90%, high x Strength) + (1 - H) x min(50%, low x Strength). Both caps are reached at 125% Strength.
  R.Immolation = {
    caps: [{ row: /^damage reduction$/, max: [50, 90], note: '50% with no heat, 90% at full heat' }],
    conditions: [{ key: 'heat', label: 'Heat', unit: '%', min: 0, max: 100, step: 5, default: 100 }],
    rows: ctx => {
      const h = ctx.cond.heat * pct, lo = ctx.base(/^damage reduction$/), hi = ctx.baseMax(/^damage reduction$/);
      return [{ label: 'Damage reduction at this heat', value: h * Math.min(90, hi * ctx.S) + (1 - h) * Math.min(50, lo * ctx.S), unit: '%',
        formula: 'heat x min(90%, ' + hi + '% x Strength) + (1 - heat) x min(50%, ' + lo + '% x Strength)' }];
    }
  };
  // Fire Blast: armour removed per cast is capped at 100% (75% for the Helminth version, reached at 100% Strength).
  R['Fire Blast'] = {
    caps: [{ row: /^armor reduction$/, max: 100, helminthMax: 75, note: 'per cast' }],
    helminthNotes: ['Helminth version: armour reduction per cast is capped at 75%; Healing Flame makes no Overguard on other frames.']
  };
  R.Inferno = {
    notes: ['Ring of Fire damage does not stack from several casts, and a new cast does not reset a ring already on an enemy (meteorites still hit).']
  };

  // ---- Nova ---------------------------------------------------------------------------------------------------
  // Null Star: 12 particles x Duration, each 5% x Strength damage reduction, capped at 90% (75% for Helminth).
  // The page's tip: 90% is reached with 150% Strength or 150% Duration (18 particles x 5%).
  R['Null Star'] = {
    conditions: [{ key: 'used', label: 'Particles already launched', unit: '', min: 0, max: 100, step: 1, default: 0 }],
    rows: ctx => {
      const n = Math.floor(ctx.base(/^particles$/) * ctx.D + 1e-9), left = Math.max(0, n - ctx.cond.used);
      const per = ctx.base(/per particle/) * ctx.S, cap = ctx.helminth ? 75 : 90, raw = per * left;
      return [
        { label: 'Particles (12 x Duration, whole)', value: n, unit: '' },
        { label: 'Damage reduction with ' + left + ' particles', value: Math.min(cap, raw), unit: '%', capped: raw > cap ? cap : undefined, uncapped: raw > cap ? raw : undefined,
          formula: 'min(' + cap + '%, ' + ctx.base(/per particle/) + '% x Strength x particles)' }
      ];
    },
    helminthNotes: ['Helminth version: damage reduction caps at 75% instead of 90%.']
  };
  // Wave radius (page): 5 m + 5 m/s x wave duration x Duration (rank 3 at 150%: 5 + 5 x 9 = 50 m). Range does not touch it.
  R['Molecular Prime'] = {
    caps: [{ row: /^slow\/speed-up$/, max: 75, note: 'reached at 150% Strength' }],
    rows: ctx => [{ label: 'Wave radius', value: ctx.base(/^starting wave radius$/) + ctx.base(/^wave speed$/) * ctx.base(/^wave duration$/) * ctx.D, unit: 'm',
      formula: '5 + 5 x wave duration x Duration (Range does not change it)' }],
    notes: [
      'At most 5 waves at a time; another cast removes the oldest.',
      'Does not stack from several Novas.',
      'Kills by the explosions count as the weapon\'s kills for on-kill effects (Merciless, Dexterity, Deadhead arcanes and similar).'
    ]
  };
  R['Antimatter Drop'] = {
    notes: ['The orb absorbs at most 5 hits and 25,000 damage; Melee Combo and Shot Combo bonuses are ignored in what it absorbs.']
  };
  R.Wormhole = { reviewed: true };   // its one flagged line is the description, no rule

  // ---- Nidus --------------------------------------------------------------------------------------------------
  // Mutation stacks (at most 200, 500 with Abundant Mutation) multiply damage by (1 + stacks); the page's formula:
  // Base x (1 + Strength bonuses) x (1 + stacks), decimals rounded down. Ravenous counts stacks after its 3-stack cost.
  const NIDUS = [
    { key: 'stacks', label: 'Mutation stacks', unit: '', min: 0, max: 500, step: 1, default: 0 },
    { key: 'abundant', label: 'Abundant Mutation (1 = equipped)', unit: '', min: 0, max: 1, step: 1, default: 0 }
  ];
  const stacksOf = ctx => Math.min(ctx.cond.stacks, ctx.cond.abundant ? 500 : 200);
  R.Virulence = {
    conditions: NIDUS,
    rows: ctx => {
      const s = stacksOf(ctx), mul = 1 + s;
      return [
        { label: 'Initial hit with ' + s + ' stacks', value: Math.floor(ctx.base(/Initial Hit/) * ctx.S * mul), unit: '', damageTypes: ['Puncture'], formula: 'base x Strength x (1 + stacks), rounded down' },
        { label: 'Lingering field with ' + s + ' stacks', value: Math.floor(ctx.base(/Lingering Field Damage/) * ctx.S * mul), unit: '', damageTypes: ['Viral'], formula: 'base x Strength x (1 + stacks), rounded down' }
      ];
    },
    notes: ['Each enemy struck refunds 10 energy. Damage takes a snapshot of stacks and Strength when cast.']
  };
  R.Ravenous = {
    conditions: NIDUS,
    rows: ctx => {
      const s = Math.max(0, stacksOf(ctx) - 3), mul = 1 + s;
      return [
        { label: 'Stacks counted (after the 3 it costs)', value: s, unit: '' },
        { label: 'Maggot explosion with ' + s + ' stacks', value: Math.floor(ctx.base(/explosion Blast/) * ctx.S * mul), unit: '', damageTypes: ['Blast'], formula: 'base x Strength x (1 + stacks), rounded down' },
        { label: 'Maggot latch with ' + s + ' stacks', value: ctx.base(/Maggot Toxin/) * mul, unit: '', damageTypes: ['Toxin'], formula: 'base x (1 + stacks); Strength not applied' }
      ];
    },
    notes: [
      'Costs 3 Mutation stacks (Efficiency does not change that); counted stacks stop at 197 (497 with Abundant Mutation).',
      'At most 9 Maggots (3 nests of 3). Each Maggot explosion adds 1/5 stack per enemy hit (not the host); a recast makes every Maggot explode.',
      'Healing from two Nidus\' Ravenous stacks.'
    ]
  };
  R['Parasitic Link'] = {
    caps: [{ row: /^damage redirection$/, max: 90, note: 'reached at 180% Strength' }]
  };
  // Larva: Helminth's version grabs in 5.33 / 6 / 6.67 / 8 m (the page's second Range number).
  R.Larva = {
    adjust: (ctx, rows) => {
      const hidx = (ctx.ability.stats || []).findIndex(s => s.field === 'range' && !s.label && Array.isArray(s.values) && s.values.length === 4);
      const h = hidx >= 0 ? rows[hidx] : null;
      const kept = rows.filter((r, i) => i !== hidx && r.label !== 'grab radius for subsumed version');
      if (ctx.helminth && h) { const g = kept.find(r => r.label === 'grab radius'); if (g) Object.assign(g, { base: h.base, value: h.value, note: 'Helminth version' }); }
      return kept;
    },
    notes: ['Each enemy killed while held has a 50% chance to give Nidus 1/5 of a Mutation stack.'],
    helminthNotes: ['Helminth version: grab radius 5.33 / 6 / 6.67 / 8 m.']
  };

  // ---- Helminth -----------------------------------------------------------------------------------------------
  R['Marked For Death'] = {
    caps: [{ row: /^damage$/, max: 150, note: 'reached at 200% Strength' }],
    notes: ['The damage spread never exceeds what the marked target had left (a target with 5 health spreads 5).']
  };
  R['Infested Mobility'] = {
    notes: ['Stacks with other speed abilities (Speed). The sprint bonus adds to other sprint bonuses: Rush at max + this at 130% Strength = 1 + 30% + 60% x 1.3.']
  };
  R['Sickening Pulse'] = {
    notes: [
      'Heat: one stack with the combined damage of all Heat procs, all Heat timers refreshed. Slash and Toxin: one stack with the combined damage of their procs not from this ability.',
      'Electricity, Gas and Tau: ten stacks. Void: timer refreshed only.',
      'New stacks ignore status-duration mods (but take ability and passive ones) and apply faction mods once, Heat excepted; they don\'t count for Arcane Impetus.'
    ]
  };
  // Voracious Metastasis: the total restored follows Strength only; Duration spreads it over a longer time.
  R['Voracious Metastasis'] = {
    rows: ctx => {
      const total = ctx.base(/health restored/) * ctx.S;
      const dur = (ctx.ability.stats || []).find(s => s.field === 'duration');
      const secs = valueOrNull(dur, ctx.rank) * ctx.D;
      return [{ label: 'Health restored per second', value: secs ? total / secs : null, unit: '', formula: 'health x Strength / (duration x Duration)' }];
    },
    notes: ['The total health and energy restored do not follow Duration: more Duration only spreads it over longer.']
  };
  function valueOrNull(s, rank) { return s ? A.valueAt(s, rank) : null; }

  // ---- Ash ----------------------------------------------------------------------------------------------------
  // Blade Storm: each hit's finisher damage is multiplied by the ability combo multiplier (1x-12x); recasting within
  // 5 s adds 20 combo points, as melee combo does.
  R['Blade Storm'] = {
    conditions: [{ key: 'combo', label: 'Combo multiplier', unit: 'x', min: 1, max: 12, step: 1, default: 1 }],
    rows: ctx => [{ label: 'Finisher damage per hit at ' + ctx.cond.combo + 'x combo', value: ctx.base(/Finisher damage/) * ctx.S * ctx.cond.combo, unit: '',
      formula: 'base x Strength x combo multiplier' }],
    notes: [
      'Recast within 5 s to add 20 combo points (it works like melee combo: combo duration and extra-count mods help).',
      'Strength and attack speed are taken when cast; critical and status chance, modded damage and combo update while it runs. Clone attack speed is capped at 1.5x.',
      'Finisher damage bonuses add together, then multiply with other bonuses; finisher vulnerability (Savage Silence, Radiant Finish via Helminth) multiplies on top.'
    ]
  };
  R.Teleport = {
    notes: ['Its finisher bonus adds to Finishing Touch and Covert Lethality and multiplies with finisher vulnerability such as Savage Silence.']
  };
  R.Shuriken = { reviewed: true };   // its one flagged line is the description, no rule

  // ======== Batch 2 (owner 2026-11-24, "next batch"): Follie, Qorvex, Chroma, Excalibur, Dante, Jade, Atlas ========

  // ---- Follie -------------------------------------------------------------------------------------------------
  // Plein Air: armour and shields lose 35-50% x Strength, all of it at 200% (the page).
  R['Plein Air'] = {
    caps: [{ row: /^Defense Reduction$/, max: 100, note: 'all armour and shields, reached at 200% Strength' }],
    notes: ['A dropped enemy splashes Corrosive damage between the page\'s minimum and maximum by fall distance and the enemy\'s health. Enemies immune to crowd control are not lifted but still lose their defences.']
  };
  // Self Portrait: damage reduction starts at 10% and each kill in the pool adds (max - min) / 15, so 15 kills reach the
  // maximum (35-50% x Strength), capped at 90% (75% for Helminth, which also applies no Inkblot).
  R['Self Portrait'] = {
    caps: [{ row: /^maximum damage reduction$/, max: 90, helminthMax: 75, note: 'reached at 180% Strength' }],
    conditions: [{ key: 'kills', label: 'Kills in the ink pool', unit: '', min: 0, max: 100, step: 1, default: 0 }],
    rows: ctx => {
      const cap = ctx.helminth ? 75 : 90, lo = ctx.base(/^starting damage reduction$/), hi = Math.min(cap, ctx.base(/^maximum damage reduction$/) * ctx.S);
      const step = (hi - lo) / 15, dr = Math.min(hi, lo + step * ctx.cond.kills);
      return [{ label: 'Damage reduction after ' + ctx.cond.kills + ' kills', value: dr, unit: '%', formula: lo + '% + kills x (' + Math.round(hi * 100) / 100 + '% - ' + lo + '%) / 15, up to the maximum' }];
    },
    notes: ['Each kill in the pool also adds 3 s (up to the maximum duration) and 0.6 / 0.7 / 0.7 / 0.8 m of radius. A recast moves it and keeps what it has gained.'],
    helminthNotes: ['Helminth version: maximum damage reduction caps at 75% and it applies no Inkblot.']
  };
  R.Shadowgraph = {
    notes: ['The objects it draws deal fixed damage in a fixed range: Strength and Range do not change them. At most 16 layers per Shadowgraph.']
  };

  // ---- Qorvex -------------------------------------------------------------------------------------------------
  R['Containment Wall'] = { notes: ['Its damage vulnerability does not stack on an enemy already debuffed by an earlier cast.'] };
  // Crucible Blast: each chain explosion deals its base damage plus the per-status damage for every Radiation status on
  // the enemy (from his other abilities and from Crucible Blast itself), x Strength (both rows follow Strength).
  R['Crucible Blast'] = {
    conditions: [{ key: 'statuses', label: 'Radiation statuses on the enemy', unit: '', min: 0, max: 10, step: 1, default: 0 }],
    rows: ctx => {
      const b = ctx.base(/base damage per explosion/), e = ctx.base(/extra damage per status/), n = ctx.cond.statuses;
      return [{ label: 'Chain explosion with ' + n + ' Radiation statuses', value: (b + e * n) * ctx.S, unit: '', damageTypes: ['Radiation'], formula: '(' + b + ' + ' + e + ' x statuses) x Strength' }];
    }
  };
  // Disometric Guard: a kill on an enemy with Radiation statuses has 10% per status (up to 100% at 10) to add a stack.
  R['Disometric Guard'] = {
    conditions: [{ key: 'statuses', label: 'Radiation statuses on the enemy killed', unit: '', min: 0, max: 20, step: 1, default: 1 }],
    rows: ctx => [{ label: 'Chance a kill adds a stack', value: Math.min(100, 10 * ctx.cond.statuses), unit: '%', formula: '10% per Radiation status, capped at 100% (10 statuses)' }],
    notes: [
      'Only while Qorvex has at least 1 stack, and only from his own kills and assists.',
      'The cleanse on cast uses no stack. Each guarded Warframe has its own stacks and keeps them out of range; a recast adds the starting stacks up to the maximum.'
    ]
  };

  // ---- Chroma -------------------------------------------------------------------------------------------------
  // Elemental Ward: each element's numbers are the rows of its tab in the table (the page's `sub =` tabs). Health /
  // Shield / Armor bonuses add to their mods: floor(base x (1 + mods + bonus x Strength)).
  R['Elemental Ward'] = {
    conditions: [
      { key: 'element', label: 'Element (1 Heat, 2 Electricity, 3 Toxin, 4 Cold)', unit: '', min: 1, max: 4, step: 1, default: 1 },
      { key: 'base', label: 'The frame\'s base Health / Shields / Armor for that element', unit: '', min: 0, max: 10000, step: 5, default: 370 },
      { key: 'mods', label: 'Mods on that stat (Vitality, Redirection, Steel Fiber)', unit: '%', min: 0, max: 1000, step: 5, default: 100 },
      { key: 'lost', label: 'Electricity: shields and health lost in one hit', unit: '', min: 0, max: 100000, step: 10, default: 100 }
    ],
    rows: ctx => {
      const S = ctx.S, c = ctx.cond, e = c.element, tab = ['Heat', 'Electricity', 'Toxin', 'Cold'][e - 1];
      const v = (field, re) => tabAt(ctx, tab, field, re);
      const stat = name => {
        const b = v('strength', new RegExp('^' + name + ' bonus$'));
        return [
          { label: name + ' bonus', value: b * S, unit: '%', formula: b + '% x Strength' },
          { label: name + ' with the ward', value: Math.floor(c.base * (1 + c.mods * pct + b * pct * S) + 1e-9), unit: '', formula: 'floor(base x (1 + mods + bonus x Strength))' }
        ];
      };
      const aura = v('range', /^aura range$/), dur = v('duration');
      const out = [
        { label: 'Aura range', value: aura * ctx.R, unit: 'm', formula: aura + ' m x Range' },
        { label: 'Duration', value: dur * ctx.D, unit: 's', formula: dur + ' s x Duration' }
      ];
      if (e === 1) out.push(...stat('Health'), { label: 'Heat damage per second (5 m)', value: v('strength', /^Heat damage per second$/) * S, unit: '', damageTypes: ['Heat'], formula: 'x Strength; ' + v('misc', /^Heat status chance$/) + '% status chance' });
      if (e === 2) {
        const mult = v('strength', /damage reflection multiplier/);
        out.push(...stat('Shield'),
          { label: 'Arc discharge damage', value: Math.max(20, c.lost) * mult * S, unit: '', damageTypes: ['Electricity'], formula: 'damage lost (at least 20 gathered) x ' + mult + ' x Strength' },
          { label: 'Arc status chance', value: v('strength', /^Electricity status chance$/) * S, unit: '%', formula: 'x Strength' });
      }
      if (e === 3) out.push(
        { label: 'Chance every 2 s of 5% max health as Toxin', value: Math.min(100, v('strength', /Toxin damage chance/) * S), unit: '%', formula: 'x Strength, capped at 100%' },
        { label: 'Holster damage bonus (3 s)', value: v('strength', /^Holster damage$/) * S, unit: '%', formula: 'x Strength; adds to Serration and Vex Armor\'s Fury' },
        { label: 'Reload speed bonus', value: v('duration', /^Reload Speed bonus$/) * ctx.D, unit: '%', formula: 'x Duration' });
      if (e === 4) {
        const mult = v('strength', /damage reflection multiplier/);
        out.push(...stat('Armor'),
          { label: 'Reflected damage multiplier', value: mult * S, unit: 'x', damageTypes: ['Cold'], formula: mult + 'x x Strength' },
          { label: 'Reflection status chance', value: v('strength', /^Cold status chance$/) * S, unit: '%', formula: 'x Strength' });
      }
      return out;
    },
    notes: ['Auras from two or more Chromas do not stack: only the first applies. The Toxin ward\'s damage cannot stack with itself (one proc at a time).'],
    helminthNotes: ['Helminth version: the element comes from the frame\'s primary emissive colour.']
  };
  // Spectral Scream: the cone grows only with the cube root of Range: length x cbrt(Range) (page: 7.0 m at 34%, 14.1 m at 280%).
  R['Spectral Scream'] = {
    adjust: (ctx, rows) => rows.map(r => {
      if (r.label !== 'cone length' || r.base == null) return r;
      const f = Math.cbrt(Math.max(0, ctx.R));
      return Object.assign(r, { value: r.base * f, factor: f, note: 'length x cube root of Range' });
    }),
    notes: ['The cone\'s length grows only with the cube root of Range.']
  };
  // Vex Armor: Scorn (armour) and Fury (damage) grow per point of shields / health lost or per kill, all x Strength,
  // up to their maxima (also x Strength). They add to the same mods (Steel Fiber, Serration) as additive bonuses.
  R['Vex Armor'] = {
    conditions: [
      { key: 'shields', label: 'Shield points lost', unit: '', min: 0, max: 100000, step: 50, default: 0 },
      { key: 'meleeKills', label: 'Melee kills', unit: '', min: 0, max: 1000, step: 1, default: 0 },
      { key: 'health', label: 'Health points lost', unit: '', min: 0, max: 100000, step: 10, default: 0 },
      { key: 'rangedKills', label: 'Ranged kills', unit: '', min: 0, max: 1000, step: 1, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, S = ctx.S;
      const sMax = ctx.base(/Scorn max/) * S, fMax = ctx.base(/Fury max/) * S;
      const scorn = (ctx.base(/Scorn armor bonus per shield/) * c.shields + ctx.base(/Scorn armor bonus per melee/) * c.meleeKills) * S;
      const fury = (ctx.base(/Fury damage bonus per health/) * c.health + ctx.base(/Fury damage bonus per ranged/) * c.rangedKills) * S;
      return [
        { label: 'Scorn armour bonus', value: Math.min(sMax, scorn), unit: '%', capped: scorn > sMax ? sMax : undefined, uncapped: scorn > sMax ? scorn : undefined, formula: '(per shield point x lost + per melee kill x kills) x Strength, up to max x Strength' },
        { label: 'Fury damage bonus', value: Math.min(fMax, fury), unit: '%', capped: fury > fMax ? fMax : undefined, uncapped: fury > fMax ? fury : undefined, formula: '(per health point x lost + per ranged kill x kills) x Strength, up to max x Strength (weak-spot kills count double)' }
      ];
    },
    notes: ['Scorn and Fury add to armour and base-damage mods (Steel Fiber, Serration) before other multipliers. Several Chromas\' buffs stack together.']
  };

  // ---- Excalibur ----------------------------------------------------------------------------------------------
  // Slash Dash's combo bonus: the page gives 2.75x at 12x combo and 3.0x at 13x (Venka Prime), "25% per combo". The one
  // curve that fits both and never drops under 1x is max(1, 0.25 x (combo - 1)): no gain below 5x, +25% per step above.
  R['Slash Dash'] = {
    conditions: [{ key: 'combo', label: 'Active melee combo multiplier', unit: 'x', min: 1, max: 13, step: 1, default: 12 }],
    rows: ctx => [{ label: 'Combo damage multiplier at ' + ctx.cond.combo + 'x', value: Math.max(1, 0.25 * (ctx.cond.combo - 1)), unit: 'x',
      formula: 'max(1, 0.25 x (combo - 1)): fits the page\'s 2.75x at 12x and 3.0x at 13x; the page gives no figure below 12x' }],
    notes: [
      'Each hit adds 1 to the active melee weapon\'s combo; its damage is Exalted Blade\'s, x the combo multiplier above.',
      'Combo mods (Blood Rush) only count while Exalted Blade is active or through initial-combo mods on Exalted Blade.'
    ],
    helminthNotes: ['If Exalted Blade is replaced by a Helminth ability, Slash Dash loses all its related damage bonuses, its critical chance included.']
  };
  R['Exalted Blade'] = {
    notes: [
      'Energy waves add to the Melee Combo Counter and can trigger Tennokai, but their damage does not grow with combo.',
      'Slam radial damage falls off with distance, cannot crit and ignores combo. The blind on cast still happens if Radial Blind was replaced by Helminth.'
    ]
  };

  // ---- Dante --------------------------------------------------------------------------------------------------
  // Light Verse: each cast adds its Overguard (x Strength) up to the cap (also x Strength); Triumph fills the same pool.
  R['Light Verse'] = {
    conditions: [{ key: 'casts', label: 'Casts', unit: '', min: 1, max: 100, step: 1, default: 1 }],
    rows: ctx => {
      const per = ctx.base(/^Overguard gain$/) * ctx.S, cap = ctx.base(/^Overguard cap$/) * ctx.S, raw = per * ctx.cond.casts;
      return [{ label: 'Overguard after ' + ctx.cond.casts + ' casts', value: Math.min(cap, raw), unit: '', capped: raw > cap ? cap : undefined, uncapped: raw > cap ? raw : undefined, formula: 'gain x Strength x casts, up to the cap x Strength' }];
    },
    notes: ['Light Verse and Final Verse\'s Triumph fill one Overguard pool, each with its own maximum.']
  };
  // Final Verse: each story's numbers are the rows of its tab in the table (the page's `sub =` tabs). Tragedy's tab has
  // no duration of its own; every story lasts the same (Triumph's).
  R['Final Verse'] = {
    conditions: [
      { key: 'story', label: 'Story (1 Triumph, 2 Tragedy, 3 Wordwarden, 4 Pageflight)', unit: '', min: 1, max: 4, step: 1, default: 1 },
      { key: 'dot', label: 'Tragedy: Slash / Heat / Toxin damage still to tick on the enemy', unit: '', min: 0, max: 10000000000, step: 1000, default: 0 }
    ],
    rows: ctx => {
      const S = ctx.S, st = ctx.cond.story, tab = ['Triumph', 'Tragedy', 'Wordwarden', 'Pageflight'][st - 1];
      const v = (field, re, t) => tabAt(ctx, t || tab, field, re);
      const out = [
        { label: 'Story duration', value: v('duration', null, 'Triumph') * ctx.D, unit: 's', formula: 'x Duration' },
        { label: 'Story range', value: v('range') * ctx.R, unit: 'm', formula: 'x Range' }
      ];
      if (st === 1) out.push(
        { label: 'Triumph Overguard on cast', value: v('strength', /^Overguard gain$/) * S, unit: '', formula: 'x Strength' },
        { label: 'Triumph Overguard per kill or assist (over 2 s)', value: v('strength', /^Overguard regen/) * S, unit: '', formula: 'x Strength' },
        { label: 'Triumph Overguard cap', value: v('strength', /^Overguard cap$/) * S, unit: '', formula: 'x Strength (its own cap in the pool it shares with Light Verse)' });
      if (st === 2) {
        const base = v('strength', /base Slash damage/), det = v('strength', /detonation damage multiplier/);
        out.push(Object.assign({ label: 'Tragedy damage', unit: '', damageTypes: ['Slash'], formula: base + ' x Strength + remaining damage over time x ' + det + ' x Strength, up to 1 billion' },
          capped(base * S + ctx.cond.dot * det * S, 1e9)));
      }
      if (st === 3) out.push({ label: 'Wordwarden Noctua damage', value: v('misc', /damage copied/), unit: '%', formula: 'of the original Noctua\'s modded damage (Strength does not change it)' });
      if (st === 4) out.push(
        { label: 'Paragrimm Slash per hit', value: v('strength', /Slash damage per hit/) * S, unit: '', damageTypes: ['Slash'], formula: 'x Strength' },
        { label: 'Status chance vulnerability', value: v('strength', /status chance vulnerability/) * S, unit: '%', formula: 'x Strength' },
        { label: 'Status damage increase', value: v('strength', /status damage increase/) * S, unit: '%', formula: 'x Strength' },
        { label: 'Vulnerability duration', value: v('duration', /status vulnerability duration/) * ctx.D, unit: 's', formula: 'x Duration' });
      return out;
    },
    notes: [
      'Tragedy\'s base damage is listed under Strength in the page\'s box (its text shows no Strength icon); it is taken as following Strength.',
      'Damage is capped at 1 billion. Wordwarden fires at most once every 0.333 s at the enemy its player last hit.',
      'Pageflight\'s status chance vulnerability adds to Dark Verse\'s Slash stacks per hit.'
    ]
  };
  R.Noctua = {
    notes: ['Amalgam Barrel Diffusion on it grants its dodge speed even when Noctua is not out, also when it is replaced by Helminth; it stacks with the same mod on Dante\'s secondary. Wordwarden can still be cast with a Helminth ability over Noctua.']
  };

  // ---- Jade ---------------------------------------------------------------------------------------------------
  R['Glory on High'] = {
    caps: [{ row: /^damage reduction$/, max: 50, note: 'reached at 143% Strength' }],
    notes: ['Light\'s Judgment\'s 1.5x radius applies to the base radius and adds to Range bonuses. Helminth abilities can be cast while in Glory on High.']
  };
  R["Light's Judgment"] = { notes: ['At most 5 wells; a new one removes the oldest.'] };
  // Ophanim Eyes: armour and shields drop by the per-second strip x Strength until gone; slow stacks to its 90% cap.
  R['Ophanim Eyes'] = {
    rows: ctx => {
      const strip = ctx.base(/armor and shield strip/) * ctx.S, slow = ctx.base(/slow per second/);
      return [
        { label: 'Seconds to strip all armour and shields', value: strip > 0 ? 100 / strip : null, unit: 's', formula: '100% / (strip per second x Strength)' },
        { label: 'Seconds to the 90% slow cap', value: slow > 0 ? 90 / slow : null, unit: 's', formula: '90% / slow per second (does not follow Strength)' }
      ];
    },
    notes: ['The slow does not touch enemies with Overguard (the strip and Heat do). Heat status comes once defences are gone.'],
    helminthNotes: ['Helminth version: cannot revive allies from Bleedout.']
  };
  // Symphony of Mercy: Power of The Seven's bonus caps at 150% (600% Strength); the shield delay reduction at -80% (800%).
  R['Symphony of Mercy'] = {
    caps: [
      { row: /^Power of The Seven bonus$/, max: 150, note: 'reached at 600% Strength' },
      { row: /shield recharge delay reduction$/, floor: -80, note: 'reached at 800% Strength' }
    ],
    notes: ['Deathbringer\'s damage adds to Serration-type mods. Spirit of Resilience\'s regeneration adds to the native rate and does nothing during the shield recharge delay.']
  };

  // ---- Atlas --------------------------------------------------------------------------------------------------
  // Landslide: damage x the ability combo multiplier (1-12x); the 2nd punch in a chain costs half, the 3rd a quarter.
  R.Landslide = {
    conditions: [
      { key: 'combo', label: 'Combo multiplier', unit: 'x', min: 1, max: 12, step: 1, default: 1 },
      { key: 'punch', label: 'Punch in the chain', unit: '', min: 1, max: 3, step: 1, default: 1 }
    ],
    rows: ctx => {
      const e = (ctx.ability.stats || []).find(s => s.field === 'energy');
      const cost = e ? A.valueAt(e, ctx.rank) * ctx.m.cost : null;
      return [
        { label: 'Impact damage at ' + ctx.cond.combo + 'x combo', value: ctx.base(/^Impact damage$/) * ctx.S * ctx.cond.combo, unit: '', damageTypes: ['Impact'], formula: 'base x Strength x combo multiplier' },
        { label: 'Energy for punch ' + ctx.cond.punch, value: cost == null ? null : cost * [1, 0.5, 0.25][ctx.cond.punch - 1], unit: '', formula: 'cost x 1, 1/2, 1/4 for punches 1-3' }
      ];
    },
    notes: ['Recast within 5 s (follows combo duration mods) adds 20 combo points; the 2nd and 3rd punches also widen the impact. The third punch knocks down.']
  };
  // Petrify: the petrification lasts its full duration up close, falling linearly to half at the cone's far end.
  R.Petrify = {
    rows: ctx => {
      const d = ctx.ability.stats.find(s => s.field === 'duration');
      return [{ label: 'Duration at the cone\'s far end', value: d ? A.valueAt(d, ctx.rank) * ctx.D * 0.5 : null, unit: 's', formula: 'duration x Duration x 50%' }];
    },
    notes: ['Bosses, capture targets, Overguard and enemies frozen by 10 Cold stacks cannot be petrified, and then take no damage vulnerability. Recasting does not refresh a petrified enemy.'],
    helminthNotes: ['Helminth version: petrified enemies drop no Rubble.']
  };
  R.Rumblers = { notes: ['Their melee kills count as Atlas\' melee kills but add nothing to the Melee Combo Counter.'] };

  // ======== Batch 3 (owner 2026-11-24): Frost, Koumei, Volt, Oberon, Valkyr, Gara, Banshee ========================

  // Ability combo like Blade Storm's: damage x the combo multiplier (1-12x), recast within 5 s adds 20 combo points.
  const comboRule = re => ({
    conditions: [{ key: 'combo', label: 'Combo multiplier', unit: 'x', min: 1, max: 12, step: 1, default: 1 }],
    rows: ctx => [{ label: 'Damage at ' + ctx.cond.combo + 'x combo', value: ctx.base(re) * ctx.S * ctx.cond.combo, unit: '', formula: 'base x Strength x combo multiplier' }],
    notes: ['Recast within 5 s to add 20 combo points; it works like melee combo (combo duration and extra-count mods help).']
  });

  // ---- Frost --------------------------------------------------------------------------------------------------
  R.Avalanche = { notes: ['Casting Speed bonuses speed its cast animation up by at most 50%.'] };
  R.Freeze = { notes: ['A direct hit gives 10 Cold procs (freezing the target); the blast around it gives 6.'] };
  R['Ice Wave'] = {
    caps: [{ row: /^angle$/, max: 60, note: 'the wave\'s angle' }],
    notes: ['Enemies that get 10 Cold stacks from it are frozen in place.']
  };
  // Snow Globe: health = (base + 5 x Frost's armour) x Strength + damage absorbed while invulnerable; globes cast inside
  // one another merge, up to 1,000,000 (page: (3500 + 5 x 315 x 2) x 1.3 = 8,645 with Steel Fiber and Intensify).
  R['Snow Globe'] = {
    conditions: [
      { key: 'armor', label: 'Frost\'s total armour', unit: '', min: 0, max: 100000, step: 10, default: 0 },
      { key: 'absorbed', label: 'Damage absorbed while invulnerable', unit: '', min: 0, max: 1000000, step: 100, default: 0 }
    ],
    rows: ctx => {
      const v = (ctx.base(/^base health$/) + ctx.base(/^armor multiplier$/) * ctx.cond.armor) * ctx.S + ctx.cond.absorbed;
      return [{ label: 'Globe health', value: Math.min(1000000, v), unit: '', capped: v > 1000000 ? 1000000 : undefined, uncapped: v > 1000000 ? v : undefined,
        formula: '(base + 5 x armour) x Strength + absorbed damage, up to 1,000,000' }];
    },
    notes: [
      'Frost\'s armour here is his base armour x (1 + armour mods) plus flat bonuses; his passive adds 50 per enemy with Cold status in Affinity Range.','At most 4 globes; another cast removes the oldest. A globe cast inside another does not count towards the 4 and adds its health to it, up to 1,000,000 combined.']
  };

  // ---- Koumei -------------------------------------------------------------------------------------------------
  R.Bunraku = { reviewed: true };   // its one flagged line is the description
  // Kumihimo: the star's bounce deals its multiplier x Strength x the passive's dice total (1-30); threads are capped at 30.
  R.Kumihimo = {
    caps: [{ row: /^threads formed$/, max: 30, note: 'at most 30 threads active' }],
    conditions: [
      { key: 'dice', label: 'Dice total (Five Fates)', unit: '', min: 1, max: 30, step: 1, default: 15 },
      { key: 'sixes', label: 'Triple sixes (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 }
    ],
    // Triple sixes (page, measured): 2,781.25 x dice total at rank 3 (111.25x the normal bounce); ranks 0-2 unknown.
    rows: ctx => {
      const out = [{ label: 'Star bounce damage at a dice total of ' + ctx.cond.dice, value: ctx.base(/dice roll star bounce/) * ctx.S * ctx.cond.dice, unit: '', formula: 'multiplier x Strength x dice total' }];
      if (ctx.cond.sixes && ctx.rank === 3) out.push({ label: 'Star bounce with triple sixes', value: 2781.25 * ctx.S * ctx.cond.dice, unit: '', formula: '2,781.25 x Strength x dice total (measured on the page; split over all ten elements)' });
      return out;
    },
    notes: ['Triple sixes make the bounce deal 2,781.25 x the dice total at rank 3, split over all ten elements with one status of each; the page measured it and knows no formula, and gives no figure for ranks 0-2.']
  };
  R.Omikuji = {
    notes: ['Decrees: Deadly Momentum grows while moving, up to 50 / 100 / 150%; Corrosive Grit stacks up to 5 for 12 s; Fortified Will\'s bonus is capped at 500%.']
  };
  R.Omamori = { helminthNotes: ['Helminth version: makes 10 to 20 charms and cannot grant invulnerability.'] };

  // ---- Volt ---------------------------------------------------------------------------------------------------
  // Electric Shield: firing through several shields adds their Electricity bonus together; the critical bonus does not stack.
  R['Electric Shield'] = {
    conditions: [{ key: 'shields', label: 'Shields fired through', unit: '', min: 1, max: 6, step: 1, default: 1 }],
    rows: ctx => [{ label: 'Electricity bonus through ' + ctx.cond.shields + ' shields', value: ctx.base(/^Electricity Damage$/) * ctx.cond.shields, unit: '%', damageTypes: ['Electricity'], formula: '50% per shield, added; the critical damage bonus counts once' }]
  };
  R.Shock = { reviewed: true };   // its one flagged line is the description
  // Speed: the movement bonus (75% x Strength) is capped at 150% for allied players, not for Volt himself.
  R.Speed = {
    rows: ctx => {
      const v = ctx.base(/^speed buff$/) * ctx.S;
      return [{ label: 'Movement bonus for allied players', value: Math.min(150, v), unit: '%', capped: v > 150 ? 150 : undefined, uncapped: v > 150 ? v : undefined, formula: 'min(150%, 75% x Strength); Volt himself has no cap' }];
    },
    notes: ['Its movement, attack and reload speed bonuses add to other bonuses of the same kind (e.g. 75% x 1.3 + 60%).']
  };

  // ---- Oberon -------------------------------------------------------------------------------------------------
  R['Hallowed Ground'] = { notes: ['At most 3 at a time.'] };
  // Reckoning: armour strip capped at 100% (167% Strength); Oberon's bonus armour = per enemy hit + per Radiation proc
  // (both x Strength), up to 1000.
  R.Reckoning = {
    caps: [{ row: /^armor reduction$/, max: 100, note: 'all armour, reached at 167% Strength' }],
    conditions: [
      { key: 'enemies', label: 'Enemies hit', unit: '', min: 0, max: 200, step: 1, default: 10 },
      { key: 'procs', label: 'Radiation procs among them', unit: '', min: 0, max: 400, step: 1, default: 0 }
    ],
    rows: ctx => {
      const v = (ctx.base(/bonus armor per enemy/) * ctx.cond.enemies + ctx.base(/bonus armor per Radiation/) * ctx.cond.procs) * ctx.S;
      return [{ label: 'Oberon\'s bonus armour', value: Math.min(1000, v), unit: '', capped: v > 1000 ? 1000 : undefined, uncapped: v > 1000 ? v : undefined, formula: '(per enemy x enemies + per Radiation proc x procs) x Strength, up to 1000' }];
    },
    notes: ['A recast that hits enemies replaces the bonus armour; one that hits none leaves it and its timer as they are.']
  };
  R.Renewal = {
    caps: [
      { row: /^armor buff$/, max: 100, note: 'reached at 200% Strength' },
      { row: /^bleedout slow$/, max: 90, note: 'reached at 200%' }
    ],
    notes: ['Does not stack with other Oberons\' Renewal: only the highest armour buff applies.']
  };
  R.Smite = {
    caps: [
      { row: /^percentage damage$/, max: 75, helminthMax: 50, note: 'main target, reached at 215% Strength' },
      { row: /^AoE percentage damage$/, max: 30, helminthMax: 20, note: 'reached at 300% Strength' }
    ],
    helminthNotes: ['Helminth version: percentage damage capped at 50% (reached at 143%) and the area\'s at 20% (200%).']
  };

  // ---- Valkyr -------------------------------------------------------------------------------------------------
  R.Hysteria = { notes: ['Its speed stacks with Wind Up Speed mods on Valkyr Talons.'] };
  R.Paralysis = {
    caps: [{ row: /^Slow$/, max: 75 }],
    notes: ['Struck enemies are stunned for 3 s, which Duration does not change, open to finishers.']
  };
  // Rip Line: a cast within the combo window (1 s x Duration, never under 0.5 s) deals 2x for half the energy; the
  // next ones 4x for a quarter.
  R['Rip Line'] = {
    conditions: [{ key: 'chain', label: 'Casts before it in the window', unit: '', min: 0, max: 2, step: 1, default: 0 }],
    adjust: (ctx, rows) => rows.map(r => {
      if (r.label !== 'combo window' || r.value == null || r.value >= 0.5) return r;
      return Object.assign(r, { uncapped: r.value, value: 0.5, capped: 0.5, capNote: 'never under 0.5 s' });
    }),
    rows: ctx => {
      const c = ctx.cond.chain, e = (ctx.ability.stats || []).find(s => s.field === 'energy');
      return [
        { label: 'Damage with ' + c + ' casts before', value: ctx.base(/^Slash damag/) * ctx.S * [1, 2, 4][c], unit: '', damageTypes: ['Slash'], formula: 'base x Strength x 1, 2, 4' },
        { label: 'Energy with ' + c + ' casts before', value: e ? A.valueAt(e, ctx.rank) * ctx.m.cost * [1, 0.5, 0.25][c] : null, unit: '', formula: 'cost x 1, 1/2, 1/4' }
      ];
    },
    notes: ['If no cast lands within the window, damage and cost reset.']
  };
  // Warcry: Helminth's version gives less attack speed (9 / 12 / 15 / 30%, read from the page's Helminth part).
  R.Warcry = {
    adjust: (ctx, rows) => {
      if (!ctx.helminth) return rows;
      const h = helmAt(ctx, /attack speed/);
      return rows.map(r => (r.label === 'attack speed buff' ? Object.assign(r, { base: h, value: h * ctx.S, note: 'Helminth version' }) : r));
    },
    notes: ['The armour bonus is a share of the frame\'s base armour, added to other armour bonuses.'],
    helminthNotes: ['Helminth version: attack speed bonus 9 / 12 / 15 / 30%.']
  };

  // ---- Gara ---------------------------------------------------------------------------------------------------
  // Mass Vitrify: wall radius = 2R + 9RD m; each segment's health = (base + 5 x Gara's armour) x Strength, rounded down
  // (page: (1600 + 5 x 320) x 1.3 with maxed Steel Fiber and Intensify).
  R['Mass Vitrify'] = {
    conditions: [{ key: 'armor', label: 'Gara\'s total armour', unit: '', min: 0, max: 10000, step: 10, default: 0 }],
    rows: ctx => [
      { label: 'Maximum wall radius', value: 2 * ctx.R + 9 * ctx.R * ctx.D, unit: 'm', formula: '2 x Range + 9 x Range x Duration' },
      { label: 'Health per ring segment', value: Math.floor((ctx.base(/ring segment base health/) + Math.floor(5 * ctx.cond.armor)) * ctx.S), unit: '', formula: '(base + 5 x armour) x Strength, rounded down' }
    ],
    notes: ['Each crystallized enemy adds to every segment the greater of 10% of its shields and health, or 320 + 500% of Gara\'s armour.']
  };
  R['Shattered Lash'] = comboRule(/^Puncture and Slash damage$/);
  R['Splinter Storm'] = {
    caps: [{ row: /^damage reduction$/, max: 90, note: 'reached at 129% Strength' }],
    notes: ['On defence objectives the damage reduction is capped at 50%.']
  };

  // ---- Banshee ------------------------------------------------------------------------------------------------
  R.Silence = { reviewed: true };   // its flagged line only says Helminth can take it
  // Sonar: each highlighted spot multiplies damage by its multiplier x Strength; several on one body part multiply together.
  R.Sonar = {
    conditions: [{ key: 'nodes', label: 'Highlighted spots on the same body part', unit: '', min: 1, max: 6, step: 1, default: 1 }],
    rows: ctx => {
      const s = (ctx.ability.stats || []).find(x => x.field === 'strength');
      const per = s ? A.valueAt(s, ctx.rank) * ctx.S : null;
      return [{ label: 'Damage multiplier on that body part', value: per == null ? null : Math.pow(per, ctx.cond.nodes), unit: 'x', formula: '(multiplier x Strength) ^ spots, then x the body part\'s own multiplier' }];
    },
    notes: ['It multiplies with the body part\'s own multiplier. Extra hits (Xata\'s Whisper, Toxic Lash) and area damage over time (Electricity, Gas, Blast) get it twice. Sonar on a spot already highlighted only refreshes it.']
  };

  // ======== Batch 4 (owner 2026-11-24): Kullervo, Nyx, Octavia, Trinity, Garuda, Harrow, Revenant, Cyte-09, Ivara ====

  const durOf = ctx => { const d = (ctx.ability.stats || []).find(s => s.field === 'duration' && !s.label) || (ctx.ability.stats || []).find(s => s.field === 'duration'); return d ? A.valueAt(d, ctx.rank) : null; };
  const capped = (v, cap) => (v > cap + 1e-9 ? { value: cap, capped: cap, uncapped: v } : { value: Math.min(cap, v) });

  // ---- Kullervo -----------------------------------------------------------------------------------------------
  // Wrathful Advance: the melee bonus is final critical chance, added flat after mods (25% weapon -> 225% at rank 3).
  // Helminth's version: 25 / 50 / 75 / 100% and a 10 / 11 / 11.5 / 12.5 m target range (hold-cast teleport unchanged).
  R['Wrathful Advance'] = {
    conditions: [{ key: 'crit', label: 'Melee weapon\'s modded critical chance', unit: '%', min: 0, max: 1000, step: 5, default: 25 }],
    adjust: (ctx, rows) => {
      if (!ctx.helminth) return rows;
      return rows.map(r => {
        if (r.label === 'melee final critical chance') { const h = helmAt(ctx, /critical chance/); return Object.assign(r, { base: h, value: h * ctx.S, note: 'Helminth version' }); }
        if (r.label === 'teleport distance') { const h = helmAt(ctx, /^range$/); return Object.assign(r, { base: h, value: h * ctx.R, note: 'Helminth version, targeted cast' }); }
        return r;
      });
    },
    rows: ctx => {
      const b = ctx.helminth ? helmAt(ctx, /critical chance/) : ctx.base(/^melee final critical chance$/);
      return [{ label: 'Melee critical chance with the buff', value: ctx.cond.crit + b * ctx.S, unit: '%', formula: 'weapon\'s modded chance + bonus x Strength (flat, after mods)' }];
    },
    notes: ['The buff counts down from the cast, before the heavy attack winds up. A hold-cast teleport gives no invulnerability.'],
    helminthNotes: ['Helminth version: critical bonus 25 / 50 / 75 / 100% and target range 10 / 11 / 11.5 / 12.5 m; the bonus also reaches Exalted Weapons (Landslide, Slash Dash, Shattered Lash, Whipclaw).']
  };
  // Recompense: 10 daggers, at most 3 per enemy; each strike deals Slash, heals (or gives Overguard at full health, up to
  // 10,000 x Strength) and adds 1 melee combo; each dagger that finds no one drains 20-35 x Strength from Kullervo.
  R.Recompense = {
    conditions: [{ key: 'enemies', label: 'Enemies inside the orbit', unit: '', min: 0, max: 10, step: 1, default: 4 }],
    rows: ctx => {
      const n = Math.min(ctx.base(/^daggers$/), 3 * ctx.cond.enemies), miss = ctx.base(/^daggers$/) - n;
      return [
        { label: 'Daggers that strike', value: n, unit: '', formula: 'min(10, 3 x enemies)' },
        { label: 'Slash damage from them', value: n * ctx.base(/Slash damage per dagger/) * ctx.S, unit: '', damageTypes: ['Slash'], formula: 'strikes x damage x Strength' },
        { label: 'Health or Overguard gained', value: n * ctx.base(/Overguard per dagger/) * ctx.S, unit: '', formula: 'strikes x heal x Strength (Overguard up to 10,000 x Strength)' },
        { label: 'Drained by the ' + miss + ' daggers that return', value: miss * [20, 25, 30, 35][ctx.rank] * ctx.S, unit: '', formula: 'returning daggers x 20 / 25 / 30 / 35 x Strength' },
        { label: 'Melee combo hits', value: n, unit: '', formula: '1 per strike (more with Combo Count Chance)' }
      ];
    },
    notes: ['Combo gain is raised by Combo Count Chance effects (Quickening, True Punishment, Exodia Triumph, Opening Slam). Returning daggers never take Kullervo under 3 health.']
  };
  R['Collective Curse'] = {
    caps: [{ row: /^damage redirection$/, max: 100, note: 'reached at 200% Strength' }],
    notes: ['The spread damage is True damage (health) or shield damage, ignoring armour; Overguard damage, status effects and other ability effects are not spread. Finishers and Mercy are.']
  };
  // Storm of Ukko: the per-second damage comes in 2 ticks, each with a forced Slash status and +1 melee combo.
  R['Storm of Ukko'] = {
    rows: ctx => {
      const d = durOf(ctx);
      return [
        { label: 'Damage per tick', value: ctx.base(/Slash damage per second/) * ctx.S / 2, unit: '', damageTypes: ['Slash'], formula: 'damage per second x Strength / 2 ticks' },
        { label: 'Combo hits from one enemy over the storm', value: d == null ? null : Math.floor(2 * d * ctx.D + 1e-9), unit: '', formula: '2 ticks a second x duration x Duration' }
      ];
    },
    notes: ['Each knife hit adds 1 melee combo, more with Combo Count Chance effects (Quickening, True Punishment, Exodia Triumph, Opening Slam). Only 1 storm at a time.']
  };

  // ---- Nyx ----------------------------------------------------------------------------------------------------
  // Mind Control: damage Nyx deals to the target in its first 4 s becomes sqrt(0.06% x damage) more bonus, added to
  // the innate 750% (page: 10,000 damage -> 750% + 244.9%). Strength does not change it.
  R['Mind Control'] = {
    conditions: [{ key: 'damage', label: 'Damage dealt to the target in the first 4 s', unit: '', min: 0, max: 10000000, step: 1000, default: 0 }],
    rows: ctx => {
      const extraPct = 100 * Math.sqrt(ctx.base(/damage conversion rate/) * pct * ctx.cond.damage);
      return [{ label: 'Target\'s damage bonus', value: ctx.base(/initial damage bonus/) + extraPct, unit: '%', formula: '750% + sqrt(0.06% x damage)' }];
    },
    notes: ['Armour, damage type modifiers and elemental mods are ignored in the converted damage; base damage, faction, multishot, crits, weak spots and earlier damage-over-time procs count. Damage dealt to the target is stored and dealt when it ends.']
  };
  // Psychic Bolts: armour and shield strip capped at 100% (125% Strength), Infested slow at 80% (400%); stolen armour
  // and Overguard (25 / 500 per enemy, x Strength) up to their caps (1000 / 7500, also x Strength).
  R['Psychic Bolts'] = {
    caps: [
      { row: /^defense reduction$/, max: 100, note: 'reached at 125% Strength' },
      { row: /^Infested speed penalty$/, max: 80, note: 'reached at 400% Strength' }
    ],
    conditions: [{ key: 'enemies', label: 'Enemies struck (each only once)', unit: '', min: 0, max: 100, step: 1, default: 6 }],
    rows: ctx => {
      const n = ctx.cond.enemies, S = ctx.S;
      return [
        Object.assign({ label: 'Armour stolen', unit: '', formula: 'min(25 x enemies, 1000) x Strength' }, capped(ctx.base(/^armor steal$/) * n * S, ctx.base(/^armor steal cap$/) * S)),
        { label: 'Shields stolen', value: ctx.base(/^shield steal$/) * n * S, unit: '', formula: '75 x enemies x Strength (can become Overshields)' },
        Object.assign({ label: 'Overguard stolen (from enemies with Overguard)', unit: '', formula: 'min(500 x enemies, 7500) x Strength' }, capped(ctx.base(/^Overguard steal$/) * n * S, ctx.base(/^Overguard steal cap$/) * S))
      ];
    },
    notes: ['An enemy killed under the bolts sends 2 more bolts. Shield buffs added later (Shield Osprey) are not stripped. Each enemy gives its defences only once.']
  };
  // Absorb: blast radius = minimum x Range + sqrt(5 x absorbed) / 50, up to 50 m; weapon bonus = sqrt(0.025% x Strength x
  // absorbed), up to 400% (64,000 at 100%); 1 s of invulnerability per 5,000 absorbed, up to 6 s.
  R.Absorb = {
    conditions: [{ key: 'absorbed', label: 'Damage absorbed', unit: '', min: 0, max: 100000000, step: 1000, default: 20000 }],
    rows: ctx => {
      const d = ctx.cond.absorbed, maxR = ctx.base(/^maximum radius$/), cap = ctx.base(/weapon damage bonus cap/);
      const rad = ctx.base(/^minimum radius$/) * ctx.R + Math.sqrt(5 * d) / 50;
      const buff = 100 * Math.sqrt(ctx.base(/damage converted to weapon/) * pct * ctx.S * d);
      return [
        { label: 'Blast damage', value: Math.max(ctx.base(/minimum Magnetic damage/) * ctx.S, d), unit: '', formula: 'absorbed damage, at least the minimum x Strength (absorbed damage keeps its own types)' },
        Object.assign({ label: 'Blast radius', unit: 'm', formula: 'minimum radius x Range + sqrt(5 x absorbed) / 50, up to 50 m' }, capped(rad, maxR)),
        Object.assign({ label: 'Weapon damage bonus', unit: '%', formula: 'sqrt(0.025% x Strength x absorbed), up to 400%' }, capped(buff, cap)),
        { label: 'Invulnerability after the blast', value: Math.min(ctx.base(/invulnerability duration cap/), Math.floor(d / ctx.base(/invulnerability absorb threshold/))), unit: 's', formula: '1 s per 5,000 absorbed, up to 6 s' }
      ];
    },
    notes: ['The weapon bonus adds to Serration-type mods. The blast falls off to nothing at its edge. With Assimilate the radius formula starts from half the minimum radius.']
  };

  // ---- Octavia ------------------------------------------------------------------------------------------------
  // Resonator: its listed Blast damage is per song loop, split over the beats that have a bass note, then x the number
  // of charmed enemies (page: 125 / 25 beats x 10 enemies = 50 per beat).
  // Charm radius: grows with each enemy charmed from its minimum to its maximum at 10 (both x Range). The page gives no
  // step size; equal steps per enemy are assumed.
  R.Resonator = {
    conditions: [
      { key: 'beats', label: 'Beats with a bass note in the song', unit: '', min: 1, max: 64, step: 1, default: 25 },
      { key: 'charmed', label: 'Enemies charmed', unit: '', min: 1, max: 100, step: 1, default: 10 }
    ],
    rows: ctx => {
      const lo = ctx.base(/^min charm radius$/), hi = ctx.base(/^max charm radius$/), k = Math.min(1, ctx.cond.charmed / ctx.base(/enemies to max out charm radius/));
      return [
        { label: 'Blast damage per beat to each enemy', value: ctx.base(/Blast total damage per song loop/) * ctx.S / ctx.cond.beats * ctx.cond.charmed, unit: '', damageTypes: ['Blast'],
          formula: 'total x Strength / bass beats x charmed enemies' },
        { label: 'Charm radius with ' + ctx.cond.charmed + ' charmed', value: (lo + (hi - lo) * k) * ctx.R, unit: 'm',
          formula: '(minimum + (maximum - minimum) x charmed / 10) x Range; equal steps assumed (the page gives none)' }
      ];
    },
    notes: ['The charm radius keeps its size when charmed enemies die. Damage needs line of sight; the charm does not.']
  };
  // Metronome: Opera's multishot adds to multishot mods (Split Chamber), Forte's melee damage to base-damage mods (Pressure
  // Point). Its tabbed text became readable with the s25 table reader, which flagged these two lines.
  R.Metronome = {
    conditions: [
      { key: 'multishot', label: 'Multishot mods on the gun', unit: '%', min: 0, max: 1000, step: 5, default: 0 },
      { key: 'melee', label: 'Base-damage mods on the melee weapon', unit: '%', min: 0, max: 1000, step: 5, default: 0 }
    ],
    rows: ctx => [
      { label: 'Multishot with Opera', value: 1 + ctx.cond.multishot * pct + ctx.base(/^multishot bonus$/) * pct * ctx.S, unit: 'x', formula: '1 + multishot mods + bonus x Strength' },
      { label: 'Melee base damage with Forte', value: 1 + ctx.cond.melee * pct + ctx.base(/^melee damage bonus$/) * pct * ctx.S, unit: 'x', formula: '1 + base-damage mods + bonus x Strength' }
    ],
    notes: ['Each player syncs their own buffs; a recast resets the sync to 0%.']
  };
  // Mallet (page): each hit on it is stored x (1 + rest beats before the next percussive beat) x the multiplier (x Strength);
  // before each percussive beat the store decays by 1 / (percussive beats in the song), then the whole store is dealt.
  R.Mallet = {
    conditions: [
      { key: 'hit', label: 'Damage of one hit on the Mallet', unit: '', min: 0, max: 10000000, step: 100, default: 1000 },
      { key: 'rests', label: 'Rest beats between the hit and the next percussive beat', unit: '', min: 0, max: 63, step: 1, default: 0 },
      { key: 'beats', label: 'Percussive beats in the song', unit: '', min: 1, max: 64, step: 1, default: 16 },
      { key: 'pulses', label: 'Percussive beats counted', unit: '', min: 1, max: 1000, step: 1, default: 16 }
    ],
    rows: ctx => {
      const c = ctx.cond, stored = c.hit * (1 + c.rests) * ctx.base(/^damage multiplier$/) * ctx.S, keep = 1 - 1 / c.beats;
      return [
        { label: 'Stored from the hit', value: stored, unit: '', formula: 'hit x (1 + rest beats) x multiplier x Strength' },
        { label: 'Its first pulse', value: stored * keep, unit: '', damageTypes: ['Blast'], formula: 'stored x (1 - 1 / percussive beats)' },
        { label: 'Its pulses over ' + c.pulses + ' percussive beats', value: c.beats > 1 ? stored * (c.beats - 1) * (1 - Math.pow(keep, c.pulses)) : 0, unit: '', damageTypes: ['Blast'],
          formula: 'stored x sum of (1 - 1/N)^i; a song with one percussive beat deals nothing' }
      ];
    },
    notes: ['Each pulse hits every enemy in range and line of sight with the whole store. Several notes on one beat count once; only the number of percussive beats matters, not where they are. Over an Amp field its range doubles (its damage does not).']
  };
  // Amp: its damage bonus adds to base-damage mods (Serration, Pressure Point).
  R.Amp = {
    conditions: [{ key: 'mods', label: 'Base-damage mods on the weapon (Serration, Pressure Point)', unit: '%', min: 0, max: 1000, step: 5, default: 0 }],
    rows: ctx => {
      const m = ctx.cond.mods * pct;
      return [
        { label: 'Base damage multiplier in silence', value: 1 + m + ctx.base(/^min damage buff$/) * pct * ctx.S, unit: 'x', formula: '1 + mods + minimum x Strength' },
        { label: 'Base damage multiplier at full sound', value: 1 + m + ctx.base(/^max damage buff$/) * pct * ctx.S, unit: 'x', formula: '1 + mods + maximum x Strength' }
      ];
    },
    notes: ['Where two Amps overlap only the higher one counts. Only 1 Amp at a time.']
  };

  // ---- Trinity ------------------------------------------------------------------------------------------------
  R['Well of Life'] = {
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => (r.label === 'revive cooldown' ? Object.assign(r, { base: 120, value: 120, note: 'Helminth version' }) : r)) : rows),
    notes: ['At most 3 wells; another cast releases the oldest. A boss or VIP well takes up to 20,000 damage instead of dying when it saves an ally. Healing on Defense objects is not capped.'],
    helminthNotes: ['Helminth version: the revive cooldown is 120 s.']
  };
  // Energy Vampire: the pulse interval follows Duration only downwards (never above its listed value), so more Duration
  // gives more pulses and less keeps them (4 at rank 3: 9 s / 2.25 s).
  R['Energy Vampire'] = {
    adjust: (ctx, rows) => rows.map(r => {
      if ((r.label === 'pulse interval' || r.label === 'MAX pulse interval') && r.base != null && r.value > r.base) return Object.assign(r, { uncapped: r.value, value: r.base, capped: r.base, capNote: 'never above its listed value' });
      return r;
    }),
    rows: ctx => {
      const d = ctx.base(/^duration$/) * ctx.D, iv = ctx.base(/^pulse interval$/) * Math.min(1, ctx.D);
      const n = iv > 0 ? Math.floor(d / iv + 1e-9) : null;
      return [
        { label: 'Pulses', value: n, unit: '', formula: 'duration x Duration / interval (the interval never grows)' },
        { label: 'Energy to each Warframe in range', value: n == null ? null : n * ctx.base(/energy restored per pulse/) * ctx.S, unit: '', formula: 'pulses x energy x Strength' }
      ];
    },
    notes: ['Each pulse deals 6.25% x Strength of the target\'s current health, or of 25% of its maximum when that is greater, as True damage (at least 5). If the target dies, the remaining pulses go off at once. Players channelling an ability get no energy.']
  };
  // Link: the number of enemies is rounded down: 3 x Strength at rank 3 (one more per 33.3% Strength).
  R.Link = {
    adjust: (ctx, rows) => rows.map(r => (r.label === 'affected enemies' && r.value != null ? Object.assign(r, { value: Math.floor(r.value + 1e-9), note: 'rounded down' }) : r)),
    notes: ['Every linked enemy takes the full damage Trinity would have taken; status effects she would get are passed on.']
  };
  R.Blessing = {
    caps: [{ row: /^damage reduction$/, max: 75, note: 'reached at 150% Strength' }],
    notes: ['On Defense objects the damage reduction is capped at 50% and the heal is up to 500 health over 5 s. Recasting keeps the damage reduction; it makes no Overshields.']
  };

  // ---- Garuda -------------------------------------------------------------------------------------------------
  // Blood Altar: heals a share of the missing health each second, rounded up.
  R['Blood Altar'] = {
    conditions: [{ key: 'missing', label: 'Missing health', unit: '', min: 0, max: 100000, step: 10, default: 1000 }],
    rows: ctx => [{ label: 'Health restored per second', value: Math.ceil(ctx.cond.missing * ctx.base(/^health per sec$/) * pct * ctx.S - 1e-9), unit: '', formula: 'missing health x share x Strength, rounded up' }],
    notes: ['At most 3 altars; a new one releases the oldest. Damage dealt to the impaled enemy is dealt in full when it is released.']
  };
  // Bloodletting: energy gain (the page's Efficiency line: 18 / 22 / 30 / 40% of maximum energy) / (2 - Efficiency); less
  // when under 50% health.
  R.Bloodletting = {
    conditions: [
      { key: 'maxEnergy', label: 'Garuda\'s maximum energy', unit: '', min: 1, max: 2000, step: 5, default: 300 },
      { key: 'health', label: 'Health before the cast (% of maximum)', unit: '%', min: 0, max: 100, step: 5, default: 100 }
    ],
    rows: ctx => {
      const g = ctx.base(/^energy gain$/), share = (g == null ? NaN : g) / ctx.m.cost * Math.min(1, ctx.cond.health / 50);
      return [
        { label: 'Energy restored (% of maximum)', value: share, unit: '%', formula: 'base / (2 - Efficiency), x health / 50% below half health' },
        { label: 'Energy restored', value: share * pct * ctx.cond.maxEnergy, unit: '', formula: 'share x maximum energy (mods, invigorations and Azure shards included)' }
      ];
    },
    notes: ['Costs 50% of maximum health (never below 2) and cleanses status effects. Rage and Hunter Adrenaline do not turn its health cost into energy.']
  };
  // Seeking Talons: 12 talons + 1 per target, spread as evenly as they can be; the mark's Slash chance caps at 100% (134%).
  // Dread Mirror: the Heart stores (10% of the victim's max health, at least 1000; 20% on an instant kill) + damage the
  // mirror blocks, all x the capture multiplier x Strength; charging adds 100% of the stored value per second.
  R['Dread Mirror'] = {
    conditions: [
      { key: 'health', label: 'Victim\'s maximum health', unit: '', min: 0, max: 100000000, step: 100, default: 1000 },
      { key: 'killed', label: 'Instant kill (1 = at or under 40% health and shields)', unit: '', min: 0, max: 1, step: 1, default: 0 },
      { key: 'blocked', label: 'Damage blocked by the mirror', unit: '', min: 0, max: 100000000, step: 100, default: 0 },
      { key: 'charge', label: 'Seconds charging the Heart', unit: 's', min: 0, max: 60, step: 0.5, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, share = ctx.base(c.killed ? /on instant kill/ : /^health to Heart damage$/) * pct;
      const stored = (share * Math.max(1000, c.health) + c.blocked) * ctx.base(/damage capture multiplier/) * ctx.S;
      const v = stored * (1 + ctx.base(/charge damage per sec/) * pct * c.charge);
      return [
        { label: 'Heart damage stored', value: stored, unit: '', formula: '(share x max(1000, max health) + blocked) x multiplier x Strength' },
        Object.assign({ label: 'Heart explosion after ' + c.charge + ' s of charging', unit: '', damageTypes: ['Impact'], formula: 'stored x (1 + 100% x seconds); before the passive and weapon bonuses' }, capped(v, 4294967295))
      ];
    },
    notes: ['Charging drains 50 energy a second. The explosion takes Garuda\'s passive and Universal Weapon Bonuses (0% crit, 100% status). Mirror contact damage (100 Impact) is absorbed too.']
  };
  R['Seeking Talons'] = {
    caps: [{ row: /^Slash status chance$/, max: 100, note: 'reached at 134% Strength' }],
    conditions: [{ key: 'targets', label: 'Enemies in the ring', unit: '', min: 1, max: 50, step: 1, default: 1 }],
    rows: ctx => {
      const n = ctx.cond.targets, t = ctx.base(/initial projectile count/) + n;
      return [
        { label: 'Talons', value: t, unit: '', formula: '12 + 1 per enemy' },
        { label: 'Hits on each enemy (at least)', value: Math.floor(t / n), unit: '', formula: 'talons / enemies, rounded down (some get one more)' }
      ];
    },
    notes: ['Talons have 0% critical chance and 100% status chance and take Universal Weapon Bonuses. The mark does not add a second Slash on a hit that already procs Slash.']
  };

  // ---- Harrow -------------------------------------------------------------------------------------------------
  R.Condemn = {
    conditions: [{ key: 'enemies', label: 'Enemies chained', unit: '', min: 0, max: 50, step: 1, default: 5 }],
    rows: ctx => [{ label: 'Shields restored', value: ctx.cond.enemies * ctx.base(/shields per enemy/) * ctx.S, unit: '', formula: 'enemies x shields x Strength (can become Overshields)' }],
    notes: ['Only enemies not already chained give shields.'],
    helminthNotes: ['Helminth version: the Tribunal augment does nothing on other frames.']
  };
  // Penance: duration = (4 s + 1.25-1.54 s per 100 shields drained) x Duration, up to 120 s; heal 50% x Strength of them.
  R.Penance = {
    conditions: [{ key: 'shields', label: 'Shields and Overshields sacrificed', unit: '', min: 0, max: 10000, step: 50, default: 1000 }],
    rows: ctx => {
      const s = ctx.cond.shields, d = (ctx.base(/^base time$/) + ctx.base(/bonus per 100 shields/) * s / 100) * ctx.D;
      return [
        Object.assign({ label: 'Duration', unit: 's', formula: '(4 + per-100 bonus x shields / 100) x Duration, up to 120 s' }, capped(d, ctx.base(/^max duration$/))),
        { label: 'Health restored', value: s * ctx.base(/^initial heal$/) * pct * ctx.S, unit: '', formula: 'shields x 50% x Strength' }
      ];
    },
    notes: ['A recast while active adds its duration to the time left but keeps the first cast\'s Strength.']
  };
  // Thurible (page): energy per kill = 1 + [channelled x rate / (2 - Efficiency)] x Strength, x4 on a weak point kill.
  R.Thurible = {
    conditions: [{ key: 'channelled', label: 'Energy channelled', unit: '', min: 0, max: 1000, step: 5, default: 25 }],
    rows: ctx => {
      const e = 1 + ctx.cond.channelled * ctx.base(/energy convert/) * pct / ctx.m.cost * ctx.S;
      return [
        { label: 'Energy per kill', value: e, unit: '', formula: '1 + channelled x rate / (2 - Efficiency) x Strength' },
        { label: 'Energy per weak point kill', value: e * ctx.base(/Weak Point multiplier/), unit: '', formula: 'energy per kill x 4' }
      ];
    }
  };
  // Covenant: Retaliation = (5% + 1.5% per 100 damage prevented) x Strength, x4 on weak points; capped 50% / 200%. It is
  // flat critical chance added after mods.
  R.Covenant = {
    conditions: [{ key: 'prevented', label: 'Damage prevented', unit: '', min: 0, max: 1000000, step: 100, default: 1000 }],
    rows: ctx => {
      const c = (ctx.base(/^base critical chance$/) + ctx.base(/critical chance per 100 damage/) * ctx.cond.prevented / 100) * ctx.S;
      return [
        Object.assign({ label: 'Critical chance on body shots', unit: '%', formula: '(5% + 1.5% per 100 prevented) x Strength, up to 50%' }, capped(c, ctx.base(/bodyshot critical chance cap/))),
        Object.assign({ label: 'Critical chance on weak points', unit: '%', formula: '4 x the above, up to 200%' }, capped(4 * c, ctx.base(/weak point critical chance cap/)))
      ];
    },
    notes: ['Flat critical chance added after mods: 10% base with Point Strike (+150%) and the capped weak-point buff = 10% x 2.5 + 200% = 225%.']
  };

  // ---- Revenant -----------------------------------------------------------------------------------------------
  R.Enthrall = {
    notes: [
      'Hitting thralls does not build or refresh Melee or Sniper Combo (finishers and Relentless Combination Slash procs excepted), nor triggers Galvanized, on-crit, headshot or on-status arcanes.',
      'The pillar\'s damage per second is 937.5 at rank 3 in game (312.5 of each type), not 1,000. Radiation turns a thrall back for its duration.'
    ]
  };
  // Mesmer Skin: charges round up (255% Strength: 15.3 -> 16).
  R['Mesmer Skin'] = {
    adjust: (ctx, rows) => rows.map(r => (r.label === 'number of charges' && r.value != null ? Object.assign(r, { value: Math.ceil(r.value - 1e-9), note: 'rounded up' }) : r)),
    notes: ['Health is never taken below 2 while charges last, so Arcane Escapist can still lose a stack. Status damage and hazards are not reflected and use no charge. A recast discards the remaining charges.']
  };
  R.Reave = { helminthNotes: ['Helminth version: drains and restores 8% (rank 3); the thrall\'s 40% does not apply on other frames.'] };
  R['Danse Macabre'] = {
    notes: [
      'While channelling, Revenant cannot cast Enthrall, Mesmer Skin or a Helminth ability in their place; Reave (or one in its place) can be cast.',
      'Damage taken (including what Mesmer Skin stops) is added flat to each beam and decays by about 22% a second.'
    ]
  };

  // ---- Cyte-09 ------------------------------------------------------------------------------------------------
  // Seek: its weak-point bonus adds to the weak-point multiplier sum (page: (1.25 + 3.5 + 0.75) x 1.5 on a Drahk's head).
  R.Seek = {
    conditions: [
      { key: 'part', label: 'Body part multiplier', unit: 'x', min: 1, max: 10, step: 0.05, default: 1.25 },
      { key: 'other', label: 'Other weak point bonuses (Acuity, Deadhead...)', unit: '%', min: 0, max: 1000, step: 5, default: 0 }
    ],
    rows: ctx => [{ label: 'Weak point multiplier sum', value: ctx.cond.part + ctx.cond.other * pct + ctx.base(/weak point damage/) * pct * ctx.S, unit: 'x',
      formula: 'body part + other bonuses + bonus x Strength (then x the weak point crit bonus)' }],
    notes: ['Allies do not get the weak point bonus. At most 3 antennas.']
  };
  // Evade: weak point kills add 2 s each up to the current-duration cap (30 s x Duration). Helminth: cap 15 s x Duration.
  R.Evade = {
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => (r.label === 'duration cap' ? Object.assign(r, { base: helmAt(ctx, /maximum duration/), value: helmAt(ctx, /maximum duration/) * ctx.D, note: 'Helminth version' }) : r)) : rows),
    rows: ctx => {
      const cap = (ctx.helminth ? helmAt(ctx, /maximum duration/) : ctx.base(/^duration cap$/)) * ctx.D, start = ctx.base(/^invisible duration$/) * ctx.D, add = ctx.base(/^duration extend$/) * ctx.D;
      return [{ label: 'Weak point kills to reach the cap from a fresh cast', value: Math.max(0, Math.ceil((cap - start) / add - 1e-6)), unit: '', formula: '(cap - duration) / 2 s, all x Duration' }];
    },
    notes: ['The cap is on the time left, not the total: invisibility can last as long as weak point kills keep coming. The 60 s cooldown starts at the cast.'],
    helminthNotes: ['Helminth version: the cap is 15 s x Duration (the page says it should stop at 25 s, which the game does not do yet).']
  };
  // Neutralize: Neutralizer's shot is 255 base x the multiplier (x Strength); a weak point hit ricochets up to 4 times,
  // losing 20% each.
  R.Neutralize = {
    // The page: the multiplier "is additive to base damage mods such as Serration", so the shot is 255 x (multiplier x
    // Strength + mods): at no mods 255 x 1.25 = 318.75; with Serration 165%, 255 x 2.9 (not 255 x 1.25 x 2.65).
    conditions: [{ key: 'mods', label: 'Base-damage mods (Serration, Galvanized Aptitude)', unit: '%', min: 0, max: 1000, step: 5, default: 0 }],
    rows: ctx => {
      const m = ctx.base(/^damage multiplier$/) * ctx.S + ctx.cond.mods * pct, shot = 255 * m, loss = ctx.base(/damage loss per ricochet/) * pct, n = ctx.base(/number of ricochets/);
      return [
        { label: 'Shot damage', value: shot, unit: '', damageTypes: ['Puncture', 'Slash', 'Impact'], formula: '255 x (multiplier x Strength + base-damage mods) (85% Puncture, 10% Slash, 5% Impact)' },
        { label: 'Last ricochet\'s damage', value: shot * Math.pow(1 - loss, n), unit: '', formula: 'shot x 0.8 ^ 4' },
        { label: 'Grenade damage', value: 20 * m, unit: '', damageTypes: ['Cold'], formula: '20 x (multiplier x Strength + base-damage mods)' }
      ];
    },
    notes: [
      'Shot: 45% crit, 3x, 10% status, 12 rounds; zoom adds +40 / 60 / 80% critical damage.',
      'Alternate fire: a grenade with 10 Cold stacks and a 5 s field (20 energy, 3 ammo). Weak points of enemies in Blood Altar or Well of Life do not ricochet.'
    ]
  };

  // ---- Ivara --------------------------------------------------------------------------------------------------
  R.Quiver = {
    notes: ['At most 3 Cloak Arrow bubbles and 4 Dashwire ziplines at once; another replaces the oldest. The zipline\'s 100 m does not follow Range.'],
    helminthNotes: ['Helminth version: only Cloak Arrow (tap) and Noise Arrow (hold).']
  };
  // Navigator: the multiplier grows by 25-100% a second divided by Duration (more Duration grows it slower), from 1x up to
  // the maximum x Strength.
  // Drain (page + Ability Efficiency page): (3 + 2 x seconds, growth stops at 23.5 s) x max((200% - Efficiency) / Duration,
  // 25%); 50 a second at the stop with 100% / 100%, 12.5 at the 25% floor (both the page's figures).
  R.Navigator = {
    conditions: [{ key: 'seconds', label: 'Seconds controlled', unit: 's', min: 0, max: 60, step: 0.5, default: 3 }],
    adjust: (ctx, rows) => rows.map(r => (/multiplier growth/.test(r.label) && r.base != null ? Object.assign(r, { value: r.base / ctx.D, factor: 1 / ctx.D, note: 'growth / Duration' }) : r)),
    rows: ctx => {
      const g = ctx.base(/multiplier growth/) / ctx.D, mx = ctx.base(/maximum multiplier/) * ctx.S, t = ctx.cond.seconds, tc = Math.min(t, 23.5);
      const f = ctx.D > 0 ? Math.max(0.25, (2 - ctx.m.efficiency) / ctx.D) : 1;
      const e = (ctx.ability.stats || []).find(s => s.field === 'energy');
      const spent = (3 * tc + tc * tc + (3 + 2 * 23.5) * Math.max(0, t - 23.5)) * f;
      return [
        { label: 'Damage multiplier after ' + t + ' s', value: Math.min(mx, 1 + g * t), unit: 'x', formula: 'min(maximum x Strength, 1 + growth / Duration x seconds)' },
        { label: 'Seconds to the maximum', value: Math.max(0, (mx - 1) / g), unit: 's', formula: '(maximum x Strength - 1) x Duration / growth' },
        { label: 'Energy drain per second after ' + t + ' s', value: (3 + 2 * tc) * f, unit: '', formula: '(3 + 2 x seconds, growth stops at 23.5 s) x max((200% - Efficiency) / Duration, 25%)' },
        { label: 'Energy spent over ' + t + ' s', value: (e ? A.valueAt(e, ctx.rank) * ctx.m.cost : 0) + spent, unit: '', formula: 'cast cost + drain added up over the seconds' }
      ];
    },
    notes: ['Less Duration makes the multiplier grow faster but the drain heavier.']
  };
  // Prowl: the headshot bonus adds to other headshot bonuses (page: 500 x (1 + 0.4 x 1.3)); steal time = time / Duration.
  R.Prowl = {
    caps: [{ row: /^loot chance$/, max: 100 }],
    conditions: [{ key: 'other', label: 'Other headshot bonuses', unit: '%', min: 0, max: 1000, step: 5, default: 0 }],
    adjust: (ctx, rows) => rows.map(r => (r.label === 'steal time' && r.base != null ? Object.assign(r, { value: r.base / ctx.D, factor: 1 / ctx.D, note: 'time / Duration' }) : r)),
    rows: ctx => [{ label: 'Headshot damage multiplier', value: 1 + ctx.cond.other * pct + ctx.base(/headshot bonus/) * pct * ctx.S, unit: 'x', formula: '1 + other headshot bonuses + bonus x Strength' }],
    notes: ['Each enemy can be pickpocketed once; a failed roll tries again. Sprinting, sliding or bullet jumping ends it; alarming weapons break the cloak for a moment.']
  };

  // ======== Batch 5 (owner 2026-11-24): Mesa, Nokko, Wukong, Dagath, Mirage, Sevagoth, Voruna, Xaku, Narin, Equinox, Oraxia ========

  // ---- Mesa ---------------------------------------------------------------------------------------------------
  // Ballistic Battery: each hit stores share x Strength of its damage, at most the per-instance cap, up to the store's cap
  // (all x Strength); the store adds flat to the next shot, after base-damage mods (page: Lanka 300 x 2.65 + 5000).
  R['Ballistic Battery'] = {
    conditions: [
      { key: 'hit', label: 'Damage of one gun hit while active', unit: '', min: 0, max: 10000000, step: 10, default: 100 },
      { key: 'hits', label: 'Hits while active', unit: '', min: 0, max: 100000, step: 1, default: 100 },
      { key: 'weapon', label: 'The shot\'s base damage', unit: '', min: 0, max: 100000, step: 1, default: 300 },
      { key: 'mods', label: 'Base-damage mods on that gun', unit: '%', min: 0, max: 1000, step: 5, default: 165 }
    ],
    rows: ctx => {
      const c = ctx.cond, S = ctx.S;
      const per = Math.min(ctx.base(/max damage per instance/) * S, c.hit * ctx.base(/^damage percentage$/) * pct * S);
      const stored = Math.min(ctx.base(/max stored damage/) * S, per * c.hits);
      return [
        { label: 'Stored per hit', value: per, unit: '', formula: 'min(cap per hit x Strength, hit x share x Strength)' },
        { label: 'Stored after ' + c.hits + ' hits', value: stored, unit: '', formula: 'up to the store\'s cap x Strength' },
        { label: 'Next shot\'s damage', value: c.weapon * (1 + c.mods * pct) + stored, unit: '', formula: 'base x (1 + base-damage mods) + stored (mods do not raise the store)' }
      ];
    },
    notes: ['Multishot, crits, damage over time and syndicate effects all add to the store; it goes into a single projectile of the next shot and takes faction, crit, headshot and status bonuses. Recasting before firing loses it.']
  };
  // Shooting Gallery: its weapon damage bonus adds to base-damage mods (page: Lex 130 x (1 + 2.2 + 0.25 x 1.3) = 458.25).
  R['Shooting Gallery'] = {
    conditions: [{ key: 'mods', label: 'Base-damage mods on the weapon', unit: '%', min: 0, max: 1000, step: 5, default: 0 }],
    rows: ctx => [{ label: 'Base damage multiplier', value: 1 + ctx.cond.mods * pct + ctx.base(/^damage bonus$/) * pct * ctx.S, unit: 'x', formula: '1 + base-damage mods + bonus x Strength' }],
    notes: ['It counts for melee too. In a squad a second copy passes between the other players, each holding it for duration / (players - 1).']
  };
  R['Shatter Shield'] = {
    caps: [{ row: /^damage reduction$/, max: 95, note: 'reached at 119% Strength' }],
    notes: ['Only gunfire is reduced: area and melee damage are not.']
  };
  // Peacemaker (page): 50 x (1 + 150% x min(bursts, 20) / 20) x (1 + innate bonus x Strength + damage mods) x (1 + elemental
  // mods); the focus ring narrows to atan(sqrt(Range) x tan 15°).
  // (2026-12-22) The ramp, one rule for the ability card and the Regulators as a weapon (PantheonAbilities.exaltedWeapon's
  // ramp option): x(1 + the page's "ramp up damage bonus" x min(bursts, 20) / 20), apart from the mods. The owner's field
  // tests (2026-12-21) settled it: x1.075 at the first burst, x2.5 at full (242 to 563 with no mods, 375 to 872 with a
  // maxed Hornet Strike: 2.33 both times).
  const peacemakerRamp = (ability, bursts) => {
    const s = ((ability && ability.stats) || []).find(x => /ramp up damage bonus/i.test(x.label || ''));
    const v = s ? A.valueAt(s, 0) : NaN;
    return Number.isFinite(v) ? 1 + v * pct * Math.min(Math.max(0, Number(bursts) || 0), 20) / 20 : NaN;
  };
  R.Peacemaker = {
    ramp: peacemakerRamp, rampBursts: 20, rampWords: 'its damage ramps up over 20 bursts of firing, up to x2.5 (+150%), apart from the mods',
    fireRateRamp: 'Its fire rate also ramps up while firing (from about 25% to the full rate over 3.5 s, the Peacemaker page); the wiki\'s tables give no numbers for it, so the full rate is shown.',
    conditions: [
      { key: 'burst', label: 'Burst number', unit: '', min: 1, max: 100, step: 1, default: 20 },
      { key: 'mods', label: 'Base-damage mods (Hornet Strike)', unit: '%', min: 0, max: 1000, step: 5, default: 0 },
      { key: 'elemental', label: 'Elemental mods', unit: '%', min: 0, max: 1000, step: 5, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, ramp = peacemakerRamp(ctx.ability, c.burst);
      const fov = Math.atan(Math.sqrt(Math.max(0, ctx.R)) * Math.tan(ctx.base(/minimum FoV/) * Math.PI / 180)) * 180 / Math.PI;
      return [
        { label: 'Damage per shot on burst ' + c.burst, value: ctx.base(/^base damage$/) * ramp * (1 + ctx.base(/base damage bonus/) * pct * ctx.S + c.mods * pct) * (1 + c.elemental * pct), unit: '', damageTypes: ['Impact', 'Puncture', 'Slash'],
          formula: '50 x (1 + 150% x min(bursts, 20) / 20) x (1 + bonus x Strength + mods) x (1 + elemental mods)' },
        { label: 'Narrowest focus ring', value: fov, unit: '°', formula: 'atan(sqrt(Range) x tan 15°)' }
      ];
    },
    notes: ['Strength, mods and arcanes are taken at the cast; Cascadia Flare and Arcane Precision update. Fire rate ramps from 25% to 100% over 3.5 s of firing.']
  };

  // ---- Nokko --------------------------------------------------------------------------------------------------
  R.Stinkbrain = { reviewed: true, notes: ['Sleeping enemies take +100% finisher damage. At most 4 Stinkbrains.'] };
  // Brightbonnet: its Ability Strength bonus is capped at 150% (300% while invigorated); Helminth's version gives 10 / 13 /
  // 17 / 20% and 6.67 / 8 / 8.67 / 10 energy, capped at 100% (200%). The energy is read from the page's Helminth part; the
  // bonus is written here, as that part does not tag it with a stat.
  const BRIGHT_H = { bonus: [10, 13, 17, 20] };
  R.Brightbonnet = {
    conditions: [{ key: 'invigorated', label: 'Invigorated (1 = by Sporespring or Arbucep)', unit: '', min: 0, max: 1, step: 1, default: 0 }],
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => {
      if (r.label === 'bonus') return Object.assign(r, { base: BRIGHT_H.bonus[ctx.rank], value: BRIGHT_H.bonus[ctx.rank] * ctx.S, note: 'Helminth version' });
      if (r.label === 'Energy restore') return Object.assign(r, { base: helmAt(ctx, /energy restore/), value: helmAt(ctx, /energy restore/) * ctx.S, note: 'Helminth version' });
      return r;
    }) : rows),
    rows: ctx => {
      const capRow = ctx.stat(/Ability Strength bonus caps/), caps = capRow && capRow.values ? capRow.values : [150, 300];
      const cap = (ctx.helminth ? 100 : caps[0]) * (ctx.cond.invigorated ? 2 : 1);
      const b = (ctx.helminth ? BRIGHT_H.bonus[ctx.rank] : ctx.base(/^bonus$/)) * ctx.S;
      return [Object.assign({ label: 'Ability Strength bonus to allies', unit: '%', formula: 'bonus x Strength, up to ' + cap + '%' }, capped(b, cap))];
    },
    notes: ['Allies keep the strongest Brightbonnet bonus that reached them. The bonus does not raise later Brightbonnets\' bonus, only their energy. At most 2.'],
    helminthNotes: ['Helminth version: 10 / 13 / 17 / 20% Strength and 6.67 / 8 / 8.67 / 10 energy, capped at 100% (200% invigorated by Arbucep).']
  };
  // Sporespring (page): bounce n deals base x Strength x 1.5^n; critical chance 75% + 25% a bounce, critical damage 2x.
  R.Sporespring = {
    conditions: [{ key: 'bounce', label: 'Bounce', unit: '', min: 0, max: 10, step: 1, default: 0 }],
    rows: ctx => {
      const n = ctx.cond.bounce, hit = ctx.base(/^Toxin damage$/) * ctx.S * Math.pow(ctx.base(/Bounce Damage Multiplier/), n);
      return [
        { label: 'Hit on bounce ' + n, value: hit, unit: '', damageTypes: ['Toxin'], formula: 'base x Strength x 1.5 ^ bounce' },
        { label: 'Critical chance on bounce ' + n, value: ctx.base(/Initial Critical Chance/) + ctx.base(/Flat Critical Chance per Bounce/) * n, unit: '%', formula: '75% + 25% a bounce (over 100% gives orange crits)' },
        { label: 'Critical hit on bounce ' + n, value: hit * ctx.base(/^Critical Damage$/), unit: '', damageTypes: ['Toxin'], formula: 'hit x 2' }
      ];
    },
    notes: ['It is not raised by Arcane Avenger, Puncture or Cold procs, Nourish or universal weapon bonuses; Arcane Crepuscular and ability-damage shards do count. At most 3.']
  };

  // ---- Wukong -------------------------------------------------------------------------------------------------
  R['Celestial Twin'] = { notes: ['The twin uses only a stance\'s default combo and none of the Galvanized kill bonuses; it deals 0.5x damage, 3x on the target Wukong marks. Its kills are ability kills.'] };
  R['Cloud Walker'] = {
    conditions: [{ key: 'meters', label: 'Meters travelled', unit: 'm', min: 0, max: 500, step: 1, default: 20 }],
    rows: ctx => [{ label: 'Health restored over ' + ctx.cond.meters + ' m', value: ctx.base(/health \/ meter/) * ctx.S * ctx.cond.meters, unit: '% of max', formula: 'per meter x Strength x meters' }],
    notes: ['Its +300% movement speed adds to other movement bonuses (Dispatch Overdrive, Molt) but not to Sprint Speed.']
  };
  // Defy: the spin deals 500 + absorbed x multiplier x Strength; the armour bonus is absorbed x armour multiplier x Strength,
  // at least 100 and at most 1500 (Helminth 750). The page's "stored amount" is taken as the damage absorbed.
  R.Defy = {
    conditions: [{ key: 'absorbed', label: 'Damage absorbed while taunting', unit: '', min: 0, max: 10000000, step: 100, default: 1000 }],
    rows: ctx => {
      const a = ctx.cond.absorbed, cap = ctx.helminth ? 750 : ctx.base(/armor bonus cap/);
      const armor = Math.max(ctx.base(/min\. armor bonus/), a * ctx.base(/armor multiplier/) * ctx.S);
      return [
        { label: 'Spin damage', value: ctx.base(/minimum damage/) + a * ctx.base(/^damage multiplier$/) * ctx.S, unit: '', damageTypes: ['Impact'], formula: '500 + absorbed x multiplier x Strength' },
        Object.assign({ label: 'Armour bonus', unit: '', formula: 'absorbed x armour multiplier x Strength, from 100 up to ' + cap }, capped(armor, cap))
      ];
    },
    notes: ['The page multiplies "the stored amount" for the armour; Pantheon reads that as the damage absorbed. A recast removes the armour bonus.'],
    helminthNotes: ['Helminth version: the armour bonus is capped at 750.']
  };
  // Primal Fury: the Iron Staff gains 0.5 m of range per combo level above 1x, +5.5 m at 12x.
  R['Primal Fury'] = {
    conditions: [{ key: 'combo', label: 'Combo multiplier', unit: 'x', min: 1, max: 12, step: 1, default: 12 }],
    rows: ctx => [{ label: 'Staff range at ' + ctx.cond.combo + 'x combo', value: 3.5 + ctx.base(/range increase per combo/) * (ctx.cond.combo - 1), unit: 'm', formula: '3.5 m + 0.5 m x (combo - 1)' }]
  };

  // ---- Dagath -------------------------------------------------------------------------------------------------
  // Wyrd Scythes: slow capped at 95% (Helminth: 15 / 18 / 22 / 26%, capped at 71%, from the page's Helminth part).
  R['Wyrd Scythes'] = {
    caps: [{ row: /^slow$/, max: 95, helminthMax: 71, note: 'reached at 272% Strength' }],
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => (r.label === 'slow' ? Object.assign(r, { base: helmAt(ctx, /^slow$/), value: Math.min(71, helmAt(ctx, /^slow$/) * ctx.S), note: 'Helminth version' }) : r)) : rows),
    notes: ['Each sickle applies Viral, so later sickles in the spin hit harder against health.'],
    helminthNotes: ['Helminth version: slow 15 / 18 / 22 / 26%, capped at 71%.']
  };
  // Doom: Phantom Wrath stores 35% x Strength of each of Dagath's hits on the doomed foe (at most 100%) and deals it as True.
  R.Doom = {
    caps: [{ row: /Phantom Wrath damage stored/, max: 100, note: 'reached at 286% Strength' }],
    conditions: [{ key: 'dealt', label: 'Damage Dagath deals to the foe in 2 s', unit: '', min: 0, max: 100000000, step: 100, default: 10000 }],
    rows: ctx => [{ label: 'Phantom Wrath True damage', value: ctx.cond.dealt * Math.min(100, ctx.base(/Phantom Wrath damage stored/) * ctx.S) * pct, unit: '', formula: 'damage dealt (after its damage reduction) x min(100%, 35% x Strength); then x Viral' }],
    notes: ['It strikes after 2 s or as soon as it would kill. Doom can take kills from her weapons, so their arcanes and Galvanized mods may not trigger.']
  };
  // Grave Spirit: its critical damage bonus adds to critical damage mods (Vital Sense); double against Doomed foes.
  R['Grave Spirit'] = {
    conditions: [
      { key: 'crit', label: 'Weapon\'s base critical multiplier', unit: 'x', min: 1, max: 10, step: 0.1, default: 2 },
      { key: 'mods', label: 'Critical damage mods', unit: '%', min: 0, max: 1000, step: 5, default: 120 }
    ],
    rows: ctx => {
      const c = ctx.cond;
      return [
        { label: 'Critical multiplier', value: c.crit * (1 + c.mods * pct + ctx.base(/^critical damage bonus$/) * pct * ctx.S), unit: 'x', formula: 'base x (1 + mods + bonus x Strength)' },
        { label: 'Critical multiplier against Doomed foes', value: c.crit * (1 + c.mods * pct + ctx.base(/Doom critical damage bonus/) * pct * ctx.S), unit: 'x', formula: 'base x (1 + mods + Doom bonus x Strength)' }
      ];
    }
  };

  // ---- Mirage -------------------------------------------------------------------------------------------------
  // Hall of Mirrors: only 1 / 1 / 2 / 2 holograms fire guns, each at 5 / 20 / 22.5 / 40% x Strength of the gun's damage; all
  // fight in melee at 5 / 10 / 15 / 20% x Strength. Critical and status chance fall by the same share below 100%. The
  // shares and counts are the table's "5%×1 / 10%×2" rows (values and `times`).
  const timesAt = (ctx, re) => { const s = ctx.stat(re); return s && Array.isArray(s.times) && s.times.length === 4 ? s.times[ctx.rank] : NaN; };
  R['Hall of Mirrors'] = {
    rows: ctx => {
      const gun = ctx.base(/^ranged weapon damage$/) * ctx.S, firing = timesAt(ctx, /^ranged weapon damage$/);
      const meleeShare = ctx.base(/^melee weapon damage$/), melee = meleeShare * ctx.S, n = ctx.base(/^holograms$/);
      return [
        { label: 'Gun damage per firing hologram', value: gun, unit: '%', formula: 'share x Strength (only ' + firing + ' fire)' },
        { label: 'Gun damage of all holograms', value: gun * firing, unit: '%', formula: 'per hologram x ' + firing },
        { label: 'Melee damage of all holograms', value: melee * n, unit: '%', formula: meleeShare + '% x Strength x ' + n + ' holograms' },
        { label: 'Their gun critical and status chance', value: Math.min(100, gun), unit: '% of yours', formula: 'falls with the share, unless it reaches 100%' }
      ];
    },
    notes: ['Holograms get no melee combo, arcane or Galvanized stacks (Melee Retaliation and Doughty excepted) and no ability-damage shard bonuses. Their kills are ability kills.']
  };
  // Eclipse: Lunar damage reduction capped at 90% (Helminth 75%); Solar damage multiplies most other bonuses (page: 250 x
  // (1 + Serration) x (1 + Eclipse x 1.3)). Helminth's Solar bonus is 2 / 9 / 15 / 30% (the page's Helminth part).
  R.Eclipse = {
    caps: [{ row: /^damage reduction$/, max: 90, helminthMax: 75 }],
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => (r.label === 'weapon and melee damage bonus' ? Object.assign(r, { base: helmAt(ctx, /damage bonus/), value: helmAt(ctx, /damage bonus/) * ctx.S, note: 'Helminth version' }) : r)) : rows),
    rows: ctx => {
      const b = ctx.helminth ? helmAt(ctx, /damage bonus/) : ctx.base(/weapon and melee damage bonus/);
      return [{ label: 'Solar Eclipse damage multiplier', value: 1 + b * pct * ctx.S, unit: 'x', formula: '1 + bonus x Strength, multiplying other bonuses (additive only with Condition Overload-type bonuses)' }];
    },
    notes: ['Companions and holograms get Solar Eclipse only with Total Eclipse. It applies twice to Exodia Contagion and glaive explosions.'],
    helminthNotes: ['Helminth version: damage reduction capped at 75% and Solar bonus 2 / 9 / 15 / 30%.']
  };

  R['Sleight of Hand'] = {
    notes: [
      'Trapped Laser Barriers hit enemies with Electricity every 0.5 s (chain ticks of 12) and give Warframes 5 energy per pass, up to 50 per barrier per cast. Trapped Explosive Barrels deal 2x radial damage; containers, barrels and caches blind for 10 s.',
      'The jewel\'s explosion falls off with distance and procs no status; pickup explosions fall off fully over their radius.'
    ]
  };

  // ---- Sevagoth -----------------------------------------------------------------------------------------------
  // Sow: full damage out to half its range, then falling linearly to 25% at the edge.
  R.Sow = {
    conditions: [{ key: 'distance', label: 'Distance from Sevagoth (% of range)', unit: '%', min: 0, max: 100, step: 5, default: 0 }],
    rows: ctx => {
      const d = ctx.cond.distance * pct, f = 1 - 0.75 * Math.max(0, Math.min(1, (d - 0.5) / 0.5)), dur = durOf(ctx);
      return [
        { label: 'Falloff at that distance', value: f, unit: 'x', formula: '1 to half range, then down to 0.25 at the edge' },
        { label: 'True damage over the seed', value: ctx.base(/True damage per second/) * ctx.S * f * dur * ctx.D, unit: '', formula: 'per second x Strength x falloff x duration x Duration' }
      ];
    },
    notes: ['A recast only replaces a seed if its duration is longer than the time left, whatever its Strength.']
  };
  // Gloom: slow capped at 95%; it drains 0.75 energy per enemy in range a second, counting at most 10 enemies, x the
  // channelled factor max((200% - Efficiency) / Duration, 25%).
  R.Gloom = {
    caps: [{ row: /^slow$/, max: 95, note: 'reached at 272% Strength' }],
    conditions: [{ key: 'enemies', label: 'Enemies in range', unit: '', min: 0, max: 100, step: 1, default: 10 }],
    rows: ctx => {
      const f = ctx.D > 0 ? Math.max(0.25, (2 - ctx.m.efficiency) / ctx.D) : 1;
      return [{ label: 'Energy drain per second', value: 0.75 * Math.min(10, ctx.cond.enemies) * f, unit: '', formula: '0.75 x min(enemies, 10) x max((200% - Efficiency) / Duration, 25%)' }];
    },
    notes: ['The slow is fixed at the cast\'s Strength. Overguard enemies, Eidolons and some bosses are not slowed, but lifesteal still works on them.'],
    helminthNotes: ['On Lavos it costs no energy, lasts 12 s x Duration and then cools down for 10 s.']
  };
  R['Exalted Shadow'] = {
    notes: [
      'Helminth Invigorations on Sevagoth reach the Shadow and Shadow Claws (both count as exalted); fire-rate and reload ones do nothing there.',
      'The page\'s text gives Shadow Claws 100 / 125 / 200 / 250 base damage while its box gives 100 / 150 / 200 / 250; Pantheon shows the box.'
    ]
  };

  // ---- Voruna -------------------------------------------------------------------------------------------------
  R['Fangs of Raksh'] = { notes: ['Only the first target spreads its 5 random statuses (10 stacks each) on death, and only those still running; damage-over-time ones spread at the average damage they dealt on it.'] };
  // Lycath's Hunt: each kill of an enemy with 5+ statuses adds time, up to 60 s left; Helminth's orbs drop at 50%.
  R["Lycath's Hunt"] = {
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => (/orb drop chance/.test(r.label) ? Object.assign(r, { base: 50, value: 50, note: 'Helminth version' }) : r)) : rows),
    rows: ctx => {
      const start = ctx.base(/^duration$/) * ctx.D, add = ctx.base(/extra time per conditional kill/) * ctx.D, cap = ctx.base(/^duration cap$/);
      return [{ label: 'Kills to reach 60 s from a fresh cast', value: Math.max(0, Math.ceil((cap - start) / add - 1e-6)), unit: '', formula: '(60 - duration x Duration) / (extra time x Duration)' }];
    },
    notes: ['The guard passive\'s +100% heavy attack efficiency only shows past the game\'s 90% hard cap with a riven that lowers it.'],
    helminthNotes: ['Helminth version: orbs drop at 50% and the passive is not available.']
  };
  // Ulfrun's Descent (page): a lunge deals base x Strength x [1.5 + 0.1 x kills (to +0.45) + Shroud's critical bonus] x [1 +
  // 200% x kills (to +900%)] x 2 on a target with a status (this is a critical hit); its Slash status then deals 6 x 35% of that.
  R["Ulfrun's Descent"] = {
    conditions: [
      { key: 'kills', label: 'Direct lunge kills so far', unit: '', min: 0, max: 5, step: 1, default: 0 },
      { key: 'shroud', label: 'Shroud of Dynar\'s critical damage bonus (after Strength)', unit: 'x', min: 0, max: 20, step: 0.1, default: 0 },
      { key: 'status', label: 'Target has a status effect (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 1 }
    ],
    rows: ctx => {
      const c = ctx.cond, k = c.kills;
      const cm = ctx.base(/^critical damage multiplier$/) + Math.min(0.45, ctx.base(/critical damage multiplier bonus on kill/) * k) + c.shroud;
      const dm = 1 + Math.min(9, ctx.base(/^damage bonus on kill$/) * pct * k);
      const crit = ctx.base(/Slash damage on target/) * ctx.S * cm * dm * (c.status ? 1 + ctx.base(/bonus damage from status effect/) * pct : 1);
      return [
        { label: 'Critical chance', value: ctx.base(/^critical chance$/) + Math.min(22.5, ctx.base(/critical chance bonus on kill/) * k), unit: '%', formula: '20% + 5% per kill, up to 42.5%' },
        { label: 'Critical lunge damage', value: crit, unit: '', damageTypes: ['Slash'], formula: 'base x Strength x critical multiplier x (1 + 200% x kills, to +900%) x 2 with a status' },
        { label: 'Its Slash status over 6 s', value: 6 * 0.35 * crit, unit: '', formula: '6 x 35% of the hit' }
      ];
    },
    notes: ['It is not a melee weapon: melee mods, Steel Charge, Warcry, Naramon and melee shards do not count; ability-damage shards and Arcane Crepuscular do. Area damage per second is not raised by kills.']
  };

  // ---- Xaku ---------------------------------------------------------------------------------------------------
  R["Xata's Whisper"] = {
    notes: ['Its Void extra hit adds no melee or sniper combo. It takes base, elemental, critical and faction mods, and counts faction and body-part bonuses twice.'],
    helminthNotes: ['On Chroma, Cyte-09, Mirage, Octavia, Oraxia, Rhino, Temple and Uriel it can only replace Vex Armor, Resupply, Eclipse, Amp, Silken Stride, Roar, Ripper\'s Wail and Demonium.']
  };
  // Grasp of Lohk (page): each replica shot deals base x Strength x the level of the enemy it came from; the number of
  // weapons is the base x Range rounded down.
  R['Grasp of Lohk'] = {
    conditions: [{ key: 'level', label: 'Level of the disarmed enemy', unit: '', min: 1, max: 9999, step: 1, default: 100 }],
    adjust: (ctx, rows) => rows.map(r => (r.label === 'max targets' && r.value != null ? Object.assign(r, { value: Math.floor(r.value + 1e-9), note: 'rounded down' }) : r)),
    rows: ctx => [{ label: 'Void damage per replica shot', value: ctx.base(/Void scaling damage/) * ctx.S * ctx.cond.level, unit: '', damageTypes: ['Void'], formula: 'base x Strength x enemy level (fixed at the cast)' }]
  };
  // The Lost: Deny = base x Strength x (Grasp of Lohk replicas + 1) x 1.5 against The Vast Untime's vulnerability (page:
  // 4000 x 1.3 x 7 x 1.5); Gaze strips all shields and armour at 200% Strength.
  R['The Lost'] = {
    caps: [{ row: /^defense reduction$/, max: 100, note: 'reached at 200% Strength' }],
    conditions: [
      { key: 'replicas', label: 'Grasp of Lohk replicas', unit: '', min: 0, max: 20, step: 1, default: 0 },
      { key: 'untime', label: 'Target under The Vast Untime (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 }
    ],
    rows: ctx => [{ label: 'Deny Void damage', value: tabAt(ctx, 'Deny', 'strength', /^Void damage$/) * ctx.S * (ctx.cond.replicas + 1) * (ctx.cond.untime ? 1.5 : 1), unit: '', damageTypes: ['Void'],
      formula: 'base x Strength x (replicas + 1) x 1.5 under The Vast Untime' }],
    notes: ['Gaze auras do not stack with each other but do with other strips. The page\'s text tags Gaze\'s aura radius with Duration while its box lists it under Range; Pantheon follows the text.']
  };
  R['The Vast Untime'] = { caps: [{ row: /^slow$/, max: 95, note: 'reached at 380% Strength' }] };

  // ---- Narin --------------------------------------------------------------------------------------------------
  R.Naraemagi = {
    conditions: [{ key: 'stacks', label: 'Cold statuses absorbed', unit: '', min: 0, max: 1000, step: 1, default: 20 }],
    rows: ctx => [{ label: 'Shields (or Overguard) gained', value: ctx.cond.stacks * ctx.base(/Shields Restored or Overguard/) * ctx.S, unit: '', formula: 'statuses x per status x Strength; Overguard only once shields are full, up to its cap x Strength' }],
    notes: ['It needs at least one Cold-afflicted enemy in range and makes no Overshields.']
  };
  // Hakchum: inside the storm Cold damage is multiplied by 1 + vulnerability x Strength, the storm's own included.
  R.Hakchum = {
    rows: ctx => {
      const v = 1 + ctx.base(/Cold Damage Vulnerability/) * pct * ctx.S;
      return [
        { label: 'Cold damage multiplier in the storm', value: v, unit: 'x', formula: '1 + vulnerability x Strength (uncombined Cold only)' },
        { label: 'Storm damage per second on an enemy inside', value: ctx.base(/Cold Damage per second/) * ctx.S * v, unit: '', damageTypes: ['Cold'], formula: '100 x Strength x the multiplier' }
      ];
    },
    notes: ['Only 1 storm. Blast, Magnetic and Viral are not raised. Sangodae\'s bonus counts only if active when cast.']
  };
  // Nurinarim: each slash first strips per-Cold-status x Strength of shields and armour; a slash at a marked target deals
  // 2x (and doubles explosions); a frozen enemy (10 Cold) is hit twice and explodes. Unmarked slashes cost 0.4 s x Duration.
  R.Nurinarim = {
    conditions: [
      { key: 'cold', label: 'Cold statuses on the enemy', unit: '', min: 0, max: 10, step: 1, default: 10 },
      { key: 'marked', label: 'Slash fired at a marked target (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 1 },
      { key: 'unmarked', label: 'Unmarked slashes fired', unit: '', min: 0, max: 50, step: 1, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, m = c.marked ? 2 : 1, frozen = c.cold >= 10;
      const slash = ctx.base(/Cold Icy Slash Damage/) * ctx.S * m * (frozen ? 2 : 1);
      return [
        { label: 'Shields and armour removed by the slash', value: Math.min(100, c.cold * ctx.base(/Shield and Armor Reduction per Cold/) * ctx.S), unit: '%', formula: 'Cold statuses x per status x Strength' },
        { label: 'Slash damage to that enemy', value: slash, unit: '', damageTypes: ['Cold'], formula: 'base x Strength x 2 if marked x 2 if frozen (hit twice)' },
        { label: 'Explosion of a frozen enemy', value: frozen ? ctx.base(/Cold Explosion Damage/) * ctx.S * m : 0, unit: '', damageTypes: ['Cold'], formula: 'base x Strength x 2 if marked; none unless frozen' },
        { label: 'Sword dance duration', value: (ctx.base(/Maximum Duration/) - 0.4 * c.unmarked) * ctx.D, unit: 's', formula: '(20 - 0.4 x unmarked slashes) x Duration' }
      ];
    },
    notes: ['Enemies held at 4 statuses (bosses, Overguard) cannot freeze, so no double hit or explosion; the strip still works on them. Explosions strip using each enemy\'s own Cold count.']
  };

  // ---- Equinox ------------------------------------------------------------------------------------------------
  // Pacify & Provoke (page): Pacify's inner ring reduces enemy damage by 1 - base / Strength (61.5% at rank 3 and 130%),
  // outer rings 83.33 / 66.67 / 50% of that; Provoke adds bonus x Strength (up to 50%) to Strength.
  R['Pacify & Provoke'] = {
    conditions: [
      { key: 'ring', label: 'Pacify ring (1 inner - 4 outer)', unit: '', min: 1, max: 4, step: 1, default: 1 },
      { key: 'augment', label: 'Peaceful Provocation (1 = equipped)', unit: '', min: 0, max: 1, step: 1, default: 0 }
    ],
    rows: ctx => {
      const base = tabAt(ctx, 'Pacify', 'strength', /^damage reduction$/) * pct, dr = Math.max(0, 1 - base / ctx.S) * 100;
      const share = [1, 5 / 6, 4 / 6, 3 / 6][ctx.cond.ring - 1], prov = tabAt(ctx, 'Provoke', 'strength', /Ability Strength bonus/) * ctx.S;
      return [
        { label: 'Pacify damage reduction in ring ' + ctx.cond.ring, value: dr * share, unit: '%', formula: '(1 - base / Strength) x ' + Math.round(share * 10000) / 100 + '%' },
        Object.assign({ label: 'Provoke Strength bonus', unit: '%', formula: 'bonus x Strength' + (ctx.cond.augment ? '' : ', up to 50%') }, ctx.cond.augment ? { value: prov } : capped(prov, 50))
      ];
    },
    notes: ['Pacify drains 1.5 / 1.25 / 1 / 0.5 energy per enemy a second, with no enemy limit; Provoke costs 5 / 4.33 / 3.66 / 3 more per ability cast in it. Provoke adds to Strength mods for abilities cast in it; several Provokes do not stack.']
  };
  // Rest & Rage: Rage's vulnerability multiplies the damage the enemy takes (page: 250 x (1 + 0.5 x 1.3)).
  R['Rest & Rage'] = {
    rows: ctx => [{ label: 'Damage multiplier on enraged enemies', value: 1 + tabAt(ctx, 'Rage', 'strength', /damage vulnerability/) * pct * ctx.S, unit: 'x', formula: '1 + vulnerability x Strength' }],
    notes: ['Rest wakes enemies at the health share listed; Rest and Rage can overlap on one enemy.'],
    helminthNotes: ['Helminth version: Rest or Rage follows the frame\'s primary emissive colour.']
  };
  // Mend & Maim: Maim's burst = accumulated x (1 - distance / radius) per enemy; Mend splits its store between Equinox and allies.
  R['Mend & Maim'] = {
    conditions: [
      { key: 'stored', label: 'Hitpoints or damage stored', unit: '', min: 0, max: 100000000, step: 100, default: 10000 },
      { key: 'distance', label: 'Maim: enemy distance (% of radius)', unit: '%', min: 0, max: 100, step: 5, default: 0 },
      { key: 'allies', label: 'Mend: allies in range besides Equinox', unit: '', min: 0, max: 10, step: 1, default: 0 }
    ],
    rows: ctx => [
      { label: 'Maim burst on that enemy', value: ctx.cond.stored * (1 - ctx.cond.distance * pct), unit: '', damageTypes: ['Slash'], formula: 'stored x (1 - distance / radius), before its damage reduction' },
      { label: 'Mend hitpoints per player', value: ctx.cond.stored / (1 + ctx.cond.allies), unit: '', formula: 'stored / (Equinox + allies), health first' }
    ],
    notes: ['On Defense objects Mend restores up to 500 shields over 5 s and does not stack with similar effects. It drains 3.5 energy a second (channelled).']
  };

  // ---- Oraxia -------------------------------------------------------------------------------------------------
  R['Webbed Embrace'] = {
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => (r.label === 'Radius' ? Object.assign(r, { base: helmAt(ctx, /^range$/), value: helmAt(ctx, /^range$/) * ctx.R, note: 'Helminth version' }) : r)) : rows),
    notes: ['At most 3 webs. Nullifiers do not remove a web but protect the enemies inside their bubble.'],
    helminthNotes: ['Helminth version: radius 6.67 m.']
  };
  // Widow's Brood (page): a Scuttler hit deals 50 x [1 + 0.015 x (level - 1)^1.55], level at least 30 (188.6).
  R["Widow's Brood"] = {
    conditions: [{ key: 'level', label: 'Level of the enemy the Scuttler hatched from', unit: '', min: 1, max: 9999, step: 1, default: 30 }],
    rows: ctx => {
      const L = Math.max(30, ctx.cond.level);
      return [{ label: 'Scuttler hit', value: ctx.base(/Toxin damage Scuttler damage/) * (1 + 0.015 * Math.pow(L - 1, 1.55)), unit: '', damageTypes: ['Toxin'], formula: '50 x [1 + 0.015 x (level - 1)^1.55], level at least 30' }];
    },
    notes: ['Scuttlers hatch from marked enemies killed by anything but the darts, at most 10, with a forced Impact status; their statuses last 6 s longer. They count as summons.']
  };
  // Silken Stride (page): health = (base x (1 + health mods) + flat bonuses) x (1 + (multiplier - 1) x Strength) (the
  // page's formula is rank 3's 2x: x (1 + Strength)); explosion radius capped at 10 m.
  R['Silken Stride'] = {
    caps: [{ row: /^Explosion Radius$/, max: 10, note: 'reached at 200% Range' }],
    conditions: [
      { key: 'base', label: 'Oraxia\'s base health', unit: '', min: 0, max: 10000, step: 5, default: 675 },
      { key: 'mods', label: 'Health mods', unit: '%', min: 0, max: 1000, step: 5, default: 440 },
      { key: 'flat', label: 'Flat health bonuses', unit: '', min: 0, max: 10000, step: 10, default: 0 }
    ],
    rows: ctx => [{ label: 'Health in Silken Stride', value: (ctx.cond.base * (1 + ctx.cond.mods * pct) + ctx.cond.flat) * (1 + (ctx.base(/^Health Bonus$/) - 1) * ctx.S), unit: '',
      formula: '(base x (1 + mods) + flat) x (1 + (multiplier - 1) x Strength)' }],
    notes: ['Strength is taken at the cast. The Toxin extra hit overrides Resupply\'s and Demonium\'s element bonus; melee is unavailable while active.']
  };

  // ======== Batch 6 (owner 2026-11-24): Baruuk, Saryn, Titania, Vauban, Khora, Hildryn, Gyre, Grendel, Citrine, Gauss, Rhino, Inaros ========

  // Volt's Discharge became flagged when the table reader stopped ending a box at a <math> formula (batch 6).
  R.Discharge = { notes: ['It cannot be recast during the pulse, and a recast neither refreshes nor stacks the effect on enemies already affected.'] };

  // ---- Baruuk -------------------------------------------------------------------------------------------------
  // Desolate Hands: 10% damage reduction per orbiting dagger, never over 90% (9 daggers); allies carry up to 50% of the
  // modded number. The page does not say how a dagger count like 8 x 1.3 = 10.4 is rounded: taken as rounded down.
  R['Desolate Hands'] = {
    conditions: [{ key: 'used', label: 'Daggers already launched', unit: '', min: 0, max: 50, step: 1, default: 0 }],
    rows: ctx => {
      const n = Math.floor(ctx.base(/^number of charges$/) * ctx.S + 1e-9), left = Math.max(0, n - ctx.cond.used);
      const per = ctx.base(/damage reduction per dagger/), cap = ctx.base(/^damage reduction cap$/), ally = Math.floor(n * ctx.base(/dagger cap per ally/) * pct + 1e-9);
      return [
        { label: 'Daggers (charges x Strength, rounded down)', value: n, unit: '' },
        Object.assign({ label: 'Damage reduction with ' + left + ' daggers', unit: '%', formula: per + '% a dagger, up to ' + cap + '%' }, capped(per * left, cap)),
        { label: 'Daggers an ally can carry', value: ally, unit: '', formula: '50% of the modded number' },
        Object.assign({ label: 'Damage reduction of an ally at full daggers', unit: '%', formula: per + '% a dagger, up to ' + cap + '% (50% on Defense objects)' }, capped(per * ally, cap))
      ];
    },
    notes: ['On Defense objects the damage reduction is capped at 50%, though they may carry more than 5 daggers. A recast restores the daggers to full.']
  };
  // Serene Storm (page's Desert Wind tab): wall and slide strikes 3x, aerial 2x, slam 250 within 8 m (all x Strength);
  // ground finishers 1600% and prompted finishers 6400% of a modified normal attack.
  R['Serene Storm'] = {
    caps: [{ row: /^damage reduction$/, max: 40, note: 'reached at 160% Strength' }],
    rows: ctx => {
      const hit = ctx.base(/^Impact damage$/) * ctx.S;
      return [
        { label: 'Normal attack', value: hit, unit: '', damageTypes: ['Impact'], formula: 'base x Strength (35% crit, 2x, 15% status)' },
        { label: 'Wall and slide attack', value: 3 * hit, unit: '', damageTypes: ['Impact'], formula: '3 x normal' },
        { label: 'Aerial attack', value: 2 * hit, unit: '', damageTypes: ['Impact'], formula: '2 x normal' },
        { label: 'Slam within 8 m', value: 250 * ctx.S, unit: '', damageTypes: ['Impact'], formula: '250 x Strength (falls off, no crit, no combo)' },
        { label: 'Ground finisher', value: 16 * hit, unit: '', formula: '1600% of a normal attack (before mods)' },
        { label: 'Prompted finisher', value: 64 * hit, unit: '', damageTypes: ['True'], formula: '6400% of a normal attack (before mods), True' }
      ];
    },
    notes: [
      'Damage reduction counts only while the Desert Wind is the active weapon. Attacks and wind waves add to the Melee Combo Counter (waves trigger Tennokai); slam radial damage does not.',
      'Hits that knock down, lift, ragdoll or stagger disarm the enemy for good. Wind waves travel 20 m, punch through and deflect projectiles.'
    ]
  };
  // Elude: the evasion angle follows Range; 200% Range dodges all around (360°).
  R.Elude = { caps: [{ row: /^evasion angle$/, max: 360, note: 'all around, reached at 200% Range' }] };

  // ---- Saryn --------------------------------------------------------------------------------------------------
  // Spores (page's Growth and Decay tabs): damage per second = (initial + growth x min(infected, 7) x seconds) x Strength,
  // hard-capped at 100,000. The reset decay is 20% - 10% x (Strength - 100%), at least 5%; the decay every half second
  // falls with Duration, at least 5% (reached at 200%): taken as 10% / Duration, the form that fits that figure.
  R.Spores = {
    caps: [{ row: /^Corrosive status chance$/, max: 100, note: 'reached at 200% Strength' }],
    conditions: [
      { key: 'seconds', label: 'Seconds the outbreak has grown', unit: 's', min: 0, max: 3600, step: 1, default: 30 },
      { key: 'infected', label: 'Infected enemies', unit: '', min: 0, max: 100, step: 1, default: 7 },
      { key: 'spores', label: 'Spores on one enemy', unit: '', min: 1, max: 12, step: 1, default: 3 }
    ],
    adjust: (ctx, rows) => rows.map(r => {
      if (r.label === 'reset decay') return Object.assign(r, { value: Math.max(5, 20 - 10 * (ctx.S - 1)), note: 'falls with Strength' });
      if (r.label === 'damage decay rate') return Object.assign(r, { value: ctx.D > 0 ? Math.max(5, 10 / ctx.D) : 10, note: 'falls with Duration' });
      return r;
    }),
    rows: ctx => {
      const c = ctx.cond, n = Math.min(c.infected, ctx.base(/damage growth enemy cap/));
      const dps = (ctx.base(/^initial damage$/) + ctx.base(/damage growth per enemy/) * n * c.seconds) * ctx.S;
      const one = Math.min(100000, dps);
      return [
        Object.assign({ label: 'Damage per second per spore after ' + c.seconds + ' s', unit: '', damageTypes: ['Corrosive'], formula: '(initial + growth x min(infected, 7) x seconds) x Strength, up to 100,000' }, capped(dps, 100000)),
        { label: 'Damage per second on an enemy with ' + c.spores + ' spores', value: one * c.spores, unit: '', damageTypes: ['Corrosive'], formula: 'per spore x spores' },
        { label: 'Under Miasma', value: one * c.spores * ctx.base(/miasma damage multiplier/), unit: '', damageTypes: ['Corrosive'], formula: 'x 4' }
      ];
    },
    notes: [
      'Each recast while active takes the reset decay off the current damage and costs half energy; up to 12 spores on an enemy by recasting, 3 by spreading. Strength and Range are taken from the first cast until the Spores icon disappears.',
      'Spores burst by melee add to the Melee Combo Counter.'
    ]
  };
  // Molt: the decoy has 400 shields + health x Strength, plus whatever it absorbs while invulnerable.
  R.Molt = {
    conditions: [{ key: 'absorbed', label: 'Damage absorbed while invulnerable', unit: '', min: 0, max: 10000000, step: 100, default: 0 }],
    rows: ctx => [{ label: 'Decoy hitpoints', value: ctx.base(/decoy shields/) + ctx.base(/^health$/) * ctx.S + ctx.cond.absorbed, unit: '', formula: '400 shields + health x Strength + absorbed' }],
    notes: ['At most 1 Molt; a recast detonates the old one. Its explosion falls off with distance and does not pass through cover.']
  };
  // Toxic Lash: an extra Toxin hit of share x Strength of each hit (the melee share for melee), with a forced Toxin status
  // that ticks for half of it (page: 200 x 0.3 x 1.3 = 78, ticks of 39); an enemy with Spores takes the extra hit twice.
  R['Toxic Lash'] = {
    conditions: [
      { key: 'hit', label: 'Damage of one hit (as the sheet shows it)', unit: '', min: 0, max: 10000000, step: 10, default: 200 },
      { key: 'melee', label: 'Melee hit (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 },
      { key: 'spored', label: 'Target has Spores (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, share = c.melee ? ctx.base(/added melee damage/) : ctx.base(/added gun damage/), x = c.hit * share * pct * ctx.S;
      return [
        { label: 'Extra Toxin hit', value: x * (c.spored ? 2 : 1), unit: '', damageTypes: ['Toxin'], formula: 'hit x share x Strength' + (c.spored ? ', twice on a spored enemy' : '') },
        { label: 'Its Toxin status per tick', value: x * 0.5, unit: '', damageTypes: ['Toxin'], formula: 'half the extra hit, before Toxin and Elementalist mods' }
      ];
    },
    notes: [
      'Every multishot pellet gets its own extra hit with a forced Toxin status, so shotguns stack many. It does not combine with weapon elements.',
      'Faction mods multiply the extra hit once more and its ticks a third time; Elementalist mods and the Emerald shard\'s Toxin bonus add together on the status.'
    ]
  };
  R.Miasma = {
    rows: ctx => {
      const d = ctx.base(/^Viral damage$/) * ctx.S, secs = valueOrNull((ctx.ability.stats || []).find(s => s.field === 'duration' && !s.label), ctx.rank) * ctx.D;
      return [
        { label: 'Damage over the cast', value: d * secs, unit: '', damageTypes: ['Viral'], formula: 'per second x Strength x duration x Duration' },
        { label: 'Damage per second on a spored enemy', value: d * ctx.base(/Spores damage multiplier/), unit: '', damageTypes: ['Viral'], formula: 'x 4' }
      ];
    },
    notes: ['It does not stun enemies still affected by an earlier cast, but refreshes the sickness. Spored enemies dying while sickened spread their Spores.']
  };

  // ---- Titania ------------------------------------------------------------------------------------------------
  R.Spellbind = { reviewed: true, notes: ['Status immunity also stops knockdowns and stagger, including the crash of Razorwing into walls.'] };
  R.Tribute = { notes: ['Each Tribute buff picked up adds one Razorfly in Razorwing (4 more at most, 10 in all); they stay while Titania remains in Razorwing. Full Moon raises Razorfly and companion damage by 75% and their health and armour by 50%.'] };
  // Razorwing: 6 Razorflies + 1 a Tribute buff (up to 4 more); Full Moon adds 75% to their damage. That 75% is Tribute's
  // row, not Razorwing's, so it is written here (Tribute's page and Razorwing's agree on it).
  const FULL_MOON = 75;
  R.Razorwing = {
    conditions: [
      { key: 'tributes', label: 'Tribute buffs picked up', unit: '', min: 0, max: 4, step: 1, default: 0 },
      { key: 'moon', label: 'Full Moon active (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 }
    ],
    rows: ctx => [
      { label: 'Razorflies', value: ctx.base(/^razorfly drones$/) + Math.min(ctx.base(/max extra razorflies/), ctx.cond.tributes), unit: '', formula: '6 + Tribute buffs, up to 10' },
      { label: 'Razorfly hit', value: ctx.base(/^drone damage$/) * ctx.S * (ctx.cond.moon ? 1 + FULL_MOON * pct : 1), unit: '', damageTypes: ['Impact', 'Puncture', 'Slash'], formula: 'base x Strength' + (ctx.cond.moon ? ' x 1.75 (Full Moon)' : '') }
    ],
    notes: [
      'Dex Pixia and Diwata take Strength on their base damage, so it multiplies with weapon damage mods. Razorflies are summons (Summoner\'s Wrath, Arcane Camisado\'s Strength but not its speed) and make their targets take +100% damage.',
      'Abilities Helminth gives Titania can be cast in Razorwing.'
    ]
  };

  // ---- Vauban -------------------------------------------------------------------------------------------------
  // Minelayer (page): a flechette nail deals base x Strength x ceil(enemy level / 10) (300 x 1.3 x 11 at level 101); the
  // Vector-Overdrive Pad gives 1 + 25% x Strength weapon damage (multiplying) and 25% x Strength movement (adding). The page
  // gives three nail numbers (200 / 250 / 300): Pantheon takes them as ranks 0-2 and keeps the last for rank 3.
  R.Minelayer = {
    conditions: [{ key: 'level', label: 'Enemy level', unit: '', min: 1, max: 9999, step: 1, default: 100 }],
    rows: ctx => {
      const s = (ctx.ability.stats || []).find(x => x.tab === 'Tether-Flechette Orb' && /Puncture damage per nail/.test(x.label || ''));
      const nail = s && Array.isArray(s.values) ? s.values[Math.min(ctx.rank, s.values.length - 1)] : NaN;
      return [
        { label: 'Flechette nail at that level', value: nail * ctx.S * Math.max(1, Math.ceil(ctx.cond.level / 10 - 1e-9)), unit: '', damageTypes: ['Puncture'], formula: 'base x Strength x ceil(level / 10)' },
        { label: 'Pad weapon damage multiplier', value: 1 + tabAt(ctx, 'Vector-Overdrive Pad', 'strength', /weapon damage bonus/) * pct * ctx.S, unit: 'x', formula: '1 + 25% x Strength, multiplying other bonuses' },
        { label: 'Pad movement speed bonus', value: tabAt(ctx, 'Vector-Overdrive Pad', 'strength', /movement speed buff/) * ctx.S, unit: '%', formula: '25% x Strength, adding to other movement bonuses' }
      ];
    },
    notes: ['Nails take universal weapon bonuses (Vauban\'s passive, the pad) and can hit weak points. At most 4 orbs and 4 pads; a fifth replaces the oldest of its kind.']
  };
  // Bastille: Vauban and allies inside gain 4 armour every 0.2 s per enemy held (x Strength, 2x for armoured enemies), up to
  // 1,500; armoured enemies lose a share of their armour each second; the vortex deals 12.5 Magnetic every 0.25 s.
  R.Bastille = {
    conditions: [
      { key: 'enemies', label: 'Unarmoured enemies held', unit: '', min: 0, max: 50, step: 1, default: 0 },
      { key: 'armored', label: 'Armoured enemies held', unit: '', min: 0, max: 50, step: 1, default: 3 },
      { key: 'seconds', label: 'Seconds inside', unit: 's', min: 0, max: 600, step: 1, default: 5 }
    ],
    rows: ctx => {
      const c = ctx.cond, cap = ctx.base(/^armor bonus cap$/), rate = ctx.base(/bastille armor buff rate/) * ctx.S * (c.enemies + ctx.base(/armor buff rate from armored/) * c.armored);
      const strip = ctx.base(/armor removal per second/) * ctx.S;
      return [
        Object.assign({ label: 'Armour bonus after ' + c.seconds + ' s', unit: '', formula: '20 x Strength a second per enemy (2x armoured), up to ' + cap }, capped(rate * c.seconds, cap)),
        { label: 'Seconds to the armour cap', value: rate > 0 ? cap / rate : null, unit: 's' },
        { label: 'Enemy armour removed after ' + c.seconds + ' s', value: Math.min(100, strip * c.seconds), unit: '%', formula: 'per second x Strength x seconds, up to 100%' },
        { label: 'Seconds to strip all armour', value: strip > 0 ? 100 / strip : null, unit: 's' },
        { label: 'Vortex damage per second', value: ctx.base(/Magnetic damage per second in vortex/) * ctx.S, unit: '', damageTypes: ['Magnetic'], formula: '12.5 every 0.25 s x Strength' }
      ];
    },
    notes: ['At most 4 Bastilles and 4 Vortexes; a fifth replaces the oldest of its kind. The armour bonus lasts while inside and 10 s x Duration after leaving. Held enemies take 25% more from Vauban\'s weapons and abilities.']
  };
  // Photon Strike (page): Blast x Strength x (1 + passive 25% on incapacitated enemies) x ceil(level / 10), x2 on Overguard
  // (2,500 x 1.3 x 1.25 x 11 at level 101).
  R['Photon Strike'] = {
    conditions: [
      { key: 'level', label: 'Enemy level', unit: '', min: 1, max: 9999, step: 1, default: 100 },
      { key: 'held', label: 'Enemy incapacitated (Vauban\'s passive, 1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 1 }
    ],
    rows: ctx => {
      const d = ctx.base(/Blast damage on explosion/) * ctx.S * (ctx.cond.held ? 1.25 : 1) * Math.max(1, Math.ceil(ctx.cond.level / 10 - 1e-9));
      return [
        { label: 'Explosion at that level', value: d, unit: '', damageTypes: ['Blast'], formula: 'base x Strength x passive x ceil(level / 10)' },
        { label: 'Against Overguard', value: d * ctx.base(/damage to Overguard/), unit: '', damageTypes: ['Blast'], formula: 'x 2' }
      ];
    }
  };

  // ---- Khora --------------------------------------------------------------------------------------------------
  // Whipclaw: a melee strike of base x (Strength + Accumulating Whipclaw) x combo multiplier (1-12x), 2x on Ensnared enemies;
  // in a Strangledome the other captives take 50%. Its explosion radius stops at 10 m (200% Range).
  R.Whipclaw = {
    caps: [{ row: /^explosion radius$/, max: 10, note: 'reached at 200% Range; melee range mods go past it' }],
    conditions: [
      { key: 'combo', label: 'Combo multiplier', unit: 'x', min: 1, max: 12, step: 1, default: 1 },
      { key: 'accumulating', label: 'Accumulating Whipclaw bonus', unit: '%', min: 0, max: 1000, step: 5, default: 0 },
      { key: 'ensnared', label: 'Target Ensnared (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, hit = plainAt(ctx, 'strength') * (ctx.S + c.accumulating * pct) * c.combo * (c.ensnared ? ctx.base(/Ensnare damage multiplier/) : 1);
      return [
        { label: 'Hit at ' + c.combo + 'x combo', value: hit, unit: '', damageTypes: ['Impact', 'Puncture', 'Slash'], formula: 'base x (Strength + Accumulating) x combo' + (c.ensnared ? ' x 2 Ensnared' : '') + ', before melee mods' },
        { label: 'Other captives of the same Strangledome', value: hit * ctx.base(/Strangledome damage distribution/) * pct, unit: '', formula: '50% of the hit' }
      ];
    },
    notes: ['Recast within 5 s to add 20 combo points (combo duration, extra-count chance, Initial Combo and Power Spike help). Melee mods and arcanes apply; 25% crit, 2x, 25% status.']
  };
  // Venari: the movement bonus is (multiplier - 1) x Strength (5 / 10 / 12.5 / 15% at 100%); the table multiplies the whole
  // multiplier, so the rule shows 1 + (multiplier - 1) x Strength.
  R.Venari = {
    adjust: (ctx, rows) => rows.map(r => (r.label === 'movement speed multiplier' && r.base != null ? Object.assign(r, { value: 1 + (r.base - 1) * ctx.S, note: '1 + bonus x Strength' }) : r)),
    rows: ctx => [{ label: 'Snare damage (5 hits)', value: ctx.base(/^snare damage$/) * ctx.S * ctx.base(/hits per snare/), unit: '', damageTypes: ['Slash'], formula: '350 x Strength x 5, before companion mods; 1.5x on Ensnared' }],
    notes: ['Fetch on Venari does not stack with Vacuum or Fetch on a companion. Ensnared enemies take 150% from Venari.']
  };
  // Strangledome: captives take base x Strength a second and +100% damage, which its own damage gets too.
  R.Strangledome = {
    rows: ctx => [{ label: 'Damage per second on a captive', value: plainAt(ctx, 'strength') * ctx.S * ctx.base(/damage vulnerability, non-Whipclaw/) * pct, unit: '', damageTypes: ['Impact', 'Puncture', 'Slash'], formula: 'base x Strength x 2 (its own vulnerability)' }],
    notes: ['Whipclaw does not get the vulnerability, but a Whipclaw hit on one captive deals 50% to every other captive. At most 2 domes, 26 captives each.']
  };

  // ---- Hildryn ------------------------------------------------------------------------------------------------
  // Aegis Storm: from the lowest to the highest altitude the field shrinks to 30% of its radius and its damage grows from 50%
  // to 300%. The page gives only the two ends: Pantheon takes the change as linear in height.
  R['Aegis Storm'] = {
    conditions: [{ key: 'height', label: 'Height (% of the 10 m ceiling)', unit: '%', min: 0, max: 100, step: 5, default: 0 }],
    rows: ctx => {
      const h = ctx.cond.height * pct, dmg = 0.5 + 2.5 * h;
      return [
        { label: 'Field radius at that height', value: ctx.base(/energy field max radius/) * ctx.R * (1 - 0.7 * h), unit: 'm', formula: 'radius x Range x (100% down to 30%), linear assumed' },
        { label: 'Radiation damage per second there', value: ctx.base(/Radiation damage per second/) * ctx.S * dmg, unit: '', damageTypes: ['Radiation'], formula: 'base x Strength x (50% up to 300%), linear assumed' }
      ];
    },
    notes: [
      'Drains 25 shields a second plus 25 a second per enemy lifted and 50 a dodge. Only the Balefire Charger can be used; Hildryn without Balefire (replaced by Helminth) has no weapon or damage ability in flight.',
      'Some Helminth abilities can be cast in flight. Dodge distance grows with Parkour Velocity and with Amalgam Barrel Diffusion (stacking if on both the Charger and the secondary).'
    ]
  };
  R.Pillage = {
    caps: [{ row: /shield\/armor drain per enemy/, max: 100, note: 'reached at 400% Strength' }],
    notes: ['Shields go first, then armour; it adds to other strips (with Corrosive Projection full strip needs 328%). What it takes returns to Hildryn as shields and Overshields.'],
    helminthNotes: ['Helminth version: costs 50 energy instead of shields and gives no shields to Inaros, Nidus or Kullervo.']
  };

  // ---- Gyre ---------------------------------------------------------------------------------------------------
  // Cathode Grace: weapons get bonus x Strength added to their critical chance mods, abilities get it as points; it lasts
  // 8 s x Duration plus 3 s x Duration a kill, up to 60 s, and then cools down for 60 s.
  R['Cathode Grace'] = {
    conditions: [
      { key: 'crit', label: 'Weapon\'s base critical chance', unit: '%', min: 0, max: 100, step: 1, default: 25 },
      { key: 'mods', label: 'Critical chance mods', unit: '%', min: 0, max: 1000, step: 5, default: 200 },
      { key: 'kills', label: 'Kills since the cast', unit: '', min: 0, max: 100, step: 1, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, b = ctx.base(/^weapon crit chance$/) * pct * ctx.S, start = ctx.base(/^initial timer$/) * ctx.D, add = ctx.base(/extra time per kill/) * ctx.D, cap = ctx.base(/max duration cap/);
      return [
        { label: 'Weapon critical chance', value: c.crit * (1 + c.mods * pct + b), unit: '%', formula: 'base x (1 + mods + bonus x Strength)' },
        { label: 'Ability critical chance added', value: ctx.base(/^ability crit chance$/) * ctx.S, unit: '%', formula: 'points, added to her passive' },
        Object.assign({ label: 'Duration after ' + c.kills + ' kills', unit: 's', formula: '(8 + 3 x kills) x Duration, up to 60 s' }, capped(start + add * c.kills, cap)),
        { label: 'Kills to reach 60 s', value: Math.max(0, Math.ceil((cap - start) / add - 1e-9)), unit: '' }
      ];
    },
    notes: ['Strength and Duration are taken at the cast (Molt Augmented stacks gained later count only after a recast). Casting another ability stops its energy regeneration for 1 s.']
  };
  R.Rotorswell = { notes: ['Strength is taken at the cast (Molt Augmented and Sling Strength count only if active then). Critical hits by Gyre\'s weapons and abilities discharge on the target and 5 more, 2 at a time, 1 s apart.'] };

  // ---- Grendel ------------------------------------------------------------------------------------------------
  // Feast (page): vomit damage = base x Strength x ((sum of eaten levels - 1) / 15 + 1), rounded down (500 x 34.6 = 17,300
  // with five level-101 enemies).
  R.Feast = {
    conditions: [
      { key: 'eaten', label: 'Enemies in his stomach', unit: '', min: 1, max: 5, step: 1, default: 5 },
      { key: 'level', label: 'Their level (each)', unit: '', min: 1, max: 9999, step: 1, default: 100 }
    ],
    rows: ctx => {
      const n = Math.min(ctx.cond.eaten, ctx.base(/Max enemy body count/)), sum = n * ctx.cond.level;
      return [
        { label: 'Vomit damage', value: Math.floor(ctx.base(/Toxin damage on vomit/) * ctx.S * ((sum - 1) / 15 + 1) + 1e-9), unit: '', damageTypes: ['Toxin'], formula: 'base x Strength x ((sum of levels - 1) / 15 + 1), rounded down' },
        { label: 'Armour from his passive', value: 250 * n, unit: '', formula: '250 per enemy alive inside' }
      ];
    },
    notes: ['Eaten enemies lose 1% of their shields and health a second. The page\'s box gives 450 at rank 3 of 4 while its text says 400; Pantheon shows the box.']
  };
  // Nourish: energy sources give 1 + (multiplier - 1) x Strength (the table multiplies the whole multiplier); Helminth's version
  // gives 1 + 0.3 / 0.39 / 0.48 / 0.6 x Strength and +24 / 30 / 36 / 45% Viral (both read from the page's Helminth part,
  // which writes the energy as 1.3 / 1.39 / 1.48 / 1.6x), no healing, 1 Viral stack on the burst.
  R.Nourish = {
    conditions: [{ key: 'victim', label: 'Eaten enemy\'s shields + health', unit: '', min: 0, max: 100000000, step: 100, default: 10000 }],
    adjust: (ctx, rows) => rows.map(r => {
      if (r.label === 'energy multiplier' && r.base != null) {
        const b = ctx.helminth ? helmAt(ctx, /energy multiplier/) - 1 : r.base - 1;
        return Object.assign(r, { value: 1 + b * ctx.S, note: ctx.helminth ? 'Helminth version' : '1 + bonus x Strength' });
      }
      if (ctx.helminth && r.label === 'Viral damage buff') return Object.assign(r, { base: helmAt(ctx, /Viral/), value: helmAt(ctx, /Viral/) * ctx.S, note: 'Helminth version' });
      if (ctx.helminth && r.label === 'self heal on cast') return Object.assign(r, { value: 0, note: 'Helminth version: no healing' });
      return r;
    }),
    rows: ctx => [{ label: 'Damage to the eaten enemy', value: ctx.cond.victim * ctx.base(/damage on digestion/) * pct * ctx.S, unit: '', formula: '20% x Strength of its shields and health' }],
    notes: ['The Viral bonus adds to elemental and physical mods like a Viral mod. Taking health or shield damage (not Overguard) sets off a 12 m Viral burst with 10 stacks, every 2 s at most.'],
    helminthNotes: ['Helminth version: no eaten enemy needed, no healing, energy x (1 + 0.3 / 0.39 / 0.48 / 0.6 x Strength), Viral +24 / 30 / 36 / 45%, and its burst applies 1 Viral stack.']
  };
  // Pulverize: collision and slam damage and the slam radius grow with eaten enemies from the box's low end to its high end
  // at 5 (page: +60% a stored enemy on collision, +70 on the slam at rank 3, which are that straight line).
  R.Pulverize = {
    caps: [{ row: /^armor strip$/, max: 100, note: 'reached at 200% Strength' }],
    conditions: [{ key: 'eaten', label: 'Enemies in his stomach', unit: '', min: 0, max: 5, step: 1, default: 0 }],
    rows: ctx => {
      const f = ctx.cond.eaten / 5, at = re => ctx.base(re) + (ctx.baseMax(re) - ctx.base(re)) * f;
      return [
        { label: 'Collision damage', value: at(/Impact damage on collision/) * ctx.S, unit: '', damageTypes: ['Impact'], formula: 'low end + (high - low) x eaten / 5, x Strength' },
        { label: 'Ground slam damage', value: at(/Impact damage on ground slam/) * ctx.S, unit: '', damageTypes: ['Impact'], formula: 'low end + (high - low) x eaten / 5, x Strength' },
        { label: 'Ground slam radius', value: at(/ground slam radius/) * ctx.R, unit: 'm', formula: 'low end + (high - low) x eaten / 5, x Range' }
      ];
    },
    notes: ['No energy drain while something is in his stomach (else 3 a second, channelled). Healing runs 5 s, then falls to half over another 5 s. No weapons or Helminth abilities while rolling.']
  };
  // Regurgitate (page): base x Strength + 10% of the launched enemy's max health (2,000 x 1.3 + 3,867); armour strip 75% x
  // Strength first, all of it at 134%.
  R.Regurgitate = {
    caps: [{ row: /^armor strip$/, max: 100, note: 'reached at 134% Strength' }],
    conditions: [{ key: 'health', label: 'Launched enemy\'s max health', unit: '', min: 0, max: 100000000, step: 100, default: 10000 }],
    rows: ctx => [{ label: 'Impact damage', value: ctx.base(/Toxin damage on impact/) * ctx.S + ctx.base(/bonus damage from launched enemy/) * pct * ctx.cond.health, unit: '', damageTypes: ['Toxin'], formula: 'base x Strength + 10% of its max health, no falloff' }]
  };

  // ---- Citrine ------------------------------------------------------------------------------------------------
  // Preserving Shell: starts at base x Strength (rounded down), +3% x Strength a kill (rounded down) and +1% x Strength an
  // assist (rounded up), never over 90%; decay between kills is not modelled.
  R['Preserving Shell'] = {
    caps: [{ row: /^initial damage reduction$/, max: 90, note: 'reached at 225% Strength' }],
    conditions: [
      { key: 'kills', label: 'Kills', unit: '', min: 0, max: 100, step: 1, default: 0 },
      { key: 'assists', label: 'Assists', unit: '', min: 0, max: 100, step: 1, default: 0 },
      { key: 'others', label: 'Another Citrine\'s shell (0 = none)', unit: '%', min: 0, max: 90, step: 1, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, cap = ctx.base(/^max damage reduction$/);
      const start = Math.floor(ctx.base(/^initial damage reduction$/) * ctx.S + 1e-9), k = Math.floor(ctx.base(/damage reduction per kill/) * ctx.S + 1e-9), a = Math.ceil(ctx.base(/damage reduction per assist/) * ctx.S - 1e-9);
      const dr = Math.min(cap, start + k * c.kills + a * c.assists);
      return [
        { label: 'Starting damage reduction', value: Math.min(cap, start), unit: '%', formula: 'base x Strength, rounded down' },
        { label: 'Per kill / per assist', value: k, unit: '%', formula: k + '% a kill (rounded down), ' + a + '% an assist (rounded up)' },
        { label: 'After ' + c.kills + ' kills and ' + c.assists + ' assists', value: dr, unit: '%', formula: 'start + kills + assists, up to 90%, before decay' },
        { label: 'With the other Citrine\'s shell', value: 100 * (1 - (1 - dr * pct) * (1 - c.others * pct)), unit: '%', formula: 'shells multiply' }
      ];
    },
    notes: ['After 1 s it decays (1% a second between 25% and 75%, 3% between 75% and 90%) down to its minimum; kills and assists pause the decay for 2 s. A recast keeps the current value if higher.']
  };
  // Prismatic Gem: its status chance bonus adds to weapon status mods and its status duration bonus to status duration mods.
  R['Prismatic Gem'] = {
    conditions: [
      { key: 'chance', label: 'Weapon\'s base status chance', unit: '%', min: 0, max: 100, step: 1, default: 20 },
      { key: 'mods', label: 'Status chance mods', unit: '%', min: 0, max: 1000, step: 5, default: 0 }
    ],
    rows: ctx => [{ label: 'Weapon status chance in the aurora', value: ctx.cond.chance * (1 + ctx.cond.mods * pct + ctx.base(/^status chance$/) * pct * ctx.S), unit: '%', formula: 'base x (1 + mods + bonus x Strength)' }],
    notes: ['Several Citrines\' gems stack their status bonuses. Each beam hits Heat, Cold, Electricity, then Toxin, each with its status; 1 beam per ally every 0.4 s.']
  };
  // Fractured Blast: Helminth's version deals 125 / 150 / 200 / 250 with 25% / 10% orb chances (read from the page's
  // Helminth part); orb chances are rounded down, and past 100% one orb is sure and the rest is the chance of a second.
  R['Fractured Blast'] = {
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => {
      if (r.label === 'Impact and Slash damage') return Object.assign(r, { base: helmAt(ctx, /^damage$/), value: helmAt(ctx, /^damage$/) * ctx.S, note: 'Helminth version' });
      if (r.label === 'health orb drop chance') return Object.assign(r, { base: helmAt(ctx, /Health Orb/), value: helmAt(ctx, /Health Orb/) * ctx.S, note: 'Helminth version' });
      if (r.label === 'energy orb drop chance') return Object.assign(r, { base: helmAt(ctx, /Energy Orb/), value: helmAt(ctx, /Energy Orb/) * ctx.S, note: 'Helminth version' });
      return r;
    }) : rows),
    rows: ctx => {
      const h = Math.floor((ctx.helminth ? helmAt(ctx, /Health Orb/) : ctx.base(/health orb drop chance/)) * ctx.S + 1e-9), e = Math.floor((ctx.helminth ? helmAt(ctx, /Energy Orb/) : ctx.base(/energy orb drop chance/)) * ctx.S + 1e-9);
      return [
        { label: 'Health orb chance (rounded down)', value: h, unit: '%', formula: 'past 100%: one sure, the rest a second orb' },
        { label: 'Energy orb chance (rounded down)', value: e, unit: '%' }
      ];
    },
    helminthNotes: ['Helminth version: 125 / 150 / 200 / 250 damage, 25% health and 10% energy orb chance.']
  };

  // ---- Gauss --------------------------------------------------------------------------------------------------
  // Thermal Sunder: damage and status duration go from the low end at an empty battery to the high end at a full one (Cold
  // charges 10%, Heat drains 10%). Casting the other element on a proc makes Blast = Heat damage x the proc's time left +
  // the new cast's damage (page: 1,260 x 6 + 570 = 8,130). Helminth's version is fixed at a half battery.
  R['Thermal Sunder'] = {
    conditions: [
      { key: 'battery', label: 'Battery when casting Cold', unit: '%', min: 0, max: 100, step: 5, default: 70 },
      { key: 'heatBattery', label: 'Battery when the Heat was cast', unit: '%', min: 0, max: 100, step: 5, default: 80 },
      { key: 'left', label: 'Seconds left on the Heat status', unit: 's', min: 0, max: 60, step: 0.5, default: 6 }
    ],
    rows: ctx => {
      const c = ctx.cond, b = ctx.helminth ? 0.5 : c.battery * pct, hb = ctx.helminth ? 0.5 : c.heatBattery * pct;
      const at = (tab, re, x) => tabAt(ctx, tab, 'strength', re) + (tabMaxAt(ctx, tab, 'strength', re) - tabAt(ctx, tab, 'strength', re)) * x;
      const cold = at('Cold', /^Cold damage/, b) * ctx.S, heat = at('Heat', /^Heat damage/, hb) * ctx.S;
      const dur = (tabAt(ctx, 'Cold', 'duration', /^status duration$/) + (tabMaxAt(ctx, 'Cold', 'duration', /^status duration$/) - tabAt(ctx, 'Cold', 'duration', /^status duration$/)) * b) * ctx.D;
      return [
        { label: 'Cold cast damage', value: cold, unit: '', damageTypes: ['Cold'], formula: 'low + (high - low) x battery, x Strength' },
        { label: 'Heat cast damage', value: heat, unit: '', damageTypes: ['Heat'], formula: 'low + (high - low) x battery, x Strength' },
        { label: 'Status duration (Cold cast)', value: dur, unit: 's', formula: 'low + (high - low) x battery, x Duration' },
        { label: 'Blast when Cold lands on the Heat status', value: heat * c.left + cold, unit: '', damageTypes: ['Blast'], formula: 'Heat damage x seconds left + Cold cast' }
      ];
    },
    notes: [
      'Up to 4 areas of each element (8 in all); a fifth replaces the oldest of its element. A Cold cast on a Cold-afflicted enemy adds 9 more Cold statuses (frozen).',
      'With Redline above 80% battery: Cold casts give 10 Cold statuses, and combining elements strips armour, from 0% at 80% battery to 100% at full. At full battery a recast at once is (12,000 x Duration + 750) x Strength.'
    ],
    helminthNotes: ['Helminth version: always a half battery (225 / 300 / 375 / 450 Cold, 450 / 600 / 750 / 900 Heat); Heat status scaling stops at 10x the ability\'s damage.']
  };
  // Redline: its fire rate, attack, reload and casting speed bonuses go from the low end to the high end with the battery
  // (linear assumed; the page says "based on battery"); its counter cannot fill faster than a third of the duration.
  R.Redline = {
    conditions: [{ key: 'battery', label: 'Battery', unit: '%', min: 0, max: 100, step: 5, default: 100 }],
    rows: ctx => {
      const b = ctx.cond.battery * pct, at = re => (ctx.base(re) + (ctx.baseMax(re) - ctx.base(re)) * b) * ctx.D;
      const dur = valueOrNull((ctx.ability.stats || []).find(s => s.field === 'duration' && s.label === 'duration'), ctx.rank) * ctx.D;
      return [
        { label: 'Fire rate bonus', value: at(/^fire rate buff$/), unit: '%', formula: '(low + (high - low) x battery) x Duration, linear assumed' },
        { label: 'Attack speed bonus', value: at(/^attack speed buff$/), unit: '%', formula: '(low + (high - low) x battery) x Duration' },
        { label: 'Reload and casting speed bonus', value: at(/^reload speed buff$/), unit: '%', formula: '(low + (high - low) x battery) x Duration' },
        { label: 'Fastest the Redline counter fills', value: dur / 3, unit: 's', formula: 'a third of duration x Duration' }
      ];
    },
    notes: ['Above 80% battery Mach Rush costs half, Kinetic Plating adds 100% melee damage (adding to mods), Thermal Sunder freezes and strips armour. When Redline ends the battery drops to the counter\'s value.']
  };
  // Kinetic Plating: damage reduction = low + (high - low) x battery, the low end capped at 50% and the high end at 100%
  // (page: rank 3 at 80% battery, 20% + 80% x 0.8 = 84%).
  R['Kinetic Plating'] = {
    caps: [{ row: /^damage reduction$/, max: [50, 100], note: 'empty battery at most 50%, full at most 100%' }],
    conditions: [{ key: 'battery', label: 'Battery', unit: '%', min: 0, max: 100, step: 5, default: 80 }],
    rows: ctx => {
      const lo = Math.min(50, ctx.base(/^damage reduction$/) * ctx.S), hi = Math.min(100, ctx.baseMax(/^damage reduction$/) * ctx.S);
      return [{ label: 'Damage reduction at ' + ctx.cond.battery + '% battery', value: lo + (hi - lo) * ctx.cond.battery * pct, unit: '%', formula: 'low + (high - low) x battery' }];
    },
    notes: ['It covers Impact, Puncture, Slash, Cold, Heat and Blast. Battery drain, the energy from damage taken and the battery from melee are not changed by mods.']
  };

  // ---- Rhino --------------------------------------------------------------------------------------------------
  // Rhino Charge: a recast within the combo window (1 s x Duration) deals 2x damage over 1.25x the range for half the cost;
  // later ones 4x over 1.5x for a quarter. Stomped enemies take 2x.
  R['Rhino Charge'] = {
    conditions: [
      { key: 'chain', label: 'Charges before it in the combo', unit: '', min: 0, max: 2, step: 1, default: 0 },
      { key: 'stomped', label: 'Target under Rhino Stomp (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 }
    ],
    rows: (ctx) => {
      const i = ctx.cond.chain, energy = (ctx.ability.stats || []).find(s => s.field === 'energy');
      return [
        { label: 'Damage', value: ctx.base(/^Impact damage$/) * ctx.S * [1, 2, 4][i] * (ctx.cond.stomped ? 2 : 1), unit: '', damageTypes: ['Impact'], formula: 'base x Strength x [1, 2, 4]' + (ctx.cond.stomped ? ' x 2 (Stomp)' : '') },
        { label: 'Charge range', value: ctx.base(/^charge range$/) * ctx.R * [1, 1.25, 1.5][i], unit: 'm', formula: 'range x Range x [1, 1.25, 1.5]' },
        { label: 'Energy cost', value: energy ? A.valueAt(energy, ctx.rank) * ctx.m.cost * [1, 0.5, 0.25][i] : null, unit: '', formula: 'cost x (200% - Efficiency) x [1, 0.5, 0.25]' }
      ];
    },
    notes: ['With Iron Skin up its damage has a 100% Blast status chance.']
  };
  // Iron Skin (page): Overguard = (base + armour multiplier x total armour) x Strength + damage absorbed while invulnerable
  // ((1,200 + 2.5 x 480) x 1.3 = 3,120). The box writes rank 1's multiplier as "?"; its text says 100%, so the
  // multipliers 1 / 1.25 / 1.75 / 2.5 are written here.
  const IRON_MULT = [1, 1.25, 1.75, 2.5];
  R['Iron Skin'] = {
    conditions: [
      { key: 'armor', label: 'Rhino\'s total armour', unit: '', min: 0, max: 100000, step: 5, default: 240 },
      { key: 'absorbed', label: 'Damage absorbed while invulnerable', unit: '', min: 0, max: 100000000, step: 100, default: 0 }
    ],
    rows: ctx => [{ label: 'Overguard', value: (ctx.base(/^base Overguard$/) + IRON_MULT[ctx.rank] * ctx.cond.armor) * ctx.S + ctx.cond.absorbed, unit: '',
      formula: '(base + ' + IRON_MULT[ctx.rank] + ' x armour) x Strength + absorbed' }],
    notes: ['Rhino has 240 base armour, Rhino Prime 290. Nullifying effects remove it at once.']
  };
  // Roar: a faction-type bonus, adding to Bane mods and multiplying the rest; status damage gets it twice (page: 100 x (1 +
  // 0.5 x 1.3) = 165). Helminth's version gives 2 / 9 / 15 / 30% (253% Strength: 75.9%), read from the page's Helminth part.
  R.Roar = {
    conditions: [{ key: 'bane', label: 'Faction mods (Bane) on the weapon', unit: '%', min: 0, max: 100, step: 5, default: 0 }],
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => (r.field === 'strength' && !r.label ? Object.assign(r, { base: helmAt(ctx, /^damage bonus$/), value: helmAt(ctx, /^damage bonus$/) * ctx.S, note: 'Helminth version' }) : r)) : rows),
    rows: ctx => {
      const m = 1 + (ctx.helminth ? helmAt(ctx, /^damage bonus$/) : plainAt(ctx, 'strength')) * pct * ctx.S + ctx.cond.bane * pct;
      return [
        { label: 'Faction damage multiplier', value: m, unit: 'x', formula: '1 + bonus x Strength + Bane' },
        { label: 'On status damage (counted twice)', value: m * m, unit: 'x', formula: 'squared' }
      ];
    },
    notes: ['Several Roars do not stack. Allies need to be in range only when it is cast.'],
    helminthNotes: ['Helminth version: 2 / 9 / 15 / 30% bonus.']
  };

  // ---- Inaros -------------------------------------------------------------------------------------------------
  // Scarab Swarm: each half second a swarmed enemy takes a share of Inaros's max health as Corrosive (not changed by Strength).
  R['Scarab Swarm'] = {
    conditions: [{ key: 'health', label: 'Inaros\'s max health', unit: '', min: 0, max: 100000, step: 50, default: 5000 }],
    rows: ctx => {
      const tick = ctx.base(/health as Corrosive damage per half sec/) * pct * ctx.cond.health, secs = ctx.base(/^swarm duration$/) * ctx.D;
      return [
        { label: 'Corrosive per half second', value: tick, unit: '', damageTypes: ['Corrosive'], formula: 'share x max health, Strength not applied' },
        { label: 'Over the swarm', value: tick * Math.floor(secs / 0.5 + 1e-9), unit: '', damageTypes: ['Corrosive'], formula: 'per tick x ticks in duration x Duration' }
      ];
    },
    notes: ['Enemies dying under it make Swarm Kavats at their level: at most 3 (5 with Desiccation\'s Curse), 20 s each (Duration does not change it), 320 Slash scaled like enemy damage; they are summons.']
  };

  // ======== Batch 7 (owner 2026-11-24): Zephyr, Itzal, Limbo, Amesha, Protea, Sirius & Orion, Loki, Nekros, Stalker, Yareli, Hydroid, Wisp ========

  // ---- Zephyr -------------------------------------------------------------------------------------------------
  // Airburst (page): each enemy hit adds +35% for the next ones, adding up (500, 675, 850 for three enemies at rank 3).
  R.Airburst = {
    conditions: [{ key: 'enemies', label: 'Enemies hit', unit: '', min: 1, max: 50, step: 1, default: 3 }],
    rows: ctx => {
      const n = ctx.cond.enemies, b = ctx.base(/contact and explosion damage/) * ctx.S, g = ctx.base(/damage growth per enemy hit/) * pct;
      return [
        { label: 'Hit on enemy ' + n, value: b * (1 + g * (n - 1)), unit: '', damageTypes: ['Impact', 'Puncture', 'Slash'], formula: 'base x Strength x (1 + 35% x enemies before)' },
        { label: 'All ' + n + ' enemies together', value: b * (n + g * n * (n - 1) / 2), unit: '', formula: 'sum of the hits' }
      ];
    },
    notes: ['The explosion hits everyone at once but counts them nearest first, so the bonus builds within one blast. Split 20% Impact, 10% Puncture, 70% Slash. It costs half while airborne.']
  };
  // Tail Wind (page): the dive bomb deals base x Strength x 0.2 x the height it started from (13,500 from 15 m at rank 3),
  // never less than the base (below 4 m it is the base).
  R['Tail Wind'] = {
    conditions: [{ key: 'height', label: 'Height of the dive bomb', unit: 'm', min: 0, max: 500, step: 1, default: 15 }],
    rows: ctx => [{ label: 'Dive bomb from ' + ctx.cond.height + ' m', value: ctx.base(/dive bomb Impact damage/) * ctx.S * (ctx.cond.height < 4 ? 1 : Math.max(1, 0.2 * ctx.cond.height)), unit: '', damageTypes: ['Impact'], formula: 'base x Strength x 0.2 x height (base below 4 m)' }]
  };
  R.Tornado = {
    rows: ctx => [{ label: 'Damage to a held enemy over the duration', value: ctx.base(/^damage per second$/) * ctx.S * valueOrNull((ctx.ability.stats || []).find(s => s.field === 'duration' && !s.label), ctx.rank) * ctx.D, unit: '', formula: 'per second x Strength x duration x Duration' }],
    notes: ['2 / 2 / 3 / 3 tornadoes. Damage shot into a tornado is dealt to every enemy it holds, crits x2 more; it takes the element it absorbs most (never back to physical, never Void or Tau).']
  };

  // ---- Itzal --------------------------------------------------------------------------------------------------
  // Arch Line: a recast within the window deals 2x for half the cost, later ones 4x for a quarter; the page says the cost
  // never goes under 6.25.
  R['Arch Line'] = {
    conditions: [{ key: 'chain', label: 'Casts before it in the combo', unit: '', min: 0, max: 2, step: 1, default: 0 }],
    rows: ctx => {
      const i = ctx.cond.chain, energy = (ctx.ability.stats || []).find(s => s.field === 'energy');
      return [
        { label: 'Damage', value: ctx.base(/^Slash damage$/) * ctx.S * [1, 2, 4][i], unit: '', damageTypes: ['Slash'], formula: 'base x Strength x [1, 2, 4]' },
        { label: 'Energy cost', value: energy ? Math.max(6.25, A.valueAt(energy, ctx.rank) * ctx.m.cost * [1, 0.5, 0.25][i]) : null, unit: '', formula: 'cost x (200% - Efficiency) x [1, 0.5, 0.25], at least 6.25' }
      ];
    }
  };

  // ---- Limbo --------------------------------------------------------------------------------------------------
  R.Banish = { reviewed: true, notes: ['The 300 Rift transition damage is not changed by mods. Helminth\'s version keeps the hold to bring everyone back.'] };
  // Cataclysm (page): the sphere shrinks by 2 x radius x Range / (3 x duration x Duration) a second; the collapse adds 0.1 x
  // the average health + shields of everyone caught, 25% of it at full size up to 100% at the smallest (linear assumed).
  R.Cataclysm = {
    conditions: [
      { key: 'seconds', label: 'Seconds since the cast', unit: 's', min: 0, max: 600, step: 1, default: 0 },
      { key: 'average', label: 'Average health + shields of those caught', unit: '', min: 0, max: 10000000, step: 100, default: 10000 }
    ],
    rows: ctx => {
      const r0 = ctx.base(/^initial radius$/) * ctx.R, r1 = ctx.base(/^final radius$/) * ctx.R, dur = valueOrNull((ctx.ability.stats || []).find(s => s.field === 'duration' && !s.label), ctx.rank) * ctx.D;
      const rate = dur > 0 ? 2 * r0 / (3 * dur) : 0, now = Math.max(r1, r0 - rate * Math.min(ctx.cond.seconds, dur)), f = r0 > r1 ? (r0 - now) / (r0 - r1) : 1;
      return [
        { label: 'Shrinks per second', value: rate, unit: 'm', formula: '2 x radius x Range / (3 x duration x Duration)' },
        { label: 'Radius after ' + ctx.cond.seconds + ' s', value: now, unit: 'm', formula: 'down to the final radius x Range' },
        { label: 'Collapse bonus then', value: 0.1 * ctx.cond.average * (0.25 + 0.75 * f), unit: '', formula: '0.1 x average hitpoints x (25% at full size to 100% at the smallest)' }
      ];
    },
    notes: ['Formation and collapse each deal its Blast damage and stagger. A Nullifier makes it expire 4x faster.']
  };

  // ---- Amesha -------------------------------------------------------------------------------------------------
  // Benevolent Decoy: recasting on a bubble adds its duration, up to 3x; damage it takes heals allies by multiplier x Strength.
  R['Benevolent Decoy'] = {
    conditions: [
      { key: 'casts', label: 'Casts on the same bubble', unit: '', min: 1, max: 10, step: 1, default: 1 },
      { key: 'damage', label: 'Damage the bubble takes', unit: '', min: 0, max: 100000000, step: 100, default: 1000 }
    ],
    rows: ctx => [
      { label: 'Bubble duration', value: Math.min(3, ctx.cond.casts) * valueOrNull((ctx.ability.stats || []).find(s => s.field === 'duration' && !s.label), ctx.rank) * ctx.D, unit: 's', formula: 'duration x Duration x casts, at most 3x' },
      { label: 'Healing to allies', value: ctx.cond.damage * ctx.base(/Healing Multiplier/) * ctx.S, unit: '', formula: 'damage x multiplier x Strength' }
    ],
    notes: ['Up to 3 bubbles. In open landscapes its radii are a tenth.']
  };
  R['Warding Grace'] = { caps: [{ row: /^Slow$/, max: 80, note: 'reached at 160% Strength' }], notes: ['In open landscapes its radius is a tenth. Energy orbs and Vengeful Rush still refill energy while it drains.'] };

  // ---- Protea -------------------------------------------------------------------------------------------------
  // Blaze Artillery (page): each enemy hit adds +100% to its later shots (500, 1,000, 1,500, 2,000 at rank 3 on one enemy).
  R['Blaze Artillery'] = {
    conditions: [{ key: 'hits', label: 'Enemies hit by its earlier shots', unit: '', min: 0, max: 500, step: 1, default: 0 }],
    rows: ctx => {
      const b = ctx.base(/Heat damage per shot/) * ctx.S, shots = Math.floor(ctx.base(/shots per second/) * valueOrNull((ctx.ability.stats || []).find(s => s.field === 'duration' && !s.label), ctx.rank) * ctx.D + 1e-9);
      return [
        { label: 'Next shot', value: b * (1 + ctx.cond.hits), unit: '', damageTypes: ['Heat'], formula: 'base x Strength x (1 + enemies hit before)' },
        { label: 'Shots in its duration', value: shots, unit: '', formula: '3 a second x duration x Duration' },
        { label: 'All its shots on one enemy at a time', value: b * shots * (shots + 1) / 2, unit: '', damageTypes: ['Heat'], formula: 'base x Strength x (1 + 2 + ... + shots)' }
      ];
    },
    notes: ['Because the bonus grows with hits, Duration helps it more than Strength. At most 3 turrets; its damage feeds Temporal Anchor.']
  };
  // Temporal Anchor: the implosion deals share x Strength of what Protea dealt while anchored, as Blast.
  R['Temporal Anchor'] = {
    conditions: [{ key: 'dealt', label: 'Damage dealt while anchored', unit: '', min: 0, max: 1000000000, step: 1000, default: 100000 }],
    rows: ctx => [{ label: 'Implosion', value: ctx.cond.dealt * ctx.base(/recorded damage conversion/) * pct * ctx.S, unit: '', damageTypes: ['Blast'], formula: 'dealt x share x Strength' }],
    notes: ['On the rewind her ammo, energy, shields, health and combo counter go back to their anchored values (not the cast cost or Incarnon charge). A lethal hit rewinds her instead, with 5% health and no implosion.']
  };
  // Dispensary: Helminth's version lasts half as long (5 / 7.5 / 10 / 12.5 s, read from the page's Helminth part).
  R.Dispensary = {
    adjust: (ctx, rows) => (ctx.helminth ? rows.map(r => (r.field === 'duration' && !r.label && r.base != null ? Object.assign(r, { base: helmAt(ctx, /duration/), value: helmAt(ctx, /duration/) * ctx.D, note: 'Helminth version' }) : r)) : rows),
    helminthNotes: ['Helminth version: half the duration.']
  };

  // ---- Sirius & Orion -----------------------------------------------------------------------------------------
  // Celestial Clash (page): matching a Constellation Star adds +1.5x damage and +50% critical chance per matched hit in a row
  // (2.5x on the first, 11.5x on the seventh); base 1x, 0% crit, 2x critical damage, none of them changed by ability stats.
  R['Celestial Clash'] = {
    conditions: [{ key: 'matched', label: 'Matched hits in a row (this one included)', unit: '', min: 0, max: 7, step: 1, default: 1 }],
    rows: ctx => {
      const k = ctx.cond.matched, m = 1 + ctx.base(/damage bonus per matched hit/) * k;
      return [
        { label: 'Damage multiplier', value: m, unit: 'x', formula: '1 + 1.5 x matched hits' },
        { label: 'Hit', value: ctx.base(/Heat or Slash Damage/) * ctx.S * m, unit: '', damageTypes: ['Heat', 'Slash'], formula: 'base x Strength x multiplier' },
        { label: 'Critical chance', value: ctx.base(/critical chance \/ matched hit/) * k, unit: '%', formula: '50% a matched hit (critical hits x2)' }
      ];
    },
    notes: ['It needs at least one Constellation Star (from casting other abilities): at most 7, no more than 2 of a colour in a row. Each son\'s Strength is taken when it starts.']
  };
  // Light's Sanctuary: over 10 s damage reduction ramps from low to high x Strength and healing likewise; the high end is
  // capped at 75% (167% Strength), the starting value is not (100% at 667%).
  R["Light's Sanctuary"] = {
    caps: [{ row: /^damage reduction$/, max: [100, 75], note: 'starting value up to 100%, ramped-up value 75%' }],
    conditions: [{ key: 'seconds', label: 'Seconds since the cast', unit: 's', min: 0, max: 10, step: 1, default: 10 }],
    rows: ctx => {
      const f = ctx.cond.seconds / 10, s = ctx.stat(/^damage reduction$/);
      const lo = Math.min(100, (s ? s.min : NaN) * ctx.S), hi = Math.min(75, (s ? s.max : NaN) * ctx.S);
      const h0 = ctx.base(/^heal rate$/) * ctx.S, h1 = ctx.baseMax(/^heal rate$/) * ctx.S;
      return [
        { label: 'Damage reduction after ' + ctx.cond.seconds + ' s', value: lo + (hi - lo) * f, unit: '%', formula: 'low + (high - low) x seconds / 10' },
        { label: 'Healing per second then', value: h0 + (h1 - h0) * f, unit: '', formula: 'low + (high - low) x seconds / 10' }
      ];
    },
    notes: ['Allies downed inside are revived over time (60 s cooldown each). A recast elsewhere restarts it; inside, it refreshes the duration and keeps the ramp.']
  };
  R['Jade Stars'] = {
    notes: ['Weapons usually launch one mote an attack; area abilities and lingering fields launch one per enemy hit per tick (up to 7, 1 back each 0.2 s). Motes use Sirius\' stats; base damage bonuses and Eclipse do not count, elemental bonuses do.'],
    helminthNotes: ['Helminth version: cannot swap between the sons.']
  };
  R['Astral Shell'] = { helminthNotes: ['Helminth version: cannot swap between the sons.'] };
  R['Gravitic Slash'] = { caps: [{ row: /^defense reduction$/, max: 100, note: 'reached at 200% Strength' }] };
  // Event Horizon: a hit by Gravitic Slash or Coronal Ejection adds 5 s x Duration, at most 5 s.
  R['Event Horizon'] = {
    rows: ctx => [{ label: 'Time added by Gravitic Slash or Coronal Ejection', value: Math.min(5, ctx.base(/^bonus duration$/) * ctx.D), unit: 's', formula: '5 s x Duration, at most 5 s' }],
    notes: ['Grouping enemies with it builds a large combo for both sons. The page\'s text gives 12 / 14 / 16 / 18 s while its box gives 10 / 12 / 16 / 18 s; Pantheon shows the box.']
  };

  // ---- Loki ---------------------------------------------------------------------------------------------------
  // Decoy: 400 shields and 200 health, plus 15% x Strength of the shields and health of enemies within 15 m at the cast.
  R.Decoy = {
    conditions: [
      { key: 'shields', label: 'Shields of enemies within 15 m', unit: '', min: 0, max: 100000000, step: 100, default: 0 },
      { key: 'health', label: 'Health of enemies within 15 m', unit: '', min: 0, max: 100000000, step: 100, default: 10000 }
    ],
    rows: ctx => {
      const sh = ctx.base(/Decoy health and shield absorb/) * pct * ctx.S;
      return [
        { label: 'Decoy shields', value: ctx.base(/^Decoy shields$/) + sh * ctx.cond.shields, unit: '', formula: '400 + 15% x Strength x enemy shields' },
        { label: 'Decoy health', value: ctx.base(/^Decoy health$/) + sh * ctx.cond.health, unit: '', formula: '200 + 15% x Strength x enemy health' }
      ];
    },
    notes: ['It is a summon (Summoner\'s Wrath, Arcane Camisado); at most 1. Nullifiers take 25% of its health a second.'],
    helminthNotes: ['Helminth version: the same numbers.']
  };

  // ---- Nekros -------------------------------------------------------------------------------------------------
  R.Terrify = { caps: [{ row: /^armor reduction$/, max: 100, note: 'reached at 167% Strength' }], notes: ['Enemies not yet terrified are chosen first on a recast; bosses are not affected.'] };
  R.Desecrate = { notes: ['It does not stop energy regeneration (Energy Siphon, Wellspring) and Duration does not change it. Each corpse costs 10 energy, 3 a second after a 2 s start; the health orb comes first and the re-roll only follows one.'] };
  // Shadows of the Dead (page): shadows multiply their damage, shields and health by 1 + bonus x Strength (100 x 2.95 and
  // 200 x 2.3 at rank 3 and 130%). Their health decay is written with Duration; the table multiplies it by Duration, which
  // would make it faster, so the rule takes it as decay / Duration (assumed).
  R['Shadows of the Dead'] = {
    conditions: [
      { key: 'damage', label: 'The enemy\'s damage per attack', unit: '', min: 0, max: 10000000, step: 10, default: 100 },
      { key: 'health', label: 'The enemy\'s health', unit: '', min: 0, max: 100000000, step: 10, default: 200 }
    ],
    adjust: (ctx, rows) => rows.map(r => (r.label === 'health decay per sec' && r.base != null && ctx.D > 0 ? Object.assign(r, { value: r.base / ctx.D, note: 'falls with Duration (assumed)' }) : r)),
    rows: ctx => [
      { label: 'Shadow damage per attack', value: ctx.cond.damage * (1 + ctx.base(/^damage bonus$/) * pct * ctx.S), unit: '', formula: 'damage x (1 + bonus x Strength)' },
      { label: 'Shadow health', value: ctx.cond.health * (1 + ctx.base(/^health bonus$/) * pct * ctx.S), unit: '', formula: 'health x (1 + bonus x Strength)' }
    ],
    notes: ['Copies come from the last 20 enemies killed by Nekros or his shadows, highest level first. A recast heals them and calls back those over 30 m away.']
  };

  // ---- Stalker ------------------------------------------------------------------------------------------------
  // Marked: damage the marked target takes is passed on at 100% x Strength (at most 150%), never more than it had left.
  R.Marked = {
    caps: [{ row: /^damage$/, max: 150, note: 'reached at 150% Strength' }],
    conditions: [
      { key: 'dealt', label: 'Damage dealt to the marked target', unit: '', min: 0, max: 1000000000, step: 100, default: 10000 },
      { key: 'left', label: 'Its health and shields left', unit: '', min: 0, max: 1000000000, step: 100, default: 1000000 }
    ],
    rows: ctx => [{ label: 'Damage to others within 15 m', value: Math.min(ctx.cond.dealt, ctx.cond.left) * Math.min(150, ctx.base(/^damage$/) * ctx.S) * pct, unit: '', formula: 'min(dealt, what it had left) x min(150%, 100% x Strength)' }]
  };
  // Punishment: damage absorbed x 7.5 x Strength, sent out by each of 60 projectiles (losing 20% per enemy hit).
  R.Punishment = {
    conditions: [{ key: 'absorbed', label: 'Damage absorbed', unit: '', min: 0, max: 100000000, step: 100, default: 1000 }],
    rows: ctx => [{ label: 'Each projectile', value: ctx.cond.absorbed * ctx.base(/^damage multiplier$/) * ctx.S, unit: '', damageTypes: ['Impact', 'Puncture', 'Slash'], formula: 'absorbed x 7.5 x Strength; -25% a second, falling to 0 at 60 m, -20% per enemy hit' }]
  };

  // ---- Yareli -------------------------------------------------------------------------------------------------
  // Merulina: its health pool (x Strength) takes 90% of what would hit Yareli.
  R.Merulina = {
    rows: ctx => {
      const pool = tabAt(ctx, 'Merulina', 'strength', /health pool/) * ctx.S, share = tabAt(ctx, 'Merulina', 'misc', /damage redirection/) * pct;
      return [{ label: 'Damage Yareli can take before it breaks', value: share > 0 ? pool / share : null, unit: '', formula: 'pool x Strength / 90%' }];
    },
    notes: ['Damage reduction does not shrink what Merulina takes; it gains armour only from Azure shards and Helminth armour invigorations. Adaptation still builds and protects Yareli herself.'],
    helminthNotes: ['Abilities Helminth gives Yareli cannot be cast while riding Merulina.']
  };
  // Sea Snares (page): total = duration x Duration x per second x Strength + ((duration x Duration)² - duration x Duration) x
  // growth x Strength / 2; its vulnerability counts for Aquablades and Riptide, not its own damage.
  R['Sea Snares'] = {
    rows: ctx => {
      const d = ctx.base(/ensnare duration/) * ctx.D;
      return [{ label: 'Damage over the full snare', value: d * ctx.base(/^Cold damage per second$/) * ctx.S + (d * d - d) * ctx.base(/Cold damage increase per second/) * ctx.S / 2, unit: '', damageTypes: ['Cold'],
        formula: 'd x per second x Strength + (d² - d) x growth x Strength / 2, d = duration x Duration' }];
    }
  };
  // Riptide (page): the burst deals base x Strength x (1 + 50% per enemy still inside) (2,500 x 1.3 x 3.5 = 11,375).
  R.Riptide = {
    conditions: [{ key: 'enemies', label: 'Enemies inside when it bursts', unit: '', min: 0, max: 100, step: 1, default: 5 }],
    rows: ctx => [{ label: 'Burst', value: ctx.base(/Cold damage on burst/) * ctx.S * (1 + ctx.base(/extra damage per enemy/) * pct * ctx.cond.enemies), unit: '', damageTypes: ['Cold'], formula: 'base x Strength x (1 + 50% x enemies); falls off to ~5% outside the sphere' }]
  };

  // ---- Hydroid ------------------------------------------------------------------------------------------------
  // Plunder: armour and Corrosive bonus per enemy and per consumed Corrosive status, each x Strength, with caps that also
  // follow Strength (750 armour, 200%), as the page tags them.
  R.Plunder = {
    conditions: [
      { key: 'enemies', label: 'Enemies hit', unit: '', min: 0, max: 100, step: 1, default: 10 },
      { key: 'statuses', label: 'Corrosive statuses consumed', unit: '', min: 0, max: 1000, step: 1, default: 0 }
    ],
    rows: ctx => {
      const n = ctx.cond.enemies + ctx.cond.statuses;
      return [
        Object.assign({ label: 'Armour gained', unit: '', formula: 'per enemy or status x Strength, up to 750 x Strength' }, capped(ctx.base(/^armor per enemy$/) * ctx.S * n, ctx.base(/^armor cap$/) * ctx.S)),
        Object.assign({ label: 'Corrosive damage bonus', unit: '%', formula: 'per enemy or status x Strength, up to 200% x Strength' }, capped(ctx.base(/^Corrosive bonus damage per enemy$/) * ctx.S * n, ctx.base(/Corrosive bonus damage cap/) * ctx.S))
      ];
    },
    notes: ['A recast that hits enemies replaces the bonus; one that hits none keeps it without refreshing. The bonus does not reach abilities Helminth gave Hydroid.']
  };

  // ---- Wisp ---------------------------------------------------------------------------------------------------
  R.Reservoirs = { notes: ['At most 6 pods. Each keeps Wisp\'s Strength from when it was placed; of several pods of a kind the strongest counts. Vitality and Shock motes add 25% each to Sol Gate.'] };
  // Sol Gate: each half second alternates Heat and Radiation; each hit makes that enemy take +100% more of that element, up
  // to +1,000% (10 s). Pantheon reads that as damage x (1 + seconds) up to 11x (the page's "maximum of 1000%" is taken as
  // the bonus); holding fire doubles it; Vitality and Shock motes add 25% each, together a multiplier.
  R['Sol Gate'] = {
    conditions: [
      { key: 'seconds', label: 'Seconds on the same enemy', unit: 's', min: 0, max: 60, step: 1, default: 10 },
      { key: 'boosted', label: 'Holding fire (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 },
      { key: 'motes', label: 'Vitality and Shock motes (0-2)', unit: '', min: 0, max: 2, step: 1, default: 0 }
    ],
    rows: ctx => {
      const c = ctx.cond, base = (c.boosted ? ctx.base(/boosted beam damage per second/) : ctx.base(/^base beam damage per second$/)) * ctx.S;
      const ramp = 1 + Math.min(10, c.seconds), motes = 1 + 0.25 * c.motes;
      return [{ label: 'Damage per second after ' + c.seconds + ' s', value: base * ramp * motes, unit: '', damageTypes: ['Heat', 'Radiation'], formula: 'per second x Strength x (1 + seconds, up to 11x, assumed) x motes' }];
    },
    notes: ['Every hit triggers a Breach Surge spark. Drain 12 a second (24 boosted), channelled. The ramp is per enemy and per element and lasts until it is turned off.']
  };
  // Breach Surge: a spark deals the damage dealt to the blinded enemy x multiplier x Strength, always critical (1.5x), up to
  // 5,000,000.
  R['Breach Surge'] = {
    conditions: [{ key: 'hit', label: 'Damage dealt to the blinded enemy', unit: '', min: 0, max: 100000000, step: 100, default: 10000 }],
    rows: ctx => {
      const v = ctx.cond.hit * ctx.base(/^damage multiplier$/) * ctx.S * ctx.base(/spark crit multiplier/);
      return [Object.assign({ label: 'Spark (critical)', unit: '', damageTypes: ['Radiation'], formula: 'damage x multiplier x Strength x 1.5, up to 5,000,000' }, capped(v, ctx.base(/spark damage cap/)))];
    },
    notes: ['Sparks come 10% of the time on damage and always on a kill, seek a head within 10 m, and cannot come from a spark\'s own kill. Eclipse and Vigorous Swap raise them; Arcane Avenger does not.']
  };

  // ======== Batch 8 (owner 2026-11-24): the last one-line abilities: Crush, Infernalis, Seeking Fire, Tharros Strike, Thumper, Vial Rush, Warding Halo ========

  // Crush (page): three ticks of (base + extra on Magnetize's target) / 3 x Strength, x Magnetize's own multiplier x Strength
  // ((1500 + 1500) / 3 x 1.3 x 2 x 1.3 = 3,380 a tick); shields per enemy per tick x Strength, at most the cap per enemy.
  R.Crush = {
    conditions: [
      { key: 'target', label: 'Enemy is Magnetize\'s target (1 = yes)', unit: '', min: 0, max: 1, step: 1, default: 0 },
      { key: 'magnetize', label: 'Magnetize damage multiplier before Strength (0 = none)', unit: 'x', min: 0, max: 10, step: 0.05, default: 0 },
      { key: 'enemies', label: 'Enemies caught', unit: '', min: 0, max: 100, step: 1, default: 5 }
    ],
    rows: ctx => {
      const c = ctx.cond, mag = c.magnetize > 0 ? c.magnetize * ctx.S : 1;
      const tick = (ctx.base(/^Magnetic base damage$/) + (c.target ? ctx.base(/extra damage to targeted Magnetize/) : 0)) / 3 * ctx.S * mag;
      const per = Math.min(ctx.base(/shields per hit cap/), ctx.base(/^shields per hit$/) * ctx.S * 3);
      return [
        { label: 'Damage per tick', value: tick, unit: '', damageTypes: ['Magnetic'], formula: '(base + extra on Magnetize\'s target) / 3 x Strength x Magnetize x Strength' },
        { label: 'Damage over the 3 ticks', value: 3 * tick, unit: '', damageTypes: ['Magnetic'] },
        { label: 'Shields restored from ' + c.enemies + ' enemies', value: per * c.enemies, unit: '', formula: 'per enemy: min(cap, per hit x Strength x 3 ticks)' }
      ];
    },
    notes: ['Enemies walking in during the cast take the remaining ticks. Shields can go into Overshields.']
  };
  // Infernalis: 1,500 on cast, then per second over duration x Duration; Catenach's slow is capped at 95% (190% Strength).
  R.Infernalis = {
    caps: [{ row: /^Catenach Slow$/, max: 95, note: 'reached at 190% Strength' }],
    rows: ctx => [{ label: 'Heat over the whole duration', value: (ctx.base(/Heat damage on cast/) + ctx.base(/^Heat damage per second$/) * ctx.base(/^Duration$/) * ctx.D) * ctx.S, unit: '', damageTypes: ['Heat'], formula: '(cast + per second x duration x Duration) x Strength' }],
    notes: ['Flight speed follows Parkour Velocity and Dodge Speed (multiplying each other), not Movement Speed. Catenach chains 5 enemies and passes on 100% of damage dealt to any of them.'],
    helminthNotes: ['Replacing Infernalis keeps Catenach, but at its default numbers.']
  };
  R['Seeking Fire'] = { reviewed: true, notes: ['Each missile deals 300 Blast on impact and 40 around it, numbers no mod changes; with Energy Shell up they add Heat. In open landscapes the tracking range is a tenth.'] };
  R['Tharros Strike'] = {
    caps: [{ row: /^defense reduction$/, max: 100, note: 'reached at 200% Strength' }],
    notes: ['The shield strip takes a share of the current maximum, so repeated casts take less; the armour strip is of the total. Struck enemies are open to finishers for 2 s.']
  };
  // Thumper: explosions (rate a second x Duration, as the page tags it) for duration x Duration, each base x Strength; the
  // base damage is in the page's text only (the table's Strength marks), and up to 4 Thumpers combine.
  R.Thumper = {
    conditions: [{ key: 'stacked', label: 'Thumpers combined', unit: '', min: 1, max: 4, step: 1, default: 1 }],
    rows: ctx => {
      const m = ctx.ability.marks && ctx.ability.marks.strength && ctx.ability.marks.strength[0];
      const hit = Array.isArray(m) && m.length === 4 ? m[ctx.rank] * ctx.S : NaN;
      const n = ctx.base(/explosion frequency/) * ctx.D * ctx.base(/barrage duration/) * ctx.D;
      return [
        { label: 'Each explosion', value: hit * ctx.cond.stacked, unit: '', damageTypes: ['Blast'], formula: 'base x Strength x Thumpers combined (up to 4)' },
        { label: 'Explosions over the barrage', value: n, unit: '', formula: 'rate x Duration x duration x Duration' }
      ];
    },
    notes: ['A Thumper landing within another\'s radius refreshes it and adds to its damage, up to 4 times. Damage falls off with distance. In open landscapes the radii are a tenth.']
  };
  // Vial Rush: each pool deals (Cold + imbued) x Strength a second for its duration x Duration; Cold procs count 3 stacks.
  R['Vial Rush'] = {
    rows: ctx => [{ label: 'Damage from one pool over its time', value: (ctx.base(/^Cold damage per second$/) + ctx.base(/imbued elemental damage per second/)) * ctx.S * ctx.base(/residue duration/) * ctx.D, unit: '', damageTypes: ['Cold'], formula: '(Cold + imbued) per second x Strength x duration x Duration' }],
    notes: ['It costs no energy and then cools down for 5 s. Its Cold procs count as 3 stacks each for Lavos\' passive.'],
    helminthNotes: ['Helminth version: the same 0 cost, 5 s cooldown and 3 Cold stacks, without the hold to imbue Cold.']
  };
  // Warding Halo (page): health = (base + armour multiplier x total armour + absorbed x 2.5) x Strength ((1000 + 2.5 x 870) x
  // 1.3 = 4,127.5); the table scales each part by Strength on its own, so the rule works from the page's base numbers.
  R['Warding Halo'] = {
    conditions: [
      { key: 'armor', label: 'Nezha\'s total armour', unit: '', min: 0, max: 100000, step: 5, default: 175 },
      { key: 'absorbed', label: 'Damage absorbed while invulnerable', unit: '', min: 0, max: 100000000, step: 100, default: 0 }
    ],
    rows: ctx => [{ label: 'Halo health', value: (ctx.base(/^base health$/) + ctx.base(/^armor multiplier$/) * ctx.cond.armor + ctx.cond.absorbed * ctx.base(/absorption multiplier/)) * ctx.S, unit: '',
      formula: '(base + multiplier x armour + absorbed x 2.5) x Strength' }],
    notes: ['It takes 90% of the damage aimed at Nezha and makes him immune to status effects; a hit bigger than what is left goes to Nezha but cannot take him under 2 health.']
  };

  // ---- Railjack battle avionics (session s31) -------------------------------------------------------------------
  // Numbers per mod rank from each page's rank table; Strength, Duration, Range and Efficiency here are the Railjack's
  // own battle stats (reactor and Intrinsics), not the Warframe's. Pages read 2026-11-25.
  // Countermeasures: a cast within 4 s of the last doubles the cost, up to 8x after 4 casts (5 / 10 / 20 / 40).
  R.Countermeasures = {
    conditions: [{ key: 'casts', label: 'Casts in the 4 s before this one', unit: '', min: 0, max: 10, step: 1, default: 0 }],
    rows: ctx => {
      const cost = ctx.base(/^Energy Cost$/), mult = Math.pow(2, Math.min(3, ctx.cond.casts));
      return [{ label: 'Energy cost of this cast', value: cost * mult, unit: '', formula: 'cost x 2 per cast in the last 4 s, up to 8x' }];
    },
    notes: ['The flares last Duration x their duration and move at 70 m/s; neither the cost nor the number of flares changes with the Railjack\'s stats.']
  };
  // Particle Ram: damage a second while flying forward; the page: "150% increased damage during a Vector Maneuver, and
  // 200% when launched", **read as x1.5 and x2** of the shown damage (the wording could also mean +150% / +200%).
  R['Particle Ram'] = {
    rows: ctx => {
      const lo = ctx.base(/^Min Radiation Damage\/s$/) * ctx.S, hi = ctx.base(/^Max Radiation Damage\/s$/) * ctx.S;
      return [
        { label: 'During a Vector Maneuver', value: lo * 1.5, unit: '/s', damageTypes: ['Radiation'], formula: 'min ' + Math.round(lo * 1.5) + ' - max ' + Math.round(hi * 1.5) + ' (x1.5, assumed reading)' },
        { label: 'Launched (deactivated)', value: lo * 2, unit: '/s', damageTypes: ['Radiation'], formula: 'min ' + Math.round(lo * 2) + ' - max ' + Math.round(hi * 2) + ' (x2, assumed reading)' }
      ];
    },
    notes: ['The page gives the Vector Maneuver and launch bonuses as "150% increased" and "200%"; Pantheon reads them as 1.5x and 2x the damage shown.']
  };
  // Phoenix Blaze: channelled; the drain follows Duration the other way (more Duration, less drain), like a Warframe's.
  R['Phoenix Blaze'] = {
    adjust: (ctx, rows) => {
      for (const r of rows) if (/^Energy Drain\/s$/.test(r.label) && r.base != null) { r.value = r.base / ctx.D; r.factor = 1 / ctx.D; r.note = 'drain / Duration'; }
      return rows;
    },
    notes: ['It drains energy until switched off, even after leaving the Railjack. The fire trail lasts 5 s. The explosion comes when it is switched off.']
  };
  // Shatter Burst: explosions (the page's frequency, **read as a second**) over duration x Duration; 50% linear falloff.
  R['Shatter Burst'] = {
    rows: ctx => {
      const hit = ctx.base(/^Blast Damage$/) * ctx.S, n = ctx.base(/^Explosion Frequency$/) * ctx.base(/^Duration$/) * ctx.D;
      return [
        { label: 'Explosions over its duration', value: n, unit: '', formula: 'frequency (read as a second) x duration x Duration' },
        { label: 'One explosion at its edge', value: hit * 0.5, unit: '', damageTypes: ['Blast'], formula: '50% linear falloff over the radius' }
      ];
    },
    notes: ['The page does not say over what time "explosion frequency" counts; Pantheon reads it as explosions a second.']
  };
  // Seeker Volley: missiles x damage x Strength (Universal Weapon Bonuses add too; Pantheon does not model those).
  R['Seeker Volley'] = {
    rows: ctx => [{ label: 'The whole volley', value: ctx.base(/^Missiles Fired$/) * ctx.base(/^Damage$/) * ctx.S, unit: '', formula: 'missiles x damage x Strength, every missile hitting' }],
    notes: ['Damage also follows Universal Weapon Bonuses (not modelled). The number of missiles follows no stat.']
  };
  // Void Hole: Cold damage a second x Strength over duration x Duration.
  R['Void Hole'] = {
    rows: ctx => [{ label: 'Damage over its duration', value: ctx.base(/^Damage\/s$/) * ctx.S * ctx.base(/^Duration$/) * ctx.D, unit: '', damageTypes: ['Cold'], formula: 'damage a second x Strength x duration x Duration' }],
    notes: ['Enemies inside cannot move or fire.']
  };
  R['Blackout Pulse'] = { reviewed: true, notes: ['Disables enemy fighters for 25 s and Crewships for 10 s; one more pulse for each enemy the first pulse hit. Its cost follows the Tactical Intrinsic (rank 6) and battle Efficiency, shown only in a mission.'] };
  R.Tether = { reviewed: true, notes: ['Tethered enemies take the vulnerability from Railjack weapons and explode with Blast when killed; the number tethered follows no stat.'] };
  R['Munitions Vortex'] = { reviewed: true, notes: ['It soaks up enemy projectiles and gives the damage back in its explosion when it ends or is switched off.'] };

  // ---- Focus ways the pages flag (session s31) ---------------------------------------------------------------------
  // Their numbers are fixed per rank (no ability stats); the flagged lines change none of them, so they are notes.
  R['Energy Pulse'] = { notes: ['More energy orbs picked up while it runs add their regeneration together.'] };
  R['Protective Sling'] = { notes: ['Defense objects and Necramechs get no invulnerability from it but recover 500 health over 5 s; that does not add to other healing of objects.'] };
  R['Squad Regen'] = { notes: ['On the Operator it adds to Void Regen, up to 100 health a second together.'] };
  R['Power Spike'] = { notes: ['It wears off with the Combo Duration, which mods such as Body Count, Drifting Contact and Gladiator Rush lengthen.'] };
  R['Lethal Levitation'] = { notes: ['When its duration runs out every stack goes at once.'] };
  R['Opening Slam'] = { notes: ['It doubles only the base combo gain, not combo chance from mods.'] };
  R['Amp Spike'] = { notes: ['It does not use up the Combo Multiplier.'] };
  R['Tempered Benison'] = { notes: ['It shares its stack limit with Health Conversion: 5 motes between the two buffs.'] };
  R['Inner Might'] = { notes: ['It seems to cast as if at 200% Efficiency, once per recharge; it does nothing for Lavos, who uses no energy.'] };
  // ---- Brysko (2026-12-19, the wiki's pages as read that day) -----------------------------------------------------
  R['Blood Gambit'] = {
    caps: [{ row: /^Damage Distribution/, max: 90, note: 'reached at 180% Strength' }, { row: /^Multishot Max/, max: 200, note: 'reached at 267% Strength' },
      { row: /^Corecracker Multishot/, max: 400, note: 'reached at 267% Strength' }],
    notes: ['Its Multishot adds to Multishot mods such as Barrel Diffusion.'],
    helminthNotes: ['A Helminth Eclipse, Roar or Xata\'s Whisper on Brysko can only replace Blood Gambit.']
  };
  R.Takedown = { caps: [{ row: /^damage redirection/, max: 100, note: 'reached at 200% Strength' }] };
  R['No Quarter'] = { notes: ['When the buff times out, one stack is lost and the buff starts again.'] };
})(typeof window !== 'undefined' ? window : globalThis);
