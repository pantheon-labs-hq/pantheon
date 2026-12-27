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
  if (card.k === 'alert') return feedAlertView(card, mark, o);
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
    el('ul', { class: 'plain' }, ...l.slots.map(s => el('li', {}, feedPic(s.item, 'm', ''), el('div', {}, el('span', { class: 'dim' }, PantheonLoadout.SLOT_LABEL[s.slot] + ' '), el('b', {}, feedRowName(s.item) || s.name || 'Something your game data does not know'),
      s.mods.length ? el('details', {}, el('summary', {}, PantheonFormat.plural(s.mods.length, 'mod or Arcane', 'mods and Arcanes')), feedPics(s.mods)) : null)))),
    o && o.mine ? null : mark, o && o.mine ? null : el('div', { class: 'row-actions' }, open, status));
}
// Puts a friend's loadout on Hephaestus's Loadout tab, where it can be changed, saved, and its builds kept.
async function feedOpenLoadout(l) {
  forgeLoadoutLoad();
  if (PantheonLoadout.filled(forgeLoadout.lo) && !await gameConfirm('Replace the loadout on your Loadout tab? Loadouts you saved stay.', 'REPLACE')) return;
  const lo = PantheonLoadout.empty();
  Object.assign(lo, { source: 'own', name: l.name || 'From a friend', focus: l.focus });
  for (const s of l.slots) lo.slots[s.slot] = { itemId: '', type: s.item, config: null, configFrom: '', at: 0, older: false, build: PantheonLoadout.cleanBuild(s.build) };
  forgeLoadout.lo = lo;
  Object.assign(forgeLoadout, { tab: 'main', selected: '', picker: '', listOpen: false, query: '', message: '', linkMsg: '', pantheonId: '', saveName: lo.name, saveMsg: '' });
  forgeLoadoutKeep();
  forgeOpenTab = 'loadout'; document.getElementById('main').dataset.view = ''; show('hephaestus');
}
// My loadouts to pick from: the one on the Loadout tab, then those in the game. Each is made into a card when picked.
function feedLoadouts() {
  forgeLoadoutLoad();
  const now = forgeLoadout.lo, out = [];
  const make = lo => {
    const held = forgeLoadout.lo, builds = {};
    forgeLoadout.lo = lo;   // (the Loadout tab's own functions read the loadout from there; put back before anything else runs)
    try { for (const slot of ['frame', 'primary', 'secondary', 'melee', 'companion', 'companionWeapon']) { const t = forgeLoadoutThing(slot), b = t && forgeLoadoutSlotBuild(slot); if (b) builds[slot] = { build: b, name: t.own ? t.own.name : t.name }; } } finally { forgeLoadout.lo = held; }
    return PantheonCards.ofLoadout({ name: lo.name, focus: lo.focus, builds });
  };
  if (PantheonLoadout.filled(now)) out.push({ label: 'The one on your Loadout tab' + (now.name ? ' (' + now.name + ')' : ''), make: () => make(now) });
  for (const p of (account && account.presets) || []) out.push({ label: p.name || 'Unnamed loadout', make: () => make(PantheonLoadout.fromPreset(p, account.vehicles)) });
  return out;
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
function feedTell(e) { feedView.card = feedAlertCard(e); feedView.message = ''; feedGo('feed'); }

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
  const loadouts = feedLoadouts(), alerts = el('div', {});
  const drawAlerts = () => { const list = ((alertsState && alertsState.next) || []).map(e => ({ label: e.text, card: feedAlertCard(e) })).filter(x => x.card); alerts.replaceChildren(select('One of your alerts', list.length ? 'Pick an alert\u2026' : 'Nothing you watch for is on now or in the next day', list, '')); };
  drawAlerts(); if (!alertsState) alertsLoad().then(drawAlerts);
  const rivens = account ? feedRivens() : [], hits = el('ul', { class: 'plain feed-hits' }), find = el('input', { class: 'field', type: 'search', placeholder: 'Type an item\'s name', 'aria-label': 'An item' });
  find.addEventListener('input', () => hits.replaceChildren(...feedItemsNamed(find.value).map(r => el('li', {}, el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => take(PantheonCards.clean({ k: 'item', id: r.id, name: r.name }), '') }, itemPicture(r.id, 's', ''), ' ' + r.name)))));
  w.box.append(el('p', { class: 'dim' }, 'Friends\' Pantheons draw the card with the game\'s own pictures.'),
    el('h3', {}, 'A loadout'), select('One of your loadouts', loadouts.length ? 'Pick a loadout\u2026' : 'Load your account in Inventory, or fill the Loadout tab in Hephaestus', loadouts, 'build'), el('p', { class: 'dim' }, 'Its Warframe, weapons and companion, each with its mods and Arcanes. A Riven leaves an empty slot. Friends can copy it to their Loadout tab.'),
    el('h3', {}, 'A build'), builds, el('p', { class: 'dim' }, 'With its mods, ranks and name, not its notes. Friends can add it to their own builds.'),
    el('h3', {}, 'A Riven'), select('One of your Rivens', !account ? 'Load your account in Inventory first' : rivens.length ? 'Pick one of your Rivens\u2026' : 'No unveiled Rivens', rivens, 'riven'),
    el('h3', {}, 'An item'), find, hits,
    el('h3', {}, 'An alert'), alerts, el('p', { class: 'dim' }, 'Something from Baro, a vendor or a rotation that you watch for on Kairos\'s Alerts tab.'), w.status);
}
