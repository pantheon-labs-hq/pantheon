// Pantheon engine: a mission's summary against your own bests (2026-12-25, the owner: "an end-of-mission summary card
// with kills, downs, time and loot, and compare it with your personal bests"). Pure: no page, file or network access.
// Input: the mission ledger (/api/missions), the tallies kept at each mission's end (/api/account/mission-tallies,
// helper/Pantheon.MissionTally.psm1) and the game's own kill counts (/api/account/kill-check).
// What it refuses:
//   - to compare unlike missions: likeKey says what must be the same (place, type, mode, levels, squad size and more);
//   - to guess: a figure nothing recorded is null with the reason why, never 0;
//   - to call an uncertain count a best: a kill count with a margin is one only when it beats the best beyond both margins.
'use strict';

(function (global) {
  const V = global.PantheonVocab || (typeof require === 'function' ? require('./vocab.js') : null);
  const ENDLESS = new Set(V.codes('missionType', e => !!e.endless).concat(['MT_ARMAGEDDON', 'MT_PURIFY', 'MT_EVACUATION', 'MT_ENDLESS_EXTERMINATION']));
  // The types with one end to reach, where faster is better. A type in neither list gets no time comparison.
  const FINITE = new Set(['MT_ASSASSINATION', 'MT_ASSAULT', 'MT_CAPTURE', 'MT_COUNTER_INTEL', 'MT_EXTERMINATION', 'MT_HIVE', 'MT_INTEL', 'MT_MOBILE_DEFENSE',
    'MT_PURSUIT', 'MT_RACE', 'MT_RESCUE', 'MT_RETRIEVAL', 'MT_SABOTAGE', 'MT_VAULTS']);
  // Places to roam and runs whose course differs each time: Bounties and Mission Records have records of their own.
  const OWN_WAY = new Set(['MT_LANDSCAPE', 'MT_TAU_WAR', 'MT_PVP', 'MT_ARENA', 'MT_DEFAULT']);
  const KINDS = ['mission', 'railjack', 'nightwalk'];
  const SAME_MS = 2000;     // two starts this close are one mission, whatever place either was given
  const NEAR_MS = 300000;   // the live reading and the ledger may time a start a little apart (as the trails: 5 minutes)

  const num = v => (v === null || v === undefined || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));
  const isEndless = m => ENDLESS.has(m.missionType);

  // What two missions must share to be set against each other, as one text; or why this one is not compared.
  // { key } | { why: 'open' | 'unknown' | 'joined' }
  function likeKey(m) {
    if (!m || (m.kind && !KINDS.includes(m.kind)) || OWN_WAY.has(m.missionType) || m.tau || (m.jobs || []).length || m.quest) return { why: 'open' };
    if (!m.node || !m.missionType || m.steelPath == null) return { why: 'unknown' };
    if (m.joinedInProgress) return { why: 'joined' };
    const lv = m.enemyLevels || {}, per = m.periodic || {};
    return { key: [m.kind || 'mission', m.node, m.missionType, m.steelPath ? 'SP' : '', m.variant || 'normal', m.faction || '', m.tier == null ? '' : m.tier,
      lv.min == null ? '' : lv.min, lv.max == null ? '' : lv.max, m.maxWaves || '', m.fissure ? 'fissure' : '', m.alert ? 'alert' : '',
      m.invasion ? 'invasion ' + (m.invasion.side || '') : '', per.sortieId ? 'sortie' : '', per.tag || '', m.squadMax || 1].join('|') };
  }

  // Each mission's tally: the one whose start is nearest, within NEAR_MS, at the same node; a tally goes to one mission.
  // With the same start the node is not asked for: a tally written again as the next mission loads can carry the next
  // one's place (2026-12-26, seen in a real mission).
  // Map: mission id -> tally.
  function pairTallies(missions, tallies) {
    const pairs = [], out = new Map(), used = new Set();
    const ts = (tallies || []).filter(t => t && num(t.startedAt) != null).sort((a, b) => a.startedAt - b.startedAt);
    if (!ts.length) return out;
    for (const m of missions || []) {
      const at = num(m && m.startedAt);
      if (at == null) continue;
      let lo = 0, hi = ts.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ts[mid].startedAt < at - NEAR_MS) lo = mid + 1; else hi = mid; }
      for (let i = lo; i < ts.length && ts[i].startedAt <= at + NEAR_MS; i++) {
        const d = Math.abs(ts[i].startedAt - at);
        if (d > SAME_MS && ts[i].node && m.node && ts[i].node !== m.node) continue;
        pairs.push({ m, i, d });
      }
    }
    pairs.sort((a, b) => a.d - b.d);
    for (const p of pairs) if (!out.has(p.m.id) && !used.has(p.i)) { out.set(p.m.id, ts[p.i]); used.add(p.i); }
    return out;
  }

  // The kills known of a mission. whose: 'you' (alone, or the game's count of yours in a squad) or 'squad'. margin: how
  // far off it may be; shared: the game's count for several missions shared out, whose margin nobody knows; mixed: the
  // other faction's kills are in it. Neither of those two is ever compared.
  // { you: { n, margin } | null, squad: ... | null }
  function killsOf(m, tally, game) {
    const solo = (m.squadMax || 1) <= 1, out = { you: null, squad: null };
    if (tally && num(tally.kills) != null) out[solo ? 'you' : 'squad'] = { n: num(tally.kills), margin: tally.killsExact ? 0 : num(tally.margin) || 0, mixed: !!tally.crossfire && !tally.killsExact };
    if (game && num(game.kills) != null && (game.exact || !out.you)) out.you = { n: num(game.kills), margin: 0, shared: !game.exact };
    return out;
  }

  // How far an endless mission went: { n, unit: 'wave' | 'conduit' | 'pillar' | 'reward' } or null.
  function reachOf(m) {
    if (!isEndless(m)) return null;
    const o = m.objective || {}, e = m.endless || {};
    if (o.kind === 'defense' && num(o.waves)) return { n: num(o.waves), unit: 'wave' };
    if (o.kind === 'disruption' && num(o.conduitsHeld) != null) return { n: num(o.conduitsHeld), unit: 'conduit' };
    if (o.kind === 'cascade' && num(o.pillars)) return { n: num(o.pillars), unit: 'pillar' };
    return num(e.rewards) ? { n: num(e.rewards), unit: 'reward' } : null;
  }

  // What boosted the credits, as one text; null when nobody knows.
  function creditBoost(m) {
    const b = m.boosted;
    if (!b || typeof b !== 'object') return null;
    const list = Array.isArray(b.list) ? b.list : [];
    if (!list.length && !b.known) return null;
    return list.filter(x => x && /credit|money/i.test(String(x.type))).map(x => [x.source, x.type, x.value, x.whole !== false].join('/')).sort().join(',');
  }

  // One figure against the same figure of the missions before: { n, margin }. want: 1 more is better, -1 less is better.
  // state: 'first' (nothing to compare with), 'best', 'level' (the same, or too close to tell apart), 'behind'.
  function against(now, before, want) {
    let best = null;
    for (const b of before) if (b && num(b.n) != null && (!best || (b.n - best.n) * want > 0)) best = b;
    const count = before.filter(b => b && num(b.n) != null).length;
    if (!best) return { state: 'first', best: null, count };
    const gap = (now.n - best.n) * want, slack = (now.margin || 0) + (best.margin || 0);
    return { state: gap > slack ? 'best' : Math.abs(gap) <= slack ? 'level' : 'behind', best, count };
  }

  // The card of a mission. from: { missions, tallies, games }. Only missions before this one that succeeded are its
  // bests, and only a mission that succeeded can set one.
  // { compared: true | 'open' | 'unknown' | 'joined' | 'failed', earlier: how many like missions before it,
  //   time: { n (ms) | null, vs }, reach: { n, unit, vs } | null, kills: { n | null, margin, whose, shared, mixed, squad, yours, vs, why },
  //   downs: { n | null, killed, mates, companion, unknown, vs, why }, credits: { n | null, vs, why } }
  // vs: against()'s answer, or null when the figure is not compared. squad, yours: the other count beside the one shown, or null.
  function summary(m, from) {
    const f = from || {}, all = (f.missions || []).filter(Boolean), games = f.games || {};
    const tallies = f.paired || pairTallies(all, f.tallies);
    const like = likeKey(m), won = m.outcome === 'succeeded';
    const compared = like.why ? like.why : won ? true : 'failed';
    const before = compared === true ? all.filter(x => x.id !== m.id && x.outcome === 'succeeded' && (x.startedAt || 0) < (m.startedAt || 0) && likeKey(x).key === like.key) : [];
    const vs = (now, pick, want) => (compared === true ? against(now, before.map(x => { const v = pick(x); return v ? Object.assign({ at: x.startedAt, id: x.id }, v) : null; }), want) : null);
    const tally = tallies.get(m.id) || null;

    // To the second, as it is shown. (2026-12-27) Without the time the pause menu held a mission played alone, where it is known.
    const timeOf = x => {
      const ms = num(x.inMissionMs) || 0, held = num((tallies.get(x.id) || {}).pausedMs) || 0;
      return ms > 0 ? { n: Math.round((ms > held ? ms - held : ms) / 1000) * 1000 } : null;
    };
    const t = timeOf(m), time = { n: t ? t.n : null, vs: t && FINITE.has(m.missionType) ? vs(t, timeOf, -1) : null };

    const r = reachOf(m), reach = r ? Object.assign({}, r, { vs: vs(r, x => { const q = reachOf(x); return q && q.unit === r.unit ? q : null; }, 1) }) : null;

    const usable = q => (q && !q.shared && !q.mixed ? q : null);
    // Yours first. But the game's count of yours is nearly always shared out over several missions (the profile is read
    // about every 2 hours of play) and so never compared: then the squad's own count goes first, when that can be
    // (2026-12-26: about half of the real missions had no kill comparison although the squad's count was there).
    const k = killsOf(m, tally, games[m.id]), whose = k.you && (usable(k.you) || !usable(k.squad)) ? 'you' : k.squad ? 'squad' : null, kn = whose ? k[whose] : null;
    const kills = kn ? { n: kn.n, margin: kn.margin, whose, shared: !!kn.shared, mixed: !!kn.mixed, squad: whose === 'you' && k.squad ? k.squad : null, yours: whose === 'squad' ? k.you : null,
      vs: usable(kn) ? vs(kn, x => usable(killsOf(x, tallies.get(x.id), games[x.id])[whose]), 1) : null }
      : { n: null, vs: null, why: tally ? 'no-count' : 'no-tally' };

    const downsOf = x => (x && num(x.you) != null ? { n: num(x.you) } : null);
    const d = downsOf(tally);
    const downs = { n: d ? d.n : null, killed: tally ? num(tally.youKilled) : null, mates: tally ? num(tally.mates) : null, companion: tally ? num(tally.companion) : null,
      unknown: tally ? num(tally.unknown) || 0 : 0, why: d ? null : tally ? 'no-name' : 'no-tally' };
    // (a down the log ties to nobody may be yours: the count is then a least one, and no best)
    downs.vs = d && !downs.unknown ? vs(d, x => { const y = tallies.get(x.id); return y && !num(y.unknown) ? downsOf(y) : null; }, -1) : null;

    const boost = creditBoost(m), c = num(m.creditsReward), credits = { n: c, vs: null, why: c != null && boost === null ? 'boost' : null };
    if (c != null && boost !== null) credits.vs = vs({ n: c }, x => (num(x.creditsReward) != null && creditBoost(x) === boost ? { n: num(x.creditsReward) } : null), 1);
    return { compared, earlier: before.length, time, reach, kills, downs, credits };
  }

  // The new bests of a summary, in the card's order: ['time', 'reach', 'kills', 'downs', 'credits'].
  function newBests(s) { return s ? ['time', 'reach', 'kills', 'downs', 'credits'].filter(id => s[id] && s[id].vs && s[id].vs.state === 'best') : []; }

  const api = { likeKey, pairTallies, killsOf, reachOf, creditBoost, against, summary, newBests, isEndless };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonMissionBests = api;
})(typeof window !== 'undefined' ? window : globalThis);
