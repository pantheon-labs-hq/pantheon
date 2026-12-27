// Huginn: DE's official news and patch notes (plan docs/planning/19-official-news.md, step N-A). The helper reads
// the forum feeds, the in-game news and, once, older posts from the Wayback Machine; this page lists them, opens one,
// shows when the next check is and lets the player keep or leave out an announcement.
// Uses the page's shared helpers from main.js (el, api, postJson, formatLocal, current).
'use strict';

let huginnData = null;      // /api/news; null = not asked yet, false = being read or failed
let huginnPost = null;      // the post open now (its full record), or null for the list
let huginnFilter = { source: 'all', kind: 'all', q: '', leftOut: false };
let huginnPoll = null;
let huginnProblem = '';
let huginnRelease = null;     // the open release: { key, name, posts (full), read, mode: 'items' | 'sections' | 'numbers', q, open (item id), check (N-C) }
let huginnIndex = null;       // names to look for (PantheonNews.nameIndex), built once the game data is read; false = no game data

// What DE's own update and hotfix notes say was released (PantheonRelease.evidence), for the "is it in the game?"
// rule: read from the kept PC patch notes, once per set of kept posts. Empty when news reading has kept nothing.
let huginnEvidenceCache = null;   // { stamp, ev }
const huginnPostCache = new Map();  // full posts by id (patch notes do not change once kept, unless edited)
async function huginnEvidence() {
  try {
    const d = await huginnNews();
    const heads = (d.posts || []).filter(p => PantheonNews.isPatchNotes(p) && (p.kind === 'update' || p.kind === 'hotfix'));
    const stamp = heads.map(p => p.id + ':' + (p.editedAt || '')).join(',');
    if (huginnEvidenceCache && huginnEvidenceCache.stamp === stamp) return huginnEvidenceCache.ev;
    const posts = [];
    for (const h of heads) {
      const key = h.id + ':' + (h.editedAt || '');
      if (!huginnPostCache.has(key)) { try { huginnPostCache.set(key, await api('/api/news/post?id=' + encodeURIComponent(h.id))); } catch (e) { continue; } }
      posts.push(huginnPostCache.get(key));
    }
    huginnEvidenceCache = { stamp, ev: PantheonRelease.evidence(posts) };
    return huginnEvidenceCache.ev;
  } catch (e) { return new Map(); }
}

// Names of things joined to game ids: the catalogue (game data) and the ability table. Built once per game build.
async function huginnNames() {
  if (huginnIndex && huginnIndex.build === (typeof catalogueBuild !== 'undefined' ? catalogueBuild : null)) return huginnIndex;
  try {
    if (!dataStatus) dataStatus = gameDataStatus(await api('/api/gamedata'));
    const rows = await loadCatalogue();
    const w = await loadWiki();
    if (!rows) { huginnIndex = false; return null; }
    // Abilities not confirmed in the game (an unreleased frame's, an NPC's) are not looked for (PantheonRelease).
    const ids = PantheonRelease.knownIds(rows);
    const ev = await huginnEvidence();
    const keep = (name) => PantheonRelease.abilityState(w.abilities, name, ids, ev).state !== 'unconfirmed';
    huginnIndex = Object.assign(PantheonNews.nameIndex(rows, w && w.abilities, keep), { build: catalogueBuild });
  } catch (e) { huginnIndex = false; }
  return huginnIndex || null;
}

async function huginnOpenRelease(rel) {
  huginnRelease = { key: rel.key, name: rel.name, heads: rel.posts, posts: null, read: null, mode: typeof account !== 'undefined' && account ? 'mine' : 'items', q: '', open: null, loading: true };
  huginnRedraw();
  const posts = [];
  for (const h of rel.posts) {
    try { posts.push(await api('/api/news/post?id=' + encodeURIComponent(h.id))); } catch (e) { /* a post that cannot be read is left out */ }
  }
  const index = await huginnNames();
  if (!huginnRelease || huginnRelease.key !== rel.key) return;
  huginnRelease.posts = posts;
  huginnRelease.read = PantheonNews.readRelease(posts, index);
  huginnRelease.linked = !!index;
  huginnRelease.loading = false;
  huginnRedraw();
  window.scrollTo(0, 0);
}

// N-C: the release's number changes checked against the patch almanac (Mímir's comparison of the two game builds
// kept on this PC). r.check = { state: 'reading' | 'done' | 'none', result, previous, current }.
async function huginnCheckRelease(r) {
  r.check = { state: 'reading' };
  huginnRedraw();
  let alm = null;
  try { if (!dataStatus) dataStatus = gameDataStatus(await api('/api/gamedata')); alm = await loadAlmanac(); } catch (e) { alm = null; }
  if (huginnRelease !== r) return;
  r.check = alm ? { state: 'done', previous: alm.previous, current: alm.current, result: PantheonNews.checkChanges(r.read.changes, alm.numbers, r.read.items.map(i => i.id)) } : { state: 'none' };
  huginnRedraw();
}

// For Mímir's almanac: the newest release's number changes, checked against the given almanac. Null when news
// reading has kept no patch notes.
async function huginnNewestChanges(alm) {
  try {
    const d = await huginnNews();
    const rel = PantheonNews.releases(d.posts || [])[0];
    if (!rel) return null;
    const posts = [];
    for (const h of rel.posts) { try { posts.push(await api('/api/news/post?id=' + encodeURIComponent(h.id))); } catch (e) { /* left out */ } }
    const read = PantheonNews.readRelease(posts, await huginnNames());
    return { release: rel, read, checked: PantheonNews.checkChanges(read.changes, alm ? alm.numbers : null, read.items.map(i => i.id)) };
  } catch (e) { return null; }
}

const HUGINN_CHECK = { confirmed: 'confirmed in the game files', differs: 'the game files show other numbers', 'notes only': 'not in the game files', 'not checked': '' };

// One number change as a list line: the change, buff or nerf, where it was said, and the check. The game files' own
// field names and how the line was tied to its item go on a hover (plain pages, s38).
function huginnChangeLine(c, withItem) {
  const N = PantheonNews;
  const li = el('li', {});
  if (withItem) li.append(el('strong', {}, (c.name || 'Not tied to an item') + ': '));
  li.append(N.changeText(c));
  if (c.effect) li.append(' ', el('span', { class: c.effect === 'buff' ? 'ok' : 'bad' }, c.effect === 'buff' ? '▲ buff' : '▼ nerf'));
  const ck = c.check;
  if (ck && HUGINN_CHECK[ck.state]) {
    const extra = ck.state === 'differs' ? ': ' + ck.fields.slice(0, 3).map(f => N.numberText(f.from) + ' → ' + N.numberText(f.to)).join(', ') :
      ck.why === 'ability' ? ' (the game files have no ability numbers)' : '';
    const fields = ck.state === 'confirmed' ? ck.field : ck.state === 'differs' ? ck.fields.slice(0, 3).map(f => f.path).join(', ') : '';
    li.append(' ', el('span', { class: ck.state === 'confirmed' ? '' : 'dim', title: fields ? 'In the game files: ' + fields : '' }, '· ' + HUGINN_CHECK[ck.state] + extra));
  }
  li.append(el('div', { class: 'dim', 'aria-description': c.via && c.via !== 'line' ? 'Item taken from the ' + c.via : '' }, (c.version ? c.version + ' · ' : '') + (c.section ? c.section + ' · ' : '') + '"' + c.x + '"'));
  return li;
}

