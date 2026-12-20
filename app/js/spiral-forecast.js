// The Spiral Forecast on Kairos's "Spiral Forecast" tab (2026-12-16; plan 47). As asked: "copy and reformat the 1999
// calendar into an interactable Spiral Forecast", "select a day to see all the spirals and the initial equipment rolls,
// and then select a spiral to see the forecast offerings after each completion", the weekly Circuit offers "in the
// margin for each week", "search and filter options above the calendar", both run layouts "toggle to change between
// them", and "an indicator if you rolled it and you don't own it".
// Three layers inside the Pom-2 Calendar window (calendar.js's window, scaled to the page): a month (last, this, next)
// with each day's 12 Spirals, a day as a 24-hour circle, and a Spiral drawn as Duviri's own screen with the Cave's
// offers in place of the mission arches. The filter bar above it is in Duviri's look. Nothing here is cut from the
// game: the Duviri look is drawn (CSS and SVG); item pictures are Pantheon's own picture route.
// Reads: PantheonDuviriCave (the rolls), PantheonCircuit (the week's offers), the account (accountInventory), the
// catalogue (names, classes), Kairos's world view (this week's Circuit). Uses dom.js's el(), calendar.js's window parts.
'use strict';

// Each mood, one entry: its colour (ticks, circle, banner), its mist (the Spiral screen's background, as the game's) and
// Dominus Thrax as the game shows him in that mood (each mood has its own pose): his head and his two hands, cut from
// captures of the running game (app/img/duviri, its sources.json), placed on the 1389 x 867 scene as [left, top, width].
// A mood not yet captured shows no Thrax. The mood's music can be added later (pinned: never shipped, only linked or the
// player's own).
const SF_MOODS = {
  Sorrow: { colour: '#7f8ea3', mist: ['#a3adbd', '#6b7485', '#3b404b'], accent: '#ff7a3d',
    thrax: { head: [505, -8, 380], left: [12, 236, 266], right: [1090, 236, 288] } },
  Fear: { colour: '#3b78c4', mist: ['#67e8f7', '#3aa9c9', '#226276'], accent: '#ff7a3d',
    thrax: { head: [505, -8, 380], left: [-9, 199, 288], right: [1101, 199, 288] } },
  Joy: { colour: '#8656b5', mist: ['#cbb0c7', '#a18fb1', '#6e5c7e'], accent: '#ff7a3d',
    thrax: { head: [495, 7, 409], left: [-15, 220, 362], right: [1034, 220, 362] } },
  Anger: { colour: '#b8432f', mist: ['#c75625', '#ae461d', '#662208'], accent: '#ffcf5a',
    thrax: { head: [516, 0, 358], left: [212, 175, 236], right: [948, 175, 240] } },
  Envy: { colour: '#5c9a45', mist: ['#c9e53b', '#8fa826', '#4c5a10'], accent: '#ffcf5a',
    thrax: { head: [505, -8, 380], left: [12, 228, 266], right: [1106, 228, 271] } }
};
const SF_MOOD_ORDER = ['Sorrow', 'Fear', 'Joy', 'Anger', 'Envy'];
const SF_KINDS = ['Bow', 'Sniper Rifle', 'Shotgun', 'Launcher', 'Rifle', 'Pistol', 'Heavy Blade', 'Glaive', 'Scythe', 'Polearm', 'Nikana', 'Whip', 'Warframe'];
const SF_VERSIONS = ['Prime', 'Vandal', 'Wraith', 'Kuva', 'Tenet', 'Coda', 'Prisma', 'Umbra'];
const SF_KEY = 'pantheon.spiralForecast';
const SF_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SF_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Where the page is (layer, month, day, Spiral, runs) for this visit; the filters, "runs up to" and the run layout
// are kept in this browser.
const sfState = { layer: 'month', month: null, day: null, spiral: null, runs: 0, tip: null };
function sfPrefs() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(SF_KEY) || 'null'); } catch (e) { p = null; }
  const f = p && p.filters ? p.filters : {};
  const hour = h => Number.isInteger(h) && h >= 0 && h <= 24;
  const hours = p && Array.isArray(p.hours) ? p.hours.filter(r => Array.isArray(r) && hour(r[0]) && hour(r[1]) && r[0] % 24 !== r[1] % 24).slice(0, 6) : [];
  return { layout: p && p.layout === 'strip' ? 'strip' : 'medallions', barOpen: !(p && p.barOpen === false), hours, upTo: Math.max(0, Math.min(5, Number(p && p.upTo) || 0)),
    filters: { names: Array.isArray(f.names) ? f.names.slice(0, 8) : [], kinds: Array.isArray(f.kinds) ? f.kinds : [], versions: Array.isArray(f.versions) ? f.versions : [],
      incarnon: f.incarnon === 'takes' || f.incarnon === 'installed' ? f.incarnon : '', notOwned: !!f.notOwned, notMastered: !!f.notMastered, all: !!f.all } };
}
function sfSavePrefs(p) { try { localStorage.setItem(SF_KEY, JSON.stringify(p)); } catch (e) { /* this visit only */ } }

