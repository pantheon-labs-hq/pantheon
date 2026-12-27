// Pantheon engine: Deep and Temporal Archimedea (s58, plan 39), for Kairos's Archimedea screen (app/js/archimedea.js).
// Pure functions.
// Sources: the world state's Conquests (the helper's world view: archimedea [{ kind CT_LAB | CT_HEX, from, to,
// missions: [{ faction, type, normal: { deviation, risks }, elite: { deviation, risks } }], variables }]) and the game's
// own screens, seen 2026-12-08 (pantheon-notes/design/archimedea-in-game.md). The world state gives codes only; the
// names and descriptions below are the game's tooltips, matched to the codes in order on the same week, so they are
// certain. A code not listed is shown in its own words with [?]: never guess by a code's words (FortifiedFoes is the
// game's "Sealed Armor", and Deflectors is its "Fortified Foes").
'use strict';

(function (global) {
  const KINDS = {
    CT_LAB: { id: 'deep', title: 'Deep Archimedea', place: 'the Necraloid, Sanctum Anatomica', levels: { elite: '375 - 400' } },
    CT_HEX: { id: 'temporal', title: 'Temporal Archimedea', place: 'Kaya Velasco, Höllvania Central Mall', levels: { normal: '350 - 375', elite: '475 - 500' } }
  };
  // A mission's mode by the Archimedea it is in: [the game's name, the glyph app/js/archimedea.js shows
  // (app/img/archimedea/glyph-<name>.png), or null when no picture of the game's glyph has been seen]. The first three
  // of each were seen in the game; Survival, Alchemy and Disruption (Deep) and Exterminate (Temporal) are the other
  // modes the WARFRAME Wiki lists for each, with their glyphs from its screenshots (s58); Temporal's Assassination has
  // no glyph yet. (Temporal's Survival is the game's "Hell-Scrub: Scaldra" this week; the faction part may change.)
  const MODES = {
    CT_LAB: { MT_DEFENSE: ['Mirror Defense', 'mask'], MT_EXTERMINATION: ['Exterminate', 'star'], MT_ASSASSINATION: ['Assassination', 'ring'],
      MT_SURVIVAL: ['Survival', 'survival'], MT_ALCHEMY: ['Alchemy', 'alchemy'], MT_ARTIFACT: ['Disruption', 'disruption'] },
    CT_HEX: { MT_ENDLESS_CAPTURE: ['Legacyte Harvest', 'cat'], MT_SURVIVAL: ['Hell-Scrub: Scaldra', 'scrub'], MT_DEFENSE: ['Defense', 'tower'],
      MT_EXTERMINATION: ['Exterminate', 'exterminate-hex'], MT_ASSASSINATION: ['Assassination', null] }
  };
  // Deviations and risk variables: code -> [the game's name, its description].
  const CONDITIONS = {
    LostInTranslation: ['Glyph Inflation', 'The security system requires twice as many Vosphene Glyphs to activate.'],
    AntiMaterialWeapons: ['Commanding Culverins', 'Rogue Culverins equip weapons that deal 5x Damage to Overguard and Necramechs.'],
    Voidburst: ['Postmortal Surges', 'Slain enemies burst with Void energy.'],
    FortifiedFoes: ['Sealed Armor', 'Enemies take 90% less damage from non-weak point hits.'],
    Quicksand: ['Entanglement', 'Allies within 4m of slain enemies endure reduced Movement Speed and Parkour Velocity.'],
    ExplosiveCrawlers: ['Explosive Potential', 'Rupturing Fragments replace Shuffling Fragments.'],
    Reinforcements: ['Coordinated Front', 'Eximus units support The Fragmented Tide and its final form.'],
    Deflectors: ['Fortified Foes', 'Guardian Eximus units may be encountered, including Guardian Eximus Necramechs.'],
    VoidAberration: ['Vampyric Liminus', 'Slow moving, immortal, Duviri Liminus drain health and energy from allies who get too close.'],
    HighScalingLegacyte: ['Growth Hormones', 'Legacytes are more powerful with each generation but take longer to escape.'],
    FactionSwarm_Techrot: ['Techrot Speed Run', 'All enemies are replaced with Techrot and move much faster.'],
    GestatingTumors: ['Sporogenesis', 'Techrot Tumors appear near Hell-Scrubbers, increasing the rate of life support decay with each active tumor.'],
    ArcadeAutomata: ['Arcade Automata', 'Enemy guns launch large, slow moving orbs instead of their usual ordnance.'],
    ArtilleryBeacons: ['Artillery Beacons', 'When killed, Scaldra troops drop artillery beacons that summon bombardments.'],
    ExplosiveEnergy: ['Miasmite Mash', 'Enemies drop Miasmites upon death that immediately rush Flare.'],
    FactionSwarm_Scaldra: ['Scaldra Speed Run', 'All enemies are replaced with Scaldra and move much faster.'],
    BalloonFest: ['Balloonfest', 'Scaldra Harbingers are more numerous and attack and move more quickly.'],
    // (2026-12-23) Five more, named by the game's own screen (the owner's screenshot of an Elite Deep Archimedea), matched
    // to the log's codes by position, as the four already above that it also shows line up; the descriptions from the
    // WARFRAME Wiki, https://wiki.warframe.com/w/Deep_Archimedea (and Archimedea_(Mission), the same words), read
    // 2026-12-23 [V].
    StickyFingers: ['Engorged Gruzzlings', 'All Gruzzlings are Eximus.'],
    HostileSecurity: ['Eroding Senses', 'The Auricle and Vitreum take damage over time, collecting the required Vosphene Glyphs will halt the degradation and partially heal them.'],
    GrowingIncursion: ['Fissure Cascade', 'Fissures rip into the mission, causing the Enemy Level to go up by 1 every 10s. Destroy them to stop the level from increasing further.'],
    PointBlank: ['Myopic Munitions', 'Enemies will only take damage if a player is within 15m of them.'],
    EMPBlackHole: ['Alluring Arcocanids', 'As Rogue Arcocanids charge attacks, they pull Warframes toward them.'],
    // (2026-12-26) By its code alone: the same words, in the wiki's list for Deep Archimedea.
    HeavyWarfare: ['Heavy Warfare', '']
  };
  // Personal Modifiers (the Conquest's Variables): code -> [name, description].
  const MODIFIERS = {
    DecayingFlesh: ['Permanent Injury', 'Max health reduced each time health damage is taken'],
    Undersupplied: ['Undersupplied', 'Max ammo on all weapons reduced by 75%'],
    Knifestep: ['Knifestep Syndrome', 'Lose 2 Health when moving. Jumping pauses the effect.'],
    Gearless: ['Gear Embargo', 'All gear restricted except for Archguns, Atomicycles and Necramechs'],
    AnemicShields: ['Anemic Shields', 'Maximum shield and overshield will not exceed 500.'],
    AntiGuard: ['Dropped Guard', 'Warframe and ally Overguard gain reduced by 75%'],
    ContactDamage: ['Secondary Wounds', 'Gain 1 Puncture Status Effect every time you take damage.']
  };
  // The restrictions every Archimedea has (the game's tooltips, both screens alike).
  const RESTRICTIONS = [
    { name: 'Empowered Enemies', icon: 'burst', parts: [['', 'All Archimedea missions incur these restrictions: Enemy Health and Shields increased by 100% and an additional 50% for each squad member, stacking to a maximum of 300%. Increased chance of Eximus']] },
    { name: 'Respawns', icon: 'cross', parts: [
      ['No Self-Revive', 'Self-revive is disabled. Instead, 30s after a Tenno has bled-out, a dormant Void Angel bearing the glyph of the Tenno will appear in the mission. Awaken and defeat the Angel to bring the Tenno back into the action. Each subsequent Void Angel will be much stronger.'],
      ['Last Gasp Penalty', 'Activating the Last Gasp focus ability reduces the timer by 2 seconds.'],
      ['Bleedout Shortens', 'The bleedout timer shortens after each revive, to a minimum of 5 seconds.'],
      ['Mortis Strike', 'After being dead for 3 minutes you will incur a Mortis Strike. After 3 Mortis Strikes you will not receive any more rewards for this run.']] },
    { name: 'Consumables', icon: 'gear', parts: [['Cooldown Increase', 'Each type of Restore has a 3 minute cooldown timer applied. This cooldown affects all sizes of the Restore type.']] }
  ];
  // The rewards along the Research Points bar: [points, kind ('pool' | 'item'), name, the pool by rarity or the item's
  // words]. Seen in the game's tooltips on 2026-12-08; the game may change them, so they are this week's as seen.
  // The item rewards' game ids, for the game's own pictures of them (DE's picture list, as the other screens show items).
  // The Lanthorn reward is the bundle; its picture is the Lanthorn's.
  const ITEM_IDS = {
    'Entrati Lanthorn': '/Lotus/Types/Gameplay/EntratiLab/Resources/EntratiLanthornBundle',
    'Vosfor': '/Lotus/Types/Items/MiscItems/DistillPoints',
    'Peely Pak': '/Lotus/Types/Items/MiscItems/1999FixedStickersPack',
    'Pix Chip': '/Lotus/Types/Items/MiscItems/1999ConquestBucks'
  };
  const POOL = (common, uncommon, rare) => ({ common: common || [], uncommon: uncommon || [], rare: rare || [] });
  const LADDER = {
    CT_LAB: [
      [5, 'pool', 'Reward Pool', POOL(['Archon Shard', 'Melee Arcane'], ['Melee Arcane Adapter', 'Tauforged Archon Shard'])],
      [10, 'pool', 'Reward Pool', POOL(['Archon Shard', 'Melee Arcane'], ['Melee Arcane Adapter', 'Tauforged Archon Shard'])],
      [15, 'item', 'Entrati Lanthorn x 3', 'A ceremonial beacon used to map Void locations on to real space.'],
      [20, 'pool', 'Reward Pool', POOL(['Archon Shard', 'Melee Arcane', 'Tauforged Archon Shard'], ['Melee Arcane Adapter'])],
      [28, 'item', 'Vosfor x 20', 'Vosfor, from Deep Archimedea.'],
      [31, 'pool', 'Reward Pool', POOL(['Archon Shard', 'Melee Arcane', 'Tauforged Archon Shard'], ['Melee Arcane Adapter'])],
      [34, 'pool', 'Reward Pool', POOL(['Melee Arcane', 'Tauforged Archon Shard'])],
      [37, 'item', 'Vosfor x 50', 'Vosfor, from Deep Archimedea.']],
    CT_HEX: [
      [5, 'pool', 'Reward Pool', POOL(['Archon Shard'], ['Arcane Escapist', 'Arcane Hot Shot', 'Arcane Universal Fallout', 'Elemental Vice', 'Tauforged Archon Shard'], ['Omni Forma Blueprint'])],
      [10, 'pool', 'Reward Pool', POOL(['Archon Shard'], ['Arcane Escapist', 'Arcane Hot Shot', 'Arcane Universal Fallout', 'Elemental Vice', 'Tauforged Archon Shard'], ['Omni Forma Blueprint'])],
      [15, 'item', 'Peely Pak', 'A pack of Peely Pix stickers: one of the possible Peely Pix.'],
      [20, 'pool', 'Reward Pool', POOL(['Archon Shard', 'Tauforged Archon Shard'], ['Arcane Escapist', 'Arcane Hot Shot', 'Arcane Universal Fallout', 'Elemental Vice', 'Omni Forma'])],
      [28, 'item', 'Pix Chip x 6', 'Kaya Velasco in the Höllvania Mall accepts these Pix Chips in exchange for Peely Paks.'],
      [31, 'pool', 'Reward Pool', POOL(['Archon Shard', 'Tauforged Archon Shard'], ['Arcane Escapist', 'Arcane Hot Shot', 'Arcane Universal Fallout', 'Elemental Vice', 'Omni Forma'])],
      [34, 'pool', 'Reward Pool', POOL(['Arcane Escapist', 'Arcane Hot Shot', 'Arcane Universal Fallout', 'Omni Forma', 'Tauforged Archon Shard'])],
      [37, 'item', 'Pix Chip x 9', 'Kaya Velasco in the Höllvania Mall accepts these Pix Chips in exchange for Peely Paks.']]
  };
  const BAR_MAX = 37;
  const LOADOUT_ROWS = ['Warframe', 'Primary', 'Secondary', 'Melee'];
  // (s58) The week's loadout for this player is written only to the game's own log, when the screen is first opened
  // that week (the helper keeps it: sessions' `conquests`, Pantheon.EeLog.psm1). Each row: the log's suggestion list
  // and its place in the log's four Equipped Bonuses. The log lists the suggestions Suit, Pistol, Long Gun, Melee, but
  // the bonuses Warframe, Primary, Secondary, Melee: checked against the game's loadout tooltips of the same week
  // (2026-12-08, both screens: the long guns' row had the second bonus, the pistols' the third).
  const SETUP_ROWS = { Warframe: ['suits', 0], Primary: ['longGuns', 1], Secondary: ['pistols', 2], Melee: ['melee', 3] };
  // The Equipped Bonuses' words: Range and Armor as the game's tooltips gave them (2026-12-08), the rest from the
  // WARFRAME Wiki's table (Archimedea (Mission), read the same day; the six seen in the game agree with it). A code
  // neither has is shown in its own words with [?].
  const BONUSES = {
    WarframeRange: '+100% Range',
    WarframeArmor: '+1000 Armor',
    WeaponDamage: '+300% Damage',
    WeaponCriticalChanceAndMultiplier: '+150% Critical Chance, +150% Critical Multiplier',
    WeaponStatusChance: '+300% Status Chance',
    WeaponWeakPointMultiplier: '+300% Weak Point Multiplier',
    WeaponFireRateAndAmmoEfficiency: '+100% Fire Rate, +50% Ammo Efficiency',
    WeaponMeleeStartingCombo: '+40 Melee Starting Combo',
    WarframeHealth: '+1000 Health',
    WarframeDuration: '+200% Ability Duration'
  };

  const words = s => String(s || '').replace(/^(MT|CT|FC)_/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
  const title = s => words(s).toLowerCase().replace(/(^|\s)([a-z])/g, (x, a, c) => a + c.toUpperCase());
  function condition(code) {
    const c = CONDITIONS[String(code || '')];
    return c ? { code, name: c[0], text: c[1], guessed: false } : { code, name: title(code) || 'Unknown', text: 'Not yet seen in the game. Pantheon shows the code\'s own words.', guessed: true };
  }
  function modifier(code) {
    const m = MODIFIERS[String(code || '')];
    return m ? { code, name: m[0], text: m[1], guessed: false } : { code, name: title(code) || 'Unknown', text: 'Not yet seen in the game. Pantheon shows the code\'s own words.', guessed: true };
  }
  function modeName(kind, code) {
    const m = (MODES[kind] || {})[String(code || '')];
    return m ? { name: m[0], icon: m[1], guessed: false } : { name: title(code) || 'Unknown', icon: null, guessed: true };
  }
  // The points a mission gives as the game counts them (its tooltip, 2026-12-08: 4, 4 and 5 at elite): 1, plus one for
  // the deviation and one for each risk, and the last mission one more.
  function bonus(code) {
    if (!code) return null;
    return BONUSES[code] ? { code, text: BONUSES[code], guessed: false } : { code, text: title(code) || 'Unknown', guessed: true };
  }
  // The newest logged setup of this kind that is this week's: its missions' deviations are the world view's, in order.
  // A setup from another week (or none) gives null: the loadout is then unknown until the screen is opened in the game.
  // (A mission's logged deviation may be its normal or its elite one; codes are compared without any LabConquest_ or
  // HexConquest_ prefix.)
  const bare = c => String(c || '').replace(/^(LabConquest|HexConquest)_/, '');
  function setupFor(records, kind, q) {
    const ms = (q && q.missions) || [];
    if (!ms.length) return null;
    const fits = r => { const rm = r.missions || []; return rm.length === ms.length && rm.every((m, i) => { const d = bare(m && m.deviation);
      return !!d && [ms[i].normal, ms[i].elite].some(lv => lv && bare(lv.deviation) === d); }); };
    const fit = (records || []).filter(r => r && r.kind === kind && fits(r));
    fit.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
    return fit[0] || null;
  }
  function missionPoints(level, last) { return 1 + (level && level.deviation ? 1 : 0) + ((level && level.risks) || []).length + (last ? 1 : 0); }

  // The Archimedea of one kind this week: { kind, id, title, place, from, to, elite, level (or null), missions: [{ n,
  //   mode: { name, icon, guessed }, faction, deviation, risks: [{ code, name, text, guessed }], points }],
  //   modifiers: [{ code, name, text, guessed, on }], loadout: [{ row, on }], potential (the points if all three are
  //   done), max (with everything on), ladder: [{ points, kind, name, pool | text, reached }], restrictions } or null.
  // world: the helper's world view; kind: 'CT_LAB' | 'CT_HEX'; opts: { elite (default true), mods: [indexes on],
  // loadout: [row indexes on], setups: the logged Archimedea setups (any weeks, any kind) }. Each loadout row then
  // carries items (the game ids of its three suggestions, the game's order) and bonus ({ code, text, guessed }), or
  // nothing when this week's setup is not logged; `setup` is { at } of the one used, or null.
  function view(world, kind, opts) {
    const o = opts || {}, elite = o.elite !== false, k = KINDS[kind];
    if (!k) return null;
    const q = ((world && world.archimedea) || []).find(x => x && x.kind === kind) || null;
    const ms = ((q && q.missions) || []).slice(0, 3);
    const missions = ms.map((m, i) => {
      const lv = (elite ? m.elite : m.normal) || m.normal || m.elite || {};
      return { n: i + 1, mode: modeName(kind, m.type), faction: m.faction || null,
        deviation: lv.deviation ? condition(lv.deviation) : null, risks: (lv.risks || []).map(condition), points: missionPoints(lv, i === ms.length - 1) };
    });
    const on = new Set((o.mods || []).map(Number)), lo = new Set((o.loadout || []).map(Number));
    const modifiers = ((q && q.variables) || []).slice(0, 4).map((c, i) => Object.assign(modifier(c), { on: on.has(i) }));
    const su = setupFor(o.setups, kind, q);
    const loadout = LOADOUT_ROWS.map((row, i) => {
      const r = { row, on: lo.has(i), items: null, bonus: null };
      if (su) { const [list, b] = SETUP_ROWS[row]; r.items = [].concat(su[list] || []).filter(x => typeof x === 'string').slice(0, 3); r.bonus = bonus([].concat(su.buffs || [])[b]); }
      return r;
    });
    const n = missions.length;
    const base = missions.reduce((s, m) => s + m.points, 0);
    const potential = base + n * (modifiers.filter(m => m.on).length + loadout.filter(r => r.on).length);
    const eliteBase = ms.reduce((s, m, i) => s + missionPoints(m.elite || m.normal || {}, i === ms.length - 1), 0);
    const max = eliteBase + n * (modifiers.length + LOADOUT_ROWS.length);
    const ladder = (LADDER[kind] || []).map(r => ({ points: r[0], kind: r[1], name: r[2], pool: r[1] === 'pool' ? r[3] : null, text: r[1] === 'item' ? r[3] : null,
      id: r[1] === 'item' ? (ITEM_IDS[r[2].replace(/ x \d+$/, '')] || null) : null, reached: potential >= r[0] }));
    return { kind, id: k.id, title: k.title, place: k.place, from: q ? Number(q.from) || 0 : 0, to: q ? Number(q.to) || 0 : 0, known: !!q,
      elite, level: k.levels[elite ? 'elite' : 'normal'] || null, missions, modifiers, loadout, setup: su ? { at: Number(su.at) || 0 } : null, potential, max, barMax: BAR_MAX, ladder, restrictions: RESTRICTIONS };
  }

  const api = { view, condition, modifier, modeName, missionPoints, bonus, setupFor, KINDS, LOADOUT_ROWS, BAR_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonArchimedea = api;
})(typeof window !== 'undefined' ? window : globalThis);
