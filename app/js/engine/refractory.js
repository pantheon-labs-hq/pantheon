// Pantheon engine: the Dark Refractory (s58, plan 39 D): The Descendia's tower of Infernums and The Perita Rebellion's
// Recall missions, for Kairos's Dark Refractory screen (app/js/refractory.js). Pure functions.
// Sources: the world state's Descents (the helper's world view: descendia { from, to, floors: [{ floor, type,
// challenge, level }] }), the inventory's DescentRewards (PantheonAccount.kairosFacts: descent), the WARFRAME Wiki's
// "The Descendia" and "The Perita Rebellion" pages (read 2026-12-08), and the game's own screens (seen 2026-12-08).
'use strict';

(function (global) {
  // DE's codes for an Infernum's kind of mission and the wiki's names for them. The wiki lists the names but not the
  // codes: the ones marked guessed are matched by meaning only [?].
  const MODES = {
    DT_EXTERMINATE: ['Extermination', false], DT_DEFENSE: ['Defense', false], DT_ALCHEMY: ['Alchemy', false], DT_EXCAVATION: ['Excavation', false],
    DT_COLLECTION: ['Gather', true], DT_PRESURE_GAUGE: ['Pressure Cooker', true], DT_INFESTED_SALVAGE: ['Purify', true], DT_BREAK_TARGETS: ['Destroy Hologlobes', true],
    DT_CAPTURE: ['Legacyte Capture', true], DT_INTERCEPTION: ['Mobile Interception', true], DT_SABOTAGE_DEFENSE: ['Shrine Defense', true],
    DT_LOOT_CREATURES: ['Plunder', true], DT_MIMICS: ['Plunder (mimics)', true], DT_NETRACELLS: ['Targeted Elimination', true], DT_UNIQUE: ['Time Tribulation', true],
    DT_BOSS: ['Assassination', true], DT_PROTOFRAME: ['Assassination', true] };
  const words = s => String(s || '').replace(/^NC_/, '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/_/g, ' ').trim();
  // An Infernum's mode: { name, guessed }. A code not listed reads as written ("DT_HELL_SCRUB" -> "Hell Scrub").
  function modeName(code) {
    const m = MODES[String(code || '')];
    if (m) return { name: m[0], guessed: m[1] };
    const plain = String(code || '').replace(/^DT_/, '').toLowerCase().replace(/(^|_)([a-z])/g, (x, s, c) => (s ? ' ' : '') + c.toUpperCase());
    return { name: plain || 'Unknown', guessed: true };
  }
  // The challenge's own code as words: the game calls these Penances; their shown names are not in the world state [?].
  function penanceName(code) { return words(code) || null; }
  // The protoframes fought at the top of a floor (the challenge names the one: Wisp, Harrow; Devil is Roathe).
  const BOSSES = { Devil: 'Roathe', Wisp: 'Wisp', Harrow: 'Harrow' };
  // The starting points the game offers, as its cards name them (seen 2026-12-08: THE PRECIPICE at 1, MARIE at 7, LYON
  // at 14, ROATHE at 21, each locked until that Infernum is reached), and the wiki's names for those places.
  const STARTS = [{ floor: 1, name: 'The Precipice', place: 'The Precipice' }, { floor: 7, name: 'Marie', place: 'Marie\'s Sanctuary' },
    { floor: 14, name: 'Lyon', place: 'Lyon\'s Sanctuary' }, { floor: 21, name: 'Roathe', place: 'Roathe\'s Oblivion' }];
  // The Infernums that pay a reward each week (seen in the game, 2026-12-08, and in the account's DescentRewards:
  // FloorCheckpoint is the Infernum the reward is on). Which item it is the game picks for the week; the account file
  // lists them once the week's tower has been opened.
  const REWARD_FLOORS = [2, 4, 6, 9, 11, 13, 16, 18, 20, 21];
  const WEEK = 7 * 86400000;

  // The tower for one mode (steel false: Normal, DM_COH_NORMAL; true: Steel Path, DM_COH_HARD):
  // { from, to, levels: '65-85' | '165-185', claimed (the highest Infernum claimed this week, 0 if none),
  //   floors: [{ floor, mode: { name, guessed }, penance, boss, start (a starting point's name or null), done,
  //     reward: { kind: 'items' (this week's, from the account) | 'unknown' (a reward floor, the item not known yet) |
  //     null, items: [{ id, count }] } }], starts: [{ floor, name, open }] (open once the Infernum before it is
  //     claimed: the game opens Marie's when 6 is claimed), next (the first reward floor not claimed yet, the only one
  //     the game shows without a lock; 0 when none), boons (the protoframe boons picked this week: the game's short
  //     names, e.g. "WispEnergyHealthRegen") }.
  // world: the helper's world view (or null); descent: PantheonAccount's kairos.descent (or []).
  function tower(world, descent, now, steel) {
    const d = world && world.descendia, list = (d && Array.isArray(d.floors) ? d.floors : []).slice().sort((a, b) => a.floor - b.floor);
    const to = d && d.to ? Number(d.to) : 0, from = d && d.from ? Number(d.from) : (to ? to - WEEK : 0);
    const cat = steel ? 'DM_COH_HARD' : 'DM_COH_NORMAL';
    // This week's record only: its expiry is the tower's (or, with no world state, later than now and within a week).
    const mine = (descent || []).find(x => x && x.category === cat && (to ? Math.abs(Number(x.expiry) - to) < 86400000 : Number(x.expiry) > now && Number(x.expiry) <= now + WEEK)) || null;
    const claimed = mine ? Number(mine.floorClaimed) || 0 : 0;
    const paid = new Map();
    for (const r of (mine && mine.rewards) || []) paid.set(r.floor, r.items);
    const top = list.length ? list[list.length - 1].floor : 21;
    const floors = [];
    for (let n = 1; n <= Math.max(top, 21); n++) {
      const f = list.find(x => x.floor === n) || null;
      const start = STARTS.find(s => s.floor === n);
      const items = paid.get(n);
      const kind = items && items.length ? 'items' : REWARD_FLOORS.indexOf(n) >= 0 ? 'unknown' : null;
      floors.push({ floor: n, mode: f ? modeName(f.type) : null, penance: f && f.type !== 'DT_PROTOFRAME' && f.type !== 'DT_BOSS' ? penanceName(f.challenge) : null,
        boss: f && (f.type === 'DT_PROTOFRAME' || f.type === 'DT_BOSS') ? (BOSSES[f.challenge] || penanceName(f.challenge)) : null,
        start: start ? start.name : null, done: n <= claimed, reward: { kind, items: items || [] } });
    }
    return { from, to, levels: steel ? '165-185' : '65-85', claimed, known: !!mine, floors,
      starts: STARTS.map(s => ({ floor: s.floor, name: s.name, place: s.place, open: s.floor === 1 || claimed >= s.floor - 1 })),
      next: floors.filter(f => f.reward.kind && !f.done).map(f => f.floor)[0] || 0, boons: (mine && mine.boons) || [] };
  }

  // The Perita Rebellion's three Recall missions (MT_TAU_WAR; SolNode250-252, the log names each "Recall: <memory>").
  const RECALLS = [{ id: 'Hunhullus', node: 'SolNode250' }, { id: 'Dactolyst', node: 'SolNode251' }, { id: 'Vanguard', node: 'SolNode252' }];
  // Which memory a mission was: from its name, else its node; null when it is not a Recall.
  function recallOf(m) {
    if (!m) return null;
    const byName = /Recall:\s*([A-Za-z]+)/i.exec(String(m.name || ''));
    if (byName) { const r = RECALLS.find(x => x.id.toLowerCase() === byName[1].toLowerCase()); if (r) return r.id; }
    const node = String(m.node || '').replace(/_Hard$/, '');
    const r = RECALLS.find(x => x.node === node);
    return r ? r.id : null;
  }
  // Each memory's runs from the mission history: [{ id, runs, steelPath, done (succeeded), last (unix ms) }].
  function recalls(missions) {
    // (s59) lastRun: the newest run the game's log described (its `tau`: objectives, Primes, finale), with when it
    // was and whether it was on the Steel Path; null until one is read.
    const out = RECALLS.map(r => ({ id: r.id, node: r.node, runs: 0, steelPath: 0, done: 0, last: 0, lastRun: null }));
    for (const m of missions || []) {
      const id = recallOf(m);
      if (!id) continue;
      const r = out.find(x => x.id === id);
      r.runs++;
      if (m.steelPath) r.steelPath++;
      if (/^(success|succeeded|complete|completed)$/i.test(String(m.outcome || ''))) r.done++;
      r.last = Math.max(r.last, Number(m.startedAt) || 0);
      if (m.tau && (!r.lastRun || (Number(m.startedAt) || 0) > r.lastRun.at)) r.lastRun = { at: Number(m.startedAt) || 0, steelPath: !!m.steelPath, outcome: m.outcome || null, tau: m.tau };
    }
    return out;
  }
  // The Focus schools' Initiatives in The Perita Rebellion (seen in the game's tooltips, 2026-12-08): the school, the
  // ability it lends and the bonus it gives the squad.
  // The Focus bar on the Perita screen, in the game's order (seen 2026-12): each school lends its Tauron Strike
  // weapon and an Initiative bonus. The bonuses are the game's numbers; the one-line summaries are Pantheon's own.
  const INITIATIVES = [
    { school: 'Naramon', ability: 'Vexoric Tauron Strike', what: 'A colossal sword sends out a wave of energy.', bonus: '+25% Melee Damage and +25% Critical Chance' },
    { school: 'Zenurik', ability: 'Lorak Tauron Strike', what: 'A grimoire fires a piercing beam.', bonus: '+25% Ability Strength and +25% Energy Max' },
    { school: 'Vazarin', ability: 'Nidri Tauron Strike', what: 'A staff planted in the ground raises a lingering water vortex.', bonus: '+25% Max Health and +25% Status Chance' },
    { school: 'Unairu', ability: 'Cogron Tauron Strike', what: 'A hammer blow sends out a shockwave.', bonus: '+25% Armor and +25% Bonus Impact Damage' },
    { school: 'Madurai', ability: 'Thara Tauron Strike', what: 'A bow fires into the sky and rains explosive arrows.', bonus: '+25% Primary and Secondary Damage and +25% Fire Rate' }];

  // The Descendia's scene as the game composes it (plan 42, measured in the game on 2026-12-08). Rows are stage px of
  // the scene with every tier lit and Infernum 21 chosen (the lit plate, 3568 high); x is the stage's.
  //   badge: each Infernum's badge centre. lineOpen / lineClosed: the row of a starting point's ring line (and its
  //   card's middle) when it is the chosen start or not. badgeOpen: the chosen start's badge under its open ring.
  //   scroll: the scene rows at the screen's top at the scroll's two ends, for each chosen start.
  // A chosen 7 or 14 opens its ring and pushes everything under it 121 rows down; a chosen 1 opens the crown; 21 opens
  // the base, and the others leave it closed (and dark). [?] marks the closed base's rows, which are estimated.
  // Where a chosen start opens (phase 5, fitted to the game): 1 at the top of its scroll, 7 and 14 with the ring's line
  // at screen row 462, 21 at the bottom.
  const DESCENDIA = {
    width: 640, left: 280, height: 3568, tile: 892, fireLoopMs: 13333, fireFrames: 40, rockRate: 0.95, dark: 0.19,
    badge: [643, 736, 857, 950, 1072, 1165, 1358, 1457, 1551, 1672, 1765, 1886, 1980, 2173, 2273, 2366, 2488, 2581, 2703, 2796, 3037],
    lineOpen: { 1: 531, 7: 1377, 14: 2193, 21: 3015 }, lineClosed: { 1: 519, 7: 1256, 14: 2072, 21: 2936 },
    badgeOpen: { 1: 650, 7: 1512, 14: 2328, 21: 3037 }, badgeClosed21: 2950,
    scroll: { 1: [57, 2369], 7: [114, 2490], 14: [150, 2490], 21: [0, 2488] }, ringScreenY: 462
  };
  // The layout for a chosen start (1, 7, 14 or 21): the pictures to draw, back to front ({ pic, y } for a whole picture,
  // { pic: 'plate', from, to, y } for rows from..to of the lit plate; dark: drawn at DESCENDIA.dark), the fire's bands
  // ({ from, to, y }: plate rows drawn at y), the scroll's ends, where the chosen start is shown, and functions for each
  // Infernum's badge row, medallion row and starting point's line row. light: a picture laid over the fire with a
  // "screen" blend ({ pic, y }), or null: the open crown's light on the fire behind it (phase 5).
  function descendiaLayout(start) {
    const D = DESCENDIA, n = D.scroll[start] ? start : 21;
    const ring = { 7: { pic: 'ring07', y: 1130, end: 1745 }, 14: { pic: 'ring14', y: 1946, end: 2561 } }[n];
    // Everything under the opened tier moves down (inside its ring's picture too); the plate resumes at ring.end.
    const shift = ring ? 121 : 0, at = ring ? D.badge[n - 1] : Infinity;
    const map = row => row > at ? row + shift : row;
    let pieces, fire;
    if (n === 21) { pieces = [{ pic: 'floor', y: 3428 }, { pic: 'plate', from: 0, to: D.height, y: 0 }]; fire = [{ from: 0, to: D.height, y: 0 }]; }
    else if (n === 1) {
      pieces = [{ pic: 'floor', y: 3309 }, { pic: 'base-closed', y: 2699 }, { pic: 'plate', from: 798, to: 2699, y: 798, dark: true }, { pic: 'crown', y: 167 }];
      fire = [{ from: 0, to: D.height, y: 0 }];
    } else {
      pieces = [{ pic: 'floor', y: 3309 + shift }, { pic: 'base-closed', y: 2699 + shift }, { pic: 'plate', from: ring.end, to: 2699, y: ring.end + shift, dark: true },
        { pic: 'plate', from: 0, to: ring.y, y: 0 }, { pic: ring.pic, y: ring.y }];
      fire = [{ from: 0, to: ring.end + shift, y: 0 }, { from: ring.end, to: D.height, y: ring.end + shift }];
    }
    const badgeY = f => f === n ? D.badgeOpen[f] : f === 21 ? D.badgeClosed21 + shift : map(D.badge[f - 1]);
    const lineY = f => f === n ? D.lineOpen[f] : map(D.lineClosed[f]);
    const [top, bottom] = D.scroll[n];
    return { start: n, pieces, fire, top, bottom, height: bottom + 1080, shift, light: n === 1 ? { pic: 'crown-light', y: 57 } : null,
      focus: n === 1 ? top : Math.max(top, Math.min(bottom, D.lineOpen[n] - D.ringScreenY)),
      lit: f => f <= n, badgeY, medalY: f => badgeY(f) - 6, lineY };
  }

  // (s59) The Mission Records page: every Recall run in the missions, newest first, optionally of one Recall only.
  // Each: { key, id, at, steelPath, outcome, done, durationMs, seconds, credits, standing, squad, tau (the log's
  // description, or null for a run read before the log described Recalls), loadout: { preset, frame, gear } (names from
  // opts.presetOf(m) and opts.nameOf(itemId, slot), page-side; null when the run has no gear recorded), focus (the
  // Focus school the run's upgrades came from, e.g. 'Zenurik'), objectivesDone, objectivesTotal, commandeered (the
  // Primes the Anarchs sent in mid-mission, one per objective they came in), primes (their names), finaleSeconds }.
  // The player does not choose the objectives (owner, 2026-12-09): the game picks them.
  const GEAR_SLOTS = ['SUIT_SLOT', 'LONG_GUN_SLOT', 'PISTOL_SLOT', 'MELEE_SLOT', 'HEAVY_GUN_SLOT'];
  function recallRuns(missions, only, opts) {
    const o = opts || {}, out = [];
    for (const m of missions || []) {
      const id = recallOf(m);
      if (!id || (only && only !== id)) continue;
      const t = m.tau || null, objs = (t && t.objectives) || [];
      const used = (m.used || []).filter(e => e && e.itemId && GEAR_SLOTS.includes(e.slot)).sort((a, b) => GEAR_SLOTS.indexOf(a.slot) - GEAR_SLOTS.indexOf(b.slot));
      const nameOf = (e) => (o.nameOf ? o.nameOf(e.itemId, e.slot) : null) || String(e.itemId).slice(-6);
      const frame = used.find(e => e.slot === 'SUIT_SLOT');
      const preset = (o.presetOf ? o.presetOf(m) : null) || (m.loadout && m.loadout.preset && m.loadout.preset.name) || null;
      const ms = Number(m.inMissionMs || m.durationMs) || null;
      const fin = t && t.finale;
      out.push({ key: id + '@' + (Number(m.startedAt) || 0), id, at: Number(m.startedAt) || 0, steelPath: !!m.steelPath, outcome: m.outcome || null,
        done: /^(success|succeeded|complete|completed)$/i.test(String(m.outcome || '')), durationMs: ms, seconds: ms ? Math.round(ms / 1000) : null,
        credits: m.creditsReward != null ? Number(m.creditsReward) : null, standing: m.standingXp != null ? Number(m.standingXp) : null,
        squad: Number(m.squadMax) || 1, tau: t,
        loadout: used.length || preset ? { preset, frame: frame ? nameOf(frame) : null, gear: used.map(nameOf) } : null,
        focus: t && t.upgrade ? String(t.upgrade).replace(/^.*\/TauBattle|Upgrade$/g, '') || null : null,
        objectivesDone: t ? objs.filter(x => x.doneAt != null).length : null, objectivesTotal: t ? objs.length : null,
        commandeered: t ? objs.reduce((n, x) => n + (x.primes || []).length, 0) : null,
        primes: t ? [...new Set(objs.flatMap(x => x.primes || []))] : [],
        finaleSeconds: fin && fin.completeAt != null && fin.startedAt != null ? Math.round((fin.completeAt - fin.startedAt) / 1000) : null });
    }
    return out.sort((a, b) => b.at - a.at);
  }

  // Grouping for the page: by 'none', 'recall', 'squad', 'mode' (Steel Path or normal), 'focus', 'loadout' (the saved
  // loadout, else the Warframe) or 'frame'. Squad sizes are always kept apart (a bigger squad faces more enemies),
  // solo first. Returns [{ key, label, runs }].
  const GROUPS = { none: 'Nothing', recall: 'Recall', squad: 'Squad size', mode: 'Steel Path or normal', focus: 'Focus school', loadout: 'Loadout', frame: 'Warframe' };
  const squadLabel = n => n <= 1 ? 'Solo' : 'Squad of ' + n;
  function groupPart(r, by) {
    if (by === 'recall') return r.id;
    if (by === 'mode') return r.steelPath ? 'Steel Path' : 'Normal';
    if (by === 'focus') return r.focus || 'Focus school not recorded';
    if (by === 'loadout') return (r.loadout && (r.loadout.preset || r.loadout.frame)) || 'No loadout recorded';
    if (by === 'frame') return (r.loadout && r.loadout.frame) || 'No Warframe recorded';
    return '';
  }
  function groupRuns(runs, by) {
    const map = new Map();
    for (const r of runs || []) {
      const part = by === 'squad' || by === 'none' || !by ? '' : groupPart(r, by);
      const key = r.squad + '|' + part;
      if (!map.has(key)) map.set(key, { key, squad: r.squad, part, label: [squadLabel(r.squad), part].filter(Boolean).join(' · '), runs: [] });
      map.get(key).runs.push(r);
    }
    return [...map.values()].sort((a, b) => a.squad - b.squad || a.part.localeCompare(b.part));
  }

  // Personal bests in a set of runs (a tie goes to the newer run): the fastest completed run, the most objectives done, the fastest finale, the most
  // Commandeered Primes, and the fastest time for each objective kind; each with the run that set it (null if none).
  function recallBests(runs) {
    const pick = (list, better) => list.reduce((b, r) => (!b || better(r, b) ? r : b), null);
    const done = (runs || []).filter(r => r.done && r.seconds != null);
    const told = (runs || []).filter(r => r.tau);
    const out = {
      fastest: pick(done, (a, b) => a.seconds < b.seconds),
      mostObjectives: pick(told, (a, b) => a.objectivesDone > b.objectivesDone || (a.objectivesDone === b.objectivesDone && (a.seconds || 1e9) < (b.seconds || 1e9))),
      fastestFinale: pick(told.filter(r => r.finaleSeconds != null), (a, b) => a.finaleSeconds < b.finaleSeconds),
      mostCommandeered: pick(told.filter(r => r.commandeered), (a, b) => a.commandeered > b.commandeered),
      objectives: {}
    };
    for (const r of told) for (const x of r.tau.objectives || []) {
      if (x.doneAt == null || x.startedAt == null) continue;
      const sec = Math.round((x.doneAt - x.startedAt) / 1000), cur = out.objectives[x.kind];
      if (!cur || sec < cur.seconds) out.objectives[x.kind] = { seconds: sec, run: r };
    }
    return out;
  }
  // The runs that hold a best, by key (for the marks on the list).
  function recordKeys(b) {
    const keys = new Set([b.fastest, b.mostObjectives, b.fastestFinale, b.mostCommandeered].filter(Boolean).map(r => r.key));
    for (const k in b.objectives) keys.add(b.objectives[k].run.key);
    return keys;
  }

  // Per objective kind: { kind, name, seen, done, avg, best } (seconds), most seen first.
  const kindName = k => String(k || '').replace(/([a-z])([A-Z])/g, '$1 $2');
  function objectiveStats(runs) {
    const map = new Map();
    for (const r of runs || []) for (const x of (r.tau && r.tau.objectives) || []) {
      const s = map.get(x.kind) || { kind: x.kind, name: kindName(x.kind), seen: 0, done: 0, total: 0, best: null, primes: 0 };
      s.seen++; s.primes += (x.primes || []).length;
      if (x.doneAt != null && x.startedAt != null) { const sec = Math.round((x.doneAt - x.startedAt) / 1000); s.done++; s.total += sec; if (s.best == null || sec < s.best) s.best = sec; }
      map.set(x.kind, s);
    }
    return [...map.values()].map(s => Object.assign(s, { avg: s.done ? Math.round(s.total / s.done) : null })).sort((a, b) => b.seen - a.seen || a.name.localeCompare(b.name));
  }

  // Per Prime: { prime, name, commandeered (times sent in mid-mission), during: { objective kind: times },
  // finaleRounds, roundAvg (seconds of the rounds it was in) }, most met first.
  function primeStats(runs) {
    const map = new Map();
    const get = p => map.get(p) || map.set(p, { prime: p, name: String(p).replace(/Prime$/, ' Prime'), commandeered: 0, during: {}, finaleRounds: 0, roundTotal: 0, roundTimed: 0 }).get(p);
    for (const r of runs || []) {
      const t = r.tau; if (!t) continue;
      for (const x of t.objectives || []) for (const p of x.primes || []) { const s = get(p); s.commandeered++; s.during[kindName(x.kind)] = (s.during[kindName(x.kind)] || 0) + 1; }
      for (const rd of (t.finale && t.finale.rounds) || []) for (const p of rd.bosses || []) {
        const s = get(p); s.finaleRounds++;
        if (rd.startedAt != null && rd.endedAt != null) { s.roundTotal += Math.round((rd.endedAt - rd.startedAt) / 1000); s.roundTimed++; }
      }
    }
    return [...map.values()].map(s => Object.assign(s, { roundAvg: s.roundTimed ? Math.round(s.roundTotal / s.roundTimed) : null }))
      .sort((a, b) => (b.commandeered + b.finaleRounds) - (a.commandeered + a.finaleRounds) || a.name.localeCompare(b.name));
  }

  // Per loadout (by 'loadout': the saved loadout, else the Warframe; by 'frame': the Warframe), squad sizes apart:
  // { label, squad, runs, done, best, avg (seconds of completed runs), avgObjectives, focus: { school: runs } }.
  function loadoutStats(runs, by) {
    return groupRuns(runs, by === 'frame' ? 'frame' : 'loadout').map(g => {
      const done = g.runs.filter(r => r.done && r.seconds != null), told = g.runs.filter(r => r.tau), focus = {};
      for (const r of g.runs) if (r.focus) focus[r.focus] = (focus[r.focus] || 0) + 1;
      return { label: g.part, squad: g.squad, runs: g.runs.length, done: g.runs.filter(r => r.done).length,
        best: done.length ? Math.min(...done.map(r => r.seconds)) : null, avg: done.length ? Math.round(done.reduce((n, r) => n + r.seconds, 0) / done.length) : null,
        avgObjectives: told.length ? Math.round(told.reduce((n, r) => n + r.objectivesDone, 0) / told.length * 10) / 10 : null, focus };
    }).sort((a, b) => a.squad - b.squad || b.runs - a.runs || a.label.localeCompare(b.label));
  }

  // The list's sorts: 'newest', 'fastest' (completed runs first), 'objectives' (most done), 'primes' (most Commandeered).
  function sortRuns(runs, how) {
    const r = (runs || []).slice(), last = (v, big) => v == null ? (big ? 1e12 : -1) : v;
    if (how === 'fastest') return r.sort((a, b) => (b.done - a.done) || last(a.seconds, true) - last(b.seconds, true) || b.at - a.at);
    if (how === 'objectives') return r.sort((a, b) => last(b.objectivesDone) - last(a.objectivesDone) || last(a.seconds, true) - last(b.seconds, true) || b.at - a.at);
    if (how === 'primes') return r.sort((a, b) => last(b.commandeered) - last(a.commandeered) || b.at - a.at);
    return r.sort((a, b) => b.at - a.at);
  }

  const api = { recallRuns, GROUPS, groupRuns, recallBests, recordKeys, objectiveStats, primeStats, loadoutStats, sortRuns, REWARD_FLOORS, MODES, modeName, penanceName, tower, STARTS, RECALLS, recallOf, recalls, INITIATIVES, DESCENDIA, descendiaLayout };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRefractory = api;
})(typeof window !== 'undefined' ? window : globalThis);
