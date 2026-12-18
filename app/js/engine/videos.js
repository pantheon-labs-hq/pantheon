// Pantheon engine: the Videos app (plan 58, idea 3 of 2026-12-17). Asked: "a YouTube 'app'. It'll have categories in
// multiple dimensions, such as builds, news, community, suggestions, videos from Digital Extremes, etc. Also, you can
// organize videos by type under a single content creator."
// Pure functions, no file or network access: reading a pasted YouTube link, the player's tags, tag suggestions from a
// video's title words, the filters (tag, creator, date, words) and one creator's videos sorted by type.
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
    if (VIDEO_ID.test(s) && !/^@/.test(s)) return { kind: 'video', id: s };
    if (CHANNEL_ID.test(s)) return { kind: 'channel', id: s };
    if (/^@[A-Za-z0-9._-]{3,30}$/.test(s)) return { kind: 'handle', handle: s.slice(1) };
    if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
    const parts = u.pathname.split('/').filter(Boolean);
    if (host === 'youtu.be') return parts[0] && VIDEO_ID.test(parts[0]) ? { kind: 'video', id: parts[0] } : null;
    if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null;
    const v = u.searchParams.get('v');
    if (parts[0] === 'watch' && v && VIDEO_ID.test(v)) return { kind: 'video', id: v };
    if (['shorts', 'live', 'embed', 'v'].indexOf(parts[0]) >= 0 && parts[1] && VIDEO_ID.test(parts[1])) return { kind: 'video', id: parts[1] };
    const ch = u.searchParams.get('channel_id');
    if (parts[0] === 'feeds' && ch && CHANNEL_ID.test(ch)) return { kind: 'channel', id: ch };
    if (parts[0] === 'channel' && parts[1] && CHANNEL_ID.test(parts[1])) return { kind: 'channel', id: parts[1] };
    if (parts[0] && /^@[A-Za-z0-9._-]{3,30}$/.test(decodeURIComponent(parts[0]))) return { kind: 'handle', handle: decodeURIComponent(parts[0]).slice(1) };
    if (parts[0] === 'user' && parts[1] && /^[A-Za-z0-9._-]{1,60}$/.test(parts[1])) return { kind: 'user', name: parts[1] };
    if (parts[0] === 'c' && parts[1]) return { kind: 'custom', name: decodeURIComponent(parts[1]) };
    return null;
  }

  // The addresses a video is watched at: YouTube's own embedded player (privacy-enhanced; it never starts by itself:
  // the player presses play) and its page on YouTube.
  function embedUrl(id) { return VIDEO_ID.test(id) ? 'https://www.youtube-nocookie.com/embed/' + id + '?rel=0&autoplay=0' : null; }
  function watchUrl(id) { return VIDEO_ID.test(id) ? 'https://www.youtube.com/watch?v=' + id : null; }
  function channelUrl(id) { return CHANNEL_ID.test(id) ? 'https://www.youtube.com/channel/' + id : null; }

  // A tag list cleaned: ids only, each once, at most MAX_TAGS.
  function cleanTags(list) {
    const out = [];
    for (const t of Array.isArray(list) ? list : []) { const id = tagId(t); if (okTag(id) && out.indexOf(id) < 0) out.push(id); if (out.length >= MAX_TAGS) break; }
    return out;
  }

  // Every tag to offer: the starting ones, then the player's own (in the order they made them).
  function allTags(own) {
    const out = TAGS.slice();
    for (const t of cleanTags(own).slice(0, MAX_OWN_TAGS)) if (!out.some(x => x.id === t)) out.push({ id: t, label: t.charAt(0).toUpperCase() + t.slice(1).replace(/-/g, ' '), own: true });
    return out;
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
  // (words in the title or the creator's name), unwatched }.
  function filter(videos, store, f) {
    f = f || {};
    const now = Number(f.now) || Date.now(), words = String(f.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return (videos || []).map(v => withTags(v, store)).filter(v => {
      if (f.tag && v.tags.indexOf(f.tag) < 0) return false;
      if (f.creator && v.channelId !== f.creator) return false;
      if (f.days && !(Number(v.publishedAt) >= now - f.days * 86400000)) return false;
      if (f.unwatched && v.watched) return false;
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

  global.PantheonVideos = { TAGS, SUGGEST, MAX_TAGS, parseLink, embedUrl, watchUrl, channelUrl, cleanTags, allTags, tagLabel, suggest, withTags, filter, tagCounts, byCreator, age };
})(typeof window !== 'undefined' ? window : globalThis);
