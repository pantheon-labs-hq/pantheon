// Pantheon engine: drop sources and enemy factions (pure functions, no file or network access).
// Input: WFCD's parse of DE's official drop tables (all.json), and the wiki snapshot tables.
// Chances are percentages as published; for enemy drops the two published chances are multiplied.
'use strict';

(function (global) {
  function norm(name) {
    return PantheonCodex.nameKey(name);   // (index plan step 4b: the one name key)
  }

  // Drop tables write amounts into the name: "10X Rubedo", "2X 3,000 Credits Cache", "1500 Endo".
  // The amount goes on the source; the item is linked by its bare name.
  // A trailing note in brackets ("Aegis Gale (Hildryn)", "Axi A22 Relic (Radiant)") is kept as a note.
  function splitAmount(itemName) {
    let s = String(itemName || '').trim();
    let note = null;
    const bracket = /^(.+?)\s*\(([^()]+)\)$/.exec(s);
    if (bracket) { s = bracket[1]; note = bracket[2]; }
    let m = /^(\d[\d,]*)X\s+(.+)$/i.exec(s);
    if (m) return { name: m[2], amount: Number(m[1].replace(/,/g, '')), note };
    m = /^(\d[\d,]*)\s+(Endo|Credits|Kuva|Platinum)$/i.exec(s);
    if (m) return { name: m[2], amount: Number(m[1].replace(/,/g, '')), note };
    m = /^(.+?)\s+X(\d+)(\s+Blueprint)?$/i.exec(s); // "Coprite Alloy x20 Blueprint"
    if (m) return { name: m[1] + (m[3] || ''), amount: Number(m[2]), note };
    return { name: s, amount: 1, note };
  }

  function add(index, itemName, source) {
    const parts = splitAmount(itemName);
    const key = norm(parts.name);
    if (!key) return;
    if (!index.has(key)) index.set(key, { name: parts.name, sources: [] });
    index.get(key).sources.push(Object.assign({ amount: parts.amount, note: parts.note }, source));
  }

  function rewardsOf(value) {
    // Rewards are either a list or { A: [...], B: [...], C: [...] } by rotation.
    if (Array.isArray(value)) return [[null, value]];
    if (value && typeof value === 'object') return Object.entries(value).filter(([, v]) => Array.isArray(v));
    return [];
  }

  // (2026-12-26) A mission's reward list pays one of its rows, so its chances come to 100. DE's own page has several
  // tables under some missions' names, and the community copy (all.json) puts them behind each other in one list (200,
  // 300...). A run still pays from one: 42 real Fornax runs gave 65 relics, where one draw a reward makes 63, two 127.
  // They are
  // the same list again (most of Fornax twice, Europa's Cryotic Front three times), or different ones (Lastbloom Lounge
  // To Manifold 90-Bf, Duviri's repeated rewards). Returns the different lists, each once; a list that does not part
  // cleanly into hundreds is returned as it came.
  function listsIn(rows) {
    const whole = rows.reduce((sum, r) => sum + (Number(r.chance) || 0), 0), n = Math.round(whole / 100);
    if (n < 2) return [rows];
    const lists = [];
    let list = [], sum = 0;
    for (const r of rows) {
      const c = Number(r.chance) || 0;
      // A list ends where one more row would take it further from 100 (published chances are rounded).
      if (list.length && Math.abs(sum - 100) < 1.5 && Math.abs(sum + c - 100) > Math.abs(sum - 100)) { lists.push(list); list = []; sum = 0; }
      list.push(r); sum += c;
    }
    lists.push(list);
    if (lists.length !== n || Math.abs(sum - 100) >= 1.5) return [rows];
    const seen = new Set();
    return lists.filter(l => { const k = JSON.stringify(l.map(r => [r.itemName, r.chance]).sort()); return seen.has(k) ? false : !!seen.add(k); });
  }
  // One list's rows, with the same thing listed twice in it (some relics of Hepit, Void) as one row: either gives it, so
  // the chances add up.
  function joined(rows) {
    const byName = new Map();
    for (const r of rows) {
      const had = byName.get(r.itemName);
      if (had) had.chance = Math.round((Number(had.chance) + Number(r.chance)) * 1e4) / 1e4;
      else byName.set(r.itemName, { itemName: r.itemName, chance: r.chance });
    }
    return [...byName.values()];
  }

  // Builds item name -> where it drops. Each source: { kind, where, rotation, chance }.
  function buildDropIndex(all) {
    const index = new Map();
    if (!all || typeof all !== 'object') return index;

    for (const [planet, nodes] of Object.entries(all.missionRewards || {})) {
      for (const [node, info] of Object.entries(nodes || {})) {
        for (const [rotation, list] of rewardsOf(info.rewards)) {
          // lists: how many different lists the tables have for it, when more than one: which of them a run pays is not known.
          const lists = listsIn(list), more = lists.length > 1 ? { lists: lists.length } : null;
          for (const l of lists) for (const r of joined(l)) add(index, r.itemName, Object.assign({ kind: 'Mission', where: node + ', ' + planet + (info.gameMode ? ' (' + info.gameMode + ')' : ''), rotation, chance: r.chance }, more));
        }
      }
    }
    for (const relic of all.relics || []) {
      for (const r of relic.rewards || []) add(index, r.itemName, { kind: 'Relic', where: relic.tier + ' ' + relic.relicName + ' (' + relic.state + ')', relic: relic.tier + ' ' + relic.relicName, rotation: null, chance: r.chance });
    }
    for (const t of all.transientRewards || []) {
      for (const r of t.rewards || []) add(index, r.itemName, { kind: 'Activity', where: t.objectiveName, rotation: r.rotation || null, chance: r.chance });
    }
    for (const m of all.modLocations || []) {
      for (const e of m.enemies || []) add(index, m.modName, { kind: 'Enemy', where: e.enemyName, rotation: null, chance: (Number(e.enemyModDropChance) || 0) * (Number(e.chance) || 0) / 100 });
    }
    for (const b of all.blueprintLocations || []) {
      for (const e of b.enemies || []) add(index, b.itemName || b.blueprintName, { kind: 'Enemy', where: e.enemyName, rotation: null, chance: (Number(e.enemyItemDropChance || e.enemyBlueprintDropChance) || 100) * (Number(e.chance) || 0) / 100 });
    }
    for (const r of all.sortieRewards || []) add(index, r.itemName || r.rewardName, { kind: 'Sortie', where: 'Sortie', rotation: null, chance: r.chance });
    for (const k of all.keyRewards || []) {
      for (const [rotation, list] of rewardsOf(k.rewards)) for (const r of list) add(index, r.itemName, { kind: 'Key', where: k.keyName, rotation, chance: r.chance });
    }
    for (const [tableName, table] of Object.entries(all)) {
      if (!/BountyRewards$|Rewards$/.test(tableName) || !Array.isArray(table) || /^(sortie|key|transient)/.test(tableName)) continue;
      const area = tableName.replace(/BountyRewards$|Rewards$/, '');
      for (const bounty of table) {
        for (const [rotation, list] of rewardsOf(bounty.rewards)) {
          for (const r of list) add(index, r.itemName, { kind: 'Bounty', where: area + ': ' + (bounty.bountyLevel || bounty.name || '') + (r.stage ? ', ' + r.stage : ''), rotation, chance: r.chance });
        }
      }
    }
    for (const table of [all.resourceByAvatar, all.additionalItemByAvatar]) {
      for (const m of table || []) {
        for (const r of m.items || []) add(index, r.item || r.itemName, { kind: 'Enemy', where: m.source, rotation: null, chance: Number(r.chance) || 0 });
      }
    }
    for (const [syndicate, list] of Object.entries(all.syndicates || {})) {
      for (const r of list || []) add(index, r.item, { kind: 'Syndicate', where: r.place || syndicate, rotation: null, chance: null, cost: r.standing ? r.standing + ' standing' : null });
    }
    // (s52) A vaulted relic: one that nothing in the drop tables gives any more (no mission, bounty or activity lists
    // "<its name> Relic"). Its lines say so and come after the relics that can still be had.
    const relicOpen = new Map();
    const open = name => { if (!relicOpen.has(name)) { const e = index.get(norm(name + ' Relic')); relicOpen.set(name, !!(e && e.sources.some(s => s.kind !== 'Relic'))); } return relicOpen.get(name); };
    // (s57) dropsGone keeps that it is out of the drop tables, so markOnSale can say Varzia sells it and undo that.
    for (const entry of index.values()) for (const s of entry.sources) if (s.kind === 'Relic' && s.relic && !open(s.relic)) { s.vaulted = true; s.dropsGone = true; s.plainWhere = s.where; s.where = s.where.replace(/\)$/, ', vaulted)'); }
    for (const entry of index.values()) entry.sources.sort((a, b) => (a.vaulted ? 1 : 0) - (b.vaulted ? 1 : 0) || (b.chance || 0) - (a.chance || 0));
    return index;
  }

  // (s57) The relics Varzia sells now (relicNames: "Lith S20" or "Lith S20 Relic", from the world's vault wares): a
  // relic out of the drop tables that she sells reads "Varzia sells it now" and can be had (its source's vaulted is
  // false; the thing itself is still vaulted, Prime Resurgence: vaultState); the rest read vaulted again. Called again
  // whenever her stock is read, so last week's relics go back. opts.until: when her rotation ends (ms), kept on the source.
  function markOnSale(dropIndex, relicNames, opts) {
    const until = opts && Number(opts.until) > 0 ? Number(opts.until) : null;
    if (!dropIndex) return 0;
    const sale = new Set((relicNames || []).map(n => norm(String(n || '').replace(/ Relic$/i, ''))));
    let marked = 0;
    for (const entry of dropIndex.values()) {
      let changed = false;
      for (const s of entry.sources) {
        if (!s.dropsGone) continue;
        const on = sale.has(norm(s.relic));
        if (on) marked++;
        s.varziaUntil = on ? until : null;
        if (on === !!s.varzia) continue;
        s.varzia = on; s.vaulted = !on; changed = true;
        s.where = String(s.plainWhere || s.where).replace(/\)$/, on ? ', Varzia sells it now)' : ', vaulted)');
      }
      if (changed) entry.sources.sort((a, b) => (a.vaulted ? 1 : 0) - (b.vaulted ? 1 : 0) || (b.chance || 0) - (a.chance || 0));
    }
    return marked;
  }

  function sourcesFor(dropIndex, itemName) {
    const hit = dropIndex && typeof dropIndex.get === 'function' ? dropIndex.get(norm(itemName)) : null;
    return hit && Array.isArray(hit.sources) ? hit.sources : [];
  }
  // (Index plan, the shared states, 2026-12-19) Where a thing stands with the Prime Vault, from its sources:
  //   'vaulted'    every source is a relic no table gives any more;
  //   'resurgence' the same, but Varzia sells some of those relics now (Prime Resurgence: still vaulted, back for a
  //                while; until is when her rotation ends, when known);
  //   'available'  some source still gives it (a mission, a relic still dropping);
  //   ''           no sources at all (bought, built, or a reward the tables don't cover).
  // vaultOf gives { state, until }; isVaulted is true for both vaulted states.
  function vaultState(sources) {
    const list = Array.isArray(sources) ? sources.filter(s => s && typeof s === 'object') : [];
    if (!list.length) return '';
    if (!list.every(s => s.kind === 'Relic' && (s.vaulted === true || s.varzia === true))) return 'available';
    return list.some(s => s.varzia === true) ? 'resurgence' : 'vaulted';
  }
  function vaultUntil(sources) {
    let until = null;
    for (const s of Array.isArray(sources) ? sources : []) if (s && s.varzia === true && Number(s.varziaUntil) > 0) until = Math.max(until || 0, Number(s.varziaUntil));
    return until;
  }
  function isVaulted(sources) { const v = vaultState(sources); return v === 'vaulted' || v === 'resurgence'; }
  function vaultOf(dropIndex, itemName) {
    const src = sourcesFor(dropIndex, itemName), state = vaultState(src);
    return { state, until: state === 'resurgence' ? vaultUntil(src) : null };
  }
  function vaultedOf(dropIndex, itemName) { return isVaulted(sourcesFor(dropIndex, itemName)); }

  // Drop names that match nothing in the game-data catalogue (for the data review).
  function unmatchedNames(dropIndex, catalogue) {
    // (A loop, not flatMap: Windows' own JavaScript engine has no flatMap.)
    const known = new Set();
    for (const r of catalogue) { known.add(norm(r.name)); if (r.matchName) known.add(norm(r.matchName)); }
    const out = [];
    for (const [key, entry] of dropIndex) if (!known.has(key)) out.push(entry.name);
    return out.sort((a, b) => a.localeCompare(b));
  }

  // Faction weaknesses from the wiki's damage-type table: faction -> { vulnerable[], resistant[] }.
  function factionTable(damageTypes) {
    const factions = new Map();
    const types = (damageTypes && damageTypes.Types) || {};
    for (const [typeName, t] of Object.entries(types)) {
      for (const f of t.Positives || []) { if (!factions.has(f)) factions.set(f, { vulnerable: [], resistant: [] }); factions.get(f).vulnerable.push(typeName); }
      for (const f of t.Negatives || []) { if (!factions.has(f)) factions.set(f, { vulnerable: [], resistant: [] }); factions.get(f).resistant.push(typeName); }
    }
    return factions;
  }

  // An enemy's faction as shown, and the health class its damage uses. The wiki's enemy records carry
  // "FactionDamageOverride" for enemies whose faction damage differs from their faction: Void Angels have Faction
  // "Unknown" but FactionDamageOverride "Zariman", and the damage-type table has a "Zariman" class (workshop R129).
  // Some overrides are internal game paths, not class names: those are ignored.
  function enemyFaction(rec) {
    const g = (rec && rec.General) || {};
    const f = g.Faction && !/^(Unknown|\?)$/.test(g.Faction) ? g.Faction : null;
    const o = typeof g.FactionDamageOverride === 'string' && g.FactionDamageOverride && !g.FactionDamageOverride.includes('/') ? g.FactionDamageOverride : null;
    return { display: f || o || 'Unknown', damageClass: o || f || 'Unknown', overridden: !!(o && o !== f) };
  }

  // Wiki corrections (app/data/wiki/corrections.json): { enemies: { name: { set: { "Stats.Health": n }, source } } }.
  // Returns a copy of the enemies table with the values set and a _corrections note on each corrected record.
  function applyEnemyCorrections(enemies, corrections) {
    const fixes = (corrections && corrections.enemies) || {};
    const out = Object.assign({}, enemies || {});
    for (const [name, fix] of Object.entries(fixes)) {
      const rec = out[name];
      if (!rec || !fix || !fix.set) continue;
      const copy = JSON.parse(JSON.stringify(rec));
      for (const [path, value] of Object.entries(fix.set)) {
        const [section, field] = path.split('.');
        if (!field || typeof value !== 'number') continue;
        copy[section] = copy[section] || {};
        copy[section][field] = value;
      }
      copy._corrections = { set: fix.set, was: fix.was || null, source: String(fix.source || ''), request: fix.request || null };
      out[name] = copy;
    }
    return out;
  }

  // Enemy rows for the catalogue. A name the wiki gives to several records (two "Void Angel"s, "Cannon Battery"...)
  // is shown by the record's own key instead ("Ethereal Void Angel", "Cannon Battery (Corpus)").
  function enemyRows(enemies) {
    const rows = [];
    const uses = new Map();
    for (const [name, rec] of Object.entries(enemies || {})) { const n = ((rec && rec.General) || {}).Name || name; uses.set(n, (uses.get(n) || 0) + 1); }
    for (const [name, rec] of Object.entries(enemies || {})) {
      const g = (rec && rec.General) || {};
      const shown = g.Name && uses.get(g.Name) === 1 ? g.Name : name;
      rows.push({ id: g.InternalName || ('wiki:' + name), name: shown, matchName: g.Name || name, wikiKey: name, category: 'Enemy (' + enemyFaction(rec).display + ')', file: 'wiki', list: 'enemies', entry: rec });
    }
    return rows;
  }

  const api = { buildDropIndex, markOnSale, sourcesFor, vaultState, vaultOf, isVaulted, vaultedOf, unmatchedNames, factionTable, enemyRows, enemyFaction, applyEnemyCorrections, norm, splitAmount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonDrops = api;
})(typeof window !== 'undefined' ? window : globalThis);
