// Tests for Bragi's page (app/js/videos.js, plan 58) as fixed after bug hunt 3: drawn into a hidden box with the
// helper's answers stubbed (made-up data only), never playing anything: no player frame is made by these tests.
'use strict';

(function (T) {
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  const CH1 = 'UCzzzzzzzzzzzzzzzzzzzz01';
  if (typeof window.TOKEN === 'undefined') window.TOKEN = 'made-up-token';
  // A made-up list as the helper sends it.
  const list = (over) => Object.assign({ now: Date.UTC(2026, 11, 18), keySet: false, checks: 'on', job: null, nextAt: null,
    channels: [{ id: CH1, title: 'Made-up Builds Channel', tags: ['builds'], starter: false, checkedAt: 0, okAt: 0, problem: '', backoffUntil: 0, count: 0 }],
    videos: [], mine: {}, ownTags: [], creatorsHidden: [], creatorsOwn: [], icons: {}, damaged: '' }, over || {});
  // Draws the page into a hidden box on its All videos tab; returns the box. The helper's answers come from `answer`.
  let answer = null;
  const stub = async () => { if (answer instanceof Error) throw answer; return JSON.parse(JSON.stringify(answer)); };
  // Runs one test with the helper's answers stubbed, putting back what was there.
  // The page's state is shared, so these tests run one after another (each waits for the one before).
  let queue = Promise.resolve();
  const withStub = fn => () => {
    const run = queue.then(async () => {
      const had = window.api; window.api = stub;
      try { return await fn(); } finally { window.api = had; reset(); }
    });
    queue = run.catch(() => null);
    return run;
  };
  function mount(tab) {
    if (typeof PantheonBlocks !== 'undefined' && PantheonBlocks.rememberTab) PantheonBlocks.rememberTab('videos', tab || 'all');
    const box = document.getElementById('videosTestBox') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'videosTestBox', hidden: true }));
    box.replaceChildren(...renderVideos());
    return box;
  }
  function reset() { vids.data = null; vids.problem = ''; vids.message = ''; vids.loading = null; }

  T('Videos BH3-009: the list is read again on every visit, and a failed read can be tried again', withStub(async () => {
    reset();
    answer = list({ ownTags: ['first'] }); mount(); await vids.loading;
    eq(vids.data.ownTags, ['first']);
    answer = list({ ownTags: ['second'] }); mount(); await vids.loading;
    eq(vids.data.ownTags, ['second']);
    reset();
    answer = new Error('the helper is away'); const box = mount(); await vids.loading;
    const again = Array.from(box.querySelectorAll('#videosStatus button')).find(b => b.textContent === 'Try again');
    if (!again) throw new Error('no Try again');
    answer = list({ ownTags: ['third'] }); again.click(); await vids.loading;
    eq([vids.data.ownTags, vids.problem], [['third'], '']);
    return true;
  }));

  // Draws the page on one tab.
  const mountTab = tab => mount(tab);
  // fetch stubbed for the page's changes: every POST answers `posted`.
  const withPost = (posted, fn) => async () => {
    const had = window.fetch; window.fetch = async () => ({ status: posted.ok ? 200 : 400, json: async () => posted });
    try { return await fn(); } finally { window.fetch = had; vids.forms = {}; }
  };
  const typeInto = (input, text) => { input.value = text; input.dispatchEvent(new Event('input')); };

  T('Videos BH3-011: a refused change keeps what was typed and shows the problem beside its form; one that worked empties it', withStub(withPost({ ok: false, problem: 'Made-up refusal' }, async () => {
    answer = list();
    let box = mountTab('follow'); await vids.loading;
    box = mountTab('follow'); await vids.loading;
    typeInto(box.querySelector('input[aria-label="Channel link, @name or id"]'), 'made-up link');
    Array.from(box.querySelectorAll('button')).find(b => b.textContent === 'Follow').click();
    await vids.posting;
    const input = box.querySelector('input[aria-label="Channel link, @name or id"]');
    const problem = box.querySelector('.vid-form-problem');
    eq([input.value, problem && problem.textContent, vids.message], ['made-up link', 'Made-up refusal', '']);
    return true;
  })));

  T('Videos BH3-034: the date filter says "Published or added" and counts back from now (last 24 hours, 7 and 30 days)', withStub(async () => {
    answer = list();
    let box = mount('all'); await vids.loading;
    const sel = Array.from(box.querySelectorAll('label.vid-filter')).find(l => /Published/.test(l.textContent));
    eq([sel && sel.firstChild.textContent.trim(), Array.from(sel.querySelectorAll('option')).map(o => o.textContent)], ['Published or added', ['Any time', 'Last 24 hours', 'Last 7 days', 'Last 30 days']]);
    return true;
  }));

  T('Videos BH3-035: a key YouTube refused is said in "Your YouTube key", which opens, not "saved"', withStub(async () => {
    answer = list({ keySet: true, channels: [{ id: CH1, title: 'Made-up Builds Channel', tags: [], starter: false, checkedAt: 1, okAt: 0, problem: 'YouTube refused the key: check it in "Your YouTube key"', backoffUntil: 0, count: 0 }] });
    const box = mount('follow'); await vids.loading;
    const sec = box.querySelector('details.vid-key');
    eq([sec.open, /refused it/.test(sec.querySelector('summary').textContent), !!sec.querySelector('[role="alert"]')], [true, true, true]);
    return true;
  }));

  T('Videos BH3-046: Bragi gives the assistant a card: its tab, filters, counts and whether a key is saved (never the key)', withStub(async () => {
    answer = list({ keySet: true });
    mount('all'); await vids.loading;
    vids.filter.tag = 'builds';
    const card = PantheonPageContext.read('videos');
    if (!card) throw new Error('no card');
    const text = JSON.stringify(card);
    eq([card.title, card.tab, card.filters.some(x => x.value === 'Builds'), card.numbers.some(x => x.what === 'Channels followed' && x.value === '1'), /key is saved/.test(text)], ['Bragi (YouTube videos)', 'all', true, true, true]);
    vids.filter = { tag: '', creator: '', days: 0, q: '', unwatched: false };
    return true;
  }));

  // fetch stubbed to record the page's posts and answer ok.
  const withPosts = fn => async () => {
    const had = window.fetch, posts = [];
    window.fetch = async (path, o) => { posts.push({ path, body: JSON.parse(o.body) }); return { status: 200, json: async () => ({ ok: true }) }; };
    try { return await fn(posts); } finally { window.fetch = had; vids.forms = {}; }
  };
  const video = { id: 'Fixture0101', title: 'Made-up Devstream 999', publishedAt: Date.UTC(2026, 11, 15), channelId: CH1, author: 'Made-up Builds Channel', added: false };

  T('Videos BH3-064: tags of one\'s own are split on commas; one that cannot be a tag is said beside the box and nothing is saved', withStub(async () => {
    let seen = null;
    await withPosts(async posts => {
      answer = list({ videos: [video] });
      let box = mount('all'); await vids.loading;
      const extra = box.querySelector('input[aria-label="Tags of your own, with commas between"]');
      extra.value = 'boss fights!'; extra.dispatchEvent(new Event('input'));
      Array.from(box.querySelectorAll('button')).find(b => b.textContent === 'Save tags').click();
      const problem = box.querySelector('.vid-form-problem');
      const before = posts.length;
      box = document.getElementById('videosTestBox');
      const extra2 = box.querySelector('input[aria-label="Tags of your own, with commas between"]');
      extra2.value = 'Boss Fights, made-up'; extra2.dispatchEvent(new Event('input'));
      Array.from(box.querySelectorAll('button')).find(b => b.textContent === 'Save tags').click();
      await vids.posting;
      seen = [before, !!problem && /boss fights!/.test(problem.textContent), posts.length && posts[0].body.tags];
    })();
    eq(seen, [0, true, ['boss-fights', 'made-up']]);
    return true;
  }));

  T('Videos BH3-065: Enter in a box does what its button does (here: Follow)', withStub(async () => {
    let seen = null;
    await withPosts(async posts => {
      answer = list();
      const box = mount('follow'); await vids.loading;
      const input = box.querySelector('input[aria-label="Channel link, @name or id"]');
      input.value = 'UCzzzzzzzzzzzzzzzzzzzz09'; input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await vids.posting;
      seen = posts.map(p => [p.path, p.body.link]);
    })();
    eq(seen, [['/api/videos/follow', 'UCzzzzzzzzzzzzzzzzzzzz09']]);
    return true;
  }));

  T('Videos BH3-066: no "Tag as" suggestion for a tag the video already shows from its channel', withStub(async () => {
    answer = list({ videos: [video], channels: [{ id: CH1, title: 'Made-up Builds Channel', tags: ['news'], starter: false, checkedAt: 1, okAt: 1, problem: '', backoffUntil: 0, count: 1 }] });
    const box = mount('all'); await vids.loading;
    eq(Array.from(box.querySelectorAll('.vid-sugg button')).map(b => b.textContent).filter(t => /^Tag as/.test(t)), []);
    return true;
  }));

  T('Videos BH3-070: on "Follow and add" the line about the key points up to it, not to the tab it is on', withStub(async () => {
    answer = list();
    const box = mount('follow'); await vids.loading;
    const t = box.textContent;
    eq([/see "Your YouTube key" above/.test(t), /on Follow and add\)/.test(t)], [true, false]);
    return true;
  }));

  T('Videos BH3-072: YouTube\'s 120-pixel grey stand-in for a removed or private video counts as no picture; the real thumbnail does not', () => {
    eq([videosThumbIsStandIn({ naturalWidth: 120 }), videosThumbIsStandIn({ naturalWidth: 320 }), videosThumbIsStandIn({ naturalWidth: 0 })], [true, false, false]);
    return true;
  });
})(window.PantheonTest);
