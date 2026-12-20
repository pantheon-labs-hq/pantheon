// Pantheon engine: a Warframe loadout's Overguard, Warframe by Warframe (s57, 2026-12-02). Pure functions: no file,
// network or page access. Load after abilities.js.
//
// The owner (2026-12-02): "some warframes like Dante, Narin, Frost and Temple with their augments, can regenerate
// overguard without needing it to be depleted. Dante has regenerating overguard at a specific rate for a limited duration
// for every kill he gets. Narin regenerates her shields before it goes into her overguard pool. Rhino does need for it to
// be depleted to recast his overguard. Look closely at Rhino's loadout configuration for the synergies that go into his
// iron skin multipliers. Same for Frost. Be sure to account for the multipliers that change the overguard values, as
// well as the respective overguard pool each Warframe has to work with."
//
// Each source is one of three kinds:
//   pool    held at once and recast only once it breaks (Iron Skin); it can be topped up while it holds only by what
//           says so (Reinforcing Stomp)
//   adds    each cast or event adds to what is held, up to the cap, without waiting for it to break (Light Verse,
//           Icy Avalanche, Rhythm Guard, Naraemagi past full shields)
//   regen   Overguard a second for a while after an event (Final Verse's Triumph: each kill or assist)
// The numbers, by source (wiki ability rows at rank 3 as Pantheon ships them, and the game's own augment text):
//   Iron Skin     (1,200 + 2.5 x armour) x Strength (ability-rules.js's Iron Skin rule, from its page). Armour is the
//                 build's total (frame, Steel Fiber, Umbral Fiber with its set, Archon shards, Arcane...), and Ironclad
//                 Charge's "Each enemy hit increases Rhino's Armor Rating by 50% for 10s" multiplies it by 1 + 0.5 per
//                 enemy the Charge hit, x Strength (the owner, 2026-12-02: "Ironclad charge does scale with power
//                 strength"), when Iron Skin is cast inside those 10 s. Reinforcing Stomp: "Iron Skin Health is
//                 replenished by 4% for each enemy affected", each Stomp. No cap.
//   Light Verse   + 350 x Strength each cast, cap 15,000 x Strength.
//   Final Verse   Triumph: + 3,000 x Strength on cast, then + 100 x Strength a second for 2 s after each kill or assist,
//                 cap 15,000 x Strength.
//   Naraemagi     75 x Strength for each Cold stack absorbed; it "takes all cold stacks currently on an enemy" (the
//                 owner), taken as Cold's most, 10 (status.js), on each enemy hit: shields first, and only past full
//                 shields Overguard; cap 15,000 x Strength.
//   Icy Avalanche (Frost's augment) "60 Overguard per enemy hit. Overguard increases by 20% of your Armor once per
//                 enemy": 60 + 0.2 x armour for each enemy the Avalanche hits. Frost's armour counts his passive ("50
//                 Armor per enemy afflicted with Cold Status within Affinity Range"), with every enemy near taken as
//                 afflicted (a judgement). x Strength (the owner: "Icy avalanche does scale with power strength"). The
//                 text names no cap: none is applied.
//   Rhythm Guard  (Temple's augment) "Gain 100 Overguard when using an Ability on the Backbeat. Amount doubles up to 1600
//                 per Beat, but resets if the Beat is missed": every cast on the beat (the owner: "Assume player lands on
//                 backbeat consistently"), so after five casts each gives 1,600.
// Event rates come from the caller (the uptime engine's: kills a minute, enemies hit a cast, enemies near, casts a minute).
'use strict';

