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
// (2026-12-18, the owner: "The video page should be laid out like youtube's layout") A grid of cards (thumbnail with its
// length, the creator's picture, a title of two lines, views and age), chips over it, a shelf of Shorts, a creator page
// with its banner, tabs and sorting, a watch view with "Up next" beside the player, and grey cards while it reads.
// Pantheon's own colours and fonts; no YouTube logo or branding.
// (2026-12-18, the owner: "a 'mini player' so you can minimize the full window and just have the little video
// player") The player lives in one box that is never moved in the page (moving a frame reloads it): over the watch
// view it sits on the view's place; minimised ("i", the button, "Back to videos", or Bragi's window minimised, closed
// or left for another page) it floats small in a corner over every page, where it can be dragged (its place is kept).
// Pure rules: engine/videos.js. Uses the page's shared helpers from main.js (el, api, postJson, show, current).
'use strict';

const vids = { data: null, failedAt: 0, loading: null, posting: null, forms: {}, problem: '', message: '', busy: false, playing: null, creator: '', poll: 0,
  page: { all: 1, creator: 1 }, creatorView: 'newest', tabs: null,   // (2026-12-18) the pages shown; the creator's page: newest first or by type
  creatorTab: 'videos', creatorSort: 'latest',   // (2026-12-18) the creator page's tab (videos, shorts, live, type) and order
  filter: { tag: '', creator: '', days: 0, q: '', unwatched: false, chip: '' },
  // (2026-12-18) The watch view and the mini player: watchOpen = the watch view is shown (else the player, if any, is
  // the mini one); context = the list the video was picked from ("Up next"); host = the player's box.
  watchOpen: false, context: [], host: null, mini: { mode: '', auto: false, timer: 0, frame: 0, drag: null },
  creators: null,   // app/data/creators.json; null = not asked yet, false = being read or not there
  cfilter: { tag: '', q: '', program: false, hidden: false } };
// (2026-12-18, page memory) The page's tab bar is held weakly (dom.js): it kept the closed videos page. The player's
// box (host) is not the page's: it outlives the window on purpose, as the mini player.
weakNodeFields(vids, 'tabs');

// The shipped list of creators, read once.
function videosCreatorsLoad() {
  if (!vids.creators) vids.creators = false;
  // (2026-12-27, code review) A list that could not be read (an answer that is no list too) is said to be so and read again.
  return fetch('/data/creators.json').then(r => (r.ok ? r.json() : null)).then(j => { if (!j || !Array.isArray(j.creators)) throw new Error('no list'); vids.creators = j; readDone('creators', true); videosRedraw(); })
    .catch(() => { vids.creators = { creators: [], problem: true }; readDone('creators', false, videosCreatorsLoad); videosRedraw(); });
}

// The store the engine reads: the channels with their tags, and the player's records per video.
function videosStore() { const d = vids.data || {}; return { channels: d.channels || [], videos: d.mine || {} }; }

async function videosLoad() {
  try { vids.data = await api('/api/videos'); vids.problem = ''; vids.failedAt = 0; }
  catch (e) { vids.problem = 'Could not read your video list from the helper.'; vids.failedAt = Date.now(); if (!vids.data) vids.data = false; }
  // While a check runs, look again every 3 s until it is done; while one is due within minutes (the helper starts it
  // within five), every 15 s. (2026-12-18: the owner's first read finished with the page still empty.)
  clearTimeout(vids.poll);
  const d = vids.data;
  if (!d) return;
  const running = !!(d.job && d.job.running), soon = d.keySet && d.checks !== 'off' && d.nextAt && d.nextAt - (d.now || Date.now()) < 6 * 60000 && (d.channels || []).length;
  if (running || soon) vids.poll = setTimeout(videosPoll, running ? 3000 : 15000);
}
// One look while a read is pending: the page is drawn again only when what it shows changed (else only the progress
// line), so a box being typed in or a menu left open is not swept away every 3 s. Nothing when the page was left.
async function videosPoll() {
  if (!document.getElementById('videosBody')) return;
  const before = videosSignature(vids.data);
  await videosLoad();
  if (videosSignature(vids.data) !== before) videosRedraw();
  else { const status = document.getElementById('videosStatus'); if (status) status.replaceChildren(...videosStatusParts()); }
}
function videosSignature(d) {
  if (!d) return String(d);
  return JSON.stringify([d.keySet, d.keyUnreadable, d.hold, d.checks, d.damaged, d.channels, (d.videos || []).map(v => v.id + ':' + v.views + ':' + v.live + ':' + v.title), d.mine, d.ownTags,
    d.creatorsHidden, d.creatorsOwn, d.icons, d.about, !!(d.job && d.job.running), d.job && d.job.state]);
}
// "Reading 12 channels... (3 of 12)" while a read runs.
function videosProgressText(d) {
  const j = d && d.job;
  if (!j || !j.running) return '';
  const n = Number(j.total) || 0;
  if (!n) return 'Checking the channels you follow\u2026';
  return 'Reading ' + n + PantheonFormat.word(n, ' channel', ' channels') + '\u2026 (' + Math.min(Number(j.done) || 0, n) + ' of ' + n + ')';
}

