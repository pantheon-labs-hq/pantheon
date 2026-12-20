// "After a game update" (session s54): what the last game update brought that Pantheon does not understand yet, and
// what may now be out of date. Shown in Mímir > Game data > Checks on Pantheon's data, and as a warning on an
// ability whose hand-written maths is older than a change to it. The answers come from PantheonUpdate
// (app/js/engine/update.js); this file fetches the two game versions' files from the helper and draws them.
// What it sends: requests to Pantheon's own helper on this PC for game files it already holds (/api/gamedata/file).
// Nothing leaves the PC. What it refuses: to say "nothing changed" when there is no older version to compare with.
// Uses main.js (api, el, dataStatus, gameFiles, loadCatalogue, loadWiki, wiki, plainDetails, account), world-tabs.js
// (WORLD_TAB_FACTIONS, WORLD_TAB_MISSIONS), hephaestus.js (forgeBuilds, loadForgeBuilds, buildForgeIndex) and
// omoikane.js (omoikaneBuildList, omoikaneEquippedSaved).
// Three steps, so the middle and the last can be tried without a helper (tests/js/update.tests.js):
//   renderUpdateCheck  fetches (async), then calls
//   updateWork         works everything out from the two versions' files (no fetching, no page), and
//   updateDraw         turns the answers into page nodes.
'use strict';

const UPDATE_FILES = ['ExportWarframes', 'ExportWeapons', 'ExportUpgrades', 'ExportRelicArcane', 'ExportRegions', 'ExportSentinels'];
// pair: the two game versions the answers below belong to. before: the previous version's files, as far as fetched.
// game: PantheonUpdate.abilityChanges; stale: the ones Pantheon has hand-written maths for.
const updateState = { pair: '', before: {}, game: null, items: [], stale: [], asked: '' };

