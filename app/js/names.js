// Pantheon: every game name carries its picture (plan 22, the owner's rule of 2026-11-27).
// named(thing) is the shared block: a small picture and the name together. decorateNames(root) goes through a piece
// of the page and puts that block in place of every bare game name in its text (sentences, notes, table cells,
// buttons), found by app/js/engine/names.js. startNames() keeps doing so as pages are drawn and redrawn, so no page
// has to remember. sweepBareNames() is the developer's list of names still written bare, and why.
// Needs dom.js, pictures.js, blocks.js, engine/names.js. Reads main.js's catalogue and wiki when they are there.
'use strict';

let namesIdx = null, namesKey = '';
// The index of names, rebuilt when the game data or the ability table changes.
function namesIndex() {
  let cat = null, abil = null, build = '';
  try { cat = catalogue; build = String(catalogueBuild); } catch (e) { cat = null; }
  try { abil = wiki && wiki.abilities && wiki.abilities.abilities; } catch (e) { abil = null; }
  const key = build + '|' + (cat ? cat.length : 0) + '|' + (abil ? 1 : 0);
  if (namesIdx && key === namesKey) return namesIdx;
  const B = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks : null;
  const abilities = [];
  for (const a of (Array.isArray(abil) ? abil : abil ? Object.values(abil) : [])) if (a && (a.name || a.page) && a.id) abilities.push({ name: a.name || a.page, id: a.id });
  let places = [];
  try { places = [...new Set(((gameFiles && gameFiles.ExportRegions && gameFiles.ExportRegions.ExportRegions) || []).map(r => r && r.systemName).filter(Boolean))]; } catch (e) { places = []; }
  namesIdx = PantheonNames.build({
    catalogue: cat || [], abilities, places,
    factions: B ? B.FACTION_EMBLEM : [],
    syndicates: B && B.SYNDICATE_NAMES ? B.SYNDICATE_NAMES : []
  });
  namesKey = key;
  return namesIdx;
}

// The small picture for an index entry (always something of the same size, so rows stay level).
function namedPicture(entry, size) {
  const s = size || 't', B = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks : null;
  if (!entry) return pictureBlank(s, '');
  if (entry.kind === 'damage') return damageIcon(entry.name) || pictureBlank(s, '');
  let id = entry.id;
  if (entry.kind === 'faction' && B) id = B.factionEmblemId(entry.name);
  if (entry.kind === 'enemy' && B) id = B.factionEmblemId(entry.faction);
  if (entry.kind === 'syndicate' && B) id = B.syndicateEmblemId(entry.name);
  // (s52) Credits and Platinum: the wiki's icon, through the helper's kept copy; nothing with the wiki switched off.
  if (!id && entry.file) return typeof userSettings !== 'undefined' && userSettings && userSettings.wikiData === 'off' ? pictureBlank(s, '') : pictureImg('/wikipic?file=' + encodeURIComponent(entry.file), s, '');
  return itemPicture(id, s, '');
}

// The shared block. thing: a game id ('/Lotus/...'), a name, or { id, name } / { damage } / { faction } / { syndicate }.
// opts: { name (the words to show when they differ from the thing's own name), size ('t' text size, 's', 'm') }.
function named(thing, opts) {
  const o = opts || {}, idx = namesIndex();
  let entry = null, label = o.name || '';
  if (thing && typeof thing === 'object') {
    if (thing.damage) entry = { kind: 'damage', name: thing.damage };
    else if (thing.faction) entry = { kind: 'faction', name: thing.faction };
    else if (thing.syndicate) entry = { kind: 'syndicate', name: thing.syndicate };
    else if (thing.id) entry = { kind: 'item', id: thing.id, name: thing.name || '' };
    else if (thing.name) entry = PantheonNames.lookup(idx, thing.name) || { kind: 'none', name: thing.name };
  } else if (typeof thing === 'string' && /^\/Lotus\//.test(thing)) {
    let name = '';
    try { const row = catalogue && catalogue.find(r => r.id === thing); if (row) name = PantheonNames.tidy(row.name); } catch (e) { /* no catalogue yet */ }
    entry = { kind: 'item', id: thing, name };
  } else if (typeof thing === 'string') entry = PantheonNames.lookup(idx, thing) || { kind: 'none', name: thing };
  if (!entry) return el('span', { class: 'named' }, label);
  return el('span', { class: 'named named-' + entry.kind }, namedPicture(entry.kind === 'none' ? null : entry, o.size), label || entry.name);
}

// A sentence with its names decorated: plain pieces and named() blocks, ready to hand to el() as children.
function namedText(text) {
  return PantheonNames.split(namesIndex(), text).map(p => (p.entry ? el('span', { class: 'named named-' + p.entry.kind }, namedPicture(p.entry), p.text) : p.text));
}

// Places whose text is left alone: controls that cannot hold a picture, Pantheon's own chrome, and blocks that
// already show the thing's picture as part of themselves.
const NAMES_LEAVE = 'script, style, select, option, textarea, input, code, pre, h1, svg, title, .named, .no-names, [data-names="off"], ' +
  '.modcard, .arcane-card, .shard-card, .sp-card, .dmg-chip, .badge, .topbar .tabs, .side-menu, .status-strip, .brand, .subtabs, .myth-note, .theme-option';
const NAMES_PICTURE = 'img, .pic, .sym, .badge, .named, .modcard, .shard, .arcane-card';
const namesSeen = new WeakSet();

