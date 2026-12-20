// The game's Foundry and VOID RELICS / REFINEMENT screens as Muninn tabs (s57, Plan 36: seen in the running game on
// 2026-12-05; design notes pantheon-notes/design/foundry-in-game.md and relics-in-game.md). Pantheon only shows: it
// builds, claims and refines nothing, so the game's BUILD and REFINE are words, not buttons.
// Reads: PantheonFoundry and PantheonRelics (engine), the account (account), the game's files (gameFiles) and the
// catalogue (catalogueById, PantheonWatch.rowOf). Uses dom.js's el() and pictures.js's itemPicture().
'use strict';

const gameScreenState = { foundry: { tab: 'All', words: '', sort: 'name' }, relics: { era: 'All', words: '', sort: 'owned', selected: null, refinement: 'Intact',
  // (s59) the wider view: see PantheonRelics.view; `filters` opens the filter panel, `era` 'New' shows the additions.
  refinements: [], vaulted: 'any', set: '', needed: false, minCount: 0, maxCount: 0, added: 'any', filters: false } };
// (s59) What a relic view keeps when saved, and the stored views and "seen up to" time (this browser only).
const RELIC_VIEW_KEYS = ['era', 'words', 'sort', 'refinements', 'vaulted', 'set', 'needed', 'minCount', 'maxCount', 'added'];
const RELIC_VIEWS_KEY = 'pantheon.relicViews', RELIC_SEEN_KEY = 'pantheon.relicsSeenAt';   // (2026-12-19) the seen mark one per account (PantheonAccountStorage); the views shared
function relicViewsKept() { try { const v = JSON.parse(localStorage.getItem(RELIC_VIEWS_KEY) || '[]'); return Array.isArray(v) ? v.filter(x => x && typeof x.name === 'string' && x.view) : []; } catch (e) { return []; } }
function relicViewsKeep(list) { try { localStorage.setItem(RELIC_VIEWS_KEY, JSON.stringify(list)); } catch (e) { /* this visit only */ } }
// Until something is marked seen, "new" is the last seven days.
function relicSeenAt() { try { const n = Number(localStorage.getItem(PantheonAccountStorage.name(RELIC_SEEN_KEY))); if (n > 0) return n; } catch (e) { /* none kept */ } return Date.now() - 7 * 86400000; }
function relicSeenKeep(at) { try { localStorage.setItem(PantheonAccountStorage.name(RELIC_SEEN_KEY), String(at)); } catch (e) { /* this visit only */ } }
function gameScreenRow(id) { try { return typeof catalogueById !== 'undefined' && catalogueById ? PantheonWatch.rowOf(catalogueById, id) : null; } catch (e) { return null; } }
function gameScreenPic(id, size, alt) { return typeof itemPicture === 'function' ? itemPicture(id, size || 's', alt || '') : el('span', {}, ''); }

