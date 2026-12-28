// Tests for the drop index (app/js/engine/drops.js): vaulted relics told apart.
'use strict';

(function (T) {
  const D = window.PantheonDrops;
  T('drops: a relic nothing gives any more is marked vaulted and comes after the ones that can still be had', () => {
    const all = {
      missionRewards: { Void: { Hepit: { gameMode: 'Capture', rewards: [{ itemName: 'Lith A1 Relic', chance: 14 }] } } },
      relics: [
        { tier: 'Lith', relicName: 'A1', state: 'Intact', rewards: [{ itemName: 'Braton Prime Barrel', chance: 2 }] },
        { tier: 'Axi', relicName: 'Z9', state: 'Intact', rewards: [{ itemName: 'Braton Prime Barrel', chance: 25.33 }, { itemName: 'Paris Prime Grip', chance: 11 }] }]
    };
    const idx = D.buildDropIndex(all), barrel = D.sourcesFor(idx, 'Braton Prime Barrel'), grip = D.sourcesFor(idx, 'Paris Prime Grip');
    return barrel.length === 2 && barrel[0].relic === 'Lith A1' && !barrel[0].vaulted && barrel[0].where === 'Lith A1 (Intact)'
      && barrel[1].vaulted === true && barrel[1].where === 'Axi Z9 (Intact, vaulted)' && grip.length === 1 && grip[0].vaulted === true
      && D.sourcesFor(idx, 'Lith A1 Relic')[0].kind === 'Mission';
  });
  // (s57) Varzia's stock: a vaulted relic she sells now reads so and can be had; next week it reads vaulted again.
  T('drops: a vaulted relic Varzia sells now reads "Varzia sells it now", is not vaulted, and goes back when she stops', () => {
    const all = { relics: [{ tier: 'Axi', relicName: 'Z9', state: 'Intact', rewards: [{ itemName: 'Paris Prime Grip', chance: 11 }] }, { tier: 'Meso', relicName: 'B2', state: 'Intact', rewards: [{ itemName: 'Paris Prime Grip', chance: 2 }] }] };
    const idx = D.buildDropIndex(all), grip = () => D.sourcesFor(idx, 'Paris Prime Grip');
    const n = D.markOnSale(idx, ['Meso B2 Relic']);
    const on = grip().map(s => [s.where, s.vaulted, !!s.varzia]);
    const n2 = D.markOnSale(idx, []);
    const off = grip().map(s => [s.where, s.vaulted, !!s.varzia]);
    return n === 1 && on[0][0] === 'Meso B2 (Intact, Varzia sells it now)' && on[0][1] === false && on[0][2] && on[1][1] === true &&
      n2 === 0 && off.every(x => x[1] === true && !x[2] && / vaulted\)$/.test(x[0])) && D.markOnSale(null, ['x']) === 0;
  });
  T('drops: vaulted is "every source a vaulted relic"; Varzia selling its relics makes it resurgence (still vaulted, until her rotation ends); one still dropping, a mission or no sources is not; bad input is not', () => {
    const all = {
      missionRewards: { Void: { Hepit: { gameMode: 'Capture', rewards: [{ itemName: 'Lith A1 Relic', chance: 14 }, { itemName: 'Made Resource', chance: 5 }] } } },
      relics: [
        { tier: 'Lith', relicName: 'A1', state: 'Intact', rewards: [{ itemName: 'Braton Prime Barrel', chance: 2 }] },
        { tier: 'Axi', relicName: 'Z9', state: 'Intact', rewards: [{ itemName: 'Braton Prime Barrel', chance: 25.33 }, { itemName: 'Paris Prime Grip', chance: 11 }] }]
    };
    const idx = D.buildDropIndex(all);
    const before = D.vaultedOf(idx, 'Paris Prime Grip') && D.vaultOf(idx, 'Paris Prime Grip').state === 'vaulted' && !D.vaultedOf(idx, 'Braton Prime Barrel') &&
      D.vaultOf(idx, 'Braton Prime Barrel').state === 'available' && !D.vaultedOf(idx, 'Made Resource') && D.vaultOf(idx, 'Nothing At All').state === '' && !D.vaultedOf(idx, 'Nothing At All');
    D.markOnSale(idx, ['Axi Z9 Relic'], { until: 1800000000000 });
    const sale = D.vaultOf(idx, 'Paris Prime Grip'), onSale = sale.state === 'resurgence' && sale.until === 1800000000000 && D.vaultedOf(idx, 'Paris Prime Grip') && D.vaultOf(idx, 'Braton Prime Barrel').state === 'available';
    D.markOnSale(idx, ['Axi Z9 Relic'], { until: 'soon' });
    const noEnd = D.vaultOf(idx, 'Paris Prime Grip').state === 'resurgence' && D.vaultOf(idx, 'Paris Prime Grip').until === null;
    D.markOnSale(idx, []);
    return before && onSale && noEnd && D.vaultOf(idx, 'Paris Prime Grip').state === 'vaulted' && D.vaultedOf(idx, 'Paris Prime Grip') && [null, 5, {}].every(v => D.vaultState(v) === '') && D.vaultOf(null, 'x').state === '' && [null, undefined, 5, 'x', {}, [null, 5], [{ kind: 'Relic' }]].every(v => D.isVaulted(v) === false) &&
      D.isVaulted([{ kind: 'Relic', vaulted: true }, null]) === true && D.sourcesFor(null, 'x').length === 0 && D.sourcesFor({}, 'x').length === 0 && D.vaultedOf(undefined, null) === false;
  });
  T('drops: a reward list that stands two or three times under one mission counts once; a thing listed twice in one list adds up; different lists under one name are kept and marked', () => {
    const one = [['Lith Z1 Relic', 60], ['Test Part Blueprint', 39.2], ['100 Endo', 0.79]], rows = l => l.map(([itemName, chance]) => ({ itemName, chance }));
    const all = { missionRewards: { Mars: {
      Twice: { gameMode: 'Spy', rewards: { A: rows([...one, ...one]), B: rows([...one, ...one, ...one]) } },
      Pair: { gameMode: 'Capture', rewards: rows([['Lith Z2 Relic', 6.67], ['Lith Z3 Relic', 86.66], ['Lith Z2 Relic', 6.67]]) },
      Mixed: { gameMode: 'Assassination', rewards: { C: rows([['Lith Z4 Relic', 8], ['100 Endo', 92], ['Lith Z4 Relic', 3], ['200 Endo', 97]]) } },
      Odd: { gameMode: 'Rescue', rewards: rows([['Lith Z5 Relic', 70], ['Lith Z6 Relic', 70], ['Lith Z5 Relic', 70]]) }
    } } };
    const idx = D.buildDropIndex(all), of = n => D.sourcesFor(idx, n).map(s => (s.rotation || '-') + ' ' + s.chance + (s.lists ? ' of ' + s.lists : '')).sort().join('; ');
    const track = PantheonDropTrack.placesOf(D.sourcesFor(idx, 'Lith Z1 Relic'))[0];
    return of('Lith Z1 Relic') === 'A 60; B 60' && of('Test Part Blueprint') === 'A 39.2; B 39.2' && track.chances.A === 60 && track.chances.B === 60 && !track.lists &&
      of('Lith Z2 Relic') === '- 13.34' && of('Lith Z4 Relic') === 'C 3 of 2; C 8 of 2' && of('Lith Z5 Relic') === '- 140' && all.missionRewards.Mars.Pair.rewards[0].chance === 6.67;
  });
  // (2026-12-27) DE's own tables (DeDrops.json) before the community copy, which leaves some out.
  T('drops: DE\'s own tables are used where they are downloaded: a node\'s two missions apart, bounties and relics the copy lacks, a boss\' sigil, an enemy\'s chance times its table\'s; syndicates still from the copy; the copy alone still works', () => {
    const copy = { missionRewards: { Mars: { 'Made Node': { gameMode: 'Survival', rewards: { A: [{ itemName: 'Copy Only Part', chance: 100 }] } } } },
      sigilByAvatar: [{ source: 'Made Boss', items: [{ item: 'Made Sigil', chance: 10 }] }],
      cetusBountyRewards: [{ bountyLevel: 'Level 5 - 15 Cetus Bounty', rewards: { A: [{ itemName: 'Made Bounty Part', chance: 20, stage: 'Stage 1' }] } }],
      syndicates: { 'Made Syndicate': [{ item: 'Made Offering', place: 'Made Syndicate, Friend', standing: 100 }] } };
    const de = { sections: {
      missionRewards: [{ title: 'Mars/Made Node (Survival)', chance: null, rows: [['A', null, 'Made Part', 100]] }, { title: 'Event: Mars/Made Node (Excavation)', chance: null, rows: [['A', null, 'Made Part', 40], ['A', null, '100 Endo', 60]] },
        { title: 'Venus/Made Cloud (Skirmish) Extra', chance: null, rows: [[null, null, 'Made Extra', 5]] }, { title: 'Mars/Made Node (Caches)', chance: null, rows: [['A', null, 'Made Cache', 5]] }, { title: 'Recall: Week 1', chance: null, rows: [[null, null, 'Made Event Part', 5]] }],
      relicRewards: [{ title: 'Requiem Ii Relic (Intact)', chance: null, rows: [[null, null, 'Made Relic Part', 11]] }],
      tauRewards: [{ title: 'Level  55 - 60 Tau Fornax Docks Bounty', chance: null, rows: [[null, 'Final stage', '10X Made Tau Thing', 21.05]] }],
      sigilByAvatar: [{ title: 'Made Boss', chance: 50, rows: [[null, null, 'Made Sigil', 20]] }],
      relicByAvatar: [{ title: 'Made Beast', chance: 20, rows: [[null, null, 'Lith Z1 Relic', 10], [null, null, 'Lith Z1 Relic', 10]] }, { title: 'Made Beast', chance: 20, rows: [[null, null, 'Lith Z1 Relic', 20]] }] } };
    const both = D.buildDropIndex(copy, de), alone = D.buildDropIndex(copy, null), of = (i, n) => D.sourcesFor(i, n).map(s => s.kind + ': ' + s.where + (s.rotation ? ' ' + s.rotation : '') + ' ' + s.chance).join('; ');
    return of(both, 'Made Part') === 'Mission: Made Node, Mars (Survival) A 100; Mission: Made Node, Mars (Excavation) A 40' && of(both, 'Copy Only Part') === '' &&
      of(both, 'Made Extra') === 'Mission: Made Cloud (Extra), Venus (Skirmish) 5' && of(both, 'Made Cache') === 'Mission: Made Node (Caches), Mars (Caches) A 5' && of(both, 'Made Event Part') === 'Activity: Recall: Week 1 5' &&
      D.sourcesFor(both, 'Made Relic Part')[0].relic === 'Requiem II' && of(both, 'Made Tau Thing') === 'Bounty: Fornax Docks bounty, level 55-60, Final stage 21.05' && D.sourcesFor(both, 'Made Tau Thing')[0].amount === 10 &&
      of(both, 'Made Sigil') === 'Enemy: Made Boss 10' && of(both, 'Lith Z1 Relic') === 'Enemy: Made Beast 4' && D.sourcesFor(both, 'Made Offering')[0].cost === '100 standing' &&
      of(alone, 'Copy Only Part') === 'Mission: Made Node, Mars (Survival) A 100' && of(alone, 'Made Sigil') === 'Enemy: Made Boss 10' && of(alone, 'Made Bounty Part') === 'Bounty: Cetus bounty, level 5-15, Stage 1 A 20' &&
      D.buildDropIndex(null, null).size === 0 && D.buildDropIndex(null, de).size > 5 && D.buildDropIndex(copy, { sections: null }).size === alone.size;
  });
  T('drops: a star chart place lists what it gives by rotation, its caches and extra rewards marked; a Railjack mission by its Proxima; no other planet\'s place', () => {
    const row = (r, n, c) => [r, null, n, c], index = D.buildDropIndex({}, { sections: { missionRewards: [
      { title: 'Mars/Made Node (Survival)', rows: [row('B', 'Second', 10), row('A', 'Rarer', 5), row('A', '100 Endo', 50)] }, { title: 'Mars/Made Node (Caches)', rows: [row('A', 'Hidden', 20)] },
      { title: 'Venus/Made Node (Spy)', rows: [row('A', 'Elsewhere', 20)] }, { title: 'Mars/Made Node Two (Spy)', rows: [row('A', 'Other Place', 20)] }, { title: 'Earth/Made Strait (Skirmish) Extra', rows: [row(null, 'Hull', 6)] }] } });
    const say = (n, p) => D.givenAt(index, n, p).map(r => [r.item, r.rotation, r.amount, r.chance, r.part].join(' ')).join('; ');
    return say('Made Node', 'Mars') === 'Endo A 100 50 Survival; Rarer A 1 5 Survival; Second B 1 10 Survival; Hidden A 1 20 Caches' && say('Made Strait', 'Earth Proxima') === 'Hull  1 6 Extra' &&
      say('Nowhere', 'Mars') === '' && D.givenAt(null, 'Made Node', 'Mars').length === 0;
  });
  T('drops: a bounty is named by its place and level, not by the key of its table', () => D.bountyName('Level  55 - 60 WF1999 Bounty') === 'Hex bounty, level 55-60' && D.bountyName('Level  65 - 70 Entrati Lab Bounty') === "Albrecht's Laboratories bounty, level 65-70" &&
    D.bountyName('Level 40 - 60 PROFIT-TAKER - PHASE 2') === 'Profit-Taker, phase 2, level 40-60' && D.bountyName('Level 30 - 40 Isolation Vault') === 'Isolation Vault, level 30-40' && D.bountyName('First Completion') === 'Profit-Taker bounty, first completion' &&
    D.bountyName('constructor') === 'constructor' && D.bountyName('') === 'Bounty');
})(window.PantheonTest);
