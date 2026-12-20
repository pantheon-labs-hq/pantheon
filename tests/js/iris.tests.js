// Tests for Iris's view inside Pantheon (2026-12-19, the owner: "I want the web page to exist inside of pantheon, but
// also have a button that pops it out like it currently is"; "the same window as Iris"): the rules in engine/iris.js
// by which the page tells Pantheon's window when the pages show and where, and the page code that uses them.
'use strict';

(function (T) {
  const I = window.PantheonIris;
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  const base = { open: true, hasView: true, min: false, front: true, overlap: false, docVisible: true, settled: true };

  T('Iris: the view holds pages only with "inside" chosen, Pantheon\'s own window able to, the pages not popped out, and Iris\'s window open', () => {
    const ok = { mode: 'inside', inside: true, popped: false, windowOpen: true };
    const problems = [];
    if (!I.wantOpen(ok)) problems.push('the plain case');
    if (!I.wantOpen(Object.assign({}, ok, { mode: undefined }))) problems.push('no choice yet (inside is the default)');
    for (const [k, v] of [['mode', 'window'], ['inside', false], ['popped', true], ['windowOpen', false]]) if (I.wantOpen(Object.assign({}, ok, { [k]: v }))) problems.push(k + '=' + v);
    if (I.wantOpen(null) || I.wantOpen({})) problems.push('nothing known');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  T('Iris: the live view shows only when open, drawn, not minimised, in front, uncovered, on screen and not moving; each one alone hides it', () => {
    if (!I.shouldShow(base)) throw new Error('the plain case hides');
    const flips = { open: false, hasView: false, min: true, front: false, overlap: true, docVisible: false, settled: false };
    const shown = Object.keys(flips).filter(k => I.shouldShow(Object.assign({}, base, { [k]: flips[k] })));
    if (shown.length) throw new Error('still shows with ' + shown.join(', '));
    return !I.shouldShow(null) && !I.shouldShow({});
  });

  T('Iris: a part that moved shows again only after 120 ms in place; a rectangle is the same within half a pixel', () => {
    return I.settled(1120, 1000) && !I.settled(1119, 1000) && !I.settled(undefined, 0) &&
      I.sameRect({ x: 10, y: 20, w: 300, h: 200 }, { x: 10.4, y: 19.6, w: 300.5, h: 200 }) && !I.sameRect({ x: 10, y: 20, w: 300, h: 200 }, { x: 11, y: 20, w: 300, h: 200 }) &&
      !I.sameRect(null, { x: 0, y: 0, w: 1, h: 1 }) && !I.sameRect({ x: 0, y: 0, w: 1 }, { x: 0, y: 0, w: 1, h: 1 });
  });

  T('Iris: the points looked at cover every edge (no gap over 32 px), the corners and the inside (no gap over 96 px), all on the part itself', () => {
    const r = { x: 100, y: 50, w: 1000, h: 640 };
    const pts = I.samplePoints(r);
    const inside = pts.every(([x, y]) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    const edge = (sel, along) => { const v = pts.filter(sel).map(along).sort((a, b) => a - b); let gap = 0; for (let i = 1; i < v.length; i++) gap = Math.max(gap, v[i] - v[i - 1]); return { gap, first: v[0], last: v[v.length - 1] }; };
    const top = edge(p => p[1] === 52, p => p[0]), left = edge(p => p[0] === 102, p => p[1]);
    const inner = pts.filter(([x, y]) => x > 102 && x < 1098 && y > 52 && y < 688);
    const corners = [[102, 52], [1098, 52], [102, 688], [1098, 688]].every(c => pts.some(p => p[0] === c[0] && p[1] === c[1]));
    if (!inside) throw new Error('a point off the part');
    if (top.gap > 32 || left.gap > 32 || top.first !== 102 || top.last !== 1098 || left.first !== 52 || left.last !== 688) throw new Error('edges: ' + JSON.stringify({ top, left }));
    if (!corners) throw new Error('a corner is not looked at');
    if (inner.length < 50) throw new Error('only ' + inner.length + ' points inside');
    if (pts.length > 400) throw new Error(pts.length + ' points');
    return I.samplePoints(null).length === 0 && I.samplePoints({ x: 0, y: 0, w: 2, h: 100 }).length === 0;
  });

  T('Iris: what Pantheon\'s window sends back is checked: tabs cut to 20 and to length, only https addresses kept, the chosen tab within the list, a picture only as a JPEG data address', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ title: 'T' + i, url: 'https://wiki.warframe.com/' + i, back: i === 0, fwd: 'yes' }));
    const s = I.cleanState({ v: 1, tabs: many, sel: 3, note: 'x'.repeat(900), offer: true, live: true, open: true, loading: 1, failed: 7 });
    const odd = I.cleanState({ v: 1, tabs: [{ title: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)' }, null, { url: 'http://wiki.warframe.com/' }], sel: 9 });
    const problems = [];
    if (s.tabs.length !== 20 || s.sel !== 3 || s.note.length !== 400 || !s.offer || !s.live || s.loading || s.failed !== '' || !s.tabs[0].back || s.tabs[0].fwd) problems.push('the full one: ' + JSON.stringify(s).slice(0, 200));
    if (odd.tabs.length !== 2 || odd.tabs[0].url !== '' || odd.tabs[1].url !== '' || odd.tabs[1].title !== 'New tab' || odd.sel !== 0 || odd.tabs[0].title !== '<img src=x onerror=alert(1)>') problems.push('the odd one: ' + JSON.stringify(odd));
    if (I.cleanState({ v: 2, tabs: [] }) !== null || I.cleanState([]) !== null || I.cleanState('x') !== null || I.cleanState(null) !== null) problems.push('not a state');
    if (I.cleanState({ v: 1, shot: 'data:image/jpeg;base64,QUJD' }).shot !== 'data:image/jpeg;base64,QUJD') problems.push('a picture');
    for (const bad of ['data:text/html;base64,QUJD', 'https://evil.test/x.jpg', 'data:image/jpeg;base64,QU"onerror=x']) if (I.cleanState({ v: 1, shot: bad }).shot !== '') problems.push('kept ' + bad);
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  T('Iris: Pop out carries the tabs\' https addresses (home pages left out, 20 at most); a tab\'s name is cut to 28 characters', () => {
    const tabs = [{ url: '' }, { url: 'https://forums.warframe.com/x' }, null, { url: 'javascript:x' }].concat(Array.from({ length: 30 }, (_, i) => ({ url: 'https://wiki.warframe.com/' + i })));
    const urls = I.popUrls(tabs);
    return urls.length === 20 && urls[0] === 'https://forums.warframe.com/x' && I.popUrls(null).length === 0 &&
      I.tabLabel('A'.repeat(40)).length === 28 && I.tabLabel('Short') === 'Short' && I.tabLabel('') === 'New tab';
  });

  T('Iris page code: the window\'s ask drains the presses (20 at most) and looks at what covers the view point by point; nothing in it moves the focus or makes a sound; Pop out lets go of the view before asking for the window', () => {
    const src = read('/js/site-browser.js');
    const ask = src.slice(src.indexOf('function irisHostAsk('), src.indexOf('\nfunction ', src.indexOf('function irisHostAsk(') + 10));
    const pop = src.slice(src.indexOf('async function irisPopOut('), src.indexOf('\nasync function ', src.indexOf('async function irisPopOut(') + 10));
    const problems = [];
    if (!/acts: irisUi\.acts\.splice\(0, 20\)/.test(ask)) problems.push('the presses are not drained');
    if (!/samplePoints\(rect\)\.every\(/.test(ask) || !/document\.elementFromPoint\(x, y\)/.test(ask) || !/view\.contains\(n\)/.test(ask)) problems.push('no look at what covers the view');
    if (!/deskFront\(\) === 'sites'/.test(ask) || !/w\.min/.test(ask)) problems.push('front and minimised are not asked');
    if (/\.focus\(|scrollIntoView|new Audio|\.play\(/.test(src)) problems.push('something moves the focus or plays');
    if (!(pop.indexOf('irisUi.popping = true') < pop.indexOf('await irisWaitReleased(') && pop.indexOf('await irisWaitReleased(') < pop.indexOf("'/api/sitebrowser/popout'"))) problems.push('Pop out asks before letting go');
    if (!/function irisFromHost\(raw\) \{\s*const s = PantheonIris\.cleanState\(raw\);/.test(src)) problems.push('what the window sends is not checked first');
    if (/innerHTML|insertAdjacentHTML|document\.write/.test(src)) problems.push('HTML written from text');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // ---- (2026-12-19) Ads and trackers, and the Iris check's fixes ----
  T('Iris shield: what the window sends is checked (a count, a host name, true only for true); the button says what was blocked, off, allowed or starting', () => {
    const problems = [];
    const ok = I.cleanShield({ ready: true, on: true, n: 12, host: 'overframe.gg', allowed: false });
    if (!(ok.ready && ok.on && ok.n === 12 && ok.host === 'overframe.gg' && !ok.allowed)) problems.push('the plain case');
    const odd = I.cleanShield({ ready: 'true', on: 1, n: -3, host: '<b>x</b>', allowed: 'yes' });
    if (odd.ready || odd.on || odd.n !== 0 || odd.host !== '' || odd.allowed) problems.push('odd values are kept');
    for (const v of [null, undefined, 'x', 7, []]) { const s = I.cleanShield(v); if (s.n !== 0 || s.host !== '' || s.on) problems.push('nothing as ' + JSON.stringify(v)); }
    if (I.cleanShield({ n: 1.5, host: 'a.test' }).n !== 0 || I.cleanShield({ n: 5e9, host: 'a.test' }).n !== 999999) problems.push('the count is not a whole number within limits');
    if (I.shieldLabel(ok).text !== 'Shield 12' || !/12 ads and trackers blocked/.test(I.shieldLabel(ok).title)) problems.push('the count label');
    if (I.shieldLabel(Object.assign({}, ok, { n: 1 })).title.indexOf('1 ad or tracker blocked') !== 0) problems.push('one');
    if (I.shieldLabel(Object.assign({}, ok, { n: 4000 })).text !== 'Shield 999+') problems.push('a large count');
    if (I.shieldLabel(Object.assign({}, ok, { on: false })).text !== 'Shield off') problems.push('off');
    if (I.shieldLabel(Object.assign({}, ok, { allowed: true })).text !== 'Ads allowed') problems.push('allowed');
    if (I.shieldLabel(Object.assign({}, ok, { ready: false })).text !== 'Shield') problems.push('starting');
    if (I.shieldLabel({}).text !== 'Shield') problems.push('the home page');
    const st = I.cleanState({ v: 1, tabs: [{ title: 'A', url: 'https://overframe.gg/', back: true, fwd: false, shield: { ready: true, on: true, n: 3, host: 'overframe.gg' } }], sel: 0 });
    if (!st.tabs[0].shield || st.tabs[0].shield.n !== 3) problems.push('the state drops the shield');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  T('Iris check: Pop out names the chosen tab among the tabs it carries (not the last); the home tab is not counted', () => {
    const tabs = [{ url: '' }, { url: 'https://wiki.warframe.com/w/A' }, { url: 'https://overframe.gg/' }, { url: 'https://wiki.warframe.com/w/B' }];
    return I.popSel(tabs, 2) === 1 && I.popSel(tabs, 3) === 2 && I.popSel(tabs, 1) === 0 && I.popSel(tabs, 0) === 0 &&
      I.popSel(tabs, 9) === 0 && I.popSel(tabs, -1) === 0 && I.popSel(tabs, 1.5) === 0 && I.popSel(null, 0) === 0 &&
      I.popUrls(tabs)[I.popSel(tabs, 2)] === 'https://overframe.gg/';
  });

  T('Iris page code: Pop out sends the chosen tab and Bring it back opens it; choosing "own window" carries the tabs over first; the shield row is drawn from the checked state and its switch sends only true or false', () => {
    const src = read('/js/site-browser.js');
    const pop = src.slice(src.indexOf('async function irisPopOut('), src.indexOf('\nasync function ', src.indexOf('async function irisPopOut(') + 10));
    const mode = src.slice(src.indexOf('async function siteModeSave('), src.indexOf('\n}', src.indexOf('async function siteModeSave(')));
    const shield = src.slice(src.indexOf('function irisShieldDraw('), src.indexOf('\nfunction ', src.indexOf('function irisShieldDraw(') + 10));
    const problems = [];
    if (!/const sel = PantheonIris\.popSel\(irisUi\.tabs, irisUi\.sel\)/.test(pop) || !/'\/api\/sitebrowser\/popout', \{ urls, sel \}/.test(pop)) problems.push('Pop out does not send the chosen tab');
    if (!/kind: 'open', urls: [^\n]*i: Number\.isInteger\(got\.sel\)/.test(src)) problems.push('Bring it back does not open the chosen tab');
    if (!(mode.indexOf("mode === 'window'") >= 0 && mode.indexOf('await irisPopOut()') >= 0 && mode.indexOf('await irisPopOut()') < mode.indexOf("'/api/sitebrowser/mode'"))) problems.push('"own window" drops the tabs');
    if (!/PantheonIris\.cleanShield\(tab && tab\.shield\)/.test(shield) || !/kind: 'ads', allow: !!e\.target\.checked/.test(shield)) problems.push('the shield row');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // The page's hiding script (helper/iris-cosmetic.js), run on a page of its own (a frame) as if it were one.test: the
  // lists' rules hide what they name, generic class rules only once the class is on the page, exceptions and an allowed
  // site are let be, a blocked picture folds away with its empty ad slot, and a second run replaces the first.
  T('Iris hiding script: per-site and generic rules hide their elements, exceptions and allowed sites are let be, a blocked picture folds away with its ad slot, a second run replaces the first', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../helper/iris-cosmetic.js', false); x.send();
    const code = x.responseText;
    const tail = /\(\/\*IRIS-CFG\*\/null, typeof window !== 'undefined' \? window : null\);\s*$/;
    if (!code || !tail.test(code)) throw new Error('the script or its settings place is missing');
    const frame = document.createElement('iframe'); frame.style.cssText = 'position:absolute;left:-9999px;width:800px;height:600px';
    document.body.appendChild(frame);
    try {
      const w = frame.contentWindow, d = w.document;
      d.body.innerHTML = '';
      const add = (tag, attrs, text, parent) => { const e = d.createElement(tag); for (const k of Object.keys(attrs)) e.setAttribute(k, attrs[k]); if (text) e.textContent = text; (parent || d.body).appendChild(e); return e; };
      add('div', { class: 'made-up-ad', id: 'a' }, 'ad'); add('div', { class: 'site-ad', id: 'b' }, 'ad'); add('div', { class: 'kept-ad', id: 'k' }, 'ad');
      add('div', { class: 'keep', id: 'c' }, 'text'); add('div', { class: 'other-site-ad', id: 'o' }, 'ad');
      const slot = add('div', { id: 'slot', class: 'ad-slot' }); const pic = add('img', { id: 'pic', src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }, '', slot);
      const make = w.eval(code.replace(tail, ''));
      const fake = { document: d, location: { hostname: 'www.one.test' }, CSSStyleSheet: w.CSSStyleSheet, MutationObserver: w.MutationObserver, CSS: w.CSS,
        getComputedStyle: w.getComputedStyle.bind(w), setTimeout: w.setTimeout.bind(w), clearTimeout: w.clearTimeout.bind(w) };
      const cfg = { v: 1, gen: 1, allow: [], cls: ['made-up-ad', 'unused-ad'], ids: [], gen2: ['.kept-ad'], by: { 'one.test': ['.site-ad'], 'two.test': ['.other-site-ad'] }, not: { 'one.test': ['.kept-ad'] }, noGen: [], noAll: [] };
      const hidden = id => w.getComputedStyle(d.getElementById(id)).display === 'none';
      const first = make(cfg, fake);
      const problems = [];
      if (!first) problems.push('it did not run');
      if (!hidden('a')) problems.push('a generic class rule');
      if (!hidden('b')) problems.push('the site\'s own rule');
      if (hidden('k')) problems.push('an exception');
      if (hidden('o')) problems.push('another site\'s rule');
      if (hidden('c')) problems.push('a page part no rule names');
      if (first && first.collapse([pic.src]) !== 1) problems.push('the blocked picture');
      if (!hidden('pic') || !hidden('slot')) problems.push('the empty ad slot is left');
      const second = make(Object.assign({}, cfg, { allow: ['one.test'] }), fake);
      if (second !== null || hidden('a') || hidden('b')) problems.push('an allowed site is still hidden from, or the first run stays');
      if (fake.__pantheonIrisCosmetic !== first || Object.keys(fake).indexOf('__pantheonIrisCosmetic') >= 0) problems.push('the handle');
      if (make(null, fake) !== null || make({ v: 2 }, fake) !== null) problems.push('odd settings run');
      if (problems.length) throw new Error(problems.join('; '));
      return true;
    } finally { frame.remove(); }
  });})(window.PantheonTest);