// Everything Pantheon wrote by hand that hangs on an ability's or a Warframe's name.
function updateBook() {
  return PantheonUpdate.ruleBook({
    rules: typeof PantheonAbilities !== 'undefined' ? PantheonAbilities.RULES : null,
    buffs: typeof PantheonLoadout !== 'undefined' ? PantheonLoadout.BUFF_RULES : null,
    kit: typeof PantheonSustainKit !== 'undefined' ? PantheonSustainKit : null,
    passives: typeof PantheonWeapon !== 'undefined' ? PantheonWeapon.FRAME_PASSIVES : null,
    invisible: typeof PantheonNeeds !== 'undefined' ? PantheonNeeds.INVISIBLE_ABILITIES : null,
    // (s57) Arcane Impetus's rules and the Syndicate weapons' radial effects
    impetus: typeof PantheonAbilities !== 'undefined' ? PantheonAbilities.IMPETUS : null,
    syndicate: typeof PantheonAbilities !== 'undefined' ? PantheonAbilities.SYNDICATE_WEAPONS : null
  });
}
// The game version the current one is compared with: the one you asked Pantheon to keep (it stays through any number
// of updates), else the one from just before the newest. { build, kept, at } or null when there is none.
function updateBase() {
  const d = typeof dataStatus !== 'undefined' ? dataStatus : null;
  if (!d || !d.current) return null;
  if (d.kept && d.kept.build && d.kept.build !== d.current.build) return { build: d.kept.build, kept: true, at: Number(d.kept.at) || 0, label: d.kept.snapshot ? String(d.kept.buildLabel || d.kept.build).split('/')[0] : '' };
  return d.current.previousBuild ? { build: d.current.previousBuild, kept: false, at: 0 } : null;
}
function updatePair() {
  const b = updateBase();
  return b ? b.build + '>' + dataStatus.current.build : '';
}
// One file of the previous game version, fetched once for each pair of versions; null when the helper has none.
async function updateBeforeFile(key) {
  const pair = updatePair();
  if (!pair) return null;
  if (updateState.pair !== pair) { updateState.pair = pair; updateState.before = {}; updateState.game = null; updateState.stale = []; }
  if (!(key in updateState.before)) {
    try { updateState.before[key] = await shared('update|' + pair + '|' + key, () => api('/api/gamedata/file?build=' + encodeURIComponent(updateBase().build) + '&key=' + encodeURIComponent(key))); }
    catch (e) { updateState.before[key] = null; }
  }
  return updateState.before[key];
}
// The wiki's side: abilities whose numbers the wiki changed since Pantheon's hand-written work was last gone over.
function updateWikiStale() {
  const w = typeof wiki !== 'undefined' ? wiki : null;
  return w && w.changes ? PantheonUpdate.wikiStale(w.changes, updateBook()) : [];
}
// The game's side, worked out once for each pair of versions, quietly, after the game data is loaded: which abilities
// and passives the update worded differently. Only the Warframes' file of the previous version is fetched for it.
async function updateAfterCatalogue() {
  const pair = updatePair();
  if (!pair || updateState.asked === pair || typeof gameFiles === 'undefined' || !gameFiles || !gameFiles.ExportWarframes) return;
  updateState.asked = pair;
  try {
    const before = await updateBeforeFile('ExportWarframes');
    if (!before) return;
    updateState.game = PantheonUpdate.abilityChanges(before, gameFiles.ExportWarframes);
    // (s57) and the mods, arcanes and weapons whose words changed (the previous version's three files, once a pair)
    const old = {};
    for (const key of ['ExportUpgrades', 'ExportRelicArcane', 'ExportWeapons']) { const f = await updateBeforeFile(key); if (f) old[key] = f; }
    updateState.items = PantheonUpdate.itemChanges(old, gameFiles);
    updateState.stale = PantheonUpdate.stale(updateState.game.concat(updateState.items), updateBook());
  } catch (e) { updateState.game = null; updateState.stale = []; }
}
// The warning an ability's page shows, or ''.
function updateAbilityWarning(name) {
  try { return PantheonUpdate.warningFor(name, updateState.stale, updateWikiStale()); } catch (e) { return ''; }
}
// (s57) The same for a mod, an arcane or a weapon (a mod or arcane page, a hover card), by its name.
function updateItemWarning(name) { return updateAbilityWarning(name); }
// (s57) A Warframe's warnings for its bench: each of its abilities and its passive that changed after Pantheon's own
// maths for it was written. Returns [{ ability, text }].
function updateFrameWarnings(frameName, abilityNames) {
  const out = [];
  for (const a of abilityNames || []) { const t = updateAbilityWarning(a); if (t) out.push({ ability: a, text: t }); }
  try { const p = (updateState.stale || []).find(s => s.kind === 'passive' && s.frame === frameName); if (p) out.push({ ability: frameName + '\'s passive', text: 'The last game update changed this passive. Pantheon\'s own rules for ' + p.parts.join(' and ') + ' were written before that, so they may be out of date.' }); } catch (e) { /* none */ }
  return out;
}
// (s57) Whether the status rules may be out of date: the wiki changed its damage-type table since it was read in.
function updateStatusWarning() {
  const w = typeof wiki !== 'undefined' ? wiki : null;
  return w && w.changes && PantheonUpdate.tableStale(w.changes, 'damage-types') ? 'The WARFRAME Wiki changed its table of damage types and status effects since Pantheon read it. Pantheon\'s status rules were written from the old one, so they may be out of date.' : '';
}

// Every build to work out twice: the builds saved in Hephaestus and the configs on your own weapons, in the saved shape.
async function updateBuildList() {
  const out = [];
  try {
    if (typeof forgeBuilds !== 'undefined' && forgeBuilds === null && typeof loadForgeBuilds === 'function') await loadForgeBuilds();
    const idx = typeof buildForgeIndex === 'function' ? buildForgeIndex() : null;
    if (!idx || typeof omoikaneBuildList !== 'function') return out;
    for (const e of omoikaneBuildList(idx)) {
      try { const saved = e.saved || omoikaneEquippedSaved(idx, e); if (saved) out.push(Object.assign({}, saved, { label: e.label, weapon: e.weapon.uniqueName })); } catch (err) { /* this one build is left out */ }
    }
  } catch (e) { /* no builds to compare */ }
  return out;
}

