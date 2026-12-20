// Pantheon engine: planning Focus ways (plan 61 [55], wave G, 2026-12-18). Pure functions: no page, no file, no
// network. What it takes: a school's tree of ways (its lines, from app/js/focus-tree.js), the ways the account has
// unlocked (account.js summary.focus.ways), and the ranks the player wants. What it gives: each step to take in
// order (the ways that must come first included), the Focus it costs, the other things the game asks for, and how
// many days that is at the daily Focus cap.
//
// The costs are the WARFRAME Wiki's (C6): https://wiki.warframe.com/w/Focus and its five school pages
// (/w/Focus/Madurai, /Vazarin, /Naramon, /Zenurik, /Unairu), read 2026-12-18, tag [S] (the wiki's tables, not seen
// in the game). The wiki says a way is priced by how far it is from the school's central way, in three tiers:
//   central  25,000 / 50,000 / 105,000 / 200,000
//   next     60,000 / 105,000 / 215,000 / 400,000
//   outer    95,000 / 160,000 / 325,000 / 600,000
// The ways a Tektolyst Artifact opens cost the same Focus plus 2 / 3 / 5 / 6 of one resource (Lyroic Bridge, Ren
// Hypercore or Ascaris Prime); the school's Tauron Strike takes the artifact itself for its first rank, then 160,000 /
// 325,000 / 600,000 and 2 / 3 / 4 of one resource. A waybound way is made universal ("unbound") at its last rank for
// 750,000 Focus and a Brilliant Eidolon Shard. A school not chosen yet costs 50,000 to open. The daily cap is 250,000
// plus 5,000 a Mastery Rank. One row differs on the wiki: Void Fuel's rank 1 reads 95,000 and its ranks 2-4 the
// "next" tier's; Pantheon takes the outer tier for all four (it sits two steps from Phoenix Talons, as the outer ways
// do), and says so on the page.
// A way needs a way next to it that is closer to the central one (the wiki: "the lines between two Ways signify the
// outer's dependence on the activation of the inner Way"), so a plan adds the cheapest such path first.
'use strict';

