// Pantheon engine: news (Huginn, plan docs/planning/19-official-news.md). Pure functions, no file or network access.
// Input: the helper's /api/news head lines ({ id, source, kind, title, publishedAt, relevant, chosen, via, archivedAt,
// versions, announced }) and one post's blocks ({ t: 'h' | 'p' | 'li' | 'img', x }).
'use strict';

(function (global) {
  const KINDS = { update: 'Update', hotfix: 'Hotfix', notes: 'Patch notes', workshop: 'Developer Workshop', announcement: 'Announcement', news: 'In-game news' };
  const SOURCES = { 'pc-notes': 'PC Update Notes', workshop: 'Developer Workshops', announcements: 'Announcements', world: 'In-game news', steam: 'Steam' };

  // Posts matching the filter { source, kind, q, leftOut }: source/kind 'all' or a key; q = words that must all be
  // in the title (any case); leftOut = also show posts that are not about the game. Newest first.
  // Patch notes come from the forum's feed (pc-notes) or from DE's own copy on warframe.com (site-notes, s59: read
  // while the forum turned programs away). Both count as patch notes everywhere (2026-12-14: Hotfix 45.0.2 was kept
  // only as the site's copy and so was missing from Releases).
  function isPatchNotes(p) { return !!p && (p.source === 'pc-notes' || p.source === 'site-notes'); }

  function filterPosts(posts, f) {
    const opt = f || {};
    const words = String(opt.q || '').toLowerCase().split(/\s+/).filter(Boolean);
    return (posts || []).filter(p => {
      if (!p) return false;
      if (!opt.leftOut && p.relevant === false) return false;
      if (opt.source && opt.source !== 'all' && p.source !== opt.source && !(opt.source === 'pc-notes' && isPatchNotes(p))) return false;
      if (opt.kind && opt.kind !== 'all' && p.kind !== opt.kind) return false;
      const t = String(p.title || '').toLowerCase();
      return words.every(w => t.includes(w));
    }).sort((a, b) => (Number(b.publishedAt) || 0) - (Number(a.publishedAt) || 0));
  }

  // A post's blocks for display: list items next to each other become one list ({ t: 'ul', items: [...] }).
  function groupBlocks(blocks) {
    const out = [];
    for (const b of blocks || []) {
      if (!b || typeof b.x !== 'string') continue;
      if (b.t === 'li') {
        const last = out[out.length - 1];
        if (last && last.t === 'ul') last.items.push(b.x); else out.push({ t: 'ul', items: [b.x] });
      } else out.push({ t: b.t === 'h' || b.t === 'img' ? b.t : 'p', x: b.x });
    }
    return out;
  }

  // (2026-12-17) An in-game news item is only its one-line message; most link the forum post (or DE's patch notes
  // page) that holds the text. Which kept post that is, from the item and the head lines: { id } when kept; else
  // { id: null, topic } for a forum topic Huginn does not hold; null when the link is neither.
  function linkedPost(post, heads) {
    if (!post || post.source !== 'world') return null;
    const link = String(post.link || '');
    const ids = new Set((heads || []).filter(Boolean).map(h => h.id));
    const m = link.match(/forums\.warframe\.com\/topic\/(\d{1,10})-/);
    const topic = String(post.topic || (m ? m[1] : '') || '');
    if (topic) return { id: ids.has('forum-' + topic) ? 'forum-' + topic : null, topic };
    const s = link.match(/warframe\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?patch-notes\/pc\/(\d{1,3}-\d{1,3}-\d{1,3}(?:-\d{1,3})?)(?![\d-])/i);
    if (!s) return null;
    const slug = s[1];
    const bySite = (heads || []).find(h => h && h.siteUrl && /\/patch-notes\/pc\/([\d-]+)\/?$/.test(h.siteUrl) && h.siteUrl.replace(/\/$/, '').split('/').pop() === slug);
    if (bySite) return { id: bySite.id };
    const siteId = 'site-' + slug.replace(/-/g, 'x');
    if (ids.has(siteId)) return { id: siteId };
    // A head line without its page (kept before siteUrl was): the patch notes of that version (45-0-0 is "45"), else
    // of its own follow-up (a later hotfix is added to the same page and renames it: 44.1.4 becomes 44.1.4.1).
    const ver = slug.replace(/-/g, '.'), short = ver.replace(/(\.0)+$/, '');
    const notes = (heads || []).filter(h => h && isPatchNotes(h)).sort((a, b) => (Number(a.publishedAt) || 0) - (Number(b.publishedAt) || 0));
    const byVer = notes.find(h => (h.versions || []).some(v => v === ver || v === short)) || notes.find(h => (h.versions || []).some(v => String(v).startsWith(ver + '.')));
    return byVer ? { id: byVer.id } : null;
  }

  // (2026-12-17) One entry per thing reported: an in-game news item whose linked post is kept is folded into that
  // post's entry (as gameNews: its head lines, oldest first), so the list has one button for it. Returns new head
  // lines; the input is left as it was.
  function foldLinked(heads) {
    const list = (heads || []).filter(Boolean);
    const byId = new Map(list.map(h => [h.id, h]));
    const into = new Map();
    for (const h of list) {
      const ln = h.source === 'world' ? linkedPost(h, list) : null;
      if (!ln || !ln.id || !byId.has(ln.id)) continue;
      if (!into.has(ln.id)) into.set(ln.id, []);
      into.get(ln.id).push(h);
    }
    const folded = new Set([].concat(...into.values()).map(h => h.id));
    return list.filter(h => !folded.has(h.id)).map(h => into.has(h.id)
      ? Object.assign({}, h, { gameNews: into.get(h.id).slice().sort((a, b) => (Number(a.publishedAt) || 0) - (Number(b.publishedAt) || 0)) }) : h);
  }

  // The copies of one post, for its tabs: [{ id: 'site' | 'forum' | 'game', label }], in that order; one copy, no tabs.
  // (2026-12-17) A version an edit by DE replaced (head.earlier) follows its copy's tab, newest first:
  // { id: 'old-v2' | 'old-forum-v1', label: 'Version of Dec 14', earlier: { copy, of, from, until } }; the copy's own
  // tab is then marked as the latest.
  function shortDate(ms) {
    const d = new Date(Number(ms));
    return isNaN(d.getTime()) ? 'an earlier day' : d.toLocaleDateString(PantheonFormat.locale(), { month: 'short', day: 'numeric' });
  }
  function copyTabs(head) {
    if (!head) return [];
    const copies = Array.isArray(head.copies) ? head.copies : [];
    const earlier = (Array.isArray(head.earlier) ? head.earlier : head.earlier ? [head.earlier] : []).filter(e => e && /^(?:forum\.)?v\d{1,3}$/.test(String(e.copy)));
    const out = [];
    const site = head.via === 'site' || copies.includes('site');
    const forum = copies.includes('forum') || (head.via !== 'site' && head.source !== 'world' && head.source !== 'steam');
    const both = site && forum;
    // A version's name is its day; versions of one copy on one day also get the time, and a number if even that is the same.
    const when = e => { const d = new Date(Number(e.from)); return isNaN(d.getTime()) ? '' : d.toLocaleTimeString(PantheonFormat.locale(), { hour: 'numeric', minute: '2-digit' }); };
    const named = new Map(), count = (list, k) => list.filter(x => x === k).length;
    for (const of of ['site', 'forum']) {
      const mine = earlier.filter(e => (e.of === 'site' ? 'site' : 'forum') === of);
      const days = mine.map(e => shortDate(e.from)), times = mine.map((e, i) => days[i] + ', ' + when(e));
      mine.forEach((e, i) => named.set(e, count(days, days[i]) < 2 ? days[i] : count(times, times[i]) < 2 ? times[i] : times[i] + ' (' + (times.slice(0, i + 1).filter(x => x === times[i]).length) + ')'));
    }
    const add = (id, name, of) => {
      const mine = earlier.filter(e => (e.of === 'site' ? 'site' : 'forum') === of).reverse();
      out.push({ id, label: name + (mine.length ? ' (latest)' : '') });
      for (const e of mine) out.push({ id: 'old-' + String(e.copy).replace('.', '-'), label: (both ? name + ' · ' : '') + 'Version of ' + named.get(e), earlier: e });
    };
    if (site) add('site', 'warframe.com', 'site');
    if (forum) add('forum', 'Forum', 'forum');
    if (head.gameNews && head.gameNews.length) out.push({ id: 'game', label: 'In-game news' });
    return out;
  }

  // How long until (or since) a time, in plain words: "in 3 h 20 min", "2 days ago", "now".
  function relative(ms, nowMs) {
    const d = Number(ms) - Number(nowMs);
    const a = Math.abs(d);
    if (a < 60000) return 'now';
    const min = Math.round(a / 60000), h = Math.floor(min / 60), days = Math.floor(h / 24);
    // A thing past by a day or more needs no minutes; one still to come keeps them until two days before.
    const text = days >= 2 ? days + ' days' : days === 1 && d < 0 ? '1 day' : h >= 1 ? h + ' h' + (min % 60 ? ' ' + (min % 60) + ' min' : '') : min + ' min';
    return d > 0 ? 'in ' + text : text + ' ago';
  }

  // What a window is about, for the status lines.
  function windowText(w, nowMs) {
    if (!w) return '';
    const open = Number(w.from) <= nowMs && Number(w.to) >= nowMs;
    const why = w.reason === 'announced' ? 'announced "' + w.text + '"' + (w.title ? ' in "' + w.title + '"' : '') : w.reason === 'new game build' ? 'a new game build (' + w.text + ')' : String(w.reason) + (w.text ? ' (' + w.text + ')' : '');
    return (open ? 'Watching closely for the next ' + relative(w.to, nowMs).replace(/^in /, '') : 'Watching closely ' + relative(w.from, nowMs)) + ': ' + why;
  }

  // The plain label of a post: kind, versions, where it came from.
  function label(p) {
    if (!p) return '';
    const kind = KINDS[p.kind] || p.kind;
    const v = Array.isArray(p.versions) && p.versions.length ? ' ' + p.versions.join(' + ') : '';
    return kind + v;
  }

  // ---------------------------------------------------------------------------------------------------------------
  // N-B: a post's structure, releases (an update and its hotfixes), and the names of things joined to game ids.

  // What a heading starts: 'fixes', 'known' (known issues), 'additions', 'changes', or 'topic' (anything else, such as
  // "NEW GAMEMODE: THE ICEBIND" or "Narin's Crest"). DE's own words: "Top Fixes", "Script Error Fixes", "Additions:",
  // "Changes:", "Quality of Life (QoL) Changes", "Performance & Optimizations", "Market Additions".
  const SECTION_KINDS = ['additions', 'changes', 'fixes', 'known', 'topic'];
  function sectionKind(title) {
    const t = String(title || '');
    if (/known issues?/i.test(t)) return 'known';
    if (/\bfix(es|ed)?\b/i.test(t)) return 'fixes';
    if (/\badditions?\b|^\s*new\b|\badded\b/i.test(t)) return 'additions';
    if (/\bchanges?\b|\bqol\b|quality of life|optimi[sz]ations?|\brework\b|\badjustments?\b/i.test(t)) return 'changes';
    return 'topic';
  }

  // A post's blocks as sections: each heading starts one; what comes before the first heading is the 'intro'.
  // Lines are list items and paragraphs ({ x, li, known }); a line starting "Known Issue:" is marked known.
  // Pictures are left out.
  function sections(blocks) {
    const out = [];
    let cur = { title: '', kind: 'intro', lines: [] };
    for (const b of blocks || []) {
      if (!b || typeof b.x !== 'string') continue;
      if (b.t === 'h') {
        if (cur.lines.length || cur.title) out.push(cur);
        cur = { title: b.x.replace(/:\s*$/, ''), kind: sectionKind(b.x), lines: [] };
      } else if (b.t === 'li' || b.t === 'p') {
        cur.lines.push({ x: b.x, li: b.t === 'li', known: /^\s*known issues?\s*:/i.test(b.x) });
      }
    }
    if (cur.lines.length || cur.title) out.push(cur);
    return out;
  }

  // Version strings compared part by part as numbers ("44.1.4.1" after "44.1.4", "44.1.10" after "44.1.9").
  function compareVersions(a, b) {
    const x = String(a || '').split('.').map(Number), y = String(b || '').split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d;
    }
    return 0;
  }

  // The release a patch-notes post belongs to: its first version cut to major.minor ("44.1.4" -> "44.1",
  // "Update 44" -> "44.0", "43.5" -> "43.5"). Posts that are not patch notes, or carry no version, belong to none.
  function releaseKey(p) {
    if (!isPatchNotes(p) || !Array.isArray(p.versions) || !p.versions.length) return null;
    const parts = String(p.versions[0]).split('.');
    if (!/^\d+$/.test(parts[0])) return null;
    return parts[0] + '.' + (parts[1] && /^\d+$/.test(parts[1]) ? String(Number(parts[1])) : '0');
  }

  // The name of a release: the update post's title without "Update 44.1.0:", else the hotfixes' shared name
  // ("Iceblade of Narin: The Icebind: Hotfix 44.1.3" -> "Iceblade of Narin: The Icebind").
  function releaseName(update, hotfixes) {
    if (update) return String(update.title).replace(/^\s*Update\s+[\d.]+\s*:\s*/i, '').trim() || update.title;
    const t = hotfixes.length ? String(hotfixes[hotfixes.length - 1].title) : '';
    return t.replace(/\s*:?\s*Hotfix\b.*$/i, '').trim() || t;
  }

  // Patch-notes posts grouped into releases, newest first: { key, name, update (or null), hotfixes (oldest
  // first), posts (update then hotfixes), from, to (publishedAt of the first and last post) }.
  function releases(posts) {
    const groups = new Map();
    for (const p of posts || []) {
      const key = releaseKey(p);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    // One post a note: the same hotfix kept twice (the forum's copy, and a site page that links no topic) shows once,
    // the forum's copy first, then a site page kept under the forum topic's id.
    const rank = p => (p.source === 'pc-notes' ? 0 : 2) + (String(p.id).startsWith('forum-') ? 0 : 1);
    for (const [key, list] of groups) {
      const best = new Map();
      for (const p of list) {
        const v = p.kind + ' ' + p.versions.join('+');
        if (!best.has(v) || rank(p) < rank(best.get(v))) best.set(v, p);
      }
      groups.set(key, [...best.values()]);
    }
    const out = [];
    for (const [key, list] of groups) {
      const update = list.filter(p => p.kind === 'update').sort((a, b) => (Number(a.publishedAt) || 0) - (Number(b.publishedAt) || 0))[0] || null;
      const hotfixes = list.filter(p => p !== update).sort((a, b) => compareVersions(a.versions[0], b.versions[0]) || (Number(a.publishedAt) || 0) - (Number(b.publishedAt) || 0));
      const times = list.map(p => Number(p.publishedAt) || 0);
      out.push({ key, name: releaseName(update, hotfixes), update, hotfixes, posts: (update ? [update] : []).concat(hotfixes), from: Math.min(...times), to: Math.max(...times) });
    }
    return out.sort((a, b) => b.to - a.to || compareVersions(b.key, a.key));
  }

  // Words of a text with their places. A trailing possessive is taken off ("Mirage's" -> "Mirage", "Zymos'" ->
  // "Zymos"); hyphens and apostrophes inside a word stay ("AX-52", "Lyon’s" as a whole word is "Lyon").
  function tokens(text) {
    const out = [];
    const rx = /[\p{L}\p{N}]+(?:[-'’.][\p{L}\p{N}]+)*['’]?/gu;
    let m;
    while ((m = rx.exec(String(text || '')))) {
      const w = m[0].replace(/['’]s$/i, '').replace(/['’]$/, '');
      out.push({ w, start: m.index, end: m.index + m[0].length });
    }
    return out;
  }

  // Catalogue categories whose names are looked for in posts, in order of preference when two things share a name.
  const NAME_KINDS = ['Warframe', 'Primary', 'Secondary', 'Melee', 'Archwing', 'Arch-gun', 'Arch-melee', 'Necramech', 'Companion', 'Companion weapon',
    'Amp', 'Mod', 'Arcane', 'Helminth ability', 'Resource', 'Gear', 'Special', 'Quest or key', 'Star chart node', 'Railjack weapon', 'Focus way'];

  // An index of names to look for: catalogue rows ({ id, name, category }) of the kinds above, enemies, and the
  // ability table's abilities (joined to their frame's row by name). Names shorter than 3 characters, numbers and
  // Conclave copies are left out. Returns { byFirst: Map(first word -> candidates, longest first), size }.
  // keep(name, ability), optional: which abilities to take (the page leaves out those not confirmed in the game,
  // PantheonRelease.abilityState).
  function nameIndex(rows, abilityTable, keep) {
    const best = new Map();
    const rank = c => { const i = NAME_KINDS.indexOf(c); return i < 0 ? (/^Enemy/.test(c) ? NAME_KINDS.length : -1) : i; };
    const frameRow = new Map();
    for (const r of rows || []) {
      if (!r || !r.name || !r.id) continue;
      const k = rank(r.category);
      if (k < 0 || /\/PvP|PvPVariant|\/Conclave\//i.test(r.id)) continue;
      // Not things a patch note means by the word: Somachord songs, ship skins and game structures filed as
      // resources ("Railjack", "Arsenal", "Nightwave"), and the parts of a quest chain ("Lua", "Vessel"), which are
      // named after places. Whole quests (ids ending KeyChain) stay.
      if (r.category === 'Resource' && /\/SongItems\/|\/Items\/Ships\/|\/Types\/Game\//.test(r.id)) continue;
      if (r.category === 'Quest or key' && !/KeyChain$/.test(r.id)) continue;
      if (r.category === 'Warframe' || r.category === 'Archwing' || r.category === 'Necramech') { if (!frameRow.has(r.name)) frameRow.set(r.name, r); }
      const name = String(r.name).trim();
      const old = best.get(name);
      if (!old || k < old.k) best.set(name, { k, name, id: r.id, category: r.category, row: r });
    }
    for (const [name, a] of Object.entries((abilityTable && abilityTable.abilities) || {})) {
      if (best.has(name) || !a || !a.frame) continue;
      if (typeof keep === 'function' && !keep(name, a)) continue;
      const f = frameRow.get(a.frame);
      best.set(name, { k: NAME_KINDS.length + 1, name, id: f ? f.id : 'ability:' + name, category: 'Ability', frame: a.frame, row: f || null });
    }
    const byFirst = new Map();
    let size = 0;
    for (const e of best.values()) {
      const t = tokens(e.name).map(x => x.w);
      if (!t.length || e.name.length < 3 || t.every(w => /^\d+$/.test(w))) continue;
      e.words = t;
      if (!byFirst.has(t[0])) byFirst.set(t[0], []);
      byFirst.get(t[0]).push(e);
      size++;
    }
    for (const list of byFirst.values()) list.sort((a, b) => b.words.length - a.words.length || a.k - b.k);
    return { byFirst, size };
  }

  // Words that the texts also use as plain lower-case words ("rush", "energy", "reach"): a one-word name equal to
  // one of them is not taken as a name, since in patch notes it is more likely the plain word.
  function plainWords(texts) {
    const set = new Set();
    for (const t of texts || []) for (const k of tokens(t)) if (/^[a-z]/.test(k.w) && k.w === k.w.toLowerCase()) set.add(k.w);
    return set;
  }

  const MINOR = /^(Mod|Resource|Quest or key|Star chart node|Gear|Special|Enemy)/;

  // The names in one text, longest match first, case as written: [{ name, id, category, frame, start, end }].
  function findNames(text, index, plain) {
    const out = [];
    if (!index || !index.byFirst) return out;
    const ts = tokens(text);
    for (let i = 0; i < ts.length; i++) {
      const list = index.byFirst.get(ts[i].w);
      if (!list) continue;
      for (const e of list) {
        const n = e.words.length;
        if (i + n > ts.length) continue;
        let ok = true;
        for (let j = 1; j < n; j++) if (ts[i + j].w !== e.words[j]) { ok = false; break; }
        if (!ok) continue;
        if (n === 1 && plain && plain.has(e.name.toLowerCase())) continue;
        // A one-word mod, resource, quest, node or enemy name run straight into another capitalised word is part
        // of a longer name the index does not hold ("Sanctuary Onslaught", "Kuva Lich", "Keeler Suit").
        if (n === 1 && MINOR.test(e.category) && i + 1 < ts.length && String(text).slice(ts[i].end, ts[i + 1].start) === ' ' && /^\p{Lu}/u.test(ts[i + 1].w)) continue;
        out.push({ name: e.name, id: e.id, category: e.category, frame: e.frame || null, row: e.row || null, start: ts[i].start, end: ts[i + n - 1].end });
        i += n - 1;
        break;
      }
    }
    return out;
  }

  // A release read whole: each post's sections, and every named thing with the lines that name it.
  // posts = the release's full posts (with blocks), in order. Returns { sections: [{ kind, title, version, postId,
  // lines }], items: [{ id, name, category, frame, row, count, lines: [{ x, version, postId, section, kind, known }] }] }
  // (items with the most lines first), changes: the number changes (releaseChanges; each item also carries its own) }.
  function readRelease(posts, index) {
    const secs = [];
    for (const p of posts || []) {
      const version = Array.isArray(p.versions) && p.versions.length ? p.versions.join(' + ') : '';
      for (const s of sections(p.blocks)) secs.push(Object.assign({ version, postId: p.id }, s));
    }
    const plain = plainWords(secs.flatMap(s => s.lines.map(l => l.x)));
    const items = new Map();
    for (const s of secs) {
      for (const l of s.lines) {
        const seen = new Set();
        for (const n of findNames(l.x, index, plain)) {
          // (The frame named before its ability in one line, "Mirage's Hall of Mirrors": the line counts once, and the
          // ability is still noted on the frame.)
          if (seen.has(n.id)) { if (n.frame && items.has(n.id)) items.get(n.id).also.add(n.name); continue; }
          seen.add(n.id);
          if (!items.has(n.id)) items.set(n.id, { id: n.id, name: n.frame ? n.frame : n.name, category: n.frame ? 'Warframe' : n.category, frame: n.frame, row: n.row, also: new Set(), lines: [] });
          const it = items.get(n.id);
          if (n.frame) it.also.add(n.name);
          it.lines.push({ x: l.x, version: s.version, postId: s.postId, section: s.title, kind: l.known ? 'known' : s.kind, known: l.known });
        }
      }
    }
    const list = [...items.values()].map(it => Object.assign(it, { also: [...it.also], count: it.lines.length }));
    list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    // N-C: the number changes, also listed on each item they are tied to.
    const changes = releaseChanges({ sections: secs }, index);
    for (const it of list) it.changes = changes.filter(c => c.id === it.id);
    return { sections: secs, items: list, changes };
  }

  // ---------------------------------------------------------------------------------------------------------------
  // N-C: numbers that changed ("Base damage increased from 25 to 32", "Critical Chance: 20% → 24%", "Was 1.5 / Now 2"),
  // tied to a game item, then checked against the patch almanac (DE's export compared between two game builds).

  // One number with an optional unit. Version numbers ("44.1.4") and clock times ("11:30") are not numbers here.
  const NUM = String.raw`(?<![\d.:,])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?|\.\d+)(?![\d:]|\.\d)\s*(%|x\b|seconds?\b|secs?\b|s\b|meters?\b|metres?\b|m\b)?`;
  const CHANGE_RX = [
    // 25 → 32, 25 -> 32, 25 => 32, 25 > 32 (a lone ">" only with spaces around it)
    new RegExp(NUM + String.raw`\s*(?:→|->|=>|⇒|➜|➔|\s>\s)\s*` + NUM, 'giu'),
    // (increased / decreased / changed) from 25 to 32
    new RegExp(String.raw`\bfrom\s+` + NUM + String.raw`\s+to\s+` + NUM, 'giu'),
    // Was 25 ... Now 32 (a few words between, such as "/", ",", "and is")
    new RegExp(String.raw`\bwas:?\s*` + NUM + String.raw`[^\d]{0,24}?\bnow:?\s*` + NUM, 'giu')
  ];
  const UNIT = { '%': '%', x: 'x', s: 's', sec: 's', secs: 's', second: 's', seconds: 's', m: 'm', meter: 'm', meters: 'm', metre: 'm', metres: 'm' };
  const VERBS = /\b(?:increased|decreased|reduced|raised|lowered|changed|buffed|nerfed|adjusted|boosted|cut|went|goes|is|are|has|have|been|now|was|from|to|by|the|its|their|base\s+stats?)\b/gi;
  // Stats where a smaller number is the better one (a guess from the stat's words; anything else: bigger is better).
  const LOWER_IS_BETTER = /reload|cost|cooldown|drain|recoil|spread|charge\s*time|wind-?\s*up|delay|holster|cast\s*time|self[-\s]*damage|penalty|price|mastery|falloff\s*start|upkeep/i;

  function toNumber(s) { return Number(String(s).replace(/,/g, '')); }

  // The stat a change is about: the words before its numbers, without the change verbs, the item's own name and
  // linking words ("Braton's base Critical Chance increased" -> "Critical Chance").
  function statWords(segment, names) {
    let s = String(segment || '');
    for (const n of names || []) s = s.split(n).join(' ');
    s = s.replace(/['’]s\b/g, ' ').replace(VERBS, ' ').replace(/[:;\-–—(\[•*]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s.replace(/^(?:and|or|with|for|on|in|at|a|an|of)\s+/i, '').replace(/\s+(?:and|or|with|for|on|in|at|a|an|of)$/i, '').trim();
  }

  // Every from -> to number change in one line: [{ stat, from, to, unit, direction ('up' | 'down' | 'same'),
  // effect ('buff' | 'nerf' | null), start, end }]. names = names found in the line (left out of the stat's words).
  function numberChanges(text, names) {
    const x = String(text || '');
    const found = [];
    for (const rx of CHANGE_RX) {
      rx.lastIndex = 0;
      let m;
      while ((m = rx.exec(x))) {
        if (found.some(f => m.index < f.end && rx.lastIndex > f.start)) continue;
        found.push({ start: m.index, end: rx.lastIndex, a: m[1], ua: m[2], b: m[3], ub: m[4] });
      }
    }
    found.sort((p, q) => p.start - q.start);
    const out = [];
    let prev = 0;
    for (const f of found) {
      // The stat: from the last break (start of line, a comma or semicolon, the end of the previous change) up to
      // the numbers; "Damage: Was 25 / Now 32" keeps "Damage".
      let seg = x.slice(prev, f.start);
      const cut = Math.max(seg.lastIndexOf(','), seg.lastIndexOf(';'), seg.lastIndexOf('. '));
      if (cut >= 0 && statWords(seg.slice(cut + 1), names)) seg = seg.slice(cut + 1);
      const stat = statWords(seg, names);
      const unit = UNIT[String(f.ub || f.ua || '').toLowerCase()] || '';
      const from = toNumber(f.a), to = toNumber(f.b);
      if (!isFinite(from) || !isFinite(to)) continue;
      const direction = to > from ? 'up' : to < from ? 'down' : 'same';
      const lower = LOWER_IS_BETTER.test(stat);
      const effect = direction === 'same' ? null : (direction === 'up') !== lower ? 'buff' : 'nerf';
      out.push({ stat, from, to, unit, direction, effect, start: f.start, end: f.end });
      prev = f.end;
    }
    return out;
  }

  // The number changes of a release read by readRelease, each tied to the thing it is about: the name nearest before
  // its numbers in the line (else the first name after them), else a name in the section's heading ("Braton
  // Changes"), else the last thing named earlier in the same section (a "Was / Now" list under "Sonic Boost:").
  // A "Was ..." line followed by a "Now ..." line counts as one change. Returns [{ id, name, category, ability,
  // stat, from, to, unit, direction, effect, via ('line' | 'heading' | 'earlier line' | null), x, version, postId,
  // section, kind }]; id is null when nothing in the notes names the thing.
  function releaseChanges(read, index) {
    const out = [];
    if (!read || !read.sections) return out;
    const plain = plainWords(read.sections.flatMap(s => s.lines.map(l => l.x)));
    const tie = n => n ? { id: n.id, name: n.frame || n.name, category: n.frame ? 'Warframe' : n.category, ability: n.frame ? n.name : null } : { id: null, name: '', category: '', ability: null };
    for (const s of read.sections) {
      const headNames = findNames(s.title, index, plain);
      let last = null;
      for (let i = 0; i < s.lines.length; i++) {
        let x = s.lines[i].x;
        // "Was: 25" then "Now: 32" on the next line: read them as one; the stat comes from the line before.
        if (/^\s*was\b/i.test(x) && i + 1 < s.lines.length && /^\s*now\b/i.test(s.lines[i + 1].x)) {
          x = (i > 0 && !/^\s*(was|now)\b/i.test(s.lines[i - 1].x) ? s.lines[i - 1].x.replace(/[:.]\s*$/, '') + ': ' : '') + x + ' ' + s.lines[i + 1].x;
          i++;
        }
        const names = findNames(x, index, plain);
        const changes = numberChanges(x, names.map(n => n.name));
        for (const c of changes) {
          let n = null, via = null;
          const before = names.filter(m => m.end <= c.start);
          if (before.length) { n = before[before.length - 1]; via = 'line'; } else if (names.length) { n = names[0]; via = 'line'; }
          else if (headNames.length) { n = headNames[0]; via = 'heading'; } else if (last) { n = last; via = 'earlier line'; }
          // Buff or nerf only means something for a thing; a change tied to nothing keeps its direction only.
          out.push(Object.assign(tie(n), { stat: c.stat, from: c.from, to: c.to, unit: c.unit, direction: c.direction, effect: n ? c.effect : null, via,
            x, version: s.version, postId: s.postId, section: s.title, kind: s.lines[i].known ? 'known' : s.kind }));
        }
        if (names.length) last = names[names.length - 1];
      }
    }
    return out;
  }

  function near(a, b) { return Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-3); }
  // Does a number in the notes stand for a number in DE's export? Same number, or a percentage written as a
  // fraction (20% = 0.2), or a fraction written as a percentage (DE's riven disposition 1.25 is never a %).
  function sameNumber(note, unit, data) {
    if (near(note, data)) return true;
    if (unit === '%' && near(note / 100, data)) return true;
    return false;
  }

  // The release's number changes checked against the patch almanac. almanac: Map (or object) of game id ->
  // { name, fields: [{ path, from, to }] } for every export entry whose numbers changed between the two kept game
  // builds (PantheonGameData.diffFile's changed entries), or null when no almanac is available.
  // Each change gets check: { state, field, fields }:
  //   'confirmed'  - a number of that item in DE's export went from the same number to the same number;
  //   'differs'    - the item's numbers changed in the export, but none from and to these numbers (fields = those);
  //   'notes only' - the export shows no number change for it (abilities: DE's export has no ability numbers);
  //   'not checked' - no almanac, or the change is tied to nothing.
  // unannounced: export entries with number changes that the release never names at all.
  // namedIds: ids of everything the release names (readRelease items); optional.
  function checkChanges(changes, almanac, namedIds) {
    const get = id => !almanac || !id ? null : almanac instanceof Map ? almanac.get(id) : almanac[id];
    const checked = (changes || []).map(c => {
      let check;
      if (!almanac || !c.id) check = { state: 'not checked', field: null, fields: [] };
      else if (c.ability) check = { state: 'notes only', field: null, fields: [], why: 'ability' };
      else {
        const e = get(c.id);
        const fields = (e && e.fields) || [];
        const hit = fields.find(f => sameNumber(c.from, c.unit, f.from) && sameNumber(c.to, c.unit, f.to));
        check = hit ? { state: 'confirmed', field: hit.path, fields: [hit] } : fields.length ? { state: 'differs', field: null, fields } : { state: 'notes only', field: null, fields: [] };
      }
      return Object.assign({}, c, { check });
    });
    // 'differs' shows only the export's numbers that no other change of the same item accounts for.
    for (const c of checked) {
      if (c.check.state !== 'differs') continue;
      const used = new Set(checked.filter(o => o.id === c.id && o.check.state === 'confirmed').map(o => o.check.field));
      const rest = c.check.fields.filter(f => !used.has(f.path));
      c.check.fields = rest.length ? rest : c.check.fields;
    }
    const named = new Set(namedIds || []);
    for (const c of checked) if (c.id) named.add(c.id);
    const unannounced = [];
    if (almanac) {
      const entries = almanac instanceof Map ? [...almanac.entries()] : Object.entries(almanac);
      for (const [id, e] of entries) if (e && e.fields && e.fields.length && !named.has(id)) unannounced.push({ id, name: e.name || id, fields: e.fields });
      unannounced.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    }
    const count = s => checked.filter(c => c.check.state === s).length;
    return { changes: checked, unannounced, summary: { confirmed: count('confirmed'), differs: count('differs'), notesOnly: count('notes only'), notChecked: count('not checked'), unannounced: unannounced.length } };
  }

  // A number as the notes would write it, with its unit ("0.25" -> "0.25", 20 with % -> "20%").
  function numberText(n, unit) {
    const v = Math.round(Number(n) * 1e4) / 1e4;
    return String(v) + (unit === '%' ? '%' : unit === 'x' ? 'x' : unit ? ' ' + unit : '');
  }
  // One change in plain words: "Critical Chance 20% → 24%".
  function changeText(c) {
    if (!c) return '';
    return (c.ability ? c.ability + ': ' : '') + (c.stat ? c.stat + ' ' : '') + numberText(c.from, c.unit) + ' → ' + numberText(c.to, c.unit);
  }

  // ---------- News in Kairos (N-E) ----------
  // What the kept news says is coming, for Kairos' timeline. posts: the index rows (/api/news posts); status: its
  // status (windows, active). Returns { watching: [window] (open now), items: [{ at, kind ('announced' | 'starts' |
  // 'ends' | 'window'), name, detail, post (id), link }] } by time, from `nowMs` to `days` ahead (default 30).
  // Announced: a date or time written in a kept, relevant post (Announcements, Workshops, update notes, in-game news)
  // that is still ahead; the same time named again in other posts is shown once, from the newest post. Starts / ends:
  // an in-game news item's own start and end. Window: a coming anticipation window not tied to an announced post.
  function upcomingNews(posts, status, nowMs, days) {
    const end = nowMs + (days > 0 ? days : 30) * 86400000, items = [], seen = new Map();
    const keep = p => p && p.relevant !== false;
    const add = it => { if (it.at >= nowMs && it.at <= end) items.push(it); };
    for (const p of (posts || []).filter(keep).slice().sort((a, b) => Number(b.publishedAt) - Number(a.publishedAt))) {
      for (const a of p.announced || []) {
        const at = Number(a && a.at);
        if (!(at >= nowMs && at <= end)) continue;
        const key = (a.hasTime ? at : Math.floor(at / 86400000)) + '|' + (p.versions || []).join(',');
        if (seen.has(key)) { seen.get(key).also++; continue; }
        const it = { at, kind: 'announced', name: p.title, detail: 'announced: "' + a.text + '"' + (a.hasTime ? '' : ' (no time given)'), post: p.id, link: p.link || '', hasTime: !!a.hasTime, also: 0 };
        seen.set(key, it); add(it);
      }
      if (p.source === 'world') {
        if (Number(p.startsAt) > 0) add({ at: Number(p.startsAt), kind: 'starts', name: p.title, detail: 'starts (in-game news)', post: p.id, link: p.link || '' });
        if (Number(p.endsAt) > 0) add({ at: Number(p.endsAt), kind: 'ends', name: p.title, detail: 'ends (in-game news)', post: p.id, link: p.link || '' });
      }
    }
    const s = status || {}, watching = (s.active || []).filter(w => Number(w.from) <= nowMs && Number(w.to) >= nowMs);
    for (const w of s.windows || []) if (w.reason !== 'announced' && Number(w.from) > nowMs) add({ at: Number(w.from), kind: 'window', name: 'Huginn watches closely', detail: windowText(w, nowMs), post: w.post || '', link: '' });
    items.sort((a, b) => a.at - b.at);
    return { watching, items };
  }

  // ---------- What a release means for this account (N-D) ----------
  const plain = id => PantheonCodex.idOf(id);   // (index plan step 4b: the one plain id)

  // The account read for N-D. account: PantheonAccount.buildAccount's result (or null); wanted: what the goals hold
  // and still need ([{ id, goal (true: the goal's own thing), count }], Kairos' kairosWanted). Returns
  // { owned: Map(id -> { name, rank, maxRank, set (has a config with mods or arcanes) }), fitted: Map(mod or arcane id ->
  // [gear names]), mods: Map(id -> copies), infused: Map(ability name -> [frame names]), wanted: Map(id -> { goal, count }) }.
  function accountIndex(account, wanted, usage) {
    const owned = new Map(), fitted = new Map(), mods = new Map(), infused = new Map(), want = new Map(), used = new Map();
    const addTo = (map, k, v) => { if (!map.has(k)) map.set(k, []); if (!map.get(k).includes(v)) map.get(k).push(v); };
    for (const it of (account && account.arsenal) || []) {
      if (!it || !it.type) continue;
      const builds = it.builds || [];
      const id = plain(it.type), name = it.customName || it.name || '';
      const old = owned.get(id);
      const set = builds.some(b => (b.mods || []).some(Boolean) || (b.arcanes || []).length || b.exilus || b.aura || b.stance);
      if (!old || (it.rank || 0) > (old.rank || 0)) owned.set(id, { name, rank: it.rank || 0, maxRank: it.maxRank || 0, set: set || !!(old && old.set) });
      else if (set) old.set = true;
      for (const b of builds) for (const slot of [].concat(b.mods || [], b.arcanes || [], [b.exilus, b.aura, b.stance])) if (slot && slot.type) addTo(fitted, plain(slot.type), name);
      if (it.helminth && it.helminth.ability) addTo(infused, it.helminth.ability, name);
    }
    for (const m of (account && account.mods) || []) if (m && m.type) mods.set(plain(m.type), (mods.get(plain(m.type)) || 0) + (Number(m.copies) || 0));
    for (const w of wanted || []) {
      if (!w || !w.id) continue;
      const k = plain(w.id), old = want.get(k) || { goal: false, count: 0 };
      want.set(k, { goal: old.goal || !!w.goal, count: old.count + (w.goal ? 0 : Number(w.count) || 0) });
    }
    // Usage (Lachesis, PantheonPlay.usage): missions carried per inventory item id, joined to the item's type.
    const typeOf = new Map(((account && account.arsenal) || []).filter(it => it && it.id && it.type).map(it => [it.id, plain(it.type)]));
    for (const u of usage || []) {
      const k = u && typeOf.get(u.itemId);
      if (k && u.missions > 0) used.set(k, (used.get(k) || 0) + u.missions);
    }
    return { owned, fitted, mods, infused, wanted: want, used };
  }

  // The items of a release read by readRelease that touch this account, with why: [{ id, name, category, also,
  // reasons: [{ kind ('used' | 'fitted' | 'infused' | 'goal' | 'needed' | 'set' | 'owned' | 'mod'), text }], weight,
  // played, changes, lines, count }], the closest first (gear taken on recorded missions, fitted, infused, a goal's
  // own thing and gear set up in a config weigh 3; other owned gear and goal ingredients 2; a mod held but fitted
  // nowhere 1; then the gear used on the most missions, then by number changes and lines).
  function forAccount(read, mine) {
    const out = [];
    if (!read || !mine) return out;
    const list = (names, n) => names.slice(0, n).join(', ') + (names.length > n ? ' and ' + (names.length - n) + ' more' : '');
    for (const it of read.items || []) {
      const id = plain(it.id), reasons = [];
      let weight = 0;
      const own = mine.owned.get(id), fit = mine.fitted.get(id), want = mine.wanted.get(id), copies = mine.mods.get(id);
      const played = (mine.used && mine.used.get(id)) || 0;
      if (played) { reasons.push({ kind: 'used', text: 'you took it on ' + played + PantheonFormat.word(played, ' recorded mission', ' recorded missions') }); weight = Math.max(weight, 3); }
      if (fit) { reasons.push({ kind: 'fitted', text: 'fitted on ' + list(fit, 3) }); weight = Math.max(weight, 3); }
      for (const a of it.also || []) { const on = mine.infused.get(a); if (on) { reasons.push({ kind: 'infused', text: 'you infused ' + a + ' on ' + list(on, 3) }); weight = Math.max(weight, 3); } }
      if (want && want.goal) { reasons.push({ kind: 'goal', text: 'a Ganesha goal' }); weight = Math.max(weight, 3); }
      else if (want) { reasons.push({ kind: 'needed', text: 'your goals still need ' + (want.count > 0 ? want.count.toLocaleString(PantheonFormat.locale()) : 'some') }); weight = Math.max(weight, 2); }
      if (own) { reasons.push({ kind: own.set ? 'set' : 'owned', text: own.set ? 'you own it and have a config set up' : 'you own it' + (own.maxRank ? ' (rank ' + own.rank + ' of ' + own.maxRank + ')' : '') }); weight = Math.max(weight, own.set ? 3 : 2); }
      if (copies && !fit) { reasons.push({ kind: 'mod', text: 'you have ' + copies + PantheonFormat.word(copies, ' copy', ' copies') + ', fitted nowhere' }); weight = Math.max(weight, 1); }
      if (!reasons.length) continue;
      out.push({ id: it.id, name: it.name, category: it.category, also: it.also || [], reasons, weight, played, changes: it.changes || [], lines: it.lines || [], count: it.count || 0 });
    }
    out.sort((a, b) => b.weight - a.weight || b.played - a.played || b.changes.length - a.changes.length || b.count - a.count || a.name.localeCompare(b.name));
    return out;
  }

  // One item's change history over the kept releases (N-D, the item view): reads = [{ release (releases()), read
  // (readRelease) }]. Returns [{ key, name, at (the release's last post), also, lines, changes }], newest first; an
  // ability's lines come with its frame (the index joins abilities to their frame's id).
  function itemHistory(reads, id) {
    const k = plain(id), out = [];
    for (const r of reads || []) {
      const it = r && r.read && (r.read.items || []).find(i => plain(i.id) === k);
      if (!it) continue;
      out.push({ key: r.release.key, name: r.release.name, at: r.release.to, also: it.also || [], lines: it.lines || [], changes: it.changes || [] });
    }
    return out.sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0) || compareVersions(b.key, a.key));
  }

  // Wiki snapshot rows the kept notes may have made out of date (N-D): a number change posted after the table was read,
  // on something the table holds. Each change is dated by its own post (an update's changes are not newer than a
  // table read before its hotfixes); a post with no date falls back to the release's last post. reads: [{ release,
  // read }]; tables: [{ key, name, readAt (the oldest of its wiki pages), match(change) -> the row's label, or null }].
  // Returns [{ key, name, readAt, rows: [{ label, releases: [{ key, name, at }], changes }] }], tables with rows only,
  // rows with the most changes first.
  function staleWiki(reads, tables) {
    const out = [];
    for (const t of tables || []) {
      const rows = new Map();
      for (const r of reads || []) {
        if (!r || !r.release || !r.read) continue;
        const posted = new Map((r.release.posts || []).map(p => [p.id, Number(p.publishedAt) || 0]));
        for (const c of r.read.changes || []) {
          if (!c.id) continue;
          const at = posted.get(c.postId) || Number(r.release.to) || 0;
          if (!(at > Number(t.readAt || 0))) continue;
          const label = t.match(c);
          if (!label) continue;
          if (!rows.has(label)) rows.set(label, { label, releases: [], changes: [] });
          const row = rows.get(label);
          const rel = row.releases.find(x => x.key === r.release.key);
          if (!rel) row.releases.push({ key: r.release.key, name: r.release.name, at }); else rel.at = Math.max(rel.at, at);
          row.changes.push(c);
        }
      }
      if (rows.size) out.push({ key: t.key, name: t.name, readAt: t.readAt, rows: [...rows.values()].sort((a, b) => b.changes.length - a.changes.length || a.label.localeCompare(b.label)) });
    }
    return out;
  }

  // Is a change's stat a weapon damage number (what the wiki's weapon-attacks table holds), rather than critical,
  // status, fire rate, magazine or reload numbers, which come from DE's export?
  function damageStat(stat) {
    const s = String(stat || '');
    return /damage|impact|puncture|slash|heat|cold|electric|toxin|blast|radiation|gas\b|magnetic|viral|corrosive|radial|explosion/i.test(s) && !/crit|status|multiplier|falloff/i.test(s);
  }

  const api = { isPatchNotes, filterPosts, groupBlocks, linkedPost, foldLinked, copyTabs, relative, windowText, label, KINDS, SOURCES, upcomingNews, accountIndex, forAccount, itemHistory, staleWiki, damageStat,
    sectionKind, sections, compareVersions, releaseKey, releases, tokens, nameIndex, plainWords, findNames, readRelease, SECTION_KINDS, NAME_KINDS,
    numberChanges, releaseChanges, checkChanges, changeText, numberText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonNews = api;
})(typeof window !== 'undefined' ? window : globalThis);