// Works the whole check out. o: { before (the previous version's files, {} when none is kept), after (the current
// ones), wiki (the snapshot tables, with `changes`), builds (updateBuildList's), names ({ places, factions, missions }) }.
// Returns { haveBefore, kinds, damage, handled, game, stale, wiki, moved, summary }.
function updateWork(o) {
  const U = PantheonUpdate, before = o.before || {}, after = o.after || {};
  const haveBefore = Object.keys(before).length > 0;
  const D = typeof PantheonDamage !== 'undefined' ? PantheonDamage : null;
  const W = typeof PantheonWeapon !== 'undefined' ? PantheonWeapon : null;
  const book = updateBook();
  const r = { haveBefore, kinds: U.newKinds(haveBefore ? before : null, after, o.names || {}), damage: U.damage(after, D, W ? W.DT_TAG : {}), handled: null, game: null, stale: [], moved: null };
  if (haveBefore) {
    const added = {};
    for (const key of UPDATE_FILES) if (before[key] && after[key]) added[key] = PantheonGameData.diffFile(before[key], after[key]).added;
    r.handled = U.handled(added, after, { auditMods: W ? W.auditMods : null, reviewAll: typeof PantheonNeeds !== 'undefined' ? PantheonNeeds.reviewAll : null,
      unknownSlots: D ? D.unknownSlots : null, wiki: o.wiki || null, rules: typeof PantheonAbilities !== 'undefined' ? PantheonAbilities.RULES : null });
    if (before.ExportWarframes && after.ExportWarframes) { r.game = U.abilityChanges(before.ExportWarframes, after.ExportWarframes); r.stale = U.stale(r.game, book); }
    if (o.builds && o.builds.length && W) r.moved = U.buildsMoved(o.builds, before, after, W.computeWeapon);
  }
  r.wiki = o.wiki && o.wiki.changes ? U.wikiStale(o.wiki.changes, book) : [];
  r.summary = U.summary({ haveBefore, kinds: r.kinds, damage: r.damage, handled: r.handled, stale: r.stale, wiki: r.wiki, moved: r.moved });
  return r;
}

const updateJoin = (list, most) => list.slice(0, most).join(', ') + (list.length > most ? ' and ' + (list.length - most) + ' more' : '');
const updateNumber = v => (Math.abs(v) >= 100 ? Math.round(v).toLocaleString(PantheonFormat.locale()) : (Math.round(v * 100) / 100).toLocaleString(PantheonFormat.locale()));

// (s57) The account's things nothing names, with guesses (PantheonNamer); [] without an account or a catalogue.
function updateUnnamed() {
  const model = typeof namerModelNow === 'function' && typeof accountInventory !== 'undefined' && accountInventory ? namerModelNow() : null;
  if (!model || typeof PantheonNamer === 'undefined') return [];
  const names = PantheonAccount.buildNames(catalogue);
  return PantheonNamer.unnamed(model, accountInventory, id => !!names.name(id));
}

