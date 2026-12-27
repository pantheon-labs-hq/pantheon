// Pantheon engine: how your farming of one thing has gone (2026-12-25; the owner: "track drop rates across runs, so you can
// see how close you are to a relic or part you're farming"). Pure functions: no page, no clock, no file or network access.
//
// From the saved missions (/api/missions) and the drop tables (engine/drops.js) it counts how often the thing COULD have
// dropped for the player, and works out the chance that it would have dropped at least once in that many tries.
//
// Every try is its own chance: a drop is never "due", and runs without it change nothing for the next. So what is
// said about the runs to come (`next`) goes by the chance of a run alone, never by how many were played.
//
// What counts as a try, and where it is learned from. Only what the records tell surely is counted:
//  - a mission whose node's own table lists it, and that succeeded: one try, or in a mode with rotations one try for each
//    reward of that rotation (engine/play.js, rotations: as the game's log paid them out, Defense by its waves,
//    Disruption by its conduits; Spy one of A, B, C for the 1st, 2nd, 3rd vault);
//  - an Arbitration: its own table, A A B B, then C;
//  - a relic the player opened: one try at the relic's chance for its refinement (relicOpens). Squad mates' relics add
//    to the real chance and are not counted, since the log names the squad's relics but not whose they are.
// Rotation rules: the wiki's Mission Rewards page; a fissure also pays the mission's usual rewards: the wiki's Void
// Fissure page (both read 2026-12-25) [S].
// What cannot be counted is named with a reason (WHY), never guessed: enemies' own drops, caches, bounties, sorties...
// Whether it did drop comes from the inventory read before and after a mission (the record's `changes`), or, for a relic,
// from the log's line for the player's own relic. A run with neither is told as "not known".
'use strict';

