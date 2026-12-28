// Mímir's search and item pages (plan 22, step 3; docs/planning/22-graphics-ui.md): the search box with its filter
// tabs (All, then the one kind tree's: Equipment, Mods, Arcanes ..., engine/kinds.js), results as pictures, and the picture header of an item's page
// (a mod as its card, an arcane on its device, a relic with its refinement, an enemy with its faction's emblem).
// The page itself (renderMimir, its sub-tabs) and the rest of an item's page (renderItemDetail) are in main.js.
// What is being searched lives in mimirState, so the page can be drawn again without losing it.
'use strict';

// group: a top kind of the one kind tree (PantheonKinds), one of its subs, or "mod:<TAB>", a game mod tab.
const mimirState = { query: '', group: 'all', open: null };   // open: the catalogue row whose page is shown
// The top kind a filter belongs to ('all' for All).
function mimirTopOf(group) {
  if (!group || group === 'all') return 'all';
  if (/^mod:/.test(group)) return 'mods';
  const t = PantheonKinds.TREE.find(x => x.id === group || (x.subs || []).some(s => s.id === group));
  return t ? t.id : 'all';
}

// (Index plan step 4, 2026-12-19) Every index entry opens the item page. The catalogue row for a game id (DE's
// "/Lotus/StoreItems/" form too) or, with no id, a name; null before the game data is loaded or for a thing it lacks.
function itemPageRow(id, name) {
  const byId = typeof catalogueById !== 'undefined' && catalogueById ? catalogueById : null, s = String(id || '');
  const row = byId && s ? byId.get(s) || byId.get(PantheonCodex.idOf(s)) : null;
  if (row || !name || typeof catalogue === 'undefined' || !catalogue) return row || null;
  const want = String(name).toLowerCase();
  // (A Nightwave act can carry a mod's name, Deep Freeze: the thing is meant.)
  const named = r => String(r.name).replace(/<[^>]+>\s*/g, '').toLowerCase() === want;
  return catalogue.find(r => r.category !== 'Nightwave act' && named(r)) || catalogue.find(named) || null;
}
// Opens a thing's item page in Mímir; a thing the game data lacks (or before it is loaded) is searched for by name.
function openItemPage(id, name) {
  const row = itemPageRow(id, name);
  if (typeof goToOpenItem === 'function') goToOpenItem(row, row ? '' : String(name || ''));
}
// A game thing's picture and name as a button that opens its item page (Ganesha's, Seshat's and Lugh's rows, the
// Foundry's and relics' cards). size: the picture's size ('s' by default); label: the name shown (else the row's).
function itemPageName(id, label, size) {
  // (With no id, the name finds the row, for its picture: Lachesis's drops are named only.)
  if (!id && label) { const row = itemPageRow('', label); if (row) id = row.id; }
  const name = String(label || (itemPageRow(id) || {}).name || '').replace(/<[^>]+>\s*/g, '');
  return el('button', { class: 'item-link', type: 'button', title: 'Open ' + name + ' in Mímir', 'data-item-page': String(id || ''),
    onclick: ev => { ev.stopPropagation(); openItemPage(id, name); } }, typeof itemPicture === 'function' && id ? itemPicture(id, size || 's', '') : null, el('span', {}, name));
}
// A small button that opens the item page, for a tile or card that does something else when clicked.
function itemPageButton(id, name) {
  return el('button', { class: 'btn btn-quiet btn-small item-page-btn', type: 'button', 'aria-label': 'Open ' + name + ' in Mímir', title: 'Its page in Mímir',
    onclick: ev => { ev.stopPropagation(); openItemPage(id, name); } }, 'Page');
}

