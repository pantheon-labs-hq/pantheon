// Hephaestus's Companion tab and its Archwing and Necramech tab (plan 28 step 4, session s52): pick one, fit its mod
// slots, and see its health, shields and armour (a vehicle's energy and ability stats too) with them. The working
// out is PantheonCompanion (app/js/engine/companion.js); both tabs are the same bench, made twice (gearBench).
// A first version: Sentinels and beasts (MOAs and Hounds are not in DE's export), the five Archwings and the two
// Necramechs. Builds are saved by the helper (/api/gearbuilds). Capacity is shown as the mods' drain added up,
// before polarities. K-Drives have no entry in the export and no numbers.
'use strict';

// def: { id (the sub-tab's id), file (the export file), kinds (PantheonCompanion.kindOf values), sources (the
// account's lists), link (Link mods take the Warframe's numbers), clearId, words: { one, pick, none } }.
// The bench's state: id (the game id picked), mods (its slots, each { id, rank } or null), frame (the Warframe's
// numbers for the Link mods), open (the slot being chosen for), from (where the build came from).
// The saved companion, Archwing and Necramech builds from the helper (/api/gearbuilds: gear-builds.json in the config
// folder), newest first; null = not asked yet. Both benches share the list, each showing its own kind.
let gearBuilds = null;
async function loadGearBuilds() {
  try { gearBuilds = (await api('/api/gearbuilds')).builds || []; readDone('gearBuilds', true); }
  catch (e) { gearBuilds = gearBuilds || []; readDone('gearBuilds', false, async () => { await loadGearBuilds(); if (!readFailed('gearBuilds')) readShow('hephaestus'); }); }
}

// (2026-12-19, walkthrough B6) Your own copy of a bench item: the account's arsenal entry of one of the bench's sources
// (sources: a RegExp) that the bench knows by id (benchId: a MOA or Hound by its head part), and its first config
// (config A, else the first one kept; null with none). -> { own, cfg }, both null when it is not yours.
function gearOwnCopy(arsenal, sources, id, benchId) {
  const none = { own: null, cfg: null };
  if (!id || !Array.isArray(arsenal) || !sources || typeof benchId !== 'function') return none;
  const own = arsenal.find(a => { try { return !!a && sources.test(String(a.source || '')) && benchId(a) === id; } catch (e) { return false; } }) || null;
  if (!own) return none;
  const builds = Array.isArray(own.builds) ? own.builds.filter(Boolean) : [];
  return { own, cfg: builds.find(b => b.config === 0) || builds[0] || null };
}