(function (global) {
  const key = s => PantheonCodex.nameKey(s);
  const plainId = id => PantheonCodex.idOf(id);
  const WHY = {
    rounds: 'the game\'s log did not tell which rewards were paid',
    caches: 'it is in hidden caches there, and Pantheon can\'t tell whether you found them',
    special: 'an invasion, sortie, alert, quest or Nightmare mission pays by its own rules',
    mode: 'another kind of mission was played there',
    lists: 'the drop tables hold different reward lists for that mission, and Pantheon can\'t tell which one paid',
    relic: 'Pantheon can\'t tell which of the squad\'s relics was yours'
  };
  // Drop sources no run of which can be counted, by the source's kind (engine/drops.js).
  const NOT_COUNTED = { Enemy: 'enemies', Bounty: 'bounties', Sortie: 'the Sortie', Activity: 'special activities', Key: 'key missions', Syndicate: 'syndicate offerings' };
  const SPECIAL = /\b(sortie|archon|nightmare)\b/i;

  // A relic's name as the drop tables have it, without its refinement: "Lith A1 Intact", "Lith A1 Relic" -> "Lith A1".
  function relicBase(name) { return String(name || '').replace(/\s*\((Intact|Exceptional|Flawless|Radiant)\)$/i, '').replace(/\s+(Intact|Exceptional|Flawless|Radiant|Relic)$/i, ''); }
  // The name the drop tables use for a thing: an inventory relic ("Lith A1 Intact") is "Lith A1 Relic" there.
  function tableName(name) { return /^(Lith|Meso|Neo|Axi|Requiem)\s+\S+\s+(Intact|Exceptional|Flawless|Radiant)$/i.test(String(name || '')) ? relicBase(name) + ' Relic' : String(name || ''); }

  function isSpecial(m) {
    return !!(m.invasion || m.quest || m.kind === 'quest' || m.alert || (m.periodic && m.periodic.sortieId) || SPECIAL.test([m.name, m.mode, m.variant].filter(Boolean).join(' ')));
  }
  // The rewards of each rotation a mission paid the player, { A, B, C }, or null when the record does not tell.
  function rotationsOf(m, arbitration) {
    const o = m.objective || null, logged = !!(m.endless && (m.endless.rotations || []).length);
    if (o && o.kind === 'spy') { const n = Math.max(0, Number(o.cracked) || 0); return { A: n >= 1 ? 1 : 0, B: n >= 2 ? 1 : 0, C: n >= 3 ? 1 : 0 }; }
    // Some reward's rotation was not read ('?'), or waves were counted in a squad joined on the way: not known surely.
    if (logged && m.endless.rotations.some(r => r !== 'A' && r !== 'B' && r !== 'C')) return null;
    if (!logged && m.joinedInProgress) return null;
    const r = PantheonPlay.rotations(o, m.outcome, m.endless, arbitration);
    return r ? { A: r.A, B: r.B, C: r.C } : (o && o.kind === 'defense' && o.waves) ? { A: 0, B: 0, C: 0 } : null;
  }

  // The relics the player opened in a mission: { opens: [{ path, count }], rewards (what the player's own relic gave, as
  // game paths; null when the log does not tell), sure }. sure false: relics were opened, whose is not known.
  function relicOpens(m) {
    const f = m && m.fissure, relics = (f && f.relics) || [], own = (f && f.rewards) || [], rounds = Number(f && f.rounds) || 0;
    if (!relics.length || !(rounds || own.length)) return null;
    // One kind of relic in the whole squad, and the log gives the player's own reward: it was that one.
    if (relics.length === 1 && own.length) return { opens: [{ path: relics[0], count: own.length }], rewards: own, sure: true };
    if (relics.length === 1 && (m.squadMax || 0) === 1) return { opens: [{ path: relics[0], count: rounds }], rewards: null, sure: true };
    // Else by the inventory: a relic of the squad's that the player has fewer of after this very mission.
    if (m.confidence === 'full' && m.changes) {
      const opens = []; let n = 0;
      for (const path of relics) {
        const pair = m.changes['MiscItems|' + path], used = pair ? (Number(pair[0]) || 0) - (Number(pair[1]) || 0) : 0;
        if (used > 0) { opens.push({ path, count: used }); n += used; }
      }
      if (n && n <= Math.max(rounds, own.length)) return { opens, rewards: own.length === n ? own : null, sure: true };
    }
    return { opens: [], rewards: own.length ? own : null, sure: false };
  }

  // The missions sorted once for every thing asked about, so one thing costs only the missions at its own places.
  // ctx: { nameOf(path) -> the catalogue's name or '', nodeOf(m) -> { name, planet } or null }.
  // Returns { places: Map "node|planet" -> [m], arbitrations: [m], relics: Map "<relic>|<Refinement>" -> [{ m, count,
  // rewards }], unsure: Map relic -> [m], count }.
  function indexRuns(missions, ctx) {
    const c = ctx || {}, nameOf = c.nameOf || (() => ''), nodeOf = c.nodeOf || (() => null);
    const out = { places: new Map(), arbitrations: [], relics: new Map(), unsure: new Map(), count: 0, nameOf };
    const put = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
    for (const m of Array.isArray(missions) ? missions : []) {
      if (!m || typeof m !== 'object') continue;
      const ro = relicOpens(m);
      if (ro) {
        for (const o of ro.opens) put(out.relics, key(relicBase(nameOf(o.path))) + '|' + PantheonRelics.refinementOf(o.path), { m, count: o.count, rewards: ro.rewards });
        if (!ro.sure) for (const b of new Set((m.fissure.relics || []).map(p => key(relicBase(nameOf(p)))))) if (b) put(out.unsure, b, m);
      }
      if (m.outcome !== 'succeeded') continue;   // a mission lost or left pays no mission reward
      out.count++;
      if (PantheonPlay.isArbitration(m)) { out.arbitrations.push(m); continue; }
      const node = nodeOf(m) || (m.name && m.planet ? { name: m.name, planet: m.planet } : null);
      if (node && node.name) put(out.places, key(node.name) + '|' + key(node.planet), m);
    }
    return out;
  }

  // Its mission places from its drop sources: [{ key, where, mode, chances: { '' | A | B | C: percent }, caches,
  // lists (the tables have different lists for it, engine/drops.js listsIn: its chance is not known) }].
  function placesOf(sources) {
    const map = new Map();
    for (const s of sources || []) {
      if (!s || s.kind !== 'Mission' || !(Number(s.chance) > 0)) continue;
      const p = PantheonFarmTime.placeOf(s.where);
      if (!p) continue;
      const extra = /\s*\((Caches|Extra)\)$/i.exec(p.node), node = extra ? p.node.slice(0, extra.index) : p.node;
      const id = key(node) + '|' + key(p.planet), k = id + (extra ? '|extra' : '');
      const caches = !!extra || p.mode === 'Caches';
      if (!map.has(k)) map.set(k, { key: id, where: node + ', ' + p.planet + ' (' + p.mode + ')', mode: p.mode, chances: {}, caches, lists: false });
      const e = map.get(k), rot = s.rotation || '';
      if (s.lists > 1) e.lists = true;
      // The same thing twice in one table (two amounts): either gives it, so the chances add up.
      e.chances[rot] = Math.min(100, (e.chances[rot] || 0) + Number(s.chance));
    }
    return [...map.values()];
  }

  // Whether a record's inventory change shows more of the thing: 0, or how many. null when the inventory was not read.
  function gainIn(m, isIt) {
    if (m.confidence !== 'full' && m.confidence !== 'shared-window') return null;
    let n = 0;
    for (const k of Object.keys(m.changes || {})) {
      const cut = k.indexOf('|');
      if (cut < 0 || !/^(MiscItems|RawUpgrades|Recipes|Consumables)$/.test(k.slice(0, cut)) || !isIt(k.slice(cut + 1))) continue;
      const pair = m.changes[k], up = (Number(pair && pair[1]) || 0) - (pair && pair[0] != null ? Number(pair[0]) || 0 : 0);
      if (up > 0) n += up;
    }
    return n;
  }
  const endOf = m => Number(m.outcomeAt || m.endedAt || m.startedAt) || 0;
  // The chance of at least one from the summed logs of the misses.
  const chanceOf = logMiss => (logMiss === -Infinity ? 1 : 1 - Math.exp(logMiss));

  // One thing's farming so far. item: { id, name }; sources: its drop sources (PantheonDrops.sourcesFor); index: indexRuns.
  // Returns {
  //   runs (missions in which it could drop), tries, chance (0..1: of at least one by now), expected (drops on average),
  //   got (how many came in, by the inventory or the player's relic), gotRuns, unknown (runs whose result is not known),
  //   lastAt, since: { runs, chance } or null (the runs after the last one that came in),
  //   places: [{ where, kind, chances, runs, tries, lastAt }] (newest first),
  //   next: { where, chance (a run's, 0..1), half, most } or null: at the place played last, a run like the player's own
  //     there; the runs from now by which half, and nine in ten, of players would have it,
  //   skipped: [{ why, text, runs }] (runs there that could not be counted), notCounted: [words] (its other sources) }.
  function track(item, sources, index) {
    const it = item || {}, id = plainId(it.id), name = key(tableName(it.name)), nameOf = (index && index.nameOf) || (() => '');
    const isIt = path => (id && plainId(path) === id) || (!!name && key(tableName(nameOf(path))) === name);
    const runs = new Map(), places = [], skipped = new Map();
    const skip = (why, m) => { if (!skipped.has(why)) skipped.set(why, new Set()); skipped.get(why).add(m); };
    // tries: [{ n, p }] of one mission at one place.
    const addRun = (place, m, tries, rewards) => {
      let logMiss = 0, n = 0, expected = 0;
      for (const t of tries) { if (!(t.n > 0) || !(t.p > 0)) continue; const p = Math.min(1, t.p); n += t.n; expected += t.n * p; logMiss += p >= 1 ? -Infinity : t.n * Math.log(1 - p); }
      if (!n) return;
      place.runs++; place.tries += n; place.logMiss += logMiss; place.lastAt = Math.max(place.lastAt, endOf(m));
      if (!runs.has(m)) runs.set(m, { m, at: Number(m.startedAt) || 0, tries: 0, expected: 0, logMiss: 0, rewards: null, only: true });
      const r = runs.get(m);
      r.tries += n; r.expected += expected; r.logMiss += logMiss;
      if (rewards) r.rewards = rewards; else r.only = false;   // only: every try of it was a relic whose reward the log told
    };
    const newPlace = (where, kind, chances) => { const p = { where, kind, chances, runs: 0, tries: 0, logMiss: 0, lastAt: 0 }; places.push(p); return p; };
    const rotated = (place, m, arb) => {
      const r = rotationsOf(m, arb);
      if (!r) { skip('rounds', m); return; }
      addRun(place, m, ['A', 'B', 'C'].map(k => ({ n: r[k], p: (place.chances[k] || 0) / 100 })));
    };
    if (index) {
      for (const p of placesOf(sources)) {
        const place = newPlace(p.where, 'Mission', p.chances);
        for (const m of index.places.get(p.key) || []) {
          const mode = PantheonFarmTime.modeOf(m);
          if (isSpecial(m)) skip('special', m);
          else if (p.caches) skip('caches', m);
          else if (mode && mode !== p.mode && PantheonFarmTime.TYPICAL[mode] && PantheonFarmTime.TYPICAL[p.mode]) skip('mode', m);
          else if (p.lists) skip('lists', m);
          else if (p.chances[''] > 0) addRun(place, m, [{ n: 1, p: p.chances[''] / 100 }]);
          else rotated(place, m, false);
        }
      }
      const arb = (sources || []).filter(s => s && s.kind === 'Activity' && /^Arbitrations?$/i.test(String(s.where || '')) && s.rotation && Number(s.chance) > 0);
      if (arb.length) {
        const chances = {};
        for (const s of arb) chances[s.rotation] = Math.min(100, (chances[s.rotation] || 0) + Number(s.chance));
        const place = newPlace('Arbitrations', 'Mission', chances);
        for (const m of index.arbitrations) rotated(place, m, true);
      }
      const bases = new Set(), relicChance = new Map();
      for (const s of sources || []) {
        const state = s && s.kind === 'Relic' && s.relic && Number(s.chance) > 0 ? /\((Intact|Exceptional|Flawless|Radiant)\b/.exec(String(s.where)) : null;
        if (!state) continue;
        bases.add(key(s.relic));
        const k = key(s.relic) + '|' + state[1];
        if (!relicChance.has(k)) relicChance.set(k, { name: s.relic + ' (' + state[1] + ')', chance: 0 });
        const e = relicChance.get(k); e.chance = Math.min(100, e.chance + Number(s.chance));
      }
      for (const [k, e] of relicChance) {
        const opened = index.relics.get(k);
        if (!opened) continue;
        const place = newPlace(e.name, 'Relic', { '': e.chance });
        for (const o of opened) addRun(place, o.m, [{ n: o.count, p: e.chance / 100 }], o.rewards);
      }
      for (const b of bases) for (const m of index.unsure.get(b) || []) skip('relic', m);
    }

    // Did it drop? A shared inventory window (several missions between two reads) is counted once.
    const list = [...runs.values()].sort((a, b) => a.at - b.at), windows = new Set();
    let got = 0, gotRuns = 0, unknown = 0, last = null;
    for (const r of list) {
      const w = r.m.confidence === 'shared-window' && r.m.snapshots ? r.m.snapshots.before + '|' + r.m.snapshots.after : null;
      let n = gainIn(r.m, isIt);
      if (n === null) { if (r.rewards && r.only) n = r.rewards.filter(isIt).length; else { unknown++; continue; } }
      else if (w) { if (windows.has(w)) continue; windows.add(w); }
      if (!(n > 0)) continue;
      got += n; gotRuns++;
      last = { at: w ? Number(r.m.snapshots.after) || endOf(r.m) : endOf(r.m), run: r };
    }
    const sum = rows => rows.reduce((a, r) => ({ runs: a.runs + 1, tries: a.tries + r.tries, expected: a.expected + r.expected, logMiss: a.logMiss + r.logMiss }), { runs: 0, tries: 0, expected: 0, logMiss: 0 });
    const all = sum(list), after = last ? sum(list.filter(r => r.at >= last.at && r !== last.run)) : null;
    const used = places.filter(p => p.runs).sort((a, b) => b.lastAt - a.lastAt || b.runs - a.runs);
    let next = null;
    if (used.length) {
      const p = used[0], q = chanceOf(p.logMiss / p.runs);
      if (q > 0) next = { where: p.where, kind: p.kind, chance: q, half: runsFor(q, 0.5), most: runsFor(q, 0.9) };
    }
    const kinds = new Set((sources || []).filter(s => s && NOT_COUNTED[s.kind] && !(s.kind === 'Activity' && /^Arbitrations?$/i.test(String(s.where || '')))).map(s => NOT_COUNTED[s.kind]));
    if (placesOf(sources).some(p => p.caches)) kinds.add('hidden caches');
    return { id: it.id, name: it.name, runs: all.runs, tries: all.tries, chance: chanceOf(all.logMiss), expected: all.expected, got, gotRuns, unknown,
      lastAt: last ? last.at : null, since: after ? { runs: after.runs, chance: chanceOf(after.logMiss) } : null,
      places: used.map(p => ({ where: p.where, kind: p.kind, chances: p.chances, runs: p.runs, tries: p.tries, lastAt: p.lastAt })), next,
      skipped: [...skipped].map(([why, set]) => ({ why, text: WHY[why], runs: [...set].filter(m => !runs.has(m)).length })).filter(s => s.runs), notCounted: [...kinds] };
  }

  // The fewest runs at chance q each by which `share` of players would have it at least once.
  function runsFor(q, share) {
    if (!(q > 0)) return null;
    if (q >= 1) return 1;
    return Math.max(1, Math.ceil(Math.log(1 - share) / Math.log(1 - q) - 1e-9));
  }
  // A chance as a player reads it: never "0%" or "100%" for something that is neither.
  function percent(p) {
    const v = (Number(p) || 0) * 100;
    if (v <= 0) return '0%';
    if (v >= 100) return '100%';
    if (v < 0.1) return 'under 0.1%';
    if (v > 99) return 'over 99%';
    return (v < 10 ? Math.round(v * 10) / 10 : Math.round(v)) + '%';
  }

  const api = { indexRuns, track, relicOpens, rotationsOf, placesOf, runsFor, percent, tableName, relicBase, WHY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonDropTrack = api;
})(typeof window !== 'undefined' ? window : globalThis);
