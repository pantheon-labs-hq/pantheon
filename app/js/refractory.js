// The game's DARK REFRACTORY as Kairos's Dark Refractory tab (from Muninn 2026-12-18; s58, plan 39 D; seen in the running game on 2026-12-08:
// pantheon-notes/design/descendia-in-game.md, captures in descendia-compare/). Three views as in the game: the
// Refractory itself (two portals), The Descendia (the tower of Infernums) and The Perita Rebellion (the three Recall
// missions and the Focus schools' Initiatives).
//
// Laid out on the same 1920 x 1080 stage as the other game screens (game-helminth.js: ghPos, ghFit). The game was
// measured on a wide screen: its centre column is kept (x -> (x - 784) * 1.634 + 960, y -> y * 1.634) and the corners
// moved in. The Descendia is the game's own pixels in layers (plan 42, app/img/refractory/descendia), the portals,
// cards and Recall scenes are pictures cut from the game, and the rest is drawn here in CSS and SVG.
// Pantheon descends nothing: DESCEND and the Recall cards only say what the game would do.
// Reads: the account (kairos.descent, presets, arsenal, resources), Kairos's world view (descendia), the mission
// history (accountMissions) and PantheonRefractory.
'use strict';

// picked: a start was chosen here with the chevrons (until then the view opens, like the game, on the deepest start
// the account has unlocked). offset: on The Descendia, the scene row at the screen's top (null: show the chosen start); from: the row it was at
// before a chevron jump, so the new view can slide from there.
const refractoryState = { view: 'hub', steel: true, start: 0, picked: false, offset: null, from: null, tip: null, recordsOf: null, recordsTab: 'bests', recordsBy: 'recall', recordsSort: 'newest' };   // (s59) the Mission Records page: the Recall it shows (null: all), its tab, grouping and sort
const DR_X = 607;             // the tower's centre (stage px)
const DR_MEDAL_X = 1056;      // the reward medallions' centre
const DR_CARD_X = 1326;       // the starting-point cards' left edge
const DR_PLATE_RIGHT = 920;   // the tower plate's right edge: the lines to the medallions and cards go on from here
const DR_PIC = '/img/refractory/descendia/';

function drSvg(markup, cls) { return ghSvg(markup, cls); }
function drLeft(ms) { const m = Math.max(0, Math.floor(ms / 60000)); return m >= 1440 ? Math.floor(m / 1440) + 'd ' + Math.floor(m % 1440 / 60) + 'h' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }

// The world view, from Kairos (null when it has not been read).
function drWorld() { return typeof kairosWorld !== 'undefined' && kairosWorld && kairosWorld.world ? kairosWorld.world : null; }

function refractoryScreen(redraw) {
  if (!account) return el('p', { class: 'dim' }, 'The Dark Refractory shows once your account is loaded.');
  if (typeof kairosWorld !== 'undefined' && kairosWorld === null && typeof loadKairosWorld === 'function') loadKairosWorld().then(redraw).catch(() => {});
  const s = refractoryState;
  const stage = el('div', { class: 'gh-stage dr-stage dr-' + s.view + ' no-names' });
  if (s.view === 'descendia') drDescendia(stage, redraw);
  else if (s.view === 'perita') drPerita(stage, redraw);
  else if (s.view === 'records') drRecords(stage, redraw);
  else drHub(stage, redraw);
  // The corners as the game has them: the currencies top right, EXIT bottom right.
  stage.append(ghPos(el('div', { class: 'gh-money dr-money' }, el('span', {}, '¤ ' + Number(account.summary.credits || 0).toLocaleString(PantheonFormat.locale())), el('span', {}, '◈ ' + Number(account.summary.platinum || 0).toLocaleString(PantheonFormat.locale()))), 1500, 40, 380, 42));
  if (s.view !== 'hub') stage.append(ghPos(el('button', { class: 'dr-btn dr-exit', type: 'button', onclick: () => { s.view = s.view === 'records' ? 'perita' : 'hub'; s.tip = null; redraw(); } }, s.view === 'records' ? 'BACK' : 'EXIT'), 1770, 985, 110, 40));
  const fit = el('div', { class: 'gh-fit' }, stage);
  if (ghFitWatch) ghFitWatch.observe(fit); else requestAnimationFrame(() => ghFit(fit));
  return fit;
}

