// Tests for the move of the game's weekly screens out of Muninn (2026-12-18, the owner: "Under the Muninn page,
// Nightwave, Dark Refractory, Archimedea, and Helminth need to be put in a more appropriate place. These are worldstate
// related."). They are Kairos's tabs now (app/js/kairos.js), the taskbar's world state list opens them
// (deskWorldScreens, app/js/desktop.js), and Focus stays in Muninn on a tab of its own. Every screen is a made-up stand-in.
'use strict';

(function (T) {
  const P = window.PantheonPages;
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
  const SCREENS = ['nightwave', 'refractory', 'archimedea', 'helminth'];
  // Sets globals for one test and puts them back after, the ones that were not there removed again.
  const withGlobals = (values, fn) => {
    const had = {};
    for (const k of Object.keys(values)) { had[k] = Object.prototype.hasOwnProperty.call(window, k) ? { v: window[k] } : null; window[k] = values[k]; }
    let tabs = null; try { tabs = localStorage.getItem('pantheon.subtabs'); } catch (e) { /* no storage */ }
    try { return fn(); } finally {
      for (const k of Object.keys(had)) { if (had[k]) window[k] = had[k].v; else delete window[k]; }
      try { if (tabs == null) localStorage.removeItem('pantheon.subtabs'); else localStorage.setItem('pantheon.subtabs', tabs); } catch (e) { /* no storage */ }
    }
  };

  T('World screens: Muninn has no Nightwave, Dark Refractory, Archimedea or Helminth tab any more and draws none of their screens; Focus is a tab of its own there', () => {
    const src = read('/js/main.js');
    const body = src.slice(src.indexOf('function renderMuninn('), src.indexOf('\nfunction ', src.indexOf('function renderMuninn(') + 10));
    const list = body.slice(body.indexOf("subTabs('muninn', ["));
    const ids = [...list.slice(0, list.indexOf(']));')).matchAll(/\{ id: '([a-z-]+)', label: '([^']+)'/g)].map(m => m[1] + '=' + m[2]);
    const problems = [];
    if (ids.join() !== 'overview=Overview,arsenal=Arsenal,mods=Mods and Rivens,resources=Resources,foundry=Foundry,relics=Void Relics,focus=Focus,standing=Standing and Intrinsics') problems.push('Muninn\'s tabs: ' + ids.join());
    for (const f of ['nightwaveScreen', 'refractoryScreen', 'archimedeaScreen', 'helminthScreen', 'helminthPanel(', 'invigorationPanel']) if (body.includes(f)) problems.push('Muninn still draws ' + f);
    if (!/tab\.focus\.push\(/.test(body) || !/\{ id: 'focus', label: 'Focus', draw: \(\) => tab\.focus \}/.test(body)) problems.push('the Focus tab is not drawn from tab.focus');
    // The "Go to" search knows the tabs where they are now.
    const mun = P.TABS.muninn.map(t => t.id), kai = P.TABS.kairos.map(t => t.id);
    if (SCREENS.some(id => mun.includes(id)) || !mun.includes('focus')) problems.push('Go to, Muninn: ' + mun.join());
    if (!SCREENS.every(id => kai.includes(id))) problems.push('Go to, Kairos: ' + kai.join());
    if (P.find('archimedea')[0] !== 'kairos' || P.find('helminth')[0] !== 'kairos' || P.find('nightwave')[0] !== 'kairos') problems.push('Go to does not find Kairos by a screen\'s name');
    if (problems.length) throw new Error(problems.join('; '));
    return true;
  });

  T('World screens: Kairos has a tab for each of the four, in the order of KAIROS_SCREENS; each draws its screen, with Kairos\'s own redraw, and the Helminth tab adds its panel and the invigorations', () => {
    const given = {};
    const stand = id => redraw => { given[id] = redraw; return el('div', { class: 'made-up-screen', 'data-screen': id }, 'SCREEN ' + id); };
    return withGlobals({
      nightwaveScreen: stand('nightwave'), refractoryScreen: stand('refractory'), archimedeaScreen: stand('archimedea'), helminthScreen: stand('helminth'),
      helminthPanel: h => el('section', { class: 'section made-up-panel' }, 'PANEL ' + (h && h.made)),
      invigorationPanel: h => el('section', { class: 'section made-up-invigorations' }, 'NEXT ' + (h && h.made)),
      api: () => Promise.resolve({}), show: () => {}, current: 'kairos',
      // The page shell's data, as main.js keeps it before anything is read (main.js is not loaded here).
      gameFiles: null, catalogue: null, catalogueById: null, dropIndex: null,
      plainDetails: (key, summary, ...kids) => el('details', {}, el('summary', {}, summary), ...kids), plainStatus: m => el('p', {}, String(m && m.text || m)),
      currentAccountMeta: () => null, fmtAge: () => '', guessedName: () => ''
    }, () => {
      const was = { state: kairosState, world: kairosWorld, watch: kairosWatchStatus, timer: kairosTimer, message: kairosMessage };
      try {
        kairosState = {}; kairosWorld = false; kairosWatchStatus = false; kairosTimer = 1; kairosMessage = '';   // nothing asked of the helper, no minute tick
        const page = el('div', {}, ...renderKairos());
        const bar = page.querySelector('.subtabs-wrap[data-page="kairos"]');
        if (!bar) throw new Error('Kairos drew no tabs');
        const tabs = [...bar.querySelectorAll('.subtab')].map(b => b.id.replace('subtab-kairos-', ''));
        const labels = SCREENS.map(id => (bar.querySelector('#subtab-kairos-' + id) || {}).textContent);
        const problems = [];
        if (KAIROS_SCREENS.map(s => s.id).join() !== SCREENS.join()) problems.push('KAIROS_SCREENS: ' + KAIROS_SCREENS.map(s => s.id).join());
        if (tabs.slice(tabs.indexOf('week') + 1, tabs.indexOf('week') + 5).join() !== SCREENS.join()) problems.push('tabs: ' + tabs.join());
        if (labels.join() !== 'Nightwave,Dark Refractory,Archimedea,Helminth') problems.push('labels: ' + labels.join());
        for (const id of SCREENS.slice(0, 3)) {
          bar.showTab(id);
          const shown = bar.querySelector('.subtab-panel .made-up-screen');
          if (!shown || shown.dataset.screen !== id) problems.push(id + ' not drawn on its tab');
          if (given[id] !== kairosRedraw) problems.push(id + ' was not given Kairos\'s redraw');
        }
        window.account = { summary: { helminth: { made: 'up' } } };
        bar.showTab('helminth');
        const panel = bar.querySelector('.subtab-panel');
        const parts = [...panel.children].map(n => n.querySelector('.made-up-screen') ? 'screen' : n.classList.contains('made-up-panel') ? 'panel' : n.classList.contains('made-up-invigorations') ? 'invigorations' : n.className);
        if (parts.join() !== 'screen,panel,invigorations' || panel.textContent.indexOf('PANEL up') < 0 || panel.textContent.indexOf('NEXT up') < 0) problems.push('Helminth tab: ' + parts.join());
        if (given.helminth !== kairosRedraw) problems.push('the Helminth screen was not given Kairos\'s redraw');
        delete window.account;
        bar.showTab('helminth');
        if (bar.querySelector('.subtab-panel').children.length !== 1) problems.push('without an account the Helminth tab drew panels');
        if (PantheonBlocks.rememberedTab('kairos') !== 'helminth') problems.push('the tab is not remembered');
        if (problems.length) throw new Error(problems.join('; '));
        return true;
      } finally { kairosState = was.state; kairosWorld = was.world; kairosWatchStatus = was.watch; kairosTimer = was.timer; kairosMessage = was.message; delete window.account; }
    });
  });

  T('World screens: the taskbar\'s world state list has a row for each screen under the game\'s tabs; a row closes the list and opens Kairos on that tab; Kairos is drawn again when the account changes', () => {
    const shown = [];
    return withGlobals({ show: id => shown.push(id), current: 'muninn' }, () => {
      const group = el('div', { class: 'desk-world open', id: 'deskWorld' }, el('button', { id: 'deskWorldBtn', 'aria-expanded': 'true' }));
      document.body.append(group);
      try {
        const box = deskWorldScreens();
        group.append(box);
        const rows = [...box.querySelectorAll('button.desk-world-screen')];
        const problems = [];
        if (rows.map(b => b.dataset.screen + '=' + b.textContent).join() !== 'nightwave=Nightwave,refractory=Dark Refractory,archimedea=Archimedea,helminth=Helminth') problems.push('rows: ' + rows.map(b => b.textContent).join());
        if (rows.some(b => b.hasAttribute('title'))) problems.push('a row has a hover tip (none on the taskbar\'s lists)');
        rows[2].click();
        if (shown.join() !== 'kairos' || PantheonBlocks.rememberedTab('kairos') !== 'archimedea') problems.push('Archimedea opened ' + shown.join() + ' on ' + PantheonBlocks.rememberedTab('kairos'));
        if (group.classList.contains('open') || document.getElementById('deskWorldBtn').getAttribute('aria-expanded') !== 'false') problems.push('the list stayed open');
        rows[3].click();
        if (shown.join() !== 'kairos,kairos' || PantheonBlocks.rememberedTab('kairos') !== 'helminth') problems.push('Helminth opened ' + PantheonBlocks.rememberedTab('kairos'));
        // Where the list is made: under the world tabs, in the list over the taskbar.
        const src = read('/js/desktop.js');
        if (!/move\(document\.getElementById\('worldTabs'\), document\.getElementById\('deskWorldPop'\)\);\s*document\.getElementById\('deskWorldPop'\)\.append\(deskWorldScreens\(\)\)/.test(src)) problems.push('deskEnter does not put the rows under the world tabs');
        if (DESK_ACCOUNT_PAGES.indexOf('kairos') < 0) problems.push('Kairos is not drawn again when the account changes');
        if (problems.length) throw new Error(problems.join('; '));
        return true;
      } finally { group.remove(); }
    });
  });
})(window.PantheonTest);
