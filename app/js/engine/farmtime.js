// Pantheon engine: how long farming takes (wave G [57], plan 27 item 2 "Comparing plans", C3). Pure functions: no
// page, no clock of its own, no file or network access.
// For each thing a goal still has to get, the drop source that is quickest on average, and two times: the expected
// one (the average number of tries) and a pessimistic one (enough tries that nine players in ten would be done).
// A try's length comes from the player's own mission history where Pantheon has it (the same node, else the same
// mission type), else from the typical values below, which are marked as such everywhere they are used.
// Drop chances are DE's published tables (engine/drops.js). Boosters: the wiki's booster pages (read 2026-11-27, as
// engine/boosters.js says) change pickups and enemy drops, never mission reward tables or relics, so they only shorten
// a time measured from the player's own pace of gathering. Refuses nothing; a thing with no source it can time is
// named with the reason, never given a made-up time.
'use strict';

(function (global) {
  const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  // [K] Typical lengths, in minutes, for a player who knows the mission (unsourced: Pantheon's own round figures).
  // `run`: one run of a mission that ends. `reward`: the time between two rewards of an endless mission, which pays
  // A, A, B, C and then again (the wiki's Mission Rewards page, read 2026-12-08, as engine/play.js says).
  const TYPICAL = {
    Capture: { run: 3 }, Exterminate: { run: 4 }, Spy: { run: 6 }, Rescue: { run: 5 }, Sabotage: { run: 5 }, 'Mobile Defense': { run: 7 },
    Assassination: { run: 6 }, Hijack: { run: 6 }, Hive: { run: 6 }, Assault: { run: 6 }, Skirmish: { run: 8 }, Volatile: { run: 10 },
    Rush: { run: 3 }, Pursuit: { run: 4 }, Arena: { run: 4 }, 'Free Roam': { run: 10 },
    Survival: { reward: 5 }, 'Conjunction Survival': { reward: 5 }, Defense: { reward: 4 }, 'Mirror Defense': { reward: 4 }, Interception: { reward: 3.5 },
    Excavation: { reward: 2.5 }, Disruption: { reward: 3.5 }, 'Infested Salvage': { reward: 4 }, Defection: { reward: 4 }, Orphix: { reward: 4 },
    'Void Flood': { reward: 5 }, 'Void Cascade': { reward: 5 }, 'Void Armageddon': { reward: 5 }, Alchemy: { reward: 4 }
  };
  const TYPICAL_RUN = 5, TYPICAL_REWARD = 5, TYPICAL_FISSURE = 5, TYPICAL_BOUNTY = 12, TYPICAL_OTHER = 10;
  // The game log's mission types (MT_...) as the drop tables name the mode.
  const MT = { MT_CAPTURE: 'Capture', MT_EXTERMINATION: 'Exterminate', MT_INTEL: 'Spy', MT_RESCUE: 'Rescue', MT_SABOTAGE: 'Sabotage',
    MT_MOBILE_DEFENSE: 'Mobile Defense', MT_ASSASSINATION: 'Assassination', MT_RETRIEVAL: 'Hijack', MT_HIVE: 'Hive', MT_ASSAULT: 'Assault',
    MT_SURVIVAL: 'Survival', MT_DEFENSE: 'Defense', MT_TERRITORY: 'Interception', MT_EXCAVATE: 'Excavation', MT_ARTIFACT: 'Disruption',
    MT_SALVAGE: 'Infested Salvage', MT_EVACUATION: 'Defection', MT_RACE: 'Rush', MT_PURSUIT: 'Pursuit', MT_ARENA: 'Arena',
    MT_LANDSCAPE: 'Free Roam', MT_CORRUPTION: 'Void Flood', MT_VOID_CASCADE: 'Void Cascade', MT_ALCHEMY: 'Alchemy', MT_DEFAULT: '' };
  const PER_CYCLE = { A: 2, B: 1, C: 1 };   // tries at each rotation in one A, A, B, C cycle
  const SURE = 0.9;                         // the pessimistic time: nine players in ten are done by then
  const key = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');

  // "Hydron, Sedna (Defense)" -> { node: 'Hydron', planet: 'Sedna', mode: 'Defense' }.
  function placeOf(where) {
    const m = /^(.+?),\s*([^,(]+?)\s*\(([^)]+)\)/.exec(String(where || ''));
    return m ? { node: m[1].trim(), planet: m[2].trim(), mode: m[3].trim() } : null;
  }
  function modeOf(mission) { return MT[String((mission && mission.missionType) || '')] || ''; }
  function median(list) { const s = list.filter(v => v > 0).sort((a, b) => a - b); if (!s.length) return null; const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; }
  const isEndless = mode => !!(TYPICAL[mode] && TYPICAL[mode].reward);

  // The length of one try at a place, from the player's own missions: { ms, from: 'node' | 'type', runs } or null.
  // For an endless mode the length between rewards (a run's length over the rewards the log counted in it); for the
  // rest a whole run that succeeded. Only missions that succeeded count.
  // (Performance pass, 2026-12-18) Each place's answer and the fissure answer are kept per list of missions: a goal's
  // every drop source asked again, and every mission's name was made a key again each time (200 goals over 10,000
  // missions took 51 s). The list's keys are made once; the answers are the same, computed in the same order. A list
  // whose length, first or last mission changed is read again (main.js replaces the list when it reads it again).
  const OWN_CACHE = typeof WeakMap === 'function' ? new WeakMap() : null;
  function ownCache(missions) {
    if (!OWN_CACHE) return null;
    const n = missions.length, first = missions[0], last = missions[n - 1];
    let c = OWN_CACHE.get(missions);
    if (!c || c.n !== n || c.first !== first || c.last !== last) {
      c = { n, first, last, places: new Map(), fissure: undefined, rows: null };
      OWN_CACHE.set(missions, c);
    }
    return c;
  }
  function ownRows(c, missions) {
    if (!c.rows) c.rows = missions.map(m => (m ? { m, name: key(m.name), planet: m.planet ? key(m.planet) : '', mode: modeOf(m) } : null));
    return c.rows;
  }
  function ownLength(missions, place) {
    if (!place || !Array.isArray(missions) || !missions.length) return null;
    const c = ownCache(missions);
    if (!c) return ownLengthOf(missions, place, null);
    const k = place.node + '\u0000' + place.planet + '\u0000' + place.mode;
    if (!c.places.has(k)) c.places.set(k, ownLengthOf(missions, place, ownRows(c, missions)));
    return c.places.get(k);
  }
  function ownLengthOf(missions, place, rows) {
    const endless = isEndless(place.mode);
    const one = m => {
      if (!m || m.outcome !== 'succeeded' || !(m.durationMs > 0)) return 0;
      if (!endless) return m.durationMs;
      const n = m.endless && Array.isArray(m.endless.rotations) ? m.endless.rotations.length : 0;
      return n > 0 ? m.durationMs / n : 0;
    };
    const kn = key(place.node), kp = key(place.planet);
    const atNode = rows ? rows.filter(r => r && r.name === kn && (!r.m.planet || r.planet === kp) && !r.m.steelPath).map(r => one(r.m)).filter(Boolean)
      : missions.filter(m => m && key(m.name) === kn && (!m.planet || key(m.planet) === kp) && !m.steelPath).map(one).filter(Boolean);
    if (atNode.length) return { ms: median(atNode), from: 'node', runs: atNode.length };
    const ofType = rows ? rows.filter(r => r && r.mode === place.mode && !r.m.steelPath && !r.m.fissure).map(r => one(r.m)).filter(Boolean)
      : missions.filter(m => m && modeOf(m) === place.mode && !m.steelPath && !m.fissure).map(one).filter(Boolean);
    if (ofType.length >= 2) return { ms: median(ofType), from: 'type', runs: ofType.length };
    return null;
  }
  // A fissure run's length from the player's own fissure missions, else null.
  function ownFissure(missions) {
    const c = Array.isArray(missions) && missions.length ? ownCache(missions) : null;
    if (c) { if (c.fissure === undefined) c.fissure = ownFissureOf(missions); return c.fissure; }
    return ownFissureOf(missions);
  }
  function ownFissureOf(missions) {
    const runs = (missions || []).filter(m => m && m.fissure && m.outcome === 'succeeded' && m.durationMs > 0).map(m => m.durationMs);
    return runs.length ? { ms: median(runs), runs: runs.length } : null;
  }

  // Tries for k successes at chance p each. Expected: k / p (the negative binomial's mean). Pessimistic: the fewest
  // tries t with P(at least k successes in t) >= SURE; exact for k up to 200, a normal approximation past that.
  function tries(k, p) {
    k = Math.max(1, Math.ceil(Number(k) || 1)); p = Number(p);
    if (!(p > 0)) return null;
    if (p >= 1) return { expected: k, pessimistic: k };
    const expected = k / p;
    if (k === 1) return { expected, pessimistic: Math.max(1, Math.ceil(Math.log(1 - SURE) / Math.log(1 - p))) };
    if (k > 200) return { expected, pessimistic: Math.ceil(expected + 1.2816 * Math.sqrt(k * (1 - p)) / p) };
    const lq = Math.log(1 - p), lp = Math.log(p);
    const below = t => {   // P(fewer than k successes in t tries)
      let lt = t * lq, sum = Math.exp(lt);
      for (let j = 1; j < k; j++) { lt += Math.log((t - j + 1) / j) + lp - lq; sum += Math.exp(lt); }
      return sum;
    };
    let lo = k, hi = Math.max(k, Math.ceil(expected));
    while (below(hi) > 1 - SURE) { lo = hi; hi *= 2; if (hi > 1e9) return { expected, pessimistic: hi }; }
    while (lo < hi) { const mid = (lo + hi) >> 1; if (below(mid) > 1 - SURE) lo = mid + 1; else hi = mid; }
    return { expected, pessimistic: hi };
  }

  // What the boosters running now do for gathering at the player's own pace: { factor, untilMs (how long it holds;
  // null: no end known), names }. A Resource Booster doubles what is picked up; a Resource Drop Chance Booster doubles
  // the chance (a blessing adds 25%); both count only while they run.
  function gatherBoost(activeList) {
    let amount = 1, chance = 1, until = null; const names = [];
    for (const b of Array.isArray(activeList) ? activeList : []) {
      if (!b || (b.kind !== 'resource' && b.kind !== 'resourceChance')) continue;
      const left = b.left == null ? null : Number(b.left);
      if (left != null && !(left > 0)) continue;
      if (b.kind === 'resource' && !b.blessing) amount = Math.max(amount, Number(b.value) || 2);
      else if (b.blessing) chance += 0.25;
      else chance += Math.max(0, (Number(b.value) || 2) - 1);
      if (left != null) until = until == null ? left : Math.min(until, left);
      names.push(b.name || b.kind);
    }
    return { factor: amount * chance, untilMs: until, names };
  }
  // Time to gather n at rate perMs, with a boost of `factor` for its first untilMs.
  function boostedTime(n, perMs, boost) {
    if (!(perMs > 0)) return null;
    const f = boost && boost.factor > 1 ? boost.factor : 1;
    if (f === 1) return n / perMs;
    if (boost.untilMs == null || n <= perMs * f * boost.untilMs) return n / (perMs * f);
    return boost.untilMs + (n - perMs * f * boost.untilMs) / perMs;
  }

  // One source timed: { ms (a try), from ('yours' | 'typical' | 'daily'), note } or null when Pantheon cannot time it.
  function tryLength(s, ctx, relicFarm) {
    const kind = s && s.kind;
    if (kind === 'Mission') {
      const place = placeOf(s.where), mode = place ? place.mode : '';
      const own = ownLength(ctx.missions, place);
      const endless = isEndless(mode) && s.rotation;
      if (endless) {
        const per = PER_CYCLE[s.rotation] || 1, gap = own ? own.ms : (TYPICAL[mode].reward * MIN);
        return { ms: gap * 4 / per, from: own ? 'yours' : 'typical', note: (own ? 'your ' + (own.from === 'node' ? 'runs here' : mode + ' runs') : 'typical ' + mode) + ': a reward every ' + Math.round(gap / MIN * 10) / 10 + ' minutes, rotation ' + s.rotation + ' ' + per + ' in every 4' };
      }
      const run = own ? own.ms : ((TYPICAL[mode] && TYPICAL[mode].run) || TYPICAL_RUN) * MIN;
      return { ms: run, from: own ? 'yours' : 'typical', note: (own ? 'your ' + (own.from === 'node' ? 'runs here' : mode + ' runs') + ' (' + own.runs + ')' : 'a typical ' + (mode || 'mission') + ' run') + ': ' + Math.round(run / MIN * 10) / 10 + ' minutes' };
    }
    if (kind === 'Relic') {
      if (s.vaulted || !/\(Intact\)/.test(String(s.where || ''))) return null;   // Intact only; a vaulted relic cannot be farmed
      const own = ownFissure(ctx.missions), run = own ? own.ms : TYPICAL_FISSURE * MIN;
      const relic = relicFarm ? relicFarm(s.relic) : null;
      return { ms: run + (relic ? relic.expectedMs : 0), from: own ? 'yours' : 'typical', relic: relic || null,
        note: (own ? 'your fissure runs (' + own.runs + ')' : 'a typical fissure run') + ': ' + Math.round(run / MIN * 10) / 10 + ' minutes' + (relic ? ', plus ' + duration(relic.expectedMs) + ' to farm the relic' : ', with the relic in hand') };
    }
    if (kind === 'Sortie') return { ms: DAY, from: 'daily', note: 'one Sortie reward a day' };
    if (kind === 'Bounty') return { ms: TYPICAL_BOUNTY * MIN, from: 'typical', note: 'a typical bounty: ' + TYPICAL_BOUNTY + ' minutes' };
    if (kind === 'Key' || kind === 'Activity') return { ms: TYPICAL_OTHER * MIN, from: 'typical', note: 'a typical run: ' + TYPICAL_OTHER + ' minutes' };
    return null;   // enemies (no kill rate known), syndicate offerings (bought with standing)
  }

  // One thing to farm: { id, name, count }. ctx: { sources(name) -> drop sources, missions, pace(id) -> gained a day
  // or null, boosters (PantheonBoosters.active's list) }.
  // Returns { id, name, count, best: { where, kind, rotation, chance, amount, tries, expectedMs, pessimisticMs, from,
  // note } | null, pace: { perDay, expectedMs, pessimisticMs, boosted } | null, expectedMs, pessimisticMs, from, why }.
  // `why` says, when nothing could be timed, what stood in the way.
  function farmOne(need, ctx) {
    const c = ctx || {}, count = Math.max(1, Number(need && need.count) || 1), name = String((need && need.name) || '');
    const sources = typeof c.sources === 'function' ? (c.sources(name) || []) : [];
    const relicCache = new Map();
    const relicFarm = relic => {
      if (!relic) return null;
      if (!relicCache.has(relic)) {
        const got = bestSource(typeof c.sources === 'function' ? (c.sources(relic + ' Relic') || []) : [], 1, c, null);
        relicCache.set(relic, got);
      }
      return relicCache.get(relic);
    };
    const best = bestSource(sources, count, c, relicFarm);
    let pace = null;
    const perDay = typeof c.pace === 'function' ? Number(c.pace(need && need.id)) : NaN;
    if (perDay > 0) {
      const boost = gatherBoost(c.boosters), perMs = perDay / DAY;
      const expectedMs = boostedTime(count, perMs, boost), plain = count / perMs;
      pace = { perDay, expectedMs, pessimisticMs: Math.max(expectedMs, plain) * 1.5, boosted: boost.factor > 1 ? boost.names : [] };
    }
    const pick = best && (!pace || best.expectedMs <= pace.expectedMs) ? 'drop' : pace ? 'pace' : null;
    const why = pick ? '' : !sources.length ? 'Pantheon knows no place it drops' : sources.every(s => s.kind === 'Enemy') ? 'it drops only from enemies, and how many you meet in a minute is not known'
      : sources.some(s => s.kind === 'Syndicate') && sources.every(s => s.kind === 'Syndicate' || s.kind === 'Enemy') ? 'it is bought with standing'
      : sources.every(s => s.kind === 'Relic') ? 'its relics are vaulted' : 'no source of it can be timed';
    return { id: need && need.id, name, count, best, pace, from: pick === 'drop' ? best.from : pick === 'pace' ? 'pace' : '',
      expectedMs: pick === 'drop' ? best.expectedMs : pick === 'pace' ? pace.expectedMs : null,
      pessimisticMs: pick === 'drop' ? best.pessimisticMs : pick === 'pace' ? pace.pessimisticMs : null, why };
  }
  function bestSource(sources, count, ctx, relicFarm) {
    let best = null;
    for (const s of sources || []) {
      const p = Number(s && s.chance) / 100;
      if (!(p > 0)) continue;
      const len = tryLength(s, ctx, relicFarm);
      if (!len) continue;
      const amount = Math.max(1, Number(s.amount) || 1), t = tries(Math.ceil(count / amount), Math.min(1, p));
      if (!t) continue;
      const row = { where: s.where, kind: s.kind, rotation: s.rotation || null, chance: Number(s.chance), amount, tries: t, from: len.from, note: len.note,
        expectedMs: t.expected * len.ms, pessimisticMs: t.pessimistic * len.ms };
      if (!best || row.expectedMs < best.expectedMs) best = row;
    }
    return best;
  }

  // A goal's farming: needs [{ id, name, count }] farmed one after another (time spent on one thing is not counted
  // toward another, so a shared mission is counted twice: the times lean long). Returns { items, expectedMs,
  // pessimisticMs, timed, untimed: [item], typical (how many times rest on typical values), yours, boosted }.
  function farmGoal(needs, ctx) {
    const items = (needs || []).map(n => farmOne(n, ctx));
    const timed = items.filter(i => i.expectedMs != null), untimed = items.filter(i => i.expectedMs == null);
    return { items, timed: timed.length, untimed,
      expectedMs: timed.reduce((s, i) => s + i.expectedMs, 0), pessimisticMs: timed.reduce((s, i) => s + i.pessimisticMs, 0),
      typical: timed.filter(i => i.from === 'typical').length, yours: timed.filter(i => i.from === 'yours' || i.from === 'pace').length,
      boosted: timed.some(i => i.from === 'pace' && i.pace.boosted.length) };
  }

  // A plan's whole time: farming and earning the credits go side by side (both while playing), the builds come after.
  // farm: farmGoal's result; creditsMs: time to earn the credits short (null: unknown, 0: none short); buildSeconds.
  // Returns { expectedMs, pessimisticMs, complete (every part timed) }.
  function planTime(farm, creditsMs, buildSeconds) {
    const b = (Number(buildSeconds) || 0) * 1000, cr = creditsMs == null ? 0 : Number(creditsMs) || 0;
    const e = farm ? farm.expectedMs : 0, p = farm ? farm.pessimisticMs : 0;
    return { expectedMs: Math.max(e, cr) + b, pessimisticMs: Math.max(p, cr) + b, complete: creditsMs !== null && (!farm || !farm.untimed.length) };
  }

  // Short words for a time: "40 minutes", "3.5 hours", "2 days".
  function duration(ms) {
    const v = Number(ms) || 0;
    if (v < HOUR) { const m = Math.max(1, Math.round(v / MIN)); return m + (m === 1 ? ' minute' : ' minutes'); }
    if (v < 2 * DAY) { const h = Math.round(v / HOUR * 10) / 10; return h + (h === 1 ? ' hour' : ' hours'); }
    const d = v < 20 * DAY ? Math.round(v / DAY * 10) / 10 : Math.round(v / DAY);
    return d + ' days';
  }

  const api = { TYPICAL, MT, SURE, placeOf, modeOf, ownLength, ownFissure, tries, gatherBoost, boostedTime, tryLength, farmOne, farmGoal, planTime, duration };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonFarmTime = api;
})(typeof window !== 'undefined' ? window : globalThis);
