// Kairos: timing. Uses the page's shared helpers and data from main.js (el, api, postJson, catalogue, catalogueById,
// gameFiles, account, dropIndex, current), Ganesha's goals (app/js/ganesha.js) and the engines PantheonKairos and
// PantheonGoals. The world comes from the helper's checked view of the world state (/api/world); the checklist's
// ticks, own tasks and hidden tasks are kept by the helper (/api/kairos).
'use strict';

let kairosWorld = null;        // { world, fetchedAt } from /api/world; null = not asked yet, false = could not be read
let kairosWorldAsked = 0;      // when /api/world was last asked (ms)
let kairosState = null;        // the checklist's stored part; null = not asked yet
let kairosMessage = '';
let kairosShowHidden = false;
let kairosNewName = '', kairosNewPeriod = 'day';
let kairosNodes = null, kairosNodesFor = null;   // node code -> "Name (Planet)" from the game data
let kairosTimer = null;
let kairosTopic = null;         // what is typed in the phone topic box; null = show the saved one
let kairosPhoneNote = '';

async function loadKairosWorld() {
  kairosWorldAsked = Date.now();
  let asking = false;
  try { const a = await shared('/api/world', () => api('/api/world'), { keepMs: 5000 }); kairosWorld = a && a.world ? a : false; asking = !!(a && !a.world && a.asking); } catch (e) { kairosWorld = false; }
  // (2026-12-27) Nothing kept yet and the game's server slow to answer: the helper asks on by itself, and so does the page.
  if (asking) setTimeout(() => { if (kairosWorld === false) loadKairosWorld().then(() => { if (kairosWorld) show(current); }); }, 6000);
  // (s57) The relics Varzia sells now no longer read vaulted in the drop lists.
  if (typeof dropIndex !== 'undefined' && dropIndex) PantheonDrops.markOnSale(dropIndex, kairosVarziaRelics(), { until: kairosVarziaUntil() });
}
// The relics in Varzia's stock now, by name ("Lith S20 Relic"), from the world view; [] when it is not read.
function kairosVarziaRelics() {
  const v = kairosWorld && kairosWorld.world && kairosWorld.world.vault, out = [];
  for (const w of (v && Array.isArray(v.wares) ? v.wares : [])) {
    const id = PantheonCodex.idOf(w && w.item);
    if (!/\/Projections\//.test(id)) continue;
    const row = typeof catalogueById !== 'undefined' && catalogueById ? catalogueById.get(id) : null;
    if (row && row.name) out.push(row.name);
  }
  return out;
}
// When Varzia's Prime Resurgence rotation ends (ms), or null.
function kairosVarziaUntil() { const v = kairosWorld && kairosWorld.world && kairosWorld.world.vault; return v && Number(v.to) > 0 ? Number(v.to) : null; }
async function loadKairosState() {
  const had = kairosStateUnread;
  try { kairosState = (await api('/api/kairos')).state || {}; kairosStateUnread = 0; if (had) kairosMessage = ''; }
  catch (e) { kairosState = {}; kairosStateUnread = Date.now(); kairosMessage = plainProblem('Couldn\'t read your checklist.', e); }
}
// (2026-12-27) When the last reading failed (0: it is read). Until it works the page shows empty lists and phone alerts as
// off; that must not be saved: a tick at "rotating shops" then switched the phone alerts off and forgot their topic.
let kairosStateUnread = 0;
// The phone alerts as kept, read again first when they aren't known; null when that fails (said in the section).
async function kairosPhoneKept() {
  if (kairosStateUnread) await loadKairosState();
  if (kairosStateUnread) { kairosPhoneNote = 'Pantheon couldn\'t read your phone alerts just now, so nothing was changed. Try again in a moment.'; return null; }
  return (kairosState && kairosState.phone) || { on: false, topic: '' };
}
// (bug hunt 4, BH4-20) Kairos open in a desktop window that is not the one in front: drawn there (minimised, when it
// comes forward), so its times and lists do not go stale behind another window.
function kairosBehind() {
  return typeof deskActive === 'function' && deskActive() && typeof desk !== 'undefined' && !!desk.wins.kairos && !!desk.wins.kairos.body.childNodes.length;
}
function kairosRedraw() {
  if (typeof current === 'undefined' || current !== 'kairos') { if (kairosBehind() && typeof deskRedrawPages === 'function') deskRedrawPages(['kairos']); return; }
  const main = document.getElementById('main');
  // (bug hunt 4) Not while something is being typed or chosen: a text box, or a list open on the game screens (the
  // Helminth feed's sort, the Archon Shards Warframe).
  const a = document.activeElement;
  if (main.contains(a) && main.dataset.view === 'kairos' && ((a.tagName === 'INPUT' && a.type !== 'checkbox') || a.tagName === 'SELECT' || a.tagName === 'TEXTAREA')) return;
  swapMain(main, renderKairos(), 'kairos');
}
// (2026-12-18, the owner: "Under the Muninn page, Nightwave, Dark Refractory, Archimedea, and Helminth need to be put
// in a more appropriate place. These are worldstate related.") The four game screens moved here from Muninn's tabs,
// each on a tab of its own; the world state list on the taskbar opens them too (deskWorldScreens, app/js/desktop.js).
// Their redraw is Kairos's own, which draws only while Kairos is the page in front.
const KAIROS_SCREENS = [
  { id: 'nightwave', label: 'Nightwave' }, { id: 'refractory', label: 'Dark Refractory' },
  { id: 'archimedea', label: 'Archimedea' }, { id: 'helminth', label: 'Helminth' }];
// Kairos open on one of those tabs (or any of its tabs), from anywhere.
function kairosOpenTab(id) {
  if (typeof PantheonBlocks !== 'undefined' && PantheonBlocks.rememberTab) PantheonBlocks.rememberTab('kairos', id);
  const main = typeof document !== 'undefined' ? document.getElementById('main') : null;
  if (main && main.dataset.view === 'kairos' && current === 'kairos') main.dataset.view = '';   // drawn afresh on that tab
  show('kairos');
}
// The Helminth tab: the game's Helminth screen (its HELMINTH and ARCHON SHARDS tabs, app/js/game-helminth.js), then
// Pantheon's own panels: what was fed and the infusions (helminthPanel, app/js/main.js) and the weekly invigorations
// predicted and checked (app/js/invigorations.js). The panels need the account.
function kairosHelminthTab() {
  const out = [];
  if (typeof helminthScreen === 'function') out.push(el('section', { class: 'section' }, helminthScreen(kairosRedraw)));
  const s = typeof account !== 'undefined' && account ? account.summary : null;
  if (s && typeof helminthPanel === 'function') out.push(helminthPanel(s.helminth));
  if (s && typeof invigorationPanel === 'function') out.push(invigorationPanel(s.helminth));
  return out;
}
function kairosNewId() { let s = 'own'; for (let i = 0; i < 12; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]; return s; }
// (2026-12-19, polish pass 2) The hour without a leading zero ("Sat, Dec 19, 1:00 PM", not "01:00 PM"), as every other
// time on the pages.
function kairosWhen(ms) { return PantheonFormat.when(ms, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); }
function kairosIn(ms, now) { const s = PantheonKairos.span(ms - now); return s ? 'in ' + s : 'now'; }
// (s57) A reward the catalogue does not name gets PantheonNamer's guess (marked as one) before its code in words.
function kairosItemName(id) {
  if (!PantheonWatch.rowOf(catalogueById, id) && typeof guessedName === 'function') { const g = guessedName(PantheonWatch.plainId(id)); if (g) return g; }
  return PantheonWatch.itemName(catalogueById, id);
}
function kairosNode(code) {
  if (!code) return '';
  if (!kairosNodes || kairosNodesFor !== gameFiles) {
    kairosNodes = new Map(); kairosNodesFor = gameFiles;
    for (const r of (gameFiles && gameFiles.ExportRegions && gameFiles.ExportRegions.ExportRegions) || []) kairosNodes.set(r.uniqueName, r.name + (r.systemName ? ' (' + r.systemName + ')' : ''));
  }
  return kairosNodes.get(code) || PantheonLabels.placed(code);   // (2026-12-27) a Void Storm's node read "Crew Battle Node 502"
}
// The things the goals still need, and the goals' own things: what Kairos looks for in the world (PantheonWatch.wanted,
// the same rules the helper uses for phone alerts while the page is closed).
function kairosWanted() {
  if (typeof PantheonGoals === 'undefined' || !gameFiles || !gameFiles.ExportRecipes || !catalogue || typeof ganeshaGoals === 'undefined' || !ganeshaGoals) return [];
  // (BH3-063) Planned as Ganesha plans: gear the Market sells built is bought, gear that comes with other gear is not looked for.
  return PantheonWatch.wanted(ganeshaGoals, { recipes: gameFiles.ExportRecipes.ExportRecipes || [], byId: catalogueById, account, dropIndex: typeof dropIndex !== 'undefined' ? dropIndex : null,
    bought: typeof ganeshaBought === 'function' ? ganeshaBought : undefined, comesWith: typeof ganeshaComesWith === 'function' ? ganeshaComesWith : undefined });
}
function kairosRelicRewards(id) { return PantheonWatch.relicRewards(catalogueById, id); }

// ---------- In progress: invasions, alerts, events and operations, construction (bars) ----------
function kairosBar(share, label, ticks) {
  const pct = Math.round(share * 1000) / 10;
  return el('div', { class: 'progress', role: 'progressbar', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) },
    el('i', { style: 'width:' + pct + '%' }), ...(ticks || []).map(t => el('span', { class: 'tick' + (t.reached ? ' reached' : ''), style: 'left:' + Math.round(t.share * 1000) / 10 + '%', 'aria-label': t.title })));
}
function kairosRewardList(list) {
  if (!list || !list.length) return el('span', { class: 'dim' }, 'no reward listed');
  // (Plan 22, s48: each reward with its picture.)
  const pic = id => (typeof itemPicture === 'function' && id ? itemPicture(PantheonCodex.idOf(id), 's', '') : null);
  return el('span', { class: 'reward-list' }, ...list.map((r, i) => el('span', { class: 'reward-item' + (r.wanted ? ' wanted' : '') }, pic(r.item), (r.count > 1 ? r.count.toLocaleString(PantheonFormat.locale()) + ' ' : '') + kairosItemName(r.item) + (r.wanted ? ' (a goal needs it)' : ''))));
}
// A faction by its emblem and name (plan 22), or its name alone where the emblem helper is not loaded.
function kairosFactionMark(code) { const n = kairosFaction(code); return typeof factionBadge === 'function' ? factionBadge(n, 's') : n; }
function kairosFaction(code) { return code ? PantheonKairos.factionName(code) : '?'; }
function kairosProgressSection(world, now) {
  const wantedIds = new Set(kairosWanted().map(w => PantheonCodex.idOf(w.id)));
  const p = PantheonKairos.progress(world, now, { isWanted: id => wantedIds.has(PantheonCodex.idOf(id)) });
  // Your own part in each invasion, from the missions Lachesis recorded (R146 4a).
  const ledger = typeof PantheonAudit !== 'undefined' && typeof accountMissions !== 'undefined' && accountMissions && accountMissions.length ? PantheonAudit.invasionLedger(accountMissions) : null;
  const mine = id => ledger && id ? ledger.invasions.find(i => i.id === id) : null;
  const pctText = s => Math.round(s * 100) + '%';
  const cards = [];
  for (const v of p.invasions) {
    const place = kairosNode(v.node) || v.node || 'An invasion';
    const me = mine(v.id);
    const card = el('div', { class: 'prog-card' }, el('h3', {}, 'Invasion: ' + place));
    if (v.infested) {
      card.append(el('div', { class: 'sides' }, el('span', {}, kairosFaction(v.defender) + ' against the Infested'), el('span', {}, v.defenderShare == null ? '' : pctText(v.defenderShare) + ' cleared')),
        v.defenderShare == null ? '' : kairosBar(v.defenderShare, place + ': outbreak cleared'),
        el('p', {}, kairosFaction(v.defender) + ': ', kairosRewardList(v.defenderRewards)));
    } else {
      const a = v.attackerShare, d = v.defenderShare;
      card.append(el('div', { class: 'sides' }, el('span', {}, kairosFactionMark(v.attacker), (a == null ? '' : ' ' + pctText(a))), el('span', {}, (d == null ? '' : pctText(d) + ' '), kairosFactionMark(v.defender))),
        a == null ? '' : el('div', { class: 'tug', role: 'img', 'aria-label': place + ': ' + kairosFaction(v.attacker) + ' ' + pctText(a) + ', ' + kairosFaction(v.defender) + ' ' + pctText(d) },
          el('i', { class: 'att', style: 'width:' + Math.round(a * 1000) / 10 + '%' }), el('i', { class: 'def', style: 'width:' + Math.round(d * 1000) / 10 + '%' })),
        el('ul', {}, el('li', {}, kairosFaction(v.attacker) + ': ', kairosRewardList(v.attackerRewards)), el('li', {}, kairosFaction(v.defender) + ': ', kairosRewardList(v.defenderRewards))));
    }
    if (me) {
      const side = me.side === 'defender' ? kairosFaction(v.defender) : kairosFaction(v.attacker);
      card.append(el('p', {}, el('b', {}, 'You: '), me.earned ? 'reward earned for the ' + side + '; it comes by inbox when the invasion ends.' : me.runs + ' of ' + PantheonAudit.INVASION_RUNS + ' wins for the ' + side + '.'),
        el('div', {}, kairosBar(Math.min(1, me.runs / PantheonAudit.INVASION_RUNS), 'Your wins for the ' + side)));
    }
    if (v.from) card.append(el('p', { class: 'dim' }, 'Started ' + kairosWhen(v.from) + '. It ends when one side reaches 100%.'));
    cards.push(card);
  }
  // Invasions you earned a reward in that have ended: the reward should now be in the inbox.
  for (const e of (world.invasionsEnded || [])) {
    const me = mine(e.id);
    if (!me || !me.earned) continue;
    const place = kairosNode(e.node) || e.node || 'An invasion';
    cards.push(el('div', { class: 'prog-card' }, el('h3', {}, 'Invasion: ' + place + ' (ended)'), kairosBar(1, place + ': ended'),
      el('p', {}, me.paidAt ? 'Your reward arrived by ' + kairosWhen(me.paidAt) + '.' : 'It has ended: your reward for the ' + (me.side === 'defender' ? 'defenders' : 'attackers') + ' should be in your inbox. Pantheon sees it after your next mission.')));
  }
  for (const a of p.alerts) {
    const place = kairosNode(a.node) || a.node || 'An alert';
    cards.push(el('div', { class: 'prog-card' }, el('h3', {}, 'Alert: ' + place),
      el('div', { class: 'sides' }, el('span', {}, PantheonKairos.missionType(a.type)), el('span', {}, a.to ? 'ends ' + kairosIn(a.to, now) : '')),
      a.timeShare == null ? '' : kairosBar(a.timeShare, place + ': time gone'),
      el('p', {}, 'Reward: ', kairosRewardList(a.rewards)), el('p', { class: 'dim' }, 'The bar shows how much of its time has passed.')));
  }
  for (const g of p.goals) {
    const ticks = g.milestones.filter(m => m.share != null).map(m => ({ share: m.share, reached: m.reached, title: m.at.toLocaleString(PantheonFormat.locale()) }));
    const card = el('div', { class: 'prog-card' }, el('h3', {}, (PantheonKairos.namesItsKind(g.name) ? '' : g.personal ? 'Event: ' : 'Operation: ') + g.name + (kairosNode(g.node) ? ' (' + kairosNode(g.node) + ')' : '')));
    if (g.share != null) card.append(el('div', { class: 'sides' }, el('span', {}, (g.personal ? 'Score ' : 'Community ') + (g.count || 0).toLocaleString(PantheonFormat.locale()) + ' of ' + g.goal.toLocaleString(PantheonFormat.locale())), el('span', {}, pctText(g.share))), kairosBar(g.share, g.name + ': progress', ticks));
    if (g.health != null) card.append(el('div', { class: 'sides' }, el('span', {}, 'Health left'), el('span', {}, pctText(g.health))), kairosBar(g.health, g.name + ': health left'));
    if (g.milestones.length) card.append(el('ul', { class: 'ms' }, ...g.milestones.map(m => el('li', {}, (m.reached ? '✓ ' : '○ ') + m.at.toLocaleString(PantheonFormat.locale()) + ': ', kairosRewardList(m.rewards)))));
    card.append(el('p', {}, 'Reward: ', kairosRewardList(g.rewards)));
    if (g.timeShare != null) card.append(el('div', { class: 'sides' }, el('span', {}, 'Time gone'), el('span', {}, 'ends ' + kairosIn(g.to, now))), kairosBar(g.timeShare, g.name + ': time gone'));
    if (g.personal) card.append(el('p', { class: 'dim' }, 'Pantheon can\'t see your own score here. These are the event\'s numbers.'));
    cards.push(card);
  }
  for (const pr of p.projects) {
    if (!(pr.share > 0)) continue;
    cards.push(el('div', { class: 'prog-card' }, el('h3', {}, pr.name + ' construction'), el('div', { class: 'sides' }, el('span', {}, 'Built'), el('span', {}, pctText(pr.share))), kairosBar(pr.share, pr.name + ' built'),
      el('p', { class: 'dim' }, 'At 100% its event starts (' + (pr.name === 'Fomorian' ? 'Fomorian Sabotage' : 'Razorback Armada') + ').')));
  }
  if (!cards.length) return null;
  return el('section', { class: 'section' }, el('h2', {}, 'In progress'), el('div', { class: 'prog-grid' }, ...cards),
    el('p', { class: 'dim' }, 'Gold marks a reward your goals need.'));
}
// Nightwave acts (R147): the running acts from the world state, marked done from the account's act history,
// named from DE's Nightwave export when Mimir has it (catalogue rows of category 'Nightwave act').
// (s57) DE's export is not always in its index (it was not on 2026-12-06): then the wiki's act table names them
// (PantheonKairos.actFromWiki over app/data/wiki/nightwave-acts.json, read at start: kairosWikiActs). The wiki's words
// fill in where DE's entry has none.
let kairosWikiActs = null;
function kairosActInfo(path) {
  const row = typeof catalogueById !== 'undefined' && catalogueById ? catalogueById.get(path) : null;
  const wikiAct = typeof PantheonKairos !== 'undefined' && PantheonKairos.actFromWiki ? PantheonKairos.actFromWiki(path, kairosWikiActs) : null;
  if (row && row.category === 'Nightwave act') return { name: row.name, required: row.entry.required || (wikiAct && wikiAct.required) || null, standing: row.entry.standing || (wikiAct && wikiAct.standing) || null, task: row.entry.description || (wikiAct && wikiAct.task) || '' };
  return wikiAct;
}
function kairosNightwave(world, now) {
  const nw = typeof account !== 'undefined' && account ? account.nightwave : null;
  return PantheonKairos.nightwaveActs(world, nw, now, kairosActInfo, typeof accountBaseline !== 'undefined' && accountBaseline && accountBaseline.eelogSince ? accountBaseline.eelogSince.acts : null);
}
// One line under the checklist: where the game ticks come from and how fresh they are.
function kairosGameLine(now) {
  const facts = typeof account !== 'undefined' && account ? account.kairos : null;
  if (!facts) return 'Load your account in Inventory and Pantheon ticks what it can see you did in the game. The rest you tick yourself.';
  if (!facts.known) return 'Pantheon will tick what you did in the game after it next reads your inventory (when AlecaFrame saves it). The rest you tick yourself.';
  const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  const at = meta && (Number(meta.sourceTime) || Number(meta.importedAt));
  return 'Tasks marked "from the game" tick themselves from your inventory' + (at ? ', read ' + fmtAge(at) : '') + '. The rest you tick yourself.' + (facts.nextRefill && facts.nextRefill <= now ? ' Your inventory is from before today\'s reset, so today\'s limits show once you log in.' : '');
}
// What the game shows done (plan 21): from the inventory's facts (buildAccount().kairos) and the world state.
function kairosGame(world, now) {
  const facts = typeof account !== 'undefined' && account ? account.kairos : null;
  return PantheonKairos.fromGame(facts, world, now, { enemyName: kairosEnemyName });   // (s57) Simaris's target by the enemy's name
}
// (s57) An enemy's name by its game path, from the wiki's enemy table (InternalName); null when it is not there.
let kairosEnemyIndex = null;
function kairosEnemyName(path) {
  if (!kairosEnemyIndex && typeof wiki !== 'undefined' && wiki && wiki.enemies) { kairosEnemyIndex = new Map(); for (const [name, e] of Object.entries(wiki.enemies)) { const id = e && e.General && e.General.InternalName; if (id && !kairosEnemyIndex.has(id)) kairosEnemyIndex.set(id, name); } }
  return kairosEnemyIndex ? kairosEnemyIndex.get(PantheonCodex.idOf(path)) || null : null;
}
// The Circuit's tiers as small marks: filled when reached, a diamond for an Incarnon adapter reward (named on hover).
function kairosTiers(tiers) {
  return el('span', { class: 'tiers', role: 'img', 'aria-label': tiers.filter(x => x.reached).length + ' of ' + tiers.length + ' tiers reached' + (tiers.some(x => x.adapter) ? '; diamonds are Incarnon adapters, hollow until reached' : '') },
    ...tiers.map((x, i) => {
      const names = x.items.map(id => kairosItemName(PantheonCodex.idOf(id))).join(', ');
      return el('span', { class: 'tier' + (x.reached ? ' reached' : '') + (x.adapter ? ' adapter' : ''), title: 'Tier ' + (i + 1) + ' (' + x.xp.toLocaleString(PantheonFormat.locale()) + '): ' + names + (x.reached ? (x.claimed ? ' · claimed' : ' · reached, not claimed yet') : '') }, x.adapter ? (x.reached ? '◆' : '◇') : x.reached ? '●' : '○');
    }));
}
function kairosAdapters(tiers) {
  const list = tiers.filter(x => x.adapter);
  if (!list.length) return '';
  return el('span', { class: 'dim' }, ' · Incarnon adapters: ' + list.map(x => x.items.filter(PantheonKairos.isAdapter).map(id => kairosItemName(PantheonCodex.idOf(id))).join(', ') + (x.reached ? ' ✓' : ' (tier ' + (tiers.indexOf(x) + 1) + ')')).join('; '));
}
function kairosFound(world, now) {
  return world ? PantheonKairos.alerts(world, kairosWanted(), now, { nodeName: kairosNode, itemName: kairosItemName, relicRewards: kairosRelicRewards }) : [];
}
// Phone alerts (opt-in) are sent by the helper alone (R143): every few minutes, with the page open or closed, by the
// same rules (app/js/engine/watch.js). /api/kairos/watch says how its last round went.
let kairosWatchStatus = null;
// (2026-12-19, robustness suite) Asked once: nothing read is false, not null. null means "not asked yet", so a helper
// that did not answer was asked again at each drawing, and each answer drew Kairos again: the page never rested.
async function loadKairosWatch() { try { kairosWatchStatus = (await api('/api/kairos/watch')).watch || false; } catch (e) { kairosWatchStatus = false; } }