// A hit's name as listed: a relic says its refinement (the export lists each relic four times under one name).
function mimirHitName(row) {
  const r = row.category === 'Relic' ? PantheonGameData.relicRefinement(row.id) : null;
  // DE marks some names with a tag in front ("<ARCHWING> Odonata Prime"): it is left out here.
  return String(row.name).replace(/<[^>]+>\s*/g, '') + (r ? ' (' + r + ')' : '');
}
// The game id whose picture stands for a row: its own; for an enemy (wiki data, no picture) its faction's emblem.
function mimirPictureId(row) {
  if (/^Enemy\b/.test(row.category || '')) return PantheonBlocks.factionEmblemId(PantheonDrops.enemyFaction(row.entry).display);
  return row.id;
}
// (Index plan step 6) A hit is the one codex card (blocks.js codexCard): picture, name, kind, the account's states.
function mimirHit(row, onOpen) {
  return codexCard({ id: row.id, picture: mimirPictureId(row), name: mimirHitName(row), kind: mimirKindText(row), states: mimirStatesOf(row),
    pressed: mimirState.open === row, open: () => onOpen(row), tip: (PantheonKinds.of(row).note ? PantheonKinds.of(row).note + ' ' : '') + row.id });
}
// The states a hit shows: a blueprint says so (a state, not a kind); with an account loaded, the account's own
// (owned, mastered, levelling ...) from the one index (indexStatesOf, main.js) when it is there.
let mimirCatFailed = { at: 0, detail: null };   // the last failed read of the game data (Mimir's search)
function mimirStatesOf(row) {
  const out = typeof indexStatesOf === 'function' ? Object.assign({}, indexStatesOf(row.id)) : {};
  // In a search, a card without "Owned" already says it is not owned: that chip is left to the index's own views.
  delete out.notOwned;
  if (PantheonKinds.isBlueprint(row)) out.blueprint = true;
  // Vaulted (every source a vaulted relic), or vaulted and at Varzia now (Prime Resurgence, until her rotation ends),
  // once the drop tables are read; before that the chip is left off.
  if (typeof dropIndex !== 'undefined' && dropIndex) {
    const v = PantheonDrops.vaultOf(dropIndex, row.matchName || row.name);
    if (v.state === 'vaulted') out.vaulted = true;
    else if (v.state === 'resurgence') out.resurgence = v.until || true;
  }
  return out;
}

// A hit's kind as listed: its leaf in the kind tree ("Primary", "Vehicles"); an enemy's faction.
function mimirKindText(row) {
  const K = PantheonKinds, k = K.of(row), leaf = k.sub ? K.subLabel(k.sub) : K.topLabel(k.top);
  if (/^Enemy\b/.test((row && row.category) || '')) return row.category.replace(/^Enemy \((.*)\)$/, 'Enemy · $1');
  // (2026-12-19) A kind the tree does not know yet says so: "Other (not sorted yet)", the note in the hover of the card.
  return k.unsorted ? 'Other (not sorted yet)' : leaf;
}

// A rank slider under a card: draw(rank) makes the card for that rank.
function mimirRanked(max, draw) {
  const holder = el('div', { class: 'item-card' }, draw(max));
  if (max > 0) {
    const out = el('span', { class: 'dim' }, 'Rank ' + max);
    const slider = el('input', { type: 'range', min: '0', max: String(max), step: '1', value: String(max), 'aria-label': 'Rank shown' });
    slider.addEventListener('input', () => { out.textContent = 'Rank ' + slider.value; holder.firstChild.replaceWith(draw(Number(slider.value))); });
    holder.append(el('label', { class: 'item-rank' }, slider, out));
  }
  return holder;
}

// The top of an item's page: its picture, then its name and kind.
function itemHeader(row) {
  const B = PantheonBlocks, e = row.entry || {};
  let visual, note = null;
  if (row.file === 'ExportUpgrades' && row.list === 'ExportUpgrades') visual = mimirRanked(B.maxRank(e), r => modCard(e, r, { width: 200 }));
  else if (row.category === 'Arcane') visual = mimirRanked(B.arcaneModel(e, 0).maxRank, r => arcaneCard(e, r, { compact: true, width: 150 }));
  else if (row.category === 'Relic') { visual = itemPicture(row.id, 'l', row.name); note = PantheonGameData.relicRefinement(row.id); }
  else if (/^Enemy\b/.test(row.category || '')) {
    const id = mimirPictureId(row);
    visual = id ? itemPicture(id, 'l', PantheonDrops.enemyFaction(row.entry).display) : null;
  }
  else visual = PantheonPictures.pictureUrl(row.id) ? itemPicture(row.id, 'l', row.name) : null;
  // (s57) A mod, arcane or weapon the last game update reworded after Pantheon's own rules for it were written.
  const name = String(row.name).replace(/<[^>]+>\s*/g, ''), stale = typeof updateItemWarning === 'function' ? updateItemWarning(name) : '';
  return el('div', { class: 'item-head' }, visual,
    el('div', { class: 'item-head-text' }, el('h3', {}, name), el('p', { class: 'dim', 'aria-description': row.id }, row.category + (note ? ' · ' + note : '')),
      stale ? el('p', { role: 'status', 'data-stale-item': name }, '⚠ ' + stale) : null,
      // (Plan 56) Ask the local AI about this item (no button while the AI is off).
      typeof askAboutButton === 'function' ? askAboutButton({ kind: 'item', name, facts: [{ what: 'Kind', value: row.category }].concat(mimirCardNumbers(row)) }) : null));
}

