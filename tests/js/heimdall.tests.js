// Heimdall's words for the game's internal names (s59): the owner's Fornax bounty of 2026-12-11 showed the node as
// "TauNode120" and an attacker's weapon as "TscSoldatoQuadPistols". The helper's side is checked in Test-Pantheon.ps1.
'use strict';

(function (T) {
  T('Heimdall (s59): where a mission is, from the node\'s name in the game data, with the type only when the name does not say it', () => {
    const had = Object.prototype.hasOwnProperty.call(window, 'placeLabel');
    const bare = heimdallWhere({ missionType: 'MT_RACKET', node: 'TauNode120' }) === 'racket · TauNode120';
    window.placeLabel = a => ({ TauNode120: 'Racket (FORNAX)', TauNode124: 'SURVIVAL (FORNAX)', Node7: 'Apollodorus (Mercury)' })[a.node] || a.node;
    try {
      return bare && heimdallWhere({ missionType: 'MT_RACKET', node: 'TauNode120' }) === 'Racket (FORNAX)' &&
        heimdallWhere({ missionType: 'MT_SURVIVAL', node: 'TauNode124' }) === 'SURVIVAL (FORNAX)' &&
        heimdallWhere({ missionType: 'MT_SURVIVAL', node: 'Node7' }) === 'survival · Apollodorus (Mercury)' &&
        heimdallWhere({ node: 'Node7' }) === 'Apollodorus (Mercury)';
    } finally { if (!had) delete window.placeLabel; }
  });
  T('Heimdall (s59): the challenges card: a bounty\'s own challenge, each step and finished one, no counts the log does not give', () => {
    const a = { kind: 'mission', job: { name: 'Kill Eximus (easy)', doneAt: 5 },
      challenges: [{ name: 'Casino node B', steps: 12, doneAt: 9 }, { name: 'Casino node E', steps: 1, doneAt: 0 }, { name: 'Junkyard node D', steps: 0, doneAt: 7 }] };
    const c = heimdallChallengeLines(a);
    const none = heimdallChallengeCard({ kind: 'mission', challenges: [] }) === null && heimdallChallengeCard({ kind: 'hub', challenges: a.challenges }) === null;
    const open = heimdallChallengeLines({ kind: 'mission', job: { name: 'Kill Black Rain Enemies (hard)', doneAt: 0 }, challenges: [] });
    return none && c.value === '3 complete · 13 steps reached' &&
      c.lines.join('|') === 'Bounty: Kill Eximus (easy), done|Casino node B · complete (12 steps this mission)|Casino node E · 1 step reached|Junkyard node D · complete' &&
      open.value === 'In progress' && open.lines[0] === 'Bounty: Kill Black Rain Enemies (hard), not done yet';
  });
  T('Heimdall (s59): each challenge\'s count from the account file, with when it was read; none where the file has none', () => {
    const at = new Date(2026, 11, 11, 2, 34, 4).getTime();
    const a = { kind: 'mission', job: { key: 'TauKillEximusEasyChallenge', name: 'Kill Eximus (easy)', doneAt: 5 },
      challenges: [{ key: 'CasinoNodeBChallenge', name: 'Casino node B', steps: 12, doneAt: 9 }, { key: 'DocksNodeCChallenge', name: 'Docks node C', steps: 2, doneAt: 0 }] };
    const c = heimdallChallengeLines(a, { counts: { CasinoNodeBChallenge: 1350, DocksNodeCChallenge: 25 }, at });
    const when = ' at the account read of ' + heimdallClock(at);
    const plain = heimdallChallengeLines(a, { counts: { DocksNodeCChallenge: 25 }, at: null });
    return c.lines[0] === 'Bounty: Kill Eximus (easy), done' && c.lines[1] === 'Casino node B · complete (12 steps this mission) · ' + (1350).toLocaleString() + ' in all' + when &&
      c.lines[2] === 'Docks node C · 2 steps reached · 25 in all' + when && plain.lines[1] === 'Casino node B · complete (12 steps this mission)' &&
      plain.lines[2] === 'Docks node C · 2 steps reached · 25 in all at the last account read' && heimdallChallengeLines(a).lines[2] === 'Docks node C · 2 steps reached';
  });
  T('Heimdall (s59): with the Ante screen\'s target the count reads as the screen does (40/100); without one, as a total', () => {
    const a = { kind: 'mission', challenges: [{ key: 'JunkyardNodeEChallenge', name: 'Elder Rustgarden Ante 5: Kill Vomvalysts', target: 100, steps: 3, doneAt: 0 },
      { key: 'CasinoNodeBChallenge', name: 'Lastbloom Lounge Ante 2', target: null, steps: 1, doneAt: 9 }] };
    const c = heimdallChallengeLines(a, { counts: { JunkyardNodeEChallenge: 40, CasinoNodeBChallenge: 300 }, at: null });
    return c.lines[0] === 'Elder Rustgarden Ante 5: Kill Vomvalysts · 3 steps reached · 40/100 at the last account read' &&
      c.lines[1] === 'Lastbloom Lounge Ante 2 · complete (1 step this mission) · 300 in all at the last account read';
  });
  T('Heimdall (s59): Fornax\'s Racket and Mayhem on the Objective card: district and chips, danger level and hit squads', () => {
    const text = a => [].concat(heimdallActivityCards(a, 100000, {})).flat().filter(Boolean).map(c => c.textContent).join(' | ');
    const base = { kind: 'mission', state: 'playing', startedAt: 1000, node: 'TestNode', bosses: [], downs: [], challenges: [] };
    const rk = text(Object.assign({}, base, { missionType: 'MT_RACKET', objective: { mode: 'racket', detail: { state: 3, district: 2, districtChips: 2000, chips: 5500, cleared: 1, loadCap: 2000, carryCap: 4000 } } }));
    const mh = text(Object.assign({}, base, { missionType: 'MT_MAYHEM', objective: { mode: 'mayhem', detail: { state: 'KILL_HIT_SQUAD', level: 2, squadAt: 70000, squadSize: 3, squadLevel: '205-210', squads: 2, squadsKilled: 1, score: 1500 } } }));
    return rk.includes('District 2: 2,000 chips delivered') && rk.includes('Deliver chips to the recipients (up to 2,000 a delivery)') && rk.includes('5,500 chips in all · 1 district cleared · you carry up to 4,000') &&
      mh.includes('Danger level 2') && mh.includes('Hit squad of 3, level 205-210 for') && mh.includes('1,500 destruction points · 1 of 2 hit squads killed');
  });  T('Heimdall (s59): an attacker\'s weapon in words; an enemy\'s body (…Suit, …PowerSuit) is no weapon and gives none', () =>
    heimdallWeapon('TscSoldatoQuadPistols') === 'pistols' && heimdallWeapon('EsoptrolystDashTrigger') === 'a dash attack' && heimdallWeapon('MadeUpThing') === '' &&
    heimdallWeapon('TscEsoptrolystSuitC') === '' && heimdallWeapon('TscVulchieUnclePowerSuit') === '' && heimdallWeapon('') === '' && heimdallWeapon(null) === '');
  // (Bug hunt 2026-12-17, BH-001) The once-a-second look: one at a time, and a late answer after Heimdall was left
  // draws nothing (it used to put Heimdall back over the page opened since).
  const heimdallLook = async (leaveFirst) => {
    const had = { cur: Object.prototype.hasOwnProperty.call(window, 'current'), show: window.show, data: heimdallData, sig: heimdallSig, problem: heimdallProblem };
    let asked = 0, shown = 0, answer;
    window.current = 'heimdall'; window.show = () => { shown++; };
    try {
      const ask = () => { asked++; return new Promise(r => { answer = r; }); };
      const first = heimdallTick(ask); const second = heimdallTick(ask);   // the second finds the first still waiting
      await second;
      if (leaveFirst) window.current = 'muninn';
      answer({ marker: 'late answer' }); await first;
      return { asked, shown, kept: !!(heimdallData && heimdallData.marker === 'late answer') };
    } finally {
      if (had.cur) window.current = undefined; else delete window.current;
      if (had.show) window.show = had.show; else delete window.show;
      heimdallData = had.data; heimdallSig = had.sig; heimdallProblem = had.problem; heimdallAsking = false;
    }
  };
  // The looks share Heimdall's state: the test below waits for this one to end.
  const bh001 = (async () => {
    const left = await heimdallLook(true), stayed = await heimdallLook(false);
    if (left.asked === 1 && left.shown === 0 && left.kept === false && stayed.asked === 1 && stayed.shown === 1 && stayed.kept === true) return true;
    throw new Error('left ' + JSON.stringify(left) + ', stayed ' + JSON.stringify(stayed));
  })();
  T('Heimdall (bug hunt BH-001): a look waits for the one before it; an answer after Heimdall was left draws nothing', () => bh001);
  T('Heimdall (2026-12-27): the running time leaves out the pause menu, and stands still while it is open', () => {
    const t0 = 1700000000000, words = (o, at) => {
      const a = Object.assign({ kind: 'mission', state: 'playing', name: 'Made-up mission', node: 'TestNode', startedAt: t0, squad: 1, players: [], bosses: [], downs: [], challenges: [], objective: { mode: 'survival', clockAt: t0 + 10000 } }, o);
      const box = el('div', {}, ...heimdallActivityCards(a, t0 + 100000, { writing: true })); heimdallClockTick(box, at); return box.textContent;
    };
    const open = words({ pausedAt: t0 + 60000, pausedMs: 0 }, t0 + 200000), after = words({ pausedMs: 40000 }, t0 + 100000);
    return open.includes('Running for 1 min') && open.includes('0:50') && open.includes('paused') && after.includes('Running for 1 min') && !after.includes('paused');
  });
  // (2026-12-18, the owner: "the Heimdall page keeps flashing every second") The page was drawn again every second
  // because the second was part of what told a change. Now the same answer draws nothing again: the running times
  // are written in place, and an answer that changed is drawn into the nodes already there.
  T('Heimdall (2026-12-18): with the same answer a tick does not draw the page again, and the running time still moves', async () => {
    await bh001.catch(() => null);
    const base = Date.now(), realNow = Date.now;
    const had = { cur: Object.prototype.hasOwnProperty.call(window, 'current'), show: window.show, render: window.renderHeimdall, data: heimdallData, sig: heimdallSig, problem: heimdallProblem };
    const answer = squad => ({ setting: 'on', live: { found: true, writing: true, activity: { kind: 'mission', state: 'playing', name: 'Made-up mission', node: 'TestNode',
      startedAt: base - 5000, squad, players: [], bosses: [], downs: [], challenges: [], objective: {} } } });
    const main = el('div', { id: 'main' });
    let shown = 0, drawn = 0, clock = base;
    window.current = 'heimdall';
    window.renderHeimdall = () => { drawn++; return heimdallActivityCards(heimdallData.live.activity, Date.now(), heimdallData.live); };
    window.show = () => { shown++; main.dataset.view = 'heimdall'; main.replaceChildren(...renderHeimdall()); };
    Date.now = () => clock;
    document.body.append(main);
    try {
      heimdallSig = '';
      await heimdallTick(() => Promise.resolve(answer(1)));
      const running = () => [...main.querySelectorAll('.heimdall-tick')].find(n => /^Running for /.test(n.textContent));
      const first = running(), title = main.querySelector('.card h2'), text0 = first && first.textContent;
      clock = base + 5000;
      await heimdallTick(() => Promise.resolve(answer(1)));
      const text1 = running() && running().textContent;
      const quiet = shown === 1 && drawn === 1 && running() === first;
      clock = base + 6000;
      await heimdallTick(() => Promise.resolve(answer(2)));   // a real change: drawn into the same nodes
      const kept = shown === 1 && drawn === 2 && running() === first && main.querySelector('.card h2') === title && main.textContent.includes('2 players');
      if (quiet && kept && text0 === 'Running for 5 s' && text1 === 'Running for 10 s' && running().textContent === 'Running for 11 s') return true;   // (polish pass 4) with its unit
      throw new Error(JSON.stringify({ shown, drawn, quiet, kept, text0, text1, last: running() && running().textContent }));
    } finally {
      Date.now = realNow; main.remove();
      if (had.cur) window.current = undefined; else delete window.current;
      if (had.show) window.show = had.show; else delete window.show;
      window.renderHeimdall = had.render;
      heimdallData = had.data; heimdallSig = had.sig; heimdallProblem = had.problem; heimdallAsking = false;
    }
  });
  // (2026-12-19, resilience) With the helper not answering, the looks back off (5 s, 15 s, a minute) and the page says
  // live data is paused; the first answer goes back to once a second. Runs after the tests above (they share the state).
  const earlier = window.PantheonTestPending.slice();
  T('Heimdall (resilience): no answer backs off 5 s, 15 s, then a minute, saying live data is paused; Try again asks at once; an answer goes back to every second', async () => {
    await Promise.all(earlier.map(p => p.catch(() => null)));
    const realNow = Date.now, had = { cur: Object.prototype.hasOwnProperty.call(window, 'current'), show: window.show, data: heimdallData, sig: heimdallSig, problem: heimdallProblem, miss: heimdallMiss };
    let clock = 1000000, asked = 0, up = false;
    Date.now = () => clock; window.current = 'heimdall'; window.show = () => {};
    const ask = () => { asked++; return up ? Promise.resolve({ setting: 'off' }) : Promise.reject(new Error('down')); };
    try {
      heimdallMiss = { count: 0, nextAt: 0 };
      await heimdallTick(ask);                       // 1st miss: next in 5 s
      const p1 = heimdallProblem, wait1 = heimdallMiss.nextAt - clock;
      clock += 4000; await heimdallTick(ask);         // too soon: not asked
      const quiet = asked === 1;
      clock += 1000; await heimdallTick(ask);         // 2nd miss: next in 15 s
      const wait2 = heimdallMiss.nextAt - clock;
      clock += 15000; await heimdallTick(ask);        // 3rd miss: a minute
      const wait3 = heimdallMiss.nextAt - clock;
      clock += 60000; await heimdallTick(ask);        // 4th miss: still a minute
      const wait4 = heimdallMiss.nextAt - clock;
      const drawn = renderHeimdall().map(n => n.textContent).join(' ');
      up = true; heimdallMiss.nextAt = 0; await heimdallTick(ask);   // Try again: at once, and it answers
      const back = heimdallMiss.count === 0 && heimdallMiss.nextAt === 0 && heimdallProblem === null;
      clock += 1000; const n0 = asked; await heimdallTick(ask);
      const r = { p1, wait1, quiet, wait2, wait3, wait4, back, again: asked === n0 + 1, paused: /Live data paused/.test(drawn) && /Try again/.test(drawn) && /Asking again in 60 s/.test(drawn) };
      if (/Live data paused/.test(p1) && wait1 === 5000 && quiet && wait2 === 15000 && wait3 === 60000 && wait4 === 60000 && back && r.again && r.paused) return true;
      throw new Error(JSON.stringify(r));
    } finally {
      Date.now = realNow; if (heimdallTimer) heimdallTimer.stop(); heimdallTimer = null;
      if (had.cur) window.current = undefined; else delete window.current;
      if (had.show) window.show = had.show; else delete window.show;
      heimdallData = had.data; heimdallSig = had.sig; heimdallProblem = had.problem; heimdallMiss = had.miss; heimdallAsking = false;
    }
  });
})(window.PantheonTest);
// (2026-12-19, polish pass 3) "What happened" newest first by time, a trade written late placed by its own time.
(function (T) {
  T('Heimdall: what happened is newest first by time, the same time in the log\'s order', () => {
    if (typeof heimdallNewestFirst !== 'function') return false;
    const ev = [{ at: 100, text: 'a' }, { at: 300, text: 'b' }, { at: 300, text: 'c' }, { at: 200, text: 'trade written late' }];
    return heimdallNewestFirst(ev).map(e => e.text).join() === 'c,b,trade written late,a' && heimdallNewestFirst(null).length === 0;
  });
})(window.PantheonTest);
// (2026-12-19, polish pass 4) A trade is not listed twice; a length that stands alone has its unit.
(function (T) {
  T('Heimdall: trades and purchases are left out of what happened where their own table shows them', () => {
    if (typeof heimdallFeed !== 'function') return false;
    const ev = [{ at: 1, kind: 'mission', text: 'm' }, { at: 2, kind: 'trade', text: 't' }, { at: 3, kind: 'purchase', text: 'p' }];
    return heimdallFeed(ev, true).map(e => e.text).join() === 'm' && heimdallFeed(ev, false).map(e => e.text).join() === 'p,t,m';
  });
  T('Heimdall: "Stayed 1 min 20 s", not "Stayed 1:20"', () => {
    if (typeof heimdallSpanWords !== 'function') return false;
    const S = heimdallSpanWords;
    return S(80000) === '1 min 20 s' && S(45000) === '45 s' && S(12 * 60000 + 5000) === '12 min' && S(65 * 60000) === '1 h 5 min' && S(3600000) === '1 h' && S(-1) === '';
  });
})(window.PantheonTest);
// (0.1.89, page costs C) A new line on top of "What happened" puts in one row: the rows already there are kept, with
// their text as it was (matched by the event, not by their place); a line gone is taken out.
(function (T) {
  T('Heimdall (page costs C): a new event puts in one row and keeps the others as they are', () => {
    if (typeof heimdallMorph !== 'function' || typeof heimdallKeyed !== 'function') return false;
    const row = (id, text) => heimdallKeyed(el('tr', {}, el('td', { class: 'dim' }, String(id)), el('td', {}, text)), 'id' + id);
    const table = el('table', { class: 'data' }, row(2, 'b'), row(1, 'a'));
    const [b, a] = [...table.children];
    let writes = 0;
    const mo = new MutationObserver(l => { writes += l.length; });
    mo.observe(table, { subtree: true, childList: true, characterData: true });
    heimdallMorph(table, [row(3, 'c'), row(2, 'b'), row(1, 'a')]);
    const records = mo.takeRecords().length + writes;
    const kept = table.children.length === 3 && table.children[1] === b && table.children[2] === a && table.children[0].textContent === '3c';
    heimdallMorph(table, [row(4, 'd'), row(3, 'c'), row(2, 'b, changed')]);   // a new one on top, one changed, the oldest gone
    mo.disconnect();
    const after = [...table.children].map(r => r.textContent).join();
    return kept && records === 1 && after === '4d,3c,2b, changed' && table.children[2] === b && !a.isConnected;
  });
  T('Heimdall (page costs C): while the game writes, the time of the log\'s last line alone is no change; once it stops, it is', () => {
    if (typeof heimdallSigOf !== 'function') return false;
    const at = (writing, ms, text) => ({ setting: 'on', live: { found: true, writing, lastLineMs: ms, events: [{ id: 1, text }] } });
    return heimdallSigOf(at(true, 1000, 'a')) === heimdallSigOf(at(true, 2000, 'a')) && heimdallSigOf(at(true, 1000, 'a')) !== heimdallSigOf(at(true, 1000, 'b')) &&
      heimdallSigOf(at(false, 1000, 'a')) !== heimdallSigOf(at(false, 2000, 'a')) && heimdallSigOf(null) === 'null';
  });
  // (2026-12-23) An Archimedea chain's mission on the Objective card: its place, mode, Elite when the helper could tell,
  // deviation and risks by the game's names. Made-up activities.
  T('Heimdall (2026-12-23): "Mission 2 of 3: Mirror Defense, Elite. Deviation: Eroding Senses. Risks: ..."; nothing of Elite when it is not known; no line outside a chain', () => {
    const two = heimdallArchimedeaLine({ missionType: 'MT_DEFENSE', archimedea: { kind: 'CT_LAB', n: 2, of: 3, elite: true, deviation: 'HostileSecurity', risks: ['AntiMaterialWeapons', 'EMPBlackHole'] } });
    const one = heimdallArchimedeaLine({ missionType: 'MT_ARTIFACT', archimedea: { kind: 'CT_LAB', n: 1, of: 3, elite: null, deviation: 'StickyFingers', risks: [] } });
    const hex = heimdallArchimedeaLine({ missionType: 'MT_DEFENSE', archimedea: { kind: 'CT_HEX', n: 3, of: 3, elite: false, deviation: null, risks: ['MadeUpRisk'] } });
    return two === 'Mission 2 of 3: Mirror Defense, Elite. Deviation: Eroding Senses. Risks: Commanding Culverins, Alluring Arcocanids' &&
      one === 'Mission 1 of 3: Disruption. Deviation: Engorged Gruzzlings' && hex === 'Mission 3 of 3: Defense, Normal. Risks: Made Up Risk' &&
      heimdallArchimedeaLine({ missionType: 'MT_DEFENSE' }) === null || [two, one, hex].join(' | ');
  });
  // (2026-12-25) Pontis Tower's two Railjack missions: the step asked for now, and a card with their stages.
  T('Heimdall (2026-12-25): a Railjack mission with stages shows its step now, the security nodes, and each stage as done, now or to come', () => {
    const t = Date.now() - 600000;
    const a = { kind: 'mission', name: 'Made Up Run', state: 'playing', startedAt: t, players: [], downs: [], bosses: [], challenges: [], events: [], objective: { mode: 'railjob', detail: {
      rjWith: 'Garuda', rjStep: 'Destroy the cargo', rjNodes: 3, rjNodesOf: 3, rjStages: [{ name: 'The satellites', at: t, doneAt: t + 185000 }, { name: 'The cargo', at: t + 185000 }, { name: 'The Comet Shredder' }, { name: "Ash's ship" }] } } };
    const text = [].concat(heimdallActivityCards(a, Date.now(), {})).flat().filter(Boolean).map(c => c.textContent).join(' | ');
    return ['Destroy the cargo', 'Stage 2 of 4: The cargo', 'Garuda fights beside you', 'security nodes 3 of 3', '1 of 4 done', '1. The satellites: done in 3:05', '2. The cargo: now, since ', '3. The Comet Shredder4.'].every(x => text.includes(x)) || text;
  });
  T('Heimdall (2026-12-28): the radio lines stand in the order they were said, by the mission\'s time, a picked one marked; a mission without any shows nothing', () => {
    const own = typeof plainDetails === 'undefined'; if (own) window.plainDetails = (k, s, ...kids) => el('details', {}, el('summary', {}, s), ...kids);
    try {
      const t = 1700000000000, l = (s, text, more) => Object.assign({ at: t + s * 1000, text, topic: '', who: '', told: false }, more);
      const box = el('div', {}, ...heimdallRadio({ startedAt: t, radio: [l(125, 'Ikki: second', { told: true }), l(131, 'Ikki: second'), l(61, 'Ikki: first', { words: 'Made up words' })] })), rows = [...box.querySelectorAll('tr')].slice(1);
      return rows.length === 2 && /^1:01.*first.*Made up words/.test(rows[0].textContent) && /^2:05.*\u00d72/.test(rows[1].textContent) && rows[1].className === 'live-notify' && /Ikki: second/.test(box.querySelector('strong').textContent) &&
        /All 3 lines/.test(box.textContent) && heimdallRadio({ startedAt: t }).length === 0 && heimdallRadio(null).length === 0;
    } finally { if (own) delete window.plainDetails; }
  });
  // (2026-12-25) Whose companion went down: yours, a squad mate's, or not known.
  T('Heimdall (2026-12-25): the Companions card counts yours, each squad mate\'s and those of nobody known apart; a companion\'s down is never in a player\'s count', () => {
    const t = Date.now() - 600000, fall = (what, who, owner, up) => ({ what, who, owner, how: 'downed', at: t, revivedAt: up ? t + 5000 : 0 });
    const a = { kind: 'mission', name: 'Made Up Run', state: 'playing', startedAt: t, squad: 2, players: ['MadeUpTenno', 'OtherTenno'], bosses: [], challenges: [], events: [], objective: {},
      downs: [fall('companion', 'ZanukaPetAvatar12', 'MadeUpTenno', true), fall('companion', 'ZanukaPetAvatar12', 'MadeUpTenno', true), fall('companion', 'ZanukaPetAvatar13', 'OtherTenno', false), fall('companion', 'Madeupname', null, true), fall('player', 'OtherTenno', null, true), fall('unknown', 'Somebody', null, false)] };
    const text = [].concat(heimdallActivityCards(a, Date.now(), { self: 'MadeUpTenno' })).flat().filter(Boolean).map(c => c.textContent).join(' | ');
    return ['Yours: 2 downs, 2 back up', 'OtherTenno\u2019s: 1 down, 0 back up', 'Not known whose: 1 down, 1 back up', 'OtherTenno \u00b7 1 down', 'the log does not say): 1'].every(x => text.includes(x)) && !/You \u00b7 \d down/.test(text) || text;
  });
})(window.PantheonTest);