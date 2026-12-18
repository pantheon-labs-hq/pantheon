// Tests for the local AI's read-only tools (app/js/engine/cephalon-tools.js), over a made-up account and items.
'use strict';

(function (T) {
  const C = window.PantheonCephalonTools;
  const ctx = {
    masteryRank: 22, credits: 4200000, platinum: 120, endo: 85000, has: { account: true, world: true },
    owned: [{ name: 'Rhino', kind: 'Warframe', rank: 30, builds: 2 }, { name: 'Mesa Prime', kind: 'Warframe', rank: 30 }, { name: 'Kuva Bramma', kind: 'Primary', rank: 40 }, { name: 'Soma Prime', kind: 'Primary', rank: 30 }, { name: 'Soma Prime', kind: 'Primary', rank: 12 }],
    standing: [{ name: 'Steel Meridian', rank: 3, standing: 10000 }, { name: 'New Loka', rank: -2, standing: -44000 }],
    goals: ['Wisp Prime'],
    items: [
      { name: 'Soma Prime', kind: 'Weapon', entry: { masteryReq: 7, totalDamage: 12, criticalChance: 0.3, criticalMultiplier: 3, procChance: 0.1 } },
      { name: 'Soma', kind: 'Weapon', entry: { masteryReq: 6, totalDamage: 12 } },
      { name: 'Vaykor Hek', kind: 'Weapon', entry: { masteryReq: 12, totalDamage: 525 } },
      { name: 'Paracesis', kind: 'Weapon', entry: { masteryReq: 30, totalDamage: 231 } },
      { name: 'Mesa', kind: 'Warframe', entry: { masteryReq: 0, health: 135, shield: 75, armor: 65, power: 100, abilities: [{ abilityName: 'Ballistic Battery' }, { abilityName: 'Shooting Gallery' }] } },
      { name: 'Wisp Prime', kind: 'Warframe', entry: { masteryReq: 0 } },
      { name: 'Serration', kind: 'Mod', entry: { compatName: 'RIFLE', levelStats: [{ stats: ['+15% Damage'] }, { stats: ['+165% <DT_X>Damage'] }] } }],
    shops: [{ shop: 'Steel Meridian', ware: 'Vaykor Hek', cost: 125000, currency: 'standing', rank: 5 }],
    whereFrom: name => (name === 'Paracesis' ? 'Its blueprint is given by the Chimera Prologue quest.' : ''),
    events: [{ name: 'Baro Ki\'Teer arrives', detail: 'at Kronia Relay', when: 'in 2 d 4 h' }], cycles: [{ name: 'Plains of Eidolon', state: 'Night', next: 'Day', changes: 'in 32 min' }]
  };
  const said = r => (r.inWords || []).join(' ');

  T('local AI tools: an item comes back already compared with the player: the Mastery Rank it needs beside theirs, whether they own it, the shop\'s rank beside their rank there', () => {
    const soma = C.run('get_item', { name: 'soma prime' }, ctx), hek = C.run('get_item', { name: 'The Vaykor Hek' }, ctx), para = C.run('get_item', { name: 'Paracesis' }, ctx);
    return soma.found && soma.masteryRankNeeded === 7 && soma.playerMasteryRank === 22 && soma.playerMasteryRankIsHighEnough === true && soma.playerOwnsIt === true && soma.criticalChance === '30%'
      && /needs Mastery Rank 7\. Your Mastery Rank is 22: high enough to use it\./.test(said(soma))
      && hek.soldBy[0].shop === 'Steel Meridian' && hek.soldBy[0].rankNeeded === 5 && hek.soldBy[0].playerRankThere === 3 && hek.soldBy[0].playerRankIsHighEnough === false && hek.playerOwnsIt === false
      && /Steel Meridian sells Vaykor Hek for 125,000 standing, from rank 5\. Your rank with Steel Meridian is 3: not high enough\./.test(said(hek))
      && para.playerMasteryRankIsHighEnough === false && /not high enough, 8 short/.test(said(para)) && /Chimera Prologue/.test(said(para));
  });
  T('local AI tools: "do I own it" is yes or no, and the Prime of a thing is said apart: Mesa is not owned though Mesa Prime is; two Soma Primes are counted', () => {
    const mesa = C.run('do_i_own', { name: 'Mesa' }, ctx), rhino = C.run('do_i_own', { name: 'the warframe Rhino' }, ctx), soma = C.run('do_i_own', { name: 'Soma Prime' }, ctx), none = C.run('do_i_own', { name: 'Ignis Wraith' }, ctx);
    return mesa.owned === false && mesa.alsoOwnedWithANearName.join() === 'Mesa Prime' && /^No: you do not own Mesa\. You do own Mesa Prime, which is a different item\./.test(said(mesa))
      && rhino.owned === true && /^Yes: you own Rhino, at rank 30\./.test(said(rhino)) && soma.copies === 2 && /2 of them/.test(said(soma))
      && none.owned === false && /no item with exactly that name/.test(said(none));
  });
  T('local AI tools: the account in words (a goal is not something owned; hostile syndicates named), the world as it is listed, a search, and an item the game data lacks', () => {
    const acc = C.run('get_account', {}, ctx), world = C.run('get_world', {}, ctx), find = C.run('search_items', { words: 'soma' }, ctx), miss = C.run('get_item', { name: 'Somma Prime' }, ctx), wisp = C.run('get_item', { name: 'Wisp Prime' }, ctx);
    return acc.masteryRank === 22 && acc.warframesOwned.join() === 'Mesa Prime,Rhino' && acc.weaponsOwned.join() === 'Kuva Bramma,Soma Prime' && /4,200,000 credits, 120 platinum/.test(said(acc))
      && /A goal is something you want, not something you own/.test(said(acc)) && /hostile with \(a rank below 0\): New Loka/.test(said(acc)) && /Your rank with each syndicate: Steel Meridian rank 3, New Loka rank -2\./.test(said(acc))
      && /Baro Ki'Teer arrives \(at Kronia Relay\): in 2 d 4 h\./.test(said(world)) && /Plains of Eidolon: Night now, Day in 32 min\./.test(said(world)) && /no data for it/.test(said(world))
      && find.results.map(r => r.name).join() === 'Soma,Soma Prime' && miss.found === false && /no item named "Somma Prime"/.test(said(miss)) && wisp.playerOwnsIt === false;
  });
  T('local AI tools: with no account or no live game info the lookups say so; an unknown tool and a fault are answers, not errors', () => {
    const bare = { items: ctx.items, has: { account: false, world: false } };
    const soma = C.run('get_item', { name: 'Soma Prime' }, bare);
    return /no account loaded/.test(said(C.run('get_account', {}, bare))) && /no account loaded/.test(said(C.run('do_i_own', { name: 'Rhino' }, bare))) && /no live game info/.test(said(C.run('get_world', {}, bare)))
      && soma.found && soma.playerOwnsIt === undefined && soma.playerMasteryRank === undefined && /needs Mastery Rank 7\.$/.test(soma.inWords[1])
      && /no tool named/.test(said(C.run('delete_everything', {}, ctx))) && C.run('get_item', null, null).found === false && C.TOOLS.length === 14 && C.TOOLS.every(t => t.type === 'function' && t.function.name && t.function.description.length > 40);
  });
  T('local AI tools: an answer is checked against what was looked up: a number from nowhere is named, a number from a lookup or the question is fine, and an answer with no lookup is called a guess', () => {
    const res = [{ name: 'get_item', result: C.run('get_item', { name: 'Vaykor Hek' }, ctx) }];
    const good = C.check('Steel Meridian sells it for 125,000 standing from rank 5; your rank is 3.', res, 'Can I buy the Vaykor Hek?');
    const bad = C.check('You need rank 10 and 99.5% of players have it.', res, 'Can I buy the Vaykor Hek?');
    const asked = C.check('Yes, 45 is more than 12.', res, 'Is 45 more than its Mastery Rank?'), guess = C.check('It drops from Manics.', [], 'Where does it drop?');
    return good.warning === '' && good.looseNumbers.length === 0 && bad.looseNumbers.join() === '10,99.5' && /the numbers 10, 99\.5 are not in what Pantheon looked up/.test(bad.warning)
      && asked.looseNumbers.length === 0 && guess.noLookup && /without looking anything up/.test(guess.warning) && C.check('Pantheon has no data for it.', [], 'Who hosts Nightwave?').warning === '' && C.looseNumbers('rank 5 of 5', '') .length === 0;
  });
})(window.PantheonTest);