function gearBench(def) {
  // buildId, name: the saved build on the bench ('' for one not saved yet); saveMsg: what the last save said.
  const state = { id: '', mods: new Array(10).fill(null), frame: { name: '', health: 0, shields: 0, armor: 0 }, open: null, query: '', from: '', wrap: null, buildId: '', name: '', saveMsg: '', core: '', gyro: '', weaponId: '', wmods: new Array(8).fill(null), pols: new Array(10).fill(''),
    openPage: '', lookOf: '' };   // the page to open at the next drawing ('mods', 'weapon', 'look'; '' = the one it was on); whose appearance: '' its own, 'weapon' its weapon's
  weakNodeFields(state, 'wrap');   // (2026-12-18, page memory) the bench's box, held weakly (dom.js)
  const C = () => PantheonCompanion;
  const nameOf = c => String(c.name || '').replace(/^<ARCHWING> /, '');
  // (s52, the large gaps) The wiki's companion table (app/data/wiki/gear.json): MOA and Hound models, slot polarities,
  // a beast's attacks. Asked for once; the bench draws again when it is there.
  const gear = () => { if (typeof wiki !== 'undefined' && wiki) return wiki.gear || null; if (!state.wikiAsked && typeof loadWiki === 'function') { state.wikiAsked = true; loadWiki().then(() => redraw()); } return null; };
  // (2026-12-19) Venari is a beast to the engine (PantheonCompanion.isVenari) but goes with Khora, not in a companion slot.
  const list = () => forgeList(def.file).filter(c => c && c.name && c.uniqueName && def.kinds.includes(C().kindOf(c)) && !C().isVenari(c)).concat(def.robots ? C().robots(gear()) : []).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  // The thing on the bench; a MOA with the numbers its core and gyro give.
  const now = () => { const c = state.id ? list().find(x => x.uniqueName === state.id) || null : null; return c && C().kindOf(c) === 'moa' ? Object.assign({}, c, C().moaStats(gear(), state.core, state.gyro) || {}) : c && C().kindOf(c) === 'hound' ? Object.assign({}, c, C().houndStats(gear(), state.core, state.gyro) || {}) : c; };
  const empty = c => new Array(c ? C().slotsOf(c) : 10).fill(null);
  const noPols = c => new Array(c ? C().slotsOf(c) : 10).fill('');
  // (2026-12-19) A companion's mods: DE's, and the three Sentinel precepts its export leaves out (Warrior, Striker,
  // Scan Aquatic Lifeforms: PantheonCompanion.MISSING_PRECEPTS), found by id the same way.
  const modOf = (idx, id) => (id ? idx.modById.get(id) || C().missingPrecept(id) : null) || null;
  const allMods = idx => C().withMissingPrecepts(idx.mods);
  // (2026-12-19) Which of the account's items is this bench's thing: a MOA or Hound by its head part (benchId).
  const mineIds = () => new Set((account && account.arsenal ? account.arsenal : []).filter(a => def.sources.test(a.source)).map(a => C().benchId(a)));
  // (s57, the owner: "all companions' weapons should be handled under their mod screen, with compatible weapons being
  // interchangeable") The companion's weapon, modded under its own mods: a beast's claws (buildForgeIndex keeps one a
  // beast, "<beast id>#claws"), else the robotic weapon picked from those it can carry (PantheonCompanion.weaponsFor:
  // Sentinel and MOA weapons for both, the Deconstructor for a Helios only, the Hound weapons for Hounds). state:
  // weaponId (the one picked; a beast's is its claws), wmods (the weapon's eight mod slots).
  const isBeast = c => !!c && C().kindOf(c) === 'beast';
  const weaponChoices = c => (c && def.link && !isBeast(c) ? C().weaponsFor(c, buildForgeIndex().companionWeapons || []) : []);
  const weaponOf = c => {
    if (!c || !def.link) return null;
    const idx = buildForgeIndex();
    if (isBeast(c)) return idx.byId.get(c.uniqueName + '#claws') || null;
    const w = state.weaponId ? idx.byId.get(state.weaponId) : null;
    return w && C().weaponFits(c, w) ? w : null;
  };
  // wposture: a beast's claws' posture (the slot over its eight, as in the game's Arsenal, s57), kept as the ninth entry
  // of the weapon's mods when saved.
  const noWeapon = () => ({ weaponId: '', wmods: new Array(8).fill(null), wposture: null, wbuildId: '', wname: '', wmsg: '' });
  // A beast's posture: a Claws stance (DE: type STANCE, compatName Claws).
  const isPosture = m => !!m && m.type === 'STANCE' && m.compatName === 'Claws';
  const slotsFrom = list => Array.from({ length: 8 }, (_, i) => { const s = (list || [])[i]; return s && s.id ? { id: s.id, rank: Number(s.rank) || 0 } : null; });
  const redraw = () => { if (state.wrap && state.wrap.isConnected) state.wrap.replaceWith(render()); };
  const clear = () => { Object.assign(state, { id: '', mods: empty(null), pols: noPols(null), open: null, query: '', from: '', buildId: '', name: '', saveMsg: '', core: '', gyro: '' }, noWeapon()); redraw(); };
  // Saving: the build as the helper keeps it (ids, ranks, the Warframe's three numbers), checked there field by field.
  // weapon: { id (the robotic weapon's game id; '' for a beast's claws), mods }, or null with no weapon.
  const save = async asNew => {
    const c = now();
    if (!c) return;
    if (!state.name.trim()) { state.saveMsg = 'Give the build a name.'; redraw(); return; }
    const id = asNew || !state.buildId ? newBuildId() : state.buildId, wasId = state.buildId;
    const w = weaponOf(c);
    try {
      const data = await postJson('/api/gearbuilds/save', { id, name: state.name.trim(), kind: def.id, item: c.uniqueName, mods: state.mods.map(s => (s ? { id: s.id, rank: s.rank } : null)),
        weapon: w ? { id: isBeast(c) ? '' : w.uniqueName, mods: state.wmods.map(s => (s ? { id: s.id, rank: s.rank } : null)).concat(isBeast(c) && state.wposture ? [{ id: state.wposture.id, rank: state.wposture.rank }] : []) } : null,
        frame: { health: Math.round(state.frame.health) || 0, shields: Math.round(state.frame.shields) || 0, armor: Math.round(state.frame.armor) || 0 }, parts: { core: state.core || '', gyro: state.gyro || '' },
        // (2026-12-19) Its slot polarities (Forma), one a slot, '' for none set.
        polarities: C().heldPolarities(state.pols, C().slotsOf(c)) });
      // (Another build opened while this one was being saved keeps its own id: saving it must not write over this one.)
      if (state.buildId === wasId && state.id === c.uniqueName && state.name) state.buildId = id;
      state.saveMsg = 'Saved ' + formatLocalMinute(data.build.savedAt) + '.';
      await loadGearBuilds();
    } catch (e) { state.saveMsg = 'Not saved (' + ((e && e.message) || e) + '). Check the name and try again.'; }
    redraw();
  };
  const openSaved = b => {
    const c = list().find(x => x.uniqueName === b.item);
    if (!c) { state.saveMsg = 'That build\'s ' + def.words.one.toLowerCase() + ' is not in this game data.'; redraw(); return; }
    const w = b.weapon || null;
    Object.assign(state, { id: c.uniqueName, open: null, query: '', from: 'Your saved build “' + b.name + '”.', buildId: b.id, name: b.name, saveMsg: '', core: (b.parts && b.parts.core) || '', gyro: (b.parts && b.parts.gyro) || '',
      mods: Array.from({ length: C().slotsOf(c) }, (_, i) => { const s = (b.mods || [])[i]; return s && s.id ? { id: s.id, rank: Number(s.rank) || 0 } : null; }), pols: C().heldPolarities(b.polarities, C().slotsOf(c)),
      weaponId: w && w.id ? w.id : '', wmods: slotsFrom(w && w.mods), wposture: isBeast(c) && w && w.mods && w.mods[8] && w.mods[8].id ? { id: w.mods[8].id, rank: Number(w.mods[8].rank) || 0 } : null, wbuildId: '', wname: '', wmsg: '' });
    if (def.link && b.frame) state.frame = { name: '', health: Number(b.frame.health) || 0, shields: Number(b.frame.shields) || 0, armor: Number(b.frame.armor) || 0 };
    redraw();
  };
  const remove = async b => {
    if (!confirm('Delete the build "' + b.name + '"? This cannot be undone.')) return;
    try { await postJson('/api/gearbuilds/delete', { id: b.id }); if (state.buildId === b.id) state.buildId = ''; await loadGearBuilds(); } catch (e) { state.saveMsg = 'Not deleted: ' + ((e && e.message) || e); }
    redraw();
  };
  // The saved builds of this bench's kind, as a short list: open or delete.
  const savedList = () => {
    if (gearBuilds === null) { gearBuilds = []; loadGearBuilds().then(redraw); }
    const mineList = (gearBuilds || []).filter(b => b.kind === def.id);
    if (!mineList.length) return null;
    const names = new Map(list().map(c => [c.uniqueName, nameOf(c)]));
    return plainDetails(def.id + '.saved', 'Saved builds (' + mineList.length + ')', el('div', { class: 'lo-pick-list' }, ...mineList.map(b => el('div', { class: 'row-actions no-names' },
      el('button', { class: 'btn btn-quiet', type: 'button', 'data-gear-open': b.id, onclick: () => openSaved(b) }, b.name), el('span', { class: 'dim' }, (names.get(b.item) || 'not in this game data') + ' · ' + formatLocalMinute(b.savedAt)),
      el('button', { class: 'btn btn-destructive btn-tiny', type: 'button', 'aria-label': 'Delete ' + b.name, onclick: () => remove(b) }, 'Delete')))));
  };
  // One of your own configs (the account's "builds": eight mods, the rest in `extra`) onto the bench. Returns the
  // names of what was fitted in the game but does not go on this kind of thing here.
  // weapon: { type (the robotic weapon's game id; ignored for a beast), cfg (its config: a beast's claws' config) } or
  // null: the loadout's companion weapon or Claws slot, whose mods go in the weapon's slots.
  // more (2026-12-19): { own (your copy from the account: a MOA's or Hound's built parts by name, its Forma), polarities
  // (a build's slot polarities: an Overframe link's) } or null.
  const fromConfig = (idx, c, cfg, from, weapon, more) => {
    const fitted = [], left = [], every = x => ((x && x.mods) || []).concat((x && x.extra) || [], x && x.exilus ? [x.exilus] : [], x && x.aura ? [x.aura] : []).filter(Boolean);
    for (const s of every(cfg)) {
      const m = modOf(idx, s.type);
      if (m && C().modFits(m, c)) fitted.push({ id: m.uniqueName, rank: Math.min(Number(s.rank) || 0, PantheonBlocks.maxRank(m)) }); else left.push(m ? m.name : String(s.type).split('/').pop());
    }
    let rec = null, weaponId = '';
    if (def.link && isBeast(c)) rec = idx.byId.get(c.uniqueName + '#claws') || null;
    else if (def.link && weapon && weapon.type) { const w = idx.byId.get(weapon.type); if (w && C().weaponFits(c, w)) { rec = w; weaponId = w.uniqueName; } else if (w) left.push(w.name + ' (not a weapon ' + nameOf(c) + ' carries)'); }
    const wfit = [];
    let posture = null;
    if (rec) for (const s of every(weapon && weapon.cfg).concat(weapon && weapon.cfg && weapon.cfg.stance ? [weapon.cfg.stance] : [])) {
      const m = idx.modById.get(s.type);
      if (m && rec.claws && isPosture(m)) { if (!posture) posture = { id: m.uniqueName, rank: Math.min(Number(s.rank) || 0, PantheonBlocks.maxRank(m)) }; continue; }
      if (m && PantheonWeapon.modFits(m, rec)) wfit.push({ id: m.uniqueName, rank: Math.min(Number(s.rank) || 0, PantheonBlocks.maxRank(m)) }); else left.push((m ? m.name : String(s.type).split('/').pop()) + ' (' + rec.name + ')');
    }
    // (2026-12-19) Your MOA's or Hound's own parts (DE's names: "Alcrom Core", "Atheca Gyro", "Adlet Core", "Zubb
    // Bracket") set its core and gyro or bracket; its Forma (the account's, else the build's) its slot polarities.
    const own = more && more.own, parts = own && Array.isArray(own.parts) ? C().partsFrom(gear(), c, own.parts) : { core: '', gyro: '' };
    const pols = more && more.polarities ? C().heldPolarities(more.polarities, C().slotsOf(c)) : own && Array.isArray(own.polarity) ? C().slotsFromAccount(c, own.polarity) : noPols(c);
    Object.assign(state, { id: c.uniqueName, open: null, from: from || '', buildId: '', name: '', saveMsg: '', mods: Array.from({ length: C().slotsOf(c) }, (_, i) => fitted[i] || null),
      core: parts.core, gyro: parts.gyro, pols,
      weaponId, wmods: Array.from({ length: 8 }, (_, i) => wfit[i] || null), wposture: posture, wbuildId: '', wname: '', wmsg: '' });
    return left;
  };

  // (s57, the owner: "companion weapons to be allowed to be saved and shared independently from a specific companion")
  // A robot's weapon with its mods is kept as a plain weapon build (/api/builds: the Saved builds tab, share codes),
  // which names the weapon and not the companion; any companion that can carry it can use it.
  const weaponBuildSaved = (w, id, name) => ({
    id, name, notes: '', weapon: w.uniqueName, mods: state.wmods.map(s => (s ? { id: s.id, rank: s.rank } : null)),
    valence: { element: '', percent: 0 }, exilus: null, arcane: null, stance: null, aura: null, aura2: null, twoAuras: false,
    use: { evo: null, frame: null, shards: null }, framePassive: '', framePassiveActive: 0,
    polarities: { mods: new Array(8).fill(''), exilus: '', stance: '' }, frameArcanes: [null, null], perks: [], shards: [null, null, null, null, null], riven: null,
    conditions: { galvanizedStacks: 0, statusTypes: 0, arcaneStacks: 0, comboMultiplier: 1, setPieces: {} }, target: typeof forge !== 'undefined' ? forge.target : undefined });
  const saveWeaponBuild = async (c, asNew) => {
    const w = weaponOf(c);
    if (!w || isBeast(c)) return;
    if (!String(state.wname || '').trim()) { state.wmsg = 'Give the weapon build a name.'; redraw(); return; }
    const id = asNew || !state.wbuildId ? newBuildId() : state.wbuildId, wasId = state.wbuildId;
    try {
      // (2026-12-19) Saved again under the same id: the fields this bench does not edit (notes, riven, polarities,
      // valence, Exilus, arcane...) stay as they were (PantheonCompanion.keepWeaponBuild).
      // (2026-12-27) The list may have been let go meanwhile (the planner does, after a save): read again first.
      if (id === state.wbuildId && typeof forgeBuilds !== 'undefined' && !forgeBuilds) { await loadForgeBuilds(); if (!forgeBuilds) throw new Error('your saved builds could not be read'); }
      const old = id === state.wbuildId && typeof forgeBuilds !== 'undefined' ? (forgeBuilds || []).find(b => b && b.id === id) || null : null;
      const data = await postJson('/api/builds/save', C().keepWeaponBuild(old, weaponBuildSaved(w, id, String(state.wname).trim())));
      if (state.wbuildId === wasId && state.weaponId === w.uniqueName && state.wname) state.wbuildId = id;
      state.wmsg = 'Saved ' + formatLocalMinute(data.build.savedAt) + ' as a weapon build: it is on the Saved builds tab and can be shared there.';
      if (typeof loadForgeBuilds === 'function') await loadForgeBuilds();
    } catch (e) { state.wmsg = 'Not saved (' + ((e && e.message) || e) + '). Check the name and try again.'; }
    redraw();
  };
  // A saved weapon build onto the bench's weapon: its mods that fit the weapon. c: the companion on the bench.
  const useWeaponBuild = (idx, b) => {
    const w = idx.byId.get(b.weapon);
    if (!w) return false;
    state.weaponId = w.uniqueName; state.wmodsQuery = '';
    state.wmods = slotsFrom(b.mods).map(s => { const m = s && idx.modById.get(s.id); return m && PantheonWeapon.modFits(m, w) ? s : null; });
    state.wbuildId = b.id; state.wname = b.name; state.wmsg = '';
    return true;
  };
  // Open a saved companion weapon build (from the Saved builds tab): on the companion on the bench when it can carry
  // the weapon, else on one of yours that can, else on the first companion that can.
  const openWeaponBuild = b => {
    const idx = buildForgeIndex(), w = idx.byId.get(b.weapon);
    if (!w) return false;
    const can = list().filter(x => C().weaponFits(x, w));
    if (!can.length) return false;
    const mine = mineIds();
    const cur = now(), c = cur && C().weaponFits(cur, w) ? cur : can.find(x => mine.has(x.uniqueName)) || can[0];
    if (!cur || cur.uniqueName !== c.uniqueName) Object.assign(state, { id: c.uniqueName, mods: empty(c), pols: noPols(c), open: null, query: '', buildId: '', name: '', saveMsg: '', core: '', gyro: '' });
    state.from = 'The weapon build “' + b.name + '” on ' + nameOf(c) + '.';
    return useWeaponBuild(idx, b);
  };

  // (Wave G [53], 2026-12-18) A planner build of a beast's claws ("<beast id>#claws") onto the bench: that beast, its
  // claws' slots filled with the build's mods (those that fit). build: { mods: [{ mod, rank }] }.
  const openClaws = (clawsId, build, from) => {
    const idx = buildForgeIndex(), w = idx.byId.get(clawsId), beastId = String(clawsId || '').replace(/#claws$/, '');
    const c = w && list().find(x => x.uniqueName === beastId);
    if (!c) return false;
    const cur = now();
    if (!cur || cur.uniqueName !== c.uniqueName) Object.assign(state, { id: c.uniqueName, mods: empty(c), pols: noPols(c), open: null, query: '', buildId: '', name: '', saveMsg: '', core: '', gyro: '' });
    Object.assign(state, noWeapon(), { weaponId: w.uniqueName });
    state.wmods = Array.from({ length: 8 }, (_, i) => { const s = (build.mods || [])[i]; return s && s.mod && PantheonWeapon.modFits(s.mod, w) ? { id: s.mod.uniqueName, rank: s.rank } : null; });
    state.from = from || '';
    return true;
  };

  // The weapon's part of a companion's bench: for a robot, the weapons it can carry to pick from; then eight slots that
  // take the weapon's mods (PantheonWeapon.modFits), a tray, and its hit worked out with them (PantheonWeapon.computeWeapon).
  function weaponSection(idx, c) {
    const W = PantheonWeapon, num = n => Math.round(n).toLocaleString(PantheonFormat.locale()), beast = isBeast(c);
    if (!Array.isArray(state.wmods) || state.wmods.length !== 8) state.wmods = Array.from({ length: 8 }, (_, i) => (state.wmods || [])[i] || null);
    const out = [];
    const rec = weaponOf(c);
    if (!beast) {
      const choices = weaponChoices(c);
      if (!choices.length) return [];
      const mine = forgeOwnedIds();
      const pick = el('select', { class: 'field', 'aria-label': 'Weapon for ' + nameOf(c), 'data-comp-weapon': '1' }, el('option', { value: '' }, '— pick its weapon —'),
        ...choices.map(w => el('option', { value: w.uniqueName }, w.name + (mine.has(w.uniqueName) ? ' (yours)' : ''))));
      pick.value = rec ? rec.uniqueName : '';
      // A weapon of the same kind keeps the mods that still fit it; others come off.
      pick.addEventListener('change', () => { const w = idx.byId.get(pick.value) || null; state.weaponId = w ? w.uniqueName : ''; state.wmodsQuery = ''; state.wbuildId = ''; state.wmsg = ''; state.wmods = state.wmods.map(s => { const m = s && w && idx.modById.get(s.id); return m && W.modFits(m, w) ? s : null; }); redraw(); });
      out.push(el('h3', { 'data-weapon-for': c.uniqueName }, 'Its weapon'), el('div', { class: 'row-actions' }, pick,
        el('span', { class: 'dim' }, C().kindOf(c) === 'hound' ? 'A Hound carries the Hound weapons.' : /^Helios\b/.test(nameOf(c)) ? 'A Helios carries the Sentinel and MOA weapons, and the Deconstructor, which is its own.' : 'Sentinels and MOAs carry each other\'s weapons; the Deconstructor is the Helios\'s own.')));
      // Saved weapon builds of the weapons it can carry (any companion's: a weapon build names only the weapon).
      if (typeof forgeBuilds !== 'undefined' && forgeBuilds === null && !state.wAsked && typeof loadForgeBuilds === 'function') { state.wAsked = true; loadForgeBuilds().then(redraw); }
      const usable = ((typeof forgeBuilds !== 'undefined' && forgeBuilds) || []).filter(b => { const w = idx.byId.get(b.weapon); return w && C().weaponFits(c, w); });
      if (usable.length) {
        const use = el('select', { class: 'field', 'aria-label': 'Use a saved weapon build', 'data-comp-weapon-build': '1' }, el('option', { value: '' }, 'Use a saved weapon build (' + usable.length + ')…'),
          ...usable.map(b => el('option', { value: b.id }, b.name + ' · ' + ((idx.byId.get(b.weapon) || {}).name || ''))));
        use.value = usable.some(b => b.id === state.wbuildId) ? state.wbuildId : '';
        use.addEventListener('change', () => { const b = usable.find(x => x.id === use.value); if (b && useWeaponBuild(idx, b)) redraw(); });
        out.push(el('div', { class: 'row-actions' }, use));
      }
      if (!rec) { out.push(el('p', { class: 'dim' }, 'Pick the weapon it carries to fit that weapon\'s mods and see its numbers.')); return out; }
    } else if (!rec) return [];
    else out.push(el('h3', { 'data-weapon-for': c.uniqueName, 'data-claws-for': rec.uniqueName }, 'Its claws: ' + rec.name));
    const fits = idx.mods.filter(m => W.modFits(m, rec)).sort((a, b) => a.name.localeCompare(b.name)), fitIds = new Set(fits.map(m => m.uniqueName));
    // A beast's claws: the posture slot over the eight, as in the game's Arsenal (s57), and the postures in the tray.
    const postures = beast ? idx.mods.filter(isPosture).sort((a, b) => a.name.localeCompare(b.name)) : [], postureIds = new Set(postures.map(m => m.uniqueName));
    const rule = { keys: state.wmods.map((_, i) => 'wpn' + i).concat(beast ? ['posture'] : []),
      get: k => (k === 'posture' ? state.wposture : state.wmods[Number(k.slice(3))]) || null,
      set: (k, v) => { if (k === 'posture') state.wposture = v; else state.wmods = state.wmods.map((s, j) => (j === Number(k.slice(3)) ? v : s)); },
      fits: (k, s) => { const m = idx.modById.get(s.id); return !!m && (k === 'posture' ? isPosture(m) : W.modFits(m, rec)); },
      make: id => { const m = (fitIds.has(id) || postureIds.has(id)) && idx.modById.get(id); return m ? { id: m.uniqueName, rank: PantheonBlocks.maxRank(m) } : null; } };
    const dropOn = (to, what) => { if (PantheonBlocks.dropIntoSlots(to, what, rule)) redraw(); };
    // Whether a slot takes what is dragged onto it (it is marked only then).
    const takes = (key, what) => { const v = what.slot != null ? rule.get(what.slot) : what.item != null ? rule.make(what.item) : null; return what.slot !== key && !!v && rule.fits(key, v); };
    const grid = el('div', { class: 'lo-mods comp-mods comp-weapon' + (beast ? ' comp-claws' : '') }, ...state.wmods.map((s, i) => {
      const m = s && idx.modById.get(s.id);
      let inner;
      try { inner = m ? modCard(m, s.rank, { compact: true, width: 118 }) : el('span', { class: 'lo-mod-hole' }); } catch (e) { inner = el('span', { class: 'lo-mod-text' }, m ? m.name : ''); }
      const slot = el('button', { class: 'comp-slot', type: 'button', 'data-weapon-slot': String(i), 'aria-label': (beast ? 'Claws' : rec.name) + ' slot ' + (i + 1) + (m ? ': ' + m.name : ', empty'),
        onclick: () => { if (m) { state.wmods = state.wmods.map((x, j) => (j === i ? null : x)); redraw(); } }, 'aria-description': m ? 'Click or drag it back to the tray to take it off' : 'Drag a mod here, or click one in the tray' }, inner);
      if (m) { modGrows(slot, m, s.rank); dragSource(slot, () => ({ slot: 'wpn' + i, name: m.name, mod: m, rank: s.rank })); }
      dropTarget(slot, { cls: 'bg-drop-ok', accept: what => takes('wpn' + i, what), drop: what => dropOn('wpn' + i, what) });
      return slot;
    }));
    // The posture slot, over the eight (the game's claws screen, s57). Postures change how the beast fights, not its
    // numbers here.
    let postureRow = null, traitBox = null;
    // The claws' UNIQUE TRAIT, shown over their slots as in the game. Neither DE's data nor the wiki has it: each was
    // read in the game's Arsenal (pointing at the trait gives its words). Helminth Charger: s57, 2026-12-04.
    const CLAWS_TRAITS = { 'Helminth Charger': { title: 'Toxic Injection', game: 'Innate +25% Toxic Damage, independent from any other elemental damage types.' } };
    const trait = beast ? CLAWS_TRAITS[nameOf(c)] || CLAWS_TRAITS[c.name] : null;
    if (trait) traitBox = el('div', { class: 'bench-trait', 'data-trait-from': 'game' },
      el('div', { class: 'bench-trait-head' }, el('span', { class: 'bench-trait-icon', 'aria-hidden': 'true' }), 'UNIQUE TRAIT'),
      el('div', { class: 'bench-trait-title' }, trait.title), el('p', { class: 'bench-trait-text' }, trait.game),
      el('p', { class: 'dim bench-trait-src' }, 'In the game\'s own words. Not in the numbers below.'));
    if (beast) {
      const s = state.wposture, m = s && idx.modById.get(s.id);
      let inner;
      try { inner = m ? modCard(m, s.rank, { compact: true, width: 118 }) : el('span', { class: 'lo-mod-hole' }); } catch (e) { inner = el('span', { class: 'lo-mod-text' }, m ? m.name : ''); }
      const slot = el('button', { class: 'comp-slot comp-posture', type: 'button', 'data-weapon-slot': 'posture', 'aria-label': 'Posture' + (m ? ': ' + m.name : ', empty'),
        onclick: () => { if (m) { state.wposture = null; redraw(); } } }, inner);
      if (m) { modGrows(slot, m, s.rank); dragSource(slot, () => ({ slot: 'posture', name: m.name, mod: m, rank: s.rank })); }
      dropTarget(slot, { cls: 'bg-drop-ok', accept: what => takes('posture', what), drop: what => dropOn('posture', what) });
      postureRow = el('div', { class: 'comp-posture-row' }, slot, el('span', { class: 'dim comp-posture-label' }, 'Posture'));
    }
    const tray = modTray({ label: beast ? 'Claws mods and postures' : rec.name + ' mods', items: fits.concat(postures).map(m => ({ id: m.uniqueName, name: m.name, item: m })), taken: new Set(state.wmods.concat([state.wposture]).filter(Boolean).map(s => s.id)),
      query: { get: () => state.wmodsQuery || '', set: v => { state.wmodsQuery = v; } },
      onPick: id => { if (postureIds.has(id)) { dropOn('posture', { item: id }); return; } const free = state.wmods.findIndex(s => !s); if (free >= 0) dropOn('wpn' + free, { item: id }); },
      removable: k => /^wpn\d+$/.test(k) || k === 'posture', onRemove: k => dropOn(null, { remove: k }),
      onRemoveAll: () => { state.wmods = state.wmods.map(() => null); state.wposture = null; redraw(); } });
    const mods = state.wmods.map(s => { const m = s && idx.modById.get(s.id); return m ? { mod: m, rank: s.rank } : null; });
    // (Wave E round 3) The posture's own number is counted with the mods (Persistent's Impact, Protector's Puncture,
    // Frenzied's status duration); how it picks targets is not a number.
    const pm = beast && state.wposture ? idx.modById.get(state.wposture.id) : null;
    if (pm) mods.push({ mod: pm, rank: state.wposture.rank });
    // Hunter Synergy and Mecha Overdrive add a share of your primary weapon's critical or status chance: typed here.
    const pr = state.primary || {}, primaryStats = Number(pr.critChance) > 0 || Number(pr.statusChance) > 0 ? { critChance: (Number(pr.critChance) || 0) / 100, statusChance: (Number(pr.statusChance) || 0) / 100 } : null;
    let r = null, rOn = null;
    try { r = W.computeWeapon({ weapon: rec, mods, conditions: {}, primaryStats }); } catch (e) { r = null; }
    // A mod with a condition (Strain Fever's cysts, a status on the target for Cull the Weak): the hit with it met too.
    try { rOn = W.computeWeapon({ weapon: rec, mods, conditions: { triggered: true, statusTypes: 3 }, primaryStats }); } catch (e) { rOn = null; }
    const base = (() => { try { return W.computeWeapon({ weapon: rec, mods: [], conditions: {} }); } catch (e) { return null; } })();
    const card = (label, value, note) => el('div', { class: 'card' }, el('h2', {}, label), el('div', { class: 'value' }, value), note ? el('div', { class: 'note' }, note) : null);
    const pct = v => Math.round((Number(v) || 0) * 1000) / 10 + '%';
    const avg = r ? (r.averageHit != null ? r.averageHit : r.perShot * (1 + Math.min(1, Number(r.critChance) || 0) * ((Number(r.critMultiplier) || 1) - 1))) : 0;
    const dps = r && !beast ? Number(r.sustainedDps != null ? r.sustainedDps : r.burstDps != null ? r.burstDps : r.dps) : NaN;
    const cards = r ? [
      card('A hit', num(r.perShot), base ? 'its own ' + num(base.perShot) : ''),
      card('Critical chance', pct(r.critChance), 'at ' + (Math.round((Number(r.critMultiplier) || 0) * 100) / 100) + '×'),
      card('Status chance', pct(r.statusChance != null ? r.statusChance : r.procChance)),
      card('A hit, critical hits counted', num(avg))].concat(rOn && r && Math.abs(rOn.perShot - r.perShot) > 1e-6 ? [card('A hit, conditions met', num(rOn.perShot), 'Strain Fever\'s 8 cysts, three kinds of status on the target, and the like')] : []).concat(isFinite(dps) && dps > 0 ? [card('Damage a second', num(dps), W.weaponClass(rec) === 'Melee' ? 'at its attack speed' : 'as the weapon fires, magazine and reload counted')] : []) : [];
    // A robot's weapon can be saved on its own, as a weapon build (Saved builds tab, share codes), apart from this companion.
    let saveRow = null;
    if (!beast) {
      const wname = el('input', { class: 'field field-name', type: 'text', maxlength: '60', placeholder: 'Weapon build name', 'aria-label': rec.name + ' build name', value: state.wname || '' });
      wname.addEventListener('input', () => { state.wname = wname.value; });
      saveRow = el('div', { class: 'row-actions' }, wname,
        el('button', { class: 'btn btn-secondary', type: 'button', 'data-comp-weapon-save': '1', onclick: () => saveWeaponBuild(c, false) }, state.wbuildId ? 'Save weapon build' : 'Save as a weapon build'),
        state.wbuildId ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => saveWeaponBuild(c, true) }, 'Save as new') : null,
        el('span', { class: 'dim', role: 'status' }, state.wmsg || ''));
    }
    let primaryRow = null;
    if (r && (r.needsPrimary.length || primaryStats)) {
      const box = (key, label) => { const b = el('input', { class: 'field field-small', type: 'number', min: '0', max: '1000', step: '0.1', 'aria-label': 'Your primary weapon\'s ' + label + ' in percent', value: pr[key] ? String(pr[key]) : '' });
        b.addEventListener('change', () => { state.primary = Object.assign({}, state.primary, { [key]: Math.max(0, Number(b.value) || 0) }); redraw(); }); return b; };
      primaryRow = el('div', {}, r.needsPrimary.length ? el('p', { class: 'lo-message', role: 'status' }, r.needsPrimary.join(' and ') + ' add a share of your primary weapon\'s chance. Type its modded numbers (from its own page) and the share is counted.') : null,
        el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Your primary weapon: critical chance %'), box('critChance', 'critical chance'), el('span', { class: 'dim' }, 'status chance %'), box('statusChance', 'status chance')));
    }
    out.push(el('div', { class: 'comp-cards' }, ...cards), traitBox, postureRow, grid, tray, primaryRow, saveRow,
      el('p', { class: 'dim' }, beast
        ? 'The claws are the beast\'s own weapon, with slots of their own as in the game: a posture over eight mod slots (Claws mods and its kind\'s; no arcane). The posture changes how the beast picks its targets; its own number (more Impact, Puncture statuses, status duration) is counted. They are saved with this build. Worked out as a melee weapon from the wiki\'s first attack of this beast; how often it attacks is not in the data, so there is no damage a second.'
        : 'The weapon and its mods are saved with this build. Its numbers are the weapon\'s own with these mods, as for any weapon; a Warframe\'s aura and arcanes are not counted on it.'));
    return out;
  }

  function render() {
    const idx = buildForgeIndex(), all = list(), c = now(), parts = [];
    const mine = mineIds();
    const pick = el('select', { class: 'field', 'aria-label': def.words.one }, el('option', { value: '' }, '— ' + def.words.pick + ' —'),
      ...all.map(x => el('option', { value: x.uniqueName }, nameOf(x) + (mine.has(x.uniqueName) ? ' (yours)' : ''))));
    pick.value = state.id;
    // (A weapon the new companion can carry too stays on, with its mods: Sentinels and MOAs share theirs, Hounds theirs.)
    // (2026-12-19, walkthrough B6) One of yours comes on as the Loadout tab puts it on: its built parts (a MOA's core and
    // gyro, a Hound's core and bracket), its Forma and its first config (gearOwnCopy, fromConfig).
    pick.addEventListener('change', () => { const x = all.find(y => y.uniqueName === pick.value) || null, w = state.weaponId ? idx.byId.get(state.weaponId) : null, keep = !!(x && w && C().weaponFits(x, w));
      const held = keep ? { weaponId: state.weaponId, wmods: state.wmods, wposture: state.wposture, wbuildId: state.wbuildId, wname: state.wname, wmsg: state.wmsg } : noWeapon();
      const mine = x ? gearOwnCopy(account && account.arsenal, def.sources, x.uniqueName, C().benchId) : { own: null, cfg: null };
      let left = [];
      if (x && mine.own) {
        const took = [Array.isArray(mine.own.parts) && mine.own.parts.length > 1 ? 'its parts' : '', Array.isArray(mine.own.polarity) && mine.own.polarity.length ? 'its Forma' : '',
          mine.cfg ? 'config ' + (typeof CONFIG_LETTERS !== 'undefined' && CONFIG_LETTERS[mine.cfg.config] || 'A') : ''].filter(Boolean);
        const said = took.length ? ': ' + (took.length > 1 ? took.slice(0, -1).join(', ') + ' and ' + took[took.length - 1] : took[0]) : '';
        try { left = fromConfig(idx, x, mine.cfg, 'Your ' + nameOf(x) + ' from your account' + said + '.', null, { own: mine.own }); }
        catch (e) { left = []; Object.assign(state, { id: pick.value, mods: empty(x), pols: noPols(x), open: null, from: 'Your ' + nameOf(x) + ': its parts and Forma could not be read (' + ((e && e.message) || e) + ').', buildId: '', name: '', saveMsg: '', core: '', gyro: '' }); }
        Object.assign(state, held);
        if (left.length) state.from += ' Left out, since Pantheon does not place them here: ' + left.join(', ') + '.';
      } else Object.assign(state, { id: pick.value, mods: empty(x), pols: noPols(x), open: null, from: '', buildId: '', name: '', saveMsg: '', core: '', gyro: '' }, held);
      redraw(); });
    parts.push(el('div', { class: 'row-actions' }, pick, typeof clearSelection === 'function' ? clearSelection(def.clearId) : null));
    const savedBox = savedList();
    if (!c) {
      parts.push(el('p', { class: 'dim' }, def.words.none));
      if (savedBox) parts.push(savedBox);
      state.openPage = '';
      const beasts = def.link && typeof beastsSection === 'function' ? beastsSection() : null;
      state.wrap = el('div', {}, el('section', { class: 'section comp-forge' }, el('h2', {}, def.words.one), ...parts), beasts);
      return state.wrap;
    }
    if (state.mods.length !== C().slotsOf(c)) state.mods = Array.from({ length: C().slotsOf(c) }, (_, i) => state.mods[i] || null);
    if (state.from) parts.push(el('p', { class: 'dim' }, state.from));
    // Name and save (the helper keeps the build; it is there the next time Pantheon is opened).
    const nameBox = el('input', { class: 'field field-name', type: 'text', maxlength: '60', placeholder: 'Build name', 'aria-label': def.words.one + ' build name', value: state.name });
    nameBox.addEventListener('input', () => { state.name = nameBox.value; });
    parts.push(el('div', { class: 'row-actions' }, nameBox, el('button', { class: 'btn btn-main', type: 'button', 'data-gear-save': def.id, onclick: () => save(false) }, state.buildId ? 'Save' : 'Save build'),
      state.buildId ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => save(true) }, 'Save as new') : null, el('span', { class: 'dim', role: 'status' }, state.saveMsg)));
    if (savedBox) parts.push(savedBox);
    const head = parts.splice(0);   // what is on the bench: over every page
    const slots = state.mods.map(s => { const m = s && modOf(idx, s.id); return m ? { mod: m, rank: s.rank } : null; });
    const kind = C().kindOf(c), G = gear();
    // A MOA's parts: its core and gyro set its three numbers.
    if (kind === 'moa' && G && G.moa && G.moa.base) {
      const sel = (key, table, label) => { const b = el('select', { class: 'field', 'aria-label': label }, el('option', { value: '' }, '\u2014 ' + label.toLowerCase() + ' \u2014'),
        ...Object.keys(table || {}).map(n => { const p = table[n], pc = v => (v > 0 ? '+' : '') + (Math.round(v * 1000) / 10) + '%'; return el('option', { value: n }, n + ' (health ' + pc(p.health) + ', shields ' + pc(p.shields) + ', armour ' + pc(p.armor) + ')'); }));
        b.value = state[key]; b.addEventListener('change', () => { state[key] = b.value; redraw(); }); return b; };
      parts.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Its parts:'), sel('core', G.moa.cores, 'Core'), sel('gyro', G.moa.gyros, 'Gyro')),
        el('p', { class: 'dim' }, 'A MOA starts at ' + G.moa.base.health + ' health, ' + G.moa.base.shields + ' shields and ' + G.moa.base.armor + ' armour; its core and gyro add or take a share of each. The shares shown are those of a MOA before it is gilded; once gilded they count double, and the numbers here are those of a gilded MOA, as the Arsenal in the game shows them. The bracket and the model set its precepts and polarities, not these numbers.'));
    }
    // (s54) A Hound's parts: its core sets its three numbers, its bracket adds or takes a share (kept in the build's
    // "gyro" field, which a Hound has no other use for).
    if (kind === 'hound' && G && G.hound && G.hound.cores) {
      const pc = v => (v > 0 ? '+' : '') + (Math.round(v * 2000) / 10) + '%';
      const sel = (key, table, label, words) => { const b = el('select', { class: 'field', 'aria-label': label }, el('option', { value: '' }, '\u2014 ' + label.toLowerCase() + ' \u2014'),
        ...Object.keys(table || {}).map(n => el('option', { value: n }, n + ' (' + words(table[n]) + ')')));
        b.value = state[key]; b.addEventListener('change', () => { state[key] = b.value; redraw(); }); return b; };
      parts.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Its parts:'), sel('core', G.hound.cores, 'Core', p => 'health ' + p.health + ', shields ' + p.shields + ', armour ' + p.armor),
        sel('gyro', G.hound.brackets, 'Bracket', p => 'health ' + pc(p.health) + ', shields ' + pc(p.shields) + ', armour ' + pc(p.armor))),
        el('p', { class: 'dim' }, 'A Hound takes its health, shields and armour from its core, and its bracket adds or takes a share of each. The shares shown are those of a gilded Hound, as the Arsenal in the game shows them. The model and the stabilizer set its precepts and polarities, not these numbers.'));
    }
    const f = state.frame, known = def.link && (f.health > 0 || f.shields > 0 || f.armor > 0);
    const r = C().evaluate(c, slots, known ? f : null);
    const num = n => Math.round(n).toLocaleString(PantheonFormat.locale());

    // ---- The numbers ----
    const cards = Object.keys(r.stats).map(k => {
      const s = r.stats[k];
      return el('div', { class: 'card' }, el('h2', {}, s.label), el('div', { class: 'value' }, num(s.value)),
        el('div', { class: 'note' }, 'its own ' + num(s.base) + (s.lines.length ? ' · ' + s.lines.join(', ') : ', no mod changes it')));
    });
    if (r.regen) cards.push(el('div', { class: 'card' }, el('h2', {}, 'Health regeneration'), el('div', { class: 'value' }, num(r.regen) + ' a second')));
    if (r.overguard) cards.push(el('div', { class: 'card' }, el('h2', {}, 'Overguard'), el('div', { class: 'value' }, 'up to ' + num(r.overguard)), el('div', { class: 'note' }, 'built up by its hits')));
    if (r.ability) for (const k of ['strength', 'range', 'efficiency', 'duration']) {
      cards.push(el('div', { class: 'card' }, el('h2', {}, 'Ability ' + k), el('div', { class: 'value' }, Math.round(r.ability.values[k] * 100) + '%'),
        el('div', { class: 'note' }, r.ability.lines[k].length ? r.ability.lines[k].join(', ') : 'no mod changes it')));
    }
    // (2026-12-20, weapon-coded abilities B7) Bonewidow's Ironbride with this build's Ability Strength
    // (PantheonAbilities.ironbrideHit), and with Power Donation on the Warframe besides.
    if (r.ability && /^Bonewidow/.test(String(c.name || '')) && typeof PantheonAbilities !== 'undefined' && PantheonAbilities.ironbrideHit && typeof wiki !== 'undefined' && wiki && wiki.abilities) {
      const ib = PantheonAbilities.ironbrideHit(wiki.abilities, r.ability.values.strength), ibPd = PantheonAbilities.ironbrideHit(wiki.abilities, r.ability.values.strength, { powerDonation: true });
      if (ib) cards.push(el('div', { class: 'card', 'data-ironbride': '' }, el('h2', {}, 'Ironbride a hit'), el('div', { class: 'value' }, num(ib.total)),
        el('div', { class: 'note' }, Object.entries(ib.types).map(([t, v]) => num(v) + ' ' + t).join(', ') + ' at ' + Math.round(ib.strength * 100) + '% Strength; ' + num(ibPd.total) + ' with Power Donation on your Warframe (+30%). Assumed: ' + ib.words + ' ',
          el('a', { href: ib.source, target: '_blank', rel: 'noopener noreferrer' }, 'The wiki, read 2026-12-20'))));
    }
    if (c.noNumbers) parts.push(el('p', { class: 'lo-message', role: 'status' }, kind === 'hound' ? 'Choose the core of your Hound above to see its health, shields and armour. Its mods can be fitted and saved either way.' : 'Pantheon has no numbers for this one.'));
    else parts.push(el('div', { class: 'comp-cards' }, ...cards));
    // ---- A beast's own attacks (the wiki's list) ----
    const hits = C().attacksOf(G, c);
    if (hits.length) parts.push(el('h3', {}, 'Its own attacks'), el('div', { class: 'comp-cards' }, ...hits.map(a => el('div', { class: 'card' }, el('h2', {}, a.name), el('div', { class: 'value' }, num(a.total) + ' a hit'),
      el('div', { class: 'note' }, a.types.map(t => num(t.value) + ' ' + t.type).join(', ') + ' \u00b7 critical ' + Math.round(a.critChance * 100) + '% at ' + a.critMultiplier + '\u00d7 \u00b7 status ' + Math.round(a.statusChance * 100) + '% \u00b7 about ' + num(a.average) + ' a hit with critical hits counted')))),
      el('p', { class: 'dim' }, 'Before any mod. Its claws and their mods are on a page of their own. How often it attacks is not in the data, so there is no damage a second.'));
    if (r.needsFrame) parts.push(el('p', { class: 'lo-message', role: 'status' }, 'A Link mod is fitted, and it gives a share of your Warframe\'s numbers. Type them below, or open the companion from a loadout, and its share is counted.'
      + (def.link && typeof frameForgeFrame === 'function' && frameForgeFrame() ? ' (The bars under the mods already take them from ' + frameForgeFrame().name + ' on the Warframe tab.)' : '')));

    // ---- The Warframe's numbers, for the Link mods ----
    if (def.link) {
      const box = (key, label) => { const b = el('input', { class: 'field field-small', type: 'number', min: '0', max: '100000', 'aria-label': 'Your Warframe\'s ' + label, value: String(Math.round(f[key]) || '') });
        b.addEventListener('change', () => { state.frame = Object.assign({}, state.frame, { [key]: Math.max(0, Number(b.value) || 0), name: '' }); redraw(); }); return b; };
      parts.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Your Warframe' + (f.name ? ' (' + f.name + ', from the loadout)' : '') + ', for the Link mods: health'), box('health', 'health'),
        el('span', { class: 'dim' }, 'shields'), box('shields', 'shields'), el('span', { class: 'dim' }, 'armour'), box('armor', 'armour')));
    }

    // ---- The slots ----
    // Drag and drop (redesign, s57), by the shared rule (PantheonBlocks.dropIntoSlots): mods swap between slots, come
    // from the tray under the slots, and go back to it to come off. Every slot takes every mod that fits this one.
    const fitsHere = allMods(idx).filter(m => C().modFits(m, c)).sort((a, b) => a.name.localeCompare(b.name));
    const fitIds = new Set(fitsHere.map(m => m.uniqueName));
    const rule = { keys: state.mods.map((_, i) => 'slot' + i),
      get: k => state.mods[Number(k.slice(4))] || null,
      set: (k, v) => { state.mods = state.mods.map((s, j) => (j === Number(k.slice(4)) ? v : s)); },
      fits: (k, s) => { const m = modOf(idx, s.id); return !!m && C().modFits(m, c); },
      make: id => { const m = fitIds.has(id) && modOf(idx, id); return m ? { id: m.uniqueName, rank: PantheonBlocks.maxRank(m) } : null; } };
    const dropOn = (to, what) => { if (PantheonBlocks.dropIntoSlots(to, what, rule)) { state.open = null; redraw(); } };
    // Laid out as the game's upgrade screen (s57): a companion's ten slots in two rows of five, an Archwing's eight in two
    // rows of four, a Necramech's twelve in three rows of four.
    const grid = el('div', { class: 'lo-mods comp-mods comp-kind-' + C().kindOf(c) }, ...state.mods.map((s, i) => {
      const m = s && modOf(idx, s.id);
      let inner;
      try { inner = m ? modCard(m, s.rank, { compact: true, width: 118 }) : el('span', { class: 'lo-mod-hole' }); } catch (e) { inner = el('span', { class: 'lo-mod-text' }, m ? m.name : ''); }
      // (2026-12-19) The slot's polarity set by Forma (held), named with it and marked over it.
      const held = state.pols[i] || '', heldName = held ? PantheonCapacity.polarityName(held) || held : '';
      const slot = el('button', { class: 'comp-slot' + (state.open === i ? ' sel' : ''), type: 'button', 'data-comp-slot': String(i), 'data-comp-polarity': held, 'aria-label': 'Slot ' + (i + 1) + (heldName ? ' (' + heldName + ')' : '') + (m ? ': ' + m.name : ', empty'),
        onclick: () => { state.open = state.open === i ? null : i; state.query = ''; redraw(); } }, held ? el('span', { class: 'dim comp-slot-pol', title: heldName + ' (Forma)', 'aria-hidden': 'true' }, PantheonCapacity.polarityMark(held) || heldName) : null, inner);
      if (m) { modGrows(slot, m, s.rank); dragSource(slot, () => ({ slot: 'slot' + i, name: m.name, mod: m, rank: s.rank })); }
      dropTarget(slot, { cls: 'bg-drop-ok', accept: what => what.slot !== 'slot' + i, drop: what => dropOn('slot' + i, what) });
      return slot;
    }));
    const tray = modTray({ label: 'Mods', items: fitsHere.map(m => ({ id: m.uniqueName, name: m.name, item: m })), taken: new Set(state.mods.filter(Boolean).map(s => s.id)),
      query: { get: () => state.trayQuery || '', set: v => { state.trayQuery = v; } },
      onPick: id => { const free = state.mods.findIndex(s => !s); if (free >= 0) dropOn('slot' + free, { item: id }); },
      removable: k => /^slot\d+$/.test(k), onRemove: k => dropOn(null, { remove: k }),
      onRemoveAll: () => { state.mods = state.mods.map(() => null); state.open = null; redraw(); } });
    const room = C().kindOf(c) === 'necramech' ? 'A Necramech at rank 40 with an Orokin Reactor has 80.' : 'At rank 30 with an Orokin Reactor it has 60.';
    // (s52) Capacity against its slot polarities: an Archwing's and a Necramech's from the wiki's Warframe table, a
    // companion's from the wiki's companion table. The wiki says which polarities, not which slots.
    const polRow = def.id === 'vehicle' ? ((typeof wiki !== 'undefined' && wiki && wiki.frameSlots && wiki.frameSlots[c.uniqueName]) || null) : (G && G.companions ? G.companions[c.uniqueName] : null);
    const pols = polRow ? (def.id === 'vehicle' ? polRow.mods : polRow.polarities) : null;
    // (2026-12-19) With slot polarities held here (Forma: from your account, a build or an Overframe link, or set below),
    // each mod is costed on its own slot and the item's own polarities go on the slots with none set (fitSlots).
    if (!Array.isArray(state.pols) || state.pols.length !== C().slotsOf(c)) state.pols = C().heldPolarities(state.pols, C().slotsOf(c));
    const heldAny = state.pols.some(Boolean);
    const fit = heldAny ? C().fitSlots(c, slots, state.pols, Array.isArray(pols) ? pols : null) : C().fitCapacity(c, slots, Array.isArray(pols) ? pols : null);
    // The slots' polarities to set (Forma), one box a slot.
    const polPick = el('div', { class: 'row-actions comp-pols', role: 'group', 'aria-label': 'Slot polarities (Forma)' }, el('span', { class: 'dim' }, 'Slot polarities (Forma):'),
      ...state.pols.map((p, i) => { const b = el('select', { class: 'field field-small', 'aria-label': 'Polarity of slot ' + (i + 1), 'data-comp-pol': String(i) }, el('option', { value: '' }, (i + 1) + ': none'),
        ...PantheonCapacity.PICKABLE.map(x => el('option', { value: x }, (i + 1) + ': ' + PantheonCapacity.polarityName(x))));
        b.value = p || ''; b.addEventListener('change', () => { state.pols = state.pols.map((x, j) => (j === i ? b.value : x)); redraw(); }); return b; }));
    const polWords = Array.isArray(pols) ? (pols.length ? pols.map(p => PantheonCapacity.polarityName(p) || p).join(', ') : 'none') : '';
    // What each mod adds (redesign, s57): C the companion's own toughness (health and shields, armour counted as for a
    // Warframe), and for a companion with a Warframe on the Warframe tab, E and H: the energy and health a second it
    // gives that Warframe's loadout (PantheonEconomy: Synth Deconstruct's orbs, Medi-Ray, Equilibrium on the Warframe).
    const tough = (list, link) => { const x = C().evaluate(c, list, link), g = k => (x.stats[k] ? Number(x.stats[k].value) || 0 : 0); return g('health') * (g('armor') + 300) / 300 + g('shields') * 2; };
    const filled = state.mods.map((s, i) => ({ s, i })).filter(x => x.s && modOf(idx, x.s.id));
    const fr = def.link && typeof frameForgeFrame === 'function' ? frameForgeFrame() : null;
    // (Called each time the Upgrades page is shown: the bars need the grid on the page.)
    let barsDrawn = false;
    const bars = () => setTimeout(() => {
      if (!grid.isConnected || !filled.length || barsDrawn) return;
      barsDrawn = true;
      let econ = null;
      try {
        if (fr && typeof PantheonEconomy !== 'undefined' && typeof framePlannerCtx === 'function') {
          const names = state.mods.map(s => { const m = s && modOf(idx, s.id); return m ? m.name : null; });
          econ = PantheonEconomy.slotShares(Object.assign({}, framePlannerCtx(fr), { companionMods: names }), frameForgeEngineBuild(idx), filled.map(x => ({ key: 'comp' + x.i, page: String(x.i), name: modOf(idx, x.s.id).name })));
        }
      } catch (e) { econ = null; }
      // The Link mods take the Warframe's numbers: the ones typed here, else the Warframe tab's (worked out above).
      const fsx = econ && econ.base.measured.detail.frameStats ? econ.base.measured.detail.frameStats.stats : null;
      const link = known ? f : fsx ? { health: Number(fsx.health) || 0, shields: Number(fsx.shield) || 0, armor: Number(fsx.armor) || 0 } : null;
      const toughAll = c.noNumbers ? 0 : tough(slots, link);
      const list = filled.map(x => {
        const e = econ ? econ.list.find(y => y.page === String(x.i)) : null;
        const lost = toughAll ? toughAll - tough(slots.map((y, j) => (j === x.i ? null : y)), link) : 0;
        return { name: modOf(idx, x.s.id).name, page: String(x.i), toughShare: toughAll ? lost / toughAll : null,
          energy: e ? e.energy : null, energyShare: e ? e.energyShare : null, health: e ? e.health : null, healthShare: e ? e.healthShare : null,
          // (s57) Shields and Overguard for the Warframe, from the companion's mods (Overguard only when the loadout gains any).
          shield: e ? e.shield : null, shieldShare: e ? e.shieldShare : null, overguard: e ? e.overguard : null, overguardShare: e && econ.base.overguard > 1e-9 ? e.overguardShare : null };
      });
      const figs = [{ key: 'toughShare', letter: 'C', name: 'Its own toughness' }].concat(econ ? [
        { key: 'energyShare', abs: 'energy', letter: 'E', name: 'Energy for ' + fr.name, unit: 'energy a second', short: '/s' },
        { key: 'healthShare', abs: 'health', letter: 'H', name: 'Health for ' + fr.name, unit: 'health a second', short: '/s' },
        { key: 'shieldShare', abs: 'shield', letter: 'Sh', name: 'Shields for ' + fr.name, unit: 'shields a second', short: '/s' }]
        .concat(econ.base.overguard > 1e-9 ? [{ key: 'overguardShare', abs: 'overguard', letter: 'O', name: 'Overguard for ' + fr.name, unit: 'Overguard a second', short: '/s' }] : []) : []);
      slotBars(grid, list, figs, x => grid.querySelector('[data-comp-slot="' + x.page + '"]'),
        econ ? 'E, H, Sh' + (econ.base.overguard > 1e-9 ? ', O' : '') + ': for the whole loadout with ' + fr.name + ' from the Warframe tab' + (known ? '.' : '; the Link mods take its numbers from there too.') : def.link ? 'Put a Warframe on the Warframe tab to see the energy, health and shields each mod gives it.' : '');
    }, 30);
    // (2026-12-19, walkthrough B6) The capacity bar over the slots, as on the weapon and Laika screens (blocks.js), when
    // the slot polarities are known.
    parts.push(el('h3', {}, 'Mods'), fit.known && typeof capacityBar === 'function' ? capacityBar(fit) : null, grid, tray, polPick,
      fit.known ? el('p', { class: fit.fits ? 'dim' : 'lo-message', role: 'status', 'data-gear-capacity': fit.fits ? 'fits' : 'over', 'data-gear-held': String(fit.held || 0) }, 'Capacity: ' + fit.used + ' of ' + fit.total + ' used, ' + (fit.fits ? fit.remaining + ' to spare.' : (fit.used - fit.total) + ' too many: lower a rank, take a mod out or add a Forma.')
          + (heldAny ? ' ' + fit.held + PantheonFormat.word(fit.held, ' slot has its polarity', ' slots have their polarity') + ' set here (Forma), and each mod is counted on its own slot' + (Array.isArray(pols) ? '; its own slot polarities (' + polWords + ') go on the others, where they fit best' : '') + '.'
            : ' Its own slot polarities: ' + polWords + '. Each mod is counted on its best slot.') + (fit.matched ? ' ' + fit.matched + ' on a matching slot' + (fit.mismatched ? ', ' + fit.mismatched + ' on a clashing one' : '') + '.' : '') + ' ' + room + (heldAny ? '' : ' Set your Forma above to count them.'))
        : el('p', { class: 'dim' }, 'The mods take ' + r.drain + ' capacity before slot polarities. ' + room + ' Pantheon has no slot polarities for it' + (kind === 'moa' || kind === 'hound' ? ' (a MOA\'s and a Hound\'s come from its parts, and the wiki\'s table has none)' : '') + ', so it cannot say whether they fit. Set its slot polarities above to count them.'));

    // ---- Choosing a mod for the open slot ----
    if (state.open != null && state.open < state.mods.length) {
      const i = state.open, cur = state.mods[i], curMod = cur && modOf(idx, cur.id);
      const used = new Set(state.mods.filter((s, j) => s && j !== i).map(s => s.id));
      const fits = allMods(idx).filter(m => C().modFits(m, c) && !used.has(m.uniqueName)).sort((a, b) => a.name.localeCompare(b.name));
      const search = el('input', { class: 'field', type: 'search', placeholder: 'Type a mod name', 'aria-label': 'Find a mod for slot ' + (i + 1), value: state.query });
      const found = el('div', { class: 'lo-pick-list' });
      const put = v => { state.mods = state.mods.map((s, j) => (j === i ? v : s)); if (!v) state.open = null; redraw(); };
      const draw = () => {
        const q = search.value.trim().toLowerCase();
        const rows = fits.filter(m => !q || m.name.toLowerCase().includes(q)).slice(0, 60).map(m => el('button', { class: 'lo-pick no-names', type: 'button',
          onclick: () => put({ id: m.uniqueName, rank: PantheonBlocks.maxRank(m) }) }, itemPicture(m.uniqueName, 's', ''), el('span', {}, el('b', {}, m.name))));
        found.replaceChildren(...(rows.length ? rows : [el('p', { class: 'dim' }, 'No mod by that name fits ' + nameOf(c) + '.')]));
      };
      search.addEventListener('input', () => { state.query = search.value; draw(); });
      draw();
      const rankBox = curMod ? el('input', { class: 'field field-small', type: 'number', min: '0', max: String(PantheonBlocks.maxRank(curMod)), 'aria-label': 'Rank of ' + curMod.name, value: String(cur.rank) }) : null;
      if (rankBox) rankBox.addEventListener('change', () => put({ id: cur.id, rank: Math.max(0, Math.min(PantheonBlocks.maxRank(curMod), Number(rankBox.value) || 0)) }));
      parts.push(el('div', { class: 'lo-side comp-editor' }, el('h3', {}, 'Slot ' + (i + 1) + (curMod ? ': ' + curMod.name : '')),
        curMod ? el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Rank'), rankBox, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => put(null) }, 'Take it out')) : null,
        el('div', { class: 'row-actions' }, search, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { state.open = null; redraw(); } }, 'Close')), found));
    }

    // ---- What the mods do besides, and what is not counted ----
    if (r.other.length) parts.push(plainDetails(def.id + '.other', 'What its other mods do (' + r.other.length + ')', el('ul', { class: 'lo-extra' }, ...r.other.map(o => el('li', {}, el('b', {}, o.mod + ': '), o.lines.join(' ')))),
      el('p', { class: 'dim' }, 'These are the mods\' own words. Pantheon does not turn them into numbers yet.')));
    const own = C().precepts(c, allMods(idx));
    if (own.length) parts.push(plainDetails(def.id + '.precepts', (def.link ? 'Its own precepts (' : 'Its own mods (') + own.length + ')', el('ul', { class: 'lo-extra' }, ...own.map(o => el('li', {}, el('b', {}, o.name + ': '), o.lines.join(' ')))),
      el('p', { class: 'dim' }, 'The mods only ' + nameOf(c) + ' takes, in their own words at the top rank' + (def.link ? '. A companion uses a precept only while its mod is fitted' : '') + '. Pantheon does not turn them into numbers.')));
    parts.push(plainDetails(def.id + '.how', 'How we worked it out', el('p', { class: 'dim' }, 'Each number is its own figure from the game data, times one plus the percent mods that raise it'
      + (def.link ? ' (Enhanced Vitality, Calculated Redirection, Metal Fiber), plus a Link mod\'s share of your Warframe\'s figure. Two things are assumed and not checked against the game: that a Link mod\'s share is not raised by the percent mods, and that the game data\'s figures are the ones the Arsenal shows at your companion\'s rank.'
        : '. Its own figure is the one at full rank: the game data\'s, plus what it gains by ranking up (health, shields and 50 energy). An ability stat starts at 100% and the mods\' percents are added. Checked against the game\'s Arsenal for a Voidrig and an Amesha.')),
      el('p', { class: 'dim' }, 'Capacity: the WARFRAME Wiki lists which polarities its slots carry, not which slots, so every mod is counted where it drains least; the game may hold a mod on a worse slot until you move it.'),
      el('p', { class: 'dim' }, 'Not worked out: ' + (def.link ? 'how often it attacks, what its precepts do in numbers, shield recharge (a beast\'s claws are worked out on a page of their own)' : 'its abilities in numbers, its movement, shield recharge') + '.')));
    // (Looks, step 1) Your copy's saved looks, and those of the weapon it carries when that is yours too.
    const lookPage = () => {
      if (typeof looksSection !== 'function') return null;
      const look = gearOwnCopy(account && account.arsenal, def.sources, c.uniqueName, C().benchId), w = weaponOf(c);
      const armed = w && account && account.arsenal ? account.arsenal.find(a => a.type === w.uniqueName) || null : null, box = el('div', {});
      const draw = () => {
        const onWeapon = !!armed && state.lookOf === 'weapon';
        const pick = (id, name) => el('button', { class: 'world-pick', type: 'button', 'data-look-of': id, 'aria-pressed': String((id === 'weapon') === onWeapon), onclick: () => { state.lookOf = id; draw(); } }, name);
        box.replaceChildren(...[armed ? el('div', { class: 'row-actions', role: 'group', 'aria-label': 'Whose appearance to show' }, pick('', nameOf(c)), pick('weapon', armed.name)) : null].filter(Boolean),
          onWeapon ? looksSection(armed) : looksSection(look.own));
      };
      draw();
      return box;
    };
    // (2026-12-25, asked: "each section should be a separate page") Its own mods and numbers; its weapon (a beast's claws,
    // a robot's Sentinel, MOA or Hound weapon) with slots and numbers of its own; its appearance; your beasts.
    const open = state.openPage || undefined, onBench = def.link ? weaponOf(c) : null;
    state.openPage = '';
    const pages = subTabs('hephaestus.' + def.id, [
      { id: 'mods', label: 'Upgrades', draw: () => { bars(); return parts; } },
      ...(def.link && (!isBeast(c) || onBench) ? [{ id: 'weapon', label: isBeast(c) ? 'Its claws' : onBench ? onBench.name : 'Its weapon', draw: () => weaponSection(idx, c) }] : []),
      { id: 'look', label: 'Appearance', draw: () => [lookPage()] },
      ...(def.link && typeof beastsSection === 'function' && account && (account.beasts || []).length ? [{ id: 'beasts', label: 'Your Kubrows and Kavats', draw: () => [beastsSection()] }] : [])
    ], { open });
    state.wrap = el('section', { class: 'section comp-forge' }, el('h2', {}, nameOf(c)), ...head, pages);
    return state.wrap;
  }

  if (typeof clearPlace === 'function') clearPlace({
    id: def.clearId, page: 'hephaestus', label: 'Hephaestus: ' + def.words.one.toLowerCase() + ' on the bench',
    picked: () => !!state.id, clear,
    pick: async () => {
      const c = list()[0];
      state.id = c ? c.uniqueName : ''; state.mods = empty(c); state.pols = noPols(c);
      forgeOpenTab = def.id;
      const main = document.getElementById('main'); main.dataset.view = ''; show('hephaestus');
    }
  });
  return { state, list, now, redraw, clear, fromConfig, render, openSaved, openWeaponBuild, openClaws, def, nameOf };
}
// On the Saved builds tab: every saved companion, Archwing and Necramech build, beside the weapon and Warframe ones.
// A name opens the build on its own tab (onOpen(tabId) switches to it).
function gearSavedSection(onOpen) {
  const box = el('section', { class: 'section' });
  const draw = () => {
    const benches = [companionBench, vehicleBench], rows = [];
    for (const b of gearBuilds || []) {
      const bench = benches.find(x => x.def.id === b.kind);
      if (!bench) continue;
      const item = bench.list().find(c => c.uniqueName === b.item);
      rows.push(el('tr', {},
        el('td', {}, el('button', { class: 'btn btn-quiet', type: 'button', 'data-gear-row': b.id, onclick: () => { bench.openSaved(b); if (onOpen) onOpen(bench.def.id); } }, b.name)),
        el('td', { class: 'no-names' }, item ? bench.nameOf(item) : 'Not in this game data'), el('td', {}, b.kind === 'vehicle' ? 'Archwing or Necramech' : 'Companion'),
        el('td', {}, (n => n + PantheonFormat.word(n, ' mod', ' mods'))((b.mods || []).filter(Boolean).length)), el('td', {}, formatLocalMinute(b.savedAt))));
    }
    box.replaceChildren(el('h2', {}, 'Companion and vehicle builds (' + rows.length + ')'), rows.length
      ? el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Build'), el('th', {}, 'For'), el('th', {}, 'Kind'), el('th', {}, 'Mods'), el('th', {}, 'Saved')), ...rows))
      : readFailed('gearBuilds') ? el('p', { class: 'dim', role: 'status' }, 'Your saved companion and vehicle builds ' + READ_FAILED_WORDS)
      : el('p', { class: 'dim' }, 'No saved companion or vehicle builds yet. Save one on the Companion tab or the Archwing and Necramech tab.'));
  };
  if (gearBuilds === null) { gearBuilds = []; loadGearBuilds().then(draw); }
  draw();
  return box;
}

