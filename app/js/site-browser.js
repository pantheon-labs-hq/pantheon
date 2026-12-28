// (2026-12-19) Iris, the site browser. Asked: "all the main functions of a browser, but locked down to certain
// websites... just a home page, tabs, forward/backward, home button, pre-defined bookmarks, and ability to
// select/copy/paste page content and URLs", then "editable list, keep logins"; then "I want the web page to exist
// inside of pantheon, but also have a button that pops it out like it currently is" and "the same window as Iris".
//
// Several of these sites refuse to be shown inside another page, so the pages are never in an iframe here. Inside
// Pantheon's own window, Iris's window holds them: the window lays web views of its own over the part of Iris's window
// this file keeps for them ([data-iris-view]), and asks this page, many times a second while Iris is open, whether
// they may show and where (irisHostAsk); it sends back the tabs, the note and now and then a still picture
// (irisFromHost), drawn under the view so that whatever covers Iris covers a picture. "Pop out" moves the pages to
// the site browser's own window (helper/Pantheon.SiteBrowser.psm1), "Bring it back" or closing that window moves them
// back. In the normal browser, or with "In a window of its own" chosen in Settings, this page opens that window instead.
// Sends: POST /api/sitebrowser/open, /popout { urls }, /bringback, /mode { mode }, /signout, /api/settings
// { siteBrowser }; nothing about what the pages show. The pure rules are in engine/iris.js.
'use strict';

const siteUi = { status: null, defaults: null, note: '', asking: false };
// Iris's view: what the window last sent (tabs, chosen tab, note, picture), the presses waiting for its next ask, and
// where the view's part was (to know it stopped moving).
const irisUi = { acts: [], tabs: [], sel: -1, note: '', offer: false, open: false, live: false, loading: false, failed: '', shot: '',
  popped: false, popping: false, rect: null, stableAt: 0, everOpened: false, pageNote: '', pollTimer: 0, shieldOpen: false };
// (2026-12-19) Ads and trackers: what Settings last read (GET /api/sitebrowser/filters).
const adUi = { status: null, note: '', busy: false };