// The rolls, worked out once per account copy: the lists (pools), what the account has, and each Spiral's roll after
// each number of runs, described for the filters, kept as they are asked for.
let sfMemo = null;
function sfContext() {
  if (typeof PantheonDuviriCave === 'undefined' || typeof accountInventory === 'undefined' || !accountInventory || typeof catalogueById === 'undefined' || !catalogueById) return null;
  const key = (typeof accountLoadedFor !== 'undefined' ? accountLoadedFor : '') + '|' + catalogueById.size;
  if (sfMemo && sfMemo.key === key) return sfMemo;
  const C = PantheonDuviriCave, inv = accountInventory;
  const nameOf = id => { const row = catalogueById.get(id); return row && row.name ? String(row.name) : ''; };
  const PRODUCT = { Suits: 3, LongGuns: 1, Pistols: 0, Melee: 5 }, gameItems = [], frameByName = new Map(), weaponByName = new Map();
  for (const row of catalogueById.values()) {
    const e = row && row.entry, c = e ? PRODUCT[e.productCategory] : undefined;
    if (c === undefined || (c !== 3 && e.slot !== c)) continue;
    gameItems.push({ path: row.id, name: row.name, category: c });
    const n = String(row.name || '').replace(/^<[^>]+>\s*/, '');
    if (c === 3) { if (!frameByName.has(n)) frameByName.set(n, row.id); } else if (!weaponByName.has(n)) weaponByName.set(n, row.id);
  }
  const lists = C.pools(inv, nameOf, gameItems);
  const W = typeof wiki !== 'undefined' && wiki ? wiki : {};
  const kindOf = p => { const s = W.weaponSlots && W.weaponSlots[p], m = W.weaponMelee && W.weaponMelee[p]; return (s && s.class) || (m && m.class) || ''; };
  const costs = W.incarnonIcons && W.incarnonIcons.costs ? Object.keys(W.incarnonIcons.costs) : [];
  const incarnon = new Set(costs.map(k => k.replace(/\s+Incarnon Genesis$/, '')));
  // Mastery from the account's own record of each item's affinity (XPInfo), Warframes 1000 a rank squared, weapons 500.
  const xp = new Map();
  for (const x of Array.isArray(inv.XPInfo) ? inv.XPInfo : []) if (x && typeof x.ItemType === 'string') xp.set(x.ItemType, Number(x.XP) || 0);
  // (Index plan, the one rule) PantheonProgress's mastery rule for the item (its kind's XP a rank, its top rank); the
  // plain formula below only when progress.js is not loaded or the item has no rule.
  const mastered = p => {
    const P = typeof PantheonProgress !== 'undefined' ? PantheonProgress : null, prow = catalogueById.get(p), rule = P && prow && P.masteryRule ? P.masteryRule(prow) : null;
    if (rule) return P.isMastered(xp.get(p) || 0, rule);
    const row = prow, frame = p.startsWith('/Lotus/Powersuits/'), max = row && /^(Kuva|Tenet|Coda)\s/.test(String(row.name || '')) ? 40 : 30;
    return (xp.get(p) || 0) >= (frame ? 1000 : 500) * max * max;
  };
  const ctx = { nameOf, kindOf, incarnon, facts: C.ownedFacts(inv), mastered };
  const ownedFamilies = new Set([3, 1, 0, 5].flatMap(c => (lists[c] || []).map(p => C.family(p, nameOf))));
  sfMemo = { key, C, lists, ctx, nameOf, cache: new Map(), frameByName, weaponByName, ownedFamilies, adapters: new Set(lists.incarnon.map(p => C.family(p, nameOf))) };
  return sfMemo;
}
function sfRoll(m, spiral, runs) {
  const k = spiral + '|' + runs;
  let r = m.cache.get(k);
  if (!r) { r = m.C.describeRoll(m.C.rollAt(spiral, runs, m.lists, m.nameOf), m.ctx); m.cache.set(k, r); }
  return r;
}
// The hours chosen in the filters (asked: "include hours ranges (multiple at a time) as an option"): [from, to] in local
// hours, 0 to 24, a range past midnight when to <= from. A Spiral is in them when any part of its two hours is in one of
// them (it can be played then); with none chosen every Spiral is.
function sfInHours(m, spiral, prefs) {
  if (!prefs.hours.length) return true;
  const d = new Date(m.C.spiralStart(spiral)), st = d.getHours() * 60 + d.getMinutes(), len = m.C.SPIRAL_MS / 60000;
  return prefs.hours.some(([a, b]) => { const lo = a * 60, hi = (b > a ? b : b + 24) * 60;
    return [-1440, 0, 1440].some(k => st + k < hi && st + k + len > lo); });
}
const sfHourName = h => new Date(2000, 0, 1, h % 24).toLocaleTimeString(PantheonFormat.locale(), { hour: 'numeric' });
// A Spiral's matches up to `upTo` runs: { runs (the fewest with a match, or -1), hits (that roll's), notOwned (in the
// first roll) }.
function sfSpiralMatch(m, spiral, prefs) {
  const out = { runs: -1, hits: [], notOwned: sfRoll(m, spiral, 0).all.filter(i => !i.owned) };
  if (!m.C.filtering(prefs.filters) || !sfInHours(m, spiral, prefs)) return out;
  for (let k = 0; k <= prefs.upTo; k++) {
    const hits = m.C.rollMatches(sfRoll(m, spiral, k), prefs.filters);
    if (hits.length) { out.runs = k; out.hits = hits; break; }
  }
  return out;
}

// Seen days (asked: "Yes, build seen days"): the Cave offers the game showed, kept by the helper as it reads the game's
// log (/api/duviri/seen), each placed on its Spiral and run count by its seed. A Spiral seen shows the game's offers;
// where they differ from the forecast, it says so.
let sfSeen = null;   // null: not asked yet; false: being read; [rolls]
let sfSeenIndex = null;   // { key, bySpiral: Map(spiral -> Map(runs -> { picks, same, missing, extra })) }
if (typeof PantheonAccountStorage !== 'undefined') PantheonAccountStorage.onSwitch(() => { sfSeen = null; sfSeenIndex = null; });   // (2026-12-19, step 2e) the offers seen are the account's: asked again after a switch
function sfLoadSeen(redraw) {
  if (sfSeen !== null || typeof api !== 'function') return;
  sfSeen = false;
  api('/api/duviri/seen').then(d => { sfSeen = d && Array.isArray(d.rolls) ? d.rolls : []; sfSeenIndex = null; redraw(); }).catch(() => { sfSeen = []; });
}
function sfSeenOf(m) {
  if (!Array.isArray(sfSeen) || !sfSeen.length) return null;
  const key = m.key + '|' + sfSeen.length;
  if (sfSeenIndex && sfSeenIndex.key === key) return sfSeenIndex.bySpiral;
  const bySpiral = new Map();
  for (const r of sfSeen) {
    const at = m.C.placeSeen(r);
    if (!at) continue;
    const picks = Array.isArray(r.picks) ? r.picks : [];
    const had = bySpiral.get(at.spiral) || new Map(), old = had.get(at.runs);
    if (old && old.picks.length >= picks.length) continue;   // a roll read again, or its cached copy (its seed alone)
    const cmp = m.C.compareSeen(picks, m.C.rollAt(at.spiral, at.runs, m.lists, m.nameOf));
    had.set(at.runs, Object.assign({ picks, at: Number(r.at) }, cmp));
    bySpiral.set(at.spiral, had);
  }
  sfSeenIndex = { key, bySpiral };
  return bySpiral;
}

