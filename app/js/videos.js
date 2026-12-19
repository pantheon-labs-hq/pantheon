// Bragi, the Videos app (plan 58, idea 3 of 2026-12-17). Asked: "a YouTube 'app'. It'll have categories in multiple
// dimensions, such as builds, news, community, suggestions, videos from Digital Extremes, etc. Also, you can organize
// videos by type under a single content creator."
// The helper (Pantheon.Videos.psm1, /api/videos) keeps the channels the player follows, their latest videos and the
// player's tags; this page lists them, filters them (tag, creator, date, words), sorts one creator's videos by type,
// and plays a video in YouTube's own embedded player (/videoview, youtube-nocookie.com) inside this window. "Open on
// YouTube" opens the video in the browser. Thumbnails load from YouTube's picture server (i.ytimg.com) while shown.
// Creators: a list of Warframe creators to browse (app/data/creators.json, asked: "Yes, use the 22", plus the player's
// own; any may be hidden); "Watch uploads" plays a creator's uploads playlist in the same embedded player, with no key
// and nothing read from YouTube by Pantheon.
// (2026-12-18, the owner: "a full list of videos, max of 25 videos per page (configurable), as well as videos for a
// creator if I'm looking at their page") Every video is listed newest first, a page at a time (the setting
// videosPageSize: 10, 25, 50 or 100); a followed creator's page lists their videos the same way and reads older ones
// on request ("Show older videos"). Without the player's YouTube key no channel can be read (YouTube's feeds are never
// read, plan 58), and the page says so plainly instead of showing an empty list.
// Pure rules: engine/videos.js. Uses the page's shared helpers from main.js (el, api, postJson, show, current).
'use strict';

const vids = { data: null, loading: null, posting: null, forms: {}, problem: '', message: '', busy: false, playing: null, creator: '', poll: 0,
  page: { all: 1, creator: 1 }, creatorView: 'newest', tabs: null,   // (2026-12-18) the pages shown; the creator's page: newest first or by type
  filter: { tag: '', creator: '', days: 0, q: '', unwatched: false },
  creators: null,   // app/data/creators.json; null = not asked yet, false = being read or not there
  cfilter: { tag: '', q: '', program: false, hidden: false } };

// The shipped list of creators, read once.
function videosCreatorsLoad() {
  vids.creators = false;
  fetch('/data/creators.json').then(r => (r.ok ? r.json() : null)).then(j => { vids.creators = j && Array.isArray(j.creators) ? j : { creators: [] }; videosRedraw(); })
    .catch(() => { vids.creators = { creators: [], problem: true }; videosRedraw(); });
}

// The store the engine reads: the channels with their tags, and the player's records per video.
function videosStore() { const d = vids.data || {}; return { channels: d.channels || [], videos: d.mine || {} }; }

async function videosLoad() {
  try { vids.data = await api('/api/videos'); vids.problem = ''; }
  catch (e) { vids.problem = 'Could not read your video list from the helper.'; if (!vids.data) vids.data = false; }
  // While a check runs, look again every 3 s until it is done.
  clearTimeout(vids.poll);
  if (vids.data && vids.data.job && vids.data.job.running) vids.poll = setTimeout(() => videosLoad().then(videosRedraw), 3000);
}

// Draws the page's lists again in place; the player above them is left alone, so a playing video keeps playing.
function videosRedraw() {
  const body = document.getElementById('videosBody'), status = document.getElementById('videosStatus');
  if (!body || !status) return;
  status.replaceChildren(...videosStatusParts());
  body.replaceChildren(...videosBodyParts());
}

// Posts one change. form (optional): the form it came from (BH3-011): on a refusal the form keeps what was typed and
// shows the problem beside it; when it worked the form is emptied. vids.posting is the request in flight.
function videosPost(path, data, done, form) {
  if (vids.busy) return Promise.resolve(null);
  vids.posting = (async () => {
    vids.busy = true; vids.message = '';
    let r = null, problem = '';
    try {
      const answer = await fetch(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      r = await answer.json().catch(() => ({ ok: false, problem: 'HTTP ' + answer.status }));
      if (!r.ok) problem = r.problem || r.error || 'That did not work. Try again.';
    } catch (e) { problem = 'The helper did not answer. Try again.'; }
    if (form) { if (problem) { const f = videosForm(form); f.problem = problem; f.open = true; } else delete vids.forms[form]; }
    vids.message = problem && !form ? problem : !problem && done ? (typeof done === 'function' ? done(r) : done) : '';
    vids.busy = false;
    await videosLoad();
    videosRedraw();
    return r;
  })();
  return vids.posting;
}

// (BH3-065) Enter in a box does what its button does.
function videosOnEnter(input, fn) {
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); fn(); } });
  return input;
}

// (BH3-067) What a follow or "Check now" did, from the helper's answer, not a promise of a read.
function videosFollowDone(name) {
  return r => (name ? 'Following ' + name + '. ' : 'Followed. ') + (!r.keySet ? 'Its videos are read once you give your YouTube key (Follow and add).'
    : r.started ? 'Pantheon reads its latest videos now.' : 'Pantheon reads it within a few minutes, after the check that is running.');
}
function videosCheckDone(r) {
  return !r.keySet ? 'Channels are read only with your YouTube key: give it under "Your YouTube key".' : r.started ? 'Checking the channels now.' : 'A check is already running.';
}

// ---------- Forms that survive a redraw (BH3-011) ----------
function videosForm(id) { return vids.forms[id] || (vids.forms[id] = { values: {}, open: false, problem: '' }); }
// An input whose value (or checked state) is kept in the form's record while the player types.
function videosInput(form, name, attrs, initial) {
  const f = videosForm(form), box = attrs.type === 'checkbox';
  const input = el('input', attrs);
  const v = Object.prototype.hasOwnProperty.call(f.values, name) ? f.values[name] : initial;
  if (v != null) { if (box) input.checked = !!v; else input.value = v; }
  input.addEventListener(box ? 'change' : 'input', () => { f.values[name] = box ? input.checked : input.value; });
  return input;
}
// The form's problem, beside it.
function videosFormProblem(form) {
  const f = vids.forms[form];
  return f && f.problem ? el('p', { class: 'vid-form-problem', role: 'alert' }, el('strong', {}, f.problem)) : null;
}
// A <details> that stays open (or shut) as the player left it.
function videosDetails(form, attrs, ...children) {
  const d = el('details', attrs, ...children);
  if (videosForm(form).open) d.open = true;
  d.addEventListener('toggle', () => { videosForm(form).open = d.open; });
  return d;
}

