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
      check('maximised: the button says Restore', maxBtn.getAttribute('aria-label') === 'Restore' && maxBtn.title === 'Restore');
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
})(window.PantheonTest);
