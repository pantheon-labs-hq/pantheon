// Pantheon engine: game data catalogue (pure functions, no file or network access).
// Turns Digital Extremes' Public Export files into one searchable catalogue and compares two builds
// (the patch almanac). Input: { ExportWarframes: {...file json...}, ExportWeapons: {...}, ... }.
'use strict';

(function (global) {
  const CATEGORY_BY_PRODUCT = {
    Suits: 'Warframe', SpaceSuits: 'Archwing', MechSuits: 'Necramech',
    LongGuns: 'Primary', Pistols: 'Secondary', Melee: 'Melee',
    SpaceGuns: 'Arch-gun', SpaceMelee: 'Arch-melee', OperatorAmps: 'Amp',
    SentinelWeapons: 'Companion weapon', Sentinels: 'Companion', KubrowPets: 'Companion', SpecialItems: 'Special'
  };

  function categoryOf(fileKey, listName, entry) {
    if (listName === 'ExportAbilities') return 'Helminth ability';
    if (listName === 'ExportRailjackWeapons') return 'Railjack weapon';
    if (listName === 'ExportModSet') return 'Mod set';
    if (listName === 'ExportAvionics') return 'Railjack avionic';
    if (listName === 'ExportFocusUpgrades') return 'Focus way';
    // (s58, roadmap [25]) An Amp's prism, scaffold and brace: DE files them as Pistols, so they read as Secondary weapons.
    if (/\/OperatorAmplifiers\//.test(entry.uniqueName || '')) return 'Amp';
    if (entry.productCategory && CATEGORY_BY_PRODUCT[entry.productCategory]) return CATEGORY_BY_PRODUCT[entry.productCategory];
    switch (fileKey) {
      case 'ExportUpgrades': return 'Mod';
      case 'ExportRelicArcane': return entry.relicRewards ? 'Relic' : 'Arcane';
      case 'ExportResources': return /\/Recipes\//.test(entry.uniqueName || '') ? 'Component' : 'Resource';
      case 'ExportRecipes': return 'Blueprint';
      case 'ExportKeys': return 'Quest or key';
      case 'ExportRegions': return 'Star chart node';
      case 'ExportGear': return 'Gear';
      case 'ExportSortieRewards': return 'Reward table';
      case 'ExportSentinels': return 'Companion';
      case 'ExportFlavour': return 'Cosmetic';         // (s58, plan 39 A) glyphs, palettes, UI backgrounds, skins
      case 'ExportFusionBundles': return 'Endo';       // Endo stacks given as rewards
      default: return fileKey.replace(/^Export/, '');
    }
  }

  // A mod set's name from its id: "/Lotus/Upgrades/Mods/Sets/Ashen/AshenSetMod" -> "Ashen set" (the folder, or the
  // file name without "SetMod" when there is no folder), words split where a capital starts one.
  function modSetName(id) {
    const bits = String(id || '').split('/').filter(Boolean);
    const file = bits[bits.length - 1] || '', folder = bits.length > 1 && bits[bits.length - 2] !== 'Sets' ? bits[bits.length - 2] : '';
    const base = folder || file.replace(/Set(Mod)?$/, '');
    const words = base.replace(/([a-z])([A-Z])/g, '$1 $2').trim();
    return words ? words + ' set' : '';
  }
  // Builds the catalogue: one row per entry that has a unique name.
  function tidyName(n) { return String(n == null ? '' : n).replace(/<[^>]+>\s*/g, '').trim(); }
  function buildCatalogue(files) {
    const rows = [];
    for (const [fileKey, json] of Object.entries(files)) {
      if (!json || typeof json !== 'object') continue;
      // ExportNightwave is one object (the season's standing tag, its acts and its rewards), not a list: its acts
      // become rows so their names can be looked up (R147).
      if (fileKey === 'ExportNightwave') {
        const nw = json.ExportNightwave || {};
        for (const c of Array.isArray(nw.challenges) ? nw.challenges : []) {
          if (c && c.uniqueName) rows.push({ id: c.uniqueName, name: c.name || c.uniqueName.split('/').pop(), category: 'Nightwave act', file: fileKey, list: 'challenges', entry: Object.assign({ season: nw.affiliationTag || null }, c) });
        }
        continue;
      }
      for (const [listName, list] of Object.entries(json)) {
        if (!Array.isArray(list)) continue;
        for (const entry of list) {
          const id = entry.uniqueName || entry.abilityUniqueName;
          if (!id) continue;
          // (s57) DE marks some names with a tag in front ("<ARCHWING> Odonata Prime"): a name as the game shows it leaves
          // the tag out, so it is left out here once for every page (the entry keeps DE's own text).
          // (s58, plan 39 A) DE gives Endo stacks no name, only their worth: they are named by it ("400 Endo").
          const endo = fileKey === 'ExportFusionBundles' && !entry.name && Number(entry.fusionPoints) > 0 ? Number(entry.fusionPoints).toLocaleString('en-US') + ' Endo' : '';
          // (BH2-011) DE's mod set list carries no names either: a set is named after its folder ("Ashen set").
          const set = listName === 'ExportModSet' && !entry.name ? modSetName(id) : '';
          // (2026-12-18, labels) A name DE leaves out, or writes as a code or in capitals, goes through the one resolver
          // (PantheonLabels): never the id's last part as it stands ("HexSyndicateDogTag", "NIGHTWAVE STANDING").
          const deName = tidyName(entry.name || entry.abilityName || endo || set);
          const name = typeof PantheonLabels !== 'undefined' ? PantheonLabels.name(id, deName) : (deName || id.split('/').pop());
          rows.push({ id, name, category: categoryOf(fileKey, listName, entry), file: fileKey, list: listName, entry });
        }
      }
    }
    // Blueprints carry no name of their own: name them after what they make.
    const nameById = new Map();
    for (const row of rows) if (row.entry.name) nameById.set(row.id, tidyName(row.entry.name));
    for (const row of rows) {
      if (row.category === 'Blueprint' && !row.entry.name && row.entry.resultType) {
        const made = nameById.get(row.entry.resultType) || nameById.get(String(row.entry.resultType).replace('/Lotus/StoreItems/', '/Lotus/'));
        if (made) row.name = made + ' Blueprint';
      }
    }
    // (s57) Things accounts hold that the Public Export does not list, so they showed under their internal names.
    // Each was checked (pantheon-notes developer/unnamed-account-items.md): the Peely Pix by their icon file
    // (StickerNN.png, the same file the wiki's Temporal Archimedea table shows) and their numbers, read from the
    // game's package files (calamity-inc/warframe-packages-bin-data); the rest by the game's own text for their tags
    // (Public Export Plus, SpaceNinjaServer's dictionary) or, for the old precepts, the wiki's list of them.
    // (Only beside the game's own item lists: a catalogue of other files alone stays as it is.)
    const have = new Set(rows.map(r => r.id));
    for (const [id, name, category, note] of files.ExportUpgrades ? UNLISTED : []) {
      if (!have.has(id)) rows.push({ id, name, category, file: 'Pantheon', list: 'unlisted', entry: { uniqueName: id, name, description: note || '' } });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
  }
  const PIX = (code, name, what) => ['/Lotus/Upgrades/Stickers/' + code, name, 'Peely Pix', 'A Peely Pix (Temporal Archimedea): ' + what];
  const UNLISTED = [
    PIX('AllowNecramechSummonSticker', 'Vintage Tech', 'summon a Necramech.'),
    PIX('StickerEnemySmg', 'Doktor\'s Orders', 'an EFV-8 Mars as your secondary weapon.'),
    PIX('RemoveStatusesOnHeavyAttackSticker', 'Reverse-O', 'a heavy attack hit moves your status effects onto enemies near you.'),
    PIX('CreateChasingAntiMatterDropSticker', 'It Sees You', 'an Anti-Matter Drop chases you; a Pix Chip on success.'),
    PIX('NPCReviveSticker', 'Panic Call', 'Minerva or Velimir revive you.'),
    PIX('FreezePlayerOverTimeSticker', 'Optimism', 'Cold builds up on you until you freeze; a Pix Chip on success.'),
    PIX('EjectButtonSticker', 'Slippery Customer', 'the first time you are downed you are moved to safety and revived.'),
    PIX('StickerSporePrimer', 'Catscratch Fever', 'Saryn\'s Spores on an enemy near you every so often.'),
    PIX('ElementalAmmoChanceOnEximusKillSticker', 'Super Scavenger', 'Eximus kills may drop an Elemental Ammo Pack.'),
    PIX('StickerEnemyMelee', 'Only Knives', 'Dual Viciss as your melee weapon.'),
    PIX('DropSpecialItemChanceOnWeakpointKillSticker', 'Argon Combo #2', 'weak-point kills drop more orbs, ammo and pickups.'),
    PIX('WeaponColdDamageSticker', 'XL Frosty', 'Cold damage on primary and secondary weapons.'),
    PIX('ToxinProcOnDamageSticker', 'Old Pizza', 'a chance of Toxin on you when hit; a Pix Chip on success.'),
    PIX('AllowThermianRpgSummonSticker', 'Wakeup Call', 'a Thermian RPG on the Gear Wheel.'),
    PIX('DropHealingBurgerChanceSticker', 'Burgerfest', 'enemies may drop Argon Burger Boxes that heal.'),
    PIX('NullStarOnWeakpointKillSticker', 'Spinnin\' Around', 'weak-point kills give Null Stars.'),
    PIX('DeathPreventionOnKillsSticker', 'Hi-Score', 'points for kills buy bonus revives.'),
    PIX('StickerEnemyShotgun', 'Resolutions', 'a Purgator 1 as your primary weapon.'),
    PIX('CreateShieldOnHeavySlamSticker', 'Crushing Chills', 'heavy slams make Snow Globes.'),
    PIX('DropEfervonGrenadeChanceSticker', 'Fly, Fly!', 'enemies may drop grenades that clear Hell-Scrubbers.'),
    PIX('ToxinGasResistanceOnHealthOrbSticker', 'Breathless', 'resistance to Gas and Toxin, longer with Health Orbs.'),
    PIX('StickerEnemyRifle', 'Through My Heart', 'an EFV-5 Jupiter as your primary weapon.'),
    PIX('AvatarKnockdownResistanceSticker', 'Going Steady', 'chance to resist knockdown.'),
    PIX('DecoyOnDamagedSticker', 'Too Hot', 'a Molt clone when you are hurt at low health.'),
    PIX('SuperGlideParkourSticker', 'Walking on Air', 'longer aim glide and wall latch.'),
    ['/Lotus/Upgrades/Mods/Fusers/LegendaryModFuser', 'Legendary Core', 'Resource', 'Raises a mod to its highest rank.'],
    ['/Lotus/Types/Keys/TestKeyErisBoss', 'Jordas Golem Assassinate', 'Quest or key', 'The key to the Jordas Golem\'s assassination, from The Jordas Precept.'],
    ['/Lotus/Types/Keys/VeyHekKeyBlueprint', 'Vay Hek Frequency Triangulator Blueprint', 'Blueprint', ''],
    ['/Lotus/Types/NeutralCreatures/ErsatzHorse/ErsatzHorsePowerSuit', 'Kaithe', 'Special', 'The Drifter\'s steed in Duviri.'],
    ['/Lotus/Types/Game/CrewShip/RailJack/DefaultHarness', 'Plexus', 'Special', 'The Railjack\'s Plexus.'],
    ['/Lotus/Types/Sentinels/SentinelPrecepts/SwiftDeth', 'Swift Deth', 'Mod', 'Dethcube\'s old attack precept, replaced by Assault Mode in Update 24.0.'],
    ['/Lotus/Types/Sentinels/SentinelPrecepts/BoomStick', 'Striker', 'Mod', 'Carrier\'s old attack precept, replaced by Assault Mode in Update 24.0.'],
    ['/Lotus/Types/Sentinels/SentinelPrecepts/Warrior', 'Warrior', 'Mod', 'Wyrm\'s old attack precept, replaced by Assault Mode in Update 24.0.'],
    ['/Lotus/Types/Sentinels/SentinelPrecepts/TnCrossAttack', 'Taxon\'s attack precept', 'Mod', 'Taxon\'s old attack precept. Its name tag (Mods/TnCrossAttackName) has no English text in any export read.'],
    // (wave F [23]) Read from the game's package files (calamity-inc/warframe-packages-bin-data, 2026-12-18): what picks each
    // up or uses it. None has English text for its name tag in Public Export Plus's dictionary, so the names are Pantheon's.
    ['/Lotus/Types/Items/MiscItems/BasicMiscItem', 'Mastery test pickup', 'Special', 'The item picked up in Mastery Rank tests that have you collect things (MasteryChallenge/CollectPickup). The game keeps a count with no name or picture of its own (tag Game/MasteryCollectPoints).'],
    ['/Lotus/Types/Gameplay/InfestedMicroplanet/EncounterObjects/TestPartItem', 'Cambion Drift encounter part', 'Special', 'The parts picked up in the Cambion Drift\'s assassination encounters (Juggernaut, drone, femur, Ashen and Undazoa parts) and its half-digested truffle escort. The game keeps a count (tag InfestedMicroplanet/AssassinatePartName).'],
    ['/Lotus/Types/Restoratives/Consumable/GuildGlyphConsumableNoCharges', 'Clan Glyph (Captura)', 'Special', 'The clan glyph the Captura scenes and Kahl\'s photo booth place without using up a charge (tag Glyphs/GuildGlyphName).']
  ];

  // The kinds a search can be narrowed to (Mimir's filter tabs, plan 22 step 3), in the order shown. Every catalogue
  // row belongs to exactly one (groupOf); 'all' is every row.
  const GROUPS = [
    { id: 'all', label: 'All' }, { id: 'frames', label: 'Warframes & abilities' }, { id: 'weapons', label: 'Weapons' },
    { id: 'mods', label: 'Mods' }, { id: 'arcanes', label: 'Arcanes' }, { id: 'resources', label: 'Resources' },
    { id: 'relics', label: 'Relics' }, { id: 'enemies', label: 'Enemies' }, { id: 'quests', label: 'Quests' },
    { id: 'companions', label: 'Companions' }, { id: 'blueprints', label: 'Blueprints' }, { id: 'starchart', label: 'Star chart' },
    { id: 'railjack', label: 'Railjack' }, { id: 'other', label: 'Other' }
  ];
  const GROUP_BY_CATEGORY = {
    Warframe: 'frames', Archwing: 'frames', Necramech: 'frames', 'Helminth ability': 'frames', 'Focus way': 'frames',
    Primary: 'weapons', Secondary: 'weapons', Melee: 'weapons', 'Arch-gun': 'weapons', 'Arch-melee': 'weapons', Amp: 'weapons', 'Companion weapon': 'weapons',
    Mod: 'mods', 'Mod set': 'mods', Arcane: 'arcanes',
    Resource: 'resources', Component: 'resources', Gear: 'resources',
    Relic: 'relics', 'Quest or key': 'quests', Companion: 'companions', Blueprint: 'blueprints', 'Star chart node': 'starchart',
    'Railjack weapon': 'railjack', 'Railjack avionic': 'railjack'
  };
  // The group a row is filed under: by its category; enemies come as "Enemy (<faction>)"; the rest (reward tables,
  // Nightwave acts, special items and kinds added later) is "other".
  function groupOf(row) {
    const c = String((row && row.category) || '');
    return /^Enemy\b/.test(c) ? 'enemies' : (GROUP_BY_CATEGORY[c] || 'other');
  }
  function matcher(text) {
    const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
    return { any: words.length > 0, hit: row => { const hay = (row.name + ' ' + row.category + ' ' + row.id).toLowerCase(); return words.every(w => hay.includes(w)); } };
  }
  // Search: every word must appear in the name, category or id (case-insensitive). group (optional): only rows of
  // that group; with a group and no words, the group itself is listed (browsing). No words and no group finds nothing.
  function search(catalogue, text, limit, group) {
    const m = matcher(text), g = group && group !== 'all' ? group : null;
    if (!m.any && !g) return [];
    const out = [];
    for (const row of catalogue) {
      if (g && groupOf(row) !== g) continue;
      if (m.hit(row)) {
        out.push(row);
        if (out.length >= (limit || 100)) break;
      }
    }
    return out;
  }
  // (BH2-002) Rows ranked by how well their name answers the text, as "Go to" ranks items: the name that is the text,
  // then names that start with it, then names with a word that starts with it, then the rest (the text found inside a
  // word, or only in the category or id); on a tie the shorter name, then the order given. Returns a new list.
  function rankByName(rows, text) {
    const want = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const level = row => {
      const name = String(row.name || '').toLowerCase();
      if (!want) return 4;
      if (name === want) return 0;
      if (name.startsWith(want)) return 1;
      if (name.split(/[\s\-]+/).some(w => w.startsWith(want)) || name.includes(' ' + want)) return 2;
      return name.includes(want) ? 3 : 4;
    };
    return (rows || []).map((row, order) => ({ row, order, lv: level(row), len: String(row.name || '').length }))
      .sort((a, b) => a.lv - b.lv || a.len - b.len || a.order - b.order).map(x => x.row);
  }
  // How many rows a search finds in each group (not cut at a limit): { all, frames, weapons, ... }. With no words it
  // counts the whole catalogue, which is what browsing a group lists.
  function groupCounts(catalogue, text) {
    const m = matcher(text), counts = {};
    for (const g of GROUPS) counts[g.id] = 0;
    for (const row of catalogue) if (m.hit(row)) { counts.all++; counts[groupOf(row)]++; }
    return counts;
  }
  // A relic's refinement, from the end of its id (the export lists each relic four times under one name).
  const REFINEMENT = { Bronze: 'Intact', Silver: 'Exceptional', Gold: 'Flawless', Platinum: 'Radiant' };
  function relicRefinement(id) {
    const m = /(Bronze|Silver|Gold|Platinum)$/.exec(String(id || ''));
    return m ? REFINEMENT[m[1]] : null;
  }

  function countByCategory(catalogue) {
    const counts = {};
    for (const row of catalogue) counts[row.category] = (counts[row.category] || 0) + 1;
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }

  // The numbers that differ between two versions of one export entry: [{ path, from, to }], path in dots
  // ("criticalChance", "damagePerShot.3", "attacks.0.speed"). Numbers only; a number added or removed is left out.
  function numberFields(a, b) {
    const flat = (v, path, out) => {
      if (typeof v === 'number') out.set(path, v);
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flat(x, path ? path + '.' + k : k, out);
      return out;
    };
    const x = flat(a, '', new Map()), y = flat(b, '', new Map());
    const out = [];
    for (const [path, to] of y) if (x.has(path) && x.get(path) !== to) out.push({ path, from: x.get(path), to });
    return out;
  }

  // Patch almanac: compares two versions of one export file by unique name. Changed entries carry the numbers that
  // changed (fields), which Huginn checks the patch notes against.
  function diffFile(oldJson, newJson) {
    const index = json => {
      const map = new Map();
      for (const list of Object.values(json || {})) {
        if (!Array.isArray(list)) continue;
        for (const e of list) {
          const id = e.uniqueName || e.abilityUniqueName;
          if (id) map.set(id, { name: e.name || e.abilityName || id, text: JSON.stringify(e) });
        }
      }
      return map;
    };
    const before = index(oldJson), after = index(newJson);
    const added = [], removed = [], changed = [];
    for (const [id, v] of after) {
      if (!before.has(id)) added.push({ id, name: v.name });
      else if (before.get(id).text !== v.text) changed.push({ id, name: v.name, fields: numberFields(JSON.parse(before.get(id).text), JSON.parse(v.text)) });
    }
    for (const [id, v] of before) if (!after.has(id)) removed.push({ id, name: v.name });
    return { added, removed, changed };
  }

  // (s54) Mods players hold that Digital Extremes' list leaves out. Quick Thinking: the list has only its flawed
  // copy (three ranks, to +80%), so every config with the real one opened without it.
  // The real mod, from the WARFRAME Wiki: six ranks, +40% to +240%, drain 6 to 11, Vazarin polarity, rare.
  const MISSING_MODS = [{
    uniqueName: '/Lotus/Upgrades/Mods/Warframe/AvatarPowerToHealthOnDeathMod', name: 'Quick Thinking', polarity: 'AP_DEFENSE', rarity: 'RARE', codexSecret: false, baseDrain: 6, fusionLimit: 5,
    compatName: 'WARFRAME', type: 'WARFRAME', addedByPantheon: true,
    levelStats: [40, 80, 120, 160, 200, 240].map(n => ({ stats: ['Drains Energy to stop Lethal Damage with +' + n + '% Efficiency.'] }))
  }];
  // The list with the missing ones added (each only when the list does not have it).
  function withMissingMods(list) { const have = new Set((list || []).map(m => m && m.uniqueName)); return (list || []).concat(MISSING_MODS.filter(m => !have.has(m.uniqueName))); }
  const api = { MISSING_MODS, withMissingMods, buildCatalogue, search, rankByName, modSetName, countByCategory, diffFile, numberFields, categoryOf, GROUPS, groupOf, groupCounts, relicRefinement };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonGameData = api;
})(typeof window !== 'undefined' ? window : globalThis);
