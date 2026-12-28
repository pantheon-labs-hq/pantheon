// Mitra's Feed tab: picture cards on posts (engine/social-cards.js says what a card is and why it is never a picture).
// Draws a card with this PC's own game pictures, and the window to pick one: a loadout, a saved build, one of my
// Rivens, an item, or one of my alerts.
// A name or picture from the game data here goes before the one the card gives; an id this PC does not know is drawn
// without a picture, so a card never makes Pantheon ask for something of the writer's choosing.
'use strict';

const feedPic = (id, size, name) => (gameScreenRow(id) ? itemPicture(id, size, name) : pictureBlank(size, name));
const feedRowName = id => { const r = gameScreenRow(id); return r ? r.name : ''; };
// o: { mine } on my own post or while I am writing it: no "Add to my builds".
function feedCardView(card, o) {
  if (!card) return null;
  const mark = el('div', { class: 'dim' }, 'From their Pantheon');
  if (card.k === 'item') return el('div', { class: 'feed-pic-card' }, feedPic(card.id, 'l', ''), el('div', {}, el('b', {}, feedRowName(card.id) || card.name)));
  if (card.k === 'trade') return tradeCardView(card, !!(o && o.mine));   // trade-board.js
  if (card.k === 'riven') {
    const row = card.type ? gameScreenRow(card.type) : null;
    return el('div', { class: 'feed-riven' }, gmRivenCard({ kind: 'riven', name: card.name, rank: card.rank, polarity: card.polarity, entry: row && row.entry, stats: card.stats, challenges: [], riven: { mr: card.mr, rerolls: card.rerolls } }, false, false), o && o.mine ? null : mark);
  }
  if (card.k === 'loadout') return feedLoadoutView(card, mark, o);
  if (card.k === 'fashion') return feedFashionView(card, mark, o);
  if (card.k === 'alert') return feedAlertView(card, mark, o);
  if (card.k === 'replay') { const view = feedReplayView(card, o && o.post); return view ? el('div', {}, view, o && o.mine ? null : mark) : null; }
  const b = PantheonCards.build(card);
  if (!b) return null;
  const status = el('span', { class: 'dim', role: 'status' }), add = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Add to my builds');
  add.onclick = async () => {
    add.disabled = true;
    try { await feedAddBuild(b); status.textContent = 'Added to your saved builds.'; } catch (e) { status.textContent = 'Not added: ' + socialErr(e); add.disabled = false; }
  };
  const itemName = feedRowName(b.item);
  return el('div', { class: 'feed-pic-card' }, feedPic(b.item, 'l', ''),
    el('div', {}, el('b', {}, b.name), el('div', { class: 'dim' }, itemName ? itemName + ' \u00b7 ' + b.words : b.words),
      b.mods.length ? el('div', { class: 'feed-mods' }, ...b.mods.map(m => { const n = feedRowName(m.id); return feedPic(m.id, 's', (n || 'A mod your game data does not know') + (n ? ', rank ' + m.rank : '')); })) : null,
      o && o.mine ? null : el('div', { class: 'row-actions' }, add, status)));
}
// A map replay (replay-card-view.js). The feed is drawn anew when something comes in: a post's replay is then the same element
// as before, so one that plays goes on. The newest few are held.
const feedReplayViews = new Map(), FEED_REPLAYS_HELD = 6;
function feedReplayView(card, post) {
  const key = post ? post + ' ' + PantheonCards.size(card) : '', held = key ? feedReplayViews.get(key) : null, view = held || replayCardView(card);
  if (key && view) { feedReplayViews.delete(key); feedReplayViews.set(key, view); if (feedReplayViews.size > FEED_REPLAYS_HELD) feedReplayViews.delete(feedReplayViews.keys().next().value); }
  return view;
}
// The helper checks every field of it, as of a pasted share code, and drops what it does not know.
async function feedAddBuild(b) {
  await postJson({ W: '/api/builds/save', F: '/api/framebuilds/save', G: '/api/gearbuilds/save' }[b.kind], b.build);
  if (b.kind === 'W') await loadForgeBuilds(); else if (b.kind === 'G') await loadGearBuilds(); else await loadFrameBuilds();
}
// ---------- loadouts (the owner, 2026-12-25) ----------
const feedPics = mods => el('div', { class: 'feed-mods' }, ...mods.map(m => { const n = feedRowName(m.id); return feedPic(m.id, 's', (n || 'A mod your game data does not know') + (n ? ', rank ' + m.rank : '')); }));
function feedLoadoutView(card, mark, o) {
  const l = PantheonCards.loadout(card);
  if (!l) return null;
  const status = el('span', { class: 'dim', role: 'status' });
  const open = el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => { try { await feedOpenLoadout(l); } catch (e) { status.textContent = socialErr(e); } } }, 'Copy to my Loadout tab');
  return el('div', { class: 'feed-loadout' }, el('b', {}, l.name || 'A loadout'), l.focus ? el('span', { class: 'dim' }, ' \u00b7 Focus: ' + l.focus) : null,
    el('ul', { class: 'plain' }, ...l.slots.map(s => el('li', {}, feedPic(s.item, 'm', ''), el('div', {}, el('span', { class: 'dim' }, PantheonLoadout.SLOT_LABEL[s.slot] + ' '), el('button', { class: 'linklike feed-lo-item', type: 'button', 'aria-haspopup': 'dialog', 'data-lo-look': s.slot, onclick: () => loadoutPanelOpen(feedLoadoutLo(l), s.slot, { friend: o && o.mine ? 'as you share it' : 'a shared loadout' }) }, feedRowName(s.item) || s.name || 'Something your game data does not know'),
      s.mods.length ? el('details', {}, el('summary', {}, PantheonFormat.plural(s.mods.length, 'mod or Arcane', 'mods and Arcanes')), feedPics(s.mods)) : null)))),
    l.less ? el('div', { class: 'dim' }, PantheonFormat.plural(l.less, 'exalted item', 'exalted items') + ' left out: the loadout was too large for a post.') : null,
    o && o.mine ? null : mark, o && o.mine ? null : el('div', { class: 'row-actions' }, open, status));
}
// Puts a friend's loadout on Hephaestus's Loadout tab, where it can be changed, saved, and its builds kept.
async function feedOpenLoadout(l) {
  forgeLoadoutLoad();
  if (PantheonLoadout.filled(forgeLoadout.lo) && !await gameConfirm('Replace the loadout on your Loadout tab? Loadouts you saved stay.', 'REPLACE')) return;
  const lo = feedLoadoutLo(l);
  forgeLoadout.lo = lo;
  Object.assign(forgeLoadout, { tab: 'main', selected: '', picker: '', listOpen: false, query: '', message: '', linkMsg: '', pantheonId: '', saveName: lo.name, saveMsg: '' });
  forgeLoadoutKeep();
  forgeOpenTab = 'loadout'; document.getElementById('main').dataset.view = ''; show('hephaestus');
}
// A shared loadout (PantheonCards.loadout) as the Loadout tab keeps one: each slot with the build the card gives.
function feedLoadoutLo(l) {
  const lo = PantheonLoadout.empty();
  Object.assign(lo, { source: 'own', name: l.name || 'From a friend', focus: l.focus });
  for (const s of l.slots) lo.slots[s.slot] = { itemId: '', type: s.item, config: null, configFrom: '', at: 0, older: false, build: PantheonLoadout.cleanBuild(s.build) };
  // Its exalted weapons' mods also go on the Warframe's own build, so that saving that build keeps them.
  const extras = PantheonLoadout.EXALTED.map(s => lo.slots[s] && lo.slots[s].build).filter(b => b && b.weapon).map(b => ({ item: b.weapon, mods: b.mods, exilus: b.exilus, stance: b.stance, arcane: b.arcane, polarities: b.polarities }));
  if (extras.length && lo.slots.frame && lo.slots.frame.build) lo.slots.frame.build = PantheonLoadout.cleanBuild(Object.assign({}, lo.slots.frame.build, { extras }));
  return lo;
}
// Whether the loadout's Warframe can still call an exalted item: the Helminth may have replaced its ability. (An in-game
// loadout names it either way.)
function feedCarriedUsable(name) {
  const fr = forgeLoadoutThing('frame'), cfg = fr && forgeLoadoutCfgOf(fr), h = cfg && cfg.helminth && cfg.helminth.ability ? cfg.helminth : null;
  return !(fr && fr.frame && h) || PantheonAbilities.exaltedUsable(wiki.abilities, fr.frame.name, h, name);
}
// My loadouts to pick from: the one on the Loadout tab, then those in the game. Each is made into a card when picked.
function feedLoadouts() {
  forgeLoadoutLoad();
  const now = forgeLoadout.lo, out = [];
  const make = lo => {
    const held = forgeLoadout.lo, builds = {};
    forgeLoadout.lo = forgeLoadoutCarried(lo);   // (the Loadout tab's own functions read the loadout from there; put back before anything else runs)
    try { for (const slot of ['frame', 'primary', 'secondary', 'melee', 'companion', 'companionWeapon']) { const t = forgeLoadoutThing(slot), b = t && forgeLoadoutSlotBuild(slot); if (b) builds[slot] = { build: b, name: t.own ? t.own.name : t.name }; }
      for (const slot of PantheonLoadout.EXALTED) { const t = forgeLoadoutThing(slot), b = t && feedCarriedUsable(t.plain) && forgeLoadoutCarriedBuild(slot); if (b) builds[slot] = { build: b, name: t.plain }; } } finally { forgeLoadout.lo = held; }
    // With each item's finished figures, for friends who read it on the posts page.
    const card = PantheonCards.ofLoadout({ name: lo.name, focus: lo.focus, builds }), l = card && PantheonCards.loadout(card);
    return l ? PantheonCards.withFigures(card, loPanelFigures(l, feedLoadoutLo(l))) : card;
  };
  if (PantheonLoadout.filled(now)) out.push({ label: 'The one on your Loadout tab' + (now.name ? ' (' + now.name + ')' : ''), make: () => make(now) });
  for (const p of (account && account.presets) || []) out.push({ label: p.name || 'Unnamed loadout', make: () => make(PantheonLoadout.fromPreset(p, account.vehicles)) });
  return out;
}