function renderHuginnChanges(r) {
  const parts = [];
  const changes = r.check && r.check.state === 'done' ? r.check.result.changes : r.read.changes;
  parts.push(el('p', { class: 'dim' }, 'Numbers the patch notes say changed, by item. Buff or nerf is an estimate.'));
  const btn = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => huginnCheckRelease(r) }, 'Check these numbers in the game files');
  if (r.check && r.check.state === 'reading') btn.disabled = true;
  parts.push(el('p', {}, btn));
  if (r.check && r.check.state === 'reading') parts.push(el('p', { class: 'dim' }, 'Checking the game files…'));
  if (r.check && r.check.state === 'none') parts.push(el('p', { class: 'dim' }, 'Nothing to check against yet. Pantheon keeps the old game files after the next game update.'));
  const how = [
    el('p', { class: 'dim' }, 'Pantheon reads numbers the notes say changed ("from 25 to 32", "25 → 32", "Was 25 / Now 32") and ties each to the item named in the line, its heading, or the line before (hover a line to see which).'),
    el('p', { class: 'dim' }, 'Buff or nerf is a guess from the stat\'s words: lower is better for reload, cost, cooldown, recoil and the like; higher is better for anything else.')];
  if (r.check && r.check.state === 'done') {
    const s = r.check.result.summary;
    // (Redesign, s57) The check as one bar: confirmed, different, not in the game files.
    if (typeof PantheonCharts !== 'undefined') parts.push(PantheonCharts.stackedBar([{ label: 'Confirmed', value: s.confirmed, colour: 'var(--ok)' }, { label: 'Different', value: s.differs, colour: 'var(--fail)' }, { label: 'Not in the game files', value: s.notesOnly, colour: 'var(--track)' }], { label: 'The notes\' numbers checked in the game files' }));
    parts.push(el('p', {}, 'Checked in the game files: ' + s.confirmed + ' confirmed · ' + s.differs + ' different · ' + s.notesOnly + ' not in the game files' + (s.unannounced ? ' · ' + s.unannounced + ' changed without a mention here' : '') + '.'));
    how.push(el('p', { class: 'dim' }, 'The check compares the game files of game version ' + r.check.previous + ' with ' + r.check.current + ' (the two Mímir keeps). It only fits an update that came out between those two; for an older update most changes read "not in the game files". Abilities are never in the game files, so their changes are never confirmed.'));
  }
  parts.push(plainDetails('huginn.numbers', 'How we worked it out', ...how));
  if (!changes.length) { parts.push(el('p', { class: 'dim' }, 'No number changes found in this update.')); return parts; }
  const groups = new Map();
  for (const c of changes) { const k = c.id || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
  const keys = [...groups.keys()].sort((a, b) => (a ? 0 : 1) - (b ? 0 : 1) || groups.get(b).length - groups.get(a).length || String(groups.get(a)[0].name).localeCompare(String(groups.get(b)[0].name)));
  for (const k of keys.slice(0, 150)) {
    const list = groups.get(k);
    const head = k ? list[0].name + ' · ' + list[0].category : 'Not tied to an item';
    const buffs = list.filter(c => c.effect === 'buff').length, nerfs = list.filter(c => c.effect === 'nerf').length;
    // (Redesign, s57) The item's picture, and its buffs and nerfs as coloured pills.
    parts.push(el('div', { class: 'card' }, el('h3', { class: 'hg-head' }, k && typeof itemPicture === 'function' ? itemPicture(k, 's', '') : null, head,
      buffs ? el('span', { class: 'th-pill th-fine' }, '▲ ' + buffs + ' buff' + (buffs > 1 ? 's' : '')) : null, nerfs ? el('span', { class: 'th-pill th-bad' }, '▼ ' + nerfs + ' nerf' + (nerfs > 1 ? 's' : '')) : null,
      !buffs && !nerfs ? el('span', { class: 'dim' }, ' · ' + list.length + PantheonFormat.word(list.length, ' change', ' changes')) : null),
      el('ul', {}, ...list.slice(0, 60).map(c => huginnChangeLine(c, false)))));
  }
  if (keys.length > 150) parts.push(el('p', { class: 'dim' }, '…and ' + (keys.length - 150) + ' more items.'));
  if (r.check && r.check.state === 'done' && r.check.result.unannounced.length) {
    const u = r.check.result.unannounced;
    parts.push(plainDetails('huginn.unannounced', 'Changed in the game files but not in these notes (' + u.length + ')',
      el('ul', {}, ...u.slice(0, 100).map(e => el('li', {}, e.name, el('span', { class: 'dim' }, ' · ' + e.fields.slice(0, 4).map(f => f.path + ' ' + PantheonNews.numberText(f.from) + ' → ' + PantheonNews.numberText(f.to)).join(', ') + (e.fields.length > 4 ? ', …' : ''))))),
      u.length > 100 ? el('p', { class: 'dim' }, '…and ' + (u.length - 100) + ' more (Mímir lists them all).') : null));
  }
  return parts;
}

// N-D: the release's items that touch this account (PantheonNews.forAccount), worked out once per release and
// account; the goals come from Ganesha (what they hold and still need, Kairos' kairosWanted).
function huginnForYou(r) {
  if (typeof account === 'undefined' || !account) return null;
  if (typeof ganeshaGoals !== 'undefined' && ganeshaGoals === null && typeof loadGaneshaGoals === 'function') {
    if (!r.goalsAsked) { r.goalsAsked = true; loadGaneshaGoals().then(() => { r.forYou = null; huginnRedraw(); }); }
  }
  const missions = typeof accountMissions !== 'undefined' && accountMissions ? accountMissions : [];
  // (bug hunt 4) The drop tables are part of it: without them a resource that both drops and is crafted is listed by
  // its ingredients (PantheonWatch.wanted), and that list was kept after the tables came.
  const stamp = (typeof accountLoadedFor !== 'undefined' ? accountLoadedFor : '') + '|' + (typeof ganeshaGoals !== 'undefined' && ganeshaGoals ? ganeshaGoals.length : 'none') + '|' + missions.length + '|' + (typeof dropIndex !== 'undefined' && dropIndex ? 'drops' : 'no drops');
  if (r.forYou && r.forYouFor === stamp) return r.forYou;
  let wanted = [];
  try { wanted = typeof kairosWanted === 'function' ? kairosWanted() : []; } catch (e) { wanted = []; }
  // Lachesis: the gear taken on recorded missions (EE.log) comes first.
  const usage = typeof PantheonPlay !== 'undefined' && missions.length ? PantheonPlay.usage(missions) : [];
  r.forYou = PantheonNews.forAccount(r.read, PantheonNews.accountIndex(account, wanted, usage));
  r.forYouFor = stamp;
  return r.forYou;
}