// The page nodes for updateWork's answer. versions: { previous, current } (the two game versions' names), or null.
function updateDraw(r, versions) {
  const U = PantheonUpdate, out = [], haveBefore = r.haveBefore, kinds = r.kinds, dmg = r.damage, handled = r.handled, game = r.game, stale = r.stale, wikiList = r.wiki, moved = r.moved;
  out.push(el('p', { role: 'status', 'data-update-check': r.summary.level }, el('b', {}, r.summary.line)));
  if (!haveBefore) out.push(el('p', { class: 'dim' }, 'No older game version is kept on this PC yet, so there is nothing to compare with. After the next game update this also lists what was added, which abilities changed and which of your builds give other numbers.'));
  else if (versions) out.push(el('p', { class: 'dim' }, 'Compared: game version ' + versions.previous + ' with ' + versions.current + '.'));

  // New kinds of thing.
  if (kinds.length) {
    out.push(el('h4', {}, haveBefore ? 'New kinds of thing' : 'Kinds of thing Pantheon has no name for'),
      el('ul', { 'data-update-kinds': String(kinds.length) }, ...kinds.map(k => el('li', {}, el('b', {}, (haveBefore ? 'New ' : 'A ') + k.what + ': ' + k.value), ' (' + k.count + PantheonFormat.word(k.count, ' entry', ' entries') + ', such as ' + updateJoin(k.examples, 3) + '). ', el('span', { class: 'dim' }, k.effect)))));
  }
  // Damage Pantheon has no name for.
  if (dmg.slots.length || dmg.tags.length) {
    out.push(el('h4', {}, 'A new damage type'));
    if (dmg.slots.length) out.push(el('p', { 'data-update-damage': String(dmg.slots.length) }, dmg.slots.length + PantheonFormat.word(dmg.slots.length, ' weapon deals', ' weapons deal') + ' a kind of damage that is newer than this version of Pantheon: ' + updateJoin(dmg.slots.map(s => s.name), 12) + '. It is counted in the hit, but not its weaknesses or its status effect.'));
    if (dmg.tags.length) out.push(el('ul', {}, ...dmg.tags.map(t => el('li', {}, 'Mod text names a damage type Pantheon does not know (' + t.tag + '): ' + t.count + PantheonFormat.word(t.count, ' mod or arcane', ' mods and arcanes') + ', such as ' + updateJoin(t.examples, 4) + '. Those lines are left out of the numbers.'))));
  }
  // What the update added, and how well Pantheon reads it.
  if (handled) {
    const readLine = (row, what) => {
      if (!row || !row.total) return null;
      const v = k => (row.read && row.read[k]) || 0;
      const bits = [row.total + ' new ' + what + PantheonFormat.s(row.total) + '.'];
      if (row.read) bits.push('Read in full: ' + (v('counted') + v('set') + v('handling')) + '. Partly: ' + v('partly') + '. Not counted: ' + v('not counted') + '.');
      if (row.otherKinds) bits.push(row.otherKinds + ' for Warframes, companions and other gear: not checked here.');
      if (row.conditions) bits.push('With a condition Pantheon does not understand: ' + row.conditions.notUnderstood.length + '.');
      const kids = [el('p', {}, bits.join(' '))];
      if (row.cannotRead.length) kids.push(el('details', { class: 'diff' }, el('summary', {}, 'Lines Pantheon cannot read (' + row.cannotRead.length + ')'), el('ul', {}, ...row.cannotRead.slice(0, 100).map(u => el('li', {}, u.count + ' × ' + u.key + ' — ' + u.mods.join(', '))))));
      if (row.conditions && row.conditions.notUnderstood.length) kids.push(el('details', { class: 'diff' }, el('summary', {}, 'Conditions not understood (' + row.conditions.notUnderstood.length + ')'), el('ul', {}, ...row.conditions.notUnderstood.slice(0, 100).map(n => el('li', {}, n)))));
      return kids;
    };
    const mods = readLine(handled.mods, 'mod'), arcs = readLine(handled.arcanes, 'arcane');
    if (mods || arcs || handled.weapons.length || handled.frames.length || handled.other.length) out.push(el('h4', {}, 'What the update added'));
    if (mods) out.push(...mods);
    if (arcs) out.push(...arcs);
    if (handled.weapons.length) {
      // (Only weapons with several attacks have a row in the wiki's attack table, so a missing one says nothing.)
      const lacking = x => { const m = []; if (x.unknownDamage.length) m.push('a damage type Pantheon does not know'); if (x.wiki && !x.wiki.slots) m.push('its class and slot polarities are not in Pantheon\'s wiki tables yet'); if (x.wiki && x.wiki.melee === false) m.push('no heavy, slide or slam numbers yet'); return m; };
      const short = handled.weapons.filter(x => lacking(x).length).length, one = handled.weapons.length === 1;
      out.push(el('p', {}, handled.weapons.length + ' new weapon' + (one ? '. Its' : 's. Their') + ' own numbers come with the game data. ' + (short ? 'Something is missing for ' + (one ? 'it' : short) + ', mostly until Pantheon\'s wiki tables are read again.' : 'The wiki\'s details are there' + (one ? '.' : ' for all of them.'))),
        el('details', { class: 'diff' }, el('summary', {}, 'The new weapons (' + handled.weapons.length + ')'), el('ul', {}, ...handled.weapons.slice(0, 100).map(x => { const m = lacking(x); return el('li', {}, x.name + (m.length ? ' — ' + m.join('; ') : '')); }))));
    }
    if (handled.frames.length) {
      out.push(el('ul', {}, ...handled.frames.map(f => {
        const known = f.abilities.filter(a => a.inTable).length;
        return el('li', {}, el('b', {}, 'New: ' + f.name), '. ' + (f.inTable === null ? 'The ability table was not loaded.' : f.inTable ? 'It is in Pantheon\'s ability table.' : 'It is not in Pantheon\'s ability table yet, so its abilities show no numbers.') +
          (f.abilities.length ? ' Abilities with numbers: ' + known + ' of ' + f.abilities.length + '.' : ''));
      })));
    }
    if (handled.other.length) out.push(el('p', { class: 'dim' }, 'Also added: ' + handled.other.map(x => x[1] + ' in ' + x[0].replace(/^Export/, '')).join(', ') + '. "What changed in the game files" below lists them.'));
  }
  // Abilities the game or the wiki changed.
  if (game && game.length) {
    const KIND = { text: 'description changed', renamed: 'renamed', added: 'added', removed: 'taken out', passive: 'passive changed' };
    out.push(el('h4', {}, 'Abilities the update changed'),
      el('p', { 'data-update-stale': String(stale.length) }, stale.length ? stale.length + PantheonFormat.word(stale.length, ' of them has', ' of them have') + ' maths Pantheon wrote by hand from the old wording. Those are marked, and their pages say so until they are gone over.' : 'None of them has maths Pantheon wrote by hand.'),
      el('details', { class: 'diff', open: stale.length ? '' : null }, el('summary', {}, 'The changes (' + game.length + ')'), el('ul', {}, ...game.slice(0, 200).map(c => {
        const s = stale.find(x => x.kind === c.kind && x.ability === c.ability && (c.kind !== 'passive' || x.frame === c.frame));
        const li = el('li', {}, s ? el('b', {}, '⚠ ') : '', c.frame + (c.ability ? ': ' + c.ability : '') + ' — ' + KIND[c.kind] + (c.kind === 'renamed' ? ' from ' + c.from : ''));
        if (s) li.append(el('div', { class: 'dim' }, 'Written by hand: ' + s.parts.join('; ') + '.'));
        if (c.kind === 'text' || c.kind === 'passive') li.append(el('div', { class: 'dim' }, 'Was: ' + c.from), el('div', { class: 'dim' }, 'Now: ' + c.to));
        return li;
      }))));
  }
  if (wikiList.length) {
    const marked = wikiList.filter(x => x.parts.length);
    out.push(el('h4', {}, 'Abilities the wiki changed'),
      el('p', {}, wikiList.length + PantheonFormat.word(wikiList.length, ' ability has', ' abilities have') + ' other numbers on the wiki than when Pantheon\'s tables were last gone over. ' + (marked.length ? marked.length + ' of them ' + PantheonFormat.word(marked.length, 'has', 'have') + ' maths Pantheon wrote by hand: marked.' : 'None has maths Pantheon wrote by hand, so the numbers shown are the new ones.')),
      el('details', { class: 'diff' }, el('summary', {}, 'The abilities (' + wikiList.length + ')'), el('ul', {}, ...wikiList.slice(0, 200).map(x => {
        const li = el('li', {}, x.parts.length ? el('b', {}, '⚠ ') : '', x.ability);
        if (x.parts.length) li.append(el('div', { class: 'dim' }, 'Written by hand: ' + x.parts.join('; ') + '.'));
        for (const c of x.changes.slice(0, 6)) li.append(el('div', { class: 'dim' }, c));
        return li;
      }))));
  }
  // (s57) What the account holds that the game's lists do not name, with Pantheon's guess from DE's naming.
  const unnamed = typeof updateUnnamed === 'function' ? updateUnnamed() : [];
  if (unnamed.length) {
    const sure = unnamed.filter(u => u.guess && u.guess.sure === 'likely').length;
    out.push(el('h4', {}, 'In your account, not named in the game\'s lists'),
      el('p', { 'data-update-unnamed': String(unnamed.length) }, unnamed.length + PantheonFormat.word(unnamed.length, ' thing you hold has', ' things you hold have') + ' no name in the game\'s item lists, often because they are new. Pantheon guesses from how DE names things it already knows' + (sure ? ' (' + sure + ' likely right, the rest rough)' : '') + '; a guess is shown as one wherever the name appears.'),
      el('details', { class: 'diff' }, el('summary', {}, 'The things (' + unnamed.length + ')'), el('ul', {}, ...unnamed.slice(0, 200).map(u => el('li', {},
        el('b', {}, u.guess ? u.guess.name : u.id.split('/').pop()), ' ×' + u.count.toLocaleString(PantheonFormat.locale()),
        el('span', { class: 'dim' }, ' — ' + (u.guess && u.guess.kind ? u.guess.kind : 'kind not known') + ', ' + (u.guess ? (u.guess.sure === 'likely' ? 'likely' : 'rough guess') : 'no guess') + (u.guess && u.guess.from.length ? ' (' + u.guess.from.slice(0, 3).join('; ') + ')' : '')),
        el('div', { class: 'dim' }, u.id))))));
  }
  // Builds that give other numbers.
  if (moved) {
    const changed = moved.filter(m => m.state === 'moved'), gone = moved.filter(m => m.state === 'gone'), same = moved.filter(m => m.state === 'same').length;
    out.push(el('h4', {}, 'Your builds'),
      el('p', { 'data-builds-moved': String(changed.length) }, moved.length + PantheonFormat.word(moved.length, ' build', ' builds') + ' worked out with the old and the new game data: ' + changed.length + PantheonFormat.word(changed.length, ' gives', ' give') + ' other numbers, ' + same + ' the same' + (gone.length ? ', ' + gone.length + PantheonFormat.word(gone.length, ' uses', ' use') + ' something the game no longer has' : '') + '.'));
    if (gone.length) out.push(el('ul', {}, ...gone.slice(0, 50).map(m => el('li', {}, m.label + ' — no longer in the game data: ' + m.missing.join(', ')))));
    if (changed.length) out.push(el('ul', {}, ...changed.slice(0, 60).map(m => el('li', {}, el('b', {}, m.label), el('div', { class: 'dim' }, m.changes.slice(0, 5).map(c => c.label + ' ' + updateNumber(c.from) + ' → ' + updateNumber(c.to) + ' (' + U.changeText(c) + ')').join(' · '))))),
      changed.length > 60 ? el('p', { class: 'dim' }, '…and ' + (changed.length - 60) + ' more.') : '');
  } else if (haveBefore) out.push(el('h4', {}, 'Your builds'), el('p', { class: 'dim' }, 'No builds to compare. Save a build in Hephaestus, or load your account.'));

  out.push(plainDetails('mimir.update.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'Pantheon keeps the game data of the version before the last update, and one version more when you ask it to ("Keep this version to compare with later"). Everything here compares that older version with the current one, on this PC.'),
    el('p', { class: 'dim' }, 'New mods and arcanes are run through the same readers the build pages use. "Read in full" means every line reaches the numbers; it does not mean the number was checked in the game.'),
    el('p', { class: 'dim' }, 'An ability counts as changed when the game\'s own description of it changed, or when the wiki\'s numbers for it changed. Where Pantheon has maths written by hand for it, that maths was written from the old wording and has to be gone over by a person.'),
    el('p', { class: 'dim' }, 'Your builds are worked out plainly (no Warframe, no conditions set, a riven without its own stats), once with each version\'s weapon and mods. A change under 0.5% is not listed. The wiki\'s tables are the same for both, so only what the game data changed shows here.')));
  return out;
}

