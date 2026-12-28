// Heimdall: the live companion (plan 46, phase C1, s59). What the game is doing right now, read from EE.log as the
// game writes it (the helper follows the log every half second: helper/Pantheon.Live.psm1). Meant for a second
// monitor beside the game: the activity, squad, objective, fissure, bosses, Black Rain and a timeline of events.
// The page asks the helper once a second while it is open and stops asking when another page is shown. (0.1.89) It
// keeps asking while Pantheon is seen beside the game (another program in front, as on a second monitor), and sleeps
// while Pantheon is minimised or wholly covered, asking once at once when it is seen again (PantheonActive).
'use strict';

let heimdallData = null, heimdallProblem = null, heimdallTimer = null, heimdallSig = '', heimdallMatch = null;
let heimdallMatchFor = null;   // the drop index heimdallMatch was made from

function heimdallStart() {
  if (heimdallTimer) return;
  // The wiki's enemy table, for the bosses' health (loaded once; main.js keeps it).
  if (typeof loadWiki === 'function' && (typeof wiki === 'undefined' || !wiki)) loadWiki().then(() => { heimdallSig = ''; heimdallMatch = null; }).catch(() => {});
  // The drop tables, for what the mission's enemies can drop (main.js reads them when a page first needs them).
  if (typeof loadDrops === 'function' && (typeof dropIndex === 'undefined' || !dropIndex)) loadDrops().then(() => { heimdallSig = ''; heimdallMatch = null; }).catch(() => {});
  heimdallTimer = PantheonActive.every(1000, heimdallTick, { whenAway: 'run', whenHidden: 'pause', page: 'heimdall' });
  heimdallTick();
}
// One look at the live mission, once a second while Heimdall is open. (Bug hunt 2026-12-17, BH-001) A look waits for
// the one before it, and an answer that comes back after Heimdall was left draws nothing. Before, looks piled up while
// the helper was busy (it answers one request at a time), and each late answer put Heimdall back on the screen over
// the page opened since. ask: the request (api by default; the tests give their own).
// (2026-12-19, resilience) While the helper does not answer, the looks back off: 5 s, then 15 s, then every minute,
// and the page says live data is paused (with Try again); the first answer goes back to once a second. The running
// times on the page still move each second in between.
let heimdallAsking = false;
const HEIMDALL_BACKOFF = [5000, 15000, 60000];
let heimdallMiss = { count: 0, nextAt: 0 };
async function heimdallTick(ask) {
  if (current !== 'heimdall') { if (heimdallTimer) heimdallTimer.stop(); heimdallTimer = null; return; }
  if (heimdallAsking) return;
  if (heimdallMiss.nextAt && Date.now() < heimdallMiss.nextAt) { heimdallClockTick(); return; }
  heimdallAsking = true;
  let data = heimdallData, problem = null;
  try { data = await (ask || api)('/api/live'); heimdallMiss = { count: 0, nextAt: 0 }; }
  catch (e) {
    problem = 'Live data paused: Pantheon\'s helper isn\'t answering.';
    const n = heimdallMiss.count + 1;
    heimdallMiss = { count: n, nextAt: Date.now() + HEIMDALL_BACKOFF[Math.min(n, HEIMDALL_BACKOFF.length) - 1] };
  }
  finally { heimdallAsking = false; }
  if (current !== 'heimdall') return;
  heimdallData = data; heimdallProblem = problem;
  // (2026-12-18, the owner: "the Heimdall page keeps flashing every second") The page is drawn again only when what the
  // helper said changed; each second in between only the times that run (heimdall-tick) are written again.
  const sig = heimdallSigOf(heimdallData) + '|' + heimdallProblem;
  if (sig !== heimdallSig) { heimdallSig = sig; heimdallRedraw(); }
  else heimdallClockTick();
}

// (0.1.89, page costs C) What tells a change. The time of the log's last line moves with every line the game writes
// (each second while it runs), but the page shows it only once the game has stopped writing (the end of a stay): while
// it writes, that time is left out, so a second with nothing new draws nothing again.
function heimdallSigOf(data) {
  const live = data && data.live;
  if (!live || live.writing === false) return JSON.stringify(data);
  return JSON.stringify(data, function (k, v) { return k === 'lastLineMs' && this === live ? undefined : v; });
}

// (2026-12-18) A part of the page that runs with the clock: fn(now) gives its text (or a node, or nothing: then it is
// hidden). It is written again every second in place (heimdallClockTick), as Ebisu's .ebisu-until times are, so the
// page around it is not drawn again. A render passes { timed: fn, now } where it would pass the text.
function heimdallTimed(tag, cls, part, empty) {
  const node = el(tag, { class: cls + ' heimdall-tick' });
  node.heimdallAt = part.timed; node.heimdallEmpty = empty;
  heimdallFill(node, part.now);
  return node;
}
function heimdallFill(node, now) {
  let v = node.heimdallAt(now);
  if ((v == null || v === '') && node.heimdallEmpty != null) v = node.heimdallEmpty;
  const hide = v == null || v === '' || v === false;
  if (node.hidden !== hide) node.hidden = hide;
  if (hide) return;
  if (typeof v !== 'object') { v = String(v); if (node.textContent !== v || node.firstElementChild) node.textContent = v; }
  else if (node.childNodes.length !== 1 || !node.firstElementChild || node.firstElementChild.outerHTML !== v.outerHTML) node.replaceChildren(v);
}
// Every running time on the page, written again for now (root: the page; the tests give their own).
function heimdallClockTick(root, now) {
  root = root || document.getElementById('main');
  if (!root) return;
  now = now == null ? Date.now() : now;
  for (const n of root.querySelectorAll('.heimdall-tick')) if (typeof n.heimdallAt === 'function') heimdallFill(n, now);
}
// New data: drawn again into the page already there, keeping every node whose tag and attributes are the same (only its
// text changes), so the scroll, a hover, an open list and the switches stay as they are. The first drawing (or Heimdall
// in another window) goes through show().
function heimdallRedraw() {
  const main = document.getElementById('main');
  if (!main || main.dataset.view !== 'heimdall' || !main.childNodes.length) { show('heimdall'); return; }
  heimdallMorph(main, pageNodes(renderHeimdall()));
}
function heimdallSameShell(o, n) {
  if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || o.namespaceURI !== n.namespaceURI) return false;
  if (o.nodeType !== 1) return true;
  const attrs = x => [...x.attributes].filter(a => a.name !== 'hidden').map(a => a.name + '=' + a.value).sort().join('\n');
  return attrs(o) === attrs(n);
}
function heimdallMorph(parent, nodes) {
  if (nodes.length && nodes.every(n => n.heimdallKey != null)) { heimdallMorphKeyed(parent, nodes); return; }
  const old = [...parent.childNodes];
  nodes.forEach((n, i) => {
    const o = old[i];
    if (!o) parent.append(n);
    else if (!heimdallSameShell(o, n)) parent.replaceChild(n, o);
    else heimdallMorphInto(o, n);
  });
  for (let i = nodes.length; i < old.length; i++) old[i].remove();
}
// o (already on the page, same tag and attributes as n) takes n's text, values and running times.
function heimdallMorphInto(o, n) {
  if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; }
  else if (typeof n.heimdallAt === 'function') { o.heimdallAt = n.heimdallAt; o.heimdallEmpty = n.heimdallEmpty; heimdallMorph(o, [...n.childNodes]); o.hidden = n.hidden; }
  else {
    // A switch or a list keeps what the player set unless the new drawing says otherwise.
    if ('checked' in n && o.checked !== n.checked) o.checked = n.checked;
    if (n.tagName === 'SELECT' && o.value !== n.value) o.value = n.value;
    heimdallMorph(o, [...n.childNodes]);
  }
}
// (0.1.89, page costs C) Rows that carry a key (heimdallKey: an event's id, a trade's time and words) are matched by
// it, not by their place: a new line at the top of "What happened" is one row put in, and the rows below it stay as
// they are. Matched by place, each new line wrote every cell below it again (about 2,000 text changes a minute, and the
// page's style and layout worked out again for each, while the log is read or a mission runs).
function heimdallMorphKeyed(parent, nodes) {
  const byKey = new Map();
  for (const o of parent.childNodes) if (o.heimdallKey != null && !byKey.has(o.heimdallKey)) byKey.set(o.heimdallKey, o);
  let at = parent.firstChild;
  for (const n of nodes) {
    const o = byKey.get(n.heimdallKey);
    let put = n;
    if (o && heimdallSameShell(o, n)) { byKey.delete(n.heimdallKey); heimdallMorphInto(o, n); put = o; }
    if (put === at) at = at.nextSibling;
    else parent.insertBefore(put, at);
  }
  while (at) { const next = at.nextSibling; at.remove(); at = next; }
}
function heimdallKeyed(node, key) { node.heimdallKey = String(key); return node; }

// (2026-12-12) The enemies the mission made (every creature, by type, from the host's log) and what they can drop,
// lowest chance first: the drop tables' chance per kill, and if every one of them were killed, how many to expect
// and the chance of at least one. Companions and mounts are counted apart. Bosses come from the boss list by name.
function heimdallPct(p) { return p >= 99.5 && p < 100 ? '>99%' : p >= 10 ? p.toFixed(0) + '%' : p >= 1 ? p.toFixed(1) + '%' : p >= 0.1 ? p.toFixed(2) + '%' : p.toFixed(3) + '%'; }
// (2026-12-12) Kuva siphons in a Kuva Survival: started, finished, destroyed, running now.
// (2026-12-23) An Archimedea chain's mission: "Mission 2 of 3: Mirror Defense, Elite. Deviation: Eroding Senses. Risks:
// ...", the mode and the names from PantheonArchimedea. Elite or Normal only when the helper's reader could tell; else
// nothing is said of it.
function heimdallArchimedeaLine(a) {
  const ar = a && a.archimedea;
  if (!ar || !ar.n) return null;
  const P = typeof PantheonArchimedea !== 'undefined' ? PantheonArchimedea : null;
  const mode = P && a.missionType ? P.modeName(ar.kind, a.missionType).name : '';
  const level = ar.elite === true ? 'Elite' : ar.elite === false ? 'Normal' : '';
  const name = c => (P ? P.condition(c).name : c);
  return 'Mission ' + ar.n + ' of ' + (ar.of || 3) + (mode || level ? ': ' + [mode, level].filter(Boolean).join(', ') : '') +
    (ar.deviation ? '. Deviation: ' + name(ar.deviation) : '') + ((ar.risks || []).length ? '. Risks: ' + ar.risks.map(name).join(', ') : '');
}

