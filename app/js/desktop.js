// Plan 54: Pantheon as a desktop. Asked: "the whole UI put into the POM-2 UI. Make the whole thing a virtual desktop
// with windows, apps, settings, task bar, clock, notifications, start menu, etc.", then "Desktop by default" and
// "default to the user's active Pantheon theme, but include a 1999 theme".
//
// How pages fit in: every page draws into the element with the id "main" (show() in main.js). On the desktop each
// open page has a window of its own, and the id "main" belongs to the body of the window in front, so a page's code
// is the same in both layouts. Windows behind keep their last drawing; one is drawn again when it is opened from the
// Start menu, the taskbar or an icon. The pure parts (saved layout, places, snapping, stacking) are in
// engine/desktop.js.
'use strict';

const desk = { on: false, d: null, wins: {}, saveTimer: 0, notes: [], seen: {}, moved: [], pagesMain: null, pop: null, tick: 0, unseen: null, seenSoon: false };

// (2026-12-26, the owner: "Keep the desktop, but make the one window with the sidebar the default.") Only when chosen.
function deskWanted() { return typeof userSettings !== 'undefined' && userSettings && userSettings.layout === 'desktop'; }
function deskActive() { return desk.on; }
function deskPageList() { return typeof PantheonPages !== 'undefined' ? PantheonPages.all() : []; }
function deskPage(id) { return deskPageList().find(p => p.id === id) || { id, name: id, menu: id, job: '' }; }
function deskTitle(id) { const p = deskPage(id); return id === 'home' ? 'Home' : p.name + (p.job ? ' \u00b7 ' + p.job : ''); }
function deskArea() { const a = document.getElementById('deskArea'); const r = a ? a.getBoundingClientRect() : { width: 1200, height: 800 }; return { w: Math.round(r.width), h: Math.round(r.height) }; }
function deskMonogram(id) { const p = deskPage(id); return el('span', { class: 'desk-mono', 'aria-hidden': 'true' }, (id === 'home' ? 'P' : (p.name || '?').charAt(0)).toUpperCase()); }

// Called by applyTheme (main.js) whenever the settings change: the desktop goes on or off, and follows its options.
function deskApply() {
  if (typeof document === 'undefined' || typeof settingsLoaded === 'undefined' || !settingsLoaded) return;
  // (Bug hunt 2, BH2-020) Switched to the desktop from the Pages layout (not Pantheon starting): the page the player
  // was on comes to the front of the windows brought back.
  const fromPages = desk.started && !desk.on ? current : null;
  desk.started = true;
  if (deskWanted() && !desk.on) { deskEnter(); if (fromPages && deskFront() !== fromPages) show(fromPages); }
  else if (!deskWanted() && desk.on) deskLeave();
  else if (desk.on) deskOptions();
}

// ---- Going in and out of the desktop ----
function deskEnter() {
  const pages = deskPageList().map(p => p.id);
  desk.d = PantheonDesktop.clean(userSettings.desktop || '', pages);
  desk.on = true;
  document.documentElement.dataset.layout = 'desktop';
  desk.pagesMain = document.getElementById('main');
  desk.pagesMain.id = 'mainPages';
  // (2026-12-17, the owner: "sometimes a window will become the Pantheon's desktop background") The Pages layout's
  // page area stays hidden all the while the desktop is on, by its own attribute and class: it takes the id "main"
  // whenever no window is in front (deskSetMain), and the rule that hid it by its id "mainPages" then let it show
  // through the desktop's see-through wallpaper with the last page drawn into it.
  desk.pagesMain.hidden = true;
  desk.pagesMain.classList.add('desk-sink');
  const root = el('div', { id: 'desk', class: 'desk' },
    el('div', { id: 'deskArea', class: 'desk-area', oncontextmenu: e => { if (e.target.id === 'deskArea' || e.target.classList.contains('desk-icons')) deskBackMenu(e); } },
      el('div', { class: 'desk-icons', id: 'deskIcons', role: 'group', 'aria-label': 'Pages on the desktop' })),
    el('div', { id: 'deskToasts', class: 'desk-toasts', role: 'status', 'aria-live': 'polite' }),
    deskTaskbar());
  document.body.append(root);
  // The header's parts move into the taskbar while the desktop is on, and back after: their own code finds them by id.
  const move = (node, into) => { if (!node || !into) return; desk.moved.push([node, node.parentNode, node.nextSibling]); into.append(node); };
  const btn = document.getElementById('menuButton');
  desk.startLabel = [...btn.childNodes];
  btn.replaceChildren(el('span', { class: 'desk-start-mark', 'aria-hidden': 'true' }, 'P'), el('span', {}, 'Start'));
  btn.classList.add('desk-start');
  btn.setAttribute('aria-label', 'Start');
  move(btn, document.getElementById('deskStartSpot'));
  move(document.querySelector('.topbar-right'), document.getElementById('deskTray'));
  // (2026-12-18, the owner: "I want the world state tabs on the taskbar to collapse into a single icon") The world
  // tabs go into one tray button's list, after the boosters; each tab opens its own list beside it, as before.
  const worldGroup = deskWorldGroup();
  document.querySelector('#deskTray .topbar-right').after(worldGroup);
  move(document.getElementById('worldTabs'), document.getElementById('deskWorldPop'));
  document.getElementById('deskWorldPop').append(deskWorldScreens());   // (2026-12-18) under the tabs: the weekly screens in Kairos
  if (typeof worldTabsDraw === 'function') worldTabsDraw();   // the rows' names and tips depend on where they are
  move(document.getElementById('helperStatus'), document.getElementById('deskTray'));
  const foot = el('div', { class: 'desk-menu-foot', id: 'deskMenuFoot' });
  document.getElementById('sideMenu').append(foot);
  move(document.getElementById('textSize'), foot);
  move(document.getElementById('versionInfo'), foot);
  document.getElementById('deskTray').append(document.getElementById('deskBell'), document.getElementById('deskClock'));
  deskIcons();
  for (const id of desk.d.stack) deskMake(id, desk.d.windows[id]);
  deskOptions();
  deskTasks();   // the taskbar's pinned pages, also when no window is open
  // Each window shown is drawn, back to front, so the one in front is drawn last and stays in front.
  const shown = desk.d.stack.filter(id => !desk.d.windows[id].min);
  if (!desk.d.opened && !desk.d.stack.length) show(current || 'home');
  else if (shown.length) for (const id of shown) show(id);
  else { deskSetMain(null); current = null; }
  deskWatch();
  desk.tick = PantheonActive.every(15000, deskWatch);   // (0.1.89) asleep while Pantheon is not in use
}