// One line on the helper's last watch round: when, how many sent, and when its list of goal needs was worked out.
function kairosWatchLine(now) {
  const w = kairosWatchStatus;
  if (!w) return '';
  const bits = [];
  if (w.lastRound) bits.push('Last check ' + PantheonKairos.span(now - w.lastRound) + ' ago: ' + (w.lastFound ? w.lastFound + PantheonFormat.word(w.lastFound, ' thing', ' things') + ' for your goals' : 'nothing for your goals'));
  if (w.lastSentAt) bits.push('last alert sent ' + kairosWhen(w.lastSentAt));
  if (w.problem) bits.push('problem: ' + w.problem);
  return bits.length ? el('p', { class: 'dim', 'aria-description': w.listAt ? 'Your goals\' needs were worked out ' + kairosWhen(w.listAt) : '' }, bits.join(' · ') + '.') : '';
}

// Duviri's Cave (2026-12-16): the Warframes and weapons Teshin's Cave offers this Spiral and in the next four, worked
// out from each Spiral's seed and the account's own gear (PantheonDuviriCave). As asked: "flesh out the predictor and
// build it in to pantheon". The runs done this Spiral are the account copy's, or as set here (a run finished since
// AlecaFrame last read the account rolls the offers anew).
let kairosCaveRuns = null;   // { spiral, runs } set here; null: the account copy's
let kairosCaveMemo = null;   // { key, list }
function kairosDuviriCave(now) {
  if (typeof PantheonDuviriCave === 'undefined' || typeof accountInventory === 'undefined' || !accountInventory || !catalogueById) return null;
  const C = PantheonDuviriCave, inv = accountInventory, meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
  const here = C.spiralAt(now), info = inv.DuviriInfo && typeof inv.DuviriInfo === 'object' ? inv.DuviriInfo : null;
  const copiedAt = meta ? Number(meta.sourceTime) || Number(meta.importedAt) || 0 : 0;
  const copyRuns = info && copiedAt >= C.spiralStart(here) ? Math.max(0, Number(info.NumCompletions) || 0) : 0;
  const runs = kairosCaveRuns && kairosCaveRuns.spiral === here ? kairosCaveRuns.runs : copyRuns;
  const key = here + '|' + runs + '|' + (typeof accountLoadedFor !== 'undefined' ? accountLoadedFor : '');
  if (!kairosCaveMemo || kairosCaveMemo.key !== key) {
    const nameOf = id => { const row = catalogueById.get(id); return row && row.name ? String(row.name) : ''; };
    // The game's Warframes and weapons (a weapon by its slot: the parts of Kitguns, Zaws and amps have none), for the
    // families the account owns nothing of and the fixed Warframes below Mastery Rank 6.
    const PRODUCT = { Suits: 3, LongGuns: 1, Pistols: 0, Melee: 5 }, gameItems = [];
    for (const row of catalogueById.values()) {
      const e = row && row.entry, c = e ? PRODUCT[e.productCategory] : undefined;
      if (c === undefined || (c !== 3 && e.slot !== c)) continue;
      gameItems.push({ path: row.id, name: row.name, category: c });
    }
    kairosCaveMemo = { key, list: C.forecast({ inventory: inv, nameOf, gameItems, now, runs, runsAt: now, count: 5 }) };
  }
  const name = p => String(kairosItemName(p) || PantheonLabels.name(p)).replace(/^<[^>]+>\s*/, '');
  // A weapon of a family the account owns more than one of is marked: the Cave may show another of them.
  const word = it => name(it.path) + (it.owned === false ? ' (not owned)' : it.category != null && it.sure === false ? '*' : '');
  const SLOT = { 1: 'Primary', 0: 'Secondary', 5: 'Melee' };
  const byCat = s => [1, 0, 5].map(c => [c, s.weapons.filter(w => w.category === c)]).filter(x => x[1].length);
  const nowCard = s => el('div', { class: 'figure' },
    el('div', { class: 'figure-name' }, 'Now: ' + s.mood + (s.runs ? ' \u00b7 after ' + s.runs + ' run' + PantheonFormat.s(s.runs) : '')),
    el('div', { class: 'figure-note' }, 'Changes ' + kairosIn(s.to, now)),
    el('p', {}, el('strong', {}, 'Warframes: '), s.warframes.map(word).join(', ')),
    ...byCat(s).map(([c, ws]) => el('p', {}, el('strong', {}, SLOT[c] + ': '), ws.map(word).join(', '))));
  const later = rows => el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Spiral'), el('th', {}, 'Your time'), el('th', {}, 'Warframes'), el('th', {}, 'Weapons')),
    ...rows.map(s => el('tr', {}, el('td', {}, s.mood), el('td', {}, kairosWhen(s.from) + ' (' + kairosIn(s.from, now) + ')'), el('td', {}, s.warframes.map(word).join(', ')),
      el('td', {}, byCat(s).map(([c, ws]) => SLOT[c] + ': ' + ws.map(word).join(', ')).join('; ')))));
  const pick = el('select', { class: 'field field-small', 'aria-label': 'Successful Duviri runs this Spiral' },
    ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => el('option', Object.assign({ value: String(n) }, n === runs ? { selected: '' } : {}), String(n) + (n === copyRuns ? ' (the account copy)' : ''))));
  pick.onchange = () => { kairosCaveRuns = { spiral: here, runs: Number(pick.value) || 0 }; kairosRedraw(); };
  const list = kairosCaveMemo.list;
  const section = el('section', { class: 'section' }, el('h2', {}, 'Duviri\'s Cave'),
    el('p', { class: 'dim' }, 'The Warframes and weapons Teshin\'s Cave offers, worked out ahead from each Spiral\'s seed and your gear. Each successful Duviri run rolls this Spiral\'s offers again; an abort does not.'),
    el('label', { class: 'dim' }, 'Successful Duviri runs this Spiral: ', pick),
    list[0].unchecked.length ? el('p', { class: 'note' }, 'Not yet checked for your account (' + list[0].unchecked.join(', ') + '): these follow the wiki and the same draws, but no offer the game wrote has confirmed them yet.') : null,
    nowCard(list[0]), el('h3', {}, 'The next Spirals'), later(list.slice(1)),
    el('p', { class: 'dim' }, '* You own two versions of one tier (two Primes, a Prisma and a Dex): the Cave may show the other. A weapon with an Incarnon adapter is shown first, then by tier: Prime; Kuva, Tenet, Coda; Vandal, Wraith; syndicate versions; Prisma, Dex; the base; MK1.'));
  const how = el('p', { class: 'dim' }, 'Duviri\'s Cave: each Spiral\'s seed is fixed by its time, and each successful run moves it on by 24 draws. The picks follow the order your gear was got, as AlecaFrame\'s copy lists it, one of each family; a family you own nothing of can come up as an unowned offer; the version shown is the one with an Incarnon adapter, else the highest tier. Checked on 28 offers the game wrote in its log (24 with every item right; the others are older than the account copy) and ahead of time. Fewer offers below Opportunity rank 8, Mastery Rank 5 or below and accounts missing many families are worked out the same way but not yet checked; gear got since the copy changes the picks.');
  return { section, how };
}