// ---------- Foundry ----------
// A blueprint as the game's card: the picture with its OWNED and MASTERED marks, the name, what it takes (have/need,
// a tick when there is enough; the names show when the card is pointed at, with the item's description), and the bar:
// credits, build time, blueprints left or REUSABLE BLUEPRINT, then BUILD or NOT ENOUGH COMPONENTS (or the build's state).
// (s57, seen in the game while 100 X CIPHER was built) A card being built swaps what it takes for the build's bar: the
// seconds left above it, the percent under it, and the game's red ✕ (cancel) at its end; its bar then shows the rush
// price in platinum and RUSH. Done: "READY TO CLAIM" over a full bar, 100%, and CLAIM. A key already owned reads ITEM
// ALREADY OWNED. Pantheon cancels, rushes and claims nothing: these are words.
function foundryCard(c) {
  const now = Date.now(), busy = c.state === 'building' || c.state === 'claim';
  const right = { claim: 'CLAIM', building: 'RUSH', ready: 'BUILD', owned: 'ITEM ALREADY OWNED', short: 'NOT ENOUGH COMPONENTS' }[c.state];
  const share = c.state === 'claim' ? 1 : PantheonFoundry.progress(c, now);
  const left = Math.max(0, c.doneAt - now) / 1000;
  const leftText = left >= 3600 ? Math.floor(left / 3600) + 'h ' + Math.floor(left % 3600 / 60) + 'm' : left >= 60 ? Math.floor(left / 60) + 'm ' + Math.floor(left % 60) + 's' : Math.ceil(left) + 's';
  // (Index plan step 4) A card opens the item page of what it builds (click, Enter or Space); the game's own card
  // does nothing on a click that Pantheon could copy, so this adds nothing the screen copy has to drop.
  const openIt = () => { if (typeof openItemPage === 'function') openItemPage(c.result, c.plainName); };
  return el('div', { class: 'gsf-card gsf-st-' + c.state, role: 'listitem', tabindex: '0', 'aria-label': c.name + ': ' + right.toLowerCase(), title: 'Open ' + c.plainName + ' in Mímir',
    onclick: openIt, onkeydown: e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); openIt(); } } },
    el('div', { class: 'gsf-pic' }, gameScreenPic(c.result, 'm', c.plainName),
      c.owned ? el('span', { class: 'gsf-owned' }, '✓ ' + c.owned.toLocaleString(PantheonFormat.locale()) + ' OWNED') : null,
      c.mastered ? el('span', { class: 'gsf-mastered' }, 'MASTERED') : null),
    el('div', { class: 'gsf-body' },
      el('div', { class: 'gsf-name' }, c.name.toUpperCase()),
      c.description ? el('div', { class: 'gsf-desc' }, c.description) : null,
      busy ? el('div', { class: 'gsf-build', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(share * 100)), 'aria-label': c.plainName + ' building' },
        el('span', { class: 'gsf-build-top' }, c.state === 'claim' ? 'READY TO CLAIM' : leftText),
        el('span', { class: 'gsf-build-bar' }, el('i', { style: 'width:' + (share * 100).toFixed(1) + '%' })),
        c.state === 'building' ? el('span', { class: 'gsf-build-x', 'aria-hidden': 'true' }, '✕') : null,
        el('span', { class: 'gsf-build-pct' }, Math.floor(share * 100) + '%'))
        : el('div', { class: 'gsf-needs' }, ...c.needs.map(n => el('div', { class: 'gsf-need' + (n.ok ? ' ok' : '') },
          gameScreenPic(n.id, 's', n.name),
          el('span', { class: 'gsf-need-text' }, el('span', { class: 'gsf-need-name' }, n.name), el('span', {}, n.have.toLocaleString(PantheonFormat.locale()) + '/' + n.need.toLocaleString(PantheonFormat.locale()) + (n.ok ? ' ✓' : ''))))))),
    el('div', { class: 'gsf-bar' },
      ...(c.state === 'building' ? [el('span', { class: 'gsf-rush', title: 'Rush price in platinum' }, '◈ ' + c.rushPlat.toLocaleString(PantheonFormat.locale()))]
        : c.state === 'claim' ? [] : [el('span', { class: 'gsf-credits' }, '¤ ' + c.credits.toLocaleString(PantheonFormat.locale())), el('span', { class: 'gsf-time' }, '◷ ' + c.time)]),
      c.reusable ? el('span', { class: 'gsf-reusable' }, '∞ REUSABLE BLUEPRINT') : el('span', { class: 'gsf-left' }, c.blueprints + ' BLUEPRINT' + PantheonFormat.word(c.blueprints, '', 'S') + ' LEFT'),
      el('span', { class: 'gsf-state' }, right)));
}

// (s57) The game's menus move away from the pointer and lean as an immersion effect (measured: design/foundry-in-
// game.md). The owner asked for Pantheon's copies to stay still ("make all the moving/dynamic menus static"), so the
// game screens here do not move.

