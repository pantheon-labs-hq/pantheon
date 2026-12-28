// Mitra: group goals and the squad planner (social step 3, pieces 13 and 14; plan 60-social/25 sections 6 and 7). Asked
// by the lead on 2026-12-20: "Build piece 13 (group goals) and piece 14 (squad planner) with Yjs". A group is made by
// one player from their friends; it holds one shared document (engine/social-docs.js), a group goal or a squad plan,
// that every member can edit, offline too. Edits travel as sealed mail to the members who are my friends, and each
// member passes an edit that changed their copy on to their other friends in the group, so it stays friends-only and
// works on any route (relay or files). Only the owner changes who is in it. Kept in social.me.groups (this PC), at most
// 20. Shown on the Help tab; a plan's reminder shows there and on the Friends tab 10 minutes before (no sound, nothing
// takes focus). Nothing here touches the game: "Copy invite" copies a line for the player to paste.
'use strict';

const groupsState = { docs: new Map(), remind: null, timer: null, flushTimer: null, syncTimer: null };
// (2026-12-20, efficiency pass) My edits wait 20 quiet seconds (at most 60 from the first) and go as one merged update
// per group, and the relay is asked to send once for all of them: a burst of edits costs one envelope per member, not
// one per edit (the relay counts envelopes a day).
const GROUPS_BATCH_MS = 20000, GROUPS_BATCH_MAX_MS = 60000, GROUPS_SYNC_MS = 2000;

// ---- kept groups ----
function groupsAll() { return ((social.me && social.me.groups) || []).map(PantheonDocs.cleanKept).filter(Boolean); }
function groupsFind(id) { return groupsAll().find(g => g.meta.id === id) || null; }
function groupsDoc(g) {
  const hit = groupsState.docs.get(g.meta.id);
  if (hit && hit.state === g.state) return hit.doc;
  const doc = PantheonDocs.open(g.state);
  groupsState.docs.set(g.meta.id, { doc, state: g.state });
  return doc;
}
async function groupsPut(g) {
  const list = groupsAll().filter(x => x.meta.id !== g.meta.id);
  if (list.length >= PantheonDocs.LIMITS.GROUPS && !groupsFind(g.meta.id)) throw new Error('Pantheon keeps at most ' + PantheonDocs.LIMITS.GROUPS + ' groups: leave or end one first.');
  social.me = Object.assign({}, social.me, { groups: list.concat([g]) });
  await socialSaveMe();
}
async function groupsKeepDoc(g, doc) {
  const state = PantheonDocs.stateOf(doc);
  if (state.length > PantheonDocs.LIMITS.STATE_BYTES * 4 / 3) throw new Error('This group\'s document is too large to keep.');
  groupsState.docs.set(g.meta.id, { doc, state });
  const kept = Object.assign({}, g, { state });
  await groupsPut(kept);
  return kept;
}
async function groupsDrop(id) {
  groupsState.docs.delete(id);
  social.me = Object.assign({}, social.me, { groups: groupsAll().filter(x => x.meta.id !== id) });
  await socialSaveMe();
}
const groupsMe = () => social.vault.dl.id;
const groupsIsOwner = g => g.meta.owner === groupsMe();
function groupsNameOf(id) {
  if (id === groupsMe()) return 'You';
  const c = PantheonContacts.find(social.contacts, id);
  return (c && c.state === 'friend' && c.name) || 'A member';
}