// N-D, drops: DE's drop-table changes for what you farm (goals, gains on recorded missions, nodes you play). The
// tables are compared by copy, not by release: the box says which two copies, so it is read beside the notes.
function huginnDropBox() {
  const box = el('section', { class: 'section' }, el('h3', {}, 'Drop tables'), el('p', { class: 'dim' }, 'Checking the drop tables…'));
  (async () => {
    try { if (!dataStatus) dataStatus = gameDataStatus(await api('/api/gamedata')); await loadCatalogue(); } catch (e) { /* below */ }
    const diff = await loadDropDiff();
    if (!diff) { box.replaceChildren(el('h3', {}, 'Drop tables'), el('p', { class: 'dim', 'aria-description': 'An older copy is kept after the next game update, or when the daily check finds DE changed the drop tables.' }, 'No older drop tables to compare with yet.')); return; }
    box.replaceChildren(el('h3', {}, 'Drop tables'), el('p', { class: 'dim', title: dropDiffSource(diff) }, diff.changes.length ? diff.changes.length + PantheonFormat.word(diff.changes.length, ' drop chance changed', ' drop chances changed') + ' (Mímir lists them all).' : 'No drop chances changed.'),
      ...(diff.changes.length ? renderDropMine(diff, dropInterest(), 20) : []));
  })().catch(() => box.replaceChildren(el('h3', {}, 'Drop tables'), el('p', { class: 'dim' }, 'Couldn\'t compare the drop tables.')));
  return box;
}

function renderHuginnForYou(r) {
  const list = huginnForYou(r);
  if (!list) return [el('p', { class: 'dim' }, 'Load your account in Inventory to see what this update changes for you.')];
  const parts = [huginnDropBox(), el('p', { class: 'dim' }, 'Changes that touch your gear and goals, most relevant first.'),
    plainDetails('huginn.foryou', 'How we worked it out', el('p', { class: 'dim' }, 'Pantheon looks for what the notes name that you took on recorded missions (Lachesis), own, have fitted or infused, or that your Ganesha goals hold or still need, and puts the closest first. It uses its own rules over the notes, no AI. Drop tables are compared copy by copy, not by update, so read them beside the notes.'))];
  if (!list.length) return parts.concat(el('p', {}, 'Nothing in this update touches your gear, mods or goals.'));
  const KIND = { additions: 'Addition', changes: 'Change', fixes: 'Fix', known: 'Known issue', topic: '', intro: '' };
  for (const it of list.slice(0, 100)) {
    const box = el('div', { class: 'card' }, el('h3', {}, it.name, el('span', { class: 'dim' }, ' · ' + it.category + (it.also.length ? ' · ' + it.also.join(', ') : ''))),
      el('p', {}, it.reasons.map(x => x.text.charAt(0).toUpperCase() + x.text.slice(1)).join('; ') + '.'));
    const checked = r.check && r.check.state === 'done' ? r.check.result.changes.filter(c => c.id === it.id) : it.changes;
    if (checked.length) box.append(el('p', {}, el('strong', {}, 'Numbers changed')), el('ul', {}, ...checked.map(c => huginnChangeLine(c, false))));
    box.append(el('ul', {}, ...it.lines.slice(0, 10).map(l => el('li', {}, el('span', { class: 'dim' }, (l.version ? l.version + ' · ' : '') + (KIND[l.kind] ? KIND[l.kind] + ' · ' : '') + (l.section ? l.section + ': ' : '')), l.x))));
    if (it.lines.length > 10) box.append(el('p', { class: 'dim' }, '…and ' + (it.lines.length - 10) + ' more lines (By item).'));
    parts.push(box);
  }
  if (list.length > 100) parts.push(el('p', { class: 'dim' }, '…and ' + (list.length - 100) + ' more.'));
  return parts;
}

// N-D, the item view: every kept release read once (per set of kept posts and game build), so Mímir's item page
// can say what the notes changed on it. huginnReads() -> [{ release, read }] or null (no notes kept, or no game data).
let huginnReadsCache = null;   // { stamp, reads } or { stamp, pending: Promise }
async function huginnReads() {
  const d = await huginnNews();
  const rels = PantheonNews.releases(d.posts || []);
  const stamp = rels.map(r => r.posts.map(p => p.id + ':' + (p.editedAt || '')).join(',')).join(';') + '|' + (typeof catalogueBuild !== 'undefined' ? catalogueBuild : '');
  if (huginnReadsCache && huginnReadsCache.stamp === stamp) return huginnReadsCache.reads || huginnReadsCache.pending;
  const pending = (async () => {
    const index = await huginnNames();
    if (!index || !rels.length) return null;
    const reads = [];
    for (const rel of rels) {
      const posts = [];
      for (const h of rel.posts) {
        const key = h.id + ':' + (h.editedAt || '');
        if (!huginnPostCache.has(key)) { try { huginnPostCache.set(key, await api('/api/news/post?id=' + encodeURIComponent(h.id))); } catch (e) { continue; } }
        posts.push(huginnPostCache.get(key));
      }
      reads.push({ release: rel, read: PantheonNews.readRelease(posts, index) });
    }
    huginnReadsCache = { stamp, reads };
    return reads;
  })();
  huginnReadsCache = { stamp, pending };
  return pending;
}

// The box on an item's page: "In the patch notes", filled once the releases are read.
function huginnItemHistory(row) {
  const box = el('div', {}, el('h3', {}, 'In the patch notes'), el('p', { class: 'dim' }, 'Reading the patch notes…'));
  const KIND = { additions: 'Addition', changes: 'Change', fixes: 'Fix', known: 'Known issue', topic: '', intro: '' };
  huginnReads().then(reads => {
    if (!reads) { box.replaceChildren(el('h3', {}, 'In the patch notes'), el('p', { class: 'dim' }, 'No patch notes yet. Huginn collects them while news reading is on (game data is needed too).')); return; }
    const hist = PantheonNews.itemHistory(reads, row.id);
    const out = [el('h3', {}, 'In the patch notes')];
    if (!hist.length) out.push(el('p', { class: 'dim' }, 'Not mentioned in the last ' + reads.length + PantheonFormat.word(reads.length, ' update.', ' updates.')));
    for (const h of hist) {
      const card = el('div', { class: 'card' }, el('p', {}, el('strong', {}, 'Update ' + h.key + ': ' + h.name), el('span', { class: 'dim' }, ' · ' + formatLocal(h.at) + (h.also.length ? ' · ' + h.also.join(', ') : ''))));
      if (h.changes.length) card.append(el('ul', {}, ...h.changes.map(c => huginnChangeLine(c, false))));
      card.append(el('ul', {}, ...h.lines.slice(0, 12).map(l => el('li', {}, el('span', { class: 'dim' }, (l.version ? l.version + ' · ' : '') + (KIND[l.kind] ? KIND[l.kind] + ' · ' : '')), l.x))));
      if (h.lines.length > 12) card.append(el('p', { class: 'dim' }, '…and ' + (h.lines.length - 12) + ' more lines (Huginn, Updates).'));
      out.push(card);
    }
    box.replaceChildren(...out);
  }).catch(() => box.replaceChildren(el('h3', {}, 'In the patch notes'), el('p', { class: 'dim' }, 'Couldn\'t read the patch notes.')));
  return box;
}