// The page's minute tick, started once. (stability pass, 2026-12-18) It was made inside renderKairos, and its
// function kept that first drawing's scope (the phone-topic and task-name fields and the page around them) for as long
// as Pantheon ran, closed window or not. Made out here it holds nothing of a drawing.
function kairosStartTimer() {
  if (kairosTimer) return;
  kairosTimer = PantheonActive.every(60000, kairosMinute, { page: 'kairos' });   // (0.1.89) asleep while Pantheon is not in use
}
// (bug hunt 4) The minute's redraw is for the times on the world tabs. The game's screens (KAIROS_SCREENS) show the
// week's and the account's state and are drawn again when that is read again, not every minute: drawn every minute
// they closed a list being chosen from, took the keyboard off a button and moved the screens' drifting particles.
function kairosMinute() {
  if ((typeof current === 'undefined' || current !== 'kairos') && !kairosBehind()) return;
  const tab = typeof PantheonBlocks !== 'undefined' && PantheonBlocks.rememberedTab ? PantheonBlocks.rememberedTab('kairos') : '';
  const onScreen = KAIROS_SCREENS.some(s => s.id === tab);
  if (Date.now() - kairosWorldAsked > 20 * 60000) loadKairosWorld().then(kairosRedraw);
  else if (!onScreen) kairosRedraw();
}