// Damage types as chips with their icons (a type the icon set lacks is written as text).
function damageChips(label, types) {
  return el('p', { class: 'chip-row' }, el('strong', {}, label), ...(types.length ? types.map(t => (PantheonPictures.damageUrl(t) ? damageChip(t) : el('span', {}, t))) : [el('span', { class: 'dim' }, 'nothing')]));
}

// Before anything is typed: every kind of thing as a card with how many there are, its narrower kinds one press away.
let mimirKindCounts = null;   // { cat, counts }: counted once for each reading of the game data
function mimirKinds(pick) {
  const G = PantheonGameData, K = PantheonKinds;
  if (catalogue && (!mimirKindCounts || mimirKindCounts.cat !== catalogue)) mimirKindCounts = { cat: catalogue, counts: G.groupCounts(catalogue, '') };
  const counts = catalogue ? mimirKindCounts.counts : null;
  return el('div', { class: 'mm-kinds' }, ...G.GROUPS.filter(g => g.id !== 'all').map(g => el('section', { class: 'figure mm-kind' },
    el('button', { class: 'mm-kind-open', type: 'button', onclick: () => pick(g.id) }, el('b', {}, g.label), counts ? el('span', { class: 'dim' }, PantheonFormat.num(counts[g.id] || 0)) : null),
    K.subsOf(g.id).length ? el('div', { class: 'mm-kind-subs' }, ...K.subsOf(g.id).filter(s => !counts || counts[s.id]).map(s => el('button', { class: 'filter-tab', type: 'button', title: s.note, onclick: () => pick(s.id) }, s.label))) : null)));
}

