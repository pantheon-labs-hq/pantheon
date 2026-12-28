// Ebisu: standing, trade-ins and shops (plan 24, docs/planning/24-syndicates-vendors-in-pantheon.md).
// Step 1: the Standing tab: every syndicate's rank and standing, how far to max, today's limit left, what your
// trade-ins are worth and where they are best spent. The numbers come from app/js/engine/standing.js, a port of the
// Syndicates & Vendors tool's rules, over the account's inventory and app/data/wiki/standing.json.
// Uses main.js's el(), account, accountInventory, currentAccountMeta(), catalogueById; blocks.js; pictures.js.
'use strict';

let ebisuConfig = null;      // app/data/wiki/standing.json; null = not asked yet, false = being read or not there
let ebisuProblem = '';
const ebisuState = { showAll: {}, allTips: false,   // showAll: syndicate tag -> its trade-ins with a count of zero are listed too; allTips: every tip, not the first ten
  shop: '', vendor: '', hideOwned: false, whole: false, query: '',   // the Shops tab: the open shop, its vendor filter, two switches, the search words
  cat: 'all', from: '',   // (plan 33 step 2) the shop's category tab; where the shop was opened from ('standing', 'search' or '')
  searchCat: 'all', searchAll: false, focus: '' };   // (step 3) the search's category, "Out of stock too", the ware to scroll to when a shop opens
// Opens a shop (from a card, a search, the Operations tab) and leaves one.
function ebisuShopOpen(tag, from) {
  Object.assign(ebisuState, { shop: tag, vendor: '', cat: 'all', from: from || '' });
  if (typeof PantheonBlocks !== 'undefined' && PantheonBlocks.rememberTab) PantheonBlocks.rememberTab('ebisu', 'shops');
  ebisuRedraw();
  window.scrollTo(0, 0);
}
function ebisuShopLeave() { Object.assign(ebisuState, { shop: '', vendor: '', cat: 'all', from: '' }); }
let ebisuShops = null;       // app/data/wiki/shops.json, prepared; null = not asked yet, false = being read or not there
let ebisuTraits = null, ebisuTraitsFor = '';   // what the game data says about items, for the loaded game data
let ebisuStock = null;       // /api/ebisu/stock (the wiki's report of Acrithis's picks); null = not asked yet
let ebisuStockAt = 0;
let ebisuSeen = null, ebisuSeenFor = '';   // /api/ebisu/seen for the current account: { known, seen }; null = not asked yet
let ebisuNightwave = null;   // app/data/wiki/nightwave.json (each season's rank rewards); null = not asked yet
// ---------- What the helper keeps whole for an account: the shopping list, and what is hidden from the shops ----------
// (2026-12-27) Read, changed and saved whole. A click before the answer had come, or after it had failed, saved a list of
// one over the account's own; an answer that came after a change of account was taken for the new one's. Nothing is saved
// now before this account's list was read, and a save that fails is taken back and said (ebisuKeepProblem).
let ebisuKeepProblem = '';
function ebisuKeptStore(address, what, empty) {
  const store = { key: '', read: false, value: empty(), asking: null, failedAt: 0 };
  // Whether this account's was never asked for, or could not be read half a minute ago or longer.
  store.wanted = key => !!key && (store.key !== key || (!store.read && !store.asking && Date.now() - store.failedAt > 30000));
  store.load = key => {
    if (store.key === key && store.asking) return store.asking;
    store.key = key; store.read = false; store.value = empty();
    const mine = store.asking = (async () => {
      let got = null, problem = null;
      try { got = await api(address + '?key=' + key); } catch (e) { problem = e; }
      if (store.asking !== mine) return;   // another account was asked for meanwhile
      store.asking = null;
      if (got) { store.value = Object.assign(empty(), got); store.read = true; ebisuKeepProblem = ''; }
      else { store.failedAt = Date.now(); ebisuKeepProblem = plainProblem('Couldn\'t read your ' + what + '.', problem); }
      ebisuRedraw();
    })();
    return mine;
  };
  // `next` makes the new value of the one that is kept. Gives whether it was saved.
  store.change = async next => {
    const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null, key = meta && meta.key;
    if (!key) return false;
    if (store.key !== key || !store.read) await store.load(key);
    if (store.key !== key || !store.read) return false;
    const before = store.value, value = next(before);
    store.value = value; ebisuRedraw();
    let saved = null;
    try { saved = await api(address, { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ key }, value)) }); ebisuKeepProblem = ''; }
    catch (e) { ebisuKeepProblem = plainProblem('Couldn\'t save your ' + what + '.', e); }
    if (store.value === value) store.value = saved ? Object.assign(empty(), saved) : before;   // else a later change is on its way
    ebisuRedraw();
    return !!saved;
  };
  return store;
}
// The shopping list of the current account.
const ebisuList = ebisuKeptStore('/api/ebisu/list', 'shopping list', () => ({ items: [] }));
function ebisuOnList(tag, w) { const k = PantheonShops.wareKey(tag, w); return ebisuList.value.items.some(e => e.key === k); }
// Puts a ware on the list, or takes it off.
function ebisuToggleList(tag, w) {
  const k = PantheonShops.wareKey(tag, w);
  return ebisuList.change(was => ({ items: was.items.some(e => e.key === k) ? was.items.filter(e => e.key !== k) : was.items.concat([PantheonShops.listEntry(tag, w, Date.now())]) }));
}
// A picture from the WARFRAME Wiki by its file name (only files the shop table names; the helper keeps them).
function ebisuWikiPicture(file, size) {
  if (!file || typeof userSettings === 'undefined') return pictureBlank(size || 'm', '');
  const q = encodeURIComponent(String(file)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return pictureImg('/wikipic?file=' + q, size || 'm', '');
}
// The wiki's stock report, asked again when the kept answer is older than half an hour.
async function ebisuLoadStock() {
  ebisuStockAt = Date.now();
  if (ebisuStock === null) ebisuStock = false;
  try { ebisuStock = await api('/api/ebisu/stock'); } catch (e) { if (!ebisuStock) ebisuStock = false; }
  ebisuRedraw();
}
// The "seen" mark of the current account.
async function ebisuLoadSeen(key) {
  ebisuSeenFor = key; ebisuSeen = false;
  try { ebisuSeen = await api('/api/ebisu/seen?key=' + key); } catch (e) { ebisuSeen = false; }
  ebisuRedraw();
}
async function ebisuSaveSeen(key, seen) {
  try { ebisuSeen = await api('/api/ebisu/seen', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ key, seen }) }); } catch (e) { /* the notice stays until it can be kept */ }
  ebisuRedraw();
}
// The in-game news as the stock rules read it.
function ebisuNews() {
  let posts = [];
  try { posts = (huginnData && huginnData.posts) || []; } catch (e) { posts = []; }
  return posts.filter(p => p && p.source === 'world').map(p => ({ text: String(p.title || ''), posted: Number(p.publishedAt) || 0, start: Number(p.startsAt) || null, end: Number(p.endsAt) || null, url: p.link || '' }));
}

// (Plan 33 step 4, s57) What you hid from the shops: items by name, hidden everywhere (every shop, search, Can buy
// now), and categories left out of "All" (each keeps its own tab). Kept by the helper per account (the owner,
// 2026-12-02). Before this, wares hidden from "Can buy now" were kept in this browser under EBISU_HIDDEN_KEY: they
// are moved to the helper once, by name.
const EBISU_HIDDEN_KEY = 'pantheon.ebisu.hidden';
const ebisuHidden = ebisuKeptStore('/api/ebisu/hidden', 'hidden items', () => ({ items: [], cats: [] }));   // { items: [{ key, name }], cats: [] }
async function ebisuLoadHidden(key) {
  await ebisuHidden.load(key);
  if (!ebisuHidden.read) return;
  let old = [];
  try { const v = JSON.parse(localStorage.getItem(EBISU_HIDDEN_KEY) || '[]'); old = Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.length < 400) : []; } catch (e) { old = []; }
  if (old.length) {
    const moved = await ebisuHidden.change(was => {
      const items = was.items.slice();
      for (const k of old) { const name = k.split('|')[2]; const hk = PantheonShops.hiddenKey(name); if (name && hk && !items.some(i => i.key === hk)) items.push({ key: hk, name }); }
      return { items, cats: was.cats };
    });
    if (moved) { try { localStorage.removeItem(EBISU_HIDDEN_KEY); } catch (e) { /* kept: tried again next time */ } }
  }
}
function ebisuHiddenState() {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (meta && ebisuHidden.wanted(meta.key)) ebisuLoadHidden(meta.key);
  return ebisuHidden.value;
}
function ebisuHiddenKeys() { return new Set(ebisuHiddenState().items.map(i => i.key)); }
function ebisuHiddenCats() { return new Set(ebisuHiddenState().cats); }
function ebisuHideItem(name, hide) {
  const key = PantheonShops.hiddenKey(name);
  if (!key) return false;
  return ebisuHidden.change(was => ({ items: was.items.filter(i => i.key !== key).concat(hide ? [{ key, name: String(name).slice(0, 160) }] : []), cats: was.cats }));
}
function ebisuHideCat(cat, hide) { return ebisuHidden.change(was => ({ items: was.items, cats: was.cats.filter(c => c !== cat).concat(hide ? [cat] : []) })); }
function ebisuShowAllItems() { return ebisuHidden.change(was => ({ items: [], cats: was.cats })); }
function ebisuRedraw() { if (typeof ebisuCalloutClose === 'function') ebisuCalloutClose(); if (typeof current !== 'undefined' && current === 'ebisu') { const main = document.getElementById('main'); swapMain(main, renderEbisu(), 'ebisu'); } }
function ebisuNumber(n) { return Math.round(Number(n) || 0).toLocaleString('en-US'); }
// A game thing's name from the game data, without DE's tags; null when the game data does not know it.
function ebisuName(id) {
  let row = null;
  try { row = catalogueById ? catalogueById.get(id) : null; } catch (e) { row = null; }
  return row && row.name ? PantheonNames.tidy(row.name) : null;
}
async function ebisuLoad() {
  ebisuConfig = false;
  try {
    const a = await fetch('/data/wiki/standing.json');
    if (!a.ok) throw new Error('HTTP ' + a.status);
    ebisuConfig = await a.json();
    ebisuProblem = '';
  } catch (e) { ebisuConfig = false; ebisuProblem = 'The standing table could not be read (' + ((e && e.message) || e) + ').'; }
  ebisuRedraw();
}
// The report for the account as it is now (also used by Home and Kairos once they show standing).
function ebisuReport() {
  if (!ebisuConfig || typeof accountInventory === 'undefined' || !accountInventory) return null;
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  return PantheonStanding.report(accountInventory, ebisuConfig, { now: Date.now(), snapshotAt: meta ? (Number(meta.sourceTime) || Number(meta.importedAt) || 0) : 0, name: ebisuName,
    owned: typeof PantheonProgress !== 'undefined' && PantheonProgress.isOwned && typeof account !== 'undefined' && account ? id => PantheonProgress.isOwned(account, id) : null });
}

function ebisuBar(done, total, label) {
  const share = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
  return el('span', { class: 'progress syn-bar', role: 'img', 'aria-label': label || (ebisuNumber(done) + ' of ' + ebisuNumber(total)) }, el('i', { style: 'width:' + (share * 100).toFixed(1) + '%' }));
}
// (2026-12-19, polish pass) A number of days: whole from 10 up ("2,537", not "2537.4"), one decimal below.
function ebisuDays(d) { return d >= 10 ? ebisuNumber(Math.round(d)) : String(Math.round(d * 10) / 10); }
function ebisuIn(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  // (2026-12-19, polish pass) Days from 24 hours, as Kairos's clocks (PantheonKairos.span): from 48, it wrote "The stock
  // changes in 33 h 5 min" under "Weekly reset in 1 d 9 h".
  if (m >= 1440) { const h = Math.floor((m % 1440) / 60); return Math.floor(m / 1440) + ' d' + (h ? ' ' + h + ' h' : ''); }
  return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min';
}

// Every syndicate's and vendor's picture (S&V's icons, app/img/syndicates, from each one's wiki page; sources.json there):
// by shop tag, [file, dark]. A dark picture sits on a light tile. The game's own sigil is the fallback for a tag not here.
const EBISU_ICONS = { SteelMeridianSyndicate: ['SteelMeridianSyndicate.png', false], ArbitersSyndicate: ['ArbitersSyndicate.png', false], CephalonSudaSyndicate: ['CephalonSudaSyndicate.png', false], PerrinSyndicate: ['PerrinSyndicate.png', false], RedVeilSyndicate: ['RedVeilSyndicate.png', false], NewLokaSyndicate: ['NewLokaSyndicate.png', false], CetusSyndicate: ['CetusSyndicate.png', false], QuillsSyndicate: ['QuillsSyndicate.png', false], SolarisSyndicate: ['SolarisSyndicate.png', false], VoxSyndicate: ['VoxSyndicate.png', true], VentKidsSyndicate: ['VentKidsSyndicate.png', false], EntratiSyndicate: ['EntratiSyndicate.png', false], NecraloidSyndicate: ['NecraloidSyndicate.png', false], ZarimanSyndicate: ['ZarimanSyndicate.png', false], EntratiLabSyndicate: ['EntratiLabSyndicate.png', false], HexSyndicate: ['HexSyndicate.png', false], ConclaveSyndicate: ['ConclaveSyndicate.png', false], LibrarySyndicate: ['LibrarySyndicate.png', false], KahlSyndicate: ['KahlSyndicate.png', false], NightcapJournalSyndicate: ['NightcapJournalSyndicate.png', false], SteelPath: ['SteelPath.png', false], Palladino: ['Palladino.png', true], BaroKiTeer: ['BaroKiTeer.png', true], Varzia: ['Varzia.png', true], Acrithis: ['Acrithis.png', false], CephalonMelica: ['CephalonMelica.png', true], KayaVelasco: ['KayaVelasco.png', false], KoumeiShrine: ['KoumeiShrine.jpg', true], AspirantZorba: ['AspirantZorba.png', true], OrdisVendor: ['OrdisVendor.png', true], DevilsTriad: ['DevilsTriad.png', true], Hunhow: ['Hunhow.png', true], ErgoGlastHolokey: ['ErgoGlastHolokey.png', false], NaberusEvent: ['NaberusEvent.png', true], BellyOfTheBeastEvent: ['BellyOfTheBeastEvent.png', true], EightClawEvent: ['EightClawEvent.png', false], EventSyndicate: ['EventSyndicate.png', false], NightwaveShop: ['Nightwave.png', false] };
function ebisuEmblem(tag, name, size) {
  const i = EBISU_ICONS[tag];
  if (i) return el('span', { class: 'syn-emblem syn-emblem-' + (size || 'm') + (i[1] ? ' syn-emblem-dark' : ''), 'aria-hidden': 'true' }, pictureImg(pictureStamp('/img/syndicates/' + i[0]), size || 'm', ''));
  const B = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks : null, id = B && B.syndicateEmblemId(name || ebisuShopName(tag));
  return id ? itemPicture(id, size || 'm', '') : null;
}

