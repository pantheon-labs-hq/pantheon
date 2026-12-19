// Mímir's search and item pages (plan 22, step 3; docs/planning/22-graphics-ui.md): the search box with its filter
// tabs (All, Warframes & abilities, Weapons, Mods ...), results as pictures, and the picture header of an item's page
// (a mod as its card, an arcane on its device, a relic with its refinement, an enemy with its faction's emblem).
// The page itself (renderMimir, its sub-tabs) and the rest of an item's page (renderItemDetail) are in main.js.
// What is being searched lives in mimirState, so the page can be drawn again without losing it.
'use strict';

const mimirState = { query: '', group: 'all', open: null };   // open: the catalogue row whose page is shown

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
function mimirHit(row, onOpen) {
  return el('button', { class: 'mm-hit', type: 'button', 'aria-description': row.id, 'aria-pressed': String(mimirState.open === row), onclick: () => onOpen(row) },
    itemPicture(mimirPictureId(row), 'm', ''),
    el('span', { class: 'mm-hit-text' }, el('span', { class: 'mm-hit-name' }, mimirHitName(row)), el('span', { class: 'mm-hit-kind' }, row.category)));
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

// The Search sub-tab: the box, the filter tabs with how many each holds, the opened item, the results.
function mimirSearchTab() {
  const G = PantheonGameData, S = mimirState;
  const input = el('input', { class: 'field', type: 'search', placeholder: 'Search items, mods, relics, enemies…', 'aria-label': 'Search game data' });
  input.value = S.query;
  const filters = el('div', { class: 'filter-tabs', role: 'group', 'aria-label': 'Kind of thing' });
  const count = el('p', { class: 'dim', role: 'status' });
  const detail = el('div', {});
  const results = el('div', { class: 'mm-results' });
  const clearSpot = clearSelectionSpot('mimir');
  let turn = 0;
  const open = row => {
    S.open = row;
    clearSpot.refresh();
    detail.replaceChildren(renderItemDetail(row));
    for (const b of results.querySelectorAll('.mm-hit')) b.setAttribute('aria-pressed', String(b.title === row.id && b.querySelector('.mm-hit-name').textContent === mimirHitName(row)));
    detail.scrollIntoView({ block: 'nearest' });
  };
  const drawFilters = counts => {
    filters.replaceChildren(...G.GROUPS.map(g => {
      const n = counts ? counts[g.id] : null;
      const b = el('button', { class: 'filter-tab', type: 'button', 'aria-pressed': String(S.group === g.id), onclick: () => { S.group = g.id; run(); } }, g.label,
        n == null ? null : el('span', { class: 'subtab-count' }, n.toLocaleString()));
      if (n === 0 && S.group !== g.id) b.disabled = true;
      return b;
    }));
  };
  const run = async () => {
    const mine = ++turn;
    clearSpot.refresh();
    if (!S.query.trim() && S.group === 'all') {
      drawFilters(null);
      count.textContent = 'Type a name, or pick a kind to browse it.';
      results.replaceChildren();
      return;
    }
    if (!catalogue) count.textContent = 'Loading game data…';
    const cat = await loadCatalogue();
    if (mine !== turn) return;   // a newer search has started
    if (!cat) { count.textContent = 'The game data could not be read.'; return; }
    const counts = G.groupCounts(cat, S.query), total = counts[S.group] || 0, hits = G.search(cat, S.query, 100, S.group);
    drawFilters(counts);
    count.textContent = !total ? 'Nothing found' + (S.group !== 'all' && counts.all ? ' here: ' + counts.all.toLocaleString() + ' under All.' : '.')
      : total > hits.length ? 'Showing the first ' + hits.length + ' of ' + total.toLocaleString() + '. Type more of the name to narrow it down.' : total.toLocaleString() + (total === 1 ? ' found.' : ' found.');
    // The four refinements of one relic follow each other in the export's order of ids: put them Intact to Radiant.
    const step = r => ['Intact', 'Exceptional', 'Flawless', 'Radiant'].indexOf(G.relicRefinement(r.id));
    hits.sort((x, y) => (x.category === 'Relic' && y.category === 'Relic' && x.name === y.name ? step(x) - step(y) : 0));
    results.replaceChildren(...hits.map(h => mimirHit(h, open)));
  };
  let timer = null;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { S.query = input.value; run(); }, 250); });
  if (S.open) detail.replaceChildren(renderItemDetail(S.open));
  run();
  return [el('p', { class: 'dim' }, 'Pick a name to see where it drops and what it does.'), input, filters, el('div', { class: 'row-actions' }, count, clearSpot), detail, results];
}

// ---- The item page below its header (plan 22 step 3, the rest; s48) ----
// A weapon's own numbers from the game files: its damage by type as chips, and crit, status, speed and mastery rank.
function mimirWeaponNumbers(row) {
  const e = row.entry || {}, dmg = Array.isArray(e.damagePerShot) ? e.damagePerShot.map(Number) : null;
  if (!dmg || !(Number(e.totalDamage) > 0) || typeof PantheonWeapon === 'undefined') return [];
  const types = PantheonWeapon.TYPES, n = v => (Math.round(v * 10) / 10).toLocaleString('en');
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
  const chip = (x, count) => el('span', { class: 'need-chip', role: 'listitem' }, itemPicture(x, 's', ''), name(x) + (count > 1 ? ' \u00d7' + Number(count).toLocaleString('en') : ''));
  const recipe = (mimirRecipes.byResult.get(id) || [])[0];
  if (recipe) {
    out.push(el('h3', {}, 'Built from'), el('div', { class: 'need-chips', role: 'list' }, chip(recipe.uniqueName, 1), ...(recipe.ingredients || []).map(g => chip(PantheonGoals.plainId(g.ItemType), g.ItemCount))),
      el('p', { class: 'dim' }, [recipe.buildPrice ? Number(recipe.buildPrice).toLocaleString('en') + ' credits' : '', recipe.buildTime ? PantheonGoals.duration(recipe.buildTime) + ' to build' : '', recipe.num > 1 ? 'makes ' + recipe.num : ''].filter(Boolean).join(' \u00b7 ') + '. Set it as a goal in Ganesha to see what you still need.'));
  }
  const used = (mimirUsedIn.get(id) || []).map(r => PantheonGoals.plainId(r.resultType)).filter((x, i, all) => all.indexOf(x) === i);
  if (used.length) out.push(el('h3', {}, 'Used to build'), el('div', { class: 'need-chips', role: 'list' }, ...used.slice(0, 24).map(x => chip(x, 1)), used.length > 24 ? el('span', { class: 'dim' }, 'and ' + (used.length - 24) + ' more') : null));
  return out;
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
