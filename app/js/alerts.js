// Your alerts, on Kairos's Alerts tab (2026-12-25): the player picks the Arbitrations, Steel Path rotations and vendor
// items to hear about; nothing is picked at first, and nothing picked means no alert. The picks are kept by the helper
// (/api/alerts, helper/Pantheon.Alerts.psm1), which works out what comes up and tells it: a Windows notification and
// Pantheon's bell, never while a mission is played, and the phone when ticked. The rules are PantheonAlertPicks
// (app/js/engine/alert-picks.js). Uses main.js (el, api, postJson, catalogue, gameFiles), Ebisu's shop table (ebisuShops),
// Kairos (kairosNode, kairosWhen, kairosIn, kairosState) and world-tabs.js (worldTabsMission).
'use strict';

let alertsState = null;      // /api/alerts; null = not asked yet, false = could not be read
let alertsNote = '';
let alertsTyped = '', alertsPlaceTyped = '';
let alertsAskedAt = 0;       // when the bell last asked
let alertsSaving = null;     // one save after another, so that a quick second tick is not lost
let alertsUnsaved = 0;       // saves on their way
let alertsMended = false;    // the items made ready anew in this visit (alertsMend)

async function alertsLoad() {
  const mine = alertsState && alertsUnsaved ? alertsState.picks : null;   // a change still on its way is not undone
  // One failed look keeps what is known.
  try { const a = await api('/api/alerts'); alertsState = a && a.picks ? (mine ? Object.assign({}, a, { picks: mine }) : a) : false; } catch (e) { alertsState = alertsState || false; }
  return alertsState;
}
function alertsPicks() { return PantheonAlertPicks.clean(alertsState ? alertsState.picks : null); }
// Keeps the picks, shows them at once, and asks again a little later for what comes up with them.
function alertsSave(picks, redraw, note) {
  if (!alertsState) return Promise.resolve();
  const before = alertsState.picks;
  alertsState.picks = PantheonAlertPicks.clean(picks);
  alertsNote = note || '';
  const send = alertsState.picks;
  alertsUnsaved++;
  alertsSaving = (alertsSaving || Promise.resolve()).then(async () => {
    try {
      const a = await postJson('/api/alerts', { picks: send });
      // A later change is on its way: only what comes up is taken from this answer, not its picks.
      if (alertsState && a && a.picks) alertsState = Object.assign({}, a, { picks: alertsState.picks === send ? a.picks : alertsState.picks });
      setTimeout(async () => { if (await alertsLoad()) redraw(); }, 4000);
    } catch (e) {
      if (alertsState && alertsState.picks === send) alertsState.picks = before;
      alertsNote = plainProblem('Couldn\'t save your alerts.', e);
    }
    alertsUnsaved--;
    redraw();
  });
  redraw();
  return alertsSaving;
}
function alertsSources() { return { table: typeof ebisuShops !== 'undefined' && ebisuShops ? ebisuShops : null, catalogue: typeof catalogue !== 'undefined' && catalogue ? catalogue : [] }; }
// The kept items made ready again from this version's shop table and game data, once a visit: a shop's loop or an item's
// id may have changed since it was picked.
function alertsMend(redraw) {
  const src = alertsSources(), p = alertsPicks();
  if (alertsMended || !src.table || !src.catalogue.length) return;
  alertsMended = true;
  const items = p.items.map(i => PantheonAlertPicks.itemPick(i.name, src) || i);
  if (JSON.stringify(items) !== JSON.stringify(p.items)) alertsSave(Object.assign({}, p, { items }), redraw);
}
// An item picked or left again, by name (also from Ebisu's shops).
function alertsHasItem(name) { const k = PantheonAlertPicks.squash(name); return !!alertsState && alertsPicks().items.some(i => PantheonAlertPicks.squash(i.name) === k); }
function alertsToggleItem(name, redraw) {
  const p = alertsPicks(), k = PantheonAlertPicks.squash(name), rest = p.items.filter(i => PantheonAlertPicks.squash(i.name) !== k);
  if (rest.length < p.items.length) return alertsSave(Object.assign({}, p, { items: rest }), redraw, name + ' is out of your alerts.');
  const item = PantheonAlertPicks.itemPick(name, alertsSources());
  if (!item) { alertsNote = 'No rotating shop Pantheon knows sells ' + name + ', so there is nothing to watch for.'; redraw(); return Promise.resolve(); }
  if (rest.length >= 60) { alertsNote = 'You can watch for up to 60 items. Remove one first.'; redraw(); return Promise.resolve(); }
  return alertsSave(Object.assign({}, p, { items: rest.concat([item]) }), redraw, 'You will hear when ' + item.name + ' is sold.');
}