// One syndicate's card.
function ebisuCard(r, rep, ctx) {
  const B = typeof PantheonBlocks !== 'undefined' ? PantheonBlocks : null;
  const head = el('div', { class: 'syn-head' },
    ebisuEmblem(r.tag, r.name, 'm'),
    el('div', { class: 'syn-title' }, el('strong', {}, r.name),
      el('span', { class: 'dim' }, r.maxRank > 0 ? 'Rank ' + r.rank + ' of ' + r.maxRank + (r.hostile ? ' · hostile to you' : '') + (r.pledged ? ' · pledged' : '') : r.noStanding ? '' : 'No ranks'),
      // (Redesign, s57) The ranks as pips: lit up to yours (none lit when hostile).
      r.maxRank > 0 ? el('span', { class: 'rank-pips', role: 'img', 'aria-label': 'Rank ' + r.rank + ' of ' + r.maxRank }, ...Array.from({ length: r.maxRank }, (_, k) => el('i', { class: !r.hostile && k < r.rank ? 'on' : '' }))) : null));
  const kids = [head];
  // (s58, plan 39 B) A free gift earned at a rank and not taken yet, and a Relay syndicate whose initiation is not
  // done; both read from the inventory, their meaning not yet checked in the game (shown only when they apply).
  const gifts = r.giftsWaiting || [];
  if (gifts.length) kids.push(el('p', { class: 'ok' }, 'Free gift not taken for rank ' + gifts.join(', ') + ': pick it from ' + r.name + '\'s offerings. [?]'));
  if (r.initiated === false) kids.push(el('p', { class: 'dim' }, 'Not initiated with ' + (typeof PantheonLabels !== 'undefined' && PantheonLabels.inSentence ? PantheonLabels.inSentence(r.name) : r.name) + ' yet. [?]'));
  if (!r.noStanding) {
    if (r.rankLimit != null && r.rankLimit !== 0) kids.push(el('div', { class: 'syn-line' }, ebisuBar(Math.abs(r.rankStanding), Math.abs(r.rankLimit), 'Standing in this rank'),
      el('span', {}, ebisuNumber(r.rankStanding) + ' / ' + ebisuNumber(r.rankLimit) + (r.maxRank > 0 ? ' in this rank' : ''))));
    kids.push(el('p', { class: r.maxed ? 'ok' : '' }, r.maxed ? 'At max standing.' + (r.stashValue > 0 ? ' Spend some first; your trade-ins can refill it.' : '')
      : ebisuNumber(r.roomToCap) + ' to max' + (r.countsTowardLimit && !r.noDailyLimit ? ': about ' + r.daysToCap + (r.daysToCap === 1 ? ' day' : ' days') + ' at the full daily limit' : '') + '.'));
    if (r.roomBeforeRankUp != null && !r.maxed && r.roomBeforeRankUp === 0) kids.push(el('p', { class: 'bad' }, 'This rank is full: rank up in the game before you earn more.'));
  }
  if (r.hasDailyLimit && !r.noDailyLimit) kids.push(el('div', { class: 'syn-line' }, ebisuBar(r.leftToday, r.dailyLimit, 'Standing left to earn today'),
    el('span', {}, ebisuNumber(r.leftToday) + ' left today' + (r.sharedLimit ? ' (one limit for all six)' : ''))));
  // (s57, the owner: "all medallions/currencies collapsed, cards of one size") Trade-ins, currencies, a vendor's
  // stock and the card's note are small buttons that open over the card, so every card keeps the same size.
  const drops = [];
  const heldItems = r.items.filter(i => i.count > 0), all = !!ebisuState.showAll[r.tag], shown = all ? r.items : heldItems;
  if (r.items.length) {
    const chip = i => el('li', { class: i.count > 0 ? '' : 'syn-none' }, /^\/Lotus\//.test(i.type) ? itemPicture(i.type, 's', '') : el('span', { class: 'shop-cur-pic' }),
      el('span', {}, i.name), el('b', {}, '\u00d7' + ebisuNumber(i.count)), el('span', { class: 'dim' }, i.each > 0 ? '= ' + ebisuNumber(i.value) : ''));
    drops.push(ebisuDrop('syn-drop', [el('span', {}, 'Trade-ins'), el('span', { class: r.stashValue > 0 ? 'shop-more' : 'dim' }, r.stashValue > 0 ? ebisuNumber(r.stashValue) : 'none')],
      'The trade-ins ' + r.name + ' takes for standing, what you hold of each and what it is worth',
      el('p', {}, r.stashValue > 0 ? ebisuNumber(r.stashValue) + ' standing' + (r.countsTowardLimit ? ' (' + r.stashInDaysOfLimit + (r.stashInDaysOfLimit === 1 ? ' day' : ' days') + ' of the daily limit)' : ' (medallions skip the daily limit)') : 'None held.',
        r.tradeInVendor ? el('span', { class: 'dim' }, ' Turned in at ' + r.tradeInVendor + '.') : null),
      shown.length ? el('ul', { class: 'plain shop-drop-list no-names' }, ...shown.map(chip)) : null,
      r.items.length > heldItems.length ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-expanded': String(all), onclick: () => { ebisuState.showAll[r.tag] = !all; ebisuRedraw(); } },
        all ? 'Show only what I hold' : 'Show all ' + r.items.length + ' kinds') : null));
  }
  if (r.currencies.length && !r.shopOnly) {
    const first = r.currencies[0];
    drops.push(ebisuDrop('syn-drop', [el('span', {}, r.currencies.length === 1 ? first.name : 'Currencies'), el('span', { class: 'shop-more' }, r.currencies.length === 1 ? ebisuNumber(first.count) : String(r.currencies.length))],
      'What you hold of the currencies ' + r.name + ' uses',
      el('ul', { class: 'plain shop-drop-list no-names' }, ...r.currencies.map(c => el('li', {}, c.type ? itemPicture(c.type, 's', '') : el('span', { class: 'shop-cur-pic' }), el('span', {}, c.name), el('b', {}, ebisuNumber(c.count)), el('span', {}))))));
  }
  if (r.shop) {
    const sh = r.shop;
    drops.push(ebisuDrop('syn-drop', [el('span', {}, sh.vendor), el('span', { class: sh.countAll ? 'shop-more' : 'ok' }, sh.countAll ? String(sh.countAll) : '\u2713')], 'What ' + sh.vendor + ' sells that you do not own',
      el('p', {}, sh.countAll === 0 ? 'You own everything ' + sh.vendor + ' sells.' : sh.countAll + (sh.countAll === 1 ? ' ware' : ' wares') + ' you do not own cost ' + ebisuNumber(sh.needAll) + '. Stock: about ' + sh.weeksAll + (sh.weeksAll === 1 ? ' week' : ' weeks') + ' at ' + sh.perWeek + ' a week.')));
  }
  if (r.note) drops.push(ebisuDrop('syn-drop', [el('span', {}, 'About')], 'About ' + r.name, el('p', { class: 'syn-note' }, r.note)));
  if (drops.length) kids.push(el('div', { class: 'syn-drops' }, ...drops));
  // (Plan 33 step 2) Its shop: what you lack there, and the button that opens it.
  const shopLine = ebisuShopLine(r.tag, ctx, 'standing');
  if (shopLine) kids.push(shopLine);
  return el('article', { class: 'card syn-card' + (r.hostile ? ' syn-hostile' : '') + (r.maxed && !r.noStanding ? ' syn-maxed' : '') + (shopLine ? ' syn-has-shop' : ''), 'data-syndicate': r.tag }, ...kids);
}

function ebisuStandingTab(rep) {
  const S = PantheonStanding, parts = [];
  // The day's limit and the reset.
  // (Redesign, s57) The day at a glance: what is left of the daily limit as a ring, and what the trade-ins are worth.
  const worth = rep.factions.reduce((s, r) => s + r.stashValue, 0) + rep.flexible.reduce((s, x) => s + x.value, 0);
  const used = rep.dailyCap > 0 ? Math.max(0, Math.min(1, 1 - (rep.relayLeftToday || 0) / rep.dailyCap)) : 0;
  parts.push(el('div', { class: 'hero' },
    el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Relay syndicates, left today'),
      el('div', { class: 'ebisu-left' }, typeof PantheonCharts !== 'undefined' ? PantheonCharts.scoreRing(Math.round(used * 100), 100, { size: 84, text: Math.round(used * 100) + '%', label: 'used', colour: 'var(--accent)' }) : null,
        el('div', {}, el('div', { class: 'hero-num' }, el('b', {}, ebisuNumber(rep.relayLeftToday)), el('span', {}, 'of ' + ebisuNumber(rep.dailyCap))),
          el('div', { class: 'hero-sub' }, 'One limit for the six relay syndicates (16,000 + 500 for each Mastery Rank; yours ' + rep.masteryRank + '). Resets in ' + ebisuIn(rep.nextResetAt - Date.now()) + '.')))),
    el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Trade-ins you hold'),
      el('div', { class: 'hero-num' }, el('b', {}, ebisuNumber(worth)), el('span', {}, 'standing')),
      el('div', { class: 'hero-sub' }, rep.dailyCap > 0 ? 'About ' + ebisuDays(worth / rep.dailyCap) + ' days of the daily limit, across every syndicate. Medallions skip the limit.' : 'Across every syndicate.'))));
  if (rep.capIsEstimated) parts.push(el('p', { class: 'dim', role: 'status' }, 'Your inventory was last read before today\'s reset, so "left today" assumes the full limit until the next read.'));
  // (s58, plan 39 B) The syndicate you are pledged to and the trades left today, from the inventory.
  const sumE = typeof account !== 'undefined' && account && account.summary ? account.summary : null;
  // (Bug hunt 2026-12-17, BH-003) Each part spread into el(): a list given as one child was written out as
  // "[object HTMLElement],18.".
  if (sumE && (sumE.pledged || sumE.tradesLeft != null)) parts.push(el('p', {},
    ...(sumE.pledged ? [el('b', {}, 'Pledged to: '), sumE.pledged + '. '] : []),
    ...(sumE.tradesLeft != null ? [el('b', {}, 'Trades left today: '), ebisuNumber(sumE.tradesLeft) + (rep.capIsEstimated ? ' as of the last read, before the reset; it has refilled since.' : '.')] : [])));

  // The tips, in the order the rules give them.
  if (rep.tips.length) {
    const MARK = { covered: '✓', low: '!', maxed: '■', hostile: '✗', rank: '▲', backlog: '…', flex: '↔' };
    const shownTips = ebisuState.allTips ? rep.tips : rep.tips.slice(0, 10);
    parts.push(el('section', { class: 'section' }, el('h2', {}, 'Worth knowing'),
      el('ul', { class: 'plain syn-tips ebisu-tips' }, ...shownTips.map(t => el('li', { class: 'figure syn-tip syn-tip-' + t.kind }, el('span', { class: 'syn-tip-mark', 'aria-hidden': 'true' }, MARK[t.kind] || '•'), el('span', {}, t.text)))),
      rep.tips.length > 10 ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-expanded': String(ebisuState.allTips), onclick: () => { ebisuState.allTips = !ebisuState.allTips; ebisuRedraw(); } },
        ebisuState.allTips ? 'Show the first ten' : 'Show all ' + rep.tips.length) : null));
  }

  // Every syndicate and vendor, group by group (plan 33 step 2: the cards are the way into the shops, as in S&V).
  ebisuWantShops();
  const ctx = ebisuShops ? ebisuContext(rep) : null;
  for (const g of S.groups(rep)) {
    const rows = g.rows;
    if (!rows.length) continue;
    parts.push(el('section', { class: 'section' }, el('h2', {}, g.place ? g.group + ': ' + g.place : g.group),
      g.group === 'New' ? el('p', { class: 'dim' }, 'Found in your inventory but not in Pantheon\'s table yet (a game update can add these).') : null,
      el('div', { class: 'syn-grid ebisu-cards' }, ...rows.map(r => ebisuCard(r, rep, ctx)))));
  }

  // Trade-ins more than one syndicate takes.
  const flex = rep.flexible.filter(x => x.count > 0);
  if (flex.length) parts.push(el('section', { class: 'section' }, el('h2', {}, 'Trade-ins several syndicates take'),
    el('div', { class: 'miss-cards no-names' }, ...flex.map(x => el('div', { class: 'figure miss-card' }, el('span', { class: 'miss-pic' }, itemPicture(x.type, 'm', '')),
      el('div', { class: 'figure-name' }, ebisuNumber(x.count) + ' \u00d7 ' + x.name), el('div', { class: 'figure-value' }, ebisuNumber(x.value)),
      el('div', { class: 'figure-note' }, x.bestTarget && x.bestRoom > 0 ? 'best spent on ' + x.bestTarget + ' (' + ebisuNumber(x.bestRoom) + ' still to max there)' : 'every syndicate that takes them is covered: keep them for after you spend'))))));

  parts.push(plainDetails('ebisu.standing.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'Your inventory counts standing from rank 0 up; the game shows it within the current rank. Each rank holds 5,000, 22,000, 44,000, 70,000, 99,000 and 132,000 standing, so max is 372,000 at rank 5. Below zero the ranks hold 5,000, 22,000 and 44,000.'),
    el('p', { class: 'dim' }, 'Left today comes from your inventory, as of its last read. Relay medallions (500, 1,000 and 5,000) do not count toward the daily limit; everything else does: gems, fish, debt-bonds, toroids, cores, tokens, Voidplumes, Voca and the like.'),
    el('p', { class: 'dim' }, 'Standing is spent at vendors, so trade-ins worth more than the room to max are not lost: they refill it after you spend. The trade-in values and rank rules were gathered from the WARFRAME Wiki and checked in the game by the Syndicates & Vendors tool; Pantheon uses the same rules.')));
  return parts;
}

function renderEbisu() {
  const parts = [el('h1', {}, 'Ebisu'), el('p', { class: 'lead' }, 'Standing and trade: what you can still earn today, what your trade-ins are worth, and where it is best spent.')];
  if (ebisuConfig === null) { ebisuLoad(); parts.push(el('p', { class: 'dim' }, 'Reading the standing table…')); return parts; }
  if (!ebisuConfig) { parts.push(el('p', { class: ebisuProblem ? 'bad' : 'dim' }, ebisuProblem || 'Reading the standing table…')); return parts; }
  if (typeof account === 'undefined' || !account || !accountInventory) { parts.push(noAccountLine('Your standing with each syndicate shows here once your account is loaded.')); return parts; }
  const rep = ebisuReport();
  if (!rep) { parts.push(el('p', { class: 'dim' }, 'Nothing to show yet.')); return parts; }
  // New syndicate items since you last looked (plan 24 step 3).
  // (Plan 56) The standing on screen, for the assistant's card of this page.
  if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.remember('ebisu', { onTab: 'standing', numbers: rep.factions.filter(r => r.group !== 'New').slice(0, 10).map(r => ({ what: r.name, value: 'rank ' + r.rank + ', ' + ebisuNumber(r.standing) + ' standing' + (r.hasDailyLimit && !r.noDailyLimit ? ', ' + ebisuNumber(r.leftToday) + ' left today' : '') })) });
  const tabs = [
    { id: 'standing', label: 'Standing', count: rep.factions.filter(r => r.group !== 'New').length, draw: () => [ebisuNewItems(rep), ...ebisuStandingTab(rep)] },
    { id: 'shops', label: 'Shops', draw: () => ebisuShopsTab(rep) }
  ];
  const metaNow = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (metaNow && ebisuList.wanted(metaNow.key)) ebisuList.load(metaNow.key);
  if (ebisuKeepProblem) parts.push(plainStatus(ebisuKeepProblem));
  tabs.push({ id: 'list', label: 'Shopping list', count: ebisuList.value.items.length || null, draw: () => ebisuListTab(rep) });
  if (rep.nightwave && rep.nightwave.seasons.length) tabs.push({ id: 'nightwave', label: 'Nightwave', draw: () => ebisuNightwaveTab(rep) });
  // Operations: shown only while one runs or is announced.
  const ops = ebisuOperations(rep);
  if (ops.length) tabs.push({ id: 'operations', label: 'Operations', count: ops.length, draw: () => ebisuOperationsTab(rep, ops) });
  parts.push(subTabs('ebisu', tabs));
  return parts;
}

// ---------- New syndicate items (a folded line at the top of the Standing tab) ----------
function ebisuNewItems(rep) {
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (!meta || !meta.key) return null;
  if (ebisuSeen === null || ebisuSeenFor !== meta.key) { ebisuLoadSeen(meta.key); return null; }
  if (!ebisuSeen) return null;
  const R = PantheonRotations, entries = R.seenEntries(rep), cmp = R.compareSeen(entries, ebisuSeen.seen || {});
  // The first look, or a count that went down: the mark moves by itself (nothing to announce).
  if (cmp.changed && !ebisuNewItems.saving) {
    ebisuNewItems.saving = true;
    ebisuSaveSeen(meta.key, cmp.seen).then(() => { ebisuNewItems.saving = false; });
    return null;
  }
  if (!cmp.gains.length) return null;
  const markAll = () => { const seen = Object.assign({}, cmp.seen); for (const e of entries) seen[e.key] = e.count; ebisuSaveSeen(meta.key, seen); };
  const byFaction = new Map();
  for (const g of cmp.gains) { const f = g.entry.faction || 'Other'; if (!byFaction.has(f)) byFaction.set(f, []); byFaction.get(f).push(g); }
  // (Plan 33 step 4) Each item opens the shop that takes it; when several do, a click lists them to pick from.
  const takers = type => rep.factions.filter(r => r.group !== 'New' && ((r.items || []).some(i => i.type === type) || (r.currencies || []).some(c => c.type === type)) && (!ebisuShops || ebisuShops.shops[r.tag]));
  const chip = g => {
    const inner = [/^\/Lotus\//.test(g.entry.type) ? itemPicture(g.entry.type, 's', '') : null, el('span', {}, '+' + ebisuNumber(g.gain) + ' ' + g.entry.name),
      g.entry.each > 0 ? el('span', { class: 'dim' }, ' = ' + ebisuNumber(g.gain * g.entry.each) + ' standing') : null];
    const shops = takers(g.entry.type);
    if (!shops.length) return el('span', { class: 'need-chip' }, ...inner);
    if (shops.length === 1) return el('button', { class: 'need-chip notice-open', type: 'button', 'aria-description': 'Open ' + shops[0].name + ', which takes it', onclick: () => ebisuShopOpen(shops[0].tag, '') }, ...inner);
    return el('details', { class: 'notice-pick' }, el('summary', { class: 'need-chip', 'aria-description': shops.length + ' shops take it: pick one' }, ...inner),
      el('div', { class: 'shop-drop-body' }, el('p', { class: 'dim' }, 'Taken by:'), el('ul', { class: 'plain' }, ...shops.map(r => el('li', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => ebisuShopOpen(r.tag, '') }, 'Open ' + r.name + ' →'))))));
  };
  return el('section', { class: 'ebisu-notice', role: 'status' }, el('button', { class: 'btn btn-quiet', type: 'button', onclick: markAll }, 'Mark as seen'),
    plainDetails('ebisu.new', cmp.gains.length + (cmp.gains.length === 1 ? ' new syndicate item' : ' new syndicate items') + ' since you last looked',
    ...[...byFaction.entries()].map(([faction, list]) => el('p', { class: 'chip-row' }, el('span', { class: 'dim' }, faction + ': '),
      ...list.slice(0, 12).map(chip),
      list.length > 12 ? el('span', { class: 'dim' }, 'and ' + (list.length - 12) + ' more') : null)),
    el('p', { class: 'dim' }, 'Click an item to open the shop that takes it.')));
}

// ---------- Operations (event shops, shown only while one runs or is announced) ----------
function ebisuOperations(rep) {
  let world = null;
  try { world = boosterState ? boosterState.world : null; } catch (e) { world = null; }
  if (!world) return [];
  const rot = PantheonRotations.build({ world, news: ebisuNews(), acrithis: null, name: () => null, now: Date.now() });
  const out = [];
  for (const f of (ebisuConfig.factions || []).filter(x => x.eventMatch)) {
    const op = rot.operation(f.eventMatch);
    if (op.state !== 'none') out.push({ faction: f, op });
  }
  return out;
}
function ebisuOperationsTab(rep, ops) {
  const now = Date.now();
  return [el('p', { class: 'dim' }, 'Event shops show here only while their operation runs or is announced, by the game\'s own event list and its in-game news.'),
    el('div', { class: 'syn-grid' }, ...ops.map(x => el('article', { class: 'card syn-card' }, el('div', { class: 'syn-head' }, el('div', { class: 'syn-title' }, el('strong', {}, x.faction.name),
        el('span', { class: x.op.state === 'live' ? 'ok' : 'dim' }, x.op.state === 'live' ? 'Running now' + (x.op.end ? ', for another ' + ebisuIn(x.op.end - now) : '') : 'Announced' + (x.op.start ? ': starts in ' + ebisuIn(x.op.start - now) + (x.op.approx ? ' (about)' : '') : '')))),
      el('p', { class: 'dim' }, x.op.why), x.faction.note ? el('p', { class: 'dim syn-note' }, x.faction.note) : null,
      el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => ebisuShopOpen(x.faction.tag) }, 'Open its shop')))))];
}

