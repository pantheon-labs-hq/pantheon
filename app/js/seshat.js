// Seshat: the ledger. What your goals cost side by side, what they hold in reserve of what you own, and what came in
// and went out between inventory snapshots. Uses main.js helpers (el, api, account, currentAccountMeta, catalogue,
// catalogueById, gameFiles, catalogueBuild, dropIndex, formatLocal), ganesha.js (ganeshaGoals, loadGaneshaGoals,
// ganeshaName, ganeshaNumber) and the engines PantheonSeshat, PantheonGoals, PantheonDrops. Read only: Seshat stores
// nothing of its own.
'use strict';

let seshatHistory = null;      // the account's history records (more of them than Norns shows); null = not asked yet
let seshatHistoryFor = null;   // "<account key>|<importedAt>" the history was read for
let seshatIndexFor = null, seshatIndex = null;
let seshatShowAll = false;     // the earmarks table: every row, or the first 40
let seshatPrices = {};         // trade prices asked this visit: name -> { median, low, high, volume, days, from, fetchedAt } or null
let seshatSpareNow = null;     // (roadmap 59) the spare Prime parts as the Selling tab last worked them out: [{ name, count, free, ducats }]; null = not yet
let seshatPriceRun = null;     // { done, of, stop, note } while prices are being asked, else null
let seshatSellAll = false;     // the selling table: every row, or the first 40
let seshatShops = null;        // (wave F [28]) the wiki's shop table for syndicate wares; null = not read, false = being read or unreadable
let seshatShopTag = '';        // the syndicate whose wares are shown for platinum

const SESHAT_SPANS = [{ id: 'day', name: 'Last 24 hours', ms: 86400000 }, { id: 'week', name: 'Last 7 days', ms: 7 * 86400000 }, { id: 'month', name: 'Last 30 days', ms: 30 * 86400000 }, { id: 'all', name: 'Everything recorded', ms: 0 }];
const SESHAT_STATE = { have: 'You have it', coming: 'In the Foundry', ready: 'Ready to build', short: 'Things missing' };

function seshatRedraw() { if (typeof current !== 'undefined' && current === 'seshat') { const main = document.getElementById('main'); swapMain(main, renderSeshat(), 'seshat'); } }
async function loadSeshatHistory(meta) {
  const stamp = meta.key + '|' + meta.importedAt;
  seshatHistoryFor = stamp;
  seshatHistory = false;
  try { const got = (await api('/api/account/history?key=' + meta.key + '&limit=1000')).history || []; if (seshatHistoryFor === stamp) { seshatHistory = got; readDone('seshatHistory', true); } }
  catch (e) {
    if (seshatHistoryFor !== stamp) return seshatHistory;
    seshatHistory = [];
    readDone('seshatHistory', false, async () => { if (seshatHistoryFor !== stamp) return; await loadSeshatHistory(meta); readShow('seshat'); });
  }
  return seshatHistory;
}
function seshatSigned(n) { const r = Math.round(Number(n) || 0); return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toLocaleString('en-US'); }
function seshatDays(d) { return d < 1 ? 'less than a day' : d < 1.5 ? 'about a day' : 'about ' + (d < 10 ? Math.round(d * 10) / 10 : Math.round(d)) + ' days'; }
// Asks the helper for the trade price of each row not asked yet, one at a time (the helper paces the requests and
// keeps each answer for six hours). Stops on "Stop", on a failure, or when the setting is off.
async function seshatGetPrices(rows) {
  if (seshatPriceRun) return;
  const todo = rows.filter(r => !Object.prototype.hasOwnProperty.call(seshatPrices, r.name));
  const run = seshatPriceRun = { done: 0, of: todo.length, stop: false, note: '' };
  seshatRedraw();
  for (const r of todo) {
    if (run.stop) break;
    try {
      const got = await postJson('/api/market/price', { name: r.name });
      if (got.setting === 'off') { run.note = 'Trade prices are switched off in Settings.'; break; }
      // (perf pass 3) The source did not answer: a price kept from before still comes, said to be an older one, and
      // the rest go on (while the source is left alone each answer comes at once, nothing is asked of it); a row
      // with no kept price stays unasked for the next press.
      if (got.problem) {
        if (got.kept && got.price) { seshatPrices[r.name] = Object.assign({}, got.price, { fetchedAt: Number(got.fetchedAt) || 0, kept: true }); run.kept = (run.kept || 0) + 1; }
        run.note = 'warframe.market did not answer (' + got.problem + '). Try again in ten minutes.';
        run.done++;
        continue;
      }
      seshatPrices[r.name] = got.price ? Object.assign({}, got.price, { fetchedAt: Number(got.fetchedAt) || 0 }) : null;   // (roadmap 59) when it was read, for the assistant
    } catch (e) { run.note = 'The price of ' + r.name + ' could not be asked (' + ((e && e.message) || e) + ').'; break; }
    run.done++;
    if (run.done % 5 === 0) seshatRedraw();
  }
  if (run.kept) run.note += ' ' + run.kept + (run.kept === 1 ? ' price kept from before is' : ' prices kept from before are') + ' shown, marked "older".';
  seshatPriceRun = run.note ? { done: run.done, of: run.of, stop: true, note: run.note, over: true } : null;
  seshatRedraw();
}
function seshatGoalName(goal) { return ganeshaName(goal.item) + (goal.count > 1 ? ' ×' + goal.count : ''); }

// (Wave G [57], plan 27 item 2 "Comparing plans") Farming time for each goal (PantheonFarmTime): the drop sources
// from the drop tables, your missions from the game's log (accountMissions, main.js), your pace of gathering from the
// inventory history (the last 30 days, or as many as are recorded), and the boosters running now (boosters.js).
// Returns Map goal -> PantheonFarmTime.farmGoal's result.
function seshatFarms(plan, costs, history, flows, now) {
  const out = new Map();
  if (typeof PantheonFarmTime === 'undefined') return out;
  const DAYMS = 86400000, days = Math.max(1, Math.min(30, flows && flows.since ? (now - flows.since) / DAYMS : 1));
  const gained = new Map();
  if (flows && flows.records) for (const m of PantheonSeshat.movers(history, now, 30 * DAYMS, 0).gained) { const id = PantheonGoals.plainId(m.id); gained.set(id, (gained.get(id) || 0) + m.amount / days); }
  const ctx = { sources: n => (dropIndex ? PantheonDrops.sourcesFor(dropIndex, n) : []), missions: typeof accountMissions !== 'undefined' && Array.isArray(accountMissions) ? accountMissions : [],
    pace: id => gained.get(PantheonGoals.plainId(id)) || null, boosters: typeof boosterRows === 'function' ? boosterRows() : [] };
  for (const r of costs.rows) {
    const g = plan.goals.find(x => x.goal === r.goal);
    if (!g || !g.missing || !g.missing.length) continue;
    out.set(r.goal, PantheonFarmTime.farmGoal(g.missing.map(m => ({ id: m.id, name: ganeshaName(m.id), count: m.count })), ctx));
  }
  return out;
}
// "about 3 hours of play (up to 7 hours), estimated" for a goal's farming.
function seshatFarmWords(fm) {
  const D = PantheonFarmTime.duration;
  return 'about ' + D(fm.expectedMs) + ' of farming (up to ' + D(fm.pessimisticMs) + ')' + (fm.untimed.length ? ' + ' + fm.untimed.length + ' with no time' : '') + (fm.typical ? ', from typical values' : '');
}
const SESHAT_FROM = { yours: 'your missions', typical: 'typical (estimated)', daily: 'once a day', pace: 'your pace of gathering' };
// The farming section: each goal's time side by side, then, goal by goal, what to farm where.
function seshatFarmSection(costs, farms, noWay) {
  const D = PantheonFarmTime.duration, C = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
  const rows = costs.rows.map((r, i) => ({ r, i, fm: farms.get(r.goal) })).filter(x => x.fm && !noWay(x.i));
  const kids = [el('h2', {}, 'Farming time')];
  if (!rows.length) { kids.push(el('p', { class: 'dim' }, 'Nothing is left to farm for your goals.')); return el('section', { class: 'section', 'data-seshat-farm': '0' }, ...kids); }
  kids.push(el('p', {}, 'How long the farming of each goal takes, as far as Pantheon can tell: the expected time, and the time by which nine players in ten would be done. ',
    el('b', {}, 'These are estimates'), ' from drop chances and mission lengths; where a time rests on typical mission lengths rather than your own, it says so.'));
  const timed = rows.filter(x => x.fm.timed);
  if (C && timed.length > 1) kids.push(el('h3', {}, 'Each goal side by side'), C.bars(timed.map(x => ({ label: (x.i + 1) + '. ' + seshatGoalName(x.r.goal), value: x.fm.expectedMs / 3600000, text: D(x.fm.expectedMs) + ' (up to ' + D(x.fm.pessimisticMs) + ')' + (x.fm.typical ? ', estimated' : '') })), { label: 'Farming time for each goal, in hours' }));
  for (const x of rows) {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'To get'), el('th', {}, 'Where'), el('th', {}, 'Chance'), el('th', {}, 'A try'), el('th', {}, 'Expected'), el('th', {}, 'Up to'), el('th', {}, 'Time from')));
    for (const it of x.fm.items) {
      const b = it.from === 'pace' ? null : it.best;
      t.append(el('tr', {}, el('td', {}, ganeshaNumber(it.count) + ' × ' + it.name),
        el('td', {}, b ? b.where + (b.rotation ? ' (rotation ' + b.rotation + ')' : '') + (b.amount > 1 ? ', ' + b.amount + ' a drop' : '') : it.from === 'pace' ? 'as you gather it now: ' + ganeshaNumber(Math.round(it.pace.perDay)) + ' a day' + (it.pace.boosted.length ? ' (boosted by ' + it.pace.boosted.join(', ') + ' while it runs)' : '') : el('span', { class: 'dim' }, 'no time: ' + it.why)),
        el('td', {}, b ? (Math.round(b.chance * 100) / 100) + '%' : '—'), el('td', { class: 'dim' }, b ? b.note : '—'),
        el('td', {}, it.expectedMs != null ? D(it.expectedMs) : '—'), el('td', {}, it.pessimisticMs != null ? D(it.pessimisticMs) : '—'),
        el('td', { class: it.from === 'typical' ? 'dim' : null }, SESHAT_FROM[it.from] || '—')));
    }
    kids.push(plainDetails('seshat.farm.' + x.i, (x.i + 1) + '. ' + seshatGoalName(x.r.goal) + ': ' + (x.fm.timed ? seshatFarmWords(x.fm) : 'no time known'), el('div', { class: 'table-wrap' }, t)));
  }
  return el('section', { class: 'section', 'data-seshat-farm': String(rows.length) }, ...kids);
}

