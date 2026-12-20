// Pantheon pictures and symbols (plan 22, step 1; docs/planning/22-graphics-ui.md).
// Two sources: the core UI symbols shipped with Pantheon (app/img/core: polarity symbols, damage-type icons, rank
// stars, mod card frame parts, Forma and the like; tools/data/update_core_symbols.py), and the game's own picture of
// any game thing by its DE id, which the helper keeps on this PC after its first use (/picture?id=...,
// helper/Pantheon.Pictures.psm1). The page never asks another site for a picture.
// Drawing helpers (itemPicture, polaritySymbol, damageChip, rankStars, coreItem) use main.js's el().
'use strict';

(function () {
  const CORE = '/img/core/';
  // (0.1.89, static stamps) The build's stamp, from this script's own address (index.html names it /js/pictures.js?v=<stamp>):
  // each picture named here carries it, so the browser keeps it a year and a new build (a changed picture) names it anew.
  // None where the page has no stamp (the engine tests' page, node): the plain address, as before.
  const V = (() => { try { const s = typeof document !== 'undefined' && document.currentScript && document.currentScript.src; const v = s ? new URL(s).searchParams.get('v') : null; return v ? '?v=' + encodeURIComponent(v) : ''; } catch (e) { return ''; } })();
  // (normalise, 2026-12-19) Each polarity's symbol file, from the shared vocabulary's pictures (polarity-<word>.svg).
  const POLARITY_FILE = {};
  for (const e of PantheonVocab.list('polarity')) if (e.pic) POLARITY_FILE[e.code] = e.pic.replace(/^core\/polarity-|\.svg$/g, '');
  // Damage types with an icon (PantheonWeapon's names).
  const DAMAGE = PantheonDamage.ICONED;   // (normalise, 2026-12-19) engine/damage.js is the one list
  // Core item pictures by a short name.
  const ITEMS = {
    forma: 'item-forma.png', auraForma: 'item-forma-aura.png', stanceForma: 'item-forma-stance.png', umbraForma: 'item-forma-umbra.png',
    catalyst: 'item-catalyst.png', reactor: 'item-reactor.png', exilusWarframe: 'item-exilus-warframe.png', exilusWeapon: 'item-exilus-weapon.png',
    arcaneAdapterPrimary: 'item-arcane-adapter-primary.png', arcaneAdapterSecondary: 'item-arcane-adapter-secondary.png', arcaneAdapterMelee: 'item-arcane-adapter-melee.png'
  };
  // The mod card frame looks the core set has parts for, and the parts each has (app/img/core/mod-<look>-<part>.png).
  const MOD_LOOKS = {
    bronze: ['background', 'frametop', 'framebottom', 'cornerlights', 'sidelight', 'lowertab', 'toprightbacker'],
    silver: ['background', 'frametop', 'framebottom', 'cornerlights', 'sidelight', 'lowertab', 'toprightbacker'],
    gold: ['background', 'frametop', 'framebottom', 'cornerlights', 'sidelight', 'lowertab', 'toprightbacker'],
    legendary: ['background', 'frametop', 'framebottom', 'cornerlights', 'sidelight', 'lowertab', 'toprightbacker'],
    riven: ['frametop', 'framebottom', 'cornerlights', 'sidelight', 'lowertab', 'toprightbacker'],
    galvanized: ['background', 'frametop', 'framebottom', 'sidelight', 'toplight', 'bottomlight'],
    amalgam: ['background', 'frametop', 'framebottom'],
    peculiar: ['frametop', 'framebottom', 'cornerlights'],
    // (s57) cut from the wiki's card pictures (the frame their cards share) and genesis-assets' Avionic parts
    antiquecommon: ['frame', 'frametop', 'framebottom', 'background'], antiqueuncommon: ['frame', 'frametop', 'framebottom', 'background'],
    antiquerare: ['frame', 'frametop', 'framebottom', 'background'], tome: ['frame', 'frametop', 'framebottom', 'background'],
    potency: ['frame', 'frametop', 'framebottom', 'background'], antivirus: ['frame', 'frametop', 'framebottom', 'background'],
    requiem: ['frame', 'frametop', 'framebottom', 'background'],
    avionicbronze: ['frametop', 'framebottom'], avionicsilver: ['frametop', 'framebottom'], avionicgold: ['frametop', 'framebottom'],
    // Archon: no source has this frame as parts; cut from the wiki's finished cards (254 x 373): 'frame' is the whole
    // open card (picture window see-through, body and blank tabs kept), 'background' an 8-row strip of rails and body.
    archon: ['frame', 'frametop', 'framebottom', 'background']
  };

  // The crest on top of an Umbral mod's card and of each set mod's card (app/img/core/mod-header-<name>.png).
  const MOD_HEADERS = ['umbra', 'ashen', 'augur', 'boneblade', 'femur', 'gladiator', 'hawk', 'hunter', 'mecha', 'raptor', 'spider', 'strain', 'synth', 'tek', 'vigilante', 'amar', 'boreal', 'nira'];

  // Game things DE's picture list has no picture for, shipped in the core set instead (from the wiki).
  const CORE_PICTURE = { '/Lotus/Powersuits/Wraith/Reaper': 'frame-sevagoth-shadow.png', '/Lotus/Powersuits/Wraith/SevagothShadowPrime': 'frame-sevagoth-prime-shadow.png' };
  // The helper's address for a game thing's picture (or the shipped picture of one DE's list lacks), or null when the
  // id is not a game id.
  function pictureUrl(id) {
    if (typeof id === 'string' && CORE_PICTURE[id]) return CORE + CORE_PICTURE[id] + V;
    return typeof id === 'string' && /^\/Lotus\/[A-Za-z0-9_/]{1,200}$/.test(id) ? '/picture?id=' + encodeURIComponent(id) : null;
  }
  function polarityUrl(p) { return POLARITY_FILE[p] ? CORE + 'polarity-' + POLARITY_FILE[p] + '.svg' + V : null; }
  function damageUrl(type) { return DAMAGE.includes(type) ? CORE + 'damage-' + type.toLowerCase() + '.png' + V : null; }
  function itemUrl(name) { return ITEMS[name] ? CORE + ITEMS[name] + V : null; }
  function modPartUrl(look, part) { return MOD_LOOKS[look] && MOD_LOOKS[look].includes(part) ? CORE + 'mod-' + look + '-' + part + '.png' + V : null; }
  function modHeaderUrl(name) { return MOD_HEADERS.includes(name) ? CORE + 'mod-header-' + name + '.png' + V : null; }
  function starUrl(on) { return CORE + (on ? 'rank-star-on.png' : 'rank-star-off.png') + V; }
  // The device an arcane's symbol sits on in the game, one per rarity (app/img/core/arcane-<rarity>.png); an arcane
  // with no rarity in the export sits on the common one. And the arcane rank marks.
  const ARCANE_BACKS = ['common', 'uncommon', 'rare', 'legendary'];
  function arcaneBack(rarity) { const r = String(rarity || '').toLowerCase(); return ARCANE_BACKS.includes(r) ? r : 'common'; }
  function arcaneBackUrl(rarity) { return CORE + 'arcane-' + arcaneBack(rarity) + '.png' + V; }
  function arcaneRankUrl(on) { return CORE + (on ? 'arcane-rank-on.png' : 'arcane-rank-off.png') + V; }

  // (s57) The Tektolyst Artifacts' arcanes shipped whole (device and symbol): app/img/core/arcane-antique-<id tail>.png.
  const ANTIQUE_ARCANES = ['StatusChanceOnUltimateHit', 'AmmoEfficencyDuringUltimate', 'VoidSlingsOverguardStrip', 'UltimateInvisibilty', 'HeatStatusProcOnUltimateKill'];
  // A shipped picture's address (/img/...) with the build's stamp; any other address, or one with a query, as it is.
  function stamp(u) { return V && typeof u === 'string' && u.startsWith('/img/') && u.indexOf('?') < 0 ? u + V : u; }
  const api = { CORE, V, stamp, ANTIQUE_ARCANES, CORE_PICTURE, POLARITY_FILE, DAMAGE, ITEMS, MOD_LOOKS, MOD_HEADERS, pictureUrl, polarityUrl, damageUrl, itemUrl, modPartUrl, modHeaderUrl, starUrl, ARCANE_BACKS, arcaneBack, arcaneBackUrl, arcaneRankUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.PantheonPictures = api;
})();

// (0.1.89, static stamps) For the page scripts that name a shipped picture themselves: its address with the stamp.
function pictureStamp(u) { return PantheonPictures.stamp(u); }

// A picture that could not be had (not in DE's list, no connection yet) becomes a quiet blank of the same size.
function pictureBlank(size, label) {
  return el('span', { class: 'pic pic-none pic-' + size, role: 'img', 'aria-label': label || 'no picture', title: label || '' });
}
function pictureImg(src, size, label) {
  if (!src) return pictureBlank(size, label);
  const img = el('img', { class: 'pic pic-' + size, src, alt: label || '', loading: 'lazy', decoding: 'async' });
  if (label) img.title = label;
  img.addEventListener('error', () => { if (img.parentNode) img.replaceWith(pictureBlank(size, label)); }, { once: true });
  return img;
}
// The game's picture of a thing by its DE id. size: 's' (24 px), 'm' (48), 'l' (96) or 'xl' (192).
// (s57, the owner: "Fix the icons for the arcanes, they're missing their backgrounds") An arcane is drawn as the game
// draws it: its symbol on the device of its rarity (arcanePicture in blocks.js), sized as the picture would be.
// (2026-12-18, the owner: "Also too many missing icons in stores.") opts: { file (a wiki file the shop table names),
// product (what a blueprint makes), category }. The picture is the first of these that can be had: the game's picture
// of the thing (also in its form without /StoreItems/), of the curated stand-in, of what a blueprint makes, then the
// wiki's picture of a ware; none at all is the kind's glyph, never a broken picture (PantheonLabels.icon).
function itemPicture(id, size, label, opts) {
  const sz = size || 'm', row = id ? pictureArcaneRow(id) : null;
  if (row && typeof arcanePicture === 'function') {
    return el('span', { class: 'pic pic-' + sz + ' pic-arcane', role: 'img', 'aria-label': label || row.name || '', title: label || '' }, arcanePicture(row.entry, { s: 24, m: 48, l: 96, xl: 192 }[sz] || 48));
  }
  const ic = typeof PantheonLabels !== 'undefined' ? PantheonLabels.icon(id, opts) : { ids: id ? [id] : [], file: null, glyph: 'item' };
  const srcs = [];
  for (const x of ic.ids) { const u = PantheonPictures.pictureUrl(x); if (u && !srcs.includes(u)) srcs.push(u); }
  if (ic.file && !(typeof userSettings !== 'undefined' && userSettings && userSettings.wikiData === 'off')) srcs.push('/wikipic?file=' + pictureFileQuery(ic.file));
  return pictureChain(srcs, sz, label, ic.glyph);
}
function pictureFileQuery(file) { return encodeURIComponent(String(file)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()); }
// The kinds' glyphs for a thing with no picture (pantheon.css .pic-glyph).
const PICTURE_GLYPH = { blueprint: '\u25A6', mod: '\u25C6', arcane: '\u25CE', relic: '\u2B22', weapon: '\u2694', warframe: '\u25B2', resource: '\u25CF', cosmetic: '\u2726', key: '\u25C7', item: '\u25A1' };
function pictureGlyph(size, label, glyph) {
  const g = PICTURE_GLYPH[glyph] ? glyph : 'item';
  return el('span', { class: 'pic pic-none pic-glyph pic-' + size, role: 'img', 'aria-label': label || 'no picture', title: label || '', 'data-glyph': g, 'data-mark': PICTURE_GLYPH[g] });
}
// The first picture of srcs that loads; none: the glyph. A picture that could not be had right now (the helper busy,
// the picture host not answering, the wiki's pace) is asked for again a few times while it is on the page, so a busy
// moment does not leave a shop's tiles blank until the page is drawn again.
const PICTURE_RETRY_MS = [60000, 240000, 660000];
// The next try of a picture in its stand-in's place. (stability pass, 2026-12-18) The timer held the stand-in, and
// through the scope it shared with the picture's error handler the failed picture too, so a page closed with missing
// pictures stayed in memory until the last timer ran, up to 11 minutes: 60,000 DOM nodes and 4,000 listeners held
// after every window of a large account was closed. It holds the stand-in weakly now, and nothing else of the page.
function pictureLater(blank, list, size, label, glyph, n) {
  const ref = new WeakRef(blank);
  setTimeout(() => { const b = ref.deref(); if (b && b.isConnected) b.replaceWith(pictureChain(list, size, label, glyph, n + 1)); }, PICTURE_RETRY_MS[n]);
}
// (2026-12-19, walkthrough) The pictures that failed on this page, by address, kept for the page's life: the helper has
// none of a beast's claws, Lizzie or Yareli's board, and each view of Muninn asked for them again (404 after 404). A
// later picture skips them and shows the stand-in at once; the first view's retries (a busy moment) still try them,
// and one that loads then is taken off the list.
const PICTURE_FAILED = new Set();
function pictureFailedKnown(src) { return PICTURE_FAILED.has(String(src)); }
function pictureChain(srcs, size, label, glyph, attempt) {
  const all = (srcs || []).filter(Boolean), n = Number(attempt) || 0;
  const list = n ? all : all.filter(s => !PICTURE_FAILED.has(s));
  const giveUp = () => {
    const blank = pictureGlyph(size, label, glyph);
    if (list.length && n < PICTURE_RETRY_MS.length) pictureLater(blank, all, size, label, glyph, n);
    return blank;
  };
  if (!list.length) return giveUp();
  const img = el('img', { class: 'pic pic-' + size, src: list[0], alt: label || '', loading: 'lazy', decoding: 'async' });
  if (label) img.title = label;
  let at = 0;
  img.addEventListener('load', () => { PICTURE_FAILED.delete(list[at]); }, { once: true });
  img.addEventListener('error', function next() {
    PICTURE_FAILED.add(list[at]);
    at++;
    if (at < list.length) { img.src = list[at]; return; }
    img.removeEventListener('error', next);
    if (img.parentNode) img.replaceWith(giveUp());
  });
  return img;
}
// The catalogue row of an arcane by its id (any form of it), or null for anything else.
function pictureArcaneRow(id) {
  try {
    if (!id || typeof catalogueById === 'undefined' || !catalogueById || typeof PantheonWatch === 'undefined') return null;
    const row = PantheonWatch.rowOf(catalogueById, id);
    return row && row.category === 'Arcane' && row.entry ? row : null;
  } catch (e) { return null; }
}
// A core item picture: 'forma', 'catalyst', 'reactor', 'exilusWarframe', ... (PantheonPictures.ITEMS).
function coreItem(name, size, label) { return pictureImg(PantheonPictures.itemUrl(name), size || 's', label); }
// The polarity's own symbol, in the text colour around it (a CSS mask); nothing for no polarity.
function polaritySymbol(p, label) {
  if (!PantheonPictures.POLARITY_FILE[p]) return null;
  const name = label || (typeof PantheonCapacity !== 'undefined' ? PantheonCapacity.polarityName(p) : '');
  return el('span', { class: 'sym pol pol-' + p, role: 'img', 'aria-label': name, title: name });
}
// A damage type's icon alone, or as a chip with its name (and a value when given).
function damageIcon(type) {
  return PantheonPictures.damageUrl(type) ? el('span', { class: 'sym dmg dmg-' + type, role: 'img', 'aria-label': type, title: type }) : null;
}
function damageChip(type, value) {
  return el('span', { class: 'dmg-chip dmg-c-' + type }, damageIcon(type), el('span', {}, type), value == null ? null : el('b', {}, String(value)));
}
// Rank stars as on a mod card: lit to the rank, the rest unlit.
function rankStars(rank, max) {
  const n = Math.max(0, Math.min(Number(max) || 0, 10)), r = Math.max(0, Math.min(Number(rank) || 0, n));
  const box = el('span', { class: 'rank-stars', role: 'img', 'aria-label': 'rank ' + r + ' of ' + n });
  for (let i = 0; i < n; i++) box.append(el('img', { class: 'rank-star', src: PantheonPictures.starUrl(i < r), alt: '' }));
  return box;
}