// ---------- The Shops tab (plan 24 step 2) ----------
let ebisuBuild = null;       // /api/ebisu/shops: { own, running, progress, report, setting }; null = not asked yet
let ebisuBuildPoll = null;
// (2026-12-19, resilience) Asking for the shop table: the first time, and after a failed read only once a minute
// has gone by, three tries at most (then only the Try again button asks). Every page that needs the table asks
// through ebisuWantShops(), so no draw asks again at once; ebisuShopsState() is what a panel shows meanwhile.
let ebisuShopsTry = { loading: false, failedAt: 0, tries: 0, problem: '' };
const EBISU_SHOPS_RETRY_MS = 60000, EBISU_SHOPS_TRIES = 3;
// Starts a read when one is due; returns the read's promise, or null when none was started.
function ebisuWantShops() {
  const t = ebisuShopsTry;
  if (ebisuShops || t.loading) return null;
  if (ebisuShops === false && !(t.failedAt && t.tries < EBISU_SHOPS_TRIES && Date.now() - t.failedAt >= EBISU_SHOPS_RETRY_MS)) return null;
  return ebisuLoadShops();
}
// The panel for a table not (yet) there: reading, or could not be read with a Try again button.
function ebisuShopsState(redraw) {
  const t = ebisuShopsTry;
  if (ebisuShops || t.loading || !t.problem) return el('p', { class: 'dim', role: 'status' }, 'Reading the shop table\u2026');
  return el('div', { class: 'lo-message', role: 'status', 'data-shops-failed': '1' },
    el('p', { class: 'bad' }, t.problem + (t.tries < EBISU_SHOPS_TRIES ? ' Pantheon tries again in a minute.' : '')),
    el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { t.tries = 0; ebisuShops = null; const p = ebisuLoadShops(); if (typeof redraw === 'function') p.then(redraw); } }, 'Try again'));
}
async function ebisuLoadShops() {
  ebisuShops = false;
  ebisuShopsTry.loading = true;
  try {
    // A table built on this PC (the button below) comes first; the one that ships with Pantheon otherwise.
    let table = null;
    try { const own = await fetch('/api/ebisu/shops/table', { headers: { 'X-Pantheon-Token': TOKEN } }); if (own.ok) table = await own.json(); } catch (e) { table = null; }
    if (!table || !table.shops) {
      const a = await fetch('/data/wiki/shops.json');
      if (!a.ok) throw new Error('HTTP ' + a.status);
      table = await a.json();
    } else table.own = true;
    // (s59) Shops read from the game's screens that the wiki does not list yet (the Tau vendors).
    try { const s = await fetch('/data/shops-seen.json'); if (s.ok) PantheonShops.addSeen(table, await s.json()); } catch (e) { /* the table stands without them */ }
    ebisuShops = PantheonShops.prepare(table);
    ebisuShopsTry = { loading: false, failedAt: 0, tries: 0, problem: '' };
  } catch (e) {
    ebisuShops = false;
    ebisuShopsTry = { loading: false, failedAt: Date.now(), tries: ebisuShopsTry.tries + 1, problem: 'The shop table could not be read (' + ((e && e.message) || e) + ').' };
  }
  ebisuRedraw();
}
// The state of the shop table and of a build of it; while a build runs it is asked again every two seconds, and
// the fresh table is read when the build has finished.
async function ebisuLoadBuild() {
  const was = ebisuBuild && ebisuBuild.running;
  try { ebisuBuild = await api('/api/ebisu/shops'); } catch (e) { if (ebisuBuild === null) ebisuBuild = false; }
  clearTimeout(ebisuBuildPoll);
  if (ebisuBuild && ebisuBuild.running) ebisuBuildPoll = setTimeout(ebisuLoadBuild, 2000);
  else if (was) { ebisuShops = null; }
  ebisuRedraw();
}
async function ebisuStartBuild() {
  try { await fetch('/api/ebisu/shops/build', { method: 'POST', headers: { 'X-Pantheon-Token': TOKEN } }); } catch (e) { /* the status below says what happened */ }
  ebisuLoadBuild();
}
// The part of the Shops tab about where the table comes from, with the button that reads the shops again.
function ebisuBuildSection() {
  if (ebisuBuild === null) { ebisuBuild = false; ebisuLoadBuild(); }
  const b = ebisuBuild || {}, r = b.report, kids = [el('h3', {}, 'The shop table')];
  const read = ebisuShops && ebisuShops.readAt ? new Date(ebisuShops.readAt).toLocaleDateString() : '';
  kids.push(el('p', {}, ebisuShops && ebisuShops.own ? 'In use: the table built on this PC' + (read ? ' on ' + read : '') + '.' : 'In use: the table that came with Pantheon' + (read ? ', read from the wiki on ' + read : '') + '.'));
  // (s52) The watch for a game update: game data downloaded after the table was read may bring vendors and wares the
  // table does not have yet.
  const dataAt = typeof dataStatus !== 'undefined' && dataStatus && dataStatus.current ? Number(dataStatus.current.at) || Number(new Date(dataStatus.current.at)) || 0 : 0;
  if (!b.running && ebisuShops && ebisuShops.readAt && dataAt > Number(ebisuShops.readAt)) kids.push(el('p', { class: 'lo-message', role: 'status', 'data-shops-stale': '1' },
    'The game data on this PC (downloaded ' + new Date(dataAt).toLocaleDateString() + ') is newer than this shop table. A game update can add vendors and wares: read the shops again to pick them up.'));
  if (b.running) kids.push(el('p', { role: 'status' }, 'Reading the shops from the wiki\u2026 ' + (b.progress && b.progress.total ? b.progress.done + ' of ' + b.progress.total + ' shops' + (b.progress.phase ? ' (' + b.progress.phase + ')' : '') : 'starting') + '. You can keep using Pantheon meanwhile.'));
  else {
    const btn = el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { btn.disabled = true; ebisuStartBuild(); } }, 'Read the shops again from the wiki');
    if (b.setting === 'off') btn.disabled = true;
    kids.push(el('div', { class: 'row-actions' }, btn), el('p', { class: 'dim' }, b.setting === 'off' ? 'Reading from the WARFRAME Wiki is switched off in Settings.'
      : 'About 75 small requests to the WARFRAME Wiki, a quarter of a second apart; it takes a minute or two. Nothing about you is sent. It needs AlecaFrame\'s item lists on this PC. The new table is used only if it passes Pantheon\'s checks; otherwise the one in use stays.'));
  }
  if (r) {
    kids.push(el('p', { class: r.ok ? 'ok' : 'bad' }, r.ok ? 'Last build here, ' + new Date(r.builtAt).toLocaleString() + ': ' + (r.counts ? ebisuNumber(r.counts.wares) + ' wares in ' + r.counts.shops + ' shops, ' + ebisuNumber(r.counts.linked) + ' matched to a game item' : 'done') + '.'
      : 'The last build here did not pass, so the table in use stayed: ' + r.problem));
    if (r.ok && (r.unknownIds || r.nameDiffers)) kids.push(plainDetails('ebisu.build.check', 'Second check: ' + (r.unknownIds + r.nameDiffers) + ' wares to look at',
      el('p', { class: 'dim' }, 'Every ware matched to a game item is checked a second time against the game\'s own data. These did not agree (the game does not know the item, or calls it something else), so "owned" may be wrong for them.'),
      el('ul', { class: 'no-names' }, ...r.disagreements.map(d => el('li', {}, d.ware + ' (' + ebisuShopName(d.shop) + '): ' + d.note)))));
    if (r.ok && r.changes && r.changes.length) kids.push(plainDetails('ebisu.build.changes', 'What changed in ' + r.changes.length + (r.changes.length === 1 ? ' shop' : ' shops'),
      el('ul', {}, ...r.changes.map(c => el('li', {}, c.name + ': ' + c.before + ' wares before, ' + c.after + ' now (' + c.added + ' new, ' + c.removed + ' gone, ' + c.changed + ' changed).'))),
      r.repaired && r.repaired.length ? el('p', { class: 'dim' }, 'Kept as they were, because most of their wares went missing (a wiki page probably failed to load): ' + r.repaired.map(ebisuShopName).join(', ') + '.') : null));
  }
  return el('section', { class: 'section' }, ...kids);
}
// Everything a ware's tile needs to know about the account and the game data.
function ebisuContext(rep) {
  let build = '';
  try { build = String(catalogueBuild) + '|' + (catalogue ? catalogue.length : 0); } catch (e) { build = ''; }
  if (!ebisuTraits || ebisuTraitsFor !== build) {
    let files = null, cat = null;
    try { files = gameFiles; cat = catalogue; } catch (e) { files = null; }
    ebisuTraits = PantheonOwned.traits(files || {}, cat || []);
    ebisuTraitsFor = build;
  }
  // What is in stock now: Baro, Varzia and the events from the world view Pantheon already reads; the news from
  // Huginn; Acrithis's picks from the wiki's report.
  let world = null;
  try { world = boosterState ? boosterState.world : null; } catch (e) { world = null; }
  if (ebisuStock === null || Date.now() - ebisuStockAt > 1800000) ebisuLoadStock();
  try { if (huginnData === null && typeof loadHuginn === 'function') loadHuginn().then(ebisuRedraw); } catch (e) { /* no news: operations go by the event list alone */ }
  const now = Date.now();
  const rot = PantheonRotations.build({ world, news: ebisuNews(), acrithis: ebisuStock ? ebisuStock.acrithis : null, name: id => ebisuTraits.nameOf(id), now });
  // Varzia: the game's own list of what she has now replaces the wiki's.
  const varzia = ebisuShops && ebisuShops.shops.Varzia;
  if (varzia) {
    if (!varzia.wikiWares) varzia.wikiWares = varzia.wares;
    const live = PantheonRotations.varziaWares(world, id => ebisuTraits.nameOf(id), ebisuShops.bundles);
    // (plan 33) The game's list says nothing of category, trading or picture: the wiki's ware of that name does.
    if (live) for (const w of live) {
      const wiki = varzia.wikiWares.find(x => String(x.name) === String(w.name));
      if (wiki) for (const k of ['cat', 'trade', 'file']) if (wiki[k] != null && w[k] == null) w[k] = wiki[k];
    }
    varzia.wares = live && live.length ? live : varzia.wikiWares;
    varzia.live = !!(live && live.length);
  }
  // (plan 33 step 5) The Coda and Tenet weapons' element bonus this turn, from the wiki's player-reported tables.
  const valence = PantheonShops.valence(ebisuStock ? ebisuStock.valence : null, now);
  return { owned: PantheonOwned.index((typeof accountInventoryNow !== 'undefined' && accountInventoryNow) || accountInventory, ebisuConfig), traits: ebisuTraits, config: ebisuConfig, table: ebisuShops, report: rep, rot, now, valence, read: ebisuReadIndex() };
}
function ebisuShopName(tag) { return ebisuShops && ebisuShops.shops[tag] ? ebisuShops.shops[tag].name : PantheonLabels.name(String(tag || '').replace(/Manifest$/, '')); }

// ---------- A ware's tile (plan 33 step 1, s57: what S&V's tiles show) ----------
// The wiki's page names for wares whose page is called something else (app/data/wiki/wiki-pages.json).
let ebisuWikiPages = null;   // null = not asked yet, false = being read or not there
async function ebisuLoadWikiPages() {
  ebisuWikiPages = false;
  try { const a = await fetch('/data/wiki/wiki-pages.json'); if (a.ok) ebisuWikiPages = (await a.json()).pages || {}; } catch (e) { ebisuWikiPages = false; }
  if (ebisuWikiPages) ebisuRedraw();
}
function ebisuWikiUrl(name) {
  if (ebisuWikiPages === null) ebisuLoadWikiPages();
  return PantheonShops.wikiUrl(name, ebisuWikiPages || {});
}
// Small line symbols for the tile (24 x 24, drawn in the text colour): tradeable, built, reusable, mastery, wiki.
const EBISU_GLYPHS = {
  trade: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4',
  built: 'M14.5 3.5l6 6-2.5 2.5-6-6zM13 8l-9 9 3 3 9-9',
  reusable: 'M19 11a7 7 0 0 0-12.5-4.3L5 8.5M5 4v4.5h4.5M5 13a7 7 0 0 0 12.5 4.3l1.5-1.8M19 20v-4.5h-4.5',
  star: 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z',
  wiki: 'M3 5.5h6.5a2.5 2.5 0 0 1 2.5 2.5v11.5a2 2 0 0 0-2-2H3zM21 5.5h-6.5A2.5 2.5 0 0 0 12 8v11.5a2 2 0 0 1 2-2h7z'
};
function ebisuGlyph(kind, cls, label, filled) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ware-glyph ' + (cls || ''));
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', EBISU_GLYPHS[kind]);
  path.setAttribute('fill', filled ? 'currentColor' : 'none'); path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);
  return el('span', { class: 'ware-ico', role: 'img', 'aria-label': label, title: label }, svg);
}
// A currency's picture: the syndicate's emblem for standing, the wiki's credits icon (as names.js shows it), the
// game's picture of the currency's item; null when there is none (a syndicate without an emblem, a currency the game
// data does not name), and the price says the currency's name instead.
function ebisuCurrencyPicture(currency, tag, ctx) {
  const c = String(currency || '');
  if (c === 'standing') {
    return ebisuEmblem(tag, ebisuShopName(tag), 's');
  }
  if (/^credits$/i.test(c)) return typeof userSettings !== 'undefined' && userSettings && userSettings.wikiData === 'off' ? null : pictureImg('/wikipic?file=Credits64.png', 's', 'credits');
  const id = PantheonShops.currencyId(c, ctx);
  return id ? itemPicture(id, 's', c) : null;
}
// "25,000" with the currency's picture, or "25,000 credits" when it has none.
function ebisuCost(cost, currency, tag, ctx) {
  return el('span', { class: 'ware-cost', title: ebisuNumber(cost) + ' ' + currency }, ebisuNumber(cost), ebisuCurrencyMark(currency, tag, ctx, ' '));
}
// The currency's picture, or its name (before: what goes in front of the name); a picture that cannot be had turns
// into the name too.
function ebisuCurrencyMark(currency, tag, ctx, before) {
  const pic = ebisuCurrencyPicture(currency, tag, ctx);
  if (!pic) return el('span', {}, (before || '') + currency);
  pic.classList.add('ware-cur');
  const box = el('span', { class: 'ware-cur-box' }, pic);
  // (pictureImg's own handler puts a blank in the picture's place first; this one runs after it)
  pic.addEventListener('error', () => { const blank = box.querySelector('.pic-none'); if (blank) blank.replaceWith((before || '') + currency); }, { once: true });
  return box;
}
// "1.2M", "4.9k": a count on a small corner.
function ebisuShort(n) {
  const v = Number(n) || 0;
  return v >= 1e6 ? (Math.round(v / 1e5) / 10) + 'M' : v >= 1e4 ? Math.round(v / 1e3) + 'k' : ebisuNumber(v);
}
// The game data's row of a ware's item (its category, a mod's top rank).
function ebisuItemRow(id) { try { return catalogueById ? catalogueById.get(id) || null : null; } catch (e) { return null; } }
function ebisuTopRank(row) {
  const e = row && row.entry;
  if (!e) return null;
  return Array.isArray(e.levelStats) && e.levelStats.length ? e.levelStats.length - 1 : e.fusionLimit != null ? Number(e.fusionLimit) : null;
}

// The tile's pop-up on a click: your copies at each rank (mods, arcanes), or what a blueprint builds; with the wiki
// page and the shopping list. One at a time; Escape, a click beside it or the page drawing itself again close it.
let ebisuCalloutBox = null;
function ebisuCalloutClose() {
  if (!ebisuCalloutBox) return;
  const box = ebisuCalloutBox;
  ebisuCalloutBox = null;
  box.remove();
  if (box.ebisuFrom && document.contains(box.ebisuFrom)) box.ebisuFrom.focus({ preventScroll: true });
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ebisuCalloutBox) { e.stopPropagation(); ebisuCalloutClose(); } }, true);
document.addEventListener('mousedown', e => { if (ebisuCalloutBox && !ebisuCalloutBox.contains(e.target) && !(ebisuCalloutBox.ebisuFrom && ebisuCalloutBox.ebisuFrom.contains(e.target))) ebisuCalloutClose(); });
function ebisuCalloutLines(t) {
  const w = t.ware, row = ebisuItemRow(t.ids[0]), cat = row ? row.category : '', lines = [];
  let title = '';
  if (cat === 'Mod' || cat === 'Arcane') {
    title = 'Your copies';
    const top = ebisuTopRank(row);
    for (const c of t.copies || []) lines.push({ label: 'Rank ' + c.rank + (top != null && c.rank >= top ? ' (max)' : ''), value: '\u00d7' + ebisuNumber(c.count), cls: top != null && c.rank >= top ? 'ware-c-gold' : '' });
    if (!lines.length) lines.push({ label: 'You don\'t have any', value: '', cls: 'dim' });
  } else if (t.isBlueprint) {
    const pn = t.product ? (ebisuName(t.product) || '') : '', fn = t.finalId ? ebisuName(t.finalId) : null;
    title = fn ? 'Builds ' + (pn && pn.indexOf(fn) < 0 ? fn + ' ' + pn : pn || fn) + ', part of ' + fn : 'Builds ' + (pn || 'an item the game data does not name');
    if (t.reusable) lines.push({ label: 'Reusable', value: 'yes, it stays after building', cls: 'ware-c-ok' }, { label: 'Blueprint', value: t.owned ? 'you have it' : 'not yet', cls: t.owned ? 'ware-c-ok' : '' });
    else {
      const inUse = t.usedIn ? ebisuName(t.usedIn) : null;
      lines.push({ label: 'Built', value: t.usedIn ? 'yes, it is in your ' + (inUse || 'modular item') : t.productOwned ? 'yes, you have it' : t.built ? 'yes (you do not have one now)' : 'not yet', cls: t.productOwned ? 'ware-c-blue' : '' });
    }
  }
  if (t.mastery && (t.isBlueprint || !title)) lines.push({ label: 'Mastery', value: t.mastery.mastered ? 'mastered (rank ' + t.mastery.max + ')' : t.mastery.started ? 'rank ' + t.mastery.rank + ' of ' + t.mastery.max + ', not mastered' : 'not mastered', cls: t.mastery.mastered ? 'ware-c-gold' : '' });
  if (t.valence) lines.push({ label: 'Element bonus', value: t.valence.element + ' +' + t.valence.pct + '%' + (t.valence.stale ? " (may be last turn's)" : ''), cls: '' });
  if (!title) title = String(w.name);
  return { title, lines };
}
function ebisuCalloutOpen(tileNode, t, tag) {
  const again = ebisuCalloutBox && ebisuCalloutBox.ebisuFrom === tileNode;
  ebisuCalloutClose();
  if (again) return;
  const w = t.ware, c = ebisuCalloutLines(t), url = t.wikiName ? ebisuWikiUrl(t.wikiName) : null, listed = ebisuOnList(tag, w);
  const box = el('div', { class: 'ware-callout', role: 'dialog', 'aria-label': String(w.name) },
    el('div', { class: 'ware-callout-name' }, String(w.name)), c.title !== String(w.name) ? el('div', { class: 'ware-callout-title' }, c.title) : null,
    c.lines.length ? el('dl', { class: 'ware-callout-lines' }, ...c.lines.flatMap(l => [el('dt', {}, l.label), el('dd', { class: l.cls || '' }, l.value)])) : null,
    el('div', { class: 'row-actions' },
      url ? el('a', { class: 'btn btn-quiet', href: url, target: '_blank', rel: 'noopener noreferrer', onclick: () => ebisuCalloutClose() }, ebisuGlyph('wiki', '', 'Wiki'), ' Wiki') : null,
      el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { ebisuCalloutClose(); ebisuToggleList(tag, w); } }, listed ? '\u2713 On your shopping list: take it off' : '+ Add to shopping list'),
      // (2026-12-25) Tell me when it is sold: for a ware of a shop's rotation (app/js/alerts.js; kept for Kairos's Alerts tab).
      typeof alertsToggleItem === 'function' && alertsState && ['baro', 'steelpath', 'weekloop', 'acrithis', 'event'].indexOf(w.rotation) >= 0
        ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { ebisuCalloutClose(); alertsToggleItem(String(w.name), ebisuRedraw); } }, alertsHasItem(w.name) ? '\u2713 You hear when it is sold: stop that' : 'Tell me when it is sold') : null,
      // (Plan 56) Ask the local AI about this ware (no button while the AI is off).
      typeof askAboutButton === 'function' ? askAboutButton({ kind: 'ware', name: String(w.name), facts: [{ what: 'Shop', value: ebisuShopName(tag) }, { what: 'Price', value: t.prices.options.length ? PantheonShops.priceText(t.prices) : String(w.extra || '') },
        { what: 'Rank needed', value: w.rank != null ? String(w.rank) + (w.rankTitle ? ' (' + w.rankTitle + ')' : '') : '' }, { what: 'You can pay now', value: t.afford === true ? 'yes' : t.afford === false ? 'no' : '' },
        { what: 'Your rank is high enough', value: w.rank != null ? (t.locked ? 'no' : 'yes') : '' }, { what: 'You own it', value: t.owned ? 'yes' : 'no' }].concat(c.lines.map(l => ({ what: l.label, value: l.value }))) }) : null,
      // (plan 33 step 4) Hide it everywhere: every shop, search and Can buy now.
      el('button', { class: 'btn btn-quiet', type: 'button', 'aria-description': 'Hide ' + w.name + ' in every shop, in search and in Can buy now; Show again on the Shops tab, under Hidden', onclick: () => { ebisuCalloutClose(); ebisuHideItem(w.name, true); } }, 'Hide everywhere')));
  box.ebisuFrom = tileNode;
  document.body.append(box);
  // Under the tile, kept inside the window.
  const r = tileNode.getBoundingClientRect(), bw = box.offsetWidth, bh = box.offsetHeight;
  const left = Math.max(8, Math.min(r.left, window.innerWidth - bw - 8)), below = r.bottom + 6 + bh <= window.innerHeight - 8;
  box.style.left = (left + window.scrollX) + 'px';
  box.style.top = ((below ? r.bottom + 6 : Math.max(8, r.top - bh - 6)) + window.scrollY) + 'px';
  ebisuCalloutBox = box;
  const first = box.querySelector('a, button');
  if (first) first.focus({ preventScroll: true });
}

