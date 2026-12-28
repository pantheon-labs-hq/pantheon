// Pantheon engine: the enemies a mission made, read from the game's log, matched to the drop tables (pure functions).
// The log names each creature by its type ("OnAgentCreated /Npc/HMTauDaxArcherAgent45": kind "HMTauDaxArcher"); the
// drop tables name enemies as the game shows them ("Anarch Arcus"). The wiki's enemy records join the two: their
// internal names end in the type ("/Lotus/Types/Enemies/Tau/Dax/TauDaxArcher/AnarchTauDaxArcherAgent").
// (2026-12-12, the owner's Tau high moon runs) The log's types are often a variant of the wiki's ("HM" for the high
// moon, "Anarch" in the wiki), so a type also matches the same family under one other leading word, and a type with an
// extra word at the end ("...ArcherLustratus", "...SwordsmanFemale") matches its base, or the base's name with that
// word when the drop tables have it ("Anarch Arcus Lustratus"). Chances are percentages per enemy killed.
'use strict';

(function (global) {
  // Creatures that are not enemies to loot: the player's companions ("CatbrowPet", their Void clones, Khora's
  // Venari "KhoraKavat"), mounts, decoys, a Warframe's summons (Brysko's hound), objectives (the defense target
  // "DefenseAgentMoving", a Kuva siphon "SurvivalKuvaExtractor") and a converted Lich or Sister ("AllyNemesis": the
  // readers rename one the log calls an ally encounter). (2026-12-12) Only pets: the Grineer's own beasts are
  // enemies ("CombatCatbrow" a Hyekka, "FortressCombatKubrow" a Kuva Drahk).
  // The Helminth Charger's Strain maggots and pods ("StrainMaggot", "PodMinion") fight for the player: the game's ally
  // counter on their creature line goes up with each one.
  const NOT_ENEMY = /VoidClone|Pet$|SiriusOrion|Sentinel|Horse|GenericDisarmed|Charm|PickupGuide|Specterball|Kavat$|Predasite|Vulpaphyla|^Brysko|Defense$|^Defense(Agent)?Moving$|KuvaExtractor$|^AllyNemesis$|^StrainMaggot$|^PodMinion$/;

  // (2026-12-12; index plan step 4b) Types the wiki's enemy data does not have yet are named in app/data/aliases.json
  // (the entries marked enemy, each with its source), read through PantheonCodex.aliasName: the Fornax Drowners' Tsc
  // types the list does not cover by rule ("Tsc" + X is "Drowner X", below), the Hokra brothers and the Kuva
  // Fortress's cameras and turrets.
  // Leading words a type carries that are not part of a name (High Moon, Fornax Drowners as Tsc is read above).
  const TYPE_PREFIX = { HM: 'High Moon', Tau: null };

  function tokens(s) { return String(s || '').match(/[A-Z]+(?![a-z])|[A-Z][a-z0-9]*|[a-z0-9]+/g) || []; }
  function typeOf(internalName) { return String(internalName || '').split('/').pop().replace(/(Agent|Avatar)$/, ''); }
  // "GrineerAutoTurretAgentRocket": the log's types sometimes carry "Agent" inside; the matcher reads them without it.
  function plainKind(k) { return String(k || '').replace(/Agent(?=[A-Z])/, ''); }
  // Of several names for one type (tileset versions: "Drekar Elite Lancer", "Elite Arid Lancer", "Elite Lancer"), the
  // one whose words every other has: the plain name. None: all of them.
  function plainName(names) {
    if (!names || names.length < 2) return names;
    const words = n => n.toLowerCase().split(/\s+/);
    const base = names.filter(n => names.every(o => words(n).every(w => words(o).includes(w)))).sort((a, b) => a.length - b.length)[0];
    return base ? [base] : names;
  }
  function nameKey(n) { return String(n || '').replace(/\s*\(Level[^)]*\)\s*$/, '').trim().toLowerCase(); }

  // { type (lower case) -> [names] } from the wiki's enemy records.
  function typeIndex(wikiEnemies) {
    const by = new Map();
    for (const [key, rec] of Object.entries(wikiEnemies || {})) {
      const g = (rec && rec.General) || {};
      if (!g.InternalName) continue;
      const t = typeOf(g.InternalName).toLowerCase();
      if (!by.has(t)) by.set(t, []);
      const n = g.Name || key;
      if (!by.get(t).includes(n)) by.get(t).push(n);
    }
    return by;
  }

  // { enemy name (lower case) -> { name, drops: [{ item, chance, table }] } } from the drop tables: the drop index
  // (PantheonDrops.buildDropIndex, a Map: DE's own tables first), or WFCD's all.json as it comes.
  // (2026-12-27) The pages hand over the index. Read from the copy, an enemy's page left out what Metis and "Where to get
  // it" told from DE's tables: a boss's sigil and gems (sigilByAvatar), and the relics some enemies drop.
  function dropTable(all) {
    const by = new Map();
    const add = (enemy, item, chance, table) => {
      const k = nameKey(enemy);
      if (!k || !item || !(chance > 0)) return;
      if (!by.has(k)) by.set(k, { name: String(enemy).replace(/\s*\(Level[^)]*\)\s*$/, '').trim(), drops: new Map() });
      const d = by.get(k).drops, was = d.get(item);
      if (!was || was.chance < chance) d.set(item, { item, chance, table });
    };
    if (all instanceof Map) {
      for (const e of all.values()) for (const s of e.sources) if (s.kind === 'Enemy') add(s.where, e.name, Number(s.chance) || 0, '');
      for (const v of by.values()) v.drops = [...v.drops.values()];
      return by;
    }
    for (const m of (all && all.modLocations) || []) for (const e of m.enemies || []) add(e.enemyName, m.modName, (Number(e.enemyModDropChance) || 0) * (Number(e.chance) || 0) / 100, 'mod');
    for (const b of (all && all.blueprintLocations) || []) for (const e of b.enemies || []) add(e.enemyName, b.itemName || b.blueprintName, (Number(e.enemyItemDropChance || e.enemyBlueprintDropChance) || 100) * (Number(e.chance) || 0) / 100, 'item');
    for (const t of ['resourceByAvatar', 'additionalItemByAvatar']) for (const m of (all && all[t]) || []) for (const r of m.items || []) add(m.source, r.item || r.itemName, Number(r.chance) || 0, t === 'resourceByAvatar' ? 'resource' : 'item');
    for (const v of by.values()) v.drops = [...v.drops.values()];
    return by;
  }

  function sameDrops(a, b) {
    if (a.drops.length !== b.drops.length) return false;
    const m = new Map(a.drops.map(d => [d.item, d.chance]));
    return b.drops.every(d => m.get(d.item) === d.chance);
  }

  // A matcher: kind -> { name, names, how, variant } or null. how: 'type' (the wiki's own type), 'family' (the same
  // family under another leading word), 'base' (an extra word at the end), 'word' (only the last word matched a name
  // in the drop tables, and every such name drops the same things).
  function matcher(wikiEnemies, all) {
    const types = typeIndex(wikiEnemies), table = dropTable(all);
    const typeKeys = [...types.keys()];
    const one = names => names && names.length ? names : null;
    const direct = k => {
      const lk = k.toLowerCase();
      if (types.has(lk)) return { names: types.get(lk), how: 'type' };
      const t = tokens(k);
      for (let i = 1; t.length - i >= 2; i++) {
        const tail = t.slice(i).join('').toLowerCase();
        const hits = typeKeys.filter(w => w.endsWith(tail) && tokens(w.slice(0, w.length - tail.length)).length === 1);
        const names = [...new Set(hits.flatMap(w => types.get(w)))];
        if (names.length) return { names, how: 'family', variant: t.slice(0, i).join('') };
      }
      return null;
    };
    const cache = new Map();
    const identifyFn = function identify(kindIn) {
      if (cache.has(kindIn)) return cache.get(kindIn);
      const kind = String(kindIn).startsWith('name:') ? kindIn : plainKind(kindIn);
      // 'name:Hokra-Ruuv': a boss the log names (Heimdall's boss list), looked up in the drop tables by name.
      if (String(kind).startsWith('name:')) {
        const want = nameKey(kind.slice(5)).replace(/[^a-z0-9]/g, '');
        const hit = [...table.values()].find(e => nameKey(e.name).replace(/[^a-z0-9]/g, '') === want);
        const out = hit ? { name: hit.name, names: [hit.name], how: 'name', drops: hit.drops } : null;
        cache.set(kindIn, out);
        return out;
      }
      const named = n => { const hit = table.get(nameKey(n)); return { names: [hit ? hit.name : n], drops: hit ? hit.drops : [] }; };
      let r = null;
      const alias = typeof PantheonCodex !== 'undefined' ? PantheonCodex.aliasName(kind) : null;
      if (alias) r = Object.assign(named(alias), { how: 'alias' });
      // A Kuva Lich ("KuvaLichFemaleA"): what it gives comes from Mercy or its vanquishing, not a drop table.
      if (!r && /^KuvaLich/.test(kind)) r = { names: ['Kuva Lich'], how: 'alias', drops: [] };
      if (!r) r = direct(kind);
      if (!r && /^Tsc[A-Z]/.test(kind)) r = Object.assign(named('Drowner ' + tokens(kind.slice(3)).join(' ')), { how: 'drowner' });
      if (!r) {
        const t = tokens(kind);
        for (let cut = 1; !r && t.length - cut >= 2; cut++) {
          const base = direct(t.slice(0, t.length - cut).join(''));
          if (!base) continue;
          const extra = t.slice(t.length - cut).join(' ');
          const withExtra = base.names.map(n => n + ' ' + extra).filter(n => table.has(nameKey(n)));
          r = withExtra.length ? { names: withExtra, how: 'base', variant: base.variant } : { names: base.names, how: 'base', variant: [base.variant, extra].filter(Boolean).join(', ') };
        }
      }
      if (!r && !/^Tsc[A-Z]/.test(kind)) {
        const last = tokens(kind).pop();
        const hits = last && last.length > 3 ? [...table.values()].filter(e => nameKey(e.name).split(' ').pop() === last.toLowerCase()) : [];
        if (hits.length && hits.every(h => sameDrops(h, hits[0]))) r = { names: hits.map(h => h.name), how: 'word' };
      }
      // Not named anywhere yet: a name read from the type's own words ("HMTauDaxHammerLeap": "Dax Hammer Leap", High Moon).
      if (!r) {
        const t = tokens(kind), where = [];
        while (t.length > 1 && t[0] in TYPE_PREFIX) { const p = t.shift(); if (TYPE_PREFIX[p]) where.push(TYPE_PREFIX[p]); }
        r = { names: [t.join(' ')], how: 'words', variant: where.join(', ') || null, drops: [] };
      }
      r.names = plainName(r.names);
      const out = Object.assign({ name: r.names.join(' or '), drops: r.drops || (table.get(nameKey(r.names[0])) || { drops: [] }).drops }, r);
      cache.set(kindIn, out);
      return out;
    };
    // A name the game wrote, looked up in the drop tables: { name, drops } or null.
    identifyFn.byName = n => table.get(nameKey(n)) || null;
    return identifyFn;
  }

  // The mission's creatures ([{ kind, count }]) as enemies and what they can drop. Returns { enemies: [{ kind, count,
  // name, how, variant, drops }], others: [{ kind, count }] (companions and mounts), items: [{ item, chance (the best
  // per kill), expected (if every one were killed), atLeastOne (0-1), from: [names] }] lowest chance first }.
  // (2026-12-12) info: { kind -> { name, eximus, levelMin, levelMax } }, what a Defense mission's wave script wrote
  // as it queued each one ("Next spawn (...): L131 Elite Lancer EXIMUS"): the game's own name comes first, its drops
  // from the drop tables by that name when they have it.
  function expectDrops(creatures, identify, info, lookup) {
    const enemies = [], others = [];
    for (const c of creatures || []) {
      if (!c || !c.kind || !(c.count > 0)) continue;
      if (NOT_ENEMY.test(c.kind) || NOT_ENEMY.test(plainKind(c.kind))) { others.push({ kind: c.kind, count: c.count }); continue; }
      let m = identify ? identify(c.kind) : null;
      const gi = info && info[c.kind];
      if (gi && gi.name) {
        const byName = lookup ? lookup(gi.name) : null;
        m = { name: gi.name, how: 'game', variant: null, drops: byName && byName.drops.length ? byName.drops : (m ? m.drops : []) };
      }
      const e = Object.assign({ kind: c.kind, count: c.count }, m ? { name: m.name, how: m.how, variant: m.variant || null, drops: m.drops } : { name: null, how: null, variant: null, drops: [] });
      if (gi) { e.eximus = gi.eximus || 0; e.levelMin = gi.levelMin || null; e.levelMax = gi.levelMax || null; }
      enemies.push(e);
    }
    const items = new Map();
    for (const e of enemies) {
      for (const d of e.drops) {
        if (!items.has(d.item)) items.set(d.item, { item: d.item, table: d.table, chance: 0, expected: 0, none: 1, from: [] });
        const it = items.get(d.item), p = d.chance / 100;
        it.chance = Math.max(it.chance, d.chance);
        it.expected += e.count * p;
        it.none *= Math.pow(1 - p, e.count);
        if (!it.from.includes(e.name)) it.from.push(e.name);
      }
    }
    const list = [...items.values()].map(it => ({ item: it.item, table: it.table, chance: it.chance, expected: it.expected, atLeastOne: 1 - it.none, from: it.from }));
    list.sort((a, b) => a.chance - b.chance || a.item.localeCompare(b.item));
    return { enemies, others, items: list };
  }

  // (Index plan step 8, 2026-12-19) What one enemy can drop, by the name its item page carries: the same drop tables
  // and the same name rule Lachesis's mission enemies use (matcher's byName), most likely first. identify: a matcher.
  // Returns [{ item, chance (per kill, %), table ('mod', 'item', 'resource') }]; [] for an enemy the tables lack.
  function dropsFor(identify, name) {
    const hit = identify && typeof identify.byName === 'function' ? identify.byName(name) || identify.byName(String(name || '').replace(/^(Arid|Frontier|Kuva|Corrupted|Eximus) /, '')) : null;
    return hit ? hit.drops.slice().sort((a, b) => b.chance - a.chance || a.item.localeCompare(b.item)) : [];
  }

  const api = { matcher, expectDrops, dropsFor, dropTable, typeIndex, tokens, plainKind, plainName, NOT_ENEMY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonEnemies = api;
})(typeof window !== 'undefined' ? window : globalThis);
