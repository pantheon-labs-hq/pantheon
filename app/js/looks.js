// Looks (plan cosmetic-looks, step 1): the Look panel on Hephaestus's Warframe, weapon and companion screens. It shows
// each saved appearance of your own copy: its parts with their pictures, and its colours as swatches with hex values.
// It only reads what Pantheon already has (the account's inventory, in memory); nothing is sent anywhere.
// Uses the page's shared helpers from main.js and blocks.js (el, account, accountInventory, catalogue, catalogueById,
// loadCatalogue, panelState, plainDetails, itemPicture) and the engines PantheonLooks and PantheonCodex.
'use strict';

const LOOKS_LETTERS = 'ABCDEFGHIJKLMNOP';

// A game path -> { name, kind } from the game data (the path as given, then in the one id form), or null.
function looksNameOf(path) {
  if (typeof catalogueById === 'undefined' || !catalogueById || typeof catalogueById.get !== 'function') return null;
  const C = typeof PantheonCodex !== 'undefined' ? PantheonCodex : null;
  const row = catalogueById.get(path) || (C && C.idOf ? catalogueById.get(C.idOf(path)) : null);
  return row && row.name ? { name: String(row.name), kind: row.category || '' } : null;
}

// (Looks, step 4) The equipped looks from the public profile Pantheon read for this account (source-de-profile.json's
// equippedLooks: [{ slot, item, config }], game paths and colours only), read once for each reading of the account's
// profile (2026-12-27: a newer profile was not looked at until a restart); [] when there are none.
let looksProfile = { key: null, list: null, asked: null };
const looksProfileKey = meta => (meta && meta.key ? meta.key + '|' + (meta.profileAt || '') + '|' + (meta.importedAt || '') : null);
// The list already read for the account shown now, else null (never the one of the account before).
function looksProfileNow() {
  const key = looksProfileKey(typeof currentAccountMeta === 'function' ? currentAccountMeta() : null);
  return key && looksProfile.key === key ? looksProfile.list : null;
}
function looksProfileList() {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null, key = looksProfileKey(meta);
  if (!key) return Promise.resolve([]);
  if (looksProfile.key === key && looksProfile.list) return Promise.resolve(looksProfile.list);
  if (looksProfile.key === key && looksProfile.asked) return looksProfile.asked;
  looksProfile = { key, list: null, asked: null };
  looksProfile.asked = api('/api/account/file?key=' + encodeURIComponent(meta.key) + '&name=source-de-profile.json')
    // (No profile kept is a 404: no looks. Any other failure is asked again the next time.)
    .then(p => PantheonAccountShare.cleanLooks(p && p.equippedLooks), e => (/\b404\b/.test(String(e && e.message)) ? PantheonAccountShare.cleanLooks(null) : null))
    .then(list => { if (looksProfile.key === key) { looksProfile.list = list; looksProfile.asked = null; } return list || []; });
  return looksProfile.asked;
}

// (Looks, steps 4 and 5) What a share adds to the inventory for the looks parts ticked: the public profile's equipped
// looks ('looks') and the Look panel's pictures ('pictures'; the helper sends them drawn again, stripped, 4 at most).
// picks: the ticked part ids, or null for every part (a sealed bundle puts each in its own part).
async function looksShareExtras(picks) {
  const want = id => !picks || picks.includes(id), out = {};
  if (want('looks')) { const l = await looksProfileList(); if (l && l.length) out.EquippedLooks = l; }
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (want('pictures') && meta && meta.key) {
    try {
      const r = await api('/api/looks/pictures/share?key=' + encodeURIComponent(meta.key));
      const l = PantheonAccountShare.cleanPictures(r && r.pictures);
      if (l.length) out.LookPictures = l;
    } catch (e) { /* no pictures: the part is left empty */ }
  }
  return out;
}