// (Plan 33 step 5) A Coda or Tenet weapon's element bonus this turn: a badge in the element's colour (with its icon),
// and the words for the hover text. "?" when the wiki's report is older than this turn (it may be last turn's).
function ebisuValenceText(v) {
  const when = d => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return 'Element bonus this turn: ' + v.element + ' +' + v.pct + '% until ' + when(v.until) + ' (players report it on the WARFRAME Wiki' + (v.reported ? '; last reported ' + when(v.reported) : '') +
    (v.stale ? "; the report is older than this turn, so it may be last turn's" : '') + ').';
}
function ebisuValenceBadge(v) {
  const icon = typeof damageIcon === 'function' ? damageIcon(v.element) : null;
  return el('div', { class: 'ware-valence dmg-c-' + v.element + (v.stale ? ' ware-valence-stale' : ''), title: ebisuValenceText(v) }, icon, el('span', {}, v.element + ' ' + v.pct + '%' + (v.stale ? '?' : '')));
}
// One ware as a tile: the symbols down its side, its picture with badges, name, price with the currencies'
// pictures, what you have of it in the corner, and its wiki page.
function ebisuWareTile(t, tag, row, ctx, where, onOpen) {
  // (2026-12-18, labels audit: the tip ran "?Critical Precision20 Nightwave Creds+ List" together.) The tile is named
  // by the ware alone (aria-label), which the hover card shows as its heading, so the tip starts at the price; a name
  // too long for that heading (over 48 letters) stays in the tip. Every line ends as a sentence, so the card's run of
  // text keeps its breaks.
  const w = t.ware, S = PantheonShops, tip = String(w.name).length > 48 ? [String(w.name)] : [];
  const fmt = ebisuNumber;
  if (t.prices.options.length) tip.push('Price: ' + S.priceText(t.prices) + (t.read && !t.read.differs ? ' (read from your screen ' + formatLocal(t.read.at) + ')' : ''));
  else if (w.extra) tip.push(String(w.extra));
  if (w.rank != null) tip.push('Needs rank ' + w.rank + (w.rankTitle ? ': ' + w.rankTitle : ''));
  if (where) tip.push(where); else if (w.vendor) tip.push('Sold by ' + w.vendor);
  if (t.owned) tip.push('You own it' + (t.count > 1 ? ' (' + fmt(t.count) + ')' : '') + '.');
  else if (t.count > 0) tip.push('You have ' + fmt(t.count) + (t.stack ? ' (it is used up, so you can always buy more).' : '.'));
  else if (!t.linked && !t.ids.length) tip.push('Not matched to a game item, so Pantheon cannot tell whether you have it.');
  if (typeof sinceTip === 'function') for (const id of t.ids) { const since = sinceTip(id); if (since) tip.push(since); }
  if (t.trade) tip.push('Tradeable with other players.');
  if (t.reusable) tip.push('A reusable blueprint: it stays after you build, so you only buy it once.');
  else if (t.isBlueprint) tip.push(t.productOwned ? (t.usedIn ? 'Built: it is part of a modular item of yours.' : 'Built: you have what this makes.') : t.built ? 'Built before (you do not have one now).' : 'Not built yet.');
  if (t.mastery && t.mastery.mastered) tip.push('Mastered (rank ' + t.mastery.max + ').');
  else if (t.mastery) tip.push(t.mastery.started ? 'Rank ' + t.mastery.rank + ' of ' + t.mastery.max + ', not mastered yet.' : 'Not mastered.');
  if (t.locked) tip.push('Needs a higher rank than yours.');
  if (t.limit) tip.push(t.limit.text + (t.limit.next ? ' Next reset in ' + ebisuIn(t.limit.next - ctx.now) + '.' : ''));
  if (t.state === 'now') tip.push('In the current rotation.');
  else if (t.state === 'out') tip.push('Not in the current rotation.');
  else if (t.state === 'unknown') tip.push('Rotating stock the game does not publish: it may be on sale today. Check the vendor in the game.');
  if (t.valence) tip.push(ebisuValenceText(t.valence));
  if (w.mr) tip.push('Needs Mastery Rank ' + w.mr + '.');
  if (w.lastSeen) tip.push('Last offered ' + w.lastSeen + '.');
  if (w.alsoAt) tip.push('Also sold at ' + w.alsoAt + '.');
  // The price line: every part of the price, with the currencies' pictures; random and unknown prices in words.
  let price;
  if (t.prices.options.length) {
    const line = [];
    t.prices.options.forEach((option, i) => { if (i) line.push(el('span', { class: 'dim ware-join' }, 'or')); option.forEach((p, j) => { if (j) line.push(el('span', { class: 'dim ware-join' }, '+')); line.push(ebisuCost(p.cost, p.currency, tag, ctx)); }); });
    price = el('div', { class: 'ware-price' + (t.afford === true && !t.owned && !t.locked ? ' ware-can' : '') }, ...line);
    if (t.read && t.read.differs) tip.push('The shop showed ' + S.priceText({ options: [t.read.parts] }) + ' on your screen (' + formatLocal(t.read.at) + '), another price than this list has, so Pantheon does not say whether you can pay.');
    else if (t.afford === true && !t.owned) tip.push('You can pay for it now.');
    else if (t.afford === null) tip.push('Pantheon cannot count one of its currencies, so it does not say whether you can pay.');
  } else if (t.random && t.random.parts.length) {
    price = el('div', { class: 'ware-price dim' }, t.random.pick + ' of', ...t.random.parts.map((p, i) => ebisuCurrencyMark(p.name, tag, ctx, i ? ', ' : ' ')));
    tip.push('Random price: ' + t.random.pick + ' of these, amounts picked when the offer appears: ' + t.random.parts.map(p => fmt(p.lo) + '-' + fmt(p.hi) + ' ' + p.name).join(', ') + '.');
  } else price = el('div', { class: 'ware-price dim' }, /^Price not published/.test(String(w.extra || '')) ? 'Price unknown' : /^Price varies/.test(String(w.extra || '')) ? 'Price varies' : /^Random price/.test(String(w.extra || '')) ? 'Random price' : 'No price listed');
  // The game's own picture of the thing; for a ware with no game item, the wiki's picture of it. Its badges: the
  // rank it needs, Now or ? for rotating stock, and the buy limit.
  const picture = itemPicture(t.ids[0] || '', 'm', '', { file: w.file, product: w.product, category: w.cat || '' });   // (2026-12-18) the game's picture, else the wiki's, else the kind's glyph
  const pic = el('div', { class: 'ware-pic' }, picture,
    w.rank != null ? el('span', { class: 'ware-badge ware-b-rank' + (t.locked ? ' ware-b-locked' : ''), 'aria-hidden': 'true' }, String(w.rank)) : null,
    t.state === 'now' ? el('span', { class: 'ware-badge ware-b-now', 'aria-hidden': 'true' }, 'NOW') : t.state === 'unknown' ? el('span', { class: 'ware-badge ware-b-unknown', 'aria-hidden': 'true' }, '?') : null,
    t.limit ? el('span', { class: 'ware-badge ware-b-limit', 'aria-hidden': 'true' }, t.limit.short) : null);
  // Down the side: tradeable, built (blue when built, grey when not), reusable, mastery (gold when mastered).
  const icons = [ebisuGlyph('cat-' + ebisuCatOf(t), 'ware-g-cat', ebisuCatLabel(ebisuCatOf(t)))];
  if (t.trade) icons.push(ebisuGlyph('trade', 'ware-g-trade', 'Tradeable with other players'));
  if (t.isBlueprint && !t.reusable) icons.push(ebisuGlyph('built', t.built ? 'ware-g-on-blue' : 'ware-g-off', t.productOwned ? 'Built: you have what this makes' : t.built ? 'Built before (you do not have one now)' : 'Not built yet'));
  if (t.reusable) icons.push(ebisuGlyph('reusable', 'ware-g-trade', 'Reusable blueprint: it stays after you build'));
  if (t.mastery) icons.push(ebisuGlyph('star', t.mastery.mastered ? 'ware-g-on-gold' : 'ware-g-off', t.mastery.mastered ? 'Mastered (rank ' + t.mastery.max + ')' : t.mastery.started ? 'Not mastered: rank ' + t.mastery.rank + ' of ' + t.mastery.max : 'Not mastered', !!t.mastery.mastered));
  // The corner: a tick (with the count) when owned, else the count you hold; under it, the wiki page.
  const mark = t.owned ? el('span', { class: 'ware-tick', 'aria-description': 'You own it' }, '\u2713' + (t.count > 1 ? ' ' + ebisuShort(t.count) : '')) : t.count > 0 ? el('span', { class: 'ware-count', title: 'You have ' + fmt(t.count) }, '\u00d7' + ebisuShort(t.count)) : null;
  const url = t.wikiName ? ebisuWikiUrl(t.wikiName) : null;
  const wiki = url ? el('a', { class: 'ware-wiki', href: url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Open ' + t.wikiName + ' on the WARFRAME Wiki', onclick: ev => ev.stopPropagation() }, ebisuGlyph('wiki', '', 'Wiki')) : null;
  const listed = ebisuOnList(tag, w);
  const listBtn = el('button', { class: 'btn btn-quiet ware-list-btn' + (listed ? ' ware-listed' : ''), type: 'button', 'aria-pressed': String(listed), 'aria-description': listed ? 'Take it off your shopping list' : 'Put it on your shopping list',
    'aria-label': (listed ? 'Take ' : 'Put ') + w.name + (listed ? ' off your shopping list' : ' on your shopping list'), onclick: ev => { ev.stopPropagation(); ebisuToggleList(tag, w); } }, listed ? '\u2713 On list' : '+ List');
  const lead = ebisuCalloutLines(t);
  if (lead.lines.length) tip.push(t.isBlueprint ? 'Click for what it builds.' : 'Click for your copies at each rank.');
  // Tints: green when you own it, blue when you have what a blueprint builds; faded when locked, not on sale now,
  // or rotating stock the game does not publish.
  const cls = 'ware-tile' + (t.owned ? ' ware-have' : t.productOwned ? ' ware-prod' : '') + (t.locked || t.state === 'out' ? ' ware-faded' : t.state === 'unknown' ? ' ware-unknown' : '') + (t.locked ? ' ware-locked' : '');
  if (onOpen) tip.push('Click to open its shop at it.');
  const node = el('div', { class: cls, role: 'group', 'aria-label': String(w.name), 'aria-description': tip.map(s => /[.!?]$/.test(s) ? s : s + '.').join('\n'), tabindex: '0', 'data-ware-key': PantheonShops.wareKey(tag, w) },
    el('div', { class: 'ware-icons' }, ...icons), pic,
    el('div', { class: 'ware-text' }, el('div', { class: 'ware-name' }, String(w.name)), price, t.valence ? ebisuValenceBadge(t.valence) : null, where ? el('div', { class: 'dim ware-where' }, where) : null,
      el('div', { class: 'ware-marks' }, listBtn)),
    // (Index plan step 4) Its item page in Mimir, beside the wiki link, for a ware matched to a game item.
    el('div', { class: 'ware-corner' }, mark, wiki, t.ids[0] && typeof itemPageButton === 'function' ? itemPageButton(t.ids[0], String(w.name)) : null));
  // (a search result opens its shop instead of the pop-up)
  const open = onOpen || (() => ebisuCalloutOpen(node, t, tag));
  node.addEventListener('click', open);
  node.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === node) { e.preventDefault(); open(); } });
  return node;
}

// (Plan 33 step 2, s57: shops open from their cards, as in S&V; the owner, 2026-12-02: "drop it, do it S&V's way".)
// What a shop's card says about the shop: how many wares, how many you lack, can pay for and are in this rotation,
// when Baro or Varzia change, and how much of it you own, with the button that opens it.
function ebisuShopLine(tag, ctx, from) {
  if (!ctx || !ebisuShops || !ebisuShops.shops[tag]) return null;
  const list = PantheonShops.tiles(tag, ctx);
  if (!list.length) return null;
  const linked = list.filter(t => t.linked), lack = linked.filter(t => !t.owned && !(t.built && !t.reusable)).length, can = list.filter(t => t.afford === true && !t.owned && !t.locked && t.state !== 'out').length;
  const fresh = list.filter(t => t.state === 'now' && !t.owned).length, when = [];
  if (tag === 'BaroKiTeer' && ctx.rot && ctx.rot.baro) when.push(...(ctx.rot.baro.active ? ['Here for ', ebisuUntil(ctx.rot.baro.leave)] : ctx.rot.baro.arrive ? ['Arrives in ', ebisuUntil(ctx.rot.baro.arrive)] : ['Away']));
  if (tag === 'Varzia' && ctx.rot && ctx.rot.varziaUntil > ctx.now) when.push('This rotation ends in ', ebisuUntil(ctx.rot.varziaUntil));
  return el('div', { class: 'syn-shop' },
    linked.length ? el('span', { class: 'meter shop-own', role: 'img', 'aria-label': (linked.length - lack) + ' of ' + linked.length + ' owned', title: (linked.length - lack) + ' of the ' + linked.length + ' wares Pantheon can check are yours' }, el('i', { style: 'width:' + ((linked.length - lack) / linked.length * 100).toFixed(1) + '%' })) : null,
    el('p', { class: 'syn-shop-text' }, el('span', {}, list.length + (list.length === 1 ? ' ware' : ' wares') + ' \u00b7 ' + lack + ' you do not have'),
      can ? el('span', { class: 'ok' }, ' \u00b7 ' + can + ' you can pay for now') : null, fresh ? el('span', { class: 'shop-now' }, ' \u00b7 ' + fresh + ' in this rotation you do not have') : null,
      when.length ? el('span', { class: 'dim' }, ' \u00b7 ', ...when) : null),
    el('button', { class: 'btn btn-secondary syn-open', type: 'button', 'data-shop': tag, onclick: ev => { ev.stopPropagation(); ebisuShopOpen(tag, from); } }, 'Open shop \u2192'));
}
// The Shops tab with no shop open: the shops no card on the Standing tab covers (the Nightwave offerings before a
// season is known, a shop a game update added), as cards of their own.
function ebisuShopList(rep, ctx) {
  const carded = new Set(rep.factions.filter(r => r.group !== 'New').map(r => r.tag));
  const rest = Object.keys(ebisuShops.shops).filter(tag => !carded.has(tag)).map(tag => {
    const line = ebisuShopLine(tag, ctx, '');
    if (!line) return null;
    return el('article', { class: 'card syn-card', 'data-syndicate': tag }, el('div', { class: 'syn-head' }, ebisuEmblem(tag, ebisuShopName(tag), 'm'), el('div', { class: 'syn-title' }, el('strong', {}, ebisuShopName(tag)))), line);
  }).filter(Boolean);
  return [el('p', { class: 'dim' }, 'Every shop opens from its card on the Standing tab' + (rest.length ? '; these have no card there.' : '.') + ' Type above to find a ware in any shop.'),
    rest.length ? el('section', { class: 'section' }, el('h2', {}, 'Other shops'), el('div', { class: 'syn-grid' }, ...rest)) : null];
}