function renderKairos() {
  const K = PantheonKairos, now = Date.now();
  const parts = [el('h1', {}, 'Kairos'), el('p', { class: 'lead' }, 'What resets when, what\'s live in the game this week, and what\'s worth doing now.')];
  const how = [];   // "How we worked it out" (plain pages, s38): where each part comes from, at the end of the page
  kairosStartTimer();
  if (kairosWorld === null) { loadKairosWorld().then(kairosRedraw); }
  if (kairosWatchStatus === null) { kairosWatchStatus = false; loadKairosWatch().then(kairosRedraw); }
  if (kairosState === null) { loadKairosState().then(kairosRedraw); parts.push(el('p', { class: 'dim' }, 'Reading the checklist…')); return parts; }
  if (typeof ganeshaGoals !== 'undefined' && ganeshaGoals === null && typeof loadGaneshaGoals === 'function') loadGaneshaGoals().then(kairosRedraw);
  if (kairosStateUnread && Date.now() - kairosStateUnread > 30000) { kairosStateUnread = Date.now(); loadKairosState().then(kairosRedraw); }
  if (kairosMessage) parts.push(plainStatus(kairosMessage));
  const world = kairosWorld ? kairosWorld.world : null;
  if (kairosWorld === false) parts.push(el('p', { role: 'status' }, 'Can\'t reach Warframe\'s live game info right now. Resets and your checklist still work.'));
  else if (kairosWorld === null) parts.push(el('p', { class: 'dim' }, 'Reading live game info…'));
  // (perf pass 3) the game's server did not answer the last fetch: what is shown is the copy read before
  else if (kairosWorld.problem && kairosWorld.kept && kairosWorld.fetchedAt) parts.push(el('p', { role: 'status' }, 'Warframe\'s live game info did not answer just now (' + kairosWorld.problem + '), so this is the copy read ' + K.span(now - kairosWorld.fetchedAt) + ' ago; Pantheon asks again in a few minutes.'));
  else if (kairosWorld.fetchedAt && now - kairosWorld.fetchedAt > 60 * 60000) parts.push(el('p', { role: 'status' }, 'Live game info is ' + K.span(now - kairosWorld.fetchedAt) + ' old, so some of this may be out of date.'));
  how.push(el('p', { class: 'dim' }, 'Live game info is the world state Digital Extremes publishes for the game (what Baro, Varzia, Darvo, invasions, alerts, fissures and the open-world cycles are doing). Pantheon\'s helper reads it every few minutes; its own state is on the Home page and in Hermes.'));

  const nwActs = kairosNightwave(world, now);
  const game = kairosGame(world, now);
  const list = K.checklist(kairosState, now, world, nwActs, game);
  const wanted = kairosWanted();
  const found = kairosFound(world, now);

  // ---------- At the top (redesign, s57): what ends next as a countdown, and the open-world clocks as dials ----------
  {
    const soon = world ? K.timeline(world, now).filter(e => e.to > now).sort((a, b) => a.to - b.to) : [];
    const first = soon[0];
    const dials = el('div', { class: 'world-dials no-names' }, ...K.cycles(world, now).slice(0, 6).map(c => {
      const share = c.length > 0 ? Math.max(0, Math.min(1, 1 - (c.to - now) / c.length)) : null;
      return el('div', { class: 'world-dial', 'aria-description': c.name + ': ' + c.state + ', changes ' + kairosIn(c.to, now) + ' (then ' + c.next + ')' },
        // (bug hunt 5) the empty circle as big as the ring beside it (64), so the names in the row line up
        share == null ? el('span', { class: 'clock-dial-none clock-dial-64', 'aria-hidden': 'true' }) : PantheonCharts.scoreRing(Math.round(share * 100), 100, { size: 64, text: K.span(c.to - now).replace(/^under a minute$/, '<1m').replace(/ min$/, 'm').replace(/ h /, 'h ').replace(/ h$/, 'h').replace(/ d /, 'd ').replace(/ d$/, 'd'), colour: 'var(--accent)' }),
        el('span', { class: 'world-dial-where' }, c.name), el('span', { class: 'world-dial-state' }, c.state));
    }));
    parts.push(el('div', { class: 'hero today-hero' },
      el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Next to end'),
        first ? el('div', { class: 'hero-num' }, el('b', {}, K.span(first.to - now)), el('span', {}, first.name)) : el('div', { class: 'hero-num hero-none' }, el('b', {}, '\u2014')),
        el('div', { class: 'hero-sub' }, first ? first.detail || '' : world ? 'Nothing ends in the world state.' : 'Needs live game info.'),
        soon.length > 1 ? el('div', { class: 'world-then' }, ...soon.slice(1, 4).map(e => el('span', { class: 'world-task' }, e.name + ' ' + kairosIn(e.to, now)))) : null),
      el('section', { class: 'hero-card' }, el('div', { class: 'hero-kicker' }, 'Open worlds and cycles'), dials)));
  }

  // ---------- Next ----------
  const next = K.agenda(found, list, now).slice(0, 8);
  if (next.length) parts.push(el('section', { class: 'section' }, el('h2', {}, 'Next'),
    el('div', { class: 'figures world-next' }, ...next.map(a => el('div', { class: 'figure' + (a.kind === 'goal' ? ' world-goal' : '') },
      el('div', { class: 'figure-name' }, a.kind === 'goal' ? 'For a goal' : 'Not ticked yet'),
      el('div', { class: 'figure-value world-next-what' }, a.text),
      el('div', { class: 'figure-note' }, a.to ? (a.kind === 'goal' ? 'ends ' : 'resets ') + kairosIn(a.to, now) : '')))),
    el('p', { class: 'dim' }, 'Things for your goals and tasks not ticked yet, soonest first.')));

  // ---------- Your week, day by day (roadmap E3; PantheonKairos.weekPlan, s50) ----------
  {
    const plan = K.weekPlan(found, list, now);
    const dayName = d => new Date(d).toLocaleDateString(PantheonFormat.locale(), { weekday: 'long', timeZone: 'UTC' });
    // (Redesign, s57) Each day a card, each thing on it a chip (gold for a goal's).
    const line = a => el('span', { class: 'world-task' + (a.kind === 'goal' ? ' world-task-goal' : ''), 'aria-description': a.kind === 'goal' ? 'For a goal' + (a.to ? ', ends ' + kairosIn(a.to, now) : '') : '' }, a.text + (a.kind === 'goal' && a.to ? ' \u00b7 ends ' + kairosIn(a.to, now) : ''));
    const day = (title, items, empty) => el('div', { class: 'figure world-day' }, el('div', { class: 'figure-name' }, title), items.length ? el('div', { class: 'world-tasks' }, ...items.map(line)) : el('div', { class: 'figure-note' }, empty));
    const rows = plan.days.filter(d => d.today || d.items.length).map(d => day(d.today ? 'Today, ' + dayName(d.day) : dayName(d.day), d.items, 'Nothing has to be done today.'));
    parts.push(el('section', { class: 'section' }, el('h2', {}, 'Your week'), el('div', { class: 'world-week' }, ...rows,
      plan.anyDay.length ? day('Any day before the weekly reset (' + kairosIn(plan.weekEnd, now) + ')', plan.anyDay, '') : null),
      el('p', { class: 'dim' }, 'Each thing sits on the last day it can still be done; days are the game\'s (they change at midnight UTC). Ticked tasks and tasks you hid are left out. Pantheon orders these; it does not guess how long they take.')));
  }

  // ---------- For your goals ----------
  const goalsKnown = typeof ganeshaGoals !== 'undefined' && ganeshaGoals;
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'For your goals'),
    found.length ? el('ul', {}, ...found.map(a => el('li', {}, a.text + (a.to ? ' · ends ' + kairosIn(a.to, now) + ' (' + kairosWhen(a.to) + ')' : ''))))
      : el('p', { class: 'dim' }, !goalsKnown || !ganeshaGoals.filter(g => !g.done).length ? 'You have no goals yet. Set one in Ganesha and Kairos will watch the world for what it needs.'
        : !world ? 'Without live game info, nothing can be matched to your goals.'
        : 'Nothing live in the game right now gives what your goals need. Pantheon is watching for ' + wanted.length + PantheonFormat.word(wanted.length, ' thing.', ' things.'))));
  how.push(el('p', { class: 'dim' }, 'For your goals: Pantheon watches Baro Ki\'Teer\'s stock, Varzia\'s Prime Resurgence (also the relics she sells, by what they can hold), Darvo\'s deal, invasion and alert rewards, this week\'s Circuit, and resource boosters. Everything that matches is shown, with how much of what you need a reward covers; it is not yet weighed by how much time it saves. "Next" lists those matches and the unticked checklist tasks by their deadline.'));

  // ---------- Shops this rotation (plan 33 step 4: S&V's rotation alerts, from Ebisu's shop tables) ----------
  if (typeof ebisuRotationSection === 'function') { const shopsNow = ebisuRotationSection(kairosRedraw); if (shopsNow) parts.push(shopsNow); }

  // ---------- Your alerts: picked Arbitrations, Steel Path rotations and vendor items (app/js/alerts.js) ----------
  if (typeof alertsSection === 'function') parts.push(alertsSection(kairosRedraw));

  // ---------- Phone alerts ----------
  const phone = (kairosState && kairosState.phone) || { on: false, topic: '' };
  const topic = el('input', { class: 'field', type: 'text', maxlength: '64', placeholder: 'your ntfy topic', 'aria-label': 'ntfy topic for phone alerts', value: kairosTopic === null ? phone.topic : kairosTopic });
  topic.addEventListener('input', () => { kairosTopic = topic.value; });
  const setPhone = async on => {
    const phone = await kairosPhoneKept();
    if (!phone) { kairosRedraw(); return; }
    try { kairosState = (await postJson('/api/kairos/phone', { on, topic: (kairosTopic === null ? phone.topic : kairosTopic).trim() })).state; kairosTopic = null; kairosPhoneNote = on ? 'Phone alerts are on.' : 'Phone alerts are off.'; loadKairosWatch().then(kairosRedraw); }
    catch (e) { kairosPhoneNote = { text: 'Couldn\'t save. A topic name is 8 to 64 letters, digits, - or _.', detail: e.message }; }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    kairosRedraw();
  };
  const testPhone = async () => { try { await postJson('/api/kairos/notify', { test: true }); kairosPhoneNote = 'A test alert was sent.'; } catch (e) { kairosPhoneNote = plainProblem('The test alert wasn\'t sent.', e); } kairosRedraw(); };
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Phone alerts'),
    el('p', {}, phone.on ? 'On: you get one alert for each new thing that serves a goal. Pantheon checks every 5 minutes, even with this page closed, while its tray icon is showing.' : 'Off. Nothing is sent anywhere.'),
    phone.on ? kairosWatchLine(now) : '',
    el('p', {}, topic, ' ', phone.on ? el('button', { class: 'btn', type: 'button', onclick: () => setPhone(false) }, 'Switch off') : el('button', { class: 'btn', type: 'button', onclick: () => setPhone(true) }, 'Switch on'),
      phone.on ? ' ' : '', phone.on ? el('button', { class: 'btn btn-quiet', type: 'button', onclick: testPhone }, 'Send a test') : ''),
    // (s57, the owner: "rotation alerts as phone alerts, opt-in") The rotating shops too: off unless ticked.
    (() => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = !!phone.shops;
      cb.addEventListener('change', async () => {
        const phone = await kairosPhoneKept();
        if (!phone) { kairosRedraw(); return; }
        try { kairosState = (await postJson('/api/kairos/phone', { on: !!phone.on, topic: phone.topic || '', shops: cb.checked, foundry: !!phone.foundry })).state; kairosPhoneNote = cb.checked ? 'Rotating shops will be in your phone alerts.' : 'Rotating shops are out of your phone alerts.'; loadKairosWatch().then(kairosRedraw); }
        catch (e) { kairosPhoneNote = plainProblem("Couldn't save that.", e); }
        kairosRedraw();
      });
      return el('p', {}, el('label', { class: 'sec-toggle' }, cb, " Also tell me when a rotating shop (Baro Ki'Teer, Varzia, Teshin's weekly offer, Acrithis, an operation) has wares I do not have"),
        el('br'), el('span', { class: 'dim' }, 'Once per rotation: "Baro Ki\'Teer: 12 wares on sale now, 9 you do not have." Needs your account (Inventory).'));
    })(),
    // (s57) Foundry items ready to claim (the boosters icon's red pip, on the phone): off unless ticked.
    (() => {
      const cb = el('input', { type: 'checkbox' });
      cb.checked = !!phone.foundry;
      cb.addEventListener('change', async () => {
        const phone = await kairosPhoneKept();
        if (!phone) { kairosRedraw(); return; }
        try { kairosState = (await postJson('/api/kairos/phone', { on: !!phone.on, topic: phone.topic || '', shops: !!phone.shops, foundry: cb.checked })).state; kairosPhoneNote = cb.checked ? 'Foundry items ready to claim will be in your phone alerts.' : 'Foundry items are out of your phone alerts.'; }
        catch (e) { kairosPhoneNote = plainProblem("Couldn't save that.", e); }
        kairosRedraw();
      });
      return el('p', {}, el('label', { class: 'sec-toggle' }, cb, ' Also tell me when something in my Foundry is ready to claim'),
        el('br'), el('span', { class: 'dim' }, 'Once per build, when its time is up: "Foundry: Forma is ready to claim." Read from your account as AlecaFrame last saw it.'));
    })(),
    plainStatus(kairosPhoneNote),
    phone.on ? null : el('p', {}, 'To set it up:'),
    phone.on ? null : el('ol', {}, el('li', {}, 'Install the ntfy app on your phone.'), el('li', {}, 'In the app, subscribe to a topic name only you know. Make it long and hard to guess.'), el('li', {}, 'Type the same name here and press Switch on.')),
    el('p', { class: 'dim' }, "Anyone who knows the topic name can read the alerts. They hold item names and times; with rotating shops ticked, also how many of a shop's wares you do not have. Nothing else about your account.")));
  how.push(el('p', { class: 'dim' }, 'Phone alerts go through the ntfy.sh service. Pantheon\'s helper sends them, by the same rules as "For your goals", every 5 minutes while it runs; Quit on the tray icon stops it. Other services of this kind (Gotify, Pushover, a Discord or Telegram bot) are not built in yet.'));

  // ---------- Checklist ----------
  const tick = async (t, done) => { try { kairosState = (await postJson('/api/kairos/tick', { id: t.id, done })).state; kairosMessage = ''; } catch (e) { kairosMessage = plainProblem('Couldn\'t save the tick.', e); } kairosRedraw(); };
  const hide = async (t, hidden) => { try { kairosState = (await postJson('/api/kairos/hide', { id: t.id, hidden })).state; kairosMessage = ''; } catch (e) { kairosMessage = plainProblem(hidden ? 'Couldn\'t hide the task.' : 'Couldn\'t show the task again.', e); } kairosRedraw(); };
  const remove = async t => { try { kairosState = (await postJson('/api/kairos/task/delete', { id: t.id })).state; kairosMessage = ''; } catch (e) { kairosMessage = plainProblem('Couldn\'t remove the task.', e); } kairosRedraw(); };
  const rename = async (t, period) => {
    const text = (prompt('Name for this task', t.name) || '').trim();
    if (!text || text === t.name) return;
    try { kairosState = (await postJson('/api/kairos/task/save', { id: t.id, name: text.slice(0, 80), period })).state; kairosMessage = ''; } catch (e) { kairosMessage = plainProblem('Couldn\'t rename the task.', e); }
    kairosRedraw();
  };
  const row = (t, period) => {
    const box = el('input', { type: 'checkbox', id: 'kairos-' + t.id });
    box.checked = t.done;
    if (t.auto) box.disabled = true;   // ticked from the game, not by hand
    box.addEventListener('change', () => tick(t, box.checked));
    const fromGame = game.tasks[t.id] || (nwActs && (t.id === 'nightwave' || t.id === 'nightwavedaily'));
    return el('li', {}, box, ' ', el('label', { for: 'kairos-' + t.id }, t.name), t.tiers ? ' ' : '', t.tiers ? kairosTiers(t.tiers) : '',
      t.detail ? el('span', { class: 'dim' }, ' · ' + t.detail + (fromGame && !/in the game$/.test(t.detail) ? ' (from the game)' : '')) : '', t.tiers ? kairosAdapters(t.tiers) : '',
      t.clock && t.to !== list.ends[t.period] ? el('span', { class: 'dim' }, ' · ' + (t.clock === 'calendar' ? 'season ends ' : 'changes ') + kairosIn(t.to, now)) : '', ' ',
      t.custom ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Rename ' + t.name, onclick: () => rename(t, period) }, 'Rename') : '', t.custom ? ' ' : '',
      t.custom ? el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Remove ' + t.name, onclick: () => remove(t) }, 'Remove')
        : el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Hide ' + t.name + ' from the checklist', onclick: () => hide(t, true) }, 'Hide'));
  };
  const block = (period, title) => el('div', {}, el('h3', {}, title + ': ' + (list[period].length - list.left[period]) + ' of ' + list[period].length + ' done · resets ' + kairosIn(list.ends[period], now) + ' (' + kairosWhen(list.ends[period]) + ')'),
    list[period].length ? el('div', { class: 'meter world-meter', role: 'img', 'aria-label': (list[period].length - list.left[period]) + ' of ' + list[period].length + ' done' }, el('i', { style: 'width:' + ((list[period].length - list.left[period]) / list[period].length * 100).toFixed(1) + '%' })) : null,
    list[period].length ? el('ul', { class: 'plain' }, ...list[period].map(t => row(t, period))) : el('p', { class: 'dim' }, 'Nothing on this list.'));
  const name = el('input', { class: 'field', type: 'text', maxlength: '80', placeholder: 'A task of your own', 'aria-label': 'Name of a task of your own', value: kairosNewName });
  name.addEventListener('input', () => { kairosNewName = name.value; });
  const period = el('select', { class: 'field', 'aria-label': 'How often the task resets' }, el('option', { value: 'day' }, 'every day'), el('option', { value: 'week' }, 'every week'));
  period.value = kairosNewPeriod; period.addEventListener('change', () => { kairosNewPeriod = period.value; });
  const addTask = async () => {
    const text = kairosNewName.trim();
    if (!text) { kairosMessage = 'Give the task a name first.'; kairosRedraw(); return; }
    try { kairosState = (await postJson('/api/kairos/task/save', { id: kairosNewId(), name: text, period: kairosNewPeriod })).state; kairosNewName = ''; kairosMessage = ''; } catch (e) { kairosMessage = plainProblem('Couldn\'t add the task.', e); }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    kairosRedraw();
  };
  name.addEventListener('keydown', e => { if (e.key === 'Enter') addTask(); });
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Checklist'), block('day', 'Today'), block('week', 'This week'),
    el('p', {}, name, ' ', period, ' ', el('button', { class: 'btn', type: 'button', onclick: addTask }, 'Add task')),
    list.hidden.length ? el('p', {}, el('button', { class: 'btn btn-quiet', type: 'button', 'aria-expanded': String(kairosShowHidden), onclick: () => { kairosShowHidden = !kairosShowHidden; kairosRedraw(); } }, (kairosShowHidden ? 'Hide' : 'Show') + ' the ' + list.hidden.length + ' hidden task' + PantheonFormat.s(list.hidden.length))) : '',
    kairosShowHidden && list.hidden.length ? el('ul', { class: 'plain' }, ...list.hidden.map(t => el('li', {}, t.name + ' ', el('button', { class: 'btn btn-quiet', type: 'button', 'aria-label': 'Show ' + t.name + ' on the checklist again', onclick: () => hide(t, false) }, 'Show again')))) : '',
    list.locked.length ? el('details', {}, el('summary', {}, list.locked.length + (list.locked.length === 1 ? ' task isn\'t' : ' tasks aren\'t') + ' open to you yet, so ' + (list.locked.length === 1 ? 'it\'s' : 'they\'re') + ' left off'),
      el('ul', { class: 'plain' }, ...list.locked.map(t => el('li', {}, t.name))),
      el('p', { class: 'dim' }, 'They come back by themselves once your inventory shows you can do them (for example after unlocking the Steel Path or meeting that syndicate).')) : '',
    nwActs && (nwActs.daily.length || nwActs.weekly.length) ? el('details', {}, el('summary', {}, 'Nightwave acts: ' + [...nwActs.daily, ...nwActs.weekly].filter(a => a.done).length + ' of ' + (nwActs.daily.length + nwActs.weekly.length) + ' done'),
      el('ul', { class: 'plain' }, ...[...nwActs.daily.map(a => [a, 'Daily']), ...nwActs.weekly.map(a => [a, a.elite ? 'Elite weekly' : 'Weekly'])].map(([a, kind]) =>
        el('li', {}, (a.done ? '✓ ' : '○ ') + kind + ': ' + a.name + (a.done ? '' : a.required ? ' · ' + a.progress.toLocaleString(PantheonFormat.locale()) + ' of ' + a.required.toLocaleString(PantheonFormat.locale()) : a.progress ? ' · progress ' + a.progress.toLocaleString(PantheonFormat.locale()) : '') + (a.standing ? ' · ' + a.standing.toLocaleString(PantheonFormat.locale()) + ' standing' : '') + ' · ends ' + kairosIn(a.to, now)))),
      ) : '',
    el('p', { class: 'dim' }, kairosGameLine(now)),
    el('p', { class: 'dim' }, 'Ticks clear when the task resets.')));
  how.push(el('p', { class: 'dim' }, 'Checklist: tasks marked "from the game" are read from your inventory (AlecaFrame\'s copy, as fresh as its last read), matched to this day, week or season. Sortie and Archon Hunt missions carry the id of the one running now. Steel Path incursions, Maroo\'s hunt and Clem are dated when you finish them. The Circuit and The Descendia keep this week\'s tiers and floors. Daily standing and focus are what the game says you can still earn today. A weekly shop counts once you buy something there. The 1999 calendar counts the season\'s days. Nightwave acts are matched to the running acts in live game info, and named from DE\'s Nightwave list once Mímir has the game data. The rest you tick yourself: Pantheon hasn\'t found them in the inventory yet. Tasks you haven\'t unlocked (no Steel Path, Archimedea locked, a syndicate you haven\'t met) are left off.'));

  // ---------- Clocks ----------
  // Plan 22 (s50): each clock is a dial: a ring filled as far as its current state has run, with the state, when
  // it changes and what comes next beside it. (no-names: "Cold" here is the Vallis's weather, not the damage type.)
  const clocks = el('div', { class: 'clock-cards no-names' });
  const dial = (c, big) => {
    const share = c.length > 0 ? Math.max(0, Math.min(1, 1 - (c.to - now) / c.length)) : null;
    if (share == null || typeof PantheonCharts === 'undefined' || !PantheonCharts.ringArc) return null;
    const size = big || 22, w = big ? 7 : 4, r = (size - w) / 2 - 1, a = PantheonCharts.ringArc(share, 1, r), ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 ' + size + ' ' + size, class: 'clock-dial', role: 'img', 'aria-label': Math.round(share * 100) + '% of this ' + c.state.toLowerCase() + ' has passed' })) svg.setAttribute(k, String(v));
    const circle = (cls, extra) => { const n = document.createElementNS(ns, 'circle'); for (const [k, v] of Object.entries(Object.assign({ cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': w, class: cls }, extra || {}))) n.setAttribute(k, String(v)); return n; };
    svg.append(circle('ch-ring-rail'));
    if (a.share > 0) svg.append(circle('clock-dial-fill', { 'stroke-dasharray': a.dash, 'stroke-linecap': 'round', transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')' }));
    return svg;
  };
  for (const c of K.cycles(world, now)) clocks.append(el('div', { class: 'clock-card' },
    dial(c, 56) || el('span', { class: 'clock-dial-none', 'aria-hidden': 'true' }),
    el('div', { class: 'clock-card-text' }, el('div', { class: 'clock-where' }, c.name), el('div', { class: 'clock-state' }, c.state),
      el('div', { class: 'dim' }, 'Changes ' + kairosIn(c.to, now) + (c.measured ? '' : ' (about)')), el('div', { class: 'dim' }, 'Then: ' + c.next))));
  parts.push(el('section', { class: 'section' }, el('h2', {}, 'Clocks'), clocks,
    el('p', { class: 'dim' }, (world && world.cetusTo ? '' : 'The Plains of Eidolon, the Cambion Drift and the Zariman need live game info. ') + '(about) means predicted: it can be off by a minute or two.')));
  how.push(el('p', { class: 'dim' }, 'Clocks: the Plains of Eidolon, the Cambion Drift and the Zariman follow live game info. The others, marked (about), are worked out from a fixed starting point and a fixed length, the way the community\'s world-state tools do it, so they can be off by a little.'));

  // (2026-12-16) Duviri's Cave: this Spiral's offers and the next ones'
  const cave = kairosDuviriCave(now);
  if (cave) { parts.push(cave.section); how.push(cave.how); }

  // ---------- This week in the world ----------
  if (world) {
    // (Redesign, s57) Each thing as a card: its time left large, what it is, and a bar for how far it has run where its
    // length is known (a day, a week). Missions, fissures and rewards as chips under the cards; the table under a box.
    const DAY = 86400000, LEN = { daily: DAY, sortie: DAY, weekly: 7 * DAY, archon: 7 * DAY, circuit: 7 * DAY };
    const events = K.timeline(world, now);
    const lines = events.map(e => el('tr', {}, el('td', {}, e.name), el('td', {}, e.detail), el('td', {}, e.from ? kairosIn(e.from, now) : kairosIn(e.to, now)), el('td', {}, kairosWhen(e.from || e.to))));
    const table = el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'What'), el('th', {}, ''), el('th', {}, 'When'), el('th', {}, 'Your time')), ...lines);
    const cards = el('div', { class: 'figures world-events' }, ...events.map(e => {
      const len = LEN[e.id], share = len && e.to ? Math.max(0, Math.min(1, 1 - (e.to - now) / len)) : null;
      return el('div', { class: 'figure' }, el('div', { class: 'figure-name' }, e.name), el('div', { class: 'figure-value' }, e.from ? 'in ' + K.span(e.from - now) : K.span(e.to - now) + ' left'),
        e.detail ? el('div', { class: 'figure-note' }, e.detail) : null,
        share != null ? el('div', { class: 'meter', role: 'img', 'aria-label': Math.round(share * 100) + '% of it has passed' }, el('i', { style: 'width:' + (share * 100).toFixed(1) + '%' })) : null);
    }));
    const chips = (label, words) => el('div', { class: 'world-chips' }, el('span', { class: 'figure-name' }, label), ...words.map(w => el('span', { class: 'world-task' }, w)));
    const extra = [];
    if (world.sortie && (world.sortie.missions || []).length) extra.push(chips('Sortie', world.sortie.missions.map(m => K.missionType(m.type) + (kairosNode(m.node) ? ' at ' + kairosNode(m.node) : '') + (m.modifier ? ' (' + K.sortieCondition(m.modifier) + ')' : ''))));
    if (world.archon && (world.archon.missions || []).length) extra.push(chips('Archon Hunt', world.archon.missions.map(m => K.missionType(m.type) + (kairosNode(m.node) ? ' at ' + kairosNode(m.node) : ''))));
    if (world.deal) extra.push(chips('Darvo\'s deal', [kairosItemName(world.deal.item) + (world.deal.price ? ' for ' + world.deal.price + ' platinum' : '')]));
    const rewards = new Map();
    for (const inv of world.invasions || []) for (const r of inv.rewards || []) { const n = kairosItemName(r.item); rewards.set(n, (rewards.get(n) || 0) + 1); }
    if (rewards.size) extra.push(chips('Invasion rewards', [...rewards.keys()].sort()));
    const tiers = { VoidT1: 'Lith', VoidT2: 'Meso', VoidT3: 'Neo', VoidT4: 'Axi', VoidT5: 'Requiem', VoidT6: 'Omnia' };
    const fis = Object.entries(world.fissures || {}).sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => { const hard = /Hard$/.test(k), t = k.replace(/Hard$/, ''); return n + ' ' + (tiers[t] || t) + (hard ? ' (Steel Path)' : ''); });
    if (fis.length) extra.push(chips('Void fissures open', fis));
    parts.push(el('section', { class: 'section' }, el('h2', {}, 'This week in the world'), cards, ...extra, plainDetails('kairos.weekTable', 'As a table', el('div', { class: 'table-wrap' }, table))));
    const prog = kairosProgressSection(world, now);
    if (prog) {
      parts.push(prog);
      how.push(el('p', { class: 'dim' }, 'In progress: from live game info' + (typeof accountMissions !== 'undefined' && accountMissions && accountMissions.length ? ', and your own invasion wins from the missions Lachesis recorded' : '') + '. Invasion rewards come by inbox once the invasion is decided, whoever wins. An alert is one mission, so its bar is time passed, not progress.'));
    }

    // ---------- Coming up ----------
    const ahead = K.upcoming(world, now, 6);
    // (Redesign, s57) A dated line: a date pill, then what happens.
    if (ahead.length) parts.push(el('section', { class: 'section' }, el('h2', {}, 'Coming up'),
      el('ol', { class: 'world-when' }, ...ahead.map(e => el('li', {},
        el('span', { class: 'world-when-date' }, el('b', {}, new Date(e.at).toLocaleDateString(PantheonFormat.locale(), { day: 'numeric', month: 'short' })), el('span', {}, kairosIn(e.at, now))),
        el('span', { class: 'world-when-text' }, el('b', {}, e.name), e.detail ? el('span', { class: 'dim' }, e.detail) : null)))),
      el('p', { class: 'dim' }, 'Predicted from the usual rotations, not announced by the game.')));
    if (ahead.length) how.push(el('p', { class: 'dim' }, 'Coming up: worked out from the rotations\' rules, six weeks ahead. The Archon Hunt goes Amar, Nira, Boreal. Baro Ki\'Teer comes every two weeks; his hour moves by one when the clocks change in North America.'));
  }

  // ---------- From the news (Huginn N-E) ----------
  if (typeof PantheonNews !== 'undefined' && typeof loadHuginn === 'function') {
    if (huginnData === null) loadHuginn().then(kairosRedraw);
    const sec = el('section', { class: 'section' }, el('h2', {}, 'From the news'));
    if (!huginnData) sec.append(el('p', { class: 'dim' }, huginnData === false && huginnProblem ? huginnProblem : 'Reading the news…'));
    else {
      const u = PantheonNews.upcomingNews(huginnData.posts, huginnData.status, now, 30);
      for (const w of u.watching) sec.append(el('p', {}, el('b', {}, 'Huginn is watching: '), PantheonNews.windowText(w, now) + '.'));
      const open = id => el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => { show('huginn'); huginnOpen(id); } }, 'Read');
      if (u.items.length) sec.append(el('div', { class: 'table-wrap' }, el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'When'), el('th', {}, 'What'), el('th', {}, ''), el('th', {}, '')),
        ...u.items.map(i => el('tr', {}, el('td', {}, (i.kind === 'announced' && !i.hasTime ? new Date(i.at).toLocaleDateString(PantheonFormat.locale(), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) + ' (day only)' : kairosWhen(i.at)) + ' · ' + kairosIn(i.at, now)),
          el('td', {}, i.name), el('td', {}, i.detail + (i.also ? ' (also in ' + i.also + PantheonFormat.word(i.also, ' other post)', ' other posts)') : '')), el('td', {}, i.post ? open(i.post) : ''))))));
      else sec.append(el('p', { class: 'dim' }, huginnData.status && huginnData.status.options && !huginnData.status.options.enabled ? 'News reading is off. Switch it on in Huginn\'s settings.' : 'No dates in the next 30 days in the news.'));
      how.push(el('p', { class: 'dim' }, 'From the news: the posts Huginn keeps. Dates and times DE writes in announcements, Workshops and update notes, the start and end of in-game news items, and the times Huginn checks the news closely. Posts you hid in Huginn are not used. Dates without a time are shown as the day only.'));
    }
    parts.push(sec);
  }
  // (s57) The 1999 calendar, drawn as the game's Pom-2 Calendar window (app/js/calendar.js), on its own sub-tab.
  if (typeof calendarWindow === 'function' && world) { try { const cal = calendarWindow(world, now); if (cal) parts.push(cal); } catch (e) { /* the calendar is left out */ } }
  // Plan 47: the Spiral Forecast (app/js/spiral-forecast.js), the Cave's offers for three months, on its own sub-tab.
  // (2026-12-19, page speed) Built when its sub-tab is drawn, not on every draw of Kairos (a month of Cave rolls:
  // some 70 ms of each draw): a stand-in the sub-tabs below build when shown.
  if (typeof spiralForecastWindow === 'function') parts.push({ lazyTab: 'spiral', build: () => { try { return spiralForecastWindow(world, now); } catch (e) { if (typeof console !== 'undefined') console.error(e); return null; } } });
  // (roadmap 29) The Guided path: what opens next for the account (app/js/guided-path.js), on its own sub-tab.
  if (typeof guidedPathSection === 'function') { try { parts.push(guidedPathSection()); } catch (e) { if (typeof console !== 'undefined') console.error(e); } }
  // Plan 22 (s48): the page's sections under five sub-tabs (the open one is remembered); what is above them (the
  // title and the notices) stays above.
  if (typeof subTabs === 'function') {
    const TAB = { 'Next': 'now', 'Shops this rotation': 'now', 'Duviri\'s Cave': 'spiral', 'For your goals': 'now', 'In progress': 'now', 'Checklist': 'checklist', 'Your week': 'week', 'Clocks': 'week', 'This week in the world': 'week', 'Coming up': 'ahead', 'Spiral Forecast': 'spiral', 'From the news': 'ahead', 'Your alerts': 'alerts', 'Phone alerts': 'alerts', '1999 calendar': 'calendar', 'Guided path': 'path' };
    const head = [], groups = { now: [], checklist: [], week: [], ahead: [], calendar: [], spiral: [], alerts: [], path: [] };
    for (const p of parts) {
      if (p && p.lazyTab) { groups[p.lazyTab].push(p); continue; }
      if (p && p.classList && p.classList.contains('today-hero')) { groups.now.push(p); continue; }   // the countdowns head the Now tab
      const h = p && p.tagName === 'SECTION' ? p.querySelector('h2') : null, g = h && TAB[h.textContent]; if (g) groups[g].push(p); else head.push(p);
    }
    // (bug hunt 6) a stand-in is built once for this draw of Kairos: clicking back to its sub-tab built the Spiral
    // Forecast again (some 70 ms a click)
    const or = (g, text) => () => { const got = groups[g].map(p => (p && p.lazyTab ? ('made' in p ? p.made : (p.made = p.build())) : p)).filter(Boolean); return got.length ? got : [el('p', { class: 'dim' }, text)]; };
    head.push(subTabs('kairos', [
      { id: 'now', label: 'Now', count: found.length || null, draw: or('now', 'Nothing is waiting right now.') },
      { id: 'checklist', label: 'Checklist', count: (list.left.day + list.left.week) || null, draw: or('checklist', 'The checklist is being read.') },
      { id: 'week', label: 'This week', draw: or('week', 'The clocks need live game info.') },
      // (2026-12-18) The game's own weekly and rotating screens, moved from Muninn (KAIROS_SCREENS above).
      { id: 'nightwave', label: 'Nightwave', draw: () => typeof nightwaveScreen === 'function' ? [nightwaveScreen(kairosRedraw)] : [] },
      // (s58, plan 39 D) The Dark Refractory: The Descendia's tower and The Perita Rebellion (app/js/refractory.js).
      { id: 'refractory', label: 'Dark Refractory', draw: () => typeof refractoryScreen === 'function' ? [refractoryScreen(kairosRedraw)] : [] },
      // (s58, plan 39) The Deep and Temporal Archimedea with this week's missions (app/js/archimedea.js).
      { id: 'archimedea', label: 'Archimedea', draw: () => typeof archimedeaScreen === 'function' ? [archimedeaScreen(kairosRedraw), ...(typeof archimedeaBelow === 'function' ? archimedeaBelow(kairosRedraw) : [])] : [] },
      { id: 'helminth', label: 'Helminth', draw: kairosHelminthTab },
      { id: 'ahead', label: 'Coming up', draw: or('ahead', 'Nothing is known about the weeks ahead without live game info.') },
      { id: 'calendar', label: '1999 calendar', draw: or('calendar', 'The 1999 calendar needs live game info.') },
      { id: 'path', label: 'Guided path', draw: or('path', 'The unlock table could not be read.') },
      { id: 'spiral', label: 'Spiral Forecast', draw: or('spiral', 'The Spiral Forecast needs your account (an AlecaFrame copy) and the game data.') },
      { id: 'alerts', label: 'Alerts', draw: or('alerts', 'Your alerts are being read.') }]));
    parts.length = 0;
    parts.push(...head);
  } else for (let i = 0; i < parts.length; i++) if (parts[i] && parts[i].lazyTab) parts[i] = parts[i].build();   // no sub-tabs: built here
  parts.push(plainDetails('kairos.how', 'How we worked it out', ...how));
  return parts;
}
