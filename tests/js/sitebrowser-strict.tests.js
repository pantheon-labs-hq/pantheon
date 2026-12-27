// (after 0.1.92, Iris's reading of d741594e) The site browser's ad settings while the helper holds its strict stand-in
// (site-browser.json open in another program, not read yet in this run): adSettingsDraw from app/js/site-browser.js,
// drawn here on made-up statuses with the page's own el(). Strict: every switch, every list and each "Block again"
// disabled, and the sentence said; not strict: they are offered as before.
'use strict';

(function (T) {
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText.replace(/\r\n/g, '\n') : ''; };   // (line ends as in the repository)

  // The function as the page has it, made with stand-ins for what it calls (nothing is sent anywhere).
  const drawWith = status => {
    const src = read('/js/site-browser.js');
    const at = src.indexOf('function adSettingsDraw(');
    const end = src.indexOf('\n}\n', at);
    if (at < 0 || end < 0) throw new Error('adSettingsDraw is not in site-browser.js');
    const saved = [];
    const make = new Function('el', 'PantheonFormat', 'adUi', 'adSave', 'adLoad', 'adUpdate', 'adWhen', src.slice(at, end + 2) + '\nreturn adSettingsDraw;');
    const draw = make(el, PantheonFormat, { status, note: '', busy: false }, (changes) => { saved.push(changes); }, () => Promise.resolve(), () => {}, () => 'made-up time');
    const box = document.createElement('div');
    draw(box);
    return { box, saved };
  };
  const status = strict => ({ strict, on: true, allow: ['made-up.example.com'], updating: false, ready: false, problem: '', configNote: '', lastUpdateAt: 0,
    lists: [{ id: 'madeup', name: 'Made-up list', what: 'ads', licence: 'made up', on: true, fetchedAt: 0, version: '', problem: '', from: '' }], rules: {}, counts: {} });

  T('Site browser, strict stand-in (after 0.1.92): while the settings file is held and not read, the on switch, each list and each "Block again" are disabled and the page says why; otherwise they are offered', () => {
    const problems = [];
    const held = drawWith(status(true)).box, free = drawWith(status(false)).box;
    const boxes = b => Array.from(b.querySelectorAll('input[type=checkbox]'));
    const again = b => Array.from(b.querySelectorAll('button')).filter(x => x.textContent === 'Block again');
    if (boxes(held).length !== 2 || again(held).length !== 1) problems.push('the drawing has not the switch, the list and the allowed site (' + boxes(held).length + ', ' + again(held).length + ')');
    if (boxes(held).some(x => !x.disabled) || again(held).some(x => !x.disabled)) problems.push('a switch is offered while strict');
    if (!/open in another program/.test(held.textContent)) problems.push('no sentence while strict');
    if (boxes(free).some(x => x.disabled) || again(free).some(x => x.disabled)) problems.push('a switch is not offered when not strict');
    if (/open in another program/.test(free.textContent)) problems.push('the sentence when not strict');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
})(window.PantheonTest);
