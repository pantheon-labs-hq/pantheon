// Pantheon engine: the reward audit (P2.5, docs/planning/18-play-analytics.md §5). Pure functions.
// Input: DE's own drop tables (DeDrops.json, parsed by the helper from www.warframe.com/droptables: every table
// kept apart), the mission ledger's inventory changes (P2), and a name resolver from the game-data catalogue.
// For each mission (or shared snapshot window) every gained item is classed: on the node's table, an enemy
// drop, the alert's fixed reward, a common pickup, currency/standing, found only elsewhere, or on no table.
'use strict';

(function (global) {
  const ENEMY_SECTIONS = ['modByAvatar', 'blueprintByAvatar', 'resourceByAvatar', 'sigilByAvatar', 'additionalItemByAvatar', 'relicByAvatar'];
  const SECTION_LABEL = {
    missionRewards: 'Mission', relicRewards: 'Relic', keyRewards: 'Key', transientRewards: 'Activity', sortieRewards: 'Sortie',
    cetusRewards: 'Cetus bounty', solarisRewards: 'Orb Vallis bounty', deimosRewards: 'Cambion Drift bounty', zarimanRewards: 'Zariman bounty',
    entratiLabRewards: "Albrecht's Laboratories bounty", hexRewards: 'Hex bounty', modByAvatar: 'Enemy (mod)', blueprintByAvatar: 'Enemy (blueprint/item)',
    resourceByAvatar: 'Enemy (resource)', sigilByAvatar: 'Enemy (sigil)', additionalItemByAvatar: 'Enemy (item)', relicByAvatar: 'Enemy (relic)'
  };
  // The variant tables a mission's mode adds on top of its node (DE's "Dynamic Location Rewards" titles).
  const MODE_TABLES = { nightmare: ['Nightmare Mode Rewards'] };
  // Sections that pay out for a kind of mission rather than a node: the relic opened in a fissure, the sortie or
  // Archon Hunt's reward, a bounty stage, an activity (Arbitrations, Kuva Siphon...). A gain found only in these
  // may be the mission's own reward, so it is never moved out of a mission's rewards (R146 fix).
  const BOUNTY_SECTIONS = ['cetusRewards', 'solarisRewards', 'deimosRewards', 'zarimanRewards', 'entratiLabRewards', 'hexRewards'];
  const CONTEXT_SECTIONS = ['relicRewards', 'sortieRewards', 'keyRewards', 'transientRewards'].concat(BOUNTY_SECTIONS);
  // When the mission's name, mode, rule set or reward deck says what it was, those sections count as its own
  // (a whole section is written 'section|*'). Words only: no EE.log line for these has been seen on real logs yet.
  const CONTEXT_HINTS = [
    [/fissure|void\s*t\d|voidt\d|\brelic/i, ['relicRewards|*']],
    [/sortie|archon/i, ['sortieRewards|*']],
    [/bounty|bounties|eidolon|cetus|ostron|solaris|vallis|cambion|deimos|entrati|zariman|holdfast|albrecht|\bhex\b/i, BOUNTY_SECTIONS.map(s => s + '|*')],
    [/arbitration|elitealert/i, ['transientRewards|~Arbitration']]
  ];

  const norm = s => PantheonCodex.nameKey(s);   // (index plan step 4b: the one name key)

  // R146 4a: the kinds of mission whose own rewards DE's drop tables don't list (a quest's, an invasion's, a
  // Lich or Sister's, Railjack's, a junction's, an event's). A gain on no table in such a mission is kept as the
  // mission's ('kind') instead of waiting under "Unclear where it came from". Evidence, strongest first: the
  // record's own fields (an invasion id, a quest name, the activity kind), then words in its name, mode or rule
  // set. Seen on real EE.logs: invasions (2026-11-24). Quests, Liches/Sisters, junctions, events: words or the
  // expected "quest" field only, not yet seen.
  const KIND_LABEL = { invasion: 'invasion', quest: 'quest', lich: 'Lich or Sister mission', railjack: 'Railjack mission', nightwalk: 'Nightwalk', junction: 'junction', event: 'event' };
  const KIND_WORDS = [
    ['invasion', /invasion/i],
    ['lich', /\blich|\bsister\b|sistersof|kuvalich|thrall|larvling|nemesis/i],
    ['junction', /junction/i],
    ['event', /(^|\W)event(\W|$)|^event:/i]
  ];
  function missionKind(m) {
    if (!m) return null;
    if (m.invasion) return { kind: 'invasion', label: KIND_LABEL.invasion, from: 'log' };
    if (m.quest) return { kind: 'quest', label: 'quest (' + m.quest + ')', from: 'log' };
    if (m.kind === 'quest') return { kind: 'quest', label: KIND_LABEL.quest, from: 'log' };
    // (2026-12-18) A Nightwalk, the walk between two Fornax hubs (parser 22 gives it this kind of its own).
    if (m.kind === 'nightwalk') return { kind: 'nightwalk', label: KIND_LABEL.nightwalk, from: 'log' };
    if (m.kind === 'railjack' || /^CrewBattleNode/i.test(m.node || '')) return { kind: 'railjack', label: KIND_LABEL.railjack, from: 'log' };
    const words = [m.name, m.mode, m.variant, m.rewardDeck, m.node].filter(Boolean).join(' ');
    for (const [k, re] of KIND_WORDS) if (re.test(words)) return { kind: k, label: KIND_LABEL[k], from: 'words' };
    return null;
  }
  // The items a mission is known to give whatever drops: an alert's or event's fixed reward. Only when it
  // succeeded. (An invasion's reward is not one: it comes later, by inbox; see invasionLedger.)
  function fixedItemsOf(m) {
    const out = [];
    if (!m || m.outcome !== 'succeeded') return out;
    if (m.fixedReward) for (const it of m.fixedReward.items || []) out.push(it.itemType);
    return out;
  }

  // R146 4a: invasion rewards owed and paid. How invasions pay (wiki, Invasion): three missions won for one side of
  // one invasion earn that side's reward (more runs add nothing; a run for the other side starts the count again
  // for that side), and it arrives by inbox once the invasion is decided, whoever won. So it is never the third
  // run's own gain: it lands in whatever snapshot window is open when the invasion ends. Each run also pays 1,000
  // credits more than the last for that side (up to 10,000), in the run's own credits.
  // Returns { invasions: [{ id, node, side, runs, needed: 3, earned, items, dueFrom, paidIn, paidAt }] (newest first),
  //   byWindow: Map(window key -> [{ key, itemType, count, invasionId, node }]), runOf: Map(mission id -> { run, side }) }.
  // A reward is looked for in windows that end after the third run, for up to OWED_DAYS, and taken once.
  const INVASION_RUNS = 3, OWED_DAYS = 21;
  const windowEnd = w => { const m = w.missions[0] || {}; return (m.snapshots && m.snapshots.after) || m.endedAt || m.startedAt || 0; };
  function invasionLedger(missions) {
    const byId = new Map(), runOf = new Map();
    const sorted = (missions || []).filter(m => m && m.invasion && m.invasion.id).slice().sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
    for (const m of sorted) {
      const id = m.invasion.id;
      if (!byId.has(id)) byId.set(id, { id, node: m.node || null, side: null, runs: 0, needed: INVASION_RUNS, earned: false, items: [], dueFrom: null, paidIn: null, paidAt: null });
      const r = byId.get(id);
      if (m.invasion.reward && (m.invasion.reward.items || []).length && (!r.items.length || m.invasion.side === r.side)) r.items = m.invasion.reward.items;
      if (m.outcome !== 'succeeded') continue;
      if (r.earned) { runOf.set(m.id, { run: r.runs + 1, side: m.invasion.side, extra: true }); continue; }
      if (m.invasion.side !== r.side) { r.side = m.invasion.side; r.runs = 0; if (m.invasion.reward) r.items = m.invasion.reward.items || []; }
      r.runs++;
      runOf.set(m.id, { run: r.runs, side: r.side });
      if (r.runs >= INVASION_RUNS) { r.earned = true; r.dueFrom = m.outcomeAt || m.endedAt || m.startedAt || 0; }
    }
    const byWindow = new Map();
    const owed = [...byId.values()].filter(r => r.earned && r.items.length);
    if (owed.length) {
      const wins = windowsOf(missions).slice().sort((a, b) => windowEnd(a) - windowEnd(b));
      for (const r of owed) {
        const left = new Map(r.items.map(it => [it.itemType, Number(it.count) || 1]));
        for (const w of wins) {
          const end = windowEnd(w);
          if (end <= r.dueFrom) continue;
          if (end > r.dueFrom + OWED_DAYS * 86400000) break;
          const found = [];
          for (const [key, pair] of Object.entries(w.changes || {})) {
            const path = key.slice(key.indexOf('|') + 1), want = left.get(path);
            const gain = (Number(pair && pair[1]) || 0) - (pair && pair[0] != null ? Number(pair[0]) : 0);
            if (want && gain > 0) found.push({ key, itemType: path, count: Math.min(want, gain), invasionId: r.id, node: r.node });
          }
          if (!found.length) continue;
          if (!byWindow.has(w.key)) byWindow.set(w.key, []);
          byWindow.get(w.key).push(...found);
          found.forEach(f => left.delete(f.itemType));
          if (!r.paidIn) { r.paidIn = w.key; r.paidAt = end; }
          if (!left.size) break;
        }
      }
    }
    return { invasions: [...byId.values()].sort((a, b) => (b.dueFrom || 0) - (a.dueFrom || 0)), byWindow, runOf };
  }

  // "3X Vitus Essence", "2,000 Credits Cache", "100 Endo", "Axi A1 Relic (Radiant)" -> bare name + amount.
  function splitName(raw) {
    let s = String(raw || '').trim(), amount = 1, m;
    if ((m = /^(.+?)\s*\((Intact|Exceptional|Flawless|Radiant)\)$/.exec(s))) s = m[1];
    if ((m = /^(\d[\d,]*)X\s+(.+)$/i.exec(s))) { amount = Number(m[1].replace(/,/g, '')); s = m[2]; }
    else if ((m = /^(\d[\d,]*)\s+(Endo|Credits|Kuva|Platinum)$/i.exec(s))) { amount = Number(m[1].replace(/,/g, '')); s = m[2]; }
    return { name: s, amount };
  }
  // Inventory relic names ("Lith A1 Intact") are DE's "Lith A1 Relic".
  function tableName(name) {
    const m = /^(Lith|Meso|Neo|Axi|Requiem)\s+(\S+)\s+(Intact|Exceptional|Flawless|Radiant)$/i.exec(String(name || ''));
    return m ? m[1] + ' ' + m[2] + ' Relic' : name;
  }

  // item -> every place DE lists it.
  function buildDeIndex(de) {
    const byName = new Map();
    const titles = { missionRewards: [], transientRewards: [] };
    let tables = 0;
    for (const [section, list] of Object.entries((de && de.sections) || {})) {
      for (const t of list || []) {
        tables++;
        if (titles[section]) titles[section].push(t.title);
        for (const row of t.rows || []) {
          const [rotation, stage, item, chance] = row;
          const p = splitName(item);
          const k = norm(p.name);
          if (!k) continue;
          if (!byName.has(k)) byName.set(k, []);
          byName.get(k).push({ section, title: t.title, rotation, stage, amount: p.amount, chance, tableChance: t.chance });
        }
      }
    }
    return { byName, titles, tables, lastUpdate: (de && de.lastUpdate) || null };
  }

  // The DE tables that apply to a mission: its node's tables ("Planet/Node (Type)", "(Extra)", "(Caches)"...)
  // plus the mode's tables. node = { name, planet } from the star chart.
  // Each index's mission tables by the place they are for: worked out once, not for every mission asked about.
  const TABLES_BY_PLACE = new WeakMap();
  function tablesByPlace(index) {
    const titles = index.titles.missionRewards;
    let by = TABLES_BY_PLACE.get(titles);
    if (!by || by.count !== titles.length) {
      by = { count: titles.length, places: new Map() };
      for (const t of titles) { const head = norm(t.replace(/^Event:\s*/i, '').replace(/\s*\(.*$/, '')); if (by.places.has(head)) by.places.get(head).push(t); else by.places.set(head, [t]); }
      TABLES_BY_PLACE.set(titles, by);
    }
    return by.places;
  }
  function tablesFor(index, m, node) {
    const out = new Set();
    if (node && node.name && node.planet) {
      for (const t of tablesByPlace(index).get(norm(node.planet + '/' + node.name)) || []) out.add('missionRewards|' + t);
    }
    for (const t of MODE_TABLES[m && m.variant] || []) out.add('transientRewards|' + t);
    const words = m ? [m.name, m.mode, m.variant, m.rewardDeck, m.missionType].filter(Boolean).join(' ') : '';
    for (const [re, keys] of CONTEXT_HINTS) if (re.test(words)) keys.forEach(k => out.add(k));
    return out;
  }
  // Whether a source is one of the applicable tables (exact, a whole section, or 'section|~word' in the title).
  function applies(applicable, s) {
    if (applicable.has(s.section + '|' + s.title) || applicable.has(s.section + '|*')) return true;
    for (const k of applicable) if (k.startsWith(s.section + '|~') && String(s.title).toLowerCase().includes(k.slice(s.section.length + 2).toLowerCase())) return true;
    return false;
  }

  // (2026-12-26) What was bought from vendors in a window ({ before, after }: the times of its two inventory copies),
  // from the game's log (/api/eelog: purchases [{ at, item, count, outcome }]). Returns null when nothing was, else
  // { items: Map(game id -> how many at least), cards }: the log never says for sure how many, so a count is the least;
  // cards is how many relics or Aya the relic packs held (three a pack, engine/relics.js), whose names nobody knows.
  function boughtIn(window, purchases) {
    if (!window || !window.before || !window.after) return null;
    const items = new Map();
    let cards = 0;
    for (const p of purchases || []) {
      const at = Number(p && p.at);
      if (!p || !p.item || p.outcome !== 'done' || !(at > window.before && at <= window.after)) continue;
      const n = Math.max(1, Number(p.count) || 1), id = PantheonCodex.idOf(p.item);
      if (/ProjectionPack$/.test(id)) cards += 3 * n; else items.set(id, (items.get(id) || 0) + n);
    }
    return items.size || cards ? { items, cards } : null;
  }

  // Audits one mission, or the missions sharing one snapshot window, against what they gained.
  // ctx: { missions[], changes, nameOf(key) -> { name, category } | null, nodeOf(m) -> { name, planet } | null,
  // owed: the window's invasion rewards (invasionLedger), bought: what was bought in it (boughtIn) }
  function auditWindow(index, ctx) {
    const missions = ctx.missions || [];
    const applicable = new Set();
    let anyTable = false;
    for (const m of missions) { const ts = tablesFor(index, m, ctx.nodeOf ? ctx.nodeOf(m) : null); if ([...ts].some(t => t.startsWith('missionRewards|'))) anyTable = true; ts.forEach(t => applicable.add(t)); }
    const fixed = new Set();
    for (const m of missions) fixedItemsOf(m).forEach(t => fixed.add(t));
    const kinds = missions.map(missionKind).filter(Boolean);
    // R146 4a: invasion rewards that arrived by inbox in this window (ctx.owed, from invasionLedger).
    const owed = new Map((ctx.owed || []).map(o => [o.key, o]));
    // Nightwave acts done (R147) are not items: counted with currencies and standing.
    const items = [];
    const counts = { mission: 0, enemy: 0, fixed: 0, pickup: 0, currency: 0, activity: 0, kind: 0, owed: 0, bought: 0, elsewhere: 0, unknown: 0, unnamed: 0 };
    for (const [key, pair] of Object.entries(ctx.changes || {})) {
      const change = (Number(pair && pair[1]) || 0) - (pair && pair[0] != null ? Number(pair[0]) : 0);
      if (change <= 0) continue;
      const kind = key.split('|')[0], path = key.slice(kind.length + 1);
      let verdict, where = null, rotation = null, name = null;
      if (owed.has(key)) {
        // Counted neither way: it is an invasion's battle pay, not this window's mission's.
        const o = owed.get(key), info = ctx.nameOf ? ctx.nameOf(key) : null;
        name = (info && info.name) || path.split('/').pop();
        verdict = 'owed'; where = 'invasion reward (inbox)' + (o.node && ctx.nodeOf && ctx.nodeOf({ node: o.node }) ? ': ' + ctx.nodeOf({ node: o.node }).name : '');
        counts[verdict]++;
        items.push({ key, name, change, verdict, where, rotation, owedCount: o.count });
        continue;
      }
      // Helminth secretions and its invigorations counter (s32) are not items.
      if (/^(cur:|standing\||count:|nwact\||helminth\|)/.test(key)) verdict = 'currency';
      else if (fixed.has(path)) verdict = 'fixed';
      else {
        const info = ctx.nameOf ? ctx.nameOf(key) : null;
        name = info && info.name;
        if (!name) verdict = 'unnamed';
        else {
          const srcs = index.byName.get(norm(tableName(name))) || [];
          const here = srcs.filter(s => applies(applicable, s));
          const enemy = srcs.filter(s => ENEMY_SECTIONS.includes(s.section));
          const isResource = kind === 'MiscItems' && info.category === 'Resource';
          if (here.length) { verdict = 'mission'; where = here[0].title; rotation = [...new Set(here.map(s => s.rotation).filter(Boolean))].join('/') || null; }
          else if (enemy.length) {
            verdict = 'enemy';
            const best = enemy.slice().sort((a, b) => ((b.tableChance || 100) * (b.chance || 0)) - ((a.tableChance || 100) * (a.chance || 0)))[0];
            where = best.title;
          } else if (isResource) verdict = 'pickup';
          else if (srcs.some(s => CONTEXT_SECTIONS.includes(s.section))) {
            // A relic, sortie, bounty or activity table: possibly this mission's own reward (a fissure, sortie or
            // bounty not recognised as one). Kept in the rewards, counted as neither explained nor unexplained.
            verdict = 'activity';
            const c = srcs.find(s => CONTEXT_SECTIONS.includes(s.section));
            where = (SECTION_LABEL[c.section] || c.section) + ': ' + c.title + (srcs.length > 1 ? ' (+' + (srcs.length - 1) + ' more)' : '');
          } else if (srcs.length) { verdict = 'elsewhere'; where = (SECTION_LABEL[srcs[0].section] || srcs[0].section) + ': ' + srcs[0].title + (srcs.length > 1 ? ' (+' + (srcs.length - 1) + ' more)' : ''); }
          else if (kind === 'MiscItems') verdict = 'pickup';
          else if (kinds.length) {
            // R146 4a: on no table, in a quest, invasion, Lich/Sister, Railjack, junction or event mission: kept as
            // that mission's own reward (counted, like 'activity', as neither explained nor unexplained).
            verdict = 'kind';
            where = 'may be the ' + kinds[0].label + "'s reward";
          } else verdict = 'unknown';
        }
      }
      items.push({ key, name, change, verdict, where, rotation });
    }
    markBought(items, ctx);
    for (const i of items) if (i.verdict !== 'owed') counts[i.verdict]++;
    const explained = counts.mission + counts.enemy + counts.fixed + counts.pickup;
    const considered = explained + counts.elsewhere + counts.unknown;
    const share = considered ? explained / considered : 1;
    const steelEssence = items.some(i => i.name && norm(i.name) === 'steelessence');
    const order = { elsewhere: 0, owed: 0, bought: 0, unknown: 1, activity: 2, kind: 3, unnamed: 4, mission: 5, enemy: 6, fixed: 7, pickup: 8, currency: 9 };
    items.sort((a, b) => order[a.verdict] - order[b.verdict] || b.change - a.change);
    return {
      items, counts, explained, considered, share, kinds: kinds.map(k => k.kind),
      low: considered >= 2 && share < 0.5,
      noTable: missions.length > 0 && !anyTable,
      steelPathMismatch: steelEssence && !missions.some(m => m.steelPath),
      tables: [...applicable].map(t => t.split('|').slice(1).join('|'))
    };
  }

  // (2026-12-26) The gains that were bought in the window get the verdict 'bought', counted like an invasion's reward
  // neither as explained nor as unexplained. A thing bought by name that the mission can give too keeps its own verdict
  // for what goes beyond the purchase (boughtCount: how many were bought). The relics of a relic pack have no names in
  // the log: those the mission's tables and enemies don't give are the pack's, when the packs held that many.
  const NOT_THE_MISSIONS = ['elsewhere', 'unknown', 'activity'];
  function markBought(items, ctx) {
    const b = ctx.bought;
    if (!b) return;
    for (const i of items) {
      const n = i.verdict === 'owed' || i.verdict === 'currency' ? 0 : b.items.get(PantheonCodex.idOf(i.key.slice(i.key.indexOf('|') + 1)));
      if (!n) continue;
      // The count is the least it can be: with no other place for the rest, all of it was bought.
      i.boughtCount = NOT_THE_MISSIONS.includes(i.verdict) ? i.change : Math.min(n, i.change);
      if (i.boughtCount === i.change) { i.verdict = 'bought'; i.where = 'bought'; i.rotation = null; }
    }
    if (!b.cards) return;
    // (A relic on no table at all, a vaulted one, is classed as a pickup above: every MiscItems gain is.)
    const relics = items.filter(i => { const info = (i.verdict === 'pickup' || NOT_THE_MISSIONS.includes(i.verdict)) && ctx.nameOf ? ctx.nameOf(i.key) : null; return info && info.category === 'Relic'; });
    if (relics.reduce((n, i) => n + i.change, 0) > b.cards) return;
    for (const i of relics) { i.boughtCount = i.change; i.verdict = 'bought'; i.where = 'bought in a relic pack'; }
  }

  // Every audited window of the ledger: a 'full' mission alone, each shared window once.
  function windowsOf(missions) {
    const out = [], seen = new Map();
    for (const m of missions || []) {
      if (m.confidence === 'full') out.push({ missions: [m], changes: m.changes || {}, key: m.id, snapshots: m.snapshots });
      else if (m.confidence === 'shared-window' && m.snapshots) {
        const k = m.snapshots.before + '|' + m.snapshots.after;
        if (!seen.has(k)) { const w = { missions: [], changes: m.changes || {}, key: k, snapshots: m.snapshots }; seen.set(k, w); out.push(w); }
        seen.get(k).missions.push(m);
      }
    }
    return out;
  }

  // Over the whole (filtered) ledger: explained share per mission type and the unexplained gains grouped.
  function auditLedger(index, missions, nameOf, nodeOf, purchases) {
    const byType = new Map(), unexplained = new Map(), unnamed = new Map();
    let explained = 0, considered = 0, low = 0, noTable = 0, windows = 0, spMismatch = 0;
    const inv = invasionLedger(missions);
    for (const w of windowsOf(missions)) {
      const a = auditWindow(index, { missions: w.missions, changes: w.changes, nameOf, nodeOf, owed: inv.byWindow.get(w.key), bought: boughtIn(w.snapshots, purchases) });
      windows++; explained += a.explained; considered += a.considered;
      if (a.low) low++; if (a.noTable) noTable++; if (a.steelPathMismatch) spMismatch++;
      const type = w.missions.length === 1 ? (w.missions[0].missionType || 'unknown') : 'shared window';
      if (!byType.has(type)) byType.set(type, { type, windows: 0, explained: 0, considered: 0 });
      const r = byType.get(type); r.windows++; r.explained += a.explained; r.considered += a.considered;
      for (const it of a.items) {
        if (it.verdict === 'elsewhere' || it.verdict === 'unknown') {
          const k = it.name + '|' + it.verdict;
          if (!unexplained.has(k)) unexplained.set(k, { name: it.name, verdict: it.verdict, where: it.where, times: 0, total: 0 });
          const u = unexplained.get(k); u.times++; u.total += it.change;
        } else if (it.verdict === 'unnamed') unnamed.set(it.key, (unnamed.get(it.key) || 0) + 1);
      }
    }
    return {
      windows, explained, considered, share: considered ? explained / considered : 1, low, noTable, steelPathMismatch: spMismatch,
      byType: [...byType.values()].map(r => Object.assign(r, { share: r.considered ? r.explained / r.considered : 1 })).sort((a, b) => b.windows - a.windows),
      unexplained: [...unexplained.values()].sort((a, b) => b.times - a.times || b.total - a.total),
      unnamed: [...unnamed.keys()]
    };
  }

  // R146: the ledger with every gain that DE's tables place somewhere else (verdict 'elsewhere': on no table of
  // the mission, no enemy's and no pickup, and only on other nodes' mission tables) moved out of the mission's
  // rewards. A gain also on a relic, sortie, bounty or activity table ('activity') stays: the mission may have been
  // a fissure, sortie or bounty that its record doesn't name. The snapshots
  // around a mission catch everything that happened in between (a relay, a bounty, a market), so such a gain is
  // the window's, not the mission's.
  // R146 option 3: a gain on no table at all ('unknown': crafted, bought, traded, a quest or junction reward?) is
  // neither claimed nor thrown out: it goes to `unclear`, out of the totals, until the player says where it came
  // from. R146 4a: in a quest, invasion, Lich/Sister, Railjack, junction or event mission such a gain is 'kind'
  // instead and stays in the rewards (see missionKind). calls (optional): { '<window key>|<inventory key>': 'mission' | 'elsewhere' } (the window key is
  // windowsOf's: a mission's id, or "before|after" for a shared window). A call wins over the tables, both ways.
  // purchases (optional, 2026-12-26): what was bought from vendors (boughtIn); such a gain is moved out as bought, and the
  // player isn't asked about it.
  // Returns new mission objects (the input is not changed): changes without the gains moved out or unclear,
  // notFromMission [{ key, name, change, where, called, bought }], unclear [{ key, name, change }], windowKey, and
  // changesAsRead (the changes as the snapshots gave them). Missions sharing a window share one result.
  function moveOutElsewhere(index, missions, nameOf, nodeOf, calls, purchases) {
    const byMission = new Map();
    const callOf = (w, key) => (calls && calls[w.key + '|' + key]) || null;
    const inv = invasionLedger(missions);
    for (const w of windowsOf(missions)) {
      const a = auditWindow(index, { missions: w.missions, changes: w.changes, nameOf, nodeOf, owed: inv.byWindow.get(w.key), bought: boughtIn(w.snapshots, purchases) });
      const moved = [], unclear = [];
      for (const i of a.items) {
        const call = callOf(w, i.key), item = { key: i.key, name: i.name, change: i.change };
        if (call === 'mission') continue;
        if (call === 'elsewhere') moved.push(Object.assign(item, { where: i.where, called: true }));
        else if (i.verdict === 'elsewhere') moved.push(Object.assign(item, { where: i.where, called: false }));
        else if (i.verdict === 'owed') moved.push(Object.assign(item, { change: Math.min(i.change, i.owedCount || i.change), where: i.where, called: false, invasion: true }));
        else if (i.boughtCount) moved.push(Object.assign(item, { change: i.boughtCount, where: i.where === 'bought in a relic pack' ? i.where : 'bought', called: false, bought: true }));
        else if (i.verdict === 'unknown') unclear.push(item);
      }
      const marked = a.items.some(i => callOf(w, i.key));
      if (!moved.length && !unclear.length && !marked) continue;
      const changes = Object.assign({}, w.changes);
      for (const i of moved.concat(unclear)) {
        // An invasion reward or a purchase that came with more of the same item (also dropped): only its count leaves.
        const p = changes[i.key], gain = p ? (Number(p[1]) || 0) - (p[0] != null ? Number(p[0]) : 0) : 0;
        if ((i.invasion || i.bought) && p && gain > i.change) changes[i.key] = [p[0], (Number(p[1]) || 0) - i.change]; else delete changes[i.key];
      }
      const r = { changes, notFromMission: moved, unclear, noTable: a.noTable, windowKey: w.key,
        calledMission: a.items.filter(i => callOf(w, i.key) === 'mission').map(i => ({ key: i.key, name: i.name, change: i.change })) };
      for (const m of w.missions) byMission.set(m, r);
    }
    return (missions || []).map(m => {
      const r = byMission.get(m);
      return r ? Object.assign({}, m, { changes: r.changes, notFromMission: r.notFromMission.length ? r.notFromMission : null, unclear: r.unclear.length ? r.unclear : null,
        calledMission: r.calledMission.length ? r.calledMission : null, windowKey: r.windowKey, changesAsRead: m.changes, noTable: r.noTable }) : m;
    });
  }

  // Huginn N-D: what changed between two copies of DE's drop tables (two game builds, or a re-read of the page).
  // A row is one item in one table, rotation and bounty stage. Returns { before, after (each copy's "Last Update"),
  // changes [{ kind: 'added' | 'removed' | 'changed', section, title, rotation, stage, name, amount, from, to,
  // amountFrom, tableFrom, tableTo }], tablesAdded, tablesRemoved ['section|title'] }. Chances are DE's percents;
  // tableFrom/tableTo are a by-source table's own drop chance (an enemy's "Mod Drop Chance").
  function diffDropTables(oldDe, newDe) {
    const rows = de => {
      const m = new Map();
      for (const [section, list] of Object.entries((de && de.sections) || {})) {
        for (const t of list || []) {
          for (const r of t.rows || []) {
            const [rotation, stage, item, chance] = r || [];
            const p = splitName(item);
            if (!norm(p.name)) continue;
            let key = [section, t.title, rotation || '', stage || '', norm(p.name)].join('|');
            if (m.has(key)) key += '#' + p.amount;   // the same item twice in one table (two amounts)
            m.set(key, { section, title: t.title, rotation: rotation || null, stage: stage || null, name: p.name, amount: p.amount,
              chance: chance == null ? null : Number(chance), tableChance: t.chance == null ? null : Number(t.chance) });
          }
        }
      }
      return m;
    };
    const titles = de => new Set(Object.entries((de && de.sections) || {}).flatMap(([s, l]) => (l || []).map(t => s + '|' + t.title)));
    const a = rows(oldDe), b = rows(newDe), changes = [];
    const pick = (x, extra) => Object.assign({ section: x.section, title: x.title, rotation: x.rotation, stage: x.stage, name: x.name, amount: x.amount }, extra);
    for (const [k, n] of b) {
      const o = a.get(k);
      if (!o) changes.push(pick(n, { kind: 'added', from: null, to: n.chance }));
      else if (o.chance !== n.chance || o.amount !== n.amount || o.tableChance !== n.tableChance)
        changes.push(pick(n, { kind: 'changed', from: o.chance, to: n.chance, amountFrom: o.amount, tableFrom: o.tableChance, tableTo: n.tableChance }));
    }
    for (const [k, o] of a) if (!b.has(k)) changes.push(pick(o, { kind: 'removed', from: o.chance, to: null }));
    const ta = titles(oldDe), tb = titles(newDe);
    return { before: (oldDe && oldDe.lastUpdate) || null, after: (newDe && newDe.lastUpdate) || null, changes,
      tablesAdded: [...tb].filter(t => !ta.has(t)), tablesRemoved: [...ta].filter(t => !tb.has(t)) };
  }

  // The changes that touch what this account farms. interest: { items: [{ name, why: { kind, text } }], nodes:
  // [{ name, planet, why: { kind, text } }] } (kinds: 'goal' a Ganesha goal holds or needs it, 'farmed' gained on
  // recorded missions, 'node' a node played). An item of interest brings all its changes; a node brings the changes
  // in its own mission tables. Returns [{ name, reasons [{ kind, text }], changes [...] }], goals first, then most
  // reasons, then most changes.
  function dropChangesFor(diff, interest) {
    const want = new Map(), heads = new Map();
    for (const i of (interest && interest.items) || []) {
      const k = norm(tableName(i.name));
      if (!k || !i.why) continue;
      if (!want.has(k)) want.set(k, []);
      if (!want.get(k).some(w => w.text === i.why.text)) want.get(k).push(i.why);
    }
    for (const n of (interest && interest.nodes) || []) if (n && n.name && n.planet && n.why) heads.set(norm(n.planet + '/' + n.name), n.why);
    const out = new Map();
    for (const c of (diff && diff.changes) || []) {
      const k = norm(c.name);
      const head = c.section === 'missionRewards' ? norm(String(c.title).replace(/^Event:\s*/i, '').replace(/\s*\(.*$/, '')) : null;
      const reasons = (want.get(k) || []).slice();
      if (head && heads.has(head)) reasons.push(heads.get(head));
      if (!reasons.length) continue;
      if (!out.has(k)) out.set(k, { name: c.name, reasons: [], changes: [] });
      const r = out.get(k);
      for (const x of reasons) if (!r.reasons.some(y => y.text === x.text)) r.reasons.push(x);
      r.changes.push(c);
    }
    const rank = r => (r.reasons.some(x => x.kind === 'goal') ? 0 : r.reasons.some(x => x.kind === 'farmed') ? 1 : 2);
    return [...out.values()].sort((a, b) => rank(a) - rank(b) || b.reasons.length - a.reasons.length || b.changes.length - a.changes.length || a.name.localeCompare(b.name));
  }

  // One change as words: "Rotation B: 7.52% → 10%", "new: 5%", "removed (was 2.5%)", with amount and table chance.
  function dropChangeText(c) {
    const pct = x => (x == null ? '?' : (Math.round(x * 100) / 100) + '%');
    const where = (SECTION_LABEL[c.section] || c.section) + ': ' + c.title + (c.rotation ? ', rotation ' + c.rotation : '') + (c.stage ? ', ' + c.stage : '');
    const amount = c.amount > 1 ? c.amount.toLocaleString(PantheonFormat.locale()) + ' × ' : '';
    if (c.kind === 'added') return where + ': new, ' + amount + pct(c.to);
    if (c.kind === 'removed') return where + ': removed (was ' + amount + pct(c.from) + ')';
    const parts = [];
    if (c.from !== c.to) parts.push(pct(c.from) + ' → ' + pct(c.to));
    if (c.amountFrom != null && c.amountFrom !== c.amount) parts.push('amount ' + c.amountFrom.toLocaleString(PantheonFormat.locale()) + ' → ' + c.amount.toLocaleString(PantheonFormat.locale()));
    if (c.tableFrom !== c.tableTo) parts.push('table chance ' + pct(c.tableFrom) + ' → ' + pct(c.tableTo));
    return where + ': ' + parts.join(', ');
  }

  // DE's tables vs the community copy (WFCD all.json): mission tables the copy lacks (it keeps one per node).
  function compareWithCommunity(index, all) {
    // The copy keys a table by node ("Apollodorus", gameMode "Survival") or node + variant ("Terminus (Caches)");
    // DE writes "Mercury/Apollodorus (Survival)", "Mercury/Terminus (Caches)", "Event: Mercury/Neruda (Caches)".
    const have = new Set();
    let communityTables = 0;
    for (const [planet, nodes] of Object.entries((all && all.missionRewards) || {})) {
      for (const [node, info] of Object.entries(nodes || {})) {
        communityTables++;
        have.add(norm(planet + '/' + node));
        have.add(norm(planet + '/' + node + ' (' + ((info && info.gameMode) || '') + ')'));
      }
    }
    const missing = index.titles.missionRewards.filter(t => { const bare = t.replace(/^Event:\s*/i, ''); return !have.has(norm(t)) && !have.has(norm(bare)); });
    return { deTables: index.titles.missionRewards.length, communityTables, missing };
  }

  const api = { buildDeIndex, tablesFor, missionKind, fixedItemsOf, invasionLedger, INVASION_RUNS, boughtIn, auditWindow, windowsOf, auditLedger, moveOutElsewhere, diffDropTables, dropChangesFor, dropChangeText, compareWithCommunity, splitName, tableName, norm, ENEMY_SECTIONS, SECTION_LABEL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonAudit = api;
})(typeof window !== 'undefined' ? window : globalThis);
