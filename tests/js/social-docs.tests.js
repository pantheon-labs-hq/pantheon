// Tests for shared group documents (app/js/engine/social-docs.js, pieces 13 and 14): two made-up members editing a
// squad plan offline end with the same plan after swapping updates in any order; a snapshot plus later updates equals
// all the updates; an update that needs an earlier one waits and is caught up by a diff; only the owner changes who is
// in a group, and a removed member's role and answer stop counting; a group goal's progress from made-up arsenals and
// goal help; the reminder, the invite line. Made-up ids and names only.
'use strict';

(function (T) {
  const D = window.PantheonDocs;
  const OWN = 'owner-made-up', ANA = 'member-ana', BO = 'member-bo', CY = 'member-cy';
  const seq = n => b => { for (let i = 0; i < b.length; i++) b[i] = (n + i * 7) & 255; };
  const meta = () => D.makeMeta('plan', 'Friday Eidolons', OWN, [ANA, BO], 1000, seq(3));
  const same = (a, b) => JSON.stringify(D.planView(a)) === JSON.stringify(D.planView(b));

  T('docs: two members edit a plan offline; swapping updates in either order gives both the same plan', () => {
    const a = D.open(), b = D.open();
    const ua = [D.planSet(a, 'title', 'Eidolon hunt'), D.planRole(a, 'r1', { role: 'Volt', who: ANA, brings: 'Shield build' }), D.planRsvp(a, ANA, 'yes')];
    const ub = [D.planSet(b, 'mission', 'Plains of Eidolon'), D.planRole(b, 'r1', { brings: 'Eclipse build' }), D.planRole(b, 'r2', { role: 'Harrow' }), D.planRsvp(b, BO, 'maybe')];
    ub.slice().reverse().forEach(u => D.apply(a, u));
    ua.forEach(u => D.apply(b, u));
    const v = D.planView(a);
    return ua.every(Boolean) && ub.every(Boolean) && same(a, b) && v.title === 'Eidolon hunt' && v.mission === 'Plains of Eidolon'
      && v.roles.length === 2 && v.roles[0].role === 'Volt' && v.roles[0].who === ANA && v.rsvp[ANA] === 'yes' && v.rsvp[BO] === 'maybe' && D.planSet(a, 'title', 'Eidolon hunt') === null;
  });

  T('docs: a snapshot plus the updates after it equals all the updates; edits merged into one update give the same; the 50th update goes as a snapshot', () => {
    const a = D.open(), all = [];
    for (let i = 0; i < 30; i++) all.push(D.planSet(a, 'notes', 'note ' + i));
    const snap = D.stateOf(a), later = [];
    for (let i = 0; i < 5; i++) later.push(D.planRole(a, 'r' + i, { role: 'Role ' + i }));
    const fromAll = D.open(); all.concat(later).forEach(u => D.apply(fromAll, u));
    const fromSnap = D.open(snap); later.forEach(u => D.apply(fromSnap, u));
    const merged = later.reduce((m, u) => D.merge(m, u), ''), fromMerged = D.open(snap); D.apply(fromMerged, merged);
    return same(fromAll, fromSnap) && same(fromSnap, a) && same(fromMerged, a) && !D.snapshotDue(0) && !D.snapshotDue(49) && D.snapshotDue(50) && D.snapshotDue(100);
  });

  T('docs: an update that needs an earlier one waits; the diff from the waiting copy\'s state vector catches it up', () => {
    const a = D.open(), u1 = D.planSet(a, 'title', 'One'), u2 = D.planSet(a, 'title', 'Two');
    const b = D.open(), r = D.apply(b, u2), waiting = r.waiting && D.planView(b).title === '';
    const fix = D.apply(b, D.diff(a, D.vectorOf(b)));
    return !!u1 && waiting && fix.ok && !fix.waiting && D.planView(b).title === 'Two' && !D.apply(b, 'not base64!').ok;
  });

  T('docs: only the owner changes who is in a group, each change newer; a removed member\'s role and answer stop counting', () => {
    const m = meta(), doc = D.open();
    D.planRole(doc, 'r1', { role: 'Wisp', who: BO }); D.planRsvp(doc, BO, 'yes'); D.planRsvp(doc, ANA, 'no');
    const without = D.withMembers(m, m.members.filter(x => x !== BO));
    const byMember = D.takeMeta(m, without, ANA), byOwner = D.takeMeta(m, without, OWN), older = D.takeMeta(byOwner, m, OWN);
    const v = D.planView(doc, byOwner), c = D.rsvpCounts(v, byOwner);
    return m.members.join() === [OWN, ANA, BO].join() && m.id.length === 22 && byMember === null && byOwner.v === 2 && older === null
      && !D.isMember(byOwner, BO) && v.roles[0].who === '' && !('member-bo' in v.rsvp) && c.no === 1 && c.none === 1 && c.yes === 0
      && D.cleanMeta(Object.assign({}, m, { members: Array.from({ length: 13 }, (_, i) => 'm' + i) })) === null;
  });

  T('docs: a group goal\'s progress comes from what members share: owns it, building it (parts missing), lacks it, nothing shared', () => {
    const g = D.makeMeta('goals', 'Lavos for all', OWN, [ANA, BO, CY], 1000, seq(9)), doc = D.open();
    D.goalSet(doc, 'title', 'Everyone gets Lavos');
    D.goalTarget(doc, 't1', { item: '/Lotus/MadeUp/Lavos', name: 'Lavos', who: 'all' });
    D.goalTarget(doc, 't2', { item: '/Lotus/MadeUp/Nautilus', name: 'Nautilus', who: [ANA, 'not-a-member'] });
    const members = [
      { id: OWN, name: 'Me', owns: it => it === '/Lotus/MadeUp/Lavos' },
      { id: ANA, name: 'Ana', owns: () => false, goals: { goals: [{ item: 'Lavos', n: 1, missing: [{ part: 'Lavos Neuroptics', n: 1 }, { part: 'Lavos Systems', n: 1 }] }] } },
      { id: BO, name: 'Bo', owns: () => false },
      { id: CY, name: 'Cy', owns: () => null }];
    const [lavos, naut] = D.progress(D.goalView(doc), g, members);
    const st = lavos.rows.map(r => r.state).join();
    return st === 'has,building,lacks,unknown' && lavos.have === 1 && lavos.of === 4 && lavos.rows[1].missing === 2 && lavos.rows[1].parts.includes('Lavos Systems')
      && naut.of === 1 && naut.rows[0].id === ANA && naut.rows[0].state === 'lacks' && D.goalView(doc).title === 'Everyone gets Lavos';
  });

  T('docs: the reminder is due once from 10 minutes before; a plan 12 hours past is over; the invite line names open roles', () => {
    const doc = D.open(), at = Date.UTC(2030, 0, 4, 20, 0);
    D.planSet(doc, 'title', 'Profit-Taker'); D.planSet(doc, 'mission', 'Orb Vallis'); D.planSet(doc, 'when', at);
    D.planRole(doc, 'r1', { role: 'Chroma', who: ANA }); D.planRole(doc, 'r2', { role: 'Wisp' });
    const v = D.planView(doc);
    return !D.reminderDue(v, at - 11 * 60000, 0) && D.reminderDue(v, at - 9 * 60000, 0) && !D.reminderDue(v, at - 9 * 60000, at) && !D.reminderDue(v, at + 1, 0)
      && !D.planOver(v, at + 3600000) && D.planOver(v, at + 13 * 3600000)
      && D.inviteLine(v, 'Fri 20:00') === 'Profit-Taker - Orb Vallis - Fri 20:00 - need: Wisp';
  });

  T('docs: a kept group is cleaned: a bad id, kind or state is refused or dropped; a plan has at most 8 roles', () => {
    const m = meta(), doc = D.open();
    for (let i = 0; i < 8; i++) D.planRole(doc, 'r' + i, { role: 'R' + i });
    let ninth = '';
    try { D.planRole(doc, 'r9', { role: 'One too many' }); } catch (e) { ninth = e.message; }
    const kept = D.cleanKept({ meta: m, state: D.stateOf(doc), sent: 3 });
    return /at most 8/.test(ninth) && D.planView(doc).roles.length === 8 && kept.sent === 3 && D.planView(D.open(kept.state)).roles.length === 8
      && D.cleanKept({ meta: Object.assign({}, m, { kind: 'chat' }) }) === null && D.cleanKept({ meta: m, state: '%%' }).state === '';
  });

  T('docs: a plan\'s title, notes and roles are shown without characters that turn the reading direction', () => {
    const d = D.open(), bad = 'Mot\u202e\u2066x\u200f';
    D.planSet(d, 'title', bad); D.planSet(d, 'notes', bad); D.planRole(d, 'r1', { role: bad });
    const v = D.planView(d);
    return v.title.startsWith('Mot') && !/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(JSON.stringify(v));
  });
})(window.PantheonTest);
