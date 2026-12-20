// The game's INVENTORY / MODS screen as Muninn's Mods and Rivens tab (s57, the owner: "Work on the in-game mod screen,
// then do rivens"; seen in the running game on 2026-12-06: pantheon-notes/design/mods-in-game.md, captures in
// mods-compare/). Pantheon fuses, transmutes, sells and dissolves nothing: the game's five panels are words.
//
// The screen: the five panels (FUSION, TRANSMUTE, SELL, DISSOLVE, AYATAN TREASURES); the counts line (TOTAL,
// DUPLICATES, RIVENS); SEARCH..., the 21 kind tabs with the open one's name over them, SORT BY; three rows of compact
// cards that scroll sideways (each with its count, drain and polarity, and rank dots), a card pointed at grows into its
// open card; FILTER (show maxed, rarity, polarity). The Riven tab lists the veiled Rivens by kind with their count, then
// each Riven by its game name (the weapon's, then the Riven's own) with its stats at its rank, as the game's open card shows them.
// Reads: the account (account.mods, account.rivens), the game data's mod entries (gameScreenRow), PantheonRiven.
// Uses blocks.js (modCard, cardFloat), game-screens.js (gameScreenState, gameScreenRow) and dom.js's el().
'use strict';

// The game's kind tabs, in its order (read off the screen's hover names).
// (Index plan step 2) The one list, in the engine's kind tree (PantheonKinds.MOD_TABS), so Mimir's mod filters match.
const GM_TABS = PantheonKinds.MOD_TABS;
// SORT BY, in the game's order. RECENT: newest first, by when the newest copy at that rank was got (the time in its
// ItemId or its stack's LastAdded; the groups and their order match the game's, 2026-12-06; cards got at the same
// moment are by name here, in an order of the game's own there). PRICE: what a card sells for, lowest first (gmPrice).
const GM_SORTS = [['recent', 'RECENT'], ['rarity', 'RARITY'], ['price', 'PRICE'], ['name', 'NAME'], ['polarity', 'POLARITY'],
  ['type', 'TYPE'], ['rank', 'RANK'], ['duplicates', 'DUPLICATES']];
