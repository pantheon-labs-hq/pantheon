// Pantheon engine: the Simulacrum live mode's core (wave G [65]): which enemies the Simulacrum loaded, read from the
// game's log, matched to the WARFRAME Wiki's enemy table so a hit check can be offered against what is on the floor.
// Pure: it takes log lines the caller already has (EE.log is read-only, and only with the eelog setting on) and returns
// names; nothing is captured, saved or sent. The owner paused the Simulacrum work on 2026-11-23; this part needs no
// decision of his and is not shown on any page yet.
//
// The log line (seen by the live watch in the owner's log, 2026-12-13, handoff note; made-up lines in the tests):
//   "<seconds> Sys [Info]: Queueing enemy resource load for: /Lotus/Types/Enemies/<faction>/.../<Agent>"
// Whether it is also written in other missions was not checked: only the lines after the Simulacrum was entered and before
// the next place are taken as its spawns. Entering is told by the live reader ("In the Simulacrum": an MT_ASSASSINATION sync
// with an empty location, entered from the Sanctuary); here the caller passes the stretch of lines inside it.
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
  // path -> { name, faction }. A path some enemies share keeps the first name.
  function enemyIndex(table) {
    const map = new Map();
    for (const [key, row] of Object.entries((table && table.data) || table || {})) {
      const g = row && row.General;
      const path = g && typeof g.InternalName === 'string' ? g.InternalName : '';
      if (path && !map.has(path)) map.set(path, { name: String(g.Name || key), faction: String(g.Faction || '') });
    }
    return map;
  }
  // What the Simulacrum loaded, named: [{ path, at, name, faction, known }]. An unknown path gets its last part in words
  // ("CorpusEliteRifleman" -> "Corpus Elite Rifleman") and known false. Props, drones and specters the table lacks stay
  // unknown, never guessed.
  function spawned(lines, index) {
    return enemyLoads(lines).map(e => {
      const hit = index && index.get(e.path);
      if (hit) return Object.assign({}, e, hit, { known: true });
      const leaf = e.path.split('/').pop().replace(/Agent$|Avatar$/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
      return Object.assign({}, e, { name: leaf, faction: '', known: false });
    });
  }

  const api = { LOAD, enemyLoads, enemyIndex, spawned };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonSimulacrum = api;
})(typeof window !== 'undefined' ? window : globalThis);