// (Wave G [58], plan 27 item 4) The selling check: anything you own (a Prime part, an item, a mod, a resource), and
// whether a goal, a saved build or your keep list still needs it, before you sell it in the game.
let seshatCheckWords = '';
function seshatSellCheck() {
  // (2026-12-19, page speed) What the account holds, by name, and the box's list of those names (up to 4,000) are
  // made when the box is first used, not on every draw of the Selling tab (some 3,000 elements and 100 ms).
  let owned = null;
  const ownedNow = () => {
    if (owned) return owned;
    owned = new Map();
    const put = (id, count) => { if (!id) return; const name = ganeshaName(id); if (!name) return; const had = owned.get(name.toLowerCase()); owned.set(name.toLowerCase(), { id, name, count: (had ? had.count : 0) + (Number(count) || 0) }); };
    for (const r of (account.resources || [])) put(r.type, r.count);
    for (const r of (account.blueprints || [])) put(r.type, r.count);
    for (const m of (account.mods || [])) put(m.type, m.copies);
    for (const a of (account.arsenal || [])) put(a.type, 1);
    return owned;
  };
  const list = el('datalist', { id: 'seshat-sell-names' });
  const fillList = () => { if (!list.childNodes.length) list.append(...(() => { const owned = ownedNow(); return [...owned.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, 4000).map(o => el('option', { value: o.name })); })()); };
  const out = el('div', { role: 'status', 'data-sell-check-result': '' });
  const check = () => {
    seshatCheckWords = input.value;
    const hit = ownedNow().get(String(input.value || '').trim().toLowerCase());
    if (!String(input.value || '').trim()) { out.replaceChildren(); return; }
    if (!hit) { out.replaceChildren(el('p', { class: 'dim' }, 'Not something your account holds. Pick a name from the list.')); return; }
    const a = guardSellAdvice(hit.id, hit.name, hit.count);
    out.replaceChildren(el('p', {}, el('b', {}, { keep: 'Keep it. ', careful: 'Think twice. ', fine: 'Fine to sell. ' }[a.verdict]), 'You hold ' + ganeshaNumber(hit.count) + '.'), guardNote({ level: a.verdict === 'fine' ? 'info' : 'warn', text: a.text }));
  };
  const input = el('input', { class: 'field', type: 'search', list: 'seshat-sell-names', placeholder: 'A Prime part, item, mod or resource', 'aria-label': 'What you mean to sell', value: seshatCheckWords });
  input.addEventListener('change', check); input.addEventListener('keydown', e => { if (e.key === 'Enter') check(); });
  input.addEventListener('focus', fillList); input.addEventListener('input', fillList);
  if (seshatCheckWords) setTimeout(check, 0);
  return el('section', { class: 'section', 'data-seshat-sell-check': '' }, el('h2', {}, 'Check before you sell'),
    el('p', { class: 'dim' }, 'Name anything you own and Pantheon says whether one of your goals, saved builds or your keep list still needs it, and for a Prime part whether you have built and mastered what it makes. Pantheon sells nothing: the game does.'),
    el('p', {}, input, ' ', el('button', { class: 'btn btn-secondary', type: 'button', onclick: check }, 'Check'), list), out);
}