// The Search sub-tab: the box, the filter tabs with how many each holds, the opened item, the results.
function mimirSearchTab() {
  const G = PantheonGameData, S = mimirState;
  const input = el('input', { class: 'field', type: 'search', placeholder: 'Search items, mods, relics, enemies…', 'aria-label': 'Search game data' });
  input.value = S.query;
  const filters = el('div', { class: 'filter-tabs', role: 'group', 'aria-label': 'Kind of thing' });
  const subFilters = el('div', { class: 'filter-tabs filter-subtabs', role: 'group', 'aria-label': 'Narrower kind' });
  const count = el('p', { class: 'dim', role: 'status' });
  const detail = el('div', {});
  const results = el('div', { class: 'mm-results ars-grid', role: 'list', 'aria-label': 'Found' });
  const clearSpot = clearSelectionSpot('mimir');
  let turn = 0;
  const open = row => {
    S.open = row;
    clearSpot.refresh();
    detail.replaceChildren(renderItemDetail(row));
    for (const c of results.querySelectorAll('.codex-card')) { if (c.dataset.item === row.id) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current'); }
    detail.scrollIntoView({ block: 'nearest' });
  };
  const drawFilters = counts => {
    filters.replaceChildren(...G.GROUPS.map(g => {
      const n = counts ? counts[g.id] : null;
      const b = el('button', { class: 'filter-tab', type: 'button', 'aria-pressed': String(mimirTopOf(S.group) === g.id), onclick: () => { S.group = g.id; run(); } }, g.label,
        n == null ? null : el('span', { class: 'subtab-count' }, PantheonFormat.num(n)));
      if (n === 0 && mimirTopOf(S.group) !== g.id) b.disabled = true;
      return b;
    }));
    // (Index plan step 2) The picked kind's narrower kinds: Equipment's (Warframes, Primary ... Railjack), Resources'
    // (Resources, Components, Ayatan, Misc), and the game's own mod tabs under Mods.
    const top = mimirTopOf(S.group), K = PantheonKinds;
    const subs = top === 'mods' ? K.MOD_TABS.filter(t => t !== 'DUPLICATES' && t !== 'INCOMPLETE').map(t => ({ id: 'mod:' + t, label: t === 'ALL' ? 'All mods' : K.modTabLabel(t) }))
      : K.subsOf(top).length ? [{ id: top, label: 'All ' + K.topLabel(top).toLowerCase() }].concat(K.subsOf(top)) : [];
    subFilters.hidden = !subs.length;
    subFilters.replaceChildren(...subs.map(g => {
      const n = counts ? counts[g.id === top ? top : g.id] : null, on = S.group === g.id || (g.id === 'mod:ALL' && S.group === 'mods');
      const b = el('button', { class: 'filter-tab', type: 'button', 'aria-pressed': String(on), title: g.note || '', onclick: () => { S.group = g.id; run(); } }, g.label,
        n == null ? null : el('span', { class: 'subtab-count' }, PantheonFormat.num(n)));
      if (n === 0 && !on) b.disabled = true;
      return b;
    }));
  };
  const run = async () => {
    const mine = ++turn;
    clearSpot.refresh();
    if (!S.query.trim() && S.group === 'all') {
      drawFilters(null);
      count.textContent = ''; filters.hidden = true;   // the cards below are the same choice
      results.replaceChildren(mimirKinds(id => { S.group = id; run(); }));
      return;
    }
    filters.hidden = false;
    // (2026-12-19, resilience) After a failed read of the game data a redraw does not ask again at once: for 15 s
    // the results say it couldn't be read, with Try again.
    const failed = msg => { count.textContent = ''; results.replaceChildren(panelState({ state: 'error', text: msg, detail: mimirCatFailed.detail, retry: () => { mimirCatFailed = { at: 0, detail: null }; run(); } })); };
    if (!catalogue && mimirCatFailed.at && Date.now() - mimirCatFailed.at < 15000) { failed('The game data couldn\u2019t be read. Pantheon tries again shortly.'); return; }
    if (!catalogue) count.textContent = 'Loading game data…';
    let cat = null;
    try { cat = await loadCatalogue(); }
    catch (e) { if (mine === turn) { mimirCatFailed = { at: Date.now(), detail: e }; failed('The game data couldn\u2019t be read. Pantheon tries again shortly.'); } return; }
    if (mine !== turn) return;   // a newer search has started
    if (!cat) { failed('There is no game data yet: it is read when the helper has it.'); return; }
    mimirCatFailed = { at: 0, detail: null };
    const counts = G.groupCounts(cat, S.query), total = counts[S.group] || 0, hits = G.search(cat, S.query, 100, S.group);
    drawFilters(counts);
    count.textContent = !total ? 'Nothing found' + (S.group !== 'all' && counts.all ? ' here: ' + PantheonFormat.num(counts.all) + ' under All.' : '.')
      : total > hits.length ? 'Showing the first ' + hits.length + ' of ' + PantheonFormat.num(total) + '. Type more of the name to narrow it down.' : PantheonFormat.num(total) + (total === 1 ? ' found.' : ' found.');
    // The four refinements of one relic follow each other in the export's order of ids: put them Intact to Radiant.
    const step = r => ['Intact', 'Exceptional', 'Flawless', 'Radiant'].indexOf(G.relicRefinement(r.id));
    hits.sort((x, y) => (x.category === 'Relic' && y.category === 'Relic' && x.name === y.name ? step(x) - step(y) : 0));
    results.replaceChildren(...hits.map(h => mimirHit(h, open)));
  };
  let timer = null;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { S.query = input.value; run(); }, 250); });
  if (S.open) detail.replaceChildren(renderItemDetail(S.open));
  run();
  return [el('p', { class: 'dim' }, 'Pick a name to see where it drops and what it does.'), input, filters, subFilters, el('div', { class: 'row-actions' }, count, clearSpot), detail, results];
}

