// (2026-12-19) Iris, the site browser. Asked: "all the main functions of a browser, but locked down to certain
// websites... just a home page, tabs, forward/backward, home button, pre-defined bookmarks, and ability to
// select/copy/paste page content and URLs", then "editable list, keep logins".
//
// The browser itself is a window of its own that the helper opens (helper/Pantheon.SiteBrowser.psm1): several of
// these sites refuse to be shown inside another page, so it is never an iframe here. This file draws the page that
// opens it (from the Start menu and its desktop icon) and the Settings section with the site list.
// Sends: POST /api/sitebrowser/open, /api/sitebrowser/signout, /api/settings { siteBrowser }; nothing about the pages.
'use strict';

const siteUi = { status: null, defaults: null, note: '', asking: false };

async function siteAsk(path, body) {
  const answer = await fetch(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  let data = {};
  try { data = await answer.json(); } catch (e) { data = {}; }
  if (!answer.ok) throw new Error(data.error || ('HTTP ' + answer.status));
  return data;
}

async function siteLoad() {
  try {
    const got = await api('/api/sitebrowser');
    siteUi.status = got.status; siteUi.defaults = got.defaults;
  } catch (e) { siteUi.status = null; }
}

// Opens the site browser (or brings it to the front); url: one of the list's sites, in a new tab.
async function siteOpen(url) {
  if (siteUi.asking) return;
  siteUi.asking = true;
  try {
    const got = await siteAsk('/api/sitebrowser/open', url ? { url } : {});
    siteUi.status = got.status;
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

// ---- The page: Start menu and desktop icon ----
function renderSitesPage() {
  // Opened by the player's own click (the Start menu, the icon), the window opens at once; drawn again by Pantheon
  // itself (its windows put back at start), it does not.
  if (navigator.userActivation && navigator.userActivation.isActive) siteOpen();
  else if (!siteUi.status) siteLoad().then(() => { if (current === 'sites') show('sites'); });
  const st = siteUi.status;
  const tiles = siteList().map(s => el('button', { type: 'button', class: 'site-tile', onclick: () => siteOpen(s.url), 'aria-label': 'Open ' + s.name + ' in the site browser' },
    el('strong', {}, s.name), el('span', { class: 'dim' }, s.url.replace(/^https:\/\//, '').replace(/\/$/, ''))));
  return [
    el('section', { class: 'section' }, el('h2', {}, 'Warframe websites'),
      el('p', { class: 'dim' }, 'A browser of its own for the sites on your list, in its own window: tabs, Back, Forward, Home, and copy and paste as usual. Links to any other site open in your normal browser. Sign-ins are kept between starts.'),
      st && !st.available ? el('p', { class: 'warn' }, st.why) : null,
      st && st.problem ? el('p', { class: 'warn' }, st.problem) : null,
      el('div', { class: 'row-actions' },
        el('button', { type: 'button', class: 'btn btn-main', onclick: () => siteOpen() }, st && st.open ? 'Bring the site browser to the front' : 'Open the site browser'),
        el('button', { type: 'button', class: 'btn', onclick: () => show('settings') }, 'Change the list')),
      el('p', { class: 'dim', 'data-site-note': '1', role: 'status' }, siteUi.note || '')),
    el('section', { class: 'section' }, el('h2', {}, 'Your sites'), el('div', { class: 'site-tiles' }, ...tiles))
  ];
}

// ---- Settings > Data and sites: the list ----
async function siteSave(list, box) {
  try {
    const got = await siteAsk('/api/settings', { siteBrowser: list });
    userSettings = got.settings;
    siteUi.note = '';
  } catch (e) { siteUi.note = e.message; }
  siteSettingsDraw(box);
}

function siteSettingsDraw(box) {
  if (!box) return;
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
  box.replaceChildren(el('h2', {}, 'Site browser'),
    el('p', { class: 'dim' }, 'The sites the site browser opens, in the order of its home page (up to 30). A page opens there only on one of these sites or a subdomain of it, over https; any other link opens in your normal browser. Signing in with Steam, Google or Discord works: when a listed site sends a tab to their sign-in page, that tab may use it until it is back on the site, for 5 minutes at most.'),
    el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Name'), el('th', {}, 'Address'), el('th', {}, '')), ...rows)),
    el('div', { class: 'row-actions' }, name, url, el('button', { type: 'button', class: 'btn btn-main', onclick: add, disabled: list.length >= 30 ? 'disabled' : null }, 'Add')),
    el('p', { class: 'dim', 'data-site-note': '1', role: 'status' }, siteUi.note || ''),
    el('div', { class: 'row-actions' },
      el('button', { type: 'button', class: 'btn', onclick: () => siteOpen() }, 'Open the site browser'),
      el('button', { type: 'button', class: 'btn', onclick: restore }, 'Restore the default sites'),
      el('button', { type: 'button', class: 'btn', onclick: signOut }, 'Sign out of all sites')));
}

function renderSiteBrowserSettings() {
  const box = el('section', { class: 'section', 'data-site-settings': '1' });
  siteSettingsDraw(box);
  return box;
}
