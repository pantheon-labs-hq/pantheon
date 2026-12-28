// Tests for the guard (app/js/engine/guard.js): the steps the game cannot undo.
'use strict';

(function (T) {
  const G = window.PantheonGuard;
  T('guard: every step the game cannot undo says what is lost, in a full sentence', () =>
    ['subsume', 'valenceFusion', 'shardFusion', 'shardRemove', 'focus', 'helminthFeed', 'intrinsics'].every(id => { const s = G.step(id); return s && s.name && /\.$/.test(s.loses) && s.loses.length > 30; }) && G.step('nothing') === null);
  T('guard: a Helminth ability from another Warframe: already subsumed needs nothing; the only copy with a build on it is warned about first; a spare or a Prime beside it is plain information; one you do not have must be built; the Helminth\'s own abilities need nothing', () => {
    const roar = { ability: 'Roar', frame: 'Rhino' };
    const done = G.subsumeCheck(Object.assign({ subsumed: ['Rhino'], owned: [] }, roar));
    const only = G.subsumeCheck(Object.assign({ subsumed: [], owned: [{ name: 'Rhino', builds: 2 }] }, roar));
    const bare = G.subsumeCheck(Object.assign({ subsumed: [], owned: [{ name: 'Rhino', builds: 0 }] }, roar));
    const prime = G.subsumeCheck(Object.assign({ subsumed: [], owned: [{ name: 'Rhino', builds: 1 }, { name: 'Rhino Prime', builds: 3 }] }, roar));
    const two = G.subsumeCheck(Object.assign({ subsumed: [], owned: [{ name: 'Rhino', builds: 1 }, { name: 'Rhino', builds: 0 }] }, roar));
    const none = G.subsumeCheck(Object.assign({ subsumed: [], owned: [{ name: 'Rhino Prime', builds: 3 }] }, roar));
    const noAccount = G.subsumeCheck(roar), own = G.subsumeCheck({ ability: 'Empower', frame: 'Helminth', owned: [] });
    return !done.needed && /already subsumed/.test(done.text)
      && only.needed && only.level === 'warn' && /^Keep in mind: Rhino is the only one you have and it carries a build/.test(only.text) && /uses up the Warframe/.test(only.text)
      && bare.level === 'warn' && /the only one you have/.test(bare.text) && !/carries a build/.test(bare.text)
      && prime.level === 'info' && /Prime or Umbra, which stays/.test(prime.text) && two.level === 'info' && /you have 2/.test(two.text)
      && none.needed && none.level === 'info' && /build first/.test(none.text) && noAccount.needed && noAccount.level === 'info'
      && !own.needed && own.text === '';
  });
  T('guard: a mod a saved build uses is named before it is sold: one build by name, several by count; a mod no build uses gives nothing; polarities are not mistaken for mods', () => {
    const builds = [{ name: 'A', mods: [{ id: '/m/serration', rank: 10 }, null], exilus: { id: '/m/exi' }, polarities: { id: '/m/never' } }, { name: 'B', mods: [{ id: '/m/serration' }], arcanes: [{ id: '/a/one' }] }];
    const used = G.modsInUse(builds);
    return used['/m/serration'].join() === 'A,B' && used['/m/exi'].join() === 'A' && used['/a/one'].join() === 'B' && !used['/m/never']
      && G.sellCheck('/m/exi', 'Vigilante Supplies', builds) === 'Vigilante Supplies is used by your build "A". Keep at least one.'
      && /is used by 2 of your builds \("A", "B"\)/.test(G.sellCheck('/m/serration', 'Serration', builds)) && G.sellCheck('/m/other', 'X', builds) === '' && G.sellCheck('/m/exi', 'X', null) === '';
  });

  window.PantheonTest('guard: a keep-rule the player set warns whatever else holds; the list is tidied to plain names with no doubles', () => {
    const owned = [{ name: 'Rhino', builds: 0 }, { name: 'Rhino', builds: 0 }, { name: 'Rhino Prime', builds: 2 }];
    const free = G.subsumeCheck({ ability: 'Roar', frame: 'Rhino', subsumed: [], owned }), kept = G.subsumeCheck({ ability: 'Roar', frame: 'Rhino', subsumed: [], owned, keep: [' rhino '] });
    const done = G.subsumeCheck({ ability: 'Roar', frame: 'Rhino', subsumed: ['Rhino'], owned, keep: ['Rhino'] });
    return free.level === 'info' && kept.level === 'warn' && /^You marked Rhino as one to keep\./.test(kept.text) && done.needed === false &&
      G.keepHit('Rhino', ['RHINO']) && !G.keepHit('Rhino', ['Rhino Prime']) && !G.keepHit('', ['']) && !G.keepHit('Rhino', null) &&
      G.keepList([' Rhino ', 'rhino', '<b>Volt</b>', '', null, 5]).join('|') === 'Rhino|bVolt/b|5' && G.keepList(null).length === 0;
  });
  // (wave G [58]) Using a thing up on other pages: selling, feeding, dissolving.
  T('guard: feeding what a goal set aside warns with how many you would have to get again; feeding only the spare is information; a keep-rule always warns', () => {
    const eat = G.useUpCheck({ what: 'feed', name: 'Test Ore', use: 1000, held: 1500, reserved: 800, goals: ['Made Up Prime'] });
    const spare = G.useUpCheck({ what: 'feed', name: 'Test Ore', use: 500, held: 1500, reserved: 800, goals: ['Made Up Prime'] });
    const kept = G.useUpCheck({ what: 'sell', name: 'Test Prime Systems', held: 3, keep: ['test prime'], keepAlso: ['Test Prime'] });
    const free = G.useUpCheck({ what: 'feed', name: 'Test Ore', use: 10, held: 100 });
    return eat.level === 'warn' && /leaves 500 of the 800 your goals \(Made Up Prime\) set aside: you would have to get 300 again/.test(eat.text) && /not given back/.test(eat.text) &&
      spare.level === 'info' && /800 of your 1500; 700 are spare/.test(spare.text) && kept.level === 'warn' && /keep list names Test Prime, which covers Test Prime Systems/.test(kept.text) &&
      free.level === 'none' && free.text === '';
  });
  T('guard: dissolving the last copy of a mod a saved build uses warns; a spare copy is information', () => {
    const last = G.useUpCheck({ what: 'dissolve', name: 'Test Serration', held: 1, builds: ['Build A'] });
    const two = G.useUpCheck({ what: 'dissolve', name: 'Test Serration', held: 2, builds: ['Build A', 'Build B'] });
    return last.level === 'warn' && /your build "Build A", and this is your last copy/.test(last.text) && /Endo/.test(last.text) && two.level === 'info' && /2 of your builds; you keep 1/.test(two.text);
  });
  T('guard: the selling check: keep when a goal needs it; careful when only mastery speaks against it; fine otherwise, said in words', () => {
    const goal = G.sellAdvice({ name: 'Test Prime Chassis', held: 1, reserved: 1, goals: ['Test Prime'] });
    const mastery = G.sellAdvice({ name: 'Test Prime Chassis', held: 1, partOf: { name: 'Test Prime', owned: false, mastered: false } });
    const levelling = G.sellAdvice({ name: 'Test Prime Chassis', held: 1, partOf: { name: 'Test Prime', owned: true, mastered: false } });
    const done = G.sellAdvice({ name: 'Test Prime Chassis', held: 2, partOf: { name: 'Test Prime', owned: true, mastered: true } });
    return goal.verdict === 'keep' && /would have to get 1 again/.test(goal.text) && mastery.verdict === 'careful' && /does not show/.test(mastery.text) &&
      levelling.verdict === 'fine' && /not mastered it yet/.test(levelling.text) && done.verdict === 'fine' && /No goal, saved build or keep-rule/.test(done.text);
  });
  T('guard: the selling check never says fine while the goals or saved builds are unread; a known reason to keep stays', () => {
    const none = G.sellAdvice({ name: 'Test Prime Chassis', held: 2, unread: true }), keep = G.sellAdvice({ name: 'Test Prime Chassis', held: 1, reserved: 1, goals: ['Test Prime'], unread: true });
    return none.verdict === 'careful' && /can't tell/.test(none.text) && !/No goal/.test(none.text) && keep.verdict === 'keep';
  });
  T('guard: Forma on an item a goal uses up, or a build would subsume, is warned about; otherwise nothing', () => {
    const used = G.formaCheck({ name: 'Test Kama', usedBy: ['Test Dual Kamas'] });
    const sub = G.formaCheck({ name: 'Test Rhino', subsumeFor: ['Roar build'] });
    return /^Before you add a Forma to Test Kama: your goal Test Dual Kamas uses it up as a part\. A Forma on it is lost with it\.$/.test(used) &&
      /build "Roar build" needs it subsumed/.test(sub) && G.formaCheck({ name: 'X' }) === '' && G.formaCheck(null) === '';
  });
  // (wave G follow-up) Which Warframes the saved builds would subsume, and Forma on the one that would go.
  T('guard: saved builds name the Warframes their Helminth abilities would subsume: not the Helminth\'s own, not one already subsumed, a brother\'s own ability too; Prime and Umbra names never match', () => {
    const table = [{ name: 'Test Roar', frame: 'Test Rhino' }, { name: 'Test Empower', frame: 'Helminth' }, { name: 'Test Eclipse', frame: 'Test Mirage' }, { name: 'Test Pull', frame: 'Test Mag' }];
    const builds = [{ name: 'Tank', helminth: { ability: 'Test Roar', slot: 2 } }, { name: 'Own', helminth: { ability: 'Test Empower' } }, { name: 'Two', helminth: { ability: 'test roar' } },
      { name: 'Done', helminth: { ability: 'Test Eclipse' } }, { name: 'Pair', extras: { '/b': { helminth: { ability: 'Test Pull' } } } }, { name: 'Bare', mods: [] }, null];
    const w = G.subsumeWanted(builds, table, ['Test Mirage Prime']);
    return w['Test Rhino'].join() === 'Tank,Two' && w['Test Mag'].join() === 'Pair' && !w['Helminth'] && !w['Test Mirage'] && Object.keys(w).length === 2 &&
      G.subsumeFor(w, 'Test Rhino').join() === 'Tank,Two' && G.subsumeFor(w, 'Test Rhino Prime').length === 0 && G.subsumeFor(w, 'Nobody').length === 0 && G.subsumeFor(null, 'Test Rhino').length === 0 &&
      Object.keys(G.subsumeWanted(null, null, null)).length === 0;
  });
  T('guard: choosing a Helminth ability says when the Warframe it uses up carries Forma: the only copy warns; with a bare spare, subsume that one', () => {
    const roar = { ability: 'Test Roar', frame: 'Test Rhino', subsumed: [] };
    const only = G.subsumeCheck(Object.assign({ owned: [{ name: 'Test Rhino', builds: 0, forma: 3 }] }, roar));
    const spare = G.subsumeCheck(Object.assign({ owned: [{ name: 'Test Rhino', builds: 1, forma: 2 }, { name: 'Test Rhino', builds: 0, forma: 0 }] }, roar));
    const both = G.subsumeCheck(Object.assign({ owned: [{ name: 'Test Rhino', builds: 0, forma: 1 }, { name: 'Test Rhino', builds: 0, forma: 4 }] }, roar));
    const bare = G.subsumeCheck(Object.assign({ owned: [{ name: 'Test Rhino', builds: 0 }, { name: 'Test Rhino', builds: 0 }] }, roar));
    return only.level === 'warn' && /It carries 3 Forma, lost with it\./.test(only.text) && spare.level === 'info' && /subsume the one with no Forma/.test(spare.text) &&
      both.level === 'warn' && /each of yours carries Forma \(the fewest: 1\)/.test(both.text) && !/Forma/.test(bare.text.replace(G.STEPS.subsume.loses, ''));
  });
  T('guard: the keep list covers a thing by its name, and the parts of a Prime by the name they begin with (2026-12-25)', () => {
    const keep = ['Test Nikana Prime', ' made mod '];
    return G.keepCovers('Test Nikana Prime Hilt', keep) && G.keepCovers('Test Nikana Prime', keep) && G.keepCovers('Made Mod', keep) && !G.keepCovers('Made Mod Two', keep) && !G.keepCovers('Test Nikana Primed', keep) &&
      !G.keepCovers('', keep) && !G.keepCovers('Made Mod', null);
  });
})(window.PantheonTest);
