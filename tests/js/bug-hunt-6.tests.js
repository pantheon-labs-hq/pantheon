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
})(window.PantheonTest);
