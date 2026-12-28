// Pantheon engine: the build profiles planner (Omoikane; docs/planning/20-build-profiles.md). Step 1: one weapon.
// The player's profile is a radar of six spokes (sliders 0-10 with optional floors); a build is measured on the spokes
// it can fill, each measure turned into 0-10 on a log scale against a best (the best found in the game, and the best
// on the account: every build is scored twice), and builds are ranked by how well they fit the profile. Going past
// the profile is never penalised. The search is a beam search over mods, Exilus and arcane with the weapon maths the
// page hands in (evaluate), capacity checked by the page's room(); results are "best found", not "best possible".
// Pure functions: no file, network or page access.
'use strict';

(function (global) {
  const SPOKES = ['survival', 'abilityDamage', 'weaponPower', 'crowdControl', 'support', 'utility'];
  const SPOKE_LABEL = { survival: 'Survival', abilityDamage: 'Ability damage', weaponPower: 'Weapon power', crowdControl: 'Crowd control', support: 'Support', utility: 'Utility' };

  // Section 6 of plan 20: the generic baseline per mission objective (owner: "good baseline, allow player
  // customization"). uptime is the Energy and uptime slider (used only with a Warframe in scope).
  // crowd (owner s34: "comes with the objective preset, editable"): size = enemies within reach of a fight (1 = one
  // target), spacing = metres between them (density 1 / spacing² per m², 1 / spacing per metre of a line), share = how
  // much of the fight is against groups (Weapon power blends single-target and crowd damage by it), distance = how far
  // away you fight (damage falloff of shotguns and the like). Judgement, not game numbers: shown and editable.
  const PRESETS = {
    defense: { name: 'Defense, Mobile Defense', sliders: { survival: 6, abilityDamage: 6, weaponPower: 6, crowdControl: 8, support: 5, utility: 6 }, uptime: 6, crowd: { size: 12, spacing: 2.5, share: 0.8, distance: 15 } },
    survival: { name: 'Survival (endless)', sliders: { survival: 7, abilityDamage: 7, weaponPower: 7, crowdControl: 6, support: 4, utility: 3 }, uptime: 9, crowd: { size: 10, spacing: 3, share: 0.8, distance: 12 } },
    interception: { name: 'Interception', sliders: { survival: 6, abilityDamage: 6, weaponPower: 6, crowdControl: 7, support: 4, utility: 6 }, uptime: 6, crowd: { size: 8, spacing: 3.5, share: 0.7, distance: 15 } },
    exterminate: { name: 'Exterminate, Capture', sliders: { survival: 4, abilityDamage: 8, weaponPower: 8, crowdControl: 3, support: 2, utility: 7 }, uptime: 4, crowd: { size: 5, spacing: 4, share: 0.6, distance: 12 } },
    spy: { name: 'Spy, stealth runs', sliders: { survival: 4, abilityDamage: 3, weaponPower: 3, crowdControl: 3, support: 1, utility: 9 }, uptime: 5, crowd: { size: 2, spacing: 6, share: 0.3, distance: 10 } },
    disruption: { name: 'Disruption', sliders: { survival: 6, abilityDamage: 8, weaponPower: 8, crowdControl: 5, support: 4, utility: 4 }, uptime: 5, crowd: { size: 8, spacing: 3, share: 0.6, distance: 15 } },
    boss: { name: 'Archon Hunt, bosses', sliders: { survival: 8, abilityDamage: 6, weaponPower: 9, crowdControl: 2, support: 3, utility: 2 }, uptime: 5, crowd: { size: 1, spacing: 5, share: 0, distance: 20 } },
    steelPath: { name: 'Steel Path endless', sliders: { survival: 9, abilityDamage: 7, weaponPower: 8, crowdControl: 6, support: 4, utility: 3 }, uptime: 8, crowd: { size: 10, spacing: 3, share: 0.7, distance: 12 } },
    farming: { name: 'Farming (resources, mods)', sliders: { survival: 5, abilityDamage: 6, weaponPower: 6, crowdControl: 5, support: 2, utility: 9 }, uptime: 7, crowd: { size: 12, spacing: 2.5, share: 0.8, distance: 12 } }
  };
  const CROWD_DEFAULT = { size: 6, spacing: 4, share: 0.5, distance: 12 };

  // The generic scoring baseline (owner: "allow players to customize their scoring system. Make a generic
  // baseline."). Every part can be changed and saved by the page.
  //   doublings: how many halvings from the best bring a spoke to 0 (log scale: each halving costs 10 / doublings).
  //   measures: which weapon measures count, and their weight inside their spoke.
  //   ccWeights: how much each status counts as crowd control (Cold slows, Impact staggers, Blast knocks down,
  //     Electricity stuns, Radiation turns enemies on each other); survivalWeights: statuses that protect you
  //     (Puncture lowers the damage enemies deal).
  //   caps: a measure past which more counts for nothing (crowd control: statuses a second past which the enemies in
  //     reach are already under control).
  //   fight: the conditions a build is measured in (full Galvanized and arcane stacks, status types on the target;
  //     statusTypesFrom: 'build' (the types the build keeps on the target, statusTypesOn, plus outsideStatuses: the
  //     types your Warframe's abilities and companion apply) or 'fixed' (statusTypes as set);
  //     status: the status fight, damage over time included, off by default as it is about 55 times slower).
  //   changeCost: what each change to a slot the player prefers not to change costs off the fit.
  //   The weapon's Survival measure (Puncture statuses) is off by default: it is a small part of staying alive, and
  //   status spam would otherwise pull builds away from damage.
  const BASELINE = {
    doublings: 6,
    measures: { weaponDamage: { spoke: 'weaponPower', weight: 1, on: true }, ccProcs: { spoke: 'crowdControl', weight: 1, on: true }, protectProcs: { spoke: 'survival', weight: 1, on: false } },
    caps: { crowdControl: 20, survival: 10 },
    ccWeights: { Cold: 1, Impact: 0.5, Blast: 1, Electricity: 1, Radiation: 1 },
    survivalWeights: { Puncture: 1 },
    // comboMultiplier: melee combo (×4 is about 80 hits in; it multiplies heavy attacks and drives Blood Rush and
    // Weeping Wounds); meleeAttack: 'normal' | 'heavy' | 'slam' | 'heavySlam'; slamSeconds: one slam every n s;
    // incarnonFrom: 'charge' (s35: the share of time in the Incarnon form from its charge rule, incarnonUptime) or
    // 'set' (incarnonShare: 0 = never, 1 = always); stance: 'best' (the best combo of the best stance for the weapon's
    // class; with "Only what I own", of the stances you own), 'none' (plain swings) or a stance's name.
    // thermodynamic (2026-12-26): count Arcane Thermodynamic on your Warframe, at its top rank with all its stacks.
    // strip (s48, plan 20 11b item 11): the share of the target's armour already removed, in percent, by something
    // outside the weapon's build (Corrosive Projection, an armour-stripping ability, a squad mate); 0: none.
    fight: { galvanizedStacks: 99, arcaneStacks: 99, statusTypes: 3, statusTypesFrom: 'build', outsideStatuses: [], comboMultiplier: 4, status: false, strip: 0, thermodynamic: false,
      weakPointShare: 0, weakPointMultiplier: 3, weakPointHead: true, meleeAttack: 'normal', slamSeconds: 1, incarnonFrom: 'charge', incarnonShare: 0.5, stance: 'best',
      // wideWidth: metres across a wide beam or projectile whose page gives no width; perkWhen: the conditions of
      // Incarnon perks you say hold (PantheonIncarnon.WHEN; "you cast abilities often" on by default).
      wideWidth: 1, perkWhen: { casting: true } },
    changeCost: 0.5
  };
  // What a weapon alone cannot fill, said on the page.
  const WEAPON_CANNOT = {
    abilityDamage: 'a weapon has no abilities',
    support: 'a weapon gives nothing to squadmates',
    utility: 'loot, stealth and mobility come from Warframes and companions'
  };

  // Kuva, Tenet and Coda weapons carry a bonus element of 25-60% of their base damage (Valence Fusion raises it to
  // 60%). A fresh suggestion picks the element; an owned weapon (with "only what I own") keeps its own.
  const VALENCE_ELEMENTS = PantheonVocab.codes('valence');   // (normalise, 2026-12-19) the shared vocabulary
  const VALENCE_MAX = 60;
  function takesValence(w) { return !!(w && /(^|\s)(Kuva|Tenet|Coda)\s/.test(w.name || '')); }
  function valenceChoices(percent) { return VALENCE_ELEMENTS.map(element => ({ element, percent: percent > 0 ? percent : VALENCE_MAX })); }

  // Plan 20 step 5 (s50): what Valence Fusion takes to get from the bonus element a weapon has to the one a build
  // wants (codex 14.2-14.4). One fusion uses up another copy of the same weapon and gives the higher of the two
  // percents times 1.1, cut to one decimal, 58 or more counting as 60; with two different elements the player picks
  // which to keep. `own` and `want` are { element, percent }. Returns { needed (false: nothing to do), sameElement,
  // fusions (to reach the wanted percent, each copy taken at its lowest, 25%), first (the percent after the first
  // fusion), steps: [percent after each] }.
  function valenceFuse(a, b) { const p = Math.floor(Math.max(Number(a) || 0, Number(b) || 0) * 1.1 * 10 + 1e-6) / 10; return p >= 58 ? VALENCE_MAX : p; }
  function valencePlan(own, want) {
    const from = Math.max(0, Number(own && own.percent) || 0), to = Math.min(VALENCE_MAX, Number(want && want.percent) || VALENCE_MAX);
    const same = !!(own && want && own.element === want.element);
    if (same && from >= to) return { needed: false, sameElement: true, fusions: 0, first: from, steps: [] };
    const steps = [];
    let p = from;
    // A different element: the first fusion is the one that changes it (the copy brings the element), and raises the
    // percent like any other.
    while ((p < to || (!same && !steps.length)) && steps.length < 12) { p = valenceFuse(p, 25); steps.push(p); }
    return { needed: true, sameElement: same, fusions: steps.length, first: steps[0], steps };
  }
  // Where another copy comes from, by the weapon's kind (codex 14.1, 14.4).
  function valenceCopySource(w) {
    const n = (w && w.name) || '';
    if (/(^|\s)Kuva\s/.test(n)) return 'a Kuva Lich that carries it (the Lich\'s element comes from the Warframe you create it with)';
    if (/(^|\s)Tenet\s/.test(n)) return 'a Sister of Parvos that carries it (her element comes from the Warframe you create her with), or Ergo Glast for a Tenet melee weapon (Corrupted Holokeys; his stock changes every 4 days)';
    if (/(^|\s)Coda\s/.test(n)) return 'Eleanor in the H\u00f6llvania Central Mall (Live Heartcells; her stock changes every 4 days and each weapon\'s element is rolled anew)';
    return '';
  }
  // What a Warframe can carry, by Pantheon's rule that DE's game data decides what is in the game: every weapon in
  // DE's export, less the ones that are not a Warframe's (the Drifter's own melee, Duviri's controllable weapons) and
  // the enemies' copies (the Doppelganger's Grimoire).
  function forWarframes(w) {
    const id = (w && w.uniqueName) || '';
    return !!w && !/\/Operator\/|\/PlayerControllable\/|Doppelganger/.test(id);
  }
  // Whether the account may use a weapon: its mastery rank reaches the weapon's (DE's masteryReq), or it already owns
  // it. With no account (mr null), every weapon may.
  function masteryAllows(w, mr, owned) { return mr == null || !!owned || (Number(w && w.masteryReq) || 0) <= mr; }

  const clone = x => JSON.parse(JSON.stringify(x));
  function baseline() { return clone(BASELINE); }
  // A profile: { sliders: { spoke: 0-10 }, floors: { spoke: 0-10 | null }, uptime }. From a preset, or empty (all 5).
  function profileFrom(preset) {
    const p = PRESETS[preset];
    const sliders = {}, floors = {};
    for (const s of SPOKES) { sliders[s] = p ? p.sliders[s] : 5; floors[s] = null; }
    return { sliders, floors, uptime: p ? p.uptime : 5, preset: p ? preset : null, crowd: Object.assign({}, p ? p.crowd : CROWD_DEFAULT) };
  }
  // A profile saved before crowds existed takes its preset's crowd (or the default).
  function crowdOf(profile) {
    const p = profile && profile.preset && PRESETS[profile.preset];
    return Object.assign({}, p ? p.crowd : CROWD_DEFAULT, profile && profile.crowd);
  }

  // ---- Reach: how many enemies an attack hits, and how much each takes (plan 20 step 1, multi-target) ----
  // Falloff as the wiki writes it ({ StartRange, EndRange, Reduction }): full damage to StartRange, then down in a
  // straight line to 1 - Reduction at EndRange and beyond.
  function falloffAt(falloff, d) {
    if (!falloff) return 1;
    const s = Number(falloff.StartRange) || 0, e = Number(falloff.EndRange) || 0, red = Math.max(0, Math.min(1, Number(falloff.Reduction) || 0));
    if (d <= s) return 1;
    if (d >= e || e <= s) return 1 - red;
    return 1 - red * (d - s) / (e - s);
  }
  // The mean of that falloff over a disc of radius R round the centre (enemies spread evenly): ∫ m(r) 2r dr / R².
  function discMean(falloff, R) {
    if (!(R > 0)) return 1;
    const n = 64;
    let acc = 0;
    for (let i = 0; i < n; i++) { const r = (i + 0.5) * R / n; acc += falloffAt(falloff, r) * 2 * r * (R / n); }
    return acc / (R * R);
  }
  // One attack's reach in a crowd: { targets (enemies hit), factor (damage dealt over all of them, in hits on the
  // first) }. kind 'area': a blast of radius R (the falloff's EndRange) round the first target, the others taking the
  // blast's mean; 'line': punch-through metres, every enemy on the line taking the full hit; 'arc': a melee swing over
  // half a disc of the weapon's range, follow-through ft keeping that share for each next enemy (1, ft, ft²...).
  function crowdHits(kind, o, crowd) {
    const c = Object.assign({}, CROWD_DEFAULT, crowd), size = Math.max(1, Number(c.size) || 1), sp = Math.max(0.5, Number(c.spacing) || 4);
    if (size <= 1) return { targets: 1, factor: 1 };
    if (kind === 'area') {
      const R = Number(o.radius) || 0;
      const n = Math.min(size, 1 + Math.PI * R * R / (sp * sp));
      return { targets: n, factor: 1 + (n - 1) * discMean(o.falloff, R) };
    }
    if (kind === 'line') {
      const n = Math.min(size, 1 + Math.max(0, Number(o.punchThrough) || 0) / sp);
      return { targets: n, factor: n };
    }
    if (kind === 'arc') {
      const r = Math.max(0, Number(o.range) || 0), ft = Math.max(0, Math.min(1, o.followThrough == null ? 1 : Number(o.followThrough)));
      const n = Math.min(size, 1 + (Math.PI * r * r / 2) / (sp * sp));
      return { targets: n, factor: ft >= 1 ? n : (1 - Math.pow(ft, n)) / (1 - ft) };
    }
    return { targets: 1, factor: 1 };
  }
  // How attacks reach several enemies where the attack table does not say (owner s34: "Run through all incarnon
  // weapons"), read from each wiki page on 2026-11-25 (Incarnon Genesis pages; Felarx, Laetum, Onos, Phenmor; Torid).
  // weapons: names it applies to; attack: the attack-table row (regex). Fields:
  //   punchThrough (m, Infinity = every body; replaces modded punch-through when noPunch), area { radius, falloff }
  //   (a radius the row lacks or gets wrong), pull (m: enemies pulled in before the blast), chain { count, range,
  //   keep (damage kept per jump), chance } (chains and ricochets, from every enemy first hit), beams (up to n beams
  //   on separate enemies), repeat (blasts per shot at different places; "up to n" counted at half: upTo), scale
  //   (damage the row misses, both measures: a cloud's seconds; Vectis's blasts against the page), headshot / body
  //   (scale only on headshots or body hits, by the headshot share).
  // Not counted (no numbers on the pages): Ballistica's punch-through, Stug's bouncing blobs, Kunai's homing. Wide
  // beams take a width setting; pellets on several enemies come from the weapon's spread (weapon-extras.json). Table
  // values the wiki contradicts itself on (Despair, Zylok, Vectis, Felarx) are corrected in corrections.json (s35).
  const REACH_RULES = [
    { weapons: ['Boar', 'Boar Prime'], attack: /^Incarnon Form/, beams: 3, chain: { count: 2, range: 10, keep: 0.8 }, source: 'Boar Incarnon Genesis', note: 'up to 3 beams, each chaining to 2 enemies within 10 m at 80% a jump (beams taken to need separate enemies: the page does not say)', guess: 'Boar\'s 3 beams on separate enemies, never stacked' },
    { weapons: ['Torid'], attack: /^Incarnon Form/, noPunch: true, area: { radius: 2.3, falloff: null }, chain: { count: 5, range: 7, keep: 0.75 }, source: 'Torid Incarnon Genesis', note: '2.3 m round the impact, then chains to 5 enemies within 7 m at 75% a jump; punch-through does nothing' },
    { weapons: ['Torid'], attack: /^Poison Cloud$/, scale: 10, source: 'Torid', note: 'the cloud deals its damage every second for 10 s (overlapping clouds counted in full)' },
    { weapons: ['Angstrum', 'Prisma Angstrum'], attack: /^Incarnon Form/, chain: { count: 1, range: 20, keep: 1 }, source: 'Angstrum Incarnon Genesis', note: 'ricochets to 1 enemy within 20 m (can miss; damage kept not given, taken as full)', guess: 'ricochets at full damage' },
    { weapons: ['Bronco'], attack: /^Incarnon Form/, chain: { count: 1, range: 6, keep: 1, chance: 0.5 }, source: 'Bronco Incarnon Genesis', note: 'each pellet ricochets to 1 enemy within 6 m half the time', guess: 'ricochets at full damage, half the time' },
    { weapons: ['Bronco Prime'], attack: /^Incarnon Form/, chain: { count: 1, range: 8, keep: 1 }, source: 'Bronco Incarnon Genesis', note: 'each pellet ricochets to 1 enemy within 8 m', guess: 'ricochets at full damage' },
    { weapons: ['Dual Toxocyst'], attack: /^Incarnon Form/, chain: { count: 1, range: 5, keep: 1 }, source: 'Dual Toxocyst Incarnon Genesis', note: 'each shot ricochets to 1 enemy within 5 m', guess: 'ricochets at full damage' },
    { weapons: ['Sicarus', 'Sicarus Prime'], attack: /^Incarnon Form/, chain: { count: 1, range: 6, keep: 1 }, source: 'Sicarus Incarnon Genesis', note: 'ricochets to 1 enemy within 6 m', guess: 'ricochets at full damage' },
    { weapons: ['Lato', 'Lato Vandal'], attack: /^Incarnon Form/, punchThrough: 0.8, chain: { count: 1, range: 10, keep: 1 }, source: 'Lato Incarnon Genesis', note: '0.8 m punch-through, ricochets to 1 enemy within 10 m', guess: 'ricochets at full damage' },
    { weapons: ['Lato Prime'], attack: /^Incarnon Form/, punchThrough: 0.8, chain: { count: 1, range: 12, keep: 1 }, source: 'Lato Incarnon Genesis', note: '0.8 m punch-through, ricochets to 1 enemy within 12 m', guess: 'ricochets at full damage' },
    { weapons: ['Dera', 'Dera Vandal'], attack: /^Incarnon Form/, punchThrough: 3, source: 'Dera Incarnon Genesis', note: '3 m punch-through' },
    { weapons: ['Dread', 'Paris', 'Paris Prime', 'MK1-Paris'], attack: /^Incarnon Form/, punchThrough: Infinity, wide: null, source: 'Dread / Paris Incarnon Genesis', note: 'a wide projectile through every body (width not given: your setting)' },
    { weapons: ['Phenmor'], attack: /^Incarnon Form/, punchThrough: 3, source: 'Phenmor', note: '3 m punch-through' },
    { weapons: ['Onos'], attack: /^Incarnon Form Charge Attack$/, punchThrough: 5, source: 'Onos', note: '5 m punch-through' },
    { weapons: ['Gammacor', 'Synoid Gammacor'], attack: /^Incarnon Form Radial/, pull: 5, source: 'Gammacor Incarnon Genesis', note: 'pulls enemies within 5 m in before the blast' },
    { weapons: ['Miter'], attack: /^Incarnon Form Radial/, repeat: 2, source: 'Miter Incarnon Genesis', note: 'each projectile explodes twice, rebounding to other enemies' },
    { weapons: ['Latron', 'Latron Prime', 'Latron Wraith'], attack: /^Incarnon Form AoE/, repeat: 6, upTo: true, source: 'Latron Incarnon Genesis', note: 'explodes up to 6 times as it ricochets (counted as 3)', guess: 'Latron\'s "up to 6" blasts counted as 3' },
    { weapons: ['Vectis', 'Vectis Prime'], attack: /^Incarnon Form Headshot AoE/, headshot: 2, source: 'Vectis Incarnon Genesis', note: 'on a headshot, 2 hits of 150 Cold over 6.7 m' },
    // Wide beams and projectiles (owner: "account for wide beams and projectiles"): the pages give no width; the Furis
    // beam is "Klamora Prism-like" and the Klamora Prism's page gives 2 m; the others take the scoring's wideWidth.
    { weapons: ['Furis', 'MK1-Furis'], attack: /^Incarnon Form/, wide: 2, source: 'Furis Incarnon Genesis; Klamora Prism', note: 'a wide beam, 2 m across (the Klamora Prism\'s, which the page compares it to)' },
    { weapons: ['Lex', 'Lex Prime'], attack: /^Incarnon Form/, punchThrough: 1.4, wide: null, source: 'Lex Incarnon Genesis', note: 'a wide projectile with 1.4 m punch-through (width not given: your setting)' },
    { weapons: ['Onos'], attack: /^Incarnon Form Held Damage$/, punchThrough: 5, wide: null, source: 'Onos', note: 'a wide beam that narrows while held, 5 m punch-through (width not given: your setting)' },
    { weapons: ['Vectis', 'Vectis Prime'], attack: /^Incarnon Form Embed AoE/, body: 2, source: 'Vectis Incarnon Genesis', note: 'on a body hit, an orb of 2 ticks of 25 Cold over 0.5 m' },
    // Beams and shots that chain outside the Incarnon forms (wiki Category:Chaining Weapons, each page read
    // 2026-11-25, s35). Basmu chains only on its alt fire (not the planner's mode), Larkspur is an archgun, Gaze and
    // Vermisplicer are kitgun chambers: not here. Plain Glaxion, Cycron and Nukor do not chain (their pages).
    { weapons: ['Amprex'], attack: /^(?!Incarnon)/, chain: { count: 3, range: 10, keep: 0.5 }, source: 'Amprex', note: 'chains to 3 enemies within 10 m at 50% a jump (each punch-through hit starts its own chain)' },
    { weapons: ['Atomos'], attack: /^(?!Incarnon)/, chain: { count: 3, range: 7, keep: 0.75 }, source: 'Atomos', note: 'chains to 3 enemies within 7 m at 75% a jump' },
    { weapons: ['Kuva Nukor'], attack: /^(?!Incarnon)/, chain: { count: 2, range: 9, keep: 0.5 }, source: 'Kuva Nukor', note: 'chains to 2 enemies within 9 m at 50% (Update 30.5)' },
    { weapons: ['Tenet Cycron'], attack: /^(?!Incarnon)/, chain: { count: 2, range: 7, keep: 0.6 }, source: 'Tenet Cycron', note: 'chains to 2 enemies within 7 m at 60% a jump' },
    { weapons: ['Tenet Glaxion'], attack: /^(?!Incarnon)/, chain: { count: 3, range: 8, keep: 0.5 }, source: 'Tenet Glaxion', note: 'chains to 3 enemies within 8 m at 50% a jump' },
    // (s57) Flamethrowers whose punch-through the wiki's data module writes as 0 while their pages say "Innate Infinite
    // Body Punch Through; doesn't penetrate surface" and that punch-through mods do nothing (Ignis, Ignis Wraith, read
    // 2026-12-02): every body along the beam, up to its range. The 3 m blast at the beam's end is not counted on its own.
    { weapons: ['Ignis'], attack: /^(?!Incarnon)/, punchThrough: 20, noPunch: true, source: 'Ignis', note: 'innate punch-through of every body along its 20 m beam; punch-through mods do nothing' },
    { weapons: ['Ignis Wraith'], attack: /^(?!Incarnon)/, punchThrough: 27, noPunch: true, source: 'Ignis Wraith', note: 'innate punch-through of every body along its 27 m beam; punch-through mods do nothing' }
  ];
  // The rule for one attack of a weapon, with its scale worked out for the headshot share (0-1), or null.
  function reachRule(weaponName, attackName, headshotShare) {
    const r = REACH_RULES.find(x => x.weapons.includes(weaponName) && x.attack.test(attackName || ''));
    if (!r) return null;
    const hs = Math.max(0, Math.min(1, Number(headshotShare) || 0));
    const scale = r.headshot != null ? r.headshot * hs : r.body != null ? r.body * (1 - hs) : r.scale != null ? r.scale : 1;
    return Object.assign({}, r, { scaleNow: scale });
  }
  // Enemies a chain or ricochet reaches from one enemy: up to count, among those within its range.
  function chainExtra(chain, crowd) {
    const c = Object.assign({}, CROWD_DEFAULT, crowd), size = Math.max(1, Number(c.size) || 1), sp = Math.max(0.5, Number(c.spacing) || 4);
    const near = Math.min(size - 1, Math.PI * chain.range * chain.range / (sp * sp));
    const m = Math.max(0, Math.min(Number(chain.count) || 0, near));
    const keep = chain.keep == null ? 1 : Number(chain.keep), p = chain.chance == null ? 1 : Number(chain.chance);
    // Jumps 1..m keep keep^k of the hit (a fraction of a jump for a fraction of an enemy in reach).
    let sum = 0;
    for (let k = 1; k <= Math.ceil(m); k++) sum += Math.pow(keep, k) * Math.min(1, m - (k - 1));
    return { targets: m * p, factor: sum * p };
  }

  // A build's reach over its attacks: parts [{ name, shotType, falloff, share (of the damage to one target), rule
  // (reachRule) }];
  // o: { crowd, punchThrough, melee: { range, followThrough } | null, area: { radius, falloff } (a melee slam) }.
  // Returns { single, crowd (damage multipliers against one target and the whole group), targets (mean enemies hit),
  // lines: [text] }. A blast (shotType AoE) hits its first target at the centre; a hit with a falloff loses damage at
  // the crowd's distance (both measures).
  // basis (E2, s36): what the reach rests on, for the confidence flags (reachSources): { rules (the REACH_RULES used),
  // blastFromFalloff (a radius read off the falloff's end range), pellets, wideSetting (a width from the setting),
  // crowd (more than one enemy in reach), distance (falloff at the crowd's distance), arc (a melee swing's half circle),
  // slam }.
  function reach(parts, o) {
    const crowd = Object.assign({}, CROWD_DEFAULT, o && o.crowd);
    let single = 0, many = 0, targets = 0;
    const lines = [];
    const basis = { rules: [], blastFromFalloff: false, pellets: false, wideSetting: null, crowd: false, distance: false, arc: false, slam: false };
    for (const p of parts) {
      const share = Number(p.share) || 0;
      if (!(share > 0)) continue;
      const rule = p.rule || null, size = Math.max(1, Number(crowd.size) || 1);
      let h, kind, R = 0, pt = 0, wideNow = 0, pelletsNow = 0;
      if (o.area) { kind = 'area'; h = crowdHits('area', o.area, crowd); }
      else if (o.melee) { kind = 'arc'; h = crowdHits('arc', o.melee, crowd); }
      else if (p.shotType === 'AoE' || (rule && rule.area)) {
        kind = 'area';
        R = (rule && rule.area && rule.area.radius != null ? rule.area.radius : p.falloff ? p.falloff.EndRange : 0) * (Number(o.radiusScale) > 0 ? Number(o.radiusScale) : 1);
        const fo0 = rule && rule.area && 'falloff' in rule.area ? rule.area.falloff : p.falloff;
        // A bigger blast (Stug's Overcharge Blast) keeps the falloff's shape over the new radius.
        const fo = fo0 && Number(o.radiusScale) > 0 && o.radiusScale !== 1 ? Object.assign({}, fo0, { StartRange: (Number(fo0.StartRange) || 0) * o.radiusScale, EndRange: (Number(fo0.EndRange) || 0) * o.radiusScale }) : fo0;
        h = crowdHits('area', { radius: R, falloff: fo }, crowd);
        // Pulled in first (Gammacor): the enemies within the pull, all inside the blast.
        if (rule && rule.pull > R) { const pulled = crowdHits('area', { radius: rule.pull, falloff: null }, crowd); h = { targets: pulled.targets, factor: 1 + (pulled.targets - 1) * discMean(fo, R) }; }
      } else {
        kind = 'line';
        // The attack's own punch-through: the rule's, else the attack row's (corrections.json: Felarx's form), plus mods.
        const innate = rule && rule.punchThrough != null ? rule.punchThrough : Number(p.punchThrough) > 0 ? Number(p.punchThrough) : 0;
        pt = innate + (rule && rule.noPunch ? 0 : Number(o.punchThrough) || 0);
        h = crowdHits('line', { punchThrough: pt }, crowd);
        // Pellets (multishot over a spread): at the crowd's distance the cone covers a disc of d x tan(spread / 2); the
        // pellets that miss the first target land on the enemies inside it. The damage over all stays one shot's (it is
        // counted on the first target already); what changes is how many enemies share it (the one kill per shot and
        // enemy ceiling). Spread: the mean of the wiki's MinSpread and MaxSpread, in degrees (a judgement, s35).
        if (o.pellets && size > 1 && Number(o.pellets.multishot) > 1 && Number(o.pellets.spread) > 0) {
          const d = Math.max(1, Number(crowd.distance) || 12), r = d * Math.tan((Number(o.pellets.spread) / 2) * Math.PI / 180);
          const covered = Math.min(size, Number(o.pellets.multishot), 1 + Math.PI * r * r / (Math.max(0.5, Number(crowd.spacing) || 4) ** 2));
          if (covered > h.targets) { h = { targets: covered, factor: h.factor }; pelletsNow = covered; }
        }
        // A wide beam or projectile also hits the enemies beside the line: 1 + width / spacing across.
        if (rule && 'wide' in rule && size > 1) {
          const width = rule.wide != null ? rule.wide : Number(o.wideWidth) > 0 ? Number(o.wideWidth) : 1;
          const across = Math.min(size, 1 + width / Math.max(0.5, Number(crowd.spacing) || 4));
          h = { targets: Math.min(size, h.targets * across), factor: h.factor * across };
          wideNow = width;
        }
      }
      // What the attack table does not say: several beams, blasts at several places, chains and ricochets (one target
      // never gains from them). Damage over all is held to one full hit per enemy in the crowd.
      if (rule && size > 1) {
        if (rule.beams > 1) { const b = Math.max(1, Math.min(rule.beams, size / Math.max(1, h.targets))); h = { targets: Math.min(size, h.targets * b), factor: h.factor * b }; }
        if (rule.repeat > 1) { const rep = rule.upTo ? rule.repeat / 2 : rule.repeat; h = { targets: Math.min(size, h.targets * rep), factor: h.factor * rep }; }
        if (rule.chain) { const c = chainExtra(rule.chain, crowd); h = { targets: Math.min(size, h.targets * (1 + c.targets)), factor: h.factor * (1 + c.factor) }; }
        h.factor = Math.min(h.factor, size);
      }
      // A perk's extra on this attack (Torid's longer cloud): p.scale.
      const sc = (rule ? rule.scaleNow : 1) * (Number(p.scale) > 0 ? Number(p.scale) : 1);
      const fall = kind === 'line' && p.falloff ? falloffAt(p.falloff, Number(crowd.distance) || 0) : 1;
      single += share * fall * sc; many += share * fall * sc * h.factor; targets += share * h.targets;
      if (rule && !basis.rules.includes(rule)) basis.rules.push(rule);
      if (size > 1) basis.crowd = true;
      if (fall < 1) basis.distance = true;
      if (pelletsNow) basis.pellets = true;
      if (kind === 'arc') basis.arc = true;
      if (o.area) basis.slam = true;
      else if (kind === 'area' && size > 1 && !(rule && rule.area && rule.area.radius != null)) basis.blastFromFalloff = true;
      if (wideNow && rule && rule.wide == null) basis.wideSetting = wideNow;
      if ((crowd.size > 1 && (kind !== 'line' || pt > 0 || rule || pelletsNow)) || fall < 1 || sc !== 1) lines.push((p.name || 'hit') + ': ' + (kind === 'area' ? 'a ' + r2(o.area ? o.area.radius : R) + ' m blast' : kind === 'arc' ? 'a swing of ' + r2(o.melee.range) + ' m, follow-through ' + Math.round((o.melee.followThrough == null ? 1 : o.melee.followThrough) * 100) + '%' : 'punch-through ' + (pt === Infinity ? 'every body' : r2(pt) + ' m') + (wideNow ? ', ' + r2(wideNow) + ' m wide' : '') + (pelletsNow ? ', pellets over ' + r2(pelletsNow) + ' enemies' : '')) +
        ' hits ' + r2(h.targets) + (fall < 1 ? ', ' + Math.round(fall * 100) + '% damage at ' + crowd.distance + ' m' : '') + (sc !== 1 ? ', damage ×' + r2(sc) : '') + (rule ? ' (' + rule.note + '; wiki: ' + rule.source + ')' : ''));
    }
    const tot = parts.reduce((s, p) => s + (Number(p.share) || 0), 0) || 1;
    return { single: single / tot, crowd: many / tot, targets: targets / tot, lines, basis };
  }
  // Weapon power from damage against one target and against the crowd: a geometric blend by the crowd's share (the
  // spokes are scored on a log scale, so the blend is the share-weighted mean of their logs).
  function blendReach(single, crowd, share) {
    const s = Math.max(0, Math.min(1, Number(share) || 0));
    if (!(single > 0)) return 0;
    if (!(crowd > 0) || s === 0) return single;
    return Math.exp((1 - s) * Math.log(single) + s * Math.log(crowd));
  }
  const r2 = x => Math.round(x * 100) / 100;

  // ---- Effects that act on the enemies round the one hit (session s46; the owner's four most fitted mods and arcanes
  // with no maths: Melee Influence, Primary Debilitate, Shivering Contagion, Secondary Irradiate) ----
  // The weapon engine works out one target; these need the crowd (size, spacing), so they are counted here. Each is
  // read from the fitted thing's own text at its rank. items: [{ name, text }]; res: the weapon result (fireRate,
  // multishot, strikeFactor, statusChance, statusWeights, forcedProcs, statusDuration); o: { crowd, single (direct
  // damage a second on one target), capOne (the most one enemy can take a second: its health x attacks a second) }.
  // o.bane: the build's faction bonus on this target (1 without), for Melee Influence.
  // Returns { crowdAdd (damage a second on the other enemies), forced: { type: statuses per shot } (statuses landed
  // on other enemies or added on the target, for the status measures), lines, sources }.
  //   Secondary Irradiate (wiki, read 2026-11-27): a direct hit on an enemy with 10 Radiation stacks deals a share of
  //     the hit to the other enemies within its range (line of sight). Counted for the share of the time the target
  //     holds 10 stacks (Radiation statuses a second x their duration, over 10). The page says the real share differs
  //     from weapon to weapon and that elemental mods count a third less on it: the card's share is taken (a guess).
  //   Melee Influence: an Electricity status has a chance to start it; for its seconds, elemental melee statuses also
  //     land on the enemies within its range. Up for seconds / (seconds + the wait for the next start). Each status it
  //     spreads also deals the hit's own damage of that element (influenceOf below, 2026-12-26), so what Arcane
  //     Thermodynamic adds to the hit's Heat and Cold spreads too.
  //   Shivering Contagion: a Cold status spreads to the other enemies within its range.
  //   Primary Debilitate: with 10 stacks of a combined status on the target, each more of it also lands one of the two
  //     elements it is made of (half each).
  // Statuses spread this way count in the status measures (crowd control, statuses that protect). A status that deals
  // damage carries that damage with it (the owner, 2026-11-27: "If it's a damaging status, then the damage does
  // spread. If it's viral, cold, magnetic, or corrosive then it's not damage being spread"; that is the status's own
  // damage: with Melee Influence the hit's share of the element comes on top, for these four too): Heat, Toxin, Electricity
  // and Gas tick for their seconds (PantheonStatus.dotTick), Blast bursts once (blastBurst). That damage is the
  // engine's own figure before the enemy's armour and resistances, brought to this target by the same share the
  // direct damage keeps (o.single over the direct damage before the target): an estimate. Returned as crowdAdd (on
  // the other enemies) and singleAdd (Debilitate's extra statuses, which land on the target itself).
  const SPREAD_DAMAGING = ['Heat', 'Toxin', 'Electricity', 'Gas', 'Blast'];
  // (normalise, 2026-12-19) From engine/damage.js, the one list.
  const SPREAD_ELEMENTAL = PantheonDamage.ELEMENTAL;
  const COMBINED_OF = PantheonDamage.COMBINED_FROM;
  // (2026-12-26) A build with a Warframe arcane added, at its top rank with its effect up; the build itself when the
  // arcane is missing, does nothing for the weapon, or is already on it (a build started from a saved one keeps its own).
  function withFrameArcane(build, arcane) {
    const own = build.frameArcanes || [];
    if (!arcane || !global.PantheonWeapon.frameArcaneFits(arcane, build.weapon) || own.some(x => x && x.mod && x.mod.name === arcane.name)) return build;
    return Object.assign({}, build, { frameArcanes: own.concat([{ mod: arcane, rank: arcane.levelStats.length - 1, active: true }]) });
  }
  // A build's Warframe arcanes as Hephaestus saves them: two slots.
  function savedFrameArcanes(build) {
    const list = (build.frameArcanes || []).filter(x => x && x.mod).map(x => Object.assign({ id: x.mod.uniqueName, rank: x.rank, active: x.active !== false }, x.residual ? { residual: x.residual } : {}));
    return [list[0] || null, list[1] || null];
  }

  const INFLUENCE_TEXT = /On Melee Electricity Status: (\d+(?:\.\d+)?)% chance for elemental Melee Status Effects to apply to enemies within (\d+(?:\.\d+)?)m for (\d+(?:\.\d+)?)s/;
  const plainText = text => String(text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  // What the fight calculation (PantheonStatus) needs of a weapon result to size one status; factions left out.
  const statusContext = res => ({ baseTotal: Number(res.baseTotal) || 0, damageBonus: Number(res.damageBonus) || 0, faction: 1, elementBonus: res.elementBonus || {}, statusDamage: Number(res.statusDamage) || 0, statusDamageFinal: Number(res.statusDamageFinal) || 0,
    critMult: Number(res.avgCrit) || 1, finalMultiplier: Number(res.finalMultiplier) || 1, dotExtra: Number(res.dotExtra) || 0 });
  // The damage one status of a damaging type deals over its life; 0 for the others.
  function oneStatusDamage(type, ctx, duration) {
    const S = global.PantheonStatus;
    if (!S || !SPREAD_DAMAGING.includes(type) || !(ctx.baseTotal > 0)) return 0;
    return type === 'Blast' ? S.blastBurst(ctx) : S.dotTick(type, ctx) * Math.max(1, Math.round(statusSeconds(type) * duration));
  }
  // (2026-12-26, the owner: Melee Influence must spread what Arcane Thermodynamic adds.) Melee Influence on one weapon
  // result, by the wiki's page (read 2026-12-26): while it is up, each of the ten elemental statuses a melee hit lands
  // also lands on every other enemy in range, and deals them the hit's damage of that element (after rounding, with
  // Condition Overload and critical hits). A hit with no status of an element spreads none of that element. text: the
  // arcane's own at its rank. Returns null for any other text, else { chance, radius, seconds, up (share of the time),
  // types: [{ type, rate (statuses a second on the target), hit (the hit's damage of the type, average critical), status
  // (what the status itself deals over its life) }], perSecond (damage a second to each other enemy, times `up`) }.
  // Before the enemy's weaknesses and armour, and before faction mods (they count twice on the hit's part and three
  // times on the status: see `bane` in spreading). A mode with several attacks: each attack's own damage and statuses.
  function influenceOf(res, text) {
    const m = INFLUENCE_TEXT.exec(plainText(text));
    if (!m || !res) return null;
    const by = {};
    for (const p of res.attacks && res.attacks.length ? res.attacks.map(a => a.result) : [res]) {
      const ctx = statusContext(p), rates = procsPerSecond(p), dur = 1 + (Number(p.statusDuration) || 0);
      for (const type of SPREAD_ELEMENTAL) {
        const rate = rates[type] || 0;
        if (!(rate > 0)) continue;
        const t = by[type] || (by[type] = { type, rate: 0, hit: 0, status: 0 });
        t.rate += rate; t.hit += rate * ((p.perType || {})[type] || 0) * ctx.critMult; t.status += rate * oneStatusDamage(type, ctx, dur);
      }
    }
    const types = Object.values(by).map(t => ({ type: t.type, rate: t.rate, hit: t.hit / t.rate, status: t.status / t.rate })).sort((a, b) => b.rate - a.rate);
    const seconds = Number(m[3]), starts = (by.Electricity ? by.Electricity.rate : 0) * Number(m[1]) / 100;
    const up = starts > 0 ? seconds / (seconds + 1 / starts) : 0;
    return { chance: Number(m[1]) / 100, radius: Number(m[2]), seconds, up, types, perSecond: up * types.reduce((s, t) => s + t.rate * (t.hit + t.status), 0) };
  }

  function spreading(items, res, o) {
    const out = { crowdAdd: 0, singleAdd: 0, forced: {}, lines: [], sources: [] };
    const crowd = Object.assign({}, CROWD_DEFAULT, o && o.crowd), size = Math.max(1, Number(crowd.size) || 1), sp = Math.max(0.5, Number(crowd.spacing) || 4);
    if (!res || !(items || []).length) return out;
    const shots = (Number(res.fireRate) || 0) * (Number(res.multishot) || 1) * (Number(res.strikeFactor) || 1);
    if (!(shots > 0)) return out;
    const procs = procsPerSecond(res), dur = 1 + (Number(res.statusDuration) || 0);
    const others = radius => Math.max(0, Math.min(size - 1, Math.PI * radius * radius / (sp * sp)));
    // The share of the time the target holds `n` stacks of a status: its statuses a second x how long each lasts, over n.
    const holds = (type, n) => Math.max(0, Math.min(1, (procs[type] || 0) * statusSeconds(type) * dur / n));
    const addForced = (type, perSecond) => { if (perSecond > 0) out.forced[type] = (out.forced[type] || 0) + perSecond / shots; };
    // The damage one status of a damaging type deals over its life, against this target (see the note above).
    const sctx = statusContext(res);
    const rawDirect = (Number(res.perShot) || 0) * (Number(res.avgCrit) || 1) * shots;
    const kept = rawDirect > 0 && Number(o && o.single) > 0 ? Math.min(1.5, o.single / rawDirect) : 1;
    const statusDamage = type => oneStatusDamage(type, sctx, dur) * kept;
    const cap = n => (Number.isFinite(o && o.capOne) ? o.capOne * n : Infinity);
    let damageSpread = false;
    const N = '(\\d+(?:\\.\\d+)?)';
    for (const it of items) {
      const t = plainText(it && it.text), name = (it && it.name) || 'A fitted effect';
      let m;
      if ((m = new RegExp('On hitting enemies afflicted by ' + N + ' stacks of Radiation: Deal ' + N + '% of the hit damage to enemies within ' + N + 'm').exec(t))) {
        const up = holds('Radiation', Number(m[1])), n = others(Number(m[3])), share = Number(m[2]) / 100;
        const add = Math.min((Number(o && o.single) || 0) * up * share * n, Number.isFinite(o && o.capOne) ? o.capOne * n : Infinity);
        if (size > 1 && add > 0) {
          out.crowdAdd += add;
          out.lines.push(name + ': ' + Math.round(share * 100) + '% of a hit to ' + r2(n) + ' other enemies within ' + m[3] + ' m, ' + Math.round(up * 100) + '% of the time (the target holding ' + m[1] + ' Radiation stacks)');
          out.sources.push({ kind: 'judgement', what: name + ' at the share its card gives (the wiki: it differs by weapon, and elemental mods count a third less on it)' });
        } else if (size > 1) out.lines.push(name + ': nothing, the build lands no Radiation status');
      } else if ((m = influenceOf(res, t))) {
        const n = others(m.radius), bane = Math.max(1, Number(o && o.bane) || 1);
        if (size > 1 && m.up > 0 && n > 0) {
          let dmg = 0;
          // (`kept` holds the faction bonus once, as the direct damage does; the hit's part takes it twice, a status three times.)
          for (const x of m.types) { const rate = x.rate * m.up * n; addForced(x.type, rate); dmg += rate * kept * bane * (x.hit + x.status * bane); }
          dmg = Math.min(dmg, cap(n));
          out.crowdAdd += dmg;
          if (dmg > 0) out.sources.push({ kind: 'wiki', what: name + ': each elemental status it spreads also deals the hit\'s damage of that element', page: 'Melee Influence' });
          if (dmg > 0 && m.types.some(x => x.status > 0)) damageSpread = true;
          out.lines.push(name + ': up ' + Math.round(m.up * 100) + '% of the time, its elemental statuses also land on ' + r2(n) + ' other enemies within ' + m.radius + ' m' + (dmg > 0 ? ', their damage with them (' + Math.round(dmg).toLocaleString(PantheonFormat.locale()) + ' a second)' : ''));
        } else if (size > 1) out.lines.push(name + ': nothing, the build lands no Electricity status');
      } else if ((m = new RegExp('On Cold Status Effect: ' + N + '% chance to spread that status to other enemies within ' + N + 'm').exec(t))) {
        const n = others(Number(m[2]));
        if (size > 1 && (procs.Cold || 0) > 0 && n > 0) {
          addForced('Cold', procs.Cold * Number(m[1]) / 100 * n);
          out.lines.push(name + ': each Cold status also lands on ' + r2(n) + ' other enemies within ' + m[2] + ' m');
        } else if (size > 1) out.lines.push(name + ': nothing, the build lands no Cold status');
      } else if ((m = new RegExp('If an enemy has ' + N + ' stacks of a combined Status Effect, inflicting the same Status Effect again has a ' + N + '% chance to inflict one of the base').exec(t))) {
        let any = false;
        for (const [c, parts] of Object.entries(COMBINED_OF)) {
          const rate = (procs[c] || 0) * holds(c, Number(m[1])) * Number(m[2]) / 100;
          if (rate > 0) { any = true; for (const e of parts) { addForced(e, rate / parts.length); const d = rate / parts.length * statusDamage(e); if (d > 0) { out.singleAdd += d; damageSpread = true; } } }
        }
        out.lines.push(name + (any ? ': with ' + m[1] + ' stacks of a combined status on the target, each more of it also lands one of its two elements' : ': nothing, the build lands no combined status'));
      }
    }
    if (damageSpread) out.sources.push({ kind: 'judgement', what: 'the damage of spread and added statuses (Heat, Toxin, Electricity, Gas, Blast), taken through the same armour and resistances as the direct hit' });
    return out;
  }

  // How a melee weapon is used (scoring fight.meleeAttack): 'normal' swings; 'heavy': heavy attacks at the combo set,
  // each followed by the normal hits that build the combo back (one heavy every wind-up + rebuild time; the hits in
  // between count too); 'slam': a slam every fight.slamSeconds (default 1 s; the game data has no slam time), hitting
  // round the landing point with the slam's own falloff (half at the edge). res: the weapon result; v: versusTarget on
  // it. Returns { style, factor (damage per second against normal swings), rate (attacks a second, for the one kill
  // per attack ceiling), area (a slam's blast) | null, text }.
  // stance (s35, plan 20 11b item 4): { name, combo: { name, dmg (sum of Dmg x Hits, % of a weapon hit), hits,
  // seconds (at 1.0 attack speed), procs } } from the wiki's stance table, or null for plain swings. A combo runs in
  // seconds / attack speed, so its damage per second in weapon hits is dmg / 100 / seconds x attack speed against the
  // engine's plain swings' attack speed x 1: the combo's factor is dmg / 100 / seconds, its hits hits / seconds.
  // Heavy slams (s35, item 5): 'heavySlam' = one heavy slam every wind-up plus the hits that rebuild the combo, over
  // the heavy slam radius (70% at the edge); slamShare says how much of the damage the slams are (the swings in
  // between keep a swing's reach).
  // Returns also heavyPerSec, heavySlamPerSec (for the Incarnon forms' extra attacks) and hitsFactor (statuses).
  function meleeStyle(res, v, fight, stance) {
    const f = fight || {}, style = f.meleeAttack || 'normal';
    const sc = stance && stance.combo && stance.combo.seconds > 0 && stance.combo.dmg > 0 ? stance.combo : null;
    const dmgFactor = sc ? sc.dmg / 100 / sc.seconds : 1, hitsFactor = sc ? sc.hits / sc.seconds : 1;
    const strike = Number(res && res.strikeFactor) || 1, rate0 = Number(res && res.fireRate) || 0;
    const hitsPerSec = rate0 * (Number(res && res.multishot) || 1) * strike * hitsFactor;
    const comboText = sc ? stance.name + ' ' + sc.name + ' (' + Math.round(dmgFactor * 100) + '% of a hit a second at 1.0 attack speed, ' + r2(sc.seconds) + ' s)' : '';
    const base = { heavyPerSec: 0, heavySlamPerSec: 0, hitsFactor, dmgFactor, stance: sc ? stance.name + ': ' + sc.name : null };
    const heavyCycle = (windUp, combo, comboAfter) => {
      const perTier = (res.meleeExtra && res.meleeExtra.hitsPerTier) || 20;
      const rebuildHits = Math.max(0, combo - comboAfter) * perTier;
      // (2026-12-27) A swing gives as many combo points as its stance multiplier (300% gives 3; WARFRAME Wiki, Melee Combo).
      const pointsPerSec = hitsPerSec / hitsFactor * dmgFactor;
      const rebuild = pointsPerSec > 0 ? rebuildHits / pointsPerSec : 0;
      return { rebuildHits: rebuild * hitsPerSec, rebuild, cycle: windUp + rebuild };
    };
    if (style === 'heavy' && res.heavy && v && v.heavyToHealth > 0 && v.healthDps > 0) {
      const h = res.heavy, windUp = h.windUp > 0 ? h.windUp : 1;
      const { rebuildHits, rebuild, cycle } = heavyCycle(windUp, h.combo, h.comboAfter);
      return Object.assign(base, { style, factor: (v.heavyToHealth + v.healthDps * dmgFactor * rebuild) / cycle / v.healthDps, rate: (1 + hitsPerSec * rebuild) / cycle, area: null, heavyPerSec: 1 / cycle,
        text: 'heavy attacks at combo ×' + h.combo + ', one every ' + r2(cycle) + ' s (' + r2(windUp) + ' s wind-up' + (rebuild > 0 ? ', ' + Math.round(rebuildHits) + ' hits to build the combo back' + (sc ? ' with ' + comboText : '') : '') + ')' });
    }
    if (style === 'heavySlam' && res.slam && res.slam.heavyHit > 0 && res.heavy && res.perShot > 0 && hitsPerSec > 0) {
      const h = res.heavy, windUp = h.windUp > 0 ? h.windUp : 1, R = Number(res.slam.heavyRadius) || Number(res.slam.radius) || 0;
      const { rebuildHits, rebuild, cycle } = heavyCycle(windUp, h.combo, h.comboAfter);
      // In plain swings' damage a second: one heavy slam (its hit against a normal hit) plus the rebuilding swings.
      const perCycle = res.slam.heavyHit / res.perShot + rate0 * strike * dmgFactor * rebuild;
      // slamShare: the slams' part of that damage (the page counts it over the slam's radius, the swings over theirs).
      return Object.assign(base, { style, factor: perCycle / cycle / (rate0 * strike), slamShare: (res.slam.heavyHit / res.perShot) / perCycle, rate: (1 + hitsPerSec * rebuild) / cycle, heavyPerSec: 1 / cycle, heavySlamPerSec: 1 / cycle,
        area: { radius: R, falloff: { StartRange: 0, EndRange: R, Reduction: 1 - (Number(res.slam.heavyEdge) || 0.7) } },
        text: 'heavy slams at combo ×' + h.combo + ', one every ' + r2(cycle) + ' s (' + r2(windUp) + ' s wind-up' + (rebuild > 0 ? ', ' + Math.round(rebuildHits) + ' hits to build the combo back' : '') + '), ×' + r2(res.slam.heavyMultiplier || 0) + ' weapon damage over ' + r2(R) + ' m' });
    }
    if (style === 'slam' && res.slam && res.perShot > 0 && hitsPerSec > 0) {
      const secs = Number(f.slamSeconds) > 0 ? Number(f.slamSeconds) : 1, R = Number(res.slam.radius) || 0;
      return Object.assign(base, { style, factor: (res.slam.hit / res.perShot) / secs / (rate0 * strike), rate: 1 / secs, hitsFactor: 1 / secs / Math.max(1e-9, rate0), dmgFactor: 1, stance: null,
        area: { radius: R, falloff: { StartRange: 0, EndRange: R, Reduction: 1 - (Number(res.slam.edge) || 0.5) } },
        text: 'slams, one every ' + secs + ' s, ×' + r2(res.slam.multiplier) + ' weapon damage over ' + r2(R) + ' m' });
    }
    const missing = style !== 'normal' ? 'normal swings (this weapon has no ' + (style === 'heavy' ? 'heavy attack' : 'slam') + ' figures)' : '';
    return Object.assign(base, { style: 'normal', factor: dmgFactor, rate: rate0 * hitsFactor, area: null, text: [missing, sc ? 'stance combo ' + comboText : ''].filter(Boolean).join('; ') });
  }

  // The best combo of a stance (Neutral, Forward, Block, Forward Block: the ones the wiki times), by damage a second.
  // stanceRow: stances.json's entry. Returns { name, combo } or null.
  const COMBO_BLOCKS = ['Neutral', 'Forward', 'Block', 'Forward Block'];
  function stanceCombo(stanceRow) {
    if (!stanceRow || !stanceRow.combos) return null;
    let best = null;
    for (const b of COMBO_BLOCKS) {
      const c = stanceRow.combos[b];
      if (!c || !(c.seconds > 0) || !(c.dmg > 0)) continue;
      if (!best || c.dmg / c.seconds > best.combo.dmg / best.combo.seconds) best = { name: stanceRow.name, combo: Object.assign({ block: b }, c) };
    }
    return best;
  }
  // The stances a weapon class can take (stances.json; Conclave-only, stanceless and one-weapon stances left out),
  // each with its best combo, best first.
  function stancesFor(stances, weaponClass) {
    return Object.values(stances || {}).filter(s => s && s.class === weaponClass && !s.conclaveOnly && !s.stancelessStance && !s.uniqueToWeapon)
      .map(stanceCombo).filter(Boolean).sort((a, b) => b.combo.dmg / b.combo.seconds - a.combo.dmg / a.combo.seconds);
  }
  // Crowd-control procs a stance combo forces each second (at the weapon's attack speed): Knockdown, Lifted, Ragdoll,
  // Stun and Big Stagger count 1, Knockback and Stagger half (they barely stop an attack).
  const STANCE_CC = { Knockdown: 1, Lifted: 1, Ragdoll: 1, Stun: 1, 'Big Stagger': 1, Knockback: 0.5, Stagger: 0.5, Impair: 0.5, Disarmed: 1 };
  function stanceCcPerSecond(combo, attackSpeed) {
    if (!combo || !(combo.seconds > 0)) return 0;
    const n = Object.entries(combo.procs || {}).reduce((s, [p, k]) => s + (STANCE_CC[p] || 0) * (Number(k) || 0), 0);
    return n * (Number(attackSpeed) || 0) / combo.seconds;
  }

  // ---- Incarnon form uptime from the charge rules (s35, plan 20 11b item 1) ----
  // Guns (weapon-extras.json incarnon { gain, charges, ammoCost }, Module:Weapons/data): each weak-point hit gives
  // `gain` rounds of the form (Angstrum and Torid: any direct hit; the Incarnon page), up to `charges`; the form then
  // fires them at its own fire rate, ammoCost a shot. In a steady fight: time to fill = charges / (gain x hits a
  // second that charge), with the normal attack's reloads; time in form = charges / (form fire rate x ammo cost).
  // gainScale: a perk that cuts the hits needed (Incarnon Catalyst / Efficiency: x1.5 gain).
  // Returns { share, fill, inForm, text } or null when the rule is not known.
  const DIRECT_HIT_CHARGE = ['Angstrum', 'Prisma Angstrum', 'Torid'];
  function incarnonUptime(name, info, normal, form, weakPointShare, gainScale) {
    if (!info || !(info.gain > 0) || !(info.charges > 0) || !normal || !form) return null;
    const direct = DIRECT_HIT_CHARGE.includes(name), hs = Math.max(0, Math.min(1, Number(weakPointShare) || 0));
    const shots = (Number(normal.fireRate) || 0) * (Number(normal.multishot) || 1);
    const magT = normal.magazineShots > 0 && normal.fireRate > 0 ? normal.magazineShots / normal.fireRate : 0;
    const firing = magT > 0 && normal.reload > 0 ? magT / (magT + normal.reload) : 1;
    const hits = shots * (direct ? 1 : hs) * firing;
    const gain = info.gain * (Number(gainScale) > 0 ? Number(gainScale) : 1);
    const needed = Math.ceil(info.charges / gain);
    const by = direct ? 'direct hits' : 'weak-point hits';
    if (!(hits > 0)) return { share: 0, fill: Infinity, inForm: 0, text: 'Incarnon form never charges here: it needs ' + needed + ' ' + by + ' (set a headshot share)' };
    const fill = info.charges / (gain * hits);
    const inForm = info.charges / Math.max(1e-9, (Number(form.fireRate) || 1) * (Number(info.ammoCost) || 1));
    return { share: inForm / (fill + inForm), fill, inForm, text: 'Incarnon form ' + Math.round(100 * inForm / (fill + inForm)) + '% of the time from its charge rule (' + needed + ' ' + by + ' fill it in ' + r2(fill) + ' s; ' + info.charges + ' rounds last ' + r2(inForm) + ' s)' };
  }
  // Melee: the form lasts `seconds` (weapon-extras incarnonSeconds or the page), entered at a combo then a heavy
  // attack. In a steady fight the combo is back up while the form runs, so it is re-entered at once (a heavy's wind-up)
  // unless the heavy-attack style spends the combo below the entry, or the form ends before the combo is rebuilt.
  function meleeUptime(seconds, entryCombo, res, fight, hitsPerSec) {
    if (!(seconds > 0) || !res) return null;
    const f = fight || {}, windUp = res.heavy && res.heavy.windUp > 0 ? res.heavy.windUp : 1;
    const perTier = (res.meleeExtra && res.meleeExtra.hitsPerTier) || 20;
    const need = Math.max(0, (Number(entryCombo) || 6) - 1) * perTier, hps = Math.max(1e-9, Number(hitsPerSec) || 0);
    const style = f.meleeAttack || 'normal', combo = Number(f.comboMultiplier) || 4;
    const extraHits = (style === 'heavy' || style === 'heavySlam') && combo < entryCombo ? need : Math.max(0, need - seconds * hps);
    const gap = windUp + extraHits / hps;
    const share = seconds / (seconds + gap);
    return { share, text: 'Incarnon form ' + Math.round(share * 100) + '% of the time (' + seconds + ' s, re-entered at combo ×' + entryCombo + ' with a heavy attack: ' + r2(gap) + ' s out of it)' };
  }

  // Reloads in the direct-hit damage (s35, item 8): against one target the kill takes its reloads (one every magazine);
  // against a crowd the fight goes on, so the damage a second is the magazine's share of the time.
  function reloadFactors(res, ttk) {
    if (!res || !(res.magazineShots > 0) || !(res.reload > 0) || !(res.fireRate > 0)) return null;
    const magT = res.magazineShots / res.fireRate;
    const crowd = magT / (magT + res.reload);
    const t = Number(ttk) > 0 && isFinite(ttk) ? ttk : null;
    const single = t ? t / (t + Math.max(0, Math.ceil(t / magT - 1e-9) - 1) * res.reload) : crowd;
    return { single, crowd, text: 'reloads counted (' + r2(res.magazineShots) + ' shots in ' + r2(magT) + ' s, ' + r2(res.reload) + ' s reload)' };
  }

  // The melee Incarnon forms' extra attacks (s35, item 3; PantheonIncarnon.MELEE_FORMS hits). Each event's damage is
  // counted as the weapon's own hits are (its mods, damage types and crits): damage x (single-target damage a second
  // per weapon base damage a second). ctx: { totalDamage, perBase (that ratio), hitsPerSec, heavyPerSec,
  // heavySlamPerSec, killsPerSec, crowd }. hits: [{ on: 'hit' | 'heavy' | 'heavySlam' | 'kill', damage (base) | base
  // (x the weapon's base damage), count, radius | line, name }]. Returns { single, crowd (extra damage a second), lines }.
  function formExtras(hits, ctx) {
    let single = 0, many = 0;
    const lines = [];
    const crowd = Object.assign({}, CROWD_DEFAULT, ctx && ctx.crowd), size = Math.max(1, Number(crowd.size) || 1);
    for (const x of hits || []) {
      const per = x.on === 'hit' ? ctx.hitsPerSec : x.on === 'heavy' ? ctx.heavyPerSec : x.on === 'heavySlam' ? ctx.heavySlamPerSec : x.on === 'kill' ? ctx.killsPerSec : 0;
      if (!(per > 0)) continue;
      const dmg = (x.damage != null ? Number(x.damage) : (Number(x.base) || 0) * (Number(ctx.totalDamage) || 0)) * (Number(x.count) || 1);
      const one = per * dmg * (Number(ctx.perBase) || 0);
      if (!(one > 0)) continue;
      const n = size <= 1 ? 1 : x.line ? size : x.radius ? crowdHits('area', { radius: x.radius, falloff: null }, crowd).targets : 1;
      // A kill's field is not on the enemy that died: it counts against the crowd only.
      if (x.on !== 'kill') single += one;
      many += one * n;
      lines.push((x.name || x.on) + ': ' + r2(per) + ' a second' + (n > 1 ? ', ' + r2(n) + ' enemies' : ''));
    }
    return { single, crowd: many, lines };
  }

  // Statuses landed per second, by type: fire rate x multishot x status chance (past 100% a pellet lands more than one:
  // at 240% two, and a third 40% of the time; WARFRAME Wiki, Status Effect; until 2026-12-27 it was cut at one) x the
  // type's share of the status weights (by damage, as the game rolls them), plus statuses forced on every shot.
  function procsPerSecond(res) {
    const out = {};
    if (!res) return out;
    const shots = (Number(res.fireRate) || 0) * (Number(res.multishot) || 1) * (Number(res.strikeFactor) || 1);
    const chance = Math.max(0, Number(res.statusChance) || 0);
    const w = res.statusWeights || {}, total = Object.values(w).reduce((s, v) => s + (v > 0 ? v : 0), 0);
    if (total > 0) for (const [t, v] of Object.entries(w)) if (v > 0) out[t] = shots * chance * v / total;
    for (const [t, n] of Object.entries(res.forcedProcs || {})) out[t] = (out[t] || 0) + shots * (Number(n) || 0);
    // A second hit (Toxic Lash, Xata's Whisper) lands its own status: always, or by the status chance.
    for (const e of res.extraHits || []) if (e.lands !== 'counted') out[e.type] = (out[e.type] || 0) + shots * (e.lands === 'sure' ? 1 : chance);
    return out;
  }

  // How long each status stays on the target (s), from the wiki's Status Effect table (codex 5; the status fight's own
  // table when it is loaded).
  const STATUS_SECONDS = { Slash: 6, Heat: 6, Toxin: 6, Electricity: 6, Gas: 6, Viral: 6, Magnetic: 6, Corrosive: 8, Cold: 6, Puncture: 10, Radiation: 12, Blast: 1.5, Impact: 1 };
  const statusSeconds = t => {
    const R = global.PantheonStatus && global.PantheonStatus.RULES;
    return R && R[t] && R[t].duration ? R[t].duration : STATUS_SECONDS[t] || 6;
  };
  // The status types on the target while this build fires (for Galvanized Aptitude / Savvy / Diffusion and Condition
  // Overload, which add damage for each one): each type counts by the share of time at least one of its statuses is
  // on the target, 1 - e^(-rate x duration) (statuses land at random, so a type applied twice per duration is on about
  // 86% of the time); the statuses a mod applies on critical hits count too, and the types `outside` lists (from
  // your Warframe's abilities and your companion) count fully. Returns { count (expected number of types), types:
  // [{ type, share, from: 'build' | 'outside' }] }.
  function statusTypesOn(res, outside) {
    const rates = procsPerSecond(res);
    const shots = (Number(res && res.fireRate) || 0) * (Number(res && res.multishot) || 1) * (Number(res && res.strikeFactor) || 1);
    for (const p of (res && res.ruleProcs) || []) {
      if (p.stat === 'procOnCrit' && p.type) rates[p.type] = (rates[p.type] || 0) + shots * Math.min(1, Math.max(0, Number(res.critChance) || 0)) * (Number(p.value) || 0);
    }
    const dur = 1 + (Number(res && res.statusDuration) || 0);
    const types = [];
    for (const [t, rate] of Object.entries(rates)) {
      const share = rate > 0 ? 1 - Math.exp(-rate * statusSeconds(t) * dur) : 0;
      if (share > 0.001) types.push({ type: t, share, from: 'build' });
    }
    for (const t of outside || []) {
      const at = types.find(x => x.type === t);
      if (at) { at.share = 1; at.from = 'outside'; } else types.push({ type: t, share: 1, from: 'outside' });
    }
    types.sort((a, b) => b.share - a.share);
    return { count: types.reduce((s, x) => s + x.share, 0), types };
  }

  // The measures a weapon build gives, per spoke: { weaponPower, crowdControl, survival } each { value, how }; the
  // other spokes are null with why. ev: the page's evaluate result ({ dps, result }).
  function weaponMeasures(ev, scoring) {
    const sc = scoring || BASELINE, res = (ev && ev.result) || {};
    const procs = procsPerSecond(res);
    const dur = 1 + (Number(res.statusDuration) || 0);
    // Statuses in the Incarnon form (s35, item 2): the form's own statuses for its share of the time.
    const inc = ev && ev.incarnon && ev.incarnon.form && ev.incarnon.form.result ? ev.incarnon : null;
    const procsF = inc ? procsPerSecond(ev.incarnon.form.result) : null, durF = inc ? 1 + (Number(ev.incarnon.form.result.statusDuration) || 0) : 1;
    const shareF = inc ? Math.max(0, Math.min(1, Number(inc.share) || 0)) : 0;
    // A stance combo's forced knockdowns and the like count as crowd control too (melee, s35).
    const stanceCc = Number(ev && ev.reach && ev.reach.stanceCc) || 0;
    const sum = weights => Object.entries(weights).reduce((s, [t, k]) => s + ((procs[t] || 0) * dur * (1 - shareF) + (procsF ? (procsF[t] || 0) * durF * shareF : 0)) * k, 0);
    const m = {}, on = k => sc.measures[k] && sc.measures[k].on !== false;
    const r2 = x => Math.round(x * 100) / 100;
    const st = ev && ev.statusTypes;
    const stText = st ? '; Galvanized and Condition Overload counted with ' + r2(st.count) + ' status types on the target' + (st.types.length ? ' (' + st.types.map(x => x.type + (x.from === 'outside' ? ' from your Warframe or companion' : ' ' + Math.round(x.share * 100) + '% of the time')).join(', ') + ')' : '') : '';
    const rc = ev && ev.reach;
    const reachText = !rc ? '' : '; ' + Math.round(rc.singleDps).toLocaleString(PantheonFormat.locale()) + ' against one target' + (rc.share > 0 ? ' and ' + Math.round(rc.crowdDps).toLocaleString(PantheonFormat.locale()) + ' against a crowd of ' + rc.size + ' (' + r2(rc.targets) + ' hit on average; blended ' + Math.round(rc.share * 100) + '% crowd)' : '') +
      (rc.style ? '; ' + rc.style : '') + (rc.incarnon ? '; ' + rc.incarnon : '') + (rc.lines && rc.lines.length ? ' [' + rc.lines.join('; ') + ']' : '');
    const caps = sc.caps || {};
    // Where each measure's numbers come from (E2, s36): the evaluation's own sources (ev.sources, from the page) on top
    // of what every measure rests on; judgements are named in the "how" line too.
    const powerSrc = mergeSources([{ kind: 'export', what: 'weapon stats, mods and arcanes' }, { kind: 'wiki', what: 'enemy health, armour, shields and scaling', page: 'Enemy pages (enemies.json)' },
      { kind: 'wiki', what: 'damage type multipliers', page: 'Damage' }], (ev && ev.sources) || []);
    m.weaponPower = on('weaponDamage') ? { value: Math.max(0, Number(ev && ev.dps) || 0), how: 'damage per second against the target, as Hephaestus works it out' + reachText + stText + judgementText(powerSrc), sources: powerSrc,
      reach: rc ? { targets: Number(rc.targets) || 1, singleDps: Number(rc.singleDps) || 0, crowdDps: Number(rc.crowdDps) || 0, share: Number(rc.share) || 0, size: rc.size } : null,
      // (s57) The share of the damage from status effects over time, when the status fight was run (else null): the
      // fourth of the owner's weapon grades.
      statusShare: ev && ev.status && ev.status.statusShare != null ? Number(ev.status.statusShare) : null } : null;
    const statusSrc = [{ kind: 'export', what: 'status chance, fire rate and multishot' }, { kind: 'wiki', what: 'how long each status lasts', page: 'Status Effect' }];
    const ccSrc = mergeSources(statusSrc, [{ kind: 'judgement', what: 'how much each status counts as crowd control (' + Object.entries(sc.ccWeights).map(([t, k]) => t + ' ' + k).join(', ') + ')' }],
      caps.crowdControl > 0 ? [{ kind: 'judgement', what: 'crowd control counted up to ' + caps.crowdControl + ' statuses a second' }] : [],
      stanceCc > 0 ? [{ kind: 'wiki', what: 'the stance combo\'s forced procs', page: 'Module:Stances/data' }, { kind: 'judgement', what: 'stance knockdowns as crowd control (Knockdown, Lifted, Ragdoll, Stun 1; Knockback, Stagger 0.5)' }] : []);
    const svSrc = mergeSources(statusSrc, [{ kind: 'judgement', what: 'how much each status counts for survival (' + Object.entries(sc.survivalWeights).map(([t, k]) => t + ' ' + k).join(', ') + ')' }],
      caps.survival > 0 ? [{ kind: 'judgement', what: 'survival counted up to ' + caps.survival + ' statuses a second' }] : []);
    const capped = (v, k) => (caps[k] > 0 && v > caps[k] ? caps[k] : v);
    const capText = (v, k) => (caps[k] > 0 && v > caps[k] ? r2(v) + ', counted up to ' + caps[k] : r2(v));
    const cc = sum(sc.ccWeights) + stanceCc;
    m.crowdControl = on('ccProcs') ? { value: capped(cc, 'crowdControl'), raw: cc, how: 'crowd-control statuses per second (' + Object.entries(sc.ccWeights).map(([t, k]) => t + (k !== 1 ? ' x' + k : '')).join(', ') + ') x status duration' + (shareF > 0 ? ' (the Incarnon form\'s own for ' + Math.round(shareF * 100) + '% of the time)' : '') + (stanceCc > 0 ? ', plus ' + r2(stanceCc) + ' knockdowns and the like a second from the stance combo' : '') + ': ' + capText(cc, 'crowdControl') + judgementText(ccSrc), sources: ccSrc } : null;
    const sv = sum(sc.survivalWeights);
    m.survival = on('protectProcs') ? { value: capped(sv, 'survival'), raw: sv, how: 'statuses per second that lower enemy damage (' + Object.keys(sc.survivalWeights).join(', ') + ') x status duration: ' + capText(sv, 'survival') + judgementText(svSrc), sources: svSrc } : null;
    for (const s of Object.keys(WEAPON_CANNOT)) m[s] = null;
    return m;
  }

  // A measure to 0-10 against a best: 10 at the best, 10 / doublings less for each halving, 0 at the bottom; past
  // the best stays 10. No measure (0) is 0.
  function score(value, best, doublings) {
    const d = doublings > 0 ? doublings : BASELINE.doublings;
    if (!(value > 0) || !(best > 0)) return 0;
    return Math.max(0, Math.min(10, 10 + (10 / d) * Math.log2(value / best)));
  }
  // Every spoke a build's measures fill, scored against bests { spoke: value }.
  function scores(measures, bests, doublings) {
    const out = {};
    for (const s of SPOKES) out[s] = measures[s] ? score(measures[s].value, bests[s], doublings) : null;
    return out;
  }
  // How well spoke scores fit a profile: the sliders' weighted mean of the spokes that have a score (0-10); the spokes
  // under their floor are listed (a build under a floor is not suggested). Going past a slider is never penalised:
  // the slider is a weight, not a target.
  function fit(spokeScores, profile) {
    let num = 0, den = 0;
    const below = [], unmeasured = [];
    for (const s of SPOKES) {
      const w = Number(profile.sliders[s]) || 0, v = spokeScores[s];
      if (v == null) { if (w > 0) unmeasured.push(s); continue; }
      num += w * v; den += w;
      const f = profile.floors && profile.floors[s];
      if (f != null && f !== '' && v < Number(f)) below.push({ spoke: s, score: v, floor: Number(f) });
    }
    return { fit: den > 0 ? num / den : 0, below, unmeasured, ok: !below.length };
  }

  // The search's own score for one build: the fit against the references it has (refs: { spoke: value }), with a
  // soft penalty for floors not reached, so the beam leans toward builds that will pass them. The spoke scores here are
  // not held to 0-10: a weapon far below the game's best (more than 64 times) would otherwise score 0 whatever it
  // carries, and the search would have nothing to climb on that spoke. Below -10 (nothing at all) it is held.
  function objective(measures, profile, refs, doublings) {
    const d = doublings > 0 ? doublings : BASELINE.doublings;
    const open = {};
    for (const s of SPOKES) {
      const m = measures[s];
      open[s] = !m ? null : m.value > 0 && refs[s] > 0 ? Math.max(-10, 10 + (10 / d) * Math.log2(m.value / refs[s])) : -10;
    }
    const f = fit(open, profile);
    const held = fit(scores(measures, refs, doublings), profile);
    return f.fit - 2 * held.below.reduce((s, b) => s + (b.floor - b.score), 0);
  }

  // Beam search for one weapon.
  // opts: { build (the starting engine build: weapon, empty or anchored slots, modSets, conditions),
  //   mods: [{ mod, rank }] candidates for the 8 slots, exilus: [{ mod, rank }] (utility mods), arcanes: [{ mod, rank }],
  //   anchors: { mods: [uniqueName], exilus: uniqueName, arcane: uniqueName } (held fixed: placed first, never removed),
  //   evaluate(build) -> { dps, result } | null, measure(ev) -> measures (default weaponMeasures with the baseline),
  //   room(build) -> capacity left (negative = does not fit; absent = not checked), conflicts(mods) -> [text] (the game's
  //   exclusions), profile, refs, doublings, objective(measures) -> number (replaces the profile's fit), beam (default 5), keep (default 5),
  //   shortlist (default 60 mods, 8 Exilus, 8 arcanes),
  //   prefer: { mods: [slot index], exilus: true, arcane: true } (slots of the starting build the player prefers not to
  //     change: the search may replace them, at changeCost (default 0.5) off the fit for each one changed; slots of the
  //     starting build not listed here are kept as they are, and empty slots are free),
  //   valences: [{ element, percent }] (a Kuva/Tenet/Coda bonus element to choose: tried at every step, free to change;
  //     absent: the build's own valence, if any, stays),
  //   perkTiers: [[{ id, ... }]] (Incarnon evolution perks, one per tier: free choices like the bonus element; a tier
  //     left empty is one where no perk changes anything counted) }.
  // Returns { results: [{ build, measures, objective, changes: [{ where, from, to }] }], evals, shortlist: [names] }.
  function searchWeapon(opts) {
    const o = opts || {}, beamW = o.beam > 0 ? o.beam : 5, keep = o.keep > 0 ? o.keep : 5;
    const measure = o.measure || (ev => weaponMeasures(ev, BASELINE));
    const conflicts = o.conflicts || (() => []);
    let evals = 0;
    const run = b => { evals++; const ev = o.evaluate(b); return ev ? measure(ev) : null; };
    // The score the search climbs: the profile's fit (default), or the page's own (one spoke's raw value, to find
    // that spoke's best).
    const obj = m => (!m ? -Infinity : o.objective ? o.objective(m) : objective(m, o.profile, o.refs, o.doublings));
    const perkTiers = (o.perkTiers || []).map(t => t.filter(x => x && (!global.PantheonIncarnon || global.PantheonIncarnon.counts(x))));
    const copy = b => Object.assign({}, b, { mods: (b.mods || new Array(8).fill(null)).slice(), exilus: b.exilus || null, arcane: b.arcane || null, valence: b.valence || null,
      perks: perkTiers.length ? (b.perks || []).slice() : b.perks });
    const valences = o.valences || [];
    // A build fits when it is within capacity and the game allows its mods together (no family twice, no exclusions).
    const fits = b => !(o.room && Number(o.room(b)) < 0) && !conflicts([].concat(b.mods, [b.exilus]).filter(Boolean).map(s => s.mod)).length;
    const idOf = s => s && s.mod && (s.mod.uniqueName || s.mod.name);
    const anchors = o.anchors || {};

    // The start: anchored mods placed first.
    let start = copy(o.build);
    const pinned = new Set();
    for (const id of anchors.mods || []) {
      const c = (o.mods || []).find(x => idOf(x) === id) || (o.exilus || []).find(x => idOf(x) === id);
      const at = start.mods.findIndex(x => !x);
      if (c && at >= 0 && !start.mods.some(x => idOf(x) === id)) { start.mods[at] = c; pinned.add(id); }
    }
    if (anchors.exilus) { const c = (o.exilus || []).find(x => idOf(x) === anchors.exilus); if (c) start.exilus = c; }
    if (anchors.arcane) { const c = (o.arcanes || []).find(x => idOf(x) === anchors.arcane); if (c) start.arcane = c; }
    // Slots the player prefers not to change: what they hold at the start, and what changing them costs.
    const prefer = o.prefer || {}, changeCost = o.changeCost >= 0 ? o.changeCost : 0.5;
    const orig = { mods: start.mods.slice(), exilus: start.exilus, arcane: start.arcane };
    const changes = b => {
      const out = [];
      for (const i of prefer.mods || []) if (idOf(b.mods[i]) !== idOf(orig.mods[i])) out.push({ where: 'slot ' + (i + 1), from: orig.mods[i], to: b.mods[i] });
      if (prefer.exilus && idOf(b.exilus) !== idOf(orig.exilus)) out.push({ where: 'Exilus', from: orig.exilus, to: b.exilus });
      if (prefer.arcane && idOf(b.arcane) !== idOf(orig.arcane)) out.push({ where: 'arcane', from: orig.arcane, to: b.arcane });
      return out;
    };
    const scoreOf = (m, b) => obj(m) - changeCost * changes(b).length;
    const baseM = run(start), baseObj = scoreOf(baseM, start);

    // Candidates in order of what each adds on its own, best first. Those that add nothing alone stay in (after the
    // others): an enabler such as a status chance mod adds only beside an element mod. The list is cut at `shortlist`.
    const lone = (list, put, noRoom) => (list || []).map(c => {
      // A starting build with no empty slot: the candidates keep their order (they are tried as replacements).
      if (noRoom) return { c, gain: 0 };
      let b = copy(start); put(b, c);
      // No room to add it (capacity): tried instead in the first slot the player prefers not to change.
      if (!fits(b) && put.swap && (prefer.mods || []).length) { b = copy(start); b.mods[prefer.mods[0]] = c; }
      if (!fits(b)) return null;
      const m = run(b);
      return m ? { c, gain: obj(m) - baseObj } : null;
    }).filter(x => x && x.gain > -1e-9).sort((a, b) => b.gain - a.gain);
    const n = o.shortlist > 0 ? o.shortlist : 60;
    const addMod = (b, c) => { b.mods[b.mods.findIndex(x => !x)] = c; };
    addMod.swap = true;
    const modList = lone((o.mods || []).filter(c => !start.mods.some(x => idOf(x) === idOf(c))), addMod, !start.mods.some(x => !x)).slice(0, n).map(x => x.c);
    const exList = start.exilus && !prefer.exilus ? [] : lone(o.exilus, (b, c) => { b.exilus = c; }).slice(0, 8).map(x => x.c);
    const arcList = start.arcane && !prefer.arcane ? [] : lone(o.arcanes, (b, c) => { b.arcane = c; }).slice(0, 8).map(x => x.c);

    // Beam: each step adds one thing to every build in the beam; the best beamW different builds go on.
    const keyOf = b => [b.mods.map(idOf).filter(Boolean).sort().join(','), idOf(b.exilus) || '', idOf(b.arcane) || '', b.valence && b.valence.element ? 'bonus:' + b.valence.element : '', (b.perks || []).filter(Boolean).map(x => x.id).join(',')].join('|');
    const beam0 = { build: start, measures: baseM, objective: baseObj };
    let beam = [beam0];
    const seen = new Map([[keyOf(start), beam[0]]]);
    // Ten slots to fill, plus a bonus element (and a swap or two) to choose.
    for (let step = 0; step < 10 + (valences.length ? 3 : 0) + perkTiers.length + (perkTiers.length ? 1 : 0); step++) {
      const next = [];
      for (const node of beam) {
        const b = node.build;
        const tries = [];
        const free = b.mods.findIndex(x => !x);
        if (free >= 0) for (const c of modList) if (!b.mods.some(x => idOf(x) === idOf(c))) tries.push(t => { t.mods[free] = c; });
        if (!b.exilus) for (const c of exList) tries.push(t => { t.exilus = c; });
        if (!b.arcane) for (const c of arcList) tries.push(t => { t.arcane = c; });
        // The bonus element is a choice, not a slot: any other element may be tried at every step, at no cost.
        for (const v of valences) if (!b.valence || b.valence.element !== v.element) tries.push(t => { t.valence = v; });
        // So are the Incarnon perks: any other choice of a tier, at every step.
        perkTiers.forEach((choices, ti) => { for (const c of choices) if (!(b.perks && b.perks[ti] && b.perks[ti].id === c.id)) tries.push(t => { t.perks = (t.perks || []).slice(); t.perks[ti] = c; }); });
        // A slot the player prefers to keep may be swapped once (it costs changeCost).
        for (const i of prefer.mods || []) if (idOf(b.mods[i]) === idOf(orig.mods[i])) for (const c of modList) if (!b.mods.some(x => idOf(x) === idOf(c))) tries.push(t => { t.mods[i] = c; });
        if (prefer.exilus && b.exilus && idOf(b.exilus) === idOf(orig.exilus)) for (const c of exList) if (idOf(c) !== idOf(b.exilus)) tries.push(t => { t.exilus = c; });
        if (prefer.arcane && b.arcane && idOf(b.arcane) === idOf(orig.arcane)) for (const c of arcList) if (idOf(c) !== idOf(b.arcane)) tries.push(t => { t.arcane = c; });
        for (const put of tries) {
          const t = copy(b); put(t);
          const k = keyOf(t);
          if (seen.has(k)) continue;
          if (!fits(t)) { seen.set(k, null); continue; }
          const m = run(t);
          const node2 = { build: t, measures: m, objective: scoreOf(m, t) };
          node2.improved = node2.objective > node.objective + 1e-9;
          seen.set(k, node2);
          if (node2.objective > node.objective + 1e-9) next.push(node2);
        }
      }
      if (!next.length) break;
      next.sort((a, b) => b.objective - a.objective);
      beam = next.slice(0, beamW);
    }
    const idsOf = b => new Set(keyOf(b).split(/[|,]/).filter(Boolean));
    // Best first; on a tie, the build with fewer things (a slot that adds nothing is left empty, for the player to fill).
    // Only builds whose last addition raised the score (a slot filled with something that adds nothing is no result).
    const all = [...seen.values()].filter(x => x && (x.improved || x === beam0)).sort((a, b) => b.objective - a.objective || idsOf(a.build).size - idsOf(b.build).size);
    // The best few that differ: a build inside a better one (one thing fewer), or one with a thing more that adds
    // nothing, is left out.
    const results = [];
    for (const r of all) {
      if (results.length >= keep) break;
      const ids = idsOf(r.build);
      if (results.some(x => { const xi = idsOf(x.build); return [...ids].every(i => xi.has(i)) || ([...xi].every(i => ids.has(i)) && r.objective <= x.objective + 1e-9); })) continue;
      r.changes = changes(r.build);
      results.push(r);
    }
    return { results, evals, shortlist: modList.map(c => c.mod.name), pinned: [...pinned] };
  }

  // One spoke's raw value, for searching that spoke's best on its own (what 10 means for it).
  function spokeObjective(spoke) { return m => (m && m[spoke] ? m[spoke].value : 0); }

  // The best of each spoke over a list of measures: { spoke: value }.
  function bests(list) {
    const out = {};
    for (const m of list) for (const s of SPOKES) if (m && m[s] && m[s].value > (out[s] || 0)) out[s] = m[s].value;
    return out;
  }

  // One build's two scores and fits: against the game's bests and the account's ({ game, account } bests).
  function rate(measures, bestsBoth, profile, doublings) {
    const game = scores(measures, bestsBoth.game || {}, doublings), acc = scores(measures, bestsBoth.account || {}, doublings);
    return { game, account: acc, fitGame: fit(game, profile), fitAccount: fit(acc, profile) };
  }

  // What a suggestion needs that the account lacks: mods and arcanes not owned, or owned at a lower rank.
  // ownedRank(uniqueName) -> highest rank owned, or null when not owned.
  function missing(build, ownedRank) {
    const out = [];
    const check = (s, where) => {
      if (!s || !s.mod) return;
      const have = ownedRank(s.mod.uniqueName);
      if (have == null) out.push({ where, mod: s.mod, rank: s.rank, have: null });
      else if (have < s.rank) out.push({ where, mod: s.mod, rank: s.rank, have });
    };
    (build.mods || []).forEach((s, i) => check(s, 'slot ' + (i + 1)));
    check(build.exilus, 'Exilus');
    check(build.arcane, 'arcane');
    return out;
  }

  // ---- Trust and choice (plan 20 section 11c, s36): sensitivity (E1), confidence flags (E2), variety (F1) ----

  // E2. Where a number comes from: 'export' (DE's public export), 'wiki' (a wiki table or module, with its page),
  // 'rule' (a hand rule read from a wiki page: REACH_RULES, the Incarnon perk tables, corrections.json) or 'judgement'
  // (Pantheon's or the player's choice where no page gives the number). Each source: { kind, what, page }.
  const SOURCE_KINDS = ['export', 'wiki', 'rule', 'judgement'];
  const SOURCE_LABEL = { export: 'DE\'s export', wiki: 'the wiki', rule: 'hand rules read from a page', judgement: 'judgement' };
  // Lists of sources put together, the same one (kind and what) once, in the order export, wiki, rule, judgement.
  function mergeSources(...lists) {
    const seen = new Set(), out = [];
    for (const list of lists) for (const s of list || []) {
      if (!s || !SOURCE_KINDS.includes(s.kind) || !s.what) continue;
      const k = s.kind + '|' + s.what;
      if (seen.has(k)) continue;
      seen.add(k); out.push({ kind: s.kind, what: String(s.what), page: s.page ? String(s.page) : '' });
    }
    return out.sort((a, b) => SOURCE_KINDS.indexOf(a.kind) - SOURCE_KINDS.indexOf(b.kind));
  }
  // The judgements among sources, for the end of a "how" line ('' when there are none).
  function judgementText(sources) {
    const j = (sources || []).filter(s => s.kind === 'judgement').map(s => s.what);
    return j.length ? ' [⚑ judgement: ' + j.join('; ') + ']' : '';
  }
  // Sources grouped by kind: { export: [...], wiki: [...], rule: [...], judgement: [...] } (each { what, page }).
  function sourcesByKind(sources) {
    const out = { export: [], wiki: [], rule: [], judgement: [] };
    for (const s of mergeSources(sources)) out[s.kind].push(s);
    return out;
  }
  // What a reach result (reach().basis) rests on, as sources. ctx: { crowd, wideWidth }.
  function reachSources(basis, ctx) {
    const b = basis || {}, c = (ctx && ctx.crowd) || CROWD_DEFAULT, out = [];
    if (b.crowd && Number(c.share) > 0) out.push({ kind: 'judgement', what: 'the crowd: ' + c.size + ' enemies ' + c.spacing + ' m apart, ' + Math.round(Number(c.share) * 100) + '% of the fight (spread evenly)' });
    if (b.distance) out.push({ kind: 'wiki', what: 'damage falloff', page: 'Module:Weapons/data' }, { kind: 'judgement', what: 'you fight ' + c.distance + ' m away' });
    for (const r of b.rules || []) {
      out.push({ kind: 'rule', what: (r.weapons && r.weapons[0] ? r.weapons[0] + ': ' : '') + r.note, page: r.source });
      if (r.guess) out.push({ kind: 'judgement', what: r.guess + ' (the page does not say)' });
    }
    if (b.blastFromFalloff) out.push({ kind: 'judgement', what: 'a blast\'s radius taken as its falloff\'s end range' });
    if (b.pellets) out.push({ kind: 'wiki', what: 'pellet spread', page: 'Module:Weapons/data' }, { kind: 'judgement', what: 'the pellet cone is the mean of the wiki\'s smallest and largest spread' });
    if (b.wideSetting != null) out.push({ kind: 'judgement', what: 'wide beams and projectiles ' + b.wideSetting + ' m across (your setting; the pages give no width)' });
    if (b.arc) out.push({ kind: 'judgement', what: 'a swing reaches the enemies in half a circle of its range' });
    if (b.slam) out.push({ kind: 'judgement', what: 'a slam hits everyone round where you land' });
    return out;
  }
  // An Incarnon perk counted on a build, as sources: its page (a rule), and its caveat or averaging as a judgement.
  function perkSources(perk) {
    if (!perk) return [];
    const out = [{ kind: 'rule', what: 'Incarnon evolution ' + perk.name, page: perk.source || '' }];
    if (perk.note) out.push({ kind: 'judgement', what: perk.name + ': ' + perk.note });
    if (perk.derive) out.push({ kind: 'judgement', what: perk.name + ': averaged over the fight (one figure per attack)' });
    return out;
  }

  // E1. The guessed settings (11c's table) each suggestion is re-scored with, moved to half and to double. where: the
  // profile's crowd, scoring.fight or scoring.caps. applies(c): c { melee, crowd, fight, scoring }. min / max hold a
  // moved value inside what the page allows; int rounds it; pct shows it as a percent.
  const groupFight = c => Number(c.crowd.size) > 1 && Number(c.crowd.share) > 0;
  const GUESSES = [
    { id: 'crowd.size', where: 'crowd', key: 'size', plain: ['if groups are smaller', 'if groups are bigger'], label: 'enemies in reach', min: 1, max: 50, int: true, applies: groupFight },
    { id: 'crowd.spacing', where: 'crowd', key: 'spacing', plain: ['if enemies stand closer together', 'if enemies are more spread out'], label: 'metres between enemies', unit: ' m', min: 0.5, max: 20, applies: groupFight },
    { id: 'crowd.share', where: 'crowd', key: 'share', plain: ['if you fight fewer groups', 'if you fight more groups'], label: 'share of the fight against groups', pct: true, min: 0, max: 1, applies: groupFight },
    { id: 'crowd.distance', where: 'crowd', key: 'distance', plain: ['if you fight up close', 'if you fight from further away'], label: 'engagement distance', unit: ' m', min: 1, max: 100, applies: c => !c.melee },
    { id: 'fight.wideWidth', where: 'fight', key: 'wideWidth', plain: ['if wide beams are narrower than estimated', 'if wide beams are wider than estimated'], label: 'width of wide beams', unit: ' m', min: 0.1, max: 10, applies: c => !c.melee && groupFight(c) },
    { id: 'fight.weakPointShare', where: 'fight', key: 'weakPointShare', plain: ['if you land fewer headshots', 'if you land more headshots'], label: 'headshot share', unit: '%', min: 0, max: 100, int: true, applies: c => !c.melee },
    { id: 'fight.comboMultiplier', where: 'fight', key: 'comboMultiplier', plain: ['with a lower combo', 'with a higher combo'], label: 'combo multiplier', prefix: '×', min: 1, max: 12, int: true, applies: c => c.melee },
    { id: 'fight.slamSeconds', where: 'fight', key: 'slamSeconds', plain: ['if you slam more often', 'if you slam less often'], label: 'seconds per slam', unit: ' s', min: 0.3, max: 5, applies: c => c.melee && c.fight.meleeAttack === 'slam' },
    { id: 'fight.incarnonShare', where: 'fight', key: 'incarnonShare', plain: ['with less time in Incarnon form', 'with more time in Incarnon form'], label: 'time in the Incarnon form', pct: true, min: 0, max: 1, applies: c => c.fight.incarnonFrom === 'set' },
    { id: 'caps.crowdControl', where: 'caps', key: 'crowdControl', plain: ['if a little crowd control is enough', 'if you want a lot of crowd control'], label: 'crowd-control ceiling', unit: ' a second', min: 1, max: 200,
      applies: c => !(c.scoring.measures && c.scoring.measures.ccProcs && c.scoring.measures.ccProcs.on === false) && Number(c.profileWeight.crowdControl) > 0 }
  ];
  const guessValue = (g, v) => (g.prefix || '') + (g.pct ? Math.round(v * 100) + '%' : String(Math.round(v * 100) / 100) + (g.unit || ''));
  // The variants to re-score with: [{ id, label, dir: 'half' | 'double', from, to, text, profile, scoring }] (each a
  // copy of the profile and scoring with one setting moved), and skipped: [text] (settings at 0, which halving and
  // doubling leave at 0). ctx: { melee }.
  function sensitivityVariants(profile, scoring, ctx) {
    const sc = scoring || BASELINE, crowd = crowdOf(profile), fight = Object.assign({}, BASELINE.fight, sc.fight);
    const c = { melee: !!(ctx && ctx.melee), crowd, fight, scoring: sc, profileWeight: (profile && profile.sliders) || {} };
    const variants = [], skipped = [];
    for (const g of GUESSES) {
      if (!g.applies(c)) continue;
      const v0 = Number(g.where === 'crowd' ? crowd[g.key] : g.where === 'fight' ? fight[g.key] : (sc.caps || {})[g.key]);
      if (!(v0 > 0)) { skipped.push(g.label + ' ' + guessValue(g, 0)); continue; }
      for (const [dir, k] of [['half', 0.5], ['double', 2]]) {
        let v = Math.max(g.min, Math.min(g.max, v0 * k));
        if (g.int) v = Math.round(v);
        if (Math.abs(v - v0) < 1e-9) continue;
        const p2 = clone(profile || profileFrom(null)), s2 = clone(sc);
        if (g.where === 'crowd') p2.crowd = Object.assign({}, crowd, { [g.key]: v });
        else if (g.where === 'fight') s2.fight = Object.assign({}, fight, { [g.key]: v });
        else s2.caps = Object.assign({}, s2.caps, { [g.key]: v });
        variants.push({ id: g.id, label: g.label, dir, from: v0, to: v, text: g.label + ' ' + guessValue(g, v0) + ' → ' + guessValue(g, v), plain: g.plain ? g.plain[dir === 'half' ? 0 : 1] : '', profile: p2, scoring: s2 });
      }
    }
    return { variants, skipped };
  }
  // The shown order of a list of { ok, fit }: indices best first, those that pass their floors first; fits within
  // TIE of each other keep the order given (a swap of near-equals is no flip).
  const TIE = 0.05;
  function rankOrder(list) {
    return list.map((x, i) => i).sort((a, b) => ((list[b].ok ? 1 : 0) - (list[a].ok ? 1 : 0)) || (Math.abs(list[b].fit - list[a].fit) > TIE ? list[b].fit - list[a].fit : 0) || a - b);
  }
  // Whether the order of the top suggestions holds when each guess moves. base: [{ ok, fit }] in the shown order (best
  // first); variants: [{ id, text, dir, fits: [{ ok, fit }] (the same suggestions, same order) }]. Returns { steady
  // (no card moves under any variant), cards: [{ steady, flips: [{ id, text, dir, from (rank, 1 = first), to }] }] }.
  function sensitivity(base, variants) {
    const n = (base || []).length;
    const start = rankOrder(base || []), pos0 = new Array(n);
    start.forEach((i, at) => { pos0[i] = at; });
    const cards = (base || []).map(() => ({ steady: true, flips: [] }));
    for (const v of variants || []) {
      if (!v || !Array.isArray(v.fits) || v.fits.length !== n) continue;
      const order = rankOrder(v.fits);
      order.forEach((i, at) => {
        if (at !== pos0[i]) { cards[i].steady = false; cards[i].flips.push({ id: v.id, text: v.text, plain: v.plain || '', dir: v.dir, from: pos0[i] + 1, to: at + 1 }); }
      });
    }
    return { steady: cards.every(c => c.steady), cards };
  }

  // Plain words (owner, s36: "users don't understand the complex language"; docs/developer/writing-guide.md): a card's
  // one-line answer in game words. r: { game (spoke scores against the game's best), measures, forma }. Returns
  // [text], e.g. ['Strong damage', 'Hits crowds (about 3 enemies)', 'Some crowd control', 'Needs 2 Forma'].
  function plainVerdict(r) {
    const out = [], sc = (r && r.game) || {}, m = (r && r.measures) || {};
    const wp = sc.weaponPower;
    if (wp != null) out.push(wp >= 8.5 ? 'Top damage' : wp >= 6.5 ? 'Strong damage' : wp >= 4 ? 'Fair damage' : 'Low damage');
    const rc = m.weaponPower && m.weaponPower.reach;
    if (rc && rc.share > 0) {
      const t = Number(rc.targets) || 1;
      out.push(t >= 2.5 ? 'Hits crowds (about ' + Math.round(t) + ' enemies)' : t >= 1.5 ? 'Hits a few enemies at once' : 'One enemy at a time');
    }
    const cc = sc.crowdControl;
    if (cc != null && cc >= 4) out.push(cc >= 7 ? 'Lots of crowd control' : 'Some crowd control');
    const f = Number(r && r.forma) || 0;
    out.push(f > 0 ? 'Needs up to ' + f + ' Forma' : 'No Forma needed');
    return out;
  }

  // F1. Variety: at most perWeapon builds of a weapon in the top list, and a build that differs from one shown by one
  // thing (a mod swapped, added or re-ranked; the Exilus, the arcane, the bonus element or a perk) folded under it.
  // list: [{ weapon, build }] best first. Returns [{ ...entry, folded: [{ entry, diff: { out: [names], in: [names] },
  // why: 'near' | 'more' }] }] (the shown ones, best first, at most top; folded entries keep their own order).
  function buildParts(b) {
    const name = s => (s && s.mod ? s.mod.name || s.mod.uniqueName || '?' : null);
    const id = s => (s && s.mod ? (s.mod.uniqueName || s.mod.name) + '@' + s.rank : null);
    const out = new Map();
    for (const s of (b && b.mods) || []) if (id(s)) out.set(id(s), name(s) + (s.rank != null ? ' (' + s.rank + ')' : ''));
    if (b && id(b.exilus)) out.set('ex:' + id(b.exilus), 'Exilus ' + name(b.exilus));
    if (b && id(b.arcane)) out.set('arc:' + id(b.arcane), 'arcane ' + name(b.arcane));
    if (b && b.valence && b.valence.element) out.set('val:' + b.valence.element + '@' + b.valence.percent, 'bonus ' + b.valence.element);
    ((b && b.perks) || []).forEach((p, i) => { if (p) out.set('perk:' + i + ':' + p.id, p.name || p.id); });
    return out;
  }
  function buildDiff(a, b) {
    const pa = buildParts(a), pb = buildParts(b);
    return { out: [...pa.keys()].filter(k => !pb.has(k)).map(k => pa.get(k)), in: [...pb.keys()].filter(k => !pa.has(k)).map(k => pb.get(k)) };
  }
  function foldVariety(list, opts) {
    const o = opts || {}, perWeapon = o.perWeapon > 0 ? o.perWeapon : 2, top = o.top > 0 ? o.top : 8;
    const shown = [];
    const wid = e => (e.weapon && (e.weapon.uniqueName || e.weapon.name)) || '';
    for (const e of list || []) {
      const same = shown.filter(s => wid(s) === wid(e));
      const near = same.map(s => ({ s, d: buildDiff(s.build, e.build) })).find(x => x.d.out.length <= 1 && x.d.in.length <= 1);
      if (near) { near.s.folded.push({ entry: e, diff: near.d, why: 'near' }); continue; }
      if (same.length >= perWeapon) { same[0].folded.push({ entry: e, diff: buildDiff(same[0].build, e.build), why: 'more' }); continue; }
      if (shown.length >= top) continue;
      shown.push(Object.assign(e, { folded: [] }));
    }
    return shown;
  }

  const api = { SPOKES, SPOKE_LABEL, SOURCE_KINDS, SOURCE_LABEL, mergeSources, judgementText, sourcesByKind, reachSources, perkSources, GUESSES, sensitivityVariants, rankOrder, sensitivity, buildDiff, foldVariety, plainVerdict, PRESETS, BASELINE, WEAPON_CANNOT, VALENCE_ELEMENTS, VALENCE_MAX, CROWD_DEFAULT, crowdOf, falloffAt, discMean, crowdHits, reach, REACH_RULES, reachRule, chainExtra, blendReach, meleeStyle,
    spreading, influenceOf, withFrameArcane, savedFrameArcanes, stanceCombo, stancesFor, stanceCcPerSecond, STANCE_CC, incarnonUptime, meleeUptime, DIRECT_HIT_CHARGE, reloadFactors, formExtras, takesValence, valenceChoices, valenceFuse, valencePlan, valenceCopySource, forWarframes, masteryAllows, baseline, profileFrom, procsPerSecond, weaponMeasures, score, scores, fit, objective, spokeObjective, searchWeapon, bests, rate, missing, statusTypesOn, STATUS_SECONDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonPlanner = api;
})(typeof window !== 'undefined' ? window : globalThis);