// ---- The item page below its header (plan 22 step 3, the rest; s48) ----
// A weapon's own numbers from the game files: its damage by type as chips, and crit, status, speed and mastery rank.
function mimirWeaponNumbers(row) {
  const e = row.entry || {}, dmg = Array.isArray(e.damagePerShot) ? e.damagePerShot.map(Number) : null;
  if (!dmg || !(Number(e.totalDamage) > 0) || typeof PantheonWeapon === 'undefined') return [];
  const types = PantheonWeapon.TYPES, n = v => PantheonFormat.num(Math.round(v * 10) / 10);
  const chips = types.map((t, i) => (dmg[i] > 0 ? (PantheonPictures.damageUrl(t) ? damageChip(t, n(dmg[i])) : el('span', {}, t + ' ' + n(dmg[i]))) : null)).filter(Boolean);
  const pct = v => (Math.round(Number(v) * 1000) / 10) + '%';
  const facts = [e.criticalChance != null ? 'Critical chance ' + pct(e.criticalChance) : '', e.criticalMultiplier != null ? 'critical multiplier ' + (Math.round(e.criticalMultiplier * 100) / 100) + '\u00d7' : '',
    e.procChance != null ? 'status chance ' + pct(e.procChance) : '', e.fireRate != null ? (e.productCategory === 'Melee' ? 'attack speed ' : 'fire rate ') + (Math.round(e.fireRate * 100) / 100) : '',
    e.magazineSize ? 'magazine ' + e.magazineSize : '', e.reloadTime ? 'reload ' + (Math.round(e.reloadTime * 10) / 10) + ' s' : '', e.masteryReq ? 'Mastery Rank ' + e.masteryReq : ''].filter(Boolean);
  // (Redesign, s57) The damage as one bar split by type, and the weapon's numbers as small figures.
  const C = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
  const split = types.map((t, i) => ({ label: t, value: Math.round(dmg[i] * 10) / 10 })).filter(p => p.value > 0);
  const fig = (name, value) => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, name), el('div', { class: 'figure-value' }, value));
  const figs = [e.criticalChance != null ? fig('Critical chance', pct(e.criticalChance)) : null, e.criticalMultiplier != null ? fig('Critical multiplier', (Math.round(e.criticalMultiplier * 100) / 100) + '\u00d7') : null,
    e.procChance != null ? fig('Status chance', pct(e.procChance)) : null, e.fireRate != null ? fig(e.productCategory === 'Melee' ? 'Attack speed' : 'Fire rate', String(Math.round(e.fireRate * 100) / 100)) : null,
    e.magazineSize ? fig('Magazine', String(e.magazineSize)) : null, e.reloadTime ? fig('Reload', (Math.round(e.reloadTime * 10) / 10) + ' s') : null, e.masteryReq ? fig('Mastery Rank', String(e.masteryReq)) : null].filter(Boolean);
  return [el('p', { class: 'chip-row' }, el('strong', {}, 'Damage a hit, no mods'), ...chips, el('span', { class: 'dim' }, '(' + n(Number(e.totalDamage)) + ' in all)')),
    C && split.length > 1 ? C.stackedBar(split, { label: 'Damage a hit by type' }) : null,
    figs.length ? el('div', { class: 'figures' }, ...figs) : facts.length ? el('p', {}, facts.join(' \u00b7 ') + '.') : null];
}
// What the Foundry builds it from, and what it goes into, with pictures. The recipes are the game's own.
let mimirRecipesFor = null, mimirRecipes = null, mimirUsedIn = null;
function mimirRecipeParts(row) {
  if (typeof PantheonGoals === 'undefined' || !gameFiles || !gameFiles.ExportRecipes) return [];
  if (mimirRecipesFor !== catalogueBuild) {
    const list = gameFiles.ExportRecipes.ExportRecipes || [];
    mimirRecipes = PantheonGoals.recipeIndex(list);
    mimirUsedIn = new Map();
    for (const r of list) for (const g of (r && r.ingredients) || []) { const k = PantheonGoals.plainId(g.ItemType); if (!mimirUsedIn.has(k)) mimirUsedIn.set(k, []); mimirUsedIn.get(k).push(r); }
    mimirRecipesFor = catalogueBuild;
  }
  const out = [], id = PantheonGoals.plainId(row.id), name = x => (typeof ganeshaName === 'function' ? ganeshaName(x) : PantheonLabels.name(x));
  // (Index plan step 4) Each part opens its own item page.
  const chip = (x, count) => el('span', { class: 'need-chip', role: 'listitem' }, itemPageName(x, name(x) + (count > 1 ? ' \u00d7' + PantheonFormat.num(Number(count)) : ''), 's'));
  const recipe = (mimirRecipes.byResult.get(id) || [])[0];
  if (recipe) {
    out.push(el('h3', {}, 'Built from'), el('div', { class: 'need-chips', role: 'list' }, chip(recipe.uniqueName, 1), ...(recipe.ingredients || []).map(g => chip(PantheonGoals.plainId(g.ItemType), g.ItemCount))),
      el('p', { class: 'dim' }, [recipe.buildPrice ? PantheonFormat.num(Number(recipe.buildPrice)) + ' credits' : '', recipe.buildTime ? PantheonGoals.duration(recipe.buildTime) + ' to build' : '', recipe.num > 1 ? 'makes ' + recipe.num : ''].filter(Boolean).join(' \u00b7 ') + '. Set it as a goal in Ganesha to see what you still need.'));
  }
  const used = (mimirUsedIn.get(id) || []).map(r => PantheonGoals.plainId(r.resultType)).filter((x, i, all) => all.indexOf(x) === i);
  if (used.length) out.push(el('h3', {}, 'Used to build'), el('div', { class: 'need-chips', role: 'list' }, ...used.slice(0, 24).map(x => chip(x, 1)), used.length > 24 ? el('span', { class: 'dim' }, 'and ' + (used.length - 24) + ' more') : null));
  return out;
}