// ---- sending: sealed mail to members who are my friends ----
// got (edits and snapshots): the members this one was already sent to. They are skipped, and the list goes on with the
// mail (with me and whoever I send to), so a member passing it on sends only to those nobody reached yet: one edit in a
// group of six friends costs 5 envelopes, not 25 (the relay counts envelopes a day; measured 2026-12-20).
async function groupsSend(g, kind, data, only, except, got) {
  const skip = new Set([groupsMe(), except].concat(got || [])), to = [];
  for (const id of only || g.meta.members) {
    if (skip.has(id)) continue;
    const c = PantheonContacts.find(social.contacts, id);
    if (c && c.state === 'friend' && c.card) to.push(c);
  }
  if (got) data = Object.assign({}, data, { got: g.meta.members.filter(m => skip.has(m) || to.some(c => c.id === m)) });
  const envs = [];
  for (const c of to) envs.push(await requestsSeal(kind, data, c.card));
  if (envs.length) { await socialPost('/api/social/out', envs); groupsSyncSoon(); }
  return to.map(c => c.id);
}
// One relay send for everything queued in the next 2 seconds.
function groupsSyncSoon() {
  if (groupsState.syncTimer || typeof relaySync !== 'function' || typeof relayOn !== 'function' || !relayOn()) return;
  groupsState.syncTimer = setTimeout(() => { groupsState.syncTimer = null; relaySync(false).catch(() => null); }, GROUPS_SYNC_MS);
}
// An edit of mine: kept at once (with the edits not sent yet), sent with the next batch.
async function groupsEdit(id, change) {
  const g = groupsFind(id);
  if (!g || g.left) throw new Error('You are not in this group any more.');
  const doc = groupsDoc(g), update = change(doc);
  if (!update) return false;
  const now = Date.now();
  await groupsKeepDoc(Object.assign({}, g, { pending: PantheonDocs.merge(g.pending, update), pendingSince: g.pendingSince || now }), doc);
  groupsFlushLater();
  return true;
}
function groupsFlushLater() {
  clearTimeout(groupsState.flushTimer);
  const first = Math.min(...groupsAll().filter(g => g.pending).map(g => g.pendingSince || Date.now()));
  const wait = Math.max(0, Math.min(GROUPS_BATCH_MS, first + GROUPS_BATCH_MAX_MS - Date.now()));
  groupsState.flushTimer = setTimeout(() => { groupsFlush().catch(() => null); }, wait);
}
// The edits waiting, one merged update per group (every 50th sent as a snapshot, so a member who missed some catches
// up from it). Also run when Pantheon starts, for edits made just before it closed.
// (2026-12-27) Each group is taken as it is when its turn comes: an edit made while the one before it was sent was put
// back to how it was. A send that could not be handed to the helper leaves the edit waiting for the next one.
async function groupsFlush() {
  clearTimeout(groupsState.flushTimer); groupsState.flushTimer = null;
  let n = 0;
  for (const id of groupsAll().map(x => x.meta.id)) {
    const g = groupsFind(id);
    if (!g || !g.pending) continue;
    const kept = Object.assign({}, g, { sent: g.sent + 1, pending: '', pendingSince: 0 });
    await groupsPut(kept);
    if (g.left) continue;
    try {
      if (PantheonDocs.snapshotDue(kept.sent)) await groupsSend(kept, 'doc.snapshot', { group: g.meta.id, s: kept.state }, null, null, []);
      else await groupsSend(kept, 'doc.update', { group: g.meta.id, u: g.pending }, null, null, []);
    } catch (e) {
      const last = groupsFind(id);   // with what was edited meanwhile
      if (last) await groupsPut(Object.assign({}, last, { sent: Math.max(0, last.sent - 1), pending: PantheonDocs.merge(g.pending, last.pending), pendingSince: g.pendingSince || Date.now() }));
      throw e;
    }
    n++;
  }
  return n;
}