function heimdallSiphons(s, health) {
  // health (live only): the running siphons' health read from the objective panel, oldest first.
  const run = Math.max(0, s.started - s.done - s.lost);
  const hp = (health || []).map(h => h.pct == null ? 'not read yet' : h.pct + '%');
  return 'Kuva siphons: ' + s.started + ' started, ' + s.done + ' finished, ' + s.lost + ' destroyed' + (run ? ', ' + run + ' running' : '') +
    (hp.length ? ' (health ' + hp.join(', ') + ')' : '');
}
function heimdallEnemies(a) {
  // The bosses are among the creatures by type (the Hokra brothers as lettered Esoptrolysts), so not added again by name.
  return enemyDropParts((a.enemies || []).slice(), { live: true, info: a.enemyInfo });
}

// The drop tables and the wiki's enemies joined once (enemies.js); loads them when missing and calls back when ready.
function enemyMatcher(onReady) {
  const drops = typeof dropIndex !== 'undefined' ? dropIndex : null, w = typeof wiki !== 'undefined' ? wiki : null;
  if (heimdallMatchFor !== drops) heimdallMatch = null;   // (another build's tables, or read again)
  if (!heimdallMatch && drops && w && w.enemies && typeof PantheonEnemies !== 'undefined') { heimdallMatch = PantheonEnemies.matcher(w.enemies, drops); heimdallMatchFor = drops; }
  if (!heimdallMatch && onReady && !enemyMatcher.loading) {
    enemyMatcher.loading = true;
    Promise.all([typeof loadWiki === 'function' && !w ? loadWiki() : null, typeof loadDrops === 'function' && !drops ? loadDrops() : null])
      .then(() => { enemyMatcher.loading = false; if (enemyMatcher(null)) onReady(); }, () => { enemyMatcher.loading = false; });
  }
  return heimdallMatch;
}

// (Index plan step 8) One enemy's drops as a table, the same for Mímir's enemy page (renderItemDetail) and the rows
// Lachesis counts from (PantheonEnemies.dropsFor over enemyMatcher's drop tables). Each item opens its own page.
function enemyDropTable(drops) {
  return el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Item'), el('th', {}, 'Per kill'), el('th', {}, 'Kind')),
    ...drops.map(d => {
      const row = typeof itemPageRow === 'function' ? itemPageRow('', d.item) : null;
      return el('tr', {}, el('td', {}, typeof itemPageName === 'function' ? itemPageName(row ? row.id : '', d.item, 's') : d.item), el('td', {}, heimdallPct(d.chance)),
        el('td', { class: 'dim' }, row ? (/^Customs$/.test(row.category) ? 'Cosmetic' : String(row.category)) : ''));
    }));
}

// A mission's creatures ([{ kind, count }], or { kind: count } as a mission record keeps them) as two tables: the
// enemies made and what they can drop, rarest first. opts: live (Heimdall: "so far"), h ('h2' or 'h3'), onReady.
function enemyDropParts(creatures, opts) {
  opts = opts || {};
  const list = Array.isArray(creatures) ? creatures.slice() : Object.entries(creatures || {}).map(([kind, count]) => ({ kind, count })).sort((x, y) => y.count - x.count || x.kind.localeCompare(y.kind));
  if (!list.length || typeof PantheonEnemies === 'undefined') return [];
  const h = opts.h || 'h2', so = opts.live ? ' so far' : '';
  const match = enemyMatcher(opts.onReady || null);
  // opts.info: a Defense mission's own names, Eximus and levels by type (its wave script names each creature it queues).
  const r = PantheonEnemies.expectDrops(list, match, opts.info || null, match ? match.byName : null);
  const lv = e => e.levelMin == null ? '' : e.levelMin === e.levelMax ? String(e.levelMin) : e.levelMin + '–' + e.levelMax;
  const hasInfo = r.enemies.some(e => e.levelMin != null);
  const total = r.enemies.reduce((n, e) => n + e.count, 0), others = r.others.reduce((n, e) => n + e.count, 0);
  const HOW = { type: 'the wiki\'s own type', family: 'same family', base: 'its base type', word: 'by name only', name: 'boss, by name', alias: 'a name Pantheon knows for it', drowner: 'a Fornax Drowner', words: 'not named yet: read from its type', game: 'the game\'s own name' };
  const label = e => e.kind.startsWith('name:') ? e.kind.slice(5) : e.kind;
  const out = [el(h, {}, 'Enemies in this mission'),
    el('p', { class: 'dim' }, total.toLocaleString() + ' enemies made' + so + (others ? ', and ' + others.toLocaleString() + ' companions, mounts and decoys' : '') +
      '. The game writes every creature it makes in the host\'s log, so when someone else hosts, fewer may show. Made is not killed: drops below assume every one is killed.' +
      (hasInfo ? ' Eximus and levels are what the wave script wrote as it sent each one in.' : '')),
    el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Made'), el('th', {}, 'Enemy'), ...(hasInfo ? [el('th', {}, 'Eximus'), el('th', {}, 'Level')] : []), el('th', {}, 'Type in the log')),
      ...r.enemies.map(e => el('tr', {}, el('td', {}, e.count.toLocaleString()), el('td', {}, !e.name ? el('span', { class: 'dim' }, '…') : e.how === 'words' ? el('span', { class: 'dim' }, e.name) : e.name),
        ...(hasInfo ? [el('td', {}, e.eximus ? e.eximus.toLocaleString() : ''), el('td', {}, lv(e))] : []),
        el('td', { class: 'dim' }, label(e) + (e.how ? ' (' + HOW[e.how] + (e.variant ? ', ' + e.variant : '') + (match && !e.drops.length ? '; no drops in the drop tables' : '') + ')' : '')))))];
  if (!match) { out.push(el('p', { class: 'dim' }, 'Loading the drop tables…')); return out; }
  if (!r.items.length) return out;
  out.push(el(h, {}, 'What they can drop'),
    el('p', { class: 'dim' }, 'Rarest first. The chance per kill is the drop tables\' (before boosters); the rest is if every enemy made' + so + ' is killed. "Region Resource" is the planet\'s own resource.'),
    el('table', { class: 'data' }, el('tr', {}, el('th', {}, 'Per kill'), el('th', {}, 'Item'), el('th', {}, 'Expected'), el('th', {}, 'At least one'), el('th', {}, 'From')),
      ...r.items.map(i => el('tr', {}, el('td', {}, heimdallPct(i.chance)), el('td', {}, typeof itemPageName === 'function' ? itemPageName('', i.item, 's') : i.item),
        el('td', {}, i.expected >= 10 ? Math.round(i.expected).toLocaleString() : i.expected.toFixed(2)), el('td', {}, heimdallPct(i.atLeastOne * 100)),
        el('td', { class: 'dim' }, i.from.join(', '))))));
  return out;
}

