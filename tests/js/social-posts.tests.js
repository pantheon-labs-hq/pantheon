// Tests for posts (app/js/engine/social-posts.js, social step 4): writing, editing and deleting, the caps, what a
// friend's part is allowed to hold, and the feed's order and filters. Made-up players. The flow between made-up players
// over a made-up relay is in feed-flow.node.js.
'use strict';

(function (T) {
  const P = window.PantheonPosts, E = window.PantheonEnvelope;
  const NOW = Date.UTC(2026, 11, 25, 4, 0, 0), DAY = 24 * 3600 * 1000;
  const add = (list, id, text, now, tag) => P.add(list, { id, text, tag, now: now || NOW }).list;

  T('posts: a post needs words, at most 1,000 characters; text is tidied, line breaks stay, a made-up tag is none', () => {
    const r = P.add([], { id: 'a', text: '  My Saryn\u0000\r\n\r\n\r\n\r\nSpores \u202egnp.exe ', tag: 'build', now: NOW });
    return r.ok && r.post.text === 'My Saryn\n\nSpores  gnp.exe' && r.post.tag === 'build' && r.post.at === NOW && r.post.edited === 0
      && !P.add([], { id: 'a', text: ' \n ', now: NOW }).ok && !P.add([], { id: 'a', text: 'x'.repeat(1001), now: NOW }).ok
      && P.add([], { id: 'a', text: 'x'.repeat(1000), now: NOW }).ok && P.add([], { id: 'a', text: 'x', tag: 'spam', now: NOW }).post.tag === '';
  });

  T('posts: an edit keeps the time and marks it edited, the same words again do not; a delete takes only that post', () => {
    const list = add(add([], 'a', 'one', NOW), 'b', 'two', NOW + 5), e = P.edit(list, 'a', { text: 'one more', tag: 'riven', now: NOW + 9 });
    const a = e.list.find(p => p.id === 'a'), same = P.edit(list, 'a', { text: 'one', tag: '', now: NOW + 9 }).list.find(p => p.id === 'a');
    return e.ok && a.text === 'one more' && a.tag === 'riven' && a.at === NOW && a.edited === NOW + 9 && same.edited === 0
      && !P.edit(list, 'zz', { text: 'x', now: NOW }).ok && !P.edit(list, 'a', { text: '', now: NOW }).ok && P.remove(list, 'a').map(p => p.id).join() === 'b';
  });

  T('posts: only the newest 30, 24,000 characters in all and 180 days are kept; an empty list still makes a part', () => {
    let many = [], long = [];
    for (let i = 0; i < 40; i++) many = add(many, 'p' + i, 'post ' + i, NOW + i);
    for (let i = 0; i < 30; i++) long = add(long, 'l' + i, 'x'.repeat(1000), NOW + i);
    const old = add(add([], 'old', 'x', NOW - 181 * DAY), 'new', 'y', NOW);
    return many.length === 30 && many[0].id === 'p39' && many[29].id === 'p10' && long.length === 24 && old.map(p => p.id).join() === 'new'
      && P.part([], NOW).posts.length === 0 && P.part([], NOW).updated === NOW;
  });

  T('posts: a friend\'s part is bounded: wrong shapes, repeats and extra fields go, long text is cut, a date ahead counts as sent', () => {
    const c = P.clean({ updated: NOW - 10, posts: [{ id: 'a', text: 'hi\u202e', tag: 'x', at: NOW + 99 * DAY, edited: NOW + DAY, html: '<b>' }, { id: 'a', text: 'again', at: NOW }, { id: 'b', text: 'y'.repeat(5000), at: NOW - 50 },
      { id: 'c', text: {}, at: NOW }, { id: 'd', text: 'no time' }, null, 7, { id: 'e'.repeat(41), text: 'x', at: NOW }, { id: 'f', text: 'old', at: NOW - 200 * DAY }] }, NOW);
    return c.posts.map(p => p.id).join() === 'a,b' && c.posts[0].text === 'hi' && c.posts[0].tag === '' && c.posts[0].at === NOW - 10 && c.posts[0].edited === NOW - 10 && !('html' in c.posts[0])
      && c.posts[1].text.length === 1000 && P.clean(null, NOW) === null && P.clean({ posts: 'x' }, NOW) === null
      && P.clean({ updated: NOW, posts: [{ id: 'g', text: 'z'.repeat(999) + '\ud83d\ude00', at: NOW }] }, NOW).posts[0].text === 'z'.repeat(999);
  });

  T('posts: a friend\'s two PCs are joined newest first; a post on both shows once, as last edited; a broken list is left out', () => {
    const one = { updated: NOW, posts: [{ id: 'a', text: 'old words', at: NOW - 9 }, { id: 'b', text: 'b', at: NOW - 5 }] };
    const two = { updated: NOW, posts: [{ id: 'a', text: 'new words', at: NOW - 9, edited: NOW - 1 }, { id: 'c', text: 'c', at: NOW - 7 }] };
    const j = P.join([one, two, null, 'x'], NOW);
    return j.map(p => p.id).join() === 'b,c,a' && j[2].text === 'new words' && P.join([], NOW).length === 0;
  });

  T('posts: the envelope kind takes at most 30 posts and drops unknown fields', () => {
    const k = E.readContent(E.contentBytes('posts', { posts: [], updated: NOW, extra: 1 })), bad = E.readContent(E.contentBytes('posts', { posts: Array(31).fill({}), updated: NOW }));
    return k.ok && k.known && !('extra' in k.data) && !bad.ok;
  });

  T('posts: the feed is newest first, mine and friends\' and squads together; filters show squads, mine, or one kind', () => {
    const o = { mine: add([], 'm', 'mine', NOW + 2, 'build'), friends: [{ id: 'A', name: 'Ana', data: P.clean({ updated: NOW + 9, posts: [{ id: 'a1', text: 'x', at: NOW + 1 }, { id: 'a2', text: 'y', tag: 'build', at: NOW + 3 }] }, NOW + 9) }],
      squads: [{ id: 'B', name: 'Bo', post: { id: 's', made: NOW + 2.5, at: NOW + DAY }, state: 'open' }] };
    const ids = show => P.timeline(Object.assign({ show }, o)).map(x => x.post.id).join();
    const s = P.timeline(Object.assign({ show: 'squads' }, o))[0];
    return ids('all') === 'a2,s,m,a1' && ids('squads') === 's' && ids('mine') === 'm' && ids('build') === 'a2,m' && ids('riven') === '' && s.id === 'B' && s.state === 'open' && P.timeline({}).length === 0;
  });
})(window.PantheonTest);