function renderHuginnRelease(r) {
  const N = PantheonNews;
  const parts = [el('p', {}, el('button', { class: 'btn btn-quiet', onclick: () => { huginnRelease = null; huginnRedraw(); } }, '← All updates'))];
  parts.push(el('h2', {}, 'Update ' + r.key + ': ' + r.name));
  const list = el('ul', {}, ...r.heads.map(p => el('li', {}, el('a', { href: '#', onclick: e => { e.preventDefault(); huginnOpen(p.id); } }, N.label(p)), ' — ' + formatLocal(p.publishedAt) + ' · ',
    huginnLink(p.link, 'on the forum'), p.via === 'wayback' ? el('span', { class: 'dim' }, ' (saved copy)') : '')));
  parts.push(el('section', { class: 'section' }, el('h3', {}, 'Posts in this update'), list));
  if (r.loading || !r.read) { parts.push(el('p', { class: 'dim' }, 'Reading the posts…')); return parts; }
  if (!r.linked) parts.push(el('p', { class: 'dim' }, 'Game data isn\'t loaded yet, so items can\'t be picked out. The notes by section are below.'));
  const modeBtn = (m, text) => el('button', { class: 'btn ' + (r.mode === m ? 'btn-secondary' : 'btn-quiet'), onclick: () => { r.mode = m; huginnRedraw(); } }, text);
  const forYou = huginnForYou(r);
  // (Redesign, s57) The update at a glance: what it names, the numbers it changes as buffs against nerfs, and how many
  // of its items touch you.
  const ch = r.check && r.check.state === 'done' ? r.check.result.changes : r.read.changes;
  const buffs = ch.filter(c => c.effect === 'buff').length, nerfs = ch.filter(c => c.effect === 'nerf').length;
  const fig = (name, value, note) => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, name), el('div', { class: 'figure-value' }, value), note ? el('div', { class: 'figure-note' }, note) : null);
  parts.push(el('div', { class: 'figures' },
    fig('Items named', String(r.read.items.length)), fig('Numbers changed', String(ch.length), buffs || nerfs ? buffs + ' buffs · ' + nerfs + ' nerfs' : ''),
    forYou ? fig('Touch you', String(forYou.length), 'your gear and goals') : null, fig('Sections', String(r.read.sections.length))));
  if ((buffs || nerfs) && typeof PantheonCharts !== 'undefined') parts.push(PantheonCharts.stackedBar([{ label: 'Buffs', value: buffs, colour: 'var(--ok)' }, { label: 'Nerfs', value: nerfs, colour: 'var(--fail)' }].concat(ch.length - buffs - nerfs > 0 ? [{ label: 'Not judged', value: ch.length - buffs - nerfs, colour: 'var(--track)' }] : []), { label: 'The number changes, buffs against nerfs (an estimate)' }));
  if (r.mode === 'mine' && !forYou) r.mode = 'items';
  parts.push(el('p', {}, forYou ? modeBtn('mine', 'For you (' + forYou.length + ')') : '', forYou ? ' ' : '', modeBtn('items', 'By item (' + r.read.items.length + ')'), ' ', modeBtn('sections', 'By section (' + r.read.sections.length + ')'), ' ',
    modeBtn('numbers', 'Numbers changed (' + r.read.changes.length + ')')));
  if (r.mode === 'numbers') return parts.concat(renderHuginnChanges(r));
  if (r.mode === 'mine') return parts.concat(renderHuginnForYou(r));
  const KIND = { additions: 'Addition', changes: 'Change', fixes: 'Fix', known: 'Known issue', topic: '', intro: '' };
  if (r.mode === 'items' && r.read.items.length) {
    const q = el('input', { type: 'search', placeholder: 'Find an item', value: r.q || '', style: 'width:14em' });
    q.addEventListener('change', () => { r.q = q.value; huginnRedraw(); });
    parts.push(el('p', {}, q, ' ', el('span', { class: 'dim' }, 'Everything the notes mention: frames, weapons, mods, arcanes, abilities, resources, quests and places.')));
    const words = String(r.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    const shown = r.read.items.filter(it => words.every(w => (it.name + ' ' + it.also.join(' ')).toLowerCase().includes(w)));
    for (const it of shown.slice(0, 150)) {
      const head = el('h3', {}, el('a', { href: '#', onclick: e => { e.preventDefault(); r.open = r.open === it.id ? null : it.id; huginnRedraw(); } }, it.name),
        el('span', { class: 'dim' }, ' · ' + it.category + (it.also.length ? ' · ' + it.also.join(', ') : '') + ' · ' + it.count + PantheonFormat.word(it.count, ' line', ' lines')));
      const box = el('div', { class: 'card' }, head);
      if (r.open === it.id && it.row && typeof renderItemDetail === 'function') box.append(renderItemDetail(it.row));
      const checked = r.check && r.check.state === 'done' ? r.check.result.changes.filter(c => c.id === it.id) : it.changes || [];
      if (checked.length) box.append(el('p', {}, el('strong', {}, 'Numbers changed')), el('ul', {}, ...checked.map(c => huginnChangeLine(c, false))));
      box.append(el('ul', {}, ...it.lines.slice(0, 40).map(l => el('li', {}, el('span', { class: 'dim' }, (l.version ? l.version + ' · ' : '') + (KIND[l.kind] ? KIND[l.kind] + ' · ' : '') + (l.section ? l.section + ': ' : '')), l.x))));
      if (it.lines.length > 40) box.append(el('p', { class: 'dim' }, '…and ' + (it.lines.length - 40) + ' more lines.'));
      parts.push(box);
    }
    if (shown.length > 150) parts.push(el('p', { class: 'dim' }, '…and ' + (shown.length - 150) + ' more items (find one by name).'));
    return parts;
  }
  const order = ['additions', 'changes', 'fixes', 'known', 'topic', 'intro'];
  const title = { additions: 'Additions', changes: 'Changes', fixes: 'Fixes', known: 'Known issues', topic: 'Topics', intro: 'Opening words' };
  for (const k of order) {
    const secs = r.read.sections.filter(s => s.kind === k && s.lines.length);
    if (!secs.length) continue;
    parts.push(el('h3', {}, title[k] + ' (' + secs.reduce((n, s) => n + s.lines.length, 0) + ')'));
    for (const s of secs) {
      const box = el('div', { class: 'card' }, el('p', {}, el('strong', {}, s.title || title[k]), el('span', { class: 'dim' }, s.version ? ' · ' + s.version : '')));
      box.append(el('ul', {}, ...s.lines.slice(0, 200).map(l => el('li', {}, l.known ? el('strong', {}, 'Known issue: ') : '', l.known ? l.x.replace(/^\s*known issues?\s*:\s*/i, '') : l.x))));
      if (s.lines.length > 200) box.append(el('p', { class: 'dim' }, '…and ' + (s.lines.length - 200) + ' more lines (open the post).'));
      parts.push(box);
    }
  }
  return parts;
}

