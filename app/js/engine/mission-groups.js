// Pantheon engine: the three missions of one objective, kept together (2026-12-26, the owner: "track all three missions
// together as a group of missions, each with their own stats still"): a Deep or Temporal Archimedea, an Archon Hunt, a
// sortie. Pure: no page, file or network access. Input: the mission ledger (/api/missions), whose records stay as they
// are: a group only points at them, so every total, best and filter goes on counting each mission once.
// What tells them:
//   - an Archon Hunt or sortie: the game gives its three missions one id (periodic.sortieId, "<node>_Lite_<id>" for a
//     hunt) and names the step (periodic.step). A step tried again is another try of the same step, and all
//     three played again after they were won are a group of their own; the days between do not matter, the id is that
//     week's or day's alone. (Read in the owner's logs for Archon Hunts, 2026-12-25. No log of
//     a sortie was there: that it has its id the same way, without "Lite", is a guess until one is played.)
//   - an Archimedea: each mission names its week's deviation and, on a host, its place (archimedea { kind, deviation, n }).
//     A run is lost with a mission, so a failed one ends the group, and going back to the first begins the next.
//   - records from before these were kept: a hunt by its week, a sortie by its missions following on each other, an
//     Archimedea by its named first mission and the nameless ones right after it at the same place. Such a group says so (inferred).
// What it refuses: to guess. A step nobody recorded is missing, never assumed done, and a sum says how many missions it is from.
'use strict';

