// Tests for The Circuit's weekly offers (app/js/engine/circuit.js): this week from a made-up world state, the other
// weeks from the wiki's rotation.
'use strict';

(function (T) {
  const K = window.PantheonCircuit, DAY = 86400000;
  const mon = Date.UTC(2030, 0, 7);   // a Monday
  const now = { from: mon + 1000, to: mon + 7 * DAY, normal: ['Frost', 'Ash', 'Nyx'], hard: ['Zylok', 'Sibear', 'Dread', 'Despair', 'Hate'] };
  T('circuit: a week starts Monday 00:00 UTC', () => K.weekStart(mon + 3 * DAY + 5000) === mon && K.weekStart(mon - 1) === mon - 7 * DAY && K.weekStart(mon) === mon);
  T('circuit: this week is the game\'s own lists, in its order', () => {
    const w = K.week(mon + 2 * DAY, now);
    return w.fromGame && w.from === mon && w.normal.join() === 'Frost,Ash,Nyx' && w.hard.length === 5 && !w.hardUnchecked;
  });
  T('circuit: other weeks follow the rotation from where this week sits (Warframes 11 weeks, adapters A to I, marked unchecked)', () => {
    const next = K.week(mon + 7 * DAY, now), before = K.week(mon - 14 * DAY, now), lap = K.week(mon + 11 * 7 * DAY, now);
    return !next.fromGame && next.normal.join() === 'Saryn,Vauban,Nova' && next.hard.join() === 'Dera,Sybaris,Cestra,Sicarus,Okina' && next.hardUnchecked &&
      before.normal.join() === 'Excalibur,Trinity,Ember' && before.hard[0] === 'Torid' && lap.normal.join() === 'Ash,Frost,Nyx';
  });
  T('circuit: with no world state, or this week not in the rotation, other weeks are left empty', () => {
    const none = K.week(mon, null), odd = K.week(mon + 7 * DAY, { from: mon, normal: ['Made', 'Up'], hard: [] });
    return none.normal.length === 0 && !none.fromGame && odd.normal.length === 0 && !odd.normalKnown && K.week(mon, { from: mon, normal: ['Made'], hard: [] }).normal.join() === 'Made';
  });
})(window.PantheonTest);
