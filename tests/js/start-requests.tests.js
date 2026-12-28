// Tests for the page's start-up requests (2026-12-20): the catalogue's files are asked for at once and a catalogue read
// for a build the game data has since left is not kept (A); the accounts are read by one run at a time, an ask while
// one runs making exactly one more run after it (B). The parts are read from app/js/main.js and run here against
// made-up state, with the helper's answers given by hand: no helper, no network.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };   // (line ends as checked out)
  const src = read('/js/main.js');
  const slice = (from, to) => { const a = src.indexOf(from), b = a >= 0 ? src.indexOf(to, a) : -1; return a >= 0 && b > a ? src.slice(a, b + to.length) : ''; };
  const run = (code, scope, names) => new Function('S', 'with (S) { ' + code + '\nreturn { ' + names + ' }; }')(new Proxy(scope, { has: (t, k) => k in t }));
  const tick = () => new Promise(r => setTimeout(r, 0));
  const settle = async () => { for (let i = 0; i < 6; i++) await tick(); };

  // A: loadCatalogue and loadCatalogueNow, with the helper's file answers held until released.
  const catCode = slice('async function loadCatalogue() {', 'return catalogue;\n}');
  function catWorld() {
    const asked = [];
    const S = {
      dataStatus: null, catalogue: null, catalogueBuild: null, catalogueLoading: null, catalogueById: null, gameFiles: null,
      dropIndex: null, auditIndex: null, communityDrops: null, indexStatesMemo: null, namerModel: null, lazyLoads: {},
      LAZY_FILES: new Set(['Drops', 'DeDrops']), namesReady: Promise.resolve(),
      loadWiki: async () => ({ enemies: {} }),
      PantheonGameData: { buildCatalogue: files => [{ id: 'w', name: files.ExportWarframes.build }] },
      PantheonDrops: { enemyRows: () => [] },
      api: path => new Promise(res => asked.push({ path, answer: res })),
      updateAfterCatalogue: undefined, deskDataChanged: undefined, dataNeedsOpen: undefined   // (the page's, not run here)
    };
    S.fns = run(catCode, S, 'loadCatalogue');
    S.asked = asked;
    S.answerAll = build => { for (const a of asked.splice(0)) a.answer({ build, key: /key=([^&]+)/.exec(a.path)[1] }); };
    return S;
  }
  const status = build => ({ current: { build }, files: [{ key: 'ExportWarframes', ok: true }, { key: 'ExportWeapons', ok: true }, { key: 'ExportUpgrades', ok: true }, { key: 'Drops', ok: true }, { key: 'ExportBad', ok: false }] });

  T('start requests (A): the catalogue\'s files are asked for at once, not one after another', async () => {
    if (!catCode) return 'loadCatalogue not found in main.js';
    const S = catWorld();
    S.dataStatus = status('b1');
    const done = S.fns.loadCatalogue();
    await settle();
    if (S.asked.length !== 3) return 'asked ' + S.asked.length + ' before any answer, not 3';
    if (S.asked.some(a => /Drops|ExportBad/.test(a.path))) return 'asked a lazy or missing file';
    S.answerAll('b1');
    const cat = await done;
    return cat && cat[0].name === 'b1' && S.catalogueBuild === 'b1' && S.gameFiles.ExportUpgrades.build === 'b1' && S.catalogueLoading === null;
  });

  T('start requests (A): the game data moving to another build while the catalogue loads leaves the new build\'s catalogue, not the old one', async () => {
    if (!catCode) return 'loadCatalogue not found in main.js';
    const S = catWorld();
    S.dataStatus = status('b1');
    const first = S.fns.loadCatalogue();
    await settle();
    S.dataStatus = status('b2');                 // /api/gamedata says another build before the files come
    const second = S.fns.loadCatalogue();        // a page asks meanwhile: the new build's load
    await settle();
    if (S.asked.length !== 6) return 'asked ' + S.asked.length + ', not 3 + 3';
    // the new build's answers come first, then the old build's (the worst order)
    const b2 = S.asked.filter(a => /build=b2/.test(a.path)), b1 = S.asked.filter(a => /build=b1/.test(a.path));
    S.asked.length = 0;
    b2.forEach(a => a.answer({ build: 'b2' }));
    await second;
    b1.forEach(a => a.answer({ build: 'b1' }));
    const got = await first;
    await settle();
    if (S.asked.length) return 'asked again: ' + S.asked.map(a => a.path).join();
    return got[0].name === 'b2' && S.catalogue[0].name === 'b2' && S.catalogueBuild === 'b2' && S.gameFiles.ExportWarframes.build === 'b2';
  });

  T('start requests (A): the old build\'s files coming first still leave the new build\'s catalogue, read once', async () => {
    if (!catCode) return 'loadCatalogue not found in main.js';
    const S = catWorld();
    S.dataStatus = status('b1');
    const first = S.fns.loadCatalogue();
    await settle();
    S.dataStatus = status('b2');
    S.answerAll('b1');                           // the old build's files come; nobody has asked for b2 yet
    await settle();
    if (S.asked.length !== 3 || !S.asked.every(a => /build=b2/.test(a.path))) return 'b2 asked ' + S.asked.length;
    S.answerAll('b2');
    const got = await first;
    return got[0].name === 'b2' && S.catalogueBuild === 'b2' && S.gameFiles.ExportWeapons.build === 'b2';
  });

  // B: refreshAccounts (one run at a time, one queued) and loadAccounts, the run itself made up.
  const accCode = slice('async function loadAccounts()', "accountsSignature = ''; }");
  function accWorld() {
    const runs = [];
    const S = { accountsSignature: 'kept', refreshAccountsNow: null, accountsRun: null, accountsAgain: null, accountsForce: false, accountsReadData: false, api: () => Promise.resolve() };
    S.refreshAccountsNow = () => new Promise(res => runs.push({ res, force: S.accountsForce, startSig: S.accountsSignature }));
    // (the run's state lives in the made-up scope, to be read here)
    S.fns = run(accCode.replace(/async function refreshAccountsNow\(\) \{[\s\S]*$/, '').replace(/let accountsRun = null[^;]*;/, ''), S, 'loadAccounts, refreshAccounts');
    S.runs = runs;
    return S;
  }

  T('start requests (B): an ask while the accounts are read makes exactly one more reading after it, however many asks; none is dropped', async () => {
    if (!accCode || !/let accountsRun = null/.test(accCode)) return 'refreshAccounts not found in main.js';
    const S = accWorld();
    let ended = 0;
    S.fns.refreshAccounts().then(() => ended++);
    await settle();
    if (S.runs.length !== 1) return 'runs at first: ' + S.runs.length;
    for (let i = 0; i < 3; i++) S.fns.refreshAccounts().then(() => ended++);
    await settle();
    if (S.runs.length !== 1) return 'a second run started while the first ran';
    S.runs[0].res();
    await settle();
    if (S.runs.length !== 2 || ended !== 1) return 'after the first: runs ' + S.runs.length + ', ended ' + ended;
    S.runs[1].res();
    await settle();
    if (S.runs.length !== 2 || ended !== 4) return 'after the second: runs ' + S.runs.length + ', ended ' + ended;
    // and one asked when nothing runs starts at once
    S.fns.refreshAccounts();
    await settle();
    return S.runs.length === 3;
  });

  T('start requests (B): "read it all again" asked while a reading runs is done by the next run, which the running one cannot undo', async () => {
    if (!accCode || !/accountsForce/.test(accCode)) return 'loadAccounts not found in main.js';
    const S = accWorld();
    S.fns.refreshAccounts();
    await settle();
    const again = S.fns.loadAccounts();
    await settle();
    if (S.runs.length !== 1 || S.accountsForce !== true) return 'the force was not kept for the next run';
    S.accountsSignature = 'set by the first run';   // the running run ends by setting its signature
    S.runs[0].res();
    await settle();
    if (S.runs.length !== 2 || S.runs[1].force !== true) return 'the next run did not take the force';
    S.runs[1].res();
    await again;
    // the code that takes the flag is in refreshAccountsNow itself
    return /async function refreshAccountsNow\(\) \{\s*if \(accountsForce\) \{ accountsForce = false; accountsSignature = ''; \}/.test(src);
  });

  T('start requests (B): refreshData starts no second reading while the running one has still to look at the game data', () => {
    const body = slice('async function refreshData() {', '\n}');
    return /!\(accountsRun && !accountsReadData\)\) refreshAccounts\(\);/.test(body) &&
      /accountsReadData = true;[^\n]*\n\s*const signature = JSON\.stringify\(accountsStatus\)/.test(src) &&
      /if \(!accountsRun\) \{\s*accountsReadData = false;/.test(src);
  });

  // D: dom.js shared(), with a clock run by hand.
  const domSrc = read('/js/dom.js');
  const sharedCode = (() => { const a = domSrc.indexOf('const sharedInFlight = new Map();'), b = a >= 0 ? domSrc.indexOf('return sharedInFlight.get(key);\n}', a) : -1; return a >= 0 && b > a ? domSrc.slice(a, b + 'return sharedInFlight.get(key);\n}'.length) : ''; })();
  function sharedWorld() {
    const S = { clock: 1000 };
    S.Date = { now: () => S.clock };
    S.fns = run(sharedCode, S, 'shared, sharedKept');
    S.asks = 0;
    S.ask = (v, fail) => () => { S.asks++; return fail ? Promise.reject(new Error('no')) : Promise.resolve(v); };
    return S;
  }

  T('start requests (D): shared() without a keep asks again once the answer is in, as before; callers meanwhile share it', async () => {
    if (!sharedCode) return 'shared() not found in dom.js';
    const S = sharedWorld();
    const a = S.fns.shared('k', S.ask(1)), b = S.fns.shared('k', S.ask(2));
    if (a !== b || await a !== 1 || S.asks !== 1) return 'in flight not shared';
    await settle();
    const c = await S.fns.shared('k', S.ask(3));
    return c === 3 && S.asks === 2 && S.fns.sharedKept.size === 0;   // nothing kept for a key nobody asked to keep
  });

  T('start requests (D): with keepMs the answer serves callers for that long after it came, 5 s at most, and a failure is not kept', async () => {
    if (!sharedCode) return 'shared() not found in dom.js';
    const S = sharedWorld();
    if (await S.fns.shared('/api/world', S.ask('w1'), { keepMs: 5000 }) !== 'w1') return 'first';
    await settle();
    S.clock += 4000;
    if (await S.fns.shared('/api/world', S.ask('w2'), { keepMs: 5000 }) !== 'w1' || S.asks !== 1) return 'not kept for 4 s';
    S.clock += 1500;                                    // 5.5 s after the answer
    if (await S.fns.shared('/api/world', S.ask('w3'), { keepMs: 5000 }) !== 'w3' || S.asks !== 2) return 'kept past 5 s';
    await settle();
    S.clock += 6000;                                    // a caller asking for 60 s is held to 5
    if (await S.fns.shared('/api/world', S.ask('w4'), { keepMs: 60000 }) !== 'w4' || S.asks !== 3) return 'keep not capped at 5 s';
    await settle();
    S.clock += 10000;
    let failed = false;
    try { await S.fns.shared('/api/world', S.ask(null, true), { keepMs: 5000 }); } catch (e) { failed = true; }
    await settle();
    if (!failed) return 'failure not passed on';
    return await S.fns.shared('/api/world', S.ask('w5'), { keepMs: 5000 }) === 'w5' && S.asks === 5;
  });

  T('start requests (D): only the world view is kept, by both of its callers', () =>
    (read('/js/kairos.js').match(/shared\('\/api\/world', \(\) => api\('\/api\/world'\), \{ keepMs: 5000 \}\)/g) || []).length === 1 &&
    (read('/js/boosters.js').match(/shared\('\/api\/world', \(\) => api\('\/api\/world'\), \{ keepMs: 5000 \}\)/g) || []).length === 1 &&
    (src.match(/keepMs/g) || []).length === 0);

  // C: the first settings answer handed to the boosters once.
  T('start requests (C): the boosters take the start\'s settings answer once; any later ask goes to the helper', async () => {
    const code = slice('let settingsFirstAsk = null;', 'let settingsAskedOnce = false;');
    const load = slice('async function loadSettings() {', '\n}');
    // (2026-12-23, safe settings) The helper's note on a mended settings.json, taken with it: the start's answer draws it in
    // the status strip, a later answer without one clears it.
    const note = slice("let settingsNote = '';", 'spot.hidden = !settingsNote; }\n}');
    if (!code || !load || !note) return 'settingsAtStart or settingsNoteDraw not found in main.js';
    const spot = { textContent: '', hidden: true };
    let asks = 0;
    const S = { api: () => { asks++; return Promise.resolve({ settings: { n: asks }, settingsNote: asks === 1 ? 'mended' : undefined }); },
      document: { getElementById: id => id === 'settingsNote' ? spot : null }, el: () => null, settingsAskedOnce: false, userSettings: null, windowInfo: null,
      settingsLoaded: false, applyTheme: () => { }, drawTextSize: () => { }, cephalonMount: undefined };
    const f = run(code.replace('let settingsFirstAsk = null;', '') + '\n' + note + '\n' + load, Object.assign(S, { settingsFirstAsk: null }), 'settingsAtStart, loadSettings');
    const loading = f.loadSettings();
    const first = f.settingsAtStart();
    if (!first || (await first).settings.n !== 1 || asks !== 1) return 'not the start\'s answer';
    await loading;
    if (f.settingsAtStart() !== null) return 'handed twice';
    if (spot.textContent !== 'mended' || spot.hidden) return 'the start\'s note not drawn';
    await f.loadSettings();
    if (spot.textContent !== '' || !spot.hidden) return 'a later answer without a note did not clear it';
    // In the page the note is declared before loadSettings, which first runs at the end of main.js.
    const at = s => src.indexOf(s);
    if (!(at("let settingsNote = '';") < at('async function loadSettings() {') && at('async function loadSettings() {') < src.indexOf('\nloadSettings();'))) return 'settingsNote declared after loadSettings first runs';
    return asks === 2 && f.settingsAtStart() === null && /const first = typeof settingsAtStart === 'function' \? settingsAtStart\(\) : null;/.test(read('/js/boosters.js'));
  });

  // E: DE's profile asked only for an account with one read.
  T('start requests (E): DE\'s profile is asked for only when the account says one was read; a profile read later is asked on the next run', async () => {
    const dcSrc = read('/js/de-check-page.js');
    const a = dcSrc.indexOf('async function deCheckRun('), b = dcSrc.indexOf('\nfunction deCheckActiveFrame', a);
    if (a < 0 || b < 0) return 'deCheckRun not found';
    const asked = [];
    const S = { PantheonDeCheck: {}, deCheckState: {}, userSettings: {}, api: p => { asked.push(p); return Promise.resolve(null); } };
    const f = run(dcSrc.slice(a, b), S, 'deCheckRun');
    const inv = { made: 'up' };
    const meta = { key: 'a'.repeat(64) };
    if (await f.deCheckRun(meta, inv) !== inv || asked.length) return 'asked without a profile: ' + asked.join();
    if (await f.deCheckRun(Object.assign({}, meta, { profileAt: 1797700000000 }), inv) !== inv) return 'inventory not returned';
    return asked.length === 1 && /name=source-de-profile\.json/.test(asked[0]);
  });

  T('start requests (E): the Helminth logs are asked for together, and a log not there yet reads as none', () =>
    /const logOf = \(name, had\) => api\('\/api\/account\/file\?key=' \+ meta\.key \+ '&name=' \+ name\)\.then\(v => \(Array\.isArray\(v\) \? v : \[\]\), e => \{ if \(\/\\b404\\b\/\.test\(String\(e && e\.message\)\)\) return \[\];/.test(src)
    && /\[accountInfusionLog, accountFeedingLog\] = await Promise\.all\(\[logOf\('infusions\.json', accountInfusionLog\), logOf\('feedings\.json', accountFeedingLog\)\]\);/.test(src));
})(window.PantheonTest);