(function (global) {
  const OF = 3;
  const TITLES = { deep: 'Deep Archimedea', temporal: 'Temporal Archimedea', archon: 'Archon Hunt', sortie: 'Sortie' };
  const RUN_GAP_MS = 2 * 3600000;   // an Archimedea's next mission starts from the end of the last one: later than this it is another run
  const num = v => (v === null || v === undefined || v === '' || typeof v === 'boolean' || !Number.isFinite(Number(v)) ? null : Number(v));

  // A sortie's id, or '' for none.
  function sortieIdOf(m) {
    const x = /_([0-9a-f]{24})$/i.exec(String((m && m.periodic && m.periodic.sortieId) || ''));
    return x ? x[1].toLowerCase() : '';
  }
  // Both carry a sortie id; the game's own words ("Elara (Jupiter) - Archon Hunt") tell them apart, on any of the three.
  const isArchon = m => /_Lite_/i.test(String((m.periodic && m.periodic.sortieId) || '')) || /archon hunt/i.test((m.mode || '') + '|' + (m.variant || ''));
  const isSortie = m => /^sortie$/i.test(m.mode || '') || /^sortie$/i.test(m.variant || '');
  const nodeKey = m => (m.node || '') + '|' + (m.missionType || '');
  const WEEK_MS = 7 * 86400000, MONDAY_MS = 4 * 86400000;   // the Archon Hunt changes on Mondays, 00:00 UTC (1970-01-05 was one)
  const FOLLOWS_MS = 3600000;   // an old sortie's missions were 38 to 264 s apart; an hour leaves room for a break

  function sorties(list) {
    const byId = new Map();
    const put = (id, m) => { if (!byId.has(id)) byId.set(id, []); byId.get(id).push(m); };
    let run = null;   // the old sortie being followed: { id, last, nodes: node -> won }
    for (const m of list) {
      const id = sortieIdOf(m);
      if (id) put(id, m);
      else if (isArchon(m)) put('week-' + Math.floor(((m.startedAt || 0) - MONDAY_MS) / WEEK_MS), m);
      else if (isSortie(m)) {
        const k = nodeKey(m);
        if (!run || (m.startedAt || 0) - (run.last.endedAt || run.last.startedAt || 0) > FOLLOWS_MS || run.nodes.get(k) === true || (!run.nodes.has(k) && run.nodes.size >= OF)) run = { id: 'from-' + m.id, last: m, nodes: new Map() };
        run.last = m; run.nodes.set(k, m.outcome === 'succeeded'); put(run.id, m);
      }
    }
    return [...byId.entries()].flatMap(([id, all]) => roundsOf(all).map((ms, i) => {
      const steps = new Map();
      for (const m of ms) { const k = nodeKey(m); if (!steps.has(k)) steps.set(k, []); steps.get(k).push(m); }
      const stepOf = tries => tries.reduce((n, m) => n || num(m.periodic && m.periodic.step), null) || null;
      const rows = [...steps.values()].map(tries => ({ n: stepOf(tries), tries })).sort((a, b) => (a.n && b.n ? a.n - b.n : 0));
      return build(all.some(isArchon) ? 'archon' : 'sortie', i ? id + '-' + (i + 1) : id, rows, !/^[0-9a-f]{24}$/.test(id));
    }));
  }
  // One id's missions, a list for each time through. The same hunt can be played again in its week: once all three were
  // won, going to another step than the last one begins the next time through (before, both stood as one hunt of six
  // missions, the first three as "earlier tries"). The last step again stays with them: another go at it.
  function roundsOf(ms) {
    const out = []; let won = null, last = null;
    for (const m of ms) {
      const k = nodeKey(m);
      if (!won || (won.size >= OF && k !== last)) { out.push([]); won = new Set(); }
      out[out.length - 1].push(m); last = k;
      if (m.outcome === 'succeeded') won.add(k);
    }
    return out;
  }
  // An Archimedea mission's marks: the record's own, or for one kept before they were (parser 28 and older): its name, or
  // that it is nameless and began the moment the one before it ended, in the same session and place. The moment alone
  // proves nothing (other missions follow on so too).
  function marksOf(m, before) {
    const a = m.archimedea;
    if (a && (a.kind === 'CT_LAB' || a.kind === 'CT_HEX')) return { kind: a.kind, deviation: a.deviation || null, n: num(a.n), old: false };
    const word = /^(Deep|Temporal) Archimedea\b/.exec(m.name || '');
    if (word) return { kind: word[1] === 'Deep' ? 'CT_LAB' : 'CT_HEX', deviation: null, n: 1, old: true };
    const p = before && before.mark;
    if (p && p.old && p.n < OF && !m.name && m.kind === 'mission' && before.m.outcome === 'succeeded' && m.node && m.node === before.m.node && m.sessionStartedAt === before.m.sessionStartedAt
      && Math.abs((m.startedAt || 0) - (before.m.endedAt || 0)) <= 1000) return { kind: p.kind, deviation: null, n: p.n + 1, old: true };
    return null;
  }

  function archimedeas(list) {
    const out = [], marks = new Map(); let before = null;
    for (const m of list) { const mark = marksOf(m, before); if (mark) marks.set(m, mark); before = { m, mark }; }
    for (const [code, kind] of [['CT_LAB', 'deep'], ['CT_HEX', 'temporal']]) {
      let run = null;
      for (const m of list) {
        const a = marks.get(m);
        if (!a || a.kind !== code) continue;
        const n = a.n, last = run && run[run.length - 1], lastN = last ? marks.get(last).n : null;
        const next = !last || run.length >= OF || last.outcome === 'failed' || last.outcome === 'aborted'
          || (a.deviation && run.some(x => marks.get(x).deviation === a.deviation)) || (n !== null && (n === 1 || (lastN !== null && n <= lastN)))
          || (m.startedAt || 0) - (last.endedAt || last.startedAt || 0) > RUN_GAP_MS;
        if (next) { run = []; out.push({ kind, run }); }
        run.push(m);
      }
    }
    return out.map(g => build(g.kind, String(g.run[0].id), g.run.map(m => ({ n: marks.get(m).n, tries: [m] })), g.run.some(m => marks.get(m).old)));
  }

  // steps: [{ n, tries (oldest first) }] in the order they were first played.
  // inferred: put together without the game's own marks.
  function build(kind, id, steps, inferred) {
    const missions = steps.flatMap(s => s.tries).sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    // A step's number is said when the log gave it, or when all three are there and the order alone tells it.
    const all = steps.length === OF;
    const rows = steps.map((s, i) => ({ n: s.n !== null ? s.n : all ? i + 1 : null, tries: s.tries, mission: s.tries[s.tries.length - 1], done: s.tries.some(m => m.outcome === 'succeeded') }));
    const done = rows.filter(r => r.done).length, last = missions[missions.length - 1];
    const lost = (kind === 'deep' || kind === 'temporal') && (last.outcome === 'failed' || last.outcome === 'aborted');
    // done: how many are known to be won; state: 'done' (all three), 'lost' (an Archimedea ended by a lost mission), else 'part'.
    return { key: kind + ':' + id, kind, title: TITLES[kind], of: OF, steps: rows, missions, done, inferred: !!inferred, state: done >= OF ? 'done' : lost ? 'lost' : 'part',
      startedAt: missions[0].startedAt || 0, lastAt: last.startedAt || 0 };
  }

  // Every group of the ledger, newest last mission first.
  function groups(missions) {
    const list = (missions || []).filter(Boolean).slice().sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    return sorties(list).concat(archimedeas(list)).sort((a, b) => b.lastAt - a.lastAt);
  }
  // Mission id -> its group.
  function indexOf(list) {
    const out = new Map();
    for (const g of list || []) for (const m of g.missions) out.set(m.id, g);
    return out;
  }

  // The group's own sums, over every try. fight(m) gives { kills, killsAbout, downs, downsAtLeast } (mission-card.js
  // missionFight). Each is { n, known, about } with known: from how many of the missions; n null when from none.
  function sums(g, fight) {
    const add = (pick) => { let n = 0, known = 0, about = false; for (const m of g.missions) { const v = pick(m); if (v && num(v.n) !== null) { n += num(v.n); known++; if (v.about) about = true; } } return { n: known ? n : null, known, about }; };
    const f = new Map(g.missions.map(m => [m, (fight && fight(m)) || {}]));
    return { count: g.missions.length, time: add(m => ({ n: num(m.inMissionMs) > 0 ? m.inMissionMs : num(m.durationMs) > 0 ? m.durationMs : null })),
      kills: add(m => ({ n: f.get(m).kills, about: f.get(m).killsAbout })), downs: add(m => ({ n: f.get(m).downs, about: f.get(m).downsAtLeast })),
      credits: add(m => ({ n: m.creditsReward })), standing: add(m => ({ n: m.standingXp })) };
  }

  // What was earned over the group, from the inventory checks: { changes, known, others }. A check that covered several
  // missions counts once, and only when all of them are this group's (others: the missions left out for that).
  function earned(g) {
    const changes = {}, seen = new Map(); let known = 0, others = 0;
    const put = ch => { for (const [k, p] of Object.entries(ch || {})) { const d = (num(p && p[1]) || 0) - (num(p && p[0]) || 0); changes[k] = [0, ((changes[k] || [0, 0])[1]) + d]; } };
    for (const m of g.missions) {
      if (m.confidence === 'full') { put(m.changes); known++; }
      else if (m.confidence === 'shared-window' && m.snapshots) { const k = m.snapshots.before + '|' + m.snapshots.after; if (!seen.has(k)) seen.set(k, []); seen.get(k).push(m); }
    }
    for (const ms of seen.values()) { if (ms.length === ms[0].windowMissions) { put(ms[0].changes); known += ms.length; } else others += ms.length; }
    return { changes, known, others };
  }

  // The rows of a mission list, newest first, with each group's missions together where its newest one stands, in the
  // order played: [{ mission } | { group, missions (those of the group in the list) }]. most: how many missions; a group is
  // never cut in two.
  function rows(list, byId, most) {
    const out = [], placed = new Set(), here = new Map(); let count = 0;
    for (const m of list) { const g = byId.get(m.id); if (g) { if (!here.has(g)) here.set(g, []); here.get(g).push(m); } }
    for (const m of list) {
      const g = byId.get(m.id);
      if (g && placed.has(g)) continue;
      if (most && count >= most) break;
      if (g) { placed.add(g); const ms = here.get(g).slice().sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0)); out.push({ group: g, missions: ms }); count += ms.length; }
      else { out.push({ mission: m }); count++; }
    }
    return out;
  }

  const api = { OF, groups, indexOf, sums, earned, rows };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonMissionGroups = api;
})(typeof window !== 'undefined' ? window : globalThis);
