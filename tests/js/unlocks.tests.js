// Tests for what unlocks what (app/js/engine/unlocks.js, roadmap item 29) and the Guided path on Kairos
// (app/js/guided-path.js). A small made-up table for the rules, then the real table (app/data/wiki/unlock-gates.json
// and unlocks.json) with made-up accounts at four stages: a new player, one at Mastery Rank 6 part way down the Star
// Chart, one after The War Within, and one with the story done. No real account is used.
'use strict';

(function (T) {
  const U = window.PantheonUnlocks;
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : null; };

  // ---------- the rules, on a made-up table ----------
  const mini = {
    quests: {
      'First': { key: '/K/First', quests: [], junctions: [], mr: 0, reward: ['A thing'] },
      'Second': { key: '/K/Second', quests: ['First'], junctions: ['Venus'], mr: 0 },
      'Keyless': { key: '', quests: ['First'], junctions: [], mr: 0 },
      'Ranked': { key: '/K/Ranked', quests: [], junctions: [], mr: 5 }
    }
  };
  const miniGates = { data: {
    quests: { 'Extra': { key: '/K/Extra', quests: ['Second'], junctions: [], mr: 0, asks: ['Is the key in?'] } },
    questNeeds: { 'Ranked': { needs: [{ standing: 'Made-up Guild', rank: 2 }] } },
    questKeys: { 'Keyless': { key: '/K/Keyless', tag: 'S' } },
    junctions: [
      { name: 'Mars Junction', on: 'Earth', opens: 'Mars', tag: 'EarthToMarsJunction', tasks: [{ text: 'Visit the Codex', rewards: [] }], rewards: ['25,000'] },
      { name: 'Venus Junction', on: 'Earth', opens: 'Venus', tag: 'EarthToVenusJunction', tasks: [{ text: 'Complete Quest: First', quest: 'First', rewards: [] }], rewards: [] }
    ],
    gates: [
      { id: 'hub', group: 'hub', name: 'A hub', needs: [{ quest: 'First' }] },
      { id: 'lab', group: 'system', name: 'A lab', needs: [{ mr: 8 }, { standing: 'Made-up Guild', rank: 3 }], done: { flag: 'helminth' } },
      { id: 'mode', group: 'system', name: 'A mode', needs: [{ gate: 'hub' }, { ask: 'Have you met the keeper?', unless: { junction: 'Mars' } }] },
      { id: 'boat', group: 'system', name: 'A boat fight', needs: [{ intrinsic: 'Railjack', rank: 5 }, { node: 'SolNode24', name: 'Oro' }] }
    ],
    unknown: ['Made-up unknown']
  } };
  const acc = (o) => ({ summary: Object.assign({ mr: 3, standing: [{ name: 'Made-up Guild', rank: 2 }], intrinsics: [{ name: 'Railjack Gunnery', rank: 5 }], kairos: { known: true, steelPath: false, helminth: false, unlocked: {} } }, o.summary || {}),
    progress: { quests: o.quests || [], nodes: o.nodes || [] } });

  T('unlocks: the two files make one table: added quests, needs and keys; Junctions in Star Chart order; check() finds nothing wrong', () => {
    const t = U.table(mini, miniGates);
    return t.quests.Keyless.key === '/K/Keyless' && t.quests.Keyless.keyTag === 'S' && t.quests.First.keyTag === 'V' && t.quests.Extra.asks[0] === 'Is the key in?'
      && t.quests.Ranked.extraNeeds[0].standing === 'Made-up Guild' && t.junctions.map(j => j.opens).join() === 'Venus,Mars' && U.check(t).length === 0
      && U.withKeys(mini, miniGates).quests.Keyless.key === '/K/Keyless' && mini.quests.Keyless.key === '';
  });

  T('unlocks: check() reports broken links inside the table (a quest, gate or planet it does not have, a need of no kind, a rank missing)', () => {
    const t = U.table(mini, { data: { gates: [{ id: 'x', needs: [{ quest: 'Nope' }, { gate: 'nope' }, { junction: 'Pandora' }, { odd: 1 }, { standing: 'Guild' }, { flag: 'flying' }] }, { id: 'x', needs: [] }] } });
    const p = U.check(t).join(' | ');
    return /no quest Nope/.test(p) && /no gate nope/.test(p) && /no Junction opens Pandora/.test(p) && /no kinds/.test(p) && /without a rank/.test(p) && /no account flag flying/.test(p) && /two gates are called x/.test(p);
  });

  T('unlocks: without an account nothing is judged: every item is to ask, and no question is put', () => {
    const r = U.evaluate(U.table(mini, miniGates), U.facts(null), {});
    return !r.known && r.counts.ask === r.items.length && r.questions.length === 0 && r.items.every(it => it.needs.every(n => n.met === null));
  });

  T('unlocks: a new player: the first quest is open, what follows it is blocked and counted steps off, a Mastery or standing lock says what you have', () => {
    const t = U.table(mini, miniGates), r = U.evaluate(t, U.facts(acc({ summary: { mr: 3, standing: [{ name: 'Made-up Guild', rank: 1 }] } })), {});
    const st = id => r.items.find(i => i.id === id);
    return st('quest:First').state === 'open' && st('quest:Second').state === 'blocked' && st('quest:Second').steps === 2
      && st('junction:Venus').state === 'blocked' && st('junction:Mars').state === 'open' && st('junction:Mars').tasks[0] === 'Visit the Codex'
      && st('gate:hub').state === 'blocked' && st('gate:mode').steps === 2
      && st('quest:Ranked').state === 'blocked' && U.blockers(st('quest:Ranked')) === 'Mastery Rank 5 (you have 3); rank 2 with the Made-up Guild (you have 1)'
      && U.blockers(st('gate:lab')) === 'Mastery Rank 8 (you have 3); rank 3 with the Made-up Guild (you have 1)'
      && r.next[0].state === 'open' && r.next.findIndex(i => i.state === 'blocked') > r.next.findIndex(i => i.state === 'open');
  });

  T('unlocks: further on: quests done by DE\'s key, Junctions by their node, a hand-added key counts, a need it cannot see is asked once, an answer settles it', () => {
    const t = U.table(mini, miniGates);
    const a = acc({ quests: [{ type: '/K/First', done: true }, { type: '/K/Second', done: false }], nodes: [{ tag: 'EarthToVenusJunction', completes: 1 }] });
    const r = U.evaluate(t, U.facts(a), {}), st = (r2, id) => r2.items.find(i => i.id === id);
    const q = r.questions.map(x => x.key).join('|');
    const r2 = U.evaluate(t, U.facts(a), { 'ask:Have you met the keeper?': true });
    const r3 = U.evaluate(t, U.facts(a), { 'ask:Have you met the keeper?': false });
    const withMars = U.evaluate(t, U.facts(acc({ quests: [{ type: '/K/First', done: true }], nodes: [{ tag: 'EarthToMarsJunction', completes: 1 }] })), {});
    return st(r, 'quest:First').state === 'done' && st(r, 'quest:Second').state === 'open' && st(r, 'junction:Venus').state === 'done' && st(r, 'gate:hub').state === 'done'
      && st(r, 'quest:Keyless').state === 'open' && st(r, 'gate:mode').state === 'ask' && q === 'ask:Have you met the keeper?'
      && st(r2, 'gate:mode').state === 'done' && st(r3, 'gate:mode').state === 'blocked' && st(withMars, 'gate:mode').state === 'done';
  });

  T('unlocks: a quest without DE\'s key is asked about, never taken as done; an older account copy without nodes asks for Junctions', () => {
    const t = U.table({ quests: { 'Old': { key: '', quests: [], junctions: ['Mars'], mr: 0 } } }, { data: { gates: [] } });
    const a = acc({ quests: [{ type: '/K/Other', done: true }] });
    delete a.progress.nodes;   // a copy read before Pantheon kept the Star Chart
    const r = U.evaluate(t, U.facts(a), {}), it = r.items.find(i => i.id === 'quest:Old');
    const r2 = U.evaluate(t, U.facts(a), { 'quest:Old': true, 'junction:Mars': true });
    return it.state === 'ask' && r.questions.map(x => x.key).join() === 'junction:Mars,quest:Old' && r2.items[0].state === 'done';
  });

  T('unlocks: a gate done by an account flag (the Helminth): open once its needs are met, done once the account shows it; an intrinsic of any Railjack class counts', () => {
    const t = U.table(mini, miniGates);
    const open = U.evaluate(t, U.facts(acc({ summary: { mr: 9, standing: [{ name: 'Made-up Guild', rank: 3 }] } })), {}).items.find(i => i.id === 'gate:lab');
    const done = U.evaluate(t, U.facts(acc({ summary: { mr: 9, kairos: { known: true, helminth: true, steelPath: false, unlocked: {} } } })), {}).items.find(i => i.id === 'gate:lab');
    const unknownFlag = U.evaluate(t, U.facts(acc({ summary: { mr: 9, standing: [{ name: 'Made-up Guild', rank: 3 }], kairos: { known: false } } })), {}).items.find(i => i.id === 'gate:lab');
    const boat = U.evaluate(t, U.facts(acc({ nodes: [{ tag: 'SolNode24', completes: 2 }] })), {}).items.find(i => i.id === 'gate:boat');
    const boatLow = U.evaluate(t, U.facts(acc({ summary: { intrinsics: [{ name: 'Railjack Tactical', rank: 4 }] }, nodes: [{ tag: 'SolNode24', completes: 2 }] })), {}).items.find(i => i.id === 'gate:boat');
    return open.state === 'open' && done.state === 'done' && unknownFlag.state === 'ask' && boat.state === 'done' && boatLow.state === 'blocked'
      && U.blockers(boatLow) === 'a Railjack intrinsic class at rank 5 (you have 4)';
  });

  // ---------- the real table, with made-up accounts ----------
  let real = null;
  try { real = U.table(JSON.parse(read('/data/wiki/unlocks.json')), JSON.parse(read('/data/wiki/unlock-gates.json'))); } catch (e) { real = null; }
  const key = name => real.quests[name].key;
  const stage = (mr, questNames, junctions, more) => acc(Object.assign({ summary: Object.assign({ mr, standing: [], intrinsics: [] }, (more || {}).summary || {}),
    quests: questNames.map(n => ({ type: key(n), done: true })),
    nodes: junctions.map(t => ({ tag: t, completes: 1 })).concat((more || {}).nodes || []) }));
  const EARLY = ['Awakening', "Vor's Prize", 'The Teacher'];
  const MID = EARLY.concat(['Once Awake', 'Vox Solaris', 'Heart of Deimos', 'The Archwing', 'Stolen Dreams', 'Howl of the Kubrow']);
  const TWW = MID.concat(['Natah', 'The Second Dream', 'The War Within', 'The New Strange', 'Saya\'s Vigil', 'Rising Tide', 'Chains of Harrow']);
  const ALL_J = ['EarthToVenusJunction', 'VenusToMercuryJunction', 'EarthToMarsJunction', 'MarsToPhobosJunction', 'MarsToCeresJunction', 'CeresToJupiterJunction', 'JupiterToEuropaJunction', 'JupiterToSaturnJunction', 'SaturnToUranusJunction', 'UranusToNeptuneJunction', 'NeptuneToPlutoJunction', 'PlutoToErisJunction', 'ErisToSednaJunction'];

  T('unlocks (the real table): it loads whole: 13 Junctions with their tasks, every quest with a key, every gate sourced with a quoted line found on its page, and no broken link inside it', () => {
    if (!real) return false;
    const noKey = Object.entries(real.quests).filter(([, q]) => !q.key).map(([n]) => n);
    return real.junctions.length === 13 && real.junctions.every(j => j.tasks.length >= 3 && j.src && j.src.url) && noKey.length === 0
      && real.gates.length >= 50 && real.gates.every(g => g.src && /^https:\/\/wiki\.warframe\.com\/w\//.test(g.src.url) && g.src.tag === 'V' && g.src.quote)
      && U.check(real).length === 0 && real.unknown.length >= 5 && real.checks && real.checks.quotesNotFound.length === 0 && real.checks.deadLinks.length === 0;
  });

  T('unlocks (the real table), a new player (Mastery Rank 0, Vor\'s Prize done): The Teacher and the Venus Junction\'s way are first; the Helminth is far off', () => {
    if (!real) return false;
    const r = U.evaluate(real, U.facts(stage(0, ['Awakening', "Vor's Prize"], [])), {}), st = id => r.items.find(i => i.id === id);
    return st('quest:The Teacher').state === 'open' && st('junction:Venus').state === 'blocked' && U.blockers(st('junction:Venus')) === 'the quest The Teacher'
      && st('gate:cetus').state === 'blocked' && st('gate:cetus').steps === 1 && st('gate:helminth').state === 'blocked' && st('gate:trading').state === 'blocked'
      && r.next[0].state === 'open' && r.counts.done === 2;
  });

  T('unlocks (the real table), Mastery Rank 6 part way down the Star Chart: the next Junction is open, Mercury quests open, the Helminth waits on Mastery Rank 8 and the Entrati', () => {
    if (!real) return false;
    const a = stage(6, MID, ['EarthToVenusJunction', 'VenusToMercuryJunction', 'EarthToMarsJunction', 'MarsToPhobosJunction'], { summary: { standing: [{ name: 'Entrati', rank: 1 }] } });
    const r = U.evaluate(real, U.facts(a), {}), st = id => r.items.find(i => i.id === id);
    return st('junction:Ceres').state === 'open' && st('junction:Jupiter').state === 'blocked' && st('gate:cetus').state === 'done' && st('gate:entrati').state === 'done'
      && st('gate:helminth').state === 'blocked' && U.blockers(st('gate:helminth')) === 'Mastery Rank 8 (you have 6); rank 3 with the Entrati (you have 1)'
      && st('gate:trading').state === 'ask' && st('gate:faction-syndicates').state === 'done' && st('quest:The War Within').state === 'blocked'
      && r.questions.some(q => /two-factor/.test(q.text)) && !r.questions.some(q => /Origin System node/.test(q.text));
  });

  T('unlocks (the real table), after The War Within: Sorties wait on Oro, Kuva Liches are open at MR 5, the Lich fight waits on a rank 5 intrinsic, Focus is open in full', () => {
    if (!real) return false;
    const a = stage(9, TWW, ALL_J.slice(0, 11), { summary: { standing: [{ name: 'Entrati', rank: 3 }], intrinsics: [{ name: 'Railjack Piloting', rank: 3 }] } });
    const r = U.evaluate(real, U.facts(a), {}), st = id => r.items.find(i => i.id === id);
    const withOro = U.evaluate(real, U.facts(stage(9, TWW, ALL_J.slice(0, 11), { nodes: [{ tag: 'SolNode24', completes: 1 }] })), {}).items.find(i => i.id === 'gate:sortie');
    return st('gate:sortie').state === 'blocked' && U.blockers(st('gate:sortie')) === 'Oro (Earth) done' && withOro.state === 'done'
      && st('gate:kuva-lich').state === 'done' && st('gate:lich-confrontation').state === 'blocked' && st('gate:focus-all').state === 'done'
      && st('gate:helminth').state === 'open' && st('gate:kuva-fortress').state === 'done' && st('junction:Eris').state === 'open'
      && st('gate:steel-path').state === 'blocked' && st('gate:arbitrations').state === 'ask';
  });

  T('unlocks (the real table), the story done: the Steel Path open shows done by the account, the Tau quest asks about the Reliquary Key, Fornax waits on it', () => {
    if (!real) return false;
    const story = TWW.concat(['Call of the Tempestarii', 'The Deadlock Protocol', 'Apostasy Prologue', 'The Sacrifice', 'Prelude to War', 'The New War', 'Angels of the Zariman', 'Veilbreaker',
      'Whispers in the Walls', 'The Lotus Eaters', 'The Duviri Paradox', 'The Hex', 'The Old Peace', 'Prologue to Tau']);
    const a = stage(22, story, ALL_J, { summary: { standing: [{ name: 'Cavia', rank: 5 }, { name: 'The Hex', rank: 2 }], kairos: { known: true, steelPath: true, helminth: true, unlocked: { deepArchimedea: 0, temporalArchimedea: 0 } } } });
    const r = U.evaluate(real, U.facts(a), {}), st = id => r.items.find(i => i.id === id);
    const keyIn = U.evaluate(real, U.facts(a), { 'ask:Is the Reliquary Key installed in your Railjack?': true }).items.find(i => i.id === 'quest:Tau');
    return st('gate:steel-path').state === 'done' && st('gate:incarnon-genesis').state === 'done' && st('quest:Tau').state === 'ask' && keyIn.state === 'open'
      && st('gate:fornax').state === 'blocked' && st('gate:archon-hunt').state === 'done' && st('gate:deep-archimedea').state === 'ask'
      && st('gate:temporal-archimedea').state === 'blocked' && U.blockers(st('gate:temporal-archimedea')) === 'rank 5 with The Hex (you have 2)'
      && r.counts.done > 60 && r.questions.some(q => /Reliquary Key/.test(q.text));
  });

  T('Kairos > Guided path: the section lists what is open with why and how, asks what the account does not say, and shows the whole table for All content', () => {
    if (!real || typeof guidedPathSection !== 'function') return false;
    const had = { wiki: window.wiki, account: window.account, pd: window.plainDetails };
    if (typeof window.plainDetails !== 'function') window.plainDetails = (k, summary, ...kids) => el('details', { 'data-details': k }, el('summary', {}, summary), ...kids);
    try {
      window.wiki = { unlocks: JSON.parse(read('/data/wiki/unlocks.json')).data, unlockGates: JSON.parse(read('/data/wiki/unlock-gates.json')) };
      window.account = stage(6, MID, ['EarthToVenusJunction', 'VenusToMercuryJunction', 'EarthToMarsJunction', 'MarsToPhobosJunction']);
      guidedState.scope = 'mine';
      const s = guidedPathSection(), text = s.textContent;
      const counts = s.querySelector('[data-guided-counts]');
      guidedState.scope = 'all';
      const all = guidedPathSection();
      window.account = undefined; guidedState.scope = 'mine';
      const none = guidedPathSection();
      return s.querySelector('h2').textContent === 'Guided path' && !!counts && /Open now/.test(text) && /Ceres Junction/.test(text) && /Why: /.test(text) && /How: /.test(text)
        && /two-factor/.test(text) && s.querySelectorAll('a[href^="https://wiki.warframe.com/w/"]').length > 3 && !/undefined|null|\[object/.test(text)
        && all.querySelectorAll('table.data').length === 6 && /needs your account/.test(none.textContent) && none.querySelectorAll('table.data').length === 6;
    } finally {
      guidedState.scope = 'mine';
      window.wiki = had.wiki; window.account = had.account; if (had.pd === undefined) delete window.plainDetails;
    }
  });
})(window.PantheonTest);
