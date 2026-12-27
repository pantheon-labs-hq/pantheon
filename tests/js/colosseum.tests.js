// Tests for the Colosseum's and the Simulacrum live mode's cores (app/js/engine/colosseum.js, simulacrum.js), wave G [65],
// on a made-up curriculum, made-up session summaries and made-up log lines.
'use strict';

(function (T) {
  const C = window.PantheonColosseum;
  const curriculum = { version: 1, tasks: [
    { id: 'see-bar', title: 'Show a bar', metric: 'barFrames', target: 40, how: 'Aim.' },
    { id: 'kill', title: 'Finish enemies', metric: 'kills', target: 5 },
    { id: 'armour', title: 'Armoured enemies', metric: 'colour.armour', target: 10 },
    { id: 'toxin', title: 'Toxin', metric: 'dots.Toxin', target: 3 },
    { id: 'fills', title: 'Every fill', metric: 'bucketsCovered', target: 3, perBucket: 2 },
    { title: 'no id', metric: 'kills', target: 1 }] };
  const summary = { barFrames: 55, kills: 3, colours: { armour: 12 }, dots: { Toxin: 1 }, buckets: [2, 0, 5, 1, 3] };
  const zero = { barFrames: 20, kills: 1, colours: { armour: 4 }, dots: { Toxin: 0 }, buckets: [1, 0, 1, 0, 0] };

  T('colosseum: lessons count as the trainer does: dotted metrics ("colour." read as "colours."), fill tenths, first not done is current', () => {
    const l = C.lessons(curriculum, summary, null), by = id => l.tasks.find(t => t.id === id);
    return l.of === 5 && by('see-bar').have === 55 && by('see-bar').done && by('kill').have === 3 && !by('kill').done && by('kill').current
      && by('armour').have === 12 && by('armour').done && by('toxin').have === 1 && by('fills').have === 3 && by('fills').done
      && l.done === 3 && l.current === 'kill' && by('kill').share === 0.6 && !by('toxin').current;
  });
  T('colosseum: since Reset counts only what came after (never below zero; a tenth counts when it gained enough); nothing given counts nothing', () => {
    const l = C.lessons(curriculum, summary, zero), by = id => l.tasks.find(t => t.id === id);
    const back = C.taskCount({ kills: 1 }, { kills: 4 }, 'kills', 0);
    return by('see-bar').have === 35 && !by('see-bar').done && l.current === 'see-bar' && by('kill').have === 2 && by('armour').have === 8
      && by('fills').have === 2 && back === 0 && C.lessons(curriculum, null, null).tasks.every(t => t.have === 0)
      && C.lessons(null, summary).of === 0 && C.metric(summary, 'nothing.here', 0) === 0 && C.valueAt({ a: { b: '7' } }, 'a.b') === 7;
  });
  T('colosseum: every task of the shipped trainer curriculum has an id, a metric and a target the counting understands', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../trainer/curriculum.json', false); x.send();
    const cur = JSON.parse(x.responseText), l = C.lessons(cur, {}, null);
    return l.of === cur.tasks.length && l.of > 5 && cur.tasks.every(t => typeof t.metric === 'string' && Number(t.target) >= 0);
  });
  T('colosseum (plan 62): the Thoth tab adds the recordings up field by field and counts the lessons over all of them and over the newest alone', () => {
    const data = { installed: true, noTally: 2, lessons: curriculum.tasks, recordings: [
      { session: 'b', startedAt: 2000, stoppedAt: 2500, counts: { barFrames: 30, kills: 4, colours: { armour: 6 }, dots: { Toxin: 3 }, buckets: [2, 0, 1] } },
      { session: 'a', startedAt: 1000, stoppedAt: 1500, counts: { barFrames: 20, kills: 2, colours: { armour: 6, health: 1 }, buckets: [0, 2, 1, 2] } },
      { session: 'bad' }] };
    const v = C.view(data), all = id => v.all.tasks.find(t => t.id === id), last = id => v.last.tasks.find(t => t.id === id);
    const s = C.sum([{ kills: 1, buckets: [1] }, { kills: '2', buckets: [0, 3], dots: { Heat: 2 } }, null, { kills: -5 }]);
    return v.installed && v.recordings === 2 && v.noTally === 2 && v.lastAt === 2500 && all('see-bar').have === 50 && all('see-bar').done && !last('see-bar').done
      && all('kill').have === 6 && all('kill').done && last('kill').have === 4 && !last('kill').done && all('armour').have === 12 && last('armour').have === 6
      && all('toxin').have === 3 && all('toxin').done && all('fills').have === 4 && last('fills').have === 1 && v.all.current === null && v.last.current === 'see-bar'
      && s.kills === 3 && s.buckets[0] === 1 && s.buckets[1] === 3 && s.dots.Heat === 2
      && C.view(null).installed === false && C.view({ installed: true, lessons: curriculum.tasks }).last === null && C.view({ installed: true }).all.of === 0;
  });
})(window.PantheonTest);