// Draws the page's lists again in place; the player is never touched, so a playing video keeps playing.
function videosRedraw() {
  const body = document.getElementById('videosBody'), status = document.getElementById('videosStatus'), watch = document.getElementById('videosWatch');
  if (!body || !status) return;
  status.replaceChildren(...videosStatusParts());
  const watching = !!(vids.playing && vids.watchOpen);
  if (watch) { watch.hidden = !watching; watch.replaceChildren(...(watching ? videosWatchParts() : [])); }
  body.hidden = watching;
  if (!watching) body.replaceChildren(...videosBodyParts());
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
// (2026-12-19, robustness walk) After a failed read a visit asks again only 15 s later (VIDEOS_RETRY_MS), so a helper
// that cannot answer is not asked at every drawing; "Try again" (force) asks at once.
const VIDEOS_RETRY_MS = 15000;
function videosRefresh(force) {
  if (!force && vids.failedAt && Date.now() - vids.failedAt < VIDEOS_RETRY_MS) return Promise.resolve();
  if (!vids.loading) vids.loading = videosLoad().then(videosRedraw).finally(() => { vids.loading = null; });
  return vids.loading;
}
function renderVideos() {
  videosRefresh();
  const watching = !!(vids.playing && vids.watchOpen);
  return [
    el('div', { class: 'vid-head' }, el('h1', {}, 'Bragi'),
      el('p', { class: 'lead' }, 'YouTube videos about Warframe from the channels you follow, sorted by your own tags. Videos play in YouTube\'s own player.')),
    el('div', { id: 'videosStatus' }, ...videosStatusParts()),
    el('div', { id: 'videosWatch', class: 'vid-watch', hidden: watching ? null : '' }, ...(watching ? videosWatchParts() : [])),
    el('div', { id: 'videosBody', hidden: watching ? '' : null }, ...(watching ? [] : videosBodyParts()))
  ];
}

function videosStatusParts() {
  const parts = [];
  const progress = videosProgressText(vids.data);
  if (progress) parts.push(el('p', { class: 'vid-progress', role: 'status' }, el('span', { class: 'vid-progress-dot', 'aria-hidden': 'true' }), progress));
  // (BH3-001) A list file that could not be read is kept, never saved over: the player chooses to start afresh.
  if (vids.data && vids.data.damaged) parts.push(el('div', { class: 'card section vid-state', role: 'alert' },
    el('p', {}, el('strong', {}, 'Your saved video list could not be read.'), ' Pantheon kept it as ' + vids.data.damaged + ' in its settings folder and saves nothing over it, so your follows, tags and creators are not lost. Until you choose, the list below is the one Pantheon starts with.'),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => videosPost('/api/videos/reset-list', {}, 'A fresh list is started. The damaged one is kept as ' + vids.data.damaged + '.') }, 'Start a fresh list')));
  // (2026-12-18) Why a saved key can still leave the page empty, each said plainly with the way on.
  const d = vids.data, time = ms => new Date(ms).toLocaleString(PantheonFormat.locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  if (d && d.keyUnreadable) parts.push(el('div', { class: 'card section vid-state vid-state-bad', role: 'alert' },
    el('p', {}, el('strong', {}, 'Your YouTube key could not be read.'), ' A key was saved, but what is kept is not a key Pantheon can use, so no channel is read. Paste the key again under "Your YouTube key" (Follow and add).'),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => vids.tabs && vids.tabs.showTab('follow') }, 'Give your YouTube key')));
  if (d && d.hold && d.hold.until > (d.now || 0)) parts.push(el('div', { class: 'card section vid-state vid-state-bad', role: 'alert' },
    el('p', {}, el('strong', {}, d.hold.problem + '.'), ' So that YouTube is not asked again and again, Pantheon waits until ' + time(d.hold.until) + ' before the next hourly check. "Check now" asks at once.'),
    el('button', { class: 'btn btn-secondary', type: 'button', disabled: d.job && d.job.running ? '' : null, onclick: () => videosPost('/api/videos/check', {}, videosCheckDone) }, 'Check now')));
  if (d && d.job && !d.job.running && d.job.state === 'failed') parts.push(el('div', { class: 'card section vid-state vid-state-bad', role: 'alert' },
    el('p', {}, el('strong', {}, 'The last check of the channels stopped with an error' + (d.job.problem ? ': ' + d.job.problem : '') + '.'), ' Pantheon tries again at the next check.'),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => videosPost('/api/videos/check', {}, videosCheckDone) }, 'Check now')));
  if (vids.problem) parts.push(el('p', {}, el('strong', {}, vids.problem), ' ',
    el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: () => videosRefresh(true) }, 'Try again')));
  if (vids.message) parts.push(el('p', { role: 'status' }, vids.message));
  return parts;
}

// ---------- The player (one box, never moved; 2026-12-18) ----------
// YouTube's player frame. Kept as its own function so the page tests can give a stand-in (no player is ever loaded
// there, so nothing plays and nothing is asked of YouTube).
function videosFrame(src, title) {
  return el('iframe', { src, title, allow: 'fullscreen; picture-in-picture; encrypted-media', allowfullscreen: '' });   // no autoplay: the player presses play
}
function videosSrc(p) { return p.list ? '/videoview?list=' + encodeURIComponent(p.list) : '/videoview?v=' + encodeURIComponent(p.id); }
// Where the player's box lives: the desktop (above its windows, under its menus) or the page itself.
function videosHostParent() {
  const deskOn = typeof desk !== 'undefined' && desk && desk.on;
  return (deskOn && document.getElementById('desk')) || document.body;
}
// The player's box for what vids.playing says, made when it is not there yet (or holds another video). The same box,
// with the same frame, serves the watch view and the mini player.
function videosHostFor(p) {
  const src = videosSrc(p);
  let h = vids.host;
  if (h && h.node.isConnected && h.src === src) return h;
  videosHostRemove();
  const title = 'YouTube player: ' + (p.title || p.id || p.list);
  const frame = videosFrame(src, title);
  // (bug hunt 4, BH4-25) A title cut short (two lines on a card, one in the mini player) has its whole title in a
  // hover box: infocards.js shows a tip that repeats the words only while they are cut off.
  const titleNode = el('span', { class: 'vid-host-title', title: p.title || '' }, p.title || 'Video');
  const btn = (label, text, fn, extra) => el('button', Object.assign({ class: 'vid-host-btn', type: 'button', 'aria-label': label, onclick: e => { e.stopPropagation(); fn(); } }, extra || {}), text);
  const bar = el('div', { class: 'vid-host-bar', tabindex: '0', role: 'group', 'aria-label': 'Mini player: ' + (p.title || 'video') + '. Drag it, or move it with the arrow keys' },
    titleNode,
    el('span', { class: 'vid-host-btns' },
      btn('Play', '▶', () => videosCommand('playVideo')),
      btn('Pause', '❚❚', () => videosCommand('pauseVideo')),
      btn('Expand the player (i)', '⤢', videosExpand),
      btn('Close the player', '✕', videosClose)));
  if (p.title) bar.setAttribute('aria-description', p.title);
  const node = el('div', { class: 'vid-host', role: 'region', 'aria-label': 'Video player' }, bar, el('div', { class: 'vid-host-frame' }, frame));
  videosMiniDragOn(bar);
  videosHostParent().append(node);
  h = vids.host = { node, frame, src, bar, titleNode };
  return h;
}
function videosHostRemove() {
  const h = vids.host;
  vids.host = null;
  clearTimeout(vids.mini.timer); cancelAnimationFrame(vids.mini.frame);
  vids.mini.mode = ''; vids.mini.auto = false;
  if (h && h.node.parentNode) h.node.remove();   // the frame goes with it: the video stops
}
// Play and pause by YouTube's own player commands (its embed API, enablejsapi=1); nothing is read back.
function videosCommand(func) {
  const h = vids.host;
  try {
    const inner = h && h.frame.contentWindow && h.frame.contentWindow.frames[0];
    if (inner) inner.postMessage(JSON.stringify({ event: 'command', func, args: [] }), 'https://www.youtube-nocookie.com');
  } catch (e) { /* the player is not ready yet */ }
}

// Opens a video in the watch view (from a card, "Up next" or a link). list: what it was picked from, for "Up next".
function videosPlay(v, list) {
  vids.playing = { id: v.id, title: v.title, creator: v.creator || v.author || '', channelId: v.channelId || '', video: v };
  vids.context = Array.isArray(list) ? list : vids.context;
  videosOpenWatch();
  if (!((vids.data && vids.data.mine && vids.data.mine[v.id]) || {}).watched) videosPost('/api/videos/watched', { id: v.id, watched: true });
}
// A creator's uploads (their channel's uploads playlist) in the same player; nothing is marked watched.
function videosPlayList(c) {
  const list = PantheonVideos.uploadsPlaylist(c.id);
  if (!list) return;
  vids.playing = { list, title: c.name + ': latest uploads', creator: c.name || '', channelId: c.id };
  vids.context = [];
  videosOpenWatch();
}
function videosOpenWatch() {
  vids.watchOpen = true;
  videosHostFor(vids.playing);
  videosRedraw();
  const w = document.getElementById('videosWatch');
  if (w && w.scrollIntoView) w.scrollIntoView({ block: 'start' });
  videosSetMode(videosSlotShown() ? 'full' : 'mini', !videosSlotShown());
  videosTick();
}
// "i", the mini player button and "Back to videos": the page goes back to its lists and the video keeps playing small.
function videosMinimise() {
  if (!vids.playing || !vids.host) return;
  vids.watchOpen = false;
  videosSetMode('mini');
  videosRedraw();
  videosTick();
}
// Back to the watch view, on Bragi's page (which is opened, or its window brought forward, when another is shown).
function videosExpand() {
  if (!vids.playing) return;
  vids.watchOpen = true;
  vids.mini.auto = false;
  if (!document.getElementById('videosWatch') && typeof show === 'function') show('videos');
  else videosRedraw();
  // Not drawn yet (a window still opening): small until it is, then over the view.
  videosSetMode(videosSlotShown() ? 'full' : 'mini', !videosSlotShown());
  videosTick();
}
function videosClose() {
  vids.playing = null; vids.watchOpen = false; vids.context = [];
  videosHostRemove();
  videosRedraw();
}
function videosToggleMini() { if (!vids.playing || !vids.host) return false; if (vids.mini.mode === 'mini') videosExpand(); else videosMinimise(); return true; }