(function (global) {
  const SOURCE = { url: 'https://wiki.warframe.com/w/Focus', read: '2026-12-18', tag: '[S]' };
  const TIERS = { centre: [25000, 50000, 105000, 200000], next: [60000, 105000, 215000, 400000], outer: [95000, 160000, 325000, 600000] };
  const TAURON = [0, 160000, 325000, 600000];
  const ART_COUNT = [2, 3, 5, 6], TAURON_COUNT = [0, 2, 3, 4];
  const LB = 'Lyroic Bridge', RH = 'Ren Hypercore', AP = 'Ascaris Prime';
  const UNBIND = { focus: 750000, item: 'Brilliant Eidolon Shard', count: 1 };
  const SCHOOL_OPEN = 50000;
  // (normalise, 2026-12-19) The five schools and each one's polarity, from the shared vocabulary.
  const SCHOOLS = PantheonVocab.codes('focusSchool');
  const POLARITY_SCHOOL = {};
  for (const s of PantheonVocab.list('focusSchool')) POLARITY_SCHOOL[s.polarity] = s.code;
  // Each way: [tier, resource] (resource only for the ways the artifact opens; 'tauron' for the Tauron Strike).
  const WAYS = {
    Madurai: { 'Phoenix Talons': ['centre'], 'Power Transfer': ['next'], 'Void Strike': ['next'], 'Void Fuel': ['outer'], 'Contamination Wave': ['next'],
      'Distilled Contamination': ['outer'], 'Chained Sling': ['next'], 'Sling Strength': ['outer'], 'Inner Gaze': ['next'], 'Eternal Gaze': ['outer'],
      'Thara Tauron Strike': ['tauron', LB], 'Rain of Arrows': ['outer', AP], 'Surging Storm': ['next', RH], 'Downpour': ['next', RH], 'Overwhelming Power': ['outer', RH] },
    Vazarin: { 'Mending Unity': ['centre'], 'Mending Soul': ['next'], 'Enduring Tides': ['next'], 'Rejuvenating Tides': ['outer'], 'Guardian Shell': ['next'],
      'Guardian Break': ['outer'], 'Void Snare': ['next'], 'Protective Sling': ['outer'], 'Void Regen': ['next'], 'Squad Regen': ['outer'],
      'Nidri Tauron Strike': ['tauron', RH], 'Rift Waters': ['next', LB], 'Eroding Rapids': ['outer', AP], 'Deathless Currents': ['outer', LB], 'Swelling Deluge': ['next', AP] },
    Naramon: { 'Power Spike': ['centre'], 'Affinity Spike': ['next'], 'Mind Step': ['next'], 'Far Sling': ['outer'], 'Void Levitation': ['next'],
      'Lethal Levitation': ['outer'], 'Sling Stun': ['next'], "Killer's Rush": ['outer'], 'Opening Slam': ['next'], 'Amp Spike': ['outer'],
      'Vexoric Tauron Strike': ['tauron', AP], 'Spectral Blades': ['outer', RH], 'Flowing Strikes': ['next', LB], 'Hungering Blades': ['outer', RH], 'Astral Cut': ['next', RH] },
    Zenurik: { 'Energy Pulse': ['centre'], 'Inner Might': ['next'], 'Void Siphon': ['next'], 'Void Flow': ['outer'], 'Wellspring': ['next'],
      'Hardened Wellspring': ['outer'], 'Temporal Drag': ['next'], 'Temporal Shot': ['outer'], 'Disarming Sling': ['next'], 'No Quarter': ['outer'],
      'Lorak Tauron Strike': ['tauron', RH], 'Prismatic Beam': ['outer', LB], 'Spectral Pages': ['outer', AP], 'Boundless Energy': ['next', LB], 'Brilliant Insight': ['next', LB] },
    Unairu: { 'Poise': ['centre'], 'Stone Skin': ['next'], 'Last Gasp': ['next'], 'Vengeance': ['outer'], 'Magnetic Flare': ['next'],
      'Magnetic Boost': ['outer'], 'Caustic Strike': ['next'], 'Unairu Wisp': ['outer'], 'Reinforced Return': ['next'], 'Static Purge': ['outer'],
      'Cogron Tauron Strike': ['tauron', LB], 'Sundered Bounty': ['next', AP], 'Seismic Impact': ['outer', RH], 'Tempered Benison': ['outer', RH], 'Great Quake': ['next', RH] }
  };
  const WAYBOUND = ['Inner Gaze', 'Eternal Gaze', 'Rejuvenating Tides', 'Enduring Tides', 'Mind Step', 'Far Sling', 'Void Siphon', 'Void Flow', 'Last Gasp', 'Vengeance'];
  const TOP = 3;   // ranks are 0..3 (the game's Level; the page shows 1..4)
  const lower = s => String(s || '').toLowerCase();

  function schoolOf(way) { for (const s of SCHOOLS) if (WAYS[s][way]) return s; return ''; }
  function centreOf(school) { const w = WAYS[school] || {}; return Object.keys(w).find(n => w[n][0] === 'centre') || ''; }

  // What one rank of a way costs: rank 0 unlocks it. Returns { focus, items: { name: count }, artifact } or null for a
  // way the table does not hold.
  function costOf(way, rank) {
    const sc = schoolOf(way), row = sc ? WAYS[sc][way] : null, r = Math.max(0, Math.min(TOP, Math.round(Number(rank) || 0)));
    if (!row) return null;
    if (row[0] === 'tauron') return r === 0 ? { focus: 0, items: {}, artifact: true } : { focus: TAURON[r], items: { [row[1]]: TAURON_COUNT[r] }, artifact: false };
    return { focus: TIERS[row[0]][r], items: row[1] ? { [row[1]]: ART_COUNT[r] } : {}, artifact: false };
  }

  // The account's ways by school: { school: { way name: { level, universal } } }. table: ExportFocusUpgrades;
  // unlocked: summary.focus.ways ([{ id, level, universal }]) or null. Two game records can share a name (an older
  // Guardian Shell): the higher rank is kept.
  function held(table, unlocked) {
    const byId = new Map((table || []).filter(r => r && r.uniqueName).map(r => [r.uniqueName, r])), out = {};
    for (const s of SCHOOLS) out[s] = {};
    for (const u of unlocked || []) {
      const rec = u && byId.get(u.id), sc = rec ? POLARITY_SCHOOL[rec.polarity] : '';
      if (!sc) continue;
      const name = Object.keys(WAYS[sc]).find(n => lower(n) === lower(rec.name)) || rec.name, lv = Math.max(0, Math.min(TOP, Number(u.level) || 0)), old = out[sc][name];
      if (!old || lv > old.level) out[sc][name] = { level: lv, universal: !!u.universal || !!(old && old.universal) };
    }
    return out;
  }

  // How far each way is from the central one along the tree's lines. edges: [[a, b]].
  function distances(school, edges) {
    const root = centreOf(school), d = new Map(), next = new Map();
    for (const [a, b] of edges || []) { if (!next.has(a)) next.set(a, []); if (!next.has(b)) next.set(b, []); next.get(a).push(b); next.get(b).push(a); }
    if (!root) return { d, next, root };
    d.set(root, 0);
    const queue = [root];
    while (queue.length) { const x = queue.shift(); for (const y of next.get(x) || []) if (!d.has(y)) { d.set(y, d.get(x) + 1); queue.push(y); } }
    return { d, next, root };
  }

  // A plan for one school.
  // o: { school, edges (the tree's lines as drawn: with or without the artifact), have ({ way: { level, universal } },
  //   held()[school]), want ({ way: rank wanted, 0..3 }), unbind ([waybound ways to make universal]), hasArtifact,
  //   schoolOpen (false: the school still costs 50,000 to open), points (the school's Focus to spend), mr }.
  // Returns { school, steps: [{ way, rank, focus, items, artifact, unbind, why }], focus, items, needsArtifact,
  //   open (Focus to open the school, 0 when open), points, short (Focus still to earn), days (at the daily cap),
  //   cap, unknown ([ways the table does not hold]), unreachable ([ways no line leads to]) }.
  function plan(o) {
    const school = o && o.school, table = WAYS[school];
    const empty = { school: school || '', steps: [], focus: 0, items: {}, needsArtifact: false, open: 0, points: 0, short: 0, days: 0, cap: dailyCap(o && o.mr), unknown: [], unreachable: [] };
    if (!table) return empty;
    const have = (o && o.have) || {}, want = (o && o.want) || {}, unbind = ((o && o.unbind) || []).filter(n => WAYBOUND.includes(n) && table[n]);
    const lv = n => (have[n] && have[n].level != null ? Number(have[n].level) : -1);
    const { d, next } = distances(school, o.edges);
    const target = new Map();   // way -> rank to reach
    const why = new Map();
    const unknown = [], unreachable = [];
    const ask = (n, r, because) => { const cur = target.has(n) ? target.get(n) : lv(n); if (r > cur) { target.set(n, r); if (!why.has(n)) why.set(n, because); } };
    for (const [n, r] of Object.entries(want)) {
      if (!table[n]) { unknown.push(n); continue; }
      ask(n, Math.max(0, Math.min(TOP, Math.round(Number(r)))), 'asked');
    }
    for (const n of unbind) ask(n, TOP, 'to make it universal');
    // The ways that must come first: from each wanted way towards the central one, through ways already unlocked or
    // already in the plan when there is a choice, else the cheaper one.
    const reach = n => target.has(n) || lv(n) >= 0;
    for (const n of Array.from(target.keys())) {
      let x = n, guard = 0;
      while (x && d.has(x) && d.get(x) > 0 && guard++ < 20) {
        const ins = (next.get(x) || []).filter(y => d.has(y) && d.get(y) === d.get(x) - 1);
        if (!ins.length) break;
        if (ins.some(reach)) { x = ins.find(reach); if (lv(x) >= 0) break; continue; }
        const pick = ins.slice().sort((a, b) => ((costOf(a, 0) || {}).focus || 0) - ((costOf(b, 0) || {}).focus || 0) || a.localeCompare(b))[0];
        ask(pick, 0, 'needed before ' + n);
        x = pick;
      }
      if (!d.has(n)) unreachable.push(n);
    }
    const steps = [];
    const order = Array.from(target.keys()).sort((a, b) => (d.has(a) ? d.get(a) : 99) - (d.has(b) ? d.get(b) : 99) || a.localeCompare(b));
    for (const n of order) for (let r = lv(n) + 1; r <= target.get(n); r++) {
      const c = costOf(n, r);
      steps.push({ way: n, rank: r, focus: c.focus, items: c.items, artifact: c.artifact, unbind: false, why: why.get(n) || 'asked' });
    }
    for (const n of unbind) if (!(have[n] && have[n].universal)) steps.push({ way: n, rank: TOP, focus: UNBIND.focus, items: { [UNBIND.item]: UNBIND.count }, artifact: false, unbind: true, why: 'make it universal' });
    const items = {};
    let focus = 0;
    for (const s of steps) { focus += s.focus; for (const [k, v] of Object.entries(s.items)) items[k] = (items[k] || 0) + v; }
    const open = o.schoolOpen === false ? SCHOOL_OPEN : 0, points = Math.max(0, Number(o.points) || 0), cap = dailyCap(o.mr);
    const short = Math.max(0, focus + open - points);
    return { school, steps, focus, items, needsArtifact: steps.some(s => s.artifact) && !o.hasArtifact, open, points, short, days: short ? Math.ceil(short / cap) : 0, cap, unknown, unreachable };
  }

  // Every way of the tree at its top rank and every waybound of the school made universal: want and unbind for plan().
  function maxWant(school, names) {
    const table = WAYS[school] || {}, want = {};
    for (const n of names || Object.keys(table)) if (table[n]) want[n] = TOP;
    return { want, unbind: WAYBOUND.filter(n => table[n] && (!names || names.includes(n))) };
  }

  // What the ways would be once the plan is done, as account.js lists them ([{ id, level, universal }]), so the
  // Warframe and Operator numbers can be worked out for the plan. table: ExportFocusUpgrades; unlocked: the account's.
  function afterPlan(table, unlocked, school, want, unbind) {
    const recs = (table || []).filter(r => r && r.name && POLARITY_SCHOOL[r.polarity] === school);
    const out = (unlocked || []).map(u => Object.assign({}, u)), idOf = n => {
      const hits = recs.filter(r => lower(r.name) === lower(n));
      const mine = hits.find(r => out.some(u => u.id === r.uniqueName));
      return (mine || hits.find(r => (r.levelStats || []).length === TOP + 1) || hits[0] || {}).uniqueName || '';
    };
    const set = (n, r, uni) => {
      const id = idOf(n);
      if (!id) return;
      const u = out.find(x => x.id === id);
      if (u) { u.level = Math.max(Number(u.level) || 0, r); if (uni) u.universal = true; } else out.push({ id, level: r, universal: !!uni });
    };
    for (const [n, r] of Object.entries(want || {})) set(n, Math.max(0, Math.min(TOP, Math.round(Number(r) || 0))), false);
    for (const n of unbind || []) set(n, TOP, true);
    return out;
  }

  function dailyCap(mr) { return 250000 + 5000 * Math.max(0, Math.min(40, Math.round(Number(mr) || 0))); }

  // A plan as the helper keeps it: { school: { want: { way: rank }, unbind: [ways] } }, checked and trimmed.
  function cleanPlans(v) {
    const out = {};
    for (const s of SCHOOLS) {
      const p = v && v[s];
      if (!p || typeof p !== 'object') continue;
      const want = {}, unbind = [];
      for (const [n, r] of Object.entries(p.want || {})) if (WAYS[s][n] && Number.isFinite(Number(r))) want[n] = Math.max(0, Math.min(TOP, Math.round(Number(r))));
      for (const n of Array.isArray(p.unbind) ? p.unbind : []) if (WAYBOUND.includes(n) && WAYS[s][n] && !unbind.includes(n)) unbind.push(n);
      if (Object.keys(want).length || unbind.length) out[s] = { want, unbind };
    }
    return out;
  }

  const api = { SOURCE, TIERS, TAURON, UNBIND, SCHOOL_OPEN, SCHOOLS, WAYS, WAYBOUND, TOP, schoolOf, centreOf, costOf, held, distances, plan, maxWant, afterPlan, dailyCap, cleanPlans };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonFocusPlan = api;
})(typeof window !== 'undefined' ? window : globalThis);
