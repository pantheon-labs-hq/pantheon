// Pantheon engine: what unlocks what (roadmap item 29), for the Guided path on Kairos and the locks on Ganesha's goal
// paths. Pure functions, no file or network access.
// Input: app/data/wiki/unlocks.json's data (the wiki's quests: DE's key, the quests and Junctions each asks, a Mastery
// Rank, what it gives), app/data/wiki/unlock-gates.json's data (the Star Chart's Junctions with their tasks; hand-written
// gates for hubs, syndicates, systems and Mastery Rank, each with its wiki page and a quoted line; quest keys filled in
// from DE's export), the account (PantheonAccount.buildAccount's result) and the player's own answers to what the
// account cannot tell ({ key: true | false }, kept by the page).
// Output: every quest, Junction and gate with its state: 'done', 'open' (can be done now), 'ask' (the account does not
// say: a question for the player), 'blocked' (something before it is not done), and the unmet needs in words.
// It never guesses: a need the account does not show is null (unknown) until the player answers it.
'use strict';

(function (global) {
  const PLANET_ORDER = ['Earth', 'Venus', 'Mercury', 'Mars', 'Phobos', 'Ceres', 'Jupiter', 'Europa', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Eris', 'Sedna'];
  const NEED_KINDS = ['quest', 'junction', 'mr', 'gate', 'standing', 'intrinsic', 'node', 'flag', 'ask'];
  const FLAGS = { steelPath: 'the Steel Path open', helminth: 'the Helminth open', deepArchimedea: 'Deep Archimedea open', temporalArchimedea: 'Temporal Archimedea open' };

  // The two files as one table: { quests: { name: { key, keyTag, quests, junctions, mr, gives, reward, asks, src } },
  // junctions: [{ name, on, opens, tag, tasks, rewards, src }] (in Star Chart order), gates: [...], unknown: [lines] }.
  function table(unlocks, gatesFile) {
    const U = (unlocks && unlocks.data) || unlocks || {}, G = (gatesFile && gatesFile.data) || gatesFile || {};
    const quests = {};
    for (const [name, q] of Object.entries(U.quests || {})) quests[name] = Object.assign({}, q, { keyTag: q.key ? 'V' : '' });
    for (const [name, q] of Object.entries(G.quests || {})) quests[name] = Object.assign({}, q, { keyTag: q.key ? 'V' : '' });
    for (const [name, k] of Object.entries(G.questKeys || {})) if (quests[name] && !quests[name].key && k && k.key) Object.assign(quests[name], { key: k.key, keyTag: k.tag || 'S', keyNote: k.note || '' });
    // Needs the wiki's quest box says in words the quest table does not read ("Own an Amp", "Observer rank with The Quills").
    for (const [name, x] of Object.entries(G.questNeeds || {})) if (quests[name] && x && Array.isArray(x.needs)) quests[name].extraNeeds = x.needs;
    const junctions = (G.junctions || []).slice().sort((a, b) => PLANET_ORDER.indexOf(a.opens) - PLANET_ORDER.indexOf(b.opens));
    return { quests, junctions, gates: G.gates || [], unknown: G.unknown || [], checks: (gatesFile && gatesFile.checks) || null };
  }

  // unlocks.json's quests with the keys the gates file adds, for Ganesha's goal path (PantheonGoals.path's ctx.unlocks).
  function withKeys(unlocks, gatesFile) {
    if (!unlocks || !unlocks.quests) return unlocks;
    const T = table(unlocks, gatesFile), quests = {};
    for (const [name, q] of Object.entries(T.quests)) quests[name] = q;
    return Object.assign({}, unlocks, { quests });
  }

  // Broken links inside the table: a need naming a quest, gate or planet it does not have, a need of no known kind,
  // two gates with one id. [] when all is well.
  function check(T) {
    const out = [], ids = new Set(), planets = new Set(PLANET_ORDER);
    for (const g of T.gates) { if (ids.has(g.id)) out.push('two gates are called ' + g.id); ids.add(g.id); }
    const one = (n, where) => {
      const kinds = NEED_KINDS.filter(k => n && Object.prototype.hasOwnProperty.call(n, k));
      if (kinds.length !== 1) { out.push(where + ': a need of ' + (kinds.length || 'no') + ' kinds'); return; }
      const k = kinds[0], v = n[k];
      if (k === 'quest' && !T.quests[v]) out.push(where + ': no quest ' + v);
      if (k === 'gate' && !ids.has(v)) out.push(where + ': no gate ' + v);
      if (k === 'junction' && !planets.has(v)) out.push(where + ': no Junction opens ' + v);
      if (k === 'flag' && !FLAGS[v]) out.push(where + ': no account flag ' + v);
      if ((k === 'standing' || k === 'intrinsic') && !(n.rank >= 0)) out.push(where + ': ' + k + ' without a rank');
      if (k === 'ask' && n.unless) one(n.unless, where + ' (unless)');
    };
    for (const g of T.gates) { for (const n of g.needs || []) one(n, 'gate ' + g.id); if (g.done) one(g.done, 'gate ' + g.id + ' (done)'); }
    for (const [name, q] of Object.entries(T.quests)) {
      for (const p of q.quests || []) if (!T.quests[p]) out.push('quest ' + name + ': no quest ' + p);
      for (const pl of q.junctions || []) if (!planets.has(pl)) out.push('quest ' + name + ': no Junction opens ' + pl);
      for (const n of q.extraNeeds || []) one(n, 'quest ' + name);
    }
    for (const j of T.junctions) for (const t of j.tasks || []) if (t.quest && !T.quests[t.quest]) out.push('Junction ' + j.opens + ': no quest ' + t.quest);
    return out;
  }

  // What the account shows. known: false without an account. Each part is null where the account file has none (an
  // older copy), so a need on it stays unknown rather than unmet.
  function facts(account) {
    if (!account || !account.summary) return { known: false };
    const S = account.summary, P = account.progress || S.progress || {}, K = S.kairos || account.kairos || null;
    const quests = Array.isArray(P.quests) ? P.quests : null, nodes = Array.isArray(P.nodes) ? P.nodes : null;
    const done = new Set(), seen = new Set();
    for (const q of quests || []) { seen.add(q.type); if (q.done) done.add(q.type); }
    const nodesDone = new Set((nodes || []).filter(n => n.completes > 0 || /Junction$/.test(n.tag)).map(n => n.tag));
    const reached = new Set(['Earth']);
    for (const t of nodesDone) { const m = /^[A-Za-z]+To([A-Za-z]+)Junction$/.exec(t); if (m) reached.add(m[1]); }
    const standing = Array.isArray(S.standing) ? new Map(S.standing.map(s => [s.name, Number(s.rank) || 0])) : null;
    const intrinsics = Array.isArray(S.intrinsics) ? S.intrinsics.map(i => ({ name: i.name, rank: Number(i.rank) || 0 })) : null;
    const flags = {};
    for (const f of Object.keys(FLAGS)) flags[f] = null;
    if (K && K.known !== false) {
      flags.steelPath = !!K.steelPath; flags.helminth = !!K.helminth;
      if (K.unlocked) { flags.deepArchimedea = K.unlocked.deepArchimedea == null ? null : K.unlocked.deepArchimedea > 0; flags.temporalArchimedea = K.unlocked.temporalArchimedea == null ? null : K.unlocked.temporalArchimedea > 0; }
    }
    return { known: true, mr: S.mr == null ? null : Number(S.mr), questsKnown: !!quests, done, seen, nodesKnown: !!nodes, nodesDone, reached, standing, intrinsics, flags };
  }

  // A need in words: "the quest The War Within", "Mastery Rank 8", "rank 3 with the Entrati".
  function needText(n) {
    if (!n) return '';
    if (n.quest != null) return (n.started ? 'the quest ' + n.quest + ' started' : 'the quest ' + n.quest);
    if (n.junction != null) return 'the ' + n.junction + ' Junction (' + n.junction + ' open)';
    if (n.mr != null) return 'Mastery Rank ' + n.mr;
    if (n.gate != null) return n.gateName || n.gate;
    if (n.standing != null) return 'rank ' + n.rank + ' with ' + (/^The /.test(n.standing) ? '' : 'the ') + n.standing;
    if (n.intrinsic != null) return 'a ' + n.intrinsic + ' intrinsic class at rank ' + n.rank;
    if (n.node != null) return (n.name || n.node) + ' done';
    if (n.flag != null) return FLAGS[n.flag] || n.flag;
    if (n.ask != null) return n.ask;
    return '';
  }

  // Every item with its state. answers: { key: true | false } (the player's own answers; keys as `questions` give them).
  // Returns { known, items: [{ id, kind: 'quest' | 'junction' | 'gate', group, name, gives, state, steps (things still
  // to do before it, counted down the chain; 0 when open), needs: [{ ...need, met: true | false | null, have, text }],
  // tasks (Junctions: the tasks the account cannot show, in words), how, src, keyTag }], next (items not done, best
  // first: open, then the ones to ask about, then blocked by how far off), questions: [{ key, text, for: [item names] }],
  // counts: { done, open, ask, blocked } }.
  function evaluate(T, F, answers) {
    const A = answers || {}, items = [], byId = new Map(), memo = new Map();
    const order = new Map();
    // The items, in a stable order: quests as the wiki lists them, the Junctions in Star Chart order, then the gates.
    for (const [name, q] of Object.entries(T.quests)) {
      const needs = (q.quests || []).map(p => ({ quest: p })).concat((q.junctions || []).map(pl => ({ junction: pl })),
        q.mr > 0 ? [{ mr: q.mr }] : [], (q.asks || []).map(a => ({ ask: a })), q.extraNeeds || []);
      items.push({ id: 'quest:' + name, kind: 'quest', group: 'quest', name, gives: (q.reward || []).join(', ') || (q.gives || []).join(', '), needs, quest: name, key: q.key || '', keyTag: q.keyTag || '', src: q.src || (q.page ? { url: 'https://wiki.warframe.com/w/' + String(q.page).replace(/ /g, '_'), tag: 'V' } : null) });
    }
    for (const j of T.junctions) {
      const needs = (j.on && j.on !== 'Earth' ? [{ junction: j.on }] : []).concat((j.tasks || []).filter(t => t.quest).map(t => ({ quest: t.quest })));
      items.push({ id: 'junction:' + j.opens, kind: 'junction', group: 'junction', name: j.name + ' (on ' + j.on + ')', gives: [j.opens + ' opens'].concat(j.rewards || []).join(', '),
        needs, tag: j.tag, tasks: (j.tasks || []).filter(t => !t.quest).map(t => t.text), src: j.src || null });
    }
    for (const g of T.gates) items.push({ id: 'gate:' + g.id, kind: 'gate', group: g.group || 'system', name: g.name, gives: g.gives || '', needs: (g.needs || []).slice(), doneBy: g.done || null, how: g.how || '', src: g.src || null });
    items.forEach((it, i) => { byId.set(it.id, it); order.set(it.id, i); });
    const gateName = id => { const it = byId.get('gate:' + id); return it ? it.name : id; };

    // A need: true (met), false (not met), null (the account does not say and the player has not answered).
    const met = (n, depth) => {
      if (!F || !F.known) return null;
      if (n.quest != null) {
        const q = T.quests[n.quest], key = q && q.key;
        if (key && F.questsKnown) return n.started ? F.seen.has(key) || F.done.has(key) : F.done.has(key);
        const a = A['quest:' + n.quest];
        return a === true || a === false ? a : null;
      }
      if (n.junction != null) return n.junction === 'Earth' ? true : F.nodesKnown ? F.reached.has(n.junction) : (A['junction:' + n.junction] === true || A['junction:' + n.junction] === false ? A['junction:' + n.junction] : null);
      if (n.mr != null) return F.mr == null ? null : F.mr >= n.mr;
      if (n.gate != null) return doneOf(byId.get('gate:' + n.gate), depth + 1);
      if (n.standing != null) return F.standing ? (F.standing.get(n.standing) || 0) >= n.rank : null;
      if (n.intrinsic != null) return F.intrinsics ? F.intrinsics.some(i => i.name.indexOf(n.intrinsic) === 0 && i.rank >= n.rank) : null;
      if (n.node != null) return F.nodesKnown ? F.nodesDone.has(n.node) : null;
      if (n.flag != null) return F.flags ? F.flags[n.flag] : null;
      if (n.ask != null) {
        if (n.unless && met(n.unless, depth) === true) return true;
        const a = A['ask:' + n.ask];
        return a === true || a === false ? a : null;
      }
      return null;
    };
    // Whether an item is done: a quest by its key (or the player's answer), a Junction by its node, a gate by its own
    // `done` (a flag) or else by all its needs.
    const doneOf = (it, depth) => {
      if (!it) return null;
      if (memo.has(it.id)) return memo.get(it.id);
      if ((depth || 0) > 40) return null;
      memo.set(it.id, null);   // a loop reads as unknown
      let d;
      if (it.kind === 'quest') d = met({ quest: it.quest }, depth || 0);
      else if (it.kind === 'junction') d = !F || !F.known ? null : F.nodesKnown ? F.nodesDone.has(it.tag) : met({ junction: it.id.slice(9) }, depth || 0);
      else if (it.doneBy) d = met(it.doneBy, depth || 0);
      else { const all = it.needs.map(n => met(n, depth || 0)); d = all.some(v => v === false) ? false : all.every(v => v === true) ? true : null; }
      memo.set(it.id, d);
      return d;
    };
    // The item a need points at (to follow the chain), or null for a plain condition.
    const target = n => (n.quest != null ? byId.get('quest:' + n.quest) : n.junction != null ? byId.get('junction:' + n.junction) : n.gate != null ? byId.get('gate:' + n.gate) : null);
    const stepsMemo = new Map();
    const steps = (it, depth) => {
      if (stepsMemo.has(it.id)) return stepsMemo.get(it.id);
      if (depth > 40) return 1;
      stepsMemo.set(it.id, 1);
      let s = 0;
      for (const n of it.needs) {
        const v = met(n, depth); if (v === true) continue;
        const t = target(n);
        s = Math.max(s, t && doneOf(t, depth) !== true ? 1 + steps(t, depth + 1) : 1);
      }
      stepsMemo.set(it.id, s);
      return s;
    };

    const counts = { done: 0, open: 0, ask: 0, blocked: 0 }, asked = new Map();
    for (const it of items) {
      const d = doneOf(it, 0);
      it.needs = it.needs.map(n => {
        const v = met(n, 0), o = Object.assign({}, n, { met: v });
        if (n.gate != null) o.gateName = gateName(n.gate);
        o.text = needText(o);
        if (v === false) o.have = n.mr != null ? F.mr : n.standing != null && F.standing ? (F.standing.get(n.standing) || 0) : n.intrinsic != null && F.intrinsics ? Math.max(0, ...F.intrinsics.filter(i => i.name.indexOf(n.intrinsic) === 0).map(i => i.rank)) : null;
        return o;
      });
      const anyNo = it.needs.some(n => n.met === false), allYes = it.needs.every(n => n.met === true);
      it.state = d === true ? 'done' : anyNo ? 'blocked' : allYes && d === false ? 'open' : 'ask';
      it.steps = it.state === 'done' || it.state === 'open' ? 0 : steps(it, 0);
      counts[it.state]++;
      if (it.state === 'done' || !F || !F.known) continue;
      // What to ask: the item's own unknown (a quest without DE's key), then each unknown need of an item not blocked.
      const ask = (key, text) => { if (!asked.has(key)) asked.set(key, { key, text, for: [] }); asked.get(key).for.push(it.name); };
      if (d == null && it.kind === 'quest' && !(it.key && F.questsKnown)) ask('quest:' + it.quest, 'Have you done the quest ' + it.quest + '?');
      if (it.state !== 'blocked') for (const n of it.needs) if (n.met == null) {
        if (n.ask != null) ask('ask:' + n.ask, n.ask);
        else if (n.quest != null && !(T.quests[n.quest] && T.quests[n.quest].key && F.questsKnown)) ask('quest:' + n.quest, 'Have you done the quest ' + n.quest + '?');
        else if (n.junction != null && !F.nodesKnown) ask('junction:' + n.junction, 'Have you cleared the ' + n.junction + ' Junction?');
      }
    }
    const rank = { open: 0, ask: 1, blocked: 2 };
    const next = items.filter(it => it.state !== 'done').sort((a, b) => rank[a.state] - rank[b.state] || a.steps - b.steps || order.get(a.id) - order.get(b.id));
    const questions = [...asked.values()].sort((a, b) => b.for.length - a.for.length || a.text.localeCompare(b.text));
    return { known: !!(F && F.known), items, next, questions, counts };
  }

  // Why an item is not open yet, in words: "Mastery Rank 8 (you are 6); rank 3 with the Entrati (you are 1)".
  function blockers(it) {
    return (it.needs || []).filter(n => n.met !== true).map(n => n.text + (n.met === false && n.have != null ? ' (you have ' + n.have + ')' : n.met == null ? ' (not known)' : '')).join('; ');
  }

  const api = { table, withKeys, check, facts, evaluate, needText, blockers, PLANET_ORDER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonUnlocks = api;
})(typeof window !== 'undefined' ? window : globalThis);