// ---- the owner: make a group, add and remove members, end it ----
async function groupsCreate(kind, name, memberIds, title) {
  const friends = memberIds.filter(id => { const c = PantheonContacts.find(social.contacts, id); return c && c.state === 'friend' && c.card; });
  if (!friends.length) throw new Error('Pick at least one friend.');
  const meta = PantheonDocs.makeMeta(kind, name, groupsMe(), friends, Date.now());
  if (!meta) throw new Error('A group has at most ' + PantheonDocs.LIMITS.MEMBERS + ' members, you among them.');
  const doc = PantheonDocs.open();
  if (kind === 'plan') PantheonDocs.planSet(doc, 'title', title || name); else PantheonDocs.goalSet(doc, 'title', title || name);
  const g = await groupsKeepDoc({ meta, state: '', sent: 0, remindedFor: 0, left: false }, doc);
  await groupsSend(g, 'group', meta);
  await groupsSend(g, 'doc.snapshot', { group: meta.id, s: g.state });
  return g;
}
async function groupsSetMembers(id, members) {
  const g = groupsFind(id);
  if (!g || !groupsIsOwner(g)) throw new Error('Only the one who made the group changes who is in it.');
  const meta = PantheonDocs.withMembers(g.meta, members);
  if (!meta) throw new Error('A group has at most ' + PantheonDocs.LIMITS.MEMBERS + ' members, you among them.');
  const added = meta.members.filter(m => !g.meta.members.includes(m)), removed = g.meta.members.filter(m => !meta.members.includes(m));
  const kept = Object.assign({}, g, { meta });
  await groupsPut(kept);
  await groupsSend(kept, 'group', meta, meta.members.concat(removed));   // the removed are told, and get nothing after
  if (added.length) await groupsSend(kept, 'doc.snapshot', { group: id, s: kept.state }, added);
  return kept;
}
// Leaving (a member) or ending (the owner: everyone else is removed). Either way the group goes from this PC.
async function groupsLeave(id) {
  const g = groupsFind(id);
  if (!g) return;
  if (groupsIsOwner(g)) await groupsSetMembers(id, [groupsMe()]);
  else await groupsSend(g, 'group.leave', { group: id }, [g.meta.owner]);
  await groupsDrop(id);
}

// ---- receiving (friends' sealed mail, through requests.js and help.js) ----
// The owner's list of members: a new group I am in, a change, or my removal.
HELP_SEALED['group'] = async (r) => {
  const kept = groupsFind(r.data.id), meta = PantheonDocs.takeMeta(kept && kept.meta, r.data, r.from);
  if (!meta) return false;
  if (!PantheonDocs.isMember(meta, groupsMe())) {
    if (kept) await groupsPut(Object.assign({}, kept, { meta, left: true }));   // shown as "You were removed", until deleted
    return true;
  }
  if (kept) { await groupsPut(Object.assign({}, kept, { meta, left: false })); return true; }
  if (groupsAll().length >= PantheonDocs.LIMITS.GROUPS) return false;
  await groupsPut({ meta, state: '', sent: 0, remindedFor: 0, left: false });
  return true;
};
// A member leaves my group (I am the owner): removed, and the others told.
HELP_SEALED['group.leave'] = async (r) => {
  const g = groupsFind(r.data.group);
  if (!g || !groupsIsOwner(g) || !PantheonDocs.isMember(g.meta, r.from) || r.from === g.meta.owner) return false;
  await groupsSetMembers(g.meta.id, g.meta.members.filter(m => m !== r.from));
  return true;
};
// An edit or a snapshot from a member: applied; if it changed my copy, passed on to my other friends in the group; if
// it needs edits I lack, I ask the sender for them.
async function groupsTakeUpdate(r, bytesText, kind) {
  const g = groupsFind(r.data.group);
  if (!g || g.left || !PantheonDocs.isMember(g.meta, r.from)) return false;
  const doc = groupsDoc(g), res = PantheonDocs.apply(doc, bytesText);
  if (!res.ok) return false;
  if (res.changed) {
    // (2026-12-27) One that makes the document too large to keep is left out, also of the copy in memory: my own edits went on
    // failing with it until Pantheon was started again.
    let kept;
    try { kept = await groupsKeepDoc(g, doc); } catch (e) { groupsState.docs.delete(g.meta.id); return false; }
    const got = (Array.isArray(r.data.got) ? r.data.got : []).filter(m => PantheonDocs.isMember(g.meta, m));
    await groupsSend(kept, kind, kind === 'doc.snapshot' ? { group: g.meta.id, s: bytesText } : { group: g.meta.id, u: bytesText }, null, r.from, got);
  }
  if (res.waiting) await groupsSend(g, 'doc.again', { group: g.meta.id, sv: PantheonDocs.vectorOf(doc) }, [r.from]);
  return res.changed;
}
HELP_SEALED['doc.update'] = r => groupsTakeUpdate(r, r.data.u, 'doc.update');
HELP_SEALED['doc.snapshot'] = r => groupsTakeUpdate(r, r.data.s, 'doc.snapshot');
// A member lacks edits: what their copy misses, to them only.
HELP_SEALED['doc.again'] = async (r) => {
  const g = groupsFind(r.data.group);
  if (!g || g.left || !PantheonDocs.isMember(g.meta, r.from)) return false;
  const d = PantheonDocs.diff(groupsDoc(g), r.data.sv);
  if (d.length > 2) await groupsSend(g, 'doc.update', { group: g.meta.id, u: PantheonDocs.toB64u(d) }, [r.from]);
  return false;
};