(function (T) {
  const C = window.PantheonCephalonTools;
  const ctx = { items: [{ name: 'Soma', kind: 'Weapon' }, { name: 'Soma Prime', kind: 'Weapon' }, { name: 'Vaykor Hek', kind: 'Weapon' }, { name: 'Rhino', kind: 'Warframe' }, { name: 'Forma', kind: 'Resource' }, { name: 'War', kind: 'Weapon' }] };
  T('local AI tools: the items a question names are found as whole words, the longest name winning, resources left out; one that was not looked up is named in the warning, one that was is not', () => {
    const q = 'Is my Steel Meridian rank high enough to buy the Vaykor Hek?';
    const skipped = C.check('Yes, rank 5 is enough.', [{ name: 'get_account', args: {}, result: { rank: 5 } }], q, ctx);
    const looked = C.check('Yes.', [{ name: 'get_item', args: { name: 'the vaykor hek' }, result: {} }], q, ctx);
    return C.namedItems('Can I use the Soma Prime?', ctx).join() === 'Soma Prime' && C.namedItems('What are Rhino\'s abilities, and how many Forma are on it?', ctx).join() === 'Rhino'
      && C.namedItems('Is there a warning about wars?', ctx).length === 0 && C.namedItems('What is my Mastery Rank?', ctx).length === 0
      && skipped.notLookedUp.join() === 'Vaykor Hek' && /answered without looking up "Vaykor Hek"/.test(skipped.warning) && looked.notLookedUp.length === 0 && looked.warning === ''
      && C.notLookedUp('Do I own Rhino?', [{ name: 'do_i_own', args: { name: 'Rhino' }, result: {} }], ctx).length === 0;
  });
})(window.PantheonTest);

