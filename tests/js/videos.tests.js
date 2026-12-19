// Tests for the Videos app's rules (app/js/engine/videos.js, plan 58): reading a pasted YouTube link, tags in two
// dimensions (the channel's and the video's own), title-word suggestions, the filters and one creator's videos by type.
// Made-up channels and videos only.
'use strict';

(function (T) {
  const V = window.PantheonVideos;
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify(a) + ' is not ' + JSON.stringify(b)); };
  const CH1 = 'UCzzzzzzzzzzzzzzzzzzzz01', CH2 = 'UCzzzzzzzzzzzzzzzzzzzz02';
  const DAY = 86400000, NOW = Date.UTC(2026, 11, 18, 12);
  const videos = [
    { id: 'Fixture0001', title: 'Best Made-up Frame Build for Steel Path', publishedAt: NOW - 8 * DAY, channelId: CH1, author: 'Builds' },
    { id: 'Fixture0002', title: 'Patch Notes Explained: Made-up Update 99', publishedAt: NOW - 6 * DAY, channelId: CH1, author: 'Builds' },
    { id: 'Fixture0003', title: 'How to farm Made-up Resource (Beginner Guide)', publishedAt: NOW - 4 * DAY, channelId: CH1, author: 'Builds' },
    { id: 'Fixture0004', title: 'Just Hanging Out', publishedAt: NOW - 2 * 3600000, channelId: CH1, author: 'Builds' },
    { id: 'Fixture0101', title: 'Made-up Devstream 999', publishedAt: NOW - 3 * DAY, channelId: CH2, author: 'Studio' },
    { id: 'Fixture0201', title: 'Made-up Fashion Frame Contest', publishedAt: NOW - 40 * DAY, channelId: '', author: 'Fashion', added: true }
  ];
  const store = {
    channels: [{ id: CH1, title: 'Made-up Builds Channel', tags: ['builds'] }, { id: CH2, title: 'Made-up Studio Channel', tags: ['de', 'news'] }],
    videos: { Fixture0001: { tags: ['builds', 'my-tag'] }, Fixture0002: { tags: ['news'], watched: true }, Fixture0003: { tags: [], declined: ['guides'] }, Fixture0201: { tags: ['community'] } }
  };

  T('Videos (plan 58): a pasted link is read as a video, a channel id, a handle or a user name; other sites and odd text are refused', () => {
    eq(V.parseLink('https://www.youtube.com/watch?v=Fixture0001&t=30s'), { kind: 'video', id: 'Fixture0001' });
    eq(V.parseLink('youtu.be/Fixture0001?si=abc'), { kind: 'video', id: 'Fixture0001' });
    eq(V.parseLink('https://m.youtube.com/shorts/Fixture0001'), { kind: 'video', id: 'Fixture0001' });
    eq(V.parseLink('https://www.youtube-nocookie.com/embed/Fixture0001'), { kind: 'video', id: 'Fixture0001' });
    eq(V.parseLink('Fixture0001'), { kind: 'video', id: 'Fixture0001', bare: true });
    eq(V.parseLink(CH1), { kind: 'channel', id: CH1 });
    eq(V.parseLink('https://www.youtube.com/channel/' + CH1 + '/videos'), { kind: 'channel', id: CH1 });
    eq(V.parseLink('https://www.youtube.com/feeds/videos.xml?channel_id=' + CH1), { kind: 'channel', id: CH1 });
    eq(V.parseLink('@madeupcreator'), { kind: 'handle', handle: 'madeupcreator' });
    eq(V.parseLink('https://www.youtube.com/@madeupcreator/featured'), { kind: 'handle', handle: 'madeupcreator' });
    eq(V.parseLink('https://www.youtube.com/user/madeupuser'), { kind: 'user', name: 'madeupuser' });
    eq(V.parseLink('https://www.youtube.com/c/Made%20Up'), { kind: 'custom', name: 'Made Up' });
    return V.parseLink('https://example.com/watch?v=Fixture0001') === null && V.parseLink('') === null && V.parseLink('not a link at all') === null
      && V.parseLink('https://www.youtube.com/watch?v=short') === null && V.parseLink('https://www.youtube.com/channel/UCshort') === null;
  });

  T('Videos (plan 58): videos play only in YouTube\'s privacy-enhanced embedded player, never starting by itself; "Open on YouTube" is its watch page', () =>
    V.embedUrl('Fixture0001') === 'https://www.youtube-nocookie.com/embed/Fixture0001?rel=0&autoplay=0' && V.watchUrl('Fixture0001') === 'https://www.youtube.com/watch?v=Fixture0001'
    && V.channelUrl(CH1) === 'https://www.youtube.com/channel/' + CH1 && V.embedUrl('"><script>') === null && V.watchUrl('../x') === null);

  T('Videos (plan 58): tags are cleaned (lower case, spaces as dashes, each once, at most 12); the starting six come first, then the player\'s own', () => {
    eq(V.cleanTags(['Builds', 'builds', 'My Tag', '', '!!', 7]), ['builds', 'my-tag', '7']);
    eq(V.cleanTags(Array.from({ length: 20 }, (_, i) => 't' + i)).length, V.MAX_TAGS);
    const all = V.allTags(['my-tag', 'builds']);
    eq(all.map(t => t.id), ['builds', 'guides', 'news', 'community', 'suggestions', 'de', 'my-tag']);
    return V.tagLabel('de') === 'Digital Extremes' && V.tagLabel('my-tag', ['my-tag']) === 'My tag';
  });

  T('Videos (plan 58): title words suggest a type (builds, guides, news, community, suggestions) with the word that matched; tags the video has or the player turned down are not suggested', () => {
    eq(V.suggest('Best Made-up Frame Build for Steel Path'), [{ tag: 'builds', word: 'build' }]);
    eq(V.suggest('Patch Notes Explained: Made-up Update 99').map(s => s.tag), ['guides', 'news']);
    eq(V.suggest('How to farm Made-up Resource (Beginner Guide)').map(s => s.tag), ['guides']);
    eq(V.suggest('My rework concept and ideas for DE').map(s => s.tag), ['suggestions']);
    eq(V.suggest('TennoCon Cosplay Contest').map(s => s.tag), ['community']);
    eq(V.suggest('Just Hanging Out'), []);
    eq(V.suggest('Build guide', ['builds']), [{ tag: 'guides', word: 'guide' }]);
    eq(V.suggest('Build guide', [], ['guides', 'builds']), []);
    return true;
  });

  T('Videos (plan 58): a video carries its own tags and its channel\'s (two dimensions); a video added by a link has its own only', () => {
    const a = V.withTags(videos[0], store), b = V.withTags(videos[4], store), c = V.withTags(videos[5], store);
    eq([a.own, a.channelTags, a.tags, a.creator], [['builds', 'my-tag'], ['builds'], ['builds', 'my-tag'], 'Made-up Builds Channel']);
    eq([b.own, b.tags, b.creator], [[], ['de', 'news'], 'Made-up Studio Channel']);
    eq([c.tags, c.creator], [['community'], 'Fashion']);
    return V.withTags(videos[1], store).watched === true && a.watched === false;
  });

  T('Videos (plan 58): filters by tag (either dimension), creator, date, words and "not watched", newest first; counts per tag', () => {
    const ids = f => V.filter(videos, store, Object.assign({ now: NOW }, f)).map(v => v.id);
    eq(ids({}), ['Fixture0004', 'Fixture0101', 'Fixture0003', 'Fixture0002', 'Fixture0001', 'Fixture0201']);
    eq(ids({ tag: 'news' }), ['Fixture0101', 'Fixture0002']);
    eq(ids({ tag: 'de' }), ['Fixture0101']);
    eq(ids({ tag: 'builds', unwatched: true }), ['Fixture0004', 'Fixture0003', 'Fixture0001']);
    eq(ids({ creator: CH2 }), ['Fixture0101']);
    eq(ids({ days: 1 }), ['Fixture0004']);
    eq(ids({ days: 7 }), ['Fixture0004', 'Fixture0101', 'Fixture0003', 'Fixture0002']);
    eq(ids({ q: 'studio devstream' }), ['Fixture0101']);
    eq(ids({ q: 'FASHION' }), ['Fixture0201']);
    const n = V.tagCounts(videos, store);
    return n.builds === 4 && n.news === 2 && n.de === 1 && n['my-tag'] === 1 && n.community === 1 && !n.guides;
  });

  T('Videos (plan 58): one creator\'s videos sorted by type: a group per tag the player gave, in the tag list\'s order, then "Not sorted yet" with title suggestions', () => {
    const g = V.byCreator(videos, store, CH1, ['my-tag']);
    eq(g.map(x => [x.label, x.videos.map(v => v.id)]), [['Builds', ['Fixture0001']], ['News', ['Fixture0002']], ['My tag', ['Fixture0001']], ['Not sorted yet', ['Fixture0004', 'Fixture0003']]]);
    const unsorted = g[3].videos;
    // Fixture0003's title says "guide", but the player turned guides down for it: no suggestion.
    eq(unsorted.map(v => v.suggestions), [[], []]);
    eq(V.byCreator(videos, store, CH2).map(x => x.label), ['Not sorted yet']);
    return V.byCreator(videos, store, 'UCnobodynobodynobody0000').length === 0;
  });

  T('Videos (plan 58): a date reads as today, yesterday, days ago, then the date', () =>
    V.age(NOW - 3600000, NOW) === 'today' && V.age(NOW - DAY, NOW) === 'yesterday' && V.age(NOW - 5 * DAY, NOW) === '5 days ago'
    && V.age(NOW - 40 * DAY, NOW) === new Date(NOW - 40 * DAY).toLocaleDateString() && V.age(0, NOW) === '');

  // ---------- The creators to browse (asked: "Yes, use the 22") ----------
  T('Videos (plan 58): the shipped list of creators (app/data/creators.json) holds 22, each with a valid, unique channel id, a name, a short description, known tags and a Creator Program flag, and no subscriber counts', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../app/data/creators.json', false); x.send();
    const j = JSON.parse(x.responseText), list = j.creators, tags = V.CREATOR_TAGS.map(t => t.id);
    eq(list.length, 22);
    eq(new Set(list.map(c => c.id)).size, 22);
    eq(new Set(list.map(c => c.name.toLowerCase())).size, 22);
    eq(j.tags, tags);
    for (const c of list) {
      if (!/^UC[A-Za-z0-9_-]{22}$/.test(c.id)) throw new Error('bad channel id for ' + c.name);
      if (!c.name || !c.about || c.about.length > 200) throw new Error('name or description missing or long: ' + c.id);
      if (!c.tags.length || c.tags.some(t => tags.indexOf(t) < 0)) throw new Error('unknown or no tags: ' + c.name);
      if (typeof c.creatorProgram !== 'boolean') throw new Error('creatorProgram not true/false: ' + c.name);
      if (/subscri/i.test(Object.keys(c).join(' '))) throw new Error('subscriber count kept: ' + c.name);
    }
    eq(list.filter(c => c.official).map(c => c.id), ['UCBIdHvSAyoud-CNZOVKW2-w']);
    if (!/2026-12-18/.test(j.checked) || !j.sources.length) throw new Error('source note missing');
    return true;
  });

  T('Videos (plan 58): a creator\'s uploads playlist is the channel id with UC changed to UU, played in the privacy-enhanced player without autoplay; anything else gives none', () => {
    eq(V.uploadsPlaylist(CH1), 'UUzzzzzzzzzzzzzzzzzzzz01');
    eq(V.uploadsPlaylist('UCBIdHvSAyoud-CNZOVKW2-w'), 'UUBIdHvSAyoud-CNZOVKW2-w');
    eq(V.playlistEmbedUrl('UUzzzzzzzzzzzzzzzzzzzz01'), 'https://www.youtube-nocookie.com/embed/videoseries?list=UUzzzzzzzzzzzzzzzzzzzz01&rel=0&autoplay=0');
    eq([V.uploadsPlaylist('UUzzzzzzzzzzzzzzzzzzzz01'), V.uploadsPlaylist('UCshort'), V.uploadsPlaylist(null), V.uploadsPlaylist('UCzzzzzzzzzzzzzzzzzzzz01"><')], ['', '', '', '']);
    eq([V.playlistEmbedUrl(CH1), V.playlistEmbedUrl('PLzzzz'), V.playlistEmbedUrl('')], ['', '', '']);
    return true;
  });

  T('Videos (plan 58): creators are filtered by tag, words, Creator Program and hidden; the player\'s own are joined once and the official channel comes first', () => {
    const shipped = [
      { name: 'Zed Builds', id: CH1, about: 'Made-up build videos.', tags: ['builds', 'endgame'], creatorProgram: true },
      { name: 'Studio', id: CH2, about: 'Made-up news.', tags: ['official', 'news'], creatorProgram: false, official: true },
      { name: 'Alpha Farms', id: 'UCzzzzzzzzzzzzzzzzzzzz03', about: 'Made-up farming routes.', tags: ['farming', 'nonsense'], creatorProgram: false },
      { name: 'Broken', id: 'not-an-id', tags: ['fun'] }
    ];
    const own = [{ id: 'UCzzzzzzzzzzzzzzzzzzzz04', name: 'My Pick', about: '', tags: ['fun'] }, { id: CH1, name: 'Again', tags: [] }];
    const all = V.creatorList(shipped, own, ['UCzzzzzzzzzzzzzzzzzzzz03']);
    eq(all.map(c => c.name), ['Zed Builds', 'Studio', 'Alpha Farms', 'My Pick']);
    eq(all[2].tags, ['farming']);
    eq(all.map(c => [c.own, c.hidden]), [[false, false], [false, false], [false, true], [true, false]]);
    eq(V.filterCreators(all, {}).map(c => c.name), ['Studio', 'My Pick', 'Zed Builds']);
    eq(V.filterCreators(all, { tag: 'builds' }).map(c => c.name), ['Zed Builds']);
    eq(V.filterCreators(all, { tag: 'farming' }).map(c => c.name), []);
    eq(V.filterCreators(all, { hidden: true }).map(c => c.name), ['Alpha Farms']);
    eq(V.filterCreators(all, { tag: 'own' }).map(c => c.name), ['My Pick']);
    eq(V.filterCreators(all, { program: true }).map(c => c.name), ['Zed Builds']);
    eq(V.filterCreators(all, { q: 'made-up NEWS' }).map(c => c.name), ['Studio']);
    eq(V.creatorTagCounts(all), { builds: 1, endgame: 1, official: 1, news: 1, fun: 1 });
    return true;
  });

  T('Videos (plan 58): thumbnails are made from the video id on YouTube\'s picture server; channel pictures only from YouTube\'s channel picture server; initials when there is none', () => {
    eq(V.thumbUrl('Fixture0001'), 'https://i.ytimg.com/vi/Fixture0001/mqdefault.jpg');
    eq([V.thumbUrl('"><img'), V.thumbUrl(''), V.thumbUrl(null)], ['', '', '']);
    eq(V.iconUrl('https://yt3.ggpht.com/made-up=s88-c-k-c0x00ffffff-no-rj'), 'https://yt3.ggpht.com/made-up=s88-c-k-c0x00ffffff-no-rj');
    eq(V.iconUrl('https://yt3.googleusercontent.com/made-up=s88'), 'https://yt3.googleusercontent.com/made-up=s88');
    eq([V.iconUrl('http://yt3.ggpht.com/x'), V.iconUrl('https://elsewhere.example/x.jpg'), V.iconUrl('https://yt3.ggpht.com/x"><script>'), V.iconUrl(undefined)], ['', '', '', '']);
    eq(['Tactical Potato', 'MHBlacky', 'kyaii', 'H3dsh0t', 'Made-up (Creator)', '', '***'].map(V.initials), ['TP', 'MH', 'KY', 'H3', 'MC', '?', '?']);
    return true;
  });

  // ---------- Bug hunt 3 ----------
  T('Videos BH3-007: every own tag the helper keeps (up to 40) is offered, not only the first 12', () => {
    const own = Array.from({ length: 45 }, (_, i) => 'own-' + i);
    const all = V.allTags(own);
    eq(all.filter(t => t.own).length, 40);
    eq(all.some(t => t.id === 'own-12'), true);
    eq(V.cleanTags(own).length, 12);
    eq(V.cleanTags(own, 40).length, 40);
    return true;
  });

  T('Videos BH3-010: a listed creator the player also added is listed once, as listed, and the player\'s copy can be removed', () => {
    const all = V.creatorList([{ name: 'Listed', id: CH1, about: '', tags: ['builds'] }], [{ id: CH1, name: 'My copy', tags: ['fun'] }, { id: CH2, name: 'Mine', tags: [] }], []);
    eq(all.map(c => [c.name, c.own, !!c.alsoOwn]), [['Listed', false, true], ['Mine', true, false]]);
    return true;
  });

  T('Videos BH3-030: initials split names on spaces only and take whole letters (stylised Unicode letters are not cut in half)', () => {
    eq(V.initials('Made-up Builds Channel'), 'MB');
    eq(V.initials('\u{1D413}\u{1D41A}\u{1D41C} \u{1D40F}\u{1D428}\u{1D42D}'), '\u{1D413}\u{1D40F}');
    eq(V.initials('\u{1D413}\u{1D41A}\u{1D41C}'), '\u{1D413}\u{1D41A}');
    eq([V.initials('iFlynn'), V.initials('MrWarframe'), V.initials('x')], ['IF', 'MW', 'X']);
    return true;
  });

  T('Videos BH3-028: a filter left on something no longer offered is put back (a tag no shown creator has, "Yours" with none, "Hidden" with none hidden, a creator no longer followed)', () => {
    const all = V.creatorList([{ name: 'A', id: CH1, about: '', tags: ['builds'] }], [], []);
    eq(V.settleCreatorFilter(all, { tag: 'own', hidden: false, q: 'x' }), { tag: '', hidden: false, q: 'x' });
    eq(V.settleCreatorFilter(all, { tag: 'farming' }).tag, '');
    eq(V.settleCreatorFilter(all, { tag: 'builds' }).tag, 'builds');
    eq(V.settleCreatorFilter(all, { tag: '', hidden: true }).hidden, false);
    eq(V.settleVideoFilter([{ id: CH1, title: 'A' }], { creator: CH2, tag: 'news' }), { creator: '', tag: 'news' });
    eq(V.settleVideoFilter([{ id: CH1, title: 'A' }], { creator: CH1 }).creator, CH1);
    return true;
  });

  T('Videos BH3-029: a next check that is due or past reads "within a few minutes"; none reads nothing; a later one is left to the time', () => {
    eq([V.nextCheckSoon(NOW - DAY, NOW), V.nextCheckSoon(NOW + 60000, NOW), V.nextCheckSoon(0, NOW), V.nextCheckSoon(NOW + 3600000, NOW)], ['within a few minutes', 'within a few minutes', '', null]);
    return true;
  });

  T('Videos BH3-069: links read as the helper reads them: embed/videoseries is no video, a channel\'s uploads playlist is its channel, path words in any case, a bare id marked bare', () => {
    eq(V.parseLink('https://www.youtube.com/embed/videoseries?list=PLzzzzzzzz'), null);
    eq(V.parseLink('https://www.youtube-nocookie.com/embed/videoseries?list=UUzzzzzzzzzzzzzzzzzzzz01'), { kind: 'channel', id: CH1 });
    eq(V.parseLink('https://www.youtube.com/playlist?list=UUzzzzzzzzzzzzzzzzzzzz01'), { kind: 'channel', id: CH1 });
    eq(V.parseLink('https://www.youtube.com/WATCH?v=Fixture0001'), { kind: 'video', id: 'Fixture0001' });
    eq(V.parseLink('madeupuser1').bare, true);
    return true;
  });

  // (2026-12-18) The full list a page at a time, the page size setting, and one creator's videos.
  T('Videos pages (2026-12-18): the page size is 10, 25, 50 or 100 (25 for anything else); a page shows its slice, put back inside the list, with what is shown of how many', () => {
    eq([V.pageSize(10), V.pageSize('50'), V.pageSize(100), V.pageSize(7), V.pageSize('<b>'), V.pageSize(null), V.pageSize(undefined), V.DEFAULT_PAGE_SIZE], [10, 50, 100, 25, 25, 25, 25, 25]);
    const list = Array.from({ length: 60 }, (_, i) => i + 1);
    const p1 = V.pageOf(list, 1, 25), p2 = V.pageOf(list, 2, 25), p3 = V.pageOf(list, 3, 25);
    eq([p1.items.length, p1.items[0], p1.items[24], p1.page, p1.pages, p1.total, p1.from, p1.to], [25, 1, 25, 1, 3, 60, 1, 25]);
    eq([p2.items[0], p2.items[24], p2.from, p2.to], [26, 50, 26, 50]);
    eq([p3.items.length, p3.items[0], p3.items[9], p3.from, p3.to], [10, 51, 60, 51, 60]);
    eq([V.pageOf(list, 9, 25).page, V.pageOf(list, 0, 25).page, V.pageOf(list, -3, 25).page, V.pageOf(list, 'x', 25).page, V.pageOf(list, 2.7, 25).page], [3, 1, 1, 1, 2]);
    eq([V.pageOf(list, 1, 7).items.length, V.pageOf(list, 1, 100).pages, V.pageOf(list, 6, 10).items[9]], [25, 1, 60]);
    const none = V.pageOf([], 4, 25);
    eq([none.items, none.page, none.pages, none.total, none.from, none.to], [[], 1, 1, 0, 0, 0]);
    eq(V.pageOf(null, 1, 25).total, 0);
    return true;
  });

  T('Videos pages (2026-12-18): the pager shows the first and last page and two each side of the current one, with gaps between', () => {
    eq(V.pageNumbers(1, 1), [1]);
    eq(V.pageNumbers(1, 3), [1, 2, 3]);
    eq(V.pageNumbers(1, 10), [1, 2, 3, null, 10]);
    eq(V.pageNumbers(5, 10), [1, 2, 3, 4, 5, 6, 7, null, 10]);
    eq(V.pageNumbers(10, 10), [1, null, 8, 9, 10]);
    eq(V.pageNumbers(6, 12), [1, null, 4, 5, 6, 7, 8, null, 12]);
    eq(V.pageNumbers(99, 4), [1, 2, 3, 4]);
    eq(V.pageNumbers(0, 0), [1]);
    return true;
  });

  T('Videos creator page (2026-12-18): one creator\'s videos, newest first with their tags, none for no creator; what is said about older ones', () => {
    eq(V.creatorVideos(videos, store, CH1).map(v => v.id), ['Fixture0004', 'Fixture0003', 'Fixture0002', 'Fixture0001']);
    eq(V.creatorVideos(videos, store, CH2).map(v => [v.id, v.creator, v.tags]), [['Fixture0101', 'Made-up Studio Channel', ['de', 'news']]]);
    eq([V.creatorVideos(videos, store, '').length, V.creatorVideos(videos, store, 'UCzzzzzzzzzzzzzzzzzzzz77').length], [0, 0]);
    const n = (ch, key) => V.olderNote(ch, key);
    eq([n({ okAt: 1, older: 'more', count: 25 }, true).can, n({ okAt: 1, older: 'none', count: 1 }, true).can, n({ okAt: 1, older: 'full', count: 500 }, true).can, n({ okAt: 0, older: '' }, true).can, n({ okAt: 1, older: 'more' }, false).can], [true, false, false, false, false]);
    eq([/all of this channel's 1 public video\./.test(n({ okAt: 1, older: 'none', count: 1 }, true).text), /at most 500/.test(n({ okAt: 1, older: 'full' }, true).text),
      /YouTube key/.test(n({ okAt: 1, older: 'more' }, false).text), /not available/.test(n({ okAt: 0 }, true).text), /next 50/.test(n({ okAt: 1, older: 'more' }, true).text)], [true, true, true, true, true]);
    eq(n(null, true).can, false);
    return true;
  });

  T('Videos BH3-070: Digital Extremes\' channel has one name everywhere: the list of creators names it as the channel followed at first', () => {
    const x = new XMLHttpRequest(); x.open('GET', '../../app/data/creators.json', false); x.send();
    eq(JSON.parse(x.responseText).creators.find(c => c.official).name, 'Warframe (Digital Extremes)');
    return true;
  });
})(window.PantheonTest);