// FILTER MODS' GAME MODE (seen in the game, 2026-12-06): UNIVERSAL shows every mod; ONLY COOPERATIVE leaves out the
// Conclave-only ones; ONLY CONCLAVE shows the mods Conclave takes, the game's two marks before their names: a diamond
// for one usable in both modes (Agile Aim), crossed swords for one usable only in Conclave (Blind Shot). Which is
// which: the wiki's mod data (tools/data/update_conclave.py; checked against the game's counts under each mode, within
// one copy). The counts line and the tabs follow the mode, as in the game (empty tabs are left out).
const GM_MODES = [['universal', 'UNIVERSAL'], ['coop', 'ONLY COOPERATIVE'], ['conclave', 'ONLY CONCLAVE']];
const GM_CONCLAVE = { both: new Set(), only: new Set(), read: false };
function gmUseConclave(d) { GM_CONCLAVE.both = new Set((d && d.both) || []); GM_CONCLAVE.only = new Set((d && d.only) || []); GM_CONCLAVE.read = !!d; }
// 'both', 'only' or '' for a card (without the wiki's file: DE's /PvPMods/ folder counts as 'both').
function gmConclave(x) {
  const t = String(x.type || '');
  if (x.kind === 'riven' || x.kind === 'veiled') return '';
  if (GM_CONCLAVE.only.has(t)) return 'only';
  if (GM_CONCLAVE.both.has(t) || (!GM_CONCLAVE.read && /\/PvPMods\//.test(t))) return 'both';
  return '';
}
const GM_MARK = { both: '◆', only: '⚔' };
function gmModeFits(x, mode) { const c = gmConclave(x); return !mode || mode === 'universal' || (mode === 'coop' ? c !== 'only' : !!c); }
// What a card sells for in credits (wiki, Mod, Selling, read 2026-12-06): the rarity's price at rank 0 and 75% of the
// credits fusing it cost (base x (2^rank - 1)), so Common rank 1 = 200 + 0.75 x 483 = 562. A Riven (which cannot be
// sold) counts as Rare, as the game's PRICE sort places one (the Grimoire Riven among the rank-0 Rare Canticles).
const GM_PRICE = { COMMON: [200, 483], UNCOMMON: [500, 966], RARE: [1000, 1449], RIVEN: [1000, 1449], LEGENDARY: [3000, 1932] };
function gmPrice(x) { const p = GM_PRICE[x.rarity] || GM_PRICE.COMMON; return Math.round(p[0] + 0.75 * p[1] * (Math.pow(2, x.rank || 0) - 1)); }
// (normalise, 2026-12-19) Rarity order and polarity names from the shared vocabulary (PantheonVocab). This list's
// filter has always read "Aura" for AP_ANY (the polarity aura mods carry); the vocabulary's name is "Any".
const GM_RARITY = PantheonVocab.map('rarity', 'order');
const GM_POLARITY = Object.assign(PantheonVocab.map('polarity', 'name', e => e.pickable), { AP_ANY: 'Aura' });

// The kinds a mod is listed under (the game's tabs): the engine's one rule (PantheonKinds.modTabs, engine/kinds.js).
function gmKinds(e, type) { return PantheonKinds.modTabs(e, type); }

// A Riven's name as the game gives it: PantheonRiven.name (the rule and where it was checked are there).
function gmRivenName(r, entries) { return typeof PantheonRiven !== 'undefined' && PantheonRiven.name ? PantheonRiven.name(r, entries) : ''; }
// A Riven's stats as its open card writes them, at its rank: [{ text, curse }] ("+9.2% Fire Rate").
function gmRivenStats(r, entries) {
  if (typeof PantheonRiven === 'undefined') return [];
  const by = new Map((entries || []).map(e => [e.tag, e]));
  return PantheonRiven.decode(r, entries, r.rank || 0).map(s => {
    const lt = by.get(s.tag) && by.get(s.tag).upgradeValues && by.get(s.tag).upgradeValues[0] ? by.get(s.tag).upgradeValues[0].locTag : '';
    // (s57) the spliced stat (one only splicing gives) is marked, and named so when pointed at
    // (2026-12-18) what the owner's screenshots are still to confirm (Ammo Efficiency's sign)
    return { tag: s.tag, text: PantheonRiven.display(lt, s.value) + ' ' + PantheonRiven.label(lt), curse: s.curse, spliced: !s.curse && PantheonRiven.SPLICED_TAGS && PantheonRiven.SPLICED_TAGS.includes(s.tag),
      confirm: PantheonRiven.toConfirm ? PantheonRiven.toConfirm(s.tag) : '' };
  });
}
// (2026-12-18, the owner: "proposal accepted") What a Riven could be spliced into with a Riven Splicer, from the two
// traits it holds (PantheonRiven.splicesFor): "Viral (Toxin + Cold)". Empty when it holds a spliced trait.
function gmRivenSplices(r, entries) {
  if (typeof PantheonRiven === 'undefined' || !PantheonRiven.splicesFor) return [];
  const by = new Map((entries || []).map(e => [e.tag, e]));
  const name = t => { const e = by.get(t); return e && e.upgradeValues && e.upgradeValues[0] ? PantheonRiven.label(e.upgradeValues[0].locTag).trim() : t; };
  return PantheonRiven.splicesFor(r, entries).map(x => name(x.tag) + ' (' + name(x.from[0]) + ' + ' + name(x.from[1]) + ')');
}
// The weapon tab a Riven is listed under too, by its type, as in the game (Rivens among the SECONDARY tab's mods, the
// veiled "Archgun Riven Mod" under ARCHGUN, 2026-12-06). A companion weapon's is under RIVEN only (not seen).
const GM_RIVEN_TAB = { LotusRifleRandomModRare: 'PRIMARY', LotusShotgunRandomModRare: 'PRIMARY', LotusPistolRandomModRare: 'SECONDARY', LotusModularPistolRandomModRare: 'SECONDARY',
  PlayerMeleeWeaponRandomModRare: 'MELEE', LotusModularMeleeRandomModRare: 'MELEE', LotusArchgunRandomModRare: 'ARCHGUN' };
function gmRivenKinds(itemType, compat) {
  const k = new Set(['RIVEN']), tab = GM_RIVEN_TAB[String(itemType || '').split('/').pop()];
  if (tab) k.add(tab);
  // (a Grimoire Riven is under TOME too, as the game's TOME tab shows it among the Canticles)
  if (/\/Grimoire\//.test(String(compat || ''))) k.add('TOME');
  return k;
}
// The veiled kinds' names as the game writes them ("Melee Riven Mod"), by the Riven type's last part.
const GM_VEILED = { LotusRifleRandomModRare: 'Rifle Riven Mod', LotusShotgunRandomModRare: 'Shotgun Riven Mod', LotusPistolRandomModRare: 'Pistol Riven Mod',
  PlayerMeleeWeaponRandomModRare: 'Melee Riven Mod', LotusModularPistolRandomModRare: 'Kitgun Riven Mod', LotusModularMeleeRandomModRare: 'Zaw Riven Mod',
  LotusArchgunRandomModRare: 'Archgun Riven Mod', LotusPetRandomModRare: 'Companion Weapon Riven Mod' };

// Every card the screen can show: [{ key, kind: 'mod' | 'plain' | 'riven' | 'veiled', name, entry, type, copies, rank,
// max, rarity, polarity, kinds, added, riven }]. A mod is a card for each of its groups (account.js): the unranked
// stack, and the copies with their own ItemId at each rank, as in the game (a Canticle's unranked copies and one at
// rank 3 are two cards). Stickers (DE's /Upgrades/Stickers/) are not on the game's Mods screen, though its TOTAL seems
// to count them (Pantheon's TOTAL is much nearer the game's with them, 2026-12-06).
// (Wave G [58]) Before selling or dissolving: the mods your saved builds use, the ones held once first.
function gmGuard(mods) {
  if (typeof guardContext !== 'function') return null;
  const ctx = guardContext(() => { if (typeof current !== 'undefined' && typeof show === 'function') show(current); }), used = ctx.modsInUse;
  const rows = mods.filter(m => used[m.type] && used[m.type].length).map(m => ({ m, name: (gameScreenRow(m.type) || {}).name || m.name || PantheonLabels.name(m.type), builds: used[m.type] }));
  if (!rows.length) return null;
  const last = rows.filter(x => x.m.copies <= 1).sort((a, b) => a.name.localeCompare(b.name));
  return el('p', { class: last.length ? 'lo-message guard-note gm-guard' : 'dim guard-note gm-guard', role: 'note', 'data-guard-mods': String(last.length) },
    (last.length ? '⚠ Before you sell or dissolve: ' + last.length + ' mod' + PantheonFormat.s(last.length) + ' your saved builds use ' + PantheonFormat.word(last.length, 'is', 'are') + ' held only once (' + last.slice(0, 8).map(x => x.name).join(', ') + (last.length > 8 ? ' and more' : '') + '). ' : '')
      + rows.length + PantheonFormat.word(rows.length, ' of your mods is', ' of your mods are') + ' in saved builds; keep at least one copy of each. ' + PantheonGuard.step('dissolve').loses);
}
// (2026-12-20, Mods tab pass) The cards' list is kept per account and catalogue (both are made anew when read again,
// never changed in place), so a redraw, a tab click or a filter only filters it. Shared and read-only: gmView sorts a
// copy.
const GM_ITEMS_KEPT = new WeakMap();
function gmItems() {
  if (!account || typeof account !== 'object') return gmItemsNow();
  const cat = typeof catalogueById !== 'undefined' && catalogueById && typeof catalogueById === 'object' ? catalogueById : null;
  const kept = GM_ITEMS_KEPT.get(account);
  if (kept && kept.cat === cat) return kept.items;
  const items = gmItemsNow();
  GM_ITEMS_KEPT.set(account, { cat, items });
  return items;
}
function gmItemsNow() {
  const out = [];
  for (const m of (account && account.mods) || []) {
    if (m.kind !== 'Mod' || /\/Upgrades\/Stickers\//.test(String(m.type))) continue;
    for (const g of m.groups || [{ rank: m.bestRank || 0, count: m.copies, added: 0, stack: false }]) gmModCard(out, m, g.rank, g.count, g.added, g.stack, g.installed);
  }
  return gmRivenCards(out);
}
function gmModCard(out, m, rank, copies, added, stack, installed) {
  const key = m.type + ':' + rank + (stack ? ':stack' : installed ? ':installed' : '');
  // (the mod's own copies and best rank, whatever the card: the DUPLICATES and INCOMPLETE tabs go by the mod)
  const total = m.copies, best = m.bestRank;
  const row = gameScreenRow(m.type), e = row && row.entry;
  // (A mod DE's export does not list, as some stances and old mods were not on 2026-12-06: still counted, its
  // kind from its game path, drawn as a plain card with its name.)
  if (!e) {
    const p = String(m.type), kinds = new Set(/\/MeleeTrees\//.test(p) ? ['STANCE'] : /\/SentinelPrecepts\//.test(p) ? ['ROBOTIC'] : /\/Mods\/Warframe\//.test(p) ? ['WARFRAME'] : []);
    out.push({ key, kind: 'plain', name: String(m.name).replace(/ \(guessed: [^)]*\)$/, ''), entry: null, type: m.type, copies, rank, max: 0, rarity: '', polarity: '', kinds, added, installed: !!installed, total, best });
    return;
  }
  const max = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.maxRank(e) : Number(e.fusionLimit) || 0;
  out.push({ key, kind: 'mod', name: m.name, entry: e, type: m.type, copies, rank, max, rarity: e.rarity || '', polarity: e.polarity || '', kinds: gmKinds(e, m.type), added, installed: !!installed, total, best });
}
function gmRivenCards(out) {
  // Rivens: the veiled ones by kind with their count, then each one by its name.
  const veiled = new Map();
  for (const r of (account && account.rivens) || []) {
    const row = gameScreenRow(r.itemType), e = row && row.entry;
    // A veiled Riven whose challenge is under way is a card of its own in the game, among the named ones by name (an
    // "Archgun Riven Mod" among the A and B weapons, seen 2026-12-06); the untouched ones are the stacks below.
    if (r.veiled) { const k = String(r.itemType).split('/').pop();
      out.push({ key: 'veiled:' + (r.id || k + out.length), kind: 'veiled', name: GM_VEILED[k] || (row && row.name) || 'Riven Mod', entry: e, type: r.itemType, copies: 1, rank: 0, max: 0, rarity: 'RIVEN', polarity: '', kinds: gmRivenKinds(r.itemType), challenges: r.challenge ? [r.challenge] : [], added: r.added || 0 });
      continue; }
    const entries = e && e.upgradeEntries;
    // (the weapon's name as the game writes it, without the " Base" the account's name for its base item ends in)
    const weapon = String(r.weapon || '').replace(/ \(guessed: [^)]*\)$/, '').replace(/ Base$/, '');
    const name = (weapon + ' ' + gmRivenName(r, entries)).trim();
    const kinds = gmRivenKinds(r.itemType, r.compat);
    out.push({ key: 'riven:' + (r.id || name), kind: 'riven', name, entry: e, type: r.itemType, copies: 1, rank: r.rank || 0, max: 8, rarity: 'RIVEN', polarity: r.polarity || '', kinds, riven: r, stats: gmRivenStats(r, entries), splices: gmRivenSplices(r, entries), added: r.added || 0 });
  }
  // (the veiled Rivens no challenge has been taken on yet: stacks in the account, PantheonAccount's veiledRivens)
  for (const v of (account && account.veiledRivens) || []) {
    const k = String(v.itemType).split('/').pop(), row = gameScreenRow(v.itemType);
    const w = veiled.get(k) || { key: 'veiled:' + k, kind: 'veiled', name: GM_VEILED[k] || (row && row.name) || 'Riven Mod', entry: row && row.entry, type: v.itemType, copies: 0, rank: 0, max: 0, rarity: 'RIVEN', polarity: '', kinds: gmRivenKinds(v.itemType), challenges: [], added: 0 };
    w.copies += Number(v.count) || 0; w.added = Math.max(w.added, Number(v.added) || 0); veiled.set(k, w);
  }
  return [...veiled.values()].sort((a, b) => b.copies - a.copies).concat(out);
}

// What the open tab, the search, the filter and the sort leave, in order.
// The open tab's test and the rest (the search, the filter panel, the game mode) apart, so the tabs' counts take one pass.
function gmFilter(s) {
  const words = String(s.words || '').toLowerCase().split(/\s+/).filter(Boolean);
  // (DUPLICATES: every card of a mod with more than one copy, a lone card of 1 too; INCOMPLETE: every card of a mod with
  // no copy at its top rank, as the game's tabs, 2026-12-06)
  const tabFit = (x, tab) => tab === 'ALL' || (tab === 'DUPLICATES' ? (x.kind === 'mod' || x.kind === 'plain') && (x.total || x.copies) > 1
    : tab === 'INCOMPLETE' ? x.kind === 'mod' && (x.best == null ? x.rank : x.best) < x.max : x.kinds.has(tab));
  const rest = x => (s.showMaxed !== false || x.kind !== 'mod' || x.rank < x.max)
    && (!s.rarity || s.rarity === 'all' || x.rarity === s.rarity)
    && (!s.polarity || s.polarity === 'all' || x.polarity === s.polarity)
    && gmModeFits(x, s.mode)
    && words.every(w => x.name.toLowerCase().includes(w) || (x.stats || []).some(t => t.text.toLowerCase().includes(w)));
  return { tabFit, rest };
}
// How many cards each kind tab holds under the filter panel and game mode (not the search), as gmView counts them.
function gmTabCounts(items, s) {
  const f = gmFilter(Object.assign({}, s, { words: '' })), n = {};
  for (const t of GM_TABS) n[t] = 0;
  for (const x of items) if (f.rest(x)) for (const t of GM_TABS) if (f.tabFit(x, t)) n[t]++;
  return n;
}
function gmView(items, s) {
  const f = gmFilter(s), fit = x => f.tabFit(x, s.tab) && f.rest(x);
  const by = {
    recent: (a, b) => (b.added || 0) - (a.added || 0),
    price: (a, b) => gmPrice(a) - gmPrice(b),
    rarity: (a, b) => (GM_RARITY[b.rarity] || 5) - (GM_RARITY[a.rarity] || 5),
    name: () => 0,
    polarity: (a, b) => String(a.polarity).localeCompare(String(b.polarity)),
    type: (a, b) => [...a.kinds][0].localeCompare([...b.kinds][0]),
    rank: (a, b) => b.rank - a.rank,
    duplicates: (a, b) => b.copies - a.copies
  }[s.sort] || ((a, b) => b.copies - a.copies);
  return items.filter(fit).sort((a, b) => by(a, b) || a.name.localeCompare(b.name) || a.rank - b.rank);
}

// A compact card: the mod's card at its best rank with the count over it; a Riven's own face (its name, rank, MR);
// pointed at, the open card.
function gmCard(x) {
  const count = el('span', { class: 'gm-count', title: x.copies.toLocaleString(PantheonFormat.locale()) + ' owned' }, '⧉ ' + x.copies.toLocaleString(PantheonFormat.locale()));
  let face;
  // (a Conclave mod's name has the game's mark before it: a diamond, or crossed swords for Conclave only)
  const shownName = (GM_MARK[gmConclave(x)] || '') + x.name;
  // (s57) a spliced Riven wears the game's ice crystals over its frame (cut from a capture of the game's Mods screen)
  const spliced = x.kind === 'riven' && x.stats && x.stats.some(t => t.spliced);
  if (x.kind === 'mod') { face = modCard(x.entry, x.rank, { compact: true, width: 128, name: shownName }); face.removeAttribute('title'); }
  else if (x.kind === 'plain') face = el('div', { class: 'gm-plain-face' }, el('span', {}, x.name));
  else face = gmRivenCard(x, spliced, true);
  const node = el('div', { class: 'gm-card gm-' + x.kind + (x.kind === 'mod' && x.rank >= x.max && x.max > 0 ? ' maxed' : ''), role: 'listitem', tabindex: '0',
    'aria-label': x.name + ', ' + x.copies + ' owned' + (x.installed ? ', installed in a build' : '') + (x.kind === 'mod' ? ', rank ' + x.rank + ' of ' + x.max : '') + (x.stats ? ': ' + x.stats.map(t => t.text).join(', ') : '') }, face, count,
    // (the game's mark under a card: that copy is installed in a build)
    x.installed ? el('span', { class: 'gm-installed', title: 'Installed in a build', 'aria-hidden': 'true' }) : null);
  cardFloat.attach(node, () => {
    if (x.kind === 'mod') return modCard(x.entry, x.rank, { width: 200, name: shownName });
    if (x.kind === 'plain') return el('div', { class: 'gm-riven-open gm-plain-open' }, el('div', { class: 'gm-riven-open-name' }, x.name), el('div', { class: 'gm-riven-line' }, x.copies.toLocaleString(PantheonFormat.locale()) + ' owned'),
      el('div', { class: 'gm-riven-foot' }, 'Not in DE\'s game data: its card cannot be drawn.'));
    return gmRivenCard(x, spliced, false);
  });
  return node;
}

// (s57, the owner: "the spliced riven border sucks ... improve the fidelity of the riven mod card borders, both normal
// and spliced") A Riven card as the game draws it: the game's own Riven frame (core/riven-card-frame.png, cut from the
// wiki's File:RifleRivenMod.png with its window, "???" and rank stars taken out, its crest from RivenFrameTop.png), the
// art and words in its window, the drain tab, the MR bar and the rank stars. A spliced Riven wears the ice of the wiki's
// File:SplicedRivenExample.png over the frame (it shimmers in the game). Compact: the card folded to its top, a little
// of its walls and its bottom, as the game's grid shows it. The frame is drawn at 310 x 400 and zoomed to size.
function gmRivenCard(x, spliced, compact) {
  const r = x.riven || {}, veiled = x.kind === 'veiled';
  const img = (cls, file) => el('img', { class: cls, src: pictureStamp('/img/core/' + file), alt: '', draggable: 'false' });
  const art = typeof PantheonPictures !== 'undefined' && x.entry ? PantheonPictures.pictureUrl(x.entry.uniqueName) : null;
  const lines = veiled
    ? [el('div', { class: 'gm-rc-line' }, x.challenges.length ? 'Challenge: ' + (x.challenges[0].progress || 0) + ' / ' + (x.challenges[0].required || '?') + (x.challenges[0].progress >= x.challenges[0].required ? ' · ready to unveil' : '') : x.copies.toLocaleString(PantheonFormat.locale()) + ' veiled, no challenge taken on yet')]
    : (x.stats || []).map(t => el('div', { class: 'gm-rc-line' + (t.curse ? ' curse' : '') + (t.spliced ? ' spliced' : ''), title: t.spliced ? 'Spliced: a stat only a Riven Splicer gives (locked)' + (t.confirm ? '. ' + t.confirm : '') : (t.confirm || null) },
      // (s57, the owner: "Add the padlock") the spliced stat with a padlock before it, as the wiki's spliced Riven shows it
      t.spliced ? el('span', { class: 'gm-stat-lock', 'aria-label': 'Locked, spliced: ' }) : null, t.text));
  const words = compact ? el('span', { class: 'gm-rc-name' }, x.name) : el('div', { class: 'gm-rc-words' }, el('div', { class: 'gm-rc-name' }, x.name), ...lines);
  const pic = art ? el('img', { class: 'gm-rc-art', src: art, alt: '', loading: 'lazy', decoding: 'async', draggable: 'false' }) : null;
  if (pic) pic.addEventListener('error', () => pic.remove(), { once: true });
  return el('div', { class: 'gm-rc ' + (compact ? 'gm-rc-compact' : 'gm-rc-open') + (veiled ? ' veiled' : '') + (spliced ? ' spliced' : ''), 'aria-description': veiled ? null : 'Rank ' + (x.rank || 0) + ' of 8' + ((x.splices || []).length ? '\nA Riven Splicer could make: ' + x.splices.join(', ') : '') },
    el('div', { class: 'gm-rc-win' }, pic, words),
    img('gm-rc-frame', compact ? 'riven-card-compact.png' : 'riven-card-frame.png'),
    spliced ? img('gm-rc-ice', compact ? 'riven-ice-compact.png' : 'riven-ice.png') : null,
    // top right, as the game's card: its drain (10 at rank 0, one more a rank) and polarity; a veiled one "???"
    el('span', { class: 'gm-rc-drain' }, veiled ? '???' : String(10 + (x.rank || 0)), !veiled && typeof polaritySymbol === 'function' ? polaritySymbol(x.polarity) : null),
    compact ? null : el('div', { class: 'gm-rc-bar' }, ...(veiled ? [el('span', { class: 'mid' }, 'VEILED')]
      : [el('span', {}, 'MR ' + (r.mr == null ? '?' : r.mr)), el('span', { title: (r.rerolls || 0) + ' rerolls' }, '↻ ' + (r.rerolls || 0))])),
    el('span', { class: 'gm-rc-stars', 'aria-hidden': 'true' }, ...Array.from({ length: 8 }, (_, i) => el('i', { class: i < (x.rank || 0) ? 'on' : null }))));
}

function modsScreen(redraw) {
  if (!account || typeof gameScreenRow !== 'function') return el('p', { class: 'dim' }, 'The Mods screen shows once your account and the game\'s data are loaded.');
  const s = gameScreenState.mods || (gameScreenState.mods = { tab: 'ALL', words: '', sort: 'duplicates', showMaxed: true, rarity: 'all', polarity: 'all', mode: 'universal', filter: false });
  const items = gmItems();
  // The game's TOTAL counts every mod and every Riven (within a few tenths of a percent of the game's, from an account
  // file read a little earlier, 2026-12-06); DUPLICATES every copy past the first of a mod, whatever its ranks (a
  // little under the game's: its exact rule is not known).
  // (under a GAME MODE the counts are the mode's, as in the game: Rivens are not Conclave's)
  const mods = ((account && account.mods) || []).filter(m => m.kind === 'Mod' && gmModeFits({ type: m.type, kind: 'mod' }, s.mode));
  const held = ((account && account.rivens) || []).length, rivens = s.mode === 'conclave' ? 0 : held, cap = account && account.rivenCapacity;
  const total = mods.reduce((t, m) => t + m.copies, 0) + rivens, dupes = mods.reduce((t, m) => t + Math.max(0, m.copies - 1), 0);
  // three rows of cards that scroll sideways, more drawn as they are scrolled (the game's way)
  const grid = el('div', { class: 'gm-grid', role: 'list', 'aria-label': 'Mods' });
  // (2026-12-20, Mods tab pass) A draw puts the first 30 cards (more than the 24 a wide grid shows) on the page at once
  // and the rest of the first 90 when the browser is next idle: they go on at the grid's far end, so the scroll and
  // the focused card stay where they are. The search and the filters go by the whole list, drawn or not.
  const FIRST = 30, BATCH = 90;
  let shown = [], drawn = 0, fills = 0;
  const more = (n = BATCH) => { const next = shown.slice(drawn, drawn + n); drawn += next.length; grid.append(...next.map(gmCard)); };
  const idle = f => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 400 }) : setTimeout(f, 30));
  const fill = () => { const mine = ++fills; idle(() => { if (mine === fills && drawn < BATCH) more(BATCH - drawn); }); };
  const draw = () => { shown = gmView(items, s); drawn = 0; grid.replaceChildren(); if (!shown.length) grid.append(el('p', { class: 'gsf-none' }, 'Nothing here.')); else { more(FIRST); fill(); } grid.scrollLeft = 0; };
  grid.addEventListener('scroll', () => { if (drawn < shown.length && grid.scrollLeft + grid.clientWidth > grid.scrollWidth - 400) more(); });
  grid.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { grid.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
  const tabName = el('div', { class: 'gm-tab-name' }, s.tab);
  // (under ONLY COOPERATIVE or ONLY CONCLAVE the game shows only the tabs that have mods)
  const counts = gmTabCounts(items, s);
  if (s.mode && s.mode !== 'universal' && s.tab !== 'ALL' && !counts[s.tab]) s.tab = 'ALL';
  const tabs = el('div', { class: 'gm-tabs', role: 'tablist', 'aria-label': 'Kinds' }, ...GM_TABS.map(t => {
    const n = counts[t];
    if (!n && t !== 'ALL' && s.mode && s.mode !== 'universal') return null;
    const tabPic = pictureStamp('/img/mods/tabs/' + t.toLowerCase() + '.png');   // (0.1.89, static stamps)
    const b = el('button', { class: 'gm-tab', type: 'button', role: 'tab', 'aria-selected': String(s.tab === t), 'aria-label': t + ', ' + n,
      onclick: () => { s.tab = t; redraw(); } }, el('span', { class: 'gm-tab-icon', 'aria-hidden': 'true', style: '-webkit-mask-image:url(' + tabPic + ');mask-image:url(' + tabPic + ')' }));
    b.addEventListener('mouseenter', () => { tabName.textContent = t; });
    b.addEventListener('mouseleave', () => { tabName.textContent = s.tab; });
    return b;
  }));
  const search = el('input', { class: 'gsf-search', type: 'search', placeholder: 'SEARCH...', value: s.words, 'aria-label': 'Search mods' });
  search.addEventListener('input', () => { s.words = search.value; draw(); });
  const sort = el('select', { class: 'gsf-sort', 'aria-label': 'Sort by' }, ...GM_SORTS.map(([k, label]) => {
    const o = el('option', { value: k }, 'SORT BY: ' + label); if (k === s.sort) o.selected = true; return o; }));
  sort.addEventListener('change', () => { s.sort = sort.value; draw(); });
  // FILTER MODS, as the game's panel: show maxed, rarity, polarity
  const opt = (value, label, on) => { const o = el('option', { value }, label); if (on) o.selected = true; return o; };
  const rarity = el('select', { class: 'gm-filter-pick', 'aria-label': 'Rarity' }, ...[['all', 'SHOW ALL'], ['COMMON', 'COMMON'], ['UNCOMMON', 'UNCOMMON'], ['RARE', 'RARE'], ['LEGENDARY', 'LEGENDARY'], ['RIVEN', 'RIVEN']].map(([v, l]) => opt(v, l, s.rarity === v)));
  rarity.addEventListener('change', () => { s.rarity = rarity.value; draw(); });
  const polarity = el('select', { class: 'gm-filter-pick', 'aria-label': 'Polarity' }, opt('all', 'SHOW ALL', s.polarity === 'all'), ...Object.entries(GM_POLARITY).map(([v, l]) => opt(v, l.toUpperCase(), s.polarity === v)));
  polarity.addEventListener('change', () => { s.polarity = polarity.value; draw(); });
  const mode = el('select', { class: 'gm-filter-pick', 'aria-label': 'Game mode' }, ...GM_MODES.map(([v, l]) => opt(v, l, (s.mode || 'universal') === v)));
  mode.addEventListener('change', () => { s.mode = mode.value; redraw(); });
  const maxed = el('input', { type: 'checkbox', 'aria-label': 'Show maxed' }); maxed.checked = s.showMaxed !== false;
  maxed.addEventListener('change', () => { s.showMaxed = maxed.checked; draw(); });
  const filter = el('div', { class: 'gm-filter', hidden: s.filter ? null : '' }, el('div', { class: 'gm-filter-title' }, 'FILTER MODS'),
    el('label', { class: 'gm-filter-row' }, el('span', {}, 'SHOW MAXED'), maxed),
    el('label', { class: 'gm-filter-row' }, el('span', {}, 'RARITY'), rarity),
    el('label', { class: 'gm-filter-row' }, el('span', {}, 'POLARITY'), polarity),
    el('label', { class: 'gm-filter-row' }, el('span', {}, 'GAME MODE'), mode));
  const filterBtn = el('button', { class: 'gh-btn gm-filter-btn', type: 'button', 'aria-expanded': String(!!s.filter), onclick: () => { s.filter = !s.filter; filter.hidden = !s.filter; filterBtn.setAttribute('aria-expanded', String(s.filter)); } }, 'FILTER');
  draw();
  const panel = (title, words, gold) => el('div', { class: 'gm-panel' + (gold ? ' gold' : '') }, el('div', { class: 'gm-panel-title' }, title), el('div', { class: 'gm-panel-words' }, words));
  const inner = el('div', { class: 'gs-inner gm-inner' },
    el('div', { class: 'gm-title' }, el('span', {}, 'INVENTORY/'), el('b', {}, 'MODS')),
    el('div', { class: 'gm-panels', 'aria-hidden': 'true' }, panel('FUSION', 'Select Only 1 Mod'), panel('TRANSMUTE', 'Select 4 More Mods'), panel('SELL', 'Select Mods to Preview Value'),
      panel('DISSOLVE', 'Select Mods to Preview Value'), panel('AYATAN TREASURES', 'Socket Stars into Treasures', true)),
    gmGuard(mods),
    el('div', { class: 'gm-counts' }, 'TOTAL: ', el('b', {}, total.toLocaleString(PantheonFormat.locale())), '   DUPLICATES: ', el('b', {}, dupes.toLocaleString(PantheonFormat.locale())), '   ▼ ', ...(cap ? ['RIVEN CAPACITY: ', el('b', { 'aria-description': 'Rivens held of the most the account may hold' }, held.toLocaleString(PantheonFormat.locale()) + '/' + cap.toLocaleString(PantheonFormat.locale()))] : ['RIVENS: ', el('b', {}, held.toLocaleString(PantheonFormat.locale()))])),
    el('div', { class: 'gm-tools' }, search, el('div', { class: 'gm-tabs-box' }, tabName, tabs), sort),
    grid, filter,
    el('div', { class: 'gm-foot' }, el('span', { class: 'dim' }, 'Pantheon fuses, transmutes, sells and dissolves nothing: the game does.'), filterBtn));
  return el('div', { class: 'gs-mods gs-frame no-names' }, inner);
}