// The bell: what the helper told in this run. Asked once a minute while something is picked, from the desktop's loop.
async function alertsBell(notify) {
  const now = Date.now();
  if (now - alertsAskedAt < 60000) return;
  if (alertsAskedAt && (!alertsState || !PantheonAlertPicks.needs(alertsState.picks).any)) return;
  alertsAskedAt = now;
  if (!await alertsLoad()) return;
  for (const r of (alertsState.recent || []).slice().reverse()) notify('alert-' + r.key, r.text, () => { if (typeof kairosOpenTab === 'function') kairosOpenTab('alerts'); });
}

function alertsTicks(names, chosen, change, labelOf) {
  return el('div', { class: 'alert-ticks' }, ...names.map(n => {
    const cb = el('input', { type: 'checkbox' });
    cb.checked = chosen.indexOf(n) >= 0;
    cb.addEventListener('change', () => change(cb.checked ? chosen.concat([n]) : chosen.filter(x => x !== n)));
    return el('label', { class: 'sec-toggle' }, cb, ' ' + (labelOf ? labelOf(n) : n));
  }));
}
// The missions Arbitrations and incursions can be: the ones that are played on the star chart.
const ALERT_ARB_MISSIONS = ['Defection', 'Defense', 'Disruption', 'Excavation', 'Infested Salvage', 'Interception', 'Survival', 'Void Cascade', 'Void Flood', 'Void Armageddon'];
const ALERT_INC_MISSIONS = ['Assault', 'Capture', 'Defection', 'Defense', 'Disruption', 'Excavation', 'Exterminate', 'Hijack', 'Hive', 'Infested Salvage', 'Interception', 'Mobile Defense', 'Pursuit', 'Rescue', 'Rush', 'Sabotage', 'Spy', 'Survival'];

function alertsPart(id, title, count, ...body) {
  return plainDetails('kairos.alerts.' + id, title + (count ? ' (' + count + ' picked)' : ''), ...body);
}