const companionBench = gearBench({ id: 'companion', file: 'ExportSentinels', kinds: ['sentinel', 'beast'], robots: true, sources: /^(Sentinels|KubrowPets|MoaPets)$/, link: true, clearId: 'heph-companion',
  words: { one: 'Companion', pick: 'pick a companion', none: 'Pick a Sentinel, a beast, a MOA or a Hound to fit its mods and see its health, shields and armour. A MOA\'s numbers come from its core and gyro, a Hound\'s from its core and bracket.' } });
const vehicleBench = gearBench({ id: 'vehicle', file: 'ExportWarframes', kinds: ['archwing', 'necramech'], sources: /^(SpaceSuits|MechSuits)$/, link: false, clearId: 'heph-vehicle',
  words: { one: 'Archwing or Necramech', pick: 'pick an Archwing or a Necramech', none: 'Pick an Archwing or a Necramech to fit its mods and see its health, shields, armour, energy and ability stats. K-Drives have no numbers: their mods change speed and tricks.' } });
// (The names the loadout screen and the forge use.)
const companionForge = companionBench.state, vehicleForge = vehicleBench.state;
// (2026-12-19, data convergence step 3; found in steps 1-2) A bench filled from the account (your own copy, or a
// loadout's) is that account's: emptied when another account is chosen, so B never shows A's companion. A build of
// your own or a saved one stays.
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { for (const b of [companionBench, vehicleBench]) if (/^(Your |From )/.test(String(b.state.from || ''))) b.clear(); });
function companionForgeList() { return companionBench.list(); }
function companionForgeFromConfig(idx, c, cfg, from, weapon, more) { return companionBench.fromConfig(idx, c, cfg, from, weapon, more); }
function renderCompanionForge() { return companionBench.render(); }
function renderVehicleForge() { return vehicleBench.render(); }

