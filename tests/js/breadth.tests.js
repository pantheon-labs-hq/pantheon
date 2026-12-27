// Tests for Lugh's breadth view (app/js/engine/breadth.js and app/js/lugh-breadth.js, roadmap item 65, idea E4):
// made-up accounts at three stages (a new player, one part way in, one far on), an older account copy without the
// arsenal, no account at all, and the join with the Guided path's real unlock table. No real account is used.
'use strict';

(function (T) {
  const B = window.PantheonBreadth, U = window.PantheonUnlocks;
  const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : null; };

  // Made-up gear: names like "Frame 3"; only the fields the engine reads.
  const frame = (i, more) => Object.assign({ group: 'Warframes', name: 'Frame ' + i, features: [], shards: [], polarity: [], builds: [], helminth: null, lens: null }, more || {});
  const gun = (g, i, more) => Object.assign({ group: g, name: g + ' ' + i, features: [], polarity: [], builds: [], valence: null, incarnonRank: null, lens: null }, more || {});
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
  const acc = o => Object.assign({ summary: { mr: 0, standing: [], intrinsics: [], helminth: { subsumed: [] }, focus: { ways: [] } },
    arsenal: [], mods: [], rivens: [], veiledRivens: [], kairos: { known: true, helminth: false }, progress: { quests: [], nodes: [] } }, o);
  const byId = (v, id) => v.systems.find(s => s.id === id);

  const NEW = acc({ summary: { mr: 1, standing: [], intrinsics: [{ name: 'Railjack Tactical', rank: 0 }], helminth: { subsumed: [] }, focus: { ways: [] } },
    arsenal: [frame(1)].concat(gun('Primary', 1), gun('Secondary', 1), gun('Melee', 1)) });
  const MID = acc({ summary: { mr: 9, standing: [], intrinsics: [{ name: 'Railjack Tactical', rank: 3 }], helminth: { subsumed: [] }, focus: { ways: [{ id: '/F/a', level: 0 }, { id: '/F/b', level: 1 }] } },
    arsenal: many(8, i => frame(i, i <= 2 ? { features: ['Exilus'] } : {})).concat(many(6, i => gun('Primary', i, i <= 4 ? { features: ['Catalyst/Reactor'] } : {})),
      many(3, i => gun('Melee', i)), [gun('Amp', 1)], [{ group: 'Companion', name: 'Pet 1' }]),
    mods: [{ kind: 'Mod' }, { kind: 'Arcane' }], rivens: [], veiledRivens: [{ count: 2 }] });
  const FAR = acc({ summary: { mr: 24, standing: [], helminth: { subsumed: ['Frame 9', 'Frame 10'] },
      intrinsics: ['Tactical', 'Piloting', 'Gunnery', 'Engineering', 'Command'].map(n => ({ name: 'Railjack ' + n, rank: 10 })).concat([{ name: 'Drifter Combat', rank: 4 }]),
      focus: { ways: [{ id: '/F/a', level: 4, universal: true }] } },
    kairos: { known: true, helminth: true },
    arsenal: many(4, i => frame(i, { helminth: { ability: 'Roar', slot: 2 }, shards: [{}, {}, {}], features: ['Exilus', 'Catalyst/Reactor'], builds: [{ arcanes: [{}] }], polarity: [{ Slot: 1, Value: 'AP_UMBRA' }] }))
      .concat(many(4, i => gun('Primary', i, { features: ['Catalyst/Reactor', 'Incarnon'] })), many(3, i => gun('Secondary', i, { valence: { element: 'Heat', percent: 50 }, features: ['Catalyst/Reactor'] })),
        many(2, i => gun('Melee', i, { incarnonRank: 5, features: ['Catalyst/Reactor'], lens: { name: 'A Lens' } })),
        many(2, i => gun('Amp', i)), many(3, i => ({ group: 'Companion', name: 'Pet ' + i })), [{ group: 'Archwing', name: 'Wing' }, { group: 'Necramech', name: 'Mech' }]),
    rivens: [{}, {}, {}], veiledRivens: [] });

  T('breadth: every system is read from a wiki page, with the line quoted, the read date and the tag, and each has its measure', () => {
    const v = B.view(NEW, null);
    return B.SYSTEMS.length >= 15 && B.SYSTEMS.every(s => s.src && /^https:\/\/wiki\.warframe\.com\/w\/[A-Z]/.test(s.src.url) && s.src.quote.length > 20 && s.src.read === '2026-12-18' && s.src.tag === 'V')
      && v.systems.length === B.SYSTEMS.length && new Set(B.SYSTEMS.map(s => s.id)).size === B.SYSTEMS.length && v.systems.every(s => s.state !== 'unknown');
  });

  T('breadth: no account: nothing is judged, every system is not known and none is put first', () => {
    const v = B.view(null, null);
    return v.known === false && v.counts.unknown === B.SYSTEMS.length && v.firsts.length === 0;
  });

  T('breadth: an older account copy without the arsenal: the gear systems are not known, the ones read elsewhere still are', () => {
    const old = acc({ arsenal: undefined, rivens: undefined, summary: { mr: 5, intrinsics: [], helminth: { subsumed: [] }, focus: { ways: null } } });
    const v = B.view(old, null);
    return byId(v, 'helminth').state === 'unknown' && byId(v, 'shards').state === 'unknown' && byId(v, 'rivens').state === 'unknown' && byId(v, 'focus').state === 'unknown'
      && byId(v, 'railjack').state === 'unused' && v.systems[v.systems.length - 1].state === 'unknown';
  });

  T('breadth: a new player: nearly all unused; the build systems come before the ones that change no build, and the words count the player\'s gear', () => {
    const v = B.view(NEW, null), ids = v.systems.map(s => s.id);
    const h = byId(v, 'helminth'), sh = byId(v, 'shards'), rj = byId(v, 'railjack');
    return h.state === 'unused' && /any of your 1 Warframe:/.test(h.builds) && sh.state === 'unused' && /5 of the 5 slots/.test(sh.builds)
      && rj.state === 'unused' && rj.noBuilds && /Nothing for Warframe or weapon builds/.test(rj.builds)
      && ids.indexOf('helminth') < ids.indexOf('railjack') && ids.indexOf('companions') < ids.indexOf('lenses')
      && v.counts.used === 0 && v.firsts.every(s => !s.noBuilds) && v.firsts.length >= 10;
  });

  T('breadth: part way in: shares decide started and in use; veiled Rivens only start them; gear counts sort the list', () => {
    const v = B.view(MID, null);
    const ex = byId(v, 'exilus'), cat = byId(v, 'catalysts'), rv = byId(v, 'rivens'), fo = byId(v, 'focus'), rj = byId(v, 'railjack'), ar = byId(v, 'arcanes');
    const unused = v.systems.filter(s => s.state === 'unused' && !s.noBuilds).map(s => s.id);
    return ex.state === 'started' && /6 of your 8 Warframes have none/.test(ex.builds) && cat.state === 'started' && /4 of your 9 weapons have a Catalyst/.test(cat.have)
      && rv.state === 'started' && /2 still veiled/.test(rv.have) && fo.state === 'started' && rj.state === 'started' && /Tactical 3/.test(rj.have)
      && /1 kind of arcane owned/.test(ar.have) && ar.state === 'unused'
      // the unused build systems touching all 8 Warframes (Helminth, shards, arcanes) before the one-off kinds of gear
      && unused.indexOf('helminth') < unused.indexOf('archwing') && unused.indexOf('shards') < unused.indexOf('necramech');
  });

  T('breadth: far on: most systems in use; the Railjack at rank 10 everywhere is in use, the Drifter only started', () => {
    const v = B.view(FAR, null);
    const st = id => byId(v, id).state;
    return ['helminth', 'shards', 'arcanes', 'exilus', 'catalysts', 'rivens', 'valence', 'focus', 'amps', 'companions', 'archwing', 'necramech', 'incarnon', 'railjack'].every(id => st(id) === 'used')
      && st('umbra') === 'started' && st('drifter') === 'started' && st('lenses') === 'started' && /2 Warframes subsumed/.test(byId(v, 'helminth').have)
      && v.firsts.map(s => s.id).join() === 'umbra' && v.systems[0].state === 'started';
  });

  // The join with the Guided path's unlock table (the real one), with made-up accounts.
  let real = null;
  try { real = U.table(JSON.parse(read('/data/wiki/unlocks.json')), JSON.parse(read('/data/wiki/unlock-gates.json'))); } catch (e) { real = null; }

  T('breadth with the real unlock table: every gate a system names is in the table; for a new player the Helminth waits on Mastery Rank 8 and is not put first', () => {
    if (!real) return false;
    const names = new Set(U.evaluate(real, U.facts(NEW), {}).items.map(i => i.id));
    const gates = B.SYSTEMS.filter(s => s.gate).map(s => s.gate);
    const v = B.view(NEW, U.evaluate(real, U.facts(NEW), {}));
    const h = byId(v, 'helminth');
    return gates.length >= 9 && gates.every(g => names.has(g)) && h.gate && h.gate.state === 'blocked' && /Mastery Rank 8/.test(h.gate.missing)
      && !v.firsts.some(s => s.id === 'helminth') && v.firsts.some(s => s.id === 'arcanes' && !s.gate) && v.systems.every(s => !s.gate || s.gate.name);
  });

  T('breadth with the real unlock table: a system the account already uses is not judged blocked out of the list, and an open gate shows no missing words', () => {
    if (!real) return false;
    const F = U.facts(FAR);
    const v = B.view(FAR, U.evaluate(real, F, {}));
    return v.systems.every(s => !s.gate || s.gate.state !== 'open' || s.gate.missing === '') && byId(v, 'helminth').state === 'used';
  });

  T('Lugh > Breadth: the section shows the counts, what is worth a look first and every system with its wiki line; without an account it asks for one', () => {
    const had = { account: window.account, pd: window.plainDetails, line: window.noAccountLine };
    try {
      if (typeof window.plainDetails !== 'function') window.plainDetails = (k, s, ...kids) => el('details', {}, el('summary', {}, s), ...kids);
      window.noAccountLine = words => el('p', { role: 'status' }, words);   // (the page's own: first-start.tests.js)
      window.account = MID;
      const box = el('div', {}, ...lughBreadthSection());
      const rows = box.querySelectorAll('table.data tr').length - 1;
      window.account = undefined;
      const none = el('div', {}, ...lughBreadthSection());
      return rows === B.SYSTEMS.length && /Worth a look first/.test(box.textContent) && /Helminth/.test(box.textContent) && box.querySelectorAll('a[href^="https://wiki.warframe.com/w/"]').length === B.SYSTEMS.length
        && /Not used yet/.test(box.textContent) && /needs your account/.test(none.textContent) && !none.querySelector('table');
    } finally {
      window.account = had.account; if (had.pd === undefined) delete window.plainDetails;
      if (had.line === undefined) delete window.noAccountLine; else window.noAccountLine = had.line;
    }
  });
})(window.PantheonTest);