// ---------- The shop screen as S&V draws it (plan 33 step 2, s57) ----------
// The categories a ware is filed under (the builder writes each ware's "cat", S&V's rule; helper/Pantheon.WareCategory.ps1),
// in S&V's order, each with its symbol; Tradeable and Rotating are filters across them.
const EBISU_CATS = [
  { key: 'all', label: 'All', d: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z' },
  { key: 'tradeable', label: 'Tradeable', d: 'M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4', filter: true },
  { key: 'rotating', label: 'Rotating', d: 'M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5', filter: true },
  { key: 'resources', label: 'Resources', d: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9' },
  { key: 'consumables', label: 'Consumables', d: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3M7.5 15h9' },
  { key: 'mods', label: 'Mods', d: 'M6 3h12v18H6zM9 7.5h6M9 11h6M9 14.5h4' },
  { key: 'arcanes', label: 'Arcanes', d: 'M12 2.5l2.4 7.1 7.1 2.4-7.1 2.4-2.4 7.1-2.4-7.1L2.5 12l7.1-2.4z' },
  // (Index plan step 2) The gear categories' names and order are the one kind tree's (PantheonKinds: Warframes,
  // weapons, Companions); the wares in each are S&V's rule, so Vehicles stay with Warframes here, as its note says.
  { key: 'frames', label: PantheonKinds.subLabel('warframes'), note: 'also Vehicles: Archwings, Necramechs and K-Drives', d: 'M12 3a5 5 0 0 1 5 5v3l-2 3H9l-2-3V8a5 5 0 0 1 5-5zM9.5 9h5M6 21c1-4 3.3-6 6-6s5 2 6 6' },
  { key: 'weapons', label: 'Weapons', d: 'M4 4l11 11M14.5 19.5l5-5M17 17l3 3M20 4L9 15M4.5 14.5l5 5M7 17l-3 3' },
  { key: 'companions', label: PantheonKinds.subLabel('companions'), d: 'M8 15.5a4 3.5 0 1 0 8 0 4 3.5 0 1 0-8 0M3.5 10a1.5 2 0 1 0 3 0 1.5 2 0 1 0-3 0M7.5 5.5a1.5 2 0 1 0 3 0 1.5 2 0 1 0-3 0M13.5 5.5a1.5 2 0 1 0 3 0 1.5 2 0 1 0-3 0M17.5 10a1.5 2 0 1 0 3 0 1.5 2 0 1 0-3 0' },
  { key: 'weaponcos', label: 'Weapon cosmetics', d: 'M14 3.5l6.5 6.5-8 8L6 11.5zM6 11.5L3 21l9.5-3' },
  { key: 'framecos', label: 'Warframe cosmetics', d: 'M8.5 3L3 7l3 3.5 2-1V21h8V9.5l2 1L21 7l-5.5-4a3.5 3.5 0 0 1-7 0z' },
  { key: 'othercos', label: 'Other cosmetics', d: 'M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-2 0-1.4-1.2-2.2 0-3h3a4 4 0 0 0 4-4c0-5-4-9-9-9zM7.5 11h.01M10 7h.01M15 7h.01' },
  { key: 'sigils', label: 'Sigils, glyphs & emblems', d: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' },
  { key: 'scenes', label: 'Scenes', d: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M15.5 9h.01' },
  { key: 'keys', label: 'Mission keys', d: 'M15 3.5a5.5 5.5 0 1 1-4.9 8L3 18.6V21h3v-2h2v-2h2l1.2-1.2A5.5 5.5 0 0 1 15 3.5zM16.5 8h.01' },
  { key: 'decor', label: 'Decorations', d: 'M3 11l9-7 9 7M5 9.5V20h14V9.5M10 20v-6h4v6' },
  { key: 'misc', label: 'Miscellaneous', d: 'M4.5 12h1M11.5 12h1M18.5 12h1' }
];
for (const c of EBISU_CATS) EBISU_GLYPHS['cat-' + c.key] = c.d;
function ebisuCatOf(t) { const k = t && t.ware && t.ware.cat; return EBISU_CATS.some(c => c.key === k && !c.filter && k !== 'all') ? k : 'misc'; }
function ebisuInCat(t, cat) { return !cat || cat === 'all' ? true : cat === 'tradeable' ? !!t.trade : cat === 'rotating' ? t.state !== 'perm' : ebisuCatOf(t) === cat; }
function ebisuCatLabel(key) { const c = EBISU_CATS.find(x => x.key === key); return c ? c.label : 'Miscellaneous'; }

// A time that counts down while the page is open ("in 2 h 14 min"): every half minute the text is worked out again.
function ebisuUntil(at, before) {
  return el('span', { class: 'ebisu-until', 'data-until': String(at), 'data-before': before || '' }, (before || '') + ebisuIn(at - Date.now()));
}
// (0.1.89) Not while Pantheon is not in use; once at once when it is back (PantheonActive).
PantheonActive.every(30000, () => {
  for (const n of document.querySelectorAll('.ebisu-until')) n.textContent = (n.dataset.before || '') + ebisuIn(Number(n.dataset.until) - Date.now());
});

// A drop-down beside the category tabs (the currencies, Accepts): its button and what opens under it.
// (s57) One open at a time: opening one, or a click anywhere else, closes the others.
document.addEventListener('click', e => { for (const d of document.querySelectorAll('details.shop-drop[open], details.notice-pick[open]')) if (!d.contains(e.target)) d.open = false; });
function ebisuDrop(cls, summary, title, ...body) {
  const drop = el('details', { class: 'shop-drop ' + (cls || '') }, el('summary', { 'aria-description': title || '' }, ...summary), el('div', { class: 'shop-drop-body' }, ...body));
  // Opened near the window's right edge, the box hangs from the button's right end instead of running out of sight.
  drop.addEventListener('toggle', () => {
    const box = drop.lastElementChild; box.style.left = box.style.right = '';
    if (drop.open && box.getBoundingClientRect().right > document.documentElement.clientWidth - 8) { box.style.left = 'auto'; box.style.right = '0'; }
  });
  return drop;
}
// The currencies the wares in view cost, with what you hold of each: the main one on the button, the rest under it.
function ebisuCurrencyButton(tag, row, list, ctx) {
  const cur = PantheonShops.currencies(tag, row, list, ctx);
  if (!cur.length) return null;
  const name = c => c.currency === 'standing' ? 'Standing' : c.currency.charAt(0).toUpperCase() + c.currency.slice(1);
  const pic = c => { const p = ebisuCurrencyPicture(c.currency, tag, ctx); if (p) p.classList.add('shop-cur-pic'); return p; };
  const held = c => c.held == null ? '?' : ebisuNumber(c.held);
  const head = c => [pic(c), el('span', { class: 'shop-cur-text' }, el('b', {}, held(c)), el('small', {}, name(c)))];
  const tip = c => name(c) + ': ' + held(c) + ' held; ' + c.wares + (c.wares === 1 ? ' ware here costs it' : ' wares here cost it') + (c.held == null ? ' (Pantheon cannot count it)' : '');
  if (cur.length === 1) return el('div', { class: 'shop-drop shop-cur shop-cur-one', 'aria-description': tip(cur[0]) }, ...head(cur[0]));
  return ebisuDrop('shop-cur', [...head(cur[0]), el('span', { class: 'shop-more' }, '+' + (cur.length - 1))], 'Every currency the wares shown here cost, with what you hold',
    el('ul', { class: 'plain shop-drop-list' }, ...cur.map(c => el('li', { 'aria-description': tip(c) }, pic(c) || el('span', { class: 'shop-cur-pic' }), el('span', {}, name(c)), el('b', {}, held(c)),
      el('span', { class: 'dim' }, c.wares + (c.wares === 1 ? ' ware' : ' wares'))))));
}
// What a syndicate takes in trade for standing: what you hold of each, what each gives, and the total.
function ebisuAccepts(row) {
  if (!row || !row.items || !row.items.length) return null;
  const held = row.items.filter(i => i.count > 0), shown = held.length ? held : row.items;
  return ebisuDrop('shop-accepts', [el('span', {}, 'Accepts'), row.stashValue > 0 ? el('span', { class: 'shop-more' }, ebisuNumber(row.stashValue)) : null], 'The trade-ins this syndicate takes for standing',
    el('ul', { class: 'plain shop-drop-list no-names' }, ...shown.map(i => el('li', {}, /^\/Lotus\//.test(i.type) ? itemPicture(i.type, 's', '') : el('span', { class: 'shop-cur-pic' }),
      el('span', {}, i.name), el('b', {}, '×' + ebisuNumber(i.count)), el('span', { class: 'dim' }, i.each > 0 ? '= ' + ebisuNumber(i.value) + ' (' + ebisuNumber(i.each) + ' each)' : '')))),
    el('p', { class: 'dim' }, held.length ? 'In all ' + ebisuNumber(row.stashValue) + ' standing' + (row.countsTowardLimit ? ', counted toward the daily limit.' : '; medallions do not count toward the daily limit.') + (row.tradeInVendor ? ' Turned in at ' + row.tradeInVendor + '.' : '')
      : 'You hold none of these.' + (row.tradeInVendor ? ' Turned in at ' + row.tradeInVendor + '.' : '')));
}
// Under a group's heading: when its limits reset, or how much of a rotation is on sale.
function ebisuSectionNote(sec, base, ctx) {
  if (sec.title === 'Limited, and the limit resets') {
    const seen = new Map();
    for (const t of sec.tiles) if (t.limit && !seen.has(t.limit.per)) seen.set(t.limit.per, t.limit);
    const parts = [];
    for (const [per, lim] of seen) {
      const words = per === 'week' ? 'weekly limits reset Monday 00:00 UTC' : per === 'day' ? 'daily limits reset at 00:00 UTC' : per === '8h' ? 'limits every 8 hours reset (probably 00, 08 and 16 UTC)' : per === 'visit' ? 'limits reset on Baro\'s next visit' : per === 'restock' ? lim.text.replace(/^Limited: \d+ until the/, 'limits reset when the').replace(/\.$/, '') : '';
      if (!words) continue;
      if (parts.length) parts.push(' · ');
      parts.push(words);
      if (lim.next) parts.push(', ', ebisuUntil(lim.next, 'in '));
    }
    return parts.length ? el('p', { class: 'dim shop-sec-note' }, ...parts) : null;
  }
  if (sec.title === 'In stock now') {
    const out = base.filter(t => t.state === 'out').length;
    return out ? el('p', { class: 'dim shop-sec-note' }, sec.tiles.length + ' in stock now · ' + out + ' not this rotation' + (ebisuState.whole ? '' : ' (tick "Show the whole catalogue" to see them)')) : null;
  }
  return null;
}

// One shop's screen.
function ebisuShopScreen(rep, ctx, tag) {
  const S = PantheonShops, shop = ebisuShops.shops[tag], row = rep.factions.find(r => r.tag === tag) || null, parts = [];
  const all = S.tiles(tag, ctx), emblem = ebisuEmblem(tag, shop.name, 'm');
  const ranks = (shop.ranks || []).slice().sort((a, b) => a.rank - b.rank), mine = row ? ranks.find(r => r.rank === row.rank) : null;
  // The header: emblem, name, your rank's insignia and title, and a line with your standing.
  const line = [];
  if (row && row.maxRank > 0) line.push('Rank ' + row.rank + (mine && mine.title ? ' · ' + mine.title : '') + (row.hostile ? ' (hostile to you)' : ''));
  if (row && !row.noStanding) {
    if (row.rankLimit) line.push(ebisuNumber(row.rankStanding) + ' / ' + ebisuNumber(row.rankLimit) + (row.maxRank > 0 ? ' in this rank' : ''));
    line.push(row.maxed ? 'at max standing' : ebisuNumber(row.roomToCap) + ' to max');
  }
  const back = ebisuState.from === 'standing' || ebisuState.from === 'search' ? ebisuState.from : 'shops';
  parts.push(el('div', { class: 'shop-head' }, emblem,
    el('div', { class: 'shop-title' }, el('h2', {}, shop.name), line.length ? el('span', { class: 'dim' }, line.join(' · ')) : null),
    mine && mine.file ? el('span', { class: 'shop-insignia', title: 'Your rank: ' + row.rank + (mine.title ? ', ' + mine.title : '') }, ebisuWikiPicture(mine.file, 'm')) : null,
    clearSelection('ebisu-shop'),
    el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { ebisuShopLeave(); if (back === 'standing') PantheonBlocks.rememberTab('ebisu', 'standing'); ebisuRedraw(); } }, back === 'standing' ? '← Standing' : back === 'search' ? '← Results' : '← Back')));
  // The rank ladder, yours marked.
  if (ranks.length && row) parts.push(el('p', { class: 'rank-ladder no-names', role: 'list', 'aria-label': 'Ranks' }, ...ranks.map(r => el('span', { class: 'rank-step' + (r.rank === row.rank ? ' rank-mine' : r.rank < row.rank ? ' rank-done' : ''), role: 'listitem' },
    r.file ? ebisuWikiPicture(r.file, 's') : null, r.rank + ' ' + (r.title || '')))));
  // What the stock rules know about this shop right now, with live countdowns.
  const facts = [];
  if (tag === 'BaroKiTeer' && ctx.rot && ctx.rot.baro) facts.push(ctx.rot.baro.active ? ['Baro Ki\'Teer is here for another ', ebisuUntil(ctx.rot.baro.leave), '. What he brought this time is listed first.'] : ctx.rot.baro.arrive ? ['Baro Ki\'Teer is away: he arrives in ', ebisuUntil(ctx.rot.baro.arrive), '. Tick "Show the whole catalogue" to see everything he has ever brought.'] : ['Baro Ki\'Teer is away, and the game has not said when he comes next. Tick "Show the whole catalogue" to see everything he has ever brought.']);
  if (tag === 'Varzia') facts.push(shop.live ? ['This is what Varzia has right now, from the game\'s own list', ...(ctx.rot.varziaUntil > ctx.now ? ['; the rotation ends in ', ebisuUntil(ctx.rot.varziaUntil), '.'] : ['.'])] : ['The game\'s own list of Varzia\'s stock could not be read, so this is the wiki\'s list of everything she has had.']);
  if (tag === 'Acrithis') facts.push([ctx.rot && ctx.rot.acrithis ? 'Her picks of the week are as players reported them on the wiki on ' + new Date(ctx.rot.acrithis.observedAt).toLocaleDateString() + '.'
    : ctx.rot && ctx.rot.acrithisStale ? 'Nobody has reported her picks of this week on the wiki yet (the last report is from ' + new Date(ctx.rot.acrithisStale).toLocaleDateString() + '), so they show a question mark.'
    : 'Her picks of the week come from a report on the wiki, which Pantheon could not read; they show a question mark.']);
  // (perf pass 3) the wiki did not answer the last read: say so, and that what is shown is the copy kept here
  if (tag === 'Acrithis' && ebisuStock && ebisuStock.problem && ctx.rot && ctx.rot.acrithis) facts.push(['The wiki was not read just now (' + ebisuStock.problem + '), so this is the report Pantheon kept from before.']);
  if (shop.seen) facts.push([(shop.note ? shop.note + ' ' : '') + 'The wiki does not list this shop yet, so it comes from the game\'s own screens' + (shop.seenAt ? ' as they were on ' + new Date(shop.seenAt).toLocaleDateString() : '') + '; a shop table built from the wiki that lists it takes its place.']);
  const cfgRow = (ebisuConfig.factions || []).find(f => f.tag === tag);
  if (cfgRow && cfgRow.eventMatch && ctx.rot && ctx.rot.operation) {
    const op = ctx.rot.operation(cfgRow.eventMatch);
    facts.push(op.state === 'live' ? ['This operation is running', ...(op.end ? [' for another ', ebisuUntil(op.end)] : []), ' (' + op.why + ').'] : op.state === 'announced' ? ['This operation is announced', ...(op.start ? [': it starts in ', ebisuUntil(op.start), op.approx ? ' (about)' : ''] : []), ' (' + op.why + ').'] : ['This operation is not running now, so its wares are not on sale.']);
  }
  for (const rule of (ebisuConfig.rotations || []).filter(x => x.shop === tag)) facts.push([(rule.label || rule.vendor) + ': changes every ' + (rule.every === '8h' ? '8 hours' : rule.every) + ', next in ', ebisuUntil(PantheonShops.rotationNext(rule.every, ctx.now)), (rule.confirmed === false || rule.every === '8h' ? ' (probably)' : '') + '.' + (rule.note ? ' ' + rule.note : '')]);
  // The lists: the switches first, then the vendor, then the category.
  let base = all;
  if (!ebisuState.whole) base = base.filter(t => t.state !== 'out');
  if (ebisuState.hideOwned) base = base.filter(t => !t.owned && !(t.built && !t.reusable));
  // (plan 33 step 4) What you hid: items by name leave every list; hidden categories leave All.
  const hiddenKeys = ebisuHiddenKeys(), hiddenCats = ebisuHiddenCats();
  const hiddenHere = all.filter(t => hiddenKeys.has(S.hiddenKey(t.ware.name))).length;
  if (hiddenHere) base = base.filter(t => !hiddenKeys.has(S.hiddenKey(t.ware.name)));
  // Vendors inside the shop, each with the picture of the currency its wares mostly cost and how many it sells.
  const vendors = [];
  for (const t of all) { const v = t.ware.vendor || 'General offerings'; if (vendors.indexOf(v) < 0) vendors.push(v); }
  if (ebisuState.vendor && vendors.indexOf(ebisuState.vendor) < 0) ebisuState.vendor = '';
  const ofVendor = v => base.filter(t => (t.ware.vendor || 'General offerings') === v);
  const pick = (v, label, n, pic) => el('button', { class: 'btn shop-vendor ' + (ebisuState.vendor === v ? 'btn-main' : 'btn-quiet'), type: 'button', 'aria-pressed': String(ebisuState.vendor === v), onclick: () => { ebisuState.vendor = v; ebisuState.cat = 'all'; ebisuRedraw(); } },
    pic, el('span', {}, label), el('span', { class: 'subtab-count' }, String(n)));
  if (vendors.length > 1) parts.push(el('div', { class: 'choice-row no-names shop-vendors', role: 'group', 'aria-label': 'Vendor' }, pick('', 'Everyone', base.length, null), ...vendors.map(v => {
    const known = (shop.vendors || []).find(x => x.name === v), mineV = ofVendor(v), cur = S.currencies(tag, row, mineV.length ? mineV : all.filter(t => (t.ware.vendor || 'General offerings') === v), ctx)[0];
    const pic = cur ? ebisuCurrencyPicture(cur.currency, tag, ctx) : null;
    if (pic) pic.classList.add('shop-cur-pic');
    return pick(v, v + (known && known.activity ? ' (' + known.activity + ')' : ''), mineV.length, pic);
  })));
  const byVendor = ebisuState.vendor ? ofVendor(ebisuState.vendor) : base;
  // The category tabs: only the categories this shop (or vendor) has, each with its count; Tradeable and Rotating
  // filter across them.
  const counts = {};
  for (const t of byVendor) { const c = ebisuCatOf(t); counts[c] = (counts[c] || 0) + 1; if (t.trade) counts.tradeable = (counts.tradeable || 0) + 1; if (t.state !== 'perm') counts.rotating = (counts.rotating || 0) + 1; }
  counts.all = byVendor.filter(t => !hiddenCats.has(ebisuCatOf(t))).length;
  const leftOut = byVendor.length - counts.all;
  if (!counts[ebisuState.cat] && ebisuState.cat !== 'all') ebisuState.cat = 'all';
  const present = EBISU_CATS.filter(c => c.key === 'all' || counts[c.key]);
  const list = byVendor.filter(t => ebisuInCat(t, ebisuState.cat) && (ebisuState.cat !== 'all' || !hiddenCats.has(ebisuCatOf(t))));
  const sel = EBISU_CATS.find(c => c.key === ebisuState.cat) || EBISU_CATS[0];
  const tabs = present.length > 2 ? el('div', { class: 'shop-cats', role: 'radiogroup', 'aria-label': 'Category' }, ...present.map(c => el('button', {
    class: 'shop-cat' + (c.key === ebisuState.cat ? ' shop-cat-on' : '') + (c.filter ? ' shop-cat-filter' : '') + (hiddenCats.has(c.key) ? ' shop-cat-hidden' : ''), type: 'button', role: 'radio', 'aria-checked': String(c.key === ebisuState.cat),
    title: c.label + ' (' + counts[c.key] + ')' + (c.note ? ': ' + c.note : '') + (hiddenCats.has(c.key) ? ' — hidden from All (right-click to show it again)' : c.key === 'all' && leftOut ? ' — ' + leftOut + ' more in hidden categories' : c.filter ? '' : ' — right-click to hide it from All'), 'aria-label': c.label + ', ' + counts[c.key],
    onclick: () => { ebisuState.cat = c.key; ebisuRedraw(); }, oncontextmenu: ev => ebisuCatMenu(ev, c) }, ebisuGlyph('cat-' + c.key, '', c.label)))) : null;
  parts.push(el('div', { class: 'shop-bar' },
    el('div', { class: 'shop-bar-cats' }, tabs ? el('div', { class: 'shop-cat-label' }, sel.label.toUpperCase() + ' (' + list.length + ')') : null, tabs),
    el('div', { class: 'shop-bar-end' }, ebisuAccepts(row), ebisuCurrencyButton(tag, row, list, ctx))));
  const box = (label, key) => { const cb = el('input', { type: 'checkbox' }); cb.checked = !!ebisuState[key]; cb.addEventListener('change', () => { ebisuState[key] = cb.checked; ebisuRedraw(); }); return el('label', { class: 'sec-toggle' }, cb, ' ' + label); };
  const hasOut = all.some(t => t.state === 'out');
  parts.push(el('p', {}, box('Hide what I already have', 'hideOwned'), hasOut ? ' · ' : null, hasOut ? box('Show the whole catalogue (also what is not on sale now)', 'whole') : null));
  // One summary line: how many, how many you have, and what the rest costs.
  const have = list.filter(t => t.owned || (t.built && !t.reusable)).length, tot = S.totals(list);
  const costs = tot.costs.slice(0, 6).map(c => ebisuNumber(c.cost) + ' ' + c.currency + (c.currency === 'standing' && rep.dailyCap ? ' (' + PantheonStanding.round1(c.cost / rep.dailyCap) + ' days of the daily limit)' : '')).join(' + ') + (tot.costs.length > 6 ? ' and ' + (tot.costs.length - 6) + ' more currencies' : '');
  parts.push(el('p', { class: 'shop-summary' }, list.length + (list.length === 1 ? ' ware' : ' wares') + ' · ' + have + ' yours' + (tot.wares ? ' · the ' + tot.wares + ' you do not have with a known price: ' + costs + (tot.unpriced ? ' · ' + tot.unpriced + ' more with no known price' : '') : tot.unpriced ? ' · ' + tot.unpriced + ' you do not have, with no known price' : list.length ? ' · you have everything here Pantheon can check' : '')));
  if (facts.length) parts.push(el('ul', { class: 'plain shop-facts' }, ...facts.map(f => el('li', {}, ...f))));
  // Everything else, folded: what the switches leave out, what Pantheon cannot check, the shop's own notes.
  const notes = [];
  const outHidden = ebisuState.whole ? 0 : all.filter(t => t.state === 'out' && (!ebisuState.vendor || (t.ware.vendor || 'General offerings') === ebisuState.vendor)).length;
  if (outHidden) notes.push(outHidden + (outHidden === 1 ? ' rotating ware is' : ' rotating wares are') + ' not on sale now and left out; tick "Show the whole catalogue" to see ' + (outHidden === 1 ? 'it' : 'them') + '.');
  const ownedHidden = ebisuState.hideOwned ? all.filter(t => (t.owned || (t.built && !t.reusable)) && (ebisuState.whole || t.state !== 'out')).length : 0;
  if (ownedHidden) notes.push(ownedHidden + (ownedHidden === 1 ? ' ware you have is' : ' wares you have are') + ' hidden by "Hide what I already have".');
  const unmatched = list.filter(t => !t.linked && !t.ids.length).length;
  if (hiddenHere) notes.push(hiddenHere + (hiddenHere === 1 ? ' item you hid is' : ' items you hid are') + ' left out (Show again on the Shops tab, under Hidden).');
  if (leftOut && ebisuState.cat === 'all') notes.push(leftOut + (leftOut === 1 ? ' ware is' : ' wares are') + ' in categories you hid from All; their own tabs still show them.');
  if (unmatched) notes.push(unmatched + (unmatched === 1 ? ' ware is' : ' wares are') + ' not matched to a game item, so Pantheon cannot tell whether you have ' + (unmatched === 1 ? 'it' : 'them') + '.');
  if (row && row.shop) notes.push(row.shop.countAll === 0 ? 'You own everything ' + row.shop.vendor + ' sells.' : row.shop.vendor + ': ' + row.shop.countAll + (row.shop.countAll === 1 ? ' ware' : ' wares') + ' you do not own cost ' + ebisuNumber(row.shop.needAll) + '. Stock: about ' + row.shop.weeksAll + (row.shop.weeksAll === 1 ? ' week' : ' weeks') + ' at ' + row.shop.perWeek + ' a week.');
  if (row && row.note) notes.push(row.note);
  if (notes.length) parts.push(plainDetails('ebisu.shop.notes', 'Notes (' + notes.length + ')', el('ul', { class: 'plain shop-facts' }, ...notes.map(n => el('li', {}, n)))));
  if (!list.length) parts.push(el('p', { class: 'dim' }, 'Nothing to show with these choices.'));
  for (const sec of S.sections(list, row)) {
    parts.push(el('section', { class: 'section' }, el('h3', { class: sec.locked ? 'ware-sec-locked' : '' }, sec.title + (sec.locked ? ' · locked' : ''), el('span', { class: 'subtab-count' }, String(sec.tiles.length))),
      ebisuSectionNote(sec, byVendor, ctx),
      // (2026-12-18, page speed pass) Drawn a batch at a time as it is scrolled (growList, dom.js); a ware opened from
      // a search is drawn at once.
      growList(el('div', { class: 'ware-grid' }), sec.tiles, t => ebisuWareTile(t, tag, row, ctx, ''),
        { upTo: ebisuState.focus ? sec.tiles.findIndex(t => PantheonShops.wareKey(tag, t.ware) === ebisuState.focus) : -1,
          keep: 'ebisu|' + tag + '|' + ebisuState.vendor + '|' + ebisuState.cat + '|' + sec.title })));
  }
  // (plan 33 step 3) Opened from a search result: scroll to the ware and flash it once.
  if (ebisuState.focus) {
    const want = ebisuState.focus;
    ebisuState.focus = '';
    setTimeout(() => {
      const node = [...document.querySelectorAll('.ware-tile[data-ware-key]')].find(n => n.dataset.wareKey === want);
      if (!node) return;
      node.scrollIntoView({ block: 'center' });
      node.classList.add('ware-flash');
      node.focus({ preventScroll: true });
      setTimeout(() => node.classList.remove('ware-flash'), 2400);
    }, 60);
  }
  return parts;
}

// ---------- Search across every shop (plan 33 step 3, s57: S&V's search) ----------
// The words a result adds under its name: the augment it is, the rank it needs, its stock, a price note.
function ebisuResultNotes(e, t, row) {
  const w = e.ware, bits = [];
  if (/\baugment\b/.test(e.label)) bits.push(e.label.replace(/\s*\b(augment|Warframe Mod)\b\s*/g, ' ').replace(/\s+/g, ' ').trim() + ' augment');
  if (w.rank != null) bits.push('needs rank ' + w.rank + (w.rankTitle ? ' (' + w.rankTitle + ')' : '') + (row && Number(w.rank) > row.rank ? ', locked' : ''));
  if (t.state === 'now') bits.push('in stock this rotation'); else if (t.state === 'out') bits.push('not in stock now'); else if (t.state === 'unknown') bits.push('rotating; this rotation is not known');
  return bits;
}
// Opens a result's shop with the ware in view (its vendor, its category and both switches let it show), scrolled to
// and flashed once; Back returns to the results.
function ebisuShopOpenAt(tag, t) {
  Object.assign(ebisuState, { shop: tag, vendor: '', cat: 'all', from: 'search', focus: PantheonShops.wareKey(tag, t.ware) });
  if (t.state === 'out') ebisuState.whole = true;
  if (t.owned || (t.built && !t.reusable)) ebisuState.hideOwned = false;
  if (typeof PantheonBlocks !== 'undefined' && PantheonBlocks.rememberTab) PantheonBlocks.rememberTab('ebisu', 'shops');
  ebisuRedraw();
}
// The search index for the shop table and the account as they are now (kept while neither changes).
let ebisuIndexCache = null;
function ebisuSearchIndex(ctx) {
  const varzia = ebisuShops.shops.Varzia, key = [ebisuShops, ctx.report && ctx.report.snapshotAt, ctx.report && ctx.report.factions.length, varzia && varzia.wares];
  if (ebisuIndexCache && ebisuIndexCache.key.every((k, i) => k === key[i])) return ebisuIndexCache.index;
  const index = PantheonShops.searchIndex(ctx);
  ebisuIndexCache = { key, index };
  return index;
}
const EBISU_SEARCH_CAP = 240;
// The results page: shops whose names match first, then trade-ins and currencies, then the wares, best matches
// first with the same item together (in stock first, then cheapest). With nothing typed and a category chosen, the
// whole category at every shop, A to Z.
function ebisuSearch(rep, ctx, text) {
  const S = PantheonShops, idx = ebisuSearchIndex(ctx), q = String(text || '').trim(), cat = ebisuState.searchCat || 'all';
  const browse = q.length < 2 && cat !== 'all';
  const hiddenKeys = ebisuHiddenKeys(), hiddenCats = ebisuHiddenCats();
  const found = browse ? (() => { const all = S.categoryWares(idx, cat, w => ebisuCatOf({ ware: w })), hits = all.filter(h => !hiddenKeys.has(h.entry.key)); return { hits, parts: 1, hidden: all.length - hits.length }; })() : S.findWares(idx, q, hiddenKeys);
  const rowOf = tag => rep.factions.find(r => r.tag === tag) || null;
  const special = [], rows = [];
  let outHidden = 0;
  for (const h of found.hits) {
    const e = h.entry;
    if (e.kind) { if (!browse) special.push(h); continue; }
    const row = rowOf(e.tag), t = S.tile(e.ware, e.tag, row, ctx);
    if (!ebisuState.searchAll && t.state === 'out') { outHidden++; continue; }
    rows.push({ h, e, t, row, cost: e.ware.cost != null ? Number(e.ware.cost) : Infinity, out: t.state === 'out' || t.state === 'unknown' ? 1 : 0 });
  }
  if (!browse) rows.sort((a, b) => b.h.score - a.h.score || a.e.name.localeCompare(b.e.name) || a.out - b.out || a.cost - b.cost);
  const counts = { all: rows.length };
  for (const r of rows) { const c = ebisuCatOf(r.t); counts[c] = (counts[c] || 0) + 1; if (r.t.trade) counts.tradeable = (counts.tradeable || 0) + 1; if (r.t.state !== 'perm') counts.rotating = (counts.rotating || 0) + 1; }
  const shown = rows.filter(r => browse || (ebisuInCat(r.t, cat) && (cat !== 'all' || !hiddenCats.has(ebisuCatOf(r.t)))));
  const catHidden = !browse && cat === 'all' ? rows.length - shown.length : 0;
  const shops = !browse && cat === 'all' ? S.findShops(ctx, q) : [];
  const nShops = new Set(shown.map(r => r.e.tag)).size, label = ebisuCatLabel(cat);
  let sub = browse ? (shown.length ? shown.length + (shown.length === 1 ? ' ware' : ' wares') + ' at ' + nShops + (nShops === 1 ? ' shop' : ' shops') + ', A to Z. Type to search within it; pick All to leave.' : 'No shop sells anything in ' + label + (ebisuState.searchAll ? '.' : ' that is on sale now.'))
    : shown.length ? shown.length + (shown.length === 1 ? ' ware' : ' wares') + ' at ' + nShops + (nShops === 1 ? ' shop' : ' shops') + '. Click one to open its shop at it.'
    : cat !== 'all' && rows.length ? 'Nothing in ' + label + ' matches that; ' + rows.length + (rows.length === 1 ? ' ware' : ' wares') + ' in other categories do (pick All).' : 'Nothing sold by any syndicate or vendor matches that.';
  if (shown.length > EBISU_SEARCH_CAP) sub += ' The first ' + EBISU_SEARCH_CAP + ' are shown; type more to narrow it down.';
  if (found.parts > 1) sub += ' Showing all ' + found.parts + ' searches (separated by commas).';
  if (found.hidden) sub += ' ' + found.hidden + (found.hidden === 1 ? ' matching item you hid is' : ' matching items you hid are') + ' left out.';
  if (catHidden) sub += ' ' + catHidden + (catHidden === 1 ? ' is' : ' are') + ' in categories you hid from All.';
  if (outHidden) sub += ' ' + outHidden + (outHidden === 1 ? ' more is a rotating ware' : ' more are rotating wares') + ' not on sale now (tick "Out of stock too").';
  if (shops.length) sub = shops.length + (shops.length === 1 ? ' syndicate or vendor matches' : ' syndicates or vendors match') + ' by name (at the top). ' + sub;
  const parts = [el('h3', { class: 'shop-search-title' }, browse ? 'All ' + label : 'Search: ' + q.replace(/[,;| ]+$/, '')), el('p', { class: 'dim', role: 'status' }, sub)];
  if (!browse && Object.keys(counts).length > 2) parts.push(ebisuCatTabs(counts, cat, k => { ebisuState.searchCat = k; ebisuRedraw(); }, true));
  if (shops.length) parts.push(el('div', { class: 'syn-grid shop-search-shops' }, ...shops.map(s => {
    const emblem = ebisuEmblem(s.tag, ebisuShopName(s.tag), 'm'), row = rowOf(s.tag);
    return el('button', { class: 'card syn-card shop-search-shop', type: 'button', onclick: () => { ebisuShopOpen(s.tag, 'search'); ebisuState.vendor = s.vendor; ebisuRedraw(); } },
      emblem, el('span', { class: 'shop-title' }, el('strong', {}, s.name),
        el('span', { class: 'dim' }, (s.vendor ? 'Vendor at ' + ebisuShopName(s.tag) : row && row.shopOnly ? 'Vendor' : 'Syndicate') + ' · ' + s.wares + (s.wares === 1 ? ' ware' : ' wares') + (row && !row.noStanding && row.maxRank > 0 ? ' · your rank ' + row.rank + ' of ' + row.maxRank : ''))),
      el('span', { class: 'btn btn-secondary' }, 'Open shop →'));
  })));
  // (trade-ins and currencies only when their own name matches: "ostron" is not a search for Ostron gems)
  const asked = q.toLowerCase().split(/[,;|]/).map(p => p.split(/[^a-z0-9]+/).filter(Boolean)).filter(p => p.length);
  const ownName = e => asked.some(p => p.every(t => e.nameLow.includes(t) || e.nameLow.includes(t.replace(/(es|s)$/, ''))));
  const specialShown = cat === 'all' ? special.filter(h => ownName(h.entry)).sort((a, b) => b.score - a.score).slice(0, 12) : [];
  if (specialShown.length) parts.push(el('ul', { class: 'plain shop-search-special no-names' }, ...specialShown.map(h => {
    const e = h.entry, w = e.ware, id = (w.types || [])[0];
    return el('li', {}, el('button', { class: 'shop-special', type: 'button', onclick: () => ebisuShopOpen(e.tag, 'search') },
      id ? itemPicture(id, 's', '') : el('span', { class: 'shop-cur-pic' }), el('span', { class: 'shop-title' }, el('strong', {}, w.name + (e.kind === 'tradein' && w.count != null ? ' (you have ' + ebisuNumber(w.count) + ')' : '')), el('span', { class: 'dim' }, w.note)),
      el('span', { class: 'dim' }, 'Open ' + e.shopName + ' →')));
  })));
  if (shown.length) parts.push(el('div', { class: 'ware-grid' }, ...shown.slice(0, EBISU_SEARCH_CAP).map(r => {
    const v = r.e.ware.vendor && r.e.ware.vendor !== r.e.shopName && r.e.ware.vendor !== 'General offerings' ? r.e.ware.vendor : '';
    return ebisuWareTile(r.t, r.e.tag, r.row, ctx, [r.e.shopName + (v ? ' · ' + v : '')].concat(ebisuResultNotes(r.e, r.t, r.row)).join(' · '), () => ebisuShopOpenAt(r.e.tag, r.t));
  })));
  return parts;
}
// (s57, the owner) Right-click a category tab to leave that category out of All; right-click it again to bring it back.
// All, Tradeable and Rotating are not categories of their own, so they have no such menu.
function ebisuCatMenu(ev, c) {
  if (!c || c.key === 'all' || c.filter) return;
  ev.preventDefault();
  ebisuHideCat(c.key, !ebisuHiddenCats().has(c.key));
}
// A row of category tabs (the shop screen's look): counts gives each category's count, pick(key) chooses one.
function ebisuCatTabs(counts, chosen, pick, withLabel) {
  const present = EBISU_CATS.filter(c => c.key === 'all' || counts[c.key]), sel = EBISU_CATS.find(c => c.key === chosen) || EBISU_CATS[0], hiddenCats = ebisuHiddenCats();
  return el('div', { class: 'shop-bar-cats' }, withLabel ? el('div', { class: 'shop-cat-label' }, sel.label.toUpperCase() + (counts[sel.key] != null ? ' (' + counts[sel.key] + ')' : '')) : null,
    el('div', { class: 'shop-cats', role: 'radiogroup', 'aria-label': 'Category' }, ...present.map(c => el('button', {
      class: 'shop-cat' + (c.key === chosen ? ' shop-cat-on' : '') + (c.filter ? ' shop-cat-filter' : '') + (hiddenCats.has(c.key) ? ' shop-cat-hidden' : ''), type: 'button', role: 'radio', 'aria-checked': String(c.key === chosen),
      title: c.label + (counts[c.key] != null ? ' (' + counts[c.key] + ')' : '') + (c.note ? ': ' + c.note : '') + (c.key === 'all' || c.filter ? '' : hiddenCats.has(c.key) ? ' — hidden from All (right-click to show it again)' : ' — right-click to hide it from All'),
      'aria-label': c.label + (counts[c.key] != null ? ', ' + counts[c.key] : ''),
      onclick: () => pick(c.key), oncontextmenu: ev => ebisuCatMenu(ev, c) }, ebisuGlyph('cat-' + c.key, '', c.label)))));
}
// The list under the search box as you type: up to 8 items (the part after the last comma), each with its picture,
// where it is sold and how many you have. Arrow keys move, Enter or a click picks: the name replaces what is being
// typed, followed by ", " for the next one.
function ebisuSuggestions(ctx, rep, typing) {
  const S = PantheonShops, idx = ebisuSearchIndex(ctx), cat = ebisuState.searchCat || 'all', byName = new Map();
  const hiddenCats = ebisuHiddenCats();
  const hits = S.findWares(idx, typing, ebisuHiddenKeys()).hits.filter(h => !h.entry.kind && (cat !== 'all' || !hiddenCats.has(ebisuCatOf({ ware: h.entry.ware })))).sort((a, b) => b.score - a.score || a.entry.name.length - b.entry.name.length);
  for (const h of hits) {
    if (cat !== 'all' && !ebisuInCat({ ware: h.entry.ware, trade: !!h.entry.ware.trade, state: h.entry.ware.rotation && h.entry.ware.rotation !== 'permanent' ? 'rot' : 'perm' }, cat)) continue;
    if (!byName.has(h.entry.name)) { if (byName.size >= 8) continue; byName.set(h.entry.name, []); }
    byName.get(h.entry.name).push(h.entry);
  }
  return [...byName.entries()].map(([name, list]) => {
    const e = list[0], row = rep.factions.find(r => r.tag === e.tag) || null, t = S.tile(e.ware, e.tag, row, ctx);
    const shops = [...new Set(list.map(x => x.shopName))];
    let sub = shops.length === 1 ? shops[0] : shops.length + ' shops: ' + shops.slice(0, 2).join(', ') + (shops.length > 2 ? '…' : '');
    if (/\baugment\b/.test(e.label)) sub = ebisuResultNotes(e, t, row)[0] + ' · ' + sub;
    return { name, sub, have: t.owned ? '✓' + (t.count > 1 ? ' ' + ebisuShort(t.count) : '') : t.count > 0 ? '×' + ebisuShort(t.count) : '', pic: itemPicture(t.ids[0] || '', 's', '', { file: e.ware.file, product: e.ware.product, category: e.ware.cat || '' }) };
  });
}

// (Plan 33 step 4) What you hid: the categories left out of All, and the items hidden everywhere, each with Show again.
function ebisuHiddenSection() {
  const h = ebisuHiddenState(), cats = new Set(h.cats);
  const box = c => { const cb = el('input', { type: 'checkbox' }); cb.checked = cats.has(c.key); cb.addEventListener('change', () => ebisuHideCat(c.key, cb.checked)); return el('label', { class: 'sec-toggle shop-hide-cat' }, cb, ' ', ebisuGlyph('cat-' + c.key, '', c.label), ' ' + c.label); };
  const items = h.items.slice().sort((a, b) => a.name.localeCompare(b.name));
  return plainDetails('ebisu.shops.hidden', 'Hidden (' + items.length + (items.length === 1 ? ' item, ' : ' items, ') + cats.size + (cats.size === 1 ? ' category)' : ' categories)'),
    el('p', { class: 'dim' }, "An item you hide (Hide everywhere, in a ware's pop-up, or Hide in Can buy now) leaves every shop, search and Can buy now, at every shop that sells it. A category ticked here leaves All in shops and search; its own tab still shows it. Kept for this account by Pantheon's helper."),
    el('div', { class: 'shop-hide-cats' }, ...EBISU_CATS.filter(c => c.key !== 'all' && !c.filter).map(box)),
    items.length ? el('ul', { class: 'plain shop-hidden-list' }, ...items.map(i => el('li', {}, el('span', {}, i.name), el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', onclick: () => ebisuHideItem(i.name, false) }, 'Show again'))))
      : el('p', { class: 'dim' }, 'No items hidden.'),
    items.length > 1 ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: ebisuShowAllItems }, 'Show every item again') : null);
}

// ---------- Prices read from the screen (2026-12-22) ----------
// Vendors whose prices change (rotating wares, weekly prices) show them only on the confirm panel; with "Read vendor
// prices from the screen" on (Heimdall's live settings, off by default), the helper reads each confirm panel the player
// opens (Pantheon.VendorPrices.psm1) and keeps the costs by vendor and week. Shown here: this week's readings.
let ebisuVendorPrices = null, ebisuVendorPricesAsked = 0;
// (2026-12-23, Ptah's review 5) Asked again at each draw, at most every 30 s, so readings made later in the session and
// the setting turned on in Heimdall show without a restart; the page is drawn again only when what the section shows
// changed (the answer's counters change all the time). A failed ask keeps the rows it had and says so.
function ebisuVendorPricesKey(d) { return d ? JSON.stringify([!!d.on, !!d.failed, d.rows || []]) : ''; }
function ebisuLoadVendorPrices() {
  if (Date.now() - ebisuVendorPricesAsked < 30000) return;
  ebisuVendorPricesAsked = Date.now();
  const was = ebisuVendorPricesKey(ebisuVendorPrices);
  const use = d => { ebisuVendorPrices = d; if (ebisuVendorPricesKey(d) !== was) { ebisuRedraw(); if (typeof ganeshaRedraw === 'function') ganeshaRedraw(); } };
  api('/api/vendors/prices').then(d => use(d || { rows: [] }),
    () => use({ rows: (ebisuVendorPrices && ebisuVendorPrices.rows) || [], on: !!(ebisuVendorPrices && ebisuVendorPrices.on), failed: true }));
}
// (2026-12-25) The sure prices of this week for every place that draws a shop's ware (PantheonShops.tile, and Ganesha's
// costs): asked for here, so they are there also when the section below is not on the page.
function ebisuReadIndex() { ebisuLoadVendorPrices(); return PantheonShops.readIndex(ebisuVendorPrices, Date.now()); }
// A reading's costs in words: "64 Universal Amniotika + 38,706 Chips"; a currency not recognised is "a currency not read".
function ebisuCostText(costs) {
  // Credits shown by a place's name (H\u00f6llars, Bits) keep that name, with Credits beside it.
  // (Review 0.1.92, #10) The amounts follow the Numbers and dates setting, as the Read column beside them does.
  return (costs || []).map(c => PantheonFormat.num(Math.round(Number(c.amount) || 0), 0) + ' ' + (c.shown ? c.shown + ' (Credits)' : (c.currency || 'of a currency not read'))).join(' + ');
}
// (2026-12-25; the owner: "Instant results") The price just read, shown while its panel is still up: with the switch on and
// this section on the page, the helper is asked each second at a vendor (every 4 s elsewhere) for the newest reading only
// (?live=1: no file read), and only this line is drawn again. The tables are asked for again when a row was kept.
let ebisuVendorLive = null, ebisuVendorLiveTimer = null, ebisuVendorLiveNext = 0, ebisuVendorLiveBusy = false;
function ebisuVendorLiveLine(d) {
  const v = d && d.live;
  if (!v || !(v.costs || []).length || Date.now() - v.at > 10 * 60000) return [el('span', { class: 'dim' }, d && d.looking ? (d.fast ? 'At a vendor: a price shows here as soon as its panel is read.' : 'Watching for a vendor.') : 'Not watching now (the game is closed, or a mission is being played).')];
  return [el('strong', {}, (v.qty > 1 ? v.qty + ' x ' : '') + (v.item || 'A ware not recognised')), ' ' + ebisuCostText(v.costs) + (v.vendor ? ', at ' + v.vendor : '') + ' ',
    el('span', { class: 'dim', title: v.uncertain && v.done && (v.why || []).length ? 'Not sure: ' + v.why.join('; ') : null }, !v.done ? '(checking)' : v.uncertain ? '(?)' : '(checked)')];
}
function ebisuVendorLiveDraw() { const at = document.getElementById('ebisu-vendor-live'); if (at) at.replaceChildren(...ebisuVendorLiveLine(ebisuVendorLive || ebisuVendorPrices)); }
async function ebisuVendorLiveTick() {
  if (ebisuVendorLiveBusy || Date.now() < ebisuVendorLiveNext || !document.getElementById('ebisu-vendor-live')) return;
  ebisuVendorLiveBusy = true;
  try {
    const was = ebisuVendorLive || ebisuVendorPrices, d = await api('/api/vendors/prices?live=1');
    ebisuVendorLive = d;
    ebisuVendorLiveNext = Date.now() + (d && d.fast ? 900 : 3900);
    ebisuVendorLiveDraw();
    if (d && was && d.keptAt !== was.keptAt) { ebisuVendorPricesAsked = 0; ebisuLoadVendorPrices(); }
  } catch (e) { ebisuVendorLiveNext = Date.now() + 10000; } finally { ebisuVendorLiveBusy = false; }
}
function ebisuVendorLiveStart() {
  if (ebisuVendorLiveTimer || typeof PantheonActive === 'undefined') return;
  ebisuVendorLiveTimer = PantheonActive.every(1000, () => { ebisuVendorLiveTick(); }, { whenAway: 'run', whenHidden: 'pause' });
}
function ebisuReadPricesSection() {
  ebisuLoadVendorPrices();
  if (ebisuVendorPrices === null) return null;
  const d = ebisuVendorPrices, rows = (d.rows || []).filter(r => r && r.vendor);
  if (!rows.length && !d.on && !d.failed) return null;
  const byVendor = {};
  rows.forEach(r => { (byVendor[r.vendor] = byVendor[r.vendor] || []).push(r); });
  if (d.on) ebisuVendorLiveStart();
  const when = ms => formatLocal(ms);
  const tables = Object.keys(byVendor).sort().map(v => el('div', { class: 'table-wrap' }, el('h3', {}, v),
    el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Ware'), el('th', {}, 'Cost'), el('th', {}, 'Read')),
      ...byVendor[v].map(r => el('tr', {},
        el('td', {}, r.item ? (r.qty > 1 ? r.qty + ' x ' : '') + r.item : el('span', { class: 'dim' }, 'a ware not recognised')),
        el('td', { title: r.uncertain && r.why && r.why.length ? 'Not sure: ' + r.why.join('; ') : null }, ebisuCostText(r.costs), r.uncertain ? el('span', { class: 'dim' }, ' (?)') : null,
          r.changed ? el('span', { class: 'dim' }, ' (changed this week)') : null),
        el('td', { class: 'dim' }, when(r.lastAt)))))));
  return el('section', { class: 'section' }, el('h2', {}, 'Prices read from the screen this week'),
    d.failed ? el('p', { class: 'dim' }, 'Couldn\'t read the prices from the helper.' + (rows.length ? ' These are from the last time it answered.' : '')) : null,
    d.on ? el('p', { id: 'ebisu-vendor-live', role: 'status' }, ...ebisuVendorLiveLine(ebisuVendorLive || d)) : null,
    rows.length || d.failed ? null : el('p', { class: 'dim' }, 'None yet this week. A price is read only when a ware\'s confirm panel is on screen as you buy; Pantheon never asks you to open one.'),
    ...tables,
    el('p', { class: 'dim' }, 'Read by Pantheon from the confirm panel while you browse a vendor (the game window\'s own picture, also when it is behind other windows); the picture is read and thrown away at once. ' +
      '(?) marks a reading Pantheon isn\'t sure of: hover it for why. Pantheon only reads the screen, and never asks you to open a panel.'));
}

function ebisuShopsTab(rep) {
  if (!ebisuShops) { ebisuWantShops(); return [ebisuShopsState(ebisuRedraw)]; }
  const ctx = ebisuContext(rep), parts = [];
  if (ebisuState.shop && !ebisuShops.shops[ebisuState.shop]) ebisuState.shop = '';
  if (ebisuState.shop) return ebisuShopScreen(rep, ctx, ebisuState.shop);
  const input = el('input', { class: 'field', type: 'search', placeholder: 'Find a ware, shop, trade-in or currency (commas for several)', 'aria-label': 'Find a ware, shop, trade-in or currency', value: ebisuState.query,
    autocomplete: 'off', role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'ebisu-suggest', 'aria-autocomplete': 'list' });
  const suggest = el('ul', { class: 'plain shop-suggest no-names', id: 'ebisu-suggest', role: 'listbox', hidden: '' });
  const results = el('div', {});
  const clearSpot = clearSelectionSpot('ebisu-shop');
  // The category tabs over the box: they narrow a search, and with nothing typed they list a whole category.
  const idx = ebisuSearchIndex(ctx), totals = { all: 0 };
  for (const e of idx.entries) { if (e.kind) continue; totals.all++; const c = ebisuCatOf({ ware: e.ware }); totals[c] = (totals[c] || 0) + 1; if (e.ware.trade) totals.tradeable = (totals.tradeable || 0) + 1; if (e.ware.rotation && e.ware.rotation !== 'permanent') totals.rotating = (totals.rotating || 0) + 1; }
  const picker = ebisuCatTabs(totals, ebisuState.searchCat || 'all', k => { ebisuState.searchCat = k; ebisuRedraw(); }, false);
  picker.classList.add('shop-search-picker');
  const outBox = el('input', { type: 'checkbox' });
  outBox.checked = !!ebisuState.searchAll;
  outBox.addEventListener('change', () => { ebisuState.searchAll = outBox.checked; run(); });
  const searching = () => ebisuState.query.trim().length >= 2 || (ebisuState.searchCat && ebisuState.searchCat !== 'all');
  const run = () => { results.replaceChildren(...pageNodes(searching() ? ebisuSearch(rep, ctx, ebisuState.query) : ebisuShopList(rep, ctx))); clearSpot.refresh(); };
  // The type-ahead list.
  let items = [], active = -1;
  const hide = () => { suggest.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; };
  const mark = () => { [...suggest.children].forEach((li, i) => li.classList.toggle('shop-suggest-on', i === active)); if (active >= 0) input.setAttribute('aria-activedescendant', 'ebisu-sg-' + active); };
  const choose = i => {
    const it = items[i];
    if (!it) return;
    const text = input.value, cut = text.lastIndexOf(',');
    input.value = (cut >= 0 ? text.slice(0, cut + 1).trimEnd() + ' ' : '') + it.name + ', ';
    ebisuState.query = input.value;
    hide(); run(); input.focus();
  };
  const offer = () => {
    const typing = input.value.split(',').pop().trim();
    items = document.activeElement === input && typing.length >= 2 ? ebisuSuggestions(ctx, rep, typing) : [];
    suggest.replaceChildren(...items.map((it, i) => el('li', { id: 'ebisu-sg-' + i, role: 'option', class: 'shop-suggest-item', onmousedown: ev => { ev.preventDefault(); choose(i); } },
      it.pic, el('span', { class: 'shop-title' }, el('strong', {}, it.name), el('span', { class: 'dim' }, it.sub)), el('span', { class: it.have.startsWith('✓') ? 'ware-tick' : 'ware-count' }, it.have))));
    active = -1;
    if (items.length) { suggest.hidden = false; input.setAttribute('aria-expanded', 'true'); } else hide();
  };
  let timer = null;
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { ebisuState.query = input.value; run(); offer(); }, 200); });
  input.addEventListener('keydown', ev => {
    if (suggest.hidden) return;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); active = Math.min(items.length - 1, active + 1); mark(); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); active = Math.max(-1, active - 1); mark(); }
    else if (ev.key === 'Enter' && active >= 0) { ev.preventDefault(); choose(active); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); hide(); }
  });
  input.addEventListener('blur', () => setTimeout(hide, 150));
  run();
  const read = ebisuShops.readAt ? new Date(ebisuShops.readAt).toLocaleDateString() : '';
  parts.push(el('div', { class: 'shop-search-box' }, el('div', { class: 'row-actions' }, el('div', { class: 'shop-search-field' }, input, suggest), clearSpot),
      el('div', { class: 'shop-search-under' }, picker, el('label', { class: 'sec-toggle' }, outBox, ' Out of stock too'))), results, ebisuReadPricesSection(), el('section', { class: 'section' }, ebisuHiddenSection()), ebisuBuildSection(),
    plainDetails('ebisu.shops.how', 'How we worked it out',
      el('p', { class: 'dim' }, 'The shops, their wares and prices were read from the WARFRAME Wiki' + (read ? ' on ' + read : '') + ' and matched to the game\'s own items by Pantheon\'s shop-table builder (the rules were worked out in the Syndicates & Vendors tool). A ware you have is marked Owned; a resource or a consumable is never "owned", only counted, because you can always buy more. A blueprint is marked Built when you own or have levelled what it makes, or when the part sits in a Zaw, Kitgun, Amp or MOA of yours.'),
      el('p', { class: 'dim' }, 'A price in gold is one you can pay now, with the standing you hold in your current rank or the currency you carry. Buy limits are stated, not counted down: your inventory does not say how many you bought. Rotating stock the game publishes nowhere is marked with a question mark.'),
      el('p', { class: 'dim' }, 'Search finds a word in the item\'s own name first, then in its shop or vendor, a mod\'s Warframe or ability, a plural, or a small typo. Separate several searches with commas.')));
  return parts;
}

