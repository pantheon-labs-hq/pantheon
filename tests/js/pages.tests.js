// Tests for the list of pages and the "Go to" search (app/js/engine/pages.js).
'use strict';

(function (T) {
  const P = window.PantheonPages;

  T('pages: every page is in exactly one group, has a name and a plain line for what it does, and the twenty-one pages are all there (Heimdall, the live companion, added s59; Mitra, the Friends page, plan 50; Bragi, the Videos app, plan 58; Iris, the site browser, 2026-12-19; Daedalus, the level tiles, plan 56b)', () => {
    const all = P.all(), ids = all.map(p => p.id);
    const want = ['home', 'hephaestus', 'athena', 'thoth', 'ganesha', 'omoikane', 'seshat', 'kairos', 'ebisu', 'heimdall', 'huginn', 'videos', 'muninn', 'lugh', 'lachesis', 'janus', 'friends', 'mimir', 'hermes', 'sites', 'tiles', 'settings'];
    return all.length === 22 && new Set(ids).size === 22 && want.every(id => ids.includes(id))
      && all.every(p => p.name && p.does) && all.filter(p => p.id !== 'home').every(p => p.group)
      && P.GROUPS.map(g => g.name).join(',') === 'Play,Build,Collect,Community,Reference' && P.GROUPS.every(g => g.pages.length >= 3 && g.pages.length <= 6);
  });

  T('pages: the top row holds the six pages used most, in their order, and each has a few plain words under its name', () => {
    const row = P.row();
    return row.map(p => p.id).join(',') === 'hephaestus,athena,ganesha,kairos,lachesis,ebisu' && row.every(p => p.row && p.job && p.job.length <= 16);
  });

  T('pages: every page has a menu label saying what it is for, all different, and Build and World are the two named by the owner', () => {
    const pages = P.all().filter(p => p.id !== 'home'), labels = pages.map(p => p.menu);
    return pages.every(p => p.menu && p.menu.length <= 12 && p.menu !== p.name || p.id === 'settings') && new Set(labels).size === labels.length
      && P.all().find(p => p.id === 'hephaestus').menu === 'Build' && P.all().find(p => p.id === 'kairos').menu === 'World';
  });

  T('pages: Go to finds a page by its name, by what it does, by its old title and without accents; a name that starts with the text comes first; every word typed must be found; nothing typed lists every page but home', () => {
    return P.find('').length === 21 && !P.find('').includes('home')
      && P.find('mimir')[0] === 'mimir' && P.find('Mím')[0] === 'mimir'
      && P.find('shops')[0] === 'ebisu' && P.find('forge')[0] === 'hephaestus' && P.find('mastery')[0] === 'lugh'
      && P.find('news')[0] === 'huginn' && P.find('what you own')[0] === 'muninn' && P.find('theme')[0] === 'settings'
      && P.find('h').slice(0, 4).join(',') === 'heimdall,hephaestus,huginn,hermes' && P.find('live')[0] === 'heimdall'
      && P.find('build')[0] === 'hephaestus' && P.find('build').includes('athena') && P.find('build').includes('thoth')
      && P.find('goals costs')[0] === 'ganesha' && P.find('zzz').length === 0 && P.find('build zzz').length === 0;
  });

  T('Norns: the lines of a read a player asked to see: everything, only what came in, only what went out or only what ranked up; an item is found by every word typed; XP lines stay apart; a read with nothing to show says so', () => {
    const A = window.PantheonAccount;
    const lines = [
      { kind: 'item', label: 'Braton Prime Barrel', change: 1 }, { kind: 'resource', label: 'Kuva', change: 300 }, { kind: 'resource', label: 'Kuva Lich token', change: -2 },
      { kind: 'resource', label: 'Orokin Cell', change: -5 }, { kind: 'xp', label: 'Braton Prime', change: 4000 }, { kind: 'item', label: 'Unchanged', change: 0 }
    ];
    const all = A.pickChanges(lines, 'all', ''), came = A.pickChanges(lines, 'in', ''), went = A.pickChanges(lines, 'out', ''), xp = A.pickChanges(lines, 'xp', '');
    const kuva = A.pickChanges(lines, 'all', 'kuva'), two = A.pickChanges(lines, 'all', 'PRIME braton'), none = A.pickChanges(lines, 'in', 'orokin'), empty = A.pickChanges(null, 'all', '');
    return all.gained.length === 2 && all.lost.length === 2 && all.xp.length === 1 && all.any
      && came.gained.length === 2 && came.lost.length === 0 && came.xp.length === 0
      && went.gained.length === 0 && went.lost.length === 2 && xp.xp.length === 1 && xp.gained.length === 0 && xp.any
      && kuva.gained.length === 1 && kuva.lost.length === 1 && kuva.xp.length === 0
      && two.gained.length === 1 && two.xp.length === 1 && two.lost.length === 0
      && !none.any && !empty.any && A.pickChanges(lines, undefined, '').gained.length === 2;
  });
})(window.PantheonTest);
