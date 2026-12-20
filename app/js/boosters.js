// The boosters icon in the header's top right (session s47). What is running is worked out by PantheonBoosters
// (app/js/engine/boosters.js): event boosters from the helper's view of the world state (/api/world), and the account's
// own boosters and blessings from the account copy. (s57, the owner: "removing the ability to manually add a booster
// from the booster tracker": the form is gone, and boosters entered by hand before, kept in the helper's settings file
// as "boosters", are cleared from it.) With nothing running the icon is a quiet outline; with something running it
// shows the first booster's picture and how many there are. Pointing at it or clicking it opens the list (time left,
// an event's or the account's). Uses main.js's api() and TOKEN, dom.js's el() and pictures.js.
'use strict';

const boosterState = {
  world: null,      // the helper's world view (only its boosters are read)
  pinned: false,    // the list was opened by a click and stays open
  openInfo: new Set(),   // (s57) the rows opened to show what the booster gives and how it works

  tick: null, wake: null, started: false,
  turn: null, cycleAt: 0   // (s57) the icon's turning through its notices
};

// A booster's or blessing's symbol as the game shows a running one (s57: shipped with Pantheon), else the market's
// picture of the booster, and when neither can be had a round mark with two letters instead.
function boosterMark(row, size) {
  const fallback = () => el('span', { class: 'booster-mark booster-mark-' + size + ' booster-k-' + (row.blessing ? 'blessing' : row.kind || 'event'), 'aria-hidden': 'true' }, row.short || '2×');
  const market = row.picture ? PantheonPictures.pictureUrl(row.picture) : null;
  const src = row.icon ? pictureStamp(row.icon) : market;   // (0.1.89, static stamps) engine/boosters.js names it before pictures.js loads
  if (!src) return fallback();
  const img = el('img', { class: 'booster-pic booster-pic-' + size + (row.blessing ? ' booster-blessing' : ''), src, alt: '', decoding: 'async' });
  img.addEventListener('error', () => {
    if (!img.parentNode) return;
    if (market && img.getAttribute('src') !== market) img.setAttribute('src', market); else img.replaceWith(fallback());
  });
  return img;
}

// Boosters entered by hand before s57 are cleared from the settings file (no longer shown or entered).
async function boosterLoad() {
  try {
    // (2026-12-20, start requests) the settings main.js's loadSettings asked for at start, when it did (one request)
    const first = typeof settingsAtStart === 'function' ? settingsAtStart() : null;
    const stored = (await (first || api('/api/settings'))).settings.boosters;
    if (Array.isArray(stored) && stored.length) {
      await api('/api/settings', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ boosters: [] }) });
      if (typeof userSettings === 'object' && userSettings) userSettings.boosters = [];
    }
  } catch (e) { /* the helper is not answering: nothing to clear now */ }
  await boosterLoadWorld();
  boosterDraw();
}
async function boosterLoadWorld() {
  try { const a = await shared('/api/world', () => api('/api/world'), { keepMs: 5000 }); if (a && a.world) boosterState.world = a.world; } catch (e) { /* keep the last view */ }
  if (typeof worldTabsDraw === 'function') worldTabsDraw();   // the world state tabs beside the icon read the same view
}

// (s57) The account copy's boosters and blessings (buildAccount's `boosters`), or none while no account is loaded.
function boosterAccount() { return typeof account !== 'undefined' && account && Array.isArray(account.boosters) ? account.boosters : []; }
function boosterRows() { return PantheonBoosters.active(boosterState.world, [], Date.now(), boosterAccount()); }