// Plan 22 rule 2: the Shops tab back to the list of every shop, nothing typed.
function ebisuShopClear() { Object.assign(ebisuState, { shop: '', vendor: '', hideOwned: false, whole: false, query: '', cat: 'all', from: '', searchCat: 'all', searchAll: false, focus: '' }); ebisuRedraw(); }
if (typeof clearPlace === 'function') clearPlace({
  id: 'ebisu-shop', page: 'ebisu', label: 'Ebisu: the shop that is open, its vendor and switches, and the search words',
  picked: () => !!(ebisuState.shop || ebisuState.vendor || ebisuState.hideOwned || ebisuState.whole || (ebisuState.cat && ebisuState.cat !== 'all') || (ebisuState.searchCat && ebisuState.searchCat !== 'all') || ebisuState.searchAll || String(ebisuState.query || '').trim()),
  clear: ebisuShopClear,
  pick: async () => { show('ebisu'); await new Promise(r => setTimeout(r, 400)); clearSweepTab(/^Shops/i); await new Promise(r => setTimeout(r, 1200)); ebisuState.shop = 'CetusSyndicate'; ebisuState.hideOwned = true; ebisuRedraw(); }
});

// ---------- The Shopping list tab (plan 24 step 4): your list, what your goals can be bought for, what you can buy now ----------
function ebisuListTab(rep) {
  if (!ebisuShops) { ebisuWantShops(); return [ebisuShopsState(ebisuRedraw)]; }
  const S = PantheonShops, ctx = ebisuContext(rep), parts = [];
  // Your list.
  const mine = S.shoppingList(ebisuList.value.items, ctx);
  const listKids = [el('h2', {}, 'Your list')];
  if (!mine.rows.length && !mine.missing) listKids.push(el('p', { class: 'dim' }, ebisuList.asking ? 'Reading your list…' : !ebisuList.read ? 'Your list couldn\'t be read just now.' : 'Nothing on your list yet. Open a shop on the Shops tab and press "+ List" on what you want.'));
  else {
    if (mine.needs.length) listKids.push(el('ul', { class: 'plain shop-facts' }, ...mine.needs.map(n => el('li', {}, ebisuNumber(n.sum) + ' ' + n.currency + ' at ' + n.shop + ': ' +
      (n.held == null ? 'Pantheon cannot count that currency.' : n.short === 0 ? 'you have ' + ebisuNumber(n.held) + ', enough.' : 'you have ' + ebisuNumber(n.held) + ', ' + ebisuNumber(n.short) + ' short' + (n.days ? ' (' + n.days + (n.days === 1 ? ' day' : ' days') + ' of the daily limit).' : '.'))))));
    if (mine.owned) listKids.push(el('p', { class: 'ok' }, mine.owned + (mine.owned === 1 ? ' thing on your list is yours now.' : ' things on your list are yours now.')));
    if (mine.missing) listKids.push(el('p', { class: 'dim' }, mine.missing + (mine.missing === 1 ? ' saved ware is' : ' saved wares are') + ' no longer sold anywhere.'));
    // (s53, audit N11) A listed ware that is a game item can be made a goal in Ganesha, and says when it is one.
    let goalsNow = null;
    try { goalsNow = ganeshaGoals; } catch (e) { goalsNow = null; }
    const plainOf = id => (typeof PantheonOwned !== 'undefined' && PantheonOwned.plain ? PantheonOwned.plain(id) : String(id || ''));
    const goalBit = r => {
      const w = r.tile.ware, id = (w.types || [])[0] || w.product || '';
      if (!id || typeof PantheonGoals === 'undefined' || typeof ganeshaNewId !== 'function') return null;
      const isGoal = (goalsNow || []).some(x => !x.done && plainOf(x.item) === plainOf(id));
      if (isGoal) return el('span', { class: 'dim', 'data-ware-goal': 'yes' }, '\u2713 A goal of yours');
      return el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', 'data-ware-goal': 'no', 'aria-description': 'Set this as a goal in Ganesha, which works out everything it takes',
        onclick: async () => { try { await postJson('/api/goals/save', { id: ganeshaNewId(), item: PantheonGoals.plainId(id), count: 1 }); if (typeof loadGaneshaGoals === 'function') await loadGaneshaGoals(); } catch (e) { /* the list stays as it is */ } ebisuRedraw(); } }, 'Make it a goal');
    };
    listKids.push(el('div', { class: 'ware-grid' }, ...mine.rows.map(r => el('div', { class: 'ware-hideable' }, ebisuWareTile(r.tile, r.tag, r.row, ctx, r.shop + (r.tile.ware.vendor ? ' \u00b7 ' + r.tile.ware.vendor : '')), goalBit(r)))));
  }
  parts.push(el('section', { class: 'section' }, ...listKids));
  // Your goals (Ganesha) that a shop sells: one list, not two.
  let goals = null;
  try { goals = ganeshaGoals; } catch (e) { goals = null; }
  if (goals === null) { try { if (typeof loadGaneshaGoals === 'function') loadGaneshaGoals().then(ebisuRedraw); } catch (e) { /* no goals */ } }
  const sold = [];
  for (const g of (goals || []).filter(x => !x.done)) for (const hit of S.waresFor(g.item, ctx)) {
    const row = rep.factions.find(r => r.tag === hit.tag) || null, t = S.tile(hit.ware, hit.tag, row, ctx);
    if (t.state !== 'out') sold.push({ goal: g, hit, row, t });
  }
  if (sold.length) parts.push(el('section', { class: 'section' }, el('h2', {}, 'Sold for your goals'),
    el('p', { class: 'dim' }, 'Things you set as goals in Ganesha that a shop sells, or sells the blueprint of.'),
    el('div', { class: 'ware-grid' }, ...sold.slice(0, 60).map(x => ebisuWareTile(x.t, x.hit.tag, x.row, ctx, x.hit.shop + (x.hit.ware.vendor ? ' \u00b7 ' + x.hit.ware.vendor : ''))))));
  // What you can buy right now.
  // (s52: a ware you do not want can be hidden from this list; plan 33 step 4: hidden by name everywhere, kept by the helper.)
  const hidden = ebisuHiddenKeys(), nHidden = ebisuHiddenState().items.length;
  const can = S.canBuyNow(ctx, hidden), shops = new Set(can.map(c => c.tag)).size;
  const hide = c => el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', 'data-hide-ware': '1', 'aria-description': 'Hide ' + c.tile.ware.name + ' everywhere in the shops (Show again on the Shops tab, under Hidden)', onclick: () => ebisuHideItem(c.tile.ware.name, true) }, 'Hide');
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Can buy now', el('span', { class: 'subtab-count' }, String(can.length))),
    nHidden ? el('p', { class: 'dim' }, nHidden + (nHidden === 1 ? ' item you hid is' : ' items you hid are') + ' left out here and in every shop. ',
      el('button', { class: 'btn btn-quiet btn-tiny', type: 'button', 'data-show-wares': '1', onclick: ebisuShowAllItems }, 'Show them all again')) : null,
    el('p', { class: 'dim' }, can.length ? can.length + (can.length === 1 ? ' thing' : ' things') + ' you do not have, at ' + shops + (shops === 1 ? ' shop' : ' shops') + ', that you can pay for, have the rank for, and that are on sale now. Left out: resources and consumables, blueprints for things you already have, and wares Pantheon cannot match to a game item.'
      : 'Nothing right now: every ware you could pay for is one you already have, is locked behind a rank, or is not on sale.'),
    // (2026-12-19, page speed) Drawn 60 at a time as it is scrolled (growList, dom.js), every one reachable; before, the
    // first 300 at once (some 6,400 elements and 330 pictures on a large account).
    growList(el('div', { class: 'ware-grid' }), can, c => el('div', { class: 'ware-hideable' }, ebisuWareTile(c.tile, c.tag, c.row, ctx, c.shop + (c.tile.ware.vendor ? ' \u00b7 ' + c.tile.ware.vendor : '')), hide(c)),
      // (bug hunt 5) as many as were shown before a redraw (a ware hidden, the stock or the news come)
      { keep: 'ebisu-can' })));
  return parts;
}

