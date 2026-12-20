// Tests for the one search of the "Go to" box (app/js/engine/finder.js, plan 49) and for the lists it searches: every
// page's tabs (engine/pages.js) and the settings, checked against the pages' own code so they cannot go stale.
// Items and builds are made up.
'use strict';

(function (T) {
  const F = window.PantheonFinder, P = window.PantheonPages;
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : null; };
  const top = (q, n) => F.places(q).slice(0, n || 1).map(r => r.kind === 'tab' ? r.page + '>' + r.tab : r.page).join(',');

  T('search (plan 49): a tab is found by what it is for or by its god name; the god name alone finds the page, not its tabs', () => {
    // "quests" is Lugh's Quests tab first (its own label beats the page's other words); "lugh quests" too; "lugh" the page only.
    return top('quests') === 'lugh>quests' && top('lugh quests') === 'lugh>quests' && F.places('lugh').every(r => r.kind === 'page')
      && top('adversaries') === 'lachesis>adversaries' && top('railjack') === 'hephaestus>railjack' && top('spiral') === 'kairos>spiral'
      && top('build') === 'hephaestus' && top('mimir') === 'mimir' && top('news settings') === 'huginn>settings'
      && top('missions adversaries') === 'lachesis>adversaries' && F.places('').length === 0 && F.places('zzqq').length === 0;
  });

  T('search (plan 49): a weapon view is found under Hephaestus\'s Weapon tab, with the name its tab is remembered by', () => {
    const d = F.places('damage')[0];
    return d.kind === 'tab' && d.page === 'hephaestus' && d.tab === 'damage' && d.inside === 'build' && d.key === 'hephaestus.weapon'
      && F.places('quests')[0].key === 'lugh' && F.places('quests')[0].inside === null;
  });

  T('search (plan 49): items owned come first (asked: "Owned first"), each with its rank and whether it is mastered; then the rest in the search\'s order', () => {
    const hits = [{ id: '/Made/Up/A', name: 'Gun A' }, { id: '/Made/Up/B', name: 'Gun B' }, { id: '/Made/Up/C', name: 'Gun C' }, { id: '/Made/Up/D', name: 'Gun D' }];
    const owned = F.ownedMap([{ type: '/Made/Up/C', rank: 30, mastered: true }, { type: '/Made/Up/B', rank: 12, mastered: false }, { type: '/Made/Up/B', rank: 20, mastered: false }]);
    const got = F.items(hits, owned, 3), none = F.items(hits, null, 2);
    // With the text typed: only names that hold it (the helmet is found by its description only); the owned one first,
    // then the name that is the text, then a blueprint.
    const rhinoHits = [{ id: '/Made/Up/Helmet', name: 'Arcane Thrak Helmet', category: 'Customs' }, { id: '/Made/Up/RhinoBp', name: 'Rhino Blueprint', category: 'Blueprint' },
      { id: '/Made/Up/Rhino', name: 'Rhino', category: 'Warframe' }, { id: '/Made/Up/RhinoPrime', name: 'Rhino Prime', category: 'Warframe' }];
    const rhino = F.items(rhinoHits, F.ownedMap([{ type: '/Made/Up/RhinoPrime', rank: 30, mastered: true }]), 5, 'rhino');
    return got.map(x => x.row.name).join() === 'Gun B,Gun C,Gun A' && got[0].owned.rank === 20 && !got[0].owned.mastered && got[1].owned.mastered && got[2].owned === null
      && none.map(x => x.row.name).join() === 'Gun A,Gun B' && F.items([], owned).length === 0
      && rhino.map(x => x.row.name).join() === 'Rhino Prime,Rhino,Rhino Blueprint' && F.items(rhinoHits, null, 5, 'thrak').map(x => x.row.name).join() === 'Arcane Thrak Helmet'
      && F.items([{ id: '/Made/Up/S1', name: 'Serration', category: 'Mod' }, { id: '/Made/Up/S2', name: 'Serration', category: 'Mod' }], F.ownedMap([{ type: '/Made/Up/S2', rank: 10 }]), 5, 'serration').map(x => x.row.id).join() === '/Made/Up/S2';
  });

  T('search (plan 49): saved builds are found by their name, their item and their kind; settings by their name and words', () => {
    const list = [{ kind: 'W', id: '1', name: 'Corpus crit', what: 'Braton Prime', kindName: 'Weapon build' }, { kind: 'F', id: '2', name: 'Tanky', what: 'Rhino', kindName: 'Warframe build' },
      { kind: 'G', id: '3', name: 'Braton helper', what: 'Carrier', kindName: 'Companion build' }];
    const b = q => F.builds(q, list).map(x => x.id).join();
    return b('braton') === '3,1' && b('rhino') === '2' && b('warframe build') === '2' && b('crit braton') === '1' && b('') === ''
      && F.settings('theme')[0].name === 'Theme' && F.settings('font')[0].name === 'Text size' && F.settings('tray')[0].name === 'Keep running when closed'
      && F.settings('ai')[0].tab === 'ai' && F.settings('zzqq').length === 0;
  });

  // The page code a page's tabs are written in.
  const FILES = { hephaestus: '/js/hephaestus.js', athena: '/js/athena.js', thoth: '/js/thoth.js', ganesha: '/js/ganesha.js', omoikane: '/js/omoikane.js', seshat: '/js/seshat.js',
    kairos: '/js/kairos.js', ebisu: '/js/ebisu.js', huginn: '/js/huginn.js', videos: '/js/videos.js', lugh: '/js/lugh.js', hermes: '/js/hermes.js', friends: '/js/friends.js',
    muninn: '/js/main.js', lachesis: '/js/main.js', janus: '/js/janus.js', mimir: '/js/main.js', settings: '/js/main.js' };
  const unq = s => s.replace(/\\'/g, '\'');

  T('search (plan 49): the list of tabs is the pages\' own: every tab the code makes is listed, and every listed tab is in the code', () => {
    const problems = [], files = {};
    for (const f of new Set(Object.values(FILES))) files[f] = read(f);
    // A tab in the code: { id: 'x', label: 'Y', followed by what a tab has (draw, titles or count).
    const inCode = {};
    for (const [f, src] of Object.entries(files)) {
      if (src == null) { problems.push(f + ' could not be read'); continue; }
      inCode[f] = new Set([...src.matchAll(/\{ id: '([a-z-]+)', label: '((?:[^'\\]|\\.)*)', (?:draw|titles|count)\b/g)].map(m => m[1] + '|' + unq(m[2])));
    }
    const listed = {};
    for (const [page, file] of Object.entries(FILES)) {
      for (const t of P.TABS[page] || []) {
        (listed[file] = listed[file] || new Set()).add(t.id + '|' + t.label);
        if (inCode[file] && !inCode[file].has(t.id + '|' + t.label)) problems.push(page + ': ' + t.id + ' "' + t.label + '" is not in ' + file);
      }
    }
    for (const [file, set] of Object.entries(inCode)) for (const k of set) if (!(listed[file] && listed[file].has(k))) problems.push(file + ': tab ' + k + ' is not listed in engine/pages.js');
    if (problems.length) throw new Error(problems.slice(0, 6).join('; '));
    return Object.keys(P.TABS).length === 18 && P.all().filter(p => p.tabs && p.tabs.length).length === 18;
  });

  T('search (plan 49): every switch on the Settings page is in the search\'s list, and each listed setting\'s section and tab are on that page', () => {
    const src = read('/js/main.js'), problems = [], heads = src + (read('/js/appupdate.js') || '');   // (the Update section is drawn by appupdate.js)
    const start = src.indexOf('const tiles = ['), end = src.indexOf('];', start);
    const tiles = [...src.slice(start, end).matchAll(/\['([^']+)', /g)].map(m => m[1]);
    const names = new Set(F.SETTINGS.map(s => s.name));
    for (const t of tiles) if (!names.has(t)) problems.push('the tile "' + t + '" is not in finder.js');
    const settingsTabs = new Set(P.TABS.settings.map(t => t.id));
    for (const s of F.SETTINGS) {
      if (!heads.includes("el('h2', {}, '" + s.section + "')")) problems.push(s.name + ': no section "' + s.section + '" on the Settings page');
      if (!settingsTabs.has(s.tab) || F.SETTINGS_TABS[s.tab] !== P.TABS.settings.find(t => t.id === s.tab).label) problems.push(s.name + ': tab ' + s.tab);
    }
    if (problems.length) throw new Error(problems.slice(0, 6).join('; '));
    return tiles.length >= 12;
  });
  // (Index plan, the one rule) Given the account, the "Go to" box's owned marks follow PantheonProgress: a built Zaw marks
  // its strike, and a thing sold after levelling it to the top still reads mastered (its XP). Ids made up.
  T('search: owned marks from the account follow the one rule (a modular thing under its main part; mastered by its XP)', () => {
    const acc = { arsenal: [{ type: '/Made/Up/ZawMelee', picture: '/Made/Up/Tip/StrikeA', rank: 12, mastered: false }, { type: '/Made/Up/GunA', rank: 30, mastered: false }],
      progress: { xp: [{ type: '/Made/Up/GunA', xp: 450000 }] } };
    const m = F.ownedMap(acc), old = F.ownedMap(acc.arsenal);
    return m.get('/Made/Up/Tip/StrikeA').rank === 12 && m.get('/Made/Up/ZawMelee').rank === 12 && old.get('/Made/Up/GunA').mastered === false && F.ownedMap(null).size === 0 &&
      F.items([{ id: '/Made/Up/Tip/StrikeA', name: 'Strike A', category: 'Secondary' }], m, 5, 'strike')[0].owned.rank === 12;
  });
})(window.PantheonTest);
