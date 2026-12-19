// Tests for the fixes of bug hunt 5 (2026-12-19): what landed after master 0213da4 (the EE.log ledger's quiet-ship
// digest, the light play sessions and "Where you played", the incremental evidence extract, page speed 3), read again.
// Every account, session and page here is made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('bug hunt 5: ' + name, fn);
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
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
})(window.PantheonTest);