// (Looks, Muninn) The Arsenal tab's Looks: the items of the group shown that have a look of their own, one picked at a time.
let looksMuninnPick = '';
function looksMuninnSection(group) {
  if (typeof PantheonLooks === 'undefined' || typeof account === 'undefined' || !account || !Array.isArray(account.arsenal)) return null;
  const inv = typeof accountInventory !== 'undefined' ? accountInventory : null;
  const box = el('div', {});
  const section = el('section', { class: 'section looks-muninn' }, el('h2', {}, 'Looks'), box);
  if (!inv) { box.append(panelState({ state: 'loading', text: 'Reading your account…' })); return section; }
  const L = PantheonLooks, skins = L.skinIndex(inv);
  const withLook = account.arsenal.filter(a => a.group === group).filter(a => {
    const item = L.findItem(inv, a.id, a.type);
    return item && L.ofItem(item, { skins }).saved > 0;
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  if (!withLook.length) { box.append(panelState({ state: 'empty', text: 'Nothing under ' + group + ' has a look of its own yet: every part and colour is the game’s default.' })); return section; }
  let pick = withLook.find(a => (a.id || a.type) === looksMuninnPick) || withLook[0];
  const label = a => a.name + (a.customName ? ' “' + a.customName + '”' : '');
  const select = el('select', { class: 'field', 'aria-label': 'Whose look to show' }, ...withLook.map(a => {
    const o = el('option', { value: a.id || a.type }, label(a)); if (a === pick) o.selected = true; return o;
  }));
  const slot = el('div', {});
  const draw = () => slot.replaceChildren(looksSection(pick));
  select.addEventListener('change', () => { looksMuninnPick = select.value; pick = withLook.find(a => (a.id || a.type) === select.value) || withLook[0]; draw(); });
  box.append(el('p', { class: 'dim' }, 'With a look of its own under ' + group + ': ' + PantheonFormat.plural(withLook.length, 'item') + '.'), el('div', { class: 'row-actions' }, select), slot);
  draw();
  return section;
}

// (Looks, step 4) A friend's looks, from their share file (Mitra): the shared arsenal lists keep each item's configs
// (a skin copy as its game path since 0.1.89). One item picked at a time; its saved configs drawn with the parts you
// don't have marked. Which appearance each item wears isn't in a share file, so every saved one is shown.
// data: the share file's data (inventory fields); who: their name.
let looksFriendPick = '';
function looksFriendTab(data, who) {
  const L = PantheonLooks, inv = data && typeof data === 'object' ? data : {}, items = [];
  // (Looks, step 4) Their equipped looks (the "Equipped looks" part, from their public profile) come first.
  for (const e of PantheonAccountShare.cleanLooks(inv.EquippedLooks)) {
    const r = L.ofItem({ Configs: [e.config] }, { nameOf: looksNameOf });
    if (!r.saved) continue;
    const named = looksNameOf(e.item);
    items.push({ key: 'equipped:' + e.slot, name: ((named && named.name) || 'An item Pantheon can\u2019t name yet') + ' (equipped)', r, equipped: true, kind: 'O' });
  }
  for (const key of Object.keys(inv)) {
    if (!Array.isArray(inv[key])) continue;
    for (const x of inv[key]) {
      if (!x || typeof x !== 'object' || !Array.isArray(x.Configs) || typeof x.ItemType !== 'string') continue;
      const r = L.ofItem(x, { nameOf: looksNameOf });
      if (!r.saved) continue;
      const named = looksNameOf(x.ItemType);
      items.push({ key: key + ':' + items.length, name: (named && named.name) || 'An item Pantheon can\u2019t name yet', r, kind: looksKindOfList(key) });
    }
  }
  // (Looks, step 5) Their pictures (the "Look pictures" part), each named by its item and config.
  const pics = PantheonAccountShare.cleanPictures(inv.LookPictures).map(p => {
    const named = looksNameOf(p.item), name = ((named && named.name) || 'An item Pantheon can\u2019t name yet') + ', appearance config ' + (LOOKS_LETTERS[p.config] || String(p.config + 1));
    return el('figure', { class: 'looks-picture' }, el('img', { src: 'data:image/png;base64,' + p.png, alt: who + '\u2019s ' + name, class: 'looks-picture-img' }), el('figcaption', { class: 'dim' }, name));
  });
  const picBlock = pics.length ? el('section', { class: 'section looks' }, el('p', { class: 'dim' }, 'Pictures ' + who + ' took of their looks:'), ...pics) : null;
  if (!items.length) return picBlock ? [picBlock] : [panelState({ state: 'empty', text: 'Nothing in what ' + who + ' shared has a look of its own, or their file is from before Pantheon shared looks.' })];
  items.sort((a, b) => (b.equipped ? 1 : 0) - (a.equipped ? 1 : 0) || a.name.localeCompare(b.name));
  const mine = typeof accountInventory !== 'undefined' && accountInventory ? PantheonLookCode.ownedSkins(accountInventory) : null;
  let pick = items.find(i => i.key === looksFriendPick) || items[0];
  const select = el('select', { class: 'field', 'aria-label': 'Whose look to show' }, ...items.map(i => { const o = el('option', { value: i.key }, i.name); if (i === pick) o.selected = true; return o; }));
  const slot = el('div', {});
  const draw = () => {
    const kids = [];
    for (const c of pick.r.configs) {
      if (c.empty) continue;
      kids.push(looksFold([pick.equipped ? 'The appearance config it wears' : 'Appearance config ' + (LOOKS_LETTERS[c.index] || String(c.index + 1))],
        () => looksConfig(c, { owned: mine, kind: pick.kind }), !kids.length));
    }
    slot.replaceChildren(...kids);
  };
  select.addEventListener('change', () => { looksFriendPick = select.value; pick = items.find(i => i.key === select.value) || items[0]; draw(); });
  if (typeof ganeshaVendors !== 'undefined' && ganeshaVendors === null && typeof loadGaneshaVendors === 'function') loadGaneshaVendors().then(() => { if (slot.isConnected) draw(); }, () => {});
  draw();
  return [picBlock, el('section', { class: 'section looks' },
    el('p', { class: 'dim' }, (items.some(i => i.equipped) ? 'The looks ' + who + ' shared: what they have equipped first (from their public profile), then every saved appearance config on what they shared.'
      : 'The looks ' + who + ' saved on what they shared: every saved appearance config, since their file doesn\u2019t say which one each item wears.') +
      (mine ? ' Parts you don\u2019t have are marked.' : ' Load your account in Inventory to see which parts you have.')),
    el('div', { class: 'row-actions' }, select), slot)].filter(Boolean);
}

// The Look panel for one arsenal item (own: { id (its ItemId), type, name, group } or null when you don't own it).
// (2026-12-20) An item's appearance configs (A, B, C...) are a list of their own, apart from its mod configs: a loadout
// slot names one of each (`cus` and `mod`), and not every appearance config is worn by a loadout. The panel lists them
// all, each with the loadouts that wear it, and opens the one the loadout that is on wears, else the first saved one.
// A second argument (a caller's mod config) is not used: the mod config says nothing about the look. Always a section.
// (2026-12-21, perf) One config as a fold: its summary now, its body (parts grid, colour table, picture row) built the
// first time it is opened. Six configs of 27 parts drew 2,183 nodes, five of them folded and never looked at.
function looksFold(summary, build, open) {
  const d = el('details', { class: 'looks-config' }, el('summary', {}, ...summary));
  let built = false;
  const fill = () => { if (built) return; built = true; d.append(...build()); };
  if (open) { d.open = true; fill(); }
  else d.addEventListener('toggle', function opened() { if (!d.open) return; d.removeEventListener('toggle', opened); fill(); });
  return d;
}

function looksSection(own) {
  const box = el('div', { 'data-looks': '' });
  const section = el('section', { class: 'section looks' }, el('h2', {}, 'Appearance'), looksPasteBox(), box);
  looksDraw(box, own);
  return section;
}

// An item's kind for the body layout (engine/looks.js placeOf): 'F' Warframe, 'W' weapon, 'C' companion, 'O' other.
function looksKindOf(group) { return typeof PantheonLookCode !== 'undefined' ? PantheonLookCode.kindOf(group) : 'O'; }
// The same from the inventory list an item is in (a friend's share file keeps the lists, not the groups).
function looksKindOfList(key) {
  const k = String(key || '');
  if (k === 'Suits') return 'F';
  if (/^(LongGuns|Pistols|Melee|SpaceGuns|SpaceMelee|OperatorAmps|SentinelWeapons)$/.test(k)) return 'W';
  if (/^(Sentinels|KubrowPets|MoaPets)$/.test(k)) return 'C';
  return 'O';
}

function looksDraw(box, own) {
  const say = (state, text) => box.replaceChildren(panelState({ state, text }));
  if (typeof PantheonLooks === 'undefined') { say('error', 'The Look panel isn’t loaded.'); return; }
  if (typeof account === 'undefined' || !account) { say('empty', 'Load your account in Inventory to see the looks saved on your gear.'); return; }
  if (typeof accountInventory === 'undefined' || !accountInventory) { say('loading', 'Reading your account…'); return; }
  if (!own) { say('empty', 'You don’t own this, so it has no saved look.'); return; }
  if (typeof catalogue === 'undefined' || !catalogue) {
    say('loading', 'Reading the game data…');
    if (typeof loadCatalogue === 'function') loadCatalogue().then(() => { if (box.isConnected && typeof catalogue !== 'undefined' && catalogue) looksDraw(box, own); }, () => say('error', 'The game data couldn’t be read, so the parts can’t be named.'));
    return;
  }
  const L = PantheonLooks, item = L.findItem(accountInventory, own.id, own.type);
  const r = item ? L.ofItem(item, { nameOf: looksNameOf, skins: L.skinIndex(accountInventory) }) : { configs: [], saved: 0, none: true };
  const named = looksNameOf(own.type), title = (named && named.name) || own.name || 'copy';
  if (r.none || !r.saved) {
    // (Looks, step 4) An account read from the public profile only has no configs in its inventory: the profile's
    // equipped look of this item, when it has one.
    const fromProfile = (list, later) => {
      const e = (list || []).find(x => x.item === own.type);
      if (!e || (later && !box.isConnected)) return false;
      const c = PantheonLooks.readConfig(e.config, 0, { nameOf: looksNameOf, skins: L.skinIndex(accountInventory) });
      if (c.empty) return false;
      box.replaceChildren(el('p', { class: 'dim' }, 'The look your public profile shows for your ' + title + ' (the appearance config it wears). Pantheon can’t change it in the game.'),
        ...looksConfig(c, { kind: looksKindOf(own.group), share: { kind: typeof PantheonLookCode !== 'undefined' ? PantheonLookCode.kindOf(own.group) : 'O', item: own.type, config: e.config } }));
      return true;
    };
    const read = looksProfileNow();
    if (read && fromProfile(read)) return;
    say('empty', r.none ? 'Your ' + title + ' has no appearance configs saved in the game yet.' : 'None of its appearance configs has a look of its own: every part and colour is the game’s default.');
    if (!read) looksProfileList().then(list => fromProfile(list, true), () => {});
    return;
  }
  const worn = L.wornBy(account.presets, account.vehicles, own.id);
  const first = r.configs.findIndex(c => !c.empty);
  const open = worn.active !== null && r.configs[worn.active] && !r.configs[worn.active].empty ? worn.active : first;
  const letter = i => LOOKS_LETTERS[i] || String(i + 1);
  const kids = [el('p', { class: 'dim' }, 'The appearance configs saved on your ' + title + ' (A, B, C\u2026 on the Arsenal\u2019s Appearance tab), each with its parts where they sit and its colours, as the game keeps them. A loadout picks one of them, apart from its mod config. Pantheon can’t change them in the game: copy a look by hand in the Arsenal.')];
  for (const c of r.configs) {
    if (c.empty) continue;
    const title = 'Appearance config ' + letter(c.index) + (c.name ? ' (' + c.name + ')' : '');
    const by = L.wornText(worn.by[c.index]);
    const body = () => looksConfig(c, { kind: looksKindOf(own.group), share: { kind: typeof PantheonLookCode !== 'undefined' ? PantheonLookCode.kindOf(own.group) : 'O', item: own.type, config: item.Configs[c.index] },
      picture: { item: own.type, config: c.index, what: title, name: (named && named.name) || own.name || 'Look' } });
    kids.push(looksFold([title, by ? el('span', { class: 'dim looks-worn' }, ' \u00b7 ' + by + (worn.active === c.index ? ' (on now)' : '')) : null], body, c.index === open));
  }
  const blank = r.configs.length - r.saved;
  if (blank) kids.push(el('p', { class: 'dim' }, blank + (blank === 1 ? ' other appearance config is' : ' other appearance configs are') + ' all defaults.'));
  // A loadout that wears an all-defaults config says so (its look is the game's default).
  for (const c of r.configs) if (c.empty && worn.by[c.index]) kids.push(el('p', { class: 'dim' }, 'Appearance config ' + letter(c.index) + ' (all defaults): ' + L.wornText(worn.by[c.index]).replace(/^W/, 'w') + '.'));
  box.replaceChildren(...kids);
}

// Where a colour sits in DE's palettes (engine/looks.js nameColour), as a line: 'Classic, row 3, column 2 (yours)'; up to 3,
// the player's own palettes first; 'custom' when it is in none. The palette index is built once per catalogue.
let looksPaletteIndex = null, looksPaletteOf = null;
// The index itself, or null without game data.
function looksPalettes() {
  if (typeof catalogue === 'undefined' || !catalogue) return null;
  if (looksPaletteOf !== catalogue) { looksPaletteIndex = PantheonLooks.palettes(catalogue); looksPaletteOf = catalogue; }
  return looksPaletteIndex.list.length ? looksPaletteIndex : null;
}
function looksPlace(hex, reader) {
  if (!looksPalettes()) return null;
  const owned = PantheonLooks.ownedPalettes(typeof accountInventory !== 'undefined' ? accountInventory : null);
  const n = PantheonLooks.nameColour(looksPaletteIndex, hex, owned, 3);
  if (n.custom) return { text: 'custom' };
  const more = n.total - n.places.length;
  const none = reader && owned.size && !n.places.some(p => p.owned) ? ' (not in a palette you have)' : '';
  return { text: n.places.map(p => PantheonLooks.placeText(p) + (p.owned ? ' (yours)' : '')).join('; ') + (more ? '; ' + more + ' more' : '') + none };
}

// (Looks, step 3) A config's "Copy look code" button: the look as a PANL1 code (engine/look-code.js), game paths and
// colours only. share: { kind, item, config }.
function looksShareRow(share, look, pic) {
  const note = el('span', { class: 'dim', role: 'status' }, '');
  const btn = el('button', { class: 'btn btn-secondary', type: 'button', onclick: async () => {
    const r = PantheonLookCode.encode(share.kind, share.item, share.config, { skins: PantheonLooks.skinIndex(typeof accountInventory !== 'undefined' ? accountInventory : null) });
    if (!r.ok) { note.textContent = ' ' + r.error; return; }
    const left = r.unshared ? ' ' + PantheonFormat.plural(r.unshared, 'part') + ' Pantheon can\u2019t name yet stayed out.' : '';
    try { await navigator.clipboard.writeText(r.code); note.textContent = ' Copied. Send it to a friend in any chat: it holds the parts and colours, nothing about your account.' + left; }
    catch (e) { note.textContent = ' Copying didn\u2019t work here. The code: ' + r.code; }
  } }, 'Copy look code');
  // (2026-12-28) The look as a picture to share: fashion-card.js.
  const card = look && typeof fashionOpen === 'function' ? el('button', { class: 'btn btn-secondary', type: 'button', 'aria-haspopup': 'dialog', onclick: () => fashionOpen(look, share, pic || null) }, 'Make a fashion card') : null;
  return el('div', { class: 'row-actions' }, card, btn, note);
}

// (Looks, step 5) A config's picture: taken of the game window on the Arsenal (the game's own window, in front or not (2026-12-23); the
// countdown gives time to set the Arsenal: Pantheon never brings the game forward), cropped to the middle, its background cut out on this PC when the setting is
// on. Kept on this PC per account, item and config (Pantheon.Cutout.psm1). pic: { item, config, what, name (the item's) }.
// (2026-12-25) A new picture is shown first, with its background and, some seconds later, without: the one kept before
// stays until Keep. A kept picture can be saved as a file or copied.
const LOOKS_COUNTDOWN = 3;
// (2026-12-20, perf) Each draw asked the helper for a picture of every saved config, folded or not, every time (6
// requests and about 140 KB at each config switch). They are kept here by account, item and config, a missing one too,
// the newest 32; Take and Delete ask again for their own. A folded config asks only once it is opened.
const looksPictureCache = new Map(), LOOKS_PICTURE_KEEP = 32;
function looksPictureKept(k, value) {
  looksPictureCache.delete(k); looksPictureCache.set(k, value);
  while (looksPictureCache.size > LOOKS_PICTURE_KEEP) looksPictureCache.delete(looksPictureCache.keys().next().value);
}
// The picture just taken, not kept yet: { of: account|item|config, id, jpg, png, state ('cutting', 'cutout', 'plain'),
// mode ('cutout' or 'plain': what Keep keeps), reason }. Here, not in the row, so a page drawn again still shows it.
let looksShot = null;
const LOOKS_SHOT_EVERY = 500, LOOKS_SHOT_TRIES = 240;   // the cut-out is asked for twice a second, two minutes at most
// Asks how the cut-out is until it is there; draw() after each change. Stops when another picture took its place.
async function looksShotWatch(shot, draw) {
  for (let n = 0; n < LOOKS_SHOT_TRIES && looksShot === shot && shot.state === 'cutting'; n++) {
    await new Promise(done => setTimeout(done, LOOKS_SHOT_EVERY));
    if (looksShot !== shot) return;
    let r = null;
    try { r = await api('/api/looks/picture/shot?id=' + encodeURIComponent(shot.id)); } catch (e) { continue; }
    if (looksShot !== shot) return;
    if (r.state === 'cutout') { shot.state = 'cutout'; shot.png = r.png; if (!shot.chosen) shot.mode = 'cutout'; }
    else if (r.state === 'plain') { shot.state = 'plain'; shot.reason = r.reason || ''; }
    else if (r.state === 'none') { looksShot = null; }
  }
  if (looksShot === shot && shot.state === 'cutting') { shot.state = 'plain'; shot.reason = 'it took too long'; }
  draw();
}
function looksPngBlob(base64) {
  const raw = atob(base64), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Blob([bytes], { type: 'image/png' });
}
// A file name for a kept picture: the item's name and the config's letter, without what Windows refuses in a name.
function looksPictureFile(pic) {
  return (String(pic.name || 'Look').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim() || 'Look') + ' ' + (LOOKS_LETTERS[pic.config] || String(pic.config + 1)) + '.png';
}

function looksPictureRow(pic) {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (!meta || !meta.key) return null;
  const q = 'key=' + encodeURIComponent(meta.key) + '&item=' + encodeURIComponent(pic.item) + '&config=' + pic.config;
  const kept = meta.key + '|' + pic.item + '|' + pic.config;
  const frame = el('div', { class: 'looks-picture' }), preview = el('div', { class: 'looks-shot', hidden: '' });
  const note = el('span', { class: 'dim', role: 'status' }, '');
  const second = (text, go) => el('button', { class: 'btn btn-secondary', type: 'button', hidden: '', onclick: go }, text);
  let png = '';
  const save = second('Save as file', async () => {
    const r = await friendsSaveBlob(looksPngBlob(png), looksPictureFile(pic), 'Picture', 'image/png', '.png').catch(() => 'failed');
    note.textContent = r === 'cancelled' ? '' : r === 'failed' ? ' The picture couldn\u2019t be saved.' : r === 'downloaded' ? ' Saved in your Downloads folder.' : ' Saved.';
  });
  const copy = second('Copy picture', async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': looksPngBlob(png) })]); note.textContent = ' Copied. Paste it in any chat.'; }
    catch (e) { note.textContent = ' Copying didn\u2019t work here. Use Save as file.'; }
  });
  const del = second('Delete picture', async () => {
    try { await postJson('/api/looks/picture/delete', { key: meta.key, item: pic.item, config: pic.config }); note.textContent = ' Picture deleted.'; }
    catch (e) { note.textContent = ' The picture couldn\u2019t be deleted.'; }
    show(true);
  });
  const draw = p => {
    png = p && p.exists ? p.png : '';
    frame.replaceChildren(...(png ? [el('img', { src: 'data:image/png;base64,' + png, alt: 'Your ' + pic.what + ' as you pictured it', class: 'looks-picture-img' })] : []));
    for (const b of [save, copy, del]) b.hidden = !png;
  };
  const show = again => {
    if (!again && looksPictureCache.has(kept)) { draw(looksPictureCache.get(kept)); return Promise.resolve(); }
    return api('/api/looks/picture?' + q).then(p => { const v = p && p.exists ? { exists: true, png: p.png } : { exists: false }; looksPictureKept(kept, v); draw(v); }, () => {});
  };

  // The new picture, before it is kept.
  const drawShot = () => {
    const shot = looksShot && looksShot.of === kept ? looksShot : null;
    preview.hidden = !shot;
    if (!shot) { preview.replaceChildren(); return; }
    const without = shot.mode === 'cutout';
    const choice = (mode, text, off) => {
      const i = el('input', { type: 'radio', name: 'looks-shot-mode' }); i.checked = shot.mode === mode; i.disabled = off;
      i.addEventListener('change', () => { shot.mode = mode; shot.chosen = true; drawShot(); });
      return el('label', { class: 'looks-shot-choice' }, i, ' ' + text);
    };
    const say = shot.state === 'cutting' ? 'Cutting out the background\u2026 this takes some seconds. You can keep the picture as it is without waiting.'
      : shot.reason ? 'The background stays: ' + shot.reason.replace(/\.$/, '') + '.' : '';
    preview.replaceChildren(
      el('p', {}, png ? 'New picture. The one you kept stays until you press Keep.' : 'New picture, not kept yet.'),
      el('img', { src: without ? 'data:image/png;base64,' + shot.png : 'data:image/jpeg;base64,' + shot.jpg, alt: 'The new picture of your ' + pic.what + (without ? ', without its background' : ', with its background'), class: 'looks-picture-img' }),
      ...(shot.state === 'cutout' || shot.state === 'cutting' ? [el('div', { class: 'row-actions', role: 'radiogroup', 'aria-label': 'Background' }, choice('cutout', 'Without background', shot.state !== 'cutout'), choice('plain', 'With background', false))] : []),
      ...(say ? [el('p', { class: 'dim', role: 'status' }, say)] : []),
      el('div', { class: 'row-actions' },
        el('button', { class: 'btn btn-main', type: 'button', onclick: () => keepShot(shot) }, 'Keep'),
        el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => takeIt() }, 'Take again'),
        el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => dropShot(shot) }, 'Throw away')));
  };
  const keepShot = async shot => {
    try {
      const answer = await fetch('/api/looks/picture/keep', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: shot.id, mode: shot.mode }) });
      const r = await answer.json().catch(() => ({}));
      if (!answer.ok) { note.textContent = ' ' + (r.error || 'The picture couldn\u2019t be kept.'); return; }
    } catch (e) { note.textContent = ' The picture couldn\u2019t be kept.'; return; }
    if (looksShot === shot) looksShot = null;
    note.textContent = ' Picture kept.';
    await show(true); drawShot();
  };
  const dropShot = shot => {
    postJson('/api/looks/picture/drop', { id: shot.id }).catch(() => {});   // the helper lets it go by itself later
    if (looksShot === shot) looksShot = null;
    note.textContent = ''; drawShot();
  };
  let busy = false;
  const takeIt = async () => {
    if (busy) return;
    busy = true; take.disabled = true;
    for (let n = LOOKS_COUNTDOWN; n > 0; n--) {
      note.textContent = ' Have Warframe on the Arsenal showing this look, the pointer off it (it can stay behind this window): ' + n + '\u2026';
      await new Promise(done => setTimeout(done, 1000));
    }
    note.textContent = ' Taking the picture\u2026';
    try {
      const answer = await fetch('/api/looks/picture/take', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: meta.key, item: pic.item, config: pic.config }) });
      const r = await answer.json().catch(() => ({}));
      if (!answer.ok) note.textContent = ' ' + (r.error || 'The picture couldn\u2019t be taken.');
      else {
        note.textContent = '';
        const shot = looksShot = { of: kept, id: r.id, jpg: r.jpg, png: '', state: r.cutting ? 'cutting' : 'plain', mode: 'plain', chosen: false, reason: r.reason || '' };
        drawShot();
        if (r.cutting) looksShotWatch(shot, () => looksShotDraw());
      }
    } catch (e) { note.textContent = ' The picture couldn\u2019t be taken.'; }
    busy = false; take.disabled = false;
  };
  const take = el('button', { class: 'btn btn-main', type: 'button', onclick: takeIt }, 'Take a picture');
  const cut = el('input', { type: 'checkbox', 'aria-label': 'Cut out the background' });
  cut.checked = typeof userSettings === 'undefined' || userSettings.lookCutout !== 'off';
  cut.addEventListener('change', () => { if (typeof saveSettings === 'function') saveSettings({ lookCutout: cut.checked ? 'on' : 'off' }); });
  const row = el('div', { class: 'looks-picture-row' }, preview, frame,
    el('div', { class: 'row-actions' }, take, save, copy, del, note),
    el('label', { class: 'dim looks-cut-switch' }, cut, ' Cut out the background (an AI model on this PC, about 12 seconds and 2 GB of memory for each picture; nothing is sent)'));
  // The row that is on the page now redraws the new picture when its cut-out comes (the page may have been drawn again).
  looksShotRows.set(kept, { row, draw: drawShot });
  drawShot();
  // Kept or open: drawn now. In a folded config: asked for when it is opened (the row is put in it right after this).
  if (looksPictureCache.has(kept)) show();
  else queueMicrotask(() => {
    const d = row.closest('details');
    if (!d || d.open) { show(); return; }
    const opened = () => { if (d.open) { d.removeEventListener('toggle', opened); show(); } };
    d.addEventListener('toggle', opened);
  });
  return row;
}
// The newest row drawn for each account, item and config: where a new picture is shown.
const looksShotRows = new Map();
function looksShotDraw() { for (const [k, r] of [...looksShotRows]) { if (r.row.isConnected) r.draw(); else looksShotRows.delete(k); } }

