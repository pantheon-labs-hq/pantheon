// Pantheon engine: Warframe abilities (M4). Pure functions, no file or network access.
// Input: the ability table app/data/wiki/abilities.json (tools/data/update_wiki_tables.py --abilities), whose
// abilities carry stats[{field, scalesWith, values (1 or 4 ranks) or min/max, unit, label, damageTypes, op}] read
// from each ability's wiki page, and whose frames list their abilities in order with the passive.
// Scaling (docs/planning/02-codex.md section 9): Strength, Duration and Range multiply the numbers filed under them
// (additive from 100%, no documented cap); Efficiency sets the cost: base x max(2 - Efficiency, 0.25), and never
// more than 1.75x (the 25-175% the game shows). Numbers under misc do not scale unless the page tags them.
'use strict';

(function (global) {
  const STATS = ['strength', 'duration', 'range', 'efficiency'];

  // The value of one stat row at a rank (0-3): a four-rank list gives that rank's number, one number is the same at
  // every rank, any other list is not per rank (all its numbers are kept, see valuesAt). A row marked perRank (a
  // Railjack battle avionic's rank table, ranks 0..N) gives that rank's number at any length; a rank past the end gives
  // the last one.
  function perRank(row) { return !!(row && Array.isArray(row.values) && (row.perRank || row.values.length === 4)); }
  function valueAt(row, rank) {
    const v = row && row.values;
    if (!Array.isArray(v) || !v.length) return row && row.min != null ? row.min : null;
    const r = Math.max(0, Math.min(v.length - 1, Math.round(Number(rank) || 0)));
    return perRank(row) ? v[r] : v[0];
  }
  function valuesAt(row, rank) {
    const v = row && row.values;
    if (!Array.isArray(v) || !v.length) return [];
    return perRank(row) ? [valueAt(row, rank)] : v.slice();
  }
  // How many ranks an ability has: 4 for Warframe abilities and Focus ways (0-3), a Railjack avionic's own count.
  function rankCount(ability) { return ability && Number(ability.ranks) > 0 ? Number(ability.ranks) : 4; }

  // The player's ability stats as multipliers (1 = 100%) and what they do to the numbers; warnings for values the
  // game handles in ways the plain numbers can't show.
  function modifiers(stats) {
    const s = stats || {};
    const pick = k => (s[k] == null || !Number.isFinite(Number(s[k])) ? 1 : Number(s[k]));
    const m = { strength: pick('strength'), duration: pick('duration'), range: pick('range'), efficiency: pick('efficiency') };
    m.cost = Math.min(1.75, Math.max(0.25, 2 - m.efficiency));
    m.warnings = [];
    if (m.strength <= 0) m.warnings.push('Strength at or below 0%: abilities do nothing or work backwards; the numbers below are not meaningful.');
    if (m.duration <= 0) m.warnings.push('Duration at or below 0%: the game\'s floor is not documented.');
    if (m.range <= 0) m.warnings.push('Range at or below 0%.');
    if (m.efficiency > 1.75) m.warnings.push('Efficiency above 175% lowers no cast cost (it can still help channelled drain).');
    return m;
  }

  function scaleBy(m, stat) {
    if (stat === 'efficiency') return m.cost;
    return STATS.includes(stat) ? m[stat] : 1;
  }

  // Every number of an ability at a rank with the player's stats: rows { field, label, unit, base, value, baseMax,
  // valueMax, values (lists that are not per rank), scalesWith, factor, damageTypes, op, note, text }.
  function scaled(ability, rank, stats) {
    const m = modifiers(stats);
    const rows = [];
    for (const s of (ability && ability.stats) || []) {
      const f = scaleBy(m, s.scalesWith);
      const row = { field: s.field, label: s.label || '', unit: s.unit || '', scalesWith: s.scalesWith || null, factor: f, text: s.text || '' };
      if (s.damageTypes) row.damageTypes = s.damageTypes.slice();
      if (s.op) row.op = s.op;
      if (s.note) row.note = s.note;
      if (s.qualifier) row.qualifier = s.qualifier;
      if (s.from) row.from = s.from;
      if (s.tab) row.tab = s.tab;   // a version's number from the page's tabs (Elemental Ward's element, Final Verse's story)
      // A count per rank beside the number ("40%×2": two holograms at 40% each).
      if (Array.isArray(s.times) && s.times.length) row.times = s.times.length === 4 ? s.times[Math.max(0, Math.min(3, Math.round(Number(rank) || 0)))] : s.times[0];
      if (s.min != null) { row.base = s.min; row.baseMax = s.max; row.value = s.min * f; row.valueMax = s.max * f; }
      else if (Array.isArray(s.values) && s.values.length) {
        const list = valuesAt(s, rank);
        row.base = list[0]; row.value = list[0] * f;
        if (list.length > 1) { row.values = list.map(x => x * f); row.baseValues = list; }
        if (Array.isArray(s.maxValues) && s.maxValues.length === s.values.length) {
          row.baseMax = s.values.length === 4 ? s.maxValues[Math.max(0, Math.min(3, Math.round(Number(rank) || 0)))] : s.maxValues[0];
          row.valueMax = row.baseMax * f;
        }
      } else { row.base = null; row.value = null; if (s.infinite) row.infinite = true; if (s.effect) row.effect = true; }
      rows.push(row);
    }
    if (ability && ability.channelled) rows.forEach(r => { if (r.field === 'energy') r.note = 'channelled: the drain is x max((200% - Efficiency) / Duration, 25%)'; });
    return { rows, modifiers: m };
  }

  // A frame's abilities in order (by its entry, else by the abilities that name it, sorted by key). Unknown names
  // are returned as { name, missing: true }.
  function forFrame(table, frameName) {
    const t = table || {}, A = t.abilities || {}, F = t.frames || {};
    const f = F[frameName];
    if (f && Array.isArray(f.abilities)) return f.abilities.map(n => (A[n] ? Object.assign({ name: n }, A[n]) : { name: n, missing: true }));
    return Object.entries(A).filter(([, a]) => a.frame === frameName).sort((x, y) => (x[1].key || 9) - (y[1].key || 9) || x[0].localeCompare(y[0]))
      .map(([n, a]) => Object.assign({ name: n }, a));
  }

  // The frame entry for a catalogue row: by DE's internal name first, then by name.
  function frameOf(table, row) {
    const F = (table && table.frames) || {};
    if (!row) return null;
    for (const [name, f] of Object.entries(F)) if (row.id && f.id === row.id) return Object.assign({ name }, f);
    if (row.name && F[row.name]) return Object.assign({ name: row.name }, F[row.name]);
    return null;
  }

  // Abilities by DE internal name (ExportWarframes / ExportAbilities ids).
  function byId(table) {
    const map = new Map();
    for (const [name, a] of Object.entries((table && table.abilities) || {})) if (a.id) map.set(a.id, Object.assign({ name }, a));
    return map;
  }

  // What Helminth can give: the Helminth's own abilities and every ability a frame gives up when subsumed.
  function helminth(table) {
    const out = [];
    for (const [name, a] of Object.entries((table && table.abilities) || {})) if (a.frame === 'Helminth' || a.subsumable) out.push(Object.assign({ name }, a));
    // A Warframe gives the Helminth one ability, but the wiki's data marks all four of a few newer ones subsumable
    // (Nokko, Oraxia, Uriel, read 2026-12); the one with a Helminth section on its page is the one the game gives
    // (the wiki's Helminth page agrees, and the game counts 80, s57). So where a frame has several, keep those.
    const per = new Map();
    for (const a of out) if (a.frame !== 'Helminth') per.set(a.frame, (per.get(a.frame) || []).concat(a));
    const drop = new Set();
    for (const list of per.values()) if (list.length > 1 && list.some(a => a.helminth)) for (const a of list) if (!a.helminth) drop.add(a);
    return out.filter(a => !drop.has(a)).sort((x, y) => x.name.localeCompare(y.name));
  }

  // What a Warframe carries besides itself, each with a mod config of its own in the game (Hephaestus's Warframe tab):
  // its exalted weapons (the abilities' `exalted` lists, the Prime or Umbra variant for such a frame; and the exalted
  // items of DE's export named after the frame, which no ability lists: Garuda's Talons) and its other bodies (the
  // table's frames that are `partOf` it: Sevagoth's Shadow, and Orion beside Sirius). frame: { name, id }; exported:
  // DE's ExportWeapons list, with ExportSentinels for a Hound (optional); frame.exalted: DE's own list for the frame
  // (optional). Returns [{ kind: 'weapon' | 'companion' | 'body', name, id, slot ('Primary' | 'Secondary' | 'Melee',
  // weapons only), from (the ability that gives it, or null); a companion also robot, health, shield, armor; a
  // companion's weapon also `of` (its companion's name) }], weapons first.
  // A companion's own weapon that DE's export leaves out, by the companion's game id: its name and the mods it takes.
  // Source: https://wiki.warframe.com/index.php?title=Module:Weapons/data/companion&action=raw (Stena-Zix: InternalName
  // /Lotus/Powersuits/Brysko/Hound/BryskoHoundWeapon, Users Laika), read 2026-12-19 [V]; it takes melee mods (a config
  // seen in the game, read only). `record`: its numbers in the shape of DE's ExportWeapons (damagePerShot in DE's order:
  // Impact, Puncture, Slash first), from the wiki's Normal Attack (Impact 75, Puncture 75, Slash 225, crit 30% x3,
  // status 25%, 1 attack a second).
  const COMPANION_WEAPONS = { '/Lotus/Powersuits/Brysko/Hound/BryskoHoundSuit': { name: 'Stena-Zix', id: '/Lotus/Powersuits/Brysko/Hound/BryskoHoundWeapon', slot: 'Melee',
    record: { name: 'Stena-Zix', uniqueName: '/Lotus/Powersuits/Brysko/Hound/BryskoHoundWeapon', productCategory: 'Melee', damagePerShot: [75, 75, 225].concat(new Array(20).fill(0)), totalDamage: 375,
      criticalChance: 0.3, criticalMultiplier: 3, procChance: 0.25, fireRate: 1, masteryReq: 0 } } };
  function associated(table, frame, exported) {
    const t = table || {}, name = (frame && frame.name) || '', out = [], seen = new Set([frame && frame.id]);
    const entry = (t.frames || {})[name] || {};
    const add = x => { if (x.id && !seen.has(x.id)) { seen.add(x.id); out.push(x); } };
    for (const a of entry.abilities || []) {
      const an = typeof a === 'string' ? a : a && a.name, ability = (t.abilities || {})[an];
      for (const w of exaltedFor(t, ability, name)) add({ kind: 'weapon', name: w.name, id: w.id, slot: /^(Primary|Secondary|Melee)$/.test(w.slot || '') ? w.slot : 'Melee', from: an });
    }
    const prime = /\bPrime$/.test(name), base = PantheonCodex.frameBaseOf(name);
    for (const w of exported || []) {
      if (!w || w.productCategory !== 'SpecialItems' || !w.name || !/^\/Lotus\/Powersuits\//.test(w.uniqueName || '')) continue;
      if (prime ? w.name.startsWith(name + ' ') : (w.name.startsWith(base + ' ') && !/\bPrime\b/.test(w.name))) add({ kind: 'weapon', name: w.name, id: w.uniqueName, slot: 'Melee', from: null });
    }
    // (2026-12-19) DE keeps a Warframe's exalted items in its own folder (/Lotus/Powersuits/Brysko/BryskoRevolver beside
    // /Lotus/Powersuits/Brysko/Brysko). One the wiki does not list yet (a new frame's page still a placeholder: Brysko's
    // Corecracker) is taken from there, the frame's own variant only (Prime, Umbra or neither). A gun is a Secondary when
    // DE's text or its own name calls it a revolver or pistol (BryskoRevolver), else a Primary; one with no trigger is a melee weapon.
    const folderOf = u => String(u || '').split('/').slice(0, -1).join('/');
    const home = /^\/Lotus\/Powersuits\//.test((frame && frame.id) || '') ? folderOf(frame.id) : '';
    const variant = (/\b(Prime|Umbra)$/.exec(name) || [])[1] || '';
    const named = new Set(out.map(x => x.name));
    for (const w of home ? exported || [] : []) {
      if (!w || w.productCategory !== 'SpecialItems' || !w.name || folderOf(w.uniqueName) !== home || named.has(w.name)) continue;
      if ((/\bPrime\b/.test(w.name) ? 'Prime' : /\bUmbra\b/.test(w.name) ? 'Umbra' : '') !== variant) continue;
      const slot = !w.trigger ? 'Melee' : /(revolver|pistol|sidearm)/i.test((w.description || '') + ' ' + w.uniqueName) ? 'Secondary' : 'Primary';
      add({ kind: 'weapon', name: w.name, id: w.uniqueName, slot, from: null });
      named.add(w.name);
    }
    // (2026-12-19) A Hound that is part of a Warframe (Brysko's Laika): DE lists it in the frame's own `exalted` list
    // (ExportWarframes) and files it with the companions (ExportSentinels), in a Hound folder. It is a companion with a
    // config of its own (companion, robotic and Hound mods, as a Hound takes), and so is its weapon, which DE's export
    // leaves out (COMPANION_WEAPONS). (2026-12-19, later) Khora's Venari (Venari Prime for Khora Prime) the same way: DE
    // files her in a Kavat folder; she is a beast (companion, beast and Kavat mods: PantheonCompanion.compats) and
    // carries `venari: true`. Her claws are her weapon (PantheonCompanion.venariClaws: the wiki's row), under the id the
    // account files them by (VenariPetWeapon), with a posture slot (`posture: true`: a Claws stance of polarity
    // AP_PRECEPT, as any beast's claws take).
    const CP = global.PantheonCompanion || null;
    for (const id of (frame && frame.exalted) || []) {
      const c = (exported || []).find(z => z && z.uniqueName === id);
      const venari = !!(c && CP && CP.isVenari(c));
      if (!c || !c.name || !(/\/Hound\//.test(id) || venari) || named.has(c.name)) continue;
      add(Object.assign({ kind: 'companion', name: c.name, id }, venari ? { venari: true } : { robot: 'hound' }, { health: Number(c.health) || 0, shield: Number(c.shield) || 0, armor: Number(c.armor) || 0, from: null }));
      named.add(c.name);
      let cw = COMPANION_WEAPONS[id] || null;
      if (!cw && venari) {
        const rec = CP.venariClaws(c, EX_TYPES);
        if (rec) cw = { name: rec.name, id: rec.petWeapon, slot: 'Melee', record: Object.assign({}, rec, { uniqueName: rec.petWeapon }), posture: true };
      }
      if (cw && !named.has(cw.name)) { add(Object.assign({ kind: 'weapon', name: cw.name, id: cw.id, slot: cw.slot, of: c.name, record: cw.record, from: null }, cw.posture ? { posture: true } : {})); named.add(cw.name); }
    }
    for (const [n, f] of Object.entries(t.frames || {})) if (f && f.partOf === name) add({ kind: 'body', name: n, id: f.id, from: null });
    return out;
  }

  // Which stats an ability's numbers follow, counted ("Range: 2 numbers"), and whether its page flags rules the
  // numbers alone can't tell (caps, stacking, combos, Helminth differences, formulas).
  function summary(ability) {
    const follows = { strength: 0, duration: 0, range: 0, efficiency: 0 }, flags = {};
    for (const s of (ability && ability.stats) || []) if (s.scalesWith && follows[s.scalesWith] != null) follows[s.scalesWith]++;
    for (const f of (ability && ability.flags) || []) flags[f.kind] = (flags[f.kind] || 0) + 1;
    return { follows, flags };
  }

  // M4 step 3: rules written by hand from the lines each wiki page flags (caps, combos, stacking, formulas, the
  // Helminth version's own numbers). app/js/engine/ability-rules.js fills RULES by ability name:
  // { caps: [{ row: /label/, max: n | [lowEnd, highEnd], helminthMax, floor }], conditions: [{ key, label, unit, min, max,
  //   step, default }], rows(ctx) -> extra rows { label, value, unit, damageTypes, formula }, adjust(ctx, rows),
  //   notes: [], helminthNotes: [], reviewed: true (flags read, nothing to apply) }.
  const RULES = {};
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // Hold one scaled row under a cap: value (and valueMax / values) above it are lowered, the uncapped figure kept.
  function capRow(row, max) {
    const lo = Array.isArray(max) ? max[0] : max, hi = Array.isArray(max) ? max[1] : max;
    if (row.value != null && row.value > lo) { row.uncapped = row.value; row.value = lo; row.capped = lo; }
    if (row.valueMax != null && row.valueMax > hi) { row.uncappedMax = row.valueMax; row.valueMax = hi; row.capped = row.capped != null ? row.capped : hi; row.cappedMax = hi; }
    if (Array.isArray(row.values) && row.values.some(v => v > lo)) { row.uncappedValues = row.values.slice(); row.values = row.values.map(v => Math.min(v, lo)); row.capped = lo; }
  }

  // An ability's numbers with its rules applied. opts: { conditions: { key: value }, helminth: true for the version
  // Helminth gives another frame }. Returns scaled()'s rows (capped where a rule says so), extra rows the rules work
  // out, notes, the conditions used (with the value taken), and rule: whether the ability has a written rule.
  function withRules(ability, rank, stats, opts) {
    const o = opts || {};
    const base = scaled(ability, rank, stats);
    const rule = ability && ability.name ? RULES[ability.name] : null;
    const out = { rows: base.rows, modifiers: base.modifiers, extra: [], notes: [], conditions: [], rule: !!rule, helminth: !!o.helminth };
    if (!rule) return out;
    const cond = {};
    for (const c of rule.conditions || []) {
      const given = o.conditions ? o.conditions[c.key] : undefined;
      const v = given == null || given === '' || !Number.isFinite(Number(given)) ? c.default : clamp(Number(given), c.min, c.max);
      cond[c.key] = v;
      out.conditions.push(Object.assign({}, c, { value: v }));
    }
    const r = Math.max(0, Math.min(rankCount(ability) - 1, Math.round(Number(rank) || 0)));
    const m = base.modifiers;
    const find = re => ((ability.stats || []).find(s => re.test(s.label || '')) || null);
    const ctx = {
      rank: r, m, S: m.strength, D: m.duration, R: m.range, cond, helminth: !!o.helminth, ability,
      stat: find,
      base: re => valueAt(find(re), r),                                // the unscaled number at this rank
      baseMax: re => { const s = find(re); return s && Array.isArray(s.maxValues) ? (s.maxValues.length === 4 ? s.maxValues[r] : s.maxValues[0]) : (s && s.max != null ? s.max : null); },
      row: re => base.rows.find(x => re.test(x.label || '')) || null
    };
    for (const c of rule.caps || []) {
      const max = o.helminth && c.helminthMax != null ? c.helminthMax : c.max;
      for (const row of base.rows) {
        if (!c.row.test(row.label || '')) continue;
        if (max != null) capRow(row, max);
        // A floor for numbers that go negative (a delay reduction capped at -80%).
        if (c.floor != null && row.value != null && row.value < c.floor) { row.uncapped = row.value; row.value = c.floor; row.capped = c.floor; }
        if (row.capped != null) row.capNote = c.note || '';
      }
    }
    if (rule.adjust) out.rows = rule.adjust(ctx, base.rows) || base.rows;
    if (rule.rows) for (const x of rule.rows(ctx) || []) if (x) out.extra.push(x);
    out.notes = (rule.notes || []).slice();
    if (o.helminth && rule.helminthNotes) out.notes.push(...rule.helminthNotes);
    return out;
  }

  // How far the written rules reach: abilities whose page flags rules, and which of them have one.
  function ruleCoverage(table) {
    const flagged = [], ruled = [];
    for (const [name, a] of Object.entries((table && table.abilities) || {})) {
      if (!a.flags || !a.flags.length) continue;
      flagged.push(name);
      if (RULES[name]) ruled.push(name);
    }
    return { flagged: flagged.length, ruled: ruled.length, missing: flagged.filter(n => !RULES[n]) };
  }

  // The exalted weapons an ability gives (abilities.json `exalted`, entries in `weapons`). frameName picks a variant the
  // frame carries: "Excalibur Prime" gets "Exalted Prime Blade", "Excalibur Umbra" "Exalted Umbra Blade", when the table
  // has one (the weapon's name with that word added anywhere); otherwise the plain weapon.
  function exaltedFor(table, ability, frameName) {
    const weapons = (table && table.weapons) || {};
    const word = (/\b(Prime|Umbra)$/.exec(frameName || '') || [])[1];
    const out = [];
    for (const name of (ability && ability.exalted) || []) {
      let pick = name;
      if (word) {
        const v = Object.keys(weapons).find(k => k !== name && k.split(' ').includes(word) && k.split(' ').filter(w => w !== word).join(' ') === name);
        if (v) pick = v;
      }
      if (weapons[pick]) out.push(Object.assign({ name: pick }, weapons[pick]));
    }
    return out;
  }
  // ---- Tags (session s32; plan 10 §3.2 scores a frame build by its tags, M8) ----
  // An ability's tags from what the wiki says it does, each with its evidence: the wiki's own type lists (wikiTypes:
  // Abilities/Damage, /Buff & Debuff, /Mobility, /Perception), its page's categories (Slow, Invulnerability, Armor
  // Reduction, ... Damage) and the labels of its number rows ("stun duration", "damage reduction", a row with damage
  // types). The words are the wiki's frame playstyles (Damage, Crowd Control, Survival, Support, Stealth) plus Debuff,
  // Mobility and Perception. "Buff & Debuff" alone becomes Debuff when its rows speak of enemies, else Support.
  const TAGS = ['Damage', 'Crowd Control', 'Survival', 'Support', 'Debuff', 'Stealth', 'Mobility', 'Perception'];
  const TAG_CATEGORIES = {
    'Crowd Control': ['Slow', 'Grouping'],
    Survival: ['Invulnerability', 'Damage Reduction', 'Healing', 'Shield Restoration', 'Death Gating'],
    Support: ['Buffing Fields', 'Energy Restoration', 'Extra-hit Buffs'],
    Debuff: ['Armor Reduction', 'Damage Vulnerability', 'Shield Reduction'],
    Stealth: ['Stealth Abilities'],
    Damage: ['Percentage Based Damage', 'Exalted Weapon', 'Ability Weapons', 'Enemy Level Based Damage']
  };
  const TAG_WORDS = [
    ['Crowd Control', /\b(stun|slow|knockdown|knockback|ragdoll|lifted|stagger|disarm|blind|sleep|freez|frozen|charm|mind control|pull|suspend|confus|immobili|entangle|petrif|tether|grouping)/i],
    ['Survival', /damage reduction|invulnerab|overguard|\bheal(s|ing|ed)?\b|health (restor|per second|regen)|armor (bonus|increase)|shield (restor|regen)|damage resistance/i],
    ['Support', /\ball(y|ies)\b|squad|energy (restor|regen)|teammate/i],
    ['Debuff', /armor (reduction|strip|removed)|\bvulnerab|shield reduction|damage taken/i],
    ['Stealth', /invisib/i]
  ];
  function tags(ability) {
    const a = ability || {}, ev = {};
    const add = (tag, why) => { (ev[tag] = ev[tag] || []).includes(why) || ev[tag].push(why); };
    for (const t of a.wikiTypes || []) {
      if (t === 'Damage' || t === 'Mobility' || t === 'Perception') add(t, 'wiki list: ' + t);
    }
    for (const c of a.categories || []) {
      for (const [tag, list] of Object.entries(TAG_CATEGORIES)) if (list.includes(c)) add(tag, 'category: ' + c);
      if (/ Damage$/.test(c) && !/^(Enemy Level Based|Percentage Based)/.test(c)) add('Damage', 'category: ' + c);
    }
    const rows = a.stats || [];
    for (const r of rows) {
      const label = r.label || '';
      if (r.damageTypes && r.damageTypes.length && r.scalesWith === 'strength' && !/vulnerab|bonus|reduction/i.test(label)) add('Damage', 'row: ' + (label || r.text));
      // A bleedout slow (Renewal) slows the player's own bleedout, not enemies.
      for (const [tag, re] of TAG_WORDS) if (label && re.test(label) && !(tag === 'Crowd Control' && /bleedout/i.test(label))) add(tag, 'row: ' + label);
    }
    if ((a.wikiTypes || []).includes('Buff & Debuff') && !ev.Support && !ev.Debuff && !ev.Survival) {
      const enemy = rows.some(r => /enem/i.test(r.label || '')) || /enem/i.test(a.description || '');
      add(enemy ? 'Debuff' : 'Support', 'wiki list: Buff & Debuff' + (enemy ? ' (on enemies)' : ''));
    }
    return TAGS.filter(t => ev[t]).map(t => ({ tag: t, why: ev[t] }));
  }
  // A frame's tags: the wiki's playstyle words for it and, per tag, which of its abilities carry it.
  function frameTags(table, frameName) {
    const f = table && table.frames && table.frames[frameName];
    const byTag = {};
    for (const a of forFrame(table, frameName)) for (const t of tags(a)) (byTag[t.tag] = byTag[t.tag] || []).push(a.shownAs || a.name);
    return { playstyle: (f && f.playstyle) || [], themes: (f && f.themes) || [], abilities: TAGS.filter(t => byTag[t]).map(t => ({ tag: t, abilities: byTag[t] })) };
  }
  // Frames that carry a tag (by playstyle or by at least `min` abilities), most abilities first.
  function framesWithTag(table, tag, min) {
    const out = [];
    for (const [name, f] of Object.entries((table && table.frames) || {})) {
      if (f.type && !/Warframe/i.test(f.type)) continue;
      const ft = frameTags(table, name), hit = ft.abilities.find(x => x.tag === tag);
      const n = hit ? hit.abilities.length : 0;
      if (ft.playstyle.includes(tag) || n >= (min || 1)) out.push({ frame: name, playstyle: ft.playstyle.includes(tag), abilities: hit ? hit.abilities : [] });
    }
    return out.sort((x, y) => y.abilities.length - x.abilities.length || (y.playstyle - x.playstyle) || x.frame.localeCompare(y.frame));
  }

  // ---- Ability stats from a build (session s32) ----
  // Sources other than mods and arcanes (the wiki's numbers; mods and arcanes come from DE's own text):
  //   Archon shards (wiki "Archon Shard"): Crimson +10% Ability Strength or +10% Ability Duration, Tauforged 1.5x (+15%);
  //     no other colour gives one of the four stats; bonuses add up.
  //   Helminth invigorations (wiki "Helminth", Invigoration): +200% Strength, +100% Duration, +100% Range, +75% Efficiency.
  // Every source adds to the 100% base (the game sums them); Efficiency's 175% cap on cost is in modifiers().
  const SHARD_STATS = { 'Ability Strength': ['strength', 0.10], 'Ability Duration': ['duration', 0.10] };
  const INVIGORATIONS = { strength: 2.0, duration: 1.0, range: 1.0, efficiency: 0.75 };
  const STAT_WORD = { Strength: 'strength', Duration: 'duration', Range: 'range', Efficiency: 'efficiency' };
  // One upgrade's text (a mod's or arcane's levelStats line(s) at its rank) -> [{ stat, value (fraction), conditional,
  // onlyKey, text }]. "+30% Ability Strength" is plain; text with a trigger ("On Kill:", "While", "for 6s", "next",
  // "stacks") is conditional and given at its full value ("+0.24% ... Stacks up to 250x" -> 60%, "6% ... up to 72%" ->
  // 72%). What squadmates get is left out (Power Donation: you lose 30%); "casts have 175% Efficiency" (a set value) and
  // anything else not understood is returned with stat null so it can be listed.
  // (s57) A mod's or arcane's casting speed lines ("+50% Casting Speed": Natural Talent; "+15% Casting Speed": Speed
  // Drift; "On Low Health: ... +30% Casting Speed for 8s": Final Act), each { value, conditional, text }. An augment's
  // "Crush gains +50% casting speed" is for one ability and is left out. A line with a trigger is conditional.
  function castLines(lines) {
    const out = [];
    for (const raw of Array.isArray(lines) ? lines : [lines]) {
      const sentence = String(raw || '').replace(/<[^>]+>/g, '').replace(/\r/g, '').split(/\bSquadmates\b/)[0];
      if (/Augment:/.test(sentence)) continue;
      const m = /([+-]?\d+(?:\.\d+)?)%\s+Cast(?:ing)? Speed/i.exec(sentence);
      if (!m) continue;
      const conditional = /^\s*On |While|\bfor \d+(\.\d+)?\s*s\b|\bnext\b|[Ss]tack|up to|every/.test(sentence) || /:/.test(sentence);
      out.push({ value: Number(m[1]) / 100, conditional, text: sentence.trim() });
    }
    return out;
  }
  function statLines(lines) {
    const out = [];
    // One levelStats entry is one statement (its trigger and number may sit on separate lines); what squadmates get
    // is cut off.
    for (const raw of Array.isArray(lines) ? lines : [lines]) {
      const sentence = String(raw || '').replace(/<[^>]+>/g, '').replace(/\r/g, '').replace(/(\d),(?=\d{3}(?!\d))/g, '$1').split(/\bSquadmates\b/)[0];   // (s57) "1,200" is one number
      if (!/Ability (Strength|Duration|Range|Efficiency)/.test(sentence)) continue;
      const conditional = /^\s*On |While|\bfor \d+(\.\d+)?\s*s\b|\bnext\b|[Ss]tack|up to|every|Attacks from|Unique Status|Squad increases/.test(sentence) || /:/.test(sentence);
      if (/have \d+(\.\d+)?% Ability/.test(sentence)) { out.push({ stat: null, value: null, conditional: true, text: sentence.trim() }); continue; }
      const only = /for your (\d)(?:st|nd|rd|th) Ability/.exec(sentence);
      const stackN = /[Ss]tack(?:s|ing)? up to (\d+(?:\.\d+)?)x/.exec(sentence);
      const upTo = /up to (?:a maximum of )?(\d+(?:\.\d+)?)%/.exec(sentence);
      const re = /([+-]?\d+(?:\.\d+)?)%\s+(?:more\s+)?Ability (Strength|Duration|Range|Efficiency)|Ability (Strength|Duration|Range|Efficiency) by (\d+(?:\.\d+)?)%/g;
      let m, found = 0;
      while ((m = re.exec(sentence))) {
        const word = m[2] || m[3];
        let v = Number(m[1] != null ? m[1] : m[4]) / 100;
        if (/\blose\b/i.test(sentence.slice(0, m.index))) v = -Math.abs(v);
        if (stackN) v *= Number(stackN[1]);
        else if (upTo && found === 0) v = Number(upTo[1]) / 100;
        // (s52) "Unique Status Effects from Abilities grant ..." (Arcane Impetus): the number is for ONE kind of status;
        // buildStats multiplies it by how many kinds the kit can inflict (parts.statusCount).
        out.push({ stat: STAT_WORD[word], value: v, conditional, perStatus: /Unique Status Effects? from Abilities/i.test(sentence), onlyKey: only ? Number(only[1]) : null, text: sentence.trim() });
        found++;
      }
      if (!found) out.push({ stat: null, value: null, conditional: true, text: sentence.trim() });
    }
    return out;
  }
  // The four ability stats a build gives (fractions, 1 = 100%), with every source listed.
  // parts: { mods: [{ mod (ExportUpgrades entry), rank }], arcanes: [{ arcane (ExportRelicArcane entry), rank }],
  //   modSets (ExportModSet, for the Umbral set's boost), shards: [{ colour, tauforged, stat }] (PantheonAccount.shards),
  //   invigorations: ['strength' | 'duration' | 'range' | 'efficiency', ...] (or invigoration: one), use: { <source id>: true } (conditional
  //   sources to count) }. Returns { stats, byKey: { <ability key>: { stat: extra } }, sources: [{ id, name, kind,
  //   stat, value, conditional, counted, onlyKey, text }], unread: [{ name, text }] }.
  function buildStats(parts) {
    const p = parts || {}, use = p.use || {};
    // (s52) How many kinds of status the Warframe's abilities can inflict (kitStatusTypes, with what the page adds
    // for a modded exalted weapon): an arcane that pays per unique status effect is counted that many times.
    // (The WARFRAME Wiki, Arcane Impetus: 14 kinds at most, 13 without the Void status.)
    const statusCount = Math.max(1, Math.min(14, Math.floor(Number(p.statusCount) || 1)));
    const stats = { strength: 1, duration: 1, range: 1, efficiency: 1 }, byKey = {}, sources = [], unread = [];
    // (s57) Casting speed: kept apart from the four (no ability stat of the game's upgrade screen), 1 = normal.
    let castSpeed = 1;
    const add = s => {
      sources.push(s);
      if (!s.counted) return;
      if (s.stat === 'castSpeed') { castSpeed += s.value; return; }
      if (s.onlyKey) { const k = (byKey[s.onlyKey] = byKey[s.onlyKey] || {}); k[s.stat] = (k[s.stat] || 0) + s.value; }
      else stats[s.stat] += s.value;
    };
    // Mod sets: a set that boosts its own mods (Umbra: modSetValues per mod, by how many of the set are fitted).
    const setCount = {};
    for (const x of p.mods || []) if (x && x.mod && x.mod.modSet) setCount[x.mod.modSet] = (setCount[x.mod.modSet] || 0) + 1;
    const upgrade = (entry, rank, kind, i) => {
      const levels = (entry && entry.levelStats) || [];
      if (!levels.length) return;
      const r = Math.max(0, Math.min(levels.length - 1, Math.round(Number(rank) || 0)));
      const lines = statLines(levels[r].stats || []);
      let boost = 1, boostNote = '';
      if (entry.modSet && Array.isArray(entry.modSetValues)) {
        const n = setCount[entry.modSet] || 1, v = n >= 2 ? entry.modSetValues[Math.min(n, entry.modSetValues.length + 1) - 2] : 0;
        if (v) { boost = 1 + Number(v); boostNote = ' (set of ' + n + ': ×' + Math.round(boost * 100) / 100 + ')'; }
      }
      lines.forEach((l, j) => {
        if (!l.stat) { unread.push({ name: entry.name, text: l.text }); return; }
        const id = kind + ':' + (entry.uniqueName || entry.name) + ':' + j;
        const times = l.perStatus ? statusCount : 1;
        add({ id, name: entry.name + boostNote + (l.perStatus ? ' (' + statusCount + PantheonFormat.word(statusCount, ' kind', ' kinds') + ' of status from your abilities)' : ''), kind, stat: l.stat, value: l.value * boost * times, conditional: l.conditional, counted: !l.conditional || !!use[id], onlyKey: l.onlyKey, text: l.text, perStatus: !!l.perStatus, statusCount: l.perStatus ? statusCount : null });
      });
      castLines(levels[r].stats || []).forEach((l, j) => {
        const id = kind + ':' + (entry.uniqueName || entry.name) + ':cast' + j;
        add({ id, name: entry.name + boostNote, kind, stat: 'castSpeed', value: l.value * boost, conditional: l.conditional, counted: !l.conditional || !!use[id], onlyKey: null, text: l.text });
      });
    };
    (p.mods || []).forEach((x, i) => x && upgrade(x.mod, x.rank, 'mod', i));
    (p.arcanes || []).forEach((x, i) => x && upgrade(x.arcane, x.rank, 'arcane', i));
    (p.shards || []).forEach((s, i) => {
      const hit = s && SHARD_STATS[s.stat];
      if (!hit || s.colour !== 'Crimson') return;
      add({ id: 'shard:' + i, name: (s.tauforged ? 'Tauforged ' : '') + s.colour + ' Archon Shard', kind: 'shard', stat: hit[0], value: hit[1] * (s.tauforged ? 1.5 : 1), conditional: false, counted: true, onlyKey: null, text: s.stat });
    });
    // (s57) p.extra: sources from outside the build (the Focus school's ways, target 'ability'): { id, name, stat
    // (strength, duration, range, efficiency), value, conditional, text }; a conditional one counts when `use` has it.
    for (const x of p.extra || []) {
      if (!x || x.target && x.target !== 'ability' || !(x.stat in stats || x.stat === 'castSpeed')) continue;
      add({ id: x.id, name: x.name, kind: x.kind || 'focus', stat: x.stat, value: Number(x.value) || 0, conditional: !!x.conditional, counted: !x.conditional || !!use[x.id], onlyKey: null, text: x.text || '', note: x.note || '' });
    }
    // A frame carries one offense and one utility invigoration at once (Strength / Duration / Range are offense,
    // Efficiency is utility), so `invigorations` is a list; `invigoration` (one stat) is still taken.
    const invs = [].concat(p.invigorations || [], p.invigoration ? [p.invigoration] : []).filter((s, i, all) => INVIGORATIONS[s] != null && all.indexOf(s) === i);
    for (const s of invs) {
      add({ id: 'invigoration:' + s, name: 'Helminth invigoration', kind: 'invigoration', stat: s, value: INVIGORATIONS[s], conditional: false, counted: true, onlyKey: null, text: '+' + INVIGORATIONS[s] * 100 + '% Ability ' + s[0].toUpperCase() + s.slice(1) });
    }
    // (s54) The sum of tenths and hundredths lands a hair under the number meant (1 + 0.55 - 0.275 + 0.15 =
    // 1.4249999...), and the page then showed 142% where the game shows 143% (an Oberon, 2026-11-29).
    for (const k of Object.keys(stats)) stats[k] = Math.round(stats[k] * 1e9) / 1e9;
    return { stats, byKey, sources, unread, castSpeed: Math.round(castSpeed * 1e9) / 1e9 };
  }
  // (s52) The kinds of status effect a Warframe's abilities can inflict, for Arcane Impetus ("Unique Status Effects
  // from Abilities"): every damage type its abilities' rows name (all the parts of a multi-part ability), the
  // Helminth ability's, and its exalted weapons' own damage types (the wiki's attacks). extra: more types the page
  // found (an exalted weapon's modded damage; every kind when it carries Secondary Encumber). True and Finisher
  // damage have no status. Returns the names, sorted.
  const STATUS_KINDS = global.PantheonDamage.BASIC.concat(['Void']);   // (normalise, 2026-12-19) engine/damage.js
  function kitStatusTypes(table, frameName, helminth, extra) {
    const t = table || {}, entry = (t.frames || {})[frameName] || {}, found = new Set();
    const take = x => { if (STATUS_KINDS.indexOf(x) >= 0) found.add(x); };
    const names = (entry.abilities || []).map(a => (typeof a === 'string' ? a : a && a.name)).filter(Boolean);
    if (helminth && helminth.ability) names.push(helminth.ability);
    // (A Warframe of two bodies: both brothers' abilities are the pair's.)
    for (const b of entry.bodies || []) for (const a of ((t.frames || {})[b] || {}).abilities || []) names.push(typeof a === 'string' ? a : a && a.name);
    for (const n of names) {
      const ability = (t.abilities || {})[n];
      if (!ability) continue;
      // (A row that only names a status it uses up or reads is not one it inflicts: Tragedy "detonates Slash, Heat and
      // Toxin status" and deals none of the last two. The owner caught this, 2026-11-27.)
      for (const s of ability.stats || []) { if (/detonat|consum|remov|cleans|immun|resist|vulnerab/i.test(String(s.label || '') + ' ' + String(s.text || ''))) continue; for (const d of s.damageTypes || []) take(d); }
      for (const w of exaltedFor(t, ability, frameName)) for (const a of w.attacks || []) for (const d of Object.keys(a.damage || {})) if (Number(a.damage[d]) > 0) take(d);
    }
    for (const d of extra || []) take(d);
    return STATUS_KINDS.filter(k => found.has(k));
  }
  // (s53, the owner, 2026-11-27) Which of a Warframe's exalted weapons can still be used on a build. A Helminth
  // ability put over the ability that summons one takes the weapon away, and its mods and arcanes with it, unless
  // another ability still in the kit uses the weapon: Dante's Final Verse (Wordwarden) still summons Noctua with
  // Noctua subsumed off. This is read from the wiki's own Helminth notes on the other abilities, never from a
  // mere mention of the weapon: a note must name the weapon and say it still works ("If a Helminth ability is
  // subsumed over Noctua, Wordwarden can still be cast. ... mods installed on Noctua will still function"). A note
  // that says the opposite ("If Exalted Blade is removed via the Helminth system, Slash Dash loses all related
  // damage bonuses"; Hildryn's Aegis Storm) leaves the weapon gone. Checked over the whole table 2026-11-27: of the
  // 18 abilities with an exalted weapon, only Dante's keeps it.
  // helminth: { ability, slot (1 to 4) } or null. Returns [{ weapon, by (the ability), summoned (true: by its own
  // ability) }] for the weapons still usable; one that is gone is left out.
  function exaltedInUse(table, frameName, helminth) {
    const t = table || {}, entry = (t.frames || {})[frameName] || {}, out = [];
    const all = (entry.abilities || []).map(a => (typeof a === 'string' ? a : a && a.name)).filter(Boolean);
    const slot = helminth && helminth.ability ? Number(helminth.slot) : 0;
    const gone = slot >= 1 && slot <= all.length ? all[slot - 1] : null;
    const played = all.filter(n => n !== gone);
    const plainName = n => String(n || '').replace(/\b(Prime|Umbra)\b/g, '').replace(/\s+/g, ' ').trim();
    for (const n of all) {
      for (const w of exaltedFor(t, (t.abilities || {})[n], frameName)) {
        if (out.some(x => x.weapon === w.name)) continue;
        if (played.indexOf(n) >= 0) { out.push({ weapon: w.name, by: n, summoned: true }); continue; }
        const rx = new RegExp('\\b' + plainName(w.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
        const keeps = text => rx.test(text) && /\bstill\b[^.]*\b(?:cast|function|work|summon|use|appl)/i.test(text) && !/\b(?:loses|lose|will not|cannot|no longer)\b/i.test(text);
        const other = played.find(p => { const a = (t.abilities || {})[p]; return !!a && (a.flags || []).some(f => f && f.kind === 'helminth' && keeps(String(f.text || ''))); });
        if (other) out.push({ weapon: w.name, by: other, summoned: false });
      }
    }
    return out;
  }
  // The same as a yes or no for one weapon's name (Prime and Umbra names count as their plain one). With no table
  // or no such Warframe the answer is yes: nothing is taken away on a guess.
  function exaltedUsable(table, frameName, helminth, weaponName) {
    const t = table || {};
    if (!(t.frames || {})[frameName]) return true;
    const plainName = n => String(n || '').replace(/\b(Prime|Umbra)\b/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    const mine = [];
    for (const a of ((t.frames || {})[frameName].abilities || [])) for (const w of exaltedFor(t, (t.abilities || {})[typeof a === 'string' ? a : a && a.name], frameName)) mine.push(plainName(w.name));
    if (mine.indexOf(plainName(weaponName)) < 0) return true;   // not one the table ties to an ability: left alone
    return exaltedInUse(t, frameName, helminth).some(u => plainName(u.weapon) === plainName(weaponName));
  }
  // (s53) Arcane Impetus as the WARFRAME Wiki's page describes it (read 2026-11-27, page revision 2026-11-18):
  //   - each kind of status your abilities inflict adds one stack at once; 14 at most (13 kinds, and Void or Tau);
  //   - the stacks last 20 seconds; any damage from an ability starts the 20 seconds again; when they run out every
  //     stack is lost;
  //   - Sickening Pulse and Divine Retribution add no stack (Sickening Pulse still restarts the timer);
  //   - Void counts only with an exalted weapon and Xata's Whisper; Tau is Caliban's;
  //   - Bunraku, Fangs of Raksh, Damage Decoy (the augment, with Decoy) or an exalted weapon carrying Secondary
  //     Encumber reach all 13 kinds by themselves;
  //   - Magnetic status from an ability gives Electricity as well, once the enemy's shields are gone;
  //   - Melee Afflictions on an exalted melee weapon spreads whatever status is on the enemy, from any source, and
  //     those count as from an ability;
  //   - six companion mods can start it or keep it going. Their own pages say what each inflicts (read 2026-11-27):
  //     Coolant Leak Cold, Synergized Prospectus and Arc Coil Electricity, Reflex Denial Magnetic; Manifold Bond
  //     makes a companion's damaging precept inflict every damage type on the companion's weapon; Null Audit only
  //     what a copied Eximus aura gives, which depends on the enemy and is not counted;
  //   - a Syndicate radial effect "can provide additional stacks". The wiki's Syndicate Radial Effects page: Truth
  //     is Gas, Entropy Magnetic, Sequence Radiation, Blight Viral, Purity Corrosive, each with its status on every
  //     enemy in 25 m; Justice is Blast damage that stuns and inflicts no Blast status. It comes with a Syndicate's
  //     primary and secondary weapons (Vaykor, Telos, Synoid, Secura, Rakta, Sancti) and with a weapon augment mod
  //     whose words end in +1 'Effect'. It goes off when the weapon in hand has earned 1,000 affinity.
  // opts: { extra (kinds an exalted weapon deals as it is modded), encumber (true: one carries Secondary Encumber),
  // afflictions (true: an exalted melee carries Melee Afflictions), otherStatuses (the kinds the loadout's other
  // weapons inflict; null when no loadout is known), fitted (names of the mods on the Warframe), companionMods
  // (names of the mods on the loadout's companion) }.
  // Returns { kinds, by: { kind: what gives it }, count, seconds, notes: [plain sentences] }.
  const IMPETUS = { seconds: 20, most: 14, noStack: ['Sickening Pulse', 'Divine Retribution'], everyKind: ['Bunraku', 'Fangs of Raksh'],
    companionMods: ['Coolant Leak', 'Synergized Prospectus', 'Reflex Denial', 'Null Audit', 'Arc Coil', 'Manifold Bond'],
    companionKind: { 'Coolant Leak': 'Cold', 'Synergized Prospectus': 'Electricity', 'Arc Coil': 'Electricity', 'Reflex Denial': 'Magnetic' },
    // The companion ability mods that carry Manifold Bond (WARFRAME Wiki, Manifold Bond, read 2026-11-27): the
    // page's own list "Compatible Mods", and three more its notes name as damaging precepts that work (Whiplash
    // Mine, Shockwave Actuators, Anti-Grav Grenade). Cordon is named as one that does not. Null Audit is on the list
    // but only for a copied Eximus aura's damage, which depends on the enemy, so it does not carry it here.
    bondCarriers: ['Coolant Leak', 'Vaporize', 'Arc Coil', 'Electro Pulse', 'Fatal Attraction', 'Molecular Conversion', 'Crowd Dispersion', 'Aerial Prospectus', 'Equilibrium Audit',
      'Focused Prospectus', 'Reflex Denial', 'Repo Audit', 'Synergized Prospectus', 'Whiplash Mine', 'Shockwave Actuators', 'Anti-Grav Grenade'],
    // (Wave E round 1) How often each carrier deals damage or applies a status, in seconds, from its own wiki page (read
    // 2026-12-18), and what has to happen first. The stacks last 20 s, so a carrier that goes off at least every 20 s
    // keeps the Manifold Bond kinds up the whole time, a slower one for 20 s of every turn (Equilibrium Audit: 20 of 30).
    // Shockwave Actuators: 10 s at its top rank. Fatal Attraction gives no number (it grows with the enemies left alive):
    // taken as 10 s, assumed.
    bondEvery: { 'Coolant Leak': [10, 'two or more enemies within 10 m'], 'Vaporize': [10, ''], 'Arc Coil': [1, ''], 'Electro Pulse': [5, 'only while enemies attack you'],
      'Fatal Attraction': [10, 'two or more enemies; its wait is not given, 10 s assumed'], 'Molecular Conversion': [20, ''], 'Crowd Dispersion': [15, 'two or more enemies in range'],
      'Aerial Prospectus': [10, ''], 'Equilibrium Audit': [30, ''], 'Focused Prospectus': [15, ''], 'Reflex Denial': [10, 'enemies hitting the shield'], 'Repo Audit': [20, 'an enemy in sight'],
      'Synergized Prospectus': [10, ''], 'Whiplash Mine': [20, 'you attack with enemies near'], 'Shockwave Actuators': [10, 'you attack with an enemy near'], 'Anti-Grav Grenade': [20, 'you attack with enemies near'] } };
  // The Syndicate radial effects: the kind of status each inflicts (null: none), and the weapon names that carry one.
  const SYNDICATE_EFFECTS = { Justice: null, Truth: 'Gas', Entropy: 'Magnetic', Sequence: 'Radiation', Blight: 'Viral', Purity: 'Corrosive' };
  const SYNDICATE_WEAPONS = { Vaykor: 'Justice', Telos: 'Truth', Synoid: 'Entropy', Secura: 'Sequence', Rakta: 'Blight', Sancti: 'Purity' };
  // The radial effects a loadout's weapons carry. items: [{ name, melee, fitted: [{ name, text (its words) }] }].
  // Returns [{ effect, kind, from }]: a Syndicate's own primary or secondary weapon, or a fitted augment mod.
  function syndicateEffects(items) {
    const out = [], seen = {};
    const add = (effect, from) => { if (effect in SYNDICATE_EFFECTS && !seen[effect + '|' + from]) { seen[effect + '|' + from] = true; out.push({ effect, kind: SYNDICATE_EFFECTS[effect], from }); } };
    for (const it of items || []) {
      if (!it) continue;
      const first = String(it.name || '').split(' ')[0];
      if (SYNDICATE_WEAPONS[first] && !it.melee) add(SYNDICATE_WEAPONS[first], String(it.name));
      for (const f of it.fitted || []) { const m = /\+1\s*['\u2018\u2019"]?(Justice|Truth|Entropy|Sequence|Blight|Purity)\b/.exec(String((f && f.text) || '')); if (m) add(m[1], String(f.name || '') + ' on ' + String(it.name || '')); }
    }
    return out;
  }
  function impetus(table, frameName, helminth, opts) {
    const o = opts || {}, t = table || {}, entry = (t.frames || {})[frameName] || {}, by = {}, notes = [];
    const ALL = STATUS_KINDS.concat(['Tau']), plain13 = STATUS_KINDS.filter(k => k !== 'Void');
    const add = (k, why) => { if (ALL.indexOf(k) >= 0 && !by[k]) by[k] = why; };
    const own = (entry.abilities || []).map(a => (typeof a === 'string' ? a : a && a.name)).filter(Boolean);
    // (The ability a Helminth ability was put over is no longer in the kit.)
    const hSlot = helminth && helminth.ability ? Number(helminth.slot) : 0, replaced = hSlot >= 1 && hSlot <= own.length ? own[hSlot - 1] : null;
    const names = own.filter(n => n !== replaced);
    if (helminth && helminth.ability) names.push(helminth.ability);
    for (const b of entry.bodies || []) for (const a of ((t.frames || {})[b] || {}).abilities || []) names.push(typeof a === 'string' ? a : a && a.name);
    let hasExalted = !!(o.extra && o.extra.length) || !!o.encumber || !!o.afflictions;
    // An exalted weapon whose own ability was replaced, but which another ability still summons, keeps its damage types.
    for (const u of exaltedInUse(t, frameName, helminth)) {
      if (u.summoned) continue;
      hasExalted = true;
      const w = (t.weapons || {})[u.weapon];
      for (const a of (w && w.attacks) || []) for (const d of Object.keys(a.damage || {})) if (Number(a.damage[d]) > 0) add(d, u.weapon + ', through ' + u.by);
    }
    if (replaced && exaltedFor(t, (t.abilities || {})[replaced], frameName).length && !exaltedInUse(t, frameName, helminth).length) notes.push(replaced + ' was replaced by ' + helminth.ability + ', so its exalted weapon and what is fitted on it count for nothing here.');
    for (const n of names) {
      const ability = (t.abilities || {})[n];
      if (!ability) continue;
      const ex = exaltedFor(t, ability, frameName);
      if (ex.length) hasExalted = true;
      if (IMPETUS.noStack.indexOf(n) >= 0) { notes.push(n + ' adds no stack' + (n === 'Sickening Pulse' ? ', though it starts the 20 seconds again.' : '.')); continue; }
      for (const s of ability.stats || []) { if (/detonat|consum|remov|cleans|immun|resist|vulnerab/i.test(String(s.label || '') + ' ' + String(s.text || ''))) continue; for (const d of s.damageTypes || []) add(d, n); }
      for (const w of ex) for (const a of w.attacks || []) for (const d of Object.keys(a.damage || {})) if (Number(a.damage[d]) > 0) add(d, n);
    }
    for (const d of o.extra || []) add(d, 'your exalted weapon as it is modded');
    const every = names.find(n => IMPETUS.everyKind.indexOf(n) >= 0) || ((o.fitted || []).indexOf('Damage Decoy') >= 0 && names.indexOf('Decoy') >= 0 ? 'Damage Decoy' : '') || (o.encumber ? 'Secondary Encumber on your exalted weapon' : '');
    if (every) for (const k of plain13) add(k, every);
    if (o.afflictions) {
      if (Array.isArray(o.otherStatuses)) for (const k of o.otherStatuses) add(k, 'Melee Afflictions, spreading what your other weapons inflict');
      else notes.push('Melee Afflictions on your exalted weapon also spreads the status effects your other weapons inflict, and those count. Open this Warframe from a loadout to have them counted.');
    }
    if (by.Magnetic) add('Electricity', 'Magnetic status, once the enemy\'s shields are gone');
    // Void: only with an exalted weapon and Xata's Whisper.
    if (by.Void && !(hasExalted && names.indexOf("Xata's Whisper") >= 0)) { delete by.Void; notes.push('Void status counts only with an exalted weapon and Xata\'s Whisper, so it is left out here.'); }
    else if (!by.Void && hasExalted && names.indexOf("Xata's Whisper") >= 0) add('Void', "Xata's Whisper on your exalted weapon");
    // (Magnetic's Electricity is for Magnetic from an ability: worked out above, before what follows is added.)
    // The companion's mods the page names, each by the kind its own page gives.
    const pets = (o.companionMods || []).filter(n => IMPETUS.companionMods.indexOf(n) >= 0);
    for (const n of pets) if (IMPETUS.companionKind[n]) add(IMPETUS.companionKind[n], n + ' on your companion');
    // Manifold Bond does nothing by itself: one of the companion's ability mods must deal damage or apply a status.
    const carriers = (o.companionMods || []).filter(n => IMPETUS.bondCarriers.indexOf(n) >= 0);
    if (pets.indexOf('Manifold Bond') >= 0 && !carriers.length) notes.push('Manifold Bond is fitted, but none of your companion\'s other mods is an ability the wiki lists as dealing damage or applying a status' + ((o.companionMods || []).indexOf('Null Audit') >= 0 ? ' (Null Audit does so only with a copied Eximus aura)' : '') + ', so it adds nothing here.');
    if (pets.indexOf('Manifold Bond') >= 0 && carriers.length) {
      // Every ability mod on the companion that deals damage or applies a status passes on every damage type on the
      // companion's weapon, the weapon's own as well as the ones its mods add (wiki, Manifold Bond).
      const how = 'Manifold Bond: your companion\'s ' + PantheonFormat.word(carriers.length, 'ability', 'abilities') + ' (' + carriers.join(', ') + ') ' + PantheonFormat.word(carriers.length, 'inflicts', 'inflict') + ' what ' + (o.companionWeapon || 'its weapon') + ' deals';
      if (Array.isArray(o.companionWeaponTypes) && o.companionWeaponTypes.length) {
        for (const k of o.companionWeaponTypes) add(k, how);
        if (o.companionWeaponOwnOnly) notes.push('Only what ' + (o.companionWeapon || 'your companion\'s weapon') + ' deals by itself is counted for Manifold Bond: its mods could not be read here, and the elements they add would count too.');
      }
      else notes.push('Manifold Bond makes your companion\'s damaging precepts inflict every damage type on its weapon. Pantheon could not read that weapon\'s build here, so nothing is counted for it.');
    }
    // (Wave E round 1) How long the Manifold Bond kinds are kept up: the quickest carrier against the 20 s the stacks last.
    let bond = null;
    if (pets.indexOf('Manifold Bond') >= 0 && carriers.length) {
      const timed = carriers.map(n => ({ n, e: IMPETUS.bondEvery[n] || [20, 'not known, 20 s assumed'] })).sort((x, y) => x.e[0] - y.e[0]), best = timed[0];
      bond = { carrier: best.n, every: best.e[0], when: best.e[1], uptime: Math.min(1, IMPETUS.seconds / best.e[0]) };
      notes.push('Manifold Bond\'s stacks last ' + IMPETUS.seconds + ' s; ' + best.n + ' goes off every ' + best.e[0] + ' s' + (best.e[1] ? ' (' + best.e[1] + ')' : '') + ', so they are kept up ' + (bond.uptime >= 1 ? 'all the time' : Math.round(bond.uptime * 100) + '% of the time') + ' while it can go off.');
    }
    if (pets.indexOf('Null Audit') >= 0) notes.push('Null Audit adds a stack only from a copied Blitz, Volatile or Jade Light Eximus aura, which depends on the enemy: not counted.');
    // Syndicate radial effects on the loadout's weapons.
    for (const s of o.syndicate || []) {
      if (s.kind) add(s.kind, s.effect + ' (' + s.from + '), when that weapon is in hand and has earned 1,000 affinity');
      else notes.push(s.effect + ' (' + s.from + ') deals Blast damage and stuns, but inflicts no Blast status, so it adds no stack.');
    }
    const kinds = ALL.filter(k => by[k]);
    // (The kinds only Manifold Bond gives count for the share of the time they are kept up.)
    const bondOnly = kinds.filter(k => /^Manifold Bond/.test(by[k])).length;
    const average = Math.min(IMPETUS.most, kinds.length - bondOnly + bondOnly * (bond ? bond.uptime : 1));
    return { kinds, by, count: Math.min(IMPETUS.most, kinds.length), average: Math.round(average * 100) / 100, bond, seconds: IMPETUS.seconds, notes };
  }
  // The stats for one ability: the build's, plus what counts only for its key (Precision Intensify: the 4th ability).
  function statsForKey(built, key) {
    const s = Object.assign({}, built.stats), k = built.byKey[key];
    if (k) for (const n of Object.keys(k)) s[n] += k[n];
    return s;
  }

  // How an exalted weapon's attacks follow the ability's rank. The wiki's weapon modules list one set of numbers; the
  // ability's own page gives the per-rank numbers in its Strength rows. Per attack:
  //   'scale'    a per-rank row whose top-rank value is the attack's listed total (Exalted Blade 100 / 125 / 200 / 250 and
  //              its 250 swing; Balefire's charged shot from the row's upper values 300 .. 1500): damage at rank r is the
  //              listed damage x row[r] / row[top];
  //   'multiply' a "damage multiplier" row (Exalted Solo, Neutralize: 1x .. 1.25x): the module's number is the base and
  //              the pages give base x multiplier (x Strength), so damage at rank r is listed x row[r];
  //   'bonus'    Peacemaker's "base damage bonus" (+100% .. +150%): 50 fixed base x (1 + bonus x Strength);
  //   null       no per-rank row: the listed numbers at every rank.
  // An attack with no row of its own (slams, Artemis Bow's headshot explosion) follows the weapon's first attack that has
  // one, marked assumed: the pages give no per-rank numbers for them.
  function exaltedRanks(ability, weapon) {
    const rows = ((ability && ability.stats) || []).filter(r => r.scalesWith === 'strength' && Array.isArray(r.values) && r.values.length > 1);
    const total = a => Object.values((a && a.damage) || {}).reduce((s, v) => s + (Number(v) || 0), 0);
    const near = (x, y) => y > 0 && Math.abs(x - y) <= 0.005 * y;
    const mult = rows.find(r => /multiplier/i.test(r.label || '') && r.unit === 'x');
    const bonus = rows.find(r => /base damage bonus/i.test(r.label || '') && r.unit === '%');
    const own = ((weapon && weapon.attacks) || []).map(a => {
      const t = total(a);
      for (const r of rows) {
        if (r === mult || r === bonus) continue;
        for (const side of ['values', 'maxValues']) {
          const v = r[side];
          if (Array.isArray(v) && v.length > 1 && near(t, v[v.length - 1])) return { kind: 'scale', values: v.slice(), from: r.label || r.text || '', assumed: false };
        }
      }
      if (mult) return { kind: 'multiply', values: mult.values.slice(), from: mult.label, assumed: false };
      if (bonus) return { kind: 'bonus', values: bonus.values.slice(), from: bonus.label, assumed: false };
      return null;
    });
    const lead = own.find(x => x);
    return own.map(x => x || (lead ? Object.assign({}, lead, { assumed: true }) : null));
  }
  // An exalted weapon's attacks, with total damage before and after Ability Strength (which raises most exalted weapons'
  // base damage; an ability's own rules say where it works otherwise). Chances are in percent. With the ability, the
  // damage is at that rank (exaltedRanks; no rank: its top rank); without, the numbers as the wiki lists them. `listed`
  // is the module's own number, `follows` the row the rank is read from, `assumed` when the attack has no row of its own.
  function exaltedRows(weapon, stats, ability, rank) {
    const S = modifiers(stats).strength;
    const how = ability ? exaltedRanks(ability, weapon) : [];
    return ((weapon && weapon.attacks) || []).map((a, i) => {
      const dmg = a.damage || {}, listed = Object.values(dmg).reduce((s, v) => s + (Number(v) || 0), 0);
      const h = how[i] || null;
      let f = 1, fS = S;
      if (h) {
        const v = h.values, top = v[v.length - 1], r = Math.max(0, Math.min(v.length - 1, rank == null ? v.length - 1 : Math.round(Number(rank) || 0)));
        if (h.kind === 'scale') { f = v[r] / top; fS = f * S; }
        else if (h.kind === 'multiply') { f = v[r]; fS = v[r] * S; }
        else if (h.kind === 'bonus') { f = 1 + v[r] / 100; fS = 1 + v[r] / 100 * S; }
      }
      const at = {};
      for (const k of Object.keys(dmg)) at[k] = (Number(dmg[k]) || 0) * f;
      return { name: a.name, types: Object.keys(dmg).filter(k => dmg[k] > 0), damage: at, total: listed * f, withStrength: listed * fS, listed,
        follows: h ? { kind: h.kind, from: h.from, values: h.values } : null, assumed: !!(h && h.assumed),
        critChance: a.critChance != null ? a.critChance * 100 : null, critMultiplier: a.critMultiplier != null ? a.critMultiplier : null,
        statusChance: a.statusChance != null ? a.statusChance * 100 : null, fireRate: a.fireRate != null ? a.fireRate : null,
        multishot: a.multishot != null ? a.multishot : null, shotType: a.shotType || null };
    });
  }

  // ---- Plan 23 step 1 (s48): an exalted weapon as a weapon the weapon engine can mod ----
  // DE's export lists every exalted weapon (productCategory 'SpecialItems'), but its damage there is the weapon's inner
  // number, not what the ability deals (Exalted Blade: 35 in the export, 250 a swing in the game at the ability's top
  // rank). So the record takes its damage, crit, status and speed from the wiki's attack table (the main, first attack)
  // at the ability's rank and the Warframe's Ability Strength (exaltedRows), and keeps the rest of DE's entry (melee
  // range, slam numbers, follow-through). An exalted item no ability lists (Garuda's Talons: a passive) is DE's entry as
  // it is: Ability Strength does not act on it.
  const EX_CATEGORY = { Primary: 'LongGuns', Secondary: 'Pistols', Melee: 'Melee' };
  // DE's damagePerShot order, from engine/damage.js (PantheonDamage) when it is loaded.
  const EX_TYPES = global.PantheonDamage.SLOTS;
  const exaltedBaseName = name => String(name || '').split(' ').filter(w => w !== 'Prime' && w !== 'Umbra').join(' ');
  // The ability that gives an exalted weapon (its `exalted` list names the weapon, without Prime or Umbra), or null.
  function exaltedAbility(table, weaponName) {
    const base = exaltedBaseName(weaponName);
    for (const [name, a] of Object.entries((table && table.abilities) || {})) if ((a.exalted || []).includes(base) && a.frame !== 'Helminth') return Object.assign({ name }, a);
    return null;
  }
  // Every exalted weapon a Warframe carries in a weapon slot, from the wiki's table: [{ name, id, slot, frame (the
  // Warframe, "Excalibur Prime" for a Prime weapon), ability }]. Necramech weapons (other slots) are left out.
  function exaltedList(table) {
    const out = [];
    for (const [name, w] of Object.entries((table && table.weapons) || {})) {
      if (!w || !w.id || !EX_CATEGORY[w.slot]) continue;
      const ab = exaltedAbility(table, name), word = (/\b(Prime|Umbra)\b/.exec(name) || [])[1];
      out.push({ name, id: w.id, slot: w.slot, frame: ab ? ab.frame + (word ? ' ' + word : '') : '', ability: ab ? ab.name : null });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  // item: { name, id, slot } (associated()'s or exaltedList()'s entry); exported: DE's ExportWeapons list;
  // o: { strength (the Warframe's Ability Strength as a multiplier, 1.3 = 130%; default 1), rank (the ability's rank,
  // default its top), attack (which of the wiki's attacks the record is, counted from 0: a gun's charged shot or
  // alternate fire; default the first) }. Returns { weapon (a DE-shaped record with `exalted`: { frame, ability, rank, strength, listed,
  // base, follows, attacks (how many the wiki lists) }), rows (exaltedRows), sources } or null when neither the wiki
  // nor DE has it.
  // (2026-12-20, weapon-coded abilities B2) Attacks of an exalted weapon that the game keeps out of some bonuses, by the
  // weapon's name (its Prime shares it) and the wiki's attack name: the weapon engine's sums they do not take
  // (PantheonWeapon.computeWeapon reads weapon.unaffected).
  //   Glory's Alternate Fire (the Judgment detonation): "Is not affected by: Base Damage (Hornet Strike, Secondary
  //   Merciless, Deathbringer's weapon damage bonus)", nor Multishot or Fire Rate; it is affected by critical, elemental,
  //   faction and status mods (https://wiki.warframe.com/w/Glory, read 2026-12-20, [V]). Glory on High's Kit
  //   Interactions says Deathbringer enhances Glory: the Glory page's list for this attack is kept.
  const EXALTED_UNAFFECTED = {
    Glory: { 'Alternate Fire': { stats: ['damage', 'multishot', 'fireRate'], words: 'takes no base damage, multishot or fire rate bonus', page: 'Glory' } }
  };
  function exaltedWeapon(table, exported, item, o) {
    const opt = o || {}, S = opt.strength == null || !Number.isFinite(Number(opt.strength)) ? 1 : Math.max(0, Number(opt.strength));
    const name = item && item.name, wikiW = name && ((table && table.weapons) || {})[name];
    const id = (item && item.id) || (wikiW && wikiW.id) || '';
    const e = (exported || []).find(x => x && x.uniqueName === id) || null;
    const category = EX_CATEGORY[(item && item.slot) || (wikiW && wikiW.slot)] || 'Melee';
    if (!wikiW || !Array.isArray(wikiW.attacks) || !wikiW.attacks.length) {
      if (!e) return null;
      return { weapon: Object.assign({}, e, { productCategory: category, exalted: { frame: '', ability: null, rank: null, strength: 1, listed: Number(e.totalDamage) || 0, base: Number(e.totalDamage) || 0, follows: null, attacks: 1, plain: true } }), rows: [],
        sources: [{ kind: 'export', what: name + '\'s own numbers (no ability scales it)' }] };
    }
    const ab = exaltedAbility(table, name), rows = exaltedRows(wikiW, { strength: S }, ab, opt.rank);
    const ai = Math.max(0, Math.min(rows.length - 1, Math.round(Number(opt.attack) || 0))), main = rows[ai], src = wikiW.attacks[ai];
    // (2026-12-21, B1) Peacemaker's base damage bonus ('bonus') adds beside the damage mods, not on the base: the owner's
    // in-game check (Regulators at 100% Strength, Madurai off): no mods, Total 125; a maxed Hornet Strike, Total 235 =
    // 50 x (1 + 1.5 + 2.2), not 50 x 2.5 x 3.2 = 400 (as the Peacemaker page's formula). So the weapon keeps its listed
    // base and carries the bonus x Strength as innateDamage, which PantheonWeapon adds to its damage mods.
    const additive = !!(main.follows && main.follows.kind === 'bonus' && main.listed > 0);
    const innateDamage = additive ? main.withStrength / main.listed - 1 : 0;
    const k = additive ? main.listed / main.total : main.total > 0 ? main.withStrength / main.total : 1;
    const dmg = EX_TYPES.map(t => ((Number(main.damage[t]) || 0) + (t === 'True' ? Number(main.damage.Finisher) || 0 : 0)) * k);
    const total = dmg.reduce((a, b) => a + b, 0);
    const pick = (v, fallback) => (v != null && Number.isFinite(Number(v)) ? Number(v) : fallback);
    const word = (/\b(Prime|Umbra)\b/.exec(name) || [])[1];
    const top = main.follows ? main.follows.values.length - 1 : null;
    const weapon = Object.assign({}, e || {}, { name, uniqueName: id, productCategory: category,
      damagePerShot: dmg, totalDamage: total, innateDamage: additive ? innateDamage : undefined,
      criticalChance: pick(src.critChance, e ? e.criticalChance : 0), criticalMultiplier: pick(src.critMultiplier, e ? e.criticalMultiplier : 1),
      procChance: pick(src.statusChance, e ? e.procChance : 0), fireRate: pick(src.fireRate, e ? e.fireRate : 1), multishot: pick(src.multishot, (e && e.multishot) || 1),
      exalted: { frame: ab ? ab.frame + (word ? ' ' + word : '') : '', ability: ab ? ab.name : null, rank: top == null ? null : Math.max(0, Math.min(top, opt.rank == null ? top : Math.round(Number(opt.rank) || 0))),
        strength: S, listed: main.listed, base: main.total, follows: main.follows, assumed: main.assumed, attack: main.name, attackIndex: ai, attacks: rows.length, attackNames: rows.map(r => r.name) } });
    // A melee weapon's heavy, slide and slam numbers: the weapon engine reads them as DE's multiple of a normal hit, so
    // they keep DE's own ratio to the new base (Exalted Blade's heavy attack: 175 / 35 = 5 times a swing).
    const deTotal = e ? Number(e.totalDamage) || 0 : 0;
    const keptOut = (EXALTED_UNAFFECTED[String(name).replace(/ Prime$/, '')] || {})[main.name];
    if (keptOut) { weapon.unaffected = keptOut.stats.slice(); weapon.exalted.unaffected = keptOut.words; }
    // (2026-12-22) A weapon whose ability ramps its damage while firing (Peacemaker's Regulators: RULES.Peacemaker.ramp,
    // the same rule as the ability card): opt.ramp 'first' (the first burst) or 'full' (the full ramp) multiplies the
    // damage apart from the mods (weapon.rampFactor, read by PantheonWeapon); none, the stats screen's number.
    const rule = ab ? RULES[ab.name] : null, rampable = !!(rule && typeof rule.ramp === 'function' && ai === 0);
    let rampSource = null;
    if (rampable) {
      weapon.exalted.rampable = true; weapon.exalted.fireRateRamp = rule.fireRateRamp || '';
      const kind = opt.ramp === 'first' || opt.ramp === 'full' ? opt.ramp : null;
      const bursts = kind === 'full' ? rule.rampBursts : 1, factor = kind ? rule.ramp(ab, bursts) : NaN;
      if (kind && Number.isFinite(factor) && factor > 0) {
        weapon.rampFactor = factor;
        weapon.exalted.ramp = { kind, bursts, factor, words: rule.rampWords };
        rampSource = { kind: 'rule', what: (kind === 'full' ? 'at the full ramp (' + bursts + ' bursts)' : 'at the first burst') + ': x' + (Math.round(factor * 1000) / 1000) + ', ' + rule.rampWords, page: ab.page || ab.name };
      } else weapon.exalted.ramp = null;
    }
    if (category === 'Melee' && deTotal > 0) for (const f of ['slamAttack', 'slamRadialDamage', 'slideAttack', 'heavyAttackDamage', 'heavySlamAttack', 'heavySlamRadialDamage']) if (Number(e[f]) > 0) weapon[f] = Number(e[f]) * total / deTotal;
    const how = !main.follows ? 'its listed damage times Ability Strength' : main.follows.kind === 'bonus' ? 'its base damage, with the ability\'s damage bonus times Ability Strength added to the damage mods (base x (1 + bonus x Strength + mods): the in-game stats screen, 2026-12-21)'
      : main.follows.kind === 'multiply' ? 'its base damage times the ability\'s damage multiplier, times Ability Strength' : 'the ability\'s damage at its rank, times Ability Strength';
    const sources = [{ kind: 'wiki', what: name + '\'s ' + main.name + ': ' + (+main.total.toFixed(2)) + ' damage at the ability\'s ' + (opt.rank == null ? 'top rank' : 'rank ' + weapon.exalted.rank), page: 'Module:Weapons/data' },
      { kind: 'rule', what: 'damage with Ability Strength: ' + how, page: ab ? ab.page || ab.name : name }];
    if (keptOut) sources.push({ kind: 'wiki', what: name + '\'s ' + main.name + ' ' + keptOut.words, page: keptOut.page });
    if (rampSource) sources.push(rampSource);
    if (rows.length > 1) sources.push({ kind: 'judgement', what: 'only ' + name + '\'s ' + main.name + ' is counted (' + (rows.length - 1) + ' other attack' + (rows.length === 2 ? '' : 's') + ' not: ' + rows.filter((r, i) => i !== ai).map(r => r.name).join(', ') + ')' });
    return { weapon, rows, sources };
  }
  // (2026-12-19) The record a weapon a Warframe carries (associated()'s entry: { name, id, slot, record }) is modded and
  // measured on: the ability's damage from the wiki where the wiki lists the weapon (exaltedWeapon), else DE's entry as
  // it is, else the entry's own record (a companion's weapon DE leaves out: Laika's Stena-Zix). DE's export has no
  // entry for some exalted weapons (Temple's Lizzie): the wiki's numbers are used without one. exported: DE's
  // ExportWeapons; o: exaltedWeapon's. Returns { weapon, sources } or null when no source has it.
  function carriedWeapon(table, exported, item, o) {
    const id = (item && item.id) || '';
    const e = (id && (exported || []).find(x => x && x.uniqueName === id)) || (item && item.record) || null;
    const xr = exaltedWeapon(table, e ? [e] : [], item, o);
    if (xr && xr.weapon.totalDamage > 0) return { weapon: xr.weapon, sources: xr.sources };
    if (!e) return null;
    return { weapon: Object.assign({}, e, { productCategory: EX_CATEGORY[item && item.slot] || e.productCategory || 'Melee' }), sources: [{ kind: 'export', what: (item && item.name) + '\'s own numbers' }] };
  }
  // Plan 23 step 2: what an exalted weapon will not take, beyond a normal weapon of its kind. From the wiki's Exalted
  // Weapon page (read 2026-11-27) and the update notes it quotes (38.5, 38.5.3, 38.6): Riven Mods are never made for
  // them; the four cast-as-ability ones (Whipclaw, Shattered Lash, Landslide Fists, Shadow Clones) cannot block or
  // heavy attack, so take no mod that is all about those and have no Exilus slot, and the first three no Melee Crescendo (no
  // finishers); Diwata takes no Tennokai or finisher mod; a mod whose condition the weapon cannot meet is refused
  // (the notes' example: Hydraulic Crosshairs, "when aiming", on Mesa's Regulators); Energizing Shot not on Glory,
  // Balefire or Noctua (area weapons). Acolyte, Amalgam, combo and set mods are allowed since 38.5.
  const EX_CAST = /^(Whipclaw|Shattered Lash|Landslide Fists|Shadow Clones)$/;
  function exaltedSlots(weaponName) { return { exilus: !EX_CAST.test(exaltedBaseName(weaponName)) }; }
  // mod: an ExportUpgrades (or arcane) entry. Returns '' when it may be fitted, else the reason in plain words.
  function exaltedRefuses(weaponName, mod) {
    const base = exaltedBaseName(weaponName), m = mod || {};
    if (/\/Randomized\//.test(m.uniqueName || '')) return 'Riven Mods are not made for exalted weapons';
    const ls = Array.isArray(m.levelStats) ? m.levelStats : [];
    const text = [m.name || '', m.description || ''].concat(...ls.slice(-1).map(l => (l && l.stats) || [])).join(' ');
    if (EX_CAST.test(base)) {
      // (2026-12-19) Only a mod whose main effect is a heavy attack, a block, a parry or Tennokai: every one of its
      // effects (DE's stat lines at its top rank, else its description) is about those, a part in brackets left out.
      // A mod that only mentions one (Galvanized Steel's "x2 for Heavy Attacks", Melee Elementalist's and Focus
      // Energy's second line) still does its main work, and the game takes it (the owner's own configs hold them).
      const lines = [].concat(...ls.slice(-1).map(l => (l && l.stats) || [])).map(String).filter(x => x.trim());
      const effects = lines.length ? lines : [].concat(m.description || []).map(String).filter(x => x.trim());
      const about = x => /heavy attack|tennokai|\bblock(s|ing)?\b|parry/i.test(String(x).replace(/\([^)]*\)/g, ''));
      if (effects.length && effects.every(about)) return base + ' cannot block or heavy attack';
      if (m.name === 'Melee Crescendo' && base !== 'Shadow Clones') return base + ' cannot perform finishers';
    }
    if (base === 'Diwata' && /tennokai|finisher/i.test(text)) return 'Diwata cannot use Tennokai or finishers';
    if (base === 'Regulators' && /\b(when|while|on) aim(ing|ed)?\b(?! glid)/i.test(text)) return 'Regulators cannot be aimed';
    if (/^(Glory|Balefire Charger|Noctua)$/.test(base) && m.name === 'Energizing Shot') return base + ' is an area weapon';
    return '';
  }

  // DE's own text for an upgrade at a rank (the Public Export's levelStats: ExportFocusUpgrades for Focus ways) against
  // the table's numbers at that rank. Returns null without levelStats; { text, numbers, differs: [{ label, wiki }] } where
  // differs lists the wiki's numbers DE's text does not carry (the export is the game's own; the wiki may lag a change).
  // A text with no numbers (a Railjack avionic's levelStats is its description) checks nothing.
  function exportCheck(ability, levelStats, rank) {
    const ls = Array.isArray(levelStats) ? levelStats : [];
    if (!ls.length) return null;
    const r = Math.max(0, Math.min(ls.length - 1, Math.round(Number(rank) || 0)));
    const text = [].concat((ls[r] && ls[r].stats) || []).join(' ');
    const numbers = (text.replace(/,/g, '').match(/\d+(?:\.\d+)?/g) || []).map(Number);
    const differs = [];
    if (numbers.length) {
      for (const st of (ability && ability.stats) || []) {
        if (!Array.isArray(st.values) || !st.values.length) continue;
        const v = valueAt(st, r);
        if (v != null && !numbers.some(n => Math.abs(n - v) < 1e-9)) differs.push({ label: st.label || st.text || '', wiki: v });
      }
    }
    return { text, numbers, differs };
  }

  // The Railjack's battle stats (session s31) as multipliers for scaled()/withRules(): 100% plus the reactor's Strength,
  // Duration and Range. reactor: the reactor's own rolls in percent { strength, duration, range }, or { mark, house, roll }
  // to take a point of that House and Mk's range (roll 0 = low end, 1 = high end) from table.railjack.reactors (the wiki's
  // Reactor page). tacticalRank: the account's Tactical Intrinsic rank; at the rank the wiki names (6, Tactical Efficiency)
  // battle avionics cost that share less (25%), shown as Efficiency (cost x 0.75 = Efficiency 125%). Returns the stats and
  // what they came from.
  function railjackStats(table, reactor, tacticalRank) {
    const rj = (table && table.railjack) || {};
    const r = reactor || {};
    let pct = { strength: 0, duration: 0, range: 0 }, from = 'none';
    if (r.mark && r.house) {
      const ranges = rj.reactors && rj.reactors[r.mark] && rj.reactors[r.mark][r.house];
      if (ranges) {
        // rolls: the reactor's own roll per stat as a fraction (PantheonAccount.railjack, from the inventory); a stat it
        // has no roll for sits at its range's low end. Without rolls, one point (roll) for every stat.
        const t = Math.max(0, Math.min(1, r.roll == null ? 1 : Number(r.roll)));
        for (const k of Object.keys(pct)) {
          const span = ranges[k] || [0, 0];
          const f = r.rolls ? Math.max(0, Math.min(1, Number(r.rolls[k]) || 0)) : t;
          pct[k] = span[0] + (span[1] - span[0]) * f;
        }
        from = r.house + ' ' + r.mark + (r.rolls ? ' (its rolls)' : '');
      }
    } else if (['strength', 'duration', 'range'].some(k => r[k] != null)) {
      for (const k of Object.keys(pct)) pct[k] = Number(r[k]) || 0;
      from = 'typed';
    }
    const te = rj.tacticalEfficiency || { rank: 6, costCut: 25 };
    const tactical = Number(tacticalRank) >= te.rank;
    return {
      stats: { strength: 1 + pct.strength / 100, duration: 1 + pct.duration / 100, range: 1 + pct.range / 100, efficiency: tactical ? 1 + te.costCut / 100 : 1 },
      reactor: pct, from, tactical, tacticalRank: tacticalRank == null ? null : Number(tacticalRank), tacticalNeeded: te.rank, costCut: te.costCut
    };
  }

  // (2026-12-20, weapon-coded abilities A) What app/data/wiki/weapon-coded.json says of one ability: its rows (an ability
  // can have more than one: an exalted weapon and a borrowing part), each { ability, frame, kind, takes, notes, source,
  // read, tag, weapon?, part? }, and whether a class of bonus reaches it. data: the file's content (wiki.weaponCoded).
  // An ability the table does not name: { rows: [], kinds: [], takes() false }.
  function weaponCoded(data, abilityName) {
    const rows = ((data && data.rows) || []).filter(r => r && r.ability === abilityName);
    const takes = cls => rows.some(r => (r.takes || []).indexOf(cls) >= 0);
    return { rows, kinds: [...new Set(rows.map(r => r.kind))], takes, roar: !!(data && data.allAbilities) };
  }
  // (2026-12-20, weapon-coded abilities B7) Bonewidow's Ironbride with the Necramech's Ability Strength. W Ironbride
  // (read 2026-12-20, [V]): "Necramech Intensify and Power Donation affect both the ability damage from Exalted
  // Ironbride, and the damage from Ironbride itself as a weapon"; Power Donation on the Warframe gives +30% Strength,
  // added to Necramech Intensify's. How Strength meets the hit is not said: taken as a multiplier on its base damage,
  // as an exalted weapon's (assumed). The sword's hit is its own (Impact 225, Puncture 225, Slash 1,050 in the wiki
  // table); Exalted Ironbride's "800 / 1000 / 1250 / 1500 (Blast & Heat damage)" row is kept apart, as the pages do
  // not say how it meets the sword's hit. table: the wiki ability table; strength: the Necramech's Ability Strength
  // (1 = 100%, its mods'); o.powerDonation: Power Donation fitted on the Warframe. -> { strength, types, total,
  // critChance, critMultiplier, statusChance, assumed, words, source } or null with no Ironbride in the table.
  function ironbrideHit(table, strength, o) {
    const w = table && table.weapons && table.weapons.Ironbride, a = w && (w.attacks || [])[0];
    if (!a || !a.damage) return null;
    const s = (Number(strength) > 0 ? Number(strength) : 1) + (o && o.powerDonation ? 0.3 : 0);
    const types = {};
    let total = 0;
    for (const [t, v] of Object.entries(a.damage)) { types[t] = Number(v) * s; total += types[t]; }
    return { strength: s, types, total, critChance: a.critChance, critMultiplier: a.critMultiplier, statusChance: a.statusChance, assumed: true,
      words: 'the sword\'s hit times the Necramech\'s Ability Strength (Necramech Intensify, and Power Donation on the Warframe, added together); the wiki says they raise it, not how, so it is taken as a multiplier on its base damage. The Arsenal shows 300 base where it is 1,500, and its status chance 15% where the page finds about 60% (both on the page).',
      source: 'https://wiki.warframe.com/w/Ironbride' };
  }
  const api = { ironbrideHit, EXALTED_UNAFFECTED, weaponCoded, kitStatusTypes, impetus, IMPETUS, syndicateEffects, SYNDICATE_EFFECTS, exaltedInUse, exaltedUsable, STATUS_KINDS, valueAt, valuesAt, rankCount, exportCheck, railjackStats, modifiers, scaled, forFrame, frameOf, byId, helminth, associated, summary, withRules, ruleCoverage, capRow, exaltedFor, exaltedRanks, exaltedRows, exaltedAbility, exaltedList, exaltedWeapon, carriedWeapon, exaltedSlots, exaltedRefuses, statLines, buildStats, statsForKey, INVIGORATIONS, tags, frameTags, framesWithTag, TAGS, RULES, STATS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAbilities = api;
})(typeof window !== 'undefined' ? window : globalThis);