// Fetches what the check needs, works it out and draws it into `container`.
async function renderUpdateCheck(container) {
  container.replaceChildren(el('p', { class: 'dim', role: 'status' }, 'Checking…'));
  await loadCatalogue();
  const w = await loadWiki();
  const after = typeof gameFiles !== 'undefined' && gameFiles ? gameFiles : {};
  const before = {};
  if (updatePair()) for (const key of UPDATE_FILES) { const f = await updateBeforeFile(key); if (f) before[key] = f; }
  const builds = Object.keys(before).length ? await updateBuildList() : [];
  const r = updateWork({ before, after, wiki: w, builds, names: {
    // (s57) the names learned from the world state count as known too (world-tabs.js)
    places: typeof PantheonNames !== 'undefined' ? PantheonNames.PLANETS : null,
    factions: typeof WORLD_TAB_FACTIONS !== 'undefined' ? Object.assign({}, WORLD_TAB_FACTIONS, typeof worldTabsLearned === 'function' ? worldTabsLearned().factions : {}) : null,
    missions: typeof WORLD_TAB_MISSIONS !== 'undefined' ? Object.assign({}, WORLD_TAB_MISSIONS, typeof worldTabsLearned === 'function' ? worldTabsLearned().missions : {}) : null } });
  if (r.game) { updateState.game = r.game; updateState.stale = r.stale.concat(PantheonUpdate.stale(updateState.items || [], updateBook())); }
  const base = updateBase();
  container.replaceChildren(...updateDraw(r, r.haveBefore && base ? { previous: (base.label ? base.label + ' (a snapshot)' : base.build) + (base.kept ? ' (the one you kept)' : ''), current: dataStatus.current.build } : null));
}