function foundryScreen(redraw) {
  if (!account || !gameFiles || !gameFiles.ExportRecipes) return el('p', { class: 'dim' }, 'The Foundry shows once your account and the game\'s data are loaded.');
  const s = gameScreenState.foundry;
  const all = PantheonFoundry.cards(gameFiles.ExportRecipes.ExportRecipes || [], account, { row: gameScreenRow, now: Date.now() });
  const list = el('div', { class: 'gsf-list', role: 'list', 'aria-label': 'Blueprints' });
  const draw = () => {
    const shown = PantheonFoundry.view(all, s);
    // (2026-12-19, page speed) Drawn 40 cards at a time as the list is scrolled (growList, dom.js), every one reachable;
    // before, the first 200 were drawn at once (some 7,000 elements and 130 pictures).
    list.replaceChildren();
    // (bug hunt 5) the same tab, sort and words drawn again (the page redrawn) keep as many as were shown
    if (shown.length) growList(list, shown, foundryCard, { first: 40, step: 40, keep: 'foundry|' + s.tab + '|' + s.sort + '|' + s.words }); else list.append(el('p', { class: 'gsf-none' }, 'Nothing here.'));
  };
  // While something is being built the game puts one more tab first, IN PROGRESS (read in the game, s57).
  const busy = all.some(c => c.state === 'building' || c.state === 'claim');
  if (s.tab === 'Building' && !busy) s.tab = 'All';
  // (s57, seen tab by tab in the game) Each tab is the game's icon (cut from a capture: app/img/foundry/tabs); the open
  // one opens out to show its name ("∞ ALL", "READY TO BUILD"), the others name themselves when pointed at.
  const GSF_ICON = { All: 'all', Building: 'building', 'Ready to Build': 'ready', Warframe: 'warframe', Primary: 'primary', Secondary: 'secondary', Melee: 'melee',
    Archwing: 'archwing', Companion: 'companion', 'Landing Craft': 'landing', Appearance: 'appearance', Gear: 'gear', Keys: 'key', Modular: 'modular',
    Fishing: 'fishing', Mining: 'mining', Miscellaneous: 'misc' };
  const tabs = el('div', { class: 'gsf-tabs', role: 'tablist', 'aria-label': 'Kinds' }, ...['All'].concat(busy ? ['Building'] : [], PantheonFoundry.TABS).map(t => {
    const n = t === 'All' ? all.length : PantheonFoundry.view(all, { tab: t }).length, label = t === 'All' ? 'ALL' : t === 'Building' ? 'IN PROGRESS' : t.toUpperCase();
    const icon = pictureStamp('/img/foundry/tabs/' + GSF_ICON[t] + '.png');
    return el('button', { class: 'gsf-tab' + (s.tab === t ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(s.tab === t), 'aria-label': label + ', ' + n,
      disabled: n || t === 'All' ? null : '', 'aria-description': label + ' (' + n + ')', onclick: () => { s.tab = t; redraw(); } },
      el('span', { class: 'gsf-tab-icon', 'aria-hidden': 'true', style: '-webkit-mask-image:url(' + icon + ');mask-image:url(' + icon + ')' }),
      s.tab === t ? el('span', { class: 'gsf-tab-name' }, label) : null);
  }));
  const search = el('input', { class: 'gsf-search', type: 'search', placeholder: 'SEARCH...', value: s.words, 'aria-label': 'Search blueprints' });
  search.addEventListener('input', () => { s.words = search.value; draw(); });
  const sort = el('select', { class: 'gsf-sort', 'aria-label': 'Sort by' }, ...[['name', 'NAME'], ['state', 'STATE'], ['type', 'TYPE'], ['unowned', 'UNOWNED']].map(([k, label]) => {
    const o = el('option', { value: k }, 'SORT BY: ' + label); if (k === s.sort) o.selected = true; return o; }));
  sort.addEventListener('change', () => { s.sort = sort.value; draw(); });
  draw();
  const building = all.filter(c => c.state === 'building' || c.state === 'claim');
  const inner = el('div', { class: 'gs-inner' },
    el('div', { class: 'gsf-title' }, 'FOUNDRY'), tabs,
    el('div', { class: 'gsf-tools' }, search, el('span', { class: 'gsf-hint' }, 'ⓘ ACQUIRE MATERIALS AND BUILD NEW ITEMS'), sort),
    list,
    el('div', { class: 'gsf-foot' }, all.length.toLocaleString(PantheonFormat.locale()) + ' blueprints · ' + building.length + ' building or ready to claim · ' + Number(account.summary.credits || 0).toLocaleString(PantheonFormat.locale()) + ' credits'));
  return el('div', { class: 'gs-foundry gs-frame no-names' }, inner);
}

// ---------- Void Relics ----------
// A relic's tile: "x12", its picture and name; the selected one is lit.
function relicTile(t, selected, pick) {
  return el('button', { class: 'gsr-tile gsr-' + t.refinement.toLowerCase() + (selected ? ' selected' : ''), type: 'button', 'aria-pressed': String(selected),
    'aria-label': t.name + ' ' + t.refinement + ', ' + t.count + ' owned', onclick: pick },
    el('span', { class: 'gsr-count' }, 'x' + t.count.toLocaleString(PantheonFormat.locale())),
    t.added > 0 ? el('span', { class: 'gsr-new', 'aria-description': t.added + ' came in recently (' + (t.addedSources || []).map(relicSourceName).join(', ') + ')' }, '+' + t.added + ' NEW') : null,
    gameScreenPic(t.id, 'm', t.name), el('span', { class: 'gsr-name' }, t.name),
    t.refinement !== 'Intact' ? el('span', { class: 'gsr-ref' }, t.refinement) : null,
    t.vaulted ? el('span', { class: 'gsr-vaulted', }, 'VAULTED') : null);
}
function relicSourceName(src) { return { vendor: 'from vendors', mission: 'from missions', trade: 'from a trade', mixed: 'mixed sources', unknown: 'source not known' }[src] || src; }

// (s59) The recently added relics, batch by batch: when, where from (what the game's log saw between the two copies),
// the purchases, whether every pack card is accounted for (three a pack, each a relic or Aya), and the relics.
function relicAdditionsPanel(batches, seenAt, nameOf, redraw) {
  if (!batches.length) return el('p', { class: 'gsr-none' }, 'Nothing new between AlecaFrame\'s recent copies. Relics show here once a copy after they came in is read.');
  const when = ms => new Date(ms).toLocaleString(PantheonFormat.locale(), { dateStyle: 'medium', timeStyle: 'short' });
  const buyText = p => (Number(p.count) > 1 ? p.count + ' x ' : '') + (p.name || (typeof purchaseName === 'function' && p.item ? purchaseName(PantheonCodex.looseIdOf(p.item)) : null) || PantheonLabels.name(p.item || ''))
    + (typeof PantheonPurchases !== 'undefined' && typeof purchaseShops === 'function' ? (n => n ? ' at ' + n : '')(PantheonPurchases.price(p, purchaseShops(), null, typeof purchaseGame === 'function' ? purchaseGame() : null).shopName) : '');
  const rows = batches.map(b => el('div', { class: 'gsr-batch' + (b.at > seenAt ? ' unseen' : ''), role: 'listitem' },
    el('div', { class: 'gsr-batch-head' }, el('b', {}, when(b.at)), ' · ', relicSourceName(b.source).toUpperCase(),
      ' · ' + b.relicCount + ' relic' + PantheonFormat.s(b.relicCount) + (b.aya ? ', ' + b.aya + ' Aya' : ''),
      b.at > seenAt ? el('span', { class: 'gsr-batch-new' }, 'NEW') : null),
    b.purchases.length ? el('div', { class: 'gsr-batch-buys' }, 'Bought: ' + b.purchases.map(buyText).join('; ')) : null,
    b.complete !== null ? el('div', { class: 'gsr-batch-check' + (b.complete ? ' ok' : '') }, b.complete
      ? '✓ All ' + b.cards + ' cards of ' + b.packs + ' pack' + PantheonFormat.s(b.packs) + ' accounted for'
      : b.relicCount + b.aya + ' of ' + b.cards + ' pack cards seen (something else may have changed relics, or a pack gave something else)') : null,
    b.source === 'mixed' ? el('div', { class: 'gsr-batch-check' }, 'Missions or trades happened in the same window: not all of these came from one place.') : null,
    el('div', { class: 'gsr-batch-relics' }, ...b.relics.map(x => el('span', { class: 'gsr-batch-relic' },
      gameScreenPic(x.id, 's', nameOf(x.id)), el('span', {}, '+' + x.count + ' ' + nameOf(x.id)))))));
  const newest = batches[0].at;
  return el('div', { class: 'gsr-additions' },
    el('div', { class: 'gsr-add-tools' },
      el('span', {}, 'Between AlecaFrame\'s copies, matched to what the game\'s log saw then.'),
      el('button', { class: 'gsr-btn', type: 'button', disabled: newest > seenAt ? null : '', onclick: () => { relicSeenKeep(newest); redraw(); } }, 'MARK ALL AS SEEN')),
    el('div', { class: 'gsr-batches', role: 'list', 'aria-label': 'Recently added relics' }, ...rows));
}

function relicPanel(t, s, redraw) {
  if (!t) return el('div', { class: 'gsr-panel gsr-empty' }, el('div', { class: 'gsr-emblem', 'aria-hidden': 'true' }, '◈'), el('p', {}, 'ⓘ Select a Relic to view its rewards. ⓘ'));
  const base = gameScreenRow(t.id), owned = id => { const r = (account.resources || []).find(x => x.type === id) || (account.blueprints || []).find(x => x.type === id); return r ? r.count : 0; };
  const rewards = PantheonRelics.rewards(base, s.refinement, { row: gameScreenRow, owned });
  const traces = ((account.resources || []).find(x => /VoidTearDrop$/.test(x.type)) || { count: 0 }).count;
  const cap = PantheonRelics.traceCap(account.summary && account.summary.mr);
  // (Index plan step 4) A reward opens its item page.
  const openIt = (id, name) => () => { if (typeof openItemPage === 'function') openItemPage(id, name); };
  const reward = r => el('div', { class: 'gsr-reward gsr-' + r.rarity.toLowerCase(), tabindex: '0', title: 'Open ' + r.name + ' in Mímir', onclick: openIt(r.id, r.name),
    onkeydown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) openIt(r.id, r.name)(); },
    'aria-description': r.name + (r.owned ? ' · ' + r.owned + ' owned' : '') + (r.ducats ? ' · can be exchanged for ' + r.ducats + ' Ducats' : '') },
    r.owned ? el('span', { class: 'gsr-have' }, '✓ ' + r.owned.toLocaleString(PantheonFormat.locale())) : null,
    gameScreenPic(r.id, 'm', r.name), el('span', { class: 'gsr-reward-name' }, (r.count > 1 ? r.count + ' x ' : '') + r.name),
    el('span', { class: 'gsr-chance' }, r.chance + '%'));
  return el('div', { class: 'gsr-panel' },
    el('div', { class: 'gsr-big' }, gameScreenPic(t.id, 'l', t.name)),
    el('div', { class: 'gsr-title' }, el('b', {}, t.name), ' - Possible Rewards', typeof itemPageButton === 'function' ? itemPageButton(t.id, t.name) : null),
    el('div', { class: 'gsr-rewards' }, ...rewards.map(reward)),
    typeof helpRelicLine === 'function' ? helpRelicLine(t) : null,   // (social step 3, piece 9, help.js) which friends have it, who needs a part
    el('div', { class: 'gsr-refs', role: 'radiogroup', 'aria-label': 'Refinement' }, ...PantheonRelics.REFINEMENTS.map(r => el('button', {
      class: 'gsr-diamond' + (r === s.refinement ? ' on' : '') + (r === t.refinement ? ' current' : ''), type: 'button', role: 'radio', 'aria-checked': String(r === s.refinement),
      title: r + (PantheonRelics.TRACES[r] ? ' · ' + PantheonRelics.TRACES[r] + ' Void Traces' : '') + (r === t.refinement ? ' (this relic)' : ''),
      onclick: () => { s.refinement = r; redraw(); } }, el('span', {}, r.charAt(0))))),
    el('div', { class: 'gsr-traces' }, 'Void Traces ' + traces.toLocaleString(PantheonFormat.locale()) + ' / ' + cap.toLocaleString(PantheonFormat.locale())),
    el('div', { class: 'gsr-refine' }, s.refinement === 'Intact' ? 'CHANCES AS INTACT' : 'REFINE "' + s.refinement.toUpperCase() + '" (' + PantheonRelics.TRACES[s.refinement] + ' Void Traces, in the game)'));
}