function deskLeave() {
  if (desk.tick) desk.tick.stop(); desk.tick = null;
  if (desk.d) deskSaveNow();   // a change still waiting to be saved is kept (the layout may come back this run)
  deskPopClose();
  if (typeof toggleMenu === 'function') toggleMenu(false);
  for (const [node, parent, next] of desk.moved.reverse()) parent.insertBefore(node, next && next.parentNode === parent ? next : null);
  desk.moved = [];
  if (typeof worldTabsDraw === 'function') worldTabsDraw();   // back in the header: the tabs' tips again
  const btn = document.getElementById('menuButton');
  btn.classList.remove('desk-start');
  btn.removeAttribute('aria-label');
  if (desk.startLabel) btn.replaceChildren(...desk.startLabel);
  const foot = document.getElementById('deskMenuFoot'); if (foot) foot.remove();
  const root = document.getElementById('desk'); if (root) root.remove();
  for (const w of Object.values(desk.wins)) w.body.removeAttribute('id');
  desk.wins = {};
  desk.on = false;
  desk.unseen = null; PantheonActive.pagesChanged();   // (0.1.89) the Pages layout: a page's loops go by Pantheon's window alone
  desk.pagesMain.id = 'main';
  desk.pagesMain.hidden = false;
  desk.pagesMain.classList.remove('desk-sink');
  delete document.documentElement.dataset.layout;
  delete document.documentElement.dataset.taskbar;
  show(current || 'home');
}

// The desktop's own options: wallpaper, taskbar at the top or bottom, the To do, the clock.
function deskOptions() {
  const root = document.getElementById('desk'); if (!root) return;
  root.className = 'desk wp-' + desk.d.wallpaper;
  document.documentElement.dataset.taskbar = desk.d.taskbarTop ? 'top' : 'bottom';
  deskSettleAll();   // the taskbar moved: the desktop's place changed
  deskClockDraw();
  deskToDoDraw();
}

// The id "main" goes to the body of the window in front (or, with none, to the hidden page area of the Pages layout,
// emptied, so a page that draws itself again while no window is in front draws where nothing shows).
function deskSetMain(body) {
  const had = document.getElementById('main'); if (had && had !== body) had.removeAttribute('id');
  if (body) { body.id = 'main'; return; }
  desk.pagesMain.hidden = true;
  desk.pagesMain.replaceChildren();
  desk.pagesMain.dataset.view = '';
  desk.pagesMain.id = 'main';
}

// The check: while the desktop is on, a page is drawn only inside a window; the desktop's surface (its area, icons,
// taskbar) never holds the id "main", and the hidden page area never shows. Returns the problems found ([] = none).
function deskSurfaceProblems() {
  if (!desk.on) return [];
  const out = [], main = document.getElementById('main'), area = document.getElementById('deskArea');
  if (main && main !== desk.pagesMain && !main.classList.contains('desk-body')) out.push('the id "main" is on ' + (main.id || main.className || main.tagName));
  if (main && main.classList.contains('desk-body') && !main.closest('.desk-win')) out.push('a window body outside a window');
  if (main === desk.pagesMain && deskFront()) out.push('a window is in front but pages draw into the hidden area');
  if (desk.pagesMain && (!desk.pagesMain.hidden || desk.pagesMain.getClientRects().length)) out.push('the Pages layout\u2019s page area shows');
  if (area) for (const n of area.children) if (!n.classList.contains('desk-win') && !n.classList.contains('desk-icons')) out.push('the desktop holds ' + (n.className || n.tagName));
  return out;
}

// ---- Windows ----
function deskMin(id) { return PantheonDesktop.minFor(id, deskArea()); }
function deskMake(id, rect) {
  if (desk.wins[id]) return desk.wins[id];
  // A saved window settles on the desktop as it is now (one saved taller than it, or off a side, comes back).
  const r = rect ? PantheonDesktop.settle(rect, deskArea(), deskMin(id)) : PantheonDesktop.place(Object.values(desk.d.windows), deskArea());
  desk.d.windows[id] = Object.assign({ min: false, max: false }, desk.d.windows[id] || {}, r);
  const body = el('div', { class: 'main desk-body' });
  const btn = (label, cls, fn) => el('button', { class: 'desk-wbtn ' + cls, type: 'button', 'aria-label': label, onclick: e => { e.stopPropagation(); fn(); } });
  const title = el('div', { class: 'desk-title', tabindex: '0', 'aria-description': 'Drag to move; drag an edge or a corner of the window to size it. Double-click to fill the desktop. Arrow keys move it, Shift and the arrows size it. Right-click for Fit to screen.' },
    deskMonogram(id), el('span', { class: 'desk-title-text' }, deskTitle(id)),
    btn('Minimise', 'desk-min', () => deskMinimise(id)), btn('Maximise', 'desk-max-btn', () => deskMaxToggle(id)), btn('Close', 'desk-close', () => deskClose(id)));
  const maxBtn = title.querySelector('.desk-max-btn');
  const grip = el('div', { class: 'desk-grip', 'aria-hidden': 'true' });
  // The edges and corners that size the window (hit zones and cursors from the engine; set through the style object,
  // which the helper's content policy allows).
  const px = v => (v === null || v === undefined ? '' : v + 'px');
  const sizers = PantheonDesktop.handles().map(h => {
    const n = el('div', { class: 'desk-rz', 'data-edge': h.edge, 'aria-hidden': 'true' });
    Object.assign(n.style, { left: px(h.left), top: px(h.top), right: px(h.right), bottom: px(h.bottom), width: px(h.width), height: px(h.height), cursor: h.cursor });
    deskSizer(id, n, h.edge);
    return n;
  });
  const win = el('section', { class: 'desk-win', 'data-page': id, 'aria-label': deskTitle(id) }, title, body, grip, ...sizers);
  win.addEventListener('pointerdown', () => { if (deskFront() !== id) deskRaise(id); }, true);
  // (a11y pass) The keyboard reaching a window behind (Tab) brings it forward, as a press does: it was worked hidden.
  win.addEventListener('focusin', () => { if (deskFront() !== id && desk.wins[id] && desk.wins[id].body.childNodes.length && !desk.wins[id].stale) deskRaise(id); });
  deskDrag(id, title);
  deskSizer(id, grip, 'se');
  title.addEventListener('dblclick', e => { if (!e.target.closest('button')) deskMaxToggle(id); });
  title.addEventListener('contextmenu', e => {
    e.preventDefault();
    const w = desk.d.windows[id];
    const fitItem = w && !w.max && !PantheonDesktop.fits(w, deskArea()) ? [['Fit to screen', () => deskFit(id)]] : [];
    deskMenu(e, deskPageMenu(id, [['Minimise', () => deskMinimise(id)], [w && w.max ? 'Restore' : 'Maximise', () => deskMaxToggle(id)]].concat(fitItem, [['Close', () => deskClose(id)]])).filter(m => m[0] !== 'Open'));
  });
  title.addEventListener('keydown', e => {
    // (a11y pass) Only the title bar's own keys: Enter on its Minimise, Maximise or Close button bubbled up here and
    // toggled the window's size too (Close maximised it first, and it opened maximised next time; Maximise did nothing).
    if (e.target !== title) return;
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!k) { if (e.key === 'Enter') deskMaxToggle(id); return; }
    e.preventDefault();
    const w = desk.d.windows[id];
    const next = e.shiftKey ? { x: w.x, y: w.y, w: w.w + k[0] * 24, h: w.h + k[1] * 24 } : { x: w.x + k[0] * 24, y: w.y + k[1] * 24, w: w.w, h: w.h };
    Object.assign(w, PantheonDesktop.clamp(next, deskArea(), deskMin(id)), { max: false });
    deskPlace(id); deskSaveSoon();
  });
  document.getElementById('deskArea').append(win);
  desk.wins[id] = { win, body, title, maxBtn };
  deskPlace(id);
  deskTasks();
  return desk.wins[id];
}

