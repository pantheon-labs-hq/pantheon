// Pantheon engine: the Videos app (plan 58, idea 3 of 2026-12-17). Asked: "a YouTube 'app'. It'll have categories in
// multiple dimensions, such as builds, news, community, suggestions, videos from Digital Extremes, etc. Also, you can
// organize videos by type under a single content creator."
// Pure functions, no file or network access: reading a pasted YouTube link, the player's tags, tag suggestions from a
// video's title words, the filters (tag, creator, date, words), one creator's videos sorted by type, the list of
// creators to browse (app/data/creators.json) with their uploads playlists, and the lists' pages (2026-12-18: the
// owner asked for "a full list of videos, max of 25 videos per page (configurable)").
// (2026-12-18, the owner: "The video page should be laid out like youtube's layout") How a card says a video's length,
// views and age the way YouTube's own pages do, what kind it is (a video, a Short, live), the chips over the grid, the
// creator page's sorting, the "up next" list, and where the mini player sits (its place kept between visits).
// Sends nothing anywhere; the helper (Pantheon.Videos.psm1) keeps the lists and plays nothing itself.
'use strict';

(function (global) {
  // The tags every player starts with. A player may add their own (a short word: letters, digits, '-').
  const TAGS = [
    { id: 'builds', label: 'Builds' },
    { id: 'guides', label: 'Guides' },
    { id: 'news', label: 'News' },
    { id: 'community', label: 'Community' },
    { id: 'suggestions', label: 'Suggestions' },
    { id: 'de', label: 'Digital Extremes' }
  ];
  const MAX_TAGS = 12;          // on one channel or one video
  const MAX_OWN_TAGS = 40;      // the player's own tags in all

  // Words in a title that suggest a tag. Each rule: the tag and a pattern; the word that matched is shown with the
  // suggestion ("the title says 'patch notes'"), and the player accepts or ignores it. Nothing is tagged by itself.
  const SUGGEST = [
    { tag: 'builds', re: /\b(builds?|loadouts?|setups?|steel path ready|best (?:mods|arcanes)|forma)\b/i },
    { tag: 'guides', re: /\b(guides?|how to|tutorial|beginners?|explained|tips|walkthrough|farm(?:ing)?|where to (?:get|find))\b/i },
    { tag: 'news', re: /\b(patch notes|hotfix|update|devstream|prime access|reveal(?:ed)?|announce(?:d|ment)?|news|tennolive|trailer)\b/i },
    { tag: 'community', re: /\b(tennocon|community|fan ?art|cosplay|contest|spotlight|fashion ?frame|giveaway|podcast|q ?& ?a)\b/i },
    { tag: 'suggestions', re: /\b(suggestions?|ideas?|wish ?list|feedback|concept|should de|de please|rework (?:idea|concept))\b/i }
  ];

  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
  const tagId = s => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, '-');
  const okTag = s => /^[a-z0-9][a-z0-9-]{0,23}$/.test(s);

  // A pasted link or id, read: { kind: 'video', id } | { kind: 'channel', id } | { kind: 'handle', handle } |
  // { kind: 'user', name } | { kind: 'custom', name } | null. Only youtube.com, youtu.be and youtube-nocookie.com
  // links are read; anything else is null.
  function parseLink(text) {
    let s = String(text == null ? '' : text).trim();
    if (!s) return null;
    if (VIDEO_ID.test(s) && !/^@/.test(s)) return { kind: 'video', id: s, bare: true };
    if (CHANNEL_ID.test(s)) return { kind: 'channel', id: s };
    if (/^@[A-Za-z0-9._-]{3,30}$/.test(s)) return { kind: 'handle', handle: s.slice(1) };
    if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    const parts = u.pathname.split('/').filter(Boolean), first = (parts[0] || '').toLowerCase();
    if (host === 'youtu.be') return parts[0] && VIDEO_ID.test(parts[0]) ? { kind: 'video', id: parts[0] } : null;
    if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
    const v = u.searchParams.get('v');
    if (first === 'watch' && v && VIDEO_ID.test(v)) return { kind: 'video', id: v };
    if (['shorts', 'live', 'embed', 'v'].indexOf(first) >= 0 && parts[1] && parts[1] !== 'videoseries' && VIDEO_ID.test(parts[1])) return { kind: 'video', id: parts[1] };
    // (BH3-069) A channel's uploads playlist (UU...) is that channel (UC...), as the helper reads it.
    const list = u.searchParams.get('list');
    if ((first === 'playlist' || first === 'embed') && list && /^UU[A-Za-z0-9_-]{22}$/.test(list)) return { kind: 'channel', id: 'UC' + list.slice(2) };
    const ch = u.searchParams.get('channel_id');
    if (first === 'feeds' && ch && CHANNEL_ID.test(ch)) return { kind: 'channel', id: ch };
    if (first === 'channel' && parts[1] && CHANNEL_ID.test(parts[1])) return { kind: 'channel', id: parts[1] };
    if (parts[0] && /^@[A-Za-z0-9._-]{3,30}$/.test(decodeURIComponent(parts[0]))) return { kind: 'handle', handle: decodeURIComponent(parts[0]).slice(1) };
    if (first === 'user' && parts[1] && /^[A-Za-z0-9._-]{1,60}$/.test(parts[1])) return { kind: 'user', name: parts[1] };
    if (first === 'c' && parts[1]) return { kind: 'custom', name: decodeURIComponent(parts[1]) };
    return null;
  }

  // The addresses a video is watched at: YouTube's own embedded player (privacy-enhanced; it never starts by itself:
  // the player presses play) and its page on YouTube.
  function embedUrl(id) { return VIDEO_ID.test(id) ? 'https://www.youtube-nocookie.com/embed/' + id + '?rel=0&autoplay=0' : null; }
  function watchUrl(id) { return VIDEO_ID.test(id) ? 'https://www.youtube.com/watch?v=' + id : null; }
  function channelUrl(id) { return CHANNEL_ID.test(id) ? 'https://www.youtube.com/channel/' + id : null; }

  // A tag list cleaned: ids only, each once, at most `most` (MAX_TAGS, the most on one channel or video).
  function cleanTags(list, most) {
    const out = [], max = most || MAX_TAGS;
    for (const t of Array.isArray(list) ? list : []) { const id = tagId(t); if (okTag(id) && out.indexOf(id) < 0) out.push(id); if (out.length >= max) break; }
    return out;
  }

  // Every tag to offer: the starting ones, then the player's own (in the order they made them).
  function allTags(own) {
    const out = TAGS.slice();
    for (const t of cleanTags(own, MAX_OWN_TAGS)) if (!out.some(x => x.id === t)) out.push({ id: t, label: t.charAt(0).toUpperCase() + t.slice(1).replace(/-/g, ' '), own: true });
    return out;
  }
  // (BH3-064) What the player typed as tags of their own: commas separate tags; each is made a tag id (lower case,
  // spaces to '-'). { tags, refused }: refused holds what cannot be a tag (letters, digits and '-' only, 24 at most).
  function ownTagsFrom(text) {
    const tags = [], refused = [];
    for (const part of String(text == null ? '' : text).split(',')) {
      const raw = part.trim();
      if (!raw) continue;
      const id = tagId(raw);
      if (okTag(id)) { if (tags.indexOf(id) < 0) tags.push(id); } else refused.push(raw);
    }
    return { tags, refused };
  }
  function tagLabel(id, own) { const t = allTags(own).find(x => x.id === id); return t ? t.label : id; }

  // Tags a title suggests, each once, with the word that matched: [{ tag, word }]. Tags the video already has are left
  // out, and so are ones the player turned down for it.
  function suggest(title, have, declined) {
    const out = [], skip = cleanTags(have).concat(cleanTags(declined));
    for (const r of SUGGEST) {
      if (skip.indexOf(r.tag) >= 0) continue;
      const m = String(title || '').match(r.re);
      if (m) out.push({ tag: r.tag, word: m[1].toLowerCase() });
    }
    return out;
  }

  // One video with its tags in both dimensions: its own (the type the player gave it) and its channel's.
  // store: { channels: [{ id, title, tags }], videos: { <id>: { tags, declined, watched } } }.
  function withTags(video, store) {
    const ch = (store.channels || []).find(c => c.id === video.channelId);
    const mine = (store.videos || {})[video.id] || {};
    const own = cleanTags(mine.tags), chTags = cleanTags(ch && ch.tags);
    const tags = own.slice();
    for (const t of chTags) if (tags.indexOf(t) < 0) tags.push(t);
    return Object.assign({}, video, { own, channelTags: chTags, tags, watched: mine.watched === true, creator: (ch && ch.title) || video.author || '' });
  }

  // The videos that pass the filters, newest first. f: { tag, creator (a channel id), days (published within), q
  // (words in the title or the creator's name), unwatched, chip (one of CHIP_KINDS' ids, 2026-12-18) }.
  function filter(videos, store, f) {
    f = f || {};
    const now = Number(f.now) || Date.now(), words = String(f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return (videos || []).map(v => withTags(v, store)).filter(v => {
      if (f.tag && v.tags.indexOf(f.tag) < 0) return false;
      if (f.creator && v.channelId !== f.creator) return false;
      if (f.days && !(Number(v.publishedAt) >= now - f.days * 86400000)) return false;
      if (f.unwatched && v.watched) return false;
      if (f.chip && !chipKeeps(f.chip, v, now)) return false;
      const hay = (String(v.title || '') + ' ' + v.creator).toLowerCase();
      return words.every(w => hay.indexOf(w) >= 0);
    }).sort((a, b) => (Number(b.publishedAt) || 0) - (Number(a.publishedAt) || 0));
  }

  // How many videos carry each tag (for the counts beside the tag buttons).
  function tagCounts(videos, store) {
    const n = {};
    for (const v of (videos || []).map(x => withTags(x, store))) for (const t of v.tags) n[t] = (n[t] || 0) + 1;
    return n;
  }

  // One creator's videos sorted by type: a group per tag the player gave the videos (in the tag list's order), then
  // "Not sorted yet" with each video's suggestions. A video with two types sits in both groups.
  function byCreator(videos, store, channelId, own) {
    const mine = (videos || []).filter(v => v.channelId === channelId).map(v => withTags(v, store))
      .sort((a, b) => (Number(b.publishedAt) || 0) - (Number(a.publishedAt) || 0));
    const groups = [];
    for (const t of allTags(own)) {
      const list = mine.filter(v => v.own.indexOf(t.id) >= 0);
      if (list.length) groups.push({ tag: t.id, label: t.label, videos: list });
    }
    for (const t of new Set([].concat(...mine.map(v => v.own)))) if (!groups.some(g => g.tag === t)) groups.push({ tag: t, label: tagLabel(t, own), videos: mine.filter(v => v.own.indexOf(t) >= 0) });
    const unsorted = mine.filter(v => !v.own.length).map(v => Object.assign(v, { suggestions: suggest(v.title, v.own, ((store.videos || {})[v.id] || {}).declined) }));
    if (unsorted.length) groups.push({ tag: null, label: 'Not sorted yet', videos: unsorted });
    return groups;
  }

  // "3 days ago", "today", or the date, for a list.
  function age(ms, now) {
    if (!ms) return '';
    const d = Math.floor(((Number(now) || Date.now()) - ms) / 86400000);
    if (d <= 0) return 'today';
    if (d === 1) return 'yesterday';
    if (d < 30) return d + ' days ago';
    return new Date(ms).toLocaleDateString();
  }

  // ---------- The creators to browse (app/data/creators.json, asked: "Yes, use the 22") ----------
  // Their own small set of tags (what a creator mostly makes), apart from the player's video tags above.
  const CREATOR_TAGS = [
    { id: 'builds', label: 'Builds' },
    { id: 'guides', label: 'Guides' },
    { id: 'news', label: 'News' },
    { id: 'farming', label: 'Farming' },
    { id: 'fun', label: 'Fun' },
    { id: 'endgame', label: 'Endgame' },
    { id: 'official', label: 'Official' }
  ];
  const creatorTagLabel = id => (CREATOR_TAGS.find(t => t.id === id) || { label: id }).label;

  // A channel's uploads playlist: its id with the leading UC changed to UU (YouTube's rule). '' for anything else.
  function uploadsPlaylist(channelId) {
    const id = String(channelId == null ? '' : channelId);
    return CHANNEL_ID.test(id) ? 'UU' + id.slice(2) : '';
  }
  // YouTube's embedded player for a whole playlist (privacy-enhanced; never starts by itself). '' for a bad id.
  function playlistEmbedUrl(listId) {
    return /^UU[A-Za-z0-9_-]{22}$/.test(String(listId || '')) ? 'https://www.youtube-nocookie.com/embed/videoseries?list=' + listId + '&rel=0&autoplay=0' : '';
  }

  // The shipped list joined with the player's own creators (the shipped ones first; the player's own marked own: true),
  // each with hidden: true/false. A shipped creator the player also added (saved before the helper refused that,
  // BH3-010) is listed once, as shipped, with alsoOwn: true so the player's copy can still be removed. Bad entries (no
  // valid channel id) are left out.
  function creatorList(shipped, own, hidden) {
    const hide = new Set((hidden || []).map(String)), seen = new Set(), out = [];
    const add = (c, isOwn) => {
      if (!c || !CHANNEL_ID.test(String(c.id))) return;
      if (seen.has(c.id)) { if (isOwn) { const was = out.find(x => x.id === c.id); if (was && !was.own) was.alsoOwn = true; } return; }
      seen.add(c.id);
      out.push({ id: c.id, name: String(c.name || c.id), about: String(c.about || ''), tags: (c.tags || []).filter(t => CREATOR_TAGS.some(x => x.id === t)),
        creatorProgram: c.creatorProgram === true, official: c.official === true, own: isOwn, hidden: hide.has(c.id) });
    };
    (shipped || []).forEach(c => add(c, false));
    (own || []).forEach(c => add(c, true));
    return out;
  }
  // The creators shown for a filter: { tag, q (words in the name or description), program (only Creator Program),
  // hidden (show the hidden ones instead) }. The official channel first, then by name.
  function filterCreators(list, f) {
    f = f || {};
    const words = String(f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return (list || []).filter(c => (f.hidden ? c.hidden : !c.hidden)
        && (!f.tag || (f.tag === 'own' ? c.own : c.tags.indexOf(f.tag) >= 0))
        && (!f.program || c.creatorProgram)
        && words.every(w => (c.name + ' ' + c.about).toLowerCase().indexOf(w) >= 0))
      .sort((a, b) => (b.official - a.official) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }
  // (BH3-028) A filter left on something no longer offered is put back: the creators' tag (no shown creator has it, or
  // "own" with none of the player's own shown) and "Hidden" with none hidden; the videos' creator when no longer
  // followed. Returns a corrected copy.
  function settleCreatorFilter(list, f) {
    const g = Object.assign({}, f || {}), shown = (list || []).filter(c => !c.hidden);
    if (g.hidden && !(list || []).some(c => c.hidden)) g.hidden = false;
    if (g.tag === 'own' ? !shown.some(c => c.own) : g.tag && !shown.some(c => c.tags.indexOf(g.tag) >= 0)) g.tag = '';
    return g;
  }
  function settleVideoFilter(channels, f) {
    const g = Object.assign({}, f || {});
    if (g.creator && !(channels || []).some(c => c.id === g.creator && c.title)) g.creator = '';
    return g;
  }
  // (BH3-029) When the next check is: '' for none, 'within a few minutes' when it is due (or past), else null (the
  // page prints the time).
  function nextCheckSoon(nextAt, now) {
    if (!nextAt) return '';
    return Number(nextAt) - (Number(now) || Date.now()) < 3 * 60000 ? 'within a few minutes' : null;
  }

  // How many shown (not hidden) creators carry each tag, for the filter's labels.
  function creatorTagCounts(list) {
    const n = {};
    (list || []).forEach(c => { if (!c.hidden) c.tags.forEach(t => { n[t] = (n[t] || 0) + 1; }); });
    return n;
  }

  // ---------- Pages of a list (2026-12-18) ----------
  // The page sizes offered (the player's setting videosPageSize); 25 when none or another number is given.
  const PAGE_SIZES = [10, 25, 50, 100];
  const DEFAULT_PAGE_SIZE = 25;
  function pageSize(v) { const n = Number(v); return PAGE_SIZES.indexOf(n) >= 0 ? n : DEFAULT_PAGE_SIZE; }
  // One page of a list: { items, page (1-based, put back inside 1..pages), pages (at least 1), total, from, to (the
  // 1-based numbers of the first and last item shown; 0 and 0 for an empty list) }.
  function pageOf(list, page, size) {
    const all = Array.isArray(list) ? list : [], n = pageSize(size), total = all.length, pages = Math.max(1, Math.ceil(total / n));
    let p = Math.floor(Number(page)) || 1;
    p = Math.min(Math.max(p, 1), pages);
    const start = (p - 1) * n, items = all.slice(start, start + n);
    return { items, page: p, pages, total, from: items.length ? start + 1 : 0, to: start + items.length };
  }
  // The page numbers a pager shows: the first, the last, and two each side of the current one; null where numbers are
  // left out ("..."), but a gap of one number shows that number. [1] for a single page.
  function pageNumbers(page, pages) {
    const last = Math.max(1, Math.floor(Number(pages)) || 1), p = Math.min(Math.max(Math.floor(Number(page)) || 1, 1), last), out = [];
    const shown = i => i === 1 || i === last || Math.abs(i - p) <= 2 || (Math.abs(i - p) === 3 && (i === 2 || i === last - 1));
    for (let i = 1; i <= last; i++) {
      if (shown(i)) out.push(i);
      else if (out[out.length - 1] !== null) out.push(null);
    }
    return out;
  }
  // One creator's videos, newest first, with their tags (the creator's page).
  function creatorVideos(videos, store, channelId) {
    return channelId ? filter(videos, store, { creator: channelId }) : [];
  }
  // What the creator's page says about older videos, from the helper's channel line: { can (a "Show older videos"
  // button is offered), text }. older: 'more' (YouTube has older ones not read yet), 'none' (every upload is read),
  // 'full' (the most kept, 500), '' (not known: the channel is not read yet).
  function olderNote(ch, keySet) {
    const c = ch || {}, n = Number(c.count) || 0;
    if (!keySet) return { can: false, text: 'Older videos are not available: Pantheon lists a channel\'s videos only with your YouTube key. "Watch uploads" plays all of them in YouTube\'s player.' };
    if (!c.okAt) return { can: false, text: 'Not read yet, so older videos are not available yet.' };
    if (c.older === 'none') return { can: false, text: 'These are all of this channel\'s ' + n + ' public video' + (n === 1 ? '' : 's') + '.' };
    if (c.older === 'full') return { can: false, text: 'Pantheon keeps at most 500 videos a channel, so older videos are not available here. "Watch uploads" plays all of them in YouTube\'s player.' };
    if (c.older === 'more') return { can: true, text: 'YouTube has older videos from this channel. "Show older videos" reads the next 50 (2 of your key\'s 10,000 daily units: the list, then their lengths and views). Older videos read are kept 30 days.' };
    return { can: false, text: 'Older videos are not available yet: Pantheon reads where they start at the next check.' };
  }

  // ---------- YouTube's way of saying things (2026-12-18) ----------
  // A length: 0:45, 12:34, 1:02:03. '' when not known.
  function durationText(seconds) {
    const s = Math.floor(Number(seconds));
    if (!(s > 0)) return '';
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60, two = n => String(n).padStart(2, '0');
    return h ? h + ':' + two(m) + ':' + two(r) : m + ':' + two(r);
  }
  // A count as YouTube rounds it (down, never up): 999, 1.2K, 12K, 123K, 1.2M, 12M, 1.2B.
  function compactCount(n) {
    const v = Math.floor(Number(n));
    if (!(v >= 0)) return '';
    const cut = (x, unit) => { const t = x < 10 ? Math.floor(x * 10) / 10 : Math.floor(x); return String(t) + unit; };
    if (v < 1000) return String(v);
    if (v < 1e6) return cut(v / 1e3, 'K');
    if (v < 1e9) return cut(v / 1e6, 'M');
    return cut(v / 1e9, 'B');
  }
  // "No views", "1 view", "1.2K views"; '' when YouTube did not say (hidden or not read).
  function viewsText(n) {
    const v = Math.floor(Number(n));
    if (!(v >= 0) || n === null || n === '') return '';
    return v === 0 ? 'No views' : v === 1 ? '1 view' : compactCount(v) + ' views';
  }
  // "1 subscriber", "123K subscribers"; '' when hidden.
  function subscribersText(n) {
    const v = Math.floor(Number(n));
    if (!(v >= 0) || n === null || n === '') return '';
    return v === 1 ? '1 subscriber' : compactCount(v) + ' subscribers';
  }
  // How long ago, as YouTube says it: "5 seconds ago", "1 minute ago", "3 hours ago", "6 days ago", "2 weeks ago",
  // "4 months ago", "1 year ago". '' for no date; a date in the future (a clock off) is "just now".
  function agoText(ms, now) {
    const t = Number(ms);
    if (!(t > 0)) return '';
    const s = Math.floor(((Number(now) || Date.now()) - t) / 1000);
    const say = (n, unit) => n + ' ' + unit + (n === 1 ? '' : 's') + ' ago';
    if (s < 1) return 'just now';
    if (s < 60) return say(s, 'second');
    if (s < 3600) return say(Math.floor(s / 60), 'minute');
    if (s < 86400) return say(Math.floor(s / 3600), 'hour');
    const d = Math.floor(s / 86400);
    if (d < 7) return say(d, 'day');
    if (d < 30) return say(Math.floor(d / 7), 'week');
    if (d < 365) return say(Math.max(1, Math.floor(d / 30)), 'month');
    return say(Math.floor(d / 365), 'year');
  }
  // What a video is: 'live' (streaming now), 'upcoming' (a stream or a premiere not started), 'stream' (a past
  // stream), 'short' or 'video'. YouTube's data service has no mark for Shorts: a video of a minute or less is one,
  // and one of up to three minutes that says #shorts in its title or description.
  function isShort(v) {
    const s = Number(v && v.seconds);
    if (!(s > 0)) return false;
    return s <= 60 || (s <= 180 && /#shorts?\b/i.test(String(v.title || '') + ' ' + String(v.description || '')));
  }
  function videoKind(v) {
    const live = String((v && v.live) || '');
    if (live === 'live') return 'live';
    if (live === 'upcoming' || live === 'premiere') return 'upcoming';
    if (live === 'stream') return 'stream';
    return isShort(v) ? 'short' : 'video';
  }
  // The badge on a thumbnail's corner: { text, kind } ('live' red, 'upcoming', 'time'), or null.
  function badge(v) {
    const live = String((v && v.live) || '');
    if (live === 'live') return { text: 'LIVE', kind: 'live' };
    if (live === 'premiere') return { text: 'Premiere', kind: 'upcoming' };
    if (live === 'upcoming') return { text: 'Upcoming', kind: 'upcoming' };
    const d = durationText(v && v.seconds);
    return d ? { text: d, kind: 'time' } : null;
  }
  // The line under a card's creator: "1.2K views · 3 days ago", "Streamed 2 weeks ago", "Live now", "Scheduled for
  // <date>", "Added 2 days ago" (a video added by its link).
  function metaText(v, now) {
    const live = String((v && v.live) || ''), ago = agoText(v && v.publishedAt, now), views = viewsText(v && v.views);
    if (live === 'live') return 'Live now';
    if ((live === 'upcoming' || live === 'premiere') && Number(v.startsAt) > 0) return (live === 'premiere' ? 'Premieres ' : 'Scheduled for ') + new Date(Number(v.startsAt)).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    if (live === 'upcoming' || live === 'premiere') return 'Waiting to start';
    const when = v && v.added ? (ago ? 'Added ' + ago : '') : live === 'stream' ? (ago ? 'Streamed ' + ago : '') : ago;
    return [views, when].filter(Boolean).join(' \u00b7 ');
  }

  // ---------- The chips over the grid, the creator page's sorting, "up next" (2026-12-18) ----------
  const WATCH_LATER = 'watch-later';   // a tag of the player's own, so "Watch later" needs nothing new kept
  const CHIP_KINDS = [
    { id: 'recent', label: 'Recently uploaded' },
    { id: 'videos', label: 'Videos' },
    { id: 'shorts', label: 'Shorts' },
    { id: 'live', label: 'Live' },
    { id: 'unwatched', label: 'Not watched' },
    { id: 'later', label: 'Watch later' }
  ];
  function chipKeeps(chip, v, now) {
    const k = videoKind(v);
    switch (chip) {
      case 'recent': return Number(v.publishedAt) >= (Number(now) || Date.now()) - 7 * 86400000;
      case 'videos': return k === 'video';
      case 'shorts': return k === 'short';
      case 'live': return k === 'live' || k === 'upcoming' || k === 'stream';
      case 'unwatched': return !v.watched;
      case 'later': return (v.own || []).indexOf(WATCH_LATER) >= 0;
      default: return true;
    }
  }
  // The chips offered over the grid: All, then each kind that some video has (Recently uploaded, Videos, Shorts, Live,
  // Not watched, Watch later), then a chip per followed creator with a name. [{ id, label, creator? }]; a creator's
  // chip id is 'ch:<channel id>'.
  function chips(videos, store, channels, now) {
    const list = (videos || []).map(v => withTags(v, store)), out = [{ id: '', label: 'All' }];
    for (const c of CHIP_KINDS) if (list.some(v => chipKeeps(c.id, v, now))) out.push({ id: c.id, label: c.label });
    for (const ch of channels || []) if (ch && ch.title && list.some(v => v.channelId === ch.id)) out.push({ id: 'ch:' + ch.id, label: ch.title, creator: ch.id });
    return out;
  }
  // The order of a creator's videos: 'latest' (newest first), 'popular' (most views first; videos whose views are not
  // known last, newest first among them) or 'oldest'. A sorted copy.
  function sortVideos(list, how) {
    const when = v => Number(v.publishedAt) || 0, views = v => (Number(v.views) >= 0 ? Number(v.views) : -1);
    const out = (list || []).slice();
    if (how === 'oldest') return out.sort((a, b) => when(a) - when(b));
    if (how === 'popular') return out.sort((a, b) => (views(b) - views(a)) || (when(b) - when(a)));
    return out.sort((a, b) => when(b) - when(a));
  }
  // The grid and the Shorts shelf of the list's first page: { videos, shorts }.
  function homeSplit(list) {
    const videos = [], shorts = [];
    for (const v of list || []) (isShort(v) ? shorts : videos).push(v);
    return { videos, shorts };
  }
  // What plays next beside the player: the videos after this one in the list shown, then those before it, without
  // it; at most n (12).
  function upNext(list, id, n) {
    const all = list || [], at = all.findIndex(v => v.id === id), most = n || 12;
    const order = at < 0 ? all : all.slice(at + 1).concat(all.slice(0, at));
    return order.filter(v => v.id !== id).slice(0, most);
  }

  // ---------- The mini player's place (2026-12-18, the owner: "a 'mini player' so you can minimize the full window
  // and just have the little video player") ----------
  // Its player is 400 x 225 (16:9) with a bar of 36 above it, kept inside the area it floats over (the page, or the
  // desktop above the taskbar); never under 200 x 200 (YouTube's rule for its embedded player).
  const MINI = { width: 400, height: 225, bar: 36, margin: 16, step: 16, min: 200 };
  function miniSize(areaWidth) {
    const room = Math.floor(Number(areaWidth) || 0) - 2 * MINI.margin;
    const w = Math.max(MINI.min, Math.min(MINI.width, room));
    return { width: w, height: Math.max(MINI.min, Math.round(w * 9 / 16)), bar: MINI.bar };
  }
  // Its place: saved as the distance from the area's right (dx) and bottom (dy) edges, so it stays in its corner
  // when the window changes size; put back inside the area. area: { left, top, width, height }. Returns { left, top,
  // dx, dy } (left and top on the screen).
  function miniPlace(saved, area, size) {
    const a = area || { left: 0, top: 0, width: 0, height: 0 }, s = size || miniSize(a.width);
    const boxW = s.width, boxH = s.height + s.bar;
    const maxDx = Math.max(0, a.width - boxW), maxDy = Math.max(0, a.height - boxH);
    const num = (x, d) => (x != null && x !== '' && Number.isFinite(Number(x)) ? Number(x) : d);
    const dx = Math.min(Math.max(Math.round(num(saved && saved.dx, MINI.margin)), 0), maxDx);
    const dy = Math.min(Math.max(Math.round(num(saved && saved.dy, MINI.margin)), 0), maxDy);
    return { left: a.left + a.width - boxW - dx, top: a.top + a.height - boxH - dy, dx, dy };
  }
  // Moved by the keyboard: the arrow keys move it MINI.step pixels; null for other keys.
  function miniStep(pos, key) {
    const p = { dx: Number(pos && pos.dx) || 0, dy: Number(pos && pos.dy) || 0 }, s = MINI.step;
    if (key === 'ArrowLeft') return { dx: p.dx + s, dy: p.dy };
    if (key === 'ArrowRight') return { dx: p.dx - s, dy: p.dy };
    if (key === 'ArrowUp') return { dx: p.dx, dy: p.dy + s };
    if (key === 'ArrowDown') return { dx: p.dx, dy: p.dy - s };
    return null;
  }
  // The kept place, read back (localStorage): { dx, dy } or null for anything else.
  function miniParse(text) {
    try { const j = JSON.parse(String(text || '')); return j && Number.isFinite(j.dx) && Number.isFinite(j.dy) ? { dx: Math.round(j.dx), dy: Math.round(j.dy) } : null; } catch (e) { return null; }
  }
  // A channel's banner at 1280 wide from YouTube's picture server, else ''.
  function bannerUrl(url) {
    const u = iconUrl(url);
    return u ? (u.indexOf('=') >= 0 ? u : u + '=w1280') : '';
  }

  // ---------- Pictures ----------
  // A video's thumbnail on YouTube's own picture server, made from its id (so only that server is ever asked).
  // size 'hq' (2026-12-18, the cards of the grid): the 480 x 360 one, sharp on a card; its black bands fall outside
  // the card's 16:9 box. Else the 320 x 180 one.
  function thumbUrl(videoId, size) { return VIDEO_ID.test(String(videoId || '')) ? 'https://i.ytimg.com/vi/' + videoId + (size === 'hq' ? '/hqdefault.jpg' : '/mqdefault.jpg') : ''; }
  // A channel picture's address if it is on YouTube's channel picture server, else ''.
  function iconUrl(url) { return /^https:\/\/yt3\.(ggpht|googleusercontent)\.com\/[A-Za-z0-9._~\/=+-]{1,300}$/.test(String(url || '')) ? String(url) : ''; }
  // The initials drawn when there is no channel picture: the first letters of the first two words (or the first two
  // letters of one word), upper case; '?' for nothing.
  // (BH3-030) Words are split on spaces only ("Made-up Builds" is two words), and letters are taken whole (Array.from),
  // so stylised Unicode letters outside the basic plane are not cut in half.
  function initials(name) {
    const words = String(name || '').trim().split(/\s+/).map(w => Array.from(w).filter(ch => /[\p{L}\p{N}]/u.test(ch))).filter(w => w.length);
    if (!words.length) return '?';
    let t;
    if (words.length > 1) t = words[0][0] + words[1][0];
    else {
      const w = words[0], up = w.findIndex((ch, i) => i > 0 && /\p{Lu}/u.test(ch) && /\p{Ll}/u.test(w[i - 1]));
      t = up > 0 ? w[0] + w[up] : w.slice(0, 2).join('');
    }
    return t.toUpperCase();
  }

  global.PantheonVideos = { TAGS, SUGGEST, MAX_TAGS, MAX_OWN_TAGS, ownTagsFrom, parseLink, embedUrl, watchUrl, channelUrl, cleanTags, allTags, tagLabel, suggest, withTags, filter, tagCounts, byCreator, age,
    thumbUrl, iconUrl, initials, CREATOR_TAGS, creatorTagLabel, uploadsPlaylist, playlistEmbedUrl, creatorList, filterCreators, creatorTagCounts, settleCreatorFilter, settleVideoFilter, nextCheckSoon,
    PAGE_SIZES, DEFAULT_PAGE_SIZE, pageSize, pageOf, pageNumbers, creatorVideos, olderNote,
    durationText, compactCount, viewsText, subscribersText, agoText, isShort, videoKind, badge, metaText, WATCH_LATER, CHIP_KINDS, chipKeeps, chips, sortVideos, homeSplit, upNext,
    MINI, miniSize, miniPlace, miniStep, miniParse, bannerUrl };
})(typeof window !== 'undefined' ? window : globalThis);
