// Tests for squad posts (app/js/engine/social-squads.js, social step 3, piece 10): a post's checks, joining fills the
// slots and the post is full, a late "I'm in" is refused, leaving frees a place, close, cancel and the end an hour after
// its time, where a friend stands, and the /invite lines. Made-up players. The flow between made-up players over a
// made-up relay is in requests-flow.node.js.
'use strict';

(function (T) {
  const S = window.PantheonSquads, E = window.PantheonEnvelope;
  const NOW = Date.UTC(2026, 11, 20, 18, 0, 0), MIN = 60000;
  const post = o => S.newPost(Object.assign({ id: 'p1', what: 'Axi A1 radshare', relic: 'Axi A1', slots: 2, at: 0, note: 'radiant only', now: NOW }, o));
  const ana = { id: 'AnaAnaAnaAna-key', name: 'Ana' }, kai = { id: 'KaiKaiKaiKai-key', name: 'Kai' }, oto = { id: 'OtoOtoOtoOto-key', name: 'Oto' };

  T('squads: a post needs what and 1 to 3 slots, starts now or within a week; text is cleaned', () => {
    const p = post({ note: 'radiant\u0000  only', what: '  Axi A1   radshare ' });
    return p.ok && p.post.at === NOW && p.post.state === 'open' && p.post.joined.length === 0 && p.post.what === 'Axi A1 radshare' && p.post.note === 'radiant only'
      && !post({ what: ' ' }).ok && !post({ slots: 0 }).ok && !post({ slots: 4 }).ok && !post({ at: NOW - 10 * MIN }).ok && !post({ at: NOW + 8 * 24 * 60 * MIN }).ok
      && post({ at: NOW + 60 * MIN }).post.at === NOW + 60 * MIN && S.expOf(p.post) === NOW + 60 * MIN;
  });

  T('squads: joining fills the slots and the post is full; a late or second "I\'m in" is refused; leaving frees a place', () => {
    let p = post({}).post;
    const a = S.join(p, ana, NOW); p = a.post;
    const again = S.join(p, ana, NOW);
    const k = S.join(p, kai, NOW + MIN); p = k.post;
    const late = S.join(p, oto, NOW + 2 * MIN);
    const out = S.leave(p, ana.id), back = S.join(out.post, oto, NOW + 3 * MIN);
    return a.ok && !again.ok && again.why === 'already' && k.ok && S.stateOf(p, NOW) === 'full' && S.free(p) === 0 && !late.ok && late.why === 'full'
      && out.ok && S.stateOf(out.post, NOW) === 'open' && back.ok && back.post.joined.map(j => j.name).join() === 'Kai,Oto' && !S.leave(p, oto.id).ok;
  });

  T('squads: closed, cancelled and ended posts take nobody; the end is an hour after its time', () => {
    const p = post({}).post;
    return S.join(S.close(p), ana, NOW).why === 'closed' && S.join(S.cancel(p), ana, NOW).why === 'cancelled'
      && S.join(p, ana, NOW + 61 * MIN).why === 'expired' && S.stateOf(p, NOW + 60 * MIN) === 'open' && S.stateOf(S.cancel(p), NOW + 99 * 60 * MIN) === 'cancelled'
      && S.stateOf(null, NOW) === 'expired';
  });

  T('squads: where I stand on a friend\'s post, and the poster\'s /invite lines', () => {
    let p = post({ slots: 1 }).post;
    const before = S.mine(p, kai.id, 0, NOW), asked = S.mine(p, kai.id, NOW, NOW);
    p = S.join(p, ana, NOW).post;
    return before === null && asked === 'asked' && S.mine(p, ana.id, 0, NOW) === 'in' && S.mine(p, kai.id, NOW, NOW) === 'late'
      && S.invites(S.join(post({ slots: 3 }).post, { id: 'x', name: 'Two Words' }, NOW).post).length === 0 && S.invites(p).join() === '/invite Ana';
  });

  T('squads: a friend\'s post as it came is cleaned; the squad and squad.join kinds check their fields', () => {
    const p = S.join(post({}).post, ana, NOW).post;
    const c = S.clean(Object.assign({}, p, { joined: p.joined.concat([{ tag: '', name: 'x' }, { tag: 'b', name: 'B' }, { tag: 'c', name: 'C' }]), extra: 1 }));
    const k = E.readContent(E.contentBytes('squad', Object.assign({ extra: 1 }, p))), bad = E.readContent(E.contentBytes('squad', Object.assign({}, p, { slots: 9 })));
    const j = E.readContent(E.contentBytes('squad.join', { post: 'p1' })), jl = E.readContent(E.contentBytes('squad.join', { post: 'p1', leave: true })), jb = E.readContent(E.contentBytes('squad.join', { post: 'p1', leave: 'x' }));
    return c.joined.length === 3 && !('extra' in c) && S.clean(Object.assign({}, p, { state: 'weird' })) === null && S.clean({}) === null
      && k.ok && k.known && !('extra' in k.data) && !bad.ok && j.ok && jl.ok && jl.data.leave === true && !jb.ok;
  });
})(window.PantheonTest);
