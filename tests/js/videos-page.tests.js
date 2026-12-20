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
  function reset() { vids.data = null; vids.problem = ''; vids.message = ''; vids.loading = null; vids.failedAt = 0; }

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

  // (2026-12-18) The full list a page at a time; the page size from the player's setting; the creator's page; plain
  // words instead of an empty page. Made-up videos only.
  const many = (n, ch) => Array.from({ length: n }, (_, i) => ({ id: ('Mk' + (ch || 'A') + String(i).padStart(4, '0') + 'xxxxx').slice(0, 11), title: 'Made-up video ' + (i + 1),
    publishedAt: Date.UTC(2026, 11, 18) - i * 3600000, channelId: CH1, author: 'Made-up Builds Channel', added: false }));
  const chOk = over => Object.assign({ id: CH1, title: 'Made-up Builds Channel', tags: [], starter: false, checkedAt: 1, okAt: 1, problem: '', backoffUntil: 0, count: 60, older: 'more' }, over || {});
  // The player's settings as main.js keeps them (this test page does not load main.js): only videosPageSize is read.
  const withSize = (n, fn) => async () => {
    const had = window.userSettings;
    window.userSettings = Object.assign({}, had || {}, { videosPageSize: n });
    try { return await fn(); } finally { if (had === undefined) delete window.userSettings; else window.userSettings = had; vids.page = { all: 1, creator: 1 }; vids.creatorView = 'newest'; }
  };
  const pagerText = box => (box.querySelector('.vid-pager [role="status"]') || {}).textContent || '';

  T('Videos pages (2026-12-18): every video is listed, 25 a page at first, newest first; Next and the page numbers turn the page; the filters go back to page 1', withStub(withSize(undefined, async () => {
    vids.page = { all: 1, creator: 1 };
    answer = list({ keySet: true, videos: many(60), channels: [chOk()] });
    let box = mount('all'); await vids.loading;
    const first = [pagerText(box), box.querySelectorAll('#videosList .vid-card').length, box.querySelector('#videosList .vid-card-title').textContent];
    Array.from(box.querySelectorAll('#videosList .vid-pager button')).find(b => b.textContent === 'Next').click();
    box = document.getElementById('videosTestBox');
    const second = [pagerText(box), box.querySelector('#videosList .vid-card-title').textContent];
    box.querySelector('#videosList .vid-pager button[aria-label="Page 3"]').click();
    const third = [pagerText(box), box.querySelectorAll('#videosList .vid-card').length, box.querySelector('#videosList .vid-pager button[aria-current="page"]').textContent];
    const q = box.querySelector('input[aria-label="Find videos by words"]'); q.value = 'video 1'; q.dispatchEvent(new Event('input'));
    const filtered = pagerText(box);
    vids.filter = { tag: '', creator: '', days: 0, q: '', unwatched: false };
    eq(first, ['Videos 1\u201325 of 60, newest first \u00b7 page 1 of 3', 25, 'Made-up video 1']);
    eq(second, ['Videos 26\u201350 of 60, newest first \u00b7 page 2 of 3', 'Made-up video 26']);
    eq(third, ['Videos 51\u201360 of 60, newest first \u00b7 page 3 of 3', 10, '3']);
    eq(filtered, 'Videos 1\u201315 of 15, newest first');
    return true;
  })));

  T('Videos pages (2026-12-18): the page size comes from the setting (videosPageSize), and the "Per page" box saves it', withStub(withSize(10, async () => {
    vids.page = { all: 1, creator: 1 };
    answer = list({ keySet: true, videos: many(60), channels: [chOk()] });
    const box = mount('all'); await vids.loading;
    const at10 = [pagerText(box), box.querySelectorAll('#videosList .vid-card').length, box.querySelector('select[aria-label="Videos per page"]').value];
    const hadSave = window.saveSettings, saved = [];
    window.saveSettings = async c => { saved.push(c); window.userSettings = Object.assign({}, window.userSettings, c); };
    try {
      const sel = box.querySelector('select[aria-label="Videos per page"]'); sel.value = '50'; sel.dispatchEvent(new Event('change'));
      for (let i = 0; i < 6; i++) await Promise.resolve();
    } finally { if (hadSave === undefined) delete window.saveSettings; else window.saveSettings = hadSave; }
    eq(at10, ['Videos 1\u201310 of 60, newest first \u00b7 page 1 of 6', 10, '10']);
    eq([saved, pagerText(document.getElementById('videosTestBox'))], [[{ videosPageSize: 50 }], 'Videos 1\u201350 of 60, newest first \u00b7 page 1 of 2']);
    return true;
  })));

  T('Videos creator page (2026-12-18): a followed creator\'s videos only, a page at a time, with "Show older videos" when YouTube has more; "See their videos" on Creators opens it', withStub(withSize(25, async () => {
    vids.page = { all: 1, creator: 1 };
    const CH2 = 'UCzzzzzzzzzzzzzzzzzzzz02';
    const other = many(5, 'B').map(v => Object.assign(v, { channelId: CH2, author: 'Made-up Other Channel' }));
    answer = list({ keySet: true, videos: many(30).concat(other), channels: [chOk({ count: 30 }), chOk({ id: CH2, title: 'Made-up Other Channel', count: 5, older: 'none' })] });
    let box = mount('channels'); await vids.loading;
    vids.creator = CH1; videosRedraw(); box = document.getElementById('videosTestBox');
    const one = [pagerText(box), Array.from(box.querySelectorAll('#videosCreatorList .vid-card a.vid-card-link')).every(a => a.dataset.channel === CH1), !!Array.from(box.querySelectorAll('.vid-older button')).find(b => b.textContent === 'Show older videos')];
    box.querySelector('#videosCreatorList .vid-pager button[aria-label="Page 2"]').click();
    box = document.getElementById('videosTestBox');
    const two = pagerText(box);
    vids.creator = CH2; vids.page.creator = 1; videosRedraw(); box = document.getElementById('videosTestBox');
    const other2 = [pagerText(box), /all of this channel's 5 public videos/.test(box.querySelector('.vid-older').textContent), !box.querySelector('.vid-older button')];
    eq(one, ['Videos 1\u201325 of 30, newest first \u00b7 page 1 of 2', true, true]);
    eq(two, 'Videos 26\u201330 of 30, newest first \u00b7 page 2 of 2');
    eq(other2, ['Videos 1\u20135 of 5, newest first', true, true]);
    return true;
  })));

  T('Videos empty states (2026-12-18): no key, a failed channel, or a failed read each say why in words, never an empty page', withStub(async () => {
    answer = list({ keySet: false });
    let box = mount('all'); await vids.loading;
    const noKey = [/needs your own YouTube key/.test(box.textContent), !!Array.from(box.querySelectorAll('button')).find(b => b.textContent === 'Give your YouTube key'), !!box.querySelector('.vid-empty')];
    answer = list({ keySet: true, channels: [chOk({ problem: 'Made-up refusal', okAt: 0, count: 0, older: '' })] });
    box = mount('all'); await vids.loading;
    const failed = [/One channel could not be read/.test(box.textContent), /Made-up Builds Channel: Made-up refusal\./.test(box.textContent), /could not be read \(see above\)/.test(box.querySelector('.vid-empty').textContent)];
    reset();
    answer = new Error('the helper is away');
    box = mount('all'); await vids.loading;
    const away = [vids.data, /could not read your video list/.test(document.getElementById('videosBody').textContent)];
    eq(noKey, [true, true, true]);
    eq(failed, [true, true, true]);
    eq(away, [false, true]);
    return true;
  }));

  // (2026-12-18, the owner: "The video page should be laid out like youtube's layout") Made-up videos only; no player
  // is loaded (the frame is a stand-in), so nothing plays and nothing is asked of YouTube.
  const vid = (i, o) => Object.assign({ id: ('MkL' + String(i).padStart(4, '0') + 'xxxx').slice(0, 11), title: 'Made-up layout video ' + i, publishedAt: Date.now() - (i + 3) * 86400000,
    channelId: CH1, author: 'Made-up Builds Channel', added: false, seconds: 754, views: 1234567, live: '', startsAt: 0 }, o || {});

  T('Videos layout (2026-12-18): each video is one card, one link (thumbnail, creator picture, title, creator, views and age), its length in the corner and its other actions under a menu', withStub(withSize(25, async () => {
    answer = list({ keySet: true, channels: [chOk()], videos: [vid(0), vid(1, { live: 'live', seconds: 0 })] });
    const box = mount('all'); await vids.loading;
    const cards = Array.from(box.querySelectorAll('#videosList .vid-card'));
    const c0 = cards.find(c => c.dataset.id === vid(0).id), c1 = cards.find(c => c.dataset.id === vid(1).id);
    eq([cards.length, c0.querySelectorAll('a').length - c0.querySelectorAll('.vid-menu a').length, c0.querySelector('a.vid-card-link').getAttribute('href'),
      c0.querySelector('.vid-badge').textContent, c0.querySelector('.vid-card-stats').textContent, c0.querySelector('.vid-card-channel').textContent, !!c0.querySelector('.vid-card-avatar'),
      c0.querySelector('.vid-menu summary').getAttribute('aria-label'), c1.querySelector('.vid-badge').textContent, c1.querySelector('.vid-card-stats').textContent],
      [2, 1, 'https://www.youtube.com/watch?v=' + vid(0).id, '12:34', '1.2M views \u00b7 3 days ago', 'Made-up Builds Channel', true, 'More for Made-up layout video 0', 'LIVE', 'Live now']);
    return true;
  })));

  T('Videos layout (2026-12-18): the chips show the kinds there are and each creator; Shorts sit on a shelf of their own on the first page; the Shorts chip lists only them; a creator chip only theirs', withStub(withSize(25, async () => {
    const CH2 = 'UCzzzzzzzzzzzzzzzzzzzz02';
    vids.filter = { tag: '', creator: '', days: 0, q: '', unwatched: false, chip: '' };
    answer = list({ keySet: true, channels: [chOk(), chOk({ id: CH2, title: 'Made-up Other Channel' })],
      videos: [vid(0), vid(1, { seconds: 40, title: 'Made-up short' }), vid(2, { channelId: CH2, author: 'Made-up Other Channel' })] });
    let box = mount('all'); await vids.loading;
    const label = b => (b.querySelector('.vid-chip-label') || b).textContent;
    const chips = Array.from(box.querySelectorAll('.vid-chips .vid-chip')).map(label);
    const home = [box.querySelectorAll('#videosList .vid-grid > .vid-card').length, box.querySelectorAll('.vid-shelf .vid-short').length, pagerText(box)];
    Array.from(box.querySelectorAll('.vid-chips .vid-chip')).find(b => label(b) === 'Shorts').click();
    box = document.getElementById('videosTestBox');
    const shorts = [box.querySelectorAll('#videosList .vid-short').length, box.querySelectorAll('#videosList .vid-card:not(.vid-short)').length, pagerText(box),
      label(box.querySelector('.vid-chips .vid-chip-on')), box.querySelector('.vid-chips .vid-chip-on').getAttribute('aria-pressed')];
    Array.from(box.querySelectorAll('.vid-chips .vid-chip')).find(b => label(b) === 'Made-up Other Channel').click();
    box = document.getElementById('videosTestBox');
    const other = Array.from(box.querySelectorAll('#videosList .vid-card')).map(c => c.dataset.id);
    vids.filter = { tag: '', creator: '', days: 0, q: '', unwatched: false, chip: '' };
    eq(chips, ['All', 'Recently uploaded', 'Videos', 'Shorts', 'Not watched', 'Made-up Builds Channel', 'Made-up Other Channel']);
    eq(home, [2, 1, 'Videos 1\u20132 of 2, newest first']);
    eq(shorts, [1, 0, 'Shorts 1\u20131 of 1, newest first', 'Shorts', 'true']);
    eq(other, [vid(2).id]);
    return true;
  })));

  T('Videos mini player (2026-12-18): a video opens beside "Up next"; minimised ("i" or the button) the same frame plays on small, its place moved by the keys is kept; expanded it is the same frame again; closed it goes', withStub(withSize(25, async () => {
    let seen = null;
    await withPosts(async posts => {
      const hadFrame = window.videosFrame, made = [];
      window.videosFrame = (src, title) => { const f = document.createElement('div'); f.className = 'made-up-frame'; f.dataset.src = src; f.title = title; made.push(f); return f; };
      try { localStorage.removeItem('pantheon.videos.mini'); } catch (e) { /* none kept */ }
      answer = list({ keySet: true, channels: [chOk()], videos: [vid(0), vid(1), vid(2)] });
      const box = mount('all'); await vids.loading;
      // Shown (off screen), so the watch view's place has a size, as on a real page.
      box.hidden = false; box.style.cssText = 'position: fixed; left: -12000px; top: 0; width: 1280px;';
      // This page has no videos.css: the watch view's place is given its height here (a sheet made by script, which
      // the page's content rules allow).
      const sheet = new CSSStyleSheet(); sheet.replaceSync('#videosTestBox .vid-slot { height: 360px; }');
      document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet]);
      try {
        box.querySelector('#videosList .vid-card a.vid-card-link').click();
        await vids.posting;
        const host = vids.host, frame = host && host.frame;
        const open = [vids.mini.mode, !!document.getElementById('videosSlot'), document.getElementById('videosBody').hidden, frame && frame.dataset.src, Array.from(box.querySelectorAll('.vid-upnext .vid-card')).map(c => c.dataset.id), posts.map(p => p.path)];
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true }));
        const mini = [vids.mini.mode, vids.watchOpen, document.getElementById('videosBody').hidden, vids.host.frame === frame, frame.isConnected, vids.host.node.classList.contains('vid-host-mini'), made.length];
        host.bar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        const kept = JSON.parse(localStorage.getItem('pantheon.videos.mini'));
        const search = box.querySelector('input[aria-label="Find videos by words"]');
        search.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true }));
        const typing = vids.mini.mode;
        Array.from(host.bar.querySelectorAll('button')).find(b => b.getAttribute('aria-label') === 'Expand the player (i)').click();
        const back = [vids.mini.mode, vids.host.frame === frame, frame.isConnected, made.length, !!document.getElementById('videosSlot')];
        videosClose();
        const closed = [vids.host, frame.isConnected, vids.playing, document.getElementById('videosBody').hidden];
        seen = { open, mini, kept, typing, back, closed };
      } finally {
        window.videosFrame = hadFrame; box.hidden = true; box.style.cssText = ''; document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet); videosClose();
        try { localStorage.removeItem('pantheon.videos.mini'); } catch (e) { /* none kept */ }
      }
    })();
    eq(seen.open, ['full', true, true, '/videoview?v=' + vid(0).id, [vid(1).id, vid(2).id], ['/api/videos/watched']]);
    eq(seen.mini, ['mini', false, false, true, true, true, 1]);
    eq([seen.kept, seen.typing], [{ dx: 32, dy: 16 }, 'mini']);
    eq(seen.back, ['full', true, true, 1, true]);
    eq(seen.closed, [null, false, null, false]);
    return true;
  })));

  T('Videos BH3-072: YouTube\'s 120-pixel grey stand-in for a removed or private video counts as no picture; the real thumbnail does not', () => {
    eq([videosThumbIsStandIn({ naturalWidth: 120 }), videosThumbIsStandIn({ naturalWidth: 320 }), videosThumbIsStandIn({ naturalWidth: 0 })], [true, false, false]);
    return true;
  });
})(window.PantheonTest);
