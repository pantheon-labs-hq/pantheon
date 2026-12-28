// Pantheon engine: shared documents for groups of friends (social step 3, pieces 13 and 14; plan 60-social/25 sections
// 6 and 7). Asked by the lead on 2026-12-20: "Build piece 13 (group goals) and piece 14 (squad planner) with Yjs".
// A group is a name, an owner and a list of members (the owner's friends); it holds one document, kept as a Yjs CRDT
// (app/js/vendor/yjs.js, window.Y) so every member can edit it offline and all copies end the same whatever order the
// edits arrive in. Two kinds:
//   goals: a group goal { title, due, targets: [{ id, item, name, who: 'all' | [member ids] }] }; each member's progress
//          is worked out on each PC from what they share (their arsenal file, their goal help), never typed.
//   plan:  a squad plan { title, when, mission, notes, roles: [{ id, role, who, brings }], rsvp: { member id: yes | no |
//          maybe } }, with a reminder 10 minutes before.
// How it travels (groups.js): each edit is a Yjs update sealed to each member who is my friend, and a member passes an
// update that changed their copy on to their other friends in the group (Yjs updates merge any number of times), so
// the group stays friends-only. The owner, a friend of every member, joins them all. Every 50th update goes out as a
// snapshot (the whole state) so a member who missed some catches up from one piece. A member removed by the owner gets
// no further updates; mail about a group is only taken from its current members. This replaces the plan's group scope
// key: pairwise sealing gives the same "a removed member can't read new updates" without a key to rotate.
// Pure: no page; needs global.Y.
'use strict';