// ---- Your copy (index plan step 3, 2026-12-19) ----
// The item page's section about the player's own copy: owned (how many), each copy's rank, Forma and mastery, the
// saved builds that use it, and Set as a goal. What counts as owned and mastered is the engine's one rule
// (PantheonProgress.copyOf, engine/progress.js). Saved builds are read once a page (the helper's three lists).
let mimirBuildsRead = null;   // a promise of [{ kind, b, name, kindName }] (goToReadBuilds, main.js)
let mimirCopyNote = '';       // what the last Set as a goal did, shown once
function mimirYourCopy(rowIn) {
  const row = rowIn && typeof rowIn === 'object' ? rowIn : { id: '', name: 'Unknown item' };
  const box = el('section', { class: 'section mimir-copy', 'data-your-copy': '1' }, el('h3', {}, 'Your copy'));
  if (typeof account === 'undefined' || !account) { box.append(el('p', { class: 'dim' }, 'Load your account in Inventory to see your copy here.')); return box; }
  const P = typeof PantheonProgress !== 'undefined' ? PantheonProgress : null;
  const c = P && P.copyOf ? P.copyOf(account, row.id, row) : null;
  const facts = [];
  if (c) {
    facts.push(c.owned ? 'You have ' + (c.count > 1 ? PantheonFormat.num(c.count) : 'it') + (c.count > 1 && c.copies.length ? ' copies' : '') + '.' : c.builtBefore ? 'Not owned now. You have had one (it has mastery from before).' : 'You don\'t have it.');
    for (const x of c.copies) facts.push((x.custom ? '\u201c' + x.custom + '\u201d: rank ' : c.copies.length > 1 ? 'A copy: rank ' : 'Rank ') + x.rank + ' of ' + x.max + (x.forma ? ', ' + x.forma + ' Forma' : '') + (x.mastered ? ', mastered' : '') + '.');
    if (c.masterable && !c.copies.length) facts.push(c.mastered ? 'Mastered.' : c.rank > 0 ? 'Levelled to rank ' + c.rank + ' before, not mastered.' : 'Not mastered yet.');
  }
  const states = c ? c.states || {} : {};
  if (P && P.copyOf && typeof PantheonStates !== 'undefined') {
    const ids = PantheonStates.ordered(Object.keys(states).filter(k => states[k]));
    if (ids.length) box.append(el('div', { class: 'cx-chips mimir-copy-chips' }, ...ids.map(id => el('span', { class: 'cx-chip cx-tone-' + ((PantheonStates.info(id) || {}).tone || 'dim') }, PantheonStates.chipText(id, states[id])))));
  }
  box.append(...facts.map(f => el('p', {}, f)));
  // The saved builds that use it (its own builds, or builds that carry it as a mod or arcane).
  const builds = el('div', { class: 'mimir-copy-builds' }, el('p', { class: 'dim' }, 'Looking for your saved builds\u2026'));
  box.append(builds);
  if (!mimirBuildsRead && typeof goToReadBuilds === 'function') mimirBuildsRead = goToReadBuilds().finally(() => setTimeout(() => { mimirBuildsRead = null; }, 30000));
  (mimirBuildsRead || Promise.resolve([])).then(list => {
    const uses = mimirBuildsUsing(list, row.id);
    builds.replaceChildren(uses.length ? el('p', {}, el('strong', {}, 'Saved builds that use it: '), ...uses.slice(0, 12).map((x, i) => el('span', {}, i ? ', ' : '',
      el('button', { class: 'btn btn-quiet btn-small', type: 'button', onclick: () => { if (typeof goToOpenBuild === 'function') goToOpenBuild(x); } }, x.name)))) : el('p', { class: 'dim' }, 'No saved build uses it.'));
  }, e => builds.replaceChildren(panelState({ state: 'error', text: 'Couldn\u2019t read your saved builds, so the ones that use it aren\u2019t shown.', detail: e,
    retry: () => { mimirBuildsRead = null; const again = mimirYourCopy(row); box.replaceWith(again); } })));
  // Set as a goal (Ganesha): any item can be one.
  if (!c || !c.owned || c.masterable) {
    const note = el('span', { class: 'dim', role: 'status' }, mimirCopyNote); mimirCopyNote = '';
    box.append(el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
      try {
        await postJson('/api/goals/save', { id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), item: PantheonGoals.plainId(row.id), count: 1 });
        note.textContent = String(row.name).replace(/<[^>]+>\s*/g, '') + ' is now a goal in Ganesha.';
        if (typeof ganeshaGoals !== 'undefined') ganeshaGoals = null;
      } catch (e) { note.replaceChildren(typeof plainProblem === 'function' ? plainProblem('Couldn\'t save the goal.', e) : 'Couldn\'t save the goal.'); }
    } }, 'Set as a goal'), note));
  }
  return box;
}
// (2026-12-27) A star chart place's own part of its page: its mission, who is met there at what level, and what the drop
// tables say it gives, by rotation. A place's hidden caches and extra rewards are tables of their own and say so.
function mimirPlaceParts(row) {
  const e = row.entry || {}, planet = String(e.systemName || ''), low = Number(e.minEnemyLevel), high = Number(e.maxEnemyLevel);
  const what = [typeof worldTabsMission === 'function' ? worldTabsMission(row.id) : '', typeof worldTabsFaction === 'function' ? worldTabsFaction(row.id) : '',
    low > 0 && high >= low ? 'level ' + low + ' to ' + high : ''].filter(Boolean);
  const out = [el('p', {}, [planet].concat(what).filter(Boolean).join(' · ') || 'A place on the star chart.'), el('h3', {}, 'What it gives')];
  if (!dropIndex) {
    if (dropsMissing) return out.concat(dropTablesMissingPanel('what it gives'));
    if (lazyState('drops') !== 'failed') loadDrops().catch(() => { /* the page says so when drawn again */ });
    return out.concat(panelState(lazyState('drops') === 'failed' ? { state: 'error', text: 'The drop tables couldn\u2019t be read, so what it gives isn\u2019t shown.' } : { state: 'loading', text: 'Reading the drop tables\u2026' }));
  }
  const rows = PantheonDrops.givenAt(dropIndex, row.name, planet), num = v => v.toLocaleString(PantheonFormat.locale());
  if (!rows.length) return out.concat(panelState({ state: 'empty', text: 'The drop tables list no rewards for this place.' }));
  const parted = new Set(rows.map(r => r.part)).size > 1;
  return out.concat(el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Item'), parted ? el('th', {}, 'From') : null, el('th', {}, 'Rotation'), el('th', {}, 'Amount'), el('th', {}, 'Chance')),
    ...rows.map(r => el('tr', {}, el('td', {}, itemPageName('', r.item, 's')), parted ? el('td', {}, r.part) : null, el('td', {}, r.rotation), el('td', {}, r.amount > 1 ? '\u00d7' + num(r.amount) : ''), el('td', {}, Math.round(r.chance * 100) / 100 + '%'))))));
}
// (2026-12-27) How a thing is got beside its drops, in the words Goals uses (ganeshaSold, ganeshaOtherWays): who sells
// it, the dojo's research, the Market, a quest. For a thing that is built, the same of its blueprint. dropped:
// the page lists drops for it. The page said "It's
// probably bought, built or a reward" of things whose shop and price Goals and Metis knew.
function mimirWaysPart(row, dropped) {
  const box = el('div', { 'data-item-ways': row.id });
  const fill = () => {
    if (typeof cephalonRecipes === 'function') cephalonRecipes();   // the recipe index, shared with Ganesha
    const id = PantheonGoals.plainId(row.id), recipe = ganeshaIndex && (ganeshaIndex.byResult.get(id) || [])[0], out = [];
    const put = (label, text) => { if (text && !out.some(x => x[1] === text)) out.push([label, text]); };
    // A Lich's, a Sister's or a Coda's weapon is won: told in the weapon planner's words.
    if (/^(Kuva|Tenet|Coda) /.test(row.name) && typeof plannerWhereFrom === 'function') put('', plannerWhereFrom({ name: row.name, uniqueName: id }).replace(/ Needs Mastery Rank \d+\.$/, '').replace(/\.$/, ''));
    if (!out.length) put('', ganeshaSold(id));
    if (recipe) { const plan = PantheonGoals.plainId(recipe.uniqueName); put('Its blueprint: ', [ganeshaSold(plan), ganeshaDrops(plan).replace(' (click its name for all)', '')].filter(Boolean).join('. Drops: ')); }
    put('', ganeshaIndex ? ganeshaOtherWays(id) : '');
    const how = ganeshaHowTo(id);
    box.replaceChildren(...out.map(([label, text]) => el('p', {}, label ? el('strong', {}, label) : null, text + '.')), ...(how && how.text ? [ganeshaWikiLine('From the wiki', how.text)] : []));
    if (!box.childNodes.length && !dropped) box.append(el('p', { class: 'dim' }, 'Pantheon\'s shop, dojo and quest lists have nothing on it either.'));
  };
  // The tables are read once a visit; the page is not kept waiting for them.
  const ask = [[ganeshaMarket, loadGaneshaMarket], [ganeshaResearch, loadGaneshaResearch], [ganeshaGameShops, loadGaneshaGameShops]].filter(x => x[0] === null).map(x => x[1]());
  const wait = ask.length || ganeshaVendors === null || ganeshaAcqFile === null || ganeshaPending.size;
  if (wait) Promise.all(ask.concat(ganeshaTablesRead())).then(fill).catch(() => { /* the page stands without them */ });
  else fill();
  return box;
}
// The saved builds ([{ kind, b }]) that use a game id: built on it, or carrying it in a slot. Pure; tested.
function mimirBuildsUsing(list, id) {
  const plain = PantheonCodex.idOf(id), store = PantheonCodex.storeIdOf(plain);
  if (!plain) return [];
  return (list || []).filter(x => { const s = JSON.stringify(x && x.b || {}); return s.includes('"' + plain + '"') || s.includes('"' + store + '"'); });
}

