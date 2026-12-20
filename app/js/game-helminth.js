// The game's HELMINTH screens as one screen in Kairos's Helminth tab (moved from Muninn 2026-12-18; s57, Plan 36; seen in the running
// game on 2026-12-05: pantheon-notes/design/helminth-in-game.md and shards-in-game.md, captures in helminth-compare/
// and shards-compare/). Two tabs as in the game: HELMINTH (INFUSE ABILITY, and FEED behind FEED HELMINTH) and ARCHON
// SHARDS.
//
// Laid out on a 1920 x 1080 stage scaled to the page (as the 1999 calendar is). The game's menus hang from the screen's
// edges, so each piece keeps its measured distance from the edge it hangs from: the title, tabs and left panel from
// the left, the shard counts, fusion buttons, stats and buttons from the right, the shard slots and Invigorations from
// the middle. Sizes are the game's pixels at 1080 high. The decorative pieces are drawn here (the tabs, the shard
// slots' nested hexagons, the Invigoration diamonds, the lines) or cut from the captures (app/img/helminth: the
// Metamorphosis emblem, the eye, the Invigorations emblem, the six colour emblems, the two fusion buttons).
// Pantheon feeds, infuses, fuses and removes nothing: the game's buttons that would are words here.
// Reads: the account (account), Pantheon's abilities table (wiki.abilities, PantheonAbilities), PantheonScreens,
// PantheonBlocks (shards), PantheonFrameStats and PantheonAbilities.buildStats (the stats panel), the catalogue.
'use strict';

const gameHelminthState = { tab: 'helminth', view: 'infuse', words: '', feedWords: '', feedFilter: null, frame: null, unlocks: false, infuseFilter: null, feedSort: 'count' };
const GH_IMG = '/img/helminth/';
const GH_SHARD_EMBLEM = { Crimson: 'crimson', Amber: 'amber', Azure: 'azure', Emerald: 'emerald', Topaz: 'topaz', Violet: 'violet' };
function ghImg(name, cls) { return el('img', { class: cls || '', src: pictureStamp(GH_IMG + name + '.png'), alt: '', decoding: 'async' }); }
function ghPos(node, x, y, w, h) {   // a piece placed on the stage (game pixels)
  node.style.left = x + 'px'; node.style.top = y + 'px';
  if (w != null) node.style.width = w + 'px';
  if (h != null) node.style.height = h + 'px';
  return node;
}
function ghSvg(markup, cls) { const s = el('span', { class: cls || '', 'aria-hidden': 'true' }); s.innerHTML = markup; return s; }

// The tab: a long hexagon with points left and right, an outline, an inner outline, and circuit lines running in from
// both ends (seen: the chosen tab red #ff3500, the other orange #fd8402, both on a dark fill).
function ghTabSvg(on) {
  const c = on ? '#ff3500' : '#9a5a1c', w = 284, h = 54;
  return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '">' +
    '<polygon points="2,27 24,2 260,2 282,27 260,52 24,52" fill="#101826" fill-opacity=".92" stroke="' + c + '" stroke-width="2"/>' +
    '<polygon points="16,27 32,10 252,10 268,27 252,44 32,44" fill="none" stroke="' + c + '" stroke-opacity=".55" stroke-width="1.2"/>' +
    '<path d="M34 20 H60 L68 27 H54 M34 34 H60 L68 27 M250 20 H224 L216 27 H230 M250 34 H224 L216 27" fill="none" stroke="' + c + '" stroke-opacity=".6" stroke-width="1.2"/></svg>';
}