function renderSeshat() {
  const S = PantheonSeshat;
  const parts = [el('h1', {}, 'Seshat'), el('p', { class: 'lead' }, 'What your goals cost, what\'s set aside for them, and what you earn and spend.')];
  if (!gameFiles || !gameFiles.ExportRecipes || !catalogue) {
    parts.push(gameDataWaiting());
    return parts;
  }
  if (typeof ganeshaGoals === 'undefined' || ganeshaGoals === null) { loadGaneshaGoals().then(seshatRedraw); parts.push(el('p', { class: 'dim' }, 'Reading your goals…')); return parts; }
  if (seshatIndexFor !== catalogueBuild) { seshatIndex = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []); seshatIndexFor = catalogueBuild; }
  // ("Offer marked, fill later") Which goals have no known recipe or shop is Ganesha's to say (ganesha.js, loaded
  // before this file); it needs Ganesha's recipe index and shop list, read here if no page has yet.
  const ganeshaHelps = typeof ganeshaUnknownGoal === 'function' && typeof ganeshaKnownMissing === 'function';
  if (ganeshaHelps && ganeshaIndexFor !== catalogueBuild) { ganeshaIndex = PantheonGoals.recipeIndex(gameFiles.ExportRecipes.ExportRecipes || []); ganeshaIndexFor = catalogueBuild; }
  if (ganeshaHelps && ganeshaVendors === null) loadGaneshaVendors().then(seshatRedraw);
  // ("Read the wiki lines too") Gear the Market sells built: its credits count in the sums.
  if (ganeshaHelps && typeof ganeshaAcqFile !== 'undefined' && ganeshaAcqFile === null && typeof loadGaneshaAcquisition === 'function') loadGaneshaAcquisition().then(seshatRedraw);
  if (typeof ganeshaWantPrices === 'function') ganeshaWantPrices(seshatRedraw);   // (what a blueprint costs is in the goals' credits)
  const index = seshatIndex, now = Date.now();
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  if (meta && seshatHistoryFor !== meta.key + '|' + meta.importedAt) loadSeshatHistory(meta).then(seshatRedraw);
  if (!account) parts.push(noAccountLine('No account loaded, so Pantheon counts everything as missing.'));

  // The same plan Ganesha shows: goals in order against one stock.
  const active = ganeshaGoals.filter(g => !g.done);
  const gathered = id => { const row = catalogueById && catalogueById.get(id); return !!(row && row.category === 'Resource' && dropIndex && PantheonDrops.sourcesFor(dropIndex, row.name).length); };
  const masteryOf = id => { const row = catalogueById && catalogueById.get(id); return row && row.entry ? Number(row.entry.masteryReq) || 0 : 0; };
  const held = PantheonGoals.stockOf(account, index).counts;
  const plan = PantheonGoals.plan(active, index, account, { gathered, masteryOf, bought: typeof ganeshaBought === 'function' ? ganeshaBought : undefined, comesWith: typeof ganeshaComesWith === 'function' ? ganeshaComesWith : undefined,
    blueprintPrice: typeof ganeshaBlueprintPrice === 'function' ? ganeshaBlueprintPrice : undefined });
  const history = Array.isArray(seshatHistory) ? seshatHistory : [];
  const flows = S.flows(history, now, SESHAT_SPANS);
  const week = flows.spans.find(s => s.id === 'week');
  const pace = id => { const l = week && week.lines.find(x => x.id === id); return l ? l.perDay : null; };

  // Plan 22 (s48): three sub-tabs, and a picture beside every goal and resource.
  const pic = (id, label) => (typeof itemPicture === 'function' ? itemPicture(id, 's', label || '') : null);
  const tabsOf = { costs: [], aside: [], flows: [] };
  // ---------- What your goals cost ----------
  const costs = S.costs(plan);
  // A goal with no known recipe or shop shows no cost (it has none Pantheon knows) and adds nothing to the totals.
  const kn = ganeshaHelps ? ganeshaKnownMissing(plan) : { missing: plan.missing, unknown: 0 }, noWay = i => ganeshaHelps && ganeshaUnknownGoal(plan.goals[i]);
  if (!active.length) {
    tabsOf.costs.push(el('section', { class: 'section' }, el('h2', {}, 'What your goals cost'), el('p', { class: 'dim' }, 'You have no goals yet. Set one and its costs appear here.'),
      el('p', {}, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => show('ganesha') }, 'Open Goals'))));
  } else {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Goal'), el('th', {}, 'Where it stands'), el('th', {}, 'Credits'), el('th', {}, 'Builds'), el('th', {}, 'Build time'), el('th', {}, 'Platinum to rush'), el('th', {}, 'Still to get'), el('th', {}, 'How long')));
    const farms = seshatFarms(plan, costs, history, flows, now);
    // (s57, plan 27 item 2: comparing plans) How long each goal takes, as far as Pantheon can say: its build time, after
    // the days to earn the credits it is short at last week's pace. What is still to be farmed has no time (no run times
    // are known), so a goal that needs farming says so instead of a time.
    const howLong = r => { if (r.state === 'have') return 'done'; if (r.state === 'coming') return 'building now'; const d = S.daysToCover(r.creditsShort || 0, pace('credits')); const earn = r.creditsShort ? (d == null ? null : d * 86400) : 0;
      const fm = farms.get(r.goal);
      if (r.missingKinds && fm && fm.timed) return seshatFarmWords(fm) + (r.seconds ? ', then ' + PantheonGoals.duration(r.seconds) + ' to build' : '');
      if (r.missingKinds) return 'after farming ' + r.missingKinds + (r.missingKinds === 1 ? ' thing' : ' things') + ' (no time known)' + (r.seconds ? ', then ' + PantheonGoals.duration(r.seconds) + ' to build' : '');
      if (earn == null) return 'when the credits are earned' + (r.seconds ? ', then ' + PantheonGoals.duration(r.seconds) : '');
      const s = earn + (Number(r.seconds) || 0); return s ? PantheonGoals.duration(s) + (earn ? ' (' + seshatDays(d) + ' to earn the credits)' : '') : 'now'; };
    costs.rows.forEach((r, i) => t.append(el('tr', {}, el('td', {}, pic(r.goal.item), ' ' + (i + 1) + '. ' + seshatGoalName(r.goal)),
      // (BH3-056) A goal the Market sells built is ready to buy, not to build.
      el('td', {}, noWay(i) ? GANESHA_NO_WAY : (r.state === 'ready' && plan.goals[i] && plan.goals[i].tree && plan.goals[i].tree.market ? 'Ready to buy' : SESHAT_STATE[r.state]) + (r.masteryShort ? ' · Mastery Rank too low' : '')),
      el('td', {}, noWay(i) ? '—' : ganeshaNumber(r.credits) + (r.creditsShort ? ' (' + ganeshaNumber(r.creditsShort) + ' short)' : '')), el('td', {}, noWay(i) ? '—' : String(r.crafts)),
      el('td', {}, r.seconds ? PantheonGoals.duration(r.seconds) : '—'), el('td', {}, r.rushPlat ? ganeshaNumber(r.rushPlat) + ' platinum' : '—'),
      el('td', {}, noWay(i) ? '—' : r.missingKinds ? r.missingKinds + (r.missingKinds === 1 ? ' thing' : ' things') + (r.missingUnits > r.missingKinds ? ' (' + ganeshaNumber(r.missingUnits) + ' in all)' : '') : 'nothing'), el('td', { 'data-seshat-how-long': '' }, noWay(i) ? '—' : howLong(r)))));
    const tot = costs.totals;
    tot.missingKinds = kn.missing.length; tot.missingUnits = kn.missing.reduce((s, m) => s + m.count, 0);
    t.append(el('tr', {}, el('th', {}, costs.rows.length === 1 ? 'Total' : 'All ' + costs.rows.length + ' goals'), el('th', {}, ''), el('th', {}, ganeshaNumber(tot.credits)), el('th', {}, String(tot.crafts)),
      el('th', {}, tot.seconds ? PantheonGoals.duration(tot.seconds) : '—'), el('th', {}, tot.rushPlat ? ganeshaNumber(tot.rushPlat) + ' platinum' : '—'),
      el('th', {}, tot.missingKinds ? tot.missingKinds + (tot.missingKinds === 1 ? ' thing' : ' things') : 'nothing'), el('th', {}, '')));
    const wait = S.daysToCover(tot.creditsShort, pace('credits'));
    // (Redesign, s57) The totals as a hero (a ring of the credits you hold against what the goals need), the rest as
    // figures, each goal's credits as a bar; the table under a box.
    const C = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
    const fig = (name, value, note) => el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, name), el('div', { class: 'figure-value' }, value), note ? el('div', { class: 'figure-note' }, note) : null);
    tabsOf.costs.push(el('section', { class: 'section' }, el('h2', {}, 'What your goals cost'),
      kn.unknown ? el('p', { class: 'dim', 'data-goal-unknown': String(kn.unknown) }, ganeshaUnknownNote(kn.unknown) + ': not counted in these sums.') : null,
      el('div', { class: 'hero' }, el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Credits'),
        el('div', { class: 'ebisu-left' }, C ? C.scoreRing(Math.min(tot.creditsHeld, tot.credits), Math.max(1, tot.credits), { size: 84, text: tot.credits ? Math.min(100, Math.round(tot.creditsHeld / tot.credits * 100)) + '%' : '✓', label: 'of the credits held', colour: tot.creditsShort ? 'var(--wait)' : 'var(--ok)' }) : null,
          el('div', {}, el('div', { class: 'hero-num' }, el('b', {}, ganeshaNumber(tot.credits)), el('span', {}, 'credits needed')),
            el('div', { class: 'hero-sub' }, 'you have ' + ganeshaNumber(tot.creditsHeld) + (tot.creditsShort ? ', ' + ganeshaNumber(tot.creditsShort) + ' short' : ', enough')),
            wait != null ? el('div', { class: 'hero-sub dim' }, 'At last week\'s pace (' + seshatSigned(pace('credits')) + ' a day): ' + seshatDays(wait) + ' to earn the rest.') : null)))),
      el('div', { class: 'figures section' },
        fig('Builds', String(tot.crafts)), fig('Build time', tot.seconds ? PantheonGoals.duration(tot.seconds) : '—', 'the longest goal'),
        fig('Platinum to rush', tot.rushPlat ? ganeshaNumber(tot.rushPlat) : '—'), fig('Still to get', tot.missingKinds ? String(tot.missingKinds) : '✓', tot.missingKinds ? (tot.missingKinds === 1 ? 'thing' : 'things') : 'nothing')),
      C && costs.rows.length > 1 ? el('div', {}, el('h3', {}, 'Credits for each goal'), C.bars(costs.rows.map((r, i) => ({ label: (i + 1) + '. ' + seshatGoalName(r.goal), value: r.credits, text: noWay(i) ? 'no known cost' : ganeshaNumber(r.credits) + (r.creditsShort ? ' (' + ganeshaNumber(r.creditsShort) + ' short)' : '') + (r.seconds ? ' · ' + PantheonGoals.duration(r.seconds) : '') })), { label: 'Credits for each goal' })) : null,
      plainDetails('seshat.costTable', 'As a table, goal by goal', el('div', { class: 'table-wrap' }, t)),
      el('p', { class: 'dim' }, 'What\'s still to get, and where from, is in Ganesha.')));
    tabsOf.costs.push(seshatFarmSection(costs, farms, noWay));
  }

  // ---------- Held for your goals ----------
  const marks = S.earmarks(plan, held);
  const goalsOf = by => by.map(b => seshatGoalName(b.goal) + (by.length > 1 || b.count > 1 ? ' (' + ganeshaNumber(b.count) + ')' : '')).join(', ');
  const markParts = [el('h2', {}, 'Set aside for your goals')];
  if (!active.length) markParts.push(el('p', { class: 'dim' }, 'Nothing is set aside: you have no goals.'));
  else {
    // (Redesign, s57) Credits as one bar of set aside, free and still needed; what you own as bars of set aside and free.
    const C2 = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
    if (C2) markParts.push(el('h3', {}, 'Credits'), C2.stackedBar([{ label: 'Set aside', value: marks.credits.reserved }, { label: 'Free', value: marks.credits.free }].concat(marks.credits.short ? [{ label: 'Still needed', value: marks.credits.short }] : []), { label: 'Credits' }));
    if (!C2) markParts.push(el('p', {}, 'Credits: ' + ganeshaNumber(marks.credits.reserved) + ' set aside · ' + ganeshaNumber(marks.credits.free) + ' free'
      + (marks.credits.short ? ' · your goals need ' + ganeshaNumber(marks.credits.short) + ' more' : '')));
    if (C2 && marks.rows.length) markParts.push(el('h3', {}, 'What you own'), C2.stackedBars(marks.rows.slice(0, 15).map(r => ({ label: ganeshaName(r.id), parts: [{ label: 'Set aside', value: r.reserved }, { label: 'Free', value: r.free }] })), { label: 'What you own, set aside and free' }),
      marks.rows.length > 15 ? el('p', { class: 'dim' }, 'The ' + marks.rows.length + ' things your goals use are all in the table below.') : null);
    markParts.push(el('p', { class: 'dim' }, 'Free means safe to spend or sell: no goal needs it.'));
    if (!marks.rows.length) markParts.push(el('p', { class: 'dim' }, 'Your goals don\'t need anything you own yet.'));
    else {
      const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'What you own'), el('th', {}, 'You have'), el('th', {}, 'Set aside'), el('th', {}, 'Free'), el('th', {}, 'For')));
      const shown = seshatShowAll ? marks.rows : marks.rows.slice(0, 40);
      for (const r of shown) t.append(el('tr', {}, el('td', {}, itemPageName(r.id, ganeshaName(r.id), 's')), el('td', {}, ganeshaNumber(r.held)), el('td', {}, ganeshaNumber(r.reserved)),
        el('td', {}, r.free ? ganeshaNumber(r.free) : 'none'), el('td', { class: 'dim' }, goalsOf(r.by))));
      markParts.push(plainDetails('seshat.asideTable', 'As a table, with the goals each is for', el('div', { class: 'table-wrap' }, t),
        marks.rows.length > 40 ? el('p', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { seshatShowAll = !seshatShowAll; seshatRedraw(); } }, seshatShowAll ? 'Show the first 40' : 'Show all ' + marks.rows.length)) : null));
    }
  }
  tabsOf.aside.push(el('section', { class: 'section' }, ...markParts));

  // ---------- Income and spending ----------
  const flowParts = [el('h2', {}, 'Income and spending')];
  if (!meta) flowParts.push(el('p', { class: 'dim' }, 'No account is loaded.'));
  else if (seshatHistory === null || seshatHistory === false) flowParts.push(el('p', { class: 'dim' }, 'Reading your history…'));
  else if (readFailed('seshatHistory')) flowParts.push(el('p', { class: 'dim', role: 'status' }, 'Your history ' + READ_FAILED_WORDS));
  else if (!flows.records) flowParts.push(el('p', { class: 'dim' }, 'Nothing to show yet. Earnings show after you\'ve played twice with AlecaFrame running.'));
  else {
    const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'When'), el('th', {}, ''), el('th', {}, 'Earned'), el('th', {}, 'Spent'), el('th', {}, 'Net'), el('th', {}, 'A day')));
    for (const span of flows.spans) {
      if (!span.records) { t.append(el('tr', {}, el('td', {}, span.name), el('td', { class: 'dim', colspan: '5' }, 'no change recorded'))); continue; }
      span.lines.forEach((l, i) => t.append(el('tr', {}, el('td', {}, i === 0 ? span.name : ''), el('td', {}, l.name), el('td', {}, l.gained ? ganeshaNumber(l.gained) : '—'), el('td', {}, l.spent ? ganeshaNumber(l.spent) : '—'),
        el('td', {}, l.net ? seshatSigned(l.net) : '0'), el('td', { class: 'dim' }, l.perDay == null ? 'too short to say' : seshatSigned(l.perDay)))));
    }
    // (Redesign, s57) The last 7 days as a card per currency (net a day large, earned against spent as a bar); every
    // span in the table under a box; what moved most as bars.
    const C3 = typeof PantheonCharts !== 'undefined' ? PantheonCharts : null;
    if (week && week.records && C3) flowParts.push(el('h3', {}, 'The last 7 days'), el('div', { class: 'cov-cards' }, ...week.lines.map(l => el('section', { class: 'figure cov-card' + (l.net < 0 ? ' cov-gap' : '') },
      el('div', { class: 'figure-name' }, l.name),
      el('div', { class: 'hero-num' }, el('b', {}, l.perDay == null ? seshatSigned(l.net) : seshatSigned(l.perDay)), el('span', {}, l.perDay == null ? 'in all' : 'a day')),
      C3.stackedBar([{ label: 'Earned', value: l.gained || 0 }, { label: 'Spent', value: l.spent || 0 }], { label: l.name + ', earned and spent' })))));
    flowParts.push(plainDetails('seshat.flowTable', 'Every span as a table', el('div', { class: 'table-wrap' }, t)));
    flowParts.push(el('p', { class: 'dim' }, 'Estimate: you earned and spent at least this much. Recorded since ' + formatLocal(flows.since) + '.'));
    const moved = S.movers(history, now, 7 * 86400000, 12);
    const nameOf = m => ganeshaName(m.id) + (m.kind === 'Recipes' && !/blueprint/i.test(ganeshaName(m.id)) ? ' (blueprint)' : '');
    const list = rows => C3 ? C3.bars(rows.map(m => ({ label: nameOf(m), value: m.amount, text: ganeshaNumber(m.amount) })), { label: 'What moved' })
      : el('ul', { class: 'plain' }, ...rows.map(m => el('li', {}, pic(m.id), ' ', nameOf(m) + ': ' + ganeshaNumber(m.amount))));
    if (moved.gained.length || moved.spent.length) {
      flowParts.push(el('h3', {}, 'What moved most in the last 7 days'));
      flowParts.push(el('div', { class: 'cards' },
        el('section', { class: 'card' }, el('h2', {}, 'Gained'), moved.gained.length ? list(moved.gained) : el('p', { class: 'dim' }, 'Nothing.')),
        el('section', { class: 'card' }, el('h2', {}, 'Used up or sold'), moved.spent.length ? list(moved.spent) : el('p', { class: 'dim' }, 'Nothing.'))));
    }
  }
  tabsOf.flows.push(el('section', { class: 'section' }, ...flowParts));
  // (s59) What was bought from vendors, as the game's log recorded it (EE.log reading on): the shop and the table's
  // price, checked with the panel read on the screen (2026-12-25); the log has no count (one is assumed unless the panel or the
  // inventory says more) and no price of its own. The kept sessions reach back about 50 starts.
  const bought = typeof accountPlay !== 'undefined' && accountPlay && Array.isArray(accountPlay.purchases) ? pricedPurchases(accountPlay.purchases) : null;
  const boughtParts = [el('h2', {}, 'Bought from vendors')];
  if (!bought) boughtParts.push(el('p', { class: 'dim' }, "Turn on reading the game's log (Settings) and Pantheon lists what you buy from vendors as you buy it."));
  else if (!bought.rows.length) boughtParts.push(el('p', { class: 'dim' }, 'Nothing bought from a vendor in the game sessions Pantheon has kept.'));
  else {
    const when = ms => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    // (2026-12-25) The spending, and under it what bears it out; or why it is not matched to one.
    const boughtPrice = r => {
      const p = PantheonPurchases.priceText(r), why = PantheonPurchases.matchText(r), open = r.match.state === 'unmatched';
      const note = [open ? '' : why, r.extra && !p ? r.extra : ''].filter(Boolean).join('. ');
      return [p ? p + (r.fromLog ? " (the game's price)" : '') : open ? el('span', { 'data-bought-open': r.match.why }, why) : 'not known', note ? el('div', { class: 'dim', 'data-bought-by': r.match.by.join(' ') }, note) : ''];
    };
    // Said first, and the rows shown alone at a press: a sum that leaves something out is not the whole of it.
    if (!bought.unmatched) seshatBoughtOpen = false;
    if (bought.unmatched) boughtParts.push(el('p', { 'data-bought-unmatched': String(bought.unmatched) }, el('strong', {}, bought.unmatched + (bought.unmatched === 1 ? ' purchase has' : ' purchases have') + ' no known spending'), ' and ' + (bought.unmatched === 1 ? 'is' : 'are') + ' left out of the sum. If you remember what you paid, press Set price. ',
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', 'aria-pressed': String(seshatBoughtOpen), onclick: () => { seshatBoughtOpen = !seshatBoughtOpen; seshatRedraw(); } }, seshatBoughtOpen ? 'Show all purchases' : 'Show only ' + (bought.unmatched === 1 ? 'this one' : 'these'))));
    const boughtShown = seshatBoughtOpen ? bought.rows.filter(r => r.match.state === 'unmatched') : bought.rows;
    const boughtFix = r => (r.outcome !== 'done' ? '' : el('button', { class: 'btn btn-small ' + (r.match.state === 'unmatched' ? 'btn-secondary' : 'btn-quiet'), type: 'button', onclick: () => seshatSetPrice(r, when(r.at)) }, r.match.state === 'unmatched' ? 'Set price' : 'Correct'));
    boughtParts.push(el('div', { class: 'table-wrap' }, el('table', { class: 'data', 'data-seshat-bought': String(bought.rows.length) }, el('tr', {}, el('th', {}, 'When'), el('th', {}, 'What'), el('th', {}, 'Where'), el('th', {}, 'Price'), el('th', {}, '')),
      ...boughtShown.map(r => el('tr', {}, el('td', {}, when(r.at)), el('td', {}, r.item ? pic(PantheonPurchases.typeOf(r.item)) : '', ' ', (r.count > 1 ? r.count + ' x ' : '') + r.name + (r.gift ? ' (a gift)' : '') + (r.outcome === 'done' ? '' : ' (not seen to finish)')),
        el('td', {}, r.gift ? 'Market' : r.shopName || '?'), el('td', {}, ...boughtPrice(r),
          purchaseInventory(r) ? el('div', { class: 'dim', 'data-bought-inventory': r.inventory.check || 'seen' }, purchaseInventory(r)) : ''), el('td', {}, boughtFix(r)))))));
    if (bought.totals.length) boughtParts.push(el('p', {}, (bought.unmatched ? 'In all, without the ' + bought.unmatched + ' left out: ' : 'In all: ') + bought.totals.map(t => PantheonPurchases.priceText(t)).join(', ') + '.'));
    boughtParts.push(el('p', { class: 'dim' }, "From the game's log: what was bought, when, and at which shop. A pack's count is its card reveals. The log does not say what a shop window's ware cost, so the price comes from the game's own vendor lists, or the wiki's shop table for what they lack (a plain purchase question gives the game's price itself). A listed price is counted only when the price on the shop's panel (Read vendor prices from the screen, in Heimdall) or what your inventory lost bears it out. Otherwise the purchase is left out of the sum until you set its price. When AlecaFrame saved your inventory shortly before and after a purchase, the line under its price says what your inventory shows was spent."));
  }
  tabsOf.flows.push(el('section', { class: 'section', 'data-seshat-purchases': '' }, ...boughtParts));
  // (2026-12-12, owner: "what did it contain and who was it with?") Trades with players, as the game's log wrote
  // them: who with, what each side gave, and the platinum in and out (finished trades only in the totals).
  if (bought) {
    // (2026-12-12) each traded item matched to its game id from the catalogue (PantheonTrades), as AlecaFrame does: its picture shows beside it
    const tradeRows = PantheonTrades.withTypes((Array.isArray(accountPlay.trades) ? accountPlay.trades : []).filter(t => t && t.outcome !== 'open'), typeof catalogue !== 'undefined' ? catalogue : []).sort((a, b) => (b.doneAt || b.at) - (a.doneAt || a.at));
    const tradeParts = [el('h2', {}, 'Traded with players')];
    if (!tradeRows.length) tradeParts.push(el('p', { class: 'dim' }, 'No trades with players in the game sessions Pantheon has kept.'));
    else {
      const when = ms => new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      const side = (arr, plat, credits) => {
        const bits = [];
        for (const i of arr || []) bits.push(el('span', { class: 'trade-item', 'data-type': i.type || '' }, i.type ? pic(i.type) : '', ' ', (i.count > 1 ? i.count + ' x ' : '') + i.name + (i.rank != null ? ' (rank ' + i.rank + ')' : '')));
        if (plat) bits.push(Number(plat).toLocaleString() + ' Platinum');
        if (credits) bits.push(Number(credits).toLocaleString() + ' Credits');
        return bits.length ? bits.flatMap((b, k) => (k ? [', ', b] : [b])) : ['nothing'];
      };
      tradeParts.push(el('div', { class: 'table-wrap' }, el('table', { class: 'data', 'data-seshat-trades': String(tradeRows.length) }, el('tr', {}, el('th', {}, 'When'), el('th', {}, 'With'), el('th', {}, 'You gave'), el('th', {}, 'You got')),
        ...tradeRows.map(t => el('tr', {}, el('td', {}, when(t.doneAt || t.at) + (t.outcome === 'done' ? '' : ' (' + t.outcome + ')')), el('td', {}, t.with || '?'),
          el('td', {}, ...side(t.gave, t.platinumGave, t.creditsGave)), el('td', {}, ...side(t.got, t.platinumGot, t.creditsGot)))))));
      const done = tradeRows.filter(t => t.outcome === 'done');
      const sum = k => done.reduce((n, t) => n + (Number(t[k]) || 0), 0);
      const pin = sum('platinumGot'), pout = sum('platinumGave');
      tradeParts.push(el('p', {}, done.length + (done.length === 1 ? ' trade' : ' trades') + ' went through: ' + pin.toLocaleString() + ' Platinum in, ' + pout.toLocaleString() + ' out' + (pin - pout ? ' (' + (pin > pout ? '+' : '') + (pin - pout).toLocaleString() + ')' : '') + '.'));
    }
    tradeParts.push(el('p', { class: 'dim' }, "From the game's log: the trade question names who it is with and what each side gives, and the game says whether it went through. Names stay on this PC."));
    tabsOf.flows.push(el('section', { class: 'section', 'data-seshat-trades-section': '' }, ...tradeParts));
  }

  // ---------- What you could sell (s52) ----------
  const reservedOf = new Map(marks.rows.map(r => [r.id, r.reserved]));
  const tradeName = id => { const recipe = index.byId.get(id); const made = recipe ? ganeshaName(recipe.resultType) : ''; return /\bPrime\b/.test(made) ? made : ganeshaName(id); };
  const keepNames = typeof userSettings !== 'undefined' && userSettings ? userSettings.keep : [];
  const spare = account ? S.tradeParts(account, tradeName, reservedOf, keepNames) : [];
  // (wave F [28]) Ducats: the game data's primeSellingPrice for the part, or for what its blueprint makes.
  const ducatOf = id => { const e = catalogueById && catalogueById.get(id); const r = index.byId.get(id); const m = r && catalogueById && catalogueById.get(r.resultType);
    return Number((e && e.entry && e.entry.primeSellingPrice) || (m && m.entry && m.entry.primeSellingPrice)) || 0; };
  const ducats = S.withDucats(spare, ducatOf), ducatByName = new Map(ducats.rows.map(r => [r.name, r.ducats]));
  if (account) seshatSpareNow = spare.map(r => ({ name: r.name, count: r.count, free: r.free, ducats: ducatByName.get(r.name) || 0 }));   // (roadmap 59) for the assistant's get_prices
  // (2026-12-19, page speed) The Selling tab is built when it is shown, not on every draw of whichever tab is open:
  // its table of spare parts (hundreds of rows on a large account) and the selling check took some 150 ms of each draw.
  let sellMade = null;
  const sellTab = () => {
    const worth = S.tradeWorth(spare, seshatPrices);
    const sellParts = [el('h2', {}, 'What you could sell')];
    const pricesOff = typeof userSettings !== 'undefined' && userSettings && userSettings.marketPrices === 'off';
    if (!account) sellParts.push(el('p', { class: 'dim' }, 'No account is loaded.'));
    else if (!spare.length) sellParts.push(el('p', { class: 'dim' }, 'You have no spare Prime parts: every one you own is set aside for a goal or on your keep list.'));
    else {
      const run = seshatPriceRun, running = run && !run.over;
      sellParts.push(el('p', {}, spare.length + (spare.length === 1 ? ' kind' : ' kinds') + ' of Prime part that no goal needs and your keep list does not name.'
        + (worth.priced ? ' The ' + worth.priced + ' with a price are worth about ' + ganeshaNumber(worth.total) + ' platinum together.' : '')
        // (s58, plan 39 B) each trade can carry up to six items; the inventory says how many trades are left today
        + (ducats.total ? ' At Baro Ki\'Teer\'s Void Trader kiosks in a relay they come to ' + ganeshaNumber(ducats.total) + ' Ducats.' : '')
        + (account.summary && account.summary.tradesLeft != null ? ' Trades left today: ' + ganeshaNumber(account.summary.tradesLeft) + ' (as of the last inventory read; the game refills them at 00:00 UTC).' : '')));
      sellParts.push(el('div', { class: 'row-actions' },
        running ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { run.stop = true; } }, 'Stop')
          : el('button', { class: 'btn btn-main', type: 'button', 'data-sell-prices': '1', disabled: pricesOff || !worth.unasked ? '' : null, onclick: () => seshatGetPrices(spare) }, worth.unasked === spare.length || !worth.unasked ? 'Get prices' : 'Get the other ' + worth.unasked + (worth.unasked === 1 ? ' price' : ' prices')),
        el('span', { class: 'dim', role: 'status' }, running ? 'Asking warframe.market: ' + run.done + ' of ' + run.of + '…' : (run && run.note) || (pricesOff ? 'Trade prices are switched off in Settings.' : !worth.unasked ? 'Every price is in.' : ''))));
      const t = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Prime part'), el('th', {}, 'Spare'), el('th', {}, 'Each'), el('th', {}, 'Together'), el('th', {}, 'Ducats each'), el('th', {}, 'Traded in the last week'), el('th', {}, 'Before you sell')));
      // (Wave G [58]) The selling check on each row: what the part builds, whether you hold it built and mastered.
      const sellNote = r => { if (typeof guardSellAdvice !== 'function') return ''; const a = guardSellAdvice(r.id, r.name, r.count); return el('span', { class: a.verdict === 'fine' ? 'dim' : null, 'data-sell-check': a.verdict, title: a.text }, (a.verdict === 'fine' ? '' : '⚠ ') + (a.verdict === 'fine' && /^No goal, saved build/.test(a.lines[0]) ? 'Nothing of yours needs it' : a.lines[0])); };
      const shown = seshatSellAll ? worth.rows : worth.rows.slice(0, 40);
      for (const r of shown) { const p = seshatPrices[r.name]; t.append(el('tr', {}, el('td', {}, itemPageName(r.id, r.name, 's')), el('td', {}, ganeshaNumber(r.free) + (r.count > r.free ? ' of ' + ganeshaNumber(r.count) : '')),
        el('td', {}, r.each != null ? (Math.round(r.each * 10) / 10).toLocaleString('en-US') + ' platinum' + (p && p.kept ? ' (older: read ' + new Date(p.fetchedAt).toLocaleString() + ')' : '') : r.asked ? 'no trades found' : '—'), el('td', {}, r.each != null ? ganeshaNumber(r.worth) + ' platinum' : '—'),
        el('td', {}, ducatByName.get(r.name) ? ganeshaNumber(ducatByName.get(r.name)) : '—'),
        el('td', { class: 'dim', title: p && p.from === 'daily' ? 'Yesterday\'s average on warframe.market, from the daily list WFCD publishes' : null },
          p ? (p.from === 'daily' ? ganeshaNumber(p.volume) + ' sold yesterday (daily average)' : ganeshaNumber(p.volume) + ' sold, ' + ganeshaNumber(p.low) + ' to ' + ganeshaNumber(p.high) + ' platinum') : ''), el('td', {}, sellNote(r)))); }
      // (Redesign, s57) What the spare parts are worth: the total large, the most valuable as bars; the table under a box.
      const priced = worth.rows.filter(r => r.each != null).sort((a, b) => b.worth - a.worth);
      if (priced.length && typeof PantheonCharts !== 'undefined') sellParts.push(
        el('div', { class: 'figures' },
          el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Worth together'), el('div', { class: 'figure-value' }, ganeshaNumber(worth.total)), el('div', { class: 'figure-note' }, 'platinum, ' + worth.priced + ' priced')),
          el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, 'Spare kinds'), el('div', { class: 'figure-value' }, String(spare.length)), el('div', { class: 'figure-note' }, worth.unasked ? worth.unasked + ' not priced yet' : 'every one priced'))),
        el('h3', {}, 'Worth the most'), PantheonCharts.bars(priced.slice(0, 15).map(r => ({ label: r.name + (r.free > 1 ? ' ×' + r.free : ''), value: r.worth, text: ganeshaNumber(r.worth) + ' platinum (' + (Math.round(r.each * 10) / 10).toLocaleString('en-US') + ' each)' })), { label: 'Spare Prime parts by worth' }));
      // (Before any price is in, the list itself is the content: it stays open.)
      const sellTable = [el('div', { class: 'table-wrap' }, t),
        worth.rows.length > 40 ? el('p', {}, el('button', { class: 'btn btn-quiet', type: 'button', onclick: () => { seshatSellAll = !seshatSellAll; seshatRedraw(); } }, seshatSellAll ? 'Show the first 40' : 'Show all ' + worth.rows.length)) : null];
      if (priced.length && typeof PantheonCharts !== 'undefined') sellParts.push(plainDetails('seshat.sellTable', 'Every spare part as a table', ...sellTable));
      else sellParts.push(...sellTable);
      sellParts.push(el('p', { class: 'dim' }, 'Prices are what players paid each other on warframe.market over the last week, the middle price of each day weighted by how many sold. Pressing "Get prices" asks that site about each part by name, one at a time; nothing about you is sent. A price is kept for six hours.'));
    }
    tabsOf.sell = [el('section', { class: 'section' }, ...sellParts)];
    if (account && typeof guardSellAdvice === 'function') tabsOf.sell.push(seshatSellCheck());
    // (s57, plan 27 item 6) Endo from Ayatan treasures: what Maroo gives for the sculptures and loose stars you hold
    // (the wiki's formula; no price asked anywhere).
    const ayaList = ((account && account.ayatans) || []).concat(((account && account.resources) || []).filter(r => /Ayatan (Amber|Cyan) Star/i.test(r.name)));
    const aya = S.ayatanWorth(ayaList);
    const endoParts = [el('h2', {}, 'Endo from Ayatan treasures')];
    if (!account) endoParts.push(el('p', { class: 'dim' }, 'Load your account in Inventory to see what your Ayatan sculptures and stars are worth in Endo.'));
    else if (!account.ayatans) endoParts.push(el('p', { class: 'dim' }, 'The account copy was read before Pantheon kept Ayatan sculptures. Read AlecaFrame again (Inventory) to see them.'));
    else if (!aya.rows.length) endoParts.push(el('p', { class: 'dim' }, 'You hold no Ayatan sculptures or stars.'));
    else {
      const endo = (lo, hi) => ganeshaNumber(lo) + (hi > lo ? ' to ' + ganeshaNumber(hi) : '') + ' Endo';
      endoParts.push(el('p', { role: 'status', 'data-seshat-ayatan': String(aya.high) }, el('b', {}, endo(aya.low, aya.high)), ' if you sell them all to Maroo in Maroo\'s Bazaar.'),
        el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Treasure'), el('th', {}, 'You have'), el('th', {}, 'Stars in it'), el('th', {}, 'Endo')),
          ...aya.rows.map(r => el('tr', {}, el('td', {}, r.name), el('td', {}, String(r.count)), el('td', {}, r.kind === 'star' ? '—' : r.filled + ' of ' + r.sockets), el('td', {}, endo(r.low, r.high)))))),
        el('p', { class: 'dim' }, 'Endo = (base + 50 for each Cyan Star + 100 for each Amber Star) x (1 + the sculpture\'s multiplier x stars in it / its sockets), from the WARFRAME Wiki (Ayatan Treasures). A loose Cyan Star sells for 50 and an Amber Star for 100; set in a sculpture they are worth more. The account says how many sockets are filled but not with which colour, so a part-filled sculpture shows a range.'
          + (aya.unknown.length ? ' Not known to Pantheon: ' + aya.unknown.join(', ') + '.' : '')));
    }
    tabsOf.sell.push(el('section', { class: 'section', 'data-seshat-endo': '' }, ...endoParts));
    // (wave F [28]) The other income ways: spare arcanes and syndicate wares for platinum, spare mods for Endo.
    if (account) tabsOf.sell.push(...seshatOtherIncome(S, account, keepNames));
    return tabsOf.sell;
  };
  const list3 = [
    { id: 'costs', label: 'Costs', count: active.length || null, draw: () => tabsOf.costs, bare: !active.length },
    { id: 'aside', label: 'Set aside', draw: () => tabsOf.aside, bare: !active.length },
    { id: 'flows', label: 'Income and spending', draw: () => tabsOf.flows, bare: !active.length && !flows.records && !!spare.length },
    // (bug hunt 6) built once for this draw of Seshat: clicking back to it built it again (some 150 ms a click)
    { id: 'sell', label: 'Selling', count: spare.length || null, draw: () => sellMade || (sellMade = sellTab()) }];
  if (typeof subTabs === 'function') parts.push(subTabs('seshat', list3));
  else for (const t of list3) parts.push(...t.draw());

  parts.push(plainDetails('seshat.how', 'How we worked it out',
    el('p', { class: 'dim' }, 'What Seshat counts: the game\'s recipes, what your account holds, your goals in Ganesha\'s order, and the history of your inventory checks.'),
    el('p', { class: 'dim' }, 'Build time is the longest goal, because the Foundry builds goals side by side; inside a goal, a part has to finish before what it goes into. Platinum to rush is what skipping every build\'s wait costs.'),
    el('p', { class: 'dim' }, 'Set aside: goals are served in Ganesha\'s order. The first takes what it needs from what you own, the next takes from what is left, so nothing is set aside twice. "Free" is what no goal has claimed. The things your goals use most fully come first.'),
    el('p', { class: 'dim' }, 'Earnings: ' + (flows.records ? flows.records + (flows.records === 1 ? ' record' : ' records') : 'records') + ' of your inventory, one each time AlecaFrame\'s inventory file changes. Each record is the difference between two inventory checks, so what you earned and spent between the same two checks only shows as its difference: real earnings and spending are at least this much. "A day" is the net over the days the records cover, playing or not. "At last week\'s pace" divides the credits still needed by last week\'s net a day.'),
    el('p', { class: 'dim' }, 'Selling: Prime parts and Prime blueprints you own, less what your goals have set aside, less anything your keep list in Settings names (a name there also keeps its parts). Only Prime parts are listed; mods, arcanes and whole sets are not priced yet.'),
    el('p', { class: 'dim' }, 'Farming time: for each thing a goal still needs, the drop source that is quickest on average. A try lasts as long as your own successful runs of that node, else of that mission type (from the game\'s log, when mission tracking is on); without them, typical values, marked "typical". Expected is the average number of tries; "up to" is enough tries for nine players in ten. Things are farmed one after another, solo. Boosters do not change mission rewards or relics; a Resource Booster or Resource Drop Chance Booster running now shortens only what is timed from your own pace of gathering, for as long as it runs. Things that drop only from enemies, or are bought with standing, have no time.'),
    el('p', { class: 'dim' }, 'Not counted yet: what is safe to dissolve (the Mods screen in Muninn lists the mods your builds use).')));
  return parts;
}