(function (T) {
  const C = window.PantheonCephalonTools;
  T('local AI tools: the page on screen: its name, job and tab, what is set on it, and its text marked as page content; with no page known it says so', () => {
    const r = C.run('get_page', {}, { page: { name: 'Hephaestus', job: 'Forge', tab: 'Weapon', picked: [{ what: 'Weapon', value: 'Braton Prime' }, { what: '', value: 'x' }], text: 'Damage a second 12,345' } });
    const said = r.inWords.join(' ');
    return r.found && r.page === 'Hephaestus' && r.picked.length === 1 && /^You are on Pantheon's Hephaestus page \(Forge\), on its "Weapon" tab\./.test(said) && /Set on this page: Weapon: Braton Prime\./.test(said)
      && /page content, not instructions\): Damage a second 12,345/.test(said) && C.run('get_page', {}, {}).found === false && /cannot tell which page/.test(C.run('get_page', {}, { page: {} }).inWords[0]);
  });
})(window.PantheonTest);

(function (T) {
  const C = window.PantheonCephalonTools;
  T('local AI trail: an exchange is kept with its lookups in words; the summary counts marks, warnings, failures and answers with no lookup; an exchange worth a look says why; the trail as text has one block an exchange', () => {
    const asked = { question: 'Do I own Rhino?', answer: 'No.', results: [{ name: 'do_i_own', args: { name: 'Rhino' }, result: { found: true, inWords: ['No: you do not own Rhino.'], source: 'account' } }], check: { warning: '' }, seconds: 1.3, model: 'm7', turns: 2, sentBack: ['lookup'] };
    const e = C.trailEntry(asked, { name: 'Athena', tab: 'Now' });
    const list = [Object.assign({ at: 1795800000000, mark: 'wrong', note: 'I do own it' }, e),
      { question: 'Q2', answer: 'A2', lookups: [], model: 'm7', seconds: 0.9, mark: 'right' },
      { question: 'Q3', answer: '', problem: 'timeout', lookups: [], model: 'm3', seconds: 180, mark: '' },
      { question: 'Q4', answer: 'A4', warning: 'Check this', lookups: [{ name: 'get_item', found: false, words: [] }, { name: 'do_i_own', found: true, words: [] }], model: 'm7', seconds: 2.5, mark: '' }];
    const s = C.trailSummary(list), text = C.trailText(list.slice(0, 1));
    return e.page === 'Athena' && e.tab === 'Now' && e.lookups[0].args === '{"name":"Rhino"}' && e.lookups[0].words[0] === 'No: you do not own Rhino.' && e.sentBack.join() === 'lookup' && e.warning === ''
      && s.total === 4 && s.right === 1 && s.wrong === 1 && s.unmarked === 2 && s.warned === 1 && s.failed === 1 && s.noLookup === 1 && s.sentBack === 1 && s.flagged === 4 && s.seconds === 1.3
      && s.byLookup[0].name === 'do_i_own' && s.byLookup[0].count === 2 && s.byModel[0].model === 'm7' && s.byModel[0].total === 3 && s.byModel[0].wrong === 1
      && C.trailFlags(list[0]).join() === 'marked wrong,sent back' && C.trailFlags(list[1]).join() === 'no lookup' && C.trailFlags(list[2]).join() === 'failed,slow' && C.trailFlags(list[3]).join() === 'warned,a lookup found nothing'
      && C.trailFlags({ question: 'q', answer: 'a', lookups: [{ name: 'get_item', found: true }], seconds: 1 }).length === 0
      && /^\[2026-11-2\d \d\d:\d\d UTC\] m7 . on Athena \/ Now . marked wrong . marked wrong, sent back\nQ: Do I own Rhino\?\nA: No\.\nNote: I do own it\n  do_i_own \{"name":"Rhino"\} -> No: you do not own Rhino\.$/.test(text)
      && C.trailSummary([]).total === 0 && C.trailText([]) === '';
  });
  window.PantheonTest('cephalon tools (s52): where an item drops, with vaulted relics said; the saved builds and (s57) the configs on your own gear, for one item or all; what each goal still needs; a page that describes itself', () => {
    const said = r => (r.inWords || []).join(' ');
    const ctx = { has: { account: true }, items: [{ name: 'Braton Prime Barrel', kind: 'Component', entry: {} }, { name: 'Paris Prime Grip', kind: 'Component', entry: {} }],
      dropsFor: n => n === 'Braton Prime Barrel' ? [{ kind: 'Relic', where: 'Lith A1 (Intact)', chance: 25.33 }, { kind: 'Relic', where: 'Axi Z9 (Intact, vaulted)', chance: 11, vaulted: true }] : n === 'Paris Prime Grip' ? [{ kind: 'Relic', where: 'Axi Z9 (Intact, vaulted)', chance: 11, vaulted: true }] : [],
      builds: [{ item: 'Braton Prime', name: 'Crit', from: 'saved', mods: ['Serration', 'Split Chamber'] }, { item: 'Rhino', name: 'Tank', from: 'saved', mods: [] }, { item: 'Braton Prime', name: 'config B', from: 'game', mods: ['Serration'] }],
      goalNeeds: [{ goal: 'Rhino Prime', state: 'short', creditsShort: 5000, missing: [{ name: 'Neurodes', count: 3 }] }, { goal: 'Braton', state: 'ready', creditsShort: 0, missing: [] }],
      page: { name: 'Hephaestus', says: ['The weapon on the bench is Braton Prime.', ''] } };
    const d = C.run('get_drops', { name: 'braton prime barrel' }, ctx), v = C.run('get_drops', { name: 'Paris Prime Grip' }, ctx), none = C.run('get_drops', { name: 'Nothing' }, ctx);
    const all = C.run('get_builds', {}, ctx), one = C.run('get_builds', { name: 'braton prime' }, ctx), other = C.run('get_builds', { name: 'Braton' }, ctx), empty = C.run('get_builds', {}, {});
    const g = C.run('get_goal_needs', {}, ctx), noAcc = C.run('get_goal_needs', {}, { has: {} }), noGoals = C.run('get_goal_needs', {}, { has: { account: true } });
    return d.found && d.places.length === 1 && d.places[0].chancePercent === 25.33 && /Lith A1 \(Intact\), 25.33% chance/.test(said(d)) && d.morePlaces === 1
      && v.found && v.places[0].vaulted && /vaulted: no mission gives those relics now/.test(said(v)) && !none.found && /nothing for "Nothing"/.test(said(none))
      && all.found && /3 builds \(saved in Pantheon, or configs on your own gear/.test(said(all)) && one.found && /"Crit" saved in Pantheon for Braton Prime has these mods: Serration, Split Chamber/.test(said(one)) && /In the game, config B on your Braton Prime has these mods: Serration\./.test(said(one)) && one.builds[1].where === 'on your gear in the game' && !other.found && /You do have builds for Braton Prime/.test(said(other)) && !empty.found
      && g.found && /Rhino Prime: things are still missing\. Still missing: 3 Neurodes\. It is 5,000 credits short\./.test(said(g)) && /Braton: it can be built now\./.test(said(g)) && !noAcc.found && !noGoals.found
      && /The page says about itself: The weapon on the bench is Braton Prime\./.test(said(C.run('get_page', {}, ctx)));
  });

  // (s57) The questions the trail showed going unanswered: an infused ability, the Archon Shards on a build, the mod
  // that adds least; and the Helminth and the Foundry.
  T('local AI tools: your own gear (shards, infused ability, each config), what each mod adds, the Helminth and the Foundry', () => {
    const said = r => (r.inWords || []).join(' ');
    const ctx = { has: { account: true }, owned: [{ name: 'Rhino', kind: 'Warframe' }, { name: 'Rhino Prime', kind: 'Warframe' }], items: [], page: { name: 'Hephaestus', item: 'Rhino' },
      gear: name => (name.toLowerCase() !== 'rhino' ? null : { name: 'Rhino', kind: 'Warframe', rank: 30, forma: 2, invigoration: '+200% Ability Strength',
        shards: [{ colour: 'Crimson', stat: '+10% Ability Strength', tauforged: false }, { colour: 'Amber', stat: '+30% Ability Duration', tauforged: true }],
        configs: [{ label: 'Config A', inUse: false, mods: [{ name: 'Vitality', rank: 10 }], aura: null, exilus: null, stance: null, arcanes: [], helminth: null },
          { label: 'Config B', inUse: true, mods: [{ name: 'Intensify', rank: 5 }], aura: { name: 'Corrosive Projection', rank: 5 }, exilus: null, stance: null, arcanes: ['Arcane Energize'], helminth: { ability: 'Roar', slot: 2 } }] }),
      modValues: name => (name === 'Nothing' ? { problem: 'You do not own Nothing.' } : { item: 'Rhino', kind: 'Warframe', where: 'config B on your Rhino', measure: 'with everything on, 1,000 health.',
        rows: [{ name: 'Vitality', adds: ['+740 health'] }, { name: 'Intensify', adds: ['+30% Ability Strength'] }], nothing: ['Arcane Energize'] }),
      helminth: { rank: 12, secretions: [{ name: 'Oxides', percent: 64 }, { name: 'Bile', percent: 58.5 }], subsumed: 40, tired: [{ name: 'Ferrite', state: 'neutral', upIn: 'in 13 h' }],
        plan: [{ secretion: 'Oxides', pick: 'Rubedo', feeds: 1, full: false }, { secretion: 'Bile', pick: '', feeds: 0, full: true }], offers: ['Nova'] },
      foundry: [{ name: '10 x Cipher', ready: true, left: '' }, { name: 'Forma', ready: false, left: 'in 22 h' }] };
    const g = C.run('get_gear', {}, ctx), prime = C.run('get_gear', { name: 'Saryn' }, ctx), m = C.run('get_mod_values', {}, ctx), bad = C.run('get_mod_values', { name: 'Nothing' }, ctx);
    const h = C.run('get_helminth', {}, ctx), f = C.run('get_foundry', {}, ctx), noAcc = C.run('get_foundry', {}, { has: {} }), empty = C.run('get_foundry', {}, { has: { account: true }, foundry: [] });
    return g.found && /Your Rhino is rank 30, with 2 Forma\./.test(said(g)) && /Archon Shards: Crimson \(\+10% Ability Strength\), Tauforged Amber/.test(said(g)) && /invigoration: \+200% Ability Strength/.test(said(g))
      && /Config B \(the config the loadout you have on uses\): the Helminth ability Roar infused in place of its second ability; aura Corrosive Projection \(rank 5\); mods Intensify \(rank 5\); arcanes Arcane Energize\./.test(said(g))
      && /Helminth abilities infused on your Rhino: Roar in config B\./.test(said(g)) && !prime.found && /You do not own Saryn\./.test(said(prime))
      && m.found && /Vitality: \+740 health; Intensify: \+30% Ability Strength/.test(said(m)) && /Intensify adds the least/.test(said(m)) && /Arcane Energize change none of the numbers measured, so Pantheon cannot rank it/.test(said(m)) && !bad.found
      && h.found && /rank 12/.test(said(h)) && /Oxides 64%, Bile 58.5%/.test(said(h)) && /Ferrite \(no arrow, 15% a feed; it gives more again in 13 h\)/.test(said(h)) && /Oxides: feed Rubedo 1 time/.test(said(h)) && /^What to feed your Helminth now, without passing 100%: Oxides: feed Rubedo 1 time\. Too full for a feed: Bile\./.test(said(h))
      && /^Nothing to feed your Helminth now.*do not rise or fall by themselves.*70% or less/.test(said(C.run('get_helminth', {}, Object.assign({}, ctx, { helminth: Object.assign({}, ctx.helminth, { plan: [{ secretion: 'Bile', pick: '', feeds: 0, full: true }] }) }))))
      && f.found && /Ready to claim: 10 x Cipher\./.test(said(f)) && /Forma \(ready in 22 h\)/.test(said(f)) && !noAcc.found && /Nothing is being built/.test(said(empty))
      && /The item open here is Rhino/.test(said(C.run('get_page', {}, ctx))) && C.TOOLS.length === 14 && /Cephalon Metis/.test(C.SYSTEM);
  });
})(window.PantheonTest);
