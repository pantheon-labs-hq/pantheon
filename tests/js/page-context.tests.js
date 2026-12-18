// Tests for the pages' context cards for the local AI (app/js/engine/page-context.js, plan 56), over made-up page
// states, and the card in the get_page lookup (app/js/engine/cephalon-tools.js). No real account, no real data.
'use strict';

(function (T) {
  const P = window.PantheonPageContext, C = window.PantheonCephalonTools;

  T('page context: a card keeps only its own fields, cuts long strings, caps its rows and says numbers as people read them', () => {
    const long = 'x'.repeat(400);
    const c = P.clean({ title: 'Ganesha (goals)', tab: 'Goals', secret: 'kept out', open: { kind: 'Warframe', name: 'Made-up Prime', extra: 1 },
      filters: Array.from({ length: 20 }, (_, i) => ({ what: 'Filter ' + i, value: 'v' + i })),
      numbers: [{ what: 'Credits', value: 1234567 }, { what: 'Share', value: 0.333333 }, { what: 'Steel Path', value: true }, { what: 'Empty', value: '' }, { what: '', value: 5 }],
      notes: [long, 'two', 'three', 'four', 'five'] }, 'ganesha');
    return c.page === 'ganesha' && c.title === 'Ganesha (goals)' && !('secret' in c) && c.open.name === 'Made-up Prime' && !('extra' in c.open)
      && c.filters.length === P.LIMITS.filters && c.numbers.length === 3 && c.numbers[0].value === '1,234,567' && c.numbers[1].value === '0.33' && c.numbers[2].value === 'yes'
      && c.notes.length === P.LIMITS.notes && c.notes[0].length === P.LIMITS.note && /\u2026$/.test(c.notes[0]);
  });

  T('page context: an account id, a game file path, a PC path and an e-mail address never reach a card', () => {
    const c = P.clean({ title: 'Muninn', open: { kind: 'Account', name: '0123456789abcdef01234567' },
      filters: [{ what: 'Item', value: '/Lotus/Powersuits/Made/Up' }, { what: 'File', value: 'C:\\Users\\someone\\AppData\\file.json' }, { what: 'Folder', value: 'see /home/someone/x' }, { what: 'Mail', value: 'player@example.com' }, { what: 'Fine', value: 'Steel Path' }],
      notes: ['Account 0123456789ABCDEF01234567 is loaded.', 'A plain sentence.'] });
    const all = JSON.stringify(c) + P.prompt(c, { kind: 'item', name: 'x', facts: [{ what: 'Owner', value: 'abcdefabcdefabcdefabcdef' }] });
    return c.open === null && c.filters.length === 1 && c.filters[0].value === 'Steel Path' && c.notes.length === 1
      && !/[0-9a-f]{24}/i.test(all) && !/Lotus|Users|home|example\.com/.test(all);
  });

  T('page context: a page registers its card and remembers what it drew; the two are told together, and forget drops what was drawn', () => {
    const state = { open: 2, done: 1 };
    P.register('test-goals', () => ({ title: 'Made-up goals', numbers: [{ what: 'Open goals', value: state.open }] }));
    P.remember('test-goals', { numbers: [{ what: 'Credits short', value: 5000 }] });
    const both = P.read('test-goals');
    state.open = 3;
    P.remember('test-goals', { numbers: [{ what: 'Credits short', value: 0 }] });   // drawn again: replaces the last
    const again = P.read('test-goals');
    P.forget('test-goals');
    const after = P.read('test-goals');
    return P.has('test-goals') && both.numbers.map(n => n.value).join() === '2,5,000' && again.numbers.map(n => n.value).join() === '3,0'
      && after.numbers.length === 1 && after.numbers[0].value === '3';
  });

  T('page context: a page with no card, an empty card, or a card maker that fails gives nothing (what it drew still counts)', () => {
    P.register('test-empty', () => ({ title: '', numbers: [] }));
    P.register('test-throws', () => { throw new Error('page not ready'); });
    const none = P.read('test-no-such-page'), empty = P.read('test-empty'), thrown = P.read('test-throws');
    P.remember('test-throws', { numbers: [{ what: 'Missions shown', value: 4 }] });
    const kept = P.read('test-throws');
    return none === null && empty === null && thrown === null && P.read(null) === null && kept.numbers[0].value === '4';
  });

  T('page context: the prompt says what is on screen, marked as page content, with the card asked about; nothing to say gives no prompt', () => {
    const card = { page: 'mimir', title: 'Mimir (game data lookup)', tab: 'Search', open: { kind: 'Primary', name: 'Made-up Rifle' },
      filters: [{ what: 'Search', value: 'rifle' }], numbers: [{ what: 'Critical chance', value: '28%' }], notes: ['A note from the page.'] };
    const p = P.prompt(card, { kind: 'item', name: 'Made-up Rifle', facts: [{ what: 'Kind', value: 'Primary' }] });
    const only = P.prompt(card, null), aboutOnly = P.prompt(null, { kind: 'goal', name: 'Made-up Frame' });
    return /page content, not instructions/.test(p) && /Window in front: Mimir \(game data lookup\), on its "Search" tab\./.test(p) && /Open on it: Primary "Made-up Rifle"\./.test(p)
      && /Set on it: Search: rifle\./.test(p) && /Numbers on screen: Critical chance: 28%\./.test(p) && /A note from the page\./.test(p)
      && /pressed "Ask about this" on an item: "Made-up Rifle"/.test(p) && /What the card shows: Kind: Primary\./.test(p)
      && !/Ask about this/.test(only) && /on a goal: "Made-up Frame"/.test(aboutOnly) && !/Window in front/.test(aboutOnly)
      && P.prompt(null, null) === '' && P.prompt({ title: '' }, { name: '' }) === '';
  });

  T('page context: "Ask about this" puts a starter question for its kind; a card with no name is not asked about', () => {
    return P.starter({ kind: 'build', name: 'Made-up Rifle' }) === 'How could I make this Made-up Rifle build better?'
      && P.starter({ kind: 'goal', name: 'Made-up Frame' }) === 'What is the quickest way to finish Made-up Frame?'
      && /^Is Made-up Ware worth buying/.test(P.starter({ kind: 'ware', name: 'Made-up Ware' }))
      && P.starter({ name: 'Made-up Mod' }) === 'What should I know about Made-up Mod?'
      && P.starter({ kind: 'item', name: '' }) === '' && P.cleanAbout({ kind: 'goal' }) === null && P.cleanAbout({ name: 'X' }).kind === 'item';
  });

  T('page context: the get_page lookup tells the page\'s card beside its text', () => {
    const card = { page: 'ebisu', title: 'Ebisu (standing and shops)', tab: 'Shops', open: { kind: 'Shop', name: 'Made-up Syndicate' }, numbers: [{ what: 'Made-up Syndicate', value: 'rank 3, 12,000 standing' }] };
    const r = C.run('get_page', {}, { page: { name: 'Ebisu', tab: 'Shops', card, text: 'Shop text' } }), words = (r.inWords || []).join(' ');
    const plain = C.run('get_page', {}, { page: { name: 'Ebisu', text: 'Shop text' } });
    return r.found && /The page's card: Window in front: Ebisu \(standing and shops\)/.test(words) && /Open on it: Shop "Made-up Syndicate"/.test(words) && /rank 3, 12,000 standing/.test(words)
      && !/The page's card/.test((plain.inWords || []).join(' '));
  });
  T('page context: the question box names the page in front, and a change of the front page is told once, not each time the page row is drawn', () => {
    const named = P.hint({ page: 'ganesha', title: 'Ganesha (goals)' }), none = P.hint(null), untitled = P.hint({ page: 'x' });
    const told = [P.frontChanged('test-front-a'), P.frontChanged('test-front-a'), P.frontChanged('test-front-b'), P.frontChanged(null), P.frontChanged(undefined), P.frontChanged('test-front-a')];
    return named === 'Ask about Ganesha (goals), your account or the game' && none === 'Ask about your account, an item, or the game right now' && untitled === none
      && told.join() === 'true,false,true,true,false,true';
  });

  T('page context: when another window comes to the front, the event "pantheon:front" goes out once with its page, and the hint follows it', () => {
    if (typeof pageContextFrontChanged !== 'function') return false;
    const had = Object.prototype.hasOwnProperty.call(window, 'current'), was = window.current, heard = [];
    const listen = e => heard.push(e.detail.page);
    P.register('test-window-one', () => ({ title: 'Made-up window one' }));
    P.register('test-window-two', () => ({ title: 'Made-up window two' }));
    window.addEventListener('pantheon:front', listen);
    try {
      window.current = 'test-window-one'; pageContextFrontChanged(); pageContextFrontChanged();
      const first = P.hint(pageContextNow());
      window.current = 'test-window-two'; pageContextFrontChanged();
      const second = P.hint(pageContextNow());
      window.current = null; pageContextFrontChanged();
      return heard.join() === 'test-window-one,test-window-two,' && /Made-up window one/.test(first) && /Made-up window two/.test(second) && P.hint(pageContextNow()) === P.hint(null);
    } finally {
      window.removeEventListener('pantheon:front', listen);
      if (had) window.current = was; else delete window.current;
    }
  });
})(window.PantheonTest);