async function siteAsk(path, body) {
  const answer = await fetch(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  let data = {};
  try { data = await answer.json(); } catch (e) { data = {}; }
  if (!answer.ok) throw new Error(data.error || ('HTTP ' + answer.status));
  return data;
}

function siteStatusSet(st) {
  siteUi.status = st;
  // The separate window open while Iris is chosen inside: it holds the pages (one of the two at a time).
  if (st && st.inside && st.mode !== 'window' && st.open && !irisUi.popping) irisUi.popped = true;
}

async function siteLoad() {
  try {
    const got = await api('/api/sitebrowser');
    siteStatusSet(got.status); siteUi.defaults = got.defaults;
  } catch (e) { siteUi.status = null; }
}

// Opens the site browser's own window (or brings it to the front); url: one of the list's sites, in a new tab.
async function siteOpen(url) {
  if (siteUi.asking) return;
  siteUi.asking = true;
  try {
    const got = await siteAsk('/api/sitebrowser/open', url ? { url } : {});
    siteStatusSet(got.status);
    siteUi.note = got.dry ? 'Pantheon is running as a stand-in here, so no window opens.' : got.action === 'front' ? 'The site browser is in front.' : 'The site browser is opening\u2026';
  } catch (e) { siteUi.note = e.message; }
  siteUi.asking = false;
  siteNoteDraw();
}

function siteList() { return Array.isArray(userSettings.siteBrowser) ? userSettings.siteBrowser : []; }
function siteHost(url) { try { return new URL(url).host; } catch (e) { return url; } }

function siteNoteDraw() {
  for (const n of document.querySelectorAll('[data-site-note]')) n.textContent = siteUi.note || '';
}

// Whether this Pantheon shows the sites inside Iris's window: Pantheon's own window can, and the player chose it.
function irisInside() { const st = siteUi.status; return !!(st && st.inside && st.mode !== 'window'); }
function irisDeskOn() { return typeof deskActive === 'function' && deskActive(); }

// Iris's page drawn again where it is: at once when it is in front, else when it next comes forward.
function irisRedrawPage() {
  if (irisDeskOn()) {
    const w = desk.wins && desk.wins.sites; if (!w) return;
    if (deskFront() === 'sites') show('sites'); else w.stale = true;
  } else if (current === 'sites') show('sites');
}

// ---- The page: Start menu and desktop icon ----
function renderSitesPage() {
  // Opened by the player's own click (the Start menu, the icon) with "a window of its own" chosen, the window opens at
  // once; drawn again by Pantheon itself (its windows put back at start), it does not.
  const byClick = !!(navigator.userActivation && navigator.userActivation.isActive);
  const st = siteUi.status;
  if (!st) {
    siteLoad().then(() => { if (byClick && siteUi.status && !irisInside()) siteOpen(); irisRedrawPage(); });
    return [el('h1', {}, 'Iris'), el('p', { class: 'dim' }, 'Loading\u2026')];
  }
  if (irisInside()) return irisPage();
  if (byClick) siteOpen();
  const tiles = siteList().map(s => el('button', { type: 'button', class: 'site-tile', onclick: () => siteOpen(s.url), 'aria-label': 'Open ' + s.name + ' in the site browser' },
    el('strong', {}, s.name), el('span', { class: 'dim' }, s.url.replace(/^https:\/\//, '').replace(/\/$/, ''))));
  return [
    el('h1', {}, 'Iris'), el('p', { class: 'lead' }, 'Warframe websites in a browser of their own.'),
    el('section', { class: 'section' }, el('h2', {}, 'Your sites'), el('div', { class: 'site-tiles' }, ...tiles)),
    el('section', { class: 'section' },
      !st.available ? el('p', { class: 'warn' }, st.why) : null,
      st.problem ? el('p', { class: 'warn' }, st.problem) : null,
      st.configNote ? el('p', { class: 'warn', role: 'status' }, st.configNote) : null,   // (2026-12-23) site-browser.json mended
      el('div', { class: 'row-actions' },
        el('button', { type: 'button', class: 'btn btn-main', onclick: () => siteOpen() }, st.open ? 'Bring the site browser to the front' : 'Open the site browser'),
        el('button', { type: 'button', class: 'btn btn-secondary', onclick: () => show('settings') }, 'Change the list')),
      el('p', { class: 'dim', 'data-site-note': '1', role: 'status' }, siteUi.note || ''),
      el('p', { class: 'dim' }, 'It opens in its own window: tabs, Back, Forward, Home, and copy and paste as usual. Links to any other site open in your normal browser. Sign-ins are kept between starts.'))
  ];
}

// ---- Iris's view inside Pantheon ----
function irisAct(act) { if (irisUi.acts.length < 20) irisUi.acts.push(act); }

function irisPage() {
  irisUi.everOpened = true;
  irisWatchPopped();
  const b = (label, title, fn, attrs) => el('button', Object.assign({ type: 'button', class: 'btn iris-btn', title, 'aria-label': title, onclick: fn }, attrs || {}), label);
  const root = el('div', { class: 'iris', 'data-iris': '1' },
    el('div', { class: 'iris-tabs', role: 'tablist', 'aria-label': 'Tabs', 'data-iris-tabs': '1' }),
    el('div', { class: 'iris-bar' },
      b('Back', 'Back', () => irisAct({ kind: 'back' }), { 'data-iris-back': '1' }),
      b('Forward', 'Forward', () => irisAct({ kind: 'forward' }), { 'data-iris-fwd': '1' }),
      b('Reload', 'Reload', () => irisAct({ kind: 'reload' })),
      b('Home', 'Home: the site list', () => irisAct({ kind: 'home' })),
      el('input', { class: 'field iris-address', type: 'text', readonly: 'readonly', spellcheck: 'false', 'aria-label': 'The page\u2019s address', 'data-iris-address': '1', value: '' }),
      b('Copy address', 'Copy the page\u2019s address', () => irisAct({ kind: 'copy' })),
      b('Shield', 'Ads and trackers blocked on this page', () => { irisUi.shieldOpen = !irisUi.shieldOpen; irisDraw(); }, { 'data-iris-shield': '1', 'aria-expanded': 'false' }),
      b('Pop out', 'Open these pages in a window of their own', () => irisPopOut(), { 'data-iris-pop': '1' })),
    // (2026-12-19) The shield's row: what was blocked on this page, and "Allow ads on this site". Part of the layout
    // (the view's part moves down for it), never over the view.
    el('div', { class: 'iris-shield-row', 'data-iris-shieldrow': '1', hidden: 'hidden' }),
    el('div', { class: 'iris-view', 'data-iris-view': '1' },
      el('img', { class: 'iris-shot', alt: '', 'data-iris-shot': '1', hidden: 'hidden' }),
      el('div', { class: 'iris-cover', 'data-iris-cover': '1' })),
    el('p', { class: 'iris-note', role: 'status', 'data-iris-note': '1', onclick: () => { if (irisUi.offer) { irisUi.offer = false; irisAct({ kind: 'offer' }); } } }));
  irisDraw(root);
  return [root];
}

// Iris's bar, tabs, note and cover drawn again in place from irisUi (the view's part is never redrawn: it stays put).
function irisDraw(rootIn) {
  const root = rootIn || document.querySelector('[data-iris]');
  if (!root) return;
  const st = siteUi.status || {};
  const tab = irisUi.tabs[irisUi.sel] || null;
  const q = s => root.querySelector(s);
  const tabsBox = q('[data-iris-tabs]');
  const items = irisUi.popped ? [] : irisUi.tabs.map((t, i) => el('div', { class: 'iris-tab' + (i === irisUi.sel ? ' on' : '') },
    el('button', { type: 'button', class: 'iris-tab-name', role: 'tab', 'aria-selected': i === irisUi.sel ? 'true' : 'false', title: t.title, onclick: () => irisAct({ kind: 'select', i }) }, PantheonIris.tabLabel(t.title)),
    el('button', { type: 'button', class: 'iris-tab-x', 'aria-label': 'Close ' + t.title, title: 'Close tab', onclick: () => irisAct({ kind: 'close', i }) }, '\u00d7')));
  if (!irisUi.popped) items.push(el('button', { type: 'button', class: 'iris-tab-new', 'aria-label': 'New tab', title: 'New tab', disabled: irisUi.tabs.length >= PantheonIris.MAX_TABS ? 'disabled' : null, onclick: () => irisAct({ kind: 'new' }) }, '+'));
  tabsBox.replaceChildren(...items);
  const off = irisUi.popped || irisUi.popping || !irisUi.live;
  for (const btn of root.querySelectorAll('.iris-bar button')) btn.disabled = off && !btn.hasAttribute('data-iris-pop') ? true : false;
  q('[data-iris-back]').disabled = off || !(tab && tab.back);
  q('[data-iris-fwd]').disabled = off || !(tab && tab.fwd);
  q('[data-iris-pop]').disabled = irisUi.popped || irisUi.popping;
  q('[data-iris-address]').value = irisUi.popped ? '' : (tab ? tab.url : '');
  irisShieldDraw(root, tab, off);
  const note = q('[data-iris-note]');
  note.textContent = irisUi.note || irisUi.pageNote || '';
  note.classList.toggle('iris-offer', !!irisUi.offer);
  const cover = q('[data-iris-cover]');
  if (irisUi.popped) {
    cover.replaceChildren(el('p', {}, 'Open in its own window.'), el('div', { class: 'row-actions' },
      el('button', { type: 'button', class: 'btn btn-main', onclick: () => irisBringBack() }, 'Bring it back'),
      el('button', { type: 'button', class: 'btn', onclick: () => siteOpen() }, 'Show the window')));
  } else {
    const why = st.dry ? 'Pantheon is running as a stand-in here, so no pages open.' : irisUi.failed ? 'The site browser could not start here: ' + irisUi.failed
      : irisUi.popping ? 'Moving the pages to a window of their own\u2026' : !irisUi.live ? 'Opening\u2026' : '';
    cover.replaceChildren(...(why ? [el('p', {}, why)] : []));
  }
  irisShotDraw(root);
}

// The shield button and its row, drawn in place (the row's height is kept while it is open, so the view does not jump).
function irisShieldDraw(root, tab, off) {
  const btn = root.querySelector('[data-iris-shield]');
  const row = root.querySelector('[data-iris-shieldrow]');
  if (!btn || !row) return;
  const sh = PantheonIris.cleanShield(tab && tab.shield);
  const label = PantheonIris.shieldLabel(sh);
  btn.textContent = label.text; btn.title = label.title; btn.setAttribute('aria-label', label.title);
  btn.disabled = !!off;
  btn.classList.toggle('iris-shield-on', sh.on && sh.n > 0);
  btn.setAttribute('aria-expanded', irisUi.shieldOpen && !off ? 'true' : 'false');
  const open = irisUi.shieldOpen && !off;
  if (row.hidden !== !open) row.hidden = !open;
  if (!open) return;
  const text = !sh.host ? 'Nothing is blocked on the home page.' : sh.allowed ? 'Ads are allowed on ' + sh.host + '.'
    : !sh.ready ? 'Ad blocking is starting…' : !sh.on ? 'Ad blocking is off.' : sh.n + (sh.n === 1 ? ' ad or tracker' : ' ads and trackers') + ' blocked on this page, plus anything blocked by Windows\u2019 tracking prevention.';
  const key = [text, sh.host, sh.allowed].join('|');
  if (row.dataset.key === key) return;
  row.dataset.key = key;
  const box = sh.host ? el('label', { class: 'iris-shield-allow' },
    el('input', { type: 'checkbox', checked: sh.allowed ? 'checked' : null, onchange: e => irisAct({ kind: 'ads', allow: !!e.target.checked }) }), ' Allow ads on ' + sh.host) : null;
  row.replaceChildren(...[el('span', { role: 'status' }, text), box,
    el('button', { type: 'button', class: 'btn iris-btn', onclick: () => { if (typeof openSettingsSection === 'function') openSettingsSection('data', 'Site browser'); else show('settings'); } }, 'Blocking settings')].filter(Boolean));
}

function irisShotDraw(rootIn) {
  const root = rootIn || document.querySelector('[data-iris]');
  const img = root && root.querySelector('[data-iris-shot]');
  if (!img) return;
  const on = !!irisUi.shot && irisUi.live && !irisUi.popped && !irisUi.popping;
  if (on && img.getAttribute('src') !== irisUi.shot) img.setAttribute('src', irisUi.shot);
  img.hidden = !on;
}

// Asked by Pantheon's window (many times a second while Iris is open): whether Iris holds pages, whether they show
// now and where, and the player's presses since the last ask. Coordinates are CSS pixels of this page's viewport.
function irisHostAsk() {
  const deskOn = irisDeskOn();
  const winOpen = deskOn ? !!(desk.wins && desk.wins.sites) : irisUi.everOpened;
  const open = PantheonIris.wantOpen({ mode: siteUi.status && siteUi.status.mode, inside: irisInside(), popped: irisUi.popped || irisUi.popping, windowOpen: winOpen });
  const view = document.querySelector('[data-iris-view]');
  let show = false, rect = null;
  if (open && view && view.isConnected) {
    const r = view.getBoundingClientRect();
    rect = { x: r.left, y: r.top, w: r.width, h: r.height };
    const now = performance.now();
    if (!PantheonIris.sameRect(rect, irisUi.rect)) { irisUi.rect = rect; irisUi.stableAt = now; }
    const w = deskOn && desk.d && desk.d.windows ? desk.d.windows.sites : null;
    const front = deskOn ? deskFront() === 'sites' : current === 'sites';
    // Something of the page over the view's part (a menu, a list, a window, a note): looked at point by point.
    const overlap = !PantheonIris.samplePoints(rect).every(([x, y]) => { const n = document.elementFromPoint(x, y); return !!n && view.contains(n); });
    show = PantheonIris.shouldShow({ open, hasView: true, min: !!(w && w.min), front, overlap, docVisible: document.visibilityState === 'visible', settled: PantheonIris.settled(now, irisUi.stableAt) });
  }
  return { v: 1, open, show, rect, vw: window.innerWidth, vh: window.innerHeight, acts: irisUi.acts.splice(0, 20) };
}

// Sent by Pantheon's window: the tabs, the chosen tab and the note, or a still picture of the page shown.
function irisFromHost(raw) {
  const s = PantheonIris.cleanState(raw);
  if (!s) return false;
  if ('shot' in s) { irisUi.shot = s.shot; irisShotDraw(); return true; }
  Object.assign(irisUi, { tabs: s.tabs, sel: s.sel, note: s.note, offer: s.offer, open: s.open, live: s.live, loading: s.loading, failed: s.failed });
  if (!s.live) irisUi.shot = '';
  irisDraw();
  return true;
}

// The window lets go of Iris's pages at its next ask; wait for it to say so (a moment), then go on.
function irisWaitReleased(ms) {
  return new Promise(done => {
    const until = performance.now() + ms;
    const look = () => { if (!irisUi.live || performance.now() > until) done(); else setTimeout(look, 40); };
    look();
  });
}

async function irisPopOut() {
  if (irisUi.popping || irisUi.popped) return;
  const urls = PantheonIris.popUrls(irisUi.tabs);
  const sel = PantheonIris.popSel(irisUi.tabs, irisUi.sel);   // (Iris check) the chosen tab, not the last, shows there
  irisUi.popping = true; irisUi.pageNote = ''; irisDraw();
  await irisWaitReleased(1500);
  try {
    const got = await siteAsk('/api/sitebrowser/popout', { urls, sel });
    siteUi.status = got.status;
    if (got.dry) { irisUi.pageNote = 'Pantheon is running as a stand-in here, so no window opens.'; irisAct({ kind: 'open', urls }); }
    else irisUi.popped = true;
  } catch (e) { irisUi.pageNote = e.message; irisAct({ kind: 'open', urls }); }
  irisUi.popping = false;
  irisDraw();
  irisWatchPopped();
}

async function irisBringBack() {
  try {
    const got = await siteAsk('/api/sitebrowser/bringback');
    siteUi.status = got.status;
    irisUi.popped = false; irisUi.pageNote = '';
    irisAct({ kind: 'open', urls: Array.isArray(got.urls) ? got.urls : [], i: Number.isInteger(got.sel) && got.sel >= 0 && got.sel < 20 ? got.sel : 0 });
  } catch (e) { irisUi.pageNote = e.message; }
  irisDraw();
}

// (2026-12-20) "Pop back in", pressed in the separate window: the helper has closed it (its pages kept, the chosen tab
// too) and brought Pantheon's window forward, then calls this: Iris comes to the front and takes the pages back.
let irisBackInBusy = false;
async function irisPopBackIn() {
  if (irisBackInBusy) return false;
  irisBackInBusy = true;
  try {
    irisWatchStop();
    show('sites');
    await irisBringBack();
  } finally { irisBackInBusy = false; }
  return true;
}

// While the pages are in the separate window: every 2 s, whether it is still open. Closed, the pages come back.
// (0.1.89, performance pass) The look is for this window, where the pages come back: it runs while this window can be
// seen (also beside the game), sleeps while it is minimised or covered, and looks once when it is seen again. The
// separate window works on without it (PantheonActive, app/js/active.js).
function irisWatchStop() { if (irisUi.pollTimer) irisUi.pollTimer.stop(); irisUi.pollTimer = 0; }
function irisWatchPopped() {
  if (irisUi.pollTimer || !irisUi.popped) return;
  irisUi.pollTimer = PantheonActive.every(2000, async () => {
    if (!irisUi.popped || !document.querySelector('[data-iris]')) { irisWatchStop(); return; }
    try {
      const got = await api('/api/sitebrowser');
      siteUi.status = got.status;
      if (!got.status.open && irisUi.popped && !irisBackInBusy) { irisWatchStop(); await irisBringBack(); }
    } catch (e) { /* the helper is busy: the next look */ }
  }, { whenAway: 'run', whenHidden: 'pause', page: 'sites' });
}

// ---- Settings > Data and sites: the list ----
async function siteSave(list, box) {
  // (2026-12-27, code review) A list made before the settings were read is not the player's: read, shown, and not saved.
  if (!settingsLoaded) {
    await loadSettings();
    siteUi.note = settingsLoaded ? SETTINGS_READ_NOW : SETTINGS_UNREAD;
    siteSettingsDraw(box);
    return;
  }
  try {
    const got = await siteAsk('/api/settings', { siteBrowser: list });
    userSettings = got.settings;
    siteUi.note = '';
  } catch (e) { siteUi.note = e.message; }
  siteSettingsDraw(box);
}

async function siteModeSave(mode, box) {
  // (Iris check) "In a window of its own" chosen while Iris holds tabs: they go to that window (as Pop out), not lost.
  if (mode === 'window' && irisInside() && !irisUi.popped && !irisUi.popping && PantheonIris.popUrls(irisUi.tabs).length) await irisPopOut();
  try {
    const got = await siteAsk('/api/sitebrowser/mode', { mode });
    siteStatusSet(got.status);
    siteUi.note = '';
  } catch (e) { siteUi.note = e.message; }
  siteSettingsDraw(box);
  irisRedrawPage();
}

function siteSettingsDraw(box) {
  if (!box) return;
  if (!siteUi.status) siteLoad().then(() => { if (siteUi.status) siteSettingsDraw(box); });
  const st = siteUi.status;
  const list = siteList();
  const move = (i, by) => { const next = list.slice(); const [s] = next.splice(i, 1); next.splice(i + by, 0, s); siteSave(next, box); };
  const rows = list.map((s, i) => el('tr', {},
    el('td', {}, s.name), el('td', {}, el('code', {}, s.url)),
    el('td', { class: 'row-actions' },
      el('button', { type: 'button', class: 'btn', disabled: i === 0 ? 'disabled' : null, 'aria-label': 'Move ' + s.name + ' up', onclick: () => move(i, -1) }, 'Up'),
      el('button', { type: 'button', class: 'btn', disabled: i === list.length - 1 ? 'disabled' : null, 'aria-label': 'Move ' + s.name + ' down', onclick: () => move(i, 1) }, 'Down'),
      el('button', { type: 'button', class: 'btn', disabled: list.length < 2 ? 'disabled' : null, 'aria-label': 'Remove ' + s.name, onclick: () => siteSave(list.filter((x, j) => j !== i), box) }, 'Remove'))));
  const name = el('input', { class: 'field field-small', type: 'text', maxlength: '40', placeholder: 'Name (optional)', 'aria-label': 'Name of the site to add' });
  const url = el('input', { class: 'field', type: 'text', maxlength: '300', spellcheck: 'false', autocomplete: 'off', placeholder: 'https://\u2026', 'aria-label': 'Address of the site to add' });
  const add = () => {
    const u = url.value.trim();
    if (!/^https:\/\//i.test(u)) { siteUi.note = 'Use an https:// address.'; siteNoteDraw(); return; }
    siteSave(list.concat([{ name: name.value.trim(), url: u }]), box);
  };
  url.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
  const restore = async () => {
    if (!siteUi.defaults) await siteLoad();
    if (siteUi.defaults) siteSave(siteUi.defaults, box);
  };
  const signOut = async () => {
    if (!confirm('Sign out of every site in the site browser? Its cookies and the sites\u2019 saved data are cleared.')) return;
    try {
      const got = await siteAsk('/api/sitebrowser/signout');
      siteUi.note = got.how === 'cleared' ? 'Signing out of every site in the open site browser\u2026' : 'Signed out of every site.';
    } catch (e) { siteUi.note = e.message; }
    siteNoteDraw();
  };
  // (2026-12-19) Where Iris shows the sites: inside its own window in Pantheon (with Pop out), or a window of its own.
  const mode = st && st.mode === 'window' ? 'window' : 'inside';
  const radio = (value, label) => el('label', { class: 'site-mode' },
    el('input', { type: 'radio', name: 'siteBrowserMode', value, checked: mode === value ? 'checked' : null, onchange: () => siteModeSave(value, box) }), ' ', label);
  const modeBox = el('fieldset', { class: 'site-modes' }, el('legend', {}, 'Where Iris shows the sites'),
    radio('inside', 'Inside Pantheon, in Iris\u2019s window (Pop out moves the pages to a window of their own)'),
    radio('window', 'In a window of its own'),
    st && !st.inside ? el('p', { class: 'dim' }, 'Inside Pantheon needs Pantheon\u2019s own window (Settings > Window); in the browser Iris opens a window of its own.') : null);
  box.replaceChildren(el('h2', {}, 'Site browser'),
    el('p', { class: 'dim' }, 'The sites the site browser opens, in the order of its home page (up to 30). A page opens there only on one of these sites or a subdomain of it, over https; any other link opens in your normal browser. Signing in with Steam, Google or Discord works: when a listed site sends a tab to their sign-in page, that tab may use it until it is back on the site, for 5 minutes at most.'),
    modeBox,
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Name'), el('th', {}, 'Address'), el('th', {}, '')), ...rows)),
    el('div', { class: 'row-actions' }, name, url, el('button', { type: 'button', class: 'btn btn-main', onclick: add, disabled: list.length >= 30 ? 'disabled' : null }, 'Add')),
    ...(st && st.configNote ? [el('p', { class: 'warn', role: 'status' }, st.configNote)] : []),   // (2026-12-23) site-browser.json mended (replaceChildren would write a null)
    el('p', { class: 'dim', 'data-site-note': '1', role: 'status' }, siteUi.note || ''),
    el('div', { class: 'row-actions' },
      irisInside() ? el('button', { type: 'button', class: 'btn', onclick: () => show('sites') }, 'Open Iris') : el('button', { type: 'button', class: 'btn', onclick: () => siteOpen() }, 'Open the site browser'),
      el('button', { type: 'button', class: 'btn', onclick: restore }, 'Restore the default sites'),
      el('button', { type: 'button', class: 'btn', onclick: signOut }, 'Sign out of all sites')));
}

// ---- Settings > Data and sites > Site browser: ads and trackers (2026-12-19) ----
async function adLoad(box) {
  try { adUi.status = await api('/api/sitebrowser/filters'); } catch (e) { adUi.note = e.message; }
  adSettingsDraw(box);
}

async function adSave(changes, box) {
  try { adUi.status = await siteAsk('/api/sitebrowser/filters', changes); adUi.note = ''; } catch (e) { adUi.note = e.message; }
  adSettingsDraw(box);
}

async function adUpdate(box) {
  try { adUi.status = await siteAsk('/api/sitebrowser/filters/update'); adUi.note = 'Updating the lists…'; } catch (e) { adUi.note = e.message; }
  adSettingsDraw(box);
  // The lists come in the background: looked at again a few times.
  for (const wait of [3000, 6000, 12000, 24000]) {
    await new Promise(r => setTimeout(r, wait));
    if (!box.isConnected) return;
    try { adUi.status = await api('/api/sitebrowser/filters'); } catch (e) { continue; }
    if (!adUi.status.updating) { adUi.note = adUi.status.problem || 'The lists are up to date.'; adSettingsDraw(box); return; }
  }
}

function adWhen(ms) { return ms > 0 ? PantheonFormat.when(ms, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }) : 'never'; }

function adSettingsDraw(box) {
  if (!box) return;
  const st = adUi.status;
  if (!st) {
    box.replaceChildren(el('h3', {}, 'Ads and trackers'), el('p', { class: 'dim' }, adUi.note || 'Loading…'));
    if (!adUi.busy) { adUi.busy = true; adLoad(box).finally(() => { adUi.busy = false; }); }
    return;
  }
  // (after 0.1.92) the strict stand-in (the settings file held, not read yet): shown, but no change is offered from it
  const locked = st.strict ? 'disabled' : null;
  const on = el('label', { class: 'site-mode' }, el('input', { type: 'checkbox', checked: st.on ? 'checked' : null, disabled: locked, onchange: e => adSave({ on: !!e.target.checked }, box) }),
    ' Block ads and trackers in the site browser');
  const rows = (st.lists || []).map(l => el('tr', {},
    el('td', {}, el('label', {}, el('input', { type: 'checkbox', checked: l.on ? 'checked' : null, disabled: (st.on && !st.strict) ? null : 'disabled', 'aria-label': l.name + ' on or off',
      onchange: e => adSave({ lists: { [l.id]: !!e.target.checked } }, box) }), ' ', l.name)),
    el('td', {}, l.what),
    el('td', {}, l.fetchedAt ? adWhen(l.fetchedAt) + (l.version ? ' (' + l.version + ')' : '') : (l.on ? 'not downloaded yet' : '')),
    el('td', { class: 'dim' }, l.problem ? 'Last try: ' + l.problem : (l.from === 'prev' ? 'using the copy before' : '')),
    el('td', { class: 'dim' }, l.licence)));
  const r = st.rules || {}, c = st.counts || {};
  const allow = (st.allow || []).map(h => el('li', {}, h, ' ', el('button', { type: 'button', class: 'btn', disabled: locked, 'aria-label': 'Block ads on ' + h + ' again',
    onclick: () => adSave({ allow: st.allow.filter(x => x !== h) }, box) }, 'Block again')));
  box.replaceChildren(...[el('h3', {}, 'Ads and trackers'),
    el('p', { class: 'dim' }, 'The site browser blocks ads, trackers and analytics with the lists below (downloaded to this PC at most once a day) and a small built-in list. It also turns on WebView2’s strict tracking prevention, blocks third-party cookies and keeps videos from starting by themselves. The shield in Iris’s bar shows what was blocked on a page and lets you allow ads on that site.'),
    on,
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'List'), el('th', {}, 'Blocks'), el('th', {}, 'Downloaded'), el('th', {}, ''), el('th', {}, 'Licence')), ...rows)),
    el('div', { class: 'row-actions' },
      el('button', { type: 'button', class: 'btn', disabled: st.updating || !st.on ? 'disabled' : null, onclick: () => adUpdate(box) }, st.updating ? 'Updating…' : 'Update the lists now'),
      el('span', { class: 'dim' }, 'Last update: ' + adWhen(st.lastUpdateAt))),
    el('p', { class: 'dim' }, st.ready
      ? PantheonFormat.num(r.network || 0) + ' blocking rules, ' + PantheonFormat.num(r.exceptions || 0) + ' exceptions and ' + PantheonFormat.num(r.hiding || 0) + ' hiding rules in use; ' + PantheonFormat.num(r.skipped || 0) + ' rules the site browser cannot apply are left out.'
      : 'The lists are read when the site browser first opens.'),
    el('p', { class: 'dim' }, 'Since Pantheon started: ' + PantheonFormat.num(c.blocked || 0) + ' of ' + PantheonFormat.num(c.requests || 0) + ' requests blocked on ' + PantheonFormat.num(c.pages || 0) + ' pages' + (c.usPerRequest ? ', ' + c.usPerRequest + ' microseconds a request to check.' : '.')),
    allow.length ? el('div', {}, el('p', {}, 'Sites where you allow ads:'), el('ul', {}, ...allow)) : null,
    st.problem ? el('p', { class: 'warn' }, st.problem) : null,
    st.configNote ? el('p', { class: 'warn', role: 'status' }, st.configNote) : null,   // (2026-12-23) site-browser.json mended
    st.strict ? el('p', { class: 'warn', role: 'status' }, 'The site browser\u2019s settings file is open in another program, so ads are blocked on every site for now and these switches cannot be changed. Open this page again in a moment.') : null,
    el('p', { class: 'dim', role: 'status' }, adUi.note || '')].filter(Boolean));
}

function renderSiteBrowserSettings() {
  const box = el('section', { class: 'section', 'data-site-settings': '1' });
  siteSettingsDraw(box);
  const ads = el('section', { class: 'section', 'data-ad-settings': '1' });
  adSettingsDraw(ads);
  return el('div', {}, box, ads);
}