// (2026-12-19, robustness walk) When a read of the news last failed: the news is asked for again only 15 s later
// (HUGINN_RETRY_MS), by this page, Hermes or the release reads alike, so a helper that cannot answer is not asked at
// every drawing. "Try again" asks at once.
const HUGINN_RETRY_MS = 15000;
let huginnFailedAt = 0;
// The news list: the one read already, else a read now (refused within 15 s of a failed one).
async function huginnNews() {
  if (huginnData && huginnData.posts) return huginnData;
  if (huginnFailedAt && Date.now() - huginnFailedAt < HUGINN_RETRY_MS) throw new Error('The news could not be read a moment ago.');
  try { const d = await api('/api/news'); huginnFailedAt = 0; return d; } catch (e) { huginnFailedAt = Date.now(); throw e; }
}
async function loadHuginn(force) {
  if (!force && huginnFailedAt && Date.now() - huginnFailedAt < HUGINN_RETRY_MS) return;
  huginnData = false;
  try { huginnData = await api('/api/news'); huginnProblem = ''; huginnFailedAt = 0; } catch (e) { huginnData = false; huginnFailedAt = Date.now(); huginnProblem = 'Couldn\'t read the news.'; }
  // While a run is going, look again every 2 s.
  clearTimeout(huginnPoll);
  if (huginnData && huginnData.job && huginnData.job.running) huginnPoll = setTimeout(() => loadHuginn().then(huginnRedraw), 2000);
}
// "Check now": the button on Huginn's page and the action of the same name in Go to (plan 49).
async function huginnCheckNow() {
  let problem = '';
  try { await postJson('/api/news/check', {}); } catch (e) { problem = 'Couldn\'t start a check. Is news reading switched on under Settings?'; }
  await loadHuginn(true); if (problem) huginnProblem = problem;   // (loadHuginn clears the line when the news reads fine)
  huginnRedraw();
}
function huginnRedraw() {
  if (typeof current === 'undefined' || current !== 'huginn') return;
  const main = document.getElementById('main');
  if (main.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && main.dataset.view === 'huginn') return;
  swapMain(main, renderHuginn(), 'huginn');
}
// (2026-12-17) One post, every copy of it: DE's page on warframe.com, the forum's post, and the in-game news items
// that link it share one entry in the list; the post page has a tab for each. Opening a folded in-game news item
// opens the post it links, on its In-game news tab.
let huginnPostTab = null;
async function huginnOpen(id, tab) {
  const N = PantheonNews;
  let heads = huginnData && huginnData.posts ? huginnData.posts : null;
  if (!heads) { try { heads = (await api('/api/news')).posts || []; } catch (e) { heads = []; } }
  const folded = N.foldLinked(heads);
  let entry = folded.find(h => h.id === id);
  if (!entry) { entry = folded.find(h => (h.gameNews || []).some(g => g.id === id)) || null; if (entry) tab = 'game'; }
  const openId = entry ? entry.id : id;
  try { huginnPost = await api('/api/news/post?id=' + encodeURIComponent(openId)); } catch (e) { huginnPost = null; huginnProblem = 'Couldn\'t open that post. Try again.'; }
  if (huginnPost) {
    huginnPost.gameNews = entry && entry.gameNews ? entry.gameNews : [];
    const copies = huginnPost.copies || (entry && entry.copies) || [];
    huginnPost.copies = copies;
    // (2026-12-17) The versions an edit replaced: the index's head line is the one kept current for every copy.
    if (entry && entry.earlier) huginnPost.earlier = entry.earlier;
    if (huginnPost.via === 'site' && copies.includes('forum')) {
      try { huginnPost.forumCopy = await api('/api/news/post?id=' + encodeURIComponent(openId) + '&copy=forum'); huginnPost.forumCopy.isForumCopy = true; } catch (e) { huginnPost.forumCopy = false; }
    }
    // An in-game news item whose post Huginn does not keep: say so (the item is only its one line).
    if (huginnPost.source === 'world') huginnPost.linkedMissing = N.linkedPost(huginnPost, heads);
  }
  huginnPostTab = tab || null;
  huginnRedraw();
  window.scrollTo(0, 0);
}
async function huginnChoose(id, relevant) {
  let problem = '';
  try { await postJson('/api/news/relevance', { id, relevant }); } catch (e) { problem = 'Couldn\'t save that. Try again.'; }
  await loadHuginn(true); if (problem) huginnProblem = problem;
  huginnRedraw();
}
function huginnLink(href, text) {
  return el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
}
function huginnWhen(ms) { return ms ? formatLocal(Number(ms)) : 'never'; }

function huginnBlocks(blocks) {
  const body = el('div', { class: 'card' });
  for (const b of PantheonNews.groupBlocks(blocks)) {
    if (b.t === 'h') body.append(el('h3', {}, b.x));
    else if (b.t === 'ul') body.append(el('ul', {}, ...b.items.map(x => el('li', {}, x))));
    else if (b.t === 'img') body.append(el('p', { class: 'dim' }, 'Picture: ', huginnLink(b.x, 'open it')));
    else body.append(el('p', {}, b.x));
  }
  return body;
}
// One copy of a post: where and when it was posted, its link and its text.
function huginnCopy(c) {
  const N = PantheonNews, out = [];
  const site = c.via === 'site';
  const meta = [site ? 'warframe.com' : (N.SOURCES[c.source] || c.sourceName || c.source), 'posted ' + huginnWhen(c.publishedAt)];
  if (c.via === 'wayback') meta.push('saved copy from ' + huginnWhen(c.archivedAt));
  if (c.earlierCopy) meta.push('this version kept until DE edited it (read ' + huginnWhen(c.earlierUntil) + ')');
  else if (c.editedAt) meta.push('edited by DE since (' + huginnWhen(c.editedAt) + ')');
  out.push(el('p', { class: 'dim' }, meta.join(' · ')));
  if (site && c.siteUrl) out.push(el('p', {}, huginnLink(c.siteUrl, 'Open it on warframe.com')));
  else if (c.link) out.push(el('p', {}, huginnLink(c.link, c.source === 'world' ? 'Open the link' : 'Open the post on the forum')));
  if (c.source === 'world') {
    out.push(el('div', { class: 'card' }, el('p', {}, c.title), el('p', { class: 'dim' }, c.linkedMissing && c.linkedMissing.topic
      ? 'Huginn hasn\'t kept the forum post this links to yet. With "Read the forum through your browser" on (Settings, below the list), it is read with the forum\'s feeds at the next check; until then, open it on the forum.'
      : 'The in-game news gives only this line.')));
  } else if (c.hasMarkup && huginnForumLook()) {
    out.push(huginnLookSwitch(true), huginnFrame(c));
  } else {
    if (c.hasMarkup) out.push(huginnLookSwitch(false));
    out.push(huginnBlocks(c.blocks));
  }
  return out;
}
// (2026-12-17) A forum post as the forum shows it: its own markup (cleaned by the helper) in a frame of its own,
// styled by the forum's theme stylesheets Huginn keeps. Its pictures and videos load from where DE posted them only
// while it is shown. The frame's page runs no script: the helper's content policy for it has no script source
// (allow-scripts is there only for the YouTube players inside it); allow-same-origin lets this page read its
// height. The plain text, with no pictures loaded, stays one click away.
function huginnForumLook() {
  try { return localStorage.getItem('pantheon.huginn.look') !== 'text'; } catch (e) { return true; }
}
function huginnLookSwitch(forum) {
  return el('p', { class: 'dim' }, forum ? 'Shown as on the forum. ' : 'Shown as plain text. ',
    el('button', { class: 'btn btn-quiet', onclick: () => {
      try { localStorage.setItem('pantheon.huginn.look', forum ? 'text' : 'forum'); } catch (e) { /* not kept */ }
      huginnRedraw();
    } }, forum ? 'Show as plain text' : 'Show as on the forum'));
}
const huginnFrameHeights = new Map();
function huginnFrame(c) {
  const copy = c.earlierCopy || (c.isForumCopy ? 'forum' : '');
  const src = '/newsview?id=' + encodeURIComponent(c.id) + (copy ? '&copy=' + encodeURIComponent(copy) : '');
  const frame = el('iframe', { class: 'huginn-forum-frame', src, title: 'The post as the forum shows it',
    sandbox: 'allow-same-origin allow-scripts allow-presentation allow-popups allow-popups-to-escape-sandbox', referrerpolicy: 'no-referrer' });
  if (huginnFrameHeights.has(src)) frame.style.height = huginnFrameHeights.get(src) + 'px';
  const fit = () => {
    try {
      const doc = frame.contentDocument;
      if (!doc || !doc.documentElement) return;
      // The page's height plus the frame's own border, or a scroll bar shows for those 2 pixels.
      const h = Math.ceil(doc.documentElement.scrollHeight) + (frame.offsetHeight - frame.clientHeight);
      if (h > 0) { frame.style.height = h + 'px'; huginnFrameHeights.set(src, h); }
    } catch (e) { /* not readable: the frame keeps its own scroll bar */ }
  };
  // Pictures load after the frame does: its height follows its page's.
  frame.addEventListener('load', () => {
    fit();
    try { if (typeof ResizeObserver !== 'undefined' && frame.contentDocument && frame.contentDocument.body) new ResizeObserver(fit).observe(frame.contentDocument.body); } catch (e) { /* height stays as fitted */ }
  });
  if (typeof ResizeObserver !== 'undefined') {
    let lastWidth = 0;
    new ResizeObserver(entries => { const w = Math.round(entries[0].contentRect.width); if (w !== lastWidth) { lastWidth = w; fit(); } }).observe(frame);
  }
  return frame;
}

