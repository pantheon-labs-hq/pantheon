// Pantheon: the Riven check, on Muninn's Mods and Rivens tab (2026-12-26, the owner's pick: "Shows how good each roll is
// from the card"). Read the Riven on the game's screen, and see where each value stands between the least and the most it
// could have been; it goes on reading while you cycle, until you stop it or it stops by itself (Pantheon.RivenScreen.psm1
// says when). The helper takes and reads the pictures (/api/riven-check); this page starts and stops it, shows the newest
// reading, and holds each sure reading against the same Riven in your inventory copy, whose rolls are exact
// (PantheonRiven.compareRead), so it can be seen how often the reading is right. Sends nothing, keeps nothing.
// (2026-12-27) A second mark says how well the stats suit the weapon (riven-suit-page.js). A curse's roll is shown the other
// way round from a good stat's, so 100 is always the best one: the mildest curse.
'use strict';

const rivenCheck = { state: null, kept: [], error: '', busy: false, asked: false, timer: null };

const RC_WHY = {
  idle: 'It stopped by itself, because no Riven was on the screen for a while.',
  mission: 'It doesn\u2019t run in missions. Start it again when you\u2019re back.',
  off: 'Turn on Read the game\u2019s screen in Heimdall first.',
  vision: 'Pantheon\u2019s screen reader did not start on this PC.',
  data: 'The game data isn\u2019t loaded yet. Load it on M\u00edmir\u2019s page, then start again.',
  busy: 'The last check is still ending. Try again in a moment.',
  error: 'It stopped because reading the screen failed.'
};

function rivenCheckTake(s) {
  const V = rivenCheck;
  // (the kept readings come only with a reading the page does not have yet)
  if (s && Array.isArray(s.kept)) V.kept = s.kept;
  else if (s && !s.latest) V.kept = [];
  V.state = s; V.error = '';
}

async function rivenCheckAsk(on) {
  const V = rivenCheck;
  if (V.busy) return;
  V.busy = true;
  const since = V.state && V.state.latest ? '?since=' + V.state.latest.seq : '';
  try { rivenCheckTake(on == null ? await api('/api/riven-check' + since) : await postJson('/api/riven-check', { on })); }
  catch (e) { V.error = (e && e.message) || 'it did not answer'; }
  finally { V.busy = false; }
  rivenCheckDraw();
  rivenCheckWatch();
}

// Asked again every second while the check runs and its part is on the page.
function rivenCheckWatch() {
  const V = rivenCheck, on = !!(V.state && V.state.on);
  if (on && !V.timer) V.timer = setInterval(() => {
    if (!document.getElementById('rc-body') || !(rivenCheck.state && rivenCheck.state.on)) { clearInterval(rivenCheck.timer); rivenCheck.timer = null; return; }
    if (!document.hidden) rivenCheckAsk();
  }, 1000);
  if (!on && V.timer) { clearInterval(V.timer); V.timer = null; }
}

// A value as the card writes it: +120.5%, -34.2%, x1.45, +2.7.
function rivenCheckNumber(kind, n) {
  if (n == null || !isFinite(n)) return '\u2014';
  if (kind === 'faction') return 'x' + Number(n).toFixed(2);
  return (n >= 0 ? '+' : '\u2212') + (Math.round(Math.abs(n) * 10) / 10) + (kind === 'percent' ? '%' : '');
}

// Each sure reading against the inventory copy: { same, differ: [{ read, was }], away }.
function rivenCheckAgainst(kept, rivens, entriesOf) {
  const mine = (rivens || []).map(r => Object.assign({}, r, { weapon: String(r.weapon || '').replace(/ \(guessed: [^)]*\)$/, '').replace(/ Base$/, '') }));
  const out = { same: 0, differ: [], away: 0 };
  for (const k of kept || []) {
    const c = PantheonRiven.compareRead(k.read, mine, entriesOf);
    if (!c.found) out.away++; else if (c.same) out.same++; else out.differ.push({ read: k.read, was: c });
  }
  return out;
}

// Two cards of one weapon are a cycle's: the game has the old rolls at the left, whichever is picked.
function rivenCheckSide(cards, i) {
  return cards[0].read.weapon === cards[1].read.weapon ? (i ? 'New rolls' : 'Old rolls') : (i ? 'Right card' : 'Left card');
}

// A stat's roll as shown, 0 to 100, 100 the best: the highest good stat, the mildest curse.
function rivenCheckRoll(s) { return s.roll == null ? null : Math.round(100 * (s.curse ? 1 - s.roll : s.roll)); }

