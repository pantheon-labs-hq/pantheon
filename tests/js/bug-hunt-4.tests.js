// Tests for the fixes of bug hunt 4 (2026-12-19): what was merged on 18 December (Kairos's game screens, the hover
// box cuts, lazy data, the stage fit, the trail band, page memory, the status speed pass), pressed and read again.
// Every account, build and page here is made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('bug hunt 4: ' + name, fn);
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  // The page's own scripts, as app/index.html loads them.
  const pageScripts = () => [...read('/index.html').matchAll(/<script src="\/?(js\/[^"?]+\.js)/g)].map(m => '/' + m[1]);

  // Sets globals for one test and puts them back after, the ones that were not there removed again.
  const withGlobals = (values, fn) => {
    const had = {};
    for (const k of Object.keys(values)) { had[k] = Object.prototype.hasOwnProperty.call(window, k) ? { v: window[k] } : null; window[k] = values[k]; }
    let tabs = null; try { tabs = localStorage.getItem('pantheon.subtabs'); } catch (e) { /* no storage */ }
    try { return fn(); } finally {
      for (const k of Object.keys(had)) { if (had[k]) window[k] = had[k].v; else delete window[k]; }
      try { if (tabs == null) localStorage.removeItem('pantheon.subtabs'); else localStorage.setItem('pantheon.subtabs', tabs); } catch (e) { /* no storage */ }
    }
  };

  // The keys of every object literal written in a source text, each object's keys in order: a key written twice in
  // one object is the earlier one thrown away without a word. Strings, template literals, comments and regular
  // expressions are stepped over; an object is a { after ( , = : [ ? or return.
  function repeatedKeys(s) {
    const out = [], stack = [];
    let i = 0, line = 1, prev = '';
    const keyAt = () => {
      let j = i; while (/\s/.test(s[j])) j++;
      const m = /^(?:'([^'\\]*)'|"([^"\\]*)"|([A-Za-z_$][\w$]*))\s*:(?!:)/.exec(s.slice(j, j + 200));
      return m ? (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) : null;
    };
    while (i < s.length) {
      const c = s[i];
      if (c === '\n') { line++; i++; continue; }
      if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
      if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); for (let k = i; k < e; k++) if (s[k] === '\n') line++; i = e + 2; continue; }
      if (c === "'" || c === '"') { i++; while (i < s.length && s[i] !== c) { if (s[i] === '\\') i++; i++; } i++; prev = 's'; continue; }
      if (c === '`') {
        i++; let depth = 0;
        while (i < s.length) { if (s[i] === '\\') { i += 2; continue; } if (s[i] === '\n') line++; if (s[i] === '`' && !depth) break; if (s[i] === '$' && s[i + 1] === '{') { depth++; i += 2; continue; } if (s[i] === '}' && depth) depth--; i++; }
        i++; prev = 's'; continue;
      }
      if (c === '/' && /^([(,=:[!&|?{};]|return|)$/.test(prev)) { i++; let cls = false; while (i < s.length && (s[i] !== '/' || cls)) { if (s[i] === '\\') i++; else if (s[i] === '[') cls = true; else if (s[i] === ']') cls = false; i++; } i++; prev = 'r'; continue; }
      if (c === '{' || c === '(' || c === '[') {
        const obj = c === '{' && /^([(,=:[?]|return)$/.test(prev);
        stack.push({ obj, keys: new Map() }); i++;
        if (obj) { const k = keyAt(); if (k) stack[stack.length - 1].keys.set(k, line); }
        prev = c; continue;
      }
      if (c === '}' || c === ')' || c === ']') { stack.pop(); i++; prev = c; continue; }
      if (c === ',') {
        const top = stack[stack.length - 1]; i++;
        if (top && top.obj) { const k = keyAt(); if (k) { if (top.keys.has(k)) out.push(line + ': ' + k); else top.keys.set(k, line); } }
        prev = ','; continue;
      }
      if (/\s/.test(c)) { i++; continue; }
      const w = /^[A-Za-z_$][\w$]*/.exec(s.slice(i, i + 60));
      if (w) { prev = w[0] === 'return' ? 'return' : 'w'; i += w[0].length; continue; }
      prev = c; i++;
    }
    return out;
  }

  // BH4-01. The Helminth screen's filled shard slot had its name ("Shard: gives. Remove shard") written over by a
  // second 'aria-label' key (null for a filled slot) when its hover box was cut: a screen reader heard only "button".
  T('no object in the page\'s scripts sets the same key twice (the filled Helminth shard slot kept no name)', () => {
    const made = repeatedKeys("const a = { x: 1, 'aria-label': 'A', y: f({ z: 2 }), 'aria-label': null }; const b = { s: '{ x: 1, x: 2 }', t: `${ { u: 1 }.u }` };");
    if (made.join() !== '1: aria-label') throw new Error('the reader itself is wrong: ' + made.join());
    const problems = [];
    const files = pageScripts().filter(f => f.indexOf('/vendor/') < 0);
    if (files.length < 40 || files.indexOf('/js/game-helminth.js') < 0) throw new Error('app/index.html lists ' + files.length + ' scripts');
    for (const f of files) for (const p of repeatedKeys(read(f))) problems.push(f + ':' + p);
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-02. Kairos's minute tick drew the whole page again, the game's screens included: a list being chosen from on
  // the Helminth screen closed, the keyboard left its button and the screens' particles moved, every minute.
  T('Kairos\'s minute leaves the game\'s screens as they are, draws the world tabs, and no redraw takes a list being chosen from', () => {
    const drawn = [], problems = [];
    const was = kairosWorldAsked;
    try {
      kairosWorldAsked = Date.now();
      withGlobals({ current: 'kairos', kairosRedraw: () => drawn.push('redraw') }, () => {
        for (const id of ['helminth', 'nightwave', 'refractory', 'archimedea', 'week']) {
          PantheonBlocks.rememberTab('kairos', id); drawn.length = 0; kairosMinute();
          const want = id === 'week' ? 1 : 0;
          if (drawn.length !== want) problems.push(id + ': drawn ' + drawn.length + ' times');
        }
      });
      const main = el('div', { id: 'main', 'data-view': 'kairos' }, el('select', {}, el('option', {}, 'A'), el('option', {}, 'B')));
      const swapped = [];
      document.body.append(main);
      try {
        withGlobals({ current: 'kairos', swapMain: () => swapped.push(1), renderKairos: () => [] }, () => {
          main.querySelector('select').focus();
          kairosRedraw();
          if (swapped.length) problems.push('drawn again while its list was being chosen from');
          main.querySelector('select').blur();
          kairosRedraw();
          if (swapped.length !== 1) problems.push('not drawn again once nothing was chosen');
        });
      } finally { main.remove(); }
    } finally { kairosWorldAsked = was; }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-03. Every drawing of a game screen made a new stage and watched its size; none was ever let go, so each
  // redraw left the old stage (pictures, particles) watched and kept.
  T('a game screen\'s stage taken off the page is no longer watched for its size', () => {
    const problems = [];
    for (const [file, watch, seen] of [['/js/game-helminth.js', 'ghFitWatch', 'ghFitSeen'], ['/js/calendar.js', 'calendarFitWatch', 'calendarFitSeen']]) {
      const src = read(file);
      const at = src.indexOf('const ' + watch + ' = ');
      const body = src.slice(at, src.indexOf(': null;', at));
      if (at < 0 || body.indexOf('isConnected') < 0 || body.indexOf(watch + '.unobserve(box)') < 0 || body.indexOf(seen + '.has(box)') < 0) problems.push(file + ': ' + watch + ' lets no stage go');
    }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-04. A row under "In Kairos" closed the taskbar's world list but left a world tab's list pinned open, and
  // with it the whole list, on top of Kairos.
  T('an "In Kairos" row unpins a world tab\'s list it closes', () => {
    const drawn = [];
    return withGlobals({ show: () => {}, current: 'muninn', worldTabsState: { pinned: 'fissures', held: 'fissures' }, worldTabsDraw: () => drawn.push(1) }, () => {
      const group = el('div', { class: 'desk-world open', id: 'deskWorld' }, el('button', { id: 'deskWorldBtn', 'aria-expanded': 'true' }));
      document.body.append(group);
      try {
        const box = deskWorldScreens(); group.append(box);
        box.querySelector('button.desk-world-screen[data-screen="nightwave"]').click();
        if (window.worldTabsState.pinned !== '' || window.worldTabsState.held !== '' || drawn.length !== 1) throw new Error('pinned ' + JSON.stringify(window.worldTabsState) + ', drawn ' + drawn.length);
        return true;
      } finally { group.remove(); }
    });
  });

  // BH4-05. After the game's screens moved to Kairos, Hermes still sent the player to Muninn for the invigorations
  // switch, and the assistant was told Kairos held only the world's times (not the Helminth and get_helminth).
  T('Hermes and the assistant place the Helminth and its invigorations in Kairos', () => {
    const problems = [], hermes = read('/js/hermes.js'), ceph = read('/js/cephalon.js');
    const inv = hermes.slice(hermes.indexOf("row(t1, 'Predicted invigorations"), hermes.indexOf('\n', hermes.indexOf("invOn ? 'on'")));
    if (!inv || /Muninn/.test(inv) || !/Kairos/.test(inv)) problems.push('Hermes: ' + inv.slice(0, 120));
    const k = ceph.slice(ceph.indexOf("cephalonDescribe('kairos'"), ceph.indexOf('\n', ceph.indexOf("cephalonDescribe('kairos'")));
    if (!/Helminth/.test(k) || !/get_helminth/.test(k) || !/Nightwave/.test(k)) problems.push('the assistant\'s Kairos: ' + k.slice(0, 120));
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-06. The trail switch said it "needs the two switches around it on"; since the colour and band settings came
  // between it and "Read the game's screen", the switches around it are those two settings.
  T('the trail switch names the two switches it needs', () => {
    const src = read('/js/heimdall.js'), at = src.indexOf("sw('liveTrail'"), line = src.slice(at, src.indexOf('\n', at));
    if (at < 0 || /around it/.test(line) || line.indexOf('Alerts over the game') < 0 || line.indexOf('Read the game') < 0) throw new Error(line.slice(-160));
    if (src.indexOf("sw('liveOverlay', 'Alerts over the game'") < 0 || src.indexOf("sw('liveScreen', 'Read the game\\'s screen'") < 0) throw new Error('the switches it names are not called that');
    return true;
  });

  // The lazy data's page lists (main.js is not loaded on this page): DATA_NEEDS read from the source.
  const dataNeedsOf = () => { const src = read('/js/main.js'), at = src.indexOf('const DATA_NEEDS = {'); return new Function('return ' + src.slice(at + 'const DATA_NEEDS = '.length, src.indexOf('\n};', at) + 2))(); };

  // BH4-07. Kairos's Helminth tab (infusions older than the infusion log) and Seshat's purchases (checked against the
  // inventory) read the account history, but only Muninn, Janus and Heimdall asked for it: opened first, they went
  // without (older infusions missing, no purchase checked).
  T('every page that reads the account history asks for it', () => {
    const needs = dataNeedsOf().history, problems = [];
    for (const page of ['muninn', 'janus', 'heimdall', 'kairos', 'seshat']) if (needs.indexOf(page) < 0) problems.push(page);
    // The readers: the Helminth panel (Kairos) and the purchases (Seshat) read accountHistory.
    const src = read('/js/main.js');
    const fn = name => { const at = src.indexOf('function ' + name + '('); return src.slice(at, src.indexOf('\nfunction ', at + 10)); };
    if (fn('helminthPanel').indexOf('accountHistory') < 0 || fn('pricedPurchases').indexOf('accountHistory') < 0) problems.push('(the readers moved: look again at who reads accountHistory)');
    if (read('/js/kairos.js').indexOf('helminthPanel(') < 0 || read('/js/seshat.js').indexOf('pricedPurchases(') < 0) problems.push('(Kairos or Seshat no longer draws them)');
    if (problems.length) throw new Error('not asking for the history: ' + problems.join(', '));
    return true;
  });

  // BH4-08. The history was keyed on accountLoadedFor, which moves at every mission's end when the game log is read
  // (its last mission is part of it): the whole history (some 0.5 MB) was read again after each mission, and the pages
  // showing it drawn twice. It is keyed on the account's reading now.
  T('the account history is read again for a new reading of the account, not after every mission', () => {
    const src = read('/js/main.js');
    const body = src.slice(src.indexOf('async function loadAccountHistory('), src.indexOf('\nfunction historyStamp('));
    const stampSrc = src.slice(src.indexOf('function historyStamp('), src.indexOf('\n', src.indexOf('function historyStamp(')));
    const problems = [];
    if (!/const stamp = historyStamp\(meta\);/.test(body) || !/lazyLoad\('history', stamp,/.test(body) || /stamp = accountLoadedFor/.test(body)) problems.push('loadAccountHistory is not keyed on historyStamp');
    const historyStamp = new Function(stampSrc + '\nreturn historyStamp;')();
    const meta = { key: 'madeup', importedAt: 1000, profileAt: 5 };
    if (historyStamp(meta) !== historyStamp(Object.assign({}, meta, { lastMission: 99 }))) problems.push('a mission changes the key');
    if (historyStamp(meta) === historyStamp(Object.assign({}, meta, { importedAt: 2000 })) || historyStamp(meta) === historyStamp(Object.assign({}, meta, { profileAt: 6 })) || historyStamp(meta) === historyStamp(Object.assign({}, meta, { key: 'other' }))) problems.push('a new reading or another account keeps the key');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-09. A new game build set the drop tables and DE's drops aside (read again when asked), but only show() asked:
  // an open Ganesha, Lachesis, Huginn or Mímir drew itself again without them ("Drop tables aren't downloaded yet")
  // until it was shown again.
  T('a new game build asks again for the data of every open page', () => {
    const src = read('/js/main.js'), problems = [];
    const at = src.indexOf('async function loadCatalogueNow('), body = src.slice(at, src.indexOf('\n}', at));
    if (!/const hadLazy = !!\(lazyLoads\.drops \|\| lazyLoads\.audit\);\s*dropIndex = null;/.test(body) || !/if \(hadLazy\) setTimeout\(dataNeedsOpen, 0\);/.test(body)) problems.push('loadCatalogueNow does not ask again');
    const fnAt = src.indexOf('function dataNeedsOpen('), fnSrc = src.slice(fnAt, src.indexOf('\n}', fnAt) + 2);
    const asked = [];
    const run = (deskOn, cur) => new Function('deskActive', 'desk', 'current', 'dataNeeds', fnSrc + '\ndataNeedsOpen();')(() => deskOn, { d: { stack: ['ganesha', 'lachesis', 'home'] } }, cur, id => asked.push(id));
    run(false, 'huginn');
    if (asked.join() !== 'huginn') problems.push('pages layout asked for ' + asked.join());
    asked.length = 0; run(true, 'home');
    if (asked.join() !== 'ganesha,lachesis,home') problems.push('desktop asked for ' + asked.join());
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-10. Huginn's "For you" was worked out once per account, goals and missions; opened before the drop tables
  // came, it listed the ingredients of resources that also drop (Fieldron's parts), and kept that list after.
  T('Huginn\'s "For you" is worked out again once the drop tables have come', () => {
    const src = read('/js/huginn.js'), at = src.indexOf('function huginnForYou('), fnSrc = src.slice(at, src.indexOf('\n}', at) + 2);
    const calls = [];
    const env = { account: { made: 'up' }, ganeshaGoals: [], accountMissions: [], accountLoadedFor: 'madeup|1', dropIndex: null };
    const run = r => new Function('account', 'ganeshaGoals', 'accountMissions', 'accountLoadedFor', 'dropIndex', 'kairosWanted', 'PantheonNews', 'PantheonPlay',
      fnSrc + '\nreturn huginnForYou(arguments[8]);')(env.account, env.ganeshaGoals, env.accountMissions, env.accountLoadedFor, env.dropIndex,
      () => { calls.push(env.dropIndex ? 'drops' : 'none'); return []; }, { forAccount: () => ({ list: calls.length }), accountIndex: () => ({}) }, undefined, r);
    const r = { read: [] };
    run(r); run(r);
    env.dropIndex = new Map(); run(r);
    if (calls.join() !== 'none,drops') throw new Error('worked out: ' + calls.join());
    return true;
  });

  // BH4-11. Janus said "No history yet" and Lachesis "Drop tables aren't downloaded yet" while the data was being read,
  // and kept saying it when the read failed (nothing said it failed, nothing tried again until the page was opened).
  T('a page says the data is being read, or could not be, instead of "none"', async () => {
    const src = read('/js/main.js'), problems = [];
    const block = src.slice(src.indexOf('const lazyLoads = {};'), src.indexOf('\n}', src.indexOf('function lazyState(')) + 2);
    const arrived = [];
    const make = new Function('lazyArrived', block + '\nreturn { lazyLoad, lazyState };');
    const L = make(name => arrived.push(name));
    if (L.lazyState('history', 'a') !== 'reading') problems.push('not asked yet: ' + L.lazyState('history', 'a'));
    let reads = 0;
    await L.lazyLoad('history', 'a', () => { reads++; return Promise.resolve([1]); });
    if (L.lazyState('history', 'a') !== 'ready' || L.lazyState('history', 'b') !== 'reading') problems.push('after a read: ' + L.lazyState('history', 'a') + ', another account ' + L.lazyState('history', 'b'));
    await L.lazyLoad('history', 'b', () => { reads++; return Promise.reject(new Error('made-up failure')); }).catch(() => {});
    if (L.lazyState('history', 'b') !== 'failed' || arrived.join() !== 'history,history') problems.push('after a failed read: ' + L.lazyState('history', 'b') + ', pages told ' + arrived.join());
    await L.lazyLoad('history', 'b', () => { reads++; return Promise.resolve([]); }).catch(() => {});
    if (reads !== 2) problems.push('read again at once after failing (' + reads + ' reads)');
    // The pages use it.
    const janus = src.slice(src.indexOf('function nornsTabs('), src.indexOf("'No history yet. It starts with your next inventory read.'"));
    if (!/lazyState\('history', historyNow\(\)\) === 'failed'/.test(janus) || !/Reading your account history/.test(janus)) problems.push('Janus says none while reading');
    const lach = src.slice(src.indexOf("lazyDeDropsThere() && lazyState('audit') === 'reading'"), src.indexOf("'Drop tables aren\\'t downloaded yet, so rewards"));
    if (!lach || !/Reading DE\\'s drop tables/.test(lach) || !/Couldn\\'t read DE\\'s drop tables/.test(lach)) problems.push('Lachesis says not downloaded while reading');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-12. "Show more" in Ebisu's and Muninn's long lists, pressed from the keyboard: the button was taken away with
  // the focus on it, so the focus fell to the page's start and the next Tab began again from the top.
  T('"Show more" pressed from the keyboard leaves the focus on the first item it added', () => {
    const box = document.createElement('div'); document.body.append(box);
    try {
      const items = Array.from({ length: 130 }, (_, i) => 'made-up item ' + i);
      growList(box, items, (t, i) => el('div', { class: 'bh4-item', 'data-i': String(i) }, t), { first: 60, step: 60 });
      const more = box.querySelector('.grow-more');
      if (!more) throw new Error('no Show more button');
      more.focus(); more.click();
      const f = document.activeElement;
      if (!f || f.getAttribute('data-i') !== '60') throw new Error('focus on ' + (f ? f.tagName + ' ' + (f.getAttribute('data-i') || f.className) : 'nothing'));
      if (box.querySelectorAll('.bh4-item').length !== 120) throw new Error('drawn ' + box.querySelectorAll('.bh4-item').length);
      // A click with the focus elsewhere (the list's own scroll) does not move it.
      const other = document.createElement('button'); document.body.append(other); other.focus();
      box.querySelector('.grow-more').click();
      const stayed = document.activeElement === other; other.remove();
      if (!stayed) throw new Error('the focus moved without the button having it');
      return true;
    } finally { box.remove(); }
  });

  // BH4-13. The hover-box cuts took the hover box from things the page still tells the player to hover: a check's
  // retake recipe ("Hover a check"), the advanced fight settings ("Hover a label"), a lesson's how-to ("Hover a
  // lesson") and which abilities carry a frame's tag (the tag list's note). Each has its hover box again.
  T('what a page tells you to hover has a hover box', () => {
    const problems = [];
    const has = (file, re, what) => { if (!re.test(read(file))) problems.push(what); };
    has('/js/hephaestus.js', /el\('li', \{ title: c\.recipe \? 'To take it again: ' \+ c\.recipe : ''/, 'a check\'s recipe');
    has('/js/thoth-colosseum.js', /el\('td', \{ title: t\.how,/, 'a lesson\'s how-to');
    has('/js/main.js', /el\('span', \{ title: x\.abilities\.join\(', '\),/, 'a tag\'s abilities');
    const h = read('/js/hephaestus.js'), at = h.indexOf('Hover a label for what it does.'), block = h.slice(h.lastIndexOf('enemyList, el(', at), at + 2500);
    const bare = (block.match(/el\('(?:span|label)', \{ class: 'dim', 'aria-description'/g) || []).length, titled = (block.match(/el\('(?:span|label)', \{ class: 'dim', title: /g) || []).length;
    if (at < 0 || bare || titled < 10) problems.push('the advanced labels (' + titled + ' with a hover box, ' + bare + ' without)');
    if (problems.length) throw new Error('no hover box: ' + problems.join(', '));
    return true;
  });

  // BH4-14. The hover-box cuts kept an icon's name as the rule, but many icon buttons lost it with their title: the
  // assistant's close and move marks, the guide's voice button, a mod's rank pips. A button that shows no words now
  // has its name (aria-label) in its hover box, read fresh each time; one with words of its own still has none.
  T('a button that shows no words is named by its hover box', () => {
    const made = [], add = (tag, attrs, text) => { const n = el(tag, attrs, text || ''); document.body.append(n); made.push(n); return n; };
    const over = n => { n.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); window.pantheonTipFlush(); return infoCard.isOpen() && infoCard.anchor() === n; };
    try {
      const problems = [];
      const close = add('button', { type: 'button', 'aria-label': 'Ask without the made-up card' }, '\u2715');
      if (!over(close) || close.dataset.tip !== 'Ask without the made-up card') problems.push('a symbol button has no name box');
      infoCard.hide();
      const pip = add('button', { type: 'button', 'aria-label': 'Rank 3' });
      if (!over(pip)) problems.push('an empty button has no name box');
      infoCard.hide();
      const mute = add('button', { type: 'button', 'aria-label': 'Mute the made-up voice' }, '\u{1F50A}');
      over(mute); infoCard.hide(); mute.setAttribute('aria-label', 'Turn the made-up voice on');
      if (!over(mute) || mute.dataset.tip !== 'Turn the made-up voice on') problems.push('a changed name is not read again: ' + mute.dataset.tip);
      infoCard.hide();
      const worded = add('button', { type: 'button', 'aria-label': 'Close the made-up panel' }, 'Close');
      if (over(worded)) problems.push('a button with words has a box');
      infoCard.hide();
      const titled = add('button', { type: 'button', 'aria-label': 'Made-up', title: 'A made-up explanation' }, '\u2699');
      if (!over(titled) || titled.dataset.tip !== 'A made-up explanation') problems.push('a title gives way to the name: ' + titled.dataset.tip);
      if (problems.length) throw new Error(problems.join('; '));
      return true;
    } finally { infoCard.hide(); made.forEach(n => n.remove()); }
  });

  // BH4-15. "Not counted yet: <names>" under an ability's numbers is a warning; why each is not counted was its hover
  // box, which the cuts took (the rule keeps a warning's details).
  T('why a mod is not counted yet is in the warning\'s hover box', () => {
    const src = read('/js/main.js');
    if (!/res\.unread\.length \? el\('p', \{ class: 'dim', title: res\.unread\.map\(u => u\.name \+ ': ' \+ u\.text/.test(src)) throw new Error('the reasons have no hover box');
    return true;
  });

  // BH4-16. A control's name for assistive tech must hold the words it shows (a voice user says what they see): the
  // header's "Pantheon" button was named "Home" only, and Hephaestus's "Vehicles" loadout tab "Archwing, Necramech and
  // K-Drive".
  T('the header button and the loadout tabs are named with the words they show', () => {
    const problems = [];
    const html = read('/index.html'), m = html.match(/<button[^>]*id="brandHome"[^>]*aria-label="([^"]*)"[^>]*>[\s\S]*?<\/svg>([^<]*)<\/button>/);
    if (!m || m[1].toLowerCase().indexOf(m[2].trim().toLowerCase()) < 0) problems.push('brandHome: ' + (m ? m[1] + ' / ' + m[2] : 'not found'));
    const src = read('/js/hephaestus-loadout.js'), at = src.indexOf("el('button', { class: 'lo-tab'"), part = src.slice(at, src.indexOf('onclick', at));
    const name = new Function('t', 'return ' + (part.match(/'aria-label': ([^\n]+),\s*$/) || [, "''"])[1] + ';');
    for (const t of [{ name: 'Archwing, Necramech and K-Drive', short: 'Vehicles' }, { name: 'Warframe and weapons', short: 'Warframe' }]) {
      const n = name(t);
      if (n.toLowerCase().indexOf(t.short.toLowerCase()) !== 0 || n.indexOf(t.name) < 0) problems.push('tab ' + t.short + ': ' + n);
    }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-17. A picture whose tip is the name shown beside it has no tip, but the name was looked for anywhere in the
  // words beside it: a Lex's picture beside "Lex Prime" (or a Braton's beside "Braton Vandal") lost its name.
  T('a picture keeps its name when only a longer name is beside it', () => {
    const made = [];
    const row = (...words) => { const pic = el('span', { role: 'img' }, ''), r = el('div', {}, pic, ...words); document.body.append(r); made.push(r); return pic; };
    try {
      const problems = [];
      if (tipSaysNothing(row(el('span', {}, 'Made-up Lex Prime'), el('span', {}, 'Rank 30')), 'Made-up Lex')) problems.push('beside a longer name: hidden');
      if (!tipSaysNothing(row(el('span', {}, 'Made-up Lex'), el('span', {}, 'Rank 30')), 'Made-up Lex')) problems.push('beside its own name: kept');
      if (!tipSaysNothing(row('Made-up Lex'), 'Made-up Lex')) problems.push('beside its name as plain words: kept');
      if (problems.length) throw new Error(problems.join('; '));
      return true;
    } finally { made.forEach(n => n.remove()); }
  });

  // BH4-20. A Kairos window on the desktop behind another stayed as it was drawn: kairosRedraw (the world's answers,
  // the minute, a checklist change) drew only while Kairos was the page in front.
  T('a Kairos window behind another is drawn again, minute and answers alike', () => {
    const asked = [], problems = [], had = desk.wins.kairos, was = kairosWorldAsked;
    try {
      desk.wins.kairos = { body: { childNodes: [1] } };
      kairosWorldAsked = Date.now();
      withGlobals({ current: 'muninn', deskActive: () => true, deskRedrawPages: ids => asked.push(ids.join()) }, () => {
        kairosRedraw();
        if (asked.join('|') !== 'kairos') problems.push('a redraw behind: ' + asked.join('|'));
        PantheonBlocks.rememberTab('kairos', 'week'); asked.length = 0; kairosMinute();
        if (asked.join('|') !== 'kairos') problems.push('the minute behind: ' + asked.join('|'));
        PantheonBlocks.rememberTab('kairos', 'helminth'); asked.length = 0; kairosMinute();
        if (asked.length) problems.push('the minute drew a game screen behind');
      });
      delete desk.wins.kairos; asked.length = 0;
      withGlobals({ current: 'muninn', deskActive: () => true, deskRedrawPages: ids => asked.push(ids.join()) }, () => { kairosRedraw(); kairosMinute(); });
      if (asked.length) problems.push('drawn with no Kairos window open');
    } finally { if (had) desk.wins.kairos = had; else delete desk.wins.kairos; kairosWorldAsked = was; }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH4-21. A long list drawn again (a switch, a new answer, the account read again) fell back to its first 60:
  // a player 300 tiles down Muninn's arsenal or an Ebisu shop lost the rest. A list with the same key (the list and
  // its search words) shows as many as before; new search words start again from 60.
  T('a long list drawn again shows as many as it showed before', () => {
    const items = Array.from({ length: 200 }, (_, i) => 'made-up ' + i), made = [];
    const draw = key => { const box = growList(el('div', {}), items, t => el('div', { class: 'bh4n-item' }, t), { keep: key }); document.body.append(box); made.push(box); return box; };
    try {
      const problems = [];
      const a = draw('bh4n|made-up list|');
      a.querySelector('.grow-more').click(); a.querySelector('.grow-more').click();
      if (a.querySelectorAll('.bh4n-item').length !== 180) problems.push('pressed twice: ' + a.querySelectorAll('.bh4n-item').length);
      const again = draw('bh4n|made-up list|');
      if (again.querySelectorAll('.bh4n-item').length !== 180) problems.push('drawn again: ' + again.querySelectorAll('.bh4n-item').length);
      const searched = draw('bh4n|made-up list|lex');
      if (searched.querySelectorAll('.bh4n-item').length !== 60) problems.push('a search: ' + searched.querySelectorAll('.bh4n-item').length);
      const plain = growList(el('div', {}), items, t => el('div', { class: 'bh4n-item' }, t));
      if (plain.querySelectorAll('.bh4n-item').length !== 60) problems.push('no key: ' + plain.querySelectorAll('.bh4n-item').length);
      const src = read('/js/main.js') + read('/js/ebisu.js');
      if (!/keep: 'muninn\|' \+ muninnView\.tab \+ '\|' \+ words/.test(src) || !/keep: 'ebisu\|' \+ tag/.test(src)) problems.push('Muninn or Ebisu passes no key');
      if (problems.length) throw new Error(problems.join('; '));
      return true;
    } finally { made.forEach(n => n.remove()); growListShown.clear(); }
  });

  // BH4-22. Mímir's "Show what changed" picks the drop-table changes for what this account farms, from its missions
  // with the gains the drop tables place elsewhere taken out (DE's drop tables). Opened before any page that reads
  // those, it used the missions as they were.
  T('Mímir\'s drop-table changes read DE\'s drop tables before picking what you farm', () => {
    const src = read('/js/main.js'), at = src.indexOf("drops.replaceChildren(...renderDropDiff(diff, dropInterest()));");
    const before = src.slice(src.lastIndexOf("const showDrops = el('button'", at), at);
    if (at < 0 || !/try \{ await loadAudit\(\); \} catch \(e\)/.test(before)) throw new Error('not read first');
    return true;
  });

  // BH4-23. The stage-fit guard took any quick return to the width before the last for a scrollbar's bounce and kept
  // the narrower width: a hand moving the window's edge out and back left the stage a few pixels short of its box
  // until the next resize. Once things are still, the box's width is tried once; a real bounce is kept narrower.
  T('a stage settles at its box\'s width after a hand\'s quick return, and a scrollbar\'s bounce still settles', () => {
    const F = window.PantheonStageFit, problems = [];
    // A hand: 1200, 1180, back to 1200 within a moment, then still.
    const hand = {};
    F.room(hand, 1200, 0); F.room(hand, 1180, 16);
    if (F.room(hand, 1200, 32) !== 1180) problems.push('the bounce is not held at first');
    if (F.room(hand, 1200, 400) !== 1200) problems.push('still short once still');
    // A scrollbar: the box's own width brings it back at once; after the one try it stays narrower.
    const bar = {}, seen = [];
    let w = 1000;
    for (let t = 0; t < 3000; t += 16) {
      const fit = F.room(bar, w, t);
      seen.push(fit);
      w = fit > 990 ? 983 : 1000;   // at 1000 the stage is tall enough for a scrollbar
    }
    const tail = seen.slice(-50);
    if (!tail.every(x => x === tail[0]) || tail[0] !== 983) problems.push('the scrollbar box ends at ' + tail[tail.length - 1] + ', moving: ' + !tail.every(x => x === tail[0]));
    const flips = seen.filter((x, i) => i && x !== seen[i - 1]).length;
    if (flips > 5) problems.push('flipped ' + flips + ' times');
    return problems.length ? 'got ' + problems.join('; ') : true;
  });

  // BH4-25. A video's title is cut to two lines on its card and to one in the mini player; the cuts took its hover
  // box, and a tip that repeats an element's own words is never shown. A tip whose words are cut off on screen is
  // shown now, and the titles carry it.
  T('a title cut off on screen has its whole title in a hover box', () => {
    const long = 'A made-up video title that is far too long to fit in the narrow box it is given here', made = [];
    const box = (width) => { const n = el('h3', { style: 'width:' + width + 'px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin:0; font-size:14px' }, long); document.body.append(n); made.push(n); return n; };
    try {
      const problems = [];
      if (tipSaysNothing(box(120), long)) problems.push('cut off: no tip');
      if (!tipSaysNothing(box(4000), long)) problems.push('shown whole: a tip');
      const span = el('span', {}, 'Made-up words'); document.body.append(span); made.push(span);
      if (!tipSaysNothing(span, 'Made-up words')) problems.push('an inline element counted as cut off');
      const src = read('/js/videos.js');
      if ((src.match(/el\('h3', \{ class: 'vid-card-title', title: v\.title \|\| '' \}/g) || []).length !== 2 || !/class: 'vid-host-title', title: p\.title/.test(src)) problems.push('the video titles carry no tip');
      if (problems.length) throw new Error(problems.join('; '));
      return true;
    } finally { made.forEach(n => n.remove()); }
  });

  // Muninn's Focus tab (bug hunt 4, its review). With no Focus yet it said only "Focus: none"; with Focus it showed
  // the Overview's chart again and nothing of the unlocked ways, which (with each school's tree and the plan) are on
  // Hephaestus's Operator and Amp tab. It says why when empty, and points there, opening that tab even when
  // Hephaestus is already drawn on another (show() keeps a drawn page as it is).
  T('Muninn\'s Focus tab says why it is empty and opens Hephaestus\'s Operator tab', () => {
    const src = read('/js/main.js'), problems = [];
    if (!/'data-focus-none': '1' \}, 'No Focus school yet\. The Operator chooses one at the end of The Second Dream quest/.test(src)) problems.push('no words when empty');
    if (!/'data-focus-trees': '1' \}/.test(src) || !/onclick: muninnFocusToForge \}, 'Hephaestus\\'s Operator and Amp tab'\)/.test(src)) problems.push('no way to the trees');
    const at = src.indexOf('function muninnFocusToForge('), fn = src.slice(at, src.indexOf('\n}', at) + 2);
    const run = drawsOnShow => {
      const st = { tab: null, current: 'muninn' }, calls = [];
      new Function('show', 'redrawForge', 'st', fn.replace(/forgeOpenTab/g, 'st.tab').replace(/\bcurrent\b/g, 'st.current') + '\nmuninnFocusToForge();')(
        id => { calls.push('show:' + id); st.current = id; if (drawsOnShow) { calls.push('drawn on ' + st.tab); st.tab = null; } },
        () => { calls.push('redraw on ' + st.tab); st.tab = null; }, st);
      return calls.join(', ');
    };
    if (run(true) !== 'show:hephaestus, drawn on operator') problems.push('not drawn yet: ' + run(true));
    if (run(false) !== 'show:hephaestus, redraw on operator') problems.push('drawn already: ' + run(false));
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
})(window.PantheonTest);
// (2026-12-19, polish pass 2) A table drawn a batch at a time: rows in its tbody, the shared "Show more" outside the
// table (opts.moreIn), the count kept on a redraw (Seshat's spare arcanes). Made-up rows.
(function (T) {
  T('a table drawn in batches keeps its rows in the tbody and its "Show more" outside the table', () => {
    if (typeof growList !== 'function' || typeof el !== 'function') return true;
    const items = Array.from({ length: 50 }, (_, i) => 'made-up arcane ' + i), made = [];
    const draw = () => { const body = el('tbody'), more = el('div'), box = el('div', {}, el('table', {}, body), more);
      growList(body, items, t => el('tr', {}, el('td', {}, t)), { first: 20, step: 20, keep: 'polish2|made-up table', moreIn: more }); document.body.append(box); made.push(box); return { body, more }; };
    try {
      const a = draw();
      const ok1 = a.body.querySelectorAll('tr').length === 20 && !a.body.querySelector('.grow-more') && !!a.more.querySelector('.grow-more');
      a.more.querySelector('.grow-more').click();
      const ok2 = a.body.querySelectorAll('tr').length === 40 && !!a.more.querySelector('.grow-more');
      a.more.querySelector('.grow-more').click();
      const ok3 = a.body.querySelectorAll('tr').length === 50 && !a.more.querySelector('.grow-more');
      const b = draw();
      return ok1 && ok2 && ok3 && b.body.querySelectorAll('tr').length === 50;
    } finally { made.forEach(m => m.remove()); }
  });
})(window.PantheonTest);
