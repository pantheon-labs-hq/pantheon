// Pantheon engine: the year in review (plan 53, Janus's "Year in review" tab), after the layout of Steam's yearly
// replay. Asked: "Look at Steam's year-in-review profile layout", "Yes, plan for this", "I want hours in Warframe, hours
// in mission, and missions", "Year in review", then "Build it". Pure functions.
//
// Sources as engine/stats.js: the mission ledger (missions, their time, gear, type, squad, Steel Path), the account
// history (Mastery Rank, items maxed, new items, currencies, resources) and the daily copies of DE's lifetime numbers
// (hours in the game, missions completed, kills). Each figure says where it came from when a source is missing.
'use strict';

(function (global) {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const BIG_XP = ['Suits', 'SpaceSuits', 'MechSuits', 'Sentinels', 'KubrowPets', 'MoaPets', 'Hoverboards', 'Motorcycles'];
  const WEAPON_SLOTS = ['LONG_GUN_SLOT', 'PISTOL_SLOT', 'MELEE_SLOT', 'HEAVY_GUN_SLOT', 'ARCH_GUN_SLOT', 'ARCH_MELEE_SLOT'];
  // The radar's spokes: mission types in families (a type no rule names is Other).
  const FAMILIES = [
    { id: 'quick', label: 'Quick missions', re: /^MT_(EXTERMINATION|CAPTURE|RESCUE|SABOTAGE|INTEL|SPY|MOBILE_DEFENSE|HIVE|ASSAULT|EVACUATION|LANDSCAPE_HUB)$/ },
    { id: 'endless', label: 'Endless', re: /^MT_(SURVIVAL|DEFENSE|EXCAVATE|TERRITORY|ARTIFACT|VOID_CASCADE|VOID_FLOOD|VOID_ARMAGEDDON|ALCHEMY|CORRUPTION|DEFECTION|ARENA|ENDLESS_.*)$/ },
    { id: 'open', label: 'Open worlds', re: /^MT_LANDSCAPE$/ },
    { id: 'duviri', label: 'Duviri', re: /^MT_(DUVIRI|ENDLESS_DUVIRI|CIRCUIT)/ },
    { id: 'railjack', label: 'Railjack', re: /^MT_(RAILJACK|SKIRMISH|VOLATILE|ORPHIX|PURSUIT|RACE|ASSAULT_RJ)/ },
    { id: 'bosses', label: 'Bosses', re: /^MT_(ASSASSINATION|ARCHON|NETRACELLS|DEEP_ARCHIMEDEA)/ }
  ];
  const familyOf = t => (FAMILIES.find(f => f.re.test(String(t || ''))) || { id: 'other' }).id;

  const num = v => (Number.isFinite(Number(v)) ? Number(v) : 0);
  // (normalise, 2026-12-19) Local days from engine/time.js, the one place for them.
  const dayKey = ms => PantheonTime.localDay(ms);
  const keyDate = k => new Date(PantheonTime.localDayOf(k));
  const nextKey = k => PantheonTime.nextLocalDay(k);
  const yearSpan = y => ({ from: new Date(y, 0, 1).getTime(), to: new Date(y + 1, 0, 1).getTime() });
  const monthSpan = (y, m) => ({ from: new Date(y, m, 1).getTime(), to: new Date(y, m + 1, 1).getTime() });
  const xpUnit = item => (BIG_XP.includes(item && item.source) ? 1000 : 500);
  // (the one XP-to-rank rule, PantheonProgress.rankOf; its own formula when progress.js is not loaded)
  const rankAt = (xp, unit, cap) => (global.PantheonProgress && global.PantheonProgress.rankOf ? global.PantheonProgress.rankOf(num(xp), unit, cap) : Math.min(cap, Math.floor(Math.sqrt(Math.max(0, num(xp)) / unit))));

  // The change in one of DE's lifetime numbers between from and to (from the last copy before from, else the first copy
  // inside: partial). null when there are not two copies to compare.
  function copyDelta(copies, from, to, key) {
    const list = copies.filter(c => Number.isFinite(Number(c.stats[key])));
    const before = list.filter(c => c.at < from), inside = list.filter(c => c.at >= from && c.at < to);
    if (!inside.length) return null;
    const base = before.length ? before[before.length - 1] : inside[0], last = inside[inside.length - 1];
    if (base === last) return null;
    return { value: Math.max(0, num(last.stats[key]) - num(base.stats[key])), partial: !before.length, since: base.at };
  }

  // The longest run of days in a set of day keys: { days, from, to } (keys), or null.
  function longestRun(keys) {
    const sorted = [...new Set(keys)].sort();
    let best = null, start = null, prev = null, len = 0;
    for (const k of sorted) {
      if (prev && nextKey(prev) === k) len++; else { start = k; len = 1; }
      if (!best || len > best.days) best = { days: len, from: start, to: k };
      prev = k;
    }
    return best;
  }

  // The ledger's missions of a span, gathered: time, counts, gear with its months and days, families, splits.
  function gather(missions, from, to, year) {
    const list = (missions || []).filter(m => m && num(m.startedAt) >= from && num(m.startedAt) < to);
    const o = { count: list.length, succeeded: 0, timeMs: 0, steelPath: { missions: 0, timeMs: 0 }, squad: { missions: 0, timeMs: 0 }, days: new Set(),
      months: Array.from({ length: 12 }, () => ({ timeMs: 0, missions: 0, gear: new Map() })), families: new Map(), gear: new Map(), byDay: new Map() };
    for (const m of list) {
      const ms = num(m.durationMs) > 0 ? num(m.durationMs) : 0, d = new Date(num(m.startedAt)), mi = d.getFullYear() === year ? d.getMonth() : -1, dk = dayKey(m.startedAt);
      if (m.outcome === 'succeeded') o.succeeded++;
      o.timeMs += ms; o.days.add(dk);
      if (m.steelPath) { o.steelPath.missions++; o.steelPath.timeMs += ms; }
      if (num(m.squadMax) > 1) { o.squad.missions++; o.squad.timeMs += ms; }
      const fam = familyOf(m.missionType), fr = o.families.get(fam) || { missions: 0, timeMs: 0 }; fr.missions++; fr.timeMs += ms; o.families.set(fam, fr);
      if (mi >= 0) { o.months[mi].timeMs += ms; o.months[mi].missions++; }
      const dayFrames = o.byDay.get(dk) || new Set(); o.byDay.set(dk, dayFrames);
      for (const e of m.used || []) {
        if (!e || !e.itemId || /^SPECIAL_/.test(e.slot)) continue;
        const g = o.gear.get(e.itemId) || { itemId: e.itemId, slot: e.slot, missions: 0, timeMs: 0, months: new Array(12).fill(0), days: new Set() };
        g.missions++; g.timeMs += ms; g.days.add(dk); if (mi >= 0) { g.months[mi] += ms; o.months[mi].gear.set(e.itemId, (o.months[mi].gear.get(e.itemId) || 0) + ms); }
        o.gear.set(e.itemId, g);
        if (e.slot === 'SUIT_SLOT') dayFrames.add(e.itemId);
      }
    }
    return o;
  }

  // The first month with time after a month or more with none, following an earlier month with time; or -1.
  function pickedBackUp(months) {
    let seen = false;
    for (let i = 0; i < months.length; i++) {
      if (months[i] > 0 && seen && i > 0 && months[i - 1] === 0) return i;
      if (months[i] > 0) seen = true;
    }
    return -1;
  }

  // The account history's records of a span: Mastery Ranks reached and items maxed, with when Pantheon saw them;
  // each item's first and last XP.
  function historyEvents(history, from, to, arsenal) {
    const byId = new Map((arsenal || []).map(a => [a.id, a])), out = { ranks: [], maxed: [], xp: new Map() };
    const list = (history || []).filter(r => r && !r.first && num(r.at) >= from && num(r.at) < to && r.changes && typeof r.changes === 'object').sort((a, b) => a.at - b.at);
    for (const r of list) {
      for (const [key, pair] of Object.entries(r.changes)) {
        if (!Array.isArray(pair)) continue;
        if (key === 'cur:PlayerLevel') for (let n = num(pair[0]) + 1; n <= num(pair[1]); n++) out.ranks.push({ rank: n, at: r.at });
        else if (key.startsWith('xp|')) {
          const id = key.slice(3), item = byId.get(id), x = out.xp.get(id) || { first: pair[0], last: pair[1] };
          x.last = pair[1]; out.xp.set(id, x);
          if (!item) continue;
          const unit = xpUnit(item), cap = num(item.maxRank) || 30;
          if (rankAt(pair[1], unit, cap) >= cap && rankAt(pair[0], unit, cap) < cap && !out.maxed.some(m => m.id === id)) out.maxed.push({ id, at: r.at });
        }
      }
    }
    return out;
  }

  // The three headline numbers and the tiles of a span (also last year's, for "more than last year"; strict: DE's
  // numbers only when the copies cover the whole span, so a few days at its end are not taken for a year).
  function figures(src, from, to, g, acct, strict) {
    const copies = src.copies, whole = d => (d && strict && d.partial ? null : d);
    const game = whole(copyDelta(copies, from, to, 'TimePlayedSec')), done = whole(copyDelta(copies, from, to, 'MissionsCompleted')), kills = whole(copyDelta(copies, from, to, 'KillsTotal'));
    // DE's count covers only the days since the first copy when none is older than the span. Where Pantheon's own records
    // hold more missions than that, they reach further back and are the count: a year's total stood beside a larger count for the
    // Steel Path (the first copy was younger than the records).
    const deDone = done && !(done.partial && g.succeeded > done.value) ? done : null;
    return {
      hoursGame: game ? game.value / 3600 : null, hoursGamePartial: !!(game && game.partial),
      hoursMissions: g.count ? g.timeMs / 3600000 : null,
      missions: deDone ? deDone.value : g.count ? g.succeeded : null, missionsFrom: deDone ? 'de' : g.count ? 'ledger' : null,
      mrGain: acct ? acct.mrGain : null, maxed: acct ? acct.maxed.length : null, newItems: acct ? acct.newItems.length : null,
      steelPath: g.count ? g.steelPath.missions : null, kills: kills ? kills.value : null
    };
  }

  // The whole review of one year. src: { missions, history, profile (daily copies), arsenal, itemName(id, slot) };
  // now: the time it is (the current year runs to it, "so far").
  function yearReview(src, year, now) {
    const s = src || {}, t = Number(now) || Date.now(), y = Math.floor(Number(year)) || new Date(t).getFullYear(), span = yearSpan(y), last = yearSpan(y - 1);
    const copies = (s.profile || []).filter(c => c && c.stats && num(c.at) > 0).sort((a, b) => a.at - b.at);
    const S = global.PantheonStats, src2 = { missions: s.missions, history: s.history, profile: copies, arsenal: s.arsenal, itemName: s.itemName };
    const acctOf = sp => { const st = S ? S.periodStats(src2, { kind: 'year', offset: 0, from: sp.from, to: sp.to, label: '' }) : null; return st && st.account ? st.account : null; };
    const g = gather(s.missions, span.from, span.to, y), acct = acctOf(span), gLast = gather(s.missions, last.from, last.to, y - 1);
    const name = (id, slot) => (s.itemName ? s.itemName(id, slot) : null) || 'An item';
    const firstMission = (s.missions || []).reduce((m, x) => (x && num(x.startedAt) > 0 ? Math.min(m, num(x.startedAt)) : m), Infinity);
    const copiesIn = copies.filter(c => c.at >= span.from && c.at < span.to).length;
    const out = { year: y, label: String(y), soFar: t < span.to, from: span.from, to: Math.min(span.to, t),
      enough: g.days.size >= 30 || copiesIn >= 60, missionDays: g.days.size, copiesIn,
      recordsFrom: { missions: firstMission === Infinity ? null : firstMission, profile: copies.length ? copies[0].at : null } };
    out.headline = figures({ copies }, span.from, span.to, g, acct);
    out.headline.missionsRecordedFrom = out.recordsFrom.missions != null && out.recordsFrom.missions > span.from ? out.recordsFrom.missions : null;
    // From when DE's own numbers count, for the page to say when they do not reach back to the year's start.
    const deSince = key => { const d = copyDelta(copies, span.from, span.to, key); return d && d.partial ? d.since : null; };
    out.headline.hoursGameSince = deSince('TimePlayedSec'); out.headline.killsSince = deSince('KillsTotal');
    const lastAcct = acctOf(last), lf = figures({ copies }, last.from, last.to, gLast, lastAcct, true);
    out.lastYear = Object.values(lf).some(v => v != null && v !== false && v !== 'de' && v !== 'ledger') ? lf : null;

    // Gear: share of mission time (of missions when no times were recorded).
    const total = g.timeMs, shareOf = x => (total > 0 ? x.timeMs / total : g.count ? x.missions / g.count : 0);
    const newIds = new Set(acct ? acct.newItems : []);
    const gear = [...g.gear.values()].map(x => ({ itemId: x.itemId, slot: x.slot, name: name(x.itemId, x.slot), missions: x.missions, timeMs: x.timeMs, share: shareOf(x),
      months: x.months, firstMonth: x.months.findIndex(v => v > 0), isNew: newIds.has(x.itemId), streak: longestRun([...x.days]), backUp: pickedBackUp(x.months) }))
      .sort((a, b) => b.timeMs - a.timeMs || b.missions - a.missions);
    out.frames = gear.filter(x => x.slot === 'SUIT_SLOT');
    out.weapons = gear.filter(x => WEAPON_SLOTS.includes(x.slot));
    out.gear = gear;
    const hist = historyEvents(s.history, span.from, span.to, s.arsenal), byId = new Map((s.arsenal || []).map(a => [a.id, a]));
    out.top = out.frames.slice(0, 3).map(f => {
      const item = byId.get(f.itemId), x = hist.xp.get(f.itemId), unit = xpUnit(item), cap = num(item && item.maxRank) || 30;
      return Object.assign({}, f, { rankFrom: x && x.first != null ? rankAt(x.first, unit, cap) : null, rankTo: x ? rankAt(x.last, unit, cap) : null, maxed: hist.maxed.some(m => m.id === f.itemId) });
    });

    // What you played (the radar) and how (the two splits).
    out.families = FAMILIES.map(f => { const r = g.families.get(f.id) || { missions: 0, timeMs: 0 }; return { id: f.id, label: f.label, missions: r.missions, timeMs: r.timeMs, share: total > 0 ? r.timeMs / total : g.count ? r.missions / g.count : 0 }; });
    const other = g.families.get('other');
    out.otherShare = other ? (total > 0 ? other.timeMs / total : other.missions / Math.max(1, g.count)) : 0;
    out.splits = g.count ? {
      squad: { missions: g.squad.missions / g.count, time: total > 0 ? g.squad.timeMs / total : null },
      steelPath: { missions: g.steelPath.missions / g.count, time: total > 0 ? g.steelPath.timeMs / total : null }
    } : null;

    // Hours by month: the ledger's time stacked by the top three Warframes (the rest as Other); DE's hours in the game
    // beside it; a month with neither has no records.
    const top3 = out.top.map(f => f.itemId);
    out.months = g.months.map((m, i) => {
      const ms = monthSpan(y, i), gameH = copyDelta(copies, ms.from, ms.to, 'TimePlayedSec');
      const parts = top3.map(id => ({ itemId: id, hours: (m.gear.get(id) || 0) / 3600000 }));
      const otherH = Math.max(0, m.timeMs / 3600000 - parts.reduce((a, p) => a + p.hours, 0)), future = ms.from > t;
      return { month: i, label: MONTHS[i].slice(0, 3), missionHours: m.timeMs / 3600000, missions: m.missions, parts, otherHours: otherH,
        gameHours: gameH ? gameH.value / 3600 : null, noRecords: !future && !m.missions && !gameH, future };
    });

    // Finished this year (with when Pantheon saw it).
    out.finished = hist.ranks.map(r => ({ kind: 'rank', label: 'Mastery Rank ' + r.rank, at: r.at }))
      .concat(hist.maxed.map(m => ({ kind: 'maxed', itemId: m.id, label: name(m.id), at: m.at }))).sort((a, b) => a.at - b.at);

    // The longest streak: days with a mission recorded, and days DE's missions-completed grew since the day before.
    const deDays = [];
    for (let i = 1; i < copies.length; i++) {
      const a = copies[i - 1], b = copies[i];
      if (b.at < span.from || b.at >= span.to) continue;
      if (nextKey(dayKey(a.at)) === dayKey(b.at) && num(b.stats.MissionsCompleted) > num(a.stats.MissionsCompleted)) deDays.push(dayKey(b.at));
    }
    const run = longestRun([...g.days, ...deDays]);
    if (run) {
      const inRun = k => k >= run.from && k <= run.to, frames = new Set();
      for (const [k, set] of g.byDay) if (inRun(k)) for (const id of set) frames.add(id);
      const fromLedger = [...g.days].some(inRun), fromDe = deDays.some(inRun);
      out.streak = { days: run.days, from: keyDate(run.from).getTime(), to: keyDate(run.to).getTime(), frames: frames.size, source: fromLedger && fromDe ? 'both' : fromLedger ? 'missions' : 'de' };
    } else out.streak = null;

    // By the numbers.
    const pv = k => { const d = copyDelta(copies, span.from, span.to, k); return d ? d.value : null; };
    out.numbers = [
      ['Credits', acct && acct.credits], ['Platinum', acct && acct.platinum], ['Endo', acct && acct.endo], ['Standing earned', acct && acct.standing], ['Ranks gained on your gear', acct && acct.ranks],
      ['Melee kills', pv('MeleeKills')], ['Revives', pv('ReviveCount')], ['Ciphers solved', pv('CiphersSolved')], ['Items picked up', pv('PickupCount')], ['Deaths', pv('Deaths')]
    ].filter(r => r[1] != null && r[1] !== 0).map(([label, value]) => ({ label, value }));
    out.gained = acct ? acct.gained.slice(0, 5) : [];

    // The timeline: each month's gear, its share of the month's time, new this year on its first month.
    out.timeline = g.months.map((m, i) => {
      const tot = [...m.gear].filter(([id]) => (g.gear.get(id) || {}).slot === 'SUIT_SLOT').reduce((a, [, v]) => a + v, 0) || m.timeMs;
      const rows = [...m.gear].map(([id, ms]) => { const x = gear.find(q => q.itemId === id); return { itemId: id, slot: x.slot, name: x.name, share: tot ? ms / tot : 0, isNew: x.isNew && x.firstMonth === i }; })
        .filter(r => r.slot === 'SUIT_SLOT').sort((a, b) => b.share - a.share);
      return { month: i, label: MONTHS[i], frames: rows };
    }).filter(m => m.frames.length);

    out.sentence = sentence(out);
    return out;
  }

  // One or two short sentences summing up the year, from fixed rules over its numbers.
  function sentence(r) {
    const bits = [], h = r.headline;
    if (r.splits && r.splits.steelPath.missions >= 0.5) bits.push('a Steel Path year');
    const fam = r.families.slice().sort((a, b) => b.share - a.share)[0];
    if (fam && fam.share >= 0.5) bits.push('mostly ' + fam.label.toLowerCase());
    if (r.top[0] && r.top[0].share >= 0.4) bits.push('a lot of ' + r.top[0].name);
    if (h.newItems != null && h.newItems >= 40) bits.push('plenty of new gear');
    if (h.mrGain != null && h.mrGain >= 3) bits.push(h.mrGain + ' Mastery Ranks up');
    if (r.streak && r.streak.days >= 14) bits.push('a ' + r.streak.days + '-day streak');
    if (!bits.length) return r.soFar ? 'Your year in Warframe so far.' : 'Your year in Warframe.';
    const two = bits.slice(0, 2);
    return two[0].charAt(0).toUpperCase() + two[0].slice(1) + (two[1] ? ', and ' + two[1] : '') + '.';
  }

  // What a shared file and a friend's view carry: totals, names and shares; no dates or days.
  function shareable(r) {
    if (!r) return null;
    const h = r.headline, round = v => (v == null ? null : Math.round(v * 10) / 10);
    return {
      year: r.year, soFar: !!r.soFar, sentence: String(r.sentence).slice(0, 120),
      hoursGame: round(h.hoursGame), hoursMissions: round(h.hoursMissions), missions: h.missions, mrGain: h.mrGain, maxed: h.maxed, newItems: h.newItems, steelPath: h.steelPath, kills: h.kills,
      frames: r.top.map(f => ({ name: f.name, share: Math.round(f.share * 1000) / 1000, missions: f.missions })),
      weapons: r.weapons.slice(0, 5).map(w => ({ name: w.name, share: Math.round(w.share * 1000) / 1000 })),
      families: r.families.map(f => ({ id: f.id, share: Math.round(f.share * 1000) / 1000 })),
      months: r.months.map(m => round(m.missionHours || m.gameHours || 0)),
      streak: r.streak ? r.streak.days : null
    };
  }
  // A file's review read back: known fields only, short strings, numbers in range.
  function cleanShared(v) {
    if (!v || typeof v !== 'object') return null;
    const str = (x, n) => String(x == null ? '' : x).replace(/[<>\u0000-\u001F]/g, '').slice(0, n);
    const n = (x, max) => (x == null || !Number.isFinite(Number(x)) ? null : Math.max(0, Math.min(max, Number(x))));
    const share = x => n(x, 1) || 0, year = Math.floor(Number(v.year));
    if (!(year >= 2013 && year <= 2200)) return null;
    return {
      year, soFar: !!v.soFar, sentence: str(v.sentence, 120),
      hoursGame: n(v.hoursGame, 9000), hoursMissions: n(v.hoursMissions, 9000), missions: n(v.missions, 1e6), mrGain: n(v.mrGain, 100), maxed: n(v.maxed, 1e5), newItems: n(v.newItems, 1e5), steelPath: n(v.steelPath, 1e6), kills: n(v.kills, 1e9),
      frames: (Array.isArray(v.frames) ? v.frames : []).slice(0, 3).map(f => ({ name: str(f && f.name, 60), share: share(f && f.share), missions: n(f && f.missions, 1e6) || 0 })),
      weapons: (Array.isArray(v.weapons) ? v.weapons : []).slice(0, 5).map(f => ({ name: str(f && f.name, 60), share: share(f && f.share) })),
      families: (Array.isArray(v.families) ? v.families : []).filter(f => f && FAMILIES.some(q => q.id === f.id)).map(f => ({ id: f.id, share: share(f.share) })),
      months: (Array.isArray(v.months) ? v.months : []).slice(0, 12).map(x => n(x, 744) || 0),
      streak: n(v.streak, 366)
    };
  }

  const api = { FAMILIES, familyOf, yearReview, shareable, cleanShared, longestRun, pickedBackUp, MONTHS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonYear = api;
})(typeof window !== 'undefined' ? window : globalThis);
