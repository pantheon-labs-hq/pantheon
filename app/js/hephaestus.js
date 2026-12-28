// Hephaestus (Forge), first version (M3): a weapon build editor in arsenal mode.
// Pick a weapon, up to 8 mods (one may be a riven), an Exilus mod and an arcane, set conditions and a target, and see damage by type, rates, DPS and
// time to kill. Uses the shared page helpers in main.js (el, loadCatalogue, gameFiles, account, loadWiki)
// and the engine in js/engine/weapon.js. Builds are saved by the helper (/api/builds, builds.json in the
// config folder): item ids, ranks, settings and riven stat values only.
'use strict';

const FORGE_SLOTS = 8;
const VALENCE_ELEMENTS = PantheonVocab.codes('valence');   // (normalise, 2026-12-19) the shared vocabulary
// (Plan 28 step 4, s52: companion weapons and Arch-melee are weapons in DE's export like the rest, so the bench
// takes them too. An Arch-melee's name comes with "<ARCHWING> " in front in the export: buildForgeIndex takes it off.)
// (s52, the large gaps: a Necramech's own two weapons, the Arquebex and the Ironbride, are SpecialItems in the export;
// forgeIsBenchWeapon lets those two in and keeps the Warframes' exalted weapons on the Warframe tab.)
const WEAPON_PRODUCTS = { LongGuns: 'Primary', Pistols: 'Secondary', Melee: 'Melee', SpaceGuns: 'Arch-gun', SpaceMelee: 'Arch-melee', SentinelWeapons: 'Companion weapon', SpecialItems: 'Necramech weapon' };
function forgeIsBenchWeapon(w) { return !!w && !!WEAPON_PRODUCTS[w.productCategory] && (w.productCategory !== 'SpecialItems' || /\/NechroTech\//.test(String(w.uniqueName || ''))); }
const forge = {
  buildId: null, name: '', notes: '',
  weaponId: null, mods: new Array(FORGE_SLOTS).fill(null), valence: { element: '', percent: 0 },
  exilus: null, arcane: null, arcane2: null, // { id, rank } (arcane2: an Arch-gun's Secondary arcane, s57)
  stance: null, // melee: { id, rank }; it adds capacity (its combos are not worked out)
  aura: null, // the Warframe's aura when it buffs this weapon: { id, rank }
  aura2: null, twoAuras: false, // Jade carries two auras: the second one, and whether its slot is shown
  // The three sections under the mods (Incarnon evolutions, From your Warframe, Archon shards) each have a switch:
  // true / false is the owner's own choice, null follows the build (on when the section holds something).
  use: { evo: null, frame: null, shards: null },
  polarities: { mods: new Array(FORGE_SLOTS).fill(''), exilus: '', stance: '' }, // each slot's polarity ('' none, else AP_ATTACK...)
  configTab: null, // which of your equipped configs is open (its number), or null
  // Where the Warframe parts under the mods came from when Pantheon took them by itself from a saved loadout of
  // yours that holds this weapon: { presetId, preset, frame, config (letter), got, choices: [{ id, name }] }; null
  // when you filled them yourself (or nothing was taken). Not saved with a build.
  frameFrom: null,
  frameKit: null, // the Warframe config the parts came from: { type, name, id, helminth, items: [game ids] } (forgeFromFrame)
  framePassive: '', // the Warframe holding the weapon, when its passive changes the weapon's numbers (a key of PantheonWeapon.FRAME_PASSIVES)
  framePassiveActive: 0, // for a passive that needs something to be true in a mission: 0 = not counted, else how much of it
  frameArcanes: [null, null], // Warframe arcanes that buff this weapon: { id, rank, active }
  shards: [null, null, null, null, null], // the Warframe's Archon shards that act on this weapon: { colour, stat, tauforged } or null
  perks: [], // the Incarnon evolutions chosen, one per tier that has a choice: a perk id ('evo2:Name') or null
  riven: null, // { rank, stats: [{ tag, value, curse, roll }] }; a mod slot holding the riven has { id: <riven type>, rank: 0 }
  // aiming / weakPoint / triggered: whether mod effects that need you to be aiming, to have hit a weak point, or to
  // have met any other trigger (reload, ability cast, wall latch...) are counted.
  conditions: { galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {}, aiming: false, weakPoint: false, triggered: false, weakPointShare: 0, weakPointMultiplier: 3, weakPointHead: true },
  target: { name: 'Heavy Gunner', level: 50, steelPath: false, strip: 0 }
};
let forgeBuilds = null; // saved builds from the helper, newest first
let forgeSaveOpen = false; // whether the "save / name build" box under the bench's title line is open
let forgeSavedPage = '';  // the page of the Saved builds tab to open the next time it is drawn ('share' for an Overframe address)
let forgeOpenTab = null; // a sub-tab to open the next time the page is drawn (a saved build opens on its own tab)
let forgeChecks = null; // Kata calibration checks from the helper, newest first
const KATA_LABELS = { punchThrough: 'punch through', damage: 'total damage', damage2: 'second attack total', damage3: 'third attack total', damage4: 'fourth attack total', critChance: 'critical chance', critMultiplier: 'critical multiplier', statusChance: 'status chance', fireRate: 'fire rate / attack speed', multishot: 'multishot', magazine: 'magazine', reload: 'reload', heavyDamage: 'heavy attack' };
let forgeMode = 0; // which fire mode of a weapon with several (0 = the one DE's numbers describe)
let forgeModeWeapon = null;
const kataTyped = {}; // numbers typed from the game, per weapon and stat (kept while the page is open)
const kataSource = {}; // per weapon: the picture the numbers were filled from ({ snapshot, screen }), if any
let kataFrame = null; // the Warframe equipped while checking (asked once; starts as the last saved check's)
let kataFrameConfig = 0; // which of that Warframe's configs was on (its number)
let kataRerunResult = null; // lines of the last 'work out every saved check again'
let forgeSlotOpen = null; // the slot of the build grid whose configuration overlay is open (a build grid slot key), or null
let forgeIndex = null; // { weapons: [...], byId: Map, mods: [...], modById: Map, build, account }
let forgeTrayQuery = ''; // what is typed in the mod tray's search box (kept across redraws)
let forgeShares = null;  // what each slot adds to the three main figures: { sig, list, withTarget } (PantheonLadder.slotShares)
let forgeSharesTimer = null;
let forgeRampSeconds = typeof rampSecondsKept === 'function' ? rampSecondsKept() : 30; // how long the ramp fight runs (kept in this browser)
// (2026-12-18, page memory) The page drawn last, held weakly (dom.js), with its own recompute on it: a strong
// forgeRecompute (a closure over the whole page) kept the last Hephaestus page after its window was closed.
const forgePage = weakNodeFields({ root: null }, 'root');
// A ramp length picked on either view: kept, and the figures and the slot bars worked out again.
function forgePickRamp(s) { forgeRampSeconds = PantheonLadder.rampLength(s); keepRampSeconds(forgeRampSeconds); const page = forgePage.root; if (page && page.recompute) page.recompute(); }
// The build as far as the three main figures go: when it changes, the slot bars are worked out again.
function forgeSig() { return JSON.stringify([forge.weaponId, forge.mods, forge.exilus, forge.arcane, forge.arcane2, forge.frameArcanes, forge.aura, forge.aura2, forge.riven, forge.shards, forge.perks, forge.use, forge.valence, forge.conditions, forge.target, forge.framePassive, forge.framePassiveActive, forge.stance, forgeMode, forgeRampSeconds]); }
// A collapsed box whose open state is kept across redraws under key (the shared plainDetails in main.js, s38).
function forgeDetails(key, summary, ...kids) { return plainDetails('forge.' + key, summary, ...kids); }

// The headline for a build (plain pages, s37): what it does, in game words. Words only: every number comes from the
// results already worked out (r: the weapon, v: against the target, sim: the fight with status effects).
function forgeHeadline(r, v, sim, targetName, targetLevel, steelPath) {
  const bits = ['About ' + fmt(r.burstDps, 0) + ' damage a second while firing, hits only'];
  if (v) {
    const who = 'a level ' + targetLevel + ' ' + targetName + (steelPath ? ' (Steel Path)' : '');
    // (2026-12-19, walkthrough) The fight's time counts status effects and reloads; the target card's ("Kills it in 18
    // s") hits only. The line said neither, and read as a disagreement (say 6.2 s here, 18 s on the card): it
    // now says which it is, with the hits-only time beside it.
    const secs = t => fmt(t, t < 10 ? 1 : 0) + ' s';
    const hitsOnly = Number.isFinite(Number(v.ttk)) && v.ttk > 0 ? Number(v.ttk) : null;
    if (!sim) { if (hitsOnly != null) bits.push('Kills ' + who + ' in ' + secs(hitsOnly) + ' on hits alone'); }
    else {
      const also = hitsOnly != null ? ' (' + secs(hitsOnly) + ' on hits alone)' : '';
      bits.push(sim.ttk == null ? 'Takes over ' + fmt(sim.seconds, 0) + ' s to kill ' + who + ' with status effects and reloads' + also : 'Kills ' + who + ' in ' + secs(sim.ttk) + ' with status effects and reloads' + also);
    }
  }
  const types = r.attacks ? r.attacks.reduce((acc, p) => { for (const [k, n] of Object.entries(p.result.perType || {})) acc[k] = (acc[k] || 0) + n; return acc; }, {}) : (r.perType || {});
  const top = Object.entries(types).sort((a, b) => b[1] - a[1])[0];
  const all = Object.values(types).reduce((a, b) => a + b, 0);
  if (top && all > 0) bits.push(top[1] / all >= 0.5 ? 'Mostly ' + top[0] + ' damage' : 'Mixed damage, most of it ' + top[0]);
  if (sim && sim.statusShare >= 0.1) bits.push(fmt(sim.statusShare * 100, 0) + '% from status effects');
  return bits;
}

// (2026-12-19, walkthrough B8) A bench row's number in other worked-out modes (the weapon with nothing fitted, or
// without its shards or evolutions): { value, full } of the same row of the same attack, or null. shown: the mode on
// the bench; a: its attack; key: 'damage' (the total), 'type:<damage type>' or a stat's key. A damage type is the
// same type of the same attack for every attack: a heavy attack's or a slam's type rows were given the attack's total,
// so each showed "<total> ▸ <type>" with nothing fitted. Those attacks have no stat rows of their own, only types and a total.
function forgeBenchSameIn(other, shown, a, key) {
  if (!Array.isArray(other) || !other.length || !shown || !Array.isArray(shown.attacks) || !a) return null;
  const m = other.find(x => x && x.index === shown.index) || other[0], b = m && Array.isArray(m.attacks) ? m.attacks[shown.attacks.indexOf(a)] : null;
  if (!b) return null;
  if (/^type:/.test(key)) { const t = (b.types || []).find(x => x.type === key.slice(5)); return t ? { value: t.value, full: t.full } : { value: 0, full: 0 }; }
  if (key === 'damage' || a.kind !== 'normal') return { value: b.total, full: b.totalFull };
  const stats = m.stats || [], r = (shown.attacks.indexOf(a) ? b.own || [] : stats).find(x => x.key === key) || stats.find(x => x.key === key);
  return r ? { value: r.value, full: r.full } : null;
}

function forgeList(file) {
  const json = gameFiles && gameFiles[file];
  if (!json) return [];
  const key = Object.keys(json).find(k => Array.isArray(json[k]));
  return key ? json[key] : [];
}

// The wiki files a few weapons under another internal name than DE's export does (Kuva Ghoulsaw, Quassus Prime), or
// under their name alone (Enkaus), so their rows in the wiki tables (attacks, slots, class) were never found. Once
// the game data and the tables are both here, a weapon with no row of its own gets the row the wiki keeps under its
// name. Returns how many rows were found that way.
function forgeWikiAlias() {
  if (typeof wiki === 'undefined' || !wiki || wiki.failed || !gameFiles || wiki.aliasedFor === catalogueBuild) return 0;
  wiki.aliasedFor = catalogueBuild;
  // (s54) Burst weapons: the fire rate the game's Arsenal lists (PantheonAttacks.burstRates).
  try { if (typeof PantheonAttacks !== 'undefined' && PantheonAttacks.burstRates && wiki.weaponAttacks) PantheonAttacks.burstRates(forgeList('ExportWeapons'), wiki.weaponAttacks, PantheonWeapon.burstFacts ? PantheonWeapon.burstFacts() : null); } catch (e) { /* the game data's own rate stays */ }
  const tables = [wiki.weaponAttacks, wiki.weaponSlots, wiki.weaponExtras].filter(t => t && typeof t === 'object'), byName = new Map();
  for (const t of tables) for (const [k, v] of Object.entries(t)) { const n = (v && v.name) || (k[0] !== '/' ? k : ''); if (n && !byName.has(n)) byName.set(n, k); }
  // A base record that holds a placeholder in DE's export takes its sourced correction (corrections.json "bases").
  try { if (typeof PantheonAttacks !== 'undefined' && PantheonAttacks.applyBaseCorrections && wiki.corrections) PantheonAttacks.applyBaseCorrections(forgeList('ExportWeapons'), wiki.corrections, PantheonWeapon.TYPES); } catch (e) { /* the export's own numbers stay */ }
  let added = 0;
  for (const w of forgeList('ExportWeapons')) {
    if (!w || !w.name || !w.uniqueName || !forgeIsBenchWeapon(w)) continue;
    // A weapon with two forms is filed a form a row ("Dark Split-Sword (Dual Swords)"): the first form stands for it.
    const k = byName.get(w.name) || (byName.has(w.name + ' (Dual Swords)') ? byName.get(w.name + ' (Dual Swords)') : undefined);
    if (!k || k === w.uniqueName) continue;
    for (const t of tables) if (!t[w.uniqueName]) { const row = t[k] || t[w.name]; if (row) { t[w.uniqueName] = row; added++; } }
  }
  if (added && typeof PantheonWeapon !== 'undefined' && PantheonWeapon.useWeaponClasses) PantheonWeapon.useWeaponClasses(wiki.weaponSlots, wiki.weaponExtras);
  if (typeof PantheonWeapon !== 'undefined' && PantheonWeapon.useAreaWeapons) PantheonWeapon.useAreaWeapons(wiki.weaponAttacks);
  return added;
}
// (2026-12-19) Weapons a player holds that DE's export does not list, made from the wiki's rows for them
// (PantheonWeapon.wikiWeapon). Vinquibus's melee half: the game keeps it in a player's Melee list under its own id, and
// the wiki's tables have it there since 2026-12-19 (tools/data/update_wiki_tables.py). The list is the aliases marked
// wiki (app/data/aliases.json, PantheonCodex.wikiOnly), named as every other page names them.
function forgeWikiOnlyWeapons() {
  const FORGE_WIKI_ONLY = typeof PantheonCodex !== 'undefined' && PantheonCodex.wikiOnly ? PantheonCodex.wikiOnly() : [];
  if (typeof wiki === 'undefined' || !wiki || !wiki.weaponAttacks || typeof PantheonWeapon === 'undefined' || !PantheonWeapon.wikiWeapon) return [];
  const listed = new Set(forgeList('ExportWeapons').map(w => w && w.uniqueName));
  return FORGE_WIKI_ONLY.filter(x => !listed.has(x.id)).map(x => PantheonWeapon.wikiWeapon(x, wiki.weaponAttacks[x.id], wiki.weaponMelee ? wiki.weaponMelee[x.id] : null)).filter(Boolean);
}
// The weapons of the bench's list from DE's export: one record for each game id (the export lists the Mausolon three
// times, 2026-12-19), the Doppelganger Grimoire only when held (see below).
function forgeBenchWeapons(list, held) {
  const seen = new Set();
  return (list || []).filter(w => forgeIsBenchWeapon(w) && Array.isArray(w.damagePerShot) && w.totalDamage > 0 && (!/Doppelganger/.test(w.uniqueName || '') || held.has(w.uniqueName))
    && !seen.has(w.uniqueName) && !!seen.add(w.uniqueName));
}
function buildForgeIndex() {
  forgeWikiAlias();
  const indexKey = catalogueBuild + '|' + (account ? account.mods.length + '|' + (account.arsenal || []).length : 0) + '|' + (typeof wiki !== 'undefined' && wiki && wiki.modular ? 'm' : '') + (typeof wiki !== 'undefined' && wiki && wiki.gear ? 'g' : '') + (typeof wiki !== 'undefined' && wiki && wiki.weaponAttacks ? 'a' : '');
  if (forgeIndex && forgeIndex.build === indexKey && forgeIndex.account === account) return forgeIndex;   // an account read again can hold another Kitgun under the same counts
  // DE's export lists a second Grimoire (its path says Doppelganger: a copy an enemy double carries, with other numbers);
  // it is left out unless the account holds one, so the list has one Grimoire.
  const held = new Set(account ? (account.arsenal || []).map(a => a.type) : []);
  for (const w of forgeList('ExportWeapons')) if (w && typeof w.name === 'string' && /^<ARCHWING> /.test(w.name)) w.name = w.name.replace(/^<ARCHWING> /, '');
  const weapons = forgeBenchWeapons(forgeList('ExportWeapons'), held);
  for (const w of forgeWikiOnlyWeapons()) if (!weapons.some(x => x.uniqueName === w.uniqueName)) weapons.push(w);
  weapons.sort((a, b) => a.name.localeCompare(b.name));
  // (s57) The account's Kitguns and Zaws, each worked out from its parts (PantheonModular, the wiki's part table):
  // one record for each set of parts, which the game does not list as a weapon of its own.
  for (const w of forgeModularWeapons()) if (!weapons.some(x => x.uniqueName === w.uniqueName)) weapons.push(w);
  weapons.sort((a, b) => a.name.localeCompare(b.name));
  // (s54) With the mods the game data leaves out (PantheonGameData.MISSING_MODS: Quick Thinking).
  // (2026-12-19) And the three Sentinel precepts DE's export leaves out (PantheonCompanion.MISSING_PRECEPTS: Warrior,
  // Striker, Scan Aquatic Lifeforms), so they are named and fit wherever a mod is looked up, not on the Companion tab only.
  let mods = (typeof PantheonGameData !== 'undefined' && PantheonGameData.withMissingMods ? PantheonGameData.withMissingMods(forgeList('ExportUpgrades')) : forgeList('ExportUpgrades'));
  if (typeof PantheonCompanion !== 'undefined' && PantheonCompanion.withMissingPrecepts) mods = PantheonCompanion.withMissingPrecepts(mods);
  mods = mods.filter(m => m.compatName && Array.isArray(m.levelStats) && !/\/Randomized\//.test(m.uniqueName || ''));
  // DE's export also lists "Intermediate"/"Expert" copies that share a normal mod's name (most hidden from
  // the Codex; Primed mods have their own names). Hide those copies unless the account owns one.
  const normalNames = new Set(mods.filter(m => !/\/(Beginner|Intermediate|Expert)\//.test(m.uniqueName)).map(m => m.name));
  const owned = new Set(account ? account.mods.map(m => m.type) : []);
  mods = mods.filter(m => !/\/(Intermediate|Expert)\//.test(m.uniqueName) || !normalNames.has(m.name) || owned.has(m.uniqueName));
  // Riven types (the export's "...RandomModRare" entries carry the stat list and base values).
  const rivenTypes = forgeList('ExportUpgrades').filter(m => /\/Randomized\/.+RandomModRare$/.test(m.uniqueName || '') && Array.isArray(m.upgradeEntries));
  const arcanes = forgeList('ExportRelicArcane').filter(a => Array.isArray(a.levelStats) && a.name).sort((a, b) => a.name.localeCompare(b.name));
  const stances = forgeList('ExportUpgrades').filter(m => m.type === 'STANCE' && m.name).sort((a, b) => a.name.localeCompare(b.name));
  const auras = forgeList('ExportUpgrades').filter(m => m.type === 'AURA' && m.name && Array.isArray(m.levelStats) && m.levelStats.length).sort((a, b) => a.name.localeCompare(b.name));
  // (s57) Kitguns and Zaws named by a saved build but not held (the build came from another account or the parts went):
  // their records again from the id, so the build still opens and shows in the weapon list.
  for (const b of (typeof forgeBuilds !== 'undefined' && forgeBuilds) || []) {
    const w = b && !weapons.some(x => x.uniqueName === b.weapon) ? forgeModularFromId(b.weapon) : null;
    if (w) weapons.push(w);
  }
  weapons.sort((a, b) => a.name.localeCompare(b.name));
  const byId = new Map(weapons.map(w => [w.uniqueName, w]));
  // (s57) Each beast's claws (PantheonCompanion.clawsRecord: its first attack from the wiki): found by id for the Companion
  // tab, which works them out under the beast's mods, and the loadout's Claws slot; not in the weapon list.
  for (const w of forgeClawsWeapons()) if (!byId.has(w.uniqueName)) byId.set(w.uniqueName, w);
  // ...and any other such id asked for (a share code): made on first ask and kept.
  const plainGet = byId.get.bind(byId);
  byId.get = id => { let w = plainGet(id); if (!w && (w = forgeModularFromId(id))) byId.set(id, w); return w; };
  // (s57, the owner: "all companions' weapons should be handled under their mod screen") The robotic weapons (Sentinel,
  // MOA and Hound weapons) are modded on the Companion tab under the companion that carries them, so they leave the
  // Weapon tab's list; they stay findable by id (saved builds, share codes, loadout slots).
  const companionWeapons = weapons.filter(w => w.productCategory === 'SentinelWeapons');
  forgeIndex = { build: indexKey, account, weapons: weapons.filter(w => w.productCategory !== 'SentinelWeapons'), companionWeapons, byId, mods, modById: new Map(mods.map(m => [m.uniqueName, m])),
    rivenById: new Map(rivenTypes.map(r => [r.uniqueName, r])), stances, stanceById: new Map(stances.map(s => [s.uniqueName, s])), auras, auraById: new Map(auras.map(s => [s.uniqueName, s])), arcanes, arcaneById: new Map(arcanes.map(a => [a.uniqueName, a])),
    modSets: ((gameFiles && gameFiles.ExportUpgrades && gameFiles.ExportUpgrades.ExportModSet) || []) };
  return forgeIndex;
}

// (s57) The weapon record for a Kitgun or Zaw from its parts (names, main part first), or null.
function forgeModularWeapon(parts) {
  const t = typeof wiki !== 'undefined' && wiki ? wiki.modular : null;
  return t && typeof PantheonModular !== 'undefined' && Array.isArray(parts) && parts.length >= 3 ? PantheonModular.weapon(t, parts) : null;
}
function forgeModularFromId(id) {
  const t = typeof wiki !== 'undefined' && wiki ? wiki.modular : null;
  return t && typeof PantheonModular !== 'undefined' && PantheonModular.fromId && /^\/Pantheon\/Modular\//.test(String(id || '')) ? PantheonModular.fromId(t, id) : null;
}
function forgeModularWeapons() {
  const out = [];
  for (const a of (account && account.arsenal) || []) { const w = forgeModularWeapon(a.parts); if (w) out.push(w); }
  return out;
}
// (s57, the owner: "Display all weapon's unique traits in this position in their respective mod config screen") A
// weapon's Unique Trait (wiki.weaponTraits, app/data/wiki/weapon-traits.json): { name, game (the game's own words, read
// in the game's Arsenal), wiki (the wiki's lines about what it does of its own) } or null. By game id, else by name.
let forgeTraitNames = null;
function forgeTraitOf(w) {
  const t = typeof wiki !== 'undefined' && wiki && wiki.weaponTraits ? wiki.weaponTraits : null;
  if (!t || !w) return null;
  let r = t[w.uniqueName] || null;
  if (!r) {
    if (!forgeTraitNames || forgeTraitNames.t !== t) forgeTraitNames = { t, map: new Map(Object.values(t).filter(x => x && x.name).map(x => [x.name, x])) };
    r = forgeTraitNames.map.get(w.name) || null;
  }
  return r && (r.game || (Array.isArray(r.wiki) && r.wiki.length)) ? r : null;
}
// The trait as the game's upgrade screen shows it, over the mod slots: its heading, then its words.
function forgeTraitBox(w) {
  const r = forgeTraitOf(w);
  if (!r) return null;
  return el('div', { class: 'bench-trait', 'data-trait-from': r.game ? 'game' : 'wiki' },
    el('div', { class: 'bench-trait-head' }, el('span', { class: 'bench-trait-icon', 'aria-hidden': 'true' }), 'UNIQUE TRAIT'),
    r.title ? el('div', { class: 'bench-trait-title' }, r.title) : null,
    r.game ? el('p', { class: 'bench-trait-text' }, r.game) : el('ul', { class: 'bench-trait-text' }, ...r.wiki.map(s => el('li', {}, s))),
    el('p', { class: 'dim bench-trait-src' }, r.game ? 'In the game\'s own words.' : 'In the wiki\'s words: the game\'s own text for this weapon has not been read in the game yet.'));
}
// (s57) The bench record a piece of your arsenal stands for: a Kitgun or Zaw by its parts (the account keeps only the
// game's generic item type, the bench's record is "/Pantheon/Modular/..."), anything else by its type.
function forgeRecordId(a) {
  const m = a && Array.isArray(a.parts) && a.parts.length >= 3 && /^(LongGuns|Pistols|Melee)$/.test(a.source || '') ? forgeModularWeapon(a.parts) : null;
  return m ? m.uniqueName : a ? a.type : '';
}
// (s57) Your copy of a bench weapon (the one with the most affinity when you have several), or null.
function forgeOwnedFor(w) {
  if (!w || typeof account === 'undefined' || !account || !Array.isArray(account.arsenal)) return null;
  const mine = account.arsenal.filter(a => w.modular ? forgeRecordId(a) === w.uniqueName : a.type === w.uniqueName);
  return mine.length > 1 ? mine.slice().sort((x, y) => (y.xp || 0) - (x.xp || 0))[0] : mine[0] || null;
}
// (s57) The bench ids of everything in your arsenal, Kitguns and Zaws by their parts.
function forgeOwnedIds() {
  return new Set(typeof account !== 'undefined' && account && Array.isArray(account.arsenal) ? account.arsenal.map(forgeRecordId) : []);
}
// (s57) The claws of every beast in DE's list (Kubrows, Kavats, Predasites, Vulpaphylas, the Helminth Charger), as
// weapon records keyed "<beast id>#claws". A beast the wiki gives no attack for has none. (2026-12-19) And Venari's and
// Venari Prime's (PantheonCompanion.venariClaws: DE files her under SpecialItems, and her row is kept in companion.js).
function forgeClawsWeapons() {
  if (typeof PantheonCompanion === 'undefined') return [];
  const gear = typeof wiki !== 'undefined' && wiki ? wiki.gear : null, out = [];
  for (const c of forgeList('ExportSentinels')) {
    if (!c || !c.name) continue;
    const rec = PantheonCompanion.isVenari(c) ? PantheonCompanion.venariClaws(c, PantheonDamage.SLOTS)
      : c.productCategory === 'KubrowPets' && gear ? PantheonCompanion.clawsRecord(gear, c, PantheonDamage.SLOTS) : null;
    if (rec) out.push(rec);
  }
  return out;
}

// The riven type (ExportUpgrades entry) a weapon takes, or null. (2026-12-27) A Kitgun and a Zaw take kinds of their own:
// a Kitgun's has the pistols' numbers, also on a primary one, which would else have been given the rifles' or shotguns'.
function forgeRivenType(idx, w) {
  const tail = w && PantheonRiven.typeOf(w, PantheonWeapon.weaponClass(w));
  if (!tail) return null;
  for (const [id, r] of idx.rivenById) if (id.endsWith('/' + tail)) return r;
  return null;
}

// The account's rivens for this weapon's family (a riven for "Chakkhurr" fits "Kuva Chakkhurr").
function forgeOwnedRivens(w) {
  if (!account || !account.rivens || !w) return [];
  return account.rivens.filter(r => !r.veiled && r.weapon && (r.compat === w.uniqueName || w.name === r.weapon || w.name.endsWith(' ' + r.weapon) || w.name.startsWith(r.weapon + ' ')));
}

const CONFIG_LETTERS = 'ABCDEFGH';

// A weapon's Incarnon evolutions: the tiers that have a choice, each a list of perks (PantheonIncarnon.tiersFor); []
// for a weapon with none. And the perks chosen for it (ids: one per tier, as a build keeps them).
function forgePerkTiers(w) { return w && typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.tiersFor(w.name) : []; }
// Whether a section under the mods holds something, and whether it is counted (its switch; see forge.use). f: the
// forge, or a saved build.
function forgeHas(key, f) {
  f = f || forge;
  return key === 'evo' ? (f.perks || []).some(Boolean) : key === 'frame' ? !!(f.aura || (f.twoAuras && f.aura2) || (f.frameArcanes || []).some(Boolean) || (f.frameFrom && (f.frameFrom.gifts || []).length))
    // (s58) A shard counts here only if it acts on some weapon: the Warframe's others are kept for Violet's count.
    : (f.shards || []).some(s => s && PantheonWeapon.WEAPON_SHARDS.some(z => z.colour === s.colour && z.stat === s.stat));
}
function forgeUses(key, f) { f = f || forge; const u = f.use ? f.use[key] : null; return u === true || u === false ? u : forgeHas(key, f); }
// The evolutions chosen on your own weapon, read from your account (its SkillTree), as perk ids; null when the
// account does not say.
function forgeOwnPerks(w, owned) {
  if (!w || !owned || !owned.skillTree || typeof PantheonIncarnon === 'undefined' || !PantheonIncarnon.fromSkillTree) return null;
  const got = PantheonIncarnon.fromSkillTree(w.name, owned.skillTree);
  return got.some(Boolean) ? got.map(x => (x ? x.id : null)) : null;
}
function forgeChosenPerks(w, ids) { return forgePerkTiers(w).map((choices, i) => choices.find(c => c.id === (ids || [])[i]) || null); }
// A build and its fire modes with the chosen evolutions counted (the parts that are always on; a part that needs a
// condition, or is worked out in a fight, is the planner's to count).
function forgeWithPerks(w, build, split, ids) {
  return PantheonAttacks.withPerks(typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon : null, build, split, forgeChosenPerks(w, ids), {});
}
// (s54) The same as the game's Arsenal shows it: the Arsenal counts some evolutions that wait for a condition
// (PantheonAttacks.ARSENAL_WHEN), most of them in the Incarnon form only. For the bench's numbers and the checks
// against the game; the damage a second and the fight keep forgeWithPerks.
function forgeArsenalPerks(w, build, split, ids) {
  const A = PantheonAttacks.ARSENAL_WHEN || { normal: {}, form: {} };
  return PantheonAttacks.withPerks(typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon : null, build, split, forgeChosenPerks(w, ids), A.normal, A.form);
}

// The address of an Incarnon evolution's own icon for this weapon, or null. The icons are hosted on the WARFRAME
// Wiki; the helper fetches one the first time it is wanted (/wikiicon) and keeps it. name: the evolution's name
// ("Incarnon Form" for the first). Asked for only on a weapon whose Incarnon is installed (forgeIncarnonOn).
function forgeEvoIcon(w, name) {
  const t = typeof wiki !== 'undefined' && wiki && wiki.incarnonIcons, I = typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon : null;
  if (!t || !t.pages || !I || !w) return null;
  const gun = I.familyOf(w.name), form = gun ? null : I.MELEE_FORMS.find(f => f.weapons.includes(w.name));
  const page = gun ? gun.family.source : form ? form.source : null, file = page && t.pages[page] ? t.pages[page][name] : null;
  return file && t.files && t.files[file] ? '/wikiicon?file=' + encodeURIComponent(file) : null;
}
// What the wiki's page says an evolution does, every line (PantheonInfo.evolutionLines), for this weapon.
function forgeEvoLines(w, name) {
  const t = typeof wiki !== 'undefined' && wiki && wiki.incarnonIcons, I = typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon : null;
  if (!t || !I || !w || typeof PantheonInfo === 'undefined') return [];
  const gun = I.familyOf(w.name), form = gun ? null : I.MELEE_FORMS.find(f => f.weapons.includes(w.name));
  const page = gun ? gun.family.source : form ? form.source : null;
  return page ? PantheonInfo.evolutionLines(t, page, w.name, name) : [];
}
// Whether your copy of the weapon has its Incarnon (the adapter installed, or an Incarnon weapon's evolutions begun).
function forgeIncarnonOn(owned) { return !!owned && typeof PantheonAccount !== 'undefined' && PantheonAccount.fittings(owned).incarnon; }
// An evolution's mark: its own icon when there is one to show, with the tier's numeral under it until it has loaded
// (and for good when it cannot be had).
function forgeEvoMark(numeral, src) {
  const mark = el('span', { class: 'evo-mark' }, el('b', {}, numeral));
  if (src) {
    const img = el('img', { class: 'evo-icon', src, alt: '', loading: 'lazy', draggable: 'false' });
    img.addEventListener('load', () => mark.classList.add('evo-has-icon'), { once: true });
    img.addEventListener('error', () => img.remove(), { once: true });
    mark.append(img);
  }
  return mark;
}

// The Incarnon Genesis adapter a weapon takes: { name, id (its game id, for its picture; null when the game data has
// no such item) }, or null for a weapon that takes none (an Incarnon weapon needs no adapter).
function forgeIncarnonAdapter(w) {
  if (!w || typeof PantheonIncarnon === 'undefined') return null;
  const gun = PantheonIncarnon.familyOf(w.name), form = gun ? null : PantheonIncarnon.MELEE_FORMS.find(f => f.weapons.includes(w.name));
  const name = gun ? gun.family.source : form ? form.source : '';
  if (!/Incarnon Genesis$/.test(name)) return null;
  const item = forgeList('ExportResources').find(r => r.name === name);
  return { name, id: item ? item.uniqueName : null };
}

// What the account knows of the Warframe named in Kata: its config's aura and arcanes and its Archon shards, as
// short lines for a check's record. Several Warframes of one name: the most used one. Nothing when it is not yours.
function forgeFrameRecord(idx, name, configNo) {
  const out = { frameConfig: '', frameAura: '', frameArcanes: [], frameShards: [], configs: [] };
  const key = String(name || '').trim().toLowerCase();
  if (!key || !account) return out;
  const mine = account.arsenal.filter(a => a.source === 'Suits' && a.name.toLowerCase() === key).sort((a, b) => (b.xp || 0) - (a.xp || 0))[0];
  if (!mine) return out;
  const tidy = (s, n) => String(s || '').replace(/[^\w .,'()&+/:%-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const nameOf = type => { const m = idx.modById.get(type) || idx.arcaneById.get(type) || (account.mods || []).find(x => x.type === type); return m ? m.name : PantheonLabels.name(type); };
  out.configs = (mine.builds || []).map(c => ({ config: c.config, label: CONFIG_LETTERS[c.config] + (c.name ? ' (' + c.name + ')' : '') }));
  const cfg = (mine.builds || []).find(c => c.config === configNo) || (mine.builds || [])[0];
  if (cfg) {
    out.frameConfig = tidy(CONFIG_LETTERS[cfg.config] + (cfg.name ? ' (' + cfg.name + ')' : ''), 60).replace(/[:%]/g, ' ');
    out.frameAura = cfg.aura ? tidy(nameOf(cfg.aura.type), 60).replace(/[:%]/g, ' ') : '';
    out.frameArcanes = (cfg.arcanes || []).slice(0, 2).map(a => tidy(nameOf(a.type), 60)).filter(Boolean);
  }
  out.frameShards = (mine.shards || []).slice(0, 5).map(s => tidy(s.colour + (s.tauforged ? ' (tauforged)' : '') + ': ' + s.stat, 80)).filter(Boolean);
  // Its health, shields, armour, energy and sprint speed with that config (plan 20 step 2a), as the arsenal shows them:
  // nothing triggered, so conditional bonuses are left out. Shown on the page only, not saved with the check.
  const base = typeof frameBaseFor === 'function' ? frameBaseFor({ id: mine.type, name: mine.name }) : null;
  if (base) {
    const v = mine.invigoration, on = v && PantheonAccount.invigorationActive(v, Date.now());
    const mods = cfg ? [].concat(cfg.mods || [], [cfg.aura, cfg.exilus]).filter(Boolean).map(s => ({ mod: idx.modById.get(s.type) || idx.auraById.get(s.type), rank: s.rank })).filter(x => x.mod) : [];
    const arcanes = cfg ? (cfg.arcanes || []).map(s => ({ arcane: idx.arcaneById.get(s.type), rank: s.rank })).filter(x => x.arcane) : [];
    out.frameStats = PantheonFrameStats.build(base, { mods, arcanes, shards: mine.shards || [], invigorations: on && v.utility ? [v.utility.name] : [] });
  }
  return out;
}

// A weapon's own punch through in metres from the wiki table: a number (0 when the table lists the weapon without
// one), or null when the table is not loaded or does not know the weapon (then Kata has no Punch Through row).
function forgeOwnPunchThrough(w) {
  if (!w || typeof wiki === 'undefined' || !wiki || !wiki.weaponSlots || !Object.keys(wiki.weaponSlots).length) return null;
  const row = wiki.weaponSlots[w.uniqueName];
  return row ? (Number(row.punchThrough) || 0) : null;
}

// The rows Kata compares for a build: one total per attack when the weapon has several (the arsenal lists each
// attack's total separately, the explosion as "Radial attack"), then the other numbers of the first attack.
function forgeKataRows(build, mode) {
  let rows = PantheonWeapon.kataExpected(build);
  if (mode && mode.attacks.length > 1) {
    const dmg = mode.attacks.map((a, i) => ({ key: i ? 'damage' + (i + 1) : 'damage', label: 'Total damage, ' + a.name + (a.shotType === 'AoE' ? ' (radial attack)' : ''), unit: '',
      value: PantheonWeapon.kataExpected(Object.assign({}, build, mode.extraSum ? { extraSum: mode.extraSum } : null, { weapon: a.weapon })).find(r => r.key === 'damage').value }));
    const first = PantheonWeapon.kataExpected(Object.assign({}, build, mode.extraSum ? { extraSum: mode.extraSum } : null, { weapon: mode.attacks[0].weapon })).filter(r => r.key !== 'damage');
    rows = dmg.slice(0, 4).concat(first);
  }
  return rows;
}

// The weapon maths' outside sums: the Warframe's Archon shards that act on the weapon, and (plan 28 step 3) the
// Warframe's ability buffs the player has switched on (forge.abilityBuffs, put there by the loadout screen).
function forgeExtraSum(shardSum, buffs, w, gifts) {
  const out = Object.assign({}, shardSum || {});
  // (s54) What the loadout's other weapons and its companion give this weapon (PantheonWeapon.gearGifts).
  if (gifts && gifts.length) for (const [k, v] of Object.entries(PantheonWeapon.giftSum(gifts))) out[k] = (out[k] || 0) + v;
  if (buffs && buffs.length && typeof PantheonLoadout !== 'undefined') for (const [k, v] of Object.entries(PantheonLoadout.buffSum(buffs, { melee: !!w && PantheonWeapon.isMelee(w), slot: w && w.productCategory === 'LongGuns' ? 'primary' : w && w.productCategory === 'Pistols' ? 'secondary' : '' }))) out[k] = (out[k] || 0) + v;
  return out;
}
// (s52) What a weapon's Incarnon costs to install, against what the account holds, with a button that makes goals
// of what is short. Folded under the mods; nothing for a weapon with no Incarnon or no cost list.
let forgeIncarnonNote = '';
function forgeIncarnonCostBox(w, redraw) {
  if (typeof PantheonIncarnon === 'undefined' || !PantheonIncarnon.costsHeld || !wiki || !wiki.incarnonIcons || typeof plainDetails !== 'function') return null;
  const c = PantheonIncarnon.costsOf(wiki.incarnonIcons, w.name);
  if (!c || !c.install.length) return null;
  const stock = account && typeof PantheonGoals !== 'undefined' ? PantheonGoals.stockOf(account, null).counts : null;
  const find = name => {
    const rows = (catalogue || []).filter(r => r && r.name === name && r.id);
    if (!rows.length) return null;
    const pid = r => PantheonGoals.plainId(r.id), held = rows.find(r => stock && stock.get(pid(r)) > 0) || rows.find(r => r.category === 'Resource') || rows[0];
    return { id: pid(held), have: stock ? stock.get(pid(held)) || 0 : null };
  };
  const h = PantheonIncarnon.costsHeld(c, find), n = x => Number(x).toLocaleString(PantheonFormat.locale());
  const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'To install it'), el('th', {}, 'Needed'), el('th', {}, 'You have'), el('th', {}, 'Still short')));
  for (const r of h.rows) t.append(el('tr', {}, el('td', {}, r.id && typeof itemPicture === 'function' ? itemPicture(r.id, 's', '') : null, ' ' + r.name), el('td', {}, n(r.count)),
    el('td', {}, r.have == null || !account ? '\u2014' : n(r.have)), el('td', {}, r.short == null || !account ? '\u2014' : r.short ? n(r.short) : 'none')));
  const toGoals = async () => {
    let made = 0;
    for (const r of h.short) { if (!r.id) continue; try { await postJson('/api/goals/save', { id: ganeshaNewId(), item: r.id, count: r.count }); made++; } catch (e) { forgeIncarnonNote = 'Not saved: ' + e.message; } }
    if (made) { forgeIncarnonNote = made + PantheonFormat.word(made, ' goal', ' goals') + ' added in Ganesha.'; if (typeof ganeshaGoals !== 'undefined') ganeshaGoals = null; }
    if (redraw) redraw();
  };
  const canGoal = account && h.short.some(r => r.id) && typeof ganeshaNewId === 'function';
  return plainDetails('forge.incarnon', 'What its Incarnon costs',
    el('div', { class: 'table-wrap' }, t),
    el('p', {}, !account ? 'Load your account in Inventory to see what you have.' : h.ready ? 'You have everything to install it.' : h.short.length ? 'You are short of ' + h.short.length + PantheonFormat.word(h.short.length, ' thing.', ' things.') : '',
      h.unknown ? ' ' + h.unknown + PantheonFormat.word(h.unknown, ' name is', ' names are') + ' not in the game data Pantheon has, so not counted.' : ''),
    canGoal ? el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', 'data-incarnon-goals': '1', onclick: toGoals }, 'Add what is short to your goals'), el('span', { class: 'dim', role: 'status' }, forgeIncarnonNote)) : forgeIncarnonNote ? el('p', { class: 'dim', role: 'status' }, forgeIncarnonNote) : null,
    c.platinum ? el('p', { class: 'dim' }, 'Or ' + c.platinum + ' platinum once from Cavalero, with those resources included.') : null,
    c.challenges.length ? el('p', { class: 'dim' }, PantheonFormat.word(c.challenges.length, 'Its challenge: ', 'Its challenges, one for each step of evolutions: ') + c.challenges.map((x, i) => (c.challenges.length > 1 ? (i + 1) + '. ' : '') + x).join(' ')) : null,
    el('p', { class: 'dim' }, 'The list is the WARFRAME Wiki\'s page for this Incarnon. Pantheon cannot see whether yours is already installed. A goal is for the whole amount, so Ganesha counts what you already hold.'));
}
// (s52) The weapon as its stance makes it: the Dark Split-Sword with a Heavy Blade stance takes that form's numbers.
function forgeStanceForm(idx, w, stanceRef) {
  if (typeof PantheonAttacks === 'undefined' || !PantheonAttacks.stanceForm || !wiki || !wiki.weaponAttacks || !stanceRef) return w;
  return PantheonAttacks.stanceForm(w, idx.stanceById.get(stanceRef.id), wiki.weaponAttacks, PantheonWeapon.TYPES);
}
// A saved build (as stored with a Kata check) -> what the engine takes, and how many of its mods are not in this
// game data any more (then the check cannot be worked out again honestly).
function forgeEngineBuild(idx, w, b) {
  const rivenType = forgeRivenType(idx, w);
  const rivenMod = rivenType && b.riven ? PantheonRiven.toMod(b.riven.stats, rivenType.upgradeEntries) : null;
  let missing = 0;
  const slot = (s, byId) => { if (!s) return null; const m = byId.get(s.id); if (!m) { missing++; return null; } return { mod: m, rank: s.rank }; };
  const frameOn = forgeUses('frame', b);
  const build = {
    weapon: forgeStanceForm(idx, w, b.stance),
    // (s57) The stance by name, for its share of Condition Overload-style bonuses (the wiki's Stances table).
    stanceName: b.stance && idx.stanceById.get(b.stance.id) ? idx.stanceById.get(b.stance.id).name || '' : '',
    mods: (b.mods || []).map(s => !s ? null : /\/Randomized\//.test(s.id) ? (rivenMod ? { mod: rivenMod, rank: 0 } : (missing++, null)) : slot(s, idx.modById)),
    exilus: slot(b.exilus, idx.modById), arcane: slot(b.arcane, idx.arcaneById), aura: frameOn ? slot(b.aura, idx.auraById) : null, aura2: frameOn && b.twoAuras ? slot(b.aura2, idx.auraById) : null,
    frameArcanes: frameOn ? (b.frameArcanes || []).map(a => { const s = slot(a, idx.arcaneById); return s ? Object.assign(s, { active: a.active !== false, residual: a.residual }) : null; }) : [],
    modSets: idx.modSets, framePassive: b.framePassive || '', framePassiveActive: Number(b.framePassiveActive) || 0, weaponClassName: forgeOwnSlots(w).class || '', weaponPunchThrough: forgeOwnPunchThrough(w),
    valence: b.valence && b.valence.element ? b.valence : null,
    unmet: Array.isArray(b.unmet) ? b.unmet : [], frameStats: frameOn && b.frameStats ? b.frameStats : null,   // plan 29: fitted items whose condition the loadout cannot meet (forgeNeedsAudit)
    extraSum: forgeExtraSum(PantheonWeapon.shardSum(forgeUses('shards', b) ? b.shards : [], w, { maxEnergy: frameOn && b.frameStats ? b.frameStats.energy : null }).sum, frameOn ? b.abilityBuffs : null, w, frameOn && b.frameFrom ? b.frameFrom.gifts : null),
    conditions: Object.assign({ galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {}, aiming: false, weakPoint: false, triggered: false, weakPointShare: 0, weakPointMultiplier: 3, weakPointHead: true }, b.conditions)
  };
  return { build, missing };
}

// Every saved check that carries its build, worked out again with today's calculation. Returns one entry per check:
// { check, weapon, result (PantheonWeapon.kataRerun) } or { check, why } when it cannot be worked out.
function forgeRerunChecks(idx) {
  return (forgeChecks || []).map(c => {
    if (!c.build) return { check: c, why: 'saved before checks kept their build' };
    const w = idx.byId.get(c.weapon);
    if (!w) return { check: c, why: 'the weapon is not in this game data' };
    const made = forgeEngineBuild(idx, w, c.build);
    if (made.missing) return { check: c, weapon: w, why: made.missing + ' of its mods are not in this game data' };
    const rawSplit = (typeof PantheonAttacks !== 'undefined' && wiki && wiki.weaponAttacks) ? PantheonAttacks.splitAttacks(w, wiki.weaponAttacks[w.uniqueName]) : null;
    const evolved = forgeArsenalPerks(w, made.build, rawSplit, c.build.perks), split = evolved.split;
    const mode = split && split.modes.length ? split.modes[Math.min((c.context && c.context.mode) || 0, split.modes.length - 1)] : null;
    const now = {}; for (const r of forgeKataRows(evolved.build, mode)) now[r.key] = r.value;
    return { check: c, weapon: w, result: PantheonWeapon.kataRerun(c.rows, now) };
  });
}

// A weapon's own slot polarities from the wiki table ({ exilus, stance, mods[] }; the wiki says which polarities the
// mod slots carry, not which slots). Empty when the table is not loaded or does not list the weapon.
function forgeOwnSlots(w) {
  return (w && typeof wiki !== 'undefined' && wiki && wiki.weaponSlots && wiki.weaponSlots[w.uniqueName]) || {};
}

// Slot polarities a player corrected by hand, per weapon (DE id), kept in this browser:
// { mods: [8 polarities, '' none], exilus, stance, at }. Hephaestus and the build planner use them before any guess.
const SLOT_POLARITY_KEY = 'pantheon.slotPolarities';   // (2026-12-19) one per account (PantheonAccountStorage)
function savedSlotPolaritiesAll() {
  try { const v = JSON.parse(localStorage.getItem(PantheonAccountStorage.name(SLOT_POLARITY_KEY)) || '{}'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; }
}
function savedSlotPolarities(id) { const v = savedSlotPolaritiesAll()[id]; return v && Array.isArray(v.mods) ? v : null; }
function saveSlotPolarities(id, v) {
  const all = savedSlotPolaritiesAll();
  // (aura: a Warframe's aura slot; the Warframe build page saves a Warframe's correction here under its game id.)
  if (v) all[id] = { mods: v.mods.slice(0, FORGE_SLOTS).map(p => p || ''), exilus: v.exilus || '', stance: v.stance || '', aura: v.aura || '', at: Date.now() }; else delete all[id];
  try { localStorage.setItem(PantheonAccountStorage.name(SLOT_POLARITY_KEY), JSON.stringify(all)); return true; } catch (e) { return false; }
}

// What a weapon's slots carry. from: 'saved' (your correction), 'account' (your Forma from the account file, the
// slots it does not list given the weapon's own polarities from the wiki) or 'wiki' (the weapon's own only). The
// wiki does not say which slots its own polarities are on: they go under the mods they fit (modPols: each slot's mod
// polarity, null = empty; PantheonCapacity.placeOwn).
function weaponSlotPolarities(w, modPols) {
  const C = PantheonCapacity, shown = p => (p && p !== 'AP_UNIVERSAL') ? p : '';
  const saved = savedSlotPolarities(w.uniqueName);
  if (saved) return { mods: Array.from({ length: FORGE_SLOTS }, (_, i) => saved.mods[i] || ''), exilus: saved.exilus || '', stance: saved.stance || '', from: 'saved' };
  const own = forgeOwnSlots(w);
  const owned = typeof account !== 'undefined' && account && account.arsenal ? forgeOwnedFor(w) : null;
  // (2026-12-19) An exalted weapon (SpecialItems) is laid out as the weapon it is, so its Exilus and stance Forma are
  // read too (on a gun the Exilus at 8; on a melee weapon the stance at 8 and Exilus at 9, or Exilus at 8 with no stance slot).
  const kind = owned && owned.source === 'SpecialItems' ? { kind: { LongGuns: 'Primary', Pistols: 'Secondary', Melee: 'Melee' }[w.productCategory],
    stance: w.productCategory !== 'Melee' || !(typeof PantheonAbilities !== 'undefined' && PantheonAbilities.exaltedSlots) || PantheonAbilities.exaltedSlots(w.name).exilus } : undefined;
  const sp = owned ? C.slotPolarities(owned.polarity, owned.source, kind) : null;
  const r = C.placeOwn(sp ? sp.mods : new Array(FORGE_SLOTS).fill(null), own.mods || [], modPols);
  return { mods: r.mods.map(shown), exilus: sp && sp.exilus !== null ? shown(sp.exilus) : (own.exilus || ''), stance: sp && sp.stance !== null ? shown(sp.stance) : (own.stance || ''),
    from: owned && (owned.polarity || []).length ? 'account' : 'wiki' };
}

// The forge's slot polarities for weapon w and its current mods (weaponSlotPolarities); remembers where they came from.
function forgePlaceOwn(idx, w, rivenType) {
  const modPols = forge.mods.slice(0, FORGE_SLOTS).map(s => {
    if (!s) return null;
    if (s.riven) return (forge.riven && forge.riven.polarity) || (rivenType && rivenType.polarity) || '';
    const m = idx.modById.get(s.id);
    return (m && m.polarity) || '';
  });
  const r = weaponSlotPolarities(w, modPols);
  forge.polaritiesFrom = r.from;
  return { mods: r.mods, exilus: r.exilus, stance: r.stance };
}

// The exalted weapons the weapon picker lists, each with the Warframe that carries it: those the Warframe tab lists for
// each Warframe (PantheonAbilities.associated: the wiki's abilities and DE's own exalted items by the Warframe's name,
// which brings in Garuda's Talons, not in the wiki's weapon list, 2026-12-19). [{ label, frame }]
function forgeExaltedPick() {
  try {
    if (typeof wiki === 'undefined' || !wiki || !wiki.abilities || typeof PantheonAbilities === 'undefined' || !PantheonAbilities.associated || typeof framePlannerFrames !== 'function') return [];
    const exported = forgeList('ExportWeapons'), ids = new Set(exported.map(w => w && w.uniqueName)), seen = new Set(), out = [];
    for (const f of framePlannerFrames()) {
      for (const x of PantheonAbilities.associated(wiki.abilities, f, exported)) {
        if (!x || x.kind !== 'weapon' || !ids.has(x.id) || seen.has(x.id)) continue;
        seen.add(x.id);
        out.push({ label: x.name + ' · Exalted (' + f.name + ')', frame: f, id: x.id });
      }
    }
    return out.sort((a, b) => a.label.localeCompare(b.label));
  } catch (e) { return []; }
}

// One of your equipped configs (account.js "builds") -> the forge. Returns a list of what could not be placed.
function forgeFromEquipped(idx, w, owned, cfg) {
  const notes = [];
  const rivenType = forgeRivenType(idx, w);
  forge.buildId = null;
  forge.name = w.name + ' (your config ' + CONFIG_LETTERS[cfg.config] + ')';
  // Its entry in the learning set (same id as 'Add my equipped weapon builds').
  forge.sampleId = owned && owned.id ? (owned.id.toLowerCase().replace(/[^a-z0-9]/g, '') + 'c' + cfg.config).slice(0, 32) : null;
  forge.sampleSource = 'equipped';
  forge.notes = '';
  forge.riven = null;
  forge.mods = cfg.mods.map(slot => {
    if (!slot) return null;
    if (slot.riven) {
      const r = account.rivens.find(x => x.id === slot.riven);
      if (!rivenType || !r) { notes.push('a riven Pantheon could not read'); return null; }
      const entries = rivenType.upgradeEntries.filter(e => e.upgradeValues && e.upgradeValues[0] && e.upgradeValues[0].locTag);
      const rank = r.rank == null ? 0 : r.rank;
      forge.riven = { rank, polarity: r.polarity || '', stats: PantheonRiven.decode(r, entries, rank) };
      return { id: rivenType.uniqueName, rank: 0, riven: true };
    }
    const m = idx.modById.get(slot.type);
    if (!m) { notes.push('a mod not in this game data (' + PantheonLabels.name(slot.type) + ')'); return null; }
    return { id: m.uniqueName, rank: Math.min(slot.rank, m.levelStats.length - 1) };
  });
  const ex = cfg.exilus && idx.modById.get(cfg.exilus.type);
  forge.exilus = ex ? { id: ex.uniqueName, rank: Math.min(cfg.exilus.rank, ex.levelStats.length - 1) } : null;
  const st = cfg.stance && idx.stanceById.get(cfg.stance.type);
  forge.stance = st ? { id: st.uniqueName, rank: Math.min(cfg.stance.rank, Number(st.fusionLimit) || 0) } : null;
  // Slot polarities: your correction, else your Forma plus the weapon's own (weaponSlotPolarities).
  forge.polarities = forgePlaceOwn(idx, w, rivenType);
  forge.configTab = cfg.config;
  // Its arcanes, each in the slot that takes it: an Arch-gun has two, a Primary arcane's and a Secondary one's (s57), and
  // the second is set (or emptied) too, so one from the build open before does not stay (2026-12-19).
  const arcs = cfg.arcanes.map(a => idx.arcaneById.get(a.type) && { a, def: idx.arcaneById.get(a.type) }).filter(Boolean);
  const arcIn = (slot, not) => arcs.find(x => x !== not && PantheonWeapon.arcaneSlotFits(x.def, w, slot)) || null;
  const arc = arcIn(0, null), arc2 = PantheonWeapon.arcaneSlotCount(w) > 1 ? arcIn(1, arc) : null;
  const arcSlot = x => (x ? { id: x.def.uniqueName, rank: Math.min(x.a.rank, x.def.levelStats.length - 1) } : null);
  forge.arcane = arcSlot(arc);
  forge.arcane2 = arcSlot(arc2);
  if (arc || arc2) {
    const most = Math.max(0, ...[forge.arcane, forge.arcane2].filter(Boolean).map(s => Math.max(0, ...PantheonWeapon.modEffects(idx.arcaneById.get(s.id), s.rank).conditional.map(c => c.stacks))));
    forge.conditions = Object.assign({}, forge.conditions, { arcaneStacks: most });
  }
  forge.valence = owned.valence ? { element: owned.valence.element, percent: owned.valence.percent } : { element: '', percent: 0 };
  // Its Incarnon evolutions as you chose them in the game; the section's switch follows (on when there are some).
  const ownPerks = forgeOwnPerks(w, owned);
  if (ownPerks) { forge.perks = ownPerks; forge.use = Object.assign({ evo: null, frame: null, shards: null }, forge.use, { evo: null }); }
  if (cfg.missing) notes.push(cfg.missing + ' mod' + (cfg.missing > 1 ? 's' : '') + ' no longer in your inventory');
  // The Warframe sections under the mods, from the Warframe of the loadout this weapon is in.
  forgeFromLoadout(idx, w, owned, cfg.config, null);
  return notes;
}

// The upgrade screen's numbers of a weapon build as a column (the weapon bench's own table, without its "what adds to
// it" lines): for a Warframe's exalted weapon on the Warframe tab. build: the engine's build; state: { mode } (which
// fire or attack mode is shown; kept by the caller); redraw: called when another mode is picked.
function weaponStatsBox(w, build, state, redraw, notes, more) {
  const box = el('div', { class: 'bench-stats' }), melee = PantheonWeapon.isMelee(w);
  let modes = null;
  try { modes = PantheonAttacks.arsenalModes(PantheonWeapon, build, Object.assign({ split: null, formBuild: build, wikiEntry: wiki && wiki.weaponAttacks ? wiki.weaponAttacks[(build.weapon || {}).uniqueName] : null, formRecord: typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.formRecord : null }, more || {})); } catch (e) { modes = null; }
  if (!modes || !modes.length) { box.append(el('p', { class: 'dim bench-note' }, 'Pantheon couldn\'t work this weapon out.')); return box; }
  const shown = modes.find(m => m.index === (state.mode || 0)) || modes[0];
  const shownAs = (v, d) => fmt(PantheonInfo.gameRound(v, d), d);   // rounded as the game's Arsenal rounds
  const unitText = u => (u === '%' ? '%' : u === 'x' ? '\u00d7' : u === 's' ? 's' : '');
  const table = el('table', { class: 'bench-table' });
  const two = (v, f, text) => [el('td', {}, text(v)), el('td', { class: 'bench-full' + (f == null || Math.abs(f - v) < 5e-4 * Math.max(1, Math.abs(v)) ? ' bench-same' : '') }, f == null ? '\u2014' : text(f))];
  table.append(el('tr', { class: 'bench-cols' }, el('th', {}, ''), el('th', { title: 'What the game\'s arsenal shows: nothing triggered.' }, 'Arsenal'), el('th', { title: 'With every conditional of this build turned on.' }, 'All on')));
  const line = (label, value, cls, info, full, text) => { const tr = el('tr', cls ? { class: cls } : {}, el('td', {}, label), ...two(value, full, text)); if (info) infoTip(tr, info); table.append(tr); };
  const cardOf = a => (a && a.card) || {};
  const stat = (row, a) => line(row.label, row.value, '', () => weaponStatInfo(row.key, row, { attack: cardOf(a || shown.attacks[0]), melee }), row.full, v => shownAs(v, row.unit === 'x' || row.key === 'fireRate' ? 2 : 1) + unitText(row.unit));
  // (2026-12-26) What Tau on the enemy makes of the status chance, for a weapon that deals Tau (PantheonStatus.tauRow).
  const withTau = (r, a) => { stat(r, a); const t = PantheonStatus.tauRow(r, shown.attacks, 0); if (t) line(t.label, t.value, 'bench-tau', () => tauStatusInfo(t), t.full, v => fmt(v, 1) + '%'); };
  shown.stats.forEach(r => withTau(r));
  const several = shown.attacks.length > 1;
  for (const a of shown.attacks) {
    if (several) table.append(el('tr', { class: 'bench-attack' }, el('th', { colspan: '3', scope: 'colgroup' }, a.name)));
    a.own.forEach(r => withTau(r, a));
    a.types.forEach((d, i) => line(damageChip(d.type), d.value, i || several ? 'bench-dmg' : 'bench-dmg bench-dmg-first', () => damageTypeInfo(d.type, { value: d.value, full: d.full }), d.full, v => shownAs(v, 1)));
    line('Total damage', a.total, 'bench-total', () => weaponStatInfo('damage', { label: 'Total damage', value: a.total, full: a.totalFull }, { attack: cardOf(a), melee }), a.totalFull, v => shownAs(v, 1));
  }
  const picks = modes.length > 1 ? el('div', { class: 'bench-modes', role: 'group', 'aria-label': melee ? 'Attack mode' : 'Fire mode' },
    ...modes.map(m => el('button', { class: 'bench-mode', type: 'button', 'aria-pressed': String(m === shown), onclick: () => { state.mode = m.index; redraw(); } }, m.name || 'Normal'))) : null;
  box.append(...[el('div', { class: 'bench-heading' }, melee ? 'MELEE' : 'WEAPON'), picks, table, ...(notes || []).map(n => el('p', { class: 'dim bench-note' }, n))].filter(Boolean));
  return box;
}

// (2026-12-26) Melee Influence on the Damage view: what it puts on each other enemy in range, element by element
// (PantheonPlanner.influenceOf). Its Heat and Cold hold what Arcane Thermodynamic adds, as the hit's do. arcane: the
// weapon's own ({ mod, rank }); r: the weapon result; card, maths: the view's figure maker and its notes. [] without it.
function forgeInfluenceSection(arcane, r, card, maths) {
  const a = arcane && arcane.mod, lv = a && Array.isArray(a.levelStats) ? a.levelStats[Math.max(0, Math.min(a.levelStats.length - 1, Number(arcane.rank) || 0))] : null;
  const x = lv ? PantheonPlanner.influenceOf(r, (lv.stats || []).join(' ')) : null;
  if (!x) return [];
  const head = el('h2', {}, a.name + ': on each other enemy');
  if (!(x.up > 0)) return [head, el('p', { class: 'dim', 'data-influence': 'none' }, 'Nothing spreads: this build lands no Electricity status, and only that starts it.')];
  const table = el('table', { class: 'data', 'data-influence': String(x.types.length) }, el('tr', {}, el('th', {}, 'Status spread'), el('th', {}, 'Times a second while up'), el('th', {}, 'The hit\'s damage of this type'), el('th', {}, 'The status\'s own damage')));
  for (const t of x.types) table.append(el('tr', {}, el('td', {}, PantheonPictures.damageUrl(t.type) ? damageChip(t.type) : t.type), el('td', {}, fmt(t.rate, 2)), el('td', {}, fmt(t.hit, 0)), el('td', {}, t.status > 0 ? fmt(t.status, 0) : '\u2014')));
  maths.push(el('p', { class: 'dim' }, a.name + ' (WARFRAME Wiki, read 2026-12-26): each elemental status of a melee hit also lands on the other enemies in range and deals them the hit\'s damage of that element, critical hits averaged in. Heat and Cold include what Arcane Thermodynamic adds. The figures are for normal hits, before the enemy\'s weaknesses and armour and without faction mods (which count twice on the hit\'s part and three times on the status). A glaive\'s throw doesn\'t start it. Not checked in the game.'));
  return [head, el('div', { class: 'figures' },
    card('Damage a second to each', fmt(x.perSecond, 0), 'every other enemy within ' + fmt(x.radius, 0) + ' m, averaged over the time it is up and not; before armour'),
    card('Up', pct(x.up), pct(x.chance) + ' chance on an Electricity status, for ' + fmt(x.seconds, 0) + ' s')), el('div', { class: 'table-wrap' }, table)];
}

// ---- What an equipped item needs, against what the config can do (PantheonNeeds; the warning marks on the slots) ----
// What Pantheon knows of a Warframe config: frame { id (game id), name }, its Helminth ability { ability, slot } and
// the mods and arcanes on it (game-data entries). No Warframe, or no ability table: the Warframe is "not known" and
// nothing that depends on it is warned about.
function needsFrameContext(frame, helminth, items) {
  const none = { frame: null, abilities: [], frameItems: items || [] };
  if (!frame || typeof PantheonNeeds === 'undefined' || typeof PantheonKitSynergy === 'undefined' || typeof wiki === 'undefined' || !wiki || !wiki.abilities) return none;
  const table = wiki.abilities, row = PantheonAbilities.frameOf(table, { id: frame.id, name: frame.name });
  if (!row) return none;
  const kit = PantheonKitSynergy.kitOf(PantheonAbilities, table, row.name, helminth && helminth.ability ? helminth : null).map(k => k.ability).filter(a => a && !a.missing);
  const base = typeof frameBaseFor === 'function' ? frameBaseFor({ id: frame.id, name: frame.name }) : null;
  return { frame: { name: frame.name, shield: base && base.rank0 ? Number(base.rank0.shield) : null, passive: row.passive || '' }, abilities: kit, frameItems: (items || []).filter(Boolean) };
}
// What the account says of the other gear that goes with a Warframe: the Residual arcanes on the weapons of the saved
// loadouts given (or of every loadout holding the Warframe `frameId`), and whether one has an Archgun.
function needsLoadoutContext(idx, frameId, presetId) {
  const all = (account && account.presets) || [], want = String(frameId || '').toLowerCase();
  const one = presetId ? all.filter(p => p.id === presetId) : [];
  const list = one.length ? one : all.filter(p => want && p.items && p.items.frame === want);
  if (!list.length) return { known: false };
  const residual = []; let archgun = false;
  for (const p of list) {
    if (p.items.archgun) archgun = true;
    for (const slot of ['primary', 'secondary', 'melee']) {
      const it = p.items[slot] && account.arsenal.find(a => a.id && String(a.id).toLowerCase() === p.items[slot]);
      const want2 = (p.configs || {})[slot], cfgs = it ? (it.builds || []).filter(c => want2 == null || c.config === want2) : [];
      for (const c of cfgs) for (const a of c.arcanes || []) { const d = idx.arcaneById.get(a.type); if (d && /^Residual /.test(d.name) && !residual.includes(d.name)) residual.push(d.name); }
    }
  }
  const where = list.length === 1 ? 'the loadout \u201c' + list[0].name + '\u201d' : 'your ' + list.length + ' loadouts with this Warframe';
  return { known: true, residual, archgun, what: 'no weapon in ' + where, whatArchgun: where + PantheonFormat.word(list.length, ' has', ' have') + ' none in the heavy weapon slot' };
}
// What each item fitted on the weapon bench needs, against this weapon's own build, the Warframe it was opened with
// and (plan 29, s53) the rest of the loadout when the weapon was opened from the Loadout tab. Returns { warnings:
// { slot key: words }, unmet: [the game ids of the items so marked] }. The ids go to the weapon maths, which leaves
// their triggered parts out of the numbers (the owner: "an unmet bonus is left out and still warned").
function forgeNeedsAudit(idx, w, frameOn) {
  if (typeof PantheonNeeds === 'undefined' || !w) return { warnings: {}, unmet: [] };
  let res = null;
  try { res = PantheonWeapon.computeWeapon(forgeEngineBuild(idx, w, Object.assign({}, forge, { unmet: [] })).build); } catch (e) { res = null; }
  const kit = forge.frameKit, defOf = id => idx.modById.get(id) || idx.auraById.get(id) || idx.arcaneById.get(id) || null;
  const frameArcs = frameOn ? forge.frameArcanes.map(a => a && idx.arcaneById.get(a.id)).filter(Boolean) : [];
  const ctx = needsFrameContext(kit ? { id: kit.type, name: kit.name } : null, kit && kit.helminth, kit ? kit.items.map(defOf).filter(Boolean).concat(frameArcs) : frameArcs);
  ctx.weapon = res ? { name: w.name, types: res.perType || {}, statusChance: res.statusChance } : null;
  ctx.loadout = kit ? needsLoadoutContext(idx, kit.id, forge.frameFrom ? forge.frameFrom.presetId : null) : { known: false };
  const arcaneItem = forge.arcane && idx.arcaneById.get(forge.arcane.id);
  const own = [{ key: 'arcane0', item: arcaneItem }, { key: 'exilus', item: forge.exilus && idx.modById.get(forge.exilus.id) }]
    .concat(forge.mods.map((s, i) => ({ key: 'mod' + i, item: s && !s.riven ? idx.modById.get(s.id) : null })));
  // The loadout the weapon came from, with this bench's build in the weapon's own place; a bench opened by itself
  // knows only its own weapon ("cannot tell" for the rest).
  const fitted = own.map(s => s.item).filter(Boolean);
  const mine = { name: w.name, weapon: w, result: res, fitted };
  const fromLoadout = typeof forgeLoadoutGearWith === 'function' ? forgeLoadoutGearWith(idx, w, mine) : null;
  ctx.gear = fromLoadout ? fromLoadout.gear : PantheonNeeds.describe({ whole: false, items: [Object.assign({ slot: 'bench' }, mine)] });
  const self = fromLoadout ? fromLoadout.self : 'bench';
  const slots = own.map(s => Object.assign({ self }, s));
  // (A Warframe arcane sits on the Warframe: its words mean any weapon carried.)
  if (frameOn) forge.frameArcanes.forEach((a, i) => slots.push({ key: 'framearcane' + i, item: a && idx.arcaneById.get(a.id), self: '' }));
  const warnings = PantheonNeeds.audit(slots, ctx);
  const unmet = slots.filter(s => s.item && warnings[s.key]).map(s => s.item.uniqueName).filter(Boolean);
  forge.unmet = unmet;   // read by forgeEngineBuild and the bench's own numbers
  return { warnings, unmet };
}
// (Plan 29 step 4, s53) For the places that work a build out with no loadout around it (the weapon planner, Thoth,
// Athena, the saved builds): the game ids of the mods and arcanes this weapon can never set off by itself, whatever
// else is carried. Only what the words say of the weapon itself is judged ("On Critical Hit" on a weapon with no
// critical chance, "On Reload" on one that never reloads, a headshot on a melee weapon); anything that another piece
// of gear could do is left counted, since no loadout is known here. defs: game-data entries, or { mod } slots.
const needsNeverMetKept = new Map();
function needsNeverMet(w, defs) {
  if (typeof PantheonNeeds === 'undefined' || !PantheonNeeds.describe || !w) return [];
  const gear = PantheonNeeds.describe({ whole: false, items: [{ slot: 'bench', name: w.name, weapon: w }] }), out = [];
  for (const x of defs || []) {
    const d = x && x.mod ? x.mod : x;
    if (!d || !d.uniqueName) continue;
    const k = w.uniqueName + '|' + d.uniqueName;
    if (!needsNeverMetKept.has(k)) {
      let bad = false;
      try { bad = PantheonNeeds.verdicts(d, { gear, self: 'bench' }).some(v => v.verdict === 'notMet'); } catch (e) { bad = false; }
      if (needsNeverMetKept.size > 20000) needsNeverMetKept.clear();
      needsNeverMetKept.set(k, bad);
    }
    if (needsNeverMetKept.get(k)) out.push(d.uniqueName);
  }
  return out;
}
// The warnings under a bench: one line per marked slot, so they can be read without pointing at each slot.
function needsList(warnings, labelOf) {
  const keys = Object.keys(warnings || {});
  if (!keys.length) return null;
  return el('div', { class: 'needs-box', role: 'note', 'data-needs': String(keys.length) }, el('b', {}, keys.length === 1 ? 'One thing here has nothing to set it off, so its triggered bonus is left out of the numbers:' : keys.length + ' things here have nothing to set them off, so their triggered bonuses are left out of the numbers:'),
    el('ul', { class: 'needs-list' }, ...keys.map(k => el('li', {}, el('b', {}, labelOf(k) + ': '), warnings[k]))));
}

// Fill the Warframe sections (aura, arcanes, Archon shards, set pieces, the Warframe's passive) from the Warframe of
// a saved loadout of yours that holds this weapon: the loadout that uses this config of it, else the one you have on,
// else the first; presetId picks another of them. Returns forge.frameFrom, or null when no loadout holds the weapon
// (then nothing is changed).
function forgeFromLoadout(idx, w, owned, configNo, presetId) {
  forge.frameFrom = null;
  if (!account || !owned || !owned.id || typeof PantheonAccount === 'undefined' || !PantheonAccount.loadoutsWith) return null;
  // (Two copies of one weapon: the loadouts of the copy that is open first, then the other copies'.)
  const copies = [owned].concat(account.arsenal.filter(a => a.type === owned.type && a !== owned && a.id));
  const all = [].concat(...copies.map(c => PantheonAccount.loadoutsWith(account.presets || [], c.id, c === owned ? configNo : null)));
  const frameOf = x => account.arsenal.find(a => a.source === 'Suits' && a.id && String(a.id).toLowerCase() === x.frameId);
  const list = all.filter(frameOf);
  const hit = list.find(x => x.preset.id === presetId) || list[0];
  if (!hit) return null;
  const frame = frameOf(hit), builds = frame.builds || [];
  // The loadout says which config of the Warframe it uses; an empty config (no mods) is not in the list.
  const fcfg = hit.frameConfig == null ? builds[0] : builds.find(c => c.config === hit.frameConfig);
  const got = forgeFromFrame(idx, w, fcfg || { mods: [], exilus: null, aura: null, arcanes: [] }, frame);
  forge.framePassive = PantheonWeapon.passiveForFrame(frame.name);
  // (s54) The loadout's other weapons and its companion: the mods on them that give this weapon something.
  let gifts = [];
  try {
    const lo = PantheonLoadout.fromPreset(hit.preset, account.vehicles), list = [], itemOf = s => (s && s.itemId ? account.arsenal.find(a => a.id && String(a.id).toLowerCase() === String(s.itemId).toLowerCase()) : null);
    for (const key of ['primary', 'secondary', 'melee', 'companion']) {
      const s = lo.slots[key], item = itemOf(s);
      if (!item || copies.includes(item)) continue;
      const builds = item.builds || [], cfg = s.config != null ? builds.find(c => c.config === s.config) : builds[0];
      if (!cfg) continue;
      const one = { key, name: item.name, cfg };
      if (key === 'companion') {
        // (2026-12-19) Your MOA or Hound by the bench's id for it (its head part: PantheonCompanion.benchId), not its generic type.
        const cs = lo.slots.companionClaws, claws = itemOf(cs);
        one.benchId = PantheonCompanion.benchId(item);
        one.claws = claws ? ((claws.builds || []).find(b => b.config === cs.config) || (claws.builds || [])[0]) : null;
      }
      list.push(one);
    }
    gifts = forgeGearGifts(idx, w, list);
  } catch (e) { gifts = []; }
  got.gifts = gifts;
  forge.frameFrom = { presetId: hit.preset.id, preset: hit.preset.name, frame: frame.name, config: fcfg ? CONFIG_LETTERS[fcfg.config] : hit.frameConfig == null ? '' : CONFIG_LETTERS[hit.frameConfig], emptyConfig: !fcfg,
    got, gifts, choices: list.map(x => ({ id: x.preset.id, name: x.preset.name })) };
  return forge.frameFrom;
}
// What the mods of a loadout's other weapons and its companion give weapon w (PantheonWeapon.gearGifts). list: one entry
// an item: { key: its slot, name, cfg: its config }, and for the companion { benchId: the Companion tab's id for it,
// claws: its claws' config or null }. (2026-12-28: also for a loadout on the Loadout tab.)
function forgeGearGifts(idx, w, list) {
  const sources = list.map(x => {
    const src = { from: (x.key === 'companion' ? 'your companion ' : '') + x.name, mods: (x.cfg.mods || []).concat([x.cfg.exilus]).filter(Boolean).map(m => ({ mod: idx.modById.get(m.type), rank: m.rank })).filter(m => m.mod) };
    // What is known of the companion, for a bond mod that waits on it: its shields, and a beast's critical chance
    // from its claws as the loadout has them modded.
    if (x.key === 'companion') {
      const facts = {};
      try {
        const c = typeof companionForgeList === 'function' ? companionForgeList().find(z => z.uniqueName === x.benchId) : null;
        if (c) {
          const ev = PantheonCompanion.evaluate(c, src.mods, null);
          if (ev && ev.stats && ev.stats.shields && !ev.needsFrame) facts.shields = ev.stats.shields.value;
          const rec = wiki && wiki.gear ? PantheonCompanion.clawsRecord(wiki.gear, c, PantheonDamage.SLOTS) : null;
          if (rec && x.claws) facts.critChance = PantheonWeapon.computeWeapon({ weapon: rec, mods: (x.claws.mods || []).filter(Boolean).map(m => ({ mod: idx.modById.get(m.type), rank: m.rank })).filter(m => m.mod), conditions: {} }).critChance;
        }
      } catch (e) { /* not known: the bond mod is counted and the page says so */ }
      src.companion = facts;
    }
    return src;
  });
  return PantheonWeapon.gearGifts(w, sources);
}
// What was taken from a Warframe, in words: "2 set pieces, 1 arcane that buffs this weapon, aura Steel Charge, ...".
function forgeFrameGotText(got) {
  const parts = [];
  if (got.pieces) parts.push(got.pieces + ' set piece' + PantheonFormat.s(got.pieces));
  if (got.arcanes) parts.push(got.arcanes + PantheonFormat.word(got.arcanes, ' arcane that buffs', ' arcanes that buff') + ' this weapon');
  if (got.aura) parts.push('aura ' + got.aura);
  if (got.shards) parts.push(got.shards + ' Archon shard' + PantheonFormat.s(got.shards) + ' that act' + PantheonFormat.word(got.shards, 's', '') + ' on it');
  for (const g of got.gifts || []) parts.push(g.name + ' on ' + g.from + ' (' + (g.met === false ? 'not counted: it needs that ' + g.needs : g.words + (g.needs ? (g.met === true ? '; ' + g.needs : '; counted as if ' + g.needs) : '')) + ')');
  return parts.length ? parts.join(', ') : 'nothing on it changes this weapon';
}

// A Warframe config of yours -> set pieces on other gear and the Warframe arcanes that buff this weapon.
function forgeFromFrame(idx, w, frameCfg, frame) {
  const pieces = {};
  for (const slot of frameCfg.mods.concat([frameCfg.exilus, frameCfg.aura])) {
    const m = slot && idx.modById.get(slot.type);
    if (m && m.modSet) pieces[m.modSet] = (pieces[m.modSet] || 0) + 1;
  }
  forge.conditions = Object.assign({}, forge.conditions, { setPieces: pieces });
  const fits = frameCfg.arcanes.map(a => ({ a, def: idx.arcaneById.get(a.type) })).filter(x => x.def && PantheonWeapon.frameArcaneFits(x.def, w));
  forge.frameArcanes = [0, 1].map(i => fits[i] ? { id: fits[i].def.uniqueName, rank: Math.min(fits[i].a.rank, fits[i].def.levelStats.length - 1), active: true } : null);
  // Its aura, when it gives this weapon something, and the Warframe's Archon shards that act on this weapon.
  const auraDef = frameCfg.aura && idx.auraById.get(frameCfg.aura.type);
  const aura = auraDef && PantheonWeapon.auraFits(auraDef, w) ? { id: auraDef.uniqueName, rank: Math.min(Number(frameCfg.aura.rank) || 0, Number(auraDef.fusionLimit) || 0) } : null;
  // Jade's second aura is among the config's extra mods.
  const extra = (frameCfg.extra || []).find(s => s && idx.auraById.get(s.type)), auraDef2 = extra ? idx.auraById.get(extra.type) : null;
  const aura2 = auraDef2 && PantheonWeapon.auraFits(auraDef2, w) ? { id: auraDef2.uniqueName, rank: Math.min(Number(extra.rank) || 0, Number(auraDef2.fusionLimit) || 0) } : null;
  forge.aura = aura; forge.aura2 = aura2; forge.twoAuras = !!extra;
  const shardFits = PantheonWeapon.shardsFor(w);
  // (s58) All five of the Warframe's shards are kept, not only those that act on this weapon: a Violet shard's
  // Electricity grows with every Crimson, Azure and Violet shard on the Warframe. Those that do nothing here are
  // shown as such and left out of the numbers (PantheonWeapon.shardSum's `elsewhere`).
  const allShards = ((frame && frame.shards) || []).filter(x => x && x.colour).slice(0, 5);
  const shards = allShards.filter(x => shardFits.some(f => f.colour === x.colour && f.stat === x.stat));
  forge.shards = Array.from({ length: 5 }, (_, i) => (allShards[i] ? { colour: allShards[i].colour, stat: allShards[i].stat, tauforged: !!allShards[i].tauforged } : null));
  // Which Warframe and config these came from, for the check of what each item needs (not saved with a build).
  forge.frameKit = frame ? { type: frame.type, name: frame.name, id: frame.id || null, helminth: frameCfg.helminth || null,
    items: frameCfg.mods.concat([frameCfg.exilus, frameCfg.aura, extra], frameCfg.arcanes || []).filter(Boolean).map(s => s.type) } : null;
  // Both sections follow what was found: on when the Warframe gives this weapon something, else off.
  forge.use = Object.assign({ evo: null, frame: null, shards: null }, forge.use, { frame: null, shards: null });
  return { pieces: Object.values(pieces).reduce((a, b) => a + b, 0), arcanes: fits.length, aura: [aura && auraDef.name, aura2 && auraDef2.name].filter(Boolean).join(' and '), shards: shards.length };
}

function newBuildId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => chars[b % chars.length]).join('');
}

// The Forma planner (plan 27 item 3, s50; roadmap D1; Warframes too since s52): one weapon or Warframe that carries several of your saved builds. Which
// slot polarities let every picked build fit, with the fewest Forma (PantheonCapacity.sharedLayout).
// (Wave G [56], 2026-12-18; plan 27: "moving mods between slots to save a Forma, and the configs on your own weapons
// as builds to fit") Mods may move between the mod slots (PantheonCapacity.sharedLayoutMoving: the game lets any mod
// sit in any mod slot, so only how many slots carry each polarity counts); "Mods stay where they are" keeps the old
// question. The configs of your own copy (the account's, A to C and more) are builds too, and your copy's slots as
// they are now can be the starting point. Under the answer, a table of the slots: change a slot's polarity or swap two
// mods of a build, and each build's capacity is worked out again at once.
const forgeFormaPlan = { weapon: '', off: {}, from: '', move: true, own: true, tryKey: '', tryPols: null, tryOrder: null, tryPick: null };
function forgeFormaRedraw() { if (forgeFormaPlan.redraw) forgeFormaPlan.redraw(); }
// Your in-game configs of an item as planner builds ({ id, name, mods: [{ id, rank }], exilus, stance, aura, aurab,
// own: true }), the empty ones left out. a: the account's item; frame: whether it is a Warframe.
function forgeFormaOwnBuilds(idx, a, frame) {
  const ref = s => (s && s.type ? { id: s.type, rank: Number(s.rank) || 0 } : null);
  return (a.builds || []).map(cfg => {
    const mods = Array.from({ length: FORGE_SLOTS }, (_, i) => { const s = (cfg.mods || [])[i]; return s ? (s.riven ? { id: '', rank: 0, riven: true } : ref(s)) : null; });
    const second = frame ? (cfg.extra || []).find(s => s && idx.auraById.get(s.type)) : null;
    const b = { id: 'own:' + (a.id || a.type) + ':' + cfg.config, name: 'Your config ' + (CONFIG_LETTERS[cfg.config] || cfg.config + 1) + (cfg.name ? ' "' + cfg.name + '"' : ''), mods,
      exilus: ref(cfg.exilus), stance: frame ? null : ref(cfg.stance), aura: frame ? ref(cfg.aura) : null, aurab: second ? ref(second) : null, own: true };
    return mods.some(Boolean) || b.exilus || b.stance || b.aura ? b : null;
  }).filter(Boolean);
}
function forgeFormaSection(idx) {
  const box = el('section', { class: 'section' });
  if (typeof PantheonCapacity === 'undefined' || !PantheonCapacity.sharedLayout) return box;
  const C = PantheonCapacity, P = forgeFormaPlan;
  const slotWords = id => (id === 'exilus' ? 'the Exilus slot' : id === 'stance' ? 'the stance slot' : id === 'aura' ? 'the aura slot' : id === 'aurab' ? 'the second aura slot' : 'slot ' + (Number(String(id).slice(1)) + 1));
  const polWords = p => (p ? C.polarityName(p) + (C.polarityMark(p) ? ' (' + C.polarityMark(p) + ')' : '') : 'no polarity');
  const draw = () => {
    const groups = new Map();
    for (const b of forgeBuilds || []) { const w = idx.byId.get(b.weapon); if (w) { if (!groups.has(w.uniqueName)) groups.set(w.uniqueName, { w, builds: [] }); groups.get(w.uniqueName).builds.push(b); } }
    // (s52) Warframe builds: the same question, with the aura slot in place of the stance slot.
    const frames = typeof framePlannerFrames === 'function' ? framePlannerFrames() : [];
    // (s57) Each exalted weapon a Warframe build fits mods on is an item of its own (its own capacity and slots).
    const exNames = new Map((typeof PantheonAbilities !== 'undefined' && PantheonAbilities.exaltedList && typeof wiki !== 'undefined' && wiki && wiki.abilities ? PantheonAbilities.exaltedList(wiki.abilities) : []).map(x => [x.id, x.name]));
    for (const b of (typeof frameBuilds !== 'undefined' && Array.isArray(frameBuilds) ? frameBuilds : [])) {
      const f = frames.find(x => x.id === b.frame);
      if (!f) continue;
      if (!groups.has(f.id)) groups.set(f.id, { w: { uniqueName: f.id, name: f.name }, frame: true, builds: [] });
      groups.get(f.id).builds.push(b);
      for (const x of Array.isArray(b.extras) ? b.extras : []) {
        if (!x || !exNames.has(x.item) || !(x.mods || []).some(Boolean)) continue;
        const key = f.id + '|' + x.item;
        if (!groups.has(key)) groups.set(key, { w: { uniqueName: key, name: exNames.get(x.item) + ' (' + f.name + ')' }, exalted: true, builds: [] });
        groups.get(key).builds.push({ id: b.id + '|' + x.item, name: b.name, mods: x.mods, exilus: x.exilus, stance: x.stance, polarities: x.polarities });
      }
    }
    // (Wave G [56]) Your own copies: their in-game configs, and the copy itself (its slots as they are now).
    const mine = typeof account !== 'undefined' && account && Array.isArray(account.arsenal) ? account.arsenal : [];
    for (const a of mine) {
      if (!a || !Array.isArray(a.builds) || !a.builds.length) continue;
      const frame = a.source === 'Suits' ? frames.find(f => f.id === a.type || f.name === a.name) : null;
      const w = frame ? null : idx.byId.get(typeof forgeRecordId === 'function' ? forgeRecordId(a) : a.type);
      const key = frame ? frame.id : w && !w.claws ? w.uniqueName : '';
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, frame ? { w: { uniqueName: frame.id, name: frame.name }, frame: true, builds: [] } : { w, builds: [] });
      const g = groups.get(key);
      if (g.ownItem && (g.ownItem.xp || 0) >= (a.xp || 0)) continue;   // several copies: the one with the most affinity
      g.ownItem = a; g.ownFrame = frame;
      g.ownBuilds = forgeFormaOwnBuilds(idx, a, !!frame);
    }
    const all = g => g.builds.concat(P.own && g.ownBuilds ? g.ownBuilds : []);
    const many = [...groups.values()].filter(g => all(g).length >= 2).sort((a, b) => a.w.name.localeCompare(b.w.name));
    const kids = [el('h2', {}, 'Forma for several builds on one weapon or Warframe'),
      el('p', { class: 'dim' }, 'A weapon or Warframe that carries more than one of your builds: which slot polarities let all of them fit, with the fewest Forma. Your in-game configs count as builds too.')];
    const ownTick = el('input', { type: 'checkbox', id: 'forma-own' }); ownTick.checked = !!P.own; ownTick.addEventListener('change', () => { P.own = ownTick.checked; P.tryKey = ''; draw(); });
    const moveTick = el('input', { type: 'checkbox', id: 'forma-move' }); moveTick.checked = !!P.move; moveTick.addEventListener('change', () => { P.move = moveTick.checked; P.tryKey = ''; draw(); });
    kids.push(el('p', {}, ownTick, el('label', { for: 'forma-own' }, ' Use the configs of your own copies (A, B, C…) as builds'), '   ',
      moveTick, el('label', { for: 'forma-move' }, ' Let mods move to other slots (fewer Forma)')));
    if (!many.length) { kids.push(el('p', { class: 'dim' }, 'Save two or more builds for the same weapon or Warframe, or fill two configs of one of yours in the game, to use this.')); box.replaceChildren(...kids); return; }
    if (!many.some(g => g.w.uniqueName === P.weapon)) { P.weapon = ''; P.off = {}; P.from = ''; }
    const sel = el('select', { class: 'field', 'aria-label': 'Weapon or Warframe to plan Forma for' }, el('option', { value: '' }, 'Pick a weapon or Warframe…'), ...many.map(g => el('option', { value: g.w.uniqueName }, g.w.name + ' (' + all(g).length + ' builds)')));
    sel.value = P.weapon;
    sel.addEventListener('change', () => { P.weapon = sel.value; P.off = {}; P.from = ''; P.tryKey = ''; draw(); });
    kids.push(el('p', {}, sel, ' ', typeof clearSelection === 'function' ? clearSelection('forma-plan') : null));
    const g = many.find(x => x.w.uniqueName === P.weapon);
    if (!g) { box.replaceChildren(...kids); return; }
    if (typeof guardContext === 'function' && !g.exalted) { const gc = guardContext(draw), fw = PantheonGuard.formaCheck({ name: g.w.name, usedBy: gc.usedUp.get(PantheonGoals.plainId(g.w.uniqueName)) || [], subsumeFor: PantheonGuard.subsumeFor(gc.subsume, g.w.name) }); if (fw) kids.push(el('p', { class: 'lo-message guard-note', role: 'note' }, '⚠ ' + fw)); }
    const every = all(g), picked = every.filter(b => !P.off[b.id]);
    kids.push(el('p', {}, 'Builds to fit: ', ...every.map(b => { const cb = el('input', { type: 'checkbox' }); cb.checked = !P.off[b.id]; cb.addEventListener('change', () => { if (cb.checked) delete P.off[b.id]; else P.off[b.id] = true; P.tryKey = ''; draw(); }); return el('label', {}, cb, ' ' + b.name + ' '); })));
    if (!picked.length) { kids.push(el('p', { role: 'status' }, 'Tick at least one build.')); box.replaceChildren(...kids); return; }
    // The item's slots as they are now: your own copy's (from your account) or the polarities a saved build has.
    const modPolsOf = b => Array.from({ length: FORGE_SLOTS }, (_, i) => { const s = (b.mods || [])[i]; const m = s && s.id ? idx.modById.get(s.id) : null; return s ? (m && m.polarity) || '' : null; });
    const fromList = (g.ownItem ? [{ id: 'own', name: 'your ' + g.w.name + ' (from your account)' }] : []).concat(picked.filter(b => !b.own).map(b => ({ id: b.id, name: 'as saved in ' + b.name })));
    if (!fromList.length) fromList.push({ id: 'none', name: 'no polarities' });
    if (!fromList.some(x => x.id === P.from)) P.from = fromList[0].id;
    const fromSel = el('select', { class: 'field', 'aria-label': 'Where the item\'s slot polarities as they are now come from' }, ...fromList.map(x => el('option', { value: x.id }, x.name)));
    fromSel.value = P.from;
    fromSel.addEventListener('change', () => { P.from = fromSel.value; P.tryKey = ''; draw(); });
    kids.push(el('p', {}, (g.frame ? 'The Warframe\'s' : 'The weapon\'s') + ' slots as they are now: ', fromSel));
    let bp = {};
    if (P.from === 'own' && g.ownItem) {
      const mp = modPolsOf(picked[0]);
      const sp = g.frame ? (typeof frameSlotPolarities === 'function' ? frameSlotPolarities(g.w.uniqueName, g.ownItem, mp) : null) : (typeof weaponSlotPolarities === 'function' ? weaponSlotPolarities(g.w, mp) : null);
      bp = sp ? { mods: sp.mods, exilus: sp.exilus, stance: sp.stance, aura: sp.aura, aurab: g.ownFrame && typeof frameForgeSecondAura === 'function' ? (frameForgeSecondAura(g.ownFrame) || {}).polarity : '' } : {};
    } else { const fromBuild = picked.find(b => b.id === P.from); bp = (fromBuild && fromBuild.polarities) || {}; }
    const start = { exilus: bp.exilus || '', stance: bp.stance || '', aura: bp.aura || '', aurab: bp.aurab || '' };
    for (let i = 0; i < FORGE_SLOTS; i++) start['m' + i] = (bp.mods && bp.mods[i]) || '';
    const left = [];
    const builds = picked.map(b => {
      const slots = [];
      (b.mods || []).forEach((s, i) => { if (!s) return; const m = s.id ? idx.modById.get(s.id) : null; if (m) slots.push({ slot: 'm' + i, mod: m, rank: s.rank }); else left.push(b.name + ': the mod in slot ' + (i + 1) + ' (a riven, or not in this game data)'); });
      if (b.exilus) { const m = idx.modById.get(b.exilus.id); if (m) slots.push({ slot: 'exilus', mod: m, rank: b.exilus.rank }); }
      if (b.stance) { const m = idx.stanceById.get(b.stance.id); if (m) slots.push({ slot: 'stance', mod: m, rank: b.stance.rank }); }
      if (g.frame && b.aura) { const m = idx.auraById.get(b.aura.id); if (m) slots.push({ slot: 'aura', mod: m, rank: b.aura.rank }); }
      // (s57) Jade's second aura slot.
      if (g.frame && b.aurab) { const m = idx.auraById.get(b.aurab.id); if (m) slots.push({ slot: 'aurab', mod: m, rank: b.aurab.rank }); }
      return { id: b.id, name: b.name, slots };
    });
    const top = !g.frame && !g.exalted && typeof PantheonPlanner !== 'undefined' && PantheonPlanner.takesValence(g.w) ? 40 : 30, base = C.baseCapacity(top, 0, true);
    const r = P.move && C.sharedLayoutMoving ? C.sharedLayoutMoving({ base, start, builds, slots: FORGE_SLOTS }) : C.sharedLayout({ base, start, builds });
    if (r.ok) {
      kids.push(el('p', { role: 'status', 'data-forma-count': String(r.forma) }, el('b', {}, r.forma === 0 ? 'No Forma needed: ' : r.forma + ' Forma: '),
        r.forma === 0 ? (picked.length > 1 ? 'all ' + picked.length + ' builds fit the slots as they are' + (r.moved ? ', with some mods moved.' : '.') : 'the build fits the slots as they are' + (r.moved ? ', with mods moved.' : '.'))
          : r.changes.map(c => slotWords(c.slot) + ' to ' + polWords(c.to) + (c.from ? ' (it is ' + polWords(c.from) + ' now)' : '')).join('; ') + '.' + (r.umbra ? ' ' + r.umbra + ' of them ' + PantheonFormat.word(r.umbra, 'is an Umbra Forma.', 'are Umbra Forma.') : '')));
      kids.push(el('ul', { class: 'dim' }, ...r.builds.map((b, bi) => {
        const bs = builds[bi], nameAt = id => { const s = bs.slots.find(x => x.slot === id); return s ? s.mod.name : 'a mod'; };
        return el('li', { 'data-forma-moves': String((b.moves || []).length) }, b.name + ': ' + b.used + ' of ' + b.total + ' capacity used, ' + b.remaining + ' to spare.'
          + ((b.moves || []).length ? ' Move ' + b.moves.map(m => nameAt(m.from) + ' from ' + slotWords(m.from) + ' to ' + slotWords(m.to)).join(', ') + '.' : ''));
      })));
    } else {
      const never = r.alone.filter(x => !x.fits).map(x => x.name);
      kids.push(el('p', { role: 'status', 'data-forma-count': 'none' }, el('b', {}, 'No layout fits ' + (picked.length > 1 ? 'all of them' : 'it') + '. '),
        never.length ? never.join(' and ') + PantheonFormat.word(never.length, ' does', ' do') + ' not fit even with every slot matching its own mods: lower a mod\'s rank or take one out.'
          : 'Each build fits by itself, but they want different polarities on the same slots. Untick a build' + (P.move ? '.' : ', or let mods move to other slots.')));
    }
    kids.push(forgeFormaTry(C, g, builds, start, base, r, slotWords));
    kids.push(el('p', { class: 'dim' }, 'Worked out at rank ' + top + ' with an Orokin ' + (g.frame || g.exalted ? 'Reactor' : 'Catalyst') + ' (' + base + ' capacity)' + (top === 40 ? ', the top for a Kuva, Tenet or Coda weapon' : '') + '. Changing a slot\'s polarity resets the ' + (g.frame || g.exalted ? 'Warframe' : 'weapon') + ' to rank 0.'
      + (P.move ? ' Mods may move between the eight mod slots; the Exilus, stance and aura keep their own slots.' : ' Each build keeps its mods in the slots it has them in.')
      + (g.frame ? ' Its exalted weapons are listed as items of their own.' : g.exalted ? ' An exalted weapon has slots and capacity of its own, taken here as the Warframe\'s: rank 30 with its Reactor (not checked in the game).' : '')
      + (left.length ? ' Left out: ' + left.join('; ') + '.' : '') + (r.partial ? ' The search was cut short: there may be a layout with fewer Forma.' : '')));
    box.replaceChildren(...kids);
  };
  P.redraw = draw;
  if (typeof loadFrameBuilds === 'function' && typeof frameBuilds !== 'undefined' && frameBuilds === null) loadFrameBuilds().then(draw);
  draw();
  return box;
}
// (Wave G [56]) The slots as a table to try things on: a row of polarities (one pick a slot, shared by every build, as
// on the item), then a row a build with its mod in each slot and what it drains there, and its capacity at the end.
// Click a mod, then another slot of the same build, to swap them; pick a polarity to change a slot. Every number is
// worked out again at once (PantheonCapacity.drain). Starts from the planner's answer (or the slots as they are now
// when nothing fits), and from it again whenever the question changes.
function forgeFormaTry(C, g, builds, start, base, r, slotWords) {
  const P = forgeFormaPlan, modIds = Array.from({ length: FORGE_SLOTS }, (_, i) => 'm' + i);
  const fixedIds = ['exilus', g.frame ? 'aura' : 'stance'].concat(builds.some(b => b.slots.some(s => s.slot === 'aurab')) ? ['aurab'] : []);
  const key = [P.weapon, P.from, P.move, P.own, JSON.stringify([start, builds.map(b => [b.id, b.slots.map(s => [s.slot, s.mod.uniqueName, s.rank])])])].join('|');   // what is in them too: a build saved again keeps its id
  if (P.tryKey !== key) {
    P.tryKey = key; P.tryPick = null;
    P.tryPols = Object.assign({}, start, r.ok ? r.layout : {});
    P.tryOrder = {};
    builds.forEach((b, bi) => {
      const rb = r.ok && r.builds[bi] && r.builds[bi].order ? r.builds[bi].order : null;
      P.tryOrder[b.id] = modIds.map((id, i) => (rb ? (rb[i] == null ? null : 'm' + rb[i]) : (b.slots.some(s => s.slot === id) ? id : null)));
      // A mod the moved order does not hold (none should be left): put it back in its own slot when that is free.
      for (const s of b.slots) if (/^m\d+$/.test(s.slot) && !P.tryOrder[b.id].includes(s.slot)) { const i = P.tryOrder[b.id].indexOf(null); if (i >= 0) P.tryOrder[b.id][i] = s.slot; }
    });
  }
  const redraw = () => forgeFormaRedraw();
  const pols = ['', ...C.PICKABLE];
  const polPick = id => {
    const s = el('select', { class: 'field field-small', 'aria-label': 'Polarity of ' + slotWords(id) }, ...pols.map(p => el('option', { value: p }, p ? (C.polarityMark(p) || '') + ' ' + C.polarityName(p) : '— none')));
    s.value = P.tryPols[id] || '';
    s.addEventListener('change', () => { P.tryPols[id] = s.value; redraw(); });
    return el('th', { class: (P.tryPols[id] || '') !== (start[id] || '') ? 'forma-changed' : '' }, s);
  };
  const changed = modIds.concat(fixedIds).filter(id => (P.tryPols[id] || '') !== (start[id] || '')).length;
  const head = el('tr', {}, el('th', { scope: 'col' }, 'Build'), ...modIds.map(polPick), ...fixedIds.map(polPick), el('th', { scope: 'col' }, 'Capacity'));
  const label = el('tr', { class: 'dim' }, el('th', {}, ''), ...modIds.map((id, i) => el('th', {}, String(i + 1))), ...fixedIds.map(id => el('th', {}, id === 'exilus' ? 'Exilus' : id === 'stance' ? 'Stance' : id === 'aurab' ? 'Aura 2' : 'Aura')), el('th', {}, ''));
  let over = 0;
  const rows = builds.map(b => {
    const order = P.tryOrder[b.id] || modIds.map(() => null), at = id => b.slots.find(s => s.slot === id) || null;
    let used = 0, bonus = 0;
    const cell = (s, pol, slotId, movable) => {
      const d = s ? C.drain(s.mod, s.rank, pol) : null;
      if (d) { if (d.drain < 0) bonus -= d.drain; else used += d.drain; }
      const picked = P.tryPick && P.tryPick.build === b.id && P.tryPick.slot === slotId;
      // (a11y pass) A match or a mismatch is said by a mark beside the number (▼ halved, ▲ raised) and in words to a
      // screen reader, not by green and red alone, which a red-green colour-blind player cannot tell apart.
      const fitMark = d && d.fit === 'match' ? ' \u25BC' : d && d.fit === 'mismatch' ? ' \u25B2' : '';
      const fitWords = d ? ', drain ' + Math.abs(d.drain) + (d.drain < 0 ? ' added' : '') + (d.fit === 'match' ? ', polarity matches (halved)' : d.fit === 'mismatch' ? ', polarity does not match (raised)' : '') : '';
      const text = s ? [el('span', {}, s.mod.name), el('small', { class: d && d.fit === 'match' ? 'forma-match' : d && d.fit === 'mismatch' ? 'forma-mismatch' : 'dim', title: d && d.fit === 'match' ? 'Polarity matches: drain halved' : d && d.fit === 'mismatch' ? 'Polarity does not match: drain raised' : null }, d ? String(Math.abs(d.drain)) + (d.drain < 0 ? '+' : '') + fitMark : '')] : [el('span', { class: 'dim' }, '—')];
      if (!movable) return el('td', { class: 'forma-cell' }, ...text);
      return el('td', { class: 'forma-cell' }, el('button', { type: 'button', class: 'forma-mod' + (picked ? ' sel' : ''), 'aria-pressed': String(!!picked), 'aria-label': (s ? s.mod.name : 'Empty') + ' in ' + slotWords(slotId) + ' of ' + b.name + fitWords + (picked ? ', picked: click another slot to swap' : ''),
        onclick: () => {
          if (P.tryPick && P.tryPick.build === b.id && P.tryPick.slot !== slotId) {
            const o = P.tryOrder[b.id], i = modIds.indexOf(P.tryPick.slot), j = modIds.indexOf(slotId), t = o[i]; o[i] = o[j]; o[j] = t; P.tryPick = null;
          } else P.tryPick = picked ? null : (s || P.tryPick ? { build: b.id, slot: slotId } : null);
          redraw();
        } }, ...text));
    };
    const cells = modIds.map((id, i) => cell(order[i] ? at(order[i]) : null, P.tryPols[id] || '', id, true)).concat(fixedIds.map(id => cell(at(id), P.tryPols[id] || '', id, false)));
    const total = base + bonus, rest = total - used;
    if (rest < 0) over++;
    return el('tr', { 'data-forma-try': b.id }, el('th', { scope: 'row' }, b.name), ...cells, el('td', { class: rest < 0 ? 'forma-over' : '', 'data-forma-room': String(rest) }, used + ' / ' + total));
  });
  const reset = el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { P.tryKey = ''; redraw(); } }, r.ok ? 'Back to the plan' : 'Back to the slots as they are');
  return el('div', { class: 'forma-try', 'data-forma-try-forma': String(changed) },
    el('h3', {}, 'Try it on the slots'),
    el('p', { class: 'dim' }, 'Pick a polarity over a slot to change it; click a mod and then another slot of the same build to swap them. The numbers are each mod\'s drain there (\u25BC green: the polarity matches, halved; \u25B2 red: it does not, raised).'),
    el('div', { class: 'forma-scroll' }, el('table', { class: 'forma-table' }, head, label, ...rows)),
    el('p', { role: 'status' }, el('b', {}, changed + PantheonFormat.word(changed, ' Forma', ' Forma')), ' against the slots as they are now; ' + (over ? over + PantheonFormat.word(over, ' build does', ' builds do') + ' not fit.' : 'every build fits.'), ' ', reset));
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'forma-plan', page: 'hephaestus', label: 'Hephaestus: the weapon picked for the Forma plan',
  picked: () => !!forgeFormaPlan.weapon,
  clear: () => { forgeFormaPlan.weapon = ''; forgeFormaPlan.off = {}; forgeFormaPlan.from = ''; forgeFormaRedraw(); },
  pick: async () => {
    show('hephaestus'); await new Promise(r => setTimeout(r, 300)); if (typeof clearSweepTab === 'function') { clearSweepTab(/^Saved builds/i); clearSweepTab(/^Forma plan/i); }
    await new Promise(r => setTimeout(r, 300));
    const count = {}; let id = '';
    for (const b of forgeBuilds || []) { count[b.weapon] = (count[b.weapon] || 0) + 1; if (count[b.weapon] >= 2) id = b.weapon; }
    forgeFormaPlan.weapon = id; forgeFormaRedraw();
  }
});
// Share codes (plan 27 item 1, s50): a saved build as a line of text for a friend, and a friend's code as a saved
// build here (PantheonShare; the helper checks every field of what is pasted, as for any saved build).
const forgeShare = { pick: '', code: '', paste: '', note: '', busy: false, text: '', read: null, textNote: '', ofText: '', ofRead: null, ofNote: '', ofLink: '' };
// A build read out of pasted text (s52; PantheonImportText): the first weapon or Warframe named is the item, every
// mod named is put where it fits at its top rank. Build sites refuse to be read by a program, so the text is pasted.
function forgeTextRead(idx) {
  const frames = typeof framePlannerFrames === 'function' ? framePlannerFrames() : [];
  // (Wave B) Companion weapons left idx.weapons for the Companion tab (s57) and so stopped being read here: they are
  // weapon builds still (saved builds and share codes carry them, the Saved builds tab opens them on the Companion tab).
  const items = frames.map(f => ({ id: f.id, name: f.name, kind: 'F' })).concat((idx.weapons || []).concat(idx.companionWeapons || []).map(w => ({ id: w.uniqueName, name: w.name, kind: 'W' })));
  const mods = idx.mods.concat(idx.auras || [], idx.stances || []).map(m => ({ id: m.uniqueName, name: m.name }));
  // (s57) Arcanes, a Warframe's exalted weapons (the wiki's list, by the Warframe they belong to) and Archon shards too.
  const arcanes = (idx.arcanes || []).map(a => ({ id: a.uniqueName, name: a.name }));
  const A = typeof PantheonAbilities !== 'undefined' ? PantheonAbilities : null, table = typeof wiki !== 'undefined' && wiki ? wiki.abilities : null;
  const exList = A && A.exaltedList && table ? A.exaltedList(table) : [];
  const exalted = exList.map(x => ({ id: x.id, name: x.name, frame: x.frame }));
  const shards = (typeof PantheonFramePlanner !== 'undefined' && PantheonFramePlanner.SHARDS ? PantheonFramePlanner.SHARDS : []).concat(PantheonWeapon.WEAPON_SHARDS || []).map(s => ({ colour: s.colour, stat: s.stat }));
  const got = PantheonImportText.parse(forgeShare.text, { items, mods, arcanes, exalted, shards });
  if (!got.ok) return got;
  const modOf = id => idx.modById.get(id) || (idx.auraById && idx.auraById.get(id)) || (idx.stanceById && idx.stanceById.get(id));
  // An exalted weapon as the Warframe bench takes it (hephaestus-frame.js): DE's record with the kind of weapon it is.
  const exRecord = new Map();
  const exWeapon = item => {
    if (!exRecord.has(item.id)) { const x = exList.find(e => e.id === item.id) || { name: item.name, slot: 'Melee' }, e = forgeList('ExportWeapons').find(z => z.uniqueName === item.id);
      exRecord.set(item.id, Object.assign({}, e || { name: item.name, uniqueName: item.id }, { productCategory: { Primary: 'LongGuns', Secondary: 'Pistols', Melee: 'Melee' }[x.slot] || 'Melee' })); }
    return exRecord.get(item.id);
  };
  const slotOf = (id, item) => {
    const m = modOf(id); if (!m) return null;
    if (item.kind === 'X') {
      const w = exWeapon(item);
      if (m.type === 'AURA' || !PantheonWeapon.modFits(m, w) || (A && A.exaltedRefuses && A.exaltedRefuses(item.name, m))) return null;
      return m.type === 'STANCE' ? 'stance' : m.isUtility ? 'exilus' : 'mod';
    }
    if (item.kind === 'F') {
      if (idx.auraById && idx.auraById.get(id)) return 'aura';
      const k = PantheonWeapon.frameModSlot(m, item.name);
      return k === 'aura' ? null : k;
    }
    const w = idx.byId.get(item.id);
    if (!w || !PantheonWeapon.modFits(m, w)) return null;
    return m.type === 'STANCE' ? 'stance' : m.type === 'AURA' ? null : m.isUtility ? 'exilus' : 'mod';
  };
  const rankOf = id => { const m = modOf(id); return m ? Math.max(0, (m.levelStats || []).length - 1) : 0; };
  const arcaneFits = (id, item) => { const a = idx.arcaneById.get(id); if (!a) return false; if (item.kind === 'F') return PantheonWeapon.arcaneType(a) === 'Warframe'; const w = idx.byId.get(item.id); return !!w && PantheonWeapon.arcaneFits(a, w); };
  const arcaneRank = id => { const a = idx.arcaneById.get(id); return a ? Math.min(5, Math.max(0, (a.levelStats || []).length - 1)) : 0; };
  return Object.assign({ ok: true, item: got.item }, PantheonImportText.toBuild(got, slotOf, rankOf, PantheonShare.newId(), '', { arcaneFits, arcaneRank }));
}
function forgeShareSection(idx, onAdded) {
  const box = el('section', { class: 'section' });
  if (typeof PantheonShare === 'undefined') return box;
  const draw = () => {
    const frames = typeof framePlannerFrames === 'function' ? framePlannerFrames() : [];
    const all = (forgeBuilds || []).map(b => ({ key: 'W' + b.id, kind: 'W', build: b, label: b.name + ' \u00b7 ' + ((idx.byId.get(b.weapon) || {}).name || 'weapon') }))
      .concat((typeof frameBuilds !== 'undefined' && Array.isArray(frameBuilds) ? frameBuilds : []).map(b => ({ key: 'F' + b.id, kind: 'F', build: b, label: (b.name || 'Build') + ' \u00b7 ' + ((frames.find(f => f.id === b.frame) || {}).name || 'Warframe') })))
      // (s52: companion, Archwing and Necramech builds too.)
      .concat((typeof gearBuilds !== 'undefined' && Array.isArray(gearBuilds) ? gearBuilds : []).map(b => ({ key: 'G' + b.id, kind: 'G', build: b, label: (b.name || 'Build') + ' \u00b7 ' + (b.kind === 'vehicle' ? 'Archwing or Necramech' : 'companion') })));
    const sel = el('select', { class: 'field', 'aria-label': 'Build to share' }, el('option', { value: '' }, all.length ? 'Pick a saved build\u2026' : 'No saved builds yet'), ...all.map(x => el('option', { value: x.key }, x.label)));
    // The code is made from the build as it is now: it may have been saved again since it was picked.
    const shared = all.find(x => x.key === forgeShare.pick);
    sel.value = shared ? forgeShare.pick : ''; forgeShare.code = shared ? PantheonShare.encode(shared.kind, shared.build) : '';
    sel.addEventListener('change', () => { forgeShare.pick = sel.value; const x = all.find(y => y.key === sel.value); forgeShare.code = x ? PantheonShare.encode(x.kind, x.build) : ''; forgeShare.note = x && !forgeShare.code ? 'That build could not be made into a code.' : ''; draw(); });
    const out = el('textarea', { class: 'field forge-notes', rows: '3', readonly: 'readonly', 'aria-label': 'Share code' });
    out.value = forgeShare.code;
    const copy = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
      out.focus(); out.select();
      try { await navigator.clipboard.writeText(forgeShare.code); forgeShare.note = 'Copied. Send it to your friend in any chat.'; }
      catch (e) { forgeShare.note = 'The code is selected: press Ctrl+C to copy it.'; }
      note.textContent = forgeShare.note;
    } }, 'Copy the code');
    const paste = el('textarea', { class: 'field forge-notes', rows: '3', placeholder: 'Paste a share code here (it starts with PAN1.)', 'aria-label': 'A share code from a friend' });
    paste.value = forgeShare.paste;
    paste.addEventListener('input', () => { forgeShare.paste = paste.value; });
    const add = el('button', { class: 'btn btn-main', type: 'button', onclick: async () => {
      if (forgeShare.busy) return;
      const got = PantheonShare.decode(forgeShare.paste);
      if (!got.ok) { forgeShare.note = got.error; draw(); return; }
      forgeShare.busy = true;
      try {
        const kept = (await postJson(got.kind === 'W' ? '/api/builds/save' : got.kind === 'G' ? '/api/gearbuilds/save' : '/api/framebuilds/save', got.build)).build;
        if (got.kind === 'W') await loadForgeBuilds(); else if (got.kind === 'G') { if (typeof loadGearBuilds === 'function') await loadGearBuilds(); } else if (typeof loadFrameBuilds === 'function') await loadFrameBuilds();
        const known = got.kind === 'W' ? idx.byId.get(kept.weapon) : got.kind === 'G' ? true : frames.find(f => f.id === kept.frame);
        forgeShare.note = 'Added "' + kept.name + '" to your saved builds.' + (known ? '' : ' Your game data does not know its ' + (got.kind === 'W' ? 'weapon' : 'Warframe') + ' yet: update the game data in M\u00edmir.');
        forgeShare.paste = '';
        forgeShare.busy = false;
        if (onAdded) { onAdded(); return; }
      } catch (e) { forgeShare.note = 'That build was not added: Pantheon\'s helper refused it (' + e.message + ').'; }
      forgeShare.busy = false;
      draw();
    } }, 'Add this build');
    const note = el('p', { class: 'dim', role: 'status' }, forgeShare.note);
    box.replaceChildren(...[el('h2', {}, 'Share a build'),
      el('p', { class: 'dim' }, 'A saved build as a line of text. Send it to a friend in any chat; they paste it here in their own Pantheon. A code holds the build only (the item, its mods and ranks, its name and notes), nothing about your account.'),
      el('div', { class: 'row-actions' }, sel, forgeShare.code ? copy : null),
      forgeShare.code ? out : null,
      el('h3', {}, 'Add a build from a code'),
      paste, el('div', { class: 'row-actions' }, add), note,
      ...(typeof PantheonImportText !== 'undefined' ? forgeTextSection(idx, draw, onAdded) : []),
      ...(typeof PantheonOverframe !== 'undefined' ? forgeOverframePageSection(idx, draw, onAdded) : []),
      ...(typeof PantheonOverframe !== 'undefined' ? forgeOverframeSection(idx, draw, onAdded, all) : [])].filter(Boolean));   // replaceChildren writes the word "null" for a null
  };
  forgeShare.redraw = draw;
  if (typeof loadFrameBuilds === 'function' && !forgeShare.asked) { forgeShare.asked = true; loadFrameBuilds().then(draw); if (typeof loadGearBuilds === 'function') loadGearBuilds().then(draw); }
  draw();
  return box;
}
// (s57, plan 34) overframe.gg build links: one pasted in becomes a saved build, and a saved build becomes one. The link
// holds the whole build (PantheonOverframe); only Overframe's item numbers need its list, kept in
// app/data/overframe/ids.json. Nothing is asked of overframe.gg.
let forgeOverframeIds = null, forgeOverframeAsked = false;
function forgeOverframeTable(then) {
  if (forgeOverframeIds || forgeOverframeAsked) return forgeOverframeIds;
  forgeOverframeAsked = true;
  fetch('/data/overframe/ids.json').then(r => r.json()).then(d => { forgeOverframeIds = PantheonOverframe.table(d); if (then) then(); }).catch(() => { forgeOverframeIds = PantheonOverframe.table(null); if (then) then(); });
  return null;
}
function forgeOverframeCtx(idx) {
  const frames = typeof framePlannerFrames === 'function' ? framePlannerFrames() : [];
  const modOf = id => idx.modById.get(id) || (idx.auraById && idx.auraById.get(id)) || (idx.stanceById && idx.stanceById.get(id));
  return {
    kindOf: path => { if (frames.some(f => f.id === path)) return 'F'; const w = idx.byId.get(path); return w ? (w.productCategory === 'Melee' ? 'M' : 'R') : null; },
    nameOf: path => { const f = frames.find(x => x.id === path); if (f) return f.name; const w = idx.byId.get(path) || modOf(path) || (idx.arcaneById && idx.arcaneById.get(path)); if (w) return w.name;
      // (companions, Archwings and Necramechs: DE's own lists)
      for (const file of ['ExportSentinels', 'ExportWarframes', 'ExportWeapons']) { const x = forgeList(file).find(y => y && y.uniqueName === path); if (x && x.name) return String(x.name).replace(/^<ARCHWING> /, '').replace(/^(\w+)PetWeapon$/, (m, b) => b.replace(/([a-z])([A-Z])/g, '$1 $2') + ' Claws'); }
      // (A beast's claws have no name in DE's lists: "HurasPetWeapon" reads "Huras Claws".)
      const claws = /\/BeastWeapons\/(\w+?)PetWeapon$/.exec(path);
      return claws ? claws[1].replace(/([a-z])([A-Z])/g, '$1 $2') + ' Claws' : ''; },
    isAura: path => !!(idx.auraById && idx.auraById.get(path)),
    isArcane: path => !!(idx.arcaneById && idx.arcaneById.get(path)),
    topRank: path => { const m = modOf(path) || (idx.arcaneById && idx.arcaneById.get(path)); return m ? Math.max(0, (m.levelStats || []).length - 1) : NaN; },
    // (s57) An Incarnon weapon's evolution tiers, each its perk ids in order (forgePerkTiers); [] for any other weapon.
    perkTiers: path => { const w = idx.byId.get(path); try { return w ? forgePerkTiers(w).map(t => t.map(c => c.id)) : []; } catch (e) { return []; } },
    // (s57) A riven stat by its short tag on a riven type: its full tag and value at a rank for a roll; and back, the roll
    // a value typed by hand stands for (PantheonRiven, with the riven type's own figures from DE's data).
    rivenStat: (type, short, rank, buffs, curses, isCurse, roll) => {
      const r = idx.rivenById && idx.rivenById.get(type), e = r && (r.upgradeEntries || []).find(x => PantheonOverframe.rivenShort(x.tag) === short);
      const base = e && e.upgradeValues && e.upgradeValues[0] ? e.upgradeValues[0].value : null;
      const v = base == null ? null : PantheonRiven.statValue(base, rank, Math.max(2, Math.min(3, buffs)), Math.min(1, curses), isCurse, roll);
      return v == null ? null : { tag: e.tag, value: v };
    },
    rivenRoll: (type, tag, rank, buffs, curses, isCurse, value) => {
      const r = idx.rivenById && idx.rivenById.get(type), e = r && (r.upgradeEntries || []).find(x => x.tag === tag);
      const base = e && e.upgradeValues && e.upgradeValues[0] ? e.upgradeValues[0].value : null;
      if (base == null) return null;
      const lo = PantheonRiven.statValue(base, rank, Math.max(2, Math.min(3, buffs)), Math.min(1, curses), isCurse, 0), hi = PantheonRiven.statValue(base, rank, Math.max(2, Math.min(3, buffs)), Math.min(1, curses), isCurse, 1);
      return lo == null || hi === lo ? null : Math.max(0, Math.min(1, (Number(value) - lo) / (hi - lo)));
    },
    // An exalted weapon's kind on Overframe's page: 'M' a melee one, 'R' a gun; null when the path is none (the wiki's list).
    exaltedKind: path => { const A = typeof PantheonAbilities !== 'undefined' ? PantheonAbilities : null, x = A && A.exaltedList && wiki && wiki.abilities ? A.exaltedList(wiki.abilities).find(e => e.id === path) : null; return x ? (x.slot === 'Melee' ? 'M' : 'R') : null; },
    newId: PantheonShare.newId()
  };
}
function forgeOverframeSection(idx, draw, onAdded, all) {
  const O = PantheonOverframe, tbl = forgeOverframeTable(draw), ctx = forgeOverframeCtx(idx);
  const out = [el('h3', {}, 'Overframe links')];
  if (!tbl) { out.push(el('p', { class: 'dim' }, 'Reading the list of Overframe\'s items…')); return out; }
  // Out: the build picked above as a link.
  const picked = (all || []).find(x => x.key === forgeShare.pick);
  if (picked && picked.kind !== 'G') {
    const w = picked.kind === 'W' ? idx.byId.get(picked.build.weapon) : null;
    const r = O.toLink(picked.kind, picked.build, tbl, w && w.productCategory === 'Melee' ? 'M' : 'R', { slug: ctx.nameOf(picked.kind === 'F' ? picked.build.frame : picked.build.weapon), perkTiers: ctx.perkTiers, rivenRoll: ctx.rivenRoll });
    const box = el('input', { class: 'field', type: 'text', readonly: 'readonly', 'aria-label': 'Overframe link', 'data-overframe-link': '' });
    box.value = r.ok ? r.url : '';
    out.push(r.ok ? el('div', { class: 'row-actions' }, box, el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => { box.focus(); box.select(); try { await navigator.clipboard.writeText(r.url); forgeShare.ofNote = 'Copied the Overframe link.'; } catch (e) { forgeShare.ofNote = 'The link is selected: press Ctrl+C to copy it.'; } note.textContent = forgeShare.ofNote; } }, 'Copy the Overframe link'))
      : el('p', { class: 'dim' }, 'No Overframe link for this build: ' + r.error));
    if (r.ok && r.missing.length) out.push(el('p', { class: 'dim' }, 'Left out of the link, as Overframe\'s list (as Pantheon holds it) lacks them: ' + r.missing.map(ctx.nameOf).filter(Boolean).join(', ') + '.'));
    out.push(el('p', { class: 'dim' }, 'The link opens the build on Overframe\'s build page, at rank 30 with its Reactor or Catalyst. It holds the mods, ranks, slot polarities and arcanes; not Archon shards, Helminth or a weapon\'s Valence bonus, which an Overframe link has no place for.'));
  } else out.push(el('p', { class: 'dim' }, 'Pick a saved Warframe or weapon build above to get it as an Overframe link.'));
  // In: a pasted link.
  const area = el('textarea', { class: 'field forge-notes', rows: '2', placeholder: 'Paste an Overframe build link (overframe.gg/build/new/…?bs=…)', 'aria-label': 'An Overframe build link' });
  area.value = forgeShare.ofText;
  area.addEventListener('input', () => { forgeShare.ofText = area.value; });
  const read = el('button', { class: 'btn btn-secondary', type: 'button', 'data-overframe-read': '', onclick: () => {
    if (forgeOfPageFrom(forgeShare.ofText, idx, draw)) { forgeShare.ofRead = null; forgeShare.ofNote = 'That is the address of a build saved on Overframe: Pantheon reads its page under "Add a build from an Overframe link" above.'; forgeShare.ofText = ''; draw(); return; }
    const r = O.toBuild(O.parseLink(forgeShare.ofText), tbl, forgeOverframeCtx(idx));
    forgeShare.ofRead = r.ok ? r : null; forgeShare.ofNote = r.ok ? '' : r.error; draw();
  } }, 'Read the link');
  const r = forgeShare.ofRead;
  const save = r ? el('button', { class: 'btn btn-main', type: 'button', 'data-overframe-add': '', onclick: async () => {
    if (forgeShare.busy) return;
    forgeShare.busy = true;
    try {
      const kept = (await postJson(r.kind === 'W' ? '/api/builds/save' : '/api/framebuilds/save', r.build)).build;
      if (r.kind === 'W') await loadForgeBuilds(); else if (typeof loadFrameBuilds === 'function') await loadFrameBuilds();
      forgeShare.ofNote = 'Added "' + kept.name + '" to your saved builds.'; forgeShare.ofRead = null; forgeShare.ofText = '';
      forgeShare.busy = false;
      if (onAdded) { onAdded(); return; }
    } catch (e) { forgeShare.ofNote = 'That build was not added: Pantheon\'s helper refused it (' + e.message + ').'; }
    forgeShare.busy = false;
    draw();
  } }, 'Add this build') : null;
  const names = list => list.map(p => ctx.nameOf(p) || PantheonLabels.name(p)).join(', ');
  out.push(el('p', { class: 'dim' }, 'A link Overframe\'s build page shows while you make or edit a build carries the whole build in it, so Pantheon reads it here without asking Overframe anything.'),
    area, el('div', { class: 'row-actions' }, read, save),
    r ? el('p', { role: 'status', 'data-overframe-read-result': String(r.placed.length) }, 'Read: ' + (ctx.nameOf(r.item) || 'the item') + ' with ' + names(r.placed) + '.'
      + (r.unknown.length ? ' Not in Pantheon\'s list of Overframe\'s numbers (newer than the list): ' + r.unknown.length + PantheonFormat.word(r.unknown.length, ' slot', ' slots') + ', left empty.' : '')
      + (r.left.length ? ' Left out, as they do not fit where the link puts them: ' + names(r.left) + '.' : '')) : null);
  const note = el('p', { class: 'dim', role: 'status' }, forgeShare.ofNote);
  out.push(note);
  return out;
}
// (2026-12-18) A build saved on Overframe, read from its page (the owner: "I want Pantheon to be able to read an
// Overframe URL to determine the build ... If a 'checking your browser' comes up, render the browser for the user to
// address it if that happens, and then continue when the overframe page loads."). The helper opens the one page the
// player names in their own browser (helper/Pantheon.Overframe.psm1); PantheonOverframe.fromPage reads what the page
// holds. The player sees what was read, and what was not matched, before anything is saved.
const forgeOfPage = { url: '', busy: false, poll: null, job: null, read: null, note: '', name: '', saved: null, started: 0 };
function forgeOfPageCtx(idx) {
  const base = forgeOverframeCtx(idx);
  const ups = forgeList('ExportUpgrades'), byName = new Map(), nameById = new Map();
  for (const m of ups.concat(idx.arcanes || [])) { if (!m || !m.name) continue; const k = String(m.name).toLowerCase(); if (!byName.has(k)) byName.set(k, m.uniqueName); nameById.set(m.uniqueName, m.name); }
  return Object.assign({}, base, {
    nameOf: path => base.nameOf(path) || nameById.get(path) || '',
    pathByName: name => byName.get(String(name || '').toLowerCase()) || null,
    shardStat: tail => (typeof PantheonAccount !== 'undefined' && PantheonAccount.SHARD_BUFFS ? PantheonAccount.SHARD_BUFFS[tail] : null) || null
  });
}
// Starts reading the page (again: open it even when Pantheon read it in the last 24 hours).
async function forgeOfPageStart(idx, draw, again) {
  const S = forgeOfPage;
  if (S.busy) return;
  const link = PantheonOverframe.pageLink(S.url);
  if (!link.ok) { S.note = link.link ? 'That link carries the build in it: paste it under Overframe links below; Pantheon reads it without opening anything.' : 'Paste the address of a build saved on Overframe (overframe.gg/build/<number>/...).'; draw(); return; }
  S.busy = true; S.read = null; S.saved = null; S.job = null; S.note = 'Opening the build page on Overframe\u2026'; S.started = Date.now();
  draw();
  try { await postJson('/api/overframe/read', { url: link.url, again: !!again }); }
  catch (e) { S.busy = false; S.note = 'Pantheon could not read that page: ' + e.message; draw(); return; }
  const tick = async () => {
    let job = null;
    try { job = await api('/api/overframe/read?frame=1'); } catch (e) { job = null; }
    S.job = job;
    if (job && job.running) { S.poll = setTimeout(tick, 900); draw(); return; }
    S.busy = false; S.poll = null;
    const res = job && job.result;
    if (!job || job.state === 'failed') S.note = 'Reading the page failed' + (job && job.problem ? ': ' + job.problem : '.');
    else if (!res || !res.ok) S.note = (res && res.problem) || 'Overframe\'s page could not be read.';
    else {
      const tbl = forgeOverframeTable(draw);
      if (!tbl) { S.busy = true; S.poll = setTimeout(tick, 300); return; }   // (Pantheon's list of Overframe's numbers is still loading)
      const r = PantheonOverframe.fromPage(res.page, tbl, forgeOfPageCtx(idx));
      if (r.ok) { S.read = r; S.name = r.build.name; S.note = res.cached ? 'Read from the copy Pantheon kept of this page (under a day old). "Read again" opens the page anew.' : ''; }
      else S.note = r.error + (r.changed ? ' Pantheon\'s reading of Overframe needs an update; until then, select the build on Overframe\'s page, copy it and paste it under "Add a build from text".' : '');
    }
    draw();
  };
  tick();
}
function forgeOverframePageSection(idx, draw, onAdded) {
  const S = forgeOfPage;
  forgeOverframeTable(draw);
  if (S.auto && !S.busy) { S.auto = false; setTimeout(() => forgeOfPageStart(idx, draw, false), 0); }
  const box = el('input', { class: 'field', type: 'url', placeholder: 'https://overframe.gg/build/123456/...', 'aria-label': 'The address of a build on Overframe', 'data-overframe-page': '' });
  box.value = S.url;
  box.addEventListener('input', () => { S.url = box.value; });
  box.addEventListener('keydown', e => { if (e.key === 'Enter') forgeOfPageStart(idx, draw, false); });
  const read = el('button', { class: 'btn btn-secondary', type: 'button', 'data-overframe-page-read': '', disabled: S.busy ? 'disabled' : null, onclick: () => forgeOfPageStart(idx, draw, false) }, S.busy ? 'Reading\u2026' : 'Read from Overframe');
  const again = S.read && !S.busy ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => forgeOfPageStart(idx, draw, true) }, 'Read again') : null;
  const out = [el('h3', {}, 'Add a build from an Overframe link'),
    el('p', { class: 'dim' }, 'Paste the address of a build saved on Overframe. Pantheon opens that one page in your own browser, off the screen, reads the build from it and shows it here before anything is saved. If Overframe checks the browser first ("Just a moment\u2026"), the browser window comes on screen: finish the check there, and Pantheon carries on when the build page loads. Pantheon never answers a check itself, and opens nothing else on Overframe.'),
    el('div', { class: 'row-actions' }, box, read, again)];
  // While Overframe checks the browser: the window is on screen; its picture here too, clicks passed on.
  const job = S.job, ck = job && job.check;
  if (S.busy && ck && ck.state === 'needed') {
    const left = Math.max(0, Math.round(((ck.until || 0) - (job.now || 0)) / 1000));
    out.push(el('div', { class: 'card', role: 'status', 'data-overframe-check': '' },
      el('p', {}, 'Overframe is checking your browser. Its window is on your screen now: finish the check there (or click the picture below), and Pantheon carries on when the build page loads. ' + (left ? 'Waiting ' + left + ' s more.' : '')),
      ck.frame ? el('img', { src: 'data:image/jpeg;base64,' + ck.frame, alt: 'Overframe\'s check, as the browser shows it', style: 'max-width:100%;cursor:pointer;border:1px solid var(--line,#444)', onclick: e => {
        const rc = e.currentTarget.getBoundingClientRect();
        postJson('/api/overframe/human/click', { fx: (e.clientX - rc.left) / rc.width, fy: (e.clientY - rc.top) / rc.height }).catch(() => {});
      } }) : null,
      el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => postJson('/api/overframe/human/cancel', {}).catch(() => {}) }, 'Not now'))));
  } else if (S.busy) out.push(el('p', { class: 'dim', role: 'status' }, 'Reading the page\u2026 ' + Math.round((Date.now() - S.started) / 1000) + ' s'));
  const r = S.read;
  if (r) {
    const ctx = forgeOfPageCtx(idx), b = r.build;
    const nm = x => (x && x.id ? (ctx.nameOf(x.id) || PantheonLabels.name(x.id)) + (x.rank != null ? ' (rank ' + x.rank + ')' : '') : null);
    const what = { F: 'Warframe', W: 'weapon', G: b.kind === 'companion' ? 'companion' : 'Archwing or Necramech' }[r.kind];
    const lines = [];
    const mods = (b.mods || []).map(nm).filter(Boolean);
    lines.push(['Mods', mods.length ? mods.join(', ') : 'none']);
    if (b.aura) lines.push(['Aura', nm(b.aura)]);
    if (b.stance) lines.push(['Stance', nm(b.stance)]);
    if (b.exilus) lines.push(['Exilus', nm(b.exilus)]);
    const arcs = (b.arcanes || (b.arcane ? [b.arcane] : [])).map(nm).filter(Boolean);
    if (arcs.length) lines.push(['Arcanes', arcs.join(', ')]);
    if (b.shards) lines.push(['Archon shards', b.shards.filter(Boolean).map(s => (s.tauforged ? 'Tauforged ' : '') + s.colour + ': ' + s.stat).join(', ')]);
    if (b.helminth) lines.push(['Helminth', b.helminth.ability + ' in place of ability ' + b.helminth.slot]);
    if (b.valence && b.valence.element) lines.push(['Valence bonus', b.valence.element + ' ' + b.valence.percent + '%']);
    const pols = b.polarities ? (b.polarities.mods || []).concat([b.polarities.aura, b.polarities.exilus, b.polarities.stance]).filter(Boolean).length : 0;
    lines.push(['Slot polarities', pols ? pols + ' set (' + (r.formas != null ? r.formas + ' Forma on Overframe' : 'as on Overframe') + ')' : 'none']);
    const name = el('input', { class: 'field', type: 'text', maxlength: '60', 'aria-label': 'Name of the build', 'data-overframe-page-name': '' });
    name.value = S.name;
    name.addEventListener('input', () => { S.name = name.value; });
    const add = el('button', { class: 'btn btn-main', type: 'button', 'data-overframe-page-add': '', onclick: async () => {
      if (S.busy) return;
      S.busy = true;
      try {
        const kept = (await postJson(r.save, Object.assign({}, b, { name: (S.name || '').replace(/[<>]/g, '').trim().slice(0, 60) || b.name }))).build;
        if (r.kind === 'W') await loadForgeBuilds(); else if (r.kind === 'G') { if (typeof loadGearBuilds === 'function') await loadGearBuilds(); } else if (typeof loadFrameBuilds === 'function') await loadFrameBuilds();
        S.saved = { kind: r.kind, build: kept }; S.note = 'Added "' + kept.name + '" to your saved builds.'; S.read = null; S.url = '';
      } catch (e) { S.note = 'That build was not added: Pantheon\'s helper refused it (' + e.message + ').'; }
      S.busy = false;
      draw();
    } }, 'Add this build');
    out.push(el('div', { class: 'card', 'data-overframe-page-result': String(r.placed.length) },
      el('p', {}, 'Read from Overframe: ' + (r.itemName || what) + ' (' + what + '), rank ' + r.rank + (r.reactor ? ' with its ' + (r.kind === 'F' ? 'Orokin Reactor' : 'Catalyst') : '') + '.'),
      el('dl', { class: 'kv' }, ...lines.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
      r.byName.length ? el('p', { class: 'dim' }, 'Matched by the name Overframe shows (newer than Pantheon\'s list of Overframe\'s numbers): ' + r.byName.map(x => x.name).join(', ') + '.') : null,
      r.unknown.length ? el('p', { role: 'alert', 'data-overframe-page-unknown': String(r.unknown.length) }, 'Not matched, left empty (fix them after adding the build): ' + r.unknown.map(x => x.name).join(', ') + '.') : null,
      r.left.length ? el('p', { role: 'alert' }, 'Left out, as they do not fit where Overframe put them: ' + r.left.map(p => ctx.nameOf(p) || PantheonLabels.name(p)).join(', ') + '.') : null,
      r.notCarried.length ? el('p', { class: 'dim' }, 'On Overframe but not kept with this kind of build: ' + r.notCarried.join(', ') + '.') : null,
      el('label', {}, 'Name ', name),
      el('div', { class: 'row-actions' }, add)));
  }
  if (S.saved) out.push(el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    const s = S.saved; S.saved = null; S.note = '';
    if (!(await forgeOpenSavedBuild(s.kind, s.build))) { S.note = 'Your game data does not have this item yet: update the game data in M\u00edmir.'; draw(); }
  } }, 'Open it to check or change it')));
  out.push(el('p', { class: 'dim', role: 'status', 'data-overframe-page-note': '' }, S.note));
  return out;
}
// A pasted Overframe page address, wherever it is pasted ("Add a build from text", the Overframe links box, Go to):
// read it here. Returns true when the text was such an address.
function forgeOfPageFrom(text, idx, draw) {
  if (typeof PantheonOverframe === 'undefined' || !PantheonOverframe.pageLink(text).ok) return false;
  forgeOfPage.url = String(text).trim();
  forgeOfPageStart(idx, draw, false);
  return true;
}
// Go to: an Overframe build address typed or pasted there opens Saved builds and reads it.
function forgeOfPageGoTo(text) {
  const t = String(text).trim();
  // (a "?bs=" link carries the build: it goes in the Overframe links box, read without opening anything)
  if (PantheonOverframe.pageLink(t).link) { forgeShare.ofText = t; forgeShare.ofRead = null; forgeShare.ofNote = 'Pasted from Go to: press "Read the link".'; }
  else { forgeOfPage.url = t; forgeOfPage.auto = true; }
  forgeOpenTab = 'saved'; forgeSavedPage = 'share';
  const main = document.getElementById('main'); main.dataset.view = '';
  show('hephaestus'); window.scrollTo(0, 0);
  setTimeout(() => { const b = document.querySelector('[data-overframe-page]'); if (b) b.scrollIntoView({ block: 'center' }); }, 300);
}
function forgeTextSection(idx, draw, onAdded) {
  const area = el('textarea', { class: 'field forge-notes', rows: '5', placeholder: 'Paste the text of a build here: the weapon or Warframe, and its mods', 'aria-label': 'The text of a build' });
  area.value = forgeShare.text;
  area.addEventListener('input', () => { forgeShare.text = area.value; });
  const read = el('button', { class: 'btn btn-secondary', type: 'button', 'data-text-read': '1', onclick: () => {
    if (forgeOfPageFrom(forgeShare.text, idx, draw)) { forgeShare.read = null; forgeShare.textNote = 'That is the address of a build on Overframe: Pantheon reads its page under "Add a build from an Overframe link" below.'; forgeShare.text = ''; draw(); return; }
    const got = forgeTextRead(idx);
    forgeShare.read = got.ok ? got : null;
    forgeShare.textNote = got.ok ? '' : got.error;
    draw();
  } }, 'Read the build');
  const r = forgeShare.read;
  const save = r ? el('button', { class: 'btn btn-main', type: 'button', 'data-text-add': '1', onclick: async () => {
    if (forgeShare.busy) return;
    forgeShare.busy = true;
    try {
      const kept = (await postJson(r.kind === 'W' ? '/api/builds/save' : '/api/framebuilds/save', r.build)).build;
      if (r.kind === 'W') await loadForgeBuilds(); else if (typeof loadFrameBuilds === 'function') await loadFrameBuilds();
      forgeShare.textNote = 'Added "' + kept.name + '" to your saved builds.'; forgeShare.read = null; forgeShare.text = '';
      forgeShare.busy = false;
      if (onAdded) { onAdded(); return; }
    } catch (e) { forgeShare.textNote = 'That build was not added: Pantheon\'s helper refused it (' + e.message + ').'; }
    forgeShare.busy = false;
    draw();
  } }, 'Add this build') : null;
  return [el('h3', {}, 'Add a build from text'),
    el('p', { class: 'dim' }, 'For a build from a website or a friend\'s message. Select the build on the page, copy it, and paste it here; or type the names. Pantheon takes the first weapon or Warframe named and every mod named, at its top rank unless a rank is written right after it ("Serration R8", "Rank 8", "(8)", "8/10"). A polarity named on a mod\'s line ("Madurai Serration") goes on its slot. Arcanes named go on too, and on a Warframe its Archon shards ("Tauforged Crimson: Ability Strength") and its exalted weapon with the mods that fit it. The address of a build saved on Overframe can be pasted here too, or under "Add a build from an Overframe link" below: Pantheon then reads the build from its page.'),
    area, el('div', { class: 'row-actions' }, read, save),
    r ? el('p', { role: 'status' }, 'Read: ' + r.item.name + ' with ' + r.placed.length + PantheonFormat.word(r.placed.length, ' mod', ' mods') + ' (' + r.placed.join(', ') + ').'
      + (r.left.length ? ' Left out, because they do not fit it or there was no slot left: ' + r.left.join(', ') + '.' : '')
      + (r.arcanes.length ? ' Arcanes: ' + r.arcanes.join(', ') + '.' : '') + (r.shards ? ' Archon shards: ' + r.shards + '.' : '') + (r.exalted.length ? ' On ' + r.exalted.join(', ') + ': the mods that fit it.' : '')
      + ' Check the build after opening it: a rank or polarity written in another way than above is not read.') : null,
    el('p', { class: 'dim', role: 'status' }, forgeShare.textNote)];
}
function forgeToSaved() {
  return {
    id: forge.buildId, name: forge.name, notes: forge.notes, weapon: forge.weaponId,
    mods: forge.mods.map(m => m ? { id: m.id, rank: m.rank } : null),
    valence: { element: forge.valence.element || '', percent: forge.valence.element ? forge.valence.percent : 0 },
    exilus: forge.exilus, arcane: forge.arcane, arcane2: forge.arcane2 || null, stance: forge.stance, aura: forge.aura, aura2: forge.aura2 || null, twoAuras: !!forge.twoAuras,
    use: { evo: forge.use.evo, frame: forge.use.frame, shards: forge.use.shards }, framePassive: forge.framePassive || '', framePassiveActive: forge.framePassiveActive || 0,
    polarities: { mods: forge.polarities.mods.slice(0, FORGE_SLOTS), exilus: forge.polarities.exilus, stance: forge.polarities.stance },
    frameArcanes: forge.frameArcanes.map(a => a ? Object.assign({ id: a.id, rank: a.rank, active: a.active !== false }, a.residual ? { residual: a.residual } : {}) : null),
    perks: (forge.perks || []).slice(0, 6).map(x => x || null),
    shards: Array.from({ length: 5 }, (_, i) => { const x = (forge.shards || [])[i]; return x ? { colour: x.colour, stat: x.stat, tauforged: !!x.tauforged } : null; }),
    riven: forge.riven && forge.mods.some(m => m && m.riven) ? { rank: forge.riven.rank, polarity: forge.riven.polarity || '', stats: forge.riven.stats.map(s => ({ tag: s.tag, value: s.value, curse: !!s.curse, roll: s.roll == null ? null : s.roll })) } : null,
    conditions: forge.conditions, target: forge.target
  };
}

function forgeFromSaved(b) {
  forge.buildId = b.id; forge.name = b.name; forge.notes = b.notes || ''; forge.weaponId = b.weapon;
  forge.abilityBuffs = []; forge.loadoutGave = null;
  forge.mods = Array.from({ length: FORGE_SLOTS }, (_, i) => (b.mods && b.mods[i]) ? { id: b.mods[i].id, rank: b.mods[i].rank, riven: /\/Randomized\//.test(b.mods[i].id) } : null);
  forge.valence = { element: (b.valence && b.valence.element) || '', percent: (b.valence && b.valence.percent) || 0 };
  forge.exilus = b.exilus ? { id: b.exilus.id, rank: b.exilus.rank } : null;
  forge.arcane = b.arcane ? { id: b.arcane.id, rank: b.arcane.rank } : null;
  forge.arcane2 = b.arcane2 ? { id: b.arcane2.id, rank: b.arcane2.rank } : null;
  forge.stance = b.stance ? { id: b.stance.id, rank: b.stance.rank } : null;
  forge.aura = b.aura ? { id: b.aura.id, rank: b.aura.rank } : null;
  forge.aura2 = b.aura2 ? { id: b.aura2.id, rank: b.aura2.rank } : null; forge.twoAuras = !!b.twoAuras;
  const sw = v => (v === true || v === false ? v : null), bu = b.use || {};
  forge.use = { evo: sw(bu.evo), frame: sw(bu.frame), shards: sw(bu.shards) };
  const bp = b.polarities || {};
  forge.polarities = { mods: Array.from({ length: FORGE_SLOTS }, (_, i) => (bp.mods && bp.mods[i]) || ''), exilus: bp.exilus || '', stance: bp.stance || '' };
  forge.configTab = null; forge.frameFrom = null; forge.frameKit = null; forge.frameStats = null; forge.unmet = [];
  forge.framePassive = b.framePassive || '';
  forge.framePassiveActive = Number(b.framePassiveActive) || 0;
  forge.frameArcanes = [0, 1].map(i => { const a = b.frameArcanes && b.frameArcanes[i]; return a ? Object.assign({ id: a.id, rank: a.rank, active: a.active !== false }, a.residual ? { residual: a.residual } : {}) : null; });
  forge.shards = Array.from({ length: 5 }, (_, i) => { const x = Array.isArray(b.shards) ? b.shards[i] : null; return x && x.colour ? { colour: x.colour, stat: x.stat, tauforged: !!x.tauforged } : null; });
  forge.perks = Array.isArray(b.perks) ? b.perks.map(x => (typeof x === 'string' ? x : null)) : [];
  forge.riven = b.riven ? { rank: b.riven.rank, polarity: b.riven.polarity || '', stats: (b.riven.stats || []).map(s => Object.assign({}, s)) } : null;
  forge.conditions = Object.assign({ galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {}, aiming: false, weakPoint: false, triggered: false, weakPointShare: 0, weakPointMultiplier: 3, weakPointHead: true }, b.conditions);
  forge.conditions.setPieces = Object.assign({}, forge.conditions.setPieces);
  forge.target = Object.assign({ name: '', level: 1, steelPath: false, strip: 0 }, b.target);
}

// (2026-12-19, robustness walk) When a read of the saved checks or builds last failed: a draw that finds them unread
// asks again only FORGE_RETRY_MS later, so a helper that cannot answer is not asked on every redraw.
const FORGE_RETRY_MS = 15000;
let forgeChecksFailedAt = 0, forgeBuildsFailedAt = 0;
const forgeMayAsk = failedAt => !(failedAt && Date.now() - failedAt < FORGE_RETRY_MS);
async function loadForgeChecks() {
  try { forgeChecks = (await api('/api/checks')).checks || []; forgeChecksFailedAt = 0; } catch (e) { forgeChecks = null; forgeChecksFailedAt = Date.now(); }
  return forgeChecks;
}

// Numbers read from the trainer's labelled Arsenal pictures (null until asked for, [] when there are none).
let forgeArsenal = null;
// Hit check: damage numbers from the trainer's labelled Simulacrum pictures (/api/hits), what was typed per weapon,
// and which picture's numbers are in use per weapon.
let forgeHits = null;
async function loadForgeHits() {
  try { forgeHits = (await api('/api/hits')).readings || []; } catch (e) { forgeHits = []; }
  return forgeHits;
}
const hitTyped = {};
const hitPicture = {};
async function loadForgeArsenal() {
  try { forgeArsenal = (await api('/api/arsenal')).readings || []; } catch (e) { forgeArsenal = []; }
  return forgeArsenal;
}

// (Plan 49) The "Go to" search opens a saved build as the Saved builds tab does, on its own tab: kind W a weapon
// build (a Sentinel, MOA or Hound weapon's on the Companion tab), F a Warframe build, G a companion or vehicle build.
// Returns false when it cannot be opened (its bench is not in this game data).
async function forgeOpenSavedBuild(kind, b) {
  if (typeof loadCatalogue === 'function') await loadCatalogue();
  let tab = 'build';
  if (kind === 'F' && typeof frameForgeOpenSaved === 'function') { frameForgeOpenSaved(b); tab = 'frame'; }
  else if (kind === 'G') {
    const bench = typeof companionBench !== 'undefined' ? [companionBench, vehicleBench].find(x => x.def.id === b.kind) : null;
    if (!bench) return false;
    bench.openSaved(b); tab = bench.def.id;
  } else {
    const row = catalogue ? catalogue.find(r => r.id === b.weapon) : null;
    if (row && row.entry && row.entry.productCategory === 'SentinelWeapons' && typeof companionBench !== 'undefined' && companionBench.openWeaponBuild(b)) tab = 'companion';
    else forgeFromSaved(b);
  }
  forgeOpenTab = tab;
  const main = document.getElementById('main'); main.dataset.view = '';
  show('hephaestus'); window.scrollTo(0, 0);
  return true;
}

async function loadForgeBuilds() {
  try { forgeBuilds = (await api('/api/builds')).builds || []; forgeBuildsFailedAt = 0; readDone('forgeBuilds', true); }
  catch (e) {
    forgeBuilds = null; forgeBuildsFailedAt = Date.now();
    // (Hephaestus' library and Omoikane ask again by themselves; the pages that list every build do not.)
    readDone('forgeBuilds', false, async () => { if (forgeBuilds === null) await loadForgeBuilds(); if (forgeBuilds !== null) { readShow('thoth'); readShow('athena'); } });
  }
  return forgeBuilds;
}

function postJson(path, data) {
  return api(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

function redrawForge() {
  document.getElementById('main').dataset.view = '';
  show('hephaestus');
}

function fmt(n, digits) {
  if (n == null || !isFinite(n)) return '—';
  return Number(n).toLocaleString(PantheonFormat.locale(), { maximumFractionDigits: digits == null ? 1 : digits, minimumFractionDigits: 0 });
}
const pct = n => fmt(n * 100, 1) + '%';

// (Speed, 2026-12-17) The page drawn before its data is in. The desktop draws the windows it restores as Pantheon opens,
// before the helper has said which game data it has; the page then showed "still loading" and waited for something
// else to draw it again, which only a press on its taskbar button or icon did (likely the 21 s a bug hunt run saw; on the
// desktop it never filled in by itself). It now draws itself again once its data is in: the game data's status, the
// catalogue, and an account on file that is still being read. Kept light, so it does no harm beside a general redraw
// in main.js: a short timer (every FORGE_WAIT_MS) runs only while the waiting note is on the page, and for
// FORGE_WAIT_MAX_MS at most; it waits for an account only while one is on file and being read (at most
// FORGE_WAIT_ACCOUNT_MS), never when there is none. A window behind others is not pulled forward or kept on a timer:
// it draws again when it is brought forward (one listener on its window, removed after use).
const FORGE_WAIT_MS = 250, FORGE_WAIT_MAX_MS = 30000, FORGE_WAIT_ACCOUNT_MS = 20000;
const forgeWait = { node: null, timer: 0, loading: false, since: 0, front: null };   // front: the note whose window has the listener
function forgeAccountPending() {
  if (typeof accountsStatus === 'undefined' || typeof account === 'undefined') return false;
  if (accountsStatus === null) return true;   // the helper has not said yet whether there is one
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (typeof accountProfileOnly === 'function' && accountProfileOnly()) return false;   // DE's public profile alone: no inventory is on its way
  return !!meta && !account && !(typeof accountProblem !== 'undefined' && accountProblem);
}
function forgeWaitInFront(node) {
  const main = typeof document !== 'undefined' ? document.getElementById('main') : null;
  return current === 'hephaestus' && !!main && main.contains(node);
}
// One look at the data: draws the page again when all is in (or waits for its window to come forward), asks for the
// catalogue when nothing else will, and says whether it is worth looking again.
function forgeWaitCheck() {
  const n = forgeWait.node;
  if (!n || !n.isConnected) { forgeWait.node = null; return false; }
  const d = dataStatus;
  if (!d || !d.current) return true;
  const accountWait = forgeAccountPending() && Date.now() - forgeWait.since < FORGE_WAIT_ACCOUNT_MS;
  if (!gameFiles || catalogueBuild !== d.current.build) {
    // The account's own reading loads the catalogue too; it is asked for here only when no account is on the way.
    if (!forgeWait.loading && !accountWait) {
      forgeWait.loading = true;
      loadCatalogue().then(() => { forgeWait.loading = false; forgeWaitCheck(); }, e => { forgeWait.loading = false; n.textContent = 'Could not load game data: ' + e.message; forgeWait.node = null; });
    }
    return true;
  }
  if (accountWait) return true;
  if (forgeWaitInFront(n)) { forgeWait.node = null; redrawForge(); return false; }
  // Ready, but its window is behind another: drawn again when it comes forward.
  const win = n.closest ? n.closest('.desk-win') : null;
  if (win && forgeWait.front !== n) {
    forgeWait.front = n;
    const raised = () => setTimeout(() => {
      if (forgeWait.node !== n || !n.isConnected) { win.removeEventListener('pointerdown', raised, true); win.removeEventListener('focusin', raised, true); forgeWait.front = null; return; }
      if (forgeWaitInFront(n)) { win.removeEventListener('pointerdown', raised, true); win.removeEventListener('focusin', raised, true); forgeWait.front = null; forgeWait.node = null; redrawForge(); }
    }, 0);
    win.addEventListener('pointerdown', raised, true);
    win.addEventListener('focusin', raised, true);
  }
  return false;
}
function forgeWaitForData(node) {
  if (!forgeWait.node) forgeWait.since = Date.now();
  forgeWait.node = node;
  if (forgeWait.timer || typeof setTimeout !== 'function') return;
  const tick = () => {
    forgeWait.timer = 0;
    if (forgeWaitCheck() && Date.now() - forgeWait.since < FORGE_WAIT_MAX_MS) forgeWait.timer = setTimeout(tick, FORGE_WAIT_MS);
  };
  forgeWait.timer = setTimeout(tick, FORGE_WAIT_MS);
}

// (BH2-007) The weapon strip's line about the build: the saved build's name (as saved, not as being typed), or that it
// is not saved. Goes by forge.buildId, which a save sets and a delete or "New build" clears.
function forgeStripBuildLine() {
  if (!forge.buildId) return 'Not saved as a build yet';
  const saved = (forgeBuilds || []).find(b => b.id === forge.buildId);
  return 'Build: ' + ((saved && saved.name) || forge.name);
}

function renderHephaestus() {
  const parts = [el('h1', {}, 'Hephaestus'), el('p', { class: 'lead' }, 'Try a weapon or Warframe build and see what it does: damage and time to kill for a weapon, survival and ability uptime for a Warframe.')];
  // (s53, audit N8) Said once at the top: without an account nothing here is marked as yours.
  // (Not while an account on file is still being read: the page draws again when it is in.)
  if (typeof account !== 'undefined' && !account && !forgeAccountPending()) parts.push(noAccountLine('No account loaded: you can build with anything in the game, but nothing is marked as yours.'));
  if (!dataStatus || !dataStatus.current) { const wait = gameDataWaiting(); forgeWaitForData(wait); parts.push(wait); return parts; }
  if (!gameFiles || catalogueBuild !== dataStatus.current.build) {
    const wait = el('p', { class: 'dim' }, 'Loading game data…');
    forgeWaitForData(wait);
    parts.push(wait);
    return parts;
  }
  const idx = buildForgeIndex();

  // Saved builds: load, save, save as new, delete. The list is on the "Saved builds" tab (`library`); naming and
  // saving a build is a box that a button on the bench's title line opens (`saveForm`, placed by drawSlots).
  const library = el('section', { class: 'section' });
  const saveForm = el('div', { class: 'bench-save', role: 'group', 'aria-label': 'Save this build' });
  const nameBox = el('input', { class: 'field', type: 'text', maxlength: '60', placeholder: 'Build name', 'aria-label': 'Build name', value: forge.name });
  const notesBox = el('textarea', { class: 'field forge-notes', maxlength: '2000', rows: '2', placeholder: 'Notes (optional)', 'aria-label': 'Build notes' });
  notesBox.value = forge.notes;
  nameBox.addEventListener('input', () => { forge.name = nameBox.value; });
  notesBox.addEventListener('input', () => { forge.notes = notesBox.value; });
  const saveMsg = el('span', { class: 'dim', role: 'status' });
  // (BH2-007) The weapon strip's "Build: <name>" line follows a save, a rename and a delete: drawLibrary calls this
  // once the strip exists (set where the strip is made, below).
  const stripHook = { draw: null };
  const save = async asNew => {
    if (!forge.weaponId) { saveMsg.textContent = 'Pick a weapon first.'; return; }
    if (!forge.name.trim()) { saveMsg.textContent = 'Give the build a name.'; nameBox.focus(); return; }
    const previousId = forge.buildId;
    if (asNew || !forge.buildId) forge.buildId = newBuildId();
    const savedId = forge.buildId;
    try {
      const data = await postJson('/api/builds/save', forgeToSaved());
      await loadForgeBuilds();
      drawLibrary();
      saveMsg.textContent = 'Saved ' + formatLocalMinute(data.build.savedAt) + '.';
    } catch (e) { if (forge.buildId === savedId) forge.buildId = previousId; saveMsg.textContent = 'Not saved (' + e.message + '). Check the name and try again.'; }
  };
  function drawLibrary() {
    const rows = [];
    for (const b of forgeBuilds || []) {
      const w = idx.byId.get(b.weapon);
      const mods = (b.mods || []).filter(Boolean).length;
      const del = async () => {
        if (!confirm('Delete the build "' + b.name + '"? This cannot be undone.')) return;
        try { await postJson('/api/builds/delete', { id: b.id }); } catch (e) { saveMsg.textContent = 'Not deleted: ' + e.message; return; }
        if (forge.buildId === b.id) forge.buildId = null;
        await loadForgeBuilds(); drawLibrary();
      };
      rows.push(el('tr', {},
        // (s57) A Sentinel, MOA or Hound weapon's build opens on the Companion tab, on a companion that can carry it.
        el('td', {}, (w && w.productCategory === 'SentinelWeapons' && typeof companionBench !== 'undefined')
          ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-description': 'Open this weapon build on the Companion tab, on a companion that can carry it', onclick: () => { if (companionBench.openWeaponBuild(b)) { forgeOpenTab = 'companion'; redrawForge(); } } }, b.name)
          : el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { forgeFromSaved(b); forgeOpenTab = 'build'; redrawForge(); } }, b.name)),
        el('td', { class: 'dim' }, b.notes ? String(b.notes).slice(0, 120) + (String(b.notes).length > 120 ? '…' : '') : ''),
        el('td', {}, w ? w.name : 'Unknown weapon (not in this game data)'),
        el('td', {}, mods + PantheonFormat.word(mods, ' mod', ' mods')),
        el('td', {}, formatLocalMinute(b.savedAt)),
        el('td', {}, el('button', { class: 'btn btn-destructive', type: 'button', 'aria-label': 'Delete ' + b.name, onclick: del }, 'Delete'))));
    }
    let listPart;
    if (forgeBuilds == null) listPart = el('p', { class: 'dim' }, 'Saved builds could not be read from the helper.');
    else if (!rows.length) listPart = el('p', { class: 'dim' }, 'No saved weapon builds yet. Save one with the "Save build" button on the Weapon tab, on the line with the weapon\'s name.');
    else listPart = el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Build'), el('th', {}, 'Notes'), el('th', {}, 'Weapon'), el('th', {}, 'Mods'), el('th', {}, 'Saved'), el('th', {}, '')), ...rows));
    const buttons = [el('button', { class: 'btn btn-main', type: 'button', onclick: () => save(false) }, forge.buildId ? 'Save' : 'Save build')];
    if (forge.buildId) buttons.push(el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => save(true) }, 'Save as new'));
    buttons.push(el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => forgeClear() }, 'New build'));
    saveForm.replaceChildren(el('div', { class: 'row-actions' }, nameBox, ...buttons, saveMsg), notesBox);
    library.replaceChildren(el('h2', {}, 'Weapon builds (' + (forgeBuilds || []).length + ')'), listPart);
    // (The button on the title line says whether the build on the bench is a saved one.)
    const btn = document.getElementById('forgeSaveBtn');
    if (btn) btn.textContent = forge.buildId ? 'Saved build: rename, describe' : 'Save build: name, describe';
    if (forgeShare.redraw) forgeShare.redraw();   // the share box lists the saved builds too
    if (stripHook.draw) stripHook.draw();
    forgeFormaRedraw();
  }
  if (forgeBuilds === null && forgeMayAsk(forgeBuildsFailedAt)) loadForgeBuilds().then(drawLibrary);
  drawLibrary();

  const results = el('div', { class: 'section forge-results' });
  const slotsWrap = el('div', { class: 'forge-slots' });
  const accountNote = el('p', { class: 'dim' });

  // Weapon picker: a search box with the full list of weapon names.
  // Exalted weapons are in the list too (plan 23 step 3): choosing one opens its Warframe on the Warframe tab, where
  // the weapon has its bench (its numbers follow that Warframe build's Ability Strength).
  const exaltedPick = forgeExaltedPick();
  // (Index plan step 5) A weapon the account holds says "(yours)" beside it, by the one rule (PantheonProgress.isOwned);
  // the label is shown beside the name and is not part of what is chosen.
  const yours = w => typeof account !== 'undefined' && account && typeof PantheonProgress !== 'undefined' && PantheonProgress.isOwned(account, w.uniqueName);
  // (2026-12-20, page leftovers) The weapon and enemy suggestion lists (datalists, one option for each weapon and each of
  // the wiki's enemies, thousands) are filled the first time their box is used: before, every draw made them, and they
  // were kept off the page with the bench while another tab was open.
  const list = el('datalist', { id: 'forgeWeapons' });
  const fillWeapons = () => { if (!list.childNodes.length) list.replaceChildren(...idx.weapons.map(w => el('option', { value: w.name + ' · ' + WEAPON_PRODUCTS[w.productCategory], label: yours(w) ? '(yours)' : null })), ...exaltedPick.map(x => el('option', { value: x.label }))); };
  const current0 = forge.weaponId && idx.byId.get(forge.weaponId);
  const weaponBox = el('input', { class: 'field', type: 'search', list: 'forgeWeapons', placeholder: 'Type a weapon name', 'aria-label': 'Weapon', value: current0 ? current0.name + ' · ' + WEAPON_PRODUCTS[current0.productCategory] : '' });
  weaponBox.addEventListener('focus', fillWeapons); weaponBox.addEventListener('input', fillWeapons);
  weaponBox.addEventListener('change', () => {
    const [name, slot] = weaponBox.value.split(' · ');
    const ex = exaltedPick.find(x => x.label === weaponBox.value) || (!slot ? exaltedPick.find(x => x.label.split(' · ')[0] === name) : null);
    if (ex && typeof frameForgePick === 'function') {
      if (frameForge.frameId !== ex.frame.id) frameForgePickOwn(ex.frame.id);
      if (ex.id) frameForge.openPage = frameItemPage(ex.id);
      weaponBox.value = current0 ? current0.name + ' · ' + WEAPON_PRODUCTS[current0.productCategory] : '';
      if (forgeTabs) forgeTabs.showTab('frame');
      return;
    }
    const w = idx.weapons.find(x => x.name === name && (!slot || WEAPON_PRODUCTS[x.productCategory] === slot));
    if (!w) return;
    forge.weaponId = w.uniqueName;
    forge.sampleId = null; forge.sampleSource = null; // a different weapon is a different build for the learning set
    const rivenType = forgeRivenType(idx, w);
    const fitsMod = s => s && (s.riven ? !!rivenType && rivenType.uniqueName === s.id : idx.modById.has(s.id) && PantheonWeapon.modFits(idx.modById.get(s.id), w));
    forge.mods = forge.mods.map(s => fitsMod(s) ? s : null);
    if (!forge.mods.some(s => s && s.riven)) forge.riven = null;
    if (forge.exilus && !fitsMod(forge.exilus)) forge.exilus = null;
    if (w.productCategory === 'SpaceGuns' || w.productCategory === 'SpaceMelee') forge.exilus = null;   // (s57) no Exilus slot in the game
    if (forge.arcane && !PantheonWeapon.arcaneSlotFits(idx.arcaneById.get(forge.arcane.id), w, 0)) forge.arcane = null;
    if (forge.arcane2 && !PantheonWeapon.arcaneSlotFits(idx.arcaneById.get(forge.arcane2.id), w, 1)) forge.arcane2 = null;
    forge.frameArcanes = forge.frameArcanes.map(a => a && PantheonWeapon.frameArcaneFits(idx.arcaneById.get(a.id), w) ? a : null);
    if (w.productCategory !== 'Melee') forge.stance = null;
    else if (forge.stance && !PantheonWeapon.stancesFor(idx.stances, w).some(st => st.uniqueName === forge.stance.id)) forge.stance = null;   // (another class's stance)
    forge.perks = forgePerkTiers(w).map((choices, i) => (choices.some(c => c.id === (forge.perks || [])[i]) ? forge.perks[i] : null));
    if (forge.aura && !(idx.auraById.get(forge.aura.id) && PantheonWeapon.auraFits(idx.auraById.get(forge.aura.id), w))) forge.aura = null;
    if (forge.aura2 && !(idx.auraById.get(forge.aura2.id) && PantheonWeapon.auraFits(idx.auraById.get(forge.aura2.id), w))) forge.aura2 = null;
    // Another weapon has other slots: your correction, else your Forma and its own polarities (wiki), placed under
    // the mods they fit.
    forge.polarities = forgePlaceOwn(idx, w, rivenType); forge.configTab = null; forge.frameFrom = null;
    forge.abilityBuffs = []; forge.loadoutGave = null;   // another weapon is no longer the loadout's slot
    // An owned Kuva/Tenet/Coda weapon brings its own element and bonus.
    const owned = account && forgeOwnedFor(w);
    if (owned && owned.valence) forge.valence = { element: owned.valence.element, percent: owned.valence.percent };
    else if (!owned || !owned.valence) forge.valence = { element: '', percent: 0 };
    // A weapon of yours that is in a saved loadout: the Warframe sections are filled from that loadout's Warframe.
    if (owned && forgeFromLoadout(idx, w, owned, null, null)) { framePick.value = forge.framePassive; drawFrameActive(); }
    drawSlots(); drawValence(); recompute();
  });

  const valenceWrap = el('div', { class: 'row-actions' });
  function drawValence() {
    const w = forge.weaponId && idx.byId.get(forge.weaponId);
    const owned = w && account && forgeOwnedFor(w);
    accountNote.textContent = owned ? 'In your arsenal: rank ' + owned.rank + ', ' + owned.forma + ' Forma' + (owned.valence ? ', ' + owned.valence.element + ' ' + owned.valence.percent + '% (filled in below)' : '') + '.' : (w && w.claws ? 'A beast\'s own weapon: it comes with the beast and takes the Claws mods. Open it from a loadout\'s Claws slot for the mods your account has on it.' : w && account ? 'Not in your arsenal.' : '');
    const el1 = el('select', { class: 'field field-small', 'aria-label': 'Bonus element' }, el('option', { value: '' }, 'No bonus element'), ...VALENCE_ELEMENTS.map(e => el('option', { value: e }, e)));
    el1.value = forge.valence.element;
    const pc = el('input', { class: 'field field-small', type: 'number', min: '25', max: '60', step: '0.1', 'aria-label': 'Bonus percent', value: String(forge.valence.percent || 60) });
    const update = () => { forge.valence = { element: el1.value, percent: Number(pc.value) || 0 }; recompute(); };
    el1.addEventListener('change', update); pc.addEventListener('change', update);
    // (s57) A beast's claws have no bonus element.
    if (w && w.claws) valenceWrap.replaceChildren();
    else valenceWrap.replaceChildren(el('span', { class: 'dim' }, 'Kuva / Tenet / Coda bonus'), el1, pc, el('span', { class: 'dim' }, '%'));
    const loadMsg = el('span', { class: 'dim', role: 'status' });
    equippedWrap.replaceChildren(loadMsg);
    loadMsg.id = 'forgeLoadMsg';
  }
  const equippedWrap = el('div', { class: 'row-actions' });

  // The upgrade bench: the mods laid out as the game's upgrade screen lays them out. Left: capacity and the stats the
  // arsenal would show. Middle: stance and Exilus above the grid (melee), the eight slots in two rows of four.
  // Right: the Exilus slot (guns), the weapon's arcane and the two Warframe arcanes. Each mod slot shows its
  // polarity (a box you can change) and what the mod drains there.
  const benchStats = el('div', { class: 'bench-stats' });
  const benchCap = el('div', { class: 'bench-cap' });
  // The build's headline again on the Build tab (the full results are on the Damage tab), so a change shows at once.
  const benchHead = el('div', { class: 'forge-headline' });
  let forgeTabs = null;
  function drawBench(w, build, split, formBuild, alt) {
    const C = PantheonCapacity;
    const owned = account && forgeOwnedFor(w);
    const rivenType = forgeRivenType(idx, w);
    const slots = forge.mods.map((s, i) => !s ? null : s.riven
      ? { mod: { baseDrain: rivenType && typeof rivenType.baseDrain === 'number' ? rivenType.baseDrain : 10, polarity: (forge.riven && forge.riven.polarity) || '' }, rank: forge.riven ? forge.riven.rank : 0, polarity: forge.polarities.mods[i] }
      : { mod: idx.modById.get(s.id), rank: s.rank, polarity: forge.polarities.mods[i] });
    if (forge.exilus) slots.push({ mod: idx.modById.get(forge.exilus.id), rank: forge.exilus.rank, polarity: forge.polarities.exilus });
    if (forge.stance) slots.push({ mod: idx.stanceById.get(forge.stance.id), rank: forge.stance.rank, polarity: forge.polarities.stance });
    const doubled = owned ? owned.features.includes('Catalyst/Reactor') : true;
    const cap = C.capacity({ rank: owned ? owned.rank : 30, masteryRank: account && account.summary ? account.summary.mr : 0, doubled, slots });
    // The capacity bar sits on top of the build grid (plan 22); it is drawn here so it follows every change.
    benchCap.replaceChildren(capacityBar(cap));
    const unitText = u => u === '%' ? '%' : u === 'x' ? '×' : u === 's' ? 's' : '';
    // (s54) The bench's numbers are rounded as the game's Arsenal rounds them (PantheonInfo.gameRound).
    const shownAs = (v, d) => fmt(PantheonInfo.gameRound(v, d), d);
    // As the game's upgrade screen lists them: the stats, then every damage type, then the total; for each way the
    // weapon attacks. Fire modes (alt fire, charged, Incarnon form) are picked with the buttons on top, the same
    // choice as "Fire mode" on the Damage tab; a mode's hit and its explosion, or a melee weapon's heavy attack and
    // slams, are listed one under the other.
    const melee = PantheonWeapon.isMelee(w);
    const form = melee && typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.meleeFormOf(w.name) : null;
    const modes = PantheonAttacks.arsenalModes(PantheonWeapon, build, { split, formBuild, wikiEntry: wiki && wiki.weaponAttacks ? wiki.weaponAttacks[w.uniqueName] : null, meleeForm: form, formRecord: typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.formRecord : null });
    const shown = modes.find(m => m.index === forgeMode) || modes.slice().reverse().find(m => m.index <= forgeMode) || modes[0];
    // (s57) The weapon with nothing fitted (no mods, arcanes, Warframe parts, shards or evolutions), for the game's "was ▸ now".
    let bareModes = null;
    try { const bare = Object.assign({}, build, { mods: (build.mods || []).map(() => null), exilus: null, arcane: null, arcane2: null, frameArcanes: [], aura: null, aura2: null, shards: [], perks: [] });
      bareModes = PantheonAttacks.arsenalModes(PantheonWeapon, bare, { split, wikiEntry: wiki && wiki.weaponAttacks ? wiki.weaponAttacks[w.uniqueName] : null, meleeForm: form, formRecord: typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.formRecord : null }); } catch (e) { bareModes = null; }
    const table = el('table', { class: 'bench-table' });
    // Every row has its info card, shown while it is pointed at (infocards.js).
    // Two numbers a row: what the arsenal shows (nothing triggered) and the same with every conditional of the build
    // on (stacks at their most, triggers met, Warframe arcanes up). The second is dimmed when nothing changes it.
    // (s57) The Arsenal number as the game shows a changed stat: what it is with nothing fitted, an arrow, what it is now.
    const two = (v, f, text, base) => [el('td', {}, wasNow(base, v, text)), el('td', { class: 'bench-full' + (f == null || Math.abs(f - v) < 5e-4 * Math.max(1, Math.abs(v)) ? ' bench-same' : '') }, f == null ? '\u2014' : text(f))];
    table.append(el('tr', { class: 'bench-cols' }, el('th', {}, ''), el('th', { title: 'What the game\'s arsenal shows: nothing triggered.' }, 'Arsenal'), el('th', { title: 'With every conditional of this build turned on.' }, 'All on')));
    const line = (label, value, cls, info, full, text, base) => { const tr = el('tr', cls ? { class: cls } : {}, el('td', {}, label), ...two(value, full, text, base)); if (info) infoTip(tr, info); table.append(tr); };
    const magRow = shown.stats.find(r => r.key === 'magazine') || {};
    // (A battery weapon's Magazine row lists the battery, as the game does; the cards keep the shots, `counts`.)
    const cardOf = a => { const c = (a && a.card) || {}; return Object.assign({}, c, { magazine: magRow.counts || magRow.value || c.magazine, full: c.full ? Object.assign({}, c.full, { magazine: magRow.counts ? c.full.magazine : (magRow.full || c.full.magazine) }) : null }); };
    // What adds to a number of an attack: every fitted thing taken out in turn (PantheonAttacks.contributions), and the
    // Archon shards and the Incarnon evolutions as two more lines (the same number worked out without them).
    const sameIn = (other, a, key) => forgeBenchSameIn(other, shown, a, key);
    const sourcesOf = (a, key) => () => {
      const now = sameIn(modes, a, key), list = a.build ? PantheonAttacks.contributions(PantheonWeapon, a.build, a.kind, key) : [];
      for (const [name, getModes] of [['Archon shards', alt && alt.noShards], ['Incarnon evolutions', alt && alt.noPerks]]) {
        const other = getModes ? getModes() : null, was = other && now ? sameIn(other, a, key) : null;
        if (was && (Math.abs(now.value - was.value) > 5e-4 * Math.max(1, Math.abs(now.value)) || Math.abs((now.full || 0) - (was.full || 0)) > 5e-4 * Math.max(1, Math.abs(now.full || 0)))) list.push({ name, arsenal: now.value - was.value, full: (now.full || 0) - (was.full || 0) });
      }
      return list;
    };
    // A row with a note (a battery weapon's shots under its Magazine) says it under the row's name.
    const wasOf = (a, key) => { if (!bareModes) return null; try { const r = sameIn(bareModes, a || shown.attacks[0], key); return r ? r.value : null; } catch (e) { return null; } };
    const stat = (row, a) => line(row.note ? el('span', {}, row.label, el('span', { class: 'dim bench-note' }, ' (' + row.note + ')')) : row.label, row.value, '', () => weaponStatInfo(row.key, row, { attack: cardOf(a || shown.attacks[0]), melee, sources: sourcesOf(a || shown.attacks[0], row.key) }), row.full, v => shownAs(v, row.unit === 'x' || row.key === 'fireRate' || row.key === 'chargeTime' ? 2 : 1) + unitText(row.unit), wasOf(a, row.key));
    // A gun's Incarnon form has no magazine or reload of its own: it runs on its charges (the game's screen lists
    // Punch Through and Max Charges there instead).
    const formGun = shown.incarnon && !melee;
    // (2026-12-26) What Tau on the enemy makes of the status chance: at the stacks set under "Target and conditions", or at
    // the most when the weapon deals Tau itself (PantheonStatus.tauRow).
    const withTau = (r, a) => { stat(r, a); const t = PantheonStatus.tauRow(r, shown.attacks, forge.conditions.tauStacks); if (t) line(t.label, t.value, 'bench-tau', () => tauStatusInfo(t), t.full, v => shownAs(v, 1) + '%'); };
    shown.stats.filter(r => !(formGun && (r.key === 'magazine' || r.key === 'reload'))).forEach(r => withTau(r));
    if (formGun) {
      const rule = typeof PantheonPlanner !== 'undefined' && typeof PantheonPlanner.reachRule === 'function' ? PantheonPlanner.reachRule(w.name, shown.attacks[0].name || shown.name, 0) : null;
      const extra = wiki && wiki.weaponExtras ? wiki.weaponExtras[w.uniqueName] : null;
      if (rule && Number.isFinite(rule.punchThrough) && rule.punchThrough > 0 && !shown.stats.some(r => r.key === 'punchThrough')) line('Punch through', rule.punchThrough, '', null, rule.punchThrough, v => fmt(v, 1));
      if (extra && extra.incarnon && Number(extra.incarnon.charges) > 0) line('Max charges', Number(extra.incarnon.charges), '', null, Number(extra.incarnon.charges), v => fmt(v, 0));
    }
    const several = shown.attacks.length > 1;
    for (const a of shown.attacks) {
      if (several) {
        const where = a.area ? ' · area' + (a.radius ? ', ' + fmt(a.radius, 1) + ' m' : '') + (a.edge != null && a.edge < 1 ? ', ' + fmt(a.edge * 100, 0) + '% at the edge' : '') : '';
        // (s54) A gunblade's heavy attack: the Arsenal's figure, which is under what the shot deals.
        const listed = a.shown === 'arsenal' ? ' · as the Arsenal lists it; the shot deals more, and the fight counts that' : '';
        table.append(el('tr', { class: 'bench-attack' }, el('th', { colspan: '3', scope: 'colgroup' }, a.name, where || listed ? el('span', {}, where + listed) : null)));
      }
      a.own.forEach(r => withTau(r, a));
      a.types.forEach((d, i) => line(damageChip(d.type), d.value, i || several ? 'bench-dmg' : 'bench-dmg bench-dmg-first', () => damageTypeInfo(d.type, { value: d.value, full: d.full, sources: sourcesOf(a, 'type:' + d.type) }), d.full,
        // (s54) A type the attack deals only with everything on (an arcane's element) has no Arsenal number: a dash, not "0".
        v => (v === 0 && d.value === 0 && d.full > 0 ? '—' : shownAs(v, 1)), wasOf(a, 'type:' + d.type)));
      line('Total damage', a.total, 'bench-total', () => weaponStatInfo('damage', { label: 'Total damage', value: a.total, full: a.totalFull }, { attack: cardOf(a), melee, sources: sourcesOf(a, 'damage'), evolutionBase: a.build && a.build.weapon ? Number(a.build.weapon.evolutionBaseDamage) || 0 : 0 }), a.totalFull, v => fmt(v, 1), wasOf(a, 'damage'));
    }
    const picks = modes.length > 1 ? el('div', { class: 'bench-modes', role: 'group', 'aria-label': melee ? 'Attack mode' : 'Fire mode' },
      ...modes.map(m => el('button', { class: 'bench-mode', type: 'button', 'aria-pressed': String(m === shown), title: m.fromDe ? '' : (m.incarnon ? 'Incarnon form. ' : '') + 'These numbers come from the wiki only; they may be out of date.',
        onclick: () => { forgeMode = m.index; recompute(); } }, m.name || 'Normal'))) : null;
    const notes = [(owned ? 'Rank ' + owned.rank + (doubled ? ' with a Catalyst' : ', no Catalyst') + ' (from your arsenal).' : 'Rank 30 with a Catalyst.') + ' "Arsenal" is what the game\'s arsenal shows, with nothing triggered. "All on" has every conditional of this build on: kill and arcane stacks at their most, every trigger met, Warframe arcanes up' + (melee ? ', combo x12' : '') + ', and as many status types on the target as the hit carries.'];
    if (!melee && shown.attacks.some(a => a.types.length)) notes.push('Each damage type is for one projectile; a total counts multishot.');
    if (typeof PantheonAttacks !== 'undefined' && PantheonAttacks.STANCE_FORMS && PantheonAttacks.STANCE_FORMS[w.uniqueName]) { const fm = forgeStanceForm(idx, w, forge.stance)._form;
      notes.push(fm ? 'In its ' + fm + ' form, from the stance in its stance slot: the normal attack is that form\'s (the wiki\'s numbers); the slam rows are still the Dual Swords form\'s.' : 'In its Dual Swords form. Put a Heavy Blade stance in the stance slot to see its Heavy Blade form.'); }
    const shardNote = PantheonWeapon.shardSum(forgeUses('shards') ? forge.shards : [], w, { maxEnergy: forgeUses('frame') && forge.frameStats ? forge.frameStats.energy : null });
    if (shardNote.counted.length) notes.push('Archon shards counted: ' + shardNote.counted.map(x => x.shard.colour + ' (' + x.words + ')').join('; ') + '.');
    if (shardNote.notCounted.length) notes.push('Archon shards fitted but not in these numbers: ' + shardNote.notCounted.map(x => x.shard.colour + ' ' + x.shard.stat + ' (' + x.why + ')').join('; ') + '.');
    const chosen = forgeUses('evo') ? forgeChosenPerks(w, forge.perks).filter(Boolean) : [];
    if (shown.incarnon) notes.push('Incarnon form' + (melee ? '' : ' (the wiki\u2019s numbers)') + '.' + (shown.note ? ' ' + shown.note + '.' : ''));
    if (chosen.length) notes.push('Counted: ' + chosen.map(x => x.name).join(', ') + ' (what is always on; a part that needs a condition is not).');
    else if (forgePerkTiers(w).length) notes.push('No Incarnon evolutions chosen: pick them under the mods.');
    else if (!shown.fromDe) notes.push('This mode\u2019s numbers come from the wiki only; they may be out of date.');
    // (picks is null for a weapon with one fire mode: replaceChildren would write the word "null".)
    benchStats.replaceChildren(...[el('div', { class: 'bench-heading' }, melee ? 'MELEE' : 'WEAPON'), picks, table, ...notes.map(n => el('p', { class: 'dim bench-note' }, n))].filter(Boolean));
  }

  function drawSlots() {
    const w = forge.weaponId && idx.byId.get(forge.weaponId);
    if (!w) { slotsWrap.replaceChildren(el('p', { class: 'dim' }, 'Pick a weapon to see the mods that fit it.')); return; }
    const C = PantheonCapacity;
    const melee = w.productCategory === 'Melee';
    const owned = account && forgeOwnedFor(w);
    // (A stance goes in the stance slot only: DE marks the polearm, whip and dagger stances with the kind of weapon, as
    // their mods, so they fitted the mod slots too.)
    const fits = idx.mods.filter(m => m.type !== 'STANCE' && PantheonWeapon.modFits(m, w)).sort((a, b) => a.name.localeCompare(b.name) || a.uniqueName.localeCompare(b.uniqueName));
    const rivenType = forgeRivenType(idx, w);
    const rivenAt = forge.mods.findIndex(s => s && s.riven);
    const topRank = m => Array.isArray(m.levelStats) && m.levelStats.length ? m.levelStats.length - 1 : (Number(m.fusionLimit) || 0);
    // What a slot's overlay holds: every mod (or arcane) that fits it, as cards to click, with the rank pips under
    // the one in the slot. get/set read and write the slot ({ id, rank } or null); o: { arcane (arcane cards),
    // riven (offer the Riven tile), extra (nodes under the cards) }.
    const slotPick = (items, get, set, byId, aria, o) => {
      const slot = get(), opt = o || {};
      // (A starter mod has its full version's name in the game data: it is told apart here.)
      // What is already on this build is not offered for another slot (the game fits a mod once).
      const taken = new Set(forge.mods.concat([forge.exilus, forge.stance, forge.arcane, forge.arcane2]).filter(x => x && x !== slot && !x.riven).map(x => x.id));
      const list = items.filter(m => !taken.has(m.uniqueName)).map(m => ({ id: m.uniqueName, item: m, name: /Beginner/.test(m.uniqueName) && !/^Flawed /.test(m.name) ? 'Flawed ' + m.name : undefined }));
      if (opt.riven) list.unshift({ id: 'riven', name: 'Riven mod (your stats)', rankless: true,
        card: modCard(Object.assign({}, rivenType, { riven: true, polarity: (forge.riven && forge.riven.polarity) || '' }), forge.riven ? forge.riven.rank : 8, { compact: true, width: 128, name: w.name + ' Riven' }) });
      const extra = (opt.extra || []).slice();
      if (slot && slot.riven) extra.unshift(el('p', { class: 'dim' }, 'The stats and rank of a Riven are set in its own panel, under the upgrade screen.'));
      return slotPicker({ kind: opt.arcane ? 'arcane' : 'mod', label: aria, items: list, extra,
        current: slot ? { id: slot.riven ? 'riven' : slot.id, rank: slot.rank } : null,
        onPick: id => {
          if (id === 'riven') {
            set({ id: rivenType.uniqueName, rank: 0, riven: true });
            if (!forge.riven) forge.riven = { rank: 8, stats: [] };
          } else {
            const m = id && byId.get(id);
            set(m ? { id: m.uniqueName, rank: topRank(m) } : null);
          }
          if (!forge.mods.some(s => s && s.riven)) forge.riven = null;
          drawSlots(); recompute();
        },
        onRank: r => { const s = get(); if (s) { s.rank = r; drawSlots(); recompute(); } } });
    };
    // The build as the game's upgrade screen shows it (plan 22): stance and Exilus on top, mods 1-8 in two rows of
    // four (workshop R127), the weapon's arcane under them, each as its real card. Clicking a slot opens it below the
    // grid, where the mod, its rank and the slot's polarity are picked (the boxes every slot used to show).
    const exilusFits = fits.filter(m => m.isUtility);
    // (s57, from the game's Arsenal) An Arch-gun: no Exilus slot, and two arcane slots, PRIMARY and SECONDARY. An
    // Arch-melee: its eight mod slots only.
    const archgun = w.productCategory === 'SpaceGuns', archmelee = w.productCategory === 'SpaceMelee';
    const arcSlots = PantheonWeapon.arcaneSlotCount(w);
    const arcanes = idx.arcanes.filter(a => PantheonWeapon.arcaneSlotFits(a, w, 0));
    const editors = archgun || archmelee ? {} : { exilus: () => slotPick(exilusFits, () => forge.exilus, v => { forge.exilus = v; }, idx.modById, 'the Exilus slot') };
    for (let i = 0; i < FORGE_SLOTS; i++) {
      editors['mod' + i] = () => slotPick(fits, () => forge.mods[i], v => { forge.mods[i] = v; }, idx.modById, 'mod slot ' + (i + 1), { riven: !!rivenType && (rivenAt === -1 || rivenAt === i) });
    }
    // (2026-12-19) The stances of the weapon's class only (PantheonWeapon.stancesFor); all of them where its class is not known.
    if (melee) editors.stance = () => slotPick(PantheonWeapon.stancesFor(idx.stances, w).sort((a, b) => a.name.localeCompare(b.name)), () => forge.stance, v => { forge.stance = v; }, idx.stanceById, 'the stance slot');
    // A newly picked arcane starts with its effect fully up (all stacks); change "Arcane stacks up" to test less.
    const arcanePicked = v => {
      const a = v && idx.arcaneById.get(v.id);
      const most = a ? Math.max(0, ...PantheonWeapon.modEffects(a, v.rank).conditional.map(c => c.stacks)) : 0;
      forge.conditions = Object.assign({}, forge.conditions, { arcaneStacks: most });
      arcaneStacks.value = String(most);
    };
    if (arcSlots > 0) editors.arcane0 = () => slotPick(arcanes, () => forge.arcane, v => { forge.arcane = v; arcanePicked(v); }, idx.arcaneById, archgun ? 'the Primary arcane slot' : 'the arcane slot', { arcane: true });
    if (arcSlots > 1) editors.arcane1 = () => slotPick(idx.arcanes.filter(a => PantheonWeapon.arcaneSlotFits(a, w, 1)), () => forge.arcane2, v => { forge.arcane2 = v; arcanePicked(v); }, idx.arcaneById, 'the Secondary arcane slot', { arcane: true });
    // From your Warframe: its aura, when one gives this weapon something (Rifle Amp, Steel Charge, Dead Eye...), and
    // two arcane slots with only the arcanes whose text names this weapon type (or Arcane Avenger); no duplicates
    // (codex 11.1). They are slots like the others: click one to fill it.
    const auraFits = idx.auras.filter(a => PantheonWeapon.auraFits(a, w)).sort((a, b) => a.name.localeCompare(b.name));
    const frameFits = idx.arcanes.filter(a => PantheonWeapon.frameArcaneFits(a, w)).sort((a, b) => a.name.localeCompare(b.name));
    // A section's heading: its name with a switch. Off (the start, unless the build holds something for it): its
    // slots are put away and nothing of it is counted. extra: more controls beside the name, shown while it is on.
    const sectionHead = (key, title, ...extra) => {
      const on = el('input', { type: 'checkbox', role: 'switch', 'aria-label': title + ': shown and counted' });
      on.checked = forgeUses(key);
      on.addEventListener('change', () => { forge.use = Object.assign({ evo: null, frame: null, shards: null }, forge.use, { [key]: on.checked }); if (!on.checked) forgeSlotOpen = null; drawSlots(); recompute(); });
      return el('span', { class: 'sec-head', 'data-section': key }, ...[el('label', { class: 'sec-toggle' }, on, el('span', {}, title)), ...(on.checked ? extra : []), on.checked ? null : el('span', { class: 'sec-off' }, 'Off: not counted')].filter(Boolean));
    };
    const frameOn = forgeUses('frame');
    const more = [];
    // Jade carries two auras: a switch beside the heading opens the second aura's slot.
    let jade = null;
    if (auraFits.length && frameOn) {
      const m = forge.aura && idx.auraById.get(forge.aura.id);
      more.push({ key: 'frameaura', label: forge.twoAuras ? 'Warframe aura 1' : 'Warframe aura', mod: m || null, rank: forge.aura ? forge.aura.rank : 0 });
      editors.frameaura = () => slotPick(auraFits.filter(x => !(forge.twoAuras && forge.aura2 && forge.aura2.id === x.uniqueName)), () => forge.aura, v => { forge.aura = v; }, idx.auraById, 'the Warframe aura slot');
      if (forge.twoAuras) {
        const m2 = forge.aura2 && idx.auraById.get(forge.aura2.id);
        more.push({ key: 'frameaura2', label: 'Warframe aura 2', mod: m2 || null, rank: forge.aura2 ? forge.aura2.rank : 0 });
        editors.frameaura2 = () => slotPick(auraFits.filter(x => !(forge.aura && forge.aura.id === x.uniqueName)), () => forge.aura2, v => { forge.aura2 = v; }, idx.auraById, 'the second Warframe aura slot');
      }
      const two = el('input', { type: 'checkbox', role: 'switch', 'aria-label': 'Jade: two auras' });
      two.checked = !!forge.twoAuras;
      two.addEventListener('change', () => { forge.twoAuras = two.checked; if (!two.checked && forgeSlotOpen === 'frameaura2') forgeSlotOpen = null; drawSlots(); recompute(); });
      jade = el('label', { class: 'sec-toggle sec-sub', 'aria-description': 'Jade carries two auras. On: a second aura slot.' }, two, el('span', {}, 'Jade: two auras'));
    }
    for (let i = 0; i < 2 && frameOn; i++) {
      const fa = forge.frameArcanes[i], a = fa && idx.arcaneById.get(fa.id);
      more.push({ key: 'framearcane' + i, label: 'Warframe arcane ' + (i + 1), arcane: a || null, rank: fa ? fa.rank : 0 });
      editors['framearcane' + i] = () => {
        const other = forge.frameArcanes[1 - i], extra = [];
        if (forge.frameArcanes[i]) {
          const on = el('input', { type: 'checkbox', 'aria-label': 'Warframe arcane ' + (i + 1) + ' assumed active' });
          on.checked = forge.frameArcanes[i].active !== false;
          on.addEventListener('change', () => { forge.frameArcanes[i].active = on.checked; recompute(); });
          extra.push(el('label', { class: 'dim' }, on, ' Count its effect as up'));
          // Theorem Demulcent adds damage of the element of the Residual arcane (on your Kitgun) whose zone you stand in.
          if ((a || {}).name === 'Theorem Demulcent') {
            const res = el('select', { class: 'field', 'aria-label': 'Which Residual arcane makes the zone' }, ...Object.entries(PantheonWeapon.RESIDUAL_ELEMENTS).map(([name, type]) => el('option', { value: type }, name + ' (' + type + ')')));
            res.value = forge.frameArcanes[i].residual || 'Heat';
            res.addEventListener('change', () => { forge.frameArcanes[i].residual = res.value; drawSlots(); recompute(); });
            extra.push(el('label', { class: 'dim' }, 'The zone comes from ', res), el('p', { class: 'dim' }, 'Its damage is of that zone\u2019s element and combines with your elemental mods, after them. Counted at all 15 stacks.'));
          }
          // (2026-12-26) Arcane Thermodynamic: both halves, or one alone (kept in the same field as the zone's element).
          if (a && PantheonWeapon.frameArcaneElements(a, forge.frameArcanes[i].rank)) {
            const orbs = el('select', { class: 'field', 'aria-label': 'Which orbs you pick up' }, el('option', { value: '' }, 'Health and Energy Orbs (Heat and Cold)'), el('option', { value: 'Heat' }, 'Health Orbs only (Heat)'), el('option', { value: 'Cold' }, 'Energy Orbs only (Cold)'));
            orbs.value = forge.frameArcanes[i].residual || '';
            orbs.addEventListener('change', () => { if (orbs.value) forge.frameArcanes[i].residual = orbs.value; else delete forge.frameArcanes[i].residual; drawSlots(); recompute(); });
            extra.push(el('label', { class: 'dim' }, 'You pick up ', orbs), el('p', { class: 'dim' }, 'Its Heat and Cold add to your elemental mods and never combine with other elements. Counted at all 10 stacks, which takes an orb of each kind about every 2 seconds.'));
          }
        }
        return slotPick(frameFits.filter(x => !other || other.id !== x.uniqueName), () => forge.frameArcanes[i], v => { forge.frameArcanes[i] = v ? Object.assign(v, { active: true }) : null; }, idx.arcaneById,
          'Warframe arcane slot ' + (i + 1), { arcane: true, extra });
      };
    }
    // The Warframe's Archon shards that act on this weapon: five slots, as on the Warframe, with the shards that do
    // something for this kind of weapon to pick from.
    const shardFits = PantheonWeapon.shardsFor(w);
    if (!Array.isArray(forge.shards) || forge.shards.length !== 5) forge.shards = Array.from({ length: 5 }, (_, i) => (forge.shards || [])[i] || null);
    for (let i = 0; i < 5; i++) editors['shard' + i] = () => {
      const cur = forge.shards[i], at = cur ? shardFits.findIndex(x => x.colour === cur.colour && x.stat === cur.stat) : -1;
      const sel = el('select', { class: 'field', 'aria-label': 'Archon shard ' + (i + 1) }, el('option', { value: '' }, '\u2014 empty \u2014'),
        ...shardFits.map((x, k) => el('option', { value: String(k) }, x.colour + ': ' + PantheonBlocks.shardGives({ colour: x.colour, stat: x.stat, tauforged: !!(cur && cur.tauforged) }).words + (x.sum || x.rule ? '' : ' (' + (x.note || 'not counted yet') + ')'))),
        cur && at < 0 ? el('option', { value: 'kept' }, cur.colour + ': ' + cur.stat + ' (does nothing for this weapon)') : null);
      sel.value = cur ? (at < 0 ? 'kept' : String(at)) : '';
      sel.addEventListener('change', () => { if (sel.value === 'kept') return; const x = shardFits[Number(sel.value)]; forge.shards[i] = sel.value !== '' && x ? { colour: x.colour, stat: x.stat, tauforged: !!(cur && cur.tauforged) } : null; drawSlots(); recompute(); });
      const tau = el('input', { type: 'checkbox', 'aria-label': 'Archon shard ' + (i + 1) + ' is tauforged' });
      tau.checked = !!(cur && cur.tauforged); tau.disabled = !cur;
      tau.addEventListener('change', () => { if (forge.shards[i]) { forge.shards[i].tauforged = tau.checked; drawSlots(); recompute(); } });
      return el('div', { class: 'bench-card' + (cur ? '' : ' bench-empty') }, el('div', { class: 'bench-top' }, el('span', { class: 'dim bench-label' }, 'Archon shard ' + (i + 1) + ' (on your Warframe)')), sel,
        el('label', { class: 'dim' }, tau, ' Tauforged (half as much again)'),
        el('p', { class: 'dim' }, 'Only the shards that act on this kind of weapon are listed. A Warframe has five shard slots in all, so every one used here is one less for the Warframe itself.'));
    };
    // Incarnon evolutions: one slot per tier with a choice, under the mods (where a Warframe has its Archon shards).
    const tiers = forgePerkTiers(w), picked = forgeChosenPerks(w, forge.perks);
    // Each evolution's own icon, fetched from the wiki where it is hosted: only on a weapon of yours whose Incarnon is installed.
    const evoIcons = forgeIncarnonOn(owned), iconOf = name => (evoIcons ? forgeEvoIcon(w, name) : null);
    const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
    tiers.forEach((choices, i) => {
      const tierNo = choices[0] ? choices[0].tier : i + 2;
      editors['evo' + i] = () => {
        const choose = id => { forge.perks = tiers.map((_, k) => (k === i ? id : (forge.perks || [])[k] || null)); drawSlots(); recompute(); };
        const cur = picked[i];
        return el('div', { class: 'evo-choices', role: 'group', 'aria-label': 'Evolution ' + ROMAN[tierNo - 1] },
          ...choices.map(c => el('button', { class: 'evo-choice', type: 'button', 'aria-pressed': String(!!cur && cur.id === c.id), 'aria-label': c.name, onclick: () => choose(c.id) },
            iconOf(c.name) ? forgeEvoMark(ROMAN[tierNo - 1], iconOf(c.name)) : null, el('span', { class: 'evo-choice-text' }, el('b', {}, c.name), ...forgeEvoLines(w, c.name).map(l => el('span', { class: 'evo-says' }, l)),
              el('span', {}, PantheonIncarnon.perkText(c) ? 'Pantheon counts: ' + PantheonIncarnon.perkText(c) + '.' : 'Pantheon counts nothing of this in its numbers.')))),
          el('button', { class: 'evo-choice', type: 'button', 'aria-pressed': String(!cur), 'aria-label': 'No evolution', onclick: () => choose(null) }, el('b', {}, 'None'), el('span', {}, 'Leave this evolution out.')),
          el('p', { class: 'dim' }, 'Counted in the stats and the damage: what is always on, for the normal attack and the Incarnon form each by its own side. A part that needs a condition, or is worked out during a fight, is counted by Omoikane\u2019s build planner, not here.'));
      };
    });
    const evoOn = forgeUses('evo');
    const evoRow = !tiers.length ? null : !evoOn ? el('div', { class: 'evo-row', role: 'group', 'aria-label': 'Incarnon evolutions' }, el('div', { class: 'evo-title' }, sectionHead('evo', 'Incarnon evolutions')))
      : el('div', { class: 'evo-row', role: 'group', 'aria-label': 'Incarnon evolutions' },
      el('div', { class: 'evo-title' }, sectionHead('evo', 'Incarnon evolutions')),
      el('div', { class: 'evo-slots' },
        // Evolution I is the Incarnon form itself: there is nothing to choose, its card says what it is.
        infoTip(el('div', { class: 'evo-slot evo-fixed', 'data-evo': 'form', role: 'img', 'aria-label': 'Evolution I: Incarnon form' },
          forgeEvoMark('I', iconOf('Incarnon Form')), el('span', { class: 'evo-name' }, 'Incarnon Form'), el('span', { class: 'evo-tier' }, 'Evolution I')),
          () => evolutionInfo({ tier: 1, lines: forgeEvoLines(w, 'Incarnon Form'), weapon: w.name, melee, form: melee ? PantheonIncarnon.meleeFormOf(w.name) : null, hasFormStats: !!(typeof plannerIncarnonMode === 'function' && plannerIncarnonMode(w)) })),
        ...tiers.map((choices, i) => {
          const tierNo = choices[0] ? choices[0].tier : i + 2, cur = picked[i];
          return infoTip(el('button', { class: 'evo-slot' + (cur ? '' : ' evo-none') + (forgeSlotOpen === 'evo' + i ? ' evo-open' : ''), type: 'button', 'data-evo': String(i), 'aria-label': 'Evolution ' + ROMAN[tierNo - 1] + ': ' + (cur ? cur.name : 'not chosen'),
            onclick: () => { infoCard.hide(); forgeSlotOpen = 'evo' + i; drawSlots(); } },
            forgeEvoMark(ROMAN[tierNo - 1], cur ? iconOf(cur.name) : null), el('span', { class: 'evo-name' }, cur ? cur.name : 'Not chosen'), el('span', { class: 'evo-tier' }, 'Evolution ' + ROMAN[tierNo - 1])),
            () => evolutionInfo({ tier: tierNo, perk: cur, lines: cur ? forgeEvoLines(w, cur.name) : [] }));
        })));
    const slotName = key => { const x = more.find(s => s.key === key), e = /^evo(\d+)$/.exec(key); return x ? x.label : /^shard/.test(key) ? 'Archon shard ' + (Number(key.slice(5)) + 1) : e ? 'Evolution ' + ROMAN[(tiers[Number(e[1])][0] || { tier: Number(e[1]) + 2 }).tier - 1] : PantheonBlocks.slotLabel(key); };
    if (!evoOn) for (const k of Object.keys(editors)) if (/^evo\d+$/.test(k)) delete editors[k];
    if (!forgeUses('shards')) for (let i = 0; i < 5; i++) delete editors['shard' + i];
    if (!editors[forgeSlotOpen]) forgeSlotOpen = null;
    // A slot as the build grid takes it: the mod with its rank and the slot's polarity. A Riven wears its own polarity
    // and the name of the weapon; its stats are set in its own panel below.
    const gridSlot = (s, pol, byId) => {
      if (!s) return pol ? { polarity: pol } : null;
      if (s.riven) return { mod: Object.assign({}, rivenType, { polarity: (forge.riven && forge.riven.polarity) || '', baseDrain: rivenType && typeof rivenType.baseDrain === 'number' ? rivenType.baseDrain : 10 }),
        rank: forge.riven ? forge.riven.rank : 0, polarity: pol, name: w.name + ' Riven', text: ['Its stats are set below.'] };
      const m = byId.get(s.id);
      return m ? { mod: m, rank: s.rank, polarity: pol } : (pol ? { polarity: pol } : null);
    };
    const arcaneItem = forge.arcane && idx.arcaneById.get(forge.arcane.id), arcane2Item = forge.arcane2 && idx.arcaneById.get(forge.arcane2.id);
    // What each fitted item needs, against this weapon's own damage and (when it is known) the loadout's Warframe.
    const warnings = forgeNeedsAudit(idx, w, frameOn).warnings;
    const grid = buildGrid({ kind: melee ? 'melee' : archmelee ? 'plain' : 'gun', selected: forgeSlotOpen, width: 140, sets: idx.modSets, setPieces: forge.conditions.setPieces, warnings,   // 140: the mods and the column beside them fit the bench
      stance: melee ? gridSlot(forge.stance, forge.polarities.stance, idx.stanceById) : null,
      noExilus: archgun || archmelee,
      exilus: archgun || archmelee ? null : gridSlot(forge.exilus, forge.polarities.exilus, idx.modById),
      mods: Array.from({ length: FORGE_SLOTS }, (_, i) => gridSlot(forge.mods[i], forge.polarities.mods[i], idx.modById)),
      arcanes: [arcaneItem ? { arcane: arcaneItem, rank: forge.arcane.rank } : null, arcane2Item ? { arcane: arcane2Item, rank: forge.arcane2.rank } : null].slice(0, arcSlots),
      labels: archgun ? { arcane0: 'Primary', arcane1: 'Secondary' } : null,
      more: { label: 'From your Warframe', head: sectionHead('frame', 'From your Warframe', jade), slots: more }, under: evoRow,
      shards: shardFits.length && forgeUses('shards') ? forge.shards : [], shardsHead: shardFits.length ? sectionHead('shards', 'Archon shards from your Warframe') : null,
      onSlot: key => { forgeSlotOpen = key; drawSlots(); },
      // Drag and drop (redesign, s57): mods move between the eight slots and the Exilus slot, and come from the tray.
      canDrag: key => /^(mod\d+|exilus)$/.test(key) && (key !== 'exilus' || !(archgun || archmelee)), canDrop: key => /^(mod\d+|exilus)$/.test(key) && (key !== 'exilus' || !(archgun || archmelee)),
      accepts: (key, what) => { const r = forgeSlotRule(exilusFits, fits, topRank), v = what.slot != null ? r.get(what.slot) : what.item != null ? r.make(what.item) : null; return !!v && r.fits(key, v); },
      onDrop: (to, what) => { if (forgeDropMod(to, what, exilusFits, fits, topRank)) { drawSlots(); recompute(); } },
      // The polarity and name under a slot change that slot's polarity.
      onPolarity: (key, p) => {
        const n = /^mod(\d+)$/.exec(key);
        if (n) forge.polarities.mods[Number(n[1])] = p; else if (key === 'exilus' || key === 'stance') forge.polarities[key] = p;
        drawSlots(); recompute();
      } });
    // Your equipped configs of this weapon, as tabs (read from your account file; nothing is sent anywhere).
    const builds = (owned && owned.builds) || [];
    const tabs = el('div', { class: 'bench-tabs', role: 'group', 'aria-label': 'Your equipped configs of this weapon' },
      ...(builds.length ? builds.map(cfg => el('button', { class: 'bench-tab', type: 'button', 'aria-pressed': String(forge.configTab === cfg.config),
        'aria-description': 'Open the build you have on config ' + CONFIG_LETTERS[cfg.config] + ' in the game (' + cfg.mods.filter(Boolean).length + ' mods).', onclick: () => {
          const notes = forgeFromEquipped(idx, w, owned, cfg);
          redrawForge();
          if (notes.length) setTimeout(() => { const m = document.getElementById('forgeLoadMsg'); if (m) m.textContent = 'Left out: ' + notes.join('; ') + '.'; }, 0);
        } }, (cfg.name || 'Config ' + CONFIG_LETTERS[cfg.config]).toUpperCase()))
        : [el('span', { class: 'dim' }, owned ? 'No configs of yours to open for this weapon.' : account ? 'Not in your arsenal: no configs of yours to open.' : 'Load your account in Inventory to open your own configs here.')]));
    // The title says what is fitted to your copy of the weapon: Forma by kind, the Exilus and arcane adapters, the lens.
    const kindOf = melee ? 'melee' : w.productCategory === 'Pistols' ? 'secondary' : 'primary';
    const title = el('div', { class: 'bench-title' }, el('span', { class: 'bench-name' }, 'UPGRADES / ' + w.name.toUpperCase(), el('span', { class: 'bench-rank-tag', title: owned ? 'Its rank, from your arsenal.' : 'Not yours: taken at rank 30.' }, '[' + (owned ? owned.rank : 30) + ']')), clearSelection('heph-weapon'), owned ? fittingsStrip(owned, kindOf, { incarnon: forgeIncarnonAdapter(w) }) : null,
      // Far right: name, describe and save this build (the box opens under this line).
      el('button', { class: 'btn btn-secondary bench-save-btn', id: 'forgeSaveBtn', type: 'button', 'aria-expanded': String(forgeSaveOpen), 'aria-description': 'Name this build, describe it and save it. Saved builds are on the "Saved builds" tab.',
        onclick: () => { forgeSaveOpen = !forgeSaveOpen; drawSlots(); if (forgeSaveOpen) nameBox.focus(); } }, forge.buildId ? 'Saved build: rename, describe' : 'Save build: name, describe'));
    // Your configs are centred over the mod grid, and stay there however many there are.
    const center = el('div', { class: 'bench-center' }, tabs, benchCap, forgeTraitBox(w), grid);
    // The slot that is open is configured in an overlay: its card at full size and its pickers. It closes on Done, on
    // a click beside it or on Escape. (Only while this page is the one shown.)
    if (forgeSlotOpen && typeof current !== 'undefined' && current === 'hephaestus') slotOverlay.show(slotOverlayContent(slotName(forgeSlotOpen) + ' · ' + w.name, /^evo/.test(forgeSlotOpen) ? null : grid.openCard(forgeSlotOpen, 190), editors[forgeSlotOpen]()), () => { forgeSlotOpen = null; drawSlots(); });
    else { forgeSlotOpen = null; slotOverlay.close(); }
    const bench = el('div', { class: 'bench' }, ...[title, forgeSaveOpen ? saveForm : null, el('div', { class: 'bench-body' }, benchStats, center)].filter(Boolean));
    const ownMods = (forgeOwnSlots(w).mods || []).map(p => C.polarityName(p)).filter(Boolean);
    // Plain pages (s37): one line a player needs, the rest under "How the upgrade screen works".
    const plain = 'Elements combine in slot order: slot 1 first, then the Exilus. '
      + (ownMods.length ? 'This weapon comes with ' + ownMods.join(', ') + ' polarity, placed under the mods it fits: click the name under a slot to change its polarity if your slots differ. ' : '')
      + (builds.length ? 'Open one of your configs above to fill in your Forma polarities.' : '');
    const how = forgeDetails('upgrades', 'How the upgrade screen works',
      el('p', { class: 'dim' }, 'Elements combine in slot order (1 first, then Exilus), then the weapon\'s own element. Exilus lists the mods the game marks as Exilus mods; any of them also fits a normal slot.'),
      el('p', { class: 'dim' }, 'Slot polarities: the slots your Forma changed are filled in from your account when you open one of your configs; the Exilus and stance slots start with the weapon\'s own polarity. '
        + (ownMods.length ? 'This weapon\'s mod slots come with ' + ownMods.join(', ') + ' (from the wiki). Which slots is not recorded anywhere, so Pantheon puts each on a slot your Forma did not change, under a mod of that polarity where there is one (where you would put it in the game), else on an empty slot. Your account lists only the slots Forma changed, so a Forma put on one of the weapon\'s own polarised slots can leave one polarity too many here: change it by clicking the name under that slot.' : 'This weapon\'s mod slots come without a polarity of their own (wiki).')),
      el('p', { class: 'dim' }, 'Capacity is worked out as the game does: a mod of the slot\'s polarity drains half, another polarity a quarter more. ' + (owned ? 'Rank and Catalyst come from your arsenal.' : 'A weapon you don\'t have is taken at rank 30 with a Catalyst.')));
    // Slot polarities: where they came from, and remembering a correction (the build planner uses it too).
    const saved = savedSlotPolarities(w.uniqueName);
    const same = saved && saved.mods.join() === forge.polarities.mods.slice(0, FORGE_SLOTS).map(p => p || '').join() && (saved.exilus || '') === (forge.polarities.exilus || '') && (saved.stance || '') === (forge.polarities.stance || '');
    const polMsg = el('span', { class: 'dim', role: 'status' });
    const remember = el('button', { class: 'btn btn-secondary', type: 'button', 'aria-description': 'Keep these slot polarities for ' + w.name + ' in this browser. Hephaestus starts from them, and the build planner counts capacity and Forma with them.', onclick: () => {
      if (!saveSlotPolarities(w.uniqueName, forge.polarities)) { polMsg.textContent = 'Could not save (this browser keeps no site data).'; return; }
      forge.polaritiesFrom = 'saved'; drawSlots();
    } }, saved ? 'Remember these instead' : 'Remember these slot polarities');
    const forget = el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => {
      saveSlotPolarities(w.uniqueName, null); forge.polarities = forgePlaceOwn(idx, w, rivenType); drawSlots(); recompute();
    } }, 'Forget my correction');
    const fromText = saved ? (same ? 'Slot polarities: your correction for ' + w.name + ' (saved in this browser).' : 'Slot polarities: changed from your saved correction for ' + w.name + '.')
      : forge.polaritiesFrom === 'account' ? 'Slot polarities: your Forma from your account' + (ownMods.length ? ', and the weapon\'s own placed by guess' : '') + '.'
      : ownMods.length ? 'Slot polarities: the weapon\'s own, placed by guess.' : 'Slot polarities: this weapon has none of its own.';
    const polRow = el('div', { class: 'row-actions' }, el('span', {}, fromText + ' If they differ from the game, click the name under a slot to set its polarity, then remember them; the build planner uses them too. '),
      ...(saved && same ? [] : [remember]), ...(saved ? [forget] : []), polMsg);
    forgeShowShares(grid);
    // The mod tray (redesign, s57): every mod that fits and is not fitted yet, to drag onto a slot or click into the
    // first empty one. Dropping a slot's card on the tray takes the mod off. Typing filters it without a redraw.
    const tray = forgeTray(fits, exilusFits, topRank);
    slotsWrap.replaceChildren(...[bench, tray, needsList(warnings, slotName), el('p', { class: 'dim' }, plain), polRow, how, drawSets(w), drawRiven(w, rivenType), forgeIncarnonCostBox(w, drawSlots)].filter(Boolean));
  }

  // Drag and drop (redesign, s57), by the shared rule (PantheonBlocks.dropIntoSlots): two slots swap their mods (a
  // slot's polarity stays with the slot); a mod from the tray goes in, taken off any other slot it was in; the Exilus
  // slot takes only Exilus mods (a Riven never). Returns whether anything changed.
  function forgeSlotRule(exilusFits, fits, topRank) {
    const keys = ['exilus'].concat(forge.mods.map((_, i) => 'mod' + i));
    const exilusIds = new Set(exilusFits.map(m => m.uniqueName)), fitIds = new Set(fits.map(m => m.uniqueName));
    return { keys,
      get: k => (k === 'exilus' ? forge.exilus : forge.mods[Number(k.slice(3))]),
      set: (k, v) => { if (k === 'exilus') forge.exilus = v; else forge.mods[Number(k.slice(3))] = v; },
      fits: (k, s) => k !== 'exilus' || (!s.riven && exilusIds.has(s.id)),
      make: id => { const m = fitIds.has(id) && idx.modById.get(id); return m ? { id: m.uniqueName, rank: topRank(m) } : null; } };
  }
  function forgeDropMod(to, what, exilusFits, fits, topRank) {
    const changed = PantheonBlocks.dropIntoSlots(to, what, forgeSlotRule(exilusFits, fits, topRank));
    if (changed) { forgeSlotOpen = null; if (!forge.mods.some(s => s && s.riven)) forge.riven = null; }
    return changed;
  }
  function forgeTray(fits, exilusFits, topRank) {
    const nameOf = m => (/Beginner/.test(m.uniqueName) && !/^Flawed /.test(m.name) ? 'Flawed ' + m.name : m.name);
    const again = () => { drawSlots(); recompute(); };
    return modTray({ label: 'Mods', items: fits.map(m => ({ id: m.uniqueName, name: nameOf(m), item: m, rank: topRank(m) })),
      taken: new Set(forge.mods.concat([forge.exilus]).filter(x => x && !x.riven).map(x => x.id)),
      query: { get: () => forgeTrayQuery, set: v => { forgeTrayQuery = v; } },
      onPick: id => { const free = forge.mods.findIndex(s => !s); if (free >= 0 && forgeDropMod('mod' + free, { item: id }, exilusFits, fits, topRank)) again(); },
      // (s57) The game's REMOVE ALL: the eight mods, the Exilus mod and the stance come off (arcanes stay).
      onRemoveAll: () => { forge.mods = forge.mods.map(() => null); forge.exilus = null; forge.stance = null; forge.riven = null; forgeSlotOpen = null; again(); },
      removable: k => /^(mod\d+|exilus)$/.test(k),
      onRemove: k => { if (forgeDropMod(null, { remove: k }, exilusFits, fits, topRank)) again(); } });
  }
  // What each slot adds to the three main figures, as three thin bars under its card (worked out after the page is
  // drawn: forgeShares). Only for the build the numbers were worked out for.
  function forgeShowShares(grid) {
    if (!grid || !forgeShares || forgeShares.sig !== forgeSig()) return;
    // A full bar is 100% (the figure halves without the slot); more than that stays a full bar, its number says how much.
    const list = forgeShares.list, most = 1;
    const L = PantheonLadder, FIG = [['arsenal', 'A', 'Arsenal damage'], ['target', 'T', 'Damage on ' + forge.target.name], ['ramp', 'R', 'Ramped damage on ' + forge.target.name]];
    for (const s of list) {
      const node = grid.querySelector('[data-slot="' + s.key + '"]');
      if (!node || node.querySelector('.slot-shares')) continue;
      const rows = FIG.filter(([k]) => s[k] != null).map(([k, letter, name]) => el('div', { class: 'slot-share' + (s[k] < -0.0005 ? ' slot-share-neg' : ''), 'data-figure': k, title: name + ' without ' + s.name + ': ' + L.shareText(-s[k]) },
        el('span', {}, letter), el('div', { class: 'meter' }, el('i', { style: 'width:' + (Math.min(1, Math.abs(s[k]) / most) * 100).toFixed(1) + '%' })), el('b', {}, L.shareText(s[k]))));
      node.append(el('div', { class: 'slot-shares', role: 'img', 'aria-label': 'What ' + s.name + ' adds: ' + FIG.filter(([k]) => s[k] != null).map(([k, , name]) => name + ' ' + L.shareText(s[k])).join(', ') }, ...rows));
    }
    if (list.length && !grid.querySelector('.shares-key')) grid.append(el('div', { class: 'shares-key' },
      ...FIG.slice(0, forgeShares.withTarget ? 3 : 1).map(([, letter, name]) => el('span', {}, el('b', {}, letter), name)), el('span', {}, 'Bars: what each slot adds (the figure without it is that much lower)')));
  }

  // Mod sets: the sets with pieces on this weapon, plus the weapon-relevant ones whose pieces sit on other gear
  // (Vigilante for primaries; Gladiator and Nira's for melee). You say how many pieces your other gear carries.
  function drawSets(w) {
    const here = {};
    [...forge.mods, forge.exilus].forEach(s => { const m = s && !s.riven && idx.modById.get(s.id); if (m && m.modSet) here[m.modSet] = (here[m.modSet] || 0) + 1; });
    const relevant = idx.modSets.filter(st => here[st.uniqueName] ||
      (w.productCategory === 'LongGuns' && /Primary Weapons/.test(st.stats[0] || '')) ||
      (w.productCategory === 'Melee' && /Melee Critical Chance per Combo|Slam Attacks/.test(st.stats[0] || '')));
    const frameRow = drawFramePicker(w);
    if (!relevant.length) return frameRow;
    const setName = st => { const mates = idx.mods.filter(m => m.modSet === st.uniqueName).map(m => m.name); return (mates.length ? mates[0].split(' ')[0].replace(/'s$/, '\'s') : st.uniqueName.split('/').pop()) + ' set'; };
    const rowsOut = relevant.map(st => {
      const n = here[st.uniqueName] || 0, of = Number(st.numUpgradesInSet) || 6;
      const other = el('input', { class: 'field field-small', type: 'number', min: '0', max: String(Math.max(0, of - n)), 'aria-label': setName(st) + ' pieces on other gear', value: String((forge.conditions.setPieces || {})[st.uniqueName] || 0) });
      other.addEventListener('change', () => {
        const v = Math.max(0, Math.min(of - n, Number(other.value) || 0));
        forge.conditions.setPieces = Object.assign({}, forge.conditions.setPieces, { [st.uniqueName]: v });
        if (!v) delete forge.conditions.setPieces[st.uniqueName];
        drawSlots(); recompute();
      });
      const total = Math.min(of, n + (Number((forge.conditions.setPieces || {})[st.uniqueName]) || 0));
      const text = total ? String(st.stats[total - 1] || '') : 'no pieces';
      return el('div', { class: 'forge-slot' }, el('span', { class: 'dim' }, ''), el('span', {}, setName(st) + ': ' + n + ' here'),
        el('span', { class: 'row-actions' }, el('span', { class: 'dim' }, '+ on other gear'), other), el('span', { class: 'dim forge-modtext' }, total + ' of ' + of + ': ' + text.replace(/<[^>]+>/g, '')));
    });
    return el('div', { class: 'section' }, el('h3', {}, 'Set bonuses'), frameRow, ...rowsOut,
      el('p', { class: 'dim' }, 'Set bonuses count every equipped piece. Pick one of your Warframe configs above to count its pieces, or type how many you wear on other gear.'));
  }

  // Your Warframe configs: fill the set pieces on other gear and the Warframe arcane slots from one of them.
  function drawFramePicker(w) {
    const frames = account ? account.arsenal.filter(a => a.source === 'Suits' && a.builds && a.builds.length) : [];
    // Taken by itself from the loadout this weapon is in: say so, and offer the other loadouts that hold it.
    const from = forge.frameFrom, fromRow = !from ? null : el('p', { class: 'dim', id: 'forgeLoadoutMsg', role: 'status' },
      'From your loadout \u201c' + from.preset + '\u201d: ' + from.frame + (from.config ? ', config ' + from.config + (from.emptyConfig ? ' (no mods on it)' : '') : '') + ' \u2014 ' + forgeFrameGotText(from.got) + '. ',
      from.choices.length > 1 ? (() => {
        const sel = el('select', { class: 'field', 'aria-label': 'Which loadout\u2019s Warframe to take' }, ...from.choices.map(c => el('option', { value: c.id }, c.name)));
        sel.value = from.presetId;
        sel.addEventListener('change', () => { forgeFromLoadout(idx, w, account && forgeOwnedFor(w), forge.configTab, sel.value); redrawForge(); });
        return el('label', {}, 'This weapon is in ' + from.choices.length + ' loadouts: ', sel);
      })() : null);
    if (!frames.length) return fromRow || el('span');
    // Only configs that change this weapon: a set piece of a weapon-relevant set, or an arcane that buffs it.
    const shardFits0 = PantheonWeapon.shardsFor(w);
    const useful = (cfg, f) => cfg.arcanes.some(a => PantheonWeapon.frameArcaneFits(idx.arcaneById.get(a.type), w)) || [cfg.aura].concat(cfg.extra || []).some(s => { const a = s && idx.auraById.get(s.type); return !!a && PantheonWeapon.auraFits(a, w); }) ||
      (f.shards || []).some(x => x && shardFits0.some(y => y.colour === x.colour && y.stat === x.stat)) ||
      cfg.mods.concat([cfg.exilus, cfg.aura]).some(m => { const d = m && idx.modById.get(m.type); return d && d.modSet && idx.modSets.some(st => st.uniqueName === d.modSet && /Primary Weapons|Melee Critical Chance per Combo|Slam Attacks/.test(st.stats[0] || '')); });
    const options = [];
    frames.forEach((f, fi) => f.builds.forEach((cfg, ci) => { if (useful(cfg, f)) options.push(el('option', { value: fi + ':' + ci }, f.name + ' · config ' + CONFIG_LETTERS[cfg.config])); }));
    if (!options.length) return el('div', {}, fromRow, el('p', { class: 'dim' }, 'None of your Warframes has set pieces, an aura, arcanes or Archon shards that change this weapon.'));
    const pick = el('select', { class: 'field', 'aria-label': 'Take set pieces, aura, arcanes and Archon shards from' }, el('option', { value: '' }, from ? 'Take them from another Warframe of yours…' : 'Take set pieces, aura, arcanes and shards from your Warframe…'), ...options);
    const msg = el('span', { class: 'dim', role: 'status' });
    pick.addEventListener('change', () => {
      if (!pick.value) return;
      const [fi, ci] = pick.value.split(':').map(Number);
      const got = forgeFromFrame(idx, w, frames[fi].builds[ci], frames[fi]);
      forge.frameFrom = null;   // your own pick now, not the loadout's
      drawSlots(); recompute();
      const note = document.getElementById('forgeFrameMsg');
      if (note) note.textContent = frames[fi].name + ': ' + forgeFrameGotText(got) + '.';
    });
    msg.id = 'forgeFrameMsg';
    return el('div', {}, fromRow, el('div', { class: 'row-actions' }, pick, msg));
  }

  // Riven: pick one of yours (values from its rolls) or type the numbers from its card.
  function drawRiven(w, rivenType) {
    if (!rivenType || !forge.riven || !forge.mods.some(s => s && s.riven)) return el('span');
    const entries = rivenType.upgradeEntries.filter(e => e.upgradeValues && e.upgradeValues[0] && e.upgradeValues[0].locTag);
    const byTag = new Map(entries.map(e => [e.tag, e]));
    const box = el('div', { class: 'section forge-riven' });
    const owned = forgeOwnedRivens(w);
    const rank = el('select', { class: 'field field-small', 'aria-label': 'Riven rank' }, ...Array.from({ length: 9 }, (_, r) => el('option', { value: String(r) }, 'Rank ' + r)));
    rank.value = String(forge.riven.rank);
    rank.addEventListener('change', () => {
      // Every stat scales with (rank + 1), so typed values scale too; values from your riven are worked out again from its rolls.
      const from = forge.riven.rank, to = Number(rank.value);
      const buffs = forge.riven.stats.filter(s => !s.curse).length, curses = forge.riven.stats.filter(s => s.curse).length;
      forge.riven.stats.forEach(s => {
        const e = byTag.get(s.tag);
        const v = s.roll != null && e ? PantheonRiven.statValue(e.upgradeValues[0].value, to, buffs, curses, s.curse, s.roll) : null;
        s.value = v != null ? v : s.value * (to + 1) / (from + 1);
      });
      forge.riven.rank = to; drawSlots(); recompute();
    });
    const parts = [el('h3', {}, 'Riven'), el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Rank'), rank)];
    // (s52) A companion weapon's riven: the game data has no stat list of its own for it, so it is read with the list of
    // the kind of weapon it is (a rifle's, a pistol's, a shotgun's, a melee weapon's).
    if (w.productCategory === 'SentinelWeapons') parts.push(el('p', { class: 'dim' }, 'A companion weapon\'s riven is read with the stat list of the kind of weapon it is (' + String(rivenType.name || 'riven').replace(/ Riven Mod$/, '').toLowerCase() + '). The game data has no list of its own for companion weapons, so check the numbers against the riven in the game.'));
    if (owned.length) {
      const pick = el('select', { class: 'field', 'aria-label': 'Your rivens' }, el('option', { value: '' }, 'Fill from one of your rivens (' + owned.length + ')…'),
        ...owned.map((r, i) => el('option', { value: String(i) }, r.weapon + ' riven: ' + r.buffs.concat(r.curses).map(b => { const e = byTag.get(b.tag); return e ? PantheonRiven.label(e.upgradeValues[0].locTag) : b.tag; }).join(' / ') + (r.rank != null ? ' (rank ' + r.rank + ')' : ' (unranked)'))));
      pick.addEventListener('change', () => {
        const r = owned[Number(pick.value)];
        if (!r) return;
        forge.riven.stats = PantheonRiven.decode(r, entries, forge.riven.rank); forge.riven.polarity = r.polarity || '';
        drawSlots(); recompute();
      });
      parts[1].append(pick);
    } else {
      parts[1].append(el('span', { class: 'dim' }, account ? 'None of your rivens fits this weapon: type its stats.' : 'Type the stats from the riven card.'));
    }
    const stats = forge.riven.stats;
    const buffs = stats.filter(s => s.tag && !s.curse).length, curses = stats.filter(s => s.tag && s.curse).length;
    for (let i = 0; i < 4; i++) {
      const s = stats[i] || null;
      const statPick = el('select', { class: 'field', 'aria-label': 'Riven stat ' + (i + 1) }, el('option', { value: '' }, '— no stat —'),
        ...entries.map(e => el('option', { value: e.tag }, PantheonRiven.label(e.upgradeValues[0].locTag))));
      statPick.value = s ? s.tag : '';
      const e = s && byTag.get(s.tag);
      const loc = e ? e.upgradeValues[0].locTag : '';
      const kind = e ? PantheonRiven.kindOf(loc) : 'percent';
      const value = el('input', { class: 'field field-small', type: 'number', step: '0.1', 'aria-label': 'Riven stat ' + (i + 1) + ' value', value: s ? String(PantheonRiven.toShown(loc, s.value)) : '' });
      value.disabled = !s;
      const curse = el('input', { type: 'checkbox', 'aria-label': 'Riven stat ' + (i + 1) + ' is negative' }); curse.checked = !!(s && s.curse); curse.disabled = !s;
      let hint = '';
      if (e) {
        const range = PantheonRiven.statRange(e.upgradeValues[0].value, forge.riven.rank, buffs, curses, !!s.curse);
        hint = range ? 'can roll ' + PantheonRiven.display(loc, range[0]) + ' to ' + PantheonRiven.display(loc, range[1]) : 'a riven has 2 or 3 positive stats and at most 1 negative';
        const slack = range ? Math.abs(range[1] - range[0]) * 0.02 : 0;
        if (range && (s.value < range[0] - slack || s.value > range[1] + slack)) hint += ' · this number is outside that range: check the rank, the negative tick or the number';
        if (s.roll != null) hint += ' · from your riven, roll ' + Math.round(s.roll * 100) + '%';
      }
      const write = () => {
        const tag = statPick.value;
        if (!tag) { forge.riven.stats.splice(i, 1); drawSlots(); recompute(); return; }
        const ent = byTag.get(tag), l = ent.upgradeValues[0].locTag;
        const next = { tag, curse: curse.checked, roll: null, value: 0 };
        const list = forge.riven.stats;
        if (s) list[i] = next; else list.push(next);
        const typed = s && s.tag === tag && s.curse === curse.checked && value.value !== '';
        if (typed) next.value = PantheonRiven.fromShown(l, value.value) || 0;
        else {
          // A newly chosen stat (or one switched to negative) starts at the middle of its range (roll 50%) until you type the real number.
          const b = list.filter(x => !x.curse).length, c = list.filter(x => x.curse).length;
          next.value = PantheonRiven.statValue(ent.upgradeValues[0].value, forge.riven.rank, Math.max(2, Math.min(3, b)), Math.min(1, c), curse.checked, 0.5) || 0;
        }
        drawSlots(); recompute();
      };
      statPick.addEventListener('change', write);
      value.addEventListener('change', write);
      curse.addEventListener('change', write);
      parts.push(el('div', { class: 'forge-slot' }, el('span', { class: 'dim' }, String(i + 1)), statPick,
        el('span', { class: 'row-actions' }, value, el('span', { class: 'dim' }, kind === 'faction' ? '×' : kind === 'percent' ? '%' : ''), el('label', { class: 'dim' }, curse, ' negative')),
        el('span', { class: 'dim forge-modtext' }, hint)));
    }
    parts.push(forgeDetails('riven', 'How riven numbers are worked out',
      el('p', { class: 'dim' }, 'Riven values: base × 10 × (rank + 1) × 1.2 × buff/curse factor × 90–110% roll. Disposition was retired on 22 October 2026, so every weapon uses 1.2. Several elements on one riven apply bottom-up.'),
      el('p', { class: 'dim' }, 'A newly picked stat starts at the middle of its range (a 50% roll) until you type the real number. Changing the rank scales the numbers with it.')));
    box.replaceChildren(...parts);
    return box;
  }

  // Conditions the player sets: what Pantheon can't know from the build alone.
  const TAU_HELP = 'Tau statuses that your Warframe, a companion or a squad mate keeps on the enemy, 0 to 10. Each raises your status chance by a tenth of it. The weapon\'s own Tau is counted by itself.';
  const stacks = el('input', { class: 'field field-small', type: 'number', min: '0', max: '5', value: String(forge.conditions.galvanizedStacks), 'aria-label': 'On-kill stacks' });
  const statusTypes = el('input', { class: 'field field-small', type: 'number', min: '0', max: '16', value: String(forge.conditions.statusTypes), 'aria-label': 'Status types on the target' });
  const tauStacks = el('input', { class: 'field field-small', type: 'number', min: '0', max: '10', value: String(forge.conditions.tauStacks || 0), 'aria-label': 'Tau stacks on the enemy' });
  const arcaneStacks = el('input', { class: 'field field-small', type: 'number', min: '0', max: '40', value: String(forge.conditions.arcaneStacks || 0), 'aria-label': 'Arcane stacks active' });
  const comboBox = el('select', { class: 'field field-small', 'aria-label': 'Melee combo multiplier' }, ...Array.from({ length: 13 }, (_, k) => el('option', { value: String(k + 1) }, 'x' + (k + 1) + (k === 0 ? ' (no combo)' : k === 12 ? ' (Venka Prime only)' : ''))));
  comboBox.value = String(forge.conditions.comboMultiplier || 1);
  const tick = (label, key, title) => { const box = el('input', { type: 'checkbox', 'aria-label': label }); box.checked = !!forge.conditions[key]; box.addEventListener('change', () => condUpdate()); return { box, node: el('label', { class: 'dim', title }, box, ' ' + label) }; };
  const aimingTick = tick('Aiming', 'aiming', 'Counts mod effects that need you to be aiming ("when Aiming").');
  const weakTick = tick('Count effects from weak point hits', 'weakPoint', 'Counts mod effects triggered by a weak point hit or headshot (Argon Scope, Galvanized Scope). With on-kill stacks, also the ones a weak point kill builds.');
  const otherTick = tick('Count other triggered effects', 'triggered', 'Counts every other triggered mod effect as up: after a reload, an ability cast, on equip, during a wall latch, while invisible, the first shot of a magazine spread over the magazine.');
  const weakShare = el('input', { class: 'field field-small', type: 'number', min: '0', max: '100', value: String(forge.conditions.weakPointShare || 0), 'aria-label': 'Weak point hits, percent', 'aria-description': 'How many of your hits land on a weak point, in percent. 0 leaves weak points out. Guns only.' });
  const weakMult = el('input', { class: 'field field-small', type: 'number', min: '1', max: '10', step: '0.5', value: String(forge.conditions.weakPointMultiplier || 3), 'aria-label': 'Weak point multiplier', 'aria-description': 'The weak point\'s own multiplier: 3 on a usual humanoid head; some weak points are 1.5 or 1.' });
  const weakHead = el('input', { type: 'checkbox', 'aria-label': 'The weak point is a head' }); weakHead.checked = forge.conditions.weakPointHead !== false;
  const condUpdate = () => { forge.conditions = { galvanizedStacks: Number(stacks.value) || 0, statusTypes: Number(statusTypes.value) || 0, arcaneStacks: Number(arcaneStacks.value) || 0, tauStacks: Math.max(0, Math.min(10, Math.round(Number(tauStacks.value) || 0))), comboMultiplier: Number(comboBox.value) || 1, setPieces: forge.conditions.setPieces || {},
    aiming: aimingTick.box.checked, weakPoint: weakTick.box.checked, triggered: otherTick.box.checked,
    weakPointShare: Math.max(0, Math.min(100, Number(weakShare.value) || 0)), weakPointMultiplier: Math.max(1, Math.min(10, Number(weakMult.value) || 3)), weakPointHead: weakHead.checked }; recompute(); };
  weakShare.addEventListener('change', condUpdate); weakMult.addEventListener('change', condUpdate); weakHead.addEventListener('change', condUpdate);
  tauStacks.addEventListener('change', condUpdate);
  stacks.addEventListener('change', condUpdate); statusTypes.addEventListener('change', condUpdate); arcaneStacks.addEventListener('change', condUpdate); comboBox.addEventListener('change', condUpdate);

  // The Warframe holding the weapon, when its passive is part of the arsenal's numbers.
  const framePick = el('select', { class: 'field field-small', 'aria-label': 'Warframe passive' }, el('option', { value: '' }, 'No Warframe passive'),
    ...Object.entries(PantheonWeapon.FRAME_PASSIVES).map(([k, p]) => el('option', { value: k }, p.label)));
  framePick.value = forge.framePassive || '';
  // A passive that needs something to be true in a mission is counted only when you say how much of it is.
  const frameActive = el('select', { class: 'field field-small', 'aria-label': 'Warframe passive active' });
  const frameAmount = el('input', { class: 'field field-small', type: 'number', min: '0', step: '1', 'aria-label': 'Warframe passive amount' });
  const frameAmountNote = el('span', { class: 'dim' });
  const drawFrameActive = () => {
    const p = PantheonWeapon.FRAME_PASSIVES[forge.framePassive];
    const typedIn = !!p && !p.always && (p.most || 1) > 20; // a large amount is typed, a small one picked
    frameActive.hidden = !p || p.always || typedIn; frameAmount.hidden = !typedIn; frameAmountNote.hidden = !typedIn;
    if (!p || p.always) { forge.framePassiveActive = 0; return; }
    forge.framePassiveActive = Math.max(0, Math.min(p.most || 1, forge.framePassiveActive || 0));
    if (typedIn) { frameAmount.max = String(p.most); frameAmount.value = String(forge.framePassiveActive); frameAmount.setAttribute('aria-description', '0 = not counted'); frameAmountNote.textContent = p.what + ' (0 to ' + p.most + ')'; return; }
    frameActive.replaceChildren(...Array.from({ length: (p.most || 1) + 1 }, (_, n) => el('option', { value: String(n) }, n === 0 ? 'not counted (' + p.what + ')' : (p.most > 1 ? n + ' ' + p.what : 'counted: ' + p.what))));
    frameActive.value = String(forge.framePassiveActive);
  };
  drawFrameActive();
  frameActive.addEventListener('change', () => { forge.framePassiveActive = Number(frameActive.value) || 0; recompute(); });
  frameAmount.addEventListener('change', () => { const p = PantheonWeapon.FRAME_PASSIVES[forge.framePassive]; forge.framePassiveActive = Math.max(0, Math.min((p && p.most) || 0, Math.floor(Number(frameAmount.value) || 0))); frameAmount.value = String(forge.framePassiveActive); recompute(); });
  framePick.addEventListener('change', () => { forge.framePassive = framePick.value; drawFrameActive(); recompute(); });

  // Target.
  const targetBox = el('input', { class: 'field', type: 'search', list: 'forgeEnemies', placeholder: 'Enemy name', 'aria-label': 'Target enemy', value: forge.target.name });
  const enemyList = el('datalist', { id: 'forgeEnemies' });
  const level = el('input', { class: 'field field-small', type: 'number', min: '1', max: '9999', value: String(forge.target.level), 'aria-label': 'Enemy level' });
  const sp = el('input', { type: 'checkbox', 'aria-label': 'Steel Path' }); sp.checked = forge.target.steelPath;
  const strip = el('select', { class: 'field field-small', 'aria-label': 'Armour removed' }, ...[0, 25, 50, 75, 100].map(n => el('option', { value: String(n) }, n + '% armour removed')));
  strip.value = String(forge.target.strip);
  const targetUpdate = () => { forge.target = { name: targetBox.value, level: Number(level.value) || 1, steelPath: sp.checked, strip: Number(strip.value) || 0 }; recompute(); };
  [targetBox, level, sp, strip].forEach(n => n.addEventListener('change', targetUpdate));
  let enemyNames = null, enemyWanted = false;
  const fillEnemies = () => { enemyWanted = true; if (enemyNames && !enemyList.childNodes.length) enemyList.replaceChildren(...enemyNames.map(n => el('option', { value: n }))); };
  targetBox.addEventListener('focus', fillEnemies); targetBox.addEventListener('input', fillEnemies);
  loadWiki().then(w => { enemyNames = Object.keys(w.enemies).sort(); if (enemyWanted) fillEnemies(); recompute(); });

  // Kata calibration (D3): the numbers the arsenal screen should show; type what the game shows to check Pantheon.
  const kataWrap = el('section', { class: 'section' });
  function drawKata(w, build, mode) {
    const rows = forgeKataRows(build, mode);
    const typed = kataTyped[w.uniqueName] = kataTyped[w.uniqueName] || {};
    const unitText = u => u === '%' ? '%' : u === 'x' ? '×' : u === 's' ? 's' : '';
    const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Arsenal screen'), el('th', {}, 'Pantheon expects'), el('th', {}, 'The game shows'), el('th', {}, 'Result')));
    for (const row of rows) {
      const box = el('input', { class: 'field field-small', type: 'number', step: 'any', 'aria-label': row.label + ' shown in game', value: typed[row.key] == null ? '' : String(typed[row.key]) });
      box.addEventListener('change', () => { if (box.value === '') delete typed[row.key]; else typed[row.key] = Number(box.value); drawKata(w, build, mode); });
      const cmp = PantheonWeapon.kataCompare(row.value, typed[row.key]);
      const result = cmp == null ? el('span', { class: 'dim' }, '—')
        : cmp.match ? el('span', {}, '✓ matches') : el('span', {}, '✗ off by ' + (cmp.offPercent > 0 ? '+' : '') + fmt(cmp.offPercent, 1) + '%');
      table.append(el('tr', {}, el('td', {}, row.label), el('td', {}, fmt(row.value, row.unit === 'x' ? 2 : 1) + unitText(row.unit)), el('td', {}, box), el('td', {}, result)));
    }
    const msg = el('span', { class: 'dim', role: 'status', 'data-kata-msg': '' });
    // Total damage and attack speed both a tenth higher in the game, on a melee weapon: Excalibur's passive.
    const tenth = key => { const r = rows.find(x => x.key === key), c = r && PantheonWeapon.kataCompare(r.value, typed[key]); return !!c && !c.match && Math.abs(c.offPercent - 10) < 0.6; };
    const passiveHint = (!forge.framePassive && w.productCategory === 'Melee' && tenth('damage') && tenth('fireRate'))
      ? el('p', { role: 'status' }, 'The game shows 10% more damage and 10% faster attacks: that is what Excalibur\'s passive gives a sword. ',
        el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { forge.framePassive = 'excalibur'; framePick.value = 'excalibur'; drawFrameActive(); recompute(); } }, 'Count Excalibur\'s passive'))
      : el('span', {});
    const saveBtn = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
      const filled = rows.filter(r => typed[r.key] != null);
      if (!filled.length) { msg.textContent = 'Type at least one number from the game first.'; return; }
      try {
        const checkId = newBuildId();
        const src = kataSource[w.uniqueName] || null;
        const ownedNow = account && forgeOwnedFor(w);
        const cfgNow = ownedNow && forge.configTab != null ? (ownedNow.builds || []).find(c => c.config === forge.configTab) : null;
        const configText = forge.configTab == null ? '' : (CONFIG_LETTERS[forge.configTab] + (cfgNow && cfgNow.name ? ' (' + cfgNow.name + ')' : '')).replace(/[^\w .,'()&+/-]/g, ' ').slice(0, 60);
        const frameText = (kataFrame || '').replace(/[^\w .,'()&+/-]/g, ' ').trim().slice(0, 60);
        const savedBuild = Object.assign(forgeToSaved(), { id: checkId, name: (forge.name || w.name).trim().slice(0, 60) || 'check' });
        const fr = forgeFrameRecord(idx, frameText, kataFrameConfig);
        const info = { screen: src ? src.screen : '', item: w.name, category: w.productCategory, className: forgeOwnSlots(w).class || '', attacks: mode ? mode.attacks.length : 1, frame: frameText, config: configText, build: savedBuild,
          frameConfig: fr.frameConfig, frameAura: fr.frameAura, frameArcanes: fr.frameArcanes, frameShards: fr.frameShards };
        await postJson('/api/checks/save', { id: checkId, weapon: w.uniqueName, label: (forge.name || w.name).slice(0, 80), gameBuild: String(catalogueBuild || '').slice(0, 80),
          rows: filled.map(r => ({ key: r.key, expected: Number(r.value.toFixed(4)), typed: typed[r.key] })),
          build: savedBuild, context: { frame: frameText, config: configText, screen: info.screen, snapshot: src ? String(src.snapshot) : '', source: src ? 'picture' : 'typed', mode: forgeMode || 0, reader: String((src && src.reader) || '').replace(/[^\w.+ -]/g, '').slice(0, 40),
            frameConfig: fr.frameConfig, frameAura: fr.frameAura, frameArcanes: fr.frameArcanes, frameShards: fr.frameShards },
          tags: PantheonWeapon.kataTags(info), recipe: PantheonWeapon.kataRecipe(info) });
        await loadForgeChecks(); drawKata(w, build, mode);
      } catch (e) { msg.textContent = 'Not saved: ' + e.message; }
    } }, 'Save this check');
    // Fill the boxes from a labelled Arsenal picture of this weapon (trainer, Snapshots tab).
    const pictures = (forgeArsenal || []).filter(a => PantheonWeapon.kataName(a.item) === PantheonWeapon.kataName(w.name));
    const attackNames = mode && mode.attacks.length > 1 ? mode.attacks.slice(0, 4).map(a => a.name) : null;
    const fromPicture = forgeArsenal === null ? el('p', { class: 'dim' }, 'Looking for Arsenal pictures…')
      : pictures.length ? el('ul', {}, ...pictures.slice(0, 6).map(a => {
        const found = PantheonWeapon.kataFromArsenal(a, rows.map(r => r.key), attackNames), n = Object.keys(found).length;
        const diff = PantheonWeapon.kataModsDiffer(a, (build.mods || []).concat([build.exilus]).filter(m => m && m.mod).map(m => m.mod.name));
        const modsNote = !diff ? '' : diff.same ? (diff.complete ? ' · same mods as this build' : ' · the mods it shows are in this build (a hovered mod covers some)')
          : ' · mods differ' + (diff.onlyPicture.length ? ' (only in the picture: ' + diff.onlyPicture.join(', ') + ')' : '') + (diff.onlyBuild.length ? ' (only in this build: ' + diff.onlyBuild.join(', ') + ')' : '');
        return el('li', {}, formatLocal(a.at) + ' · ' + (a.screen === 'upgrade' ? 'upgrade screen' + (a.config ? ', config ' + a.config : '') : 'Arsenal') + ' · ' + n + ' of ' + rows.length + ' numbers · ' + (a.confirmed ? 'labels marked done' : 'labels not marked done yet') + modsNote + ' ',
          el('button', Object.assign({ class: 'btn btn-quiet', type: 'button', 'aria-label': 'Fill the boxes from the picture taken ' + formatLocal(a.at), onclick: () => {
            Object.assign(typed, found); kataSource[w.uniqueName] = { snapshot: a.id, screen: a.screen || 'arsenal', reader: a.reader || '' }; drawKata(w, build, mode);
            kataWrap.querySelector('[data-kata-msg]').textContent = 'Filled ' + n + ' number' + PantheonFormat.s(n) + ' from the picture. Check them against the game before saving.';
          } }, n ? {} : { disabled: '' }), 'Fill from this picture'));
      }))
      : el('p', { class: 'dim' }, 'No labelled picture of ' + w.name + ' yet. Take one in the trainer\'s Snapshots tab, of this weapon\'s upgrade screen or of the Arsenal with its stats open, then label it.');
    // The Warframe equipped while checking: the arsenal counts its passive, and the picture cannot show it.
    if (kataFrame === null) { const last = (forgeChecks || []).find(c => c.context && c.context.frame); kataFrame = last ? last.context.frame : ''; }
    const frameNames = account ? account.arsenal.filter(a => a.source === 'Suits').map(a => a.name).filter((n, i, all) => all.indexOf(n) === i).sort() : [];
    const frameList = el('datalist', { id: 'kataFrames' }, ...frameNames.map(n => el('option', { value: n })));
    const frameBox = el('input', { class: 'field', type: 'search', list: 'kataFrames', maxlength: '60', placeholder: 'Warframe equipped in the game', 'aria-label': 'Warframe equipped while checking', value: kataFrame || '' });
    frameBox.addEventListener('change', () => {
      kataFrame = frameBox.value.trim(); kataFrameConfig = 0;
      // The passive goes with the Warframe: naming one picks its passive (or none, when it has none Pantheon counts).
      if (kataFrame) { const want = PantheonWeapon.passiveForFrame(kataFrame); if (forge.framePassive !== want) { forge.framePassive = want; framePick.value = want; drawFrameActive(); recompute(); return; } }
      drawKata(w, build, mode);
    });
    const frameRec = forgeFrameRecord(idx, kataFrame, kataFrameConfig);
    const frameCfg = el('select', { class: 'field field-small', 'aria-label': 'Config of the equipped Warframe' }, ...frameRec.configs.map(c => el('option', { value: String(c.config) }, 'Config ' + c.label)));
    frameCfg.hidden = frameRec.configs.length < 1;
    if (frameRec.configs.length) frameCfg.value = String((frameRec.configs.find(c => c.config === kataFrameConfig) || frameRec.configs[0]).config);
    frameCfg.addEventListener('change', () => { kataFrameConfig = Number(frameCfg.value) || 0; drawKata(w, build, mode); });
    const frameNote = el('span', { class: 'dim' }, !kataFrame ? '' : !frameRec.configs.length && !frameRec.frameShards.length ? 'Not in your account: only its name is recorded.'
      : 'Recorded with the check: ' + [frameRec.frameAura ? 'aura ' + frameRec.frameAura : 'no aura', frameRec.frameArcanes.length ? 'arcanes ' + frameRec.frameArcanes.join(' and ') : 'no arcanes', frameRec.frameShards.length ? frameRec.frameShards.length + ' Archon shards' : 'no shards'].join('; ') + '.');
    const frameRow = el('div', { class: 'row-actions' }, el('span', { class: 'dim', 'aria-description': 'Saved with the check, so the same conditions can be set up again. The arsenal counts the equipped Warframe\'s passive. Its config\'s aura and arcanes and its Archon shards are recorded from your account; they are not counted in the numbers.' }, 'Warframe equipped'), frameList, frameBox, frameCfg, frameNote);
    // What the arsenal should show for the Warframe itself with this config (plan 20 step 2a), to check by eye.
    const frameStatsRow = kataFrame && frameRec.frameStats ? el('p', { class: 'dim', title: 'Rank 30. Mods and arcanes from Digital Extremes\' own text, Azure Archon shards and a running utility invigoration added. Bonuses that need something to happen (on kill, when hit) are left out, as in the arsenal.' },
      kataFrame + ' in the arsenal with this config: ' + frameStatsLine(frameRec.frameStats.stats) + '.') : '';
    const rerunBtn = el('button', { class: 'btn btn-secondary', type: 'button', 'aria-description': 'Works out every saved check that kept its build with today\'s calculation and says which numbers changed. Nothing is saved.', onclick: () => {
      const all = forgeRerunChecks(idx);
      const able = all.filter(x => x.result), count = v => able.filter(x => x.result.verdict === v).length;
      const lines = [able.length + ' of ' + all.length + ' saved checks worked out again: ' + count('ok') + ' match as before, ' + count('broken') + ' broken, ' + count('fixed') + ' fixed, ' + count('off') + ' still off.'];
      for (const x of able.filter(y => y.result.verdict !== 'ok')) lines.push(x.check.label + ' (' + formatLocal(x.check.at) + '): ' + x.result.verdict + ' — '
        + x.result.rows.filter(r => r.was !== (r.is === true) || (!r.was && r.is !== true)).map(r => (KATA_LABELS[r.key] || r.key) + ' game ' + fmt(r.typed, 2) + ', then ' + fmt(r.then, 2) + ', now ' + (r.now == null ? 'none' : fmt(r.now, 2))).join('; '));
      const skipped = all.filter(x => !x.result);
      if (skipped.length) lines.push(skipped.length + ' not worked out: ' + skipped.slice(0, 5).map(x => x.check.label + ' (' + x.why + ')').join('; ') + (skipped.length > 5 ? '…' : ''));
      kataRerunResult = lines; drawKata(w, build, mode);
    } }, 'Work out every saved check again');
    const rerunOut = kataRerunResult ? el('ul', { role: 'status' }, ...kataRerunResult.map(l => el('li', {}, l))) : el('span', {});
    // Past checks of this weapon, and a count over all weapons.
    const all = forgeChecks || [];
    const mine = all.filter(c => c.weapon === w.uniqueName);
    const verdict = c => { const off = c.rows.filter(x => !(PantheonWeapon.kataCompare(x.expected, x.typed) || {}).match); return off.length ? off.length + ' off (' + off.map(x => (KATA_LABELS[x.key] || x.key) + ' ' + fmt((x.typed - x.expected) / (x.expected || 1) * 100, 1) + '%').join(', ') + ')' : 'all ' + c.rows.length + ' match'; };
    const offTotal = all.filter(c => c.rows.some(x => !(PantheonWeapon.kataCompare(x.expected, x.typed) || {}).match)).length;
    const past = mine.length ? el('ul', {}, ...mine.slice(0, 10).map(c => el('li', { title: c.recipe ? 'To take it again: ' + c.recipe : '', 'aria-description': c.recipe ? 'To take it again: ' + c.recipe : '' }, formatLocal(c.at) + ' · ' + c.label + ' · ' + verdict(c) + ' ',
      el('span', { class: 'dim' }, (c.tags && c.tags.length ? c.tags.join(', ') : 'no build kept') + ' '),
      el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Delete check from ' + formatLocal(c.at), onclick: async () => { try { await postJson('/api/checks/delete', { id: c.id }); } catch (e) { return; } await loadForgeChecks(); drawKata(w, build, mode); } }, 'Delete'))))
      : el('p', { class: 'dim' }, 'No saved checks for this weapon yet.');
    kataWrap.replaceChildren(el('h2', {}, 'Check against the game (Kata)'),
      el('p', {}, 'Open this weapon in the game\'s arsenal with the same mods and ranks. Type the numbers it shows, and Pantheon says which ones match.'),
      forgeDetails('kata', 'How this check works',
        el('p', { class: 'dim' }, 'The arsenal shows the build with nothing triggered, so Pantheon\'s numbers here leave out on-kill stacks, arcane stacks, Warframe arcanes, combo and set pieces on other gear. A number within the arsenal\'s rounding counts as a match.'),
        el('p', { class: 'dim' }, 'The Warframe you have equipped is saved with the check, so the same conditions can be set up again. The arsenal counts its passive. Its config\'s aura and arcanes and its Archon shards are recorded from your account; they are not counted in the numbers.')),
      el('div', { class: 'table-wrap' }, table), passiveHint, frameRow, frameStatsRow, el('div', { class: 'row-actions' }, saveBtn, msg),
      el('h3', {}, 'From an Arsenal picture'),
      el('p', { class: 'dim' }, 'A screenshot of the Arsenal or the upgrade screen can fill the boxes above. Its mods must be the ones in this build.'),
      forgeDetails('kataPicture', 'How pictures are read',
        el('p', { class: 'dim' }, 'The trainer reads the stat list from a screenshot of the Arsenal or of the weapon\'s upgrade screen, and a picture fills the boxes above with what it read. An upgrade-screen picture shows its mods, so Pantheon says whether they are the same as this build; for an Arsenal picture you have to know.')),
      fromPicture,
      el('h3', {}, 'Saved checks for ' + w.name),
      el('p', { class: 'dim' }, 'Hover a check to see how to take its picture again.'), past,
      el('div', { class: 'row-actions' }, rerunBtn), rerunOut,
      el('p', { class: 'dim' }, all.length ? all.length + ' saved check' + PantheonFormat.s(all.length) + ' in all; ' + offTotal + ' with a number off.' : ''));
    if (forgeChecks === null && forgeMayAsk(forgeChecksFailedAt)) loadForgeChecks().then(() => { if (forgeChecks) drawKata(w, build, mode); });
    if (forgeArsenal === null) loadForgeArsenal().then(() => drawKata(w, build, mode));
  }

  // Hit check (the Simulacrum): every number one hit of this build can show over the chosen enemy, against the
  // numbers the game showed (typed, or from a labelled picture). Unlike Kata it uses the Conditions as they are set.
  const hitWrap = el('section', { class: 'section' });
  // What the kept patch notes changed on this weapon (Huginn N-D), redrawn only when the weapon changes.
  const historyWrap = el('section', { class: 'section' });
  let historyFor = null;
  const drawHistory = w => {
    const id = w ? w.uniqueName : null;
    if (id === historyFor) return;
    historyFor = id;
    if (!w) return;   // (the caller writes the "pick a weapon" line)
    historyWrap.replaceChildren(...(typeof huginnItemHistory === 'function' ? [huginnItemHistory({ id, name: w.name, category: '' })] : []));
  };
  // (plan 62, the owner's "Accept proposal" of 2026-12-18) The enemies the Simulacrum loaded, from the live reader
  // (its simEnemies, with the EE.log setting on), named from the wiki's table: one click makes one the target.
  // Asked again at most every 20 s while the hit check is drawn; nothing when the helper's live reader is off.
  const hitSim = { at: 0, list: null };
  function hitSimulacrum(redraw) {
    if (typeof PantheonSimulacrum === 'undefined' || !wiki || !wiki.enemies) return null;
    if (Date.now() - hitSim.at > 20000) {
      hitSim.at = Date.now();
      api('/api/live').then(d => {
        // (2026-12-26) Looked for beside the answer's "live" before, never in it: the list never showed.
        const loads = PantheonSimulacrum.loadsOf(d);
        const list = loads.length ? PantheonSimulacrum.named(loads, PantheonSimulacrum.enemyIndex(wiki.enemies)) : null;
        if (JSON.stringify(list) !== JSON.stringify(hitSim.list)) { hitSim.list = list; redraw(); }
      }, () => {});
    }
    if (!hitSim.list || !hitSim.list.length) return null;
    return el('div', {},
      el('h3', {}, 'Spawned in the Simulacrum'),
      el('p', { class: 'dim' }, 'The enemies the game loaded in the Simulacrum, from its log. Pick one to check against it.'),
      el('div', { class: 'row-actions' }, ...hitSim.list.map(e => e.known
        ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-pressed': String(forge.target.name === e.key), onclick: () => { targetBox.value = e.key; targetUpdate(); } }, e.name + (e.faction ? ' (' + e.faction + ')' : ''))
        : el('span', { class: 'dim', 'aria-description': e.path }, e.name + ' (not in the wiki\'s enemy table)'))));
  }
  function drawHits(w, r) {
    const enemy = wiki && wiki.enemies && wiki.enemies[forge.target.name];
    const head = el('h2', {}, 'Hit check (Simulacrum)');
    const simPick = hitSimulacrum(() => drawHits(w, r));
    if (!enemy) { hitWrap.replaceChildren(head, ...(simPick ? [simPick] : []), el('p', { class: 'dim' }, 'Pick an enemy and its level under "Target and conditions" on the Mods tab to compare the damage numbers you see on it.')); return; }
    const target = PantheonWeapon.scaleEnemy(enemy, forge.target.level, forge.target.steelPath);
    // One set of rows per attack of the mode (a weapon with several attacks shows a number for each).
    const parts = r.attacks ? r.attacks.map(a => ({ name: a.name, result: a.result })) : [{ name: '', result: r }];
    const rows = [];
    for (const part of parts) {
      for (const row of PantheonWeapon.hitNumbers(part.result, target, wiki.damage, forge.target.strip).rows) {
        rows.push(Object.assign({}, row, { key: (part.name ? part.name + ':' : '') + row.key, label: (part.name ? part.name + ': ' : '') + row.label }));
      }
    }
    const picture = hitPicture[w.uniqueName] || null;
    const typedText = hitTyped[w.uniqueName] || '';
    const numbers = (picture ? picture.numbers.map(n => ({ text: n.text, colour: n.colour })) : []).concat(typedText.split(/[\s;]+/).filter(Boolean).map(s => ({ text: s })));
    const m = PantheonWeapon.matchHits(rows, numbers);
    const total = m.matched.length + m.unmatched.length;

    const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Kind of hit'), el('th', {}, 'Pantheon expects'), el('th', {}, 'How often'), el('th', {}, 'Seen')));
    for (const row of rows) {
      const seen = m.seen[row.key] || 0;
      if (!(row.chance > 0) && !seen) continue; // a tier this build cannot reach is listed only when a number matched it
      table.append(el('tr', {}, el('td', {}, row.label), el('td', {}, fmt(row.value, 1)), el('td', {}, row.chance > 0 ? pct(row.chance) : 'not expected'),
        el('td', {}, seen ? '✓ ' + seen + PantheonFormat.word(seen, ' number', ' numbers') : total ? '—' : '')));
    }
    const box = el('textarea', { class: 'field', rows: '2', 'aria-label': 'Damage numbers the game showed', placeholder: 'Type the numbers you saw, with spaces between: 1,437 2,875 4.3K' });
    box.value = typedText;
    box.addEventListener('change', () => { hitTyped[w.uniqueName] = box.value; drawHits(w, r); });

    // Nearest predicted hit for a number that matched none, so the size of the gap shows.
    const nearest = n => { let best = null; for (const row of rows) { if (!(row.value > 0)) continue; const off = (n.value - row.value) / row.value; if (!best || Math.abs(off) < Math.abs(best.off)) best = { row, off }; } return best; };
    const verdict = !total ? el('p', { class: 'dim' }, 'No numbers yet.')
      : el('p', { role: 'status' }, m.matched.length + ' of ' + total + ' number' + PantheonFormat.s(total) + ' match a hit Pantheon predicts.'
        + (m.unmatched.length ? '' : ' Every number seen is explained.'));
    const misses = m.unmatched.length ? el('ul', {}, ...m.unmatched.slice(0, 20).map(n => { const b = nearest(n);
      return el('li', {}, n.text + (n.colour ? ' (' + n.colour + ')' : '') + ': no predicted hit fits' + (b ? '; the nearest is ' + b.row.label + ' at ' + fmt(b.row.value, 1) + ' (' + (b.off >= 0 ? '+' : '') + fmt(b.off * 100, 1) + '%)' : '') + '.'); })) : null;

    // Numbers from a labelled picture (trainer, Snapshots tab, menu "Simulacrum: hits").
    const pics = forgeHits === null ? el('p', { class: 'dim' }, 'Looking for hit pictures…')
      : forgeHits.length ? el('ul', {}, ...forgeHits.slice(0, 6).map(h => { const mine = h.numbers.filter(n => n.by === 'owner').length;
        return el('li', {}, formatLocal(h.at) + ' · ' + (h.layout || 'hits') + ' · ' + h.numbers.length + ' number' + PantheonFormat.s(h.numbers.length) + (mine ? ' (' + mine + ' typed or corrected by you)' : '')
          + ' · ' + (h.confirmed ? 'labels marked done' : 'labels not marked done yet') + (picture && picture.id === h.id ? ' · in use ' : ' '),
          el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Use the numbers of the picture taken ' + formatLocal(h.at), onclick: () => { hitPicture[w.uniqueName] = h; drawHits(w, r); } }, 'Use these numbers')); }))
      : el('p', { class: 'dim' }, 'No hit picture yet. In the trainer\'s Snapshots tab pick the menu "Simulacrum: hits", take a picture while the damage numbers are on screen, and correct the numbers it read.');
    const clear = picture ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { delete hitPicture[w.uniqueName]; drawHits(w, r); } }, 'Stop using the picture') : null;

    hitWrap.replaceChildren(head,
      el('p', {}, 'Test the build in the Simulacrum and type the damage numbers you see. Pantheon says which hits it expected.'),
      ...(simPick ? [simPick] : []),
      el('ol', {},
        // (s54) The level to spawn at is the target's own; the Simulacrum's limit is said when it is in the way.
        (() => {
          const spawn = PantheonWeapon.simulacrumSpawn(forge.target.level, forge.target.steelPath, account && account.summary ? account.summary.mr : 0);
          return el('li', {}, 'Spawn ' + forge.target.name + ' at level ' + spawn.level + '.'
            + (forge.target.steelPath ? ' The Simulacrum\'s own Steel Path switch may stay off for this check: a hit\'s number depends on the enemy\'s level, not on its extra health.' : '')
            + (!spawn.over && spawn.cap != null && spawn.level > spawn.cap ? ' The usual Simulacrum stops at about level ' + spawn.cap + ' at your Mastery Rank; some rooms go 25 higher, which is enough here.' : '')
            + (spawn.over ?' The Simulacrum will not go that high at your Mastery Rank (its limit is about level ' + spawn.cap + ', 25 more in some rooms): untick Steel Path above, or set a lower level, and check at that.' : ''));
        })(),
        el('li', {}, 'Set the game\'s damage numbers to full numbers.'),
        el('li', {}, 'Set the conditions above to what you will do (aiming, stacks, weak point hits).'),
        el('li', {}, 'Hit one enemy and type the numbers below.')),
      forgeDetails('hits', 'How this check works',
        el('p', { class: 'dim' }, 'It checks what the arsenal cannot show: critical hits, weak points, armour, triggered effects. Unlike the arsenal check it uses the conditions as they are set.'),
        el('p', { class: 'dim' }, 'Each projectile shows its own number, so multishot is not in them. Statuses over time show numbers too; those are not predicted here.')),
      el('div', { class: 'table-wrap' }, table),
      el('h3', {}, 'Numbers the game showed'), box, ...(clear ? [el('div', { class: 'row-actions' }, clear)] : []), verdict, ...(misses ? [misses] : []),
      el('h3', {}, 'From a picture'), pics);
    if (forgeHits === null) loadForgeHits().then(() => drawHits(w, r));
  }

  // Thoth's scales (F3): what each slot adds, damage types against the target, reliance on triggered effects.
  const thothWrap = el('section', { class: 'section' });
  const ledgerWrap = el('section', { class: 'section' });
  function drawThoth(w, build, mode) {
    if (typeof PantheonThoth === 'undefined') return;
    const enemy = wiki && wiki.enemies && wiki.enemies[forge.target.name];
    const target = enemy ? PantheonWeapon.scaleEnemy(enemy, forge.target.level, forge.target.steelPath) : null;
    const evaluate = b => {
      const r = mode ? PantheonAttacks.computeMode(PantheonWeapon.computeWeapon, b, mode) : PantheonWeapon.computeWeapon(b);
      if (!target) return { dps: r.burstDps, result: r };
      const v = r.attacks ? PantheonAttacks.versusMode(PantheonWeapon.versusTarget, r, target, wiki.damage, forge.target.strip) : PantheonWeapon.versusTarget(r, target, wiki.damage, forge.target.strip);
      // Effective damage per second against the whole target (shields and health), from the time to kill.
      return { dps: (target.health + target.shield) / Math.max(v.ttk, 1e-9), result: r, versus: v };
    };
    const a = PantheonThoth.audit(build, evaluate, {
      target: target ? { name: forge.target.name, faction: target.faction } : null, damageTypes: wiki && wiki.damage, typeMultiplier: PantheonWeapon.typeMultiplier,
      isUtility: m => !!(m && m.isUtility),
      hasTrigger: s => PantheonWeapon.modEffects(s.mod, s.rank).conditional.some(c => c.effects.length),
      statsOf: s => { const fx = PantheonWeapon.modEffects(s.mod, s.rank); return fx.always.concat(...fx.conditional.map(c => c.effects)).map(e => e.stat); },
      calm: b => Object.assign({}, b, { frameArcanes: [], conditions: Object.assign({}, b.conditions, { galvanizedStacks: 0, arcaneStacks: 0, comboMultiplier: 1, statusTypes: 0 }) })
    });
    const mark = { bad: '✗', warn: '!', good: '✓', info: 'i' };
    const list = a.findings.length ? el('ul', {}, ...a.findings.map(f => el('li', {}, el('b', {}, mark[f.level] + ' '), f.text))) : el('p', { class: 'dim' }, 'No findings.');
    const share = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Slot'), el('th', {}, 'Adds to damage' + (target ? ' against ' + forge.target.name : ''))));
    for (const s of a.slots) share.append(el('tr', {}, el('td', {}, s.label), el('td', {}, s.utility ? 'utility (not for damage)' : s.handling && Math.abs(s.share) < 0.005 ? 'reloading or magazine (counts over several magazines)' : s.uncounted && s.share < 0.005 ? 'not counted yet (status / weak points)' : s.trigger && s.share < 0.005 ? 'only when triggered (see Conditions)' : (s.share >= 0 ? '+' : '') + fmt(s.share * 100, 1) + '%')));
    thothWrap.replaceChildren(el('h2', {}, 'Build check (Thoth\'s scales)'), el('p', {}, el('b', {}, a.verdict)), list,
      forgeDetails('thothSlots', 'What each slot adds', el('div', { class: 'table-wrap' }, share)),
      forgeDetails('thothHow', 'How we worked it out',
        el('p', { class: 'dim' }, 'Each slot is measured by working the build out without it, with the conditions and target above. Not checked yet: mod capacity and polarities, and slot order for elements.')));
  }

  let weaponLayout = null;   // set below: puts the picked weapon's strip and its views on the Weapon tab
  function recompute() {
    const w = forge.weaponId && idx.byId.get(forge.weaponId);
    drawHistory(w || null);
    if (weaponLayout) weaponLayout(w || null);
    if (!w) {
      // (s53, audit N8) Every tab that needs a weapon says so, not only Damage.
      // (s54: these views are now shown only with a weapon picked; the words stay for a view opened by other code.)
      const none = what => el('p', { class: 'dim', 'data-no-weapon': '1' }, 'Pick a weapon on the Weapon tab to see ' + what + '.');
      results.replaceChildren(el('p', { class: 'dim' }, 'Pick a weapon to start.')); kataWrap.replaceChildren(none('what the game\'s Arsenal should show for it'));
      hitWrap.replaceChildren(none('the hit numbers to look for in the game')); thothWrap.replaceChildren(none('how its build is graded and what it costs')); ledgerWrap.replaceChildren();
      historyWrap.replaceChildren(none('what the game\'s updates changed on it'));
      return;
    }
    const rivenType = forgeRivenType(idx, w);
    const rivenMod = rivenType && forge.riven ? PantheonRiven.toMod(forge.riven.stats, rivenType.upgradeEntries) : null;
    // The sections under the mods count only when their switch is on.
    const frameOn = forgeUses('frame'), liveShards = forgeUses('shards') ? forge.shards : [], livePerks = forgeUses('evo') ? forge.perks : [];
    // (Plan 29 step 4) What nothing in the loadout can set off is left out of every number below.
    let unmetNow = [];
    try { unmetNow = forgeNeedsAudit(idx, w, frameOn).unmet; } catch (e) { unmetNow = []; }
    const bare = {
      unmet: unmetNow, frameStats: frameOn && forge.frameStats ? forge.frameStats : null,
      weapon: forgeStanceForm(idx, w, forge.stance),
      mods: forge.mods.map(s => !s ? null : s.riven ? (rivenMod ? { mod: rivenMod, rank: 0 } : null) : { mod: idx.modById.get(s.id), rank: s.rank }),
      exilus: forge.exilus ? { mod: idx.modById.get(forge.exilus.id), rank: forge.exilus.rank } : null,
      aura: frameOn && forge.aura && idx.auraById.get(forge.aura.id) ? { mod: idx.auraById.get(forge.aura.id), rank: forge.aura.rank } : null,
      aura2: frameOn && forge.twoAuras && forge.aura2 && idx.auraById.get(forge.aura2.id) ? { mod: idx.auraById.get(forge.aura2.id), rank: forge.aura2.rank } : null,
      arcane: forge.arcane ? { mod: idx.arcaneById.get(forge.arcane.id), rank: forge.arcane.rank } : null,
      arcane2: forge.arcane2 ? { mod: idx.arcaneById.get(forge.arcane2.id), rank: forge.arcane2.rank } : null,
      frameArcanes: frameOn ? forge.frameArcanes.map(a => a ? { mod: idx.arcaneById.get(a.id), rank: a.rank, active: a.active !== false, residual: a.residual } : null) : [],
      modSets: idx.modSets,
      framePassive: forge.framePassive || '', framePassiveActive: forge.framePassiveActive || 0, weaponClassName: forgeOwnSlots(w).class || '', weaponPunchThrough: forgeOwnPunchThrough(w),
      valence: forge.valence.element ? forge.valence : null,
      // The Warframe's Archon shards that act on this weapon, counted like mods.
      extraSum: forgeExtraSum(PantheonWeapon.shardSum(liveShards, w, { maxEnergy: frameOn && forge.frameStats ? forge.frameStats.energy : null }).sum, frameOn ? forge.abilityBuffs : null, w, frameOn && forge.frameFrom ? forge.frameFrom.gifts : null),
      conditions: forge.conditions
    };
    // Weapons with several attacks (a rocket's hit and explosion, alt fire...): each attack separately, then added up.
    if (forgeModeWeapon !== w.uniqueName) { forgeMode = 0; forgeModeWeapon = w.uniqueName; }
    const rawSplit = (typeof PantheonAttacks !== 'undefined' && wiki && wiki.weaponAttacks) ? PantheonAttacks.splitAttacks(w, wiki.weaponAttacks[w.uniqueName]) : null;
    // The chosen Incarnon evolutions go on the weapon and on each fire mode (the form's side on the Incarnon form).
    const evolved = forgeWithPerks(w, bare, rawSplit, livePerks);
    const build = evolved.build, split = evolved.split;
    const mode = split && split.modes.length ? split.modes[Math.min(forgeMode, split.modes.length - 1)] : null;
    const r = mode ? PantheonAttacks.computeMode(PantheonWeapon.computeWeapon, build, mode) : PantheonWeapon.computeWeapon(build);
    // (s54) The bench and the check against the game show what the Arsenal shows: forgeArsenalPerks.
    const seen = forgeArsenalPerks(w, bare, rawSplit, livePerks);
    drawKata(w, seen.build, seen.split && seen.split.modes.length ? seen.split.modes[Math.min(forgeMode, seen.split.modes.length - 1)] : null);
    drawHits(w, r);
    // For the cards' "what adds to it": the same modes worked out without the Archon shards, and without the Incarnon
    // evolutions (each only when the build has some; worked out the first time a card asks).
    const meleeForm0 = w.productCategory === 'Melee' && typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.meleeFormOf(w.name) : null;
    const modesOf = e => PantheonAttacks.arsenalModes(PantheonWeapon, e.build, { split: e.split, formBuild: e.formBuild, wikiEntry: wiki && wiki.weaponAttacks ? wiki.weaponAttacks[w.uniqueName] : null, meleeForm: meleeForm0, formRecord: typeof PantheonIncarnon !== 'undefined' ? PantheonIncarnon.formRecord : null });
    const once = f => { let v; return () => (v === undefined ? (v = f()) : v); };
    const alt = {
      noShards: (liveShards || []).some(Boolean) ? once(() => modesOf(forgeArsenalPerks(w, Object.assign({}, bare, { extraSum: {} }), rawSplit, livePerks))) : null,
      noPerks: (livePerks || []).some(Boolean) ? once(() => modesOf(forgeArsenalPerks(w, bare, rawSplit, []))) : null
    };
    drawBench(w, seen.build, seen.split, seen.formBuild, alt);
    // (Redesign, s57) A figure: its name, its value large, a line under it (parts.css .figure).
    const card = (t, v, n) => el('section', { class: 'figure' }, el('div', { class: 'figure-name' }, t), el('div', { class: 'figure-value' }, v), n ? el('div', { class: 'figure-note' }, n) : null);
    // Plain pages (s37): a headline first, cards with one fact each, and every formula, source and caveat in
    // "How we worked it out" (maths) at the end of the results.
    const maths = [];
    // (Redesign, s57; the owner, 2026-12-02: "present 3 primary numbers: arsenal damage, damage on X target, ramp
    // damage on X target", the others kept where they fit.) The three figures lead both views; every other figure is
    // below them on the Damage view, under its own name.
    const heroEnemy = wiki && wiki.enemies && wiki.enemies[forge.target.name];
    const heroTarget = heroEnemy ? PantheonWeapon.scaleEnemy(heroEnemy, forge.target.level, forge.target.steelPath) : null;
    const ladderInput = { W: PantheonWeapon, A: PantheonAttacks, S: typeof PantheonStatus !== 'undefined' ? PantheonStatus : null, build, mode, target: heroTarget, damage: wiki && wiki.damage, strip: forge.target.strip, rampSeconds: forgeRampSeconds };
    let ladder = null;
    try { ladder = PantheonLadder.primary(ladderInput); } catch (e) { ladder = null; }
    const heroWho = heroTarget ? { name: forge.target.name, level: heroTarget.level, steelPath: forge.target.steelPath } : null;
    const headline = heroFigures(ladder, heroWho, { onRampLength: forgePickRamp, claws: !!(build.weapon && build.weapon.claws) });
    // What each slot adds to the three: worked out just after the page is drawn, then put under each slot's card.
    const shareSig = forgeSig();
    if (ladder && (!forgeShares || forgeShares.sig !== shareSig)) {
      clearTimeout(forgeSharesTimer);
      forgeSharesTimer = setTimeout(() => {
        if (forgeSig() !== shareSig) return;
        let list = [];
        try { list = PantheonLadder.slotShares(Object.assign({ base: ladder }, ladderInput)); } catch (e) { list = []; }
        forgeShares = { sig: shareSig, list, withTarget: !!heroTarget };
        forgeShowShares(slotsWrap.querySelector('.build-grid'));
      }, 30);
    }
    // (Plan 56) The build's figures, for the assistant's card of this page, and "Ask about this" for the build.
    const buildFacts = [{ what: 'Build name', value: forge.name }, { what: 'Mod slots filled', value: forge.mods.filter(Boolean).length + ' of ' + forge.mods.length },
      { what: 'Damage a second while firing, hits only', value: fmt(r.burstDps, 0) }, { what: 'With reloads', value: r.sustainedDps == null ? '' : fmt(r.sustainedDps, 0) },
      { what: 'Critical hits', value: pct(r.critChance) + ' x ' + fmt(r.critMultiplier, 2) }, { what: 'Status chance', value: pct(r.statusChance) },
      { what: 'Target', value: heroWho ? heroWho.name + ' at level ' + heroWho.level + (heroWho.steelPath ? ' on the Steel Path' : '') : '' }];
    if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.remember('hephaestus', { onTab: 'build', of: forge.weaponId, numbers: buildFacts.slice(2) });   // (BH3-037) told only while this weapon is shown
    const askBuild = typeof askAboutButton === 'function' ? askAboutButton({ kind: 'build', name: w.name, facts: buildFacts }) : null;
    const out = [headline, el('div', { class: 'row-actions' }, askBuild), el('h2', {}, 'More figures'), el('div', { class: 'figures' },
      // (s54) A melee weapon has hits, no shots, projectiles or reloads: PantheonInfo.hitWords.
      ...(words => [card(words.hit[0], fmt(r.perShot), words.hit[1]), card('While firing, hits only', fmt(r.burstDps, 0), words.second)].concat(words.reloads
        ? [card('With reloads', r.sustainedDps == null ? '—' : fmt(r.sustainedDps, 0), r.magazine ? 'damage a second · magazine ' + r.magazine + (r.ammoEfficiency ? ' (lasts ' + fmt(r.magazineShots, 0) + ' shots)' : '') + ', reload ' + fmt(r.reload, 2) + ' s' : 'no magazine')] : []))(PantheonInfo.hitWords(PantheonWeapon.isMelee(w), r.multishot)),
      card('Critical hits', pct(r.critChance) + ' × ' + fmt(r.critMultiplier, 2), 'a hit does ×' + fmt(r.avgCrit, 3) + ' on average'),
      ...(r.weak && !r.attacks && (r.weak.share > 0 || r.weak.bodyFactor !== 1) ? [card('Weak point hit', fmt(r.weak.avgHit, 0), '×' + fmt(r.weak.multiplier, 2) + (r.weak.head ? ' head' : '') + ' · critical ' + pct(r.weak.critChance) + ' · ' + fmt(r.weak.share * 100, 0) + '% of hits' + (r.weak.bodyFactor !== 1 ? ' · other hits ×' + fmt(r.weak.bodyFactor, 2) : '') + (r.multishotLocked ? ' · multishot fixed by Acuity' : ''))] : []),
      ...(forge.conditions.tauStacks > 0 && !r.attacks ? [card('Status chance with Tau', pct(PantheonStatus.tauStatusChance(r.statusChance, forge.conditions.tauStacks)), 'against ' + forge.conditions.tauStacks + PantheonFormat.word(forge.conditions.tauStacks, ' Tau stack', ' Tau stacks') + ', as set')] : []),
      card('Status chance', pct(r.statusChance), (PantheonWeapon.isMelee(w) ? 'attack speed ' : 'fire rate ') + fmt(r.arsenalFireRate != null ? r.arsenalFireRate : r.fireRate, 2) + ' a second' + (r.chargeTime ? ' in the Arsenal; ' + fmt(r.fireRate, 2) + ' shots a second with the ' + fmt(r.chargeTime, 2) + ' s charge' : '')),
      ...(r.punchThroughKnown && r.punchThrough ? [card('Punch through', fmt(r.punchThrough, 1) + ' m', r.punchThroughAdded ? fmt(r.punchThrough - r.punchThroughAdded, 1) + ' m its own + ' + fmt(r.punchThroughAdded, 1) + ' m from mods and the Warframe' : 'the weapon\'s own')]
        : r.punchThroughAdded ? [card('Punch through added', '+' + fmt(r.punchThroughAdded, 1) + ' m', 'from mods and the Warframe')] : []),
      ...(r.nextHitElectricity ? [card('Next attack only', '+' + fmt(r.nextHitElectricity, 0) + ' Electricity', 'Volt\'s stored charge; not in the damage per second')] : []),
      ...(r.nextShotMultiplier ? [card('Next shot only', '×' + fmt(r.nextShotMultiplier, 2), 'from the arcane; not in the damage per second')] : []))];
    maths.push(el('p', { class: 'dim' }, 'Damage per second averages critical hits into every hit and leaves out reloads; "With reloads" counts the magazine and the reload time.'));
    if (r.punchThroughKnown && r.punchThrough) maths.push(el('p', { class: 'dim' }, 'Punch through: the weapon\'s own comes from the wiki\'s weapon table.'));
    else if (r.punchThroughAdded) maths.push(el('p', { class: 'dim' }, 'Punch through: this weapon\'s own is not in the wiki\'s weapon table, so only what mods and the Warframe add is shown.'));
    if (r.heavy) {
      const h = r.heavy;
      out.push(el('h2', {}, 'Heavy attack (combo x' + h.combo + ')'), el('div', { class: 'figures' },
        card('Heavy hit', fmt(h.avgHit, 0), fmt(h.perHit, 0) + ' before critical hits · heavy multiplier x' + fmt(h.multiplier, 2)),
        card('Heavy critical', pct(h.critChance) + ' × ' + fmt(r.critMultiplier, 2), 'critical chance on heavy attacks'),
        card('Wind-up', h.windUp == null ? '—' : fmt(h.windUp, 2) + ' s', 'an estimate'),
        card('Combo after the heavy', 'x' + h.comboAfter, 'Heavy Attack Efficiency ' + pct(h.efficiency) + (h.initialCombo ? ' · initial combo ' + fmt(h.initialCombo, 0) : '')),
        ...(h.tennokai ? [card('Tennokai heavy', fmt(h.tennokai.avgHit, 0), fmt(h.tennokai.perHit, 0) + ' before critical hits · critical ×' + fmt(h.tennokai.critMultiplier, 2) + ' · ' + (h.tennokai.every ? 'an opening every ' + h.tennokai.every + ' hits' : 'an opening on ' + pct(h.tennokai.chance) + ' of hits') + ' · costs no combo')] : [])));
      maths.push(el('p', { class: 'dim' }, 'Heavy attacks: True Steel variants and riven critical chance count twice on heavies. Wind-up (estimate): wind-up speed is applied as time ÷ (1 + bonus); no game file or wiki page gives the rule.'));
    }
    if (r.slide || r.meleeExtra) {
      const x = r.meleeExtra || {};
      if (x.finisher) maths.push(el('p', { class: 'dim' }, 'Finishers (WARFRAME Wiki, Finisher): the hit, with elemental and physical mods counted for half, times the multiple for this kind of weapon; a stealth, back or front finisher is multiplied again by one plus the stealth bonus (+7 on a fully ranked weapon). All of it is Finisher damage, which ignores armour.' + (x.finisher.bonus > 1 ? ' Finishing Touch and Covert Lethality are taken as one more multiplier (×' + fmt(x.finisher.bonus, 2) + '): the wiki says they raise the damage, not how.' : '') + ' Not checked in the game.'));
      out.push(el('h2', {}, 'Slide, combo and reach'), el('div', { class: 'figures' },
        ...(r.slide ? [card('Slide attack', fmt(r.slide.avgHit, 0), fmt(r.slide.hit, 0) + ' before critical hits · x' + fmt(r.slide.multiplier, 2) + ' a normal hit · critical ' + pct(r.slide.critChance))] : []),
        card('Combo', fmt(x.hitsPerTier, 1) + ' hits a tier', 'each hit counts ' + fmt(x.comboPerHit, 2) + (x.comboOnBleed ? ' · every bleed tick adds one more' : '')),
        ...(x.finisher ? [
          ...(x.finisher.stealth ? [card('Stealth finisher', fmt(x.finisher.stealth, 0), '×' + fmt(x.finisher.multipliers.stealth, 1) + ' for ' + (/s$/.test(x.finisher.of) ? x.finisher.of : 'a ' + x.finisher.of) + ', then ×' + fmt(x.finisher.stealthFactor, 0) + ' for stealth on a fully ranked weapon · ' + fmt(x.finisher.stealthCritical, 0) + ' on a critical hit · ignores armour')] : []),
          ...(x.finisher.ground ? [card('Ground finisher', fmt(x.finisher.ground, 0), '×' + fmt(x.finisher.multipliers.ground, 1) + ' the hit, every blow of it added up · ignores armour')] : []),
          ...(x.finisher.back ? [card('Back and front finisher', fmt(x.finisher.back, 0) + (x.finisher.front && x.finisher.front !== x.finisher.back ? ' and ' + fmt(x.finisher.front, 0) : ''), 'on a stunned enemy, from behind' + (x.finisher.front && x.finisher.front !== x.finisher.back ? ' and from the front' : ' or the front') + ' · ignores armour')] : [])]
          : (x.finisherBonus > 1 ? [card('Finishers', '×' + fmt(x.finisherBonus, 2), 'on top of the weapon\'s own finisher multiplier, which the wiki does not list for this kind of weapon')] : [])),
        ...(x.range != null ? [card('Range', fmt(x.range, 2) + ' m', x.rangeAdded ? fmt(x.range - x.rangeAdded, 2) + ' m its own + ' + fmt(x.rangeAdded, 2) + ' m from mods' : 'the weapon\'s own')] : []),
        ...(x.armorPerHit ? [card('Armour taken off', fmt(x.armorPerHit, 0) + ' a hit', 'for good; counted in the fight below')] : [])));
      if (x.armorPerHit) maths.push(el('p', { class: 'dim' }, 'Armour taken off a hit is taken off for good, before percentage armour strips, and is used in the fight with status effects.'));
    }
    if (r.slam) {
      out.push(el('h2', {}, 'Slam attacks'), el('div', { class: 'figures' },
        card('Slam', fmt(r.slam.avgHit, 0), 'at the centre · ' + pct(r.slam.edge) + ' at the edge of ' + (r.slam.radius || '?') + ' m'),
        card('Heavy slam', r.slam.heavyAvgHit == null ? '—' : fmt(r.slam.heavyAvgHit, 0), 'at the centre, combo x' + r.combo + ' · ' + pct(r.slam.heavyEdge) + ' at the edge')));
      maths.push(el('p', { class: 'dim' }, 'Slams: x' + fmt(r.slam.multiplier, 1) + ' weapon damage at the centre of a ' + (r.slam.radius || '?') + ' m area' + (r.slam.slamDamage ? ', slam damage +' + pct(r.slam.slamDamage) : '') + '. The heavy slam is before weaknesses and armour.'));
    }

    // (Wave E round 2) Explosions when an enemy dies (Acid Shells, Vulcan Blitz ...), and Primary Compression.
    if (r.deathBlasts && r.deathBlasts.length) {
      out.push(el('h2', {}, 'When an enemy dies'), el('div', { class: 'figures' }, ...r.deathBlasts.map(d => card(d.name,
        fmt(d.flat, 0) + (d.type ? ' ' + d.type : '') + (d.health ? ' + ' + pct(d.health) + ' of its max health' + (d.healthType && d.healthType !== d.type ? ' as ' + d.healthType : '') : ''),
        (d.when === 'kill' ? 'on each kill' : 'on a ' + d.when) + (d.radius ? ' · to enemies within ' + fmt(d.radius, 0) + ' m, less toward the edge' : '')))));
      maths.push(el('p', { class: 'dim' }, 'An explosion when an enemy dies hits the enemies around it, not the one you are fighting, so it is a figure per kill and not part of the damage a second. Faction mods and damage vulnerability raise it (the wiki); other mods and critical hits do not. Not checked in the game.'));
    }
    if (r.compression) maths.push(el('p', { class: 'dim' }, r.compression.lost > 0
      ? r.compression.name + ': aiming shrinks the explosion from ' + fmt(r.compression.radius, 1) + ' m to ' + fmt(r.compression.radius - r.compression.lost, 1) + ' m, so ×' + fmt(1 + r.compression.bonus, 2) + ' damage and +' + pct(r.compression.efficiency) + ' ammo efficiency (counted).'
      : r.compression.name + ': this attack has no explosion radius in the wiki\'s table, so it gives nothing here.'));
    if (split && (split.modes.length > 1 || split.notes.length)) {
      const bits = [];
      if (split.modes.length > 1) {
        const pickMode = el('select', { class: 'field field-small', 'aria-label': 'Fire mode' }, ...split.modes.map((m, i) => el('option', { value: String(i) }, m.name + (m.fromDe ? '' : ' (wiki numbers)'))));
        pickMode.value = String(Math.min(forgeMode, split.modes.length - 1));
        pickMode.addEventListener('change', () => { forgeMode = Number(pickMode.value) || 0; recompute(); });
        bits.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Fire mode'), pickMode));
      }
      if (mode && !mode.fromDe) maths.push(el('p', { class: 'dim' }, 'This fire mode\'s numbers come from the wiki only (DE\'s data describes the first mode); they may be out of date.'));
      for (const n of split.notes) maths.push(el('p', { class: 'dim' }, n));
      out.unshift(...bits);
    }
    out.push(...forgeInfluenceSection(build.arcane, r, card, maths));
    const typeRows = r.attacks ? r.attacks.flatMap(p => Object.entries(p.result.perType).sort((a, b) => b[1] - a[1]).map(([k, v]) => [p.name, k, v, p.result.statusWeights[k], p.result]))
      : Object.entries(r.perType).sort((a, b) => b[1] - a[1]).map(([k, v]) => [null, k, v, r.statusWeights[k], r]);
    // (2026-12-27) A second hit (Toxic Lash) lands a status of its own beside the hit's.
    const ofItsOwn = (k, of) => { const e = (of.extraHits || []).find(x => x.type === k && x.lands !== 'counted'); return e ? ', and its extra hit ' + (e.lands === 'sure' ? 'always lands one' : 'can land one of its own') : ''; };
    const t = el('table', { class: 'data' }, el('tr', {}, ...(r.attacks ? [el('th', {}, 'Attack')] : []), el('th', {}, 'Damage type'), el('th', {}, 'Per shot'), el('th', {}, 'Chance a status is this type')));
    for (const [a, k, v, sw, of] of typeRows) t.append(el('tr', {}, ...(r.attacks ? [el('td', {}, a)] : []), el('td', {}, PantheonPictures.damageUrl(k) ? damageChip(k) : k), el('td', {}, fmt(v, 2)), el('td', {}, pct(sw) + ofItsOwn(k, of))));
    if (r.attacks) {
      const at = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Attack'), el('th', {}, 'Per shot'), el('th', {}, 'Critical'), el('th', {}, 'Status'), el('th', {}, 'Kind')));
      for (const p of r.attacks) at.append(el('tr', {}, el('td', {}, p.name), el('td', {}, fmt(p.result.perShot, 1)), el('td', {}, pct(p.result.critChance) + ' × ' + fmt(p.result.critMultiplier, 2)),
        el('td', {}, pct(p.result.statusChance)), el('td', {}, p.shotType === 'AoE' ? 'area' + (p.falloff ? ', down to ' + pct(1 - (Number(p.falloff.Reduction) || 0)) + ' at ' + (p.falloff.EndRange || '?') + ' m' : '') : (p.shotType || ''))));
      // (Redesign, s57) With one attack the table only repeats the figures above: it stays under a box then.
      if (r.attacks.length > 1) out.push(el('h2', {}, 'Attacks'), el('p', { class: 'dim' }, 'The figures above add these attacks up.'), el('div', { class: 'table-wrap' }, at));
      else out.push(forgeDetails('attacks', 'Its attack as a table', el('div', { class: 'table-wrap' }, at)));
      maths.push(el('p', { class: 'dim' }, 'Each attack is modded from its own base damage; the cards above add them up. Area attacks are counted at full damage (centre).'));
    }
    maths.push(el('p', { class: 'dim' }, '"Chance a status is this type" is each damage type\'s status weight: a status effect picks its type in proportion to it.'));
    // Damage by type as bars in each type's own colour (plan 22 step 4); the table under them keeps the status shares.
    const byType = {};
    for (const [, k, v] of typeRows) byType[k] = (byType[k] || 0) + v;
    const typeBars = PantheonCharts.bars(Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: Math.round(v * 100) / 100,
      colour: PantheonCharts.damageColour(k) || undefined, icon: typeof damageIcon === 'function' ? damageIcon(k) : null })), { label: 'Damage by type, per shot' });
    // (s54) Why these differ a little from the bench: said on the page.
    // (Redesign, s57) One bar split by type, in each type's own colour: what a hit is made of at a glance.
    const typeStack = PantheonCharts.stackedBar(Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ label: k, value: Math.round(v * 10) / 10, colour: PantheonCharts.damageColour(k) || undefined })), { label: 'Each shot, by damage type' });
    out.push(el('h2', {}, 'Damage by type'), typeStack, el('p', { class: 'dim', 'data-rounded-note': '1' }, 'As a hit deals it: the game rounds each damage type to steps of 1/32 of the base damage. The bench above lists each type as the Arsenal shows it, before that rounding, so the two can differ a little.'), forgeDetails('types', 'Each type as a bar, per attack, and the chance a status is each type', typeBars, el('div', { class: 'table-wrap' }, t)));

    const enemy = wiki && wiki.enemies && wiki.enemies[forge.target.name];
    let versus = null, fight = null, shownLevel = forge.target.level; // for the headline (the level the game shows)
    if (enemy) {
      const target = PantheonWeapon.scaleEnemy(enemy, forge.target.level, forge.target.steelPath);
      const v = r.attacks ? PantheonAttacks.versusMode(PantheonWeapon.versusTarget, r, target, wiki.damage, forge.target.strip) : PantheonWeapon.versusTarget(r, target, wiki.damage, forge.target.strip);
      versus = v; shownLevel = target.level;
      // (Redesign, s57) The enemy as pictures: its pool (shields, then health) as one bar, and how much of a hit its
      // armour lets through as a meter; then the figures.
      const through = Math.max(0, Math.min(1, Number(v.armorFactor) || 0));
      out.push(el('h2', {}, 'Against ' + forge.target.name + ' (' + target.faction + ', level ' + target.level + ')'),
        el('div', { class: 'target-pic' },
          PantheonCharts.stackedBar([{ label: 'Shields', value: Math.round(target.shield), colour: 'var(--info)' }, { label: 'Health', value: Math.round(target.health), colour: 'var(--fail)' }].filter(x => x.value > 0), { label: 'What it takes to kill' }),
          el('div', { class: 'armor-meter', role: 'img', 'aria-label': 'Armour ' + fmt(target.armor, 0) + ': ' + Math.round(through * 100) + '% of a hit reaches its health' },
            el('span', { class: 'figure-name' }, 'Armour ' + fmt(target.armor, 0) + ' lets ' + Math.round(through * 100) + '% of a hit through to health'),
            el('div', { class: 'meter' }, el('i', { style: 'width:' + (through * 100).toFixed(1) + '%' })))),
        el('div', { class: 'figures' },
          card('Time to kill', fmt(v.ttk, 2) + ' s', 'hits only, no reloads or status effects'),
          card('Damage a second to health', fmt(v.healthDps, 0), v.bane > 1 ? 'with your faction mod (×' + fmt(v.bane, 2) + ')' : 'after weaknesses and armour'),
          card('Damage a second to shields', target.shield ? fmt(v.shieldDps, 0) : '—', target.shield ? 'armour does not protect shields' : 'no shields')));
      maths.push(el('p', { class: 'dim' }, 'Against ' + forge.target.name + ': direct hits, body shots, no reloads. Armour lets ×' + fmt(v.armorFactor, 3) + ' of the damage through to health; weaknesses and resistances come from the wiki\'s damage-type table'
        + (v.bane > 1 ? '; the faction mod multiplies by ×' + fmt(v.bane, 2) : '') + '. Shields take no armour reduction.'));
      if (v.heavyHits != null) out.push(el('div', { class: 'figures' },
        card('Heavy hit to health', fmt(v.heavyToHealth, 0), 'after weaknesses and armour'),
        card('Heavies to kill', String(v.heavyHits), 'at combo x' + r.heavy.combo)));
      if (v.heavyHits != null) maths.push(el('p', { class: 'dim' }, 'Heavy attacks against the target: the average critical hit, direct hits only, no forced status effects.'));
      // Status effects over the fight (R132): procs, stacks, damage over time and what they do to the next hits.
      if (typeof PantheonStatus !== 'undefined') {
        const parts = r.attacks ? r.attacks.map(p => p.result) : [r];
        const sim = PantheonStatus.simulate(parts, target, wiki.damage, PantheonWeapon.typeMultiplier, { bane: v.bane, strip: forge.target.strip, tauStacks: forge.conditions.tauStacks, seconds: 120 });
        fight = sim;
        const lastStacks = {};
        for (const snap of sim.timeline) for (const [k, n] of Object.entries(snap)) if (!/^(t|health|shield)$/.test(k)) lastStacks[k] = Math.max(lastStacks[k] || 0, n);
        const split = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Damage from'), el('th', {}, 'Share')));
        for (const [k, n] of Object.entries(sim.dealt).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])) split.append(el('tr', {}, el('td', {}, k === 'direct' ? 'Hits' : k === 'Blast' ? 'Blast (detonations)' : k + ' (damage over time)'), el('td', {}, pct(sim.total ? n / sim.total : 0))));
        const procs = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Status'), el('th', {}, 'Times a second'), el('th', {}, 'Most stacks')));
        for (const [k, n] of Object.entries(sim.procsPerSecond).sort((a, b) => b[1] - a[1])) procs.append(el('tr', {}, el('td', {}, k), el('td', {}, fmt(n, 2)), el('td', {}, k === 'Heat' ? (lastStacks.Heat ? 'burning' : '—') : lastStacks[k] != null ? fmt(lastStacks[k], 1) : '—')));
        // (Redesign, s57) Pictures first: the two times to kill side by side, where the damage came from as one bar, and
        // each status as a bar of how often it lands, with its stacks against its limit. The tables stay under a box.
        const W0 = PantheonCharts, dealtParts = Object.entries(sim.dealt).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
          .map(([k, n]) => ({ label: k === 'direct' ? 'Hits' : k === 'Blast' ? 'Blast detonations' : k + ' ticks', value: Math.round(n), colour: k === 'direct' ? 'var(--text-dim)' : W0.damageColour(k) || undefined }));
        const ttkBars = W0.bars([{ label: 'Hits only', value: v.ttk, text: fmt(v.ttk, 2) + ' s', colour: 'var(--text-dim)' },
          { label: 'With status and reloads', value: sim.ttk == null ? sim.seconds : sim.ttk, text: sim.ttk == null ? 'over ' + sim.seconds.toFixed(0) + ' s' : fmt(sim.ttk, 2) + ' s', colour: 'var(--accent)' }], { label: 'Time to kill (shorter is better)' });
        const capOf = k => (PantheonStatus.RULES[k] && isFinite(PantheonStatus.RULES[k].cap) ? PantheonStatus.RULES[k].cap : null);
        const statusBars = W0.bars(Object.entries(sim.procsPerSecond).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ label: k, value: Math.round(n * 100) / 100, colour: W0.damageColour(k) || undefined,
          icon: typeof damageIcon === 'function' ? damageIcon(k) : null,
          text: fmt(n, 2) + ' a second · ' + (k === 'Heat' ? (lastStacks.Heat ? 'burning' : 'not lit') : lastStacks[k] != null ? fmt(lastStacks[k], 1) + (capOf(k) ? ' of ' + capOf(k) : '') + ' stacks' : 'none held') })), { label: 'Statuses landed a second' });
        out.push(el('h2', {}, 'With status effects'),
          el('div', { class: 'figure-name' }, 'Time to kill, shorter is better'), ttkBars,
          el('div', { class: 'figure-name' }, 'Where the damage came from · ' + pct(sim.statusShare) + ' from status effects'), W0.stackedBar(dealtParts, { label: 'Damage dealt in the fight' }),
          el('div', { class: 'figure-name' }, 'Statuses landed a second, and the most stacks held'), statusBars,
          forgeDetails('statusTables', 'As tables', el('div', { class: 'table-wrap' }, split), el('div', { class: 'table-wrap' }, procs)));
        maths.push(el('p', { class: 'dim' }, 'With status effects: an expected-value fight in 0.05 s steps against this one target: each projectile procs its status chance, split by each damage type\'s share; Viral, Magnetic, Corrosive, Heat, Cold and Puncture stacks change the following hits; Slash, Heat, Toxin, Electricity and Gas tick, and Blast stacks go off after 1.5 s or all at once at 10 (wiki formulas, faction counted twice). Not counted: ' + sim.notModelled.join('; ') + '.'),
          el('p', { class: 'dim' }, 'Estimates in the fight: status duration mods lengthen every status; Slash bleed hits shields like other damage; Blast detonations go through shields and armour like a hit; 10 Cold stacks freeze the target for 3 s, then 3 stacks are left; the hit that breaks the shields passes 5% of the rest of it to health.'));
      }
    } else {
      out.push(el('p', { class: 'dim' }, forge.target.name ? 'No enemy called "' + forge.target.name + '" in the wiki table.' : 'Pick a target enemy to see time to kill.'));
    }
    if (r.conflicts && r.conflicts.length) out.push(el('p', { role: 'status' }, '⚠ The game won\'t let you fit these together: ' + r.conflicts.join('; ') + '. The numbers count both, so they are higher than you can reach.'));
    if (r.unknown.length) out.push(el('p', { class: 'dim' }, r.unknown.length + ' mod effect' + PantheonFormat.word(r.unknown.length, ' is', 's are') + ' not counted yet (listed under "How we worked it out").'));
    // (s54) Triggered parts Pantheon understands, left out because their setting is not ticked: each with its setting.
    if (r.waiting && r.waiting.length) {
      const LABEL = { aiming: 'Aiming', weakPoint: 'Count effects from weak point hits', triggered: 'Count other triggered effects' };
      out.push(el('p', { class: 'dim', 'data-waiting': String(r.waiting.length) }, (r.waiting.length === 1 ? 'One triggered mod effect is' : r.waiting.length + ' triggered mod effects are') + ' left out until you tick the setting: ' +
        r.waiting.map(x => x.mod + ' (' + x.settings.map(k => '"' + LABEL[k] + '"').join(' and ') + ')').join('; ') + '.'));
    }
    // (s54) A damage type newer than this version of Pantheon, and Tau's combinations while they are an estimate.
    if (r.unknownTypes && r.unknownTypes.length) out.push(el('p', { role: 'status', 'data-unknown-damage': String(r.unknownTypes.length) }, '⚠ This weapon deals a kind of damage that is newer than this version of Pantheon. It is counted in the hit, but not its weaknesses or its status effect.'));
    if (r.tauCombo) out.push(el('p', { class: 'dim', 'data-tau-combo': r.tauCombo.type }, 'Your Tau mod and ' + r.tauCombo.from + ' mod make ' + r.tauCombo.type + ' damage: the Tau damage the mods add all becomes ' + r.tauCombo.type + ' (the Tau update\'s notes and the WARFRAME Wiki).' + (r.tauCombo.after ? ' No physical mod comes before the Tau mod, so the first one after it is taken (an estimate: the wiki does not say).' : r.tauCombo.others.length ? ' The physical type listed just before the Tau mod decides (the wiki).' : '')));
    if (build.arcane && build.arcane.mod) {
      const means = PantheonWeapon.arcaneStacksMeaning(build.arcane.mod, build.arcane.rank);
      if (means) maths.push(el('p', { class: 'dim' }, build.arcane.mod.name + ': "Arcane stacks up" stands for ' + means.trigger.replace(/^On /, 'on ').replace(/^[A-Z]/, c => c.toLowerCase()) + ' (' + (means.stacks > 1 ? '0 to ' + means.stacks : '0 or 1') + '). It is set to ' + (Number((build.conditions || {}).arcaneStacks) || 0) + ' (under "Advanced settings").'));
    }
    if (r.unknown.length) maths.push(el('p', { class: 'dim' }, 'Mod lines Pantheon can\'t calculate yet (left out):'), el('ul', {}, ...r.unknown.map(u => el('li', {}, u.replace(/<[^>]+>/g, '')))));
    maths.push(el('p', { class: 'dim' }, 'Not counted: ' + r.notModelled.join('; ') + '. Formulas: docs/planning/02-codex.md.'));
    // The Mods view: the three figures under the build, so a change shows at once (the words are kept for a screen reader).
    const headText = forgeHeadline(r, versus, fight, forge.target.name, shownLevel, forge.target.steelPath).join(' · ');
    benchHead.replaceChildren(heroFigures(ladder, heroWho, { compact: true, onRampLength: forgePickRamp, claws: !!(build.weapon && build.weapon.claws) }), el('span', { class: 'visually-hidden', role: 'status' }, headText), el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { if (forgeTabs) forgeTabs.showTab('damage'); } }, 'What each figure counts, and every other figure'));
    out.push(forgeDetails('maths', 'How we worked it out', ...maths));
    results.replaceChildren(...out);
    drawThoth(w, build, mode);
    if (typeof drawLedger === 'function') drawLedger(ledgerWrap, idx, w);
  }

  // Plan 22 step 4: the page is sub-tabs. The sections are made once and kept (their own controls redraw them), so a
  // tab only puts them on the page. The saved builds, weapon and Warframe, are on a tab of their own.
  const buildTab = [];
  buildTab.push(el('section', { class: 'section' }, el('h2', {}, 'Weapon'), list, el('div', { class: 'row-actions' }, weaponBox), accountNote, valenceWrap, equippedWrap));
  buildTab.push(el('section', { class: 'section' }, el('h2', {}, 'Upgrades'), benchHead, slotsWrap));
  // Target and conditions (plain pages, s37): what most players set is shown; the rest is under "Advanced settings",
  // kept open across redraws. Every box keeps its default and its tooltip.
  buildTab.push(el('section', { class: 'section' }, el('h2', {}, 'Target and conditions'),
    enemyList, el('div', { class: 'row-actions' }, targetBox, el('span', { class: 'dim', title: 'The level the game shows over the enemy. In a Steel Path mission that is 100 above the star chart\'s number.', 'aria-description': 'The level the game shows over the enemy. In a Steel Path mission that is 100 above the star chart\'s number.' }, 'Level'), level, el('label', { class: 'dim', title: 'Steel Path: the enemy has 2.5 times the health and shields. The level stays the one you set.', 'aria-description': 'Steel Path: the enemy has 2.5 times the health and shields. The level stays the one you set.' }, sp, ' Steel Path'), strip),
    el('div', { class: 'row-actions' }, aimingTick.node,
      el('span', { class: 'dim', title: 'Weak points, for guns: the share of your hits that land on one. It changes the damage per second and the fight, not the damage per shot. A share above 0 also counts effects triggered by a weak point hit.', 'aria-description': 'Weak points, for guns: the share of your hits that land on one. It changes the damage per second and the fight, not the damage per shot. A share above 0 also counts effects triggered by a weak point hit.' }, 'Headshots / weak point hits %'), weakShare,
      el('span', { class: 'dim', title: 'Melee only: x2 after 20 hits, +1 per 20 more, x12 at 220 (Venka Prime x13; Dex Nikana one every 11 hits, to x11). It multiplies heavy attacks and drives Blood Rush and Weeping Wounds; it does not multiply normal hits.', 'aria-description': 'Melee only: x2 after 20 hits, +1 per 20 more, x12 at 220 (Venka Prime x13; Dex Nikana one every 11 hits, to x11). It multiplies heavy attacks and drives Blood Rush and Weeping Wounds; it does not multiply normal hits.' }, 'Combo (melee)'), comboBox,
      el('span', { class: 'dim', title: 'A Warframe passive that fits this weapon. One that is always on (Excalibur with swords, Mesa with sidearms, Kullervo with melee, Saryn) is part of the arsenal\'s numbers. One that needs something to be true in a mission (Zephyr in the air, Yareli moving, Nyx with confused enemies) is counted only when you say so, and never in the Kata numbers.', 'aria-description': 'A Warframe passive that fits this weapon. One that is always on (Excalibur with swords, Mesa with sidearms, Kullervo with melee, Saryn) is part of the arsenal\'s numbers. One that needs something to be true in a mission (Zephyr in the air, Yareli moving, Nyx with confused enemies) is counted only when you say so, and never in the Kata numbers.' }, 'Warframe'), framePick, frameActive, frameAmount, frameAmountNote),
    forgeDetails('advanced', 'Advanced settings',
      el('p', { class: 'dim' }, 'Most builds never need these. Hover a label for what it does.'),
      el('div', { class: 'row-actions' }, el('span', { class: 'dim', title: 'Stacks built by kills (Galvanized mods and the like) that you assume are up.', 'aria-description': 'Stacks built by kills (Galvanized mods and the like) that you assume are up.' }, 'Kill stacks up'), stacks,
        el('span', { class: 'dim', title: 'How many different status effects are on the enemy (Condition Overload, Galvanized Aptitude and the like).', 'aria-description': 'How many different status effects are on the enemy (Condition Overload, Galvanized Aptitude and the like).' }, 'Status effects on the enemy'), statusTypes,
        el('span', { class: 'dim', title: TAU_HELP, 'aria-description': TAU_HELP }, 'Tau stacks on the enemy'), tauStacks,
        el('span', { class: 'dim', title: 'How many stacks of the arcane\'s effect you assume are up (1 = active for arcanes that do not stack). 0 leaves the arcane\'s triggered effect out. Picking an arcane sets it to the most.', 'aria-description': 'How many stacks of the arcane\'s effect you assume are up (1 = active for arcanes that do not stack). 0 leaves the arcane\'s triggered effect out. Picking an arcane sets it to the most.' }, 'Arcane stacks up'), arcaneStacks),
      el('div', { class: 'row-actions' }, weakTick.node, otherTick.node),
      el('div', { class: 'row-actions' }, el('span', { class: 'dim', title: 'The weak point\'s own multiplier: 3 on a usual humanoid head; some weak points are 1.5 or 1.', 'aria-description': 'The weak point\'s own multiplier: 3 on a usual humanoid head; some weak points are 1.5 or 1.' }, 'Weak point multiplier ×'), weakMult,
        el('label', { class: 'dim', title: 'A head: critical hits count double and Weak Point Damage counts 1.5 times. Untick for a weak point that is not a head.', 'aria-description': 'A head: critical hits count double and Weak Point Damage counts 1.5 times. Untick for a weak point that is not a head.' }, weakHead, ' the weak point is a head')))));
  const damageTab = [results];
  // (s54, the owner's pick of 2026-11-30) The weapon stays in view. The page's own tabs say what is being built. A
  // picked weapon's six views (its mods, its damage, its grade and cost, the two checks against the game, its patch
  // notes) sit under a strip that names it, on the Weapon tab. With no weapon picked there is only the picker, so no
  // view is ever empty.
  const WEAPON_VIEWS = ['mods', 'damage', 'grade', 'kata', 'hits', 'notes', 'look'];
  const weaponStrip = el('div', { class: 'weapon-strip no-names' });
  const weaponArea = el('div', { class: 'weapon-area' });
  let weaponViews = null, weaponShown, weaponOpen = null;
  stripHook.draw = () => { const w = forge.weaponId && idx.byId.get(forge.weaponId); if (w && weaponShown) weaponLayout(w); };
  weaponLayout = w => {
    if (w) {
      weaponStrip.replaceChildren(...[
        typeof itemPicture === 'function' ? itemPicture(w.uniqueName, 'm', w.name) : null,
        el('div', { class: 'weapon-strip-text' }, el('b', { class: 'weapon-strip-name' }, w.name),
          el('span', { class: 'dim' }, forgeStripBuildLine())),
        el('button', { class: 'btn btn-secondary', type: 'button',
          onclick: () => { if (weaponViews) weaponViews.showTab('mods'); weaponBox.focus(); weaponBox.select(); } }, 'Change weapon')].filter(Boolean));   // (no picture: left out, not "null")
    }
    if (weaponShown === !!w) return;
    weaponShown = !!w;
    if (!w) { weaponViews = null; weaponArea.replaceChildren(...buildTab); return; }
    weaponViews = subTabs('hephaestus.weapon', [
      { id: 'mods', label: 'Mods', draw: () => buildTab },
      { id: 'damage', label: 'Damage', draw: () => damageTab },
      { id: 'grade', label: 'Grade and cost', draw: () => [thothWrap, ledgerWrap] },
      { id: 'kata', label: 'Check against the game', draw: () => [kataWrap] },
      { id: 'hits', label: 'Hit check', draw: () => [hitWrap] },
      { id: 'notes', label: 'Patch notes', draw: () => [historyWrap] },
      // (Looks, step 1) Your copy's saved looks: drawn each time the tab is shown, for the weapon on the bench now.
      { id: 'look', label: 'Appearance', draw: () => [typeof looksSection === 'function' ? looksSection(forgeOwnedFor(idx.byId.get(forge.weaponId) || null)) : null] }
    ], { open: weaponOpen || undefined });
    weaponOpen = null;
    weaponArea.replaceChildren(weaponStrip, weaponViews);
  };
  // Plan 28 (s52): the loadout screen is the first tab (app/js/hephaestus-loadout.js). A slot's mod screen is the
  // Weapon or the Warframe tab, which then carry a way back to it.
  const hasLoadout = typeof renderForgeLoadout === 'function';
  const backBar = tab => (hasLoadout ? forgeLoadoutBackBar(tab) : null);
  // Which tab to open: the one asked for; else, when the page comes back on the loadout tab but another page has
  // put a weapon or a Warframe on a bench since it was last shown (the planners, Thoth, Athena), that bench.
  let openTab = forgeOpenTab || undefined;
  const lastTab = PantheonBlocks.rememberedTab('hephaestus');
  if (!openTab && hasLoadout && (lastTab === 'loadout' || !lastTab)) {
    if (forge.weaponId && forge.weaponId !== forgeLoadout.seenWeapon) openTab = 'build';
    else if (typeof frameForge !== 'undefined' && frameForge.frameId && frameForge.frameId !== forgeLoadout.seenFrame) openTab = 'frame';
  }
  // A view of the weapon asked for by its own name (or remembered from before the views moved under the Weapon tab)
  // opens the Weapon tab on that view.
  if (WEAPON_VIEWS.includes(openTab)) { weaponOpen = openTab; openTab = 'build'; }
  else if (!openTab && WEAPON_VIEWS.includes(lastTab)) { weaponOpen = lastTab; openTab = 'build'; }
  // (2026-12-25, asked: "each section should be a separate page") The saved builds by kind, the Forma plan and sharing.
  const savedPages = () => { const open = forgeSavedPage || undefined; forgeSavedPage = '';
    return subTabs('hephaestus.saved', [
      { id: 'weapons', label: 'Weapon builds', draw: () => [library] },
      ...(typeof frameSavedBuildsSection === 'function' ? [{ id: 'frames', label: 'Warframe builds', draw: () => [frameSavedBuildsSection(() => { if (forgeTabs) forgeTabs.showTab('frame'); })] }] : []),
      ...(typeof gearSavedSection === 'function' ? [{ id: 'gear', label: 'Companion and vehicle builds', draw: () => [gearSavedSection(id => { if (forgeTabs) forgeTabs.showTab(id); })] }] : []),
      { id: 'forma', label: 'Forma plan', draw: () => [forgeFormaSection(idx)] },
      { id: 'share', label: 'Share or add a build', draw: () => [forgeShareSection(idx, () => { drawLibrary(); if (forgeTabs) forgeTabs.showTab('saved'); })] }
    ], { open }); };
  forgeTabs = subTabs('hephaestus', [
    ...(hasLoadout ? [{ id: 'loadout', label: 'Loadout', draw: () => renderForgeLoadout() }] : []),
    { id: 'build', label: 'Weapon', draw: () => [backBar('build'), hasLoadout ? forgeLoadoutGaveBox(idx) : null, weaponArea] },
    // The Warframe build page (app/js/hephaestus-frame.js); it keeps and redraws itself.
    ...(typeof renderFrameForge === 'function' ? [{ id: 'frame', label: 'Warframe', draw: () => [backBar('frame'), renderFrameForge()] }] : []),
    // Plan 28 step 4: the companion's mods and numbers (app/js/hephaestus-companion.js).
    ...(typeof renderCompanionForge === 'function' ? [{ id: 'companion', label: 'Companion', draw: () => [backBar('companion'), renderCompanionForge()] }] : []),
    ...(typeof renderVehicleForge === 'function' ? [{ id: 'vehicle', label: 'Archwing and Necramech', draw: () => [backBar('vehicle'), renderVehicleForge()] }] : []),
    ...(typeof renderOperatorForge === 'function' ? [{ id: 'operator', label: 'Operator and Amp', draw: () => [renderOperatorForge()] }] : []),
    ...(typeof renderRailjackForge === 'function' ? [{ id: 'railjack', label: 'Railjack', draw: () => [renderRailjackForge()] }] : []),
    { id: 'saved', label: 'Saved builds', draw: () => [savedPages()] }
  ], { open: openTab });
  forgeOpenTab = null;
  // Asking the page for one of the weapon's views opens the Weapon tab on it.
  const showPageTab = forgeTabs.showTab;
  forgeTabs.showTab = id => {
    if (!WEAPON_VIEWS.includes(id)) { showPageTab(id); return; }
    showPageTab('build');
    if (weaponViews) weaponViews.showTab(id); else weaponOpen = id;
  };
  if (hasLoadout) forgeLoadout.tabs = forgeTabs;
  parts.push(forgeTabs);
  forgeTabs.recompute = recompute; forgePage.root = forgeTabs;
  drawValence(); drawSlots(); recompute();
  return parts;
}

// Plan 22 rule 2: empties the weapon bench (also "New build"): no weapon, no mods, nothing taken from a Warframe.
function forgeClear() {
  forgeReset();
  redrawForge();
}
// The bench emptied without drawing the page (the loadout screen empties it before it puts a slot's item on it).
function forgeReset() {
  Object.assign(forge, { buildId: null, name: '', notes: '', weaponId: null, mods: new Array(FORGE_SLOTS).fill(null), valence: { element: '', percent: 0 },
    exilus: null, arcane: null, arcane2: null, stance: null, aura: null, aura2: null, twoAuras: false, configTab: null, frameFrom: null, frameKit: null, framePassive: '', framePassiveActive: 0,
    polarities: { mods: new Array(FORGE_SLOTS).fill(''), exilus: '', stance: '' }, use: { evo: null, frame: null, shards: null },
    frameArcanes: [null, null], perks: [], shards: [null, null, null, null, null], riven: null, sampleId: null, sampleSource: null, abilityBuffs: [], loadoutGave: null, frameStats: null, unmet: [],
    conditions: { galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {}, aiming: false, weakPoint: false, triggered: false, weakPointShare: 0, weakPointMultiplier: 3, weakPointHead: true } });
  forgeSaveOpen = false;
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'heph-weapon', page: 'hephaestus', label: 'Hephaestus: the weapon on the bench',
  picked: () => !!forge.weaponId, clear: forgeClear,
  pick: async () => {
    const w = forgeList('ExportWeapons').find(x => x.productCategory === 'LongGuns' && x.name === 'Braton') || forgeList('ExportWeapons').find(x => x.productCategory === 'LongGuns');
    forge.weaponId = w.uniqueName;
    PantheonBlocks.rememberTab('hephaestus', 'build');
    const main = document.getElementById('main'); main.dataset.view = ''; show('hephaestus');
  }
});

// (Plan 56) Hephaestus's context card for the assistant (app/js/engine/page-context.js): the tab, the weapon or Warframe
// on the bench and its build; a weapon build's figures are remembered as drawn (dropped on the other tabs).
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('hephaestus', () => {
  const tab = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('hephaestus') : '';
  let open = null, filters = [], numbers = [], of = null;
  if (tab === 'frame' && typeof frameForge !== 'undefined' && frameForge.frameId && typeof frameForgeFrame === 'function') {
    const fr = frameForgeFrame();
    if (fr) { open = { kind: 'Warframe', name: fr.name }; filters = [{ what: 'Build name', value: frameForge.name }]; numbers = [{ what: 'Mod slots filled', value: frameForge.mods.filter(Boolean).length + ' of 8' }]; }
  } else if (tab === 'build' && forge.weaponId && typeof buildForgeIndex === 'function' && gameFiles) {
    const wp = buildForgeIndex().byId.get(forge.weaponId);
    if (wp) { open = { kind: 'Weapon', name: wp.name }; of = forge.weaponId; }
  }
  if (typeof forgeLoadout !== 'undefined' && forgeLoadout && forgeLoadout.lo && forgeLoadout.lo.name && tab === 'loadout') filters.push({ what: 'Loadout', value: forgeLoadout.lo.name });
  // (BH3-037) of: the weapon shown, so the figures remembered for another weapon (or with none shown) are not told.
  return { title: 'Hephaestus (builds)', tab, open, filters, numbers, of };
});