// ---------- the Refractory: the swirling backdrop and the two portals ----------
function drHub(stage, redraw) {
  stage.append(el('div', { class: 'dr-marble', 'aria-hidden': 'true' }, drMarble('a', '#ff7a2a', 7), drMarble('b', '#36e4ff', 23)),
    drSpecks('dr-speck', 70));
  // (s58) The portals are the game's own pictures (app/img/refractory, cut from the hub on 2026-12-08), faded at the
  // edges by a mask as the game's mist fades them; pic: [left, top, width, height] from the button's corner.
  const portal = (id, name, x, cls, pic) => {
    const b = el('button', { class: 'dr-portal ' + cls, type: 'button', 'aria-label': 'Open ' + name, onclick: () => { refractoryState.view = id; refractoryState.offset = null; redraw(); } },
      el('img', { class: 'dr-portal-pic', src: pictureStamp('/img/refractory/portal-' + id + '.jpg'), alt: '', decoding: 'async', style: 'left:' + pic[0] + 'px;top:' + pic[1] + 'px;width:' + pic[2] + 'px;height:' + pic[3] + 'px' }),
      el('span', { class: 'dr-portal-mist', 'aria-hidden': 'true' }),
      drSvg('<svg viewBox="0 0 400 90" width="460" height="104"><g fill="none" stroke="#d8b46a" stroke-width="2"><path d="M8 6 C30 30 40 40 40 40"/><path d="M392 6 C370 30 360 40 360 40"/><path d="M40 72 H180 L200 86 L220 72 H360"/><path d="M34 40 L46 40 M354 40 L366 40"/></g><path d="M200 80 l5 6 -5 6 -5 -6z" fill="#d8b46a"/></svg>', 'dr-scroll'),
      el('span', { class: 'dr-portal-name' }, name));
    return ghPos(b, x, 120, 460, 780);
  };
  // Measured in the game: the portals' middles sit at x 422 and 1501 of 1920, their names at y 830.
  stage.append(portal('descendia', 'THE DESCENDIA', 192, 'dr-portal-fire', [-72, 20, 600, 660]), portal('perita', 'THE PERITA REBELLION', 1271, 'dr-portal-ice', [-151, 0, 760, 680]),
    ghPos(el('p', { class: 'dr-hub-note' }, 'The Operator stands between the two. Pick a portal to see this week\'s tower or the Recall missions.'), 760, 420, 400),
    ghPos(el('span', { class: 'dr-btn dr-btn-flat', 'aria-hidden': 'true' }, 'SANCTUM ANATOMICA'), 1480, 985, 276, 40),
    ghPos(el('span', { class: 'dr-btn dr-btn-flat', 'aria-hidden': 'true' }, 'EXIT'), 1770, 985, 110, 40));
}
// The swirling marble: fractal noise cut into thin contour lines (the oil-on-water veins), drawn once and turned slowly.
function drMarble(id, colour, seed) {
  const f = 'dr-mf-' + id;
  const bands = []; for (let i = 0; i < 72; i++) bands.push(i % 9 === 4 || i % 9 === 5 ? 1 : 0);   // (s58) two bands: the game's veins are broad and soft
  return drSvg('<svg viewBox="0 0 1400 1400" width="2800" height="2800" preserveAspectRatio="none"><defs><filter id="' + f + '" x="0" y="0" width="100%" height="100%">' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.0032" numOctaves="4" seed="' + seed + '"/>' +
    '<feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.6 0 0 0 -0.3"/>' +
    '<feComponentTransfer><feFuncA type="discrete" tableValues="' + bands.join(' ') + '"/></feComponentTransfer>' +
    '<feGaussianBlur stdDeviation="2.6" result="v"/><feFlood flood-color="' + colour + '"/><feComposite operator="in" in2="v"/></filter></defs>' +
    '<rect width="1400" height="1400" filter="url(#' + f + ')"/></svg>', 'dr-veins dr-veins-' + id);
}
function drSpecks(cls, n) {
  const box = el('div', { class: 'dr-specks', 'aria-hidden': 'true' });
  for (let i = 0; i < n; i++) {
    const p = el('span', { class: cls });
    p.style.left = Math.round(Math.random() * 1920) + 'px'; p.style.top = Math.round(300 + Math.random() * 800) + 'px';
    p.style.animationDelay = (-Math.random() * 14).toFixed(2) + 's'; p.style.animationDuration = (9 + Math.random() * 9).toFixed(2) + 's';
    p.style.setProperty('--dx', Math.round(Math.random() * 120 - 60) + 'px');
    if (cls === 'dr-speck') {
      // (s58, the game's hub frame by frame) bright cyan slivers in loose clusters, mostly in the upper half, that
      // drift sideways and flicker, rather than dots rising.
      const cx = [300, 700, 1200, 1650][i % 4], cy = [260, 160, 120, 300][i % 4];
      p.style.left = Math.round(cx + (Math.random() - 0.5) * 520) + 'px'; p.style.top = Math.round(cy + (Math.random() - 0.3) * 420) + 'px';
      p.style.width = Math.round(6 + Math.random() * 22) + 'px'; p.style.height = Math.round(2 + Math.random() * 4) + 'px';
      p.style.setProperty('--rot', Math.round(Math.random() * 180) + 'deg'); p.style.setProperty('--dx', Math.round(Math.random() * 160 - 80) + 'px');
      p.style.animationDuration = (4 + Math.random() * 5).toFixed(2) + 's'; p.style.animationDelay = (-Math.random() * 9).toFixed(2) + 's';
    } else if (cls === 'dr-ember') {
      // (plan 42, measured frame by frame) The Descendia's embers fly up and to the right at 150-400 px/s: the 420 px
      // rise takes 1.1-2.8 s and drifts 100-300 px right.
      p.style.animationDuration = (1.1 + Math.random() * 1.7).toFixed(2) + 's'; p.style.animationDelay = (-Math.random() * 3).toFixed(2) + 's';
      p.style.setProperty('--dx', Math.round(100 + Math.random() * 200) + 'px');
    }
    box.append(p);
  }
  return box;
}