// ---- group goal progress: from my account and friends' shared files and goal help ----
const groupsFiles = new Map();   // friend file id -> { at, owned: Set | null }
function groupsOwnedOf(acc) {
  const owned = new Set(), rows = acc && acc.arsenal;
  const each = v => { if (Array.isArray(v)) v.forEach(each); else if (v && typeof v === 'object') { if (v.type) owned.add(String(v.type)); else Object.values(v).forEach(each); } };
  each(rows);
  return owned;
}
async function groupsFriendOwned(c) {
  if (!c || !c.linked) return null;
  const hit = groupsFiles.get(c.linked);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.owned;
  let owned = null;
  try {
    const answer = await fetch('/api/friends/file?id=' + encodeURIComponent(c.linked), { headers: { 'X-Pantheon-Token': TOKEN } });
    const read = answer.ok ? PantheonAccountShare.readAccountFile(await answer.text()) : null;
    if (read && read.ok && (read.file.picks || []).includes('arsenal')) owned = groupsOwnedOf(PantheonAccount.buildAccount(read.file.data, catalogue, {}));
  } catch (e) { owned = null; }
  groupsFiles.set(c.linked, { at: Date.now(), owned });
  return owned;
}
async function groupsMembersFor(g) {
  const goals = new Map(helpFriendsWith('goals', PantheonHelpGoals.clean).map(f => [f.id, f.data]));
  const mine = typeof account !== 'undefined' && account ? groupsOwnedOf(account) : null;
  const plan = typeof helpGoalsPlan === 'function' ? helpGoalsPlan() : null;
  const out = [];
  for (const id of g.meta.members) {
    if (id === groupsMe()) { out.push({ id, name: 'You', owns: it => (mine ? mine.has(it) : null), goals: plan ? PantheonHelpGoals.mine(plan.goals, helpNameOf, Date.now()) : null }); continue; }
    const c = PantheonContacts.find(social.contacts, id), owned = await groupsFriendOwned(c);
    out.push({ id, name: groupsNameOf(id), owns: it => (owned ? owned.has(it) : null), goals: goals.get(id) || null });
  }
  return out;
}

// ---- the reminder: 10 minutes before a plan's time, once; shown, never a sound or a window ----
async function groupsRemindCheck() {
  const now = Date.now();
  let due = null;
  for (const id of groupsAll().map(x => x.meta.id)) {
    const g = groupsFind(id);   // as it is now, not as it was before the last one was saved
    if (!g || g.meta.kind !== 'plan' || g.left) continue;
    const v = PantheonDocs.planView(groupsDoc(g), g.meta);
    if (PantheonDocs.reminderDue(v, now, g.remindedFor)) { due = { id: g.meta.id, title: v.title || g.meta.name, when: v.when }; await groupsPut(Object.assign({}, g, { remindedFor: v.when })); }
    else if (groupsState.remind && groupsState.remind.id === g.meta.id && now >= v.when) groupsState.remind = null;
  }
  if (due) { groupsState.remind = due; if (typeof socialRedraw === 'function') socialRedraw(); }
}
function groupsReminderLine() {
  const r = groupsState.remind;
  if (!r || Date.now() >= r.when) return null;
  return el('div', { class: 'social-note' }, el('b', {}, 'Soon: '), r.title + ' starts at ' + PantheonFormat.when(r.when, 'time') + '.');
}
if (typeof PantheonActive !== 'undefined' && typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('load', () => {
    groupsState.timer = PantheonActive.every(60000, () => {
      if (social.state !== 'ready' || !social.vault) return;
      groupsRemindCheck().catch(() => null);
      if (!groupsState.flushTimer && groupsAll().some(g => g.pending)) groupsFlush().catch(() => null);   // left from the last visit
    }, { whenAway: 60000, whenHidden: 60000 });
  });
}

