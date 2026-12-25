// Tests for the 0.1.92 page review's finding 10 (pantheon-notes developer/review-0.1.92-pages.md): numbers that follow
// the Numbers and dates setting in Ebisu's prices read from the screen and in the Warframe tab's ability crits, the
// tier words at a whole 100% crit chance, and Ganesha's cards when the drop tables were never downloaded. Each fails
// on the code before the fix. ebisu.js and ganesha.js are not loaded on this page: their few lines are read from the
// source and run with made-up values. Made-up data only.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('Review 0.1.92: ' + name, fn);
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  const json = path => { try { return JSON.parse(read(path)); } catch (e) { return null; } };
  const fnSrc = (src, head) => { const at = src.indexOf(head); if (at < 0) return ''; return src.slice(at, src.indexOf('\n}', at) + 2); };
  const F = () => window.PantheonFormat;
  const inLocale = (loc, fn) => { F().localeFrom(() => loc); try { return fn(); } finally { F().localeFrom(() => ''); } };

  T('Ebisu\'s prices read from the screen write their amounts by the Numbers and dates setting ("38.706 Chips" under German)', () => {
    const src = read('/js/ebisu.js').replace(/\r\n/g, '\n'), cost = fnSrc(src, 'function ebisuCostText(');
    if (!cost || !F()) return 'not found';
    const make = new Function('PantheonFormat', 'function ebisuNumber(n) { return Math.round(Number(n) || 0).toLocaleString(\'en-US\'); }\n' + cost + '\nreturn ebisuCostText;');
    const text = inLocale('de-DE', () => make(F())([{ amount: 64, currency: 'Universal Amniotika' }, { amount: 38706, currency: 'Chips' }]));
    return text === '64 Universal Amniotika + 38.706 Chips' ? true : text;
  });

  T('the Warframe tab\'s ability crits write the multiplier by the setting ("1,5x" under German), and a whole 100% crit chance is not "crits in part"', () => {
    const wc = json('/data/wiki/weapon-coded.json'), t = json('/data/wiki/abilities.json');
    if (typeof frameAbilityCritBox !== 'function' || !wc || !t || typeof frameForge === 'undefined' || !F()) return 'not loaded';
    if (!t.abilities || !t.abilities.Enthrall || !t.abilities['Breach Surge']) return 'abilities.json lacks Enthrall or Breach Surge';
    const ab = n => Object.assign({ name: n }, t.abilities[n]);
    const keep = { wiki: window.wiki, buffs: window.frameForgeAbilityBuffs, arcanes: frameForge.arcanes, on: frameForge.buffsOn };
    try {
      window.wiki = Object.assign({}, keep.wiki || {}, { weaponCoded: wc });
      window.frameForgeAbilityBuffs = () => [];
      frameForge.arcanes = [null, null]; frameForge.buffsOn = {};
      const stats = { strength: 1, duration: 1, range: 1, efficiency: 1 };
      const lis = inLocale('de-DE', () => {
        const box = frameAbilityCritBox({ arcaneById: new Map() }, { id: 'f', name: 'Made-up frame' }, [{ ability: ab('Enthrall') }, { ability: ab('Breach Surge') }], stats, () => {});
        return box ? [...box.querySelectorAll('li')].map(li => li.textContent) : [];
      });
      const en = lis.find(x => /^Enthrall:/.test(x)) || '', bs = lis.find(x => /^Breach Surge:/.test(x)) || '';
      return /3 ?% at 1,5x/.test(en) && !/1\.5x/.test(en) && /100 ?%/.test(bs) && !/in part/.test(bs) ? true : lis.join(' | ');
    } finally { window.wiki = keep.wiki; window.frameForgeAbilityBuffs = keep.buffs; frameForge.arcanes = keep.arcanes; frameForge.buffsOn = keep.on; }
  });

  T('Ganesha\'s cards of what is still missing say the drop tables aren\'t downloaded, as its table does, instead of "source not known yet"', () => {
    const src = read('/js/ganesha.js').replace(/\r\n/g, '\n'), noSource = fnSrc(src, 'function ganeshaNoSource(');
    const at = src.indexOf('const whereOf = m =>'), end = src.indexOf(';\n', at);
    if (!noSource || at < 0 || end < 0) return 'not found in ganesha.js';
    const make = new Function('dropsMissing', 'const GANESHA_NO_SOURCE = "none known"; const ganeshaSources = () => "";\n' + noSource + '\n' + src.slice(at, end + 1) + '\nreturn whereOf;');
    const missingTables = make(true)({ id: 'made-up', goals: 1, blueprint: false }), downloaded = make(false)({ id: 'made-up', goals: 2, blueprint: false });
    return /aren\u2019t downloaded/.test(missingTables) && downloaded === 'for 2 goals · source not known yet' ? true : missingTables + ' | ' + downloaded;
  });
})(window.PantheonTest);