// ---------- fashion (engine/fashion.js; the owner, 2026-12-28) ----------
// A look as a card: its parts under the colors they take. Names of this PC's game data go before the card's.
function feedFashionView(card, mark, o) {
  const f = PantheonCards.look(card);
  if (!f) return null;
  const c = PantheonLooks.readConfig(f.look, 0, { nameOf: id => { const n = feedRowName(id) || f.names.get(id); return n ? { name: n, kind: '' } : null; } });
  const sheet = fashionSheet(c, { kind: f.kind, item: f.item }), mine = o && o.mine, status = el('span', { class: 'dim', role: 'status' });
  const owned = !mine && typeof accountInventory !== 'undefined' && accountInventory ? PantheonLookCode.ownedSkins(accountInventory) : null;
  const copy = el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(f.code); status.textContent = 'Copied. Paste it on the Appearance page in Hephaestus, under "Paste a look code", to see where each color is.'; } catch (e) { status.textContent = 'Copying didn\u2019t work here.'; }
  } }, 'Copy look code');
  const swatch = x => { const words = x.label + ': ' + (x.palette ? x.palette + ' ' : '') + x.code; return el('span', { class: 'looks-swatch', role: 'img', 'aria-label': words, title: words, style: 'background:' + x.hex }); };
  return el('div', { class: 'feed-loadout feed-fashion' }, el('b', {}, (feedRowName(f.item) || f.name || 'A look') + ' fashion'),
    ...sheet.groups.map(g => el('div', { class: 'feed-fashion-group' },
      el('div', { class: 'feed-fashion-head' }, el('span', { class: 'dim' }, g.label), g.colours ? el('span', { class: 'feed-fashion-colors' }, ...g.colours.filter(Boolean).map(swatch)) : el('span', { class: 'dim' }, 'Default colors')),
      g.rows.length ? el('ul', { class: 'plain' }, ...g.rows.map(r => el('li', {}, feedPic(r.id, 's', ''), el('span', {}, el('span', { class: 'dim' }, r.slot + ' '), r.name, owned && !owned.has(r.id) ? el('span', { class: 'looks-missing' }, ' You don\u2019t have this') : null)))) : null)),
    sheet.left || f.unshared ? el('div', { class: 'dim' }, PantheonFormat.plural(sheet.left + f.unshared, 'part') + ' can\u2019t be named.') : null,
    mine ? null : mark, mine ? null : el('div', { class: 'row-actions' }, copy, status));
}
// My looks to pick from: each Warframe's saved appearance configs.
function feedLooks() {
  return fashionLooks().map(l => ({ label: l.label, make: () => {
    const code = PantheonLookCode.encode(l.share.kind, l.share.item, l.share.config, { skins: l.skins });
    return code.ok ? PantheonCards.ofLook(code.code, l.sheet()) : null;
  } }));
}