// ---- the Help tab ----
function groupsFriendPicks(selected) {
  const friends = ((social.contacts && social.contacts.list) || []).filter(c => c.state === 'friend' && c.card);
  return friends.map(c => ({ id: c.id, box: el('input', Object.assign({ type: 'checkbox', value: c.id }, selected && selected.includes(c.id) ? { checked: '' } : {})), name: c.name || 'A friend' }));
}
function groupsNewWindow(kind) {
  const w = socialWindow(kind === 'plan' ? 'Plan a squad' : 'A group goal', () => socialRedraw());
  const name = el('input', { type: 'text', maxlength: String(PantheonDocs.LIMITS.NAME), placeholder: kind === 'plan' ? 'Friday Eidolons' : 'Lavos for everyone' });
  const picks = groupsFriendPicks([]);
  const make = el('button', { class: 'btn', type: 'button' }, 'Make it');
  make.onclick = async () => {
    make.disabled = true;
    try {
      await groupsCreate(kind, name.value.trim() || (kind === 'plan' ? 'Squad plan' : 'Group goal'), picks.filter(p => p.box.checked).map(p => p.id));
      w.close();
    } catch (e) { w.status.textContent = socialErr(e); make.disabled = false; }
  };
  w.box.append(el('p', {}, kind === 'plan' ? 'Friends you pick can all edit the plan: the time, the mission, roles and who brings what. Each sees the time in their own time zone.' : 'Friends you pick see how far each of you is, from what they share with you (their arsenal file, their goal help); nobody types it.'),
    el('label', { class: 'dim' }, 'Name ', name),
    picks.length ? el('div', {}, ...picks.map(p => el('label', { class: 'share-pick' }, p.box, el('span', {}, p.name)))) : el('p', { class: 'dim' }, 'You have no friends to pick yet.'),
    el('div', { class: 'row-actions' }, make, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => w.close() }, 'Cancel')), w.status);
}
function groupsMembersWindow(g) {
  const w = socialWindow('Who is in ' + g.meta.name, () => socialRedraw());
  const picks = groupsFriendPicks(g.meta.members);
  const save = el('button', { class: 'btn', type: 'button' }, 'Save');
  save.onclick = async () => {
    save.disabled = true;
    try { await groupsSetMembers(g.meta.id, [groupsMe()].concat(picks.filter(p => p.box.checked).map(p => p.id))); w.close(); } catch (e) { w.status.textContent = socialErr(e); save.disabled = false; }
  };
  w.box.append(el('p', { class: 'dim' }, 'Someone you take out gets no more changes.'), ...picks.map(p => el('label', { class: 'share-pick' }, p.box, el('span', {}, p.name))),
    el('div', { class: 'row-actions' }, save, el('button', { class: 'btn btn-secondary', type: 'button', onclick: () => w.close() }, 'Cancel')), w.status);
}
// A field that saves when it changes.
function groupsField(label, value, onSave, o) {
  const input = el(o && o.area ? 'textarea' : 'input', Object.assign({ type: o && o.type || 'text', maxlength: String((o && o.max) || 60) }, o && o.area ? { rows: '3' } : {}));
  input.value = value;
  input.addEventListener('change', () => onSave(input.value));
  return el('label', { class: 'dim' }, label + ' ', input);
}
const groupsTimeInput = ms => { if (!ms) return ''; const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
function groupsPlanCard(g, status) {
  const D = PantheonDocs, v = D.planView(groupsDoc(g), g.meta), me = groupsMe(), id = g.meta.id;
  const save = change => async val => { try { await groupsEdit(id, doc => change(doc, val)); } catch (e) { status.textContent = socialErr(e); } socialRedraw(); };
  const counts = D.rsvpCounts(v, g.meta), when = v.when ? PantheonFormat.when(v.when, 'short') : '';
  const answer = a => el('button', { class: 'btn btn-secondary btn-small' + (v.rsvp[me] === a ? ' active' : ''), type: 'button', 'aria-pressed': String(v.rsvp[me] === a), onclick: () => save(doc => D.planRsvp(doc, me, a))() }, { yes: 'I\'m in', maybe: 'Maybe', no: 'Can\'t' }[a]);
  const who = r => {
    const sel = el('select', {}, el('option', { value: '' }, 'Anyone'), ...g.meta.members.map(m => el('option', Object.assign({ value: m }, r.who === m ? { selected: '' } : {}), groupsNameOf(m))));
    sel.addEventListener('change', () => save(doc => D.planRole(doc, r.id, { who: sel.value }))());
    return sel;
  };
  const roles = v.roles.map(r => el('li', { class: 'friend-row' }, groupsField('Role', r.role, save((doc, x) => D.planRole(doc, r.id, { role: x })), { max: D.LIMITS.ROLE }), who(r),
    groupsField('Brings', r.brings, save((doc, x) => D.planRole(doc, r.id, { brings: x })), { max: D.LIMITS.BRINGS }),
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => save(doc => D.planRoleDrop(doc, r.id))() }, 'Remove')));
  const over = D.planOver(v, Date.now());
  return el('article', { class: 'social-card', 'data-group': id },
    el('h3', {}, v.title || g.meta.name, over ? el('span', { class: 'dim' }, ' (past)') : null),
    el('p', { class: 'dim' }, [when, v.mission, counts.yes + ' in, ' + counts.maybe + ' maybe, ' + counts.no + ' can\'t, ' + counts.none + ' not answered'].filter(Boolean).join(' · ')),
    el('div', { class: 'row-actions' }, answer('yes'), answer('maybe'), answer('no'), helpCopyButton(D.inviteLine(v, when), 'Copy invite', status)),
    el('details', {}, el('summary', {}, 'Edit the plan'),
      groupsField('Title', v.title, save((doc, x) => D.planSet(doc, 'title', x)), { max: D.LIMITS.TITLE }),
      groupsField('When', groupsTimeInput(v.when), save((doc, x) => D.planSet(doc, 'when', x ? new Date(x).getTime() : 0)), { type: 'datetime-local', max: 20 }),
      groupsField('Mission', v.mission, save((doc, x) => D.planSet(doc, 'mission', x)), { max: D.LIMITS.MISSION }),
      el('ul', { class: 'plain' }, ...roles),
      v.roles.length < D.LIMITS.ROLES ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => save(doc => D.planRole(doc, PantheonDocs.newId().slice(0, 8), { role: 'New role' }))() }, 'Add a role') : null,
      groupsField('Notes', v.notes, save((doc, x) => D.planSet(doc, 'notes', x)), { area: true, max: D.LIMITS.NOTES })),
    groupsFooter(g, status));
}
function groupsGoalCard(g, status) {
  const D = PantheonDocs, v = D.goalView(groupsDoc(g)), id = g.meta.id;
  const holder = el('div', {}, el('p', { class: 'dim' }, 'Working out how far everyone is…'));
  groupsMembersFor(g).then(members => {
    const rows = D.progress(v, g.meta, members);
    holder.replaceChildren(...(rows.length ? rows.map(p => el('div', {},
      el('p', {}, el('b', {}, p.target.name), ' ', p.have + ' of ' + p.of + ' have it'),
      el('progress', { max: String(Math.max(1, p.of)), value: String(p.have) }),
      el('ul', { class: 'plain' }, ...p.rows.map(r => el('li', {}, (r.name || groupsNameOf(r.id)) + ': ' + ({ has: 'has it', lacks: 'does not have it', unknown: 'shares nothing that tells' }[r.state]
        || 'building it, ' + PantheonFormat.plural(r.missing, 'part') + ' missing (' + r.parts.join(', ') + ')')))))) : [el('p', { class: 'dim' }, 'No items yet: add one below.')]));
  }).catch(e => holder.replaceChildren(el('p', { class: 'dim' }, socialErr(e))));
  const item = el('input', { type: 'text', maxlength: '80', placeholder: 'An item, by its name' });
  const add = el('button', { class: 'btn btn-secondary btn-small', type: 'button' }, 'Add');
  add.onclick = async () => {
    const name = item.value.trim(), gameId = typeof helpIdOfName === 'function' ? helpIdOfName(name) : null;
    if (!gameId) { status.textContent = 'Pantheon does not know an item called "' + name + '".'; return; }
    try { await groupsEdit(id, doc => D.goalTarget(doc, PantheonDocs.newId().slice(0, 8), { item: gameId, name: helpNameOf(gameId), who: 'all' })); } catch (e) { status.textContent = socialErr(e); }
    socialRedraw();
  };
  return el('article', { class: 'social-card', 'data-group': id },
    el('h3', {}, v.title || g.meta.name), v.due ? el('p', { class: 'dim' }, 'By ' + PantheonFormat.when(v.due, 'date')) : null,
    holder, el('p', { class: 'dim' }, 'From their Pantheon: what each friend shares with you.'),
    el('details', {}, el('summary', {}, 'Edit the goal'),
      groupsField('Title', v.title, async x => { try { await groupsEdit(id, doc => D.goalSet(doc, 'title', x)); } catch (e) { status.textContent = socialErr(e); } socialRedraw(); }, { max: D.LIMITS.TITLE }),
      el('ul', { class: 'plain' }, ...v.targets.map(t => el('li', {}, t.name + ' ', el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => { try { await groupsEdit(id, doc => D.goalTargetDrop(doc, t.id)); } catch (e) { status.textContent = socialErr(e); } socialRedraw(); } }, 'Remove')))),
      v.targets.length < D.LIMITS.TARGETS ? el('div', { class: 'row-actions' }, item, add) : null),
    groupsFooter(g, status));
}
function groupsFooter(g, status) {
  const owner = groupsIsOwner(g);
  const names = g.meta.members.map(groupsNameOf).join(', ');
  const leave = async () => {
    if (!await gameConfirm(owner ? 'End "' + g.meta.name + '" for everyone? It goes from your Pantheon and members get no more changes.' : 'Leave "' + g.meta.name + '"? It goes from your Pantheon.', owner ? 'End it' : 'Leave')) return;
    try { await groupsLeave(g.meta.id); } catch (e) { status.textContent = socialErr(e); }
    socialRedraw();
  };
  return el('p', { class: 'dim' }, 'In it: ' + names + '. ',
    owner ? el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => groupsMembersWindow(g) }, 'Who is in it') : null,
    el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: leave }, owner ? 'End it' : 'Leave'));
}
function groupsSection() {
  if (social.state !== 'ready' || !social.vault) return null;
  const status = el('p', { class: 'share-status', role: 'status' }), all = groupsAll();
  const cards = all.map(g => {
    if (g.left) return el('article', { class: 'social-card' }, el('h3', {}, g.meta.name), el('p', { class: 'dim' }, 'You were taken out of this group.'),
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: async () => { await groupsDrop(g.meta.id); socialRedraw(); } }, 'Delete it'));
    if (!g.state) return el('article', { class: 'social-card' }, el('h3', {}, g.meta.name), el('p', { class: 'dim' }, 'Waiting for the group\'s document from ' + groupsNameOf(g.meta.owner) + '.'));
    try { return g.meta.kind === 'plan' ? groupsPlanCard(g, status) : groupsGoalCard(g, status); } catch (e) { return el('p', { class: 'dim' }, g.meta.name + ' could not be shown: ' + socialErr(e)); }
  });
  return el('section', { class: 'section' }, el('h2', {}, 'Squad plans and group goals'), groupsReminderLine(),
    cards.length ? el('div', {}, ...cards) : el('p', { class: 'dim' }, 'Plan a squad with friends, or set a goal you work on together.'),
    el('div', { class: 'row-actions' },
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => groupsNewWindow('plan') }, 'Plan a squad'),
      el('button', { class: 'btn btn-secondary btn-small', type: 'button', onclick: () => groupsNewWindow('goals') }, 'Set a group goal')),
    status);
}
help.sections.push(groupsSection);
// The Friends tab: the reminder line, only while one is due.
if (typeof friendsListTab === 'function') {
  const groupsListLocal = friendsListTab;
  friendsListTab = function () {
    const base = groupsListLocal.apply(this, arguments), line = groupsReminderLine();
    return line ? [line].concat(Array.isArray(base) ? base : [base]) : base;
  };
}