// (s57, the owner: "Add it, with a red pip when there's a new item to claim from the foundry.") The game lists
// "N Item(s) Ready To Claim" with the boosters (its notices, top right); so does this panel, from the account copy's
// Foundry builds whose finish time has passed (PantheonFoundry.readyToClaim). A red pip on the icon marks ready items
// not yet seen here; opening the list (pointing at it or clicking it) counts them as seen, kept in this browser.
const BOOSTER_SEEN_KEY = 'pantheon.foundrySeen';   // (2026-12-19) one per account (PantheonAccountStorage)
function boosterSeen() { try { const v = JSON.parse(localStorage.getItem(PantheonAccountStorage.name(BOOSTER_SEEN_KEY)) || '[]'); return new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string') : []); } catch (e) { return new Set(); } }
function boosterClaims() {
  const building = typeof account !== 'undefined' && account && account.progress ? account.progress.building || [] : [];
  return typeof PantheonFoundry !== 'undefined' ? PantheonFoundry.readyToClaim(building, Date.now(), boosterSeen()) : { ready: [], fresh: [], next: 0 };
}
function boosterSawClaims() {
  const c = boosterClaims();
  if (!c.fresh.length) return;
  const keep = [...boosterSeen(), ...c.fresh.map(r => r.key)].slice(-200);
  try { localStorage.setItem(PantheonAccountStorage.name(BOOSTER_SEEN_KEY), JSON.stringify(keep)); } catch (e) { /* this visit only */ }
  boosterDraw();
}
function boosterClaimName(type) {
  const row = typeof gameScreenRow === 'function' ? gameScreenRow(type) : null;
  return String((row && row.name) || PantheonLabels.name(type)).replace(/ Blueprint$/i, '');
}

// (s57, the owner: "collapsed by default, just the title") A row shows the booster's or blessing's name only; a
// click on it opens what it gives and how it works. Which rows are open is kept across the panel's redraws.
function boosterWhat(r) {
  const key = r.source + '|' + (r.code || r.kind);
  const more = el('span', { class: 'booster-more' },
    el('span', { class: 'dim no-names' }, r.source === 'event' ? r.gives : r.gives + (r.blessing ? ' · a Relay blessing' : ' · yours')),
    r.how ? el('span', { class: 'dim booster-how' }, r.how) : null);
  const info = el('details', { class: 'booster-what' },
    el('summary', { class: 'no-names' }, el('b', {}, r.name)),   // "Iceblade of Narin", "Affinity Blessing": a name, not words to link
    more);
  if (boosterState.openInfo.has(key)) info.open = true;
  info.addEventListener('toggle', () => { if (info.open) boosterState.openInfo.add(key); else boosterState.openInfo.delete(key); });
  return info;
}

// The panel's list, built anew on every change; the time-left cells are then kept current by boosterTick.
function boosterPanel(rows, claims) {
  const B = PantheonBoosters;
  const list = rows.length ? el('ul', { class: 'booster-list' }) : el('p', { class: 'dim booster-none' }, 'No boosters are running right now.');
  // Foundry items ready to claim, first, as the game lists them
  let claimRow = null;
  if (claims && claims.ready.length) {
    const n = claims.ready.length, fresh = new Set(claims.fresh.map(r => r.key));
    claimRow = el('div', { class: 'booster-claim' + (fresh.size ? ' booster-claim-new' : '') },
      el('span', { class: 'booster-claim-mark', 'aria-hidden': 'true' }, '\u2692'),
      el('details', { class: 'booster-what' },
        el('summary', { class: 'no-names' }, el('b', {}, n + ' Item' + PantheonFormat.s(n) + ' Ready To Claim')),
        el('span', { class: 'booster-more' }, el('span', { class: 'dim' }, 'In the Foundry, as AlecaFrame last saw your account:'),
          el('ul', { class: 'booster-claim-list' }, ...claims.ready.map(r => el('li', {}, boosterClaimName(r.type), fresh.has(r.key) ? el('span', { class: 'booster-new' }, ' new') : null,
            el('span', { class: 'dim' }, ' \u00b7 done ' + new Date(r.doneAt).toLocaleString(PantheonFormat.locale()))))))));
  }
  for (const r of rows) {
    list.append(el('li', { class: 'booster-row booster-from-' + r.source },
      boosterMark(r, 'm'),
      boosterWhat(r),
      el('span', { class: 'booster-left', 'data-to': String(r.to || 0) }, r.left == null ? 'no end given' : B.leftText(r.left)),
      el('span', { class: 'booster-x-none' })));
  }
  return el('div', { class: 'booster-panel', id: 'boosterPanel', role: 'group', 'aria-label': 'Boosters' },
    el('h2', {}, 'Boosters'), claimRow, list,
    el('p', { class: 'dim booster-foot' }, 'Your boosters and blessings come from your account, as AlecaFrame last saw it: one started since shows after AlecaFrame reads your account again. Event boosters come from the game\'s live info and are on for everyone. A Relay blessing gives 25% more for 3 hours; given again, its 3 hours start over.'));
}

function boosterDraw() {
  const spot = document.getElementById('boosterSpot');
  if (!spot || typeof PantheonBoosters === 'undefined') return;
  const B = PantheonBoosters, rows = boosterRows(), s = B.summary(rows), claims = boosterClaims();
  spot.dataset.count = String(s.count);
  spot.dataset.claims = String(claims.ready.length) + '/' + claims.fresh.length;
  spot.className = 'booster-spot' + (s.count || claims.ready.length ? ' booster-on' : ' booster-quiet') + (boosterState.pinned ? ' open' : '');
  const claimText = claims.ready.length ? '. ' + claims.ready.length + ' Foundry item' + PantheonFormat.s(claims.ready.length) + ' ready to claim' + (claims.fresh.length ? ' (' + claims.fresh.length + ' new)' : '') : '';
  const pip = claims.fresh.length ? el('span', { class: 'booster-pip', 'aria-hidden': 'true' }) : null;
  // The icon's face, as the game's notices icon (watched in the game, s57): one notice at a time in the list's order
  // (Foundry items ready to claim first, then each running booster or blessing), each held about 4.4 seconds, then
  // faded out and the next faded in (about 0.35 seconds each), the frame still; with one notice it stays.
  const layers = (claims.ready.length ? [el('img', { class: 'booster-pic booster-pic-s booster-claim-pic', src: pictureStamp('/img/core/foundry-ready.png'), alt: '', decoding: 'async' })] : [])
    .concat(rows.map(r => boosterMark(r, 's')));
  const face = layers.length > 1
    ? [el('span', { class: 'booster-cycle', 'aria-hidden': 'true' }, ...layers.map((m, i) => el('span', { class: 'booster-layer' + (i === boosterState.cycleAt % layers.length ? ' on' : '') }, m)))]
    : layers.length ? layers : [el('span', { class: 'booster-mark booster-mark-s booster-k-none', 'aria-hidden': 'true' }, '2×')];
  if (s.count) face.push(el('span', { class: 'booster-count', 'aria-hidden': 'true' }, String(s.count)));
  const button = el('button', { class: 'booster-button', type: 'button', id: 'boosterButton', 'aria-expanded': String(boosterState.pinned), 'aria-controls': 'boosterPanel', 'aria-label': s.text + claimText + '. Open the boosters list',
    onclick: () => { boosterState.pinned = !boosterState.pinned; boosterDraw(); boosterSawClaims(); const b = document.getElementById('boosterButton'); if (b) b.focus(); } }, ...face, pip);
  spot.replaceChildren(button, boosterPanel(rows, claims));
  boosterCycle(layers.length);
  boosterSchedule();
}

// The face's turn (see boosterDraw): every 4.8 seconds the next notice, unless motion is turned down (Settings, or the
// system's reduced motion while Pantheon's setting is "auto"), when the first one stays.
const BOOSTER_TURN_MS = 4800;
function boosterStill() { return motionStill(); }
// (0.1.89) The turn, the clock and the world state sleep while Pantheon is not in use (PantheonActive).
function boosterTurnStop() { if (boosterState.turn) boosterState.turn.stop(); boosterState.turn = null; }
function boosterCycle(count) {
  boosterTurnStop();
  if (count < 2 || boosterStill()) return;
  boosterState.turn = PantheonActive.every(BOOSTER_TURN_MS, () => {
    const spot = document.getElementById('boosterSpot'), all = spot ? [...spot.querySelectorAll('.booster-layer')] : [];
    if (all.length < 2) { boosterTurnStop(); return; }
    // (a11y pass) motion turned down while it turns: it stops on the one in front (it waited for the next redraw)
    if (boosterStill()) { boosterTurnStop(); return; }
    boosterState.cycleAt = (boosterState.cycleAt + 1) % all.length;
    all.forEach((l, i) => l.classList.toggle('on', i === boosterState.cycleAt));
  });
}

// Every second: the time-left cells, and a redraw when something ran out.
function boosterTick() {
  const B = PantheonBoosters, now = Date.now();
  const spot = document.getElementById('boosterSpot');
  if (!spot) return;
  let ended = false;
  for (const cell of spot.querySelectorAll('.booster-left')) {
    const to = Number(cell.dataset.to);
    if (!to) continue;
    if (to <= now) ended = true;
    else cell.textContent = B.leftText(to - now);
  }
  const c = boosterClaims();
  if (ended || boosterRows().length !== Number(spot.dataset.count) || spot.dataset.claims !== String(c.ready.length) + '/' + c.fresh.length) {
    spot.dataset.count = '';
    boosterDraw();
  } else {
    const button = document.getElementById('boosterButton');
    const s = B.summary(boosterRows());
    if (button && !button.title.startsWith(s.text)) boosterDraw();
  }
}

// The clock runs every second while anything is running (the list may be open by pointing at it); with nothing
// running it only wakes when a listed event begins.
function boosterSchedule() {
  const B = PantheonBoosters, now = Date.now();
  const running = boosterRows().length > 0;
  if (running && !boosterState.tick) boosterState.tick = PantheonActive.every(1000, boosterTick);
  if (!running && boosterState.tick) { boosterState.tick.stop(); boosterState.tick = null; }
  clearTimeout(boosterState.wake);
  const nextBuild = boosterClaims().next;
  const at = [B.nextChange(boosterState.world, [], now, boosterAccount()), nextBuild].filter(Boolean).reduce((m, x) => (m && m < x ? m : x), 0);
  if (at && (!running || at === nextBuild)) boosterState.wake = setTimeout(boosterDraw, Math.min(Math.max(at - now + 500, 1000), 6 * 3600000));
}

function startBoosters() {
  if (boosterState.started || !document.getElementById('boosterSpot') || typeof PantheonBoosters === 'undefined') return;
  boosterState.started = true;
  const spot = document.getElementById('boosterSpot');
  spot.addEventListener('mouseenter', () => setTimeout(boosterSawClaims, 600));
  spot.addEventListener('focusin', () => setTimeout(boosterSawClaims, 600));
  boosterDraw();
  boosterLoad();
  // The world state is read anew by the helper every 20 minutes at most; ask every 5 so a new event shows soon.
  PantheonActive.every(5 * 60000, () => boosterLoadWorld().then(boosterDraw));
  // A click elsewhere, or Escape, closes a list that was opened by a click.
  document.addEventListener('click', e => { const spot = document.getElementById('boosterSpot'); if (boosterState.pinned && spot && !spot.contains(e.target) && document.contains(e.target)) { boosterState.pinned = false; boosterDraw(); } });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const spot = document.getElementById('boosterSpot');
    const inside = spot && spot.contains(document.activeElement);
    if (!boosterState.pinned && !inside) return;
    boosterState.pinned = false; spot.dataset.count = ''; boosterDraw();
    const b = document.getElementById('boosterButton'); if (b) b.focus();
  });
}
