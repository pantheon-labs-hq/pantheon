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
        if (ts && mine) out.push({ kind: 'tab', page: p.id, pageName: p.name, menu: p.menu || p.name, tab: t.id, label: t.label, key: t.key || p.id, inside: t.inside || null, score: ts, order: order });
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
      out.push({ row, owned: have.get(row.id) || null, score, kind: kindRank(row.category), len: name.length, order });
    });
    out.sort((a, b) => (b.owned ? 1 : 0) - (a.owned ? 1 : 0) || b.score - a.score || a.kind - b.kind || a.len - b.len || a.order - b.order);
    // One of each name and kind (the game data has three mods called Serration); the owned one is the one kept.
    const seen = new Set(), kept = [];
    for (const x of out) { const k = plain(x.row.name) + '|' + x.row.category; if (seen.has(k)) continue; seen.add(k); kept.push(x); }
    return kept.slice(0, limit == null ? 5 : limit).map(x => ({ row: x.row, owned: x.owned }));
  }

  // What the arsenal says of each owned thing: game id -> { rank, mastered } (the highest rank of its copies, and
  // mastered when any copy is).
  function ownedMap(arsenal) {
    const out = new Map();
    for (const a of arsenal || []) {
      if (!a || !a.type) continue;
      const was = out.get(a.type), rank = Number(a.rank) || 0;
      out.set(a.type, { rank: was ? Math.max(was.rank, rank) : rank, mastered: !!(a.mastered || (was && was.mastered)) });
    }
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
    { name: 'Things to keep', tab: 'data', section: 'Things to keep', words: 'keep protect guard do not sell' },
    { name: 'WARFRAME Wiki reading', tab: 'data', section: 'WARFRAME Wiki', words: 'wiki read tables' },
    { name: 'Trade prices', tab: 'data', section: 'Trade prices', words: 'market prices platinum warframe market' },
    { name: 'Warframe updates', tab: 'updates', section: 'Warframe updates', words: 'game updates patch launcher' },
    { name: 'Local AI', tab: 'ai', section: 'Local AI (Cephalon Metis)', words: 'ai assistant cephalon metis model' },
    { name: 'Pantheon updates', tab: 'update', section: 'Update', words: 'pantheon update version auto update' }
  ];
  const SETTINGS_TABS = { look: 'Look', window: 'Window', data: 'Data and sites', updates: 'Warframe updates', ai: 'Local AI', update: 'Update', about: 'About' };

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

  const api = { places, items, ownedMap, builds, settings, SETTINGS, SETTINGS_TABS, wordScore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonFinder = api;
})(typeof window !== 'undefined' ? window : globalThis);
