// Tests for Cephalon Metis' built-in answers (app/js/engine/metis-basic.js), over a made-up account, made-up drops and
// shops, and a made-up day in the game. Each question is asked the way a player might type it.
'use strict';

(function (T) {
  const M = window.PantheonMetisBasic;
  const owned = [['Rhino', 'Warframe'], ['Mesa Prime', 'Warframe'], ['Kuva Bramma', 'Primary'], ['Soma Prime', 'Primary'], ['Atomos', 'Secondary']].map(([name, kind]) => ({ name, kind, rank: 30, forma: name === 'Rhino' ? 3 : 0 }));
  const frame = (name, abilities) => ({ name, kind: 'Warframe', entry: { masteryReq: 0, health: 270, shield: 455, armor: 240, power: 100, abilities: (abilities || []).map(a => ({ abilityName: a, description: 'Made up for ' + a })) } });
  const gun = (name, masteryReq, more) => ({ name, kind: 'Weapon', entry: Object.assign({ masteryReq, totalDamage: 12, criticalChance: 0.3, criticalMultiplier: 3, procChance: 0.1, fireRate: 15, magazineSize: 200, reloadTime: 3 }, more) });
  const drops = {
    'Neurodes': [{ kind: 'Enemy', where: 'Made-up Boss', rotation: null, chance: 50 }, { kind: 'Bounty', where: 'Orb Vallis bounty, level 5-15', rotation: 'A', chance: 20 }],
    'Soma Prime Barrel': [{ kind: 'Relic', where: 'Neo L9 (Radiant)', relic: 'Neo L9', chance: 16.67 }, { kind: 'Relic', where: 'Neo L9 (Intact)', relic: 'Neo L9', chance: 25.33 }],
    'Wisp Prime Blueprint': [{ kind: 'Relic', where: 'Axi W3 (Intact)', relic: 'Axi W3', chance: 2, vaulted: true }]
  };
  const has = new Map([['Forma', 7], ['Neurodes', 3], ['Orokin Cell', 12], ['Serration', 1], ['Rhino Blueprint', 0]]);
  const ctx = {
    masteryRank: 22, credits: 4200000, platinum: 120, endo: 85000, has: { account: true, world: true }, owned,
    standing: [{ name: 'Steel Meridian', rank: 5, standing: 55449 }, { name: 'New Loka', rank: -2, standing: -44000 }, { name: 'Ostron', rank: 3, standing: 9000 }],
    goals: ['Wisp Prime'], goalNeeds: [{ goal: 'Wisp Prime', state: 'short', missing: [{ name: 'Wisp Prime Systems', count: 1 }], creditsShort: 0 }],
    items: [frame('Rhino', ['Rhino Charge', 'Iron Skin', 'Roar', 'Rhino Stomp']), frame('Rhino Prime', ['Rhino Charge', 'Iron Skin', 'Roar', 'Rhino Stomp']), frame('Mesa', ['Ballistic Battery']), frame('Mesa Prime'), frame('Wisp'), frame('Wisp Prime'),
      gun('Soma', 6), gun('Soma Prime', 7), gun('Kuva Bramma', 15), gun('Atomos', 5), gun('Vaykor Hek', 12), gun('Ignis Wraith', 9), gun('Paracesis', 30),
      { name: 'Serration', kind: 'Mod', entry: { compatName: 'RIFLE', levelStats: [{ stats: ['+15% Damage'] }, { stats: ['+165% Damage'] }] } }, { name: 'Flow', kind: 'Mod', entry: { compatName: 'WARFRAME', levelStats: [{ stats: ['+100% Energy Max'] }] } }, { name: 'Primed Flow', kind: 'Mod', entry: {} },
      { name: 'Arcane Energize', kind: 'Arcane', entry: { levelStats: [{ stats: ['On Energy Pickup:\\n60% chance'] }] } },
      { name: 'Forma', kind: 'Resource', entry: {} }, { name: 'Neurodes', kind: 'Resource', entry: {} }, { name: 'Orokin Cell', kind: 'Resource', entry: {} }, { name: 'Lich Token', kind: 'Resource', entry: {} }],
    shops: [{ shop: 'Steel Meridian', ware: 'Vaykor Hek', cost: 125000, currency: 'standing', rank: 5 }, { shop: 'Baro Ki\'Teer', ware: 'Primed Flow', cost: 350, currency: 'Orokin Ducats', turn: 'baro', now: false }],
    whereFrom: () => '', dropsFor: name => drops[name] || [], builds: [], gear: name => (name === 'Rhino' ? { name: 'Rhino', kind: 'Warframe', rank: 30, forma: 3, shards: [], configs: [{ label: 'Config A', inUse: true, mods: [{ name: 'Flow', rank: 5 }], arcanes: [] }] } : null),
    countOf: name => (has.has(name) ? has.get(name) : null), waysFor: name => (name === 'Rhino' ? { lines: ['It is built in the Foundry'], made: true } : null),
    recipeFor: name => (name === 'Rhino' ? { credits: 25000, seconds: 86400, makes: 1, parts: [{ name: 'Neurodes', count: 5, have: 3 }] } : null),
    relic: name => (/^Lith B1$/i.test(name) ? { name: 'Lith B1 Relic', rewards: [{ name: 'Boar Prime Stock', rarity: 'rare' }, { name: 'Forma Blueprint', rarity: 'uncommon' }] } : null),
    damageTypes: { Corrosive: { Positives: ['Grineer'], Negatives: ['Sentient'] }, Viral: { Positives: ['Orokin'], Negatives: [] } }, enemyFaction: name => (/heavy gunner/i.test(name) ? { name: 'Heavy Gunner', faction: 'Grineer' } : null),
    worldRows: id => (id === 'fissures' ? [{ text: 'Defense', detail: 'Lith fissure \u00b7 Made-up Node', left: '20 min' }, { text: 'Survival', detail: 'Axi fissure', hard: true, left: '9 min' }] : []),
    baro: null, teshin: { name: 'Umbra Forma', cost: 150, currency: 'Steel Essence' }, rivens: { names: ['Soma Riven'], veiled: 2 },
    events: [{ name: 'Baro Ki\'Teer arrives', detail: 'at Kronia Relay', when: 'in 2 d 4 h' }, { name: 'Sortie', detail: 'Kela De Thaym', when: 'ends in 5 h' }, { name: 'Archon Hunt', detail: 'Archon Boreal', when: 'ends in 2 d' }, { name: 'Daily reset', detail: '', when: 'ends in 6 h' }],
    cycles: [{ name: 'Plains of Eidolon', state: 'Night', next: 'Day', changes: 'in 32 min' }, { name: 'Orb Vallis', state: 'Cold', next: 'Warm', changes: 'in 4 min' }],
    page: { name: 'Home', says: ['Today at a glance.'] }
  };
  const ask = (q, opts, c) => M.answer(q, c || ctx, opts);
  // The questions whose answer is not as expected, so a failure names them.
  const wrong = list => { const bad = list.filter(([q, want]) => !want.test(ask(q).answer)).map(([q]) => q + ' -> ' + ask(q).answer); if (bad.length) throw new Error(bad.join(' | ')); return true; };

  T('Metis without AI: the questions the AI models were rated on are answered from the data, and what the data lacks is said to be missing', () => wrong([
    ['What is my Mastery Rank?', /\b22\b/], ['How many credits do I have?', /4,200,000/], ['Do I own the Warframe Rhino?', /^Yes/], ['Do I own the Warframe Wisp?', /^No: you do not own Wisp\.$/], ['What is my rank with Steel Meridian?', /is 5\b/],
    ['Do I own the Warframe Mesa?', /^No.*Mesa Prime/], ['Do I own the Kuva Bramma?', /^Yes/], ['Do I own the Ignis Wraith?', /^No/], ['How much platinum do I have?', /\b120\b/], ['Which syndicate am I hostile with?', /New Loka/], ['What are my goals?', /Wisp Prime/],
    ['Is Wisp Prime one of my goals, and do I already own it?', /^Yes.*goals\. You don't own it/], ['When does Baro Ki\'Teer arrive?', /in 2 d 4 h, at Kronia Relay/], ['Who is the boss of today\'s Sortie?', /Kela/], ['Is it day or night on the Plains of Eidolon right now?', /Night now/],
    ['Which Archon is this week\'s Archon Hunt against?', /Boreal/], ['What does Teshin offer this week?', /Umbra Forma for 150 Steel Essence/], ['How long until the Orb Vallis changes between warm and cold?', /in 4 min/], ['Is Baro Ki\'Teer here right now?', /^No\./],
    ['What Mastery Rank does the Soma Prime need?', /Mastery Rank 7\b/], ['What is the critical chance of the Soma Prime?', /30%/], ['What does the mod Serration do at max rank?', /165%/], ['Which syndicate sells the Vaykor Hek?', /Steel Meridian/], ['What are Rhino\'s four abilities?', /Rhino Charge, Iron Skin, Roar and Rhino Stomp/],
    ['Is my Mastery Rank high enough to use the Soma Prime?', /^Yes/], ['Is my Steel Meridian rank high enough to buy the Vaykor Hek from them?', /high enough/], ['Do I own any weapon that needs a higher Mastery Rank than the Soma Prime? Name one if so.', /^Yes.*Kuva Bramma \(15\)/],
    ['How many Forma are on my Rhino?', /3 Forma/], ['What is the platinum price of Arcane Energize on the player market right now?', /^I have no trade price for Arcane Energize/], ['Who is the host of the current Nightwave season?', /no data on who hosts/]]));
  T('Metis without AI: the same things in other words, in short and in lower case', () => wrong([
    ['mr', /\b22\b/], ['credits', /4,200,000/], ['got any forma', /Forma/], ['how many forma do i have', /^You have 7 Forma/], ['how many neurodes', /^You have 3 Neurodes/], ['do i have serration', /1 Serration/], ['whats the crit chance of soma prime', /30%/], ['rhino armor', /240 armor/],
    ['where do i farm neurodes', /Made-up Boss, 50%.*Orb Vallis bounty, level 5-15/], ['where does soma prime barrel drop', /Neo L9 relic, 25\.33% \(Intact\)\.$/], ['is wisp prime vaulted', /^Yes/], ['is soma prime vaulted', /^No/], ['lith b1', /Boar Prime Stock \(rare\)/], ['what is grineer weak to', /50% more damage from Corrosive/],
    ['what is a heavy gunner weak to', /counts as Grineer/], ['what is viral good against', /Orokin/], ['what does viral do', /Orokin/], ['is it night on cetus', /night on the Plains of Eidolon now/], ['any steel path fissures', /Survival, Axi/], ['how do i craft rhino', /5 Neurodes \(you have 3\), 25,000 credits and 1 day.*short of Neurodes/],
    ['can i build wisp prime', /still needs 1 Wisp Prime Systems/], ['what does roar do', /Rhino's third ability/], ['who has roar', /Rhino's third ability/], ['what does arcane energize do', /On Energy Pickup: 60% chance/], ['what mods are on my rhino', /has Flow/], ['do i own any rivens', /1 Riven and 2 still veiled/], ['my standing with ostrons', /is 3\b/],
    ['who sells primed flow', /brought it before for 350 Orokin Ducats, but doesn't have it now/], ['what warframes dont i own', /Mesa, Rhino Prime, Wisp/], ['what does steel meridian sell', /Vaykor Hek/], ['how do i change the theme', /Settings/], ['what am i looking at', /^This is Home/]]));
  T('Metis without AI: "do I have the Rhino blueprint" is about the blueprint, not the Warframe', () => wrong([['do i have the rhino blueprint', /^You have no Rhino Blueprint/], ['do i have the blueprint for rhino', /^You have no Rhino Blueprint/]]));
  T('Metis without AI: a misspelt name is answered with the name it was taken as; part of a name is enough when only one thing has it; several are offered as questions', () => {
    const typo = ask('what does seration do'), part = ask('bramma'), many = ask('where do i get wisp pri'), lich = ask('how do i get a lich weapon');
    return /^I took "seration" as Serration\./.test(typo.answer) && /Kuva Bramma/.test(part.answer) && typeof many.answer === 'string' && lich.known === false && !/Token/.test(lich.answer);
  });
  T('Metis without AI: a follow-up is about the last thing asked: "and its Prime?", "what about Mesa?", "where do I get it?"', () => {
    const one = ask('do i own rhino'), prime = ask('and its Prime?', { before: one.understood }), other = ask('what about mesa', { before: one.understood }), it = ask('where do i get it', { before: one.understood });
    return /do not own Rhino Prime/.test(prime.answer) && /do not own Mesa\b/.test(other.answer) && /built in the Foundry/.test(it.answer) && ask('do i own it').known === false;
  });
  T('Metis without AI: nothing is guessed: advice, small talk and what no rule knows are said to be out of reach, with questions it can answer', () => {
    const list = ['what is the best build for soma prime', 'what should i do next', 'how do i beat the stalker', 'write me a poem', 'is my account banned', 'what is the meaning of life', 'where do i get a banana sword', '', '???'];
    const bad = list.filter(q => ask(q).known && !/^\?*$/.test(q));
    if (bad.length) throw new Error(bad.join(' | '));
    return ask('write me a poem').asks.length === 3 && ask('write me a poem').results.length === 0;
  });
  T('Metis without AI: with no account and no live game info it says so, and still answers about items', () => {
    const bare = Object.assign({}, ctx, { has: { account: false, world: false }, owned: [], standing: [], goals: [], goalNeeds: [], events: [], cycles: [], countOf: () => null });
    const a = q => ask(q, null, bare).answer;
    return ['do i own rhino', 'how many forma do i have', 'what is my mastery rank', 'what do my goals still need', 'what am i building'].every(q => /^No account is loaded/.test(a(q)))
      && /no live game info/.test(a('when is baro')) && /no live game info/.test(a('is it night on cetus')) && /165%/.test(a('what does serration do')) && a('can i use soma prime') === 'Soma Prime needs Mastery Rank 7.';
  });
  T('Metis without AI: Baro while he is here: what he brought, with the shop table\'s price', () => {
    const here = Object.assign({}, ctx, { baro: { here: true, items: [{ name: 'Primed Flow' }] }, events: [{ name: 'Baro Ki\'Teer leaves', detail: '1 things for sale at Kronia Relay', when: 'ends in 1 d' }] });
    return /^Baro brought 1 thing.*Primed Flow/.test(ask('what did baro bring', null, here).answer) && /^Yes, Baro has Primed Flow this time, for 350 Orokin Ducats/.test(ask('does baro have primed flow', null, here).answer)
      && /^No, Baro did not bring Serration/.test(ask('does baro have serration', null, here).answer) && /^Yes\. Baro Ki'Teer is here, at Kronia Relay, and leaves in 1 d/.test(ask('is baro here', null, here).answer);
  });
  T('Metis without AI: every example it offers, and every "Ask about this" question for an item, has an answer; each button leads to a page there is', () => {
    const pages = new Set(PantheonPages.all().map(p => p.id));
    const gos = ['where is the foundry page', 'who sells vaykor hek', 'when is baro', 'what do my goals still need', 'what should i sell', 'how do i change the theme', 'write me a poem'].map(q => ask(q).go).filter(Boolean);
    return M.EXAMPLES.every(q => ask(q).known) && ['item', 'goal', 'ware'].every(kind => ask(M.starter({ kind, name: 'Rhino' }), { about: { kind, name: 'Rhino', facts: [] } }).known) && M.starter(null) === '' && gos.length > 4 && gos.every(g => pages.has(g.page) && g.label);
  });
  T('Metis without AI: the way players type it: slang, short forms, the question word at the end, no question word at all', () => wrong([
    ['need neurodes where', /^Neurodes can drop from Made-up Boss/], ['neurode farm', /^Neurodes can drop/], ['where 2 farm neurodes', /^Neurodes can drop/], ['hwo do i get rhino', /^Rhino is built in the Foundry/], ['i need neurodes', /^Neurodes can drop/], ['running low on neurodes where do i go', /^Neurodes can drop/],
    ['soma p mr', /^Soma Prime needs Mastery Rank 7/], ['bramma mr', /Kuva Bramma needs Mastery Rank 15/], ['soma prime cc', /30%/], ['soma prime crit', /30%/], ['how much dmg does soma prime do', /12 damage a hit/], ['how big is the mag on the soma prime', /magazine of 200/],
    ['got rhino?', /^Yes: you own Rhino/], ['rhino owned', /^Yes: you own Rhino/], ['did i already get rhino', /^Yes: you own Rhino/], ['am i missing wisp', /^No: you do not own Wisp/], ['how many cells do i have', /^You have 12 Orokin Cell/], ['forma count', /^You have 7 Forma/], ['how much money do i have', /4,200,000/], ['plat balance', /\b120\b/],
    ['whats my rank', /\b22\b/], ['is my rhino maxed', /^Yes\. Your Rhino is rank 30/], ['whats left for wisp prime', /still needs 1 Wisp Prime Systems/], ['what mats for rhino', /5 Neurodes/], ['how many neurodes does rhino need', /5 Neurodes/], ['rhino build time', /1 day/], ['soma prime barrel vaulted', /^No: Soma Prime Barrel can still/], ['is wisp prime still obtainable', /^No: every relic/],
    ['whats rhinos 4', /^Rhino Stomp is Rhino's fourth ability/], ['iron skin', /Rhino's second ability/], ['whose ability is roar', /Rhino's third/], ['does steel meridian sell vaykor hek', /^Yes\. Steel Meridian sells/], ['is vaykor hek sold by new loka', /^No, not New Loka\. Steel Meridian sells/],
    ['is corrosive good against grineer', /^Yes: Corrosive does 50% more/], ['is viral good vs grineer', /^Viral does neither more nor less damage to Grineer/], ['what to use against grineer', /Corrosive/], ['heavy gunner weakness', /counts as Grineer/], ['is it warm or cold on vallis', /^Orb Vallis: Cold now/], ['when can i hunt eidolons', /night on the Plains of Eidolon now/]]));
  T('Metis without AI: more follow-ups: a number alone, a name with a question mark, "her", and after an answer that failed', () => {
    const after = (first, then) => ask(then, { before: ask(first).understood }).answer;
    const lost = ask('write me a poem', { before: ask('what mr is soma prime').understood });
    return /critical chance of 30%/.test(after('what mr is soma prime', 'crit chance?')) && /fire rate of 15/.test(after('what mr is soma prime', 'and its fire rate')) && /^You have 1 Serration/.test(after('what does serration do', 'how many do i have')) && /^Mesa's abilities/.test(after('rhino abilities', 'mesa?'))
      && /^Yes, there is Wisp Prime/.test(after('do i own wisp', 'does she have a prime')) && /fire rate of 15/.test(ask('and its fire rate', { before: lost.understood }).answer) && /^Orb Vallis: Cold now/.test(after('is it night on cetus', 'what about vallis'));
  });
  T('Metis without AI: words of the game that are no item are explained; a thing asked to be done, a reason or an opinion is not answered with an item\'s numbers', () => {
    if (!/Requiem/.test(ask('what is a lich').answer) || !/Grineer weapons/.test(ask('what are kuva weapons').answer) || !/Vaulted means/.test(ask('what does vaulted mean').answer) || !/account's level/.test(ask('what does mr stand for').answer)) return false;
    const list = ['sell my rhino', 'buy rhino for me', 'add rhino to my goals', 'delete my goals', 'why is rhino so good', 'do you like rhino', 'rate my rhino build', 'make me a build for rhino', 'is rhino worth getting', 'is rhino tradable', 'how do i beat rhino', 'how many forma does rhino need', 'how do i get steel meridian standing', 'what drops from fossa'];
    const bad = list.filter(q => ask(q).known).map(q => q + ' -> ' + ask(q).answer);
    if (bad.length) throw new Error(bad.join(' | '));
    return true;
  });
  T('Metis without AI: when it is not sure what is asked about a thing, it says so and offers the likely questions', () => { const r = ask('rhino banana telephone'); return /^I'm not sure what you are asking about Rhino/.test(r.answer) && r.asks.length === 4 && r.asks.every(q => ask(q).answer); });
  T('Metis without AI: a broken lookup or a very long question is an answer, not an error', () => {
    const broken = Object.assign({}, ctx, { dropsFor: () => { throw new Error('made up'); }, waysFor: () => { throw new Error('made up'); }, worldRows: () => { throw new Error('made up'); } });
    return typeof ask('where do i get rhino', null, broken).answer === 'string' && typeof ask('sortie', null, broken).answer === 'string' && typeof ask('rhino '.repeat(400)).answer === 'string';
  });
  PantheonCheck.total('PantheonMetisBasic.answer', M.answer, { arity: 3, good: ['where do i get rhino', ctx, {}] });
})(window.PantheonTest);
