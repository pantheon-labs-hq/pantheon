// Lugh: account progress. Uses the page's shared helpers and data from main.js (el, api, postJson, catalogue,
// catalogueById, gameFiles, account, show) and the engines PantheonProgress and PantheonGoals.
'use strict';

// (Index plan step 7) The view of the index shown under the kinds: a saved view (PantheonIndex.VIEWS) and a kind of the
// tree (its sub id; null: every kind). A kind's "Show what is left" picks that kind.
let lughView = { view: 'missing', sub: null };
// The view is kept for each account on this PC (PantheonAccountStorage), read again when the account changes. A kept
// value that is not a view or a kind any more falls back to Still to get, every kind.
const LUGH_VIEW_KEY = 'pantheon.lughView';
let lughViewFor = null;   // the storage name lughView was read for
function lughViewKey() { return typeof PantheonAccountStorage !== 'undefined' && PantheonAccountStorage.name ? PantheonAccountStorage.name(LUGH_VIEW_KEY) : LUGH_VIEW_KEY; }
function lughViewRead(index) {
  const key = lughViewKey();
  if (key === lughViewFor) return;
  lughViewFor = key;
  let kept = null;
  try { kept = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { kept = null; }
  const I = PantheonIndex, ok = kept && typeof kept === 'object';
  const view = ok && I.VIEWS.some(x => x.id === kept.view) ? kept.view : 'missing';
  const sub = ok && typeof kept.sub === 'string' && I.kinds(index).some(k => k.id === kept.sub) ? kept.sub : null;
  lughView = { view, sub };
}
// (2026-12-20, Muninn and Lugh speed pass) What the "What is left" section was last drawn from (renderLugh): a view or
// kind button draws that section again in place, and marks which kind is open on the cards and the table's buttons
// (their data-lugh-sub), instead of the whole page.
// (2026-12-20, page open/close soak) It keeps the index only: the goal check and the goal button are module functions,
// not closures of renderLugh(), whose shared context also held the drawn page, so a closed window's page (~1,500 nodes,
// 70 listeners) stayed reachable until Lugh was drawn again.
let lughViewDrawn = null;
let lughRecipes = null;   // the recipe index the last draw used
function lughCanBeGoal(id) { return !!(lughRecipes && lughRecipes.byResult.has(PantheonGoals.plainId(id))); }
async function lughSetGoal(item) {
  try { await postJson('/api/goals/save', { id: lughNewId(), item: PantheonGoals.plainId(item.id), count: 1 }); lughMessage = item.name + ' is now a goal in Ganesha.'; if (typeof ganeshaGoals !== 'undefined') ganeshaGoals = null; }
  catch (e) { lughMessage = plainProblem('Couldn\'t save the goal.', e); }
  lughRedraw();
}
function lughSetView(next) {
  lughView = { view: next.view, sub: next.sub || null };
  try { localStorage.setItem(lughViewKey(), JSON.stringify(lughView)); } catch (e) { /* this visit only */ }
  const box = typeof document !== 'undefined' ? document.querySelector('[data-lugh-view]') : null;
  if (!box || !lughViewDrawn || typeof current === 'undefined' || current !== 'lugh') { lughRedraw(); return; }
  box.replaceWith(lughViewSection(lughViewDrawn.index, lughCanBeGoal, lughSetGoal));
  for (const n of document.querySelectorAll('[data-lugh-sub]')) {
    const open = n.getAttribute('data-lugh-sub') === String(lughView.sub);
    if (n.tagName === 'BUTTON') n.setAttribute('aria-pressed', String(open)); else n.classList.toggle('lugh-open', open);
  }
}
let lughMessage = '';

function lughRedraw() { if (typeof current !== 'undefined' && current === 'lugh') { const main = document.getElementById('main'); swapMain(main, renderLugh(), 'lugh'); } }
function lughNumber(n) { return PantheonFormat.num(Math.round(Number(n) || 0)); }
function lughShare(done, total) { return total ? Math.round(100 * done / total) + '%' : '-'; }
function lughBar(done, total) {
  const bar = el('progress', { max: String(Math.max(1, total)), value: String(done), 'aria-label': done + ' of ' + total });
  return bar;
}
function lughNewId() { let s = ''; for (let i = 0; i < 16; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]; return s; }

// The kind tree's id for one of Lugh's kinds ("Primary" -> "primary", "K-Drive" -> "vehicles").
function lughSubOf(kind) { return typeof PantheonKinds !== 'undefined' ? PantheonKinds.of({ category: kind, id: '' }).sub : null; }
function lughPickKind(k) {
  lughSetView({ view: k.unowned.length ? 'missing' : 'levelling', sub: lughSubOf(k.name) });
  const box = document.querySelector('[data-lugh-view]');
  if (box && box.scrollIntoView) box.scrollIntoView({ block: 'start' });
}
// One view of the index as codex cards: the saved views as buttons with their counts, a kind picker, and the first
// 300 things of that view. A card opens the thing's page in Mimir; one not owned that has a Foundry recipe can be made
// a goal.
function lughViewSection(index, canBeGoal, setGoal) {
  lughViewRead(index);
  const I = PantheonIndex, mr = account && account.summary && account.summary.mr != null ? Number(account.summary.mr) : null;
  const counts = I.counts(index, lughView.sub), v = I.VIEWS.find(x => x.id === lughView.view) || I.VIEWS[0];
  const views = el('div', { class: 'subtabs', role: 'group', 'aria-label': 'Which things' }, ...I.VIEWS.map(x => el('button', { class: 'subtab', type: 'button', 'aria-pressed': String(x.id === v.id), title: x.about,
    onclick: () => lughSetView({ view: x.id, sub: lughView.sub }) }, x.label, ' ', el('span', { class: 'subtab-count' }, PantheonFormat.num(counts[x.id])))));
  const kinds = el('select', { class: 'field', 'aria-label': 'Kind', onchange: e => lughSetView({ view: v.id, sub: e.target.value || null }) },
    el('option', { value: '' }, 'Every kind'), ...I.kinds(index).map(k => el('option', { value: k.id, selected: k.id === lughView.sub ? 'selected' : null }, k.label)));
  const list = I.view(index, { view: v.id, sub: lughView.sub });
  const cards = list.slice(0, 300).map(e => {
    const locked = !!(e.masteryReq && mr != null && mr < e.masteryReq), states = Object.assign({}, e.states, { mrLocked: locked ? e.masteryReq : null });
    if (v.id === 'missing' || v.id === 'buildable') delete states.notOwned;   // the view already says it
    return codexCard({ id: e.id, name: e.name, kind: v.id === 'all' || !lughView.sub ? (PantheonKinds.label ? PantheonKinds.label(e.category) : e.category) : '', states,
      fact: e.masteryReq && !locked && !e.states.owned ? 'Needs Mastery Rank ' + e.masteryReq : null, tip: locked ? 'You are Mastery Rank ' + mr : null,
      actions: e.states.notOwned ? [canBeGoal(e.id) ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Set ' + e.name + ' as a goal', onclick: () => setGoal(e) }, 'Set as a goal') : el('span', { class: 'dim ars-meta' }, 'No Foundry recipe')] : [] });
  });
  return el('section', { class: 'section', 'data-lugh-view': '1' }, el('h3', {}, 'What is left'),
    el('p', { class: 'dim' }, v.about + (lughView.sub ? ', ' + PantheonKinds.subLabel(lughView.sub) : '') + '.'), views, kinds,
    list.length ? el('div', { class: 'ars-grid', role: 'list' }, ...cards) : panelState({ state: 'empty', text: v.id === 'missing' ? 'Nothing is left to get here.' : 'Nothing here.' }),
    list.length > 300 ? el('p', { class: 'dim' }, 'The first 300 of ' + PantheonFormat.num(list.length) + '. Pick a kind to see the rest.') : null);
}

function renderLugh() {
  const parts = [el('h1', {}, 'Lugh'), el('p', { class: 'lead' }, 'Your progress: mastery, quests, the star chart and more.')];
  if (!catalogue || !gameFiles) { parts.push(gameDataWaiting()); return parts; }
  if (!account) { parts.push(accountPending() ? accountReadingLine() : el('p', { role: 'status' }, 'No account loaded. Load your account in Muninn to see your progress.')); return parts; }
  if (lughMessage) parts.push(plainStatus(lughMessage));

  // Plan 22 (s48): pictures, a ring for the whole, and four sub-tabs.
  const pic = (id, size, label) => (typeof itemPicture === 'function' ? itemPicture(id, size, label) : null);
  const tabsOf = { mastery: [], quests: [], chart: [], more: [], records: [] };
  // ---------- Mastery ----------
  const m = PantheonProgress.mastery(catalogue, account);
  const recipes = gameFiles.ExportRecipes && typeof PantheonGoals !== 'undefined' ? PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []) : null;
  lughRecipes = recipes;
  // (Index plan step 7) The one index of things that give mastery: "what is left" is a view of it (lughViewSection).
  const index = typeof PantheonIndex !== 'undefined' ? PantheonIndex.build(catalogue, account, { recipes: (gameFiles.ExportRecipes && gameFiles.ExportRecipes.ExportRecipes) || [] }) : [];
  const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Kind'), el('th', {}, 'Mastered'), el('th', {}, ''), el('th', {}, 'Owned, still levelling'), el('th', {}, 'Not owned yet'), el('th', {}, '')));
  for (const k of m.kinds) {
    const open = lughView.sub === lughSubOf(k.name);
    table.append(el('tr', {}, el('td', {}, k.name), el('td', {}, k.mastered + ' of ' + k.total + ' (' + lughShare(k.mastered, k.total) + ')'), el('td', {}, lughBar(k.mastered, k.total)),
      el('td', {}, String(k.levelling.length)), el('td', {}, String(k.unowned.length)),
      el('td', {}, el('button', { class: 'btn btn-quiet', type: 'button', 'aria-pressed': String(open), 'data-lugh-sub': String(lughSubOf(k.name)), 'aria-label': 'Show what is left for ' + k.name, onclick: () => lughPickKind(k) }, 'Show what is left'))));
  }
  // (Redesign, s57) Mastery as pictures: a hero with the rank large and a ring of the share mastered, the three
  // counts as figures, and a card per kind with its share large and one bar of mastered, levelling and not owned.
  // The table stays under a box.
  const C = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
  const levellingAll = m.kinds.reduce((n, k) => n + k.levelling.length, 0), unownedAll = m.kinds.reduce((n, k) => n + k.unowned.length, 0);
  const kindCards = el('div', { class: 'cov-cards' }, ...m.kinds.map(k => {
    const open = lughView.sub === lughSubOf(k.name), w = v => (k.total ? v / k.total * 100 : 0).toFixed(1) + '%';
    return el('section', { class: 'figure cov-card' + (open ? ' lugh-open' : ''), 'data-lugh-sub': String(lughSubOf(k.name)) },
      el('div', { class: 'figure-name' }, k.name),
      el('div', { class: 'hero-num' }, el('b', {}, lughShare(k.mastered, k.total)), el('span', {}, k.mastered + ' of ' + k.total + ' mastered')),
      el('div', { class: 'lugh-meter', role: 'img', 'aria-label': k.mastered + ' mastered, ' + k.levelling.length + ' levelling, ' + k.unowned.length + ' not owned, of ' + k.total },
        el('i', { class: 'lugh-done', style: 'width:' + w(k.mastered) }), el('i', { class: 'lugh-lev', style: 'width:' + w(k.levelling.length) })),
      el('div', { class: 'figure-note' }, k.levelling.length + ' levelling · ' + k.unowned.length + ' not owned'),
      k.levelling.length + k.unowned.length ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-pressed': String(open), 'data-lugh-sub': String(lughSubOf(k.name)), 'aria-label': 'Show what is left for ' + k.name, onclick: () => lughPickKind(k) }, 'Show what is left') : null);
  }));
  const mrNow = account.summary && account.summary.mr != null ? account.summary.mr : '?';
  tabsOf.mastery.push(el('section', { class: 'section' }, el('h2', {}, 'Mastery'),
    el('div', { class: 'hero' }, el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Mastery Rank'),
      el('div', { class: 'ebisu-left' }, C ? C.scoreRing(m.mastered, m.total, { label: 'things mastered', size: 96, text: lughShare(m.mastered, m.total), colour: 'var(--ok)' }) : null,
        el('div', {}, el('div', { class: 'hero-num' }, el('b', {}, String(mrNow)), el('span', {}, 'Mastery Rank')),
          el('div', { class: 'hero-sub' }, PantheonFormat.num(m.mastered) + ' of about ' + PantheonFormat.num(m.total) + ' things mastered'))))),
    el('div', { class: 'figures section' },
      el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Mastered'), el('div', { class: 'figure-value' }, PantheonFormat.num(m.mastered))),
      el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Owned, still levelling'), el('div', { class: 'figure-value' }, PantheonFormat.num(levellingAll)), el('div', { class: 'figure-note' }, 'the quickest mastery: you have them')),
      el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Not owned yet'), el('div', { class: 'figure-value' }, PantheonFormat.num(unownedAll)))),
    el('div', { class: 'lugh-key dim' }, el('i', { class: 'lugh-done' }), 'Mastered', el('i', { class: 'lugh-lev' }), 'Owned, levelling', el('i', {}), 'Not owned'),
    kindCards, (lughViewDrawn = { index }, lughViewSection(index, lughCanBeGoal, lughSetGoal)),
    plainDetails('lugh.masteryTable', 'As a table', el('div', { class: 'table-wrap' }, table)),
    plainDetails('lugh.mastery', 'How we worked it out', el('p', { class: 'dim' }, 'A thing counts as mastered once its mastery XP reaches its top rank, whether or not you still own it. The totals come from the game data and are about right: a few entries there are parts or variants the game does not count.'))));

  // ---------- Quests ----------
  const q = PantheonProgress.quests((gameFiles.ExportKeys && gameFiles.ExportKeys.ExportKeys) || [], account);
  if (q.total) {
    const left = q.list.filter(x => x.state !== 'done');
    // (Redesign, s57) A ring of the quests finished; the ones left as chips, the started ones first and marked.
    const started = left.filter(x => x.state === 'started'), notStarted = left.filter(x => x.state !== 'started');
    tabsOf.quests.push(el('section', { class: 'section' }, el('h2', {}, 'Quests'),
      el('div', { class: 'ebisu-left' }, typeof PantheonCharts !== 'undefined' ? PantheonCharts.scoreRing(q.done, q.total, { size: 84, text: lughShare(q.done, q.total), label: 'quests finished', colour: 'var(--ok)' }) : lughBar(q.done, q.total),
        el('div', {}, el('div', { class: 'hero-num' }, el('b', {}, String(q.done)), el('span', {}, 'of ' + q.total + ' quests finished')),
          left.length ? el('div', { class: 'hero-sub' }, started.length + ' started, ' + notStarted.length + ' not started') : null)),
      started.length ? el('div', {}, el('h3', {}, 'Started'), el('div', { class: 'world-chips' }, ...started.map(x => el('span', { class: 'world-task lugh-started' }, x.name)))) : null,
      notStarted.length ? el('div', {}, el('h3', {}, 'Not started'), el('div', { class: 'world-chips' }, ...notStarted.map(x => el('span', { class: 'world-task' }, x.name)))) : null,
      left.length ? null : el('p', { class: 'dim' }, 'Every quest in the game data is finished.')));
  }

  // ---------- Star chart ----------
  const s = PantheonProgress.starChart((gameFiles.ExportRegions && gameFiles.ExportRegions.ExportRegions) || [], account);
  if (s.total) {
    const t = el('table', { class: 'data no-names' }, el('tr', {}, el('th', {}, 'Planet'), el('th', {}, 'Nodes done'), el('th', {}, 'Steel Path'), el('th', {}, 'Still to do')));
    for (const p of s.planets) t.append(el('tr', {}, el('td', {}, p.name), el('td', {}, p.done + ' of ' + p.total), el('td', {}, p.steel + ' of ' + p.total), el('td', { class: 'dim' }, p.left.slice(0, 12).join(', ') + (p.left.length > 12 ? ' and ' + (p.left.length - 12) + ' more' : ''))));
    // (Redesign, s57) Two rings (the chart, the Steel Path) and a card per planet with both as bars; the table under a box.
    const C2 = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
    const meter = (v, total, cls, label) => el('div', { class: 'cov-meter ' + cls, role: 'img', 'aria-label': label + ': ' + v + ' of ' + total }, el('i', { style: 'width:' + (total ? v / total * 100 : 0).toFixed(1) + '%' }));
    tabsOf.chart.push(el('section', { class: 'section' }, el('h2', {}, 'Star chart'),
      el('div', { class: 'hero' },
        el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Star chart'), el('div', { class: 'ebisu-left' }, C2 ? C2.scoreRing(s.done, s.total, { size: 84, text: lughShare(s.done, s.total), label: 'nodes done', colour: 'var(--ok)' }) : null,
          el('div', { class: 'hero-num' }, el('b', {}, String(s.done)), el('span', {}, 'of ' + s.total + ' nodes')))),
        el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Steel Path'), el('div', { class: 'ebisu-left' }, C2 ? C2.scoreRing(s.steel, s.total, { size: 84, text: lughShare(s.steel, s.total), label: 'nodes on the Steel Path', colour: 'var(--fail)' }) : null,
          el('div', { class: 'hero-num' }, el('b', {}, String(s.steel)), el('span', {}, 'of ' + s.total + ' nodes'))))),
      el('div', { class: 'cov-cards' }, ...s.planets.map(p => el('section', { class: 'figure cov-card' + (p.done === p.total && p.steel === p.total ? ' lugh-full' : '') },
        el('div', { class: 'figure-name' }, p.name),
        el('div', { class: 'lugh-row' }, el('span', {}, 'Nodes'), meter(p.done, p.total, '', 'Nodes done'), el('b', {}, p.done + '/' + p.total)),
        el('div', { class: 'lugh-row' }, el('span', {}, 'Steel Path'), meter(p.steel, p.total, 'lugh-steel', 'Steel Path'), el('b', {}, p.steel + '/' + p.total)),
        p.left.length ? el('div', { class: 'figure-note', title: p.left.join(', ') }, 'Left: ' + p.left.slice(0, 4).join(', ') + (p.left.length > 4 ? ' and ' + (p.left.length - 4) + ' more' : '')) : null))),
      plainDetails('lugh.chartTable', 'As a table, with every node still to do', el('div', { class: 'table-wrap' }, t))));
  }

  // ---------- Syndicates, intrinsics, focus ----------
  const sum = account.summary || {};
  if ((sum.standing || []).length) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Syndicate'), el('th', {}, 'Rank'), el('th', {}, 'Standing')));
    for (const a of sum.standing) t.append(el('tr', {}, el('td', {}, typeof syndicateBadge === 'function' ? syndicateBadge(a.name, 's') : null, typeof syndicateBadge === 'function' ? null : a.name), el('td', {}, a.rank == null ? '-' : String(a.rank)), el('td', {}, lughNumber(a.standing))));
    tabsOf.more.push(el('section', { class: 'section' }, el('h2', {}, 'Syndicates'), el('div', { class: 'table-wrap' }, t),
      el('p', {}, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => show('ebisu') }, 'Standing, limits and trade-ins in Ebisu'))));
  }
  const small = [];
  // (Redesign, s57) Intrinsics as bars of rank out of 10, Focus as bars of points.
  const C3 = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
  if ((sum.intrinsics || []).length) small.push(C3 ? el('div', {}, el('h3', {}, 'Intrinsics'), C3.bars(sum.intrinsics.map(i => ({ label: i.name, value: i.rank, text: 'rank ' + i.rank + ' of 10' })), { label: 'Intrinsics, rank of 10', max: 10 }))
    : el('p', {}, el('b', {}, 'Intrinsics: '), sum.intrinsics.map(i => i.name + ' ' + i.rank).join(', ') + '.'));
  // (s58, plan 39 B) Unspent intrinsic points, and which next ranks they pay for (rank n costs n points).
  const ip = sum.intrinsicPoints;
  if (ip) for (const [label, side] of [['Railjack', ip.railjack], ['Drifter', ip.drifter]]) {
    if (!side || (!side.points && !side.next.length)) continue;
    const nextText = !side.next.length ? 'every class is at rank 10' : side.affordable.length === side.next.length ? 'enough for the next rank of every class below 10 (' + side.next.map(n => n.name.replace(/^(Railjack|Drifter) /, '') + ' ' + n.to + ', ' + n.cost + ' points').join('; ') + ')'
      : side.affordable.length ? 'enough for ' + side.affordable.map(n => n.replace(/^(Railjack|Drifter) /, '')).join(', ') + '; the cheapest next rank costs ' + side.next[0].cost : 'the cheapest next rank costs ' + side.next[0].cost;
    small.push(el('p', {}, el('b', {}, label + ' intrinsic points unspent: '), lughNumber(side.points) + ' — ' + nextText + '.'));
  }
  if (sum.focus && (sum.focus.points || []).length) small.push(C3 ? el('div', {}, el('h3', {}, 'Focus'), C3.bars(sum.focus.points.map(f => ({ label: f.school + (f.school === sum.focus.active ? ' (active)' : ''), value: f.points, text: lughNumber(f.points) + ' points' })), { label: 'Focus points by school' }))
    : el('p', {}, el('b', {}, 'Focus: '), sum.focus.points.map(f => f.school + ' ' + lughNumber(f.points)).join(', ') + (sum.focus.active ? '. Active school: ' + sum.focus.active : '') + '.'));
  if (sum.helminth) small.push(el('p', {}, el('b', {}, 'Helminth: '), (sum.helminth.subsumed || []).length + ' Warframes subsumed.'));
  if (small.length) tabsOf.more.push(el('section', { class: 'section' }, el('h2', {}, 'Other progress'), ...small));
  tabsOf.records.push(...lughRecords());
  const none = text => [el('p', { class: 'dim' }, text)];
  const list = [
    { id: 'mastery', label: 'Mastery', draw: () => tabsOf.mastery },
    { id: 'quests', label: 'Quests', count: q.total ? q.total - q.done : null, draw: () => (tabsOf.quests.length ? tabsOf.quests : none('The game data lists no quests.')) },
    { id: 'chart', label: 'Star chart', draw: () => (tabsOf.chart.length ? tabsOf.chart : none('The game data lists no star chart.')) },
    { id: 'more', label: 'Syndicates and more', draw: () => (tabsOf.more.length ? tabsOf.more : none('Your account shows no syndicate standing, intrinsics or focus yet.')) },
    { id: 'records', label: 'Records', draw: () => (tabsOf.records.length ? tabsOf.records : none('Your account shows no collections, research, bounties, crew or Specters yet.')) },
    // (Roadmap item 65, E4) the systems not used yet and what each opens for builds: lugh-breadth.js
    { id: 'breadth', label: 'Breadth', draw: () => (typeof lughBreadthSection === 'function' ? lughBreadthSection() : none('The breadth view could not be read.')) }];
  if (typeof subTabs === 'function') parts.push(subTabs('lugh', list));
  else for (const t of list) parts.push(...t.draw());
  return parts;
}

