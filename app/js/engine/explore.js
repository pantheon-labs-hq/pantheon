// Pantheon engine: the mission explorer (P3, docs/planning/18-play-analytics.md §4, A13). Pure functions.
// filter -> group -> measure -> sort over the mission ledger. A view is plain data
// ({ period, filters[], groupBy, sortBy, desc, rewardKey }) so it can be saved by name (helper: views.json).
// Every row says how many missions it rests on and how many of them have their own inventory snapshots.
// ctx.fightOf(m), optional: { kills, killsAbout, downs, downsAtLeast }, each count null where nobody knows it.
'use strict';

(function (global) {
  const PERIODS = { all: 0, '1': 1, '7': 7, '30': 30, '90': 90 };
  const pad = n => String(n).padStart(2, '0');
  // (normalise, 2026-12-19) The local day and ISO week ("2026-W48") from engine/time.js, the one place for them.
  const dayOf = ms => PantheonTime.localDay(ms);
  const weekOf = ms => PantheonTime.localIsoWeek(ms);
  const titleCase = s => String(s).toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
  // (2026-12-15) A planet's name as names are written. The game wrote one region's name all in capitals until its
  // update of that day ("FORNAX", then "Fornax"), and the missions recorded before keep what the log said: left as
  // they were, the one planet was two groups. Only a name written all in capitals is touched.
  const planetName = p => (typeof p === 'string' && /[A-Z]{3}/.test(p) && p === p.toUpperCase())
    ? p.toLowerCase().replace(/(^|[\s-])(\S)/g, (all, gap, ch) => gap + ch.toUpperCase()) : p;
  function modeOf(m) {
    if (m.steelPath && /steel path/i.test(m.variant || '')) return titleCase(m.variant);
    if (m.steelPath) return 'Steel Path';
    if (m.alert || m.variant === 'alert') return 'Alert';
    if (m.variant === 'nightmare') return 'Nightmare';
    // (2026-12-15) no answer (the mission's start was not read): its own group, not with the normal runs
    return m.steelPath == null ? 'Not known' : 'Normal';
  }
  const MINUTE_BUCKETS = [[5, '0–5 min'], [10, '5–10 min'], [20, '10–20 min'], [40, '20–40 min'], [Infinity, '40+ min']];
  const usedGear = m => (m.used || []).filter(e => e && e.itemId && !/^SPECIAL_/.test(e.slot));

  // Each field: get(m, ctx) -> a value or a list of values (the mission counts in each group); label(v, ctx).
  const FIELDS = {
    type: { label: 'Mission type', get: m => m.missionType || 'unknown', name: (v, c) => (c.typeLabel ? c.typeLabel(v) : '') || v },
    node: { label: 'Node', get: m => m.node || 'unknown', name: (v, c, m) => { const n = c.nodeOf && c.nodeOf({ node: v, name: m && m.name, planet: m && m.planet }); return n ? planetName(n.name) + ' (' + planetName(n.planet) + ')' : v; } },
    planet: { label: 'Planet', get: (m, c) => { const n = c.nodeOf && c.nodeOf(m); return planetName((n && n.planet) || m.planet || 'unknown'); } },
    faction: { label: 'Faction', get: m => m.faction ? ((typeof window !== 'undefined' && window.PantheonKairos ? window.PantheonKairos.factionName(m.faction) : '') || titleCase(String(m.faction).replace(/^FC_/, '').replace(/_/g, ' '))) : 'unknown' },
    mode: { label: 'Mode', get: modeOf },
    squad: { label: 'Squad', get: m => (m.squadMax || 1) <= 1 ? 'Solo' : 'Squad of ' + m.squadMax },
    // ctx.presetOf (optional): the recorded preset, else the saved preset matched by gear (R145).
    preset: { label: 'Loadout', get: (m, c) => { if (c && c.presetOf) return c.presetOf(m) || 'unknown'; const lo = m.loadout; return lo && lo.preset && lo.preset.name && lo.matchesUsed !== false ? lo.preset.name : 'unknown'; } },
    frame: { label: 'Warframe', get: m => { const s = (m.used || []).find(e => e.slot === 'SUIT_SLOT'); return s ? s.itemId : 'unknown'; }, name: (v, c) => (c.itemName ? c.itemName(v, 'SUIT_SLOT') : '') || v },
    item: { label: 'Item used', get: m => { const g = usedGear(m); return g.length ? g.map(e => e.itemId) : ['unknown']; }, name: (v, c) => (c.itemName ? c.itemName(v) : '') || v },
    outcome: { label: 'Outcome', get: m => m.outcome || 'not finished' },
    day: { label: 'Day', get: m => dayOf(m.startedAt) },
    week: { label: 'Week', get: m => weekOf(m.startedAt) },
    hour: { label: 'Hour of day', get: m => pad(new Date(m.startedAt).getHours()) + ':00' },
    session: { label: 'Play session', get: m => String(m.sessionStartedAt || 'unknown'), name: (v, c) => (c.timeLabel && /^\d+$/.test(v) ? c.timeLabel(Number(v)) : v) },
    length: { label: 'Mission length', get: m => { const min = (m.durationMs || 0) / 60000; return MINUTE_BUCKETS.find(b => min < b[0])[1]; } },
    // (The stored values stay as they were, so saved views keep working; name() is what players see, s38.)
    snapshots: { label: 'Inventory checks', get: m => m.confidence === 'full' ? 'Own snapshots' : m.confidence === 'shared-window' ? 'Shared window' : 'No snapshot',
      name: v => ({ 'Own snapshots': 'Own check', 'Shared window': 'Counted together', 'No snapshot': 'No check' })[v] || v }
  };
  // Numeric fields for "at least / at most" filters.
  const NUMBERS = { minutes: { label: 'Minutes', get: m => (m.durationMs || 0) / 60000 }, squadSize: { label: 'Squad size', get: m => m.squadMax || 1 } };

  const MEASURES = {
    count: 'Missions', share: 'Share', timeMs: 'Time', avgMs: 'Average time', bestMs: 'Fastest', worstMs: 'Slowest', successRate: 'Succeeded',
    credits: 'Credits (reward)', creditsPerHour: 'Credits per hour', rewardTotal: 'Reward gained', rewardPerHour: 'Reward per hour', kills: 'Your kills', killsPerHour: 'Your kills per hour', downs: 'Your downs', xp: 'XP gained', ownXp: 'XP from own use', key: 'Name'
  };

  const listOf = v => Array.isArray(v) ? v : [v];
  function matches(m, f, ctx) {
    if (NUMBERS[f.field]) {
      const n = NUMBERS[f.field].get(m), v = Number(f.value);
      if (!isFinite(v)) return true;
      return f.op === 'atmost' ? n <= v : n >= v;
    }
    const def = FIELDS[f.field];
    if (!def) return true;
    const vals = listOf(def.get(m, ctx)).map(String);
    // a view saved with a planet's old spelling still finds its missions
    const hit = vals.includes(String(f.field === 'planet' ? planetName(f.value) : f.value));
    return f.op === 'isnot' ? !hit : hit;
  }

  function applyFilters(missions, spec, ctx, nowMs) {
    const days = PERIODS[spec && spec.period] || 0;
    const since = days ? (nowMs || Date.now()) - days * 86400000 : 0;
    return (missions || []).filter(m => (!since || (m.startedAt || 0) >= since) && ((spec && spec.filters) || []).every(f => matches(m, f, ctx)));
  }

  const delta = pair => (Number(pair && pair[1]) || 0) - (pair && pair[0] != null ? Number(pair[0]) : 0);

  // The explorer: one row per group (or one "All missions" row), measured, sorted.
  function explore(missions, spec, ctx, nowMs) {
    spec = spec || {}; ctx = ctx || {};
    const ms = applyFilters(missions, spec, ctx, nowMs);
    const def = FIELDS[spec.groupBy];
    const groups = new Map();
    const get = (k, m) => {
      if (!groups.has(k)) groups.set(k, { key: k, label: def ? (def.name ? def.name(k, ctx, m) : k) : 'All missions', missions: [] });
      return groups.get(k);
    };
    for (const m of ms) for (const k of def ? [...new Set(listOf(def.get(m, ctx)).map(String))] : ['all']) get(k, m).missions.push(m);
    const rows = [...groups.values()].map(g => {
      const r = { key: g.key, label: g.label, count: g.missions.length, share: ms.length ? g.missions.length / ms.length : 0,
        timeMs: 0, timed: 0, bestMs: null, worstMs: null, succeeded: 0, credits: 0, xp: 0, ownXp: 0,
        snapshots: { full: 0, shared: 0, none: 0 }, rewardTotal: 0, rewardMs: 0, rewardMissions: 0,
        kills: null, killMissions: 0, killMs: 0, killsAbout: false, downs: null, downMissions: 0, downsAtLeast: false };
      for (const m of g.missions) {
        const d = m.durationMs > 0 ? m.durationMs : 0;
        if (d) { r.timeMs += d; r.timed++; }
        if (m.outcome === 'succeeded') {
          r.succeeded++;
          if (d) { r.bestMs = r.bestMs == null ? d : Math.min(r.bestMs, d); r.worstMs = r.worstMs == null ? d : Math.max(r.worstMs, d); }
        }
        r.credits += m.creditsReward || 0;
        const u = m.usage || {}, kills = u.weaponKills || {};
        for (const e of usedGear(m)) {
          if (spec.groupBy === 'item' && e.itemId !== g.key) continue;
          r.xp += e.xp || 0;
          r.ownXp += Math.max(0, e.slot === 'SUIT_SLOT' ? (u.abilityOnly || 0) : (kills[e.itemId] || 0));
        }
        if (m.confidence === 'full') r.snapshots.full++; else if (m.confidence === 'shared-window') r.snapshots.shared++; else r.snapshots.none++;
        // (2026-12-25) Your kills and downs, only from missions where they are known (ctx.fightOf); the rest are no zero.
        const f = ctx.fightOf ? ctx.fightOf(m) : null;
        if (f && f.kills != null) { r.kills = (r.kills || 0) + f.kills; r.killMissions++; r.killMs += d; r.killTimed = (r.killTimed || 0) + (d ? f.kills : 0); if (f.killsAbout) r.killsAbout = true; }
        if (f && f.downs != null) { r.downs = (r.downs || 0) + f.downs; r.downMissions++; if (f.downsAtLeast) r.downsAtLeast = true; }
        // A reward per hour rests only on missions with their own snapshots (a shared window can't be split).
        if (spec.rewardKey && m.confidence === 'full') { r.rewardMissions++; r.rewardMs += d; r.rewardTotal += delta((m.changes || {})[spec.rewardKey]); }
      }
      r.avgMs = r.timed ? Math.round(r.timeMs / r.timed) : null;
      r.successRate = r.count ? r.succeeded / r.count : 0;
      r.creditsPerHour = r.timeMs ? Math.round(r.credits / r.timeMs * 3600000) : null;
      r.rewardPerHour = spec.rewardKey && r.rewardMs ? Math.round(r.rewardTotal / r.rewardMs * 3600000) : null;
      r.killsPerHour = r.killMs ? Math.round(r.killTimed / r.killMs * 3600000) : null;
      return r;
    });
    const by = MEASURES[spec.sortBy] ? spec.sortBy : 'count';
    const dir = spec.desc === false ? 1 : -1;
    rows.sort((a, b) => {
      if (by === 'key') return dir * String(a.key).localeCompare(String(b.key));
      const x = a[by], y = b[by];
      if (x == null && y == null) return b.count - a.count;
      if (x == null) return 1;
      if (y == null) return -1;
      return dir * (x - y) || b.count - a.count;
    });
    return { total: ms.length, rows, groupBy: def ? spec.groupBy : null };
  }

  // Values seen for a field (for filter pickers), most common first.
  function valuesOf(missions, field, ctx) {
    const def = FIELDS[field];
    if (!def) return [];
    const map = new Map();
    for (const m of missions || []) for (const v of new Set(listOf(def.get(m, ctx || {})).map(String))) {
      if (!map.has(v)) map.set(v, { value: v, label: def.name ? def.name(v, ctx || {}, m) : v, count: 0 });
      map.get(v).count++;
    }
    return [...map.values()].sort((a, b) => b.count - a.count || String(a.label).localeCompare(String(b.label)));
  }

  // Inventory keys gained in missions with their own snapshots (for the reward picker), most often first.
  function rewardKeys(missions) {
    const map = new Map();
    for (const m of missions || []) {
      if (m.confidence !== 'full') continue;
      for (const [k, pair] of Object.entries(m.changes || {})) if (delta(pair) > 0 && !/^(nwact|helminth)\|/.test(k)) map.set(k, (map.get(k) || 0) + 1);
    }
    return [...map.entries()].map(([key, missions]) => ({ key, missions })).sort((a, b) => b.missions - a.missions || a.key.localeCompare(b.key));
  }

  // Ready-made views for the plan's analyses (A1, A2, A5, A6, A8, A9, A11, A12); each opens in the explorer.
  const BUILT_IN = [
    { id: 'rewards-by-type', name: 'Rewards per hour by mission type', ref: 'A1', spec: { period: 'all', filters: [], groupBy: 'type', sortBy: 'creditsPerHour', desc: true, rewardKey: '' } },
    { id: 'best-node', name: 'Best node for a reward (pick one)', ref: 'A2', spec: { period: 'all', filters: [], groupBy: 'node', sortBy: 'rewardPerHour', desc: true, rewardKey: 'cur:RegularCredits' } },
    { id: 'fastest', name: 'Fastest runs by mission type', ref: 'A5', spec: { period: 'all', filters: [{ field: 'outcome', op: 'is', value: 'succeeded' }], groupBy: 'type', sortBy: 'bestMs', desc: false, rewardKey: '' } },
    { id: 'trend', name: 'Your trend week by week', ref: 'A5', spec: { period: 'all', filters: [], groupBy: 'week', sortBy: 'key', desc: true, rewardKey: '' } },
    { id: 'solo-squad', name: 'Solo vs squad', ref: 'A6', spec: { period: 'all', filters: [], groupBy: 'squad', sortBy: 'count', desc: true, rewardKey: '' } },
    { id: 'gear', name: 'Gear you use most', ref: 'A8', spec: { period: 'all', filters: [], groupBy: 'item', sortBy: 'ownXp', desc: true, rewardKey: '' } },
    { id: 'sessions', name: 'Per play session', ref: 'A9', spec: { period: 'all', filters: [], groupBy: 'session', sortBy: 'key', desc: true, rewardKey: '' } },
    { id: 'days', name: 'Days you play', ref: 'A11', spec: { period: 'all', filters: [], groupBy: 'day', sortBy: 'key', desc: true, rewardKey: '' } },
    { id: 'hours', name: 'Hours you play', ref: 'A11', spec: { period: 'all', filters: [], groupBy: 'hour', sortBy: 'key', desc: false, rewardKey: '' } },
    { id: 'presets', name: 'Loadouts and how runs went', ref: 'A12', spec: { period: 'all', filters: [], groupBy: 'preset', sortBy: 'count', desc: true, rewardKey: '' } },
    { id: 'kills', name: 'Your kills per hour by mission type', ref: 'A5', spec: { period: 'all', filters: [], groupBy: 'type', sortBy: 'killsPerHour', desc: true, rewardKey: '' } }
  ];

  // A view as the helper stores it must use known fields only (the helper checks too).
  function cleanSpec(spec) {
    const s = spec || {};
    return {
      period: Object.prototype.hasOwnProperty.call(PERIODS, s.period) ? s.period : 'all',
      filters: (Array.isArray(s.filters) ? s.filters : []).filter(f => f && (FIELDS[f.field] || NUMBERS[f.field]) && ['is', 'isnot', 'atleast', 'atmost'].includes(f.op))
        .slice(0, 12).map(f => ({ field: f.field, op: f.op, value: String(f.value == null ? '' : f.value).slice(0, 120) })),
      groupBy: FIELDS[s.groupBy] ? s.groupBy : '',
      sortBy: MEASURES[s.sortBy] ? s.sortBy : 'count',
      desc: s.desc !== false,
      rewardKey: typeof s.rewardKey === 'string' ? s.rewardKey.slice(0, 200) : ''
    };
  }

  const api = { explore, applyFilters, valuesOf, rewardKeys, cleanSpec, FIELDS, NUMBERS, MEASURES, PERIODS, BUILT_IN, weekOf, dayOf, modeOf, planetName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonExplore = api;
})(typeof window !== 'undefined' ? window : globalThis);