// ---------- The Descendia ----------
// (plan 42) The game's own pixels in layers, cut from captures of the game on 2026-12-08 (app/img/refractory/descendia;
// how: pantheon-notes tools/descendia/methodology.md). Back to front: the rock wall, fixed to the screen; the fire, one
// 13.3 s loop of 40 frames cross-faded; the floating rocks, which scroll at 95% of the scene; the tower plate with
// every tier lit, darkened to 19% under the chosen start (as the game draws its dark tiers), and the chosen start's
// crown, ring or base cut from the game. Pantheon draws on top only what depends on the account or the week: the
// badges' hover areas, the reward medallions and their lines, the cards, the switch and DESCEND. Where each piece goes
// is PantheonRefractory.descendiaLayout (measured in the game).
let drLayoutNow = null, drFireTimer = 0;
function drDescendia(stage, redraw) {
  const s = refractoryState, R = PantheonRefractory, G = R.DESCENDIA;
  const t = R.tower(drWorld(), (account.kairos && account.kairos.descent) || [], Date.now(), s.steel);
  if (!s.picked) s.start = Math.max(0, t.starts.map(x => x.open).lastIndexOf(true));
  if (s.start >= t.starts.length) s.start = 0;
  const start = t.starts[s.start], L = R.descendiaLayout(start.floor);
  drLayoutNow = L;
  const clampRow = v => Math.max(L.top, Math.min(L.bottom, v));
  s.offset = clampRow(s.offset == null ? L.focus : s.offset);
  stage.append(el('img', { class: 'dr-wall', src: pictureStamp(DR_PIC + 'wall.jpg'), alt: '', 'aria-hidden': 'true', decoding: 'async' }));
  // The fire, in bands (a chosen 7 or 14 pushes the part under its ring down); each band holds two frames that
  // cross-fade (drFireRun).
  const fire = el('div', { class: 'dr-layer dr-firelayer', 'aria-hidden': 'true' });
  for (const b of L.fire) fire.append(ghPos(el('div', { class: 'dr-band' }, el('div', { class: 'dr-band-in', style: 'top:' + (-b.from) + 'px' },
    el('img', { class: 'dr-fire-a', alt: '', src: pictureStamp(DR_PIC + 'fire-00.webp') }), el('img', { class: 'dr-fire-b', alt: '', src: pictureStamp(DR_PIC + 'fire-01.webp') }))), G.left, b.y, G.width, b.to - b.from));
  if (L.light) fire.append(ghPos(el('img', { class: 'dr-light', alt: '', src: pictureStamp(DR_PIC + L.light.pic + '.jpg'), decoding: 'async' }), G.left, L.light.y, G.width, 701));
  const rocks = el('div', { class: 'dr-layer dr-rocklayer', 'aria-hidden': 'true' }, ghPos(el('img', { alt: '', src: pictureStamp(DR_PIC + 'rocks.webp'), decoding: 'async' }), G.left, 0, G.width, G.height));
  const scene = el('div', { class: 'dr-layer dr-scene' });
  scene.style.height = L.height + 'px';
  for (const p of L.pieces) scene.append(drPiece(p, G));
  for (const f of t.floors) scene.append(drTier(f, t, L));
  // The starting points' cards on their lines, and under the open one the switch, DESCEND, the reset and Respawns.
  for (const [i, sp] of t.starts.entries()) {
    scene.append(ghPos(el('span', { class: 'dr-line dr-card-line' }, el('i', {})), DR_PLATE_RIGHT, L.lineY(sp.floor) - 1, DR_CARD_X - DR_PLATE_RIGHT, 3));
    scene.append(...drCard(sp, i === s.start, t, L, redraw));
  }
  stage.append(fire, rocks, scene);
  const layers = [[fire, 1], [rocks, G.rockRate], [scene, 1]];
  const place = (row, slide) => {
    for (const [box, rate] of layers) { box.classList.toggle('dr-slide', !!slide); box.style.transform = 'translateY(' + (-Math.round(row * rate)) + 'px)'; }
  };
  // After a chevron jump the view slides from where it was to the new start (the game's ease-out, about 250 ms).
  if (s.from != null) { const to = s.offset; place(clampRow(s.from), false); s.from = null; requestAnimationFrame(() => requestAnimationFrame(() => place(to, true))); }
  else place(s.offset, false);
  // The embers drift over everything, fixed to the screen.
  stage.append(drSpecks('dr-ember', 40));
  // The chevrons: each jumps to the next starting point (or the one before).
  const jump = d => { const n = s.start + d; if (n < 0 || n >= t.starts.length) return; s.from = s.offset; s.start = n; s.picked = true; s.offset = null; s.tip = null; redraw(); };
  stage.append(ghPos(el('button', { class: 'dr-chev dr-chev-up', type: 'button', 'aria-label': 'The starting point above', disabled: s.start === 0 ? '' : null, onclick: () => jump(-1) }, drChevSvg(true)), DR_X - 60, 40, 120, 60),
    ghPos(el('button', { class: 'dr-chev dr-chev-down', type: 'button', 'aria-label': 'The starting point below', disabled: s.start === t.starts.length - 1 ? '' : null, onclick: () => jump(1) }, drChevSvg(false)), DR_X - 60, 958, 120, 60));
  // The wheel scrolls the scene, a notch at a time as the game does (266 rows a notch, eased), clamped to the tower.
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    const notch = e.deltaMode === 1 ? e.deltaY / 3 : e.deltaY / 100;
    s.offset = clampRow(s.offset + notch * 266);
    drHideTip(); place(s.offset, true);
  }, { passive: false });
  stage.append(drLoadout());
  refractoryTipBox(stage);
  if (!t.known) stage.append(ghPos(el('p', { class: 'dr-note' }, 'This week\'s rewards show once your account is read after you open The Descendia in the game. Until then the medallions mark where the rewards are.'), 40, 1000, 900));
  drFireRun(stage);
}
// One picture of the layout: the whole picture at its row, or rows from..to of the lit plate (its 892-row tiles).
function drPiece(p, G) {
  const dark = p.dark ? ' dr-dark' : '';
  if (p.pic !== 'plate') {
    const img = el('img', { class: 'dr-piece' + dark + (p.pic === 'floor' ? ' dr-lava' : ''), alt: '', 'aria-hidden': 'true', decoding: 'async', src: pictureStamp(DR_PIC + p.pic + (p.pic === 'floor' ? '.jpg' : '.webp')) });
    img.style.left = G.left + 'px'; img.style.top = p.y + 'px'; img.style.width = G.width + 'px';
    return img;
  }
  const inner = el('div', { class: 'dr-band-in', style: 'top:' + (-p.from) + 'px' });
  for (let i = 0; i * G.tile < G.height; i++) {
    if ((i + 1) * G.tile <= p.from || i * G.tile >= p.to) continue;
    inner.append(ghPos(el('img', { alt: '', decoding: 'async', src: pictureStamp(DR_PIC + 'plate-' + i + '.webp') }), 0, i * G.tile, G.width, G.tile));
  }
  return ghPos(el('div', { class: 'dr-band dr-plate' + dark, 'aria-hidden': 'true' }, inner), G.left, p.y, G.width, p.to - p.from);
}
// The fire loop: every 1/40 of 13.3 s the next frame fades in over the last (two pictures per band). Stops when the
// stage leaves the page, and does not run when motion is reduced.
const drFirePics = [];
function drFireRun(stage) {
  clearInterval(drFireTimer);
  const G = PantheonRefractory.DESCENDIA, step = G.fireLoopMs / G.fireFrames;
  const reduced = document.documentElement.dataset.motion === 'reduced'
    || (document.documentElement.dataset.motion !== 'full' && window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  if (reduced) return;
  if (!drFirePics.length) for (let k = 0; k < G.fireFrames; k++) { const im = new Image(); im.src = pictureStamp(DR_PIC + 'fire-' + String(k).padStart(2, '0') + '.webp'); drFirePics.push(im); }
  let k = 1;
  drFireTimer = setInterval(() => {
    if (!stage.isConnected) { clearInterval(drFireTimer); return; }
    if (document.documentElement.dataset.fxPaused === 'yes') return;   // (s59) the "Pause" performance setting
    k = (k + 1) % G.fireFrames;
    const showB = k % 2 === 1, src = drFirePics[k].src;
    for (const band of stage.querySelectorAll('.dr-firelayer .dr-band')) {
      band.querySelector(showB ? '.dr-fire-b' : '.dr-fire-a').src = src;
      band.classList.toggle('dr-show-b', showB);
    }
  }, step);
}
function drChevSvg(up) {
  return drSvg('<svg viewBox="0 0 120 60" width="120" height="60"><path d="' + (up ? 'M10 52 C40 40 52 20 60 6 C68 20 80 40 110 52 C80 44 66 34 60 24 C54 34 40 44 10 52Z' : 'M10 8 C40 20 52 40 60 54 C68 40 80 20 110 8 C80 16 66 26 60 36 C54 26 40 16 10 8Z') + '" fill="#f3e2c4" stroke="#fff" stroke-width="1"/></svg>', 'dr-chev-svg');
}
// One Infernum: the hover area over its badge (the badge itself is in the game's picture), and its reward medallion
// on a line.
function drTier(f, t, L) {
  const n = f.floor, y = L.badgeY(n), base = n === 21, parts = [];
  const reached = n <= t.claimed + 1;
  // Pantheon's own note on what the Infernum holds (the game shows nothing on a tier): its mode, its penance or boss.
  const what = [f.mode ? f.mode.name + (f.mode.guessed ? ' [?]' : '') : null, f.boss ? 'against ' + f.boss : f.penance ? 'Penance: ' + f.penance + ' [?]' : null].filter(Boolean).join(' · ');
  const badge = el('button', { class: 'dr-badge' + (reached ? ' dr-badge-on' : '') + (f.done ? ' dr-badge-done' : ''), type: 'button',
    'aria-label': 'Infernum ' + n + (what ? ': ' + what : '') + (f.done ? ', claimed this week' : ''),
    onmouseenter: () => drShowTip({ kind: 'floor', floor: f, what }), onmouseleave: drHideTip, onfocus: () => drShowTip({ kind: 'floor', floor: f, what }), onblur: drHideTip });
  parts.push(ghPos(badge, DR_X - 40, y - 28, 80, 56));
  if (f.reward.kind) {
    const my = base ? L.lineY(21) : L.medalY(n);
    const mx = base ? 1210 : DR_MEDAL_X;
    if (!base) parts.push(ghPos(el('span', { class: 'dr-line' }, el('i', {})), DR_PLATE_RIGHT, my - 1, DR_MEDAL_X - 64 - DR_PLATE_RIGHT, 3));
    const item = f.reward.items[0] || null;
    // The game pins a lock under every reward after the next one to claim, and ticks the claimed ones.
    const locked = !f.done && n > t.next;
    const medal = el('button', { class: 'dr-medal' + (locked ? ' dr-medal-locked' : '') + (f.done ? ' dr-medal-done' : ''), type: 'button',
      'aria-label': 'Infernum ' + n + ' reward: ' + (item ? item.count + ' x ' + drItemName(item.id) : 'not known yet'),
      onmouseenter: () => drShowTip({ kind: 'reward', floor: f, item }), onmouseleave: drHideTip, onfocus: () => drShowTip({ kind: 'reward', floor: f, item }), onblur: drHideTip },
      drSvg(drMedalFrame(), 'dr-medal-frame'),
      el('span', { class: 'dr-medal-pic' }, item ? gameScreenPic(PantheonCodex.looseIdOf(item.id), 'l', drItemName(item.id)) : el('span', { class: 'dr-medal-blank' }, '?')),
      f.done ? drSvg('<svg viewBox="0 0 34 26" width="34" height="26"><path d="M3 14 L12 23 L31 3" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>', 'dr-tick') : null,
      locked ? drSvg('<svg viewBox="0 0 24 40" width="24" height="40"><circle cx="12" cy="7" r="5" fill="none" stroke="#f4f0ea" stroke-width="2.5"/><path d="M12 12 C21 12 22 22 12 38 C2 22 3 12 12 12Z" fill="#f4f0ea"/><circle cx="12" cy="21" r="3" fill="#2a1010"/><path d="M12 22 V29" stroke="#2a1010" stroke-width="2.4"/></svg>', 'dr-pin') : null);
    parts.push(ghPos(medal, mx - 64, my - 64, 128, 128));
  }
  return el('div', { class: 'dr-floor', 'data-floor': String(n) }, ...parts);
}
// The medallion's frame: a dark disc in a bronze ring set with small thorns, and four white cloud-like claws sitting
// on the ring at the diagonals.
let drMedalCache = null;
function drMedalFrame() {
  if (drMedalCache) return drMedalCache;
  let claws = '', thorns = '';
  const at = (a, r, w) => { const c = Math.cos(a), s = Math.sin(a); return (64 + c * r - s * w).toFixed(1) + ' ' + (64 + s * r + c * w).toFixed(1); };
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    if (i % 4 === 2) continue;
    const L = i % 4 === 0 ? 10 : 6;
    thorns += '<path d="M' + at(a, 55, -3.5) + ' L' + at(a, 57 + L, 0) + ' L' + at(a, 55, 3.5) + 'Z"/>';
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const lobe = (r, w, k) => { const [x, y] = at(a, r, w).split(' ').map(Number); return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + k + '"/>'; };
    claws += '<g>' + lobe(57, 0, 5.5) + lobe(61, -5, 4.2) + lobe(61, 5, 4.2) + lobe(53, -5.5, 3.8) + lobe(53, 5.5, 3.8) + lobe(65, 0, 3.6) + '</g>';
  }
  drMedalCache = '<svg viewBox="0 0 128 128" width="128" height="128"><g fill="#4a2e1e" stroke="#9a6a48" stroke-width="1">' + thorns + '</g>'
    + '<circle cx="64" cy="64" r="54" fill="#120a0a"/><circle cx="64" cy="64" r="54" fill="none" stroke="#8a5a3c" stroke-width="4"/>'
    + '<circle cx="64" cy="64" r="56" fill="none" stroke="#c8946a" stroke-width="1"/><circle cx="64" cy="64" r="50.5" fill="none" stroke="#3a2418" stroke-width="2"/>'
    + '<g fill="#fbf6ee" stroke="#d8ccc0" stroke-width=".8">' + claws + '</g></svg>';
  return drMedalCache;
}
function drItemName(id) {
  const row = gameScreenRow(PantheonCodex.looseIdOf(id)) || gameScreenRow(id);
  return (row && row.name) || PantheonLabels.name(id);
}
function drOwned(id) {
  const plain = PantheonCodex.looseIdOf(id);
  let n = 0;
  for (const list of [account.resources, account.consumables, account.blueprints]) for (const r of list || []) if (r.type === plain || r.type === id) n += Number(r.count) || 0;
  for (const m of account.mods || []) if (m.type === plain) n += Number(m.count) || 1;
  return n;
}
// The tooltip, as the game's: a navy slate panel, an orange capitals title, a gold "Owned" line over an orange rule.
function drShowTip(tip) {
  const box = document.querySelector('.dr-stage .dr-tip');
  if (!box) return;
  const f = tip.floor, kids = [];
  if (tip.kind === 'reward') {
    const it = tip.item;
    kids.push(el('div', { class: 'dr-tip-title' }, it ? (it.count > 1 ? it.count + ' X ' : '') + drItemName(it.id).toUpperCase() : 'INFERNUM ' + f.floor + ' REWARD'));
    if (it) kids.push(el('div', { class: 'dr-tip-owned' }, '✓ ' + drOwned(it.id).toLocaleString(PantheonFormat.locale()) + ' Owned'));
    kids.push(el('p', {}, it ? 'This week\'s reward for clearing Infernum ' + f.floor + (f.done ? ' (claimed).' : '.') : 'The game picks this week\'s reward here; your account shows it once you have opened The Descendia this week.'));
  } else {
    kids.push(el('div', { class: 'dr-tip-title' }, 'INFERNUM ' + f.floor + (f.start ? ': ' + f.start.toUpperCase() : '')));
    kids.push(el('div', { class: 'dr-tip-owned' }, f.done ? '✓ Claimed this week' : 'Not claimed this week'));
    kids.push(el('p', {}, tip.what || 'Not in the live game info yet.'));
    kids.push(el('p', { class: 'dr-tip-dim' }, 'Pantheon\'s note: the game does not show this on the tower. [?] marks a name matched by meaning.'));
  }
  box.replaceChildren(...kids);
  const scene = document.querySelector('.dr-stage .dr-scene');
  const y = (drLayoutNow ? drLayoutNow.badgeY(f.floor) : 0) - (refractoryState.offset || 0);
  box.style.left = (tip.kind === 'reward' ? DR_MEDAL_X + 80 : DR_X + 80) + 'px';
  box.style.top = Math.max(20, Math.min(1080 - 260, y - 60)) + 'px';
  box.hidden = false;
  if (scene) scene.classList.toggle('dr-scene-tip', true);
}
function drHideTip() { const box = document.querySelector('.dr-stage .dr-tip'); if (box) box.hidden = true; }
// A starting point's card: open (the picture, the name, then the switch, DESCEND, the reset, Respawns) or locked
// (chains held by a red seal, and what unlocks it).
const DR_CARD_ART = [1, 7, 14, 21];
// (s59) The open cards captured so far besides The Precipice's (card-<floor>-open.jpg): Marie, cut 2026-12-09.
const DR_CARD_OPEN = [7];
function drCard(sp, chosen, t, L, redraw) {
  const s = refractoryState, ry = L.lineY(sp.floor), out = [];
  // (s58) The game's own card pictures (app/img/refractory/card-<floor>.jpg, cut 2026-12-08): The Precipice open, and
  // 7, 14 and 21 as the game shows them locked (the chains and the red seal are in the picture). Where the picture
  // already holds the name and the chains Pantheon does not draw them again. (s59) An open 7 uses the game's open card
  // (card-7-open.jpg); an open 14 or 21 keeps the drawing until its open card is captured.
  const openPic = sp.open && DR_CARD_OPEN.includes(sp.floor);
  const art = sp.floor === 1 ? sp.open : openPic || (DR_CARD_ART.includes(sp.floor) && !sp.open);
  const card = el('div', { class: 'dr-card dr-card-' + sp.floor + (sp.open ? '' : ' dr-card-locked') + (chosen ? ' dr-card-chosen' : '') + (art ? ' dr-card-art' : '') },
    el('span', { class: 'dr-card-pic', 'aria-hidden': 'true', style: art ? 'background-image:url(' + pictureStamp('/img/refractory/card-' + sp.floor + (openPic ? '-open' : '') + '.jpg') + ')' : null }),
    drSvg('<svg viewBox="0 0 363 380" width="363" height="380"><path d="M22 4 H341 L359 22 V358 L341 376 H22 L4 358 V22Z" fill="none" stroke="#3e3430" stroke-width="7"/><path d="M22 4 H341 L359 22 V358 L341 376 H22 L4 358 V22Z" fill="none" stroke="#b8aca0" stroke-width="1.6"/><path d="M28 11 H335 L352 28 V352 L335 369 H28 L11 352 V28Z" fill="none" stroke="#7a6a5c" stroke-width="1.2"/>'
      + '<g fill="#4a3e36" stroke="#d8ccbe" stroke-width="1.4"><path d="M10 168 Q12 186 30 190 Q12 194 10 212 Q8 194 -10 190 Q8 186 10 168Z"/><path d="M353 168 Q355 186 373 190 Q355 194 353 212 Q351 194 333 190 Q351 186 353 168Z"/></g></svg>', 'dr-card-frame'),
    el('span', { class: 'dr-card-name' }, el('i', {}), sp.name.toUpperCase(), el('i', {})),
    sp.open || art ? null : drSvg('<svg viewBox="0 0 363 380" width="363" height="380"><g stroke="#140a06" stroke-width="18" stroke-linecap="round"><path d="M20 20 L343 360"/><path d="M343 20 L20 360"/></g><g stroke="#9a8a78" stroke-width="7" stroke-dasharray="14 6" stroke-linecap="round"><path d="M20 20 L343 360"/><path d="M343 20 L20 360"/></g><g stroke="#3a2a20" stroke-width="2" stroke-dasharray="14 6" stroke-dashoffset="7"><path d="M20 20 L343 360"/><path d="M343 20 L20 360"/></g>'
      + '<circle cx="181" cy="190" r="44" fill="#c01818" stroke="#3a0a0a" stroke-width="6"/><circle cx="181" cy="190" r="30" fill="none" stroke="#7a0808" stroke-width="3"/><path d="M181 160 L196 190 L181 222 L166 190Z" fill="#2a0606"/></svg>', 'dr-chains'));
  out.push(ghPos(card, DR_CARD_X, ry - 190, 363, 380));
  if (!sp.open) {
    out.push(ghPos(el('p', { class: 'dr-unlock' }, 'Reach INFERNUM ' + sp.floor + ' to unlock this starting point'), DR_CARD_X - 40, ry + 225, 443));
    return out;
  }
  const sw = (label, on, val) => el('button', { class: 'dr-switch-half' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), onclick: () => { s.steel = val; s.tip = null; redraw(); } }, label);
  out.push(ghPos(el('div', { class: 'dr-switch', role: 'group', 'aria-label': 'Normal or Steel Path' }, sw('NORMAL', !s.steel, false), sw('STEEL PATH', s.steel, true)), DR_CARD_X - 100, ry + 245, 563, 44),
    ghPos(drSvg(drEndStar(), 'dr-end-sw'), DR_CARD_X - 128, ry + 243, 48, 48), ghPos(drSvg(drEndStar(), 'dr-end-sw'), DR_CARD_X + 443, ry + 243, 48, 48),
    ghPos(el('button', { class: 'dr-descend', type: 'button', 'aria-description': 'Pantheon does not play: DESCEND is the game\'s.', 'aria-disabled': 'true' },
      drSvg(drJetSvg(), 'dr-jet dr-jet-l'), drSvg(drJetSvg(), 'dr-jet dr-jet-r'), drSvg(drEndStar(), 'dr-end dr-end-l'), drSvg(drEndStar(), 'dr-end dr-end-r'), 'DESCEND'), DR_CARD_X - 20, ry + 315, 403, 60),
    ghPos(el('div', { class: 'dr-reset', 'aria-description': (s.steel ? 'Steel Path' : 'Normal') + ': enemies ' + t.levels + '. ' + (t.claimed ? 'Claimed this week up to Infernum ' + t.claimed + '.' : 'Nothing claimed this week.')
      + (t.boons.length ? ' Boons picked: ' + t.boons.map(b => b.replace(/([a-z0-9])([A-Z])/g, '$1 $2')).join(', ') + '.' : '') }, 'REWARDS RESET IN: ', el('span', { class: 'dr-clock', 'aria-hidden': 'true' }), t.to ? drLeft(t.to - Date.now()) : '—'), DR_CARD_X - 40, ry + 400, 443),
    ghPos(el('div', { class: 'dr-respawn' }, el('span', { class: 'dr-respawn-ico', 'aria-hidden': 'true' }), 'Respawns'), DR_CARD_X - 40, ry + 444, 443));
  return out;
}
// A flame jet blowing out sideways from DESCEND's end (drawn pointing left; the right one is mirrored in CSS).
function drJetSvg() {
  return '<svg viewBox="0 0 120 60" width="120" height="60"><defs><radialGradient id="drj" cx=".82" cy=".5" r=".8"><stop offset="0" stop-color="#fffbe0"/><stop offset=".25" stop-color="#ffd860"/><stop offset=".55" stop-color="#ff8a18"/><stop offset="1" stop-color="#c02a04" stop-opacity="0"/></radialGradient></defs>'
    + '<path class="dr-jet-a" d="M118 30 C104 8 80 2 52 10 C62 16 50 18 20 14 C40 24 30 26 4 30 C30 34 40 36 18 46 C48 42 62 44 52 50 C80 58 104 52 118 30Z" fill="url(#drj)"/>'
    + '<path class="dr-jet-b" d="M118 30 C102 18 82 16 64 22 C72 26 58 28 44 30 C58 32 72 34 64 38 C82 44 102 42 118 30Z" fill="#fff6c8" opacity=".85"/></svg>';
}
// The star-and-barb ornament at each end of DESCEND and of the switch.
function drEndStar() {
  return '<svg viewBox="0 0 48 48" width="48" height="48"><path d="M24 4 Q26 22 44 24 Q26 26 24 44 Q22 26 4 24 Q22 22 24 4Z" fill="#c8b8a4" stroke="#3a2a20" stroke-width="1"/><circle cx="24" cy="24" r="3" fill="#3a2a20"/></svg>';
}
// The loadout column (top left): the active loadout's Warframe, weapons and companion in small framed squares.
function drLoadout() {
  const p = (account.presets || []).find(x => x.active) || null;
  const byId = new Map((account.arsenal || []).map(a => [String(a.id || '').toLowerCase(), a]));
  const ids = p ? [p.items.frame, p.items.primary, p.items.secondary, p.items.melee, p.more && p.more.items.companion, p.items.archgun].filter(Boolean) : [];
  const col = el('div', { class: 'dr-loadout', 'aria-label': p ? 'Your loadout: ' + (p.name || 'active') : 'No active loadout read' });
  for (const id of ids) { const a = byId.get(String(id).toLowerCase()); if (a) col.append(el('span', { class: 'dr-slot' }, gameScreenPic(a.picture || a.type, 'm', a.name || ''))); }
  return ghPos(col, 40, 98, 62);
}