// The place in the watch view the player covers, when it is on screen.
function videosSlot() { return document.getElementById('videosSlot'); }
function videosSlotShown() {
  const s = videosSlot();
  if (!s || !s.isConnected) return false;
  const r = s.getBoundingClientRect();
  return s.getClientRects().length > 0 && r.width > 0 && r.height > 0;
}
// mode 'full' (over the watch view's place) or 'mini' (small in a corner). auto: minimised because the watch view is
// not on screen (another page, Bragi's window minimised): it goes back over the view when that shows again.
function videosSetMode(mode, auto) {
  const h = vids.host;
  vids.mini.mode = mode; vids.mini.auto = !!auto;
  if (!h) return;
  h.node.classList.toggle('vid-host-mini', mode === 'mini');
  h.node.setAttribute('aria-label', mode === 'mini' ? 'Mini player' : 'Video player');
  if (mode === 'mini') { h.node.style.clipPath = ''; h.node.style.zIndex = ''; videosMiniPlace(); }
}
// Keeps the box where it belongs: over the watch view's place each frame while that is shown; else small in its
// corner, looked at four times a second (a window resized, the watch view back).
function videosTick() {
  clearTimeout(vids.mini.timer); cancelAnimationFrame(vids.mini.frame);
  const h = vids.host;
  if (!h) return;
  if (!h.node.isConnected) { videosClose(); return; }
  const shown = vids.watchOpen && videosSlotShown();
  if (shown && vids.mini.mode !== 'full') videosSetMode('full');
  if (!shown && vids.mini.mode === 'full') videosSetMode('mini', true);
  if (vids.mini.mode === 'full') { videosFullPlace(); vids.mini.frame = requestAnimationFrame(videosTick); }
  else { if (!vids.mini.drag) videosMiniPlace(); vids.mini.timer = setTimeout(videosTick, 250); }
}
function videosFullPlace() {
  const h = vids.host, s = videosSlot();
  if (!h || !s) return;
  const r = s.getBoundingClientRect();
  // Cut to what the page shows of the place (a window's own scrolling, the screen's edges).
  let top = 0, left = 0, right = window.innerWidth, bottom = window.innerHeight;
  for (let a = s.parentElement; a && a !== document.body; a = a.parentElement) {
    const cs = getComputedStyle(a);
    if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const b = a.getBoundingClientRect(); top = Math.max(top, b.top); left = Math.max(left, b.left); right = Math.min(right, b.right); bottom = Math.min(bottom, b.bottom); }
  }
  const st = h.node.style;
  st.left = r.left + 'px'; st.top = r.top + 'px'; st.width = r.width + 'px'; st.height = r.height + 'px';
  const cut = [Math.max(0, top - r.top), Math.max(0, r.right - right), Math.max(0, r.bottom - bottom), Math.max(0, left - r.left)];
  st.clipPath = cut.some(x => x > 0) ? 'inset(' + cut.map(x => Math.ceil(x) + 'px').join(' ') + ')' : '';
  // On the desktop the box is level with Bragi's window: windows in front of it cover it.
  const win = s.closest('.desk-win');
  st.zIndex = win ? String(getComputedStyle(win).zIndex) : '';
}

// ---------- The mini player's place (kept between visits) ----------
const VIDEOS_MINI_KEY = 'pantheon.videos.mini';
function videosMiniSaved() { try { return PantheonVideos.miniParse(localStorage.getItem(VIDEOS_MINI_KEY)); } catch (e) { return null; } }
function videosMiniKeep(pos) { try { localStorage.setItem(VIDEOS_MINI_KEY, JSON.stringify({ dx: pos.dx, dy: pos.dy })); } catch (e) { /* not kept */ } }
// The area it floats over: the desktop above the taskbar, or the window.
function videosMiniArea() {
  const area = typeof desk !== 'undefined' && desk && desk.on ? document.getElementById('deskArea') : null;
  if (area) { const r = area.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; }
  return { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
}
function videosMiniPlace(pos) {
  const h = vids.host;
  if (!h) return null;
  const V = PantheonVideos, area = videosMiniArea(), size = V.miniSize(area.width);
  const at = V.miniPlace(pos || videosMiniSaved(), area, size);
  const st = h.node.style;
  st.left = at.left + 'px'; st.top = at.top + 'px'; st.width = size.width + 'px'; st.height = (size.height + size.bar) + 'px';
  return at;
}
// Dragged by its bar (pointer), or moved with the arrow keys while the bar has the focus.
function videosMiniDragOn(bar) {
  bar.addEventListener('pointerdown', e => {
    if (vids.mini.mode !== 'mini' || e.button !== 0 || e.target.closest('button')) return;
    const from = PantheonVideos.miniPlace(videosMiniSaved(), videosMiniArea(), PantheonVideos.miniSize(videosMiniArea().width));
    vids.mini.drag = { x: e.clientX, y: e.clientY, dx: from.dx, dy: from.dy, at: from };
    try { bar.setPointerCapture(e.pointerId); } catch (x) { /* no capture */ }
    e.preventDefault();
  });
  bar.addEventListener('pointermove', e => {
    const d = vids.mini.drag;
    if (!d) return;
    d.at = videosMiniPlace({ dx: d.dx - (e.clientX - d.x), dy: d.dy - (e.clientY - d.y) }) || d.at;
  });
  const end = () => { const d = vids.mini.drag; if (!d) return; vids.mini.drag = null; videosMiniKeep(d.at); };
  bar.addEventListener('pointerup', end);
  bar.addEventListener('pointercancel', end);
  bar.addEventListener('keydown', e => {
    if (vids.mini.mode !== 'mini' || e.target !== bar) return;
    const V = PantheonVideos, now = V.miniPlace(videosMiniSaved(), videosMiniArea(), V.miniSize(videosMiniArea().width));
    const next = V.miniStep(now, e.key);
    if (!next) return;
    e.preventDefault();
    const at = videosMiniPlace(next);
    if (at) videosMiniKeep(at);
  });
}
// "i" opens and closes the mini player, as on YouTube; never while typing in a box.
function videosKey(e) {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'i' && e.key !== 'I')) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''))) return;
  if (videosToggleMini()) e.preventDefault();
}
if (typeof document !== 'undefined' && !window.videosKeyOn) { window.videosKeyOn = true; document.addEventListener('keydown', videosKey); }

