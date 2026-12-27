// Tests for comments and reactions (app/js/engine/social-threads.js): the caps, who may take what away, what goes to
// friends, and what a friend's post may hold. Made-up keys. The flow between made-up players is in feed-flow.node.js.
'use strict';

(function (T) {
  const H = window.PantheonThreads, P = window.PantheonPosts, E = window.PantheonEnvelope;
  const NOW = Date.UTC(2026, 11, 25, 5, 0, 0), key = c => c.repeat(43), A = key('A'), B = key('B');
  const mine = () => P.add([], { id: 'p', text: 'post', now: NOW }).list;
  const say = (list, id, from, text, at) => H.comment(list, 'p', { id, from, name: 'N', text: text || id, at: at || NOW });

  T('comments: words are needed, at most 500 characters; the same id again, a closed or missing post, a bad key change nothing', () => {
    const l = say(mine(), 'c', A);
    return l[0].comments.length === 1 && say(l, 'c', B) === null && say(mine(), 'c', A, ' \n') === null && say(mine(), 'c', A, 'x'.repeat(501)) === null && !!say(mine(), 'c', A, 'x'.repeat(500))
      && say(mine(), 'c', 'short') === null && say(H.setClosed(mine(), 'p', true), 'c', A) === null && H.comment(mine(), 'zz', { id: 'c', from: A, text: 'x', at: NOW }) === null;
  });
  T('comments: one friend has at most 10 on a post, and pushes out only their own; a post has at most 40', () => {
    let l = say(mine(), 'b', B);
    for (let i = 0; i < 15; i++) l = say(l, 'a' + i, A);
    const ids = l[0].comments.map(c => c.id);
    for (const k of 'CDEFG') for (let i = 0; i < 10; i++) l = say(l, k + i, key(k));
    return ids.length === 11 && ids[0] === 'b' && ids[1] === 'a5' && l[0].comments.length === 40;
  });
  T('comments: only their writer or the post\'s writer deletes one', () => {
    const l = say(mine(), 'c', A);
    return H.uncomment(l, 'p', 'c', B) === null && H.uncomment(l, 'p', 'c', A)[0].comments.length === 0 && H.uncomment(l, 'p', 'c', '')[0].comments.length === 0;
  });
  T('reactions: one each, changed or taken back; a made-up kind changes nothing', () => {
    let l = H.react(H.react(mine(), 'p', A, 'gg'), 'p', B, 'gg');
    const two = H.count(l[0].reacts); l = H.react(l, 'p', A, 'fire');
    return two.gg === 2 && JSON.stringify(H.count(l[0].reacts)) === '{"fire":1,"gg":1}' && H.react(l, 'p', A, 'fire') === null && H.react(l, 'p', A, '__proto__') === null && !(A in H.react(l, 'p', A, '')[0].reacts);
  });
  T('comments: friends get counts and never who reacted; those of a key no longer shown stay behind; the oldest go past the size', () => {
    let l = H.react(say(say(mine(), 'a', A), 'b', B), 'p', A, 'gg');
    const all = P.part(l, NOW, () => true).posts[0], some = P.part(l, NOW, k => k === B).posts[0];
    l = mine(); for (let i = 0; i < 40; i++) l = say(l, 'c' + i, key('ABCDE'[i % 5]), 'x'.repeat(500), NOW + i);
    const big = P.part(l, NOW, () => true).posts[0].comments;
    return !JSON.stringify(all.reacts).includes(A) && all.reacts.gg === 1 && some.comments.length === 1 && !some.reacts && big.length === 20 && big[big.length - 1].id === 'c39' && !P.part(l, NOW).posts[0].comments;
  });
  T('comments: a friend\'s post is bounded: bad shapes, repeats, made-up reactions and extra fields go, times and texts are cut', () => {
    const c = P.clean({ updated: NOW, posts: [{ id: 'p', text: 'x', at: NOW, closed: 'yes', reacts: { gg: 1e9, evil: 5, nice: -1 }, comments: [{ id: 'a', from: A, name: 'n'.repeat(99), text: 'y'.repeat(900), at: NOW + 1e9, html: 1 },
      { id: 'a', from: A, text: 'again', at: NOW }, { id: 'b', from: '<b>', text: 'x', at: NOW }, null, { id: 'd', from: B, text: 'undated' }].concat(Array(200).fill(0)) }] }, NOW).posts[0];
    return c.comments.length === 1 && c.comments[0].text.length === 500 && c.comments[0].name.length === 40 && c.comments[0].at === NOW && !('html' in c.comments[0]) && JSON.stringify(c.reacts) === '{"gg":9999}' && !('closed' in c);
  });
  T('comments: mine shows as on its way until passed on; deleted by the other side it does not come back; taken back it is hidden', () => {
    let s = H.sayComment(null, { id: 'm', post: 'p', text: 'hi', at: NOW });
    const wait = H.shown({ id: 'p' }, s, A), there = { id: 'p', comments: [{ id: 'm', from: A, name: 'N', text: 'hi', at: NOW }] };
    s = H.saySeen(s, [there]);
    return wait.length === 1 && wait[0].waiting && H.shown(there, s, A).length === 1 && !H.shown(there, s, A)[0].waiting && H.shown({ id: 'p' }, s, A).length === 0 && H.saySeen(s, [there]) === null
      && H.shown(there, H.sayGone(s, 'm', 'p'), A).length === 0 && H.shown(there, s, A, k => k === A).length === 0;
  });
  T('comments: the envelope kinds take a comment, its removal and a reaction, and nothing larger', () => {
    const ok = (k, d) => E.readContent(E.contentBytes(k, d)).ok;
    return ok('post.comment', { post: 'p', id: 'c', text: 'x' }) && ok('post.comment', { post: 'p', id: 'c', remove: true }) && !ok('post.comment', { post: 'p', id: 'c' }) && !ok('post.comment', { post: 'p', id: 'c', text: 'x'.repeat(501) })
      && ok('post.react', { post: 'p', kind: '' }) && !ok('post.react', { post: '', kind: 'gg' });
  });
})(window.PantheonTest);