function alertsSection(redraw) {
  const box = el('section', { class: 'section' }, el('h2', {}, 'Your alerts'));
  if (alertsState === null) { alertsState = undefined; alertsLoad().then(redraw); }
  if (alertsState === undefined) { box.append(el('p', { class: 'dim' }, 'Reading your alerts…')); return box; }
  if (!alertsState) {
    box.append(el('p', { class: 'dim' }, 'Your alerts could not be read just now. '), el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { alertsState = null; redraw(); } }, 'Try again'));
    return box;
  }
  if (typeof ebisuShops !== 'undefined' && !ebisuShops && typeof ebisuWantShops === 'function') { const p = ebisuWantShops(); if (p) p.then(redraw); }
  alertsMend(redraw);
  const P = PantheonAlertPicks, p = alertsPicks(), src = alertsSources(), now = Date.now(), any = P.needs(p).any;
  const save = (change, note) => alertsSave(Object.assign({}, p, change), redraw, note);
  const saveArb = change => save({ arb: Object.assign({}, p.arb, change) });

  box.append(el('p', {}, any || p.lines.length ? 'Pantheon tells you when something you picked below comes up, once each, and nothing else.' : 'Pick what you want to hear about. Until you do, Pantheon stays quiet.'));

  // What comes up with these picks.
  const next = (alertsState.next || []).slice(0, 8);
  if (any) {
    box.append(el('h3', {}, 'Coming up for you'), next.length
      ? el('ul', { class: 'alert-next' }, ...next.map(e => el('li', {}, el('b', {}, e.text), ' ', el('span', { class: 'dim' }, e.from > now ? kairosIn(e.from, now) + ' (' + kairosWhen(e.from) + ')' : 'on now' + (e.to ? ', ends ' + kairosIn(e.to, now) : '')),
        // (the owner, 2026-12-25) Passed on to friends as a post, which the player still sends (feed-cards.js).
        typeof feedCanTell === 'function' && feedCanTell() ? el('span', {}, ' ', el('button', { class: 'btn btn-quiet btn-small', type: 'button', 'aria-label': 'Tell friends: ' + e.text, onclick: () => feedTell(e) }, 'Tell friends')) : null)))
      : el('p', { class: 'dim' }, alertsState.working || !alertsState.listAt ? 'Working out what comes up…' : 'Nothing you picked is on now or in the next day.'));
    if (alertsState.waiting) box.append(el('p', { class: 'dim' }, alertsState.waiting + PantheonFormat.word(alertsState.waiting, ' alert waits', ' alerts wait') + ' until you are out of your mission.'));
    if (alertsState.problem) box.append(el('p', { class: 'dim' }, 'Last problem: ' + alertsState.problem + '.'));
  }

  box.append(el('h3', {}, 'What to tell you'));
  // Arbitrations.
  const W = PantheonWorldTabs, places = Object.values(W.ARBITRATION_TIERS).join(' ').split(' ').concat(p.arb.nodes.filter(n => W.arbitrationTier(n) === 'F'));
  const placeName = code => (typeof kairosNode === 'function' && kairosNode(code)) || code;
  const placeLabel = code => { const m = typeof worldTabsMission === 'function' ? worldTabsMission(code) : ''; return placeName(code) + (m ? ', ' + m : '') + ', tier ' + W.arbitrationTier(code); };
  const listId = 'alertPlaces', place = el('input', { class: 'field', type: 'text', list: listId, placeholder: 'Always this place', 'aria-label': 'Add a place for Arbitrations', value: alertsPlaceTyped });
  const addPlace = () => {
    const typed = place.value.trim().toLowerCase(), code = typed && (places.find(c => placeLabel(c).toLowerCase() === typed) || places.find(c => placeName(c).toLowerCase().startsWith(typed)));
    if (!code) { alertsNote = 'No rated Arbitration place has that name. Choose one from the list.'; place.blur(); redraw(); return; }
    alertsPlaceTyped = ''; place.blur();
    saveArb({ nodes: p.arb.nodes.concat(p.arb.nodes.indexOf(code) < 0 ? [code] : []) });
  };
  place.addEventListener('input', () => { alertsPlaceTyped = place.value; });
  place.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addPlace(); } });
  const lead = el('select', { class: 'field field-small', 'aria-label': 'How early to tell you about an Arbitration' }, ...P.LEADS.map(m => el('option', { value: String(m) }, m ? m + ' minutes before' : 'when it starts')));
  lead.value = String(p.lead);
  lead.addEventListener('change', () => { lead.blur(); save({ lead: Number(lead.value) }); });
  box.append(alertsPart('arb', 'Arbitrations', p.arb.tiers.length + p.arb.nodes.length,
    el('p', {}, 'How good the place is, S best:'), alertsTicks(P.TIERS, p.arb.tiers, tiers => saveArb({ tiers }), t => t === 'F' ? 'F (all the rest)' : t),
    el('p', {}, 'Only these missions (none ticked: any):'), alertsTicks(ALERT_ARB_MISSIONS, p.arb.missions, missions => saveArb({ missions })),
    p.arb.missions.length && !p.arb.tiers.length ? el('p', { class: 'dim' }, 'Tick a tier too: the missions narrow the tiers down.') : null,
    el('p', {}, place, el('datalist', { id: listId }, ...places.filter(c => placeName(c) !== c).map(c => el('option', { value: placeLabel(c) }))), ' ', el('button', { class: 'btn', type: 'button', onclick: addPlace }, 'Add')),
    p.arb.nodes.length ? el('ul', { class: 'alert-picked' }, ...p.arb.nodes.map(c => el('li', {}, placeLabel(c), ' ', el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Remove ' + placeName(c), onclick: () => saveArb({ nodes: p.arb.nodes.filter(n => n !== c) }) }, 'Remove')))) : null,
    el('p', {}, el('label', {}, 'Tell me ', lead))));

  // The Steel Path: Teshin's week, the Circuit's adapters, today's incursions.
  const teshin = [];
  for (const shop of Object.values((src.table && src.table.shops) || {})) for (const w of shop.wares || []) if (w && w.rotation === 'steelpath') teshin.push(w);
  teshin.sort((a, b) => a.rotIndex - b.rotIndex);
  const week = PantheonShops.steelIndex(now), offerNames = teshin.map(w => String(w.name));
  const offersPicked = offerNames.filter(alertsHasItem);
  const inWeeks = name => { const w = teshin.find(x => String(x.name) === name), n = (Number(w.rotIndex) - week + 8) % 8; return name + (n === 0 ? ' (this week)' : n === 1 ? ' (next week)' : ' (in ' + n + ' weeks)'); };
  const adapters = [].concat(...PantheonCircuit.HARD).sort((a, b) => a.localeCompare(b));
  box.append(alertsPart('steel', 'Steel Path rotations', offersPicked.length + p.circuit.length + p.incursions.length,
    el('p', {}, 'Teshin’s weekly offer:'), teshin.length ? alertsTicks(offerNames, offersPicked, names => { const changed = offerNames.find(n => (names.indexOf(n) >= 0) !== (offersPicked.indexOf(n) >= 0)); if (changed) alertsToggleItem(changed, redraw); }, inWeeks) : el('p', { class: 'dim' }, 'The shop table is being read.'),
    el('p', {}, 'Incursions, when one of the day’s six is:'), alertsTicks(ALERT_INC_MISSIONS, p.incursions, incursions => save({ incursions })),
    plainDetails('kairos.alerts.circuit', 'Incarnon adapters in the Steel Path Circuit' + (p.circuit.length ? ' (' + p.circuit.length + ' picked)' : ''), alertsTicks(adapters, p.circuit, circuit => save({ circuit })))));

  // Vendor items.
  const found = el('div', { class: 'alert-found', role: 'group', 'aria-label': 'Items found' });
  const type = el('input', { class: 'field', type: 'search', placeholder: 'Search an item', 'aria-label': 'Search an item to watch for', value: alertsTyped });
  const drawFound = () => {
    const hits = P.search(type.value, src, 10);
    found.replaceChildren(...(type.value.trim().length < 2 ? [] : hits.length ? hits.map(h => {
      const on = alertsHasItem(h.name);
      return el('button', { class: 'btn btn-quiet', type: 'button', 'aria-pressed': String(on), onclick: () => { alertsTyped = ''; type.value = ''; alertsToggleItem(h.name, redraw); } }, (on ? '✓ ' : '+ ') + h.name + (h.shops.length ? ' · ' + h.shops.join(', ') : ''));
    }) : [el('p', { class: 'dim' }, 'No item with that name.')]));
  };
  type.addEventListener('input', () => { alertsTyped = type.value; drawFound(); });
  drawFound();
  const others = p.items.filter(i => offerNames.indexOf(i.name) < 0);
  box.append(alertsPart('items', 'Vendor items', others.length,
    el('p', { class: 'dim' }, 'Watched at Baro Ki’Teer, Varzia (Prime Resurgence), Darvo’s daily deal, Acrithis, the shops with a fixed loop, and event shops while their event runs.'),
    el('p', {}, type), found,
    others.length ? el('ul', { class: 'alert-picked' }, ...others.map(i => el('li', {}, i.name, ' ', el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Remove ' + i.name, onclick: () => alertsToggleItem(i.name, redraw) }, 'Remove')))) : null));

  // Radio lines, told as they come (2026-12-28).
  const radio = alertsState.radio || { topics: [], speakers: [] }, linesOf = kind => p.lines.filter(l => l.startsWith(kind)).map(l => l.slice(kind.length));
  const saveLines = (kind, list) => save({ lines: p.lines.filter(l => !l.startsWith(kind)).concat(list.map(x => kind + x)) });
  const topicText = id => (radio.topics.find(t => t.id === id) || { text: id }).text;
  if (radio.topics.length || radio.speakers.length) box.append(alertsPart('lines', 'Radio lines in a mission', p.lines.length,
    el('p', {}, 'What is said:'), alertsTicks(radio.topics.map(t => t.id), linesOf('topic:'), list => saveLines('topic:', list), topicText),
    plainDetails('kairos.alerts.speakers', 'Everything one person says' + (linesOf('who:').length ? ' (' + linesOf('who:').length + ' picked)' : ''), alertsTicks(radio.speakers, linesOf('who:'), list => saveLines('who:', list))),
    el('p', { class: 'dim' }, 'These are told over the game, during the mission, and the same one at most every 15 seconds. The game\u2019s log can be up to about 10 seconds late, so an alert may come after the voice. They need EE.log reading, and \u201cAlerts over the game\u201d on Heimdall.')));

  // Where it is told.
  const phoneOn = !!(typeof kairosState !== 'undefined' && kairosState && kairosState.phone && kairosState.phone.on && kairosState.phone.topic);
  const tick = (on, label, change) => { const cb = el('input', { type: 'checkbox' }); cb.checked = on; cb.addEventListener('change', () => change(cb.checked)); return el('p', {}, el('label', { class: 'sec-toggle' }, cb, ' ' + label)); };
  box.append(el('h3', {}, 'Where'),
    tick(p.pc, 'On this PC: a Windows notification and Pantheon’s bell', pc => save({ pc })),
    tick(p.phone, 'On my phone' + (phoneOn ? '' : ' (switch on Phone alerts below first)'), phone => save({ phone })),
    el('p', { class: 'dim' }, 'On this PC an alert, other than a radio line, waits until your mission is over, and is dropped if the thing has ended by then. Pantheon knows you are in a mission from the game’s log; with EE.log reading off, it waits until Warframe is closed. The phone is told at once.'),
    ...pageNodes(plainStatus(alertsNote)),   // (nothing to say is no line: append() would write the word "null")
    el('p', { class: 'dim' }, 'Arbitrations and incursions: schedule from browse.wf, tiers from the Arbitration Goons (arbi.guide).'));
  return box;
}