function deskPlace(id) {
  const w = desk.d.windows[id], n = desk.wins[id]; if (!w || !n) return;
  n.win.style.left = w.x + 'px'; n.win.style.top = w.y + 'px'; n.win.style.width = w.w + 'px'; n.win.style.height = w.h + 'px';
  n.win.classList.toggle('desk-maxed', !!w.max);
  // (Bug hunt 2, BH2-019) The middle button says what it does: Maximise, or Restore on a maximised window.
  if (n.maxBtn) { const label = w.max ? 'Restore' : 'Maximise'; n.maxBtn.setAttribute('aria-label', label); }
  n.win.hidden = !!w.min;
  n.win.style.zIndex = String(10 + desk.d.stack.indexOf(id));
  deskSeenSoon();
}

// (0.1.89, page costs) A page's window minimised or wholly behind others is not seen: the loops of that page
// (PantheonActive.every with { page }) go by their whenHidden rule, as when Pantheon itself is hidden. Worked out
// once after a change of the windows (deskPlace, deskClose), not on every loop's run.
function deskSeenSoon() {
  if (desk.seenSoon) return;
  desk.seenSoon = true;
  Promise.resolve().then(() => { desk.seenSoon = false; desk.unseen = deskUnseen(); PantheonActive.pagesChanged(); });
}
function deskRect(id, area) { const w = desk.d.windows[id]; return w.max ? { x: 0, y: 0, w: area.w, h: area.h } : { x: w.x, y: w.y, w: w.w, h: w.h }; }
function deskUnseen() {
  const out = new Set();
  if (!desk.on || !desk.d) return out;
  const area = deskArea(), shown = desk.d.stack.filter(id => desk.d.windows[id] && desk.wins[id] && !desk.d.windows[id].min);
  for (const id of Object.keys(desk.wins)) {
    const w = desk.d.windows[id]; if (!w) continue;
    if (w.min) { out.add(id); continue; }
    const at = shown.indexOf(id);
    if (at >= 0 && PantheonActive.covered(deskRect(id, area), shown.slice(at + 1).map(k => deskRect(k, area)))) out.add(id);
  }
  return out;
}
PantheonActive.setPageSeen(id => !(desk.on && desk.unseen && desk.unseen.has(id)));

function deskFront() { const s = desk.d ? desk.d.stack.filter(id => desk.d.windows[id] && !desk.d.windows[id].min) : []; return s[s.length - 1] || null; }

// Called by show(id): the page's window is made (or shown again) and brought to the front before the page draws.
function deskFocus(id) {
  if (!desk.on) return;
  deskMake(id);
  // What the page had when it drew: a window drawn before the game data or the account arrived is drawn again when
  // they come (deskDataChanged; bug hunt 2, BH2-001).
  desk.wins[id].drawn = deskHas();
  desk.wins[id].stale = false;
  desk.d.windows[id].min = false;
  deskRaise(id, true);
  deskSaveSoon();
}

// To the front without drawing again (a press inside a window behind brings it forward and keeps what it shows).
function deskRaise(id, quiet) {
  // A window never drawn yet (it was minimised when Pantheon opened) is drawn as it comes forward.
  if (!quiet && desk.wins[id] && (!desk.wins[id].body.childNodes.length || desk.wins[id].stale)) { show(id); return; }
  desk.d.stack = PantheonDesktop.toFront(desk.d.stack, id);
  for (const k of Object.keys(desk.wins)) { deskPlace(k); desk.wins[k].win.classList.toggle('desk-front', k === id); }
  deskSetMain(desk.wins[id].body);
  if (!quiet) {
    current = id;
    if (typeof renderNav === 'function') renderNav();
    const appName = typeof appUpdate !== 'undefined' && appUpdate && appUpdate.developer ? 'Pantheon (dev build)' : 'Pantheon';
    document.title = id === 'home' ? appName : deskTitle(id) + ' \u2014 ' + appName;
    deskSaveSoon();
  }
  deskTasks();
}

function deskAfterGone(id) {
  if (deskFront()) { if (current !== deskFront()) deskRaise(deskFront()); else deskTasks(); }
  else {
    for (const k of Object.keys(desk.wins)) desk.wins[k].win.classList.remove('desk-front');
    deskSetMain(null);
    // No page is open now: the refreshes that draw the open page again (show(current)) must not bring a closed
    // window back.
    current = null;
    if (typeof renderNav === 'function') renderNav();
    deskTasks();
  }
}

// (Bug hunt 2, BH2-001) The game data and the account, as a page drawing now would find them.
function deskHas() {
  return { data: typeof catalogue !== 'undefined' && !!catalogue, account: typeof account !== 'undefined' && !!account };
}
// The pages the Pages layout draws again whenever the account is read again (refreshAccounts in main.js), and Kairos,
// whose Nightwave, Dark Refractory, Archimedea and Helminth tabs show the account (2026-12-18; in the Pages layout its
// own minute timer draws it again).
const DESK_ACCOUNT_PAGES = ['home', 'muninn', 'janus', 'ebisu', 'kairos'];
// Called when the game data or the account arrive or change (main.js: refreshData, refreshAccounts, loadCatalogue):
// every open window drawn without what has come since, and the account's own pages when the account changed, is
// drawn again: those shown at once, back to front (the front one stays in front), the minimised ones when they come
// forward. Soon, once: several callers in a row draw once.
function deskDataChanged(accountChanged) {
  if (!desk.on) return;
  desk.accountChanged = desk.accountChanged || !!accountChanged;
  clearTimeout(desk.dataTimer);
  desk.dataTimer = setTimeout(() => { const a = desk.accountChanged; desk.accountChanged = false; deskRedrawStale(a); }, 0);
}
function deskRedrawStale(accountChanged) {
  if (!desk.on) return [];
  const has = deskHas(), drawn = [];
  const needs = id => {
    const w = desk.wins[id], was = w && w.drawn;
    if (!w || !w.body.childNodes.length) return false;
    return !was || (has.data && !was.data) || (has.account !== was.account) || (accountChanged && DESK_ACCOUNT_PAGES.indexOf(id) >= 0);
  };
  const front = deskFront();
  for (const id of desk.d.stack.slice()) {
    if (!needs(id)) { if (!desk.d.windows[id].min) deskRaise(id, true); continue; }
    if (desk.d.windows[id].min) { desk.wins[id].stale = true; continue; }
    show(id); drawn.push(id);
  }
  if (front && deskFront() !== front) deskRaise(front, true);
  if (front && desk.wins[front]) deskSetMain(desk.wins[front].body);
  current = front || null;
  if (typeof renderNav === 'function') renderNav();
  return drawn;
}