(function (T) {
  const S = window.PantheonSimulacrum;
  const lines = [
    '120.511 Sys [Info]: Queueing enemy resource load for: /Lotus/Types/Enemies/Grineer/Desert/Avatars/MadeUpHeavyGunnerAgent',
    '121.002 Sys [Info]: something else',
    '122.300 Sys [Info]: Queueing enemy resource load for: /Lotus/Types/Enemies/Corpus/MadeUp/CorpusEliteRiflemanAgent',
    '125.900 Sys [Info]: Queueing enemy resource load for: /Lotus/Types/Enemies/Grineer/Desert/Avatars/MadeUpHeavyGunnerAgent',
    'Queueing enemy resource load for: /Lotus/Types/NotAnEnemy/Thing'];
  const table = { data: {
    'Heavy Gunner': { General: { Name: 'Heavy Gunner', Faction: 'Grineer', InternalName: '/Lotus/Types/Enemies/Grineer/Desert/Avatars/MadeUpHeavyGunnerAgent' } },
    'Other Gunner': { General: { Name: 'Other Gunner', Faction: 'Grineer', InternalName: '/Lotus/Types/Enemies/Grineer/Desert/Avatars/MadeUpHeavyGunnerAgent' } },
    'No Path': { General: { Name: 'No Path' } } } };
  T('simulacrum: the enemies are found inside the helper\'s /api/live answer: in the Simulacrum now, or just before; none elsewhere or with the log off', () => {
    const sim = { kind: 'hub', name: 'Simulacrum', simEnemies: [{ path: '/Lotus/Types/Enemies/Made/Up', at: 5 }] }, other = { kind: 'mission', name: 'Made up' };
    return S.loadsOf({ setting: 'on', live: { activity: sim, previous: other } })[0].at === 5 && S.loadsOf({ setting: 'on', live: { activity: other, previous: sim } }).length === 1
      && S.loadsOf({ setting: 'on', live: { activity: other, previous: null } }).length === 0 && S.loadsOf({ setting: 'off', live: null }).length === 0 && S.loadsOf(null).length === 0;
  });
  T('simulacrum: the enemies loaded, each once in first order with its time, named from the wiki table; an unknown one in words, marked unknown', () => {
    const got = S.spawned(lines, S.enemyIndex(table));
    return got.length === 2 && got[0].name === 'Heavy Gunner' && got[0].faction === 'Grineer' && got[0].known && got[0].at === 120.511
      && got[1].name === 'Corpus Elite Rifleman' && !got[1].known && got[1].faction === '' && S.enemyIndex(table).size === 1
      && S.spawned(null, null).length === 0 && S.enemyLoads(['Queueing enemy resource load for: /Lotus/Types/Enemies/X/YAgent'])[0].at === null;
  });
  T('simulacrum (plan 62): the live reader\'s paths named for the hit check with the table\'s own key; each once; not an enemy path left out', () => {
    const idx = S.enemyIndex({ 'Heavy Gunner (Grineer)': { General: { Name: 'Heavy Gunner', Faction: 'Grineer', InternalName: '/Lotus/Types/Enemies/Grineer/Desert/Avatars/MadeUpHeavyGunnerAgent' } } });
    const got = S.named([{ path: '/Lotus/Types/Enemies/Grineer/Desert/Avatars/MadeUpHeavyGunnerAgent', at: 5 }, '/Lotus/Types/Enemies/Corpus/MadeUp/MadeUpCrewmanAgent',
      { path: '/Lotus/Types/Enemies/Grineer/Desert/Avatars/MadeUpHeavyGunnerAgent', at: 9 }, { path: '/Lotus/Types/Props/Barrel' }, null, 7], idx);
    return got.length === 2 && got[0].key === 'Heavy Gunner (Grineer)' && got[0].name === 'Heavy Gunner' && got[0].known && got[0].at === 5
      && got[1].key === '' && got[1].name === 'Made Up Crewman' && !got[1].known && got[1].at === null && S.named(null, idx).length === 0;
  });
})(window.PantheonTest);
