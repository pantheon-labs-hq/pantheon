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
  // ---- Bug hunt 3 (2026-12-18): the assistant's context cards ----
  // Sets window globals for one test and puts them back afterwards.
  function withGlobals(values, fn) {
    const had = {};
    for (const k of Object.keys(values)) { had[k] = { own: Object.prototype.hasOwnProperty.call(window, k), v: window[k] }; window[k] = values[k]; }
    const back = () => { for (const k of Object.keys(had)) { if (had[k].own) window[k] = had[k].v; else { try { delete window[k]; } catch (e) { window[k] = undefined; } } } };
    let r;
    try { r = fn(); } catch (e) { back(); throw e; }
    if (r && typeof r.then === 'function') return r.finally(back);   // put back once an async test is over
    back();
    return r;
  }

  T('BH3-032/037 page context: rows remembered for one tab are told only on that tab, rows for one weapon only while that weapon is shown', () => {
    let tab = 'standing', of = 'weapon-a';
    P.register('test-bh3-tabbed', () => ({ title: 'Made-up tabbed page', tab }));
    P.remember('test-bh3-tabbed', { onTab: 'standing', numbers: [{ what: 'Made-up Syndicate', value: 'rank 2' }] });
    const onIt = P.read('test-bh3-tabbed'); tab = 'shops'; const offIt = P.read('test-bh3-tabbed'); tab = ''; const noTab = P.read('test-bh3-tabbed');
    P.register('test-bh3-bench', () => ({ title: 'Made-up bench', tab: 'build', of }));
    P.remember('test-bh3-bench', { onTab: 'build', of: 'weapon-a', numbers: [{ what: 'Damage a second', value: 1234 }] });
    const same = P.read('test-bh3-bench'); of = 'weapon-b'; const other = P.read('test-bh3-bench'); of = null; const none = P.read('test-bh3-bench');
    P.forget('test-bh3-tabbed'); P.forget('test-bh3-bench');
    return onIt.numbers.length === 1 && offIt.numbers.length === 0 && noTab.numbers.length === 1
      && same.numbers.length === 1 && other.numbers.length === 0 && none.numbers.length === 0 && none.title === 'Made-up bench';
  });

  T('BH3-040 page context: the card names the tab by the label it shows, not by its inner id (the id stays when no label is found)', () => {
    P.register('test-bh3-label', () => ({ title: 'Made-up bench', tab: 'build' }));
    const named = P.read('test-bh3-label', { tabName: (page, id) => page === 'test-bh3-label' && id === 'build' ? 'Weapon' : '' });
    const kept = P.read('test-bh3-label', { tabName: () => '' }), thrown = P.read('test-bh3-label', { tabName: () => { throw new Error('x'); } });
    const shown = document.createElement('div');
    shown.append(el('button', { id: 'subtab-test-bh3-label-build', class: 'subtab' }, 'Weapon', el('span', { class: 'subtab-count' }, '3')));
    document.body.append(shown);
    let fromPage = null;
    try { fromPage = withGlobals({ current: 'test-bh3-label' }, () => pageContextNow()); } finally { shown.remove(); }
    return named.tab === 'Weapon' && kept.tab === 'build' && thrown.tab === 'build' && fromPage && fromPage.tab === 'Weapon' && /on its "Weapon" tab/.test(P.lines(fromPage)[0]);
  });

  T('BH3-041 Janus: with no tab remembered the card is on its Month tab and keeps the span\'s figures', () => {
    if (typeof PantheonBlocks === 'undefined') return false;
    const key = 'pantheon.subtabs', was = localStorage.getItem(key);
    try {
      const all = JSON.parse(was || '{}'); delete all.janus; localStorage.setItem(key, JSON.stringify(all));
      P.remember('janus', { filters: [{ what: 'Span', value: 'Made-up month' }], numbers: [{ what: 'Missions', value: 12 }] });
      const c = P.read('janus');
      return !!c && c.tab === 'month' && c.numbers.length === 1 && c.filters.length === 1;
    } finally { P.forget('janus'); if (was == null) localStorage.removeItem(key); else localStorage.setItem(key, was); }
  });

  T('BH3-042 page context: one private-looking thing in a list drops itself, not the whole line; a card whose name is private gets no "Ask about this"', () => {
    const c = P.clean({ notes: ['Open goals, first first: Made-up Prime, /Lotus/Made/Up/Path, Made-up Rifle x2.', '/Lotus/Only/A/Path'],
      numbers: [{ what: 'Goals', value: 'Made-up Prime; C:\\Made\\Up\\Folder; Made-up Rifle' }] });
    const button = withGlobals({ cephalonOn: () => true }, () => [askAboutButton({ kind: 'goal', name: '/Lotus/Made/Up/Path' }, null), askAboutButton({ kind: 'goal', name: 'Made-up Prime' }, null)]);
    return c.notes.length === 1 && /Made-up Prime/.test(c.notes[0]) && /Made-up Rifle x2/.test(c.notes[0]) && !/Lotus/.test(c.notes[0])
      && c.numbers.length === 1 && c.numbers[0].value === 'Made-up Prime; Made-up Rifle' && button[0] === null && !!button[1];
  });

  // The panel's own state, as cephalon.js keeps it, for the "Ask about this" tests.
  function asking(fn) {
    const C = cephalonChat, Pn = cephalonPanel, was = { q: C.q, about: C.about, open: Pn.open };
    let mounted = 0;
    try { return withGlobals({ cephalonOn: () => true, cephalonAiOn: () => true, cephalonMount: () => { mounted++; } }, () => fn(C, Pn, () => mounted)); }
    finally { C.q = was.q; C.about = was.about; Pn.open = was.open; }
  }
  T('BH3-043 "Ask about this" keeps a half-typed question; an empty box gets the starter question', () => asking((C, Pn) => {
    C.q = 'half a quest'; C.about = null; pageContextAsk({ kind: 'goal', name: 'Made-up Prime' }, null);
    const kept = C.q, about = C.about && C.about.name;
    C.q = '  '; pageContextAsk({ kind: 'goal', name: 'Made-up Prime' }, null);
    return kept === 'half a quest' && about === 'Made-up Prime' && C.q === 'What is the quickest way to finish Made-up Prime?' && Pn.open === true;
  }));

  T('BH3-044 "Ask about this" on a pop-up card (Ebisu\'s ware callout) closes the pop-up before the panel opens', () => asking((C, Pn, mounted) => {
    const box = el('div', { class: 'ware-callout' }), inner = el('button', { type: 'button' }, 'x'), plain = el('button', { type: 'button' }, 'y');
    box.append(inner); document.body.append(box);
    const closed = [];
    try {
      return withGlobals({ ebisuCalloutClose: () => { closed.push(mounted()); box.remove(); } }, () => {
        C.q = ''; pageContextAsk({ kind: 'ware', name: 'Made-up Ware' }, inner);
        pageContextAsk({ kind: 'ware', name: 'Made-up Ware' }, plain);
        return closed.length === 1 && closed[0] === 0 && mounted() === 2 && !box.isConnected;
      });
    } finally { box.remove(); }
  }));

  T('BH3-036 page context: switching the local AI on or off draws the open windows again, and off forgets the card asked about', () => {
    const told = [P.aiChanged(true), P.aiChanged(true), P.aiChanged(false), P.aiChanged(false), P.aiChanged(true)];
    const body = () => { const b = document.createElement('div'); b.append(document.createElement('p')); return b; };
    if (typeof desk === 'undefined') return false;
    const fakeDesk = desk, deskWas = { on: desk.on, wins: desk.wins };
    desk.on = true; desk.wins = { mimir: { drawn: { data: true }, body: body() }, ganesha: { drawn: { data: true }, body: body() } };
    let asked = 0, on = true;
    const C = cephalonChat, was = C.about;
    try {
      return withGlobals({ deskDataChanged: () => { asked++; }, cephalonOn: () => on }, () => {
        pageContextAiChanged();   // as it is now (on): nothing to do
        const before = asked;
        C.about = { kind: 'goal', name: 'Made-up Prime', facts: [] };
        on = false; pageContextAiChanged();
        return told.join() === 'false,false,true,false,true' && before === 0 && asked === 1 && C.about === null
          && fakeDesk.wins.mimir.drawn === null && fakeDesk.wins.ganesha.drawn === null;
      });
    } finally { C.about = was; P.aiChanged(true); desk.on = deskWas.on; desk.wins = deskWas.wins; }
  });

  // The tests that ask a question wait for each other: both put their own stand-ins on the page while they run.
  let asked = Promise.resolve();
  const inTurn = fn => () => { const run = asked.then(fn); asked = run.then(() => null, () => null); return run; };
  T('BH3-045 the assistant is told the window that was in front when Ask was pressed, not one raised while it looks things up', inTurn(async () => {
    const C = cephalonChat, Pn = cephalonPanel, was = { q: C.q, busy: C.busy, log: Pn.log.slice() };
    let front = 'test-front-pressed', gotPage = 'none';
    try {
      return await withGlobals({ cephalonMount: () => {}, cephalonAiOn: () => true, cephalonPage: () => ({ name: front }), postJson: async () => ({ id: '' }), userSettings: { cephalonModel: 'made-up' },
        cephalonAsk: async (q, ctx, step, before, about, page) => { gotPage = page ? page.name : null; front = 'test-front-raised'; return { answer: 'ok' }; } },
      async () => { await cephalonSend('What is on screen?'); return gotPage === 'test-front-pressed'; });
    } finally { C.q = was.q; C.busy = was.busy; Pn.log = was.log; }
  }));

  T('Metis without AI in the panel: on unless switched off in Settings; a question is answered by the rules and nothing goes to the helper; "Ask about this" puts in a question they can answer; when the AI fails, the built-in answer stands beside the reason', inTurn(async () => {
    const C = cephalonChat, Pn = cephalonPanel, was = { q: C.q, busy: C.busy, log: Pn.log.slice(), about: C.about, open: Pn.open }, posted = [];
    const rows = { items: [{ name: 'Made-up Mod', kind: 'Mod', entry: { levelStats: [{ stats: ['+5% Damage'] }] } }], has: {} };
    const base = { cephalonMount: () => {}, cephalonPage: () => ({ name: 'Home' }), cephalonBasicContext: async () => rows, postJson: async (url) => { posted.push(url); return { id: '' }; } };
    try {
      const on = withGlobals({ userSettings: {} }, () => cephalonOn() && !cephalonAiOn()), off = withGlobals({ userSettings: { metisBasic: 'off' } }, () => cephalonOn());
      const basic = await withGlobals(Object.assign({}, base, { userSettings: {}, cephalonAsk: async () => { throw new Error('the AI was asked'); } }), async () => {
        C.q = ''; pageContextAsk({ kind: 'item', name: 'Made-up Mod' }, null);
        const starter = C.q; C.about = null; await cephalonSend('What does Made-up Mod do?');
        return { starter, e: Pn.log[Pn.log.length - 1], posted: posted.length };
      });
      const failed = await withGlobals(Object.assign({}, base, { userSettings: { cephalonModel: 'made-up' }, cephalonAiOn: () => true, cephalonAsk: async () => { throw new Error('not running'); } }), async () => { await cephalonSend('What does Made-up Mod do?'); return Pn.log[Pn.log.length - 1]; });
      return on === true && off === false && basic.starter === 'What should I know about Made-up Mod?' && /\+5% Damage/.test(basic.e.answer) && !basic.e.problem && basic.posted === 0
        && !!failed.problem && /\+5% Damage/.test(failed.basic.answer);
    } finally { C.q = was.q; C.busy = was.busy; C.about = was.about; Pn.log = was.log; Pn.open = was.open; }
  }));

  T('BH3-046 Settings gives the assistant a card: its tab and the switches set', () => withGlobals({ userSettings: { cephalon: 'on', cephalonModel: 'made-up-model', layout: 'desktop', wikiData: 'off', marketPrices: 'on', gameUpdater: 'off', appAutoUpdate: 'on' } }, () => {
    const c = P.read('settings'), words = P.lines(c).join(' ');
    return !!c && c.title === 'Settings' && /Local AI: on \(made-up-model\)/.test(words) && /WARFRAME Wiki reading: off/.test(words) && /Layout: windows/.test(words)
      && P.hint(c) === 'Ask about Settings, your account or the game';
  }));
})(window.PantheonTest);