// ---------- alerts to pass on (alerts.js; the owner, 2026-12-25) ----------
function feedAlertView(card, mark, o) {
  const now = Date.now(), over = card.to && card.to <= now, status = el('span', { class: 'dim', role: 'status' });
  const when = over ? 'Over' : card.from > now ? 'From ' + kairosWhen(card.from) + (card.to ? ' to ' + kairosWhen(card.to) : '') : card.to ? 'Until ' + kairosWhen(card.to) : '';
  const add = !over && card.item && !(o && o.mine) && !(alertsState && alertsHasItem(card.item)) ? el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Alert me about ' + card.item) : null;
  if (add) add.onclick = async () => {
    add.disabled = true;
    if (!alertsState) await alertsLoad();
    if (typeof ebisuShops !== 'undefined' && !ebisuShops && typeof ebisuWantShops === 'function') await ebisuWantShops();
    if (!alertsState) { status.textContent = 'Your alerts could not be read just now.'; add.disabled = false; return; }
    if (!alertsHasItem(card.item)) await alertsToggleItem(card.item, () => null);
    status.textContent = alertsNote || 'You will hear when ' + card.item + ' is sold.';
  };
  return el('div', { class: 'feed-loadout' }, el('b', {}, card.text), when ? el('div', { class: 'dim' }, when) : null, o && o.mine ? null : mark, add ? el('div', { class: 'row-actions' }, add, status) : null);
}
// One of my alerts that is on or coming as a card: the item it is about, when it is one I watch for.
function feedAlertCard(e) {
  const item = PantheonAlertPicks.clean(alertsState ? alertsState.picks : null).items.map(i => i.name).filter(n => e.text.includes(n)).sort((a, b) => b.length - a.length)[0];
  return PantheonCards.clean({ k: 'alert', text: e.text, item: item || '', from: e.from || 0, to: e.to || 0 });
}
// From Kairos's Alerts tab: a post with it, ready to send.
const feedCanTell = () => social.state === 'ready' && !!social.vault && socialFriends().length > 0;
const feedTell = e => feedAttach(feedAlertCard(e));