// ---------- The watch view (2026-12-18) ----------
function videosWatchParts() {
  const p = vids.playing, V = PantheonVideos, d = vids.data || {};
  if (!p) return [];
  const v = p.video || null, own = d.ownTags || [];
  const followed = (d.channels || []).some(c => c.id === p.channelId);
  const about = (d.about || {})[p.channelId] || {};
  const mine = v ? (((d.mine || {})[v.id]) || {}) : {};
  const later = v && (mine.tags || []).indexOf(V.WATCH_LATER) >= 0;
  const open = p.list ? el('a', { class: 'btn btn-quiet', href: V.channelUrl(p.channelId), target: '_blank', rel: 'noopener noreferrer' }, 'Open channel on YouTube')
    : el('a', { class: 'btn btn-quiet', href: V.watchUrl(p.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open on YouTube');
  const chName = p.creator || (v && (v.creator || v.author)) || '';
  const subs = V.subscribersText(about.subs);
  const channel = p.channelId ? el('div', { class: 'vid-watch-channel' },
    videosIcon(p.channelId, chName),
    el('div', { class: 'vid-watch-chtext' }, el('strong', {}, chName || 'Creator'), subs ? el('span', { class: 'dim' }, subs) : null),
    followed ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => videosOpenCreator(p.channelId, true) }, 'See their videos')
      : el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => videosPost('/api/videos/follow', { link: p.channelId, title: chName }, videosFollowDone(chName)) }, 'Follow')) : null;
  const actions = el('div', { class: 'vid-watch-actions' },
    el('button', { class: 'btn btn-secondary', type: 'button', 'aria-keyshortcuts': 'i', onclick: videosMinimise }, 'Mini player (i)'),
    v ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-pressed': String(!!later), onclick: () => videosSetVideoTags(Object.assign({ own: (mine.tags || []) }, v), later ? (mine.tags || []).filter(t => t !== V.WATCH_LATER) : (mine.tags || []).concat([V.WATCH_LATER])) }, later ? 'In Watch later' : 'Watch later') : null,
    v ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => videosPost('/api/videos/watched', { id: v.id, watched: !mine.watched }) }, mine.watched ? 'Mark not watched' : 'Mark watched') : null,
    open,
    el('button', { class: 'btn btn-quiet', type: 'button', onclick: videosClose }, 'Close the player'));
  const stats = v ? V.metaText(v, Date.now()) : '';
  const desc = v && v.description ? String(v.description) : '';
  const descBox = el('div', { class: 'vid-watch-desc' + (desc.length > 160 ? ' vid-watch-desc-short' : '') },
    stats ? el('strong', {}, stats) : null,
    v && v.tags && v.tags.length ? el('span', { class: 'vid-watch-tags' }, ...v.tags.map(t => el('span', { class: 'vid-tag' }, V.tagLabel(t, own)))) : null,
    desc ? el('p', {}, desc) : p.list ? el('p', { class: 'dim' }, 'The creator\'s latest uploads, in YouTube\'s player: its own list button picks another.') : null);
  if (desc.length > 160) {
    const more = el('button', { class: 'vid-more', type: 'button', 'aria-expanded': 'false', onclick: () => { const open = descBox.classList.toggle('vid-watch-desc-short'); more.textContent = open ? '...more' : 'Show less'; more.setAttribute('aria-expanded', String(!open)); } }, '...more');
    descBox.append(more);
  }
  const next = v ? V.upNext(vids.context.length ? vids.context : V.filter(d.videos, videosStore(), {}), v.id, 12) : [];
  return [
    el('div', { class: 'vid-watch-back' }, el('button', { class: 'btn btn-quiet', type: 'button', onclick: videosMinimise, 'aria-description': 'The video keeps playing in the mini player' }, '← Back to videos')),
    el('div', { class: 'vid-watch-grid' },
      el('div', { class: 'vid-watch-main' },
        // The player's box sits over this place (it is never moved into it: moving a frame reloads it). YouTube's
        // player, untouched and with nothing over it, at least 200 x 200 (YouTube's rules for embedded players).
        el('div', { id: 'videosSlot', class: 'vid-slot', 'aria-hidden': 'true' }),
        el('h2', { class: 'vid-watch-title' }, p.title || 'Video'),
        el('div', { class: 'vid-watch-bar' }, channel, actions),
        descBox),
      next.length ? el('aside', { class: 'vid-upnext', 'aria-label': 'Up next' }, el('h2', {}, 'Up next'),
        el('ul', { class: 'plain vid-upnext-list' }, ...next.map(n => el('li', {}, videosCard(n, own, { compact: true, list: vids.context }))))) : null)
  ];
}

// ---------- The lists ----------
// Grey cards while the list is read (no spinner over an empty page).
function videosSkeleton(n, note) {
  return el('div', { class: 'vid-skeleton-wrap', role: 'status' }, el('span', { class: 'vid-sr' }, note || 'Reading your video list…'),
    el('div', { class: 'vid-grid', 'aria-hidden': 'true' }, ...Array.from({ length: n || 8 }, () => el('div', { class: 'vid-skel' },
      el('div', { class: 'vid-skel-thumb' }), el('div', { class: 'vid-skel-meta' }, el('div', { class: 'vid-skel-dot' }), el('div', { class: 'vid-skel-lines' }, el('div', {}), el('div', {})))))));
}
function videosBodyParts() {
  const d = vids.data;
  if (d === null) return [videosSkeleton(8)];
  // (2026-12-18) A failed read says so here too, never an empty page.
  if (!d) return [el('div', { class: 'card section vid-state', role: 'alert' }, el('p', {}, el('strong', {}, 'No videos to show: Pantheon could not read your video list.'),
    ' The helper did not answer. Try again; if it keeps failing, restart Pantheon.'),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => videosRefresh(true) }, 'Try again'))];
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
  else if (d.nextAt) parts.push('Next check of the channels: ' + (PantheonVideos.nextCheckSoon(d.nextAt, d.now) || new Date(d.nextAt).toLocaleTimeString(PantheonFormat.locale(), { hour: '2-digit', minute: '2-digit' })) + '.');
  if (!d.keySet) parts.push('Channels are read only with your own YouTube key (see "Your YouTube key" ' + (onFollowTab ? 'above' : 'on Follow and add') + ').');
  parts.push('Each channel\'s latest 25 uploads are read; older ones are read on the creator\'s page ("Your channels", Show older videos), or added by their link.');
  return el('p', { class: 'dim vid-foot' }, parts.join(' '));
}

// The chips over the grid: one at a time, as on YouTube (All, the kinds, then the creators followed).
function videosChipsBar() {
  const V = PantheonVideos, d = vids.data, f = vids.filter;
  const now = Date.now(), on = f.creator ? 'ch:' + f.creator : (f.chip || '');
  const list = V.chips(d.videos, videosStore(), d.channels, now);
  if (on && !list.some(c => c.id === on)) { f.chip = ''; f.creator = ''; }
  const bar = el('div', { class: 'vid-chips', role: 'group', 'aria-label': 'Show' }, ...list.map(c => {
    const pressed = c.id === (f.creator ? 'ch:' + f.creator : (f.chip || ''));
    return el('button', { class: 'vid-chip' + (pressed ? ' vid-chip-on' : ''), type: 'button', 'aria-pressed': String(pressed),
      onclick: () => { if (c.creator) { f.creator = c.creator; f.chip = ''; } else { f.chip = c.id; f.creator = ''; } vids.page.all = 1; videosRedraw(); } },
      c.creator ? videosIcon(c.creator, c.label) : null, el('span', { class: 'vid-chip-label' }, c.label));
  }));
  // Sticky under Pantheon's own page bar (its height changes with the window's width).
  requestAnimationFrame(() => { const top = bar.closest('.desk-body') ? 0 : ((document.querySelector('.topbar') || {}).offsetHeight || 0); bar.style.top = top + 'px'; });
  return bar;
}

