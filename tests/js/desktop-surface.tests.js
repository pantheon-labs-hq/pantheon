// Tests for the desktop's window manager in a page (app/js/desktop.js, plan 54), on a made-up page shell: a page is
// only ever drawn inside a window. Asked after the owner saw "sometimes a window will become the Pantheon's desktop
// background": with no window in front, the Pages layout's hidden page area took the id "main", stopped being hidden
// (the rule hid it by its other id), and showed through the desktop with whatever page drew itself into it.
'use strict';

(function (T) {
  T('Desktop (plan 54): with every window closed or minimised, a page drawing itself draws nowhere seen, no closed window comes back, and the desktop holds no page', () => {
    const had = {}, names = ['current', 'show', 'userSettings', 'settingsLoaded', 'api', 'TOKEN'];
    for (const n of names) had[n] = Object.prototype.hasOwnProperty.call(window, n) ? { v: window[n] } : null;
    const shell = el('div', { id: 'surfaceShell' },
      el('header', { class: 'topbar' }, el('button', { id: 'menuButton', type: 'button' }, 'All pages'), el('div', { class: 'topbar-right' }), el('span', { id: 'helperStatus' })),
      el('div', { id: 'sideMenu', hidden: true }, el('div', { id: 'textSize' }), el('div', { id: 'versionInfo' })),
      el('main', { id: 'main', class: 'main' }, el('p', {}, 'PAGES LAYOUT PAGE')));
    document.body.append(shell);
    const problems = [];
    const check = (when, ok) => { if (!ok) problems.push(when); };
    const seen = node => !!node && node.isConnected && node.getClientRects().length > 0;
    try {
      window.current = 'home';
      window.userSettings = { layout: 'desktop', desktop: '' };
      window.settingsLoaded = true;
      window.TOKEN = 'made-up';
      window.api = () => Promise.resolve({});
      // As main.js's show(): the page's window comes forward, then the page draws into the element with the id "main".
      window.show = id => { if (typeof deskFocus === 'function') deskFocus(id); window.current = id; const m = document.getElementById('main'); m.replaceChildren(el('p', { class: 'made-up-page' }, 'PAGE ' + id)); };
      const pagesArea = document.getElementById('main');
      // Opened with no window open (all closed last time): the pinned pages are on the taskbar, no page is drawn.
      window.userSettings.desktop = JSON.stringify({ windows: {}, stack: [], bar: ['mimir'], opened: true });
      deskApply();
      check('opened with no window: the taskbar pins are there', [...document.querySelectorAll('#deskBar .desk-task')].map(b => b.dataset.page).join() === 'mimir');
      check('opened with no window: no page open, nothing seen', window.current === null && !seen(pagesArea) && deskSurfaceProblems().length === 0);
      window.userSettings.layout = 'pages'; deskApply(); window.userSettings.layout = 'desktop'; window.userSettings.desktop = '';
      deskApply();
      check('the desktop is on', deskActive() && !seen(pagesArea));
      check('home opened in a window', !!desk.wins.home && desk.wins.home.body.id === 'main' && deskSurfaceProblems().length === 0);
      show('lugh');
      // Every window closed: a page that draws itself again (as lughRedraw does) must not be seen.
      deskClose('lugh'); deskClose('home');
      check('nothing open: no page is open', window.current === null);
      const stray = el('p', {}, 'STRAY PAGE');
      document.getElementById('main').replaceChildren(stray);
      check('nothing open: a page drawing itself is not seen (it was the desktop\'s background)', !seen(stray) && !seen(pagesArea));
      check('nothing open: the check finds nothing wrong', deskSurfaceProblems().length === 0);
      // Minimised, not closed: the same.
      show('kairos');
      deskMinimise('kairos');
      const stray2 = el('p', {}, 'STRAY PAGE 2');
      document.getElementById('main').replaceChildren(stray2);
      check('all minimised: a page drawing itself is not seen', !seen(stray2) && window.current === null && deskSurfaceProblems().length === 0);
      check('all minimised: the window keeps its own drawing', desk.wins.kairos.body.textContent === 'PAGE kairos');
      // Brought back: drawn in its window, in front.
      show('kairos');
      check('brought back: drawn in its window', seen(desk.wins.kairos.body.querySelector('.made-up-page')) && document.getElementById('main') === desk.wins.kairos.body && deskSurfaceProblems().length === 0);
      // Should anything leave the id "main" on the desktop's surface, the check sees it.
      document.getElementById('main').removeAttribute('id'); document.getElementById('deskArea').id = 'main';
      check('the check sees "main" on the desktop', deskSurfaceProblems().length > 0);
      document.getElementById('main').id = 'deskArea'; desk.wins.kairos.body.id = 'main';
      // Back to the Pages layout: the page area shows again.
      window.userSettings.layout = 'pages';
      deskApply();
      check('pages layout: the page area is back and shown', !deskActive() && document.getElementById('main') === pagesArea && seen(pagesArea) && !document.getElementById('desk'));
    } finally {
      if (deskActive()) { window.userSettings.layout = 'pages'; try { deskApply(); } catch (e) { /* cleaned below */ } }
      shell.remove();
      const left = document.getElementById('desk'); if (left) left.remove();
      for (const n of names) { if (had[n]) window[n] = had[n].v; else delete window[n]; }
    }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
  // (Bug hunt 2, BH2-001) Windows drawn before the game data or the account arrived are drawn again when they come.
  T('Desktop (plan 54): windows drawn before the game data and the account arrive are drawn again when they come, the front one kept in front; a minimised one when it comes forward', () => {
    const had = {}, names = ['current', 'show', 'userSettings', 'settingsLoaded', 'api', 'TOKEN', 'catalogue', 'account'];
    for (const n of names) had[n] = Object.prototype.hasOwnProperty.call(window, n) ? { v: window[n] } : null;
    const shell = el('div', { id: 'surfaceShell2' },
      el('header', { class: 'topbar' }, el('button', { id: 'menuButton', type: 'button' }, 'All pages'), el('div', { class: 'topbar-right' }), el('span', { id: 'helperStatus' })),
      el('div', { id: 'sideMenu', hidden: true }, el('div', { id: 'textSize' }), el('div', { id: 'versionInfo' })),
      el('main', { id: 'main', class: 'main' }));
    document.body.append(shell);
    const problems = [], check = (when, ok) => { if (!ok) problems.push(when); };
    let draws = [];
    try {
      window.current = 'home'; window.settingsLoaded = true; window.TOKEN = 'made-up'; window.api = () => Promise.resolve({});
      window.catalogue = null; window.account = null;
      window.current = null;   // Pantheon starting, not a switch from the Pages layout
      window.userSettings = { layout: 'desktop', desktop: JSON.stringify({ windows: { ganesha: { x: 10, y: 10, w: 600, h: 400 }, lugh: { x: 40, y: 40, w: 600, h: 400 }, muninn: { x: 70, y: 70, w: 600, h: 400, min: true } }, stack: ['muninn', 'ganesha', 'lugh'], opened: true }) };
      window.show = id => { if (typeof deskFocus === 'function') deskFocus(id); window.current = id; draws.push(id); document.getElementById('main').replaceChildren(el('p', {}, (window.catalogue ? 'DATA ' : 'WAITING ') + (window.account ? 'ACCOUNT ' : 'NO ACCOUNT ') + id)); };
      deskApply();
      check('opened: the two shown windows drawn, waiting', draws.join() === 'ganesha,lugh' && desk.wins.ganesha.body.textContent === 'WAITING NO ACCOUNT ganesha');
      check('nothing came: nothing drawn again', deskRedrawStale(false).length === 0);
      window.catalogue = [];
      draws = [];
      const again = deskRedrawStale(false);
      check('game data came: both shown windows drawn again, back to front', again.join() === 'ganesha,lugh' && desk.wins.ganesha.body.textContent === 'DATA NO ACCOUNT ganesha');
      check('the front one is still in front, and current', deskFront() === 'lugh' && window.current === 'lugh' && document.getElementById('main') === desk.wins.lugh.body);
      check('the minimised one, never drawn, is not drawn', draws.indexOf('muninn') < 0);
      check('drawn once: nothing more to draw', deskRedrawStale(false).length === 0);
      deskMinimise('ganesha');
      window.account = { made: 'up' };
      check('the account came: the shown window drawn again', deskRedrawStale(true).join() === 'lugh' && desk.wins.lugh.body.textContent === 'DATA ACCOUNT lugh');
      check('the minimised one waits', desk.wins.ganesha.stale === true && desk.wins.ganesha.body.textContent === 'DATA NO ACCOUNT ganesha');
      draws = [];
      deskRaise('ganesha');
      check('the minimised one is drawn as it comes forward', draws.join() === 'ganesha' && desk.wins.ganesha.body.textContent === 'DATA ACCOUNT ganesha' && deskFront() === 'ganesha');
      deskRaise('muninn');
      // The account read again (no other change): only the account's own pages.
      draws = [];
      check('the account read again: only its own pages', deskRedrawStale(true).join() === 'muninn');
      window.userSettings.layout = 'pages'; deskApply();
    } finally {
      if (deskActive()) { window.userSettings.layout = 'pages'; try { deskApply(); } catch (e) { /* cleaned below */ } }
      shell.remove();
      const left = document.getElementById('desk'); if (left) left.remove();
      for (const n of names) { if (had[n]) window[n] = had[n].v; else delete window[n]; }
    }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
  // (Bug hunt 2: BH2-006, BH2-010, BH2-019, BH2-020)
  T('Desktop (plan 54): the year in review opens on its tab; icons and taskbar buttons are named; a maximised window\'s button says Restore; back from Pages, the page you were on is in front', () => {
    const had = {}, names = ['current', 'show', 'userSettings', 'settingsLoaded', 'api', 'TOKEN'];
    for (const n of names) had[n] = Object.prototype.hasOwnProperty.call(window, n) ? { v: window[n] } : null;
    const tabWas = PantheonBlocks.rememberedTab('janus');
    const shell = el('div', { id: 'surfaceShell3' },
      el('header', { class: 'topbar' }, el('button', { id: 'menuButton', type: 'button' }, 'All pages'), el('div', { class: 'topbar-right' }), el('span', { id: 'helperStatus' })),
      el('div', { id: 'sideMenu', hidden: true }, el('div', { id: 'textSize' }), el('div', { id: 'versionInfo' })),
      el('main', { id: 'main', class: 'main' }));
    document.body.append(shell);
    const problems = [], check = (when, ok) => { if (!ok) problems.push(when); };
    try {
      window.current = null; window.settingsLoaded = true; window.TOKEN = 'made-up'; window.api = () => Promise.resolve({});
      window.userSettings = { layout: 'desktop', desktop: JSON.stringify({ windows: { muninn: { x: 10, y: 10, w: 600, h: 400 }, kairos: { x: 40, y: 40, w: 600, h: 400 } }, stack: ['kairos', 'muninn'], bar: ['mimir'], opened: true }) };
      window.show = id => { if (typeof deskFocus === 'function') deskFocus(id); window.current = id; document.getElementById('main').replaceChildren(el('p', {}, 'PAGE ' + id)); };
      deskApply();
      // BH2-010: named by the page, not the monogram's letter run into it.
      const icon = document.querySelector('#deskIcons .desk-icon[data-page="kairos"]'), task = document.querySelector('#deskTasks .desk-task[data-page="kairos"]'), pin = document.querySelector('#deskBar .desk-task[data-page="mimir"]');
      check('an icon is named', icon && /^Kairos/.test(icon.getAttribute('aria-label')));
      check('a taskbar button is named', task && /^Kairos/.test(task.getAttribute('aria-label')) && pin && /pinned$/.test(pin.getAttribute('aria-label')));
      // BH2-019
      const maxBtn = desk.wins.muninn.title.querySelector('.desk-max-btn');
      deskMaxToggle('muninn');
      check('maximised: the button says Restore', maxBtn.getAttribute('aria-label') === 'Restore' && !maxBtn.title);
      deskMaxToggle('muninn');
      check('restored: the button says Maximise', maxBtn.getAttribute('aria-label') === 'Maximise');
      // BH2-006: with no Home line to follow, Janus opens on its review tab.
      PantheonBlocks.rememberTab('janus', 'month');
      deskOpenNote(deskOpenYear);
      check('the year in review opens on its tab', deskFront() === 'janus' && PantheonBlocks.rememberedTab('janus') === 'review');
      // BH2-020: to Pages, on Settings there, and back: Settings is in front.
      window.userSettings.layout = 'pages'; deskApply();
      window.current = 'settings';
      window.userSettings.layout = 'desktop'; deskApply();
      check('back from Pages: the page you were on is in front', deskFront() === 'settings' && window.current === 'settings' && !!desk.wins.muninn);
      window.userSettings.layout = 'pages'; deskApply();
    } finally {
      if (deskActive()) { window.userSettings.layout = 'pages'; try { deskApply(); } catch (e) { /* cleaned below */ } }
      shell.remove();
      const left = document.getElementById('desk'); if (left) left.remove();
      if (tabWas) PantheonBlocks.rememberTab('janus', tabWas);
      for (const n of names) { if (had[n]) window[n] = had[n].v; else delete window[n]; }
    }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  // (2026-12-18, the owner: "windows need to be resizable by dragging edges and corners. also the bottom of a window
  // needs to be recoverable if the vertical dimension of the window exceeds the vertical dimension of Pantheon")
  T('Desktop (2026-12-18, page): saved taller than the desktop and below it, or mostly off a side, a window comes back on it; each window has its 8 sizing edges with their cursors; a corner sizes it and the size is saved; the title bar never goes above the top; restore, the taskbar moved, Pantheon resized and Fit to screen keep it on', () => {
    const had = {}, names = ['current', 'show', 'userSettings', 'settingsLoaded', 'api', 'TOKEN'];
    for (const n of names) had[n] = Object.prototype.hasOwnProperty.call(window, n) ? { v: window[n] } : null;
    const shell = el('div', { id: 'surfaceShell4' },
      el('header', { class: 'topbar' }, el('button', { id: 'menuButton', type: 'button' }, 'All pages'), el('div', { class: 'topbar-right' }), el('span', { id: 'helperStatus' })),
      el('div', { id: 'sideMenu', hidden: true }, el('div', { id: 'textSize' }), el('div', { id: 'versionInfo' })),
      el('main', { id: 'main', class: 'main' }));
    document.body.append(shell);
    // The desktop's own layout rules, as pantheon.css has them (the test page does not load it): a 760 x 500 desktop
    // above a 40 px taskbar (inside the headless browser's 800 x 600).
    const rules = h => '#desk{position:fixed;left:0;top:0;width:760px;height:' + h + 'px;display:flex;flex-direction:column;z-index:50}#deskArea{position:relative;flex:1;overflow:hidden}' +
      '#desk .taskbar{flex:none;height:40px;overflow:hidden}.desk-icons{display:none}.desk-win{position:absolute;display:flex;flex-direction:column;background:#222}.desk-win[hidden]{display:none}' +
      '.desk-title{flex:none;height:34px}.desk-body{flex:1;min-height:0;overflow:auto}.desk-rz{position:absolute;z-index:5}.desk-maxed>.desk-rz{display:none}' +
      '.desk-win.desk-maxed{left:0!important;top:0!important;width:100%!important;height:100%!important}';
    const sheet = new CSSStyleSheet(); sheet.replaceSync(rules(540));
    const sheetsWere = document.adoptedStyleSheets;
    document.adoptedStyleSheets = sheetsWere.concat([sheet]);
    const problems = [], check = (when, ok) => { if (!ok) problems.push(when); };
    const rect = id => { const w = desk.d.windows[id]; return [w.x, w.y, w.w, w.h].join(); };
    const pointer = (node, type, x, y) => node.dispatchEvent(new PointerEvent(type, { button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', bubbles: true, cancelable: true }));
    try {
      window.current = null; window.settingsLoaded = true; window.TOKEN = 'made-up'; window.api = () => Promise.resolve({});
      window.userSettings = { layout: 'desktop', desktop: JSON.stringify({ windows: { lugh: { x: 950, y: 50, w: 600, h: 300 }, kairos: { x: 100, y: 300, w: 500, h: 1200 } }, stack: ['lugh', 'kairos'], opened: true }) };
      window.show = id => { if (typeof deskFocus === 'function') deskFocus(id); window.current = id; document.getElementById('main').replaceChildren(el('p', {}, 'PAGE ' + id)); };
      deskApply();
      const a = deskArea();
      check('the made-up desktop is 760 x 500: ' + a.w + ' x ' + a.h, a.w === 760 && a.h === 500);
      check('saved 1200 tall and below the desktop: back on it, its bottom seen (' + rect('kairos') + ')', rect('kairos') === '100,0,500,500');
      check('saved mostly off the right side: back whole (' + rect('lugh') + ')', rect('lugh') === '160,50,600,300');
      const k = desk.wins.kairos.win, sizers = [...k.querySelectorAll(':scope > .desk-rz')];
      check('8 sizing edges, each with its cursor', sizers.length === 8 && sizers.every(s => s.style.cursor === PantheonDesktop.CURSORS[s.dataset.edge]));
      // What is under the pointer: the window's right edge just outside it, its corner, the page near its edge, the title bar.
      const at = (x, y) => { const n = document.elementFromPoint(x, y); return n ? (n.dataset.edge || (n.closest('.desk-title') ? 'title' : n.closest('.desk-body') ? 'page' : n.className || n.tagName)) : 'nothing'; };
      check('just outside the right side: the right edge (' + at(602, 300) + ')', at(602, 300) === 'e');
      check('just outside the top right: the corner (' + at(602, 3) + ')', at(602, 3) === 'ne');
      check('5 px inside the right side: the page, where its scrollbar is (' + at(595, 300) + ')', at(595, 300) === 'page');
      check('the title bar\'s middle: the title bar (' + at(350, 17) + ')', at(350, 17) === 'title');
      // Sized from the bottom right corner (a touch drag), then the top left.
      const se = k.querySelector('.desk-rz[data-edge="se"]');
      pointer(se, 'pointerdown', 600, 500); pointer(se, 'pointermove', 540, 440); pointer(se, 'pointermove', 500, 400); pointer(se, 'pointerup', 500, 400);
      check('sized from the corner: 400 x 400 (' + rect('kairos') + ')', rect('kairos') === '100,0,400,400' && k.style.width === '400px' && k.style.height === '400px');
      const nw = k.querySelector('.desk-rz[data-edge="nw"]');
      pointer(nw, 'pointerdown', 100, 0); pointer(nw, 'pointermove', 130, 40); pointer(nw, 'pointerup', 130, 40);
      check('sized from the top left: the bottom right stays (' + rect('kairos') + ')', rect('kairos') === '130,40,370,360');
      pointer(nw, 'pointerdown', 130, 40); pointer(nw, 'pointermove', 300, 40); pointer(nw, 'pointerup', 300, 40);
      check('never smaller than its minimum (' + rect('kairos') + ')', rect('kairos') === '140,40,' + PantheonDesktop.MIN_W + ',360');
      deskSaveNow();
      const saved = JSON.parse(window.userSettings.desktop).windows.kairos;
      check('the size is saved with the place', saved.x === 140 && saved.y === 40 && saved.w === 360 && saved.h === 360);
      // Moved by the title bar up past the top: it stops at the top.
      const title = desk.wins.kairos.title;
      pointer(title, 'pointerdown', 300, 60); pointer(title, 'pointermove', 300, -200);
      check('the title bar never above the top (' + rect('kairos') + ')', desk.d.windows.kairos.y === 0);
      pointer(title, 'pointerup', 300, 200);
      check('let go in the middle: kept where it is', !desk.d.windows.kairos.max && desk.d.windows.kairos.y >= 0);
      // Maximised, Pantheon made smaller (400 tall), restored: it comes back on the smaller desktop.
      deskMaxToggle('kairos');
      sheet.replaceSync(rules(440)); window.dispatchEvent(new Event('resize'));
      check('maximised: the sizing edges are not there', getComputedStyle(nw).display === 'none');
      deskMaxToggle('kairos');
      const r1 = desk.d.windows.kairos;
      check('restored on a smaller desktop: on it (' + rect('kairos') + ')', r1.y >= 0 && r1.h <= 400 && r1.y + r1.h <= 400);
      check('Pantheon made smaller: the other window settled on it (' + rect('lugh') + ')', desk.d.windows.lugh.y + desk.d.windows.lugh.h <= 400);
      // Below the bottom again, then the taskbar moved to the top: back on.
      desk.d.windows.kairos.y = 300; deskPlace('kairos');
      deskSet('taskbarTop', true);
      check('the taskbar moved: back on the desktop (' + rect('kairos') + ')', desk.d.windows.kairos.y + desk.d.windows.kairos.h <= 400);
      // Fit to screen: offered only for a window not all on the desktop, and puts all of it on.
      desk.d.windows.lugh.x = 700; deskPlace('lugh');
      desk.wins.lugh.title.dispatchEvent(new MouseEvent('contextmenu', { clientX: 750, clientY: 60, bubbles: true, cancelable: true }));
      const items = [...document.querySelectorAll('.desk-menu .desk-menu-item')].map(b => b.textContent);
      check('the title bar\'s menu offers Fit to screen (' + items.join('/') + ')', items.indexOf('Fit to screen') >= 0);
      deskPopClose();
      deskFit('lugh');
      check('fitted: all of it on the desktop (' + rect('lugh') + ')', PantheonDesktop.fits(desk.d.windows.lugh, deskArea()));
      window.userSettings.layout = 'pages'; deskApply();
    } finally {
      if (deskActive()) { window.userSettings.layout = 'pages'; try { deskApply(); } catch (e) { /* cleaned below */ } }
      document.adoptedStyleSheets = sheetsWere;
      shell.remove();
      const left = document.getElementById('desk'); if (left) left.remove();
      for (const n of names) { if (had[n]) window[n] = had[n].v; else delete window[n]; }
    }
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });
})(window.PantheonTest);
