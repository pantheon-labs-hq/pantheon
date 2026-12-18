// Bragi, the Videos app (plan 58, idea 3 of 2026-12-17). Asked: "a YouTube 'app'. It'll have categories in multiple
// dimensions, such as builds, news, community, suggestions, videos from Digital Extremes, etc. Also, you can organize
// videos by type under a single content creator."
// The helper (Pantheon.Videos.psm1, /api/videos) keeps the channels the player follows, their latest videos and the
// player's tags; this page lists them, filters them (tag, creator, date, words), sorts one creator's videos by type,
// and plays a video in YouTube's own embedded player (/videoview, youtube-nocookie.com) inside this window. "Open on
// YouTube" opens the video in the browser. Thumbnails load from YouTube's picture server (i.ytimg.com) while shown.
// Pure rules: engine/videos.js. Uses the page's shared helpers from main.js (el, api, postJson, show, current).
'use strict';

const vids = { data: null, problem: '', message: '', busy: false, playing: null, creator: '', poll: 0,
  filter: { tag: '', creator: '', days: 0, q: '', unwatched: false } };

// The store the engine reads: the channels with their tags, and the player's records per video.
function videosStore() { const d = vids.data || {}; return { channels: d.channels || [], videos: d.mine || {} }; }

async function videosLoad() {
  try { vids.data = await api('/api/videos'); vids.problem = ''; }
  catch (e) { vids.problem = 'Could not read your video list from the helper. Try again in a moment.'; if (!vids.data) vids.data = false; }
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

async function videosPost(path, data, done) {
  if (vids.busy) return null;
  vids.busy = true; vids.message = '';
  let r = null;
  try {
    const answer = await fetch(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    r = await answer.json().catch(() => ({ ok: false, problem: 'HTTP ' + answer.status }));
    if (!r.ok) vids.message = r.problem || r.error || 'That did not work. Try again.';
    else if (done) vids.message = done;
  } catch (e) { vids.message = 'The helper did not answer. Try again.'; }
  vids.busy = false;
  await videosLoad();
  videosRedraw();
  return r;
}

function renderVideos() {
  if (vids.data === null) videosLoad().then(videosRedraw);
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
  if (vids.problem) parts.push(el('p', {}, el('strong', {}, vids.problem)));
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
function videosPlayerParts() {
  const p = vids.playing, V = PantheonVideos;
  if (!p) return [];
  // YouTube's player, untouched and with nothing over it (YouTube's rules for embedded players), at least 200 x 200 (videos.css).
  return [el('div', { class: 'vid-player-head' },
      el('strong', {}, p.title || 'Video'), p.creator ? el('span', { class: 'dim' }, ' · ' + p.creator) : null,
      el('span', { class: 'vid-player-actions' },
        el('a', { class: 'btn btn-quiet', href: V.watchUrl(p.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open on YouTube'),
        el('button', { class: 'btn btn-quiet', type: 'button', onclick: videosStop }, 'Close the player'))),
    el('div', { class: 'vid-frame' }, el('iframe', { src: '/videoview?v=' + encodeURIComponent(p.id), title: 'YouTube player: ' + (p.title || p.id),
      allow: 'fullscreen; picture-in-picture; encrypted-media', allowfullscreen: '' }))];
}

// ---------- The lists ----------
function videosBodyParts() {
  const d = vids.data;
  if (d === null) return [el('p', { class: 'dim', role: 'status' }, 'Reading your video list…')];
  if (!d) return [];
  return [subTabs('videos', [
    { id: 'all', label: 'All videos', draw: videosAllTab },
    { id: 'creators', label: 'Creators', draw: videosCreatorsTab },
    { id: 'follow', label: 'Follow and add', draw: videosFollowTab }
  ])];
}

function videosChecksLine() {
  const d = vids.data, parts = [];
  if (d.checks === 'off') parts.push('Hourly checks are off (Follow and add), so the lists are as last read.');
  else if (d.job && d.job.running) parts.push('Checking the channels now…');
  else if (d.nextAt) parts.push('Next check of the channels: ' + new Date(d.nextAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + '.');
  parts.push('Each channel shows only its latest 15 or so videos: that is all YouTube\'s channel lists give. Older videos can be added by their link.');
  return el('p', { class: 'dim' }, parts.join(' '));
}

function videosAllTab() {
  const V = PantheonVideos, d = vids.data, f = vids.filter, store = videosStore();
  const own = d.ownTags || [];
  const counts = V.tagCounts(d.videos, store);
  const tagBtn = (id, label) => el('button', { class: 'btn ' + (f.tag === id ? 'btn-secondary' : 'btn-quiet') + ' btn-tiny', type: 'button', 'aria-pressed': String(f.tag === id),
    onclick: () => { f.tag = f.tag === id ? '' : id; videosRedraw(); } }, label + (id && counts[id] ? ' (' + counts[id] + ')' : ''));
  const creators = (d.channels || []).filter(c => c.title).map(c => ({ id: c.id, title: c.title }));
  const sel = (label, value, options, set) => el('label', { class: 'vid-filter' }, label + ' ',
    el('select', { class: 'field field-small', onchange: e => { set(e.target.value); videosRedraw(); } },
      ...options.map(o => el('option', Object.assign({ value: o[0] }, String(value) === String(o[0]) ? { selected: '' } : {}), o[1]))));
  const q = el('input', { class: 'field field-small', type: 'search', placeholder: 'Words in the title or creator', 'aria-label': 'Find videos by words', value: f.q });
  q.addEventListener('input', () => { f.q = q.value; const list = document.getElementById('videosList'); if (list) list.replaceChildren(...videosListParts()); });
  const unw = el('input', { type: 'checkbox' }); unw.checked = f.unwatched;
  unw.addEventListener('change', () => { f.unwatched = unw.checked; videosRedraw(); });
  return [
    el('div', { class: 'chip-row', role: 'group', 'aria-label': 'Tag' }, tagBtn('', 'Every tag'), ...V.allTags(own).map(t => tagBtn(t.id, t.label))),
    el('div', { class: 'chip-row' },
      sel('Creator', f.creator, [['', 'Every creator']].concat(creators.map(c => [c.id, c.title])), v => { f.creator = v; }),
      sel('Published', f.days, [[0, 'Any time'], [1, 'Today'], [7, 'This week'], [30, 'This month']], v => { f.days = Number(v) || 0; }),
      q, el('label', {}, unw, ' Not watched yet')),
    el('div', { id: 'videosList' }, ...videosListParts()),
    videosChecksLine()];
}

function videosListParts() {
  const V = PantheonVideos, d = vids.data, store = videosStore();
  const list = V.filter(d.videos, store, Object.assign({ now: Date.now() }, vids.filter));
  if (!(d.videos || []).length) return [el('p', { class: 'dim' }, 'No videos yet. Pantheon reads the channels you follow within the hour; you can also add a video by its link on "Follow and add".')];
  if (!list.length) return [el('p', { class: 'dim' }, 'No video matches these filters.')];
  const shown = list.slice(0, 120);
  return [el('p', { class: 'dim' }, list.length + ' video' + (list.length === 1 ? '' : 's') + ', newest first. From YouTube.'),
    el('ul', { class: 'plain vid-list' }, ...shown.map(v => videosRow(v, d.ownTags || []))),
    list.length > shown.length ? el('p', { class: 'dim' }, '…and ' + (list.length - shown.length) + ' more. Narrow the filters to see them.') : null];
}

// One video: its picture (a button that plays it), title, creator, date, tags, and its actions.
function videosRow(v, own) {
  const V = PantheonVideos;
  const thumb = v.thumb ? el('img', { src: v.thumb, alt: '', width: '160', height: '90', loading: 'lazy', referrerpolicy: 'no-referrer' }) : el('span', { class: 'vid-noimg' }, 'YouTube');
  const tags = v.tags.map(t => el('span', { class: 'vid-tag' + (v.own.indexOf(t) >= 0 ? ' vid-tag-own' : ''), title: v.own.indexOf(t) >= 0 ? 'Your tag on this video' : 'The channel\'s tag' }, V.tagLabel(t, own)));
  const sugg = V.suggest(v.title, v.own, (((vids.data.mine || {})[v.id]) || {}).declined).map(s => el('span', { class: 'vid-sugg' },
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
  const V = PantheonVideos;
  const boxes = V.allTags(own).map(t => {
    const c = el('input', { type: 'checkbox', value: t.id }); c.checked = have.indexOf(t.id) >= 0;
    return el('label', { class: 'vid-tagpick' }, c, ' ' + t.label);
  });
  const extra = el('input', { class: 'field field-small', type: 'text', maxlength: '24', placeholder: 'A tag of your own', 'aria-label': 'A tag of your own' });
  const save = () => {
    const tags = boxes.map(b => b.querySelector('input')).filter(c => c.checked).map(c => c.value);
    if (extra.value.trim()) tags.push(extra.value);
    videosPost('/api/videos/tags', { kind, id, tags }, 'Tags saved.');
  };
  return el('details', { class: 'vid-tagbox' }, el('summary', {}, kind === 'channel' ? 'Tags for this channel' : 'Tags'),
    el('div', { class: 'vid-tagpicks' }, ...boxes), el('div', { class: 'chip-row' }, extra,
      el('button', { class: 'btn btn-tiny btn-secondary', type: 'button', onclick: save }, 'Save tags')),
    el('p', { class: 'dim' }, kind === 'channel' ? 'A channel\'s tags apply to all of its videos.' : 'Your tags say what kind of video this is; they sort it under its creator.'));
}

// ---------- One creator's videos by type ----------
function videosCreatorsTab() {
  const V = PantheonVideos, d = vids.data, own = d.ownTags || [];
  const named = (d.channels || []).map(c => ({ id: c.id, title: c.title || c.id }));
  if (!named.length) return [el('p', { class: 'dim' }, 'You follow no channels yet. Follow one on "Follow and add".')];
  if (!vids.creator || !named.some(c => c.id === vids.creator)) vids.creator = named[0].id;
  const pick = el('select', { class: 'field field-small', 'aria-label': 'Creator', onchange: e => { vids.creator = e.target.value; videosRedraw(); } },
    ...named.map(c => el('option', Object.assign({ value: c.id }, c.id === vids.creator ? { selected: '' } : {}), c.title)));
  const ch = (d.channels || []).find(c => c.id === vids.creator);
  const groups = V.byCreator(d.videos, videosStore(), vids.creator, own);
  const parts = [el('p', {}, 'Creator ', pick),
    el('div', { class: 'chip-row' }, ...(ch.tags || []).map(t => el('span', { class: 'vid-tag' }, V.tagLabel(t, own))),
      el('a', { class: 'btn btn-tiny btn-quiet', href: V.channelUrl(ch.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open the channel on YouTube')),
    videosTagEditor('channel', ch.id, ch.tags || [], own)];
  if (ch.problem) parts.push(el('p', {}, el('strong', {}, 'The last check of this channel failed: ' + ch.problem + '. Pantheon tries again later.')));
  if (!groups.length) parts.push(el('p', { class: 'dim' }, ch.checkedAt ? 'No videos read from this channel.' : 'Not read yet: Pantheon reads it within the hour.'));
  for (const g of groups) {
    parts.push(el('section', { class: 'section' }, el('h2', {}, g.label + ' (' + g.videos.length + ')'),
      g.tag === null ? el('p', { class: 'dim' }, 'Give these a type with their Tags, or take a suggestion from their titles.') : null,
      el('ul', { class: 'plain vid-list' }, ...g.videos.map(v => videosRow(v, own)))));
  }
  return parts;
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

// ---------- Following channels and adding videos ----------
function videosFollowTab() {
  const d = vids.data, own = d.ownTags || [];
  const link = el('input', { class: 'field', type: 'text', placeholder: 'A channel link (youtube.com/channel/UC...) or its id', 'aria-label': 'Channel link or id' });
  const follow = () => videosPost('/api/videos/follow', { link: link.value }, 'Followed. Pantheon reads its latest videos now.').then(r => { if (r && r.needId) vids.message += ' See "Where do I find a channel id?" below.'; videosRedraw(); });
  const vlink = el('input', { class: 'field', type: 'text', placeholder: 'A video link (youtube.com/watch?v=... or youtu.be/...)', 'aria-label': 'Video link' });
  const add = () => videosPost('/api/videos/add', { link: vlink.value }, 'Added to your list.');
  const rows = (d.channels || []).map(c => el('li', { class: 'vid-chan' },
    el('strong', {}, c.title || 'Not read yet'), c.starter ? el('span', { class: 'dim' }, ' · Digital Extremes\' own channel') : null,
    el('div', { class: 'dim' }, c.problem ? 'Last check failed: ' + c.problem + (c.backoffUntil ? ' (tries again ' + new Date(c.backoffUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ')' : '')
      : c.okAt ? c.count + (c.count === 1 ? ' video' : ' videos') + ', read ' + PantheonVideos.age(c.okAt) + ' at ' + new Date(c.okAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Not read yet.'),
    el('div', { class: 'vid-actions' }, videosTagEditor('channel', c.id, c.tags || [], own),
      el('button', { class: 'btn btn-tiny btn-quiet', type: 'button', onclick: () => videosPost('/api/videos/unfollow', { id: c.id }, 'No longer followed.') }, 'Stop following'))));
  return [
    el('section', { class: 'card section' }, el('h2', {}, 'Follow a channel'),
      el('div', { class: 'chip-row' }, link, el('button', { class: 'btn btn-secondary', type: 'button', onclick: follow }, 'Follow')),
      el('details', { class: 'diff' }, el('summary', {}, 'Where do I find a channel id?'),
        el('p', {}, 'Pantheon needs the channel\'s id, which starts with UC and is 24 letters and digits long. A link with an @name (youtube.com/@name) does not hold it, and Pantheon does not read YouTube\'s pages to find it (YouTube\'s terms do not allow that).'),
        el('ol', {}, el('li', {}, 'Open the channel on YouTube in your browser.'),
          el('li', {}, 'Under the channel\'s name, click the line about the channel ("more about this channel").'),
          el('li', {}, 'At the bottom of the box, click "Share channel", then "Copy channel ID".'),
          el('li', {}, 'Paste it here and click Follow.')),
        el('p', { class: 'dim' }, 'A link of the form youtube.com/channel/UC… works as it is.'))),
    el('section', { class: 'card section' }, el('h2', {}, 'Add one video'),
      el('p', { class: 'dim' }, 'For a video from a channel you don\'t follow, or one older than a channel\'s latest. Pantheon asks YouTube once for its title and creator.'),
      el('div', { class: 'chip-row' }, vlink, el('button', { class: 'btn btn-secondary', type: 'button', onclick: add }, 'Add'))),
    el('section', { class: 'section' }, el('h2', {}, 'Channels you follow (' + (d.channels || []).length + ')'),
      el('p', {}, videosChecksSwitch(), ' ', el('button', { class: 'btn btn-quiet', type: 'button', disabled: d.job && d.job.running ? '' : null, onclick: () => videosPost('/api/videos/check', {}, 'Checking the channels now.') }, 'Check now')),
      videosChecksLine(),
      el('ul', { class: 'plain' }, ...rows)),
    el('p', { class: 'dim' }, 'Pantheon reads each channel at most once an hour, one channel at a time, and keeps its list on this PC. It never downloads videos: they play in YouTube\'s own player, which YouTube may count and show ads in as on its site.')
  ];
}