// (wave F [28]) The other income ways on the Selling tab. Prices come from warframe.market only when the player presses a
// button (its terms, section 11, read 2026-12-18: at most 3 requests a second; the helper keeps 400 ms between them).
// Endo and credits come from the wiki's tables (PantheonSeshat.DISSOLVE_ENDO / SELL_CREDITS); no site is asked for them.
function seshatOtherIncome(S, account, keepNames) {
  const out = [];
  const pricesOff = typeof userSettings !== 'undefined' && userSettings && userSettings.marketPrices === 'off';
  const run = seshatPriceRun, running = run && !run.over;
  const priceButton = (rows, what) => {
    const left = rows.filter(r => !Object.prototype.hasOwnProperty.call(seshatPrices, r.name)).length;
    return el('div', { class: 'row-actions' },
      running ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { run.stop = true; } }, 'Stop')
        : el('button', { class: 'btn btn-secondary', type: 'button', disabled: pricesOff || !left ? '' : null, onclick: () => seshatGetPrices(rows) }, left === rows.length ? 'Get prices of ' + what : left ? 'Get the other ' + left : 'Every price is in'),
      el('span', { class: 'dim', role: 'status' }, running ? 'Asking warframe.market: ' + run.done + ' of ' + run.of + '…' : pricesOff ? 'Trade prices are switched off in Settings.' : ''));
  };
  const plat = n => (Math.round(n * 10) / 10).toLocaleString('en-US') + ' platinum';
  // Arcanes no build uses.
  const arc = S.spareArcanes(account.mods, keepNames), arcW = S.tradeWorth(arc, seshatPrices);
  const arcTable = rows => {
    const body = el('tbody'), more = el('div', { class: 'row-actions' });
    growList(body, rows, r => el('tr', {}, el('td', {}, r.name), el('td', {}, ganeshaNumber(r.free) + (r.ranked ? ' (' + r.ranked + ' ranked up)' : '')),
      el('td', {}, r.each != null ? plat(r.each) : r.asked ? 'no trades found' : '—'), el('td', {}, r.each != null ? ganeshaNumber(r.worth) + ' platinum' : '—')),
      { first: 20, step: 20, keep: 'seshat-arcanes', moreIn: more });
    return el('div', {}, el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('thead', {}, el('tr', {}, el('th', {}, 'Arcane'), el('th', {}, 'Spare'), el('th', {}, 'Each'), el('th', {}, 'Together'))), body)), more);
  };
  const a = [el('h2', {}, 'Spare arcanes')];
  if (!arc.length) a.push(el('p', { class: 'dim' }, 'Every arcane you hold is fitted, or none is held.'));
  else {
    a.push(el('p', { 'data-seshat-arcanes': String(arc.length) }, arc.length + (arc.length === 1 ? ' kind' : ' kinds') + ' of arcane that no build uses and your keep list does not name.' + (arcW.priced ? ' The ' + arcW.priced + ' with a price are worth about ' + ganeshaNumber(arcW.total) + ' platinum together.' : '')),
      priceButton(arc, 'arcanes'),
      // (2026-12-19, polish pass 2) 20 rows, then the shared "Show more" (growList, dom.js), which keeps how many were
      // open when the page is drawn again; before, every kind at once (60 on a large account).
      arcTable(arcW.rows),
      el('p', { class: 'dim' }, 'Each copy is priced as an unranked arcane: a ranked-up one is several copies fused, and traders price each rank apart.'));
  }
  out.push(el('section', { class: 'section', 'data-seshat-arcane-section': '' }, ...a));
  // Syndicate wares: standing into platinum.
  const w = [el('h2', {}, 'Standing into platinum')];
  if (seshatShops === null) { seshatShops = false; fetch('/data/wiki/shops.json').then(r => r.ok ? r.json() : null).then(t => { seshatShops = (t && t.shops) || {}; seshatRedraw(); }).catch(() => { seshatShops = {}; seshatRedraw(); }); }
  const shops = seshatShops || {};
  const tags = Object.keys(shops).filter(t => S.standingWares(shops[t]).length);
  if (!tags.length) w.push(el('p', { class: 'dim' }, seshatShops === false ? 'Reading the shop table…' : 'No syndicate sells wares that can be traded.'));
  else {
    if (!seshatShopTag || tags.indexOf(seshatShopTag) < 0) seshatShopTag = (account.syndicates || []).find(t => tags.indexOf(t) >= 0) || tags[0];
    const rows = S.standingWares(shops[seshatShopTag]), sw = S.standingWorth(rows, seshatPrices);
    w.push(el('p', {}, 'What a syndicate\'s tradeable wares sell for to other players, for each 1,000 standing they cost you. Standing spent this way is standing not spent on the syndicate\'s other offerings.'),
      el('div', { class: 'row-actions' }, el('label', {}, 'Syndicate ', el('select', { onchange: e => { seshatShopTag = e.target.value; seshatRedraw(); } },
        ...tags.map(t => el('option', { value: t, selected: t === seshatShopTag ? '' : null }, (shops[t] && shops[t].name) || t))))),
      priceButton(rows, 'these wares'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'data', 'data-seshat-wares': String(rows.length) }, el('tr', {}, el('th', {}, 'Ware'), el('th', {}, 'Rank'), el('th', {}, 'Standing'), el('th', {}, 'Sells for'), el('th', {}, 'Platinum per 1,000 standing')),
        ...sw.map(r => el('tr', {}, el('td', {}, r.ware), el('td', {}, r.rank != null ? String(r.rank) : '—'), el('td', {}, ganeshaNumber(r.cost)),
          el('td', {}, r.each != null ? plat(r.each) : r.asked ? 'no trades found' : '—'), el('td', {}, r.perThousand != null ? String(r.perThousand) : '—'))))),
      el('p', { class: 'dim' }, 'Wares and their standing cost are the WARFRAME Wiki\'s shop table that ships with Pantheon; a ware is listed when the table marks it tradeable. Prices are warframe.market\'s, as above.'));
  }
  out.push(el('section', { class: 'section', 'data-seshat-standing-section': '' }, ...w));
  // Spare mods for Endo (and credits).
  const rarityOf = t => { const e = catalogueById && catalogueById.get(t); return e && e.entry ? e.entry.rarity : null; };
  const sm = S.spareMods(account.mods, rarityOf, keepNames);
  const m = [el('h2', {}, 'Endo from spare mods')];
  if (!sm.rows.length) m.push(el('p', { class: 'dim' }, 'You hold no spare copies of a mod: one copy of each is kept, and fitted copies are never counted.'));
  else {
    m.push(el('p', { role: 'status', 'data-seshat-mod-endo': String(sm.endo) }, el('b', {}, ganeshaNumber(sm.endo) + ' Endo'), ' if you dissolve every spare copy, or ' + ganeshaNumber(sm.credits) + ' credits if you sell them instead.'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Mod'), el('th', {}, 'Rarity'), el('th', {}, 'Spare'), el('th', {}, 'Endo'), el('th', {}, 'Credits')),
        ...sm.rows.slice(0, 60).map(r => el('tr', {}, el('td', {}, r.name), el('td', {}, r.rarity.charAt(0) + r.rarity.slice(1).toLowerCase()),
          el('td', {}, ganeshaNumber(r.spare) + (Object.keys(r.ranks).some(k => Number(k) > 0) ? ' (ranks ' + Object.keys(r.ranks).sort((x, y) => y - x).join(', ') + ')' : '')),
          el('td', {}, ganeshaNumber(r.endo)), el('td', {}, ganeshaNumber(r.credits)))))),
      el('p', { class: 'dim' }, 'A spare copy is one no build uses, past the one copy kept (the best rank) and not on your keep list. Dissolving gives 75% of the Endo put into the mod and selling 75% of the credits, by the WARFRAME Wiki\'s tables (Mod, read 2026-12-18). Rivens are left out: their Endo depends on their rerolls.'
        + (sm.rows.length > 60 ? ' The 60 worth the most are shown.' : '') + (sm.unknown.length ? ' No rarity known for: ' + sm.unknown.slice(0, 8).join(', ') + (sm.unknown.length > 8 ? '…' : '') + '.' : '')));
  }
  out.push(el('section', { class: 'section', 'data-seshat-mods-section': '' }, ...m));
  return out;
}

