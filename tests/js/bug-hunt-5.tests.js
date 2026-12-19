// Tests for the fixes of bug hunt 5 (2026-12-19): what landed after master 0213da4 (the EE.log ledger's quiet-ship
// digest, the light play sessions and "Where you played", the incremental evidence extract, page speed 3), read again.
// Every account, session and page here is made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('bug hunt 5: ' + name, fn);
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };   // (line ends as in the repository)
  // One function of a page script, by its name, as source text.
  const fnSrc = (src, name) => { const at = src.indexOf('function ' + name + '('); return at < 0 ? '' : src.slice(at, src.indexOf('\n}', at) + 2); };

  // BH5-01. Page speed 3 drew Ebisu's "Can buy now" and the Foundry a batch at a time, from the first batch again at
  // every redraw (a ware hidden, the stock or the news come, a Foundry tab clicked), so a player far down lost the rest.
  T('Ebisu\'s "Can buy now" and the Foundry keep as many as were shown when drawn again', () => {
    const ebisu = read('/js/ebisu.js'), foundry = read('/js/game-screens.js'), problems = [];
    if (!/hide\(c\)\),\s*\/\/[^\n]*\n\s*\{ keep: 'ebisu-can' \}\)/.test(ebisu)) problems.push('Ebisu\'s list passes no key');
    if (!/growList\(list, shown, foundryCard, \{ first: 40, step: 40, keep: 'foundry\|' \+ s\.tab \+ '\|' \+ s\.sort \+ '\|' \+ s\.words \}\)/.test(foundry)) problems.push('the Foundry passes no key');
    if (typeof growListShown === 'undefined') problems.push('growList keeps no count');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH5-02. Kairos's "Shops this rotation" was kept for the account, shop table, world and minute, but it also depends
  // on the news (the operations' shops, their ends), Acrithis's stock and the game build: a Kairos opened first drew it
  // before the news came, and kept that list for the rest of the minute.
  T('the shops this rotation are worked out again when the news, the stock or the game build come', () => {
    const src = fnSrc(read('/js/ebisu.js'), 'ebisuRotationSection');
    if (!src) throw new Error('no ebisuRotationSection');
    const env = { account: { made: 'up' }, accountInventory: {}, ebisuConfig: {}, ebisuShops: {}, boosterState: { world: {} }, huginnData: null, ebisuStock: null, catalogueBuild: 'b1', kept: null };
    let made = 0;
    const run = () => new Function('account', 'accountInventory', 'ebisuConfig', 'ebisuShops', 'boosterState', 'huginnData', 'ebisuStock', 'catalogueBuild', 'ebisuReport', 'PantheonShops', 'ebisuContext', 'env',
      'let ebisuRotationKept = env.kept;\n' + src + '\nconst r = ebisuRotationSection(null); env.kept = ebisuRotationKept; return r;')(
      env.account, env.accountInventory, env.ebisuConfig, env.ebisuShops, env.boosterState, env.huginnData, env.ebisuStock, env.catalogueBuild,
      () => ({}), { rotationAlerts: () => { made++; return []; } }, r => r, env);
    const problems = [];
    run(); run();
    if (made !== 1) problems.push('the same minute worked out ' + made + ' times');
    env.huginnData = { posts: [] }; run();
    if (made !== 2) problems.push('the news came and it was not worked out again');
    env.ebisuStock = { picks: [] }; run();
    if (made !== 3) problems.push('the stock came and it was not worked out again');
    env.catalogueBuild = 'b2'; run();
    if (made !== 4) problems.push('a new game build and it was not worked out again');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH5-03. "Where you played": an open box built its table two or three times on each redraw; a request on its way
  // when a reading landed was kept under the newer reading (its old rows stayed); and kept among the page's copies,
  // each box opened pushed the play sessions' and the ledger's copies out, so those were taken whole again.
  T('a session\'s places are asked for once a box, kept under their own reading, and leave the big copies alone', async () => {
    const src = read('/js/main.js'), problems = [];
    const code = 'const playPlacesKept = new Map();\n' + src.slice(src.indexOf('const playPlacesAsking = new Map();'), src.indexOf('\n}\n', src.indexOf('async function playPlacesOf(')) + 3)
      + fnSrc(src, 'playPlacesBox') + '\nreturn { playPlacesOf, playPlacesBox, playPlacesKept };';
    const asked = [], tables = [], waiting = [];
    const make = () => new Function('api', 'currentAccountMeta', 'playPlacesTable', 'plainDetails', 'el', code)(
      path => new Promise(res => { asked.push(path); waiting.push(res); }), () => ({ key: 'madeup' }),
      acts => { tables.push(acts.length); return el('div', {}, String(acts.length)); },
      (key, summary, body) => { const d = el('details', {}, el('summary', {}, summary), body); d.open = true; return d; }, el);
    const flush = () => new Promise(r => setTimeout(r, 0));
    // An open box with nothing kept: asked for once, its toggle event too.
    let P = make();
    const box = P.playPlacesBox({ startedAt: 1, readAt: 10, places: 3 });
    box.dispatchEvent(new Event('toggle')); box.dispatchEvent(new Event('toggle'));
    if (asked.length !== 1) problems.push('an open box asked ' + asked.length + ' times');
    waiting.shift()({ activities: [1, 2, 3] }); await flush(); await flush();
    // Drawn again for the same reading: no request, the table built once.
    tables.length = 0; asked.length = 0;
    const again = P.playPlacesBox({ startedAt: 1, readAt: 10, places: 3 });
    again.dispatchEvent(new Event('toggle')); await flush();
    if (asked.length || tables.length !== 1) problems.push('the same reading drawn again: ' + asked.length + ' asked, the table built ' + tables.length + ' times');
    // A reading lands while the request is on its way: the old answer is kept under its own reading, the new is asked.
    P = make(); asked.length = 0; waiting.length = 0;
    const first = P.playPlacesOf({ startedAt: 2, readAt: 20 });
    const second = P.playPlacesOf({ startedAt: 2, readAt: 21 });
    waiting.shift()({ activities: ['old'] }); await flush(); await flush(); await flush();
    if (asked.length !== 2) problems.push('the newer reading was not asked for (' + asked.length + ')');
    else waiting.shift()({ activities: ['old', 'new'] });
    const got = await second; await first;
    const kept = P.playPlacesKept.get(2);
    if (got.length !== 2 || !kept || kept.readAt !== 21 || kept.acts.length !== 2) problems.push('kept ' + JSON.stringify(kept));
    // Not among the page's kept copies, and a copy met again goes to the back.
    if (/apiKept\('\/api\/eelog\/places/.test(src)) problems.push('the places are still among the kept copies');
    if (!/if \(answer\.status === 304 && had\) \{ apiKeptCopies\.delete\(path\); apiKeptCopies\.set\(path, had\);/.test(src)) problems.push('a copy met again stays where it was');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
})(window.PantheonTest);
