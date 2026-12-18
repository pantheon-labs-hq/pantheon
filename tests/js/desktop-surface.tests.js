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
})(window.PantheonTest);
