// Tests for the Riven check's part of Muninn's Mods and Rivens tab (app/js/riven-check.js) in every state it can be in, on
// made-up readings and a made-up inventory. No account, no helper, no picture of a game.
'use strict';

(function (T) {
  if (typeof rivenCheckBody !== 'function' || !window.PantheonScreenReadData) return;
  const type = '/Lotus/Upgrades/Mods/Randomized/LotusRifleRandomModRare', entries = window.PantheonScreenReadData.types.LotusRifleRandomModRare;
  const R = window.PantheonRiven, base = tag => entries.find(e => e.tag === tag).upgradeValues[0].value;
  const num = (tag, curse, roll) => Math.round(R.statValue(base(tag), 8, 2, 1, curse, roll) * 1000) / 10;
  const stat = (tag, label, roll, curse) => ({ tag, label, kind: 'percent', curse: !!curse, number: num(tag, curse, roll), roll, least: num(tag, curse, 0), most: num(tag, curse, 1), fits: true });
  const read = more => Object.assign({ weapon: 'Madeup Rifle', word: 'Saticron', rank: 8, ranks: [8], stats: [stat('WeaponCritChanceMod', 'Critical Chance', 0.75), stat('WeaponFireIterationsMod', 'Multishot', 0.25), stat('WeaponZoomFovMod', 'Zoom', 0.5, true)] }, more);
  const mine = { id: 'a', weapon: 'Madeup Rifle Base', itemType: type, rank: 3, buffs: [{ tag: 'WeaponCritChanceMod', u: 0.75 }, { tag: 'WeaponFireIterationsMod', u: 0.25 }], curses: [{ tag: 'WeaponZoomFovMod', u: 0.5 }] };
  const words = s => { const V = rivenCheck, was = [V.state, V.kept, V.error]; V.kept = []; V.error = ''; rivenCheckTake(s); try { return el('div', {}, ...rivenCheckBody()).textContent; } finally { [V.state, V.kept, V.error] = was; } };
  const state = x => Object.assign({ on: true, starting: false, game: true, why: '', error: '', seenAt: Date.now(), looks: 3, latest: null, kept: null }, x);

  T('Riven check page: each state says what is happening and what to do, and no code word is shown', () => {
    const all = ['idle', 'mission', 'off', 'vision', 'data', 'busy', 'error'].map(w => words(state({ on: false, why: w })));
    return /Read the Riven on the screen/.test(words(null)) && /Waiting for Warframe/.test(words(state({ game: false }))) && /Starting/.test(words(state({ starting: true }))) && /Looking for a Riven card/.test(words(state({}))) && /can\u2019t read its name yet/.test(words(state({ near: 'name' }))) &&
      all.every(t => t.length > 60) && new Set(all).size === 7 && !all.concat(words(state({ on: false, why: 'you' }))).some(t => /undefined|null|NaN/.test(t));
  });

  T('Riven check page: a reading as a table: the value, its roll of 100 and what it could have been; the good stats\' average leaves the curse out; two cards are told apart', () => {
    const one = words(state({ latest: { seq: 1, at: 1, sure: true, cards: [{ sure: true, read: read() }] } }));
    const two = words(state({ latest: { seq: 2, at: 1, sure: false, cards: [{ sure: true, read: read() }, { sure: false, read: read({ ranks: [7, 8] }) }] } }));
    const bad = words(state({ latest: { seq: 3, at: 1, sure: true, cards: [{ sure: true, read: read({ rank: null, ranks: [], stats: read().stats.map(s => Object.assign({}, s, { roll: null, least: null, most: null })) }) }] } }));
    // (a curse's roll is shown the other way round: the strongest it could be is 0)
    const curse = rivenCheckRoll({ curse: true, roll: 1 }) === 0 && rivenCheckRoll({ curse: true, roll: 0.15 }) === 85 && rivenCheckRoll({ curse: false, roll: 0.15 }) === 15 && rivenCheckRoll({ roll: null }) === null;
    return curse && /100 is the mildest/.test(one) && /Madeup Rifle Saticron/.test(one) && /Zoom \(curse\)/.test(one) && /average 50 of 100/.test(one) && one.includes('+' + num('WeaponCritChanceMod', false, 0.75) + '%') && one.includes(' to +' + num('WeaponCritChanceMod', false, 1) + '%') &&
      /Old rolls: /.test(two) && /New rolls: /.test(two) && /once more to be sure/.test(two) && /also fit rank 7,/.test(two) && /read wrong/.test(bad) && !/undefined|null|NaN/.test(one + two + bad);
  });

  T('Riven check page: readings against the inventory\'s exact rolls: right, a number read wrong, and a Riven the copy does not have (never counted as wrong)', () => {
    const wrong = read(); wrong.stats[1].number += 2;
    const a = rivenCheckAgainst([{ read: read() }, { read: wrong }, { read: read({ weapon: 'Another Rifle' }) }], [mine, { veiled: true, weapon: null }], () => entries);
    const b = rivenCheckAgainst([{ read: read() }], null, () => undefined);
    return a.same === 1 && a.differ.length === 1 && a.away === 1 && a.differ[0].was.stats[1].same === false && a.differ[0].was.stats[1].real === num('WeaponFireIterationsMod', false, 0.25) && b.away === 1;
  });
})(window.PantheonTest);