// (Looks, step 3) "Paste a look code": a friend's look drawn like your own, with what you don't have marked (its name
// opens its page in Mímir, which says where to get it) and the colours in palettes you don't have.
let looksPasted = '';
function looksPasteBox() {
  if (typeof PantheonLookCode === 'undefined') return null;
  const result = el('div', { class: 'looks-pasted' });
  const area = el('textarea', { class: 'field forge-notes', rows: '2', placeholder: 'Paste a look code here (it starts with PANL1.)', 'aria-label': 'A look code from a friend' });
  area.value = looksPasted;
  area.addEventListener('input', () => { looksPasted = area.value; });
  const showIt = () => {
    const d = PantheonLookCode.decode(area.value);
    if (!d.ok) { result.replaceChildren(el('p', { class: 'dim', role: 'status' }, d.error)); return; }
    const inv = typeof accountInventory !== 'undefined' ? accountInventory : null;
    const c = PantheonLooks.readConfig(PantheonLookCode.toConfig(d), 0, { nameOf: looksNameOf });
    const named = looksNameOf(d.item), what = named ? named.name : 'a ' + d.thing;
    const head = el('p', {}, 'A look for ', typeof itemPageName === 'function' && named ? itemPageName(d.item, named.name) : what, '.');
    const kids = [head];
    if (!inv) kids.push(el('p', { class: 'dim' }, 'Load your account in Inventory to see which parts and palettes you have.'));
    if (d.unshared) kids.push(el('p', { class: 'dim' }, PantheonFormat.plural(d.unshared, 'part') + ' of it couldn\u2019t be put in the code.'));
    kids.push(...looksConfig(c, { owned: inv ? PantheonLookCode.ownedSkins(inv) : null, kind: d.kind }));
    kids.push(el('p', { class: 'dim' }, 'Pantheon can\u2019t change your looks in the game: set it by hand in the Arsenal.'));
    result.replaceChildren(...kids);
  };
  const go = el('button', { class: 'btn btn-main', type: 'button', onclick: () => {
    showIt();
    if (typeof ganeshaVendors !== 'undefined' && ganeshaVendors === null && typeof loadGaneshaVendors === 'function') loadGaneshaVendors().then(() => { if (result.isConnected) showIt(); }, () => {});
  } }, 'Show the look');
  const d = el('details', { class: 'looks-paste' }, el('summary', {}, 'Paste a look code'), area, el('div', { class: 'row-actions' }, go), result);
  if (looksPasted) { d.open = true; showIt(); }
  return d;
}

