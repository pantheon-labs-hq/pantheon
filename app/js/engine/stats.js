// Pantheon engine: your week, month, year and all time (plan 51, the Janus page). Asked: "I want a 'your
// month/year/all time' page with player stats", and the same stats as a choice on the shared card. Pure functions.
//
// Three sources, each with its own start (the page says where each begins, rather than showing zeros):
// - the mission ledger (/api/missions; kept forever, while mission tracking is on): missions, time, types, planets,
//   gear used, the busiest day;
// - the account history (/api/account/history; one record per inventory read): Mastery Rank, new items, ranks, items
//   maxed, resources, platinum, credits, Endo, standing;
// - DE's lifetime stats, one copy a day (/api/account/profile-stats): missions completed, hours played, kills; all
//   time from the first copy, and a span's change once there is a copy from before it.
'use strict';

(function (global) {
  const DAY = 86400000;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const KINDS = ['week', 'month', 'year', 'all'];
  const BIG_XP = ['Suits', 'SpaceSuits', 'MechSuits', 'Sentinels', 'KubrowPets', 'MoaPets', 'Hoverboards', 'Motorcycles'];
  const WEAPON_SLOTS = ['LONG_GUN_SLOT', 'PISTOL_SLOT', 'MELEE_SLOT', 'HEAVY_GUN_SLOT', 'ARCH_GUN_SLOT', 'ARCH_MELEE_SLOT'];

  // A local day's key ("2026-12-17") and its start.
  const dayKey = ms => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const startOfDay = ms => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

  // A span: { kind, offset, from, to, label } (from inclusive, to exclusive; local time). offset 0 is the span now
  // running, 1 the one before. Weeks start on Monday (your own days; the game's reset is not used here).
  function periodOf(kind, offset, now) {
    const k = KINDS.includes(kind) ? kind : 'month', off = Math.max(0, Math.floor(Number(offset) || 0)), t = Number(now) || Date.now();
    if (k === 'all') return { kind: k, offset: 0, from: 0, to: Infinity, label: 'All time' };
    const d = new Date(startOfDay(t));
    if (k === 'week') {
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * off);
      const from = d.getTime(), end = new Date(from); end.setDate(end.getDate() + 7);
      return { kind: k, offset: off, from, to: end.getTime(), label: off === 0 ? 'This week' : off === 1 ? 'Last week' : 'Week of ' + d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3) + (d.getFullYear() !== new Date(t).getFullYear() ? ' ' + d.getFullYear() : '') };
    }
    if (k === 'month') {
      const s = new Date(d.getFullYear(), d.getMonth() - off, 1), e = new Date(s.getFullYear(), s.getMonth() + 1, 1);
      return { kind: k, offset: off, from: s.getTime(), to: e.getTime(), label: MONTHS[s.getMonth()] + ' ' + s.getFullYear() };
    }
    const s = new Date(d.getFullYear() - off, 0, 1), e = new Date(s.getFullYear() + 1, 0, 1);
    return { kind: k, offset: off, from: s.getTime(), to: e.getTime(), label: String(s.getFullYear()) };
  }
  // The span before (same kind); null for all time.
  function previous(p, now) { return p && p.kind !== 'all' ? periodOf(p.kind, p.offset + 1, now) : null; }
  const inSpan = (ms, p) => Number(ms) >= p.from && Number(ms) < p.to;

  // The XP an item needs per rank squared, and the rank its XP gives (as account.js).
  const xpUnit = item => (BIG_XP.includes(item && item.source) ? 1000 : 500);
  const rankAt = (xp, unit, cap) => Math.min(cap, Math.floor(Math.sqrt(Math.max(0, Number(xp) || 0) / unit)));

  // From the mission ledger.
  function missionStats(missions, p, itemOf) {
    const list = (missions || []).filter(m => m && inSpan(m.startedAt, p));
    const out = { count: list.length, succeeded: 0, failed: 0, timeMs: 0, steelPath: 0, credits: 0, types: [], planets: [], frames: [], weapons: [], bestDay: null };
    const types = new Map(), planets = new Map(), days = new Map(), gear = new Map();
    for (const m of list) {
      if (m.outcome === 'succeeded') out.succeeded++; else if (m.outcome === 'failed' || m.outcome === 'aborted') out.failed++;
      const ms = Number(m.durationMs) > 0 ? Number(m.durationMs) : 0;
      out.timeMs += ms; out.credits += Number(m.creditsReward) || 0; if (m.steelPath) out.steelPath++;
      const t = m.missionType || 'unknown', tr = types.get(t) || { type: t, count: 0, timeMs: 0 }; tr.count++; tr.timeMs += ms; types.set(t, tr);
      if (m.planet) { const pr = planets.get(m.planet) || { name: m.planet, count: 0, timeMs: 0 }; pr.count++; pr.timeMs += ms; planets.set(m.planet, pr); }
      const dk = dayKey(m.startedAt), dr = days.get(dk) || { day: dk, count: 0, timeMs: 0 }; dr.count++; dr.timeMs += ms; days.set(dk, dr);
      for (const e of m.used || []) {
        if (!e || !e.itemId || /^SPECIAL_/.test(e.slot)) continue;
        const g = gear.get(e.itemId) || { itemId: e.itemId, slot: e.slot, missions: 0, timeMs: 0 }; g.missions++; g.timeMs += ms; gear.set(e.itemId, g);
      }
    }
    const byUse = (a, b) => b.count - a.count || b.timeMs - a.timeMs;
    out.types = [...types.values()].sort(byUse);
    out.planets = [...planets.values()].sort(byUse);
    out.bestDay = [...days.values()].sort((a, b) => b.timeMs - a.timeMs || b.count - a.count)[0] || null;
    const named = g => Object.assign(g, { name: itemOf ? itemOf(g.itemId, g.slot) : null });
    const gs = [...gear.values()].sort((a, b) => b.missions - a.missions || b.timeMs - a.timeMs);
    out.frames = gs.filter(g => g.slot === 'SUIT_SLOT').slice(0, 3).map(named);
    out.weapons = gs.filter(g => WEAPON_SLOTS.includes(g.slot)).slice(0, 5).map(named);
    return out;
  }

  // From the account history: the records read inside the span (not the first read, which lists everything).
  function accountStats(history, p, arsenal) {
    const list = (history || []).filter(r => r && !r.first && inSpan(r.at, p) && r.changes && typeof r.changes === 'object');
    const byId = new Map((arsenal || []).map(a => [a.id, a]));
    const out = { reads: list.length, mrGain: 0, platinum: 0, credits: 0, endo: 0, standing: 0, ranks: 0, newItems: [], maxed: [], gained: [], spent: [] };
    const res = new Map();
    const delta = pair => (Array.isArray(pair) ? (Number(pair[1]) || 0) - (Number(pair[0]) || 0) : 0);
    for (const r of list) {
      for (const [key, pair] of Object.entries(r.changes)) {
        const d = delta(pair);
        if (key === 'cur:PlayerLevel') out.mrGain += d;
        else if (key === 'cur:PremiumCredits' || key === 'cur:PremiumCreditsFree') out.platinum += d;
        else if (key === 'cur:RegularCredits') out.credits += d;
        else if (key === 'cur:FusionPoints') out.endo += d;
        else if (key.startsWith('standing|') && d > 0) out.standing += d;
        else if (key.startsWith('MiscItems|')) { const t = key.slice(10); res.set(t, (res.get(t) || 0) + d); }
        else if (key.startsWith('xp|')) {
          const id = key.slice(3), item = byId.get(id);
          if (Array.isArray(pair) && pair[0] == null) { if (!out.newItems.includes(id)) out.newItems.push(id); }
          if (!item || d <= 0) continue;
          const unit = xpUnit(item), cap = Number(item.maxRank) || 30, before = rankAt(pair[0], unit, cap), after = rankAt(pair[1], unit, cap);
          out.ranks += Math.max(0, after - before);
          if (after >= cap && before < cap && !out.maxed.includes(id)) out.maxed.push(id);
        }
      }
    }
    const rs = [...res].map(([type, n]) => ({ type, n }));
    out.gained = rs.filter(x => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 8);
    out.spent = rs.filter(x => x.n < 0).sort((a, b) => a.n - b.n).slice(0, 8).map(x => ({ type: x.type, n: -x.n }));
    return out;
  }

  // From the daily copies of DE's lifetime stats ([{ day, at, stats }], any order). All time: the newest copy. A span:
  // the change from the last copy before it to the last one inside it (from the first copy inside it when there is
  // none before; then partial is true).
  const PROFILE_KEYS = ['MissionsCompleted', 'MissionsFailed', 'MissionsQuit', 'TimePlayedSec', 'KillsTotal', 'MeleeKills', 'PickupCount', 'Deaths', 'CiphersSolved', 'ReviveCount', 'Income'];
  function profileStats(copies, p) {
    const list = (copies || []).filter(c => c && c.stats && Number(c.at) > 0).sort((a, b) => a.at - b.at);
    if (!list.length) return null;
    const pick = c => { const o = {}; for (const k of PROFILE_KEYS) if (Number.isFinite(Number(c.stats[k]))) o[k] = Number(c.stats[k]); return o; };
    if (p.kind === 'all') return { values: pick(list[list.length - 1]), partial: false, since: list[0].at, change: false };
    const inside = list.filter(c => inSpan(c.at, p)), before = list.filter(c => c.at < p.from);
    if (!inside.length) return null;
    const base = before.length ? before[before.length - 1] : inside[0], last = inside[inside.length - 1];
    if (base === last) return null;
    const a = pick(base), b = pick(last), values = {};
    for (const k of Object.keys(b)) if (k in a) values[k] = Math.max(0, b[k] - a[k]);
    return { values, partial: !before.length, since: base.at, change: true };
  }

  // Everything for one span. src: { missions, history, profile (daily copies), arsenal, itemName(id, slot) }.
  // Each part is null when its source has nothing for the span; starts says where each source begins.
  function periodStats(src, p) {
    const s = src || {}, firstOf = (list, f) => (list || []).reduce((m, x) => (x && Number(f(x)) > 0 ? Math.min(m, Number(f(x))) : m), Infinity);
    const starts = { missions: firstOf(s.missions, m => m.startedAt), history: firstOf(s.history, r => r.at), profile: firstOf(s.profile, c => c.at) };
    for (const k of Object.keys(starts)) if (starts[k] === Infinity) starts[k] = null;
    const covers = k => starts[k] != null && starts[k] <= p.from;
    const m = starts.missions != null ? missionStats(s.missions, p, s.itemName) : null;
    const a = starts.history != null ? accountStats(s.history, p, s.arsenal) : null;
    return { period: p, starts, covers: { missions: covers('missions'), history: covers('history'), profile: p.kind === 'all' || covers('profile') },
      missions: m && m.count ? m : null, account: a && a.reads ? a : null, profile: profileStats(s.profile, p) };
  }

  // Which source gives the span's hours and missions (2026-12-19, data convergence step 1c): 'ledger' (Pantheon's
  // mission log) when it covers the whole span; else 'de-profile' (DE's lifetime totals, or their change over the span)
  // when they cover it; else whichever has something, the ledger first; null when neither has. All time is never
  // covered by the ledger (it starts when tracking began), so all time shows DE's lifetime totals when there are any.
  function playSource(st) {
    const pv = st.profile ? st.profile.values : {}, deHas = pv.TimePlayedSec != null || pv.MissionsCompleted != null;
    const deCovers = deHas && (st.period.kind === 'all' || !st.profile.partial);
    if (st.missions && st.covers.missions) return 'ledger';
    if (deCovers) return 'de-profile';
    return st.missions ? 'ledger' : deHas ? 'de-profile' : null;
  }

  // The headline figures (as the page and the card show them): [{ key, label, value (number), text, from, partial }],
  // only those with a source. Hours and missions come from one source (playSource): `from` says which ('ledger' or
  // 'de-profile') and `partial` is true when that source starts inside the span (it covers only part of it).
  function headline(st) {
    const pv = st.profile ? st.profile.values : {};
    const from = playSource(st), led = from === 'ledger';
    const partial = led ? !st.covers.missions : from === 'de-profile' ? st.period.kind !== 'all' && !!st.profile.partial : false;
    const tag = from ? { from, partial } : null;
    // (hours and missions carry their source's tag)
    const out = [], add = (key, label, value, text) => out.push(Object.assign({ key, label, value, text: text != null ? text : Number(value).toLocaleString('en-US') }, (key === 'hours' || key === 'missions') && tag ? tag : {}));
    const hours = led ? st.missions.timeMs / 3600000 : from && pv.TimePlayedSec != null ? pv.TimePlayedSec / 3600 : null;
    // (2026-12-19, polish pass 3) Under an hour, in minutes ("Time in missions: 12 min"), not "Hours in missions 0.2".
    if (hours != null && hours < 1) add('hours', led ? 'Time in missions' : 'Time played', hours, Math.round(hours * 60) + ' min');
    else if (hours != null) add('hours', led ? 'Hours in missions' : 'Hours played', hours, (hours >= 10 ? Math.round(hours) : Math.round(hours * 10) / 10).toLocaleString('en-US'));
    const missions = led ? st.missions.count : from ? pv.MissionsCompleted : null;
    if (missions != null) add('missions', led ? 'Missions' : 'Missions completed', missions, null);
    if (st.account) add('mr', 'Mastery Rank', st.account.mrGain, (st.account.mrGain > 0 ? '+' : '') + st.account.mrGain);
    if (st.account) add('maxed', 'Items maxed', st.account.maxed.length);
    if (st.account) add('new', 'New items', st.account.newItems.length);
    // (Kills are DE's numbers alone: from when they count, when no copy is older than the span.)
    if (pv.KillsTotal != null) { add('kills', 'Kills', pv.KillsTotal); if (st.period.kind !== 'all' && st.profile.partial) out[out.length - 1].since = st.profile.since; }
    if (st.account) add('platinum', 'Platinum', st.account.platinum, (st.account.platinum > 0 ? '+' : '') + st.account.platinum.toLocaleString('en-US'));
    return out;
  }

  // The totals a shared file carries (plan 51): numbers and names only; no dates, days or mission times.
  function shareable(st) {
    if (!st) return null;
    const h = headline(st), o = { span: st.period.kind, label: String(st.period.label).slice(0, 40), figures: h.map(f => ({ key: f.key, label: f.label, text: f.text })) };
    if (st.missions) {
      o.frames = st.missions.frames.map(g => g.name).filter(Boolean).slice(0, 3);
      o.weapons = st.missions.weapons.map(g => g.name).filter(Boolean).slice(0, 5);
      o.types = st.missions.types.slice(0, 5).map(t => ({ type: t.type, count: t.count }));
    }
    return o;
  }
  // A file's stats read back: only the known fields, short strings, at most a few of each.
  function cleanShared(v) {
    if (!v || typeof v !== 'object' || !KINDS.includes(v.span)) return null;
    const str = (x, n) => String(x == null ? '' : x).replace(/[<>\u0000-\u001F]/g, '').slice(0, n);
    const keys = ['hours', 'missions', 'mr', 'maxed', 'new', 'kills', 'platinum'];
    return {
      span: v.span, label: str(v.label, 40),
      figures: (Array.isArray(v.figures) ? v.figures : []).filter(f => f && keys.includes(f.key)).slice(0, 8).map(f => ({ key: f.key, label: str(f.label, 30), text: str(f.text, 20) })),
      frames: (Array.isArray(v.frames) ? v.frames : []).slice(0, 3).map(x => str(x, 60)),
      weapons: (Array.isArray(v.weapons) ? v.weapons : []).slice(0, 5).map(x => str(x, 60)),
      types: (Array.isArray(v.types) ? v.types : []).slice(0, 5).filter(t => t && typeof t.type === 'string').map(t => ({ type: str(t.type, 60), count: Math.max(0, Math.floor(Number(t.count) || 0)) })),
      // (Plan 53) A year in review, when shared (engine/year-review.js checks it).
      review: v.review && global.PantheonYear ? global.PantheonYear.cleanShared(v.review) : null
    };
  }

  const api = { KINDS, periodOf, previous, periodStats, headline, playSource, shareable, cleanShared, dayKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonStats = api;
})(typeof window !== 'undefined' ? window : globalThis);
