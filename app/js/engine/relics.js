// Pantheon engine: the game's VOID RELICS / REFINEMENT screen, worked out from the account and the catalogue
// (PantheonRelics, s57; Plan 36, seen in the running game on 2026-12-05: pantheon-notes/design/relics-in-game.md).
// Pure: no page.
//
// The game lists the relics the player owns as tiles ("x12", the relic's picture, "Meso V13 Relic"), one tile per
// relic and refinement. Era icons filter (ALL, Lith, Meso, Neo, Axi, Requiem), a menu sorts (NAME, REFINEMENT, OWNED),
// a search filters, and "COLLECTED 40/800  RADIANT 5/800" counts the relics owned at all and owned Radiant. A
// selected relic shows its six rewards (common, uncommon, rare), each with how many the player owns, and the four
// refinements with what each costs in Void Traces.
'use strict';

(function (global) {
  const ERAS = ['Lith', 'Meso', 'Neo', 'Axi', 'Requiem'];
  const REFINEMENTS = ['Intact', 'Exceptional', 'Flawless', 'Radiant'];
  // What refining to each costs in Void Traces (the game's REFINE button, and the wiki).
  const TRACES = { Intact: 0, Exceptional: 25, Flawless: 50, Radiant: 100 };
  // The chance of one reward of each rarity at each refinement, in percent (the wiki's Void Relic page; three commons,
  // two uncommons and one rare share 100%).
  const CHANCE = { Intact: { COMMON: 25.33, UNCOMMON: 11, RARE: 2 }, Exceptional: { COMMON: 23.33, UNCOMMON: 13, RARE: 4 },
    Flawless: { COMMON: 20, UNCOMMON: 17, RARE: 6 }, Radiant: { COMMON: 16.67, UNCOMMON: 20, RARE: 10 } };
  const SUFFIX = { Bronze: 'Intact', Silver: 'Exceptional', Gold: 'Flawless', Platinum: 'Radiant' };

  function refinementOf(id) { const m = /(Bronze|Silver|Gold|Platinum)$/.exec(String(id || '')); return m ? SUFFIX[m[1]] : 'Intact'; }
  function eraOf(name) { const m = /^(Lith|Meso|Neo|Axi|Requiem)\b/.exec(String(name || '')); return m ? m[1] : null; }
  // The relic itself, whatever its refinement: its id without the refinement's suffix.
  function baseOf(id) { return String(id || '').replace(/(Bronze|Silver|Gold|Platinum)$/, ''); }

  // tiles(account, opts) -> { tiles, collected, radiant, total, byEra }.
  //   account: PantheonAccount.buildAccount (resources: [{ type, name, count }]).
  //   opts: { row(id) -> catalogue row or null, relicIds: every relic id the game has (for the totals) }.
  function tiles(account, opts) {
    const o = opts || {}, row = o.row || (() => null);
    const list = [];
    for (const r of (account && account.resources) || []) {
      if (!(r.count > 0)) continue;
      const rr = row(r.type);
      if (!rr || rr.category !== 'Relic') continue;
      const name = String(rr.name || r.name || '').replace(/\s+(Intact|Exceptional|Flawless|Radiant)$/, '');
      list.push({ id: r.type, base: baseOf(r.type), name, era: eraOf(name), refinement: refinementOf(r.type), count: r.count,
        vaulted: !!(rr.entry && rr.entry.vaulted) });
    }
    const bases = new Set((o.relicIds || []).map(baseOf));
    // (s57) The game's COLLECTED and RADIANT counts follow the era filter (seen 2026-12-06): byEra[era] = { collected,
    // radiant, total }, the era of a relic the game has from its name.
    const byEra = {};
    for (const e of ERAS) byEra[e] = { collected: 0, radiant: 0, total: 0 };
    const eraOfBase = new Map();
    for (const id of o.relicIds || []) {
      const b = baseOf(id);
      if (eraOfBase.has(b)) continue;
      const rr = row(id), e = eraOf(String((rr && rr.name) || ''));
      eraOfBase.set(b, e);
      if (byEra[e]) byEra[e].total++;
    }
    for (const b of new Set(list.map(t => t.base))) { const e = eraOfBase.get(b) || (list.find(t => t.base === b) || {}).era; if (byEra[e]) byEra[e].collected++; }
    for (const b of new Set(list.filter(t => t.refinement === 'Radiant').map(t => t.base))) { const e = eraOfBase.get(b) || (list.find(t => t.base === b) || {}).era; if (byEra[e]) byEra[e].radiant++; }
    return { tiles: list, collected: new Set(list.map(t => t.base)).size, radiant: new Set(list.filter(t => t.refinement === 'Radiant').map(t => t.base)).size, total: bases.size, byEra };
  }

  // The tiles a view shows. v: {
  //   era: 'All' | one of ERAS; words: the relic's name, or (s59) any reward's name ("styanax neuroptics");
  //   (s59) refinements: [] (any) or some of REFINEMENTS; vaulted: 'any' | 'vaulted' | 'available';
  //   set: a prime set's name or ''; needed: true = only relics with rewards still needed;
  //   minCount, maxCount: owned between (0 = no bound); added: 'any' | 'new' (came in since last marked seen) |
  //   'vendor' | 'mission' (new, from there);
  //   sort: 'owned' | 'name' | 'refinement' | (s59) 'added' | 'needed' | 'ducats' | 'rareDucats' | 'era' }.
  // The s59 fields need enrich() first; without it they do not filter.
  function view(list, v) {
    const s = v || {}, words = String(s.words || '').toLowerCase().trim(), era = s.era || 'All';
    const terms = words ? words.split(/\s+/) : [];
    const refs = Array.isArray(s.refinements) ? s.refinements : [];
    const hay = t => (t.name + ' ' + (t.rewardNames || []).join(' ')).toLowerCase();
    const min = Number(s.minCount) || 0, max = Number(s.maxCount) || 0;
    const shown = (list || []).filter(t => (era === 'All' || t.era === era)
      && (!terms.length || t.name.toLowerCase().includes(words) || terms.every(w => hay(t).includes(w)))
      && (!refs.length || refs.includes(t.refinement))
      && (!s.vaulted || s.vaulted === 'any' || (s.vaulted === 'vaulted') === !!t.vaulted)
      && (!s.set || (t.sets || []).includes(s.set))
      && (!s.needed || t.needed > 0)
      && (!min || t.count >= min) && (!max || t.count <= max)
      && (!s.added || s.added === 'any' || (t.added > 0 && (s.added === 'new' || (t.addedSources || []).includes(s.added)))));
    const byName = (a, b) => a.name.localeCompare(b.name) || REFINEMENTS.indexOf(a.refinement) - REFINEMENTS.indexOf(b.refinement);
    const sort = s.sort || 'owned';
    if (sort === 'name') shown.sort(byName);
    else if (sort === 'refinement') shown.sort((a, b) => REFINEMENTS.indexOf(b.refinement) - REFINEMENTS.indexOf(a.refinement) || byName(a, b));
    else if (sort === 'added') shown.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0) || (b.added || 0) - (a.added || 0) || byName(a, b));
    else if (sort === 'needed') shown.sort((a, b) => (b.needed || 0) - (a.needed || 0) || b.count - a.count || byName(a, b));
    else if (sort === 'ducats') shown.sort((a, b) => (b.ducats || 0) - (a.ducats || 0) || byName(a, b));
    else if (sort === 'rareDucats') shown.sort((a, b) => (b.rareDucats || 0) - (a.rareDucats || 0) || byName(a, b));
    else if (sort === 'era') shown.sort((a, b) => ERAS.indexOf(a.era) - ERAS.indexOf(b.era) || byName(a, b));
    else shown.sort((a, b) => b.count - a.count || byName(a, b));
    return shown;
  }

  // A relic's six rewards with their rarity, their chance at a refinement, and how many the player owns.
  // opts: { row(id), owned(id) -> count }.
  function rewards(relicRow, refinement, opts) {
    const o = opts || {}, row = o.row || (() => null), owned = o.owned || (() => 0);
    const order = PantheonVocab.map('rarity', 'order');   // (normalise, 2026-12-19) the shared vocabulary's order
    const list = (relicRow && relicRow.entry && Array.isArray(relicRow.entry.relicRewards) ? relicRow.entry.relicRewards : []).filter(r => r && r.rewardName);
    const chance = CHANCE[refinement] || CHANCE.Intact;
    return list.map(r => {
      const rarity = String(r.rarity || 'COMMON').toUpperCase(), rr = row(r.rewardName) || {};
      const id = rr.id || r.rewardName;
      return { id, name: String(rr.name || r.rewardName.split('/').pop()), rarity, chance: chance[rarity] || 0, count: Number(r.itemCount) || 1,
        owned: owned(id) || owned(r.rewardName) || 0, ducats: rr.entry && Number(rr.entry.primeSellingPrice) || 0 };
    }).sort((a, b) => order[a.rarity] - order[b.rarity] || a.name.localeCompare(b.name));
  }

  // ---------- (s59) Recent additions ----------
  // Relics (and Aya) that came in between two AlecaFrame copies, from the account's history records ({ at,
  // sourceTime, first, changes: { "MiscItems|<id>": [before, after] } }), each batch told where it most likely came
  // from by what the game's log saw in that window:
  //   'vendor'  purchases, and no mission or trade;  'mission'  missions, no purchase or trade;
  //   'trade'   a trade only;  'mixed'  more than one of those;  'unknown'  the log saw nothing (or was not read then).
  // A syndicate or Steel Path relic pack is three cards, each a relic or Aya (seen in the game, 2026-12-09), so a vendor batch of packs says whether every card is accounted for.
  // history: newest or oldest first, any order. play: { purchases, sessions: [{ missions|activities|stays, trades }] } or null.
  // (2026-12-19) /api/eelog sends `stays` for `activities` and `missions`: each place (with none, each mission) but the
  // hubs, its startedAt, endedAt and outcomeAt.
  // opts: { row(id) -> catalogue row }. Returns batches newest first:
  //   { at, from, source, relics: [{ id, count }], relicCount, aya, purchases, packs, cards, complete }.
  const AYA = '/Lotus/Types/Items/MiscItems/SchismKey';
  const PACK = /ProjectionPack$/;
  function additions(history, play, opts) {
    const o = opts || {}, row = o.row || (() => null);
    const recs = (history || []).filter(r => r && r.changes).map(r => ({ r, t: Number(r.sourceTime) || Number(r.at) || 0 })).filter(x => x.t > 0).sort((a, b) => a.t - b.t);
    const buys = ((play && play.purchases) || []).filter(p => p && p.outcome === 'done');
    const missions = [], trades = [];
    for (const s of (play && play.sessions) || []) {
      for (const m of (s.activities || s.stays || s.missions || [])) if (m && m.kind !== 'hub' && m.startedAt) missions.push({ from: Number(m.startedAt), to: Number(m.endedAt || m.outcomeAt || m.startedAt) });
      for (const t of (s.trades || [])) if (t && t.outcome !== 'failed' && t.at) trades.push(Number(t.doneAt || t.at));
    }
    const logFrom = Math.min(Infinity, ...((play && play.sessions) || []).map(s => Number(s.startedAt) || Infinity));
    const out = [];
    for (let i = 0; i < recs.length; i++) {
      const { r, t } = recs[i];
      if (r.first) continue;
      const from = i > 0 ? recs[i - 1].t : 0;
      const relics = []; let aya = 0;
      for (const k of Object.keys(r.changes)) {
        const ch = r.changes[k]; if (!Array.isArray(ch)) continue;
        const up = (Number(ch[1]) || 0) - (Number(ch[0]) || 0); if (!(up > 0)) continue;
        const id = k.split('|').slice(1).join('|');
        if (id === AYA) { aya += up; continue; }
        const rr = row(id); if (rr && rr.category === 'Relic') relics.push({ id, count: up });
      }
      if (!relics.length && !aya) continue;
      const inWin = x => x > from && x <= t;
      const bought = buys.filter(p => inWin(Number(p.at)));
      const played = missions.some(m => m.to > from && m.from <= t);
      const traded = trades.some(inWin);
      const kinds = (bought.length ? 1 : 0) + (played ? 1 : 0) + (traded ? 1 : 0);
      // The oldest record kept has no copy before it here: its window is not known.
      const source = i === 0 ? 'unknown' : kinds > 1 ? 'mixed' : bought.length ? 'vendor' : played ? 'mission' : traded ? 'trade' : 'unknown';
      const packs = bought.filter(p => PACK.test(String(p.item || ''))).reduce((n, p) => n + (Number(p.count) || 1), 0);
      const relicCount = relics.reduce((n, x) => n + x.count, 0);
      relics.sort((a, b) => b.count - a.count || String(a.id).localeCompare(String(b.id)));
      out.push({ at: t, from, source, relics, relicCount, aya, purchases: bought, packs, cards: packs * 3,
        complete: source === 'vendor' && packs > 0 ? relicCount + aya === packs * 3 : null, logged: from >= logFrom || t >= logFrom });
    }
    return out.reverse();
  }
  // How many of each relic came in, from batches after `seenAt` (ms), optionally only of some sources:
  // Map id -> { count, at (latest), sources: Set }.
  function newCounts(batches, seenAt, sources) {
    const m = new Map();
    for (const b of batches || []) {
      if (!(b.at > (Number(seenAt) || 0)) || (sources && !sources.includes(b.source))) continue;
      for (const x of b.relics) { const e = m.get(x.id) || { count: 0, at: 0, sources: new Set() }; e.count += x.count; e.at = Math.max(e.at, b.at); e.sources.add(b.source); m.set(x.id, e); }
    }
    return m;
  }

  // ---------- (s59) What each tile holds, for filters and sorts ----------
  // The prime set a reward belongs to: "Citrine Prime Chassis Blueprint" -> "Citrine Prime"; null for Forma and the like.
  function setOf(name) { const m = /^(.+? Prime)\b/.exec(String(name || '')); return m ? m[1] : null; }
  // enrich(tiles, opts): adds to each tile
  //   rewardNames, sets, needed (rewards you own none of, from a set you have not mastered), neededNames,
  //   rareDucats, ducats (expected Ducats a run at the tile's refinement), vaulted (Varzia's stock counts as on sale),
  //   added (count new since seenAt), addedAt, addedSources.
  // opts: { row, owned(id), mastered: Set of item names, onSale: Set of relic names, added: newCounts(...) Map }.
  function enrich(list, opts) {
    const o = opts || {}, row = o.row || (() => null), mastered = o.mastered || new Set(), onSale = o.onSale || new Set(), added = o.added || new Map();
    for (const t of list || []) {
      const rw = rewards(row(t.id) || row(t.base + 'Bronze'), t.refinement, { row, owned: o.owned });
      t.rewardNames = rw.map(r => r.name);
      t.sets = [...new Set(rw.map(r => setOf(r.name)).filter(Boolean))];
      const need = rw.filter(r => !r.owned && setOf(r.name) && !mastered.has(setOf(r.name)));
      t.needed = need.length; t.neededNames = need.map(r => r.name);
      const rare = rw.find(r => r.rarity === 'RARE');
      t.rareDucats = rare ? rare.ducats : 0;
      t.ducats = Math.round(rw.reduce((n, r) => n + r.chance / 100 * r.ducats, 0) * 10) / 10;
      if (onSale.has(t.name + ' Relic') || onSale.has(t.name)) t.vaulted = false;
      const a = added.get(t.id);
      t.added = a ? a.count : 0; t.addedAt = a ? a.at : 0; t.addedSources = a ? [...a.sources] : [];
    }
    return list;
  }

  // The most Void Traces the player can hold: 100 + 50 per Mastery Rank (the wiki's Void Traces page).
  function traceCap(mr) { return 100 + 50 * Math.max(0, Number(mr) || 0); }

  const api = { ERAS, REFINEMENTS, TRACES, CHANCE, AYA, refinementOf, eraOf, baseOf, setOf, tiles, view, rewards, traceCap, additions, newCounts, enrich };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonRelics = api;
})(typeof window !== 'undefined' ? window : globalThis);