// (Looks) Where a part you don't have comes from: tags from the wiki's shop table (ganesha.js's vendors, read once),
// each with the offer in words as its tooltip. null when nothing says.
function looksTags(id) {
  if (typeof ganeshaVendors === 'undefined' || !ganeshaVendors || typeof PantheonGoals === 'undefined') return null;
  const offers = PantheonGoals.offersFor(ganeshaVendors, id), tags = PantheonLooks.sourceTags(offers);
  if (!tags.length) return null;
  const tip = offers.slice(0, 4).map(PantheonGoals.offerText).join('\n');
  return el('span', { class: 'looks-tags' }, ...tags.map(t => el('span', { class: 'looks-tag', title: tip }, t)));
}

// (2026-12-20) A config's parts laid out where they attach (engine/looks.js layout): a body-shaped grid of areas (head,
// back, the two sides, chest, sigils and emblems, skin, legs, at the feet; holster and attachments for weapons), each
// with its parts and their slot names. On a narrow window the grid becomes a list in the same order (parts.css).
function looksBody(c, o) {
  const kind = o.kind || 'O', cls = kind === 'W' ? 'weapon' : kind === 'C' ? 'companion' : 'frame';
  const areas = PantheonLooks.layout(c.parts, kind);
  return el('div', { class: 'looks-body looks-body-' + cls, role: 'list', 'aria-label': 'Parts, where they sit' }, ...areas.map(a =>
    el('div', { class: 'looks-area looks-area-' + a.area, role: 'listitem' }, el('div', { class: 'looks-area-name dim' }, a.label),
      el('ul', { class: 'looks-parts', 'aria-label': a.label }, ...a.parts.map(p => el('li', { class: 'looks-part' },
        o.owned && typeof itemPageName === 'function' ? itemPageName(p.id, p.name) : typeof itemPicture === 'function' ? itemPicture(p.picture || p.id, 's', p.name) : null,
        el('span', { class: 'looks-part-text' }, o.owned ? null : el('span', {}, p.name),
          p.slot && p.slot !== a.label ? el('span', { class: 'looks-slot dim' }, p.slot) : null,
          o.owned && !o.owned.has(p.id) ? el('span', { class: 'looks-missing' }, ' You don\u2019t have this') : null,
          o.owned && !o.owned.has(p.id) ? looksTags(p.id) : null)))))));
}

