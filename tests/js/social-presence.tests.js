// Tests for presence (app/js/engine/social-presence.js, social step 2, piece 7): the presence worked out from made-up
// live views, when it is published (on change, at most every 2 minutes, again every 10, at most 400 a day), how long a
// friend's lasts, the groups and the lines to copy. The flow between two made-up players is in requests-flow.node.js.
'use strict';

(function (T) {
  const P = window.PantheonPresence, E = window.PantheonEnvelope;
  const NOW = Date.UTC(2026, 11, 20, 12, 0, 0), MIN = 60000;
  const live = activity => ({ found: true, writing: true, activity });

  T('presence: from the live view: game not running, a hub, a mission (with Steel Path), a mission ended, no activity', () => {
    const hub = P.fromLive(live({ kind: 'hub', name: 'Fortuna', node: 'x' }));
    const m = P.fromLive(live({ kind: 'mission', name: 'Mot', missionType: 'Survival', steelPath: true, squad: 'Ana, Kai', players: ['Ana'] }));
    return P.fromLive(null).state === 'pantheon' && P.fromLive({ found: true, writing: false, activity: { kind: 'hub' } }).state === 'pantheon'
      && hub.state === 'hub' && hub.where === 'Fortuna' && m.state === 'mission' && m.where === 'Mot' && m.type === 'Survival' && m.sp === true
      && !('squad' in m) && !('players' in m) && P.fromLive(live({ kind: 'mission', name: 'Mot', endedAt: 5 })).state === 'playing' && P.fromLive(live(null)).state === 'playing'
      && P.fromLive(live({ kind: 'duviri', name: 'Duviri' })).state === 'mission';
  });

  T('presence: published on change at most every 2 minutes, again after 10 unchanged, and at most 400 a day', () => {
    const hub = { state: 'hub', where: 'Fortuna' }, mis = { state: 'mission', where: 'Mot' };
    const a = P.decide(null, hub, NOW), b = P.decide(a.last, mis, NOW + MIN), c = P.decide(a.last, mis, NOW + 2 * MIN);
    const d = P.decide(c.last, mis, NOW + 11 * MIN), e = P.decide(c.last, mis, NOW + 13 * MIN);
    const full = P.decide({ key: 'x', at: NOW - 3 * MIN, day: '2026-12-20', n: 400 }, hub, NOW), nextDay = P.decide({ key: 'x', at: NOW - 3 * MIN, day: '2026-12-19', n: 400 }, hub, NOW);
    return a.publish && a.last.since === NOW && !b.publish && b.last === a.last && c.publish && c.last.since === NOW + 2 * MIN
      && !d.publish && e.publish && e.last.since === NOW + 2 * MIN && e.last.n === 3 && !full.publish && nextDay.publish && nextDay.last.n === 1;
  });

  T('presence: the day\'s most fits the relay\'s publish limit: 40% of it, a tenth of that for a new key, never over 400', () => {
    const hub = { state: 'hub', where: 'Fortuna' }, at20 = { key: 'x', at: NOW - 3 * MIN, day: '2026-12-20', n: 20 };
    return P.dayCap({}, false) === 200 && P.dayCap({}, true) === 20 && P.dayCap({ publish: 5000 }, false) === 400 && P.dayCap({ publish: 100, new_key_share: 0.5 }, true) === 20
      && P.dayCap({ publish: 0 }, false) === 0 && !P.decide(at20, hub, NOW, 20).publish && P.decide(at20, hub, NOW, 21).publish && P.decide(at20, hub, NOW).publish;
  });

  T('presence: a friend\'s lasts 15 minutes; offline, unknown and far-future ones show nothing; groups and lines', () => {
    const p = (t, data) => ({ t, data });
    const g = P.groups([{ id: 'a', p: p(NOW, { state: 'mission', where: 'Mot', type: 'Survival', sp: true }) }, { id: 'b', p: p(NOW - 16 * MIN, { state: 'hub' }) },
      { id: 'c', p: p(NOW, { state: 'offline' }) }, { id: 'd', p: p(NOW, { state: 'hub', where: 'Cetus' }) }, { id: 'e' }, { id: 'f', p: p(NOW + 20 * MIN, { state: 'hub' }) }], NOW);
    return g.length === 2 && g[0].state === 'mission' && g[0].list[0].id === 'a' && g[1].list.map(x => x.id).join() === 'd'
      && P.placeText(g[0].list[0].data) === 'Steel Path Survival · Mot' && P.placeText({ state: 'hub', where: 'Cetus' }) === 'Cetus'
      && P.inviteLine('Ana') === '/invite Ana' && P.whisperTo(' An a') === '/w Ana ' && P.inviteLine('') === null && P.current(p(NOW, { state: 'nope' }), NOW) === null;
  });

  T('presence: the envelope content checks its fields', () => {
    const ok = E.readContent(E.contentBytes('presence', P.content({ state: 'mission', where: 'Mot', type: 'Survival', sp: true }, NOW)));
    const bad = E.readContent(E.contentBytes('presence', { state: 'dancing', since: NOW }));
    const long = E.readContent(E.contentBytes('presence', { state: 'hub', since: NOW, where: 'x'.repeat(61) }));
    return ok.ok && ok.known && ok.data.sp === true && ok.data.since === NOW && !bad.ok && !long.ok
      && JSON.stringify(P.content({ state: 'hub' }, 1)) === '{"state":"hub","since":1}';
  });
})(window.PantheonTest);