// (s58, plan 39 C) The account's other records: collections, Simaris' research, bounties and job chains done, the
// Railjack crew, Duviri runs and Specters. Names come from the game data where it has them.
function lughPathName(id) {
  const row = typeof catalogueById !== 'undefined' && catalogueById ? catalogueById.get(id) : null;
  return (row && row.name) || (typeof guessedName === 'function' ? guessedName(id) : null) || PantheonLabels.name(id);
}
function lughRecords() {
  const out = [], r = account.records || {}, C = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
  const bars = (rows, label, max) => C ? C.bars(rows, max ? { label, max } : { label }) : el('ul', {}, ...rows.map(x => el('li', {}, x.label + ': ' + x.text)));
  if ((r.collectibles || []).length) out.push(el('section', { class: 'section' }, el('h2', {}, 'Collections'),
    el('p', { class: 'dim' }, 'Scannable collections (such as the Somachord tones or the Ludoplex parts) and how many of each you have scanned.'),
    bars(r.collectibles.map(c => ({ label: c.name, value: c.needed ? Math.min(c.scanned, c.needed) : c.scanned, text: c.scanned + (c.needed ? ' of ' + c.needed : '') + ' scanned' })), 'Collections scanned')));
  if ((r.research || []).length) {
    const done = r.research.filter(x => x.done).length;
    out.push(el('section', { class: 'section' }, el('h2', {}, 'Simaris research'), el('p', {}, done + ' of ' + r.research.length + ' research targets done.'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Target'), el('th', {}, 'Scans'), el('th', {}, 'Done')),
        ...r.research.slice().sort((a, b) => (a.done - b.done) || b.scans - a.scans).map(x => el('tr', {}, el('td', {}, x.name), el('td', {}, lughNumber(x.scans)), el('td', {}, x.done ? 'Yes' : 'Not yet')))))));
  }
  if ((r.bounties || []).length || (r.chains || []).length) out.push(el('section', { class: 'section' }, el('h2', {}, 'Bounties'),
    (r.bounties || []).length ? bars(r.bounties.map(b => ({ label: b.place, value: b.done, text: b.done + (b.done === 1 ? ' bounty' : ' bounties') + ' with every stage done, ' + b.stages + ' stages in all' })), 'Bounties done by place') : null,
    (r.chains || []).length ? el('p', {}, el('b', {}, 'Job chains: '), r.chains.map(c => c.name + ' (' + PantheonFormat.plural(c.jobs, 'job') + ')').join(', ') + '.') : null,
    el('p', { class: 'dim' }, 'The game keeps the bounties you have finished, not every one you started. Where a bounty was taken is read from its name.')));
  const crew = account.crew || [];
  if (crew.length) {
    const SK = [['piloting', 'Piloting'], ['gunnery', 'Gunnery'], ['engineering', 'Engineering'], ['combat', 'Combat'], ['survivability', 'Endurance']];
    out.push(el('section', { class: 'section' }, el('h2', {}, 'Railjack crew'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'From'), ...SK.map(([, l]) => el('th', {}, l))),
        ...crew.map(c => el('tr', {}, el('td', {}, (c.syndicate || 'Unknown') + (c.grade ? ' (' + c.grade.replace(/([a-z])([A-Z])/g, '$1 $2') + ')' : '')), ...SK.map(([k]) => el('td', {}, String(c.skills[k]))))))),
      el('p', { class: 'dim' }, 'Your hired crew by the syndicate they came from, with the points in each skill. Their names are not kept.')));
  }
  if (account.duviri) out.push(el('section', { class: 'section' }, el('h2', {}, 'Duviri'), el('p', {}, 'Duviri runs finished: ' + lughNumber(account.duviri.runs) + '.')));
  const sp = account.specters || [];
  if (sp.length) out.push(el('section', { class: 'section' }, el('h2', {}, 'Specters'),
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Specter'), el('th', {}, 'Warframe'), el('th', {}, 'Primary'), el('th', {}, 'Secondary'), el('th', {}, 'Melee')),
      ...sp.map(x => el('tr', {}, el('td', {}, lughPathName(x.type)), ...[x.frame, x.primary, x.secondary, x.melee].map(p => el('td', {}, p ? lughPathName(p) : '-')))))),
    el('p', { class: 'dim' }, 'The gear each Specter you made carries.')));
  return out;
}