// A shard slot: nested hexagons with points left and right (236 x 220): a thin orange outline, six thick red-orange
// bars along the sides with gaps at the corners, a thin inner outline, and a dark purple middle with a fine web.
// The middle takes a dark tint of the shard's colour (seen: purple behind violet shards, dark slate behind the amber
// one) and the bars turn orange behind an amber shard (seen once; the other colours were not seen).
// Checked again with plain Crimson, Azure, Emerald and Amber shards side by side (s57): every filled slot has the same
// red-orange bars, lit orange towards the top left; only the middle's tint follows the colour (deep red, navy,
// teal, olive). An empty slot is a navy hexagon with a thin outline and the web, and no bars.
const GH_SLOT_TINT = { Crimson: '#4c1420', Amber: '#3a3818', Azure: '#16304e', Emerald: '#14443a', Topaz: '#3a2418', Violet: '#3a2a6a' };
function ghSlotSvg(filled, colour) {
  if (!filled) return ghEmptySlotSvg();
  const W = 236, H = 220, cx = W / 2, cy = H / 2;
  const hex = s => [[-1, 0], [-0.5, -1], [0.5, -1], [1, 0], [0.5, 1], [-0.5, 1]].map(([x, y]) => [cx + x * (W / 2) * s, cy + y * (H / 2) * s]);
  const pts = a => a.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  const o = hex(1), a = hex(0.9), b = hex(0.76), inner = hex(0.68);
  const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  let bars = '';
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6;
    bars += '<polygon points="' + pts([lerp(a[i], a[j], 0.14), lerp(a[i], a[j], 0.86), lerp(b[i], b[j], 0.86), lerp(b[i], b[j], 0.14)]) + '" fill="url(#ghbar)"/>';
  }
  let web = '';
  for (const p of inner) web += '<line x1="' + cx + '" y1="' + cy + '" x2="' + p[0].toFixed(1) + '" y2="' + p[1].toFixed(1) + '"/>';
  web += '<polygon points="' + pts(hex(0.45)) + '" fill="none"/><polygon points="' + pts(hex(0.22)) + '" fill="none"/>';
  // a dot on each inner corner, where the web meets the frame and the spoke carries on outward (seen close up)
  // and the spoke itself through the frame's corner gap, from the inner corner to the outer one
  o.forEach((q, i) => { const p = inner[i]; bars += '<line x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '" stroke="#ff3a10" stroke-width="1.6"/>'; });
  for (const p of inner) web += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="3.5" fill="#ff3a10" stroke="none" fill-opacity="1"/>';
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">' +
    '<defs><radialGradient id="ghslot-' + String(colour).toLowerCase() + '" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="' + (GH_SLOT_TINT[colour] || '#3a2a6a') + '"/><stop offset="1" stop-color="#140c20"/></radialGradient>' +
    '<linearGradient id="ghbar" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8a10"/><stop offset=".45" stop-color="#ff4a10"/><stop offset="1" stop-color="#ff3010"/></linearGradient></defs>' +
    '<polygon points="' + pts(o) + '" fill="#120a10" fill-opacity=".55" stroke="#ff7a1a" stroke-width="2"/>' + bars +
    '<polygon points="' + pts(inner) + '" fill="url(#ghslot-' + String(colour).toLowerCase() + ')" stroke="#ff7a1a" stroke-width="2"/>' +
    '<g stroke="#ff5a2a" stroke-opacity=".35" stroke-width="1">' + web + '</g></svg>';
}

// An empty slot (seen on a Warframe with no shards, s57): a navy hexagon with a thin orange outline and the fine web.
function ghEmptySlotSvg() {
  const W = 236, H = 220, cx = W / 2, cy = H / 2;
  const hex = s => [[-1, 0], [-0.5, -1], [0.5, -1], [1, 0], [0.5, 1], [-0.5, 1]].map(([x, y]) => [cx + x * (W / 2) * s, cy + y * (H / 2) * s]);
  const pts = a => a.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  // (seen close up after taking a shard out, s57: a small inner hexagon; from its corners, lines with dots run out to
  // the outer corners; from the middle of its sides, short rays of fading dots)
  const o = hex(0.9), i = hex(0.36), f = n => n.toFixed(1);
  let web = '', dots = '';
  o.forEach((q, k) => {
    const p = i[k];
    web += '<line x1="' + f(p[0]) + '" y1="' + f(p[1]) + '" x2="' + f(q[0]) + '" y2="' + f(q[1]) + '"/>';
    for (const t of [0.35, 0.7]) dots += '<circle cx="' + f(p[0] + (q[0] - p[0]) * t) + '" cy="' + f(p[1] + (q[1] - p[1]) * t) + '" r="2.6"/>';
    const n = i[(k + 1) % 6], m = [(p[0] + n[0]) / 2, (p[1] + n[1]) / 2], ux = (m[0] - cx) / Math.hypot(m[0] - cx, m[1] - cy), uy = (m[1] - cy) / Math.hypot(m[0] - cx, m[1] - cy);
    for (const [d, r, op] of [[8, 2.2, 1], [22, 1.8, .8], [36, 1.4, .55], [50, 1.1, .3]]) dots += '<circle cx="' + f(m[0] + ux * d) + '" cy="' + f(m[1] + uy * d) + '" r="' + r + '" fill-opacity="' + op + '"/>';
  });
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">' +
    '<polygon points="' + pts(o) + '" fill="#13203a" fill-opacity=".9" stroke="#e07a14" stroke-width="2"/>' +
    '<polygon points="' + pts(i) + '" fill="none" stroke="#e07a14" stroke-opacity=".7" stroke-width="1.5"/>' +
    '<g stroke="#e07a14" stroke-opacity=".6" stroke-width="1.2">' + web + '</g><g fill="#ff7a1a">' + dots + '</g></svg>';
}

// An Invigoration frame: a diamond with a double orange outline, heavier at the bottom (140 x 140).
function ghDiamondSvg() {
  return '<svg viewBox="0 0 140 140" width="140" height="140"><polygon points="70,4 136,70 70,136 4,70" fill="#141c2a" fill-opacity=".75" stroke="#ff9a1a" stroke-width="3"/>' +
    '<polygon points="70,16 124,70 70,124 16,70" fill="none" stroke="#ff9a1a" stroke-opacity=".6" stroke-width="1.5"/>' +
    '<path d="M16 70 L70 124 L124 70" fill="none" stroke="#ffb02a" stroke-width="7" stroke-opacity=".85"/></svg>';
}

// A shard as the game draws it (seen side by side in its counts, s57): a plain one crisp, its cracks and facets sharp; a
// Tauforged one smooth and glowing, white-hot along its length with wisps at its edges and a soft bloom of its colour.
// Drawn as DE's shard picture with DE's Tauforged halo picture (its glow, gleams and sparkles) laid over it, as
// shardPicture in blocks.js does, but still: the game's screen does not pulse.
function ghShard(colour, tauforged, size, alt) {
  const B = PantheonBlocks, id = B.shardId(colour);
  const box = el('span', { class: 'gh-shard gh-shard-' + String(colour).toLowerCase() + (tauforged ? ' tau' : '') }, gameScreenPic(id, size, alt));
  if (tauforged && typeof PantheonPictures !== 'undefined') {
    const halo = el('img', { class: 'gh-halo', src: PantheonPictures.pictureUrl(B.shardHaloId(colour)), alt: '', decoding: 'async', draggable: 'false' });
    halo.addEventListener('error', () => halo.remove(), { once: true });
    box.append(halo);
  }
  return box;
}

// The stage is shrunk to the box by CSS zoom (exact), or, with the "Lighter" scaling setting (s59), by a transform,
// which the browser can scale without repainting the stage when something on it moves. The width goes through
// PantheonStageFit (engine/stage-fit.js), so a scrollbar that comes and goes with the box's height can't make it flicker.
function ghFit(box) {
  const room = !box ? 0 : typeof PantheonStageFit !== 'undefined' ? PantheonStageFit.room(box, box.clientWidth, null, () => { if (box.isConnected) ghFit(box); }) : box.clientWidth;
  const stage = box ? box.querySelector('.gh-stage') : null;
  if (!stage || room <= 0) return;
  // (2026-12-19, display audit) never smaller than the floor (PantheonStageFit.FLOOR): below it the box scrolls sideways
  const F = typeof PantheonStageFit !== 'undefined' && PantheonStageFit.zoom ? PantheonStageFit.zoom(room, 1920, PantheonStageFit.FLOOR.stage) : { zoom: Math.min(1, room / 1920), scroll: false };
  const z = F.zoom, light = document.documentElement.dataset.stageScale === 'transform';
  stage.style.setProperty('--gh-zoom', light ? '1' : String(z));
  stage.style.transformOrigin = light ? '0 0' : '';
  stage.style.transform = light && z < 1 ? 'scale(' + z + ')' : '';
  // (a transformed stage keeps its 1920 px box: the negative margin gives the scrolling box the scaled width)
  stage.style.marginRight = light && z < 1 ? Math.round(-1920 * (1 - z)) + 'px' : '';
  box.classList.toggle('stage-scroll', F.scroll);
  box.style.height = Math.round(1080 * z) + (F.scroll ? Math.max(0, box.offsetHeight - box.clientHeight) : 0) + 'px';
}
// (2026-12-19, display audit) A tile's name, a size smaller when it is long: at the tile's 22 px "Energized Munitions"
// was cut to "Energized Munitio…" (the tile holds about 15 letters at 22 px, 19 at 18, 21 at 18 set closer).
function ghTileName(name) {
  const n = String(name || '').length;
  return el('span', { class: 'gh-tile-name' + (n > 18 ? ' gh-tile-name-xl' : n > 15 ? ' gh-tile-name-l' : '') }, name);
}
function ghRefit() { for (const box of document.querySelectorAll('.gh-fit')) ghFit(box); }
// (bug hunt 4) A stage taken off the page (each redraw makes a new one) is no longer watched: the watcher let go of
// none, and Kairos's screens are drawn again whenever their data is read.
const ghFitSeen = new WeakSet();
const ghFitWatch = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(entries => {
  for (const e of entries) { const box = e.target; if (box.isConnected) { ghFitSeen.add(box); ghFit(box); } else if (ghFitSeen.has(box)) ghFitWatch.unobserve(box); }
}) : null;

function helminthScreen(redraw) {
  if (!account) return el('p', { class: 'dim' }, 'The Helminth shows once your account is loaded.');
  const s = gameHelminthState, shards = s.tab === 'shards';
  const page = shards ? 'ARCHON SHARDS' : s.view === 'feed' ? 'FEED' : 'INFUSE ABILITY';
  const stage = el('div', { class: 'gh-stage gh-' + (shards ? 'shards' : s.view) + ' no-names' });
  // The header: the two small boxes, HELMINTH/<page> in tall spaced capitals, the rule under it, the currencies.
  stage.append(
    ghPos(el('span', { class: 'gh-box' }), 95, 47, 42, 42), ghPos(el('span', { class: 'gh-box gh-plus' }, '+'), 145, 47, 42, 42),
    ghPos(el('div', { class: 'gh-title' }, el('span', { class: 'gh-title-a' }, 'HELMINTH/'), el('span', { class: 'gh-title-b' }, page)), 192, 40),
    ghPos(el('span', { class: 'gh-rule' }), 0, 100, 910, 2),
    ghPos(el('div', { class: 'gh-money' }, el('span', {}, '¤ ' + Number(account.summary.credits || 0).toLocaleString(PantheonFormat.locale())), el('span', {}, '◈ ' + Number(account.summary.platinum || 0).toLocaleString(PantheonFormat.locale()))), 1495, 47, 325, 42));
  for (const [k, label, x] of [['helminth', 'HELMINTH', 98], ['shards', 'ARCHON SHARDS', 398]]) {
    const on = s.tab === k;
    stage.append(ghPos(el('button', { class: 'gh-tab' + (on ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(on), onclick: () => { s.tab = k; s.view = 'infuse'; redraw(); } },
      ghSvg(ghTabSvg(on), 'gh-tab-bg'), el('span', {}, label)), x, 128, 284, 54));
  }
  ghHeadRedraw = redraw;
  if (!shards) ghFeedTable(redraw);   // (the unlocks list reads the same table)
  if (shards) ghShards(stage, redraw); else if (s.view === 'feed') ghFeed(stage, redraw); else ghInfuse(stage, redraw);
  const fit = el('div', { class: 'gh-fit' }, stage);
  if (ghFitWatch) ghFitWatch.observe(fit); else requestAnimationFrame(() => ghFit(fit));
  return !shards && s.view === 'feed' ? el('div', {}, fit, ghFeedPlanner(redraw)) : fit;
}

// What each resource feeds (the WARFRAME Wiki's Helminth page: tools/data/update_helminth_feed.py writes
// app/data/wiki/helminth-feed.json): { table, byKey: Map feedKey(name) -> { secretion, amount, double } }.
let gameHelminthFeed = null;   // undefined while reading, false when it could not be read
function ghFeedTable(redraw) {
  if (gameHelminthFeed === null) {
    gameHelminthFeed = undefined;
    fetch('/data/wiki/helminth-feed.json').then(r => (r.ok ? r.json() : null)).then(d => {
      if (!d || !d.secretions) { gameHelminthFeed = false; return; }
      const byKey = new Map();
      for (const [secretion, list] of Object.entries(d.secretions)) for (const r of list || []) byKey.set(PantheonScreens.feedKey(r.name), { secretion, amount: r.amount, double: !!r.double });
      for (const r of d.sentient || []) byKey.set(PantheonScreens.feedKey(r.name), { secretion: 'Sentient Appetite', amount: r.amount, sentient: true });
      gameHelminthFeed = { table: d, byKey }; redraw();
    }).catch(() => { gameHelminthFeed = false; });
  }
  return gameHelminthFeed || null;
}
// The account's resources by feedKey(name): Map key -> { count, type, name }.
function ghOwned() {
  const out = new Map();
  for (const r of (account && account.resources) || []) {
    const name = (gameScreenRow(r.type) || {}).name || r.name || '';
    if (name && r.count > 0) { const k = PantheonScreens.feedKey(name), had = out.get(k); out.set(k, { count: (had ? had.count : 0) + r.count, type: r.type, name }); }
  }
  return out;
}
// The game's arrows, as Pantheon shows the appetite it deduces (s57: marks made by hand were taken out).
const GH_APPETITE_LOOK = { liked: ['▲', 'Green arrow: the Helminth wants it (up to 30% a feed)'], neutral: ['–', 'No arrow: neutral (15% a feed)'],
  disliked: ['▼', 'Red arrow: it is tired of it (down to 3% a feed)'] };
// Marks made by hand before they were taken out: dropped from this browser.
try { localStorage.removeItem('pantheon.helminthAppetite'); } catch (e) { /* none kept */ }
// What Pantheon deduces from the helper's feeding log (PantheonHelminthFeed: which resources were fed, checked against
// the foundry builds started, vendor purchases, shards taken out, infusions and invigorations in the same import), with
// the vendors' resource prices read once (app/data/wiki/vendors.json).
let ghVendorWares = null;   // [{ cost, currency, ids }] once read; undefined while reading; false when it could not be
let ghWaresRedraw = null;
function ghWares(redraw) {
  if (redraw) ghWaresRedraw = redraw;
  if (ghVendorWares === null) {
    ghVendorWares = undefined;
    fetch('/data/wiki/vendors.json').then(r => (r.ok ? r.json() : null)).then(d => {
      ghVendorWares = ((d && d.data && d.data.wares) || []).filter(w => w && Number(w.c) > 0 && w.u && Array.isArray(w.ids) && !/standing|platinum|credits|ducats/i.test(w.u))
        .map(w => ({ cost: Number(w.c), currency: String(w.u), ids: w.ids }));
      if (ghWaresRedraw) ghWaresRedraw();
    }).catch(() => { ghVendorWares = false; });
  }
  return ghVendorWares || [];
}
let ghFoundCache = null;
function ghFound() {
  const f = gameHelminthFeed, log = typeof accountFeedingLog !== 'undefined' ? accountFeedingLog : [];
  if (!f || typeof PantheonHelminthFeed === 'undefined') return null;
  const wares = ghWares(null), sig = log.length + '|' + (log.length ? log[log.length - 1].at : 0) + '|' + wares.length;
  if (ghFoundCache && ghFoundCache.sig === sig) return ghFoundCache.found;
  const recipes = new Map();
  const list = typeof gameFiles !== 'undefined' && gameFiles && gameFiles.ExportRecipes ? gameFiles.ExportRecipes.ExportRecipes || [] : [];
  for (const r of list) if (r && r.uniqueName) recipes.set(r.uniqueName, r.ingredients || []);
  const found = PantheonHelminthFeed.detect(log, { table: f.table, nameOf: t => (gameScreenRow(t) || {}).name || String(t).split('/').pop(), recipes, wares });
  ghFoundCache = { sig, found };
  return found;
}
// The appetite the planner uses: what Pantheon deduces from the feeding log (a resource not in it is wanted).
function ghAppetite() {
  const found = ghFound();
  return found ? PantheonHelminthFeed.appetite(found, Date.now()) : new Map();
}
// "in 13 h" / "in 40 min" until a time (a step up of the appetite).
function ghWhen(t) { const ms = Math.max(0, t - Date.now()), h = Math.floor(ms / 3600000); return h >= 1 ? 'in ' + h + ' h' : 'in ' + Math.max(1, Math.round(ms / 60000)) + ' min'; }
function ghPlan() {
  const f = gameHelminthFeed;
  if (!f) return null;
  const owned = ghOwned(), counts = new Map([...owned].map(([k, v]) => [k, v.count]));
  return PantheonScreens.feedPlan(f.table, counts, (account.summary.helminth || {}).secretions, ghAppetite());
}

// The secretion's own words, as the game's FEED screen shows them (read in the game, s57; helminth-feed.json's texts).
function ghRingText(x) {
  const t = gameHelminthFeed && gameHelminthFeed.table && gameHelminthFeed.table.texts, k = t ? Object.keys(t).find(n => String(x.name || '').toLowerCase().includes(n.toLowerCase())) : null;
  return k ? String.fromCharCode(10) + t[k] : '';
}
function ghRingPlan(plan, x) {
  const p = (plan || []).find(q => PantheonScreens.feedKey(x.name).includes(PantheonScreens.feedKey(q.secretion)));
  if (!p) return '';
  return p.pick ? '\nFeed ' + p.pick.name + ' x ' + p.feeds + ' (' + Number(p.pick.amount * p.feeds).toLocaleString(PantheonFormat.locale()) + ')' : p.room > 0 ? '\nNearly full: a feed could pass 100%.' : '';
}
// The feed planner under the game's FEED screen (Pantheon's own, not the game's): for each secretion, the resource
// to feed and how many times, so that no feed can pass 100% (the excess is lost and the Helminth still tires of it).
// (Wave G [58]) The guard on a feed: a warning when it eats into what your goals set aside or your keep list names.
function ghGuard(pick, use, owned) {
  if (typeof guardContext !== 'function' || !pick) return null;
  const ctx = guardContext(() => { if (typeof current !== 'undefined' && typeof show === 'function') show(current); }), own = owned.get(PantheonScreens.feedKey(pick.name));
  const r = own ? ctx.reserved.get(PantheonGoals.plainId(own.type)) : null;
  return guardNote(PantheonGuard.useUpCheck({ what: 'feed', name: pick.name, use, held: pick.owned, reserved: r ? r.reserved : 0, goals: r ? r.goals : [], keep: ctx.keep }));
}
function ghFeedPlanner(redraw) {
  const f = ghFeedTable(redraw);
  const box = el('div', { class: 'gh-planner no-names' }, el('h3', {}, 'Feed planner'));
  if (f === null) { box.append(el('p', { class: 'dim' }, gameHelminthFeed === false ? 'The feed table (app/data/wiki/helminth-feed.json) could not be read.' : 'Reading the feed table...')); return box; }
  const ap = f.table.appetite || {}, plan = ghPlan(), owned = ghOwned(), n = v => Number(v).toLocaleString(PantheonFormat.locale());
  box.append(el('p', { class: 'dim' }, 'One feed takes a set amount of a resource and gives ' + (ap.disliked || 3) + '-' + (ap.liked || 30) + '% of its secretion, by how much the Helminth wants it right now: up to ' + (ap.liked || 30) +
    '% with a green arrow in the game, ' + (ap.neutral || 15) + '% with none, down to ' + (ap.disliked || 3) + '% with a red one (Ganglion, Pustulite and Lucent Teroglobe give twice that). Anything past ' + (ap.cap || 100) +
    '% is lost. Your account file does not say what the Helminth wants, so Pantheon works it out: every resource starts wanted, and when an import shows a secretion rose while a resource that feeds it fell by whole feeds ' +
    '(after what foundry builds started and vendor purchases in the same import used, and with what a shard taken out, an ability infused or an invigoration spent from the secretions), it counts that as a feeding, ' +
    'measures what each feed gave when it can, and takes the resource a step lower for each feed. Then a 24-hour timer starts: when it runs out the resource goes a step back up, and the next 24 hours start until it is green again, as in the game. ' +
    'The arrow at the top right of a resource shows what Pantheon deduced, as the game draws it (▲ green: wanted, – no arrow, ▼ red), with when it goes back up. ' +
    'Pantheon picks what the Helminth wants most (never what it is tired of), and among equals the one you can feed most often; each feed is counted at the most it can give, so the plan never wastes. ' +
    'It also says what to feed instead if the game shows no arrow on the pick, and offers more to spread the feeds: the Helminth tires of a resource fed again and again.'));
  const tbody = el('tbody', {});
  for (const p of plan) {
    const pic = o => { const r = owned.get(PantheonScreens.feedKey(o.name)); return r ? gameScreenPic(r.type, 's', '') : null; };
    const feedText = o => o.name + ': ' + n(o.amount) + ' a feed, ' + n(o.owned) + ' held (' + n(o.feeds) + ' feed' + PantheonFormat.s(o.feeds) + ')';
    let what;
    if (p.percent == null) what = el('td', { class: 'dim' }, 'Not in your account (the Helminth has not been fed it yet).');
    else if (p.pick) {
      const want = o => o.appetite ? ' (' + (o.appetite === 'neutral' ? 'no arrow' : 'red') + ' since a feed: about ' + Math.round(o.want) + '% a feed' + (o.upAt ? ', a step up ' + ghWhen(o.upAt) : '') + ')' : '';
      const ins = p.insteadIfNeutral, insFeeds = ins ? Math.min(ins.feeds, Math.floor(p.room / ins.gain)) : 0;
      what = el('td', {}, el('span', { class: 'gh-plan-pick' }, pic(p.pick), el('b', {}, p.pick.name + ' × ' + p.feeds)), want(p.pick) + (p.pick.appetite === 'neutral' ? ': nothing wanted fits' : ''),
        ' ' + n(p.pick.amount * p.feeds) + ' in all (' + n(p.pick.amount) + ' a feed; ' + n(p.pick.owned) + ' held). Each feed adds up to ' + p.pick.gain + '%.',
        ins ? el('div', {}, 'If the game shows no arrow on ' + p.pick.name + ': ', el('span', { class: 'gh-plan-pick' }, pic(ins), el('b', {}, ins.name + ' × ' + insFeeds)), want(ins),
          ' (' + n(ins.amount) + ' a feed; ' + n(ins.owned) + ' held).') : p.pick.appetite !== 'neutral' ? el('div', { class: 'dim' }, 'If the game shows no arrow on it, nothing else you hold fits; it still gives 15% a feed.') : null,
        p.also.length ? el('div', { class: 'dim' }, 'Or: ' + p.also.map(o => feedText(o) + want(o)).join('; ') + '.') : null, ghGuard(p.pick, p.pick.amount * p.feeds, owned));
    }
    else if (p.room <= 0) what = el('td', { class: 'dim' }, 'Full.');
    else if (p.fitsIfNeutral) what = el('td', {}, 'Nearly full: any feed could pass 100% if the Helminth wants it. ', el('span', { class: 'dim' }, 'If the game shows no arrow on ' + p.fitsIfNeutral.name + ', one feed (' + n(p.fitsIfNeutral.amount) + ') adds ' + p.fitsIfNeutral.neutralGain + '% and fits.'));
    else if (p.options.some(o => o.feeds > 0)) what = el('td', { class: 'dim' }, 'Nearly full: every feed you hold could pass 100%.');
    else what = el('td', { class: 'dim' }, 'You hold none of what feeds it (' + p.options.slice(0, 4).map(o => o.name).join(', ') + (p.options.length > 4 ? ', ...' : '') + ').');
    tbody.append(el('tr', {}, el('th', { scope: 'row' }, p.secretion), el('td', { class: 'num' }, p.percent == null ? '-' : (Math.round(p.percent * 10) / 10) + '%'),
      el('td', { class: 'num' }, p.room == null ? '-' : (Math.round(p.room * 10) / 10) + '%'), what));
  }
  box.append(el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Secretion'), el('th', { scope: 'col' }, 'Now'), el('th', { scope: 'col' }, 'Room'), el('th', { scope: 'col' }, 'Feed'))), tbody));
  const sentient = (f.table.sentient || []).map(r => ({ r, have: (owned.get(PantheonScreens.feedKey(r.name)) || {}).count || 0 })).filter(x => x.have >= x.r.amount);
  box.append(el('p', { class: 'dim' }, 'Sentient Appetite (Metamorphosis rank 8): when the game shows a red arrow, a Sentient feed raises the most disliked resource halfway back to neutral. ' +
    (sentient.length ? 'You hold: ' + sentient.map(x => x.r.name + ' (' + n(x.r.amount) + ' a feed, ' + n(Math.floor(x.have / x.r.amount)) + ' feeds)').join(', ') + '.' : 'You hold none of what it takes.')));
  // What Pantheon found in the feeding log, newest first: the feeds, and the drops it did not count as feeds.
  const found = ghFound(), day = t => new Date(t).toLocaleString(PantheonFormat.locale());
  const feedLines = found ? found.feedings.slice(-8).reverse().map(x => el('li', {}, day(x.at) + ': ' + x.resource + ' × ' + x.feeds + ' to ' + x.secretion +
    (x.share != null ? ', ' + x.share + '% a feed' + (x.weight > 1 ? ' (counted double: ' + x.share * 2 + '%)' : '') : ', at least ' + x.low + '% a feed (something else used ' + x.secretion + ' or it reached 100%)'))) : [];
  const outLines = found ? found.excluded.slice(-4).reverse().map(x => el('li', { class: 'dim' }, day(x.at) + ': ' + x.resource + ' fell, not counted as fed: ' + x.reason + '.')) : [];
  const logLen = typeof accountFeedingLog !== 'undefined' ? accountFeedingLog.length : 0;
  box.append(el('details', {}, el('summary', {}, 'Feedings Pantheon found (' + (found ? found.feedings.length : 0) + ')'),
    feedLines.length || outLines.length ? el('ul', {}, ...feedLines, ...outLines)
      : el('p', { class: 'dim' }, logLen ? 'None yet in ' + logLen + ' import' + PantheonFormat.s(logLen) + ' where a secretion changed.' : 'None yet: Pantheon starts noting them from the next import where a secretion changes.')));
  return box;
}

// The Helminth's rank (0-15) from its XP. The file counts 100 times the wiki's XP (seen, s57: rank 15 at 100 x
// 151,875); the wiki's thresholds are the totals needed for each rank.
const GH_RANK_XP = [0, 2250, 5625, 10125, 15750, 22500, 30375, 39375, 49500, 60750, 73125, 86625, 101250, 117000, 133875, 151875];
function ghRank(xp) { const v = (Number(xp) || 0) / 100; let r = 0; GH_RANK_XP.forEach((t, i) => { if (v >= t) r = i; }); return r; }
// The left panel's head, the same on INFUSE and FEED: the Metamorphosis emblem and lines, the eye, ALL and the filters.
function ghOrdinal(n) { const v = n % 100; return n + (v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); }
// The game's VIEW UNLOCKS list (seen, s57): each rank, ticked when reached, its unlocks in capitals and what each does
// (the wiki's Metamorphosis table: app/data/wiki/helminth-feed.json's ranks).
let ghHeadRedraw = null;
function ghRedrawHead() { if (ghHeadRedraw) ghHeadRedraw(); }
function ghUnlocks(h) {
  const f = gameHelminthFeed, rank = ghRank(h.xp), rows = (f && f.table && f.table.ranks) || [];
  const box = el('div', { class: 'gh-unlocks', role: 'list', 'aria-label': 'Metamorphosis unlocks' });
  if (!rows.length) { box.append(el('p', {}, f === false ? 'The unlocks list could not be read.' : 'Reading the unlocks...')); return box; }
  for (const r of rows.filter(x => x.rank > 0)) {
    box.append(el('div', { class: 'gh-unlock' + (r.rank <= rank ? ' done' : ''), role: 'listitem' },
      el('div', { class: 'gh-unlock-head' }, el('span', { class: 'gh-unlock-box', 'aria-hidden': 'true' }, r.rank <= rank ? '✔' : ''), ghOrdinal(r.rank).toUpperCase() + ' METAMORPHOSIS'),
      ...r.unlocks.map(u => el('div', { class: 'gh-unlock-item' }, el('div', { class: 'gh-unlock-name' }, u.name.toUpperCase()), el('div', { class: 'gh-unlock-text' }, u.text)))));
  }
  return box;
}
// A filter button with the game's icon (s57, cut from a capture into app/img/helminth/filters: orange glyphs, the
// chosen one red), its name on the label over the row while pointed at.
function ghFilterButton(icon, name, on, label, pick) {
  const b = el('button', { class: 'gh-filter gh-filter-pic' + (on ? ' on' : ''), type: 'button', 'aria-label': name, 'aria-pressed': String(on), onclick: pick },
    el('span', { class: 'gh-filter-icon', 'aria-hidden': 'true', style: '-webkit-mask-image:url(' + icon + ');mask-image:url(' + icon + ')' }));
  if (label) { b.addEventListener('mouseenter', () => { label.textContent = name.toUpperCase(); }); b.addEventListener('mouseleave', () => { label.textContent = label.dataset.name; }); }
  return b;
}
// filters: { label, buttons } (INFUSE: ALL and INCOMPLETE; FEED: ALL, the six secretions and Sentient Appetite).
function ghPanelHead(stage, h, filters) {
  stage.append(ghPos(el('div', { class: 'gh-panel' }), 60, 108, 885, 895),
    ghPos(ghImg('metamorphosis', 'gh-meta-pic'), 98, 203, 110, 110),
    // (s57, as the game: "15TH METAMORPHOSIS" and VIEW UNLOCKS, which opens the ranks' list below it)
    ghPos(el('div', { class: 'gh-meta', 'aria-description': (h.subsumed || []).length + ' Warframes subsumed · Helminth XP ' + Number(h.xp || 0).toLocaleString(PantheonFormat.locale()) },
      el('div', { class: 'gh-meta-a' }, ghOrdinal(ghRank(h.xp)).toUpperCase() + ' METAMORPHOSIS'),
      el('button', { class: 'gh-meta-b gh-unlocks-btn', type: 'button', 'aria-expanded': String(!!gameHelminthState.unlocks), onclick: () => { gameHelminthState.unlocks = !gameHelminthState.unlocks; ghRedrawHead(); } }, 'VIEW UNLOCKS')), 220, 226),
    ghPos(ghImg('eye', 'gh-eye'), 566, 236, 44, 40),
    ghPos(ghSvg('<svg viewBox="0 0 110 80" width="110" height="80"><path d="M0 40 H40 L60 20 H110 M0 40 H40 L60 60 H110 M50 40 H110 M70 10 H100 M70 70 H100" fill="none" stroke="#ff3500" stroke-opacity=".5" stroke-width="1.5"/></svg>'), 612, 218, 110, 80),
    ghPos(filters.labelEl, 95, 318));
  filters.buttons.forEach((b, i) => stage.append(ghPos(b, 96 + i * 40, 352, 36, 36)));
  if (gameHelminthState.unlocks) stage.append(ghPos(ghUnlocks(h), 70, 318, 580, 640));
}
function ghFilterLabel(name) { const d = el('div', { class: 'gh-all' }, name); d.dataset.name = name; return d; }

function ghInfuse(stage, redraw) {
  const s = gameHelminthState, h = account.summary.helminth || {};
  // (s57, seen in the game) ALL, and INCOMPLETE: the abilities not unlocked yet (their Warframes not subsumed)
  const infLabel = ghFilterLabel(s.infuseFilter === 'incomplete' ? 'INCOMPLETE' : 'ALL');
  ghPanelHead(stage, h, { labelEl: infLabel, buttons: [
    ghFilterButton(pictureStamp('/img/mods/tabs/all.png'), 'All', s.infuseFilter !== 'incomplete', infLabel, () => { s.infuseFilter = null; redraw(); }),
    ghFilterButton(pictureStamp('/img/helminth/filters/incomplete.png'), 'Incomplete', s.infuseFilter === 'incomplete', infLabel, () => { s.infuseFilter = 'incomplete'; redraw(); })] });
  const list = typeof PantheonAbilities !== 'undefined' && typeof wiki !== 'undefined' && wiki && wiki.abilities ? PantheonAbilities.helminth(wiki.abilities) : [];
  const g = PantheonScreens.helminthGrid(list, h.subsumed, account.arsenal);
  const grid = ghPos(el('div', { class: 'gh-grid', role: 'list', 'aria-label': 'Helminth abilities' }), 98, 450, 790, 530);
  const draw = () => {
    const w = s.words.toLowerCase().trim();
    grid.replaceChildren(...g.list.filter(a => (s.infuseFilter !== 'incomplete' || !a.unlocked) && (!w || (a.name + ' ' + a.frame).toLowerCase().includes(w))).map(a => el('div', { class: 'gh-tile' + (a.unlocked ? '' : ' locked') + (a.infusedIn.length ? ' infused' : ''), role: 'listitem', tabindex: '0',
      title: a.name.toUpperCase() + (a.frame && a.frame !== 'Helminth' ? ' (' + a.frame + ')' : ' (the Helminth\'s own)') + (a.description ? '\n' + a.description : '') + (a.cost != null ? '\nEnergy ' + a.cost : '')
        + (a.augments.length ? '\nAugments: ' + a.augments.join(', ') : '') + (a.unlocked ? '' : '\nNot unlocked: subsume ' + a.frame + '.') + (a.infusedIn.length ? '\nInfused in ' + a.infusedIn.join(', ') + '.' : '') },
      el('span', { class: 'gh-tile-icon' }, a.id ? gameScreenPic(a.id, 'm', '') : null),
      a.infusedIn.length ? el('span', { class: 'gh-infused' }, 'INFUSED IN ' + a.infusedIn[0].toUpperCase()) : null,
      ghTileName(a.name))));
  };
  const search = el('input', { class: 'gh-search', type: 'search', placeholder: 'SEARCH...', value: s.words, 'aria-label': 'Search abilities' });
  search.addEventListener('input', () => { s.words = search.value; draw(); });
  draw();
  stage.append(
    ghPos(el('div', { class: 'gh-sort' }, 'NAME', el('span', {}, '▼')), 95, 397, 237, 33),
    ghPos(el('div', { class: 'gh-unlocked' }, 'UNLOCKED ', el('span', {}, g.unlocked + '/' + g.total)), 640, 362, 240),
    ghPos(el('div', { class: 'gh-search-box' }, search, el('span', { class: 'gh-mag', 'aria-hidden': 'true' }, '⌕')), 640, 397, 238, 33),
    grid,
    ghPos(el('div', { class: 'gh-select' }, el('span', { class: 'gh-i' }, 'i'), 'SELECT AN ABILITY'), 1525, 208, 395, 97));
  // The Invigorations: three diamonds with the offered Warframes rising out of them, the band with the time to the
  // weekly reset, INVIGORATIONS, the Helminth's emblem, and ten diamonds for the Invigorations applied (the tenth, the
  // larger, is the Override).
  const now = Date.now(), reset = typeof PantheonKairos !== 'undefined' ? PantheonKairos.periodEnd('week', now) : 0;
  const ms = Math.max(0, reset - now), left = Math.floor(ms / 86400000) + 'd ' + Math.floor(ms % 86400000 / 3600000) + 'h';
  const X = 960;   // the band's left edge on the stage (the game's 1095, centre-right of its screen)
  (h.invigorationOffers || []).slice(0, 3).forEach((n, i) => {
    const own = account.arsenal.find(a => a.group === 'Warframes' && a.name === n);
    let id = own ? own.picture || own.type : null;
    if (!id && typeof catalogueById !== 'undefined' && catalogueById) for (const [k, r] of catalogueById) if (r && r.category === 'Warframe' && r.name === n) { id = k; break; }
    stage.append(ghPos(el('div', { class: 'gh-invig', tabindex: '0', 'aria-description': 'Invigoration for ' + n + ' · lasts for 7 days' }, ghSvg(ghDiamondSvg(), 'gh-diamond'),
      id ? gameScreenPic(id, 'l', n) : el('span', { class: 'gh-invig-name' }, n)), X + 80 + i * 163, 712, 140, 180));
  });
  const applied = Math.max(0, Math.min(10, Number(h.invigorationsApplied) || 0));
  stage.append(ghPos(el('div', { class: 'gh-band' }), X, 846, 620, 50),
    ghPos(el('div', { class: 'gh-timer' }, '◷ ' + left), X + 10, 852),
    ghPos(el('div', { class: 'gh-band-title' }, 'INVIGORATIONS'), X + 185, 852, 255, 38),
    ghPos(ghImg('invigoration-emblem'), X + 573, 846, 50, 50),
    ghPos(el('div', { class: 'gh-dots', role: 'img', 'aria-label': applied + ' of 10 Invigorations towards the Override' }, ...Array.from({ length: 10 }, (_, i) => el('i', { class: (i < applied ? 'on' : '') + (i === 9 ? ' big' : '') }))), X + 140, 893, 340, 26),
    ghPos(el('div', { class: 'gh-buttons' }, el('span', { class: 'gh-i' }, 'i'),
      el('button', { class: 'gh-btn', type: 'button', onclick: () => { gameHelminthState.view = 'feed'; redraw(); } }, 'FEED HELMINTH')), 1480, 990, 340, 36));
}

// FEED: the resources (their counts, and from the wiki's table the secretion each feeds and how much a feed takes)
// and the six secretions down
// the right edge as round pictures in rings filled to their percent, with the percent beside each.
function ghFeed(stage, redraw) {
  const s = gameHelminthState, h = account.summary.helminth || {};
  // The filters (seen, s57): ALL, the six secretions in the game's order, then Sentient Appetite; the label over them
  // names the one chosen.
  ghWares(redraw);
  const feed = ghFeedTable(redraw), plan = ghPlan(), secs = h.secretions || [], wants = ghAppetite();
  const picks = new Map();   // feedKey -> the secretion it is Pantheon's pick for
  for (const p of plan || []) if (p.pick) picks.set(PantheonScreens.feedKey(p.pick.name), p.secretion);
  const kinds = [null].concat(PantheonScreens.FEED_ORDER, ['Sentient Appetite']);
  const feedLabel = ghFilterLabel((s.feedFilter || 'All').toUpperCase());
  const buttons = kinds.map(k => ghFilterButton(pictureStamp(k == null ? '/img/mods/tabs/all.png' : '/img/helminth/filters/' + (k === 'Sentient Appetite' ? 'sentient' : k.toLowerCase()) + '.png'),
    k || 'All', s.feedFilter === k, feedLabel, () => { s.feedFilter = k; redraw(); }));
  ghPanelHead(stage, h, { labelEl: feedLabel, buttons });
  // What the game lists to feed: with the wiki's table, the resources it names; without it, ordinary resources (its
  // list showed Ferrite, Salvage, Nano Spores, Alloy Plate, Rubedo, ...), not shards, Ducats, Cred or relics.
  const feedable = r => /^\/Lotus\/Types\/Items\/(MiscItems|Gems|Plants|Fish)\//.test(r.type) && !/PrimeBucks|Creds?$|Cred[A-Z]|Helminth|VoidTearDrop|Projection/.test(r.type);
  const info = r => (feed ? feed.byKey.get(PantheonScreens.feedKey((gameScreenRow(r.type) || {}).name || r.name || '')) : null) || null;
  const rows = (account.resources || []).filter(r => { const row = gameScreenRow(r.type); return r.count > 0 && row && (feed ? !!info(r) : row.category === 'Resource' && feedable(r)); })
    .filter(r => !s.feedFilter || (info(r) || {}).secretion === s.feedFilter);
  // SORT (the game's menu): NAME, COUNT (most first), MOST FEEDABLE (the most feeds held first)
  const nameOf = r => (gameScreenRow(r.type) || {}).name || r.name || '', feeds = r => { const f = info(r); return f && f.amount ? Math.floor(r.count / f.amount) : 0; };
  rows.sort(s.feedSort === 'name' ? (a, b) => nameOf(a).localeCompare(nameOf(b)) : s.feedSort === 'feedable' ? (a, b) => feeds(b) - feeds(a) || b.count - a.count : (a, b) => b.count - a.count);
  const ap = feed ? feed.table.appetite || {} : {};
  const grid = ghPos(el('div', { class: 'gh-grid', role: 'list', 'aria-label': 'Resources' }), 98, 450, 790, 530);
  const draw = () => {
    const w = s.feedWords.toLowerCase().trim();
    grid.replaceChildren(...rows.filter(r => { const n = (gameScreenRow(r.type) || {}).name || r.name || ''; return !w || n.toLowerCase().includes(w); }).slice(0, 120).map(r => {
      const name = (gameScreenRow(r.type) || {}).name || r.name || '', f = info(r), key = PantheonScreens.feedKey(name), pickFor = picks.get(key);
      const x = f && f.double ? 2 : 1;
      const title = name.toUpperCase() + '\n' + (f ? f.secretion + '\nFeed ' + Number(f.amount).toLocaleString(PantheonFormat.locale()) + (f.sentient ? '' : '\nOne feed: ' + (ap.disliked || 3) * x + '-' + (ap.liked || 30) * x + '% (' + (ap.neutral || 15) * x + '% with no arrow)' + (f.double ? ', double' : '')) + '\n' + Math.floor(r.count / f.amount).toLocaleString(PantheonFormat.locale()) + ' feeds held'
        : '(Which secretion it feeds is not known yet.)') + '\n' + r.count.toLocaleString(PantheonFormat.locale()) + ' owned' + (pickFor ? '\nPantheon\'s pick for ' + pickFor + ' (the planner below)' : '');
      return el('div', { class: 'gh-tile gh-res' + (pickFor ? ' gh-picked' : ''), role: 'listitem', tabindex: '0', title },
        el('span', { class: 'gh-res-count' }, '✓ ' + r.count.toLocaleString(PantheonFormat.locale())), pickFor ? el('span', { class: 'gh-pick-mark', 'aria-hidden': 'true' }, '★') : null,
        // the game's arrow at the tile's top right, as Pantheon deduces it from the feeds it found (none: wanted)
        // (s57, seen in the game: a wanted resource has a green up arrow by its count)
        (() => { if (!f || f.sentient) return null; const v = wants.get(key) || { state: 'liked' }; const look = GH_APPETITE_LOOK[v.state];
          const said = look[1] + (v.lastFed ? ', deduced: fed ' + new Date(v.lastFed).toLocaleString(PantheonFormat.locale()) + (v.upAt ? '; a step up ' + ghWhen(v.upAt) : '') : ' (not fed lately, as far as Pantheon has seen)');
          return el('span', { class: 'gh-want gh-want-' + v.state, role: 'img', title: said, 'aria-label': said }, look[0]); })(),
        el('span', { class: 'gh-tile-icon' }, gameScreenPic(r.type, 'm', '')), ghTileName(name));
    }));
  };
  const search = el('input', { class: 'gh-search', type: 'search', placeholder: 'SEARCH...', value: s.feedWords, 'aria-label': 'Search resources' });
  search.addEventListener('input', () => { s.feedWords = search.value; draw(); });
  draw();
  const sortPick = el('select', { class: 'gh-sort gh-sort-pick', 'aria-label': 'Sort' }, ...[['name', 'NAME'], ['count', 'COUNT'], ['feedable', 'MOST FEEDABLE']].map(([v, l]) => { const o = el('option', { value: v }, l); if ((s.feedSort || 'count') === v) o.selected = true; return o; }));
  sortPick.addEventListener('change', () => { s.feedSort = sortPick.value; redraw(); });
  stage.append(ghPos(sortPick, 95, 397, 237, 33),
    ghPos(el('div', { class: 'gh-search-box' }, search, el('span', { class: 'gh-mag', 'aria-hidden': 'true' }, '⌕')), 640, 397, 238, 33), grid);
  // The six secretions in the game's order (checked in the game, s57): Oxides, Calx, Biotics, Synthetics, Pheromones,
  // Bile; any other after them.
  const order = ['oxides', 'calx', 'biotics', 'synthetics', 'pheromones', 'bile'], at = x => { const n = String(x.name || '').toLowerCase(), k = order.findIndex(o => n.includes(o)); return k < 0 ? 99 : k; };
  (h.secretions || []).slice().sort((a, b) => at(a) - at(b)).slice(0, 6).forEach((x, i) => {
    const y = 158 + i * 139, pct = Math.max(0, Math.min(100, x.percent));
    stage.append(ghPos(el('div', { class: 'gh-pct' }, (Math.round(x.percent * 10) / 10) + '%'), 1618, y + 42, 88, 38),
      ghPos(el('div', { class: 'gh-ring', tabindex: '0', title: x.name.toUpperCase() + ': ' + (Math.round(x.percent * 10) / 10) + '% of the tank' + ghRingText(x) + ghRingPlan(plan, x), style: '--fill:' + pct.toFixed(1) + '%' },
        gameScreenPic(x.type, 'm', x.name)), 1705, y, 120, 120));
  });
  stage.append(ghPos(el('div', { class: 'gh-buttons' }, el('span', { class: 'gh-i' }, 'i'),
    el('button', { class: 'gh-btn', type: 'button', onclick: () => { gameHelminthState.view = 'infuse'; redraw(); } }, 'BACK')), 1480, 990, 340, 36));
}

// ARCHON SHARDS: the five slots in a shallow W around the middle (308 apart, each row 175-180 lower), joined by thin
// red-orange lines with dots, each bonus under its slot; the counts per colour at the top right; the two fusion
// buttons; the stats panel; and a picker for the Warframe (Pantheon's own: the game shows the one in the Arsenal).
const GH_SLOTS = [[332, 410], [640, 585], [948, 765], [1256, 585], [1564, 410]];
function ghShards(stage, redraw) {
  const s = gameHelminthState, B = PantheonBlocks;
  const frames = account.arsenal.filter(a => a.group === 'Warframes').sort((a, b) => (b.shards.length - a.shards.length) || a.name.localeCompare(b.name));
  // the Warframe shown first: the one in the loadout you have on (as the game shows the Arsenal's), else the most shards
  const on = ((account && account.presets) || []).find(p => p.active), onId = on && on.items ? on.items.frame : '';
  const pick = frames.find(a => a.type === s.frame) || (onId && frames.find(a => String(a.id || '').toLowerCase() === onId)) || frames[0] || null;
  // The lines behind the slots (the owner, s57: "six points that extend from the corners of the hexagons"; seen
  // close up in the capture): each hexagon throws six spokes outward, the lines from its centre through its six
  // corners carried on past the frame. A large dot sits on the frame's corner and smaller dots follow along each spoke.
  // The two side spokes are horizontal and long, reaching a common edge on each side (the game's 465 and its mirror;
  // here 150 and 1770). The four slanting ones run on to about 210 px from the centre and fade out, with a large dot at about 160 and a small one at 173.
  let lines = '';
  const dot = (x, y, r, o) => '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r + '"' + (o != null ? ' fill-opacity="' + o + '"' : '') + '/>';
  for (const [cx, cy] of GH_SLOTS) {
    for (const [vx, vy] of [[-118, 0], [118, 0], [-59, -110], [59, -110], [-59, 110], [59, 110]]) {
      const len = Math.hypot(vx, vy), ux = vx / len, uy = vy / len;
      const at = r => [cx + ux * r, cy + uy * r];
      const [x0, y0] = at(len);   // the frame's corner
      lines += dot(x0, y0, 4.5);
      if (vy === 0) {   // a side spoke: horizontal, to the common edge
        const edge = vx < 0 ? 150 : 1770;
        lines += '<line x1="' + x0 + '" y1="' + y0 + '" x2="' + edge + '" y2="' + y0 + '"/>';
        for (const d of [24, 50, 82]) lines += dot(x0 + Math.sign(vx) * d, y0, d === 50 ? 3.4 : 2.4);
        for (let d = 140; Math.sign(vx) * (edge - (x0 + Math.sign(vx) * d)) > 20; d += 64) lines += dot(x0 + Math.sign(vx) * d, y0, 2.2, 0.7);
      } else {          // a slanting spoke, fading out
        // (measured on the capture: a large dot about 160 from the centre, a small one at 172, the line on to ~210)
        const [x1, y1] = at(210);
        lines += '<line x1="' + x0.toFixed(1) + '" y1="' + y0.toFixed(1) + '" x2="' + x1.toFixed(1) + '" y2="' + y1.toFixed(1) + '" stroke="url(#ghfade' + (vx < 0 ? 'l' : 'r') + (vy < 0 ? 'u' : 'd') + ')" stroke-width="2" stroke-opacity="1"/>';
        lines += dot(...at(160), 3.6) + dot(...at(173), 2.2, 0.85);
      }
    }
  }
  // the fades for the slanting spokes: full at the frame, gone at the end
  const fades = [['lu', 1, 1], ['ru', 0, 1], ['ld', 1, 0], ['rd', 0, 0]].map(([k, x, y]) => '<linearGradient id="ghfade' + k + '" x1="' + x + '" y1="' + y + '" x2="' + (1 - x) + '" y2="' + (1 - y) + '"><stop offset="0" stop-color="#ff3a10"/><stop offset=".65" stop-color="#ff3a10"/><stop offset="1" stop-color="#ff3a10" stop-opacity="0"/></linearGradient>').join('');
  stage.append(ghPos(ghSvg('<svg viewBox="0 0 1920 1080" width="1920" height="1080"><defs>' + fades + '</defs><g stroke="#ff3a10" stroke-opacity=".7" stroke-width="1.5" fill="#ff3a10">' + lines + '</g></svg>', 'gh-lines'), 0, 0, 1920, 1080));
  if (pick) stage.append(ghPos(el('div', { class: 'gh-frame-pic' }, gameScreenPic(pick.picture || pick.type, 'l', pick.name)), 810, 230, 300, 300));
  GH_SLOTS.forEach(([x, y], i) => {
    // the shard in this slot (the account keeps the game's slot; a list without slots is read in order)
    const sh = pick ? (pick.shards.some(x => x.slot != null) ? pick.shards.find(x => x.slot === i) : pick.shards[i]) || null : null;
    const gives = sh ? B.shardGives(sh).words : '';
    // under a filled slot, faint and large, its colour's emblem (in the game's orange) on a dark hexagon (seen, s57)
    if (sh && GH_SHARD_EMBLEM[sh.colour]) stage.append(ghPos(el('span', { class: 'gh-slot-emblem', 'aria-hidden': 'true' }, ghImg('shard-emblem-' + GH_SHARD_EMBLEM[sh.colour])), x - 80, y + 128, 160, 150));
    const rm = sh ? PantheonScreens.shardRemoval(sh, (account.summary.helminth || {}).secretions) : null;
    stage.append(ghPos(el('div', { class: 'gh-slot' + (sh ? ' filled' : ''), tabindex: '0', role: sh ? 'button' : null, 'aria-label': sh ? B.shardName(sh) + ': ' + gives + '. Remove shard' : 'Empty shard slot',
      onclick: sh ? () => ghRemoveDialog(stage, sh, rm) : null, onkeydown: sh ? e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ghRemoveDialog(stage, sh, rm); } } : null },
      ghSvg(ghSlotSvg(!!sh, sh && sh.colour), 'gh-slot-frame'), sh ? ghShard(sh.colour, sh.tauforged, 'l', '') : null, sh ? ghShardCard(sh, rm, Math.min(120, 1080 - 430 - (y - 110))) : null), x - 118, y - 110, 236, 220));
    if (sh) stage.append(ghPos(el('div', { class: 'gh-gives' }, sh.tauforged ? el('span', { class: 'gh-up', title: 'Tauforged' }, '≙ ') : null,
      ...String(gives).split(/([+-]?\d[\d.,]*%?)/).map((t, k) => k % 2 ? el('i', {}, t) : t)), x - 125, y + 122, 250));
  });
  // the counts: the colour's emblem, then plain (in a dark band with an orange edge, as the game draws that row) and
  // Tauforged, each a small shard in a hexagon (the shard spills over it) and the number
  stage.append(ghPos(el('span', { class: 'gh-count-band' }), 1196, 136, 630, 36));
  PantheonScreens.shardCounts(account.resources, B.SHARD_ID).forEach((c, i) => {
    const x = 1218 + i * 102;
    const bonuses = (B.SHARD_GIVES[c.colour] || []).map(r => r[1]).join('\n');
    stage.append(ghPos(ghImg('shard-emblem-' + GH_SHARD_EMBLEM[c.colour], 'gh-emblem'), x + 2, 90, 40, 40),
      ghPos(el('div', { class: 'gh-count', tabindex: '0', title: c.colour.toUpperCase() + ' ARCHON SHARD\nEMBED BONUSES:\n' + bonuses },
        el('span', { class: 'gh-count-hex' }, c.id ? ghShard(c.colour, false, 's', '') : null), el('b', {}, c.plain.toLocaleString(PantheonFormat.locale()))), x - 14, 133, 100, 42),
      ghPos(el('div', { class: 'gh-count', tabindex: '0', title: 'TAUFORGED ' + c.colour.toUpperCase() + ' ARCHON SHARD\n' + c.tauforged.toLocaleString(PantheonFormat.locale()) + ' held' },
        el('span', { class: 'gh-count-hex tau' }, c.id ? ghShard(c.colour, true, 's', '') : null), el('b', {}, c.tauforged.toLocaleString(PantheonFormat.locale()))), x - 14, 182, 100, 42));
  });
  stage.append(ghPos(el('span', { class: 'gh-fusion', tabindex: '0', 'aria-description': 'Coalescent Fusion: 2 different Archon Shards make 1 Coalescent Shard (in the game; FUSE costs 50).' }, ghImg('fusion-coalescent')), 1720, 292, 100, 96),
    ghPos(el('span', { class: 'gh-fusion', tabindex: '0', 'aria-description': 'Ascent Fusion: 3 Archon Shards of the same colour make 1 Tauforged Archon Shard (in the game; FUSE costs 100).' }, ghImg('fusion-ascent')), 1720, 432, 100, 96));
  // the stats panel: the Warframe's numbers with its first saved config and its shards
  const st = ghStats(pick);
  const row = (label, value) => el('div', { class: 'gh-stat' }, el('span', {}, label), el('b', {}, value));
  stage.append(ghPos(el('div', { class: 'gh-stats' }, ...(st ? [row('Health', st.health), row('Shield', st.shield), row('Armor', st.armor), row('Energy', st.energy), row('Sprint Speed', st.sprint),
    el('div', { class: 'gh-stat-gap' }), el('div', { class: 'gh-stat-head' }, 'ABILITY'), row('Duration', st.duration), row('Efficiency', st.efficiency), row('Range', st.range), row('Strength', st.strength)] : [])), 1465, 655, 357, 318));
  const sel = el('select', { class: 'gh-picker', 'aria-label': 'Warframe' }, ...frames.map(a => { const o = el('option', { value: a.type }, a.name.toUpperCase() + (a.shards.length ? '  (' + a.shards.length + ')' : '')); if (pick && a.type === pick.type) o.selected = true; return o; }));
  sel.addEventListener('change', () => { s.frame = sel.value; redraw(); });
  stage.append(ghPos(sel, 98, 205, 284, 36),
    ghPos(el('div', { class: 'gh-buttons' }, el('span', { class: 'gh-i' }, 'i'), el('span', { class: 'gh-btn' }, 'BACK')), 1640, 990, 180, 36));
}
// Pointing at an embedded shard (seen, s57): a card beside the slot with the shard's emblem and name (TAUFORGED ...
// for one), its description, then "This Embedded Shard can be removed and refunded with the following Helminth
// materials:", the secretion's picture ticked when there is enough, how much of it you have and the share required,
// and REMOVE SHARD at the bottom right.
const GH_SHARD_TEXT = 'A source of anti-entropic radiation ideal for empowering synthetic lifeforms, most notably Archons and Warframes.';
function ghShardCard(sh, rm, top) {   // top: the card's top against the slot's (kept on the screen near its foot)
  const B = PantheonBlocks, pct = v => (Math.round(v * 10) / 10) + '%';
  return el('div', { class: 'gh-card', 'aria-hidden': 'true', style: 'top:' + top + 'px' },
    el('div', { class: 'gh-card-head' }, GH_SHARD_EMBLEM[sh.colour] ? ghImg('shard-emblem-' + GH_SHARD_EMBLEM[sh.colour], 'gh-card-emblem') : null, B.shardName(sh).toUpperCase()),
    el('p', { class: 'gh-card-text' }, GH_SHARD_TEXT),
    rm ? el('p', { class: 'gh-card-why' }, 'This Embedded Shard can be removed and refunded with the following Helminth materials:') : null,
    rm ? el('div', { class: 'gh-card-cost' + (rm.enough ? '' : ' short') },
      el('span', { class: 'gh-card-pic' }, rm.type ? gameScreenPic(rm.type, 's', rm.secretion) : null, el('b', {}, rm.enough ? '✓' : '✕')),
      el('span', {}, el('span', { class: 'gh-card-have' }, (rm.have == null ? '?' : pct(rm.have)) + ' ' + rm.secretion), el('span', { class: 'gh-card-need' }, rm.cost + '% Required'))) : null,
    el('div', { class: 'gh-card-act' }, '▣ REMOVE SHARD'));
}
// Picking an embedded shard (seen, s57): the game asks first, in a box over the dimmed screen with long double lines
// running out to both sides: the shard's picture, "Are you sure you want to remove the Embedded Archon Shard from this
// slot? <emblem> <Shard> will be refunded and <n>% <Secretion> will be consumed.", YES and NO. Pantheon removes
// nothing: both close it.
function ghRemoveDialog(stage, sh, rm) {
  const B = PantheonBlocks, back = document.activeElement;
  const close = () => { shade.remove(); if (back && back.focus) back.focus(); };
  const yes = el('button', { class: 'gh-dlg-btn', type: 'button', onclick: close }, 'YES'), no = el('button', { class: 'gh-dlg-btn', type: 'button', onclick: close }, 'NO');
  const shade = el('div', { class: 'gh-shade', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Remove ' + B.shardName(sh), onkeydown: e => {
      if (e.key === 'Escape') close();
      // (a11y pass) a modal keeps the keyboard: Tab goes round its two buttons, not out to the page behind the shade
      else if (e.key === 'Tab') { const btns = [yes, no], at = btns.indexOf(document.activeElement); e.preventDefault(); btns[(at + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus(); }
    }, onclick: e => { if (e.target === shade) close(); } },
    ghPos(ghSvg('<svg viewBox="0 0 1920 120" width="1920" height="120"><g fill="none" stroke="#e09a1a" stroke-opacity=".7" stroke-width="1.5">' +
      '<path d="M0 40 H560 C600 40 610 80 650 80 H662 M0 80 H560 C600 80 610 40 650 40 H662 M1258 40 H1270 C1310 40 1320 80 1360 80 H1920 M1258 80 H1270 C1310 80 1320 40 1360 40 H1920"/></g>' +
      '<g fill="#e09a1a"><circle cx="662" cy="40" r="3"/><circle cx="662" cy="80" r="3"/><circle cx="1258" cy="40" r="3"/><circle cx="1258" cy="80" r="3"/></g></svg>', 'gh-dlg-lines'), 0, 470, 1920, 120),
    ghPos(el('div', { class: 'gh-dlg' },
      el('div', { class: 'gh-dlg-pic' }, ghShard(sh.colour, sh.tauforged, 'l', B.shardName(sh))),
      el('p', {}, 'Are you sure you want to remove the Embedded Archon Shard from this slot?'),
      el('p', {}, GH_SHARD_EMBLEM[sh.colour] ? ghImg('shard-emblem-' + GH_SHARD_EMBLEM[sh.colour], 'gh-dlg-emblem') : null, ' ' + B.shardName(sh) + ' will be refunded' + (rm ? ' and ' + rm.cost + '% ' + rm.secretion + ' will be consumed.' : '.')),
      el('div', { class: 'gh-dlg-btns' }, yes, no),
      el('p', { class: 'gh-dlg-note' }, 'Pantheon removes nothing: take the shard out in the game.')), 662, 270, 596, 540));
  stage.append(shade);
  no.focus();
}
// The config the game shows: the one the loadout you have on uses for this Warframe (checked in the game, s57: a
// Warframe on an empty config E showed its base stats, not its first config's), else the one another saved loadout
// uses, else its first saved config. A config the file holds no mods for counts as empty.
function ghConfig(item) {
  const id = String((item && item.id) || '').toLowerCase(), builds = (item && item.builds) || [];
  const presets = (account && account.presets) || [];
  const p = (id && presets.find(x => x.active && x.items && x.items.frame === id)) || (id && presets.find(x => x.items && x.items.frame === id)) || null;
  if (p && p.configs && p.configs.frame != null) return builds.find(b => b.config === p.configs.frame) || {};
  return builds[0] || {};
}
// The stats panel's numbers: PantheonFrameStats and PantheonAbilities.buildStats with the config in use (ghConfig)
// and the Warframe's shards.
function ghStats(item) {
  if (!item || typeof PantheonFrameStats === 'undefined' || typeof catalogueById === 'undefined' || !catalogueById) return null;
  try {
    const row = catalogueById.get(item.type); if (!row) return null;
    const base = PantheonFrameStats.forRow(row), b = ghConfig(item);
    const entry = t => { const r = t ? gameScreenRow(t) : null; return r ? r.entry : null; };
    const mods = [].concat(b.mods || [], [b.aura, b.exilus]).filter(Boolean).map(x => ({ mod: entry(x.type), rank: x.rank })).filter(x => x.mod);
    const arcanes = (b.arcanes || []).map(x => ({ arcane: entry(x.type), rank: x.rank })).filter(x => x.arcane);
    const fr = PantheonFrameStats.build(base, { mods, arcanes, shards: item.shards || [], invigorations: [] });
    const ab = PantheonAbilities.buildStats({ mods, arcanes, shards: item.shards || [], invigorations: [], use: {}, statusCount: 0 });
    const n = v => Math.round(Number(v) || 0).toLocaleString(PantheonFormat.locale()), p = v => Math.round((Number(v) || 0) * 100) + '%';
    return { health: n(fr.stats.health), shield: n(fr.stats.shield), armor: n(fr.stats.armor), energy: n(fr.stats.energy), sprint: String(Math.round((Number(fr.stats.sprint) || 0) * 100) / 100),
      duration: p(ab.stats.duration), efficiency: p(ab.stats.efficiency), range: p(ab.stats.range), strength: p(ab.stats.strength) };
  } catch (e) { return null; }
}