// ---------- The Nightwave tab (plan 24 step 4) ----------
function ebisuNightwaveTab(rep) {
  if (ebisuNightwave === null) {
    ebisuNightwave = false;
    fetch('/data/wiki/nightwave.json').then(a => (a.ok ? a.json() : null)).then(d => { ebisuNightwave = d || false; ebisuRedraw(); }).catch(() => { ebisuNightwave = false; ebisuRedraw(); });
  }
  const nw = rep.nightwave, cur = nw.current, parts = [];
  if (cur) {
    // (s57, the owner: "clean up the Nightwave tab") The season at a glance, as the Standing tab: rank and creds.
    const table = ebisuNightwave && ebisuNightwave.seasons ? ebisuNightwave.seasons[cur.tag] : null;
    const inRank = Math.max(0, cur.standing - cur.rank * nw.standingPerRank), done = Math.min(cur.rank, cur.ranks);
    const ring = typeof PantheonCharts !== 'undefined' ? PantheonCharts.scoreRing(done, cur.ranks, { size: 84, text: done + '/' + cur.ranks, label: 'ranks', colour: 'var(--accent)' }) : null;
    parts.push(el('div', { class: 'nw-season' }, ebisuEmblem('NightwaveShop', 'Nightwave', 'm'), el('div', { class: 'shop-title' }, el('h2', {}, cur.name), el('span', { class: 'dim' }, 'This Nightwave season'))));
    parts.push(el('div', { class: 'hero' },
      el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Rank'),
        el('div', { class: 'ebisu-left' }, ring,
          el('div', {}, el('div', { class: 'hero-num' }, el('b', {}, cur.rank <= cur.ranks ? String(cur.rank) : cur.ranks + ' + ' + cur.prestige), el('span', {}, cur.rank <= cur.ranks ? 'of ' + cur.ranks : 'prestige')),
            el('div', { class: 'hero-sub' }, ebisuNumber(cur.toNextRank) + ' standing to the next rank' + (cur.rank < cur.ranks ? '; ' + ebisuNumber(cur.toFinalRank) + ' to rank ' + cur.ranks + '.' : ' (each prestige rank gives ' + nw.prestigeCreds + ' creds).')),
            el('span', { class: 'meter nw-meter', role: 'img', 'aria-label': ebisuNumber(inRank) + ' of ' + ebisuNumber(nw.standingPerRank) + ' standing in this rank' }, el('i', { style: 'width:' + Math.min(100, inRank / nw.standingPerRank * 100).toFixed(1) + '%' }))))),
      el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Creds'),
        el('div', { class: 'hero-num' }, el('b', {}, ebisuNumber(cur.creds)), el('span', {}, 'creds')),
        el('div', { class: 'hero-sub' }, 'Spend them at Nora\'s Cred Offerings before the season ends; after that they only sell for credits.'),
        el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => ebisuShopOpen('NightwaveShop') }, 'Open the Cred Offerings \u2192')))));
    // The rank rewards as cards of one size: a tick when reached, the next one marked.
    if (table && (table.rewards || []).length) {
      const pic = r => {
        if (/\bCred\b/i.test(String(r.reward)) && cur.credType) return itemPicture(cur.credType, 'm', '');
        let entry = null;
        try { entry = typeof namesIndex === 'function' && typeof PantheonNames !== 'undefined' ? PantheonNames.lookup(namesIndex(), String(r.target || r.reward)) : null; } catch (e) { entry = null; }
        return entry && typeof namedPicture === 'function' ? namedPicture(entry, 'm') : pictureBlank('m', '');
      };
      // (s57, the owner: "horizontal like S&V, continuing with prestige tiers") One row that scrolls sideways: the
      // season's ranks, then its prestige ranks (each worth the prestige creds), scrolled to where you are.
      const tiers = table.rewards.map(r => ({ rank: r.rank, label: String(r.reward || ''), pic: () => pic(r) }));
      const top = Math.max(0, Number(table.prestigeRanks) || 0), last = cur.ranks;
      for (let k = 1; k <= top; k++) tiers.push({ rank: last + k, prestige: k, label: 'Prestige ' + k + ': ' + nw.prestigeCreds + ' creds', pic: () => cur.credType ? itemPicture(cur.credType, 'm', '') : pictureBlank('m', '') });
      const strip = el('ol', { class: 'plain nw-strip no-names', tabindex: '0', 'aria-label': 'Rank rewards, ' + tiers.length + ' tiers; scroll sideways' }, ...tiers.map(t => {
        const state = t.rank <= cur.rank ? 'nw-done' : t.rank === cur.rank + 1 ? 'nw-next' : '';
        return el('li', { class: 'nw-card ' + state + (t.prestige ? ' nw-prestige' : ''), 'data-rank': String(t.rank), 'aria-description': (t.prestige ? 'Prestige rank ' + t.prestige + ' (rank ' + t.rank + ')' : 'Rank ' + t.rank) + ': ' + t.label + (state === 'nw-done' ? ' (reached)' : state === 'nw-next' ? ' (your next rank)' : '') },
          el('span', { class: 'nw-card-rank' }, (state === 'nw-done' ? '\u2713 ' : '') + (t.prestige ? 'P' + t.prestige : t.rank)), el('span', { class: 'nw-card-pic' }, t.pic()), el('span', { class: 'nw-card-name' }, t.label));
      }));
      // A mouse wheel scrolls the row sideways; when the tab is drawn, the row starts a little before your next rank.
      strip.addEventListener('wheel', e => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && strip.scrollWidth > strip.clientWidth) { e.preventDefault(); strip.scrollLeft += e.deltaY; } }, { passive: false });
      setTimeout(() => { const at = strip.querySelector('.nw-next') || strip.querySelector('.nw-done:last-of-type'); if (at) strip.scrollLeft = Math.max(0, at.offsetLeft - 2 * at.offsetWidth); }, 0);
      const prestigeDone = Math.max(0, cur.rank - last);
      parts.push(el('section', { class: 'section' }, el('h2', {}, 'Rank rewards', el('span', { class: 'subtab-count' }, done + ' of ' + table.rewards.length + (top ? ' \u00b7 prestige ' + Math.min(prestigeDone, top) + ' of ' + top : ''))),
        el('p', { class: 'dim' }, 'A tick marks the ranks you have reached; scroll sideways for the rest. After rank ' + last + ' every prestige rank gives ' + nw.prestigeCreds + ' creds' + (top ? ' (this season has ' + top + ')' : '') + '. Pantheon cannot see whether you claimed a reward.'),
        strip));
    } else if (ebisuNightwave === false) parts.push(el('p', { class: 'dim' }, 'The table of rank rewards could not be read.'));
    else if (ebisuNightwave) parts.push(el('p', { class: 'dim' }, 'Pantheon has no reward list for this season yet.'));
  }
  const old = nw.seasons.filter(s => !s.isCurrent);
  if (old.length) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Season'), el('th', {}, 'Rank reached'), el('th', {}, 'Creds left'), el('th', {}, 'They sell for')));
    for (const s of old.slice().reverse()) t.append(el('tr', {}, el('td', {}, s.name), el('td', {}, s.rank <= s.ranks ? String(s.rank) : s.ranks + ' + ' + s.prestige + ' prestige'), el('td', {}, ebisuNumber(s.creds)), el('td', {}, s.creds ? ebisuNumber(s.sellCredits) + ' credits' : '-')));
    parts.push(el('section', { class: 'section' }, el('h2', {}, 'Earlier seasons'),
      nw.oldCreds ? el('p', { class: 'dim' }, ebisuNumber(nw.oldCreds) + ' creds from ended seasons can only be sold now: ' + ebisuNumber(nw.oldCredsCredits) + ' credits in all.') : null, el('div', { class: 'table-wrap' }, t)));
  }
  parts.push(plainDetails('ebisu.nightwave.how', 'How we worked it out', el('p', { class: 'dim' }, 'Each rank takes 10,000 standing; a season has 30 ranks (the first Intermission had 15), and every rank past the last is a prestige rank worth 15 creds. Your rank, standing and creds come from your inventory; the rewards of each rank from the WARFRAME Wiki\'s season pages.')));
  return parts;
}