// (2026-12-25) What a purchase cost, set or corrected by the player: how many, and the whole price in each currency. A
// dialog of its own, so that a redraw of the page takes nothing typed away. Kept by the helper (/api/vendors/correct).
let seshatBoughtOpen = false;   // only the purchases left out of the sum are shown
function seshatSetPrice(r, when) {
  const P = PantheonPurchases, m = r.match, guess = r.parts || (m.ways && m.ways[0] ? m.ways[0].parts : []), count0 = r.parts ? r.count : m.ways && m.ways[0] ? m.ways[0].count : r.count;
  const dlg = el('dialog', { class: 'slot-overlay', 'aria-label': 'What you paid' }), close = () => { if (dlg.open) dlg.close(); dlg.remove(); };
  const many = el('input', { class: 'field', type: 'number', min: '1', max: '9999', step: '1', value: String(count0) }), lines = el('div', {}), status = el('p', { class: 'dim', role: 'status' }, '');
  const shown = c => (P.currencyName(c) === 'credits' ? 'Credits' : String(c).replace(/ \(guessed\)$/, ''));   // (a name guessed from an id, before the game data is in)
  const known = [...new Set((purchasePanels || []).flatMap(v => (v.costs || []).map(c => c.currency)).concat(guess.map(x => x.currency), ['credits', 'Platinum', 'standing']).filter(Boolean).map(shown))].sort();
  const names = el('datalist', { id: 'bought-currencies' }, ...known.map(c => el('option', { value: c })));
  const line = x => lines.append(el('div', { class: 'row-actions' }, el('input', { class: 'field', type: 'number', min: '1', step: '1', 'aria-label': 'Amount', placeholder: 'Amount', value: x ? String(x.cost) : '' }),
    el('input', { class: 'field', type: 'text', list: 'bought-currencies', maxlength: '60', 'aria-label': 'Currency', placeholder: 'Currency', value: x ? shown(x.currency) : '' })));
  if (guess.length && guess.every(x => typeof x.cost === 'number')) guess.forEach(line); else line(null);
  const send = async data => {
    try { const a = await postJson('/api/vendors/correct', Object.assign({ at: r.at, item: r.item || r.name }, data)); purchaseFixes = a.corrections || []; close(); seshatRedraw(); }
    catch (e) { status.textContent = 'That could not be saved. Try again in a moment.'; }
  };
  const save = () => {
    const costs = [...lines.children].map(d => ({ amount: Number(d.children[0].value), currency: d.children[1].value.trim() })).filter(c => c.amount || c.currency), n = Number(many.value);
    if (!Number.isInteger(n) || n < 1 || n > 9999) { status.textContent = 'How many: a whole number, 1 or more.'; return; }
    if (!costs.length || costs.some(c => !Number.isInteger(c.amount) || c.amount < 1 || !c.currency)) { status.textContent = 'Each price needs a whole number and its currency.'; return; }
    send({ count: n, costs });
  };
  dlg.append(el('div', { class: 'share-box' }, el('h2', {}, r.name), el('p', {}, 'Bought ' + when + '. What did you pay in all?'),
    el('label', { class: 'share-name' }, el('span', {}, 'How many'), many), names, lines,
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-quiet btn-small', type: 'button', onclick: () => { if (lines.children.length < 6) line(null); } }, 'Add a currency')), status,
    el('div', { class: 'row-actions' }, el('button', { class: 'btn btn-main', type: 'button', onclick: save }, 'Save'), m.by.includes('you') ? el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => send({ clear: true }) }, 'Take back my correction') : '',
      el('button', { class: 'btn btn-secondary', type: 'button', onclick: close }, 'Cancel'))));
  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  document.body.append(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
}