function videosAllTab() {
  const V = PantheonVideos, d = vids.data, store = videosStore();
  vids.filter = Object.assign({ chip: '' }, V.settleVideoFilter(d.channels, vids.filter));   // (BH3-028)
  const f = vids.filter;
  const own = d.ownTags || [];
  const counts = V.tagCounts(d.videos, store);
  const sel = (label, value, options, set) => el('label', { class: 'vid-filter' }, label + ' ',
    el('select', { class: 'field field-small', onchange: e => { set(e.target.value); vids.page.all = 1; videosRedraw(); } },
      ...options.map(o => el('option', Object.assign({ value: o[0] }, String(value) === String(o[0]) ? { selected: '' } : {}), o[1]))));
  const q = el('input', { class: 'field field-small', type: 'search', placeholder: 'Search titles and creators', 'aria-label': 'Find videos by words', value: f.q });
  q.addEventListener('input', () => { f.q = q.value; vids.page.all = 1; const list = document.getElementById('videosList'); if (list) list.replaceChildren(...videosListParts()); });
  return [
    videosNoKeyCard(), videosFailedCard(),
    (d.videos || []).length ? videosChipsBar() : null,
    el('div', { class: 'vid-filters' },
      sel('Tag', f.tag, [['', 'Every tag']].concat(V.allTags(own).map(t => [t.id, t.label + (counts[t.id] ? ' (' + counts[t.id] + ')' : '')])), v => { f.tag = v; }),
      sel('Published or added', f.days, [[0, 'Any time'], [1, 'Last 24 hours'], [7, 'Last 7 days'], [30, 'Last 30 days']], v => { f.days = Number(v) || 0; }),
      q),
    el('div', { id: 'videosList' }, ...videosListParts()),
    videosChecksLine()];
}

function videosListParts() {
  const V = PantheonVideos, d = vids.data, store = videosStore();
  const list = V.filter(d.videos, store, Object.assign({ now: Date.now() }, vids.filter));
  if (!(d.videos || []).length) {
    if (d.keySet && d.job && d.job.running) return [videosSkeleton(8, videosProgressText(d))];
    return [el('div', { class: 'vid-empty', role: 'status' }, el('strong', {}, 'No videos yet. '), !d.keySet
      ? 'Pantheon needs your own YouTube key to read the channels you follow (see above). Videos you add by their link on "Follow and add" are listed without one.'
      : (d.channels || []).some(c => c.problem) ? 'The channels could not be read (see above). Pantheon tries again later.'
        : d.hold ? 'YouTube refused the key or its allowance for today is used up (see above).'
          : d.checks === 'off' ? 'The hourly checks are off (Follow and add), so no channel is read. "Check now" reads them once.'
            : (d.channels || []).length ? 'Pantheon reads the channels you follow when this page opens and every hour; "Check now" on "Follow and add" reads them at once.' : 'You follow no channels yet: follow one on "Follow and add", or on "Creators".')];
  }
  if (!list.length) return [el('div', { class: 'vid-empty', role: 'status' }, 'No video matches these filters.')];
  const own = d.ownTags || [];
  const shortsOnly = vids.filter.chip === 'shorts';
  // The grid holds the videos; the Shorts go on a shelf of their own on the first page (or fill the page under the
  // Shorts chip).
  const split = shortsOnly ? { videos: list, shorts: [] } : V.homeSplit(list);
  const pg = V.pageOf(split.videos, vids.page.all, videosPageSize());
  vids.page.all = pg.page;
  const go = p => { vids.page.all = p; const box = document.getElementById('videosList'); if (box) { box.replaceChildren(...videosListParts()); box.scrollIntoView({ block: 'start', behavior: videosMotion() }); } };
  const card = v => shortsOnly ? videosShortCard(v, list) : videosCard(v, own, { list });
  const items = pg.items.map(card);
  const shelf = pg.page === 1 && split.shorts.length ? videosShortsShelf(split.shorts, list) : null;
  const grid = cls => (...cards) => el('div', { class: 'vid-grid' + (cls || '') }, ...cards);
  const g = grid(shortsOnly ? ' vid-grid-shorts' : '');
  const body = shelf && items.length > 8 ? [g(...items.slice(0, 8)), shelf, g(...items.slice(8))] : [g(...items), shelf];
  return [videosPager(pg, go, shortsOnly ? 'Shorts' : 'All videos', 'top', shortsOnly ? 'Shorts' : 'Videos'), ...body,
    pg.pages > 1 ? videosPager(pg, go, shortsOnly ? 'Shorts' : 'All videos', 'bottom', shortsOnly ? 'Shorts' : 'Videos') : null];
}
// 'smooth' unless the player asked for less motion (Pantheon's setting, or the system's).
function videosMotion() { return motionStill() ? 'auto' : 'smooth'; }

// ---------- Pages (2026-12-18) ----------
// The player's page size (Settings: videosPageSize), 25 at first.
function videosPageSize() { return PantheonVideos.pageSize(typeof userSettings === 'object' && userSettings ? userSettings.videosPageSize : null); }
// The bar over (and under) a list: which videos are shown of how many, Previous, the page numbers, Next, and the page
// size. go(page) draws that page. where: 'top' or 'bottom' (only the top one has the page size). noun: what is counted.
function videosPager(pg, go, label, where, noun) {
  const V = PantheonVideos;
  const btn = (text, page, attrs) => el('button', Object.assign({ class: 'vid-page' + (page === pg.page ? ' vid-page-on' : ''), type: 'button', onclick: () => go(page) }, attrs || {}), text);
  const nums = V.pageNumbers(pg.page, pg.pages).map(n => n === null ? el('span', { class: 'dim vid-pager-gap', 'aria-hidden': 'true' }, '…')
    : btn(String(n), n, { 'aria-label': 'Page ' + n, 'aria-current': n === pg.page ? 'page' : null }));
  const size = where === 'top' ? el('label', { class: 'vid-filter vid-perpage' }, 'Per page ', el('select', { class: 'field field-small', 'aria-label': 'Videos per page',
    onchange: async e => {
      const n = V.pageSize(e.target.value);
      vids.page.all = 1; vids.page.creator = 1;
      if (typeof saveSettings === 'function') { try { await saveSettings({ videosPageSize: n }); } catch (x) { /* kept for this visit */ } }
      if (typeof userSettings === 'object' && userSettings) userSettings.videosPageSize = n;
      videosRedraw();
    } }, ...V.PAGE_SIZES.map(n => el('option', Object.assign({ value: String(n) }, n === videosPageSize() ? { selected: '' } : {}), String(n))))) : null;
  const turn = pg.pages > 1 && where === 'bottom';
  return el('nav', { class: 'vid-pager vid-pager-' + where, 'aria-label': label + ': pages' + (where === 'bottom' ? ' (below the list)' : '') },
    el('span', { class: 'dim vid-pager-count', role: where === 'top' ? 'status' : null }, (noun || 'Videos') + ' ' + pg.from + '–' + pg.to + ' of ' + pg.total + ', newest first' + (pg.pages > 1 ? ' · page ' + pg.page + ' of ' + pg.pages : '')),
    // Previous, the numbers and Next under the list; over it, only Next (and Previous) beside the count.
    pg.pages > 1 ? el('button', { class: 'vid-page vid-page-step', type: 'button', disabled: pg.page <= 1 ? '' : null, onclick: () => go(pg.page - 1) }, 'Previous') : null,
    ...(turn || (pg.pages > 1 && where === 'top') ? nums : []),
    pg.pages > 1 ? el('button', { class: 'vid-page vid-page-step', type: 'button', disabled: pg.page >= pg.pages ? '' : null, onclick: () => go(pg.page + 1) }, 'Next') : null,
    size);
}

