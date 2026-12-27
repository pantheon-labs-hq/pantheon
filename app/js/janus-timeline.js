// Pantheon: Janus's Timeline tab (data convergence, step 5). Everything that happened to the account, newest first,
// from the helper's /api/account/timeline (helper/Pantheon.Timeline.psm1, made from the account's event log): inventory
// copies, DE's readings and checks, missions, trades, purchases, the Helminth, boosters, mods ranked up. Paged ("Show older"), with a
// filter by kind. One panel, with its loading, empty, stale and error states; never a game path on the page (a thing
// an entry names is named here, else "an item").
'use strict';

const janusTimeline = { key: null, entries: [], next: 0, total: 0, state: 'idle', error: '', kind: 'all', notes: [], loadedAt: 0 };
const TIMELINE_KINDS = [
  ['all', 'Everything'], ['ee-mission', 'Missions'], ['import', 'Inventory copies'], ['de-read', 'DE\'s profile'],
  ['de-stats', 'Lifetime numbers'], ['de-check', 'DE checks'], ['ee-trade', 'Trades'], ['ee-purchase', 'Purchases'],
  ['ee-checkpoint', 'Descendia'], ['feeding,infusion', 'Helminth'], ['booster', 'Boosters'], ['invigoration', 'Invigorations'], ['mod-rank', 'Mods ranked up']
];
const TIMELINE_SOURCES = { aleca: 'AlecaFrame', json: 'inventory file', 'de-profile': 'DE\'s profile', eelog: 'game log', account: 'inventory copy', manual: 'you' };

// The page's words for what an entry names (refs): a node's name, an item's, a Warframe's.
function timelineRefName(kind, value) {
  if (typeof value !== 'string' || !value) return null;
  const C = typeof PantheonCodex !== 'undefined' ? PantheonCodex : null;
  const row = typeof catalogueById !== 'undefined' && catalogueById ? (catalogueById.get(value) || (C ? catalogueById.get(C.idOf(value)) : null)) : null;
  const n = (row && row.name) || (C ? C.aliasName(value) : null);
  return typeof n === 'string' && n && !/\/Lotus\//.test(n) ? n : null;
}

