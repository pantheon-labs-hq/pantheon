// Tests for Cephalon Metis' built-in answers about enemies, places, trading and quests (app/js/engine/metis-places.js),
// asked through PantheonMetisBasic.answer, over a made-up star chart, made-up drops and made-up quests.
'use strict';

(function (T) {
  const M = window.PantheonMetisBasic, U = window.PantheonUnlocks;
  const foe = (name, faction, type, planets, missions, health) => ({ name, faction, type, planets, missions, health: health || 0, shield: 0, armor: 0 });
  const node = (name, planet, mission, faction, low, high) => ({ name, planet, mission, faction, low, high });
  const gives = (kind, name, rows) => [M.key(name), { name, kind, where: name, rows: rows.map(([item, chance, rotation]) => ({ item, chance, rotation: rotation || '' })) }];
  const given = new Map([
    gives('Enemy', 'Jackal', [['Blunderbuss', 75], ['Arcane Test', 5], ['Region Resource', 90], ['Blunderbuss', 10]]), gives('Enemy', 'Lt Lech Kril', [['Cold Snap', 9]]), gives('Enemy', 'Lancer', [['Vitality', 1.14]]),
    gives('Mission', 'Fossa', [['Rhino Chassis Blueprint', 38.72], ['Rhino Systems Blueprint', 22.56]]), gives('Mission', 'Hepit', [['Lith A1 Relic', 14, 'A'], ['Aya', 6]]), gives('Mission', 'Psamathe', [['Loki Chassis Blueprint', 38]])
  ]);
  const quests = {
    "Vor's Prize": { page: "Vor's Prize", key: '/K/Vor', quests: [], junctions: [], mr: 0, gives: [], reward: ['Burston', '25,000'] },
    'The Second Dream': { page: 'The Second Dream', key: '/K/Dream', quests: ["Vor's Prize"], junctions: ['Venus'], mr: 0, gives: ['Lua Access'], reward: [] },
    'The New War': { page: 'The New War', key: '/K/War', quests: ['The Second Dream'], junctions: [], mr: 8, gives: ['Gara', "Access to Follie's Hunt"], reward: [] }
  };
  const table = {
    quests,
    junctions: [{ on: 'Earth', opens: 'Venus', name: 'Venus Junction', tag: 'EarthToVenusJunction', tasks: [{ text: "Complete the quest Vor's Prize", quest: "Vor's Prize" }, { text: 'Kill 3 made-up enemies' }], rewards: [] }],
    gates: [{ id: 'trading', name: 'Trading with players', gives: '', needs: [{ mr: 2 }], how: 'Reach Mastery Rank 2.' }, { id: 'railjack', name: 'Railjack', gives: '', needs: [{ quest: 'The New War' }], how: 'Do The New War.' }]
  };
  const facts = { known: true, mr: 5, questsKnown: true, done: new Set(['/K/Vor']), seen: new Set(['/K/Vor']), nodesKnown: true, nodesDone: new Set(), reached: new Set(['Earth']), standing: null, intrinsics: null, flags: {} };
  const thing = (name, kind) => ({ name, kind, entry: {} });
  const ctx = {
    has: { account: true, world: true }, owned: [], standing: [], goals: [], goalNeeds: [], shops: [{ shop: 'Made-up Shop', ware: 'Test Prism Blueprint', cost: 3000, currency: 'standing', rank: 4, turn: '' }], events: [{ name: 'Nightwave ends', detail: 'season 1', when: 'in 3 d' }], cycles: [], builds: [], baro: null, teshin: null, masteryRank: 5,
    items: [thing('Rhino', 'Warframe'), thing('Gara', 'Warframe'), thing('War', 'Weapon'), thing('Forma', 'Resource'), thing('Gallium', 'Resource'), thing('Serration', 'Mod'), thing('Blunderbuss', 'Mod'), thing('Arcane Test', 'Arcane'), thing('Mesa Prime', 'Warframe'), thing('Gotva Prime', 'Weapon'), thing('Survival', 'Resource'), { name: 'Test Kavat', kind: 'Companion', entry: { health: 310, shield: 270, armor: 0 } }],
    whereFrom: () => '', dropsFor: () => [], gear: () => null, countOf: () => null, waysFor: n => (n === 'Gara' ? { lines: ['It is built in the Foundry', 'The Market sells it for 325 platinum'], made: true } : null), recipeFor: () => null, relic: () => null, worldRows: () => [], page: { name: 'Home', says: [] },
    damageTypes: { Magnetic: { Positives: ['Corpus'], Negatives: [] } }, enemyFaction: n => (n === 'Jackal' || n === 'Hyena NG' ? { name: n, faction: 'Corpus' } : null),
    foes: () => [foe('Jackal', 'Corpus', 'Boss', ['Venus'], ['Assassination', 'Fossa'], 1500), foe('Lieutenant Lech Kril', 'Grineer', 'Boss', ['Mars'], ['Assassination', 'War (Node)']), foe('Captain Vor', 'Grineer', 'Boss', ['Mercury'], ['Assassination', 'Tolstoj']),
      foe('Janus Captain Vor', 'Grineer', 'Boss', ['Mercury'], ['Assassination', 'Tolstoj']), foe('Hyena NG', 'Corpus', 'Boss', ['Neptune'], ['Assassination', 'Psamathe']), foe('Hyena TH', 'Corpus', 'Boss', ['Neptune'], ['Assassination', 'Psamathe']),
      foe('Lancer', 'Grineer', 'Ranged', [], []), foe('Exploiter Orb', 'Corpus', 'Boss', ['Venus'], [])],
    nodes: () => [node('Fossa', 'Venus', 'Assassination', 'Corpus', 6, 8), node('War', 'Mars', 'Assassination', 'Grineer', 11, 13), node('Tolstoj', 'Mercury', 'Assassination', 'Grineer', 8, 10), node('Psamathe', 'Neptune', 'Assassination', 'Corpus', 30, 32), node('Hepit', 'Void', 'Capture', 'Corrupted', 10, 15), node('Venera', 'Venus', 'Capture', 'Corpus', 5, 7)],
    given: () => given, quests: () => quests, unlocks: () => U.evaluate(table, facts, {}), planetResources: () => ({ Mars: ['Gallium', 'Morphics'], Venus: ['Circuits'] }),
    missionTypes: () => ['Survival', "Follie's Hunt"], acts: () => ({ known: true, daily: [{ name: 'Made-up daily', done: true, progress: 1, required: 1 }], weekly: [{ name: 'Made-up weekly', done: false, progress: 2, required: 5 }] }),
    tradable: n => (/^(Gotva Prime|Serration|Blunderbuss|Arcane Test)$/.test(n) ? true : n === 'Gallium' || n === 'Forma' || n === 'Rhino' ? false : null)
  };
  const ask = (q, opts, c) => M.answer(q, c || ctx, opts);
  const wrong = list => { const bad = list.filter(([q, want]) => !want.test(ask(q).answer)).map(([q]) => q + ' -> ' + ask(q).answer); if (bad.length) throw new Error(bad.join(' | ')); return true; };

  T('Metis without AI: what an enemy or a mission gives: a boss\' own drops and those of its mission are told apart, a line twice counts once, "Region Resource" is left out', () => {
    const j = ask('what does jackal drop').answer;
    if (!/Fossa \(Venus\), gives Rhino Chassis Blueprint 38\.72%.*Jackal itself can drop Blunderbuss 75%; Arcane Test 5%\.$/.test(j)) throw new Error(j);
    return wrong([['jackel drops', /Blunderbuss 75%/], ['loot from the jackal', /Blunderbuss/], ['lech kril drops', /Lieutenant Lech Kril itself can drop Cold Snap 9%/], ['what do lancers drop', /^Lancer itself can drop Vitality 1\.14%/], ['hepit rewards', /^The mission Hepit, Void \(Capture\) can give Lith A1 Relic \(rotation A\) 14%; Aya 6%\.$/],
      ['what relics drop on hepit', /Lith A1 Relic \(rotation A\) 14%\.$/], ['which arcanes does jackal drop', /^Jackal itself can drop Arcane Test 5%\.$/], ['hyena pack drops', /^The mission Psamathe.*Loki/], ['does jackal drop rhino', /^Yes: Rhino Chassis Blueprint from the mission Fossa, 38\.72%/], ['does lancer drop rhino', /^No, the drop tables/],
      ['drop chance of rhino chassis from jackal', /38\.72%/]]);
  });
  T('Metis without AI: where a boss or mission is, its faction, health and weakness; an Orb\'s faction is not told as its weakness', () => wrong([
    ['where is jackal', /^Jackal is at Fossa \(Venus\)\.$/], ['where is hepit', /^Hepit is on the Void: Capture, Corrupted, level 10 to 15\.$/], ['who is vor', /^Captain Vor is a boss \(Grineer\), fought at Tolstoj/], ['boss of venus', /^On Venus: Jackal at Fossa\.$/], ['is jackal grineer', /^No\. Jackal's faction is Corpus/],
    ['jackal hp', /1,500 health at its base level, by the wiki's numbers/], ['how do i beat the jackal', /^I can't tell how to play the fight.*Magnetic/], ['how do i beat the exploiter orb', /^I can't tell how to play that fight\.$/], ['capture missions on venus', /^1 capture mission on Venus: Venera, level 5 to 7\.$/],
    ['mars resources', /^On Mars you find Gallium and Morphics\.$/], ['what planet has gallium', /^Gallium is a resource of Mars\.$/], ['what is war', /^War\b(?! is on)/]]));
  T('Metis without AI: what can be traded comes from the trading rule; what the rule doesn\'t know is not guessed', () => {
    return ask('can i trade platinum').known === false && ask('can i trade a banana').known === false && wrong([['can i trade serration', /^Yes, Serration can be traded\. Trading needs Mastery Rank 2\.$/], ['can i trade arcane test', /11 for a Legendary arcane\.$/], ['is forma tradeable', /^No, Forma can't be traded\.$/], ['is mesa prime tradable', /^Not once it is built/], ['can relics be traded', /^Yes, Void Relics/], ['are rivens tradable', /^Yes, Rivens/], ['can i trade wraith weapons', /build from parts can't/], ['are prisma weapons tradable', /^Yes, Prisma/], ['is my war riven tradable', /^Yes, Rivens/], ['how do i trade', /Mastery Rank 2/]]);
  });
  T('Metis without AI: quests, Junctions and what opens a place, with what the account still needs', () => wrong([
    ['how do i start the second dream', /^The Second Dream needs the quest Vor's Prize and the Venus Junction\. You still need the Venus Junction\.$/], ['how do i unlock the new war', /^The New War needs the quest The Second Dream and Mastery Rank 8\. You still need .*\(you have 5\)/], ["why can't i start the new war", /^The New War needs/],
    ["what does vor's prize give", /^Vor's Prize gives: Burston, 25,000 credits\.$/], ['have i done vors prize', /^Yes, you have done/], ['have i done the new war', /^No, your account doesn't show/], ['what quests do i have left', /^You have 2 quests left: The Second Dream, The New War/], ['what comes after the second dream', /^After The Second Dream comes The New War\.$/],
    ['which quest gives gara', /^Gara comes from the quest The New War/], ['how do i get to venus', /^Venus opens with its Junction, on Earth\. Its tasks: Complete the quest Vor's Prize; Kill 3 made-up enemies\. You can do it now\.$/], ['how do i unlock railjack', /^Railjack: Do The New War\. You still need the quest The New War\.$/], ['what is the second dream', /^The Second Dream is a quest\./]]));
  T('Metis without AI: finds of the walk through the app: a Prime weapon the rule lets be traded, the Market\'s price, a companion\'s shields, mission types, quests for a place, Nightwave acts, the tab a button opens', () => {
    const tab = ask('how do i unlock railjack').go;
    if (!tab || tab.tab !== 'path' || !window.PantheonPages.all().some(p => (p.tabs || []).some(t => t.id === tab.tab))) throw new Error('the button opens ' + JSON.stringify(tab));
    return wrong([['can i trade gotva prime', /^Yes, Gotva Prime can be traded/], ['how much platinum is gara', /^The Market sells Gara for 325 platinum\. I have no price for it among players/], ['test kavat shields', /^Test Kavat has 270 shields at rank 0/], ["what is follie's hunt", /^Follie's Hunt is a kind of mission\. The quest The New War opens it/],
      ['what is survival', /^Survival is a kind of mission/], ['what quests do i need for railjack', /^Railjack: Do The New War/], ['what are the nightwave acts', /^1 of the 2 Nightwave acts now are done\. Left: Made-up weekly \(2 of 5\)\.$/], ['when does nightwave end', /season ends in 3 d/]]);
  });
  T('Metis without AI: a follow-up works about enemies and quests too', () => {
    const after = (first, then) => ask(then, { before: ask(first).understood }).answer;
    const got = [after('who is jackal', 'where is he'), after('what does jackal drop', 'where is it'), after('what does jackal drop', 'and lech kril'), after('where is jackal', 'what about vor?'), after('how do i start the second dream', 'have i done it'), after('mars resources', 'and venus?')];
    const want = [/at Fossa/, /at Fossa/, /Cold Snap/, /at Tolstoj/, /^No, your account/, /Circuits/], bad = got.filter((g, i) => !want[i].test(g));
    if (bad.length) throw new Error(bad.join(' | '));
    return true;
  });
  T('Metis without AI: with no account, no tables, or a broken table, places and quests are still an answer and nothing is claimed about the player', () => {
    const none = Object.assign({}, ctx, { has: { account: false, world: false }, unlocks: () => U.evaluate(table, null, {}) }), empty = Object.assign({}, ctx, { foes: null, nodes: null, given: null, quests: null, unlocks: null, planetResources: null, tradable: null });
    const broken = Object.assign({}, ctx, { foes: () => { throw new Error('made up'); }, unlocks: () => { throw new Error('made up'); }, given: () => { throw new Error('made up'); }, tradable: () => { throw new Error('made up'); } });
    const list = ['what does jackal drop', 'can i trade serration', 'how do i start the second dream', 'have i done the new war', 'boss of venus'];
    return !/You /.test(ask('how do i start the second dream', null, none).answer) && /^No account is loaded/.test(ask('have i done the new war', null, none).answer) && [empty, broken].every(c => list.every(q => typeof ask(q, null, c).answer === 'string' && !ask(q, null, c).known));
  });
})(window.PantheonTest);