// My Rivens, as the Mods screen shows them.
function feedRivens() {
  return gmRivenCards([]).filter(x => x.kind === 'riven' && x.stats && x.stats.length).map(x => ({ label: x.name, card: PantheonCards.clean({ k: 'riven', type: x.type, name: x.name, rank: x.rank, polarity: x.polarity, mr: x.riven.mr, rerolls: x.riven.rerolls, stats: x.stats.map(s => ({ text: s.text, curse: !!s.curse })) }) }))
    .filter(x => x.card).sort((a, b) => a.label.localeCompare(b.label));
}
const FEED_FILES_OUT = new Set(['ExportRegions', 'ExportNightwave', 'ExportSortieRewards', 'ExportKeys', 'ExportRecipes']), FEED_ITEMS_SHOWN = 12;   // not things to show off
function feedItemsNamed(words) {
  const q = String(words || '').trim().toLowerCase(), out = [];
  if (q.length < 2 || !catalogueById) return out;
  for (const r of catalogueById.values()) if (r.name && !FEED_FILES_OUT.has(r.file) && r.name.toLowerCase().includes(q)) out.push(r);
  return out.sort((a, b) => b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q) || a.name.length - b.name.length || a.name.localeCompare(b.name)).slice(0, FEED_ITEMS_SHOWN);
}
// The window to pick a card. onPick(card, tag): the tag that fits it.
function feedCardWindow(onPick) {
  const w = socialWindow('Add a card', null), take = (card, tag) => {
    if (!card) { w.status.textContent = 'That is too large for a post, or holds nothing a friend\'s Pantheon could show.'; return; }
    onPick(card, tag); w.close();
  };
  const select = (label, first, list, tag) => {
    const s = el('select', { class: 'field', 'aria-label': label }, el('option', { value: '' }, first), ...list.map((x, i) => el('option', { value: String(i) }, x.label)));
    if (!list.length) s.disabled = true;
    s.addEventListener('change', () => { const x = list[Number(s.value)]; if (s.value !== '' && x) take(x.card === undefined ? x.make() : x.card, tag); });
    return s;
  };
  const builds = el('div', {}, el('p', { class: 'dim', role: 'status' }, 'Reading your saved builds\u2026'));
  goToReadBuilds().then(all => {
    const list = all.map(x => ({ label: x.name + ' \u00b7 ' + (feedRowName(x.b[{ W: 'weapon', F: 'frame', G: 'item' }[x.kind]]) || x.kindName), make: () => PantheonCards.ofBuild(x.kind, x.b) }));
    builds.replaceChildren(select('A saved build', list.length ? 'Pick a saved build\u2026' : 'No saved builds yet', list, 'build'));
  });
  // (The wiki tables say what a Warframe brings: the list waits for them.)
  const loadouts = el('div', {}, el('p', { class: 'dim', role: 'status' }, 'Reading your loadouts\u2026'));
  loadWiki().catch(() => null).then(() => { const list = feedLoadouts(); loadouts.replaceChildren(select('One of your loadouts', list.length ? 'Pick a loadout\u2026' : 'Load your account in Inventory, or fill the Loadout tab in Hephaestus', list, 'build')); });
  const alerts = el('div', {});
  const drawAlerts = () => { const list = ((alertsState && alertsState.next) || []).map(e => ({ label: e.text, card: feedAlertCard(e) })).filter(x => x.card); alerts.replaceChildren(select('One of your alerts', list.length ? 'Pick an alert\u2026' : 'Nothing you watch for is on now or in the next day', list, '')); };
  drawAlerts(); if (!alertsState) alertsLoad().then(drawAlerts);
  const fashion = feedLooks(), rivens = account ? feedRivens() : [], hits = el('ul', { class: 'plain feed-hits' }), find = el('input', { class: 'field', type: 'search', placeholder: 'Type an item\'s name', 'aria-label': 'An item' });
  find.addEventListener('input', () => hits.replaceChildren(...feedItemsNamed(find.value).map(r => el('li', {}, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => take(PantheonCards.clean({ k: 'item', id: r.id, name: r.name }), '') }, itemPicture(r.id, 's', ''), ' ' + r.name)))));
  w.box.append(el('p', { class: 'dim' }, 'Friends\' Pantheons draw the card with the game\'s own pictures.'),
    el('h3', {}, 'A loadout'), loadouts, el('p', { class: 'dim' }, 'Its Warframe with its exalted items, weapons and companion, each with its mods and Arcanes. A Riven leaves an empty slot. Friends can copy it to their Loadout tab.'),
    el('h3', {}, 'A build'), builds, el('p', { class: 'dim' }, 'With its mods, ranks and name, not its notes. Friends can add it to their own builds.'),
    el('h3', {}, 'A look'), select('One of your looks', fashion.length ? 'Pick a look\u2026' : account ? 'No saved looks yet' : 'Load your account in Inventory first', fashion, 'fashion'), el('p', { class: 'dim' }, 'A Warframe\u2019s parts and all its colors, not a picture of it. To make a picture, open its Appearance page in Hephaestus.'),
    el('h3', {}, 'A Riven'), select('One of your Rivens', !account ? 'Load your account in Inventory first' : rivens.length ? 'Pick one of your Rivens\u2026' : 'No unveiled Rivens', rivens, 'riven'),
    el('h3', {}, 'An item'), find, hits,
    el('h3', {}, 'A map replay'), el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => { w.close(); PantheonBlocks.rememberTab('lachesis', 'replays'); show('lachesis'); } }, 'Pick one from Map replays'),
    el('p', { class: 'dim' }, 'A mission of the last seven days: its map, the way you went and what happened where. Friends can play it. Nothing of your squad mates is in it.'),
    el('h3', {}, 'An alert'), alerts, el('p', { class: 'dim' }, 'Something from Baro, a vendor or a rotation that you watch for on Kairos\'s Alerts tab.'), w.status);
}
