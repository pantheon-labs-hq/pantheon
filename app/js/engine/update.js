// Pantheon engine: getting through a game update (pure functions, no file or network access).
// What it is for: after the game data on this PC changes, say plainly what Pantheon does not understand yet and what
// may now be out of date, instead of showing old or missing numbers as if they were sure. It answers five questions:
//   newKinds        which kinds of thing are new (a kind of weapon, a kind of mod, a place, a faction, a mission type)
//   damage          which damage Pantheon has no name for (a new slot in DE's list, a new colour tag in mod text)
//   handled         how well Pantheon reads each thing the update added (mods, arcanes, weapons, Warframes)
//   abilityChanges  which abilities and passives the game now words differently (how a rework shows on day one),
//   stale           and which of those Pantheon has hand-written maths for, written from the old words
//   buildsMoved     which of your builds give other numbers with the new game data than with the old
// Input: DE's export files of two game versions ({ ExportWeapons: {...}, ... }; the helper keeps the previous one),
// the wiki snapshot tables, and the engine's own readers, handed in by the page. It sends nothing.
// What it refuses: to call something "fine" that it did not check. Every answer carries what was looked at.
'use strict';

(function (global) {
  const listsOf = json => Object.values(json || {}).filter(Array.isArray);
  const entriesOf = json => [].concat(...listsOf(json)).filter(e => e && typeof e === 'object');
  const idOf = e => e.uniqueName || e.abilityUniqueName || '';
  const nameOf = e => e.name || e.abilityName || String(idOf(e)).split('/').pop() || '';
  const text = v => String(v == null ? '' : v).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

  // ---------- 1. New kinds of thing ----------
  // A field whose value decides where Pantheon files an entry or what it calls it. `effect`: what a player sees
  // while Pantheon has no rule for the new value. `known`: the option that holds the values Pantheon has a name for.
  const KIND_FIELDS = [
    { file: 'ExportWeapons', field: 'productCategory', what: 'kind of weapon', effect: 'Mímir lists these under "Other", and no build page offers them yet.' },
    { file: 'ExportWarframes', field: 'productCategory', what: 'kind of Warframe or vehicle', effect: 'Mímir lists these under "Other", and no build page offers them yet.' },
    { file: 'ExportSentinels', field: 'productCategory', what: 'kind of companion', effect: 'The Companion tab does not offer these yet.' },
    { file: 'ExportUpgrades', field: 'type', what: 'kind of mod', effect: 'Mods of this kind are offered on no build page until the kind is added.' },
    { file: 'ExportRegions', field: 'systemName', what: 'place on the Star Chart', known: 'places', effect: 'Its missions are listed by name. Pantheon does not know the place yet, so in the news a mission there that shares its name with an item may be linked to the item.' },
    { file: 'ExportRegions', field: 'factionIndex', what: 'faction on the Star Chart', known: 'factions', effect: 'Missions there show no faction, and Athena has no enemy of it to measure against.' },
    { file: 'ExportRegions', field: 'missionIndex', what: 'kind of mission', known: 'missions', effect: 'Missions of this kind show no mission type.' }
  ];
  const valuesOf = (json, field) => {
    const map = new Map();
    for (const e of entriesOf(json)) {
      const v = e[field];
      if (v == null || v === '') continue;
      const key = String(v);
      if (!map.has(key)) map.set(key, { value: v, count: 0, examples: [] });
      const row = map.get(key); row.count++;
      if (row.examples.length < 4) row.examples.push(nameOf(e));
    }
    return map;
  };
  const isNamed = (known, value) => !known ? null : Array.isArray(known) ? known.map(String).includes(String(value)) : known instanceof Set ? known.has(value) || known.has(String(value)) : Object.prototype.hasOwnProperty.call(known, String(value));
  // before: the previous game version's files (or null when none is kept); after: the current ones.
  // opts: { places, factions, missions }: what Pantheon has a name for (a list, a Set, or an object keyed by the value).
  // Returns [{ what, file, field, value, count, examples, effect, isNew, named }]. isNew: no entry of the previous
  // version had this value (null when there is no previous version). named: Pantheon has a name for it (null when the
  // field has no list of names).
  function newKinds(before, after, opts) {
    const out = [];
    for (const k of KIND_FIELDS) {
      if (!after || !after[k.file]) continue;
      const now = valuesOf(after[k.file], k.field), old = before && before[k.file] ? valuesOf(before[k.file], k.field) : null;
      const known = k.known && opts ? opts[k.known] : null;
      for (const row of now.values()) {
        const isNew = old ? !old.has(String(row.value)) : null, named = isNamed(known, row.value);
        // Worth a line: new since the last version, or (with no version to compare with) something Pantheon has no name for.
        if (isNew === true ? named !== true : (isNew === null && named === false)) {
          out.push({ what: k.what, file: k.file, field: k.field, value: row.value, count: row.count, examples: row.examples, effect: k.effect, isNew, named });
        }
      }
    }
    return out.sort((a, b) => a.what.localeCompare(b.what) || b.count - a.count);
  }

  // ---------- 2. Damage Pantheon has no name for ----------
  // files: the current game files. D: PantheonDamage. tags: the colour tags Pantheon's mod reader knows
  // (PantheonWeapon.DT_TAG). Returns { slots: [{ id, name, slots: [{ index, type, value }] }],
  //   tags: [{ tag, count, examples }] }: weapons with damage in a slot past the named ones, and colour tags in the
  // text of mods and arcanes that stand for a damage type the reader does not know.
  function damage(files, D, tags) {
    const slots = [], byTag = new Map();
    for (const w of entriesOf(files && files.ExportWeapons)) {
      const found = D && D.unknownSlots ? D.unknownSlots(w.damagePerShot) : [];
      if (found.length) slots.push({ id: idOf(w), name: nameOf(w), slots: found });
    }
    const knownTags = tags || {};
    for (const key of ['ExportUpgrades', 'ExportRelicArcane']) {
      for (const m of entriesOf(files && files[key])) {
        if (!Array.isArray(m.levelStats) || !m.levelStats.length) continue;
        const last = m.levelStats[m.levelStats.length - 1] || {};
        const seen = new Set();
        for (const line of [].concat(last.stats || [])) for (const hit of String(line).matchAll(/<DT_([A-Z_]+?)_COLOR>/g)) {
          if (Object.prototype.hasOwnProperty.call(knownTags, hit[1]) || seen.has(hit[1])) continue;
          seen.add(hit[1]);
          if (!byTag.has(hit[1])) byTag.set(hit[1], { tag: hit[1], count: 0, examples: [] });
          const row = byTag.get(hit[1]); row.count++;
          if (row.examples.length < 6 && !row.examples.includes(nameOf(m))) row.examples.push(nameOf(m));
        }
      }
    }
    return { slots: slots.sort((a, b) => a.name.localeCompare(b.name)), tags: [...byTag.values()].sort((a, b) => b.count - a.count) };
  }

  // ---------- 3. How well Pantheon reads what the update added ----------
  const WEAPON_MOD_KINDS = ['PRIMARY', 'SECONDARY', 'MELEE', 'ARCH-GUN', 'ARCH-MELEE'];
  const realMod = m => m && m.name && Array.isArray(m.levelStats) && m.levelStats.length && !/\/Randomized\/|\/PvPMods\//.test(m.uniqueName || '');
  // added: { ExportWeapons: [{ id, name }], ... } (PantheonGameData.diffFile's `added` lists by file); files: the
  // current game files; tools: { auditMods (PantheonWeapon.auditMods), reviewAll (PantheonNeeds.reviewAll),
  //   unknownSlots (PantheonDamage.unknownSlots), wiki ({ weaponAttacks, weaponSlots, weaponMelee, abilities }),
  //   rules (PantheonAbilities.RULES) }. Any tool left out is said to be "not checked", never assumed fine.
  // Returns { mods, arcanes, weapons, frames, other }:
  //   mods / arcanes  { total, read: { verdict: count } or null, cannotRead: [{ key, count, mods }], otherKinds (mods the
  //                     weapon reader does not cover: Warframe, companion and the rest), conditions: { notUnderstood: [names] } or null }
  //   weapons         [{ id, name, category, unknownDamage: [types], wiki: { attacks, slots, melee } }]
  //   frames          [{ id, name, inTable, abilities: [{ name, inTable, hasRule }] }]
  //   other           [[category or file, count]]
  function handled(added, files, tools) {
    const t = tools || {}, byId = new Map();
    for (const [key, json] of Object.entries(files || {})) for (const e of entriesOf(json)) if (idOf(e)) byId.set(key + '|' + idOf(e), e);
    const pick = key => ((added && added[key]) || []).map(a => byId.get(key + '|' + a.id)).filter(Boolean);
    const out = { mods: null, arcanes: null, weapons: [], frames: [], other: [] };

    const readMany = (list, kind) => {
      const row = { total: list.length, read: null, cannotRead: [], otherKinds: 0, conditions: null };
      if (!list.length) return row;
      const mine = kind === 'mod' ? list.filter(m => WEAPON_MOD_KINDS.includes(m.type)) : list;
      row.otherKinds = list.length - mine.length;
      if (t.auditMods && mine.length) { try { const au = t.auditMods(mine, kind); row.read = au.verdicts; row.cannotRead = au.unknown.map(u => ({ key: u.key, count: u.count, mods: u.mods.slice(0, 6) })); } catch (e) { row.read = null; } }
      if (t.reviewAll) { try { const rv = t.reviewAll(list); row.conditions = { total: rv.total, plain: rv.plain, checked: rv.checked, always: rv.always, squad: rv.squad, notUnderstood: rv.notUnderstood.slice() }; } catch (e) { row.conditions = null; } }
      return row;
    };
    out.mods = readMany(pick('ExportUpgrades').filter(realMod), 'mod');
    out.arcanes = readMany(pick('ExportRelicArcane').filter(a => a && a.name && Array.isArray(a.levelStats) && a.levelStats.length), 'arcane');

    const w = t.wiki || null;
    for (const e of pick('ExportWeapons')) {
      const id = idOf(e);
      out.weapons.push({ id, name: nameOf(e), category: e.productCategory || '', unknownDamage: t.unknownSlots ? t.unknownSlots(e.damagePerShot).map(u => u.type) : [],
        wiki: w ? { attacks: !!(w.weaponAttacks && w.weaponAttacks[id]), slots: !!(w.weaponSlots && w.weaponSlots[id]), melee: e.productCategory === 'Melee' ? !!(w.weaponMelee && w.weaponMelee[id]) : null } : null });
    }
    const table = w && w.abilities ? w.abilities : null;
    for (const e of pick('ExportWarframes')) {
      if (!e.productCategory) continue;   // (the Helminth ability list shares the file)
      const f = table && table.frames ? table.frames[nameOf(e)] : null;
      const abilities = (Array.isArray(e.abilities) ? e.abilities : []).map(a => {
        const n = a.abilityName || '';
        return { name: n, inTable: !!(table && table.abilities && table.abilities[n]), hasRule: !!(t.rules && t.rules[n]) };
      });
      out.frames.push({ id: idOf(e), name: nameOf(e), category: e.productCategory, inTable: table ? !!f : null, abilities });
    }
    const counted = new Set(['ExportUpgrades', 'ExportRelicArcane', 'ExportWeapons', 'ExportWarframes']);
    for (const [key, list] of Object.entries(added || {})) if (!counted.has(key) && list && list.length) out.other.push([key, list.length]);
    out.other.sort((a, b) => b[1] - a[1]);
    return out;
  }

  // ---------- 4. Abilities and passives the game words differently ----------
  // before, after: ExportWarframes of the two versions. Returns [{ frame, ability, id, kind, from, to }], kind one of
  //   'text' (the ability's description changed), 'renamed', 'added', 'removed', 'passive' (the Warframe's passive text
  //   changed; ability is ''). Only Warframes both versions hold are compared; a new Warframe is in `handled`.
  function abilityChanges(before, after) {
    const suits = json => { const m = new Map(); for (const e of entriesOf(json)) if (e.uniqueName && e.productCategory) m.set(e.uniqueName, e); return m; };
    const old = suits(before), now = suits(after), out = [];
    for (const [id, f] of now) {
      const o = old.get(id);
      if (!o) continue;
      const frame = nameOf(f);
      if (text(o.passiveDescription) !== text(f.passiveDescription) && (o.passiveDescription || f.passiveDescription)) out.push({ frame, ability: '', id, kind: 'passive', from: text(o.passiveDescription), to: text(f.passiveDescription) });
      const oa = new Map((Array.isArray(o.abilities) ? o.abilities : []).map(a => [a.abilityUniqueName, a]));
      const na = new Map((Array.isArray(f.abilities) ? f.abilities : []).map(a => [a.abilityUniqueName, a]));
      for (const [aid, a] of na) {
        const b = oa.get(aid);
        if (!b) { out.push({ frame, ability: a.abilityName || '', id: aid, kind: 'added', from: '', to: text(a.description) }); continue; }
        if ((b.abilityName || '') !== (a.abilityName || '')) out.push({ frame, ability: a.abilityName || '', id: aid, kind: 'renamed', from: b.abilityName || '', to: a.abilityName || '' });
        if (text(b.description) !== text(a.description)) out.push({ frame, ability: a.abilityName || '', id: aid, kind: 'text', from: text(b.description), to: text(a.description) });
      }
      for (const [aid, b] of oa) if (!na.has(aid)) out.push({ frame, ability: b.abilityName || '', id: aid, kind: 'removed', from: text(b.description), to: '' });
    }
    return out.sort((a, b) => a.frame.localeCompare(b.frame) || a.ability.localeCompare(b.ability));
  }

  // (s57) Mods, arcanes and weapons whose own words the update changed: [{ item, id, kind: 'item', file, from, to }].
  // A mod or arcane's words are its description and the lines of its top rank; a weapon's its description.
  function itemChanges(before, after) {
    const out = [];
    const words = e => text([e.description || '', ...(Array.isArray(e.levelStats) && e.levelStats.length ? (e.levelStats[e.levelStats.length - 1].stats || []) : [])].join(' '));
    for (const key of ['ExportUpgrades', 'ExportRelicArcane', 'ExportWeapons']) {
      if (!before || !after || !before[key] || !after[key]) continue;
      const old = new Map();
      for (const e of entriesOf(before[key])) if (e.uniqueName) old.set(e.uniqueName, e);
      for (const e of entriesOf(after[key])) {
        const o = e.uniqueName ? old.get(e.uniqueName) : null;
        if (!o) continue;
        const a = words(o), b = words(e);
        if (a !== b && (a || b)) out.push({ item: nameOf(e), id: e.uniqueName, kind: 'item', file: key, from: a, to: b });
      }
    }
    return out.sort((x, y) => x.item.localeCompare(y.item));
  }
  // Whether the wiki changed one of its tables since it was last read in (app/data/wiki/changes.json `tables`): the
  // status rules are written from the damage-type table, so a change there means they may be out of date.
  function tableStale(changesFile, table) {
    const t = changesFile && changesFile.tables ? changesFile.tables[table] : null;
    if (!t || typeof t !== 'object') return false;
    return ['gained', 'lost', 'changed', 'added', 'removed'].some(k => Number(t[k]) > 0 || (Array.isArray(t[k]) && t[k].length > 0));
  }

  // ---------- 5. What Pantheon wrote by hand ----------
  // The things whose maths or wording a person wrote from the wiki's or the game's words as they were, by the name
  // they hang on. reg: { rules (PantheonAbilities.RULES), buffs (PantheonLoadout.BUFF_RULES), kit (PantheonSustainKit),
  //   passives (PantheonWeapon.FRAME_PASSIVES), invisible (PantheonNeeds.INVISIBLE_ABILITIES) }.
  // Returns { abilities: Map(name -> [part]), frames: Map(frame name -> [part]) }; a part is a few plain words.
  function ruleBook(reg) {
    const r = reg || {}, abilities = new Map(), frames = new Map();
    const add = (map, name, part) => { if (!name) return; const k = String(name); if (!map.has(k)) map.set(k, []); if (!map.get(k).includes(part)) map.get(k).push(part); };
    for (const name of Object.keys(r.rules || {})) add(abilities, name, 'its numbers on the ability pages');
    for (const name of Object.keys(r.buffs || {})) add(abilities, name, 'how its buff counts on a weapon');
    for (const item of Array.isArray(r.kit) ? r.kit : []) {
      const m = (item && item.match) || {};
      if (m.kind === 'ability' || m.kind === 'helminth') add(abilities, m.name, 'the energy, health or shields it gives');
      if (m.kind === 'passive') add(frames, m.frame || m.name, 'the energy, health or shields its passive gives');
    }
    // (PantheonWeapon.FRAME_PASSIVES: { key: { frames: [names], ... } })
    for (const p of Object.values(r.passives || {})) for (const name of (p && Array.isArray(p.frames) ? p.frames : [])) add(frames, name, 'what its passive adds to a weapon');
    for (const name of Array.isArray(r.invisible) ? r.invisible : r.invisible instanceof Set ? [...r.invisible] : Object.keys(r.invisible || {})) add(abilities, name, 'that it makes you invisible (for mods that need it)');
    // (s57) Arcane Impetus's rules (PantheonAbilities.IMPETUS, from its wiki page): the arcane itself, the abilities it
    // names, and the companion mods that give it stacks.
    const items = new Map(), prefixes = new Map();
    const imp = r.impetus || null;
    if (imp) {
      add(items, 'Arcane Impetus', 'its stacks on the Warframe bench');
      for (const name of (imp.noStack || []).concat(imp.everyKind || [])) add(abilities, name, 'how it counts for Arcane Impetus');
      for (const name of (imp.companionMods || []).concat(imp.bondCarriers || [])) add(items, name, 'how it counts for Arcane Impetus');
    }
    // The Syndicate weapons' radial effects (PantheonAbilities.SYNDICATE_WEAPONS: name prefix -> effect).
    for (const prefix of Object.keys(r.syndicate || {})) add(prefixes, prefix, 'its Syndicate radial effect');
    return { abilities, frames, items, prefixes };
  }
  const baseFrame = name => String(name || '').split(' ').filter(w => w !== 'Prime' && w !== 'Umbra').join(' ');

  // The changes Pantheon has hand-written work for: [{ frame, ability, kind, parts, from, to }]. A renamed or removed
  // ability is looked up under its old name, since that is the name the hand-written work hangs on.
  function stale(changes, book) {
    const out = [], seen = new Set();
    for (const c of changes || []) {
      let parts = [];
      if (c.kind === 'passive') parts = (book.frames.get(c.frame) || book.frames.get(baseFrame(c.frame)) || []);
      else if (c.kind === 'item') {
        // (s57) a mod, arcane or weapon: by its name, or a weapon by the Syndicate prefix its name starts with
        parts = (book.items && book.items.get(c.item)) || [];
        if (!parts.length && book.prefixes) for (const [prefix, p] of book.prefixes) if (String(c.item).split(' ')[0] === prefix) parts = p;
      }
      else parts = book.abilities.get(c.kind === 'renamed' ? c.from : c.ability) || [];
      if (!parts.length) continue;
      const key = c.kind + '|' + (c.kind === 'item' ? c.item : c.ability || baseFrame(c.frame));
      if (seen.has(key)) continue;   // a Prime and its plain Warframe share their abilities
      seen.add(key);
      out.push({ frame: c.frame, ability: c.ability, item: c.item || '', kind: c.kind, parts: parts.slice(), from: c.from, to: c.to });
    }
    return out;
  }
  // The same from the wiki's side: changesFile is app/data/wiki/changes.json (tools/data/compare_wiki_tables.py), whose
  // `abilities` holds every ability whose numbers the wiki changed since Pantheon's hand-written work was last gone
  // over: { name: { at, changes: [text] } }. Returns [{ ability, at, changes, parts }]; parts is empty when Pantheon has
  // no hand-written work for it (its numbers come straight from the table, so they are current).
  function wikiStale(changesFile, book) {
    const out = [];
    for (const [name, c] of Object.entries((changesFile && changesFile.abilities) || {})) {
      out.push({ ability: name, at: Number(c && c.at) || 0, changes: ((c && c.changes) || []).slice(), parts: (book && book.abilities.get(name) || []).slice() });
    }
    return out.sort((a, b) => (b.parts.length ? 1 : 0) - (a.parts.length ? 1 : 0) || a.ability.localeCompare(b.ability));
  }
  // One ability's warning for a page, or '' when nothing says it changed: staleList is stale()'s answer, wikiList
  // wikiStale()'s.
  function warningFor(name, staleList, wikiList) {
    const item = (staleList || []).find(s => s.kind === 'item' && s.item === name);
    if (item) return 'The last game update changed this item\'s description. Pantheon\'s own rules for ' + item.parts.join(' and ') + ' were written before that, so they may be out of date.';
    const g = (staleList || []).find(s => s.ability === name || (s.kind === 'renamed' && s.from === name));
    const w = (wikiList || []).find(s => s.ability === name && s.parts.length);
    if (!g && !w) return '';
    const why = g && w ? 'The game and the wiki both changed this ability' : g ? (g.kind === 'removed' ? 'The last game update took this ability out' : g.kind === 'renamed' ? 'The last game update renamed this ability' : 'The last game update changed this ability\'s description') : 'The wiki changed this ability\'s numbers';
    return why + '. Pantheon\'s own maths for it was written before that, so these numbers may be out of date.';
  }

  // ---------- 6. Builds that give other numbers now ----------
  const MOVED_FIELDS = [['burstDps', 'damage a second'], ['perShot', 'damage a hit'], ['critChance', 'critical chance'], ['critMultiplier', 'critical multiplier'],
    ['statusChance', 'status chance'], ['fireRate', 'fire rate'], ['multishot', 'multishot'], ['magazine', 'magazine'], ['reload', 'reload']];
  const indexFiles = files => {
    const m = new Map();
    for (const key of ['ExportWeapons', 'ExportUpgrades', 'ExportRelicArcane', 'ExportSentinels']) for (const e of entriesOf(files && files[key])) if (e.uniqueName && !m.has(e.uniqueName)) m.set(e.uniqueName, e);
    return m;
  };
  // list: [{ label, weapon (game id), mods: [{ id, rank } or null], exilus: { id, rank }, arcane: { id, rank },
  //   valence: { element, percent } }] (a build as Hephaestus saves it). before, after: the two versions' files.
  // compute: PantheonWeapon.computeWeapon. Each build is worked out twice, plainly (no Warframe, no conditions set),
  // once with each version's weapon and mods. Returns [{ label, weapon, state, changes: [{ field, label, from, to,
  //   change }], missing: [what the new version no longer holds] }], state one of 'moved', 'same', 'gone' (the weapon
  // or a mod is not in the new version), 'new' (not in the old one), 'problem'. Moved builds come first, largest first.
  function buildsMoved(list, before, after, compute, opts) {
    const o = opts || {}, least = o.least == null ? 0.005 : o.least;
    const A = indexFiles(before), B = indexFiles(after), out = [];
    const make = (b, idx, missing) => {
      const weapon = idx.get(b.weapon);
      if (!weapon) { missing.push('the weapon'); return null; }
      const slot = s => { if (!s || !s.id) return null; const mod = idx.get(s.id); if (!mod) { missing.push(s.name || String(s.id).split('/').pop()); return null; } return { mod, rank: Number(s.rank) || 0 }; };
      return { weapon, mods: (b.mods || []).map(slot), exilus: slot(b.exilus), arcane: slot(b.arcane), valence: b.valence || null, conditions: {} };
    };
    for (const b of list || []) {
      if (!b || !b.weapon) continue;
      const row = { label: b.label || b.name || '', weapon: b.weapon, state: 'same', changes: [], missing: [] };
      try {
        const gone = [], lacked = [];
        const now = make(b, B, gone), old = make(b, A, lacked);
        row.missing = gone;
        if (!now || gone.length) { row.state = 'gone'; out.push(row); continue; }
        if (!old || lacked.length) { row.state = 'new'; out.push(row); continue; }
        const x = compute(old), y = compute(now);
        for (const [field, label] of MOVED_FIELDS) {
          const from = Number(x[field]), to = Number(y[field]);
          if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) continue;
          const change = from ? (to - from) / Math.abs(from) : (to ? Infinity : 0);
          if (Math.abs(change) >= least) row.changes.push({ field, label, from, to, change });
        }
        const types = new Set(Object.keys(x.perType || {}).concat(Object.keys(y.perType || {})));
        for (const t of types) { const from = Number((x.perType || {})[t]) || 0, to = Number((y.perType || {})[t]) || 0; if (!from !== !to) row.changes.push({ field: 'type:' + t, label: t + ' damage', from, to, change: from ? -1 : Infinity }); }
        if (row.changes.length) row.state = 'moved';
      } catch (e) { row.state = 'problem'; row.problem = String((e && e.message) || e); }
      out.push(row);
    }
    const size = r => { const d = r.changes.find(c => c.field === 'burstDps') || r.changes[0]; return d && Number.isFinite(d.change) ? Math.abs(d.change) : r.changes.length ? 9 : 0; };
    const rank = { gone: 0, moved: 1, problem: 2, new: 3, same: 4 };
    return out.sort((a, b) => rank[a.state] - rank[b.state] || size(b) - size(a) || a.label.localeCompare(b.label));
  }
  // "+12.5%" for a change, "new" or "gone" where one side is zero.
  function changeText(c) {
    if (!c) return '';
    if (c.change === Infinity) return 'new';
    if (c.change === -1 && !c.to) return 'gone';
    const p = Math.round(c.change * 1000) / 10;
    return (p > 0 ? '+' : '') + p + '%';
  }

  // ---------- 7. One line for the whole ----------
  // parts: { kinds, damage, handled, stale, wiki, moved } (any may be missing). Returns { level ('ok' | 'look'),
  // counts: {...}, line }: how much needs a look, in one sentence.
  function summary(parts) {
    const p = parts || {}, c = {};
    c.kinds = (p.kinds || []).length;
    c.damage = p.damage ? p.damage.slots.length + p.damage.tags.length : 0;
    const h = p.handled || {};
    const cannot = r => (r && r.cannotRead ? r.cannotRead.reduce((n, u) => n + u.count, 0) : 0) + (r && r.conditions ? r.conditions.notUnderstood.length : 0);
    c.unread = cannot(h.mods) + cannot(h.arcanes);
    c.added = (h.mods ? h.mods.total : 0) + (h.arcanes ? h.arcanes.total : 0) + (h.weapons || []).length + (h.frames || []).length;
    c.stale = (p.stale || []).length + (p.wiki || []).filter(w => w.parts.length).length;
    c.moved = (p.moved || []).filter(m => m.state === 'moved' || m.state === 'gone').length;
    const bits = [];
    // (parts.haveBefore === false: no older version to compare with, so nothing is called new.)
    if (c.kinds) bits.push(c.kinds + (p.haveBefore === false ? PantheonFormat.word(c.kinds, ' kind of thing', ' kinds of thing') + ' Pantheon has no name for' : c.kinds === 1 ? ' new kind of thing' : ' new kinds of thing'));
    if (c.damage) bits.push(c.damage + PantheonFormat.word(c.damage, ' sign', ' signs') + ' of a new damage type');
    if (c.unread) bits.push(c.unread + PantheonFormat.word(c.unread, ' new mod or arcane line', ' new mod or arcane lines') + ' Pantheon cannot read');
    if (c.stale) bits.push(c.stale + PantheonFormat.word(c.stale, ' ability', ' abilities') + ' whose maths may be out of date');
    if (c.moved) bits.push(c.moved + PantheonFormat.word(c.moved, ' build', ' builds') + ' with other numbers');
    return { level: bits.length ? 'look' : 'ok', counts: c, line: bits.length ? 'To look at: ' + bits.join(', ') + '.' : 'Nothing found that Pantheon does not understand.' };
  }

  const api = { KIND_FIELDS, newKinds, damage, handled, abilityChanges, itemChanges, tableStale, ruleBook, stale, wikiStale, warningFor, buildsMoved, changeText, summary, MOVED_FIELDS, WEAPON_MOD_KINDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonUpdate = api;
})(typeof window !== 'undefined' ? window : globalThis);
