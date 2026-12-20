// Pantheon engine: synergies and conflicts in a Warframe build (Omoikane, plan 08 "synergy finder (C4, Metis)").
// The weapon builds' finder (PantheonOmoikane.interplay) measures damage; a Warframe build is measured on its own
// abilities instead: every source of the four ability stats (mods, arcanes, Archon shards, invigorations, from
// PantheonAbilities.buildStats) is taken out in turn and the kit's numbers worked out again with the written rules
// (caps included), so a source is worth what it moves in this kit, not what its card says.
// Rules (docs/planning/02-codex.md 9.1-9.6 and 16, curation plan section 6): a stat no ability follows; a drawback on
// a stat the kit leans on (or on one it never uses); Efficiency past 175%; channelled drain and Duration; numbers held
// at their cap; the Helminth slot (what it replaces, how its version differs, what it follows); augments for abilities
// in or out of the kit; a bonus for one ability that follows nothing it raises; conditional sources left out.
// Depends on PantheonAbilities (abilities.js, ability-rules.js). Pure functions.
'use strict';

(function (global) {
  const STATS = ['strength', 'duration', 'range', 'efficiency'];
  const LABEL = { strength: 'Strength', duration: 'Duration', range: 'Range', efficiency: 'Efficiency' };
  const pct = x => (Math.round(x * 1000) / 10).toLocaleString(PantheonFormat.locale()) + '%';
  const signed = x => (x >= 0 ? '+' : '') + pct(x);
  // DE's mod names and the wiki's augment lists differ in case ("Hall Of Malevolence" / "Hall of Malevolence").
  const low = x => String(x || '').toLowerCase();
  const list = names => (names.length <= 2 ? names.join(' and ') : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]);

  // The kit as played: the frame's abilities in order, the Helminth ability in its slot (1-based) when one is given.
  // helminth: { ability (name), slot } ; abilities not in the table are kept as { name, missing: true }.
  function kitOf(A, table, frameName, helminth) {
    const kit = A.forFrame(table, frameName).map((a, i) => ({ ability: a, key: i + 1, helminth: false }));
    if (helminth && helminth.ability && helminth.slot >= 1 && helminth.slot <= kit.length) {
      const all = (table && table.abilities) || {};
      let a = all[helminth.ability] ? Object.assign({ name: helminth.ability }, all[helminth.ability]) : null;
      if (!a) { const byId = A.byId(table); a = byId.get(helminth.ability) || { name: helminth.ability, missing: true }; }
      const slot = helminth.slot - 1;
      kit[slot] = { ability: a, key: helminth.slot, helminth: true, replaced: kit[slot].ability };
    }
    return kit;
  }

  // One comparable number per row (its value, its top for a min-max row, the first of a list); null when it has none.
  function num(row) {
    if (!row) return null;
    if (row.valueMax != null && Number.isFinite(row.valueMax)) return row.valueMax;
    if (row.value != null && Number.isFinite(row.value)) return row.value;
    if (Array.isArray(row.values) && row.values.length && Number.isFinite(row.values[0])) return row.values[0];
    return null;
  }
  function unc(row) {
    if (row.uncappedMax != null) return row.uncappedMax;
    if (row.uncapped != null) return row.uncapped;
    if (Array.isArray(row.uncappedValues)) return row.uncappedValues[0];
    return num(row);
  }

  // Every scaled row of the kit at these stats: [{ key, ability, row }] (rules applied; Helminth version for the slot).
  function kitRows(A, kit, rank, stats, byKey, conditions) {
    const out = [];
    for (const k of kit) {
      if (k.ability.missing) continue;
      const s = A.statsForKey({ stats, byKey: byKey || {} }, k.key);
      const r = A.withRules(k.ability, Math.min(rank, A.rankCount(k.ability) - 1), s, { helminth: k.helminth, conditions: (conditions || {})[k.ability.name] });
      r.rows.forEach((row, i) => out.push({ key: k.key, ability: k.ability.name, i, row }));
    }
    return out;
  }

  // How much the kit leans on each stat: numbers per stat and the abilities with at least one (efficiency: the cast
  // cost or drain every ability with a cost has).
  function usage(kit) {
    const u = {};
    for (const s of STATS) u[s] = { rows: 0, abilities: [] };
    for (const k of kit) {
      if (k.ability.missing) continue;
      for (const s of k.ability.stats || []) {
        if (!u[s.scalesWith]) continue;
        if (s.values == null && s.min == null && s.scalesWith !== 'efficiency') continue;
        u[s.scalesWith].rows++;
        if (!u[s.scalesWith].abilities.includes(k.ability.name)) u[s.scalesWith].abilities.push(k.ability.name);
      }
      if (k.ability.cost > 0 && !u.efficiency.abilities.includes(k.ability.name)) { u.efficiency.abilities.push(k.ability.name); u.efficiency.rows += (k.ability.stats || []).some(s => s.scalesWith === 'efficiency') ? 0 : 1; }
    }
    return u;
  }

  // opts: { table (abilities.json), frame (name), rank (0-3, default top), built (PantheonAbilities.buildStats' result),
  //   mods: [{ mod: { name } }] (every fitted mod, for augments), helminth: { ability, slot } | null,
  //   conditions: { <ability name>: { key: value } } }.
  // Returns { kit: [{ key, name, helminth, replaced }], usage, stats, sources: [{ id, name, kind, stat, value, counted,
  //   moved, abilities, change (median relative change of the numbers it moves, cost lowered counted as a gain),
  //   capped (numbers it pushes past a cap) }], findings: [{ level ('bad' | 'warn' | 'good' | 'info'), kind ('conflict'
  //   | 'synergy' | 'note'), title, why }] }.
  function kitInterplay(opts) {
    const A = global.PantheonAbilities;
    const o = opts || {};
    const built = o.built || { stats: { strength: 1, duration: 1, range: 1, efficiency: 1 }, byKey: {}, sources: [], unread: [] };
    const kit = kitOf(A, o.table, o.frame, o.helminth);
    const rank = o.rank == null ? 3 : Math.max(0, Math.round(Number(o.rank) || 0));
    const use = usage(kit);
    const stats = built.stats;
    const findings = [];
    const say = (level, kind, title, why) => findings.push({ level, kind, title, why });
    const full = kitRows(A, kit, rank, stats, built.byKey, o.conditions);

    // ---- Measured: each counted source taken out ----
    const sources = [];
    for (const s of built.sources || []) {
      const entry = Object.assign({}, s, { moved: 0, abilities: [], change: 0, capped: 0, cappedRows: [] });
      sources.push(entry);
      if (!s.counted || !s.stat) continue;
      const less = Object.assign({}, stats), lessKey = JSON.parse(JSON.stringify(built.byKey || {}));
      if (s.onlyKey) lessKey[s.onlyKey][s.stat] -= s.value; else less[s.stat] -= s.value;
      const without = kitRows(A, kit, rank, less, lessKey, o.conditions);
      const changes = [];
      full.forEach((f, j) => {
        const w = without[j];
        if (!w || f.row.scalesWith !== s.stat) return;
        const a = num(f.row), b = num(w.row);
        if (a == null || b == null) return;
        // Held at a cap at both: the source moved its uncapped figure only.
        if (a === b) { if (unc(f.row) !== unc(w.row)) { entry.capped++; entry.cappedRows.push(f.ability + ': ' + (f.row.label || f.row.field)); } return; }
        if (!(b > 0) || !(a > 0)) return;
        changes.push(s.stat === 'efficiency' ? b / a - 1 : a / b - 1);
        entry.moved++;
        if (!entry.abilities.includes(f.ability)) entry.abilities.push(f.ability);
      });
      changes.sort((x, y) => x - y);
      entry.change = changes.length ? changes[Math.floor(changes.length / 2)] : 0;
    }

    // ---- Rules ----
    for (const w of A.modifiers(stats).warnings) if (!/Efficiency above 175%/.test(w)) say('bad', 'conflict', w.split(':')[0], w);
    const counted = sources.filter(s => s.counted && s.stat);
    const byStat = st => counted.filter(s => s.stat === st && !s.onlyKey);
    // 1. A stat no ability in the kit follows: a bonus to it is a wasted slot; a drawback on it costs nothing.
    for (const st of ['strength', 'duration', 'range']) {
      if (use[st].rows) continue;
      const plus = byStat(st).filter(s => s.value > 0), minus = byStat(st).filter(s => s.value < 0);
      if (plus.length) say('bad', 'conflict', [...new Set(plus.map(s => s.name))].join(', ') + ': ' + LABEL[st] + ' that no ability here follows', 'None of this kit\'s numbers scale with ' + LABEL[st] + ', so the slot adds nothing to its abilities.');
      if (minus.length) say('good', 'synergy', [...new Set(minus.map(s => s.name))].join(', ') + ': its ' + LABEL[st] + ' drawback costs nothing here', 'None of this kit\'s numbers scale with ' + LABEL[st] + ', so the penalty never shows.');
    }
    // 2. A drawback on a stat the kit leans on: which abilities it lowers, and whether the build makes it back.
    for (const s of counted.filter(x => x.value < 0 && use[x.stat] && use[x.stat].rows && !x.onlyKey)) {
      const total = stats[s.stat];
      const hit = s.abilities.length ? list(s.abilities) : list(use[s.stat].abilities);
      if (s.stat === 'efficiency') {
        const cost = Math.min(1.75, Math.max(0.25, 2 - total));
        if (total < 1) say('warn', 'conflict', s.name + ': casts cost ' + pct(cost) + ' of their base', 'Its ' + pct(s.value) + ' Efficiency leaves the build at ' + pct(total) + '; every cast of ' + hit + ' costs more. Efficiency mods make it back.');
        else say('info', 'note', s.name + ': Efficiency drawback made back', 'The build is at ' + pct(total) + ' Efficiency with its ' + pct(s.value) + '.');
      } else if (total < 1) say('warn', 'conflict', s.name + ' lowers ' + LABEL[s.stat] + ' to ' + pct(total), 'It takes ' + pct(-s.value) + ' ' + LABEL[s.stat] + ', and ' + hit + ' follow' + PantheonFormat.word(s.abilities.length, 's', '') + ' it; nothing in the build makes it back.');
      else say('info', 'note', s.name + ': ' + LABEL[s.stat] + ' drawback made back', 'It takes ' + pct(-s.value) + ', and the build is still at ' + pct(total) + ' ' + LABEL[s.stat] + ' for ' + hit + '.');
    }
    // 3. Efficiency past 175%: no cheaper casts; it still lowers channelled drain.
    const channelled = kit.filter(k => k.ability.channelled).map(k => k.ability.name);
    if (stats.efficiency > 1.75) {
      const extra = stats.efficiency - 1.75;
      if (channelled.length) say('good', 'synergy', 'Efficiency past 175% with ' + list(channelled), 'Casts cost no less past 175%, but the drain of a channelled ability keeps falling (to its 25% floor), so the extra ' + pct(extra) + ' still counts.');
      else say('warn', 'conflict', pct(extra) + ' Efficiency past 175% is wasted', 'Cast cost stops at 25% of the base at 175% Efficiency, and no ability here is channelled. ' + (byStat('efficiency').length ? 'An Efficiency slot could go to something else.' : ''));
    }
    // 4. Channelled drain follows Duration as well as Efficiency.
    if (channelled.length && stats.duration < 1) say('warn', 'conflict', 'Duration ' + pct(stats.duration) + ' with ' + list(channelled), 'Channelled drain is divided by Duration, so ' + list(channelled) + ' drain' + PantheonFormat.word(channelled.length, 's', '') + ' faster below 100%.');
    else if (channelled.length && stats.duration > 1.3) say('good', 'synergy', 'Duration ' + pct(stats.duration) + ' with ' + list(channelled), 'Channelled drain is divided by Duration, so it also lowers the drain of ' + list(channelled) + '.');
    // 5. Numbers held at their cap: the stat past it does nothing more there.
    const capped = full.filter(f => f.row.capped != null && f.row.scalesWith && unc(f.row) !== num(f.row));
    for (const st of STATS) {
      const rows = capped.filter(f => f.row.scalesWith === st);
      if (!rows.length) continue;
      const moving = full.filter(f => f.row.scalesWith === st && f.row.capped == null && num(f.row) != null).length;
      const names = [...new Set(rows.map(f => f.ability + ' (' + (f.row.label || f.row.field) + ')'))];
      // The stat at which the first of these rows reaches its cap: cap / (its number at 100%).
      // (factor: the stat that row was worked out with, a 4th-ability-only bonus included.)
      const reach = rows.map(f => { const per = unc(f.row) / (f.row.factor || stats[st]); return per > 0 ? num(f.row) / per : null; }).filter(x => x != null && isFinite(x));
      const at = reach.length ? ' (reached at about ' + pct(Math.min(...reach)) + ' ' + LABEL[st] + ')' : '';
      if (moving) say('info', 'note', list(names) + ' held at the cap' + at, 'Your ' + pct(stats[st]) + ' ' + LABEL[st] + ' goes past it there; ' + moving + ' other number' + PantheonFormat.s(moving) + ' in the kit still grow with it.');
      else say('warn', 'conflict', LABEL[st] + ' past every cap it reaches' + at, list(names) + PantheonFormat.word(names.length, ' is', ' are') + ' held at the cap with your ' + pct(stats[st]) + ', and nothing else here follows ' + LABEL[st] + '.');
    }
    // 6. Sources that move nothing (all their numbers capped) or nearly everything.
    for (const s of counted) if (s.value > 0 && !s.moved && s.capped && !s.onlyKey) say('warn', 'conflict', s.name + ' moves no number past the caps', 'Every ' + LABEL[s.stat] + ' number it touches is already held at its cap: ' + s.cappedRows.slice(0, 4).join('; ') + '.');
    // 7. A bonus for one ability only (Precision Intensify) that follows nothing it raises.
    for (const s of counted.filter(x => x.onlyKey)) {
      const k = kit.find(x => x.key === s.onlyKey);
      if (!k || k.ability.missing) continue;
      if (!s.moved && !s.capped) say('bad', 'conflict', s.name + ': ' + k.ability.name + ' does not follow ' + LABEL[s.stat], 'It raises ' + LABEL[s.stat] + ' for ability ' + s.onlyKey + ' alone, and ' + k.ability.name + '\'s numbers do not scale with it.');
      else say('good', 'synergy', s.name + ' with ' + k.ability.name, 'It raises ' + LABEL[s.stat] + ' for ' + k.ability.name + ' alone (' + s.moved + ' of its numbers, about ' + signed(s.change) + ').');
    }
    // 8. Shards and invigorations on a stat the kit hardly uses.
    for (const s of counted.filter(x => (x.kind === 'shard' || x.kind === 'invigoration') && x.value > 0 && x.stat !== 'efficiency')) {
      if (use[s.stat].rows && s.moved) continue;
      if (!use[s.stat].rows) continue;  // said in rule 1
      say('warn', 'conflict', s.name + ': ' + LABEL[s.stat] + ' moves nothing here', 'Its numbers are all at their caps, or none of them follows ' + LABEL[s.stat] + ' at this rank.');
    }
    // 9. The Helminth slot.
    const h = kit.find(k => k.helminth);
    if (h) {
      const a = h.ability, was = h.replaced;
      if (a.missing) say('info', 'note', 'Helminth: ' + a.name + ' is not in the ability table', 'Its numbers are left out of this check.');
      else {
        const follows = STATS.filter(st => (a.stats || []).some(r => r.scalesWith === st && st !== 'efficiency'));
        const up = follows.filter(st => stats[st] > 1.05), down = follows.filter(st => stats[st] < 0.95);
        if (up.length) say('good', 'synergy', 'Helminth ' + a.name + ' follows your ' + list(up.map(st => LABEL[st] + ' (' + pct(stats[st]) + ')')), 'The subsumed ability scales with the stats this build raises.');
        if (down.length) say('warn', 'conflict', 'Helminth ' + a.name + ' follows ' + list(down.map(st => LABEL[st] + ' (' + pct(stats[st]) + ')')), 'This build lowers what the subsumed ability scales with.');
        if (follows.length && !up.length && !down.length) say('info', 'note', 'Helminth ' + a.name + ' follows ' + list(follows.map(st => LABEL[st])), 'The build leaves those at about 100%.');
        const rule = A.RULES[a.name];
        if ((a.helminth && (a.helminth.numbers || []).length) || (rule && rule.helminthNotes)) {
          say('info', 'note', 'Helminth ' + a.name + ' is weaker than its own frame\'s', (rule && rule.helminthNotes ? rule.helminthNotes.join(' ') + ' ' : '') + 'The numbers here use the Helminth version.');
        }
      }
      if (was && !was.missing) {
        const lost = A.tags ? A.tags(was).map(t => t.tag || t).filter(Boolean) : [];
        const augs = (o.mods || []).filter(m => m && m.mod && (was.augments || []).some(x => low(x) === low(m.mod.name))).map(m => m.mod.name);
        if (augs.length) say('bad', 'conflict', list(augs) + ' augments ' + was.name + ', which Helminth replaced', 'The augment does nothing while ' + a.name + ' takes that slot.');
        say('info', 'note', 'Helminth replaces ' + was.name + ' (ability ' + h.key + ')', (lost.length ? 'It was this kit\'s ' + list([...new Set(lost)]) + ' ability. ' : '') + 'Whatever else in the kit worked with it (combos, buffs, its passive part) is gone while ' + (a.name || 'the Helminth ability') + ' sits there (codex 16).');
      }
    }
    // 10. Augments: for an ability in the kit, or for one it does not have.
    const inKit = new Map(kit.filter(k => !k.ability.missing).map(k => [k.ability.name, k]));
    const augmentOf = new Map();
    for (const [n, a] of Object.entries((o.table && o.table.abilities) || {})) for (const m of a.augments || []) if (!augmentOf.has(low(m))) augmentOf.set(low(m), n);
    const replacedName = h && h.replaced ? h.replaced.name : null;
    for (const m of o.mods || []) {
      const name = m && m.mod && m.mod.name, of = name && augmentOf.get(low(name));
      if (!of || of === replacedName) continue;
      const k = inKit.get(of);
      if (k) {
        const f = STATS.filter(st => (k.ability.stats || []).some(r => r.scalesWith === st && st !== 'efficiency'));
        say('good', 'synergy', name + ' augments ' + of + (k.helminth ? ' (the Helminth ability)' : ''), f.length ? of + ' follows ' + list(f.map(st => LABEL[st] + ' (' + pct(stats[st]) + ' here)')) + '.' : 'It changes how ' + of + ' works.');
      } else say('bad', 'conflict', name + ' augments ' + of + ', which this kit does not have', 'It does nothing on ' + o.frame + (h ? ' with ' + h.ability.name + ' in the Helminth slot' : '') + '.');
    }
    // 11. Conditional sources not counted.
    const off = (built.sources || []).filter(s => s.conditional && !s.counted);
    if (off.length) say('info', 'note', [...new Set(off.map(s => s.name))].join(', ') + ': not counted', 'Only while its condition holds; tick "count it" to see the build with it.');
    for (const u of built.unread || []) say('info', 'note', u.name + ': not a plain bonus', u.text.replace(/\s+/g, ' '));

    const order = { bad: 0, warn: 1, good: 2, info: 3 };
    findings.sort((x, y) => order[x.level] - order[y.level]);
    return {
      kit: kit.map(k => ({ key: k.key, name: k.ability.name, helminth: k.helminth, replaced: k.replaced ? k.replaced.name : null, missing: !!k.ability.missing })),
      usage: use, stats, sources, findings
    };
  }

  const api = { kitInterplay, kitOf, usage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonKitSynergy = api;
})(typeof window !== 'undefined' ? window : globalThis);
