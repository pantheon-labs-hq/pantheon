// Pantheon engine: the mods and arcanes you ranked up (2026-12-25, asked: "I also want Pantheon to track when I rank up
// mods"). Pure: no page, file or network access.
// Input: the helper's log of rank-ups (accounts/<key>/rankups.json, Update-PantheonRankUpsFromInventory in
// helper/Pantheon.Account.psm1), told from two inventory copies one after the other; and what the game's log said of each
// rank-up as it was confirmed, its Endo, credits and time but never the mod (accounts/<key>/fusions.json,
// helper/Pantheon.Fusions.psm1). joined() puts the two together by time and cost.
// What it refuses: a cost for what is not paid in Endo (arcanes take copies, Tektolyst mods their own things), for a mod
// whose rarity is not known, and for a rank-up from before Pantheon kept them (it may have been several steps); and a
// time for one of several rank-ups that cost the same between the same two copies (which was which is not known).
'use strict';

(function (global) {
  const need = (name, file) => global[name] || (typeof require === 'function' ? require(file) : null);
  const DAY = 86400000;
  const num = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

  // log: the helper's list; info(item) -> { name, rarity, top } (top: its last rank, 0 when not known).
  // Returns the rank-ups, newest first: { item, name, kind ('mod' | 'arcane' | 'riven'), from, to, top, maxed, early,
  // at (the moment, else the copy that showed it), exact (at is the moment), since (else after this one), until (the copy that showed it), weight (its rarity's, 0 when it has no Endo cost), cost ({ endo, credits } | null) }.
  function rows(log, info) {
    const O = need('PantheonOmoikane', './omoikane.js'), out = [];
    for (const e of Array.isArray(log) ? log : []) {
      if (!e || typeof e.item !== 'string' || !e.item) continue;
      const from = num(e.from), to = num(e.to), when = num(e.when), at = when || num(e.sourceTime) || num(e.at);
      if (!(to > from) || !at) continue;
      const i = info(e.item) || {}, top = num(i.top);
      const kind = /\/CosmeticEnhancers\/(?!Peculiars\/)/.test(e.item) ? 'arcane' : /\/Randomized\//.test(e.item) ? 'riven' : 'mod';
      const paid = kind !== 'arcane' && !/\/Antiques\//.test(e.item);
      out.push({ item: e.item, name: i.name || 'A mod', kind, from, to, top, maxed: top > 0 && to >= top, early: !!e.early, at, exact: when > 0, until: num(e.sourceTime), since: when ? 0 : num(e.since),
        weight: paid && O ? (O.rankCost(kind === 'riven' ? 'RARE' : i.rarity, 0, 1) || { endo: 0 }).endo / 10 : 0,
        cost: paid && O && !e.early ? O.rankCost(kind === 'riven' ? 'RARE' : i.rarity, from, to) : null });
    }
    return out.map((r, n) => [r, n]).sort((a, b) => b[0].at - a[0].at || b[1] - a[1]).map(x => x[0]);
  }

  // The rank a fusion of this Endo takes a mod of this weight to from rank `from`; null when none does. (A rank costs
  // 10 x weight x 2^rank: to rank n in all 10 x weight x (2^n - 1).)
  function rankAfter(weight, from, endo) {
    const n = Math.log2(endo / (10 * weight) + Math.pow(2, from));
    return weight > 0 && Number.isInteger(n) && n > from && n <= 10 ? n : null;
  }
  // The rank-up a cost stands for, when only one fits: { weight, from, to }, else null (some costs fit several).
  function onlyFit(endo) {
    const fits = [];
    for (let w = 1; w <= 4; w++) for (let a = 0; a < 10; a++) { const b = rankAfter(w, a, endo); if (b) fits.push({ weight: w, from: a, to: b }); }
    return fits.length === 1 ? fits[0] : null;
  }
  // The fusions, in their order, that take a mod from one rank to another (indexes into list); null when none do.
  function steps(list, weight, from, to, start) {
    if (from === to) return [];
    for (let i = start || 0; i < list.length; i++) {
      const next = rankAfter(weight, from, list[i].endo);
      if (!next || next > to) continue;
      const rest = steps(list, weight, next, to, i + 1);
      if (rest) return [i].concat(rest);
    }
    return null;
  }

  // rows() with the log's fusions laid in. A row its fusions are found for gets their moment (the last one's) and exact;
  // an early one also the rank that first step went to. A fusion no row takes is a row of its own with no item: { item: null,
  // name: null, kind: 'mod', fit (onlyFit), from, to (0 when not known), at, exact: true, cost, waiting (true: no copy after it yet) }.
  // copyAt: when the newest inventory copy was made (ms).
  function joined(list, fusions, copyAt) {
    let free = (Array.isArray(fusions) ? fusions : []).filter(f => f && num(f.at) && num(f.endo)).map(f => ({ at: num(f.at), endo: num(f.endo), credits: num(f.credits) })).sort((a, b) => a.at - b.at);
    const out = list.map(r => Object.assign({}, r)), take = used => { free = free.filter(f => !used.includes(f)); };
    const near = r => free.filter(f => Math.abs(f.at - r.at) <= 10000);   // the card's id is made at the answer, to the second
    // Those whose moment is known first: a card's first rank-up, then any more of it up to its copy.
    for (const r of out.filter(x => x.exact && x.weight).sort((a, b) => a.at - b.at)) {
      const first = near(r).map(f => ({ f, to: rankAfter(r.weight, 0, f.endo) })).filter(x => x.to && x.to <= r.to).sort((a, b) => Math.abs(a.f.at - r.at) - Math.abs(b.f.at - r.at))[0];
      if (!first) continue;
      take([first.f]);
      if (r.early) { r.to = first.to; r.early = false; r.maxed = r.top > 0 && r.to >= r.top; r.cost = { endo: first.f.endo, credits: first.f.credits }; continue; }
      const later = free.filter(f => f.at > first.f.at && f.at <= r.until), more = steps(later, r.weight, first.to, r.to);
      if (more && more.length) { const used = more.map(i => later[i]); r.at = used[used.length - 1].at; take(used); }
    }
    const rest = out.filter(x => !x.exact && x.weight && !x.early), same = r => rest.filter(x => x.until === r.until && x.cost.endo === r.cost.endo).length > 1;
    for (const r of rest) {
      const span = free.filter(f => f.at > r.since && f.at <= r.until), way = steps(span, r.weight, r.from, r.to);
      if (!way) continue;
      const used = way.map(i => span[i]);
      if (!same(r)) { r.at = used[used.length - 1].at; r.exact = true; r.since = 0; }
      take(used);
    }
    for (const f of free) {
      const fit = onlyFit(f.endo);
      out.push({ item: null, name: null, kind: 'mod', fit, from: fit ? fit.from : 0, to: fit ? fit.to : 0, top: 0, maxed: !!fit && fit.to === 10, early: false, at: f.at, exact: true, since: 0, until: 0, weight: 0,
        cost: { endo: f.endo, credits: f.credits }, waiting: f.at > num(copyAt) });
    }
    return out.sort((a, b) => b.at - a.at);
  }

  // The figures over rows() of the last `days` days (0: all): { count (rank-ups), ranks, maxed, endo, credits, unpriced }.
  function totals(list, days, now) {
    const t = { count: 0, ranks: 0, maxed: 0, endo: 0, credits: 0, unpriced: 0 };
    for (const r of list) {
      if (days && r.at < now - days * DAY) continue;
      t.count++; t.ranks += r.to - r.from; if (r.maxed) t.maxed++;
      if (r.cost) { t.endo += r.cost.endo; t.credits += r.cost.credits; } else if (r.kind !== 'arcane') t.unpriced++;
    }
    return t;
  }

  const api = { rows, joined, onlyFit, totals };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRankUps = api;
})(typeof window !== 'undefined' ? window : globalThis);