(function (global) {
  const LIMITS = { GROUPS: 20, MEMBERS: 12, NAME: 40, TITLE: 60, MISSION: 60, NOTES: 500, ROLES: 8, ROLE: 30, BRINGS: 80, TARGETS: 20, ITEM: 200,
    STATE_BYTES: 96 * 1024, UPDATE_BYTES: 96 * 1024 };
  const KINDS = ['goals', 'plan'], RSVP = ['yes', 'maybe', 'no'];
  const SNAPSHOT_EVERY = 50, REMIND_MS = 10 * 60 * 1000, PLAN_KEEP_MS = 12 * 3600 * 1000;
  const str = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const text = (s, max) => (typeof s === 'string' ? s.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max) : '');
  const n0 = v => Math.max(0, Math.floor(Number(v) || 0));
  const Y = () => {
    if (!global.Y || typeof global.Y.Doc !== 'function') throw new Error('The shared-document library did not load.');
    return global.Y;
  };

  // ---- bytes as base64url text (the envelopes carry text) ----
  function toB64u(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64u(t) {
    if (typeof t !== 'string' || !/^[A-Za-z0-9_-]*$/.test(t)) return null;
    try {
      const s = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((t.length + 3) % 4));
      const out = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
      return out;
    } catch (e) { return null; }
  }
  function newId(random) {
    const b = new Uint8Array(16);
    if (random) random(b); else global.crypto.getRandomValues(b);
    return toB64u(b);
  }

  // ---- the group: who is in it (kept outside the CRDT; only the owner changes it) ----
  // { id, kind, name, owner, members: [identity ids, the owner first], v (raised by each change), made }.
  function cleanMeta(d) {
    if (!d || typeof d !== 'object') return null;
    const id = typeof d.id === 'string' && /^[A-Za-z0-9_-]{22}$/.test(d.id) ? d.id : '';
    const owner = typeof d.owner === 'string' && d.owner.length <= 64 ? d.owner : '';
    const members = [];
    for (const m of [owner].concat(Array.isArray(d.members) ? d.members : [])) if (typeof m === 'string' && m && m.length <= 64 && !members.includes(m)) members.push(m);
    if (!id || !owner || !KINDS.includes(d.kind) || members.length > LIMITS.MEMBERS) return null;
    return { id, kind: d.kind, name: str(d.name, LIMITS.NAME) || (d.kind === 'plan' ? 'Squad plan' : 'Group goal'), owner, members, v: Math.max(1, n0(d.v)), made: n0(d.made) };
  }
  function makeMeta(kind, name, owner, members, now, random) {
    return cleanMeta({ id: newId(random), kind, name, owner, members, v: 1, made: now });
  }
  // A newer list from the owner replaces the one kept; anything else is refused. Returns the meta to keep, or null.
  function takeMeta(kept, incoming, from) {
    const m = cleanMeta(incoming);
    if (!m || from !== m.owner) return null;
    if (kept && (kept.owner !== m.owner || kept.kind !== m.kind || m.v <= kept.v)) return null;
    return m;
  }
  const isMember = (meta, id) => !!meta && meta.members.includes(id);
  function withMembers(meta, members) { return cleanMeta(Object.assign({}, meta, { members, v: meta.v + 1 })); }

  // ---- the document ----
  function open(state) {
    const doc = new (Y().Doc)({ gc: true });
    const bytes = typeof state === 'string' ? fromB64u(state) : state;
    if (bytes && bytes.length) Y().applyUpdate(doc, bytes, 'load');
    return doc;
  }
  const stateOf = doc => toB64u(Y().encodeStateAsUpdate(doc));
  const vectorOf = doc => toB64u(Y().encodeStateVector(doc));
  // An edit: fn(doc) runs in one transaction; returns the update it made (bytes) or null when nothing changed.
  function edit(doc, fn) {
    let out = null;
    const take = (u, origin) => { if (origin === 'local') out = out ? Y().mergeUpdates([out, u]) : u; };
    doc.on('update', take);
    try { doc.transact(() => fn(doc), 'local'); } finally { doc.off('update', take); }
    return out;
  }
  // An update from someone: { ok, changed, waiting } (waiting: it needs earlier updates not here yet).
  function apply(doc, update) {
    const bytes = typeof update === 'string' ? fromB64u(update) : update;
    if (!bytes || !bytes.length || bytes.length > LIMITS.UPDATE_BYTES) return { ok: false, changed: false, waiting: false };
    const before = toB64u(Y().encodeStateVector(doc)), pendingBefore = !!doc.store.pendingStructs;
    try { Y().applyUpdate(doc, bytes, 'remote'); } catch (e) { return { ok: false, changed: false, waiting: false }; }
    const changed = toB64u(Y().encodeStateVector(doc)) !== before || (!!doc.store.pendingStructs !== pendingBefore) || !!doc.store.pendingDs;
    return { ok: true, changed, waiting: !!doc.store.pendingStructs };
  }
  // What someone whose copy is at state vector sv lacks (bytes).
  function diff(doc, sv) {
    const v = typeof sv === 'string' ? fromB64u(sv) : sv;
    return Y().encodeStateAsUpdate(doc, v && v.length ? v : undefined);
  }
  // Edits not sent yet, merged into one update (base64url text): pending plus the new update's bytes (or its text).
  function merge(pending, update) {
    if (typeof update === 'string') { if (!update) return pending || ''; update = fromB64u(update); }
    const a = typeof pending === 'string' && pending ? fromB64u(pending) : null;
    return toB64u(a && a.length ? Y().mergeUpdates([a, update]) : update);
  }
  // Whether the next update I send is a snapshot (every 50th).
  const snapshotDue = sent => n0(sent) > 0 && n0(sent) % SNAPSHOT_EVERY === 0;

  // ---- piece 14: the squad plan ----
  const planMap = doc => doc.getMap('plan');
  const PLAN_FIELDS = { title: v => str(v, LIMITS.TITLE), mission: v => str(v, LIMITS.MISSION), notes: v => text(v, LIMITS.NOTES), when: v => n0(v) };
  function planSet(doc, field, value) {
    if (!PLAN_FIELDS[field]) throw new Error('Not a field of a plan: ' + field);
    const v = PLAN_FIELDS[field](value);
    return edit(doc, d => { if (planMap(d).get(field) !== v) planMap(d).set(field, v); });
  }
  // Roles and answers are top-level maps: two members creating a nested map at once would lose one of them. Each role
  // field is its own key ("<role id>|role", "|who", "|brings"), so two members changing different fields of one role
  // both keep their change.
  const ROLE_FIELDS = { role: v => str(v, LIMITS.ROLE), who: v => str(v, 64), brings: v => str(v, LIMITS.BRINGS) };
  const rolesOf = doc => doc.getMap('roles'), rsvpOf = doc => doc.getMap('rsvp');
  function roleIds(roles) {
    const ids = new Set();
    roles.forEach((v, k) => { const i = k.indexOf('|'); if (i > 0) ids.add(k.slice(0, i)); });
    return ids;
  }
  // A role: { role, who (a member id or ''), brings (what they bring: a build or loadout, in words) }; fields left
  // out stay as they are.
  function planRole(doc, roleId, r) {
    const id = str(roleId, 24).replace(/\|/g, '');
    if (!id) throw new Error('A role needs an id.');
    return edit(doc, d => {
      const roles = rolesOf(d), ids = roleIds(roles);
      if (!ids.has(id) && ids.size >= LIMITS.ROLES) throw new Error('A plan has at most ' + LIMITS.ROLES + ' roles.');
      const given = Object.keys(ROLE_FIELDS).filter(f => r[f] !== undefined);
      if (!given.length) given.push('role');   // a new role with nothing in it yet still exists (a blank name)
      for (const f of given) { const v = ROLE_FIELDS[f](r[f]); if (roles.get(id + '|' + f) !== v) roles.set(id + '|' + f, v); }
    });
  }
  const planRoleDrop = (doc, roleId) => edit(doc, d => { const roles = rolesOf(d); for (const f of Object.keys(ROLE_FIELDS)) if (roles.has(roleId + '|' + f)) roles.delete(roleId + '|' + f); });
  function planRsvp(doc, memberId, answer) {
    if (answer !== null && !RSVP.includes(answer)) throw new Error('Answer yes, maybe or no.');
    return edit(doc, d => {
      const rsvp = rsvpOf(d);
      if (answer === null) { if (rsvp.has(memberId)) rsvp.delete(memberId); } else if (rsvp.get(memberId) !== answer) rsvp.set(memberId, answer);
    });
  }
  // The plan as plain data; only members' roles and answers count (a removed member's are left out).
  function planView(doc, meta) {
    const p = planMap(doc), ok = id => !meta || isMember(meta, id);
    const roles = [], rsvp = {}, rm = rolesOf(doc), get = (id, f) => ROLE_FIELDS[f](rm.get(id + '|' + f));
    for (const id of roleIds(rm)) { const who = get(id, 'who'); roles.push({ id, role: get(id, 'role'), who: who && ok(who) ? who : '', brings: get(id, 'brings') }); }
    const answers = [];
    rsvpOf(doc).forEach((a, id) => { if (RSVP.includes(a) && ok(id)) answers.push([id, a]); });
    for (const [id, a] of answers.sort((x, y) => x[0].localeCompare(y[0]))) rsvp[id] = a;
    roles.sort((a, b) => a.id.localeCompare(b.id));
    return { title: str(p.get('title'), LIMITS.TITLE), when: n0(p.get('when')), mission: str(p.get('mission'), LIMITS.MISSION), notes: text(p.get('notes'), LIMITS.NOTES), roles, rsvp };
  }
  // Counts of answers, for the card: { yes, maybe, no, none }.
  function rsvpCounts(view, meta) {
    const c = { yes: 0, maybe: 0, no: 0, none: 0 };
    for (const m of meta.members) c[view.rsvp[m] || 'none']++;
    return c;
  }
  // The reminder: due from 10 minutes before the time until the time, once (remindedFor: the time last reminded of).
  const reminderDue = (view, now, remindedFor) => !!view.when && now >= view.when - REMIND_MS && now < view.when && remindedFor !== view.when;
  // A plan whose time is more than 12 hours past is over (kept, shown as past, until someone deletes it).
  const planOver = (view, now) => !!view.when && now > view.when + PLAN_KEEP_MS;
  // The invite line for the game's chat, one per plan: copied for the player to paste (nothing is sent to the game).
  function inviteLine(view, when) {
    const bits = [view.title || 'Squad plan'];
    if (view.mission) bits.push(view.mission);
    if (view.when && when) bits.push(when);
    const open = view.roles.filter(r => !r.who).map(r => r.role).filter(Boolean);
    if (open.length) bits.push('need: ' + open.join(', '));
    return bits.join(' - ').slice(0, 180);
  }

  // ---- piece 13: the group goal ----
  const goalMap = doc => doc.getMap('goal');
  function goalSet(doc, field, value) {
    const f = { title: v => str(v, LIMITS.TITLE), due: v => n0(v) }[field];
    if (!f) throw new Error('Not a field of a group goal: ' + field);
    const v = f(value);
    return edit(doc, d => { if (goalMap(d).get(field) !== v) goalMap(d).set(field, v); });
  }
  const targetsOf = doc => doc.getMap('targets');   // top-level, as the plan's roles
  // A target: { item (the game's id), name (its name, for two game versions and for goal help), who: 'all' | [ids] }.
  function goalTarget(doc, targetId, t) {
    const id = str(targetId, 24), item = str(t.item, LIMITS.ITEM), name = str(t.name, 80);
    if (!id || !item || !name) throw new Error('A target needs an item.');
    const who = Array.isArray(t.who) ? t.who.filter(x => typeof x === 'string').slice(0, LIMITS.MEMBERS) : 'all';
    return edit(doc, d => {
      const ts = targetsOf(d);
      if (!ts.has(id) && ts.size >= LIMITS.TARGETS) throw new Error('A group goal has at most ' + LIMITS.TARGETS + ' items.');
      ts.set(id, { item, name, who });
    });
  }
  const goalTargetDrop = (doc, targetId) => edit(doc, d => { const ts = targetsOf(d); if (ts.has(targetId)) ts.delete(targetId); });
  function goalView(doc) {
    const g = goalMap(doc), targets = [];
    targetsOf(doc).forEach((t, id) => { if (t && t.item) targets.push({ id, item: str(t.item, LIMITS.ITEM), name: str(t.name, 80), who: Array.isArray(t.who) ? t.who.slice() : 'all' }); });
    targets.sort((a, b) => a.id.localeCompare(b.id));
    return { title: str(g.get('title'), LIMITS.TITLE), due: n0(g.get('due')), targets };
  }
  // Each member's progress on each target. members: [{ id, name, owns(item) -> true | false | null (nothing shared),
  // goals: their goal help data (engine/social-goals.js clean()) or null }]. A member owns it, is building it (their
  // goal for it misses n parts), lacks it, or has shared nothing to tell. Returns [{ target, rows: [{ id, name, state,
  // missing? }], have, of }] ("4 of 6 have Lavos").
  function progress(view, meta, members) {
    const byId = new Map((members || []).map(m => [m.id, m]));
    return view.targets.map(t => {
      const who = t.who === 'all' ? meta.members : t.who.filter(id => isMember(meta, id));
      const rows = who.map(id => {
        const m = byId.get(id) || { id, name: '', owns: () => null, goals: null };
        const owns = typeof m.owns === 'function' ? m.owns(t.item) : null;
        if (owns === true) return { id, name: m.name, state: 'has' };
        const g = m.goals && Array.isArray(m.goals.goals) ? m.goals.goals.find(x => x.item === t.name) : null;
        if (g) return { id, name: m.name, state: 'building', missing: g.missing.reduce((s, x) => s + n0(x.n), 0), parts: g.missing.map(x => x.part) };
        return { id, name: m.name, state: owns === false ? 'lacks' : 'unknown' };
      });
      return { target: t, rows, have: rows.filter(r => r.state === 'has').length, of: rows.length };
    });
  }

  // ---- a group kept on this PC: { meta, state (base64url), sent (updates I sent), remindedFor?, seen? } ----
  function cleanKept(g) {
    const meta = g && cleanMeta(g.meta);
    if (!meta) return null;
    const state = typeof g.state === 'string' && g.state.length <= LIMITS.STATE_BYTES * 4 / 3 + 4 && fromB64u(g.state) ? g.state : '';
    const pending = typeof g.pending === 'string' && g.pending.length <= LIMITS.UPDATE_BYTES * 4 / 3 && fromB64u(g.pending) ? g.pending : '';
    return { meta, state, sent: n0(g.sent), remindedFor: n0(g.remindedFor), left: !!g.left, pending, pendingSince: pending ? n0(g.pendingSince) : 0 };
  }

  const api = { LIMITS, KINDS, RSVP, SNAPSHOT_EVERY, REMIND_MS, toB64u, fromB64u, newId, cleanMeta, makeMeta, takeMeta, isMember, withMembers,
    open, stateOf, vectorOf, edit, apply, diff, merge, snapshotDue,
    planSet, planRole, planRoleDrop, planRsvp, planView, rsvpCounts, reminderDue, planOver, inviteLine,
    goalSet, goalTarget, goalTargetDrop, goalView, progress, cleanKept };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.PantheonDocs = api;
})(typeof window !== 'undefined' ? window : globalThis);
