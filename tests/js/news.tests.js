// Tests for Huginn's page engine (app/js/engine/news.js) over made-up head lines.
'use strict';

(function (T) {
  const N = window.PantheonNews;
  const H = 3600000, D = 86400000;
  const now = Date.UTC(2026, 10, 20, 12, 0, 0);
  const posts = [
    { id: 'forum-1', source: 'pc-notes', kind: 'hotfix', title: 'Made-Up Update: Hotfix 45.0.1', publishedAt: now - 17 * H, relevant: true, versions: ['45.0.1'] },
    { id: 'forum-2', source: 'pc-notes', kind: 'update', title: 'Update 45: Made-Up Update', publishedAt: now - 2 * D, relevant: true, versions: ['45'] },
    { id: 'forum-3', source: 'announcements', kind: 'announcement', title: 'Made-Up Game is Nominated for an Award', publishedAt: now - 3 * D, relevant: false },
    { id: 'world-4', source: 'world', kind: 'news', title: 'Made-up in-game news', publishedAt: now - 5 * H, relevant: true, versions: [] }
  ];

  T('news: newest first; posts not about the game hidden unless asked for', () => {
    const a = N.filterPosts(posts, {}).map(p => p.id).join(','), b = N.filterPosts(posts, { leftOut: true }).length;
    return a === 'world-4,forum-1,forum-2' && b === 4;
  });
  T('news: source, kind and title words narrow the list (every word, any case)', () => {
    return N.filterPosts(posts, { source: 'pc-notes' }).length === 2 && N.filterPosts(posts, { kind: 'update' })[0].id === 'forum-2' &&
      N.filterPosts(posts, { q: 'HOTFIX made-up' }).map(p => p.id).join() === 'forum-1' && N.filterPosts(posts, { q: 'hotfix missing' }).length === 0;
  });
  T('news: list items next to each other become one list; unknown kinds read as paragraphs', () => {
    const g = N.groupBlocks([{ t: 'h', x: 'Changes:' }, { t: 'li', x: 'a' }, { t: 'li', x: 'b' }, { t: 'p', x: 'c' }, { t: 'li', x: 'd' }, { t: 'img', x: 'https://x/y.png' }, { t: 'odd', x: 'e' }, { t: 'p' }]);
    return g.length === 6 && g[1].t === 'ul' && g[1].items.join() === 'a,b' && g[3].items.join() === 'd' && g[4].t === 'img' && g[5].t === 'p';
  });
  T('news: an in-game news item opens the forum post or patch notes it links, when kept', () => {
    const heads = [{ id: 'forum-900001' }, { id: 'forum-900002', siteUrl: 'https://www.warframe.com/en/patch-notes/pc/99-0-1' }, { id: 'site-99x0x2' },
      { id: 'forum-900003', source: 'site-notes', versions: ['99'], publishedAt: 5 }, { id: 'forum-900004', source: 'announcements', versions: ['99.0.3'] },
      { id: 'forum-900005', source: 'pc-notes', versions: ['99.0.4.1'], publishedAt: 9 }];
    const w = (link, topic) => N.linkedPost({ id: 'world-x', source: 'world', link, topic }, heads);
    const a = w('https://forums.warframe.com/topic/900001-made-up-psa/?utm_medium=in-game');
    const b = w('https://forums.warframe.com/topic/900009-not-kept/');
    const c = w('', '900001');
    const d = w('https://www.warframe.com/en/patch-notes/pc/99-0-1');
    const e = w('https://www.warframe.com/patch-notes/pc/99-0-2');
    const f = w('https://www.warframe.com/en/news/made-up-sale');
    const g = N.linkedPost({ id: 'forum-900001', source: 'announcements', link: 'https://forums.warframe.com/topic/900001-made-up-psa/' }, heads);
    const h = w('https://www.warframe.com/en/patch-notes/pc/99-0-0'), i = w('https://www.warframe.com/en/patch-notes/pc/99-0-3'), j = w('https://www.warframe.com/en/patch-notes/pc/99-0-4');
    return a.id === 'forum-900001' && b.id === null && b.topic === '900009' && c.id === 'forum-900001' && d.id === 'forum-900002' && e.id === 'site-99x0x2' && f === null && g === null &&
      h.id === 'forum-900003' && i === null && j.id === 'forum-900005';
  });
  T('news: a post on warframe.com, the forum and the in-game news is one entry, with a tab for each copy', () => {
    const heads = [
      { id: 'forum-910001', source: 'site-notes', via: 'site', copies: ['site', 'forum'], title: 'Made-Up: Hotfix 98.0.1', publishedAt: 10, versions: ['98.0.1'] },
      { id: 'world-a', source: 'world', via: 'world', title: 'Made-Up: Hotfix 98.0.1', link: 'https://www.warframe.com/en/patch-notes/pc/98-0-1', publishedAt: 12 },
      { id: 'world-b', source: 'world', via: 'world', title: 'Hotfix 98.0.1 is out', link: 'https://forums.warframe.com/topic/910001-made-up-hotfix/', publishedAt: 11 },
      { id: 'forum-910002', source: 'announcements', via: 'feed', title: 'A made-up announcement', publishedAt: 9 },
      { id: 'world-c', source: 'world', via: 'world', title: 'A made-up sale', link: 'https://www.warframe.com/en/news/made-up-sale', publishedAt: 8 }
    ];
    const f = N.foldLinked(heads), one = f.find(h => h.id === 'forum-910001');
    const tabs = h => N.copyTabs(h).map(t => t.id).join();
    return f.map(h => h.id).join() === 'forum-910001,forum-910002,world-c' && one.gameNews.map(g => g.id).join() === 'world-b,world-a' && !heads[0].gameNews &&
      tabs(one) === 'site,forum,game' && tabs(heads[0]) === 'site,forum' && tabs({ via: 'site' }) === 'site' && tabs(f[1]) === 'forum' && tabs(f[2]) === '' &&
      tabs({ source: 'pc-notes', via: 'wayback', gameNews: [heads[2]] }) === 'forum,game' && tabs({ source: 'steam', via: 'steam' }) === '';
  });
  T('news: a version an edit replaced follows its own copy\'s tab, newest first, and the copy is marked latest', () => {
    const day = Date.UTC(2026, 11, 14, 12);
    const one = N.copyTabs({ source: 'pc-notes', via: 'feed', earlier: [{ copy: 'v1', of: 'forum', from: day, until: day + D }, { copy: 'v2', of: 'forum', from: day + D, until: day + 2 * D }] });
    const two = N.copyTabs({ source: 'site-notes', via: 'site', copies: ['site', 'forum'], gameNews: [{ id: 'w' }], earlier: [{ copy: 'forum.v1', of: 'forum', from: day, until: day + D }, { copy: 'v1', of: 'site', from: day, until: day + D }, { copy: '../x', of: 'site', from: day }] });
    return one.map(t => t.id).join() === 'forum,old-v2,old-v1' && one[0].label === 'Forum (latest)' && one[1].label === 'Version of Dec 15' && one[2].earlier.copy === 'v1' &&
      two.map(t => t.id).join() === 'site,old-v1,forum,old-forum-v1,game' && two[1].label === 'warframe.com · Version of Dec 14' && two[2].label === 'Forum (latest)' &&
      N.copyTabs({ source: 'pc-notes', via: 'feed' })[0].label === 'Forum' && N.copyTabs({ source: 'pc-notes', via: 'feed', earlier: { copy: 'v1', of: 'forum', from: day } }).map(t => t.id).join() === 'forum,old-v1' &&
      new Set(N.copyTabs({ source: 'pc-notes', via: 'feed', earlier: [{ copy: 'v1', of: 'forum', from: day }, { copy: 'v2', of: 'forum', from: day + H }, { copy: 'v3', of: 'forum', from: day + H }] }).map(t => t.label)).size === 4 &&
      /Version of Dec 14, \d/.test(N.copyTabs({ source: 'pc-notes', via: 'feed', earlier: [{ copy: 'v1', of: 'forum', from: day }, { copy: 'v2', of: 'forum', from: day + H }] })[1].label);
  });
  T('news: relative times in plain words', () => {
    return N.relative(now + 30000, now) === 'now' && N.relative(now + 3 * H + 20 * 60000, now) === 'in 3 h 20 min' && N.relative(now - 2 * D, now) === '2 days ago' &&
      N.relative(now - 45 * 60000, now) === '45 min ago' && N.relative(now + 2 * H, now) === 'in 2 h';
  });
  T('news: an open window says how long it lasts; a coming one says when; reasons read plainly', () => {
    const open = N.windowText({ from: now - H, to: now + 2 * H, reason: 'announced', text: 'November 20th at 2 p.m. ET', title: 'Made-Up Operation' }, now);
    const coming = N.windowText({ from: now + 3 * D, to: now + 3 * D + 3 * H, reason: 'new game build', text: '2026.11.20' }, now);
    return open === 'Watching closely for the next 2 h: announced "November 20th at 2 p.m. ET" in "Made-Up Operation"' && coming === 'Watching closely in 3 days: a new game build (2026.11.20)';
  });
  // ---------- N-B: structure, releases, names ----------
  T('news: headings sort into additions, changes, fixes, known issues or a topic (DE\'s own words)', () => {
    const k = N.sectionKind;
    return k('Additions:') === 'additions' && k('Market Additions') === 'additions' && k('NEW GAMEMODE: THE ICEBIND') === 'additions' && k('Changes:') === 'changes' &&
      k('Quality of Life (QoL) Changes') === 'changes' && k('Performance & Optimizations') === 'changes' && k('Top Fixes:') === 'fixes' && k('Script Error Fixes') === 'fixes' &&
      k('Known Issues') === 'known' && k("Narin's Crest") === 'topic';
  });
  T('news: a post splits into sections at its headings; lines before the first heading are the intro; "Known Issue:" lines are marked', () => {
    const s = N.sections([{ t: 'img', x: 'https://x/a.png' }, { t: 'p', x: 'Hello.' }, { t: 'h', x: 'Fixes:' }, { t: 'li', x: 'Fixed a crash.' }, { t: 'li', x: 'Known Issue: still crashes.' },
      { t: 'h', x: 'Changes:' }, { t: 'p', x: 'Tuned.' }]);
    return s.length === 3 && s[0].kind === 'intro' && s[0].lines[0].x === 'Hello.' && s[1].title === 'Fixes' && s[1].kind === 'fixes' && s[1].lines.length === 2 &&
      s[1].lines[1].known === true && s[1].lines[0].li === true && s[2].lines[0].li === false;
  });
  T('news: versions compare part by part; a post\'s release is major.minor ("Update 44" = 44.0)', () => {
    const rk = (v, kind) => N.releaseKey({ source: 'pc-notes', kind: kind || 'hotfix', versions: v });
    return N.compareVersions('44.1.10', '44.1.9') > 0 && N.compareVersions('44.1.4.1', '44.1.4') > 0 && N.compareVersions('44.1', '44.1.0') === 0 &&
      rk(['44.1.4', '44.1.4.1']) === '44.1' && rk(['44'], 'update') === '44.0' && rk(['43.5']) === '43.5' && rk([]) === null && N.releaseKey({ source: 'world', versions: ['44.1'] }) === null;
  });
  T('news: releases group an update with its hotfixes (in version order), newest first; a release with no update post is named from its hotfixes', () => {
    const P = (id, title, kind, v, at) => ({ id, source: 'pc-notes', title, kind, versions: v, publishedAt: at });
    const rels = N.releases([P('a', 'Update 44.1.0: Made-Up: The Thing', 'update', ['44.1.0'], 10), P('c', 'Made-Up: The Thing: Hotfix 44.1.10', 'hotfix', ['44.1.10'], 40),
      P('b', 'Made-Up: The Thing: Hotfix 44.1.9', 'hotfix', ['44.1.9'], 30), P('d', 'Made-Up Older: Hotfix 43.0.2', 'hotfix', ['43.0.2'], 5), { id: 'w', source: 'world', versions: [] }]);
    return rels.length === 2 && rels[0].key === '44.1' && rels[0].name === 'Made-Up: The Thing' && rels[0].posts.map(p => p.id).join() === 'a,b,c' && rels[0].from === 10 && rels[0].to === 40 &&
      rels[1].key === '43.0' && rels[1].update === null && rels[1].name === 'Made-Up Older';
  });
  T('news: DE\'s site copy of a note counts as patch notes (Releases, the PC notes filter); a note kept twice shows once, the forum\'s copy', () => {
    const P = (id, source, kind, v, at) => ({ id, source, title: 'Made-Up: Hotfix ' + v[0], kind, versions: v, publishedAt: at, relevant: true });
    const list = [P('forum-11', 'pc-notes', 'hotfix', ['46.0.1'], 10), P('site-46x0x1', 'site-notes', 'hotfix', ['46.0.1'], 9), P('forum-12', 'site-notes', 'hotfix', ['46.0.2'], 20)];
    const rels = N.releases(list);
    return rels.length === 1 && rels[0].posts.map(p => p.id).join() === 'forum-11,forum-12' && N.filterPosts(list, { source: 'pc-notes' }).length === 3 &&
      N.isPatchNotes({ source: 'site-notes' }) && !N.isPatchNotes({ source: 'world' });
  });
  T('news: words drop a trailing possessive and keep inner hyphens', () => {
    return N.tokens("Mirage's Hall, Zymos' trait, AX-52 and Lyon’s blessing.").map(t => t.w).join('|') === 'Mirage|Hall|Zymos|trait|AX-52|and|Lyon|blessing';
  });
  const rows = [
    { id: '/W/Mirage', name: 'Mirage', category: 'Warframe' }, { id: '/W/MiragePrime', name: 'Mirage Prime', category: 'Warframe' },
    { id: '/G/Zymos', name: 'Zymos', category: 'Secondary' }, { id: '/G/AX52', name: 'AX-52', category: 'Primary' },
    { id: '/M/Rush', name: 'Rush', category: 'Mod' }, { id: '/M/Sanctuary', name: 'Sanctuary', category: 'Mod' }, { id: '/R/Kuva', name: 'Kuva', category: 'Resource' },
    { id: '/Lotus/Types/Items/SongItems/RailSong', name: 'Railjack', category: 'Resource' }, { id: '/Lotus/Types/Keys/Made/UpKeyChainA', name: 'Lua', category: 'Quest or key' },
    { id: '/Lotus/Types/Keys/Made/UpKeyChain', name: 'The Made-Up Quest', category: 'Quest or key' }, { id: '/G/PvP/Zymos', name: 'Zymos', category: 'Secondary' },
    { id: '/B/MirageBlueprint', name: 'Mirage Blueprint', category: 'Blueprint' }, { id: 'x', name: 'Ab', category: 'Mod' }
  ];
  const abil = { abilities: { 'Hall of Mirrors': { frame: 'Mirage' }, 'Rush': { frame: 'Nobody' } } };
  const idx = N.nameIndex(rows, abil);
  T('news: the name index leaves out songs, quest parts, Conclave copies, blueprints and names under 3 letters; abilities join their frame', () => {
    const names = [...idx.byFirst.values()].flat().map(e => e.name).sort().join('|');
    const hall = idx.byFirst.get('Hall')[0];
    return names === 'AX-52|Hall of Mirrors|Kuva|Mirage|Mirage Prime|Rush|Sanctuary|The Made-Up Quest|Zymos' && hall.id === '/W/Mirage' && hall.frame === 'Mirage' &&
      idx.byFirst.get('Zymos')[0].id === '/G/Zymos' && idx.byFirst.get('Mirage')[0].name === 'Mirage Prime';
  });
  T('news: names are found longest first, case as written; a one-word name used as a plain word, or run into a longer capitalised name, is not taken', () => {
    const plain = N.plainWords(['They rush in.']);
    const f = t => N.findNames(t, idx, plain).map(n => n.name).join('|');
    return f("Fixed Mirage Prime's Hall of Mirrors and Zymos' trait on AX-52.") === 'Mirage Prime|Hall of Mirrors|Zymos|AX-52' && f('Rush is fixed.') === '' &&
      f('Fixed Kuva drops in Sanctuary Onslaught.') === 'Kuva' && f('Kuva Lich fixes.') === '' && f('mirage and kuva') === '' && f('The Made-Up Quest is done.') === 'The Made-Up Quest';
  });
  T('news: a release read by item: abilities fold into their frame, a name counts once per line, lines carry version, section and kind', () => {
    const posts = [
      { id: 'forum-1', versions: ['45'], blocks: [{ t: 'h', x: 'Changes:' }, { t: 'li', x: "Mirage's Hall of Mirrors lasts longer; Mirage is happy." }, { t: 'li', x: 'Zymos fires faster.' }] },
      { id: 'forum-2', versions: ['45.0.1'], blocks: [{ t: 'h', x: 'Fixes:' }, { t: 'li', x: 'Fixed Hall of Mirrors clones.' }, { t: 'li', x: 'Known Issue: Zymos sound is quiet.' }] }
    ];
    const r = N.readRelease(posts, idx);
    const mir = r.items.find(i => i.id === '/W/Mirage'), zy = r.items.find(i => i.id === '/G/Zymos');
    return r.sections.length === 2 && r.items[0].id === '/W/Mirage' && mir.count === 2 && mir.also.join() === 'Hall of Mirrors' && mir.lines[1].version === '45.0.1' && mir.lines[1].kind === 'fixes' &&
      zy.count === 2 && zy.lines[1].kind === 'known' && zy.lines[0].section === 'Changes' && N.readRelease(posts, null).items.length === 0;
  });
  // ---------- N-D: what a release means for this account (made-up account) ----------
  T('news: a release for this account: goals, infused abilities, gear set up, fitted mods, ingredients and idle mods, closest first', () => {
    const posts = [{ id: 'forum-3', versions: ['47'], blocks: [{ t: 'h', x: 'Changes:' }, { t: 'li', x: 'Zymos: Critical Chance 20% → 24%' }, { t: 'li', x: "Mirage's Hall of Mirrors lasts longer." },
      { t: 'li', x: 'AX-52 fires faster.' }, { t: 'li', x: 'Sanctuary is stronger.' }, { t: 'li', x: 'Kuva drops more.' }, { t: 'li', x: 'Rush is cheaper.' }, { t: 'li', x: 'Mirage Prime looks shinier.' }] }];
    const read = N.readRelease(posts, idx);
    const account = { arsenal: [
      { type: '/G/AX52', name: 'AX-52', rank: 30, maxRank: 30, builds: [{ mods: [{ type: '/M/Rush' }, null], arcanes: [] }] },
      { type: '/W/Excal', name: 'Excalibur', rank: 12, maxRank: 30, builds: [], helminth: { ability: 'Hall of Mirrors', slot: 2 } }],
      mods: [{ type: '/M/Rush', copies: 2 }, { type: '/M/Sanctuary', copies: 1 }] };
    const mine = N.accountIndex(account, [{ id: '/G/Zymos', goal: true }, { id: '/R/Kuva', goal: false, count: 500 }]);
    const r = N.forAccount(read, mine), by = id => r.find(x => x.id === id);
    const kinds = x => x.reasons.map(y => y.kind).join(',');
    return r.map(x => x.name).join('|') === 'Zymos|AX-52|Mirage|Rush|Kuva|Sanctuary' && kinds(by('/G/Zymos')) === 'goal' && by('/G/Zymos').changes.length === 1 &&
      kinds(by('/W/Mirage')) === 'infused' && /infused Hall of Mirrors on Excalibur/.test(by('/W/Mirage').reasons[0].text) && kinds(by('/G/AX52')) === 'set' &&
      kinds(by('/M/Rush')) === 'fitted' && /fitted on AX-52/.test(by('/M/Rush').reasons[0].text) && kinds(by('/R/Kuva')) === 'needed' && /need 500/.test(by('/R/Kuva').reasons[0].text) &&
      kinds(by('/M/Sanctuary')) === 'mod' && by('/M/Sanctuary').weight === 1 && !by('/W/MiragePrime') && N.forAccount(read, N.accountIndex(null, [])).length === 0;
  });
  T('news: gear taken on recorded missions (Lachesis) comes first, the most used first; usage of gear not in the arsenal is ignored', () => {
    const posts = [{ id: 'forum-4', versions: ['48'], blocks: [{ t: 'h', x: 'Changes:' }, { t: 'li', x: 'Zymos fires faster.' }, { t: 'li', x: 'AX-52 fires faster.' }, { t: 'li', x: 'Mirage is shinier.' }] }];
    const read = N.readRelease(posts, idx);
    // A made-up account: two AX-52 copies (one used on 3 missions, one on 2), a Zymos used on 9, Mirage owned and never taken.
    const account = { arsenal: [{ id: 'a1', type: '/G/AX52', name: 'AX-52', rank: 30, maxRank: 30, builds: [] }, { id: 'a2', type: '/G/AX52', name: 'AX-52', rank: 5, maxRank: 30, builds: [] },
      { id: 'z1', type: '/G/Zymos', name: 'Zymos', rank: 30, maxRank: 30, builds: [] }, { id: 'm1', type: '/W/Mirage', name: 'Mirage', rank: 30, maxRank: 30, builds: [] }], mods: [] };
    const usage = [{ itemId: 'a1', missions: 3 }, { itemId: 'a2', missions: 2 }, { itemId: 'z1', missions: 9 }, { itemId: 'gone', missions: 40 }];
    const r = N.forAccount(read, N.accountIndex(account, [], usage)), by = id => r.find(x => x.id === id);
    return r.map(x => x.name).join('|') === 'Zymos|AX-52|Mirage' && by('/G/AX52').played === 5 && by('/G/AX52').reasons[0].kind === 'used' && /5 recorded missions/.test(by('/G/AX52').reasons[0].text) &&
      by('/G/Zymos').weight === 3 && by('/W/Mirage').weight === 2 && !by('/W/Mirage').reasons.some(x => x.kind === 'used');
  });
  T('news: an item\'s history over the kept releases, newest first; an ability comes with its frame; an item never named has none', () => {
    const rel = (key, at, lines) => ({ release: { key, name: 'Made-up ' + key, to: at }, read: N.readRelease([{ id: 'p' + key, versions: [key], blocks: [{ t: 'h', x: 'Changes:' }].concat(lines.map(x => ({ t: 'li', x }))) }], idx) });
    const reads = [rel('45.0', 1000, ['Zymos: Magazine 30 → 40', 'Hall of Mirrors lasts longer.']), rel('46.0', 2000, ['Zymos fires faster.']), rel('44.0', 500, ['AX-52 is louder.'])];
    const zy = N.itemHistory(reads, '/G/Zymos'), mir = N.itemHistory(reads, '/W/Mirage');
    return zy.map(h => h.key).join() === '46.0,45.0' && zy[1].changes.length === 1 && zy[1].changes[0].stat === 'Magazine' && zy[0].lines[0].x === 'Zymos fires faster.' &&
      mir.length === 1 && mir[0].also.join() === 'Hall of Mirrors' && N.itemHistory(reads, '/M/Rush').length === 0 && N.itemHistory(null, '/G/Zymos').length === 0;
  });
  T('news: wiki rows a newer release changed a number on are flagged; older releases, rows the table lacks and changes tied to nothing are not', () => {
    const rel = (key, at, lines) => ({ release: { key, name: 'Made-up ' + key, to: at }, read: N.readRelease([{ id: 'p' + key, versions: [key], blocks: [{ t: 'h', x: 'Changes:' }].concat(lines.map(x => ({ t: 'li', x }))) }], idx) });
    const reads = [rel('44.0', 500, ['Zymos: Magazine 10 → 20']), rel('45.0', 1500, ['Zymos: Magazine 30 → 40', 'AX-52: Reload 2s → 1.5s', 'Hall of Mirrors', 'Was: 50%', 'Now: 60%', 'Fixed a timer going from 5 to 0.']), rel('46.0', 2500, ['Zymos: Critical Chance 20% → 24%'])];
    const weapons = { '/G/Zymos': true };
    const tables = [{ key: 'weapon-attacks', name: 'Weapon attacks', readAt: 1000, match: c => weapons[c.id] ? c.name : null },
      { key: 'abilities', name: 'Warframe abilities', readAt: 1000, match: c => c.ability === 'Hall of Mirrors' ? c.ability : null },
      { key: 'enemies', name: 'Enemies', readAt: 1000, match: () => null }];
    const s = N.staleWiki(reads, tables);
    const wa = s.find(t => t.key === 'weapon-attacks'), ab = s.find(t => t.key === 'abilities');
    return s.length === 2 && wa.rows.length === 1 && wa.rows[0].label === 'Zymos' && wa.rows[0].changes.length === 2 && wa.rows[0].releases.map(r => r.key).join() === '45.0,46.0' &&
      ab.rows[0].label === 'Hall of Mirrors' && ab.rows[0].changes[0].to === 60 && N.staleWiki(null, tables).length === 0;
  });
  T('news: each change is dated by its own post, so an update read before its hotfix is not flagged; only damage numbers count for weapon attacks', () => {
    // A made-up release: the update (posted at 800) and its hotfix (1500); the table was read at 1000, between them.
    const posts = [{ id: 'u45', publishedAt: 800, versions: ['45'], blocks: [{ t: 'h', x: 'Changes:' }, { t: 'li', x: 'Zymos: Damage 30 → 40' }] },
      { id: 'h45', publishedAt: 1500, versions: ['45.0.1'], blocks: [{ t: 'h', x: 'Changes:' }, { t: 'li', x: 'Zymos: Impact 10 → 12' }] }];
    const reads = [{ release: { key: '45', name: 'Made-up 45', to: 1500, posts }, read: N.readRelease(posts, idx) }];
    const s = N.staleWiki(reads, [{ key: 'weapon-attacks', name: 'Weapon attacks', readAt: 1000, match: c => c.id === '/G/Zymos' ? c.name : null }]);
    const ds = ['Damage', 'Base damage', 'Impact', 'Radial Damage', 'Heat'].every(N.damageStat) && !['Critical Damage', 'Fire Rate', 'Magazine', 'Reload', 'Status Chance', 'Damage Falloff'].some(N.damageStat);
    return s.length === 1 && s[0].rows[0].changes.length === 1 && s[0].rows[0].changes[0].stat === 'Impact' && s[0].rows[0].releases[0].at === 1500 && ds;
  });
  // ---------- N-C: number changes, checked against the patch almanac ----------
  T('news: number changes are read in DE\'s three forms ("from 25 to 32", "20% → 24%", "Was / Now") with the stat, unit and buff or nerf', () => {
    const a = N.numberChanges('Base damage increased from 25 to 32.');
    const b = N.numberChanges('Critical Chance: 20% → 24%, Reload Time: 2.0s → 1.8s');
    const c = N.numberChanges('Status Duration: Was 1.5 / Now 2');
    const d = N.numberChanges("Increased Mirage's energy cost from 25 to 50", ['Mirage']);
    return a.length === 1 && a[0].stat === 'Base damage' && a[0].from === 25 && a[0].to === 32 && a[0].direction === 'up' && a[0].effect === 'buff' &&
      b.length === 2 && b[0].stat === 'Critical Chance' && b[0].unit === '%' && b[0].to === 24 && b[1].stat === 'Reload Time' && b[1].unit === 's' && b[1].from === 2 && b[1].to === 1.8 && b[1].effect === 'buff' &&
      c.length === 1 && c[0].stat === 'Status Duration' && c[0].from === 1.5 && c[0].to === 2 &&
      d.length === 1 && d[0].stat === 'energy cost' && d[0].effect === 'nerf';
  });
  T('news: version numbers, clock times and plain numbers are not number changes', () => {
    return N.numberChanges('Hotfix 44.1.3 -> 44.1.4 is out.').length === 0 && N.numberChanges('The event runs from 11:30 to 12:00 ET.').length === 0 &&
      N.numberChanges('Fixed 3 crashes and 25 typos.').length === 0 && N.numberChanges('Rank 5 > Rank 10').length === 0 && N.numberChanges('1,000 → 1,500 Credits')[0].to === 1500;
  });
  const ncPosts = [{ id: 'forum-9', versions: ['46'], blocks: [
    { t: 'h', x: 'Weapon Changes:' }, { t: 'li', x: 'Zymos: Critical Chance 20% → 24%, Reload 2s → 1.8s' },
    { t: 'h', x: 'Hall of Mirrors' }, { t: 'li', x: 'Clone Damage:' }, { t: 'li', x: 'Was: 50%' }, { t: 'li', x: 'Now: 60%' },
    { t: 'h', x: 'Other Changes' }, { t: 'li', x: 'AX-52 is reworked.' }, { t: 'li', x: 'Magazine 30 → 40.' },
    { t: 'h', x: 'Fixes' }, { t: 'li', x: 'Fixed a timer going from 5 to 0.' }] }];
  const ncRead = N.readRelease(ncPosts, idx);
  T('news: a release\'s number changes are tied to the name in the line, else the heading, else the line before; "Was" and "Now" lines join', () => {
    const ch = ncRead.changes;
    const zy = ncRead.items.find(i => i.id === '/G/Zymos');
    return ch.length === 5 && ch[0].id === '/G/Zymos' && ch[0].via === 'line' && ch[0].stat === 'Critical Chance' && ch[1].stat === 'Reload' && ch[1].effect === 'buff' &&
      ch[2].id === '/W/Mirage' && ch[2].ability === 'Hall of Mirrors' && ch[2].via === 'heading' && ch[2].stat === 'Clone Damage' && ch[2].from === 50 && ch[2].to === 60 && ch[2].unit === '%' &&
      ch[3].id === '/G/AX52' && ch[3].via === 'earlier line' && ch[3].stat === 'Magazine' && ch[3].version === '46' &&
      ch[4].id === null && ch[4].via === null && ch[4].effect === null && ch[4].kind === 'fixes' && ch[4].direction === 'down' && zy.changes.length === 2 &&
      N.changeText(ch[2]) === 'Hall of Mirrors: Clone Damage 50% → 60%' && N.changeText(ch[0]) === 'Critical Chance 20% → 24%' && N.numberText(0.1 + 0.2) === '0.3';
  });
  T('news: checked against the almanac: confirmed (20% = 0.2), other numbers, notes only (abilities, unchanged items), not checked, unannounced', () => {
    const alm = new Map([
      ['/G/Zymos', { name: 'Zymos', fields: [{ path: 'criticalChance', from: 0.2, to: 0.24 }, { path: 'reloadTime', from: 2, to: 1.7 }] }],
      ['/W/Mirage', { name: 'Mirage', fields: [{ path: 'health', from: 80, to: 90 }] }],
      ['/W/Other', { name: 'Made-Up Frame', fields: [{ path: 'health', from: 100, to: 150 }] }], ['/W/Quiet', { name: 'Quiet', fields: [] }]]);
    const r = N.checkChanges(ncRead.changes, alm, ncRead.items.map(i => i.id));
    const st = r.changes.map(c => c.check.state).join('|');
    const none = N.checkChanges(ncRead.changes, null);
    return st === 'confirmed|differs|notes only|notes only|not checked' && r.changes[0].check.field === 'criticalChance' && r.changes[1].check.fields.map(f => f.path).join() === 'reloadTime' &&
      r.changes[2].check.why === 'ability' && r.unannounced.length === 1 && r.unannounced[0].name === 'Made-Up Frame' &&
      r.summary.confirmed === 1 && r.summary.differs === 1 && r.summary.notesOnly === 2 && r.summary.notChecked === 1 && r.summary.unannounced === 1 &&
      none.changes.every(c => c.check.state === 'not checked') && none.unannounced.length === 0 && ncRead.changes[0].check === undefined;
  });
  T('gamedata: the almanac lists the numbers that changed in a changed entry (paths into lists too); text-only changes carry none', () => {
    const G = window.PantheonGameData;
    const before = { ExportWeapons: [{ uniqueName: '/G/Zymos', name: 'Zymos', criticalChance: 0.2, damagePerShot: [1, 2], description: 'a' }, { uniqueName: '/G/AX52', name: 'AX-52', description: 'old' }] };
    const after = { ExportWeapons: [{ uniqueName: '/G/Zymos', name: 'Zymos', criticalChance: 0.24, damagePerShot: [1, 3], description: 'a' }, { uniqueName: '/G/AX52', name: 'AX-52', description: 'new' }] };
    const d = G.diffFile(before, after);
    const z = d.changed.find(c => c.id === '/G/Zymos'), ax = d.changed.find(c => c.id === '/G/AX52');
    return d.changed.length === 2 && z.fields.map(f => f.path + ':' + f.from + '>' + f.to).join() === 'criticalChance:0.2>0.24,damagePerShot.1:2>3' && ax.fields.length === 0 &&
      G.numberFields({ a: { b: 1 }, c: 2 }, { a: { b: 1 }, c: 3, d: 4 }).map(f => f.path).join() === 'c';
  });
  T('news: a post\'s label is its kind and versions', () => {
    return N.label(posts[0]) === 'Hotfix 45.0.1' && N.label(posts[3]) === 'In-game news' && N.label({ kind: 'update', versions: ['44.1.4', '44.1.4.1'] }) === 'Update 44.1.4 + 44.1.4.1';
  });
  // ---------- N-E: what the news says is coming, for Kairos ----------
  T('news: upcoming news lists announced times once, in-game starts and ends, and coming windows, by time', () => {
    const H = 3600000, now = 1795000000000;
    const rows = [
      { id: 'forum-2', source: 'announcements', title: 'Update 45 coming', publishedAt: now - 2 * H, relevant: true, versions: [], link: 'https://forums.invalid/2', announced: [{ at: now + 26 * H, hasTime: true, text: 'Wednesday at 11am ET' }] },
      { id: 'forum-1', source: 'announcements', title: 'Update 45 dated', publishedAt: now - 30 * H, relevant: true, versions: [], announced: [{ at: now + 26 * H, hasTime: true, text: 'November 25 at 11am ET' }, { at: now - H, hasTime: true, text: 'past' }] },
      { id: 'forum-3', source: 'announcements', title: 'Merch sale', publishedAt: now - H, relevant: false, announced: [{ at: now + 5 * H, hasTime: true, text: 'Friday' }] },
      { id: 'world-a', source: 'world', title: 'Made-up event', publishedAt: now - 50 * H, startsAt: now + 3 * H, endsAt: now + 200 * H, announced: [] },
      { id: 'world-b', source: 'world', title: 'Far away', publishedAt: now - 50 * H, endsAt: now + 40 * 24 * H, announced: [] }
    ];
    const status = { active: [{ from: now - H, to: now + H, reason: 'new game build', text: 'madeup' }], windows: [
      { from: now - H, to: now + H, reason: 'new game build', text: 'madeup' }, { from: now + 25.5 * H, to: now + 29 * H, reason: 'announced', text: 'x', post: 'forum-2' },
      { from: now + 50 * H, to: now + 52 * H, reason: 'usual time', text: 'update' }] };
    const u = N.upcomingNews(rows, status, now);
    const kinds = u.items.map(i => i.kind + ':' + (i.post || ''));
    const ann = u.items.find(i => i.kind === 'announced');
    return JSON.stringify(kinds) === JSON.stringify(['starts:world-a', 'announced:forum-2', 'window:', 'ends:world-a']) && ann.name === 'Update 45 coming' && ann.also === 1 &&
      /Wednesday at 11am ET/.test(ann.detail) && u.watching.length === 1 && /usual time/.test(u.items[2].detail) && N.upcomingNews([], null, now).items.length === 0 &&
      N.upcomingNews(rows, status, now, 60).items.some(i => i.post === 'world-b');
  });
})(window.PantheonTest);