function timelineSummary(entry) {
  let text = typeof entry.summary === 'string' ? entry.summary : '';
  if (/\/Lotus\/|undefined|NaN|\[object /.test(text)) text = 'Something changed';
  const refs = entry.refs && typeof entry.refs === 'object' ? entry.refs : {};
  const named = [];
  if (refs.node) { const n = timelineRefName('node', refs.node); if (n && text.indexOf(n) < 0) named.push(n); }
  if (refs.item) { const n = timelineRefName('item', refs.item); if (n) text = text.replace(/^Bought an item/, 'Bought ' + n); }
  if (refs.frame) { const n = timelineRefName('frame', refs.frame); if (n) text = text.replace(/^A Warframe was invigorated/, n + ' was invigorated'); }
  if (refs.mod) { const n = timelineRefName('mod', refs.mod); if (n) text = text.replace(/^A mod was/, n + ' was'); }
  if (refs.booster) { const n = timelineRefName('booster', refs.booster); if (n) text = text.replace(/^A booster/, n); }
  return named.length ? text + ' — ' + named.join(', ') : text;
}

// The entries as the list shows them, newest first. The check against DE's profile runs again each time the account is
// read, against the same reading of the profile, and all of those carry that reading's time: one evening showed it seven
// times in one minute. Of the checks of one reading only the last made is shown (the helper lists them in the order they
// were made). Nothing else is left out.
function timelineShown(entries) {
  const last = new Map();
  for (const e of entries) if (e.kind === 'de-check') last.set(Number(e.at), e);
  return entries.filter(e => e.kind !== 'de-check' || last.get(Number(e.at)) === e);
}

async function timelineLoad(key, more) {
  if (janusTimeline.state === 'loading') return;
  if (!more) { janusTimeline.entries = []; janusTimeline.next = 0; }
  janusTimeline.key = key; janusTimeline.state = 'loading'; janusTimeline.error = '';
  try {
    const q = '/api/account/timeline?key=' + encodeURIComponent(key) + '&limit=50' + (more && janusTimeline.next ? '&before=' + janusTimeline.next : '') +
      (janusTimeline.kind !== 'all' ? '&kinds=' + encodeURIComponent(janusTimeline.kind) : '');
    const r = await api(q);
    if (!r || !Array.isArray(r.entries)) throw new Error('the helper gave no timeline');
    const good = r.entries.filter(e => e && Number.isFinite(Number(e.at)) && Number(e.at) > 0 && typeof e.summary === 'string');
    janusTimeline.entries = janusTimeline.entries.concat(good);
    janusTimeline.next = Number(r.next) || 0; janusTimeline.total = Number(r.total) || 0;
    janusTimeline.notes = Array.isArray(r.notes) ? r.notes.filter(n => typeof n === 'string').slice(0, 5) : [];
    janusTimeline.state = r.pending ? 'pending' : 'ready'; janusTimeline.loadedAt = Date.now();
  } catch (e) {
    janusTimeline.state = 'error'; janusTimeline.error = (e && e.message) || 'it did not answer';
    console.warn('Janus timeline:', janusTimeline.error);
  }
  if (typeof current !== 'undefined' && current === 'janus' && typeof show === 'function') show('janus');
}

function renderJanusTimeline() {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  const box = el('section', { class: 'card section', 'aria-labelledby': 'tl-head' }, el('h2', { id: 'tl-head' }, 'Timeline'));
  if (!meta || !meta.key) { box.append(el('p', { class: 'dim' }, 'No account yet. Load it in Muninn.')); return [box]; }
  if (janusTimeline.key !== meta.key) { timelineLoad(meta.key, false); box.append(el('p', { class: 'dim', role: 'status' }, 'Reading your account’s timeline…')); return [box]; }
  const pick = el('select', { 'aria-label': 'Show', onchange: ev => { janusTimeline.kind = ev.target.value; timelineLoad(meta.key, false); } },
    ...TIMELINE_KINDS.map(([id, label]) => el('option', { value: id, selected: janusTimeline.kind === id ? '' : null }, label)));
  box.append(el('p', {}, el('label', {}, 'Show ', pick)));
  if (janusTimeline.state === 'error') box.append(el('p', { class: 'warn', role: 'alert' }, 'Couldn’t read the timeline (' + janusTimeline.error + '). ',
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => timelineLoad(meta.key, false) }, 'Try again')));
  if (janusTimeline.state === 'pending') box.append(el('p', { class: 'dim', role: 'status' }, 'Your account’s record is still being made. It fills in shortly.'));
  if (janusTimeline.state === 'loading' && !janusTimeline.entries.length) box.append(el('p', { class: 'dim', role: 'status' }, 'Reading your account’s timeline…'));
  if (janusTimeline.state === 'ready' && !janusTimeline.entries.length) box.append(el('p', { class: 'dim' }, janusTimeline.kind === 'all' ? 'Nothing yet. It starts with your next inventory read or mission.' : 'Nothing of this kind yet.'));
  if (janusTimeline.loadedAt && Date.now() - janusTimeline.loadedAt > 30 * 60000) box.append(el('p', { class: 'dim' }, 'Read ' + formatLocal(janusTimeline.loadedAt) + '. ',
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => timelineLoad(meta.key, false) }, 'Read again')));
  if (janusTimeline.entries.length) {
    let day = '';
    const list = el('ol', { class: 'plain tl-list' });
    for (const e of timelineShown(janusTimeline.entries)) {
      const d = new Date(Number(e.at)).toDateString();
      if (d !== day) { day = d; list.append(el('li', { class: 'tl-day' }, el('strong', {}, PantheonFormat.when(Number(e.at), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })))); }
      const src = TIMELINE_SOURCES[e.source] || 'Pantheon';
      list.append(el('li', {}, el('span', { class: 'tl-when' }, PantheonFormat.when(Number(e.at), { hour: '2-digit', minute: '2-digit' })), ' ',
        timelineSummary(e), ' ', el('span', { class: 'dim' }, '(' + src + ')')));
    }
    box.append(list);
    if (janusTimeline.next) box.append(el('p', {}, el('button', { class: 'btn btn-secondary', type: 'button', disabled: janusTimeline.state === 'loading' ? '' : null, onclick: () => timelineLoad(meta.key, true) }, 'Show older')));
  }
  // (While pending the helper's note says what the line above says.)
  if (janusTimeline.state !== 'pending') for (const n of janusTimeline.notes) box.append(el('p', { class: 'dim' }, n));
  return [box];
}
