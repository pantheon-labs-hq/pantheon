// Pantheon page shell (M0): a sidebar with every page, the "Go to" panel with every page in its group
// with a "Go to" box (the list and the search are in engine/pages.js), and the Home status cards. Talks only to the
// local helper (same origin) with the session token.
'use strict';

const TOKEN = document.querySelector('meta[name="pantheon-token"]').content;

// The pages (engine/pages.js). DAILY: home and the pages used most; MORE: the rest. Both keep their names for the code that
// looks a page up by its id.
const DAILY = [PantheonPages.all()[0]].concat(PantheonPages.row());
const MORE = PantheonPages.all().filter(p => p.id !== 'home' && !p.row);
let current = 'home';
let settingsLoaded = false;
let lastStatus = null;
let dataStatus = null;
// The helper's answer about the game data, with its lists always lists (s48 audit: before any game data was
// downloaded an older helper sent them as empty objects, and Mimir and Hermes then failed to open).
function gameDataStatus(d) {
  if (d && typeof d === 'object') for (const k of ['files', 'warnings']) if (!Array.isArray(d[k])) d[k] = [];
  return d;
}
let catalogue = null;
let catalogueBuild = null;
let gameFiles = null; // raw export files of the current build (Hephaestus reads weapons and mods from them)
let dataPoll = null;

// One theme for the whole app. Inspired by the owner's visual samples (design/visual-references.md).
const THEMES = [
  { id: 'vitruvian', name: 'Gold and night blue', about: 'Pantheon\'s own look (default)', chips: ['#0b1022', '#1f2a4a', '#c9a24a', '#f3ede0'], decor: '', motes: 0 },
  { id: 'pantheon', name: 'Pantheon', about: 'Gold filament, cool halo, drifting dust', chips: ['#11101f', '#c9a24a', '#6f8fe0', '#6fcfbf'], decor: '<div class="grain"></div><div class="halo"></div>', motes: 14 },
  { id: 'nocturne', name: 'Nocturne', about: 'Light on blue and red darkness', chips: ['#0a0f33', '#200712', '#4fb6ff', '#e8f6ff'], decor: '<div class="halo"></div><div class="ring"></div>', motes: 12 },
  { id: 'dune', name: 'Dune', about: 'Warm dusk, drifting sand', chips: ['#2b1a16', '#b9734a', '#f2c46d', '#fff1c2'], decor: '<div class="sun"></div>', motes: 22 },
  { id: 'tide', name: 'Tide', about: 'Deep sea teal with terracotta', chips: ['#06384a', '#2fc9b0', '#f0a35c', '#c8fff3'], decor: '<div class="shaft"></div>', motes: 16 },
  { id: 'wash', name: 'Watercolour', about: 'Light paper with rose and teal washes', chips: ['#fbf8f3', '#e0566b', '#4fa3a5', '#2a2a35'], decor: '<div class="paper"></div>', motes: 8 },
  { id: 'quiet', name: 'Quiet', about: 'Plain, no decoration or motion', chips: ['#12151b', '#1a1f28', '#6fc3d6', '#e6e9ef'], decor: '', motes: 0 },
  // (Plan 54, asked: "include a 1999 theme") A late-90s desktop: mint taskbar, grey windows, sky and hill. Drawn by
  // Pantheon itself, after the kind of look of the game's 1999 PC, nothing taken from it.
  { id: 'y1999', name: '1999', about: 'A late-90s desktop: mint taskbar, grey windows, sky and hill', chips: ['#8fc4e8', '#cfe6d6', '#c0c0b8', '#1b2a1e'], decor: '', motes: 0 }
];
const MOTION = [
  { id: 'auto', name: 'Follow Windows' },
  { id: 'reduced', name: 'Reduced' },
  { id: 'full', name: 'Full' }
];
// Session 6: the icon for the tray, this tab and the shortcuts (app/icons/pantheon-<id>.ico).
const ICONS = [
  { id: 'tile', name: 'Tile', about: 'Gold temple on a dark tile' },
  { id: 'disc', name: 'Disc', about: 'Dark temple on a gold disc' },
  { id: 'temple', name: 'Temple', about: 'Gold temple, no background' }
];
let userSettings = { theme: 'vitruvian', motion: 'auto', icon: 'tile', fxRate: 'full', fxPause: 'on', stageScale: 'zoom' };
// (normalise step 8, 2026-12-19) Numbers and dates follow the setting "locale" ('' = this PC's), read as they are written.
PantheonFormat.localeFrom(() => userSettings && userSettings.locale);
// The helper's settings file is the record; this browser copy only avoids a flash of the default theme on start.
try { const cached = JSON.parse(localStorage.getItem('pantheon.look') || 'null'); if (cached && cached.theme) userSettings = Object.assign(userSettings, cached); } catch (e) { /* storage unavailable */ }

// (s59, the owner: "Look into ways to improve performance, but make them configurable options in 'settings', with the
// default its current state") Measured on The Descendia: nearly all of its CPU is the page drawing 60 frames a second
// while anything moves, so the options cut frames, not effects.
// - fxRate 30 or 15: every looping CSS animation (the screens' sparks, embers and glows, the themes' dust) and the
//   Descendia fire's fade is paused and stepped forward by one timer, so the page draws at most that many frames a
//   second. Hover and click transitions keep their own smooth timing.
// - fxPause on: they all stop while Pantheon's window is hidden or not in front (the fire's timer too).
const fxClock = { timer: 0 };
function fxTracked(a) {
  if (typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation) return true;
  const t = a.effect && a.effect.target;
  return !!(t && t.classList && t.classList.contains('dr-fire-b'));
}
function fxRateNow() { return userSettings.fxRate === '30' ? 30 : userSettings.fxRate === '15' ? 15 : 0; }
function fxStep() {
  const now = performance.now();
  for (const a of document.getAnimations()) {
    if (!fxTracked(a)) continue;
    if (!a._fx) { a._fx = { base: Number(a.currentTime) || 0, t0: now }; a.pause(); }
    a.currentTime = a._fx.base + (now - a._fx.t0);
  }
}
// (0.1.88) Whether Pantheon is the window in use. Pantheon's own window says so itself (window.pantheonActive, with a
// 'pantheon:active' event when it changes: false while another program is in front or covers it, or it is minimised);
// WebView2's document.hasFocus() was often wrong there. In a browser: the tab shown and focused.
// (0.1.89) The rule itself is PantheonActive.now (app/js/active.js), which the page's loops sleep by.
function pantheonActiveNow() { return PantheonActive.now(); }
function fxApply() {
  const rate = fxRateNow(), away = userSettings.fxPause === 'on' && !pantheonActiveNow();
  document.documentElement.dataset.fxPaused = away ? 'yes' : 'no';
  clearInterval(fxClock.timer); fxClock.timer = 0;
  if (typeof document.getAnimations !== 'function') return;
  const now = performance.now();
  for (const a of document.getAnimations()) {
    if (!fxTracked(a)) continue;
    if (away) { a.pause(); a._fxAway = true; }
    else if (rate) { a.pause(); a._fx = { base: Number(a.currentTime) || 0, t0: now }; a._fxAway = false; }
    else if (a._fx || a._fxAway) { a._fx = null; a._fxAway = false; a.play(); }
  }
  if (!away && rate) fxClock.timer = setInterval(fxStep, 1000 / rate);
}
for (const ev of ['focus', 'blur', 'pantheon:active']) window.addEventListener(ev, () => { if (userSettings.fxPause === 'on') fxApply(); });
document.addEventListener('visibilitychange', () => { if (userSettings.fxPause === 'on') fxApply(); });

function applyTheme() {
  const theme = THEMES.find(t => t.id === userSettings.theme) || THEMES[0];
  document.documentElement.dataset.theme = theme.id;
  document.documentElement.dataset.motion = userSettings.motion;
  // (s57) The re-created game screens in the game's colours or the theme's (app/css/game-themed.css).
  document.documentElement.dataset.gameLook = userSettings.gameLook === 'theme' ? 'theme' : 'game';
  // (s59) The performance options (fxApply above; the stage's scaling in ghFit, game-helminth.js).
  document.documentElement.dataset.stageScale = userSettings.stageScale === 'transform' ? 'transform' : 'zoom';
  if (typeof ghRefit === 'function') ghRefit();
  fxApply();
  const icon = ICONS.find(i => i.id === userSettings.icon) || ICONS[0];
  const favicon = document.getElementById('favicon');
  if (favicon && !favicon.href.endsWith('/icons/pantheon-' + icon.id + '.ico')) favicon.href = '/icons/pantheon-' + icon.id + '.ico';
  try { localStorage.setItem('pantheon.look', JSON.stringify({ theme: theme.id, motion: userSettings.motion, icon: icon.id, gameLook: userSettings.gameLook === 'theme' ? 'theme' : 'game', fxRate: userSettings.fxRate, fxPause: userSettings.fxPause, stageScale: userSettings.stageScale })); } catch (e) { /* storage unavailable */ }
  // Decoration is fixed markup from THEMES above (no user text), so innerHTML is safe here.
  const fx = document.getElementById('fx');
  fx.innerHTML = theme.decor;
  for (let i = 0; i < theme.motes; i++) {
    const mote = document.createElement('span');
    mote.className = 'mote';
    mote.style.left = (Math.random() * 100) + '%';
    mote.style.top = (55 + Math.random() * 50) + '%';
    mote.style.setProperty('--dx', (Math.random() * 80 - 40) + 'px');
    // (0.1.89, page costs) Each mote takes 20 s (pantheon.css) and begins a whole number of 125 ms steps into it, so
    // all of them step at the same moments; its own speed is how far it rises (as 14-30 s for 320 px did).
    mote.style.setProperty('--dy', -Math.round(213 + Math.random() * 244) + 'px');
    mote.style.animationDelay = (-Math.floor(Math.random() * 160) * 0.125) + 's';
    fx.append(mote);
  }
  // (Plan 54) The desktop goes on or off, and follows its options (app/js/desktop.js).
  if (typeof deskApply === 'function') deskApply();
}

// Plan 25: how Pantheon opened on this start ({ mode: 'window' | 'browser' | 'none', why, open }), from the helper.
let windowInfo = null;
// True inside Pantheon's own window (the helper adds this word to the window's name for itself).
const IN_OWN_WINDOW = /\bPantheonWindow\b/.test(navigator.userAgent);

// (2026-12-20, start requests) The first settings answer is handed once to the boosters (boosterLoad, which reads it
// at start too, at the same moment): one request at start, not two. Taken once; any later ask goes to the helper.
let settingsFirstAsk = null;
function settingsAtStart() { const p = settingsFirstAsk; settingsFirstAsk = null; return p; }
let settingsAskedOnce = false;
// (2026-12-23, safe settings) The helper's one sentence when settings.json was damaged or missing and had to be mended
// in this run ('' when not): on the Settings page, in the status strip and once as a desktop notification.
let settingsNote = '';
function settingsNoteLine() { return settingsNote ? el('p', { class: 'lo-message', role: 'status' }, settingsNote) : null; }
function settingsNoteDraw() {
  const spot = document.getElementById('settingsNote');
  if (spot) { spot.textContent = settingsNote; spot.hidden = !settingsNote; }
}
// (2026-12-27, code review) Settings that could not be read are asked for again (after 2 s, then twice as long each time, a
// minute at most) until they are. settingsLoaded says they were really read: until then the page shows its defaults, and
// what is kept whole (SETTINGS_WHOLE) is not saved, as the page's own few would take the place of the player's.
const SETTINGS_WHOLE = ['keep', 'home', 'desktop', 'siteBrowser'];
const SETTINGS_UNREAD = 'Pantheon could not read your settings just now, so that change was not saved. Try again in a moment.';
const SETTINGS_READ_NOW = 'Your settings had not been read yet when you made that change, so it was not saved. They are read now: make it again.';
let settingsRetryMs = 0;           // how long the wait before the next try is; 0 until one failed
let settingsRetryWaiting = false;
function settingsRetry() {
  if (settingsRetryWaiting) return;
  settingsRetryWaiting = true;
  settingsRetryMs = Math.min(60000, settingsRetryMs * 2 || 2000);
  setTimeout(() => { settingsRetryWaiting = false; if (!settingsLoaded) loadSettings(); }, settingsRetryMs);
}
async function loadSettings() {
  let ask = api('/api/settings');
  if (!settingsAskedOnce) { settingsAskedOnce = true; settingsFirstAsk = ask; ask.catch(() => { settingsFirstAsk = null; }); }
  try {
    const answer = await ask; userSettings = answer.settings; windowInfo = answer.window || null; settingsNote = answer.settingsNote || '';
    // (Plan 54) The desktop waits for the saved settings, so it opens with the windows where they were left.
    settingsLoaded = true;
  } catch (e) { if (!settingsLoaded) settingsRetry(); }   // the defaults, or what was read before, stay
  settingsNoteDraw();
  applyTheme();
  drawTextSize();
  if (typeof cephalonMount === 'function') cephalonMount();   // Metis' mark, unless it is switched off
}

// Text size (plan 25): the own window has no browser zoom menu, so the status strip carries the buttons there.
const TEXT_SIZES = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
function textSizeStep(now, up) {
  const size = Number(now) || 100;
  if (up) return TEXT_SIZES.find(s => s > size) || 300;
  return TEXT_SIZES.slice().reverse().find(s => s < size) || 50;
}
function textSizeButtons() {
  const size = Number(userSettings.textSize) || 100;
  return el('span', { class: 'text-size', role: 'group', 'aria-label': 'Text size' },
    el('button', { class: 'btn btn-secondary btn-tiny', type: 'button', 'aria-label': 'Smaller text', disabled: size <= 50 ? '' : null, onclick: () => saveSettings({ textSize: textSizeStep(size, false) }) }, 'A−'),
    el('button', { class: 'btn btn-secondary btn-tiny', type: 'button', 'aria-label': 'Text size ' + size + ' percent. Back to normal', onclick: () => saveSettings({ textSize: 100 }) }, size + '%'),
    el('button', { class: 'btn btn-secondary btn-tiny', type: 'button', 'aria-label': 'Larger text', disabled: size >= 300 ? '' : null, onclick: () => saveSettings({ textSize: textSizeStep(size, true) }) }, 'A+'));
}
function drawTextSize() {
  const spot = document.getElementById('textSize');
  if (!spot) return;
  spot.replaceChildren(...(IN_OWN_WINDOW ? [textSizeButtons()] : []));
}

// Saves some settings, shown at once. True when they were saved. Several may be on their way together: an answer shows
// what the helper then held with the later changes over it, and a refused one takes back only its own change.
const settingsSaving = [];
let settingsAnswered = 0, settingsAsked = 0;   // the newest save answered, and asked: an older answer that comes late is not shown
async function saveSettings(changes) {
  if (!settingsLoaded) {
    await loadSettings();
    if (!settingsLoaded || SETTINGS_WHOLE.some(k => k in changes)) {
      settingsNote = settingsLoaded ? SETTINGS_READ_NOW : SETTINGS_UNREAD; settingsNoteDraw();
      if (current === 'settings') show('settings');
      return false;
    }
  }
  const previous = Object.assign({}, userSettings), turn = ++settingsAsked;
  settingsSaving.push(changes);
  let saved = false;
  userSettings = Object.assign({}, userSettings, changes);
  applyTheme();
  try {
    const answer = await api('/api/settings', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(changes) });
    settingsSaving.splice(settingsSaving.indexOf(changes), 1);
    saved = true;
    if (turn > settingsAnswered) { settingsAnswered = turn; userSettings = Object.assign({}, answer.settings, ...settingsSaving); }
    if (answer.window) windowInfo = answer.window;
    if (typeof answer.settingsNote === 'string') { settingsNote = answer.settingsNote; settingsNoteDraw(); }
  } catch (e) {
    if (!saved) settingsSaving.splice(settingsSaving.indexOf(changes), 1);
    const back = Object.assign({}, userSettings);
    for (const k of Object.keys(changes)) if (back[k] === changes[k]) { if (k in previous) back[k] = previous[k]; else delete back[k]; }
    userSettings = back;
    applyTheme();
    // (2026-12-23, safe settings) Another program held the settings file: nothing was saved, and the page says so.
    settingsNote = e && e.message === 'HTTP 409' ? 'Settings could not be saved just now: another program has the settings file open. Try again in a moment.'
      : 'That change to your settings could not be saved. Try again in a moment.';
    settingsNoteDraw();
  }
  drawTextSize();
  if (typeof cephalonMount === 'function') cephalonMount();
  if (current === 'settings') show('settings');
  return saved;
}

// Settings on one tab, scrolled to one section, which is marked for a moment (the tiles at the top and the "Go to"
// search, plan 49, open a setting this way).
function openSettingsSection(tab, title) {
  PantheonBlocks.rememberTab('settings', tab);
  const main = document.getElementById('main');
  if (current === 'settings') main.dataset.view = '';
  show('settings');
  const h = [...document.querySelectorAll('#main h2')].find(x => x.textContent === title);
  if (!h) return;
  h.scrollIntoView({ block: 'start', behavior: motionStill() ? 'auto' : 'smooth' });   // (a11y pass) no glide with motion turned down
  const box = h.closest('section') || h;
  box.classList.add('goto-flash');
  setTimeout(() => box.classList.remove('goto-flash'), 1800);
}

function renderSettings() {
  const themeGrid = el('div', { class: 'theme-grid', role: 'radiogroup', 'aria-label': 'Theme' });
  for (const t of THEMES) {
    const chips = el('span', { class: 'chips' });
    for (const c of t.chips) { const chip = el('i', {}); chip.style.background = c; chips.append(chip); }
    themeGrid.append(el('button', { class: 'theme-option', type: 'button', role: 'radio', 'aria-checked': String(t.id === userSettings.theme), onclick: () => saveSettings({ theme: t.id }) },
      el('span', { class: 'name' }, t.name), el('span', { class: 'about' }, t.about), chips));
  }
  const motionRow = el('div', { class: 'choice-row', role: 'radiogroup', 'aria-label': 'Background motion' });
  // (s57, the owner: "Make an option in settings for all of the re-created menus to match Pantheon's themes")
  const gameLookRow = el('div', { class: 'choice-row', role: 'radiogroup', 'aria-label': 'Re-created game screens' });
  for (const [id, name] of [['game', 'As in the game'], ['theme', 'In this theme']]) {
    const on = (userSettings.gameLook === 'theme' ? 'theme' : 'game') === id;
    gameLookRow.append(el('button', { class: 'btn ' + (on ? 'btn-main' : 'btn-secondary'), type: 'button', role: 'radio', 'aria-checked': String(on), onclick: () => saveSettings({ gameLook: id }) }, name));
  }
  // (s59) The performance options: each row's first choice is how Pantheon has always drawn.
  const perfRow = (label, key, choices, fallback) => {
    const row = el('div', { class: 'choice-row', role: 'radiogroup', 'aria-label': label });
    const now = choices.some(([id]) => id === userSettings[key]) ? userSettings[key] : fallback;
    for (const [id, name] of choices) row.append(el('button', { class: 'btn ' + (id === now ? 'btn-main' : 'btn-secondary'), type: 'button', role: 'radio', 'aria-checked': String(id === now), onclick: () => saveSettings({ [key]: id }) }, name));
    return row;
  };
  const perfSection = () => el('section', { class: 'section' }, el('h2', {}, 'Performance'),
    el('p', { class: 'dim' }, 'Moving effects cost CPU while they are on screen, because the page redraws up to 60 times a second (The Descendia: about a third to a half of one CPU core). The first choice is the default, except "When Pantheon is not in front", which now pauses by default.'),
    el('h3', {}, 'Moving effects'), el('p', { class: 'dim' }, 'Sparks, embers, fire and glows on the re-created screens, and the theme\'s dust. A slower rate keeps every effect, a little less smooth, and uses less CPU (The Descendia: about half as much at 30 a second, about 40 per cent at 15).'),
    perfRow('Moving effects', 'fxRate', [['full', 'Smooth'], ['30', '30 a second'], ['15', '15 a second']], 'full'),
    el('h3', {}, 'When Pantheon is not in front'), el('p', { class: 'dim' }, 'Stop the moving effects while Pantheon\'s window is hidden or another window has the focus.'),
    perfRow('When Pantheon is not in front', 'fxPause', [['off', 'Keep moving'], ['on', 'Pause']], 'on'),
    el('h3', {}, 'Re-created screens\' scaling'), el('p', { class: 'dim' }, 'How a 1920 x 1080 game screen is shrunk to the window. Lighter uses less CPU when the window is small (The Descendia: about a third less), and can look a little softer.'),
    perfRow('Re-created screens\' scaling', 'stageScale', [['zoom', 'Exact'], ['transform', 'Lighter']], 'zoom'));
  for (const m of MOTION) {
    motionRow.append(el('button', { class: 'btn ' + (m.id === userSettings.motion ? 'btn-main' : 'btn-secondary'), type: 'button', role: 'radio', 'aria-checked': String(m.id === userSettings.motion), onclick: () => saveSettings({ motion: m.id }) }, m.name));
  }
  // (Redesign, s57; the owner: "The settings page needs sub-tabs for the different settings") The sections in six
  // sub-tabs, the open one remembered; each tab's sections are made only when it opens.
  const TABS = [
    { id: 'look', label: 'Look', draw: () => [
      el('section', { class: 'section' }, el('h2', {}, 'Theme'), el('p', { class: 'dim' }, 'One look for every page.'), themeGrid),
      el('section', { class: 'section' }, el('h2', {}, 'Background motion'),
        el('p', { class: 'dim' }, 'Drifting dust, halos and light. "Follow Windows" turns it off when Windows\' reduce-motion setting is on.'), motionRow),
      el('section', { class: 'section' }, el('h2', {}, 'Re-created game screens'),
        el('p', { class: 'dim' }, 'The screens Pantheon draws as the game does (the Helminth and Archon Shards, Nightwave, the Foundry and Void Relics, the 1999 calendar, the Focus tree, the Plexus, the upgrade bench and its questions): in the game\'s own colours, or in this theme\'s. Their layout stays the game\'s either way; greens and reds keep their meaning.'), gameLookRow),
      numbersSection(),
      perfSection(),
      renderIconAndShortcuts()] },
    // (Plan 54) The layout (Desktop or Pages) and the desktop's own settings.
    { id: 'desktop', label: 'Desktop', draw: () => typeof renderDesktopSettings === 'function' ? renderDesktopSettings() : [] },
    { id: 'window', label: 'Window', draw: () => [renderOwnWindow()] },
    { id: 'data', label: 'Data and sites', draw: () => [renderGameFiles(), renderKeepRules(), renderWikiData(), renderOutsideSites(), typeof renderModeratorKey === 'function' ? renderModeratorKey() : null, typeof renderTileShare === 'function' ? renderTileShare() : null, typeof renderErrorShare === 'function' ? renderErrorShare() : null, typeof renderSiteBrowserSettings === 'function' ? renderSiteBrowserSettings() : null, renderDeCheckSettings()] },
    { id: 'updates', label: 'Warframe updates', draw: () => [renderGameUpdater()] },
    { id: 'ai', label: 'Cephalon Metis', draw: () => [renderMetisBasic(), renderCephalon()] },
    // (s57, the owner: "Settings gets a new 'Update' tab") Pantheon's own updates (app/js/appupdate.js).
    { id: 'update', label: 'Update', draw: () => [typeof renderAppUpdate === 'function' ? renderAppUpdate() : el('p', { class: 'dim' }, 'Updates are not loaded.')] },
    { id: 'about', label: 'About', draw: () => [renderAbout()] }];
  // Every switch at a glance: a tile each, on or off, that opens its tab and goes to its section.
  if (gameLogFiles === null) loadGameFiles();   // (plan 62) for the Game files tile
  const theme = THEMES.find(t => t.id === userSettings.theme), motion = MOTION.find(m => m.id === userSettings.motion);
  const tiles = [
    ['Theme', theme ? theme.name : '—', null, 'look', 'Theme'], ['Background motion', motion ? motion.name : '—', null, 'look', 'Background motion'], ['Re-created game screens', userSettings.gameLook === 'theme' ? 'In this theme' : 'As in the game', null, 'look', 'Re-created game screens'],
    ['Performance', [userSettings.fxRate === '30' ? '30 a second' : userSettings.fxRate === '15' ? '15 a second' : 'Smooth', userSettings.fxPause === 'on' ? 'pause' : null, userSettings.stageScale === 'transform' ? 'lighter scaling' : null].filter(Boolean).join(', '), null, 'look', 'Performance'],
    ['Own window', null, userSettings.ownWindow === 'on', 'window', 'Window'], ['Keep running when closed', null, userSettings.keepRunning === 'on', 'window', 'Window'],
    ['Game files', gameFileTile(), null, 'data', 'Game files'],
    ['Things to keep', String(typeof PantheonGuard !== 'undefined' && PantheonGuard.keepList ? PantheonGuard.keepList(userSettings.keep).length : 0), null, 'data', 'Things to keep'],
    ['WARFRAME Wiki reading', null, userSettings.wikiData !== 'off', 'data', 'WARFRAME Wiki'], ['Trade prices', null, userSettings.marketPrices !== 'off', 'data', 'Trade prices'],
    ['Warframe updates', null, userSettings.gameUpdater === 'on', 'updates', 'Warframe updates'], ['Cephalon Metis', null, userSettings.metisBasic !== 'off', 'ai', 'Cephalon Metis'], ['Local AI', null, userSettings.cephalon === 'on', 'ai', 'Local AI'],
    ['Pantheon updates', typeof appUpdateAvailable === 'function' && appUpdateAvailable() ? appUpdate.latest + ' is out' : null, typeof appUpdateAvailable === 'function' && appUpdateAvailable() ? null : userSettings.appAutoUpdate !== 'off', 'update', 'Update']];
  const open = openSettingsSection;
  const glance = el('div', { class: 'figures st-glance' }, ...tiles.map(([name, value, on, tab, section]) => el('button', { class: 'figure st-tile' + (on === true ? ' st-on' : on === false ? ' st-off' : ''), type: 'button', 'aria-label': name + ': ' + (on == null ? value : on ? 'on' : 'off') + '. Open its settings', onclick: () => open(tab, section) },
    el('div', { class: 'figure-name' }, name),
    on == null ? el('div', { class: 'figure-value mm-small' }, value) : el('span', { class: 'th-pill ' + (on ? 'th-fine' : 'nr-out') }, on ? 'On' : 'Off'))));
  TABS.push({ id: 'glance', label: 'All at a glance', draw: () => [glance] });   // (2026-12-26) on a tab of its own: it stood above every tab
  return [
    el('h1', {}, 'Settings'),
    el('p', { class: 'lead' }, 'Saved on this PC for this Windows user.'),
    settingsNoteLine(),
    typeof subTabs === 'function' ? subTabs('settings', TABS) : el('div', {}, ...[].concat(...TABS.map(t => t.draw())))
  ];
}

// Plan 26 (the owner, 2026-11-27): the local AI is opt-in, with a guide for setting it up. The facts come from the
// helper (/api/cephalon; nothing is asked while the switch is off), the words from PantheonCephalon (engine/cephalon.js).
const cephalonUi = { status: null, loading: false, problem: '', timer: null, note: '' };
function cephalonRedraw() { if (current === 'settings') show('settings'); }
async function cephalonLoad() {
  if (cephalonUi.loading) return;
  cephalonUi.loading = true;
  try { cephalonUi.status = await api('/api/cephalon'); cephalonUi.problem = ''; } catch (e) { cephalonUi.problem = 'Pantheon\'s helper did not answer.'; }
  cephalonUi.loading = false;
  // While the test question is out, ask again every two seconds.
  clearTimeout(cephalonUi.timer);
  if (cephalonUi.status && cephalonUi.status.test && cephalonUi.status.test.running) cephalonUi.timer = setTimeout(cephalonLoad, 2000);
  cephalonRedraw();
}
// The download of a model from the guide (s52; the owner: yes, behind a typed confirmation "download <model> model").
// Pantheon asks the local AI program to fetch it; the box shows while a model is picked or a download runs.
function cephalonPullBox() {
  const ui = cephalonUi, pull = ui.pull || null;
  if (!ui.pullAsked) { ui.pullAsked = true; cephalonPullPoll(); }
  if (pull && pull.running) return el('p', { class: 'lo-message', role: 'status' }, 'Downloading ' + pull.model + ' through Ollama. It is several GB, so this can take a while; you can leave this page.');
  const done = pull && !pull.running ? el('p', { class: 'dim', role: 'status' }, pull.ok ? pull.model + ' was downloaded. Press "Check again" and choose it below.' : 'The download of ' + pull.model + ' did not finish (' + (pull.problem || 'no answer') + '). Is Ollama running?') : null;
  if (!ui.pullFor) return done;
  const words = 'download ' + ui.pullFor + ' model';
  const box = el('input', { class: 'field field-small', type: 'text', maxlength: '60', 'aria-label': 'Type the words to confirm the download', placeholder: words, value: ui.pullTyped || '' });
  box.addEventListener('input', () => { ui.pullTyped = box.value; });
  const go = async () => {
    if (String(ui.pullTyped || '').trim() !== words) { ui.pullNote = 'Type exactly: ' + words; cephalonRedraw(); return; }
    try { const r = await postJson('/api/cephalon/pull', { model: ui.pullFor, confirm: ui.pullTyped.trim() }); ui.pull = r.pull || null; ui.pullFor = ''; ui.pullNote = ''; cephalonPullPoll(); }
    catch (e) { ui.pullNote = 'The download was not started (' + ((e && e.message) || e) + ').'; }
    cephalonRedraw();
  };
  return el('div', { class: 'lo-gave' }, el('b', {}, 'Download ' + ui.pullFor + '?'),
    el('p', {}, 'Ollama will fetch the model from its own site onto this PC. To go ahead, type: ', el('code', {}, words)),
    el('div', { class: 'row-actions' }, box, el('button', { class: 'btn btn-main', type: 'button', 'data-pull-go': '1', onclick: go }, 'Download'),
      el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { ui.pullFor = ''; ui.pullNote = ''; cephalonRedraw(); } }, 'Cancel'), el('span', { class: 'dim', role: 'status' }, ui.pullNote || '')), done);
}
// Asks the helper how the download stands, again every three seconds while it runs.
async function cephalonPullPoll() {
  try { const r = await api('/api/cephalon/pull'); const was = cephalonUi.pull && cephalonUi.pull.running; cephalonUi.pull = r.pull || null; if (was || (r.pull && r.pull.running)) cephalonRedraw(); if (r.pull && r.pull.running) setTimeout(cephalonPullPoll, 3000); }
  catch (e) { /* asked again when the page is next drawn */ }
}
// (2026-12-27) Metis' built-in answers: on at first, with no AI (engine/metis-basic.js).
function renderMetisBasic() {
  const box = el('input', { type: 'checkbox', role: 'switch' });
  box.checked = userSettings.metisBasic !== 'off';
  box.addEventListener('change', async () => { await saveSettings({ metisBasic: box.checked ? 'on' : 'off' }); if (typeof cephalonMount === 'function') cephalonMount(); cephalonRedraw(); });
  return el('section', { class: 'section' }, el('h2', {}, 'Cephalon Metis'),
    el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, 'Answer basic questions')),
      el('p', { class: 'dim' }, 'On at first. Press Metis\' mark (\u25c8) in the bottom corner of any page and ask what an item does, where it drops, who sells it, what you own or still need, or what is on in the game now. No AI is used, there is nothing to install, and nothing you ask leaves your PC or is kept.')));
}
function renderCephalon() {
  const on = userSettings.cephalon === 'on';
  const box = el('input', { type: 'checkbox', role: 'switch' });
  box.checked = on;
  box.addEventListener('change', async () => { cephalonUi.status = null; cephalonUi.note = ''; await saveSettings({ cephalon: box.checked ? 'on' : 'off' }); cephalonRedraw(); });
  const kids = [el('h2', {}, 'Local AI'),
    el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, 'Use an AI that runs on this PC')),
      el('p', { class: 'dim' }, 'Off at first, and only for free-form questions: the basic ones above need no AI. Switched on, Pantheon talks to an AI program on your own PC (Ollama) and to nothing else: no question, no answer and nothing about your account leaves this computer.'),
      el('p', { class: 'dim' }, 'The guide below gets the AI set up and tested. Metis then puts your questions to it, however you word them. It still answers from Pantheon\'s own data (your account, the game data, the shops, the game\'s live info, the page you are on) and only reads.'))];
  // The conversation trail stays readable with the switch off (nothing new is added to it then).
  const trail = () => (typeof cephalonTrailSection === 'function' && typeof PantheonCephalonTools !== 'undefined' ? cephalonTrailSection() : null);
  if (!on || typeof PantheonCephalon === 'undefined') return el('section', { class: 'section' }, ...kids, trail());
  if (!cephalonUi.status || cephalonUi.status.setting !== 'on') {
    if (!cephalonUi.loading) cephalonLoad();
    kids.push(el('p', { class: 'dim', role: 'status' }, cephalonUi.problem || 'Looking at this PC\u2026'));
    return el('section', { class: 'section' }, ...kids);
  }
  const st = cephalonUi.status, a = PantheonCephalon.advise(st), pc = st.pc || {};
  const again = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { cephalonUi.note = ''; cephalonLoad(); } }, cephalonUi.loading ? 'Checking\u2026' : 'Check again');
  if (a.state === 'unavailable') { kids.push(el('p', { role: 'status' }, 'This copy of Pantheon was started with the local AI switched off (a test set-up).')); return el('section', { class: 'section' }, ...kids); }
  kids.push(el('h3', {}, a.ready ? 'Set up: the local AI answers' : 'Setting it up, step by step'),
    el('ol', { class: 'cephalon-steps' }, ...a.steps.map(s => el('li', { class: s.done ? 'step-done' : a.state === s.id ? 'step-now' : 'dim' }, el('b', {}, (s.done ? '\u2713 ' : '') + s.title + (a.state === s.id ? ' (you are here)' : '') + ': '), s.text))),
    el('div', { class: 'row-actions' }, again));
  // This PC, and the models to choose from.
  const facts = [pc.gpu ? pc.gpu + (pc.gpuGb ? ' with ' + pc.gpuGb + ' GB' : '') : 'no graphics card found', pc.ramGb ? pc.ramGb + ' GB of memory' : null, pc.diskGb != null ? pc.diskGb + ' GB of free disk space' : null].filter(Boolean);
  const FIT = { good: 'Fits well', slow: 'Would be slow', no: 'Does not fit', unknown: 'Not known' };
  const copyLine = o => el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Copy the line that downloads ' + o.model, onclick: async () => {
    try { await navigator.clipboard.writeText(o.command); cephalonUi.note = 'Copied "' + o.command + '". Paste it into a terminal and press Enter.'; }
    catch (e) { cephalonUi.note = 'Type this into a terminal and press Enter: ' + o.command; }
    cephalonRedraw();
  } }, 'Copy');
  // (Redesign, s57) A card per model: its name and size, how it fits this PC as a coloured pill, what Pantheon knows of
  // it, and how to get it; the suggested one outlined.
  const FIT_CLASS = { good: 'th-fine', slow: 'th-warn', no: 'th-bad', unknown: 'nr-out' };
  const table = el('div', { class: 'cov-cards' }, ...a.options.map(o => el('section', { class: 'figure cov-card' + (o.model === a.recommended ? ' st-suggested' : '') },
    el('div', { class: 'figure-name' }, el('b', {}, o.model), ' (' + o.words + ')'),
    el('div', { class: 'world-chips' }, el('span', { class: 'th-pill ' + (FIT_CLASS[o.fit] || 'nr-out') }, FIT[o.fit] || 'Not known'), el('span', { class: 'world-task' }, 'about ' + o.sizeGb + ' GB'),
      o.model === a.recommended ? el('span', { class: 'world-task lugh-started' }, 'Suggested for this PC') : null, o.have ? el('span', { class: 'world-task lugh-started' }, 'You have it') : null),
    el('div', { class: 'figure-note' }, o.why), o.note ? el('div', { class: 'figure-note dim' }, o.note) : null,
    o.have ? null : el('div', { class: 'row-actions' }, el('code', {}, o.command), copyLine(o),
      el('button', { class: 'btn btn-quiet', type: 'button', 'data-pull-pick': o.model, onclick: () => { cephalonUi.pullFor = o.model; cephalonUi.pullTyped = ''; cephalonUi.pullNote = ''; cephalonRedraw(); } }, 'Download it here')))));
  const pullBox = cephalonPullBox();
  kids.push(el('h3', {}, 'Models to choose from'),
    el('p', { class: 'dim' }, 'This PC: ' + facts.join(', ') + '. A model answers quickly when it fits in the graphics card\'s memory; while Warframe runs, the game uses part of that memory too. "Fits well" and "would be slow" are Pantheon\'s estimates from those sizes.'),
    table, pullBox,
    el('p', { class: 'dim' }, 'Getting a model: press "Download it here" and type the words it asks for, or open a terminal (Start menu, type "Terminal" or "PowerShell"), paste the model\'s line and press Enter. Ollama downloads it; Pantheon downloads nothing. Any other chat model you have in Ollama can be chosen below as well. To remove one later: ', el('code', {}, 'ollama rm'), ' and its name.'),
    cephalonUi.note ? el('p', { role: 'status' }, cephalonUi.note) : null);
  // Choosing and testing.
  const have = (st.models || []).filter(m => m.chat);
  if (have.length) {
    const sel = el('select', { class: 'field', 'aria-label': 'The model Pantheon uses' }, el('option', { value: '' }, 'Choose a model\u2026'), ...have.map(m => el('option', { value: m.name }, m.name + ' (' + m.sizeGb + ' GB' + (m.parameters ? ', ' + m.parameters : '') + ')')));
    sel.value = a.chosen;
    sel.addEventListener('change', async () => { await saveSettings({ cephalonModel: sel.value }); cephalonUi.status = null; cephalonRedraw(); });
    const t = st.test, running = !!(t && t.running);
    const ask = el('button', { class: 'btn btn-main', type: 'button', onclick: async () => {
      try { await postJson('/api/cephalon/test', {}); } catch (e) { cephalonUi.note = (/HTTP 42[24]/.test(e.message) ? PantheonCephalon.trouble({ ok: false, problem: e.message }, st) : '') || 'The test could not be started (' + e.message + ').'; }
      cephalonLoad();
    } }, running ? 'Waiting for the answer\u2026' : 'Ask a test question');
    if (!a.chosen || running) ask.disabled = true;
    // (2026-12-23) A cloud model chosen before is not used: said here with the same words as the refusal.
    if (a.chosenCloud) kids.push(el('p', { class: 'inv-warning', role: 'alert' }, el('b', {}, st.model + ': '), PantheonCephalon.CLOUD));
    kids.push(el('h3', {}, 'The model Pantheon uses'), el('div', { class: 'row-actions' }, sel, ask));
    if (running) kids.push(el('p', { role: 'status' }, 'Asked ' + t.model + '. The first answer can take a minute while the model loads.'));
    else if (t && t.ok) kids.push(el('p', { role: 'status' }, el('b', {}, t.model + ' answered in ' + t.seconds + ' seconds: '), '"' + t.answer + '"'));
    else if (t) kids.push(el('p', { class: 'inv-warning', role: 'alert' }, PantheonCephalon.trouble(t, st)));
  }
  // (2026-12-23) Ollama's cloud models are listed as not used, each with why.
  if (a.cloud.length) kids.push(el('p', { class: 'dim' }, el('b', {}, a.cloud.join(', ') + ': '), PantheonCephalon.CLOUD));
  if (a.unchecked.length) kids.push(el('p', { class: 'dim' }, el('b', {}, a.unchecked.join(', ') + ': '), PantheonCephalon.UNCHECKED_LIST));
  if (a.chosen) kids.push(el('p', { role: 'status' }, el('b', {}, 'Metis uses ' + a.chosen + ': '), 'press its mark (\u25c8) in the bottom corner of any page to ask a question.'));
  kids.push(trail());
  kids.push(plainDetails('settings.cephalon', 'What this does on your PC',
    el('p', { class: 'dim' }, 'With the switch on, Pantheon\'s helper asks the AI program on this PC (the address 127.0.0.1, port 11434) whether it runs and which models it has, reads your graphics card\'s memory, your PC\'s memory and the free disk space to say which model fits, and sends the test question, or a question you ask, when you press the button. A question you ask goes to that program together with what Pantheon looked up for it (for example your Mastery Rank, or which Warframes you own): to the program on this PC, and nowhere else. It never talks to another address, never downloads the program or a model, and never starts or stops the program. Ollama also offers cloud models, which it runs on its own servers: Pantheon never uses one, and refuses one chosen before, so nothing is sent to them.'),
    el('p', { class: 'dim' }, 'Every question you put to the AI is kept on this PC with its answer, what was looked up for it and your Right or Wrong mark (the conversation trail above), so answers can be looked over and improved. It is a file in Pantheon\'s data folder, sent nowhere; "Delete the trail" removes it.'),
    el('p', { class: 'dim' }, 'With the switch off, none of that happens; a trail already kept stays until you delete it.')));
  return el('section', { class: 'section' }, ...kids.filter(Boolean));
}

function renderWikiData() {
  // Plan 24 (the owner, 2026-11-27): what Ebisu needs from the WARFRAME Wiki is read by default; this turns it off.
  const box = el('input', { type: 'checkbox', role: 'switch' });
  box.checked = userSettings.wikiData !== 'off';
  box.addEventListener('change', () => saveSettings({ wikiData: box.checked ? 'on' : 'off' }));
  return el('section', { class: 'section' }, el('h2', {}, 'WARFRAME Wiki'),
    el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, 'Read what Ebisu needs from the WARFRAME Wiki')),
      el('p', { class: 'dim' }, 'On at first. Two things are read: Acrithis\'s picks of the week, which players report on one wiki page (at most every three hours), and pictures the game\'s own picture list lacks (wares with no game item, rank insignia), each fetched once and kept on this PC.'),
      el('p', { class: 'dim' }, 'Nothing about you or your account is sent: the requests only name the page or the picture. Off: Ebisu keeps working from what it already has; those picks show a question mark and those pictures stay blank.')));
}

// Settings > Warframe updates (plan 32, s54): Pantheon sees a game update through. Off until switched on.
let gameUpdaterState = null;
function renderGameUpdater() {
  const box = el('input', { type: 'checkbox', role: 'switch' });
  box.checked = userSettings.gameUpdater === 'on';
  box.addEventListener('change', () => saveSettings({ gameUpdater: box.checked ? 'on' : 'off' }));
  const status = el('p', { class: 'dim', role: 'status', 'data-updater-status': '' }, '');
  const say = u => {
    if (!u) { status.textContent = ''; return; }
    const builds = u.installedBuild ? 'Installed here: ' + u.installedBuild + (u.worldBuild ? '. The servers run: ' + u.worldBuild + (u.worldBuild > u.installedBuild ? ' (an update is out).' : ' (up to date).') : '.') : 'The installed build is not known yet: it is read from the game\'s own log once the game or its launcher has run.';
    const last = (u.log || []).slice(-1)[0];
    status.textContent = builds + (u.setting === 'on' && !u.active ? ' Not acting in this run: the background watch is off.' : '') + (u.setting === 'on' && u.note ? ' Now: ' + u.note + '.' : '') + (last ? ' Last: ' + last.text + ' (' + formatLocal(last.at) + ')' : '');
  };
  say(gameUpdaterState);
  api('/api/updater').then(u => { gameUpdaterState = u; say(u); }).catch(() => {});
  return el('section', { class: 'section' }, el('h2', {}, 'Warframe updates'),
    el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, 'See a Warframe update through')),
      el('p', { class: 'dim' }, 'Off at first. On: when the game\'s servers run a newer build than the one installed here, Pantheon tells you, starts the Warframe launcher so it fetches the update, tells you when that is done, answers Yes if the launcher then asks to optimize the game files, tells you when that is done, and closes the launcher. It tells you through its icon by the clock, and on your phone where phone alerts are set up.'),
      el('p', { class: 'dim' }, 'It does nothing while Warframe is running, and nothing if you have the launcher open yourself. It never starts the game. If you are using the PC when an update is out, it asks first: a small window gives you 30 seconds to choose Go ahead or Not now, and then starts the launcher; after Not now it waits until the PC has been left alone for ten minutes. While it works, the same window stays on top with a Stop task button. Pantheon must be running for this: turn on "keep running" above to have it wait in the background.'),
      el('p', { class: 'dim' }, 'Nothing is sent anywhere: the build the servers run is the one Pantheon already reads, and the rest is read from the game\'s own log files on this PC.'),
      status),
    (() => {
      // Part 2: waking the PC when an update is expected.
      const wbox = el('input', { type: 'checkbox', role: 'switch' });
      wbox.checked = userSettings.gameUpdaterWake === 'on';
      wbox.disabled = userSettings.gameUpdater !== 'on';
      wbox.addEventListener('change', () => saveSettings({ gameUpdaterWake: wbox.checked ? 'on' : 'off' }));
      const when = el('input', { class: 'field', type: 'datetime-local', 'aria-label': 'Your own time for an expected update', value: String(userSettings.gameUpdaterWakeAt || '').replace(' ', 'T') });
      when.addEventListener('change', () => saveSettings({ gameUpdaterWakeAt: when.value ? when.value.replace('T', ' ').slice(0, 16) : '' }));
      const until = el('input', { class: 'field', type: 'time', 'aria-label': 'Wait for an expected update until this time of day', value: String(userSettings.gameUpdaterWakeUntil || '17:00') });
      until.addEventListener('change', () => { if (until.value) saveSettings({ gameUpdaterWakeUntil: until.value.slice(0, 5) }); });
      const plan = el('p', { class: 'dim', role: 'status', 'data-wake-status': '' }, '');
      const sayWake = u => {
        const w = u && u.wake;
        if (!w || w.setting !== 'on') { plan.textContent = ''; return; }
        plan.textContent = (w.plan ? 'Next: the PC is woken ' + formatLocal(w.plan.wakeAt) + ' and waits until ' + formatLocal(w.plan.to) + ' (' + w.plan.reason + (w.plan.text ? ': ' + w.plan.text : '') + ').' : 'No update is expected at a known time yet, so no wake is set.')
          + (w.holding ? ' The PC is being kept awake now.' : '') + (w.problem ? ' The wake could not be set: ' + w.problem : '');
      };
      sayWake(gameUpdaterState);
      api('/api/updater').then(sayWake).catch(() => {});
      return el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, wbox, el('strong', {}, 'Wake the PC when an update is expected')),
        el('p', { class: 'dim' }, 'Off at first, and only with the switch above on. On: when an update is expected at a known time (a date or time DE announced for it in its news, or a time you enter here; never a guess from the hour updates usually come at), Pantheon asks Windows to wake this PC five minutes before, keeps it awake while it waits, and sees the update through. It waits until the time of day you set below, so an update that comes late is still fetched the same day. If that time passes with no update, it stops waiting; it does not try on the days after.'),
        el('p', { class: 'dim' }, 'Afterwards the PC is put back to sleep only if it was asleep when it was woken and nobody has touched it since. This makes one task in Windows\' own Task Scheduler ("Pantheon - wake for a Warframe update"), removed when you switch this off. It works from sleep, not from a PC that is shut down, and Windows must allow wake timers (Power Options).'),
        el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Your own time for an expected update (optional):'), when),
        el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Wait for the update until this time of day:'), until),
        plan);
    })());
}

// Settings > Trade prices (s52): an outside site Pantheon reads only when a button is pressed.
function renderOutsideSites() {
  const onOff = (key, label, about) => {
    const box = el('input', { type: 'checkbox', role: 'switch' });
    box.checked = userSettings[key] !== 'off';
    box.addEventListener('change', () => saveSettings({ [key]: box.checked ? 'on' : 'off' }));
    return el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, label)), ...about.map(t => el('p', { class: 'dim' }, t)));
  };
  return el('section', { class: 'section' }, el('h2', {}, 'Trade prices'),
    onOff('marketPrices', 'Let Seshat ask warframe.market for trade prices', [
      'On at first, and nothing is asked until you press "Get prices" in Seshat. Then Pantheon downloads WFCD\'s daily list of Prime prices (kept for twelve hours) and asks warframe.market by name, one at a time, only about parts the list doesn\'t have (kept for six hours).',
      'Nothing about you or your account is sent: a request only names the item. Off: the button is greyed out.']));
}
// (Plan 52) Settings > Data and sites: the check against DE's profile, and filling from it. Both on at first
// (asked: "On by default. Filled from DE's data, opt-out.").
// (2026-12-19, asked: "every 2 hours (if there has been any gameplay detected on that machine). This can be configured,
// but no more than 1.5 hour intervals.") How often, beside the switch: hours, 1.5 to 24 (kept in minutes, 90 to 1440).
function renderDeCheckSettings() {
  const onOff = (key, label, about) => {
    const box = el('input', { type: 'checkbox', role: 'switch' });
    box.checked = userSettings[key] !== 'off';
    box.addEventListener('change', async () => { await saveSettings({ [key]: box.checked ? 'on' : 'off' }); accountLoadedFor = null; loadAccounts(); });
    return el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, label)), ...about.map(t => el('p', { class: 'dim' }, t)));
  };
  return el('section', { class: 'section' }, el('h2', {}, 'Checked against DE\'s profile'),
    onOff('deCheck', 'Check against DE\'s profile after you play', [
      'Every two hours after you\'ve played on this PC (or at the interval you choose below), Pantheon reads the public profile of each account you linked in Muninn (the same single request Muninn\'s profile button sends) and compares it with its own copy: Mastery Rank, mastery XP item by item, standing, the star chart and the Warframe you have on. The result is on Hermes\'s "Your data" tab.',
      'Nothing is sent but the account\'s id, as for the profile button. Off: the profile is read only when you ask.']),
    deCheckIntervalRow(),
    onOff('deFill', 'Use DE\'s values where Pantheon has none or an older one', [
      'Where DE\'s reading is newer than Pantheon\'s copy, or Pantheon has no value, DE\'s is used across Pantheon. Values the two disagree on for another reason are never changed, only reported.']));
}
// (normalise step 8, 2026-12-19) Settings > Look > Numbers and dates: the one locale every number and date follows
// (PantheonFormat): this PC's own, or one chosen here.
const LOCALES = [['', 'This PC\'s own'], ['en-US', 'English (US): 12,345.6, 12/19/2026'], ['en-GB', 'English (UK): 12,345.6, 19/12/2026'], ['de-DE', 'Deutsch: 12.345,6, 19.12.2026'],
  ['fr-FR', 'Fran\u00e7ais: 12 345,6, 19/12/2026'], ['es-ES', 'Espa\u00f1ol: 12.345,6, 19/12/2026'], ['pt-BR', 'Portugu\u00eas (Brasil): 12.345,6, 19/12/2026'], ['ja-JP', '\u65e5\u672c\u8a9e: 12,345.6, 2026/12/19']];
function numbersSection() {
  const pick = el('select', { class: 'field', 'aria-label': 'Numbers and dates' }, ...LOCALES.map(([v, label]) => el('option', { value: v, selected: (userSettings.locale || '') === v ? '' : null }, label)));
  pick.addEventListener('change', () => saveSettings({ locale: pick.value }));
  return el('section', { class: 'section' }, el('h2', {}, 'Numbers and dates'),
    el('p', { class: 'dim' }, 'How every page writes numbers and dates. Now: ' + PantheonFormat.num(12345.6) + ', ' + PantheonFormat.when(Date.now(), 'date') + '.'), pick);
}
// The profile read interval (deCheckMinutes): hours on the page, minutes in the settings; less than 1.5 hours is refused
// here and by the helper.
function deCheckIntervalRow() {
  const minutes = Number(userSettings.deCheckMinutes) || 120;
  const note = el('p', { class: 'dim', role: 'status' }, '');
  const box = el('input', { type: 'number', min: '1.5', max: '24', step: '0.5', value: String(minutes / 60), style: 'width:5em', 'aria-label': 'Read DE\'s profile every (hours)' });
  if (userSettings.deCheck === 'off') box.disabled = true;
  box.addEventListener('change', async () => {
    const m = Math.round(Number(box.value) * 60);
    if (!isFinite(m) || m < 90 || m > 1440) { note.textContent = 'Choose from 1.5 to 24 hours.'; box.value = String(minutes / 60); return; }
    await saveSettings({ deCheckMinutes: m });
  });
  return el('div', { class: 'setting-row' }, el('p', {}, 'Read it every ', el('label', { class: 'field-small' }, box, ' hours'), ' at most, and only once you\'ve played since the last read'),
    el('p', { class: 'dim' }, 'Two hours at first; 1.5 hours is the shortest. How Pantheon knows you played: the game\'s log file (EE.log) was written since the last read, or, with EE.log reading on, a session in it. If this PC has no log file Pantheon can find, the interval alone decides.'), note);
}
// (2026-12-18, plan 62, the owner: "One thing I want to work is Pantheon able to work on other peoples' computer setups.
// like, connect to alecaframe and find the EE.log for the game properly") Settings > Data and sites > Game files: where
// the game's log and AlecaFrame's file are read from (found by the helper, or chosen here), what to do when one is
// missing, a Choose file button (Windows' own Open window, shown by the helper), a path box, and Look again.
let gameLogFiles = null;            // /api/gamefiles; null = not asked yet, false = failed
let gameFilesPoll = null, gameFilesAsking = false;
async function loadGameFiles(path, body) {
  if (!path && gameFilesAsking) return;
  gameFilesAsking = true;
  try {
    if (!path) gameLogFiles = await api('/api/gamefiles');
    else {
      const answer = await fetch(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
      const value = await answer.json().catch(() => ({}));
      if (!answer.ok && answer.status !== 202) { gameLogFiles = Object.assign({}, gameLogFiles || {}, { note: { kind: body && body.kind, ok: false, text: value.error || 'That did not work.' } }); }
      else gameLogFiles = value;
    }
  } catch (e) { gameLogFiles = false; }
  gameFilesAsking = false;
  clearTimeout(gameFilesPoll);
  // While Windows' Open window is showing, its answer is asked for once a second.
  if (gameLogFiles && gameLogFiles.picking) gameFilesPoll = setTimeout(() => loadGameFiles(), 1000);
  if (current === 'settings') show('settings');
}
const GAME_FILE_STATE = { ok: 'Found', missing: 'Not found', empty: 'Found, still empty', locked: 'Found, but in use', stale: 'Found, but old', large: 'Found, very large' };
function gameFileTile() {
  // The at-a-glance tile: both found, or which one is not.
  if (!gameLogFiles) return '…';
  // (2026-12-19, polish pass 3) Named as the Data and sites tab names them, not by file ("lastData.dat not found").
  const NAME = { eelog: 'the game\'s log', aleca: 'AlecaFrame\'s file' };
  const off = ['eelog', 'aleca'].filter(k => gameLogFiles[k] && gameLogFiles[k].state === 'missing').map(k => NAME[k]);
  const text = off.length ? off.join(' and ') + ' not found' : 'Both found';
  return text.charAt(0).toUpperCase() + text.slice(1);
}
function renderGameFiles() {
  if (gameLogFiles === null) { loadGameFiles(); return el('section', { class: 'section' }, el('h2', {}, 'Game files'), el('p', { class: 'dim' }, 'Looking…')); }
  if (gameLogFiles === false) return el('section', { class: 'section' }, el('h2', {}, 'Game files'), el('p', { class: 'dim' }, 'Pantheon\'s helper did not answer. ', el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { gameLogFiles = null; show('settings'); } }, 'Try again')));
  const rows = [['eelog', 'The game\'s log', 'Used for mission tracking, the live companion and Warframe updates.'], ['aleca', 'AlecaFrame\'s inventory file', 'Used to load your account into Muninn.']];
  const card = ([kind, title, use]) => {
    const f = gameLogFiles[kind];
    if (!f) return null;
    const found = f.state !== 'missing';
    const where = f.how === 'override' ? 'Set for this run (a test switch): ' : f.how === 'chosen' ? 'You chose: ' : found ? 'Found at: ' : 'Not found. Pantheon looks at: ';
    const note = gameLogFiles.note && gameLogFiles.note.kind === kind ? gameLogFiles.note : null;
    const pathBox = el('input', { class: 'field', type: 'text', spellcheck: 'false', autocomplete: 'off', maxlength: '400', placeholder: 'Or paste the path of ' + f.file, 'aria-label': 'Path of ' + f.file });
    const usePath = () => { if (pathBox.value.trim()) loadGameFiles('/api/gamefiles/choose', { kind, path: pathBox.value.trim() }); };
    pathBox.addEventListener('keydown', e => { if (e.key === 'Enter') usePath(); });
    const picking = gameLogFiles.picking === kind;
    return el('div', { class: 'setting-row gf-row', 'data-gamefile': kind },
      el('h3', {}, title + ' ', el('span', { class: 'th-pill ' + (f.state === 'ok' ? 'th-fine' : found ? 'th-warn' : 'nr-out') }, GAME_FILE_STATE[f.state] || f.state)),
      el('p', { class: 'dim' }, use),
      el('p', {}, where, el('code', { class: 'gf-path' }, f.shown || f.file),
        found && f.modifiedAt ? el('span', { class: 'dim' }, ' · last written ' + formatLocal(f.modifiedAt)) : null),
      f.help ? el('p', { class: 'gf-help', role: 'note' }, f.help) : null,
      el('div', { class: 'row-actions' },
        el('button', { class: 'btn btn-secondary', type: 'button', disabled: gameLogFiles.picking ? '' : null, onclick: () => loadGameFiles('/api/gamefiles/choose', { kind }) }, picking ? 'Choose in the window that opened…' : 'Choose file'),
        f.how === 'chosen' ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => loadGameFiles('/api/gamefiles/forget', { kind }) }, 'Let Pantheon find it') : null,
        pathBox, el('button', { class: 'btn btn-quiet', type: 'button', onclick: usePath }, 'Use this path')),
      note ? el('p', { class: note.ok ? 'dim' : 'gf-problem', role: 'status' }, note.text) : null);
  };
  return el('section', { class: 'section' }, el('h2', {}, 'Game files'),
    el('p', { class: 'dim' }, 'Where Pantheon reads the game\'s log and AlecaFrame\'s file. Pantheon finds them by itself on most PCs, and looks again every minute. It only reads them and never changes them. Your choice is saved in Pantheon\'s settings on this PC.'),
    ...rows.map(card).filter(Boolean),
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => loadGameFiles('/api/gamefiles/check', {}) }, 'Look again'),
      gameLogFiles.checkedAt ? el('span', { class: 'dim' }, 'Last looked ' + formatLocal(gameLogFiles.checkedAt)) : null));
}
// Settings > Things to keep (s52; the owner: keep-rules are the player's to set). Names of Warframes, weapons or mods
// Pantheon must never call safe to use up or sell: a step that would use one up gets a warning (today: subsuming a
// Warframe in the Warframe planner), Seshat's Selling tab and Mitra's trade list leave them and their parts out. Kept by the helper with the other settings.
function renderKeepRules() {
  const G = typeof PantheonGuard !== 'undefined' ? PantheonGuard : null, keep = G ? G.keepList(userSettings.keep) : [];
  const box = el('input', { class: 'field field-small', type: 'text', maxlength: '80', placeholder: 'A name, as the game writes it', 'aria-label': 'Something to keep' });
  const note = el('span', { class: 'dim', role: 'status' });
  const save = list => saveSettings({ keep: G.keepList(list) });   // it draws Settings again, and says there when it could not be saved
  const add = () => { const n = box.value.trim(); if (!n) { note.textContent = 'Type a name first.'; return; } save(keep.concat([n])); };
  box.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
  return el('section', { class: 'section' }, el('h2', {}, 'Things to keep'),
    el('p', { class: 'dim' }, 'Name anything Pantheon should never call safe to use up or sell: a Warframe, a weapon, a mod. A step that would use it up then comes with a warning, and Seshat leaves it and its parts out of what you could sell, and Mitra out of what you could trade. Pantheon already warns about the only copy of a Warframe that carries a build; this list is yours to add to.'),
    el('div', { class: 'row-actions' }, box, el('button', { class: 'btn btn-secondary', type: 'button', 'data-keep-add': '1', onclick: add }, 'Keep this'), note),
    keep.length ? el('ul', { class: 'lo-extra' }, ...keep.map(n => el('li', {}, n + ' ', el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', 'aria-label': 'Stop keeping ' + n, onclick: () => save(keep.filter(x => x !== n)) }, 'Remove'))))
      : el('p', { class: 'dim' }, 'Nothing on your list yet.'));
}
function renderOwnWindow() {
  // Plan 25: Pantheon in its own window, the close rule (the owner's: off by default) and the text size.
  const onOff = (key, label, about) => {
    const box = el('input', { type: 'checkbox', role: 'switch' });
    box.checked = userSettings[key] === 'on';
    box.addEventListener('change', () => saveSettings({ [key]: box.checked ? 'on' : 'off' }));
    return el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, label)), ...about.map(t => el('p', { class: 'dim' }, t)));
  };
  const info = windowInfo || { mode: '', why: '' };
  let now = null;
  if (info.mode === 'window') now = 'Right now Pantheon is in its own window.';
  else if (info.mode === 'browser' && userSettings.ownWindow === 'on' && info.why) now = 'Right now Pantheon is in your browser instead: ' + info.why;
  else if (info.mode === 'browser') now = 'Right now Pantheon is in your browser.';
  return el('section', { class: 'section' }, el('h2', {}, 'Window'),
    onOff('ownWindow', 'Open Pantheon in its own window', [
      'Its own window, with its own button on the taskbar, in place of a tab in your browser. Links to other websites still open in your browser.',
      'A change here counts from the next time Pantheon starts. If the window cannot open on this PC, Pantheon opens in your browser as before.']),
    now ? el('p', { class: info.why && userSettings.ownWindow === 'on' && info.mode === 'browser' ? 'bad' : 'dim', role: 'status' }, now) : null,
    onOff('keepRunning', 'Keep Pantheon running in the background when the window is closed', [
      'Off: closing the window quits Pantheon. The world checks, phone alerts, mission tracking from the game\'s log and new game data then run only while the window is open.',
      'On: closing the window leaves Pantheon running with its icon near the clock. Open Pantheon there brings the window back, and Quit Pantheon stops it.',
      'This is about Pantheon\'s own window. Opened in your browser, Pantheon keeps running until you choose Quit Pantheon at its icon near the clock.']),
    el('h3', {}, 'Text size'),
    el('p', { class: 'dim' }, 'For Pantheon\'s own window. In a browser, use the browser\'s own zoom (Ctrl and + or -).'),
    el('div', { class: 'choice-row' }, textSizeButtons()));
}

// (2026-12-19, resilience) The shortcuts' last answer, kept between redraws of Settings: the page shows it at once and
// asks again only when it is older than 15 s; after a failed look it waits 15 s (Try again asks at once).
let shortcutsLook = { status: null, at: 0, failedAt: 0, asking: null };
function renderIconAndShortcuts() {
  // Session 6: one icon for the tray, this tab and the shortcuts; the Desktop and Start menu shortcuts.
  const iconGrid = el('div', { class: 'theme-grid', role: 'radiogroup', 'aria-label': 'Icon' });
  for (const i of ICONS) {
    iconGrid.append(el('button', { class: 'theme-option icon-option', type: 'button', role: 'radio', 'aria-checked': String(i.id === userSettings.icon), onclick: () => saveSettings({ icon: i.id }) },
      el('img', { src: '/icons/pantheon-' + i.id + '.ico', alt: '', width: '48', height: '48' }),
      el('span', {}, el('span', { class: 'name' }, i.name), el('span', { class: 'about' }, i.about))));
  }
  const status = el('ul', { class: 'shortcut-status' }, el('li', { class: 'dim' }, 'Looking for the shortcuts...'));
  const result = el('p', { class: 'dim', role: 'status' });
  const show = (s) => {
    const row = (ok, name, missing) => el('li', {}, el('span', { class: ok ? 'ok-mark' : 'dim' }, ok ? '✓ ' : '○ '), name, ok ? '' : el('span', { class: 'dim' }, ': ' + missing));
    status.replaceChildren(
      row(s.desktop, 'On the desktop', 'not there'),
      row(s.startMenu, 'In the Start menu', 'not there'),
      row(s.taskbar, 'Pinned to the taskbar', 'open Start, find Pantheon, right-click it, then More > Pin to taskbar (Windows lets only you pin)'));
  };
  const make = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    make.disabled = true;
    result.textContent = 'Making the shortcuts...';
    try {
      const r = await api('/api/shortcuts', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN } });
      show(r.status); shortcutsLook = { status: r.status, at: Date.now(), failedAt: 0, asking: null };
      userSettings = r.settings;
      result.textContent = r.problems.length ? 'Not all made: ' + r.problems.join('; ') : 'Made on the desktop and in the Start menu.';
    } catch (e) { result.textContent = 'The shortcuts could not be made (' + e.message + ').'; }
    make.disabled = false;
  } }, userSettings.shortcutsAt ? 'Make the shortcuts again' : 'Make the shortcuts');
  const failed = () => status.replaceChildren(el('li', {}, panelState({ state: 'error', text: 'Could not look for the shortcuts: Pantheon\u2019s helper didn\u2019t answer.', retry: () => { shortcutsLook.failedAt = 0; look(); } })));
  const look = () => {
    if (!shortcutsLook.asking) shortcutsLook.asking = api('/api/shortcuts')
      .then(r => { shortcutsLook = { status: r.status, at: Date.now(), failedAt: 0, asking: null }; })
      .catch(() => { shortcutsLook.failedAt = Date.now(); shortcutsLook.asking = null; });
    shortcutsLook.asking.then(() => { if (shortcutsLook.status && !shortcutsLook.failedAt) show(shortcutsLook.status); else failed(); });
  };
  const now = Date.now();
  if (shortcutsLook.status) show(shortcutsLook.status);
  if (shortcutsLook.failedAt && now - shortcutsLook.failedAt < 15000) { if (!shortcutsLook.status) failed(); }
  else if (!shortcutsLook.status || now - shortcutsLook.at > 15000) look();
  return el('section', { class: 'section' }, el('h2', {}, 'Icon and shortcuts'),
    el('p', { class: 'dim' }, 'One icon for the tray, this browser tab and the shortcuts. A taskbar pin may keep the old picture until Windows next starts.'), iconGrid,
    el('h3', {}, 'Shortcuts'),
    el('p', { class: 'dim' }, 'Pantheon makes these once, on its first start. Clicking one while Pantheon runs opens it.'), status,
    el('div', { class: 'choice-row' }, make), result);
}

// (2026-12-26) Asked: "form handling for pantheon users". Two forms on Pantheon's own pages, opened in the player's
// browser; the form in the page runs at Tally (tally.so). The pages are in the pantheon-relay repository, site/.
// Pantheon sends nothing itself: the link carries its version number, which the form fills in, and nothing else.
const TELL_US_FORMS = { problem: 'https://pantheon-labs-hq.com/report', idea: 'https://pantheon-labs-hq.com/idea' };
function tellUsLink(kind, words) {
  const v = lastStatus && lastStatus.version;
  return el('a', { class: 'btn btn-secondary', href: TELL_US_FORMS[kind] + (v ? '?version=' + encodeURIComponent(v) : ''), target: '_blank', rel: 'noopener noreferrer' }, words);
}

function renderAbout() {
  const s = lastStatus || {};
  const pkg = s.package;
  const result = el('div', {});
  const check = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    check.disabled = true;
    result.replaceChildren(el('p', { class: 'dim' }, 'Checking files…'));
    try {
      const r = await api('/api/integrity');
      if (!r.packaged) result.replaceChildren(el('p', { class: 'dim' }, 'This is a development copy (no package manifest), so there is nothing to compare.'));
      else if (r.ok) result.replaceChildren(el('p', { class: 'ok' }, 'All ' + r.checked + ' files match the package.'));
      else result.replaceChildren(el('p', { class: 'bad' }, r.problems.length + ' file(s) differ from the package. Download Pantheon again and replace the folder:'), el('ul', {}, ...r.problems.slice(0, 30).map(p => el('li', {}, p))));
    } catch (e) { result.replaceChildren(el('p', { class: 'bad' }, 'Could not check: ' + e.message)); }
    check.disabled = false;
  } }, 'Check Pantheon\'s files');
  return el('section', { class: 'section' }, el('h2', {}, 'About Pantheon'),
    el('p', {}, 'Version ' + (s.version || '?') + (pkg ? ' · package built ' + formatLocal(pkg.builtAt) + ' · passed ' + pkg.testedChecks + ' checks' : ' · development copy')),
    el('p', { class: 'dim' }, 'Free and non-commercial. Game data: Digital Extremes, WFCD, WARFRAME Wiki (CC BY-NC-SA). Not affiliated with Digital Extremes.'),
    el('div', { class: 'row-actions' }, check), result,
    el('h3', {}, 'Tell us'),
    el('p', { class: 'dim' }, 'These forms open in your browser, on Pantheon\'s website. Tally (tally.so) runs them. The link carries Pantheon\'s version number. Everything else is what you write there.'),
    el('div', { class: 'row-actions' }, tellUsLink('problem', 'Report a problem'), tellUsLink('idea', 'Share an idea')));
}


async function api(path, options) {
  const answer = await fetch(path, Object.assign({ headers: { 'X-Pantheon-Token': TOKEN } }, options || {}));
  if (!answer.ok && answer.status !== 202) {
    // (2026-12-27) Nothing can be saved (a full disk, a folder Windows keeps shut): the helper's own words, on every page.
    if (answer.status === 503) answer.json().then(a => { if (a && a.saveTrouble) saveTroubleShow(a.error); }).catch(() => null);
    throw new Error('HTTP ' + answer.status);
  }
  return answer.json();
}

// (2026-12-27) Lists the helper keeps that a page reads once (saved builds, your history, your calls on rewards). A read
// that failed was taken for an empty list until the next start: the page said you had none. Now readFailed(name) tells
// the page so, and the list is read again after 25 seconds (one address can have three readers on the desktop), then after twice as long each time, up to five minutes.
// done: whether the read worked; again: reads it anew (and draws the page).
const readsFailed = new Map();   // name -> { wait, timer }
const READ_AGAIN_MS = 25000, READ_AGAIN_MAX_MS = 5 * 60000;
const readFailed = name => readsFailed.has(name);
const READ_FAILED_WORDS = 'couldn\'t be read just now. Pantheon tries again by itself.';
function readDone(name, done, again) {
  const had = readsFailed.get(name);
  if (had) clearTimeout(had.timer);
  if (done) { readsFailed.delete(name); return; }
  const wait = had ? Math.min(READ_AGAIN_MAX_MS, had.wait * 2) : READ_AGAIN_MS;
  readsFailed.set(name, { wait, timer: setTimeout(() => { Promise.resolve().then(again).catch(() => null); }, wait) });
}
// Draws a page again after such a read, when it is the one in front and nothing is being typed on it.
function readShow(page) {
  const a = typeof document !== 'undefined' ? document.activeElement : null;
  if (current === page && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) show(page);
}

// (2026-12-18, perf pass) The answers the helper keeps (the play sessions, the mission ledger, the baseline) are asked
// for with the tag of the copy the page holds; "not changed" (304) gives that copy back without taking or reading the
// answer again. The play sessions were taken whole every ten seconds (25 MB with 25 kept sessions). The copies stay in
// this page only, never in the browser's cache.
const apiKeptCopies = new Map();
const apiKeptAsking = new Map();   // a request on its way is shared (two refreshes at start asked for the same answer)
function apiKept(path) {
  if (apiKeptAsking.has(path)) return apiKeptAsking.get(path);
  const p = apiKeptAsk(path).finally(() => apiKeptAsking.delete(path));
  apiKeptAsking.set(path, p);
  return p;
}
async function apiKeptAsk(path) {
  const had = apiKeptCopies.get(path);
  const headers = { 'X-Pantheon-Token': TOKEN };
  if (had) headers['If-None-Match'] = had.tag;
  const answer = await fetch(path, { headers, cache: 'no-store' });
  // (bug hunt 5) a copy met again goes to the back, so the ones in use are the last to go when room is made
  if (answer.status === 304 && had) { apiKeptCopies.delete(path); apiKeptCopies.set(path, had); return had.value; }
  if (!answer.ok && answer.status !== 202) throw new Error('HTTP ' + answer.status);
  const value = await answer.json();
  const tag = answer.headers.get('ETag');
  apiKeptCopies.delete(path);
  if (tag) { apiKeptCopies.set(path, { tag, value }); if (apiKeptCopies.size > 12) apiKeptCopies.delete(apiKeptCopies.keys().next().value); }
  return value;
}

// el(), the helper every page builds its nodes with, is in dom.js (loaded first), so the engine test page can load
// the real one.

// What a page shows while it has no game data (s48 audit: every page said "still loading" even when nothing had
// been downloaded yet, which never ends by itself): not downloaded yet, with a way to Mimir; downloading; or loading.
// (2026-12-27, a new player's first start) The line is marked, so refreshData draws the page again once the data is in
// (Goals, Enemies and Mastery said "this page fills in" and never did), counts the files in place, and starts the
// download itself where it stands.
function gameDataWaiting() {
  const d = dataStatus, p = d && d.progress, box = (...kids) => el('div', { class: 'data-wait', role: 'status', 'data-waits-data': '1' }, ...kids);
  if (d && d.running) {
    const fill = el('i', {});
    fill.style.width = (p && p.total ? Math.round(100 * p.done / p.total) : 0) + '%';
    return box(el('p', {}, 'Pantheon is downloading the game data' + (p && p.total ? ' (' + p.done + ' of ' + p.total + ')' : '') + '. This page fills in by itself when it is done.'), el('div', { class: 'progress' }, fill));
  }
  if (d && !d.current) {
    const failed = !!p && p.state === 'failed';
    const go = el('button', { class: 'btn btn-main', type: 'button', onclick: () => { go.disabled = true; gameDataUpdateNow(); } }, failed ? 'Try again' : 'Download it now');
    return box(el('p', { title: failed && p.step ? 'Details: ' + p.step : null }, failed ? 'The game data could not be downloaded, and this page needs it. Check your internet connection.' : 'The game data isn\'t downloaded yet, and this page needs it.'), el('div', { class: 'row-actions' }, go));
  }
  if (d && catalogue && gameFiles && catalogueBuild === d.current.build) {   // read, and still not enough for this page: a file of it is missing
    const again = el('button', { class: 'btn btn-main', type: 'button', onclick: () => { again.disabled = true; gameDataUpdateNow(); } }, 'Download it again');
    return box(el('p', {}, 'A part of the game data that this page needs is missing.'), el('div', { class: 'row-actions' }, again));
  }
  // Downloaded, not yet read into the page: only an account's reading asked for it, so without one Goals waited for good.
  if (d) setTimeout(gameDataWaitingDraw, 0);
  return box(el('p', { class: 'dim' }, 'Pantheon is loading the game data\u2026'));
}
// The waiting lines on the page after each look at the game data: counted on, or their page drawn with the data.
function gameDataWaitingDraw() {
  const lines = [...document.querySelectorAll('#main [data-waits-data]')];
  if (!lines.length) return;
  if (!dataStatus || !dataStatus.current) { for (const n of lines) if (!n.contains(document.activeElement)) n.replaceWith(gameDataWaiting()); return; }
  if (catalogue && gameFiles && catalogueBuild === dataStatus.current.build && lines.every(n => n.querySelector('button'))) return;   // a file is missing: said, with its button
  const page = current;
  loadCatalogue().then(() => { if (current === page && lines.some(n => n.isConnected)) show(page); }, e => {
    for (const n of lines) if (n.isConnected) n.replaceChildren(el('p', { title: 'Details: ' + ((e && e.message) || e) }, 'The game data could not be read. Pantheon tries again in a minute.'));
  });
}

// (2026-12-19, polish pass 3) A date and time to the minute ("12/19/2026, 7:53 AM") wherever a record is dated: the
// seconds ("7:53:54 AM") said nothing a player uses. Heimdall's live clock (heimdallClock) keeps its own seconds.
// (normalise step 8) Written by format.js (PantheonFormat.when), in the one locale the settings choose.
function formatLocal(ms) { return PantheonFormat.when(ms, 'minute') || 'never'; }
// (2026-12-19, polish pass 2) When a build was saved, to the minute; formatLocal itself is to the minute since pass 3.
function formatLocalMinute(ms) { return formatLocal(ms); }

// Put a page's new content in place of the old (owner, 2026-11-26: pages refreshed in the background jumped to the top
// and lost open sections and searches). When the same page is drawn again (a timer, new account or game data, its own
// data arriving, or a button on it), what the player was doing is kept: the scroll position, the sections they opened
// and the box they were typing in. What a page's settings and searches hold is the page's own state, drawn again from
// it (Mímir's search is kept by swapping only its game-data section). Moving to another page starts it fresh.
// What can take the keyboard's focus on a page (a11y pass: swapMain keeps it over a redraw).
const FOCUSABLE_SEL = 'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';
// (Bug hunt 7) When the player last pressed a key or the mouse: a redraw within 5 s of it is theirs (a tab, a toggle, a
// call, and what it fetched). Any other (the account's refresh, Kairos's minute) gives focus back only to the same
// control: never to another in its place.
var swapUserAt = -Infinity;
for (const t of ['keydown', 'pointerdown']) document.addEventListener(t, () => { swapUserAt = performance.now(); }, true);
function swapMain(main, nodes, view) {
  nodes = pageNodes(nodes);   // (s54) an empty entry is left out, not written as the word "null"
  const same = main.dataset.view === view && main.childNodes.length > 0;
  main.dataset.view = view;
  if (!same) { main.replaceChildren(...nodes); return; }
  const y = window.scrollY;
  // Elements are matched by a key (a section's title, a box's label) and its place among those with the same key.
  const keyed = (root, sel, keyOf) => { const seen = {}, out = []; for (const n of root.querySelectorAll(sel)) { const k = keyOf(n); if (!k) continue; seen[k] = (seen[k] || 0) + 1; out.push([k + '#' + seen[k], n]); } return out; };
  const detKey = d => { const s = d.querySelector(':scope > summary'); return s ? 'd:' + s.textContent.trim() : null; };
  const boxKey = n => (/^(text|search|number|)$/.test(n.type || '') || n.tagName === 'TEXTAREA') ? 'i:' + (n.getAttribute('aria-label') || n.getAttribute('placeholder') || n.name || n.id || '') : null;
  const open = new Set(keyed(main, 'details', detKey).filter(([, d]) => d.open).map(([k]) => k));
  const active = document.activeElement && main.contains(document.activeElement) ? keyed(main, 'input, textarea', boxKey).find(([, n]) => n === document.activeElement) : null;
  const caret = active ? [active[1].selectionStart, active[1].selectionEnd] : null;
  // (a11y pass) And a button, tab, toggle, link, summary or other control that had the keyboard's focus: matched by its
  // name, or else by its place among the page's controls. Before, focus fell to the page's start at every redraw (a tab
  // or toggle pressed, Kairos's minute, Home's refresh), and the next Tab began again from the top.
  const had = !active && document.activeElement && document.activeElement !== main && main.contains(document.activeElement) ? document.activeElement : null;
  const ctlKey = n => 'c:' + n.tagName + '|' + (n.getAttribute('role') || '') + '|' + (n.getAttribute('aria-label') || n.textContent || n.title || '').trim().slice(0, 80);
  const ctls = root => [...root.querySelectorAll(FOCUSABLE_SEL)].filter(n => !n.closest('[hidden]'));
  const hadKeys = had ? keyed(main, FOCUSABLE_SEL, ctlKey) : [];
  const hadKey = had ? hadKeys.find(([, n]) => n === had) : null;
  const byUser = typeof swapUserAt === 'undefined' || performance.now() - swapUserAt < 5000;
  const hadAt = had && byUser ? ctls(main).indexOf(had) : -1;
  main.replaceChildren(...nodes);
  for (const [k, d] of keyed(main, 'details', detKey)) if (open.has(k) && !d.open) d.open = true;
  if (active) {
    const again = keyed(main, 'input, textarea', boxKey).find(([k]) => k === active[0]);
    if (again) { again[1].focus({ preventScroll: true }); try { if (caret[0] != null) again[1].setSelectionRange(caret[0], caret[1]); } catch (e) { /* a number box has no caret */ } }
  } else if (had) {
    const again = hadKey && keyed(main, FOCUSABLE_SEL, ctlKey).find(([k]) => k === hadKey[0]);
    const list = again || hadAt < 0 ? [] : ctls(main);
    // (Bug hunt 7) By place only to a control that is new to the page (a toggle that now says its other state): one
    // whose name was there before is another row's (Lachesis's "Not from it" on the gain below the one called), and a
    // second Enter would press it unseen. Focus then falls to the page's start, as before the a11y pass.
    const was = new Set(hadKeys.map(([k]) => k));
    const placed = list.length ? list[Math.min(hadAt, list.length - 1)] : null;
    const placedKey = placed ? keyed(main, FOCUSABLE_SEL, ctlKey).find(([, n]) => n === placed) : null;
    const to = again ? again[1] : (placedKey && !was.has(placedKey[0]) ? placed : null);
    if (to) to.focus({ preventScroll: true });
  }
  window.scrollTo(0, y);
  requestAnimationFrame(() => { if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); });
}

// Plain pages (docs/developer/writing-guide.md), shared by every page:
// a collapsed box ("How we worked it out", "Advanced settings"...) whose open state is kept across redraws under key,
const plainOpen = {};
function plainDetails(key, summary, ...kids) {
  const box = el('details', { class: 'diff', ontoggle: e => { plainOpen[key] = e.target.open; } }, el('summary', {}, summary), ...kids);
  if (plainOpen[key]) box.open = true;
  return box;
}
// and a problem said plainly ("Couldn't save the goal."), with the helper's own error kept for a hover.
function plainProblem(what, problem) { return { text: what + ' Try again.', detail: problem && problem.message ? problem.message : String(problem || '') }; }
// A status line from a plain string or a plainProblem().
function plainStatus(message) {
  if (!message) return null;
  return typeof message === 'string' ? el('p', { role: 'status' }, message) : el('p', { role: 'status', title: message.detail ? 'Details: ' + message.detail : '' }, message.text);
}

// The sidebar (every page by its plain name, in its group) and the "Go to" panel (every page in its
// group, with a line for what it does). The page that is open is marked in both.
function renderNav() {
  // (Plan 56) The page in front may have changed: the assistant's panel is told (app/js/page-context.js).
  if (typeof pageContextFrontChanged === 'function') pageContextFrontChanged();
  const myth = name => (typeof mythText === 'function' ? mythText(name) : '');
  const rail = document.getElementById('rail');
  // (a11y pass) The sidebar and the panel are drawn anew: the button that had the keyboard's focus is given it back (a
  // page opened from either left focus at the page's start).
  const navFocus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.nav || null : null;
  const navIn = navFocus ? (rail.contains(document.activeElement) ? 'rail' : 'side') : null;
  // (2026-12-26, "hard to navigate") The sidebar: every page, always in sight, one click away, by what it is for. The
  // page's god is in the button's description and beside the page's title.
  const railItem = m => el('button', { class: 'rail-item', type: 'button', 'data-nav': m.id, 'aria-current': m.id === current ? 'page' : null, 'aria-description': m.id === 'home' ? null : m.name + ': ' + m.does,
    onclick: () => { show(m.id); window.scrollTo(0, 0); } }, m.menu || m.job);
  const railAt = rail.scrollTop;
  rail.replaceChildren(railItem(PantheonPages.HOME), ...PantheonPages.GROUPS.map(g => el('div', { class: 'rail-group', role: 'group', 'aria-label': g.name }, el('div', { class: 'rail-name', 'aria-hidden': 'true' }, g.name), ...g.pages.map(railItem))));
  rail.scrollTop = railAt;
  const side = document.getElementById('sideNav');
  side.replaceChildren(...PantheonPages.GROUPS.map(g => el('div', { class: 'page-group', 'data-group': g.id },
    el('h2', { class: 'page-group-name' }, g.name),
    ...g.pages.map(m => el('button', {
      class: 'side-item', type: 'button', 'data-page': m.id, 'data-nav': m.id, 'aria-current': m.id === current ? 'page' : null,
      onclick: () => { show(m.id); toggleMenu(false); }
    }, m.menu || m.name, el('span', { class: 'job' }, m.name + ' · ' + m.does))))));
  filterPages();
  if (navFocus) { const back = (navIn === 'rail' ? rail : side).querySelector('[data-nav="' + navFocus + '"]'); if (back && !back.closest('[hidden]')) back.focus({ preventScroll: true }); }
}

// "Go to": only the pages the text finds are left in the panel, the best one marked as the one Enter opens.
function filterPages() {
  const box = document.getElementById('goTo'), side = document.getElementById('sideNav');
  if (!box || !side) return [];
  const found = PantheonPages.find(box.value), typed = box.value.trim() !== '';
  // (Plan 49) From two letters on, a tab can be the best match ("quests" is Lugh's Quests tab): then no page is marked.
  const more = typeof PantheonFinder !== 'undefined' && box.value.trim().length >= 2, places = more ? PantheonFinder.places(box.value) : [];
  const firstPage = places.length ? (places[0].kind === 'page' ? places[0].page : null) : found[0];
  for (const item of side.querySelectorAll('.side-item')) {
    item.hidden = !found.includes(item.dataset.page);
    item.classList.toggle('side-item-first', typed && firstPage === item.dataset.page);
  }
  for (const group of side.querySelectorAll('.page-group')) group.hidden = ![...group.querySelectorAll('.side-item')].some(i => !i.hidden);
  goToFirst = typed && found.length ? () => show(firstPage || found[0]) : null;
  goToMore(box.value, more, places, found.length);
  return found;
}

// (Plan 49) The rest of "Go to": from two letters on, the tabs, items, saved builds and settings the text finds, in
// sections above the pages. Asked: "Plan out the search one first", then "Owned first. I also want the search to pull
// up specific pages/tabs, by either function or 'god name'". The search is engine/finder.js; this draws and opens.
// Items and builds are looked up a moment after the last key (the game data is large); tabs and settings at once.
let goToFirst = null, goToPending = null, goToTurn = 0, goToTimer = null, goToBuildList = null, goToNameMap = null;
// (Plan 49, left for later, built 2026-12-17) Goals and Huginn's posts: read once each time the panel opens, like the
// builds; quests and star chart nodes: from the game data, kept while it is the same.
let goToGoalList = null, goToNewsList = null, goToChart = null;
const GOTO_SHOW = 5;
function goToHit(main, sub, onOpen, picture) {
  return el('button', { class: 'side-item goto-hit', type: 'button', onclick: () => { toggleMenu(false); onOpen(); } },
    picture || null, el('span', { class: 'goto-hit-text' }, main, sub ? el('span', { class: 'job' }, sub) : null));
}
function goToSection(title, kids, extra) {
  return kids.length ? el('section', { class: 'goto-section', 'aria-label': title }, el('h2', { class: 'page-group-name' }, title), ...kids, extra || null) : null;
}
function goToMore(text, more, places, pagesFound) {
  const box = document.getElementById('goToMore'), none = document.getElementById('goToNone');
  if (!box) return;
  const mine = ++goToTurn;
  clearTimeout(goToTimer);
  if (!more) { goToPending = null; box.replaceChildren(); box.hidden = true; none.hidden = pagesFound > 0; return; }
  const tabs = places.filter(p => p.kind === 'tab').slice(0, 6);
  if (places.length && places[0].kind === 'tab') goToFirst = () => goToOpenTab(places[0]);
  // (Bug hunt 2, BH2-013) A tab found only inside one of its words ("lex" in "plexus") gives way to an item named
  // exactly as typed, once the items are looked up.
  const weakFirst = places.length && places[0].kind === 'tab' && places[0].weak ? goToFirst : null;
  const tabHits = tabs.map(t => {
    const b = goToHit(t.label, t.pageName + ' · ' + t.menu, () => goToOpenTab(t));
    if (t === places[0]) b.classList.add('side-item-first');
    return b;
  });
  const sets = PantheonFinder.settings(text).slice(0, GOTO_SHOW).map(st => goToHit(st.name, 'Settings · ' + (PantheonFinder.SETTINGS_TABS[st.tab] || ''), () => openSettingsSection(st.tab, st.section)));
  const setFirst = sets.length && (!places.length || (places[0].kind === 'page' && places[0].page === 'settings'));
  if (setFirst) { sets[0].classList.add('side-item-first'); for (const i of document.querySelectorAll('#sideNav .side-item-first')) i.classList.remove('side-item-first'); }
  // Actions typed as commands ("refresh account", "theme dune"): each runs what its own button runs.
  const acts = PantheonFinder.actions(text, goToActions()).slice(0, GOTO_SHOW);
  const actHits = acts.map(a => goToHit(a.name, a.sub || 'Action', a.run));
  // (2026-12-18) An Overframe build address: read it (Hephaestus > Saved builds opens and reads the page).
  const ofLink = typeof PantheonOverframe !== 'undefined' && typeof forgeOfPageGoTo === 'function' ? PantheonOverframe.pageLink(text) : { ok: false };
  if (ofLink.ok || ofLink.link) {
    const ofHit = goToHit(ofLink.ok ? 'Read this build from Overframe' : 'Read this Overframe link', 'Hephaestus \u00b7 Saved builds', () => forgeOfPageGoTo(text));
    actHits.unshift(ofHit);
    goToFirst = () => forgeOfPageGoTo(text);
    for (const i of document.querySelectorAll('#sideNav .side-item-first')) i.classList.remove('side-item-first');
    ofHit.classList.add('side-item-first');
  }
  const itemsHolder = el('div', {}), buildsHolder = el('div', {}), laterHolder = el('div', {});
  const draw = done => {   // done: the items and builds have been looked up (until then "Nothing matches" waits)
    const parts = [goToSection('Tabs', tabHits), goToSection('Actions', actHits), itemsHolder.firstChild ? itemsHolder : null, buildsHolder.firstChild ? buildsHolder : null,
      ...[...laterHolder.childNodes], goToSection('Settings', sets)].filter(Boolean);
    box.replaceChildren(...parts);
    box.hidden = !parts.length;
    none.hidden = pagesFound > 0 || parts.length > 0 || !done;
  };
  draw();
  // A setting comes before the Settings page itself ("theme" opens the Theme setting, not just the page).
  const bestSet = PantheonFinder.settings(text)[0];
  if (bestSet && !(ofLink.ok || ofLink.link) && (!goToFirst || setFirst)) goToFirst = () => openSettingsSection(bestSet.tab, bestSet.section);
  // An action comes first when its name holds every word typed and no page or tab or setting is named so.
  if (acts.length && !bestSet && !(ofLink.ok || ofLink.link) && PantheonFinder.actionFirst(text, places[0], acts[0])) {
    goToFirst = acts[0].run;
    actHits[0].classList.add('side-item-first');
    for (const i of document.querySelectorAll('#sideNav .side-item-first, #goToMore .side-item-first')) if (i !== actHits[0]) i.classList.remove('side-item-first');
  }
  goToPending = new Promise(done => { goToTimer = setTimeout(() => (async () => {
    // Items: from the game data, the ones owned first.
    const cat = typeof loadCatalogue === 'function' && dataStatus && dataStatus.current ? await loadCatalogue().catch(() => null) : null;
    if (mine !== goToTurn) return;
    if (cat) {
      const G = PantheonGameData, owned = PantheonFinder.ownedMap(typeof account !== 'undefined' && account ? account : null);
      const got = PantheonFinder.items(G.search(cat, text, 5000, 'all'), owned, GOTO_SHOW, text), total = got.length ? G.groupCounts(cat, text).all : 0;
      const name = row => (typeof mimirHitName === 'function' ? mimirHitName(row) : row.name);
      const hits = got.map(({ row, owned: o }) => goToHit(name(row), row.category + (o ? ' · owned, ' + (o.mastered ? 'mastered' : 'rank ' + o.rank) : ''), () => goToOpenItem(row, ''),
        typeof itemPicture === 'function' ? itemPicture(typeof mimirPictureId === 'function' ? mimirPictureId(row) : row.id, 's', '') : null));
      if (hits.length) hits.forEach(h => h.classList.add('goto-item'));
      const all = total > got.length ? el('button', { class: 'btn btn-quiet goto-all', type: 'button', onclick: () => { toggleMenu(false); goToOpenItem(null, text); } }, 'See all ' + total.toLocaleString(PantheonFormat.locale()) + ' in Mímir') : null;
      itemsHolder.replaceChildren(...[goToSection('Items', hits, all)].filter(Boolean));
      if (!goToFirst && got.length) goToFirst = () => goToOpenItem(got[0].row, '');
      const exact = weakFirst && goToFirst === weakFirst ? got.findIndex(x => PantheonFinder.isExact(text, x.row.name)) : -1;
      if (exact >= 0) {
        goToFirst = () => goToOpenItem(got[exact].row, '');
        for (const i of document.querySelectorAll('#sideNav .side-item-first, #goToMore .side-item-first')) i.classList.remove('side-item-first');
        hits[exact].classList.add('side-item-first');
      }
    }
    // Saved builds: read once each time the panel opens (so a build saved since is there).
    if (!goToBuildList) goToBuildList = await goToReadBuilds();
    if (mine !== goToTurn) return;
    const names = goToNames(cat);
    const list = goToBuildList.map(x => Object.assign({}, x, { what: names.get(x.b.weapon || x.b.frame || x.b.item) || '' }));
    const builds = PantheonFinder.builds(text, list).slice(0, GOTO_SHOW);
    buildsHolder.replaceChildren(...[goToSection('Your builds', builds.map(x => goToHit(x.name, x.kindName + (x.what ? ' · ' + x.what : ''), () => goToOpenBuild(x))))].filter(Boolean));
    if (!goToFirst && builds.length) goToFirst = () => goToOpenBuild(builds[0]);
    // Goals, quests, star chart nodes and Huginn's posts.
    if (!goToGoalList) goToGoalList = await goToReadGoals();
    if (!goToNewsList) goToNewsList = await goToReadNews();
    if (mine !== goToTurn) return;
    const later = goToLater(text, cat, names);
    laterHolder.replaceChildren(...later.sections);
    if (!goToFirst && later.first) goToFirst = later.first;
    draw(true);
  })().catch(() => {}).finally(done), 150); });
}
async function goToReadBuilds() {
  const read = async (url, kind) => { try { return ((await api(url)).builds || []).map(b => ({ kind, b })); } catch (e) { return []; } };
  const all = [].concat(await read('/api/builds', 'W'), await read('/api/framebuilds', 'F'), await read('/api/gearbuilds', 'G'));
  return all.map(({ kind, b }) => ({ kind, b, id: String(b.id), name: b.name || 'Build',
    kindName: kind === 'W' ? 'Weapon build' : kind === 'F' ? 'Warframe build' : b.kind === 'vehicle' ? 'Archwing or Necramech build' : 'Companion build' }));
}
async function goToReadGoals() {
  try { return ((await api('/api/goals')).goals || []).filter(g => g && g.id && g.item); } catch (e) { return []; }
}
async function goToReadNews() {
  try {
    const heads = (await api('/api/news')).posts || [];
    return typeof PantheonNews !== 'undefined' && PantheonNews.foldLinked ? PantheonNews.foldLinked(heads) : heads;
  } catch (e) { return []; }
}
// The quests and nodes of the game data (as Lugh lists them), with the account's quest states.
function goToChartLists(cat) {
  if (!cat || typeof gameFiles === 'undefined' || !gameFiles) return { quests: [], nodes: [] };
  const acct = typeof account !== 'undefined' ? account : null;
  if (!goToChart || goToChart.files !== gameFiles || goToChart.account !== acct) {
    const keys = (gameFiles.ExportKeys && gameFiles.ExportKeys.ExportKeys) || [], regions = (gameFiles.ExportRegions && gameFiles.ExportRegions.ExportRegions) || [];
    goToChart = { files: gameFiles, account: acct, quests: typeof PantheonProgress !== 'undefined' ? PantheonProgress.quests(keys, acct).list : [],
      nodes: regions.filter(r => r && r.uniqueName && r.name && r.systemName).map(r => ({ id: r.uniqueName, name: r.name, planet: r.systemName })) };
  }
  return goToChart;
}
// The sections found in goals, quests, nodes and posts, and what Enter opens when nothing above found anything.
function goToLater(text, cat, names) {
  const F = PantheonFinder, out = [];
  let first = null;
  const add = (title, found, hit, open) => {
    const shown = found.slice(0, GOTO_SHOW);
    const s = goToSection(title, shown.map(x => goToHit(...hit(x), () => open(x))));
    if (s) out.push(s);
    if (!first && shown.length) first = () => open(shown[0]);
  };
  const goalName = g => (typeof ganeshaName === 'function' ? ganeshaName(g.item) : names.get(g.item) || PantheonLabels.name(g.item));
  const goals = (goToGoalList || []).map(g => ({ id: g.id, name: goalName(g), count: Number(g.count) || 1, done: !!g.done }));
  add('Goals', F.goals(text, goals), g => [g.name + (g.count > 1 ? ' ×' + g.count : ''), 'Ganesha · ' + (g.done ? 'finished goal' : 'goal')], goToOpenGoal);
  const chart = goToChartLists(cat), hasAccount = typeof account !== 'undefined' && !!account;
  add('Quests', F.quests(text, chart.quests), q => [q.name, 'Lugh · quest' + (hasAccount ? ', ' + q.state : '')], goToOpenQuest);
  add('Star chart', F.nodes(text, chart.nodes), n => [n.name, 'Lugh · ' + n.planet], goToOpenNode);
  const when = p => (p.publishedAt ? new Date(Number(p.publishedAt)).toLocaleDateString(PantheonFormat.locale()) : '');
  add('News', F.news(text, goToNewsList || []), p => [p.title, 'Huginn' + (when(p) ? ' · ' + when(p) : '')], goToOpenPost);
  return { sections: out, first };
}
// The thing opened, then marked for a moment once its page has drawn it (a page that reads its data first draws it a
// moment later, so it is looked for again for up to three seconds).
function goToMark(find) {
  let tries = 0;
  const look = () => {
    const node = find();
    if (node) { node.scrollIntoView({ block: 'center' }); node.classList.add('goto-flash'); setTimeout(() => node.classList.remove('goto-flash'), 1800); return; }
    if (++tries < 15) setTimeout(look, 200);
  };
  setTimeout(look, 0);
}
const goToIn = (sel, test) => [...document.querySelectorAll('#main ' + sel)].find(test) || null;
// A goal on Ganesha, its "what it takes" table open (a finished one on the Finished tab).
function goToOpenGoal(g) {
  if (typeof ganeshaOpen !== 'undefined' && !g.done) ganeshaOpen[g.id] = true;
  if (typeof ganeshaGoals !== 'undefined') ganeshaGoals = null;   // read again: the search's list may be newer than the page's
  goToOpenTab({ page: 'ganesha', key: 'ganesha', tab: g.done ? 'finished' : 'goals', inside: null });
  goToMark(() => (g.done ? goToIn('.goal-hits li', li => li.textContent.includes(g.name)) : (n => n && (n.closest('section, article, .card') || n))(goToIn('h3', h => h.textContent.replace(/^\d+\.\s*/, '').startsWith(g.name)))));
}
// A quest on Lugh's Quests tab; a node on the Star chart tab, its planet's card marked.
function goToOpenQuest(q) {
  goToOpenTab({ page: 'lugh', key: 'lugh', tab: 'quests', inside: null });
  goToMark(() => goToIn('.world-task', c => c.textContent === q.name) || goToIn('h2', h => h.textContent === 'Quests'));
}
function goToOpenNode(n) {
  goToOpenTab({ page: 'lugh', key: 'lugh', tab: 'chart', inside: null });
  goToMark(() => goToIn('.cov-card', c => { const f = c.querySelector('.figure-name'); return !!f && f.textContent === n.planet; }));
}
// A post, opened in Huginn.
function goToOpenPost(p) {
  show('huginn');
  if (typeof huginnOpen === 'function') huginnOpen(p.id);
}
// The actions: each runs what its own button runs. A theme or layout already on is left out.
function goToActions() {
  const list = [
    { id: 'account', name: 'Refresh the account', words: 'read alecaframe now reload inventory', sub: 'Action · Muninn', run: () => { accountReadNow(); show('muninn'); } },
    { id: 'gamedata', name: 'Update game data now', words: 'download refresh game data export', sub: 'Action · Mímir', run: () => { gameDataUpdateNow(); show('mimir'); } },
    { id: 'settings', name: 'Open Settings', words: 'preferences options', sub: 'Action', run: () => show('settings') }];
  // (Plan 49, left for later) Check the news now and Close Pantheon: names and words in engine/finder.js.
  const cmd = id => PantheonFinder.COMMANDS.find(c => c.id === id);
  if (typeof huginnCheckNow === 'function') list.push(Object.assign({}, cmd('news-check'), { run: () => { show('huginn'); huginnCheckNow(); } }));
  list.push(Object.assign({}, cmd('quit'), { run: () => pantheonClose() }));
  if (typeof appUpdateCheck === 'function') list.splice(2, 0, { id: 'appupdate', name: 'Check for Pantheon updates', words: 'look for updates new version', sub: 'Action · Settings', run: () => { PantheonBlocks.rememberTab('settings', 'update'); show('settings'); appUpdateCheck(); } });
  for (const t of THEMES) if (t.id !== userSettings.theme) list.push({ id: 'theme-' + t.id, name: 'Theme: ' + t.name, words: 'switch change colour color look', sub: 'Action · ' + t.about, run: () => saveSettings({ theme: t.id }) });
  const layout = userSettings.layout === 'desktop' ? 'desktop' : 'pages';
  if (layout !== 'desktop') list.push({ id: 'layout-desktop', name: 'Switch to the Desktop layout', words: 'windows taskbar start menu', sub: 'Action', run: () => saveSettings({ layout: 'desktop' }) });
  if (layout !== 'pages') list.push({ id: 'layout-pages', name: 'Switch to the Sidebar layout', words: 'pages one page at a time no windows', sub: 'Action', run: () => saveSettings({ layout: 'pages' }) });
  return list;
}
// Close Pantheon (Go to's action): asks first, then stops the helper (POST /api/stop) and says so on the page, as
// nothing here works without it. The own window closes itself where the browser allows it.
async function pantheonClose() {
  const yes = typeof gameConfirm === 'function' ? await gameConfirm('Close Pantheon? Its pages stop working until you start it again from its icon.', 'CLOSE') : window.confirm('Close Pantheon?');
  if (!yes) return false;
  try { await postJson('/api/stop', {}); } catch (e) { return false; }
  document.body.replaceChildren(el('main', { class: 'closed-note', role: 'status' }, el('h1', {}, 'Pantheon is closed'), el('p', {}, 'Start it again from its icon. You can close this window.')));
  try { window.close(); } catch (e) { /* a tab the page did not open stays */ }
  return true;
}
// Game id -> name, from the game data (kept while the game data is the same).
function goToNames(cat) {
  if (!cat) return new Map();
  if (!goToNameMap || goToNameMap.cat !== cat) goToNameMap = { cat, names: new Map(cat.map(r => [r.id, String(r.name).replace(/<[^>]+>\s*/g, '')])) };
  return goToNameMap.names;
}
// A tab: remembered as its page's tab (and the tab it sits under), then the page drawn again from the start on it.
function goToOpenTab(t) {
  if (t.inside) PantheonBlocks.rememberTab(t.page, t.inside);
  PantheonBlocks.rememberTab(t.key, t.tab);
  const main = document.getElementById('main');
  main.dataset.view = ''; main.dataset.mimir = '';
  show(t.page);
  const bar = document.querySelector('#main .subtabs-wrap[data-page="' + t.key + '"]');
  if (bar) bar.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
}
// An item on its Mímir page; with no row, Mímir's search with the text typed.
function goToOpenItem(row, text) {
  mimirState.open = row; mimirState.query = row ? '' : text; mimirState.group = 'all';
  goToOpenTab({ page: 'mimir', key: 'mimir', tab: 'search', inside: null });
}
// A saved build, on its own Hephaestus tab (as the Saved builds tab opens it).
async function goToOpenBuild(x) {
  if (typeof forgeOpenSavedBuild === 'function' && await forgeOpenSavedBuild(x.kind, x.b)) return;
  goToOpenTab({ page: 'hephaestus', key: 'hephaestus', tab: 'saved', inside: null });
}

// The panel sits right under the header, however many lines the header takes in a narrow window.
function placeMenu() {
  const menu = document.getElementById('sideMenu');
  const under = Math.round(document.querySelector('.topbar').getBoundingClientRect().bottom);
  menu.style.top = under + 'px';
  menu.style.maxHeight = 'calc(100vh - ' + (under + 48) + 'px)';
}

function toggleMenu(open, focusBox) {
  const menu = document.getElementById('sideMenu');
  const button = document.getElementById('menuButton');
  const next = open === undefined ? menu.hidden : open;
  const was = !menu.hidden;
  menu.hidden = !next;
  button.setAttribute('aria-expanded', String(next));
  const box = document.getElementById('goTo');
  // (The tour's entry comes back with the box emptied: no typing event tells it; bug hunt 3, BH3-016.)
  if (next && !was) { box.value = ''; goToBuildList = null; goToGoalList = null; goToNewsList = null; filterPages(); if (typeof tourEntrySync === 'function') tourEntrySync(); }
  if (next) placeMenu();
  if (next && (focusBox || !was)) box.focus();
  if (!next && was && menu.contains(document.activeElement)) button.focus();
}

// The panel's keys: in the box, Enter opens the best match and the down arrow goes into the list; in the list the
// arrows move between the pages shown; Escape closes the panel. Ctrl+K opens it from anywhere. A press outside it
// closes it.
function wireMenu() {
  const menu = document.getElementById('sideMenu'), box = document.getElementById('goTo'), button = document.getElementById('menuButton');
  const shown = () => [...menu.querySelectorAll('.side-item')].filter(i => !i.hidden && !i.closest('[hidden]'));
  button.addEventListener('click', () => toggleMenu());
  // (a11y pass) The first Tab stop: past the header's buttons and tabs to the page (in the desktop layout, the window
  // in front), so a keyboard user does not walk them on every page.
  // (a11y pass) Every row of tabs is walked with Left, Right, Home and End, as screen readers announce for a tab ("use
  // the arrow keys"): only the sub-tabs did. A row with keys of its own (the sub-tabs) handles them first.
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const tab = e.target && e.target.closest ? e.target.closest('[role="tab"]') : null; if (!tab) return;
    const list = tab.closest('[role="tablist"]') || tab.parentElement; if (!list) return;
    const tabs = [...list.querySelectorAll('[role="tab"]')].filter(t => !t.disabled && !t.closest('[hidden]') && (t.closest('[role="tablist"]') || t.parentElement) === list);
    const at = tabs.indexOf(tab), to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined || tabs.length < 2) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    next.focus(); next.click();
  });
  document.getElementById('skipToPage').addEventListener('click', e => {
    e.preventDefault();
    const page = document.getElementById('main'); if (!page) return;
    if (!page.hasAttribute('tabindex')) page.setAttribute('tabindex', '-1');
    page.focus();
  });
  document.getElementById('brandHome').addEventListener('click', () => { show('home'); toggleMenu(false); });
  box.addEventListener('input', filterPages);
  box.addEventListener('keydown', e => {
    // (The results are current: each key typed ran the search. Running it again here would drop the items and builds
    // still being looked up.)
    // With nothing found yet, Enter waits for the items and builds being looked up.
    if (e.key === 'Enter') {
      e.preventDefault();
      (async () => { if (!goToFirst && goToPending) await goToPending; const go = goToFirst; if (go) { toggleMenu(false); go(); } })();
    }
    else if (e.key === 'ArrowDown') { const first = shown()[0]; if (first) { e.preventDefault(); first.focus(); } }
  });
  menu.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); toggleMenu(false); button.focus(); return; }
    if (!e.target.classList || !e.target.classList.contains('side-item')) return;
    const items = shown(), at = items.indexOf(e.target);
    const go = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? at - 1 : null;
    if (go === null) return;
    e.preventDefault();
    if (go < 0) box.focus(); else if (items[go]) items[go].focus();
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); toggleMenu(true, true); }
  });
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !button.contains(e.target)) toggleMenu(false); });
  // (a11y pass) and when Tab leaves it: it stayed over the page while the keyboard worked behind it. (Bug hunt 7) Not
  // when focus goes to the tour, which shows the menu open and puts focus on its own Next, nor to the desktop's
  // pop-up menu opened from it (a page's right-click menu): both closed it under the player.
  const menuKept = n => !!(n.closest && n.closest('#tourRoot, .desk-pop'));
  menu.addEventListener('focusout', e => { const to = e.relatedTarget; if (!menu.hidden && to && !menu.contains(to) && !button.contains(to) && !menuKept(to)) toggleMenu(false); });
  window.addEventListener('resize', () => { if (!menu.hidden) placeMenu(); });
}

// The home page (redesign, s57): Today, in app/js/today.js.
function renderHome() { return renderToday(); }

// (2026-12-19, polish pass) "Turn mission tracking on" where a page is empty because tracking is off: the same setting
// (eelog) as Muninn's switch.
// (2026-12-19, polish pass 3) The drop tables' date in the page's own form ("Dec 16, 2026"): DE's page writes it as
// "16 December, 2026". Text that is not such a date is shown as it is.
function dropsDate(s) {
  if (!s) return 'an unknown date';
  const m = /^\s*(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})\s*$/.exec(String(s));
  const d = m ? new Date(m[2] + ' ' + m[1] + ', ' + m[3]) : null;
  return d && !isNaN(d) ? d.toLocaleDateString(PantheonFormat.locale(), { day: 'numeric', month: 'short', year: 'numeric' }) : String(s);
}
function lachesisOutcome(o) { const s = String(o || 'not finished'); return s.charAt(0).toUpperCase() + s.slice(1); }
function missionTrackingOnButton() {
  return el('button', { class: 'btn btn-quiet', type: 'button', 'data-tracking-on': '1', onclick: () => saveSettings({ eelog: 'on' }).then(refreshAccounts) }, 'Turn mission tracking on');
}

function dataSummary() {
  const d = dataStatus;
  if (!d) return { value: 'Checking', note: '' };
  if (d.running && d.progress) return { value: 'Downloading', note: (d.progress.step || '') + ' (' + d.progress.done + '/' + d.progress.total + ')' };
  if (!d.current) return { value: 'Not downloaded', note: 'Look up, Game data has the button that downloads it' };
  if (d.needsUpdate) return { value: 'Out of date', note: 'The game has been updated since ' + formatLocal(d.current.at) };
  const entries = d.files.reduce((sum, f) => sum + (f.entries || 0), 0);
  return { value: 'Up to date', note: entries.toLocaleString(PantheonFormat.locale()) + ' entries, downloaded ' + formatLocal(d.current.at) };
}

// "Update game data now" (Mimir), also the search's action of the same name.
async function gameDataUpdateNow() {
  try { await api('/api/gamedata/update', { method: 'POST' }); } catch (e) { /* shown by the next refresh */ }
  refreshData();
}

async function refreshData() {
  try { dataStatus = gameDataStatus(await api('/api/gamedata')); } catch (e) { dataStatus = null; }
  // (2026-12-20) not when a reading under way has still to look at the game data's state: it will see this one
  if (dataStatus && dataStatus.current && !accountLoadedFor && !(accountsRun && !accountsReadData)) refreshAccounts();
  // (2026-12-20, start requests) The catalogue as soon as the game data is known, when an account will need it
  if (dataStatus && dataStatus.current && typeof currentAccountMeta === 'function' && currentAccountMeta()) loadCatalogue().catch(() => { /* asked again when used */ });
  if (dataStatus && dataStatus.running && !dataPoll) dataPoll = setInterval(refreshData, 1500);
  if ((!dataStatus || !dataStatus.running) && dataPoll) { clearInterval(dataPoll); dataPoll = null; }
  // (Bug hunt 2, BH2-001) On the desktop every open window waiting for the game data is drawn again, not only this one.
  if (typeof deskActive === 'function' && deskActive()) deskDataChanged(false);
  else if (current === 'home' || current === 'mimir') show(current);
  else gameDataWaitingDraw();
}

let wiki = null;      // { damage, enemies, sources } snapshot tables shipped with Pantheon
let dropIndex = null; // item name -> where it drops
let auditIndex = null;     // P2.5: DE's own drop tables (DeDrops), indexed for the reward audit
let communityDrops = null; // WFCD's copy (Drops), kept to compare with DE's tables
// (2026-12-22) True when this build's drop tables (Drops) were never downloaded (or their download failed): the drop
// index is then empty because there is nothing to read, not because nothing drops, and the pages say so.
let dropsMissing = false;
let catalogueById = null;  // game-data row by unique name
let namerModel = null;     // (s57) PantheonNamer's model of DE's naming, learned from the catalogue
// (2026-12-18, labels) Pantheon's curated names (app/data/labels.json) for the one name resolver, read once at start.
// (Index plan step 4b) And the names DE's export leaves out or does not list (app/data/aliases.json), for the one
// identity layer. The catalogue is built after both are in (or have failed: then without them), never before.
const namesReady = Promise.all([
  fetch('/data/labels.json').then(r => (r.ok ? r.json() : null)).then(t => { if (t) PantheonLabels.setTable(t); }).catch(() => {}),
  fetch('/data/aliases.json').then(r => (r.ok ? r.json() : null)).then(t => { if (t) PantheonCodex.setAliases(t); }).catch(() => {})]);
// A guessed name for a path the catalogue does not name, marked as a guess; null when there is none.
function guessedName(id) {
  const known = id && typeof PantheonLabels !== 'undefined' ? PantheonLabels.curated(id) : null;   // a name on the checked list is no guess
  if (known) return known;
  const model = id ? namerModelNow() : null, g = model ? PantheonNamer.guess(model, id) : null;
  return g ? g.name + ' (guessed' + (g.kind ? ': ' + g.kind.toLowerCase() : '') + ')' : null;
}

// (2026-12-20, catalogue load) One reading at a time: two callers at start (the catalogue and a page) each read all
// the files, interleaved in the helper's one queue. And every file is asked for at once: the optional ones were asked
// for one after another (24 round trips, some 1.3 s at start). They are still used in the same order below; one that
// is missing stays harmless (its own try).
const WIKI_FILES = ['damage-types.json', 'enemies.json', 'sources.json', 'weapon-attacks.json', 'weapon-slots.json', 'frame-slots.json',
  'gear.json', 'modular.json', 'corrections.json', 'abilities.json', 'weapon-extras.json', 'stances.json', 'incarnon-icons.json',
  'acquisition.json', 'mod-incompatible.json', 'arcanes.json', 'weapon-melee.json', 'finishers.json', 'weapon-rates.json',
  'nightwave-acts.json', 'condition-overload.json', 'conclave.json', 'changes.json', 'weapon-traits.json', 'railjack.json',
  'unlocks.json', 'unlock-gates.json', 'weapon-coded.json'];
let wikiLoading = null;
function loadWiki() {
  if (wiki) return Promise.resolve(wiki);
  if (!wikiLoading) wikiLoading = loadWikiNow().finally(() => { wikiLoading = null; });
  return wikiLoading;
}
async function loadWikiNow() {
  const fetchOne = async name => { const a = await fetch('/data/wiki/' + name); if (!a.ok) throw new Error(name); return a.json(); };
  const asked = {};
  for (const n of WIKI_FILES) asked[n] = fetchOne(n);
  await Promise.allSettled(Object.values(asked));   // all in; a failed one rejects only where it is used
  const get = name => asked[name] || fetchOne(name);
  try {
    const [damage, enemies, sources] = await Promise.all([get('damage-types.json'), get('enemies.json'), get('sources.json')]);
    // Which damage types belong to which attack of a weapon (Hephaestus); optional.
    let weaponAttacks = {};
    try { weaponAttacks = (await get('weapon-attacks.json')).data || {}; } catch (e) { weaponAttacks = {}; }
    // Each weapon's own slot polarities (Hephaestus: Exilus and stance slots, and which polarities its mod slots carry); optional.
    let weaponSlots = {};
    try { weaponSlots = (await get('weapon-slots.json')).data || {}; } catch (e) { weaponSlots = {}; }
    // Each Warframe's own slot polarities (Omoikane's Warframe planner: aura, Exilus and mod slots); optional.
    let frameSlots = {};
    try { frameSlots = (await get('frame-slots.json')).data || {}; } catch (e) { frameSlots = {}; }
    // (s52) Companions' slot polarities and attacks, a MOA's parts, Netracell and Deep Archimedea modifiers; optional.
    let gear = null;
    try { gear = (await get('gear.json')).data || null; } catch (e) { gear = null; }
    // (s57) Kitgun, Zaw, MOA and Hound parts with their numbers (Module:Modular/data); optional.
    let modular = null;
    try { modular = (await get('modular.json')).data || null; } catch (e) { modular = null; }
    // Sourced corrections on top of the snapshot (app/data/wiki/corrections.json); optional.
    let corrections = {};
    try { corrections = await get('corrections.json'); } catch (e) { corrections = {}; }
    // Every ability's numbers per rank and each frame's abilities with its passive (M4, PantheonAbilities); optional.
    let abilities = null;
    try { abilities = await get('abilities.json'); } catch (e) { abilities = null; }
    // The build planner's extras (plan 20, s35): Incarnon charges, melee form lengths, spread, class; stance combos. Optional.
    let weaponExtras = {}, stances = {};
    try { weaponExtras = (await get('weapon-extras.json')).data || {}; } catch (e) { weaponExtras = {}; }
    try { stances = (await get('stances.json')).data || {}; } catch (e) { stances = {}; }
    // Which icon file each Incarnon evolution uses on the wiki (tools/data/update_incarnon_icons.py); optional.
    let incarnonIcons = { pages: {}, files: {} };
    try { incarnonIcons = (await get('incarnon-icons.json')).data || incarnonIcons; } catch (e) { /* numerals only */ }
    // How a weapon is got, for the few Pantheon's own data says nothing about (tools/data/update_acquisition.py); optional.
    let acquisition = {};
    try { acquisition = (await get('acquisition.json')).data || {}; } catch (e) { acquisition = {}; }
    // Mods the game does not let you fit together (Module:Mods/data); without it the engine's name rules are used.
    try { if (typeof PantheonWeapon !== 'undefined') PantheonWeapon.useIncompatible(await get('mod-incompatible.json')); } catch (e) { /* name rules only */ }
    // What gear each arcane goes on (Module:Arcane/data); without it the engine goes by the arcane's name.
    try { if (typeof PantheonWeapon !== 'undefined') PantheonWeapon.useArcaneTypes(await get('arcanes.json')); } catch (e) { /* name rules only */ }
    if (typeof PantheonAttacks !== 'undefined') weaponAttacks = PantheonAttacks.applyCorrections(weaponAttacks, corrections);
    if (typeof PantheonWeapon !== 'undefined' && PantheonWeapon.useThrownHeavy) PantheonWeapon.useThrownHeavy(weaponAttacks);
    // Each primary's class (shotgun, sniper, bow, rifle) from the wiki's weapon table; without it the weapon's internal path decides.
    try { if (typeof PantheonWeapon !== 'undefined') PantheonWeapon.useWeaponClasses(weaponSlots, weaponExtras); } catch (e) { /* path rules only */ }
    // (s53) A melee weapon's heavy, slide and slam damage, reach and wind-up from the wiki's weapon table; without it
    // the game data's own numbers are used.
    let weaponMelee = {};
    try { weaponMelee = (await get('weapon-melee.json')).data || {}; if (typeof PantheonWeapon !== 'undefined' && PantheonWeapon.useMeleeFacts) PantheonWeapon.useMeleeFacts(weaponMelee); } catch (e) { weaponMelee = {}; }
    // (s53) A finisher's multiple of the weapon's damage by kind of weapon (the wiki's Finisher page); optional.
    try { if (typeof PantheonWeapon !== 'undefined' && PantheonWeapon.useFinishers) PantheonWeapon.useFinishers(await get('finishers.json')); } catch (e) { /* the finisher cards say so */ }
    // (s53) A gun's charge time and the rounds a shot uses, from the wiki's weapon table; optional.
    try { if (typeof PantheonWeapon !== 'undefined' && PantheonWeapon.useRateFacts) PantheonWeapon.useRateFacts(await get('weapon-rates.json')); } catch (e) { /* the arsenal's rate is used */ }
    // (s57) The Nightwave acts' names, words, targets and standing from the wiki, for when DE's export is missing; optional.
    try { if (typeof kairosWikiActs !== 'undefined') kairosWikiActs = await get('nightwave-acts.json'); } catch (e) { /* the acts show their game ids */ }
    // (s57) How Condition Overload-style bonuses apply, attack by attack (the wiki's catalog); optional: without it every
    // attack adds the bonus beside the damage mods, the page's rule for an attack it does not list.
    try { if (typeof PantheonWeapon !== 'undefined' && PantheonWeapon.useConditionOverload) PantheonWeapon.useConditionOverload(await get('condition-overload.json')); } catch (e) { /* every attack adds */ }
    // (s57) Which mods Conclave takes, both modes or Conclave only (the wiki's mod data), for the Mods screen's GAME MODE
    // and its marks; optional: without it DE's /PvPMods/ folder stands for Conclave's mods.
    try { if (typeof gmUseConclave === 'function') gmUseConclave(await get('conclave.json')); } catch (e) { /* the folder rule */ }
    // (s54) What the wiki changed since Pantheon's hand-written maths was last gone over
    // (tools/data/compare_wiki_tables.py writes it after the wiki tables are read again); optional.
    let changes = null;
    try { changes = await get('changes.json'); } catch (e) { changes = null; }
    // (s57) Each weapon's unique trait: the game's own words where they were read in the game, else the wiki's lines
    // about what the weapon does of its own (tools: scratchpad wiki-traits.py; Hephaestus's mod screen); optional.
    let weaponTraits = {};
    try { weaponTraits = (await get('weapon-traits.json')).data || {}; } catch (e) { weaponTraits = {}; }
    // (s57) The Railjack's parts and guns (tools/data/update_wiki_tables.py --railjack); optional.
    let railjack = null;
    try { railjack = (await get('railjack.json')).data || null; } catch (e) { railjack = null; }
    // (s57) The quests and what they ask and give, and each planet's resources (--unlocks): Ganesha's path; optional.
    let unlocks = null;
    try { unlocks = (await get('unlocks.json')).data || null; } catch (e) { unlocks = null; }
    // (roadmap 29) The Junctions, hubs, syndicates, systems and Mastery Rank locks, and the quest keys the wiki lacks
    // (tools/data/update_unlock_gates.py): Kairos's Guided path; optional. Ganesha's paths get the keys too.
    let unlockGates = null;
    try { unlockGates = await get('unlock-gates.json'); } catch (e) { unlockGates = null; }
    if (unlocks && unlockGates && typeof PantheonUnlocks !== 'undefined') { try { unlocks = PantheonUnlocks.withKeys(unlocks, unlockGates); } catch (e) { /* the wiki's own keys only */ } }
    // (2026-12-20, weapon-coded abilities A) Which abilities take weapon mods, stats or buffs, each with its source
    // (weapon-coded.json, by hand from the wiki's pages); optional.
    let weaponCoded = null;
    try { weaponCoded = await get('weapon-coded.json'); } catch (e) { weaponCoded = null; }
    wiki = { weaponCoded, changes, weaponMelee, weaponTraits, railjack, unlocks, unlockGates, damage: damage.data, enemies: PantheonDrops.applyEnemyCorrections(enemies.data, corrections), weaponAttacks, weaponSlots, frameSlots, gear, modular, weaponExtras, stances, corrections, sources, abilities, incarnonIcons, acquisition };
  } catch (e) { wiki = { damage: {}, enemies: {}, sources: { sources: [], warnings: [] }, failed: true }; }
  // Weapons the wiki files under another internal name get their rows (hephaestus.js).
  try { if (typeof forgeWikiAlias === 'function') forgeWikiAlias(); } catch (e) { /* those few weapons go without */ }
  return wiki;
}

// (Bug hunt 2, BH2-001) Callers that ask while the game data is being read share that one read.
let catalogueLoading = null;
// (Index plan step 1) A thing's states for the cards and the item page (owned, mastered, levelling, built before, Mastery
// Rank too low), from the one rule (PantheonProgress.statesOf) with its catalogue row. {} with no account. Kept for the
// account and the catalogue it was worked out for, so a page of cards asks the rule once a thing.
let indexStatesMemo = null;
function indexStatesOf(id) {
  if (typeof account === 'undefined' || !account || typeof PantheonProgress === 'undefined' || !PantheonProgress.statesOf) return {};
  if (!indexStatesMemo || indexStatesMemo.account !== account) indexStatesMemo = { account, byId: new Map() };
  const k = String(id || '');
  if (!indexStatesMemo.byId.has(k)) {
    let row = null;
    try { row = catalogueById ? PantheonWatch.rowOf(catalogueById, k) : null; } catch (e) { row = null; }
    let states = {};
    try { states = PantheonProgress.statesOf(account, k, row) || {}; } catch (e) { states = {}; }
    indexStatesMemo.byId.set(k, states);
  }
  return indexStatesMemo.byId.get(k);
}
async function loadCatalogue() {
  const d = dataStatus;
  if (!d || !d.current) return null;
  if (catalogue && catalogueBuild === d.current.build) return catalogue;
  if (catalogueLoading && catalogueLoading.build === d.current.build) return catalogueLoading.done;
  const loading = { build: d.current.build, done: null };
  loading.done = loadCatalogueNow(d).finally(() => { if (catalogueLoading === loading) catalogueLoading = null; });
  catalogueLoading = loading;
  return loading.done;
}
async function loadCatalogueNow(d) {
  const files = {};
  // (2026-12-18, lazy data) The two drop tables are not read here: loadDrops and loadAudit read them when a page
  // first needs them.
  // (2026-12-20, start requests) All asked at once: the helper still answers one at a time, but the page no longer
  // waits for each answer before asking for the next (16 files, some 0.8 s one after another at start).
  const want = d.files.filter(x => x.ok && !LAZY_FILES.has(x.key));
  const got = await Promise.all(want.map(f => api('/api/gamedata/file?build=' + encodeURIComponent(d.current.build) + '&key=' + encodeURIComponent(f.key))));
  want.forEach((f, i) => { files[f.key] = got[i]; });
  const w = await loadWiki();
  await namesReady;
  // (2026-12-20) The game data moved to another build while these were read (the catalogue is now asked for early, as
  // soon as the game data is known): this one is not kept; the page's own build's is loaded (or joined) instead.
  if (dataStatus && dataStatus.current && dataStatus.current.build !== d.current.build) return loadCatalogue();
  catalogue = PantheonGameData.buildCatalogue(files).concat(PantheonDrops.enemyRows(w.enemies));
  catalogue.sort((a, b) => a.name.localeCompare(b.name));
  const hadLazy = !!(lazyLoads.drops || lazyLoads.audit);
  dropIndex = null; auditIndex = null; communityDrops = null; dropsMissing = false;   // this build's are read when asked (loadDrops, loadAudit)
  catalogueById = new Map(catalogue.map(r => [r.id, r]));
  indexStatesMemo = null;
  // (s57) DE's naming, for things the catalogue does not name yet (PantheonNamer): learned when first needed.
  namerModel = null;
  gameFiles = files;
  catalogueBuild = d.current.build;
  // (s54) Which abilities the last game update worded differently, worked out quietly for the ability pages' warning.
  if (typeof updateAfterCatalogue === 'function') updateAfterCatalogue().catch(() => { /* the pages go without the warning */ });
  if (typeof deskDataChanged === 'function') deskDataChanged(false);
  // (bug hunt 4) A new game build while pages that need the drop tables are open: they are asked for again for those
  // pages (only show() asked, so an open Ganesha, Lachesis or Huginn went on without them until shown again).
  if (hadLazy) setTimeout(dataNeedsOpen, 0);
  return catalogue;
}

// (2026-12-19, page speed) DE's naming learned from the catalogue when first needed (a guessed name for a thing it
// does not name, the updates panel's list of those), not at every start: some 100 ms of the start's one long task.
function namerModelNow() {
  if (!namerModel && catalogue && typeof PantheonNamer !== 'undefined') namerModel = PantheonNamer.learn(catalogue);
  return namerModel;
}

// (2026-12-18, lazy data) Data read when a page first needs it, not at every start for every page: WFCD's drop
// tables (Drops, some 7 MB: dropIndex, communityDrops), DE's own (DeDrops, some 2 MB: auditIndex) and the account's
// history (some 0.5 MB: accountHistory). show() asks for what the page needs (DATA_NEEDS); when it comes, the open
// pages that need it are drawn again. Callers asking while it is read share that read; it is read again for a new
// game build or account.
const LAZY_FILES = new Set(['Drops', 'DeDrops']);
const DATA_NEEDS = {
  drops: ['ganesha', 'kairos', 'seshat', 'omoikane', 'mimir', 'huginn', 'lachesis', 'heimdall'],
  audit: ['lachesis', 'huginn'],
  // (bug hunt 4) Kairos (its Helminth tab: infusions from before the infusion log) and Seshat (the purchases checked
  // against the inventory) read the history too; opened first, they went without it.
  history: ['muninn', 'janus', 'heimdall', 'kairos', 'seshat']
};
const lazyLoads = {};
// (bug hunt 4) When a read last failed, by name: the pages say so instead of "none", and it is tried again when a page
// is opened, not sooner than half a minute after (a redraw opens the page again: no loop of failing reads).
const lazyFailed = {};
function lazyLoad(name, stamp, read) {
  const had = lazyLoads[name];
  if (had && had.stamp === stamp) return had.done;
  if (lazyFailed[name] && Date.now() - lazyFailed[name] < 30000) return Promise.reject(new Error('read a moment ago, and failed'));
  const now = { stamp, done: null, ok: false };
  now.done = read().then(v => { now.ok = true; delete lazyFailed[name]; if (lazyLoads[name] === now) lazyArrived(name); return v; },
    e => { if (lazyLoads[name] === now) { delete lazyLoads[name]; lazyFailed[name] = Date.now(); lazyArrived(name); } throw e; });
  lazyLoads[name] = now;
  return now.done;
}
// 'ready' once read (for that stamp, when given), 'failed' when the last read failed, else 'reading' (asked, or about
// to be by the page).
function lazyState(name, stamp) {
  const l = lazyLoads[name];
  return l && l.ok && (stamp === undefined || l.stamp === stamp) ? 'ready' : lazyFailed[name] ? 'failed' : 'reading';
}
function lazyArrived(name) {
  const pages = DATA_NEEDS[name] || [];
  if (name === 'drops' && typeof worldTabsDraw === 'function') worldTabsDraw();   // the Sortie's reward chances
  if (typeof deskActive === 'function' && deskActive()) { if (typeof deskRedrawPages === 'function') deskRedrawPages(pages); }
  else if (pages.indexOf(current) >= 0) show(current);
}
// What every open page needs: the page in front, or every window of the desktop.
function dataNeedsOpen() {
  const ids = typeof deskActive === 'function' && deskActive() && typeof desk !== 'undefined' ? desk.d.stack.slice() : [current];
  for (const id of ids) if (id) dataNeeds(id);
}
function dataNeeds(id) {
  const quiet = p => { if (p) p.catch(() => { /* the page goes without */ }); };
  if (DATA_NEEDS.drops.indexOf(id) >= 0) quiet(loadDrops());
  if (DATA_NEEDS.audit.indexOf(id) >= 0) quiet(loadAudit());
  if (DATA_NEEDS.history.indexOf(id) >= 0) quiet(loadAccountHistory());
}
// Whether this build's DE drop tables were downloaded (then auditIndex is read when asked).
function lazyDeDropsThere() { return !!(dataStatus && dataStatus.files && dataStatus.files.some(x => x.key === 'DeDrops' && x.ok)); }
// (2026-12-21) A read that never answers fails after LAZY_READ_MS, so a page that waits for it says it couldn't be
// read, with Try again, instead of waiting for good (a drop table is some 7 MB: a minute is far more than it takes).
const LAZY_READ_MS = 60000;
function lazyTimed(p, ms, what) {
  let t = null;
  return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(what + ' took longer than ' + Math.round(ms / 1000) + ' s')), ms); })]).finally(() => clearTimeout(t));
}
async function lazyGameFile(key) {
  if (!(await loadCatalogue())) return undefined;   // no game data yet: asked again when it comes
  const build = catalogueBuild, f = dataStatus && dataStatus.files ? dataStatus.files.find(x => x.key === key && x.ok) : null;
  // there: whether this build has the file downloaded (a read of a build without it gives null)
  return { build, there: !!f, read: () => (f ? lazyTimed(api('/api/gamedata/file?build=' + encodeURIComponent(build) + '&key=' + encodeURIComponent(key)), LAZY_READ_MS, 'Reading ' + key) : Promise.resolve(null)) };
}
async function loadDrops() {
  const g = await lazyGameFile('Drops');
  if (!g) return dropIndex;
  // (2026-12-22) Keyed on whether the file is there too: once "Update game data now" fetches it, it is read.
  return lazyLoad('drops', g.build + (g.there ? '' : '|none'), async () => {
    const drops = await g.read();
    // (2026-12-27) DE's own tables come first where they are downloaded (engine/drops.js): the community copy leaves out
    // Fornax' bounties and more. Only the index made from them is kept. Without them the copy alone does, as before.
    let deDrops = null;
    try { const d = await lazyGameFile('DeDrops'); deDrops = d && d.there && d.build === g.build ? await d.read() : null; } catch (e) { /* the copy alone */ }
    if (catalogueBuild !== g.build) return dropIndex;
    dropsMissing = !drops && !deDrops;
    dropIndex = PantheonDrops.buildDropIndex(drops, deDrops);
    communityDrops = drops;
    // (s57) Varzia's relics, when her stock has been read already (kairos.js does it again whenever it is read).
    if (typeof kairosVarziaRelics === 'function') PantheonDrops.markOnSale(dropIndex, kairosVarziaRelics(), { until: typeof kairosVarziaUntil === 'function' ? kairosVarziaUntil() : null });
    return dropIndex;
  });
}
async function loadAudit() {
  const g = await lazyGameFile('DeDrops');
  if (!g) return auditIndex;
  return lazyLoad('audit', g.build, async () => {
    const deDrops = await g.read();
    if (catalogueBuild === g.build) auditIndex = deDrops ? PantheonAudit.buildDeIndex(deDrops) : null;
    return auditIndex;
  });
}
let accountHistoryKey = null;   // the account whose history accountHistory holds
async function loadAccountHistory() {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (!meta || !accountLoadedFor) return accountHistory;
  // (bug hunt 4) Read again for a new reading of the account only: a record is written per reading (an import, the
  // profile). Keyed on accountLoadedFor, which moves at every mission's end with the game log read, the whole history
  // was read again after each mission and the pages that show it drawn twice.
  const stamp = historyStamp(meta);
  return lazyLoad('history', stamp, async () => {
    const history = (await api('/api/account/history?key=' + meta.key)).history || [];
    const now = currentAccountMeta();
    if (now && historyStamp(now) === stamp) { accountHistory = history; accountHistoryKey = meta.key; }
    return accountHistory;
  });
}
function historyStamp(meta) { return meta.key + '|' + meta.importedAt + '|' + (meta.profileAt || 0); }
function historyNow() { const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null; return meta ? historyStamp(meta) : ''; }

// Patch almanac: every export file compared between the previous and the current game build kept on this PC
// (PantheonGameData.diffFile), once per pair of builds. Returns { previous, current, files: [[key, diff]], numbers:
// Map(game id -> { name, fields }) of entries whose numbers changed }, or null when no previous build is kept.
let almanacCache = null;
async function loadAlmanac() {
  const d = dataStatus;
  if (!d || !d.current || !d.current.previousBuild) return null;
  const pair = d.current.previousBuild + '>' + d.current.build;
  if (almanacCache && almanacCache.pair === pair) return almanacCache;
  const files = [], numbers = new Map();
  for (const f of d.files.filter(x => x.ok)) {
    let before = null;
    try { before = await api('/api/gamedata/file?build=' + encodeURIComponent(d.current.previousBuild) + '&key=' + encodeURIComponent(f.key)); } catch (e) { continue; }
    const after = await api('/api/gamedata/file?build=' + encodeURIComponent(d.current.build) + '&key=' + encodeURIComponent(f.key));
    const diff = PantheonGameData.diffFile(before, after);
    files.push([f.key, diff]);
    for (const c of diff.changed) if (c.fields && c.fields.length && !numbers.has(c.id)) numbers.set(c.id, { name: c.name, fields: c.fields, file: f.key });
  }
  almanacCache = { pair, previous: d.current.previousBuild, current: d.current.build, files, numbers };
  return almanacCache;
}

// Huginn N-D: DE's drop tables compared. The current copy against the one a re-read replaced (DE edits the page
// between game builds), else against the previous build's copy. Returns the diff (PantheonAudit.diffDropTables)
// with `against` ('re-read' | 'build') and `previousBuild`, or null when there is nothing to compare with.
let dropDiffCache = null;
async function loadDropDiff() {
  const d = dataStatus;
  if (!d || !d.current || !d.deDrops || !d.deDrops.ok) return null;
  const src = d.deDrops.hasPrevious ? { build: d.current.build, key: 'DeDropsPrev', against: 're-read' }
    : d.current.previousBuild ? { build: d.current.previousBuild, key: 'DeDrops', against: 'build' } : null;
  if (!src) return null;
  const stamp = src.build + '/' + src.key + '>' + d.current.build + '|' + (d.deDrops.replacedAt || '') + '|' + (d.deDrops.lastUpdate || '');
  if (dropDiffCache && dropDiffCache.stamp === stamp) return dropDiffCache.diff;
  let before = null, after = null;
  try {
    before = await api('/api/gamedata/file?build=' + encodeURIComponent(src.build) + '&key=' + src.key);
    after = await api('/api/gamedata/file?build=' + encodeURIComponent(d.current.build) + '&key=DeDrops');
  } catch (e) { return null; }   // e.g. the previous build was kept from before Pantheon read DE's page
  const diff = Object.assign(PantheonAudit.diffDropTables(before, after), { against: src.against, previousBuild: src.against === 'build' ? src.build : null });
  dropDiffCache = { stamp, diff };
  return diff;
}
// Muninn's Focus tab to Hephaestus's Operator and Amp tab (the trees and the plan): asked for as the tab to open, and
// drawn again when the page was already drawn (show() keeps a drawn Hephaestus as it is).
function muninnFocusToForge() {
  if (typeof forgeOpenTab === 'undefined') return;
  forgeOpenTab = 'operator';
  show('hephaestus');
  if (forgeOpenTab && current === 'hephaestus' && typeof redrawForge === 'function') redrawForge();
}
// What this account farms, for the drop-table changes: goal items (Kairos' kairosWanted: what Ganesha's goals hold
// and still need), items gained on recorded missions (Lachesis), and the nodes played.
function dropInterest() {
  const items = [], nodes = [];
  let wanted = [];
  try { wanted = typeof kairosWanted === 'function' ? kairosWanted() : []; } catch (e) { wanted = []; }
  for (const w of wanted) if (w && w.name) items.push({ name: w.name, why: { kind: 'goal', text: w.goal ? 'a goal of yours' : 'a goal needs it' } });
  const gained = new Map(), played = new Map();
  for (const m of correctedMissions(accountMissions || [])) {
    if (m.confidence === 'full') for (const [k, pair] of Object.entries(m.changes || {})) {
      if (PantheonPlay.delta(pair) <= 0 || !/^(MiscItems|Recipes|RawUpgrades|Consumables)\|/.test(k)) continue;
      const n = auditNameOf(k);
      if (n && n.name) gained.set(n.name, (gained.get(n.name) || 0) + 1);
    }
    const node = auditNodeOf(m);
    if (node) { const k = node.planet + '/' + node.name; if (!played.has(k)) played.set(k, Object.assign({ count: 0 }, node)); played.get(k).count++; }
  }
  for (const [name, n] of gained) items.push({ name, why: { kind: 'farmed', text: 'gained on ' + n + ' recorded mission' + PantheonFormat.s(n) } });
  for (const p of played.values()) nodes.push({ name: p.name, planet: p.planet, why: { kind: 'node', text: 'from ' + p.name + ' (' + p.planet + '), played ' + p.count + ' time' + PantheonFormat.s(p.count) } });
  return { items, nodes };
}
// The drop-table changes that touch this account, as cards (Huginn's For you and Mímir).
function renderDropMine(diff, interest, limit) {
  const mine = PantheonAudit.dropChangesFor(diff, interest);
  if (!mine.length) return [el('p', {}, 'None of the changed drops is in a goal of yours, something you gained on recorded missions, or a node you play.')];
  const out = mine.slice(0, limit || 50).map(r => el('div', { class: 'card' }, el('h3', {}, r.name, el('span', { class: 'dim' }, ' · ' + r.reasons.map(x => x.text).join('; '))),
    el('ul', {}, ...r.changes.slice(0, 12).map(c => el('li', { class: c.kind === 'removed' ? 'bad' : '' }, PantheonAudit.dropChangeText(c)))),
    r.changes.length > 12 ? el('p', { class: 'dim' }, '…and ' + (r.changes.length - 12) + ' more places.') : ''));
  if (mine.length > (limit || 50)) out.push(el('p', { class: 'dim' }, '…and ' + (mine.length - (limit || 50)) + ' more items.'));
  return out;
}
// Mímir: every change, those for you first.
function renderDropDiff(diff, interest) {
  const parts = [el('p', {}, dropDiffSource(diff) + ': ' + diff.changes.length + ' changed row' + PantheonFormat.s(diff.changes.length) +
    (diff.tablesAdded.length ? ', ' + diff.tablesAdded.length + ' new table' + PantheonFormat.s(diff.tablesAdded.length) : '') +
    (diff.tablesRemoved.length ? ', ' + diff.tablesRemoved.length + ' table' + PantheonFormat.s(diff.tablesRemoved.length) + ' gone' : '') + '.')];
  if (!diff.changes.length) return parts;
  parts.push(el('h3', {}, 'For you'), ...renderDropMine(diff, interest, 30));
  const bySection = new Map();
  for (const c of diff.changes) { if (!bySection.has(c.section)) bySection.set(c.section, []); bySection.get(c.section).push(c); }
  parts.push(el('h3', {}, 'All changes'));
  for (const [section, list] of [...bySection.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const n = k => list.filter(c => c.kind === k).length;
    parts.push(el('details', { class: 'diff' }, el('summary', {}, (PantheonAudit.SECTION_LABEL[section] || section) + ': ' + n('added') + ' new, ' + n('removed') + ' removed, ' + n('changed') + ' changed'),
      el('ul', {}, ...list.slice(0, 200).map(c => el('li', {}, el('strong', {}, c.name), ' · ' + PantheonAudit.dropChangeText(c))),
        ...(list.length > 200 ? [el('li', { class: 'dim' }, '…and ' + (list.length - 200) + ' more')] : []))));
  }
  return parts;
}
// What the comparison stands on, as words.
function dropDiffSource(diff) {
  return 'DE\'s drop tables of ' + (diff.after || 'unknown date') + ' against ' + (diff.against === 're-read' ? 'the copy read before them' : 'the previous game build\'s copy') + ' (of ' + (diff.before || 'unknown date') + ')';
}

// ---------- Account (Hermes import, Muninn arsenal, Norns history) ----------
let accountsStatus = null;   // /api/accounts
let account = null;          // PantheonAccount.buildAccount result for the current account
let accountInventoryNow = null;   // the same with what was bought or traded since laid over it (provisional: PantheonAccount.withItems); for owned counts, never shared
let accountSince = { notes: new Map(), unmatched: [] };   // what that changed, by item id
let accountInventory = null; // the account's inventory as the helper keeps it (Ebisu's standing rules read it); in memory only
let accountLoadedFor = null; // "<key>|<importedAt>|<catalogueBuild>"
let accountHistory = [];
let accountFeedingLog = [];  // /api/account/file feedings.json: imports where a Helminth secretion changed (s57)
let accountInfusionLog = []; // /api/account/file infusions.json: the helper's log of Helminth infusions (s32)
let accountBaseline = null;   // /api/account/baseline: each value chosen across sources, with provenance
let accountRecord = null;   // (data convergence, step 3) /api/account/record: one value per fact, with its source, age and how sure it is
let accountEeApplied = null;   // (s59, plan 43) what the EE.log readings since the copy changed in the account (PantheonAccount.withEeLog)
let accountPlay = null;       // /api/eelog: EE.log setting, status and play sessions for the current account
let accountPlayAsked = false; // (polish pass 3) whether /api/eelog has been asked once (accountPlay null before: not known yet)
let accountPlayKey = null;    // (bug hunt 6) the account those sessions are for ('' for all), for their places
let accountMissions = [];     // /api/missions: the mission ledger (P1), newest first
let accountStays = [];        // (2026-12-26) its records that are no mission (PantheonPlay.apart): [{ mission, why }]
let killGames = {};          // (2026-12-25) /api/account/kill-check: missions' kills as the game counted them { missionId: { kills, exact, own } }
let relicReadsKept = [];      // (2026-12-18) /api/relic-reads: the relic reward screens the helper read by itself, newest first
let lachesisView = { period: 'all', steelPath: '', squad: '', type: '', enemiesOf: '', listed: 100 };   // listed: how many missions the list shows
// Plan 22 rule 2: Lachesis back to every mission (no filter picked).
function lachesisClear() { lachesisView = { period: 'all', steelPath: '', squad: '', type: '', listed: 100 }; if (current === 'lachesis') show('lachesis'); }
if (typeof clearPlace === 'function') clearPlace({
  id: 'lachesis', page: 'lachesis', label: 'Lachesis: the filters on your missions',
  picked: () => lachesisView.period !== 'all' || !!lachesisView.steelPath || !!lachesisView.squad || !!lachesisView.type,
  clear: lachesisClear,
  pick: async () => { lachesisView.period = '30'; lachesisView.squad = 'solo'; show('lachesis'); }
});
// (Plan 56) Lachesis's context card for the assistant (app/js/engine/page-context.js): the filters; the missions shown
// and the last one are remembered as drawn (renderLachesis).
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('lachesis', () => ({ title: 'Lachesis (your missions)', tab: typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('lachesis') : '',
  filters: [{ what: 'When', value: { all: '', 1: 'today', 7: 'last 7 days', 30: 'last 30 days' }[lachesisView.period] }, { what: 'Mode', value: lachesisView.steelPath === 'yes' ? 'Steel Path' : lachesisView.steelPath === 'no' ? 'normal' : '' },
    { what: 'Squad', value: lachesisView.squad }, { what: 'Mission type', value: lachesisView.type && typeof missionTypeLabel === 'function' ? missionTypeLabel(lachesisView.type) || lachesisView.type : lachesisView.type }] }));
let muninnView = { tab: 'Warframes', filter: '', look: 'grid' };   // look: the arsenal as pictures ('grid') or as a table ('list')

// (2026-12-19, polish pass 3) Whether the account is still being read: the helper has not answered yet, or an account
// is on file that is not in the page yet and has no problem. A page opened while Pantheon starts said "No account
// loaded" (and Lachesis "tracking is off") for that moment. Hephaestus's own test (forgeAccountPending) is this one.
function accountPending() {
  if (accountsStatus === null) return true;
  const meta = currentAccountMeta();
  return !!meta && !account && !accountProblem && !accountProfileOnly();
}
// (2026-12-27) Whether the account chosen is only DE's public profile (Mastery Rank, lifetime stats, what is equipped):
// there is no inventory to read, so the pages say that instead of "Reading your account..." for good.
function accountProfileOnly() { const m = currentAccountMeta(); return !!m && m.source === 'de-profile'; }
// (2026-12-27, a new player's first start) What a page says while there is no account, with the button that leads to
// loading one: the line named a page ("Muninn") the sidebar calls Inventory, and left the player to find it.
function noAccountLine(words, without) {
  if (accountPending()) return accountReadingLine();
  const half = accountProfileOnly();
  return el('div', { class: 'no-account', role: 'status', 'data-no-account': '1' },
    el('p', {}, half ? 'Only your public profile is loaded, so Pantheon doesn\'t know what you own.' : words, without ? ' ' + without : null),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => show('muninn') }, half ? 'Load your inventory' : 'Load your account'));
}
function accountReadingLine() { return el('p', { role: 'status', 'data-account-reading': '1' }, 'Reading your account\u2026'); }
function currentAccountMeta() {
  const s = accountsStatus;
  if (!s || !s.current) return null;
  return (s.accounts || []).find(a => a.key === s.current) || null;
}

let accountsSignature = '';
let accountProblem = '';   // why the account on file could not be read into the page ('' when it could)
// The mission ledger is asked for again only when the log reading says something changed (its setting, a new read),
// when the account changes, or once a minute (s48 audit: it was fetched whole every 10 seconds).
let accountMissionsFor = null, accountMissionsAt = 0;
async function loadAccounts() { accountsForce = true; return refreshAccounts(); }
// "Read AlecaFrame now" (Muninn), also the search's "Refresh the account" action.
async function accountReadNow() { await api('/api/account/refresh', { method: 'POST' }).catch(() => {}); setTimeout(refreshAccounts, 2500); }   // (plan 52) load again now, whatever changed
// (2026-12-20, start requests) One reading of the accounts at a time: one asked while one runs waits for it and then
// runs once (any number of asks in the meantime share that one run), so it reads what changed after the running one
// read it. At start, refreshData no longer starts a second, overlapping run (it repeated /api/accounts and
// /api/relic-reads): a run that has not yet looked at the game data's state will see the new one (accountsReadData).
// loadAccounts' "read it all again" is a flag the next run takes, so a run already under way cannot undo it.
let accountsRun = null, accountsAgain = null, accountsForce = false, accountsReadData = false;
function refreshAccounts() {
  if (!accountsRun) {
    accountsReadData = false;
    accountsRun = refreshAccountsNow().finally(() => { accountsRun = null; });
    return accountsRun;
  }
  if (!accountsAgain) accountsAgain = accountsRun.catch(() => { }).then(() => { accountsAgain = null; return refreshAccounts(); });
  return accountsAgain;
}
// (2026-12-27) What a failed read leaves: what is on the page for this account stays (one missed answer emptied the
// missions, or took the whole account away), and it is asked for again: the lists at the next look, ten seconds later,
// the account itself after a wait that grows to ten minutes. A read of it that failed once was never tried again.
let accountListsKey = '';   // the account the missions, tallies and relic reads on the page are for
const accountRetry = { at: 0, wait: 0, key: '', logs: false };   // key: the account on the page; logs: only its Helminth logs are missing
function accountReadFailed() {
  accountRetry.wait = Math.min(600000, accountRetry.wait * 2 || 10000);
  accountRetry.at = Date.now() + accountRetry.wait;
}
async function refreshAccountsNow() {
  if (accountsForce) { accountsForce = false; accountsSignature = ''; }
  // (Not answered now: what was answered before still stands, and so does the page.)
  try { accountsStatus = await api('/api/accounts'); } catch (e) { if (accountsStatus) return; accountsStatus = null; }
  const metaNow = currentAccountMeta();
  // (2026-12-19, data convergence step 2e) What the page keeps in this browser for one account follows the account
  // chosen: the pages holding it are told (PantheonAccountStorage.onSwitch) before anything is drawn again. Not when
  // the helper could not be asked (the account is not known then, not changed).
  if (accountsStatus && typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.use(metaNow ? metaNow.key : '');
  // (2026-12-20, start requests) The catalogue does not wait for the account's other answers (the baseline took 0.6 s
  // before it, at start): asked now, it loads while they come; awaited below as before.
  if (metaNow && dataStatus && dataStatus.current) loadCatalogue().catch(() => { /* asked again below, and its error kept there */ });
  const keyNow = metaNow ? metaNow.key : '';
  try { accountPlay = await apiKept('/api/eelog' + (metaNow ? '?key=' + metaNow.key : '')); } catch (e) { if (accountPlayKey !== keyNow) accountPlay = null; }
  accountPlayAsked = true;
  accountPlayKey = keyNow;
  const missionsFor = metaNow ? metaNow.key + '|' + (accountPlay ? accountPlay.setting + ':' + (accountPlay.reading ? 1 : 0) + ':' + (accountPlay.sessions || []).map(x => x.readAt).join(',') : 'none') : null;
  if (!metaNow || accountListsKey !== keyNow) { killGames = {}; missionTallies = []; accountMissions = []; accountStays = []; accountMissionsFor = null; accountListsKey = keyNow; }
  if (!metaNow) { /* no account: nothing to ask for */ }
  else if (missionsFor !== accountMissionsFor || Date.now() - accountMissionsAt > 60000) {
    try { const read = PantheonPlay.apart((await apiKept('/api/missions?key=' + metaNow.key)).missions); accountMissions = PantheonPlay.tidy(read.missions); accountStays = read.stays; accountMissionsFor = missionsFor; accountMissionsAt = Date.now(); } catch (e) { accountMissionsFor = null; }
    try { relicReadsKept = (await api('/api/relic-reads')).reads || []; } catch (e) { accountMissionsFor = null; }
    try { killGames = PantheonPlay.keptKills({ missions: accountMissions, stays: accountStays }, (await api('/api/account/kill-check?key=' + metaNow.key)).games); } catch (e) { accountMissionsFor = null; }
    try { missionTallies = (await apiKept('/api/account/mission-tallies?key=' + metaNow.key)).rows || []; } catch (e) { accountMissionsFor = null; }   // (2026-12-25) for the summary card (mission-card.js)
  }
  const playSig = (accountPlay ? accountPlay.setting + ':' + (accountPlay.reading ? 1 : 0) + ':' + (accountPlay.sessions || []).map(x => x.readAt).join(',') : '') +
    ':' + accountMissions.length + ':' + (accountMissions[0] ? accountMissions[0].id + '/' + accountMissions[0].endedAt : '') +
    ':' + missionTallies.length + '/' + (missionTallies.length ? missionTallies[missionTallies.length - 1].endedAt : '') + ':' + Object.keys(killGames).length;
  accountsReadData = true;   // (from here this run goes by dataStatus as it is now: a newer one needs another run)
  const signature = JSON.stringify(accountsStatus) + '|' + playSig + '|' + accountLoadedFor + '|' + (dataStatus && dataStatus.current ? dataStatus.current.build : '');
  const again = accountRetry.at > 0 && Date.now() >= accountRetry.at;   // a read of this account that failed is due again
  if (signature === accountsSignature && !again) return; // nothing changed: don't redraw (keeps open sections and scroll)
  if (again) accountRetry.at = 0;   // set anew if it fails again
  accountsSignature = signature;
  const meta = currentAccountMeta();
  if (meta) { try { accountBaseline = await apiKept('/api/account/baseline?key=' + meta.key); } catch (e) { accountBaseline = null; } baselineAgainReset(meta.key); }   // (2026-12-23) a new ask: the tries start again
  else { accountBaseline = null; }
  if (accountProfileOnly()) { account = null; accountInventory = null; accountInventoryNow = null; accountRecord = null; accountLoadedFor = null; accountProblem = ''; }
  else if (meta && dataStatus && dataStatus.current) {
    // (s59, plan 43) What EE.log saw since the copy (the baseline's eelogSince) is laid over it: rebuilt when it grows.
    const ee = accountBaseline && accountBaseline.eelogSince ? accountBaseline.eelogSince : null;
    // (2026-12-25) What was bought or traded since: each purchase with the count its price was settled with, if it was.
    const bought = ee && Array.isArray(ee.purchases) && ee.purchases.length ? pricedPurchases(ee.purchases).rows : [], traded = (ee && ee.trades) || [];
    const since = bought.map(r => r.at + ':' + r.count + ':' + ((r.match && r.match.state) || '')).join(',') + ';' + traded.map(t => t.at).join(',');
    const stamp = since + '|' + meta.key + '|' + meta.importedAt + '|' + dataStatus.current.build + '|' + (ee ? ee.lastAt + ':' + ee.missions : '') + '|' + (meta.profileAt || 0) + '|' + userSettings.deCheck + userSettings.deFill;
    if (stamp !== accountLoadedFor || (again && accountRetry.logs)) {
      try {
        const cat = await loadCatalogue();
        const inv = await api('/api/account/file?key=' + meta.key + '&name=inventory.json');
        // (Data convergence, step 3) The account record: every value chosen by one rule set over the copy, DE's profile
        // and what EE.log saw since (the helper's, replayed from the account's event log), laid over the copy. Until the
        // log is first made, or while it is behind this copy, the copy is laid as before: DE's newer or missing values
        // (Plan 52, unless switched off), then EE.log's readings since the copy (s59, plan 43).
        let rec = null;
        // (2026-12-26) What is new is first added to that log, beside the helper's other work: asked again every 0.4 s until
        // it is, and after 20 s the record is taken as the log stands.
        try {
          let rr = null; const upto = Date.now() + 20000;
          for (;;) {
            const late = Date.now() > upto;
            rr = await api('/api/account/record?key=' + meta.key + (late ? '&asis=1' : ''));
            if (late || !rr || !rr.syncing) break;
            await new Promise(done => setTimeout(done, 400));
          }
          rec = rr && rr.record ? rr.record : null;
        } catch (e) { rec = null; }
        const byId0 = typeof catalogueById !== 'undefined' && catalogueById ? catalogueById : null;
        const byRec = rec ? PantheonAccount.fromRecord(inv, rec, { copyAt: Number(meta.sourceTime) || 0, knownItem: byId0 ? id => byId0.has(id) : null }) : null;
        accountRecord = byRec && byRec.record ? rec : null;
        let checked, applied;
        const gains = PantheonAccount.gainsSince(bought, traded, { idOf: sinceItemId, known: id => !!catalogueById && catalogueById.has(id) });
        const now = i => { const w = PantheonAccount.withItems(i, gains.items); accountSince = { notes: w.notes, unmatched: gains.unmatched }; return w.inv; };
        if (accountRecord) {
          // (the DE check still runs, for its report; the values laid are the record's)
          if (typeof deCheckRun === 'function') await deCheckRun(meta, inv, { fill: false, filled: byRec.laid.filled });
          checked = byRec.inv;
          applied = { descent: byRec.laid.descent, sorties: byRec.laid.sorties, periodic: byRec.laid.periodic };
          account = PantheonAccount.buildAccount(accountInventoryNow = now(byRec.inv), cat, { guess: guessedName, eelog: { xp: byRec.laid.xp } });
        } else {
          checked = typeof deCheckRun === 'function' ? await deCheckRun(meta, inv) : inv;
          const laid = PantheonAccount.withEeLog(checked, ee);
          applied = laid.applied;
          account = PantheonAccount.buildAccount(accountInventoryNow = now(laid.inv), cat, { guess: guessedName, eelog: ee });
        }
        accountEeApplied = ee ? Object.assign({ since: ee.since, missions: ee.missions, xpItems: account.arsenal.filter(a => a.xpFromLog > 0).length, purchases: Array.isArray(ee.purchases) ? ee.purchases : [] }, applied) : null;
        accountInventory = checked;   // (bug hunt 3, BH3-031) with DE's values filled in, as the account is built from
        accountProblem = '';
        // (2026-12-18, lazy data) The history is read when a page needs it (loadAccountHistory); another account's goes.
        if (accountHistoryKey !== meta.key) { accountHistory = []; accountHistoryKey = null; }
        // The helper's infusion log (session s32): every import with a Helminth infusion, kept whole; (s57) and its
        // feeding log: every import where a secretion changed (game-helminth.js deduces the feeds). (2026-12-20) Both
        // asked at once; either may not be there yet (an account with no Helminth change since: a 404, read as none).
        // (2026-12-27) Any other failure is not "none": the log on the page stays, if it is this account's.
        let unread = false;
        const same = accountRetry.key === meta.key;
        const logOf = (name, had) => api('/api/account/file?key=' + meta.key + '&name=' + name).then(v => (Array.isArray(v) ? v : []), e => { if (/\b404\b/.test(String(e && e.message))) return []; unread = true; return same ? had : []; });
        [accountInfusionLog, accountFeedingLog] = await Promise.all([logOf('infusions.json', accountInfusionLog), logOf('feedings.json', accountFeedingLog)]);
        accountRetry.key = meta.key; accountRetry.logs = unread;
        if (unread) accountReadFailed(); else { accountRetry.at = 0; accountRetry.wait = 0; }
        accountLoadedFor = stamp;
        accountsSignature = JSON.stringify(accountsStatus) + '|' + playSig + '|' + accountLoadedFor + '|' + dataStatus.current.build;
      } catch (e) {
        // (An older copy of this account is better than none; another account's never stays.)
        accountReadFailed(); accountRetry.logs = false;
        if (!account || accountRetry.key !== meta.key) { account = null; accountInventory = null; accountInventoryNow = null; accountProblem = String((e && e.message) || e); }
      }
    }
  } else if (!meta) { account = null; accountInventory = null; accountInventoryNow = null; accountRecord = null; accountLoadedFor = null; accountProblem = ''; }
  // The header's tabs count what is left to do: drawn again when the account or the mission history has changed.
  if (typeof worldTabsDraw === 'function') worldTabsDraw();
  if (typeof boosterDraw === 'function') boosterDraw();   // (s57) the account's own boosters and blessings
  // (Bug hunt 2, BH2-001) On the desktop: every open window drawn before the account, and the account's own pages.
  if (typeof deskActive === 'function' && deskActive()) deskDataChanged(true);
  else if (current === 'home' || current === 'muninn' || current === 'janus' || current === 'ebisu' || current === 'kairos') show(current);   // (2026-12-19) Kairos's tabs show account data too
}

// (Bug hunt 2, BH2-008) A file that is not JSON is said so plainly, before it is sent; a problem the helper words as
// a program error is said plainly too, with its own words kept for a hover.
function importProblemText(problem) {
  const p = String(problem || '');
  if (!p) return 'Not imported: unknown reason.';
  return /Exception|DeserializeObject|JSON primitive|at line \d|\bat \w+\.\w+\(/i.test(p) ? 'Not imported: Pantheon couldn\'t read that file as an inventory.' : 'Not imported: ' + p;
}
async function importInventoryFile(file, statusNode) {
  statusNode.textContent = 'Importing ' + file.name + '…';
  statusNode.title = '';
  try {
    const text = await file.text();
    let parsed = true;
    try { JSON.parse(text); } catch (e) { parsed = false; }
    if (!parsed) { statusNode.textContent = 'Not imported: that file is not an inventory (it is not JSON).'; return; }
    // (2026-12-23, the account import race) Busy (AlecaFrame's import was being saved at that moment): nothing was
    // written; sent again a few times, two seconds apart, and only then told.
    let result = null;
    for (let tries = 1; ; tries++) {
      const answer = await fetch('/api/account/import', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: text });
      result = await answer.json();
      if (!(result && result.busy) || tries >= 5) break;
      statusNode.textContent = 'Importing ' + file.name + '… (another import is being saved; trying again)';
      await new Promise(done => setTimeout(done, 2000));
    }
    const problem = result.problem || result.error || '';
    statusNode.textContent = result.ok ? 'Imported.' : importProblemText(problem);
    if (!result.ok && problem && statusNode.textContent.indexOf(problem) < 0) statusNode.title = 'Details: ' + problem;
  } catch (e) { statusNode.textContent = importProblemText(e.message); statusNode.title = 'Details: ' + e.message; }
  refreshAccounts();
}

function accountBar() {
  const s = accountsStatus || { accounts: [], alecaframe: {} };
  const meta = currentAccountMeta();
  const status = el('p', { class: 'dim' });
  const aleca = s.alecaframe || {};
  const job = s.job;
  let line = aleca.setting === 'off' ? 'Reading AlecaFrame is off.' : (aleca.found ? 'Pantheon reads AlecaFrame\'s inventory file whenever it changes.' : 'AlecaFrame\'s inventory file isn\'t on this PC yet. Start AlecaFrame and the game once, or choose the file in Settings, Data and sites.');
  if (job && job.state === 'running') line += ' Reading now…';
  const last = aleca.lastResult || (job && job.result);
  if (last && last.ok === false) { line += ' The last read didn\'t work.'; status.title = 'Details: ' + last.problem; }
  // (An account on file that the page could not read: said here, with the reason on hover.)
  // (2026-12-11) The game's log saw a screen where the inventory changes (building, buying, selling, refining, ranking
  // up mods) after AlecaFrame's last save: the counts here may be behind until it saves again.
  const touched = s.inventoryScreen, savedAt = meta ? Number(meta.sourceTime) || Number(meta.importedAt) || 0 : 0;
  if (meta && touched && touched.at && savedAt && Number(touched.at) > savedAt + 5000) line += ' You were in the ' + touched.name + ' at ' + formatLocal(Number(touched.at)) + ', after AlecaFrame last saved your inventory (' + formatLocal(savedAt) + '): counts may be out of date until it saves again.';
  if (meta && !account && accountProblem) { line += ' Pantheon couldn\'t read this account\'s inventory; reading it again from AlecaFrame or loading a fresh file should fix it.'; status.title = 'Details: ' + accountProblem; }
  status.textContent = line;

  const fileInput = el('input', { type: 'file', accept: '.json,application/json', class: 'field', 'aria-label': 'Inventory file to load (JSON)' });
  const fileStatus = el('span', { class: 'dim' });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) importInventoryFile(fileInput.files[0], fileStatus); });

  const controls = el('div', { class: 'row-actions' },
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: accountReadNow }, 'Read AlecaFrame now'),
    el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => saveSettings({ alecaframe: aleca.setting === 'off' ? 'on' : 'off' }).then(refreshAccounts) }, aleca.setting === 'off' ? 'Turn AlecaFrame reading on' : 'Turn AlecaFrame reading off'));

  // DE public profile (S4): by account id, refreshed at most once an hour per account.
  const idInput = el('input', { type: 'text', class: 'field', placeholder: '24-character account id', 'aria-label': 'Warframe account id', maxlength: '24', spellcheck: 'false', autocomplete: 'off' });
  const platformSelect = el('select', { class: 'field', 'aria-label': 'Platform' },
    ...[['pc', 'PC'], ['playstation', 'PlayStation'], ['xbox', 'Xbox'], ['switch', 'Switch'], ['ios', 'iPhone / iPad'], ['android', 'Android']].map(([v, t]) => el('option', { value: v }, t)));
  const profileStatus = el('span', { class: 'dim' });
  // Plain pages (s38): what happened in a sentence; the helper's own reason goes on a hover.
  function profileMessage(result) {
    profileStatus.title = (!result.ok || result.cached) && (result.problem || result.error) ? 'Details: ' + (result.problem || result.error) : '';
    if (!result.ok) return 'Couldn\'t read the profile.' + (result.nextAllowedAt ? ' You can try again after ' + formatLocal(result.nextAllowedAt) + '.' : ' Try again later.');
    if (result.cached) return (result.problem ? result.problem + '. ' : '') + 'Showing the profile from ' + fmtAge(result.fetchedAt) + '. You can look up again after ' + formatLocal(result.nextAllowedAt) + '.';
    return 'Public profile read: Mastery Rank ' + (result.masteryRank ?? '?') + '. You can look up again after ' + formatLocal(result.nextAllowedAt) + '.';
  }
  async function askProfile(body) {
    profileStatus.textContent = 'Asking Digital Extremes…';
    try {
      const answer = await fetch('/api/account/profile', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await answer.json();
      profileStatus.textContent = profileMessage(result);
      if (result.ok) refreshAccounts();
    } catch (e) { profileStatus.textContent = 'Couldn\'t read the profile. Try again later.'; profileStatus.title = 'Details: ' + e.message; }
  }
  function lookUpProfile() {
    const id = idInput.value.trim().toLowerCase();
    if (!/^[0-9a-f]{24}$/.test(id)) { profileStatus.textContent = 'An account id is 24 characters, digits 0-9 and letters a-f.'; return; }
    askProfile({ accountId: id, platform: platformSelect.value });
  }
  idInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); lookUpProfile(); } });
  const lookupBtn = el('button', { class: 'btn btn-secondary', type: 'button', onclick: lookUpProfile }, 'Look up');

  // Optional: fill the id by logging in through a throwaway browser that only loads warframe.com.
  const connectRow = el('div', { class: 'row-actions' });
  const connectStatus = el('span', { class: 'dim' });
  function resetConnectRow() { connectRow.replaceChildren(connectBtn, connectStatus); }
  async function connectPost(path) { return (await (await fetch(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN } })).json()); }
  const connectBtn = el('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
    connectStatus.textContent = 'Opening a private browser window…';
    let r; try { r = await connectPost('/api/connect/start'); } catch (e) { connectStatus.textContent = 'Couldn\'t open a browser window. Try again.'; connectStatus.title = 'Details: ' + e.message; return; }
    if (!r.ok) { connectStatus.textContent = r.problem || 'Couldn\'t open a browser window.'; return; }
    const doneBtn = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
      connectStatus.textContent = 'Reading your account id…';
      let f; try { f = await connectPost('/api/connect/finish'); } catch (e) { connectStatus.textContent = 'Couldn\'t read your account id. Try again.'; connectStatus.title = 'Details: ' + e.message; resetConnectRow(); return; }
      if (f.ok) { idInput.value = f.accountId; connectStatus.textContent = 'Signed in.'; lookUpProfile(); }   // (2026-12-27) looked up at once, on the platform picked above
      else { connectStatus.textContent = f.problem || 'No account id found.'; }
      resetConnectRow();
    } }, 'I’ve signed in, read my profile');
    const cancelBtn = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => { try { await connectPost('/api/connect/cancel'); } catch (e) { } connectStatus.textContent = 'Cancelled.'; resetConnectRow(); } }, 'Cancel');
    connectRow.replaceChildren(doneBtn, cancelBtn, connectStatus);
    connectStatus.textContent = 'A window opened on warframe.com. Sign in there (' + (r.browser || 'your browser') + '), then come back and press the button here. Pantheon never sees your password.';
  } }, 'Sign in to Warframe');
  resetConnectRow();
  const howTo = el('details', { class: 'diff' }, el('summary', {}, 'Find your account id by hand'),
    el('p', { class: 'dim' }, 'Sign in at warframe.com in your browser, press F12, open Application (Storage in Firefox) → Cookies → https://www.warframe.com, and look at the cookie named user-info: your account id is the 24-character code of digits and letters a-f inside it. Pantheon never reads your browser for you; you copy it once and Pantheon keeps it with the account.'),
    el('p', { class: 'dim' }, 'Digital Extremes limits these lookups. Pantheon asks at most once an hour per account, spaces lookups out, and waits 6 hours if Digital Extremes refuses one.'));
  const linked = accountBaseline && (accountBaseline.sources || []).some(x => x.source === 'de-profile');
  const profileRow = el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Read your public profile from Digital Extremes (no AlecaFrame needed, once an hour at most):'), idInput, platformSelect, lookupBtn);
  if (linked && meta) profileRow.append(el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => askProfile({ key: meta.key }) }, 'Refresh public profile'));
  profileRow.append(profileStatus);

  // The game's log, EE.log (S3): opt-in, read-only. Shown as "mission tracking" (plain pages, s38): the file's name
  // only in the hover.
  const play = accountPlay || {};
  const eeOn = play.setting === 'on';
  let eeLine = eeOn ? (play.found ? 'Mission tracking is on: Pantheon reads the game\'s log to record your missions. It never changes the game.' : 'Mission tracking is on, but the game\'s log isn\'t on this PC yet. Start the game once, or choose the log in Settings, Data and sites.')
                    : 'Mission tracking is off. Turn it on to record your missions, play time and trades.';
  if (eeOn && play.reading) eeLine += ' Reading now…';
  const lastSession = (play.sessions || [])[0];
  if (eeOn && lastSession) eeLine += ' Last session: ' + formatLocal(lastSession.startedAt) + ', ' + playMissionCount(lastSession) + PantheonFormat.word(playMissionCount(lastSession), ' mission', ' missions') + ', ' + (lastSession.trades || []).length + PantheonFormat.word((lastSession.trades || []).length, ' trade.', ' trades.');
  const eeFailed = eeOn && play.lastResult && play.lastResult.ok === false;
  if (eeFailed) eeLine += ' The last read didn\'t work.';
  const eeRow = el('div', { class: 'row-actions' }, el('span', { class: 'dim', 'aria-description': 'The game\'s log is EE.log, read only.', title: eeFailed ? 'Details: ' + play.lastResult.problem : null }, eeLine),
    el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => saveSettings({ eelog: eeOn ? 'off' : 'on' }).then(refreshAccounts) }, eeOn ? 'Turn mission tracking off' : 'Turn mission tracking on'));
  if (eeOn) eeRow.append(el('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => { await api('/api/eelog/read', { method: 'POST' }).catch(() => {}); setTimeout(refreshAccounts, 2500); } }, 'Read the log now'));

  const other = plainDetails('muninn.other', 'Other ways to load your account',
    el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Import an inventory file (JSON):'), fileInput, fileStatus),
    profileRow, connectRow, howTo);
  const parts = [status, controls, eeRow, other];
  if (!meta) return accountWays({ aleca, status, controls, eeRow, fileInput, fileStatus, idInput, platformSelect, lookupBtn, profileStatus, connectRow, howTo }, (s.accounts || []).length > 0);
  if ((s.accounts || []).length > 1) {
    parts.unshift(accountPick());
  }
  if (meta) {
    const rename = el('button', { class: 'btn btn-quiet', type: 'button', onclick: async () => {
      const name = prompt('Name for this account', meta.name);
      if (!name) return;
      await fetch('/api/account/rename', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ key: meta.key, name }) });
      refreshAccounts();
    } }, 'Rename');
    // (after 0.1.92) a stand-in entry (the account's own files could not be read): said so, with no source or time
    if (meta.source === 'unreadable') parts.unshift(el('p', {}, el('strong', {}, meta.name), el('span', { class: 'warn' }, ' · this account\u2019s files could not be read just now; Pantheon reads them again at its next start or import'), ' ', rename));
    else parts.unshift(el('p', {}, el('strong', {}, meta.name), el('span', { 'aria-description': formatLocal(meta.importedAt) }, ' · read from ' + (meta.source === 'aleca' ? 'AlecaFrame' : meta.source === 'de-profile' ? 'your public profile' : 'a JSON file') + ' ' + fmtAge(meta.importedAt)), ' ', rename));
  }
  return el('section', { class: 'card' }, ...parts);
}

// (2026-12-27, a new player's first start) With no account yet: the ways to load one side by side, each with what it
// shows and what it needs, in plain words. Before, the first thing here was a button for a program the player may never
// have heard of, and the way without it was folded under it. n: the controls accountBar made. kept: accounts are on file
// but none is chosen, so the list to choose from comes first.
function accountWays(n, kept) {
  const way = (title, shows, ...kids) => el('section', { class: 'figure account-way' }, el('h3', {}, title), el('p', { class: 'dim' }, shows), ...kids);
  const chooseNote = el('span', { class: 'dim', role: 'status' }, '');
  const choose = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    chooseNote.textContent = 'Choose the file in the window that opened.';
    await loadGameFiles('/api/gamefiles/choose', { kind: 'aleca' });
    while (gameLogFiles && gameLogFiles.picking) await new Promise(done => setTimeout(done, 1000));
    const note = gameLogFiles && gameLogFiles.note && gameLogFiles.note.kind === 'aleca' ? gameLogFiles.note : null;
    chooseNote.textContent = note ? note.text : '';
    if (!note || note.ok !== false) accountReadNow();
  } }, 'Choose its file');
  const off = n.aleca.setting === 'off';
  const aleca = off || n.aleca.found ? [n.status, n.controls]
    : [el('ol', {}, el('li', {}, 'Install AlecaFrame from ', el('a', { href: 'https://alecaframe.com', target: '_blank', rel: 'noopener noreferrer' }, 'alecaframe.com'), ', if you don\'t have it.'),
        el('li', {}, 'Start it and Warframe once.')),
      el('p', {}, 'Pantheon then finds its file by itself.'),
      el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: () => { chooseNote.textContent = 'Looking\u2026'; accountReadNow().then(() => setTimeout(() => { chooseNote.textContent = 'Not there yet.'; }, 4000)); } }, 'Look for it now'), choose, chooseNote)];
  return el('section', { class: 'card account-ways' }, el('h2', {}, kept ? 'Choose or load your account' : 'Load your account'),
    kept ? accountPick() : null,
    el('p', {}, 'With your account, Pantheon marks what you own and counts what you still need. Pick one way. You can also go on without it: builds, World and Look up all work.'),
    el('div', { class: 'account-ways-row' },
      way('With AlecaFrame', 'Shows everything you own, and keeps itself up to date. AlecaFrame is a separate companion app that saves your inventory on this PC; Pantheon only reads that file.', ...aleca),
      way('With your Warframe sign-in', 'Shows your Mastery Rank, lifetime stats and what you have equipped, not everything you own. Needs no other app.',
        el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'You play on'), n.platformSelect), n.connectRow, n.profileStatus,
        plainDetails('muninn.byid', 'Use my account id instead', el('div', { class: 'row-actions' }, n.idInput, n.lookupBtn), n.howTo)),
      way('With an inventory file', 'For a JSON file of your inventory that you saved from another tool.', n.fileInput, n.fileStatus)),
    n.eeRow);
}
// The accounts on file, to choose one from; with none chosen the list starts on a line that is no account.
function accountPick() {
  const s = accountsStatus || { accounts: [] };
  const select = el('select', { class: 'field', 'aria-label': 'Account' });
  if (!currentAccountMeta()) select.append(el('option', { value: '' }, 'Choose an account'));
  for (const a of s.accounts || []) select.append(el('option', Object.assign({ value: a.key }, a.key === s.current ? { selected: 'selected' } : {}), a.name));
  select.addEventListener('change', () => { if (select.value) saveSettings({ account: select.value }).then(refreshAccounts); });
  return el('div', { class: 'row-actions' }, el('span', {}, 'Account:'), select);
}

// ---------- Source provenance (Auto merge) ----------
const SOURCE_LABEL = { aleca: 'AlecaFrame', json: 'a JSON file', unreadable: 'files that could not be read', 'de-profile': 'public profile', screen: 'screen reading', eelog: 'the game\'s log', manual: 'entered by hand' };
function sourceLabel(s) { return SOURCE_LABEL[s] || s; }
function fmtAge(at) {
  if (!at) return '';
  const m = Math.round((Date.now() - at) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' h ago';
  return Math.round(h / 24) + ' d ago';
}
function provNote(field, fieldName) {
  if (!field) return '';
  const conflict = fieldName && accountBaseline && (accountBaseline.conflicts || []).some(c => c.field === fieldName);
  return 'from ' + sourceLabel(field.source) + (field.at ? ' · ' + fmtAge(field.at) : '') + (conflict ? ' · sources differ' : '');
}
// (2026-12-19, data convergence step 1d) The Mastery Rank as shown, with where it comes from, from ONE reading: the
// figure is the account in hand (its copy, with DE's newer values laid over it when that setting is on), and the note
// names that same reading. The merge's choice is quoted only when it is the same number; when it is not, the note says
// which copy the figure is from and what the other source says. Returns { value, note }.
function masteryRankShown() {
  const s = account && account.summary, b = accountBaseline && accountBaseline.masteryRank, meta = currentAccountMeta();
  const value = s && s.mr != null ? s.mr : b ? b.value : null;
  if (value == null) return { value: null, note: '' };
  // (data convergence, step 3) The account record's own word on it when the account was built from the record.
  const rn = recordNote('cur:PlayerLevel', value);
  if (rn) return { value, note: rn };
  if (b && Number(b.value) === Number(value)) return { value, note: provNote(b, 'masteryRank') };
  const at = meta ? Number(meta.sourceTime) || Number(meta.importedAt) || 0 : 0;
  const own = meta ? 'from ' + sourceLabel(meta.source) + (at ? ' · ' + fmtAge(at) : '') : '';
  return { value, note: own + (b ? (own ? ' · ' : '') + sourceLabel(b.source) + ' says ' + b.value : '') };
}
// (data convergence, step 3) Where one fact of the account record came from and how old it is ("from DE's profile,
// 3 hours ago"), when the account was built from the record and the figure shown is the record's; '' otherwise.
function recordNote(name, shown) {
  if (!accountRecord || typeof PantheonAccount === 'undefined' || typeof PantheonAccount.recordSource !== 'function') return '';
  const f = accountRecord.fields && accountRecord.fields[name];
  if (!f || (shown != null && Number(f.value) !== Number(shown))) return '';
  const said = PantheonAccount.recordSource(accountRecord, name, Date.now());
  return said ? 'from ' + said.text : '';
}
function sourcesLine() {
  // (data convergence, step 3) Built from the account record: its copy, DE's reading and the game's log, each with its age.
  const rc = accountRecord;
  if (rc) {
    const parts = [];
    if (rc.copy && rc.copy.source && Number(rc.copy.at) > 0) parts.push(sourceLabel(rc.copy.source) + ' (' + fmtAge(Number(rc.copy.at)) + ')');
    if (rc.de && Number(rc.de.at) > 0) parts.push(sourceLabel('de-profile') + ' (' + fmtAge(Number(rc.de.at)) + (rc.de.fill === false ? ', not filled in' : '') + ')');
    if (rc.eelog && Number(rc.eelog.lastAt) > 0) parts.push(sourceLabel('eelog') + ' (' + fmtAge(Number(rc.eelog.lastAt)) + ')');
    if (parts.length) return el('p', { class: 'dim' }, 'Read from: ' + parts.join(' · '));
  }
  const b = accountBaseline;
  if (!b || !b.sources || !b.sources.length) return null;
  return el('p', { class: 'dim' }, 'Read from: ' + b.sources.map(s => sourceLabel(s.source) + (s.at ? ' (' + fmtAge(s.at) + ')' : '')).join(' · '));
}
function leafName(t) { return String(t).split('/').pop(); }
// (s59) Purchases the game logged, priced from Ebisu's shop table (read once, when first needed; the page that asked
// is drawn again when it is in). The game's name for an item, or null when Pantheon only has its id.
function purchaseShops() {
  if (typeof ebisuShops === 'undefined' || typeof ebisuWantShops !== 'function') return null;
  const asked = ebisuWantShops();
  if (asked) asked.then(() => { if (current === 'muninn' || current === 'seshat') show(current); });
  return ebisuShops || null;
}
function purchaseName(id) { const n = typeof kairosItemName === 'function' ? kairosItemName(id) : null; return n && String(n).indexOf('/') < 0 ? n : null; }
// (2026-12-12) The game's own vendor prices (app/data/game/vendor-prices.json, from warframe-public-export-plus), read
// once when first needed; the page that asked is drawn again when they are in. null until then: the shop table prices.
let purchaseGameData = null, purchaseGameAsked = false;
function purchaseGame() {
  if (!purchaseGameAsked) {
    purchaseGameAsked = true;
    fetch('/data/game/vendor-prices.json').then(r => r.ok ? r.json() : null).then(d => { purchaseGameData = d; if (d && (current === 'muninn' || current === 'seshat')) show(current); }).catch(() => {});
  }
  return purchaseGameData;
}
// (2026-12-25) What the shops' panels showed as something was bought (/api/vendors/prices?bought=1, "Read vendor prices
// from the screen"): asked for once, and again while the newest purchase is under two minutes old when it was asked (a
// panel's price is kept some seconds after the purchase), 20 s apart at most; the page that asked is drawn again when
// something new came.
let purchaseFixes = [];   // what the player said was paid (the same answer's corrections)
let purchasePanels = null, purchasePanelsAt = 0, purchasePanelsBusy = false;
function purchaseRead(list) {
  const newest = (list || []).reduce((m, p) => Math.max(m, Number(p && p.at) || 0), 0), now = Date.now();
  if (!purchasePanelsBusy && (!purchasePanelsAt || (newest + 120000 > purchasePanelsAt && now - purchasePanelsAt > 20000))) {
    purchasePanelsAt = now; purchasePanelsBusy = true;
    api('/api/vendors/prices?bought=1').then(d => {
      const was = JSON.stringify([purchasePanels || [], purchaseFixes]); purchasePanels = (d && d.rows) || []; purchaseFixes = (d && d.corrections) || [];
      if (JSON.stringify([purchasePanels, purchaseFixes]) !== was && (current === 'muninn' || current === 'seshat')) show(current);
    }).catch(() => {}).then(() => { purchasePanelsBusy = false; });
  }
  return purchasePanels || [];
}
// Each purchase with its spending from every source, or marked not matched (PantheonPurchases.assign): the price lists,
// the shop's panel as it was read, and (2026-12-12) AlecaFrame's copies before and after it (the account history).
function pricedPurchases(list) {
  return PantheonPurchases.assign(PantheonPurchases.priceAll(list, purchaseShops(), purchaseName, purchaseGame()), { vendorRows: purchaseRead(list), corrections: purchaseFixes, nameOf: purchaseName, table: purchaseShops(),
    history: typeof accountHistory !== 'undefined' ? accountHistory : [], missions: typeof accountMissions !== 'undefined' ? accountMissions : [] });
}
function purchaseInventory(r) { return PantheonPurchases.inventoryText(r, purchaseName, purchaseShops()); }
// A priced purchase in words: "2 x Syndicate Relic Pack, 40,000 Red Veil standing" (or "price not known").
function purchaseText(r) {
  const p = PantheonPurchases.priceText(r), why = PantheonPurchases.matchText(r), low = t => t.charAt(0).toLowerCase() + t.slice(1), open = r.match && r.match.state === 'unmatched';
  return (r.count > 1 ? r.count + ' x ' : '') + r.name + (r.gift ? ' as a gift' : '') + (r.seller ? ' from ' + r.seller : '') + (p ? ', ' + p : open ? ', ' + low(why) + (r.extra ? ' (' + low(r.extra) + ')' : '') : r.extra ? ', ' + low(r.extra) : ', price not known')
    + (r.outcome === 'done' ? '' : ' (not seen to finish)') + (!open && why ? '. ' + why : '') + (purchaseInventory(r) ? '. ' + purchaseInventory(r) : '');
}
// (2026-12-25) An item's id by the name a trade's lines give it (blueprints and parts by their whole name); null when none.
let sinceNames = null;
function sinceItemId(name) {
  if (!sinceNames || sinceNames.cat !== catalogue) {
    const by = new Map();
    for (const r of catalogue || []) {
      const k = r && r.id && /^\/Lotus\/(?!StoreItems\/)/.test(r.id) ? PantheonCodex.nameKey(String(r.name || '').replace(/<[^>]+>\s*/g, '')) : '';
      if (k) by.set(k, by.has(k) && by.get(k) !== r.id ? null : r.id);   // (a name two things share names neither)
    }
    sinceNames = { cat: catalogue, by };
  }
  return sinceNames.by.get(PantheonCodex.nameKey(name)) || null;
}
// What the log changed of an owned count since AlecaFrame's copy, in words ('' for nothing).
function sinceTip(id) { return PantheonAccount.sinceText(accountSince.notes.get(id)); }
// A count for a table's cell, marked when it is provisional.
function sinceCell(id, text) { const tip = sinceTip(id); return tip ? el('td', { title: tip }, text, el('span', { class: 'dim' }, ' \u00b7 from the game\'s log')) : el('td', {}, text); }
// (s59, plan 43) The tooltip of a rank that includes affinity the game logged since AlecaFrame's copy.
function logTip(a) { return a && a.xpFromLog > 0 ? 'Includes ' + a.xpFromLog.toLocaleString(PantheonFormat.locale()) + " affinity the game logged since AlecaFrame's copy (an estimate until its next copy)" : null; }
// (2026-12-23, the mastered count not known) When the helper could not work out the mastered count (masteredCountNote),
// only the baseline is asked for again, on a timer: after about 6 s, then after the helper's own longer waits
// (masteredCountRetryMs: 5 s, 30 s, 2 min after failures one after another), at most BASELINE_AGAIN_MS.length times.
// A timer that comes while the panel is not shown (another page, another account) asks nothing; the panel drawn again
// sets it again, with the tries already made. The panel's sentence says when the next ask is, or that Pantheon
// stopped asking. A new reading of the accounts (an import, a log reading) asks for the baseline anyway and starts again.
const BASELINE_AGAIN_MS = [6000, 30000, 120000];
let baselineAgain = { key: '', tries: 0, timer: 0, at: 0, node: null };
function baselineAgainReset(key) {
  if (baselineAgain.timer) clearTimeout(baselineAgain.timer);
  baselineAgain = { key: key || '', tries: 0, timer: 0, at: 0, node: null };
}
// The sentence for the panel, and the timer set when one is due. ('' when the count is known.)
function baselineAgainPlan() {
  const b = accountBaseline, meta = currentAccountMeta();
  if (!b || !b.masteredCountNote || !meta) return '';
  if (baselineAgain.key !== meta.key) baselineAgainReset(meta.key);
  const a = baselineAgain;
  if (!a.timer && a.tries < BASELINE_AGAIN_MS.length) {
    const wait = Math.max(BASELINE_AGAIN_MS[a.tries], (Number(b.masteredCountRetryMs) || 0) + 1000);
    a.at = Date.now() + wait;
    a.timer = setTimeout(baselineAgainNow, wait);
  }
  if (a.timer) {
    const s = Math.max(1, Math.round((a.at - Date.now()) / 1000)), sr = s < 10 ? s : Math.round(s / 5) * 5;   // ("about 30 seconds", not 31)
    return 'Pantheon asks again in about ' + (s < 90 ? PantheonFormat.plural(sr, 'second') : PantheonFormat.plural(Math.round(s / 60), 'minute')) + '.';
  }
  return 'Pantheon stopped asking after ' + PantheonFormat.plural(a.tries, 'try', 'tries') + '; it asks again with the next import or reading of the game\'s log, or when Pantheon starts again.';
}
async function baselineAgainNow() {
  const a = baselineAgain;
  a.timer = 0;
  const meta = currentAccountMeta();
  if (!meta || meta.key !== a.key || !a.node || !a.node.isConnected) return;   // the panel is not shown: nothing asked
  a.tries++;
  let b = null;
  try { b = await apiKept('/api/account/baseline?key=' + meta.key); } catch (e) { b = null; }
  if (baselineAgain !== a) return;   // a reading of the accounts asked since, and started again
  if (b) accountBaseline = b;
  if (accountBaseline && !accountBaseline.masteredCountNote) baselineAgainReset(meta.key);
  if (typeof deskActive === 'function' && deskActive()) deskDataChanged(true);
  else if (current === 'muninn') show(current);
}
function baselinePanel() {
  const b = accountBaseline;
  const card = (t, v, n) => el('section', { class: 'card' }, el('h2', {}, t), el('div', { class: 'value' }, v), el('div', { class: 'note' }, n || ''));
  const cards = [];
  if (b.masteryRank) cards.push(card('Mastery Rank', String(b.masteryRank.value ?? '?'), provNote(b.masteryRank, 'masteryRank')));
  // (2026-12-19, step 1b) The helper counts mastered by Lugh's rule now (helper/Pantheon.Mastery.psm1), not every thing levelled.
  // (2026-12-23) A source whose count could not be worked out is left out and named (masteredCountNote), never shown as 0.
  // (2026-12-23) With the sentence of when it is asked again (baselineAgainPlan); the card is the timer's mark that the panel is shown.
  const again = b.masteredCountNote ? b.masteredCountNote + ' ' + baselineAgainPlan() : '';
  let mastered = null;
  if (b.masteredCount) mastered = card('Things mastered', Number(b.masteredCount.value).toLocaleString(PantheonFormat.locale()), provNote(b.masteredCount, 'masteredCount') + (again ? ' · ' + again : ''));
  else if (again) mastered = card('Things mastered', 'Not known yet', again);
  if (mastered) { cards.push(mastered); if (again) baselineAgain.node = mastered; }
  if (b.lifetimeStats && b.lifetimeStats.value) {
    const st = b.lifetimeStats.value;
    const bits = [];
    if (st.MissionsCompleted != null) bits.push(Number(st.MissionsCompleted).toLocaleString(PantheonFormat.locale()) + ' missions');
    if (st.TimePlayedSec != null) bits.push(Math.round(st.TimePlayedSec / 3600).toLocaleString(PantheonFormat.locale()) + ' h played');
    if (st.MeleeKills != null) bits.push(Number(st.MeleeKills).toLocaleString(PantheonFormat.locale()) + ' melee kills');
    if (bits.length) cards.push(card('Lifetime', bits[0], (bits.slice(1).join(' · ') + ' · ' + provNote(b.lifetimeStats)).replace(/^ · /, '')));
  }
  const parts = [];
  if (cards.length) parts.push(el('div', { class: 'cards section' }, ...cards));
  if (b.equippedLoadout && b.equippedLoadout.value) {
    const lo = b.equippedLoadout.value;
    const rows = [];
    for (const [slot, label] of [['suits', 'Warframe'], ['primary', 'Primary'], ['secondary', 'Secondary'], ['melee', 'Melee']]) {
      const arr = lo[slot];
      if (arr && arr.length) rows.push(el('tr', {}, el('td', {}, label), el('td', {}, arr.map(leafName).join(', '))));
    }
    if (rows.length) parts.push(el('section', { class: 'section' }, el('h2', {}, 'Equipped (public)'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, ...rows)), el('p', { class: 'dim' }, provNote(b.equippedLoadout))));
  }
  // (s59, plan 43) What the game's log added since the copy was taken.
  const ee = accountEeApplied;
  if (ee) {
    const when = new Date(ee.since).toLocaleString(PantheonFormat.locale(), { dateStyle: 'medium', timeStyle: 'short' });
    const bits = [];
    for (const d of ee.descent) bits.push('The Descendia (' + (d.category === 'DM_COH_HARD' ? 'Steel Path' : 'normal') + '): Infernum ' + d.floor + ' claimed');
    if (ee.sorties) bits.push(ee.sorties + ' Sortie or Archon Hunt mission' + PantheonFormat.s(ee.sorties) + ' done');
    if (ee.periodic) bits.push(ee.periodic + ' Steel Path incursion, Maroo, Clem or alert mission' + PantheonFormat.s(ee.periodic) + ' done');
    if (ee.xpItems) bits.push('affinity for ' + ee.xpItems + ' item' + PantheonFormat.s(ee.xpItems) + ' (an estimate: a Forma since then is not in the log)');
    // (2026-12-25) Purchases and trades: what they changed in the owned counts, then each purchase.
    for (const [id, n] of accountSince.notes) bits.push('Owned count changed: ' + (purchaseName(id) || leafName(id)) + ' ' + (n.change < 0 ? '\u2212' : '+') + Math.abs(n.change).toLocaleString(PantheonFormat.locale()) + (n.atLeast ? ' or more' : '') + ' (' + n.how.join(', ') + ')');
    if (accountSince.unmatched.length) bits.push('Not counted, because Pantheon doesn\'t know the item by that name: ' + accountSince.unmatched.join(', '));
    for (const r of pricedPurchases(ee.purchases || []).rows) bits.push('Bought: ' + purchaseText(r));
    parts.push(el('section', { class: 'section' }, el('h2', {}, 'From the game\'s log since the copy'),
      el('p', { class: 'dim' }, ee.missions || (ee.purchases && ee.purchases.length) || accountSince.notes.size || accountSince.unmatched.length ? ee.missions + ' activit' + PantheonFormat.word(ee.missions, 'y', 'ies') + ' logged since AlecaFrame\'s copy of ' + when + '. Laid over the copy until AlecaFrame writes a newer one:' : 'Nothing logged since AlecaFrame\'s copy of ' + when + '.'),
      bits.length ? el('ul', {}, ...bits.map(t => el('li', {}, t))) : null));
  }
  return parts;
}

// The Invigoration offers in the inventory carry the week they were rolled for; after a weekly reset they are last
// week's until the game rolls new ones (when the Helminth's Invigorations are opened) and the inventory is read again.
function invigorationNote(helminth) {
  const v = PantheonAccount.invigorationState(helminth, Date.now()), list = v.offers.join(', ');
  if (v.state === 'none') return 'Invigoration offers: none';
  if (v.state === 'old') return 'This week\'s Invigorations aren\'t loaded yet. Open them at the Helminth, then pass a loading screen. ' + (v.weeksOld === 1 ? 'Last week\'s' : 'Older') + ' offers: ' + list;
  return 'Invigoration offers' + (v.state === 'current' ? ' this week' : '') + ': ' + list;
}

// The Helminth (session s32): secretions in percent of the tank, the Warframes invigorated now (from the account)
// and the infusions found between imports with what they cost.
function helminthPanel(h) {
  const now = Date.now(), pct = v => (Math.round(v * 10) / 10).toLocaleString(PantheonFormat.locale()) + '%';
  const secretions = (h && h.secretions) || [];
  const active = account.arsenal.filter(a => a.group === 'Warframes' && a.invigoration && PantheonAccount.invigorationActive(a.invigoration, now));
  // The infusion log (kept whole) and, before it began, the import history.
  const logStart = accountInfusionLog.length ? Math.min(...accountInfusionLog.map(e => Number(e.sourceTime) || Number(e.at) || Infinity)) : Infinity;
  const all = PantheonAccount.infusions(accountInfusionLog.concat(accountHistory.filter(r => (Number(r.sourceTime) || Number(r.at) || 0) < logStart)), account.arsenal);
  const costs = PantheonAccount.infusionCosts(all);
  const done = all.slice(0, 10);
  const costText = c => Object.entries(c).sort((a, b) => b[1] - a[1]).map(([s, v]) => pct(v) + ' ' + s).join(', ');
  const frameCost = f => { const k = costs.lookup(f.name, f.week); return k ? ' [' + costText(k.cost) + (k.how === 'seen' ? '' : ', ' + k.how) + ']' : ''; };
  const out = [el('h2', {}, 'Helminth')];
  // (Redesign, s57) The secretions as bars of how full each tank is; the invigorated Warframes as cards with their
  // picture, buffs and the days left as a bar of the week.
  const sortedSec = secretions.slice().sort((a, b) => a.name.localeCompare(b.name));
  if (secretions.length && typeof PantheonCharts !== 'undefined') out.push(el('h3', {}, 'Secretions'), PantheonCharts.bars(sortedSec.map(x => ({ label: x.name, value: x.percent, text: pct(x.percent) })), { label: 'Secretions, percent of the tank', max: 100 }));
  else if (secretions.length) out.push(el('p', {}, el('strong', {}, 'Secretions: '), sortedSec.map(x => x.name + ' ' + pct(x.percent)).join(' · ')));
  out.push(el('h3', {}, 'Invigorated now'));
  if (active.length) out.push(el('div', { class: 'cov-cards' }, ...active.map(a => {
    const days = a.invigoration.expiresAt ? (a.invigoration.expiresAt - now) / 86400000 : null;
    return el('section', { class: 'figure cov-card' },
      el('div', { class: 'cov-build' }, typeof itemPicture === 'function' ? itemPicture(a.picture || a.type, 's', '') : null, el('span', {}, a.name)),
      el('div', { class: 'world-chips' }, ...[a.invigoration.offensive, a.invigoration.utility].filter(Boolean).map(x => el('span', { class: 'world-task' }, x.name))),
      days != null ? el('div', { class: 'cov-meter', role: 'img', 'aria-label': days.toFixed(1) + ' of 7 days left' }, el('i', { style: 'width:' + Math.max(0, Math.min(100, days / 7 * 100)).toFixed(1) + '%' })) : null,
      days != null ? el('div', { class: 'figure-note' }, days.toFixed(1) + ' days left') : null);
  })));
  else out.push(el('p', { class: 'dim' }, 'None (a new one shows after your next login).'));
  if (done.length) {
    out.push(el('p', {}, el('strong', {}, 'Recent infusions:')),
      el('ul', {}, ...done.map(d => el('li', {}, formatLocal(d.at) + ': ' + (d.override ? (d.count > 1 ? d.count + ' infusions, the last by Override: ' : 'Override: ') : d.count > 1 ? d.count + ' infusions: ' : '') + (d.frames.length ? d.frames.map(f => f.name + ([f.offensive, f.utility].some(Boolean) ? ' (' + [f.offensive, f.utility].filter(Boolean).map(x => x.name).join(', ') + ')' : '') + (d.count > 1 ? frameCost(f) : '')).join(', ') : (d.count === 1 && !d.override ? 'an infusion' : 'a Warframe') + ' (which one isn\'t known yet)')
        + (d.cost.length ? ' · cost' + (d.count > 1 ? ' together' : '') + ' ' + d.cost.map(c => pct(c.percent) + ' ' + c.name + ' (' + pct(c.before) + ' → ' + pct(c.after) + ')').join(', ') : '')))));
  } else out.push(el('p', { class: 'dim' }, 'No infusions seen yet. Your next one shows here, with what it cost.'));
  // What each Warframe's infusion has cost, per game week (its offer): seen alone, or inferred from a shared import.
  const frames = Object.entries(costs.byFrame).sort((a, b) => a[0].localeCompare(b[0]));
  const how = [el('p', { class: 'dim' }, 'Infusions are found by comparing one inventory read with the next: the secretions that went down and the Warframe that was invigorated. An invigoration only shows after the game next syncs your inventory, at login.')];
  if (frames.length) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Warframe'), el('th', {}, 'Week of'), el('th', {}, 'Cost'), el('th', {}, 'How sure')));
    for (const [name, f] of frames) {
      for (const w of f.weeks) t.append(el('tr', {}, el('td', {}, name), el('td', {}, new Date(1391990400000 + w.week * 604800000).toLocaleDateString(PantheonFormat.locale(), { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })), el('td', {}, costText(w.cost)),
        el('td', { class: 'dim' }, (w.how === 'seen' ? 'Seen' : 'Estimate') + (f.stable === true ? ' · same every week' : f.stable === false ? ' · changes weekly' : ''))));
    }
    out.push(el('p', {}, el('strong', {}, 'Infusion costs per Warframe:')), el('div', { class: 'table-wrap' }, t));
    how.push(el('p', { class: 'dim' }, 'The wiki says each infusion takes two secretions of 20–90%, re-rolled each time a Warframe is offered, so a cost counts for its week. "Seen" means the infusion was alone between two inventory reads. "Estimate" means several infusions fell between the same two reads: once a Warframe shows the same cost in two or more weeks, Pantheon uses that cost to work out the others.'));
  }
  if (costs.conflicts.length) how.push(el('p', { class: 'dim' }, 'Inventory reads that did not add up (not learned from): ' + costs.conflicts.map(c => formatLocal(c.at) + ' ' + c.frames.join(', ') + ' (' + c.reason + ')').join('; ') + '.'));
  out.push(plainDetails('muninn.helminth', 'How we worked it out', ...how));
  return el('section', { class: 'section' }, ...out);
}

function renderMuninn() {
  const parts = [el('h1', {}, 'Muninn'), el('p', { class: 'lead' }, 'Your account: everything you own. Nothing is sent anywhere.'), accountBar()];
  if (!dataStatus || !dataStatus.current) { parts.push(gameDataWaiting()); return parts; }
  if (!account) {
    const b = accountBaseline;
    if (currentAccountMeta() && b && (b.masteryRank || b.equippedLoadout || b.lifetimeStats)) {
      parts.push(el('p', { class: 'dim' }, 'This is your public profile: Mastery Rank, lifetime stats and what\'s equipped. For everything you own, Pantheon needs AlecaFrame or an inventory file.'));
      const sl = sourcesLine(); if (sl) parts.push(sl);
      parts.push(...baselinePanel());
      return parts;
    }
    if (currentAccountMeta()) parts.push(el('p', { class: 'dim' }, 'Loading your account…'));   // (with none, the card above says how to load one)
    return parts;
  }
  const s = account.summary;
  // (s54, the owner's pick of 2026-11-30) Each tab is a whole view of the account; before, the tabs changed only
  // the Arsenal list and everything else sat on every one of them. What each tab holds is gathered here.
  const tab = { overview: [], arsenal: [], mods: [], resources: [], focus: [], standing: [] };
  const card = (t, v, n) => el('section', { class: 'card' }, el('h2', {}, t), el('div', { class: 'value' }, v), el('div', { class: 'note' }, n || ''));
  // (Bug hunt 2026-12-17, BH-002) Mastered as Lugh counts it, from the game data: every masterable thing at its top
  // rank, owned or not. Before, this was every thing that had ever gained XP.
  const masteredCount = typeof catalogue !== 'undefined' && catalogue && typeof PantheonProgress !== 'undefined' ? PantheonProgress.mastery(catalogue, account).mastered : null;
  const mrShown = masteryRankShown();
  const mrNote = (masteredCount != null ? masteredCount.toLocaleString(PantheonFormat.locale()) + ' things mastered · ' : '') + s.questsDone + ' quests done' + (mrShown.note ? ' · Mastery Rank ' + mrShown.note : '');
  // Platinum moved by trades after the snapshot (EE.log) wins over the snapshot's own number.
  const bp = accountBaseline && accountBaseline.platinum;
  // (data convergence, step 3) Built from the account record, the account's platinum has the trades in already.
  const platNow = !accountRecord && bp && bp.source === 'eelog' ? Number(bp.value) : s.platinum;
  const platNote = accountRecord ? recordNote('cur:PremiumCredits') : bp && bp.source === 'eelog' ? 'after ' + accountBaseline.tradesSinceSnapshot + ' trade' + PantheonFormat.s(accountBaseline.tradesSinceSnapshot) + ' since the last inventory read' : '';
  const fresh = accountBaseline && accountBaseline.freshness;
  if (fresh && fresh.stale) tab.overview.push(el('p', { class: 'dim', 'aria-description': 'The game pulled your inventory from Digital Extremes at ' + formatLocal(fresh.gameRefreshedAt) + ', after AlecaFrame\'s last read (' + formatLocal(fresh.inventoryAt) + '). AlecaFrame writes its file again at login or a loading screen.' }, 'Counts may be a little behind. They update at your next loading screen.'));
  // (Redesign, s57) The overview as pictures: Mastery Rank large with how much of the arsenal is mastered as a ring,
  // the currencies as figures, the Helminth's Override as a ring, the Focus schools as bars, and each arsenal group
  // as a bar of mastered against not yet mastered. The words of the old cards stay as notes.
  const C1 = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
  const ownedAll = account.arsenal.length, masteredAll = account.arsenal.filter(a => a.mastered).length;
  const inv = s.helminth.invigorationsApplied;
  const fig = (name, value, note) => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, name), el('div', { class: 'figure-value' }, value), note ? el('div', { class: 'figure-note' }, note) : null);
  tab.overview.push(el('div', { class: 'hero section' },
    el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Mastery'),
      el('div', { class: 'ebisu-left' }, C1 && ownedAll ? C1.scoreRing(masteredAll, ownedAll, { size: 84, text: Math.round(masteredAll / ownedAll * 100) + '%', label: 'of what you own is mastered', colour: 'var(--ok)' }) : null,
        el('div', {}, el('div', { class: 'hero-num' }, el('b', {}, String(mrShown.value ?? '?')), el('span', {}, 'Mastery Rank')),
          el('div', { class: 'hero-sub' }, masteredAll.toLocaleString(PantheonFormat.locale()) + ' of the ' + ownedAll.toLocaleString(PantheonFormat.locale()) + ' things you own are mastered'),
          el('div', { class: 'hero-sub dim' }, mrNote)))),
    el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Helminth'),
      el('div', { class: 'ebisu-left' }, C1 && inv != null ? C1.scoreRing(Math.min(10, inv), 10, { size: 72, text: inv >= 10 ? '✓' : inv + '/10', label: 'Invigorations towards Override', colour: inv >= 10 ? 'var(--ok)' : 'var(--accent)' }) : null,
        el('div', {}, el('div', { class: 'hero-num' }, el('b', {}, String(s.helminth.subsumed.length)), el('span', {}, 'Warframes subsumed')),
          el('div', { class: 'hero-sub' }, inv == null ? '' : inv >= 10 ? 'Override available' : 'Override after ' + (10 - inv) + ' more Invigoration' + PantheonFormat.s(10 - inv)),
          el('div', { class: 'hero-sub dim' }, invigorationNote(s.helminth)))))));
  tab.overview.push(el('div', { class: 'figures section' },
    fig('Credits', s.credits.toLocaleString(PantheonFormat.locale())), fig('Endo', s.endo.toLocaleString(PantheonFormat.locale())), fig('Platinum', platNow.toLocaleString(PantheonFormat.locale()), platNote),
    fig('Focus school', s.focus.active || 'none')));
  const pair = el('div', { class: 'pair' });   // two short lists side by side
  if (C1 && s.focus.points.length) pair.append(el('section', { class: 'section' }, el('h2', {}, 'Focus'),
    C1.bars(s.focus.points.map(p => ({ label: p.school + (p.school === s.focus.active ? ' (active)' : ''), value: p.points, text: p.points.toLocaleString(PantheonFormat.locale()) + ' points' })), { label: 'Focus points by school' })));
  // (s58, plan 39 B) Free slots per kind, from the inventory's slot bins; a full kind is marked, since a goal that
  // ends in one needs a slot first (Ganesha's path says so too).
  if (Array.isArray(s.slots) && s.slots.length) pair.append(el('section', { class: 'section' }, el('h2', {}, 'Slots'),
    el('ul', { class: 'plain' }, ...s.slots.map(b => el('li', {}, el('b', {}, b.label + ': '),
      (b.held != null ? b.held.toLocaleString(PantheonFormat.locale()) + ' held, ' : '') + (b.free > 0 ? b.free.toLocaleString(PantheonFormat.locale()) + ' free' : 'full, no slot free' + (b.price ? ' (the market sells ' + (b.price.slots === 1 ? 'one' : b.price.slots) + ' for ' + b.price.platinum + ' platinum)' : '')) + (b.bought ? ' (' + b.bought.toLocaleString(PantheonFormat.locale()) + ' bought or given)' : '')))),
    el('p', { class: 'dim' }, 'As of the last inventory read. A goal that ends in a kind that is full needs a slot first.')));
  if (pair.childNodes.length) tab.overview.push(pair);
  const groupRows = [...new Set(account.arsenal.map(a => a.group))].map(g => { const inG = account.arsenal.filter(a => a.group === g); return { label: g, parts: [{ label: 'Mastered', value: inG.filter(a => a.mastered).length }, { label: 'Not yet mastered', value: inG.filter(a => !a.mastered).length }] }; });
  if (C1 && groupRows.length) tab.overview.push(el('section', { class: 'section' }, el('h2', {}, 'What you own'), C1.stackedBars(groupRows, { label: 'What you own, by kind, mastered and not' }),
    el('p', { class: 'dim' }, 'Every piece of gear you own, by kind. The Arsenal tab shows each one.')));
  // (Data convergence, step 6) You: who, what you own, how you play, the last weeks, what is left (muninn-you.js).
  const you = typeof muninnYouPanel === 'function' ? muninnYouPanel() : null; if (you) tab.overview.push(you);
  const sl = sourcesLine(); if (sl) tab.overview.push(sl);
  // (2026-12-18, the owner: Nightwave, Dark Refractory, Archimedea and Helminth "are worldstate related") The Helminth
  // screen, its panel and the invigorations are Kairos's Helminth tab now (kairosHelminthTab, app/js/kairos.js); Focus,
  // the account's own progress, stays here on a tab of its own.
  // (bug hunt 4, Muninn's Focus tab) With no Focus yet the tab said only "Focus: none"; it says why now. The unlocked
  // ways and each school's tree are on Hephaestus's Operator tab, which the tab points to.
  const noFocus = !s.focus.points.length && !s.focus.active;
  tab.focus.push(noFocus
    ? el('section', { class: 'section' }, el('h2', {}, 'Focus'), el('p', { class: 'dim', 'data-focus-none': '1' }, 'No Focus school yet. The Operator chooses one at the end of The Second Dream quest; from then on the Focus you earn in each school shows here.'))
    : C1 && s.focus.points.length
    ? el('section', { class: 'section' }, el('h2', {}, 'Focus'), C1.bars(s.focus.points.map(p => ({ label: p.school + (p.school === s.focus.active ? ' (active)' : ''), value: p.points, text: p.points.toLocaleString(PantheonFormat.locale()) + ' points' })), { label: 'Focus points by school' }))
    : el('div', { class: 'cards section' }, card('Focus', s.focus.active || 'none', s.focus.points.map(p => p.school + ' ' + p.points.toLocaleString(PantheonFormat.locale())).join(' \u00b7 '))));
  if (!noFocus && typeof renderOperatorForge === 'function') {
    const n = Array.isArray(s.focus.ways) ? s.focus.ways.length : null;
    tab.focus.push(el('p', { 'data-focus-trees': '1' }, (n == null ? 'Your ways' : n === 1 ? 'Your 1 unlocked way' : 'Your ' + n.toLocaleString(PantheonFormat.locale()) + ' unlocked ways') + ' and each school\'s tree, with a plan of the ways to unlock next, are on ',
      el('button', { class: 'btn btn-quiet', type: 'button', onclick: muninnFocusToForge }, 'Hephaestus\'s Operator and Amp tab'), '.'));
  }

  // (2026-12-20, Muninn and Lugh speed pass) A tab is built when it is first opened, and kept while the page is: before,
  // every draw built every tab (the arsenal's grid, the arcanes, resources and standing tables, up to 300 rows each).
  const lazy = f => { let made = null; return () => made || (made = f()); };
  const opened = list => list.flatMap(x => (typeof x === 'function' ? x() : x));
  tab.arsenal.push(lazy(() => {
    const out = [];
    // Arsenal table by group.
    const groups = [...new Set(account.arsenal.map(a => a.group))];
    if (!groups.includes(muninnView.tab)) muninnView.tab = groups[0];
    const tabs = el('div', { class: 'choice-row', role: 'tablist', 'aria-label': 'Kinds' }, ...groups.map(g => el('button', {
      class: 'btn ' + (g === muninnView.tab ? 'btn-main' : 'btn-secondary'), type: 'button', role: 'tab', 'aria-selected': String(g === muninnView.tab),
      onclick: () => { muninnView.tab = g; show('muninn'); } }, g + ' (' + account.arsenal.filter(a => a.group === g).length + ')')));
    const filter = el('input', { class: 'field', type: 'search', placeholder: 'Filter by name', value: muninnView.filter, 'aria-label': 'Filter arsenal' });
    const tableWrap = el('div', { class: 'table-wrap' });
    // Plan 22 (s48): the arsenal as a grid of pictures (rank, Forma, Catalyst or Reactor marks on each); the table
    // with every detail is one click away.
    const lookRow = el('span', { class: 'choice-row', role: 'group', 'aria-label': 'Show the arsenal as' }, ...[['grid', 'Pictures'], ['list', 'Table']].map(([k, label]) => el('button', {
      class: 'btn ' + (muninnView.look === k ? 'btn-main' : 'btn-quiet'), type: 'button', 'aria-pressed': String(muninnView.look === k), onclick: () => { muninnView.look = k; show('muninn'); } }, label)));
    const detailsOf = a => {
      const details = [];
      if (a.parts && a.parts.length > 1) details.push('Parts: ' + a.parts.join(', '));
      if (a.valence) details.push(a.valence.element + ' ' + a.valence.percent + '%');
      if (a.helminth) details.push('Helminth: ' + a.helminth.ability + ' (slot ' + a.helminth.slot + ')');
      if (a.shards.length) details.push(a.shards.map(x => (x.tauforged ? 'Tauforged ' : '') + x.colour + ' ' + x.stat).join(', '));
      if (a.invigoration && PantheonAccount.invigorationActive(a.invigoration, Date.now())) {
        details.push('Invigorated: ' + [a.invigoration.offensive, a.invigoration.utility].filter(Boolean).map(x => x.name).join(', ') + (a.invigoration.expiresAt ? ' (ends ' + formatLocal(a.invigoration.expiresAt) + ')' : ''));
      }
      if (a.incarnonRank != null) details.push('Incarnon rank ' + a.incarnonRank);
      return details;
    };
    const drawTable = () => {
      const words = filter.value.toLowerCase();
      const rows = account.arsenal.filter(a => a.group === muninnView.tab && (!words || (a.name + ' ' + (a.customName || '')).toLowerCase().includes(words)));
      if (muninnView.look === 'grid' && typeof itemPicture === 'function') {
        const boosted = a => a.features.includes('Catalyst/Reactor');
        // (2026-12-18, page speed pass) Drawn a batch at a time as it is scrolled (growList, dom.js): a group can hold
        // hundreds, each with its picture.
        const grid = growList(el('div', { class: 'ars-grid', role: 'list', 'aria-label': muninnView.tab + ' you own' }), rows, a => {
          const details = detailsOf(a), frameLike = /^(Warframes|Archwing|Necramech|Companion)$/.test(a.group);
          const marks = [];
          if (boosted(a)) marks.push(typeof coreItem === 'function' ? coreItem(frameLike ? 'reactor' : 'catalyst', 's', frameLike ? 'Orokin Reactor fitted' : 'Orokin Catalyst fitted') : null);
          if (a.forma) marks.push(el('span', { class: 'ars-mark', 'aria-description': a.forma + ' Forma used' }, typeof coreItem === 'function' ? coreItem('forma', 's', '') : null, '\u00d7' + a.forma));
          if (a.shards.length) marks.push(el('span', { class: 'ars-mark', }, a.shards.length + ' shards'));
          if (a.incarnonRank != null) marks.push(el('span', { class: 'ars-mark' }, 'Incarnon'));
          // (Index plan steps 4 and 6) A codex card: a click opens its page in Mimir (a modular thing's by its main part,
          // which the picture is); the states as chips, the rank as its fact, the Forma, shards and Incarnon as marks.
          // (the levelling chip says the rank of one still levelling; the fact says a mastered one's, and the game's log)
          const factText = [a.mastered ? 'Rank ' + a.rank : '', a.xpFromLog > 0 ? 'from the game\'s log' : ''].filter(Boolean).join(' \u00b7 ');
          const fact = factText ? el('span', { title: logTip(a) }, factText.charAt(0).toUpperCase() + factText.slice(1)) : null;
          const card = codexCard({ id: a.picture || a.type, name: a.name, custom: a.customName || '', fact, marks, tip: details.join(' \u00b7 '),
            states: { owned: true, mastered: !!a.mastered, levelling: a.mastered ? null : { rank: a.rank, max: a.maxRank } } });
          if (!a.mastered) card.classList.add('ars-new');
          return card;
        }, { keep: 'muninn|' + muninnView.tab + '|' + words });
        tableWrap.replaceChildren(rows.length ? grid : el('p', { class: 'dim' }, 'Nothing here matches.'));
        return;
      }
      const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Name'), el('th', {}, 'Rank'), el('th', {}, 'Forma'), el('th', {}, 'Upgrades'), el('th', {}, 'Details')));
      for (const a of rows) {
        const details = detailsOf(a);
        t.append(el('tr', {}, el('td', {}, a.name + (a.customName ? ' "' + a.customName + '"' : '')),
          el('td', { title: logTip(a) }, String(a.rank) + (a.xpFromLog > 0 ? ' · from the game\'s log' : '') + (a.mastered ? '' : ' · not mastered')), el('td', {}, String(a.forma)),
          el('td', {}, a.features.join(', ') || '—'), el('td', {}, details.join(' · '))));
      }
      tableWrap.replaceChildren(t);
    };
    filter.addEventListener('input', () => { muninnView.filter = filter.value; drawTable(); });
    drawTable();
    out.push(el('section', { class: 'section' }, el('h2', {}, 'Arsenal'), tabs, el('div', { class: 'row-actions' }, filter, lookRow), tableWrap));
    if (typeof looksMuninnSection === 'function') { const looks = looksMuninnSection(muninnView.tab); if (looks) out.push(looks); }   // (Looks) the group's saved looks
    return out;
  }));

  // Resources, mods and arcanes, rivens.
  const listSection = (title, items, cols, rowFn, placeholder) => {
    const f = el('input', { class: 'field', type: 'search', placeholder, 'aria-label': 'Filter ' + title });
    const wrap = el('div', { class: 'table-wrap' });
    const draw = () => {
      const w = f.value.toLowerCase();
      const hits = items.filter(i => !w || JSON.stringify(i).toLowerCase().includes(w)).slice(0, 300);
      wrap.replaceChildren(el('table', { class: 'data' }, el('tr', {}, ...cols.map(c => el('th', {}, c))), ...hits.map(rowFn)));
    };
    f.addEventListener('input', draw); draw();
    // (On a tab of its own a list is shown open.)
    const box = el('details', { class: 'diff section' }, el('summary', {}, title + ' (' + items.length.toLocaleString(PantheonFormat.locale()) + ')'), el('div', { class: 'row-actions' }, f), wrap);
    box.open = true;
    return box;
  };
  // (2026-12-19, polish pass) A name with a capital first letter: DE's data has a few in small letters ("additional mod
  // config slot for this item") among a list where every other starts with a capital.
  const capitalFirst = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  tab.resources.push(lazy(() => listSection('Resources', account.resources, ['Name', 'Count'], r => el('tr', {}, el('td', {}, capitalFirst(r.name)), sinceCell(r.type, r.count.toLocaleString(PantheonFormat.locale()))), 'Filter resources')));
  // (s57) Mods and Rivens is the game's INVENTORY / MODS screen (app/js/game-mods.js); arcanes, which the game keeps on
  // a screen of their own, are listed under it.
  tab.mods.push(lazy(() => listSection('Arcanes', account.mods.filter(m => m.kind === 'Arcane'), ['Name', 'Copies', 'Best rank'], m => el('tr', {}, el('td', {}, m.name), sinceCell(m.type, String(m.copies)), el('td', {}, String(m.bestRank))), 'Filter arcanes')));
  tab.standing.push(lazy(() => listSection('Standing', s.standing, ['Syndicate', 'Rank', 'Standing'], x => el('tr', {}, el('td', {}, x.name), el('td', {}, String(x.rank ?? '')), el('td', {}, x.standing.toLocaleString(PantheonFormat.locale()))), 'Filter syndicates')));
  tab.standing.push(lazy(() => listSection('Intrinsics', s.intrinsics, ['Class', 'Rank'], x => el('tr', {}, el('td', {}, x.name), el('td', {}, String(x.rank))), 'Filter intrinsics')));
  // How the account is loaded (the bar under the title) belongs to the Overview.
  const reading = parts.splice(2, 1)[0];
  // (Plan 50) Share my account: a picture, a readable file and a Pantheon file for a friend (app/js/friends.js).
  if (typeof shareAccountSection === 'function') tab.overview.push(shareAccountSection());
  // How the account is loaded: folded at the end while it works; first, and open, when reading is off or went wrong.
  const aleca = (accountsStatus && accountsStatus.alecaframe) || {}, trouble = aleca.setting === 'off' || (aleca.lastResult && aleca.lastResult.ok === false) || accountProblem;
  const check = typeof deCheckLine === 'function' ? deCheckLine(false) : null;   // (plan 52) the check against DE's profile
  if (trouble) { tab.overview.unshift(reading); if (check) tab.overview.push(check); }
  else tab.overview.push(plainDetails('muninn.reading', 'Where this comes from, and other ways to load your account', check, reading));
  parts.push(subTabs('muninn', [
    { id: 'overview', label: 'Overview', draw: () => opened(tab.overview) },
    { id: 'arsenal', label: 'Arsenal', count: account.arsenal.length, draw: () => opened(tab.arsenal) },
    { id: 'mods', label: 'Mods and Rivens', draw: () => (typeof modsScreen === 'function' ? [modsScreen(() => show('muninn'))] : []).concat(typeof rivenCheckSection === 'function' ? [rivenCheckSection()] : [], opened(tab.mods)) },
    { id: 'resources', label: 'Resources', draw: () => opened(tab.resources) },
    // (s57, Plan 36) The game's Foundry and Void Relics screens, as seen in the running game (app/js/game-screens.js).
    { id: 'foundry', label: 'Foundry', draw: () => typeof foundryScreen === 'function' ? [foundryScreen(() => show('muninn'))] : [] },
    { id: 'relics', label: 'Void Relics', draw: () => typeof relicScreen === 'function' ? [relicScreen(() => show('muninn'))] : [] },
    // (2026-12-18) Nightwave, Dark Refractory, Archimedea and Helminth are Kairos's tabs now (app/js/kairos.js).
    { id: 'focus', label: 'Focus', draw: () => tab.focus },
    { id: 'standing', label: 'Standing and Intrinsics', draw: () => opened(tab.standing) }
  ]));
  return parts;
}

// ---------- Play log (S3, EE.log) ----------
const KIND_LABEL = { orbiter: 'Orbiter', hub: 'Hub', dojo: 'Dojo', railjack: 'Railjack', 'open world': 'Open world', duviri: 'Duviri', quest: 'Quest', nightwalk: 'Nightwalk', mission: 'Mission', other: 'Other' };
const MISSION_KINDS = ['mission', 'open world', 'railjack', 'duviri', 'quest', 'nightwalk'];
// DE's internal mission type names as the game shows them: one list for every page (PantheonKairos.missionType, s57;
// MT_ARTIFACT confirmed on the owner's Disruption alert, 2026-11-23).
function missionTypeLabel(t) {
  if (!t || t === 'MT_PVP') return '';   // hubs report MT_PVP
  if (t === 'unknown' || t === 'MT_ANY' || t === 'MT_GENERIC') return 'Not known';   // the engine's group for missions whose type the log did not say
  return PantheonKairos.missionType(t);
}
function placeLabel(a) {
  // (2026-12-27) A name with no planet is only the title shown as the mission began: an alert's own ("Gift From The Lotus")
  // or the node's in capitals. The star chart's name for the node goes first.
  if (a.name && !a.planet && a.kind === 'mission' && a.node && catalogue) {
    const row = catalogue.find(r => r.id === String(a.node) && r.category === 'Star chart node');
    if (row) return row.name + (row.entry && row.entry.systemName ? ' (' + PantheonExplore.planetName(row.entry.systemName) + ')' : '');
  }
  if (a.name) return PantheonExplore.planetName(PantheonLabels.mission(a.name)) + (a.planet ? ' (' + PantheonExplore.planetName(a.planet) + ')' : '');
  const node = a.node ? String(a.node).replace(/_HUB$/, '') : '';
  if (node && catalogue) {
    const row = catalogue.find(r => r.id === node && r.category === 'Star chart node');
    if (row) return row.name + (row.entry && row.entry.systemName ? ' (' + PantheonExplore.planetName(row.entry.systemName) + ')' : '');
  }
  return node || a.hub ? PantheonLabels.placed(node) || PantheonLabels.name(node || a.hub) : '';   // (2026-12-18, labels) a hub or node code as words, never the code
}
function spanLabel(ms) { if (ms == null) return '—'; const m = ms / 60000; return m < 1 ? '<1 min' : (m < 60 ? Math.round(m) + ' min' : (m / 60).toFixed(1) + ' h'); }
// (2026-12-19, the sessions answer split) /api/eelog sends each session without its places (`places`: how many); a
// session's places are asked for when its table is opened, and kept here while the session's readAt is the same (an
// older helper still sends them whole, and they are shown from there).
const playPlacesKept = new Map();   // startedAt -> { readAt, acts }
// Its missions come as `missionCount` (an older helper sends the missions themselves).
function playMissionCount(sess) { return sess.missionCount != null ? Number(sess.missionCount) : (sess.missions || []).length; }
// (bug hunt 5) A request on its way is shared only for the same reading of the session: one asked before a reading
// landed is let finish and kept under its own reading, then the newer is asked for (it was kept under the newer one,
// so its old rows stayed until the session was read again). Asked as a plain request: kept among the page's copies
// (apiKept) every box opened pushed out the play sessions' and the ledger's, which were then taken whole again.
const playPlacesAsking = new Map();   // startedAt -> { readAt, p }
async function playPlacesOf(sess) {
  const had = playPlacesKept.get(sess.startedAt);
  if (had && had.readAt === sess.readAt) return had.acts;
  const going = playPlacesAsking.get(sess.startedAt);
  if (going) {
    if (going.readAt === sess.readAt) return going.p;
    try { await going.p; } catch (e) { /* asked again below */ }
    return playPlacesOf(sess);
  }
  // (bug hunt 6) asked for the account the sessions shown are for: just after a switch, a redraw still showing the
  // old account's sessions asked with the new account's key, and got "Couldn't load the places"
  const known = typeof accountPlayKey !== 'undefined' && accountPlayKey !== null;
  const meta = known ? null : currentAccountMeta(), key = known ? accountPlayKey : (meta ? meta.key : '');
  const startedAt = sess.startedAt, readAt = sess.readAt;
  const now = { readAt, p: null };
  now.p = api('/api/eelog/places?session=' + encodeURIComponent(startedAt) + (key ? '&key=' + key : '')).then(got => {
    const acts = (got && got.activities) || [];
    playPlacesKept.delete(startedAt); playPlacesKept.set(startedAt, { readAt, acts });
    if (playPlacesKept.size > 12) playPlacesKept.delete(playPlacesKept.keys().next().value);
    return acts;
  }).finally(() => { if (playPlacesAsking.get(startedAt) === now) playPlacesAsking.delete(startedAt); });
  playPlacesAsking.set(startedAt, now);
  return now.p;
}
function playPlacesTable(acts) {
  // (The game's own screen names stay on a hover: they are internal names, s38.)
  const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'From'), el('th', {}, 'What'), el('th', {}, 'Where'), el('th', {}, 'Mission type'), el('th', {}, 'Time')));
  for (const a of acts) {
    const inMission = MISSION_KINDS.includes(a.kind) && a.inMissionMs ? ' (' + spanLabel(a.inMissionMs) + ' in the mission)' : '';
    const screens = (a.screens || []).slice(0, 3).map(x => x.name).join(', ');
    t.append(el('tr', { 'aria-description': screens ? 'Screens: ' + screens : '' }, el('td', {}, new Date(a.startedAt).toLocaleTimeString(PantheonFormat.locale(), { hour: '2-digit', minute: '2-digit' })), el('td', {}, KIND_LABEL[a.kind] || a.kind),
      el('td', {}, placeLabel(a)), el('td', {}, missionTypeLabel(a.missionType)), el('td', {}, spanLabel(a.durationMs) + inMission)));
  }
  return el('div', { class: 'table-wrap' }, t);
}
function playPlacesBox(sess) {
  // a closed box per session; opened, it asks for the session's places (once while the session is the same)
  const n = Number(sess.places) || 0;
  // (a redraw after a reading shows the rows it had until the new ones come, not "Loading" each ten seconds)
  const had = playPlacesKept.get(sess.startedAt);
  const body = el('div', {}, had ? playPlacesTable(had.acts) : el('p', { class: 'dim' }, 'Loading the places\u2026'));
  // (bug hunt 5) Asked for once a box, and not at all when the rows shown are this reading's: an open box built its
  // table two or three times on every redraw (from the copy, again from the same copy, again on its toggle event).
  let asked = !!(had && had.readAt === sess.readAt);
  const fill = () => {
    if (asked) return;
    asked = true;
    playPlacesOf(sess).then(acts => body.replaceChildren(playPlacesTable(acts)))
      .catch(() => { asked = false; body.replaceChildren(el('p', { class: 'dim' }, 'Couldn\'t load the places. Close and open again to try again.')); });
  };
  const box = plainDetails('play.places.' + sess.startedAt, n + PantheonFormat.word(n, ' place', ' places'), body);
  box.addEventListener('toggle', () => { if (box.open) fill(); });
  if (box.open) fill();
  return box;
}
function playLogParts() {
  const play = accountPlay || {};
  const out = [el('h2', {}, 'Where you played')];
  if (accountPlay == null && !accountPlayAsked) { out.push(el('p', { class: 'dim', 'data-play-reading': '1' }, 'Reading the mission records\u2026')); return [el('section', { class: 'section' }, ...out)]; }
  if (play.setting !== 'on') { out.push(el('p', { class: 'dim' }, 'Mission tracking is off. Turn it on to record where you play, missions, time and trades. ', missionTrackingOnButton())); return [el('section', { class: 'section' }, ...out)]; }
  const sessions = play.sessions || [];
  if (!sessions.length) { out.push(el('p', { class: 'dim' }, 'No play sessions recorded yet.')); return [el('section', { class: 'section' }, ...out)]; }
  for (const sess of sessions.slice(0, 10)) {
    const kids = [el('h3', { 'aria-description': sess.build ? 'Game build ' + sess.build : '' }, formatLocal(sess.startedAt) + ' \u00b7 ' + spanLabel((sess.endedAt || sess.startedAt) - sess.startedAt) + ' \u00b7 ' + playMissionCount(sess) + PantheonFormat.word(playMissionCount(sess), ' mission', ' missions')),
      Array.isArray(sess.activities) ? playPlacesTable(sess.activities) : playPlacesBox(sess)];
    const trades = sess.trades || [];
    if (trades.length) {
      const side = (arr, plat, credits) => [(arr || []).map(i => i.name + (i.of ? ' (' + i.of + ')' : '') + (i.rank != null ? ' (rank ' + i.rank + ')' : '') + (i.count > 1 ? ' ×' + i.count : '')).join(', '), plat ? plat + ' platinum' : '', credits ? Number(credits).toLocaleString(PantheonFormat.locale()) + ' credits' : ''].filter(Boolean).join(', ') || 'nothing';
      kids.push(el('h4', {}, 'Trades'), el('ul', {}, ...trades.map(tr => el('li', {}, formatLocal(tr.at) + (tr.with ? ' · with ' + tr.with : '') + ' · ' + tr.outcome + ' · gave ' + side(tr.gave, tr.platinumGave, tr.creditsGave) + ' · got ' + side(tr.got, tr.platinumGot, tr.creditsGot)))));
    }
    out.push(el('section', { class: 'card section' }, ...kids));
  }
  return [el('section', { class: 'section' }, ...out)];
}

// What Norns shows: every change, or one kind of it, and the text an item is looked for by.
const nornsView = { show: 'all', words: '' };
// (Plan 51) Asked: "Fold" (Norns into Janus). Norns is no longer a page: its two views are Janus's last tabs
// (app/js/janus.js), and a page id 'norns' opens Janus on Changes (show()).
function nornsTabs() {
  // Plain pages (s38): each inventory read as a card. Gains and losses first, in game words ("+300 Kuva"); the XP each
  // item gained folded into one line; Nightwave acts named once. The before → after numbers are on a hover.
  // (s54, the owner's pick of 2026-11-30) The glance list stays at the side and jumps to a read; "Find" leaves only
  // the reads an item is in, and the Show buttons leave one kind of change. "Where you played" is a tab of its own.
  const changed = [];
  if (!account) changed.push(noAccountLine('No account loaded yet.'));
  // (bug hunt 4) While the history is read (or when it could not be), not "no history yet".
  else if (!accountHistory.length && lazyState('history', historyNow()) === 'failed') changed.push(el('p', { class: 'dim', role: 'status' }, 'Couldn\'t read your account history. It is tried again when you open this page.'));
  else if (!accountHistory.length && lazyState('history', historyNow()) !== 'ready') changed.push(el('p', { class: 'dim', role: 'status' }, 'Reading your account history…'));
  else if (!accountHistory.length) changed.push(el('p', { class: 'dim' }, 'No history yet. It starts with your next inventory read.'));
  else {
    const itemName = id => { const row = account.arsenal.find(a => a.id === id); return row ? (row.customName || row.name) : null; };
    const signed = (n, u) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toLocaleString(PantheonFormat.locale()) + (u || '');
    const lineEl = l => el('li', { class: 'reward-item', 'aria-description': l.before.toLocaleString(PantheonFormat.locale()) + (l.unit || '') + ' → ' + l.after.toLocaleString(PantheonFormat.locale()) + (l.unit || '') }, changePicture(l), (l.kind === 'invig' || l.kind === 'nwact') ? l.label : signed(l.change, l.unit) + ' ' + l.label.replace(/ \(%\)$/, ''));
    // Each read's lines, worked out once; the controls only choose among them.
    const reads = accountHistory.slice(0, 20).map(record => ({ at: record.at, first: !!record.first,
      lines: record.first ? [] : PantheonAccount.describeChanges(record, catalogue, 0, { itemName, guess: guessedName }).filter(l => l.change !== 0) }));
    const glanceWrap = el('ul', { class: 'plain tl-list tl-side no-names' }), cards = el('div', { class: 'norns-cards' });
    const draw = () => {
      const filtering = nornsView.show !== 'all' || nornsView.words.trim() !== '', cap = filtering ? 60 : 15;
      const picked = reads.map(r => Object.assign({ read: r }, PantheonAccount.pickChanges(r.lines, nornsView.show, nornsView.words)));
      const shown = picked.filter(p => (filtering ? p.any : true));
      // The glance list: one row a read, a bar for how much came in and went out (against the busiest read shown).
      const busiest = Math.max(1, ...shown.map(p => p.gained.length + p.lost.length));
      glanceWrap.replaceChildren(...shown.filter(p => !p.read.first).map(p => el('li', {}, el('button', { class: 'tl-jump', type: 'button', 'aria-description': 'Go to this read',
        onclick: () => { const card = document.getElementById('norns-read-' + p.read.at); if (card) { card.scrollIntoView({ block: 'start', behavior: motionStill() ? 'auto' : 'smooth' }); card.focus({ preventScroll: true }); } } },
        el('span', { class: 'tl-when' }, formatLocal(p.read.at)),
        el('span', { class: 'tl-bar', role: 'img', 'aria-label': p.gained.length + ' kinds of thing gained, ' + p.lost.length + ' spent or used up' },
          el('i', { class: 'tl-gain', style: 'width:' + (100 * p.gained.length / busiest).toFixed(1) + '%' }), el('i', { class: 'tl-loss', style: 'width:' + (100 * p.lost.length / busiest).toFixed(1) + '%' })),
        el('span', { class: 'tl-count' }, '+' + p.gained.length + (p.lost.length ? ' / −' + p.lost.length : ''))))));
      const out = [];
      for (const p of shown) {
        const r = p.read;
        if (r.first) { if (!filtering) out.push(el('section', { class: 'card section' }, el('h2', {}, formatLocal(r.at)), el('p', { class: 'dim' }, 'First inventory read: later changes are counted from here.'))); continue; }
        // (Redesign, s57) The read's time with its counts as pills; what came in and what went out side by side.
        const kids = [el('h2', { class: 'hg-head' }, formatLocal(r.at), p.gained.length ? el('span', { class: 'th-pill th-fine' }, '+' + p.gained.length + ' in') : null, p.lost.length ? el('span', { class: 'th-pill nr-out' }, '−' + p.lost.length + ' out') : null, p.xp.length ? el('span', { class: 'world-task' }, p.xp.length + ' ranked up') : null)];
        const col = (title, list, cls) => el('div', { class: 'nr-col ' + cls }, el('p', {}, el('strong', {}, title)), el('ul', {}, ...list.slice(0, cap).map(lineEl)), list.length > cap ? el('p', { class: 'dim' }, '…and ' + (list.length - cap) + ' more.') : null);
        if (p.gained.length || p.lost.length) kids.push(el('div', { class: 'nr-cols' }, p.gained.length ? col('Gained', p.gained, 'nr-in') : null, p.lost.length ? col('Spent or used up', p.lost, 'nr-lost') : null));
        if (p.xp.length) {
          const box = plainDetails('norns.xp.' + r.at, 'XP on ' + p.xp.length + PantheonFormat.word(p.xp.length, ' item', ' items'), el('ul', {}, ...p.xp.slice(0, 40).map(lineEl)));
          if (nornsView.show === 'xp' || (filtering && !p.gained.length && !p.lost.length)) box.open = true;
          kids.push(box);
        }
        if (!p.any) kids.push(el('p', { class: 'dim' }, 'Nothing changed.'));
        out.push(el('section', { class: 'card section', id: 'norns-read-' + r.at, tabindex: '-1' }, ...kids));
      }
      if (!out.length) out.push(el('p', { role: 'status' }, 'Nothing in the last ' + reads.length + ' reads matches. Try another word, or Show: Everything.'));
      cards.replaceChildren(...out);
    };
    const find = el('input', { class: 'field', type: 'search', placeholder: 'An item: when did it come in or go out?', 'aria-label': 'Find an item in the history', value: nornsView.words });
    find.addEventListener('input', () => { nornsView.words = find.value; draw(); });
    const showRow = el('span', { class: 'choice-row', role: 'group', 'aria-label': 'Show which changes' });
    const drawShow = () => showRow.replaceChildren(...[['all', 'Everything'], ['in', 'Came in'], ['out', 'Went out'], ['xp', 'Ranked up']].map(([k, label]) => el('button', {
      class: 'btn ' + (nornsView.show === k ? 'btn-main' : 'btn-secondary'), type: 'button', 'aria-pressed': String(nornsView.show === k), onclick: () => { nornsView.show = k; drawShow(); draw(); } }, label)));
    drawShow(); draw();
    // (Redesign, s57) The reads at a glance first: how many, and how many kinds of thing came in, went out and ranked up
    // over them; came in against went out as one bar. (Bug hunt 2026-12-17, BH-008) The reads count the first one too: it
    // said 0 beside the first read listed below.
    const later = reads.filter(r => !r.first), tally = later.map(r => PantheonAccount.pickChanges(r.lines, 'all', ''));
    const sumOf = k => tally.reduce((n, p) => n + p[k].length, 0), inN = sumOf('gained'), outN = sumOf('lost'), xpN = sumOf('xp');
    const fig = (name, value, note) => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, name), el('div', { class: 'figure-value' }, value), note ? el('div', { class: 'figure-note' }, note) : null);
    changed.push(el('div', { class: 'figures' }, fig('Inventory reads', String(reads.length), reads.length ? 'since ' + formatLocal(reads[reads.length - 1].at) : ''),
      fig('Came in', String(inN), 'kinds of thing, read by read'), fig('Went out', String(outN), 'spent, used up or sold'), fig('Ranked up', String(xpN), 'items that gained XP')));
    if (typeof PantheonCharts !== 'undefined' && (inN || outN)) changed.push(PantheonCharts.stackedBar([{ label: 'Came in', value: inN, colour: 'var(--ok)' }, { label: 'Went out', value: outN, colour: 'var(--text-dim)' }], { label: 'What came in and went out over these reads' }));
    changed.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Find'), find, el('span', { class: 'dim' }, 'Show'), showRow));
    changed.push(el('div', { class: 'norns-cols' },
      el('aside', { class: 'norns-side', 'aria-label': 'At a glance: the last reads, newest first' }, el('h2', {}, 'At a glance'),
        el('p', { class: 'dim' }, 'One row a read, newest first: what came in (gold) and went out (grey). A row jumps to its read.'), glanceWrap),
      cards));
  }
  // (Janus lists the tabs: { changed, played } are what each draws.)
  return { changed: () => changed, played: () => playLogParts() };
}

// ---------- Lachesis: play analytics over the mission ledger (P1, docs/planning/18-play-analytics.md) ----------
// (s59) Brysko writes three exalted slots: A his hound Laika, B the hound's weapon, C Corecracker.
const SLOT_LABEL = { SUIT_SLOT: 'Warframe', LONG_GUN_SLOT: 'Primary', PISTOL_SLOT: 'Secondary', MELEE_SLOT: 'Melee', HEAVY_GUN_SLOT: 'Arch-gun', SPECIAL_A_SLOT: 'Exalted', SPECIAL_B_SLOT: 'Exalted', SPECIAL_C_SLOT: 'Exalted' };
// (s59) An item the game data has no name for keeps its type's last part ("BryskoHoundWeapon"): shown in words.
const spacedName = n => /^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+$/.test(n || '') ? n.replace(/([a-z0-9])([A-Z])/g, '$1 $2') : n;
function itemNameById(itemId, slot) {
  const row = account && itemId ? account.arsenal.find(a => a.id === itemId) : null;
  if (row) return row.customName ? row.customName + ' (' + spacedName(row.name) + ')' : spacedName(row.name);
  return (SLOT_LABEL[slot] || 'Item') + ' ' + String(itemId || '').slice(-6);
}
function missionPlace(m) { return placeLabel(m) || missionTypeLabel(m.missionType) || '—'; }
// Mode: Steel Path, Alert, Nightmare (as the mission name says), else Normal. A rule set (e.g. a game-rules leaf) is shown apart.
const MODE_VARIANTS = { alert: 'Alert', nightmare: 'Nightmare' };
// A Steel Path mode in the name ("- STEEL PATH INCURSION", owner's Mot run 2026-11-23) is shown as written, once.
const titleCase = s => String(s).toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
// (2026-12-15) A mission whose start was not read has no Steel Path answer (steelPath null: a job or a drive begun
// in a hub, kept before the hub's settings were read; a place with no node). It reads "Not known", where it read
// "Normal". The counts by type and the Normal filter still take such a mission with the normal ones.
function spTag(m) {
  if (m.steelPath && /steel path/i.test(m.variant || '')) return titleCase(m.variant) + (m.alert ? ' · Alert' : '');
  return m.steelPath ? 'Steel Path' + (m.alert ? ' · Alert' : '') : (MODE_VARIANTS[m.variant] || (m.alert ? 'Alert' : (m.steelPath == null ? 'Not known' : 'Normal')));
}
function ruleSetTag(m) { return m.variant && m.variant !== 'normal' && !MODE_VARIANTS[m.variant] && !/steel path/i.test(m.variant) ? ' · ' + m.variant : ''; }
// An item's name from its type path (catalogue row id = unique name), else the path's last part.
function itemTypeName(t) {
  const row = catalogue ? catalogue.find(r => r.id === t) : null;
  return row ? row.name : (guessedName(t) || PantheonLabels.name(t));
}
function fixedRewardText(m) {
  const list = items => (items || []).map(it => (it.count || 1).toLocaleString(PantheonFormat.locale()) + ' ' + itemTypeName(it.itemType)).join(', ');
  const parts = [];
  const f = m.fixedReward;
  if (f && (f.items || []).length) parts.push(list(f.items) + (m.alert ? ' (alert reward)' : ' (fixed reward)'));
  return parts.join(' · ');
}
// R146 4a: what kind of mission it was, when that is more than its type (an invasion and its side, a quest).
// ledger: PantheonAudit.invasionLedger over the missions as read (run count, reward due or arrived).
function missionKindText(m, ledger) {
  if (m.invasion) {
    const who = /\(([^)]+)\)/.exec(m.mode || '');
    const side = who ? 'the ' + who[1] : m.invasion.side === 'defender' ? 'the defenders' : m.invasion.side === 'attacker' ? 'the attackers' : '';
    let text = 'Invasion' + (side ? ', fighting for ' + side : '');
    const run = ledger && ledger.runOf.get(m.id), inv = ledger && ledger.invasions.find(i => i.id === m.invasion.id);
    if (run) text += run.extra ? ' (an extra run: the reward was already earned)' : ': win ' + run.run + ' of ' + PantheonAudit.INVASION_RUNS;
    const items = (inv && inv.items.length ? inv.items : (m.invasion.reward && m.invasion.reward.items) || []).map(it => (it.count || 1).toLocaleString(PantheonFormat.locale()) + ' ' + itemTypeName(it.itemType)).join(', ');
    if (inv && inv.earned) text += inv.paidAt ? '. Reward (' + items + ') arrived by ' + formatLocal(inv.paidAt) : '. Reward earned (' + items + '): it arrives by inbox when the invasion ends';
    else if (items) text += '. Reward for ' + PantheonAudit.INVASION_RUNS + ' wins: ' + items;
    else text += ' (reward unknown)';
    return text;
  }
  if (m.quest) return 'Quest: ' + m.quest;
  const k = PantheonAudit.missionKind(m);
  return k ? k.label.charAt(0).toUpperCase() + k.label.slice(1) + (k.from === 'words' ? ' (going by its name)' : '') : '';
}
function factionLabel(f) { return f ? PantheonKairos.factionName(f) : '—'; }

// P2: inventory changes across a mission (from the snapshots before and after it), named by describeChanges.
function changeLines(changes, limit) {
  // (Per-item XP and invigoration times are not rewards: "What you used" has the XP, s38.)
  let lines = PantheonAccount.describeChanges({ changes: changes || {} }, catalogue, 0, { guess: guessedName }).filter(l => l.kind !== 'xp' && l.kind !== 'invig');
  // R147: Nightwave acts done in the window are named on the Nightwave standing line, not listed as +1s.
  const acts = lines.filter(l => l.kind === 'nwact' && l.change > 0).map(l => l.label.replace(/^Nightwave act done: /, ''));
  if (lines.some(l => l.kind === 'nwact')) {
    lines = lines.filter(l => l.kind !== 'nwact');
    const nw = lines.find(l => l.kind === 'standing' && /^Nightwave/.test(l.label) && l.change > 0);
    if (nw && acts.length) nw.label += ' from ' + PantheonFormat.word(acts.length, 'the act ', 'the acts ') + acts.join(', ');
    else if (acts.length) lines.push({ kind: 'nwact', label: 'Nightwave act' + PantheonFormat.s(acts.length) + ' done: ' + acts.join(', '), change: acts.length });
  }
  const gained = lines.filter(l => l.change > 0), spent = lines.filter(l => l.change < 0);
  const fmt = arr => arr.slice(0, limit || 12).map(l => (l.change > 0 ? '+' : '') + l.change.toLocaleString(PantheonFormat.locale()) + ' ' + l.label).join(', ') + (arr.length > (limit || 12) ? ', …' : '');
  return { gained, spent, gainedText: fmt(gained), spentText: fmt(spent) };
}
// Plan 22 (s48): a change line's picture (its key is "kind|game id" for things the game has pictures of), and a row
// of change lines as chips with their pictures ("+3 Orokin Cell").
function changePicture(l) {
  const id = l && typeof l.key === 'string' && l.key.includes('|') ? l.key.split('|')[1] : '';
  return typeof itemPicture === 'function' && /^\/Lotus\//.test(id) ? itemPicture(PantheonCodex.idOf(id), 's', '') : null;
}
function changeChips(lines, limit) {
  const n = limit || 12, list = (lines || []).slice(0, n);
  return el('span', { class: 'reward-list no-names' }, ...list.map(l => el('span', { class: 'reward-item' }, changePicture(l), (l.change > 0 ? '+' : '') + l.change.toLocaleString(PantheonFormat.locale()) + ' ' + l.label)),
    (lines || []).length > n ? el('span', { class: 'dim' }, 'and ' + ((lines || []).length - n) + ' more') : null);
}
function rewardNote(m) {
  // Plain pages (s38): "inventory check" for AlecaFrame's snapshot, "the game's log" for EE.log.
  if (m.confidence === 'full') return 'Earned: from the inventory checks just before and after this mission.';
  if (m.confidence === 'shared-window') return 'AlecaFrame didn\'t check your inventory between these ' + (m.windowMissions || 'several') + ' missions, so their rewards are counted together.';
  return 'AlecaFrame wasn\'t running, so only what the game\'s log shows is known.';
}
// R145: the preset recorded with the snapshot, else the saved preset that matches the gear EE.log lists. Shown as
// "loadout", the game's word.
const accountPresets = () => (account && account.presets) || [];
function presetLabel(p) {
  if (!p) return '';
  return p.name + (p.how === 'gear' ? ' (matched by gear)' : p.how === 'closest' ? ' (closest loadout)' : '')
    + (p.also && p.also.length ? ' — ' + p.also.slice(0, 3).join(', ') + (p.also.length > 3 ? ', …' : '') + ' fit' + PantheonFormat.word(p.also.length, 's', '') + ' as well' : '');
}
// (s57, the owner) Whether a mission's haul was boosted and by what: the boosters' and blessings' symbols with their
// names. 'full': the names written out (Last mission); 'icons': the symbols only, named on hover (the mission list).
// null for a mission played before Pantheon kept its booster log (not judged).
function missionBoostCell(m, how) {
  if (typeof PantheonBoosters === 'undefined') return null;
  const b = PantheonBoosters.missionBoosts(m && m.boosted);
  if (!b) return null;
  if (b.none) return how === 'icons' ? 'none' : el('span', { class: 'dim' }, 'Nothing was running');
  const mark = r => {
    const words = r.name + (r.whole ? '' : ' (ran out or began during the mission)');
    const src = r.icon || (r.picture ? PantheonPictures.pictureUrl(r.picture) : null);
    return src ? el('img', { class: 'boost-chip-pic' + (r.blessing ? ' booster-blessing' : ''), src, alt: how === 'icons' ? words : '', title: words, decoding: 'async' })
      : el('span', { class: 'boost-chip-mark', title: words, 'aria-label': how === 'icons' ? words : null }, r.short);
  };
  if (how === 'icons') return el('span', { class: 'boost-chips', 'aria-description': b.text }, ...b.rows.map(mark));
  return el('span', { class: 'boost-chips' }, ...b.rows.map(r => el('span', { class: 'boost-chip no-names' + (r.whole ? '' : ' boost-part') }, mark(r), r.name + (r.whole ? '' : ' (part of the mission)'))));
}

function presetText(m) {
  const lo = m.loadout, p = PantheonPlay.presetMatch(m, accountPresets());
  const extra = lo ? [lo.companion ? 'companion ' + lo.companion : '', lo.archwing ? 'archwing ' + lo.archwing : ''].filter(Boolean).join(', ') : '';
  if (!p) return (accountPresets().length ? 'No saved loadout has this Warframe' : 'No loadout recorded') + (extra ? ' (' + extra + ')' : '');
  return presetLabel(p) + (p.how === 'recorded' && extra ? ' (' + extra + ')' : '');
}

// P2.5: the reward audit's name and node resolvers (game-data catalogue), and one window's audit as text.
function auditNameOf(key) {
  const row = catalogueById ? catalogueById.get(key.slice(key.indexOf('|') + 1)) : null;
  return row ? { name: row.name, category: row.category } : null;
}
function auditNodeOf(m) {
  const row = catalogueById && m.node ? catalogueById.get(m.node) : null;
  if (row && row.category === 'Star chart node') return { name: row.name, planet: PantheonExplore.planetName(row.entry && row.entry.systemName) };
  return m.name && m.planet ? { name: m.name, planet: PantheonExplore.planetName(m.planet) } : null;
}
const VERDICT_LABEL = { mission: 'mission table', enemy: 'enemy drop', fixed: 'fixed reward', pickup: 'pickup', activity: 'fissure, sortie, bounty or activity reward', kind: "the mission kind's own reward", owed: 'invasion reward by inbox', elsewhere: 'drops elsewhere', unknown: 'on no drop table', unnamed: 'name not known' };
// R146: the ledger with gains that DE's tables place elsewhere moved out of the missions' rewards (cached per
// ledger, drop tables and catalogue). Without the drop tables the ledger is used as read.
let correctedLedger = null;
// R146 option 3: the player's calls on where a gain came from (/api/rewardcalls, per account), loaded on first use.
let rewardCalls = null, rewardCallsFor = null, rewardCallNote = '';
// Layer 5: mission checks marked "looks right" (/api/missionchecks), per account.
let missionChecksOk = {}, missionChecksFor = null, missionChecksNote = '';
function loadMissionChecks() {
  const meta = currentAccountMeta();
  if (!meta || missionChecksFor === meta.key) return;
  missionChecksFor = meta.key;
  missionChecksOk = {};   // (another account's marks are not this one's)
  api('/api/missionchecks?key=' + meta.key).then(r => { if (missionChecksFor !== meta.key) return; missionChecksOk = r.ok || {}; readDone('missionChecks', true); if (current === 'lachesis') show('lachesis'); })
    .catch(() => { if (missionChecksFor === meta.key) readDone('missionChecks', false, () => { missionChecksFor = null; loadMissionChecks(); }); });
}
async function setMissionCheckOk(id, rule, ok) {
  const meta = currentAccountMeta();
  if (!meta) return;
  try { missionChecksOk = (await postJson('/api/missionchecks/set', { key: meta.key, id, rule, ok })).marks || {}; missionChecksNote = ''; }
  catch (e) { missionChecksNote = 'Couldn\'t save that. Try again.'; }
  if (current === 'lachesis') show('lachesis');
}
const CHECK_RULE_LABEL = { 'results-moved': 'Results moved back', 'kind-from-evidence': 'Kind of place', node: 'Node', 'no-result': 'No result', credits: 'Credits', orphan: 'Lost its play session' };
// The checks on the recorded missions: corrected ones (listed, folded away), doubts to look at (with "Looks right").
// The place in a check's own words: the log's code for a hub is no name to a player.
function missionCheckText(c) {
  return String(c.text || '').replace(/^Node "([^"]+)" is not one the star chart knows\.$/, (m, code) => PantheonLabels.name(code) + ' is not a place on the star chart.');
}
function missionChecksSection(missions) {
  loadMissionChecks();
  const rows = [];
  for (const m of missions || []) for (const c of m.checks || []) rows.push({ m, c, ok: !!missionChecksOk[m.id + '|' + c.rule] });
  if (!rows.length) return null;
  const doubts = rows.filter(r => r.c.action === 'doubt' && !r.ok), seen = rows.filter(r => r.c.action === 'doubt' && r.ok), fixed = rows.filter(r => r.c.action === 'corrected');
  const line = r => el('li', {}, el('span', { class: 'dim' }, formatLocal(r.m.startedAt) + ' · ' + missionPlace(r.m) + ' · ' + (CHECK_RULE_LABEL[r.c.rule] || r.c.rule) + ': '), missionCheckText(r.c),
    r.c.action === 'doubt' ? ' ' : '', r.c.action === 'doubt' ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => setMissionCheckOk(r.m.id, r.c.rule, !r.ok) }, r.ok ? 'Undo' : 'Looks right') : '');
  const kids = [el('h2', {}, 'Missions Pantheon wasn\'t sure about'),
    el('p', {}, doubts.length ? doubts.length + PantheonFormat.word(doubts.length, ' thing looked odd. ', ' things looked odd. ') + 'If it\'s right, press "Looks right". ' : 'Nothing to check. ',
      fixed.length ? fixed.length + ' fixed automatically.' : '')];
  if (doubts.length) kids.push(el('ul', { class: 'plain' }, ...doubts.slice(0, 30).map(line)));
  if (fixed.length) kids.push(el('details', {}, el('summary', {}, 'Fixed automatically (' + fixed.length + ')'), el('ul', { class: 'plain' }, ...fixed.slice(0, 60).map(line))));
  if (seen.length) kids.push(el('details', {}, el('summary', {}, 'Marked as right (' + seen.length + ')'), el('ul', { class: 'plain' }, ...seen.slice(0, 60).map(line))));
  if (missionChecksNote) kids.push(el('p', { role: 'status' }, missionChecksNote));
  kids.push(plainDetails('lachesis.checks', 'How we worked it out', el('p', { class: 'dim' }, 'Every read of the game\'s log (EE.log) checks itself: results written after the next place loaded go back to their mission, a place with a mission\'s own settings stays a mission, nodes are checked, credits are compared with what AlecaFrame saw, and older readings are read again from their kept extract when the rules improve.')));
  return el('section', { class: 'card section' }, ...kids);
}
function loadRewardCalls() {
  const meta = currentAccountMeta();
  if (!meta || rewardCallsFor === meta.key) return;
  rewardCallsFor = meta.key;
  rewardCalls = {};
  api('/api/rewardcalls?key=' + meta.key).then(r => { if (rewardCallsFor !== meta.key) return; rewardCalls = r.calls || {}; readDone('rewardCalls', true); if (current === 'lachesis') show('lachesis'); })
    .catch(() => { if (rewardCallsFor === meta.key) readDone('rewardCalls', false, () => { rewardCallsFor = null; loadRewardCalls(); }); });
}
async function setRewardCall(windowKey, item, call) {
  const meta = currentAccountMeta();
  if (!meta) return;
  try { rewardCalls = (await postJson('/api/rewardcalls/set', { key: meta.key, window: windowKey, item, call })).calls || {}; rewardCallNote = ''; }
  catch (e) { rewardCallNote = 'Couldn\'t save that. Try again.'; }
  if (current === 'lachesis') show('lachesis');
}
const ledgerPurchases = () => (accountPlay && Array.isArray(accountPlay.purchases) ? accountPlay.purchases : []);
// Where a gain left out of a mission's rewards came from, in words.
const movedWhere = i => !i.where ? '' : i.bought || i.invasion ? ' (' + i.where + ')' : ' (drops at ' + i.where + ')';
// (2026-12-26) The records that are not counted as missions, with why, folded away.
const STAY_LABEL = { unknown: 'nothing is known but when it began and ended', hub: 'a relay, a town or the Dormizone', walk: 'the road between two Fornax hubs', replaced: 'an older reading of a mission that is counted already' };
function staysDetails(stays) {
  if (!stays.length) return null;
  const time = list => spanLabel(list.reduce((ms, s) => ms + Math.max(0, Number(s.mission.durationMs) || 0), 0));
  return plainDetails('lachesis.stays', 'Not counted as missions: ' + stays.length + PantheonFormat.word(stays.length, ' record, ', ' records, ') + time(stays),
    el('ul', { class: 'plain' }, ...Object.keys(STAY_LABEL).map(k => [k, stays.filter(s => s.why === k)]).filter(([, l]) => l.length).map(([k, l]) => el('li', {}, l.length + ' × ' + STAY_LABEL[k] + ' (' + time(l) + ')'))),
    el('p', { class: 'dim' }, 'Pantheon keeps these records, but no count, time or best has them.'));
}
function correctedMissions(raw) {
  if (!auditIndex || !raw.length) return raw;
  loadRewardCalls();
  // (2026-12-26) What was bought between two inventory checks isn't the mission's: from the game's log.
  const purchases = ledgerPurchases(), bought = purchases.map(p => p.at + ':' + p.count + ':' + p.outcome).join(',');
  const c = correctedLedger;
  if (c && c.bought === bought && c.raw === raw && c.index === auditIndex && c.names === catalogueById && c.calls === rewardCalls) return c.out;
  const out = PantheonAudit.moveOutElsewhere(auditIndex, raw, auditNameOf, auditNodeOf, rewardCalls || {}, purchases);
  correctedLedger = { raw, bought, index: auditIndex, names: catalogueById, calls: rewardCalls, out };
  return out;
}
// A gain with the buttons to say where it came from (or to take the call back).
function rewardCallItem(m, i, kind) {
  const btn = (text, call, label) => el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': label, onclick: () => setRewardCall(m.windowKey, i.key, call) }, text);
  const what = '+' + i.change.toLocaleString(PantheonFormat.locale()) + ' ' + i.name;
  if (kind === 'unclear') return el('li', {}, what + ' ', btn('From the mission', 'mission', what + ' came from the mission'), ' ', btn('Not from it', 'elsewhere', what + ' did not come from the mission'));
  if (kind === 'moved') return el('li', {}, what + (i.called ? ' (you said so) ' : movedWhere(i) + ' '),
    i.called ? btn('Undo', null, 'Take back the call on ' + what) : btn('It was from the mission', 'mission', what + ' came from the mission'));
  return el('li', {}, what + ' (you said so) ', btn('Undo', null, 'Take back the call on ' + what));
}
// Every unclear gain over the given missions, once per window, newest first: [{ m, i }].
function unclearGains(ms) {
  const seen = new Set(), out = [];
  for (const m of ms.slice().sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))) {
    if (!m.unclear || seen.has(m.windowKey)) continue;
    seen.add(m.windowKey);
    for (const i of m.unclear) out.push({ m, i });
  }
  return out;
}
// What was moved out, once per window, added up by item: [{ name, change, where, times }].
function movedOutTotals(ms) {
  const seen = new Set(), map = new Map();
  for (const m of ms) {
    if (!m.notFromMission) continue;
    const wk = m.confidence === 'shared-window' && m.snapshots ? m.snapshots.before + '|' + m.snapshots.after : m.id;
    if (seen.has(wk)) continue;
    seen.add(wk);
    for (const i of m.notFromMission) {
      if (!map.has(i.key)) map.set(i.key, { name: i.name, change: 0, where: i.where, bought: i.bought, invasion: i.invasion, times: 0 });
      const r = map.get(i.key); r.change += i.change; r.times++;
    }
  }
  return [...map.values()].sort((a, b) => b.change - a.change);
}
const movedText = list => list.map(i => '+' + i.change.toLocaleString(PantheonFormat.locale()) + ' ' + i.name + movedWhere(i)).join(', ');
function auditText(a) {
  const c = a.counts;
  const parts = ['mission', 'enemy', 'fixed', 'pickup'].filter(k => c[k]).map(k => c[k] + ' ' + VERDICT_LABEL[k]);
  let text = a.explained + ' of ' + a.considered + ' gains explained' + (parts.length ? ' (' + parts.join(', ') + ')' : '');
  const bad = a.items.filter(i => i.verdict === 'elsewhere');
  if (bad.length) text += '. Not from this mission: ' + bad.slice(0, 5).map(i => i.name + ' (' + i.where + ')').join('; ');
  const none = a.items.filter(i => i.verdict === 'unknown');
  if (none.length) text += '. On no drop table: ' + none.slice(0, 5).map(i => i.name).join('; ');
  const maybe = a.items.filter(i => i.verdict === 'activity');
  if (maybe.length) text += '. Kept, may be a fissure, sortie, bounty or activity reward: ' + maybe.slice(0, 5).map(i => i.name + ' (' + i.where + ')').join('; ');
  const paid = a.items.filter(i => i.verdict === 'owed');
  const shop = a.items.filter(i => i.verdict === 'bought');
  if (shop.length) text += '. Bought, not from this mission: ' + shop.slice(0, 5).map(i => i.name + (i.where === 'bought' ? '' : ' (' + i.where + ')')).join('; ');
  if (paid.length) text += '. Came by inbox, not from this mission: ' + paid.map(i => i.name + ' (' + i.where + ')').join('; ');
  const own = a.items.filter(i => i.verdict === 'kind');
  if (own.length) text += '. On no drop table, kept (' + own[0].where + '): ' + own.slice(0, 5).map(i => i.name).join('; ');
  if (a.noTable) text += '. DE lists no table for this node.';
  if (a.steelPathMismatch) text += '. Steel Essence in a run not marked Steel Path.';
  if (a.low) text += ' Mostly unexplained: left out of rates.';
  return text;
}

// ---------- P3: the mission explorer (filter, group, measure, sort; saved views) ----------
let savedViews = null;   // /api/views, loaded on first use
let exploreSpec = { period: 'all', filters: [], groupBy: 'type', sortBy: 'count', desc: true, rewardKey: '' };
let exploreDraft = { field: 'mode', op: 'is', value: '' };
function exploreCtx() {
  return { nodeOf: auditNodeOf, itemName: (id, slot) => itemNameById(id, slot), typeLabel: missionTypeLabel, timeLabel: formatLocal, presetOf: m => PantheonPlay.presetOf(m, accountPresets()),
    fightOf: typeof missionFight === 'function' ? missionFight : null };
}
function rewardLabel(key) {
  const l = PantheonAccount.describeChanges({ changes: { [key]: [0, 1] } }, catalogue)[0];
  return l ? l.label : key;
}
async function postJson(path, data) {
  const answer = await api(path, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  // (2026-12-25) A build saved or deleted, on whichever page: the guard's warnings read the builds again.
  if (typeof guardForget === 'function' && /^\/api\/(?:frame|gear)?builds\/(?:save|delete)$/.test(path)) guardForget();
  return answer;
}
function renderExplorer(all) {
  const X = PantheonExplore, ctx = exploreCtx(), spec = exploreSpec;
  if (savedViews === null) { savedViews = []; api('/api/views').then(v => { savedViews = v.views || []; if (current === 'lachesis') show('lachesis'); }).catch(() => {}); }
  const redraw = () => show('lachesis');
  const set = changes => { exploreSpec = X.cleanSpec(Object.assign({}, exploreSpec, changes)); redraw(); };
  const opt = (value, label, cur) => el('option', Object.assign({ value }, String(cur) === String(value) ? { selected: '' } : {}), label);
  const select = (label, value, options, onchange) => {
    const s = el('select', { class: 'field', 'aria-label': label }, ...options.map(([v, t]) => opt(v, t, value)));
    s.onchange = () => onchange(s.value);
    return el('label', { class: 'dim' }, label + ' ', s);
  };
  const kids = [el('h2', {}, 'Explore your missions'),
    el('p', { class: 'dim' }, 'Make your own table of missions: filter, group, sort, and save it by name.')];

  // Views: ready-made ones for the common questions, then the ones you saved.
  const viewBtns = X.BUILT_IN.map(b => el('button', { class: 'btn btn-secondary', type: 'button', 'aria-description': b.ref, onclick: () => { exploreSpec = X.cleanSpec(b.spec); redraw(); } }, b.name));
  kids.push(el('div', { class: 'row-actions' }, ...viewBtns));
  if (savedViews.length) kids.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Saved:'), ...savedViews.map(v => el('span', {},
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { exploreSpec = X.cleanSpec(v.spec); redraw(); } }, v.name),
    el('button', { class: 'btn btn-secondary', type: 'button', 'aria-label': 'Delete the view ' + v.name, onclick: async () => {
      try { await postJson('/api/views/delete', { id: v.id }); savedViews = savedViews.filter(x => x.id !== v.id); } catch (e) { }
      redraw();
    } }, '×')))));

  // Settings.
  const groups = [['', 'Nothing (all together)']].concat(Object.entries(X.FIELDS).map(([k, d]) => [k, d.label]));
  const measures = Object.entries(X.MEASURES).map(([k, l]) => [k, l]);
  const rewards = [['', 'None']].concat(X.rewardKeys(all).slice(0, 80).map(r => [r.key, rewardLabel(r.key) + ' (' + r.missions + ')']));
  kids.push(el('div', { class: 'row-actions' },
    select('When', spec.period, [['all', 'All time'], ['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days']], v => set({ period: v })),
    select('Group by', spec.groupBy, groups, v => set({ groupBy: v })),
    select('Sort by', spec.sortBy, measures, v => set({ sortBy: v })),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => set({ desc: !spec.desc }) }, spec.desc ? 'Highest first' : 'Lowest first'),
    select('Reward', spec.rewardKey, rewards, v => set({ rewardKey: v, sortBy: v ? 'rewardPerHour' : spec.sortBy }))));

  // Filters: the active ones as removable chips, and a row to add one.
  const fieldLabel = f => (X.FIELDS[f] || X.NUMBERS[f] || {}).label || f;
  const OPS = { is: 'is', isnot: 'is not', atleast: 'at least', atmost: 'at most' };
  const valueLabel = f => {
    if (X.NUMBERS[f.field]) return f.value;
    const hit = X.valuesOf(all, f.field, ctx).find(v => v.value === f.value);
    return hit ? hit.label : f.value;
  };
  if (spec.filters.length) kids.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Only missions where'), ...spec.filters.map((f, i) =>
    el('button', { class: 'btn btn-secondary', type: 'button', 'aria-label': 'Remove this filter', onclick: () => set({ filters: spec.filters.filter((_, j) => j !== i) }) },
      fieldLabel(f.field) + ' ' + OPS[f.op] + ' ' + valueLabel(f) + ' ×'))));
  const d = exploreDraft, isNum = !!X.NUMBERS[d.field];
  const fieldOpts = Object.entries(X.FIELDS).map(([k, f]) => [k, f.label]).concat(Object.entries(X.NUMBERS).map(([k, f]) => [k, f.label]));
  const opOpts = isNum ? [['atleast', 'at least'], ['atmost', 'at most']] : [['is', 'is'], ['isnot', 'is not']];
  if (!opOpts.some(o => o[0] === d.op)) d.op = opOpts[0][0];
  let valueEl;
  if (isNum) {
    valueEl = el('input', { class: 'field', type: 'number', min: '0', step: '1', 'aria-label': 'Value', value: d.value || '' });
    valueEl.onchange = () => { exploreDraft.value = valueEl.value; };
  } else {
    const vals = X.valuesOf(all, d.field, ctx).slice(0, 200);
    if (!vals.some(v => v.value === d.value)) d.value = vals.length ? vals[0].value : '';
    valueEl = el('select', { class: 'field', 'aria-label': 'Value' }, ...vals.map(v => opt(v.value, v.label + ' (' + v.count + ')', d.value)));
    valueEl.onchange = () => { exploreDraft.value = valueEl.value; };
  }
  const fieldSel = el('select', { class: 'field', 'aria-label': 'Filter on' }, ...fieldOpts.map(([v, t]) => opt(v, t, d.field)));
  fieldSel.onchange = () => { exploreDraft = { field: fieldSel.value, op: '', value: '' }; redraw(); };
  const opSel = el('select', { class: 'field', 'aria-label': 'How' }, ...opOpts.map(([v, t]) => opt(v, t, d.op)));
  opSel.onchange = () => { exploreDraft.op = opSel.value; };
  kids.push(el('div', { class: 'row-actions' }, el('span', { class: 'dim' }, 'Add a filter:'), fieldSel, opSel, valueEl,
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => {
      const v = isNum ? valueEl.value : exploreDraft.value;
      if (v === '' || v == null) return;
      set({ filters: spec.filters.concat([{ field: exploreDraft.field, op: exploreDraft.op, value: String(v) }]) });
    } }, 'Add')));

  // Save the view by name.
  const nameIn = el('input', { class: 'field', type: 'text', maxlength: '60', placeholder: 'Name this view', 'aria-label': 'View name' });
  const saveNote = el('span', { class: 'dim' });
  kids.push(el('div', { class: 'row-actions' }, nameIn, el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    const name = nameIn.value.trim();
    if (!name) { saveNote.textContent = 'Give it a name first.'; return; }
    const id = Array.from({ length: 12 }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
    try {
      const r = await postJson('/api/views/save', { id, name, spec: exploreSpec });
      savedViews = [r.view].concat(savedViews || []);
      redraw();
    } catch (e) { saveNote.textContent = 'Couldn\'t save the view. Try again.'; saveNote.title = 'Details: ' + e.message; }
  } }, 'Save view'), saveNote));

  // The result.
  const res = X.explore(all, spec, ctx);
  const pct = x => Math.round(x * 100) + '%';
  const num = x => x == null ? '—' : Math.round(x).toLocaleString(PantheonFormat.locale());
  // (2026-12-25) Kills and downs only when some mission here has them, each with how many missions it rests on.
  const fought = res.rows.some(r => r.killMissions || r.downMissions);
  const heads = ['', 'Missions', 'Time', 'Average', 'Fastest', 'Succeeded', 'Credits per hour'].concat(spec.rewardKey ? ['Reward gained', 'Per hour'] : []).concat(fought ? ['Your kills', 'Kills per hour', 'Your downs'] : []).concat(['XP from own use', 'Rewards counted']);
  const t = el('table', { class: 'data' }, el('tr', {}, ...heads.map(h => el('th', {}, h || (spec.groupBy ? X.FIELDS[spec.groupBy].label : '')))));
  for (const r of res.rows.slice(0, 200)) {
    const cells = [r.label, r.count + ' (' + pct(r.share) + ')', spanLabel(r.timeMs), spanLabel(r.avgMs), spanLabel(r.bestMs), pct(r.successRate), num(r.creditsPerHour)];
    if (spec.rewardKey) cells.push(r.rewardMissions ? num(r.rewardTotal) : '—', r.rewardMissions ? num(r.rewardPerHour) + ' (' + r.rewardMissions + ')' : '—');
    if (fought) cells.push(r.killMissions ? (r.killsAbout ? '~' : '') + num(r.kills) + ' (' + r.killMissions + ')' : '\u2014', num(r.killsPerHour),
      r.downMissions ? (r.downsAtLeast ? 'at least ' : '') + num(r.downs) + ' (' + r.downMissions + ')' : '\u2014');
    cells.push(num(r.ownXp), r.snapshots.full + ' of ' + r.count + (r.snapshots.shared ? ' (+' + r.snapshots.shared + ' together)' : ''));
    t.append(el('tr', {}, ...cells.map(c => el('td', {}, String(c)))));
  }
  kids.push(el('p', {}, res.total + PantheonFormat.word(res.total, ' mission', ' missions') + (res.rows.length > 1 ? ' in ' + res.rows.length + ' groups' : '') + '.'),
    el('div', { class: 'table-wrap' }, t));
  kids.push(plainDetails('lachesis.explore', 'How we worked it out',
    el('p', { class: 'dim' }, '"Rewards counted" is how many missions in the row had an inventory check of their own before and after; "together" ones were counted with the missions next to them.'),
    el('p', { class: 'dim' }, 'A reward per hour uses only missions with their own inventory checks (their number is in brackets); missions counted together are left out of it.'),
    fought ? el('p', { class: 'dim' }, 'Kills and downs are yours, and only from the missions where Pantheon knows them (their number is in brackets). A squad\'s kills are left out when yours can\'t be told apart. "~" is a count that may be a little off.') : null));
  return el('section', { class: 'card section' }, ...kids);
}

function renderLachesis() {
  const parts = [el('h1', {}, 'Lachesis'), el('p', { class: 'lead' }, 'Your missions: what you played, how long it took, what you used and what you earned.')];
  const raw = accountMissions || [];
  const all = correctedMissions(raw);   // R146: gains the drop tables place elsewhere are not the missions'
  // (s53, audit N8) Missions are kept for the account that played them.
  if (!account) parts.push(noAccountLine('No account loaded. Missions are kept for the account that played them.'));
  if (!all.length) {
    // (2026-12-19, polish pass) With tracking off, its switch is here too (Muninn's, the same setting), not only named.
    // (2026-12-19, polish pass 3) Before the helper has said whether tracking is on, neither "off" nor "nothing yet".
    parts.push(accountPlay == null && !accountPlayAsked ? el('p', { class: 'dim', 'data-play-reading': '1' }, 'Reading the mission records\u2026')
      : accountPlay && accountPlay.setting === 'on' ? el('p', { class: 'dim' }, 'No missions recorded yet. Play a mission and it shows here within a minute.')
      : el('p', { class: 'dim' }, 'Mission tracking is off. Turn it on to start recording missions. ', missionTrackingOnButton()));
    return parts;
  }
  const P = PantheonPlay, v = lachesisView;
  // Filters
  const opt = (value, label, cur) => el('option', Object.assign({ value }, cur === value ? { selected: '' } : {}), label);
  const pick = (key, label, options) => {
    const s = el('select', { class: 'field', 'aria-label': label }, ...options.map(([val, text]) => opt(val, text, v[key])));
    s.onchange = () => { lachesisView[key] = s.value; lachesisView.listed = 100; show('lachesis'); };
    return el('label', { class: 'dim' }, label + ' ', s);
  };
  const types = [...new Set(all.map(m => m.missionType).filter(Boolean))].sort();
  const filters = el('div', { class: 'row-actions' },
    pick('period', 'When', [['all', 'All time'], ['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days']]),
    pick('steelPath', 'Mode', [['', 'Both'], ['no', 'Normal'], ['yes', 'Steel Path']]),
    pick('squad', 'Squad', [['', 'Both'], ['solo', 'Solo'], ['squad', 'In a squad']]),
    pick('type', 'Mission type', [['', 'All types']].concat(types.map(t => [t, missionTypeLabel(t) || t]))), clearSelection('lachesis'));
  const since = v.period === 'all' ? 0 : Date.now() - Number(v.period) * 86400000;
  const ms = P.filter(all, { sinceMs: since, steelPath: v.steelPath === '' ? null : v.steelPath === 'yes', squad: v.squad || null, type: v.type || null });

  // Last mission
  const last = P.newest(all);
  if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.remember('lachesis', { numbers: [{ what: 'Missions shown', value: ms.length }, { what: 'Missions recorded', value: all.length },
    { what: 'Last mission', value: [missionPlace(last), missionTypeLabel(last.missionType) || '', last.outcome || 'not finished'].filter(Boolean).join(', ') }] });
  const invLedger = PantheonAudit.invasionLedger(raw);
  const lastRows = [
    ['Where', missionPlace(last)], ['Type', (missionTypeLabel(last.missionType) || '—') + ' · ' + spTag(last) + (last.invasion ? '' : ruleSetTag(last)) + (last.maxWaves ? ' · up to ' + last.maxWaves + ' rounds' : '') + (missionKindText(last, invLedger) ? ' · ' + missionKindText(last, invLedger) : '')],
    ['When', formatLocal(last.startedAt)], ['How long', spanLabel(last.durationMs) + (last.inMissionMs ? ' (' + spanLabel(last.inMissionMs) + ' in the mission)' : '')],
    // (2026-12-19, polish pass 3) "Succeeded", "Not finished": capitalised as the other values in the column.
    ['Outcome', lachesisOutcome(last.outcome) + (last.extractAt && last.startedAt && last.extractAt > last.startedAt ? ' · extracted after ' + spanLabel(last.extractAt - last.startedAt) : '')], ['Squad', P.isSolo(last) ? 'Solo' : 'Up to ' + last.squadMax + ' players'],
    ['Loadout', presetText(last)],
    ['Reward', [last.outcome === 'succeeded' ? fixedRewardText(last) : '', last.creditsReward ? last.creditsReward.toLocaleString(PantheonFormat.locale()) + ' credits' : '', last.standingXp ? last.standingXp.toLocaleString(PantheonFormat.locale()) + ' standing' : ''].filter(Boolean).join(' · ') || '—'],
    ['Enemies', factionLabel(last.faction) + (last.enemyLevels && last.enemyLevels.min != null ? ' · level ' + last.enemyLevels.min + '–' + last.enemyLevels.max : '')]
  ];
  // (s58, plan 40) What the objective came to (Defense waves, Disruption conduits, Spy vaults), from EE.log.
  const lastObjective = P.objectiveText(last.objective, true, last.outcome, missionObjectiveExtra(last));
  if (lastObjective) lastRows.splice(5, 0, ['Objective', lastObjective]);
  const lastCh = changeLines(last.changes, 20);
  const lastBoost = missionBoostCell(last, 'full');   // (s57) whether the haul was boosted, and by what
  if (lastBoost) lastRows.push(['Boosted', lastBoost]);
  const lastTrail = typeof lachesisTrailRow === 'function' ? lachesisTrailRow(last) : null;   // (plan 55) where you went
  if (lastTrail) lastRows.push(lastTrail);
  if (last.confidence && last.confidence !== 'no-snapshot') {
    lastRows.unshift([last.confidence === 'shared-window' ? 'Earned (together with the missions next to it)' : 'Earned', lastCh.gained.length ? changeChips(lastCh.gained, 20) : 'nothing']);
    if (last.notFromMission) lastRows.push(['Probably not from this mission', el('div', {}, el('ul', { class: 'plain' }, ...last.notFromMission.map(i => rewardCallItem(last, i, 'moved'))),
      el('span', { class: 'dim', 'aria-description': 'Earned between the same two inventory checks, but you bought them, or DE\'s drop tables place them elsewhere.' + (last.noTable ? ' DE lists no drop table for this node, so this rests on where the item does drop.' : '') },
        last.notFromMission.some(i => !i.called) ? 'They came from somewhere else, so they\'re left out of this mission\'s rewards.' : 'Left out because you said so.'))]);
    // R146 option 3: gains on no drop table at all, kept out of the totals until you say where they came from.
    if (last.unclear) lastRows.push(['Where did this come from?', el('div', {}, el('ul', { class: 'plain' }, ...last.unclear.map(i => rewardCallItem(last, i, 'unclear'))),
      el('span', { class: 'dim', 'aria-description': 'It may have been crafted, bought or traded in between, or be a quest, junction, invasion, Lich or event reward.' }, 'It isn\'t on any drop table. Not counted until you say.'))]);
    if (last.calledMission) lastRows.push(['From this mission (you said)', el('ul', { class: 'plain' }, ...last.calledMission.map(i => rewardCallItem(last, i, 'called')))]);
    if (rewardCallNote) lastRows.push(['', rewardCallNote]);
    if (lastCh.spent.length) lastRows.push(['Spent or used up', changeChips(lastCh.spent, 20)]);
    if (auditIndex) {
      // The check is on the gains as read, before anything was moved out.
      const rawLast = raw.find(m => m.id === last.id) || last;
      const w = PantheonAudit.windowsOf(raw).find(x => x.missions.includes(rawLast));
      if (w) {
        const a = PantheonAudit.auditWindow(auditIndex, { missions: w.missions, changes: w.changes, nameOf: auditNameOf, nodeOf: auditNodeOf, owed: invLedger.byWindow.get(w.key), bought: PantheonAudit.boughtIn(w.snapshots, ledgerPurchases()) });
        lastRows.push(['Drop table check', el('div', {}, a.explained + ' of ' + a.considered + ' rewards match the drop tables' + (a.low ? '. Mostly unexplained, so left out of rates.' : '.'),
          plainDetails('lachesis.lastaudit', 'Details', el('p', { class: 'dim' }, auditText(a))))]);
      }
    }
  }
  const lastUsed = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Slot'), el('th', {}, 'Item'), el('th', {}, 'XP gained'), el('th', {}, 'XP from its own use')));
  const u = last.usage || {};
  for (const e of last.used || []) {
    const own = e.slot === 'SUIT_SLOT' ? u.abilityOnly : (u.weaponKills && u.weaponKills[e.itemId] != null ? u.weaponKills[e.itemId] : null);
    lastUsed.append(el('tr', {}, el('td', {}, SLOT_LABEL[e.slot] || e.slot), el('td', {}, itemNameById(e.itemId, e.slot)), el('td', {}, (e.xp || 0).toLocaleString(PantheonFormat.locale())),
      el('td', {}, /^SPECIAL_/.test(e.slot) ? 'same as the Warframe' : own == null ? '—' : Math.max(0, own).toLocaleString(PantheonFormat.locale()))));
  }
  // (Redesign, s57) The last mission's facts as small cards, and what each thing you took earned as bars.
  const usedBars = typeof PantheonCharts !== 'undefined' && (last.used || []).length ? PantheonCharts.bars((last.used || []).map(e => ({ label: itemNameById(e.itemId, e.slot) + ' (' + (SLOT_LABEL[e.slot] || e.slot) + ')', value: e.xp || 0, text: (e.xp || 0).toLocaleString(PantheonFormat.locale()) + ' XP' })), { label: 'XP each thing gained' }) : null;
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Last mission'), typeof missionCard === 'function' ? missionCard(last) : null,
    typeof missionGroupCard === 'function' ? missionGroupCard(last) : null,   // (2026-12-26) the other missions of its Archimedea, Archon Hunt or sortie
    el('div', { class: 'figures' }, ...lastRows.map(([k, val]) => el('div', { class: 'figure' + (val && val.nodeType ? ' figure-wide' : '') }, el('div', { class: 'figure-name' }, k), el('div', { class: 'figure-value lach-fact' }, val)))),
    el('p', { class: 'dim' }, rewardNote(last)),
    el('h3', {}, 'What you used'), usedBars || el('div', { class: 'table-wrap' }, lastUsed), usedBars ? plainDetails('lachesis.usedTable', 'As a table, with the XP from its own use', el('div', { class: 'table-wrap' }, lastUsed)) : null,
    typeof missionRadio === 'function' ? missionRadio(last) : null,   // (2026-12-28) who said what on the radio, and when
    plainDetails('lachesis.used', 'How we worked it out', el('p', { class: 'dim' }, 'Every equipped weapon gets an even share of squad and ability XP, so only XP from its own kills shows it was used. For the Warframe it is the XP from its abilities.'))));

  if (!ms.length) { parts.splice(-1, 0, filters, el('p', { class: 'dim' }, 'No missions match these filters.')); return parts; }

  // Totals and solo/squad
  const t = P.totals(ms), ss = P.soloSquad(ms), whole = n => n.toLocaleString(PantheonFormat.locale());
  // (Redesign, s57) The summary as pictures: missions and time, a ring of how many succeeded, solo against squad as
  // one bar, the Steel Path share; the words stay under them.
  const C0 = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Summary'),
    el('div', { class: 'hero' },
      el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Missions'),
        el('div', { class: 'ebisu-left' }, C0 ? C0.scoreRing(t.succeeded, t.count || 1, { size: 84, text: Math.round(t.succeeded / Math.max(1, t.count) * 100) + '%', label: 'succeeded', colour: 'var(--ok)' }) : null,
          el('div', {}, el('div', { class: 'hero-num' }, el('b', {}, whole(t.count)), el('span', {}, spanLabel(t.timeMs) + ' in all')),
            el('div', { class: 'hero-sub' }, whole(t.steelPath) + ' Steel Path (' + Math.round(t.steelPath / Math.max(1, t.count) * 100) + '%) \u00b7 ' + t.credits.toLocaleString(PantheonFormat.locale()) + ' credits from rewards')))),
      el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Solo and in a squad'),
        C0 ? C0.stackedBar([{ label: 'Solo', value: ss.solo.count }, { label: 'Squad', value: ss.squad.count }], { label: 'Solo and squad missions' }) : null,
        el('div', { class: 'hero-sub' }, 'Average time: solo ' + spanLabel(ss.solo.avgMs) + ', in a squad ' + spanLabel(ss.squad.avgMs) + '. Preferred type: ' + (missionTypeLabel(P.preferredType(ms)) || '\u2014') + '.'))),
    el('p', { class: 'dim' }, whole(t.count) + PantheonFormat.word(t.count, ' mission · ', ' missions · ') + spanLabel(t.timeMs) + ' · ' + whole(t.succeeded) + ' succeeded · ' + whole(t.steelPath) + ' Steel Path · ' + t.credits.toLocaleString(PantheonFormat.locale()) + ' credits from rewards' + (t.alerts ? ' · ' + t.alerts + PantheonFormat.word(t.alerts, ' alert', ' alerts') : '')),
    staysDetails(accountStays),
    ...(Object.keys(t.fixedItems).length ? [el('p', {}, 'From alert and fixed rewards: ' + Object.entries(t.fixedItems).map(([k, n]) => n.toLocaleString(PantheonFormat.locale()) + ' ' + itemTypeName(k)).join(', '))] : []),
  ));

  // Rewards (P2): only missions with their own snapshots are added up; shared windows are listed apart.
  const rw = P.rewards(ms);
  const fullPairs = {};
  for (const [k, n] of Object.entries(rw.full)) fullPairs[k] = [0, n];
  const fullCh = changeLines(fullPairs, 30);
  const rwKids = [el('h2', {}, 'Rewards'),
    // Plan 22 (s50): what was earned and spent as chips with their pictures, not as a run of text.
    el('p', {}, rw.fullCount ? 'Earned over ' + whole(rw.fullCount) + PantheonFormat.word(rw.fullCount, ' mission: ', ' missions: ') : 'No rewards counted yet. They count once AlecaFrame checks your inventory before and after a mission.',
      rw.fullCount ? (fullCh.gained.length ? changeChips(fullCh.gained, 30) : 'nothing') : null),
    ...(fullCh.spent.length ? [el('p', {}, 'Spent or used up: ', changeChips(fullCh.spent, 30))] : [])];
  for (const w of rw.windows.slice(0, 10)) {
    const wc = changeLines(w.changes, 12);
    rwKids.push(el('p', {}, formatLocal(w.before) + ' → ' + formatLocal(w.after) + ' (' + w.missions + ' missions together): ', wc.gained.length ? changeChips(wc.gained, 12) : 'nothing'));
  }
  const moved = movedOutTotals(ms);
  if (moved.length) rwKids.push(el('p', {}, 'Left out because they came from somewhere else: ' + movedText(moved) + '.'));
  const toSort = unclearGains(ms);
  if (toSort.length) rwKids.push(el('p', {}, toSort.length + PantheonFormat.word(toSort.length, ' reward is', ' rewards are') + ' waiting for you to say where ' + PantheonFormat.word(toSort.length, 'it', 'they') + ' came from (below).'));
  rwKids.push(plainDetails('lachesis.rewards', 'How we worked it out', el('p', { class: 'dim' }, 'Rewards come from AlecaFrame\'s inventory checks before and after each mission, so trades and crafting in between show up too. What you bought from a vendor is left out where the game\'s log shows it. '
    + 'Where AlecaFrame didn\'t check between missions, their rewards are shown together, never split. '
    + (moved.length ? 'Things left out were earned between the same inventory checks, but you bought them, or DE\'s drop tables place them elsewhere (a relay, a bounty, another node). ' : '')
    + (rw.noSnapshot ? rw.noSnapshot + PantheonFormat.word(rw.noSnapshot, ' mission has', ' missions have') + ' no inventory check around it.' : ''))));
  parts.push(el('section', { class: 'card section' }, ...rwKids));

  // R146 option 3: every unclear gain, newest mission first, with the buttons to sort it.
  if (toSort.length) {
    const list = el('ul', { class: 'plain' });
    for (const { m, i } of toSort.slice(0, 40)) {
      const li = rewardCallItem(m, i, 'unclear');
      li.prepend(el('span', { class: 'dim' }, formatLocal(m.startedAt) + ' · ' + missionPlace(m) + (m.confidence === 'shared-window' ? ' (counted together)' : '') + ': '));
      list.append(li);
    }
    parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Where did these come from?'),
      el('p', { class: 'dim', 'aria-description': 'Pantheon can\'t tell whether a mission gave them (a quest, junction, invasion, Lich or event reward) or they came from crafting, buying or trading in between.' }, 'These aren\'t on any drop table. Say whether the mission gave them, and Pantheon remembers.'),
      list, toSort.length > 40 ? el('p', { class: 'dim' }, '…and ' + (toSort.length - 40) + ' more.') : '', rewardCallNote ? el('p', { role: 'status' }, rewardCallNote) : ''));
  }

  // Layer 5: what the log reading corrected by itself and what it could not settle (the missions' checks).
  const checkCard = missionChecksSection(raw);   // last on its tab: the player's missions come first

  // Reward audit (P2.5): every gain checked against DE's own drop tables. While they are missing, the reason stands
  // under the same heading: a line without one is on every tab of the page (sectionsToTabs).
  const checkWaits = text => el('section', { class: 'card section' }, el('h2', {}, 'How sure are these rewards?'), el('p', { class: 'dim', role: 'status' }, text));
  if (auditIndex) {
    // Checked on the gains as read: what was moved out of the rewards (R146) still shows here as not explained.
    const asRead = ms.map(m => m.changesAsRead ? Object.assign({}, m, { changes: m.changesAsRead }) : m);
    const la = PantheonAudit.auditLedger(auditIndex, asRead, auditNameOf, auditNodeOf, ledgerPurchases());
    const pct = x => Math.round(x * 100) + '%';
    const akids = [el('h2', {}, 'How sure are these rewards?'),
      la.windows && typeof PantheonCharts !== 'undefined' ? PantheonCharts.scoreRing(Math.round(la.share * 100), 100, { size: 72, text: pct(la.share), label: 'match the drop tables', colour: 'var(--ok)' }) : null,
      el('p', {}, la.windows ? pct(la.share) + ' of your rewards match the drop tables.' + (la.low ? ' ' + la.low + PantheonFormat.word(la.low, ' mission is', ' missions are') + ' mostly unexplained, so left out of rates.' : '') : 'Nothing to check yet: no mission here has an inventory check.')];
    const details = [];
    if (la.windows) details.push(el('p', { class: 'dim' }, pct(la.share) + ' of ' + la.considered + ' gains explained over ' + la.windows + PantheonFormat.word(la.windows, ' mission or group of missions counted together', ' missions and groups of missions counted together')
      + (la.noTable ? '; ' + la.noTable + ' on nodes DE lists no table for' : '') + (la.steelPathMismatch ? '; ' + la.steelPathMismatch + ' with Steel Essence in a run not marked Steel Path' : '') + '.'));
    if (la.byType.length) {
      const at = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Type'), el('th', {}, 'Missions'), el('th', {}, 'Explained')));
      for (const r of la.byType) at.append(el('tr', {}, el('td', {}, r.type === 'shared window' ? 'Counted together' : (missionTypeLabel(r.type) || r.type)), el('td', {}, String(r.windows)), el('td', {}, r.considered ? pct(r.share) + ' (' + r.explained + '/' + r.considered + ')' : '—')));
      details.push(el('div', { class: 'table-wrap' }, at));
    }
    if (la.unexplained.length) details.push(el('h3', {}, 'Not explained by the missions'), el('ul', {}, ...la.unexplained.slice(0, 20).map(u =>
      el('li', {}, u.name + ' ×' + u.total.toLocaleString(PantheonFormat.locale()) + (u.times > 1 ? ' (' + u.times + ' times)' : '') + ': ' + (u.where ? 'drops elsewhere: ' + u.where : 'on no drop table (crafted, bought, traded or a login reward?)')))));
    const cmp = communityDrops ? PantheonAudit.compareWithCommunity(auditIndex, communityDrops) : null;
    details.push(el('p', { class: 'dim' }, 'Checked against DE\'s drop tables of ' + (auditIndex.lastUpdate || 'unknown date') + ' (' + auditIndex.titles.missionRewards.length + ' mission tables'
      + (cmp ? '; the community copy lacks ' + cmp.missing.length + ' of them' : '') + '). Enemy drops are matched to any enemy, not yet only the mission\'s faction; endless rotations are not yet checked against time played.'
      + (la.unnamed.length ? ' ' + la.unnamed.length + ' gained item' + PantheonFormat.word(la.unnamed.length, ' has', 's have') + ' no name in the game data and ' + PantheonFormat.word(la.unnamed.length, 'is', 'are') + ' left out.' : '')));
    akids.push(plainDetails('lachesis.audit', 'Details', ...details));
    parts.push(el('section', { class: 'card section' }, ...akids));
  } else if (lazyDeDropsThere() && lazyState('audit') === 'reading') {
    // (bug hunt 4) DE's drop tables are there and being read: not "not downloaded yet".
    parts.push(checkWaits('Reading DE\'s drop tables to check the rewards…'));
  } else if (lazyDeDropsThere() && lazyState('audit') === 'failed') {
    parts.push(checkWaits('Couldn\'t read DE\'s drop tables, so rewards aren\'t checked. They are read again when you open this page.'));
  } else {
    parts.push(checkWaits('Drop tables aren\'t downloaded yet, so rewards aren\'t checked. Mímir downloads them with the game data.'));
  }

  parts.push(renderExplorer(all));

  // By mission type
  const bt = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Type'), el('th', {}, 'Played'), el('th', {}, 'Normal / Steel Path'), el('th', {}, 'Solo / squad'), el('th', {}, 'Succeeded'), el('th', {}, 'Average time')));
  for (const r of P.byType(ms)) bt.append(el('tr', {}, el('td', {}, missionTypeLabel(r.type) || r.type), el('td', {}, String(r.count)), el('td', {}, r.normal + ' / ' + r.steelPath),
    el('td', {}, r.solo + ' / ' + r.squad), el('td', {}, String(r.succeeded)), el('td', {}, spanLabel(r.avgMs))));
  // (Redesign, s57) Each type as a bar of normal and Steel Path missions; the table (solo / squad, succeeded, time) under a box.
  const typeRows = P.byType(ms);
  const typeChart = typeof PantheonCharts !== 'undefined' && typeRows.length ? PantheonCharts.stackedBars(typeRows.slice(0, 15).map(r => ({ label: missionTypeLabel(r.type) || r.type, parts: [{ label: 'Normal', value: r.normal }, { label: 'Steel Path', value: r.steelPath }] })), { label: 'Missions by type' }) : null;
  // (s58, plan 40) Objectives per mode, from EE.log's mission scripts (missions read before 0.1.25 have none).
  // Kept apart by squad size (the owner's choice, s58): bigger squads face more enemies.
  const runs = n => n + ' run' + PantheonFormat.s(n);
  const objGroups = P.objectivesBySquad(ms).map(g => {
    const obj = g.obj, objLines = [];
    if (obj.defense) objLines.push('Defense: best wave ' + obj.defense.bestWave + ', ' + obj.defense.avgWave + ' on average over ' + runs(obj.defense.runs));
    if (obj.disruption) objLines.push('Disruption: ' + obj.disruption.held + ' of ' + obj.disruption.started + ' conduits held (' + Math.round(100 * obj.disruption.held / Math.max(1, obj.disruption.started)) + '%) over ' + runs(obj.disruption.runs) + (obj.disruption.bestScore != null ? ', best score ' + obj.disruption.bestScore : ''));
    if (obj.cascade) objLines.push('Void Cascade: best ' + obj.cascade.bestPillars + ' pillars used over ' + runs(obj.cascade.runs));
    for (const [type, e] of Object.entries(obj.endless || {})) objLines.push((missionTypeLabel(type) || type) + ': ' + e.rewards + ' rewards over ' + runs(e.runs) + ', best ' + e.bestRewards + ' in one run');
    if (obj.spy) objLines.push('Spy: ' + obj.spy.cracked + ' of ' + obj.spy.vaults + ' vaults cracked' + (obj.spy.failed ? ', ' + obj.spy.failed + ' failed' : '') + ' over ' + runs(obj.spy.runs));
    return el('div', {}, el('h4', {}, g.label), el('ul', { class: 'plain' }, ...objLines.map(t => el('li', {}, t))));
  });
  const objBox = objGroups.length ? el('div', {}, el('h3', {}, 'Objectives'), ...objGroups,
    el('p', { class: 'dim' }, 'From the game\'s log, on missions you hosted, kept apart by squad size since bigger squads face more enemies. Missions read before this version have none.')) : null;
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'By mission type'), typeChart, typeChart ? plainDetails('lachesis.typeTable', 'As a table, with solo, squad, succeeded and average time', el('div', { class: 'table-wrap' }, bt)) : el('div', { class: 'table-wrap' }, bt), objBox));

  // Usage
  const ut = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Item'), el('th', {}, 'Slot'), el('th', {}, 'Missions'), el('th', {}, 'XP from own use'), el('th', {}, 'XP in all')));
  for (const r of P.usage(ms).slice(0, 30)) ut.append(el('tr', {}, el('td', {}, itemNameById(r.itemId, r.slot)), el('td', {}, SLOT_LABEL[r.slot] || r.slot), el('td', {}, String(r.missions)),
    el('td', {}, r.ownXp.toLocaleString(PantheonFormat.locale())), el('td', {}, r.totalXp.toLocaleString(PantheonFormat.locale()))));
  // (Redesign, s57) The things you took most often as bars of missions, with their XP beside them.
  const useRows = P.usage(ms).slice(0, 15);
  const useChart = typeof PantheonCharts !== 'undefined' && useRows.length ? PantheonCharts.bars(useRows.map(r => ({ label: itemNameById(r.itemId, r.slot) + ' (' + (SLOT_LABEL[r.slot] || r.slot) + ')', value: r.missions, text: r.missions + PantheonFormat.word(r.missions, ' mission', ' missions') + ' \u00b7 ' + r.ownXp.toLocaleString(PantheonFormat.locale()) + ' XP from its own use' })), { label: 'What you used most' }) : null;
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'What you used most'), useChart, useChart ? plainDetails('lachesis.useTable', 'As a table', el('div', { class: 'table-wrap' }, ut)) : el('div', { class: 'table-wrap' }, ut)));

  // Loadouts per mission type
  const lt = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Type'), el('th', {}, 'Loadout'), el('th', {}, 'Missions'), el('th', {}, 'Steel Path')));
  for (const g of P.loadoutsByType(ms, accountPresets())) for (const lo of g.loadouts.slice(0, 3)) lt.append(el('tr', {}, el('td', {}, missionTypeLabel(g.type) || g.type),
    el('td', {}, (lo.match ? lo.match.name + (lo.match.how === 'recorded' ? '' : lo.match.how === 'gear' ? ' (by gear)' : ' (closest)') : 'No saved loadout') + ': ' + lo.parts.map(p => itemNameById(p.itemId, p.slot)).join(' · ')), el('td', {}, String(lo.count)), el('td', {}, String(lo.steelPath))));
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Loadouts per mission type'), el('div', { class: 'table-wrap' }, lt),
    plainDetails('lachesis.loadouts', 'How we worked it out', el('p', { class: 'dim' }, 'A loadout name comes from the inventory check of the mission when it recorded the loadout you had on. Where it didn\'t (missions from before Pantheon recorded loadouts, or the active loadout was another), the gear you used is matched against your saved loadouts as they are now: "by gear" means the same Warframe and weapons, "closest" the same Warframe with some weapons different.'))));
  const bp = P.byPreset(ms, accountPresets());
  if (bp.length) {
    const pt = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Loadout'), el('th', {}, 'Missions'), el('th', {}, 'Time'), el('th', {}, 'Mission types')));
    for (const r of bp.slice(0, 20)) pt.append(el('tr', {}, el('td', {}, r.preset), el('td', {}, String(r.count)), el('td', {}, spanLabel(r.timeMs)),
      el('td', {}, Object.entries(r.types).sort((a, b) => b[1] - a[1]).map(([k, n]) => (missionTypeLabel(k) || k) + ' ' + n).join(', '))));
    parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Loadouts you play'), el('div', { class: 'table-wrap' }, pt)));
  }

  // Mission list. (2026-12-18, the owner: the relic rewards "with a copy in that mission's row afterwards") A mission
  // whose reward screens the helper read shows each one's pick; the column is there only when some mission has one.
  const relicCell = m => {
    const from = Number(m.startedAt) || 0, to = Number(m.endedAt) || (from + (Number(m.durationMs) || 0));
    const reads = (relicReadsKept || []).filter(r => r && (r.rewards || []).length && Number(r.round) >= from && Number(r.round) <= to + 60000).reverse();
    if (!reads.length) return null;
    const val = w => [w.plat != null ? w.plat + 'p' : '', w.ducats != null ? w.ducats + 'd' : ''].filter(Boolean).join(' ');
    const pickOf = r => r.rewards && r.rewards[r.pick] ? r.rewards[r.pick] : null;
    const text = reads.map(r => { const k = pickOf(r); return k ? k.name + (val(k) ? ' (' + val(k) + ')' : '') : (r.rewards || []).length + ' rewards'; }).join('; ');
    const title = reads.map((r, i) => 'Round ' + (i + 1) + ': ' + (r.rewards || []).map((w, j) => (j === r.pick ? '> ' : '') + w.name + (val(w) ? ' ' + val(w) : '')).join(', ')).join('\n');
    return el('td', { title: title + '\n(Read off each reward screen; > marks the suggested pick.)' }, (reads.length > 1 ? reads.length + ' rounds, picks: ' : 'Pick: ') + text);
  };
  // (2026-12-26, the owner: the three missions of an Archimedea, an Archon Hunt or a sortie "kept together as a group")
  // They stand together under one heading, where the newest of them would; each keeps its own row.
  // (2026-12-26) 100 at first, then as many more each time: the maps of 300 missions are kept, and each opens from its row.
  const most = v.listed || 100;
  const listRows = typeof missionGroups === 'function' && typeof PantheonMissionGroups !== 'undefined' ? PantheonMissionGroups.rows(ms, missionGroups().byId, most) : ms.slice(0, most).map(m => ({ mission: m }));
  const listed = listRows.flatMap(r => r.missions || [r.mission]);
  const relicCol = listed.some(m => relicCell(m));
  // (2026-12-25) The kills as the game counted them (the growth of the account's profile over the mission), where known.
  const killCell = m => {
    const k = killGames[m.id];
    if (!k) return null;
    return el('td', { title: (k.exact ? 'The game\'s own count, from your profile before and after.' : 'From the game\'s own count for several missions together, shared out by the enemies each one made.') + (k.own ? ' Your own kills, not the squad\'s.' : '') },
      (k.exact ? '' : '~') + Number(k.kills).toLocaleString(PantheonFormat.locale()) + (k.own ? ' yours' : ''));
  };
  const killCol = listed.some(m => killGames[m.id]);
  // (2026-12-25) The missions whose map is kept (the newest 300, and all of the last week): a button opens it, with the playback.
  const mapOf = typeof lachesisTrailMaps === 'function' ? lachesisTrailPairs(all, lachesisTrailMaps(last)) : {};
  const mapCol = listed.some(m => mapOf[m.startedAt]);
  const mt = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'When'), mapCol ? el('th', {}, 'Map') : null, el('th', {}, 'Where'), el('th', {}, 'Type'), el('th', {}, 'Mode'), el('th', {}, 'Squad'), el('th', {}, 'Time'), el('th', {}, 'Outcome'), el('th', {}, 'Objective'), el('th', {}, 'Credits'), el('th', {}, 'Earned'), el('th', {}, 'Boosted'), killCol ? el('th', {}, 'Kills') : null, relicCol ? el('th', {}, 'Relic rewards') : null));
  const listRow = (m, g) => el('tr', g ? { class: 'mission-group-part' } : {}, el('td', {}, formatLocal(m.startedAt), g && missionGroupStep(g, m) ? el('div', { class: 'dim' }, missionGroupStep(g, m)) : null), mapCol ? el('td', {}, lachesisTrailButton(m, mapOf) || '\u2014') : null, el('td', {}, missionPlace(m)), el('td', {}, missionTypeLabel(m.missionType)),
    el('td', {}, spTag(m)), el('td', {}, P.isSolo(m) ? 'Solo' : String(m.squadMax)), el('td', {}, spanLabel(m.durationMs)), el('td', {}, m.outcome ? lachesisOutcome(m.outcome) : '—'), el('td', { 'aria-description': P.objectiveText(m.objective, true, m.outcome, missionObjectiveExtra(m)) }, P.objectiveText(m.objective, false, m.outcome, missionObjectiveExtra(m)) || '—'), el('td', {}, m.creditsReward ? m.creditsReward.toLocaleString(PantheonFormat.locale()) : '—'),
    el('td', {}, m.confidence === 'full' ? (changeLines(m.changes, 3).gainedText || 'nothing') : m.confidence === 'shared-window' ? 'together with ' + ((m.windowMissions || 2) - 1) + ' other mission' + ((m.windowMissions || 2) > 2 ? 's' : '') : '—'),
    el('td', {}, missionBoostCell(m, 'icons') || '—'), killCol ? (killCell(m) || el('td', {}, '\u2014')) : null, relicCol ? (relicCell(m) || el('td', {}, '\u2014')) : null);
  for (const r of listRows) {
    if (r.group) mt.append(missionGroupHeading(r.group, r.missions, mt.rows[0].cells.length), ...r.missions.map(m => listRow(m, r.group)));
    else mt.append(listRow(r.mission, null));
  }
  parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Missions' +(ms.length > listed.length ? ' (newest ' + listed.length + ' of ' + ms.length + ')' : '')), el('div', { class: 'table-wrap' }, mt),
    ms.length > listed.length ? el('button', { class: 'btn btn-quiet grow-more', type: 'button', onclick: () => { lachesisView.listed = most + 100; show('lachesis'); } }, 'Show more missions') : null));
  if (typeof lachesisReplaySection === 'function') parts.push(lachesisReplaySection(all, last));   // the last week's maps, each with its playback
  // (2026-12-12) The enemies each mission made (from the game's log, since 0.1.79) and what they can drop, for the
  // mission picked (the newest by default); the same tables as Heimdall's (heimdall.js enemyDropParts).
  const withEnemies = ms.filter(m => m.enemies && Object.keys(m.enemies).length).sort((x, y) => (y.startedAt || 0) - (x.startedAt || 0));
  if (withEnemies.length && typeof enemyDropParts === 'function') {
    const chosen = withEnemies.find(m => m.id === v.enemiesOf) || withEnemies[0];
    const sel = el('select', { class: 'field', 'aria-label': 'Mission' }, ...withEnemies.slice(0, 200).map(m =>
      el('option', Object.assign({ value: m.id }, m === chosen ? { selected: '' } : {}), formatLocal(m.startedAt) + ' · ' + missionPlace(m) + ' · ' + (missionTypeLabel(m.missionType) || '') + (m.steelPath ? ' (Steel Path)' : ''))));
    sel.onchange = () => { lachesisView.enemiesOf = sel.value; show('lachesis'); };
    parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Enemies and drops'), el('label', { class: 'dim' }, 'Mission ', sel),
      chosen.siphons ? el('p', {}, heimdallSiphons(chosen.siphons)) : null,
      ...enemyDropParts(chosen.enemies, { h: 'h3', info: chosen.enemyInfo, onReady: () => { if (current === 'lachesis') show('lachesis'); } })));
  } else parts.push(el('section', { class: 'card section' }, el('h2', {}, 'Enemies and drops'),
    el('p', { class: 'dim' }, 'No mission here has its enemies recorded yet. With mission tracking on, the enemies of each mission you play show here, with what they can drop.')));
  // (s59) The bounties, stage by stage, from the game's log (app/js/bounty-records.js).
  const bountyCount = typeof PantheonBounties !== 'undefined' ? PantheonBounties.bountyRuns(ms).length : 0;
  if (typeof bountySections === 'function') parts.push(...bountySections(ms));
  // Plan 39 (s58): the adversaries met, like the game's Codex list.
  if (typeof adversariesSection === 'function') parts.push(adversariesSection());
  // Plan 22 (s48): the nine cards under five sub-tabs; the filters stay above them.
  if (checkCard) parts.push(checkCard);
  return typeof sectionsToTabs === 'function' ? sectionsToTabs('lachesis', parts, [
    { id: 'last', label: 'Last mission', titles: ['Last mission'] },
    { id: 'replays', label: 'Map replays', titles: ['Map replays'] },
    { id: 'rewards', label: 'Rewards', titles: ['Summary', 'Rewards', 'How sure are these rewards?'], top: filters },
    { id: 'types', label: 'By mission type', titles: ['By mission type', /^Missions/], top: filters, count: ms.length || null },
    { id: 'loadouts', label: 'Loadouts', titles: ['What you used most', 'Loadouts per mission type', 'Loadouts you play'], top: filters },
    { id: 'enemies', label: 'Enemies and drops', titles: ['Enemies and drops'] },
    { id: 'explore', label: 'Explore', titles: ['Explore your missions'] },
    { id: 'bounties', label: 'Bounties', titles: ['Bounty records', /^Bounties played/, 'Bounty stages'], count: bountyCount || null },
    { id: 'adversaries', label: 'Adversaries', titles: ['Adversaries'], count: (account && account.adversaries && account.adversaries.length) || null }]) : parts;
}

// A Warframe's health, shields, armour, energy and sprint speed (plan 20 step 2a, s41) as one line of game numbers.
function frameStatsLine(s) {
  const n = v => Math.round(v).toLocaleString(PantheonFormat.locale());
  return [n(s.health) + ' health', s.shield ? n(s.shield) + ' shields' : 'no shields', n(s.armor) + ' armour',
    s.energy ? n(s.energy) + ' energy' : 'no energy', 'sprint speed ' + Math.round(s.sprint * 100) / 100].join(' · ');
}
// The base stats of a Warframe (a wiki frame entry or a catalogue row: game id first, then name), from DE's game data.
function frameBaseFor(frame) {
  if (typeof PantheonFrameStats === 'undefined' || !frame) return null;
  const list = (gameFiles && gameFiles.ExportWarframes && gameFiles.ExportWarframes.ExportWarframes) || [];
  const e = (frame.id && list.find(x => x.uniqueName === frame.id)) || list.find(x => x.name === frame.name && x.productCategory === 'Suits');
  return e ? PantheonFrameStats.forRow(e) : null;
}
function frameBaseHow(b) {
  const g = b.gains, got = [g.health && '+' + g.health + ' health', g.shield && '+' + g.shield + ' shields', g.armor && '+' + g.armor + ' armour', g.energy && '+' + g.energy + ' energy'].filter(Boolean);
  return el('p', { class: 'dim' }, 'At rank 0, ' + b.name + ' has ' + frameStatsLine(b.rank0) + ' (Digital Extremes\' game data). Rank 30 adds '
    + (got.join(', ') || 'nothing') + '. ' + (b.exception ? b.name + ' is one of the Warframes the WARFRAME Wiki lists as gaining differently from the usual +100 health, +100 shields and +50 energy.'
      : 'That is the usual for most Warframes (WARFRAME Wiki).') + ' Sprint speed never grows with rank, and armour only does for a few Warframes.');
}

// (2026-12-19, resilience) An item page is always drawn: an odd row gets a page saying what is missing, a panel that
// cannot be worked out says so in its place (panelState, blocks.js) and the rest of the page stands; where it drops
// says when the drop tables are still being read or could not be read, instead of "Doesn't drop".
function renderItemDetail(row) {
  const r = row && typeof row === 'object' ? (typeof row.category === 'string' && typeof row.name === 'string' ? row
    : Object.assign({}, row, { category: String(row.category || ''), name: (typeof PantheonCodex !== 'undefined' ? PantheonCodex.display(row.id, row.name).name : String(row.name || 'Unknown item')) })) : null;
  if (!r) return el('section', { class: 'card detail' }, el('h3', {}, 'Unknown item'), panelState({ state: 'empty', text: 'There is nothing to show for this.' }));
  try { return renderItemDetailNow(r); }
  catch (e) {
    return el('section', { class: 'card detail' }, el('h3', {}, r.name), el('p', { class: 'dim' }, r.category),
      panelState({ state: 'error', text: 'Couldn\u2019t draw this item\u2019s page.', detail: e }));
  }
}
// (2026-12-22) What a page says in place of drops when this build's drop tables were never downloaded: that, and the
// button that gets them, never "Doesn't drop" (what: "where it drops", "what it drops").
function dropTablesMissingPanel(what) {
  return panelState({ state: 'empty', text: 'The drop tables for this game build aren\u2019t downloaded, so ' + what + ' isn\u2019t known.',
    retryLabel: 'Update game data now', retry: () => { if (typeof gameDataUpdateNow === 'function') gameDataUpdateNow(); } });
}
// A panel that could not be worked out: its place says so, the page goes on.
function itemPanelProblem(what, e) { return panelState({ state: 'error', text: 'Couldn\u2019t show ' + what + '.', detail: e }); }
function renderItemDetailNow(row) {
  // The picture header (plan 22 step 3, app/js/mimir.js): a mod as its card, an arcane on its device, any other
  // thing's own picture, an enemy's faction emblem.
  const parts = typeof itemHeader === 'function' ? [itemHeader(row)] : [el('h3', {}, row.name), el('p', { class: 'dim', 'aria-description': row.id }, row.category)];
  const how = [];   // "How we worked it out" for this card (plain pages, s38)
  const frameBase = row.category === 'Warframe' && typeof PantheonFrameStats !== 'undefined' ? PantheonFrameStats.forRow(row) : null;
  if (frameBase) {
    parts.push(el('p', {}, el('strong', {}, 'At rank 30, no mods: '), frameStatsLine(frameBase.rank30)));
    how.push(frameBaseHow(frameBase));
  }
  const sources = dropIndex ? PantheonDrops.sourcesFor(dropIndex, row.matchName || row.name) : [];
  // A weapon's own numbers (plan 22 step 3, the rest; app/js/mimir.js).
  if (typeof mimirWeaponNumbers === 'function') { try { parts.push(...mimirWeaponNumbers(row)); } catch (e) { parts.push(itemPanelProblem('its numbers', e)); } }
  if (row.category.startsWith('Enemy')) {
    const s = (row.entry && row.entry.Stats) || {};
    const g = (row.entry && row.entry.General) || {};
    const fac = PantheonDrops.enemyFaction(row.entry);
    const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v).toLocaleString(PantheonFormat.locale()));
    parts.push(el('p', {}, factionBadge(fac.display, 's'), fac.overridden && fac.damageClass !== fac.display ? ' (takes ' + fac.damageClass + ' faction damage)' : null, g.Type ? ' · ' + g.Type : null));
    parts.push(el('p', {}, 'Base level ' + (s.BaseLevel ?? '?') + (s.SpawnLevel != null ? ' (usually met from level ' + s.SpawnLevel + ')' : '') + ' · ' + (num(s.Health) ? num(s.Health) + ' health' : 'health not known') + ' · ' + (num(s.Shield) || 'no') + ' shields · ' + (num(s.Armor) || 'no') + ' armor' + (s.Multis ? ' · ' + [].concat(s.Multis).join(', ') : '')));
    // Weaknesses of its health class, from the wiki's damage-type table.
    const weak = wiki && wiki.damage ? PantheonDrops.factionTable(wiki.damage).get(fac.damageClass) : null;
    if (weak) {
      parts.push(damageChips('Weak to', weak.vulnerable), damageChips('Resists', weak.resistant));
      how.push(el('p', { class: 'dim' }, 'Weak to: takes 1.5× damage. Resists: takes 0.5× damage. From the wiki\'s damage-type table for ' + fac.damageClass + '.'));
    } else if (!wiki || wiki.failed) {
      parts.push(panelState({ state: 'error', text: 'The wiki\u2019s tables couldn\u2019t be read, so its weaknesses aren\u2019t shown.' }));
    } else {
      parts.push(el('p', { class: 'dim' }, 'No weaknesses known.'));
      how.push(el('p', { class: 'dim' }, 'The wiki\'s damage-type table has no entry for ' + fac.damageClass + '.'));
    }
    const where = [].concat(g.Planets || [], g.TileSets || []).filter(Boolean);
    if (where.length) parts.push(el('p', {}, 'Found on ' + where.join(', ') + '.'));
    if (g.Description) parts.push(el('p', { class: 'dim' }, g.Description));
    // (Index plan step 8) What it drops: the same drop tables and name rule Lachesis's mission enemies use
    // (PantheonEnemies.dropsFor over enemyMatcher, heimdall.js), drawn by the same table; each item opens its page.
    if (typeof enemyMatcher === 'function' && typeof PantheonEnemies !== 'undefined') {
      try {
        const match = enemyMatcher(() => { if (typeof current !== 'undefined' && current === 'mimir' && typeof show === 'function') show('mimir'); });
        const drops = match ? PantheonEnemies.dropsFor(match, row.name) : null;
        parts.push(el('h3', {}, 'What it drops'), !match && dropsMissing ? dropTablesMissingPanel('what it drops') : !match ? panelState({ state: 'loading', text: 'Reading the drop tables\u2026' })
          : drops.length ? el('div', { class: 'table-wrap' }, enemyDropTable(drops)) : panelState({ state: 'empty', text: 'The drop tables list nothing for it.' }));
      } catch (e) { parts.push(el('h3', {}, 'What it drops'), itemPanelProblem('what it drops', e)); }
    }
    if (row.entry && row.entry._corrections) {
      const c = row.entry._corrections;
      parts.push(el('p', {}, 'Corrected by Pantheon: ' + Object.entries(c.set).map(([k, v]) => k.split('.').pop().toLowerCase() + ' ' + v).join(', ') + '.'));
      how.push(el('p', { class: 'dim' }, 'Corrected: ' + Object.entries(c.set).map(([k, v]) => k.split('.').pop().toLowerCase() + ' ' + v + (c.was && c.was[k] != null ? ' (wiki table: ' + c.was[k] + ')' : '')).join(', ') + '. ' + c.source));
    }
    how.push(el('p', { class: 'dim' }, 'Source: WARFRAME Wiki (CC BY-NC-SA), Pantheon\'s copy' + (row.wikiKey ? ' (entry "' + row.wikiKey + '")' : '') + '.'));
  }
  const frame = wiki && wiki.abilities ? PantheonAbilities.frameOf(wiki.abilities, row) : null;
  if (frame) parts.push(renderAbilities(frame));
  else if (wiki && wiki.abilities && wiki.abilities.amps && (row.category === 'Amp' || /\/OperatorAmplifiers\//.test(row.id || ''))) {
    // An Amp part: its attacks as the wiki lists them (by game id, else by name).
    const amps = wiki.abilities.amps;
    const name = Object.keys(amps).find(n => row.id && amps[n].id === row.id) || Object.keys(amps).find(n => n.toLowerCase() === String(row.name || '').toLowerCase());
    if (name) parts.push(el('h3', {}, 'As an Amp part'), ampTable([name]));
    // (s58, roadmap [25]) A brace: what it gives the Amp (engine/amp.js BRACES, the wiki's Amp page).
    const brace = !name && typeof PantheonAmp !== 'undefined' ? PantheonAmp.braces().find(x => x.name.toLowerCase() === String(row.name || '').toLowerCase()) : null;
    if (brace) parts.push(el('h3', {}, 'As an Amp brace'), el('p', {}, brace.words + '.'), el('p', { class: 'dim' }, 'Energy and recharge go to the whole Amp; critical and status chance to its attacks that are not an explosion.'));
  }
  else if (row.category === 'Arcane' && typeof PantheonAmp !== 'undefined' && wiki && wiki.abilities && wiki.abilities.operatorArcanes) {
    // (s58, roadmap [25]) An Amp or Operator arcane: what Pantheon's Operator tab counts it as.
    const hit = PantheonAmp.arcanes(wiki.abilities.operatorArcanes, 'Amp').concat(PantheonAmp.arcanes(wiki.abilities.operatorArcanes, 'Operator')).find(x => (row.id && x.id === row.id) || x.name === row.name);
    const ls = row.entry && Array.isArray(row.entry.levelStats) && row.entry.levelStats.length ? row.entry.levelStats[row.entry.levelStats.length - 1].stats : null;
    const got = hit ? PantheonAmp.arcaneSum([{ name: hit.name, lines: ls || hit.description }], true) : null;
    if (got) parts.push(el('p', { 'data-mimir-op-arcane': '1' }, el('strong', {}, 'On the Operator tab: '), got.counted.length ? got.counted.map(x => x.what).join('; ') + (got.counted.some(x => /triggered|on (?!every)/.test(x.what)) ? ', counted when its arcanes are switched on' : '') + '.' : 'in its words only (nothing it does has a number there).'));
  }
  else if (row.category === 'Railjack weapon' && wiki && wiki.railjack && wiki.railjack.guns && wiki.railjack.guns[row.id] && typeof PantheonRailship !== 'undefined') {
    // (s59, roadmap [24]) A Railjack gun: its numbers from the wiki's Railjack weapons table, without a Plexus.
    const rec = wiki.railjack.guns[row.id], g = PantheonRailship.gunStats(rec, null, {}, { heat: wiki.railjack.heat, gunnery: 0 });
    const n0 = v => Math.round(v).toLocaleString(PantheonFormat.locale()), reloads = g.fire && g.fire.way === 'reload';
    parts.push(el('h3', {}, 'As a Railjack ' + (rec.kind === 'ordnance' ? 'ordnance' : 'gun')), el('p', { 'data-mimir-rj-gun': '1' },
      n0(g.perShot) + ' a shot (' + Object.entries(rec.damage || {}).map(([t, v]) => n0(v) + ' ' + t).join(', ') + (rec.multishot > 1 ? ', x' + rec.multishot + ' projectiles' : '') + '), critical ' + Math.round(g.critChance * 1000) / 10 + '% x' + g.critMult + ', status ' + Math.round(g.status * 1000) / 10 + '%, ' + g.fireRate + ' a second'
      + (reloads ? '; about ' + n0(g.sustainedDps) + ' a second with its ' + g.fire.downtime + ' s reload' + (g.munitions ? ', ' + g.munitions + ' Munitions' : '') : '; ' + n0(g.dps) + ' a second, about ' + n0(g.sustainedDps) + ' kept up under heat (' + g.heatShots + ' shots before it overheats)') + '.'),
      el('p', { class: 'dim' }, 'Without Plexus mods or Gunnery Intrinsics; the Railjack tab in Hephaestus adds yours. Source: WARFRAME Wiki, Module:Weapons/data/railjack and the Railjack/Armaments page.'));
  }
  else if (wiki && wiki.abilities && /^(Railjack avionic|Focus way)$/.test(row.category)) {
    // A Railjack battle avionic or a Focus way: the one ability it is, by game id, else by name.
    const A = wiki.abilities.abilities || {};
    // Names are matched whatever their case: DE writes one Focus way in capitals ("PROTECTIVE SLING").
    const same = (x, y) => String(x || '').toLowerCase() === String(y || '').toLowerCase();
    const hit = Object.entries(A).find(([, a]) => row.id && a.id === row.id) ||
      Object.entries(A).find(([n, a]) => same(a.shownAs || n, row.name) && (a.frame === 'Railjack' || a.school));
    // DE's own text per rank (levelStats) goes along, so the page can show it and check the wiki's numbers against it.
    const levelStats = row.entry && Array.isArray(row.entry.levelStats) ? { [hit ? hit[0] : '']: row.entry.levelStats } : null;
    if (hit) parts.push(renderAbilities({ name: hit[1].frame || row.name, list: [Object.assign({ name: hit[0] }, hit[1])], levelStats }));
  }
  // (2026-12-27) A place on the star chart: its mission and what that gives. It is nothing to own, set as a goal or build,
  // so none of the parts below are for it; they said "You don't have it" and "Doesn't drop" of a mission.
  if (row.category === 'Star chart node' && typeof mimirPlaceParts === 'function') {
    parts.push(...mimirPlaceParts(row));
    return el('section', { class: 'card detail' }, ...parts);
  }
  // What it is built from and what it goes into, with pictures.
  if (typeof mimirRecipeParts === 'function' && !row.category.startsWith('Enemy')) { try { parts.push(...mimirRecipeParts(row)); } catch (e) { parts.push(itemPanelProblem('what it is built from', e)); } }
  // (Index plan step 3) Your copy: owned or not, its copies' ranks and Forma, mastered, the saved builds that use it
  // (mimir.js; says to load the account when there is none).
  if (typeof mimirYourCopy === 'function' && !row.category.startsWith('Enemy')) { try { parts.push(mimirYourCopy(row)); } catch (e) { parts.push(itemPanelProblem('your copy', e)); } }
  // What the kept patch notes changed on it (Huginn N-D); not inside Huginn's own release view.
  if (typeof huginnItemHistory === 'function' && current !== 'huginn' && !row.category.startsWith('Enemy')) parts.push(huginnItemHistory(row));
  if (sources.length) {
    // (Index plan step 5) A relic source says where it stands with the Prime Vault in a column of its own (shown when a
    // source is a relic): still dropping, vaulted, or vaulted but sold by Varzia now (until her rotation ends).
    const relics = sources.some(s => s && s.kind === 'Relic');
    const vaultCell = s => {
      if (!s || s.kind !== 'Relic') return '';
      if (s.varzia) return PantheonStates.chipText('resurgence', Number(s.varziaUntil) > 0 ? Number(s.varziaUntil) : true);
      return s.vaulted ? 'Vaulted' : 'Drops now';
    };
    const head = [el('th', {}, 'Where'), el('th', {}, 'Type'), el('th', {}, 'Rotation'), el('th', {}, 'Amount'), el('th', {}, 'Chance')];
    if (relics) head.push(el('th', {}, 'Vault'));
    const table = el('table', { class: 'data' }, el('tr', {}, ...head));
    for (const s of sources.slice(0, 40)) {
      const cells = [el('td', {}, s.where + (s.note ? ' — ' + s.note : '')), el('td', {}, s.kind), el('td', {}, s.rotation || ''),
        el('td', {}, s.amount > 1 ? '×' + s.amount.toLocaleString(PantheonFormat.locale()) : ''),
        el('td', {}, s.chance == null ? (s.cost || '') : (Math.round(s.chance * 100) / 100) + '%')];
      if (relics) cells.push(el('td', {}, vaultCell(s)));
      table.append(el('tr', {}, ...cells));
    }
    // The thing itself: vaulted when every source is a vaulted relic (or at Varzia now), the same rule as Mimir's chip.
    const vault = PantheonDrops.vaultState(sources);
    const vaultLine = vault === 'vaulted' ? 'Vaulted: no relic that drops it is in the drop tables now.'
      : vault === 'resurgence' ? PantheonStates.chipText('resurgence', PantheonDrops.vaultOf(dropIndex, row.matchName || row.name).until || true) + ': Varzia sells relics that drop it (Prime Resurgence).' : '';
    parts.push(el('h3', {}, 'Where to get it'), vaultLine ? el('p', { class: 'dim' }, vaultLine) : null, el('div', { class: 'table-wrap' }, table));
    if (sources.length > 40) parts.push(el('p', { class: 'dim' }, '…and ' + (sources.length - 40) + ' more sources.'));
  } else if (!row.category.startsWith('Enemy') && dropsMissing) {
    parts.push(el('h3', {}, 'Where to get it'), dropTablesMissingPanel('where it drops'));
  } else if (!row.category.startsWith('Enemy') && !dropIndex && lazyState('drops') === 'failed') {
    parts.push(el('h3', {}, 'Where to get it'), panelState({ state: 'error', text: 'The drop tables couldn\u2019t be read, so where it drops isn\u2019t shown.',
      retry: () => { delete lazyFailed.drops; loadDrops().catch(() => { /* the page says so again */ }); } }));
  } else if (!row.category.startsWith('Enemy') && !dropIndex) {
    parts.push(el('h3', {}, 'Where to get it'), panelState({ state: 'loading', text: 'Reading the drop tables to see where it drops\u2026' }));
    loadDrops().catch(() => { /* drawn again as failed */ });
  } else if (!row.category.startsWith('Enemy')) {
    parts.push(el('h3', {}, 'Where to get it'), el('p', { class: 'dim' }, 'The drop tables don\'t list it.'));
  }
  // (2026-12-27) Who sells it, which dojo lab researches it, and the other ways: the same tables and words as Goals.
  if (!row.category.startsWith('Enemy') && typeof mimirWaysPart === 'function') { try { parts.push(mimirWaysPart(row, sources.length > 0 || !dropIndex)); } catch (e) { parts.push(itemPanelProblem('where it is sold', e)); } }
  // (2026-12-25) How farming it has gone so far (droptrack-ui.js).
  if (typeof dropTrackItemPart === 'function') { try { parts.push(dropTrackItemPart(row)); } catch (e) { parts.push(itemPanelProblem('your runs for it', e)); } }
  if (how.length) parts.push(plainDetails('mimir.item', 'How we worked it out', ...how));
  return el('section', { class: 'card detail' }, ...parts);
}

// A frame's passive and abilities (M4): numbers per rank from the wiki's ability pages, scaled by the Strength,
// Duration, Range and Efficiency typed in (100% = no mods). The settings are kept while the page is open.
let abilityInputs = { rank: 3, strength: 100, duration: 100, range: 100, efficiency: 100 };
// Per ability: the conditions its rules work out for (heat, combo, Mutation stacks...) and whether it is shown as
// Helminth gives it (M4 step 3); kept while the page is open.
const abilityConditions = {}, abilityHelminth = {};
// The Operator's Amp parts (prisms, scaffolds, whole Amps) as the wiki lists them: each attack's damage, critical, status
// and rate (session s31). names: which parts (all when left out).
function ampTable(names) {
  const amps = (wiki && wiki.abilities && wiki.abilities.amps) || {};
  const fmt = v => (v == null ? '' : (Math.round(v * 100) / 100).toLocaleString(PantheonFormat.locale()));
  const PART = { prism: 'prism (main fire)', scaffold: 'scaffold (alt fire)', whole: 'whole Amp' };
  const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Part'), el('th', {}, 'Attack'), el('th', {}, 'Damage'), el('th', {}, 'Critical'),
    el('th', {}, 'Status'), el('th', {}, 'Rate'), el('th', {}, 'Energy')));
  for (const name of names || Object.keys(amps).sort((x, y) => (amps[x].part || '').localeCompare(amps[y].part || '') || x.localeCompare(y))) {
    const w = amps[name];
    if (!w) continue;
    for (const [i, x] of PantheonAbilities.exaltedRows(w, {}).entries()) {
      const cost = (w.attacks || [])[i] && w.attacks[i].ammoCost;   // (s58) the energy one shot takes
      t.append(el('tr', {}, el('td', {}, name + ' · ' + (PART[w.part] || w.part)), el('td', {}, x.name + (x.shotType ? ' (' + x.shotType + ')' : '')),
        el('td', {}, fmt(x.total) + (x.types.length ? ' · ' + x.types.join(', ') : '')), el('td', {}, x.critChance != null ? fmt(x.critChance) + '% ×' + fmt(x.critMultiplier) : ''),
        el('td', {}, x.statusChance != null ? fmt(x.statusChance) + '%' : ''), el('td', {}, (x.fireRate != null ? fmt(x.fireRate) + '/s' + (x.multishot > 1 ? ' ×' + fmt(x.multishot) : '') : '') + (cost ? ' · ' + fmt(cost) + ' energy a shot' : '')),
        el('td', {}, w.energy != null ? fmt(w.energy) + (w.rechargeRate != null ? ' (+' + fmt(w.rechargeRate) + '/s after ' + fmt(w.rechargeDelay) + ' s)' : '') : '')));
    }
  }
  return el('div', { class: 'table-wrap' }, t);
}
// The Operator's Amp parts and its arcanes (Magus for the Operator, Virtuos for Amps), for the Operator view.
function operatorGear() {
  const ab = (wiki && wiki.abilities) || {};
  const out = [];
  if (ab.amps && Object.keys(ab.amps).length) {
    out.push(el('h3', {}, 'Amp parts'), el('p', { class: 'dim' }, 'An Amp is a prism (main fire), a scaffold (alt fire) and a brace; the numbers are each part\'s own, before braces, arcanes and Focus.'), ampTable());
  }
  const arc = ab.operatorArcanes || {};
  if (Object.keys(arc).length) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Arcane'), el('th', {}, 'For'), el('th', {}, 'At its top rank')));
    for (const [name, a] of Object.entries(arc).sort((x, y) => x[1].type.localeCompare(y[1].type) || x[0].localeCompare(y[0]))) {
      t.append(el('tr', {}, el('td', {}, name), el('td', {}, a.type === 'Amp' ? 'Amp' : 'Operator'), el('td', {}, (a.description || '') + (a.maxRank != null ? ' (rank ' + a.maxRank + ')' : ''))));
    }
    out.push(el('h3', {}, 'Arcanes'), el('p', { class: 'dim' }, 'What each does at its top rank; an arcane found by Search shows every rank from the game\'s own data.'), el('div', { class: 'table-wrap' }, t));
  }
  return out;
}

// A frame's tags (session s32): the wiki's playstyle words and, per tag, how many of its abilities carry it.
function frameTagLine(frameName) {
  const f = wiki && wiki.abilities && wiki.abilities.frames && wiki.abilities.frames[frameName];
  if (!f || (f.type && !/Warframe/i.test(f.type))) return '';
  const ft = PantheonAbilities.frameTags(wiki.abilities, frameName);
  if (!ft.playstyle.length && !ft.abilities.length) return '';
  return el('p', {}, el('strong', {}, 'Tags: '),
    ft.playstyle.length ? 'playstyle (wiki) ' + ft.playstyle.join(', ') : '',
    ft.playstyle.length && ft.abilities.length ? ' · ' : '',
    ...ft.abilities.flatMap((x, i) => [i ? ', ' : 'abilities: ', el('span', { title: x.abilities.join(', '), 'aria-description': x.abilities.join(', ') }, x.tag + ' ×' + x.abilities.length)]));
}

// Frames by tag (session s32): every Warframe whose wiki playstyle names the tag or whose abilities carry it.
function renderFramesByTag() {
  const out = el('div', {});
  const pick = tag => {
    const rows = PantheonAbilities.framesWithTag(wiki.abilities, tag, 1);
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Warframe'), el('th', {}, 'Wiki playstyle'), el('th', {}, 'Abilities with this tag')));
    const shown = el('div', {});
    for (const r of rows) {
      const b = el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => {
        const f = wiki.abilities.frames[r.frame];
        shown.replaceChildren(renderAbilities(Object.assign({ name: r.frame }, f)));
        shown.scrollIntoView({ block: 'nearest' });
      } }, r.frame);
      t.append(el('tr', {}, el('td', {}, b), el('td', {}, r.playstyle ? tag : ''), el('td', {}, r.abilities.join(', '))));
    }
    out.replaceChildren(el('p', { class: 'dim', 'aria-description': 'A tag on an ability comes from the wiki\'s ability lists, its page\'s categories or its number rows (hover a tag on a frame\'s page to see which).' }, rows.length + ' Warframes.'),
      el('div', { class: 'table-wrap' }, t), shown);
  };
  return el('div', {}, el('div', { class: 'row-actions' }, ...PantheonAbilities.TAGS.map(tag => el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => { await loadWiki(); pick(tag); } }, tag))), out);
}

// Synergies and conflicts in a Warframe build (Omoikane's finder for frames, PantheonKitSynergy): every source of the
// four stats measured on this kit's own numbers, and the rules (wasted stats, drawbacks, 175% Efficiency, channelled
// drain, caps, the Helminth slot, augments).
function kitSynergySection(frame, built, mods, helminth, rank) {
  if (typeof PantheonKitSynergy === 'undefined') return '';
  let r;
  try { r = PantheonKitSynergy.kitInterplay({ table: wiki.abilities, frame: frame.name, rank, built, mods, helminth }); }
  catch (e) { return el('p', { role: 'status', title: 'Details: ' + (e && e.message ? e.message : e) }, 'Couldn\'t check this build for synergies.'); }
  const mark = { bad: '✗', warn: '!', good: '✓', info: 'i' };
  const pct = x => (Math.round(x * 1000) / 10).toLocaleString(PantheonFormat.locale()) + '%';
  const bad = r.findings.filter(f => f.level === 'bad').length, warn = r.findings.filter(f => f.level === 'warn').length, good = r.findings.filter(f => f.level === 'good').length;
  const head = (bad ? bad + ' conflict' + PantheonFormat.s(bad) + ' to fix' : warn ? warn + ' thing' + PantheonFormat.s(warn) + ' working against the abilities' : 'No conflicts found') + (good ? ', ' + good + ' synerg' + PantheonFormat.word(good, 'y', 'ies') : '') + '.';
  const kit = r.kit.map(k => k.key + ' ' + k.name + (k.helminth ? ' (Helminth, in place of ' + k.replaced + ')' : '')).join(' · ');
  const lean = ['strength', 'duration', 'range'].map(s => ({ strength: 'Strength', duration: 'Duration', range: 'Range' })[s] + ' ' + r.usage[s].rows).join(' · ');
  const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Mod or source'), el('th', {}, 'Stat'), el('th', {}, 'Numbers it changes'), el('th', {}, 'By about'), el('th', {}, 'Over the cap')));
  for (const s of r.sources.filter(x => x.counted && x.stat)) {
    t.append(el('tr', {}, el('td', {}, s.name), el('td', {}, (s.value >= 0 ? '+' : '') + pct(s.value) + ' ' + s.stat + (s.onlyKey ? ' (ability ' + s.onlyKey + ')' : '')),
      el('td', {}, s.moved ? s.moved + ' on ' + s.abilities.join(', ') : '—'), el('td', {}, s.moved ? (s.change >= 0 ? '+' : '') + pct(s.change) : '—'),
      el('td', { title: s.cappedRows.join('; ') }, s.capped ? String(s.capped) : '—')));
  }
  return el('div', {}, el('h4', {}, 'Synergies and conflicts'),
    el('p', {}, el('b', {}, head)),
    r.findings.length ? el('ul', {}, ...r.findings.map(f => el('li', {}, el('b', {}, mark[f.level] + ' ' + f.title + '. '), f.why))) : '',
    r.sources.some(x => x.counted && x.stat) ? el('div', { class: 'table-wrap' }, t) : '',
    plainDetails('mimir.synergy', 'How we worked it out',
      el('p', { class: 'dim' }, 'Abilities: ' + kit + '. How many numbers follow each stat: ' + lean + '.'),
      el('p', { class: 'dim' }, 'Each source is taken out in turn and the abilities worked out again at the chosen rank, with the written rules and their caps: "by about" is the middle change of the numbers it changes (a lower cast cost counts as a gain). The rules check stats no ability follows, drawbacks, Efficiency past 175% and channelled drain, numbers held at a cap, the Helminth slot and augments. Passives, other abilities\' buffs and squadmates are not counted.')));
}

function renderAbilities(frame) {
  const box = el('div', {});
  // Railjack battle avionics have their own ranks (0-10) and follow the Railjack's battle stats; the Operator's and the
  // Drifter's follow no ability stats (session s31). Every rank count keeps its own chosen rank.
  const shown = frame.list || [].concat(PantheonAbilities.forFrame(wiki.abilities, frame.name), (frame.focus || []).map(n => wiki.abilities.abilities[n] || {}));
  const rankTop = Math.max(4, ...shown.map(a => PantheonAbilities.rankCount(a)));
  const rankKey = rankTop === 4 ? 'rank' : 'rank' + rankTop;
  if (abilityInputs[rankKey] == null) abilityInputs[rankKey] = rankTop - 1;
  const railjack = shown.some(a => a.statsFrom === 'railjack');
  const scales = shown.some(a => (a.stats || []).some(x => x.scalesWith));
  // The Railjack's battle stats are kept apart from the Warframe's (railStrength ...), both from 100%.
  const sk = k => (railjack ? 'rail' + k[0].toUpperCase() + k.slice(1) : k);
  for (const k of ['strength', 'duration', 'range', 'efficiency']) if (abilityInputs[sk(k)] == null) abilityInputs[sk(k)] = 100;
  const fmt = v => (v == null ? '' : (Math.round(v * 100) / 100).toLocaleString(PantheonFormat.locale()));
  const STAT_LABEL = { strength: 'Strength', duration: 'Duration', range: 'Range', efficiency: 'Efficiency' };
  const draw = () => {
    // Abilities that follow no ability stats (Operator, Drifter) are drawn at 100%, whatever was typed for a Warframe.
    const stats = scales ? { strength: abilityInputs[sk('strength')] / 100, duration: abilityInputs[sk('duration')] / 100, range: abilityInputs[sk('range')] / 100, efficiency: abilityInputs[sk('efficiency')] / 100 } : {};
    const out = [];
    const warn = PantheonAbilities.modifiers(stats).warnings;
    if (warn.length) out.push(el('p', {}, el('strong', {}, warn.join(' '))));
    abilityRows(frame.list || PantheonAbilities.forFrame(wiki.abilities, frame.name), stats, out);
    // The Operator's Focus ways by school; the Drifter's Kaithe abilities and its New War ones (session s31).
    const named = names => names.map(n => (wiki.abilities.abilities[n] ? Object.assign({ name: n }, wiki.abilities.abilities[n]) : { name: n, missing: true }));
    if (!frame.list && Array.isArray(frame.focus)) {
      for (const school of [...new Set(frame.focus.map(n => (wiki.abilities.abilities[n] || {}).school).filter(Boolean))]) {
        out.push(el('h3', {}, 'Focus: ' + school));
        abilityRows(named(frame.focus.filter(n => (wiki.abilities.abilities[n] || {}).school === school)), stats, out);
      }
    }
    if (!frame.list && frame.name === 'Operator') out.push(...operatorGear());
    if (!frame.list && Array.isArray(frame.riding) && frame.riding.length) { out.push(el('h3', {}, 'While riding the Kaithe')); abilityRows(named(frame.riding), stats, out); }
    if (!frame.list && Array.isArray(frame.newWar) && frame.newWar.length) { out.push(el('h3', {}, 'In The New War (quest only)')); abilityRows(named(frame.newWar), stats, out); }
    // Parts of this frame that DE's data does not list as frames of their own (Sevagoth's Shadow), with their
    // abilities (owner 2026-11-23; PantheonRelease). A frame played as bodies already lists its bodies' abilities.
    if (!frame.bodies && !frame.list) {
      const ids = typeof catalogue !== 'undefined' && catalogue ? PantheonRelease.knownIds(catalogue) : null;
      for (const p of PantheonRelease.partsOf(wiki.abilities, frame.name)) {
        const st = PantheonRelease.frameState(wiki.abilities, p, ids);
        if (st.state === 'unconfirmed') continue;
        const pf = wiki.abilities.frames[p];
        out.push(el('h3', {}, p), el('p', { class: 'dim' }, 'Part of ' + frame.name + ' (its own abilities while it is out).'));
        if (pf.passive && !/^\s*none\s*$/i.test(pf.passive)) out.push(el('p', {}, el('strong', {}, 'Passive: '), pf.passive));
        abilityRows(PantheonAbilities.forFrame(wiki.abilities, p), stats, out);
      }
    }
    box.replaceChildren(...out);
  };
  const abilityRows = (list, frameStats, out) => {
    for (const a of list) {
      if (a.missing) { out.push(el('p', { class: 'dim' }, a.name + ': no details yet.')); continue; }
      const aHow = [];   // this ability's "How we worked it out" (plain pages, s38)
      // A build source that counts for one ability only (Precision Intensify: the 4th) is added for that ability.
      const stats = scales && !railjack && a.key && keyExtra[a.key] ? PantheonAbilities.statsForKey({ stats: frameStats, byKey: keyExtra }, a.key) : frameStats;
      const FOCUS_KIND = { first: 'First Ability', second: 'Second Ability', tauron: 'Tauron Strike', passive: 'passive', way: 'way' };
      const head = [a.key && !a.school ? a.key + '. ' : '', a.shownAs || a.name, a.school ? ' · ' + FOCUS_KIND[a.focus] + (a.waybound ? ' · waybound' : '') + (a.warframe && a.operator ? ' · Warframe and Operator' : a.warframe ? ' · Warframe' : '') : '',
        a.costType === 'time' && a.cost ? ' · cooldown ' + a.cost + ' s' : '', a.statsFrom === 'railjack' ? ' · ranks ' + (a.rankFrom || 0) + '–' + ((a.rankFrom || 0) + a.ranks - 1) : '',
        abilityInputs[rankKey] >= PantheonAbilities.rankCount(a) ? ' · shown at its top rank, ' + (PantheonAbilities.rankCount(a) - 1) : '',
        a.subsumable ? ' · Helminth can take it' : '', a.channelled ? ' · channelled' : '', a.augments && a.augments.length ? ' · augments: ' + a.augments.join(', ') : ''].join('');
      out.push(el('h4', {}, head));
      // (s54) The game or the wiki changed this ability after Pantheon's own maths for it was written.
      const staleNote = typeof updateAbilityWarning === 'function' ? updateAbilityWarning(a.name) : '';
      if (staleNote) out.push(el('p', { role: 'status', 'data-stale-ability': a.name }, '⚠ ' + staleNote));
      if (a.description) out.push(el('p', { class: 'dim' }, PantheonBlocks.deText(a.description)));   // DE's colour tags (<DT_FIRE_COLOR>) and its |LEFT_ATTACK| keys
      // Tags (session s32): what the wiki says the ability does, with the evidence on hover.
      const tg = PantheonAbilities.tags(a);
      if (tg.length) out.push(el('p', {}, el('span', { class: 'dim' }, 'Tags: '), ...tg.flatMap((t, i) => [i ? ' · ' : '', el('span', { title: t.why.join('; ') }, t.tag)]),
        stats !== frameStats ? el('span', { class: 'dim' }, ' · with ' + Object.entries(keyExtra[a.key]).map(([k, v]) => (v >= 0 ? '+' : '') + Math.round(v * 100) + '% ' + STAT_LABEL[k]).join(', ') + ' for this ability only') : ''));
      else if (stats !== frameStats) out.push(el('p', { class: 'dim' }, 'With ' + Object.entries(keyExtra[a.key]).map(([k, v]) => (v >= 0 ? '+' : '') + Math.round(v * 100) + '% ' + STAT_LABEL[k]).join(', ') + ' for this ability only.'));
      if (!a.stats || !a.stats.length) { out.push(el('p', { class: 'dim' }, 'No numbers known for this ability yet.')); continue; }
      // M4 step 3: the ability's rules (caps, combos, stacks, the Helminth version) from PantheonAbilities.withRules.
      const rule = PantheonAbilities.RULES[a.name];
      const asHelminth = !!(abilityHelminth[a.name] && a.subsumable);
      const res = PantheonAbilities.withRules(a, abilityInputs[rankKey], stats, { conditions: abilityConditions[a.name] || {}, helminth: asHelminth });
      const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'What'), el('th', {}, 'Base'), el('th', {}, 'With your stats'), el('th', {}, 'Grows with')));
      for (const r of res.rows) {
        const what = r.field === 'energy' ? 'Energy cost' + (r.unit ? ' (' + r.unit + ')' : '') : (r.tab ? r.tab + ': ' : '') + (r.label || (r.tab ? r.field : r.text) || r.field) + (r.damageTypes ? ' · ' + r.damageTypes.join(', ') : '');
        const unit = r.field === 'energy' ? '' : r.unit;
        const show = (v, vmax, vals) => (vals ? vals.map(fmt).join(' / ') : fmt(v) + (vmax != null ? ' – ' + fmt(vmax) : '')) + (v != null || vals ? unit : '');
        const times = r.times != null ? ' ×' + fmt(r.times) : '';   // a count beside the number (Hall of Mirrors: 40% ×2)
        const base = r.effect ? '' : r.infinite ? '∞' : show(r.base, r.baseMax, r.baseValues) + times;
        let now = r.effect || r.infinite ? '' : show(r.value, r.valueMax, r.values) + times;
        if (r.capped != null) now += ' (capped' + (r.capNote ? ', ' + r.capNote : '') + '; ' + show(r.uncapped != null ? r.uncapped : r.value, r.uncappedMax != null ? r.uncappedMax : r.valueMax, r.uncappedValues) + ' without the cap)';
        const follows = r.scalesWith ? STAT_LABEL[r.scalesWith] + (r.from ? ' (' + r.from + ')' : '') : (r.note ? 'none (' + r.note + ')' : '');
        table.append(el('tr', {}, el('td', {}, (r.op === 'multiply' ? '× ' : r.op === 'add' ? '+ ' : '') + what), el('td', {}, base),
          el('td', {}, r.factor !== 1 || r.capped != null ? el('strong', {}, now) : now), el('td', { class: 'dim' }, follows + (r.note === 'Helminth version' ? ' · Helminth version' : ''))));
      }
      if (rule && (res.conditions.length || (a.subsumable && rule.helminthNotes))) {
        const line = el('p', {}, res.conditions.length ? 'Work it out for: ' : 'Show it ');
        for (const c of res.conditions) {
          // (a11y pass) each box named (a screen reader said "spin button" and nothing else)
          const i = el('input', { type: 'number', min: String(c.min), max: String(c.max), step: String(c.step || 1), value: String(c.value), style: 'width:5em', 'aria-label': a.name + ': ' + c.label + (c.unit ? ' (' + c.unit.trim() + ')' : '') });
          i.addEventListener('change', () => { (abilityConditions[a.name] = abilityConditions[a.name] || {})[c.key] = i.value; draw(); });
          line.append(' ' + c.label + ' ', i, c.unit ? c.unit : '', ' ·');
        }
        if (a.subsumable && rule.helminthNotes) {
          const cb = el('input', { type: 'checkbox' }); cb.checked = asHelminth;
          cb.addEventListener('change', () => { abilityHelminth[a.name] = cb.checked; draw(); });
          line.append(' ', el('label', {}, cb, ' as Helminth gives it to another frame'));
          if (asHelminth) line.append(el('span', { class: 'dim' }, ' (Helminth\'s own caps and numbers)'));
        }
        out.push(line);
      }
      out.push(el('div', { class: 'table-wrap' }, table));
      if (res.extra.length) {
        const t2 = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'More numbers'), el('th', {}, 'Value')));
        for (const x of res.extra) {
          const v = x.value == null ? '' : fmt(x.value) + (x.unit || '') + (x.capped != null ? ' (capped; ' + fmt(x.uncapped) + (x.unit || '') + ' without the cap)' : '');
          t2.append(el('tr', {}, el('td', {}, x.label + (x.damageTypes ? ' · ' + x.damageTypes.join(', ') : '')), el('td', { title: x.formula || '' }, el('strong', {}, v))));
          if (x.formula) aHow.push(el('p', { class: 'dim' }, x.label + ': ' + x.formula));
        }
        out.push(el('div', { class: 'table-wrap' }, t2));
      }
      if (res.notes.length) out.push(el('ul', { class: 'dim' }, ...res.notes.map(n => el('li', {}, n))));
      // DE's own text at this rank (Focus ways: ExportFocusUpgrades), and any wiki number it does not carry.
      const chk = frame.levelStats && frame.levelStats[a.name] ? PantheonAbilities.exportCheck(a, frame.levelStats[a.name], abilityInputs[rankKey]) : null;
      if (chk && chk.numbers.length) {
        out.push(el('p', {}, el('strong', {}, 'The game says at this rank: '), chk.text));
        if (chk.differs.length) out.push(el('p', { class: 'bad' }, 'The wiki says otherwise: ' + chk.differs.map(x => x.label + ' ' + fmt(x.wiki)).join(', ') + '. Trust the game; the wiki may be behind a change.'));
      }
      // The page's own Helminth part, shown with the Helminth version (what the numbers above are read from).
      if (asHelminth && a.helminth && a.helminth.text) out.push(el('p', { class: 'dim' }, 'Its wiki page on the Helminth version: ' + a.helminth.text));
      // Exalted weapons the ability gives, at the chosen rank (the ability's own per-rank damage rows; Strength raises most
      // exalted weapons' base damage).
      const exRank = Math.min(abilityInputs[rankKey], PantheonAbilities.rankCount(a) - 1);
      for (const w of PantheonAbilities.exaltedFor(wiki.abilities, a, frame.name)) {
        const t3 = el('table', { class: 'data' }, el('tr', {}, el('th', {}, w.name + ' (exalted weapon)'), el('th', {}, 'Damage at rank ' + exRank), el('th', {}, 'With your Strength'),
          el('th', {}, 'Critical'), el('th', {}, 'Status'), el('th', {}, 'Rate')));
        const xs = PantheonAbilities.exaltedRows(w, stats, a, exRank);
        for (const x of xs) {
          t3.append(el('tr', {}, el('td', {}, x.name + (x.shotType ? ' (' + x.shotType + ')' : '') + (x.assumed ? ' *' : '')), el('td', {}, fmt(x.total) + (x.types.length ? ' · ' + x.types.join(', ') : '')),
            el('td', {}, el('strong', {}, fmt(x.withStrength))), el('td', {}, x.critChance != null ? fmt(x.critChance) + '% ×' + fmt(x.critMultiplier) : ''),
            el('td', {}, x.statusChance != null ? fmt(x.statusChance) + '%' : ''), el('td', {}, x.fireRate != null ? fmt(x.fireRate) + '/s' + (x.multishot > 1 ? ' ×' + fmt(x.multishot) : '') : '')));
        }
        out.push(el('div', { class: 'table-wrap' }, t3));
        // What the rank is read from, once per row the weapon follows.
        const seen = new Set(), how = [];
        for (const x of xs) {
          const key = x.follows && x.follows.kind + '|' + x.follows.from + '|' + x.follows.values.join();
          if (!x.follows || seen.has(key)) continue;
          seen.add(key);
          const list = x.follows.values.map(fmt).join(' / ');
          how.push(x.follows.kind === 'multiply' ? 'the listed base damage × its damage multiplier (' + list + 'x), times Strength'
            : x.follows.kind === 'bonus' ? 'the listed base damage × (1 + its base damage bonus +' + list + '% × Strength)'
            : 'its "' + x.follows.from + '" row (' + list + ')');
        }
        if (xs.some(x => x.assumed)) out.push(el('p', { class: 'dim' }, '* Estimate.'));
        aHow.push(el('p', { class: 'dim' }, w.name + ': ' + (how.length ? 'damage follows the ability\'s rank by ' + how.join('; ') + '. Critical, status and rate are the same at every rank.' : 'the wiki gives one set of numbers for this weapon; Pantheon shows them at every rank.')
          + (xs.some(x => x.assumed) ? ' * The page gives no per-rank numbers for this attack, so it is assumed to follow the same row.' : '')));
      }
      const flags = PantheonAbilities.summary(a).flags;
      const kinds = Object.keys(flags);
      if (rule && !kinds.length) { /* a rule from the page's notes alone (Railjack, Focus ways): its notes are above */ }
      else if (rule) aHow.push(el('p', { class: 'dim' }, rule.reviewed && !res.notes.length ? 'Its wiki page\'s flagged lines were read: nothing there changes these numbers.' : 'The rules its wiki page notes (' + kinds.map(k => k + ' ' + flags[k]).join(', ') + ') are applied above.'));
      else if (kinds.length) {
        out.push(el('p', { class: 'dim' }, 'Some of its rules aren\'t counted yet.'));
        aHow.push(el('p', { class: 'dim' }, 'Its wiki page also notes rules these numbers do not show (' + kinds.map(k => k + ' ' + flags[k]).join(', ') + '); Pantheon does not apply them yet.'));
      }
      if (aHow.length) out.push(plainDetails('mimir.ability.' + (frame.name || '') + '.' + a.name, 'How we worked it out', ...aHow));
    }
  };
  const statBoxes = {};
  const inputs = el('p', {}, 'Rank ', (() => {
    const s = el('select', { 'aria-label': 'Ability rank' });   // (a11y pass) named, as the boxes below
    for (let r = 0; r < rankTop; r++) { const o = el('option', { value: String(r) }, String(r)); if (r === abilityInputs[rankKey]) o.selected = true; s.append(o); }
    s.addEventListener('change', () => { abilityInputs[rankKey] = Number(s.value); draw(); });
    return s;
  })(), ...(scales ? ['strength', 'duration', 'range', 'efficiency'].flatMap(k => {
    const i = el('input', { type: 'number', step: '1', value: String(abilityInputs[sk(k)]), style: 'width:5em', 'aria-label': (railjack ? 'Battle ' + STAT_LABEL[k].toLowerCase() : STAT_LABEL[k]) + ' (%)' });
    statBoxes[k] = i;
    i.addEventListener('input', () => { const v = Number(i.value); if (Number.isFinite(v)) { abilityInputs[sk(k)] = v; draw(); } });
    return [' · ' + (railjack ? 'battle ' : '') + STAT_LABEL[k] + ' ', i, '%'];
  }) : [el('span', { class: 'dim' }, ' · ' + (frame.name === 'Drifter' ? 'the Drifter\'s abilities follow no ability stats (Intrinsics change some).' : 'Operator powers and Focus ways follow no ability stats; Focus ways have ranks 0–3.'))]));
  // The Railjack's battle stats from a reactor (House, Mk and where its rolls sit in the wiki's range) and the account's
  // Tactical Intrinsic (rank 6: battle avionics cost 25% less, shown as Efficiency 125%). They fill the boxes above,
  // which stay open for a reactor's exact rolls (Pantheon does not read the reactor from the account yet).
  let reactorLine = '';
  if (railjack && wiki.abilities.railjack && wiki.abilities.railjack.reactors) {
    const R = wiki.abilities.railjack.reactors;
    const intr = account && account.summary && Array.isArray(account.summary.intrinsics) ? account.summary.intrinsics.find(x => x.name === 'Railjack Tactical') : null;
    const tactical = intr ? intr.rank : null;
    const pick = abilityInputs.railReactor || (abilityInputs.railReactor = { mark: 'Mk III', house: 'Zetki', roll: 1, applied: false });
    const sel = (opts, cur, set, name) => { const x = el('select', { 'aria-label': name }); for (const o of opts) { const op = el('option', { value: o }, o); if (o === cur) op.selected = true; x.append(op); } x.addEventListener('change', () => set(x.value)); return x; };
    const ROLLS = { 'low end': 0, 'middle': 0.5, 'high end': 1 };
    // The reactor fitted on the account's Railjack, with its own rolls (PantheonAccount.railjack, session s31).
    const fitted = account && account.summary && account.summary.railjack ? account.summary.railjack.fitted : null;
    const setBoxes = res => {
      for (const k of ['strength', 'duration', 'range', 'efficiency']) {
        abilityInputs[sk(k)] = Math.round(res.stats[k] * 1000) / 10;
        if (statBoxes[k]) statBoxes[k].value = String(abilityInputs[sk(k)]);
      }
    };
    const useFitted = () => { setBoxes(PantheonAbilities.railjackStats(wiki.abilities, fitted, tactical)); pick.applied = 'fitted'; draw(); };
    const apply = () => {
      const res = PantheonAbilities.railjackStats(wiki.abilities, pick, tactical);
      for (const k of ['strength', 'duration', 'range', 'efficiency']) {
        abilityInputs[sk(k)] = Math.round(res.stats[k] * 1000) / 10;
        if (statBoxes[k]) statBoxes[k].value = String(abilityInputs[sk(k)]);
      }
      pick.applied = true;
      draw();
    };
    const houses = () => Object.keys(R[pick.mark] || {});
    const houseSel = sel(houses(), pick.house, v => { pick.house = v; }, 'Reactor house');
    const markSel = sel(Object.keys(R), pick.mark, v => { pick.mark = v; houseSel.replaceChildren(...houses().map(h => el('option', { value: h }, h))); pick.house = houses()[0]; }, 'Reactor mark');
    const rollSel = sel(Object.keys(ROLLS), Object.keys(ROLLS).find(k => ROLLS[k] === pick.roll) || 'high end', v => { pick.roll = ROLLS[v]; }, 'Where the reactor\'s rolls sit');
    const use = el('button', { class: 'btn btn-secondary', type: 'button', onclick: apply }, 'Use this reactor');
    const spanText = () => { const r = R[pick.mark] && R[pick.mark][pick.house]; return r ? 'This reactor rolls ' + ['strength', 'duration', 'range'].map(k => STAT_LABEL[k] + ' +' + r[k][0] + (r[k][1] !== r[k][0] ? '–' + r[k][1] : '') + '%').join(', ') + '.' : ''; };
    const spanEl = el('span', { class: 'dim' }, ' ' + spanText());
    for (const x of [markSel, houseSel, rollSel]) x.addEventListener('change', () => { spanEl.textContent = ' ' + spanText(); });
    reactorLine = el('p', {}, 'Reactor ', markSel, ' ', houseSel, ', rolls at the ', rollSel, ' ', use,
      el('span', { class: 'dim' }, ' · ' + (tactical == null ? 'Tactical Intrinsic: no account loaded (rank ' + ((wiki.abilities.railjack.tacticalEfficiency || {}).rank || 6) + ' makes battle avionics cost 25% less).'
        : 'Tactical Intrinsic rank ' + tactical + ' from your account' + (tactical >= ((wiki.abilities.railjack.tacticalEfficiency || {}).rank || 6) ? ': battle avionics cost 25% less (Efficiency 125%).' : ': rank 6 would make battle avionics cost 25% less.'))
        + ' A reactor\'s exact rolls can be typed into the boxes above.'), spanEl);
    if (fitted) {
      const res = PantheonAbilities.railjackStats(wiki.abilities, fitted, tactical);
      const rolled = Object.entries(fitted.rolls || {}).map(([k, f]) => STAT_LABEL[k] + ' ' + Math.round(f * 100) + '% of the best');
      const gives = ['strength', 'duration', 'range'].filter(k => res.reactor[k]).map(k => STAT_LABEL[k] + ' +' + (Math.round(res.reactor[k] * 10) / 10) + '%');
      reactorLine = el('div', {}, el('p', {}, el('strong', {}, 'Your fitted reactor: '), fitted.house + ' ' + fitted.mark + (rolled.length ? ', rolls ' + rolled.join(', ') : '') + ' → ' + (gives.join(', ') || 'no bonus') + '. ',
        el('button', { class: 'btn btn-secondary', type: 'button', onclick: useFitted }, 'Use your reactor'),
        el('span', { class: 'dim', 'aria-description': 'A roll is read as a share of the wiki\'s range for its House and Mk.' }, ' (from your inventory)')), reactorLine);
    } else if (account && account.summary && account.summary.railjack && account.summary.railjack.hasShip === false) {
      reactorLine = el('div', {}, el('p', { class: 'dim' }, 'No Railjack on this account.'), reactorLine);
    }
    // First time with an account: its fitted reactor (and Tactical rank) fill the boxes; with no reactor read, the
    // Tactical rank alone goes into Efficiency.
    if (fitted && !pick.applied) { setBoxes(PantheonAbilities.railjackStats(wiki.abilities, fitted, tactical)); pick.applied = 'fitted'; }
    if (tactical != null && !pick.applied && abilityInputs.railEfficiency === 100 && tactical >= ((wiki.abilities.railjack.tacticalEfficiency || {}).rank || 6)) {
      abilityInputs.railEfficiency = 100 + ((wiki.abilities.railjack.tacticalEfficiency || {}).costCut || 25);
      if (statBoxes.efficiency) statBoxes.efficiency.value = String(abilityInputs.railEfficiency);
    }
  }
  // The four stats from one of the account's builds of this frame (session s32): its mods and arcanes read from DE's
  // own text, its Archon shards, its Helminth invigoration (read from the account while it runs; the two boxes can
  // change it) and the conditional sources (arcanes, Growing Power, Energy Conversion...) only when ticked, at full value.
  let keyExtra = abilityInputs.keyExtraFor === frame.name && abilityInputs.keyExtra ? abilityInputs.keyExtra : {};
  let buildLine = '';
  const frameBase = railjack ? null : frameBaseFor(frame);
  const owned = scales && !railjack && account && Array.isArray(account.arsenal)
    ? account.arsenal.filter(x => x.group === 'Warframes' && x.name === frame.name && (x.builds || []).length) : [];
  if (owned.length) {
    const ups = (gameFiles && gameFiles.ExportUpgrades) || {};
    const modsById = new Map((ups.ExportUpgrades || []).map(m => [m.uniqueName, m]));
    const arcById = new Map(((gameFiles && gameFiles.ExportRelicArcane && gameFiles.ExportRelicArcane.ExportRelicArcane) || []).map(a => [a.uniqueName, a]));
    const choices = owned.flatMap(item => item.builds.map(b => ({ item, b,
      label: (owned.length > 1 ? (item.customName || item.name) + ' · ' : '') + (b.name || 'Config ' + (b.config + 1)) })));
    const pickB = abilityInputs.buildPick && abilityInputs.buildPick.frame === frame.name ? abilityInputs.buildPick
      : (abilityInputs.buildPick = { frame: frame.name, i: 0, offense: '', utility: '', invFor: null, use: {} });
    const detail = el('div', {});
    // The chosen item's invigoration from the account: both boxes take its ability-stat part when it still runs
    // (another buff, such as +250% Secondary Damage, leaves its box at "none or another buff").
    const itemOf = () => choices[Math.min(pickB.i, choices.length - 1)].item;
    const fromAccount = () => {
      const item = itemOf(), v = item.invigoration;
      pickB.invFor = item.id || item.name;
      const on = v && PantheonAccount.invigorationActive(v, Date.now());
      pickB.offense = on && v.offensive && v.offensive.stat ? v.offensive.stat : '';
      // A utility buff on health, armour, energy or sprint speed (plan 20 step 2a) is taken too.
      pickB.utility = on && v.utility ? (v.utility.stat || (typeof PantheonFrameStats !== 'undefined' && PantheonFrameStats.invigorationKey(v.utility.name)) || '') : '';
    };
    if (pickB.invFor !== (itemOf().id || itemOf().name)) fromAccount();
    const invNote = el('span', { class: 'dim' });
    const noteInv = () => {
      const v = itemOf().invigoration, now = Date.now();
      if (!v) { invNote.textContent = ' (no invigoration on this frame in the account)'; return; }
      const days = v.expiresAt ? Math.abs(v.expiresAt - now) / 86400000 : null;
      const what = [v.offensive, v.utility].filter(Boolean).map(x => x.name).join(' and ');
      invNote.textContent = PantheonAccount.invigorationActive(v, now)
        ? ' (your invigoration: ' + what + (days != null ? ', ends in ' + days.toFixed(1) + ' days' : '') + ')'
        : ' (its last invigoration, ' + what + ', ended ' + (days != null ? days.toFixed(1) + ' days ago' : '') + ')';
    };
    const compute = () => {
      const c = choices[Math.min(pickB.i, choices.length - 1)];
      const slots = [].concat(c.b.mods || [], [c.b.aura, c.b.exilus]).filter(Boolean);
      const mods = slots.map(s => ({ mod: modsById.get(s.type), rank: s.rank })).filter(x => x.mod);
      const arcanes = (c.b.arcanes || []).map(s => ({ arcane: arcById.get(s.type), rank: s.rank })).filter(x => x.arcane);
      const fr = frameBase ? PantheonFrameStats.build(frameBase, { mods, arcanes, shards: c.item.shards || [], invigorations: [pickB.utility].filter(Boolean), use: pickB.use }) : null;
      return { c, mods, fr, res: PantheonAbilities.buildStats({ mods, arcanes, shards: c.item.shards || [], invigorations: [pickB.offense, pickB.utility].filter(Boolean), use: pickB.use, statusCount: PantheonAbilities.kitStatusTypes(wiki.abilities, c.item.name, null).length }), unknown: slots.length - mods.length + (c.b.arcanes || []).length - arcanes.length };
    };
    const show = () => {
      const { res, unknown, c, mods, fr } = compute();
      const pct = v => (v >= 0 ? '+' : '') + Math.round(v * 1000) / 10 + '%';
      const amount = s => s.how === 'times' ? '×' + s.value : s.how === 'flat' ? (s.value >= 0 ? '+' : '') + Math.round(s.value).toLocaleString(PantheonFormat.locale()) : pct(s.value);
      const list = el('ul', {});
      // Both lists in one: the four ability stats, then health, shields, armour, energy and sprint speed.
      const all = res.sources.map(s => Object.assign({ line: s.name + ': ' + pct(s.value) + ' ' + STAT_LABEL[s.stat] + (s.onlyKey ? ' (ability ' + s.onlyKey + ' only)' : '') }, s))
        .concat(fr ? fr.sources.map(s => Object.assign({ line: s.name + ': ' + amount(s) + ' ' + PantheonFrameStats.LABEL[s.stat].toLowerCase() + (s.note ? ' (doesn\'t count: ' + s.note.replace(/\.$/, '') + ')' : '') }, s)) : []);
      for (const s of all) {
        const li = el('li', s.note ? { class: 'dim' } : {}, s.line);
        if (s.conditional && !s.note) {
          const cb = el('input', { type: 'checkbox' }); cb.checked = !!pickB.use[s.id];
          cb.addEventListener('change', () => { pickB.use[s.id] = cb.checked; show(); });
          li.append(' ', el('label', { class: 'dim', title: 'Only while: ' + s.text.replace(/\s+/g, ' ') }, cb, ' count it (it only works some of the time)'));
        }
        list.append(li);
      }
      const total = ['strength', 'duration', 'range', 'efficiency'].map(k => STAT_LABEL[k] + ' ' + Math.round(res.stats[k] * 1000) / 10 + '%').join(' · ');
      detail.replaceChildren(all.length ? list : el('p', { class: 'dim' }, 'Nothing in this build changes these stats.'),
        el('p', {}, el('strong', {}, 'This build: '), total),
        fr ? el('p', {}, el('strong', {}, 'Health and more: '), frameStatsLine(fr.stats) + (fr.regen.health ? ' · heals ' + fr.regen.health + ' health a second' : '') + (fr.regen.energy ? ' · ' + fr.regen.energy + ' energy a second' : '')) : '',
        res.unread.length ? el('p', { class: 'dim', title: res.unread.map(u => u.name + ': ' + u.text.replace(/\s+/g, ' ')).join('\n') }, 'Not counted yet: ' + res.unread.map(u => u.name).join(', ') + '.') : '',
        unknown ? el('p', { class: 'dim' }, unknown + PantheonFormat.word(unknown, ' mod or arcane in this build is', ' mods or arcanes in this build are') + ' too new for Pantheon\'s game data. Update it at the top of Mímir.') : '',
        plainDetails('mimir.build', 'How we worked it out',
          el('p', { class: 'dim' }, 'Mods and arcanes are read from Digital Extremes\' own text. Archon shards: Crimson +10% (Tauforged +15%) Strength or Duration. An invigoration adds +200% Strength, +100% Duration or Range (offense), or +75% Efficiency (utility) (WARFRAME Wiki). Frame passives and other abilities\' buffs are not counted.'),
          fr ? el('p', { class: 'dim' }, 'Health, shields, armour, energy and sprint speed: the rank-30 number × (1 + every percentage from mods and invigorations, added together), then flat bonuses. Azure Archon shards add +150 health, shields or armour, or +50 energy (Tauforged ×1.5), after everything else. The +1000 health and +1000 armour invigorations work the same way. A Warframe with no shields or no energy gets nothing from bonuses to them. Source: the WARFRAME Wiki\'s Vitality, Shield, Armor, Energy Capacity, Archon Shard and Helminth pages.') : null,          res.unread.length ? el('p', { class: 'dim' }, 'Not counted (not a plain bonus): ' + res.unread.map(u => u.name + ' (' + u.text.replace(/\s+/g, ' ') + ')').join('; ') + '.') : null),
        kitSynergySection(frame, res, mods, c.b.helminth, abilityInputs[rankKey]));
    };
    const pickSel = (opts, cur, set, name) => {
      const s = el('select', { 'aria-label': name });
      for (const [v, label] of opts) { const o = el('option', { value: v }, label); if (v === cur) o.selected = true; s.append(o); }
      s.addEventListener('change', () => { set(s.value); show(); });
      return s;
    };
    const offense = pickSel([['', 'none or another buff'], ['strength', '+200% Strength'], ['duration', '+100% Duration'], ['range', '+100% Range']], pickB.offense, v => { pickB.offense = v; }, 'Offense invigoration');
    const utility = pickSel([['', 'none or another buff'], ['efficiency', '+75% Efficiency'], ['health', '+1000 Health'], ['armor', '+1000 Armour'], ['energy', '+200% Energy Max'],
      ['sprint', '+75% Sprint Speed'], ['healthRegen', '+25 health a second'], ['energyRegen', '+2 energy a second']], pickB.utility, v => { pickB.utility = v; }, 'Utility invigoration');
    const sel = el('select', { 'aria-label': 'Build' });
    choices.forEach((x, i) => { const o = el('option', { value: String(i) }, x.label); if (i === pickB.i) o.selected = true; sel.append(o); });
    sel.addEventListener('change', () => {
      pickB.i = Number(sel.value); pickB.use = {};
      if (pickB.invFor !== (itemOf().id || itemOf().name)) { fromAccount(); offense.value = pickB.offense; utility.value = pickB.utility; }
      noteInv(); show();
    });
    noteInv();
    const useIt = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => {
      const { res } = compute();
      for (const k of ['strength', 'duration', 'range', 'efficiency']) {
        abilityInputs[k] = Math.round(res.stats[k] * 1000) / 10;
        if (statBoxes[k]) statBoxes[k].value = String(abilityInputs[k]);
      }
      keyExtra = res.byKey; abilityInputs.keyExtra = res.byKey; abilityInputs.keyExtraFor = frame.name;
      draw();
    } }, 'Use this build');
    show();
    buildLine = el('div', {}, el('p', {}, 'From your build: ', sel, ' ', useIt),
      el('p', {}, 'Helminth invigoration: offense ', offense, ' · utility ', utility, invNote), detail);
  }
  draw();
  return el('div', {}, el('h3', {}, 'Abilities'),
    frame.passive ? el('p', {}, el('strong', {}, 'Passive: '), frame.passive) : '',
    frame.subsumed ? el('p', { class: 'dim' }, 'Helminth takes ' + frame.subsumed + ' when this frame is subsumed.') : '',
    frame.partOf && wiki.abilities.frames[frame.partOf] && wiki.abilities.frames[frame.partOf].bodies
      ? el('p', { class: 'dim' }, 'One of the bodies of ' + frame.partOf + ', played together with ' + wiki.abilities.frames[frame.partOf].bodies.filter(b => b !== frame.name).join(' and ') + '.') : '',
    frame.bodies ? el('p', { class: 'dim' }, 'Played as ' + frame.bodies.join(' and ') + ' at once.') : '',
    frameTagLine(frame.name), inputs, reactorLine, buildLine, box,
    plainDetails('mimir.abilities', 'How we worked out the abilities', el('p', { class: 'dim' }, 'Numbers from each ability\'s WARFRAME Wiki page (CC BY-NC-SA), Pantheon\'s copy. Strength, Duration and Range multiply the numbers that grow with them; energy cost = base × (2 − Efficiency), between 25% and 175% of the base. Rows marked "page text" grow with the stat the page tags them with.')));
}

function renderFactions(container) {
  loadWiki().then(w => {
    const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Faction'), el('th', {}, 'Weak to'), el('th', {}, 'Resists'), el('th', {}, 'Enemies listed')));
    const counts = {};
    for (const rec of Object.values(w.enemies)) { const f = PantheonDrops.enemyFaction(rec).damageClass; if (f) counts[f] = (counts[f] || 0) + 1; }
    const rows = [...PantheonDrops.factionTable(w.damage).entries()].filter(([f]) => !/Shield|Overguard/.test(f)).sort((a, b) => a[0].localeCompare(b[0]));
    const chips = list => list.length ? el('span', { class: 'chip-row' }, ...list.map(t => (PantheonPictures.damageUrl(t) ? damageChip(t) : el('span', {}, t)))) : '—';
    for (const [f, v] of rows) table.append(el('tr', {}, el('td', {}, factionBadge(f, 's')), el('td', {}, chips(v.vulnerable)), el('td', {}, chips(v.resistant)), el('td', {}, String(counts[f] || 0))));
    // (Redesign, s57) A card per faction: its badge, what it is weak to and resists as damage chips, how many of its
    // enemies the wiki lists; the table under a box.
    const cards = el('div', { class: 'cov-cards' }, ...rows.map(([f, v]) => el('section', { class: 'figure cov-card' },
      el('div', { class: 'figure-name' }, factionBadge(f, 's')),
      el('div', { class: 'mm-fac-row' }, el('span', { class: 'mm-fac-label mm-weak' }, 'Weak to ×1.5'), chips(v.vulnerable)),
      el('div', { class: 'mm-fac-row' }, el('span', { class: 'mm-fac-label mm-resist' }, 'Resists ×0.5'), chips(v.resistant)),
      el('div', { class: 'figure-note' }, (counts[f] || 0) + ' enemies listed'))));
    container.replaceChildren(cards,
      el('p', { class: 'dim' }, 'Weak to: takes 1.5× damage. Resists: takes 0.5× damage.'),
      plainDetails('mimir.factionTable', 'As a table', el('div', { class: 'table-wrap' }, table)),
      plainDetails('mimir.factions', 'How we worked it out', el('p', { class: 'dim' }, 'Source: WARFRAME Wiki damage and enemy tables (CC BY-NC-SA), Pantheon\'s copy from ' + formatLocal(w.sources.readAt) + '. Shields and Overguard are left out of this table.')));
  });
}

async function renderReview(container) {
  try { await loadDrops(); } catch (e) { /* checked without them */ }
  container.replaceChildren(el('p', { class: 'dim' }, 'Checking…'));
  const cat = await loadCatalogue();
  const w = await loadWiki();
  const items = [];
  const d = dataStatus;
  for (const f of (d && d.files) || []) if (!f.ok) items.push(['Download failed', f.key]);
  // (2026-12-22) Drop tables never downloaded for this build: said, not left as "every name matches".
  if (d && d.current && !((d.files || []).some(f => f.key === 'Drops'))) items.push(['Drop tables missing', 'This game build\u2019s drop tables were never downloaded. Press Update game data now.']);
  for (const warn of (w.sources.warnings || [])) items.push(['Wiki table warning', warn]);
  if (w.failed) items.push(['Wiki tables missing', 'The enemy and damage tables could not be loaded from Pantheon\'s app folder.']);
  const unmatched = cat && dropIndex ? PantheonDrops.unmatchedNames(dropIndex, cat) : [];
  const drops = d && d.files.find(f => f.key === 'Drops');
  const out = [];
  out.push(el('p', {}, 'Community drop tables (WFCD) from ' + (drops && drops.sourceModifiedAt ? formatLocal(drops.sourceModifiedAt) : 'an unknown date') +
    ' · game version ' + (d && d.current ? d.current.buildLabel : 'none') + ' · wiki copy from ' + formatLocal(w.sources.readAt) + '.'));
  if (items.length) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Check'), el('th', {}, 'Detail')));
    for (const [a, b] of items) t.append(el('tr', {}, el('td', { class: 'bad' }, a), el('td', {}, b)));
    out.push(el('div', { class: 'table-wrap' }, t));
  } else out.push(el('p', { class: 'ok' }, 'No failed downloads or table warnings.'));
  out.push(el('details', { class: 'diff' }, el('summary', {}, unmatched.length + ' drops couldn\'t be matched to an item'),
    el('p', { class: 'dim' }, 'Usually bundles and amounts ("2,000 Credits Cache", "3X Forma Blueprint") or naming differences. Pantheon still shows their sources; they just can\'t be linked to an item yet.'),
    el('ul', {}, ...unmatched.slice(0, 200).map(n => el('li', {}, n)))));
  // Wiki entries against DE's game data (PantheonRelease, owner 2026-11-23): DE's data decides what is in the game;
  // the wiki's own marks are only hints.
  if (cat && w.abilities) {
    // DE's own update and hotfix notes confirm what the game data on this PC may not have yet (Huginn's kept posts).
    const ev = typeof huginnEvidence === 'function' ? await huginnEvidence() : new Map();
    const rs = PantheonRelease.summary(w.abilities, PantheonRelease.knownIds(cat), ev);
    const li = x => el('li', {}, x.name + ' — ' + x.why);
    out.push(el('h3', {}, 'Which wiki entries are in the game'),
      el('p', {}, 'Frames in the ability table: ' + rs.frames.released.length + ' in the game, ' + rs.frames.part.length + ' part of one (' + rs.frames.part.map(x => x.name).join(', ') + '), ' +
        rs.frames.unconfirmed.length + ' not confirmed in the game, ' + rs.frames.notJudged.length + ' of a kind DE\'s data does not list (' + rs.frames.notJudged.map(x => x.name).join(', ') + '). Abilities: ' +
        rs.abilities.released + ' in DE\'s lists, ' + rs.abilities.part + ' of a frame that is in the game, ' + rs.abilities.unconfirmed.length + ' not confirmed, ' + rs.abilities.notJudged + ' not checked (Railjack, Drifter and the like).'),
      el('p', { class: 'dim' }, 'DE\'s game data decides what is in the game, and DE\'s own update and hotfix notes (kept by Huginn) confirm what the game data on this PC does not have yet ("New Warframe: …", "… Prime Access"). The wiki\'s own marks ("left out of its lists", "TBA", placeholder text) are only hints. Things not confirmed are never shown as real: their abilities are not looked for in the news, and Mímir has no entry for them. ' +
        (() => {
          const named = Object.keys(w.abilities.frames).filter(n => ev.has(n.toLowerCase()));
          return ev.size ? 'Patch notes read: ' + named.length + ' Warframe' + PantheonFormat.s(named.length) + ' named as released (' + named.join(', ') + ').' : 'No patch notes kept yet, so only the game data decides.';
        })()),
      rs.byNotes.length ? el('p', {}, 'Confirmed by the patch notes only (not yet in the game data on this PC): ' + rs.byNotes.map(x => x.name + ' — ' + x.why).join('; ') + '. Update the game data in Mímir to bring them in.') : '',
      el('details', { class: 'diff' }, el('summary', {}, 'Not confirmed in the game (' + (rs.frames.unconfirmed.length + rs.abilities.unconfirmed.length) + ')'),
        el('ul', {}, ...rs.frames.unconfirmed.map(li), ...rs.abilities.unconfirmed.slice(0, 100).map(li))));
  }
  // (Plan 29 step 7, s53) What every mod and arcane waits for, by Pantheon's own reading of its words. A rise in
  // "not understood" after a game update shows that DE worded a condition in a new way.
  try {
    const upsAll = ((gameFiles && gameFiles.ExportUpgrades && gameFiles.ExportUpgrades.ExportUpgrades) || []).filter(m => m && m.name && Array.isArray(m.levelStats) && m.levelStats.length && !/\/Randomized\/|\/PvPMods\//.test(m.uniqueName || ''));
    const arcs = [].concat(...Object.values((gameFiles && gameFiles.ExportRelicArcane) || {}).filter(Array.isArray)).filter(a => a && a.name && Array.isArray(a.levelStats) && a.levelStats.length);
    if (upsAll.length && typeof PantheonNeeds !== 'undefined' && PantheonNeeds.reviewAll) {
      const rv = PantheonNeeds.reviewAll(upsAll.concat(arcs));
      out.push(el('h3', {}, 'What mods and arcanes wait for'),
        el('p', { 'data-conditions-review': String(rv.notUnderstood.length) }, rv.total + ' mods and arcanes by name. No condition: ' + rv.plain + '. Checked against your loadout: ' + rv.checked + '. Something anyone can do in any loadout: ' + rv.always + '. About squadmates only: ' + rv.squad + '. Not understood: ' + rv.notUnderstood.length + '.'),
        el('p', { class: 'dim' }, 'Each is sorted by its own words. "Not understood" means the words hold a condition that fits none of Pantheon\'s rules: it is counted as before and never warned about.'),
        rv.notUnderstood.length ? el('details', { class: 'diff' }, el('summary', {}, 'Not understood (' + rv.notUnderstood.length + ')'), el('ul', {}, ...rv.notUnderstood.slice(0, 400).map(x => el('li', {}, x)))) : null);
    }
  } catch (e) { /* the review goes on without it */ }
  // Mod audit: every weapon mod run through Pantheon's own reader (engine auditMods), so this is always what the
  // current build of Pantheon does with the current game data. Conclave mods are left out (they do not work in missions).
  try {
    const ups = (gameFiles && gameFiles.ExportUpgrades && gameFiles.ExportUpgrades.ExportUpgrades) || [];
    const kinds = ['PRIMARY', 'SECONDARY', 'MELEE', 'ARCH-GUN', 'ARCH-MELEE'];
    const mods = ups.filter(m => m.name && Array.isArray(m.levelStats) && m.levelStats.length && kinds.includes(m.type) && !/\/Randomized\/|\/PvPMods\//.test(m.uniqueName || ''));
    if (mods.length && typeof PantheonWeapon !== 'undefined' && PantheonWeapon.auditMods) {
      const au = PantheonWeapon.auditMods(mods, 'mod');
      const v = k => au.verdicts[k] || 0;
      const names = k => au.mods.filter(m => m.verdict === k).map(m => m.name);
      const list = (title, items) => el('details', { class: 'diff' }, el('summary', {}, title + ' (' + items.length + ')'), el('ul', {}, ...items.slice(0, 400).map(x => el('li', {}, x))));
      const groups = (title, gs, note) => el('details', { class: 'diff' }, el('summary', {}, title + ' (' + gs.length + ')'), el('p', { class: 'dim' }, note),
        el('ul', {}, ...gs.slice(0, 300).map(g => el('li', {}, g.count + ' × ' + g.key + ' — ' + g.mods.slice(0, 6).join(', ') + (g.mods.length > 6 ? '…' : '')))));
      out.push(el('h3', {}, 'Which mods Pantheon can count'),
        el('p', {}, au.total + ' weapon mods (Conclave mods left out). Fully counted: ' + v('counted') + '. Counted when you set their condition: ' + v('set') + '. Only change handling: ' + v('handling')
          + '. Partly counted: ' + v('partly') + '. Not counted: ' + v('not counted') + '.'),
        // (Redesign, s57) The same counts as one bar.
        typeof PantheonCharts !== 'undefined' ? PantheonCharts.stackedBar([{ label: 'Fully counted', value: v('counted') }, { label: 'When you set their condition', value: v('set') }, { label: 'Handling only', value: v('handling') }, { label: 'Partly', value: v('partly') }, { label: 'Not counted', value: v('not counted') }], { label: 'Weapon mods Pantheon can count' }) : null,
        el('p', { class: 'dim' }, 'Worked out now by running every mod\'s text at its top rank through the reader Hephaestus uses. "Counted" means every line of the mod reaches the numbers; it does not mean the number has been checked against the game (Kata does that).'),
        list('Partly counted', names('partly')), list('Not counted', names('not counted')),
        groups('Mods Pantheon can\'t read yet', au.unknown, 'Numbers are written N; one line per kind of text, with the mods that carry it.'),
        groups('Read, but needs a setting Pantheon doesn\'t have yet', au.triggers, 'The effect is read correctly and never counted.'),
        groups('Read, affects damage, not worked out yet', au.notWorkedOut, 'Range, weak points, finishers, slide attacks, combo gain.'),
        groups('Read, handling only', au.handling, 'Recoil, zoom, projectile speed, ammo: no bearing on damage.'));
    }
  } catch (e) { out.push(el('p', { class: 'dim', title: 'Details: ' + e.message }, 'Couldn\'t check the mods.')); }
  container.replaceChildren(...out);
}

function renderMimir() {
  const d = dataStatus;
  const parts = [el('h1', {}, 'Mímir'), el('p', { class: 'lead' }, 'Look up anything in Warframe: where it drops, what it does, what it\'s weak to.')];

  // Plan 22 step 3: the page is five sub-tabs (Search, Warframes by tag, Abilities, Factions, Game data); the last
  // one opened is remembered. Each section below is made here and shown by its tab.
  // Plain pages (s38): the game data is one line and a button; its files are under "Details".
  const status = el('section', { class: 'section' }, el('h2', {}, 'Game data'));
  const summary = dataSummary();
  status.append(el('p', {}, summary.value + (summary.note ? ' · ' + summary.note : '')));
  // (Redesign, s57) The game data at a glance: a ring of the files that downloaded and checked, the game version, and
  // when the drop tables are from.
  if (d && d.files && d.files.length) {
    const okN = d.files.filter(f => f.ok).length;
    status.append(el('div', { class: 'ebisu-left mm-data' },
      typeof PantheonCharts !== 'undefined' ? PantheonCharts.scoreRing(okN, d.files.length, { size: 72, text: okN + '/' + d.files.length, label: 'files checked', colour: okN === d.files.length ? 'var(--ok)' : 'var(--fail)' }) : null,
      el('div', { class: 'figures' },
        el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Game version'), el('div', { class: 'figure-value mm-small', 'aria-description': d.current ? d.current.buildLabel : '' }, d.current ? String(d.current.buildLabel).split('/')[0] : 'none')),
        el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Entries'), el('div', { class: 'figure-value' }, d.files.reduce((s, f) => s + (Number(f.entries) || 0), 0).toLocaleString(PantheonFormat.locale()))),
        d.deDrops && d.deDrops.ok ? el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Drop tables from'), el('div', { class: 'figure-value mm-small' }, dropsDate(d.deDrops.lastUpdate))) : null)));
  }
  if (d && d.running && d.progress && d.progress.total) {
    const pct = Math.round(100 * d.progress.done / d.progress.total);
    const fill = el('i', {});
    fill.style.width = pct + '%'; // set through the style object: the content policy blocks style attributes
    const bar = el('div', { class: 'progress' }, fill);
    status.append(bar);
  }
  if (d && d.progress && d.progress.state === 'failed') status.append(el('p', { class: 'bad' }, d.progress.step));
  const updateButton = el('button', { class: 'btn btn-main', type: 'button', onclick: () => { updateButton.disabled = true; gameDataUpdateNow(); } }, 'Update game data now');
  if (d && d.running) updateButton.disabled = true;
  status.append(el('div', { class: 'row-actions' }, updateButton));
  if (d && d.files.length) {
    const table = el('table', { class: 'data' },
      el('tr', {}, el('th', {}, 'File'), el('th', {}, 'Entries'), el('th', {}, 'Size'), el('th', {}, 'Check')));
    for (const f of d.files) {
      table.append(el('tr', {}, el('td', {}, f.key), el('td', {}, String(f.entries)),
        el('td', {}, Math.round(f.bytes / 1024).toLocaleString(PantheonFormat.locale()) + ' KB'), el('td', { class: f.ok ? 'ok' : 'bad' }, f.ok ? 'ok' : 'failed')));
    }
    status.append(plainDetails('mimir.files', 'Details', el('p', { class: 'dim' }, 'Straight from Digital Extremes\' Public Export' + (d.current ? ', game version ' + d.current.buildLabel : '') + '.'), el('div', { class: 'table-wrap' }, table)));
  }
  const dataTab = [status];

  // Abilities that belong to no Warframe item (session s31): the Operator (powers and Focus ways), the Drifter and the
  // Railjack's battle avionics. They come from the wiki snapshot, so they need no game data.
  const others = el('div', {});
  const otherButton = (label, name) => el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    const w = await loadWiki();
    const f = w && w.abilities && w.abilities.frames && w.abilities.frames[name];
    others.replaceChildren(f ? renderAbilities(Object.assign({ name }, f)) : el('p', { class: 'dim' }, 'No ' + label + ' abilities in Pantheon\'s ability table yet.'));
  } }, label);
  const otherSection = el('section', { class: 'section' }, el('h2', {}, 'Operator, Drifter and Railjack abilities'),
    el('p', { class: 'dim' }, 'Their numbers at each rank. Search also finds a single Railjack avionic or Focus way.'),
    el('div', { class: 'row-actions' }, otherButton('Operator', 'Operator'), otherButton('Drifter', 'Drifter'), otherButton('Railjack', 'Railjack')), others);
  const tagSection = el('section', { class: 'section' }, el('h2', {}, 'Warframes by tag'),
    el('p', { class: 'dim' }, 'What each frame and ability does: Damage, Crowd Control, Survival, Support, Debuff, Stealth, Mobility, Perception.'),
    renderFramesByTag());

  const haveData = !!(d && d.current);
  if (haveData) {

    // Pass 2 (plain pages, s38): the tools that check Pantheon's own data, together and folded away.
    const checks = [];
    // (s54) After a game update: what Pantheon does not understand yet and what may be out of date (update-check.js).
    if (typeof updateCheckSection === 'function') checks.push(updateCheckSection());
    // (2026-12-18, update readiness 3) What the coming update is expected to change, checked off when it lands.
    if (typeof expectedSection === 'function') checks.push(expectedSection());
    const review = el('div', {});
    const reviewButton = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => renderReview(review) }, 'Check the data');
    checks.push(el('section', { class: 'section' }, el('h3', {}, 'Data review'),
      el('p', { class: 'dim' }, 'Downloads that failed, wiki tables with warnings, and drops that couldn\'t be matched to an item.'), reviewButton, review));

    // Huginn N-D: what changed in DE's drop tables, and reading the page again.
    const drops = el('div', {});
    const dd = d.deDrops;
    const reread = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
      reread.disabled = true;
      try { await api('/api/gamedata/dedrops', { method: 'POST' }); } catch (e) { /* shown by the next refresh */ }
      refreshData();
    } }, 'Read DE\'s drop tables again');
    if (d.running) reread.disabled = true;
    const showDrops = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
      showDrops.disabled = true;
      drops.replaceChildren(el('p', { class: 'dim' }, 'Comparing…'));
      await loadCatalogue();
      const diff = await loadDropDiff();
      if (!diff) { drops.replaceChildren(el('p', { class: 'dim' }, 'Nothing to compare with yet. Pantheon keeps an older copy after the next game update, or when the daily check finds DE changed the drop tables.')); showDrops.disabled = false; return; }
      // (bug hunt 4, BH4-22) The gains the drop tables place elsewhere are taken out of the missions first (DE's own
      // drop tables, read here when Mímir was opened before any page that reads them).
      try { await loadAudit(); } catch (e) { /* the missions as they are */ }
      drops.replaceChildren(...renderDropDiff(diff, dropInterest()));
      showDrops.disabled = false;
    } }, 'Show what changed');
    checks.push(el('section', { class: 'section' }, el('h3', {}, 'Drop tables'),
      el('p', { class: 'dim', title: dd && dd.ok ? 'DE\'s "Last Update" ' + (dd.lastUpdate || 'unknown') + (dd.replacedAt ? '; changed ' + formatLocal(dd.replacedAt) + ' (was ' + (dd.previousLastUpdate || 'unknown') + ')' : '') + '. DE edits the page between game updates, so Pantheon reads it again once a day while it runs.' : '' },
        dd && dd.ok ? 'Drop tables from ' + dropsDate(dd.lastUpdate) + ' · checked ' + (dd.checkedAt ? formatLocal(dd.checkedAt) : 'with the game data') + ' · checked again daily.'
        : 'Drop tables aren\'t downloaded yet.'),
      el('div', { class: 'row-actions' }, showDrops, reread), drops));

    const almanac = el('section', { class: 'section' }, el('h3', {}, 'What changed in the game files'));
    if (d.current.previousBuild) {
      const out = el('div', {});
      const compare = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
        compare.disabled = true;
        out.replaceChildren(el('p', { class: 'dim' }, 'Comparing…'));
        const alm = await loadAlmanac();
        const rows = alm ? alm.files : [];
        // What DE's newest patch notes say about the same things (Huginn N-C), when news reading has kept any.
        const notes = typeof huginnNewestChanges === 'function' ? await huginnNewestChanges(alm) : null;
        const said = new Map();
        if (notes) for (const c of notes.checked.changes) if (c.id) { if (!said.has(c.id)) said.set(c.id, []); said.get(c.id).push(c); }
        const STATE = { confirmed: 'matches', differs: 'other numbers here', 'notes only': 'not in the game files', 'not checked': '' };
        const fieldText = f => f.path + ' ' + PantheonNews.numberText(f.from) + ' → ' + PantheonNews.numberText(f.to);
        const line = i => {
          const li = el('li', {}, i.name);
          if (i.fields && i.fields.length) li.append(el('span', { class: 'dim' }, ' · ' + i.fields.slice(0, 4).map(fieldText).join(', ') + (i.fields.length > 4 ? ', …' : '')));
          for (const c of said.get(i.id) || []) li.append(el('div', { class: 'dim' }, 'DE\'s notes (' + (c.version || notes.release.key) + '): ' + PantheonNews.changeText(c) + (STATE[c.check.state] ? ' — ' + STATE[c.check.state] : '')));
          return li;
        };
        const list = items => el('ul', {}, ...items.slice(0, 50).map(line), ...(items.length > 50 ? [el('li', { class: 'dim' }, '…and ' + (items.length - 50) + ' more')] : []));
        const head = notes ? [el('p', { class: 'dim' }, 'Beside each changed number: what DE\'s notes for Update ' + notes.release.key + ' (' + notes.release.name + ') say about it. ' +
          notes.checked.summary.confirmed + ' of the notes\' ' + notes.checked.changes.length + ' number changes match the game files; ' + notes.checked.summary.unannounced +
          PantheonFormat.word(notes.checked.summary.unannounced, ' changed thing is', ' changed things are') + ' not named in those notes. Huginn has the full list.')] : [];
        out.replaceChildren(...head, ...rows.map(([key, diff]) => el('details', { class: 'diff' },
          el('summary', {}, key + ': ' + diff.added.length + ' added, ' + diff.removed.length + ' removed, ' + diff.changed.length + ' changed'),
          el('h3', {}, 'Added'), list(diff.added), el('h3', {}, 'Removed'), list(diff.removed), el('h3', {}, 'Changed'), list(diff.changed))));
      } }, 'Compare with the previous game version');
      almanac.append(el('p', { class: 'dim' }, 'Previous game version kept: ' + d.current.previousBuild), compare, out);
    } else {
      almanac.append(el('p', { class: 'dim' }, 'After the next game update, this shows what changed.'));
    }
    checks.push(almanac);
    dataTab.push(plainDetails('mimir.checks', 'Checks on Pantheon\'s data', ...checks));
  }
  const noData = () => [gameDataWaiting()];
  parts.push(subTabs('mimir', [
    { id: 'search', label: 'Search', draw: () => (haveData ? mimirSearchTab() : noData()) },
    { id: 'tags', label: 'Warframes by tag', draw: () => tagSection },
    { id: 'abilities', label: 'Abilities', draw: () => otherSection },
    { id: 'factions', label: 'Factions', draw: () => {
      const factions = el('div', {}, el('p', { class: 'dim' }, 'Loading…'));
      renderFactions(factions);
      return el('section', { class: 'section' }, el('h2', {}, 'Enemy factions'), factions);
    } },
    { id: 'data', label: 'Game data', draw: () => dataTab }
  ]));
  return parts;
}
// What Mímir shows of the game data's state: the page is drawn again only when this changes, so a search, its
// results and the item opened stay as they are while it is open.
// (2026-12-21, the owner: an item's "Where to get it" said "Reading the drop tables..." for good) With the state of
// the data Mimir reads when asked (the drop tables: read, failed, and the enemy matcher made from them): their arrival
// asks show('mimir') to draw again, which it did not while the game data's own state stood still.
function mimirSignature() {
  const d = dataStatus;
  const lazy = [lazyState('drops'), !!dropIndex, dropsMissing, lazyFailed.drops || 0, typeof heimdallMatch !== 'undefined' && !!heimdallMatch];
  return JSON.stringify(d ? [d.current && d.current.build, !!d.running, d.progress || null, (d.files || []).map(f => f.key + ':' + f.ok + ':' + f.bytes), d.deDrops || null, (d.kept && d.kept.build) || null, lazy] : null);
}

function show(id) {
  // (Plan 51) Norns folded into Janus: its old page id opens Janus on the Changes tab.
  if (id === 'norns') { if (typeof PantheonBlocks !== 'undefined') PantheonBlocks.rememberTab('janus', 'changed'); id = 'janus'; }
  // (Plan 54) On the desktop the page's window comes forward first, and the page draws into it.
  if (typeof deskFocus === 'function') deskFocus(id);
  current = id;
  renderNav();
  dataNeeds(id);   // (2026-12-18, lazy data) the drop tables or history, when the page needs them
  // The browser tab names the open module (session 15.5): "Kairos · Timing — Pantheon"; home is just "Pantheon".
  const titled = DAILY.concat(MORE).find(m => m.id === id);
  // (s57) "Pantheon (dev build)" when it runs from a development folder (appupdate.js learns that from the helper).
  const appName = typeof appUpdate !== 'undefined' && appUpdate && appUpdate.developer ? 'Pantheon (dev build)' : 'Pantheon';
  document.title = !titled || id === 'home' ? appName : titled.name + (titled.job ? ' · ' + titled.job : '') + ' — ' + appName;
  const main = document.getElementById('main');
  // (Plan 57) Not drawn again under a Home widget being dragged (today.js).
  if (id === 'home') { if (typeof todayHolding === 'function' && todayHolding()) return; swapMain(main, renderHome(), id); return; }
  if (id === 'settings') { swapMain(main, renderSettings(), id); return; }
  if (id === 'hephaestus') {
    // Built once per visit; its own controls update the results, so background refreshes don't redraw it.
    if (main.dataset.view === 'hephaestus' && main.dataset.build === String(catalogueBuild) && gameFiles) return;
    main.dataset.view = id; main.dataset.build = String(gameFiles ? catalogueBuild : '');
    main.replaceChildren(...renderHephaestus());
    return;
  }
  if (id === 'muninn' || id === 'janus' || id === 'lachesis') {
    // Keep a filter box being typed in: don't redraw under the user's cursor.
    if (main.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && main.dataset.view === id) return;
    swapMain(main, id === 'muninn' ? renderMuninn() : id === 'janus' ? renderJanus() : renderLachesis(), id);
    return;
  }
  if (id === 'friends' && typeof renderFriends === 'function') {
    // (Plan 50) Mitra, friends' accounts (app/js/friends.js). Not redrawn under a filter box being typed in.
    if (main.contains(document.activeElement) && (document.activeElement.tagName === 'TEXTAREA' || (document.activeElement.tagName === 'INPUT' && !['file', 'checkbox', 'radio'].includes(document.activeElement.type))) && main.dataset.view === id) return;
    swapMain(main, renderFriends(), id);
    return;
  }
  if (id === 'heimdall' && typeof renderHeimdall === 'function') {
    // The live companion (app/js/heimdall.js, plan 46): it asks the helper every second and redraws itself.
    swapMain(main, renderHeimdall(), id);
    return;
  }
  if (id === 'videos' && typeof renderVideos === 'function') {
    // (Plan 58) Bragi, the Videos app (app/js/videos.js). Drawn once per visit: it redraws its own parts, so the video
    // playing in its player is never reloaded by a background refresh.
    if (main.dataset.view === 'videos' && main.childNodes.length) return;
    swapMain(main, renderVideos(), id);
    return;
  }
  if (id === 'tiles' && typeof renderTiles === 'function') { swapMain(main, renderTiles(), id); return; }   // (plan 56b) Daedalus, the level tiles (tiles.js)
  if (id === 'review' && typeof renderReviewPage === 'function') {
    // What Pantheon learned, for the player to judge (app/js/review.js). Not redrawn under a box being typed in.
    if (main.contains(document.activeElement) && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName) && main.dataset.view === id) return;
    swapMain(main, renderReviewPage(), id);
    return;
  }
  if (id === 'sites' && typeof renderSitesPage === 'function') { swapMain(main, renderSitesPage(), id); return; }   // (2026-12-19) Iris, the site browser (site-browser.js)
  if (id === 'huginn') {
    // DE's news and patch notes (app/js/huginn.js); it redraws itself when its data arrives.
    swapMain(main, renderHuginn(), id);
    return;
  }
  if (id === 'lugh' || id === 'hermes') {
    // Account progress (app/js/lugh.js) and where the data comes from (app/js/hermes.js).
    swapMain(main, id === 'lugh' ? renderLugh() : renderHermes(), id);
    return;
  }
  if (id === 'kairos') {
    // Timing (app/js/kairos.js). Not redrawn under a box being typed in.
    if (main.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox' && main.dataset.view === id) return;
    swapMain(main, renderKairos(), id);
    return;
  }
  if (id === 'omoikane') {
    // Counsel (app/js/omoikane.js); it redraws itself when its data arrives. Not redrawn under an open choice list.
    if (main.contains(document.activeElement) && document.activeElement.tagName === 'SELECT' && main.dataset.view === id) return;
    swapMain(main, renderOmoikane(), id);
    return;
  }
  if (id === 'athena' && typeof renderAthena === 'function') {
    // Your builds against each kind of enemy (app/js/athena.js, s48); it redraws itself when its measures are done.
    if (main.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type === 'search' && main.dataset.view === id) return;
    swapMain(main, renderAthena(), id);
    return;
  }
  if (id === 'ebisu' && typeof renderEbisu === 'function') {
    // Standing, trade-ins and shops (app/js/ebisu.js, plan 24); it redraws itself when its table arrives.
    if (main.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && document.activeElement.type !== 'checkbox' && main.dataset.view === id) return;
    swapMain(main, renderEbisu(), id);
    return;
  }
  if (id === 'thoth' && typeof renderThoth === 'function') {
    // Every build checked at once (app/js/thoth.js, s48); it redraws itself when its audits are done. Not redrawn under
    // the filter box being typed in.
    if (main.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && main.dataset.view === id) return;
    swapMain(main, renderThoth(), id);
    return;
  }
  if (id === 'seshat') {
    // The ledger (app/js/seshat.js); it redraws itself when its data arrives.
    swapMain(main, renderSeshat(), id);
    return;
  }
  if (id === 'ganesha') {
    // Goals and what they cost (app/js/ganesha.js). Not redrawn under a box being typed in.
    if (main.contains(document.activeElement) && document.activeElement.tagName === 'INPUT' && main.dataset.view === id) return;
    swapMain(main, renderGanesha(), id);
    return;
  }
  if (id === 'mimir') {
    // Asked to draw again every minute while open (the game data is checked): it is drawn again only when what it
    // shows of the game data changed, so the search, its results and the item opened stay (owner, 2026-11-26). When
    // it is drawn again, the search comes back from mimirState and the sub-tab from its memory.
    const sig = mimirSignature();
    if (main.dataset.view === 'mimir' && main.childNodes.length && main.dataset.mimir === sig) return;
    main.dataset.mimir = sig;
    swapMain(main, renderMimir(), id);
    return;
  }
  main.dataset.view = id;
  const mod = DAILY.concat(MORE).find(m => m.id === id);
  main.replaceChildren(
    el('h1', {}, mod.name),
    el('p', { class: 'lead' }, mod.job),
    // (Plain pages, s38: the milestone stays in the code; Thoth's grades already live in Hephaestus.)
    el('div', { class: 'coming' }, id === 'thoth' ? 'Thoth\'s own page isn\'t built yet. Its build grades are in Hephaestus: open a weapon there to see them.' : 'Not built yet.')
  );
}

// (2026-12-27) A card over every page while Pantheon can't save, in the helper's words; gone when saving works again.
// Closed by the player it stays away until the words change or the next failed save.
let saveTroubleClosed = '';
function saveTroubleShow(text, fromStatus) {
  let box = document.getElementById('saveTrouble');
  if (!text) { if (box) box.remove(); saveTroubleClosed = ''; return; }
  if (fromStatus && saveTroubleClosed === text) return;
  if (box && box.dataset.text === text) return;
  if (box) box.remove();
  saveTroubleClosed = '';
  box = el('aside', { id: 'saveTrouble', class: 'upd-notice save-trouble', role: 'alert', 'data-text': text },
    el('div', { class: 'upd-head' }, el('b', {}, 'Pantheon can\'t save'),
      el('button', { class: 'btn btn-quiet btn-tiny upd-close', type: 'button', 'aria-label': 'Close this message', onclick: () => { saveTroubleClosed = text; box.remove(); } }, '\u2715')),
    el('div', {}, text));
  document.body.append(box);
}

async function refreshStatus() {
  const strip = document.getElementById('helperStatus');
  try {
    const answer = await fetch('/api/status', { headers: { 'X-Pantheon-Token': TOKEN } });
    if (!answer.ok) throw new Error('HTTP ' + answer.status);
    const data = await answer.json();
    const changed = JSON.stringify(data.gameBuild) !== JSON.stringify(lastStatus && lastStatus.gameBuild) || !lastStatus;
    lastStatus = data;
    if (typeof appUpdateAsk === 'function') appUpdateAsk(data.updateAsk || '');
    saveTroubleShow(data.saveTrouble || '', true);
    strip.className = 'status ' + (data.worldOk ? 'status-ok' : 'status-wait');
    strip.textContent = data.worldOk ? 'Helper connected' : 'Helper connected, world state not reached';
    document.getElementById('versionInfo').textContent = 'Pantheon ' + data.version + (data.gameBuild ? ' · game ' + data.gameBuild : '');
    if (current === 'home' && changed) show('home');
  } catch (problem) {
    lastStatus = null;
    strip.className = 'status status-fail';
    strip.textContent = 'Helper not connected';
    if (current === 'home') show('home');
  }
}

wireMenu();
applyTheme();
if (typeof watchMythTitles === 'function') watchMythTitles();   // the (i) beside a page's mythological name (app/js/myth.js)
show('home');
// The card frames of the core set, before any page asks for game pictures (see warmCoreCards in blocks.js).
if (typeof warmCoreCards === 'function') warmCoreCards();
loadSettings();
if (typeof startNames === 'function') startNames();         // a picture beside every game name, on every page (app/js/names.js)
if (typeof startBoosters === 'function') startBoosters();   // the boosters icon in the header (app/js/boosters.js)
if (typeof startWorldTabs === 'function') startWorldTabs(); // the world state tabs right of it (app/js/world-tabs.js)
refreshStatus();
refreshData();
// (0.1.89, performance pass) The helper's state and the game data each minute, the accounts every 10 s, only while
// Pantheon is in use (PantheonActive, app/js/active.js); asked once more as soon as it is back. The accounts are still
// read each minute while Pantheon is seen beside the game (another program in front), for the pages that show them.
PantheonActive.every(60000, refreshStatus);
PantheonActive.every(60000, refreshData);
refreshAccounts();
PantheonActive.every(10000, refreshAccounts, { whenAway: 60000 });

// (s58, plan 40) The parts of a mission record that go with its objective text (PantheonPlay.objectiveText): endless
// rewards with their rotations, a Void Fissure's relics and rewards, and names for game paths.
function missionObjectiveExtra(m) {
  return { endless: (m && m.endless) || null, fissure: (m && m.fissure) || null, arbitration: PantheonPlay.isArbitration(m), tau: (m && m.tau) || null, jobs: (m && m.jobs) || null, prisoners: Number(m && m.prisonersFreed) || 0,
    name: id => { try { return typeof kairosItemName === 'function' ? kairosItemName(id) : ''; } catch (e) { return ''; } } };
}
if (typeof tileShareStart === 'function') tileShareStart();   // (2026-12-25) sharing map tiles: is the notice due
if (typeof errorShareStart === 'function') errorShareStart();   // (2026-12-26) error reports: is the notice due