// True when the name that opens this text already has its picture right before it (a tile, a chip, a card title).
function namesPictureBefore(node) {
  const isPic = e => !!(e && e.nodeType === 1 && e.matches(NAMES_PICTURE));
  let prev = node.previousSibling;
  while (prev && prev.nodeType === 3 && !prev.data.trim()) prev = prev.previousSibling;
  if (isPic(prev)) return true;
  const p = node.parentElement;
  if (prev || !p || !/^(SPAN|B|STRONG|A|EM|LABEL|SMALL|DIV|H2|H3|H4)$/.test(p.tagName)) return false;
  // The text is the first thing in its own little box, and the box comes right after a picture.
  let before = p.previousElementSibling;
  if (isPic(before)) return true;
  // ...or the box sits in a text column beside the picture (picture, then a column of name and kind).
  const g = p.parentElement;
  return !!(g && !p.previousElementSibling && isPic(g.previousElementSibling));
}

// Puts named blocks in place of the bare game names under root. Returns how many it placed.
function decorateNames(root) {
  const idx = namesIndex();
  if (!root || !idx || idx.size < 50) return 0;   // no game data yet: nothing to name
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (namesSeen.has(n) || n.data.length < 3 || !/[A-Z0-9]/.test(n.data)) continue;
    const p = n.parentElement;
    if (!p || p.closest(NAMES_LEAVE)) continue;
    nodes.push(n);
  }
  let placed = 0;
  for (const n of nodes) {
    namesSeen.add(n);
    let hits = PantheonNames.find(idx, n.data);
    if (!hits.length) continue;
    // A name that opens the text and already has its picture before it is left as it is.
    if (!n.data.slice(0, hits[0].start).trim() && namesPictureBefore(n)) hits = hits.slice(1);
    if (!hits.length) continue;
    const pieces = [];
    let at = 0;
    for (const h of hits) {
      if (h.start > at) pieces.push(document.createTextNode(n.data.slice(at, h.start)));
      pieces.push(el('span', { class: 'named named-' + h.entry.kind }, namedPicture(h.entry), n.data.slice(h.start, h.end)));
      at = h.end;
      placed++;
    }
    if (at < n.data.length) pieces.push(document.createTextNode(n.data.slice(at)));
    for (const piece of pieces) if (piece.nodeType === 3) namesSeen.add(piece);
    n.replaceWith(...pieces);
  }
  return placed;
}

// Keeps the whole page decorated: once now, then whenever something is drawn. Called once by main.js.
let namesWatch = null;
function startNames() {
  if (namesWatch || typeof MutationObserver === 'undefined') return;
  let waiting = false, lastKey = '';
  const pending = new Set();
  const run = () => {
    waiting = false;
    const idx = namesIndex();
    if (namesKey !== lastKey) { lastKey = namesKey; pending.clear(); if (idx.size >= 50) decorateNames(document.body); return; }   // new game data: the whole page again
    const roots = [...pending]; pending.clear();
    for (const r of roots) if (r.isConnected) decorateNames(r);
  };
  const ask = () => { if (!waiting) { waiting = true; setTimeout(run, 30); } };   // (a timer, not an animation frame: frames stop while the window is hidden)
  namesWatch = new MutationObserver(list => {
    for (const m of list) {
      if (m.type === 'characterData') { if (m.target.parentElement && !m.target.parentElement.closest('.named')) { namesSeen.delete(m.target); pending.add(m.target.parentElement); } continue; }
      for (const node of m.addedNodes) {
        if (node.nodeType === 1) { if (!node.classList.contains('named') && !node.classList.contains('pic')) pending.add(node); }
        else if (node.nodeType === 3 && node.parentElement && !namesSeen.has(node)) pending.add(node.parentElement);
      }
    }
    if (pending.size) ask();
  });
  namesWatch.observe(document.body, { childList: true, subtree: true, characterData: true });
  // The game data arrives after the first pages are drawn: look again when it has.
  // (0.1.89) Not while Pantheon is not in use (PantheonActive): new nodes are still seen by the watch above.
  PantheonActive.every(1500, () => { namesIndex(); if (namesKey !== lastKey) ask(); });
  ask();
}

// For developers (the sweep of plan 22): every game name still written bare under root, with the reason, and the
// named blocks whose picture could not be had. Run in the page's console or by a test script, page by page.
function sweepBareNames(root) {
  const idx = namesIndex(), out = { bare: [], noPicture: [], named: 0 };
  const base = root || document.getElementById('main') || document.body;
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT, null);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const p = n.parentElement;
    if (!p || p.closest('.named, script, style, svg')) continue;
    const hits = PantheonNames.find(idx, n.data);
    if (!hits.length) continue;
    const leave = p.closest(NAMES_LEAVE);
    hits.forEach((h, i) => {
      // Has its picture before it; a count may stand between the two ("33 Ã— Insignia" on a chip).
      if (i === 0 && PantheonNames.onlyCount(n.data.slice(0, h.start)) && namesPictureBefore(n)) return;
      if (leave && leave.matches('.modcard, .arcane-card, .shard-card, .sp-card, .dmg-chip, .badge')) return;   // the block shows the picture itself
      out.bare.push({ name: h.entry.name, kind: h.entry.kind, why: leave ? 'in ' + (leave.tagName.toLowerCase() + (leave.className ? '.' + String(leave.className).split(' ')[0] : '')) : 'not decorated', text: n.data.trim().slice(0, 80) });
    });
  }
  for (const b of base.querySelectorAll('.named')) { out.named++; if (b.querySelector('.pic-none')) out.noPicture.push(b.textContent); }
  return out;
}