// (2026-12-18, lazy data) The open windows of these pages drawn again (main.js lazyArrived: the drop tables or the
// history came): those shown at once, back to front with the front one kept in front, the minimised ones when they
// come forward.
function deskRedrawPages(ids) {
  if (!desk.on) return [];
  const front = deskFront(), drawn = [];
  for (const id of desk.d.stack.slice()) {
    const w = desk.wins[id];
    if (ids.indexOf(id) < 0 || !w || !w.body.childNodes.length) continue;
    if (desk.d.windows[id].min) { w.stale = true; continue; }
    show(id); drawn.push(id);
  }
  if (front && deskFront() !== front) deskRaise(front, true);
  if (front && desk.wins[front]) deskSetMain(desk.wins[front].body);
  current = front || null;
  if (typeof renderNav === 'function') renderNav();
  return drawn;
}

function deskMinimise(id) { const had = deskHadFocus(id); desk.d.windows[id].min = true; deskPlace(id); deskAfterGone(id); deskSaveSoon(); deskFocusAfterGone(had); }
// (a11y pass) A window minimised or closed that had the keyboard's focus hands it to the window now in front (its
// title bar), or to Start with none left: it fell to the page's start, and the next Tab began from the top.
function deskHadFocus(id) { const n = desk.wins[id]; return !!(n && document.activeElement && n.win.contains(document.activeElement)); }
function deskFocusAfterGone(had) {
  if (!had) return;
  const f = deskFront(), title = f && desk.wins[f] ? desk.wins[f].win.querySelector('.desk-title') : null;
  const to = title || document.getElementById('menuButton');
  if (to) to.focus({ preventScroll: true });
}
// Restored from maximised, a window settles on the desktop as it is now (it may have shrunk meanwhile).
function deskMaxToggle(id) {
  const w = desk.d.windows[id]; w.max = !w.max;
  if (!w.max) Object.assign(w, PantheonDesktop.settle(w, deskArea(), deskMin(id)));
  deskPlace(id); deskSaveSoon();
}
// "Fit to screen": all of the window on the desktop.
function deskFit(id) {
  const w = desk.d.windows[id]; if (!w) return;
  Object.assign(w, PantheonDesktop.fit(w, deskArea(), deskMin(id)), { max: false });
  deskPlace(id); deskSaveSoon();
}
// The desktop changed size (Pantheon's window resized, the taskbar moved): every window settles on it. Not while
// the desktop is too small to be real (Pantheon's window minimised), which would shrink every window for nothing.
function deskSettleAll() {
  if (!desk.on || !desk.d) return;
  const a = deskArea();
  if (a.w < 200 || a.h < 150) return;
  let moved = false;
  for (const id of Object.keys(desk.wins)) {
    const w = desk.d.windows[id], s = PantheonDesktop.settle(w, a, deskMin(id));
    if (s.x !== w.x || s.y !== w.y || s.w !== w.w || s.h !== w.h) { Object.assign(w, s); moved = true; }
    deskPlace(id);
  }
  if (moved) deskSaveSoon();
}
function deskClose(id) {
  const n = desk.wins[id]; if (!n) return;
  const had = deskHadFocus(id);
  n.win.remove();
  delete desk.wins[id]; delete desk.d.windows[id];
  desk.d.stack = desk.d.stack.filter(s => s !== id);
  deskSeenSoon();
  deskAfterGone(id);
  deskSaveSoon();
  deskFocusAfterGone(had);
}

// Moving by the title bar (let go at an edge: snapped). The title bar stays on the desktop all the way: never above
// its top, never all off a side.
function deskDrag(id, handle) {
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const w = desk.d.windows[id], area = deskArea(), box = document.getElementById('deskArea').getBoundingClientRect();
    const start = { px: e.clientX, py: e.clientY, x: w.x, y: w.y, w: w.w, h: w.h };
    if (w.max) { w.max = false; Object.assign(w, PantheonDesktop.settle(w, area, deskMin(id))); start.w = w.w; start.h = w.h; start.x = w.x = Math.round(e.clientX - box.left - w.w / 2); start.y = w.y = 0; }
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* a made-up pointer in the tests */ }
    const moveTo = ev => {
      Object.assign(w, PantheonDesktop.clamp({ x: start.x + ev.clientX - start.px, y: start.y + ev.clientY - start.py, w: w.w, h: w.h }, area, deskMin(id)));
      deskPlace(id);
    };
    const up = ev => {
      handle.removeEventListener('pointermove', moveTo); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      const s = ev.type === 'pointercancel' ? null : PantheonDesktop.snap({ x: ev.clientX - box.left, y: ev.clientY - box.top }, area);
      if (s && s.max) w.max = true; else Object.assign(w, PantheonDesktop.clamp(s || w, area, deskMin(id)));
      deskPlace(id); deskSaveSoon();
    };
    handle.addEventListener('pointermove', moveTo); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  });
}
// Sizing by an edge or a corner (mouse, pen or touch: the pointer is captured, so a fast drag keeps the window). The
// far side stays put; the size is saved with the place.
function deskSizer(id, handle, edge) {
  handle.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const w = desk.d.windows[id]; if (!w || w.max) return;
    e.preventDefault(); e.stopPropagation();
    const area = deskArea(), min = deskMin(id), start = { x: w.x, y: w.y, w: w.w, h: w.h }, px = e.clientX, py = e.clientY;
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* a made-up pointer in the tests */ }
    const win = desk.wins[id] && desk.wins[id].win;
    if (win) win.classList.add('desk-sizing');
    const moveTo = ev => { Object.assign(w, PantheonDesktop.resize(start, edge, ev.clientX - px, ev.clientY - py, area, min)); deskPlace(id); };
    const up = () => {
      handle.removeEventListener('pointermove', moveTo); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      if (win) win.classList.remove('desk-sizing');
      deskPlace(id); deskSaveSoon();
    };
    handle.addEventListener('pointermove', moveTo); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  });
}