// ---------- Rotation alerts (plan 33 step 4, s57; S&V's "Baro Ki'Teer: 12 new in stock, 9 you don't own") ----------
// For Kairos: each rotating shop with stock on sale now, how many of those you do not have, when the stock changes,
// and a button that opens the shop. redraw: the caller's own redraw, for when Ebisu's tables have been read.
let ebisuRotationKept = null;   // the last rotation list worked out, and what it was worked out from
function ebisuRotationSection(redraw) {
  if (typeof account === 'undefined' || !account || !accountInventory) return null;
  const again = () => { if (typeof redraw === 'function') redraw(); };
  if (ebisuConfig === null) { ebisuLoad().then(again); return null; }
  if (!ebisuShops) { const p = ebisuWantShops(); if (p) p.then(again); return null; }
  if (!ebisuConfig || !ebisuShops) return null;
  // (2026-12-19, page speed) Kept for the same account, shop table, world and minute: Kairos draws this on every
  // draw (twice when it opens, then each minute), and it works out every ware of every shop (some 70 ms).
  // (bug hunt 5) and the same news (the operations' shops and their ends), stock (Acrithis's picks) and game build: a
  // Kairos opened first drew it before the news came and kept that list for the rest of the minute.
  const world = typeof boosterState !== 'undefined' && boosterState ? boosterState.world : null, minute = Math.floor(Date.now() / 60000);
  const news = typeof huginnData !== 'undefined' ? huginnData : null, stock = ebisuStock, build = typeof catalogueBuild !== 'undefined' ? catalogueBuild : null;
  const kept = ebisuRotationKept;
  let list;
  if (kept && kept.account === account && kept.shops === ebisuShops && kept.config === ebisuConfig && kept.world === world && kept.minute === minute
    && kept.news === news && kept.stock === stock && kept.build === build) list = kept.list;
  else {
    const rep = ebisuReport();
    if (!rep) return null;
    list = PantheonShops.rotationAlerts(ebisuContext(rep));
    ebisuRotationKept = { account, shops: ebisuShops, config: ebisuConfig, world, minute, news, stock, build, list };
  }
  if (!list.length) return null;
  const open = tag => { Object.assign(ebisuState, { shop: tag, vendor: '', cat: 'all', from: '' }); if (typeof PantheonBlocks !== 'undefined' && PantheonBlocks.rememberTab) PantheonBlocks.rememberTab('ebisu', 'shops'); if (typeof show === 'function') show('ebisu'); };
  return el('section', { class: 'section' }, el('h2', {}, 'Shops this rotation'),
    el('div', { class: 'syn-grid' }, ...list.map(a => el('article', { class: 'card syn-card' + (a.lack ? '' : ' syn-maxed') },
      el('div', { class: 'syn-title' }, el('strong', {}, a.name), el('span', { class: a.lack ? 'shop-now' : 'ok' }, a.now + (a.now === 1 ? ' ware' : ' wares') + ' on sale now · ' + (a.lack ? a.lack + ' you do not have' : 'you have them all'))),
      a.until ? el('p', { class: 'dim' }, 'The stock changes in ', ebisuUntil(a.until), '.') : null,
      el('button', { class: 'btn btn-secondary syn-open', type: 'button', onclick: () => open(a.tag) }, 'Open shop →')))),
    el('p', { class: 'dim' }, 'Rotating stock that is known now: Baro and Varzia from the game\'s own list, Teshin\'s weekly offer and the other fixed loops, Acrithis\'s picks from the wiki\'s report, and event shops while their operation runs.'));
}

// (Plan 56) Ebisu's context card for the assistant (app/js/engine/page-context.js): the tab, the shop open, its filters.
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('ebisu', () => {
  const S = ebisuState;
  return { title: 'Ebisu (standing and shops)', tab: typeof PantheonBlocks !== 'undefined' ? PantheonBlocks.rememberedTab('ebisu') : '', open: S.shop ? { kind: 'Shop', name: ebisuShopName(S.shop) } : null,
    filters: [{ what: 'Search', value: S.query }, { what: 'Vendor', value: S.vendor }, { what: 'Category', value: S.cat === 'all' ? '' : S.cat }, { what: 'Owned items hidden', value: S.hideOwned ? 'yes' : '' }] };
});