// ---------- The Perita Rebellion ----------
// Measured in the game (2026-12): three framed Recall cards (middles at x 514, 960, 1409; y 176-556), each named on a
// dark band under it; the FOCUS SCHOOL bar below (x 491-1476, y 775-890) with the five Tauron Strike glyphs; the
// Steel Path diamond on the right (x 1800, y 564); THE GUILTY and EXIT bottom right. Gold-rimmed discs float on
// blue water behind.

// ---------- (s59) Mission Records: every Recall run, from the mission records ----------
// Pantheon's own page, not a game screen, opened from the Perita Rebellion. At the top, each Recall's totals; then a
// filter (one Recall or all), a "group by" bar (squad sizes always kept apart) and five tabs: BESTS (personal records),
// RUNS (every run, sortable, records marked), OBJECTIVES (per objective kind), PRIMES (Commandeered Primes and the
// finale's) and LOADOUTS (per saved loadout or Warframe). Tables: PantheonRefractory (engine/refractory.js).
const DR_REC_TABS = [['bests', 'BESTS'], ['runs', 'RUNS'], ['objectives', 'OBJECTIVES'], ['primes', 'PRIMES'], ['loadouts', 'LOADOUTS']];
const DR_REC_SORTS = [['newest', 'Newest'], ['fastest', 'Fastest'], ['objectives', 'Most objectives'], ['primes', 'Most Commandeered Primes']];
function drMmss(n) { return n == null ? '—' : Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); }
function drRecords(stage, redraw) {
  const R = PantheonRefractory, P = PantheonPlay, all = typeof accountMissions !== 'undefined' ? accountMissions || [] : [];
  const s = refractoryState, only = s.recordsOf || null, tab = s.recordsTab || 'bests', by = s.recordsBy || 'recall';
  const opts = {
    presetOf: m => { try { return typeof accountPresets === 'function' ? P.presetOf(m, accountPresets()) : null; } catch (e) { return null; } },
    nameOf: (id, slot) => { try { return typeof itemNameById === 'function' ? itemNameById(id, slot) : null; } catch (e) { return null; } } };
  const runs = R.recallRuns(all, only, opts), totals = R.recalls(all);
  const num = n => n == null ? '' : Number(n).toLocaleString(PantheonFormat.locale());
  const date = r => new Date(r.at).toLocaleDateString(PantheonFormat.locale());
  stage.append(el('div', { class: 'dr-perita-bg dr-records-bg', 'aria-hidden': 'true' }));
  const chip = (on, label, go) => el('button', { class: 'dr-rec-chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), onclick: () => { go(); redraw(); } }, label);
  const head = el('div', { class: 'dr-rec-head' },
    el('h2', {}, 'MISSION RECORDS'),
    el('p', {}, 'Every Recall run in your recorded missions. Objectives, Primes, the finale and the Focus school come from the game’s log, read since Pantheon 0.1.32; earlier runs count toward totals, times and loadouts only.'),
    el('div', { class: 'dr-rec-sums' }, ...totals.map(t => el('div', { class: 'dr-rec-sum' },
      el('b', {}, 'RECALL: ' + t.id.toUpperCase()),
      el('span', {}, t.runs ? t.runs + PantheonFormat.word(t.runs, ' run', ' runs') + ', ' + t.done + ' completed' + (t.steelPath ? ', ' + t.steelPath + ' on the Steel Path' : '') : 'Not run yet'),
      t.last ? el('span', { class: 'dim' }, 'Last: ' + new Date(t.last).toLocaleString(PantheonFormat.locale())) : null))),
    el('div', { class: 'dr-rec-tabs', role: 'tablist', 'aria-label': 'Records' }, ...DR_REC_TABS.map(([id, label]) => el('button', { class: 'dr-rec-tab' + (tab === id ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(tab === id), onclick: () => { s.recordsTab = id; redraw(); } }, label))),
    el('div', { class: 'dr-rec-bar' },
      el('span', { class: 'dr-rec-label' }, 'RECALL'), chip(!only, 'ALL', () => { s.recordsOf = null; }), ...R.RECALLS.map(r => chip(only === r.id, r.id.toUpperCase(), () => { s.recordsOf = r.id; })),
      tab === 'loadouts' ? el('span', { class: 'dr-rec-label' }, 'BY') : el('span', { class: 'dr-rec-label' }, 'GROUP BY'),
      ...(tab === 'loadouts'
        ? [chip(by !== 'frame', 'SAVED LOADOUT', () => { s.recordsBy = 'loadout'; }), chip(by === 'frame', 'WARFRAME', () => { s.recordsBy = 'frame'; })]
        : ['squad', 'recall', 'mode', 'focus', 'loadout', 'frame'].map(g => chip(by === g, R.GROUPS[g].toUpperCase(), () => { s.recordsBy = g; }))),
      tab === 'loadouts' ? null : el('span', { class: 'dr-rec-label dim' }, '(squad sizes always apart)'),
      tab === 'runs' ? el('span', { class: 'dr-rec-label' }, 'SORT') : null,
      ...(tab === 'runs' ? DR_REC_SORTS.map(([id, label]) => chip((s.recordsSort || 'newest') === id, label.toUpperCase(), () => { s.recordsSort = id; })) : [])));
  const empty = text => el('p', { class: 'dr-rec-line dim' }, text);
  const groups = R.groupRuns(runs, tab === 'loadouts' ? 'squad' : by);
  const section = (g, ...body) => el('section', { class: 'dr-rec-group' }, el('h3', {}, g.label + ' — ' + g.runs.length + PantheonFormat.word(g.runs.length, ' run', ' runs')), ...body);
  const table = (cols, rows) => el('table', { class: 'dr-rec-table' }, el('thead', {}, el('tr', {}, ...cols.map(c => el('th', {}, c)))),
    el('tbody', {}, ...rows.map(r => el('tr', {}, ...r.map(c => el('td', {}, c == null ? '—' : String(c)))))));
  const where = r => 'Recall: ' + r.id + ', ' + date(r) + (r.steelPath ? ', Steel Path' : '');
  let body;
  if (!runs.length) body = [empty(only ? 'No runs of Recall: ' + only + ' recorded yet.' : 'No Recall runs recorded yet.')];
  else if (tab === 'bests') {
    body = groups.map(g => {
      const b = R.recallBests(g.runs);
      const row = (label, r, value) => el('div', { class: 'dr-rec-best' }, el('span', {}, label), el('b', {}, r ? value(r) : '—'), el('span', { class: 'dim' }, r ? where(r) : 'nothing recorded yet'));
      const kinds = Object.keys(b.objectives).sort((a, c) => a.localeCompare(c));
      return section(g,
        row('Fastest completed run', b.fastest, r => drMmss(r.seconds)),
        row('Most objectives done', b.mostObjectives, r => r.objectivesDone + ' of ' + r.objectivesTotal),
        row('Fastest finale', b.fastestFinale, r => drMmss(r.finaleSeconds)),
        row('Most Commandeered Primes', b.mostCommandeered, r => String(r.commandeered)),
        kinds.length ? el('div', { class: 'dr-rec-sub' }, 'FASTEST OBJECTIVES') : null,
        kinds.length ? table(['Objective', 'Best', 'Set in'], kinds.map(k => [k.replace(/([a-z])([A-Z])/g, '$1 $2'), drMmss(b.objectives[k].seconds), where(b.objectives[k].run)])) : null);
    });
  } else if (tab === 'runs') {
    body = groups.map(g => {
      // Records are marked only where there is something to beat (two runs or more in the group); the objective bests
      // a run holds share one mark.
      const b = R.recallBests(g.runs), marks = r => {
        if (g.runs.length < 2) return [];
        const kinds = Object.keys(b.objectives).filter(k => b.objectives[k].run === r).map(k => k.replace(/([a-z])([A-Z])/g, '$1 $2'));
        return [b.fastest === r && 'fastest', b.mostObjectives === r && 'most objectives', b.fastestFinale === r && 'fastest finale', b.mostCommandeered === r && 'most Primes',
          kinds.length && 'fastest ' + kinds.join(', ')].filter(Boolean);
      };
      return section(g, ...R.sortRuns(g.runs, s.recordsSort || 'newest').map(r => drRecordRun(r, marks(r), num)));
    });
  } else if (tab === 'objectives') {
    body = groups.map(g => { const st = R.objectiveStats(g.runs);
      return section(g, st.length ? table(['Objective', 'Seen', 'Done', 'Average', 'Best', 'Primes sent in'], st.map(x => [x.name, x.seen, x.done, drMmss(x.avg), drMmss(x.best), x.primes])) : empty('No run here has its objectives recorded.')); });
  } else if (tab === 'primes') {
    body = groups.map(g => { const st = R.primeStats(g.runs), told = g.runs.filter(r => r.tau);
      return section(g, told.length ? el('p', { class: 'dr-rec-line' }, 'Commandeered Primes per run: ' + (Math.round(told.reduce((n, r) => n + r.commandeered, 0) / told.length * 10) / 10) + ' on average, ' + Math.max(...told.map(r => r.commandeered)) + ' at most.') : null,
        st.length ? table(['Prime', 'Commandeered', 'During', 'Finale rounds', 'Average round'], st.map(x => [x.name, x.commandeered, Object.entries(x.during).map(([k, n]) => k + (n > 1 ? ' ×' + n : '')).join(', ') || null, x.finaleRounds, drMmss(x.roundAvg)]))
          : empty('No run here has its Primes recorded.')); });
  } else {
    const st = R.loadoutStats(runs, by === 'frame' ? 'frame' : 'loadout');
    body = [table([by === 'frame' ? 'Warframe' : 'Loadout', 'Squad', 'Runs', 'Completed', 'Best', 'Average', 'Objectives (avg)', 'Focus'],
      st.map(x => [x.label, x.squad <= 1 ? 'Solo' : x.squad, x.runs, x.done, drMmss(x.best), drMmss(x.avg), x.avgObjectives, Object.entries(x.focus).map(([k, n]) => k + (n > 1 ? ' ×' + n : '')).join(', ') || null]))];
  }
  const list = el('div', { class: 'dr-rec-list', role: 'tabpanel' }, ...body);
  stage.append(ghPos(el('section', { class: 'dr-rec-page', 'aria-label': 'Mission records' }, head, list), 160, 100, 1600, 860));
}
// One run on the RUNS tab: its facts, loadout, Focus school, the records it holds, and what the log described.
function drRecordRun(r, marks, num) {
  const P = PantheonPlay, t = r.tau, steps = t ? P.tauSteps(t) : [], f = t && t.finale, rounds = f && f.rounds ? f.rounds : [];
  const facts = [r.steelPath ? 'Steel Path' : 'Normal', r.outcome ? r.outcome.charAt(0).toUpperCase() + r.outcome.slice(1) : null,
    r.seconds != null ? 'in mission ' + drMmss(r.seconds) : null, r.squad > 1 ? 'squad of ' + r.squad : 'solo',
    r.credits != null ? num(r.credits) + ' credits' : null, r.standing ? num(r.standing) + ' standing' : null].filter(Boolean);
  const lo = r.loadout;
  const body = t ? [
    el('div', { class: 'dr-rec-line' }, P.tauText(t, true)),
    el('ol', { class: 'dr-rec-steps' }, ...steps.map((x, i) => el('li', { class: x.done ? '' : 'open' },
      el('span', {}, (i + 1) + '.'), el('span', {}, x.name), el('span', { class: 'dr-rec-primes' }, x.primes.join(', ')), el('span', {}, x.done ? drMmss(x.seconds) : 'not done')))),
    t.timerStartAt && t.timerEndAt ? el('div', { class: 'dr-rec-line dim' }, 'War timer: ' + drMmss(Math.round((t.timerEndAt - t.timerStartAt) / 1000)) + (r.commandeered ? '; Commandeered Primes: ' + r.commandeered : '')) : null,
    rounds.length ? el('div', { class: 'dr-rec-finale' }, el('b', {}, 'FINALE' + (f.completeAt ? ', WON' : '') + (r.finaleSeconds != null ? ' IN ' + drMmss(r.finaleSeconds) : '')),
      ...rounds.map(x => el('span', {}, x.name.charAt(0) + x.name.slice(1).toLowerCase() + ': ' + ((x.bosses || []).map(P.tauPrime).join(', ') || '?') +
        (x.startedAt != null && x.endedAt != null ? ' (' + drMmss(Math.round((x.endedAt - x.startedAt) / 1000)) + ')' : '')))) : null
  ] : [el('div', { class: 'dr-rec-line dim' }, 'No step-by-step record: this run was read before the game’s log described Recalls.')];
  return el('article', { class: 'dr-rec-run' },
    el('header', {}, el('b', {}, 'RECALL: ' + r.id.toUpperCase()), el('span', {}, new Date(r.at).toLocaleString(PantheonFormat.locale())), el('span', { class: 'dr-rec-facts' }, facts.join(' · ')),
      ...marks.map(m => el('span', { class: 'dr-rec-mark' }, '★ ' + m))),
    lo ? el('div', { class: 'dr-rec-line dr-rec-lo' }, (lo.preset ? lo.preset + ': ' : '') + lo.gear.join(', ') + (r.focus ? ' · Focus: ' + r.focus : '')) : (r.focus ? el('div', { class: 'dr-rec-line dr-rec-lo' }, 'Focus: ' + r.focus) : null),
    ...body);
}

function drPerita(stage, redraw) {
  const R = PantheonRefractory, runs = R.recalls(typeof accountMissions !== 'undefined' ? accountMissions || [] : []);
  const steel = refractoryState.steel;
  stage.append(el('div', { class: 'dr-perita-bg', 'aria-hidden': 'true' }), drDiscs(), drGlyphs());
  const LOOK = { Hunhullus: 'dr-recall-a', Dactolyst: 'dr-recall-b', Vanguard: 'dr-recall-c' };
  runs.forEach((r, i) => {
    const when = r.last ? new Date(r.last).toLocaleDateString(PantheonFormat.locale()) : null;
    const mine = r.runs ? 'You ran it ' + r.runs + PantheonFormat.word(r.runs, ' time', ' times') + (r.steelPath ? ' (' + r.steelPath + ' on the Steel Path)' : '') + (when ? ', last on ' + when : '') + '.' : 'Not in your recorded missions yet.';
    stage.append(ghPos(el('div', { class: 'dr-recall ' + LOOK[r.id], tabindex: '0', 'aria-label': 'Recall: ' + r.id + '. ' + mine },
      el('span', { class: 'dr-recall-frame', 'aria-hidden': 'true' }, el('span', { class: 'dr-recall-pic' })),
      drSvg('<svg viewBox="0 0 330 110" width="330" height="110"><g fill="none" stroke="#d8b46a" stroke-width="1.6"><path d="M6 0 L40 34 M324 0 L290 34"/><path d="M40 34 H290 M40 92 H150 L165 104 L180 92 H290"/></g><path d="M165 98 l5 6 -5 6 -5 -6z" fill="#d8b46a"/></svg>', 'dr-recall-orn'),
      el('span', { class: 'dr-recall-name' }, el('span', {}, el('i', { class: 'dr-recall-up', 'aria-hidden': 'true' }), 'RECALL:'), el('span', {}, r.id.toUpperCase())),
      el('span', { class: 'dr-tip dr-recall-tip', role: 'tooltip' }, el('b', {}, 'RECALL: ' + r.id.toUpperCase()),
        steel ? el('span', { class: 'dr-tip-hot' }, '(THE STEEL PATH)') : null,
        el('span', {}, 'ANARCH ', el('span', { class: 'dr-tip-hot' }, steel ? '165-170' : '[?]')),
        el('span', { class: 'dr-tip-note' }, mine))),
      349 + i * 450, 176, 322, 480));
  });
  // The Focus schools' bar: each school's Tauron Strike and Initiative on hover.
  const bar = el('div', { class: 'dr-focus', role: 'list', 'aria-label': 'Focus Initiatives' });
  for (const x of R.INITIATIVES) {
    const glyph = pictureStamp('/img/focus/' + x.ability.toLowerCase().replace(/ /g, '-') + '.png');
    bar.append(el('span', { class: 'dr-focus-item', role: 'listitem', tabindex: '0', 'aria-label': x.school + ': ' + x.ability + '. Initiative: ' + x.bonus },
      // (s58, owner) the row shows each school's own symbol, as the game does; the Tauron Strike stays in the tooltip.
      // (s59, owner) the school's own bare symbol (app/img/core/focus-school-*.png), not its mod polarity.
      el('i', { class: 'dr-focus-ico', 'aria-hidden': 'true', style: '--dr-glyph:url("' + pictureStamp('/img/core/focus-school-' + x.school.toLowerCase() + '.png') + '")' }),
      el('span', { class: 'dr-tip dr-focus-tip', role: 'tooltip' }, el('b', {}, x.school.toUpperCase()), el('span', { class: 'dr-tip-sub' }, x.ability), el('span', {}, x.what),
        el('span', { class: 'dr-focus-init' }, el('i', { class: 'dr-focus-badge', 'aria-hidden': 'true', style: '--dr-glyph:url("' + glyph + '")' }),
          el('span', {}, el('b', {}, 'INITIATIVE'), ': complete orders and find pickups to boost your Warframe with ', el('span', { class: 'dr-tip-hot' }, x.bonus + '.'))))));
  }
  stage.append(ghPos(el('div', { class: 'dr-focus-head' }, 'FOCUS SCHOOL'), 660, 742, 600),
    ghPos(drSvg('<svg viewBox="0 0 1060 120" width="1060" height="120"><path d="M70 4 H990 L1030 60 L990 116 H70 L30 60 Z" fill="rgba(14,22,38,.88)" stroke="#d8b46a" stroke-width="2"/><g fill="none" stroke="#d8b46a" stroke-width="1.6"><path d="M0 60 H30 M1030 60 H1060"/></g><path d="M4 60 l8 -7 8 7 -8 7z M1040 60 l8 -7 8 7 -8 7z" fill="#d8b46a"/></svg>', 'dr-focus-frame'), 450, 774, 1060, 120),
    ghPos(bar, 560, 774, 800, 120),
    ghPos(el('button', { class: 'dr-steel' + (steel ? ' dr-on' : ''), type: 'button', 'aria-pressed': String(steel), 'aria-label': 'The Steel Path', 'aria-description': 'The Steel Path: enemies +100 levels, 250% health and shields, more resources and mods drop.', onclick: () => { refractoryState.steel = !refractoryState.steel; redraw(); } },
      el('span', { class: 'dr-steel-chev', 'aria-hidden': 'true' })), 1778, 512, 44, 106),
    ghPos(el('span', { class: 'dr-btn dr-btn-flat', 'aria-hidden': 'true' }, 'THE GUILTY ', el('i', { class: 'dr-box' })), 1540, 985, 196, 40),
    // (s59) Not the game's: Pantheon's own page of every Recall run (drRecords).
    ghPos(el('button', { class: 'dr-btn dr-records-btn', type: 'button', onclick: () => { refractoryState.view = 'records'; redraw(); } }, 'MISSION RECORDS'), 1260, 985, 250, 40),
    drLoadout());
}
// Gold-rimmed discs floating on the water, drifting slowly.
function drDiscs() {
  const box = el('div', { class: 'dr-coins', 'aria-hidden': 'true' });
  const DISCS = [[60, 40, 190], [300, 20, 120], [880, 0, 150], [1500, 30, 170], [1700, 120, 200], [40, 420, 170], [260, 270, 150], [1630, 470, 160], [1740, 690, 150], [120, 930, 220], [420, 960, 170], [1480, 900, 190], [960, 140, 130], [1880, 380, 120], [470, 600, 160]];
  DISCS.forEach(([x, y, w], i) => {
    const d = el('span', { class: 'dr-coin' + (i === 9 || i === 10 || i === 4 ? ' dr-coin-lit' : '') });
    d.style.cssText = 'left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + Math.round(w * .78) + 'px;animation-delay:' + (-i * 1.7).toFixed(1) + 's;animation-duration:' + (9 + i % 5 * 2) + 's';
    box.append(d);
  });
  return box;
}
// The cyan glyph flecks on the water, shimmering.
function drGlyphs() {
  const box = el('div', { class: 'dr-glyphs', 'aria-hidden': 'true' });
  let seed = 7; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 70; i++) {
    const g = el('span', { class: 'dr-glyph' });
    const left = rnd() < .6 ? 40 + rnd() * 700 : 900 + rnd() * 900;
    g.style.cssText = 'left:' + Math.round(left) + 'px;top:' + Math.round(300 + rnd() * 760) + 'px;width:' + Math.round(6 + rnd() * 22) + 'px;transform:rotate(' + Math.round(rnd() * 180) + 'deg);animation-delay:' + (-rnd() * 6).toFixed(2) + 's';
    box.append(g);
  }
  return box;
}

// The tooltip box lives on the stage, above the scene (drShowTip fills it).
function refractoryTipBox(stage) { const t = el('div', { class: 'dr-tip', role: 'tooltip', hidden: '' }); stage.append(t); return t; }