// ---- Saving the layout (in the helper's settings; not through saveSettings, which would draw Settings again) ----
function deskSaveSoon() {
  clearTimeout(desk.saveTimer);
  desk.saveTimer = setTimeout(() => { if (desk.on) deskSaveNow(); }, 700);
}
async function deskSaveNow() {
  clearTimeout(desk.saveTimer);
  const text = PantheonDesktop.save(desk.d);
  if (text === userSettings.desktop && !desk.unsaved) return;
  userSettings.desktop = text;
  try { await api('/api/settings', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ desktop: text }) }); desk.unsaved = false; }
  catch (e) { desk.unsaved = true; }   // kept for this run, and saved at a later look (deskWatch)
}

// A desktop option changed in Settings or a menu.
function deskSet(key, value) { if (!desk.d) return; desk.d[key] = value; deskOptions(); deskSaveSoon(); if (current === 'settings') show('settings'); }
function deskReset() {
  for (const id of Object.keys(desk.wins)) deskClose(id);
  desk.d = PantheonDesktop.clean('', deskPageList().map(p => p.id));
  deskIcons(); deskOptions(); show('home'); deskSaveSoon();
}

// ---- The world state button: the header's world tabs, in one list over the taskbar ----
// Pointing at the button shows the list, as the tray's other parts do; a click (or Enter) keeps it open until a click
// elsewhere, the button again, or Escape (an Escape first closes a tab's own list that is open). The list stays open
// while one of its tabs is open. The icon is drawn for Pantheon after the game's Navigation icon (app/img/world/
// sources.json): redrawn by hand from the owner's screenshot of it, no game pixels copied.
function deskWorldGroup() {
  const group = el('div', { class: 'desk-world', id: 'deskWorld' });
  const setOpen = on => {
    group.classList.toggle('open', on);
    btn.setAttribute('aria-expanded', String(on));
    if (on && typeof infoCard !== 'undefined' && infoCard.anchor() === btn) infoCard.hide();   // its tip would cover the list
  };
  const btn = el('button', { class: 'desk-tray-btn desk-world-btn', id: 'deskWorldBtn', type: 'button', 'aria-description': 'World state: what is on in the game now',
    'aria-label': 'World state', 'aria-expanded': 'false', 'aria-controls': 'deskWorldPop',
    onclick: e => { e.stopPropagation(); setOpen(!group.classList.contains('open')); } },
    el('span', { class: 'world-ico world-ico-nav', 'aria-hidden': 'true' }));
  group.append(btn, el('div', { class: 'desk-world-pop', id: 'deskWorldPop', role: 'group', 'aria-label': 'World state' }));
  group.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !group.classList.contains('open')) return;
    if (typeof worldTabsState !== 'undefined' && worldTabsState.pinned) return;   // the tab's own list closes first
    setOpen(false); btn.focus();
  });
  return group;
}
// (2026-12-18, the owner: Nightwave, Dark Refractory, Archimedea and Helminth "are worldstate related") Under the
// world tabs, one row for each of the game's weekly and rotating screens; a row opens Kairos on that screen's tab
// (kairosOpenTab, app/js/kairos.js) and closes the list, as opening a page from the Start menu closes it.
function deskWorldScreens() {
  const list = typeof KAIROS_SCREENS !== 'undefined' ? KAIROS_SCREENS : [];
  const close = () => {
    const g = document.getElementById('deskWorld'); if (g) g.classList.remove('open'); const b = document.getElementById('deskWorldBtn'); if (b) b.setAttribute('aria-expanded', 'false');
    // (bug hunt 4) A world tab's list pinned open keeps the whole list up (.desk-world-pop:has(.world-tab.open)), and
    // the row's click stops before the document's click that would unpin it: unpinned here.
    if (typeof worldTabsState !== 'undefined' && worldTabsState.pinned) { worldTabsState.pinned = ''; worldTabsState.held = ''; if (typeof worldTabsDraw === 'function') worldTabsDraw(); }
  };
  return el('div', { class: 'desk-world-screens', id: 'deskWorldScreens', role: 'group', 'aria-label': 'Weekly screens, in Kairos' },
    el('div', { class: 'desk-world-screens-head', 'aria-hidden': 'true' }, 'In Kairos'),
    ...list.map(t => el('button', { class: 'world-button desk-world-screen', type: 'button', 'data-screen': t.id, 'aria-label': t.label + ': open in Kairos',
      onclick: e => { e.stopPropagation(); close(); if (typeof kairosOpenTab === 'function') kairosOpenTab(t.id); } },
      el('span', { class: 'world-name' }, t.label))));
}
// A click elsewhere closes it (one listener for the run, so turning the desktop on and off adds none).
document.addEventListener('click', e => {
  const group = document.getElementById('deskWorld');
  if (!group || !group.classList.contains('open') || group.contains(e.target) || !document.contains(e.target)) return;
  group.classList.remove('open');
  document.getElementById('deskWorldBtn').setAttribute('aria-expanded', 'false');
});

// ---- The taskbar ----
function deskTaskbar() {
  const bell = el('button', { class: 'desk-tray-btn desk-bell', id: 'deskBell', type: 'button', 'aria-label': 'Notifications', 'aria-haspopup': 'dialog', onclick: e => { e.stopPropagation(); deskBellOpen(); } }, '\u{1F514}', el('span', { class: 'desk-count', id: 'deskBellCount', hidden: true }));
  const clock = el('button', { class: 'desk-tray-btn desk-clock', id: 'deskClock', type: 'button', 'aria-haspopup': 'dialog', onclick: e => { e.stopPropagation(); deskCalendarOpen(); } });
  return el('div', { class: 'taskbar', role: 'toolbar', 'aria-label': 'Taskbar' },
    el('div', { id: 'deskStartSpot', class: 'desk-start-spot' }),
    el('button', { class: 'desk-todo', id: 'deskToDo', type: 'button', hidden: true, onclick: () => show('kairos') }),
    el('div', { class: 'desk-bar', id: 'deskBar', role: 'group', 'aria-label': 'Pages pinned to the taskbar' }),
    el('div', { class: 'desk-tasks', id: 'deskTasks', role: 'group', 'aria-label': 'Open windows' }),
    el('div', { class: 'desk-tray', id: 'deskTray' }), bell, clock);
}