// (2026-12-17) A version of the post that an edit by DE replaced, on a tab of its own: read when its tab is opened.
const huginnEarlierCache = new Map();
function huginnEarlierTab(p, e) {
  const key = p.id + '|' + e.copy;
  const box = el('div', {}, el('p', { class: 'dim' }, 'Opening this version…'));
  const fill = v => box.replaceChildren(...(v ? huginnCopy(v) : [el('p', { class: 'dim' }, 'Couldn\'t open this version. Try again.')]).filter(Boolean));
  if (huginnEarlierCache.has(key)) { fill(huginnEarlierCache.get(key)); return [box]; }
  api('/api/news/post?id=' + encodeURIComponent(p.id) + '&copy=' + encodeURIComponent(e.copy)).then(v => {
    v.earlierCopy = e.copy; v.earlierUntil = e.until; huginnEarlierCache.set(key, v); fill(v);
  }).catch(() => fill(null));
  return [box];
}

function renderHuginnPost(p) {
  const N = PantheonNews;
  const parts = [el('p', {}, el('button', { class: 'btn btn-quiet', onclick: () => { huginnPost = null; huginnRedraw(); } }, huginnRelease ? '← Back to the release' : '← All posts'))];
  parts.push(el('h2', {}, p.title));
  parts.push(el('p', { class: 'dim' }, N.label(p)));
  const ann = (p.announced || []).filter(a => a && a.at);
  if (ann.length) {
    parts.push(el('p', {}, el('strong', {}, 'Dates in this post: '), ann.map(a => '"' + a.text + '" = ' + (a.hasTime ? formatLocal(a.at) : new Date(a.at).toLocaleDateString(PantheonFormat.locale(), { timeZone: 'UTC' }))).join(' · ')));
  }
  const tabs = N.copyTabs(p);
  if (tabs.length >= 2) {
    const draw = {
      site: () => huginnCopy(p),
      forum: () => p.via !== 'site' ? huginnCopy(p) : p.forumCopy ? huginnCopy(p.forumCopy) : [el('p', { class: 'dim' }, 'Couldn\'t read the forum\'s copy. Try again.'), p.link ? el('p', {}, huginnLink(p.link, 'Open the post on the forum')) : null],
      game: () => [el('div', { class: 'card' }, ...(p.gameNews || []).map(g => el('p', {}, el('strong', {}, g.title), el('br'),
        el('span', { class: 'dim' }, 'In the game\'s news from ' + huginnWhen(g.publishedAt) + (g.link ? ' · ' : '')), g.link ? huginnLink(g.link, 'Open the link') : '')))]
    };
    parts.push(subTabs('huginn-post', tabs.map(t => ({ id: t.id, label: t.label, draw: t.earlier ? () => huginnEarlierTab(p, t.earlier) : draw[t.id] })), { open: huginnPostTab }));
  } else parts.push(...huginnCopy(p));
  parts.push(el('p', { class: 'dim', 'aria-description': 'Kept as Digital Extremes posted it, cleaned to headings, paragraphs and lists.' + (p.via === 'wayback' ? ' This copy comes from the Internet Archive\'s Wayback Machine.' : '') }, p.hasMarkup && huginnForumLook() ? 'As Digital Extremes posted it. Pictures and videos load from where DE posted them, only while you look at the post.' : 'Text as Digital Extremes posted it. Pictures are links.'));
  return parts;
}