// One config's parts and colours. opts.share: the Copy look code button's look; opts.owned: a reader's skins (a Set),
// to mark the parts they don't have (a pasted look); opts.kind: the item's kind for the body layout ('F', 'W', 'C', 'O').
function looksConfig(c, opts) {
  const o = opts || {}, out = [];
  if (o.share && typeof PantheonLookCode !== 'undefined') out.push(looksShareRow(o.share, c, o.picture));
  if (o.picture) out.push(looksPictureRow(o.picture));
  if (c.parts.length) out.push(el('h3', {}, 'Parts'), looksBody(c, o));
  if (c.unresolved) out.push(el('p', { class: 'dim' }, c.unresolved + (c.unresolved === 1 ? ' part is a skin' : ' parts are skins') + ' you own that Pantheon’s copy of your account doesn’t name yet.'));
  if (c.unknown) out.push(el('p', { class: 'dim' }, PantheonFormat.plural(c.unknown, 'part') + ' Pantheon can’t name yet (new to the game, or not in its data).'));
  if (!c.parts.length && !c.unknown && !c.unresolved) out.push(el('p', { class: 'dim' }, 'Default parts.'));
  if (c.colours.length) {
    const S = PantheonLooks.SLOTS, used = S.filter(s => c.colours.some(b => b.slots.some(x => x.key === s.key)));
    const head = el('tr', {}, el('th', {}, ''), ...used.map(s => el('th', { scope: 'col' }, s.label)));
    const rows = c.colours.map(b => el('tr', {}, el('th', { scope: 'row' }, b.label), ...used.map(s => {
      const x = b.slots.find(y => y.key === s.key);
      if (!x) return el('td', { class: 'dim' }, '-');
      const alpha = x.alpha < 1 ? ' (' + Math.round(x.alpha * 100) + '% opaque)' : '';
      const where = looksPlace(x.hex, !!o.owned);
      return el('td', {}, el('span', { class: 'looks-swatch', role: 'img', 'aria-label': b.label + ' ' + s.label + ': ' + x.hex + alpha + (where ? ', ' + where.text : ''), title: x.hex + alpha, style: 'background:' + x.hex }),
        ' ', el('code', {}, x.hex), where ? el('div', { class: 'looks-where dim' }, where.text) : null);
    })));
    out.push(el('h3', {}, 'Colours'), el('div', { class: 'table-wrap' }, el('table', { class: 'data looks-colours' }, head, ...rows)));
  } else out.push(el('p', { class: 'dim' }, 'Default colours.'));
  return out;
}