// (BH3-009) Read the list again on every visit (the last one stays shown meanwhile), one read at a time.
function videosRefresh() {
  if (!vids.loading) vids.loading = videosLoad().then(videosRedraw).finally(() => { vids.loading = null; });
  return vids.loading;
}
function renderVideos() {
  videosRefresh();
  return [
    el('h1', {}, 'Bragi'),
    el('p', { class: 'lead' }, 'YouTube videos about Warframe from the channels you follow, sorted by your own tags. Videos play in YouTube\'s own player.'),
    el('div', { id: 'videosStatus' }, ...videosStatusParts()),
    el('div', { id: 'videosPlayer', class: 'vid-player-box' }, ...videosPlayerParts()),
    el('div', { id: 'videosBody' }, ...videosBodyParts())
  ];
}

function videosStatusParts() {
  const parts = [];
  // (BH3-001) A list file that could not be read is kept, never saved over: the player chooses to start afresh.
  if (vids.data && vids.data.damaged) parts.push(el('div', { class: 'card section', role: 'alert' },
    el('p', {}, el('strong', {}, 'Your saved video list could not be read.'), ' Pantheon kept it as ' + vids.data.damaged + ' in its settings folder and saves nothing over it, so your follows, tags and creators are not lost. Until you choose, the list below is the one Pantheon starts with.'),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => videosPost('/api/videos/reset-list', {}, 'A fresh list is started. The damaged one is kept as ' + vids.data.damaged + '.') }, 'Start a fresh list')));
  if (vids.problem) parts.push(el('p', {}, el('strong', {}, vids.problem), ' ',
    el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: () => videosRefresh() }, 'Try again')));
  if (vids.message) parts.push(el('p', { role: 'status' }, vids.message));
  return parts;
}