// The taskbar's buttons: the pages pinned to it first (plan 54, left for later: "pinned pages"), each marked when its
// window is open, then the windows open that are not pinned. A pinned page's window has no second button.
function deskTasks() {
  const box = document.getElementById('deskTasks'), bar = document.getElementById('deskBar'); if (!box) return;
  const front = deskFront(), pins = desk.d.bar || [];
  const task = (id, pinned) => {
    const open = !!desk.wins[id], w = desk.d.windows[id];
    const b = el('button', {
      class: 'desk-task' + (pinned ? ' desk-task-pin' : '') + (open ? ' desk-task-open' : '') + (id === front ? ' desk-task-front' : '') + (open && w && w.min ? ' desk-task-min' : ''), type: 'button',
      'aria-label': deskTitle(id) + (pinned ? ', pinned' : '') + (open && w && w.min ? ', minimised' : ''), 'data-page': id, 'aria-pressed': String(id === front),
      onclick: () => { if (id === front) deskMinimise(id); else show(id); },
      oncontextmenu: e => { e.preventDefault(); deskMenu(e, deskPageMenu(id)); }
    }, deskMonogram(id), el('span', {}, id === 'home' ? 'Home' : deskPage(id).name));
    if (pinned) {
      b.draggable = true;
      b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', 'bar:' + id); e.dataTransfer.effectAllowed = 'move'; });
      b.addEventListener('dragover', e => e.preventDefault());
      b.addEventListener('drop', e => {
        e.preventDefault();
        const from = String(e.dataTransfer.getData('text/plain') || '').replace(/^bar:/, ''); if (!from || from === id) return;
        desk.d.bar = PantheonDesktop.barPin(desk.d.bar, from, true, id); deskTasks(); deskSaveSoon();
      });
    }
    return b;
  };
  if (bar) { bar.replaceChildren(...pins.map(id => task(id, true))); bar.hidden = !pins.length; }
  box.replaceChildren(...Object.keys(desk.wins).filter(id => pins.indexOf(id) < 0).map(id => task(id, false)));
}

// What a page's menu offers (a window's title bar, its taskbar button, the Start menu): open it, and pin or unpin it
// on the taskbar and on the desktop.
function deskPageMenu(id, more) {
  const onBar = (desk.d.bar || []).indexOf(id) >= 0, onDesk = desk.d.pinned.indexOf(id) >= 0;
  return [['Open', () => show(id)]].concat(more || [],
    [[onBar ? 'Unpin from the taskbar' : 'Pin to the taskbar', () => deskBarPin(id, !onBar)], [onDesk ? 'Unpin from the desktop' : 'Pin to the desktop', () => deskPin(id, !onDesk)]]);
}
function deskBarPin(id, on) {
  desk.d.bar = PantheonDesktop.barPin(desk.d.bar, id, on);
  deskTasks(); deskSaveSoon();
}

// "To do": today's checklist from Kairos, as Home says it ("7 left today \u00b7 Sortie in 11 h").
function deskToDoText(now) {
  if (typeof kairosState === 'undefined' || !kairosState || typeof PantheonKairos === 'undefined') return null;
  let list = null, next = null;
  try {
    const world = typeof kairosWorld !== 'undefined' && kairosWorld ? kairosWorld.world : null;
    list = PantheonKairos.checklist(kairosState, now, world, kairosNightwave(world, now), kairosGame(world, now));
    next = PantheonKairos.timeline(world, now).filter(t => t.to > now).sort((a, b) => a.to - b.to)[0] || null;
  } catch (e) { return null; }
  if (!list) return null;
  return (list.left.day ? list.left.day + ' left today' : 'Today\u2019s list done') + (next && typeof kairosIn === 'function' ? ' \u00b7 ' + next.name + ' ' + kairosIn(next.to, now) : '');
}
function deskToDoDraw() {
  const b = document.getElementById('deskToDo'); if (!b) return;
  const t = desk.d.toDo ? deskToDoText(Date.now()) : null;
  b.hidden = !t;
  if (t) b.replaceChildren(el('span', { class: 'desk-todo-label' }, 'To do:'), ' ', t);
}

// ---- The clock and its calendar ----
function deskClockDraw() {
  const b = document.getElementById('deskClock'); if (!b || !desk.d) return;
  const now = Date.now(), r = PantheonDesktop.resets(now);
  b.textContent = PantheonDesktop.clockText(now, desk.d.clock24);
  b.title = new Date(now).toLocaleDateString(PantheonFormat.locale(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
    + '\nDaily reset: ' + PantheonDesktop.clockText(r.day, desk.d.clock24) + '\nWeekly reset: ' + new Date(r.week).toLocaleDateString(PantheonFormat.locale(), { weekday: 'long' }) + ' ' + PantheonDesktop.clockText(r.week, desk.d.clock24);
}

// (a11y pass) A pop-up takes the keyboard (its first button) and gives it back to what opened it on Escape; one drawn
// again in its place (the calendar's month buttons, "Clear all") keeps the button in use; Tab out of it closes it.
function deskPopOpen(node, anchor) {
  const old = desk.pop, inOld = old && old.contains(document.activeElement) ? document.activeElement : null;
  const opener = old ? old._opener : (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
  const using = inOld ? (inOld.getAttribute('aria-label') || inOld.textContent) : null;
  deskPopClose();
  node.classList.add('desk-pop');
  node._opener = opener;
  document.getElementById('desk').append(node);
  desk.pop = node;
  if (anchor) { const a = anchor.getBoundingClientRect(); node.style.right = Math.max(4, window.innerWidth - a.right) + 'px'; }
  const away = e => { if (!node.contains(e.target)) deskPopClose(); };
  const esc = e => { if (e.key === 'Escape') deskPopClose(true); };
  const out = e => { if (e.relatedTarget && !node.contains(e.relatedTarget) && desk.pop === node) deskPopClose(); };
  node.addEventListener('focusout', out);
  setTimeout(() => { document.addEventListener('pointerdown', away); document.addEventListener('keydown', esc); }, 0);
  node._off = () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); node.removeEventListener('focusout', out); };
  const again = using ? [...node.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent) === using) : null;
  const first = again || node.querySelector('button');
  if (first && (inOld || opener)) first.focus({ preventScroll: true });
}
function deskPopClose(giveBack) {
  if (!desk.pop) return;
  const pop = desk.pop, opener = pop._opener;
  if (pop._off) pop._off();
  pop.remove(); desk.pop = null;
  if (giveBack && opener && opener.isConnected) opener.focus({ preventScroll: true });
}