// Plan 22 rule 2: Mimir's search back to its start: no item page open, nothing typed, every kind.
function mimirClear() {
  mimirState.open = null; mimirState.query = ''; mimirState.group = 'all';
  const main = typeof document !== 'undefined' ? document.getElementById('main') : null;
  if (main && typeof show === 'function' && typeof current !== 'undefined' && current === 'mimir') { main.dataset.mimir = ''; main.dataset.view = ''; show('mimir'); }
}
if (typeof clearPlace === 'function') clearPlace({
  id: 'mimir', page: 'mimir', label: 'Mimir: the item page that is open, the search words and the kind',
  picked: () => !!mimirState.open || !!String(mimirState.query || '').trim() || mimirState.group !== 'all',
  clear: mimirClear,
  pick: async () => {
    const cat = await loadCatalogue();
    mimirState.open = cat.find(r => r.category === 'Primary'); mimirState.query = 'braton';
    PantheonBlocks.rememberTab('mimir', 'search');
    const main = document.getElementById('main'); main.dataset.mimir = ''; main.dataset.view = ''; show('mimir');
  }
});

// (Plan 56) Mimir's context card for the assistant (app/js/engine/page-context.js): the item open, the search and its
// kind, and the open item's key numbers from the game data.
function mimirCardNumbers(row) {
  const e = (row && row.entry) || {}, out = [], pct = v => Math.round(Number(v) * 1000) / 10 + '%';
  if (Number(e.masteryReq)) out.push({ what: 'Mastery Rank needed', value: Number(e.masteryReq) });
  if (Number(e.totalDamage)) out.push({ what: 'Damage', value: Number(e.totalDamage) });
  if (e.criticalChance != null) out.push({ what: 'Critical chance', value: pct(e.criticalChance) });
  if (Number(e.criticalMultiplier)) out.push({ what: 'Critical multiplier', value: Number(e.criticalMultiplier) });
  if (e.procChance != null) out.push({ what: 'Status chance', value: pct(e.procChance) });
  for (const [k, label] of [['health', 'Health'], ['shield', 'Shields'], ['armor', 'Armor'], ['power', 'Energy']]) if (Number(e[k])) out.push({ what: label + ' (rank 0)', value: Number(e[k]) });
  return out;
}
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('mimir', () => {
  const S = mimirState, row = S.open;
  return { title: 'M\u00edmir (game data lookup)', tab: typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('mimir') : '', open: row ? { kind: row.category, name: mimirHitName(row) } : null,
    filters: [{ what: 'Search', value: S.query }, { what: 'Kind of thing', value: S.group === 'all' ? '' : S.group }], numbers: row ? mimirCardNumbers(row) : [] };
});