// ---------- The player ----------
function videosPlay(v) {
  vids.playing = { id: v.id, title: v.title, creator: v.creator || v.author || '' };
  const box = document.getElementById('videosPlayer');
  if (box) { box.replaceChildren(...videosPlayerParts()); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  if (!((vids.data && vids.data.mine && vids.data.mine[v.id]) || {}).watched) videosPost('/api/videos/watched', { id: v.id, watched: true });
}
function videosStop() {
  vids.playing = null;
  const box = document.getElementById('videosPlayer');
  if (box) box.replaceChildren();
}
// A creator's uploads (their channel's uploads playlist) in the same player; nothing is marked watched.
function videosPlayList(c) {
  const list = PantheonVideos.uploadsPlaylist(c.id);
  if (!list) return;
  vids.playing = { list, title: c.name + ': latest uploads', creator: '', channelId: c.id };
  const box = document.getElementById('videosPlayer');
  if (box) { box.replaceChildren(...videosPlayerParts()); box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}
function videosPlayerParts() {
  const p = vids.playing, V = PantheonVideos;
  if (!p) return [];
  const src = p.list ? '/videoview?list=' + encodeURIComponent(p.list) : '/videoview?v=' + encodeURIComponent(p.id);
  const open = p.list ? el('a', { class: 'btn btn-quiet', href: V.channelUrl(p.channelId), target: '_blank', rel: 'noopener noreferrer' }, 'Open channel on YouTube')
    : el('a', { class: 'btn btn-quiet', href: V.watchUrl(p.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open on YouTube');
  // YouTube's player, untouched and with nothing over it (YouTube's rules for embedded players), at least 200 x 200 (videos.css).
  return [el('div', { class: 'vid-player-head' },
      el('strong', {}, p.title || 'Video'), p.creator ? el('span', { class: 'dim' }, ' · ' + p.creator) : null,
      el('span', { class: 'vid-player-actions' },
        open,
        el('button', { class: 'btn btn-quiet', type: 'button', onclick: videosStop }, 'Close the player'))),
    el('div', { class: 'vid-frame' }, el('iframe', { src, title: 'YouTube player: ' + (p.title || p.id || p.list),
      allow: 'fullscreen; picture-in-picture; encrypted-media', allowfullscreen: '' }))];   // no autoplay: the player presses play
}

// ---------- The lists ----------
function videosBodyParts() {
  const d = vids.data;
  if (d === null) return [el('p', { class: 'dim', role: 'status' }, 'Reading your video list…')];
  // (2026-12-18) A failed read says so here too, never an empty page.
  if (!d) return [el('div', { class: 'card section', role: 'alert' }, el('p', {}, el('strong', {}, 'No videos to show: Pantheon could not read your video list.'),
    ' The helper did not answer. Try again; if it keeps failing, restart Pantheon.'),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => videosRefresh() }, 'Try again'))];
  return [vids.tabs = subTabs('videos', [
    { id: 'all', label: 'All videos', draw: videosAllTab },
    { id: 'creators', label: 'Creators', draw: videosBrowseTab },
    { id: 'channels', label: 'Your channels', draw: videosCreatorsTab },
    { id: 'follow', label: 'Follow and add', draw: videosFollowTab }
  ])];
}

// onFollowTab: the line is drawn on "Follow and add" itself, so it points up to the key, not to the tab (BH3-070).
function videosChecksLine(onFollowTab) {
  const d = vids.data, parts = [];
  if (d.checks === 'off') parts.push('Hourly checks are off (Follow and add), so the lists are as last read.');
  else if (d.job && d.job.running) parts.push('Checking the channels now…');
  else if (d.nextAt) parts.push('Next check of the channels: ' + (PantheonVideos.nextCheckSoon(d.nextAt, d.now) || new Date(d.nextAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) + '.');
  if (!d.keySet) parts.push('Channels are read only with your own YouTube key (see "Your YouTube key" ' + (onFollowTab ? 'above' : 'on Follow and add') + ').');
  parts.push('Each channel\'s latest 25 uploads are read; older ones are read on the creator\'s page ("Your channels", Show older videos), or added by their link.');
  return el('p', { class: 'dim' }, parts.join(' '));
}

function videosAllTab() {
  const V = PantheonVideos, d = vids.data, store = videosStore();
  vids.filter = V.settleVideoFilter(d.channels, vids.filter);   // (BH3-028)
  const f = vids.filter;
  const own = d.ownTags || [];
  const counts = V.tagCounts(d.videos, store);
  const tagBtn = (id, label) => el('button', { class: 'btn ' + (f.tag === id ? 'btn-secondary' : 'btn-quiet') + ' btn-tiny', type: 'button', 'aria-pressed': String(f.tag === id),
    onclick: () => { f.tag = f.tag === id ? '' : id; vids.page.all = 1; videosRedraw(); } }, label + (id && counts[id] ? ' (' + counts[id] + ')' : ''));
  const creators = (d.channels || []).filter(c => c.title).map(c => ({ id: c.id, title: c.title }));
  const sel = (label, value, options, set) => el('label', { class: 'vid-filter' }, label + ' ',
    el('select', { class: 'field field-small', onchange: e => { set(e.target.value); vids.page.all = 1; videosRedraw(); } },
      ...options.map(o => el('option', Object.assign({ value: o[0] }, String(value) === String(o[0]) ? { selected: '' } : {}), o[1]))));
  const q = el('input', { class: 'field field-small', type: 'search', placeholder: 'Words in the title or creator', 'aria-label': 'Find videos by words', value: f.q });
  q.addEventListener('input', () => { f.q = q.value; vids.page.all = 1; const list = document.getElementById('videosList'); if (list) list.replaceChildren(...videosListParts()); });
  const unw = el('input', { type: 'checkbox' }); unw.checked = f.unwatched;
  unw.addEventListener('change', () => { f.unwatched = unw.checked; vids.page.all = 1; videosRedraw(); });
  return [
    videosNoKeyCard(), videosFailedCard(),
    el('div', { class: 'chip-row', role: 'group', 'aria-label': 'Tag' }, tagBtn('', 'Every tag'), ...V.allTags(own).map(t => tagBtn(t.id, t.label))),
    el('div', { class: 'chip-row' },
      sel('Creator', f.creator, [['', 'Every creator']].concat(creators.map(c => [c.id, c.title])), v => { f.creator = v; }),
      sel('Published or added', f.days, [[0, 'Any time'], [1, 'Last 24 hours'], [7, 'Last 7 days'], [30, 'Last 30 days']], v => { f.days = Number(v) || 0; }),
      q, el('label', {}, unw, ' Not watched yet')),
    el('div', { id: 'videosList' }, ...videosListParts()),
    videosChecksLine()];
}

function videosListParts() {
  const V = PantheonVideos, d = vids.data, store = videosStore();
  const list = V.filter(d.videos, store, Object.assign({ now: Date.now() }, vids.filter));
  if (!(d.videos || []).length) return [el('p', { class: 'vid-empty', role: 'status' }, el('strong', {}, 'No videos yet. '), !d.keySet
    ? 'Pantheon needs your own YouTube key to read the channels you follow (see above). Videos you add by their link on "Follow and add" are listed without one.'
    : (d.channels || []).some(c => c.problem) ? 'The channels could not be read (see above). Pantheon tries again later.'
      : (d.channels || []).length ? 'Pantheon reads the channels you follow within the hour; "Check now" on "Follow and add" reads them at once.' : 'Follow a channel on "Follow and add", or on "Creators".')];
  if (!list.length) return [el('p', { class: 'vid-empty', role: 'status' }, 'No video matches these filters.')];
  // (2026-12-18) The whole list, a page at a time (no longer the first 120 only).
  const pg = V.pageOf(list, vids.page.all, videosPageSize());
  vids.page.all = pg.page;
  const go = p => { vids.page.all = p; const box = document.getElementById('videosList'); if (box) { box.replaceChildren(...videosListParts()); box.scrollIntoView({ block: 'start', behavior: 'smooth' }); } };
  return [videosPager(pg, go, 'All videos', 'top'),
    el('ul', { class: 'plain vid-list' }, ...pg.items.map(v => videosRow(v, d.ownTags || []))),
    pg.pages > 1 ? videosPager(pg, go, 'All videos', 'bottom') : null];
}

// ---------- Pages (2026-12-18) ----------
// The player's page size (Settings: videosPageSize), 25 at first.
function videosPageSize() { return PantheonVideos.pageSize(typeof userSettings === 'object' && userSettings ? userSettings.videosPageSize : null); }
// The bar over (and under) a list: which videos are shown of how many, Previous, the page numbers, Next, and the page
// size. go(page) draws that page. where: 'top' or 'bottom' (only the top one has the page size).
function videosPager(pg, go, label, where) {
  const V = PantheonVideos;
  const btn = (text, page, attrs) => el('button', Object.assign({ class: 'btn btn-tiny ' + (page === pg.page ? 'btn-secondary' : 'btn-quiet'), type: 'button', onclick: () => go(page) }, attrs || {}), text);
  const nums = V.pageNumbers(pg.page, pg.pages).map(n => n === null ? el('span', { class: 'dim vid-pager-gap', 'aria-hidden': 'true' }, '…')
    : btn(String(n), n, { 'aria-label': 'Page ' + n, 'aria-current': n === pg.page ? 'page' : null }));
  const size = where === 'top' ? el('label', { class: 'vid-filter' }, 'Per page ', el('select', { class: 'field field-small', 'aria-label': 'Videos per page',
    onchange: async e => {
      const n = V.pageSize(e.target.value);
      vids.page.all = 1; vids.page.creator = 1;
      if (typeof saveSettings === 'function') { try { await saveSettings({ videosPageSize: n }); } catch (x) { /* kept for this visit */ } }
      if (typeof userSettings === 'object' && userSettings) userSettings.videosPageSize = n;
      videosRedraw();
    } }, ...V.PAGE_SIZES.map(n => el('option', Object.assign({ value: String(n) }, n === videosPageSize() ? { selected: '' } : {}), String(n))))) : null;
  return el('nav', { class: 'chip-row vid-pager', 'aria-label': label + ': pages' + (where === 'bottom' ? ' (below the list)' : '') },
    el('span', { class: 'dim', role: where === 'top' ? 'status' : null }, 'Videos ' + pg.from + '–' + pg.to + ' of ' + pg.total + ', newest first' + (pg.pages > 1 ? ' · page ' + pg.page + ' of ' + pg.pages : '')),
    pg.pages > 1 ? el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', disabled: pg.page <= 1 ? '' : null, onclick: () => go(pg.page - 1) }, 'Previous') : null,
    ...(pg.pages > 1 ? nums : []),
    pg.pages > 1 ? el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', disabled: pg.page >= pg.pages ? '' : null, onclick: () => go(pg.page + 1) }, 'Next') : null,
    size);
}

// (2026-12-18) Why the list is empty, said plainly over it: no YouTube key (YouTube's own feeds are never read, plan 58),
// with the way on.
function videosNoKeyCard() {
  const d = vids.data;
  if (d.keySet) return null;
  return el('div', { class: 'card section vid-key-missing', role: 'status' },
    el('p', {}, el('strong', {}, 'Pantheon cannot read any channel yet: it needs your own YouTube key.'),
      ' YouTube lets apps list a channel\'s videos only through its data service, with a free key of your own. Pantheon does not read YouTube\'s pages or feeds (YouTube does not allow that).'),
    el('div', { class: 'chip-row' },
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => vids.tabs && vids.tabs.showTab('follow') }, 'Give your YouTube key'),
      el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => vids.tabs && vids.tabs.showTab('creators') }, 'Watch creators\' uploads without a key')));
}
// (2026-12-18) Channels whose last read failed, by name, with YouTube's reason.
function videosFailedCard() {
  const bad = ((vids.data && vids.data.channels) || []).filter(c => c.problem);
  if (!bad.length) return null;
  return el('div', { class: 'card section', role: 'alert' },
    el('p', {}, el('strong', {}, bad.length === 1 ? 'One channel could not be read:' : bad.length + ' channels could not be read:'), ' Pantheon tries again later.'),
    el('ul', {}, ...bad.slice(0, 5).map(c => el('li', {}, (c.title || c.id) + ': ' + c.problem + '.'))),
    bad.length > 5 ? el('p', { class: 'dim' }, '…and ' + (bad.length - 5) + ' more (see "Follow and add").') : null);
}