// (2026-12-18) Why the list is empty, said plainly over it: no YouTube key (YouTube's own feeds are never read, plan 58),
// with the way on.
function videosNoKeyCard() {
  const d = vids.data;
  if (d.keySet) return null;
  return el('div', { class: 'card section vid-state vid-key-missing', role: 'status' },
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
  return el('div', { class: 'card section vid-state vid-state-bad', role: 'alert' },
    el('p', {}, el('strong', {}, bad.length === 1 ? 'One channel could not be read:' : bad.length + ' channels could not be read:'), ' Pantheon tries again later.'),
    el('ul', {}, ...bad.slice(0, 5).map(c => el('li', {}, (c.title || c.id) + ': ' + c.problem + '.' + (c.backoffUntil > Date.now() ? ' Next try: ' + new Date(c.backoffUntil).toLocaleTimeString(PantheonFormat.locale(), { hour: '2-digit', minute: '2-digit' }) + '.' : '')))),
    el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', disabled: vids.data.job && vids.data.job.running ? '' : null, onclick: () => videosPost('/api/videos/check', {}, videosCheckDone) }, 'Try them again now'),
    bad.length > 5 ? el('p', { class: 'dim' }, '…and ' + (bad.length - 5) + ' more (see "Follow and add").') : null);
}

// ---------- Cards (2026-12-18) ----------
// A click on a card plays it here; a click with Ctrl (or the middle button) opens YouTube's page, as a link does.
function videosCardClick(v, list) {
  return e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return; e.preventDefault(); videosPlay(v, list); };
}
// One video, as one link: its thumbnail (with its length or LIVE), the creator's picture, the title (two lines at
// most), the creator and "views · age". Its other actions are in its ⋮ menu beside the link. opts.compact: the "Up
// next" card (thumbnail beside the text); opts.list: the list it is in ("Up next" after it); opts.noChannel: on the
// creator's own page.
function videosCard(v, own, opts) {
  const V = PantheonVideos, o = opts || {};
  const b = V.badge(v), meta = V.metaText(v, Date.now());
  const thumb = el('div', { class: 'vid-thumb-box' }, videosThumb(v.id, 'hq'),
    b ? el('span', { class: 'vid-badge vid-badge-' + b.kind }, b.text) : null,
    v.watched ? el('span', { class: 'vid-watched-bar' }) : null);
  const text = el('div', { class: 'vid-card-text' },
    el('h3', { class: 'vid-card-title', title: v.title || '' }, v.title || v.id),
    o.noChannel ? null : el('div', { class: 'vid-card-channel' }, v.creator || 'Unknown creator'),
    el('div', { class: 'vid-card-stats' }, meta + (v.watched ? ' · watched' : '')));
  const link = el('a', { class: 'vid-card-link', href: V.watchUrl(v.id), onclick: videosCardClick(v, o.list), 'data-channel': v.channelId || '' },
    thumb, el('div', { class: 'vid-card-meta' }, o.compact || o.noChannel ? null : el('span', { class: 'vid-card-avatar' }, videosIcon(v.channelId, v.creator || '')), text));
  return el('article', { class: 'vid-card' + (o.compact ? ' vid-card-compact' : '') + (v.watched ? ' vid-watched' : ''), 'data-id': v.id },
    link, videosCardMenu(v, own));
}
// A Short: a tall thumbnail, its title and views.
function videosShortCard(v, list) {
  const V = PantheonVideos;
  return el('article', { class: 'vid-card vid-short' + (v.watched ? ' vid-watched' : ''), 'data-id': v.id },
    el('a', { class: 'vid-card-link', href: 'https://www.youtube.com/shorts/' + v.id, onclick: videosCardClick(v, list), 'data-channel': v.channelId || '' },
      el('div', { class: 'vid-thumb-box vid-thumb-tall' }, videosThumb(v.id, 'hq'), v.watched ? el('span', { class: 'vid-watched-bar' }) : null),
      el('div', { class: 'vid-card-text' }, el('h3', { class: 'vid-card-title', title: v.title || '' }, v.title || v.id),
        el('div', { class: 'vid-card-stats' }, V.viewsText(v.views) || V.agoText(v.publishedAt)))),
    videosCardMenu(v, (vids.data && vids.data.ownTags) || []));
}
// The shelf of Shorts on the first page of the grid; "Show all Shorts" picks the Shorts chip.
function videosShortsShelf(shorts, list) {
  return el('section', { class: 'vid-shelf', 'aria-label': 'Shorts' },
    el('div', { class: 'vid-shelf-head' }, el('h2', {}, 'Shorts'),
      el('button', { class: 'vid-chip', type: 'button', onclick: () => { vids.filter.chip = 'shorts'; vids.filter.creator = ''; vids.page.all = 1; videosRedraw(); } }, 'Show all Shorts (' + shorts.length + ')')),
    el('div', { class: 'vid-shelf-row' }, ...shorts.slice(0, 12).map(v => videosShortCard(v, list))));
}
// The ⋮ menu: Watch later, watched, YouTube's page, the title's tag suggestions and the tags box.
function videosCardMenu(v, own) {
  const V = PantheonVideos;
  const later = (v.own || []).indexOf(V.WATCH_LATER) >= 0;
  // (BH3-066) No suggestion of a tag the video already shows (its own or its channel's).
  const sugg = V.suggest(v.title, v.tags || [], (((vids.data.mine || {})[v.id]) || {}).declined).map(s => el('span', { class: 'vid-sugg' },
    'The title says "' + s.word + '": ',
    el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: () => videosSetVideoTags(v, (v.own || []).concat([s.tag])) }, 'Tag as ' + V.tagLabel(s.tag, own)),
    ' ', el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', 'aria-label': 'Not ' + V.tagLabel(s.tag, own), onclick: () => videosDecline(v, s.tag) }, 'No')));
  const tags = (v.tags || []).filter(t => t !== V.WATCH_LATER).map(t => el('span', { class: 'vid-tag' + ((v.own || []).indexOf(t) >= 0 ? ' vid-tag-own' : ''), 'aria-description': (v.own || []).indexOf(t) >= 0 ? 'Your tag on this video' : 'The channel\'s tag' }, V.tagLabel(t, own)));
  const item = (text, fn, attrs) => el('button', Object.assign({ class: 'vid-menu-item', type: 'button', onclick: fn }, attrs || {}), text);
  const menu = el('details', { class: 'vid-menu' },
    el('summary', { class: 'vid-menu-btn', 'aria-label': 'More for ' + (v.title || 'this video') }, '⋮'),
    el('div', { class: 'vid-menu-pop' },
      item(later ? 'Remove from Watch later' : 'Save to Watch later', () => videosSetVideoTags(v, later ? (v.own || []).filter(t => t !== V.WATCH_LATER) : (v.own || []).concat([V.WATCH_LATER]))),
      item(v.watched ? 'Mark not watched' : 'Mark watched', () => videosPost('/api/videos/watched', { id: v.id, watched: !v.watched })),
      el('a', { class: 'vid-menu-item', href: V.watchUrl(v.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open on YouTube'),
      v.added ? item('Take off the list', () => videosPost('/api/videos/remove', { id: v.id }, 'Taken off your list.')) : null,
      tags.length ? el('div', { class: 'vid-tags' }, ...tags) : null,
      sugg.length ? el('div', { class: 'vid-suggs' }, ...sugg) : null,
      videosTagEditor('video', v.id, v.own || [], own)));
  // Escape shuts it and gives the focus back to ⋮.
  menu.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary').focus(); } });
  return menu;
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
  const boxes = V.allTags(own).filter(t => t.id !== V.WATCH_LATER).map(t => {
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
function videosThumb(id, size) {
  const url = PantheonVideos.thumbUrl(id, size), box = () => el('span', { class: 'vid-noimg' }, 'No picture');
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
  words.addEventListener('input', () => { f.q = words.value; const list = document.getElementById('videosCreatorsBrowse'); if (list) list.replaceChildren(...videosCreatorCards(all, following)); });
  const prog = el('input', { type: 'checkbox' }); prog.checked = f.program;
  prog.addEventListener('change', () => { f.program = prog.checked; videosRedraw(); });
  const src = vids.creators;
  return [
    el('p', {}, 'Warframe creators on YouTube. "Watch uploads" plays a creator\'s latest uploads here in YouTube\'s own player; no YouTube key is needed. "Follow" adds the channel to your lists, which are read with your key.'),
    el('div', { class: 'chip-row', role: 'group', 'aria-label': 'Show creators by what they make' }, ...chips),
    el('div', { class: 'chip-row' }, words, el('label', {}, prog, ' Only members of DE\'s Creator Program')),
    el('ul', { id: 'videosCreatorsBrowse', class: 'plain vid-creators' }, ...videosCreatorCards(all, following)),
    videosCreatorAddSection(),
    el('p', { class: 'dim' }, src.problem ? 'The list of creators ' + READ_FAILED_WORDS : 'The list was put together on ' + (src.checked || 'a past day') + ' from ',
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
      c.creatorProgram ? el('span', { class: 'vid-tag', 'aria-description': 'Listed in Digital Extremes\' Creator Program' }, 'Creator Program') : null,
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
      c.own || c.alsoOwn ? el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', 'aria-description': c.alsoOwn ? 'Remove the copy you added (the listed creator stays)' : null, onclick: () => videosPost('/api/videos/creator-remove', { id: c.id }, c.alsoOwn ? 'Your copy of ' + c.name + ' is removed.' : c.name + ' is off your list.') }, c.alsoOwn ? 'Remove your copy' : 'Remove') : null)));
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

// ---------- One creator's page (2026-12-18: a banner, the creator's picture and counts, tabs, sorting, the grid) ----------
// Opens a followed creator's page ("See their videos" on Creators, or beside the player). fromWatch: the video keeps
// playing in the mini player.
function videosOpenCreator(id, fromWatch) {
  vids.creator = id; vids.page.creator = 1; vids.creatorTab = 'videos';
  if (fromWatch && vids.playing) { vids.watchOpen = false; videosSetMode('mini'); videosRedraw(); videosTick(); }
  if (vids.tabs) vids.tabs.showTab('channels');
  const body = document.getElementById('videosBody');
  if (body) body.scrollIntoView({ block: 'start', behavior: videosMotion() });
}
function videosCreatorsTab() {
  const V = PantheonVideos, d = vids.data, own = d.ownTags || [];
  const named = (d.channels || []).map(c => ({ id: c.id, title: c.title || c.id }));
  if (!named.length) return [el('div', { class: 'vid-empty' }, 'You follow no channels yet. Follow one on "Follow and add", or on "Creators".')];
  if (!vids.creator || !named.some(c => c.id === vids.creator)) vids.creator = named[0].id;
  const pick = el('select', { class: 'field field-small', 'aria-label': 'Creator', onchange: e => { vids.creator = e.target.value; vids.page.creator = 1; vids.creatorTab = 'videos'; videosRedraw(); } },
    ...named.map(c => el('option', Object.assign({ value: c.id }, c.id === vids.creator ? { selected: '' } : {}), c.title)));
  const ch = (d.channels || []).find(c => c.id === vids.creator);
  const about = (d.about || {})[ch.id] || {};
  const mine = V.creatorVideos(d.videos, videosStore(), vids.creator);
  const kinds = { videos: mine.filter(v => V.videoKind(v) === 'video'), shorts: mine.filter(v => V.videoKind(v) === 'short'), live: mine.filter(v => ['live', 'upcoming', 'stream'].indexOf(V.videoKind(v)) >= 0) };
  const tabsOffered = [['videos', 'Videos'], ['shorts', 'Shorts'], ['live', 'Live'], ['type', 'By your tags']].filter(t => t[0] === 'videos' || t[0] === 'type' || kinds[t[0]].length);
  if (!tabsOffered.some(t => t[0] === vids.creatorTab)) vids.creatorTab = 'videos';
  const name = ch.title || 'This creator';
  // The head: the banner (YouTube's, else Pantheon's own gradient), the picture, the name, @handle and counts.
  const banner = el('div', { class: 'vid-banner' });
  const bUrl = V.bannerUrl(about.banner);
  if (bUrl) { const img = el('img', { class: 'vid-banner-img', src: bUrl, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }); img.addEventListener('error', () => img.remove(), { once: true }); banner.append(img); }
  const counts = [about.handle || '', V.subscribersText(about.subs), about.videoCount >= 0 ? V.compactCount(about.videoCount) + PantheonFormat.word(about.videoCount, ' video', ' videos') : (ch.count ? ch.count + ' kept here' : '')].filter(Boolean);
  const head = el('header', { class: 'vid-chead' }, banner,
    el('div', { class: 'vid-chead-row' },
      el('span', { class: 'vid-chead-avatar' }, videosIcon(ch.id, name)),
      el('div', { class: 'vid-chead-text' },
        el('h2', { class: 'vid-chead-name' }, name),
        counts.length ? el('p', { class: 'dim vid-chead-counts' }, counts.join(' · ')) : null,
        (ch.tags || []).length ? el('div', { class: 'vid-chead-tags' }, ...(ch.tags || []).map(t => el('span', { class: 'vid-tag' }, V.tagLabel(t, own)))) : null,
        el('div', { class: 'vid-chead-actions' },
          el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => videosPlayList({ id: ch.id, name }) }, 'Watch uploads'),
          el('button', { class: 'btn btn-quiet', type: 'button', 'aria-description': 'Stop following ' + name, onclick: () => videosPost('/api/videos/unfollow', { id: ch.id }, 'No longer following ' + name + '.') }, 'Unfollow'),
          el('a', { class: 'btn btn-quiet', href: V.channelUrl(ch.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open the channel on YouTube')))));
  const tabBtn = (id, label) => el('button', { class: 'vid-ctab' + (vids.creatorTab === id ? ' vid-ctab-on' : ''), type: 'button', 'aria-pressed': String(vids.creatorTab === id),
    onclick: () => { vids.creatorTab = id; vids.page.creator = 1; videosRedraw(); } }, label + (kinds[id] ? ' (' + kinds[id].length + ')' : ''));
  const sortBtn = (id, label) => el('button', { class: 'vid-chip' + (vids.creatorSort === id ? ' vid-chip-on' : ''), type: 'button', 'aria-pressed': String(vids.creatorSort === id),
    onclick: () => { vids.creatorSort = id; vids.page.creator = 1; videosRedraw(); } }, label);
  const parts = [el('div', { class: 'vid-cpick' }, el('label', { class: 'vid-filter' }, 'Creator ', pick)), head,
    el('nav', { class: 'vid-ctabs', 'aria-label': name + '\'s videos' }, ...tabsOffered.map(t => tabBtn(t[0], t[1]))),
    videosTagEditor('channel', ch.id, ch.tags || [], own)];
  if (ch.problem) parts.push(el('p', { class: 'vid-state vid-state-bad', role: 'alert' }, el('strong', {}, 'The last check of this channel failed: ' + ch.problem + '. Pantheon tries again later.')));
  if (!mine.length) parts.push(el('div', { class: 'vid-empty', role: 'status' }, ch.checkedAt && !ch.problem ? 'No videos read from this channel: YouTube listed none.' : ch.problem ? 'No videos to show until a check works.' : vids.data.keySet ? 'Not read yet: Pantheon reads it within the hour ("Check now" on "Follow and add" reads it at once).' : 'Not read yet: Pantheon needs your YouTube key first (on "Follow and add"). "Watch uploads" plays this creator\'s videos without one.'));
  parts.push(videosOlderLine(ch));
  if (!mine.length) return parts;
  if (vids.creatorTab !== 'type') {
    const shorts = vids.creatorTab === 'shorts';
    const list = V.sortVideos(kinds[vids.creatorTab], vids.creatorSort);
    parts.push(el('div', { class: 'vid-chips vid-sorts', role: 'group', 'aria-label': 'Order' }, sortBtn('latest', 'Latest'), sortBtn('popular', 'Popular'), sortBtn('oldest', 'Oldest')));
    if (!list.length) { parts.push(el('div', { class: 'vid-empty', role: 'status' }, 'None here.')); return parts; }
    const pg = V.pageOf(list, vids.page.creator, videosPageSize());
    vids.page.creator = pg.page;
    const go = p => { vids.page.creator = p; videosRedraw(); const box = document.getElementById('videosCreatorList'); if (box) box.scrollIntoView({ block: 'start', behavior: videosMotion() }); };
    const noun = shorts ? 'Shorts' : 'Videos', label = name + '\'s ' + (shorts ? 'Shorts' : 'videos');
    const pager = where => { const n = videosPager(pg, go, label, where, noun); if (vids.creatorSort !== 'latest') { const c = n.querySelector('.vid-pager-count'); c.textContent = c.textContent.replace('newest first', vids.creatorSort === 'popular' ? 'most viewed first' : 'oldest first'); } return n; };
    parts.push(el('div', { id: 'videosCreatorList' }, pager('top'),
      el('div', { class: 'vid-grid' + (shorts ? ' vid-grid-shorts' : '') }, ...pg.items.map(v => shorts ? videosShortCard(v, list) : videosCard(v, own, { list, noChannel: true }))),
      pg.pages > 1 ? pager('bottom') : null));
    if (pg.page === pg.pages) parts.push(videosOlderLine(ch, true));
    return parts;
  }
  const groups = V.byCreator(d.videos, videosStore(), vids.creator, own);
  for (const g of groups) {
    parts.push(el('section', { class: 'section' }, el('h2', {}, g.label + ' (' + g.videos.length + ')'),
      g.tag === null ? el('p', { class: 'dim' }, 'Give these a type with their Tags, or take a suggestion from their titles.') : null,
      el('div', { class: 'vid-grid' }, ...g.videos.map(v => videosCard(v, own, { list: g.videos, noChannel: true })))));
  }
  return parts;
}

// (2026-12-18) What is known about a creator's older videos, and the button that reads the next 50 (2 units of the
// player's key: the list, then the videos' lengths and views; never on a timer). atEnd: drawn under the last page.
function videosOlderLine(ch, atEnd) {
  const V = PantheonVideos, note = V.olderNote(ch, vids.data.keySet);
  if (atEnd && !note.can) return null;
  return el('p', { class: 'dim vid-older' }, (ch.count ? ch.count + ' video' + PantheonFormat.s(ch.count) + ' kept. ' : '') + note.text + ' ',
    note.can ? el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', disabled: vids.busy ? '' : null,
      onclick: () => videosPost('/api/videos/older', { id: ch.id }, r => r.done && !r.added ? 'That is every video on this channel.' : r.added + ' older video' + PantheonFormat.s(r.added) + ' read' + (r.done ? '; that is every video on this channel.' : '.')) }, 'Show older videos') : null);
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
    el('p', { class: 'dim' }, 'It costs nothing: a key gets 10,000 units a day, and Pantheon uses about one per channel per hour, plus one when new videos appear and once a day for their lengths and views (100 channels is about 2,700 a day). The key stays on this PC and is sent only to YouTube\'s data service. Using it, you agree to ', link('https://developers.google.com/youtube/terms/api-services-terms-of-service', 'YouTube\'s API Services Terms'), '.'),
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
    el('div', { class: 'dim' }, c.problem ? 'Last check failed: ' + c.problem + (c.backoffUntil ? ' (tries again ' + new Date(c.backoffUntil).toLocaleTimeString(PantheonFormat.locale(), { hour: '2-digit', minute: '2-digit' }) + ')' : '')
      : c.okAt ? c.count + PantheonFormat.word(c.count, ' video', ' videos') + ', read ' + PantheonVideos.age(c.okAt) + ' at ' + new Date(c.okAt).toLocaleTimeString(PantheonFormat.locale(), { hour: '2-digit', minute: '2-digit' }) : 'Not read yet.'),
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
        { what: 'Published or added', value: f.days ? 'last ' + f.days + PantheonFormat.word(f.days, ' day', ' days') : '' }, { what: 'Search', value: f.q }, { what: 'Not watched only', value: f.unwatched ? 'yes' : '' },
        { what: 'Showing', value: f.chip ? (V.CHIP_KINDS.find(c => c.id === f.chip) || { label: f.chip }).label : '' }]
      : [];
  const numbers = [{ what: 'Channels followed', value: String((d.channels || []).length) }, { what: 'Videos listed', value: String((d.videos || []).length) }, { what: 'Videos a page', value: String(videosPageSize()) }];
  if (tab === 'creators' && vids.creators) numbers.push({ what: 'Creators listed', value: String(V.filterCreators(V.creatorList(vids.creators.creators, d.creatorsOwn || [], d.creatorsHidden || []), cf).length) });
  const notes = [];
  if (vids.data) notes.push(d.keySet ? 'A YouTube key is saved, so followed channels are read hourly.' : 'No YouTube key yet: followed channels are not read; creators\' uploads still play.');
  if (d.damaged) notes.push('The saved video list could not be read and is kept aside.');
  if (vids.playing) notes.push(vids.watchOpen ? 'A video is open beside its "Up next" list.' : 'A video plays in the mini player.');
  return { title: 'Bragi (YouTube videos)', tab, open: vids.playing ? { kind: vids.watchOpen ? 'Playing' : 'Playing in the mini player', name: vids.playing.title || '' } : null, filters, numbers, notes };
});
