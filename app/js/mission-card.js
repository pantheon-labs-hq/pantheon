// The end-of-mission summary (2026-12-25, the owner: "an end-of-mission summary card with kills, downs, time and loot,
// and compare it with your personal bests"): the figures of the mission just played, each beside your best in missions
// like it. Drawn at the top of Lachesis's Last mission and under Heimdall's; Home's tile names the new bests.
// The working-out is app/js/engine/mission-bests.js; this file only words it. It asks for nothing itself (main.js reads
// the tallies with the missions) and never shows a guess: a figure nobody recorded says so and why.
'use strict';

let missionTallies = [];   // /api/account/mission-tallies: each mission's kills and downs at its end, oldest first

// One working-out kept for each mission, until the missions, tallies or game counts are read again.
const missionCardKept = { of: [], byId: new Map() };
function missionSummary(m) {
  if (!m || typeof PantheonMissionBests === 'undefined') return null;
  const from = [accountMissions, missionTallies, killGames];
  if (from.some((x, i) => x !== missionCardKept.of[i])) { missionCardKept.of = from; missionCardKept.byId.clear(); }
  if (!missionCardKept.byId.has(m.id)) missionCardKept.byId.set(m.id, PantheonMissionBests.summary(m, { missions: accountMissions, tallies: missionTallies, games: killGames }));
  return missionCardKept.byId.get(m.id);
}

// (2026-12-25) The kills and downs of a mission for Lachesis's explorer: yours only. The squad's count, one with the other
// faction's kills in it, and a mission nobody followed give null.
const missionFightKept = { of: [], paired: null };
function missionFight(m) {
  const from = [accountMissions, missionTallies];
  if (!missionFightKept.paired || from.some((x, i) => x !== missionFightKept.of[i])) { missionFightKept.of = from; missionFightKept.paired = PantheonMissionBests.pairTallies(accountMissions, missionTallies); }
  const t = missionFightKept.paired.get(m.id) || null, k = PantheonMissionBests.killsOf(m, t, killGames[m.id]).you, you = t && t.you != null ? Number(t.you) : null;
  return { kills: k && !k.mixed ? k.n : null, killsAbout: !!(k && (k.shared || k.margin)), downs: you, downsAtLeast: !!(you != null && Number(t.unknown)) };
}

const MISSION_BEST_NAMES = { time: 'fastest', reach: 'furthest', kills: 'most kills', downs: 'fewest downs', credits: 'most credits' };
// "New best: fastest, most kills", or '' when there is none.
function missionBestsText(m) {
  const s = typeof PantheonMissionBests === 'undefined' ? null : missionSummary(m), list = s ? PantheonMissionBests.newBests(s) : [];
  return list.length ? 'New best: ' + list.map(id => (id === 'kills' && s.kills.whose === 'squad' ? 'most squad kills' : MISSION_BEST_NAMES[id])).join(', ') : '';
}

function missionClock(ms) {
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), two = n => String(n).padStart(2, '0');
  return (h ? h + ':' + two(Math.floor(s % 3600 / 60)) : String(Math.floor(s / 60))) + ':' + two(s % 60);
}
function missionReach(r) {
  if (r.unit === 'wave') return 'Wave ' + PantheonFormat.num(r.n);
  return PantheonFormat.plural(r.n, { conduit: 'conduit', pillar: 'pillar', reward: 'reward' }[r.unit]);
}
const missionKills = k => (k.margin || k.shared ? '~' : '') + PantheonFormat.num(k.n) + (k.margin ? ' \u00b1' + PantheonFormat.num(k.margin) : '');

// A figure's line about your best. word: how a value of it reads; close: what to say when the two can't be told apart.
function missionVersus(vs, word, close) {
  if (!vs) return '';
  if (vs.state === 'first') return 'The first one to compare with';
  const best = word(vs.best) + (vs.best.at ? ', ' + formatLocal(vs.best.at) : '');
  return vs.state === 'best' ? 'Best before: ' + best : vs.state === 'level' ? close + ' (' + best + ')' : 'Your best: ' + best;
}

// lines: the words under the number, empty ones left out.
function missionTile(name, value, vs, lines) {
  const known = value !== null;
  return el('section', { class: 'hero-card mission-tile' + (vs && vs.state === 'best' ? ' mission-best' : ''), 'data-mission-tile': name },
    el('div', { class: 'hero-kicker' }, name, vs && vs.state === 'best' ? el('span', { class: 'mission-best-mark' }, 'New best') : null),
    el('div', { class: 'hero-num' + (known ? '' : ' hero-none') }, el('b', {}, known ? value : 'Not known')),
    ...lines.filter(Boolean).map(t => el('div', { class: 'hero-sub' }, t)));
}

