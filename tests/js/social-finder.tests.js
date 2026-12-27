// Tests for the squad finder (app/js/engine/social-finder.js, social step 4, stage three): which search leads, what a
// Pantheon does next while it looks, asks, waits, checks and starts, what a leader takes and refuses, and what a
// friend's search may hold. Made-up players. The flow between made-up players is in feed-flow.node.js.
'use strict';

(function (T) {
  const F = window.PantheonSquadFinder, S = window.PantheonSquads, E = window.PantheonEnvelope;
  const NOW = Date.UTC(2026, 11, 25, 4, 0, 0), SEC = 1000, MIN = 60000;
  const key = n => (n + '-'.repeat(43)).slice(0, 43), ana = key('Ana'), bo = key('Bo'), cy = key('Cy');
  const search = (act, now) => F.start({ act: act || 'eidolon', bring: ['heal'], mins: 60, now: now || NOW }).f;
  // A search with its post up: { f, p }.
  const up = (id, now, act) => { const f = search(act, now), p = F.post(f, id, now || NOW); return { f: Object.assign({}, f, { post: id, posts: 1 }), p }; };
  const add = (x, who, name, now) => { const r = F.join(x.f, x.p, { id: who, name }, ['damage'], null, now || NOW); return { f: x.f, p: r.post, ok: r.ok }; };
  const next = (f, mine, me, posts, now) => F.step({ f, mine, me, posts: posts || [], now: now || NOW });

  T('finder: a search needs a known activity; at most two things brought; its post is a squad post an older Pantheon can read', () => {
    const f = F.start({ act: 'eidolon', bring: ['heal', 'heal', 'nope', 'buffs', 'damage'], mins: 7, now: NOW }).f, p = F.post(f, 'a', NOW);
    return !F.start({ act: 'nope', now: NOW }).ok && f.bring.join() === 'heal,buffs' && f.mins === 30 && p.what === 'Eidolon hunt' && p.slots === 3 && p.state === 'open' && p.find.act === 'eidolon'
      && S.expOf(p) === NOW + F.POST_MS && S.expOf(Object.assign({}, p, { find: Object.assign({}, p.find, { go: true }) })) === NOW + S.AFTER_MS;
  });

  T('finder: a friend\'s search is bounded: unknown activity is no search, other fields are dropped, lists are cut', () => {
    const p = F.post(search(), 'a', NOW), c = S.clean(Object.assign({}, p, { find: { act: 'eidolon', bring: ['heal', '<b>', 'buffs', 'damage'], mins: 999, roles: { ['x'.repeat(50)]: ['damage'] }, ready: 'soon', ok: [1, 'y'.repeat(50), 'a', 'b', 'c', 'd'], go: 'yes', evil: 1 } })).find;
    return c.bring.join() === 'heal,buffs' && c.mins === 30 && Object.keys(c.roles)[0].length === 11 && c.ready === 0 && c.ok.length === 4 && c.ok[0].length === 11 && c.go === false && !('evil' in c)
      && !S.clean(Object.assign({}, p, { find: { act: 'toString' } })).find && !S.clean(Object.assign({}, p, { find: [] })).find && !('find' in S.clean(S.newPost({ id: 'q', what: 'x', slots: 1, now: NOW }).post));
  });

  T('finder: the first search puts its post up; a later one asks it instead; another activity is left alone, "Anything" fits all', () => {
    const a = up('a', NOW), f = search();
    return next(f, null, bo).do === 'post' && (x => x.do === 'ask' && x.owner === ana && x.post === 'a')(next(f, null, bo, [{ id: ana, post: a.p }], NOW + MIN))
      && next(search('sortie'), null, bo, [{ id: ana, post: a.p }]).do === 'post' && next(search('anything'), null, bo, [{ id: ana, post: a.p }]).do === 'ask';
  });

  T('finder: of two posts one leads, the same seen from both sides: more players first, then the older; the other side asks after a minute when nobody asked', () => {
    const a = up('a', NOW), b = up('b', NOW + 5 * SEC), at = NOW + 10 * SEC;
    const bAsks = next(b.f, b.p, bo, [{ id: ana, post: a.p }], at).do, aWaits = next(a.f, a.p, ana, [{ id: bo, post: b.p }], at).do;
    const late = next(a.f, a.p, ana, [{ id: bo, post: b.p }], NOW + 66 * SEC).do;
    const b2 = add(b, cy, 'Cy'), aAsks = next(a.f, a.p, ana, [{ id: bo, post: b2.p }], at).do, bStays = next(b2.f, b2.p, bo, [{ id: ana, post: a.p }], NOW + 5 * MIN).do;
    return bAsks === 'ask' && aWaits === 'none' && late === 'ask' && aAsks === 'ask' && bStays === 'none';
  });

  T('finder: a leader takes no one while it asks another, during a ready check, or whom it went on without; two that ask each other settle on one', () => {
    const a = up('a', NOW), b = up('b', NOW + 5 * SEC), who = { id: bo, name: 'Bo' };
    const asking = Object.assign({}, a.f, { ask: { owner: cy, post: 'c', at: NOW } }), each = (x, o) => Object.assign({}, x.f, { ask: o });
    const older = F.join(each(a, { owner: bo, post: 'b', at: NOW }), a.p, who, [], b.p, NOW), younger = F.join(each(b, { owner: ana, post: 'a', at: NOW }), b.p, { id: ana, name: 'Ana' }, [], a.p, NOW);
    return !F.join(asking, a.p, who, [], b.p, NOW).ok && older.ok && older.drop && !younger.ok
      && !F.join(a.f, F.check(add(a, cy, 'Cy').p, NOW, ''), who, [], null, NOW).ok && !F.join(Object.assign({}, a.f, { no: [bo] }), a.p, who, [], null, NOW).ok && F.join(a.f, a.p, who, ['control'], null, NOW).post.find.roles[F.tagOf(bo)].join() === 'control';
  });

  T('finder: an ask ends in the squad, or is taken back when the post fills, closes, goes or stays silent for 90 seconds', () => {
    const a = up('a', NOW), f = Object.assign({}, search(), { ask: { owner: ana, post: 'a', at: NOW } }), see = (p, now) => next(f, null, bo, p ? [{ id: ana, post: p }] : [], now).do;
    return see(a.p) === 'none' && see(add(a, bo, 'Bo').p) === 'in' && see(S.close(a.p)) === 'unask' && see(S.cancel(a.p)) === 'unask' && see(null) === 'unask' && see(a.p, NOW + 91 * SEC) === 'unask'
      && next(Object.assign({}, f, { ask: null, skip: ['a'] }), null, bo, [{ id: ana, post: a.p }]).do === 'post' && next(Object.assign({}, f, { ask: null, just: 'a', skip: ['a'] }), null, bo, [{ id: ana, post: a.p }]).do === 'end';
  });

  T('finder: a full squad is checked; Ready counts once and only for its own check; all ready starts it', () => {
    let x = up('a', NOW); for (const [k, n] of [[bo, 'Bo'], [cy, 'Cy'], [key('Dee'), 'Dee']]) x = add(x, k, n);
    const full = next(x.f, x.p, ana).do; let p = F.check(x.p, NOW, '');
    const wait = next(x.f, p, ana).do, round = p.find.ready, old = F.ready(p, bo, round - 1);
    for (const k of [ana, bo, cy]) p = F.ready(p, k, round);
    const twice = F.ready(p, bo, round), three = next(x.f, p, ana).do;
    p = F.ready(p, key('Dee'), round);
    return full === 'check' && wait === 'none' && old === null && twice === null && three === 'none' && next(x.f, p, ana).do === 'go' && S.stateOf(p, NOW) === 'closed';
  });

  T('finder: who does not answer is left out and the rest look on; a leader who does not answer ends it', () => {
    let x = add(add(up('a', NOW), bo, 'Bo'), cy, 'Cy'), p = F.check(x.p, NOW, ana);
    p = F.ready(p, bo, p.find.ready);
    const end = p.find.ready + 1, late = next(x.f, p, ana, [], end), on = F.leave(p, late.out[0]).post, quiet = next(x.f, F.check(x.p, NOW, ''), ana, [], end);
    return late.do === 'late' && !late.stop && late.out.join() === F.tagOf(cy) && on.state === 'open' && on.find.ready === 0 && on.joined.map(j => j.name).join() === 'Bo' && quiet.stop === true;
  });

  T('finder: a member left out after a check they missed stops; left out otherwise they look on; a leader gone silent is left', () => {
    let x = add(up('a', NOW), bo, 'Bo'); const p = F.check(x.p, NOW, ana), round = p.find.ready, base = Object.assign({}, search(), { in: { owner: ana, post: 'a', round: 0, go: false } });
    const f = F.note(base, [{ id: ana, post: p }], bo), out = F.leave(p, bo).post, see = (g, q, now) => next(g, null, bo, q ? [{ id: ana, post: q }] : [], now);
    return f.in.round === round && see(f, out).stop === true && see(Object.assign({}, f, { said: round }), out).stop === false && see(base, out).stop === false && see(f, p, round + 61 * SEC).do === 'unask' && see(base, S.cancel(x.p)).do === 'lost'
      && F.note(base, [{ id: ana, post: out }], bo) === base;
  });

  T('finder: a search ends by itself after half an hour, with who is there if anyone is; it puts up at most five posts; a squad that stood ends quietly', () => {
    const a = up('a', NOW), end = NOW + 31 * MIN, b = add(a, bo, 'Bo'), go = Object.assign({}, b.p, { state: 'closed', find: Object.assign({}, b.p.find, { go: true }) });
    const done = Object.assign({}, b.f, { done: true }), member = Object.assign({}, search(), { in: { owner: ana, post: 'a', round: 1, go: true } });
    return next(a.f, a.p, ana, [], end).why === 'time' && next(b.f, b.p, ana, [], end).do === 'check' && next(Object.assign({}, a.f, { posts: 5 }), null, ana).why === 'often'
      && next(done, go, ana, [], NOW + 50 * MIN).do === 'none' && next(done, go, ana, [], NOW + 61 * MIN).do === 'end' && next(member, null, bo, [{ id: ana, post: go }], NOW + 61 * MIN).do === 'end' && next(member, null, bo, []).do === 'end'
      && next(F.stop(a.f, ''), null, ana).do === 'none';
  });

  T('finder: the leader stands first among the members, with what each brings and who is ready', () => {
    const x = add(up('a', NOW), bo, 'Bo'), p = F.ready(F.check(x.p, NOW, ana), bo, NOW + F.READY_MS), m = F.members(p, { id: ana, name: 'Ana' });
    return m.map(y => y.name + ':' + y.bring + ':' + y.lead + ':' + y.ready).join() === 'Ana:Healer:true:true,Bo:Damage:false:true';
  });

  T('finder: a search, asking to join with what you bring, and Ready are kinds Pantheon knows; a wrong shape is refused', () => {
    const rt = (k, d) => E.readContent(E.contentBytes(k, d)), p = F.post(search(), 'a', NOW);
    return rt('squad', p).ok && rt('squad', p).data.find.act === 'eidolon' && !rt('squad', Object.assign({}, p, { find: 'x' })).ok && rt('squad.join', { post: 'a', bring: ['heal'] }).data.bring[0] === 'heal' && !rt('squad.join', { post: 'a', bring: 'heal' }).ok
      && rt('squad.ready', { post: 'a', round: NOW }).ok && !rt('squad.ready', { post: 'a' }).ok && !rt('squad.ready', { post: '', round: 1 }).ok;
  });

  // ---- relic cracking (2026-12-25) ----
  const relic = (id, era, hard, relics, now) => { const f = F.start({ act: 'relics', bring: [], mins: 60, now: now || NOW, crack: { era, hard, relics } }).f, p = F.post(f, id, now || NOW); return { f: Object.assign({}, f, { post: id, posts: 1 }), p }; };
  const meet = (a, b) => next(b.f, null, bo, [{ id: ana, post: a.p }]).do === 'ask';
  T('finder, relics: two searches meet on the same era, the same difficulty and a relic both hold; relics not known match by the era', () => {
    const a = relic('a', 'Lith', false, ['Lith A1', 'Lith B2']);
    return !F.start({ act: 'relics', now: NOW }).ok && a.p.what === 'Cracking Lith relics' && relic('x', 'Axi', true, []).p.what === 'Cracking Axi relics, Steel Path'
      && meet(a, relic('b', 'Lith', false, ['lith b2 Relic'])) && !meet(a, relic('b', 'Lith', false, ['Lith C3'])) && !meet(a, relic('b', 'Lith', true, ['Lith A1'])) && !meet(a, relic('b', 'Meso', false, ['Meso A1']))
      && meet(a, relic('b', 'Lith', false, [])) && relic('b', 'Omnia', false, ['Lith A1', 'Axi A1', 'Requiem I']).f.crack.relics.join() === 'Lith A1,Axi A1' && relic('b', 'Requiem', false, ['Requiem I', 'Axi A1']).f.crack.relics.join() === 'Requiem I';
  });
  T('finder, relics: "Anything" joins a relic squad only when I hold one of its relics, or when that is not known', () => {
    const a = relic('a', 'Neo', false, ['Neo A1']), any = search('anything'), ask = hold => F.step({ f: any, mine: null, me: bo, posts: [{ id: ana, post: a.p }], hold, now: NOW }).do;
    return ask(() => ['Neo A1']) === 'ask' && ask(() => ['Neo B1']) === 'post' && ask(() => []) === 'post' && ask(() => null) === 'ask' && ask(undefined) === 'ask';
  });
  T('finder, relics: the leader\'s post names what everybody holds, so the next one matches all; someone with none is refused; who leaves frees it again', () => {
    const a = relic('a', 'Lith', false, ['Lith A1', 'Lith B2', 'Lith C3']), names = p => p.find.crack.relics.join();
    const j1 = F.join(a.f, a.p, { id: bo, name: 'Bo' }, [], null, NOW, ['Lith C3', 'Lith B2', 'Lith Z9']);
    const no = F.join(j1.f, j1.post, { id: cy, name: 'Cy' }, [], null, NOW, ['Lith A1']), j2 = F.join(j1.f, j1.post, { id: cy, name: 'Cy' }, [], null, NOW, ['Lith B2']);
    const left = F.leave(j2.post, bo, j2.f).post, un = F.join(a.f, a.p, { id: bo, name: 'Bo' }, [], null, NOW, undefined).post;
    return names(j1.post) === 'Lith B2,Lith C3' && !no.ok && names(j2.post) === 'Lith B2' && names(left) === 'Lith B2' && names(F.leave(left, cy, j2.f).post) === 'Lith A1,Lith B2,Lith C3'
      && !j2.post.find.crack.part && names(un) === 'Lith A1,Lith B2,Lith C3' && un.find.crack.part;
  });
  T('finder, relics: what a friend sends is bounded: an unknown era is no relic search, names are cut, doubles and other eras go', () => {
    const p = relic('a', 'Lith', false, ['Lith A1']).p, c = crack => S.clean(Object.assign({}, p, { find: Object.assign({}, p.find, { crack }) })).find.crack;
    const long = c({ era: 'Lith', hard: 1, relics: ['Lith A1', 'LITH a1', 7, 'Axi A1', 'Lith ' + 'x'.repeat(90)].concat(Array.from({ length: 900 }, (_, i) => 'Lith N' + i)), evil: 1 });
    const join = relics => E.readContent(E.contentBytes('squad.join', { post: 'a', relics })).ok;
    return c({ era: 'Toaster' }) === undefined && c('x') === undefined && long.hard === false && long.relics.length <= F.RELICS_MAX && long.relics[0] === 'Lith A1' && long.relics.every(r => r.length <= F.RELICS_MAX && /^lith/i.test(r)) && !('evil' in long)
      && join(['Lith A1']) && !join('Lith A1') && !join([1]) && !join(['x'.repeat(31)]) && !join(Array(201).fill('a'));
  });
  T('finder, relics: my relics of an era come with counts and what I need from them, the most wanted first; the open fissures of that kind, the longest first', () => {
    const data = { owned: [{ relic: 'Lith A1', ref: 'intact', n: 9 }, { relic: 'Lith B2', ref: 'intact', n: 1 }, { relic: 'Lith B2', ref: 'radiant', n: 2 }, { relic: 'Axi A1', ref: 'intact', n: 4 }], needs: ['Madeup Prime Barrel'] };
    const m = F.mineOf(data, 'Lith', r => (r === 'Lith B2' ? ['Madeup Prime Barrel', 'Forma'] : ['Forma']));
    const f = (tier, hard, to, from) => ({ tier, hard, to: NOW + to * MIN, from: NOW + (from || -5) * MIN, node: tier + to });
    const open = F.fissures([f('VoidT1', false, 10), f('VoidT1', false, 50), f('VoidT1', true, 60), f('VoidT2', false, 60), f('VoidT1', false, -1), f('VoidT1', false, 90, 5)], { era: 'Lith', hard: false }, NOW);
    return m.map(r => r.relic + r.n).join() === 'Lith B23,Lith A19' && m[0].need.join() === 'Madeup Prime Barrel' && m[0].refs.length === 2 && F.mineOf(data, 'Omnia', () => []).length === 3 && open.map(x => x.node).join() === 'VoidT150,VoidT110';
  });
})(window.PantheonTest);
