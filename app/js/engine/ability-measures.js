// Pantheon engine: what each ability of a Warframe build does for each playstyle, as numbers (plan 20 step 2e,
// session s42; the sub-playstyles of plan 20 section 4, the card words of 20b section 2). Pure functions, no file or
// network access. Uses PantheonAbilities (scaled rows, rules, tags) and, when given, PantheonUptime (how often the
// build can cast).
//
// What an ability does comes from the wiki: its tags (PantheonAbilities.tags: wiki type lists, page categories, row
// words), its description and its number rows. How much comes from its rows at rank 3 with the build's Strength,
// Duration and Range: the labelled row for the effect, else the ability's main (unlabelled) Strength, Duration or Range
// row. Every part is weighted by how often the build can keep the ability going (uptime: its own energy against what
// the wanted abilities need) and how much of the time it is up (duration x casts a minute).
// Enemies reached: BASELINE.enemiesPerSquareMetre x the area (pi r^2), at most BASELINE.crowdCap; an assumption said
// in layer 3, as the uptime engine's rates are.
'use strict';

(function (global) {
  // (s57) gunfireShare: the share of enemy damage that is projectiles (what dodging or redirecting them is worth);
  // drawFireShare: the share of enemy fire a decoy draws away; both judgements, said on the card. exaltedSeconds: how
  // long an exalted weapon with no duration of its own counts as out each cast.
  const BASELINE = { enemiesPerSquareMetre: 0.02, crowdCap: 20, castsPerMinute: 6, restShare: 0.25, gunfireShare: 0.6, drawFireShare: 0.5, exaltedSeconds: 10 };
  // Abilities that bring extra loot (a hand list; each ability's wiki page, 2026-11-25).
  const LOOT = {
    Desecrate: 'rolls the drop table again on corpses (54% at rank 3), with a Health Orb chance',
    Prowl: 'steals loot from enemies while invisible (100% at rank 3)'
  };
  const HARD = /\b(stun|sleep|asleep|freez|frozen|knock(?:down|back|ed)|lift|ragdoll|suspend|immobili|petrif|charm|mind control|entangle|paraly|tether|hold)/i;

  // ---- (s57 shakedown) Which rows are an ability's damage, and how much one cast deals ----
  // The game's damage types; the wiki also files Overguard, Stagger, Freeze, Sleep and the like as "types" on rows
  // that are not damage (Naraemagi's 15,000 Overguard cap was counted as damage).
  const DAMAGE_TYPE = /^(Impact|Puncture|Slash|Heat|Cold|Electricity|Toxin|Blast|Radiation|Gas|Magnetic|Viral|Corrosive|Void|Tau|True|Finisher)$/;
  // A row that names damage but is not damage dealt: buffs, caps, shares, chances, growth and the like.
  // (Lavos' "imbued elemental damage" is the held cast's other version of the same hit, not more of it.)
  const NOT_DAMAGE = /vulnerab|bonus|reduction|status|multiplier|absorb|capture|conver|redirect|\bcap\b|stored|copied|percentage|to health|threshold|chance|growth|increase|decay|falloff|distribution|buff|immunit|resist|copy|reflect|restor|per status|per enemy in range|per Radiation status|on marked|to Overguard|added (gun|melee)|imbued|boosted|\bmax(imum)? (stored )?damage\b/i;
  const PER_SECOND = /per second|per sec\b|\/\s*s(ec)?\b|\/second|damage \/ s/i;
  // The meaningful words of a label, to pair a damage row with the duration row it belongs to.
  const WORDS_SKIP = new Set(['damage', 'second', 'per', 'duration', 'base', 'total', 'heat', 'cold', 'toxin', 'blast', 'slash', 'impact', 'puncture', 'radiation', 'viral', 'corrosive', 'magnetic', 'electricity', 'void', 'true', 'and', 'the', 'with', 'tau']);
  const wordsOf = s => String(s || '').toLowerCase().split(/[^a-z]+/).filter(w => w.length >= 4 && !WORDS_SKIP.has(w));
  // [{ row, perCast, types, dot, seconds, count }]: each damage row with what one cast deals through it.
  // channelled: the ability is held (Sol Gate, Danse Macabre, Effigy): damage a second with no duration of its own is
  // counted for BASELINE.exaltedSeconds.
  function damageRows(rows, name, channelled) {
    const out = [], hand = HAND[name] || {};
    const durationRows = rows.filter(r => r.unit === 's' && r.value != null && (r.field === 'duration' || /duration|lifetime|lifespan/i.test(r.label || '')) && !/invulnerab|buff duration|cooldown|delay|window|stun|blind|slow|freeze|sleep|status|mark|debuff|knockdown/i.test(r.label || ''));
    const mainDuration = durationRows.find(r => !r.label) || null;
    for (const r of rows) {
      const label = r.label || '';
      // (A row labelled with its damage type alone counts too: Radial Disarm's "Impact".)
      if (r.value == null || !(r.value > 0) || r.scalesWith !== 'strength' || !(/damag/i.test(label) || DAMAGE_TYPE.test(label.trim())) || NOT_DAMAGE.test(label)) continue;
      if (r.unit === '%' || r.unit === 'x' || r.unit === 'm') continue;
      const types = (r.damageTypes || []).filter(t => DAMAGE_TYPE.test(t));
      if ((r.damageTypes || []).length && !types.length) continue;
      if (hand.skipRow && hand.skipRow.test(label)) continue;
      let v = valueOf(r), dot = PER_SECOND.test(label + ' ' + (r.unit || '')), seconds = 1;
      // Per tick: "per half second", "/0.25s", or "per tick / interval / pulse" with the interval row beside it.
      const tick = /per half second/i.test(label) ? 0.5 : (/\/\s*(0?\.\d+)\s*s/i.exec(label) || [])[1];
      const perTick = /per (tick|interval|pulse)\b/i.test(label);
      if (tick) { v = v / Number(tick); dot = true; }
      else if (perTick) {
        const iv = rows.find(x => x.unit === 's' && /interval|tick/i.test(x.label || '') && x.value > 0 && !/cooldown/i.test(x.label || ''));
        if (iv) { v = v / valueOf(iv); dot = true; }
      }
      if (dot) {
        // How long it keeps dealing it: the duration row it shares a word with, else the unlabelled duration, else the
        // only duration the ability has, else one second (Fusion Strike's laser is not its 15 s fallout).
        const own = wordsOf(label), paired = durationRows.find(x => x.label && wordsOf(x.label).some(w => own.includes(w)));
        const pick = paired || mainDuration || (durationRows.length === 1 ? durationRows[0] : null);
        seconds = hand.dotSeconds != null ? hand.dotSeconds : pick ? valueOf(pick) : channelled ? BASELINE.exaltedSeconds : 1;
      }
      // "per javelin", "per dagger hit", "per dart": times how many there are.
      let count = 1;
      const per = (/per (\w+)/i.exec(label.replace(/per (second|sec|tick|interval|pulse|half second|hit)\b/gi, '')) || [])[1];
      if (per && !/enemy|target|status/i.test(per)) {
        const stem = per.toLowerCase().replace(/s$/, ''), n = rows.find(x => x !== r && x.value != null && !x.unit && new RegExp('^(number of )?' + stem + 's?$', 'i').test(x.label || ''));
        if (n) count = valueOf(n);
      }
      if (hand.count != null) count = hand.count;
      out.push({ row: r, perCast: v * seconds * count, types, dot, seconds, count });
    }
    return out;
  }

  // ---- (s57 shakedown) The hand table: what the rows alone cannot say, ability by ability ----
  // Each entry is read from the ability's wiki page (2026-12-06) and says why. Fields:
  //   perCast: damage one cast deals (a number, or (rows) -> number) in place of the rows' sum; skipRow: damage rows
  //   to leave out; dotSeconds / count: for every damage row; enemies: how many it reaches;
  //   evade: share of incoming gunfire avoided (with BASELINE.gunfireShare); drawFire: draws enemy fire away;
  //   weapon: { mult, line } a buff to the Warframe's own weapons; squadStrength: Ability Strength given to allies (%);
  //   note: what is assumed.
  const rowVal = (rows, re) => { const r = rows.find(x => re.test(x.label || '')); return r ? valueOf(r) : 0; };
  const HAND = {
    // Damage per second with its own per-tick twin (Effigy lists both "damage/tick" and "damage/second").
    Effigy: { skipRow: /damage\/tick/i, note: 'its damage a second while it stands' },
    // The streams' 15,000 Tau a second hit what they pass through; the page gives no time for the streams, so they
    // count 1.5 s (a judgement), with each enemy's detonation and the convergence explosion. The fallout deals none.
    'Fusion Strike': { perCast: rows => rowVal(rows, /^laser/i) * 1.5 + rowVal(rows, /enemy detonation/i) + rowVal(rows, /convergence explosion/i), enemies: 6, note: 'the streams counted for 1.5 s: the wiki gives no time for them (a judgement)' },
    // 30,000 Viral every 0.15 s "to all enemies in its path" while a Kaithe touches them (wiki); a Kaithe charging at
    // 15 m/s stays on an enemy about two intervals, and the five spread over about six enemies (judgements).
    "Rakhali's Cavalry": { perCast: rows => rowVal(rows, /Viral damage per interval/i) * 2, enemies: 6, note: 'two 0.15 s intervals on each enemy a Kaithe passes, about six enemies (a judgement)' },
    // Five charges, each 5,000 Slash on its target and 1,000 a second for 4 s in a 10 m radius (about six enemies):
    // the total spread over those six.
    "Ulfrun's Descent": { perCast: rows => (rowVal(rows, /Slash damage on target/i) / 6 + rowVal(rows, /Slash damage per second$/i) * 4) * 5, enemies: 6, note: 'five charges, each on a group of about six', weapon: { mult: 1 } },
    // 30 javelins, each 1,500 on its direct hit and 1,500 in a 6 m explosion (about 2.3 enemies): the total spread over them.
    'Final Stand': { perCast: rows => 30 * (rowVal(rows, /direct hit per javelin/i) / 2.3 + rowVal(rows, /explosion per javelin/i)), enemies: 2.3 },
    // A spore's damage a second starts at 10 and grows 2 a second for each infected enemy, up to 7 (wiki): with 7 for
    // 10 s it averages 10 + 2 x 7 x 5 = 80 a second.
    Spores: { perCast: rows => (rowVal(rows, /^initial damage/i) + rowVal(rows, /damage growth per enemy/i) * 7 * 5) * 10, note: 'seven infected enemies for 10 s (a judgement)' },
    // Slash Dash strikes with Exalted Blade's damage (wiki): 250 at rank 3, times Strength, chaining through about four.
    // (2026-12-20, weapon-coded abilities B3) With the modded Exalted Blade given (opts.borrowed['Slash Dash'], from
    // borrowedHit): its average hit with its mods, crits and arcanes, times Slash Dash's combo multiplier (its rule's
    // row: 2.75x at 12x combo); W Slash_Dash, read 2026-12-20: it takes Exalted Blade's stats, melee mods and arcanes.
    // Without it, an unmodded Exalted Blade: 250 x Strength, times the same combo multiplier (the page: every strike
    // is multiplied by it, +25% a combo step; since 2026-12-20, it was 250 x Strength alone).
    'Slash Dash': { perCast: (rows, s, x) => {
      const b = x && x.borrowed, combo = ((x && x.extra) || []).find(r => /^Combo damage multiplier/i.test(r.label || '')), by = (combo && Number(combo.value)) || 1;
      return (b && b.avgHit > 0 ? b.avgHit : 250 * ((s && s.strength) || 1)) * by;
    }, enemies: 4, note: 'Exalted Blade\'s 250 a strike at the combo multiplier, about four enemies chained (a judgement)' },
    // Thread contact and star bounces deal 25 x the dice roll (wiki); three dice average 10.5.
    Kumihimo: { perCast: rows => rowVal(rows, /thread contact damage/i) * 10.5, enemies: 4, note: 'an average dice roll of 10.5 (a judgement)' },
    // Projectiles redirected or dodged.
    Elude: { evade: 1, note: 'every projectile, while Baruuk is not attacking' },
    Turbulence: { evade: 1, note: 'every projectile aimed at Zephyr' },
    'Razorwing': { evade: 0.5 },
    // The mirror stops what comes at Garuda from the front: half of the gunfire (a judgement).
    'Dread Mirror': { evade: 0.5, note: 'blocks gunfire from the front, counted as half of it (a judgement)' },
    'The Vast Untime': { evade: 0.75 },
    // Abilities that make enemies shoot something else.
    Decoy: { drawFire: true }, Molt: { drawFire: true }, Mallet: { drawFire: true }, 'Rally Point': { drawFire: true }, 'Astral Shell': { drawFire: true },
    // Buffs to the Warframe's own weapons the rows name in their own words.
    'Toxic Lash': { weapon: rows => ({ mult: 1 + rowVal(rows, /added gun damage/i) / 100, line: 'Adds ' + Math.round(rowVal(rows, /added gun damage/i)) + '% Toxin damage to guns, ' + Math.round(rowVal(rows, /added melee damage/i)) + '% to melee' }) },
    Metamorphosis: { weapon: rows => ({ mult: 1 + rowVal(rows, /^damage bonus/i) / 100, line: 'Day Form: ' + Math.round(rowVal(rows, /^damage bonus/i)) + '% more damage' }) },
    'Shooting Gallery': { weapon: rows => ({ mult: 1 + rowVal(rows, /damage bonus/i) / 100, line: Math.round(rowVal(rows, /damage bonus/i)) + '% more damage to the ally it is on, Mesa first' }) },
    Prowl: { weapon: rows => ({ mult: 1 + rowVal(rows, /headshot bonus/i) / 100 * 0.5, line: Math.round(rowVal(rows, /headshot bonus/i)) + '% more headshot damage while invisible (counted for half the hits)' }) },
    Navigator: { weapon: rows => ({ mult: 1 + (rowVal(rows, /maximum multiplier/i) - 1) * 0.5, line: 'A guided projectile grows to ×' + rowVal(rows, /maximum multiplier/i) + ' damage (counted at half)' }) },
    // Reaches the rows cannot tell: Pull's 6 m pull radius (its 25 m is how far it targets), Shock's target and its five
    // chain links, Catalyze's nine probes spreading out, Sea Snares' five globules holding one enemy each for 12 s.
    Pull: { enemies: 6 }, Shock: { enemies: 6 }, Catalyze: { enemies: 9 },
    // The area that is hit, where the first range row is how far it reaches: Fusion Strike's 10 m explosion (not its
    // 30 m streams), Lantern's 8 m explosion (not its 20 m attract radius), Mercy's Kiss's one target (40 m leap),
    // Axios Javelin's 15 m implosion (50 m throw).
    Lantern: { enemies: 4 }, "Mercy's Kiss": { enemies: 1 }, 'Axios Javelin': { enemies: 14 },
    // Blade Storm's damage is its marks' finishers, which its clones deliver.
    'Blade Storm': { noExalted: true },
    // Danse Macabre is held: its beams' damage a second for 10 s, over about four enemies swept (a judgement).
    'Danse Macabre': { dotSeconds: 10, enemies: 4, note: 'held for 10 s, about four enemies in its beams (a judgement)' },
    // Ballistic Battery releases what it stored on the next shot: up to its cap once a cast.
    'Ballistic Battery': { perCast: rows => rowVal(rows, /max stored damage/i), enemies: 1, note: 'the stored damage at its cap, released on one shot' },
    'Sea Snares': { count: 5, dotSeconds: 12, enemies: 1, note: 'five globules, each on one enemy for its 12 s' },
    // The shadows' own health and shield bonuses are theirs, not Nekros's.
    // (Wave E round 4 [17], 2026-12-18) Abilities that had no number. Allies that fight for you are counted as fighters
    // times their damage multiplier, for the share of the time they are out (a measure of its own, "Allies that fight":
    // their own damage depends on what they copy and is not known here):
    //   Shadows of the Dead: 7 shadows at +150% damage (x2.5): 17.5; they lose 3% health a second, so last about 33 s.
    //   Lethal Progeny: one type at a time, 3 Conculysts (the largest attacking group: 3 Ortholysts, 1 Summulyst, 6
    //     Choralysts that do not attack) at x2.5 damage: 7.5 (assumed: the cast summons the group's maximum).
    //   Celestial Twin: one twin at x0.5 damage (x3 on the target Wukong marks): 0.5.
    // Teleport: a finisher on the enemy reached at +200% finisher damage (a weapon's finisher: x3 of it). Reunite: Sevagoth
    // goes back to his Shadow's place (moving fast). Rift Surge: a surged enemy that leaves the Rift banishes the
    // enemies within 5 m for 18 s, counted once a cast (a judgement). Omamori's blocks are in survival.js.
    // Ulfrun's Descent: its "damage bonus on kill" (200%) is the lunge's own, not a weapon buff (it was read as x3).
    'Shadows of the Dead': { noBonus: true, fighters: rows => ({ count: rowVal(rows, /shadow copies/i), mult: 1 + rowVal(rows, /damage bonus/i) / 100, seconds: 100 / Math.max(1, rowVal(rows, /health decay/i)), line: c => c.count + ' shadows fight for you at +' + Math.round((c.mult - 1) * 100) + '% damage' }) },
    'Lethal Progeny': { fighters: rows => ({ count: rowVal(rows, /max Conculysts/i), mult: rowVal(rows, /^damage multiplier$/i), line: c => c.count + ' Sentients fight for you at x' + c.mult + ' damage' }), note: 'counted as its 3 Conculysts, the largest group that attacks' },
    'Celestial Twin': { fighters: rows => ({ count: 1, mult: rowVal(rows, /^damage multiplier$/i), line: c => 'A twin fights for you at x' + c.mult + ' damage (x' + rowVal(rows, /mark damage multiplier/i) + ' on a marked target)' }) },
    Teleport: { finisher: rows => 1 + rowVal(rows, /finisher damage/i) / 100 },
    Reunite: { moves: 'Takes Sevagoth back to his Shadow' },
    'Rift Surge': { banish: rows => ({ radius: rowVal(rows, /banish radius/i), seconds: rowVal(rows, /banish duration/i) }), note: 'a surged enemy leaving the Rift banishes the enemies within its 5 m, counted once a cast (a judgement)' },
    // Ability Strength given to allies (and Equinox's own Provoke, Nidus's Link).
    'Pacify & Provoke': { squadStrength: rows => rowVal(rows, /Ability Strength bonus/i) },
    'Parasitic Link': { squadStrength: rows => rowVal(rows, /strength bonus/i) },
    'Symphony of Mercy': { squadStrength: rows => rowVal(rows, /Power of The Seven bonus/i) },
    Brightbonnet: { squadStrength: rows => rowVal(rows, /^bonus$/i) }
  };

  // (Wave E round 4 [18], 2026-12-18) Holding enemies still is no longer the same for every kind of hold: a sleep ends
  // when the enemy is hit (counted at 0.75), a charm or mind control turns the enemy to fight on your side (1.25), a
  // banish takes enemies out of the fight but leaves them able to hurt anyone in the Rift (0.75); every other hold (a
  // stun, knockdown, freeze, lift, petrify...) counts 1. Judgements, said on the card.
  const CC_WEIGHTS = [[/sleep|asleep/i, 0.75], [/charm|mind control/i, 1.25], [/banish/i, 0.75]];
  const ccWeight = word => { const w = CC_WEIGHTS.find(([re]) => re.test(word || '')); return w ? w[1] : 1; };
  const Ab = () => global.PantheonAbilities;
  const pickRow = (rows, field, re) => rows.find(r => r.field === field && r.value != null && (!re ? !r.label : re.test(r.label || ''))) || null;
  const valueOf = r => (r == null ? null : Array.isArray(r.values) && r.values.length ? Math.max(...r.values) : r.value);

  // One ability's parts. stats: the build's ability stats. opts: { rank (3), helminth, conditions, share (0-1, the
  // build's energy share), castsPerMinute (for this ability), squad (count support), rates (BASELINE overrides) }.
  function measure(ability, stats, opts) {
    const a = ability || {}, o = opts || {}, A = Ab();
    const res = A ? A.withRules(a, o.rank == null ? 3 : o.rank, stats, { helminth: !!o.helminth, conditions: o.conditions }) : { rows: [], extra: [] };
    const rows = res.rows || [], extra = res.extra || [];
    const tags = A ? A.tags(a).map(t => t.tag) : [];
    const cats = a.categories || [];
    const desc = String(a.description || '');
    const words = desc + ' ' + rows.map(r => r.label || '').join(' ');
    const share = o.share == null ? 1 : Math.max(0, Math.min(1, o.share));
    // Main numbers: the effect's radius, duration and strength.
    // (s57 shakedown) A reach that is not an area (a cast, seek, teleport, dash or throw range) is not where enemies
    // are hit: an ability with no area row reaches one enemy (it was 20 for Tribute's 35 m aura range and Wrathful
    // Advance's 25 m teleport).
    const NOT_AREA = /cast range|target(ing)? range|seek|travel|distance|teleport|dash|lunge|throw|placement|pounce|swallow|grab range|link|steal|leap|recall|beam length|charge|flight|wave range|spawn range/i;
    const radiusRow = rows.find(r => r.field === 'range' && r.unit === 'm' && /radius|area|aura|range$|cone|length/i.test(r.label || '') && !NOT_AREA.test(r.label || '')) || pickRow(rows, 'range');
    // A cone (an angle row beside it): its length is the reach (Dark Verse's "enemy target range"), and the area is the
    // cone's share of the circle (Ice Wave's 45 degrees over 20 m reaches about 3 enemies, not 20).
    const angleRow = rows.find(r => /angle|cone|FOV/i.test(r.label || '') && r.value > 0 && r.value <= 360 && !/aim|homing|seek|deflect|divert|evasion|dive/i.test(r.label || '') && /°|deg|°|^\W$/.test(r.unit || '°'));
    const coneRow = angleRow && !radiusRow ? rows.find(r => r.field === 'range' && r.unit === 'm' && /target range|wave distance|range$|length/i.test(r.label || '') && !/cast range|teleport/i.test(r.label || '')) : null;
    const coneShare = angleRow && (coneRow || /cone|length/i.test((radiusRow && radiusRow.label) || '')) ? Math.min(1, valueOf(angleRow) / 360) : 1;
    const radius = valueOf(radiusRow || coneRow) || 0;
    // The main duration: the unlabelled row, else the longest labelled one (Molecular Prime: the 30 s prime, not the wave).
    const durRows = rows.filter(r => r.field === 'duration' && r.unit === 's' && r.value != null && /duration|lasts/i.test(r.label || ''));
    const duration = valueOf(pickRow(rows, 'duration')) || (durRows.length ? Math.max(...durRows.map(valueOf)) : 0);
    const mainStrength = pickRow(rows, 'strength');
    const B = Object.assign({}, BASELINE, o.rates || {});
    const hand = HAND[a.name] || {};
    const enemies = hand.enemies != null ? hand.enemies : Math.min(B.crowdCap, Math.max(1, B.enemiesPerSquareMetre * Math.PI * radius * radius * coneShare));
    const perMinute = o.castsPerMinute != null ? o.castsPerMinute : duration ? 60 / duration : B.castsPerMinute;
    const upShare = duration ? Math.min(1, duration * perMinute / 60) : 0;   // share of the time its effect is on
    const parts = [];
    // A part the build can't afford (energy share 0) is kept at 0 so the card still says what the ability does.
    const add = (spoke, part, value, unit, line, extraFields) => { if (value != null && Number.isFinite(value) && (value > 0 || (share === 0 && value === 0))) parts.push(Object.assign({ spoke, part, value, unit, line }, extraFields || {})); };

    // ---- Ability damage ----
    let perCast = 0;
    const types = new Set();
    for (const d of damageRows(rows, a.name, !!a.channelled)) { perCast += d.perCast; d.types.forEach(t => types.add(t)); }
    // An exalted weapon (Artemis Bow, Peacemaker, Primal Fury...) whose rows give no damage of their own: its own hit
    // times its attacks a second while it is out, unmodded (forKit gives o.exalted from the wiki's weapon table; the
    // weapon planners count its mods). Blade Storm's clones are in its finisher rows already.
    // (The larger of the two: Artemis Bow's row is one arrow's 240, its weapon the whole volley; Blade Storm's clones
    // are its finisher rows, hand.noExalted.)
    if (!hand.noExalted && o.exalted && o.exalted.total > 0) perCast = Math.max(perCast, o.exalted.total * (o.exalted.perSecond || 1) * (duration || B.exaltedSeconds));
    const borrowed = o.borrowed && o.borrowed[a.name] ? o.borrowed[a.name] : null;
    if (hand.perCast != null) perCast = typeof hand.perCast === 'function' ? hand.perCast(rows, stats, { extra, borrowed }) : hand.perCast;
    if (perCast) {
      const holds = cats.some(c => /Percentage Based Damage|Enemy Level Based Damage|High Scalability|Exalted Weapon/.test(c));
      add('Ability damage', 'Direct and area damage', perCast * enemies * perMinute / 60 * share, 'damage a second to the crowd',
        'About ' + Math.round(perCast).toLocaleString(PantheonFormat.locale()) + ' damage a cast' + (radius ? ', to enemies within ' + Math.round(radius) + ' m' : '') + (borrowed && borrowed.from ? ' (with ' + borrowed.from + ' as built)' : ''), { perCast, enemies, types: [...types] });
      if (holds) add('Ability damage', 'Holding up at high level', 1, 'yes', 'Keeps up on Steel Path');
    }
    // Enemy debuffs (counted for weapons too).
    const strip = rows.filter(r => /armou?r (reduction|strip|remov)|armou?r.*drain|defense reduction/i.test(r.label || '') && r.unit === '%').map(valueOf);
    const vuln = rows.filter(r => /vulnerab|damage taken/i.test(r.label || '') && r.unit === '%').map(valueOf);
    if (strip.length) add('Ability damage', 'Weakening enemies', Math.min(100, Math.max(...strip)) / 100 * share, 'armour removed', Math.max(...strip) >= 100 ? 'Removes all armour' : 'Removes ' + Math.round(Math.max(...strip)) + '% of armour', { debuff: 'armour' });
    if (vuln.length) add('Ability damage', 'Weakening enemies', Math.max(...vuln) / 100 * share * (upShare || 1), 'more damage taken', 'Enemies take ' + Math.round(Math.max(...vuln)) + '% more damage', { debuff: 'vulnerability' });
    else if (cats.includes('Damage Vulnerability')) parts.push({ spoke: 'Ability damage', part: 'Weakening enemies', value: null, unit: 'more damage taken', line: 'Makes enemies take more damage', debuff: 'vulnerability' });

    // ---- Weapon power: the frame's buffs to weapons ----
    // A buff to weapons: Roar's rule row, a row that names weapons ("weapon and melee damage bonus", "Void damage bonus"
    // on Xata's Whisper, "Viral damage buff"), or the unlabelled Strength row of an ability whose text gives increased
    // damage or speaks of weapons.
    const ruleMult = extra.find(x => /faction damage multiplier|weapon damage multiplier/i.test(x.label || '') && x.unit === 'x');
    const weaponText = /weapon|increased damage|increases? (the )?damage of|extra damage|attacks deal|\bguns?\b/i.test(desc) && !/reduc/i.test(desc.split(/\n/).find(l => /damage/i.test(l)) || '');
    // Not a buff to your weapons: a row about another ability ("... from Redline"), the controlled enemy's bonus (Mind
    // Control's "initial damage bonus"), what damage is converted into, caps, and critical rows (listed apart below).
    const notBuff = /abilit|overguard|cap|reduction|from |initial|convert|crit|base damage|ramp|per (hit|bounce|status|enemy)|spark|Mote/i;
    // (s52) Not the buff either: a row about armour that only names a weapon ("Scorn armor bonus per melee weapon kill"
    // was read as Vex Armor's weapon buff, +15%), and a row that is a rate of gain (per health or shield point lost,
    // per kill) and not the bonus itself. When several rows are left, the one that gives the most the buff reaches
    // ("Fury max damage bonus", 275%) is the buff.
    const notTheBonus = /armou?r|\/[HS]P\b|per (health|shield) point|per [a-z ]*kill/i;
    // (A row that boosts another of the Warframe's abilities, "... for Kinetic Plating", is not a weapon buff.)
    const buffRows = rows.filter(r => r.unit === '%' && !/\b(for|to) [A-Z][a-z]+/.test(r.label || '') && (/weapon|melee damage bonus|damage buff/i.test(r.label || '') || (/damage bonus/i.test(r.label || '') && weaponText)) && !notBuff.test(r.label || '') && !notTheBonus.test(r.label || ''));
    const buffRow = buffRows.find(r => /\bmax\b/i.test(r.label || '')) || buffRows[0]
      || (mainStrength && mainStrength.unit === '%' && weaponText ? mainStrength : null);
    const handWeapon = typeof hand.weapon === 'function' ? hand.weapon(rows) : hand.weapon || null;
    const mult = handWeapon ? handWeapon.mult : ruleMult ? ruleMult.value : buffRow ? 1 + valueOf(buffRow) / 100 : null;
    if (mult && mult > 1) add('Weapon power', 'Weapon buffs', 1 + (mult - 1) * (upShare || 1) * share, 'x weapon damage', handWeapon && handWeapon.line ? handWeapon.line : 'Your weapons deal ×' + (Math.round(mult * 100) / 100) + ' damage (' + (a.name || '') + ')', { multiplier: mult });
    const speed = rows.find(r => /fire rate|attack speed/i.test(r.label || '') && r.unit === '%');
    if (speed) add('Weapon power', 'Weapon buffs', 1 + valueOf(speed) / 100 * (upShare || 1) * share, 'x fire rate', 'Fires and swings ' + Math.round(valueOf(speed)) + '% faster');
    // Critical buffs to weapons (Cathode Grace, Grave Spirit): said, and counted as a share of crit added.
    // (s57) Only a crit that reaches weapons: its row names them, or the ability speaks of weapons and the row is not the
    // ability's own hit (Tornado's multiplier, Breach Surge's sparks, Sporespring's bounces, Celestial Clash's hits).
    const crit = rows.find(r => /crit/i.test(r.label || '') && r.unit === '%' && !/doom|on kill|enem|abilit|spark|initial|bounce|matched|flechette|multiplier|per |cap/i.test(r.label || '')
      && (/weapon|melee|gun/i.test(r.label || '') || /weapon/i.test(desc)));
    if (crit) add('Weapon power', 'Weapon buffs', valueOf(crit) / 100 * (upShare || 1) * share, /damage/i.test(crit.label) ? 'critical damage added' : 'critical chance added',
      'Raises weapon critical ' + (/damage/i.test(crit.label) ? 'damage' : 'chance') + ' by ' + Math.round(valueOf(crit)) + '%');

    // ---- Crowd control ----
    // (s57) A hold the ability is for: its description says so, or a row times it ("stun duration"); the word in a row
    // about something else ("Knockdown radius" on Grave Spirit) is not enough.
    const holds = HARD.test(desc) || rows.some(r => HARD.test(r.label || '') && r.unit === 's');
    const isCC = tags.includes('Crowd Control') || holds || /\bslow|blind|disarm|pull/i.test(words);
    if (isCC) {
      const secOf = re => { const r = rows.find(x => re.test(x.label || '') && x.unit === 's'); return r ? valueOf(r) : duration; };
      const held = s => enemies * Math.min(1, (s || 0) * perMinute / 60) * share;
      if (holds) { const s = secOf(HARD), w = ccWeight((desc.match(HARD) || rows.map(r => (r.label || '').match(HARD)).find(Boolean) || [''])[0]); add('Crowd control', 'Holding enemies still', held(s || 2) * w, 'enemies held at once', 'Holds up to ' + Math.round(enemies) + ' enemies still' + (s ? ' for ' + Math.round(s) + ' s' : '')); }
      const slowRow = rows.find(r => /slow/i.test(r.label || '') && r.unit === '%');
      if (slowRow || cats.includes('Slow')) { const pct = slowRow ? valueOf(slowRow) : null; add('Crowd control', 'Slows', (pct || 30) / 100 * enemies * (upShare || 1) * share, 'enemies slowed (weighted)', 'Slows enemies' + (pct ? ' by ' + Math.round(pct) + '%' : '') + (radius ? ' within ' + Math.round(radius) + ' m' : '')); }
      if (cats.includes('Grouping') || /\bpull|vortex|draws? enemies|gather/i.test(desc)) add('Crowd control', 'Grouping', enemies * share, 'enemies grouped a cast', 'Pulls enemies into one spot every ' + Math.round(60 / perMinute) + ' s');
      if (/\bblind/i.test(words)) add('Crowd control', 'Blind and disarm', held(secOf(/blind/i)), 'enemies blinded at once', 'Blinds enemies' + (radius ? ' within ' + Math.round(radius) + ' m' : '') + (duration ? ' for ' + Math.round(secOf(/blind/i)) + ' s' : ''));
      if (/\bdisarm/i.test(words)) add('Crowd control', 'Blind and disarm', enemies * share, 'enemies disarmed a cast', 'Disarms enemies' + (radius ? ' within ' + Math.round(radius) + ' m' : ''));
    }

    // ---- Support (squad play) ----
    const forAllies = /\ball(y|ies)\b|squad|teammate/i.test(desc) || rows.some(r => /all(y|ies)|squad|affinity/i.test(r.label || ''));
    if (forAllies) {
      if (mult && mult > 1) add('Support', 'Buffs for the squad', mult, 'x ally weapon damage', 'Gives allies ' + Math.round((mult - 1) * 100) + '% more damage' + (radius ? ' within ' + Math.round(radius) + ' m' : ''));
      else if (tags.includes('Support') && !tags.includes('Survival')) parts.push({ spoke: 'Support', part: 'Buffs for the squad', value: null, unit: '', line: 'Buffs allies' + (radius ? ' within ' + Math.round(radius) + ' m' : '') });
    }
    // (s57) Ability Strength given to allies (Provoke, Power of The Seven, Brightbonnet, Parasitic Link).
    const squadStrength = typeof hand.squadStrength === 'function' ? hand.squadStrength(rows) : hand.squadStrength;
    if (squadStrength > 0) add('Support', 'Buffs for the squad', squadStrength / 100 * (upShare || 1) * share, 'Ability Strength for allies', 'Gives allies +' + Math.round(squadStrength) + '% Ability Strength');
    for (const e of o.entries || []) {
      if (e.scope === 'self' || e.name !== a.name) continue;
      for (const g of e.gives || []) {
        if (g.unit !== 'per-second' && g.unit !== 'flat') continue;
        const ps = g.unit === 'per-second' ? g.amount * (upShare || 1) : g.amount * perMinute / 60;
        if (g.resource === 'health' || g.resource === 'shield') add('Support', 'Healing and shields for others', ps * share, (g.resource === 'health' ? 'health' : 'shields') + ' a second to allies', 'Heals allies ' + Math.round(ps) + ' a second');
        if (g.resource === 'energy') add('Support', 'Energy for the squad', ps * share, 'energy a second to allies', 'Gives allies ' + (Math.round(ps * 10) / 10) + ' energy a second');
      }
    }

    // (Wave E round 4 [17]) The hand table's parts for abilities whose rows give no plain number.
    const fighters = typeof hand.fighters === 'function' ? hand.fighters(rows) : null;
    if (fighters && fighters.count > 0 && fighters.mult > 0) {
      const up = fighters.seconds ? Math.min(1, fighters.seconds * perMinute / 60) : (upShare || 1);
      add('Ability damage', 'Allies that fight', fighters.count * fighters.mult * up * share, 'fighters (x their damage)', fighters.line(fighters));
    }
    if (typeof hand.finisher === 'function') { const x = hand.finisher(rows); add('Weapon power', 'Weapon buffs', x, 'x finisher damage', 'Finishes the enemy it reaches at ×' + Math.round(x * 100) / 100 + ' finisher damage'); }
    if (typeof hand.banish === 'function') {
      const bn = hand.banish(rows), n = Math.min(B.crowdCap, Math.max(1, B.enemiesPerSquareMetre * Math.PI * bn.radius * bn.radius));
      add('Crowd control', 'Holding enemies still', n * Math.min(1, bn.seconds * perMinute / 60) * share * ccWeight('banish'), 'enemies held at once', 'Banishes the enemies within ' + Math.round(bn.radius) + ' m for ' + Math.round(bn.seconds) + ' s when a surged enemy leaves the Rift');
    }
    if (hand.moves && !tags.includes('Mobility')) add('Utility', 'Moving fast', 1, 'yes', hand.moves);

    // ---- Utility ----
    if (LOOT[a.name]) add('Utility', 'Farming and loot', 1, 'yes', 'Extra loot: ' + LOOT[a.name]);
    if (tags.includes('Stealth') && /invisib/i.test(words)) add('Utility', 'Stealth', (upShare || 1) * share, 'share of the time invisible', 'Invisible ' + Math.round((upShare || 1) * share * 100) + '% of the time');
    if (tags.includes('Mobility')) add('Utility', 'Moving fast', 1, 'yes', 'Fast movement ability');
    if (tags.includes('Perception')) add('Utility', 'Seeing enemies and loot', radius || 1, 'm seen', 'Shows enemies' + (radius ? ' within ' + Math.round(radius) + ' m' : ''));

    return { name: a.name || '', tags, parts, radius, duration, enemies, perMinute, upShare, share, note: hand.note || '' };
  }

  // A whole kit. b: { table, frame, abilityStats, byKey (buildStats' bonuses for one ability slot), helminth: { ability, slot }, uptime (PantheonUptime.evaluate result,
  // optional), entries (the sustain sweep's, for heals and energy to allies), squad (count Support; default true) }.
  // Returns { abilities: [measure()], spokes: { name: { parts: { part: { value, unit, lines, from } }, best } } }.
  // (2026-12-20, weapon-coded abilities B5) A measure with the ability buffs that reach its damage (Roar on all ability
  // damage, Vex Armor on Chroma's own, ...: PantheonLoadout.abilityDamageBuffs, only those switched on): its "Direct
  // and area damage" part and damage a cast multiplied, its line saying by what. buffs: PantheonLoadout.abilityBuffs'
  // list with on; wcData: weapon-coded.json's content (wiki.weaponCoded). -> a new measure with damageBuffs { factor,
  // used, listed }; the measure itself when nothing reaches it.
  function withDamageBuffs(m, ability, buffs, wcData, helminth) {
    const L = global.PantheonLoadout, Ab = global.PantheonAbilities;
    if (!m || !L || !L.abilityDamageBuffs) return m;
    const a = ability || {}, hit = (m.parts || []).find(p => p.spoke === 'Ability damage' && p.part === 'Direct and area damage');
    const wc = Ab && Ab.weaponCoded ? Ab.weaponCoded(wcData, a.name) : null;
    const r = L.abilityDamageBuffs(buffs, { name: a.name, frame: a.frame, helminth: !!helminth, area: !!(hit && hit.enemies > 1) }, wc);
    if (!r.used.length && !r.listed.length) return m;
    const out = Object.assign({}, m, { damageBuffs: r });
    if (hit && r.factor !== 1) {
      const f = r.factor, by = ' (x' + (Math.round(f * 100) / 100) + ' with ' + r.used.map(u => u.ability + (u.assumed ? ', assumed' : '')).join(' and ') + ')';
      out.parts = m.parts.map(p => (p === hit ? Object.assign({}, p, { value: p.value * f, perCast: p.perCast * f, line: p.line + by }) : p));
    }
    return out;
  }
  // (2026-12-20, ability crits) The ability's damage a cast with its critical hits: its weapon-coded.json row's crit
  // (PantheonLoadout.abilityCrit, with the switched-on flat critical chance: Covenant in buffs, Arcane Avenger in
  // arcanes). The "Direct and area damage" part gets withCrits (perCast x factor) and the measure gets crit; the part's
  // value stays without crits. Without a row, the measure as it was.
  function withCrits(m, ability, buffs, wcData, arcanes) {
    const L = global.PantheonLoadout, Ab = global.PantheonAbilities;
    if (!m || !L || !L.abilityCrit || !Ab || !Ab.weaponCoded) return m;
    const wc = Ab.weaponCoded(wcData, (ability || {}).name), row = wc && (wc.rows || []).find(r => r.kind === 'weaponDamageAbility' && r.crit);
    const c = row ? L.abilityCrit(row.crit, buffs, arcanes) : null;
    if (!c) return m;
    const hit = (m.parts || []).find(p => p.spoke === 'Ability damage' && p.part === 'Direct and area damage');
    return Object.assign({}, m, { crit: c, parts: (m.parts || []).map(p => (p === hit && c.canCrit && c.modelled ? Object.assign({}, p, { withCrits: p.perCast * c.factor }) : p)) });
  }
  // (B3) b.borrowed: { abilityName: borrowedHit(...) }, an ability that strikes with a weapon as built (Slash Dash).
  // (2026-12-20, B5) b.damageBuffs (PantheonLoadout.abilityBuffs' list with on) and b.weaponCoded (wiki.weaponCoded):
  // each ability's damage with the switched-on buffs that reach it (withDamageBuffs); without them, as before.
  // (B3) What an ability that strikes with a weapon's stats borrows from that weapon as built: its average hit (a
  // PantheonWeapon.computeWeapon result's damage a hit with crits: perShot x avgCrit). from: the weapon's name.
  function borrowedHit(computed, from) {
    if (!computed || !(Number(computed.perShot) > 0)) return null;
    return { avgHit: Number(computed.perShot) * (Number(computed.avgCrit) || 1), perShot: Number(computed.perShot), critChance: Number(computed.critChance) || 0, critMultiplier: Number(computed.critMultiplier) || 1, from: from || '' };
  }
  // (2026-12-20, ability crits, the planner score) A measure from withCrits whose hit has withCrits counts it: the
  // part's value and damage a cast times the crit factor, said on its line. Without a factor, the measure as it was.
  function critScored(m) {
    const c = m && m.crit;
    if (!c || !c.canCrit || !c.modelled || !(c.factor > 0) || c.factor === 1) return m;
    return Object.assign({}, m, { parts: m.parts.map(p => (p.withCrits != null ? Object.assign({}, p, { value: p.value * c.factor, perCast: p.withCrits,
      line: p.line + ' (x' + (Math.round(c.factor * 1000) / 1000) + ' with crits)' }) : p)) });
  }
  // (2026-12-20, ability crits) b.critArcanes: [{ name, rank, on }] (the Warframe's arcanes that give abilities flat
  // critical chance, Arcane Avenger, on while counted active). With b.weaponCoded each weapon-damage ability's hit
  // counts its critical hits (withCrits, critScored), with a switched-on Covenant in b.damageBuffs.
  function forKit(b) {
    const o = b || {}, table = o.table || {}, A = table.abilities || {}, F = (table.frames || {})[o.frame] || {};
    const names = (F.abilities || []).slice();
    if (o.helminth && o.helminth.ability) names[Math.max(1, Math.min(4, Number(o.helminth.slot) || 1)) - 1] = o.helminth.ability;
    const u = o.uptime || null, B = Object.assign({}, BASELINE, o.rates || {});
    const share = u ? (u.runsOn === 'cooldown' ? 1 : Math.min(1, u.ratio)) : 1;
    const list = [];
    const Ab = global.PantheonAbilities;
    for (const [slotAt, n] of names.entries()) {
      const a = A[n];
      if (!a) continue;
      // (s57) A bonus for one ability only (Precision Intensify: the 4th; o.byKey from buildStats) counts for that slot.
      const stats = o.byKey && o.byKey[slotAt + 1] && Ab && Ab.statsForKey ? Ab.statsForKey({ stats: o.abilityStats, byKey: o.byKey }, slotAt + 1) : o.abilityStats;
      const need = u ? u.needs.find(x => x.name === n) : null;
      const cpm = need ? (need.how === 'duration' && need.duration ? 60 / need.duration : need.how === 'cast' ? B.castsPerMinute : need.how === 'cooldown' ? 60 / Math.max(1, need.cost) : null) : null;
      // (s57) An exalted weapon's own hit and attacks a second, at this build's Strength (unmodded).
      let exalted = null;
      if ((a.exalted || []).length && Ab && Ab.exaltedWeapon) {
        try {
          // (2026-12-22) Held in sustained fire: a weapon that ramps (the Regulators) at its full ramp.
          const w = Ab.exaltedWeapon(table, null, { name: a.exalted[0] }, { strength: (stats && stats.strength) || 1, ramp: 'full' });
          if (w && w.weapon) exalted = { total: (Number(w.weapon.totalDamage) || 0) * (1 + (Number(w.weapon.innateDamage) || 0)) * (Number(w.weapon.rampFactor) || 1) * (Number(w.weapon.multishot) || 1), perSecond: Number(w.weapon.fireRate) || 1 };
        } catch (e) { exalted = null; }
      }
      const m0 = Object.assign(measure(Object.assign({ name: n }, a), stats, { exalted, helminth: !!(o.helminth && o.helminth.ability === n && a.frame !== o.frame), share, castsPerMinute: cpm, entries: o.entries, rates: o.rates, borrowed: o.borrowed }), { helminth: !!(o.helminth && o.helminth.ability === n) });
      const m1 = o.damageBuffs ? withDamageBuffs(m0, Object.assign({ name: n }, a), o.damageBuffs, o.weaponCoded, m0.helminth) : m0;
      list.push(o.weaponCoded ? critScored(withCrits(m1, Object.assign({ name: n }, a), o.damageBuffs || [], o.weaponCoded, o.critArcanes || [])) : m1);
    }
    // Per spoke and part: the best ability with a smaller share of the rest (plan 20 section 7: one strong way is
    // enough; a second way still helps).
    const spokes = {};
    for (const m of list) for (const p of m.parts) {
      if (o.squad === false && p.spoke === 'Support') continue;
      const s = (spokes[p.spoke] = spokes[p.spoke] || { parts: {} });
      // One total per part and unit: weapon damage, fire rate and crits are not added together.
      const key = p.part + ' · ' + p.unit;
      const q = (s.parts[key] = s.parts[key] || { part: p.part, unit: p.unit, items: [] });
      q.items.push({ ability: m.name, value: p.value, line: p.line, helminth: m.helminth });
    }
    for (const s of Object.values(spokes)) {
      for (const q of Object.values(s.parts)) {
        const vals = q.items.map(x => x.value).filter(v => v != null).sort((x, y) => y - x);
        q.value = vals.length ? vals[0] + B.restShare * vals.slice(1).reduce((t, v) => t + v, 0) : null;
        q.lines = q.items.map(x => x.line + (x.helminth ? ' (Helminth)' : ''));
      }
    }
    return { abilities: list, spokes, share, rates: B };
  }

  // Headline words and card lines per spoke (20b section 2).
  const WORDS = {
    'Direct and area damage': 'Strong ability damage', 'Holding up at high level': 'Keeps up on Steel Path', 'Weakening enemies': 'Strips armour',
    'Weapon buffs': 'Buffs your weapons', 'Holding enemies still': 'Locks down crowds', Slows: 'Slows enemies', Grouping: 'Pulls enemies together',
    'Blind and disarm': 'Blinds enemies', 'Buffs for the squad': 'Buffs the squad', 'Healing and shields for others': 'Heals the squad',
    'Energy for the squad': 'Gives energy', 'Allies that fight': 'Fights beside you', 'Farming and loot': 'Extra loot', Stealth: 'Stealth', 'Moving fast': 'Moves fast', 'Seeing enemies and loot': 'Sees enemies and loot'
  };
  function card(kit) {
    const out = {};
    for (const [spoke, s] of Object.entries(kit.spokes || {})) {
      const parts = Object.entries(s.parts);
      out[spoke] = { words: [...new Set(parts.map(([, q]) => WORDS[q.part] || q.part))], lines: [].concat(...parts.map(([, q]) => q.lines)) };
    }
    const B = Object.assign({}, BASELINE, kit.rates || {});
    out.how = ['Each ability counts as often as the build can keep it going on its own energy (' + Math.round((kit.share == null ? 1 : kit.share) * 100) + '% here) and for the share of the time it is up.',
      'Enemies reached assume ' + B.enemiesPerSquareMetre + ' enemies a square metre, at most ' + B.crowdCap + '; damage is before the target\'s armour and resistances.',
      'Several abilities in one part: the best counts fully, the rest at ' + Math.round(B.restShare * 100) + '%.',
      'Holding enemies still: a sleep and a banish count 0.75 of a hold, a charm or mind control 1.25, any other hold 1 (a judgement).'];
    // (s57) What is assumed for an ability whose page gives no plain number (the hand table's notes).
    for (const m of kit.abilities || []) if (m.note) out.how.push(m.name + ': ' + m.note + '.');
    return out;
  }

  const api = { BASELINE, LOOT, HAND, CC_WEIGHTS, ccWeight, damageRows, measure, withDamageBuffs, withCrits, borrowedHit, forKit, card };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAbilityMeasures = api;
})(typeof window !== 'undefined' ? window : globalThis);
