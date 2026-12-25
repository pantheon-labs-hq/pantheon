// Tests for an item's "Where to get it" in Mimir (2026-12-21, the owner: "arcane pistoleer" said "Reading the drop
// tables to see where it drops..." and never changed). main.js is not loaded on this page: its functions are read
// from the source and run with made-up state.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('Mimir drops: ' + name, fn);
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  const fnSrc = (src, head) => { const at = src.indexOf(head); if (at < 0) return ''; return src.slice(at, src.indexOf('\n}', at) + 2); };

  T('the drop tables arriving, or failing, change what Mimir draws again by (mimirSignature), so the opened item\'s panel leaves "Reading the drop tables"; the game data standing still otherwise', async () => {
    const src = read('/js/main.js');
    const lazy = src.slice(src.indexOf('const lazyLoads = {};'), src.indexOf('\n}', src.indexOf('function lazyState(')) + 2), sig = fnSrc(src, 'function mimirSignature() {');
    if (!lazy || !sig) return 'not found in main.js';
    const make = new Function('lazyArrived', 'let dataStatus = { current: { build: "b1" }, running: false, files: [{ key: "Drops", ok: true, bytes: 7 }] }, dropIndex = null, heimdallMatch = null, dropsMissing = false;\n' + lazy + '\n' + sig +
      '\nreturn { lazyLoad, mimirSignature, setDrops: v => { dropIndex = v; }, setMatch: v => { heimdallMatch = v; } };');
    const L = make(() => {});
    const s0 = L.mimirSignature();
    let done;
    const p = L.lazyLoad('drops', 'b1', () => new Promise(r => { done = r; }));
    const reading = L.mimirSignature();
    done(new Map()); L.setDrops(new Map()); await p;
    const ready = L.mimirSignature();
    L.setMatch({}); const matched = L.mimirSignature();
    const F = make(() => {});
    await F.lazyLoad('drops', 'b1', () => Promise.reject(new Error('made-up failure'))).catch(() => {});
    const failed = F.mimirSignature();
    const problems = [];
    if (s0 !== reading) problems.push('asking changed it');
    if (ready === reading) problems.push('the tables arriving did not change it');
    if (matched === ready) problems.push('the enemy matcher did not change it');
    if (failed === s0) problems.push('a failed read did not change it');
    // show('mimir') still draws again only when the signature changed (the opened item and the search stay).
    if (!/const sig = mimirSignature\(\);\s*if \(main\.dataset\.view === 'mimir' && main\.childNodes\.length && main\.dataset\.mimir === sig\) return;/.test(src)) problems.push('show(\'mimir\') no longer keys on mimirSignature');
    return problems.length ? problems.join('; ') : true;
  });

  T('a drop table read that never answers fails after its time (lazyTimed), so the panel ends in "couldn\'t be read" with Try again; a read that answers in time is given back; lazyGameFile\'s reads are timed', async () => {
    const src = read('/js/main.js'), body = fnSrc(src, 'function lazyTimed(');
    if (!body) return 'lazyTimed not found';
    const lazyTimed = new Function(body + '\nreturn lazyTimed;')();
    let err = null;
    await lazyTimed(new Promise(() => {}), 30, 'Reading Drops').catch(e => { err = e; });
    const ok = await lazyTimed(Promise.resolve(42), 1000, 'x');
    const file = fnSrc(src, 'async function lazyGameFile(');
    return err && /Reading Drops took longer than/.test(err.message) && ok === 42 && /lazyTimed\(api\(/.test(file) && /const LAZY_READ_MS = \d+;/.test(src) ? true : [err && err.message, ok].join(' ');
  });

  // (2026-12-22) A game data build whose drop tables were never downloaded gave an empty drop index, so every item
  // said "Doesn't drop". Now the pages know the tables are missing (dropsMissing), say so with Update game data now,
  // and read them once they are downloaded; "Doesn't drop" stays for an item the read tables don't list.
  T('drop tables never downloaded: dropsMissing is set (not an empty "nothing drops"), Where to get it and an enemy\'s What it drops say the tables aren\'t downloaded with Update game data now, and once downloaded they are read', async () => {
    const src = read('/js/main.js');
    const lazy = src.slice(src.indexOf('const lazyLoads = {};'), src.indexOf('\n}', src.indexOf('function lazyState(')) + 2);
    const parts = [fnSrc(src, 'async function lazyGameFile('), fnSrc(src, 'async function loadDrops('), fnSrc(src, 'function mimirSignature() {'), fnSrc(src, 'function dropTablesMissingPanel(')];
    if (!lazy || parts.some(p => !p)) return 'not found in main.js: ' + ['lazyGameFile', 'loadDrops', 'mimirSignature', 'dropTablesMissingPanel'].filter((n, i) => !parts[i]).join(', ');
    const make = new Function('api', 'let dataStatus = { current: { build: "b1" }, running: false, files: [] }, dropIndex = null, heimdallMatch = null, communityDrops = null, dropsMissing = false, catalogueBuild = "b1", asked = 0;\n' +
      'const lazyArrived = () => {}, loadCatalogue = async () => true, lazyTimed = p => p, LAZY_READ_MS = 1000, gameDataUpdateNow = () => { asked++; };\n' +
      'const PantheonDrops = { buildDropIndex: d => { const m = new Map(); if (d && d.relics) for (const r of d.relics) m.set(r, [{ kind: "Relic" }]); return m; }, markOnSale() {} };\n' +
      'const panelState = o => o;\n' + lazy + '\n' + parts.join('\n') +
      '\nreturn { loadDrops, mimirSignature, dropTablesMissingPanel, get: () => ({ dropIndex, dropsMissing, communityDrops, asked }), arrive: () => { dataStatus = { current: { build: "b1" }, running: false, files: [{ key: "Drops", ok: true, bytes: 7 }] }; } };');
    const L = make(async () => ({ relics: ['Made-up Relic Item'] }));
    const s0 = L.mimirSignature();
    await L.loadDrops();
    const missing = L.get(), s1 = L.mimirSignature();
    const panel = L.dropTablesMissingPanel('where it drops'); panel.retry();
    L.arrive(); await L.loadDrops();
    const after = L.get();
    // In the item page, the missing tables are said before "Doesn't drop" can be; an enemy's What it drops too.
    const page = fnSrc(src, 'function renderItemDetailNow(');
    const iMissing = page.indexOf("dropsMissing) {\n    parts.push(el('h3', {}, 'Where to get it'), dropTablesMissingPanel('where it drops'))".replace(/\n/g, src.indexOf('\r\n') >= 0 ? '\r\n' : '\n'));
    const iNone = page.indexOf("'Doesn\\'t drop.");
    const problems = [];
    if (!missing.dropsMissing) problems.push('a build without drop tables did not set dropsMissing');
    if (s1 === s0) problems.push('Mimir is not drawn again when the tables turn out missing');
    if (!/aren\u2019t downloaded/.test(panel.text) || panel.retryLabel !== 'Update game data now' || after.asked !== 1) problems.push('the panel does not say the tables aren\u2019t downloaded with Update game data now');
    if (after.dropsMissing || !after.dropIndex || !after.dropIndex.has('Made-up Relic Item')) problems.push('once downloaded, the tables were not read');
    if (iMissing < 0 || iNone < 0 || iMissing > iNone) problems.push('Where to get it does not say the tables are missing before "Doesn\'t drop"');
    if (!/!match && dropsMissing \? dropTablesMissingPanel\('what it drops'\)/.test(page)) problems.push('an enemy\'s What it drops does not say the tables are missing');
    // Ganesha's goals: a part with no source says the tables are missing, not "no drop table lists it".
    const gsrc = read('/js/ganesha.js'), gNo = fnSrc(gsrc, 'function ganeshaNoSource(');
    const noSource = gNo ? (missingNow => new Function('dropsMissing', 'const GANESHA_NO_SOURCE = "none known";\n' + gNo + '\nreturn ganeshaNoSource;')(missingNow)) : null;
    if (!noSource || !/aren\u2019t downloaded/.test(noSource(true)(false)) || noSource(false)(false) !== 'none known' || !/^No drop listed/.test(noSource(false)(true))) problems.push('Ganesha still says no source when the tables are missing');
    return problems.length ? problems.join('; ') : true;
  });
})(window.PantheonTest);
