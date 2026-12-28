// Pantheon engine: weapon maths, arsenal mode (pure functions, no file or network access).
// Rules follow docs/planning/02-codex.md sections 1-8 (tags there say how each rule was sourced).
// Inputs: a weapon from DE's ExportWeapons, mods from ExportUpgrades (their levelStats text is parsed
// here), the wiki damage-type table, and a target. Output: per-shot damage by type, rates, crit and
// status, and direct-hit DPS / time-to-kill against the target. Status damage over time is NOT counted
// in arsenal mode (that is the simulation, milestone M10); every result lists what it leaves out.
'use strict';

(function (global) {
  // The damage types come from engine/damage.js (PantheonDamage), which must be loaded first: DE's damagePerShot
  // order, the physical and primary types, and how two elements combine.
  const D = global.PantheonDamage;
  const TYPES = D.SLOTS, PHYSICAL = D.PHYSICAL, PRIMARY = D.PRIMARY, COMBINE = D.COMBINE;
  // The colour tags DE writes into a mod's text, and the damage type each stands for. A tag that is not here is a
  // damage type the game added after this was written: its line is reported as not read, never guessed at.
  const DT_TAG = { FIRE: 'Heat', FREEZE: 'Cold', ELECTRICITY: 'Electricity', POISON: 'Toxin', IMPACT: 'Impact', PUNCTURE: 'Puncture', SLASH: 'Slash',
    EXPLOSION: 'Blast', RADIATION: 'Radiation', GAS: 'Gas', MAGNETIC: 'Magnetic', VIRAL: 'Viral', CORROSIVE: 'Corrosive', RADIANT: 'Void', SENTIENT: 'Tau' };

  // Set bonuses that strengthen the set's own mods (wiki Sacrificial Set: "by 25% when both are equipped").
  const SET_BOOST = { '/Lotus/Upgrades/Mods/Sets/Sacrifice/SacrificeSetMod': 1.25 };
  const FLAT_HANDLING = { 'Beam Range': 'beamRange', 'Blast Radius': 'blastRadius', 'Melee Range': 'range', 'Bounce': 'bounce', 'Energy': 'energy' };
  const ABSOLUTE = { 'Punch Through': 'punchThrough', 'Range': 'range', 'Initial Combo': 'initialCombo', 'Combo Duration': 'comboDuration',
    'Parry Angle': 'parryAngle', 'Arcane Revive': 'arcaneRevive' };

  // ---------- Mod text -> effects ----------
  // One line of a mod's levelStats -> { stat, value } or null. Values are fractions (+165% -> 1.65).
  function parseStatLine(line) {
    let s = String(line || '').replace(/<LOWER_IS_BETTER>/g, '').trim();
    const tag = /<DT_([A-Z]+)_COLOR>/.exec(s);
    let element = tag ? DT_TAG[tag[1]] : null;
    s = s.replace(/<[^>]+>/g, '');
    // (s54) "+90% Tau": the Sensate mods announced for the Tau update. Which colour tag DE gives the line is not
    // known yet, so the word itself decides, with any tag or with none.
    if (!element && /^[+-]\d+(?:\.\d+)?% Tau\.?$/.test(s.trim())) element = 'Tau';
    let m = /^x(\d+(?:\.\d+)?) Damage to (.+)$/.exec(s);
    if (m) return { stat: 'faction', faction: m[2].trim(), value: Number(m[1]) };
    m = /^([+-]\d+(?:\.\d+)?)(%|s|m)? (.+)$/.exec(s);
    if (!m) return null;
    const rest = m[3].trim().replace(/\.$/, '');
    if (m[2] !== '%') {
      // Flat values (rivens, arcanes): only stats that are flat in the game; none of them changes arsenal damage.
      const flatName = ABSOLUTE[rest] || FLAT_HANDLING[rest];
      return flatName ? { stat: flatName, value: Number(m[1]), flat: true } : null;
    }
    const v = Number(m[1]) / 100;
    // (Wave E round 2) The Sensate mods write "+90% <DT_SENTIENT_COLOR>Tau Damage": the word "Damage" after a tagged element.
    if (element && /^(Heat|Cold|Electricity|Toxin|Impact|Puncture|Slash|Blast|Radiation|Gas|Magnetic|Viral|Corrosive|Tau)(?: Damage)?$/.test(rest)) {
      return { stat: PHYSICAL.includes(element) ? 'physical' : 'element', type: element, value: v };
    }
    // Bonuses bound to a kind of weapon (auras: "Squad receives +27% Rifle Damage"). Which weapons count as rifles for
    // Rifle Amp is taken as every primary that is not a shotgun (the wiki's wording; not checked in game).
    const bound = { 'Rifle Damage': ['Rifle', 'Bow', 'Sniper'], 'Sniper Rifle Damage': ['Sniper'], 'Shotgun Damage': ['Shotgun'], 'Pistol Damage': ['Pistol'] };
    if (bound[rest]) return { stat: 'damage', value: v, onlyClass: bound[rest] };
    const table = {
      'Damage': 'damage', 'damage': 'damage', 'Weapon Damage': 'damage', 'Melee Damage': 'damage', 'Multishot': 'multishot', 'Critical Chance': 'critChance',
      'Critical Damage': 'critDamage', 'Status Chance': 'statusChance', 'Status Duration': 'statusDuration', 'Status Damage': 'statusDamage',
      'Fire Rate': 'fireRate', 'Attack Speed': 'fireRate', 'Reload Speed': 'reloadSpeed', 'Magazine Capacity': 'magazine',
      'Ammo Maximum': 'ammoMax', 'Punch Through': 'punchThrough', 'Projectile Speed': 'projectileSpeed', 'Weapon Recoil': 'recoil',
      'Range': 'range', 'Heavy Attack Efficiency': 'heavyEfficiency',
      // Read but not part of arsenal-mode damage (headshots, heavy/slam/finisher attacks, combo, utility).
      'Zoom': 'zoom', 'Weak Point Damage': 'weakPointDamage', 'Weak Point Critical Chance': 'weakPointCritChance', 'Critical Chance on Weak Point Hits': 'weakPointCritChance',
      'Ammo Efficiency': 'ammoEfficiency', 'Magazine Reloaded/s when Holstered': 'holsterReload', 'Finisher Damage': 'finisherDamage',
      'Slam Attack Damage': 'slamDamage', 'Heavy Attack Wind Up Speed': 'windUp', 'Melee Damage on Heavy Attack': 'heavyDamage',
      'Critical Chance for Slide Attack': 'slideCritChance', 'Chance to Gain Combo Count': 'comboGainChance',
      'Additional Combo Count Chance': 'extraComboChance', 'to Headshot Multiplier': 'headshotMultiplier',
      'Primary Weapon Damage': 'damage', 'Combo Count Chance': 'extraComboChance',
      'Damage on first shot in Magazine': 'firstShotDamage',
      // Handling and survival: read, no bearing on the damage of a hit.
      'Accuracy': 'accuracy', 'Sprint Speed': 'sprintSpeed', 'Mobility': 'mobility', 'Movement Speed': 'movementSpeed', 'Dodge Speed': 'dodgeSpeed',
      'Blast Radius': 'blastRadius', 'Blast Range': 'blastRadius', 'Combo Duration': 'comboDuration', 'Life Steal': 'lifeSteal', 'Life Steal on Heavy Attack': 'lifeSteal', 'Energy Rate': 'energyRate',
      'Charge Rate': 'chargeRate', 'Beam Range': 'beamRange', 'Headshot Damage': 'headshotDamage', 'Bodyshot Damage': 'bodyshotDamage', 'Channeling Damage': 'channelingDamage',
      // Blood Rush / Weeping Wounds: x (combo multiplier - 1) (wiki Blood Rush, Weeping Wounds).
      'Critical Chance stacks with Combo Multiplier': 'critChancePerCombo', 'Status Chance per Combo Multiplier': 'statusChancePerCombo'
    };
    const bow = /\(x(\d+(?:\.\d+)?) for Bows\)$/.exec(rest);
    // "(x2 for Heavy Attacks)": True Steel variants and melee riven crit chance count twice on heavy attacks (wiki, Melee).
    const heavy = /\(x(\d+(?:\.\d+)?) for Heavy Attacks\)$/.exec(rest);
    const name = rest.replace(/ \(.*for (Heavy Attacks|Bows)\)$/, '');
    // (One copy of a mod writes its line in capitals: "+120% COMBO COUNT CHANCE".)
    const known = table[name] || (name === name.toUpperCase() ? table[Object.keys(table).find(k => k.toUpperCase() === name)] : null);
    if (known) {
      const e = { stat: known, value: v };
      if (bow) e.bowFactor = Number(bow[1]);
      if (heavy) e.heavyFactor = Number(heavy[1]);
      return e;
    }
    m = /^(Melee|Direct) Damage per Status Type affecting the target$/.exec(rest);
    if (m) return { stat: 'damagePerStatusType', value: v };
    return null;
  }

  // Arcane wording -> plain stat lines: "60% chance for +180% Melee Damage to Melee Weapons" -> "+180% Melee Damage";
  // "+3% Critical Damage and +2.25% Multishot" -> two lines; a leading "Gain " is dropped.
  function plainParts(text) {
    const s = text.replace(/^Gain /, '').replace(/^\d+(?:\.\d+)?% chance for /, '')
      .replace(/ to (Melee Weapons|Pistols|Shotguns|Sniper Rifles|Secondary Weapons|Primary and Secondary weapons|Primary Weapons(?: \(Excludes Shotguns\))?)$/i, '');
    return s.split(/ and (?=[-+x]?\d)/);
  }

  // Conditions written into a line itself, not as an "On ...:" trigger above it. 'aiming' has its own setting; the
  // others are named and count with the "other triggers" setting.
  const LINE_CONDITIONS = [
    [/ when Aiming(?: for \d+(?:\.\d+)?s)?\.?/i, 'aiming'],
    [/ while Aim Gliding/i, 'Aim gliding'], [/ when Sliding/i, 'Sliding'], [/ (?:when|while) Airborne/i, 'Airborne'], [/ when Crouching/i, 'Crouching'],
    [/ while Invisible/i, 'Invisible'], [/ on Lifted enemies/i, 'Lifted enemy'], [/ while Blocking(?: with a Shield)?/i, 'Blocking'], [/ if no enemies are within \d+(?:\.\d+)?m\.?/i, 'No enemy near'],
    [/ for \d+(?:\.\d+)?s after landing from a Double or Bullet Jump\.?/i, 'After a jump'], [/^During a Wall Latch gain /i, 'Wall latch']
  ];
  // One line of text -> its effects (usually one), or null when the reader does not understand it.
  function parseStatLines(line) {
    let s = String(line || '').trim().replace(/^Squad (?:receives|gains) /, '');
    const bare = s.replace(/<[^>]+>/g, '').trim().replace(/\.$/, '');
    // "100% Critical and Status Chance", "60% Weapon Damage": a bonus written without its sign.
    if (/^\d+(?:\.\d+)?% (Critical|Status|Weapon Damage|Damage|Reload Speed|Fire Rate|Multishot)/i.test(bare)) s = '+' + s;
    const one = parseStatLine(s.replace(/\.$/, ''));
    if (one) return [one];
    let m = /^([+-]\d+(?:\.\d+)?%) (Critical Chance and Damage|Critical and Status Chance|Status and Critical Chance|Status Chance and Critical Chance|Critical Chance and Status Chance)$/.exec(bare.replace(/^(\d)/, '+$1'));
    if (m) return (/and Damage$/.test(m[2]) ? ['Critical Chance', 'Critical Damage'] : ['Critical Chance', 'Status Chance']).map(n => parseStatLine(m[1] + ' ' + n));
    // Acuity mods: "+350% Weak Point Critical Chance. Multishot cannot be modified."
    m = /^(\+\d+(?:\.\d+)?% Weak Point Critical Chance)\. Multishot cannot be modified$/.exec(bare);
    if (m) return [parseStatLine(m[1]), { stat: 'multishotLocked', value: 1 }];
    // Statuses applied by a rule, not by status chance.
    const tags = (String(line).match(/<DT_([A-Z]+)_COLOR>/g) || []).map(t => DT_TAG[t.slice(4, -7)]);
    m = /^\+?(\d+(?:\.\d+)?)% chance to apply\s+on Critical$/.exec(bare);
    if (m && tags.length === 1 && tags[0]) return [{ stat: 'procOnCrit', type: tags[0], value: Number(m[1]) / 100 }];
    m = /^(\w+) Status Effects have (\d+(?:\.\d+)?)% chance to apply a (\w+) Status Effect(?: \(x(\d+(?:\.\d+)?) when Fire Rate is below (\d+(?:\.\d+)?)\))?$/.exec(bare);
    if (m) return [{ stat: 'procOnProc', from: m[1], type: m[3], value: Number(m[2]) / 100, lowFactor: m[4] ? Number(m[4]) : 1, lowRate: m[5] ? Number(m[5]) : 0 }];
    // "+150% Viral and Magnetic Damage and Status Chance": each element as a bonus of its own, and status chance.
    m = /^\+(\d+(?:\.\d+)?)% (\w+)(?: and (\w+))? Damage and Status Chance$/.exec(bare);
    if (m && tags.length && tags.every(Boolean)) return tags.map(type => ({ stat: 'element', type, value: Number(m[1]) / 100 })).concat([{ stat: 'statusChance', value: Number(m[1]) / 100 }]);
    // A syndicate weapon mod's burst (wiki Syndicate Radial Effects): 1,000 damage in 25 m and a buff each time the
    // weapon has earned 1,000 affinity. Not part of a hit.
    if (/^\+1 '(Truth|Justice|Blight|Entropy|Sequence|Purity)'$/.test(bare)) return [{ stat: 'syndicateBurst', value: 0 }];
    // Flat additions (wiki Entropy Burst, Stinging Truth): points of status chance after everything else; rounds on top
    // of the magazine.
    m = /^\+(\d+(?:\.\d+)?) Final Status Chance$/.exec(bare);
    if (m) return [{ stat: 'statusChanceFlat', value: Number(m[1]) / 100 }];
    m = /^\+(\d+) Magazine Capacity$/.exec(bare);
    if (m) return [{ stat: 'magazineFlat', value: Number(m[1]) }];
    // A chance for the projectile to explode (wiki Thunderbolt, Concealed Explosives, Entropy Spike): 250 Blast that
    // mods and critical hits do not raise; a faction bonus does. Used by the fight calculation.
    m = /^\+(\d+(?:\.\d+)?)% Chance to Explode/.exec(bare);
    if (m) return [{ stat: 'damageOnHit', type: 'Blast', value: 250, chance: Number(m[1]) / 100 }];
    // Text for your other gear, your Warframe or your squad: understood, no bearing on this weapon's damage.
    if (/% Revive Speed$|Life Steal on Nikanas$|Reload Speed on Shotguns$|% Gore Chance$|Fire Rate for Secondary Weapons$|^\+\d+ Attraction Range|^Grenades have \d+% chance to stick|^Refresh Double Jump|chance to reduce the Stagger effect|^Shoot (Energy|Health) Orbs|^Grenades tether|^Killing enemies (grants Allies|reduces the Armor and Shields of other enemies)|chance to drop a(n Energy| Universal) Orb|^Alternate Fire (increases Ability|grants \d)|chance to immediately destroy a Nullifier|chance to disarm enemies|^On hit, gain \+\d+(\.\d+)?% Ability Strength|Chance to Resist Staggers|^\(Non-AOE Bows\)$|stun enemies and open them to finishers|will petrify them for/.test(bare)) return [{ stat: 'utility', value: 0 }];
    // Text that is understood and has no bearing on damage: ammo pickups, noise, healing.
    if (/^Converts (Primary|Secondary) ammo pickups to |^Reduces the chance an enemy will hear gunfire|^Restores? \d+(?:\.\d+)? Health |^\+?\d+(?:\.\d+)?% chance to pickup used arrows/.test(bare)) return [{ stat: 'utility', value: 0 }];
    // Magazine edges: the first shot of a magazine, the last one.
    m = /^\+(\d+(?:\.\d+)?)% Bonus Damage on final shot\. Requires Magazine (\d+) or higher$/.exec(bare);
    if (m) return [{ stat: 'lastShotDamage', value: Number(m[1]) / 100, minMagazine: Number(m[2]) }];
    return null;
  }

  // Arcanes whose text is a rule of its own, not a stat line. Each becomes one conditional: what its "stacks" are
  // (the Arcane stacks setting counts them, to the most given) and what one stack gives. How each joins the other
  // numbers is from its wiki page (read 2026-11-23); 'counted at its most' = the page ties it to an amount Pantheon
  // has no setting for (armor, energy), so one stack stands for the cap.
  //   frac: the rank as a share of the top rank (for a rule whose text carries no number).
  const N = '(\\d+(?:\\.\\d+)?)';
  // (Wave E round 2) Any of these openings, also after an "On ...:" trigger written in the same string.
  const anyOf = list => new RegExp('^(?:On [^:]+: ?)?(?:' + list.join('|') + ')');
  const ARCANE_RULES = [
    [new RegExp('^On Melee Hit: Gain ' + N + '% Critical Chance on your next Heavy Attack, up to ' + N + '%'), m => ['Melee hits before a heavy attack', Math.round(m[2] / m[1]), [{ stat: 'critChanceHeavyExtra', value: m[1] / 100 }]]],
    [new RegExp('^Gain ' + N + '% Melee Damage for every 200 current Shields, up to ' + N + '%'), m => ['Shields, per 200', Math.round(m[2] / m[1]), [{ stat: 'damage', value: m[1] / 100 }]]],
    [new RegExp('^On Base Critical Hits: ' + N + '% chance for your attack to strike a second time'), m => ['Critical hit of the first tier', 1, [{ stat: 'duplicateOnCrit', value: m[1] / 100 }]]],
    [new RegExp('^On Ability Cast: Gain ' + N + '% Corrosive Damage on Melee strikes for ' + N + 's\\. Stacks up to ' + N + '%'), m => ['Ability casts', Math.round(m[3] / m[1]), [{ stat: 'element', type: 'Corrosive', value: m[1] / 100 }]]],
    [new RegExp('^Gain ' + N + 'x Critical Damage for every 10% Puncture Status chance'), m => ['Puncture status chance', 1, [{ stat: 'critPerPunctureStatus', value: Number(m[1]) }]]],
    [new RegExp('^x' + N + ' Melee Damage against Frozen enemies'), m => ['Target frozen', 1, [{ stat: 'finalDamage', value: m[1] - 1 }]]],
    [new RegExp('^On Finisher Kill: Gain ' + N + ' Initial Combo for the rest of your mission'), m => ['Finisher kills', Math.max(1, Math.floor(220 / m[1])), [{ stat: 'initialCombo', value: Number(m[1]) }]]],
    [new RegExp('^On Hit: Increase Critical Chance by ' + N + '%\\. Resets after'), m => ['Hits since the last reset', 40, [{ stat: 'critChanceFlat', value: m[1] / 100 }]]],
    [new RegExp('^Enemies take \\+' + N + '% damage per Cold Status'), m => ['Cold stacks on the target', 10, [{ stat: 'damage', value: m[1] / 100 }]]],
    [new RegExp('^On swapping to Secondary Weapon, consume all Combo Multipliers to increase Secondary Weapon Critical Chance and Critical Damage by ' + N + '% per Combo consumed'), m => ['Combo multiplier consumed', 12, [{ stat: 'critChance', value: m[1] / 100 }, { stat: 'critDamage', value: m[1] / 100 }]]],
    [new RegExp('^On Ability Cast: Next shot gains a Damage Multiplier for every 200 current Energy, up to x' + N), m => ['Energy left after a cast (counted at its most)', 1, [{ stat: 'nextShotMultiplier', value: Number(m[1]) }]]],
    [new RegExp('^On Weak Point Hit: Gain \\+' + N + '% damage on your next shot'), m => ['Weak point hit', 1, [{ stat: 'nextShotMultiplier', value: 1 + m[1] / 100 }]]],
    [new RegExp('^While Buffing Ally Warframes: \\+' + N + '% Critical Chance per buff'), m => ['Buffs on allies', 24, [{ stat: 'critChance', value: m[1] / 100 }]]],
    [new RegExp('^Gain \\+' + N + '% damage for each unit of armor past 1,000, up to a max of \\+' + N + '%'), m => ['Armor past 1,000 (counted at its most)', 1, [{ stat: 'damage', value: m[2] / 100, perArmor: m[1] / 100 }]]],
    [new RegExp('^While at or above 90% Energy: Gain ' + N + '% of Max Energy as Multishot, capped at ' + N + '%'), m => ['Energy at 90% or more (counted at its most)', 1, [{ stat: 'multishot', value: m[2] / 100, ofEnergy: m[1] / 100 }]]],
    [/^On Reload: Deal increased damage per round loaded based on max magazine size/, (m, frac) => ['Full reload', 1, [{ stat: 'platedRound', value: frac }]]],
    // Warframe arcanes that act on every weapon (wiki pages read 2026-11-26).
    // Arcane Hot Shot: critical chance per stack, "additive to mods such as Point Strike", all weapon types.
    // Arcane Crepuscular: while invisible, a flat bonus to the final critical multiplier (1 + tier x (multiplier - 1 +
    // bonus): Skana x1.5 -> x4.5). The game's text rounds it (+1x, +1x, +2x, +2x, +3x, +3x); the true value is 0.5x a
    // rank, a tenth of the Ability Strength percent on the same line.
    // Theorem Demulcent: in a Residual arcane's zone, weapon damage per stack as elemental damage of that Residual's
    // element, "additive with elemental mods" and combining with them (Battacor: 66 x (1 + Serration) x (1 + Cryo
    // Rounds 90% + Demulcent 180%), Cold + Residual Viremia's Toxin = Viral). Which element: the slot's `residual`.
    // (2026-12-26) Arcane Thermodynamic (Update 45; wiki read 2026-12-26): "On Energy Pickup: +24% Weapon Cold Damage.
    // Stacks up to 10x. for 20s" and the same for Heat on Health Pickup, so up to +240% of each. "Additive" with the
    // elemental mods, and the two never combine with each other or with the weapon's elements (elementApart). Both sit
    // in one line of DE's text; a text that gives them apart is read too. Counted at the full stacks while it is on.
    [/^On (?:Energy|Health)(?: Orb)? Pickup:?\s*\+\d+(?:\.\d+)?% Weapon (?:Cold|Heat) Damage/i, m => {
      const parts = [...m.input.matchAll(/\+(\d+(?:\.\d+)?)% Weapon (Cold|Heat) Damage\.?(?: Stacks up to (\d+)x)?/gi)];
      return ['Health and Energy Orbs picked up', Math.max(1, ...parts.map(p => Number(p[3]) || 1)), parts.map(p => ({ stat: 'elementApart', type: /cold/i.test(p[2]) ? 'Cold' : 'Heat', value: p[1] / 100 }))];
    }],
    [new RegExp('^While invisible, gain \\+' + N + '% Ability Strength and \\+' + N + 'x Final Critical Damage'), m => ['Invisible', 1, [{ stat: 'critMultiplierFlat', value: m[1] / 10 }]]],
    [new RegExp('^Standing in a zone created by a Residual Arcane increases weapon damage by ' + N + '%/s stacking up to ' + N + 'x'), m => ['In a Residual arcane\'s zone', Number(m[2]), [{ stat: 'residualElement', value: m[1] / 100 }]]],
    [new RegExp('^Gain ' + N + '% weapon Critical Chance for ' + N + 's, when using abilities to inflict Heat Status effect on enemies\\. Maximum ' + N + 'x stacks'), m => ['Heat status from your abilities', Number(m[3]), [{ stat: 'critChance', value: m[1] / 100 }]]],
    [new RegExp('^While Overshields Active: \\+' + N + '% Critical Chance'), m => ['Overshields active', 1, [{ stat: 'critChance', value: m[1] / 100 }]]],
    [new RegExp('^On Status Effect: Deals \\+' + N + ' Damage matching the Damage Type of the Status Effect'), m => ['Status effect', 1, [{ stat: 'damageOnProc', value: Number(m[1]) }]]],
    [new RegExp('^On Status Effect: \\+' + N + '% chance to trigger a second random Status Effect'), m => ['Status effect', 1, [{ stat: 'procRandom', value: m[1] / 100 }]]],
    [new RegExp('^On Puncture: Apply ' + N + ' Cold stacks on targets within'), m => ['Puncture status', 1, [{ stat: 'procOnProc', from: 'Puncture', type: 'Cold', value: 1, times: Number(m[1]) }]]],
    // (s57, redesign) Primary Debilitate (WARFRAME Wiki, read 2026-12-02): with 10 stacks of a combined status on the
    // target, each more of it has the chance (100% at rank 5) to land one of the two elements it is made of as well. On
    // the target itself, so the status fight counts it (PantheonStatus: procCombined), half to each element.
    [new RegExp('^If an enemy has ' + N + ' stacks of a combined Status Effect, inflicting the same Status Effect again has a ' + N + '% chance to inflict one of the base'), m => ['Combined status at ' + m[1] + ' stacks on the target', 1, [{ stat: 'procCombined', stacks: Number(m[1]), value: m[2] / 100 }]]],
    // Melee mods with a rule of their own (wiki Melee, Tennokai and each mod's page, read 2026-11-23). A fourth entry
    // is what the mod gives all the time.
    [new RegExp('^Enables Tennokai\\. Increases Tennokai damage by ' + N + '%'), m => ['', 0, [{ stat: 'tennokai', value: 1 }, { stat: 'tennokaiDamage', value: m[1] / 100 }]]],
    [new RegExp('^Enables Tennokai\\. Increases status chance by \\+' + N + '% on Tennokai attacks'), m => ['', 0, [{ stat: 'tennokai', value: 1 }, { stat: 'tennokaiStatusChance', value: m[1] / 100 }]]],
    [new RegExp('^Enables Tennokai\\. Opportunities occur every ' + N + ' melee hits'), m => ['', 0, [{ stat: 'tennokai', value: 1 }, { stat: 'tennokaiEvery', value: Number(m[1]) }]]],
    [new RegExp('^Enables Tennokai\\. Increases opportunity chance by ' + N + '% and critical damage by ' + N + '% for Tennokai attacks'), m => ['', 0, [{ stat: 'tennokai', value: 1 }, { stat: 'tennokaiChance', value: m[1] / 100 }, { stat: 'tennokaiCritDamage', value: m[2] / 100 }]]],
    [new RegExp('^Enables Tennokai\\. Increases opportunity window to ' + N + 's and melee range by ' + N + 'm for Tennokai attacks'), () => ['', 0, [{ stat: 'tennokai', value: 1 }, { stat: 'utility', value: 0 }]]],
    [new RegExp('^Enables Tennokai\\. Tennokai kills grant an additional ' + N + 's Tennokai opportunity and increase Tennokai damage by ' + N + '%'), m => ['On Tennokai Kill', 1, [{ stat: 'tennokaiDamage', value: m[2] / 100 }], [{ stat: 'tennokai', value: 1 }]]],
    [new RegExp('^Each hit increases Critical Chance by ' + N + '%\\. Resets upon reloading or holstering'), () => ['Hits since the last reload (counted at its most, 500%)', 1, [{ stat: 'critChance', value: 5 }]]],
    [new RegExp('^Impact Damage reduces enemy Armor by ' + N), m => ['', 0, [{ stat: 'armorPerHit', value: Number(m[1]) }]]],
    [new RegExp('^\\+' + N + '% chance to increase Melee Combo Counter when Slash Status deals damage'), m => ['', 0, [{ stat: 'comboOnBleed', value: m[1] / 100 }]]],
    [new RegExp('^Melee Attacks gain \\+' + N + '% Critical Damage per Cyst'), m => ['Cysts', 8, [{ stat: 'critDamage', value: m[1] / 100 }]]],
    [new RegExp('^Increase range of aerial melee attacks by \\+' + N + 'm'), m => ['Airborne', 1, [{ stat: 'range', value: Number(m[1]) }]]],
    [new RegExp('^Increase Finisher Damage by ' + N + '% against prone enemies'), m => ['', 0, [{ stat: 'finisherDamage', value: m[1] / 100 }]]],
    [new RegExp('^\\+' + N + '% chance to open enemies to Finisher Attacks after Warframe blocks|^Blocking taunts enemies within|^On Kill with Secondary Weapon: Reset Melee Combo Timer|^Slam Attacks in the Marked Zone pull all enemies|^CURSE: Suffer '), () => ['', 0, [{ stat: 'utility', value: 0 }]]],
    // Weapon augments with a rule of their own, fitted on the owner's weapons and counted nowhere before (his file,
    // 2026-11-26/27; each mod's wiki page read then). Counted with "other triggers" (or kills, or weak point hits, by
    // their trigger) and in "All on".
    // Flux Overdrive (wiki): +150% status chance always, added to the mods'; and a part that swings between 0% and
    // about +100% as the beam fires, multiplying the rest: taken at its middle.
    [new RegExp('^Status Chance fluctuates between \\+' + N + '% and \\+' + N + '% over ' + N + 's while the beam is fired'), m => ['While the beam is fired', 1, [{ stat: 'statusChanceFinal', value: (m[2] - m[1]) / 200 }], [{ stat: 'statusChance', value: m[1] / 100 }]]],
    [new RegExp('^Pulling an enemy will give \\+' + N + '% Critical Chance for ' + N + 's'), m => ['After pulling an enemy', 1, [{ stat: 'critChance', value: m[1] / 100 }]]],
    // (s57, redesign; the owner: "including mods/arcanes that affect weakpoint/headshot damage") Every mod and arcane
    // whose text names headshots or weak points was read against this list on 2026-12-02. Combat Reload: a shotgun's
    // reload speed when enough of a shot's pellets are headshots (counted with weak point hits).
    [new RegExp('^If ' + N + ' pellets are headshots, increase reload speed by \\+' + N + '% for ' + N + 's'), m => ['Headshots with ' + m[1] + ' pellets of a shot', 1, [{ stat: 'reloadSpeed', value: m[2] / 100 }]]],
    // ---- (Wave E round 2, 2026-12-18) Mods for one weapon and the arcanes left over, each from its wiki page (read
    // that day; the sources and what is assumed: pantheon-notes developer\weapon-mods-r2.md). ----
    // Enemies that explode on death (Acid Shells, Thermagnetic Shells, Vulcan Blitz; Combustion Beam; Entropy
    // Detonation on a lethal ground finisher): a flat amount plus a share of the dead enemy's max health, around it, with
    // falloff to nothing at the edge. Their damage goes to other enemies, so it is a figure per kill (onDeath), not part
    // of a hit on one target. Thermagnetic Shells' health share is Blast by the wiki's table (its text says Magnetic).
    // Combustion Beam: no type, a radius of 3 m a rank (18 m at the top), raised only by faction and vulnerability.
    [new RegExp('^Enemies explode on death, dealing ' + N + ' (\\w+) Damage \\(\\+' + N + '% Enemy Max Health\\) in a ' + N + 'm radius'), m => ['', 0, [{ stat: 'onDeath', type: m[2], flat: Number(m[1]), health: m[3] / 100, healthType: m[2] === 'Magnetic' ? 'Blast' : m[2], radius: Number(m[4]), when: 'kill' }]]],
    [new RegExp('^Enemies killed explode, dealing ' + N + ' Damage shortly after death'), (m, frac) => ['', 0, [{ stat: 'onDeath', type: '', flat: Number(m[1]), health: 0, radius: Math.round(18 * frac), when: 'kill' }]]],
    [/^Lethal ground attacks cause enemies to explode dealing \+([\d,]+)/, m => ['', 0, [{ stat: 'onDeath', type: 'Blast', flat: Number(m[1].replace(/,/g, '')), health: 0, radius: 0, when: 'lethal ground finisher' }]]],
    [new RegExp('^\\(\\+' + N + '% Enemy Max Health\\) Blast Damage$'), m => ['', 0, [{ stat: 'onDeathHealth', value: m[1] / 100 }]]],
    [new RegExp('^in a ' + N + 'm radius\\.?$'), m => ['', 0, [{ stat: 'onDeathRadius', value: Number(m[1]) }]]],
    // Death Sender, Exploitation, Final Mercy: weak point damage against an enemy open to a Mercy kill, taken as added
    // to Weak Point Damage mods (the pages do not say).
    [new RegExp('^\\+' + N + '% Weakpoint Damage to enemies open to Mercy Kills'), m => ['Target open to a Mercy kill', 1, [{ stat: 'weakPointDamage', value: m[1] / 100 }]]],
    // Clip Delegation (wiki): each shot that lands adds a stack for the next magazine, at most 15 (+225%); pellets and
    // punch through add none. Taken as added to the multishot and status chance mods.
    [new RegExp('^On Reload: Next Magazine has Status Chance and Multishot increased by ' + N + '% per shot landed with current Magazine\\. Max ' + N + ' stacks'), m => ['Shots landed with the last magazine', Number(m[2]), [{ stat: 'statusChance', value: m[1] / 100 }, { stat: 'multishot', value: m[1] / 100 }]]],
    // Prototype Shock Coils (wiki): Electricity like an elemental mod, and a 20% roll per shot for an Electricity
    // status of its own that status chance mods raise (procOnHit, scaled).
    [new RegExp('^Adds \\+' + N + '% Electric damage, and shots have a ' + N + '% base chance to apply extra Electric status'), m => ['', 0, [{ stat: 'element', type: 'Electricity', value: m[1] / 100 }, { stat: 'procOnHit', type: 'Electricity', value: m[2] / 100, scaled: true }]]],
    // Burning Hate (wiki): status damage multiplied on an enemy with a Heat status ("multiplicative with Melee
    // Elementalist and the faction bonus").
    [new RegExp('^When Hate damages enemies inflicted with Heat Status, they become vulnerable to ' + N + '% more Status Damage'), m => ['Target has a Heat status', 1, [{ stat: 'statusDamageFinal', value: m[1] / 100 }]]],
    // Precision Strike (wiki): reload = base / (1 + bonus), after a direct grenade hit.
    [new RegExp('^Hitting an enemy directly with the grenade increases Reload Speed by ' + N + '%'), m => ['Direct grenade hit', 1, [{ stat: 'reloadSpeed', value: m[1] / 100 }]]],
    // Volatile Variant: punch through counts; the barbs' explosion gets +50% status chance, which is the explosion's alone.
    [new RegExp('^Shots have \\+' + N + ' Punch Through and barbs explode instantly'), m => ['', 0, [{ stat: 'punchThrough', value: Number(m[1]) }, { stat: 'notModelled', value: 0 }]]],
    // Amalgam Argonak Metal Auger (wiki): armour off per hit, added to Shattering Impact's.
    [new RegExp('^Damage from Daggers reduces Armor by ' + N), m => ['', 0, [{ stat: 'armorPerHit', value: Number(m[1]) }]]],
    // Primary Compression (wiki): aiming shrinks the explosion to x0.2; for each metre of radius lost, +100% damage,
    // multiplying the other bonuses ("multiplicative ... such as Serration"), and +5.5% ammo efficiency. The radius is
    // the weapon's explosion's (the wiki's attack table), raised by radius mods (assumed: the page's Artemis Bow note).
    [new RegExp('^On aim: x' + N + ' explosion radius, \\+' + N + '% damage and \\+' + N + '% ammo efficiency for every 1m radius lost'), m => ['Aiming', 1, [{ stat: 'compression', keep: Number(m[1]), value: m[2] / 100, efficiency: m[3] / 100 }]]],
    // Shotgun Chipflip (wiki, reworked 2026-12-16): critical chance after a weak point hit, critical damage after a body
    // hit, each with enough pellets; "additive to mods such as Blunderbuss and Ravage".
    [new RegExp('^Weak Point hits with ' + N + ' pellets: \\+' + N + '% Critical Hit Chance'), m => ['Weak point hit with ' + m[1] + ' pellets', 1, [{ stat: 'critChance', value: m[2] / 100 }]]],
    [new RegExp('^Non-Weak Point hits with ' + N + ' pellets: \\+' + N + '% Critical Hit Damage'), m => ['Body hit with ' + m[1] + ' pellets', 1, [{ stat: 'critDamage', value: m[2] / 100 }]]],
    // Primary Darkshot: critical chance while invisible after damaging Overguard (taken as added to the mods'; the page
    // does not say).
    [new RegExp('^On Player Invisible upon damaging Overguard: \\+' + N + '% Critical Chance'), m => ['Invisible, after damaging Overguard', 1, [{ stat: 'critChance', value: m[1] / 100 }]]],
    // Secondary Dauntless (wiki): each hit spends 18 of your Overguard for 2 x 18 = 36 base damage, spread over the
    // weapon's own types (assumed).
    [new RegExp('^Consume ' + N + ' Overguard per hit to increase weapon\'s base damage by ' + N + '% of consumed Overguard'), m => ['Overguard of yours to spend', 1, [{ stat: 'baseFlat', value: m[1] * m[2] / 100 }]]],
    // Melee Scourge (wiki): each melee hit has the chance to land 7 random statuses while the combo is low (the page:
    // 6x and over stops it, the text says 5x).
    [new RegExp('^On Melee Hit: ' + N + '% chance to apply ' + N + ' random Status Effects as long as Combo Count is less than ' + N + 'x'), m => ['Combo under ' + m[3] + 'x', 1, [{ stat: 'procRandomHit', value: m[1] / 100, count: Number(m[2]) }]]],
    // Akimbo Slip Shot: ammo efficiency while sliding or aim gliding (dual pistols, by the arcane's fit).
    [new RegExp('^While sliding or aim gliding: Gain ' + N + '% ammo efficiency'), m => ['Sliding or aim gliding', 1, [{ stat: 'ammoEfficiency', value: m[1] / 100 }]]],
    // How a weapon handles, or what another of your items gets, not what a hit deals.
    [anyOf(['Rifle kills add ' + N + '% Falloff Distance', 'Flak now bounces', 'Weak Point hits apply Void Status effect', 'While blocking, redirect', 'Killing a flying enemy creates a lightning trap', 'Increase max stacks of Puncture Status',
      'Melee kills apply\\s+Blast Status Effect and stagger', '\\+' + N + '% Status and Critical Chance for Secondary Weapon', 'For ' + N + 's, Weak Point kills restore', 'Battery Recharge Delay is reduced', '\\+' + N + '% Ability Efficiency and \\+' + N + '% Ability Strength on the next Ability',
      '\\+' + N + 's Aim Glide/Wall Latch Duration', '\\+' + N + ' Energy Rate for', N + '% chance to pull enemies within']), () => ['', 0, [{ stat: 'utility', value: 0 }]]],
    // Understood, with no model here: another attack or fire mode (Sentient Barrage's and Wild Frenzy's alt-fire,
    // Static Discharge's heavy attack around you, Energy Channel's stored energy, Bursting Mass, Vile Discharge, Avenging
    // Truth, Power Throw's throw, Exodia Contagion and Epidemic), damage to the enemies around (Exodia Force, Pax Seeker,
    // the Residual zones), the target's own weakness (Sentient Incision). Said in words.
    [anyOf(['Discharge from Alt-Fire now has infinite', 'Heavy Attacks electrify nearby enemies', 'Converts ' + N + '% of Energy used to up to', 'The infested mass accumulates', 'Damage is accumulated up to', 'Blocking absorbs ' + N + '% of incoming damage',
      'Melee while Aim Gliding launches a projectile', 'After a Bullet Jump or Double Jump', 'Slam emits a shockwave', N + '% chance to deal ' + N + '% Weapon Damage to enemies within', N + ' projectiles burst from the target',
      N + '% chance to (?:spawn|create) (?:volatile hives|a frigid mist|an electrified spike|pool of toxic blood)']), () => ['', 0, [{ stat: 'notModelled', value: 0 }]]],
    // ---- (Wave E round 3, 2026-12-18) The companion claw mods and postures, each from its wiki page (read 2026-12-18) and
    // Update 37's notes on the Helminth Charger page for the postures' numbers. ----
    // Burning, Chilling, Shocking and Sepsis Claws: every primary element on the claws becomes theirs (Sepsis checked in
    // the game in s54; the other three have the same words).
    [/^Converts all elemental damage from these claws to (Heat|Cold|Electricity|Toxin) damage/, m => ['', 0, [{ stat: 'clawElement', type: m[1], value: 0 }]]],
    // Brute, Disabling, Precision Conditioning: the claws' own physical damage all becomes one type (the Physical mods
    // that follow work on the new type).
    [/^Convert all base Physical Damage to (Impact|Puncture|Slash) Damage/, m => ['', 0, [{ stat: 'convertPhysical', type: m[1], value: 0 }]]],
    // Bell Ringer, Protector Posture: that many statuses of one type with every attack (assumed: every attack, not only a
    // knockdown; the page puts both in one clause).
    [new RegExp('^Melee attacks knock down enemies and apply \\+' + N + ' (Impact|Puncture|Slash) Status Effects'), m => ['', 0, [{ stat: 'procOnHit', type: m[2], value: 1, stacks: Number(m[1]) }]]],
    [new RegExp('^The companion will prioritize attacking enemies within ' + N + 'm of the Warframe\\. Attacks inflict \\+' + N + ' ?(Impact|Puncture|Slash) Status Effects'), m => ['', 0, [{ stat: 'procOnHit', type: m[3], value: 1, stacks: Number(m[2]) }]]],
    // Magnetic Strike: a Magnetic status with each Impact status (wiki: a proc chance).
    [new RegExp('^' + N + '% Chance to apply a (Magnetic) status effect when inflicting an (Impact) status effect'), m => ['', 0, [{ stat: 'procOnProc', from: m[3], type: m[2], value: Number(m[1]) / 100 }]]],
    // Hunter Synergy, Mecha Overdrive: a share of your primary weapon's modded chance, added to the claws' (wiki:
    // "additive"). Counted when the primary's numbers are given (build.primaryStats).
    [new RegExp('^\\+' + N + '% Primary Weapon (Critical|Status) Chance added to Companion'), m => ['', 0, [{ stat: 'fromPrimary', of: m[2] === 'Critical' ? 'critChance' : 'statusChance', value: Number(m[1]) / 100 }]]],
    // Strain Fever: +40% damage a cyst, up to 8 cysts with the whole Strain set (wiki); added with Maul (its page: "stacks
    // additively with Maul").
    [new RegExp('^Helminth Charger gains \\+' + N + '% Damage per Cyst'), m => ['Cysts on the Charger', 8, [{ stat: 'damage', value: Number(m[1]) / 100 }]]],
    // Cull the Weak: hits that are not critical deal more (assumed: a factor on those hits only).
    [new RegExp('^Non-Critical hits deal \\+' + N + '% damage'), m => ['', 0, [{ stat: 'nonCritDamage', value: Number(m[1]) / 100 }]]],
    // Postures: how the beast picks its targets (handling) and a number of their own.
    [new RegExp('^The companion will pick a target and then attack it relentlessly\\. \\+' + N + '% (Impact|Puncture|Slash) Damage'), m => ['', 0, [{ stat: 'physical', type: m[2], value: Number(m[1]) / 100 }]]],
    [new RegExp('^The companion prefers to change its target after each attack\\. \\+' + N + '% Status Duration'), m => ['', 0, [{ stat: 'statusDuration', value: Number(m[1]) / 100 }]]],
    [/^The companion will prioritize Eximus and other high-ranking enemies\. \+\d+% Overguard Damage/, () => ['', 0, [{ stat: 'notModelled', value: 0 }]]],
    [/^The companion will avoid attacking\.|^The companion acts freely as they see fit\.|^\d+ health stolen each hit per stack of Slash/, () => ['', 0, [{ stat: 'utility', value: 0 }]]],
    // Understood, not counted: Eximus Advantage works only on Eximus enemies (the target's kind is not one Pantheon
    // knows); Deadly Maneuvers lasts two shots after a dodge; Tenacious Bond needs the companion's own critical chance.
    [new RegExp('^Headshots on Eximus enemies increase |^On Dodge, gain ' + N + '% Headshot Critical Chance for your next|^Headshot kills reduce Companion Recovery timer'), () => ['', 0, [{ stat: 'notModelled', value: 0 }]]],
    // Critical Precision (wiki): added to the mods' critical chance; each headshot in burst fire is a stack.
    [new RegExp('^Burst Fire Only: Headshots increase Critical Chance by ' + N + '% up to ' + N + '%'), m => ['Headshots in burst fire', Math.round(m[2] / m[1]), [{ stat: 'critChance', value: m[1] / 100 }]]],
    [new RegExp('^Increased Damage and Status Chance by \\+' + N + '% for every ' + N + ' Warframe Health\\. Capped at ' + N + '%'), m => ['Warframe health (counted at its most)', 1, [{ stat: 'damage', value: m[3] / 100 }, { stat: 'statusChance', value: m[3] / 100 }]]],
    [new RegExp('^Reloading drains up to half your Health based on ammo created, increasing Critical Chance and Critical Damage by \\+' + N + '% for every ' + N + ' Health drained\\. Capped at ' + N + '%'), m => ['Health drained on reload (counted at its most)', 1, [{ stat: 'critChance', value: m[3] / 100 }, { stat: 'critDamage', value: m[3] / 100 }]]],
    [new RegExp('^Each kill increases Critical Chance and Critical Damage by ' + N + '% up to ' + N + '%'), m => ['On Kill', Math.round(m[2] / m[1]), [{ stat: 'critChance', value: m[1] / 100 }, { stat: 'critDamage', value: m[1] / 100 }]]],
    [new RegExp('^Hold Wall Latch for ' + N + 's to gain \\+' + N + '% Toxin Damage'), m => ['Wall latch held', 1, [{ stat: 'element', type: 'Toxin', value: m[2] / 100 }]]],
    [new RegExp('^and \\+' + N + '% Status Chance for ' + N + 's'), m => ['Wall latch held', 1, [{ stat: 'statusChance', value: m[1] / 100 }]]],
    [new RegExp('^Become invisible for ' + N + ' seconds when you strike ' + N + ' or more enemies with a single projectile\\. Deal ' + N + '% more Critical Damage with Dread while invisible'), m => ['Invisible (three enemies struck by one arrow)', 1, [{ stat: 'critDamage', value: m[3] / 100 }]]],
    // Sentient Surge (wiki): up to +240% each, four tendrils, added to the mods'.
    [new RegExp('^Each target eliminated refills ' + N + '% of Ocucor\'s magazine\\. Status Chance and Critical Chance are increased by ' + N + '% for each Tendril active'), m => ['Tendrils active', 4, [{ stat: 'statusChance', value: m[2] / 100 }, { stat: 'critChance', value: m[2] / 100 }]]],
    // How a weapon handles, not what a hit deals.
    [new RegExp('^\\+' + N + '% Chance to explode on Bounce|^Shots now bounce up to ' + N + 'x|^Heavy attacks now step through the rift|^On Headshot: ' + N + '% chance for Infinite Ammo|^Strikes ' + N + ' additional enemies and increases Attack Range|^Melee kills Blast and stagger enemies in'), () => ['', 0, [{ stat: 'utility', value: 0 }]]],
    // Understood, with no model here: another fire mode's or a throw's own numbers, damage over time and on death
    // around the target, a companion's numbers (Pantheon has no companion builds), damage picked by the target.
    [new RegExp('^Secondary Fire will shoot with \\+' + N + '% Fire Rate until the magazine is empty|^On Consecutive throw \\(Max stacks ' + N + '\\): \\+' + N + '% Throw Damage|^Orbs that strike targets will explode immediately with ' + N + '% Bonus Damage'
      + '|^Rockets disperse napalm, inflicting ' + N + '% damage over ' + N + 's|^Enemies explode on death, dealing ' + N + ' Corrosive Damage|^\\+' + N + '% additional damage matching the target\'s weakness'
      ), () => ['', 0, [{ stat: 'notModelled', value: 0 }]]],
    // Understood, and bearing on a fight, but through something Pantheon has no model for (status effects spreading to
    // other enemies, damage to enemies around the one hit, Overguard): "not worked out", not "unknown". The owner's
    // most fitted of these, from his file (2026-11-26): Melee Influence, Primary Debilitate, Shivering Contagion,
    // Secondary Irradiate.
    [new RegExp('^On Melee Electricity Status: ' + N + '% chance for elemental Melee Status Effects to apply to enemies within|^If an enemy has ' + N + ' stacks of a combined Status Effect|^On hitting enemies afflicted by ' + N + ' stacks of Radiation: Deal ' + N + '% of the hit damage to enemies within'
      + '|^Enemies affected by Status Effects gain ' + N + ' additional stacks when|^Gain ' + N + ' Overguard for every ' + N + ' Damage dealt to an enemy\'s Overguard|^Deals x' + N + ' Extra Damage to Overguard|^On Cold Status Effect: ' + N + '% chance to spread that status'), () => ['', 0, [{ stat: 'notModelled', value: 0 }]]],
    [new RegExp('^On Melee Kill: \\+' + N + ' Armor for |^On Weapon Impact Status Effect: \\+' + N + ' Energy Regen|^On Weapon Magnetic Status Effect: Enemy weapons jam|^Kill an enemy affected by Magnetic Status for a ' + N + '% chance to pull in'), () => ['', 0, [{ stat: 'utility', value: 0 }]]]
  ];
  function arcaneRule(text, frac) {
    const s = String(text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    for (const [re, make] of ARCANE_RULES) { const m = re.exec(s); if (m) { const [trigger, stacks, effects, always] = make(m, frac); return { trigger, stacks, effects, always: always || [] }; } }
    return null;
  }
  // What the Arcane stacks setting stands for with this arcane: { trigger, stacks } of its first triggered part, or null.
  function arcaneStacksMeaning(mod, rank) {
    const c = modEffects(mod, rank).conditional.find(x => x.effects.length);
    return c ? { trigger: c.trigger, stacks: c.stacks } : null;
  }

  // A mod or arcane at a rank -> { always: [effects], conditional: [{ trigger, effects, stacks, aiming }], unknown: [lines] }.
  // DE's arcane text repeats its permanent lines: the first string holds the whole description (with the
  // permanent line under the trigger) and later strings list the permanent lines again. Such a line counts
  // once, as permanent (wiki, Primary Merciless: "At max rank, it also passively increases reload speed").
  // A conditional's trigger is the "On ...:" line above it, or the condition written in the line ("when Aiming",
  // "while Invisible"); aiming: the effect also needs you to be aiming.
  // (Performance pass, 2026-12-18) A build's numbers read every fitted mod's text again, and a planner search worked
  // out thousands of builds from the same few hundred mods. The reading depends only on the level's lines, the rank and
  // how many ranks there are (the rules it reads by never change), so it is kept per mod and rank, keyed by those
  // lines too (a mod object whose text changes is read again). Every caller gets its own copy: computeWeapon and
  // others change what they are given.
  const FX_KEPT = typeof WeakMap === 'function' ? new WeakMap() : null;
  function copyFx(v) {
    if (Array.isArray(v)) return v.map(copyFx);
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) { const o = {}; for (const k of Object.keys(v)) o[k] = copyFx(v[k]); return o; }
    return v;
  }
  function modEffects(mod, rank) {
    if (!FX_KEPT || !mod || typeof mod !== 'object') return modEffectsOf(mod, rank);
    const levels = mod.levelStats || [];
    const at = Math.max(0, Math.min(levels.length - 1, Number(rank) || 0));
    const lvl = levels[at];
    const key = levels.length + '\u0001' + at + '\u0001' + (lvl && Array.isArray(lvl.stats) ? lvl.stats.join('\u0002') : JSON.stringify(lvl === undefined ? null : lvl));
    let byKey = FX_KEPT.get(mod);
    if (!byKey) { byKey = new Map(); FX_KEPT.set(mod, byKey); }
    let fx = byKey.get(key);
    if (!fx) { fx = modEffectsOf(mod, rank); byKey.set(key, fx); }
    return copyFx(fx);
  }
  function modEffectsOf(mod, rank) {
    const levels = (mod && mod.levelStats) || [];
    const lvl = levels[Math.max(0, Math.min(levels.length - 1, Number(rank) || 0))] || { stats: [] };
    const out = { always: [], conditional: [], unknown: [] };
    const strings = (lvl.stats || []).map(s => String(s).trim().replace(/Fire\/Charge Rate/g, 'Fire Rate')).filter(s => s.replace(/<[^>]+>/g, '').trim());
    const repeated = new Set();
    const frac = levels.length ? (Math.max(0, Math.min(levels.length - 1, Number(rank) || 0)) + 1) / levels.length : 1;
    strings.forEach((stat, k) => {
      if (k > 0 && repeated.has(stat)) return;
      const special = arcaneRule(stat, frac);
      if (special) { if (special.trigger) out.conditional.push({ trigger: special.trigger, effects: special.effects, stacks: special.stacks, aiming: false, rule: true }); else out.always.push(...special.effects); out.always.push(...special.always); return; }
      const later = new Set(strings.slice(k + 1));
      // (A line that is only a separator mark, "<LINE_SEPARATOR>", says nothing.)
      const lines = stat.split(/\r?\n/).map(x => x.trim()).filter(x => x.replace(/<[^>]+>/g, '').trim());
      let cond = null;
      for (let line of lines) {
        const trig = /^(On [^:]+):\s*(.*)$/.exec(line);
        if (trig) {
          cond = { trigger: trig[1], effects: [], stacks: 1, aiming: false }; out.conditional.push(cond);
          if (!trig[2]) continue;
          line = trig[2];
        }
        if (cond && later.has(line)) { repeated.add(line); const es = parseStatLines(line); if (es && es.every(Boolean)) out.always.push(...es); else out.unknown.push(line); continue; }
        // A condition written in the line itself.
        let own = '', text = line;
        for (const [re, name] of LINE_CONDITIONS) if (re.test(text)) { own = name; text = text.replace(re, ''); break; }
        const stacks = /Stacks up to (\d+)x/.exec(line);
        const clean = text.replace(/ and Heavy Attack kills restore .*$/, '').replace(/ for \d+(\.\d+)?s\.?.*$/, '').replace(/\.?\s*Stacks up to \d+x\.?$/, '');
        const parts = plainParts(clean).map(parseStatLines);
        const ok = parts.every(p => p && p.every(Boolean));
        const effects = ok ? [].concat(...parts) : [];
        // Under no trigger, a line with its own condition becomes a conditional of its own.
        let target = cond;
        if (!cond && own) { target = { trigger: own === 'aiming' ? 'Aiming' : own, effects: [], stacks: 1, aiming: own === 'aiming', own: true }; out.conditional.push(target); }
        else if (cond && own === 'aiming') cond.aiming = true;
        else if (cond && own) cond.also = own;
        if (target) { if (stacks) target.stacks = Number(stacks[1]); if (ok) target.effects.push(...effects); else target.unknown = (target.unknown || []).concat(line); }
        else if (ok) out.always.push(...effects);
        else out.unknown.push(line);
      }
    });
    // (Wave E round 2) Entropy Detonation writes its explosion over three strings: the health share and the radius join it.
    const blast = out.always.find(e => e.stat === 'onDeath');
    if (blast) for (const e of out.always) { if (e.stat === 'onDeathHealth') { blast.health = e.value; blast.healthType = blast.type; } else if (e.stat === 'onDeathRadius') blast.radius = e.value; }
    return out;
  }
  // How many times a conditional's effects count under the build's conditions (0 = not at all).
  // conds: { galvanizedStacks (kills), weakPoint, aiming, triggered (every other trigger) }.
  function conditionalTimes(c, conds) {
    conds = conds || {};
    if (c.aiming && !conds.aiming) return 0;
    const needsKill = /Kill/.test(c.trigger), needsWeak = /Weak Point|Headshot/i.test(c.trigger);
    if (needsWeak && !(conds.weakPoint || Number(conds.weakPointShare) > 0)) return 0;
    const other = (!needsKill && !needsWeak && !(c.own && c.aiming)) || !!c.also;
    if (other && !conds.triggered) return 0;
    return Math.min(c.stacks, needsKill ? Number(conds.galvanizedStacks) || 0 : c.stacks);
  }
  // The settings (by their key in the conditions) that are off and keep this triggered part out: the same three
  // questions as conditionalTimes, in the same order.
  function conditionalSettings(c, conds) {
    conds = conds || {};
    const out = [], needsKill = /Kill/.test(c.trigger), needsWeak = /Weak Point|Headshot/i.test(c.trigger);
    if (c.aiming && !conds.aiming) out.push('aiming');
    if (needsWeak && !(conds.weakPoint || Number(conds.weakPointShare) > 0)) out.push('weakPoint');
    if (((!needsKill && !needsWeak && !(c.own && c.aiming)) || !!c.also) && !conds.triggered) out.push('triggered');
    return out;
  }

  // ---------- Mods the game does not let you fit together ----------
  // The wiki's table (app/data/wiki/mod-incompatible.json from Module:Mods/data, each mod's "Incompatible" list, such
  // as Umbral Fiber with Steel Fiber), given once with useIncompatible(): by DE internal name, and by name for the mods
  // the wiki has no internal name for. Without it, and for mods it does not know: the same mod twice; a mod with its
  // Primed, Flawed, Archon, Umbral or Amalgam version (by name); and the pairs below (a Galvanized or Sacrificial mod
  // with the one it replaces, checked against the wiki's table 2026-11-26).
  const EXCLUSIVE_PAIRS = [
    ['Galvanized Chamber', 'Split Chamber'], ['Galvanized Hell', "Hell's Chamber"], ['Galvanized Diffusion', 'Barrel Diffusion'],
    ['Galvanized Aptitude', 'Rifle Aptitude'], ['Galvanized Savvy', 'Shotgun Savvy'], ['Galvanized Shot', 'Sure Shot'],
    ['Galvanized Scope', 'Argon Scope'], ['Galvanized Crosshairs', 'Hydraulic Crosshairs'], ['Galvanized Acceleration', 'Fatal Acceleration'],
    ['Galvanized Steel', 'True Steel'], ['Galvanized Reflex', 'Reflex Coil'], ['Galvanized Elementalist', 'Melee Elementalist'],
    ['Sacrificial Pressure', 'Pressure Point'], ['Sacrificial Steel', 'True Steel'], ['Umbral Fiber', 'Steel Fiber'],
    // (Wave E round 4, 2026-12-18) Checked pair by pair against the wiki's table (mod-incompatible.json): all fifteen above
    // are in it. It has eight more that the name rules do not catch; added so they hold without the table too.
    ['Galvanized Chamber', 'Split Flights'], ['Galvanized Steel', 'Sacrificial Steel'], ['Galvanized Steel', 'Amalgam Ripkas True Steel'],
    ['Sacrificial Steel', 'Amalgam Ripkas True Steel'], ['Galvanized Diffusion', 'Amalgam Barrel Diffusion'], ['Sacrificial Pressure', 'Amanata Pressure'],
    ['Umbral Vitality', 'Parasitic Vitality'], ['Umbral Intensify', 'Precision Intensify']
  ];
  let INCOMPATIBLE = null; // { ids: Map id -> Set ids, names: Map name -> Set names }
  function useIncompatible(table) {
    const t = table && (table.data || table), map = o => new Map(Object.entries(o || {}).map(([k, v]) => [k, new Set(v)]));
    INCOMPATIBLE = t && (t.ids || t.names) ? { ids: map(t.ids), names: map(t.names) } : null;
    return !!INCOMPATIBLE;
  }
  const familyName = n => String(n || '').replace(/^(Primed|Flawed|Archon|Umbral) /, '');
  function modConflicts(mods) {
    const list = (mods || []).filter(m => m && m.name), out = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i].name, b = list[j].name, ia = list[i].uniqueName, ib = list[j].uniqueName, fa = familyName(a), fb = familyName(b);
      const amalgam = (x, y) => /^Amalgam /.test(x) && x.endsWith(' ' + familyName(y));
      const pair = EXCLUSIVE_PAIRS.some(p => (p[0] === a && p[1] === fb) || (p[0] === b && p[1] === fa));
      const T = INCOMPATIBLE, has = (m, k, v) => !!(m.get(k) && m.get(k).has(v));
      const wiki = !!T && ((ia && ib && has(T.ids, ia, ib)) || has(T.names, a, b));
      if (a === b) out.push(a + ' is fitted twice');
      else if (wiki || fa === fb || amalgam(a, b) || amalgam(b, a) || pair) out.push(a + ' and ' + b + ' cannot be fitted together');
    }
    return out;
  }

  // ---------- Mod audit: what of a mod's text reaches the numbers ----------
  // Stats the reader understands but the maths does not use, and why: 'handling' (how the weapon handles: no bearing
  // on damage) or 'not worked out' (it bears on damage, through something Pantheon does not model yet).
  const READ_ONLY = {
    zoom: 'handling', recoil: 'handling', projectileSpeed: 'handling', ammoMax: 'handling', holsterReload: 'handling', parryAngle: 'handling',
    comboDuration: 'handling', arcaneRevive: 'handling',
    accuracy: 'handling', sprintSpeed: 'handling', mobility: 'handling', movementSpeed: 'handling', dodgeSpeed: 'handling', blastRadius: 'handling', beamRange: 'handling',
    utility: 'handling', syndicateBurst: 'handling', lifeSteal: 'handling', energyRate: 'handling', energy: 'handling', bounce: 'handling', channelingDamage: 'handling',
    comboGainChance: 'not worked out', notModelled: 'not worked out'
  };
  const SPECIAL_STATS = ['element', 'physical', 'faction', 'damagePerStatusType', 'procOnCrit', 'procOnProc', 'firstShotDamage', 'lastShotDamage', 'damageOnProc', 'procRandom', 'damageOnHit', 'procCombined',
    // (Wave E round 2) An explosion when an enemy dies (a figure per kill), a status of its own on a hit, random statuses on
    // a hit, Primary Compression, flat base damage.
    'onDeath', 'onDeathHealth', 'onDeathRadius', 'procOnHit', 'procRandomHit', 'compression', 'baseFlat',
    // (Wave E round 3) Claws: an element that takes the claws' other elements, physical damage made one type, a share of
    // the primary weapon's chance.
    'clawElement', 'convertPhysical', 'fromPrimary'];
  // One mod (or arcane: kind 'arcane') at its top rank, line by line. Each line: { how, stat, text, trigger } with how =
  //   'counted'       always part of the numbers
  //   'set'           part of the numbers when you set its condition (on-kill stacks for a mod, stacks for an arcane)
  //   'trigger'       understood, but its trigger is one Pantheon has no setting for, so it is never counted
  //   'handling'      understood; changes how the weapon handles, not its damage
  //   'not worked out' understood; bears on damage through something Pantheon does not model
  //   'unknown'       text the reader does not understand
  // verdict: 'counted' (every line counted), 'set' (counted, some lines when set), 'handling' (only handling lines),
  // 'partly' (some lines counted, some not), 'not counted' (nothing reaches the numbers), 'empty' (no text).
  function auditMod(mod, kind) {
    const levels = (mod && mod.levelStats) || [];
    // (Wave E round 2) An Amp's arcanes are read by the Amp's own maths (PantheonAmp.arcaneEffects, wave F): what it
    // reads counts there when switched on.
    if (kind === 'arcane' && levels.length && arcaneType(mod) === 'Amp' && typeof PantheonAmp !== 'undefined' && PantheonAmp.arcaneEffects) {
      const fx = PantheonAmp.arcaneEffects((levels[levels.length - 1].stats || []).map(x => String(x).replace(/<[^>]+>/g, '')));
      if (fx.effects.length || fx.convert.length) return { name: (mod && mod.name) || '', verdict: 'set', lines: fx.effects.map(e => ({ how: 'set', stat: e.key, trigger: fx.trigger })).concat(fx.convert.map(c => ({ how: 'set', stat: 'convert' + c.to, trigger: fx.trigger }))) };
    }
    const fx = modEffects(mod, Math.max(0, levels.length - 1));
    const lines = [];
    const howOf = e => SPECIAL_STATS.includes(e.stat) || e.stat in SUM_ZERO ? 'counted' : (READ_ONLY[e.stat] || 'not worked out');
    // (The first or last shot of a magazine counts with the "other triggers" setting.)
    for (const e of fx.always) lines.push({ how: /ShotDamage$/.test(e.stat) ? 'set' : howOf(e), stat: e.stat, trigger: '' });
    for (const c of fx.conditional) {
      const settable = true; // every trigger has a setting: kills, weak point hit, aiming, other triggers
      for (const e of c.effects) { const h = howOf(e); lines.push({ how: h !== 'counted' ? h : settable ? 'set' : 'trigger', stat: e.stat, trigger: c.trigger }); }
      for (const l of c.unknown || []) lines.push({ how: 'unknown', text: l, trigger: c.trigger });
      if (!c.effects.length && !(c.unknown || []).length) lines.push({ how: 'unknown', text: '(nothing after the trigger)', trigger: c.trigger });
    }
    for (const l of fx.unknown) lines.push({ how: 'unknown', text: l, trigger: '' });
    const has = h => lines.some(l => l.how === h);
    const good = has('counted') || has('set'), bad = has('unknown') || has('trigger') || has('not worked out');
    const verdict = !lines.length ? 'empty' : good && !bad ? (has('set') ? 'set' : 'counted') : good ? 'partly' : !bad ? 'handling' : 'not counted';
    return { name: (mod && mod.name) || '', verdict, lines };
  }
  // Does an aura give this weapon anything the maths counts? (Rifle Amp a rifle, Steel Charge a melee weapon.)
  function auraFits(mod, weapon) {
    const fx = modEffects(mod, 0), cls = weaponClass(weapon || {});
    const melee = /Melee/.test(String(((mod && mod.levelStats && mod.levelStats[0]) || {}).stats || ''));
    const hits = e => (SPECIAL_STATS.includes(e.stat) || e.stat in SUM_ZERO) && (!e.onlyClass || e.onlyClass.includes(cls)) && (!melee || cls === 'Melee') && !(cls === 'Melee' && WEAK_STATS.includes(e.stat));
    return fx.always.some(hits) || fx.conditional.some(c => c.effects.some(hits));
  }
  // A line of mod text with its numbers and damage-type tags taken out, so lines of one kind group together.
  function auditPattern(text) {
    return String(text || '').replace(/<DT_[A-Z]+_COLOR>/g, '\u0001').replace(/<[^>]+>/g, '').replace(/\u0001/g, '<type>').replace(/[+-]?\d+(?:\.\d+)?/g, 'N').replace(/\s+/g, ' ').trim();
  }
  // Many mods at once: { total, verdicts: { verdict: count }, unknown: [{ pattern, count, mods[] }], triggers: [{ trigger,
  // count, mods[] }], notWorkedOut: [{ stat, count, mods[] }], handling: [...], mods: [{ name, verdict }] }.
  // Copies of one mod (same name) are counted once, by their worst-understood copy.
  function auditMods(mods, kind) {
    const order = ['counted', 'set', 'handling', 'partly', 'not counted', 'empty'];
    const byName = new Map();
    for (const m of mods || []) {
      const a = auditMod(m, kind);
      const had = byName.get(a.name);
      if (!had || order.indexOf(a.verdict) > order.indexOf(had.verdict)) byName.set(a.name, a);
    }
    const out = { total: byName.size, verdicts: {}, unknown: [], triggers: [], notWorkedOut: [], handling: [], mods: [] };
    const group = (list, key, name) => { let g = list.find(x => x.key === key); if (!g) { g = { key, count: 0, mods: [] }; list.push(g); } g.count++; if (!g.mods.includes(name) && g.mods.length < 60) g.mods.push(name); };
    for (const a of byName.values()) {
      out.verdicts[a.verdict] = (out.verdicts[a.verdict] || 0) + 1;
      out.mods.push({ name: a.name, verdict: a.verdict });
      for (const l of a.lines) {
        if (l.how === 'unknown') group(out.unknown, auditPattern(l.text), a.name);
        else if (l.how === 'trigger') group(out.triggers, l.trigger, a.name);
        else if (l.how === 'not worked out') group(out.notWorkedOut, l.stat, a.name);
        else if (l.how === 'handling') group(out.handling, l.stat, a.name);
      }
    }
    for (const k of ['unknown', 'triggers', 'notWorkedOut', 'handling']) out[k].sort((x, y) => y.count - x.count || String(x.key).localeCompare(String(y.key)));
    out.mods.sort((x, y) => x.name.localeCompare(y.name));
    return out;
  }

  // ---------- Weapon maths ----------
  function quantize(value, total) {
    // Damage 3.0: each type is a fraction of the modded base, rounded to 1/32 (codex 1.1).
    if (!total) return value;
    const sign = value < 0 ? -1 : 1;
    return sign * Math.floor(Math.abs(value / total) * 32 + 0.5) / 32 * total;
  }

  // Elements in order (mods top-left to bottom-right, then innate ones), combined in pairs (codex 3).
  // (s54) Every source of one primary element is one amount, standing where the first of them stands: a second
  // Toxin mod after Toxin and Cold have made Viral adds to the Viral. A Stropha in the game, 2026-11-29
  // (Virulent Scourge, Vicious Frost, then Primed Fever Strike): Viral 1,661.5 = 285% of the base and no Toxin, where
  // Pantheon showed Viral 699.6 and Toxin 961.9.
  // (s54) Weapons that load one shell at a time (the wiki's ReloadStyle "ByRound"): the seconds for each shell and the
  // seconds to begin and end, from each weapon's wiki page, read 2026-11-29. Reload time = (delay + each x magazine) /
  // (1 + reload speed) (wiki Reload), so magazine mods lengthen it. A Strun Wraith in the game: magazine 16,
  // +60% reload speed: (0.5 + 0.45 x 16) / 1.6 = 4.8 s shown (Pantheon had 5 / 1.6 = 3.1 s). Each row gives the game
  // data's own reload time at the weapon's own magazine (Strun 0.75 + 0.5 x 6 = 3.75).
  // (Wave E round 3, 2026-12-18) Weapons that spool up, from each weapon's WARFRAME Wiki page (read 2026-12-18): the
  // shots to the full rate, the share of it the first shot leaves at, and the share added each shot (a share past 1
  // is held at 1: the Gorgon's and Soma Prime's pages overshoot). A Kuva, Tenet or Coda form takes its plain one's
  // where it has no row of its own. The Kohm's spool adds pellets, not speed, and the Deth Machine Rifle's page gives
  // no numbers: neither is here.
  const SPOOL = {
    'Gorgon': { shots: 9, start: 0.2, step: 0.10667 }, 'Gorgon Wraith': { shots: 6, start: 0.2, step: 0.16 }, 'Prisma Gorgon': { shots: 7, start: 0.2, step: 0.1333 },
    'Soma': { shots: 6, start: 0.25, step: 0.15 }, 'Soma Prime': { shots: 4, start: 0.25, step: 0.3 }, 'Supra': { shots: 5, start: 0.1, step: 0.225 },
    'Supra Vandal': { shots: 4, start: 0.4, step: 0.2 }, 'Tenora': { shots: 9, start: 0.4, step: 0.075 }, 'Tenora Prime': { shots: 9, start: 0.4, step: 0.075 },
    'Cestra': { shots: 6, start: 0.6, step: 0.08 }, 'Aksomati': { shots: 6, start: 0.25, step: 0.15 }, 'Coda Bubonico': { shots: 7, start: 0.3, step: 0.1167 }
  };
  const SHELL_RELOAD = {
    'Strun': { each: 0.5, delay: 0.75 }, 'MK1-Strun': { each: 0.5, delay: 0.75 }, 'Strun Wraith': { each: 0.45, delay: 0.5 }, 'Strun Prime': { each: 0.4, delay: 0.6 },
    'Corinth': { each: 0.22, delay: 1.2 }, 'Felarx': { each: 0.4, delay: 1.3 }, 'Zarr': { each: 0.5, delay: 0.75 }, 'Kuva Zarr': { each: 0.75, delay: 1.05 }
  };
  function combineElements(list) {
    const out = [], ordered = [];
    for (const item of list) {
      const first = PRIMARY.includes(item.type) ? ordered.find(x => x.type === item.type) : null;
      if (first) first.amount += item.amount; else ordered.push({ type: item.type, amount: item.amount });
    }
    for (const item of ordered) {
      if (!PRIMARY.includes(item.type)) { out.push({ type: item.type, amount: item.amount }); continue; }
      const same = out.find(x => x.type === item.type && !x.combined);
      if (same) { same.amount += item.amount; continue; }
      const partner = out.find(x => PRIMARY.includes(x.type) && !x.combined && x.type !== item.type);
      if (partner) {
        const key = [partner.type, item.type].sort().join('+');
        partner.type = COMBINE[key]; partner.amount += item.amount; partner.combined = true;
        continue;
      }
      out.push({ type: item.type, amount: item.amount });
    }
    const merged = {};
    for (const x of out) merged[x.type] = (merged[x.type] || 0) + x.amount;
    return merged;
  }

  // The running sums of the weapon maths. A mod stat counts only when it lands in one of these (or is an element,
  // a physical type, a faction multiplier or a per-status-type bonus, which have their own handling).
  const SUM_ZERO = { critMultiplierFlat: 0, critDamageFinal: 0, damage: 0, multishot: 0, critChance: 0, critDamage: 0, statusChance: 0, fireRate: 0, reloadSpeed: 0, magazine: 0, statusDuration: 0, statusDamage: 0,
    critChanceFlat: 0, critChanceHeavyExtra: 0, critChancePerCombo: 0, statusChancePerCombo: 0, heavyDamage: 0, windUp: 0, heavyEfficiency: 0, initialCombo: 0, slamDamage: 0, bleedDamage: 0, bleedDuration: 0,
    // (From Warframe passives: a multiplier on the whole hit, an extra one on damage over time, a multiplier on the final
    // status chance, an extra hit of Cold as a share of the hit, flat Electricity on the next attack only.)
    punchThrough: 0, blastRadius: 0, chargeRate: 0, finalDamage: 0, dotExtra: 0, statusChanceFinal: 0, extraCold: 0, forcedCold: 0, nextHitElectricity: 0,
    // (s57) More of every physical type at once, like Impact, Puncture and Slash mods together (Madurai's Phoenix
    // Talons: "Physical Damage ... increased by 30%", on the Warframe's weapons and not its abilities, the wiki).
    physicalAll: 0,
    // (s52, ability buffs one at a time: a second hit of one type as a share of the whole hit (extra...), and more
    // damage of one type as a share of the base damage like an elemental mod, kept apart (elem...).)
    extraVoid: 0, extraToxin: 0, extraViral: 0, extraHeat: 0, extraElectricity: 0, extraRadiation: 0, extraCorrosive: 0,
    // (2026-12-27: extraSureToxin, the second hit always lands its status: Toxic Lash.)
    extraSureToxin: 0,
    elemViral: 0, elemHeat: 0, elemCold: 0, elemElectricity: 0, elemToxin: 0, elemRadiation: 0, elemCorrosive: 0,
    // (Weak points: used for the share of hits you say land on one. multishotLocked: an Acuity mod is fitted.)
    weakPointDamage: 0, weakPointCritChance: 0, headshotMultiplier: 0, headshotDamage: 0, bodyshotDamage: 0, multishotLocked: 0,
    // (Arcane rules: a second strike on first-tier critical hits, critical damage from Puncture status chance, damage from
    // a full reload by magazine size, a multiplier on the next shot only.)
    duplicateOnCrit: 0, critPerPunctureStatus: 0, platedRound: 0, nextShotMultiplier: 0,
    // (Melee outside a normal hit: slide attacks, finishers, how fast combo builds, reach, armour taken off per hit, Tennokai.)
    slideCritChance: 0, finisherDamage: 0, extraComboChance: 0, comboOnBleed: 0, range: 0, armorPerHit: 0,
    tennokai: 0, tennokaiDamage: 0, tennokaiCritDamage: 0, tennokaiStatusChance: 0, tennokaiChance: 0, tennokaiEvery: 0,
    // (Flat status chance points and rounds; ammo used per shot.)
    statusChanceFlat: 0, magazineFlat: 0, ammoEfficiency: 0,
    // (Wave E round 2) A multiplier on status damage (Burning Hate), and the elements and second hits of the Warframe
    // augments (Thermal Transfer's Blast, Gastroparesis's Gas ...).
    statusDamageFinal: 0, elemBlast: 0, elemGas: 0, elemMagnetic: 0, extraGas: 0, extraBlast: 0, extraMagnetic: 0,
    // (Wave E round 3) More damage on hits that are not critical (Cull the Weak).
    nonCritDamage: 0 };
  const WEAK_STATS = ['weakPointDamage', 'weakPointCritChance', 'headshotMultiplier', 'headshotDamage', 'bodyshotDamage', 'multishotLocked'];

  // build: { weapon, mods: [{ mod, rank }] (8 slots; a riven is a mod made by PantheonRiven.toMod),
  //   exilus: { mod, rank }, arcane: { mod, rank }, valence: { element, percent },
  //   conditions: { statusTypes, galvanizedStacks, arcaneStacks } }
  function computeWeapon(build) {
    const w = build.weapon || {};
    const base = (w.damagePerShot || []).map(Number);
    const baseTotal = base.reduce((a, b) => a + (b || 0), 0) || Number(w.totalDamage) || 0;
    // (s54) A Kuva, Tenet or Coda weapon's bonus element is part of the base damage an elemental mod works on. The
    // Kuva Nukor in the game, 2026-11-29 (Magnetic 42.3%, Hornet Strike): Radiation 67.2, Magnetic 28.4, and
    // Heat from Scorch and Primed Heated Charge (+225%) 215.2 = (67.2 + 28.4) x 2.25; it was worked out as 67.2 x 2.25 =
    // 151.2. Another config: Electricity 41.9 = (17.85 + 7.55) x 1.65, Blast 30.5 = 25.4 x 1.2.
    const elementBase = baseTotal * (1 + (build.valence && build.valence.element && Number(build.valence.percent) > 0 ? Number(build.valence.percent) / 100 : 0));
    const sum = Object.assign({}, SUM_ZERO);
    // The Warframe holding the weapon: a passive that is always on shows in the arsenal's numbers.
    const passive = framePassive(build);
    if (passive) for (const k of Object.keys(passive)) if (k in sum) sum[k] += passive[k];
    // Effects from outside the mods (Omoikane's planner: Incarnon evolution perks), added to the same sums;
    // damagePerStatusType joins the per-status bonus below.
    const extra = build.extraSum || null;
    if (extra) for (const k of Object.keys(extra)) if (k in sum) sum[k] += Number(extra[k]) || 0;
    // (s58) A Topaz shard's critical chance is built by kills: counted with the other triggered effects only.
    if (extra && Number(extra.critChanceIfTriggered) > 0 && (build.conditions || {}).triggered) sum.critChance += Number(extra.critChanceIfTriggered);
    const physical = { Impact: 0, Puncture: 0, Slash: 0 };
    // (s54) The earliest slot in which a mod raises each physical type, and the Tau damage the mods add: a Tau mod
    // with a physical mod makes one of Tau's combinations (PantheonDamage.TAU_RULE).
    const physicalSlot = {}, physicalOrder = []; let tauFromMods = 0, tauAt = null, seq = 0;
    const elementOrder = [];
    const factions = {};
    const unknown = [], waiting = [], triggeredOn = [];
    const conds = build.conditions || {};
    let damagePerStatus = extra ? Number(extra.damagePerStatusType) || 0 : 0;
    // Elemental mod bonuses by element (fractions of base), for status damage over time ("1 + Heat Damage Bonuses").
    const elementBonus = {};
    // Elements that add beside the elemental mods and never combine (Arcane Thermodynamic): fractions of base by element.
    const elementsApart = {};

    // The 8 mod slots, then the Exilus slot (its own position 8 for element order), then the arcane.
    const slots = (build.mods || []).map((s, i) => s && s.mod ? { mod: s.mod, rank: s.rank, index: i, kind: 'mod' } : null);
    if (build.exilus && build.exilus.mod) slots.push({ mod: build.exilus.mod, rank: build.exilus.rank, index: 8, kind: 'mod' });
    if (build.arcane && build.arcane.mod) slots.push({ mod: build.arcane.mod, rank: build.arcane.rank, index: 9, kind: 'arcane' });
    // (s57) An Arch-gun's second arcane (its Secondary slot).
    if (build.arcane2 && build.arcane2.mod) slots.push({ mod: build.arcane2.mod, rank: build.arcane2.rank, index: 9.5, kind: 'arcane' });   // (element order: after the first, before the Warframe's)
    // Warframe arcanes that buff this weapon (the page lists only those whose text names this weapon type).
    // (residual: for Theorem Demulcent, the element of the Residual arcane whose zone you stand in.)
    (build.frameArcanes || []).forEach((a, i) => { if (a && a.mod) slots.push({ mod: a.mod, rank: a.rank, index: 10 + i, kind: 'frameArcane', active: a.active !== false, residual: a.residual }); });
    // The Warframe's aura, when it buffs this weapon (Rifle Amp, Steel Charge...).
    if (build.aura && build.aura.mod) slots.push({ mod: build.aura.mod, rank: build.aura.rank, index: 12, kind: 'aura' });
    // (Jade carries two auras: build.aura2.)
    if (build.aura2 && build.aura2.mod) slots.push({ mod: build.aura2.mod, rank: build.aura2.rank, index: 13, kind: 'aura' });
    const ruleProcs = []; let firstShot = 0; const lastShots = [];
    // (Wave E round 2) Explosions when an enemy dies, Primary Compression, flat base damage (Secondary Dauntless).
    const deathBlasts = []; let compression = null, baseFlat = 0, clawElement = null, convertPhysical = null;
    const needsPrimary = [], ps = build.primaryStats || null;
    const unmet = Array.isArray(build.unmet) && build.unmet.length ? new Set(build.unmet) : null, left = [];
    const fstats = build.frameStats || null, fromFrame = [];
    const myClass = weaponClass(w);
    const isBow = weaponClass(w) === 'Bow';
    // Mod sets: pieces on this weapon plus the pieces you say are on your other gear (the wiki does not say how
    // pieces on different gear count, so that number is yours to set).
    const setsById = new Map((build.modSets || []).map(s => [s.uniqueName, s]));
    const setHere = {};
    slots.forEach(s => { if (s && s.kind === 'mod' && s.mod.modSet) setHere[s.mod.modSet] = (setHere[s.mod.modSet] || 0) + 1; });
    const setTotal = id => {
      const s = setsById.get(id);
      const n = (setHere[id] || 0) + (Number((conds.setPieces || {})[id]) || 0);
      return s ? Math.min(Number(s.numUpgradesInSet) || n, n) : n;
    };
    slots.forEach(slot => {
      if (!slot) return;
      const fx = modEffects(slot.mod, slot.rank);
      // Sacrificial set: both mods 25% stronger when both are equipped (wiki Sacrificial Set: Steel +220% -> +275%,
      // Sentient x1.32 -> x1.65, so the faction multiplier itself is scaled).
      const setBoost = slot.kind === 'mod' && SET_BOOST[slot.mod.modSet] && setsById.has(slot.mod.modSet) &&
        setTotal(slot.mod.modSet) >= (Number(setsById.get(slot.mod.modSet).numUpgradesInSet) || 99) ? SET_BOOST[slot.mod.modSet] : 1;
      if (setBoost !== 1) {
        const boost = e => Object.assign({}, e, { value: e.value * setBoost });
        fx.always = fx.always.map(boost);
        fx.conditional = fx.conditional.map(c => Object.assign({}, c, { effects: c.effects.map(boost) }));
      }
      // Arcane Avenger adds critical chance as points after all other bonuses (wiki, Arcane Avenger).
      const flatCrit = slot.kind === 'frameArcane' && slot.mod.name === 'Arcane Avenger';
      const apply = (e, times) => {
        if (e.onlyClass && !e.onlyClass.includes(myClass)) return;
        if (e.stat === 'damage' && slot.kind === 'aura' && /Melee/.test(String((slot.mod.levelStats[0] || {}).stats || '')) && myClass !== 'Melee') return;
        // (Plan 29 step 8, s53) An arcane that reads the Warframe (Primary Bulwark: +1% damage for each point of armour
        // past 1,000; Primary Overcharge: a share of its energy as multishot) is counted from the Warframe's own numbers
        // when the loadout gives them (build.frameStats: { armor, energy }), and at its most when it does not.
        let amount = e.value;
        if (e.perArmor != null && fstats && Number.isFinite(Number(fstats.armor))) { amount = Math.min(e.value, e.perArmor * Math.max(0, Number(fstats.armor) - 1000)); fromFrame.push(slot.mod.name); }
        if (e.ofEnergy != null && fstats && Number.isFinite(Number(fstats.energy))) { amount = Math.min(e.value, e.ofEnergy * Number(fstats.energy) / 100); fromFrame.push(slot.mod.name); }
        const v = amount * (times || 1) * (isBow && e.bowFactor ? e.bowFactor : 1);
        if (e.stat === 'procCombined') { ruleProcs.push(Object.assign({}, e, { value: Math.min(1, e.value) })); return; }
        if (e.stat === 'procOnHit' || e.stat === 'procRandomHit') { ruleProcs.push(Object.assign({}, e, { value: e.value * (times || 1) })); return; }
        if (e.stat === 'onDeath') { deathBlasts.push(Object.assign({ name: slot.mod.name }, e)); return; }
        if (e.stat === 'onDeathHealth' || e.stat === 'onDeathRadius') return;
        if (e.stat === 'compression') { compression = { name: slot.mod.name, value: e.value * (times || 1), keep: e.keep, efficiency: e.efficiency }; return; }
        if (e.stat === 'baseFlat') { baseFlat += v; return; }
        if (e.stat === 'clawElement') { clawElement = e.type; return; }
        if (e.stat === 'convertPhysical') { convertPhysical = e.type; return; }
        if (e.stat === 'fromPrimary') {
          const from = ps && Number.isFinite(Number(ps[e.of])) ? Number(ps[e.of]) : null;
          if (from == null) { needsPrimary.push(slot.mod.name); return; }
          if (e.of === 'critChance') sum.critChanceFlat += v * from; else sum.statusChanceFlat += v * from;
          return;
        }
        if (e.stat === 'procOnCrit' || e.stat === 'procOnProc' || e.stat === 'damageOnProc' || e.stat === 'procRandom' || e.stat === 'damageOnHit') { ruleProcs.push(Object.assign({}, e, { value: e.value * (times || 1) })); return; }
        if (e.stat === 'firstShotDamage') { firstShot += v; return; }
        if (e.stat === 'lastShotDamage') { lastShots.push({ value: v, minMagazine: e.minMagazine || 0 }); return; }
        if (e.stat === 'critChance' && flatCrit) { sum.critChanceFlat += v; return; }
        if (e.stat === 'critChance' && e.heavyFactor) sum.critChanceHeavyExtra += v * (e.heavyFactor - 1);
        if (e.stat === 'residualElement') { const type = PRIMARY.includes(slot.residual) ? slot.residual : 'Heat'; elementOrder.push({ type, amount: elementBase * v, slot: slot.index }); elementBonus[type] = (elementBonus[type] || 0) + v; return; }
        // (Arcane Thermodynamic: the slot's `residual`, Heat or Cold, counts that orb's half alone; without it, both.)
        if (e.stat === 'elementApart') { if ((slot.residual === 'Heat' || slot.residual === 'Cold') && slot.residual !== e.type) return; elementsApart[e.type] = (elementsApart[e.type] || 0) + v; elementBonus[e.type] = (elementBonus[e.type] || 0) + v; return; }
        if (e.stat === 'element') { elementOrder.push({ type: e.type, amount: elementBase * v, slot: slot.index }); elementBonus[e.type] = (elementBonus[e.type] || 0) + v; if (e.type === 'Tau' && slot.kind === 'mod') { tauFromMods += elementBase * v; if (!tauAt) tauAt = { slot: slot.index, seq: seq++ }; } }
        else if (e.stat === 'physical') { physical[e.type] += v; if (v > 0 && slot.kind === 'mod' && (physicalSlot[e.type] == null || slot.index < physicalSlot[e.type])) physicalSlot[e.type] = slot.index; if (v !== 0 && slot.kind === 'mod') physicalOrder.push({ type: e.type, slot: slot.index, seq: seq++ }); }
        // Faction sources add inside one bracket: Bane x1.3 and a riven's x1.45 give x1.75 (wiki, Faction Damage Bonus).
        else if (e.stat === 'faction') factions[e.faction] = (factions[e.faction] || 1) + (e.value - 1) * (times || 1);
        else if (e.stat === 'damagePerStatusType') damagePerStatus += v;
        else if (e.stat in sum) sum[e.stat] += v;
      };
      fx.always.forEach(e => apply(e));
      // (Plan 29 step 4, s53) build.unmet: the game ids of fitted mods and arcanes whose condition nothing in the
      // loadout can meet (PantheonNeeds). Their triggered parts are left out whatever is ticked; the parts that are
      // always on stay.
      if (unmet && unmet.has(slot.mod.uniqueName)) { if (fx.conditional.length) left.push(slot.mod.name); return; }
      for (const c of fx.conditional) {
        // Mods: On Kill parts use the on-kill stacks you set. Arcanes: their trigger is assumed met for the stacks you set.
        // Warframe arcanes: on or off ("assume active"), full stacks when on.
        // A mod or aura: its trigger and conditions against what you set (kills, weak point hit, aiming, other triggers).
        const stacks = slot.kind === 'arcane' ? Math.min(c.stacks, Number(conds.arcaneStacks) || 0) : slot.kind === 'frameArcane' ? (slot.active ? c.stacks : 0)
          : conditionalTimes(c, conds)
            // The game's arsenal screen, in an Incarnon form only, counts a mod's stacking on-kill bonus at its
            // unranked value, one stack (1/11 of a rank 10 mod's): the owner's Dera Vandal, 2026-11-26: Galvanized
            // Chamber alone, multishot 1.8 shown and Total 698 = 382 x (1.8 + 0.3 / 11), the normal attack 1.8 flat;
            // Galvanized Scope alone, form critical 37.5% -> 38.9% (x (1 + 0.4 / 11)), the normal attack unchanged.
            // (s54) Guns only. A melee weapon's form shows none of it: an Ack & Brunt, 2026-11-29, with
            // Berserker Fury, Galvanized Steel and Galvanized Elementalist: form attack speed 0.833, critical damage 2x,
            // status 38%, the same as its normal attack.
            || (conds.arsenal && w.incarnonForm && !isMelee(w) && slot.kind === 'mod' && /Kill/.test(c.trigger) && c.stacks > 1 ? 1 / ((Number(slot.mod && slot.mod.fusionLimit) || 10) + 1) : 0);
        if (stacks > 0) c.effects.forEach(e => apply(e, stacks));
        // (s57, redesign) Every triggered part counted, with its trigger and stacks: the Build page names them under
        // each figure (the owner: each figure must say what it counts).
        if (stacks > 0 && c.effects.length) triggeredOn.push({ name: slot.mod.name, trigger: c.trigger, stacks: Math.round(stacks * 100) / 100, of: c.stacks, fightOnly: c.effects.every(e => /^(procCombined|procOnCrit|procOnProc|procRandom|damageOnProc|procOnHit|procRandomHit|statusDamageFinal)$/.test(e.stat)) });
        (c.unknown || []).forEach(line => unknown.push(slot.mod.name + ': ' + line));
        // (s54) A mod's triggered part that is understood but left out because its setting is not ticked: named with
        // the setting that counts it. (It used to be listed with the lines Pantheon cannot read, as having "no
        // setting", also while its setting was ticked and it was counted.)
        if (slot.kind === 'mod' && !/Kill/.test(c.trigger) && c.effects.length && !(stacks > 0)) { const off = conditionalSettings(c, conds); if (off.length) waiting.push({ mod: slot.mod.name, trigger: c.trigger, settings: off }); }
      }
      fx.unknown.forEach(line => unknown.push(slot.mod.name + ': ' + line));
    });
    // (Wave E round 2) Flat base damage (Secondary Dauntless: 36 a hit) is the weapon's own damage made larger, so every
    // part of the hit grows with it: a factor on the whole hit. Primary Compression: for each metre of explosion radius
    // lost (0.8 of it), its bonus, multiplying the rest (wiki), and its ammo efficiency.
    // (Wave E round 3) A Conditioning mod: the claws' own physical damage, all of it, becomes one type before the mods.
    if (convertPhysical) { const to = PHYSICAL.indexOf(convertPhysical); let all = 0; PHYSICAL.forEach((t, i) => { all += base[i] || 0; base[i] = 0; }); base[to] = all; }
    if (baseFlat > 0 && baseTotal > 0) sum.finalDamage = (1 + sum.finalDamage) * (1 + baseFlat / baseTotal) - 1;
    let compressed = null;
    if (compression) {
      const radius = Number(w.aoeRadius) > 0 ? Number(w.aoeRadius) * (1 + Math.max(-0.9, sum.blastRadius || 0)) : 0;
      const lost = radius * (1 - (compression.keep || 0));
      compressed = { name: compression.name, radius, lost, bonus: compression.value * lost, efficiency: compression.efficiency * lost };
      if (lost > 0) { sum.finalDamage = (1 + sum.finalDamage) * (1 + compressed.bonus) - 1; sum.ammoEfficiency += compressed.efficiency; }
    }
    // Magazine edges, counted with the other triggers: the bonus of the first (or last) shot spread over the magazine.
    if (conds.triggered && w.magazineSize) {
      const mag = Math.max(1, Math.round(Number(w.magazineSize) * (1 + sum.magazine)));
      sum.damage += firstShot / mag;
      for (const l of lastShots) if (mag >= l.minMagazine) sum.damage += l.value / mag;
    }
    // Primary Plated Round (wiki): after a full reload, 15 x sqrt(5 x magazine) % added to base damage mods; lower ranks
    // are taken as a share of that (the page gives the top rank's table).
    if (sum.platedRound && w.magazineSize) sum.damage += sum.platedRound * 0.15 * Math.sqrt(5 * Math.max(1, Math.round(Number(w.magazineSize) * (1 + sum.magazine))));
    // (2026-12-27) A riven's negative stat can take away more than there is: a rifle riven's -150% critical chance is common
    // enough, for nothing else on the build raises it. The game has no critical chance, damage or shots below none, where
    // these sums went on below zero: a build with such a riven was shown weaker than it is, or with negative damage. So
    // chance and damage stop at none here and further down, a magazine holds at least one round, and what a build cannot
    // do without (its shots, rates, reload, critical multiplier, status time) keeps a twentieth, as charge times do.
    for (const k of ['multishot', 'critDamage', 'fireRate', 'reloadSpeed', 'chargeRate', 'windUp', 'statusDuration']) sum[k] = Math.max(-0.95, sum[k]);
    // An Acuity mod sets multishot back to the weapon's own, whatever else is fitted (wiki Primary Acuity).
    if (sum.multishotLocked) sum.multishot = 0;
    // (2026-12-20, weapon-coded abilities B2) An attack the game keeps out of some bonuses: w.unaffected names the sums
    // it does not take, whatever raised them (mods, arcanes, the buffs in extraSum). Glory's alternate fire takes no
    // base damage, multishot or fire rate (wiki Glory; PantheonAbilities.EXALTED_UNAFFECTED).
    // (2026-12-21, B1) An exalted weapon's innate base damage bonus (Peacemaker's +150% x Strength on the Regulators,
    // PantheonAbilities.exaltedWeapon's innateDamage) adds to the damage mods, as the game's stats screen shows.
    if (Number(w.innateDamage) > 0) sum.damage += Number(w.innateDamage);
    // (2026-12-22) An exalted weapon's ramp while firing (Peacemaker: PantheonAbilities.exaltedWeapon's rampFactor)
    // multiplies the damage apart from the mods, as the owner's field tests showed.
    if (Number(w.rampFactor) > 0 && Number(w.rampFactor) !== 1) sum.finalDamage = (1 + sum.finalDamage) * Number(w.rampFactor) - 1;
    for (const k of Array.isArray(w.unaffected) ? w.unaffected : []) if (k in sum) sum[k] = 0;
    // (s57) Condition Overload-style bonus: per status type on the target, applied by this attack's rule (adding beside
    // the damage mods, multiplying, or none; conditionOverloadRule). It was added to the damage mods for every attack.
    // It is the game's "Direct Damage": status damage over time is worked out without it (damageBonus below).
    const coBonus = damagePerStatus * (Number(conds.statusTypes) || 0);
    const coRule = coBonus > 0 ? conditionOverloadRule(w) : { mode: 'add', share: 1, fixed: null, why: '' };

    // Set bonuses that change weapon numbers (ExportModSet text for the piece count):
    // Gladiator "N% Melee Critical Chance per Combo Multiplier" joins Blood Rush (wiki Critical Hit);
    // Vigilante "N% chance to enhance Critical Hits from Primary Weapons" (+1 crit tier, primaries; wiki Vigilante Set);
    // Nira "Increase damage from Slam Attacks by +N%" adds to Seismic Wave (wiki Nira's Set).
    let vigilante = 0;
    const sets = [];
    for (const s of build.modSets || []) {
      const here = setHere[s.uniqueName] || 0, elsewhere = Number((conds.setPieces || {})[s.uniqueName]) || 0;
      const total = setTotal(s.uniqueName);
      if (!total) continue;
      const text = String((s.stats || [])[total - 1] || '');
      let counted = true, m;
      if ((m = /^(\d+(?:\.\d+)?)% Melee Critical Chance per Combo Multiplier/.exec(text))) { if (w.productCategory === 'Melee') sum.critChancePerCombo += Number(m[1]) / 100; else counted = false; }
      else if ((m = /^(\d+(?:\.\d+)?)% chance to enhance Critical Hits from Primary Weapons/.exec(text))) { if (w.productCategory === 'LongGuns') vigilante = Number(m[1]) / 100; else counted = false; }
      else if ((m = /^Increase damage from Slam Attacks by \+(\d+(?:\.\d+)?)%/.exec(text))) { if (w.productCategory === 'Melee') sum.slamDamage += Number(m[1]) / 100; else counted = false; }
      else if (SET_BOOST[s.uniqueName]) counted = total >= (Number(s.numUpgradesInSet) || 99);
      else counted = false;
      sets.push({ id: s.uniqueName, here, elsewhere, total, of: Number(s.numUpgradesInSet) || null, text, counted });
    }

    // Innate elements: the weapon's own primary elements and a Kuva/Tenet/Coda bonus go last, except an
    // innate element that a mod also adds, which joins that mod's position (codex 3.3, 3.4).
    const innate = [];
    base.forEach((v, i) => { if (v && PRIMARY.includes(TYPES[i])) innate.push({ type: TYPES[i], amount: v }); });
    if (build.valence && build.valence.element && build.valence.percent) {
      innate.push({ type: build.valence.element, amount: baseTotal * build.valence.percent / 100 });
      // The Kuva/Tenet/Coda bonus counts as an elemental bonus for its DoT (wiki Gas: Valence Formation applies).
      elementBonus[build.valence.element] = (elementBonus[build.valence.element] || 0) + build.valence.percent / 100;
    }
    // (s58) An element from outside the mods (a Violet Archon shard's Electricity, extra.shardElements): it joins a mod
    // that adds the same element, else goes with the innate group in Heat > Cold > Electricity > Toxin order
    // (Overframe.gg's notes, 2026-12-07; the wiki: "Electricity will combine with Mods"). Not checked in the game.
    for (const [type, v] of Object.entries((extra && extra.shardElements) || {})) {
      if (!PRIMARY.includes(type) || !(Number(v) > 0)) continue;
      innate.push({ type, amount: elementBase * Number(v) });
      elementBonus[type] = (elementBonus[type] || 0) + Number(v);
    }
    for (const inn of innate) {
      const joined = elementOrder.find(e => e.type === inn.type);
      if (joined) joined.amount += inn.amount; else elementOrder.push(Object.assign({ slot: 99 }, inn));
    }
    // Stable sort: inside one slot (a riven with several elements) the listed order stays; only the
    // innate group (slot 99) is ordered Heat > Cold > Electricity > Toxin (codex 3.4).
    elementOrder.sort((a, b) => a.slot - b.slot || (a.slot === 99 ? PRIMARY.indexOf(a.type) - PRIMARY.indexOf(b.type) : 0));
    // (s54) Sepsis Claws: "Converts all elemental damage from these claws to Toxin damage". Heat, Cold, Electricity
    // and Toxin all become Toxin; an element a mod adds already combined (Radon Claws' Radiation) stays. A Panzer
    // Vulpaphyla's claws in the game, 2026-11-30: Toxin 2,167.2 = 5.6 x 387, Radiation 232.2, Slash 193.5.
    // (Wave E round 3) Burning, Chilling and Shocking Claws the same, each with its element.
    if (clawElement) for (const e of elementOrder) if (PRIMARY.includes(e.type)) e.type = clawElement;
    const elements = combineElements(elementOrder);
    // (s54) Tau from a mod with a physical mod on the same weapon: Bind, Marrow or Rend (PantheonDamage.TAU_RULE). From
    // Update 45's notes: it needs both mods, and a weapon with no physical damage of its own (the Haalvu, a Grimoire)
    // makes none. Still assumed (the notes are silent): the Tau damage the mods add is counted as the new type, the
    // weapon's own Tau stays Tau, and with several physical mods the one in the earliest slot decides.
    // (Wave E round 4, the wiki's Tau page) The physical type listed just before the Tau mod decides (its Rending Strike
    // example), one the weapon has itself; a riven's negative physical stat counts too. With none before, the first
    // after (assumed).
    let tauCombo = null;
    if (tauFromMods > 0 && elements.Tau > 0) {
      const own = physicalOrder.filter(p => (base[PHYSICAL.indexOf(p.type)] || 0) > 0);
      const before = own.filter(p => tauAt && (p.slot < tauAt.slot || (p.slot === tauAt.slot && p.seq < tauAt.seq)));
      const pickP = before.length ? before[before.length - 1] : own[0];
      const ordered = pickP ? [pickP.type].concat(own.map(p => p.type).filter((t, i, all) => t !== pickP.type && all.indexOf(t) === i)) : [];
      const made = D.tauCombination(ordered, PHYSICAL.some((t, i) => (base[i] || 0) > 0), { after: !before.length });
      if (made && D.TAU_RULE.merge) {
        const moved = Math.min(elements.Tau, tauFromMods);
        elements[made.type] = (elements[made.type] || 0) + moved;
        elements.Tau -= moved; if (!(elements.Tau > 1e-9)) delete elements.Tau;
        tauCombo = Object.assign({ estimate: !!D.TAU_RULE.estimate || made.after }, made);
      }
    }

    // (2026-12-26) Arcane Thermodynamic's Heat and Cold: a share of the same base as an elemental mod's, added after the
    // elements have combined, so they stay Heat and Cold and join only damage of their own type.
    for (const [t, v] of Object.entries(elementsApart)) elements[t] = (elements[t] || 0) + elementBase * v;

    // Per-type damage before base damage mods, quantized, then x (1 + damage mods).
    const types = {};
    // (s54) A slot of DE's list past the ones Pantheon has a name for is a damage type the game added: it is kept
    // under "Unknown damage N" and counted in the hit, with no weakness or status of its own, and the result says so.
    const unknownTypes = D.unknownSlots(base).map(u => u.type);
    PHYSICAL.forEach((t, i) => { const v = (base[i] || 0) * Math.max(0, 1 + physical[t] + (sum.physicalAll || 0)); if (v) types[t] = v; });
    base.forEach((v, i) => { const t = D.slotType(i); if (v && !PHYSICAL.includes(t) && !PRIMARY.includes(t)) types[t] = (types[t] || 0) + v; });
    for (const [t, v] of Object.entries(elements)) types[t] = (types[t] || 0) + v;
    const preTotal = Object.values(types).reduce((a, b) => a + b, 0);
    // (s57) The hit's factor before the final multipliers, with the Condition Overload-style bonus by its rule. A stance
    // carries the page's share for its neutral combo (build.stanceName). "add": the bonus joins beside the damage mods and
    // is not raised by the final multipliers, so here it is divided by them (the hit is factor x final multipliers).
    const coShare = coRule.share * (isMelee(w) ? coStanceShare(build.stanceName, 'Neutral') : 1);
    const coOn = coBonus > 0 && coRule.mode !== 'none' && coShare > 0;
    const mult = Math.max(0, !coOn || coRule.fixed ? 1 + sum.damage : coRule.mode === 'multiply' ? (1 + sum.damage) * (1 + coBonus * coShare) : 1 + sum.damage + coBonus * coShare / (1 + sum.finalDamage));
    const perType = {};
    for (const [t, v] of Object.entries(types)) perType[t] = quantize(v, baseTotal) * mult * (1 + sum.finalDamage);
    let perShot = Object.values(perType).reduce((a, b) => a + b, 0);
    // A bonus from a fixed number (Artemis Bow's 75 an arrow, Noctua's 200): that number x the bonus, spread over the
    // hit's types as they stand.
    if (coOn && coRule.fixed && perShot > 0) { const k = 1 + coRule.fixed * coBonus / perShot; for (const t of Object.keys(perType)) perType[t] *= k; perShot *= k; }
    // (Narin's Sangodae: an extra hit of Cold worth a share of the whole hit.)
    // (s52) An ability's damage of one type: like an elemental mod (a share of the base damage, raised by the damage
    // mods and multipliers as the rest is), then a second hit as a share of the whole hit before any second hit.
    for (const t of D.ELEMENTAL) { const sh = sum['elem' + t]; if (sh > 0 && baseTotal > 0) perType[t] = (perType[t] || 0) + baseTotal * sh * mult * (1 + sum.finalDamage); }
    // (2026-12-27) Such a buff raises its element's damage over time too, as an elemental mod does (WARFRAME Wiki, Gas
    // Damage: "Gas Damage Bonuses include Valence Formation"; taken the same for the other buffs of this kind).
    for (const t of D.ELEMENTAL) { const sh = sum['elem' + t]; if (sh > 0) elementBonus[t] = (elementBonus[t] || 0) + sh; }
    perShot = Object.values(perType).reduce((a, b) => a + b, 0);
    const hitBeforeExtras = perShot;
    // (2026-12-27) A second hit is a hit of its own (WARFRAME Wiki, Extra Hit): the weapon's own hit keeps the chances of
    // its statuses (ownTypes), the second one rolls its own status, damage over time from it starts from its own damage,
    // and faction bonuses raise it once more than the hit (an ability's here, sum.dotExtra; a mod's where the enemy is
    // known). The page's example: Toxic Lash on 100 damage with +90% Toxin is 57, its status ticks for 57 x 0.5 x 1.9.
    // extraHits: [{ type, damage (one projectile's, before crits), lands: 'sure', 'rolls' or 'counted' (its status is in
    // forcedProcs already: Sangodae's Cold) }].
    const ownTypes = Object.assign({}, perType), extraHits = [], again = 1 + Math.max(0, sum.dotExtra);
    const second = t => {
      const damage = hitBeforeExtras * sum['extra' + t] * again;
      if (!(damage > 0)) return;
      perType[t] = (perType[t] || 0) + damage;
      extraHits.push({ type: t, damage, lands: sum['extraSure' + t] > 0 ? 'sure' : t === 'Cold' && sum.forcedCold ? 'counted' : 'rolls' });
    };
    second('Cold');
    for (const t of ['Void', 'Toxin', 'Viral', 'Heat', 'Electricity', 'Radiation', 'Corrosive', 'Gas', 'Blast', 'Magnetic']) second(t);
    perShot = Object.values(perType).reduce((a, b) => a + b, 0);

    const multishot = (Number(w.multishot) || 1) * (1 + sum.multishot);
    // Melee combo multiplier (x1, then x2 at 20 hits ... x12; wiki Melee Combo). Blood Rush / Weeping Wounds:
    // Base x [1 + mods + bonus x (combo - 1)] (+ flat crit points, e.g. Arcane Avenger) (wiki Blood Rush, Weeping Wounds).
    // (s52) melee: anything that swings (a melee weapon, an Arch-melee, a companion's blade). ground: a Warframe's own
    // melee weapon, the only kind with heavy attacks, slams and slide attacks. An Arch-melee and a companion's blade build
    // no combo (s53, audit N2: the wiki gives Arch-melee no combo time).
    const melee = isMelee(w), ground = w.productCategory === 'Melee';
    const comboRule = comboRuleOf(w);
    const combo = hasCombo(w) ? Math.max(1, Math.min(comboRule.most, Number(conds.comboMultiplier) || 1)) : 1;
    const comboCrit = sum.critChancePerCombo * (combo - 1);
    // A weapon record can say that its base critical chance grows with the build's status chance, or its base status
    // chance with the critical chance (Incarnon evolutions: Dera's High Ground, "+25% of current Status Chance to base
    // Critical Chance, up to 35%"; the owner's Dera Vandal arsenal, 2026-11-26: status 108% -> critical 8% + 27% = 35%).
    // w.critFromStatus / w.statusFromCrit: { k, max }. Each is worked out from the other stat without its own bonus.
    const statMult = Math.max(0, 1 + sum.statusChance + sum.statusChancePerCombo * (combo - 1)) * (1 + sum.statusChanceFinal), critMult = Math.max(0, 1 + sum.critChance + comboCrit);
    const plainStatus = (Number(w.procChance) || 0) * statMult + sum.statusChanceFlat, plainCrit = (Number(w.criticalChance) || 0) * critMult + sum.critChanceFlat;
    const grow = (rule, from) => (rule && Number(rule.k) > 0 ? Math.min(Number(rule.max) > 0 ? Number(rule.max) : Infinity, Number(rule.k) * Math.max(0, from)) : 0);
    // (critFromStatus.from: the base status chance to read in place of this record's own; an Incarnon form reads the normal attack's.)
    const statusFor = w.critFromStatus && Number(w.critFromStatus.from) > 0 ? Number(w.critFromStatus.from) * statMult + sum.statusChanceFlat : plainStatus;
    const critBase = (Number(w.criticalChance) || 0) + grow(w.critFromStatus, statusFor), statusBase = (Number(w.procChance) || 0) + grow(w.statusFromCrit, plainCrit);
    const critChance = critBase * critMult + sum.critChanceFlat;
    // (The weapon's own multiplier in the game's steps: quantCritMultiplier.)
    const baseCritMultiplier = settings.critSteps ? quantCritMultiplier(Number(w.criticalMultiplier) || 1) : (Number(w.criticalMultiplier) || 1);
    let critMultiplier = baseCritMultiplier * (1 + sum.critDamage);
    const statusChance = statusBase * statMult + sum.statusChanceFlat;
    // Melee Doughty (wiki): Puncture's share of the damage x status chance, per 10%, added to the critical multiplier, to +50.
    // Arcane Crepuscular: a flat bonus on top of the modded multiplier (wiki).
    critMultiplier += sum.critMultiplierFlat;
    // (s57) A critical damage buff that multiplies every other source (Electric Shield, WARFRAME Wiki: "multiplicative to
    // all other sources of critical damage").
    if (sum.critDamageFinal) critMultiplier *= 1 + sum.critDamageFinal;
    if (sum.critPerPunctureStatus && perShot) critMultiplier += Math.min(50, Math.round((perType.Puncture || 0) / perShot * statusChance * 10 * sum.critPerPunctureStatus * 10) / 10);
    // Heavy attack (wiki Melee): [base x (1 + damage mods + "Melee Damage on Heavy Attack") x elements] x heavy multiplier
    // x combo multiplier. The heavy multiplier is DE's heavyAttackDamage / totalDamage (Fragor 1,200 / 200 = x6 as on the wiki).
    // Crit chance from True Steel variants and melee rivens counts twice on heavies. Wind-up time / (1 + wind-up speed) is
    // assumed (the wiki gives no formula). Heavy Attack Efficiency keeps that share of combo, capped at 90%.
    // (s57) A heavy attack's damage-mod bracket, with the Condition Overload-style bonus by its rule and the stance's
    // share for heavy attacks (perShot / mult is the hit with its final multipliers, which the "add" bonus is not raised by).
    const coHeavy = coOn && !coRule.fixed ? coBonus * coRule.share * coStanceShare(build.stanceName, 'Heavy Attack') : 0;
    const heavyBracket = extra => Math.max(0, coRule.mode === 'multiply' ? (1 + sum.damage + extra) * (1 + coHeavy) : 1 + sum.damage + extra + coHeavy / (1 + sum.finalDamage));
    const hitUnmodded = mult > 0 ? perShot / mult : 0;
    let heavy = null;
    const mf = ground ? meleeFacts(w) : null;
    if (ground && mf.heavy) {
      const heavyMultiplier = mf.heavy;
      const perHit = hitUnmodded * heavyBracket(sum.heavyDamage) * heavyMultiplier * combo;
      const hcc = critBase * Math.max(0, 1 + sum.critChance + sum.critChanceHeavyExtra + comboCrit) + sum.critChanceFlat;
      const efficiency = Math.min(0.9, sum.heavyEfficiency);
      const hits = combo >= 2 ? (combo - 1) * comboRule.hits : 0;
      const kept = Math.floor(hits * efficiency);
      heavy = {
        multiplier: heavyMultiplier, thrown: !!mf.heavyThrown, radius: mf.heavyThrown ? mf.heavyRadius : null, combo, perHit, critChance: hcc, avgCrit: 1 + hcc * (critMultiplier - 1),
        windUp: mf.windUp ? mf.windUp / (1 + sum.windUp) : null, efficiency, comboAfter: 1 + Math.floor(kept / comboRule.hits),
        initialCombo: sum.initialCombo
      };
      heavy.avgHit = heavy.perHit * heavy.avgCrit;
      // Tennokai (wiki Melee): a melee hit has a 15% chance of a 2 s opening for a heavy attack that costs no combo.
      // It is a heavy attack, so the heavy and combo multipliers apply. Master's Edge and Truth's Flame add to base damage
      // mods; Dreamer's Wrath multiplies the chance and adds to critical damage mods; Discipline's Merit makes it every
      // N hits. Condition's Perfection's status chance is added to status chance mods (the page does not say how).
      if (sum.tennokai) {
        const tPerHit = hitUnmodded * heavyBracket(sum.heavyDamage + sum.tennokaiDamage) * heavyMultiplier * combo;
        const tCritMultiplier = critMultiplier + baseCritMultiplier * sum.tennokaiCritDamage;
        const chance = sum.tennokaiEvery ? 1 / sum.tennokaiEvery : Math.min(1, 0.15 * (1 + sum.tennokaiChance));
        heavy.tennokai = { perHit: tPerHit, critMultiplier: tCritMultiplier, avgHit: tPerHit * (1 + hcc * (tCritMultiplier - 1)), chance, every: sum.tennokaiEvery || null,
          statusChance: statusBase * Math.max(0, 1 + sum.statusChance + sum.statusChancePerCombo * (combo - 1) + sum.tennokaiStatusChance) * (1 + sum.statusChanceFinal) + sum.statusChanceFlat };
      }
    }
    // The arsenal's fire rate, and the rate shots really leave at. A charged shot must be held first (wiki Damage/
    // Calculation): 1 / (charge time + 1 / fire rate), with fire rate mods shortening both, which is the arsenal's
    // rate times 1 / (1 + charge time x the weapon's own fire rate). Everything that counts shots uses `fireRate`;
    // the arsenal check and the fire rate shown use `arsenalFireRate`.
    // (s54) A burst weapon: the Arsenal lists bursts a second (the wiki's Fire Rate, put on the record as burstRate
    // by PantheonAttacks.burstRates), where the game data's own figure is shots a second. A player's weapons in the
    // game, 2026-11-29: Burston with Critical Delay 4 = 5 x 0.8 (the game data: 7.83, so 6.27); Akarius with Lethal
    // Torrent 6.93 = 4.33 x 1.6 (the game data: 4.25, so 6.8). Shots are still counted at the game data's rate.
    // (s54) A Cannonade mod (Semi-Rifle, Semi-Pistol, Semi-Shotgun Cannonade) fixes the fire rate: nothing changes it.
    // The game's Arsenal shows it with a lock. Read in the game, 2026-11-30, on a Vectis with Semi-Rifle Cannonade and
    // Critical Delay (-20% fire rate): 1.5, and 1.33 in its Incarnon form, each the weapon's own rate.
    const fireRateLocked = (build.mods || []).concat([build.exilus]).some(s => s && s.mod && / Cannonade$/.test(String(s.mod.name || '')));
    if (fireRateLocked) sum.fireRate = 0;
    const burst = /^(auto )?burst$/i.test(String(w.trigger || '')) && Number(w.burstRate) > 0 ? Number(w.burstRate) : 0;
    const arsenalFireRate = (burst || Number(w.fireRate) || 1) * (1 + sum.fireRate);
    const rateFacts = RATE_FACTS.get(w.uniqueName) || null;
    const chargeTime = rateFacts && Number(rateFacts.chargeTime) > 0 && /^charge$/i.test(String(w.trigger || '')) ? Number(rateFacts.chargeTime) : 0;
    // (s54) A charge rate mod shortens the charge only (Shell Rush +50%: a Velocitus in the game, 2026-11-30, charge
    // time 0.67 s = 1 / 1.5). With none fitted this is the line it was.
    const chargeFactor = !chargeTime ? 1 : sum.chargeRate ? (1 / (chargeTime / Math.max(0.05, 1 + sum.fireRate + sum.chargeRate) + 1 / ((Number(w.fireRate) || 1) * Math.max(0.05, 1 + sum.fireRate)))) / ((Number(w.fireRate) || 1) * Math.max(0.05, 1 + sum.fireRate)) : 1 / (1 + chargeTime * (Number(w.fireRate) || 1));
    const ammoCost = rateFacts && Number(rateFacts.ammoCost) > 0 && w.productCategory !== 'SpecialItems' ? Number(rateFacts.ammoCost) : 1;
    const magazine = w.magazineSize ? Math.max(1, Math.round(Number(w.magazineSize) * (1 + sum.magazine)) + sum.magazineFlat) : null;
    // Ammo efficiency (wiki Ammo): each shot uses 1 - efficiency of a round, sources add, capped at 75%.
    const ammoEfficiency = Math.max(0, Math.min(0.75, sum.ammoEfficiency));
    const magazineShots = magazine ? magazine / ammoCost / (1 - ammoEfficiency) : null;
    // (Wave E round 3, 2026-12-18) A burst weapon fires its shots at the wiki's rate (Fire Rate page): burst count /
    // (1 / fire rate + (count - 1) x burst delay), where the fire rate is bursts a second and fire rate mods shorten
    // both, the delay only by a net gain ("Burst Delay is not affected by net negative Fire Rate bonuses"). The game
    // data's shots a second count one delay more (Burston: 7.83 against 9.32), so the wiki's is taken. Assumed, to check
    // in the game by timing a magazine.
    const burstRow = burst && BURST_ROWS[w.uniqueName] && Math.abs(BURST_ROWS[w.uniqueName].rate - burst) < 1e-6 ? BURST_ROWS[w.uniqueName] : null;
    const burstShotRate = burstRow && !chargeTime ? burstRow.count / (1 / Math.max(0.05, burst * (1 + sum.fireRate)) + (burstRow.count - 1) * burstRow.delay / (1 + Math.max(0, sum.fireRate))) : 0;
    // (Wave E round 3) A weapon that spools up (SPOOL, each weapon's wiki page): its first shots leave slower, from
    // `start` of its rate, `step` more each shot, to the full rate. Fire rate mods speed the spool as they speed
    // the rest (Fire Rate page: the bonus "also affects Spool-up Time"). Assumed: the trigger is held for a whole
    // magazine, so the spool is paid once a magazine.
    const sp = SPOOL[w.name] || SPOOL[String(w.name || '').replace(/^(Kuva|Tenet|Coda) /, '')] || null;
    let spool = null;
    if (sp && magazineShots > 0) {
      const n = Math.min(sp.shots, Math.floor(magazineShots));
      let slow = 0;
      for (let i = 0; i < n; i++) slow += 1 / Math.min(1, sp.start + i * sp.step);
      spool = { shots: sp.shots, start: sp.start, step: sp.step, factor: magazineShots / (slow + Math.max(0, magazineShots - n)) };
    }
    const fireRate = (burstShotRate || (Number(w.fireRate) || 1) * (1 + sum.fireRate) * chargeFactor) * (spool ? spool.factor : 1);
    // (s54) A weapon that loads one shell at a time takes longer with a larger magazine (SHELL_RELOAD).
    const shell = SHELL_RELOAD[w.name] || null;
    const reload = !w.reloadTime ? null : shell && magazine ? (shell.delay + shell.each * magazine) / (1 + sum.reloadSpeed) : Number(w.reloadTime) / (1 + sum.reloadSpeed);
    // Vigilante: on a crit, p chance of one tier more ("X% chance for +100% flat crit chance on crits", wiki Vigilante Set),
    // so the expected tier is CC + p x min(CC, 1).
    // (Wave E round 3) Cull the Weak: the hits that are not critical (1 - CC of them, none past 100%) deal more.
    const avgCrit = Math.max(0, 1 + (critChance + vigilante * Math.min(critChance, 1)) * (critMultiplier - 1) + sum.nonCritDamage * Math.max(0, 1 - critChance));
    // Melee Duplicate (wiki): a critical hit of the first tier strikes a second time, as a hit of its own. Taken at full
    // damage (the page does not say). Chance of exactly the first tier: CC below 100%, 2 - CC between 100% and 200%.
    const strikeFactor = 1 + (melee ? Math.min(1, sum.duplicateOnCrit) * Math.max(0, critChance <= 1 ? critChance : 2 - critChance) : 0);
    // Weak points (guns). You set the share of hits that land on one, its multiplier (3 on a usual humanoid head)
    // and whether it is a head. Wiki Primary Acuity: Weak Point Damage adds to the multiplier, at 1.5x on a head;
    // headshot multiplier bonuses (Target Acquired, Deadhead) add together and multiply it: 1.3 x (3 + 1.5 x 3.5).
    // Meticulous Aim's Headshot Damage joins them (its page adds it to Target Acquired). Weak point critical chance adds
    // to critical chance mods. On a head a critical hit counts double: tier multiplier 1 + tier x (2 x CM - 1)
    // (wiki Critical Hit, not checked in game). Bodyshot Damage multiplies the other hits.
    const wpShare = melee ? 0 : Math.max(0, Math.min(1, (Number(conds.weakPointShare) || 0) / 100));
    const wpBase = Number(conds.weakPointMultiplier) > 0 ? Number(conds.weakPointMultiplier) : 3;
    const wpHead = conds.weakPointHead !== false;
    const wpMultiplier = (wpBase + (wpHead ? 1.5 : 1) * sum.weakPointDamage) * (wpHead ? 1 + sum.headshotMultiplier + sum.headshotDamage : 1);
    // (2026-12-27) From the same base as the hit's (critBase: with what an evolution adds from the status chance).
    const wpCritChance = critBase * Math.max(0, 1 + sum.critChance + comboCrit + sum.weakPointCritChance) + sum.critChanceFlat;
    const wpAvgCrit = 1 + (wpCritChance + vigilante * Math.min(wpCritChance, 1)) * ((wpHead ? 2 : 1) * critMultiplier - 1);
    const bodyFactor = melee ? 1 : Math.max(0, 1 + sum.bodyshotDamage);
    const aimFactor = (1 - wpShare) * bodyFactor + (avgCrit > 0 ? wpShare * wpMultiplier * wpAvgCrit / avgCrit : 0);
    const weak = melee ? null : { share: wpShare, base: wpBase, head: wpHead, multiplier: wpMultiplier, critChance: wpCritChance, avgCrit: wpAvgCrit, bodyFactor,
      hit: perShot * wpMultiplier, avgHit: perShot * wpMultiplier * wpAvgCrit, factor: aimFactor };
    // Slams (wiki Melee): 2x weapon damage (3x heavy slams), x (1 + Slam Damage) as its own multiplier; heavy slams
    // also take the combo multiplier and "Melee Damage on Heavy Attack". DE's slamRadialDamage / heavySlamRadialDamage
    // give the 2x / 3x per weapon. Damage falls to 50% at the edge (70% heavy). Crit uses normal-hit crit chance.
    // Slide attack: DE's slideAttack / totalDamage as its multiplier of a normal hit (as for heavy attacks); no combo
    // multiplier. Maiming Strike adds to critical chance mods on it (wiki Maiming Strike).
    let slide = null;
    if (ground && mf.slide) {
      const sm = mf.slide;
      const scc = critBase * Math.max(0, 1 + sum.critChance + comboCrit + sum.slideCritChance) + sum.critChanceFlat;
      slide = { multiplier: sm, hit: perShot * sm, critChance: scc, avgCrit: 1 + scc * (critMultiplier - 1) };
      slide.avgHit = slide.hit * slide.avgCrit;
    }
    // The rest of melee that is not a hit: finisher bonus (Covert Lethality and Finishing Touch add together, wiki; the
    // finisher's own multiplier by weapon class is not in the game data), combo counted per hit (1 + Combo Count Chance;
    // a multiplier tier every 20 counts), reach, and armour taken off by every hit that has Impact (Shattering Impact).
    // (s53) Finishers: the hit with elemental and physical mods at half, then the table's multiples.
    let finisher = null;
    const frow = ground ? finisherRow(w) : null;
    if (frow && baseTotal > 0) {
      const halfBase = (baseTotal + 0.5 * Math.max(0, preTotal - baseTotal)) * mult * (1 + sum.finalDamage), bonus = 1 + sum.finisherDamage;
      const stealth = 1 + (Number(FINISHERS.stealthBonusAtTopRank) || 7);
      const one = (m, withStealth) => (m > 0 ? halfBase * m * (withStealth ? stealth : 1) * bonus : null);
      finisher = { of: frow.of, base: halfBase, bonus, stealthFactor: stealth, ground: one(frow.ground, false), stealth: one(frow.stealth, true), back: one(frow.back, true), front: one(frow.front, true),
        stealthCritical: frow.stealth > 0 ? halfBase * frow.stealth * (stealth + critMultiplier) * bonus : null,
        multipliers: { ground: frow.ground || null, stealth: frow.stealth || null, back: frow.back || null, front: frow.front || null } };
    }
    const meleeExtra = melee ? { finisher, finisherBonus: 1 + sum.finisherDamage, comboPerHit: 1 + Math.max(0, sum.extraComboChance), hitsPerTier: comboRule.hits / (1 + Math.max(0, sum.extraComboChance)),
      comboOnBleed: sum.comboOnBleed, range: mf && mf.reach != null ? mf.reach + sum.range : w.range != null ? Number(w.range) + sum.range : null, rangeAdded: sum.range, meleeFrom: mf ? mf.from : '',
      armorPerHit: (perType.Impact || 0) > 0 ? sum.armorPerHit : 0 } : null;
    let slam = null;
    if (ground && mf.slam) {
      const sm = mf.slam;
      const hsm = mf.heavySlam;
      slam = {
        multiplier: sm, slamDamage: sum.slamDamage, radius: mf.slamRadius,
        hit: perShot * sm * (1 + sum.slamDamage), edge: 0.5,
        heavyMultiplier: hsm, heavyRadius: mf.heavySlamRadius, heavyEdge: 0.7,
        heavyHit: hsm ? hitUnmodded * heavyBracket(sum.heavyDamage) * hsm * combo * (1 + sum.slamDamage) : null
      };
      slam.avgHit = slam.hit * avgCrit;
      slam.heavyAvgHit = slam.heavyHit == null ? null : slam.heavyHit * avgCrit;
    }
    const statusWeights = {};
    for (const t of Object.keys(perType)) statusWeights[t] = perShot ? (ownTypes[t] || 0) / hitBeforeExtras : 0;

    return {
      baseTotal, preTotal, preTypes: types, perType, perShot, multishot, critChance, critMultiplier, avgCrit, statusChance, fireRate, arsenalFireRate, chargeTime: chargeTime ? chargeTime / Math.max(0.05, 1 + sum.fireRate + sum.chargeRate) : 0, ammoCost,
      magazine, reload, statusWeights, extraHits, factions, damageBonus: Math.max(-1, sum.damage), damageFactor: mult, conditionOverload: { bonus: coBonus, mode: coOn ? coRule.mode : 'none', share: coOn ? coShare : 0, fixed: coOn ? coRule.fixed : null, why: coRule.why }, statusDuration: sum.statusDuration, statusDamage: sum.statusDamage, spool, burstShotRate: burstShotRate || null, statusDamageFinal: sum.statusDamageFinal, statusModFactor: Math.max(0, 1 + sum.statusChance), deathBlasts, needsPrimary, nonCritDamage: sum.nonCritDamage, convertPhysical, clawElement, compression: compressed, bleedDamage: sum.bleedDamage, bleedDuration: sum.bleedDuration, finalMultiplier: 1 + sum.finalDamage, dotExtra: sum.dotExtra, punchThroughAdded: sum.punchThrough, blastRadius: sum.blastRadius, fireRateLocked,
      // (The weapon's own punch through comes from the wiki table when the page has it: build.weaponPunchThrough.)
      punchThrough: (Number(build.weaponPunchThrough) || 0) + sum.punchThrough, punchThroughKnown: build.weaponPunchThrough != null,
      // (Statuses applied on every projectile whatever the status chance: Narin's Sangodae gives one Cold.)
      forcedProcs: sum.forcedCold ? { Cold: sum.forcedCold } : {}, nextHitElectricity: sum.nextHitElectricity,
      // (Statuses a mod applies by a rule: on a critical hit, or when another status lands. Used by the fight calculation.)
      ruleProcs, elementBonus, unknown, waiting, triggeredOn, combo, heavy, slam, sets, vigilante, leftOut: left, fromFrame: fromFrame.filter((n, i, a) => a.indexOf(n) === i),
      // (weak: a hit on a weak point; aimFactor: the average hit against a plain one, for your share of weak point hits.)
      weak, aimFactor, multishotLocked: !!sum.multishotLocked,
      // (strikeFactor: hits per attack, above 1 with Melee Duplicate. nextShotMultiplier: on one shot only, kept apart.)
      strikeFactor, nextShotMultiplier: sum.nextShotMultiplier,
      slide, meleeExtra, armorPerHit: meleeExtra ? meleeExtra.armorPerHit : (sum.armorPerHit || 0),
      // (magazineShots: shots a magazine lasts with ammo efficiency. conflicts: fitted mods the game does not allow together.)
      magazineShots, ammoEfficiency, conflicts: modConflicts(slots.filter(s => s && s.kind === 'mod').map(s => s.mod)),
      burstDps: perShot * multishot * avgCrit * fireRate * aimFactor * strikeFactor,
      sustainedDps: (magazine && reload) ? perShot * multishot * avgCrit * fireRate * aimFactor * strikeFactor * ((magazineShots / fireRate) / (magazineShots / fireRate + reload)) : null,
      // (s54) unknownTypes: damage types of this weapon the game added after Pantheon was written. tauCombo: the Tau
      // combination the mods make ({ type, from, others, estimate }), or null.
      unknownTypes, tauCombo,
      notModelled: ['status damage over time', 'weak points on area damage', 'conditional buffs other than the ones you set', 'Warframe abilities']
        .concat(melee ? ['stance combo damage on normal attacks', 'forced procs of heavy attacks and slams', 'slam damage types (Impact / Blast base), weaknesses and armour for slams'] : [])
        .concat(unknown.length ? ['mod lines Pantheon cannot read yet (listed)'] : [])
        .concat(unknownTypes.length ? ['a damage type the game added after this version of Pantheon (counted in the hit, with no weakness or status effect)'] : [])
        .concat(tauCombo && tauCombo.estimate ? [tauCombo.type + ' (Tau with ' + tauCombo.from + '): which physical mod decides is an estimate (none is listed before the Tau mod; the wiki does not say)'] : [])
    };
  }

  // ---------- Targets ----------
  function smooth(level, base, f1, f2, lo, hi) {
    const q = Math.max(0, level - base);
    const t = Math.min(1, Math.max(0, (q - lo) / (hi - lo)));
    const s = t * t * (3 - 2 * t);
    const a = f1(q), b = f2(q);
    return a + (b - a) * s;
  }
  // Codex 7: health/shield/armour scaling with a smoothstep blend between two curves.
  const HEALTH = {
    Grineer: [q => 1 + 0.015 * Math.pow(q, 2.12), q => 1 + 10.7332 * Math.pow(q, 0.72)],
    Corpus: [q => 1 + 0.015 * Math.pow(q, 2.12), q => 1 + 13.4165 * Math.pow(q, 0.55)],
    Infested: [q => 1 + 0.0225 * Math.pow(q, 2.12), q => 1 + 16.0998 * Math.pow(q, 0.72)],
    Techrot: [q => 1 + 0.02 * Math.pow(q, 2.12), q => 1 + 15.0998 * Math.pow(q, 0.7)],
    // (2026-12-27, WARFRAME Wiki, Enemy Level Scaling, and the numbers its enemy pages use, Module:Enemies/infobox) The
    // Corrupted (the table's Orokin) and the Anarchs have a curve of their own; the Murmur, Sentients and everyone else
    // the default one, far below the Grineer's (level 200: about x151 against x494), which they were given before.
    Orokin: [q => 1 + 0.015 * Math.pow(q, 2.1), q => 1 + 10.7332 * Math.pow(q, 0.685)],
    other: [q => 1 + 0.015 * Math.pow(q, 2), q => 1 + 10.7332 * Math.pow(q, 0.5)]
  };
  const SHIELD = {
    Corpus: [q => 1 + 0.02 * Math.pow(q, 1.76), q => 1 + 2 * Math.pow(q, 0.76)],
    Orokin: [q => 1 + 0.02 * Math.pow(q, 1.75), q => 1 + 2 * Math.pow(q, 0.75)],
    Techrot: [q => 1 + 0.02 * Math.pow(q, 1.76), q => 1 + 3.5 * Math.pow(q, 0.76)],
    default: [q => 1 + 0.02 * Math.pow(q, 1.75), q => 1 + 1.6 * Math.pow(q, 0.75)]
  };
  const ARMOR = [q => 1 + 0.005 * Math.pow(q, 1.75), q => 1 + 0.4 * Math.pow(q, 0.75)];

  function healthCurve(faction) {
    if (/Corpus/.test(faction)) return HEALTH.Corpus; // includes Corpus Amalgam
    if (/Infest/.test(faction)) return HEALTH.Infested;
    if (/Techrot/.test(faction)) return HEALTH.Techrot;
    if (/Orokin|Corrupted|Anarch/.test(faction)) return HEALTH.Orokin;
    if (/Grineer|Scaldra/.test(faction)) return HEALTH.Grineer;
    return HEALTH.other;
  }
  function shieldCurve(faction) {
    if (/Corpus/.test(faction)) return SHIELD.Corpus;
    if (/Techrot/.test(faction)) return SHIELD.Techrot;
    if (/Orokin|Corrupted|Anarch/.test(faction)) return SHIELD.Orokin;
    return SHIELD.default;
  }
  // The share of a hit an enemy's armour lets through (2026-12-27): 1 - 90% x the square root of (armour / 2,700), armour
  // at most 2,700. Sources: WARFRAME Wiki, Armor and Damage/Calculation; Abacus Prime's guide to enemy armour, checked
  // against Simulacrum readings (Update 45): 200 armour stops 24.5%, 675 stops 45%, 1,350 stops 63.6%, 2,700 stops 90%.
  // Before, Pantheon took it as a straight line: right at 0 and 2,700, and up to 22 points too little in between.
  const ARMOR_MOST = 2700, ARMOR_LEAST = 200;
  function armorPasses(armor) {
    const a = Math.max(0, Math.min(ARMOR_MOST, Number(armor) || 0));
    return 1 - 0.9 * Math.sqrt(a / ARMOR_MOST);
  }
  // Toxin goes past an enemy's shields to its health, a hit as well as its status (WARFRAME Wiki, Damage/Toxin Damage;
  // Overguard does stop it). The damage-type table lists that for a Tenno's shields only.
  function skipsShields(damageTypes, type) { return type === 'Toxin' || bypasses(damageTypes, type, 'Shield'); }
  // The seconds to bring an enemy down at a steady damage: its shields first, while what goes past them (`pastDps`)
  // already reaches its health, then the rest of its health.
  function secondsToKill(target, healthDps, shieldDps, pastDps) {
    const past = Math.max(0, Number(pastDps) || 0), shields = target.shield > 0 ? target.shield / Math.max(shieldDps, 1e-9) : 0;
    if (past > 0 && past * shields >= target.health) return target.health / past;
    return shields + (target.health - past * shields) / Math.max(healthDps, 1e-9);
  }
  // Whole hits to bring an enemy down. A hit that breaks the shields passes only 5% of what is left of it to health
  // (the enemy's shield gate; Abacus Prime's reading: pellets of 233 showed 12), so shields and health never share a hit.
  const GATE_PASSES = 0.05;
  function hitsToKill(target, toHealth, toShield, past) {
    let health = target.health, hits = 0;
    if (target.shield > 0) {
      const p = Math.max(0, Number(past) || 0);
      if (p > 0 && !(target.shield / Math.max(toShield, 1e-9) * p < health)) return Math.ceil(health / p - 1e-9);
      const need = target.shield / Math.max(toShield, 1e-9);
      hits = Math.ceil(need - 1e-9);
      health -= hits * p + (hits - need) * Math.max(0, toHealth - p) * GATE_PASSES;
    }
    return hits + Math.max(0, Math.ceil(health / Math.max(toHealth, 1e-9) - 1e-9));
  }

  // enemy: wiki record { General:{Faction}, Stats:{Health, Shield, Armor, BaseLevel} }
  // What to spawn in the Simulacrum to see the hits Pantheon predicts for a target: the target's own level (the
  // level is the one the game shows, with Steel Path or without: see scaleEnemy). The Simulacrum's highest level is
  // five times the Mastery Rank plus 30 (WARFRAME Wiki, Simulacrum, read 2026-11-30; 25 more in some rooms).
  // level: the target's; masteryRank: 0 when it is not known. (steelPath is taken for the callers' sake; it no
  // longer changes the level.)
  // Returns { level (to spawn at), cap (the highest the Simulacrum allows, or null), over (it cannot be spawned) }.
  // The game keeps a weapon's base critical damage multiplier as a 12-bit number: one of 4,096 steps from 0 to 32
  // (WARFRAME Wiki, Critical Hit, "Quantization", read 2026-11-30: "This applies before mods, but after certain
  // effects that are additive to the base value"; the sums are done in 32-bit floats). A Lato's 1.8 is really
  // 1.79731, so with Target Cracker 2.8757 and not 2.88. Seen in the Simulacrum the same day: a critical head hit
  // Pantheon gave as 1,596.7 showed 1,594, which is what the stepped multiplier gives (1,594.3).
  // settings.critSteps: on in the app. The engine's own tests turn it off (tests/js/exact-crit.js): they are written
  // with plain arithmetic ("1.8 x 1.6 = 2.88"), and the steps have a test of their own.
  const settings = { critSteps: true };
  function quantCritMultiplier(x) {
    const v = Math.fround(Math.min(32, Math.max(0, Number(x) || 0)));
    return Math.floor(Math.fround(v * Math.fround(4095 / 32)) + 0.5) * 32 / 4095;
  }

  function simulacrumSpawn(level, steelPath, masteryRank) {
    const lvl = Number(level) || 1, mr = Number(masteryRank) || 0;
    const cap = mr > 0 ? 5 * mr + 30 : null;
    return { level: lvl, cap, over: cap != null && lvl > cap + 25 };
  }

  function scaleEnemy(enemy, level, steelPath) {
    const g = (enemy && enemy.General) || {}, st = (enemy && enemy.Stats) || {};
    // The health class its damage uses: FactionDamageOverride when it names one (Void Angels: "Zariman"), else Faction
    // (same rule as PantheonDrops.enemyFaction; workshop R129).
    const override = typeof g.FactionDamageOverride === 'string' && g.FactionDamageOverride && !g.FactionDamageOverride.includes('/') ? g.FactionDamageOverride : null;
    const own = g.Faction && !/^(Unknown|\?)$/.test(g.Faction) ? g.Faction : null;
    const faction = override || own || 'Grineer';
    const baseLevel = Number(st.BaseLevel) || 1;
    // (s54, the owner's choice of 2026-11-30) `level` is the level the game shows over the enemy, with Steel Path or
    // without. Steel Path multiplies the health and shields; it no longer adds 100 to the level set (a Steel Path
    // mission's enemies do stand 100 levels above the star chart's number: that higher level is the one to set).
    // Before this, level 100 with Steel Path was worked out as level 200. Every fixed yardstick that said "level 100
    // on the Steel Path" now says level 200, so it measures the same enemy as before; saved builds were moved the
    // same way (helper/Pantheon.Builds.psm1).
    const lvl = Number(level);
    // Level scaling follows the enemy's own faction (one with none: the default curves); weaknesses and bane use `faction`.
    const scaleAs = own || 'Unaffiliated';
    const hc = healthCurve(scaleAs), sc = shieldCurve(scaleAs);
    const health = (Number(st.Health) || 0) * smooth(lvl, baseLevel, hc[0], hc[1], 70, 80) * (steelPath ? 2.5 : 1);
    const shield = (Number(st.Shield) || 0) * smooth(lvl, baseLevel, sc[0], sc[1], 70, 80) * (steelPath ? 2.5 : 1);
    // (2026-12-27) An enemy with armour never starts below 200 (Update 36's notes), and the game keeps it as a whole
    // number, rounded down: a level 50 Lancer has 553 (Abacus Prime, read in the game).
    const armor = Number(st.Armor) > 0 ? Math.floor(Math.max(ARMOR_LEAST, Math.min(ARMOR_MOST, Number(st.Armor) * smooth(lvl, baseLevel, ARMOR[0], ARMOR[1], 70, 80))) + 1e-9) : 0;
    return { faction, ownFaction: own || 'Unknown', level: lvl, health, shield, armor, boss: /\bBoss\b/.test(String(g.Type || '')) };
  }

  // Weakness from the wiki damage-type table (its "data" object): x1.5 if the health class or "Shield"
  // is listed in Positives, x0.5 if in Negatives (codex 8.1). Names match the enemies table's Faction.
  const WIKI_NAME = { ShieldDrain: 'Shield Drain', HealthDrain: 'Health Drain', EnergyDrain: 'Energy Drain' };
  function typeRecord(damageTypes, type) {
    return damageTypes && damageTypes.Types && damageTypes.Types[WIKI_NAME[type] || type];
  }
  function typeMultiplier(damageTypes, type, healthClass) {
    const t = typeRecord(damageTypes, type);
    if (!t) return 1;
    if ((t.Positives || []).includes(healthClass)) return 1.5;
    if ((t.Negatives || []).includes(healthClass)) return 0.5;
    return 1;
  }
  function bypasses(damageTypes, type, layer) {
    const t = typeRecord(damageTypes, type);
    return !!(t && (t.Bypass || []).includes(layer));
  }
  // Faction damage mods ("Bane of Grineer") match by name; Corrupted means the Orokin faction.
  function baneFor(factions, faction) {
    let best = 1;
    for (const [f, v] of Object.entries(factions || {})) {
      const word = f === 'Corrupted' ? 'Orokin' : f;
      if (String(faction).includes(word)) best = Math.max(best, v);
    }
    return best;
  }

  // A result's damage by type against an enemy a faction mod is for: every type once times the bonus, a second hit's part
  // twice (WARFRAME Wiki, Extra Hit). Without a bonus or a second hit it is the result's own list.
  function typesWithBane(result, bane) {
    const own = result.perType || {}, out = {};
    for (const [t, v] of Object.entries(own)) out[t] = v * bane;
    if (bane !== 1) for (const e of result.extraHits || []) if (out[e.type] != null) out[e.type] += e.damage * (bane - 1) * bane;
    return out;
  }

  // Direct-hit time-to-kill (no status damage): shields first, then health through armour.
  function versusTarget(result, target, damageTypes, armorStripPercent) {
    const armor = target.armor * (1 - (Number(armorStripPercent) || 0) / 100);
    const armorFactor = armorPasses(armor);
    const bane = baneFor(result.factions, target.faction);
    let toHealth = 0, toShield = 0, past = 0;   // past: the part of a hit that reaches health through standing shields
    for (const [t, v] of Object.entries(typesWithBane(result, bane))) {
      const h = v * typeMultiplier(damageTypes, t, target.faction) * (bypasses(damageTypes, t, 'Armor') ? 1 : armorFactor);
      toHealth += h;
      // Shields: no armour; the table's "Shield" weakness applies; a type that bypasses shields skips them (codex 6.3).
      if (skipsShields(damageTypes, t)) past += h; else toShield += v * typeMultiplier(damageTypes, t, 'Shield');
    }
    const shotsPerSecond = result.multishot * result.avgCrit * result.fireRate * (result.aimFactor == null ? 1 : result.aimFactor) * (result.strikeFactor || 1);
    const healthDps = toHealth * shotsPerSecond;
    const shieldDps = toShield * shotsPerSecond;
    const pastDps = past * shotsPerSecond;
    const out = { armorFactor, bane, healthDps, shieldDps, pastDps, ttk: secondsToKill(target, healthDps, shieldDps, pastDps), perShotToHealth: toHealth * result.avgCrit };
    // Heavy attack: the same damage-type split, scaled to the heavy hit, with its own average crit.
    if (result.heavy && result.perShot) {
      const scale = result.heavy.perHit / result.perShot * result.heavy.avgCrit;
      out.heavyToHealth = toHealth * scale;
      out.heavyToShield = toShield * scale;
      out.heavyHits = hitsToKill(target, out.heavyToHealth, out.heavyToShield, past * scale);
    }
    return out;
  }

  // ---------- Hit check (the Simulacrum) ----------
  // Every number one hit of this build can show over this enemy: the hit on health (weaknesses, armour and a faction
  // bonus applied, as versusTarget does), plain and at each critical tier, on the body and on a weak point, and for
  // melee the heavy, slide and Tennokai hits. With shields on the target, the same hits on shields. The game shows a
  // number per projectile, so multishot is not in them. Unlike Kata this uses the build's conditions as they are set:
  // the point is to check triggered effects, so set what you will reproduce.
  //   rows: [{ key, label, value, colour ('white', 'yellow', 'orange', 'red'), layer ('health' or 'shield'), chance }]
  //   chance: how often a hit of that kind is that tier (0 = it cannot happen with this critical chance).
  const TIER_COLOUR = ['white', 'yellow', 'orange', 'red'];
  const TIER_WORD = ['', ', critical (yellow)', ', critical (orange)', ', critical (red)'];
  function tierChance(cc, k) { const n = Math.floor(Math.max(0, cc)), f = Math.max(0, cc) - n; return k === n ? 1 - f : k === n + 1 ? f : 0; }
  function hitNumbers(result, target, damageTypes, armorStripPercent) {
    const armor = (target.armor || 0) * (1 - (Number(armorStripPercent) || 0) / 100);
    const armorFactor = armorPasses(armor);
    const bane = baneFor(result.factions, target.faction);
    // (2026-12-27) A second hit (Toxic Lash, Xata's Whisper) shows a number of its own, so it has rows of its own.
    const on = types => {
      const out = { health: 0, shield: 0 };
      for (const [t, v] of Object.entries(types)) {
        out.health += v * typeMultiplier(damageTypes, t, target.faction) * (bypasses(damageTypes, t, 'Armor') ? 1 : armorFactor);
        if (!skipsShields(damageTypes, t)) out.shield += v * typeMultiplier(damageTypes, t, 'Shield');
      }
      return out;
    };
    const all = on(typesWithBane(result, bane)), toHealth = all.health, toShield = all.shield, extras = result.extraHits || [];
    const ownHit = {};
    for (const [t, v] of Object.entries(result.perType || {})) ownHit[t] = (v - extras.reduce((s, e) => s + (e.type === t ? e.damage : 0), 0)) * bane;
    const first = extras.length ? on(ownHit) : all;
    const rows = [];
    const cm = result.critMultiplier || 1;
    // A kind of hit at every tier it can reach (and one above, so a number you saw can still be named).
    const add = (key, label, scale, cc, critMult, headCrit, of) => {
      const deals = of || first;
      const top = Math.min(5, Math.max(1, Math.floor(Math.max(0, cc)) + 1));
      for (let k = 0; k <= top; k++) {
        const tier = k === 0 ? 1 : 1 + k * ((headCrit ? 2 : 1) * critMult - 1);
        const word = TIER_WORD[Math.min(k, 3)] + (k > 3 ? ' tier ' + k : '');
        const chance = tierChance(cc, k);
        rows.push({ key: key + k, label: label + word, value: deals.health * scale * tier, colour: TIER_COLOUR[Math.min(k, 3)], layer: 'health', chance });
        if (target.shield > 0 && deals.shield > 0) rows.push({ key: key + k + 's', label: label + word + ', on shields', value: deals.shield * scale * tier, colour: 'cyan', layer: 'shield', chance });
      }
    };
    const body = result.weak ? result.weak.bodyFactor : 1;
    add('body', 'Body hit', body, result.critChance || 0, cm, false);
    if (result.weak) add('weak', result.weak.head ? 'Head hit' : 'Weak point hit', result.weak.multiplier, result.weak.critChance || 0, cm, result.weak.head);
    if (result.heavy && result.perShot) {
      add('heavy', 'Heavy attack', result.heavy.perHit / result.perShot, result.heavy.critChance || 0, cm, false);
      if (result.heavy.tennokai) add('tennokai', 'Tennokai heavy', result.heavy.tennokai.perHit / result.perShot, result.heavy.critChance || 0, result.heavy.tennokai.critMultiplier, false);
    }
    if (result.slide) add('slide', 'Slide attack', result.slide.multiplier, result.slide.critChance || 0, cm, false);
    for (const e of extras) {
      const deals = on({ [e.type]: e.damage * bane * bane });
      add('extra' + e.type, 'Extra ' + e.type + ' hit with it', body, result.critChance || 0, cm, false, deals);
      if (result.weak && result.weak.share > 0) add('extraWeak' + e.type, 'Extra ' + e.type + ' hit with a ' + (result.weak.head ? 'head' : 'weak point') + ' hit', result.weak.multiplier, result.weak.critChance || 0, cm, result.weak.head, deals);
    }
    return { rows, toHealth, toShield, armorFactor, bane };
  }
  // A number as the game wrote it -> its value: "1,437" (full display), "1.4K" / "2.3M" (abbreviated; a comma there
  // is a decimal point). Returns { value, short } or null. short: an abbreviated number, good to two or three figures.
  function parseHitNumber(text) {
    let s = String(text == null ? '' : text).trim().replace(/[!\s]+$/g, '').replace(/\s/g, '');
    if (!s) return null;
    const short = /[KkMmBb]$/.test(s);
    const unit = short ? s.slice(-1).toUpperCase() : '';
    if (short) s = s.slice(0, -1).replace(',', '.'); else s = s.replace(/,/g, '');
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    const value = Number(s) * (unit === 'K' ? 1e3 : unit === 'M' ? 1e6 : unit === 'B' ? 1e9 : 1);
    return { value, short, text: String(text).trim() };
  }
  // Matches the numbers seen against the predicted rows. A full number matches within 1 or 0.5%; an abbreviated one
  // within what its figures can show (1.3K is 1,250 to 1,349). A colour, when given, has to agree (cyan = shields).
  // numbers: [{ text or value, colour }]. Returns { matched: [{ number, row, off }], unmatched: [number], seen: {key: n} }.
  function matchHits(rows, numbers) {
    const matched = [], unmatched = [], seen = {};
    for (const raw of numbers || []) {
      const p = raw && raw.value != null && raw.text == null ? { value: Number(raw.value), short: false, text: String(raw.value) } : parseHitNumber(raw && raw.text != null ? raw.text : raw);
      if (!p || !(p.value >= 0)) continue;
      const colour = raw && raw.colour ? String(raw.colour).toLowerCase() : '';
      const number = { value: p.value, text: p.text, colour, short: p.short };
      let best = null;
      for (const row of rows || []) {
        if (!(row.value > 0)) continue;
        if (colour && colour !== 'purple' && row.colour !== colour) continue;
        // (An abbreviated number keeps its leading figures: the step is one unit of its last shown figure.)
        const digits = p.short ? String(p.text).replace(/[^0-9.]/g, '') : '';
        const decimals = p.short && digits.includes('.') ? digits.split('.')[1].length : 0;
        const unit = p.short ? Math.pow(10, Math.floor(Math.log10(Math.max(1, p.value)) / 3) * 3) : 1;
        const tol = p.short ? unit / Math.pow(10, decimals) : Math.max(1, row.value * 0.005);
        const off = Math.abs(p.value - row.value);
        if (off <= tol && (!best || off < best.off || (off === best.off && row.chance > best.row.chance))) best = { number, row, off };
      }
      if (best) { matched.push(best); seen[best.row.key] = (seen[best.row.key] || 0) + 1; } else unmatched.push(number);
    }
    return { matched, unmatched, seen };
  }

  // Which mods fit a weapon: by the mod's compatName against the weapon's class (or its own name for augments).
  // Warframe passives that change a weapon's numbers. Numbers are the wiki's (DE's text has placeholders only).
  // always: on whenever the weapon fits, so the arsenal's numbers include it. The others need something to be true in
  // a mission (in the air, moving, enemies confused): they count only while build.framePassiveActive is above 0
  // (for Nyx it is the number of confused enemies, to 5) and never in the arsenal's numbers.
  // Checked against the game: Excalibur only (the owner's Skana, Kata 2026-11-23: total 488.4 against 444 and attack
  // speed 0.917 against 0.833, both exactly x1.1). Every bonus is added to the mods of its kind; whether any of them
  // multiplies instead has not been checked.
  // For a passive that grows (kills, Rage, shield points, metres), build.framePassiveActive is that amount, to the
  // passive's most. How each one joins the other numbers is the wiki's write-up of it (read 2026-11-23):
  // Styanax adds to critical chance mods; Valkyr adds to melee damage mods; Garuda and Vauban multiply the whole
  // hit; Vauban's counts a second time on damage over time; Dante multiplies the final status chance; Cyte-09 adds
  // to critical chance mods on weak-point hits only (so it shows in the weak point hit, for the share you set); Narin's Sangodae adds a hit of Cold worth half the hit and a Cold status on every projectile; Volt adds flat Electricity to the next
  // attack only (kept apart, not in the damage per second).
  // Not counted: Koumei (random status effects on one random weapon for a minute: there is no number to add).
  const FRAME_PASSIVES = {
    excalibur: { frames: ['Excalibur'], label: 'Excalibur: swords +10% damage, +10% attack speed', always: true,
      fits: (w, cls) => w.productCategory === 'Melee' && (cls ? ['Sword', 'Dual Swords', 'Nikana', 'Rapier'].includes(cls) : /\/(LongSword|DualShortSword|Swords)\//i.test(String(w.uniqueName || ''))),
      give: () => ({ damage: 0.10, fireRate: 0.10 }) },
    mesa: { frames: ['Mesa'], label: 'Mesa: dual sidearms +15% fire rate, single-handed sidearms +25% reload speed', always: true,
      fits: (w, cls) => w.productCategory === 'Pistols' && !!cls,
      give: (w, cls) => /^Dual /i.test(cls) ? { fireRate: 0.15 } : { reloadSpeed: 0.25 } },
    kullervo: { frames: ['Kullervo'], label: 'Kullervo: melee +75% heavy attack efficiency, +100% wind-up speed', always: true,
      fits: w => w.productCategory === 'Melee', give: () => ({ heavyEfficiency: 0.75, windUp: 1.0 }) },
    saryn: { frames: ['Saryn'], label: 'Saryn: status effects last 25% longer', always: true,
      fits: () => true, give: () => ({ statusDuration: 0.25 }) },
    // (Bleeds only: used by the status simulation, engine/status.js. The arsenal's numbers do not change.)
    ash: { frames: ['Ash'], label: 'Ash: bleeds (Slash status) deal 25% more damage and last 50% longer', always: true,
      fits: () => true, give: () => ({ bleedDamage: 0.25, bleedDuration: 0.5 }) },
    qorvex: { frames: ['Qorvex'], label: 'Qorvex: weapons +3 punch through', always: true,
      fits: w => ['LongGuns', 'Pistols', 'Melee'].includes(w.productCategory), give: () => ({ punchThrough: 3 }) },
    styanax: { frames: ['Styanax'], label: 'Styanax: +1% critical chance per 40 shield points, doubled on spearguns', always: false, most: 5000, what: 'shield points',
      fits: () => true, give: (w, cls, n) => ({ critChance: Math.floor(n / 40) * 0.01 * (cls === 'Speargun' ? 2 : 1) }) },
    garuda: { frames: ['Garuda'], label: 'Garuda: +5% weapon damage per kill, to 100%', always: false, most: 20, what: 'kills',
      fits: w => ['LongGuns', 'Pistols', 'Melee'].includes(w.productCategory), give: (w, cls, n) => ({ finalDamage: 0.05 * n }) },
    valkyr: { frames: ['Valkyr'], label: 'Valkyr: melee damage from Rage, to +300%', always: false, most: 300, what: '% Rage',
      fits: w => w.productCategory === 'Melee', give: (w, cls, n) => ({ damage: n / 100 }) },
    vauban: { frames: ['Vauban'], label: 'Vauban: +25% damage to incapacitated enemies', always: false, most: 1, what: 'target incapacitated',
      fits: () => true, give: () => ({ finalDamage: 0.25, dotExtra: 0.25 }) },
    dante: { frames: ['Dante'], label: 'Dante: status chance x1.5 on fully scanned enemies', always: false, most: 1, what: 'target fully scanned',
      fits: () => true, give: () => ({ statusChanceFinal: 0.5 }) },
    cyte09: { frames: ['Cyte-09'], label: 'Cyte-09: +1% critical chance on weak points per weak-point kill, to 300%', always: false, most: 300, what: 'weak-point kills (counts on weak-point hits only)',
      fits: () => true, give: (w, cls, n) => ({ weakPointCritChance: n / 100 }) },
    volt: { frames: ['Volt'], label: 'Volt: next attack +10 Electricity per metre run, to 1,000', always: false, most: 100, what: 'metres run',
      fits: () => true, give: (w, cls, n) => ({ nextHitElectricity: 10 * n }) },
    narin: { frames: ['Narin'], label: 'Narin: Sangodae adds a hit of Cold worth 50% of each hit (primaries, secondaries)', always: false, most: 1, what: 'Sangodae picked up',
      fits: w => w.productCategory === 'LongGuns' || w.productCategory === 'Pistols', give: () => ({ extraCold: 0.5, forcedCold: 1 }) },
    zephyr: { frames: ['Zephyr'], label: 'Zephyr: +150% critical chance while in the air', always: false, most: 1, what: 'in the air',
      fits: () => true, give: () => ({ critChance: 1.5 }) },
    yareli: { frames: ['Yareli'], label: 'Yareli: secondaries +200% critical chance after moving 1.5s', always: false, most: 1, what: 'moving',
      fits: w => w.productCategory === 'Pistols', give: () => ({ critChance: 2.0 }) },
    nyx: { frames: ['Nyx'], label: 'Nyx: primaries and secondaries +40% critical chance per confused enemy (to 5)', always: false, most: 5, what: 'confused enemies',
      fits: w => w.productCategory === 'LongGuns' || w.productCategory === 'Pistols', give: (w, cls, n) => ({ critChance: 0.4 * n }) }
  };
  // The passive key for a Warframe's name ("Mesa Prime", "EXCALIBUR UMBRA"), or '' when it has none listed here.
  function passiveForFrame(name) {
    const n = String(name || '').trim().toLowerCase();
    if (!n) return '';
    for (const [key, p] of Object.entries(FRAME_PASSIVES)) if (p.frames.some(f => n === f.toLowerCase() || n.startsWith(f.toLowerCase() + ' '))) return key;
    return '';
  }
  // What the passive gives this build ({ damage, fireRate, reloadSpeed, critChance, statusDuration, heavyEfficiency,
  // windUp }, each a share to add), or null. build.framePassive: a key of FRAME_PASSIVES; build.weaponClassName: the
  // wiki's class of the weapon ('' when not known); build.framePassiveActive: see above.
  function framePassive(build) {
    const p = build && FRAME_PASSIVES[build.framePassive];
    const w = (build && build.weapon) || {};
    if (!p) return null;
    const cls = String(build.weaponClassName || '');
    if (!p.fits(w, cls)) return null;
    const n = p.always ? 1 : Math.max(0, Math.min(p.most || 1, Math.floor(Number(build.framePassiveActive) || 0)));
    if (!n) return null;
    return p.give(w, cls, n);
  }
  // A primary's class. DE's export does not say it, and the weapon's internal path says it for some only (Tigris Prime,
  // Kuva Kohm, Rubico Prime and Lanka have no "Shotgun" or "Sniper" in theirs; the Buzlok and Ambassador have "Sniper"
  // and are rifles): audit 2026-11-27, 27 of 196 primaries wrong by path. The wiki's weapon table says it
  // (app/data/wiki/weapon-slots.json and weapon-extras.json, each weapon's "class"), given once with
  // useWeaponClasses(); the path decides only for a weapon the table does not list.
  const WIKI_CLASS = { Shotgun: 'Shotgun', 'Sniper Rifle': 'Sniper', Bow: 'Bow', Crossbow: 'Bow', Rifle: 'Rifle', Launcher: 'Rifle', Speargun: 'Rifle', Bayonet: 'Rifle' };
  let CLASS_TABLE = null; // Map internal name -> 'Shotgun' | 'Sniper' | 'Bow' | 'Rifle'
  let WIKI_CLASSES = null; // Map internal name -> the wiki's own word ('Glaive', 'Dagger', 'Thrown', 'Tome', ...), every kind of weapon
  // Mods DE marks for one kind of melee or secondary weapon (the glaive mods, Covert Lethality, the Archons' Contempt
  // mods, Concealed Explosives, the Grimoire's pages): DE's word for the kind -> the wiki's. Only the wiki's table says
  // which weapons are of a kind, so without it these mods fit nothing (as before 2026-11-27).
  const MOD_KIND = { Whips: ['Melee', 'Whip'], Polearms: ['Melee', 'Polearm'], 'Dual Daggers': ['Melee', 'Dual Daggers'], Daggers: ['Melee', 'Dagger'], 'Thrown Melee': ['Melee', 'Glaive'],
    Thrown: ['Pistols', 'Thrown'], Tome: ['Pistols', 'Tome'],
    // DE marks Adhesive Blast (the one mod so marked) 'Unique': it goes on grenade and rocket launchers.
    Unique: ['LongGuns', 'Launcher'] };
  // (2026-12-19) Weapons the wiki's tables file under a class no kind of mod names ("Exalted Weapon"), or under none,
  // that the game treats as one kind: game id -> the wiki's word for the kind. Taken only where the table gives no
  // class of its own or gives "Exalted Weapon", and only when the tables are given (as above). The evidence, from the
  // WARFRAME Wiki, read 2026-12-19 (not checked in the game):
  const CLASS_OF = {
    // Noctua (Dante's exalted tome): its page, "allowing it to equip all Tome Mods" (the Canticles and Invocations,
    // which DE marks Tome).
    '/Lotus/Powersuits/Pagemaster/ExaltedBook': 'Tome',
    // Shadow Clones (Ash's Blade Storm): the Exalted Weapon page quotes the update notes, "Shadow Clones is considered a
    // Dagger, allowing you to equip weapon-specific mods like Covert Lethality"; the Blade Storm page says the same.
    '/Lotus/Powersuits/Ninja/NinjaStormWeapon': 'Dagger', '/Lotus/Powersuits/Ninja/NinjaStormWeaponPrime': 'Dagger',
    // The Helios' Deconstructor and its Prime: their page, "a glaive type melee weapon and therefore accepts thrown melee
    // weapon exclusive mods like Power Throw and Whirlwind" (the wiki's companion weapon table says Glaive too; it is in
    // weapon-slots.json since 2026-12-19). A Hound's weapons are "Melee" there and take the melee mods, no kind's.
    '/Lotus/Types/Sentinels/SentinelWeapons/SentGlaiveWeapon': 'Glaive', '/Lotus/Types/Sentinels/SentinelWeapons/DeconstructorPrime/PrimeHeliosGlaiveWeapon': 'Glaive'
  };
  // The Deconstructor's page again: it "cannot equip Volatile Rebound and Volatile Quick Return" (removed in an update).
  const COMPANION_REFUSES = /^Volatile (Rebound|Quick Return)$/;
  // (s53, audit findings N1 and N3) What the wiki's weapon tables say of a melee weapon beyond its normal attack
  // (app/data/wiki/weapon-melee.json: base, heavy, slide, slam, heavySlam, radii, reach, windUp). The game data's own
  // heavy, slide and slam numbers are placeholders for many weapons (Exalted Blade: 175 where the wiki has 1,250) and
  // list a heavy attack for thrown weapons, whose heavy attack is the throw. So the wiki's figures are used where it
  // has the weapon, as multiples of the wiki's own normal attack, and the game data's otherwise.
  // (s53, the check against the wiki's Damage/Calculation) How fast a gun really fires and empties its magazine
  // (app/data/wiki/weapon-rates.json): chargeTime for a charged shot, ammoCost when a shot or tick uses more or less
  // than one round. The wiki: effective fire rate of a charge weapon = 1 / (charge time + 1 / fire rate), fire rate
  // mods shortening both; shots in a magazine = magazine / ammo cost.
  let RATE_FACTS = new Map(), BURST_FACTS = {}, BURST_ROWS = {};
  function useRateFacts(table) {
    const t = table && (table.data || table), m = new Map(), bursts = {}, rows = {};
    for (const [id, row] of Object.entries(t && typeof t === 'object' ? t : {})) {
      if (row && (Number(row.chargeTime) > 0 || Number(row.ammoCost) > 0)) m.set(id, row);
      if (row && row.burst && Number(row.burst.rate) > 0) bursts[id] = Number(row.burst.rate);
      if (row && row.burst && Number(row.burst.count) > 1 && Number(row.burst.delay) >= 0 && Number(row.burst.rate) > 0) rows[id] = { count: Number(row.burst.count), delay: Number(row.burst.delay), rate: Number(row.burst.rate) };
    }
    RATE_FACTS = m; BURST_FACTS = bursts; BURST_ROWS = rows;
  }
  // (s54) Bursts a second of each burst weapon in that table, by game id (PantheonAttacks.burstRates takes them for a
  // weapon with one attack, which the attacks table does not hold).
  function burstFacts() { return BURST_FACTS; }

  // ---- (s57) Condition Overload-style bonuses, attack by attack (app/data/wiki/condition-overload.json, the WARFRAME
  // Wiki's "Condition Overload (Mechanic)" page, read 2026-12-06; pantheon-notes/developer/condition-overload.md) ----
  // The bonus (Condition Overload, Galvanized Aptitude / Savvy / Shot, Cedo...) is per status type on the target and
  // applies one of three ways, which the page lists attack by attack:
  //   add      (most hitscan attacks, the intended way): Base x [(1 + damage mods) x final multipliers + bonus x share];
  //            the final multipliers (Eclipse, Hall of Mirrors, Parasitic Link...) do not raise the bonus;
  //   multiply (most projectile attacks): Base x (1 + damage mods) x (1 + bonus x share) x final multipliers;
  //   none     (the radius of an explosion, some homing shots): no bonus.
  // share: the bonus as a share of the attack's base (a bow's charged shot takes it from its uncharged base: 50%).
  // fixed: a bonus that scales off a fixed number, not with Ability Strength (Artemis Bow 75 an arrow, Noctua 200).
  // An attack the page does not list is "add" at a share of 1, as the page says.
  let CO_TABLE = new Map(), CO_STANCES = {};
  function useConditionOverload(doc) {
    const m = new Map();
    for (const a of (doc && doc.attacks) || []) for (const w of a.weapons || []) {
      const k = String(w).toLowerCase().trim();
      if (!m.has(k)) m.set(k, []);
      m.get(k).push({ attack: String(a.attack || ''), mode: a.mode === 'multiply' || a.mode === 'none' ? a.mode : 'add', share: Number.isFinite(Number(a.share)) ? Number(a.share) : 1, fixed: Number(a.fixed) > 0 ? Number(a.fixed) : null, note: a.note || '' });
    }
    CO_TABLE = m; CO_STANCES = (doc && doc.stances) || {};
  }
  // The kind of an attack by its name, to pair Pantheon's attacks with the page's ("Main-fire", "Normal Attack" and
  // "Direct Hit" are the normal attack; "Alt-fire"; "Charged Attack"; "Incarnon Form Radial Attack").
  function coAttackKind(name) {
    const n = String(name || '').toLowerCase();
    if (/incarnon/.test(n)) return /radial|explosion|aoe/.test(n) ? 'incarnon radial' : 'incarnon';
    if (/radial|explosion|aoe/.test(n)) return 'radial';
    if (/alt/.test(n)) return 'alt';
    if (/uncharged\/charged/.test(n)) return 'normal';
    if (/uncharged|quick/.test(n)) return 'uncharged';
    if (/charged/.test(n)) return 'charged';
    if (/heavy/.test(n)) return 'heavy';
    return 'normal';
  }
  // The rule for one attack record: { mode, share, fixed, why }. The record may carry coAttack (its attack's name),
  // coChild (an explosion or other part that hangs off a hit) and coShare (a charged shot: its uncharged base's share),
  // set by PantheonAttacks.splitAttacks.
  function conditionOverloadRule(w) {
    const name = String((w && w.name) || '').toLowerCase().trim(), attack = (w && w.coAttack) || 'Normal Attack', kind = coAttackKind(attack);
    const listed = CO_TABLE.get(name) || [];
    const hit = listed.find(x => x.attack.toLowerCase() === String(attack).toLowerCase()) || listed.find(x => coAttackKind(x.attack) === kind);
    // A radial attack the page lists with a share "only on the target directly hit" (Braton's Incarnon radial attack): as
    // any explosion, its area gets none and the bonus counts with the direct hit.
    if (hit && /only receives? CO[- ]bonus on target directly hit/i.test(hit.note)) return { mode: 'none', share: 0, fixed: null, why: 'the wiki: ' + (w.name || '') + '\'s ' + hit.attack + ' gets it only on the enemy hit directly, counted with the hit' };
    if (hit) return { mode: hit.mode, share: hit.share, fixed: hit.fixed, why: 'the wiki lists ' + (w.name || '') + '\'s ' + hit.attack + ' as ' + (hit.mode === 'none' ? 'getting none' : hit.mode === 'multiply' ? 'multiplying' : 'adding') + (hit.share !== 1 ? ' at ' + Math.round(hit.share * 100) + '% of its base' : '') + (hit.fixed ? ', from a fixed ' + hit.fixed : '') };
    if (w && w.coChild) return { mode: 'none', share: 0, fixed: null, why: 'an explosion gets it only on the enemy hit directly, counted with the hit' };
    if (w && Number(w.coShare) > 0 && Number(w.coShare) < 1) return { mode: 'add', share: Number(w.coShare), fixed: null, why: 'a charged shot takes it from its uncharged base (' + Math.round(Number(w.coShare) * 100) + '%)' };
    return { mode: 'add', share: 1, fixed: null, why: '' };
  }
  // A stance's share of the expected bonus for one kind of combo (the page's Stances table; 1 when not listed).
  function coStanceShare(stance, column) {
    const s = stance && CO_STANCES[stance];
    const v = s ? Number(s[column]) : NaN;
    return Number.isFinite(v) && v > 0 ? v : 1;
  }
  // (Wave E round 4 [5], 2026-12-18) A thrown weapon's heavy attack: a heavy attack while it is in flight detonates it
  // (the wiki's Glaive page: "The explosion is counted as a Heavy Attack and consumes the combo meter. It benefits from
  // heavy attack mods and the combo multiplier"; a 4.8 m explosion with no falloff, the attack table's "Throw Recall
  // Explosion"). The wiki's melee table gives such weapons no heavy attack (0), so it is taken from the attack table:
  // the explosion's total over the normal attack's, by weapon id (useThrownHeavy, from weapon-attacks.json). Assumed:
  // counted with the normal hit's damage types (the explosion is Blast or the weapon's element), as the other heavy
  // attacks are.
  let THROWN_HEAVY = new Map();
  function useThrownHeavy(table) {
    const t = table && (table.data || table), m = new Map(), sum = a => Object.values((a && a.damage) || {}).reduce((x, v) => x + (Number(v) || 0), 0);
    for (const [id, row] of Object.entries(t && typeof t === 'object' ? t : {})) {
      const at = (row && row.attacks) || [], normal = at[0], boom = at.find(a => a && /recall explosion/i.test(String(a.name || '')));
      if (normal && boom && sum(normal) > 0 && sum(boom) > 0) m.set(id, { ratio: sum(boom) / sum(normal), radius: boom.falloff && Number(boom.falloff.EndRange) > 0 ? Number(boom.falloff.EndRange) : null });
    }
    THROWN_HEAVY = m;
    return m.size;
  }
  let MELEE_FACTS = new Map();
  function useMeleeFacts(table) {
    const t = table && (table.data || table), m = new Map();
    for (const [id, row] of Object.entries(t && typeof t === 'object' ? t : {})) if (row && Number(row.base) > 0) m.set(id, row);
    MELEE_FACTS = m;
  }
  // { heavy, slide, slam, heavySlam (each a multiple of a normal hit, or null: the weapon has none), slamRadius,
  // heavySlamRadius, windUp, reach, from ('wiki' | 'game data') }.
  // (s57) A Zaw has no row of its own: its heavy, slide, slam and heavy slam attacks (as multiples of a hit), its reach
  // and slam radii are what most weapons of its kind have in the wiki's table (a polearm, a nikana...). Read in the
  // game 2026-12-03: a Cyath on a two-handed grip (a polearm) heavy 6x, slam and slide 2x, heavy slam 3x, reach 3 m;
  // a Sepfahn on a one-handed grip (a nikana) heavy 5x, slam and slide 2x, heavy slam 3x, reach 2.5 m; both as the
  // table's most common rows. The wind-up is not taken: the game shows 0.78 s and 1.4 s, the table's 0.9 s and 0.5 s.
  const CLASS_FACTS = new Map();
  function classFacts(cls) {
    if (!cls || !MELEE_FACTS.size) return null;
    if (CLASS_FACTS.has(cls) && CLASS_FACTS.get(cls).of === MELEE_FACTS) return CLASS_FACTS.get(cls).facts;
    const rows = [...MELEE_FACTS.values()].filter(r => r.class === cls && Number(r.base) > 0);
    const mode = list => {
      const n = new Map();
      for (const v of list) if (Number.isFinite(v) && v > 0) { const k = Math.round(v * 100) / 100; n.set(k, (n.get(k) || 0) + 1); }
      let best = null, most = 0;
      for (const [k, c] of n) if (c > most) { best = k; most = c; }
      return best;
    };
    const per = k => mode(rows.map(r => Number(r[k]) / Number(r.base)));
    const facts = rows.length ? { heavy: per('heavy'), slide: per('slide'), slam: per('slam'), heavySlam: per('heavySlam'), slamRadius: mode(rows.map(r => Number(r.slamRadius))),
      heavySlamRadius: mode(rows.map(r => Number(r.heavySlamRadius))), windUp: null, reach: mode(rows.map(r => Number(r.reach))), from: 'wiki', kind: cls, byKind: true } : null;
    CLASS_FACTS.set(cls, { of: MELEE_FACTS, facts });
    return facts;
  }
  function meleeFacts(w) {
    const f = MELEE_FACTS.get(w && w.uniqueName), total = Number(w && w.totalDamage) || 0;
    if (!f && w && w.modular && w.modular.kind === 'zaw') { const k = classFacts(w.modular.type); if (k) return Object.assign({}, k); }
    const de = k => (total > 0 && Number(w[k]) > 0 ? Number(w[k]) / total : null);
    // (s54) Base damage an Incarnon evolution added (w.evolutionBaseDamage, already in totalDamage) is added flat to
    // each attack, so an attack worth m normal hits is worth (m x the weapon's own base + the added damage) / the base
    // with it (see PantheonIncarnon.applyPerks for the reading in the game).
    const evo = Math.max(0, Number(w && w.evolutionBaseDamage) || 0);
    const flat = m => (m == null || !evo || !(total > evo) ? m : (m * (total - evo) + evo) / total);
    if (!f) return { heavy: de('heavyAttackDamage'), slide: de('slideAttack'), slam: de('slamRadialDamage'), heavySlam: de('heavySlamRadialDamage'),
      slamRadius: Number(w && w.slamRadius) || null, heavySlamRadius: Number(w && w.heavySlamRadius) || null, windUp: w && w.windUp ? Number(w.windUp) : null, reach: w && w.range != null ? Number(w.range) : null, from: 'game data' };
    const wk = k => (Number(f[k]) > 0 ? flat(Number(f[k]) / Number(f.base)) : null);
    const thrown = !(Number(f.heavy) > 0) ? THROWN_HEAVY.get(w.uniqueName) : null;
    if (thrown) return Object.assign(meleeFactsOf(f, w, de, wk), { heavy: flat(thrown.ratio), heavyThrown: true, heavyRadius: thrown.radius });
    return meleeFactsOf(f, w, de, wk);
  }
  // (2026-12-19) A weapon record shaped as DE's export has them, for a weapon a player holds that the export does not
  // list (Vinquibus's melee half): from the wiki's rows for it. item: { id, name, productCategory }; attacks: its
  // weapon-attacks.json row ({ attacks: [...] }: the first is its normal attack); melee: its weapon-melee.json row
  // (reach, combo time, heavy and slam numbers, which meleeFacts reads by the id too). null when the wiki has no attack.
  function wikiWeapon(item, attacks, melee) {
    const a = item && attacks && Array.isArray(attacks.attacks) ? attacks.attacks[0] : null;
    if (!a || !a.damage || typeof a.damage !== 'object') return null;
    const dmg = TYPES.map(t => Math.max(0, Number(a.damage[t]) || 0)), total = dmg.reduce((x, y) => x + y, 0);
    if (!(total > 0)) return null;
    const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d), m = melee || {};
    const w = { name: String(item.name || attacks.name || ''), uniqueName: String(item.id || ''), productCategory: item.productCategory || 'Melee', damagePerShot: dmg, totalDamage: total,
      criticalChance: num(a.critChance, 0), criticalMultiplier: num(a.critMultiplier, 1), procChance: num(a.statusChance, 0), fireRate: num(a.fireRate, 1), multishot: num(a.multishot, 1),
      wikiOnly: true };
    if (w.productCategory === 'Melee') {
      if (Number(m.reach) > 0) w.range = Number(m.reach);
      if (Number(m.comboDur) > 0) w.comboDuration = Number(m.comboDur);
      if (Number(m.followThrough) > 0) w.followThrough = Number(m.followThrough);
      if (Number(m.windUp) > 0) w.windUp = Number(m.windUp);
      // DE's own fields for the other attacks, as the export has them (meleeFacts takes the wiki's row first anyway).
      for (const [src, dst] of [['heavy', 'heavyAttackDamage'], ['slide', 'slideAttack'], ['slam', 'slamRadialDamage'], ['heavySlam', 'heavySlamRadialDamage'], ['slamRadius', 'slamRadius'], ['heavySlamRadius', 'heavySlamRadius']]) if (Number(m[src]) > 0) w[dst] = Number(m[src]);
    }
    return w;
  }
  function meleeFactsOf(f, w, de, wk) {
    // (s54) The slide attack is the game data's where it has one: the game's Arsenal lists that number (read
    // 2026-11-30: a Skana 120 where the wiki's table has 75; a Prisma Skana 170 and a Glaive Prime 328, where the two
    // agree). The wiki's is used only when the game data has none.
    return { heavy: wk('heavy'), slide: de('slideAttack') != null ? de('slideAttack') : wk('slide'), slam: wk('slam') || de('slamRadialDamage'), heavySlam: wk('heavySlam') || de('heavySlamRadialDamage'),
      slamRadius: Number(f.slamRadius) || Number(w.slamRadius) || null, heavySlamRadius: Number(f.heavySlamRadius) || Number(w.heavySlamRadius) || null,
      windUp: Number(f.windUp) > 0 ? Number(f.windUp) : (w.windUp ? Number(w.windUp) : null), reach: Number(f.reach) > 0 ? Number(f.reach) : (w.range != null ? Number(w.range) : null), from: 'wiki', kind: f.class || '' };
  }
  // (s53, audit finding N5) Finisher damage, by the wiki's Finisher page (app/data/wiki/finishers.json):
  //   the weapon's damage x the multiplier of its kind of weapon x (1 + stealth bonus) for a stealth, back or front
  //   finisher (the stealth bonus is +7 on a fully ranked weapon), with no stealth bonus for a ground finisher;
  //   elemental and physical mods count for half; all of it becomes Finisher damage, which ignores armour.
  // A critical stealth finisher is x (1 + stealth bonus + critical multiplier). Finishing Touch and Covert Lethality
  // are taken as one more multiplier (the page says they raise it and not how: an assumption).
  let FINISHERS = null;
  function useFinishers(table) { const t = table && (table.data || table); FINISHERS = t && t.classes ? t : null; }
  function finisherRow(w) {
    if (!FINISHERS || !w) return null;
    const name = String(w.name || ''), byName = Object.keys(FINISHERS.weapons || {}).find(n => name === n || name.replace(/ (Prime|Umbra)\b/g, '').replace(/^Exalted Blade$/, 'Exalted Blade') === n || (n === 'Valkyr Talons' && /^Valkyr (Prime )?Talons$/.test(name)) || (n === 'Exalted Blade' && /^Exalted (Prime |Umbra )?Blade$/.test(name)));
    if (byName) return Object.assign({ of: byName }, FINISHERS.weapons[byName]);
    const f = MELEE_FACTS.get(w.uniqueName), cls = (f && f.class) || (w.modular && w.modular.kind === 'zaw' ? w.modular.type : '');
    return cls && FINISHERS.classes[cls] ? Object.assign({ of: cls }, FINISHERS.classes[cls]) : null;
  }
  function useWeaponClasses() {
    const m = new Map(), raw = new Map();
    for (const table of arguments) {
      const t = table && (table.data || table);
      for (const [id, row] of Object.entries(t && typeof t === 'object' ? t : {})) {
        const c = row && WIKI_CLASS[row.class];
        if (c && !m.has(id)) m.set(id, c);
        if (row && row.class && typeof row.class === 'string' && !raw.has(id)) raw.set(id, row.class);
      }
    }
    if (raw.size) for (const [id, c] of Object.entries(CLASS_OF)) if (!raw.has(id) || raw.get(id) === 'Exalted Weapon') raw.set(id, c);
    CLASS_TABLE = m.size ? m : null;
    WIKI_CLASSES = raw.size ? raw : null;
    return !!CLASS_TABLE;
  }
  // Weapons with an area attack (the wiki's attack table: an attack of shot type "AoE", its Incarnon form aside), given once with
  // useAreaWeapons(): the "(No Aoe)" mods (Mending Shot, Energizing Shot) fit a rifle or pistol only when it has none.
  // Without the list those two mods fit nothing, as before.
  let AREA_WEAPONS = null; // Set of internal names
  function useAreaWeapons(attackTable) {
    const t = attackTable && (attackTable.data || attackTable), s = new Set();
    for (const [id, row] of Object.entries(t && typeof t === 'object' ? t : {})) if (row && Array.isArray(row.attacks) && row.attacks.some(a => a && a.shotType === 'AoE' && !/^Incarnon/i.test(String(a.name || '')))) s.add(id);
    AREA_WEAPONS = t && typeof t === 'object' && Object.keys(t).length ? s : null;
    return !!AREA_WEAPONS;
  }
  // (s52) Does it swing? A Warframe's melee weapon, an Arch-melee, or a companion's blade (the Helios's glaive, a
  // Hound's weapon: told by its path, as weaponClass does). Has it a combo counter? Only the first.
  function isMelee(w) {
    const c = w && w.productCategory;
    // (A Necramech's Ironbride, an exalted sword filed under SpecialItems, swings too.)
    return c === 'Melee' || c === 'SpaceMelee' || (c === 'SentinelWeapons' && /Glaive|MeleeWeapon/i.test(String(w.uniqueName || ''))) || (c === 'SpecialItems' && /\/NechroTech\/.*Sword/i.test(String(w.uniqueName || '')));
  }
  // (s53, audit N2) Only a Warframe's own melee weapon: the wiki lists no combo time for any Arch-melee, though the
  // game data carries a combo duration for them. Not checked in the game.
  // Combo points for a tier, and the highest tier (WARFRAME Wiki, Melee Combo and Dex Nikana, read 2026-12-27): 20 and x12;
  // Venka Prime to x13; Dex Nikana 11 and x11 ("every 11 hits (down from 20), but max multiplier is reduced to 11x").
  function comboRuleOf(w) {
    const n = String((w && w.name) || '');
    return /^Dex Nikana$/i.test(n) ? { hits: 11, most: 11 } : { hits: 20, most: /^Venka Prime$/i.test(n) ? 13 : 12 };
  }
  function hasCombo(w) { const c = w && w.productCategory; return c === 'Melee' && !w.claws; }
  function weaponClass(w) {
    const p = String(w.uniqueName || '');
    if (w.productCategory === 'Melee') return 'Melee';
    if (w.productCategory === 'Pistols') return 'Pistol';
    if (w.productCategory === 'SpaceGuns') return 'Archgun';
    // Plan 28 step 4 (s52). Arch-melee takes the mods DE files under "Archmelee". A companion's weapon takes the
    // mods of the kind of weapon it is, told by its own path in DE's export (2026-10-28 data, all 24 looked at):
    // the Helios's glaive and the Hound's three melee weapons take melee mods, the Burst Lasers pistol mods, the
    // Sweepers shotgun mods, the rest rifle mods.
    if (w.productCategory === 'SpaceMelee') return 'Archmelee';
    // (s52) A Necramech's own weapons: the wiki files the Arquebex as an Arch-gun and the Ironbride as an Arch-melee
    // (abilities.json weapons: slot "Archgun (Atmosphere)" and "Archmelee"), so they take those mods.
    if (w.productCategory === 'SpecialItems' && /\/NechroTech\//.test(p)) return /Sword/i.test(p) ? 'Archmelee' : 'Archgun';
    if (w.productCategory === 'SentinelWeapons') return /Glaive|MeleeWeapon/i.test(p) ? 'Melee' : /Pistol/i.test(p) ? 'Pistol' : /Shotgun/i.test(p) ? 'Shotgun' : 'Rifle';
    if (CLASS_TABLE && w.productCategory === 'LongGuns' && CLASS_TABLE.has(p)) return CLASS_TABLE.get(p);
    if (/Shotgun/i.test(p)) return 'Shotgun';
    if (/Bow/i.test(p)) return 'Bow';
    if (/Sniper/i.test(p)) return 'Sniper';
    return 'Rifle';
  }
  // (2026-12-19) The stances a melee weapon takes: those of its class. DE marks a stance with its kind in the plural or
  // the singular ("Polearms", "Staves", "Heavy Blade", "Sword And Shield"); the wiki's class is the singular
  // ("Polearm", "Staff", "Sword and Shield"); a Zaw's is both of its kinds ("Zaw Machete / Polearm"). A weapon whose
  // class names no stance (none known, "Exalted Weapon") keeps them all, as before.
  function stanceKind(word) { return String(word || '').toLowerCase().replace(/\bstaves\b/g, 'staff').replace(/s$/, '').trim(); }
  function stancesFor(stances, weapon) {
    const list = Array.isArray(stances) ? stances : [];
    const cls = WIKI_CLASSES && weapon ? WIKI_CLASSES.get(String(weapon.uniqueName || '')) : null;
    if (!cls) return list.slice();
    const kinds = new Set(String(cls).replace(/^Zaw /, '').split(/\s*\/\s*/).map(stanceKind));
    const own = list.filter(s => s && kinds.has(stanceKind(s.compatName)));
    return own.length ? own : list.slice();
  }
  // (2026-12-18) Which of a Warframe's slots takes a mod: 'aura', 'exilus', 'mod' or null. A Warframe mod is one DE files
  // as type WARFRAME and either for every frame (compatName WARFRAME) or for this frame by its name (an augment: its
  // Prime and Umbra take it too). Nothing here lists mods by name, so a new update's mods fit with no change here.
  function frameModSlot(mod, frameName) {
    if (!mod || !Array.isArray(mod.levelStats) || !mod.levelStats.length) return null;
    if (mod.type === 'AURA') return 'aura';
    const base = PantheonCodex.frameBaseOf(frameName);
    if (mod.type !== 'WARFRAME' || (mod.compatName !== 'WARFRAME' && mod.compatName !== base)) return null;
    return mod.isUtility ? 'exilus' : 'mod';
  }
  function modFits(mod, weapon) {
    const c = mod.compatName;
    if (!c || !mod.levelStats) return false;
    // (s57) A beast's claws (PantheonCompanion.clawsRecord) take the Claws mods only, not its postures (stances).
    if (weapon.claws) return mod.type !== 'STANCE' && (weapon.claws.compats || []).includes(c);
    // A mod that names the trigger it needs fits no other (the Cannonade mods: "Only compatible with Semi-Auto
    // Trigger"); a weapon record with no trigger is not held to it.
    if (weapon.trigger && weapon.trigger !== 'SEMI' && /Only compatible with Semi-Auto Trigger/i.test([].concat(mod.description || []).join(' '))) return false;
    if (c === weapon.name || weapon.name.startsWith(c + ' ')) return true;
    if (c === 'Rifle (No Aoe)' || c === 'Pistol (No Aoe)') {
      if (!AREA_WEAPONS || AREA_WEAPONS.has(String(weapon.uniqueName || ''))) return false;
      const k = weaponClass(weapon);
      return c === 'Pistol (No Aoe)' ? k === 'Pistol' : k === 'Rifle' || k === 'Sniper' || k === 'Bow';
    }
    if (MOD_KIND[c]) {
      // (2026-12-19) A companion's melee weapon (the Deconstructor) takes a melee kind's mods as a Warframe's would.
      const k = MOD_KIND[c], companionMelee = k[0] === 'Melee' && weapon.productCategory === 'SentinelWeapons' && weaponClass(weapon) === 'Melee';
      if (companionMelee && COMPANION_REFUSES.test(String(mod.name || ''))) return false;
      return !!WIKI_CLASSES && (weapon.productCategory === k[0] || companionMelee) && WIKI_CLASSES.get(String(weapon.uniqueName || '')) === k[1];
    }
    const cls = weaponClass(weapon);
    if (c === cls) return true;
    if (cls === 'Bow' || cls === 'Sniper') return c === 'Rifle' || c === 'PRIMARY' || c === 'Primary';
    // "Assault Rifle" is DE's word for the rifle-class mods that snipers and bows do not take (Rifle Ammo Mutation,
    // Tainted Mag). It used to be held to weapons with "Rifle" in their path, which left out most rifles (Acceltra,
    // Baza, Boltor Prime, Ignis, the launchers): any weapon of the rifle class takes them.
    if (cls === 'Rifle') return c === 'Assault Rifle' || c === 'PRIMARY';
    if (cls === 'Shotgun') return c === 'PRIMARY';
    return false;
  }

  // ---------- What gear an arcane goes on ----------
  // DE's export (ExportRelicArcane) does not say, and an arcane's path does not either (Primary Merciless, Exodia
  // Brave and Magus Aggress all sit under /Offensive/; Molt Vigor under /Zariman/; Arcane Reaper under
  // /OperatorArmour/). The wiki's table says it (app/data/wiki/arcanes.json from Module:Arcane/data, each arcane's
  // "Type"), given once with useArcaneTypes(): by DE internal name, then by name. Without it, and for an arcane it
  // does not list, the name's first word decides (checked against the wiki's table 2026-11-26: all 161 agree).
  // Types: 'Warframe', 'Primary', 'Shotgun' (shotguns only), 'Bow' (bows only), 'Secondary', 'Melee', 'Kitgun',
  // 'Zaw', 'Operator', 'Amp', 'Tektolyst'; null: not an arcane a player can have.
  // In DE's export but never released (the wiki lists none of them; audit 2026-11-26).
  const ARCANES_NOT_RELEASED = new Set(['Arcane Defense', 'Arcane Detoxifier', 'Arcane Liquid', 'Arcane Protection', 'Arcane Shield', 'Arcane Survival', 'Arcane Temperance']);
  const ARCANE_WORDS = [[/^(Primary|Fractalized) /, 'Primary'], [/^Shotgun /, 'Shotgun'], [/^Longbow /, 'Bow'], [/^(Secondary|Cascadia|Conjunction|Akimbo) /, 'Secondary'],
    [/^Melee /, 'Melee'], [/^(Pax|Residual) /, 'Kitgun'], [/^Exodia /, 'Zaw'], [/^(Magus|Emergence) /, 'Operator'], [/^(Virtuos|Eternal) /, 'Amp'], [/^Zid-An /, 'Tektolyst'],
    [/^(Arcane|Molt|Theorem) /, 'Warframe']];
  const ARCANE_TYPES_KNOWN = new Set(['Warframe', 'Primary', 'Shotgun', 'Bow', 'Secondary', 'Melee', 'Kitgun', 'Zaw', 'Operator', 'Amp', 'Tektolyst']);
  let ARCANE_TABLE = null; // { ids: Map id -> type, names: Map name -> type }
  function useArcaneTypes(table) {
    const t = table && (table.data || table), norm = v => (v === 'Tektolyst Artifacts' ? 'Tektolyst' : v);
    const map = o => new Map(Object.entries(o || {}).map(([k, v]) => [k, norm(v)]).filter(([, v]) => ARCANE_TYPES_KNOWN.has(v)));
    ARCANE_TABLE = t && (t.ids || t.names) ? { ids: map(t.ids), names: map(t.names) } : null;
    return !!ARCANE_TABLE;
  }
  function arcaneType(arcane) {
    const n = String((arcane && arcane.name) || ''), id = String((arcane && arcane.uniqueName) || '');
    if (!arcane || ARCANES_NOT_RELEASED.has(n)) return null;
    if (ARCANE_TABLE) { const t = ARCANE_TABLE.ids.get(id) || ARCANE_TABLE.names.get(n); if (t) return t; }
    for (const [re, type] of ARCANE_WORDS) if (re.test(n)) return type;
    return /\/CosmeticEnhancers\/(Offensive|Defensive|Utility)\//.test(id) ? 'Warframe' : null;
  }
  // The arcanes a weapon's own arcane slot takes: a primary takes Primary arcanes (a shotgun also the Shotgun ones, a
  // bow the Bow one), a secondary the Secondary ones, a melee weapon the Melee ones. Warframe arcanes that buff
  // weapons (Arcane Fury, Rise, Avenger...) sit on the Warframe, not here. Kitgun and Zaw arcanes fit only those
  // (s57: a Kitgun or Zaw worked out from its parts, PantheonModular, carries `modular`; it takes its own arcanes
  // besides those of its kind of weapon.)
  function arcaneFits(arcane, weapon) {
    if (!arcane || !Array.isArray(arcane.levelStats)) return false;
    const t = arcaneType(arcane), kind = weapon.modular && weapon.modular.kind;
    if (weapon.claws) return false;   // (s57) a beast's claws have no arcane slot
    if (kind === 'kitgun' && t === 'Kitgun') return true;
    if (kind === 'zaw' && t === 'Zaw') return true;
    if (weapon.productCategory === 'LongGuns') return t === 'Primary' || (t === 'Shotgun' && weaponClass(weapon) === 'Shotgun') || (t === 'Bow' && weaponClass(weapon) === 'Bow');
    if (weapon.productCategory === 'Pistols') return t === 'Secondary';
    if (weapon.productCategory === 'Melee') return t === 'Melee';
    // (s57, seen in the game's Arsenal) An Arch-gun has two arcane slots: a Primary arcane and a Secondary one
    // (arcaneSlotFits says which slot takes which). An Arch-melee has none.
    if (weapon.productCategory === 'SpaceGuns') return t === 'Primary' || t === 'Secondary';
    return false;
  }
  // Whether one of a weapon's arcane slots (0 or 1) takes an arcane: an Arch-gun's first takes the Primary arcanes,
  // its second the Secondary ones (the game labels them PRIMARY and SECONDARY); any other weapon has one slot.
  // The game's own lists for an Arch-gun (its Arsenal, 2026-12-04: 13 for PRIMARY, 17 for SECONDARY) leave out
  // Primary Plated Round and the Akimbo arcanes (dual pistols only).
  const ARCHGUN_REFUSES = /^(Primary Plated Round|Akimbo )/;
  function arcaneSlotFits(arcane, weapon, slot) {
    if (!arcaneFits(arcane, weapon)) return false;
    if (weapon.productCategory !== 'SpaceGuns') return !slot;
    return !ARCHGUN_REFUSES.test(String(arcane.name || '')) && arcaneType(arcane) === (slot ? 'Secondary' : 'Primary');
  }
  // How many arcane slots a weapon has: an Arch-gun two, an Arch-melee and a beast's claws none, any other one.
  function arcaneSlotCount(weapon) {
    if (!weapon || weapon.claws || weapon.productCategory === 'SpaceMelee') return 0;
    return weapon.productCategory === 'SpaceGuns' ? 2 : 1;
  }

  // Warframe arcanes that buff a weapon, by the weapon type their own text names ("to Melee Weapons", "to Pistols",
  // "Primary Weapons (Excludes Shotguns)", "on Secondary Weapon", "Primary Weapon Damage", "Melee Damage"...).
  // Arcane Avenger buffs all attacks (wiki), and so do Arcane Hot Shot, Arcane Crepuscular, Theorem Demulcent and Arcane
  // Thermodynamic.
  // Other arcanes that name no weapon type are left out until sourced.
  // The four Residual arcanes (on a Kitgun) and the element of the zone each leaves (wiki, each arcane's page).
  const RESIDUAL_ELEMENTS = { 'Residual Boils': 'Heat', 'Residual Malodor': 'Cold', 'Residual Shock': 'Electricity', 'Residual Viremia': 'Toxin' };
  // (2026-12-26) What a Warframe arcane adds to weapons as Heat and Cold that never combine (Arcane Thermodynamic), at its
  // full stacks: { Heat: 2.4, Cold: 2.4 } at rank 5, or null for any other arcane. Read from its own text.
  function frameArcaneElements(arcane, rank) {
    const out = {};
    for (const c of modEffects(arcane, rank).conditional) for (const e of c.effects) if (e.stat === 'elementApart') out[e.type] = (out[e.type] || 0) + e.value * c.stacks;
    return Object.keys(out).length ? out : null;
  }
  function frameArcaneTarget(arcane) {
    if (!arcane || !Array.isArray(arcane.levelStats) || !arcane.levelStats.length || arcaneType(arcane) !== 'Warframe') return null;
    if (arcane.name === 'Arcane Avenger') return ['All'];
    // Arcane Hot Shot, Arcane Crepuscular, Theorem Demulcent: every weapon (wiki). The other two Theorem arcanes act on
    // orbs and companions, not on your weapon.
    if (/% weapon Critical Chance|x Final Critical Damage|increases weapon damage by/.test((arcane.levelStats[arcane.levelStats.length - 1].stats || []).join(' '))) return ['All'];
    if (frameArcaneElements(arcane, arcane.levelStats.length - 1)) return ['All'];
    if (/^Theorem /.test(arcane.name || '')) return null;
    const t = (arcane.levelStats[arcane.levelStats.length - 1].stats || []).join(' ');
    if (/Primary and Secondary weapons/i.test(t)) return ['Primary', 'Secondary'];
    if (/Primary Weapons \(Excludes Shotguns\)/.test(t)) return ['PrimaryNoShotgun'];
    if (/to Primary Weapons|Primary Weapon Damage/.test(t)) return ['Primary'];
    if (/to Pistols|on Secondary Weapon/.test(t)) return ['Secondary'];
    if (/to Shotguns/.test(t)) return ['Shotgun'];
    if (/to Sniper Rifles/.test(t)) return ['Sniper'];
    if (/to Melee Weapons|% Melee Damage/.test(t)) return ['Melee'];
    return null;
  }
  function frameArcaneFits(arcane, weapon) {
    const targets = frameArcaneTarget(arcane);
    if (!targets) return false;
    const cls = weaponClass(weapon), cat = weapon.productCategory;
    return targets.some(t => t === 'All' ? ['LongGuns', 'Pistols', 'Melee'].includes(cat)
      : t === 'Primary' ? cat === 'LongGuns' : t === 'PrimaryNoShotgun' ? cat === 'LongGuns' && cls !== 'Shotgun'
      : t === 'Secondary' ? cat === 'Pistols' : t === 'Shotgun' ? cat === 'LongGuns' && cls === 'Shotgun'
      : t === 'Sniper' ? cls === 'Sniper' : t === 'Melee' ? cat === 'Melee' : false);
  }

  // ---------- Archon shards that act on a weapon ----------
  // The Warframe's Archon shards whose effect is on the weapon it holds (WARFRAME Wiki "Archon Shard"; a Tauforged
  // one gives half as much again: 25% and 37.5%, confirmed by the owner, 2026-11-26). category: the weapons it acts on (null: any). sum: what it adds to the engine's
  // sums, like a mod; null: listed so it can be fitted and seen, but Pantheon does not work it out yet (note says why).
  const WEAPON_SHARDS = [
    { colour: 'Crimson', stat: 'Primary Status Chance', category: 'LongGuns', sum: { statusChance: 0.25 }, words: '+25% status chance on primary weapons' },
    { colour: 'Crimson', stat: 'Secondary Critical Chance', category: 'Pistols', sum: { critChance: 0.25 }, words: '+25% critical chance on secondary weapons' },
    { colour: 'Crimson', stat: 'Melee Critical Damage', category: 'Melee', sum: { critDamage: 0.25 }, words: '+25% melee critical damage' },
    // (s58) The three below are worked out by `rule` (shardRule) from the other shards, the Warframe's max energy and the
    // build's "triggered" setting, as the wiki's Archon Shard page gives them (read 2026-12-07): "+30% (+45%) Primary
    // Electricity Damage. Gain an additional +10% (+15%) per Crimson, Azure, or Violet Archon Shard equipped. Electricity
    // will combine with Mods."; "+25% (+37.5%) Melee Critical Damage. When Max Energy is over 500, the damage boost
    // doubles" (501 or more); Topaz "+1% (1.5%) Secondary Critical Chance every time you kill an enemy affected by Heat
    // Status. Max 50% (75%)", each shard its own. Overframe.gg's notes of 2026-12-07 agree. Exalted weapons take them
    // too: an exalted weapon's record carries its wiki slot's category (PantheonAbilities.exaltedWeapon).
    { colour: 'Violet', stat: 'Melee Critical Damage', category: 'Melee', rule: 'violetMelee', words: '+25% melee critical damage, doubled when the Warframe has over 500 max energy' },
    { colour: 'Violet', stat: 'Primary Electricity Damage', category: 'LongGuns', rule: 'violetElectricity', words: '+30% Electricity on primary weapons, +10% more for each Crimson, Azure or Violet shard on the Warframe' },
    { colour: 'Emerald', stat: 'Toxin Status Damage', category: null, sum: null, words: 'more damage from Toxin status effects', note: 'not counted yet' },
    { colour: 'Emerald', stat: 'Corrosive Status Stacks', category: null, sum: null, words: 'more stacks of Corrosive on an enemy', note: 'not counted yet' },
    { colour: 'Topaz', stat: 'Secondary Critical Chance on Heat kills', category: 'Pistols', rule: 'topazHeat', words: '+1% secondary critical chance for each kill of an enemy with Heat status, up to +50%' }
  ];
  // What a rule shard adds: { sum, words } or { why } (not counted). sh: the shard; k: 1 or 1.5 (Tauforged);
  // all: every shard on the Warframe; ctx: { maxEnergy (number, or null when not known) }.
  function shardRule(def, sh, k, all, ctx) {
    const pc = x => Math.round(x * 1000) / 10 + '%';
    if (def.rule === 'violetElectricity') {
      // Every Crimson, Azure or Violet shard counts, this one too (the wiki: "per ... Shard equipped").
      const n = (all || []).filter(x => x && /^(Crimson|Azure|Violet)$/.test(x.colour)).length;
      const v = (0.30 + 0.10 * n) * k;
      return { sum: { shardElements: { Electricity: v } }, words: '+' + pc(v) + ' Electricity (' + pc(0.30 * k) + ' and ' + pc(0.10 * k) + ' for each of the ' + n + ' Crimson, Azure or Violet shards); it combines with the mods\' elements' };
    }
    if (def.rule === 'violetMelee') {
      const e = ctx && ctx.maxEnergy != null && Number.isFinite(Number(ctx.maxEnergy)) ? Number(ctx.maxEnergy) : null;
      const twice = e != null && e > 500, v = 0.25 * k * (twice ? 2 : 1);
      return { sum: { critDamage: v }, words: '+' + pc(v) + ' melee critical damage' + (e == null ? ' (doubled over 500 max energy; the Warframe\'s energy is not known here, so not doubled)' : twice ? ' (doubled: ' + Math.round(e) + ' max energy)' : ' (not doubled: ' + Math.round(e) + ' max energy, it needs over 500)') };
    }
    if (def.rule === 'topazHeat') {
      // Built by kills, so counted with the triggered effects ("All on"), at its most.
      const v = 0.50 * k;
      return { sum: { critChanceIfTriggered: v }, words: 'up to +' + pc(v) + ' secondary critical chance after ' + Math.round(v / (0.01 * k)) + ' kills of enemies with Heat status (counted when triggered effects are on)' };
    }
    return { why: def.note || 'not counted yet' };
  }
  // The shards that can act on this weapon.
  // (s54) What the rest of a loadout gives a weapon: a mod on another weapon or on the companion whose words name
  // this kind of weapon or "you". The game's Arsenal counts them (read on a player's loadouts, 2026-11-29: Tenacious
  // Bond on the companion, +1.2 critical damage on all three weapons, added after the mods: 6.16x -> 7.4x, 2.4x ->
  // 3.6x, 1.8x -> 3x; Amalgam Furax Body Count on the melee weapon, +45% fire rate on the secondary only: a Kuva
  // Nukor 16 -> 20.5). A bond mod's gift waits for something about the companion (`needs`): Pantheon counts it as
  // met and says so, as it cannot work out the companion's critical chance or Overshields.
  const GEAR_GIFTS = [
    // (Wave E round 2) Mark of the Beast, on a glaive: after six melee kills in 6 s, critical and status chance for the
    // secondary weapon, "additive with Primed Pistol Gambit and Sure Shot" (wiki). It waits on those kills: Pantheon
    // cannot tell, so it is counted and the page says so.
    { re: /On (\d+) Melee Kills within (\d+(?:\.\d+)?)s: \+(\d+(?:\.\d+)?)% Status and Critical Chance for Secondary Weapon for (\d+(?:\.\d+)?)s/i, fits: w => w.productCategory === 'Pistols',
      sum: m => ({ critChance: Number(m[3]) / 100, statusChance: Number(m[3]) / 100 }), words: m => '+' + m[3] + '% critical and status chance on the secondary weapon',
      needs: m => m[1] + ' melee kills within ' + m[2] + ' s (it lasts ' + m[4] + ' s)', met: () => null },
    { re: /\+(\d+(?:\.\d+)?)% Fire Rate for Secondary Weapons/i, fits: w => w.productCategory === 'Pistols', sum: m => ({ fireRate: Number(m[1]) / 100 }), words: m => '+' + m[1] + '% fire rate on secondary weapons' },
    { re: /\+(\d+(?:\.\d+)?)% Reload Speed on Shotguns/i, fits: (w, cls) => cls === 'Shotgun', sum: m => ({ reloadSpeed: Number(m[1]) / 100 }), words: m => '+' + m[1] + '% reload speed on shotguns' },
    { re: /If the Companion exceeds (\d+(?:\.\d+)?) Max Shields or Overshields then your fire rate is increased (\d+(?:\.\d+)?)%/i, fits: w => !isMelee(w), sum: m => ({ fireRate: Number(m[2]) / 100 }), words: m => '+' + m[2] + '% fire rate',
      needs: m => 'your companion has over ' + m[1] + ' shields or Overshields', met: (m, c) => (c && c.shields != null ? c.shields > Number(m[1]) : null) },
    { re: /If the Companion's Critical Chance is over (\d+(?:\.\d+)?)% then you gain \+(\d+(?:\.\d+)?)x Final Critical Damage Multiplier/i, fits: () => true, sum: m => ({ critMultiplierFlat: Number(m[2]) }), words: m => '+' + m[2] + ' critical damage, after the mods',
      needs: m => 'your companion\'s critical chance is over ' + m[1] + '%', met: (m, c) => (c && c.critChance != null ? c.critChance * 100 > Number(m[1]) : null) },
    // (s57) Cat's Eye, an Adarza Kavat's precept: critical chance for its allies, added after every other bonus (WARFRAME
    // Wiki, Cat's Eye, read 2026-12-03: "absolute or final"). It is up for its duration, then waits 20 s: counted as up.
    { re: /grants (\d+(?:\.\d+)?)% increased critical chance for (\d+(?:\.\d+)?)s to allies/i, fits: () => true, sum: m => ({ critChanceFlat: Number(m[1]) / 100 }), words: m => '+' + m[1] + '% critical chance, after the mods',
      needs: m => 'Cat\'s Eye is up (' + m[2] + ' s, then 20 s to come back)', met: () => null }
  ];
  // sources: [{ from (its name), mods: [{ mod, rank }], companion: { critChance, shields } (what is known of it) }],
  // this weapon's own mods left out.
  // -> [{ from, name (the mod), sum, words, needs ('' when it waits for nothing), met (true, false, or null when
  // Pantheon cannot tell: then it is counted and the page says so) }]. giftSum leaves out what is not met.
  function gearGifts(w, sources) {
    const out = [], cls = weaponClass(w || {});
    for (const src of sources || []) for (const slot of (src && src.mods) || []) {
      const mod = slot && slot.mod, levels = (mod && mod.levelStats) || [];
      if (!levels.length) continue;
      const text = (levels[Math.max(0, Math.min(levels.length - 1, Math.round(Number(slot.rank) || 0)))].stats || []).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
      for (const rule of GEAR_GIFTS) { const m = rule.re.exec(text); if (m && rule.fits(w || {}, cls)) out.push({ from: src.from || '', name: mod.name || '', sum: rule.sum(m), words: rule.words(m), needs: rule.needs ? rule.needs(m) : '', met: rule.met ? rule.met(m, src.companion || null) : true }); }
    }
    return out;
  }
  function giftSum(gifts) { const out = {}; for (const g of gifts || []) if (g && g.met !== false) for (const [k, v] of Object.entries((g && g.sum) || {})) out[k] = (out[k] || 0) + (Number(v) || 0); return out; }
  function shardsFor(weapon) {
    const cat = (weapon || {}).productCategory;
    return WEAPON_SHARDS.filter(x => !x.category || x.category === cat);
  }
  // What a set of fitted shards ([{ colour, stat, tauforged } or null], all the Warframe's) adds for this weapon:
  // { sum (engine sums; sum.shardElements: { element: fraction } for computeWeapon's element order, and
  // sum.critChanceIfTriggered, counted only with triggered effects on), counted: [{ shard, words }],
  // notCounted: [{ shard, why }] (act on this weapon, not worked out), elsewhere: [shard] (do nothing for it) }.
  // ctx: { maxEnergy } (the Warframe's max energy, for Violet's doubling; leave out when not known).
  function shardSum(shards, weapon, ctx) {
    const fits = shardsFor(weapon), out = { sum: {}, counted: [], notCounted: [], elsewhere: [] };
    const add = (sum, mult) => {
      for (const [key, v] of Object.entries(sum)) {
        if (v && typeof v === 'object') { const o = out.sum[key] = Object.assign({}, out.sum[key]); for (const [t, x] of Object.entries(v)) o[t] = (o[t] || 0) + x * mult; }
        else out.sum[key] = (out.sum[key] || 0) + v * mult;
      }
    };
    for (const sh of shards || []) {
      if (!sh) continue;
      const def = fits.find(x => x.colour === sh.colour && x.stat === sh.stat);
      if (!def) { out.elsewhere.push(sh); continue; }
      const k = sh.tauforged ? 1.5 : 1;
      if (def.rule) {
        const r = shardRule(def, sh, k, shards, ctx);
        if (!r.sum) { out.notCounted.push({ shard: sh, why: r.why }); continue; }
        add(r.sum, 1);
        out.counted.push({ shard: sh, words: r.words + (sh.tauforged ? ' (Tauforged: half as much again)' : '') });
        continue;
      }
      if (!def.sum) { out.notCounted.push({ shard: sh, why: def.note || 'not counted yet' }); continue; }
      add(def.sum, k);
      out.counted.push({ shard: sh, words: def.words + (sh.tauforged ? ' (Tauforged: half as much again)' : '') + (def.note ? '; ' + def.note : '') });
    }
    return out;
  }

  // ---------- Kata calibration (feature D3) ----------
  // What the in-game arsenal screen should show for a build: the build with nothing triggered (no on-kill stacks,
  // no arcane stacks, Warframe arcanes and set pieces on other gear left out, combo x1). The arsenal shows values
  // rounded to one decimal; a typed number "matches" when it is within that rounding (or 0.5%, whichever is larger).
  // full (true): the same rows with every conditional of the build turned on instead (fullBuild).
  function kataExpected(build, full) {
    const calm = full ? fullBuild(build) : arsenalBuild(build);
    const r = computeWeapon(calm);
    const melee = isMelee(build.weapon || {});
    const rows = [
      // The arsenal's Total is the damage types before 1/32 rounding, times damage mods, times multishot (owner's Acceltra
      // screenshot, R127: (26 + 15.6 + 31.2) x 2.65 x 1.8 = 347.26, shown 347.3; Cold shown 41.3 = 15.6 x 2.65, not rounded).
      // Base damage an Incarnon evolution added is in the rows above and the game's Total counts it once more (the
      // owner's Dera Vandal, 2026-11-26: Crimson Overture +6: rows 90.44 x 1.8 = 162.8, Total shown 172 = (90.44 + 6 x
      // 0.85) x 1.8; Paragon Essence +4: 154.2 against 160.3 shown). The number here is the screen's, so it can be
      // checked against the game; what a hit deals is the rows' sum (perShot).
      // (s54) Not on a melee weapon: its Total is the rows' sum (an Ack & Brunt, 2026-11-29: Templar's Wrath
      // +150, rows 47.8 + 47.8 + 382.7 + 287, Total shown 765.4).
      { key: 'damage', label: 'Total damage', unit: '', value: (r.preTotal + (melee ? 0 : Number(calm.weapon && calm.weapon.evolutionBaseDamage) || 0)) * (r.damageFactor || 1 + r.damageBonus) * r.multishot * (full ? r.finalMultiplier || 1 : 1) },
      { key: 'critChance', label: 'Critical chance', unit: '%', value: r.critChance * 100 },
      { key: 'critMultiplier', label: 'Critical multiplier', unit: 'x', value: r.critMultiplier },
      { key: 'statusChance', label: 'Status chance', unit: '%', value: r.statusChance * 100 },
      { key: 'fireRate', label: melee ? 'Attack speed' : 'Fire rate', unit: '', value: r.arsenalFireRate != null ? r.arsenalFireRate : r.fireRate }
    ];
    if (!melee) {
      rows.push({ key: 'multishot', label: 'Multishot', unit: '', value: r.multishot });
      // (s54, the owner's choice of 2026-11-30) A battery weapon reads as the game's Arsenal lists it: the battery
      // and the wait before it refills, not this fire mode's shots and the whole refill (a Fulmin: 60 and 1 s, where
      // its Semi-Auto mode fires 6 shots and a full refill takes 3 s). The Arsenal's two figures are given per fire
      // mode through corrections.json (arsenalMagazine, arsenalReload on the weapon record); mods move them as they
      // move the weapon's own. The shots and the full refill stay beside them as a note, and `counts` keeps the
      // number the damage is worked out with.
      const aw = calm.weapon || {}, baseMag = Number(aw.magazineSize) || 0, baseReload = Number(aw.reloadTime) || 0;
      if (r.magazine) {
        if (Number(aw.arsenalMagazine) > 0 && baseMag > 0) {
          const shots = Math.round(r.magazine);
          rows.push({ key: 'magazine', label: 'Magazine', unit: '', value: Math.round(Number(aw.arsenalMagazine) * r.magazine / baseMag), counts: r.magazine, note: shots + PantheonFormat.word(shots, ' shot', ' shots') + ' in this fire mode' });
        } else rows.push({ key: 'magazine', label: 'Magazine', unit: '', value: r.magazine });
      }
      if (r.reload) {
        if (Number(aw.arsenalReload) > 0 && baseReload > 0) rows.push({ key: 'reload', label: 'Reload', unit: 's', value: Number(aw.arsenalReload) * r.reload / baseReload, counts: r.reload, note: 'the wait before it refills; a full refill takes ' + (Math.round(r.reload * 10) / 10) + ' s' });
        else rows.push({ key: 'reload', label: 'Reload', unit: 's', value: r.reload });
      }
      // (The arsenal lists Punch Through only when the weapon has some; it needs the weapon's own, from the wiki table.)
      if (r.punchThroughKnown && r.punchThrough > 0) rows.push({ key: 'punchThrough', label: 'Punch through', unit: '', value: r.punchThrough });
    } else if (r.heavy) {
      rows.push({ key: 'heavyDamage', label: 'Heavy attack', unit: '', value: r.heavy.perHit });
    }
    return rows;
  }
  // The damage numbers of the upgrade screen, one per damage type, with nothing triggered (as kataExpected): each
  // type before the 1/32 rounding, times the damage mods, for one projectile (the owner's Acceltra, R127: Cold shown
  // 41.3 = 15.6 x 2.65). Their sum times multishot is kataExpected's Total damage. Physical types first, in the game's
  // order, then the elements. Returns [{ type, value }].
  // A build as the arsenal counts it: nothing triggered (no stacks, Warframe arcanes or set pieces elsewhere, combo x1).
  function arsenalBuild(build) {
    return Object.assign({}, build, { framePassiveActive: 0, frameArcanes: [], conditions: { arsenal: true, statusTypes: 0, galvanizedStacks: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {}, aiming: false, weakPoint: false, triggered: false } });
  }
  // The same build with every conditional on it turned on: on-kill stacks and arcane stacks at their most, every
  // other trigger met (aiming, a weak point hit, reload, casts...), the Warframe's arcanes up, its passive at its most,
  // a melee weapon at combo x12, and on the target as many status types as the weapon's own hit carries (for
  // Galvanized mods and Condition Overload). Set pieces on other gear and the weak point settings stay as given.
  function fullBuild(build) {
    const b = build || {}, c = b.conditions || {}, melee = hasCombo(b.weapon || {});
    const types = Object.values(computeWeapon(arsenalBuild(b)).preTypes || {}).filter(v => v > 0).length;
    const passive = b.framePassive && FRAME_PASSIVES[b.framePassive];
    return Object.assign({}, b, {
      framePassiveActive: passive ? Math.max(Number(b.framePassiveActive) || 0, passive.most || 1) : (Number(b.framePassiveActive) || 0),
      frameArcanes: (b.frameArcanes || []).map(a => (a ? Object.assign({}, a, { active: true }) : a)),
      conditions: Object.assign({}, c, { statusTypes: Math.max(Number(c.statusTypes) || 0, types), galvanizedStacks: 99, arcaneStacks: 99, comboMultiplier: melee ? 12 : 1, aiming: true, weakPoint: true, triggered: true })
    });
  }
  // full (true): with every conditional on (fullBuild); a bonus to the whole hit (the first shot of a magazine and
  // the like) is then in the numbers too.
  function arsenalDamage(build, full) {
    const r = computeWeapon(full ? fullBuild(build) : arsenalBuild(build));
    return Object.entries(r.preTypes || {}).filter(([, v]) => v > 0)
      .map(([type, v]) => ({ type, value: v * (r.damageFactor || 1 + r.damageBonus) * (full ? r.finalMultiplier || 1 : 1) }))
      .sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type));
  }
  function kataCompare(expected, typed) {
    const e = Number(expected), t = Number(typed);
    if (!isFinite(e) || !isFinite(t) || typed === '' || typed == null) return null;
    const off = e ? (t - e) / e * 100 : (t ? 100 : 0);
    const tolerance = Math.max(0.051, Math.abs(e) * 0.005);
    return { match: Math.abs(t - e) <= tolerance, offPercent: off };
  }

  // Tags for a saved check, worked out from what was checked (never typed), so checks can be listed by kind.
  // info: { screen ('arsenal', 'upgrade' or '' = typed), item, category, className, attacks, frame, build (as saved) }.
  function kataTags(info) {
    const tags = [];
    const add = t => { t = String(t).toLowerCase().replace(/[^a-z0-9 :+._'-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim(); if (t && /^[a-z0-9]/.test(t) && !tags.includes(t)) tags.push(t); };
    const b = (info && info.build) || {};
    add('screen:' + ((info && info.screen) || 'typed'));
    if (info && info.item) add('item:' + info.item);
    const kinds = { LongGuns: 'primary', Pistols: 'secondary', Melee: 'melee', SpaceGuns: 'arch-gun' };
    if (info && kinds[info.category]) add('kind:' + kinds[info.category]);
    if (info && info.className) add('class:' + info.className);
    add('mods:' + (b.mods || []).filter(Boolean).length);
    if (b.stance) add('stance');
    if (b.exilus) add('exilus');
    if (b.arcane) add('arcane');
    if (b.riven) add('riven');
    if (b.valence && b.valence.element) add('bonus element');
    if ((b.frameArcanes || []).some(Boolean)) add('warframe arcane');
    if (b.framePassive) add('warframe passive');
    if (info && info.attacks > 1) add('several attacks');
    if (info && info.frame) add('frame:' + info.frame);
    if (info && info.frameAura) add('aura:' + info.frameAura);
    for (const a of (info && info.frameArcanes) || []) add('frame arcane:' + a);
    if (info && info.frameShards && info.frameShards.length) add('shards:' + info.frameShards.length);
    return tags.slice(0, 24);
  }
  // How to take the same picture again, in one line, from the same info (config: "A" or "A (GRINEER)").
  function kataRecipe(info) {
    const item = (info && info.item) || 'the weapon';
    const parts = info && info.screen === 'arsenal' ? ['Arsenal', item + ' highlighted with its stats panel open']
      : info && info.screen === 'upgrade' ? ['Arsenal', item, 'Upgrade'] : ['Arsenal or upgrade screen of ' + item];
    if (info && info.config) parts.push('config ' + info.config);
    if (info && info.frame) parts.push(info.frame + ' equipped' + (info.frameConfig || info.frameAura ? ' (' + [info.frameConfig ? 'config ' + info.frameConfig : '', info.frameAura ? 'aura ' + info.frameAura : ''].filter(Boolean).join(', ') + ')' : ''));
    if (info && info.screen === 'upgrade') parts.push('nothing hovered, collection at top');
    return (parts.join(', ') + '.').replace(/[<>\u0000-\u001f]/g, ' ').slice(0, 300);
  }
  // A saved check against today's calculation. rows: the check's [{ key, expected, typed }]; now: { key: value }
  // (a key the calculation no longer gives is left out of now). Each row comes back with what matched then (was)
  // and what matches now (is). The verdict: 'broken' when a number that matched no longer does or is gone, else
  // 'fixed' when one that was off now matches, else 'off' when some are still off, else 'ok'. moved: the rows whose
  // calculated value changed at all.
  function kataRerun(rows, now) {
    const out = (rows || []).map(r => {
      const has = now && Object.prototype.hasOwnProperty.call(now, r.key) && isFinite(Number(now[r.key]));
      const was = !!(kataCompare(r.expected, r.typed) || {}).match;
      const is = has ? !!(kataCompare(now[r.key], r.typed) || {}).match : null;
      const moved = has ? Math.abs(Number(now[r.key]) - Number(r.expected)) > Math.max(1e-6, Math.abs(Number(r.expected)) * 1e-6) : true;
      return { key: r.key, then: Number(r.expected), now: has ? Number(now[r.key]) : null, typed: Number(r.typed), was, is, moved };
    });
    const broken = out.filter(r => r.was && r.is !== true), fixed = out.filter(r => !r.was && r.is === true), off = out.filter(r => !r.was && r.is !== true);
    return { rows: out, verdict: broken.length ? 'broken' : fixed.length ? 'fixed' : off.length ? 'off' : 'ok', broken, fixed, off, moved: out.filter(r => r.moved) };
  }

  // The same item name however it is written ("DEX FURIS", "Dex Furis").
  function kataName(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  // Which Kata boxes a labelled Arsenal picture fills (helper /api/arsenal: sections[{ heading, stats[{ key, value }] }]).
  // keys: the Kata rows on screen. attackNames: the weapon's attacks in Kata's order, when it has several; each
  // attack's total comes from the section with its name, or, when no section carries an attack's name, from the
  // sections that have a total, in order. Other numbers come from the first attack's section, else the first
  // section that has them. A number the picture does not show is left out.
  function kataFromArsenal(reading, keys, attackNames) {
    const out = {};
    const sections = ((reading || {}).sections || []).filter(s => s && Array.isArray(s.stats));
    const stat = (s, key) => { const r = s && s.stats.find(x => x.key === key); return r && isFinite(Number(r.value)) ? Number(r.value) : null; };
    const totals = sections.filter(s => stat(s, 'total') != null);
    const names = (attackNames && attackNames.length ? attackNames : ['']).slice(0, 4);
    const byName = names.map(n => n ? totals.find(s => kataName(s.heading) === kataName(n)) : null);
    const named = byName.some(Boolean);
    const pick = i => named ? byName[i] : totals[i];
    names.forEach((n, i) => { const key = i ? 'damage' + (i + 1) : 'damage', s = pick(i); if (s && keys.includes(key)) out[key] = stat(s, 'total'); });
    const first = pick(0);
    for (const key of keys) {
      if (/^damage\d?$/.test(key)) continue;
      let v = first ? stat(first, key) : null;
      if (v == null) for (const s of sections) { v = stat(s, key); if (v != null) break; }
      if (v != null) out[key] = v;
    }
    return out;
  }

  // Do the mods on an upgrade-screen picture match the build? names: the build's fitted mod names (slots, exilus,
  // stance or aura; empty ones left out). Slot order is not compared. Returns null when the picture carries no mods,
  // else { same, onlyPicture[], onlyBuild[], complete } (complete false: a hovered mod covered part of the grid, so
  // a mod missing from the picture is not reported).
  function kataModsDiffer(reading, names) {
    if (!reading || !Array.isArray(reading.mods)) return null;
    const count = list => { const m = new Map(); for (const n of list) { const k = kataName(n); if (k) m.set(k, { n: (m.get(k) || { n: 0 }).n + 1, name: n }); } return m; };
    const pic = count(reading.mods.map(x => x && x.name)), mine = count(names || []);
    const complete = reading.modsComplete !== false;
    const onlyPicture = [...pic].filter(([k, v]) => !mine.has(k) || mine.get(k).n < v.n).map(([, v]) => v.name);
    const onlyBuild = complete ? [...mine].filter(([k, v]) => !pic.has(k) || pic.get(k).n < v.n).map(([, v]) => v.name) : [];
    return { same: !onlyPicture.length && !onlyBuild.length, onlyPicture, onlyBuild, complete };
  }

  // (2026-12-23) A weapon's hit with no mods, by the same calculation that scores it (computeWeapon): an exalted weapon's
  // ability bonus (innateDamage) and ramp (rampFactor) as the score counts them. The planner's words use it.
  function bareHit(w) { return w ? computeWeapon({ weapon: w, mods: [], conditions: {} }).perShot : 0; }
  const api = { armorPasses, typesWithBane, secondsToKill, hitsToKill, frameArcaneElements, bareHit, TYPES, DT_TAG, SUM_ZERO, SHELL_RELOAD, SPOOL, EXCLUSIVE_PAIRS, WEAPON_SHARDS, gearGifts, giftSum, shardsFor, shardSum, READ_ONLY, auditMod, auditMods, auditPattern, auraFits, parseStatLines, hitNumbers, parseHitNumber, matchHits, modConflicts, useIncompatible, useArcaneTypes, arcaneType, useWeaponClasses, useAreaWeapons, RESIDUAL_ELEMENTS, arcaneRule, arcaneStacksMeaning, conditionalTimes, FRAME_PASSIVES, framePassive, passiveForFrame, arcaneFits, arcaneSlotFits, arcaneSlotCount, frameArcaneFits, frameArcaneTarget, kataExpected, arsenalDamage, arsenalBuild, fullBuild, kataCompare, kataFromArsenal, kataName, kataModsDiffer, kataTags, kataRecipe, kataRerun, parseStatLine, baneFor, bypasses, modEffects, computeWeapon, combineElements, quantize, scaleEnemy, simulacrumSpawn, quantCritMultiplier, settings, typeMultiplier, versusTarget, weaponClass, isMelee, hasCombo, modFits, stancesFor, frameModSlot, useMeleeFacts, useThrownHeavy, meleeFacts, wikiWeapon, useFinishers, finisherRow, useRateFacts, useConditionOverload, conditionOverloadRule, coAttackKind, coStanceShare, burstFacts };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonWeapon = api;
})(typeof window !== 'undefined' ? window : globalThis);