const MISSION_NO_TALLY = 'Pantheon wasn\'t following this mission as it ended, or it was played before Pantheon kept this';
// The card: a row of tiles and one line on what they are compared with. null for no mission.
function missionCard(m) {
  const s = missionSummary(m);
  if (!s) return null;
  const F = PantheonFormat, tiles = [], solo = (m.squadMax || 1) <= 1;
  tiles.push(missionTile('Time', s.time.n === null ? null : missionClock(s.time.n), s.time.vs,
    [missionVersus(s.time.vs, b => missionClock(b.n), 'Same as your best'), s.time.n === null ? 'The game\'s log didn\'t give it' : '']));
  if (s.reach) tiles.push(missionTile('How far', missionReach(s.reach), s.reach.vs, [missionVersus(s.reach.vs, missionReach, 'As far as your best')]));

  const k = s.kills;
  tiles.push(missionTile('Kills', k.n === null ? null : missionKills(k), k.vs, [
    k.n === null ? (k.why === 'no-count' ? 'The game\'s log counts enemies only for the host' : MISSION_NO_TALLY)
      : k.whose === 'squad' ? 'The whole squad\'s' + (k.yours ? '; yours about ' + F.num(k.yours.n) + ', shared out from the game\'s count for several missions' : '') : k.squad ? 'Yours; the squad\'s ' + missionKills(k.squad) : solo ? '' : 'Yours',
    k.mixed ? 'With those the other faction killed, so not compared' : k.shared ? 'Shared out from the game\'s count for several missions, so not compared' : '',
    missionVersus(k.vs, missionKills, 'Too close to your best to tell')]));

  const d = s.downs;
  tiles.push(missionTile('Downs', d.n === null ? null : (d.unknown ? 'At least ' : '') + F.num(d.n), d.vs, [
    d.n === null ? (d.why === 'no-name' ? 'The log didn\'t say which player is you' : MISSION_NO_TALLY) : '',
    d.unknown ? F.plural(d.unknown, 'down') + ' may be a player\'s or a companion\'s, so not compared' : '',
    d.killed ? 'Killed ' + F.plural(d.killed, 'time') : '',
    [d.mates ? 'Squad mates ' + F.num(d.mates) : '', d.companion ? 'Your companion ' + F.num(d.companion) : ''].filter(Boolean).join(' \u00b7 '),
    missionVersus(d.vs, b => F.plural(b.n, 'down'), 'As few as your best')]));

  const c = s.credits, gained = m.confidence === 'full' ? changeLines(m.changes, 3).gainedText : '';
  tiles.push(missionTile('Loot', c.n === null ? null : F.num(c.n) + ' credits', c.vs, [
    missionVersus(c.vs, b => F.num(b.n) + ' credits', 'Same as your best'),
    c.n !== null && c.why === 'boost' ? 'Not compared: whether a booster was running isn\'t known' : '',
    m.confidence === 'full' ? gained || 'No items gained' : m.confidence === 'shared-window' ? 'Items were counted together with other missions (below)' : 'Items not known: AlecaFrame wasn\'t running']));

  const about = s.compared === 'failed' ? 'Only missions that succeed are compared with your bests.'
    : s.compared === 'open' ? 'Not compared with your bests: this kind of mission goes differently each time.'
    : s.compared === 'joined' ? 'Not compared with your bests: you joined it after it had begun.'
    : s.compared === 'unknown' ? 'Not compared with your bests: the log didn\'t tell its place or mode.'
    : (s.earlier ? 'Compared with ' + F.plural(s.earlier, 'earlier mission') + ' like it' : 'Your first mission of this kind on record')
      + ': the same place, type, mode, enemy level and squad size (' + (solo ? 'solo' : PantheonFormat.num(m.squadMax) + ' players') + ').';
  return el('div', { class: 'mission-card', role: 'group', 'aria-label': 'Mission summary' }, el('div', { class: 'hero' }, ...tiles), el('p', { class: 'dim' }, about));
}

// (2026-12-28, the owner: a dialogue log for each mission) What was said on the radio in it, asked for when it is opened.
const missionRadioKept = new Map();   // mission id -> its lines
function missionRadio(m) {
  const box = el('div', {}), key = (currentAccountMeta() || {}).key;
  const show = lines => box.replaceChildren(lines.length ? radioTable(lines, m.startedAt) : el('p', { class: 'dim' }, 'No radio lines are kept for this mission. They are kept from this version on, when Pantheon is running and EE.log reading is on as the mission ends.'),
    lines.length ? el('p', { class: 'dim' }, RADIO_NOTE) : '');
  const ask = async () => {
    if (missionRadioKept.has(m.id)) { show(missionRadioKept.get(m.id)); return; }
    box.replaceChildren(el('p', { class: 'dim' }, 'Reading\u2026'));
    try {
      const lines = (await api('/api/account/mission-radio?key=' + key + '&at=' + Math.round(m.startedAt))).rows || [];
      if (lines.length) missionRadioKept.set(m.id, lines);
      show(lines);
    } catch (e) { box.replaceChildren(plainStatus(plainProblem('Couldn\'t read the radio lines.', e))); }
  };
  const part = plainDetails('lachesis.radio', 'What was said on the radio', box);
  part.addEventListener('toggle', () => { if (part.open) ask(); });
  if (part.open) ask();
  return part;
}

// The card for a mission of the live reading (Heimdall's Last mission), once it is in the records; else null. With it, the
// missions it belongs with (mission-groups.js), when it is one of three.
function missionCardLive(a) {
  const m = accountMissions && accountMissions[0];
  if (!a || !m || (a.node && m.node && a.node !== m.node) || Math.abs((m.startedAt || 0) - (a.startedAt || 0)) > 300000) return null;
  const card = missionCard(m), group = typeof missionGroupCard === 'function' ? missionGroupCard(m) : null;
  return card && group ? el('div', {}, card, group) : card;
}