// (s58, plan 39 C) Your Kubrows and Kavats with their genetics, as the account keeps them. The names you gave them
// are not kept by Pantheon.
function beastsSection() {
  const list = (account && account.beasts) || [];
  if (!list.length) return null;
  const traits = t => [t.personality, t.body, t.pattern].filter(Boolean).join(', ') || '-';
  const state = b => [b.puppy ? 'a pup' + (b.puppyDaysLeft ? ' (' + b.puppyDaysLeft + PantheonFormat.word(b.puppyDaysLeft, ' day', ' days') + ' to grow)' : '') : null,
    b.inStasis ? 'in stasis' : null, b.collar ? 'has a collar' : null, b.infested ? 'infested' : null].filter(Boolean).join(', ') || 'awake';
  return el('section', { class: 'section' }, el('h2', {}, 'Your Kubrows and Kavats (' + list.length + ')'),
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' },
      el('tr', {}, el('th', {}, 'Kind'), el('th', {}, 'Sex'), el('th', {}, 'Size'), el('th', {}, 'Shown traits'), el('th', {}, 'Hidden traits'), el('th', {}, 'Imprints left'), el('th', {}, 'Now'), el('th', {}, 'Hatched')),
      ...list.map(b => el('tr', {}, el('td', {}, b.kind || '-'), el('td', {}, b.male ? 'Male' : 'Female'), el('td', {}, b.size == null ? '-' : Math.round(b.size * 100) + '%'),
        el('td', {}, traits(b.dominant || {})), el('td', {}, traits(b.recessive || {})), el('td', {}, b.imprintsLeft == null ? '-' : String(b.imprintsLeft)), el('td', {}, state(b)),
        el('td', {}, b.hatchedAt ? new Date(b.hatchedAt).toLocaleDateString(PantheonFormat.locale()) : '-'))))),
    el('p', { class: 'dim' }, 'Shown traits are what the pet looks like and how it behaves; hidden ones can pass to an imprint\'s offspring. A pet in stasis does not lose loyalty.'));
}
