// Tests for timing (app/js/engine/kairos.js), over a made-up world and a made-up checklist.
'use strict';

(function (T) {
  const K = window.PantheonKairos;
  const MIN = 60000, HOUR = 3600000, DAY = 86400000, WEEK = 7 * DAY;
  // Monday 4 January 2027 00:00 UTC is a weekly reset (day 20,822 since 1970; day 4 was the first Monday).
  const MONDAY = 20822 * DAY;
  const NOW = MONDAY + 2 * DAY + 18 * HOUR + 30 * MIN;   // Wednesday 18:30 UTC
  const world = {
    sortie: { boss: 'SORTIE_BOSS_ALAD', from: NOW - 90 * MIN, to: NOW - 90 * MIN + DAY, missions: [] },
    archon: { boss: 'SORTIE_BOSS_BOREAL', from: MONDAY, to: MONDAY + WEEK, missions: [] },
    circuit: { from: MONDAY, to: MONDAY + WEEK, normal: ['Garuda', 'Baruuk'], hard: ['Lex', 'CeramicDagger'] },
    trader: { node: 'EarthHUB', from: NOW - HOUR, to: NOW + DAY, items: ['/Lotus/StoreItems/Upgrades/Mods/Test/PrimedTest'] },
    deal: { item: '/Lotus/StoreItems/Weapons/Test/Kunai', to: NOW + 3 * HOUR, discount: 20, price: 140, total: 100, sold: 5 },
    boosters: [{ type: 'GAMEPLAY_PICKUP_AMOUNT', value: 2, from: NOW - DAY, to: NOW + 5 * HOUR }],
    nightwave: { season: 18, to: NOW + 20 * DAY },
    invasions: [{ node: 'SolNode1', rewards: [{ item: '/Lotus/Types/Items/Research/EnergyComponent', count: 3 }] }],
    alerts: [{ node: 'SolNode2', type: 'MT_TERRITORY', to: NOW + 2 * HOUR, rewards: [{ item: '/Lotus/Types/Items/MiscItems/UtilityUnlocker', count: 1 }] }, { node: 'SolNode3', to: NOW - HOUR, rewards: [{ item: '/Lotus/Types/Items/Research/EnergyComponent', count: 1 }] }],
    vault: { from: MONDAY - WEEK, to: NOW + 2 * DAY, items: ['/Lotus/StoreItems/Powersuits/Test/SarynPrime', '/Lotus/StoreItems/Types/Game/Projections/TestRelic', '/Lotus/StoreItems/Types/Game/Projections/OtherRelic'] },
    cetusTo: NOW + 30 * MIN
  };

  T('kairos: the day starts at 00:00 UTC and the week on Monday 00:00 UTC', () =>
    K.dayStart(NOW) === MONDAY + 2 * DAY && K.weekStart(NOW) === MONDAY && K.weekStart(MONDAY) === MONDAY && K.weekStart(MONDAY - 1) === MONDAY - WEEK &&
    K.periodEnd('day', NOW) === MONDAY + 3 * DAY && K.periodEnd('week', NOW) === MONDAY + WEEK && new Date(MONDAY).getUTCDay() === 1);
  T('kairos: a length of time is said in days and hours, hours and minutes, or minutes', () =>
    K.span(2 * DAY + 3 * HOUR + 5 * MIN) === '2 d 3 h' && K.span(4 * HOUR + 10 * MIN) === '4 h 10 min' && K.span(25 * MIN + 59000) === '25 min' && K.span(30000) === 'under a minute' && K.span(0) === '' && K.span(3 * DAY) === '3 d');
  T('kairos: Cetus and the Cambion Drift follow the bounties\' expiry: 100 minutes of day, 50 of night, night ending there', () => {
    const at = now => K.cycles({ cetusTo: world.cetusTo }, now).find(c => c.id === 'cetus');
    const night = at(NOW), day = at(NOW - 60 * MIN), later = at(world.cetusTo + 10 * MIN), drift = K.cycles({ cetusTo: world.cetusTo }, NOW).find(c => c.id === 'cambion');
    return night.state === 'Night' && night.to === world.cetusTo && night.next === 'Day' && night.measured === true &&
      day.state === 'Day' && day.to === world.cetusTo - 50 * MIN && later.state === 'Day' && later.to === world.cetusTo + 100 * MIN && drift.state === 'Vome' && drift.to === world.cetusTo;
  });
  T('kairos: every clock says how long its current state lasts in all, never less than what is left of it (the rings on the page): a Cetus night 50 min, Earth 4 h, a Duviri mood 2 h, a warm Vallis 6 min 40 s', () => {
    const all = K.cycles({ cetusTo: world.cetusTo, zarimanTo: NOW + HOUR }, NOW);
    const night = all.find(c => c.id === 'cetus'), warm = K.cycles(null, 1770234408000 + 1600000 * 1000 + 60000).find(x => x.id === 'vallis');
    return all.length >= 5 && all.every(c => c.length > 0 && c.to - NOW <= c.length + 1) && (night.state === 'Night' ? night.length === 50 * MIN : night.length === 100 * MIN) &&
      all.find(c => c.id === 'earth').length === 4 * HOUR && all.find(c => c.id === 'duviri').length === 2 * HOUR && all.find(c => c.id === 'zariman').length === 150 * MIN && warm.length === 400000;
  });
  T('kairos: without the world state there is no Cetus clock, and the worked-out clocks say so', () => {
    const c = K.cycles(null, NOW), ids = c.map(x => x.id).join();
    const vallisWarm = K.cycles(null, 1770234408000 + 1600000 * 1000 + 60000).find(x => x.id === 'vallis'), vallisCold = K.cycles(null, 1770234408000 + 500000).find(x => x.id === 'vallis');
    const earth = K.cycles(null, 8 * HOUR * 1000 + HOUR).find(x => x.id === 'earth'), duviri = K.cycles(null, 52000 + 10 * HOUR * 500 + 2 * HOUR + MIN).find(x => x.id === 'duviri');
    return ids === 'vallis,earth,duviri' && !K.cycles({ cetusTo: 0, zarimanTo: 0 }, NOW).some(x => x.id === 'zariman') && c.every(x => x.measured === false && x.to > NOW) && vallisWarm.state === 'Warm' && vallisWarm.to - (1770234408000 + 1600000 * 1000 + 60000) === 340000 &&
      vallisCold.state === 'Cold' && vallisCold.next === 'Warm' && earth.state === 'Day' && earth.to - (8 * HOUR * 1000 + HOUR) === 3 * HOUR && duviri.state === 'Fear' && duviri.next === 'Joy';
  });
  T('kairos: the Zariman changes hands every 2.5 hours where its bounties expire, counted from a fixed Corpus spell', () => {
    // A Corpus spell ended on 14 June 2022 05:00 UTC, and one ends every 5 hours after (bounties expire 5 seconds later).
    const start = 1655182800000, end = start + 5 * HOUR + 5000;
    const z = now => K.cycles({ zarimanTo: end }, now).find(c => c.id === 'zariman');
    const corpus = z(end - HOUR), grineer = z(end + HOUR), again = z(end + 3 * HOUR), old = z(end - 4 * HOUR);
    return corpus.state === 'Corpus' && corpus.to === end && corpus.next === 'Grineer' && corpus.measured === true && grineer.state === 'Grineer' && grineer.to === end + 150 * MIN &&
      again.state === 'Corpus' && again.to === end + 300 * MIN && old.state === 'Grineer' && old.to === end - 150 * MIN;
  });
  T('kairos: the timeline lists what ends when, soonest first, with Baro leaving while he is here and arriving while he is not', () => {
    const t = K.timeline(world, NOW), by = id => t.find(e => e.id === id);
    const away = K.timeline(Object.assign({}, world, { trader: { node: 'EarthHUB', from: NOW + 3 * DAY, to: NOW + 5 * DAY, items: [] } }), NOW).find(e => e.id === 'baro');
    return t.every((e, i) => i === 0 || (e.from || e.to) >= (t[i - 1].from || t[i - 1].to)) && t[0].id === 'deal' && by('daily').to === MONDAY + 3 * DAY && by('weekly').to === MONDAY + WEEK &&
      by('sortie').detail === 'Alad V' && /Archon Boreal \(Azure Archon Shard\)/.test(by('archon').detail) && /Garuda, Baruuk/.test(by('circuit').detail) && /Lex, Ceramic Dagger/.test(by('circuit').detail) &&
      by('baro').name === 'Baro Ki\'Teer leaves' && by('baro').to === NOW + DAY && by('booster0').name === 'Double resources picked up' && /20% off, 95 of 100 left/.test(by('deal').detail) &&
      away.name === 'Baro Ki\'Teer arrives' && away.detail === 'at ' + window.PantheonLabels.name('EarthHUB') && away.detail !== 'at EarthHUB' && away.from === NOW + 3 * DAY && away.to === 0 && K.timeline(null, NOW).map(e => e.id).join() === 'daily,weekly';
  });
  T('kairos: what is coming up projects the Archon Hunt in its order and Baro every two weeks', () => {
    const u = K.upcoming(world, NOW, 4), resets = u.filter(e => e.name === 'Weekly reset'), baro = u.filter(e => /Baro/.test(e.name));
    return resets.length === 4 && resets[0].at === MONDAY + WEEK && /Archon Amar \(Crimson/.test(resets[0].detail) && /Archon Nira \(Amber/.test(resets[1].detail) && /Archon Boreal \(Azure/.test(resets[2].detail) &&
      baro.length === 2 && baro[0].at === world.trader.from + 14 * DAY && baro[1].at === world.trader.from + 28 * DAY && u.some(e => e.name === 'Nightwave ends') && u.every((e, i) => i === 0 || e.at >= u[i - 1].at) &&
      K.upcoming(null, NOW, 2).length === 2 && K.upcoming(null, NOW, 2)[0].detail === '';
  });
  T('kairos: a tick counts inside its own day or week only, and the Sortie keeps its own hours', () => {
    const state = { done: { standing: NOW - HOUR, focus: MONDAY + DAY, archon: MONDAY + HOUR, circuit: MONDAY - HOUR, sortie: NOW - 2 * HOUR, ownabc123: NOW - MIN }, custom: [{ id: 'ownabc123', name: 'Feed the kubrow', period: 'day' }], hidden: ['clem'] };
    const c = K.checklist(state, NOW, world), task = id => c.day.concat(c.week).find(t => t.id === id);
    const plain = K.checklist(state, NOW, null).day.find(t => t.id === 'sortie');
    return task('standing').done && !task('focus').done && task('archon').done && !task('circuit').done && task('ownabc123').done && task('ownabc123').custom &&
      !task('sortie').done && task('sortie').to === world.sortie.to && plain.done && plain.to === MONDAY + 3 * DAY &&     // ticked before today's Sortie began
      !task('clem') && c.hidden.length === 1 && c.hidden[0].id === 'clem' && c.left.day === c.day.filter(t => !t.done).length && c.left.week === c.week.length - 1 &&
      c.ends.day === MONDAY + 3 * DAY && c.ends.week === MONDAY + WEEK && K.checklist(null, NOW).left.day === K.TASKS.filter(t => t.period === 'day').length;
  });
  // R147: Nightwave acts from the world state, marked done from the inventory's act history.
  const nwWorld = Object.assign({}, world, { nightwave: { season: 18, tag: 'RadioLegionIntermission16Syndicate', to: NOW + 20 * DAY, acts: [
    { id: 'aa01', path: '/Lotus/Types/Challenges/Seasons/Daily/SeasonDailyCodexScan', daily: true, from: MONDAY + DAY, to: MONDAY + 4 * DAY },
    { id: 'aa02', path: '/Lotus/Types/Challenges/Seasons/Daily/SeasonDailyKillEnemiesWithFire', daily: true, from: MONDAY + 2 * DAY, to: MONDAY + 5 * DAY },
    { id: 'aa03', path: '/Lotus/Types/Challenges/Seasons/Weekly/SeasonWeeklyPermanentKillEximus16', from: MONDAY, to: MONDAY + WEEK },
    { id: 'aa04', path: '/Lotus/Types/Challenges/Seasons/WeeklyHard/SeasonWeeklyHardCompleteSortie', from: MONDAY, to: MONDAY + WEEK },
    { id: 'aa05', path: '/Lotus/Types/Challenges/Seasons/Weekly/SeasonWeeklyOld', from: MONDAY - WEEK, to: MONDAY }] } });
  const info = p => /KillEximus/.test(p) ? { name: 'Eximus Eliminator', required: 30, standing: 4500 } : null;
  T('kairos: running Nightwave acts are listed, done from the act history, with progress and names (R147)', () => {
    const a = K.nightwaveActs(nwWorld, { history: [{ challenge: 'SeasonDailyCodexScan', id: 'AA01' }, { challenge: 'SeasonWeeklyHardCompleteSortie', id: 'aa04' }, { challenge: 'SeasonWeeklyPermanentKillEximus16', id: 'aa03' }],
      progress: { SeasonWeeklyPermanentKillEximus16: 12, SeasonDailyCodexScan: 8, SeasonWeeklyHardCompleteSortie: 1 } }, NOW, info);
    const ex = a.weekly.find(x => x.id === 'aa03');
    // Session 15.5: an act in the history with no progress was only handed out, not done.
    const handed = K.nightwaveActs(nwWorld, { history: [{ challenge: 'SeasonWeeklyHardCompleteSortie', id: 'aa04' }], progress: {} }, NOW, info);
    return a.tag === 'RadioLegionIntermission16Syndicate' && a.daily.length === 2 && a.daily[0].id === 'aa02' && !a.daily[0].done && a.daily[1].done &&
      a.weekly.length === 2 && ex.name === 'Eximus Eliminator' && ex.progress === 12 && ex.required === 30 && !ex.done && a.weekly.find(x => x.id === 'aa04').done && a.weekly.find(x => x.id === 'aa04').elite &&
      !handed.weekly.find(x => x.id === 'aa04').done &&
      K.nightwaveActs(world, { history: [] }, NOW, info) === null && K.nightwaveActs(nwWorld, null, NOW, info) === null;
  });
  T('kairos: an act the game\'s log saw finished in its own time is done at once, until the copy knows it (2026-12-25)', () => {
    const run = since => K.nightwaveActs(nwWorld, { history: [], progress: {} }, NOW, info, since), key = 'SeasonWeeklyPermanentKillEximus16', of = a => a.weekly.find(x => x.id === 'aa03');
    const now = of(run([{ key, at: MONDAY + 1000 }])), early = of(run([{ key, at: MONDAY - 1000 }]));
    return now.done && now.fromLog && now.progress === 30 && !early.done && !early.fromLog && !of(run(null)).done;
  });
  // (2026-12-27) The act table gives the game's own target: the words' first number is not always it.
  T('kairos: an act\'s own target and standing go before the first number of its words ("Kill 20 enemies in 5 seconds" is done once)', () => {
    const a = K.actFromWiki('/Lotus/Types/Challenges/Seasons/Weekly/SeasonWeeklyBloodthirsty', { byPath: { seasonweeklybloodthirsty: { name: 'Bloodthirsty', task: 'Kill 20 enemies in 5 seconds.', required: 1, standing: 4500 } }, acts: {} });
    return a.required === 1 && a.standing === 4500 && a.name === 'Bloodthirsty';
  });
  // (s57) With DE's Nightwave export missing from its index, an act is named from its game path (WFCD's names) or
  // the wiki's table (its icon file), with the target from its words and the standing by kind.
  T('kairos: an act named from its game path (target from its words, standing by kind), else from the wiki table by its icon and kind; a Permanent Weekly keeps its numeral', () => {
    const doc = { byPath: { seasondailykillenemieswithelectricity: { name: 'Short Circuit', task: 'Kill 150 Enemies with Electricity Damage' },
      seasonweeklypermanentcompletemissions17: { name: 'Mission Complete XVII', task: 'Complete any 15 missions' } },
      acts: { 'Elementary, My Dear': { file: 'ElementaryMyDear.png', task: 'Complete 3 successful Conversions.', kind: 'elite' },
        'Warning Shot': { file: 'KillEnemies.png', task: 'Kill 200 Enemies', kind: 'daily' }, 'Not a Warning Shot': { file: 'KillEnemies.png', task: 'Kill 1,500 Enemies', kind: 'weekly' } } };
    const P = '/Lotus/Types/Challenges/Seasons/';
    const sc = K.actFromWiki(P + 'Daily/SeasonDailyKillEnemiesWithElectricity', doc), mc = K.actFromWiki(P + 'Weekly/SeasonWeeklyPermanentCompleteMissions17', doc);
    const em = K.actFromWiki(P + 'WeeklyHard/SeasonWeeklyHardElementaryMyDear', doc), ws = K.actFromWiki(P + 'Weekly/SeasonWeeklyPermanentKillEnemies17', doc);
    return sc.name === 'Short Circuit' && sc.required === 150 && sc.standing === 1000 && mc.name === 'Mission Complete XVII' && mc.required === 15 && mc.standing === 4500
      && em.name === 'Elementary, My Dear' && em.required === 3 && em.standing === 7000 && ws.name === 'Not a Warning Shot XVII' && ws.required === 1500 && ws.standing === 4500
      && K.actFromWiki(P + 'Daily/SeasonDailyUnknownThing', doc) === null && K.actFromWiki(P + 'Daily/X', null) === null;
  });
  T('kairos: the Nightwave tasks tick themselves when the newest daily / every weekly act is done; a hand tick still counts (R147)', () => {
    const none = K.nightwaveActs(nwWorld, { history: [], progress: {} }, NOW, info);
    const all = K.nightwaveActs(nwWorld, { history: ['aa02', 'aa03', 'aa04'].map(id => ({ challenge: 'x', id })),
      progress: { SeasonDailyKillEnemiesWithFire: 150, SeasonWeeklyPermanentKillEximus16: 30, SeasonWeeklyHardCompleteSortie: 1 } }, NOW, info);
    const task = (c, id) => c.day.concat(c.week).find(t => t.id === id);
    const c0 = K.checklist({}, NOW, nwWorld, none), c1 = K.checklist({}, NOW, nwWorld, all), c2 = K.checklist({ done: { nightwave: NOW - HOUR } }, NOW, nwWorld, none);
    return !task(c0, 'nightwavedaily').done && task(c0, 'nightwavedaily').detail === 'SeasonDailyKillEnemiesWithFire' && task(c0, 'nightwave').detail === '0 of 2 acts done' &&
      task(c1, 'nightwavedaily').done && task(c1, 'nightwavedaily').auto && task(c1, 'nightwave').done && task(c1, 'nightwave').auto && task(c1, 'nightwave').detail === '2 of 2 acts done' &&
      c1.left.day === c0.left.day - 1 && c1.left.week === c0.left.week - 1 && task(c2, 'nightwave').done && !task(c2, 'nightwave').auto &&
      !task(K.checklist({}, NOW, nwWorld), 'nightwave').detail;
  });
  T('kairos: the world is matched to what the goals need: Baro, Darvo, invasions, live alerts, the Circuit and a resource booster', () => {
    const wanted = [{ id: '/Lotus/Upgrades/Mods/Test/PrimedTest', name: 'Primed Test', goal: false }, { id: '/Lotus/Weapons/Test/Kunai', name: 'Kunai', goal: true },
      { id: '/Lotus/Types/Items/Research/EnergyComponent', name: 'Fieldron', goal: false }, { id: '/Lotus/Powersuits/Garuda/Garuda', name: 'Garuda', goal: true },
      { id: '/Lotus/Powersuits/Garuda/GarudaPrime', name: 'Garuda Prime', goal: true }, { id: '/Lotus/Test/CeramicDaggerIncarnon', name: 'Ceramic Dagger Incarnon Genesis', goal: true }];
    const a = K.alerts(world, wanted, NOW, code => (code === 'SolNode1' ? 'Alpha (Earth)' : '')), kinds = a.map(x => x.kind).join();
    return kinds === 'deal,booster,baro,circuit,circuit,invasion' && K.alerts(world, wanted, NOW, { nodeName: () => '' })[5].text === 'An invasion rewards 3 Fieldron' && /Darvo sells Kunai at 20% off/.test(a[0].text) && a[2].text === 'Baro Ki\'Teer has Primed Test' && a[2].to === NOW + DAY &&
      a[3].text === 'The Circuit offers Garuda this week' && /Steel Path Circuit offers Ceramic Dagger Incarnon Genesis/.test(a[4].text) && a[5].text === 'An invasion at Alpha (Earth) rewards 3 Fieldron' && a[5].to === 0 &&
      K.alerts(world, [], NOW).length === 0 && K.alerts(null, wanted, NOW).length === 0 &&
      K.alerts(world, [{ id: '/Lotus/Types/Items/MiscItems/UtilityUnlocker', name: 'Orokin Reactor', goal: true }], NOW).map(x => x.text).join() === 'An alert rewards Orokin Reactor';
  });
  T('kairos: Varzia is matched by what she sells and by what her relics can hold; a reward says how much of the need it covers', () => {
    const wanted = [{ id: '/Lotus/Powersuits/Test/SarynPrime', name: 'Saryn Prime', goal: true }, { id: '/Lotus/Types/Recipes/Test/NidusPrimeChassisBlueprint', name: 'Nidus Prime Chassis Blueprint', goal: false, count: 1 },
      { id: '/Lotus/Types/Items/Research/EnergyComponent', name: 'Fieldron', goal: false, count: 10 }, { id: '/Lotus/Types/Items/MiscItems/UtilityUnlocker', name: 'Orokin Reactor', goal: false, count: 1 }];
    const opts = { itemName: id => (/TestRelic/.test(id) ? 'Lith T1 Relic' : ''), relicRewards: id => (/TestRelic/.test(id) ? ['/Lotus/StoreItems/Types/Recipes/Test/NidusPrimeChassisBlueprint', '/Lotus/StoreItems/Types/Recipes/Test/NidusPrimeChassisBlueprint', '/Lotus/StoreItems/Other'] : []) };
    const a = K.alerts(world, wanted, NOW, opts), vault = a.filter(x => x.kind === 'vault'), inv = a.find(x => x.kind === 'invasion'), al = a.find(x => x.kind === 'alert');
    return vault.length === 2 && vault[0].text === 'Varzia sells Saryn Prime (Prime Resurgence)' && vault[0].to === NOW + 2 * DAY &&
      vault[1].text === 'Varzia sells Lith T1 Relic, which can hold Nidus Prime Chassis Blueprint (Prime Resurgence)' &&
      inv.text === 'An invasion rewards 3 Fieldron (3 of the 10 you still need)' && inv.gives === 3 && inv.need === 10 && al.text === 'An alert rewards Orokin Reactor' && al.gives === 1 &&
      K.alerts(Object.assign({}, world, { vault: Object.assign({}, world.vault, { to: NOW - 1 }) }), wanted, NOW, opts).every(x => x.kind !== 'vault');
  });
  T('kairos: the agenda puts what serves a goal and what is not ticked in one list, soonest deadline first', () => {
    const c = K.checklist({ done: { standing: NOW - HOUR }, hidden: K.TASKS.filter(t => !['standing', 'focus', 'archon'].includes(t.id)).map(t => t.id) }, NOW, world);
    const g = K.agenda([{ text: 'Baro has it', to: NOW + DAY }, { text: 'An invasion', to: 0 }], c, NOW);
    return g.map(x => x.text).join('|') === 'Focus (daily limit)|Baro has it|Archon Hunt|An invasion' && g[0].kind === 'day' && g[1].kind === 'goal' && g[2].to === MONDAY + WEEK;
  });
  T('kairos: the week day by day: on Wednesday 18:30 five days are left to the reset; today holds the daily task not ticked and what ends today, a thing for a goal sits on the last day it can be done, and the weekly task and a thing with no end are for any day', () => {
    const c = K.checklist({ done: { standing: NOW - HOUR }, hidden: K.TASKS.filter(t => !['standing', 'focus', 'archon'].includes(t.id)).map(t => t.id) }, NOW, world);
    const p = K.weekPlan([{ text: 'Baro has it', to: NOW + DAY }, { text: 'Ends tonight', to: NOW + 2 * HOUR }, { text: 'An invasion', to: 0 }, { text: 'Varzia', to: MONDAY + 3 * WEEK }, { text: 'Ends at Friday midnight', to: MONDAY + 5 * DAY }], c, NOW);
    return p.days.length === 5 && p.days[0].today && p.days[0].day === MONDAY + 2 * DAY && p.weekEnd === MONDAY + WEEK
      && p.days[0].items.map(x => x.text).join('|') === 'Ends tonight|Focus (daily limit)' && p.days[1].items.map(x => x.text).join('|') === 'Baro has it'
      && p.days[2].items.map(x => x.text).join('|') === 'Ends at Friday midnight' && p.days[3].items.length === 0 && p.days[4].items.length === 0
      && p.anyDay.map(x => x.text).join('|') === 'Archon Hunt|Varzia|An invasion';
  });
  // Progress bars: shaped like the owner's Telesto invasion (Corpus attacking, Grineer defending, 19,648 of 47,000).
  const pw = {
    invasions: [
      { id: 'a1', node: 'SolNode20', attacker: 'FC_CORPUS', defender: 'FC_GRINEER', count: 19648, goal: 47000, from: MONDAY,
        attackerRewards: [{ item: '/Lotus/Types/Items/Research/EnergyComponent', count: 3 }], defenderRewards: [{ item: '/Lotus/Types/Items/Research/ChemComponent', count: 3 }] },
      { id: 'b2', node: 'SolNode6', attacker: 'FC_INFESTATION', defender: 'FC_CORPUS', count: -7500, goal: 30000, attackerRewards: [], defenderRewards: [{ item: '/Lotus/Types/Items/Research/BioComponent', count: 3 }] },
      { id: 'c3', node: 'SolNode1', count: 999999, goal: 10 }],
    alerts: [{ node: 'SolNode177', type: 'MT_ARTIFACT', from: MONDAY, to: MONDAY + 4 * HOUR, rewards: [{ item: '/Lotus/StoreItems/Types/Items/MiscItems/Kuva', count: 200000 }] },
      { node: 'SolNode1', type: 'MT_CAPTURE', from: MONDAY - DAY, to: MONDAY - HOUR, rewards: [] }],
    goals: [{ id: 'g1', tag: 'MadeUpEvent', desc: 'MadeUpEventName', from: MONDAY, to: MONDAY + 10 * DAY, count: 40, goal: 100, healthPct: 0.25, personal: true,
      interimGoals: [25, 50], interimRewards: [[{ item: '/Lotus/StoreItems/Upgrades/Mods/MadeUpA', count: 1 }], [{ item: '/Lotus/Types/Items/MiscItems/OrokinCell', count: 5 }]],
      rewards: [{ item: '/Lotus/StoreItems/Weapons/MadeUpWeapon', count: 1 }] }, { tag: 'Over', to: MONDAY - 1 }],
    projects: [34.2, 81.2, 0]
  };
  T('progress: an invasion\'s bar from Count and Goal; an Infested outbreak shows how much is cleared; out-of-range counts clamp', () => {
    const p = K.progress(pw, MONDAY + HOUR, { isWanted: id => /ChemComponent/.test(id) });
    const [t, o, c] = p.invasions;
    return Math.abs(t.attackerShare - (1 + 19648 / 47000) / 2) < 1e-9 && Math.abs(t.attackerShare + t.defenderShare - 1) < 1e-9 && t.defenderRewards[0].wanted && !t.attackerRewards[0].wanted &&
      o.infested && o.attackerShare === null && Math.abs(o.defenderShare - 0.25) < 1e-9 && o.attackerRewards.length === 0 && c.attackerShare === 1 && c.defenderShare === 0;
  });
  T('progress: alerts by time gone, ended ones left out; events with milestones reached, health and time; construction in percent', () => {
    const p = K.progress(pw, MONDAY + HOUR);
    const a = p.alerts, g = p.goals[0];
    return a.length === 1 && Math.abs(a[0].timeShare - 0.25) < 1e-9 && a[0].rewards[0].count === 200000 &&
      p.goals.length === 1 && g.name === 'Made Up' &&g.share === 0.4 && g.health === 0.25 && g.personal &&
      g.milestones.length === 2 && g.milestones[0].reached && !g.milestones[1].reached && g.milestones[1].share === 0.5 && g.milestones[1].rewards[0].count === 5 &&
      Math.abs(g.timeShare - 1 / 240) < 1e-9 && p.projects.length === 2 && p.projects[0].name === 'Fomorian' && Math.abs(p.projects[1].share - 0.812) < 1e-9 &&
      K.progress(null, 0).invasions.length === 0;
  });
  T('event names (s57): the game\'s name for a known event key, any case or with its path; else the key\'s words without "Event Name"; an operation\'s name says so', () => {
    return K.eventName('HeatFissuresEventName') === 'Thermia Fractures' && K.eventName('/Lotus/Language/G1Quests/HeatFissuresEventName') === 'Thermia Fractures' &&
      K.eventName('TauPrequelEventName') === 'Operation: Blood of Perita' && K.eventName('RoadToTauEventName') === 'Epoch Operation: Taubound' &&
      K.eventName('MadeUpThingEventTitle') === 'Made Up Thing' && K.eventName('GhoulPurge') === 'Ghoul Purge' && K.eventName('') === '' &&
      K.namesItsKind('Operation: Blood of Perita') && K.namesItsKind('Epoch Operation: Taubound') && !K.namesItsKind('Thermia Fractures');
  });

  // ---------- Plan 21 (s39): the checklist from what the game shows ----------
  // A made-up inventory in the game's own shapes (as read on a real inventory, 2026-11-25), during NOW's week.
  const d = ms => ({ $date: { $numberLong: String(ms) } });
  const SID = 'aaaaaaaaaaaaaaaaaaaaaaaa', AID = 'bbbbbbbbbbbbbbbbbbbbbbbb', OLD = 'cccccccccccccccccccccccc';
  const gameWorld = Object.assign({}, world, { sortie: Object.assign({}, world.sortie, { id: SID }), archon: Object.assign({}, world.archon, { id: AID }),
    calendar: { from: MONDAY - 20 * DAY, to: MONDAY + 40 * DAY, season: 'CST_SPRING', days: 12 } });
  const tier = (xp, item) => ({ RequiredTotalXp: xp, Rewards: [{ StoreItem: item, ItemCount: 1 }] });
  const inv = {
    NextRefill: d(MONDAY + 3 * DAY), DailyAffiliation: 0, DailyAffiliationCetus: 33500, DailyFocus: 120000,
    CompletedSorties: ['SolNode1_' + SID, 'SolNode2_' + SID, 'SolNode9_' + OLD, 'SolNode404_' + AID],
    LastSortieReward: [{ SortieId: { $oid: OLD }, StoreItem: '/Lotus/StoreItems/X' }], LastLiteSortieReward: [{ SortieId: { $oid: OLD } }],
    PeriodicMissionCompletions: [{ tag: 'HardDaily1', date: d(MONDAY + 2 * DAY) }, { tag: 'HardDaily2', date: d(MONDAY + 2 * DAY) }, { tag: 'HardDaily3', date: d(MONDAY + DAY) },
      { tag: 'TreasureHuntC', date: d(MONDAY) }, { tag: 'GetClem', date: d(MONDAY - WEEK) }],
    EndlessXP: [{ Category: 'EXC_HARD', Earn: 500, Claim: 300, Expiry: d(MONDAY + WEEK), Choices: ['Lex'],
      PendingRewards: [tier(285, '/Lotus/StoreItems/A'), tier(600, '/Lotus/StoreItems/Types/Items/MiscItems/IncarnonAdapters/Pistols/LexIncarnonUnlocker'), tier(945, '/Lotus/StoreItems/B')] },
      { Category: 'EXC_NORMAL', Earn: 3080, Claim: 3080, Expiry: d(MONDAY - 30 * WEEK), PendingRewards: [tier(190, '/Lotus/StoreItems/C')] }],
    DescentRewards: [{ Category: 'DM_COH_NORMAL', Expiry: d(MONDAY + WEEK), FloorClaimed: 21, PendingRewards: [{ FloorCheckpoint: 2 }, { FloorCheckpoint: 21 }] },
      { Category: 'DM_COH_HARD', Expiry: d(MONDAY + WEEK), FloorClaimed: 9, PendingRewards: [{ FloorCheckpoint: 9 }, { FloorCheckpoint: 21 }] }],
    RecentVendorPurchases: [{ VendorType: '/Lotus/Types/Game/VendorManifests/Duviri/AcrithisVendorManifest', PurchaseHistory: [{ Expiry: d(MONDAY + WEEK), NumPurchased: 2, ItemId: { $oid: OLD } }] }],
    CalendarProgress: { Iteration: 25, SeasonProgress: { SeasonType: 'CST_SPRING', LastCompletedDayIdx: 4 } },
    LibraryAvailableDailyTaskInfo: { EnemyTypes: ['/Lotus/Types/Enemies/Orokin/RifleLancerAvatar'], ScansRequired: 2, RewardStanding: 5000 },
    EntratiLabConquestUnlocked: 0, EchoesHexConquestUnlocked: 1,
    Affiliations: [{ Tag: 'HexSyndicate' }, { Tag: 'ZarimanSyndicate' }], Missions: [{ Tag: 'SolNode1', Completes: 3, Tier: 1 }],
    InfestedFoundry: { InvigorationsApplied: 3 }, Suits: [{ ItemType: 'a', UpgradesExpiry: d(MONDAY + WEEK + DAY) }, { ItemType: 'b', UpgradesExpiry: d(MONDAY + DAY) }]
  };
  const facts = window.PantheonAccount.kairosFacts(inv);
  T('kairos (plan 21): the inventory\'s facts are read in the game\'s shapes', () =>
    facts.known && facts.sorties.length === 4 && facts.sorties[0].id === SID && facts.lastSortie === OLD && facts.nextRefill === MONDAY + 3 * DAY &&
    facts.dailyStanding.all === 0 && facts.dailyStanding.Cetus === 33500 && facts.circuit[0].tiers.length === 3 && facts.descent[1].floorClaimed === 9 &&
    facts.vendors[0].bought[0].count === 2 && facts.calendar.lastDay === 4 && facts.steelPath && facts.helminth && facts.invigorated.length === 2 &&
    !window.PantheonAccount.kairosFacts({ Suits: [] }).known);
  T('kairos (plan 21): tasks the game shows done tick themselves, the others say how far they got', () => {
    const g = K.fromGame(facts, gameWorld, NOW), t = g.tasks;
    return t.sortie.done === false && t.sortie.detail === '2 of 3 missions' && t.archon.detail === '1 of 3 missions' &&
      t.standing.done && t.focus.done === false && t.focus.detail === '120,000 focus left today' && t.tribute.done &&
      t.incursions.detail === '2 of 6 done today' && !t.incursions.done && t.maroo.done && !t.clem.done &&
      t.circuitsp.detail === 'tier 1 of 3' && !t.circuitsp.done && t.circuitsp.tiers[1].adapter && !t.circuitsp.tiers[1].reached && t.circuitsp.tiers[0].claimed &&
      t.circuit.detail === 'not started this week' && t.descendia.done && t.descendia.detail === 'floor 21 of 21, Steel Path floor 9 of 21' &&
      t.invigorations.detail === '1 of 3 used' && K.fromGame(Object.assign({}, facts, { invigorated: [1, 2, 3].map(k => MONDAY + WEEK + k * HOUR) }), gameWorld, NOW).tasks.invigorations.done && t.acrithis.done && t.acrithis.detail === '2 bought this week' &&
      t.calendar.detail === '5 of 12 days done' && !t.calendar.done && /2 scans of Rifle Lancer$/.test(t.simaris.detail) && !t.simaris.done;
  });
  T('kairos (plan 21): the last reward of the running Sortie ticks it; an old inventory leaves the daily limits alone', () => {
    const f2 = Object.assign({}, facts, { lastSortie: SID, nextRefill: MONDAY + 2 * DAY });
    const t = K.fromGame(f2, gameWorld, NOW).tasks;
    return t.sortie.done && !t.standing && !t.focus && !t.tribute && !t.simaris && K.fromGame(null, gameWorld, NOW).locked.length === 0;
  });
  T('kairos (plan 21): tasks not unlocked yet are left off the checklist and not counted', () => {
    const g = K.fromGame(facts, gameWorld, NOW), c = K.checklist({}, NOW, gameWorld, null, g), ids = c.locked.map(t => t.id).sort().join();
    const all = c.day.concat(c.week), bare = K.fromGame(Object.assign({}, facts, { steelPath: false, helminth: false }), gameWorld, NOW);
    return ids === 'bird3,deeparchimedea,kahl,netracells' && !all.some(t => t.id === 'kahl') && all.some(t => t.id === 'temporalarchimedea') && all.some(t => t.id === 'yonta') &&
      c.left.week === c.week.filter(t => !t.done).length && bare.locked.indexOf('incursions') >= 0 && bare.locked.indexOf('invigorations') >= 0 && !bare.tasks.incursions;
  });
  T('kairos (plan 21): a game tick is marked auto, a hand tick still counts, and the calendar follows its season', () => {
    const g = K.fromGame(facts, gameWorld, NOW), c = K.checklist({ done: { clem: NOW - HOUR, calendar: MONDAY - 10 * DAY } }, NOW, gameWorld, null, g), task = id => c.day.concat(c.week).find(t => t.id === id);
    const old = K.checklist({ done: { calendar: MONDAY - 30 * DAY } }, NOW, gameWorld, null, g);
    return task('maroo').done && task('maroo').auto && task('clem').done && !task('clem').auto &&
      task('circuitsp').tiers.length === 3 && task('calendar').done && task('calendar').to === MONDAY + 40 * DAY && !old.week.find(t => t.id === 'calendar').done &&
      K.isAdapter('/Lotus/StoreItems/Types/Items/MiscItems/IncarnonAdapters/Melee/BoIncarnonUnlocker') && !K.isAdapter('/Lotus/StoreItems/Types/Items/MiscItems/SteelEssence');
  });
})(window.PantheonTest);