function deskCalendarOpen(offset) {
  const now = Date.now(), t = new Date(now), at = new Date(t.getFullYear(), t.getMonth() + (offset || 0), 1);
  const weeks = PantheonDesktop.month(at.getFullYear(), at.getMonth(), now), r = PantheonDesktop.resets(now);
  const inText = x => (typeof kairosIn === 'function' ? kairosIn(x, now) : new Date(x).toLocaleString(PantheonFormat.locale()));
  const pop = el('div', { class: 'desk-calendar', role: 'dialog', 'aria-label': 'Calendar' },
    el('div', { class: 'desk-cal-head' },
      el('button', { type: 'button', class: 'btn btn-secondary', 'aria-label': 'Month before', onclick: () => deskCalendarOpen((offset || 0) - 1) }, '\u2039'),
      el('strong', {}, at.toLocaleDateString(PantheonFormat.locale(), { month: 'long', year: 'numeric' })),
      el('button', { type: 'button', class: 'btn btn-secondary', 'aria-label': 'Month after', onclick: () => deskCalendarOpen((offset || 0) + 1) }, '\u203a')),
    el('table', { class: 'desk-cal' }, el('thead', {}, el('tr', {}, ...['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(d => el('th', {}, d)))),
      el('tbody', {}, ...weeks.map(w => el('tr', {}, ...w.map(c => el('td', { class: c && c.today ? 'desk-cal-today' : '' }, c ? String(c.d) : '')))))),
    el('p', { class: 'dim' }, 'Daily reset ' + inText(r.day) + '. Weekly reset ' + inText(r.week) + '.'),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { deskPopClose(); show('kairos'); } }, 'Open Kairos'));
  deskPopOpen(pop, document.getElementById('deskClock'));
}

// ---- Notifications: a toast above the tray, and the bell's list (this run only, newest first) ----
// page: the page a notification opens, or a function that opens it (the year in review opens on its own tab).
function deskOpenNote(page) { if (typeof page === 'function') page(); else if (page) show(page); }
function deskNotify(key, text, page) {
  if (!desk.on || desk.seen[key]) return;
  desk.seen[key] = true;
  const note = { key, text, page, at: Date.now(), read: false };
  desk.notes.unshift(note);
  desk.notes = desk.notes.slice(0, 50);
  deskBellCount();
  const toast = el('button', { class: 'desk-toast', type: 'button', onclick: () => { note.read = true; deskBellCount(); toast.remove(); deskOpenNote(page); } }, el('strong', {}, 'Pantheon'), el('span', {}, text));
  const box = document.getElementById('deskToasts'); if (!box) return;
  box.append(toast);
  setTimeout(() => toast.remove(), 7000);
}
function deskBellCount() {
  const n = desk.notes.filter(x => !x.read).length, c = document.getElementById('deskBellCount');
  if (c) { c.hidden = !n; c.textContent = String(n); }
  // (a11y pass) the count is in the button's name: its own aria-label hid the number inside it
  const bell = document.getElementById('deskBell'); if (bell) bell.setAttribute('aria-label', n ? 'Notifications, ' + n + ' new' : 'Notifications');
}
function deskBellOpen() {
  for (const n of desk.notes) n.read = true;
  deskBellCount();
  const pop = el('div', { class: 'desk-notes', role: 'dialog', 'aria-label': 'Notifications' },
    el('div', { class: 'desk-cal-head' }, el('strong', {}, 'Notifications'),
      desk.notes.length ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { desk.notes = []; deskBellOpen(); } }, 'Clear all') : null),
    desk.notes.length ? el('div', { class: 'desk-note-list' }, ...desk.notes.map(n => el('button', { class: 'desk-note', type: 'button', onclick: () => { deskPopClose(); deskOpenNote(n.page); } },
      el('span', {}, n.text), el('span', { class: 'dim' }, PantheonDesktop.clockText(n.at, desk.d.clock24)))))
      : el('p', { class: 'dim' }, 'Nothing new. What Pantheon has to tell you shows here.'));
  deskPopOpen(pop, document.getElementById('deskBell'));
}

// (Bug hunt 2, BH2-006) The year in review opens as Home's own line opens it: on Janus's review tab, for that year
// (which also marks it seen, so it is not announced again).
function deskOpenYear() {
  const line = typeof yearHomeLine === 'function' ? yearHomeLine() : null, link = line && line.querySelector('a');
  if (link) link.click(); else { if (typeof PantheonBlocks !== 'undefined') PantheonBlocks.rememberTab('janus', 'review'); show('janus'); }
}

// What Pantheon already tells (on Home and in its pages), said once a run as a notification.
function deskWatch() {
  if (!desk.on) return;
  // Pages draw only inside windows: should anything have left the id "main" elsewhere, it goes back where it belongs.
  if (deskSurfaceProblems().length) { const f = deskFront(); deskSetMain(f ? desk.wins[f].body : null); }
  deskClockDraw();
  deskToDoDraw();
  if (desk.unsaved) deskSaveNow();   // (2026-12-27, code review) the windows' places the helper could not save last time
  try { if (typeof yearHomeLine === 'function' && yearHomeLine()) deskNotify('year', 'Your year in review is ready.', deskOpenYear); } catch (e) { }
  try { if (typeof deCheckLine === 'function' && deCheckLine(true) && deCheckState.report) deskNotify('decheck-' + deCheckState.report.at, deCheckLine(true).textContent, 'hermes'); } catch (e) { }
  try { if (typeof settingsNote === 'string' && settingsNote) deskNotify('settings-note', settingsNote, 'settings'); } catch (e) { }   // (2026-12-23) settings.json mended
  try { if (typeof alertsBell === 'function') alertsBell(deskNotify).catch(() => null); } catch (e) { }   // (2026-12-25) the player's own alerts
  try { if (typeof appUpdateAvailable === 'function' && appUpdateAvailable()) deskNotify('update-' + appUpdate.latest, 'Pantheon ' + appUpdate.latest + ' is available.', 'settings'); } catch (e) { }
}

// ---- The desktop's icons: pinned pages, dragged to arrange, a menu on right-click ----
function deskIcons() {
  const box = document.getElementById('deskIcons'); if (!box) return;
  box.replaceChildren(...desk.d.pinned.map(id => {
    const p = deskPage(id);
    // (Bug hunt 2, BH2-010) Named by an aria-label: the tip and a screen reader read the name, not the monogram's
    // letter run into it ("HHephaestusBuild").
    // (a11y pass) A button a screen reader says is a button (it was a "list item", which drops the button's role), and
    // one that opens with Enter, Space and a screen reader's own press (a click with no mouse count, e.detail 0);
    // a mouse still opens it with a double-click.
    const b = el('button', { class: 'desk-icon', type: 'button', draggable: 'true', 'data-page': id, 'aria-label': deskTitle(id), 'aria-description': p.does || null,
      ondblclick: () => show(id), onclick: e => { if (e.detail === 0) show(id); },
      oncontextmenu: e => { e.preventDefault(); deskMenu(e, deskPageMenu(id)); } },
      deskMonogram(id), el('span', { class: 'desk-icon-name' }, id === 'home' ? 'Home' : p.name), el('span', { class: 'desk-icon-job' }, id === 'home' ? '' : (p.menu || '')));
    b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; });
    b.addEventListener('dragover', e => e.preventDefault());
    b.addEventListener('drop', e => {
      e.preventDefault();
      // (BH3-002) Only another icon of the desktop is moved here: anything else dropped (a Home widget, text) is not a page.
      const from = e.dataTransfer.getData('text/plain'); if (!from || from === id || desk.d.pinned.indexOf(from) < 0) return;
      const list = desk.d.pinned.filter(x => x !== from); list.splice(list.indexOf(id), 0, from);
      desk.d.pinned = list; deskIcons(); deskSaveSoon();
    });
    return b;
  }));
}
function deskPin(id, on) {
  desk.d.pinned = desk.d.pinned.filter(x => x !== id).concat(on ? [id] : []);
  deskIcons(); deskSaveSoon();
}

