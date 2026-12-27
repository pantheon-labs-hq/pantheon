// Pantheon engine: the Simulacrum's spawned enemies (wave G [65], plan 62): which enemies the Simulacrum loaded, read
// from the game's log, matched to the WARFRAME Wiki's enemy table so the hit check can be offered against what is on
// the floor. Pure: it takes log lines or paths the caller already has (EE.log is read-only, and only with the eelog
// setting on) and returns names; nothing is captured, saved or sent. The owner lifted his pause of 2026-11-23 for this
// light step only (2026-12-18, "Accept proposal"); reading the screen while he shoots stays paused.
//
// The log line (seen by the live watch in the owner's log, 2026-12-13, handoff note; made-up lines in the tests):
//   "<seconds> Sys [Info]: Queueing enemy resource load for: /Lotus/Types/Enemies/<faction>/.../<Agent>"
// Whether it is also written in other missions was not checked: the live reader (helper/Pantheon.Live.psm1) keeps only
// the ones that come while the place is the Simulacrum ("In the Simulacrum": an MT_ASSASSINATION sync with an empty
// location, entered from the Sanctuary) and sends their paths as the activity's simEnemies.
'use strict';

(function (global) {
  const LOAD = /Queueing enemy resource load for:\s*(\/Lotus\/Types\/Enemies\/[A-Za-z0-9_/]{3,200})/;
  // Enemy paths in the order first loaded, each once: [{ path, at (the line's seconds, or null) }].
  function enemyLoads(lines) {
    const out = [], seen = new Set();
    for (const raw of lines || []) {
      const line = String(raw || ''), m = LOAD.exec(line);
      if (!m || seen.has(m[1])) continue;
      seen.add(m[1]);
      const t = /^\s*(\d+\.\d+)\s/.exec(line);
      out.push({ path: m[1], at: t ? Number(t[1]) : null });
    }
    return out;
  }
  // The wiki's enemy table (enemies.json's data: { <name>: { General: { Name, InternalName, Faction } } }) as
  // path -> { key (the table's own key, as the hit check's enemy list uses it), name, faction }. A path some enemies
  // share keeps the first name.
  function enemyIndex(table) {
    const map = new Map();
    for (const [key, row] of Object.entries((table && table.data) || table || {})) {
      const g = row && row.General;
      const path = g && typeof g.InternalName === 'string' ? g.InternalName : '';
      if (path && !map.has(path)) map.set(path, { key, name: String(g.Name || key), faction: String(g.Faction || '') });
    }
    return map;
  }
  // What the Simulacrum loaded, named: [{ path, at, name, faction, known }]. An unknown path gets its last part in words
  // ("CorpusEliteRifleman" -> "Corpus Elite Rifleman") and known false. Props, drones and specters the table lacks stay
  // unknown, never guessed.
  function spawned(lines, index) { return named(enemyLoads(lines), index); }
  // The same for paths already picked out (the live reader's simEnemies: [{ path, at }] or bare paths), each once.
  function named(loads, index) {
    const seen = new Set(), out = [];
    for (const raw of loads || []) {
      const e = typeof raw === 'string' ? { path: raw, at: null } : raw && typeof raw.path === 'string' ? { path: raw.path, at: raw.at == null ? null : Number(raw.at) } : null;
      if (!e || !/^\/Lotus\/Types\/Enemies\//.test(e.path) || seen.has(e.path)) continue;
      seen.add(e.path);
      const hit = index && index.get(e.path);
      if (hit) { out.push(Object.assign({}, e, hit, { known: true })); continue; }
      const leaf = e.path.split('/').pop().replace(/Agent$|Avatar$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
      out.push(Object.assign({}, e, { key: '', name: leaf, faction: '', known: false }));
    }
    return out;
  }

  // The enemies loaded, from the helper's answer to /api/live ({ setting, live: { activity, previous } }): the Simulacrum's
  // of now, else of just before; [] when neither is one.
  function loadsOf(answer) {
    const live = answer && answer.live;
    const sim = live ? [live.activity, live.previous].find(a => a && a.kind === 'hub' && a.name === 'Simulacrum' && Array.isArray(a.simEnemies) && a.simEnemies.length) : null;
    return sim ? sim.simEnemies : [];
  }

  const api = { LOAD, enemyLoads, enemyIndex, spawned, named, loadsOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonSimulacrum = api;
})(typeof window !== 'undefined' ? window : globalThis);
