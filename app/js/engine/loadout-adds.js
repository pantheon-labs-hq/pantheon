// What one part of a loadout adds to another item's numbers (2026-12-28, asked: "The panel should have a section on the
// side for the other elements in the loadout that are contributing to that item's stats"). Pure: numbers in, numbers out.
// The page (app/js/loadout-panel.js) works an item out as the loadout carries it, then again with one part taken away;
// the difference between the two is what that part adds. No game number is written here.
//
// A row is { key, label, unit ('%' | 'x' | 's' | ''), value (what the arsenal shows), full (with every conditional on; null
// = the same) }. Exposes window.PantheonLoadoutAdds.
'use strict';

(function () {
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  // The rows of one attack mode (PantheonAttacks.arsenalModes) in one flat list. An attack of its own (an explosion, a
  // heavy attack) has its name before the label; types: whether the damage of each type is listed too.
  function rowsOfMode(mode) {
    const out = [];
    if (!mode) return out;
    const attacks = mode.attacks || [], several = attacks.length > 1;
    const put = (key, label, unit, value, full, type) => out.push(Object.assign({ key, label, unit: unit || '', value: num(value) || 0, full: num(full) }, type ? { type } : {}));
    for (const r of mode.stats || []) put(r.key, r.label, r.unit, r.value, r.full);
    attacks.forEach((a, i) => {
      const at = several ? a.name + ': ' : '';
      for (const r of a.own || []) put(i + '|' + r.key, at + r.label, r.unit, r.value, r.full);
      put(i + '|total', several ? at + 'damage' : 'Total damage', '', a.total, a.totalFull);
      for (const t of a.types || []) put(i + '|type|' + t.type, at + t.type, '', t.value, t.full, t.type);
    });
    return out;
  }
  // Too small to be seen on the page: under one part in 2,000 of the number, or under what one decimal shows.
  const seen = (d, of) => Math.abs(d) > Math.max(0.004, Math.abs(of) * 5e-4);
  // What is different: rows (the loadout as it is) against without (one part taken away). -> [{ key, label, unit, arsenal,
  // allOn }], each the gain from having the part (negative: it takes away); arsenal 0 = only with the conditionals on.
  // A damage type is listed only when the part is what brings it (or it takes the type away): how a gain is split over
  // the types says nothing the total doesn't.
  function changes(rows, without) {
    const other = new Map((without || []).map(r => [r.key, r])), out = [];
    const full = r => (r.full == null ? r.value : r.full);
    const compare = (r, z) => {
      if (r.type && ((r.value > 0 || full(r) > 0) === (z.value > 0 || full(z) > 0)) && ((r.value > 0) === (z.value > 0))) return;
      const a = r.value - z.value, b = full(r) - full(z), arsenal = seen(a, r.value) ? a : 0, allOn = seen(b, full(r)) ? b : 0;
      if (arsenal || allOn) out.push(Object.assign({ key: r.key, label: r.label, unit: r.unit, arsenal, allOn }, r.type ? { type: r.type } : {}));
    };
    for (const r of rows || []) { compare(r, other.get(r.key) || { value: 0, full: null }); other.delete(r.key); }
    for (const z of other.values()) compare({ key: z.key, label: z.label, unit: z.unit, value: 0, full: null, type: z.type }, z);
    return out;
  }
  // The damage of a weapon's several attacks in one line where a part raises them all by the same share (an Ability
  // Strength mod on an exalted blade: its hit, heavy attack and slams alike): the first attack's, with every: 'every' or 'most'. An
  // attack that gains by another share keeps its line. rows: the loadout as it is.
  function fold(list, rows) {
    const of = new Map((rows || []).map(r => [r.key, r])), first = list.find(c => c.key === '0|total');
    if (!first) return list;
    const share = (c, k) => { const r = of.get(c.key), all = r ? (k === 'arsenal' ? r.value : r.full == null ? r.value : r.full) : 0; return all ? c[k] / all : 0; };
    const alike = c => ['arsenal', 'allOn'].every(k => Math.abs(share(c, k) - share(first, k)) < 0.02);
    const totals = list.filter(c => c !== first && /^\d+\|total$/.test(c.key)), same = totals.filter(alike);
    if (!same.length) return list;
    return list.filter(c => !same.includes(c)).map(c => (c === first ? Object.assign({}, c, { label: same.length === totals.length ? 'Damage, every attack' : 'Damage, most attacks', every: same.length === totals.length ? 'every' : 'most' }) : c));
  }
  // A loadout with one mod, arcane or shard of one slot left out, for working the item out again. lo: the loadout; cfg:
  // that slot's config (the account's shape); part: { slot, where: 'mods' | 'extra' | 'arcanes' | 'aura' | 'exilus' |
  // 'stance' | 'shards', at (its place in a list) }, or { slot, all: [{ where, at }] } for several of one slot at once;
  // shards: the Warframe's Archon shards. The loadout given is not changed.
  function without(lo, cfg, part, shards) {
    const s = lo.slots[part.slot], next = Object.assign({}, s), list = part.all || [part];
    let over = Object.assign({}, cfg);
    for (const p of list) {
      if (p.where === 'shards') { next.shards = (next.shards || shards || []).map((x, i) => (i === p.at ? null : x)); continue; }
      if (Array.isArray(over[p.where])) over[p.where] = over[p.where].map((x, i) => (i === p.at ? null : x));
      else over[p.where] = null;
    }
    // (Arcanes and what sits past the eight mods are read as lists without holes.)
    over.arcanes = (over.arcanes || []).filter(Boolean); over.extra = (over.extra || []).filter(Boolean);
    next.over = over;
    return Object.assign({}, lo, { slots: Object.assign({}, lo.slots, { [part.slot]: next }) });
  }
  // The parts of a config, one entry each: [{ slot, where, at, type (game id), rank }]. A Riven is left out (it is on a
  // weapon, and gives only that weapon something).
  function partsOf(slot, cfg) {
    const out = [], put = (where, at, s) => { if (s && s.type && !s.riven) out.push({ slot, where, at, type: s.type, rank: Number(s.rank) || 0 }); };
    if (!cfg) return out;
    put('aura', 0, cfg.aura); (cfg.extra || []).forEach((s, i) => put('extra', i, s));
    (cfg.mods || []).forEach((s, i) => put('mods', i, s));
    put('exilus', 0, cfg.exilus); put('stance', 0, cfg.stance);
    (cfg.arcanes || []).forEach((s, i) => put('arcanes', i, s));
    return out;
  }
  // The largest gains first; what is there without a condition before what is not.
  function order(list) {
    const size = x => x.changes.reduce((m, c) => Math.max(m, c.of ? Math.abs(c.arsenal || c.allOn) / Math.max(1e-9, Math.abs(c.of)) : 0), 0);
    return list.slice().sort((a, b) => size(b) - size(a));
  }

  window.PantheonLoadoutAdds = { rowsOfMode, changes, fold, without, partsOf, order };
})();
