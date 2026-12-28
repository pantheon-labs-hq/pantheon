// Pantheon engine: the one search of the "Go to" box (plan 49). Asked: "Plan out the search one first", "Owned first. I
// also want the search to pull up specific pages/tabs, by either function or 'god name'". Pure functions over what
// the page shell gives them; main.js draws the panel. Every word typed must be found, accents left out ("mimir"
// finds the page Mimir), and a name that starts with a word comes before one that only holds it.
'use strict';

(function (global) {
  const P = global.PantheonPages;
  const plain = text => P.plain(text);
  const wordsOf = query => plain(query).split(/\s+/).filter(Boolean);

  // One word against levels of text, best first: [[texts, if a text starts with it, if it holds it]].
  // Returns the best score, or 0 when no level holds the word.
  function wordScore(w, levels) {
    let best = 0;
    for (const [texts, starts, holds] of levels) for (const t of texts) {
      if (!t) continue;
      const s = t.startsWith(w) ? starts : t.includes(w) ? holds : 0;
      if (s > best) best = s;
    }
    return best;
  }

  // Pages and their tabs, best first. A page is found as "Go to" finds it today (its god name or its button, its job,
  // its group and other words). A tab is found by its own label and words, and by its page's: "Lugh quests" and
  // "quests" both find Lugh's Quests tab. At least one word has to be the tab's own, so "lugh" alone lists the page,
  // not every tab of it. Each: { kind: 'page' | 'tab', page, pageName, menu, tab, label, key, inside, score }.
  function places(query, pages) {
    const ws = wordsOf(query);
    if (!ws.length) return [];
    const out = [];
    let order = 0;
    for (const p of (pages || P.all()).filter(x => x.id !== 'home')) {
      const names = [plain(p.name), plain(p.menu || '')], does = [plain(p.job + ' ' + p.does)], rest = [plain(p.group + ' ' + p.words)];
      const pageLevels = [[names, 4, 3], [does, 2, 2], [rest, 1, 1]];
      let score = 0;
      for (const w of ws) { const s = wordScore(w, pageLevels); if (!s) { score = 0; break; } score += s; }
      if (score) out.push({ kind: 'page', page: p.id, pageName: p.name, menu: p.menu || p.name, score, order: order });
      order++;
      for (const t of p.tabs || []) {
        const own = [[[plain(t.label)], 4, 3], [[plain(t.words || '')], 2, 2]];
        const theirs = [[names, 2, 2], [does, 1, 1], [rest, 1, 1]];
        let ts = 0, mine = false;
        for (const w of ws) {
          const a = wordScore(w, own), b = wordScore(w, theirs);
          if (!a && !b) { ts = 0; break; }
          if (a) mine = true;
          ts += Math.max(a, b);
        }
        // (Bug hunt 2, BH2-013) weak: some word typed starts no word of the tab or its page, it is only inside one
        // ("lex" inside "plexus"): an item named exactly as typed then comes first (main.js).
        const starts = [t.label, t.words, p.name, p.menu, p.job, p.does].map(x => plain(x || '')).join(' ').split(/\s+/);
        const weak = ws.some(w => !starts.some(x => x.startsWith(w)));
        if (ts && mine) out.push({ kind: 'tab', page: p.id, pageName: p.name, menu: p.menu || p.name, tab: t.id, label: t.label, key: t.key || p.id, inside: t.inside || null, score: ts, weak, order: order });
        order++;
      }
    }
    // Best first; on a tie the page before its tabs, then the list's own order.
    return out.sort((a, b) => b.score - a.score || (a.kind === b.kind ? 0 : a.kind === 'page' ? -1 : 1) || a.order - b.order);
  }

  // Items from the game data search (PantheonGameData.search's hits), for the "Go to" box: only those whose name holds
  // every word typed (the game data search also finds words in descriptions: "rhino" finds helmets made for Rhino).
  // The ones owned first (asked: "Owned first"), each with what the account says of it; then the name that is the text,
  // starts with it, or has a word starting with it; gear before mods, mods before resources, blueprints and skins; the
  // shorter name. owned: Map of game id -> { rank, mastered }. Returns at most limit: [{ row, owned }].
  const KIND_ORDER = [/^(Warframe|Primary|Secondary|Melee|Companion|Archwing|Arch-gun|Arch-melee|Necramech|Amp|Sentinel|Kitgun|Zaw)/i, /^(Mod|Arcane|Focus)/i, /^(Relic|Resource|Enemy|Fish|Gem)/i, /^Blueprint/i];
  const kindRank = c => { const i = KIND_ORDER.findIndex(r => r.test(String(c || ''))); return i < 0 ? KIND_ORDER.length : i; };
  function items(hits, owned, limit, query) {
    const have = owned instanceof Map ? owned : new Map(), ws = wordsOf(query || '');
    const out = [];
    (hits || []).forEach((row, order) => {
      const name = plain(String(row.name).replace(/<[^>]+>\s*/g, ''));
      let score = 0;
      if (ws.length) {
        const whole = ws.join(' ');
        for (const w of ws) { const s = wordScore(w, [[[name], 4, 0], [name.split(/[\s\-]+/), 3, 2]]); if (!s) return; score += s; }
        if (name === whole) score += 10;
      }
      const C = global.PantheonCodex;
      out.push({ row, owned: have.get(row.id) || (C && C.idOf ? have.get(C.idOf(row.id)) : null) || null, score, kind: kindRank(row.category), len: name.length, order });
    });
    out.sort((a, b) => (b.owned ? 1 : 0) - (a.owned ? 1 : 0) || b.score - a.score || a.kind - b.kind || a.len - b.len || a.order - b.order);
    // One of each name and kind (the game data has three mods called Serration); the owned one is the one kept.
    const seen = new Set(), kept = [];
    for (const x of out) { const k = plain(x.row.name) + '|' + x.row.category; if (seen.has(k)) continue; seen.add(k); kept.push(x); }
    return kept.slice(0, limit == null ? 5 : limit).map(x => ({ row: x.row, owned: x.owned }));
  }

  // What the arsenal says of each owned thing: game id -> { rank, mastered } (the highest rank of its copies, and
  // mastered when any copy is).
  // (Index plan, the one rule) Given the account, each held thing's copy by PantheonProgress.copyOf (ids by the one id
  // rule, a modular thing under its main part too); given only the arsenal list (or with no progress.js), from it.
  function ownedMap(accountOrArsenal) {
    const out = new Map(), P = global.PantheonProgress, C = global.PantheonCodex;
    const key = id => (C && C.idOf ? C.idOf(id) : id);
    const account = accountOrArsenal && !Array.isArray(accountOrArsenal) && typeof accountOrArsenal === 'object' ? accountOrArsenal : null;
    const arsenal = account ? account.arsenal : accountOrArsenal;
    for (const a of Array.isArray(arsenal) ? arsenal : []) {
      if (!a || !a.type) continue;
      for (const id of a.picture && a.picture !== a.type ? [a.type, a.picture] : [a.type]) {
        const k = key(id), was = out.get(k), rank = Number(a.rank) || 0;
        out.set(k, { rank: was ? Math.max(was.rank, rank) : rank, mastered: !!(a.mastered || (was && was.mastered)) });
      }
    }
    if (account && P && P.copyOf) for (const [k, v] of out) { const c = P.copyOf(account, k); if (c && c.mastered) v.mastered = true; }
    return out;
  }

  // Saved builds: [{ kind: 'W' | 'F' | 'G', id, name, what (the item's name, when known), kindName }], best first.
  function builds(query, list) {
    const ws = wordsOf(query);
    if (!ws.length) return [];
    const out = [];
    (list || []).forEach((b, order) => {
      const levels = [[[plain(b.name)], 4, 3], [[plain(b.what || '')], 2, 2], [[plain(b.kindName || '')], 1, 1]];
      let score = 0;
      for (const w of ws) { const s = wordScore(w, levels); if (!s) return; score += s; }
      out.push({ build: b, score, order });
    });
    return out.sort((a, b) => b.score - a.score || a.order - b.order).map(x => x.build);
  }

  // The settings the search knows: name, the Settings tab it is on, the heading of its section there, more words.
  // Every tile of "Every switch at a glance" is here (a check in tests/js/search.tests.js), and a few more.
  const SETTINGS = [
    { name: 'Theme', tab: 'look', section: 'Theme', words: 'colour color look dark light skin' },
    { name: 'Background motion', tab: 'look', section: 'Background motion', words: 'dust halos animation reduce motion' },
    { name: 'Re-created game screens', tab: 'look', section: 'Re-created game screens', words: 'game look screens in game style' },
    { name: 'Performance', tab: 'look', section: 'Performance', words: 'effects frame rate cpu scaling pause speed' },
    { name: 'Icon and shortcuts', tab: 'look', section: 'Icon and shortcuts', words: 'desktop icon start menu shortcut keys' },
    { name: 'Own window', tab: 'window', section: 'Window', words: 'window app browser' },
    { name: 'Keep running when closed', tab: 'window', section: 'Window', words: 'tray background close keep running' },
    { name: 'Text size', tab: 'window', section: 'Window', words: 'font zoom bigger smaller text size' },
    { name: 'Game files', tab: 'data', section: 'Game files', words: 'ee.log eelog game log alecaframe lastdata inventory file folder path choose find not found' },
    { name: 'Things to keep', tab: 'data', section: 'Things to keep', words: 'keep protect guard do not sell' },
    { name: 'WARFRAME Wiki reading', tab: 'data', section: 'WARFRAME Wiki', words: 'wiki read tables' },
    { name: 'Trade prices', tab: 'data', section: 'Trade prices', words: 'market prices platinum warframe market' },
    { name: 'Warframe updates', tab: 'updates', section: 'Warframe updates', words: 'game updates patch launcher' },
    { name: 'Cephalon Metis', tab: 'ai', section: 'Cephalon Metis', words: 'assistant ask basic questions answers' },
    { name: 'Local AI', tab: 'ai', section: 'Local AI', words: 'ai assistant cephalon metis model ollama' },
    { name: 'Pantheon updates', tab: 'update', section: 'Update', words: 'pantheon update version auto update' }
  ];
  const SETTINGS_TABS = { look: 'Look', window: 'Window', data: 'Data and sites', updates: 'Warframe updates', ai: 'Cephalon Metis', update: 'Update', about: 'About', glance: 'All at a glance' };

  function settings(query) {
    const ws = wordsOf(query);
    if (!ws.length) return [];
    const out = [];
    SETTINGS.forEach((s, order) => {
      const levels = [[[plain(s.name)], 4, 3], [[plain(s.section)], 2, 2], [[plain(s.words), plain(SETTINGS_TABS[s.tab] || '')], 1, 1]];
      let score = 0;
      for (const w of ws) { const x = wordScore(w, levels); if (!x) return; score += x; }
      out.push({ setting: s, score, order });
    });
    return out.sort((a, b) => b.score - a.score || a.order - b.order).map(x => x.setting);
  }

  // (Plan 49, left for later, built 2026-12-17) More kinds: goals, quests, star chart nodes, Huginn's posts, and actions
  // typed as commands. Same rules as the rest: every word typed must be found, a name that starts with it first.
  // ranked: the entries of list whose levels hold every word, best first; tie(a, b) orders equal scores, then the list's.
  const SPLIT = /[\s\-:,.()–—/]+/;
  const nameLevels = name => { const n = plain(name); return [[[n], 4, 3], [n.split(SPLIT), 3, 2]]; };
  function ranked(query, list, levelsOf, tie) {
    const ws = wordsOf(query);
    if (!ws.length) return [];
    const out = [];
    (list || []).forEach((x, order) => {
      if (!x) return;
      const levels = levelsOf(x);
      let score = 0;
      for (const w of ws) { const s = wordScore(w, levels); if (!s) return; score += s; }
      out.push({ x, score, order });
    });
    return out.sort((a, b) => b.score - a.score || (tie ? tie(a.x, b.x) : 0) || a.order - b.order).map(r => r.x);
  }

  // Goals (Ganesha): [{ id, name, count, done }]; by the thing's name; the ones still to do before the finished.
  function goals(query, list) {
    return ranked(query, list, g => nameLevels(g.name).concat([[[g.done ? 'goal finished' : 'goal'], 1, 1]]), (a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0));
  }

  // Quests (Lugh's Quests tab, from the game data): [{ id, name, state: 'done' | 'started' | 'not started' }]; by name;
  // on a tie the started first, then those not started, then the finished.
  const QUEST_ORDER = { started: 0, 'not started': 1, done: 2 };
  function quests(query, list) {
    return ranked(query, list, q => nameLevels(q.name).concat([[['quest'], 1, 1]]), (a, b) => (QUEST_ORDER[a.state] || 0) - (QUEST_ORDER[b.state] || 0));
  }

  // Star chart nodes (Lugh's Star chart tab, from the game data): [{ id, name, planet }]; by the node's name, then its
  // planet ("earth" finds Earth's nodes after any node named Earth...). On a tie, by name.
  function nodes(query, list) {
    return ranked(query, list, n => nameLevels(n.name).concat([[[plain(n.planet || '')], 2, 2], [['node star chart'], 1, 1]]), (a, b) => String(a.name).localeCompare(String(b.name)));
  }

  // Huginn's posts: [{ id, title, kind, publishedAt, relevant }]; by words of the title; on a tie the newest first, a
  // post the player hid after the rest.
  function news(query, list) {
    return ranked(query, list, p => nameLevels(p.title).concat([[[plain(p.kind || '')], 1, 1]]),
      (a, b) => (a.relevant === false ? 1 : 0) - (b.relevant === false ? 1 : 0) || (Number(b.publishedAt) || 0) - (Number(a.publishedAt) || 0));
  }

  // Actions typed as commands ("refresh account", "theme dune"): [{ id, name, words }], by their name and words.
  function actions(query, list) {
    return ranked(query, list, a => nameLevels(a.name).concat([[plain(a.words || '').split(SPLIT), 2, 1]]));
  }

  // (Plan 49, left for later, 2026-12-18) Two actions every Pantheon has, in Go to and the Start menu's search alike;
  // main.js gives each its run. Close asks first (the page says so where it runs it).
  const COMMANDS = [
    { id: 'news-check', name: 'Check the news now', words: 'huginn check now news posts forum update notes hotfix', sub: 'Action · Huginn' },
    { id: 'quit', name: 'Close Pantheon', words: 'quit exit stop shut down end helper', sub: 'Action · asks first' }];

  // Whether Enter should run an action rather than open the best page or tab: every word typed is in the action's
  // name (not only its other words), and the best place was found by its words, not its name ("settings" opens the
  // page; "refresh account" runs the action).
  function actionFirst(query, place, action) {
    const ws = wordsOf(query);
    if (!ws.length || !action) return false;
    const levels = nameLevels(action.name);
    if (!ws.every(w => wordScore(w, levels) >= 3)) return false;
    return !place || place.score < 3 * ws.length;
  }

  // Whether a name is what was typed, letter for letter (case, accents, markup and extra spaces left out).
  function isExact(query, name) {
    const a = wordsOf(query).join(' ');
    return !!a && a === wordsOf(String(name == null ? '' : name).replace(/<[^>]+>\s*/g, '')).join(' ');
  }

  const api = { places, isExact, items, ownedMap, builds, settings, goals, quests, nodes, news, actions, actionFirst, COMMANDS, SETTINGS, SETTINGS_TABS, wordScore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonFinder = api;
})(typeof window !== 'undefined' ? window : globalThis);