// (s59) The boss bar the screen reader saw, against the log's times: when it showed and went, how long it was on
// screen (a boss out of reach has no bar), and the rate over that time only.
function heimdallBarLine(b, r) {
  const bar = b.bar;
  if (!bar) return '';
  // "showed 0:02 before the log's spawn", "went with the log's kill" (within a second).
  const rel = (verb, ms, what) => ms == null ? null : verb + (Math.abs(ms) < 1000 ? ' with ' : ' ' + heimdallSpan(Math.abs(ms)) + (ms < 0 ? ' before ' : ' after ')) + 'the log\'s ' + what;
  const parts = [rel('showed', bar.shownAfterSpawnMs, 'spawn'), bar.goneAt ? rel('went', bar.goneAfterKillMs, 'kill') : null].filter(Boolean);
  const on = bar.onScreenMs > 0 ? 'on screen ' + heimdallSpan(bar.onScreenMs) + (bar.goneAt ? '' : ' so far') + (b.killedAt ? ' of ' + heimdallSpan(b.killedAt - b.spawnedAt - (b.pausedMs || 0)) : '') + (bar.spans > 1 ? ' (' + bar.spans + ' times)' : '') : null;
  const fill = !b.killedAt && bar.fill != null ? (bar.greyNow ? 'can\'t be hurt now, ' : '') + Math.round(bar.fill * 100) + '% left' + (bar.shield > 0 ? ', shield ' + Math.round(bar.shield * 100) + '%' : '') : null;
  const grey = bar.greyMs >= 1000 ? 'could not be hurt for ' + heimdallSpan(bar.greyMs) : null;
  const rate = r && bar.onScreenMs > 1000 && b.killedAt ? heimdallBig(r.pool / (bar.onScreenMs / 1000)) + ' a second while on screen' : null;
  return ' · bar ' + [parts.join(', '), on, fill, grey, rate].filter(Boolean).join('; ');
}
// 1,234,567 as 1.23M; 45,600 as 45.6k.
function heimdallBig(n) {
  const v = Math.abs(n);
  if (v >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (v >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (v >= 1e4) return (n / 1e3).toFixed(1) + 'k';
  return Math.round(n).toLocaleString();
}
// What the boss figures mean, and the bosses Pantheon has no numbers for.
function heimdallBossNote(bosses, steelPath) {
  if (!bosses.some(b => b.killedAt)) return null;
  const known = typeof PantheonLiveBosses !== 'undefined' && typeof wiki !== 'undefined' && wiki ? bosses.filter(b => PantheonLiveBosses.bossRate(wiki.enemies, b, steelPath)) : [];
  if (!known.length) return 'No health figures yet: the wiki has no numbers for ' + [...new Set(bosses.map(b => b.name.startsWith('Hokra') ? 'the Hokra Brothers' : b.name))].join(', ') + '.';
  return 'A second: the health the whole squad took off it, the time it was out of reach and its armour included, so a floor, not your damage.';
}
function heimdallFeed(list, tradeTable) {
  return heimdallNewestFirst(tradeTable ? (list || []).filter(e => e.kind !== 'trade' && e.kind !== 'purchase') : list);
}
function heimdallNewestFirst(list) {
  return (list || []).map((e, i) => [e, i]).sort((a, b) => (Number(b[0].at) || 0) - (Number(a[0].at) || 0) || b[1] - a[1]).map(x => x[0]);
}
function heimdallClock(ms) { return ms ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
// (2026-12-19, polish pass 4) A length in words where it stands alone: "1 min 20 s", "12 min", "1 h 5 min", "45 s".
// "Stayed 1:20" read as a clock time. heimdallSpan's "1:20" stays where the clock form is plain (beside a timer).
function heimdallSpanWords(ms) {
  if (ms == null || ms < 0) return '';
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  if (h) return h + ' h' + (m ? ' ' + m + ' min' : '');
  if (m) return m + ' min' + (r && m < 10 ? ' ' + r + ' s' : '');
  return r + ' s';
}
function heimdallSpan(ms) {
  if (ms == null || ms < 0) return '';
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
}
// (2026-12-12) An endless mission's reward stop: who chose to go on or leave, and what the squad decided.
function heimdallVote(v, n) {
  if (!v || !v.choices || !v.choices.length) return null;
  const each = v.choices.map(c => c.who + ' ' + (c.who === 'You' ? (c.stay ? 'stay' : 'leave') : (c.stay ? 'stays' : 'leaves'))).join(', ');
  const end = v.result === 'leave' ? ': the squad leaves' : v.result === 'continue' ? (v.hostOn ? ': you go on' : ': the squad goes on') : ' (still choosing)';
  return 'Reward stop ' + (n || 1) + ' at ' + heimdallClock(v.at) + ': ' + each + end;
}

// (2026-12-28) What was said on the radio in a mission: a table of when, and who about what. from: the mission's start, for the
// times; a line the player picked (Your alerts) is marked. The spoken words stand under a line where this PC has learned them.
function radioTable(lines, from) {
  const rows = [];
  // (the same line several times running, as "A heavy enemy is near" often is, is one row with its count)
  for (const l of (lines || []).slice().sort((a, b) => a.at - b.at)) { const was = rows[rows.length - 1]; if (was && was.text === l.text) { was.times++; was.told = was.told || l.told; } else rows.push(Object.assign({ times: 1 }, l)); }
  return el('table', { class: 'data radio-lines' }, el('tr', {}, el('th', {}, 'Into the mission'), el('th', {}, 'What was said')),
    ...rows.map((l, i) => heimdallKeyed(el('tr', { class: l.told ? 'live-notify' : '' }, el('td', { class: 'dim', title: heimdallClock(l.at) }, from && l.at >= from ? heimdallSpan(l.at - from) : heimdallClock(l.at)),
      el('td', {}, l.text + (l.times > 1 ? ' (\u00d7' + l.times + ')' : ''), l.words ? el('div', { class: 'dim' }, '\u201c' + l.words + '\u201d') : null)), l.at + '|' + l.text + '|' + i)));
}
const RADIO_NOTE = 'From the codes in the game\'s log: who spoke and about what, not the words. Some lines the log names are never spoken, and what your companion, your Warframe or people in hubs say isn\'t in it.';
function heimdallRadio(a) {
  const lines = a && a.radio || [];
  if (!lines.length) return [];
  const newest = lines.slice().sort((x, y) => y.at - x.at)[0];
  return [el('h2', {}, 'On the radio'), el('p', {}, el('strong', {}, newest.text), ' ', el('span', { class: 'dim' }, heimdallClock(newest.at))),
    plainDetails('heimdall.radio', 'All ' + PantheonFormat.plural(lines.length, 'line') + ' of this mission' + (lines.length >= 80 ? ' (the newest 80)' : ''), radioTable(lines, a.startedAt), el('p', { class: 'dim' }, RADIO_NOTE))];
}

// A Netracell's next drone phase, by the power at which the game says it comes ("drones at 68"); null when both are past.
function heimdallNextDrones(d) {
  const next = (d.dronesAtPower || [])[d.dronePhases || 0];
  return next && next > (d.power || 0) ? 'drones at ' + next : null;
}
function heimdallCard(title, value, ...notes) {
  // A value or note may run with the clock: { timed: now => text, now } (heimdallTimed).
  const timed = v => v && typeof v === 'object' && typeof v.timed === 'function';
  return el('div', { class: 'card' }, el('h2', {}, title),
    timed(value) ? heimdallTimed('div', 'value', value, '—') : el('div', { class: 'value' }, value == null || value === '' ? '—' : value),
    ...notes.filter(n => n).map(n => timed(n) ? heimdallTimed('div', 'note', n) : el('div', { class: 'note' }, n)));
}

const HEIMDALL_STATES = { loading: 'Loading in', playing: 'In progress', ended: 'Over' };

// (s59) Where a mission is, in words: the node's name from the game data ("Racket (FORNAX)" for "TauNode120"), and the
// mission type when the name does not already say it. Without the game data, the type and the node as written.
function heimdallWhere(a) {
  let type = a.missionType ? a.missionType.replace(/^MT_/, '').replace(/_/g, ' ').toLowerCase() : '', place = a.node || '';
  try { if (a.missionType && typeof missionTypeLabel === 'function') type = missionTypeLabel(a.missionType) || type; } catch (e) { /* the game data is not loaded yet */ }
  try { if (a.node && typeof placeLabel === 'function') place = placeLabel({ node: a.node }) || place; } catch (e) { /* the same */ }
  return [type && !place.toLowerCase().includes(type.toLowerCase()) ? type : null, place].filter(Boolean).join(' · ');
}
// (s59) What an attacker used, as the log names it ("TscSoldatoQuadPistols"), in words ("pistols"); its
// body ("TscEsoptrolystSuitC") is no weapon and gives none. The helper words its event lines the same way.
function heimdallWeapon(w) { return PantheonLabels.weapon(w); }
// (s59) The challenges of a mission as the log tells them: each step the game's pop-up showed (Fornax node challenges,
// Nightwave), each one finished, and a bounty's own challenge. The log gives no counts or targets, so none are shown.
// totals (optional): { counts: { CasinoNodeBChallenge: 350, ... }, at: ms } from the account file, whose count is as of
// its last read (it may be before this mission), told as such.
function heimdallChallengeLines(a, totals, now) {
  now = now == null ? Date.now() : now;
  const list = a.challenges || [], lines = [], counts = (totals && totals.counts) || {};
  // (s59) With the Ante screen's target (c.target, from the helper), the count reads as the screen does: "40/100".
  const total = (key, target) => {
    if (!key || !Object.prototype.hasOwnProperty.call(counts, key)) return '';
    const n = Number(counts[key]);
    return ' · ' + (target ? n.toLocaleString() + '/' + Number(target).toLocaleString() : n.toLocaleString() + ' in all') + (totals.at ? ' at the account read of ' + heimdallClock(totals.at) : ' at the last account read');
  };
  // (2026-12-13) A timed bounty: its time left while it runs.
  const jobLeft = j => {
    if (!j.limit || j.doneAt || j.failedAt || !j.clockFrom) return '';
    const s = Math.max(0, Math.ceil(j.limit - (now - j.clockFrom) / 1000));
    return ', ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' left';
  };
  if (a.job) lines.push('Bounty: ' + a.job.name + (a.job.doneAt ? ', done' : a.job.failedAt ? ', failed' : ', not done yet' + jobLeft(a.job)) + total(a.job.key));
  for (const c of list) {
    const steps = c.steps ? c.steps + (c.steps === 1 ? ' step' : ' steps') : '';
    lines.push(c.name + ' · ' + (c.doneAt ? 'complete' + (steps ? ' (' + steps + ' this mission)' : '') : steps + ' reached') + total(c.key, c.target));
  }
  const done = list.filter(c => c.doneAt).length + (a.job && a.job.doneAt ? 1 : 0), steps = list.reduce((n, c) => n + (c.steps || 0), 0);
  const value = [done ? done + ' complete' : '', steps ? steps + (steps === 1 ? ' step' : ' steps') + ' reached' : ''].filter(Boolean).join(' · ') || 'In progress';
  return { value, lines };
}
function heimdallChallengeCard(a, now) {
  now = now == null ? Date.now() : now;
  if (a.kind !== 'mission' || (!(a.challenges || []).length && !a.job)) return null;
  let totals = null;
  try {
    if (typeof account !== 'undefined' && account && account.challenges) {
      const meta = typeof currentAccountMeta === 'function' ? currentAccountMeta() : null;
      totals = { counts: account.challenges, at: meta && meta.importedAt ? Number(meta.importedAt) || Date.parse(meta.importedAt) || null : null };
    }
  } catch (e) { totals = null; }
  const c = heimdallChallengeLines(a, totals, now);
  // A timed bounty's line (the first) counts down with the clock.
  const running = a.job && a.job.limit && !a.job.doneAt && !a.job.failedAt && a.job.clockFrom;
  return heimdallCard('Challenges', c.value, ...c.lines.map((l, i) => running && i === 0 ? { timed: t => heimdallChallengeLines(a, totals, heimdallHeld(a, t)).lines[0], now } : l));
}
const heimdallHeld = (a, t) => (a.pausedAt && !a.endedAt ? Math.min(t, a.pausedAt) : t);
function heimdallActivityCards(a, now, live) {
  const cards = [];
  // A closed game's activity ends at the log's last line, not now.
  // (2026-12-18) A part that runs with the clock is given as one of these: drawn for now, and written again each second.
  // (2026-12-27) While the pause menu holds a mission played alone, its clocks stand still (a.pausedAt); from what the
  // helper sends the stays before are taken out already.
  const held = t => heimdallHeld(a, t);
  now = held(now);
  const timed = fn => ({ timed: t => fn(held(t)), now });
  const until = a.endedAt || (live.writing === false && live.lastLineMs ? live.lastLineMs : now);
  const ran = a.startedAt ? until - a.startedAt : null;
  const ranText = t => {
    const end = a.endedAt || (live.writing === false && live.lastLineMs ? live.lastLineMs : t);
    return a.startedAt ? (end !== t ? (a.endedAt ? 'Lasted ' : 'Stayed ') : 'Running for ') + heimdallSpanWords(end - a.startedAt - (a.pausedMs || 0)) : null;
  };
  const where = a.kind === 'hub' ? 'In a hub' : heimdallWhere(a);
  // A mission the log gave no name for is named by its node ("TauNode125"): its place in words stands for the name.
  const unnamed = a.kind !== 'hub' && a.node && a.name === a.node;
  cards.push(heimdallCard(a.kind === 'hub' ? 'Where you are' : 'Mission', unnamed ? where : PantheonLabels.mission(a.name), unnamed ? null : where,
    a.kind === 'mission' ? [HEIMDALL_STATES[a.state] || a.state, a.outcome ? (a.state === 'ended' ? a.outcome : 'so far ' + a.outcome) : null, a.steelPath ? 'Steel Path' : null, a.pausedAt && !a.endedAt ? 'paused' : null].filter(Boolean).join(' · ') : null,
    ran == null ? null : until !== now ? ranText(now) : timed(ranText)));
  // C2: each player's downs (revived or not) beside their name; who left.
  const downs = a.downs || [], self = live.self;
  const who = n => (self && n === self ? 'You' : n);
  const playerLine = n => {
    const mine = downs.filter(d => d.what === 'player' && d.who === n);
    const down = mine.filter(d => d.how === 'downed').length, killed = mine.filter(d => d.how === 'killed').length, now = a.state !== 'ended' && mine.some(d => d.how === 'downed' && !d.revivedAt);
    // (2026-12-13) The player's Warframe, when the log names it.
    const frame = (a.frames || {})[n];
    const bits = [frame || null, down ? down + (down === 1 ? ' down' : ' downs') : null, killed ? killed + ' killed' : null, now ? 'DOWN NOW' : null, (a.left || []).includes(n) ? 'left' : null].filter(Boolean);
    // (s59) Reactant in a fissure, read from the screen: yours from the panel's ring, teammates' from the squad panel.
    const rx = a.reactant ? (self && n === self ? a.reactant.own : ((a.reactant.mates || []).find(m => m.name === n) || {}).value) : null;
    if (rx !== null && rx !== undefined) bits.unshift('reactant ' + rx + '/10');
    return who(n) + (bits.length ? ' · ' + bits.join(', ') : '');
  };
  // (2026-12-12, the owner's Incursion: one left and another took the place) The squad now, without those who left.
  const inSquad = a.squad ? a.squad - (a.left || []).length : 0;
  cards.push(heimdallCard('Squad', a.squad ? String(inSquad) + (inSquad === 1 ? ' player' : ' players') + (inSquad !== a.squad ? ' (' + a.squad + ' in all)' : '') : null, ...(a.players || []).map(playerLine),
    downs.some(d => d.what === 'unknown') ? 'Down, a player or a companion (the log does not say): ' + downs.filter(d => d.what === 'unknown').length : null,
    a.migrations ? a.migrations + (a.migrations === 1 ? ' host migration' : ' host migrations') : null,
    heimdallVote(a.vote, a.votes)));
  const pets = downs.filter(d => d.what === 'companion');
  if (pets.length || a.companionDeaths) {
    const named = pets.map(d => /Avatar\d+$/.test(d.who) ? 'Companion' : d.who);
    const names = [...new Set(named)];
    cards.push(heimdallCard('Companions', names.join(', ') || 'Companion',
      // (2026-12-25) Yours and each squad mate's apart, as far as the log ties a companion to its owner.
      ...[...new Set(pets.map(d => d.owner || ''))].sort((x, y) => (y === self) - (x === self) || (x === '') - (y === '')).map(o => {
        const his = pets.filter(d => (d.owner || '') === o), fell = his.filter(d => d.how === 'downed').length;
        const count = PantheonFormat.plural(fell, 'down') + ', ' + his.filter(d => d.how === 'downed' && d.revivedAt).length + ' back up';
        return o ? (o === self ? 'Yours: ' : o + '\u2019s: ') + count : pets.some(d => d.owner) ? 'Not known whose: ' + count : count;
      }),
      a.companionDeaths ? a.companionDeaths + (a.companionDeaths === 1 ? ' death' : ' deaths') : null,
      a.state !== 'ended' && pets.some(d => d.how === 'downed' && !d.revivedAt) ? 'Down now' : null));
  }
  const lastDown = downs.filter(d => d.what === 'player').slice(-1)[0];
  // (2026-12-25) Second Chance's clock. A rescue can still come after it, so it is "about", and never counts below 0.
  const chance = lastDown && lastDown.chance && !lastDown.revivedAt && a.state !== 'ended' ? lastDown.chance : null;
  const chanceLine = !chance ? null : chance.failedAt ? 'Second Chance ran out: bleeding out' : timed(now => {
    const left = chance.at + 1000 * chance.seconds - now;
    return left > 0 ? 'Second Chance: about ' + Math.ceil(left / 1000) + ' s left' : 'Second Chance: may run out any moment';
  });
  if (lastDown) cards.push(heimdallCard('Last down', who(lastDown.who) + (lastDown.how === 'killed' ? ' (killed)' : ''), chanceLine,
    [lastDown.level ? 'level ' + lastDown.level : null, lastDown.by || null, heimdallWeapon(lastDown.with) ? '(with ' + heimdallWeapon(lastDown.with) + ')' : null].filter(Boolean).join(' ') || null,
    heimdallClock(lastDown.at) + (lastDown.revivedAt ? ' · back up after ' + heimdallSpan(lastDown.revivedAt - lastDown.at) : ''),
    a.secondChances ? 'Second Chance used ' + a.secondChances + (a.secondChances === 1 ? ' time' : ' times') : null));
  if (a.kind === 'mission') {
    const o = a.objective || {};
    let value = null, note = null;
    let extra = null;
    const ended = a.state === 'ended';
    if (o.mode === 'survival') {
      // (2026-12-18) The survival clock, the next reward and the storm run with the clock: worked out for each second.
      const survival = now => {
        const until = ended && a.endedAt ? a.endedAt : now;
        let value = null, note = null, extra = null;
        // (s59) The survival clock starts when the game says ENDLESS; a reward comes every 5 minutes of it.
        const clock = o.clockAt ? until - o.clockAt : 0;
        value = clock ? heimdallSpan(clock) : o.tier ? 'Reward ' + o.tier : 'Surviving';
        // (2026-12-12) A sandstorm round ends about every 4 min 50 s (the owner's Ooid run: 276 to 307 s), counted from the last.
        const sd = o.detail || {}, nextRound = sd.sandstorm && sd.roundAt && !ended ? Math.max(0, sd.roundAt + 290000 - now) : null;
        note = (o.tier ? (sd.sandstorm ? 'Round ' : 'Reward ') + o.tier + (sd.sandstorm ? ' done' : '') + (o.tierAt ? ' at ' + heimdallSpan(o.tierAt * 1000) : '') : 'No reward yet')
          + (nextRound != null ? ', next in about ' + heimdallSpan(nextRound) : clock && !ended ? ', next at ' + heimdallSpan((Math.floor(clock / 300000) + 1) * 300000) : '');
        extra = o.capsules ? 'Life support capsules used: ' + o.capsules + (o.capsuleAt != null ? ' (last at ' + heimdallSpan(o.capsuleAt * 1000) + ')' : '') : null;
        // (2026-12-12) The sandstorm survival of Tau's high moon (Pantheon.Live.psm1: ss* rules): the storm, tornadoes, the bonus.
        const d = o.detail || {};
        if (d.sandstorm) {
          const BONUS = { WAIT_FOR_CRYSTAL: 'waiting for the next crystal', WAIT_FOR_PICK_UP: 'crystal out: pick it up', WAIT_FOR_DEPOSIT: 'carrying the crystal: deposit it', COMBAT: 'elite squad: kill the commander', REWARD: 'medallion dropped' };
          // The log says who goes into the storm but not who leaves it: in a squad only your entries are told apart.
          const solo = ((a.squad || 1) - (a.left || []).length) <= 1, stormMs = (d.stormMs || 0) + (d.inStorm && d.stormAt && !ended ? now - d.stormAt : 0);
          const mine = d.myEntries != null ? d.myEntries : d.stormEntries || 0;
          extra = [
            solo ? (d.inStorm && !ended ? 'In the sandstorm' + (d.stormAt ? ' for ' + heimdallSpan(now - d.stormAt) : '') : 'Out of the sandstorm') : null,
            solo && stormMs >= 1000 ? heimdallSpan(stormMs) + ' in it in all' : null,
            !solo && d.stormEntries ? 'Into the sandstorm: you ' + mine + (mine === 1 ? ' time' : ' times') + ', the squad ' + d.stormEntries : null,
            d.tornadoes != null ? d.tornadoes + (d.tornadoes === 1 ? ' tornado' : ' tornadoes') + ' active' : null,
            d.bonus && !ended ? 'Bonus: ' + (BONUS[d.bonus] || d.bonus.toLowerCase().replace(/_/g, ' ')) : null,
            (d.medallions || 0) + (d.medallions === 1 ? ' medallion' : ' medallions') + ' from ' + (d.commanders || 0) + (d.commanders === 1 ? ' commander' : ' commanders'),
            d.capsulesIncoming ? d.capsulesIncoming + ' life support ' + (d.capsulesIncoming === 1 ? 'capsule' : 'capsules') + ' sent' : null,
            extra].filter(Boolean).join(' · ');
        }
        return { value, note, extra };
      };
      value = timed(t => survival(t).value); note = timed(t => survival(t).note); extra = timed(t => survival(t).extra);
    }
    else if (o.mode === 'defense') {
      // (2026-12-15) The pollen Defense of Perita: the deposits of this round, the count of waves (its "Starting wave"
      // is a difficulty: 2.5, 3.5...) and the rounds done.
      const fd = o.detail || {};
      value = fd.pollenOf ? 'Pollen ' + (fd.pollen || 0) + ' of ' + fd.pollenOf : fd.floraWave ? 'Wave ' + fd.floraWave : o.wave ? 'Wave ' + o.wave : 'Defending';
      const next = o.nextWaveAt && !ended ? now => (o.nextWaveAt > now ? 'Next wave in ' + Math.ceil((o.nextWaveAt - now) / 1000) + ' s' : 'Next wave starts') : null;
      note = next ? timed(next) : [fd.pollenOf && fd.floraWave ? 'wave ' + fd.floraWave : null,
        fd.rounds ? fd.rounds + (fd.rounds === 1 ? ' round' : ' rounds') + ' done' : null,
        o.waveTotal ? o.waveTotal + ' enemies this wave' : null, o.waveAllOut && !fd.pollenOf ? (o.waveLeft ? o.waveLeft + ' left, all of them out' : 'all of them out') : null].filter(Boolean).join(' \u00b7 ') || null;
    }
    else if (o.mode === 'mobiledefense') {
      // Each terminal is a stage the game writes with its length and the target's health when it began.
      value = o.stages ? 'Terminal ' + (o.stageAt ? o.stage : o.stageDone) + ' of ' + o.stages + (o.stageAt ? '' : ' done') : 'Mobile Defense';
      note = timed(now => { const running = o.stageAt && !ended ? Math.max(0, o.stageSeconds * 1000 - (now - o.stageAt)) : 0;
        return running ? heimdallSpan(running) + ' left on this terminal' : o.stageDone && o.stageDone < o.stages && !ended ? 'Find the next terminal' : null; });
      extra = o.targetHealth != null ? 'Target health at the last terminal: ' + Math.round(o.targetHealth).toLocaleString()
        + (o.targetHealthFirst && o.targetHealthFirst !== o.targetHealth ? ' (' + Math.round(100 * o.targetHealth / o.targetHealthFirst) + '% of the first)' : '') : null;
    }
    else if (o.mode === 'voidcascade') {
      const d = o.detail || {};
      value = (o.tier ? 'Round ' + (o.tier + 1) + ': ' : '') + (o.pillars ? o.pillars + (o.pillars === 1 ? ' exolizer retired' : ' exolizers retired') : 'Void Cascade');
      note = d.corrupted ? d.corrupted + (d.corrupted === 1 ? ' exolizer' : ' exolizers') + ' came in (one every 30 s)' : null;
      // (2026-12-12) A new round every 4 exolizers retired (the owner's cascade of 2026-12-11: round 2 at 4, round 3 at 8).
      const round = (o.tier || 0) + 1, more = 4 * round - (o.pillars || 0);
      if (more > 0 && more <= 4) extra = more + (more === 1 ? ' more exolizer' : ' more exolizers') + ' to retire for round ' + (round + 1);
    }
    // (s59) Fornax's own modes (Pantheon.Live.psm1: rkState/rkDeposit, mhLevel/mhSquad/mhState).
    else if (o.mode === 'racket') {
      const d = o.detail || {};
      const n = v => Number(v || 0).toLocaleString();
      value = d.state === 7 ? 'Done: extract' : d.district ? 'District ' + d.district + ': ' + n(d.districtChips) + ' chips delivered' : 'Racket';
      note = d.state === 3 && !ended ? 'Deliver chips to the recipients' + (d.loadCap ? ' (up to ' + n(d.loadCap) + ' a delivery)' : '') : d.state === 4 || d.state === 5 || d.state === 2 && d.cleared ? 'District cleared: on to the next' : null;
      extra = [n(d.chips) + ' chips in all', (d.cleared || 0) + (d.cleared === 1 ? ' district cleared' : ' districts cleared'), d.carryCap ? 'you carry up to ' + n(d.carryCap) : null].join(' · ');
    }
    // (2026-12-13) An assassination with a fight the log narrates (the twins of Fornax): its phase.
    else if (o.mode === 'assassination' && (o.detail || {}).twinPhase) {
      const d = o.detail;
      value = 'The twins: ' + d.twinPhase.charAt(0).toLowerCase() + d.twinPhase.slice(1);
      note = d.twinPhaseAt && !ended && d.twinPhase !== 'Defeated' ? timed(now => 'for ' + heimdallSpan(now - d.twinPhaseAt)) : null;
    }
    // (2026-12-13) A Ringway leg: the stretch of road reached.
    // (2026-12-13) The H-09 tank hunt: the step the game shows, the barricade's health, weakpoints destroyed.
    else if (o.mode === 'tank') {
      const d = o.detail || {};
      value = d.tankStep || 'The tank';
      const bits = [];
      if (d.tankHint) bits.push(d.tankHint);
      if (d.barricadeHealth != null) bits.push('barricade health ' + Number(d.barricadeHealth).toLocaleString());
      if (d.barricades) bits.push(d.barricades + ' barricade' + (d.barricades === 1 ? '' : 's') + ' down');
      if (d.weakpoints) bits.push(d.weakpoints + ' of 16 weakpoints destroyed');
      note = bits.join(' · ');
    }
    else if (o.mode === 'highway') {
      const d = o.detail || {};
      value = d.stretch ? 'Stretch ' + d.stretch : 'On the Ringway';
      note = 'A leg is 6 to 8 stretches';
    }
    else if (o.mode === 'mayhem') {
      const d = o.detail || {};
      value = d.state === 'EXTRACT' ? 'Done: extract' : d.level ? 'Danger level ' + d.level : 'Mayhem';
      note = d.squadAt && !ended ? timed(now => 'Hit squad' + (d.squadSize ? ' of ' + d.squadSize : '') + (d.squadLevel ? ', level ' + d.squadLevel : '') + ' for ' + heimdallSpan(now - d.squadAt)) : d.level && d.state !== 'EXTRACT' && !ended ? 'Keep wrecking to raise the danger' : null;
      extra = [Number(d.score || 0).toLocaleString() + ' destruction points', d.squads ? (d.squadsKilled || 0) + ' of ' + d.squads + ' hit squads killed' : null].filter(Boolean).join(' · ');
    }
    // (s59) The modes of the owner's gauntlet, from objective.detail (Pantheon.Live.psm1, Add-PantheonLiveModeLine).
    // (2026-12-13) Ascension: the cave, the pod, the elevator's ride, the Sister, extraction.
    else if (o.mode === 'ascension') {
      const d = o.detail || {};
      value = { cave: 'Hold the cave', pod: 'Get the pod into the elevator', elevator: 'The elevator is rising', sister: 'Kill your Sister of Parvos', extract: 'Extract' }[d.state] || 'Ascension';
      if (d.state === 'sister' && d.sisterDone) value = 'Extract';
      note = d.stateAt && !ended && d.state !== 'extract' ? timed(now => 'For ' + heimdallSpan(now - d.stateAt)) : null;
      extra = [d.assaults ? d.assaults + (d.assaults === 1 ? ' assault squad' : ' assault squads') + ' on the elevator' : null, d.beacons && !d.sisterAt ? 'Sister beacons being collected' : null, d.sisterDone && d.sisterAt ? 'Sister killed in ' + heimdallSpan(d.sisterDone - d.sisterAt) : null].filter(Boolean).join(' · ');
    }
    // (2026-12-25) Pontis Tower's Railjack missions, The Kuva Wytch and Scoria's Angel: the step asked for now; their
    // stages have a card of their own below.
    else if (o.mode === 'railjob') {
      const d = o.detail || {}, on = (d.rjStages || []).filter(s => s.at).slice(-1)[0];
      value = d.rjStep || (on ? on.name : null) || 'Railjack';
      note = on ? 'Stage ' + (d.rjStages.indexOf(on) + 1) + ' of ' + d.rjStages.length + ': ' + on.name : null;
      extra = [d.rjWith ? d.rjWith + ' fights beside you' : null, d.rjNodesOf ? 'security nodes ' + d.rjNodes + ' of ' + d.rjNodesOf : null].filter(Boolean).join(' \u00b7 ') || null;
    }
    // (2026-12-13) A reactor Sabotage (and a Kuva Flood's siphon on it).
    else if (o.mode === 'sabotage' && o.detail && (o.detail.coolant || o.detail.fuel || o.detail.hacked || o.detail.siphonAt)) {
      const d = o.detail;
      value = d.siphonAt && !d.siphonDone ? 'Kuva siphon: ' + (d.braids || 0) + ' tendrils destroyed' : d.hacked ? 'Reactor going critical' : d.fuel ? 'Fuel cell in: hack the console' : 'Reactor: ' + d.coolant + ' of ' + d.coolantOf + ' coolant cells out';
      note = d.hazard && d.hacked && !ended ? 'A ' + d.hazard + ' hazard across the map' : null;
      extra = [d.coolantOf ? 'coolant ' + (d.coolant || 0) + ' of ' + d.coolantOf : null, d.fuel ? 'fuel in' : null, d.hacked ? 'console hacked' : null, d.siphonDone ? 'Kuva siphon destroyed' : null].filter(Boolean).join(' · ');
    }
    // (2026-12-13) Legacyte Harvest: Kalymos tracks a Legacyte, the fight, the captures.
    else if (o.mode === 'legacyte') {
      const d = o.detail || {};
      const since = now => d.stateAt && !ended ? ' for ' + heimdallSpan(now - d.stateAt) : '';
      value = d.state === 'fight' ? 'Fight' + (d.foe ? ': ' + d.foe : ' the Legacyte') : d.state === 'locate' ? 'Kalymos is tracking a Legacyte' : d.state === 'wait' ? 'Waiting for Kalymos' : d.caught ? 'Legacyte captured' : 'Legacyte Harvest';
      note = (d.state === 'fight' || d.state === 'locate' || d.state === 'wait') && since(now) ? timed(now => since(now).trim().replace(/^for/, 'For')) : null;
      extra = [(d.caught || 0) + ' captured', d.lastFight ? 'last fight ' + Math.floor(d.lastFight / 60) + ':' + String(d.lastFight % 60).padStart(2, '0') : null, d.foeHealth && d.state === 'fight' ? Number(d.foeHealth).toLocaleString() + ' health' : null].filter(Boolean).join(' · ');
    }
    else if (o.mode === 'disruption') {
      const d = o.detail || {};
      value = d.round ? 'Round ' + d.round + ': ' + (d.roundDone || 0) + ' of 4 conduits' : 'Disruption';
      note = d.active && !ended ? timed(now => 'Conduit running for ' + heimdallSpan(now - d.activeAt) + (d.effect ? ', ' + d.effect + ' effect' : '') + ': kill the Demolyst before it reaches one') : d.round && (d.roundDone || 0) + (d.roundLost || 0) < 4 && !ended ? 'Find the next key' + (d.good ? (d.goodOpened ? ', only bad effects are left' : ', the good effect is still to come') : '') : null;
      extra = [(d.done || 0) + ' conduits done in all', d.lost ? d.lost + ' lost' : null, d.demolysts ? d.demolysts + ' Demolysts killed' : null, d.score ? 'score ' + d.score : null].filter(Boolean).join(', ');
    }
    else if (o.mode === 'voidflood') {
      const d = o.detail || {};
      value = d.meter != null ? 'Corruption ' + Math.round(100 * d.meter / (d.meterMax || 100)) + '%' : 'Void Flood';
      note = [d.round ? 'Round ' + d.round : null, (d.closed || 0) + ' fractures closed', d.thrax ? 'Thrax ' + d.thrax + (d.thrax === 1 ? ' time' : ' times') : null].filter(Boolean).join(' · ');
      extra = (d.conditions || []).length ? 'Conditions now: ' + d.conditions.join(', ') : 'No condition now';
    }
    else if (o.mode === 'armageddon') {
      const d = o.detail || {};
      value = d.attacked && !ended ? 'Exodamper ' + d.attacked + ' under attack' : d.round ? 'Round ' + d.round + ' done' : 'Void Armageddon';
      note = d.attacked && d.attackedAt && !ended ? timed(now => 'for ' + heimdallSpan(now - d.attackedAt)) : null;
      extra = d.defended ? 'Attacks held off: ' + d.defended : null;
    }
    else if (o.mode === 'mirrordefense') {
      const d = o.detail || {};
      value = d.wave ? 'Wave ' + d.wave : 'Mirror Defense';
      note = [d.targets ? d.targets + ' targets' : null, d.moves ? 'moved ' + d.moves + (d.moves === 1 ? ' time' : ' times') : null, d.rewards ? d.rewards + (d.rewards === 1 ? ' reward' : ' rewards') : null].filter(Boolean).join(' · ') || null;
      extra = null;
    }
    else if (o.mode === 'interception') {
      const d = o.detail || {};
      value = d.rounds ? d.rounds + (d.rounds === 1 ? ' round won' : ' rounds won') : 'Interception';
      note = (d.points || []).length ? 'Your squad ' + (ended ? 'held ' : 'holds ') + d.points.join(', ') : null;
      extra = d.enemyTook ? 'The enemy took one ' + d.enemyTook + (d.enemyTook === 1 ? ' time' : ' times') : null;
    }
    else if (o.mode === 'alchemy') {
      const d = o.detail || {};
      value = (d.crucibles || 0) + (d.crucibles === 1 ? ' crucible' : ' crucibles') + ' completed';
      note = d.phase === 'mix' && !ended ? 'Mixing' + (d.pressure === 'high' ? ': pressure too high, vent it' : d.pressure ? ': watch the pressure' : '') : d.phase === 'collect' && !ended ? 'Collecting' : null;
      extra = d.element ? 'Element wanted: ' + d.element : null;
    }
    else if (o.mode === 'netracell') {
      const d = o.detail || {};
      const steps = { 1: 'Claim the keyglyphs', 2: 'Find the Netracell', 3: 'Eliminations charge the door', 4: 'Destroy the drones', 5: 'Search the Netracell', 6: 'Looted: extract' };
      const rate = d.power != null && d.powerAt > d.powerFirstAt ? (d.power - d.powerFirst) / (d.powerAt - d.powerFirstAt) : 0;
      value = d.power != null && d.state >= 3 && d.state <= 4 ? 'Power ' + d.power + ' / ' + (d.powerMax || 200) : steps[d.state || 1];
      note = [d.state >= 3 && d.state <= 4 ? steps[d.state] : null, rate > 0 && d.power < (d.powerMax || 200) && !ended ? 'about ' + heimdallSpan(((d.powerMax || 200) - d.power) / rate) + ' to go' : null,
        d.state === 3 && !ended ? heimdallNextDrones(d) : null, d.state <= 2 && d.terminals ? d.terminals + ' of 3 search terminals' : null].filter(Boolean).join(' · ') || null;
      extra = ['Keyglyphs ' + (d.keyglyphs || 0) + ' of 4', (d.burdens || []).length ? 'burdens: ' + d.burdens.join(', ') : null, d.bleeding ? 'bleeding' : null].filter(Boolean).join(' · ');
    }
    else if (o.mode === 'excavation') {
      const d = o.detail || {};
      value = (d.digs || 0) + (d.digs === 1 ? ' dig done' : ' digs done');
      note = d.deployed ? 'Excavators set down: ' + d.deployed : ended ? null : 'Find a dig site';
    }
    else if (o.mode) { value = o.mode.charAt(0).toUpperCase() + o.mode.slice(1); note = 'Its progress is not in the game\'s log yet'; }
    // (s59) The panel's numbers read from the screen (Pantheon.Live.psm1, Add-PantheonLivePanelSample).
    const pn = o.panel || {};
    const pct = (k, label) => pn[k] ? label + ' ' + (pn[k].max ? Math.round(100 * pn[k].value / pn[k].max) + '% (' + Number(pn[k].value).toLocaleString() + ')' : pn[k].value + '%') : null;
    const raw = (k, label) => pn[k] ? label + ' ' + Number(pn[k].value).toLocaleString() + (pn[k].of ? ' / ' + pn[k].of : '') : null;
    // A conduit's timer, counted on from its last look while it was seen in the last 5 s (it goes when the conduit ends).
    const conduitLeft = now => pn.conduitTime && now - pn.conduitTime.at < 5000 ? Math.max(0, Math.round(pn.conduitTime.value - (now - pn.conduitTime.at) / 1000)) : -1;
    // An excavator's numbers, only while its block was seen in the last 10 s (it goes when the dig ends).
    const digger = (now, k, label) => { const p = pn[k + 'Health']; if (!p || now - p.at > 10000) return [];
      const on = x => pn[k + x] && now - pn[k + x].at <= 10000 ? pn[k + x] : null, time = on('Time'), power = on('Power');
      // Lotus' words on its power, until a number is read after them; a dig that never ran out ends 100 s after it began.
      const d = o.detail || {}, one = k === 'excavator', said = one && d.exPower && !(power && power.at > d.exPowerAt) ? d.exPower : null;
      const left = time ? 1000 * time.value - (now - time.at) : one && d.digAt && !d.exOut && !pn.excavator2Health ? d.digAt + 100000 - now : 0;
      return [pct(k + 'Health', label + ' health'), on('Shields') ? pct(k + 'Shields', 'shields') : null, said === 'out' ? 'out of power' : said ? 'power full' : power ? 'power ' + power.value + '%' : null,
        left > 0 ? 'time left about ' + heimdallSpan(left) : null]; };
    const screen = now => [
      ...digger(now, 'excavator', 'Excavator'), ...digger(now, 'excavator2', 'Second excavator'),
      pn.lifeSupport ? 'Life support ' + pn.lifeSupport.value + '%' : null,
      raw('glyphs', 'Glyphs'), pct('targetShields', 'Target shields'), pct('target', 'Target health'),
      pct('cryopodShields', 'Cryopod shields'), pct('cryopodHealth', 'Cryopod health'),
      raw('reactant', 'Reactant'), pn.tenno ? 'Tenno ' + pn.tenno.value + '%' : null, pn.opponent ? 'Opponent ' + pn.opponent.value + '%' : null,
      pct('exodamperA', 'Exodamper A'), pct('exodamperB', 'Exodamper B'),
      // Alchemy mixes two elements, then converts: only the step on the screen now (the other's last look is older).
      ...[['elementLeft', 'Left element'], ['elementRight', 'Right element']].map(([k, label]) => pn[k] && !(pn.conversion && pn.conversion.at > pn[k].at) ? label + ' ' + pn[k].value + '%' : null),
      pn.conversion && ![pn.elementLeft, pn.elementRight].some(e => e && e.at > pn.conversion.at) ? 'Conversion ' + pn.conversion.value + '%' : null,
      pn.alert ? 'Netracell alert level ' + pn.alert.value + '%' : null,
      conduitLeft(now) >= 0 ? 'Conduit time left ' + Math.floor(conduitLeft(now) / 60) + ':' + String(conduitLeft(now) % 60).padStart(2, '0') : null
    ].filter(Boolean);
    const onScreen = now => screen(now).length ? 'On screen: ' + screen(now).join(' · ') : null;
    cards.push(heimdallCard('Objective', value, note, extra,
      pn.conduitTime || pn.excavatorHealth ? timed(onScreen) : onScreen(now),
      // (2026-12-25) A Hollvania Exterminate's supply crate.
      (c => c.crateDoneAt ? 'Supply crate opened' + (c.crateAt ? ' after ' + heimdallSpan(c.crateDoneAt - c.crateAt) : '')
        : c.crateState === 4 ? 'Supply crate lost: time ran out'
        : c.crateState === 2 && !ended ? timed(now => 'Supply crate: ' + PantheonFormat.plural(c.crateKeys || 0, 'key', 'keys') + ' picked up, ' + heimdallSpan(Math.max(0, c.crateUntil - now)) + ' left') : null)(o.detail || {}),
      a.focus ?'Focus from orbs: ' + Number(a.focus).toLocaleString() : null,
      a.faction || a.enemyLevels ? (a.crossfire ? 'Crossfire: ' : '') + (a.faction ? a.faction + ' enemies' : 'Enemies') + (a.enemyLevels ? ', level ' + a.enemyLevels.min + (a.enemyLevels.max !== a.enemyLevels.min ? '–' + a.enemyLevels.max : '') : '') : null,
      heimdallArchimedeaLine(a),
      a.syndicate ? 'A ' + a.syndicate.name + ' mission' + (a.syndicate.bonus ? ': ' + Number(a.syndicate.bonus).toLocaleString() + ' standing on success' : '') + (a.syndicate.rank ? ' (asks for rank ' + a.syndicate.rank + ')' : '') : null,
      a.standing ? 'Standing so far: ' + Number(a.standing).toLocaleString() + (a.standingAt ? ' (at ' + heimdallClock(a.standingAt) + ')' : '') : null,
      a.gruzzlings ? a.gruzzlings + (a.gruzzlings === 1 ? ' Gruzzling' : ' Gruzzlings') : null,
      a.mechReadyAt && !ended ? timed(now => a.mechReadyAt > now ? 'Necramech console ready in ' + heimdallSpan(a.mechReadyAt - now) : 'Necramech console ready') : null,
      a.jesters ? a.jesters + ' Jesters in the mission' : null,
      a.siphons ? heimdallSiphons(a.siphons, a.siphonHealth) : null,
      a.deathSquads ? 'Syndicate death squads: ' + a.deathSquads : null,
      a.larvlings ? 'Kuva Larvlings: ' + a.larvlings + ' (a mercy on one makes a Kuva Lich)' : null,
      a.fastUntil && !ended ? timed(now => a.fastUntil > now ? 'Reward clock at double speed for about ' + heimdallSpan(a.fastUntil - now) + ' more (Security Bypass)' : null) : null,
      a.bypassKeys || a.bypassUsed ? 'Security Bypasses dropped: ' + (a.bypassKeys || 0) + ', picked up: ' + (a.bypassUsed || 0) + (a.bypassMine ? ' (' + a.bypassMine + ' by you)' : '') + ', used: ' + (a.bypassSpent || 0) : null));
    // A bounty of the open worlds: each stage with its time and bonus, and the ones still to come where the log named them.
    const oj = a.openJob;
    if (oj) cards.push(heimdallCard('Bounty', oj.name + (oj.doneAt ? ': complete' : ''),
      ...oj.stages.map((s, i) => (i + 1) + '. ' + s.name + (s.failed ? ': failed' : s.doneAt ? ': done in ' + heimdallSpan(s.doneAt - (s.beganAt || s.at)) + (s.bonus ? ', with the bonus' : s.bonus === false ? ', no bonus' : '') : ended || oj.doneAt ? ': not finished' : ': now, since ' + heimdallClock(s.beganAt || s.at))),
      ...(oj.doneAt ? [] : (oj.planned || []).slice(oj.stages.length).map((n, i) => (oj.stages.length + i + 1) + '. ' + n))));
    const jobStages = o.mode === 'railjob' && (o.detail || {}).rjStages || [];
    if (jobStages.length) cards.push(heimdallCard('Stages', jobStages.filter(s => s.doneAt).length + ' of ' + jobStages.length + ' done',
      ...jobStages.map((s, i) => (i + 1) + '. ' + s.name + (s.doneAt ? ': done in ' + heimdallSpan(s.doneAt - s.at) : s.at ? (ended ? ': not finished' : ': now, since ' + heimdallClock(s.at)) : ''))));
    // The gear that gained XP (written at the mission's end), named from the account when it is loaded.
    if ((a.used || []).length) {
      const name = u => (typeof itemNameById === 'function' ? itemNameById(u.itemId, u.slot) : u.itemId);
      const label = s => (typeof SLOT_LABEL !== 'undefined' && SLOT_LABEL[s]) || s;
      cards.push(heimdallCard('Your gear', a.used.length + (a.used.length === 1 ? ' item' : ' items') + ' gained XP', ...a.used.map(u => label(u.slot) + ': ' + name(u) + ' (+' + (u.xp || 0).toLocaleString() + ' XP)')));
    }
    const challenges = heimdallChallengeCard(a, now);
    if (challenges) cards.push(challenges);
    if (a.fissure || (a.relics || []).length) {
      const last = (a.relics || []).slice(-1)[0];
      cards.push(heimdallCard('Void Fissure', last || 'Fissure', a.relicRounds ? a.relicRounds + (a.relicRounds === 1 ? ' relic round' : ' relic rounds') : null,
        (a.relics || []).length > 1 ? 'Relics used: ' + a.relics.join(', ') : null,
        (a.relicRolls || []).length ? 'Your relic\'s rewards: ' + a.relicRolls.join(', ') : null,
        a.relicsOpened ? a.relicsOpened + (a.relicsOpened === 1 ? ' relic closed' : ' relics closed') : null,
        // (2026-12-18) Each reward screen read by itself (one screenshot): the four rewards, the pick first.
        ...(a.relicReads || []).filter(r => r && (r.rewards || []).length).map((r, i) => {
          const val = w => [w.plat != null ? w.plat + 'p' : '', w.ducats != null ? w.ducats + 'd' : ''].filter(Boolean).join(' ');
          const k = r.rewards[r.pick];
          return 'Screen ' + (i + 1) + ': ' + (k ? 'pick ' + k.name + (val(k) ? ' (' + val(k) + ')' : '') + '; ' : '') + r.rewards.filter((w, j) => j !== r.pick).map(w => w.name + (val(w) ? ' (' + val(w) + ')' : '')).join(', ');
        })));
    }
    const due = a.forecast || {};
    const bosses = a.bosses || [];
    const nextBoss = due.boss ? timed(now => heimdallDue('Next boss', due.boss, now)) : null, bossChance = due.boss ? timed(now => heimdallChanceView(heimdallBossChance(due.boss, now))) : null;
    if (!bosses.length && due.boss) cards.push(heimdallCard('Bosses', 'None yet', nextBoss, bossChance));
    if (bosses.length) {
      const alive = bosses.filter(b => !b.killedAt);
      const gone = bosses.filter(b => b.escaped).length;
      cards.push(heimdallCard('Bosses', alive.length ? alive.map(b => b.name).join(', ') + ' alive' : (bosses.length - gone) + ' killed' + (gone ? ', ' + gone + ' got away' : ''),
        ...bosses.map(b => {
          // A boss that got away (an Acolyte not killed in time) has no kill rate.
          const r = !b.escaped && typeof PantheonLiveBosses !== 'undefined' && typeof wiki !== 'undefined' && wiki ? PantheonLiveBosses.bossRate(wiki.enemies, b.pausedMs ? { ...b, spawnedAt: b.spawnedAt + b.pausedMs } : b, a.steelPath) : null;
          return b.name + (b.level ? ' (level ' + b.level + ')' : '') + ': ' + (b.killedAt ? (b.escaped ? 'got away after ' : 'killed in ') + heimdallSpan(b.killedAt - b.spawnedAt - (b.pausedMs || 0)) : 'spawned ' + heimdallClock(b.spawnedAt))
            + (b.phaseAt && !b.killedAt ? ' \u00b7 changing phase' : '')
            + (r ? ' · ' + heimdallBig(r.pool) + ' health and shields, ' + heimdallBig(r.perSecond) + ' a second' : '')
            + heimdallBarLine(b, r);
        }),
        heimdallBossNote(bosses, a.steelPath), nextBoss, bossChance));
    }
    // (2026-12-25) A Lich, Sister or Coda that came for one player of the squad (the host's log names them).
    const hunters = a.nemeses || [];
    if (hunters.length) {
      const last = hunters[hunters.length - 1], whose = h => (h.mine ? 'Your ' : h.who + '\u2019s ') + h.kind;
      cards.push(heimdallCard('Lich, Sister or Coda', last.endedAt ? (last.fled ? 'Got away' : 'Beaten') : ended ? 'Mission over' : last.hereAt ? 'Here now' : 'On its way',
        ...hunters.map(h => whose(h) + (h.names.length ? ' (' + h.names.join(' and ') + ')' : '') + ': '
          + (h.endedAt ? (h.fled ? 'got away' : 'beaten') + (h.hereAt ? ' after ' + heimdallSpan(h.endedAt - h.hereAt) : '') : h.hereAt ? 'came ' + heimdallClock(h.hereAt) : 'coming since ' + heimdallClock(h.comingAt)))));
    }
    const r = a.blackRain || {};
    if (r.possible || r.starts) {
      const since = r.lastStart && a.state !== 'ended';
      cards.push(heimdallCard('Black Rain', r.starts ? r.starts + (r.starts === 1 ? ' rain' : ' rains') + (a.state === 'ended' ? '' : ' so far') : 'Can fall here',
        since ? timed(now => 'Last began ' + heimdallSpan(now - r.lastStart) + ' ago') : null, due.rain ? timed(now => heimdallDue('Next rain', due.rain, now)) : 'Rains have come about every 5 to 8 minutes'));
    }
  }
  if (live.screen) cards.push(heimdallCard('Screen last opened', live.screen.name, heimdallClock(live.screen.at)));
  return cards;
}

// The window the next boss or Black Rain usually comes in (from the helper's forecast, times in ms): before it opens,
// when it is likely; while it is open, that it is due; after it, that it is later than usual.
// (2026-12-13, the owner) The chance a boss comes in the next minute (it was 10 s: the ring stayed near 20%), from the gaps seen (w.gaps, seconds from w.base): each gap smoothed
// by 25 s, the share of those still to come that come within 10 s, kept rising (25 gaps are too few for its dips to
// mean anything). It starts again when a boss comes. Returns { now: 0..1, at, end, curve: [{ t, p }] every 5 s }.
function heimdallBossChance(w, now) {
  const g = w && w.gaps, bw = 25;
  if (!g || !g.length || !w.base) return null;
  const phi = z => { const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2); return z >= 0 ? (1 + y) / 2 : (1 - y) / 2; };
  const left = t => g.reduce((s, x) => s + 1 - phi((t - x) / bw), 0) / g.length;
  const p = t => { const l = left(t); return l < 1e-4 ? 0.99 : Math.min(0.99, Math.max(0, (l - left(t + 60)) / l)); };
  const end = Math.max(...g) + 60, curve = [], at = Math.max(0, (now - w.base) / 1000);
  let top = 0, nowP = 0;
  for (let t = 0; t <= end; t += 5) { top = Math.max(top, p(t)); curve.push({ t, p: top }); }
  for (let t = 0; t <= at; t += 5) nowP = Math.max(nowP, p(t));
  return { now: Math.max(nowP, p(at)), at, end, curve };
}

// The chance as a bar with its percentage, over a strip of how it rises from the last boss on, with a mark at now.
function heimdallChanceView(c) {
  if (!c) return null;
  const pct = Math.round(c.now * 100), NS = 'http://www.w3.org/2000/svg', W = 300, H = 40;
  const mk = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const top = Math.max(0.01, ...c.curve.map(q => q.p)), x = t => Math.min(W, (t / c.end) * W), y = v => H - 1 - (v / top) * (H - 4);
  const line = c.curve.map((q, i) => (i ? 'L' : 'M') + x(q.t).toFixed(1) + ' ' + y(q.p).toFixed(1)).join(' ');
  const svg = mk('svg', { class: 'chance-curve', viewBox: '0 0 ' + W + ' ' + H, preserveAspectRatio: 'none', role: 'img', 'aria-label': 'How the chance rises over the ' + Math.round(c.end / 60) + ' minutes after the last boss' });
  svg.append(mk('path', { class: 'chance-area', d: line + ' L' + W + ' ' + H + ' L0 ' + H + ' Z' }), mk('path', { class: 'chance-line', d: line }),
    mk('line', { class: 'chance-now', x1: x(c.at).toFixed(1), x2: x(c.at).toFixed(1), y1: '0', y2: String(H) }));
  return el('div', { class: 'chance' },
    el('div', { class: 'chance-head' }, el('span', {}, 'Chance of a boss in the next minute'), el('b', {}, pct + '%')),
    el('div', { class: 'chance-bar', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) }, el('div', { class: 'chance-fill', style: 'width:' + pct + '%' })),
    svg, el('div', { class: 'chance-foot' }, el('span', {}, 'last boss'), el('span', {}, Math.round(c.end / 60) + ' min')));
}

function heimdallDue(what, w, now) {
  // A boss has its most likely minute too (likelyFrom..likelyTo).
  if (w.likelyFrom) {
    if (now < w.likelyFrom) return what + ': most likely ' + heimdallClock(w.likelyFrom) + ' to ' + heimdallClock(w.likelyTo) + ' (in ' + heimdallSpan(w.likelyFrom - now) + ')';
    if (now < w.likelyTo) return what + ': most likely now, until ' + heimdallClock(w.likelyTo);
    if (now < w.to) return what + ': not yet, it can still come for ' + heimdallSpan(w.to - now);
    return what + ': later than usual';
  }
  if (now < w.from) return what + ': likely in about ' + heimdallSpan(Math.max(0, w.likely - now)) + ' (' + heimdallSpan(w.from - now) + ' to ' + heimdallSpan(w.to - now) + ')';
  if (now < w.to) return what + ': due now, usually within ' + heimdallSpan(w.to - now);
  return what + ': later than usual';
}

function renderHeimdall() {
  heimdallStart();
  const parts = [el('h1', {}, 'Heimdall'), el('p', { class: 'lead' }, 'What the game is doing now, read from its log as it is written. Put it on a second screen beside the game.')];
  if (heimdallProblem) {
    const box = panelState({ state: 'error', text: heimdallProblem, retry: () => { heimdallMiss.nextAt = 0; heimdallTick(); } });
    // When it asks again by itself, written in place each second (no redraw).
    box.append(heimdallTimed('span', 'dim', { timed: now => (heimdallMiss.nextAt > now ? 'Asking again in ' + Math.ceil((heimdallMiss.nextAt - now) / 1000) + ' s.' : 'Asking again\u2026'), now: Date.now() }));
    parts.push(box);
  }
  const d = heimdallData;
  if (!d) { parts.push(el('p', { role: 'status' }, 'Asking the helper…')); return parts; }
  if (d.setting !== 'on') { parts.push(el('p', { role: 'status' }, 'Mission tracking is off. With it on, Pantheon reads the game\'s log and follows your missions live. It never changes the game. ', missionTrackingOnButton())); return parts; }
  const live = d.live;
  if (!live || !live.found) { parts.push(el('p', { role: 'status' }, 'The game\'s log was not found yet. Start Warframe and this page fills in.')); return parts; }
  const now = Date.now();
  parts.push(el('p', { class: 'dim' }, live.writing ? 'The game is running' + (live.build ? ' (build ' + live.build + ')' : '') + '.' : 'The game is not writing to its log: it is closed, or idle.',
    live.caughtUp ? '' : ' Still reading the log so far…'));
  const a = live.activity;
  // (Plan 56) What is under way, for the assistant's card of this page (no player names: only counts).
  if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.remember('heimdall', { open: a ? { kind: a.kind === 'hub' ? 'Place' : 'Mission', name: a.kind === 'hub' ? 'a hub' : (a.node && a.name === a.node ? heimdallWhere(a) : a.name) } : null,
    numbers: a && a.kind === 'mission' ? [{ what: 'State', value: HEIMDALL_STATES[a.state] || a.state }, { what: 'Outcome', value: a.outcome || '' }, { what: 'Steel Path', value: !!a.steelPath },
      { what: 'Running for', value: a.startedAt ? heimdallSpan((a.endedAt || heimdallHeld(a, now)) - a.startedAt - (a.pausedMs || 0)) : '' }, { what: 'Downs in the squad', value: (a.downs || []).filter(x => x.what === 'player' && x.how === 'downed').length }] : [],
    notes: [live.writing ? 'The game is running.' : 'The game is not writing to its log (closed or idle).'] });
  if (a) parts.push(el('div', { class: 'cards' }, ...heimdallActivityCards(a, now, live)));
  if (a && a.kind === 'mission') parts.push(...heimdallRadio(a), ...heimdallEnemies(a));
  else parts.push(el('p', {}, 'Nothing under way yet in this game session.'));
  // (s59) Portau: the game at a casino table (from the log) and the advice for the turn (worked out by the helper from
  // the cards on the screen, and shown over the game too).
  const pg = live.portau;
  if (pg) {
    parts.push(el('h2', {}, 'Portau'),
      el('p', {}, pg.on ? 'You ' + pg.me + ', your opponent ' + pg.them + ' · ' + (pg.myTurn ? 'your turn' : 'your opponent\'s turn')
        : 'Last game: ' + (pg.outcome || 'over') + ' ' + pg.me + '-' + pg.them + (pg.endedAt ? ' at ' + heimdallClock(pg.endedAt) : '')),
      portauLiveTable(pg),
      pg.on && (pg.advice || []).length ? el('ul', {}, ...pg.advice.map(l => el('li', {}, l))) : null);
  }
  parts.push(...portauGamesButton(!!pg));   // (2026-12-25) the games played, set out again move by move (portau-table.js)
  // (s59) Trades with players and purchases from vendors this game session (who with, since 2026-12-12; a shop
  // window does not name the price: that comes from the price tables, as in the mission records).
  const trades = (live.trades || []).filter(t => t.outcome !== 'open'), buys = (live.purchases || []);
  const tradeTable = trades.length > 0 || buys.length > 0;
  if (tradeTable) {
    const side = (arr, plat, credits) => [(arr || []).map(i => i.name + (i.of ? ' (' + i.of + ')' : '') + (i.rank != null ? ' (rank ' + i.rank + ')' : '') + (i.count > 1 ? ' ×' + i.count : '')).join(', '), plat ? plat + ' platinum' : '', credits ? Number(credits).toLocaleString() + ' credits' : ''].filter(Boolean).join(', ') || 'nothing';
    const done = trades.filter(t => t.outcome === 'done');
    const platIn = done.reduce((n, t) => n + (Number(t.platinumGot) || 0), 0), platOut = done.reduce((n, t) => n + (Number(t.platinumGave) || 0), 0);
    const rows = [];
    for (const t of trades) rows.push({ at: t.doneAt || t.at, text: 'Trade' + (t.with ? ' with ' + t.with : '') + (t.outcome === 'done' ? '' : ' (' + t.outcome + ')') + ': gave ' + side(t.gave, t.platinumGave, t.creditsGave) + '; got ' + side(t.got, t.platinumGot, t.creditsGot) });
    const priced = typeof pricedPurchases === 'function' ? pricedPurchases(buys).rows : [];
    for (const r of priced) rows.push({ at: r.at, text: 'Bought ' + (typeof purchaseText === 'function' ? purchaseText(r) : r.name) });
    rows.sort((x, y) => y.at - x.at);
    parts.push(el('h2', {}, 'Trades and purchases'),
      el('p', { class: 'dim' }, done.length + (done.length === 1 ? ' trade' : ' trades') + ' with players this game session' + (platIn || platOut ? ': ' + platIn + ' platinum in, ' + platOut + ' out' : '') + '; ' + priced.length + (priced.length === 1 ? ' purchase' : ' purchases') + ' from vendors.'),
      el('table', { class: 'data' }, ...rows.slice(0, 30).map(r => heimdallKeyed(el('tr', {}, el('td', { class: 'dim' }, heimdallClock(r.at)), el('td', {}, r.text)), r.at + '|' + r.text))));
  }
  // (2026-12-19, polish pass 3) Newest first by time, not by when the line was written: a trade is written when it is
  // done, so "10:49 Trade done" stood above "10:54 Mission succeeded". Lines with the same time keep the log's order.
  // (2026-12-19, polish pass 4) A trade or a purchase was listed twice: in "Trades and purchases" (from the helper's
  // trade and purchase records) and here (from the event the helper adds for each, for the overlay and the watch).
  // Where that table is shown it has every one with more detail, so they are left out here.
  const events = heimdallFeed(live.events, tradeTable);
  if (events.length) {
    const rows = events.slice(0, 40).map((e, i) => heimdallKeyed(el('tr', { class: e.notify ? 'live-notify' : '' },
      el('td', { class: 'dim' }, heimdallClock(e.at)), el('td', {}, e.text)), e.id != null ? 'id' + e.id : e.at + '|' + e.text + '|' + i));
    parts.push(el('h2', {}, 'What happened'), el('table', { class: 'data' }, ...rows));
  }
  if (live.previous && live.previous.kind === 'mission' && (!a || a.kind !== 'mission')) {
    const summary = typeof missionCardLive === 'function' ? missionCardLive(live.previous) : null;   // (2026-12-25) against your bests, once it is in the records
    parts.push(el('h2', {}, 'Last mission'), ...(summary ? [summary] : []), el('div', { class: 'cards' }, ...heimdallActivityCards(live.previous, now, { self: live.self })));
    parts.push(...heimdallRadio(live.previous), ...heimdallEnemies(live.previous));
  }
  // (s59) The two switches for what Heimdall does beside the log, both on unless turned off.
  const sw = (key, label, about) => {
    const box = el('input', { type: 'checkbox', role: 'switch' });
    box.checked = userSettings[key] !== 'off';
    box.addEventListener('change', async () => { await saveSettings({ [key]: box.checked ? 'on' : 'off' }); box.checked = userSettings[key] !== 'off'; });   // (a change that wasn't saved goes back)
    return el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, label)), el('p', { class: 'dim' }, about));
  };
  // (plan 55) The 10-second line's colour; (2026-12-18) the mission's faint white band, off unless turned on.
  const trailColour = () => {
    const pick = el('select', {}, ...[['cyan', 'Cyan'], ['green', 'Green'], ['yellow', 'Yellow'], ['magenta', 'Magenta']].map(([v, t]) => el('option', { value: v }, t)));
    pick.value = userSettings.liveTrailColour || 'cyan';
    pick.addEventListener('change', async () => { await saveSettings({ liveTrailColour: pick.value }); pick.value = userSettings.liveTrailColour || 'cyan'; });
    return el('div', { class: 'setting-row' }, el('label', {}, el('strong', {}, 'The trail\'s colour '), pick), el('p', { class: 'dim' }, 'The colour of the last 10 seconds\' line.'));
  };
  const trailBand = () => {
    const box = el('input', { type: 'checkbox', role: 'switch' });
    box.checked = userSettings.liveTrailBand === 'on';
    box.addEventListener('change', async () => { await saveSettings({ liveTrailBand: box.checked ? 'on' : 'off' }); box.checked = userSettings.liveTrailBand === 'on'; });
    return el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, 'Show the ground covered this mission')), el('p', { class: 'dim' }, 'A faint white band under the line over all the ground you covered in the mission.'));
  };
  // (2026-12-22) Vendor prices read from the confirm panel: off unless turned on (on only when the setting says on).
  const vendorPrices = () => {
    const box = el('input', { type: 'checkbox', role: 'switch' });
    box.checked = userSettings.liveVendorPrices === 'on';
    box.addEventListener('change', async () => { await saveSettings({ liveVendorPrices: box.checked ? 'on' : 'off' }); box.checked = userSettings.liveVendorPrices === 'on'; });
    return el('div', { class: 'setting-row' }, el('label', { class: 'sec-toggle' }, box, el('strong', {}, 'Read vendor prices from the screen')), el('p', { class: 'dim' }, 'At a vendor whose prices change (rotating wares, weekly prices), the price shows only on a ware\'s confirm panel. With this on, while a vendor screen is up, Pantheon looks at the middle of the game\'s window a few times a second (its own picture, also when the game is behind other windows) and reads each confirm panel that comes up once: the ware and its cost in each currency (never what you own). The confirm panel is part of buying: Pantheon never asks you to open one. The picture is read and thrown away at once. The prices show in Ebisu, Shops. Pantheon only reads the screen: it never clicks, and never asks you to open a panel.'));
  };
  parts.push(el('h2', {}, 'Beside the log'),
    sw('liveOverlay', 'Alerts over the game', 'Short notes over the game when a teammate goes down, something you defend gets low, or a teammate finds reactant faster; rings at the left edge with the chance of a boss and of Black Rain (their alerts slide out of them); a health ring on each Kuva siphon; life support\'s time left. Clicks go through them. They stay over the game\'s window also while you are in another program, and hide while the game is minimised. Shown in borderless or windowed mode, not in exclusive full screen.'),
    sw('liveTrail', 'Movement trail on the map', 'While you play a mission with the map shown (the overlay or the minimap in the corner), a line over it shows where you went in the last 10 seconds. Pantheon finds your place by looking at the map about ten times a second; the pictures are read and thrown away at once, and the trail is kept only while this is on. Needs "Alerts over the game" and "Read the game\'s screen" on too.'),
    trailColour(),
    trailBand(),
    vendorPrices(),
    sw('liveScreen', 'Read the game\'s screen', 'While Warframe runs, in front or behind other windows (its own window only, never the screen), Pantheon looks at a boss\'s health bar, the mission panel\'s numbers in a fissure the reactant counts and, at the ship\'s 1999 computer, which calendar day is open. In a Fornax Spy mission it also listens to the game\'s own sound for the chime of a vault\'s Joker. Pictures and sound are used and thrown away at once, never kept.'));
  return parts;
}

// (Plan 56) Heimdall's context card for the assistant (app/js/engine/page-context.js); the mission is remembered as drawn.
if (typeof PantheonPageContext !== 'undefined') PantheonPageContext.register('heimdall', () => ({ title: 'Heimdall (the game live, from its log)', notes: heimdallData && heimdallData.setting !== 'on' ? ['Mission tracking is off.'] : [] }));