const sfDayStart = (y, mo, d) => new Date(y, mo, d).getTime();
const sfClock = ms => new Date(ms).toLocaleTimeString(PantheonFormat.locale(), { hour: 'numeric', minute: '2-digit' }).replace(':00', '');
function sfDayKey(ms) { const d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
// The 12 Spirals that start in a local day (a Spiral starting just before midnight belongs to the day before).
function sfSpiralsOfDay(m, y, mo, d) {
  const from = sfDayStart(y, mo, d), to = sfDayStart(y, mo, d + 1);
  return m.C.spiralsBetween(from, to).filter(s => m.C.spiralStart(s) >= from);
}

// ---------- the filter bar (Duviri's look) ----------
function sfFilterBar(m, prefs, redraw) {
  const f = prefs.filters, save = () => { sfSavePrefs(prefs); redraw(); };
  const toggle = (list, v) => { const i = list.indexOf(v); if (i >= 0) list.splice(i, 1); else list.push(v); save(); };
  const chip = (on, label, act, title) => el('button', { class: 'sf-chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on), 'aria-description': title || null, onclick: act }, label);
  const group = (title, kids) => el('div', { class: 'sf-group' }, el('div', { class: 'sf-group-title' }, title), el('div', { class: 'sf-chips' }, ...kids));
  const names = new Set();
  for (const c of [3, 1, 0, 5]) for (const p of (m.lists[c] || []).concat(m.lists.unowned ? m.lists.unowned[c] || [] : [])) { const n = String(m.nameOf(p) || '').replace(/^<[^>]+>\s*/, ''); if (n) names.add(n); }
  const listId = 'sf-names';
  const input = el('input', { class: 'sf-search-input', type: 'search', list: listId, placeholder: 'Find a Warframe or weapon\u2026', 'aria-label': 'Find a Warframe or weapon' });
  const addName = () => { const v = input.value.trim(), hit = [...names].find(n => n.toLowerCase() === v.toLowerCase()); if (hit && !f.names.includes(hit)) { f.names.push(hit); save(); } else input.value = ''; };
  input.addEventListener('change', addName);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') addName(); });
  const anything = m.C.filtering(f) || prefs.hours.length > 0;
  // Hours: from and to (to past midnight when earlier), each range added as a chip; several at a time.
  const hourSel = (label, first, pick) => el('select', { class: 'sf-hour-sel', 'aria-label': label },
    ...Array.from({ length: 24 }, (_, k) => k + first).map(h => el('option', { value: String(h), selected: h === pick ? '' : null }, sfHourName(h))));
  const fromSel = hourSel('Hours from', 0, 18), toSel = hourSel('Hours to', 1, 23);
  const addHours = () => { const a = Number(fromSel.value), b = Number(toSel.value);
    if (a % 24 === b % 24 || prefs.hours.some(r => r[0] === a && r[1] === b) || prefs.hours.length >= 6) return;
    prefs.hours.push([a, b]); save(); };
  // Collapsed (asked: "Have the filter bar be collapsible"): the title, what is on, and the button to open it again.
  const on = f.names.length + f.kinds.length + f.versions.length + (f.incarnon ? 1 : 0) + (f.notOwned ? 1 : 0) + (f.notMastered ? 1 : 0) + prefs.hours.length;
  const toggleBar = el('button', { class: 'sf-chip sf-fold', type: 'button', 'aria-expanded': String(prefs.barOpen), onclick: () => { prefs.barOpen = !prefs.barOpen; save(); } },
    prefs.barOpen ? 'Hide filters \u25b4' : 'Show filters \u25be');
  const title = el('div', { class: 'sf-title' }, el('span', { class: 'sf-orn', 'aria-hidden': 'true' }, '\u25c6'), 'Spiral Forecast', el('span', { class: 'sf-orn', 'aria-hidden': 'true' }, '\u25c6'));
  if (!prefs.barOpen) return el('div', { class: 'sf-bar closed no-names', role: 'search', 'aria-label': 'Spiral Forecast filters' },
    title, el('div', { class: 'sf-summary' }, on ? on + PantheonFormat.word(on, ' filter on', ' filters on') + ' \u00b7 runs up to ' + prefs.upTo : 'No filters on'), toggleBar);
  return el('div', { class: 'sf-bar no-names', role: 'search', 'aria-label': 'Spiral Forecast filters' },
    el('div', { class: 'sf-bar-left' },
      title,
      el('div', { class: 'sf-search' }, input, el('datalist', { id: listId }, ...[...names].sort().map(n => el('option', { value: n })))),
      el('div', { class: 'sf-chips' }, ...f.names.map(n => chip(true, n + ' \u00d7', () => toggle(f.names, n), 'Remove ' + n)),
        anything ? el('button', { class: 'sf-chip sf-clear', type: 'button', onclick: () => { prefs.filters = sfPrefs().filters; Object.assign(prefs.filters, { names: [], kinds: [], versions: [], incarnon: '', notOwned: false, notMastered: false }); prefs.hours = []; save(); } }, 'Clear') : null)),
    el('div', { class: 'sf-groups' },
      group('Hours', [...prefs.hours.map(([a, b]) => chip(true, sfHourName(a) + '\u2013' + sfHourName(b) + ' \u00d7', () => { prefs.hours = prefs.hours.filter(r => r[0] !== a || r[1] !== b); save(); }, 'Remove these hours')),
        el('span', { class: 'sf-hours-add' }, fromSel, el('span', { 'aria-hidden': 'true' }, '\u2013'), toSel,
          el('button', { class: 'sf-chip', type: 'button', onclick: addHours, 'aria-description': 'Only Spirals that can be played in these hours count as a match' }, '+ Add'))]),
      group('Type', SF_KINDS.map(k => chip(f.kinds.includes(k), k, () => toggle(f.kinds, k)))),
      group('Version', SF_VERSIONS.map(v => chip(f.versions.includes(v), v, () => toggle(f.versions, v)))),
      group('Incarnon', [chip(f.incarnon === 'takes', 'Takes an adapter', () => { f.incarnon = f.incarnon === 'takes' ? '' : 'takes'; save(); }, 'A weapon whose family has an Incarnon Genesis, with no adapter on yours yet'),
        chip(f.incarnon === 'installed', 'Adapter installed', () => { f.incarnon = f.incarnon === 'installed' ? '' : 'installed'; save(); })]),
      group('Owned', [chip(f.notOwned, 'Not owned', () => { f.notOwned = !f.notOwned; save(); }), chip(f.notMastered, 'Not mastered', () => { f.notMastered = !f.notMastered; save(); })])),
    el('div', { class: 'sf-bar-side' },
      el('div', { class: 'sf-group-title' }, 'Runs up to'),
      el('div', { class: 'sf-meds', role: 'radiogroup', 'aria-label': 'Runs up to' }, ...[0, 1, 2, 3, 4, 5].map(n => el('button', { class: 'sf-med' + (prefs.upTo === n ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(prefs.upTo === n), onclick: () => { prefs.upTo = n; save(); } }, String(n)))),
      el('div', { class: 'sf-match' }, 'Match ', el('b', {}, f.all ? 'all named items in one roll' : 'any item'), ' ',
        el('button', { class: 'sf-chip', type: 'button', onclick: () => { f.all = !f.all; save(); }, 'aria-description': 'With two or more names: any one of them, or all of them in the same roll' }, 'Switch'))), toggleBar);
}

// ---------- layer 1: the month ----------
function sfMonth(m, prefs, now, world, redraw) {
  const today = new Date(now), base = new Date(today.getFullYear(), today.getMonth(), 1);
  const months = [-1, 0, 1].map(k => new Date(base.getFullYear(), base.getMonth() + k, 1));
  const pickKey = sfState.month || (base.getFullYear() + '-' + base.getMonth());
  const shown = months.find(d => d.getFullYear() + '-' + d.getMonth() === pickKey) || base;
  const y = shown.getFullYear(), mo = shown.getMonth(), days = new Date(y, mo + 1, 0).getDate(), startDow = shown.getDay();
  const head = el('div', { class: 'pom-sunken cal-head' }, el('span', { class: 'sf-head-title' }, 'DUVIRI'),
    el('span', { class: 'sf-head-sub' }, 'The Cave\u2019s offers, Spiral by Spiral'),
    el('div', { class: 'cal-months', role: 'tablist', 'aria-label': 'Months' }, el('span', { class: 'cal-month-name' }, SF_MONTHS[mo]),
      ...months.map(d => [el('span', { class: 'cal-dash', 'aria-hidden': 'true' }),
        el('button', { class: 'cal-tab', type: 'button', role: 'tab', 'aria-selected': String(d === shown), 'aria-label': SF_MONTHS[d.getMonth()],
          onclick: () => { sfState.month = d.getFullYear() + '-' + d.getMonth(); redraw(); } }, calendarImg(d === shown ? 'tab-on' : 'tab-off'))]).flat()));
  const legend = el('div', { class: 'pom-sunken sf-legend' },
    el('div', {}, el('span', { class: 'sf-key' }, el('span', { class: 'sf-badge sf-badge-key' }, '3'), 'Spirals with a match'),
      el('span', { class: 'sf-key' }, el('span', { class: 'sf-new sf-new-key' }, '+1'), 'offer something not owned')),
    el('div', {}, el('span', { class: 'sf-key' }, el('span', { class: 'sf-swatch sf-swatch-worked' }), 'worked out'), el('span', { class: 'sf-key' }, el('span', { class: 'sf-stamp-key' }, '\u2713'), 'seen'),
      ...SF_MOOD_ORDER.map(md => el('span', { class: 'sf-key' }, el('span', { class: 'sf-swatch', style: 'background:' + SF_MOODS[md].colour }), md))));
  const grid = el('div', { class: 'cal-grid', role: 'grid', 'aria-label': SF_MONTHS[mo] + ' ' + y }), seen = sfSeenOf(m);
  for (let i = 0; i < 42; i++) {
    const d = i - startDow + 1;
    if (d < 1 || d > days) { grid.append(el('div', { class: 'cal-cell cal-blank', 'aria-hidden': 'true' })); continue; }
    const sps = sfSpiralsOfDay(m, y, mo, d), from = sfDayStart(y, mo, d), isToday = sfDayKey(now) === sfDayKey(from), past = sfDayStart(y, mo, d + 1) <= now;
    const res = sps.map(s => sfSpiralMatch(m, s, prefs)), hits = res.filter(r => r.runs >= 0).length, notOwned = res.filter(r => r.notOwned.length).length;
    const seenHere = seen ? sps.filter(s => seen.has(s)) : [], differs = seenHere.filter(s => [...seen.get(s).values()].some(x => !x.same)).length;
    const label = d + ' ' + SF_MONTHS[mo] + (hits ? ', ' + hits + ' Spirals with a match' : '') + (notOwned ? ', ' + notOwned + ' offer something not owned' : '') +
      (seenHere.length ? ', ' + seenHere.length + ' seen in the game' + (differs ? ', ' + differs + ' unlike the forecast' : '') : past ? ', worked out' : '');
    grid.append(el('button', { class: 'cal-cell ' + (isToday ? 'cal-today' : past ? 'sf-past' + (seenHere.length ? ' sf-seen' : ' sf-worked') : 'cal-open'), type: 'button', role: 'gridcell', 'aria-label': label,
      onclick: () => { sfState.layer = 'day'; sfState.day = [y, mo, d]; redraw(); } },
      el('span', { class: 'cal-date' }, String(d)),
      hits ? el('span', { class: 'sf-badge', title: hits + ' Spirals with a match' }, String(hits)) : null,
      notOwned ? el('span', { class: 'sf-new', title: notOwned + ' Spirals offer something you do not own' }, '+' + notOwned) : null,
      seenHere.length ? el('span', { class: 'sf-stamp sf-stamp-seen' + (differs ? ' differs' : ''), title: seenHere.length + ' Spirals seen in the game' + (differs ? ', ' + differs + ' unlike the forecast' : '') },
        '\u2713 ' + seenHere.length + ' seen' + (differs ? ' \u00b7 ' + differs + ' \u2260' : '')) : past ? el('span', { class: 'sf-stamp' }, '\u2248 worked out') : null,
      el('span', { class: 'sf-ticks', 'aria-hidden': 'true' }, ...sps.map((s, k) => el('i', { class: res[k].runs >= 0 ? 'hit' : sfInHours(m, s, prefs) ? null : 'off', style: 'background:' + SF_MOODS[m.C.mood(s)].colour })))));
  }
  const gridbox = el('div', { class: 'pom-sunken cal-gridbox' },
    el('div', { class: 'cal-dows', 'aria-hidden': 'true' }, ...['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(t => el('div', { class: 'pom-raised cal-dow' }, t))), grid);
  // The margin: beside each week row, that week's Circuit (the week holding the row's Monday).
  const weeks = [], circuitNow = world && world.circuit ? world.circuit : null;
  for (let row = 0; row < 6; row++) {
    const first = row * 7 - startDow + 1;
    if (first > days) break;
    const monday = sfDayStart(y, mo, first + 1) + 12 * 3600000;
    const w = typeof PantheonCircuit !== 'undefined' ? PantheonCircuit.week(monday, circuitNow) : null;
    if (!w) continue;
    const isNow = now >= w.from && now < w.to;
    const frame = n => { const id = m.frameByName.get(n), have = m.ownedFamilies.has(m.C.family(id || '', m.nameOf)) && !!id;
      return el('span', { class: 'sf-item' + (have ? ' have' : ''), 'aria-description': n + (have ? ' (owned)' : ' (not owned)') }, id ? sfPic(id, 'sf-item-pic') : null, n); };
    const adapter = n => { const has = m.adapters.has(n); return el('span', { class: 'sf-item' + (has ? ' have' : ''), 'aria-description': n + ' Incarnon Genesis' + (has ? ' (installed on yours)' : '') }, n); };
    weeks.push(el('div', { class: 'pom-sunken sf-week' + (isNow ? ' now' : ''), style: 'top:' + (163 + row * 113) + 'px' },
      el('div', {}, el('div', { class: 'sf-week-head' }, 'The Circuit'), el('div', { class: 'sf-items' }, ...(w.normal.length ? w.normal.map(frame) : [el('span', { class: 'sf-unknown' }, 'not known yet')]))),
      el('div', {}, el('div', { class: 'sf-week-head' }, 'Steel Path \u00b7 Incarnon'), el('div', { class: 'sf-items' }, ...(w.hard.length ? w.hard.map(adapter) : [el('span', { class: 'sf-unknown' }, 'not known yet')]))),
      el('span', { class: 'sf-when' }, isNow ? 'this week' : w.fromGame ? '' : w.hardUnchecked ? 'rotation (adapters unchecked)' : 'rotation')));
  }
  return [head, legend, gridbox, ...weeks];
}

function sfPic(id, cls) {
  const src = typeof PantheonPictures !== 'undefined' ? PantheonPictures.pictureUrl(id) : null;
  if (!src) return null;
  const img = el('img', { class: cls, src, alt: '', loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => img.remove());
  return img;
}

// ---------- layer 2: the day ----------
function sfSvg(tag, attrs, ...kids) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null) n.setAttribute(k, v); }
  for (const c of kids) if (c != null) n.append(c);
  return n;
}
function sfDay(m, prefs, now, redraw) {
  const [y, mo, d] = sfState.day, from = sfDayStart(y, mo, d), to = sfDayStart(y, mo, d + 1), date = new Date(from);
  const sps = sfSpiralsOfDay(m, y, mo, d), first = sps.length ? m.C.spiralStart(sps[0]) - 2 * 3600000 : from;
  const all = [m.C.spiralAt(first)].concat(sps).filter((s, i, a) => a.indexOf(s) === i && m.C.spiralStart(s) + 7200000 > from);
  const W = 740, R = 330, r0 = 175, cx = W / 2, cy = W / 2 + 4, span = to - from;
  const ang = ms => ((ms - from) / span) * 2 * Math.PI - Math.PI / 2, pt = (a, r) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const open = s => { sfState.layer = 'spiral'; sfState.spiral = s; sfState.runs = 0; redraw(); };
  const svg = sfSvg('svg', { class: 'sf-clock', width: W, height: W + 10, viewBox: '0 0 ' + W + ' ' + (W + 10), role: 'group', 'aria-label': 'The day\u2019s Spirals' },
    sfSvg('circle', { cx, cy, r: R + 22, class: 'sf-face' }));
  for (const s of all) {
    const st = m.C.spiralStart(s), en = st + 7200000, a0 = ang(Math.max(st, from)), a1 = ang(Math.min(en, to)) - 0.004;   // the day's own 24 hours: the Spirals over midnight are cut there
    const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R), [x2, y2] = pt(a1, r0), [x3, y3] = pt(a0, r0);
    const md = m.C.mood(s), res = sfSpiralMatch(m, s, prefs), cur = st <= now && now < en, past = en <= now;
    const seg = sfSvg('path', { class: 'sf-seg' + (cur ? ' now' : ''), d: 'M' + x0 + ' ' + y0 + ' A' + R + ' ' + R + ' 0 0 1 ' + x1 + ' ' + y1 + ' L' + x2 + ' ' + y2 + ' A' + r0 + ' ' + r0 + ' 0 0 0 ' + x3 + ' ' + y3 + 'Z',
      fill: SF_MOODS[md].colour, opacity: !sfInHours(m, s, prefs) ? '.3' : past ? '.55' : '1', tabindex: '0', role: 'button', 'aria-label': md + ' Spiral, ' + sfClock(st) + ' to ' + sfClock(en) + (res.runs >= 0 ? ', a match' : ''),
      onclick: () => open(s), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(s); } } }, sfSvg('title', {}, md + ' \u00b7 ' + sfClock(st) + ' to ' + sfClock(en)));
    const [tx, ty] = pt((a0 + a1) / 2, (R + r0) / 2);
    svg.append(seg, sfSvg('text', { x: tx, y: ty - 2, class: 'sf-seg-mood' }, md.toUpperCase()), sfSvg('text', { x: tx, y: ty + 18, class: 'sf-seg-time' }, sfClock(st)));
    if (res.runs >= 0) { const [hx, hy] = pt((a0 + a1) / 2, R - 18); svg.append(sfSvg('circle', { cx: hx, cy: hy, r: 11, class: 'sf-seg-hit' }), sfSvg('text', { x: hx, y: hy + 5, class: 'sf-seg-hit-n' }, String(res.runs))); }
    if (res.notOwned.length) { const [nx, ny] = pt((a0 + a1) / 2, r0 + 18); svg.append(sfSvg('circle', { cx: nx, cy: ny, r: 7, class: 'sf-seg-new' }, sfSvg('title', {}, 'Offers something you do not own'))); }
  }
  for (let h = 0; h < 24; h += 2) { const a = (h / 24) * 2 * Math.PI - Math.PI / 2, [x, yy] = pt(a, R + 12), [x2, y2] = pt(a, R + 2); svg.append(sfSvg('line', { x1: x, y1: yy, x2, y2, class: 'sf-tick' })); }
  for (const [h, t] of [[0, '12 AM'], [6, '6 AM'], [12, '12 PM'], [18, '6 PM']]) { const [x, yy] = pt((h / 24) * 2 * Math.PI - Math.PI / 2, r0 - 26); svg.append(sfSvg('text', { x, y: yy + 6, class: 'sf-hour' }, t)); }
  if (now >= from && now < to) { const [x, yy] = pt(ang(now), R + 18); svg.append(sfSvg('line', { x1: cx, y1: cy, x2: x, y2: yy, class: 'sf-hand' }), sfSvg('circle', { cx, cy, r: 8, class: 'sf-hand-dot' })); }
  svg.append(sfSvg('text', { x: cx, y: cy - 14, class: 'sf-day-big' }, SF_DAYS[date.getDay()].slice(0, 3).toUpperCase() + ' ' + d),
    sfSvg('text', { x: cx, y: cy + 18, class: 'sf-day-small' }, now >= from && now < to ? 'now ' + sfClock(now) : SF_MONTHS[mo] + ' ' + y));
  const seen = sfSeenOf(m);
  const list = el('div', { class: 'pom-sunken sf-list' }, ...all.map(s => {
    const sn = seen && seen.get(s), s0 = sn && sn.get(0), r = s0 && s0.picks.length ? m.C.describeRoll(m.C.seenRoll(s0.picks), m.ctx) : sfRoll(m, s, 0);
    const st = m.C.spiralStart(s), md = m.C.mood(s), res = sfSpiralMatch(m, s, prefs), hit = new Set(res.runs === 0 ? res.hits.map(i => i.name) : []);
    const name = i => [hit.has(i.name) ? el('b', {}, i.name) : i.name, i.owned ? null : el('span', { class: 'sf-tag-new', }, 'UNOWNED')];
    const join = arr => arr.flatMap((i, k) => (k ? [', '] : []).concat(name(i)));
    return el('button', { class: 'sf-row' + (st <= now && now < st + 7200000 ? ' now' : '') + (sfInHours(m, s, prefs) ? '' : ' off'), type: 'button', onclick: () => open(s) },
      el('div', {}, el('div', { class: 'sf-row-time' }, sfClock(st)), el('span', { class: 'sf-row-mood', style: 'background:' + SF_MOODS[md].colour }, md),
        res.runs > 0 ? el('div', { class: 'sf-row-runs' }, 'match after ' + res.runs) : null,
        sn ? el('div', { class: 'sf-row-seen' + ([...sn.values()].some(x => !x.same) ? ' differs' : '') }, '\u2713 seen' + ([...sn.values()].some(x => !x.same) ? ', unlike the forecast' : '')) : null),
      el('div', { class: 'sf-row-roll' }, el('div', { class: 'sf-row-frames' }, ...join(r.warframes)), el('div', { class: 'sf-row-weapons' }, ...join(r.weapons))));
  }));
  return [el('button', { class: 'pom-raised sf-back', type: 'button', onclick: () => { sfState.layer = 'month'; sfState.month = y + '-' + mo; redraw(); } }, '\u25c4 ' + SF_MONTHS[mo]),
    el('div', { class: 'sf-daytitle' }, SF_DAYS[date.getDay()] + ', ' + SF_MONTHS[mo] + ' ' + d),
    el('div', { class: 'pom-sunken sf-clockbox' }, svg), list];
}

// ---------- layer 3: the Spiral (Duviri's screen) ----------
function sfSpiral(m, prefs, now, redraw) {
  const s = sfState.spiral, md = m.C.mood(s), look = SF_MOODS[md], st = m.C.spiralStart(s), en = st + 7200000, date = new Date(st);
  const seenRuns = (sfSeenOf(m) || new Map()).get(s) || new Map();
  const runs = Math.max(0, Math.min(8, sfState.runs)), seenNow = seenRuns.get(runs), filtering = m.C.filtering(prefs.filters);
  const roll = seenNow && seenNow.picks.length ? m.C.describeRoll(m.C.seenRoll(seenNow.picks), m.ctx) : sfRoll(m, s, runs);
  const plain = p => String(m.nameOf(p) || p.split('/').pop()).replace(/^<[^>]+>\s*/, '');
  const hits = new Set(filtering ? m.C.rollMatches(roll, prefs.filters).map(i => i.name) : []);
  const scene = el('div', { class: 'sf-dvs' + (prefs.layout === 'strip' ? ' strip' : ''), style: '--sf-m1:' + look.mist[0] + ';--sf-m2:' + look.mist[1] + ';--sf-m3:' + look.mist[2] + ';--sf-accent:' + look.accent });
  const tip = el('div', { class: 'sf-tip', role: 'tooltip' });
  const next = SF_MOOD_ORDER[(SF_MOOD_ORDER.indexOf(md) + 1) % 5];
  const showTip = (it, node) => {
    const later = [];
    for (let k = s + 1; k < s + 12 * 42 && later.length < 3; k++) if (sfRoll(m, k, 0).all.some(x => x.name === it.name)) later.push(k);
    tip.replaceChildren(...[el('div', { class: 'sf-tip-name' }, it.name),
      el('div', {}, it.kind + (it.incarnon ? ' \u00b7 Incarnon' + (it.adapter ? ' (adapter installed)' : ' (no adapter yet)') : '')),
      it.owned ? el('div', {}, it.name + ' [' + it.rank + ']' + (it.forma ? '   \u2726 ' + it.forma + ' Forma' : '') + (it.mastered ? '' : ' \u00b7 not mastered')) : el('div', { class: 'sf-tip-new' }, 'Not owned: the Cave lends it for the run'),
      it.sure ? null : el('div', { class: 'sf-tip-dim' }, 'You own two of one tier: the Cave may show the other.'),
      el('div', { class: 'sf-tip-head' }, 'Also offered, no runs'),
      ...(later.length ? later.map(k => el('div', {}, new Date(m.C.spiralStart(k)).toLocaleString(PantheonFormat.locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric' }) + ' \u00b7 ' + m.C.mood(k))) : [el('div', {}, 'Not in the next six weeks')])].filter(Boolean));
    const sr = scene.getBoundingClientRect(), nr = node.getBoundingClientRect(), z = sr.width / 1389 || 1;
    tip.style.left = Math.min(1389 - 320, (nr.right - sr.left) / z + 6) + 'px';
    tip.style.top = Math.max(10, Math.min(867 - 220, (nr.top - sr.top) / z)) + 'px';
    tip.classList.add('on');
  };
  const hideTip = () => { tip.classList.remove('on'); scene.classList.remove('hovering'); };
  const arch = (it, w, h) => {
    const a = el('div', { class: 'sf-arch' + (hits.has(it.name) ? ' hit' : '') + (it.owned ? '' : ' unowned'), tabindex: '0', style: 'width:' + Math.max(w + 40, it.category === 3 ? 160 : 124) + 'px', 'aria-label': it.name + (it.owned ? '' : ', not owned') + (hits.has(it.name) ? ', a match' : '') },
      it.owned ? null : el('span', { class: 'sf-noown' }, 'NOT OWNED'),
      el('div', { class: 'sf-frame', style: 'width:' + w + 'px;height:' + h + 'px' }, el('div', { class: 'sf-arch-pic' }, sfPic(it.path, '') || el('span', { class: 'sf-ini' }, it.name.slice(0, 2)))),
      el('div', { class: 'sf-label' }, it.name),
      el('div', { class: 'sf-sub' }, it.category === 3 ? (it.owned ? '[' + it.rank + ']' + (it.forma ? ' \u2726' + it.forma : '') : '') : it.kind + (it.incarnon ? ' \u00b7 Incarnon' : '')));
    const on = () => { scene.classList.add('hovering'); showTip(it, a); };
    a.addEventListener('mouseenter', on); a.addEventListener('focus', on); a.addEventListener('mouseleave', hideTip); a.addEventListener('blur', hideTip);
    return a;
  };
  const strip = prefs.layout === 'strip';
  const fTop = strip ? 200 : 262, wTop = strip ? 400 : 560, fw = strip ? 92 : 118, fh = strip ? 120 : 160, ww = strip ? 70 : 84, wh = strip ? 92 : 112;
  // (Bug hunt 2026-12-17, BH-005) What is not there (no seen note) is left out: append() writes a null as "null".
  scene.append(...[el('div', { class: 'sf-mist', 'aria-hidden': 'true' }), el('div', { class: 'sf-ring', 'aria-hidden': 'true' }), sfThrax(md),
    el('button', { class: 'sf-dvs-back', type: 'button', onclick: () => { sfState.layer = 'day'; sfState.day = [date.getFullYear(), date.getMonth(), date.getDate()]; redraw(); } },
      '\u25c4 ' + date.toLocaleDateString(PantheonFormat.locale(), { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase()),
    el('div', { class: 'sf-banner' }, el('span', { class: 'sf-banner-mood' }, md.toUpperCase()), el('span', { class: 'sf-banner-sp' }, 'SPIRAL')),
    el('div', { class: 'sf-banner-when' }, st <= now && now < en ? next + ' ' + kairosIn(en, now) : sfClock(st) + ' \u2013 ' + sfClock(en)),
    seenNow ? el('div', { class: 'sf-seen-note' + (seenNow.same ? '' : ' differs') }, seenNow.same ? '\u2713 Seen in the game' + (seenNow.picks.length ? ': as worked out' : '')
      : '\u2260 Seen in the game: not as worked out (' + [seenNow.missing.length ? 'not shown: ' + seenNow.missing.map(plain).join(', ') : '', seenNow.extra.length ? 'shown instead: ' + seenNow.extra.map(plain).join(', ') : ''].filter(Boolean).join('; ') + ')') : null,
    el('div', { class: 'sf-toggle', role: 'radiogroup', 'aria-label': 'Runs shown as' }, el('span', { class: 'sf-toggle-label' }, 'RUNS'),
      ...[['medallions', 'MEDALLIONS'], ['strip', 'STRIP']].map(([v, t]) => el('button', { class: 'sf-tog' + (prefs.layout === v ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(prefs.layout === v),
        onclick: () => { prefs.layout = v; sfSavePrefs(prefs); redraw(); } }, t))),
    el('div', { class: 'sf-group-name', style: 'left:50%;margin-left:-45px;top:' + (fTop - 26) + 'px' }, 'WARFRAMES'),
    el('div', { class: 'sf-arches', style: 'top:' + fTop + 'px' }, ...roll.warframes.map(it => arch(it, fw, fh)))].filter(Boolean));
  const wrow = el('div', { class: 'sf-arches', style: 'top:' + wTop + 'px' });
  for (const [c, t] of [[1, 'PRIMARY'], [0, 'SECONDARY'], [5, 'MELEE']]) {
    const items = roll.weapons.filter(i => i.category === c);
    if (items.length) wrow.append(el('div', { class: 'sf-cat' }, el('div', { class: 'sf-group-name sf-cat-name' }, t), el('div', { class: 'sf-cat-row' }, ...items.map(it => arch(it, ww, wh)))));
  }
  scene.append(wrow);
  const pick = k => { sfState.runs = k; redraw(); };
  const runHits = k => (filtering ? m.C.rollMatches(sfRoll(m, s, k), prefs.filters) : []);
  if (!strip) {
    scene.append(el('div', { class: 'sf-runs', role: 'radiogroup', 'aria-label': 'After how many runs' }, el('span', { class: 'sf-toggle-label' }, 'AFTER RUNS'),
      ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => { const h = runHits(k); return el('button', { class: 'sf-med' + (k === runs ? ' on' : '') + (h.length ? ' hit' : '') + (seenRuns.has(k) ? ' seen' : ''), type: 'button', role: 'radio', 'aria-checked': String(k === runs),
        'aria-description': (h.length ? h.map(i => i.name).join(', ') : (k ? 'After ' + k + ' successful runs' : 'The first roll')) + (seenRuns.has(k) ? ' (seen in the game)' : ''), onclick: () => pick(k) }, String(k)); })));
  } else {
    scene.append(el('div', { class: 'sf-strip' }, ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => {
      const sk = seenRuns.get(k), r = sk && sk.picks.length ? m.C.describeRoll(m.C.seenRoll(sk.picks), m.ctx) : sfRoll(m, s, k), hs = new Set(runHits(k).map(i => i.name));
      const line = i => el('div', { class: 'sf-strip-n' + (hs.has(i.name) ? ' hit' : '') }, i.name, i.owned ? null : el('span', { class: 'sf-tag-new', }, 'UNOWNED'));
      return el('button', { class: 'sf-col' + (k === runs ? ' on' : ''), type: 'button', onclick: () => pick(k), 'aria-pressed': String(k === runs) },
        el('div', { class: 'sf-col-head' }, (k === 0 ? 'FIRST ROLL' : 'AFTER ' + k + ' RUN' + (k > 1 ? 'S' : '')) + (seenRuns.has(k) ? ' \u2713' : '')),
        el('div', { class: 'sf-col-group' }, 'WARFRAMES'), ...r.warframes.map(line), el('div', { class: 'sf-col-group' }, 'WEAPONS'), ...r.weapons.map(line));
    })));
  }
  scene.append(tip);
  return [scene];
}
// Dominus Thrax over the arches, in the mood's own pose (pictures cut from the game; none for a mood not yet captured).
const SF_THRAX_IMG = '/img/duviri/';
function sfThrax(md) {
  const th = SF_MOODS[md] && SF_MOODS[md].thrax;
  if (!th) return null;
  const part = (key, file) => el('img', { class: 'sf-thrax sf-thrax-' + key, src: pictureStamp(SF_THRAX_IMG + 'thrax-' + md.toLowerCase() + '-' + file + '.png'), alt: '', decoding: 'async',
    style: 'left:' + th[key][0] + 'px;top:' + th[key][1] + 'px;width:' + th[key][2] + 'px' });
  return el('div', { class: 'sf-thrax-all', 'aria-hidden': 'true' }, part('left', 'hand-left'), part('right', 'hand-right'), part('head', 'head'));
}

// ---------- the window ----------
function spiralForecastWindow(world, now) {
  const m = sfContext();
  if (!m || typeof calendarImg !== 'function') return null;
  const prefs = sfPrefs();
  const redraw = () => { if (typeof kairosRedraw === 'function') kairosRedraw(); };
  sfLoadSeen(redraw);
  let body;
  if (sfState.layer === 'spiral' && sfState.spiral != null) body = sfSpiral(m, prefs, now, redraw);
  else if (sfState.layer === 'day' && sfState.day) body = sfDay(m, prefs, now, redraw);
  else body = sfMonth(m, prefs, now, world, redraw);
  // The taskbar names the next Spiral with a match (from now, up to six weeks).
  let next = null;
  if (m.C.filtering(prefs.filters)) for (let s = m.C.spiralAt(now); s < m.C.spiralAt(now) + 12 * 42 && !next; s++) { const r = sfSpiralMatch(m, s, prefs); if (r.runs >= 0) next = { s, r }; }
  const nextText = next ? [el('div', { class: 'cal-task-name' }, 'Next match: ' + new Date(m.C.spiralStart(next.s)).toLocaleString(PantheonFormat.locale(), { weekday: 'short', hour: 'numeric' }) + ', ' + m.C.mood(next.s)),
    el('div', { class: 'cal-task-line' }, next.r.hits.slice(0, 2).map(i => i.name + (i.kind && i.kind !== 'Warframe' ? ' (' + i.kind + ')' : '')).join(', ') + (next.r.runs ? ' after ' + next.r.runs + PantheonFormat.word(next.r.runs, ' run', ' runs') : ', in the first roll'))]
    : [el('div', { class: 'cal-task-name' }, m.C.filtering(prefs.filters) ? 'No match in six weeks' : 'Choose what to look for'), el('div', { class: 'cal-task-line' }, m.C.filtering(prefs.filters) ? 'Try more runs, or fewer filters.' : 'Filters are above the window.')];
  const here = m.C.spiralAt(now);
  const stage = el('div', { class: 'pom-stage no-names sf-stage' },
    el('div', { class: 'pom-desktop', 'aria-hidden': 'true', style: 'background-image:url(' + CAL_IMG + CAL_WALLPAPERS[calendarWallpaper() - 1] + ')' }),
    el('div', { class: 'pom-titlebar' }, calendarImg('icon-window'), el('span', {}, 'Spiral Forecast')),
    el('div', { class: 'pom-body' + (sfState.layer === 'spiral' ? ' sf-body-dvs' : '') }, ...body),
    el('div', { class: 'pom-wall' }, el('b', { class: 'cal-wall-date' }, new Date(now).toLocaleDateString(PantheonFormat.locale(), { weekday: 'short', month: 'short', day: 'numeric' }) + ' \u00b7 ' + m.C.mood(here) + ' Spiral'), calendarImg('icon-date', 'cal-date-pic')),
    el('div', { class: 'pom-taskbar' }, ...[['map', 589], ['calendar', 675], ['chat', 757], ['book', 1173], ['tools', 1255], ['power', 1335]].map(([n, x]) => el('span', { class: 'cal-app', style: 'left:' + x + 'px', 'aria-hidden': 'true' }, calendarImg('app-' + n))), ...nextText));
  const fit = el('div', { class: 'pom-fit' }, stage);
  if (calendarFitWatch) calendarFitWatch.observe(fit); else requestAnimationFrame(() => calendarFit(fit));
  const copied = typeof currentAccountMeta === 'function' && currentAccountMeta() ? Number(currentAccountMeta().sourceTime) || Number(currentAccountMeta().importedAt) || 0 : 0;
  return el('section', { class: 'section sf' }, el('h2', {}, 'Spiral Forecast'),
    el('p', { class: 'dim' }, 'The Warframes and weapons Teshin\u2019s Cave offers in each Spiral, worked out from your gear' + (copied ? ' as of ' + kairosWhen(copied) : '') +
      '. Getting or selling a Warframe or weapon changes later rolls. A Spiral marked seen shows the offers the game showed (kept as Pantheon reads the game\u2019s log); \u2260 marks one unlike what your gear today works out, which a Warframe or weapon got or sold since can explain. Each successful run rolls the Spiral\u2019s offers anew; the Lone Story\u2019s stages are not forecast.'),
    m.lists.unchecked.length ? el('p', { class: 'note' }, 'Not yet checked for your account (' + m.lists.unchecked.join(', ') + '): these follow the wiki and the same draws.') : null,
    sfFilterBar(m, prefs, redraw), fit);
}