function relicScreen(redraw) {
  if (!account || typeof catalogueById === 'undefined' || !catalogueById) return el('p', { class: 'dim' }, 'Void Relics show once your account and the game\'s data are loaded.');
  const s = gameScreenState.relics;
  const relicIds = []; for (const [id, r] of catalogueById) if (r && r.category === 'Relic') relicIds.push(id);
  const r = PantheonRelics.tiles(account, { row: gameScreenRow, relicIds });
  // (s59) What came in lately (the account's history and the game's log), and what each tile holds for the filters.
  const play = typeof accountPlay !== 'undefined' && accountPlay ? { purchases: accountPlay.purchases || [], sessions: accountPlay.sessions || [] } : null;
  const batches = PantheonRelics.additions(typeof accountHistory !== 'undefined' ? accountHistory : [], play, { row: gameScreenRow });
  const seenAt = relicSeenAt();
  // How many the account holds, by the one rule (PantheonProgress.ownedCount: resources, blueprints, gear and copies).
  const owned = id => PantheonProgress.ownedCount(account, id);
  const mastered = new Set((account.arsenal || []).filter(a => a.mastered).map(a => a.name));
  const onSale = new Set(typeof kairosVarziaRelics === 'function' ? kairosVarziaRelics() : []);
  PantheonRelics.enrich(r.tiles, { row: gameScreenRow, owned, mastered, onSale, added: PantheonRelics.newCounts(batches, seenAt) });
  const nameOf = id => { const row = gameScreenRow(id); return row && row.name ? row.name : PantheonLabels.name(id); };
  const unseen = batches.filter(b => b.at > seenAt);
  const selected = r.tiles.find(t => t.id === s.selected) || null;
  const grid = el('div', { class: 'gsr-grid', role: 'list', 'aria-label': 'Relics' });
  const shownCount = el('span', { class: 'gsr-shown' });
  const draw = () => {
    const shown = PantheonRelics.view(r.tiles, Object.assign({}, s, { era: s.era === 'New' ? 'All' : s.era }));
    shownCount.textContent = shown.length + ' shown';
    grid.replaceChildren(...(shown.length ? shown.slice(0, 300).map(t => relicTile(t, t.id === s.selected, () => { s.selected = t.id; s.refinement = t.refinement; redraw(); })) : [el('p', { class: 'gsr-none' }, 'No relics here.')]));
  };
  // (s57, seen in the game) The era filters are the game's icons (app/img/relics/eras), the label over them names the
  // open one ("LITH ERA", "REQUIEM"), or the one pointed at, and the counts follow it. (s59) One more, NEW: what came
  // in lately, batch by batch.
  const eraName = e => e === 'All' ? 'ALL' : e === 'Requiem' ? 'REQUIEM' : e === 'New' ? 'RECENTLY ADDED' : e.toUpperCase() + ' ERA';
  const eraLabel = el('div', { class: 'gsr-era-label' }, eraName(s.era));
  const eras = el('div', { class: 'gsr-eras', role: 'tablist', 'aria-label': 'Eras' }, ...['All'].concat(PantheonRelics.ERAS).map(e => {
    const icon = pictureStamp('/img/relics/eras/' + e.toLowerCase() + '.png');
    const b = el('button', { class: 'gsr-era', type: 'button', role: 'tab', 'aria-selected': String(s.era === e), 'aria-label': eraName(e), onclick: () => { s.era = e; redraw(); } },
      el('span', { class: 'gsr-era-icon', 'aria-hidden': 'true', style: '-webkit-mask-image:url(' + icon + ');mask-image:url(' + icon + ')' }));
    b.addEventListener('mouseenter', () => { eraLabel.textContent = eraName(e); });
    b.addEventListener('mouseleave', () => { eraLabel.textContent = eraName(s.era); });
    return b;
  }), (() => {
    const b = el('button', { class: 'gsr-era gsr-era-new', type: 'button', role: 'tab', 'aria-selected': String(s.era === 'New'), 'aria-label': 'Recently added' + (unseen.length ? ', ' + unseen.length + ' new' : ''), onclick: () => { s.era = 'New'; redraw(); } },
      'NEW', unseen.length ? el('span', { class: 'gsr-era-dot' }, String(unseen.reduce((n, x) => n + x.relicCount, 0))) : null);
    b.addEventListener('mouseenter', () => { eraLabel.textContent = eraName('New'); });
    b.addEventListener('mouseleave', () => { eraLabel.textContent = eraName(s.era); });
    return b;
  })());
  const counts = s.era !== 'All' && r.byEra && r.byEra[s.era] ? r.byEra[s.era] : r;
  const search = el('input', { class: 'gsr-search', type: 'search', placeholder: 'SEARCH RELICS OR REWARDS...', value: s.words, 'aria-label': 'Search relics or their rewards' });
  search.addEventListener('input', () => { s.words = search.value; draw(); });
  const SORTS = [['owned', 'OWNED'], ['name', 'NAME'], ['refinement', 'REFINEMENT'], ['added', 'RECENTLY ADDED'], ['needed', 'REWARDS STILL NEEDED'], ['ducats', 'DUCATS A RUN'], ['rareDucats', 'RARE REWARD DUCATS'], ['era', 'ERA']];
  const sort = el('select', { class: 'gsr-sort', 'aria-label': 'Sort by' }, ...SORTS.map(([k, label]) => {
    const o = el('option', { value: k }, label); if (k === s.sort) o.selected = true; return o; }));
  sort.addEventListener('change', () => { s.sort = sort.value; draw(); });
  // (s59) The filters: a panel opened by FILTERS, and each one in use as a chip that removes it.
  const sets = [...new Set(r.tiles.flatMap(t => t.sets || []))].sort();
  const set = (k, v) => { s[k] = v; redraw(); };
  const chips = [];
  if (s.refinements.length) chips.push(['Refinement: ' + s.refinements.join(', '), () => set('refinements', [])]);
  if (s.vaulted !== 'any') chips.push([s.vaulted === 'vaulted' ? 'Vaulted' : 'Not vaulted', () => set('vaulted', 'any')]);
  if (s.set) chips.push(['Set: ' + s.set, () => set('set', '')]);
  if (s.needed) chips.push(['Rewards still needed', () => set('needed', false)]);
  if (s.minCount) chips.push(['At least ' + s.minCount + ' owned', () => set('minCount', 0)]);
  if (s.maxCount) chips.push(['At most ' + s.maxCount + ' owned', () => set('maxCount', 0)]);
  if (s.added !== 'any') chips.push([{ new: 'New', vendor: 'New from vendors', mission: 'New from missions' }[s.added], () => set('added', 'any')]);
  const pick = (label, key, options) => { const sel = el('select', { class: 'gsr-sort', 'aria-label': label }, ...options.map(([v, t]) => { const o = el('option', { value: v }, t); if (String(s[key]) === String(v)) o.selected = true; return o; }));
    sel.addEventListener('change', () => set(key, sel.value)); return el('label', { class: 'gsr-filter' }, el('span', {}, label), sel); };
  const num = (label, key) => { const i = el('input', { class: 'gsr-search gsr-num', type: 'number', min: '0', value: s[key] ? String(s[key]) : '', placeholder: 'any', 'aria-label': label });
    i.addEventListener('change', () => set(key, Math.max(0, Math.floor(Number(i.value) || 0)))); return el('label', { class: 'gsr-filter' }, el('span', {}, label), i); };
  const panel = s.filters ? el('div', { class: 'gsr-filters', role: 'group', 'aria-label': 'Filters' },
    el('div', { class: 'gsr-filter' }, el('span', {}, 'REFINEMENT'), ...PantheonRelics.REFINEMENTS.map(x => el('label', { class: 'gsr-check' },
      (() => { const c = el('input', { type: 'checkbox' }); c.checked = s.refinements.includes(x); c.addEventListener('change', () => set('refinements', c.checked ? s.refinements.concat(x) : s.refinements.filter(y => y !== x))); return c; })(), ' ' + x))),
    pick('VAULTED', 'vaulted', [['any', 'Any'], ['vaulted', 'Vaulted'], ['available', 'Not vaulted']]),
    pick('PRIME SET', 'set', [['', 'Any']].concat(sets.map(x => [x, x]))),
    pick('RECENTLY ADDED', 'added', [['any', 'Any'], ['new', 'New'], ['vendor', 'New from vendors'], ['mission', 'New from missions']]),
    num('OWNED AT LEAST', 'minCount'), num('OWNED AT MOST', 'maxCount'),
    el('label', { class: 'gsr-check gsr-filter' }, (() => { const c = el('input', { type: 'checkbox' }); c.checked = !!s.needed; c.addEventListener('change', () => set('needed', c.checked)); return c; })(),
      ' Only relics with rewards I still need', el('span', { class: 'gsr-hint-small' }, ' (a part you own none of, from a Prime you have not mastered)'))) : null;
  // (s59) Saved views: the era, search, sort and filters under a name (kept in this browser).
  const views = relicViewsKept();
  const viewSel = el('select', { class: 'gsr-sort', 'aria-label': 'Saved views' }, el('option', { value: '' }, 'SAVED VIEWS'), ...views.map((v, i) => el('option', { value: String(i) }, v.name)));
  viewSel.addEventListener('change', () => { const v = views[Number(viewSel.value)]; if (!v) return; for (const k of RELIC_VIEW_KEYS) if (k in v.view) s[k] = Array.isArray(v.view[k]) ? v.view[k].slice() : v.view[k]; redraw(); });
  const saveView = el('button', { class: 'gsr-btn', type: 'button', onclick: () => {
    const name = (window.prompt('Name this view:', '') || '').trim().slice(0, 40); if (!name) return;
    const view = {}; for (const k of RELIC_VIEW_KEYS) view[k] = Array.isArray(s[k]) ? s[k].slice() : s[k];
    relicViewsKeep(views.filter(v => v.name !== name).concat({ name, view })); redraw(); } }, 'SAVE VIEW');
  const dropView = views.length ? el('button', { class: 'gsr-btn', type: 'button', 'aria-description': 'Delete a saved view', onclick: () => {
    const name = (window.prompt('Delete which view? (' + views.map(v => v.name).join(', ') + ')', '') || '').trim(); if (!name) return;
    relicViewsKeep(views.filter(v => v.name !== name)); redraw(); } }, 'DELETE VIEW') : null;
  draw();
  const isNew = s.era === 'New';
  const inner = el('div', { class: 'gs-inner gs-relics' },
    el('div', { class: 'gsr-head' }, el('span', { class: 'gsr-h1' }, 'VOID RELICS'), el('span', { class: 'gsr-h2' }, '/REFINEMENT')),
    el('div', { class: 'gsr-left' },
      eraLabel, eras,
      isNew ? relicAdditionsPanel(batches, seenAt, nameOf, redraw) : el('div', {},
        el('div', { class: 'gsr-tools' },
          el('span', { class: 'gsr-collected' }, 'COLLECTED ', el('b', {}, counts.collected + '/' + counts.total), '  RADIANT ', el('b', {}, counts.radiant + '/' + counts.total)),
          sort, search,
          el('button', { class: 'gsr-btn' + (s.filters ? ' on' : ''), type: 'button', 'aria-expanded': String(!!s.filters), onclick: () => set('filters', !s.filters) }, 'FILTERS' + (chips.length ? ' (' + chips.length + ')' : ''))),
        el('div', { class: 'gsr-tools gsr-tools-2' }, viewSel, saveView, dropView, shownCount,
          chips.length ? el('button', { class: 'gsr-btn', type: 'button', onclick: () => { s.refinements = []; s.vaulted = 'any'; s.set = ''; s.needed = false; s.minCount = 0; s.maxCount = 0; s.added = 'any'; redraw(); } }, 'CLEAR FILTERS') : null),
        panel,
        chips.length ? el('div', { class: 'gsr-chips', 'aria-label': 'Filters in use' }, ...chips.map(([label, off]) => el('button', { class: 'gsr-chip', type: 'button', 'aria-label': 'Remove the filter ' + label, onclick: off }, label + ' ✕'))) : null,
        grid)),
    relicPanel(selected, s, redraw));
  return el('div', { class: 'gs-relics-frame gs-frame no-names' }, inner);
}

