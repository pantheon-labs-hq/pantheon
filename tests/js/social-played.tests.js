// Tests for People you played with (app/js/engine/social-played.js, social step 2, piece 6): squadmates from a live view
// (missions only, never the player, the activity before counts too), a name seen again moves up and counts a new
// mission once, 30 days kept, one entry per name, Forget. Made-up players and places.
'use strict';

(function (T) {
  const W = window.PantheonPlayedWith;
  const NOW = Date.UTC(2026, 11, 20, 18, 0, 0), MIN = 60000, DAY = 86400000;
  const view = (players, o) => Object.assign({ found: true, writing: true, self: 'Myself',
    activity: { kind: 'mission', name: 'Made-Up Node', startedAt: 1000, players } }, o);

  T('played with: a live view gives the squadmates in missions, never the player or a hub crowd', () => {
    const a = W.fromLive(view(['Myself', 'Ana', ' Kai\u0000 ', 'ana']));
    const hub = W.fromLive(view(['Ana'], { activity: { kind: 'hub', name: 'Made-Up Hub', players: ['Ana'] } }));
    const before = W.fromLive(view([], { activity: null, previous: { kind: 'mission', node: 'Old Node', startedAt: 5, players: ['Oto', 'myself'] } }));
    return a.map(x => x.name).join() === 'Ana,Kai' && a[0].where === 'Made-Up Node' && a[0].run === '1000' && !hub.length
      && before.length === 1 && before[0].name === 'Oto' && before[0].where === 'Old Node' && !W.fromLive(null).length && !W.fromLive({ found: false }).length;
  });

  T('played with: seen again moves up and counts a new mission once; one entry per name, newest first', () => {
    let l = W.add([], W.fromLive(view(['Ana', 'Kai'])), NOW);
    l = W.add(l, W.fromLive(view(['Ana', 'Kai'])), NOW + MIN);            // the same mission, a minute on
    l = W.add(l, W.fromLive(view(['ANA'], { activity: { kind: 'mission', name: 'Other Node', startedAt: 9000, players: ['ANA'] } })), NOW + 30 * MIN);
    const ana = l.find(x => x.name.toLowerCase() === 'ana'), kai = l.find(x => x.name === 'Kai');
    return l.length === 2 && l[0] === ana && ana.runs === 2 && ana.where === 'Other Node' && ana.first === NOW && ana.at === NOW + 30 * MIN && kai.runs === 1 && kai.at === NOW + MIN;
  });

  T('played with: kept 30 days, bad entries dropped, Forget takes one name out', () => {
    const l = W.clean([{ name: 'Old', at: NOW - 31 * DAY }, { name: 'Ana', at: NOW - 29 * DAY }, { name: '', at: NOW }, null, { name: 'Kai', at: 'x' }, { name: 'Oto', at: NOW, runs: -3 }], NOW);
    return l.map(x => x.name).join() === 'Oto,Ana' && l[0].runs === 1 && W.remove(l, 'oto').map(x => x.name).join() === 'Ana' && W.clean('nope', NOW).length === 0;
  });
})(window.PantheonTest);
