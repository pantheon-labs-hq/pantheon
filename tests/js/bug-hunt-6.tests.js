// Tests for the fixes of bug hunt 6 (2026-12-19): bug hunt 5's open items that did not need the owner.
// Every account, session and page here is made up.
'use strict';

(function (T0) {
  const T = (name, fn) => T0('bug hunt 6: ' + name, fn);
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };

  // BH5-05. Since page speed 3, Seshat's Selling tab and Kairos's Spiral Forecast were built when their sub-tab was
  // shown, and again at every click back to it (some 150 and 70 ms a click): once a draw of the page now.
  T('Seshat\'s Selling tab and the Spiral Forecast are built once a draw, not at every sub-tab click', () => {
    const seshat = read('/js/seshat.js'), kairos = read('/js/kairos.js'), problems = [];
    if (!/draw: \(\) => sellMade \|\| \(sellMade = sellTab\(\)\)/.test(seshat)) problems.push('Seshat builds Selling at every click');
    const at = kairos.indexOf('const or = (g, text) => () =>');
    const or = at < 0 ? '' : kairos.slice(at, kairos.indexOf('\n', at));
    if (!/'made' in p \? p\.made : \(p\.made = p\.build\(\)\)/.test(or)) problems.push('Kairos builds its stand-ins at every click');
    // and the sub-tabs, clicked back and forth, show what that draw gives
    let built = 0;
    const lazy = { lazyTab: 'spiral', build: () => { built++; return el('p', {}, 'made up'); } };
    const orFn = new Function('groups', 'el', 'return ' + or.replace(/^const or = /, '').replace(/;\s*$/, ''))({ spiral: [lazy] }, el);
    const tabs = subTabs('bh6-made-up', [{ id: 'a', label: 'A', draw: () => [el('p', {}, 'a')] }, { id: 'spiral', label: 'S', draw: orFn('spiral', 'none') }], { open: 'a' });
    tabs.showTab('spiral'); tabs.showTab('a'); tabs.showTab('spiral'); tabs.showTab('a'); tabs.showTab('spiral');
    if (built !== 1) problems.push('the Spiral stand-in was built ' + built + ' times');
    if (!/made up/.test(tabs.textContent)) problems.push('the Spiral is not shown');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH5-09. Just after an account switch, a redraw still showing the old account's sessions asked for their places
  // with the new account's key (from currentAccountMeta), got a 404 and said "Couldn't load the places".
  T('a session\'s places are asked for with the account its sessions were read for', async () => {
    const src = read('/js/main.js'), problems = [];
    const at = src.indexOf('const playPlacesAsking = new Map();'), end = src.indexOf('\n}\n', src.indexOf('async function playPlacesOf(')) + 3;
    const code = 'const playPlacesKept = new Map();\n' + src.slice(at, end) + '\nreturn playPlacesOf;';
    const asked = [];
    const api = path => { asked.push(path); return Promise.resolve({ activities: [] }); };
    await new Function('api', 'currentAccountMeta', 'accountPlayKey', code)(api, () => ({ key: 'newmadeup' }), 'oldmadeup')({ startedAt: 5, readAt: 1 });
    if (!/&key=oldmadeup$/.test(asked[0] || '')) problems.push('asked ' + asked[0]);
    await new Function('api', 'currentAccountMeta', 'accountPlayKey', code)(api, () => ({ key: 'newmadeup' }), '')({ startedAt: 6, readAt: 1 });
    if (/key=/.test(asked[1] || 'key=')) problems.push('every account\'s sessions asked with a key: ' + asked[1]);
    if (!/const keyNow = metaNow \? metaNow\.key : '';/.test(src) || !/accountPlayKey = keyNow;/.test(src)) problems.push('the sessions\' account is not kept with them');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // BH5-20. The display audit's fix for Hephaestus's four-column grids asked the screen's width: a narrow Hephaestus
  // window on a wide screen (the desktop layout) kept four columns that pushed sideways. It asks the section's now.
  T('Hephaestus\'s four-column mod grids take two columns in a narrow window on a wide screen, four in a wide one', () => new Promise((done, fail) => {
    const f = document.createElement('iframe'); f.style.cssText = 'position:absolute;left:-9999px;top:0;width:1400px;height:400px';
    document.body.append(f);
    const d = f.contentDocument;
    d.open(); d.write('<!DOCTYPE html><html><head><link rel="stylesheet" href="' + new URL('../../app/css/pantheon.css', location.href) + '"></head><body></body></html>'); d.close();
    f.onload = () => {
      try {
        const cols = (width, kind) => {
          const box = d.createElement('div'); box.style.width = width + 'px';
          const sec = d.createElement('section'); sec.className = 'section comp-forge';
          const grid = d.createElement('div'); grid.className = 'lo-mods comp-mods ' + kind;
          for (let i = 0; i < 4; i++) grid.append(d.createElement('div'));
          sec.append(grid); box.append(sec); d.body.append(box);
          const n = f.contentWindow.getComputedStyle(grid).gridTemplateColumns.split(' ').length;
          box.remove();
          return n;
        };
        const got = ['comp-weapon', 'plexus-grid', 'comp-kind-archwing', 'comp-kind-necramech'].map(k => k + ' ' + cols(450, k) + '/' + cols(900, k));
        f.remove();
        const bad = got.filter(g => !/ 2\/4$/.test(g));
        if (bad.length) fail(new Error(bad.join(', '))); else done(true);
      } catch (e) { f.remove(); fail(e); }
    };
  }));
})(window.PantheonTest);