// The line and button for keeping a game version to compare later ones with. Without it Pantheon holds only the
// version from just before the newest, so the first hotfix after a big update would push out the one from before it.
function updateKeepLine() {
  const d = typeof dataStatus !== 'undefined' ? dataStatus : null;
  if (!d || !d.current) return null;
  const again = () => { if (typeof refreshData === 'function') refreshData(); };
  const ask = (path, button) => async () => { button.disabled = true; try { await api(path, { method: 'POST' }); } catch (e) { /* shown by the next refresh */ } again(); };
  if (d.kept && d.kept.build) {
    const stop = el('button', { class: 'btn btn-quiet', type: 'button' }, 'Stop keeping it');
    stop.addEventListener('click', ask('/api/gamedata/keep/clear', stop));
    const same = d.kept.build === d.current.build;
    return el('p', { 'data-update-kept': d.kept.build }, 'Kept to compare with: game version ' + (d.kept.snapshot ? String(d.kept.buildLabel || d.kept.build).split('/')[0] + ' (a snapshot)' : d.kept.build) + (d.kept.at && typeof formatLocal === 'function' ? ', since ' + formatLocal(d.kept.at) : '') + '. ' +
      (same ? 'It is the version you have now, so there is nothing to compare yet. ' : 'Later versions are compared with it, however many updates follow. '), stop);
  }
  const keep = el('button', { class: 'btn btn-secondary', type: 'button' }, 'Keep this version to compare with later');
  keep.addEventListener('click', ask('/api/gamedata/keep', keep));
  return el('div', { 'data-update-kept': '' }, el('div', { class: 'row-actions' }, keep),
    el('p', { class: 'dim' }, 'Press this before a big update. Everything after it is then compared with the game as it is now, however many hotfixes follow. Without it Pantheon keeps only the version from just before the newest.'));
}

