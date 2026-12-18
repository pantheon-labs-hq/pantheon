// Tests for the kinds the "Go to" box finds since plan 49's "left for later" was built (app/js/engine/finder.js):
// goals, quests, star chart nodes, Huginn's posts and actions typed as commands. Every name here is made up.
'use strict';

(function (T) {
  const F = window.PantheonFinder;
  const ids = list => list.map(x => x.id).join();

  T('search (plan 49, more kinds): goals by the thing\'s name, every word needed, the ones still to do before the finished', () => {
    const goals = [{ id: 'g1', name: 'Gizmo Prime', count: 1, done: true }, { id: 'g2', name: 'Gizmo', count: 2, done: false }, { id: 'g3', name: 'Widget Gizmo Rifle', count: 1, done: false }];
    return ids(F.goals('gizmo', goals)) === 'g2,g1,g3' && ids(F.goals('gizmo prime', goals)) === 'g1' && ids(F.goals('rifle', goals)) === 'g3'
      && ids(F.goals('gizmo zzqq', goals)) === '' && ids(F.goals('', goals)) === '' && F.goals('goal', goals).length === 3 && ids(F.goals('finished', goals)) === 'g1';
  });

  T('search (plan 49, more kinds): quests by name, the started ones first on a tie; nodes by name, then by planet', () => {
    const quests = [{ id: 'q1', name: 'The Made Up Key', state: 'done' }, { id: 'q2', name: 'Made Up Again', state: 'not started' }, { id: 'q3', name: 'Made Up Third', state: 'started' }];
    const nodes = [{ id: 'n1', name: 'Plainfield', planet: 'Testworld' }, { id: 'n2', name: 'Testworld Gate', planet: 'Otherworld' }, { id: 'n3', name: 'Alpha Rock', planet: 'Testworld' }];
    return ids(F.quests('made up', quests)) === 'q3,q2,q1' && ids(F.quests('key', quests)) === 'q1' && ids(F.quests('again', quests)) === 'q2'
      && ids(F.nodes('testworld', nodes)) === 'n2,n3,n1' && ids(F.nodes('plain', nodes)) === 'n1' && ids(F.nodes('rock testworld', nodes)) === 'n3' && F.nodes('zzqq', nodes).length === 0;
  });

  T('search (plan 49, more kinds): Huginn\'s posts by words of the title, the newest first on a tie, a hidden post last', () => {
    const posts = [{ id: 'p1', title: 'Made Up Update 1.0', kind: 'update', publishedAt: 1000 }, { id: 'p2', title: 'Made Up Update 1.1: Hotfix', kind: 'hotfix', publishedAt: 3000 },
      { id: 'p3', title: 'A made-up event', kind: 'announcement', publishedAt: 5000, relevant: false }, { id: 'p4', title: 'Another made-up event', kind: 'announcement', publishedAt: 4000 }];
    return ids(F.news('update', posts)) === 'p2,p1' && ids(F.news('hotfix', posts)) === 'p2' && ids(F.news('event', posts)) === 'p4,p3' && ids(F.news('made', posts)).startsWith('p2,p1')
      && F.news('zzqq', posts).length === 0;
  });

  T('search (plan 49, more kinds): actions by their name and words; Enter runs one only when its name holds every word and no page or tab is named so', () => {
    const acts = [{ id: 'account', name: 'Refresh the account', words: 'read alecaframe now' }, { id: 'appupdate', name: 'Check for Pantheon updates', words: 'look for new version' },
      { id: 'settings', name: 'Open Settings', words: 'preferences' }, { id: 'theme-dune', name: 'Theme: Dune', words: 'switch change colour' }, { id: 'theme-tide', name: 'Theme: Tide', words: 'switch change colour' }];
    const first = q => F.actionFirst(q, F.places(q)[0], F.actions(q, acts)[0]);
    return ids(F.actions('refresh account', acts)) === 'account' && ids(F.actions('alecaframe', acts)) === 'account' && ids(F.actions('dune', acts)) === 'theme-dune'
      && ids(F.actions('theme', acts)) === 'theme-dune,theme-tide' && ids(F.actions('switch tide', acts)) === 'theme-tide' && F.actions('zzqq', acts).length === 0
      && first('refresh account') && first('check for updates') && first('theme dune') && !first('settings') && !first('alecaframe') && !first('quests') && !F.actionFirst('', null, acts[0]);
  });
  T('search (plan 49, left for later): "Check now" and "Close Pantheon" are actions; Enter runs them when typed by name, and the page\'s own code gives each its run', () => {
    const acts = F.COMMANDS.concat([{ id: 'appupdate', name: 'Check for Pantheon updates', words: 'look for new version' }, { id: 'account', name: 'Refresh the account', words: 'read alecaframe now' }]);
    const ids = l => l.map(a => a.id).join(','), first = q => F.actionFirst(q, F.places(q)[0], F.actions(q, acts)[0]);
    const read = path => { const x = new XMLHttpRequest(); x.open('GET', '../../app' + path, false); x.send(); return x.status === 200 || x.status === 0 ? x.responseText : ''; };
    const main = read('/js/main.js'), huginn = read('/js/huginn.js');
    return F.actions('check now', acts)[0].id === 'news-check' && F.actions('news', acts)[0].id === 'news-check' && F.actions('huginn', acts)[0].id === 'news-check'
      && F.actions('close pantheon', acts)[0].id === 'quit' && ids(F.actions('quit', acts)) === 'quit' && ids(F.actions('exit', acts)) === 'quit'
      && first('check now') && first('check the news') && first('close pantheon') && !first('huginn') && !first('news')
      && F.COMMANDS.every(c => c.name && c.words && c.sub)
      && /cmd\('news-check'\)[^\n]*huginnCheckNow\(\)/.test(main) && /cmd\('quit'\)[^\n]*pantheonClose\(\)/.test(main)
      && /async function pantheonClose\(\)[\s\S]{0,200}gameConfirm\(/.test(main) && /if \(!yes\) return false;[\s\S]{0,80}'\/api\/stop'/.test(main)
      && /async function huginnCheckNow\(\)[\s\S]{0,200}'\/api\/news\/check'/.test(huginn);
  });

  T('search (bug hunt 2, BH2-013): a tab found only inside one of its words is marked weak, so an item named exactly as typed can come first', () => {
    const lex = F.places('lex').find(r => r.kind === 'tab' && r.tab === 'railjack'), rail = F.places('railjack')[0];
    return !!lex && lex.weak === true && rail.kind === 'tab' && rail.weak === false && F.places('lugh quests')[0].weak === false
      && F.isExact('lex', 'Lex') && F.isExact('  LEX ', 'lex') && !F.isExact('lex', 'Lex Prime') && F.isExact('braton prime', 'Braton <b>Prime') && !F.isExact('', '');
  });
})(window.PantheonTest);