function renderHuginnStatus(d) {
  const N = PantheonNews, s = d.status, now = Date.now();
  // Plain pages (s38): the card says whether news reading is on, when the next check is and how far older posts have
  // come; every source, window and limit is under "Details".
  const sec = el('section', { class: 'section' }, el('h2', {}, 'News checks'));
  const o = s.options || {};
  const b = s.backfill;
  const job = d.job;
  const failing = (s.feeds || []).filter(f => f.problem);
  // (Redesign, s57) The checks at a glance: on or off, the next check, a ring of the sources answering, posts kept.
  const feeds = s.feeds || [];
  sec.append(el('div', { class: 'ebisu-left mm-data' },
    typeof PantheonCharts !== 'undefined' && feeds.length ? PantheonCharts.scoreRing(feeds.length - failing.length, feeds.length, { size: 72, text: (feeds.length - failing.length) + '/' + feeds.length, label: 'sources answering', colour: failing.length ? 'var(--wait)' : 'var(--ok)' }) : null,
    el('div', { class: 'figures' },
      el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'News reading'), el('div', { class: 'figure-value' + (o.enabled ? '' : ' bad') }, o.enabled ? 'On' : 'Off')),
      o.enabled && s.nextAt ? el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Next check'), el('div', { class: 'figure-value mm-small' }, N.relative(s.nextAt, now))) : null,
      el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Posts kept'), el('div', { class: 'figure-value' }, String((d.posts || []).length))))));
  if (!o.enabled) sec.append(el('p', {}, 'News reading is off. Switch it on under Settings.'));
  else sec.append(el('p', {}, 'News reading is on.' + (s.nextAt ? ' Next check ' + N.relative(s.nextAt, now) + '.' : '') + ((s.active || []).length ? ' Checking often now: an update is due.' : '')));
  if (failing.length) sec.append(el('p', { role: 'status' }, failing.length === 1 ? 'One news source isn\'t answering. Pantheon will try again by itself.' : failing.length + ' news sources aren\'t answering. Pantheon will try again by itself.'));
  if (!b) sec.append(el('p', { class: 'dim' }, o.backfillMonths > 0 ? 'Older posts from the last ' + o.backfillMonths + ' months will be fetched on the next check.' : 'Older posts: off.'));
  else sec.append(el('p', { class: 'dim' }, b.phase === 'done' ? 'Older posts: ' + b.kept + ' saved from the last ' + b.months + ' months.' : 'Fetching older posts… ' + b.kept + ' saved so far.' + (b.pausedUntil > now ? ' Paused for a while by the archive.' : '')));
  const btn = el('button', { class: 'btn btn-secondary' }, job && job.running ? 'Checking… (' + (job.step || '') + ')' : 'Check now');
  if (job && job.running) btn.disabled = true;
  btn.addEventListener('click', () => { btn.disabled = true; huginnCheckNow(); });
  sec.append(el('p', {}, btn));
  if (job && job.state === 'failed' && job.problem) sec.append(el('p', { role: 'status', title: 'Details: ' + job.problem }, 'The last check didn\'t work. Pantheon will try again by itself.'));

  // ---------- Details ----------
  const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'News source'), el('th', {}, 'Last checked'), el('th', {}, 'State'), el('th', {}, 'Posts in it')));
  for (const f of s.feeds || []) {
    const state = f.problem ? f.problem + (f.backoffUntil > now ? '; trying again ' + N.relative(f.backoffUntil, now) : '') : f.checkedAt ? 'read' : 'not read yet';
    t.append(el('tr', {}, el('td', {}, huginnLink(f.url.replace(/\.xml\/$/, '/'), f.name)), el('td', {}, f.checkedAt ? N.relative(f.checkedAt, now) : 'never'), el('td', {}, state), el('td', {}, String(f.posts || 0))));
  }
  const lines = [];
  if (o.enabled) lines.push('Regular checks every ' + o.regularHours + ' h' + (s.nextAt ? '; next ' + formatLocal(s.nextAt) : '') + '.');
  for (const w of (s.active || [])) lines.push(N.windowText(w, now) + ' (every ' + o.anticipationMinutes + ' min).');
  const coming = (s.windows || []).filter(w => w.from > now).slice(0, 5);
  for (const w of coming) lines.push(N.windowText(w, now) + '.');
  if (!(s.active || []).length && !coming.length) lines.push('No update time announced in the saved posts.');
  for (const h of s.habit || []) lines.push('Usual ' + h.kind + ' time: ' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][h.weekday] + ' ' + String(h.hour).padStart(2, '0') + ':00 UTC (' + h.count + ' of ' + h.of + ').');
  lines.push('Each source is asked at most once every 10 minutes; a source that refuses waits an hour, then 6.');
  if (b) lines.push('Older posts (the last ' + b.months + ' months, from the Internet Archive\'s Wayback Machine): ' + (b.phase === 'done' ? 'done ' + huginnWhen(b.finishedAt) : b.phase === 'boards' ? 'finding the posts' : 'reading ' + b.queued + ' posts') + '. ' +
    b.kept + ' saved, ' + b.older + ' older than that, ' + (b.missing || []).length + ' with no usable copy.' + (b.pausedUntil > now ? ' Paused by the archive; going on ' + N.relative(b.pausedUntil, now) + '.' : ''));
  const details = [el('div', { class: 'table-wrap' }, t), ...lines.map(l => el('p', { class: 'dim' }, l))];
  if (b && (b.missing || []).length) {
    details.push(el('p', { class: 'dim' }, 'Posts with no usable saved copy (open them on the forum):'),
      el('ul', {}, ...(b.missing || []).slice(0, 50).map(m => el('li', {}, huginnLink(m.url, m.url.replace(/^https:\/\/forums\.warframe\.com\/topic\//, '').replace(/\/$/, '')), ' — ' + m.why))));
  }
  sec.append(plainDetails('huginn.checks', 'Details', ...details));
  return sec;
}

function renderHuginnSettings(d) {
  const o = d.status.options || {};
  const sec = el('section', { class: 'section' }, el('h2', {}, 'Settings'));
  const save = async (k, v) => {
    let problem = '';
    try { await postJson('/api/settings', { [k]: v }); } catch (e) { problem = 'That number is outside what\'s allowed. Try another.'; }
    await loadHuginn(true); if (problem) huginnProblem = problem;
    huginnRedraw();
  };
  const on = el('input', { type: 'checkbox' }); on.checked = !!o.enabled;
  on.addEventListener('change', () => save('news', on.checked ? 'on' : 'off'));
  // (a11y pass) named by the whole line, not only its unit (a screen reader said "hours, spin button")
  const num = (k, val, min, max, unit, name) => {
    const i = el('input', { type: 'number', min: String(min), max: String(max), step: '1', value: String(val), style: 'width:5em', 'aria-label': name + ' (' + unit + ')' });
    i.addEventListener('change', () => save(k, Number(i.value)));
    return el('label', { class: 'field-small' }, i, ' ' + unit);
  };
  const alerts = el('input', { type: 'checkbox' }); alerts.checked = !!o.alerts;
  alerts.addEventListener('change', () => save('newsAlerts', alerts.checked ? 'on' : 'off'));
  // (2026-12-14) The forum's feeds answer programs with Cloudflare's bot check since 2026-12-02: opt-in, they are
  // read through the player's own browser instead. The check, when it asks, shows in the Cephalon panel.
  const viaBrowser = el('input', { type: 'checkbox' }); viaBrowser.checked = !!o.browser;
  viaBrowser.addEventListener('change', () => {
    const v = viaBrowser.checked ? 'on' : 'off';
    if (typeof userSettings !== 'undefined' && userSettings) userSettings = Object.assign({}, userSettings, { newsBrowser: v });   // the panel's watch
    save('newsBrowser', v);
  });
  // (Bug hunt 2026-12-17, BH-004) append() writes a null out as the word "null": what is not there is left out first.
  sec.append(...[
    el('p', {}, el('label', {}, on, ' Read Warframe news')),
    el('p', {}, el('label', {}, alerts, ' Alerts for new updates and hotfixes')),
    el('p', { class: 'dim' }, 'Told once each, after Pantheon has read the notes, and never during a mission: a Windows notification and Pantheon\'s bell, and your phone when you ticked it for your alerts. Kairos\'s Alerts tab has those choices.'),
    el('p', {}, el('label', {}, viaBrowser, ' Read the forum through your browser')),
    el('p', { class: 'dim' }, 'The Warframe forum now answers programs with a bot check, so its update notes, Workshops and announcements can\'t be read the usual way. With this on, Pantheon opens your own browser (Chrome, Edge or another Chromium browser) out of sight a few times a day, reads the three forum feeds and closes it again. If the forum asks you to confirm you\'re human, Pantheon shows it in its side panel and waits for your click. It never clicks by itself.'),
    o.browser && d.status.browserFound === false ? el('p', { role: 'status' }, 'No supported browser was found on this PC (Chrome, Edge, Chromium, Brave, Vivaldi or Opera).') : null,
    plainDetails('huginn.advanced', 'Advanced settings',
      el('p', {}, 'Check every ', num('newsRegularHours', o.regularHours, 1, 48, 'hours', 'Check every')),
      el('p', {}, 'Around an announced update, check every ', num('newsAnticipationMinutes', o.anticipationMinutes, 10, 60, 'minutes', 'Around an announced update, check every')),
      el('p', {}, 'Fetch older posts from the last ', num('newsBackfillMonths', o.backfillMonths, 0, 60, 'months', 'Fetch older posts from the last'), el('span', { class: 'dim' }, ' (0 = none)')))].filter(Boolean));
  return sec;
}

function renderHuginn() {
  const parts = [el('h1', {}, 'Huginn'), el('p', { class: 'lead' }, 'Warframe news and patch notes, and what each update changes for you.')];
  if (huginnData === null) { loadHuginn().then(huginnRedraw); parts.push(el('p', { class: 'dim' }, 'Reading the news…')); return parts; }
  if (huginnProblem) parts.push(el('p', {}, el('strong', {}, huginnProblem), ' ',
    el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: () => loadHuginn(true).then(huginnRedraw) }, 'Try again')));
  if (!huginnData) { parts.push(el('p', { class: 'dim' }, 'Nothing to show yet.')); return parts; }
  if (huginnPost) return parts.concat(renderHuginnPost(huginnPost));
  if (huginnRelease) return parts.concat(renderHuginnRelease(huginnRelease));
  const N = PantheonNews, d = huginnData, now = Date.now();
  const posts = d.posts || [];
  const rels = N.releases(posts);
  const updates = () => {
    const sec = el('section', { class: 'section' }, el('h2', {}, 'Updates'),
      el('p', { class: 'dim' }, 'Each update with its hotfixes. Open one to see what changed for you, item by item, or section by section.'));
    if (!rels.length) sec.append(el('p', { class: 'dim' }, 'No patch notes yet.'));
    else {
      // (Redesign, s57) A card per update: its number large, its name, the update post and its hotfixes as chips, when.
      sec.append(el('div', { class: 'cov-cards' }, ...rels.map((r, i) => el('button', { class: 'figure cov-card hg-rel' + (i === 0 ? ' hg-newest' : ''), type: 'button', 'aria-label': 'Open update ' + r.key + ': ' + r.name, onclick: () => huginnOpenRelease(r) },
        el('div', { class: 'hero-num' }, el('b', {}, r.key), el('span', {}, i === 0 ? 'newest' : '')),
        el('div', { class: 'hg-rel-name' }, r.name),
        el('div', { class: 'world-chips' }, el('span', { class: 'world-task' + (r.update ? ' lugh-started' : '') }, r.update ? 'update' : 'no update post'),
          r.hotfixes.length ? el('span', { class: 'world-task' }, r.hotfixes.length + ' hotfix' + PantheonFormat.word(r.hotfixes.length, '', 'es')) : null),
        el('div', { class: 'figure-note' }, new Date(r.from).toLocaleDateString(PantheonFormat.locale()) + (new Date(r.to).toDateString() !== new Date(r.from).toDateString() ? ' – ' + new Date(r.to).toLocaleDateString(PantheonFormat.locale()) : ''))))));
    }
    return sec;
  };

  // ---------- The list ----------
  const f = huginnFilter;
  const pick = (key, options) => {
    const s = el('select', { class: 'field', 'aria-label': 'Show posts by ' + key });
    for (const [v, label] of options) { const o = el('option', { value: v }, label); if (f[key] === v) o.selected = true; s.append(o); }
    s.addEventListener('change', () => { f[key] = s.value; huginnRedraw(); });
    return s;
  };
  const q = el('input', { class: 'field', type: 'search', placeholder: 'Words in the title', 'aria-label': 'Find posts by words in the title', value: f.q });
  q.addEventListener('input', () => { f.q = q.value; const main = document.getElementById('main'); main.replaceChildren(...renderHuginn()); const again = main.querySelector('input[type=search]'); if (again) { again.focus(); again.setSelectionRange(again.value.length, again.value.length); } });
  const left = el('input', { type: 'checkbox' }); left.checked = f.leftOut;
  left.addEventListener('change', () => { f.leftOut = left.checked; huginnRedraw(); });
  // One entry per thing reported (in-game news items folded into the post they link), unless one source is asked for.
  const shown = N.filterPosts(f.source === 'all' ? N.foldLinked(posts) : posts, f);
  const leftOutCount = posts.filter(p => p.relevant === false).length;
  const list = el('section', { class: 'section' }, el('h2', {}, 'Latest'),
    el('p', { class: 'post-filters' }, pick('source', [['all', 'Every source']].concat(Object.entries(N.SOURCES))), ' ', pick('kind', [['all', 'Every kind']].concat(Object.entries(N.KINDS))), ' ', q, ' ',
      el('label', {}, left, ' Show hidden posts (' + leftOutCount + ')')));
  if (!posts.length) list.append(el('p', { class: 'dim' }, 'No posts yet. Press Check now below to fetch them.'));
  else if (!shown.length) list.append(el('p', { class: 'dim' }, 'No post matches.'));
  else {
    // Plan 22 (s50): each post is a card: a mark for its kind, the title, when and where it was posted. (A post's
    // own pictures are never loaded, by docs/security.md, so the mark is Pantheon's own.)
    const MARK = { update: '\u25b2', hotfix: '\u271a', notes: '\u2261', workshop: '\u270e', announcement: '\u2709', news: '\u2605' };
    const t = el('div', { class: 'post-cards' });
    for (const p of shown.slice(0, 300)) {
      const also = N.copyTabs(p).filter(c => !c.earlier).map(c => c.label.replace(' (latest)', ''));
      const from = also.length >= 2 ? also.join(', ') : (N.SOURCES[p.source] || p.source) + (p.via === 'wayback' ? ' (saved copy)' : '');
      const titleLink = el('a', { href: '#', onclick: e => { e.preventDefault(); huginnOpen(p.id); } }, p.title);
      let action = '';
      if (p.kind === 'announcement') {
        action = p.relevant === false
          ? el('button', { class: 'btn btn-quiet', onclick: () => huginnChoose(p.id, true) }, 'Show')
          : el('button', { class: 'btn btn-quiet', onclick: () => huginnChoose(p.id, false) }, 'Hide');
        if (p.chosen !== null && p.chosen !== undefined) action = el('span', {}, action, ' ', el('button', { class: 'btn btn-quiet', 'aria-description': 'Let Pantheon decide again', onclick: () => huginnChoose(p.id, null) }, 'Undo'));
      }
      t.append(el('article', { class: 'post-card post-' + (MARK[p.kind] ? p.kind : 'other') + (p.relevant === false ? ' post-hidden' : '') },
        el('span', { class: 'post-mark', 'aria-hidden': 'true' }, MARK[p.kind] || '\u2022'),
        el('div', { class: 'post-text' }, el('div', { class: 'post-title no-names' }, titleLink),
          el('div', { class: 'dim post-meta' }, N.label(p), ' \u00b7 ', el('span', { 'aria-description': formatLocal(p.publishedAt) }, N.relative(p.publishedAt, now)), ' \u00b7 ' + from),
          p.relevant === false && p.relevanceWhy ? el('div', { class: 'dim' }, 'Hidden: ' + p.relevanceWhy) : null),
        action ? el('div', { class: 'post-action' }, action) : null));
    }
    list.append(t);
    if (shown.length > 300) list.append(el('p', { class: 'dim' }, '…and ' + (shown.length - 300) + ' older posts (narrow the list to see them).'));
  }
  parts.push(list);
  parts.push(updates());
  parts.push(renderHuginnStatus(d));
  parts.push(renderHuginnSettings(d));
  parts.push(plainDetails('huginn.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'Sources: the Warframe forums\' PC Update Notes, Developer Workshops and Announcements feeds, the game\'s in-game news, and the Internet Archive\'s Wayback Machine for older posts (the forum\'s own pages answer automated readers with a bot check). Saved on this PC for your own reference; every post links to its original.'),
    el('p', { class: 'dim' }, 'Announcements about awards, merchandise and contests are hidden by a word rule. Show one with its button; Undo lets the rule decide again.')));
  // Plan 22 (s48): the list, the checks and the settings under sub-tabs.
  return typeof sectionsToTabs === 'function' ? sectionsToTabs('huginn', parts, [
    { id: 'latest', label: 'Latest', titles: ['Latest'] },
    { id: 'updates', label: 'Updates', titles: ['Updates'], count: rels.length || null },
    { id: 'checks', label: 'Checks', titles: ['News checks'] },
    { id: 'settings', label: 'Settings', titles: ['Settings'] }]) : parts;
}