// (2026-12-18, update readiness 1) The older game versions the helper kept by itself when a newer one came (at most
// dataStatus.snapshotCap of them), each with a button that makes it the one compared with.
function updateSnapshotList() {
  const d = typeof dataStatus !== 'undefined' ? dataStatus : null;
  const snaps = d && Array.isArray(d.snapshots) ? d.snapshots : [];
  if (!d || !d.current) return null;
  if (!snaps.length) return el('p', { class: 'dim', 'data-update-snapshots': '0' }, Number(d.snapshotCap) === 0 ? 'Older game versions are not kept by themselves on this PC (switched off).' : 'When a newer game version comes, Pantheon keeps the older one by itself (the newest ' + (Number(d.snapshotCap) || 3) + '). None yet.');
  const keptId = d.kept && d.kept.build;
  const mb = b => (Number(b) / 1048576).toFixed(0) + ' MB';
  return el('div', { 'data-update-snapshots': String(snaps.length) },
    el('p', { class: 'dim' }, 'Older game versions kept by themselves (the newest ' + (Number(d.snapshotCap) || 3) + ' stay):'),
    el('ul', {}, ...snaps.map(x => {
      const label = String(x.buildLabel || x.build).split('/')[0];
      const li = el('li', { 'data-snapshot': x.id }, 'Game version ' + label + (x.at && typeof formatLocal === 'function' ? ', kept ' + formatLocal(x.at) : '') + ' (' + (x.reason || 'kept') + ', ' + mb(x.bytes) + ') ');
      if (x.id === keptId) li.append(el('b', {}, 'compared with now'));
      else {
        const b = el('button', { class: 'btn btn-quiet', type: 'button' }, 'Compare with this one');
        b.addEventListener('click', async () => { b.disabled = true; try { await api('/api/gamedata/keep', { method: 'POST', body: JSON.stringify({ build: x.id }) }); } catch (e) { /* shown by the next refresh */ } if (typeof refreshData === 'function') refreshData(); });
        li.append(b);
      }
      return li;
    })));
}

// The section for Mímir's checks.
function updateCheckSection() {
  const box = el('div', {});
  const button = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    button.disabled = true;
    try { await renderUpdateCheck(box); } catch (e) { box.replaceChildren(el('p', { class: 'dim', title: 'Details: ' + ((e && e.message) || e) }, 'Couldn\'t check the update. Try again.')); }
    button.disabled = false;
  } }, 'Check the update');
  return el('section', { class: 'section' }, el('h3', {}, 'After a game update'),
    el('p', { class: 'dim' }, 'What the last game update brought that Pantheon does not understand yet, and what may now be out of date.'), updateKeepLine(), updateSnapshotList(), button, box);
}