(function (global) {
  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const Ab = () => global.PantheonAbilities;
  const IRON_MULT = 2.5;              // Iron Skin's armour multiplier at rank 3 (ability-rules.js, from its page)
  const IRONCLAD_PER_ENEMY = 0.5;     // Ironclad Charge: +50% armour for each enemy hit
  const REINFORCE_PER_ENEMY = 0.04;   // Reinforcing Stomp: 4% of Iron Skin a enemy affected
  const AVALANCHE_FLAT = 60, AVALANCHE_ARMOR = 0.2;   // Icy Avalanche
  const FROST_ARMOR_PER_COLD = 50;    // Frost's passive
  const COLD_STACKS = 10;             // Cold's most stacks on an enemy (status.js): what Naraemagi takes from each
  const RHYTHM_START = 100, RHYTHM_TOP = 1600;        // Rhythm Guard

  // An Eximus's Overguard at a level (wiki, Enemy Level Scaling, read 2026-12-02): base 12, q = level - 1, the lower curve
  // 1 + 0.0015 q^4 and the upper 1 + 260 q^0.9, blended by a smoothstep between q 45 and 50.
  function eximusOverguard(level) {
    const q = Math.max(0, num(level) - 1), f1 = 1 + 0.0015 * Math.pow(q, 4), f2 = 1 + 260 * Math.pow(q, 0.9);
    const t = Math.max(0, Math.min(1, (q - 45) / 5)), s = t * t * (3 - 2 * t);
    return 12 * (f1 + (f2 - f1) * s);
  }
  const CIRCUMVENT_SHARE = 0.5, CIRCUMVENT_CAP = 10000;   // Arcane Circumvent at rank 5 (wiki)
  const FORTIFIER_PER = 1 / 100, FORTIFIER_X = 8, FORTIFIER_CAP = 15000;   // Secondary Fortifier (wiki)
  const DEPLOYER_OG = 2000, DEPLOYER_COOLDOWN = 60;   // the Archgun Deployer (wiki)

  // A row of an ability at rank 3 by its label, scaled by Strength when the row scales with it.
  function rowValue(ability, label, strength, tab) {
    const rows = ((ability && ability.stats) || []).filter(r => label.test(r.label || '') && (tab == null || r.tab === tab));
    if (!rows.length) return null;
    const r = rows[0], v = Ab() && Ab().valueAt ? Ab().valueAt(r, 3) : (Array.isArray(r.values) ? r.values[r.values.length - 1] : null);
    if (v == null) return null;
    return r.scalesWith === 'strength' ? v * num(strength || 1) : v;
  }

  // o: { frame, table (the wiki ability table), strength (1.3 = 130%), armor (the build's total), maxShield, mods (the
  //      names fitted: augments are read from here), helminth ({ ability }), rates ({ killsPerMinute, enemiesHitPerCast,
  //      enemiesNear, castsPerMinute }), castsOf (name -> casts a minute; the uptime engine's), casts (all casts a
  //      minute), shieldLoss (shields or health lost a second under fire), outOfFire (the share of the time out of fire),
  //      duration (Ability Duration, 1.3 = 130%), maxHealth, arcanes (the Warframe's arcane names), archgun (true when
  //      an Archgun is carried), secondary ({ arcane, dps }: the secondary's arcane and its damage a second), level (the
  //      enemies' level) }. rates may carry overguardedRollsPerMinute and overguardedShare (the share of the time the
  //      secondary fires at Overguarded enemies).
  // Returns { sources: [{ name, kind, pool, perCast, perSecond, cap, refill, multipliers: [text], how }], held (what
  // the pools hold at once), perSecond (what adds and regenerates a second), cap (the highest cap, or null) }.
  function plan(o) {
    const c = o || {}, t = c.table || {}, A = t.abilities || {}, F = (t.frames || {})[c.frame] || {};
    const S = num(c.strength) || 1, R = c.rates || {}, mods = new Set(c.mods || []);
    const kit = new Set(F.abilities || []);
    if (c.helminth && c.helminth.ability) kit.add(c.helminth.ability);
    const hits = Math.max(0, num(R.enemiesHitPerCast)), near = Math.max(0, num(R.enemiesNear)), kills = Math.max(0, num(R.killsPerMinute));
    const castsOf = n => (typeof c.castsOf === 'function' ? num(c.castsOf(n)) : num(R.castsPerMinute));
    const r0 = x => Math.round(x).toLocaleString(PantheonFormat.locale()), pct = x => Math.round(x * 100) + '%';
    const sources = [];

    if (kit.has('Iron Skin')) {
      const base = rowValue(A['Iron Skin'], /^base Overguard$/i, 1) || 1200;
      const ironclad = mods.has('Ironclad Charge') ? 1 + IRONCLAD_PER_ENEMY * S * hits : 1;
      const armor = num(c.armor) * ironclad;
      const pool = (base + IRON_MULT * armor) * S;
      const multipliers = ['Ability Strength ' + pct(S), 'armour ' + r0(num(c.armor)) + ' x ' + IRON_MULT];
      if (ironclad > 1) multipliers.push('Ironclad Charge: armour x' + (Math.round(ironclad * 100) / 100) + ' (+50% x ' + pct(S) + ' Strength for each of ' + hits + ' enemies hit by the Charge, Iron Skin cast within its 10 s)');
      const src = { name: 'Iron Skin', kind: 'pool', pool, perCast: pool, perSecond: 0, cap: null, refill: 'recast once it breaks', multipliers,
        how: '(' + r0(base) + ' + ' + IRON_MULT + ' x ' + r0(armor) + ' armour) x ' + pct(S) + ' Strength = ' + r0(pool) };
      if (mods.has('Reinforcing Stomp') && kit.has('Rhino Stomp')) {
        const share = Math.min(1, REINFORCE_PER_ENEMY * hits), stomps = castsOf('Rhino Stomp');
        src.perSecond = share * pool * stomps / 60;
        src.refill = 'recast once it breaks; each Rhino Stomp tops it up';
        src.multipliers.push('Reinforcing Stomp: ' + pct(share) + ' of it back each Stomp (' + hits + ' enemies), ' + (Math.round(stomps * 10) / 10) + ' Stomps a minute');
      }
      sources.push(src);
    }
    if (kit.has('Light Verse')) {
      const gain = rowValue(A['Light Verse'], /^Overguard gain$/i, S), cap = rowValue(A['Light Verse'], /^Overguard cap$/i, S);
      if (gain) sources.push({ name: 'Light Verse', kind: 'adds', pool: 0, perCast: gain, perSecond: gain * castsOf('Light Verse') / 60, cap, refill: 'each cast adds, up to the cap',
        multipliers: ['Ability Strength ' + pct(S)], how: r0(gain) + ' a cast, cap ' + (cap ? r0(cap) : 'none') });
    }
    if (kit.has('Final Verse')) {
      const a = A['Final Verse'];
      const gain = rowValue(a, /^Overguard gain$/i, S, 'Triumph'), cap = rowValue(a, /^Overguard cap$/i, S, 'Triumph');
      const regen = rowValue(a, /^Overguard regen on kills and assists$/i, S, 'Triumph'), timer = rowValue(a, /^Overguard regen timer$/i, 1, 'Triumph') || 2;
      // Each kill or assist starts (or restarts) the timer: the regeneration runs for the share of the time kills keep it going.
      const up = Math.min(1, kills / 60 * timer);
      if (gain || regen) sources.push({ name: 'Final Verse (Triumph)', kind: 'regen', pool: 0, perCast: gain || 0, perSecond: (regen || 0) * up + (gain || 0) * castsOf('Final Verse') / 60, cap,
        refill: 'regenerates for ' + timer + ' s after each kill or assist, without breaking', multipliers: ['Ability Strength ' + pct(S), Math.round(kills) + ' kills a minute keep it going ' + pct(up) + ' of the time'],
        how: r0(regen || 0) + ' a second for ' + timer + ' s after each kill or assist, plus ' + r0(gain || 0) + ' when cast; cap ' + (cap ? r0(cap) : 'none') });
    }
    if (kit.has('Naraemagi')) {
      const a = A.Naraemagi, per = rowValue(a, /^Shields Restored or Overguard granted$/i, S), cap = rowValue(a, /^Overguard Cap$/i, S);
      if (per) {
        // Under fire the shields take what is lost first; out of fire (the share of the time the shields sit full) all of
        // it goes to Overguard.
        const gain = per * COLD_STACKS * hits * castsOf('Naraemagi') / 60, loss = Math.max(0, num(c.shieldLoss)), calm = Math.max(0, Math.min(1, num(c.outOfFire)));
        sources.push({ name: 'Naraemagi', kind: 'adds', pool: 0, perCast: per * COLD_STACKS * hits, perSecond: (1 - calm) * Math.max(0, gain - loss) + calm * gain, cap, refill: 'fills shields first, then Overguard, up to the cap',
          multipliers: ['Ability Strength ' + pct(S), hits + ' enemies a cast, ' + COLD_STACKS + ' Cold stacks each (all of them, at their most)'],
          how: r0(per) + ' for each Cold stack absorbed, ' + (Math.round(gain * 10) / 10) + ' a second, less the ' + (Math.round(loss * 10) / 10) + ' shields a second lost under fire (all of it out of fire, ' + pct(calm) + ' of the time); cap ' + (cap ? r0(cap) : 'none') });
      }
    }
    if (kit.has('Avalanche') && mods.has('Icy Avalanche')) {
      const passive = /^Frost/.test(c.frame || '') ? FROST_ARMOR_PER_COLD * near : 0, armor = num(c.armor) + passive;
      const perCast = hits * (AVALANCHE_FLAT + AVALANCHE_ARMOR * armor) * S;
      sources.push({ name: 'Icy Avalanche', kind: 'adds', pool: 0, perCast, perSecond: perCast * castsOf('Avalanche') / 60, cap: null, refill: 'each cast adds, without breaking',
        multipliers: ['Ability Strength ' + pct(S), 'armour ' + r0(armor) + (passive ? ' (with ' + r0(passive) + ' from Frost\'s passive: ' + near + ' enemies with Cold near)' : '') + ' x 20%', hits + ' enemies hit a cast'],
        how: hits + ' x (60 + 20% of ' + r0(armor) + ' armour) x ' + pct(S) + ' = ' + r0(perCast) + ' a cast; the text names no cap' });
    }
    if (mods.has('Rhythm Guard')) {
      const casts = num(c.casts) || num(R.castsPerMinute);
      sources.push({ name: 'Rhythm Guard', kind: 'adds', pool: 0, perCast: RHYTHM_TOP, perSecond: RHYTHM_TOP * casts / 60, cap: null, refill: 'each cast on the Backbeat adds, doubling from ' + RHYTHM_START + ' to ' + RHYTHM_TOP,
        multipliers: [Math.round(casts * 10) / 10 + ' casts a minute, every one on the Backbeat'], how: RHYTHM_START + ' doubling each beat to ' + RHYTHM_TOP + ' a cast; a missed beat starts again at ' + RHYTHM_START });
    }
    // (s57, the owner: "Yes add them") Six more, from the wiki table and the augments' own text.
    const calm = Math.max(0, Math.min(1, num(c.outOfFire))), loss = Math.max(0, num(c.shieldLoss));
    // Health first: under fire what is lost is healed first and only the rest is Overguard; out of fire all of it.
    const pastFull = gain => (1 - calm) * Math.max(0, gain - loss) + calm * gain;
    if (kit.has('Psychic Bolts')) {
      // Nyx (wiki, Psychic Bolts, read 2026-12-02): 6 bolts, each striking an enemy; "Each Enemy can only have defenses
      // stolen once", so each Overguarded enemy struck gives the steal once. Only Overguarded enemies (Eximus) give any:
      // how many a cast strikes is rates.overguardedPerCast (1 unless set: a judgement, it depends on the mission).
      const a = A['Psychic Bolts'], steal = rowValue(a, /^Overguard steal$/i, S), cap = rowValue(a, /^Overguard steal cap$/i, S);
      const bolts = rowValue(a, /^number of bolts$/i, 1) || 6, og = Math.min(bolts, R.overguardedPerCast != null ? Math.max(0, num(R.overguardedPerCast)) : 1);
      if (steal) sources.push({ name: 'Psychic Bolts', kind: 'adds', pool: 0, perCast: steal * og, perSecond: steal * og * castsOf('Psychic Bolts') / 60, cap, refill: 'each cast takes Overguard once from each Overguarded enemy its bolts strike, up to the cap',
        multipliers: ['Ability Strength ' + pct(S), og + ' Overguarded ' + PantheonFormat.word(og, 'enemy (an Eximus)', 'enemies') + ' struck of ' + bolts + ' bolts'], how: r0(steal) + ' from each Overguarded enemy struck, once each; nothing from enemies without Overguard; cap ' + (cap ? r0(cap) : 'none') });
    }
    if (kit.has('Recompense')) {
      // Kullervo: each dagger that strikes heals; at full health it gives Overguard instead. 10 daggers, at most 3 an enemy.
      const a = A.Recompense, per = rowValue(a, /^or Overguard per dagger hit$/i, S), cap = rowValue(a, /^max Overguard$/i, S);
      const daggers = Math.min(rowValue(a, /^daggers$/i, 1) || 10, (rowValue(a, /^daggers max per enemy$/i, 1) || 3) * hits);
      if (per) {
        const gain = per * daggers * castsOf('Recompense') / 60;
        sources.push({ name: 'Recompense', kind: 'adds', pool: 0, perCast: per * daggers, perSecond: pastFull(gain), cap, refill: 'heals first; at full health each dagger strike gives Overguard, up to the cap',
          multipliers: ['Ability Strength ' + pct(S), daggers + ' daggers striking (' + hits + ' enemies, at most 3 each)'],
          how: r0(per) + ' a dagger, ' + r0(per * daggers) + ' a cast; under fire the health lost (' + (Math.round(loss * 10) / 10) + ' a second) is healed first, out of fire (' + pct(calm) + ' of the time) all of it is Overguard; cap ' + (cap ? r0(cap) : 'none') });
      }
    }
    if (kit.has('Final Stand') && mods.has('Intrepid Stand')) {
      // Styanax: "Each javelin that damages an enemy grants 60 Overguard to Styanax" (30 to allies), x Strength (the
      // owner, 2026-12-02). 30 javelins x Duration; each taken to damage an enemy (they explode over 6 m: a judgement).
      const jav = (rowValue(A['Final Stand'], /^number of javelins$/i, 1) || 30) * (num(c.duration) || 1), per = 60 * S;
      sources.push({ name: 'Intrepid Stand', kind: 'adds', pool: 0, perCast: per * jav, perSecond: per * jav * castsOf('Final Stand') / 60, cap: null, refill: 'each javelin that damages an enemy adds',
        multipliers: ['Ability Strength ' + pct(S), Math.round(jav) + ' javelins (30 x ' + pct(num(c.duration) || 1) + ' Duration), each damaging an enemy'], how: '60 x ' + pct(S) + ' x ' + Math.round(jav) + ' javelins = ' + r0(per * jav) + ' a cast; no cap named' });
    }
    if (kit.has('Fire Blast') && mods.has('Healing Flame')) {
      // Ember: "Each enemy hit heals by 25 to 50 depending on current Immolation level. With Ember, over healing grants you
      // Overguard." Immolation taken at its top (50), x Strength (the owner, 2026-12-02).
      const heal = 50 * S, gain = heal * hits * castsOf('Fire Blast') / 60;
      sources.push({ name: 'Healing Flame', kind: 'adds', pool: 0, perCast: heal * hits, perSecond: pastFull(gain), cap: null, refill: 'heals first; healing past full health is Overguard',
        multipliers: ['Ability Strength ' + pct(S), hits + ' enemies hit, 50 each at full Immolation'], how: '50 x ' + pct(S) + ' x ' + hits + ' = ' + r0(heal * hits) + ' a cast; the health lost under fire is healed first; no cap named' });
    }
    if (kit.has('Rumblers') && mods.has('Rumbled')) {
      // Atlas (wiki, Rumbled, read 2026-12-02): Overguard "that scales off Atlas' modded health", 300% of max health, its
      // "Health multiplier ... is affected by Ability Strength"; it lasts 45 s or until destroyed.
      const pool = 3 * num(c.maxHealth) * S;
      if (pool > 0) sources.push({ name: 'Rumbled', kind: 'pool', pool, perCast: pool, perSecond: 0, cap: null, refill: 'lasts 45 s or until it breaks; recast Rumblers',
        multipliers: ['Ability Strength ' + pct(S), 'max health ' + r0(num(c.maxHealth)) + ' x 300%'], how: '300% x ' + pct(S) + ' of ' + r0(num(c.maxHealth)) + ' max health = ' + r0(pool) + ' (Rock Armor)' });
    }
    // (s57, the owner: "Add all of these sources") Arcane Circumvent, the Archgun Deployer, Secondary Fortifier.
    const arcanes = new Set(c.arcanes || []), level = c.level != null ? num(c.level) : 100;
    if (arcanes.has('Arcane Circumvent')) {
      // "Rolling ... stealing a percentage of enemy Armor, Shields, and Overguard from each one" (50% at rank 5), "Against
      // Overguard, the cap is 10,000" (wiki, read 2026-12-02). Only Overguarded enemies (Eximus) give any: one roll into
      // one every 30 s unless set (a judgement).
      const og = eximusOverguard(level), per = Math.min(CIRCUMVENT_CAP, CIRCUMVENT_SHARE * og);
      const rolls = R.overguardedRollsPerMinute != null ? Math.max(0, num(R.overguardedRollsPerMinute)) : 2;
      sources.push({ name: 'Arcane Circumvent', kind: 'adds', pool: 0, perCast: per, perSecond: per * rolls / 60, cap: CIRCUMVENT_CAP, refill: 'each roll into an Overguarded enemy takes 50% of its Overguard, up to the cap',
        multipliers: ['an Eximus at level ' + level + ' holds ' + r0(og) + ' Overguard', rolls + ' rolls into one a minute'],
        how: '50% of ' + r0(og) + ' = ' + r0(CIRCUMVENT_SHARE * og) + ', held to the cap of ' + r0(CIRCUMVENT_CAP) + ' a roll' });
    }
    if (c.archgun) {
      // "The player will also receive 2000 Overguard, which has a cooldown of 60 seconds; recasting will also not grant
      // more than 2000 Overguard" (wiki, Archgun Deployer, read 2026-12-02).
      sources.push({ name: 'Archgun Deployer', kind: 'pool', pool: DEPLOYER_OG, perCast: DEPLOYER_OG, perSecond: 0, cap: DEPLOYER_OG, refill: 'on deploying the Archgun, at most once every ' + DEPLOYER_COOLDOWN + ' s',
        multipliers: ['an Archgun carried'], how: r0(DEPLOYER_OG) + ' on deployment' });
    }
    const sec = c.secondary || null;
    if (sec && sec.arcane === 'Secondary Fortifier') {
      // "steals 1 point of Overguard per 100 damage and deals increased damage to Overguard" (x8 at rank 5), cap 15,000 (wiki,
      // read 2026-12-02). Damage counts only against Overguarded enemies: their share of the secondary's fire is a judgement.
      const dps = Math.max(0, num(sec.dps)), share = R.overguardedShare != null ? Math.max(0, Math.min(1, num(R.overguardedShare))) : 0.25;
      sources.push({ name: 'Secondary Fortifier', kind: 'adds', pool: 0, perCast: 0, perSecond: dps ? dps * FORTIFIER_X * share * FORTIFIER_PER : 0, cap: FORTIFIER_CAP, refill: 'the secondary\'s damage to Overguard, 1 for every 100, up to the cap',
        multipliers: [dps ? r0(dps) + ' damage a second' + (sec.name ? ' from ' + sec.name : '') + ' (the Loadout tab\'s secondary, reloads counted)' : 'the secondary\'s damage is not known here: put it on the Loadout tab', 'x' + FORTIFIER_X + ' against Overguard', pct(share) + ' of its fire at Overguarded enemies'],
        how: dps ? r0(dps) + ' x ' + FORTIFIER_X + ' x ' + pct(share) + ' / 100 = ' + (Math.round(dps * FORTIFIER_X * share * FORTIFIER_PER * 10) / 10) + ' a second' : 'needs the secondary\'s damage a second' });
    }
    const held = sources.reduce((s, x) => s + num(x.pool), 0);
    const perSecond = sources.reduce((s, x) => s + num(x.perSecond), 0);
    const caps = sources.map(x => x.cap).filter(x => x != null);
    return { sources, held, perSecond, cap: caps.length ? Math.max(...caps) : null };
  }
  // The names of the sources plan() works out itself, so a sweep entry of the same name is not counted twice.
  const HANDLED = ['Iron Skin', 'Light Verse', 'Final Verse', 'Naraemagi', 'Icy Avalanche', 'Rhythm Guard', 'Reinforcing Stomp', 'Ironclad Charge', 'Psychic Bolts', 'Recompense', 'Intrepid Stand', 'Healing Flame', 'Rumbled', 'Arcane Circumvent', 'Secondary Fortifier'];

  const api = { plan, rowValue, eximusOverguard, HANDLED, IRON_MULT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonOverguard = api;
})(typeof window !== 'undefined' ? window : globalThis);
