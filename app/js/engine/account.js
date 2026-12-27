// Pantheon engine: account snapshot (pure functions, no file or network access).
// Input: the trimmed inventory the helper stores, plus the game-data catalogue for names.
// Field meanings come from the research log (round 3/4): Features bits, Kuva/Tenet encoding, shards.
'use strict';

(function (global) {
  // (2026-12-19, data convergence) A roll's whole number out of the most it can be, and its fraction, are the reader
  // layer's (engine/reader.js); the number is taken from there (with the game's own value if that file is not loaded).
  const READER = global.PantheonReader || null;
  const ROLL_MAX = READER ? READER.ROLL_MAX : 0x3FFFFFFF;
  const rollOf = v => (READER ? READER.rollFraction(v) : (Number.isFinite(Number(v)) && v != null ? Math.max(0, Math.min(1, Number(v) / ROLL_MAX)) : null));
  // `x ?? null` written out: the helper runs this file in Windows' own JavaScript engine (R143), which predates `??`.
  function orNull(x) { return x === undefined || x === null ? null : x; }

  // The inventory's lists the arsenal reads, in the game's Arsenal order, with the affinity a rank costs (squared).
  // (2026-12-19, data convergence) Each list's kind is PantheonKinds's (engine/kinds.js: listCategory); the words a
  // player sees for it are the kind tree's (PantheonKinds.label), except where the arsenal has always said otherwise
  // (GROUP_WORDS: the lead's ruling of 2026-12-19, the labels players already see stay). Made on first use, since a
  // page may load kinds.js after this file.
  // (Motorcycles holds the Atomicycle (1999's bike), which the file's K-Drive loadout keeps in its board place ("p",
  // the Kaithe in "m"): the game's K-Drive slot then reads NONE. SpecialItems: exalted weapons and a Warframe's other
  // body (Sevagoth's Shadow, Orion), each with mod configs of its own.)
  const GROUP_LISTS = [['Suits', 1000], ['LongGuns', 500], ['Pistols', 500], ['Melee', 500], ['SpaceSuits', 1000], ['SpaceGuns', 500],
    ['SpaceMelee', 500], ['MechSuits', 1000], ['Sentinels', 1000], ['KubrowPets', 1000], ['MoaPets', 1000], ['SentinelWeapons', 500],
    ['OperatorAmps', 500], ['Hoverboards', 1000], ['Motorcycles', 1000], ['DrifterMelee', 500], ['SpecialItems', 500]];
  // Kind -> the arsenal's word, only where it differs from PantheonKinds.label (which says "Companions", "Companion
  // weapons", "Exalted weapons"); listed in the findings note so kinds.js can be brought in line.
  const GROUP_WORDS = { Companion: 'Companion', 'Companion weapon': 'Companion weapon', Exalted: 'Exalted' };
  let groupsMade = null;
  function groups() {
    if (groupsMade) return groupsMade;
    const K = global.PantheonKinds;
    if (!K || typeof K.listCategory !== 'function') throw new Error('engine/kinds.js must be loaded before the arsenal is read');
    groupsMade = GROUP_LISTS.map(([key, xp]) => {
      const kind = K.listCategory(key);
      if (!kind) throw new Error('engine/kinds.js has no kind for the inventory list ' + key);
      return { key, kind, label: Object.prototype.hasOwnProperty.call(GROUP_WORDS, kind) ? GROUP_WORDS[kind] : K.label(kind), xp };
    });
    return groupsMade;
  }

  const FEATURES = [[1, 'Catalyst/Reactor'], [2, 'Exilus'], [4, 'Gravimag'], [8, 'Gilded'], [32, 'Arcane adapter'], [512, 'Incarnon'], [1024, 'Valence swap']];
  const SHARD_COLOURS = { ACC_RED: 'Crimson', ACC_YELLOW: 'Amber', ACC_BLUE: 'Azure', ACC_GREEN: 'Emerald', ACC_ORANGE: 'Topaz', ACC_PURPLE: 'Violet' };
  const ELEMENTS = { Rad: 'Radiation', Heat: 'Heat', Freeze: 'Cold', Cold: 'Cold', Electricity: 'Electricity', Elec: 'Electricity', Toxin: 'Toxin', Mag: 'Magnetic', Magnetic: 'Magnetic', Impact: 'Impact' };
  const FOCUS = { AP_ATTACK: 'Madurai', AP_DEFENSE: 'Vazarin', AP_TACTIC: 'Naramon', AP_POWER: 'Zenurik', AP_WARD: 'Unairu' };
  const FOCUS_PATH = { Attack: 'Madurai', Defense: 'Vazarin', Tactic: 'Naramon', Power: 'Zenurik', Ward: 'Unairu' };
  const SYNDICATES = {
    ArbitersSyndicate: 'Arbiters of Hexis', CephalonSudaSyndicate: 'Cephalon Suda', NewLokaSyndicate: 'New Loka', PerrinSyndicate: 'The Perrin Sequence',
    RedVeilSyndicate: 'Red Veil', SteelMeridianSyndicate: 'Steel Meridian', CetusSyndicate: 'Ostron', QuillsSyndicate: 'The Quills',
    SolarisSyndicate: 'Solaris United', VoxSyndicate: 'Vox Solaris', VentKidsSyndicate: 'Ventkids', EntratiSyndicate: 'Entrati',
    NecraloidSyndicate: 'Necraloid', ZarimanSyndicate: 'The Holdfasts', KahlSyndicate: "Kahl's Garrison", EntratiLabSyndicate: 'Cavia',
    HexSyndicate: 'The Hex', LibrarySyndicate: 'Cephalon Simaris', ConclaveSyndicate: 'Conclave', EventSyndicate: 'Operations Syndicate'
  };
  const INTRINSICS = {
    LPS_TACTICAL: 'Railjack Tactical', LPS_PILOTING: 'Railjack Piloting', LPS_GUNNERY: 'Railjack Gunnery', LPS_ENGINEERING: 'Railjack Engineering', LPS_COMMAND: 'Railjack Command',
    LPS_DRIFT_COMBAT: 'Drifter Combat', LPS_DRIFT_RIDING: 'Drifter Riding', LPS_DRIFT_OPPORTUNITY: 'Drifter Opportunity', LPS_DRIFT_ENDURANCE: 'Drifter Endurance'
  };
  // (s58, plan 39 B) Unspent intrinsic points: PlayerSkills.LPP_SPACE (Railjack) and LPP_DRIFTER (Drifter) hold them
  // in thousandths (checked on a real file against the points the game's intrinsics screen shows).
  // Raising a class to rank n costs n points [?]. null when the file has neither.
  function intrinsicPoints(inv) {
    const ps = inv.PlayerSkills;
    if (!ps || typeof ps !== 'object' || (ps.LPP_SPACE == null && ps.LPP_DRIFTER == null)) return null;
    const side = (pool, drifter) => {
      const points = Math.floor((Number(ps[pool]) || 0) / 1000);
      const next = Object.keys(INTRINSICS).filter(k => /_DRIFT_/.test(k) === drifter && ps[k] != null && Number(ps[k]) < 10)
        .map(k => ({ name: INTRINSICS[k], to: Number(ps[k]) + 1, cost: Number(ps[k]) + 1 })).sort((a, b) => a.cost - b.cost);
      return { points, next, affordable: next.filter(n => n.cost <= points).map(n => n.name) };
    };
    return { railjack: side('LPP_SPACE', false), drifter: side('LPP_DRIFTER', true) };
  }
  // (s58, plan 39 B) The inventory's slot bins: Slots is the free slots left, Extra the slots bought or given (the
  // owner's file: the Warframes held plus Slots came to Extra plus the 2 starting slots). held: what the lists hold
  // (null when Pantheon does not keep that list). RandomModBin (Rivens) is read apart, as rivenCapacity.
  const SLOT_BINS = [
    ['SuitBin', 'Warframes', ['Suits']], ['WeaponBin', 'Weapons', ['LongGuns', 'Pistols', 'Melee']],
    ['SentinelBin', 'Companions', ['Sentinels', 'KubrowPets', 'MoaPets']], ['SpaceSuitBin', 'Archwings', ['SpaceSuits']],
    ['SpaceWeaponBin', 'Archwing weapons', ['SpaceGuns', 'SpaceMelee']], ['MechBin', 'Necramechs', ['MechSuits']],
    ['OperatorAmpBin', 'Amps', ['OperatorAmps']], ['CrewShipSalvageBin', 'Railjack salvage', null],
    ['CrewMemberBin', 'Railjack crew', null], ['PveBonusLoadoutBin', 'Loadouts', null]
  ];
  // What the market sells a slot for, where the price is well known (platinum, slots per purchase); the others say none.
  const SLOT_PRICES = { SuitBin: { platinum: 20, slots: 1 }, WeaponBin: { platinum: 12, slots: 2 } };
  // Which bin a catalogue category takes a slot from.
  const SLOT_OF_CATEGORY = { Warframe: 'SuitBin', Primary: 'WeaponBin', Secondary: 'WeaponBin', Melee: 'WeaponBin', Companion: 'SentinelBin',
    Archwing: 'SpaceSuitBin', 'Arch-gun': 'SpaceWeaponBin', 'Arch-melee': 'SpaceWeaponBin', Necramech: 'MechBin', Amp: 'OperatorAmpBin' };
  function slotBins(inv) {
    const out = SLOT_BINS.filter(([k]) => inv[k] && typeof inv[k] === 'object').map(([key, label, lists]) => ({
      key, label, free: Number(inv[key].Slots) || 0, bought: Number(inv[key].Extra) || 0,
      held: lists ? lists.reduce((n, l) => n + (Array.isArray(inv[l]) ? inv[l].length : 0), 0) : null, price: SLOT_PRICES[key] || null }));
    return out.length ? out : null;
  }
  // The bin a thing of this catalogue category needs a free slot in, from summary.slots; null when it needs none or
  // the account file has no bins.
  function slotFor(slots, category) {
    const key = SLOT_OF_CATEGORY[category];
    return key && Array.isArray(slots) ? slots.find(b => b.key === key) || null : null;
  }

  function oid(v) { return v && typeof v === 'object' ? (v.$oid || '') : String(v || ''); }
  function parseJson(text) { try { return typeof text === 'string' ? JSON.parse(text) : (text || {}); } catch (e) { return {}; } }
  function tail(path) { return String(path || '').split('/').pop(); }

  // (Index plan, 2026-12-19) The names DE's item lists leave out (Vinquibus (melee), a beast's claws, the Tektolyst
  // arcanes, the Drifter's weapons...) are app/data/aliases.json's, through PantheonCodex.aliasName: this file kept a
  // copy of them until then. An id is looked up as PantheonCodex.idOf makes it (no /StoreItems/).
  const codexIdOf = id => { const C = global.PantheonCodex; return C ? C.idOf(id) : String(id || '').replace(/^\/Lotus\/StoreItems\//, '/Lotus/'); };
  const codexLooseIdOf = id => { const C = global.PantheonCodex; return C ? C.looseIdOf(id) : codexIdOf(id).replace(/^\/Lotus\/Types\/StoreItems\//, '/Lotus/Types/'); };
  const aliasNameOf = id => { const C = global.PantheonCodex; return (C && C.aliasName(id)) || null; };
  // (s57) Each Helminth ability recipe (AbilityOverrides/<key>Blueprint) and the ability it makes, under /Lotus/Powersuits/:
  // Public Export Plus (calamity-inc/warframe-public-export-plus, MIT), ExportRecipes' resultType, read 2026-12-04;
  // 79 recipes, every one an ability DE's ExportWarframes names.
  const HELMINTH_RECIPES = new Map((
    'AlchemistVial=Alchemist/Abilities/AlchemistVialAbility AshShuriken=Ninja/Abilities/GlaiveAbility ' +
    'AtlasPetrify=Brawler/Abilities/BrawlerGazeAbility BansheeSilence=Banshee/Abilities/SilenceAbility ' +
    'BaruukLull=Pacifist/Abilities/PacifistWaveAbility ChoirEyes=Choir/Abilities/ChoirEyesAbility ' +
    'ChromaElementalWard=Dragon/Abilities/DragonLuckAbility ' +
    'ConcretePillar=ConcreteFrame/Abilities/ConcretePillarAbility ' +
    'DagathVolley=Dagath/Abilities/DagathVolleyAbility DemonFrameHeal=DemonFrame/Abilities/DemonFrameHealAbility ' +
    'EmberFireBlast=Ember/Abilities/FireBlastAbility EquinoxRestAndRage=YinYang/Abilities/YinYangTargetAbility ' +
    'ExcaliburRadialBlind=Excalibur/Abilities/RadialBlindAbility FrostIceWave=Frost/Abilities/IceSpikeAbility ' +
    'FrumentariusCloak=Frumentarius/Abilities/FrumentariusCloakAbility ' +
    'GaraSpectrorage=Glass/Abilities/GlassFragmentAbility GarudaBloodAltar=Garuda/Abilities/GarudaSiphonAbility ' +
    'GaussThermalSunder=Runner/Abilities/RunnerTransferAbility GeodeShards=Geode/Abilities/GeodeShardsAbility ' +
    'GrendelNourish=Devourer/Abilities/DevourerConsumeAbility GyreSphere=Gyre/Abilities/GyreSphereAbility ' +
    'HarrowCondemn=Priest/Abilities/PriestCondemnAbility ' +
    'HelminthAmmoEfficiency=PowersuitAbilities/HelminthEfficiencyAbility ' +
    'HelminthCompanion=PowersuitAbilities/HelminthCompanionAbility ' +
    'HelminthEnergyShare=PowersuitAbilities/HelminthEnergyShareAbility ' +
    'HelminthHack=PowersuitAbilities/HelminthHackAbility ' +
    'HelminthMaxStatus=PowersuitAbilities/HelminthMaxStatusAbility ' +
    'HelminthProcBlock=PowersuitAbilities/HelminthProcBlockAbility ' +
    'HelminthShieldArmor=PowersuitAbilities/HelminthShieldArmorAbility ' +
    'HelminthShields=PowersuitAbilities/HelminthShieldsAbility ' +
    'HelminthSpeed=PowersuitAbilities/HelminthSpeedAbility ' +
    'HelminthStatus=PowersuitAbilities/HelminthStatusAbility ' +
    'HelminthStrength=PowersuitAbilities/HelminthStrengthAbility ' +
    'HelminthStun=PowersuitAbilities/HelminthStunAbility ' +
    'HelminthTreasure=PowersuitAbilities/HelminthTreasureAbility ' +
    'HildrynPillage=IronFrame/Abilities/IronFrameStripAbility HopliteBash=Hoplite/Abilities/HopliteBashAbility ' +
    'HydroidTempestBarrage=Pirate/Abilities/CannonBarrageAbility ' +
    'InarosDesiccation=Sandman/Abilities/SandmanBlastAbility InkClone=Inkblot/Abilities/InkCloneAbility ' +
    'IvaraQuiver=Ranger/Abilities/RangerQuiverAbility KhoraEnsnare=Khora/Abilities/KhoraTwirlAbility ' +
    'KoumeiBlock=Koumei/Abilities/KoumeiBlockAbility LimboBanish=Magician/Abilities/BanishAbility ' +
    'LokiDecoy=Loki/Abilities/DecoyAbility MagPull=Mag/Abilities/PullAbility ' +
    'MesaShootingGallery=Cowgirl/Abilities/RussianRouletteAbility MirageEclipse=Harlequin/Abilities/LightAbility ' +
    'NekrosTerrify=Necro/Abilities/TerrorTotemAbility NezhaFireWalker=Nezha/Abilities/NezhaTrailAbility ' +
    'NidusLarva=Infestation/Abilities/InfestTendrilsAbility ' +
    'NokkoPowerShroom=Nokko/Abilities/NokkoPowerShroomAbility NovaNullStar=AntiMatter/Abilities/NullStarAbility ' +
    'NyxMindControl=Jade/Abilities/MindControlAbility OberonSmite=Paladin/Abilities/SmiteAbility ' +
    'OctaviaResonator=Bard/Abilities/BardCharmAbility OraxiaEntangle=Oraxia/Abilities/OraxiaEntangleAbility ' +
    'OrionBuff=SiriusOrion/Abilities/OrionBuffAbility PagemasterDeath=Pagemaster/Abilities/PagemasterDeathAbility ' +
    'PaxTeleport=PaxDuviricus/Abilities/PaxTeleportAbility ' +
    'ProteaDispenser=Odalisk/Abilities/OdaliskDispensaryAbility ' +
    'RevenantReave=Revenant/Abilities/RevenantAfflictionAbility RhinoRoar=Rhino/Abilities/RhinoRoarAbility ' +
    'SarynMolt=Saryn/Abilities/ShedAbility SentientStomp=Sentient/Abilities/SentientStompAbility ' +
    'SiriusBuff=SiriusOrion/Abilities/SiriusBuffAbility TempleShred=Temple/Abilities/TempleShredAbility ' +
    'TitaniaSpellbind=Fairy/Abilities/FairyDustAbility TrinityWellOflife=Trinity/Abilities/WellOfLifeAbility ' +
    'ValkyrWarcry=Berserker/Abilities/BerserkerScreamAbility VaubanTeslaNervos=Trapper/Abilities/ZapTrapAbility ' +
    'VoltShock=Volt/Abilities/ShockAbility WerewolfLeap=Werewolf/Abilities/WerewolfLeapAbility ' +
    'WispBreachSurge=Wisp/Abilities/WispHarnessAbility WraithGloom=Wraith/Abilities/WraithGloomAbility ' +
    'WukongDefy=MonkeyKing/Abilities/MonkeyDeathNewAbility XakuVoidRot=BrokenFrame/Abilities/BrokenRotAbility ' +
    'YareliDisks=Yareli/Abilities/YareliDisksAbility ZephyrAirburst=Tengu/Abilities/TenguBurstAbility '
  ).trim().split(' ').map(p => p.split('=')));
  // Name lookups from the catalogue rows (gamedata.js) plus frame abilities nested in ExportWarframes.
  // guess (optional, s57): a name for a path the catalogue does not have (PantheonNamer), shown as a guess.
  // The maps are the same for every caller of one catalogue: a page that names hundreds of rewards in one drawing (Lachesis)
  // made them anew for each. They are kept only until that drawing is over, so nothing stays in memory between pages.
  let namesKept = null;
  function nameMaps(catalogue) {
    const size = catalogue ? catalogue.length : 0;
    if (namesKept && namesKept.of === catalogue && namesKept.size === size) return namesKept.maps;
    const maps = makeNameMaps(catalogue);
    if (typeof setTimeout === 'function') { if (!namesKept) setTimeout(() => { namesKept = null; }, 0); namesKept = { of: catalogue, size, maps }; }
    return maps;
  }
  function makeNameMaps(catalogue) {
    const byId = new Map();
    const byParent = new Map();
    const abilities = new Map();
    const acts = new Map();   // Nightwave acts by short name (the inventory's SeasonChallengeHistory uses those)
    for (const row of catalogue || []) {
      byId.set(row.id, row);
      if (row.category === 'Nightwave act') acts.set(tail(row.id), row);
      const e = row.entry || {};
      if (row.category === 'Warframe' && e.parentName && (!byParent.has(e.parentName) || !/Prime$/.test(row.name))) byParent.set(e.parentName, row.name);
      for (const a of e.abilities || []) abilities.set(a.abilityUniqueName, a.abilityName);
      if (row.category === 'Helminth ability') abilities.set(row.id, row.name);
    }
    return { byId, byParent, abilities, acts };
  }
  function buildNames(catalogue, guess) {
    const { byId, byParent, abilities, acts } = nameMaps(catalogue);
    // (s57) The Helminth's ability recipes (/Lotus/Types/Recipes/AbilityOverrides/RhinoRoarBlueprint) are in no list:
    // each is named after the ability it makes (HELMINTH_RECIPES), whose name ExportWarframes gives.
    const helminthRecipe = id => { const m = /\/AbilityOverrides\/(.+)Blueprint$/.exec(String(id || '')); const a = m && HELMINTH_RECIPES.get(m[1]); const n = a && abilities.get('/Lotus/Powersuits/' + a); return n ? n + ' (Helminth ability)' : null; };
    return {
      name: id => (byId.get(id) || byId.get(codexIdOf(id)) || {}).name || aliasNameOf(id) || helminthRecipe(id) || null,
      category: id => (byId.get(id) || {}).category || null,
      frameOfBase: base => byParent.get(base) || null,
      act: short => (acts.get(short) || {}).name || null,
      actRequired: short => Number(((acts.get(short) || {}).entry || {}).required) || null,
      ability: id => abilities.get(id) || tail(id).replace(/Ability$/, ''),
      // A name to show: the game's, else a guess marked as one, else the path's last part.
      label: id => { const n = (byId.get(id) || byId.get(codexIdOf(id)) || {}).name || aliasNameOf(id) || helminthRecipe(id); if (n) return n; const g = typeof guess === 'function' ? guess(id) : null; return g || tail(id); }
    };
  }

  function features(bits) {
    const n = Number(bits) || 0;
    return FEATURES.filter(([bit]) => (n & bit) === bit).map(([, label]) => label);
  }

  function valence(item) {
    if (!/InnateDamageRandomMod/.test(item.UpgradeType || '')) return null;
    const fp = parseJson(item.UpgradeFingerprint);
    const buff = (fp.buffs || [])[0];
    if (!buff) return null;
    const m = /^Innate(.+)Damage$/.exec(buff.Tag || '');
    const element = m ? (ELEMENTS[m[1]] || m[1]) : buff.Tag;
    // Bonus = 25% + 35% x roll (confirmed by the owner in game on two weapons, research log round 3). A roll that is
    // not a number gives no bonus (it showed "NaN%").
    const roll = rollOf(buff.Value);
    if (roll == null) return null;
    return { element, percent: Math.round((25 + 35 * roll) * 10) / 10 };
  }

  // The Focus lens fitted to an item: { id, school, kind ('', 'Greater', 'Eidolon', 'Lua'), name } or null.
  // The inventory names it by the lens's game id (FocusLens), whose tail says both: AttackLens, AttackLensGreater,
  // AttackLensOstron (Eidolon), AttackLensLua.
  const LENS_KIND = { Greater: 'Greater', Ostron: 'Eidolon', Lua: 'Lua' };
  function lensOf(id) {
    const m = /(Attack|Defense|Tactic|Power|Ward)Lens(Greater|Ostron|Lua)?$/.exec(typeof id === 'string' ? id : '');
    if (!m) return null;
    const school = FOCUS_PATH[m[1]], kind = m[2] ? LENS_KIND[m[2]] : '';
    return { id, school, kind, name: (kind ? kind + ' ' : '') + school + ' Lens' };
  }
  // What is fitted to an arsenal item, for the upgrade screen's title (Hephaestus): { forma (how many Forma went in,
  // all kinds), umbra and omni (slots that carry an Umbra or an any-polarity now: those took an Umbra or Omni Forma;
  // the file counts Forma, not their kinds), plain (the rest, never below 0), exilus, arcaneAdapter, doubled (Reactor
  // or Catalyst), lens, incarnon }.
  function fittings(entry) {
    const e = entry || {}, pol = e.polarity || [], f = e.features || [];
    const forma = Number(e.forma) || 0;
    const umbra = pol.filter(p => p.Value === 'AP_UMBRA').length, omni = pol.filter(p => p.Value === 'AP_ANY').length;
    return { forma, umbra, omni, plain: Math.max(0, forma - umbra - omni), exilus: f.includes('Exilus'), arcaneAdapter: f.includes('Arcane adapter'), doubled: f.includes('Catalyst/Reactor'), lens: e.lens || null,
      // (An Incarnon Genesis adapter: the item's Incarnon mark, or evolution progress recorded for it.)
      incarnon: f.includes('Incarnon') || e.incarnonRank != null };
  }

  // The game's own name for each Archon shard buff (the tail of its id, "ArchonCrystalUpgrade[Warframe]" and "Mythic"
  // taken off) -> the name Pantheon's engines and pages use for it. All 27 buffs, from the public list of the ids
  // (WFCD warframe-worldstate-data, data/archonShards.json, read 2026-11-26; the numbers are the wiki's). Before this
  // table a shard's stat was the game's name with spaces put in, which the engines knew for only some ("Health Max",
  // "Ability Strength"): "Regen", "ArmourMax", "MeleeCritDamage", "SecondaryCritChance", "BlastProc", "ToxinHeal",
  // "Equilibrium" and the rest were read from an account and then counted nowhere.
  const SHARD_BUFFS = {
    HealthMax: 'Health Max', ShieldMax: 'Shield Max', EnergyMax: 'Energy Max', ArmourMax: 'Armor Max', Regen: 'Health Regen',
    MeleeCritDamage: 'Melee Critical Damage', PrimaryStatusChance: 'Primary Status Chance', SecondaryCritChance: 'Secondary Critical Chance', AbilityDuration: 'Ability Duration', AbilityStrength: 'Ability Strength',
    StartingEnergy: 'Energy on Spawn', GlobeEffectHealth: 'Health Orb Effectiveness', GlobeEffectEnergy: 'Energy Orb Effectiveness', CastingSpeed: 'Casting Speed', ParkourVelocity: 'Parkour Velocity',
    HPBoostFromImpact: 'Health on Blast kills', BlastProc: 'Shields on Blast kills', WeaponCritBoostFromHeat: 'Secondary Critical Chance on Heat kills', RadiationDamageBoost: 'Ability Damage on Radiation',
    ElectricDamageBoost: 'Ability Damage on Electricity', ElectricDamage: 'Primary Electricity Damage', CritDamageBoost: 'Melee Critical Damage', Equilibrium: 'Energy from Health pickups',
    ToxinDamage: 'Toxin Status Damage', ToxinHeal: 'Health on Toxin damage', CorrosiveDamageBoost: 'Ability Damage on Corrosive', CorrosiveStack: 'Corrosive Status Stacks'
  };
  // A shard buff's name from its id (or from a name as older saved builds hold it: the game's with spaces in).
  function shardBuffName(upgradeType) {
    const key = tail(upgradeType).replace(/\s+/g, '').replace(/^ArchonCrystalUpgrade(Warframe)?/, '').replace(/Mythic$/, '');
    return SHARD_BUFFS[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2');
  }
  function shards(item) {
    // (s57) The list keeps the game's slot order, an empty slot as an empty entry ([] in the file: an Excalibur with one
    // shard in the third slot reads [[], [], {Color...}]; seen on the owner's file), so each shard keeps its `slot`
    // (0-4: the game's top left, middle left, bottom, middle right, top right).
    return (item.ArchonCrystalUpgrades || []).map((s, slot) => ({ s, slot })).filter(x => x.s && x.s.Color).map(({ s, slot }) => {
      const base = String(s.Color).replace(/_MYTHIC$/, '');
      return { colour: SHARD_COLOURS[base] || base, tauforged: /_MYTHIC$/.test(s.Color), stat: shardBuffName(s.UpgradeType), slot };
    });
  }

  // Helminth invigorations (session s32). A Warframe's entry in Suits carries OffensiveUpgrade, DefensiveUpgrade (the
  // game's "Utility" buffs) and UpgradesExpiry (7 days after infusing) while one is applied; they appear after the
  // next inventory sync (login), not at the moment of infusing (checked on the owner's account, read-only). The 20
  // paths and their effects: browse.wf's invigorations page (MIT licence); the values match the WARFRAME Wiki's
  // Helminth page. `stat` / `value` name the four ability stats (fractions) for PantheonAbilities.buildStats.
  const INVIGORATION_PATH = '/Lotus/Upgrades/Invigorations/';
  const INVIGORATIONS = {
    'Offensive/OffensiveInvigorationPowerStrength': ['+200% Ability Strength', 'strength', 2.0],
    'Offensive/OffensiveInvigorationPowerRange': ['+100% Ability Range', 'range', 1.0],
    'Offensive/OffensiveInvigorationPowerDuration': ['+100% Ability Duration', 'duration', 1.0],
    'Offensive/OffensiveInvigorationMeleeDamage': ['+250% Melee Damage'],
    'Offensive/OffensiveInvigorationPrimaryDamage': ['+250% Primary Damage'],
    'Offensive/OffensiveInvigorationSecondaryDamage': ['+250% Secondary Damage'],
    'Offensive/OffensiveInvigorationPrimaryCritChance': ['+200% Primary Critical Chance'],
    'Offensive/OffensiveInvigorationSecondaryCritChance': ['+200% Secondary Critical Chance'],
    'Offensive/OffensiveInvigorationMeleeCritChance': ['+200% Melee Critical Chance'],
    'Utility/UtilityInvigorationPowerEfficiency': ['+75% Ability Efficiency', 'efficiency', 0.75],
    'Utility/UtilityInvigorationMovementSpeed': ['+75% Sprint Speed'],
    'Utility/UtilityInvigorationParkourSpeed': ['+75% Parkour Velocity'],
    'Utility/UtilityInvigorationHealth': ['+1000 Health'],
    'Utility/UtilityInvigorationEnergy': ['+200% Energy Max'],
    'Utility/UtilityInvigorationStatusResistance': ['Status Immunity'],
    'Utility/UtilityInvigorationReloadSpeed': ['+75% Reload Speed'],
    'Utility/UtilityInvigorationHealthRegen': ['+25 Health Regen/s'],
    'Utility/UtilityInvigorationArmor': ['+1000 Armor'],
    'Utility/UtilityInvigorationJumps': ['5 Jump Resets'],
    'Utility/UtilityInvigorationEnergyRegen': ['+2 Energy Regen']
  };
  function invigorationOf(path) {
    if (typeof path !== 'string' || !path) return null;
    const hit = INVIGORATIONS[path.startsWith(INVIGORATION_PATH) ? path.slice(INVIGORATION_PATH.length) : path];
    // An unknown path (a buff added after this list) is kept with its game name, without an effect.
    if (!hit) return { type: path, name: tail(path).replace(/^(Offensive|Utility)Invigoration/, '').replace(/([a-z])([A-Z])/g, '$1 $2'), stat: null, value: null, known: false };
    return { type: path, name: hit[0], stat: hit[1] || null, value: hit[2] != null ? hit[2] : null, known: true };
  }
  // A Warframe's invigoration: { offensive, utility, expiresAt (unix ms) } or null. Whether it still runs is
  // invigorationActive(inv, now): the inventory keeps the fields until the next sync after it ends.
  function invigoration(item) {
    if (!item || (!item.OffensiveUpgrade && !item.DefensiveUpgrade)) return null;
    return { offensive: invigorationOf(item.OffensiveUpgrade), utility: invigorationOf(item.DefensiveUpgrade), expiresAt: dateMs(item.UpgradesExpiry) || null };
  }
  function invigorationActive(inv, now) { return !!(inv && (inv.expiresAt == null || inv.expiresAt > now)); }

  // Rank cap: 30, except rank-40 items (Kuva/Tenet/Coda weapons, Paracesis, Necramechs), which gain
  // +2 ranks per Forma up to 40 (research log: Kuva Weapons). XP keeps growing past the cap, so cap it.
  function maxRankOf(item, groupKey, name) {
    const forty = groupKey === 'MechSuits' || /InnateDamageRandomMod/.test(item.UpgradeType || '') ||
      /^(Kuva|Tenet|Coda|Dual Coda) /.test(name || '') || /Paracesis/.test(name || '');
    if (!forty) return 30;
    return groupKey === 'MechSuits' ? 40 : Math.min(40, 30 + 2 * (Number(item.Polarized) || 0));
  }

  // Is this XP the full mastery of that arsenal item? The one rule is PantheonProgress's (engine/progress.js, loaded
  // with this file on every page); the rank an item is mastered at is 40 for Necramechs and rank-40 weapons (Kuva,
  // Tenet, Coda, Paracesis), however many Forma this copy has, and 30 for everything else.
  function masteredByRule(xp, item) {
    const P = global.PantheonProgress;
    return !!(P && P.arsenalRule) && P.isMastered(xp, P.arsenalRule(item));
  }

  // (Bug hunt 2026-12-17, BH-006) XP below 0, which only a damaged file holds, is rank 0, not NaN.
  // (Index plan, 2026-12-19) The rank is PantheonProgress.rankOf's (engine/progress.js: affinity per rank and the top
  // rank by kind); given a number for the affinity per rank it takes it as it is. Every place that runs this file loads
  // progress.js too (the page, the engine tests, the helper's watch since 0.1.89), so there is no copy of the rule here.
  function rankOf(xp, perRank, cap) {
    const P = global.PantheonProgress;
    if (!P || typeof P.rankOf !== 'function') throw new Error('engine/progress.js must be loaded before the arsenal is read');
    return P.rankOf(xp, perRank, cap || 30);
  }

  // Equipped builds: Configs[].Upgrades[] lists ItemIds that resolve through Upgrades (research log, round 4 notes).
  // Layouts past the eight mods, seen on every such config of the owner's file (2026-11-26, read-only): a Warframe with
  // two aura slots (Jade) has aura 8, Exilus 9, the second aura 10 and its arcanes at 11-12; an exalted gun has Exilus
  // 8 and arcane 9; an exalted melee weapon the stance slot at 8 (empty in the file when the stance is built in; Garuda's
  // Talons hold a real claws stance there), Exilus 9, arcane 10; Whipclaw, Shattered Lash, Landslide Fists and Shadow
  // Clones have no stance slot (Exilus 8, arcane 9); another body (Sevagoth's Shadow, Orion) is laid out as a Warframe.
  // Positions 0-7 are the mod slots in REVERSE of the game's order: position 0 is the game's slot 8 (bottom right of
  // the 2 x 4 grid) and position 7 its slot 1 (top left). Shown by the owner's Acceltra config A screenshot
  // (workshop R127, 2026-11-21): game row 1 Serration, Galvanized Chamber, Vital Sense, Malignant Force; row 2 High
  // Voltage, Galvanized Aptitude, Critical Delay, Rime Rounds; the file lists Rime Rounds first and Serration last.
  // The order matters: elements combine in slot order. Layout seen on the owner's account (every config): then guns have
  // Exilus at 8 and the arcane at 9; melee the stance at 8, Exilus at 9, arcane at 10; Warframes the aura at 8,
  // Exilus at 9, arcanes at 10-11. Arcanes are also recognised by their path wherever they sit.
  // An exalted item (SpecialItems) is a gun, a melee weapon or a body, and its layout past the eight mods has not been
  // seen: what sits there is kept in order as `extra`, and the page tells an aura, a stance or an Exilus mod by the
  // mod itself. The same goes for anything past a known layout (a second aura on a Warframe with two aura slots).
  // Plan 28 step 2 (s52): companions, their weapons, Archwings, Arch-melee, Necramechs, K-Drives and the Parazon
  // are read too, so the loadout screen can show what is fitted. What sits past their eight mods has not been seen:
  // it is kept in order as `extra`, like an exalted item's.
  // (s54) OperatorAmps: an Amp takes no mods, only its two arcanes (told by their path, as everywhere).
  // The lists whose configs are read. (2026-12-19, data convergence) How many mod slots an item has and its extra
  // slots are the reader layer's slot table (engine/reader.js, PantheonReader.slotLayout), which capacity.js reads too:
  // 10 for a companion (and a Hound or Kavat that is part of a Warframe), 12 for a Necramech, else 8.
  const CONFIG_LISTS = new Set(['LongGuns', 'Pistols', 'SpaceGuns', 'Melee', 'Suits', 'SpecialItems', 'OperatorAmps', 'Sentinels', 'KubrowPets', 'MoaPets', 'SentinelWeapons', 'SpaceSuits', 'SpaceMelee', 'MechSuits', 'Motorcycles', 'Hoverboards', 'DataKnives']);
  function slotLayoutOf(item, groupKey) {
    const R = global.PantheonReader;
    return R ? R.slotLayout(groupKey, { itemType: item && item.ItemType }) : { slots: 8, extra: [] };
  }
  function modSlotCount(item, groupKey) { return slotLayoutOf(item, groupKey).slots; }
  function upgradeIndex(inv) {
    const map = new Map();
    for (const u of inv.Upgrades || []) {
      const id = u && u.ItemId && (u.ItemId.$oid || u.ItemId.$id);
      if (!id || !u.ItemType) continue;
      const fp = parseJson(u.UpgradeFingerprint);
      map.set(id, { type: u.ItemType, rank: Number(fp.lvl) || 0, riven: /\/Randomized\//.test(u.ItemType) ? id : null });
    }
    return map;
  }
  function equipped(item, groupKey, index, names) {
    if (!CONFIG_LISTS.has(groupKey)) return [];
    const layout = slotLayoutOf(item, groupKey).extra;
    const out = [];
    (item.Configs || []).forEach((c, ci) => {
      const refs = (c && c.Upgrades) || [];
      if (!refs.some(Boolean)) return;
      // mods[k] is the game's slot k + 1 (left to right, top row first).
      // (s57, checked in the game) A companion has ten mod slots, and the file lists all ten in reverse of the game's
      // grid as it does a weapon's eight: a Helminth Charger's file order Link Fiber ... Fetch, Trample reads in the game
      // Trample, Fetch, ... Link Fiber (two rows of five); a Helios' Investigator and Guardian (the file's last two) lead.
      // (2026-12-19) The same goes for every item with more than eight mod slots, by its real count: a Hound or Kavat
      // that is part of a Warframe (Brysko's Laika: a SpecialItem in a /Hound/ or /Kavat/ folder, not its weapon) has
      // ten, a Necramech twelve, the whole list reversed (file place 0 is the game's last slot). Before, only eight were
      // reversed and the rest kept in `extra` in file order. [The Necramech's order follows the companions'; not yet
      // seen on a game screenshot.]
      const slots = modSlotCount(item, groupKey);
      const cfg = { config: ci, name: (c && typeof c.Name === 'string' && c.Name.trim()) ? c.Name.trim().slice(0, 40) : null, mods: new Array(slots).fill(null), exilus: null, stance: null, aura: null, arcanes: [], missing: 0 };
      // The Helminth ability this config puts in a slot (AbilityOverride: Index 0-3 is the slot).
      const ov = c && c.AbilityOverride;
      if (ov && ov.Ability) cfg.helminth = { ability: names ? names.ability(ov.Ability) : ov.Ability, slot: (Number(ov.Index) || 0) + 1 };
      refs.forEach((ref, i) => {
        if (!ref) return;
        // A place holds the id of one of your mods, or the mod's own game path: an unranked mod the game keeps only
        // as a count (seen on the owner's Parazon, 2026-11-27, read only: five of six places are paths).
        const u = index.get(ref) || (typeof ref === 'string' && /^\/Lotus\/[A-Za-z0-9_/]{1,200}$/.test(ref) ? { type: ref, rank: 0, riven: null } : null);
        if (!u) { cfg.missing++; return; }
        const slot = { type: u.type, rank: u.rank, riven: u.riven };
        // (The two Peculiar mods live under /CosmeticEnhancers/Peculiars/ and are mods, not arcanes.)
        if (/\/CosmeticEnhancers\/(?!Peculiars\/)/.test(u.type)) cfg.arcanes.push(slot);
        else if (i < slots) cfg.mods[slots - 1 - i] = slot;
        else { const role = layout[i - slots]; if (role) cfg[role] = slot; else (cfg.extra = cfg.extra || []).push(slot); }
      });
      out.push(cfg);
    });
    return out;
  }

  function arsenal(inv, names, eeXp) {
    // Mastery XP by item type. (Bug hunt 2026-12-17, BH-002) An item is mastered when that XP has reached its top
    // rank, as Lugh counts it (engine/progress.js). Before, any entry here counted, and the file lists every item that
    // ever gained XP, so items still levelling were called mastered. The file's own list is used rather than the
    // item's XP, which a Forma sets back to 0.
    const masteryXp = new Map();
    for (const x of inv.XPInfo || []) if (x && typeof x.ItemType === 'string') masteryXp.set(x.ItemType, Math.max(masteryXp.get(x.ItemType) || 0, Number(x.XP) || 0));
    const incarnon = new Map((inv.EvolutionProgress || []).map(e => [e.ItemType, e.Rank]));
    const index = upgradeIndex(inv);
    const out = [];
    for (const g of groups()) {
      for (const item of Array.isArray(inv[g.key]) ? inv[g.key] : []) {
        // (One item the file holds in a shape nobody expects is left out; the rest of the arsenal is still read.)
        try {
        if (typeof item.ItemType !== 'string') continue;
        const configs = Array.isArray(item.Configs) ? item.Configs : [];
        const helminth = configs.map(c => c && c.AbilityOverride).filter(Boolean)
          .map(o => ({ ability: names.ability(o.Ability), slot: (Number(o.Index) || 0) + 1 }));
        // A modular weapon (Kitgun, Zaw, Amp, K-Drive, MOA...) is one generic item type plus its parts (ModularParts):
        // unnamed, the game calls it by its main part (a Kitgun by its chamber, a Zaw by its strike, an Amp by its
        // prism: the part under /Barrel/ or /Tip/; a MOA or Hound by its head, a K-Drive by its board; else the first part
        // the game data names). (2026-12-19) A Predasite or Vulpaphyla is built from an antigen and a mutagen, but the
        // game names it after its own type, which DE's export names ("Sly Vulpaphyla", not its antigen's name): an item
        // with a name of its own and no head, barrel, tip or board among its parts keeps its own name; its parts are
        // still listed.
        const parts = (Array.isArray(item.ModularParts) ? item.ModularParts : []).filter(p => typeof p === 'string').map(p => ({ type: p, name: names.name(p) })).filter(p => p.name);
        // (2026-12-19, review) An Amp by its prism wherever DE files it: the Mote Amp's is SentTrainingAmplifier/
        // SentAmpTrainingBarrel ("Mote Prism"), not under /Barrel/, so it was named by its first part, "Mote Brace".
        const ampPrism = g.key === 'OperatorAmps' ? parts.find(p => / Prism$/.test(p.name) || /AmpTrainingBarrel$/.test(p.type)) || null : null;
        const mainPart = ampPrism || parts.find(p => /\/(Barrel|Tip|Tips)\/|PetPartHead|PetHead|Deck$/.test(p.type)) || (names.name(item.ItemType) ? null : parts[0] || null);
        // A whole Amp, which the wiki's Amp table lists as one row ("Mote Amp") and PantheonAmp.fromOwned works out whole,
        // is built of its own three parts, all of one name ("Mote Prism", "Mote Scaffold", "Mote Brace"); no Amp put
        // together from other parts is: it is called "<name> Amp", as the game does.
        const ampStem = ampPrism ? ampPrism.name.replace(/ Prism$/, '') : '';
        const wholeAmp = ampStem && ampStem !== ampPrism.name && parts.length > 1 && parts.every(p => p.name.replace(/ (Prism|Scaffold|Brace)$/, '') === ampStem) ? ampStem + ' Amp' : '';
        // (DE's export names an Arch-melee with "<ARCHWING> " in front: taken off.)
        const itemName = String(wholeAmp || (mainPart && mainPart.name) || names.name(item.ItemType) || (g.key === 'OperatorAmps' ? 'Amp' : tail(item.ItemType))).replace(/^<ARCHWING> /, '');
        const cap = maxRankOf(item, g.key, itemName);
        // (2026-12-19, review) A companion that is part of a Warframe (Brysko's Laika, Khora's Venari: a SpecialItem with ten
        // mod slots, modSlotCount) ranks as a companion, 1000 x rank squared, not as an exalted weapon (500). The WARFRAME
        // Wiki's Affinity page (https://wiki.warframe.com/w/Affinity, Level Requirements, read 2026-12-19, [S]): "a Warframe
        // or Companion needs 1000 x level2 Affinity in total", a weapon half that; its Companion page names Venari and
        // Laika as companions that are part of a Warframe's kit.
        const perRank = g.key === 'SpecialItems' && modSlotCount(item, g.key) === 10 ? 1000 : g.xp;
        const xpBase = Number(item.XP) || 0, xpGain = eeXp ? Number(eeXp[oid(item.ItemId)]) || 0 : 0;
        const xpNow = xpGain > 0 ? Math.max(xpBase, Math.min(xpBase + xpGain, perRank * cap * cap)) : xpBase;
        out.push({
          // (2026-12-19, walkthrough fixes) A beast's claws (Venari's too) are kept with the exalted items (SpecialItems)
          // but are a companion's weapon: grouped as one, not as Exalted.
          group: g.key === 'SpecialItems' && /\/Pets\/BeastWeapons\//.test(String(item.ItemType || '')) ? 'Companion weapon' : g.label, source: g.key, type: item.ItemType,
          name: itemName, maxRank: cap,
          // (a modular weapon's parts by name, main part first; a Predasite's or Vulpaphyla's in file order; [] for any other item)
          parts: mainPart ? [mainPart.name].concat(parts.filter(p => p !== mainPart).map(p => p.name)) : parts.map(p => p.name),
          // (the game id whose picture stands for the item: a modular weapon's main part, else the item itself)
          picture: mainPart ? mainPart.type : item.ItemType,
          // Lich/Sister weapons store "<game text key>|NAME"; only the name part is meant for people.
          customName: item.ItemName ? String(item.ItemName).split('|').pop() : null,
          // (s59, plan 43) XP EE.log saw since the copy, up to the rank cap: an estimate (a Forma since the copy, which
          // the log never shows, would make it too high until the next copy).
          rank: rankOf(xpNow, perRank, cap), xp: xpNow, xpFromLog: xpNow - xpBase,
          // (2026-12-19, data convergence step 1b) Mastered by the one rule (PantheonProgress.arsenalRule / isMastered),
          // the same Lugh, Muninn and the helper count by.
          mastered: masteredByRule(Math.max(masteryXp.get(item.ItemType) || 0, xpNow), { source: g.key, name: itemName, upgradeType: item.UpgradeType, perRank }),
          forma: Number(item.Polarized) || 0,
          // Slot polarities Forma set, as the file lists them ({ Slot, Value }); engine/capacity.js turns them into the game's slots.
          polarity: (Array.isArray(item.Polarity) ? item.Polarity : []).filter(p => p && Number.isInteger(p.Slot) && typeof p.Value === 'string').map(p => ({ Slot: p.Slot, Value: p.Value })),
          features: features(item.Features),
          shards: shards(item),
          lens: lensOf(item.FocusLens),
          invigoration: invigoration(item),
          valence: valence(item),
          helminth: helminth.length ? helminth[0] : null,
          incarnonRank: incarnon.has(item.ItemType) ? incarnon.get(item.ItemType) : null,
          // The Incarnon evolutions chosen on this weapon, as the game keeps them: one digit per evolution (the first
          // is Evolution I), the chosen option counted from 0 (PantheonIncarnon.fromSkillTree reads it).
          skillTree: typeof item.SkillTree === 'string' && /^\d{1,8}$/.test(item.SkillTree) ? item.SkillTree : null,
          id: (item.ItemId && (item.ItemId.$oid || item.ItemId.$id)) || null,
          // (s58, plan 39 B) Config slots: every item has 3 of each kind; ModSlotPurchases and
          // CustomizationSlotPurchases count the ones bought (read on a real file: an item with 2 bought has 5
          // Configs). null when none were bought.
          configSlots: (Number(item.ModSlotPurchases) > 0 || Number(item.CustomizationSlotPurchases) > 0)
            ? { mods: 3 + (Number(item.ModSlotPurchases) || 0), modsBought: Number(item.ModSlotPurchases) || 0,
                looks: 3 + (Number(item.CustomizationSlotPurchases) || 0), looksBought: Number(item.CustomizationSlotPurchases) || 0 }
            : null,
          // (s58, plan 39 B) A weapon with a second mode is two items that name each other (AltWeaponModeId = the
          // other one's ItemId, e.g. a rifle and its bayonet): the other item's id, or null.
          altMode: (item.AltWeaponModeId && (item.AltWeaponModeId.$oid || item.AltWeaponModeId.$id)) || null,
          builds: equipped(item, g.key, index, names)
        });
        } catch (e) { /* left out */ }
      }
    }
    // (2026-12-19, polish pass) Kinds in the game's own Arsenal order (Warframes, Primary, Secondary, Melee, then the
    // rest as GROUP_LISTS lists them), names A to Z within each: alphabetical kinds put Melee first and Warframes after it.
    const kindOrder = new Map();
    groups().forEach((g, i) => { if (!kindOrder.has(g.label)) kindOrder.set(g.label, i); });
    const at = g => (kindOrder.has(g) ? kindOrder.get(g) : groups().length);
    return out.sort((a, b) => at(a.group) - at(b.group) || a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
  }

  // (s57) Ayatan sculptures and stars (FusionTreasures): each kind with its count and the sockets filled (Sockets, a
  // bit for each socket; which bits are Amber and which Cyan is not known, so only how many are filled is kept).
  function ayatans(inv, names) {
    const bits = v => { let n = 0, x = Number(v) >>> 0; while (x) { n += x & 1; x >>>= 1; } return n; };
    return (Array.isArray(inv.FusionTreasures) ? inv.FusionTreasures : []).filter(e => e && typeof e.ItemType === 'string')
      .map(e => ({ type: e.ItemType, name: names.label(e.ItemType), count: Number(e.ItemCount) || 0, filled: bits(e.Sockets) }));
  }
  function countsFrom(list, names) {
    return (list || []).filter(e => e && e.ItemType).map(e => ({ type: e.ItemType, name: names.label(e.ItemType), count: Number(e.ItemCount) || 0 }));
  }

  function upgrades(inv, names) {
    const mods = new Map();
    const rivens = [];
    // (s57) added: when the newest copy at each rank was got (unix seconds, the first 8 hex digits of its ItemId or of
    // the stack's LastAdded id): the game's SORT BY RECENT, newest first. groups: the cards the game's Mods screen
    // shows for the mod: the unranked stack (RawUpgrades) and, apart from it, the copies with their own ItemId at each
    // rank (seen in the game's Mods screen, 2026-12-06), and an unranked copy fitted in a build (below):
    // [{ rank, count, added, stack, installed }].
    const added = (id) => { const h = String((id && (id.$oid || id.$id)) || id || ''); return /^[0-9a-f]{8}/i.test(h) ? parseInt(h.slice(0, 8), 16) : 0; };
    // (s57) The copies the game marks installed (a mark under the card, the owner: "that copy of that mod is installed"):
    // the ItemIds and game paths any build uses (Configs[].Upgrades, any item). Each is a card of its own, a ranked copy
    // (its ItemId) or an unranked one (the build names it by path; it stays in the RawUpgrades stack). Checked on
    // 2026-12-06 on four mods against the game. Not explained: of two maxed copies of one mod, both in many builds by
    // the file, the game marked one (it is not the loadout in use).
    const usedIds = new Set(), usedPaths = new Set();
    for (const list of Object.values(inv)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) for (const c of (item && Array.isArray(item.Configs) ? item.Configs : [])) {
        for (const ref of (c && Array.isArray(c.Upgrades) ? c.Upgrades : [])) {
          if (typeof ref !== 'string' || !ref) continue;
          if (/^\/Lotus\//.test(ref)) usedPaths.add(ref); else usedIds.add(ref);
        }
      }
    }
    const add = (type, rank, count, when, stack, installed) => {
      const isArcane = /\/CosmeticEnhancers\/(?!Peculiars\/)/.test(type);
      if (!mods.has(type)) mods.set(type, { type, name: names.label(type), kind: isArcane ? 'Arcane' : 'Mod', ranks: {}, added: {}, groups: [] });
      const m = mods.get(type);
      m.ranks[rank] = (m.ranks[rank] || 0) + count;
      if (when > (m.added[rank] || 0)) m.added[rank] = when;
      let g = m.groups.find(x => x.rank === rank && x.stack === !!stack && !!x.installed === !!installed);
      if (!g) m.groups.push(g = installed ? { rank, count: 0, added: 0, stack: false, installed: true } : { rank, count: 0, added: 0, stack: !!stack });
      g.count += count; if (when > g.added) g.added = when;
    };
    for (const u of inv.Upgrades || []) {
      if (!u || !u.ItemType) continue;
      const fp = parseJson(u.UpgradeFingerprint);
      if (/\/Randomized\//.test(u.ItemType)) {
        rivens.push({
          type: tail(u.ItemType).replace(/RandomModRare$/, '').replace(/^Lotus|^Player/, ''),
          weapon: fp.compat ? names.label(fp.compat) : null,
          compat: fp.compat || null, itemType: u.ItemType, id: (u.ItemId && (u.ItemId.$oid || u.ItemId.$id)) || null,
          veiled: !!fp.challenge,
          challenge: fp.challenge ? { progress: fp.challenge.Progress, required: fp.challenge.Required } : null,
          added: added(u.ItemId), rank: orNull(fp.lvl), rerolls: orNull(fp.rerolls), mr: orNull(fp.lvlReq), polarity: fp.pol || null,
          buffs: (fp.buffs || []).map(b => ({ tag: b.Tag, roll: Math.round(100 * Number(b.Value) / ROLL_MAX), u: Number(b.Value) / ROLL_MAX })),
          curses: (fp.curses || []).map(b => ({ tag: b.Tag, roll: Math.round(100 * Number(b.Value) / ROLL_MAX), u: Number(b.Value) / ROLL_MAX }))
        });
        continue;
      }
      const uid = u.ItemId && (u.ItemId.$oid || u.ItemId.$id);
      add(u.ItemType, Number(fp.lvl) || 0, 1, added(u.ItemId), false, !!uid && usedIds.has(uid));
    }
    // (s57) Veiled Rivens no challenge has been taken on yet are kept as stacks in RawUpgrades (the game's "Melee Riven
    // Mod" and its count); only those under way or unveiled are Upgrades. Both are counted, apart from the Rivens list.
    const veiled = new Map();
    for (const r of inv.RawUpgrades || []) {
      if (!r || !r.ItemType) continue;
      if (/\/Randomized\//.test(r.ItemType)) {
        const v = veiled.get(r.ItemType) || { count: 0, added: 0 };
        v.count += Number(r.ItemCount) || 0; v.added = Math.max(v.added, added(r.LastAdded)); veiled.set(r.ItemType, v);
        continue;
      }
      add(r.ItemType, 0, Number(r.ItemCount) || 0, added(r.LastAdded), true);
    }
    // (s57, the owner: the game's mark under a card "means that copy of that mod is installed") An unranked copy fitted
    // in a build stays in its RawUpgrades stack, and the build's slot names the mod by its path, not an ItemId. The
    // game shows that copy as a card of its own (a lone "1" beside the stack), once however many builds and
    // items use it (one copy may be fitted in many). The stack keeps the rest.
    for (const type of usedPaths) {
      const m = mods.get(type), st = m && m.groups.find(g => g.stack);
      if (!st || st.count < 1) continue;
      st.count -= 1;
      m.groups.push({ rank: 0, count: 1, added: st.added, stack: false, installed: true });
      if (!st.count) m.groups.splice(m.groups.indexOf(st), 1);
    }
    const list = [...mods.values()].map(m => {
      const copies = Object.values(m.ranks).reduce((s, n) => s + n, 0);
      const best = Math.max(...Object.keys(m.ranks).map(Number));
      return Object.assign(m, { copies, bestRank: best });
    }).sort((a, b) => a.name.localeCompare(b.name));
    return { mods: list, rivens, veiledRivens: [...veiled].map(([itemType, v]) => ({ itemType, count: v.count, added: v.added })) };
  }

  // The Railjack's reactors (session s31): repaired components are CrewShipWeaponSkins entries whose ItemType is
  // /Lotus/Upgrades/Skins/RailJack/Reactor<House><Tier> (House spelled Zekti / Lavan / Vidar / Sigma; Tier A = Mk I,
  // B = Mk II, C = Mk III) with an UpgradeFingerprint like a riven's: buffs [{ Tag: PowerStr | PowerRange |
  // PowerDuration, Value: 0..0x3FFFFFFF }]. The fitted one is the reactor among CrewShips[0].Configs[0].Skins (ids).
  // Each roll is returned as a fraction of the most it can be (Value / 0x3FFFFFFF, read like riven values: assumed,
  // checked only at the maximum); PantheonAbilities.railjackStats places it in the wiki's range for that House and Mk.
  const REACTOR_HOUSE = { Zekti: 'Zetki', Zetki: 'Zetki', Lavan: 'Lavan', Vidar: 'Vidar', Sigma: 'Sigma' };
  const REACTOR_MARK = { A: 'Mk I', B: 'Mk II', C: 'Mk III' };
  const REACTOR_TAG = { PowerStr: 'strength', PowerRange: 'range', PowerDuration: 'duration' };   // ROLL_MAX: top of this file
  function railjack(inv) {
    const reactors = [];
    for (const e of inv.CrewShipWeaponSkins || []) {
      const m = /\/Reactor([A-Za-z]+?)([ABC])?$/.exec(String(e.ItemType || ''));
      if (!m) continue;
      let fp = e.UpgradeFingerprint;
      if (typeof fp === 'string') { try { fp = JSON.parse(fp); } catch (err) { fp = null; } }
      const rolls = {};
      for (const b of (fp && fp.buffs) || []) {
        const k = REACTOR_TAG[b.Tag];
        if (k && rollOf(b.Value) != null) rolls[k] = rollOf(b.Value);
      }
      reactors.push({ id: oid(e.ItemId) || null, itemType: e.ItemType, house: REACTOR_HOUSE[m[1]] || m[1], mark: m[2] ? REACTOR_MARK[m[2]] : 'starter', rolls,
        trait: fp && Number.isFinite(Number(fp.SubroutineIndex)) ? Number(fp.SubroutineIndex) : null });
    }
    const ship = (inv.CrewShips || [])[0];
    const fittedIds = new Set(((ship && ship.Configs && ship.Configs[0] && ship.Configs[0].Skins) || []).map(oid).filter(Boolean));
    const fitted = reactors.find(r => r.id && fittedIds.has(r.id)) || null;
    // (s57) The other parts the same way: Shield Array (ShieldMax, ShieldRegenDelay, ShieldRegenRate), Engines
    // (EngineSpeed, BoostSpeed) and Plating, "HullMaterials" in DE's names (Hull, Armour); each roll a fraction of its
    // range, as the reactor's. The fitted one of each kind is among the ship's Skins.
    const PART = { ShieldArray: 'shield', Engines: 'engines', HullMaterials: 'plating' }, parts = [];
    for (const e of inv.CrewShipWeaponSkins || []) {
      const m = /\/(ShieldArray|Engines|HullMaterials)([A-Za-z]+?)([ABC])?$/.exec(String(e.ItemType || ''));
      if (!m) continue;
      let fp = e.UpgradeFingerprint;
      if (typeof fp === 'string') { try { fp = JSON.parse(fp); } catch (err) { fp = null; } }
      const rolls = {};
      for (const b of (fp && fp.buffs) || []) if (b && typeof b.Tag === 'string' && rollOf(b.Value) != null) rolls[b.Tag] = rollOf(b.Value);
      const id = oid(e.ItemId) || null;
      parts.push({ id, part: PART[m[1]], itemType: e.ItemType, house: REACTOR_HOUSE[m[2]] || m[2], mark: m[3] ? REACTOR_MARK[m[3]] : 'starter', rolls, fitted: !!(id && fittedIds.has(id)) });
    }
    // Its guns (CrewShipWeapons): each with its innate bonus (InnateDamage or InnateFireRate, a roll like the parts'),
    // and the seat each is fitted in (the ship's Weapon: PILOT PRIMARY_A the pilot's gun, SECONDARY_A the ordnance,
    // PORT_GUNS and STARBOARD_GUNS PRIMARY_A the two turrets).
    const guns = [];
    for (const g of inv.CrewShipWeapons || []) {
      let fp = g.UpgradeFingerprint;
      if (typeof fp === 'string') { try { fp = JSON.parse(fp); } catch (err) { fp = null; } }
      const b = ((fp && fp.buffs) || []).find(x => x && typeof x.Tag === 'string' && Number.isFinite(Number(x.Value)));
      guns.push({ id: oid(g.ItemId) || null, type: String(g.ItemType || ''), innate: b && rollOf(b.Value) != null ? { tag: b.Tag, roll: rollOf(b.Value) } : null });
    }
    const seats = {};
    const W = (ship && ship.Weapon) || {};
    for (const [group, seat] of [['PILOT', 'PRIMARY_A'], ['PILOT', 'SECONDARY_A'], ['PORT_GUNS', 'PRIMARY_A'], ['STARBOARD_GUNS', 'PRIMARY_A']]) {
      const s = W[group] && W[group][seat];
      if (s) seats[group === 'PILOT' ? (seat === 'PRIMARY_A' ? 'pilot' : 'ordnance') : group === 'PORT_GUNS' ? 'port' : 'starboard'] = { id: oid(s.ItemId) || null, type: String(s.ItemType || '') };
    }
    // (2026-12-19, the owner: "the railjack screen not loading my configs or stats") The Plexus's mods: the first
    // config of CrewShipHarnesses[0] (the one the ship's own parts are read from too), its Upgrades the ids of the fitted
    // mods in the game's slot order (seen so: three Battle, three Tactical, then nine Integrated with the aura among
    // them). [{ at (the slot's place in that list), type, rank }]; null when the account has no Plexus list.
    const harness = Array.isArray(inv.CrewShipHarnesses) ? inv.CrewShipHarnesses[0] : null;
    let plexus = null;
    if (harness) {
      const index = upgradeIndex(inv), ups = (harness.Configs && harness.Configs[0] && Array.isArray(harness.Configs[0].Upgrades)) ? harness.Configs[0].Upgrades : [];
      plexus = [];
      ups.forEach((ref, at) => { const u = ref && index.get(oid(ref)); if (u) plexus.push({ at, type: u.type, rank: u.rank }); });
    }
    return { hasShip: !!ship, reactors: reactors.map(r => Object.assign({}, r, { fitted: r === fitted })), fitted, parts, guns, seats, plexus };
  }

  // (s54) What the Operator has fitted, for the Operator tab:
  //   artifacts: [{ type, school, configs: [{ config, mods: [{ type, rank }], arcane: { type, rank } | null }] }]
  //     (the Tektolyst Artifacts: five mods and one arcane a config; empty configs left out),
  //   artifactConfig: { <school>: the config that school's loadout uses } (FocusLoadouts),
  //   arcanes: [{ type, rank }] (the Operator's or, when the Drifter is in use, the Drifter's arcanes, from the
  //     loadout the game has on), amp: the id of the Amp that loadout carries, ampConfig: its config.
  const ARTIFACT_SCHOOL = /\/Antiques\/(Madurai|Naramon|Vazarin|Zenurik|Unairu|Uniaru|Zanurik)/;
  function operatorGear(inv) {
    const index = upgradeIndex(inv), oidOf = v => (v && (v.$oid || v.$id)) || (typeof v === 'string' ? v : '');
    const slot = ref => { const u = ref && index.get(ref); return u ? { type: u.type, rank: u.rank } : null; };
    const isArcane = s => /\/CosmeticEnhancers\//.test(s.type);
    const artifacts = (Array.isArray(inv.Antiques) ? inv.Antiques : []).filter(a => a && typeof a.ItemType === 'string').map(a => {
      const m = ARTIFACT_SCHOOL.exec(a.ItemType), school = m ? { Uniaru: 'Unairu', Zanurik: 'Zenurik' }[m[1]] || m[1] : '';
      // (s57) Each mod keeps its slot: `at`, its place in the config's list (0 to 4; the arcane is the sixth). Each
      // school's artifact places its five slots its own way on the game's screen (hephaestus-operator.js).
      const configs = (a.Configs || []).map((c, ci) => { const all = ((c && c.Upgrades) || []).map((ref, at) => { const s = slot(ref); return s ? Object.assign(s, { at }) : null; }), got = all.filter(Boolean);
        return { config: ci, mods: got.filter(s => !isArcane(s) && s.at < 5).slice(0, 5), arcane: got.find(isArcane) || null }; }).filter(c => c.mods.length || c.arcane);
      return { type: a.ItemType, school, configs };
    });
    const artifactConfig = {};
    for (const f of Array.isArray(inv.FocusLoadouts) ? inv.FocusLoadouts : []) {
      const sc = f && Object.entries(FOCUS_PATH).find(([k]) => new RegExp('/Focus/' + k + '/').test(f.FocusAbility || ''));
      if (sc) artifactConfig[sc[1]] = Number(f.Preset && f.Preset.mod) || 0;
    }
    const adult = inv.UseAdultOperatorLoadout === true, presets = inv.LoadOutPresets || {}, preset = ((adult ? presets.OPERATOR_ADULT : presets.OPERATOR) || [])[0] || {};
    const loadouts = (adult ? inv.AdultOperatorLoadOuts : inv.OperatorLoadOuts) || [], on = loadouts[Number(preset.s && preset.s.cus) || 0] || null;
    return { artifacts, artifactConfig, drifter: adult, arcanes: ((on && on.Upgrades) || []).map(slot).filter(Boolean).filter(isArcane).slice(0, 2),
      amp: oidOf(preset.l && preset.l.ItemId) || null, ampConfig: Number(preset.l && preset.l.mod) || 0 };
  }

  function summary(inv, names) {
    const foundry = inv.InfestedFoundry || {};
    const focusXp = inv.FocusXP || {};
    const activeSchool = Object.entries(FOCUS_PATH).find(([k]) => new RegExp('/' + k + '/').test(inv.FocusAbility || ''));
    return {
      mr: orNull(inv.PlayerLevel),
      // (s57) the glyph the player has chosen in the game (a /Lotus/... id), for the home page; '' when none.
      glyph: typeof inv.ActiveAvatarImageType === 'string' && /^\/Lotus\/[A-Za-z0-9_/]{1,200}$/.test(inv.ActiveAvatarImageType) ? inv.ActiveAvatarImageType : '',
      credits: Number(inv.RegularCredits) || 0,
      endo: Number(inv.FusionPoints) || 0,
      platinum: (Number(inv.PremiumCredits) || 0) + (Number(inv.PremiumCreditsFree) || 0),
      // (the number of things that ever gained mastery XP; how many are mastered needs the game data: Lugh's count)
      levelled: (inv.XPInfo || []).length,
      questsDone: (inv.QuestKeys || []).filter(q => q.Completed).length,
      helminth: {
        xp: Number(foundry.XP) || 0,
        // Secretion counts are tenths of a percent of the tank (the reader layer's secretionPercent).
        secretions: (foundry.Resources || []).map(r => ({ name: tail(r.ItemType).replace(/^Helminth/, ''), type: r.ItemType, count: Number(r.Count) || 0, percent: READER ? READER.secretionPercent(r.Count) : (Number(r.Count) || 0) / 10 })),
        subsumed: (foundry.ConsumedSuits || []).map(s => names.name(s.s) || tail(s.s)),
        invigorationOffers: (foundry.InvigorationSuitOfferings || []).map(base => names.frameOfBase(base) || tail(base).replace(/BaseSuit$/, '')),
        // s47: the same offers as the game's own ids, for the prediction lookup and its checks (invigorations.js).
        invigorationOfferTypes: (foundry.InvigorationSuitOfferings || []).filter(base => typeof base === 'string'),
        invigorationWeek: Number.isFinite(Number(foundry.InvigorationIndex)) && foundry.InvigorationIndex != null ? Number(foundry.InvigorationIndex) : null,
        invigorationsApplied: orNull(foundry.InvigorationsApplied)
      },
      focus: {
        active: activeSchool ? activeSchool[1] : null,
        points: Object.entries(focusXp).map(([k, v]) => ({ school: FOCUS[k] || k, points: Number(v) || 0 })),
        waysUnlocked: (inv.FocusUpgrades || []).length,
        // (s54) Each unlocked way: its game id, its rank (0 is the first) and whether it is a waybound made
        // universal, which then counts under every school (PantheonAmp.focusWays).
        // (s57) null when the read has no Focus list at all (not known), [] when it has one with nothing unlocked
        ways: !Array.isArray(inv.FocusUpgrades) ? null : inv.FocusUpgrades.filter(u => u && typeof u.ItemType === 'string').map(u => ({ id: u.ItemType, level: Number(u.Level) || 0, universal: u.IsUniversal === true }))
      },
      operator: operatorGear(inv),
      railjack: railjack(inv),
      intrinsics: Object.entries(inv.PlayerSkills || {}).filter(([k]) => INTRINSICS[k]).map(([k, v]) => ({ name: INTRINSICS[k], rank: Number(v) || 0 })),
      intrinsicPoints: intrinsicPoints(inv),
      // (s58, plan 39 B) Free slots per kind, trades left today (as of the read; the game resets it daily) and the
      // syndicate the player is pledged to. null when the account file has none (read before Pantheon kept them).
      slots: slotBins(inv),
      tradesLeft: inv.TradesRemaining != null && Number.isFinite(Number(inv.TradesRemaining)) ? Number(inv.TradesRemaining) : null,
      pledged: typeof inv.SupportedSyndicate === 'string' && inv.SupportedSyndicate ? syndicateName(inv.SupportedSyndicate) : null,
      standing: (inv.Affiliations || []).map(a => ({
        name: syndicateName(a.Tag),
        rank: orNull(a.Title), standing: Number(a.Standing) || 0
      })).sort((x, y) => x.name.localeCompare(y.name))
    };
  }

  // A date as the game's files write it ({ $date: { $numberLong: "..." } }) -> unix ms, or 0.
  // (s57) The player's own boosters and Relay blessings: the inventory's Boosters list, one entry per kind ever used,
  // kept after it has run out ({ ItemType: "/Lotus/Types/Boosters/AffinityBooster", ExpiryDate: unix seconds }; a
  // $date or a number in ms is read too). [{ type, to (unix ms) }]; PantheonBoosters says which are running.
  function boosters(inv) {
    return (inv.Boosters || []).filter(b => b && typeof b.ItemType === 'string' && b.ItemType).map(b => {
      const raw = b.ExpiryDate, n = raw && raw.$date ? dateMs(raw) : Number(raw);
      const to = !Number.isFinite(n) || n <= 0 ? 0 : raw && raw.$date ? n : n < 1e11 ? n * 1000 : n;
      return { type: b.ItemType, to };
    });
  }
  function dateMs(v) { const n = v && v.$date ? Number(v.$date.$numberLong != null ? v.$date.$numberLong : v.$date) : Number(v); return Number.isFinite(n) && n > 0 ? n : 0; }

  // A copy of the inventory with every list a list of what it should hold (s48 audit: one empty entry in a list, as a
  // damaged or half-written file can have, stopped the whole account from being read): a list that holds records keeps
  // only its records, any other list only its values; everything else is kept as it is.
  // The same holds for the lists inside records (a Warframe's configs keep their places: an empty config stays).
  function tidyList(v, key) {
    // Lists read by place keep every place: a Warframe's configs, its shard slots, a config's mod ids, and lists of
    // ids such as the loadouts in use (CurrentLoadOutIds: the first is the Warframe loadout).
    if (key === 'Configs' || key === 'ArchonCrystalUpgrades' || /Ids$/.test(key || '') || (key === 'Upgrades' && v.every(x => x == null || typeof x !== 'object'))) return v.map(x => (x && typeof x === 'object' ? tidyValue(x) : x));
    const records = v.some(x => x && typeof x === 'object');
    return v.filter(x => (records ? x && typeof x === 'object' : x != null)).map(x => tidyValue(x));
  }
  function tidyValue(v, key) {
    if (Array.isArray(v)) return tidyList(v, key);
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) out[k] = tidyValue(x, k);
    return out;
  }
  function tidy(inv) { return tidyValue(inv && typeof inv === 'object' && !Array.isArray(inv) ? inv : {}); }
  // opts (optional): { guess(id) } a guessed name for what the catalogue does not name (PantheonNamer, s57).
  // (s59, plan 43) What EE.log saw after the copy was taken (the helper's baseline `eelogSince`), laid over a copy
  // of the inventory's weekly records, so every screen reads one picture. Rules (plan 43): only events after the
  // copy; nothing that lowers what the copy says; one entry per periodic mission and period, as the game keeps it.
  // - the Descendia: this week's record per mode gets the log's highest checkpoint (made when the copy has none yet);
  // - sortie and Archon Hunt missions won: added to CompletedSorties ("<node>_<id>", the copy's own form);
  // - periodic missions won (Steel Path incursions, Maroo, Clem, elite alerts): kept only when the copy has no
  //   completion of that tag in the same period (a day, a week or an hour, by the mission's cooldown).
  // Item XP is added where the arsenal is read (buildAccount's opts.eelog). Returns { inv, applied }.
  function withEeLog(inventory, since) {
    const inv = Object.assign({}, inventory || {});
    const applied = { descent: [], sorties: 0, periodic: 0 };
    if (!since || typeof since !== 'object') return { inv, applied };
    const DAY = 86400000, WEEK = 7 * DAY;
    const monday = at => Math.floor((at - 4 * DAY) / WEEK) * WEEK + 4 * DAY;   // (1970-01-05 was a Monday)
    const stamp = ms => ({ $date: { $numberLong: String(ms) } });
    const descent = (Array.isArray(inv.DescentRewards) ? inv.DescentRewards : []).slice();
    for (const d of Array.isArray(since.descent) ? since.descent : []) {
      const at = Number(d.at) || 0, floor = Number(d.floor) || 0;
      if (!at || !floor || !/^DM_COH_(NORMAL|HARD)$/.test(d.category)) continue;
      const end = monday(at) + WEEK, i = descent.findIndex(r => r && r.Category === d.category && dateMs(r.Expiry) === end);
      if (i < 0) { descent.push({ Category: d.category, Expiry: stamp(end), FloorClaimed: floor, PendingRewards: [] }); applied.descent.push({ category: d.category, floor, from: 0 }); }
      else if ((Number(descent[i].FloorClaimed) || 0) < floor) { applied.descent.push({ category: d.category, floor, from: Number(descent[i].FloorClaimed) || 0 }); descent[i] = Object.assign({}, descent[i], { FloorClaimed: floor }); }
    }
    inv.DescentRewards = descent;
    const sorties = (Array.isArray(inv.CompletedSorties) ? inv.CompletedSorties : []).slice();
    for (const s of Array.isArray(since.sorties) ? since.sorties : []) {
      if (s && /^[A-Za-z0-9_]+_[0-9a-f]{24}$/.test(s.id) && !sorties.includes(s.id)) { sorties.push(s.id); applied.sorties++; }
    }
    inv.CompletedSorties = sorties;
    const periodic = (Array.isArray(inv.PeriodicMissionCompletions) ? inv.PeriodicMissionCompletions : []).slice();
    for (const p of (Array.isArray(since.periodic) ? since.periodic : []).slice().sort((a, b) => a.at - b.at)) {
      const at = Number(p.at) || 0, cd = (Number(p.cooldown) || 0) * 1000;
      if (!at || !p.tag) continue;
      const start = cd === WEEK ? monday(at) : cd > 0 ? Math.floor(at / cd) * cd : Math.floor(at / DAY) * DAY;
      const i = periodic.findIndex(x => x && (x.tag || x.Tag) === p.tag);
      if (i >= 0 && dateMs(periodic[i].date || periodic[i].Date) >= start) continue;
      const entry = { tag: p.tag, date: stamp(at) };
      if (i >= 0) periodic[i] = entry; else periodic.push(entry);
      applied.periodic++;
    }
    inv.PeriodicMissionCompletions = periodic;
    return { inv, applied };
  }

  // ---- Items bought or traded since the copy (2026-12-25) ----
  // The log says at once what was bought at a shop and what a trade gave and took; the copy says it only when AlecaFrame
  // writes the next one. gainsSince() works out what that does to the owned counts, withItems() lays it over a copy of
  // the inventory. Both are provisional: made anew from what the log saw after the copy each time the account is built,
  // so the next copy, which has them, takes their place and nothing counts twice. Never kept and never put in the history.
  // purchases: PantheonPurchases.assign()'s rows; trades: eelogSince.trades ([{ at, gave, got: [{ name, count, rank }] }]);
  // o: { idOf(name) -> id or null, known(id) }.
  // Returns { items: [{ id, rank, count (below 0: gone), atLeast, how: 'bought' | 'traded' }], unmatched: [name] }.
  // atLeast: how many were bought is not settled (the log never says it), so the count is the least it can be.
  const PACK = /\/(?:BoosterPacks?|Packages|Bundles?)\/|\b(?:Pack|Bundle|Collection)$/i;   // opened as it is bought: not a thing you hold
  const STACK_ID = /\/MiscItems\/|\/Resources\/|\/Restoratives\/|\/Upgrades\/(?:Mods|CosmeticEnhancers)\//;
  function amountIn(name) {
    const m = /^([\d,]+)\s*x?\s+\D/i.exec(String(name || '')) || /(?:\sx\s*|\(\s*x?\s*)([\d,]+)\s*x?\s*\)?$/i.exec(String(name || ''));
    return m ? Math.max(1, Number(m[1].replace(/,/g, '')) || 1) : 0;
  }
  function gainsSince(purchases, trades, o) {
    const items = [], unmatched = [], idOf = (o && o.idOf) || (() => null), known = (o && o.known) || (() => true);
    for (const r of purchases || []) {
      if (!r || r.outcome !== 'done') continue;
      const own = r.item ? global.PantheonCodex.idOf(r.item) : '';
      if (PACK.test(own) || PACK.test(String(r.name || ''))) continue;
      const id = own && known(own) ? own : own ? null : idOf(r.name);
      if (!id) { if (r.name) unmatched.push(String(r.name)); continue; }
      const stack = STACK_ID.test(id), amount = stack ? amountIn(r.name) : 0;
      items.push({ id, rank: 0, count: Math.max(1, Number(r.count) || 1) * (amount || 1), atLeast: !(r.match && r.match.state === 'matched') || (stack && !amount), how: 'bought' });
    }
    for (const t of trades || []) for (const [list, sign] of [[t && t.got, 1], [t && t.gave, -1]]) for (const x of Array.isArray(list) ? list : []) {
      if (!x || !x.name || !(Number(x.count) > 0)) continue;
      const id = idOf(x.name);
      if (!id) { unmatched.push(String(x.name)); continue; }
      items.push({ id, rank: Math.max(0, Number(x.rank) || 0), count: sign * Number(x.count), atLeast: false, how: 'traded' });
    }
    return { items, unmatched: unmatched.filter((n, i, a) => a.indexOf(n) === i) };
  }
  // Returns { inv, notes: Map(id -> { change, atLeast, how: [..] }) }: notes holds what was really laid (a count never
  // goes below none). Weapons, cosmetics and the like go into OtherHeld (held, with a count): a made-up weapon in its own
  // list would lack all that makes it one.
  function withItems(inventory, items) {
    const inv = Object.assign({}, inventory || {}), notes = new Map(), own = new Set();
    const listOf = name => { if (!own.has(name)) { inv[name] = Array.isArray(inv[name]) ? inv[name].slice() : []; own.add(name); } return inv[name]; };
    const at = (name, id) => (Array.isArray(inv[name]) ? inv[name] : []).findIndex(e => e && e.ItemType === id);
    const lay = (name, id, n) => {
      const i = at(name, id), was = i < 0 ? 0 : Number(inv[name][i].ItemCount) || 0, now = Math.max(0, was + n);
      if (now === was) return 0;
      const list = listOf(name);
      if (i < 0) list.push({ ItemType: id, ItemCount: now }); else if (now) list[i] = Object.assign({}, list[i], { ItemCount: now }); else list.splice(i, 1);
      return now - was;
    };
    for (const x of items || []) {
      if (!x || !x.id || !x.count) continue;
      let done = 0;
      if (/\/Upgrades\/(?:Mods|CosmeticEnhancers)\//.test(x.id)) {
        if (!x.rank) done = lay('RawUpgrades', x.id, x.count);
        else if (x.count > 0) { const list = listOf('Upgrades'); for (let i = 0; i < x.count; i++) list.push({ ItemType: x.id, UpgradeFingerprint: '{"lvl":' + x.rank + '}' }); done = x.count; }
        else for (let left = -x.count; left > 0; left--) {
          const i = (inv.Upgrades || []).findIndex(u => u && u.ItemType === x.id && Number(parseJson(u.UpgradeFingerprint).lvl) === x.rank);
          if (i < 0) break;
          listOf('Upgrades').splice(i, 1); done--;
        }
      } else {
        const name = ['MiscItems', 'Recipes', 'Consumables'].find(l => at(l, x.id) >= 0) || (/Blueprint$/.test(x.id) ? 'Recipes' : /\/Restoratives\//.test(x.id) ? 'Consumables'
          : /\/MiscItems\/|\/Resources\/|\/Projections\/|\/Recipes\/|\/WeaponParts\//.test(x.id) ? 'MiscItems' : null);
        if (name) done = lay(name, x.id, x.count);
        else if (x.count > 0) {
          const other = Object.assign({}, inv.OtherHeld), since = Object.assign({}, other.SinceCopy);
          since[x.id] = (since[x.id] || 0) + x.count; other.SinceCopy = since; inv.OtherHeld = other; done = x.count;
        }
      }
      if (!done) continue;
      const n = notes.get(x.id) || { change: 0, atLeast: false, how: [] };
      n.change += done; n.atLeast = n.atLeast || !!x.atLeast; if (!n.how.includes(x.how)) n.how.push(x.how);
      notes.set(x.id, n);
    }
    return { inv, notes };
  }
  // A note in words: "Includes at least 2 more, bought since AlecaFrame's copy (until its next copy)"; '' for none.
  function sinceText(note) {
    if (!note || (!note.change && !note.atLeast)) return '';
    const n = global.PantheonFormat.num(Math.abs(note.change));
    return 'Provisional: ' + (note.atLeast ? 'at least ' : '') + n + (note.change < 0 ? ' fewer' : ' more') + ' than AlecaFrame\'s copy, ' + note.how.join(' or ') + ' since then by the game\'s log. Its next copy decides.';
  }

  // (2026-12-19, data convergence step 3) The account record (the helper's Get-PantheonAccountRecord, from
  // /api/account/record) laid over the copy. The record has already chosen every value by one rule set (the copy as the
  // base; DE's profile and what EE.log saw since laid over it: a newer higher reading wins, a newer lower one never
  // lowers, an older higher one is a disagreement, a gap is filled), so this only writes its winners back into the
  // copy's own shape, the way PantheonDeCheck.fill and withEeLog did apart. A value the copy gave is there already. An
  // item or node the copy does not have and the catalogue does not know is not added (opts.knownItem, opts.knownNode).
  // Item XP from EE.log is not written into the item: it comes back as xp (item id -> XP gained), for buildAccount's
  // eelog.xp, which caps it at the item's rank and marks it as from the game's log. Returns
  // { inv, laid: { filled, eelog, descent, sorties, periodic, xp, behind }, record }; a record that is missing or not one
  // leaves the copy as it is (record: null).
  function fromRecord(inventory, record, opts) {
    const inv = Object.assign({}, inventory || {}), op = opts || {};
    const laid = { filled: 0, eelog: 0, descent: [], sorties: 0, periodic: 0, xp: {} };
    const fields = record && record.fields && typeof record.fields === 'object' && !Array.isArray(record.fields) ? record.fields : null;
    if (!fields) return { inv, laid, record: null };
    const knownItem = id => !op.knownItem || op.knownItem(id), knownNode = tag => !op.knownNode || op.knownNode(tag);
    const copy = record.copy && typeof record.copy === 'object' ? record.copy : {};
    // A record replayed from an older copy than the one laid here (the log not brought up to date yet) is not used:
    // its winners were chosen against values this copy has moved past (opts.copyAt: this copy's time).
    if (Number(op.copyAt) > 0 && !(Number(copy.at) >= Number(op.copyAt))) return { inv, laid: Object.assign(laid, { behind: true }), record: null };
    const fin = v => { const n = Number(v); return Number.isFinite(n) ? n : null; };
    const stamp = ms => ({ $date: { $numberLong: String(ms) } });
    // Lists are copied once, when first written to; an index by key is made then.
    const lists = {};
    const listOf = (name, keyOf) => {
      if (!lists[name]) { inv[name] = (Array.isArray(inv[name]) ? inv[name] : []).slice(); lists[name] = new Map(inv[name].map((x, i) => [x ? keyOf(x) : null, i])); }
      return { arr: inv[name], at: lists[name] };
    };
    const put = (name, keyOf, key, patch, make) => {
      const l = listOf(name, keyOf);
      if (l.at.has(key)) { const i = l.at.get(key); l.arr[i] = Object.assign({}, l.arr[i], patch); return true; }
      if (!make) return false;
      l.arr.push(make); l.at.set(key, l.arr.length - 1); return true;
    };
    let gear = null;   // item id -> the item, over every list whose items carry an id
    const gearIndex = () => {
      if (gear) return gear;
      gear = new Map();
      for (const k of Object.keys(inv)) if (Array.isArray(inv[k])) for (const it of inv[k]) if (it && it.ItemId) gear.set(oid(it.ItemId), it);
      return gear;
    };
    for (const name of Object.keys(fields)) {
      const f = fields[name];
      if (!f || typeof f !== 'object' || f.source == null || f.value == null) continue;
      if (copy.source && f.source === copy.source && fin(f.at) === fin(copy.at)) continue;   // the copy's own value: there already
      const bar = name.indexOf('|'), head = bar < 0 ? name : name.slice(0, bar), rest = bar < 0 ? '' : name.slice(bar + 1);
      const v = fin(f.value), fromLog = f.source === 'eelog';
      let done = false;
      if (head.startsWith('cur:') && bar < 0) {
        const key = head.slice(4);
        if (v != null && /^[A-Za-z]+$/.test(key)) { inv[key] = v; done = true; }
      } else if (head === 'xp' && /^[0-9a-f]{24}$/.test(rest) && v != null) {
        const it = gearIndex().get(rest);
        if (it && fromLog) { const gain = v - (Number(it.XP) || 0); if (gain > 0) { laid.xp[rest] = gain; done = true; } }
      } else if (head === 'mxp' && v != null && rest) {
        done = put('XPInfo', x => x.ItemType, rest, { XP: v }, knownItem(rest) ? { ItemType: rest, XP: v } : null);
      } else if ((head === 'node' || head === 'tier') && v != null && rest) {
        const patch = head === 'node' ? { Completes: v } : { Tier: v };
        done = put('Missions', x => x.Tag, rest, patch, knownNode(rest) ? Object.assign({ Tag: rest }, head === 'node' ? { Completes: v } : { Completes: 0, Tier: v }) : null);
      } else if ((head === 'standing' || head === 'title') && v != null && rest) {
        const patch = head === 'standing' ? { Standing: v } : { Title: v };
        done = put('Affiliations', x => x.Tag, rest, patch, Object.assign({ Tag: rest, Standing: 0, Title: 0 }, patch));
      } else if (head === 'descent' && v != null) {
        const m = /^(DM_COH_(?:NORMAL|HARD))\|(\d+)$/.exec(rest);
        if (m) {
          const end = Number(m[2]), was = (inv.DescentRewards || []).find(r => r && r.Category === m[1] && dateMs(r.Expiry) === end);
          done = put('DescentRewards', r => r.Category + '|' + dateMs(r.Expiry), rest, { FloorClaimed: v }, { Category: m[1], Expiry: stamp(end), FloorClaimed: v, PendingRewards: [] });
          if (done && fromLog) laid.descent.push({ category: m[1], floor: v, from: was ? Number(was.FloorClaimed) || 0 : 0 });
        }
      } else if (head === 'sortie' && /^[A-Za-z0-9_]+_[0-9a-f]{24}$/.test(rest)) {
        const l = Array.isArray(inv.CompletedSorties) ? inv.CompletedSorties : [];
        if (!l.includes(rest)) { inv.CompletedSorties = l.concat([rest]); done = true; if (fromLog) laid.sorties++; }
      } else if (head === 'periodic' && v != null && v > 0 && /^[A-Za-z0-9_]{1,40}$/.test(rest)) {
        done = put('PeriodicMissionCompletions', x => x.tag || x.Tag, rest, { tag: rest, date: stamp(v) }, { tag: rest, date: stamp(v) });
        if (done && fromLog) laid.periodic++;
      }
      if (done) { if (fromLog) laid.eelog++; else laid.filled++; }
    }
    return { inv, laid, record };
  }

  // A fact of the record as people read it: where it came from and how old it is ("DE's profile, 3 hours ago";
  // "the game's log, worked out"), or null for a fact the record does not have. now: unix ms.
  function recordSource(record, name, now) {
    const f = record && record.fields && record.fields[name];
    if (!f || typeof f !== 'object' || f.source == null) return null;
    const who = { aleca: 'AlecaFrame\'s copy', json: 'the imported copy', 'de-profile': 'DE\'s profile', eelog: 'the game\'s log', screen: 'a screen reading', manual: 'your entry' }[f.source] || 'another source';
    const at = Number(f.at), age = Number(now) - at;
    let when = '';
    if (Number.isFinite(at) && at > 0 && Number.isFinite(age) && age >= 0) {
      when = age < 60000 ? 'just now' : global.PantheonFormat.ago(at, Number(now));
    }
    const sure = f.sure === 'worked-out' ? 'worked out' : f.sure === 'estimate' ? 'an estimate' : '';
    const differ = (Array.isArray(f.alternatives) ? f.alternatives : []).filter(a => a && a.kind === 'disagree').length;
    return { source: f.source, at: Number.isFinite(at) ? at : 0, text: who + (when ? ', ' + when : '') + (sure ? ', ' + sure : '') + (differ ? ' (' + global.PantheonFormat.plural(differ, 'source disagrees', 'sources disagree') + ')' : '') };
  }

  function buildAccount(inventory, catalogue, opts) {
    const inv = tidy(inventory);
    const names = buildNames(catalogue, opts && opts.guess);
    const ups = upgrades(inv, names);
    return {
      summary: summary(inv, names),
      arsenal: arsenal(inv, names, opts && opts.eelog ? opts.eelog.xp : null),
      resources: countsFrom(inv.MiscItems, names).sort((a, b) => a.name.localeCompare(b.name)),
      blueprints: countsFrom(inv.Recipes, names).sort((a, b) => a.name.localeCompare(b.name)),
      // (s57) Ciphers, restoratives and other gear items (the Foundry's OWNED count for what it builds)
      consumables: countsFrom(inv.Consumables, names).sort((a, b) => a.name.localeCompare(b.name)),
      ayatans: ayatans(inv, names),
      presets: presets(inv),
      vehicles: vehicles(inv),
      parazon: parazon(inv, names),
      nightwave: nightwave(inv),
      challenges: challengeTotals(inv),
      kairos: kairosFacts(inv),
      boosters: boosters(inv),
      // (s58, plan 39 C and D) the Codex's adversaries, Lugh's progress lines, the beasts' genetics, the Railjack crew,
      // the Specters, the market wishlist and Duviri's run count (null where the file has none: read before s58).
      adversaries: adversaries(inv, names),
      adversaryExtras: adversaryExtras(inv, names),
      records: progressLines(inv, names),
      beasts: beasts(inv, names),
      crew: crew(inv),
      specters: specters(inv),
      wishlist: wishlist(inv),
      duviri: inv.DuviriInfo && typeof inv.DuviriInfo === 'object' ? { runs: Number(inv.DuviriInfo.NumCompletions) || 0 } : null,
      mods: ups.mods,
      rivens: ups.rivens,
      veiledRivens: ups.veiledRivens,
      // (s57) How many Rivens the player may hold, as the Mods screen's "RIVEN CAPACITY: held/most": 15, 30 more at Mastery
      // Rank 30, and the slots bought or given (RandomModBin.Extra) (wiki, Riven Mods, Inventory Slots, read 2026-12-06).
      // null when the account file has no RandomModBin (one read before Pantheon kept it).
      rivenCapacity: inv.RandomModBin && typeof inv.RandomModBin === 'object' ? 15 + (Number(inv.PlayerLevel) >= 30 ? 30 : 0) + (Number(inv.RandomModBin.Extra) || 0) : null,
      // For progress (Lugh) and goals (Ganesha): mastery XP per item ever levelled, quests, star chart nodes, and what
      // the Foundry is building (a blueprint id and when it finishes, unix ms).
      progress: {
        xp: (inv.XPInfo || []).filter(x => x && x.ItemType).map(x => ({ type: x.ItemType, xp: Number(x.XP) || 0 })),
        quests: (inv.QuestKeys || []).filter(q => q && q.ItemType).map(q => ({ type: q.ItemType, done: !!q.Completed })),
        nodes: (inv.Missions || []).filter(m => m && m.Tag).map(m => ({ tag: String(m.Tag), completes: Number(m.Completes) || 0, tier: Number(m.Tier) || 0 })),
        building: (inv.PendingRecipes || []).filter(r => r && r.ItemType).map(r => ({ type: r.ItemType, doneAt: dateMs(r.CompletionDate) }))
      }
    };
  }

  // The saved Warframe presets (LoadOutPresets.NORMAL): [{ id, name, items: { frame, primary, secondary, melee,
  // archgun, exalted }, configs: { frame: 1, ... } (which config of the item the loadout uses, counted from 0, where
  // the file says), looks: { frame: 2, ... } (which appearance config it wears: the slot's `cus`, apart from its mod
  // config `mod`; 2026-12-20, the owner: "not all fashions are correlated to a loadout config"), active (the loadout you have on: CurrentLoadOutIds[0]) }], item ids as in the arsenal. Slots as
  // the helper reads them (Pantheon.Account.psm1).
  // (a, b, c: the Warframe's first, second and third exalted item: Titania's Dex Pixia and Diwata; Khora's Venari,
  // Venari's claws and Whipclaw; Sevagoth's Shadow and its claws. Seen on the owner's file, 2026-11-26.)
  const PRESET_SLOTS = { s: 'frame', l: 'primary', p: 'secondary', m: 'melee', h: 'archgun', a: 'exalted', b: 'exalted2', c: 'exalted3' };
  function presets(inv) {
    const all = (inv && inv.LoadOutPresets) || {};
    const list = all.NORMAL || [];
    const cur = inv && Array.isArray(inv.CurrentLoadOutIds) ? inv.CurrentLoadOutIds[0] : null, active = cur ? oid(cur.ItemId || cur).toLowerCase() : '';
    const out = [];
    for (const p of Array.isArray(list) ? list : []) {
      if (!p || typeof p !== 'object') continue;
      const items = {}, configs = {}, looks = {};
      presetSlots(p, PRESET_SLOTS, items, configs, looks);
      const id = oid(p.ItemId || p._id).toLowerCase();
      // Plan 28 step 2: what else the loadout carries. Its companion, the companion's weapon and its Parazon are in
      // lists of their own under the same loadout id (seen on a real account's file, 2026-11-27, read only: every loadout pairs
      // that way), and so is its Archwing set where it has one; its Focus school is on the loadout itself.
      const more = { items: {}, configs: {}, looks: {} };
      for (const [cat, slots] of Object.entries(PRESET_MORE)) {
        const q = id ? (Array.isArray(all[cat]) ? all[cat] : []).find(x => x && typeof x === 'object' && oid(x.ItemId || x._id).toLowerCase() === id) : null;
        if (q) presetSlots(q, slots, more.items, more.configs, more.looks);
      }
      out.push({ id, name: String(p.n || ''), items, configs, looks, active: !!id && id === active, more, focus: FOCUS[p.FocusSchool] || '' });
    }
    return out.filter(p => p.name);
  }
  const PRESET_MORE = { SENTINEL: { s: 'companion', l: 'companionWeapon', b: 'companionClaws' }, DATAKNIFE: { s: 'parazon' }, ARCHWING: { s: 'archwing', l: 'archwingGun', m: 'archwingMelee' } };
  // looks (optional): each slot's appearance config (`cus`), read like its mod config.
  function presetSlots(p, slots, items, configs, looks) {
    for (const [k, slot] of Object.entries(slots)) {
      const id = p[k] ? oid(p[k].ItemId || p[k]).toLowerCase() : '';
      if (!id || /^0+$/.test(id)) continue;
      items[slot] = id;
      if (Number.isInteger(p[k].mod) && p[k].mod >= 0) configs[slot] = p[k].mod;
      if (looks && Number.isInteger(p[k].cus) && p[k].cus >= 0) looks[slot] = p[k].cus;
    }
  }
  // The Necramech set and the K-Drive: one of each for the whole account (the owner's file holds one preset in each
  // list), and the Archwing set that is on, for a loadout with none of its own.
  // { items: { necramech, necramechGun, necramechExalted, kdrive, archwing, archwingGun, archwingMelee }, configs, looks }.
  function vehicles(inv) {
    const all = (inv && inv.LoadOutPresets) || {}, out = { items: {}, configs: {}, looks: {} };
    const first = cat => (Array.isArray(all[cat]) ? all[cat] : []).find(x => x && typeof x === 'object') || null;
    const mech = first('MECH'), kd = first('KDRIVE');
    if (mech) presetSlots(mech, { s: 'necramech', h: 'necramechGun', a: 'necramechExalted' }, out.items, out.configs, out.looks);
    if (kd) {
      // only a real K-Drive board fills the K-Drive slot (the Atomicycle sits in the same place; s57, checked in the game)
      const boards = new Set((Array.isArray(inv && inv.Hoverboards) ? inv.Hoverboards : []).map(b => oid(b && (b.ItemId || b._id)).toLowerCase()).filter(Boolean));
      const got = { items: {}, configs: {}, looks: {} };
      presetSlots(kd, { p: 'kdrive' }, got.items, got.configs, got.looks);
      if (got.items.kdrive && boards.has(got.items.kdrive)) {
        out.items.kdrive = got.items.kdrive;
        if (got.configs.kdrive != null) out.configs.kdrive = got.configs.kdrive;
        if (got.looks.kdrive != null) out.looks.kdrive = got.looks.kdrive;
      }
    }
    const cur = inv && Array.isArray(inv.CurrentLoadOutIds) ? inv.CurrentLoadOutIds[2] : null, want = cur ? oid(cur.ItemId || cur).toLowerCase() : '';
    const wings = Array.isArray(all.ARCHWING) ? all.ARCHWING.filter(x => x && typeof x === 'object') : [];
    const wing = (want && wings.find(x => oid(x.ItemId || x._id).toLowerCase() === want)) || wings[0] || null;
    if (wing) presetSlots(wing, PRESET_MORE.ARCHWING, out.items, out.configs, out.looks);
    return out;
  }
  // The Parazon: one item with configs of its own, shaped like an arsenal entry (null when the inventory has none,
  // as one read before s52 has: the helper did not keep it).
  function parazon(inv, names) {
    const item = (Array.isArray(inv.DataKnives) ? inv.DataKnives : []).find(x => x && typeof x.ItemType === 'string');
    if (!item) return null;
    return { group: 'Parazon', source: 'DataKnives', type: item.ItemType, name: 'Parazon', picture: item.ItemType, parts: [], customName: null, rank: null, maxRank: null, forma: 0,
      id: (item.ItemId && (item.ItemId.$oid || item.ItemId.$id)) || null, builds: equipped(item, 'DataKnives', upgradeIndex(inv), names) };
  }
  // The saved loadouts that hold an item of yours (by its arsenal id), best first: the one that uses this config of
  // it (configNo, when given), then the loadout you have on, then in the game's order. Each: { preset, slot,
  // frameId, frameConfig (null when the file does not say), itemConfig, active }. Loadouts with no Warframe are left out.
  function loadoutsWith(presetList, itemId, configNo) {
    const want = String(itemId || '').toLowerCase(), out = [];
    if (!want) return out;
    (presetList || []).forEach((p, order) => {
      const slot = Object.keys((p && p.items) || {}).find(k => k !== 'frame' && p.items[k] === want);
      if (!slot || !p.items.frame) return;
      const cfg = p.configs || {};
      out.push({ preset: p, slot, frameId: p.items.frame, frameConfig: cfg.frame == null ? null : cfg.frame, itemConfig: cfg[slot] == null ? null : cfg[slot], active: !!p.active, order });
    });
    const score = x => (configNo != null && x.itemConfig === configNo ? 2 : 0) + (x.active ? 1 : 0);
    return out.sort((a, b) => score(b) - score(a) || a.order - b.order);
  }

  // Nightwave (R147). Standing tags: RadioLegionSyndicate is season 1, RadioLegion2Syndicate season 2 and so on;
  // RadioLegionIntermissionSyndicate is Intermission 1, RadioLegionIntermission16Syndicate Intermission 16.
  function nightwaveSeason(tag) {
    const t = /^RadioLegion(Intermission)?(\d*)Syndicate$/.exec(String(tag || ''));
    if (!t) return null;
    return t[1] ? 'Intermission ' + (t[2] || '1') : 'Season ' + (t[2] || '1');
  }
  function syndicateName(tag) {
    if (SYNDICATES[tag]) return SYNDICATES[tag];
    const nw = nightwaveSeason(tag);
    if (nw) return 'Nightwave (' + nw + ')';
    // One this list lacks but the shared vocabulary names (HighMoonSyndicate: Cleaving Glaive), as Ebisu shows it.
    const known = global.PantheonVocab ? global.PantheonVocab.name('syndicate', tag) : null;
    if (known) return known;
    // Unknown tags are cleaned up rather than shown raw: "SomeNewSyndicate" -> "Some New".
    return String(tag || '').replace(/Syndicate$/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2') || String(tag || '');
  }
  // Acts done (SeasonChallengeHistory: { challenge: short name, id: the world state's id for that act) and
  // progress on acts (ChallengeProgress, Nightwave ones only: their names start with "Season").
  function nightwave(inv) {
    const history = ((inv && inv.SeasonChallengeHistory) || []).filter(h => h && h.challenge).map(h => ({ challenge: String(h.challenge), id: oid(h.id).toLowerCase() }));
    const progress = {};
    for (const p of (inv && inv.ChallengeProgress) || []) if (p && /^Season/.test(String(p.Name || ''))) progress[p.Name] = Number(p.Progress) || 0;
    const standing = ((inv && inv.Affiliations) || []).filter(a => a && nightwaveSeason(a.Tag)).map(a => ({ tag: a.Tag, season: nightwaveSeason(a.Tag), rank: orNull(a.Title), standing: Number(a.Standing) || 0 }));
    return { history, progress, standing };
  }
  // (s59) Each challenge's count so far (ChallengeProgress), by the short name the game's log also uses
  // ("CasinoNodeBChallenge" for a Fornax node's, "Season..." for Nightwave's): Heimdall shows it beside the steps the
  // log tells in a mission. The file has no targets.
  function challengeTotals(inv) {
    const out = {};
    for (const p of (inv && inv.ChallengeProgress) || []) if (p && p.Name) out[String(p.Name)] = Number(p.Progress) || 0;
    return out;
  }
  // What the inventory shows done for the Kairos checklist (plan 21, s39). Field names and shapes were read on the
  // owner's real inventory on 2026-11-25. Only small facts are kept: ids of this week's Sortie and Archon Hunt
  // missions, dated weekly and daily missions, progress and rewards of The Circuit and The Descendia, weekly shop
  // purchases (shop and expiry), the 1999 calendar, the daily limits left, and what is unlocked. A field missing
  // (an inventory imported before s39) comes back null or empty, and Kairos then shows nothing for it.
  function kairosFacts(inv) {
    const i = inv || {}, num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    const list = v => (Array.isArray(v) ? v.filter(x => x != null) : []);
    const sorties = list(i.CompletedSorties).map(s => { const m = /^(.*)_([0-9a-fA-F]{24})$/.exec(String(s)); return m ? { node: m[1], id: m[2].toLowerCase() } : null; }).filter(Boolean);
    const lastId = v => { const r = list(v)[0]; return r ? oid(r.SortieId).toLowerCase() : ''; };
    const lastItem = v => { const r = list(v)[0]; return r && typeof r.StoreItem === 'string' && /^\/Lotus\/[A-Za-z0-9_/]{1,200}$/.test(r.StoreItem) ? r.StoreItem : ''; };
    const circuit = list(i.EndlessXP).map(e => ({ category: String(e.Category || ''), earn: num(e.Earn) || 0, claim: num(e.Claim) || 0, expiry: dateMs(e.Expiry),
      choices: list(e.Choices).map(String),
      tiers: list(e.PendingRewards).map(p => ({ xp: num(p.RequiredTotalXp) || 0, items: list(p.Rewards).map(r => String(r.StoreItem || r.ItemType || '')).filter(Boolean) })) }));
    const descent = list(i.DescentRewards).map(d => ({ category: String(d.Category || ''), expiry: dateMs(d.Expiry), floorClaimed: num(d.FloorClaimed) || 0,
      floors: list(d.PendingRewards).map(p => num(p.FloorCheckpoint) || 0).filter(n => n > 0),
      // (s58) what each Infernum pays this week (the tower's reward medallions; FloorCheckpoint is the Infernum): [{ floor, items: [{ id, count }] }]
      rewards: list(d.PendingRewards).map(p => ({ floor: num(p.FloorCheckpoint) || 0, items: list(p.Rewards).map(r => ({ id: String(r.StoreItem || r.ItemType || ''), count: num(r.ItemCount) || 1 })).filter(r => r.id) })).filter(r => r.floor > 0),
      // (s58) the protoframe boons picked this week (the game's short names)
      boons: list(d.SelectedUpgrades).filter(x => typeof x === 'string' && /^[A-Za-z0-9_]{1,60}$/.test(x)) }));
    const periodic = list(i.PeriodicMissionCompletions).map(p => ({ tag: String(p.tag || p.Tag || ''), at: dateMs(p.date || p.Date) })).filter(p => p.tag && p.at);
    const vendors = list(i.RecentVendorPurchases).map(v => ({ vendor: String(v.VendorType || ''),
      bought: list(v.PurchaseHistory).map(h => ({ expiry: dateMs(h.Expiry), count: num(h.NumPurchased) || 1 })) })).filter(v => v.vendor);
    const sp = i.CalendarProgress && i.CalendarProgress.SeasonProgress;
    const pathOf = v => { const p = typeof v === 'string' ? v : v && typeof v === 'object' ? (v.ItemType || v.Challenge || v.Upgrade || v.Name || '') : ''; return typeof p === 'string' && /^[A-Za-z0-9_/]{1,200}$/.test(p) ? p : ''; };
    const lib = i.LibraryAvailableDailyTaskInfo;
    const daily = {};
    for (const k of Object.keys(i)) if (/^DailyAffiliation/.test(k) && num(i[k]) != null) daily[k.replace(/^DailyAffiliation/, '') || 'all'] = num(i[k]);
    const missions = list(i.Missions);
    return {
      sorties, lastSortie: lastId(i.LastSortieReward), lastArchon: lastId(i.LastLiteSortieReward),
      // s47: what that last Sortie and Archon Hunt paid from their reward pool (the game's store id of the item).
      lastSortieItem: lastItem(i.LastSortieReward), lastArchonItem: lastItem(i.LastLiteSortieReward),
      circuit, descent, periodic, vendors,
      // (s57) The calendar page also reads the last To Do done (an index into the season's days, as lastDay), the To
      // Do challenges started, the Hex Overrides taken this year (paths, however the game lists them: a string or a
      // record with an ItemType) and each calendar challenge's count so far (ChallengeProgress, by its short name).
      calendar: sp ? { season: String(sp.SeasonType || ''), lastDay: num(sp.LastCompletedDayIdx), year: num(i.CalendarProgress.Iteration),
        lastChallengeDay: num(sp.LastCompletedChallengeDayIdx), activated: list(sp.ActivatedChallenges).map(pathOf).filter(Boolean),
        upgrades: list(i.CalendarProgress.YearProgress && i.CalendarProgress.YearProgress.Upgrades).map(pathOf).filter(Boolean),
        progress: list(i.ChallengeProgress).filter(p => p && /^Calendar/.test(String(p.Name || ''))).reduce((o, p) => { o[String(p.Name)] = num(p.Progress) || 0; return o; }, {}) } : null,
      nextRefill: dateMs(i.NextRefill),
      dailyStanding: daily, dailyFocus: num(i.DailyFocus),
      simaris: lib && typeof lib === 'object' ? { enemies: list(lib.EnemyTypes).map(String), scans: num(lib.ScansRequired), standing: num(lib.RewardStanding) } : null,
      unlocked: { deepArchimedea: num(i.EntratiLabConquestUnlocked), temporalArchimedea: num(i.EchoesHexConquestUnlocked) },
      syndicates: list(i.Affiliations).map(a => String(a.Tag || '')).filter(Boolean),
      steelPath: missions.some(m => Number(m.Tier) > 0) || periodic.some(p => /^HardDaily\d+$/.test(p.tag)),
      helminth: !!(i.InfestedFoundry && typeof i.InfestedFoundry === 'object'),
      invigorated: list(i.Suits).map(s => dateMs(s.UpgradesExpiry)).filter(n => n > 0),
      known: Object.prototype.hasOwnProperty.call(i, 'NextRefill')   // false: imported before s39, so no checklist facts yet
    };
  }

  // An act's name from DE's Nightwave export (ExportNightwave.challenges, in the catalogue as 'Nightwave act'),
  // else from its short name: "SeasonWeeklyPermanentKillEximus16" -> "Kill Eximus".
  function actName(short, names) {
    const n = names && names.act ? names.act(short) : null;
    if (n) return n;
    return String(short || '').replace(/^Season(Daily|WeeklyHard|WeeklyPermanent|Weekly)?/, '').replace(/\d+$/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2').trim() || String(short || '');
  }

  // History records hold "kind|uniqueName": [old, new]; this turns them into readable lines.
  // opts.itemName(id): a gear item's name by its inventory id, for the per-item XP keys (s38).
  function describeChanges(record, catalogue, limit, opts) {
    const names = buildNames(catalogue, opts && opts.guess);
    const out = [];
    for (const [key, pair] of Object.entries((record && record.changes) || {})) {
      const [kind, id] = key.includes('|') ? key.split('|') : [key, null];
      const before = pair[0] == null ? 0 : Number(pair[0]);
      const after = Number(pair[1]) || 0;
      // Bookkeeping keys a player should never see as numbers (plain pages, s38): the Nightwave format marker; an
      // invigoration's end time (unix ms), said as "Invigorated" when a new one began; per-item XP by inventory id,
      // named through opts.itemName.
      if (key === 'nwact-v2') continue;
      if (kind === 'invig') {
        if (after > before) out.push({ key, kind, label: 'Invigorated: ' + names.label(id), before: 0, after: 1, change: 1 });
        continue;
      }
      if (kind === 'xp') {
        const item = opts && typeof opts.itemName === 'function' ? opts.itemName(id) : null;
        out.push({ key, kind, label: 'XP on ' + (item || 'an item'), before, after, change: after - before });
        continue;
      }
      // An item the game data does not name: its path's last part with spaces ("PolymerBundle" -> "Polymer Bundle").
      let label = id ? (names.name(id) || (opts && typeof opts.guess === 'function' && opts.guess(id)) || tail(id).replace(/([a-z])([A-Z])/g, '$1 $2')) : key;
      if (kind === 'standing') label = (nightwaveSeason(id) ? 'Nightwave standing (' + nightwaveSeason(id) + ')' : syndicateName(id) + ' standing');
      // Nightwave acts (session 15.5): the value is the act's progress (the helper records acts the game handed out,
      // with their progress). A line only when progress crosses the target (DE's export; 1 without it), as change 1.
      if (kind === 'nwact') {
        const short = String(id).split('#')[0], req = names.actRequired(short) || 1;
        if (before < req && after >= req) out.push({ key, kind, label: 'Nightwave act done: ' + actName(short, names), before: 0, after: 1, change: 1 });
        continue;
      }
      if (key === 'cur:RegularCredits') label = 'Credits';
      if (key === 'cur:FusionPoints') label = 'Endo';
      if (key === 'cur:PremiumCredits' || key === 'cur:PremiumCreditsFree') label = 'Platinum';
      if (key === 'cur:PlayerLevel') label = 'Mastery Rank';
      if (key === 'count:mastered') label = 'Items levelled';   // (bug hunt BH-002: every item that ever gained XP, not only mastered ones)
      // Helminth (session s32): secretions in percent of the tank (the count is tenths of a percent), and the
      // invigorations-applied counter.
      if (kind === 'helminth') {
        if (id === 'InvigorationsApplied') { out.push({ key, kind, label: 'Helminth invigorations applied', before, after, change: after - before }); continue; }
        out.push({ key, kind, label: 'Helminth ' + tail(id).replace(/^Helminth/, '') + ' (%)', before: before / 10, after: after / 10, change: (after - before) / 10, unit: '%' });
        continue;
      }
      out.push({ key, kind, label, before, after, change: after - before });
    }
    out.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    return limit ? out.slice(0, limit) : out;
  }

  // Infusions found in the import history (session s32). The counter (InfestedFoundry.InvigorationsApplied) counts
  // infusions towards the Override: at 10 the game offers "Override Warframe" (the equipped frame in place of one of
  // the week's three), and using it sets the counter back to 0 (wiki, Helminth: Invigoration). So in one record:
  //   counter up by n              -> n infusions;
  //   counter down and secretions fell -> an Override infusion (plus any rise before it, which the counter no longer
  //                                    shows); a fall with no secretion spent is a reset only;
  //   and the number is at least the Warframes whose invigoration began between the previous record and this one
  //   (it ends 7 days after infusing; the inventory shows it from the next sync, at login), which counts several
  //   infusions between two imports, the 10th and the Override for one.
  // The secretions that fell are the cost, in percent of the tank, for all the record's infusions together (one
  // import cannot split them). Keys seen for the first time (no before value: the first import after Pantheon began
  // recording them) count as nothing. A refill (feeding the Helminth) between the same two imports lowers the cost
  // seen. Newest first; `override` is true when the counter fell.
  const DAY_MS = 86400000, HOUR_MS = 3600000;
  function infusions(history, arsenal) {
    const frames = (arsenal || []).filter(a => a.invigoration && a.invigoration.expiresAt);
    const byType = new Map((arsenal || []).filter(a => a.type).map(a => [a.type, a]));
    const timeOf = r => Number(r && r.sourceTime) || Number(r && r.at) || 0;
    const records = (history || []).filter(r => r && r.changes).slice().sort((a, b) => timeOf(a) - timeOf(b));
    const out = [];
    records.forEach((r, i) => {
      const ch = r.changes;
      const counter = ch['helminth|InvigorationsApplied'];
      if (!counter || counter[0] == null) return;
      const before = Number(counter[0]), after = Number(counter[1]) || 0;
      const at = timeOf(r), prevAt = i > 0 ? timeOf(records[i - 1]) : 0;
      const cost = [];
      let refilled = false;
      for (const [key, pair] of Object.entries(ch)) {
        if (!key.startsWith('helminth|') || key === 'helminth|InvigorationsApplied' || pair[0] == null) continue;
        const d = (Number(pair[1]) || 0) - Number(pair[0]);
        if (d < 0) cost.push({ name: tail(key.slice(9)).replace(/^Helminth/, ''), percent: -d / 10, before: Number(pair[0]) / 10, after: (Number(pair[1]) || 0) / 10 });
        if (d > 0) refilled = true;   // fed in the same window: the cost seen is netted, not to be learned from
      }
      cost.sort((a, b) => b.percent - a.percent || a.name.localeCompare(b.name));
      const override = after < before && cost.length > 0;
      if (after < before && !override) return;   // a reset with nothing spent
      // The Warframes infused: from the record itself when the helper wrote them (`invigorated`: frame type -> the
      // invigoration's end, for each frame whose end is new or later than at the previous import); for older records,
      // the account's frames whose invigoration began in this record's window (their 7 days end after the previous
      // record's time + 7 days and by this one's, an hour's slack; with no previous record, the day before).
      const recorded = Object.entries(r.invigorated || {}).filter(([, ms]) => Number(ms) > 0);
      let who;
      if (r.invigorated && typeof r.invigorated === 'object') {
        who = recorded.map(([type, ms]) => {
          const row = byType.get(type);
          const v = row && row.invigoration && row.invigoration.expiresAt === Number(ms) ? row.invigoration : null;
          return { name: row ? row.name : tail(type), offensive: v ? v.offensive : null, utility: v ? v.utility : null, expiresAt: Number(ms) };
        });
      } else {
        const from = (prevAt ? prevAt : at - DAY_MS) + 7 * DAY_MS, to = at + 7 * DAY_MS + HOUR_MS;
        who = at ? frames.filter(a => a.invigoration.expiresAt > from && a.invigoration.expiresAt <= to)
          .map(a => ({ name: a.name, offensive: a.invigoration.offensive, utility: a.invigoration.utility, expiresAt: a.invigoration.expiresAt })) : [];
      }
      who.sort((a, b) => b.expiresAt - a.expiresAt || a.name.localeCompare(b.name));
      const n = Math.max((after > before ? after - before : 0) + (override ? 1 : 0), who.length);
      if (!(n > 0)) return;
      // The game week each frame was offered in: its invigoration ends 7 days after infusing.
      out.push({ at, count: n, override, refilled, cost, frames: who.slice(0, n).map(f => Object.assign(f, { week: gameWeek(f.expiresAt - 7 * DAY_MS) })) });
    });
    return out.sort((a, b) => b.at - a.at);
  }

  // Infusion costs per Warframe (session s32): what Pantheon has learned from the infusions above. The wiki (Helminth:
  // Invigoration Costs) says an infusion uses two secretion types, each 20% to 90%, "randomized each time a Warframe is
  // made available", so a cost is kept per Warframe *and game week* (its offer); it is used in another week only once
  // that frame has shown the same cost in two or more weeks (`stable`), which the data decides, not an assumption.
  //   seen:     a record with exactly one infusion, its frame known, nothing refilled in the same window;
  //   inferred: a record with several infusions, nothing refilled, every frame known but one: the total spent minus
  //             the known frames' costs, per secretion (repeated until nothing more follows).
  // A cost is taken only when it is exactly two secretion types each between 20% and 90% (0.1% slack); a record that
  // does not add up is listed in `conflicts`. Returns { costs: [{ frame, week, cost: { <secretion>: percent }, how, at }],
  // byFrame: { <frame>: { weeks: [...], stable: true | false | null } }, lookup(frame, week), conflicts: [...] }.
  function infusionCosts(list) {
    const recs = (list || []).filter(d => d && Array.isArray(d.frames)).slice().sort((a, b) => a.at - b.at);
    const known = new Map(), conflicts = [];
    const keyOf = (frame, week) => frame + '#' + week;
    const asMap = cost => Object.fromEntries((cost || []).map(c => [c.name, Math.round(c.percent * 10) / 10]));
    const valid = m => { const v = Object.values(m); return v.length === 2 && v.every(x => x >= 19.9 && x <= 90.1); };
    const same = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => b[k] != null && Math.abs(a[k] - b[k]) < 0.15);
    const byFrame = () => {
      const out = {};
      for (const c of known.values()) (out[c.frame] = out[c.frame] || { weeks: [], stable: null }).weeks.push(c);
      for (const f of Object.values(out)) {
        f.weeks.sort((a, b) => a.week - b.week);
        f.stable = f.weeks.length < 2 ? null : f.weeks.every(w => same(w.cost, f.weeks[0].cost));
      }
      return out;
    };
    const lookup = (frame, week) => {
      const exact = known.get(keyOf(frame, week));
      if (exact) return exact;
      const f = byFrame()[frame];
      return f && f.stable ? Object.assign({}, f.weeks[f.weeks.length - 1], { week, how: 'same in ' + f.weeks.length + ' weeks' }) : null;
    };
    const usable = d => !d.refilled && d.frames.length === d.count && d.cost.length > 0;
    for (const d of recs) {
      if (!usable(d) || d.count !== 1) continue;
      const cost = asMap(d.cost), f = d.frames[0];
      if (!valid(cost)) { conflicts.push({ at: d.at, frames: [f.name], reason: 'not two secretions of 20-90%', cost }); continue; }
      const k = keyOf(f.name, f.week), had = known.get(k);
      if (had && !same(had.cost, cost)) conflicts.push({ at: d.at, frames: [f.name], reason: 'differs from the same week\'s earlier infusion', cost });
      else known.set(k, { frame: f.name, week: f.week, cost, how: 'seen', at: d.at });
    }
    for (let changed = true; changed;) {
      changed = false;
      for (const d of recs) {
        if (!usable(d) || d.count < 2) continue;
        const missing = d.frames.filter(f => !lookup(f.name, f.week));
        if (missing.length !== 1) continue;
        const left = asMap(d.cost);
        for (const f of d.frames) {
          if (f === missing[0]) continue;
          for (const [s, v] of Object.entries(lookup(f.name, f.week).cost)) left[s] = Math.round(((left[s] || 0) - v) * 10) / 10;
        }
        for (const s of Object.keys(left)) if (Math.abs(left[s]) < 0.15) delete left[s];
        const f = missing[0];
        if (!valid(left)) { if (!conflicts.some(c => c.at === d.at)) conflicts.push({ at: d.at, frames: d.frames.map(x => x.name), reason: 'the known costs do not leave two secretions of 20-90% for ' + f.name, cost: left }); continue; }
        known.set(keyOf(f.name, f.week), { frame: f.name, week: f.week, cost: left, how: 'inferred', at: d.at });
        changed = true;
      }
    }
    return { costs: [...known.values()].sort((a, b) => b.at - a.at || a.frame.localeCompare(b.frame)), byFrame: byFrame(), lookup, conflicts };
  }

  // The game numbers its weeks from Monday 10 February 2014 00:00 UTC, and stamps the Invigoration offers in the
  // inventory with the week they were rolled for (InfestedFoundry.InvigorationIndex). It rolls a week's offers only
  // when the player opens the Helminth's Invigorations, so after a weekly reset the inventory still holds last
  // week's until then. (Week rule read from the open-source browse.wf Invigorations page, 2026-11-23.)
  const WEEK_ZERO = 1391990400000, WEEK_MS = 604800000;
  function gameWeek(now) { return Math.floor((now - WEEK_ZERO) / WEEK_MS); }
  // { state: 'current' | 'old' | 'unknown' | 'none', weeksOld, offers } for the summary's Helminth part.
  function invigorationState(helminth, now) {
    const offers = (helminth && helminth.invigorationOffers) || [];
    if (!offers.length) return { state: 'none', weeksOld: 0, offers };
    const week = helminth.invigorationWeek;
    if (week == null) return { state: 'unknown', weeksOld: 0, offers };
    const behind = gameWeek(now) - week;
    return { state: behind > 0 ? 'old' : 'current', weeksOld: Math.max(0, behind), offers };
  }

  // Norns: the lines of one inventory read that a player asked to see. lines: describeChanges' lines; show: 'all',
  // 'in' (came in), 'out' (went out) or 'xp' (ranked up); words: text, every word of which must be in a line's name.
  // Returns { gained, lost, xp, any }: XP lines apart, as the page lists them.
  function pickChanges(lines, show, words) {
    const ws = String(words || '').toLowerCase().split(/\s+/).filter(Boolean);
    const hit = l => !ws.length || ws.every(w => String(l.label || '').toLowerCase().includes(w));
    const list = (lines || []).filter(l => l && l.change !== 0 && hit(l));
    const xp = list.filter(l => l.kind === 'xp' && l.change > 0), rest = list.filter(l => l.kind !== 'xp');
    const want = k => !show || show === 'all' || show === k;
    const out = { gained: want('in') ? rest.filter(l => l.change > 0) : [], lost: want('out') ? rest.filter(l => l.change < 0) : [], xp: want('xp') ? xp : [] };
    out.any = out.gained.length + out.lost.length + out.xp.length > 0;
    return out;
  }

  // ---------- (s58, plan 39 C and D) the inventory's records the game shows on its own screens ----------
  // A Kuva Lich's or a Sister's element follows the Warframe it was made with (its progenitor); Prime and Umbra the
  // same as the base frame (wiki, Kuva Lich / Progenitor, read 2026-12-08). Keys: the base frame's name, lower case.
  const PROGENITOR_ELEMENT = (function () {
    const t = { Impact: 'Baruuk Dante Gauss Grendel Rhino Sevagoth Sirius Wukong Zephyr', Heat: 'Chroma Ember Inaros Jade Kullervo Nezha Protea Temple Uriel Vauban Wisp',
      Cold: 'Frost Gara Hildryn Koumei Narin Revenant Styanax Titania Trinity', Electricity: 'Banshee Caliban Excalibur Follie Gyre Limbo Nova Valkyr Volt',
      Toxin: 'Atlas Dagath Ivara Khora Nekros Nidus Nokko Oberon Oraxia Saryn', Magnetic: 'Citrine Cyte-09 Harrow Hydroid Lavos Mag Mesa Xaku Yareli',
      Radiation: 'Ash Equinox Garuda Loki Mirage Nyx Octavia Qorvex Voruna' };
    const out = {};
    for (const el of Object.keys(t)) for (const f of t[el].split(' ')) out[f.toLowerCase()] = el;
    return out;
  })();
  function progenitorElement(frameName) {
    const base = String(frameName || '').replace(/\s+(Prime|Umbra)$/i, '').replace(/^Excalibur Umbra$/i, 'Excalibur').trim().toLowerCase();
    return PROGENITOR_ELEMENT[base] || (base === 'sirius & orion' ? 'Impact' : null);
  }
  const ADVERSARY_KINDS = [
    { kind: 'kuva', label: 'Kuva Lich', match: /\/KuvaLich\// },
    { kind: 'sister', label: 'Sisters of Parvos', match: /\/Lawyers\// },
    { kind: 'coda', label: 'Technocyte Coda', match: /\/InfestedLich\// }];
  // The adversaries met (NemesisHistory), newest first, as the Codex's Adversaries list shows them:
  //   [{ kind: kuva|sister|coda, progenitor (the frame's name), element, birthNode, rank (the game's Rank + 1: the
  //     Codex shows 5 for Rank 4 [?]), status: Vanquished|Converted|Traded, weakened, at (unix ms), previousOwners,
  //     faction (a Coda's: FC_*) }].
  // k true is vanquished, false converted (checked on one: the Codex showed the first one converted) [?]. The name,
  // the weapon and its bonus come from the game's own tables and the adversary's fingerprint: not in Pantheon's data.
  function adversaries(inv, names) {
    const list = Array.isArray(inv && inv.NemesisHistory) ? inv.NemesisHistory : [];
    const out = [];
    for (const n of list) {
      if (!n || typeof n !== 'object') continue;
      const manifest = String(n.manifest || '');
      const k = ADVERSARY_KINDS.find(x => x.match.test(manifest));
      if (!k) continue;
      const suit = typeof n.KillingSuit === 'string' ? n.KillingSuit : '';
      const frame = suit ? ((names && names.name(suit)) || tail(suit)) : null;
      const status = n.Traded === true ? 'Traded' : n.k === false ? 'Converted' : 'Vanquished';
      out.push({ kind: k.kind, progenitor: frame, element: k.kind === 'coda' ? null : progenitorElement(frame), birthNode: typeof n.BirthNode === 'string' ? n.BirthNode : null,
        rank: Number.isFinite(Number(n.Rank)) ? Number(n.Rank) + 1 : null, status, weakened: n.Weakened === true, at: dateMs(n.d),
        previousOwners: Number(n.PrevOwners) || 0, faction: typeof n.Faction === 'string' ? n.Faction : null });
    }
    return out.sort((a, b) => b.at - a.at);
  }
  // The rest of the adversary records: the Requiem relics held, the death marks on the player (bosses' language
  // paths) and the weapons left behind on adversaries given up (store paths).
  function adversaryExtras(inv, names) {
    const i = inv || {}, label = p => (names ? names.label(p) : tail(p));
    const relics = (Array.isArray(i.KuvaKeys) ? i.KuvaKeys : []).filter(r => r && r.ItemType).map(r => String(r.ItemType));
    const relicCounts = {};
    for (const r of relics) relicCounts[r] = (relicCounts[r] || 0) + 1;
    return {
      relics: Object.keys(relicCounts).map(id => ({ id, name: label(id), count: relicCounts[id] })),
      deathMarks: (Array.isArray(i.DeathMarks) ? i.DeathMarks : []).filter(x => typeof x === 'string').map(p => tail(p).replace(/^Boss/, '').replace(/([a-z])([A-Z])/g, '$1 $2')),
      abandoned: (Array.isArray(i.NemesisAbandonedRewards) ? i.NemesisAbandonedRewards : []).filter(x => typeof x === 'string').map(p => ({ id: p, name: label(p) }))
    };
  }
  // A path's last part as words: "CollectibleSeriesOne" -> "Collectible Series One".
  const words = p => tail(p).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
  // Where a bounty's path says it was taken [?] (the folder after /Gameplay/).
  const BOUNTY_PLACES = { Eidolon: 'Cetus (Plains of Eidolon)', Venus: 'Fortuna (Orb Vallis)', InfestedMicroplanet: 'Necralisk (Cambion Drift)', Deimos: 'Necralisk (Cambion Drift)',
    Zariman: 'Chrysalith (Zariman)', EntratiLab: 'Sanctum Anatomica', Duviri: 'Duviri', NokkoColony: 'Nokko\'s colony' };
  const CHAIN_NAMES = { EudicoHeists: 'Profit-Taker heists (Fortuna)', NokkoColony: 'Nokko\'s colony jobs [?]' };
  // Lugh's progress lines from the account's records:
  //   collectibles: [{ id, name, scanned, needed }] (CollectibleSeries: Count of ReqScans),
  //   research: [{ id, name, scans, done }] (Simaris' research targets, LibraryPersonalProgress),
  //   bounties: [{ place, done (bounties with every stage done), stages }], chains: [{ name, jobs }] (job chains done),
  //   factionScores (12 numbers, meaning not known [?]), handlerPoints [?].
  function progressLines(inv, names) {
    const i = inv || {}, label = p => (names && names.name(p)) || words(p);
    const collectibles = (Array.isArray(i.CollectibleSeries) ? i.CollectibleSeries : []).filter(c => c && c.CollectibleType)
      .map(c => ({ id: String(c.CollectibleType), name: label(String(c.CollectibleType)), scanned: Number(c.Count) || 0, needed: Number(c.ReqScans) || 0 }));
    const research = (Array.isArray(i.LibraryPersonalProgress) ? i.LibraryPersonalProgress : []).filter(r => r && r.TargetType)
      .map(r => ({ id: String(r.TargetType), name: label(String(r.TargetType)), scans: Number(r.Scans) || 0, done: r.Completed === true }));
    const byPlace = new Map();
    for (const j of Array.isArray(i.CompletedJobs) ? i.CompletedJobs : []) {
      if (!j || typeof j.JobId !== 'string') continue;
      const m = /\/Gameplay\/([A-Za-z]+)\//.exec(j.JobId), place = m ? (BOUNTY_PLACES[m[1]] || m[1]) : 'Other';
      const st = Array.isArray(j.StageCompletions) ? j.StageCompletions : [];
      const r = byPlace.get(place) || { place, done: 0, stages: 0 };
      r.stages += st.filter(x => Number(x) > 0).length;
      if (st.length && st.every(x => Number(x) > 0)) r.done++;
      byPlace.set(place, r);
    }
    const chains = (Array.isArray(i.CompletedJobChains) ? i.CompletedJobChains : []).filter(c => c && c.LocationTag)
      .map(c => ({ name: CHAIN_NAMES[c.LocationTag] || words(String(c.LocationTag)), jobs: Array.isArray(c.Jobs) ? c.Jobs.length : 0 }));
    return { collectibles, research, bounties: Array.from(byPlace.values()).sort((a, b) => b.done - a.done), chains,
      factionScores: Array.isArray(i.FactionScores) ? i.FactionScores.map(Number).filter(Number.isFinite) : [],
      handlerPoints: Number.isFinite(Number(i.HandlerPoints)) ? Number(i.HandlerPoints) : null };
  }
  // The Kubrows and Kavats with their genetics (KubrowPets' Details), without the names the player gave them:
  //   [{ type, male, puppy, puppyDaysLeft, size, imprintsLeft, collar, inStasis, hatchedAt, infested,
  //      dominant: { personality, body, pattern }, recessive: { ... } }].
  function beasts(inv, names) {
    const out = [];
    const trait = (t, k) => (t && typeof t[k] === 'string' && t[k] ? words(t[k]).replace(/ (Kubrow|Catbrow) Pet( Power Suit| Body Type)?$| Kubrow Pet Body Type$| Catbrow Pet Body Type$/, '').replace(/ Power Suit$/, '') : null);
    const traits = t => ({ personality: trait(t, 'Personality'), body: trait(t, 'BodyType'), pattern: trait(t, 'FurPattern') });
    for (const p of Array.isArray(inv && inv.KubrowPets) ? inv.KubrowPets : []) {
      const d = p && p.Details;
      if (!d || typeof d !== 'object') continue;
      out.push({ type: String(p.ItemType || ''), id: oid(p.ItemId) || null, kind: names ? names.label(String(p.ItemType || '')) : tail(p.ItemType),
        male: d.IsMale === true, puppy: d.IsPuppy === true, puppyDaysLeft: Number(d.PuppyDaysLeft) || 0, size: Number.isFinite(Number(d.Size)) ? Number(d.Size) : null,
        imprintsLeft: Number.isFinite(Number(d.PrintsRemaining)) ? Number(d.PrintsRemaining) : null, collar: d.HasCollar === true,
        inStasis: d.Status === 'STATUS_STASIS', hatchedAt: dateMs(d.HatchDate), infested: !!(d.InfestationDate || d.InfestationDays || d.InfestationType),
        dominant: traits(d.DominantTraits), recessive: traits(d.RecessiveTraits) });
    }
    return out;
  }
  // The Railjack crew (CrewMembers): [{ syndicate (from the generator's name), role (AssignedRole, a number [?]),
  // skills: { piloting, gunnery, engineering, combat, survivability } (points spent), xp }].
  const CREW_SYNDICATES = { Perrin: 'The Perrin Sequence', Arbiters: 'Arbiters of Hexis', SteelMeridian: 'Steel Meridian', CephalonSuda: 'Cephalon Suda', NewLoka: 'New Loka', RedVeil: 'Red Veil' };
  function crew(inv) {
    return (Array.isArray(inv && inv.CrewMembers) ? inv.CrewMembers : []).filter(c => c && c.ItemType).map(c => {
      const m = /\/([A-Za-z]+?)CrewMemberGenerator([A-Za-z]*)$/.exec(String(c.ItemType)), se = c.SkillEfficiency || {};
      const pts = k => Number(se[k] && se[k].Assigned) || 0;
      return { syndicate: m ? (CREW_SYNDICATES[m[1]] || words(m[1])) : null, grade: m && m[2] ? m[2] : null, role: Number.isFinite(Number(c.AssignedRole)) ? Number(c.AssignedRole) : null,
        skills: { piloting: pts('PILOTING'), gunnery: pts('GUNNERY'), engineering: pts('ENGINEERING'), combat: pts('COMBAT'), survivability: pts('SURVIVABILITY') }, xp: Number(c.XP) || 0 };
    });
  }
  // Specters' loadouts (SpectreLoadouts): [{ type (the Specter item), frame, primary, secondary, melee }] (store paths).
  function specters(inv) {
    return (Array.isArray(inv && inv.SpectreLoadouts) ? inv.SpectreLoadouts : []).filter(s => s && s.ItemType).map(s => ({ type: String(s.ItemType),
      frame: typeof s.Suits === 'string' ? s.Suits : null, primary: typeof s.LongGuns === 'string' ? s.LongGuns : null,
      secondary: typeof s.Pistols === 'string' ? s.Pistols : null, melee: typeof s.Melee === 'string' ? s.Melee : null }));
  }
  // The market wishlist: the store paths the player marked, and the item each is (the store path without StoreItems).
  function wishlist(inv) {
    return (Array.isArray(inv && inv.Wishlist) ? inv.Wishlist : []).filter(p => typeof p === 'string' && /^\/Lotus\/[A-Za-z0-9_/]{1,200}$/.test(p))
      .map(p => ({ store: p, id: codexLooseIdOf(p) }));
  }

  const api = { buildAccount, gainsSince, withItems, sinceText, withEeLog, fromRecord, recordSource, loadoutsWith, adversaries, adversaryExtras, progenitorElement, progressLines, beasts, crew, specters, wishlist, SHARD_BUFFS, shardBuffName, railjack, describeChanges, pickChanges, features, valence, shards, lensOf, fittings, rankOf, gameWeek, invigorationState, invigoration, invigorationOf, invigorationActive, infusions, infusionCosts, INVIGORATIONS, presets, vehicles, parazon, nightwave, nightwaveSeason, syndicateName, actName, buildNames, kairosFacts, slotFor, intrinsicPoints, slotBins };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAccount = api;
})(typeof window !== 'undefined' ? window : globalThis);
