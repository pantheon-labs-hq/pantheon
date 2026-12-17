// The Circuit's weekly offers (PantheonCircuit, 2026-12-16), for the Spiral Forecast's margin (as asked: "since each
// weekly reset gives new warframes and incarnons adaptors you can earn, we add that to the the calendar in the margin
// for each week"). Pure: no page, no clock of its own.
//
// The game names only this week's offers (the world state's EndlessXpSchedule: three Warframes for The Circuit, five
// Incarnon Genesis adapters for its Steel Path). The other weeks follow the wiki's rotation (The Circuit page, read
// 2026-12-16), placed by finding this week in it: the Warframes in an 11-week cycle; the adapters in weeks A to I,
// whose length the page does not state (taken as 9 and marked unchecked). A week is moved on from Monday 00:00 UTC.
'use strict';

(function (global) {
  const DAY = 86400000, WEEK = 7 * DAY;
  const NORMAL = [['Excalibur', 'Trinity', 'Ember'], ['Loki', 'Mag', 'Rhino'], ['Ash', 'Frost', 'Nyx'], ['Saryn', 'Vauban', 'Nova'],
    ['Nekros', 'Valkyr', 'Oberon'], ['Hydroid', 'Mirage', 'Limbo'], ['Mesa', 'Chroma', 'Atlas'], ['Ivara', 'Inaros', 'Titania'],
    ['Nidus', 'Octavia', 'Harrow'], ['Gara', 'Khora', 'Revenant'], ['Garuda', 'Baruuk', 'Hildryn']];
  const HARD = [['Braton', 'Lato', 'Skana', 'Paris', 'Kunai'], ['Boar', 'Gammacor', 'Angstrum', 'Gorgon', 'Anku'], ['Bo', 'Latron', 'Furis', 'Furax', 'Strun'],
    ['Lex', 'Magistar', 'Boltor', 'Bronco', 'Ceramic Dagger'], ['Torid', 'Dual Toxocyst', 'Dual Ichor', 'Miter', 'Atomos'],
    ['Ack & Brunt', 'Soma', 'Vasto', 'Nami Solo', 'Burston'], ['Zylok', 'Sibear', 'Dread', 'Despair', 'Hate'],
    ['Dera', 'Sybaris', 'Cestra', 'Sicarus', 'Okina'], ['Vectis', 'Stug', 'Ballistica', 'Destreza', 'Obex']];

  // The Monday 00:00 UTC that starts the week holding ms.
  function weekStart(ms) {
    const d = new Date(Math.floor(ms / DAY) * DAY), back = (d.getUTCDay() + 6) % 7;
    return d.getTime() - back * DAY;
  }
  const key = list => (list || []).map(n => String(n).toLowerCase().replace(/[^a-z&]/g, '')).sort().join('|');
  function placeIn(cycle, names) { const k = key(names); return k ? cycle.findIndex(w => key(w) === k) : -1; }

  // The week holding `at`: { from, to, normal: [names], hard: [names], fromGame, normalKnown, hardKnown, hardUnchecked }.
  // now: the world state's Circuit ({ from, normal, hard }, the game's week), or null. A week the rotation cannot place
  // (this week not found in it) has empty lists unless it is the game's own week.
  function week(at, now) {
    const from = weekStart(at), out = { from, to: from + WEEK, normal: [], hard: [], fromGame: false, normalKnown: false, hardKnown: false, hardUnchecked: false };
    const c = now && Number(now.from) ? now : null;
    if (!c) return out;
    const here = weekStart(Number(c.from) + DAY), off = Math.round((from - here) / WEEK);
    if (off === 0) {
      out.fromGame = true;
      out.normal = (c.normal || []).slice(); out.hard = (c.hard || []).slice();
      out.normalKnown = out.normal.length > 0; out.hardKnown = out.hard.length > 0;
      return out;
    }
    const n = placeIn(NORMAL, c.normal), h = placeIn(HARD, c.hard);
    if (n >= 0) { out.normal = NORMAL[(((n + off) % NORMAL.length) + NORMAL.length) % NORMAL.length].slice(); out.normalKnown = true; }
    if (h >= 0) { out.hard = HARD[(((h + off) % HARD.length) + HARD.length) % HARD.length].slice(); out.hardKnown = true; out.hardUnchecked = true; }
    return out;
  }

  const api = { week, weekStart, NORMAL, HARD, WEEK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonCircuit = api;
})(typeof window !== 'undefined' ? window : globalThis);