function deskMenu(e, items) {
  const m = el('div', { class: 'desk-menu', role: 'menu' }, ...items.map(([label, fn]) => el('button', { type: 'button', role: 'menuitem', class: 'desk-menu-item', onclick: () => { deskPopClose(); fn(); } }, label)));
  deskPopOpen(m);
  m.style.left = Math.min(e.clientX, window.innerWidth - 240) + 'px';
  m.style.top = Math.min(e.clientY, window.innerHeight - 40 - items.length * 34) + 'px';
  m.style.bottom = 'auto'; m.style.right = 'auto';
  const first = m.querySelector('button'); if (first) first.focus();
  // (a11y pass) a menu is walked with the arrow keys, Home and End
  m.addEventListener('keydown', ev => {
    const all = [...m.querySelectorAll('[role="menuitem"]')], at = all.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[ev.key];
    if (to === undefined || !all.length) return;
    ev.preventDefault();
    all[(to + all.length) % all.length].focus();
  });
}

const DESK_WALLPAPERS = { theme: 'The theme\u2019s own', hill: 'Sky and hill', grid: 'Blueprint grid', stars: 'Night sky', none: 'Plain' };
function deskBackMenu(e) {
  e.preventDefault();
  deskMenu(e, Object.entries(DESK_WALLPAPERS).map(([id, name]) => [(desk.d.wallpaper === id ? '\u2713 ' : '') + 'Wallpaper: ' + name, () => deskSet('wallpaper', id)])
    .concat(Object.keys(desk.wins).some(id => !desk.d.windows[id].min && !desk.d.windows[id].max && !PantheonDesktop.fits(desk.d.windows[id], deskArea())) ? [['Fit every window to the screen', () => { for (const id of Object.keys(desk.wins)) if (!desk.d.windows[id].min) deskFit(id); }]] : [])
    .concat([['Desktop settings', () => { if (typeof PantheonBlocks !== 'undefined') PantheonBlocks.rememberTab('settings', 'desktop'); show('settings'); }]]));
}

// In the Start menu, a page's right-click pins it to the desktop.
document.addEventListener('contextmenu', e => {
  if (!desk.on) return;
  const item = e.target.closest && e.target.closest('#sideNav .side-item');
  if (!item || !item.dataset.page) return;
  const id = item.dataset.page;
  e.preventDefault();
  deskMenu(e, deskPageMenu(id).map(m => (m[0] === 'Open' ? ['Open', () => { show(id); toggleMenu(false); }] : m)));
});

// Ctrl+` brings the next window forward (Shift goes the other way).
document.addEventListener('keydown', e => {
  if (!desk.on || !e.ctrlKey || e.key !== '`') return;
  e.preventDefault();
  const id = PantheonDesktop.cycle(desk.d.stack, desk.d.windows, e.shiftKey);
  if (id) show(id);
});
window.addEventListener('resize', deskSettleAll);

// ---- Settings > Desktop ----
function renderDesktopSettings() {
  const choice = (label, on, fn) => el('button', { class: 'btn ' + (on ? 'btn-main' : 'btn-secondary'), type: 'button', 'aria-pressed': String(!!on), onclick: fn }, label);
  const layout = userSettings.layout === 'desktop' ? 'desktop' : 'pages';
  const out = [el('section', { class: 'section' }, el('h2', {}, 'Layout'),
    el('p', { class: 'dim' }, 'Sidebar: one page at a time, with every page listed at the left. Desktop: each page in a window of its own, with a taskbar, a Start menu, a clock and notifications.'),
    el('div', { class: 'row' }, choice('Sidebar', layout === 'pages', () => saveSettings({ layout: 'pages' })), choice('Desktop', layout === 'desktop', () => saveSettings({ layout: 'desktop' }))))];
  if (!desk.on) { out.push(el('p', { class: 'dim' }, 'The desktop\u2019s own settings show here when the Desktop layout is on.')); return out; }
  const d = desk.d;
  out.push(el('section', { class: 'section' }, el('h2', {}, 'Wallpaper'),
    el('p', { class: 'dim' }, 'The look follows your theme (Settings, Look); the 1999 theme is a late-90s desktop.'),
    el('div', { class: 'desk-wp-row' }, ...Object.entries(DESK_WALLPAPERS).map(([id, name]) => el('button', { class: 'desk-wp-pick wp-' + id + (d.wallpaper === id ? ' desk-wp-on' : ''), type: 'button', 'aria-pressed': String(d.wallpaper === id), onclick: () => deskSet('wallpaper', id) }, el('span', {}, name))))));
  out.push(el('section', { class: 'section' }, el('h2', {}, 'Taskbar'),
    el('div', { class: 'row' }, el('span', {}, 'Place:'), choice('Bottom', !d.taskbarTop, () => deskSet('taskbarTop', false)), choice('Top', d.taskbarTop, () => deskSet('taskbarTop', true))),
    el('div', { class: 'row' }, el('span', {}, 'Clock:'), choice('12 hours', !d.clock24, () => deskSet('clock24', false)), choice('24 hours', d.clock24, () => deskSet('clock24', true))),
    el('div', { class: 'row' }, el('span', {}, 'To do (today\u2019s list from Kairos):'), choice('Shown', d.toDo, () => deskSet('toDo', true)), choice('Hidden', !d.toDo, () => deskSet('toDo', false)))));
  out.push(el('section', { class: 'section' }, el('h2', {}, 'Windows and icons'),
    el('p', { class: 'dim' }, 'Pin a page to the desktop or the taskbar with a right-click on it in the Start menu, on a window\u2019s title bar or on its taskbar button; drag icons and pinned buttons to arrange them. Drag a window\u2019s edge or corner to size it; a window is never taller than the desktop, and one partly off it has Fit to screen on its title bar\u2019s right-click menu. Ctrl+` brings the next window forward. Pantheon opens with the windows where you left them.'),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: deskReset }, 'Close every window and put the icons back')));
  return out;
}
