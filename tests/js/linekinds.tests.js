// Update readiness 2 (2026-12-18): the kinds of EE.log line, made-up counts of two game builds.
'use strict';

(function (T) {
  const L = window.PantheonLineKinds;
  const doc = {
    build: '2026.12.20.00.00',
    builds: [{ build: '2026.12.08.00.00', firstAt: 1 }, { build: '2026.12.20.00.00', firstAt: 2 }],
    kinds: {
      'Sys [Info]: Logged in <name>': { count: 3, firstBuild: '2026.12.08.00.00', lastBuild: '2026.12.20.00.00', known: true, sample: 'Sys [Info]: Logged in <name>' },
      'Script [Info]: OldThing.lua: Did a': { count: 40, firstBuild: '2026.12.08.00.00', lastBuild: '2026.12.20.00.00', known: false, sample: 'x' },
      'Script [Info]: NewTau.lua: Rank up': { count: 5, firstBuild: '2026.12.20.00.00', lastBuild: '2026.12.20.00.00', known: false, sample: 'Script [Info]: NewTau.lua: Rank up voice' },
      'Script [Info]: NewTau.lua: Vendor': { count: 9, firstBuild: '2026.12.20.00.00', lastBuild: '2026.12.20.00.00', known: true, sample: 'y' },
      'Net [Info]: Strange new': { count: 1, firstBuild: '2026.12.20.00.00', lastBuild: '2026.12.20.00.00', known: false, sample: 'z' }
    }
  };
  T('line kinds: new on the newest build, the ones no reader knows first, then by count', () => {
    const s = L.summary(doc);
    return s.earlier && s.freshCount === 3 && s.fresh.map(k => k.key).join('|') === 'Script [Info]: NewTau.lua: Rank up|Net [Info]: Strange new|Script [Info]: NewTau.lua: Vendor' &&
      s.total === 5 && s.unknown === 3 && s.known === 2 && s.lines === 58 && s.unknownTop[0].key === 'Script [Info]: OldThing.lua: Did a' && s.fresh[0].channel === 'Script' &&
      /3 kinds of line are new on game version 2026\.12\.20\.00\.00 \(2 not read by Pantheon\); 3 of 5 kinds in all are not read\./.test(s.line);
  });
  T('line kinds: with one build counted nothing is new; an empty or broken document says nothing is counted', () => {
    const one = L.summary(Object.assign({}, doc, { builds: [{ build: '2026.12.20.00.00', firstAt: 2 }] }));
    const none = L.summary({}), junk = L.summary({ kinds: { a: null }, builds: 'x' });
    return !one.earlier && one.freshCount === 0 && /Kinds that first appear after the next game update will be marked new/.test(one.line) &&
      none.total === 0 && /No lines counted yet/.test(none.line) && junk.total === 1 && junk.unknown === 1 && L.summary(doc, { limit: 1 }).fresh.length === 1;
  });
})(window.PantheonTest);
