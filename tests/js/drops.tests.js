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
})(window.PantheonTest);