function rivenCheckCard(c, where) {
  const r = c.read, good = (r.stats || []).filter(s => !s.curse && s.roll != null);
  const mean = good.length ? Math.round(100 * good.reduce((t, s) => t + s.roll, 0) / good.length) : null;
  const row = s => el('tr', {}, el('td', {}, s.label + (s.curse ? ' (curse)' : '')), el('td', {}, rivenCheckNumber(s.kind, s.number)),
    el('td', {}, s.roll == null ? 'not clear' : el('span', { class: 'rc-roll' }, el('span', { class: 'rc-bar', 'aria-hidden': 'true' }, el('span', { style: 'width:' + rivenCheckRoll(s) + '%' })), String(rivenCheckRoll(s)))),
    el('td', { class: 'dim' }, s.least == null ? '' : rivenCheckNumber(s.kind, s.least) + ' to ' + rivenCheckNumber(s.kind, s.most)));
  const ranks = r.ranks || [];
  return el('div', { class: 'rc-card' }, el('h3', {}, (where ? where + ': ' : '') + (r.weapon + ' ' + (r.word || '')).trim(), c.sure ? null : el('span', { class: 'dim' }, ' (reading it once more to be sure)')),
    el('table', { class: 'data' }, el('tr', {}, ...['Stat', 'On the card', 'Roll', 'Could have been'].map(h => el('th', {}, h))), ...(r.stats || []).map(row)),
    el('p', {}, mean == null ? 'The numbers don\u2019t fit any rank, so one of them was probably read wrong.' : 'Roll: the good stats average ' + mean + ' of 100.',
      ranks.length > 1 ? el('span', { class: 'dim' }, ' Worked out for rank ' + r.rank + '. The numbers would also fit rank ' + ranks.filter(k => k !== r.rank).join(' or ') + ', with other rolls.') : null),
    typeof rivenSuitLine === 'function' ? rivenSuitLine(c) : null);
}

function rivenCheckBody() {
  const V = rivenCheck, s = V.state, on = !!(s && s.on), out = [];
  out.push(el('div', { class: 'row-actions' }, el('button', { class: 'btn ' + (on ? 'btn-secondary' : 'btn-main'), type: 'button', disabled: V.busy && !s ? true : null, onclick: () => rivenCheckAsk(!on) }, on ? 'Stop' : 'Read the Riven on the screen'),
    el('span', { class: 'dim', role: 'status' }, on ? (!s.game ? 'Waiting for Warframe to run.' : s.starting ? 'Starting\u2026' : s.latest && Date.now() - s.seenAt < 8000 ? 'Reading. Cycle on, each new set of rolls is read by itself.' : s.near ? 'It sees a card but can\u2019t read its ' + (s.near === 'name' ? 'name' : 'numbers') + ' yet.' : 'Looking for a Riven card. Open one in the game\u2019s Mods screen.') : (s && RC_WHY[s.why]) || '')));
  if (V.error) out.push(el('p', { class: 'warn', role: 'alert' }, 'Pantheon\u2019s helper didn\u2019t answer (' + V.error + ').'));
  if (s && s.error) out.push(el('p', { class: 'warn' }, s.error));
  const cards = (s && s.latest && s.latest.cards) || [];
  cards.forEach((c, i) => out.push(rivenCheckCard(c, cards.length > 1 ? rivenCheckSide(cards, i) : '')));
  if (cards.length) out.push(el('p', { class: 'dim' }, 'A roll of 0 is the lowest this stat could have been on this Riven, 100 the highest. For a curse it is the other way round: 100 is the mildest it could have been.'));
  if (V.kept.length && typeof account !== 'undefined' && account && typeof gameScreenRow === 'function') {
    const a = rivenCheckAgainst(V.kept, account.rivens, t => { const row = gameScreenRow(t); return row && row.entry && row.entry.upgradeEntries; }), n = a.same + a.differ.length;
    out.push(el('p', {}, n ? 'Checked against your inventory: ' + a.same + ' of ' + n + ' read right.' : 'None of the Rivens read is in your inventory copy yet.',
      n && a.away ? el('span', { class: 'dim' }, ' ' + a.away + ' more ' + (a.away === 1 ? 'isn\u2019t' : 'aren\u2019t') + ' in the copy, such as rolls you cycled since.') : null));
    if (a.differ.length) out.push(el('ul', {}, ...a.differ.map(d => el('li', {}, d.read.weapon + ' ' + (d.read.word || '') + ': ' + d.read.stats.map((x, i) => ({ x, w: d.was.stats[i] })).filter(p => p.w && !p.w.same)
      .map(p => p.x.label + ' read as ' + rivenCheckNumber(p.x.kind, p.x.number) + ', your inventory says ' + rivenCheckNumber(p.x.kind, p.w.real)).join('; ')))));
  }
  return out;
}

function rivenCheckDraw() {
  const body = document.getElementById('rc-body');
  if (!body) return;
  // (asked once a second: the page is only touched when what it says has changed)
  const next = el('div', {}, ...rivenCheckBody());
  if (next.innerHTML === body.innerHTML) return;
  const had = document.activeElement && body.contains(document.activeElement);
  body.replaceChildren(...next.childNodes);
  if (had) { const b = body.querySelector('button'); if (b) b.focus(); }
}

function rivenCheckSection() {
  const body = el('div', { id: 'rc-body' }, ...rivenCheckBody());
  // The state is asked for once when the tab opens (a check may still run from before), then only while it runs.
  if (!rivenCheck.asked) { rivenCheck.asked = true; setTimeout(() => rivenCheckAsk(), 0); } else rivenCheckWatch();
  return el('section', { class: 'card section', 'aria-labelledby': 'rc-head' }, el('h2', { id: 'rc-head' }, 'Riven check'),
    el('p', {}, 'Open a Riven in the game, or its cycling screen, and Pantheon reads the card and shows how good each roll is, here and over the game. It reads pictures of the Warframe window only and keeps none. English game text only; Kitgun, Zaw and companion weapon Rivens aren\u2019t read yet.'), body);
}