// One video: its picture (a button that plays it), title, creator, date, tags, and its actions.
function videosRow(v, own) {
  const V = PantheonVideos;
  const thumb = videosThumb(v.id);
  const tags = v.tags.map(t => el('span', { class: 'vid-tag' + (v.own.indexOf(t) >= 0 ? ' vid-tag-own' : ''), title: v.own.indexOf(t) >= 0 ? 'Your tag on this video' : 'The channel\'s tag' }, V.tagLabel(t, own)));
  // (BH3-066) No suggestion of a tag the video already shows (its own or its channel's).
  const sugg = V.suggest(v.title, v.tags, (((vids.data.mine || {})[v.id]) || {}).declined).map(s => el('span', { class: 'vid-sugg' },
    'The title says "' + s.word + '": ',
    el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: () => videosSetVideoTags(v, v.own.concat([s.tag])) }, 'Tag as ' + V.tagLabel(s.tag, own)),
    ' ', el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', 'aria-label': 'Not ' + V.tagLabel(s.tag, own), onclick: () => videosDecline(v, s.tag) }, 'No')));
  return el('li', { class: 'vid-row' + (v.watched ? ' vid-watched' : '') },
    el('button', { class: 'vid-thumb', type: 'button', 'aria-label': 'Play ' + v.title, onclick: () => videosPlay(v) }, thumb),
    el('div', { class: 'vid-info' },
      el('div', { class: 'vid-title' }, v.title || v.id),
      el('div', { class: 'dim' }, (v.creator || 'Unknown creator') + (v.publishedAt ? ' · ' + (v.added ? 'added ' : '') + V.age(v.publishedAt) : '') + (v.watched ? ' · watched' : '')),
      tags.length ? el('div', { class: 'vid-tags' }, ...tags) : null,
      sugg.length ? el('div', { class: 'vid-suggs' }, ...sugg) : null,
      el('div', { class: 'vid-actions' },
        el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: () => videosPlay(v) }, 'Watch here'),
        el('a', { class: 'btn btn-tiny btn-quiet', href: V.watchUrl(v.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open on YouTube'),
        el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', onclick: () => videosPost('/api/videos/watched', { id: v.id, watched: !v.watched }) }, v.watched ? 'Mark not watched' : 'Mark watched'),
        videosTagEditor('video', v.id, v.own, own),
        v.added ? el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', onclick: () => videosPost('/api/videos/remove', { id: v.id }, 'Taken off your list.') }, 'Take off the list') : null)));
}

function videosSetVideoTags(v, tags) {
  return videosPost('/api/videos/tags', { kind: 'video', id: v.id, tags });
}
function videosDecline(v, tag) {
  const mine = ((vids.data.mine || {})[v.id]) || {};
  return videosPost('/api/videos/tags', { kind: 'video', id: v.id, tags: v.own, declined: (mine.declined || []).concat([tag]) });
}

// The tags box of a channel or a video: a box per tag, and a field for a tag of the player's own.
function videosTagEditor(kind, id, have, own) {
  const V = PantheonVideos, form = 'tags-' + kind + '-' + id;
  const boxes = V.allTags(own).map(t => {
    const c = videosInput(form, 'tag-' + t.id, { type: 'checkbox', value: t.id }, have.indexOf(t.id) >= 0);
    return el('label', { class: 'vid-tagpick' }, c, ' ' + t.label);
  });
  const extra = videosInput(form, 'extra', { class: 'field field-small', type: 'text', maxlength: '24', placeholder: 'Tags of your own (commas between)', 'aria-label': 'Tags of your own, with commas between' });
  videosOnEnter(extra, () => save());   // (BH3-065)
  const save = () => {
    // (BH3-007) Tags the box has no checkbox for are kept, not dropped.
    const offered = boxes.map(b => b.querySelector('input').value);
    const tags = have.filter(t => offered.indexOf(t) < 0).concat(boxes.map(b => b.querySelector('input')).filter(c => c.checked).map(c => c.value));
    // (BH3-064) Commas separate tags; one that cannot be a tag is said, and nothing is saved until it is fixed.
    const typed = V.ownTagsFrom(extra.value);
    if (typed.refused.length) {
      const f = videosForm(form); f.problem = 'A tag can have letters, digits and "-" only (24 at most): ' + typed.refused.map(t => '"' + t + '"').join(', ') + '. Change it and save again.'; f.open = true;
      videosRedraw();
      return;
    }
    videosPost('/api/videos/tags', { kind, id, tags: tags.concat(typed.tags) }, 'Tags saved.', form);
  };
  return videosDetails(form, { class: 'vid-tagbox' }, el('summary', {}, kind === 'channel' ? 'Tags for this channel' : 'Tags'),
    el('div', { class: 'vid-tagpicks' }, ...boxes), el('div', { class: 'chip-row' }, extra,
      el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: save }, 'Save tags')), videosFormProblem(form),
    el('p', { class: 'dim' }, kind === 'channel' ? 'A channel\'s tags apply to all of its videos.' : 'Your tags say what kind of video this is; they sort it under its creator.'));
}

// ---------- Pictures (YouTube's own picture servers only; the page's content rules allow no others) ----------
// A video's thumbnail, loaded only when it comes on screen; a plain box when it is missing or fails to load.
function videosThumb(id) {
  const url = PantheonVideos.thumbUrl(id), box = () => el('span', { class: 'vid-noimg' }, 'No picture');
  if (!url) return box();
  const img = el('img', { src: url, alt: '', width: '160', height: '90', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(box()), { once: true });
  img.addEventListener('load', () => { if (videosThumbIsStandIn(img)) img.replaceWith(box()); }, { once: true });
  return img;
}
// (BH3-072) YouTube answers a removed or private video's thumbnail with its own grey 120 x 90 stand-in, which loads
// fine; the real medium thumbnail is 320 wide.
function videosThumbIsStandIn(img) {
  const w = Number(img && img.naturalWidth) || 0;
  return w > 0 && w <= 120;
}
// A channel's picture (from YouTube's data service with the player's key, kept at most 30 days), else its initials.
function videosIcon(id, name) {
  const V = PantheonVideos, url = V.iconUrl(((vids.data && vids.data.icons) || {})[id]);
  const letters = () => el('span', { class: 'vid-icon vid-icon-letters', 'aria-hidden': 'true' }, V.initials(name));
  if (!url) return letters();
  const img = el('img', { class: 'vid-icon', src: url, alt: '', width: '40', height: '40', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(letters()), { once: true });
  return img;
}

// ---------- Creators to browse ----------
function videosBrowseTab() {
  const V = PantheonVideos, d = vids.data;
  if (vids.creators === null) videosCreatorsLoad();
  if (!vids.creators) return [el('p', { class: 'dim', role: 'status' }, 'Reading the list of creators…')];
  const all = V.creatorList(vids.creators.creators, d.creatorsOwn || [], d.creatorsHidden || []);
  vids.cfilter = V.settleCreatorFilter(all, vids.cfilter);   // (BH3-028)
  const f = vids.cfilter;
  const counts = V.creatorTagCounts(all), shown = all.filter(c => !c.hidden), hiddenN = all.length - shown.length;
  const following = new Set((d.channels || []).map(c => c.id));
  const chip = (id, label, n) => el('button', { class: 'btn btn-tiny ' + (f.tag === id && !f.hidden ? 'btn-secondary' : 'btn-quiet'), type: 'button', 'aria-pressed': String(f.tag === id && !f.hidden),
    onclick: () => { f.tag = id; f.hidden = false; videosRedraw(); } }, label + (n != null ? ' (' + n + ')' : ''));
  const chips = [chip('', 'All', shown.length), ...V.CREATOR_TAGS.filter(t => counts[t.id]).map(t => chip(t.id, t.label, counts[t.id]))];
  const ownN = shown.filter(c => c.own).length;
  if (ownN) chips.push(chip('own', 'Yours', ownN));
  if (hiddenN || f.hidden) chips.push(el('button', { class: 'btn btn-tiny ' + (f.hidden ? 'btn-secondary' : 'btn-quiet'), type: 'button', 'aria-pressed': String(f.hidden), onclick: () => { f.hidden = !f.hidden; f.tag = ''; videosRedraw(); } }, 'Hidden (' + hiddenN + ')'));
  const words = el('input', { class: 'field field-small', type: 'search', value: f.q, placeholder: 'Find a creator', 'aria-label': 'Find a creator by words in the name or description' });
  words.addEventListener('input', () => { f.q = words.value; const list = document.getElementById('videosCreatorList'); if (list) list.replaceChildren(...videosCreatorCards(all, following)); });
  const prog = el('input', { type: 'checkbox' }); prog.checked = f.program;
  prog.addEventListener('change', () => { f.program = prog.checked; videosRedraw(); });
  const src = vids.creators;
  return [
    el('p', {}, 'Warframe creators on YouTube. "Watch uploads" plays a creator\'s latest uploads here in YouTube\'s own player; no YouTube key is needed. "Follow" adds the channel to your lists, which are read with your key.'),
    el('div', { class: 'chip-row', role: 'group', 'aria-label': 'Show creators by what they make' }, ...chips),
    el('div', { class: 'chip-row' }, words, el('label', {}, prog, ' Only members of DE\'s Creator Program')),
    el('ul', { id: 'videosCreatorList', class: 'plain vid-creators' }, ...videosCreatorCards(all, following)),
    videosCreatorAddSection(),
    el('p', { class: 'dim' }, src.problem ? 'The list of creators could not be read.' : 'The list was put together on ' + (src.checked || 'a past day') + ' from ',
      el('a', { href: 'https://www.warframe.com/en/community/creators/list', target: '_blank', rel: 'noopener noreferrer' }, 'Digital Extremes\' Creator Program list'), ' and ',
      el('a', { href: 'https://videos.feedspot.com/warframe_youtube_channels/', target: '_blank', rel: 'noopener noreferrer' }, 'Feedspot\'s list of Warframe YouTubers'),
      '. The descriptions are Pantheon\'s own short summaries. Channels change: hide one you don\'t want, or add your own.',
      d.keySet ? '' : ' Channel pictures need your YouTube key; until then each creator shows their initials.')
  ];
}
function videosCreatorCards(all, following) {
  const V = PantheonVideos, list = V.filterCreators(all, vids.cfilter);
  if (!list.length) return [el('li', { class: 'dim' }, vids.cfilter.hidden ? 'No hidden creators.' : 'No creator matches. Try another tag or fewer words.')];
  return list.map(c => el('li', { class: 'card vid-creator' },
    el('div', { class: 'vid-creator-head' }, videosIcon(c.id, c.name), el('strong', {}, c.name),
      c.official ? el('span', { class: 'vid-tag' }, 'Digital Extremes') : null,
      c.creatorProgram ? el('span', { class: 'vid-tag', title: 'Listed in Digital Extremes\' Creator Program' }, 'Creator Program') : null,
      c.own ? el('span', { class: 'vid-tag' }, 'Added by you') : null),
    c.about ? el('p', { class: 'dim' }, c.about) : null,
    c.tags.length ? el('div', { class: 'chip-row' }, ...c.tags.map(t => el('span', { class: 'vid-tag' }, V.creatorTagLabel(t)))) : null,
    el('div', { class: 'vid-actions' },
      el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: () => videosPlayList(c) }, 'Watch uploads'),
      el('a', { class: 'btn btn-tiny btn-quiet', href: V.channelUrl(c.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open channel on YouTube'),
      following.has(c.id) ? el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: () => videosOpenCreator(c.id) }, 'See their videos')
        : el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', onclick: () => videosPost('/api/videos/follow', { link: c.id, title: c.name },
          videosFollowDone(c.name)) }, 'Follow'),
      c.hidden ? el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', onclick: () => videosPost('/api/videos/creator-hide', { id: c.id, hidden: false }, c.name + ' is shown again.') }, 'Show again')
        : el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', onclick: () => videosPost('/api/videos/creator-hide', { id: c.id, hidden: true }, c.name + ' is hidden. "Hidden" shows them again.') }, 'Hide'),
      c.own || c.alsoOwn ? el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', title: c.alsoOwn ? 'Remove the copy you added (the listed creator stays)' : null, onclick: () => videosPost('/api/videos/creator-remove', { id: c.id }, c.alsoOwn ? 'Your copy of ' + c.name + ' is removed.' : c.name + ' is off your list.') }, c.alsoOwn ? 'Remove your copy' : 'Remove') : null)));
}
function videosCreatorAddSection() {
  const V = PantheonVideos;
  const F = 'creator-add';
  const link = videosInput(F, 'link', { class: 'field', type: 'text', placeholder: 'Channel link or id (UC...), or @name with your key', 'aria-label': 'Creator\'s channel link or id' });
  const name = videosInput(F, 'name', { class: 'field field-small', type: 'text', maxlength: '80', placeholder: 'Name', 'aria-label': 'Creator\'s name' });
  const about = videosInput(F, 'about', { class: 'field', type: 'text', maxlength: '200', placeholder: 'A short note (optional)', 'aria-label': 'Note about the creator' });
  const boxes = V.CREATOR_TAGS.filter(t => t.id !== 'official').map(t => { const b = videosInput(F, 'tag-' + t.id, { type: 'checkbox', value: t.id }); return { b, label: el('label', {}, b, ' ' + t.label) }; });
  const add = () => videosPost('/api/videos/creator-add', { link: link.value, name: name.value, about: about.value, tags: boxes.filter(x => x.b.checked).map(x => x.b.value) }, 'Added to the list of creators.', F);
  return videosDetails(F, { class: 'card section' }, el('summary', {}, el('strong', {}, 'Add a creator of your own')),
    el('div', { class: 'chip-row' }, videosOnEnter(link, add), videosOnEnter(name, add)), el('div', { class: 'chip-row' }, videosOnEnter(about, add)),
    el('div', { class: 'vid-tagpicks' }, ...boxes.map(x => x.label)),
    el('div', { class: 'chip-row' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: add }, 'Add')), videosFormProblem(F),
    el('p', { class: 'dim' }, 'Without your YouTube key, give the channel\'s id (it starts with UC; "Where do I find a channel id?" on Follow and add says how) and a name.'));
}

// ---------- One creator's videos (newest first, by pages, or by type) ----------
// Opens a followed creator's page ("See their videos" on Creators).
function videosOpenCreator(id) {
  vids.creator = id; vids.page.creator = 1;
  if (vids.tabs) vids.tabs.showTab('channels');
  const body = document.getElementById('videosBody');
  if (body) body.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function videosCreatorsTab() {
  const V = PantheonVideos, d = vids.data, own = d.ownTags || [];
  const named = (d.channels || []).map(c => ({ id: c.id, title: c.title || c.id }));
  if (!named.length) return [el('p', { class: 'dim' }, 'You follow no channels yet. Follow one on "Follow and add".')];
  if (!vids.creator || !named.some(c => c.id === vids.creator)) vids.creator = named[0].id;
  const pick = el('select', { class: 'field field-small', 'aria-label': 'Creator', onchange: e => { vids.creator = e.target.value; vids.page.creator = 1; videosRedraw(); } },
    ...named.map(c => el('option', Object.assign({ value: c.id }, c.id === vids.creator ? { selected: '' } : {}), c.title)));
  const ch = (d.channels || []).find(c => c.id === vids.creator);
  const mine = V.creatorVideos(d.videos, videosStore(), vids.creator);
  const view = (id, label) => el('button', { class: 'btn btn-tiny ' + (vids.creatorView === id ? 'btn-secondary' : 'btn-quiet'), type: 'button', 'aria-pressed': String(vids.creatorView === id),
    onclick: () => { vids.creatorView = id; videosRedraw(); } }, label);
  const parts = [el('p', { class: 'vid-creator-head' }, videosIcon(ch.id, ch.title || ''), 'Creator ', pick),
    el('div', { class: 'chip-row' }, ...(ch.tags || []).map(t => el('span', { class: 'vid-tag' }, V.tagLabel(t, own))),
      el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', onclick: () => videosPlayList({ id: ch.id, name: ch.title || 'This creator' }) }, 'Watch uploads'),
      el('a', { class: 'btn btn-tiny btn-quiet', href: V.channelUrl(ch.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open the channel on YouTube')),
    videosTagEditor('channel', ch.id, ch.tags || [], own)];
  if (ch.problem) parts.push(el('p', { role: 'alert' }, el('strong', {}, 'The last check of this channel failed: ' + ch.problem + '. Pantheon tries again later.')));
  if (!mine.length) parts.push(el('p', { class: 'vid-empty', role: 'status' }, ch.checkedAt && !ch.problem ? 'No videos read from this channel: YouTube listed none.' : ch.problem ? 'No videos to show until a check works.' : vids.data.keySet ? 'Not read yet: Pantheon reads it within the hour ("Check now" on "Follow and add" reads it at once).' : 'Not read yet: Pantheon needs your YouTube key first (on "Follow and add"). "Watch uploads" plays this creator\'s videos without one.'));
  else parts.push(el('div', { class: 'chip-row', role: 'group', 'aria-label': 'Show this creator\'s videos' }, view('newest', 'Newest first'), view('type', 'By type')));
  parts.push(videosOlderLine(ch));
  if (!mine.length) return parts;
  if (vids.creatorView !== 'type') {
    const pg = V.pageOf(mine, vids.page.creator, videosPageSize());
    vids.page.creator = pg.page;
    const go = p => { vids.page.creator = p; videosRedraw(); const box = document.getElementById('videosCreatorList'); if (box) box.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    parts.push(el('div', { id: 'videosCreatorList' }, videosPager(pg, go, (ch.title || 'Creator') + '\'s videos', 'top'),
      el('ul', { class: 'plain vid-list' }, ...pg.items.map(v => videosRow(v, own))),
      pg.pages > 1 ? videosPager(pg, go, (ch.title || 'Creator') + '\'s videos', 'bottom') : null));
    if (pg.page === pg.pages) parts.push(videosOlderLine(ch, true));
    return parts;
  }
  const groups = V.byCreator(d.videos, videosStore(), vids.creator, own);
  for (const g of groups) {
    parts.push(el('section', { class: 'section' }, el('h2', {}, g.label + ' (' + g.videos.length + ')'),
      g.tag === null ? el('p', { class: 'dim' }, 'Give these a type with their Tags, or take a suggestion from their titles.') : null,
      el('ul', { class: 'plain vid-list' }, ...g.videos.map(v => videosRow(v, own)))));
  }
  return parts;
}

// (2026-12-18) What is known about a creator's older videos, and the button that reads the next 50 (1 unit of the
// player's key; never on a timer). atEnd: drawn under the last page.
function videosOlderLine(ch, atEnd) {
  const V = PantheonVideos, note = V.olderNote(ch, vids.data.keySet);
  if (atEnd && !note.can) return null;
  return el('p', { class: 'dim vid-older' }, (ch.count ? ch.count + ' video' + (ch.count === 1 ? '' : 's') + ' kept. ' : '') + note.text + ' ',
    note.can ? el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', disabled: vids.busy ? '' : null,
      onclick: () => videosPost('/api/videos/older', { id: ch.id }, r => r.done && !r.added ? 'That is every video on this channel.' : r.added + ' older video' + (r.added === 1 ? '' : 's') + ' read' + (r.done ? '; that is every video on this channel.' : '.')) }, 'Show older videos') : null);
}

// The switch for the hourly checks (the helper's setting "videos", on at first).
function videosChecksSwitch() {
  const box = el('input', { type: 'checkbox' });
  box.checked = vids.data.checks !== 'off';
  box.addEventListener('change', async () => {
    if (typeof saveSettings === 'function') await saveSettings({ videos: box.checked ? 'on' : 'off' });
    await videosLoad(); videosRedraw();
  });
  return el('label', {}, box, ' Check the channels every hour');
}

// The player's own YouTube Data API key: how to make one, and the box to give it. The key is kept by the helper on this
// PC and sent only to YouTube's data service; the page is told only whether one is there.
function videosKeySection() {
  const d = vids.data;
  const box = videosInput('key', 'key', { class: 'field', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: d.keySet ? 'A key is saved. Paste a new one to change it' : 'Paste your key here', 'aria-label': 'Your YouTube key' });
  const save = () => videosPost('/api/videos/key', { key: box.value }, 'Key saved. Pantheon reads your channels now.', 'key');
  const remove = () => videosPost('/api/videos/key', { key: '' }, 'Key removed. Channels are no longer read.', 'key');
  const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
  // (BH3-035) A key YouTube refused (or whose day's allowance is used up) is said here, not only on each channel's line.
  const refusal = d.keySet ? ((d.channels || []).map(c => c.problem || '').find(p => /refused the key|allowance/.test(p)) || '') : '';
  const sec = el('details', { class: 'card section vid-key' + (d.keySet && !refusal ? '' : ' vid-key-missing') },
    el('summary', {}, el('strong', {}, 'Your YouTube key'), el('span', { class: 'dim' }, !d.keySet ? ' \u00b7 needed to read channels' : /allowance/.test(refusal) ? ' \u00b7 saved; today\'s allowance is used up' : refusal ? ' \u00b7 saved, but YouTube refused it' : ' \u00b7 saved')),
    refusal ? el('p', { role: 'alert' }, el('strong', {}, refusal + '.')) : null,
    el('p', {}, 'To read the channels you follow, Pantheon asks YouTube\'s data service (the YouTube Data API), the way YouTube allows apps to. It needs a key of your own, free from Google. Videos you add by their link work without one.'),
    el('ol', {},
      el('li', {}, 'Open ', link('https://console.cloud.google.com/', 'Google Cloud Console'), ' and sign in with a Google account. Make a project when it asks (any name).'),
      el('li', {}, 'Open ', link('https://console.cloud.google.com/apis/library/youtube.googleapis.com', 'YouTube Data API v3'), ' and click Enable.'),
      el('li', {}, 'Open ', link('https://console.cloud.google.com/apis/credentials', 'Credentials'), ', click "Create credentials", then "API key", and copy it.'),
      el('li', {}, 'Safer: on the key\'s page, under "API restrictions", allow only the YouTube Data API v3.'),
      el('li', {}, 'Paste it below and click Save.')),
    el('p', { class: 'dim' }, 'It costs nothing: a key gets 10,000 units a day, and Pantheon uses one or two per channel per hour (100 channels is about 2,400 a day). The key stays on this PC and is sent only to YouTube\'s data service. Using it, you agree to ', link('https://developers.google.com/youtube/terms/api-services-terms-of-service', 'YouTube\'s API Services Terms'), '.'),
    // (2026-12-18, perf) The key box sits in a form of its own. A password box outside any form makes Chromium (WebView2
    // too) log "Password field is not contained in a form" with the box itself, and while the console is recorded (the
    // developer tools, or a test driving the page) that message kept the whole tab drawn then: each visit to this tab
    // left about 50 nodes behind that were never freed. The form is never sent: Enter and Save post the key as before.
    el('form', { class: 'chip-row', onsubmit: e => e.preventDefault() }, videosOnEnter(box, save), el('button', { class: 'btn btn-secondary', type: 'button', onclick: save }, 'Save'),
      d.keySet ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: remove }, 'Remove the key') : null), videosFormProblem('key'));
  if (!d.keySet || refusal || (vids.forms.key && vids.forms.key.problem)) sec.open = true;
  return sec;
}

// ---------- Following channels and adding videos ----------
function videosFollowTab() {
  const d = vids.data, own = d.ownTags || [];
  const link = videosInput('follow', 'link', { class: 'field', type: 'text', placeholder: 'A channel link (youtube.com/@name or /channel/UC...), its @name or its id', 'aria-label': 'Channel link, @name or id' });
  const follow = () => videosPost('/api/videos/follow', { link: link.value }, videosFollowDone(''), 'follow')
    .then(r => { if (r && r.needId && vids.forms.follow) { vids.forms.follow.problem += ' See "Your YouTube key" or "Where do I find a channel id?".'; videosRedraw(); } });
  const vlink = videosInput('add', 'link', { class: 'field', type: 'text', placeholder: 'A video link (youtube.com/watch?v=... or youtu.be/...)', 'aria-label': 'Video link' });
  const add = () => videosPost('/api/videos/add', { link: vlink.value }, r => r.listed ? 'That video is already in a followed channel\'s list.' : 'Added to your list.', 'add');
  const rows = (d.channels || []).map(c => el('li', { class: 'vid-chan' },
    el('span', { class: 'vid-creator-head' }, videosIcon(c.id, c.title || ''), el('strong', {}, c.title || 'Not read yet')), c.starter ? el('span', { class: 'dim' }, ' · Digital Extremes\' own channel') : null,
    el('div', { class: 'dim' }, c.problem ? 'Last check failed: ' + c.problem + (c.backoffUntil ? ' (tries again ' + new Date(c.backoffUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ')' : '')
      : c.okAt ? c.count + (c.count === 1 ? ' video' : ' videos') + ', read ' + PantheonVideos.age(c.okAt) + ' at ' + new Date(c.okAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Not read yet.'),
    el('div', { class: 'vid-actions' }, videosTagEditor('channel', c.id, c.tags || [], own),
      el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', onclick: () => videosPost('/api/videos/unfollow', { id: c.id }, 'No longer followed.') }, 'Stop following'))));
  return [
    videosKeySection(),
    el('section', { class: 'card section' }, el('h2', {}, 'Follow a channel'),
      el('div', { class: 'chip-row' }, videosOnEnter(link, follow), el('button', { class: 'btn btn-secondary', type: 'button', onclick: follow }, 'Follow')), videosFormProblem('follow'),
      el('details', { class: 'diff' }, el('summary', {}, 'Where do I find a channel id?'),
        el('p', {}, 'With your YouTube key, a channel\'s @name or its link is enough. Without the key, Pantheon needs the channel\'s id, which starts with UC and is 24 letters and digits long: an @name link does not hold it, and Pantheon does not read YouTube\'s pages to find it (YouTube\'s terms do not allow that).'),
        el('ol', {}, el('li', {}, 'Open the channel on YouTube in your browser.'),
          el('li', {}, 'Under the channel\'s name, click the line about the channel ("more about this channel").'),
          el('li', {}, 'At the bottom of the box, click "Share channel", then "Copy channel ID".'),
          el('li', {}, 'Paste it here and click Follow.')),
        el('p', { class: 'dim' }, 'A link of the form youtube.com/channel/UC… works as it is.'))),
    el('section', { class: 'card section' }, el('h2', {}, 'Add one video'),
      el('p', { class: 'dim' }, 'For a video from a channel you don\'t follow, or one older than a channel\'s latest. Pantheon asks YouTube once for its title and creator.'),
      el('div', { class: 'chip-row' }, videosOnEnter(vlink, add), el('button', { class: 'btn btn-secondary', type: 'button', onclick: add }, 'Add')), videosFormProblem('add')),
    el('section', { class: 'section' }, el('h2', {}, 'Channels you follow (' + (d.channels || []).length + ')'),
      el('p', {}, videosChecksSwitch(), ' ', el('button', { class: 'btn btn-quiet', type: 'button', disabled: d.job && d.job.running ? '' : null, onclick: () => videosPost('/api/videos/check', {}, videosCheckDone) }, 'Check now')),
      videosChecksLine(true),
      el('ul', { class: 'plain' }, ...rows)),
    el('p', { class: 'dim' }, 'Pantheon reads each channel at most once an hour, one channel at a time, and keeps its list on this PC. It never downloads videos: they play in YouTube\'s own player, which YouTube may count and show ads in as on its site.'),
    el('p', { class: 'dim' }, 'Videos, pictures and channel lists come from YouTube: ', el('a', { href: 'https://www.youtube.com/t/terms', target: '_blank', rel: 'noopener noreferrer' }, 'YouTube\'s Terms of Service'),
      ', ', el('a', { href: 'https://policies.google.com/privacy', target: '_blank', rel: 'noopener noreferrer' }, 'Google\'s Privacy Policy'), '.')
  ];
}

// (BH3-046) Bragi's card for the assistant (Cephalon Metis; plan 56): the tab, its filters and what it shows, from the
// page's own state. Never the YouTube key (the page is not given it).
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('videos', () => {
  const V = PantheonVideos, d = vids.data || {}, tab = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('videos') : '';
  const f = vids.filter, cf = vids.cfilter, own = d.ownTags || [];
  const filters = tab === 'creators'
    ? [{ what: 'Tag', value: cf.tag === 'own' ? 'Yours' : cf.tag ? V.creatorTagLabel(cf.tag) : '' }, { what: 'Search', value: cf.q }, { what: 'Creator Program only', value: cf.program ? 'yes' : '' }, { what: 'Showing hidden', value: cf.hidden ? 'yes' : '' }]
    : tab === 'all' || !tab
      ? [{ what: 'Tag', value: f.tag ? V.tagLabel(f.tag, own) : '' }, { what: 'Creator', value: f.creator ? ((d.channels || []).find(c => c.id === f.creator) || {}).title || '' : '' },
        { what: 'Published or added', value: f.days ? 'last ' + f.days + (f.days === 1 ? ' day' : ' days') : '' }, { what: 'Search', value: f.q }, { what: 'Not watched only', value: f.unwatched ? 'yes' : '' }]
      : [];
  const numbers = [{ what: 'Channels followed', value: String((d.channels || []).length) }, { what: 'Videos listed', value: String((d.videos || []).length) }, { what: 'Videos a page', value: String(videosPageSize()) }];
  if (tab === 'creators' && vids.creators) numbers.push({ what: 'Creators listed', value: String(V.filterCreators(V.creatorList(vids.creators.creators, d.creatorsOwn || [], d.creatorsHidden || []), cf).length) });
  const notes = [];
  if (vids.data) notes.push(d.keySet ? 'A YouTube key is saved, so followed channels are read hourly.' : 'No YouTube key yet: followed channels are not read; creators\' uploads still play.');
  if (d.damaged) notes.push('The saved video list could not be read and is kept aside.');
  return { title: 'Bragi (YouTube videos)', tab, open: vids.playing ? { kind: 'Playing', name: vids.playing.title || '' } : null, filters, numbers, notes };
});
